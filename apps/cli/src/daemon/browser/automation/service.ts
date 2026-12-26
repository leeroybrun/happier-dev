import { BROWSER_AUTOMATION_NOT_IMPLEMENTED_ACTION_KINDS } from '@happier-dev/protocol/browser/automation/notImplemented';
import { BrowserActiveTargetV1Schema } from '@happier-dev/protocol/browser/events/activeTarget';
import type { BrowserActiveTargetV1, BrowserCommandV1, BrowserCommandDispatchResultV1, BrowserEventV1, BrowserAutomationActionKindV1, BrowserAutomationActionResultV1, BrowserAutomationControllerKindV1, BrowserAutomationControllerStateV1, BrowserAutomationErrorCodeV1, BrowserAutomationRequesterKindV1, BrowserAutomationRequesterRefV1, BrowserAutomationTimelineEntryV1, BrowserAutomationTimelineV1 } from '@happier-dev/protocol';
import { browserViewKey } from '@happier-dev/protocol/browser/view/key';
import { BrowserAutomationActionResultV1Schema, BrowserExactReviewedClickPayloadV1Schema, BrowserAutomationTimelineEntryV1Schema, BrowserAutomationTimelineV1Schema, isBrowserAutomationMutatingActionKind, isBrowserAutomationPageObservationV1 } from '@happier-dev/protocol/browser/automation/v1';

import { executeBrowserAutomationAction } from './actions';
import type { BrowserAutomationAdapter, BrowserAutomationExecutionRequest, BrowserConfidentialFillPreparation } from './adapters/types';
import type { BrowserAutomationSecretFillRequestV1 } from '@happier-dev/protocol/browser/automation/v1';
import { SecretFillSettlementV1Schema } from '@happier-dev/protocol/computer/v1';
import type { SecretFillSettlementV1 } from '@happier-dev/protocol/computer/v1';
import type { ActionExecutorContext } from '@happier-dev/protocol';
import type { SurfaceInputAdmissionFailure, SurfaceInputControl, SurfaceInputExecutionResult } from '../../surfaces/inputControl';
import { classifyBrowserCommandCompletion, type BrowserCommandScope } from '../control/types';
import { logger } from '@/ui/logger';
import {
  createBrowserAutomationOwnerRegistry,
  type BrowserAutomationOwnerRegistry,
  type BrowserAutomationViewRef,
} from './owners';

// Recent activity, not an audit log (owner ruling 2026-10-30). This producer
// owns retention; wire readers and UI control projections do not choose a cap.
const TIMELINE_MAX_ENTRIES = 500;

// F3/G19: the one owner of "which verbs are declared but not executed" is the protocol
// (`browser/automation/notImplemented.ts`). The server publishes `supportedActions` from the same
// list, so a verb can never be refused here while advertised there — which had already happened
// once, when the server's hand-maintained copy silently stopped publishing `upload` and `drag`.
const NOT_IMPLEMENTED_ACTIONS: ReadonlySet<BrowserAutomationActionKindV1> = new Set(
  BROWSER_AUTOMATION_NOT_IMPLEMENTED_ACTION_KINDS,
);

type ActiveBrowserAutomationControllerKind = Exclude<BrowserAutomationControllerKindV1, 'none'>;

const AUTOMATION_CONTROLLER_BY_REQUESTER = {
  user: 'human',
  agent: 'agent',
  plugin: 'agent',
  system: 'system',
} as const satisfies Readonly<Record<BrowserAutomationRequesterKindV1, ActiveBrowserAutomationControllerKind>>;

function projectAutomationRequesterToController(
  requester: BrowserAutomationRequesterKindV1,
): ActiveBrowserAutomationControllerKind {
  return AUTOMATION_CONTROLLER_BY_REQUESTER[requester];
}

function browserAdmissionError(errorCode: SurfaceInputAdmissionFailure): BrowserAutomationErrorCodeV1 {
  switch (errorCode) {
    case 'busy': return 'automation_busy';
    case 'closed': return 'view_closed';
    case 'human_interrupted': return 'human_interrupted';
    case 'observation_required': return 'stale_navigation';
    case 'observation_held': return 'policy_denied';
    case 'uncertain': return 'runtime_unavailable';
  }
}

