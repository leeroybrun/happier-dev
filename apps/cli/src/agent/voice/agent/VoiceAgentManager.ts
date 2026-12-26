import { redactTranscriptSecrets } from '@/api/session/client/transport/transcriptSecretRedaction';
import type { PersonalSessionModelRef } from '@happier-dev/protocol/providers/selection/v2';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { waitForChange } from '@/utils/async/waitForChange';
import { armDeadlineTimer } from '@happier-dev/protocol/common/deadlineTimer';
import { logger } from '@/ui/logger';
import { createVoiceLatencyTrace } from '@/daemon/voiceDiagnostics/voiceLatencyTrace';

import type { AgentMessage } from '@/agent/core/AgentMessage';
import {
  areExecutionRunBackendTargetsEqual,
  resolveExecutionRunRuntimeBackendId,
} from '@/agent/runtime/bridges/executionRun/backendTargets';
import type { ExecutionRunHostRuntime } from '@/agent/runtime/bridges/executionRun/executionRunHostRuntime';
import { readExecutionRunErrorCode, readExecutionRunRuntimeIssue } from '@/agent/runtime/bridges/executionRun/errors';
import type { AgentInvocationTurnAdmissionWitness } from '@/plugins/runtime/invocation/services/types';
import { decodeVoiceActionRequest, decodeVoiceAssistantActions, getVoiceActionFunctionTool } from '@happier-dev/protocol/voice/actions';
import { projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { VoiceLocalConversationSchema } from '@happier-dev/protocol/voice/settings/localConversation';
import { ExecutionRunTurnStreamEventErrorSchema } from '@happier-dev/protocol/execution/runs/streaming';
import { createVoiceAgentOutputTurnV1, fitVoiceAgentOutputTextV1, ingestVoiceAgentOutputEventV1, VOICE_HISTORY_CONTEXT_FIT_STATUS_TEXT, VOICE_OUTPUT_INCOMPLETE_TEXT } from '@happier-dev/protocol/voice/outputEvents';
import { createStreamingSpeechTextChunker } from '@happier-dev/protocol/voice/speechText';
import { qualifiedPurposeKey } from '@happier-dev/protocol/connect/connectedAccountPurposeBindings';
import { readBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import type { BackendTargetRefV1, ExecutionRunResumeHandle } from '@happier-dev/protocol';

import { appendVoiceAgentHistoryContext, appendVoiceAgentHistoryTurn, fitVoiceAgentHistoryPrompt } from './voiceAgentHistory';
import {
  buildVoiceAgentBootstrapPrompt,
  buildVoiceAgentCommitPrompt,
  buildVoiceAgentSeededUserTurnPrompt,
  buildVoiceAgentUserTurnPrompt,
} from './voiceAgentPrompts';
import { finalizeVoiceAgentStreamingSpeech, ingestVoiceAgentStreamingDelta, publishVoiceAgentSpeechSegment } from './voiceAgentStreamingDeltas';
import { listDisabledActionIdsForSurface } from '@/settings/actionsSettings';
import { resolveCliMemoryRecallGuidanceEnabled } from '@/agent/prompts/library/resolveCliMemoryRecallGuidanceEnabled';
import type {
  BackendFactory,
  ResolveVoicePromptPreparationArgs,
  VoicePromptPreparation,
  VoiceAgentInstance,
  VoiceAgentTurn,
  VoiceAgentTurnStreamState,
  Verbosity,
  VoiceAgentCommitResult,
  VoiceAgentSendTurnResult,
  VoiceAgentStartParams,
  VoiceAgentStartResult,
  VoiceAgentTurnStreamReadResult,
  VoiceAgentTurnStreamStartResult,
  VoiceHistoryContextWindowReader,
} from './voiceAgentTypes';
import type { PermissionIntent } from '@happier-dev/agents';
import { VoiceAgentError } from './voiceAgentTypes';
import { toVoiceAgentStartError } from './voiceAgentStartError';
import { normalizeVoiceAgentTurnError } from './voiceAgentTurnError';
import { runVoiceAgentTurn } from './voiceAgentTurnRecovery';
import { renderSessionInputContextPromptV1 } from '@happier-dev/protocol/sessions/messages/sessionInputPromptContextV1';
import type { SessionFollowPreparedContext } from '@/agent/runtime/session/follow/sessionFollowContextReconciler';
import { isSessionProviderInputOutcomeTerminal } from '@happier-dev/agent-session-host/providerInputOutcome';
import { resolveExecutionRunInputAuthority } from '@/agent/executionRuns/policy/executionRunPermissionDecision';

export type {
  VoiceAgentCommitResult,
  VoiceAgentSendTurnResult,
  VoiceAgentStartParams,
  VoiceAgentStartResult,
  VoiceAgentTurnStreamReadResult,
  VoiceAgentTurnStreamStartResult,
} from './voiceAgentTypes';
export { VoiceAgentError } from './voiceAgentTypes';

export type VoiceAgentRuntimeAuthorityV1 = Readonly<{
  runtimeState: 'active_turn' | 'idle';
  activeTurnId: string | null;
}>;

function areVoiceModelSelectionsEqual(
  left: PersonalSessionModelRef | undefined,
  right: PersonalSessionModelRef | undefined,
): boolean {
  if (!left || !right) return left === right;
  if (!areExecutionRunBackendTargetsEqual(left.agentTargetKey, right.agentTargetKey) || left.modelId !== right.modelId) return false;
  if ('source' in left || 'source' in right) {
    return 'source' in left && 'source' in right
      && qualifiedPurposeKey(left.purpose) === qualifiedPurposeKey(right.purpose)
      && left.endpointTemplateId === right.endpointTemplateId;
  }
  return left.providerConnectionId === right.providerConnectionId;
}

function readVoiceCommitConnectedServices(voiceAgent: VoiceAgentInstance) {
  return voiceAgent.commitConnectedServices !== undefined
    ? voiceAgent.commitConnectedServices
    : voiceAgent.connectedServices;
}

function assertVoiceModelSelectionMatches(
  selection: PersonalSessionModelRef | undefined,
  input: Readonly<{ backendTarget: BackendTargetRefV1; modelId: string; role: 'chat' | 'commit' }>,
): void {
  if (!selection) return;
  if (
    !areExecutionRunBackendTargetsEqual(selection.agentTargetKey, input.backendTarget)
    || selection.modelId !== input.modelId
  ) {
    throw new VoiceAgentError(
      'VOICE_AGENT_START_FAILED',
      `${input.role} model selection does not match the Voice Agent target and model`,
    );
  }
}

export class VoiceAgentManager {
  private readonly createRuntime: BackendFactory;
  private readonly resolvePromptPreparation: (args: ResolveVoicePromptPreparationArgs) => Promise<VoicePromptPreparation>;
  private readonly responseTimeoutMs: number | null;
  private readonly onIdleReaped: ((voiceAgentId: string) => Promise<void>) | null;
  private readonly onTerminalFailure: ((voiceAgentId: string, reason: 'backend_replacement_failed') => Promise<void>) | null;
  private readonly onActivityChanged: ((voiceAgentId: string, cause?: 'start_completed') => void) | null;
  private readonly onResumeHandleChanged: ((voiceAgentId: string, handle: ExecutionRunResumeHandle | null) => void) | null;
  private readonly prepareFollowContext: ((input: Readonly<{
    executionRunId: string;
    requiredPrompt: string;
    signal: AbortSignal;
  }>) => Promise<SessionFollowPreparedContext | null>) | null;
  private readonly voiceAgents = new Map<string, VoiceAgentInstance>();
  private readonly startingVoiceAgents = new Map<string, {
    cancelled: boolean;
    abortController: AbortController;
    runtime: ExecutionRunHostRuntime | null;
    provisionalCleanup: (() => Promise<void>) | null;
    settled: Promise<void>;
    resolveSettled: () => void;
  }>();
  private readonly retiringVoiceAgents = new Map<string, Promise<void>>();
  private readonly runtimeDisposals = new WeakMap<ExecutionRunHostRuntime, Promise<void>>();
  private disposed = false;

  isTurnInFlight(voiceAgentId: string): boolean {
    if (this.disposed || this.retiringVoiceAgents.has(voiceAgentId)) return false;
    if (this.startingVoiceAgents.has(voiceAgentId)) return true;
    const voiceAgent = this.voiceAgents.get(voiceAgentId);
    if (!voiceAgent) return false;
    return Boolean(voiceAgent.inFlight || voiceAgent.lifecycleInFlight)
      || this.readCurrentRuntimeAuthority(voiceAgentId)?.runtimeState === 'active_turn';
  }

  private notifyActivityChanged(voiceAgentId: string, cause?: 'start_completed'): void {
    const voiceAgent = this.voiceAgents.get(voiceAgentId);
    if (voiceAgent) this.updateIdleDeadline(voiceAgent);
    try {
      this.onActivityChanged?.(voiceAgentId, cause);
    } catch (error) {
      logger.infoFile('[VOICE AGENT] Failed to publish work activity', { voiceAgentId, error });
    }
  }

  private trackWork<T>(voiceAgent: VoiceAgentInstance, slot: 'inFlight', run: Promise<T>): Promise<T>;
  private trackWork(voiceAgent: VoiceAgentInstance, slot: 'lifecycleInFlight', run: Promise<void>): Promise<void>;
  private trackWork(
    voiceAgent: VoiceAgentInstance,
    slot: 'inFlight' | 'lifecycleInFlight',
    run: Promise<unknown>,
  ): Promise<unknown> {
    const tracked = run.finally(() => {
      if (voiceAgent[slot] !== tracked) return;
      voiceAgent[slot] = null;
      if (this.voiceAgents.get(voiceAgent.id) === voiceAgent) this.notifyActivityChanged(voiceAgent.id);
    });
    if (slot === 'inFlight') voiceAgent.inFlight = tracked;
    else voiceAgent.lifecycleInFlight = tracked as Promise<void>;
    this.notifyActivityChanged(voiceAgent.id);
    return tracked;
  }

  private subscribeToRuntimeActivity(voiceAgent: VoiceAgentInstance, backend: ExecutionRunHostRuntime): (() => void) | undefined {
    let providerRetrying = false;
    return backend.subscribeRuntimeEvents?.((event) => {
      if (this.voiceAgents.get(voiceAgent.id) !== voiceAgent) return;
      if (voiceAgent.chatBackend !== backend && voiceAgent.commitBackend !== backend) return;
      if (event.kind === 'turn-start') providerRetrying = false;
      const stream = voiceAgent.activeTurnStream;
      if (event.kind === 'turn-progress' && backend === voiceAgent.chatBackend
        && stream && !stream.done && !stream.cancelled) {
        // Native owns retry policy. Project only its transitions; ordinary
        // progress must not publish a status for every provider delta.
        const retrying = event.retry !== undefined;
        if (retrying !== providerRetrying) {
          providerRetrying = retrying;
          const output = { v: 1, kind: 'display_status', turnId: stream.id, seq: stream.outputSeq,
            statusId: `${stream.id}:provider:${stream.outputSeq}`,
            text: retrying ? 'status.retryingExternally' : 'status.working' } as const;
          stream.outputBudget = ingestVoiceAgentOutputEventV1(stream.outputBudget, output).state;
          stream.events.push({ t: 'voice_output', output });
          stream.outputSeq += 1;
          stream.onEventsChanged();
        }
      }
      if (
        event.kind === 'turn-start' || event.kind === 'turn-complete'
        || event.kind === 'turn-failed' || event.kind === 'turn-cancelled'
      ) this.notifyActivityChanged(voiceAgent.id);
    });
  }

  /**
   * Live currentness projection for the exact nested Voice runtime. The Voice
   * manager remains the sole owner of chat/commit replacement; callers receive
   * only liveness and turn state. The parent Execution Run controller owns the
   * stable occurrence across chat and isolated-commit runtime replacement.
   */
  readCurrentRuntimeAuthority(voiceAgentId: string): VoiceAgentRuntimeAuthorityV1 | null {
    if (this.startingVoiceAgents.has(voiceAgentId)) return null;
    const occurrence = this.readCurrentRuntimeOccurrence(voiceAgentId);
    if (!occurrence) return null;
    return Object.freeze({
      runtimeState: occurrence.activeTurnAdmissionWitness ? 'active_turn' : 'idle',
      activeTurnId: occurrence.activeTurnAdmissionWitness?.turnId ?? null,
    });
  }

  /**
   * Actual nested-runtime custody, including provisioning. An accepted start
   * with no constructed runtime supplies no proof. Readiness above remains
   * unpublished until startup settles; chat/commit replacement stays here.
   */
  readCurrentRuntimeOccurrence(voiceAgentId: string): Readonly<{
    runtime: ExecutionRunHostRuntime;
    activeTurnAdmissionWitness: AgentInvocationTurnAdmissionWitness | null;
  }> | null {
    if (this.disposed || this.retiringVoiceAgents.has(voiceAgentId)) return null;
    const starting = this.startingVoiceAgents.get(voiceAgentId);
    if (starting) {
      if (starting.cancelled || !starting.runtime || starting.runtime.getRuntimeLifetimeSignal().aborted) return null;
      try {
        return { runtime: starting.runtime,
          activeTurnAdmissionWitness: starting.runtime.readActiveTurnAdmissionWitness?.() ?? null };
      } catch { return null; }
    }
    const voiceAgent = this.voiceAgents.get(voiceAgentId);
    if (!voiceAgent) return null;

    const readActive = (runtime: ExecutionRunHostRuntime | null): ReturnType<NonNullable<ExecutionRunHostRuntime['readActiveTurnAdmissionWitness']>> | null | undefined => {
      if (!runtime || runtime.getRuntimeLifetimeSignal().aborted) return null;
      try {
        return runtime.readActiveTurnAdmissionWitness?.() ?? undefined;
      } catch {
        return null;
      }
    };
    const chatActive = readActive(voiceAgent.chatBackend);
    if (chatActive === null) return null;
    const commitActive = voiceAgent.commitBackend ? readActive(voiceAgent.commitBackend) : undefined;
    if (commitActive === null || (chatActive && commitActive)) return null;
    const runtime = commitActive ? voiceAgent.commitBackend : voiceAgent.chatBackend;
    if (!runtime) return null;
    return { runtime, activeTurnAdmissionWitness: commitActive ?? chatActive ?? null };
  }

  private unsubscribeBestEffort(unsubscribe: () => void): void {
    try {
      unsubscribe();
    } catch {
      // Subscription cleanup is a system-boundary best effort. Runtime
      // retirement must still run even when a provider disposer throws.
    }
  }

  private closeTurnStream(stream: VoiceAgentTurnStreamState | null): void {
    if (!stream) return;
    // Closing this pagination stream is separate from the provider turn and
    // its pending durable handoff, which retain their own graceful lifecycle.
    stream.done = true;
    stream.onEventsChanged();
  }

  private disposeRuntimeOnce(runtime: ExecutionRunHostRuntime): Promise<void> {
    const existing = this.runtimeDisposals.get(runtime);
    if (existing) return existing;
    const disposal = Promise.resolve()
      .then(() => runtime.dispose())
      .then(() => undefined, () => undefined);
    this.runtimeDisposals.set(runtime, disposal);
    return disposal;
  }

  private beginRetirement(voiceAgentId: string, cleanup: () => Promise<void>): Promise<void> {
    const existing = this.retiringVoiceAgents.get(voiceAgentId);
    if (existing) return existing;
    const voiceAgent = this.voiceAgents.get(voiceAgentId);
    voiceAgent?.cancelIdleDeadline?.();
    if (voiceAgent) voiceAgent.cancelIdleDeadline = null;

    let retirement!: Promise<void>;
    retirement = Promise.resolve()
      .then(cleanup)
      .finally(() => {
        if (this.retiringVoiceAgents.get(voiceAgentId) === retirement) {
          this.retiringVoiceAgents.delete(voiceAgentId);
        }
      });
    this.retiringVoiceAgents.set(voiceAgentId, retirement);
    return retirement;
  }

  private createActionFunctionTools(
    readInstance: () => VoiceAgentInstance | null,
    generation: number,
  ): NonNullable<Parameters<BackendFactory>[0]['functionTools']> {
    const tool = getVoiceActionFunctionTool();
    return [{
      ...tool,
      call: async (input, context) => {
        const instance = readInstance();
        if (!instance || this.voiceAgents.get(instance.id) !== instance
          || instance.chatGeneration !== generation || !instance.inFlight
          || instance.activeTurnStream?.cancelled) {
          throw new Error('This Voice turn is no longer accepting Actions.');
        }
        const trace = instance.activeTurnStream?.trace;
        trace?.({ phase: 'native_tool_start', toolName: tool.name });
        try {
          const decoded = decodeVoiceActionRequest(input);
          if ('ok' in decoded) {
            instance.chatActionFailure = decoded;
            return projectNativeJsonValueForTransport(decoded);
          }
          if (!context?.callId.trim()) {
            return { ok: false, errorCode: 'tool_call_identity_required', error: 'tool_call_identity_required' };
          }
          instance.chatBuffer = '';
          instance.chatActionFailure = undefined;
          const runtime = instance.chatBackend;
          if (!runtime.executeAction) {
            return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Native Action execution is unavailable.' };
          }
          return projectNativeJsonValueForTransport(await runtime.executeAction(decoded.actionId, decoded.input, context.callId));
        } finally {
          trace?.({ phase: 'native_tool_end', toolName: tool.name });
        }
      },
    }];
  }

  private readChatOutput(instance: VoiceAgentInstance): ReturnType<typeof decodeVoiceAssistantActions> {
    // A repaired native request clears the prior validation failure; otherwise
    // the completed turn retains its plain refusal.
    return decodeVoiceAssistantActions([], instance.chatBuffer, instance.chatActionFailure);
  }

  private resolveResponseTimeoutMs(explicitTimeoutMs?: number | null): number | null {
    if (typeof explicitTimeoutMs === 'number' && Number.isFinite(explicitTimeoutMs) && explicitTimeoutMs > 0) {
      return Math.floor(explicitTimeoutMs);
    }
    return this.responseTimeoutMs;
  }

  private async prepareSystemAppendBlocks(
    voiceAgent: VoiceAgentInstance,
    stream?: VoiceAgentTurnStreamState,
  ): Promise<Readonly<{ ensureCurrent: () => void; preparedInstructionsFor: VoicePromptPreparation['preparedInstructionsFor'] }>> {
    const backend = voiceAgent.chatBackend;
    const generation = voiceAgent.chatGeneration;
    const ensureCurrent = (): void => {
      if (
        this.disposed
        || this.voiceAgents.get(voiceAgent.id) !== voiceAgent
        || voiceAgent.chatBackend !== backend
        || voiceAgent.chatGeneration !== generation
        || backend.getRuntimeLifetimeSignal().aborted
        || stream?.cancelled
        || (stream !== undefined && voiceAgent.activeTurnStream !== stream)
      ) {
        throw new VoiceAgentError('VOICE_AGENT_NOT_FOUND', 'Voice prompt preparation is no longer current');
      }
    };
    ensureCurrent();
    let preparation: VoicePromptPreparation;
    try {
      preparation = await this.resolvePromptPreparation({ ...voiceAgent.systemAppendBlocksContext,
        signal: stream
          ? AbortSignal.any([backend.getRuntimeLifetimeSignal(), stream.preparationAbortController.signal])
          : backend.getRuntimeLifetimeSignal() });
    } catch (error) {
      ensureCurrent();
      throw error;
    }
    ensureCurrent();
    const blocks = preparation.systemAppendBlocks;
    const disabledActionIds = [...new Set([...voiceAgent.requestedDisabledActionIds, ...preparation.disabledActionIds])];
    if (
      blocks.length !== voiceAgent.systemAppendBlocks.length
      || blocks.some((block, index) => block !== voiceAgent.systemAppendBlocks[index])
      || preparation.memoryRecallGuidanceEnabled !== voiceAgent.memoryRecallGuidanceEnabled
      || disabledActionIds.length !== voiceAgent.disabledActionIds.length
      || disabledActionIds.some((id, index) => id !== voiceAgent.disabledActionIds[index])
    ) {
      voiceAgent.systemAppendBlocks = [...blocks];
      voiceAgent.memoryRecallGuidanceEnabled = preparation.memoryRecallGuidanceEnabled;
      voiceAgent.disabledActionIds = disabledActionIds;
      voiceAgent.chatInstructionsDirty = true;
    }
    return { ensureCurrent, preparedInstructionsFor: preparation.preparedInstructionsFor };
  }

  private async fitHistoryPrompt(
    voiceAgent: VoiceAgentInstance,
    history: readonly VoiceAgentTurn[],
    render: (history: readonly VoiceAgentTurn[]) => string,
    signal?: AbortSignal,
  ) {
    const runtime = voiceAgent.chatBackend;
    const lifetime = runtime.getRuntimeLifetimeSignal();
    const readSignal = signal ? AbortSignal.any([lifetime, signal]) : lifetime;
    readSignal.throwIfAborted();
    const contextWindowTokens = history.length ? await voiceAgent.readHistoryContextWindowTokens?.({
      runtime, signal: readSignal,
    }) : undefined;
    readSignal.throwIfAborted();
    return fitVoiceAgentHistoryPrompt({ history, contextWindowTokens, render });
  }

  private async buildChatTurnPrompt(voiceAgent: VoiceAgentInstance, userText: string, stream?: VoiceAgentTurnStreamState) {
    if (voiceAgent.chatSessionSeeded && !voiceAgent.chatInstructionsDirty) {
      return { prompt: buildVoiceAgentUserTurnPrompt({ userText }), omittedTurns: 0 };
    }
    const history = voiceAgent.chatSessionSeeded ? [] : voiceAgent.history;
    const render = (history: readonly VoiceAgentTurn[]) => buildVoiceAgentSeededUserTurnPrompt({
      actionTransport: voiceAgent.actionTransport,
      verbosity: voiceAgent.verbosity,
      initialContext: voiceAgent.chatSessionSeeded ? '' : voiceAgent.initialContext,
      history,
      voicePolicy: voiceAgent.voicePolicy,
      welcomeAlreadyDelivered: voiceAgent.welcomed,
      userText,
      disabledActionIds: voiceAgent.disabledActionIds,
      memoryRecallGuidanceEnabled: voiceAgent.memoryRecallGuidanceEnabled,
      systemAppendBlocks: voiceAgent.systemAppendBlocks,
    });
    // Only a stream can publish the omission notice. Other callers replay all
    // reference history and let the provider's typed refusal remain visible.
    if (!stream) return { prompt: render(history), omittedTurns: 0 };
    return await this.fitHistoryPrompt(voiceAgent, history, render, stream.preparationAbortController.signal);
  }

  private async prepareChatTurn(
    voiceAgent: VoiceAgentInstance,
    userText: string,
    stream?: VoiceAgentTurnStreamState,
    durableUserTranscriptLocalId?: string,
    executionRunId?: string,
  ) {
    const prepareFollow = (prompt: string) => this.prepareFollowContextForPrompt(
      voiceAgent.chatBackend, prompt, durableUserTranscriptLocalId, executionRunId,
      stream ? AbortSignal.any([voiceAgent.chatBackend.getRuntimeLifetimeSignal(), stream.preparationAbortController.signal])
        : voiceAgent.chatBackend.getRuntimeLifetimeSignal(),
    );
    if (voiceAgent.chatSessionSeeded && !voiceAgent.chatInstructionsDirty) {
      const basePrompt = buildVoiceAgentUserTurnPrompt({ userText });
      const [preparation, baseFollowContext] = await Promise.all([
        this.prepareSystemAppendBlocks(voiceAgent, stream),
        prepareFollow(basePrompt),
      ]);
      const turn = await this.buildChatTurnPrompt(voiceAgent, userText, stream);
      // A changed instruction stack enlarges the prompt and changes Follow's
      // available context allowance. Only that case requires another preparation.
      const followContext = turn.prompt === basePrompt ? baseFollowContext : await prepareFollow(turn.prompt);
      return { ...preparation, ...turn, followContext };
    }
    const preparation = await this.prepareSystemAppendBlocks(voiceAgent, stream);
    const turn = await this.buildChatTurnPrompt(voiceAgent, userText, stream);
    return { ...preparation, ...turn, followContext: await prepareFollow(turn.prompt) };
  }

  private async prepareFollowContextForPrompt(
    backend: ExecutionRunHostRuntime,
    prompt: string,
    durableUserTranscriptLocalId?: string,
    executionRunId?: string,
    signal: AbortSignal = backend.getRuntimeLifetimeSignal(),
  ): Promise<SessionFollowPreparedContext | null> {
    // Follow settlement is defined only at the canonical provider-input outcome
    // boundary. A retained runtime without that boundary must not receive Follow
    // context that it can never acknowledge precisely.
    if ((!backend.subscribeProviderInputOutcomes && !backend.streamDirectVoiceTurn)
      || !durableUserTranscriptLocalId || !executionRunId) return null;
    const followContext = await this.prepareFollowContext?.({
      executionRunId,
      requiredPrompt: prompt,
      signal,
    }) ?? null;
    if (!followContext) return null;
    return {
      ...followContext,
      acknowledgeAccepted: (evidence) => {
        followContext.acknowledgeAccepted(evidence);
        const voiceAgent = executionRunId ? this.voiceAgents.get(executionRunId) : null;
        if (voiceAgent?.chatBackend !== backend || followContext.updates.length === 0) return;
        appendVoiceAgentHistoryContext(voiceAgent.history, {
          text: renderSessionInputContextPromptV1({ transformedUserText: '', sessionFollowUpdates: followContext.updates }),
        });
      },
    };
  }

  /**
   * The single Voice entry point onto the host input ABI. `deliverInput` reports a
   * refusal as a value rather than a throw, so admission is checked here: every Voice
   * turn below this point may assume the prompt actually reached the Agent, exactly as
   * it could when delivery failures always threw.
   */
  private async deliverPrompt(
    voiceAgent: VoiceAgentInstance,
    backend: ExecutionRunHostRuntime,
    runtimeId: string,
    prompt: string,
    context?: Parameters<ExecutionRunHostRuntime['deliverInput']>[2],
    followContext?: SessionFollowPreparedContext | null,
    durableUserTranscriptLocalId?: string,
  ) {
    // Human Voice turns enter the same admitted-input boundary as other Runs.
    // Preserve any narrower caller ceiling; never let missing prompt metadata
    // become a null authority at the native tool/permission bridge.
    const authority = resolveExecutionRunInputAuthority({
      permissionMode: voiceAgent.permissionIntent,
      ...(context && Object.hasOwn(context, 'causalPermissionAuthority')
        ? { causalPermissionAuthority: context.causalPermissionAuthority } : {}),
      ...(context?.effectiveCallerPermissionMode !== undefined
        ? { effectiveCallerPermissionMode: context.effectiveCallerPermissionMode } : {}),
    });
    if (!authority.ok) throw Object.assign(new Error(authority.error), { code: authority.errorCode });
    const composedPrompt = renderSessionInputContextPromptV1({
      transformedUserText: prompt,
      ...(followContext ? { sessionFollowUpdates: followContext.updates } : {}),
    });
    const localInputId = durableUserTranscriptLocalId ?? randomUUID();
    let settled = false;
    let unsubscribe: (() => void) | null = null;
    if (followContext && backend.subscribeProviderInputOutcomes) {
      unsubscribe = backend.subscribeProviderInputOutcomes((outcome) => {
        if (
          settled
          || outcome.localId !== localInputId
          || !isSessionProviderInputOutcomeTerminal(outcome)
        ) return;
        settled = true;
        if (unsubscribe) this.unsubscribeBestEffort(unsubscribe);
        if (outcome.kind === 'accepted') {
          followContext.acknowledgeAccepted({
            kind: 'admitted_input',
            localInputId: outcome.localId,
            userMessageSeq: outcome.userMessageSeq,
          });
        }
      });
      if (settled) this.unsubscribeBestEffort(unsubscribe);
    }
    let result: Awaited<ReturnType<ExecutionRunHostRuntime['deliverInput']>>;
    try {
      result = await backend.deliverInput(
        runtimeId,
        { text: composedPrompt },
        { ...context, localId: localInputId, causalPermissionAuthority: authority.causalPermissionAuthority,
          effectiveCallerPermissionMode: authority.effectiveCallerPermissionMode },
      );
    } catch (error) {
      settled = true;
      if (unsubscribe) this.unsubscribeBestEffort(unsubscribe);
      throw error;
    }
    if (result.status === 'admitted') return authority;
    settled = true;
    if (unsubscribe) this.unsubscribeBestEffort(unsubscribe);
    throw new VoiceAgentError(
      result.status === 'unsupported' ? 'VOICE_AGENT_UNSUPPORTED'
        : result.status === 'rejected' ? result.diagnostic.code : 'VOICE_AGENT_START_FAILED',
      result.diagnostic.message ?? `Voice prompt was not admitted (${result.diagnostic.code})`,
    );
  }

  private subscribeToChatBackend(
    voiceAgent: VoiceAgentInstance,
    backend: ExecutionRunHostRuntime,
    generation: number,
  ): () => void {
    const unsubscribeMessages = backend.subscribeMessages((msg: AgentMessage) => {
      if (voiceAgent.chatBackend !== backend || voiceAgent.chatGeneration !== generation) return;
      if (msg.type === 'event' && msg.name === 'provider_session_id') {
        this.notifyResumeHandleChanged(voiceAgent);
        return;
      }
      const activeStream = voiceAgent.activeTurnStream;
      if (activeStream?.cancelled) return;
      if (msg.type === 'tool-call') {
        const tools = activeStream?.tracedTools;
        // Hosted Voice Actions are timed at the actual function call above.
        if (tools && msg.toolName !== getVoiceActionFunctionTool().name && !tools.has(msg.callId)) {
          tools.set(msg.callId, msg.toolName);
          activeStream?.trace?.({ phase: 'native_tool_start', toolName: msg.toolName });
        }
        // Text before a native tool describes work still to be done. The SDK
        // publishes that message's snapshot before its tool-call boundary.
        voiceAgent.chatBuffer = '';
        return;
      }
      if (msg.type === 'tool-result' && activeStream?.tracedTools) {
        const toolName = activeStream.tracedTools.get(msg.callId);
        if (toolName !== undefined) {
          activeStream.tracedTools.delete(msg.callId);
          activeStream.trace?.({ phase: 'native_tool_end', toolName });
        }
      }
      if (msg.type !== 'model-output') return;
      if (activeStream?.traceFirstText && (msg.textDelta || msg.fullText)) {
        activeStream.traceFirstText({ phase: 'agent_first_text', source: msg.textDelta ? 'delta' : 'snapshot' });
        delete activeStream.traceFirstText;
      }
      if (typeof msg.textDelta === 'string') {
        voiceAgent.chatBuffer += msg.textDelta;
      }
      if (typeof msg.fullText === 'string') {
        voiceAgent.chatBuffer = msg.fullText;
      }
    });
    const unsubscribeActivity = this.subscribeToRuntimeActivity(voiceAgent, backend);
    return () => {
      this.unsubscribeBestEffort(unsubscribeMessages);
      if (unsubscribeActivity) this.unsubscribeBestEffort(unsubscribeActivity);
    };
  }

  private async replaceChatBackendAfterCancellation(voiceAgent: VoiceAgentInstance): Promise<void> {
    if (this.disposed || this.voiceAgents.get(voiceAgent.id) !== voiceAgent) return;
    const previousBackend = voiceAgent.chatBackend;
    const previousUnsubscribe = voiceAgent.unsubscribeChatMessages;
    let replacementBackend: ExecutionRunHostRuntime | null = null;
    let replacementUnsubscribe: (() => void) | null = null;
    const replacementGeneration = voiceAgent.chatGeneration + 1;
    try {
      replacementBackend = voiceAgent.createRuntime({
        ...(voiceAgent.actionTransport === 'native'
          ? { functionTools: this.createActionFunctionTools(() => voiceAgent, replacementGeneration) } : {}),
        backendTarget: voiceAgent.backendTarget,
        backendId: voiceAgent.backendId,
        modelId: voiceAgent.chatModelId,
        modelRole: 'chat',
        ...(voiceAgent.chatModelSelection ? { modelSelection: voiceAgent.chatModelSelection } : {}),
        ...(voiceAgent.chatTeamCredentialModel ? { teamCredentialModel: voiceAgent.chatTeamCredentialModel } : {}),
        ...(voiceAgent.sessionConfigOptionOverrides
          ? { sessionConfigOptionOverrides: voiceAgent.sessionConfigOptionOverrides }
          : {}),
        permissionIntent: voiceAgent.permissionIntent,
        start: { intent: 'voice_agent' },
        ...(voiceAgent.connectedServices !== undefined ? { connectedServices: voiceAgent.connectedServices } : {}),
      });
      if (replacementBackend === previousBackend) {
        throw new Error('Cancelled backend factory returned the tainted runtime instance');
      }
      // The instance owns the acquired replacement before native opening can wait.
      voiceAgent.replacementChatBackend = replacementBackend;
      // A cancelled provider runtime is tainted: provision a genuinely fresh
      // runtime before changing the live instance, then swap atomically.
      const replacementRuntime = await replacementBackend.provisionRuntime();
      if (this.voiceAgents.get(voiceAgent.id) !== voiceAgent) {
        await this.disposeRuntimeOnce(replacementBackend);
        return;
      }
      replacementUnsubscribe = this.subscribeToChatBackend(
        voiceAgent,
        replacementBackend,
        replacementGeneration,
      );

      // Commit the new generation only after every fallible preparation step
      // has succeeded. Until this point the canonical instance still owns and
      // can retire the previous generation.
      voiceAgent.chatBackend = replacementBackend;
      voiceAgent.chatSessionId = replacementRuntime.runtimeId;
      voiceAgent.chatGeneration = replacementGeneration;
      voiceAgent.chatSessionSeeded = false;
      voiceAgent.clearChatBuffer();
      voiceAgent.unsubscribeChatMessages = replacementUnsubscribe;
      this.unsubscribeBestEffort(previousUnsubscribe);
      this.notifyResumeHandleChanged(voiceAgent);
    } catch {
      if (replacementUnsubscribe) this.unsubscribeBestEffort(replacementUnsubscribe);
      if (replacementBackend && replacementBackend !== previousBackend) {
        await this.disposeRuntimeOnce(replacementBackend);
      }
      if (this.voiceAgents.get(voiceAgent.id) === voiceAgent) {
        this.voiceAgents.delete(voiceAgent.id);
        this.notifyActivityChanged(voiceAgent.id);
      }
      voiceAgent.activeTurnStream = null;
      await voiceAgent.dispose();
      await this.onTerminalFailure?.(voiceAgent.id, 'backend_replacement_failed');
      return;
    } finally {
      if (voiceAgent.replacementChatBackend === replacementBackend) voiceAgent.replacementChatBackend = null;
    }
    if (replacementBackend !== previousBackend) {
      await this.disposeRuntimeOnce(previousBackend);
    }
  }

  constructor(opts: Readonly<{
    createRuntime?: BackendFactory;
    createBackend?: BackendFactory;
    resolvePromptPreparation?: (args: ResolveVoicePromptPreparationArgs) => Promise<VoicePromptPreparation>;
    responseTimeoutMs?: number | null;
    onIdleReaped?: (voiceAgentId: string) => Promise<void>;
    onTerminalFailure?: (voiceAgentId: string, reason: 'backend_replacement_failed') => Promise<void>;
    onActivityChanged?: (voiceAgentId: string, cause?: 'start_completed') => void;
    onResumeHandleChanged?: (voiceAgentId: string, handle: ExecutionRunResumeHandle | null) => void;
    prepareFollowContext?: (input: Readonly<{
      executionRunId: string;
      requiredPrompt: string;
      signal: AbortSignal;
    }>) => Promise<SessionFollowPreparedContext | null>;
  }>) {
    const createRuntime = opts.createRuntime ?? opts.createBackend;
    if (!createRuntime) {
      throw new Error('VoiceAgentManager requires a runtime factory');
    }
    this.createRuntime = createRuntime;
    this.resolvePromptPreparation = opts.resolvePromptPreparation ?? (async () => ({
      systemAppendBlocks: [], disabledActionIds: listDisabledActionIdsForSurface('voice'),
      memoryRecallGuidanceEnabled: await resolveCliMemoryRecallGuidanceEnabled({ surfaces: ['voice'] }),
    }));
    this.responseTimeoutMs =
      typeof opts.responseTimeoutMs === 'number' && Number.isFinite(opts.responseTimeoutMs) && opts.responseTimeoutMs > 0
        ? Math.floor(opts.responseTimeoutMs)
        : null;
    this.onIdleReaped = typeof opts.onIdleReaped === 'function' ? opts.onIdleReaped : null;
    this.onTerminalFailure = typeof opts.onTerminalFailure === 'function' ? opts.onTerminalFailure : null;
    this.onResumeHandleChanged = opts.onResumeHandleChanged ?? null;
    this.onActivityChanged = opts.onActivityChanged ?? null;
    this.prepareFollowContext = typeof opts.prepareFollowContext === 'function' ? opts.prepareFollowContext : null;
  }

  private updateIdleDeadline(voiceAgent: VoiceAgentInstance): void {
    if (this.disposed || this.retiringVoiceAgents.has(voiceAgent.id) || this.isTurnInFlight(voiceAgent.id)) {
      voiceAgent.cancelIdleDeadline?.();
      voiceAgent.cancelIdleDeadline = null;
      return;
    }
    if (voiceAgent.cancelIdleDeadline) return;
    voiceAgent.cancelIdleDeadline = armDeadlineTimer(Date.now() + voiceAgent.idleTtlMs, () => {
      voiceAgent.cancelIdleDeadline = null;
      if (this.voiceAgents.get(voiceAgent.id) !== voiceAgent || this.disposed || this.isTurnInFlight(voiceAgent.id)) return;
      const retirement = this.beginRetirement(voiceAgent.id, async () => {
        try {
          await this.onIdleReaped?.(voiceAgent.id);
        } finally {
          if (this.voiceAgents.get(voiceAgent.id) === voiceAgent) this.voiceAgents.delete(voiceAgent.id);
          await voiceAgent.dispose();
        }
      });
      void this.trackWork(voiceAgent, 'lifecycleInFlight', retirement).catch(() => {});
    }, { unref: true });
  }

  getResumeHandle(voiceAgentId: string): ExecutionRunResumeHandle | null {
    const voiceAgent = this.voiceAgents.get(voiceAgentId) ?? null;
    if (!voiceAgent) return null;
    const chatProviderSessionId = voiceAgent.chatBackend.readProviderSessionId?.() ?? null;
    if (!chatProviderSessionId) return null;
    const commitProviderSessionId = voiceAgent.commitBackend?.readProviderSessionId?.() ?? null;
    if (commitProviderSessionId) {
      return {
        kind: 'voice_agent_sessions.v1',
        backendTarget: readBackendTargetRefV2(voiceAgent.backendTarget),
        chatProviderSessionId,
        commitProviderSessionId,
      };
    }
    return {
      kind: 'provider_session.v1',
      backendTarget: readBackendTargetRefV2(voiceAgent.backendTarget),
      providerSessionId: chatProviderSessionId,
    };
  }

  private notifyResumeHandleChanged(voiceAgent: VoiceAgentInstance): void {
    if (
      this.voiceAgents.get(voiceAgent.id) !== voiceAgent
      || this.retiringVoiceAgents.has(voiceAgent.id)
      || this.disposed
    ) return;
    this.onResumeHandleChanged?.(voiceAgent.id, this.getResumeHandle(voiceAgent.id));
  }

  async waitForRetirement(voiceAgentId: string): Promise<void> {
    const retirement = this.retiringVoiceAgents.get(voiceAgentId)
      ?? this.voiceAgents.get(voiceAgentId)?.lifecycleInFlight
      ?? null;
    if (!retirement) return;
    await retirement.catch(() => {});
  }

  private async ensureCommitBackendSession(voiceAgent: VoiceAgentInstance): Promise<void> {
    if (voiceAgent.commitBackend && voiceAgent.commitSessionId) {
      return;
    }

    let commitBackend: ExecutionRunHostRuntime | null = null;
    try {
      const connectedServices = readVoiceCommitConnectedServices(voiceAgent);
      commitBackend = voiceAgent.createRuntime({
        backendTarget: voiceAgent.backendTarget,
        backendId: voiceAgent.backendId,
        modelId: voiceAgent.commitModelId,
        modelRole: 'commit',
        ...(voiceAgent.commitModelSelection ? { modelSelection: voiceAgent.commitModelSelection } : {}),
        ...(voiceAgent.commitTeamCredentialModel ? { teamCredentialModel: voiceAgent.commitTeamCredentialModel } : {}),
        ...(voiceAgent.sessionConfigOptionOverrides
          ? { sessionConfigOptionOverrides: voiceAgent.sessionConfigOptionOverrides }
          : {}),
        permissionIntent: voiceAgent.permissionIntent,
        start: { intent: 'voice_agent' },
        ...(connectedServices !== undefined ? { connectedServices } : {}),
      });
      // Publish the provisional runtime to the unpublished instance before the
      // first await. A concurrent stop then reaches the same instance disposer,
      // and both that path and this failure path converge on disposeRuntimeOnce.
      voiceAgent.commitBackend = commitBackend;
      commitBackend.subscribeMessages((msg: AgentMessage) => {
        if (voiceAgent.commitBackend !== commitBackend) return;
        if (msg.type === 'event' && msg.name === 'provider_session_id') {
          this.notifyResumeHandleChanged(voiceAgent);
          return;
        }
        if (msg.type !== 'model-output') return;
        if (typeof msg.textDelta === 'string') voiceAgent.commitBuffer += msg.textDelta;
        if (typeof msg.fullText === 'string') voiceAgent.commitBuffer = msg.fullText;
      });

      this.subscribeToRuntimeActivity(voiceAgent, commitBackend);

      const runtimeId = await (async () => {
        return (
          await commitBackend.provisionRuntime(
            voiceAgent.commitResumeSessionId
              ? { resumeRuntimeId: voiceAgent.commitResumeSessionId }
              : undefined,
          )
        ).runtimeId;
      })();
      voiceAgent.commitSessionId = runtimeId;
      voiceAgent.commitResumeSessionId = null;
      this.notifyResumeHandleChanged(voiceAgent);
    } catch (e: unknown) {
      if (voiceAgent.commitBackend === commitBackend) {
        voiceAgent.commitBackend = null;
        voiceAgent.commitSessionId = null;
      }
      if (commitBackend) await this.disposeRuntimeOnce(commitBackend).catch(() => {});
      throw toVoiceAgentStartError(e, resolveExecutionRunRuntimeBackendId(voiceAgent.backendTarget), 'commit backend unavailable');
    }
  }

  async start(
    params: VoiceAgentStartParams,
    options?: Readonly<{
      createRuntime?: BackendFactory;
      /** Run admission selects transport from the authored Agent descriptor. */
      actionTransport?: 'native' | 'mcp';
      signal?: AbortSignal;
      readHistoryContextWindowTokens?: VoiceHistoryContextWindowReader;
    }>,
  ): Promise<VoiceAgentStartResult> {
    if (this.disposed) {
      throw new VoiceAgentError('VOICE_AGENT_START_FAILED', 'Manager is disposed');
    }
    assertVoiceModelSelectionMatches(params.chatModelSelection, {
      backendTarget: params.backendTarget,
      modelId: params.chatModelId,
      role: 'chat',
    });
    assertVoiceModelSelectionMatches(params.commitModelSelection, {
      backendTarget: params.backendTarget,
      modelId: params.commitModelId,
      role: 'commit',
    });

    const voiceAgentId = typeof params.voiceAgentId === 'string' && params.voiceAgentId.trim().length > 0
      ? params.voiceAgentId.trim()
      : randomUUID();
    const rawTtlSeconds = Number.isFinite(params.idleTtlSeconds)
      ? Math.floor(params.idleTtlSeconds)
      : VoiceLocalConversationSchema.parse({}).agent.idleTtlSeconds;
    const idleTtlMs =
      Math.max(1, rawTtlSeconds) * 1000;
    const verbosity: Verbosity = params.verbosity === 'balanced' ? 'balanced' : 'short';
    const disabledActionIds = Array.isArray(params.disabledActionIds)
      ? params.disabledActionIds.map((value) => String(value ?? '').trim()).filter(Boolean)
      : [];
    if (
      this.voiceAgents.has(voiceAgentId)
      || this.startingVoiceAgents.has(voiceAgentId)
      || this.retiringVoiceAgents.has(voiceAgentId)
    ) {
      throw new VoiceAgentError('VOICE_AGENT_START_FAILED', 'Voice agent is already active');
    }
    let resolveStartSettled!: () => void;
    const startSettled = new Promise<void>((resolve) => {
      resolveStartSettled = resolve;
    });
    const startOccurrence = {
      cancelled: false,
      abortController: new AbortController(),
      runtime: null as ExecutionRunHostRuntime | null,
      provisionalCleanup: null as (() => Promise<void>) | null,
      settled: startSettled,
      resolveSettled: resolveStartSettled,
    };
    this.startingVoiceAgents.set(voiceAgentId, startOccurrence);
    this.notifyActivityChanged(voiceAgentId);
    const startSignal = options?.signal
      ? AbortSignal.any([startOccurrence.abortController.signal, options.signal])
      : startOccurrence.abortController.signal;
    const cancelStart = (): void => {
      startOccurrence.cancelled = true;
      void startOccurrence.provisionalCleanup?.().catch(() => {});
    };
    startSignal.addEventListener('abort', cancelStart, { once: true });
    const ensureCurrentStart = (): void => {
      if (
        this.disposed
        || startSignal.aborted
        || startOccurrence.cancelled
        || this.startingVoiceAgents.get(voiceAgentId) !== startOccurrence
      ) {
        throw new VoiceAgentError('VOICE_AGENT_START_FAILED', 'Voice agent start was cancelled');
      }
    };
    const createRuntime = options?.createRuntime ?? this.createRuntime;
    const actionTransport = options?.actionTransport ?? 'native';
    const backendId = resolveExecutionRunRuntimeBackendId(params.backendTarget);

    let chatBackendForCleanup: ExecutionRunHostRuntime | undefined;
    let instanceForCleanup: VoiceAgentInstance | null = null;
    try {
      ensureCurrentStart();
      const systemAppendBlocksContext = {
        voiceAgentId,
        profileId: params.profileId ?? null,
        sessionId: params.contextSessionId ?? null,
      };
      const resume = (() => {
        const handle = params.resumeHandle ?? null;
        if (!handle) return { chatSessionId: null as string | null, commitSessionId: null as string | null };
        if (handle.kind === 'provider_session.v1') {
          return { chatSessionId: handle.providerSessionId as string, commitSessionId: null as string | null };
        }
        return {
          chatSessionId: handle.chatProviderSessionId as string,
          commitSessionId: handle.commitProviderSessionId as string,
        };
      })();

      const chatBackend = (chatBackendForCleanup = createRuntime({
        ...(actionTransport === 'native'
          ? { functionTools: this.createActionFunctionTools(() => instanceForCleanup, 0) } : {}),
        backendTarget: params.backendTarget,
        backendId,
        modelId: params.chatModelId,
        modelRole: 'chat',
        ...(params.chatModelSelection ? { modelSelection: params.chatModelSelection } : {}),
        ...(params.chatTeamCredentialModel ? { teamCredentialModel: params.chatTeamCredentialModel } : {}),
        ...(params.sessionConfigOptionOverrides
          ? { sessionConfigOptionOverrides: params.sessionConfigOptionOverrides }
          : {}),
        permissionIntent: params.permissionIntent,
        start: { intent: 'voice_agent' },
        ...(params.connectedServices !== undefined ? { connectedServices: params.connectedServices } : {}),
      }));
      startOccurrence.runtime = chatBackend;
      // The start occurrence owns one cleanup handle as soon as a runtime exists.
      // Stop may invoke it while provisioning or READY is still pending; the
      // runtime WeakMap and the instance disposer make the eventual start catch
      // converge on the same disposal rather than retiring it twice.
      startOccurrence.provisionalCleanup = () => instanceForCleanup
        ? instanceForCleanup.dispose()
        : this.disposeRuntimeOnce(chatBackend);
      ensureCurrentStart();

      const clearChatBuffer = () => {
        if (instanceForCleanup) {
          instanceForCleanup.chatBuffer = '';
          instanceForCleanup.chatActionFailure = undefined;
        }
      };
      const clearCommitBuffer = () => {
        if (instanceForCleanup) instanceForCleanup.commitBuffer = '';
      };
      const instance: VoiceAgentInstance = {
        actionTransport,
        id: voiceAgentId,
        backendTarget: params.backendTarget,
        backendId,
        createRuntime,
        readHistoryContextWindowTokens: options?.readHistoryContextWindowTokens,
        chatBackend,
        replacementChatBackend: null,
        chatSessionId: '',
        commitIsolation: params.commitIsolation === true,
        commitBackend: null,
        commitSessionId: null,
        commitResumeSessionId: resume.commitSessionId,
        permissionIntent: params.permissionIntent,
        verbosity,
        chatModelId: params.chatModelId,
        commitModelId: params.commitModelId,
        ...(params.chatModelSelection ? { chatModelSelection: params.chatModelSelection } : {}),
        ...(params.commitModelSelection ? { commitModelSelection: params.commitModelSelection } : {}),
        ...(params.chatTeamCredentialModel ? { chatTeamCredentialModel: params.chatTeamCredentialModel } : {}),
        ...(params.commitTeamCredentialModel ? { commitTeamCredentialModel: params.commitTeamCredentialModel } : {}),
        ...(params.sessionConfigOptionOverrides
          ? { sessionConfigOptionOverrides: params.sessionConfigOptionOverrides }
          : {}),
        initialContext: params.initialContext,
        ...(params.voicePolicy ? { voicePolicy: {
          assistantLanguage: params.voicePolicy.assistantLanguage,
          welcome: { ...params.voicePolicy.welcome },
        } } : {}),
        ...(params.connectedServices !== undefined ? { connectedServices: params.connectedServices } : {}),
        ...(params.commitConnectedServices !== undefined ? { commitConnectedServices: params.commitConnectedServices } : {}),
        requestedDisabledActionIds: disabledActionIds,
        disabledActionIds: [...disabledActionIds],
        memoryRecallGuidanceEnabled: false,
        systemAppendBlocksContext,
        systemAppendBlocks: [],
        chatSessionSeeded: false,
        chatInstructionsDirty: false,
        welcomed: Boolean(resume.chatSessionId),
        history: [] as VoiceAgentTurn[],
        cancelIdleDeadline: null,
        idleTtlMs,
        inFlight: null,
        lifecycleInFlight: null,
        chatGeneration: 0,
        chatBuffer: '',
        commitBuffer: '',
        clearChatBuffer,
        clearCommitBuffer,
        unsubscribeChatMessages: () => {},
        activeTurnStream: null,
        dispose: (() => {
          let disposeInFlight: Promise<void> | null = null;
          return () => {
            if (disposeInFlight) return disposeInFlight;
            disposeInFlight = (async () => {
              instance.cancelIdleDeadline?.();
              instance.cancelIdleDeadline = null;
              this.closeTurnStream(instance.activeTurnStream);
              this.unsubscribeBestEffort(instance.unsubscribeChatMessages);
              const disposals: Promise<unknown>[] = [this.disposeRuntimeOnce(instance.chatBackend)];
              if (instance.commitBackend && instance.commitBackend !== instance.chatBackend) {
                disposals.push(this.disposeRuntimeOnce(instance.commitBackend));
              }
              if (instance.replacementChatBackend) {
                disposals.push(this.disposeRuntimeOnce(instance.replacementChatBackend));
              }
              await Promise.allSettled(disposals);
            })();
            return disposeInFlight;
          };
        })(),
      };
      instanceForCleanup = instance;
      instance.unsubscribeChatMessages = this.subscribeToChatBackend(instance, chatBackend, instance.chatGeneration);

      // All provisional runtimes are owned by the unpublished instance before any
      // preparation awaits. Stop and startup failure share its idempotent disposer.
      const [preparation, chatRuntime] = await Promise.all([
        this.resolvePromptPreparation({ ...systemAppendBlocksContext, signal: startSignal }),
        chatBackend.provisionRuntime(resume.chatSessionId ? { resumeRuntimeId: resume.chatSessionId } : undefined),
        resume.commitSessionId ? this.ensureCommitBackendSession(instance) : Promise.resolve(),
      ]);
      ensureCurrentStart();
      instance.chatSessionId = chatRuntime.runtimeId;
      instance.systemAppendBlocks = [...preparation.systemAppendBlocks];
      instance.memoryRecallGuidanceEnabled = preparation.memoryRecallGuidanceEnabled;
      instance.disabledActionIds = [...new Set([...disabledActionIds, ...preparation.disabledActionIds])];

      const direct = !!instance.chatBackend.streamDirectVoiceTurn;
      if (direct) instance.actionTransport = 'native';
      const bootstrapMode = params.bootstrapMode ?? 'none';
      let preparedInstructionsFor: VoicePromptPreparation['preparedInstructionsFor'];
      if (!direct && !resume.chatSessionId && bootstrapMode === 'ready_handshake') {
        const shouldDeferInitialContextUntilFirstTurn = params.initialContextMode === 'first_turn';
        instance.clearChatBuffer();
        const prompt = buildVoiceAgentBootstrapPrompt({
          actionTransport: instance.actionTransport,
          verbosity: instance.verbosity,
          initialContext: shouldDeferInitialContextUntilFirstTurn ? '' : instance.initialContext,
          mode: 'ready_handshake',
          voicePolicy: instance.voicePolicy,
          disabledActionIds: instance.disabledActionIds,
          memoryRecallGuidanceEnabled: instance.memoryRecallGuidanceEnabled,
          systemAppendBlocks: instance.systemAppendBlocks,
        });
        await this.deliverPrompt(instance, instance.chatBackend, instance.chatSessionId, prompt);
        ensureCurrentStart();
        if (instance.chatBackend.waitForTurnCompletion) {
          await instance.chatBackend.waitForTurnCompletion(this.resolveResponseTimeoutMs(params.bootstrapTimeoutMs));
          ensureCurrentStart();
        }
        instance.clearChatBuffer();
        instance.chatSessionSeeded = !shouldDeferInitialContextUntilFirstTurn;
        // A readiness handshake is not a greeting to the user.
        instance.welcomed = false;
        preparedInstructionsFor = preparation.preparedInstructionsFor;
      }

      ensureCurrentStart();
      this.startingVoiceAgents.delete(voiceAgentId);
      this.voiceAgents.set(voiceAgentId, instance);
      this.notifyActivityChanged(voiceAgentId, 'start_completed');

      return {
        voiceAgentId,
        ...(preparedInstructionsFor ? { preparedInstructionsFor } : {}),
        effective: {
          chatModelId: params.chatModelId,
          commitModelId: params.commitModelId,
          permissionIntent: params.permissionIntent,
        },
      };
    } catch (e: unknown) {
      const disposals: Promise<unknown>[] = [];
      const registeredVoiceAgent = this.voiceAgents.get(voiceAgentId) ?? null;
      if (registeredVoiceAgent && registeredVoiceAgent === instanceForCleanup) {
        this.voiceAgents.delete(voiceAgentId);
        this.notifyActivityChanged(voiceAgentId);
        disposals.push(registeredVoiceAgent.dispose());
      } else if (instanceForCleanup) {
        disposals.push(instanceForCleanup.dispose());
      } else if (chatBackendForCleanup) {
        disposals.push(this.disposeRuntimeOnce(chatBackendForCleanup));
      }
      await Promise.allSettled(disposals);
      throw toVoiceAgentStartError(e, resolveExecutionRunRuntimeBackendId(params.backendTarget), 'start failed');
    } finally {
      startSignal.removeEventListener('abort', cancelStart);
      if (this.startingVoiceAgents.get(voiceAgentId) === startOccurrence) {
        this.startingVoiceAgents.delete(voiceAgentId);
        this.notifyActivityChanged(voiceAgentId);
      }
      startOccurrence.resolveSettled();
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;

    const startingIds = [...this.startingVoiceAgents.keys()];
    for (const occurrence of this.startingVoiceAgents.values()) {
      occurrence.cancelled = true;
      occurrence.abortController.abort();
      void occurrence.provisionalCleanup?.().catch(() => {});
    }
    this.startingVoiceAgents.clear();
    for (const voiceAgentId of startingIds) this.notifyActivityChanged(voiceAgentId);

    const toStop = [...this.voiceAgents.values()];
    for (const voiceAgent of toStop) this.closeTurnStream(voiceAgent.activeTurnStream);
    this.voiceAgents.clear();
    for (const voiceAgent of toStop) {
      if (voiceAgent.inFlight || voiceAgent.lifecycleInFlight) this.notifyActivityChanged(voiceAgent.id);
    }

    await Promise.allSettled(
      toStop.map(async (m) => {
        await m.dispose();
        if (m.lifecycleInFlight) await m.lifecycleInFlight.catch(() => {});
        if (m.inFlight) await m.inFlight.catch(() => {});
      }),
    );
  }

  async sendTurn(params: Readonly<{ voiceAgentId: string; userText: string }>): Promise<VoiceAgentSendTurnResult> {
    const voiceAgent = this.voiceAgents.get(params.voiceAgentId);
    if (!voiceAgent) throw new VoiceAgentError('VOICE_AGENT_NOT_FOUND', 'Voice agent not found');
    if (voiceAgent.lifecycleInFlight || voiceAgent.inFlight) throw new VoiceAgentError('VOICE_AGENT_BUSY', 'Voice agent busy');

    const run = (async () => {
      const { ensureCurrent, prompt, followContext } = await this.prepareChatTurn(voiceAgent, params.userText);
      voiceAgent.clearChatBuffer();
      ensureCurrent();
      const direct = await voiceAgent.chatBackend.streamDirectVoiceTurn?.({
        userText: params.userText, prompt, signal: voiceAgent.chatBackend.getRuntimeLifetimeSignal(),
      });
      if (!direct) await runVoiceAgentTurn(voiceAgent.chatBackend,
        () => this.deliverPrompt(voiceAgent, voiceAgent.chatBackend, voiceAgent.chatSessionId, prompt, undefined, followContext),
        this.resolveResponseTimeoutMs());
      if (!direct?.actions.length) {
        voiceAgent.chatSessionSeeded = true;
        if (!direct || direct.sentPreparedPrompt) voiceAgent.chatInstructionsDirty = false;
      }
      voiceAgent.welcomed = true;
      const assistantText = direct?.text ?? this.readChatOutput(voiceAgent).assistantText;
      appendVoiceAgentHistoryTurn(voiceAgent.history, { userText: params.userText, assistantText });
      return { assistantText, ...(direct?.actions.length ? { actions: direct.actions } : {}) };
    })();

    try {
      return await this.trackWork(voiceAgent, 'inFlight', run);
    } catch (error) {
      throw normalizeVoiceAgentTurnError(error);
    }
  }

  async welcome(params: Readonly<{
    voiceAgentId: string;
    welcomeText?: string;
    causalPermissionAuthority?: import('@happier-dev/protocol').SessionInputCausalPermissionAuthorityV1;
  }>): Promise<Readonly<{ assistantText: string; preparedInstructionsFor?: VoicePromptPreparation['preparedInstructionsFor'] }>> {
    const voiceAgent = this.voiceAgents.get(params.voiceAgentId);
    if (!voiceAgent) throw new VoiceAgentError('VOICE_AGENT_NOT_FOUND', 'Voice agent not found');
    if (voiceAgent.lifecycleInFlight || voiceAgent.inFlight || voiceAgent.activeTurnStream) {
      throw new VoiceAgentError('VOICE_AGENT_BUSY', 'Voice agent busy');
    }

    // Idempotent across backend replacement: a second welcome would pollute conversation memory.
    if (voiceAgent.welcomed) return { assistantText: '' };

    const run = (async () => {
      const { ensureCurrent, preparedInstructionsFor } = await this.prepareSystemAppendBlocks(voiceAgent);
      voiceAgent.clearChatBuffer();
      const prompt = buildVoiceAgentBootstrapPrompt({
        actionTransport: voiceAgent.actionTransport,
        verbosity: voiceAgent.verbosity,
        initialContext: voiceAgent.initialContext,
        mode: 'welcome',
        voicePolicy: voiceAgent.voicePolicy,
        welcomeText: params.welcomeText,
        disabledActionIds: voiceAgent.disabledActionIds,
        memoryRecallGuidanceEnabled: voiceAgent.memoryRecallGuidanceEnabled,
        systemAppendBlocks: voiceAgent.systemAppendBlocks,
      });
      ensureCurrent();
      await runVoiceAgentTurn(voiceAgent.chatBackend,
        () => this.deliverPrompt(
          voiceAgent,
          voiceAgent.chatBackend,
          voiceAgent.chatSessionId,
          prompt,
          params.causalPermissionAuthority
            ? { causalPermissionAuthority: params.causalPermissionAuthority }
            : undefined,
        ), this.resolveResponseTimeoutMs());
      ensureCurrent();
      const assistantText = this.readChatOutput(voiceAgent).assistantText;
      voiceAgent.clearChatBuffer();
      voiceAgent.chatSessionSeeded = !voiceAgent.chatBackend.streamDirectVoiceTurn;
      voiceAgent.chatInstructionsDirty = false;
      voiceAgent.welcomed = true;
      return { assistantText, ...(preparedInstructionsFor ? { preparedInstructionsFor } : {}) };
    })();

    return await this.trackWork(voiceAgent, 'inFlight', run);
  }

  getImageDestination(voiceAgentId: string): string | undefined {
    return this.voiceAgents.get(voiceAgentId)?.chatBackend.streamDirectVoiceTurn?.imageDestination;
  }

  async startTurnStream(params: Readonly<{
    voiceAgentId: string;
    userText: string;
    images?: readonly import('@happier-dev/protocol/execution/runs/streaming').ExecutionRunVoiceTurnImage[];
    speechSegmentTargetChars?: number;
    durableUserTranscriptLocalId?: string;
    causalPermissionAuthority?: import('@happier-dev/protocol').SessionInputCausalPermissionAuthorityV1;
    /** The person this turn works for. */
    actionRequestAttributionV1?: import('@happier-dev/protocol').ActionRequestAttributionV1;
    onTurnFinal?: (assistantText: string) => Promise<void> | void;
  }>): Promise<VoiceAgentTurnStreamStartResult> {
    const voiceAgent = this.voiceAgents.get(params.voiceAgentId);
    if (!voiceAgent) throw new VoiceAgentError('VOICE_AGENT_NOT_FOUND', 'Voice agent not found');
    if (voiceAgent.lifecycleInFlight || voiceAgent.inFlight || voiceAgent.activeTurnStream) {
      throw new VoiceAgentError('VOICE_AGENT_BUSY', 'Voice agent busy');
    }

    voiceAgent.clearChatBuffer();
    const streamId = randomUUID();
    const trace = createVoiceLatencyTrace({ streamId });
    const eventWaiters = new Set<() => void>();
    const stream: VoiceAgentTurnStreamState = {
      id: streamId,
      ...(trace ? { trace, traceFirstText: trace, tracedTools: new Map() } : {}),
      userText: params.userText,
      events: [],
      done: false,
      run: Promise.resolve(),
      completedHistory: false,
      cancelled: false,
      preparationAbortController: new AbortController(),
      outputSpeechBuffer: '',
      outputSpeechText: '',
      outputBudget: createVoiceAgentOutputTurnV1(streamId),
      outputIncomplete: false,
      outputSeq: 0,
      outputSegmentIndex: 0,
      targetChars: params.speechSegmentTargetChars,
      eventWaiters,
      onEventsChanged: () => { for (const wake of eventWaiters) wake(); },
    };
    voiceAgent.activeTurnStream = stream;

    const settleCancelled = (): boolean => {
      if (!stream.cancelled) {
        return false;
      }
      stream.outputSpeechBuffer = '';
      voiceAgent.clearChatBuffer();
      if (!stream.events.some((event) => event.t === 'voice_output' && event.output.kind === 'turn_cancelled')) {
        stream.events.push({
          t: 'voice_output',
          output: { v: 1, kind: 'turn_cancelled', turnId: stream.id, seq: stream.outputSeq },
        });
        stream.outputSeq += 1;
      }
      stream.done = true;
      stream.onEventsChanged();
      return true;
    };

    const run = (async () => {
      try {
        const { ensureCurrent, preparedInstructionsFor, prompt, omittedTurns, followContext } = await this.prepareChatTurn(
          voiceAgent, params.userText, stream, params.durableUserTranscriptLocalId, params.voiceAgentId,
        );
        // Follow hydration is an awaited network read, so a barge-in or explicit
        // cancel can land while it is pending. Delivery is the provider effect
        // boundary: a turn already reported cancelled must not reach the backend
        // — which is still live at this point — and must not acknowledge the
        // Follow frontier for content nothing ever consumed.
        if (settleCancelled()) return;
        ensureCurrent();
        if (omittedTurns > 0) {
          const output = { v: 1, kind: 'display_status', turnId: stream.id, seq: stream.outputSeq,
            statusId: `${stream.id}:context-fit`, text: VOICE_HISTORY_CONTEXT_FIT_STATUS_TEXT } as const;
          stream.outputBudget = ingestVoiceAgentOutputEventV1(stream.outputBudget, output).state;
          stream.events.push({ t: 'voice_output', output });
          stream.outputSeq += 1;
          stream.onEventsChanged();
        }
        const patchSpeech: Parameters<typeof ingestVoiceAgentStreamingDelta>[1] = (next) => {
          Object.assign(stream, next);
        };
        const directTurn = voiceAgent.chatBackend.streamDirectVoiceTurn;
        let direct: Awaited<ReturnType<NonNullable<typeof directTurn>>> | undefined;
        try {
          if (directTurn) {
            const authority = resolveExecutionRunInputAuthority({
              permissionMode: voiceAgent.permissionIntent,
              ...(params.causalPermissionAuthority ? { causalPermissionAuthority: params.causalPermissionAuthority } : {}),
            });
            if (!authority.ok) throw Object.assign(new Error(authority.error), { code: authority.errorCode });
            const chunker = createStreamingSpeechTextChunker({ targetChars: stream.targetChars });
            const publishChunks = (chunks: readonly string[]) => {
              for (const chunk of chunks) publishVoiceAgentSpeechSegment(stream, patchSpeech, chunk, ' ');
            };
            trace?.({ phase: 'agent_dispatch' });
            direct = await directTurn({
              userText: params.userText,
              prompt: renderSessionInputContextPromptV1({
                transformedUserText: prompt,
                ...(followContext ? { sessionFollowUpdates: followContext.updates } : {}),
              }),
              images: params.images,
              signal: stream.preparationAbortController.signal,
              onTextDelta: (delta) => {
                if (stream.cancelled) return;
                stream.traceFirstText?.({ phase: 'agent_first_text', source: 'delta' });
                delete stream.traceFirstText;
                publishChunks(chunker.push(delta));
              },
            });
            if (settleCancelled()) return;
            ensureCurrent();
            publishChunks(chunker.flush());
            if (direct.sentPreparedPrompt) {
              if (params.durableUserTranscriptLocalId) followContext?.acknowledgeAccepted({
                kind: 'admitted_input', localInputId: params.durableUserTranscriptLocalId, userMessageSeq: null,
              });
              if (preparedInstructionsFor) stream.preparedInstructionsFor = preparedInstructionsFor;
            }
          } else await runVoiceAgentTurn(voiceAgent.chatBackend, async () => {
            trace?.({ phase: 'agent_dispatch' });
            await this.deliverPrompt(
              voiceAgent,
              voiceAgent.chatBackend,
              voiceAgent.chatSessionId,
              prompt,
              {
                ...(params.causalPermissionAuthority ? { causalPermissionAuthority: params.causalPermissionAuthority } : {}),
                ...(params.actionRequestAttributionV1 ? { actionRequestAttributionV1: params.actionRequestAttributionV1 } : {}),
              },
              followContext,
              params.durableUserTranscriptLocalId,
            );
            if (settleCancelled()) return;
            ensureCurrent();
            if (preparedInstructionsFor) {
              stream.preparedInstructionsFor = preparedInstructionsFor;
              stream.onEventsChanged();
            }
          }, this.resolveResponseTimeoutMs());
        } finally {
          trace?.({ phase: 'agent_settled' });
          if (trace) {
            delete stream.traceFirstText;
            delete stream.tracedTools;
          }
        }
        if (settleCancelled()) return;
        if (!direct?.actions.length) {
          // A barge-in can abandon a proposed tool round before its results
          // commit the Broker history. Keep pending instructions available.
          voiceAgent.chatSessionSeeded = true;
          // Tool results commit the thread without sending any refreshed prompt.
          if (!direct || direct.sentPreparedPrompt) voiceAgent.chatInstructionsDirty = false;
        }
        voiceAgent.welcomed = true;
        if (settleCancelled()) return;

        const extracted = direct ? undefined : this.readChatOutput(voiceAgent);
        if (extracted) {
          // Native tool boundaries discard procedural narration. Admit only the
          // settled answer from native transports, which have no final-answer flag.
          if (extracted.invalidActionBlock) stream.outputSpeechBuffer = extracted.assistantText;
          else ingestVoiceAgentStreamingDelta(stream, patchSpeech, voiceAgent.chatBuffer);
          finalizeVoiceAgentStreamingSpeech(stream, patchSpeech);
        }

        if (settleCancelled()) return;
        const sideEffects = direct?.actions.map((action, index) => {
          const seq = stream.outputSeq + index;
          return { v: 1, kind: 'side_effect', turnId: stream.id, seq, effectId: `${stream.id}:tool:${index}`, action } as const;
        }) ?? [];
        // Validate the action batch before publishing any part of it.
        const outputBudget = sideEffects.reduce((budget, output) => ingestVoiceAgentOutputEventV1(budget, output).state, stream.outputBudget);
        const desiredText = (direct?.text ?? extracted?.assistantText ?? '').trim();
        const finalCandidate = { v: 1, kind: 'turn_final', turnId: stream.id, seq: outputBudget.nextSeq, text: desiredText } as const;
        let cleanText = fitVoiceAgentOutputTextV1(outputBudget, finalCandidate, '', VOICE_OUTPUT_INCOMPLETE_TEXT);
        if (cleanText.length < desiredText.length) {
          stream.outputIncomplete = true;
        }
        if (stream.outputIncomplete) {
          // Speech already consumed is retained in the terminal transcript even
          // when a later provider fullText changes its wording.
          if (stream.outputSpeechText && !cleanText.startsWith(stream.outputSpeechText.trimEnd())) {
            cleanText = stream.outputSpeechText.trimEnd();
          }
        }
        if (stream.outputIncomplete) cleanText += VOICE_OUTPUT_INCOMPLETE_TEXT;
        if (settleCancelled()) return;
        appendVoiceAgentHistoryTurn(voiceAgent.history, {
          userText: params.userText,
          assistantText: cleanText,
        });
        if (settleCancelled()) return;
        stream.completedHistory = true;
        if (settleCancelled()) return;
        await params.onTurnFinal?.(cleanText);
        if (settleCancelled()) return;
        for (const output of sideEffects) stream.events.push({ t: 'voice_output', output });
        stream.events.push({
          t: 'voice_output',
          output: { ...finalCandidate, text: redactTranscriptSecrets(cleanText) },
        });
        stream.outputSeq = finalCandidate.seq + 1;
      } catch (error: unknown) {
        stream.preparedInstructionsFor = undefined;
        if (settleCancelled()) return;
        const failure = normalizeVoiceAgentTurnError(error);
        const message = failure instanceof Error ? failure.message : 'stream_failed';
        const code = readExecutionRunErrorCode(failure);
        const runtimeIssueV1 = readExecutionRunRuntimeIssue(failure);
        stream.events.push(ExecutionRunTurnStreamEventErrorSchema.parse({
          t: 'error', error: redactTranscriptSecrets(message), ...(code ? { errorCode: code } : {}),
          ...(runtimeIssueV1 ? { runtimeIssueV1 } : {}),
          ...(failure && typeof failure === 'object' && 'usageLimitRecovery' in failure
            ? { usageLimitRecovery: failure.usageLimitRecovery } : {}),
          ...(failure && typeof failure === 'object' && 'usageLimitResetAtMs' in failure
            ? { usageLimitResetAtMs: failure.usageLimitResetAtMs } : {}),
        }));
      } finally {
        stream.done = true;
        stream.onEventsChanged();
      }
    })();

    stream.run = this.trackWork(voiceAgent, 'inFlight', run);

    return { streamId };
  }

  async readTurnStream(
    params: Readonly<{ voiceAgentId: string; streamId: string; cursor: number; maxEvents?: number; waitForEvents?: boolean; signal?: AbortSignal }>,
  ): Promise<VoiceAgentTurnStreamReadResult> {
    const voiceAgent = this.voiceAgents.get(params.voiceAgentId);
    if (!voiceAgent) throw new VoiceAgentError('VOICE_AGENT_NOT_FOUND', 'Voice agent not found');
    const stream = voiceAgent.activeTurnStream;
    if (!stream || stream.id !== params.streamId) {
      throw new VoiceAgentError('VOICE_AGENT_NOT_FOUND', 'Turn stream not found');
    }

    const cursor = Number.isFinite(params.cursor) && params.cursor >= 0 ? Math.floor(params.cursor) : 0;
    if (cursor > stream.events.length) {
      throw new VoiceAgentError('VOICE_AGENT_INVALID_CURSOR', 'Turn stream cursor is ahead of produced events');
    }
    if (params.waitForEvents && cursor === stream.events.length && !stream.done) {
      const preparedInstructionsFor = stream.preparedInstructionsFor;
      await waitForChange({
        subscribe: (wake) => { stream.eventWaiters.add(wake); return () => { stream.eventWaiters.delete(wake); }; },
        hasChanged: () => cursor < stream.events.length || stream.done || stream.preparedInstructionsFor !== preparedInstructionsFor,
        signal: params.signal,
      });
    }
    params.signal?.throwIfAborted();
    const maxEvents =
      typeof params.maxEvents === 'number' && Number.isFinite(params.maxEvents) && params.maxEvents > 0
        ? Math.min(128, Math.floor(params.maxEvents))
        : 32;
    const end = Math.min(stream.events.length, cursor + maxEvents);
    const events = stream.events.slice(cursor, end);
    const done = stream.done && end >= stream.events.length;
    const terminalEvent = stream.done
      ? [...stream.events].reverse().find((event) => (
          event.t === 'error'
          || event.t === 'cancelled'
          || event.t === 'done'
          || (
            event.t === 'voice_output'
            && (event.output.kind === 'turn_final' || event.output.kind === 'turn_cancelled')
          )
        ))
      : undefined;

    if (done) {
      voiceAgent.activeTurnStream = null;
    }

    return {
      streamId: stream.id,
      events,
      nextCursor: end,
      done,
      ...(stream.preparedInstructionsFor && !stream.cancelled ? { preparedInstructionsFor: stream.preparedInstructionsFor } : {}),
      ...(terminalEvent ? { terminalEvent } : {}),
    };
  }

  async cancelTurnStream(params: Readonly<{ voiceAgentId: string; streamId: string }>): Promise<{ ok: true }> {
    const voiceAgent = this.voiceAgents.get(params.voiceAgentId);
    if (!voiceAgent) throw new VoiceAgentError('VOICE_AGENT_NOT_FOUND', 'Voice agent not found');
    const stream = voiceAgent.activeTurnStream;
    if (!stream || stream.id !== params.streamId) {
      throw new VoiceAgentError('VOICE_AGENT_NOT_FOUND', 'Turn stream not found');
    }
    if (!voiceAgent.lifecycleInFlight) {
      this.trackWork(voiceAgent, 'lifecycleInFlight', this.cancelActiveTurnStream(voiceAgent, stream));
    }
    await voiceAgent.lifecycleInFlight;
    return { ok: true };
  }

  async commit(params: Readonly<{
    voiceAgentId: string;
    maxChars?: number;
    causalPermissionAuthority?: import('@happier-dev/protocol').SessionInputCausalPermissionAuthorityV1;
  }>): Promise<VoiceAgentCommitResult> {
    const voiceAgent = this.voiceAgents.get(params.voiceAgentId);
    if (!voiceAgent) throw new VoiceAgentError('VOICE_AGENT_NOT_FOUND', 'Voice agent not found');
    if (voiceAgent.lifecycleInFlight || voiceAgent.inFlight) throw new VoiceAgentError('VOICE_AGENT_BUSY', 'Voice agent busy');

		    const run = (async () => {
          const canReuseChatBackend = voiceAgent.commitIsolation !== true
            && voiceAgent.commitModelId === voiceAgent.chatModelId
            && isDeepStrictEqual(voiceAgent.chatTeamCredentialModel, voiceAgent.commitTeamCredentialModel)
            && isDeepStrictEqual(voiceAgent.connectedServices, readVoiceCommitConnectedServices(voiceAgent))
            && areVoiceModelSelectionsEqual(
              voiceAgent.chatModelSelection,
              voiceAgent.commitModelSelection,
            );
          if (canReuseChatBackend) {
            voiceAgent.clearChatBuffer();
            const effectiveMaxChars =
              typeof params.maxChars === 'number' && Number.isFinite(params.maxChars) && params.maxChars > 0 ? Math.floor(params.maxChars) : undefined;
            const prompt = buildVoiceAgentCommitPrompt({
              initialContext: voiceAgent.initialContext,
              history: voiceAgent.history,
              maxChars: effectiveMaxChars,
            });
            await runVoiceAgentTurn(voiceAgent.chatBackend,
              () => this.deliverPrompt(
                voiceAgent,
                voiceAgent.chatBackend,
                voiceAgent.chatSessionId,
                prompt,
                params.causalPermissionAuthority
                  ? { causalPermissionAuthority: params.causalPermissionAuthority }
                  : undefined,
              ), this.resolveResponseTimeoutMs());
            const commitText = voiceAgent.chatBuffer.trim();
            voiceAgent.clearChatBuffer();
            return { commitText };
          }

          await this.ensureCommitBackendSession(voiceAgent);

		      voiceAgent.clearCommitBuffer();
		      const effectiveMaxChars =
		        typeof params.maxChars === 'number' && Number.isFinite(params.maxChars) && params.maxChars > 0 ? Math.floor(params.maxChars) : undefined;
		      const prompt = buildVoiceAgentCommitPrompt({
		        initialContext: voiceAgent.initialContext,
		        history: voiceAgent.history,
		        maxChars: effectiveMaxChars,
		      });
		      await runVoiceAgentTurn(voiceAgent.commitBackend!,
            () => this.deliverPrompt(
              voiceAgent,
              voiceAgent.commitBackend!,
              voiceAgent.commitSessionId!,
              prompt,
              params.causalPermissionAuthority
                ? { causalPermissionAuthority: params.causalPermissionAuthority }
                : undefined,
            ), this.resolveResponseTimeoutMs());
      const commitText = voiceAgent.commitBuffer.trim();
      return { commitText };
    })();
    return await this.trackWork(voiceAgent, 'inFlight', run);
  }

  async stop(params: Readonly<{ voiceAgentId: string }>): Promise<{ ok: true }> {
    const voiceAgent = this.voiceAgents.get(params.voiceAgentId);
    if (!voiceAgent) {
      const starting = this.startingVoiceAgents.get(params.voiceAgentId);
      if (!starting) throw new VoiceAgentError('VOICE_AGENT_NOT_FOUND', 'Voice agent not found');
      starting.cancelled = true;
      starting.abortController.abort();
      this.beginRetirement(params.voiceAgentId, async () => {
        await starting.settled;
      });
      this.startingVoiceAgents.delete(params.voiceAgentId);
      this.notifyActivityChanged(params.voiceAgentId);
      // Cleanup is initiated but deliberately not awaited: the execution-run
      // lifecycle owner must be able to publish terminal cancellation even if
      // a provider disposal never settles.
      void starting.provisionalCleanup?.().catch(() => {});
      return { ok: true };
    }
    const retirement = this.beginRetirement(params.voiceAgentId, async () => {
      const lifecycle = voiceAgent.lifecycleInFlight;
      let cancellation: Promise<void> | null = null;
      try {
        if (!lifecycle && voiceAgent.activeTurnStream) {
          if (voiceAgent.activeTurnStream.done || voiceAgent.activeTurnStream.completedHistory) {
            // Stop retires the whole voice-agent instance; it is not a claim that
            // an already committed turn was cancelled. Public turn cancellation
            // rejects this state so the bridge can preserve its durable pair.
            this.closeTurnStream(voiceAgent.activeTurnStream);
            voiceAgent.activeTurnStream = null;
          } else {
            cancellation = this.cancelActiveTurnStream(voiceAgent, voiceAgent.activeTurnStream, {
              awaitCompletion: false,
              replaceBackend: false,
            });
          }
        }
        // Native release interrupts pending work; joining that work first can
        // retain both active and provisionally opening processes indefinitely.
        await Promise.all([voiceAgent.dispose(), ...(cancellation ? [cancellation] : [])]);
        if (lifecycle) await lifecycle.catch(() => {});
        if (voiceAgent.inFlight && !voiceAgent.activeTurnStream) {
          await voiceAgent.inFlight.catch(() => {});
        }
      } finally {
        await voiceAgent.dispose();
      }
    });
    // Publish retirement before removing the live occurrence. ExecutionRun
    // terminal truth may settle immediately, while same-id resume must still
    // wait for this exact Voice cleanup to finish.
    this.voiceAgents.delete(params.voiceAgentId);
    this.notifyActivityChanged(params.voiceAgentId);

    await retirement;
		    return { ok: true };
		  }

  private async cancelActiveTurnStream(
    voiceAgent: VoiceAgentInstance,
    stream: VoiceAgentTurnStreamState,
    options?: Readonly<{ awaitCompletion?: boolean; replaceBackend?: boolean }>,
  ): Promise<void> {
    if (stream.done || stream.completedHistory) {
      throw new VoiceAgentError(
        'VOICE_AGENT_TURN_COMPLETED',
        'Turn already completed and cannot be cancelled',
      );
    }

    stream.cancelled = true;
    stream.preparedInstructionsFor = undefined;
    // Prompt and Follow reads belong to this turn, not the retained native
    // Session. Cancel must release them before joining the turn's settlement.
    stream.preparationAbortController.abort();
    stream.outputSpeechBuffer = '';
    voiceAgent.clearChatBuffer();
    if (!stream.events.some((event) => event.t === 'voice_output' && event.output.kind === 'turn_cancelled')) {
      stream.events.push({
        t: 'voice_output',
        output: { v: 1, kind: 'turn_cancelled', turnId: stream.id, seq: stream.outputSeq },
      });
      stream.outputSeq += 1;
    }
    stream.done = true;
    stream.onEventsChanged();
    let cancellationSucceeded = false;
    try {
      await voiceAgent.chatBackend.cancel(voiceAgent.chatSessionId);
      cancellationSucceeded = true;
    } catch {
      // best-effort cancellation
    }

    const awaitCompletion = options?.awaitCompletion !== false;
    if (awaitCompletion) {
      try {
        await stream.run;
      } catch {
        // stream lifecycle converts errors into stream events
      }
    }

    if (options?.replaceBackend !== false) {
      const canContinue = cancellationSucceeded && awaitCompletion
        && await voiceAgent.chatBackend.canContinueAfterCancellation?.(this.resolveResponseTimeoutMs()).catch(() => false);
      if (!canContinue) await this.replaceChatBackendAfterCancellation(voiceAgent);
    } else {
      this.unsubscribeBestEffort(voiceAgent.unsubscribeChatMessages);
    }

    if (voiceAgent.activeTurnStream === stream) {
      voiceAgent.activeTurnStream = null;
    }
  }
}
