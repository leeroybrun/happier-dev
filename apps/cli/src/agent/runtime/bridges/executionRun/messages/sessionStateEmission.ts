import type { NotifyExecutionRunPublicStateUpdate } from '../publicState';
import { randomUUID } from 'node:crypto';

import type { ACPMessageData, ACPProvider } from '@/api/session/sessionMessageTypes';
import { createAcpAgentMessageForwarder } from '@/agent/acp/bridge/createAcpAgentMessageForwarder';
import type { StreamedTranscriptWriterSession } from '@/api/session/streamedTranscriptWriter';
import type { ExecutionRunSidechainStreamText } from '../sidechainStreamText';
import { readLiveToolOutputPolicy } from '@/api/session/streamedTranscriptWriter/liveToolOutputPolicy';
import type { AgentMessageHandler, SessionId } from '@/agent/core/AgentMessage';
import type { ExecutionRunParentSessionPermissionRequestEnvelope } from '@/agent/executionRuns/policy/executionRunPermissionInteractionPolicy';
import type { ExecutionRunBackendController } from '@/agent/executionRuns/controllers/types';
import { appendExecutionRunControllerHostBarrier } from '@/agent/executionRuns/controllers/failureSignal';
import { projectSideQuestionTranscriptMeta, type ExecutionRunTranscriptPublisher } from '../executionRunTranscriptPublisher';
import type { ExecutionRunState } from '../executionRunTypes';
import { readBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { normalizePermissionRequestOptionsForAcp } from '@/agent/acp/bridge/acpCommonHandlers';
import {
  buildExecutionRunParentSessionPermissionRequestEnvelope,
  resolveExecutionRunPermissionInteractionMode,
} from '@/agent/executionRuns/policy/executionRunPermissionInteractionPolicy';
import { buildRunScopedExecutionPermissionRequestId } from '@/agent/executionRuns/policy/runScopedExecutionPermissionHandler';
import type { ExecutionRunPermissionRequestStoreProvider } from '../executionRunPermissionResponseTarget';
import type { ExecutionRunPermissionCapability } from '../executionRunHostRuntime';
import { createExecutionRunCodedError } from '../errors';
import { createExecutionRunTranscriptCustodyError } from '../executionRunTranscriptPublisher';
import { projectExecutionRunInputTurn } from '../runOccurrenceWitness';
import { isAgentStructuredQuestionRequest } from '@/agent/permissions/requestKind';

/**
 * One writer signature, parameterized over its owner's option/result contract.
 *
 * The bridge's stable transcript publisher and the Session client's durable
 * committed writer disagree on options and result, but both are the same
 * `(provider, body, …)` seam. Rest parameters keep one projection owner instead
 * of a second sidechain stamper per consumer.
 */
type ExecutionRunSidechainEnqueue<TRest extends unknown[], TResult> = (
  provider: ACPProvider,
  body: ACPMessageData,
  ...rest: TRest
) => Promise<TResult>;

export async function runWithExecutionRunTranscriptCustody<T>(args: Readonly<{
  controller: ExecutionRunBackendController;
  isCurrent(): boolean;
  requiresAcceptedInput?: boolean;
  write(): Promise<T>;
}>): Promise<T> {
  if (!args.isCurrent() || args.controller.cancelled) throw createExecutionRunTranscriptCustodyError();
  const acceptance = args.controller.pendingInputAcceptance;
  if (args.requiresAcceptedInput !== false && acceptance && await acceptance !== 'accepted') {
    throw createExecutionRunTranscriptCustodyError();
  }
  if (!args.isCurrent() || args.controller.cancelled) throw createExecutionRunTranscriptCustodyError();
  return await args.write();
}

export function createExecutionRunTranscriptProjection<TRest extends unknown[], TResult>(args: Readonly<{
  controller: ExecutionRunBackendController;
  sidechainId: string;
  isCurrent: () => boolean;
  session: Readonly<{
    sessionId: string;
    enqueueAgentMessageCommitted?: ExecutionRunSidechainEnqueue<TRest, TResult>;
  }>;
}>): Readonly<{ enqueueAgentMessageCommitted?: ExecutionRunSidechainEnqueue<TRest, TResult> }> {
  const enqueue = args.session.enqueueAgentMessageCommitted?.bind(args.session);
  if (!enqueue) return Object.freeze({});
  return Object.freeze({
    enqueueAgentMessageCommitted(provider: ACPProvider, body: ACPMessageData, ...rest: TRest) {
      return runWithExecutionRunTranscriptCustody({ ...args,
        // Native SDKs reserve this content-free echo fact before transport acceptance.
        requiresAcceptedInput: !(body.type === 'output' && body.data.type === 'progress'
          && body.data.marker === 'source_fact_consumed' && body.data.reason === 'host_prompt_echo'),
        write: () => enqueue(provider, { ...body, sidechainId: args.sidechainId }, ...rest),
      });
    },
  });
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Readonly<Record<string, unknown>>;
}

function readPermissionCapability(value: unknown): ExecutionRunPermissionCapability | null {
  return value === 'responds' || value === 'inline' || value === 'static' ? value : null;
}

function readRuntimePermissionCapability(payload: unknown): ExecutionRunPermissionCapability | null {
  const capabilities = readRecord(payload);
  if (!capabilities) return null;
  const permissions = readRecord(capabilities.permissions);
  const backend = readRecord(capabilities.backend);
  const backendPermissions = readRecord(backend?.permissions);
  return readPermissionCapability(permissions?.capability)
    ?? readPermissionCapability(capabilities.permissionCapability)
    ?? readPermissionCapability(backendPermissions?.capability);
}

export function readProviderSessionId(payload: unknown): SessionId | null {
  return readNonBlankOpaqueIdentifier(readRecord(payload)?.sessionId);
}

function isExecutionRunActivityMessage(msg: Parameters<AgentMessageHandler>[0]): boolean {
  switch (msg.type) {
    case 'model-output':
    case 'tool-call':
    case 'tool-result':
    case 'status':
    case 'fs-edit':
    case 'terminal-output':
    case 'exec-approval-request':
    case 'patch-apply-begin':
    case 'patch-apply-end':
    case 'permission-request':
      return true;
    case 'event':
      return msg.name === 'thinking';
    default:
      return false;
  }
}

function mergePermissionRequestOptionsForParentPrompt(
  options: unknown,
  executionRun: ExecutionRunParentSessionPermissionRequestEnvelope,
): unknown {
  const optionRecord = readRecord(options);
  if (!optionRecord) {
    return { executionRun };
  }

  return {
    ...optionRecord,
    executionRun,
  };
}

const FAIL_CLOSED_PERMISSION_REQUEST_ERROR = 'Execution-run permission request cannot be surfaced or denied';

type FailClosedPermissionReason =
  | 'static'
  | 'inline_no_pending_request'
  | 'no_active_session'
  | 'unknown_request'
  | 'transport_error';

const ASSISTANT_MESSAGE_GAP = '\n\n';

/** One result made of several messages keeps them apart as paragraphs. */
function joinAssistantMessages(earlier: string, next: string): string {
  return earlier && next ? earlier + ASSISTANT_MESSAGE_GAP + next : earlier + next;
}

export function createExecutionRunControllerMessageHandler(args: Readonly<{
  ctrl: ExecutionRunBackendController;
  runId: string;
  sidechainId: string;
  computeSidechainStreamText: ExecutionRunSidechainStreamText;
  sendAcp: ExecutionRunTranscriptPublisher;
  /** The parent Session's live transcript, when this Run's steps are shown in it. */
  liveTranscript?: Pick<StreamedTranscriptWriterSession, 'sendAgentMessageEphemeral'> | null;
  parentProvider: ACPProvider;
  runs: Map<string, ExecutionRunState>;
  backendSupportsResume: boolean;
  writeActivityMarker: (runId: string, nowMs: number, opts?: Readonly<{ force?: boolean }>) => Promise<void>;
  getNowMs: () => number;
  getPermissionRequestStore?: ExecutionRunPermissionRequestStoreProvider | null;
  onPublicStateUpdated?: NotifyExecutionRunPublicStateUpdate;
  onModelOutput?: () => void;
}>): AgentMessageHandler {
  const sideQuestionMeta = projectSideQuestionTranscriptMeta(args.runs.get(args.runId));
  const publishTranscriptFact = (provider: ACPProvider, body: ACPMessageData, opts?: Parameters<ExecutionRunTranscriptPublisher>[2]): void => {
    const source = args.ctrl.backend.toolNormalizationSource;
    const publicationOptions = source ? { ...opts, toolNormalizationSource: source } : opts;
    args.ctrl.pendingHostBarrier = appendExecutionRunControllerHostBarrier(
      args.ctrl,
      () => args.sendAcp(provider, body, publicationOptions),
      () => args.onPublicStateUpdated?.(args.runId, { transcriptSettled: args.ctrl }),
    );
  };
  const { liveTranscript } = args;
  // Best effort and outside the host barrier: a lost update is replaced by the next one or the result.
  const publishLiveToolOutput = async (body: ACPMessageData, row: Readonly<{ localId: string; meta: Record<string, unknown> }>) => {
    if (args.ctrl.cancelled) return;
    const source = args.ctrl.backend.toolNormalizationSource;
    const now = args.getNowMs();
    await liveTranscript?.sendAgentMessageEphemeral?.(args.parentProvider, body, {
      ...row, createdAt: now, updatedAt: now, ...(source ? { toolNormalizationSource: source } : {}) });
  };
  const forwarder = createAcpAgentMessageForwarder({
    ...(liveTranscript ? { live: { policy: readLiveToolOutputPolicy(),
      send: (body, row) => void publishLiveToolOutput(body, row).catch(() => undefined) } } : {}),
    sendAcp: publishTranscriptFact,
    provider: args.parentProvider,
    sidechainId: args.sidechainId,
    makeId: () => randomUUID(),
  });
  let permissionCapability: ExecutionRunPermissionCapability = args.ctrl.backend.permissionCapability ?? 'static';
  let outputTurnEpoch = args.ctrl.turnEpoch;
  let currentMessageId: string | null = null;
  const committedMessageIds = new Set<string>();
  let hasAnonymousDraft = false;
  let completedAssistantPrefix = '';
  let currentAssistantText = '';
  let completedStreamPrefix = '';
  let messageGapUnstreamed = false;
  let streamedSourceLength: number | undefined;

  function createFailClosedPermissionRequestError(
    reason: FailClosedPermissionReason,
    capability: ExecutionRunPermissionCapability = permissionCapability,
  ): Error {
    const error = new Error(FAIL_CLOSED_PERMISSION_REQUEST_ERROR);
    Object.defineProperty(error, 'executionRunPermissionDiagnostic', {
      enumerable: true,
      value: {
        runId: args.runId,
        reason,
        capability,
      },
    });
    return error;
  }

  function terminalizeFailClosedPermissionRequest(error: Error): void {
    args.ctrl.failureSignal?.fail(error);
    if (args.ctrl.runtimeId) {
      void args.ctrl.backend.cancel(args.ctrl.runtimeId).catch(() => {});
    }
  }

  function readEffectivePermissionCapability(): ExecutionRunPermissionCapability {
    return args.ctrl.backend.permissionCapability ?? permissionCapability;
  }

  function denyPermissionRequestOrFail(providerRequestId: string | null): void {
    const declaredCapability = readEffectivePermissionCapability();
    if (declaredCapability !== 'responds') {
      const error = createFailClosedPermissionRequestError(
        declaredCapability === 'inline' ? 'inline_no_pending_request' : 'static',
        declaredCapability,
      );
      terminalizeFailClosedPermissionRequest(error);
      throw error;
    }
    const respondToPermission = declaredCapability === 'responds'
      ? args.ctrl.backend.respondToPermission
      : undefined;
    if (!providerRequestId || !respondToPermission) {
      const error = createFailClosedPermissionRequestError('no_active_session', declaredCapability);
      terminalizeFailClosedPermissionRequest(error);
      throw error;
    }

    try {
      const denyTransport = respondToPermission(providerRequestId, false).then(
        (outcome) => {
          if (outcome.delivered === true) return;
          terminalizeFailClosedPermissionRequest(createFailClosedPermissionRequestError(
            outcome.reason,
            declaredCapability,
          ));
        },
        () => {
          terminalizeFailClosedPermissionRequest(createFailClosedPermissionRequestError(
            'transport_error',
            declaredCapability,
          ));
        },
      );
      args.ctrl.pendingHostBarrier = appendExecutionRunControllerHostBarrier(args.ctrl, denyTransport,
        () => args.onPublicStateUpdated?.(args.runId));
    } catch {
      const error = createFailClosedPermissionRequestError('transport_error', declaredCapability);
      terminalizeFailClosedPermissionRequest(error);
      throw error;
    }
  }

  const publishMessage = (msg: Parameters<AgentMessageHandler>[0], inputTurn: ExecutionRunBackendController['currentInputTurn']): void => {
    if (msg.type === 'native-subagent-chunk') {
      const sidechainId = msg.launchToolCallId;
      publishTranscriptFact(args.parentProvider, msg.channel === 'assistant'
        ? { type: 'message', message: msg.text, sidechainId }
        : { type: 'thinking', text: msg.text, sidechainId });
      return;
    }

    if (msg.type === 'event' && msg.name === 'runtime.descriptor') {
      // The provider-owned descriptor stays opaque to the generic run bridge.
      forwarder.forward(msg);
      return;
    }

    if (msg.type === 'event' && msg.name === 'runtime.capabilities') {
      permissionCapability = readRuntimePermissionCapability(msg.payload) ?? 'static';
      forwarder.forward(msg);
      return;
    }

    if (msg.type === 'event' && (msg.name === 'provider_session_id' || msg.name === 'vendor_session_id')) {
      const providerSessionId = readProviderSessionId(msg.payload);
      if (providerSessionId) {
        // Provider identity is a resume handle only. The provisioned child id
        // remains the host control address for delivery and cancellation.
        const run = args.runs.get(args.runId);
        if (run?.retentionPolicy === 'resumable'
          && args.backendSupportsResume
          && args.ctrl.providerResumeIdentityObserved !== true) {
          const providerResumeIdentity = {
            kind: 'provider_session.v1' as const,
            backendTarget: readBackendTargetRefV2(run.backendTarget),
            providerSessionId,
          };
          args.runs.set(args.runId, {
            ...run,
            resumeHandle: providerResumeIdentity,
          });
          args.ctrl.providerResumeIdentityObserved = true;
          args.onPublicStateUpdated?.(args.runId);
          const workflowObservation = args.ctrl.workflowObservation;
          if (workflowObservation) {
            args.ctrl.pendingHostBarrier = appendExecutionRunControllerHostBarrier(
              args.ctrl,
              () => workflowObservation.sink.commit({
                kind: 'provider_resume_identity',
                runId: args.runId,
                localInputId: workflowObservation.localInputId,
                providerResumeIdentity,
              }),
              () => args.onPublicStateUpdated?.(args.runId),
            );
          }
        } else if (run?.status === 'running' && args.ctrl.backend.readOwnedVendorSessionId?.() === providerSessionId) {
          // The same checkpoint path also preserves vendor identity for ephemeral host-loss settlement.
          args.onPublicStateUpdated?.(args.runId);
        }
      }
      return;
    }

    const shouldWriteActivityMarker = isExecutionRunActivityMessage(msg);
    if (shouldWriteActivityMarker) {
      void args.writeActivityMarker(args.runId, args.getNowMs());
    }

    if (msg.type === 'permission-request') {
      const run = args.runs.get(args.runId) ?? null;
      if (!run) return;

      const providerMetadata = readRecord(msg.payload);
      const providerPayload = msg.payload ?? {};
      const toolName = readNonEmptyString(providerMetadata?.toolName)
        ?? readNonEmptyString(msg.reason)
        ?? 'unknown';
      const parentSessionId = run.sessionId;
      // Parent-prompt routing needs a stable host identity, not a provider
      // backend mode. `backendId` is already the canonical run-owned target.
      const runtimeKind = readNonEmptyString(run.backendId);
      const requestStore = parentSessionId === null
        ? args.ctrl.currentInputPermissionRequestStore?.store ?? null
        : args.getPermissionRequestStore?.() ?? null;
      const mode = resolveExecutionRunPermissionInteractionMode({
        requestKind: !providerMetadata?.nativeChoices && isAgentStructuredQuestionRequest({
          toolName,
          kind: readNonEmptyString(providerMetadata?.kind) ?? undefined,
          source: readNonEmptyString(providerMetadata?.source),
        }) ? 'question' : 'permission',
        intent: run.intent,
        runClass: run.runClass,
        ioMode: run.ioMode,
        retentionPolicy: run.retentionPolicy,
        permissionMode: run.permissionMode,
        parentSessionId,
        interactionTargetAvailable: requestStore !== null,
        backendCapabilities: {
          canRespondToPermission: readEffectivePermissionCapability() === 'responds',
          canSurfaceParentSessionPrompt: runtimeKind !== null,
          ...(runtimeKind ? { runtimeKind } : {}),
          backendId: run.backendId,
        },
      });

      if (mode === 'deterministic' || mode === 'fail_closed') {
        denyPermissionRequestOrFail(readNonEmptyString(msg.id));
        return;
      }

      if (mode === 'interaction_unavailable') {
        const error = createExecutionRunCodedError(
          'execution_run_interaction_unavailable',
          'Execution-run permission interaction target is unavailable',
        );
        terminalizeFailClosedPermissionRequest(error);
        throw error;
      }

      if (mode !== 'prompt_in_execution_scope' || !runtimeKind) {
        return;
      }

      const providerRequestId = readNonEmptyString(msg.id) ?? randomUUID();
      const requestId = buildRunScopedExecutionPermissionRequestId({
        runId: args.runId,
        controllerOccurrenceId: args.ctrl.controllerOccurrenceId,
        providerRequestId,
      });
      const envelope = buildExecutionRunParentSessionPermissionRequestEnvelope({
        sessionId: parentSessionId,
        runId: args.runId,
        callId: run.callId,
        sidechainId: args.sidechainId,
        backendId: run.backendId,
        runtimeKind,
        permissionMode: run.permissionMode,
        providerRequestId,
        controllerOccurrenceId: args.ctrl.controllerOccurrenceId,
        providerMetadata,
        providerPayload,
        toolName,
        reason: readNonEmptyString(msg.reason) ?? toolName,
        createdAtMs: args.getNowMs(),
      });

      if (!requestStore) {
        denyPermissionRequestOrFail(providerRequestId);
        return;
      }

      const publication = {
        requestId,
        toolName,
        toolInput: mergePermissionRequestOptionsForParentPrompt(
          normalizePermissionRequestOptionsForAcp(providerPayload),
          envelope,
        ),
        createdAt: envelope.createdAtMs,
        source: 'execution_run',
        responseTarget: envelope.responseTarget,
        sidechainId: args.sidechainId,
      };
      // Native and message-based permission producers wake the same Run source
      // only after the request owner has accepted its fact.
      args.ctrl.pendingHostBarrier = appendExecutionRunControllerHostBarrier(args.ctrl, async () => {
        if (requestStore.publishRequestAndWait) await requestStore.publishRequestAndWait(publication);
        else requestStore.publishRequest(publication);
        args.onPublicStateUpdated?.(args.runId);
      }, () => args.onPublicStateUpdated?.(args.runId));
      return;
    }

    if (
      args.ctrl.streamWriter
      && (
        msg.type === 'tool-call'
        || msg.type === 'tool-result'
        || msg.type === 'fs-edit'
        || msg.type === 'terminal-output'
      )
    ) {
      args.ctrl.streamWriter.flushAll({ reason: 'tool-call-boundary' });
      completedStreamPrefix = args.ctrl.sidechainStreamBuffer;
    }

    if (msg.type !== 'model-output') {
      forwarder.forward(msg);
      return;
    }
    if (outputTurnEpoch !== args.ctrl.turnEpoch) {
      outputTurnEpoch = args.ctrl.turnEpoch;
      currentMessageId = null;
      committedMessageIds.clear();
      hasAnonymousDraft = false;
      completedAssistantPrefix = '';
      currentAssistantText = '';
      completedStreamPrefix = '';
      messageGapUnstreamed = false;
      streamedSourceLength = undefined;
    }
    // A native commit is authoritative even when a pending draft event arrives later.
    if (msg.messageId) {
      if (typeof msg.fullText === 'string') committedMessageIds.add(msg.messageId);
      else if (committedMessageIds.has(msg.messageId)) return;
    }
    // Some native codecs learn the stable message id only at commit. That
    // commit replaces the current anonymous draft; it does not start a row.
    const startsMessage = Boolean(msg.messageId && msg.messageId !== currentMessageId && !hasAnonymousDraft)
      || (!msg.messageId && typeof msg.fullText !== 'string' && currentMessageId !== null);
    const prefix = startsMessage ? joinAssistantMessages(completedAssistantPrefix, currentAssistantText) : completedAssistantPrefix;
    const nextFullText = typeof msg.fullText === 'string'
      ? msg.fullText
      : (startsMessage ? '' : currentAssistantText) + (msg.textDelta ?? '');
    const transcriptText = typeof msg.fullText === 'string' && !msg.messageId
      ? nextFullText : joinAssistantMessages(prefix, nextFullText);
    forwarder.forward(msg);
    if (startsMessage) {
      args.ctrl.streamWriter?.flushAll({ reason: 'tool-call-boundary' });
      completedStreamPrefix = args.ctrl.sidechainStreamBuffer;
      messageGapUnstreamed = true;
      completedAssistantPrefix = prefix;
    }
    if (msg.messageId) {
      currentMessageId = msg.messageId;
      hasAnonymousDraft = false;
    } else if (typeof msg.fullText === 'string') {
      currentMessageId = null;
      completedAssistantPrefix = '';
      hasAnonymousDraft = false;
    } else {
      currentMessageId = null;
      hasAnonymousDraft = true;
    }
    currentAssistantText = nextFullText;
    // Plain-text results retain all artifacts. A structured contract applies
    // only to the final assistant message, while the transcript keeps both.
    const contract = args.ctrl.turnResultContract;
    args.ctrl.buffer = contract && contract.kind !== 'text' ? nextFullText : transcriptText;

    // Streaming: emit best-effort sidechain transcript updates.
    const streamWriter = args.ctrl.streamWriter;
    if (streamWriter) {
      const streamKey = `${args.sidechainId}:turn:${args.ctrl.turnCount}`;
      if (!args.ctrl.sidechainStreamKey || args.ctrl.sidechainStreamKey !== streamKey) {
        args.ctrl.sidechainStreamKey = streamKey;
        args.ctrl.sidechainStreamBuffer = '';
        completedStreamPrefix = '';
        messageGapUnstreamed = false;
        streamedSourceLength = undefined;
      }

      const nextStreamText = args.computeSidechainStreamText(transcriptText,
        typeof msg.fullText === 'string' ? undefined : streamedSourceLength, contract);
      streamedSourceLength = transcriptText.length;
      // The gap belongs to the whole result, not to the row the new message is written in.
      if (messageGapUnstreamed && completedStreamPrefix && nextStreamText?.startsWith(completedStreamPrefix + ASSISTANT_MESSAGE_GAP)) {
        completedStreamPrefix += ASSISTANT_MESSAGE_GAP;
        args.ctrl.sidechainStreamBuffer = completedStreamPrefix;
        messageGapUnstreamed = false;
      }
      const messageHasGrown = args.ctrl.sidechainStreamBuffer.length > completedStreamPrefix.length;
      const finishedMessageId = typeof msg.fullText === 'string' ? msg.messageId : undefined;
      if (typeof nextStreamText === 'string' && nextStreamText !== args.ctrl.sidechainStreamBuffer
        && !(finishedMessageId && messageHasGrown)) {
        const prevStreamText = args.ctrl.sidechainStreamBuffer;

        if (nextStreamText.startsWith(prevStreamText)) {
          const delta = nextStreamText.slice(prevStreamText.length);
          if (delta.length > 0) {
            streamWriter.appendAssistantDelta(delta, { sidechainId: args.sidechainId,
              ...(sideQuestionMeta || inputTurn ? { meta: {
                ...sideQuestionMeta,
                ...(inputTurn ? { runtimeTurnId: inputTurn.turnId,
                  happierExecutionRunInputTurnV1: projectExecutionRunInputTurn(inputTurn) } : {}),
              } } : {}),
            });
          }
        } else {
          streamWriter.overrideAssistantText(nextStreamText.slice(completedStreamPrefix.length), { sidechainId: args.sidechainId });
        }
        args.ctrl.sidechainStreamBuffer = nextStreamText;
      }
      if (finishedMessageId && typeof nextStreamText === 'string'
        && (messageHasGrown || nextStreamText.length > completedStreamPrefix.length)) {
        // The finished message completes the row it grew in and gives it the Agent's own id. The turn's end checks that it is stored.
        args.ctrl.sidechainStreamBuffer = nextStreamText;
        void streamWriter.finalizeSegment({ kind: 'assistant', sidechainId: args.sidechainId, sourceMessageId: finishedMessageId,
          text: nextStreamText.slice(completedStreamPrefix.length), retainForTurnEnd: true }).catch(() => undefined);
      }
    }

    args.onModelOutput?.();
  };
  return (message) => {
    if (args.ctrl.delegatedTurn) return;
    const inputTurn = args.ctrl.currentInputTurn;
    const acceptance = args.ctrl.pendingInputAcceptance;
    if (message.type === 'tool-progress') {
      // Its call is a fact that waits for acceptance; live output only follows it and is never a fact itself.
      forwarder.forward(message);
      return;
    }
    if (!acceptance) {
      publishMessage(message, inputTurn);
      return;
    }
    args.ctrl.pendingHostBarrier = appendExecutionRunControllerHostBarrier(
      args.ctrl,
      async () => {
        if (await acceptance === 'accepted') publishMessage(message, inputTurn);
      },
      () => args.onPublicStateUpdated?.(args.runId),
    );
  };
}
