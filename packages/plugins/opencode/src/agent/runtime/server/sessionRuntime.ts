import { STEER_REQUIRES_OWN_TURN } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';

import type {
  AgentSessionOpenRequest,
  AgentSessionConversationRollbackControl,
  AgentSessionRuntime,
  AgentAuthoredSessionRuntimeCapabilities,
  AgentSessionRuntimeContext,
  AgentSessionRuntimeEvent,
  AgentSessionSendRequest,
  AgentSessionModelsSnapshot,
  AgentSessionModesSnapshot,
} from '@happier-dev/plugin-sdk/agents/runtime';
import { AgentInputImageUnavailableError } from '@happier-dev/plugin-sdk/agents/runtime';
import {
  createAgentSessionPreAdmissionBuffer,
  createAgentSessionPreAdmissionOutput,
  projectAgentSessionModelsSnapshot,
  publishAgentSessionInputCustody,
  type AgentSessionPreAdmissionBuffer,
} from '@happier-dev/plugin-sdk/agents/runtime';

import type { OpenCodeRuntimeTurnOperations } from './operations.js';
import { normalizeOpenCodeSkills } from './skills.js';
import {
  buildOpenCodePromptParts,
  OpenCodePromptProjectionError,
} from './promptParts.js';
import { projectOpenCodeSessionConfiguration } from './promptConfig.js';
import { isOpenCodeInputRefusal, OpenCodePromptIdentityUnresolvedError, OpenCodePromptTurnRetiredBeforeDispatchError } from './promptSubmissionError.js';
import { createOpenCodeRuntimeDiagnostic as diagnostic, mapOpenCodeRuntimeEvent, type OpenCodeNativeEventInput } from './openCodeRuntimeEvents.js';
import type { OpenCodeActiveSkillsReaderRegistrar } from '../controls.js';
import { OPEN_CODE_TURN_COMPLETION_FALLBACK_INTERVAL_MS } from './timeoutPolicy.js';
import { createOpenCodeIncomingTurnCheckpoint } from './turnCheckpoint.js';


type OpenCodeNativeSessionRuntime = AgentSessionRuntime & Readonly<{
  isTurnInFlight(): boolean;
  waitForTurnCompletion(): Promise<void>;
}>;


function waitForCompletionEventOrFallback(
  terminalWaiters: Set<() => void>,
  isActive: () => boolean,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted === true) {
    throw signal.reason instanceof Error ? signal.reason : new Error('OpenCode send was aborted');
  }
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const wake = () => {
      cleanup();
      resolve();
    };
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      terminalWaiters.delete(wake);
      timer = null;
    };
    const onAbort = () => {
      cleanup();
      reject(signal?.reason instanceof Error ? signal.reason : new Error('OpenCode send was aborted'));
    };
    terminalWaiters.add(wake);
    timer = setTimeout(wake, OPEN_CODE_TURN_COMPLETION_FALLBACK_INTERVAL_MS);
    timer.unref?.();
    signal?.addEventListener('abort', onAbort, { once: true });
    if (!isActive()) wake();
  });
}

