import type { NotifyExecutionRunPublicStateUpdate } from '../publicState';
import { randomUUID } from 'node:crypto';
import { stopExecutionRunTurnForReplacement, waitForPublishedExecutionRunTurn } from '../pending/retainedExecutionRunInputDelivery';

import type { ExecutionBudgetRegistry } from '@/daemon/executionBudget/ExecutionBudgetRegistry';
import type {
  BackendTargetRefV1,
  ExecutionRunResultContractV1,
  SessionInputCausalPermissionAuthorityV1,
} from '@happier-dev/protocol';
import { normalizeStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { raceWithAbort } from '@happier-dev/cli-common/plugins/http';

import type { ACPMessageData, ACPProvider } from '@/api/session/sessionMessageTypes';
import type { StreamedTranscriptWriterSession } from '@/api/session/streamedTranscriptWriter';
import type { ExecutionRunState } from '../executionRunTypes';
import type { ExecutionRunController } from '@/agent/executionRuns/controllers/types';
import {
  appendExecutionRunControllerHostBarrier,
  readExecutionRunControllerHostBarrier,
  raceExecutionRunControllerFailure,
  throwIfExecutionRunControllerFailed,
} from '@/agent/executionRuns/controllers/failureSignal';
import type { FinishExecutionRun } from '../executionRunFinishRun';
import { dispatchExecutionRunInput } from '../takeExecutionRunInput';
import type { ExecutionRunEnsureFailureDetails } from '../ensureExecutionRun';
import { resumeBackendControllerForResumableRun, type ExecutionRunResumeMaterializationHooks } from '../resumeBackendController';
import { createRunSteerUnavailable, isAbortLikeError, normalizeExecutionRunSendDelivery, readExactInFlightRunInputRefusal, resolveInFlightDeliveryAction } from '../turnDelivery';
import type { ExecutionRunHostRuntime } from '../executionRunHostRuntime';
import {
  bindExecutionRunInputPermissionStore,
  createStandaloneExecutionRunPermissionStore,
  type ExecutionRunPermissionRequestStore,
  type ExecutionRunPermissionRequestStoreProvider,
} from '../executionRunPermissionResponseTarget';
import type { AgentStateResponseTargetDispatch } from '@/agent/permissions/agentStateRequestStore';
import { resolveExecutionRunIntentProfile, resolveExecutionRunIntentProfileFromCatalog, type ExecutionRunProfileContributionCatalog } from '@/agent/executionRuns/profiles/intentRegistry';
import type { ExecutionRunTranscriptPublisher } from '../executionRunTranscriptPublisher';
import { isExecutionRunTranscriptCustodyError } from '../executionRunTranscriptPublisher';
import { isExecutionRunControllerCurrent, settleExecutionRunController } from '../settleExecutionRunController';
import { createExecutionRunDiagnosticError, createExecutionRunRefusedToolDiagnostic, projectExecutionRunError, readExecutionRunRefusedTool } from '../errors';
import { buildExecutionRunResultContractPrompt } from '@happier-dev/protocol/execution/runs/resultContract';
import { projectExecutionRunWorkflowInputAcceptance, projectExecutionRunWorkflowTurnStart, type ExecutionRunWorkflowObservationSink } from '../executionRunWorkflowObservation';
import { createExactTurnUsageAccumulator } from '@/usage/exactTurnUsage';
import { publishExecutionRunTurn } from '../publishExecutionRunTurn';
import type { ReviewRunCommentService } from '@/agent/executionRuns/profiles/review/reviewComments';
import { readRuntimeTurnFailureAlreadySurfacedEvent } from '@happier-dev/agent-session-host/runtimeTurnOperations';
import { resolveExecutionRunInputAuthority } from '@/agent/executionRuns/policy/executionRunPermissionDecision';
import { projectExecutionRunInputTurn } from '../runOccurrenceWitness';
import { readExecutionRunTurnResult } from '../turnResult';
import { logger } from '@/ui/logger';

export async function sendBackendLongLivedRun(args: Readonly<{
  runId: string;
  reviewComments?: ReviewRunCommentService;
  params: Readonly<{
    message: string;
    signal?: AbortSignal;
    resume?: boolean;
    delivery?: unknown;
    localInputId?: string;
    resultContract?: ExecutionRunResultContractV1;
    structuredInput?: import('@happier-dev/protocol').HappierStructuredInputV1;
    causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
    actionRequestId?: string;
    actionRequestAttributionV1?: import('@happier-dev/protocol/actions/actionRequestAttributionV1').ActionRequestAttributionV1;
    effectiveCallerPermissionMode?: string;
    workflowObservationSink?: ExecutionRunWorkflowObservationSink;
    projectLaunchContext?: import('@/agent/runtime/registry/engineRegistryTypes').ExecutionRunProjectLaunchContext;
  }>;
  runs: Map<string, ExecutionRunState>;
  controllers: Map<string, ExecutionRunController>;
  budgetRegistry: ExecutionBudgetRegistry | null;
  createRuntime: (opts: ExecutionRunResumeMaterializationHooks & {
    runId?: string;
    controllerOccurrenceId: string;
    backendId: string;
    backendTarget?: BackendTargetRefV1;
    permissionMode: string;
    causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
    actionRequestAttributionV1?: import('@happier-dev/protocol/actions/actionRequestAttributionV1').ActionRequestAttributionV1;
    accountSettings?: Readonly<Record<string, unknown>> | null;
  }) => ExecutionRunHostRuntime;
  maxTurns: number | null;
  getNowMs: () => number;
  finishRun: FinishExecutionRun;
  sendAcp: ExecutionRunTranscriptPublisher;
  parentProvider: ACPProvider;
  streamedTranscriptSession: StreamedTranscriptWriterSession | null;
  getPermissionRequestStore?: ExecutionRunPermissionRequestStoreProvider | null;
  permissionRequestStore?: ExecutionRunPermissionRequestStore;
  handlePermissionResponseTarget?: (dispatch: AgentStateResponseTargetDispatch) => Promise<boolean>;
  writeActivityMarker: (runId: string, nowMs: number, opts?: Readonly<{ force?: boolean; resumed?: boolean }>) => Promise<void>;
  onPublicStateUpdated?: NotifyExecutionRunPublicStateUpdate;
  profileCatalog?: ExecutionRunProfileContributionCatalog;
  readNativeOfferedModel?: ExecutionRunController['readNativeOfferedModel'];
  nativeModelRegistry?: ExecutionRunController['nativeModelRegistry'];
  authorizeProviderEffect?: () => Promise<{ ok: boolean; errorCode?: string; error?: string }>;
  }>): Promise<{ ok: boolean; errorCode?: string; error?: string; details?: ExecutionRunEnsureFailureDetails }
    & Pick<NonNullable<ExecutionRunState['error']>, 'failureCause' | 'runtimeIssueV1'>> {
  const failureContext = { runId: args.runId,
    requestId: args.params.actionRequestId ?? args.params.actionRequestAttributionV1?.requestRef };
  const admittedController = args.controllers.get(args.runId) ?? null;
  if (
    args.params.resume !== true
    && admittedController?.kind === 'backend'
    && !admittedController.runtimeId
    && admittedController.provisioningPromise
  ) {
    await admittedController.provisioningPromise;
  }
  const run = args.runs.get(args.runId);
  if (!run) return { ok: false, errorCode: 'execution_run_not_found', error: 'Not found' };
  if (run.sessionId === null) {
    const authority = resolveExecutionRunInputAuthority({ permissionMode: run.permissionMode,
      ...(Object.hasOwn(args.params, 'causalPermissionAuthority') ? { causalPermissionAuthority: args.params.causalPermissionAuthority } : {}),
      ...(args.params.effectiveCallerPermissionMode !== undefined ? { effectiveCallerPermissionMode: args.params.effectiveCallerPermissionMode } : {}),
    });
    if (!authority.ok) return authority;
    args = { ...args, params: { ...args.params, causalPermissionAuthority: authority.causalPermissionAuthority,
      effectiveCallerPermissionMode: authority.effectiveCallerPermissionMode } };
  }
  const wantsResume = args.params.resume === true;
  let delivery = normalizeExecutionRunSendDelivery(args.params.delivery);
  if (run.status !== 'running' && !(wantsResume && run.retentionPolicy === 'resumable')) {
    return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not running' };
  }
  if (run.runClass !== 'long_lived' && !(wantsResume && run.retentionPolicy === 'resumable')) {
    return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not supported' };
  }

  const ctrl = args.controllers.get(args.runId) ?? null;
  if (ctrl && ctrl.kind === 'voice_agent') {
    return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not supported' };
  }

  const backendCtrl = ctrl && ctrl.kind === 'backend' ? ctrl : null;

  // Terminal publication precedes controller settlement; only a running occurrence
  // can be reused. Recovery must load the retained native identity into a new one.
  if (run.status !== 'running' || !backendCtrl || !backendCtrl.runtimeId) {
    if (wantsResume && run.retentionPolicy === 'resumable') {
      const resumed = await resumeBackendControllerForResumableRun({
        runId: args.runId,
        run,
        runs: args.runs,
        controllers: args.controllers,
        budgetRegistry: args.budgetRegistry,
        createRuntime: args.createRuntime,
        sendAcp: args.sendAcp,
        parentProvider: args.parentProvider,
        streamedTranscriptSession: args.streamedTranscriptSession,
        getPermissionRequestStore: args.getPermissionRequestStore,
        writeActivityMarker: args.writeActivityMarker,
        getNowMs: args.getNowMs,
        profileCatalog: args.profileCatalog,
        readNativeOfferedModel: args.readNativeOfferedModel,
        nativeModelRegistry: args.nativeModelRegistry,
        ...(args.params.projectLaunchContext ? { projectLaunchContext: args.params.projectLaunchContext } : {}),
        ...(args.params.causalPermissionAuthority
          ? { causalPermissionAuthority: args.params.causalPermissionAuthority }
          : {}),
        ...(args.onPublicStateUpdated ? { onPublicStateUpdated: args.onPublicStateUpdated } : {}),
        requireReplayCapture: run.runClass === 'long_lived',
        onModelOutput: () => {
          void args.writeActivityMarker(args.runId, args.getNowMs());
        },
      });
      if (!resumed.ok) return resumed;
    } else {
      return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not running' };
    }
  }

  const ctrl2 = args.controllers.get(args.runId) ?? null;
  if (!ctrl2 || ctrl2.kind !== 'backend' || !ctrl2.runtimeId) {
    return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not running' };
  }
  if (ctrl2.cancelled) return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not running' };
  if (ctrl2.delegatedTurn) return { ok: false, errorCode: 'execution_run_busy', error: 'Run is busy' };
  if (ctrl2.initialPendingInputAdmission) {
    const admissionBarrier = ctrl2.initialPendingInputAdmission;
    // Unconfirmed is a note on the first message, not a reason to hold this one back.
    await admissionBarrier;
    if (
      ctrl2.cancelled
      || args.controllers.get(args.runId) !== ctrl2
      || args.runs.get(args.runId)?.status !== 'running'
    ) {
      return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not running' };
    }
    if (ctrl2.initialPendingInputAdmission === admissionBarrier) {
      ctrl2.initialPendingInputAdmission = undefined;
    }
  }

  const publishInputTurns = (error?: ExecutionRunState['error']): void => {
    if (!ctrl2.inputTurnOccurrenceId) return;
    const currentRun = args.runs.get(args.runId);
    if (!currentRun) return;
    args.runs.set(args.runId, {
      ...currentRun,
      ...(error ? { error } : {}),
      inputTurns: {
        occurrenceId: ctrl2.inputTurnOccurrenceId,
        ...(ctrl2.currentInputTurn ? { current: projectExecutionRunInputTurn(ctrl2.currentInputTurn) } : {}),
        ...(ctrl2.lastInputTurn ? { last: projectExecutionRunInputTurn(ctrl2.lastInputTurn) } : {}),
      },
    });
    args.onPublicStateUpdated?.(args.runId);
  };

  if (args.authorizeProviderEffect) {
    const admission = await args.authorizeProviderEffect();
    if (!admission.ok) return admission;
  }

  if (ctrl2.delegatedTurn) return { ok: false, errorCode: 'execution_run_busy', error: 'Run is busy' };

  const readRetiredRefusal = () => {
    const currentRun = args.runs.get(args.runId);
    if (!ctrl2.cancelled && args.controllers.get(args.runId) === ctrl2 && currentRun?.status === 'running') return null;
    const error = currentRun?.error;
    return error ? { ok: false, errorCode: error.code, error: error.message,
      ...(error.failureCause ? { failureCause: error.failureCause } : {}) }
      : { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not running' };
  };

  const { causalPermissionAuthority, actionRequestAttributionV1, effectiveCallerPermissionMode } = args.params;
  const inputContext = causalPermissionAuthority || actionRequestAttributionV1 || effectiveCallerPermissionMode !== undefined
    ? { ...(causalPermissionAuthority ? { causalPermissionAuthority } : {}),
        ...(actionRequestAttributionV1 ? { actionRequestAttributionV1 } : {}),
        ...(effectiveCallerPermissionMode !== undefined ? { effectiveCallerPermissionMode } : {}) }
    : undefined;
  const dispatchTarget = { runs: args.runs, runId: args.runId, backend: ctrl2.backend };
  const arrivedDuringTurn = ctrl2.turnInFlight;
  const inputAdmission = Promise.withResolvers<void>();
  const settleInputAdmission = () => {
    if (ctrl2.directTurnAdmission?.settled === inputAdmission.promise) ctrl2.directTurnAdmission = undefined;
    inputAdmission.resolve();
  };
  const waitUntilReady = (settled: Promise<void>) =>
    raceWithAbort(Promise.race([settled, ctrl2.terminalPromise]), args.params.signal);
  const busy = { ok: false as const, errorCode: 'execution_run_busy', error: 'Run is busy' };
  const cancelled = { ok: false as const, errorCode: 'cancelled', error: 'Execution run send cancelled' };
  while (ctrl2.turnInFlight || ctrl2.directTurnAdmission) {
    const exactRefusal = readExactInFlightRunInputRefusal(args.params);
    if (exactRefusal) return exactRefusal;
    if (ctrl2.turnCancelReason === 'outcome_unknown') return busy;
    const activeEpoch = ctrl2.turnEpoch;
    const admission = ctrl2.directTurnAdmission;
    if (admission) {
      try {
        await waitUntilReady(admission.settled);
      } catch {
        return cancelled;
      }
      const retired = readRetiredRefusal();
      if (retired) return retired;
      continue;
    }
    const completion = ctrl2.directTurnCompletion;
    const action = resolveInFlightDeliveryAction({ delivery, hasSteer: typeof ctrl2.backend.steerInput === 'function' });
    if (args.params.signal?.aborted) {
      return { ok: false, errorCode: 'cancelled', error: 'Execution run send cancelled' };
    }
    if (action === 'steer_unavailable') {
      const { code, message } = projectExecutionRunError(createRunSteerUnavailable(), failureContext);
      return { ok: false, errorCode: code, error: message };
    }
    if (action === 'steer') {
      try {
        const result = await dispatchExecutionRunInput({
          ...dispatchTarget,
          operation: 'steerInput',
          runtimeId: ctrl2.runtimeId!,
          input: {
            text: args.params.message,
            ...(args.params.structuredInput ? { structuredInput: normalizeStrictJsonValue(args.params.structuredInput) } : {}),
          },
          context: inputContext,
        });
        if (result.status === 'admitted') {
          await args.writeActivityMarker(args.runId, args.getNowMs(), { force: true }).catch(() => {});
          return { ok: true };
        }
        // Refused for now: unless asked for this very turn, it waits for its own, where a lasting refusal is shown.
        if (delivery === 'steer' || completion?.epoch !== activeEpoch) {
          const error = projectExecutionRunError(createExecutionRunDiagnosticError(
            result.diagnostic, args.getNowMs(), run.backendId,
          ), { ...failureContext, inputRejected: true });
          return { ok: false, errorCode: error.code, error: error.message,
            ...(error.failureCause ? { failureCause: error.failureCause } : {}) };
        }
        delivery = 'prompt';
      } catch (e) {
        await args.writeActivityMarker(args.runId, args.getNowMs(), { force: true }).catch(() => {});
        // Once the provider steer has been invoked, a thrown error cannot prove
        // whether the provider applied it. Keep the existing turn exclusive so a
        // second steer cannot overlap or duplicate the first one.
        ctrl2.turnCancelReason = 'outcome_unknown';
        ctrl2.turnCancelEpoch = ctrl2.turnEpoch;
        const { failureCause } = projectExecutionRunError(e, failureContext);
        return {
          ok: false,
          ...(failureCause ? { failureCause } : {}),
          errorCode: 'execution_run_send_outcome_unknown',
          error: 'The steer may have been accepted before the provider response failed',
        };
      }
    }

    if (completion?.epoch !== activeEpoch) return busy;
    const interrupt = action === 'cancel_and_send';
    try {
      if (interrupt) {
        ctrl2.turnCancelReason = 'steer';
        ctrl2.turnCancelEpoch = activeEpoch;
        ctrl2.directTurnAdmission = { epoch: activeEpoch, settled: inputAdmission.promise };
        await stopExecutionRunTurnForReplacement(ctrl2, ctrl2.runtimeId, ctrl2.currentInputTurn?.turnId ?? ctrl2.lastInputTurn?.turnId);
      }
      await waitUntilReady(completion.settled);
    } catch (cause) {
      settleInputAdmission();
      if (args.params.signal?.aborted) return cancelled;
      const error = projectExecutionRunError(cause, failureContext);
      return { ok: false, errorCode: error.code, error: error.message,
        ...(error.failureCause ? { failureCause: error.failureCause } : {}) };
    } finally {
      if (interrupt && ctrl2.turnCancelEpoch === activeEpoch && ctrl2.turnCancelReason === 'steer') {
        ctrl2.turnCancelEpoch = null;
        ctrl2.turnCancelReason = null;
      }
    }
    const retired = readRetiredRefusal();
    if (retired || (ctrl2.turnInFlight && ctrl2.turnEpoch === activeEpoch) || (interrupt && ctrl2.turnEpoch !== activeEpoch)) {
      settleInputAdmission();
      return retired ?? busy;
    }
    if (interrupt) break;
  }

  if (args.params.signal?.aborted || (typeof args.maxTurns === 'number' && ctrl2.turnCount >= args.maxTurns)) {
    settleInputAdmission();
    if (args.params.signal?.aborted) return cancelled;
    return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Turn limit exceeded' };
  }

  const thisEpoch = ctrl2.turnEpoch + 1;
  const submittedInputId = args.params.localInputId?.trim();
  const turnId = `${args.runId}-turn-${thisEpoch}`;
  const permissionRequestStore = args.permissionRequestStore ?? (run.sessionId === null
    && !ctrl2.workflowRunId && args.handlePermissionResponseTarget
    ? ctrl2.standalonePermissionRequestStore ??= createStandaloneExecutionRunPermissionStore(args.runId)
    : undefined);
  // A busy send can omit a caller ID. Once it starts a new turn, the host's
  // existing native input ID also identifies its public result.
  const nativeInputId = submittedInputId || (ctrl2.backend.subscribeRuntimeEvents || permissionRequestStore ? randomUUID() : null);
  const localInputId = submittedInputId || (arrivedDuringTurn ? nativeInputId : null);
  const previousTurnId = ctrl2.lastInputTurn?.turnId;
  const releaseTurnInteraction = (): void => {
    const binding = ctrl2.currentInputPermissionRequestStore;
    if (binding?.turnId !== turnId) return;
    ctrl2.currentInputPermissionRequestStore = undefined;
    binding.releaseResponseTarget();
  };
  const clearWorkflowObservation = (): void => {
    if (localInputId && ctrl2.workflowObservation?.localInputId === localInputId) {
      ctrl2.workflowObservation = undefined;
    }
  };
  ctrl2.turnEpoch = thisEpoch;
  ctrl2.turnInFlight = true;
  ctrl2.directTurnAdmission = { epoch: thisEpoch, settled: inputAdmission.promise };
  ctrl2.buffer = '';
  ctrl2.turnResultContract = args.params.resultContract;
  ctrl2.sidechainStreamBuffer = '';
  ctrl2.sidechainStreamKey = '';
  if (localInputId) {
    ctrl2.inputTurnOccurrenceId ??= randomUUID();
    ctrl2.currentInputTurn = {
      turnId,
      inputIds: [localInputId],
      state: 'active',
    };
    if (args.params.workflowObservationSink) {
      ctrl2.workflowObservation = {
        workflowRunId: args.params.workflowObservationSink.workflowRunId,
        localInputId,
        sink: args.params.workflowObservationSink,
        usage: createExactTurnUsageAccumulator(),
      };
    }
  }
  if (nativeInputId && permissionRequestStore && args.handlePermissionResponseTarget) {
    const pending = ctrl2.currentInputPermissionRequestStore;
    const isProvisionedInput = pending?.turnId === undefined && pending?.localInputId === nativeInputId
      && pending.store === permissionRequestStore;
    if (pending && isProvisionedInput) {
      ctrl2.currentInputPermissionRequestStore = { ...pending, turnId };
    } else {
      pending?.releaseResponseTarget();
      bindExecutionRunInputPermissionStore(ctrl2, { localInputId: nativeInputId, turnId, store: permissionRequestStore },
        args.handlePermissionResponseTarget);
    }
  }
  if (localInputId) publishInputTurns();

  ctrl2.turnCount += 1;
  // Persist the cumulative turn count so resuming cannot reset enforcement (for example maxTurns).
  const runAfterTurn = args.runs.get(args.runId);
  if (runAfterTurn) {
    args.runs.set(args.runId, { ...runAfterTurn, turnCount: ctrl2.turnCount });
  }
  if (!localInputId) args.onPublicStateUpdated?.(args.runId);
  // One effectful provider send only. A thrown error after invocation does not prove the
  // provider rejected the prompt, so replaying it here could execute the same input twice.
  const observedInputFailure: { current?: Readonly<{ kind: 'input-rejected' | 'input-custody-unknown'; cause: Error }> } = {};
  const unsubscribeInputObservation = nativeInputId
    ? ctrl2.backend.subscribeRuntimeEvents?.((event) => {
      if (event.kind === 'input-accepted') {
        if (localInputId && event.inputIds.includes(localInputId)) projectExecutionRunWorkflowInputAcceptance(ctrl2, args.runId, event);
      } else if (event.kind === 'turn-start') {
        projectExecutionRunWorkflowTurnStart(ctrl2, args.runId, event);
      } else if ((event.kind === 'input-rejected' || event.kind === 'input-custody-unknown')
        && event.inputIds.includes(nativeInputId)) {
        observedInputFailure.current = { kind: event.kind, cause: createExecutionRunDiagnosticError(
          event.kind === 'input-rejected' ? event.diagnostic : event.issue, event.emittedAtMs, run.backendId,
        ) };
      }
    }) : undefined;
  const runtimeLifetime = ctrl2.backend.getRuntimeLifetimeSignal();
  const releaseInputObservation = () => {
    unsubscribeInputObservation?.();
    runtimeLifetime.removeEventListener('abort', releaseInputObservation);
  };
  if (unsubscribeInputObservation) {
    if (runtimeLifetime.aborted) releaseInputObservation();
    else runtimeLifetime.addEventListener('abort', releaseInputObservation, { once: true });
  }
  let providerSendInvoked = false;
  const sendPromise = Promise.resolve().then(async () => {
    const resultPrompt = buildExecutionRunResultContractPrompt(args.params.resultContract);
    const profile = args.profileCatalog ? resolveExecutionRunIntentProfileFromCatalog(args.profileCatalog,
      run.intent, run.profileId, run.profileSourceCustody) : resolveExecutionRunIntentProfile(run.intent);
    if (submittedInputId) await profile.onBeforeRetainedInput?.({ start: run, localId: submittedInputId });
    const initialContext = ctrl2.turnCount === 1 ? profile.buildInitialInputContext?.({ start: run, structuredMeta: run.structuredMeta }) : '';
    const text = [initialContext, args.params.message, resultPrompt].filter(Boolean).join('\n\n');
    const outputSchema = profile.buildNativeOutputSchema?.(run);
    providerSendInvoked = true;
    return await dispatchExecutionRunInput({
      ...dispatchTarget,
      operation: 'deliverInput',
      runtimeId: ctrl2.runtimeId!,
      input: {
        text,
        ...(outputSchema ? { outputSchema } : {}),
        ...(args.params.structuredInput ? { structuredInput: normalizeStrictJsonValue(args.params.structuredInput) } : {}),
      },
      context: nativeInputId || args.params.resultContract
        ? { ...inputContext, ...(nativeInputId ? { localId: nativeInputId, turnId } : {}),
            ...(args.params.resultContract ? { resultContract: args.params.resultContract } : {}) }
        : inputContext,
    });
  });

  const answerStored = Promise.withResolvers<void>();
  const runCompletionLoop = async (): Promise<void> => {
    /** The Run stays working until the ended turn's answer is stored. */
    const endTurnOnceAnswerIsStored = () => {
      ctrl2.turnInFlight = false;
      ctrl2.initialInputPending = false;
      ctrl2.pendingHostBarrier = appendExecutionRunControllerHostBarrier(ctrl2, answerStored.promise, () => {
        if (isExecutionRunControllerCurrent({ runId: args.runId, controller: ctrl2, controllers: args.controllers })) {
          args.onPublicStateUpdated?.(args.runId);
        }
      });
    };
    const admitNextInput = async ({ instructions, localId }: Readonly<{ instructions: string; localId: string }>) => {
      // The next turn starts behind this answer.
      answerStored.resolve();
      const { actionRequestAttributionV1, workPermissionAuthority } = args.runs.get(args.runId)?.launch ?? {};
      const causalPermissionAuthority = workPermissionAuthority ?? args.params.causalPermissionAuthority;
      const result = await sendBackendLongLivedRun({ ...args,
        params: { message: instructions, localInputId: localId, ...(actionRequestAttributionV1 ? { actionRequestAttributionV1 } : {}),
          ...(causalPermissionAuthority ? { causalPermissionAuthority } : {}),
          ...(args.params.effectiveCallerPermissionMode !== undefined ? { effectiveCallerPermissionMode: args.params.effectiveCallerPermissionMode } : {}) },
      });
      return result.ok ? { status: 'accepted' as const } : {
        status: result.errorCode === 'execution_run_send_outcome_unknown' ? 'outcomeUnknown' as const : 'rejected' as const,
        code: result.errorCode, message: result.error,
      };
    };
    try {
      await waitForPublishedExecutionRunTurn(ctrl2);

      if (ctrl2.turnEpoch === thisEpoch) {
        endTurnOnceAnswerIsStored();
        if (
          ctrl2.turnCancelReason === 'outcome_unknown'
          && ctrl2.turnCancelEpoch === thisEpoch
        ) {
          ctrl2.turnCancelReason = null;
          ctrl2.turnCancelEpoch = null;
        }
      }
      await ctrl2.streamWriter?.flushAll({ reason: 'turn-end' });
      // Stop owns the terminal result once it cancels this controller. Runtime
      // disposal may release its completion waiter without an error.
      if (ctrl2.cancelled) return;

      const rawText = ctrl2.buffer.trim();
      const answered = readExecutionRunTurnResult(rawText, args.params.resultContract);
      // A retained Session already observed this exact input under its native
      // turn id. Keep that identity and its committed answer when adding the
      // direct caller's result, rather than creating a second host turn.
      const observedTurn = ctrl2.lastInputTurn?.turnId !== previousTurnId
        && (!localInputId || ctrl2.lastInputTurn?.inputIds.includes(localInputId))
        ? ctrl2.lastInputTurn : undefined;
      const completedTurnId = observedTurn?.turnId ?? turnId;
      const consumedWorkflowImageCount = ctrl2.currentInputTurn?.consumedWorkflowImageCount;
      releaseTurnInteraction();
      if (localInputId) {
        const error = observedTurn?.error ?? answered.error;
        ctrl2.lastInputTurn = {
          ...observedTurn,
          turnId: completedTurnId,
          inputIds: [localInputId],
          state: error ? 'failed' : 'completed',
          ...(!error && consumedWorkflowImageCount !== undefined ? { consumedWorkflowImageCount } : {}),
          ...(error ? { error } : answered.result ? { result: answered.result } : {}),
        };
        ctrl2.currentInputTurn = undefined;
        clearWorkflowObservation();
        publishInputTurns();
      }
      const structuredPublished = await publishExecutionRunTurn({
        runId: args.runId, turnId: completedTurnId, rawText, resultContract: args.params.resultContract,
        finishedAtMs: args.getNowMs(), controller: ctrl2,
        controllers: args.controllers, runs: args.runs, profileCatalog: args.profileCatalog,
        sendAcp: args.sendAcp, parentProvider: args.parentProvider,
        reviewComments: args.reviewComments,
        onPublicStateUpdated: args.onPublicStateUpdated, admitNextInput,
      });
      const streamed =
        Boolean(ctrl2.streamWriter) && ctrl2.sidechainStreamBuffer.trim().length > 0;
      // The retained Session may have written this turn's answer already.
      if (!structuredPublished && !streamed && !observedTurn?.committedResultLocalId && rawText.length > 0) {
        const localId = randomUUID();
        // The retained Session may finish this turn later. It finds the answer noted here and doesn't write it again.
        const openTurn = ctrl2.currentInputTurn;
        if (nativeInputId && openTurn?.inputIds.includes(nativeInputId)) ctrl2.currentInputTurn = { ...openTurn, committedResultLocalId: localId };
        await args.sendAcp(args.parentProvider, { type: 'message', message: rawText, sidechainId: run.sidechainId }, { localId });
      }
    } catch (e) {
      if (ctrl2.cancelled) return;
      const refusedTool = readExecutionRunRefusedTool(e);
      const failedTurn = readRuntimeTurnFailureAlreadySurfacedEvent(e);
      const replacing = ctrl2.turnCancelEpoch === thisEpoch && ctrl2.turnCancelReason === 'steer';
      // These end the turn, not the conversation.
      const replacedTurnFailed = replacing && failedTurn?.turnId === turnId;
      const turnDiagnostic = refusedTool ? createExecutionRunRefusedToolDiagnostic(refusedTool)
        : replacedTurnFailed || failedTurn?.diagnostic.code === 'agent_context_window_exceeded' ? failedTurn?.diagnostic : undefined;
      if (turnDiagnostic && ctrl2.turnEpoch === thisEpoch) {
        endTurnOnceAnswerIsStored();
        releaseTurnInteraction();
        if (localInputId && ctrl2.currentInputTurn) {
          ctrl2.lastInputTurn = { ...ctrl2.currentInputTurn, state: 'failed', error: projectExecutionRunError(e, failureContext) };
          ctrl2.currentInputTurn = undefined;
          clearWorkflowObservation();
          publishInputTurns();
        }
        if (await publishExecutionRunTurn({ runId: args.runId, turnId: failedTurn?.turnId ?? turnId, rawText: ctrl2.buffer,
          diagnostic: turnDiagnostic, resultContract: args.params.resultContract, finishedAtMs: args.getNowMs(), controller: ctrl2,
          controllers: args.controllers, runs: args.runs, profileCatalog: args.profileCatalog,
          sendAcp: args.sendAcp, parentProvider: args.parentProvider,
          reviewComments: args.reviewComments,
          onPublicStateUpdated: args.onPublicStateUpdated, admitNextInput,
        }) || refusedTool || replacedTurnFailed) return;
        answerStored.resolve();
      }
      if (isAbortLikeError(e)) {
        if (
          ctrl2.turnCancelReason === 'outcome_unknown'
          && ctrl2.turnCancelEpoch === thisEpoch
        ) {
          // The effectful send and its completion observer both ended ambiguously.
          // Keep this exact turn's custody for the existing terminal, liveness, or
          // explicit stop owner; accepting another input could duplicate the effect.
          await ctrl2.streamWriter?.flushAll({ reason: 'abort', interruptedReason: 'abort' });
          return;
        }
        // Long-lived runs are interactive: if a turn is cancelled/aborted, keep the run alive so
        // callers can retry or continue steering without losing the entire execution run.
        await ctrl2.streamWriter?.flushAll({ reason: 'abort', interruptedReason: replacing ? 'steer' : 'abort' });
        if (ctrl2.turnEpoch === thisEpoch) {
          ctrl2.turnInFlight = false;
          releaseTurnInteraction();
          if (localInputId && ctrl2.currentInputTurn?.turnId === turnId) {
            ctrl2.lastInputTurn = { ...ctrl2.currentInputTurn, state: 'cancelled' };
            ctrl2.currentInputTurn = undefined;
            clearWorkflowObservation();
            publishInputTurns();
          }
        }
        // Best-effort: clear steer markers if they were associated with this epoch.
        if (ctrl2.turnCancelReason === 'steer' && ctrl2.turnCancelEpoch === thisEpoch) {
          ctrl2.turnCancelReason = null;
          ctrl2.turnCancelEpoch = null;
        }
        return;
      }

      const observedFailure = observedInputFailure.current;
      const custodyUnknown = observedFailure?.kind === 'input-custody-unknown';
      const projected = projectExecutionRunError(custodyUnknown ? observedFailure.cause : e, failureContext);
      const error = custodyUnknown ? { ...projected, code: 'execution_run_send_outcome_unknown' } : projected;
      const message = error.message;
      if (ctrl2.turnEpoch === thisEpoch) ctrl2.turnInFlight = false;
      releaseTurnInteraction();
      if (localInputId && ctrl2.currentInputTurn) {
        ctrl2.lastInputTurn = { ...ctrl2.currentInputTurn, state: 'failed', error };
        ctrl2.currentInputTurn = undefined;
        clearWorkflowObservation();
        // Exact-input waiters settle on this publication, before finishRun's
        // asynchronous terminal work. Publish the classified cause with it.
        publishInputTurns(error);
      }
      await ctrl2.streamWriter?.flushAll({ reason: 'abort', interruptedReason: message });
      const finishedAtMs = args.getNowMs();
      let shouldSettleController = true;
      try {
        await args.finishRun(
          args.runId,
          { status: 'failed', summary: message, finishedAtMs, error },
          {
            output: {
              status: 'failed',
              summary: message,
              runId: run.runId,
              callId: run.callId,
              sidechainId: run.sidechainId,
              finishedAtMs,
              startedAtMs: run.startedAtMs,
              error,
            },
            isError: true,
          },
        );
      } catch (finishError) {
        // Completion is detached after the send ACK. finishRun has already made this typed
        // failure observable in run state, so there is no waiting caller to reject. An error
        // before that canonical transition remains exceptional and preserves the controller.
        const terminalRun = args.runs.get(args.runId);
        if (!isExecutionRunTranscriptCustodyError(finishError) && terminalRun?.status === 'running') {
          shouldSettleController = false;
          throw finishError;
        }
      } finally {
        if (shouldSettleController) {
          await settleExecutionRunController({
            runId: args.runId,
            controller: ctrl2,
            controllers: args.controllers,
          });
          args.onPublicStateUpdated?.(args.runId);
        }
      }
    } finally {
      answerStored.resolve();
      releaseInputObservation();
      if (
        isExecutionRunControllerCurrent({ runId: args.runId, controller: ctrl2, controllers: args.controllers })
        && ctrl2.turnEpoch === thisEpoch
        && !ctrl2.turnInFlight
      ) args.onPublicStateUpdated?.(args.runId);
      await args.writeActivityMarker(args.runId, args.getNowMs(), { force: true }).catch(() => {});
    }
  };

  const rejectInput = (cause: Error) => {
    releaseInputObservation();
    if (ctrl2.turnEpoch === thisEpoch) {
      ctrl2.turnInFlight = false;
      ctrl2.turnCount -= 1;
      releaseTurnInteraction();
      if (localInputId) {
        ctrl2.currentInputTurn = undefined;
        clearWorkflowObservation();
        publishInputTurns();
      }
      const currentRun = args.runs.get(args.runId);
      if (currentRun) args.runs.set(args.runId, { ...currentRun, turnCount: ctrl2.turnCount });
      if (!localInputId) args.onPublicStateUpdated?.(args.runId);
    }
    const error = projectExecutionRunError(cause, { ...failureContext, inputRejected: true });
    return { ok: false as const, errorCode: error.code, error: error.message,
      ...(error.failureCause ? { failureCause: error.failureCause } : {}),
      ...(error.runtimeIssueV1 ? { runtimeIssueV1: error.runtimeIssueV1 } : {}) };
  };

  const observeTurnCompletion = () => {
    const settled = runCompletionLoop();
    const completion = { epoch: thisEpoch, settled: answerStored.promise };
    if (ctrl2.backend.waitForTurnCompletion) ctrl2.directTurnCompletion = completion;
    // Send acknowledges admission. A later replacement can join the same completion.
    void settled.catch((cause) => {
      logger.warn('[Execution RUN] Direct turn completion failed', {
        runId: args.runId, errorCode: projectExecutionRunError(cause, failureContext).code,
      });
    }).finally(() => {
      if (ctrl2.directTurnCompletion === completion) ctrl2.directTurnCompletion = undefined;
    });
  };

  const reportUnknownSend = async (cause: unknown) => {
    await args.writeActivityMarker(args.runId, args.getNowMs(), { force: true }).catch(() => {});
    if (ctrl2.turnEpoch === thisEpoch) {
      ctrl2.turnCancelReason = 'outcome_unknown';
      ctrl2.turnCancelEpoch = thisEpoch;
    }
    // Only an actual completion observer may release ambiguous provider custody. A
    // backend without one stays busy until its existing terminal/liveness/stop path settles it.
    if (ctrl2.backend.waitForTurnCompletion) observeTurnCompletion();
    const { failureCause } = projectExecutionRunError(cause, failureContext);
    return {
      ok: false as const,
      ...(failureCause ? { failureCause } : {}),
      errorCode: 'execution_run_send_outcome_unknown',
      error: isAbortLikeError(cause)
        ? 'The prompt may have been accepted before the provider cancelled the request'
        : 'The prompt may have been accepted before the provider response failed',
    };
  };

  // Long-lived send should ACK quickly so UIs can steer/interrupt without timing out.
  // Completion is handled asynchronously; output is streamed via onMessage and flushed
  // to the sidechain once the backend signals the turn has completed.
  try {
    const admission = await raceExecutionRunControllerFailure(ctrl2, sendPromise);
    const observedFailure = observedInputFailure.current;
    if (observedFailure?.kind === 'input-rejected') return rejectInput(observedFailure.cause);
    if (observedFailure?.kind === 'input-custody-unknown') return await reportUnknownSend(observedFailure.cause);
    if (admission.status !== 'admitted') {
      return rejectInput(createExecutionRunDiagnosticError(admission.diagnostic, args.getNowMs(), run.backendId));
    }
    // Direct detached delivery owns native admission instead of the Session Pending subscriber.
    if (localInputId && ctrl2.pendingHostInput === localInputId) ctrl2.pendingHostInput = undefined;
    const initialHostBarrier = readExecutionRunControllerHostBarrier(ctrl2);
    if (initialHostBarrier) {
      await initialHostBarrier;
    }
    throwIfExecutionRunControllerFailed(ctrl2);
    // Attach completion handlers before any other awaited work to avoid unhandled rejections when
    // backends signal cancellation/completion on a near-zero timer.
    observeTurnCompletion();
    settleInputAdmission();
    // Best-effort: record explicit user activity immediately so machine-level dashboards can
    // surface active long-lived runs even if model output streams are throttled.
    await args.writeActivityMarker(args.runId, args.getNowMs(), { force: true }).catch(() => {});
  } catch (e) {
    const observedFailure = observedInputFailure.current;
    if (observedFailure?.kind === 'input-rejected') return rejectInput(observedFailure.cause);
    if (providerSendInvoked || observedFailure || isAbortLikeError(e)) {
      return await reportUnknownSend(observedFailure?.cause ?? e);
    }

    await args.writeActivityMarker(args.runId, args.getNowMs(), { force: true }).catch(() => {});
    const error = projectExecutionRunError(e, failureContext);
    const message = error.message;
    const finishedAtMs = args.getNowMs();
    try {
      await args.finishRun(
        args.runId,
        { status: 'failed', summary: message, finishedAtMs, error },
        {
          output: {
            status: 'failed',
            summary: message,
            runId: run.runId,
            callId: run.callId,
            sidechainId: run.sidechainId,
            finishedAtMs,
            startedAtMs: run.startedAtMs,
            error,
          },
          isError: true,
        },
      );
    } finally {
      await settleExecutionRunController({
        runId: args.runId,
        controller: ctrl2,
        controllers: args.controllers,
      });
      args.onPublicStateUpdated?.(args.runId);
    }
    return { ok: false, errorCode: error.code, error: message,
      ...(error.failureCause ? { failureCause: error.failureCause } : {}) };
  } finally {
    settleInputAdmission();
  }

  return { ok: true };
}