export type BrowserAutomationCancelResult =
  | Readonly<{ ok: true; completion: 'stopped' | 'uncertain' }>
  | Readonly<{ ok: false; errorCode: 'owner_mismatch' | 'no_active_action' }>;

export type BrowserAutomationViewLifecycleSubscriber = (
  event: Readonly<{ type: 'bound' | 'unbound'; browserSessionId: string; viewId: string; sourceDestroyed?: boolean }>,
) => void;

/** Host policy admission retains the original caller; yielding control is not human input provenance. */
export type BrowserControllerAuthority = Readonly<{ authority: 'present_user' | 'account_automation' }>;

export type BrowserAutomationDaemonService = Readonly<{
  getInputControl(view: BrowserAutomationViewRef): SurfaceInputControl;
  prepareConfidentialFill(request: BrowserAutomationSecretFillRequestV1, context?: ActionExecutorContext): Promise<BrowserConfidentialFillPreparation>;
  execute(request: BrowserAutomationExecutionRequest, context?: BrowserCommandScope): Promise<BrowserAutomationActionResultV1>;
  cancelActive(
    input: BrowserAutomationViewRef & BrowserControllerAuthority,
  ): Promise<BrowserAutomationCancelResult>;
  /** `viewerId` names the live stream that asks; control then belongs to it, also when another person held it. */
  recordHumanInput(input: BrowserAutomationViewRef & BrowserControllerAuthority & Readonly<{ viewerId?: string }>): Promise<BrowserAutomationCancelResult>;
  claimViewerInput(input: BrowserAutomationViewRef & Readonly<{ viewerId: string; controlEpoch?: number }>): Readonly<{ ok: true } | { ok: false; reasonCode: 'stale_control' | 'viewer_not_controlling' }>;
  /** `watchOnly`: somebody who sees the page and may not control it. They keep it open and never take control. */
  registerViewer(input: BrowserAutomationViewRef & Readonly<{ viewerId: string; watchOnly?: boolean }>): void;
  /** Whether a person who may use the page has it open now. */
  hasSessionViewer(browserSessionId: string): boolean;
  releaseViewerInput(input: BrowserAutomationViewRef & Readonly<{ viewerId: string }>): Promise<void>;
  isViewerControlling(input: BrowserAutomationViewRef & Readonly<{ viewerId: string }>): boolean;
  /** Control commands share the drain; only page-changing commands take input ownership. */
  executeControlCommand(view: BrowserAutomationViewRef & BrowserCommandV1, authority: 'present_user' | 'account_automation', dispatch: (signal?: AbortSignal) => Promise<BrowserCommandDispatchResultV1>): Promise<SurfaceInputExecutionResult<BrowserCommandDispatchResultV1>>;
  handBack(input: BrowserAutomationViewRef & BrowserControllerAuthority): Promise<Readonly<{ ok: boolean }>>;
  getStatus(view: BrowserAutomationViewRef): BrowserAutomationControllerStateV1;
  getTimeline(view: BrowserAutomationViewRef): BrowserAutomationTimelineV1;
  closeView(view: BrowserAutomationViewRef): void;
  dispose(): void;
  getRuntimeStats(): Readonly<{ runtimeCount: number }>;
  /**
   * The action kinds the bound adapter supports (BA-6). `null` means the adapter declares no
   * `supportedOperations` set, so it accepts every kind (no up-front negotiation). The host/agent
   * reads this to negotiate before dispatching, avoiding a round-trip for an unsupported verb.
   */
  getSupportedOperations(): ReadonlySet<BrowserAutomationActionKindV1> | null;
  subscribeBrowserEvents(listener: (event: BrowserEventV1) => void): () => void;
}>;

type ViewRuntime = {
  view: BrowserAutomationViewRef;
  navigationGeneration: number;
  timeline: BrowserAutomationTimelineEntryV1[];
  inputControl: SurfaceInputControl;
  /** Browser-only provenance/projection; inputControl owns admission and effect settlement. */
  activeAutomationRequestId: string | null;
  activeRequesterRef: BrowserAutomationRequesterRefV1 | null;
  activeController: BrowserAutomationControllerKindV1 | null;
  activeActionKind: BrowserAutomationActionKindV1 | null;
  activeTarget: BrowserActiveTargetV1 | null;
  confidentialPreparationActive: boolean;
  humanViewerId: string | null;
  humanViewers: Set<string>;
  watchers: Set<string>;
};