export function createOpenCodeSessionRuntime(params: Readonly<{
  operations: OpenCodeRuntimeTurnOperations;
  providerModelId?: string;
  catalogConfidence?: AgentSessionModelsSnapshot['catalogConfidence'];
  request: AgentSessionOpenRequest;
  disposeOperations(): Promise<void>;
  models?: AgentSessionRuntimeContext['session']['services']['models'];
  modes?: AgentSessionRuntimeContext['session']['services']['modes'];
  inputFiles?: NonNullable<AgentSessionRuntimeContext['session']['services']['inputFiles']>;
  bindActiveSkillsReader?: OpenCodeActiveSkillsReaderRegistrar;
  runtimeCapabilities: AgentAuthoredSessionRuntimeCapabilities;
  conversationRollback?: AgentSessionConversationRollbackControl;
  prepareTerminalPresentation?: NonNullable<AgentSessionRuntime['prepareTerminalPresentation']>;
  describeExternalTranscriptSource?: NonNullable<AgentSessionRuntime['describeExternalTranscriptSource']>;
}>): OpenCodeNativeSessionRuntime {
  const launchWorkspaceWrites = params.request.configuration?.workspaceWrites ?? 'allow';
  const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
  const terminalWaiters = new Set<() => void>();
  let sequence = 0;
  let disposed = false;
  let active = false;
  let activeTurnId: string | null = null;
  let providerSessionId: string | null = null;
  let availableCommands: Array<Readonly<{ name: string; description?: string }>> | null = null;
  const binding = params.request.providerBinding;
  const canonicalProviderBindingModelId = binding?.model.id.trim() ?? null;
  const modelListeners = new Set<(snapshot: AgentSessionModelsSnapshot) => void>();
  const readModels = (): AgentSessionModelsSnapshot => {
    const { appliedProviderVariant, ...catalog } = params.operations.readModelCatalog();
    const nativeModelId = catalog.currentModelId ?? null;
    const effectiveModelId = params.request.providerBinding && nativeModelId === params.providerModelId
      ? canonicalProviderBindingModelId : nativeModelId;
    // Private dispatch configuration does not observe Account model membership.
    // The shared publication owner consumes this provenance and keeps native controls.
    return projectAgentSessionModelsSnapshot({
      ...catalog,
      ...(catalog.models === null ? {
        observedAt: 0,
        models: effectiveModelId ? [{ id: effectiveModelId, name: effectiveModelId }] : [],
      } : {}),
      ...(binding
        ? { catalogConfidence: 'account_unverified' as const }
        : params.catalogConfidence === undefined ? {} : { catalogConfidence: params.catalogConfidence }),
      currentModelId: effectiveModelId,
      ...(binding?.connectionId && effectiveModelId && effectiveModelId === canonicalProviderBindingModelId ? {
        currentReasoningEffort: { modelId: effectiveModelId, providerConnectionId: binding.connectionId, value: appliedProviderVariant ?? null },
      } : {}),
    });
  };
  const modelsBinding = params.models?.bind({
    read: readModels,
    subscribe(listener) {
      modelListeners.add(listener);
      listener(readModels());
      return { dispose: () => { modelListeners.delete(listener); } };
    },
  });
  const modeListeners = new Set<(snapshot: AgentSessionModesSnapshot) => void>();
  const modesBinding = params.modes?.bind({
    read: () => params.operations.readModeCatalog(),
    subscribe(listener) {
      modeListeners.add(listener);
      listener(params.operations.readModeCatalog());
      return { dispose: () => { modeListeners.delete(listener); } };
    },
  });
  type PendingSend = {
    request: AgentSessionSendRequest;
    custody: 'pending' | 'accepted' | 'unknown' | 'rejected';
    providerInvocationStarted: boolean;
    /** False once the message itself was refused, so it isn't shown as a passing outage. */
    retryable: boolean;
    deferredRuntimeEvents: AgentSessionPreAdmissionBuffer<Readonly<{
      input: OpenCodeNativeEventInput;
      emittedAtMs: number;
    }>>;
  };
  let pendingSend: PendingSend | null = null;

  const { emit: publish, prepareReplay } = createAgentSessionPreAdmissionOutput((
    input: OpenCodeNativeEventInput,
    emittedAtMs = Date.now(),
  ): void => {
    const event = Object.freeze({
      ...input,
      sequence: ++sequence,
      sessionId: params.request.sessionId,
      emittedAtMs,
    }) as AgentSessionRuntimeEvent;
    for (const listener of Array.from(listeners)) listener(event);
  });
  const publishProviderIdentity = (): void => {
    // Native output can arrive before the Session host attaches its watch.
    // The first watcher still needs the identity to attest a native Fork.
    if (listeners.size === 0) return;
    const next = params.operations.readSessionIdentity().sessionId;
    if (!next || next === providerSessionId) return;
    providerSessionId = next;
    publish({ kind: 'provider-session-id', providerSessionId: next });
  };
  const publishInputCustody = (
    pending: PendingSend,
    custody: 'accepted' | 'unknown' | 'rejected',
    code: string,
    message?: string | null,
    error?: unknown,
    reason?: string,
  ): void => {
    if (pendingSend !== pending || pending.custody !== 'pending') return;
    pending.custody = custody;
    const outcome = custody === 'accepted' ? { kind: custody } as const
      : custody === 'unknown' ? { kind: custody, diagnostic: diagnostic(code, message, error) } as const
        : { kind: custody, diagnostic: diagnostic(code, message, error, reason), retryable: pending.retryable } as const;
    const replay = prepareReplay(pending.deferredRuntimeEvents, ({ input, emittedAtMs }) => publish(input, emittedAtMs));
    publishAgentSessionInputCustody(pending.request, outcome, publish, replay);
  };
  const acquirePendingSend = (request: AgentSessionSendRequest): PendingSend | null => {
    if (pendingSend) return null;
    const pending: PendingSend = {
      request,
      custody: 'pending',
      providerInvocationStarted: false,
      retryable: true,
      deferredRuntimeEvents: createAgentSessionPreAdmissionBuffer({
        turnId: request.delivery.turnId,
        readEvent: value => value.input,
      }),
    };
    pendingSend = pending;
    return pending;
  };
  const unsubscribeOperations = params.operations.subscribeRuntimeEvents((event) => {
    if (event.kind === 'available-commands') {
      availableCommands = event.commands;
      publish({ kind: 'available-commands', commands: event.commands }, event.emittedAtMs);
      return;
    }
    if (event.kind === 'mode-catalog-observed') {
      const snapshot = params.operations.readModeCatalog();
      for (const listener of Array.from(modeListeners)) listener(snapshot);
      return;
    }
    if (event.kind === 'model-catalog-observed') {
      const snapshot = readModels();
      for (const listener of Array.from(modelListeners)) listener(snapshot);
      return;
    }
    const deferUntilCustody = pendingSend?.custody === 'pending' ? pendingSend : null;
    publishProviderIdentity();
    if (event.kind === 'turn-start') {
      active = true;
      activeTurnId = event.turnId;
    } else if (event.kind === 'turn-failed') {
      if (
        event.issue.code === 'opencode_prompt_submission_failed'
        || event.unresolvedInputIds !== undefined
      ) {
        if (deferUntilCustody) {
          publishInputCustody(
            deferUntilCustody,
            'unknown',
            'opencode_input_custody_unknown',
            event.issue.sanitizedPreview,
            event.issue,
          );
        }
      } else if (event.issue.code === 'opencode_runtime_startup_failed' || event.issue.code === 'opencode_prompt_rejected') {
        if (deferUntilCustody) {
          deferUntilCustody.retryable = !event.inputRefused;
          publishInputCustody(
            deferUntilCustody,
            'rejected',
            'opencode_input_rejected',
            event.issue.sanitizedPreview,
            event.issue,
            event.issue.failureCause?.providerErrorMessage,
          );
        }
      }
    }
    const isTurnTerminal = event.kind === 'turn-complete'
      || event.kind === 'turn-failed'
      || event.kind === 'turn-cancelled';
    if (isTurnTerminal) {
      if (activeTurnId === null || event.turnId === activeTurnId) {
        active = false;
        activeTurnId = null;
        for (const wake of Array.from(terminalWaiters)) wake();
      }
    }
    const mapped = mapOpenCodeRuntimeEvent(event);
    if (!mapped) return;
    // The incumbent turn already owns its output. Hold only its terminal
    // event until the steer receipt so the original input waiter settles last.
    if (deferUntilCustody?.custody === 'pending'
      && (deferUntilCustody.request.delivery.kind !== 'steer' || isTurnTerminal)) {
      const deferredRuntimeEvents = deferUntilCustody.deferredRuntimeEvents;
      if (pendingSend === deferUntilCustody) {
        deferredRuntimeEvents.admit({
          input: mapped,
          emittedAtMs: event.emittedAtMs,
        });
      }
      return;
    }
    if (deferUntilCustody && deferUntilCustody.request.delivery.kind !== 'steer') return;
    publish(mapped, event.emittedAtMs);
  });

  const waitForCompletion = async (signal?: AbortSignal): Promise<void> => {
    while (active) {
      if (signal?.aborted === true) {
        throw signal.reason instanceof Error ? signal.reason : new Error('OpenCode send was aborted');
      }
      await params.operations.waitForTurnCompletion();
      if (active) {
        await waitForCompletionEventOrFallback(terminalWaiters, () => active, signal);
      }
    }
  };

  const send = async (
    request: AgentSessionSendRequest,
    options?: Readonly<{ signal?: AbortSignal }>,
  ) => {
    if (disposed) {
      return {
        status: 'unavailable' as const,
        diagnostic: diagnostic(
          'opencode_runtime_disposed',
          'OpenCode runtime is disposed.',
        ),
        retryable: false,
      };
    }
    if (!request.input.text.trim() && request.input.structuredInput === undefined) {
      return {
        status: 'rejected' as const,
        diagnostic: diagnostic('opencode_input_missing_text'),
        retryable: false,
      };
    }
    let ownedPendingSend: PendingSend | null = null;
    try {
      const promptProjection = buildOpenCodePromptParts({
        text: request.input.text,
        structuredInput: request.input.structuredInput,
        ...(params.inputFiles ? { inputFiles: params.inputFiles } : {}),
        ...(options?.signal ? { signal: options.signal } : {}),
      });
      const promptParts = Array.isArray(promptProjection)
        ? promptProjection
        : await promptProjection;
      if (request.delivery.kind === 'followUp') {
        await waitForCompletion(options?.signal);
        if (disposed) {
          return {
            status: 'unavailable' as const,
            diagnostic: diagnostic(
              'opencode_runtime_disposed',
              'OpenCode runtime was disposed before follow-up provider work began.',
            ),
            retryable: false,
          };
        }
      }
      ownedPendingSend = acquirePendingSend(request);
      if (!ownedPendingSend) {
        return {
          status: 'unavailable' as const,
          diagnostic: diagnostic(
            'opencode_input_submission_in_flight',
            'OpenCode is already submitting another input.',
          ),
          retryable: true,
        };
      }
      const dispatchingSend = ownedPendingSend;
      const meta = {
        onDispatch: () => {
          // Stopping already reported this input as not sent; sending it now could deliver it twice.
          if (disposed) throw new Error('OpenCode stopped before the message was sent.');
          dispatchingSend.providerInvocationStarted = true;
        },
        localInputId: request.inputIds[0],
        localInputIds: request.inputIds,
        modelId: null,
        promptParts,
      };
      let providerUserMessageId: string | null;
      if (request.delivery.kind === 'steer') {
        const steerInFlightTurn = params.operations.steerInFlightTurn;
        if (!steerInFlightTurn) {
          return {
            status: 'unsupported' as const,
            diagnostic: diagnostic('steering_unavailable'),
            retryable: false,
          };
        }
        ({ providerUserMessageId } =
          await steerInFlightTurn(request.input.text, meta));
      } else {
        params.operations.beginTurnLifecycle(request.delivery.turnId);
        if (disposed) {
          return {
            status: 'unavailable' as const,
            diagnostic: diagnostic(
              'opencode_runtime_disposed',
              'OpenCode runtime was disposed before provider work began.',
            ),
            retryable: false,
          };
        }
        ({ providerUserMessageId } =
          await params.operations.sendTurnPrompt(request.input.text, meta));
      }
      if (disposed) {
        return {
          status: 'unavailable' as const,
          diagnostic: diagnostic(
            ownedPendingSend.providerInvocationStarted
              ? 'opencode_input_custody_unknown'
              : 'opencode_runtime_disposed',
            ownedPendingSend.providerInvocationStarted
              ? 'OpenCode runtime was disposed while provider input custody was unresolved.'
              : 'OpenCode runtime is disposed.',
          ),
          retryable: false,
        };
      }
      publishProviderIdentity();
      if (disposed) {
        return {
          status: 'unavailable' as const,
          diagnostic: diagnostic(
            'opencode_input_custody_unknown',
            'OpenCode runtime was disposed while provider input custody was unresolved.',
          ),
          retryable: false,
        };
      }
      publishInputCustody(ownedPendingSend, 'accepted', 'opencode_input_accepted');
      if (providerUserMessageId && meta.localInputId) {
        publish({
          kind: 'turn-rollback-boundary',
          turnId: request.delivery.turnId,
          inputId: meta.localInputId,
          providerCheckpoint: createOpenCodeIncomingTurnCheckpoint(providerUserMessageId),
        });
      }
      void waitForCompletion(options?.signal).catch(() => undefined);
      return { status: 'admitted' as const };
    } catch (error) {
      if (error instanceof AgentInputImageUnavailableError) {
        return error.toSendResult();
      }
      if (ownedPendingSend && request.delivery.kind === 'steer' && error instanceof OpenCodePromptTurnRetiredBeforeDispatchError) {
        // Release the incumbent turn's terminal output. The send result returns the input to the queue.
        prepareReplay(ownedPendingSend.deferredRuntimeEvents, ({ input, emittedAtMs }) => publish(input, emittedAtMs))();
        return {
          status: 'rejected' as const,
          diagnostic: { code: STEER_REQUIRES_OWN_TURN, severity: 'warning' as const },
          retryable: true,
        };
      }
      const identityUnproven = error instanceof OpenCodePromptIdentityUnresolvedError;
      // The host releases a pre-start wait when a lost submission response already emitted its custody receipt.
      if (ownedPendingSend?.custody === 'unknown' && !identityUnproven) return { status: 'admitted' as const };
      if (ownedPendingSend) {
        if (isOpenCodeInputRefusal(error)) ownedPendingSend.retryable = false;
        publishInputCustody(
          ownedPendingSend,
          identityUnproven ? 'unknown' : 'rejected',
          identityUnproven ? 'opencode_input_custody_unknown' : 'opencode_input_rejected',
          error instanceof Error ? error.message : String(error),
          error,
        );
      }
      const custody = ownedPendingSend?.custody;
      return {
        status: custody === 'unknown' ? 'unavailable' as const : 'rejected' as const,
        diagnostic: diagnostic(
          custody === 'unknown'
            ? 'opencode_input_custody_unknown'
            : error instanceof OpenCodePromptProjectionError
              ? error.code
              : 'opencode_input_rejected',
          error instanceof Error ? error.message : String(error),
          error,
        ),
        retryable: error instanceof OpenCodePromptProjectionError ? false : custody !== 'unknown' && ownedPendingSend?.retryable !== false,
      };
    } finally {
      if (ownedPendingSend) {
        ownedPendingSend.deferredRuntimeEvents.dispose();
        if (pendingSend === ownedPendingSend) pendingSend = null;
      }
    }
  };

  const activeSkillsReaderBinding = params.bindActiveSkillsReader?.(
    params.request.sessionId,
    async () => normalizeOpenCodeSkills(await params.operations.listSkills()),
  ) ?? null;
  return {
    runtimeCapabilities: params.runtimeCapabilities,
    describeExternalTranscriptSource: params.describeExternalTranscriptSource,
    ...(params.conversationRollback ? { conversationRollback: params.conversationRollback } : {}),
    inFlightSteerSupported: params.operations.steerInFlightTurn !== undefined,
    ...(params.prepareTerminalPresentation
      ? { prepareTerminalPresentation: params.prepareTerminalPresentation }
      : {}),
    send,
    async cancel(request) {
      if (!active || activeTurnId !== request.turnId) return { status: 'notRunning' };
      try {
        await params.operations.cancelTurn();
        return { status: 'requested', turnId: request.turnId };
      } catch (error) {
        return {
          status: 'unavailable',
          diagnostic: diagnostic(
            'opencode_cancellation_unavailable',
            error instanceof Error ? error.message : String(error),
            error,
          ),
        };
      }
    },
    async updateConfiguration(request) {
      if ((request.workspaceWrites ?? 'allow') !== launchWorkspaceWrites) {
        return { status: 'unsupported', diagnostic: diagnostic(
          'opencode_workspace_writes_update_requires_provider_restart',
          'OpenCode server mode applies workspace-write policy when its process is launched.',
        ) };
      }
      const permissionRefusal = params.operations.readPermissionIntentChangeRefusal(request.permissionIntent.value);
      if (permissionRefusal) return { status: 'unsupported', diagnostic: permissionRefusal };
      try {
        const projection = projectOpenCodeSessionConfiguration(request);
        let deferred = false;
        for (const update of projection.updates) {
          if (await params.operations.updateSessionRuntimeConfig(update) === 'deferred') deferred = true;
        }
        return {
          status: deferred ? 'deferred' : 'applied',
          changed: projection.changed,
        };
      } catch (error) {
        return {
          status: 'rejected',
          diagnostic: diagnostic(
            'opencode_configuration_rejected',
            error instanceof Error ? error.message : String(error),
            error,
          ),
        };
      }
    },
    async compact(request, options) {
      if (request.instructions?.trim()) {
        return {
          status: 'unsupported',
          diagnostic: diagnostic('opencode_compaction_instructions_unsupported',
            'OpenCode can’t compact with instructions. Send /compact without them.'),
          retryable: false,
        };
      }
      try {
        await params.operations.compactContext({
          compactionId: request.compactionId,
          trigger: request.trigger,
        }, options?.signal);
        return { status: 'admitted' };
      } catch (error) {
        return {
          status: 'unavailable',
          diagnostic: diagnostic(
            'opencode_compaction_unavailable',
            error instanceof Error ? error.message : String(error),
            error,
          ),
          retryable: true,
        };
      }
    },
    watch(listener) {
      listeners.add(listener);
      publishProviderIdentity();
      if (availableCommands) publish({ kind: 'available-commands', commands: availableCommands });
      return {
        dispose: () => {
          listeners.delete(listener);
        },
      };
    },
    isTurnInFlight: () => active,
    waitForTurnCompletion: () => waitForCompletion(),
    async dispose() {
      if (disposed) return;
      disposed = true;
      const disposingPendingSend = pendingSend;
      if (disposingPendingSend?.custody === 'pending') {
        const started = disposingPendingSend.providerInvocationStarted;
        publishInputCustody(
          disposingPendingSend,
          started ? 'unknown' : 'rejected',
          started ? 'opencode_input_custody_unknown' : 'opencode_input_rejected',
          started ? 'OpenCode runtime was disposed while provider input custody was unresolved.'
            : 'OpenCode stopped before the message was sent.',
        );
      }
      try {
        // Operation disposal settles pending compaction through the public watcher.
        await params.disposeOperations();
      } finally {
        activeSkillsReaderBinding?.dispose();
        unsubscribeOperations();
        listeners.clear();
        for (const wake of Array.from(terminalWaiters)) wake();
        terminalWaiters.clear();
        modelListeners.clear();
        modelsBinding?.dispose();
        modesBinding?.dispose();
        modeListeners.clear();
        active = false;
        activeTurnId = null;
        disposingPendingSend?.deferredRuntimeEvents.dispose();
        if (pendingSend === disposingPendingSend) pendingSend = null;
      }
    },
  };
}