export function createBrowserAutomationDaemonService(input: Readonly<{
  adapter: BrowserAutomationAdapter;
  owners?: BrowserAutomationOwnerRegistry;
  now?: () => number;
  generateTimelineEntryId?: () => string;
  subscribeViewLifecycle?: (listener: BrowserAutomationViewLifecycleSubscriber) => () => void;
}>): BrowserAutomationDaemonService {
  const now = input.now ?? (() => Date.now());
  const owners = input.owners ?? createBrowserAutomationOwnerRegistry();
  let timelineCounter = 0;
  const generateTimelineEntryId = input.generateTimelineEntryId
    ?? (() => `timeline_${(timelineCounter += 1)}_${now()}`);
  const runtimes = new Map<string, ViewRuntime>();
  const eventListeners = new Set<(event: BrowserEventV1) => void>();
  let eventSequence = 0;
  function emitController(view: BrowserAutomationViewRef): void {
    const runtime = runtimeFor(view);
    const event: BrowserEventV1 = { kind: 'controllerChanged', eventId: `automation:${++eventSequence}`, occurredAt: now(),
      browserSessionId: view.browserSessionId, viewId: view.viewId,
      navigationGeneration: input.adapter.getNavigationGeneration?.(view) ?? 0,
      state: controllerState(view, runtime) };
    for (const listener of [...eventListeners]) { try { listener(event); } catch { /* Observer cannot break admission. */ } }
  }
  const unsubscribeViewLifecycle = input.subscribeViewLifecycle?.((event) => {
    if (event.type === 'unbound') {
      closeView({ browserSessionId: event.browserSessionId, viewId: event.viewId }, event.sourceDestroyed);
    }
  }) ?? null;

  function runtimeFor(view: BrowserAutomationViewRef): ViewRuntime {
    const key = browserViewKey(view);
    const existing = runtimes.get(key);
    if (existing) return existing;
    const created: ViewRuntime = {
      view: { browserSessionId: view.browserSessionId, viewId: view.viewId },
      navigationGeneration: 0,
      timeline: [],
      inputControl: owners.getInputControl(view),
      activeAutomationRequestId: null,
      activeRequesterRef: null,
      activeController: null,
      activeActionKind: null,
      activeTarget: null,
      confidentialPreparationActive: false,
      humanViewerId: null,
      humanViewers: new Set(),
      watchers: new Set(),
    };
    runtimes.set(key, created);
    return created;
  }

  function appendTimeline(runtime: ViewRuntime, entry: BrowserAutomationTimelineEntryV1): void {
    runtime.timeline.push(entry);
    if (runtime.timeline.length > TIMELINE_MAX_ENTRIES) {
      runtime.timeline.splice(0, runtime.timeline.length - TIMELINE_MAX_ENTRIES);
    }
  }

  function adoptSoleHumanViewer(runtime: ViewRuntime): boolean {
    if (runtime.humanViewerId !== null || runtime.humanViewers.size !== 1
      || runtime.inputControl.getStatus().controller !== 'human') return false;
    // Toolbar commands take human control without a stream id. Once there is only
    // one connected presentation, it is the unambiguous owner of that human hold.
    runtime.humanViewerId = runtime.humanViewers.values().next().value ?? null;
    return true;
  }

  function controllerState(view: BrowserAutomationViewRef, runtime: ViewRuntime): BrowserAutomationControllerStateV1 {
    return { ...owners.getControllerState(view, { activeAutomationRequestId: runtime.activeAutomationRequestId,
      ...(runtime.activeController ? { controller: runtime.activeController } : {}) }),
      ...(runtime.activeActionKind ? { activeActionKind: runtime.activeActionKind } : {}),
      ...(runtime.activeTarget ? { activeTarget: runtime.activeTarget } : {}) };
  }

  async function releasePhysicalInput(view: BrowserAutomationViewRef, runtime: ViewRuntime, drain: Promise<unknown>): Promise<boolean> {
    await drain;
    const releaseInput = input.adapter.releaseInput;
    if (!releaseInput) return true;
    try {
      await runtime.inputControl.drainWhile(() => releaseInput(view));
      return true;
    } catch {
      // No page content or native error payload belongs in this lifecycle warning.
      logger.warn('[browserAutomation] Viewer pointer release was not acknowledged; retry hand back.');
      return false;
    }
  }

  function closeView(view: BrowserAutomationViewRef, sourceDestroyed = false): void {
    const key = browserViewKey(view);
    const runtime = runtimes.get(key);
    const drain = runtime?.inputControl.takeOver('view_closed');
    owners.closeView(view, { sourceDestroyed });
    if (runtime && drain) void releasePhysicalInput(view, runtime, drain);
    if (!runtime?.activeAutomationRequestId) runtimes.delete(key);
  }

  function failureResult(
    runtime: ViewRuntime,
    request: BrowserAutomationExecutionRequest,
    controlEpoch: number,
    errorCode: BrowserAutomationErrorCodeV1,
  ): BrowserAutomationActionResultV1 {
    const navigationGeneration = runtime.navigationGeneration;
    const entry = BrowserAutomationTimelineEntryV1Schema.parse({
      v: 1,
      timelineEntryId: generateTimelineEntryId(),
      automationRequestId: request.automationRequestId,
      browserSessionId: request.browserSessionId,
      viewId: request.viewId,
      actionKind: request.actionKind,
      requesterKind: request.requestedBy,
      status: 'failed',
      adapterKind: input.adapter.adapterKind,
      fidelity: 'unavailable',
      trustedInput: false,
      queuedAtMs: now(),
      navigationGenerationBefore: navigationGeneration,
      navigationGenerationAfter: navigationGeneration,
      controlEpochBefore: controlEpoch,
      controlEpochAfter: controlEpoch,
      reasonCode: errorCode,
    });
    appendTimeline(runtime, entry);
    return BrowserAutomationActionResultV1Schema.parse({
      v: 1,
      automationRequestId: request.automationRequestId,
      status: 'failed',
      durationMs: 0,
      adapterKind: input.adapter.adapterKind,
      fidelity: 'unavailable',
      trustedInput: false,
      navigationGenerationBefore: navigationGeneration,
      navigationGenerationAfter: navigationGeneration,
      controlEpochBefore: controlEpoch,
      controlEpochAfter: controlEpoch,
      errorCode,
    });
  }

  async function execute(request: BrowserAutomationExecutionRequest, context?: BrowserCommandScope) {
    const runtime = runtimeFor(request);
    const engineGeneration = input.adapter.getNavigationGeneration?.(request) ?? 0;
    // The request binds the page generation below. A new page alone is not a
    // human handback or an uncertain effect requiring recovery observation.
    runtime.navigationGeneration = engineGeneration;
    const controlEpoch = owners.getControlEpoch(request);
    if (owners.isObservationHeld(request)) await owners.tryReleaseConfidentiality(request);

    if (NOT_IMPLEMENTED_ACTIONS.has(request.actionKind)) {
      return failureResult(runtime, request, controlEpoch, 'not_implemented');
    }

    // BA-6 supportedOperations negotiation: fail closed UP-FRONT (before lease acquisition or any
    // dispatch) when the bound adapter/host version does not support this operation. This is the
    // precise-reason fail-closed for engine-skew / mixed host versions — never a silent mis-route.
    if (input.adapter.supportedOperations && !input.adapter.supportedOperations.has(request.actionKind)) {
      return failureResult(runtime, request, controlEpoch, 'unsupported_action');
    }

    const mutating = isBrowserAutomationMutatingActionKind(request.actionKind);
    // A page dialog suspends the CDP operation which opened it. Its exact-ID human reply
    // continues that operation; acquiring input again would deadlock behind the pending click.
    // The sidecar interaction owner validates the pending dialog before any reply is sent.
    const humanDialogAnswer = request.requestedBy === 'user' && request.actionKind === 'answerDialog';
    const ownsInput = mutating && !humanDialogAnswer;

    const requestedBy = request.requestedBy === 'user' ? 'human' : 'agent';
    if (!ownsInput && runtime.inputControl.isClosed()) return failureResult(runtime, request, controlEpoch, 'view_closed');
    // A form is read to be sent next. While the person has the page that is refused, so it is before the form is read out.
    if (requestedBy === 'agent' && request.actionKind === 'queryElements' && request.payload?.form === true
      && runtime.inputControl.getStatus().controller === 'human') {
      return failureResult(runtime, request, controlEpoch, 'human_interrupted');
    }
    const requestedGeneration = request.navigationGeneration;
    if ((mutating || requestedGeneration !== undefined) && requestedGeneration !== runtime.navigationGeneration) {
      return failureResult(runtime, request, controlEpoch, 'stale_navigation');
    }

    const navigationGenerationBefore = runtime.navigationGeneration;
    const navigationGenerationAfter = navigationGenerationBefore;

    let inputAdmitted = false;
    const effect = async (signal: AbortSignal) => {
      if (ownsInput) {
        inputAdmitted = true;
        runtime.activeAutomationRequestId = request.automationRequestId;
        runtime.activeRequesterRef = request.requesterRef;
        runtime.activeController = projectAutomationRequesterToController(request.requestedBy);
        runtime.activeActionKind = request.actionKind;
        emitController(request);
      }
      try {
        return await executeBrowserAutomationAction({
          request,
          adapter: input.adapter,
          controlEpoch,
          navigationGenerationBefore,
          navigationGenerationAfter,
          getNavigationGenerationAfter: () => input.adapter.getNavigationGeneration?.(request) ?? navigationGenerationBefore,
          now,
          generateTimelineEntryId,
          executionContext: { ...context, signal, ...(request.timeoutMs === undefined ? {} : { deadlineMs: now() + request.timeoutMs }),
            onActiveTarget: target => {
              if (!mutating || signal.aborted || runtime.activeAutomationRequestId !== request.automationRequestId) return;
              const parsed = BrowserActiveTargetV1Schema.safeParse(target);
              if (!parsed.success) return;
              runtime.activeTarget = parsed.data;
              emitController(request);
            } },
        });
      } finally {
        if (ownsInput) {
          runtime.activeAutomationRequestId = null;
          runtime.activeRequesterRef = null;
          runtime.activeController = null;
          runtime.activeActionKind = null;
          runtime.activeTarget = null;
        }
      }
    };

    const wasUncertainBeforeRead = runtime.inputControl.getStatus().uncertain;
    try {
      // These explicit human reads return to the requesting viewer even during its confidential
      // hold. Keep them in the existing drain; agent observation still uses observeWhile.
      const humanInteractionRead = request.requestedBy === 'user'
        && (request.actionKind === 'clipboardRead' || request.actionKind === 'download' || request.actionKind === 'getInteractionState');
      const readOutcome = ownsInput ? undefined : await runtime.inputControl.readUntilClosed(
        signal => humanInteractionRead || humanDialogAnswer
          ? runtime.inputControl.drainWhile(() => effect(signal))
          : runtime.inputControl.observeWhile(() => effect(signal),
            outcome => outcome.interruptionCompletion === 'uncertain' ? 'unknown' : 'known'),
        context?.signal,
      );
      if (!ownsInput && !readOutcome) {
        const refusal = runtime.inputControl.getObservationFailure('agent');
        return failureResult(runtime, request, controlEpoch, refusal ? browserAdmissionError(refusal) : 'policy_denied');
      }
      const execution = ownsInput ? await runtime.inputControl.execute({
        requestedBy,
        ...(request.actionKind === 'click' && BrowserExactReviewedClickPayloadV1Schema.safeParse(request.payload).success
          ? { requiresObservation: 'during_effect' as const } : {}),
        signal: context?.signal,
        effect,
        classifyCompletion: (outcome, signal) => outcome.result.interactionResult?.kind === 'submission' || outcome.interruptionCompletion === 'stopped' ? 'known'
          : signal.aborted || outcome.interruptionCompletion === 'uncertain' || outcome.result.status === 'canceled' ? 'unknown' : 'known',
      }) : { ok: true as const, value: readOutcome!, interrupted: context?.signal?.aborted ?? false, reason: undefined };
      if (!execution.ok) {
        return failureResult(runtime, request, controlEpoch, browserAdmissionError(execution.errorCode));
      }
      const outcome = execution.value;
      const completion = outcome.interruptionCompletion ?? 'uncertain';
      if (execution.interrupted) {
        const controlEpochAfter = owners.getControlEpoch(request);
        if (outcome.result.interactionResult?.kind === 'submission') {
          appendTimeline(runtime, { ...outcome.timelineEntry, controlEpochAfter });
          return { ...outcome.result, controlEpochAfter };
        }
        const cancelReason = execution.reason === 'view_closed' || execution.reason === 'owner_disconnected'
          ? execution.reason : 'user_canceled';
        const result = BrowserAutomationActionResultV1Schema.parse({ ...outcome.result,
          status: 'canceled', errorCode: cancelReason, controlEpochAfter,
          resultSummary: { ...outcome.result.resultSummary, completion },
        });
        appendTimeline(runtime, BrowserAutomationTimelineEntryV1Schema.parse({ ...outcome.timelineEntry,
          status: 'canceled', reasonCode: cancelReason, controlEpochAfter: result.controlEpochAfter,
          resultSummary: { ...outcome.timelineEntry.resultSummary, completion },
        }));
        return result;
      }
      appendTimeline(runtime, outcome.timelineEntry);
      if (outcome.result.status === 'succeeded' && isBrowserAutomationPageObservationV1(request)
        && owners.getControlEpoch(request) === controlEpoch
        && outcome.result.navigationGenerationBefore === outcome.result.navigationGenerationAfter
        && (input.adapter.getNavigationGeneration?.(request) ?? 0) === outcome.result.navigationGenerationAfter) {
        const wasUncertain = runtime.inputControl.getStatus().uncertain;
        if (runtime.inputControl.observe(controlEpoch) && wasUncertain) emitController(request);
      }
      return outcome.result;
    } finally {
      if (ownsInput) {
        if (runtime.inputControl.isClosed()) runtimes.delete(browserViewKey(request));
        else if (inputAdmitted) emitController(request);
      } else if (!runtime.inputControl.isClosed() && !wasUncertainBeforeRead && runtime.inputControl.getStatus().uncertain) emitController(request);
    }
  }

  async function recordHumanInput(cancelInput: BrowserAutomationViewRef & BrowserControllerAuthority & Readonly<{ viewerId?: string }>): Promise<BrowserAutomationCancelResult> {
    const runtime = runtimeFor(cancelInput);
    const activeRequesterRef = runtime.activeRequesterRef;
    const interruption = runtime.inputControl.takeOver();
    // The screen that asks gets control, also from another person's screen. That screen's held
    // pointer is let go, and its later input is refused until it asks in turn.
    const replacesViewer = cancelInput.viewerId !== undefined && runtime.humanViewers.has(cancelInput.viewerId)
      && runtime.humanViewerId !== cancelInput.viewerId;
    const previousViewerId = runtime.humanViewerId;
    if (replacesViewer) runtime.humanViewerId = cancelInput.viewerId ?? null;
    else adoptSoleHumanViewer(runtime);
    if (replacesViewer && previousViewerId !== null) await releasePhysicalInput(cancelInput, runtime, interruption);
    runtime.activeTarget = null;
    emitController(cancelInput);
    // Provenance is stored atomically with admission. Routes retain the authenticated
    // caller; approval to yield control does not turn an agent into a present user.
    if (runtime.activeAutomationRequestId && !activeRequesterRef) {
      return { ok: false, errorCode: 'owner_mismatch' };
    }
    const result = await interruption;
    return result.active || result.completion === 'unknown' ? { ok: true, completion: result.completion === 'known' ? 'stopped' : 'uncertain' }
      : { ok: false, errorCode: 'no_active_action' };
  }
  return {
    getInputControl: view => owners.getInputControl(view),
    async prepareConfidentialFill(request, context) {
      if (!input.adapter.prepareConfidentialFill) return { status: 'refused', code: 'field_verification_unsupported' };
      const runtime = runtimeFor(request);
      if (runtime.inputControl.isClosed()) return { status: 'refused', code: 'target_unavailable' };
      // A retained page-secret hold blocks observation, not a fresh reviewed human fill.
      // Only overlapping preparations are refused; the shared input owner still serializes input.
      if (runtime.confidentialPreparationActive) return { status: 'refused', code: 'observation_unavailable' };
      runtime.confidentialPreparationActive = true;
      const alreadyHeld = owners.isObservationHeld(request);
      const clearUnusedHold = () => {
        if (!alreadyHeld && runtime.inputControl.clearConfidentialityHold()) emitController(request);
      };
      const abandonPreparation = () => {
        runtime.confidentialPreparationActive = false;
        clearUnusedHold();
      };
      try {
        const hold = owners.acquireConfidentiality(request);
        emitController(request);
        await hold;
      }
      catch { abandonPreparation(); return { status: 'refused', code: 'observation_unavailable' }; }
      if (context?.signal?.aborted || runtime.inputControl.isClosed()) {
        abandonPreparation(); return { status: 'refused', code: 'target_changed' };
      }
      let prepared: BrowserConfidentialFillPreparation;
      try { prepared = await input.adapter.prepareConfidentialFill(request); }
      catch { abandonPreparation(); return { status: 'refused', code: 'target_unavailable' }; }
      if ('status' in prepared) { abandonPreparation(); return prepared; }
      const target = prepared;
      let finished = false;
      owners.setConfidentialitySafetyCheck(request, () => target.isSafe?.() ?? Promise.resolve(false));
      const current = () => !finished && !runtime.inputControl.isClosed() && !context?.signal?.aborted;
      const submit = target.submit;
      let filled = false;
      let issued = false;
      return {
        ...(target.nativeObservation === 'not_observable' ? { nativeObservation: 'not_observable' as const } : {}),
        async fill(value, signal) {
          if (issued) return { status: 'refused', code: 'approval_changed' };
          if (signal?.aborted || context?.signal?.aborted) return { status: 'canceled', code: 'canceled' };
          if (!current()) return { status: 'refused', code: 'target_changed' };
          const result = await runtime.inputControl.execute({ requestedBy: 'human', signal,
            effect: async physicalSignal => {
              if (physicalSignal.aborted || context?.signal?.aborted) return { status: 'canceled', code: 'canceled' } satisfies SecretFillSettlementV1;
              if (!current()) return { status: 'refused', code: 'target_changed' } satisfies SecretFillSettlementV1;
              issued = true;
              try { return SecretFillSettlementV1Schema.parse(await target.fill(value, physicalSignal)); }
              catch { return { status: 'unknown', code: 'delivery_unknown' } satisfies SecretFillSettlementV1; }
            },
            classifyCompletion: result => result.status === 'unknown' ? 'unknown' : 'known',
          });
          if (!result.ok) return { status: 'refused', code: 'target_changed' };
          filled = result.value.status === 'filled';
          return result.value;
        },
        ...(submit && request.submit ? { async submit(signal?: AbortSignal) {
          if (!filled || signal?.aborted || !current()) return { status: 'refused', code: 'submit_refused' } as const;
          filled = false;
          const result = await runtime.inputControl.execute({ requestedBy: 'human', signal,
            effect: async physicalSignal => {
              if (physicalSignal.aborted || !current()) return { status: 'refused', code: 'submit_refused' } as const;
              try { return await submit(physicalSignal); }
              catch { return { status: 'unknown', code: 'submit_unknown' } as const; }
            }, classifyCompletion: value => value.status === 'unknown' ? 'unknown' : 'known',
          });
          return result.ok ? result.value : { status: 'refused', code: 'submit_refused' } as const;
        } } : {}),
        async finish() {
          if (finished) return;
          finished = true;
          try {
            await target.finish();
            if (!issued) clearUnusedHold();
            else await owners.tryReleaseConfidentiality(request);
          } finally {
            runtime.confidentialPreparationActive = false;
            emitController(request);
          }
        },
      };
    },
    execute,
    async executeControlCommand(view, authority, dispatch) {
      const runtime = runtimeFor(view);
      if (view.kind === 'focusView') {
        const errorCode = runtime.inputControl.getObservationFailure(authority === 'present_user' ? 'human' : 'agent');
        if (errorCode) return { ok: false, errorCode };
        const value = await runtime.inputControl.drainWhile(dispatch);
        return { ok: true, value, interrupted: false, completion: classifyBrowserCommandCompletion(value) };
      }
      if (authority === 'present_user') await recordHumanInput({ ...view, authority });
      const navigationGeneration = input.adapter.getNavigationGeneration?.(view) ?? 0;
      runtime.navigationGeneration = navigationGeneration;
      try {
        return await runtime.inputControl.execute({
          requestedBy: authority === 'present_user' ? 'human' : 'agent',
          // Control commands address the view/history/URL, never coordinates or a DOM
          // locator from a previous observation. Native page changes must not gate them.
          requiresObservation: false,
          effect: async signal => {
            emitController(view);
            // The engine bridge interrupts pending navigation on cancellation, then drains
            // its physical acknowledgement before the input owner admits the next command.
            return await dispatch(signal);
          },
          classifyCompletion: classifyBrowserCommandCompletion,
        });
      } finally { emitController(view); }
    },
    cancelActive: recordHumanInput,
    recordHumanInput,
    claimViewerInput(view) {
      const runtime = runtimeFor(view);
      if (view.controlEpoch !== undefined && view.controlEpoch !== runtime.inputControl.getStatus().controlEpoch) {
        return { ok: false, reasonCode: 'stale_control' };
      }
      if (runtime.humanViewerId !== null && runtime.humanViewerId !== view.viewerId) {
        return { ok: false, reasonCode: 'viewer_not_controlling' };
      }
      if (runtime.humanViewerId !== view.viewerId) {
        runtime.humanViewerId = view.viewerId;
        emitController(view);
      }
      return { ok: true };
    },
    isViewerControlling(view) {
      const runtime = runtimes.get(browserViewKey(view));
      return runtime?.humanViewerId === view.viewerId && controllerState(view, runtime).controller === 'human';
    },
    registerViewer(view) {
      const runtime = runtimeFor(view);
      if (view.watchOnly) { runtime.watchers.add(view.viewerId); return; }
      runtime.humanViewers.add(view.viewerId);
      if (adoptSoleHumanViewer(runtime)) emitController(view);
    },
    hasSessionViewer: browserSessionId => [...runtimes.values()]
      .some(runtime => runtime.view.browserSessionId === browserSessionId && runtime.humanViewers.size + runtime.watchers.size > 0),
    async releaseViewerInput(view) {
      const runtime = runtimes.get(browserViewKey(view));
      if (!runtime || runtime.watchers.delete(view.viewerId)) return;
      const wasConnected = runtime.humanViewers.delete(view.viewerId);
      const wasControlling = runtime.humanViewerId === view.viewerId;
      if (!wasControlling && wasConnected && adoptSoleHumanViewer(runtime)) emitController(view);
      // Toolbar commands can hold human control before this viewer sends stream input.
      // Its last stream disconnect is the same withdrawal boundary as a claimed viewer.
      if (!wasControlling && !(wasConnected && runtime.humanViewers.size === 0 && runtime.humanViewerId === null)) return;
      runtime.humanViewerId = null;
      if (runtime.inputControl.getStatus().controller !== 'human') return;
      if (!await releasePhysicalInput(view, runtime, runtime.inputControl.takeOver('owner_disconnected'))) return;
      // A different live viewer may claim control while the old pointer is draining.
      if (runtime.humanViewerId !== null) return;
      if (runtime.inputControl.handBack()) emitController(view);
    },
    async handBack(view) {
      const runtime = runtimeFor(view);
      // Retire the viewer before draining, so no new held input can overtake its release.
      runtime.humanViewerId = null;
      if (!await releasePhysicalInput(view, runtime, runtime.inputControl.takeOver())) return { ok: false };
      if (!runtime.inputControl.handBack()) return { ok: false };
      emitController(view);
      return { ok: true };
    },
    getStatus(view) {
      const runtime = runtimeFor(view);
      return controllerState(view, runtime);
    },
    closeView,
    dispose() {
      unsubscribeViewLifecycle?.();
      for (const runtime of runtimes.values()) {
        void releasePhysicalInput(runtime.view, runtime, runtime.inputControl.close('owner_disconnected'));
      }
      eventListeners.clear();
    },
    getRuntimeStats: () => ({ runtimeCount: runtimes.size }),
    getTimeline(view) {
      const runtime = runtimeFor(view);
      return BrowserAutomationTimelineV1Schema.parse({
        v: 1,
        browserSessionId: view.browserSessionId,
        viewId: view.viewId,
        maxEntries: TIMELINE_MAX_ENTRIES,
        entries: runtime.timeline,
      });
    },
    getSupportedOperations: () => input.adapter.supportedOperations ?? null,
    subscribeBrowserEvents(listener) { eventListeners.add(listener); return () => { eventListeners.delete(listener); }; },
  };
}
