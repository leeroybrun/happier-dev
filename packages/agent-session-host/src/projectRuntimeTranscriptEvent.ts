import type { ActionRequestAttributionV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { createHash } from 'node:crypto';

import type { RuntimeTranscriptProjectionResult } from './runtimeTranscriptProjectionResult.js';
import {
  assertRequiredTranscriptAdmission,
  commitRequiredRuntimeTranscriptMessage,
  commitRequiredRuntimeTranscriptUserText,
  type RuntimeTranscriptProjectionSession,
  type TranscriptMessageCommitResult,
} from './runtimeTranscriptCommit.js';
import { RuntimeTranscriptRequiredAdmissionError } from './runtimeTranscriptAdmissionError.js';
import { isForegroundTurnRuntimeTranscriptEvent, isSessionScopedRuntimeTranscriptEvent } from './runtimeTranscriptScope.js';
import { projectRuntimeCompactionEvent } from './projectRuntimeCompactionEvent.js';
import type { AgentSessionRuntimeEvent } from '@happier-dev/protocol/runtime';
import { AgentSessionRuntimeEventSchema } from '@happier-dev/protocol/runtime/agentSessionV1';
import { isAsyncSubAgentLaunchToolResult } from '@happier-dev/protocol/tools/v2/subAgentFamilies';
import { UsageMcpBindingUsageSchema, type UsageMcpBindingIdentity } from '@happier-dev/protocol/usage/coach/usageMcpBindingUsage';
import { buildSessionTranscriptMessageProvenanceV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import type { SessionTranscriptObservationProvenanceV1, ToolNormalizationSourceV3, TurnChangeSet } from '@happier-dev/protocol';

import { createAcpToolIdentity, createReplayedAcpToolIdentity } from './acpToolIdentity.js';
import { ACP_USAGE_UPDATE_SOURCE, isNativeContextOnlyUsageObservation } from './runtimeUsageObservation.js';
import { getAgentRuntimeInputCapability, resolveBundledAgentIdFromContributionIdentity, type AgentId } from '@happier-dev/agents';
import { emitCanonicalTurnDiffTool } from './diff/emitCanonicalTurnDiffTool.js';
import type { NormalizedToolTurnChangeTracker } from './diff/normalizedToolTurnChangeTracker.js';
import type { NormalizedToolChangeResult } from './diff/normalizedToolChangeTypes.js';
import { hasAcceptedEphemeralSendOutcome } from './ephemeralSendOutcome.js';
import type { ACPMessageData, ACPProvider } from './sessionMessageTypes.js';
import type { StreamedTranscriptFlushSummary, StreamedTranscriptWriter } from './streamedTranscriptWriter/index.js';
import { carryHolderReplayRange, getHolderReplayCommit, type HolderReplayCommit } from './sessionHolderReplayPosition.js';
import { getCommittedLaunchCreationTimes, getSessionCommittedTranscriptLocalIds } from './committedTranscriptLocalIdBaseline.js';
import type { CommittedTranscriptAdmission } from './transcriptPort.js';
import {
  carriesLiveToolOutput,
  createLiveToolOutputJoiner,
  DEFAULT_LIVE_TOOL_OUTPUT_POLICY,
  projectLiveToolSnapshot,
  type LiveToolOutputPolicy,
} from './liveToolOutput.js';

type RuntimeMessageStreamArgs = Readonly<{
  streamKey: string;
  sidechainId: string | null;
  messageId?: string;
  foregroundTurnId?: string;
}>;

type RuntimeMessageDeltaBridge = Readonly<{
  appendAssistantDelta: (args: RuntimeMessageStreamArgs & Readonly<{ deltaText: string; holderReplay?: HolderReplayCommit }>) => void | Promise<void>;
  appendThinkingDelta: (args: RuntimeMessageStreamArgs & Readonly<{ deltaText: string; holderReplay?: HolderReplayCommit }>) => void | Promise<void>;
  finalizeSegment: (args: RuntimeMessageStreamArgs & Readonly<{
    channel: 'assistant' | 'reasoning';
    text: string;
    sourceMessageId: string;
    unnamedStreamKey?: string;
    admission?: CommittedTranscriptAdmission;
  }>) => Promise<StreamedTranscriptFlushSummary | null>;
  flushAll: (args: Readonly<{
    reason: 'tool-call-boundary' | 'turn-end' | 'abort';
    interruptedReason?: string;
    selectStream?: (stream: Pick<RuntimeMessageStreamArgs, 'streamKey' | 'foregroundTurnId' | 'messageId' | 'sidechainId'>) => boolean;
  }>) => Promise<readonly StreamedTranscriptFlushSummary[]>;
  hasStream: (streamKey: string) => boolean;
}>;

export { RuntimeTranscriptRequiredAdmissionError };
export type { RuntimeTranscriptRequiredAdmissionFailureReason } from './runtimeTranscriptAdmissionError.js';

export { commitRequiredRuntimeTranscriptMessage, type RuntimeTranscriptProjectionSession } from './runtimeTranscriptCommit.js';

export type { RuntimeTranscriptProjectionResult } from './runtimeTranscriptProjectionResult.js';

type TerminalSourceMessageReceipt = NonNullable<Extract<RuntimeTranscriptProjectionResult, { projected: true }>['terminalSourceMessage']>;

// Foreground streaming and native file follow share the Session's ordered
// projection and its active stream writer. Retain exact live receipts beside
// the committed-ID baseline so a joining delivery admission can recheck them.
export type RuntimeTranscriptProjectionParams = Parameters<typeof projectRuntimeTranscriptEvent>[0];
export type AdmittedRuntimeTranscriptProjectionParams = Omit<RuntimeTranscriptProjectionParams, 'event'> & Readonly<{
  event: AgentSessionRuntimeEvent;
}>;
type CommittedNativeTranscript = Readonly<{
  role: 'assistant' | 'reasoning' | 'user';
  sidechainId: string | null;
  hasText: boolean;
  result: Promise<TranscriptMessageCommitResult>;
}>;
type SessionTranscriptProjection = {
  commits: Map<string, CommittedNativeTranscript>;
  tail: Promise<void>;
  stream?: Readonly<{ provider: ACPProvider; bridge: RuntimeMessageDeltaBridge }>;
  sessionScopedToolIds?: true;
  liveToolOutput: ReturnType<typeof createLiveToolOutputJoiner>;
  acpContextUsage?: Readonly<{ usedTokens?: number; windowTokens?: number }>;
  /** The main answer a person's Stop cut off. The Agent hands the same text over once more afterwards. */
  stoppedAnswer?: StreamedTranscriptFlushSummary['segments'][number]['interrupted'];
  /** Settles once everything the Agent streamed so far, and a Stop, reached the writer. */
  streamedSoFar?: () => Promise<unknown>;
  /** The host writes the main answer itself once the work is done, so the Agent's record adds none of it. */
  hostWritesAnswer?: true;
};
const transcriptProjections = new WeakMap<RuntimeTranscriptProjectionSession, SessionTranscriptProjection>();

function getSessionTranscriptProjection(session: RuntimeTranscriptProjectionSession) {
  let state = transcriptProjections.get(session);
  if (!state) {
    state = { commits: new Map(), tail: Promise.resolve(), liveToolOutput: createLiveToolOutputJoiner() };
    transcriptProjections.set(session, state);
  }
  return state;
}

/** Cloud history knows vendor tool IDs but has no authority to name a foreground host Turn. */
export function useSessionScopedRuntimeToolIds(session: RuntimeTranscriptProjectionSession): void {
  getSessionTranscriptProjection(session).sessionScopedToolIds = true;
}

function bindSessionTranscriptProjection<T extends RuntimeTranscriptProjectionParams>(params: T) {
  const state = getSessionTranscriptProjection(params.session);
  if (params.provider && params.runtimeMessageDeltaBridge) {
    state.stream = { provider: params.provider, bridge: params.runtimeMessageDeltaBridge };
  }
  return { state, params: !params.runtimeMessageDeltaBridge && state.stream && state.stream.provider === params.provider
    ? { ...params, runtimeMessageDeltaBridge: state.stream.bridge } : params };
}

function enqueueSessionTranscriptProjection(
  state: SessionTranscriptProjection,
  project: () => Promise<RuntimeTranscriptProjectionResult>,
): Promise<RuntimeTranscriptProjectionResult> {
  const result = state.tail.then(project);
  state.tail = result.then(() => undefined, () => undefined);
  return result;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function resolveCommittedTranscriptObservation(event: Readonly<{
  emittedAtMs: number;
}>, historicalSource?: true): Readonly<{
  createdAt: number;
  updatedAt: number;
  provenance: SessionTranscriptObservationProvenanceV1;
}> {
  return {
    createdAt: event.emittedAtMs,
    updatedAt: event.emittedAtMs,
    provenance: { kind: 'non_dependent', source: historicalSource ? 'history' : 'external' },
  };
}

function buildRuntimeMessageStreamArgs(
  event: Extract<AgentSessionRuntimeEvent, { kind: 'message-delta' | 'transcript-message-committed' }>,
  channel: 'assistant' | 'reasoning',
  messageId: string | null = event.messageId ?? null,
): RuntimeMessageStreamArgs {
  const foreground = isForegroundTurnRuntimeTranscriptEvent(event);
  return {
    // A native message has one transcript identity even when its authoritative
    // source observation is Session scoped. Only unnamed output needs turn scope.
    streamKey: messageId
      ? JSON.stringify([event.sessionId, event.sidechainId ?? null, channel, messageId])
      : foreground
        ? JSON.stringify([event.turnId, channel, null])
        : JSON.stringify([event.sessionId, event.sidechainId ?? null, event.turnId ?? null, channel, null]),
    sidechainId: event.sidechainId ?? null,
    ...(messageId ? { messageId } : {}),
    ...(foreground ? { foregroundTurnId: event.turnId } : {}),
  };
}

function projectCommittedAssistantReceipt(
  event: Extract<AgentSessionRuntimeEvent, { kind: 'transcript-message-committed' | 'message-delta' }>,
  result: TranscriptMessageCommitResult,
  hasText = event.text.trim().length > 0,
): Readonly<{ finalAssistantMessageSeq?: number }> {
  return isForegroundTurnRuntimeTranscriptEvent(event)
    && (event.kind === 'message-delta' ? event.channel === 'assistant' : event.role === 'assistant') && hasText
    && result.delivered && typeof result.committedSequence === 'number'
    && Number.isSafeInteger(result.committedSequence) && result.committedSequence >= 0
    ? { finalAssistantMessageSeq: result.committedSequence } : {};
}

function buildRuntimeToolLocalId(event: Readonly<{
  sessionId: string;
  turnId?: string;
  sidechainId?: string;
  toolCallId: string;
}>, kind: 'tool-call' | 'tool-result', session?: RuntimeTranscriptProjectionSession): string {
  const identity = createAcpToolIdentity({
    sessionId: event.sessionId,
    turnId: session && transcriptProjections.get(session)?.sessionScopedToolIds ? null : event.turnId ?? null,
    sidechainId: event.sidechainId ?? null,
    toolCallId: event.toolCallId,
  });
  return kind === 'tool-call' ? identity.callLocalId : identity.resultLocalId;
}

function commitRuntimeTurnCancellation(
  params: Parameters<typeof projectRuntimeTranscriptEvent>[0],
  event: Extract<AgentSessionRuntimeEvent, { kind: 'turn-cancelled' }>,
): Promise<TerminalSourceMessageReceipt> | undefined {
  if (!params.provider || !params.runtimeMessageDeltaBridge || params.questionWaitTurnId === event.turnId) return undefined;
  return commitRuntimeTurnCancellationMarker({ session: params.session, provider: params.provider, event,
    ...(params.admission === undefined ? {} : { admission: params.admission }) });
}

/** The one stopped-turn marker writer, for a Session's turn and a background Run's. */
export function commitRuntimeTurnCancellationMarker(params: Readonly<{
  session: RuntimeTranscriptProjectionSession;
  provider: ACPProvider;
  event: Pick<Extract<AgentSessionRuntimeEvent, { kind: 'turn-cancelled' }>, 'kind' | 'turnId' | 'agentTurnId' | 'cause' | 'emittedAtMs'>;
  admission?: CommittedTranscriptAdmission;
}>): Promise<TerminalSourceMessageReceipt> {
  const { event } = params;
  const markerId = event.agentTurnId ?? event.turnId;
  const localId = `${markerId}:turn_cancelled`;
  return commitRequiredRuntimeTranscriptMessage({
    session: params.session,
    provider: params.provider,
    body: { type: 'turn_cancelled', id: markerId, cause: event.cause },
    localId,
    meta: { source: 'runtime', runtimeEventKind: event.kind, runtimeTurnId: event.turnId },
    createdAt: event.emittedAtMs,
    updatedAt: event.emittedAtMs,
    provenance: { kind: 'non_dependent', source: 'external' },
    eventKind: event.kind,
    ...(params.admission === undefined ? {} : { admission: params.admission }),
  }).then(result => ({ localId,
    ...(result.committedSequence === undefined ? {} : { committedSequence: result.committedSequence }),
    ...(result.personalFollow ? { personalFollow: result.personalFollow } : {}),
    ...(result.whenCommitted ? { whenCommitted: result.whenCommitted } : {}),
  }));
}

export function buildRuntimeTurnFailureMarkerLocalId(turn: Readonly<{ turnId: string; agentTurnId?: string }>): string {
  return `${turn.agentTurnId ?? turn.turnId}:turn_failed`;
}

/** The one typed failed-turn marker writer for native output and host failures. */
export async function commitRuntimeTurnFailureMarker(params: Readonly<{
  session: RuntimeTranscriptProjectionSession;
  provider: ACPProvider;
  event: Pick<Extract<AgentSessionRuntimeEvent, { kind: 'turn-failed' }>, 'turnId' | 'agentTurnId' | 'emittedAtMs'>;
  meta?: Record<string, unknown>;
  /** The person the turn worked for; absent when nobody but the Session's own Account did. */
  actionRequestAttributionV1?: ActionRequestAttributionV1;
  provenance?: SessionTranscriptObservationProvenanceV1;
  admission?: CommittedTranscriptAdmission;
}>) {
  const markerId = params.event.agentTurnId ?? params.event.turnId;
  const localId = buildRuntimeTurnFailureMarkerLocalId(params.event);
  const result = await commitRequiredRuntimeTranscriptMessage({
    session: params.session, provider: params.provider,
    body: { type: 'turn_failed', id: markerId }, localId,
    meta: { ...params.meta, source: 'runtime', runtimeEventKind: 'turn-failed', runtimeTurnId: params.event.turnId,
      ...(params.actionRequestAttributionV1 ? { actionRequestAttributionV1: params.actionRequestAttributionV1 } : {}) },
    createdAt: params.event.emittedAtMs, updatedAt: params.event.emittedAtMs,
    provenance: params.provenance ?? { kind: 'non_dependent', source: 'external' },
    eventKind: 'turn-failed',
    ...(params.admission === undefined ? {} : { admission: params.admission }),
  });
  const committed = result.committedSequence === undefined ? await result.whenCommitted : null;
  const committedSequence = committed?.committedSequence ?? result.committedSequence;
  const personalFollow = committed?.personalFollow ?? result.personalFollow;
  return { localId,
    ...(committedSequence === undefined ? {} : { committedSequence }),
    ...(personalFollow ? { personalFollow } : {}),
    ...(result.whenCommitted ? { whenCommitted: result.whenCommitted } : {}),
  };
}

/** What a call's row says when its turn ended without a result. The external effect stays open. */
export function buildUnansweredToolResultOutput(status: 'cancelled' | 'failed') {
  return { status, error: 'The turn ended before a tool result was received. The operation may have taken effect.' };
}

/** Calls retain correction custody until their native result arrives: a revised row keeps its first creation time. */
export function createRuntimeTranscriptProjector(): (
  params: AdmittedRuntimeTranscriptProjectionParams & Readonly<{ priorProjection?: Promise<void> }>,
) => Promise<RuntimeTranscriptProjectionResult> {
  const pendingCalls = new Map<string, {
    sessionId: string;
    /** Only a foreground call is settled with its turn. */
    turnId?: string;
    toolCallId: string;
    createdAtMs: number;
    awaitsProcessExit: boolean;
    /** Set while the result row holds only a placeholder: a missing result or a background launch. */
    provisionalResultCreatedAtMs?: number;
  }>();
  return (input) => {
    const bound = bindSessionTranscriptProjection(input);
    const { state } = bound;
    const params = bound.params;
    const event = params.event;
    if (event.sessionId !== params.session.sessionId) {
      return enqueueSessionTranscriptProjection(state, () => projectRuntimeTranscriptEventNow(params));
    }
    // Native cancellation is already authoritative. Publish its marker before
    // joining earlier transcript writes, while retaining their ordered drain.
    const cancellationMarker = event.kind === 'turn-cancelled'
      ? commitRuntimeTurnCancellation(params, event) : undefined;
    void cancellationMarker?.catch(() => undefined);
    return enqueueSessionTranscriptProjection(state, async () => {
      await params.priorProjection;
      if (event.kind === 'turn-cancelled' || event.kind === 'turn-failed' || event.kind === 'turn-complete') {
        for (const call of pendingCalls.values()) {
          if (call.sessionId !== event.sessionId || call.turnId !== event.turnId || call.provisionalResultCreatedAtMs !== undefined) continue;
          if (event.kind === 'turn-complete' && call.awaitsProcessExit) continue;
          // A terminal turn settles the transcript wait, not the external effect.
          // Later native results keep the same projection identity; the existing
          // transcript transport owns revision arbitration.
          const settlement = await projectRuntimeTranscriptEventNow({ ...params, toolRowCreatedAtMs: event.emittedAtMs, event: {
            kind: 'tool-result', sessionId: call.sessionId, turnId: call.turnId,
            toolCallId: call.toolCallId, sequence: event.sequence, emittedAtMs: event.emittedAtMs,
            isError: true,
            output: buildUnansweredToolResultOutput(event.kind === 'turn-cancelled' ? 'cancelled' : 'failed'),
          } });
          if (settlement.projected) call.provisionalResultCreatedAtMs = event.emittedAtMs;
        }
      }
      const pendingCall = event.kind === 'tool-call' || event.kind === 'tool-result'
        ? pendingCalls.get(buildRuntimeToolLocalId(event, 'tool-call'))
        : undefined;
      let toolRowCreatedAtMs = event.kind === 'tool-call' ? pendingCall?.createdAtMs : pendingCall?.provisionalResultCreatedAtMs;
      if (event.kind === 'tool-result' && !pendingCall && event.turnId === undefined) {
        // An earlier process of this Session launched the call; its stored row says whether an answer is still owed.
        const committedLocalIds = getSessionCommittedTranscriptLocalIds(params.session);
        const resultLocalId = buildRuntimeToolLocalId(event, 'tool-result');
        toolRowCreatedAtMs = getCommittedLaunchCreationTimes(committedLocalIds).get(resultLocalId);
        if (toolRowCreatedAtMs === undefined && committedLocalIds.has(resultLocalId)) return { projected: true, kind: event.kind };
      }
      const result = await projectRuntimeTranscriptEventNow({ ...params,
        ...(toolRowCreatedAtMs === undefined ? {} : { toolRowCreatedAtMs }),
      }, cancellationMarker);
      if (result.projected && event.kind === 'tool-call' && !pendingCall) {
        pendingCalls.set(buildRuntimeToolLocalId(event, 'tool-call'), {
          sessionId: event.sessionId, toolCallId: event.toolCallId, createdAtMs: event.emittedAtMs,
          // A native Codex shell with a process ID can keep running after the answer.
          awaitsProcessExit: event.toolName === 'Bash' && isRecord(event.input)
            && typeof event.input.processId === 'string' && event.input.processId.length > 0
            && params.toolNormalizationSource?.protocol === 'native'
            && resolveBundledAgentIdFromContributionIdentity(params.toolNormalizationSource.agent) === 'codex',
          ...(isForegroundTurnRuntimeTranscriptEvent(event) ? { turnId: event.turnId } : {}),
        });
      } else if (result.projected && event.kind === 'tool-result') {
        if (pendingCall && isAsyncSubAgentLaunchToolResult(event.output)) pendingCall.provisionalResultCreatedAtMs ??= event.emittedAtMs;
        else {
          pendingCalls.delete(buildRuntimeToolLocalId(event, 'tool-call'));
          if (!pendingCall && event.turnId === undefined && !isAsyncSubAgentLaunchToolResult(event.output)) {
            const committedLocalIds = getSessionCommittedTranscriptLocalIds(params.session);
            const resultLocalId = buildRuntimeToolLocalId(event, 'tool-result');
            committedLocalIds.add(resultLocalId);
            getCommittedLaunchCreationTimes(committedLocalIds).delete(resultLocalId);
          }
        }
      }
      return result;
    });
  };
}

function buildRuntimeFileEditLocalId(event: Readonly<{
  sessionId: string;
  turnId?: string;
  sidechainId?: string;
  editId: string;
}>): string {
  return createAcpToolIdentity({
    sessionId: event.sessionId,
    turnId: event.turnId ?? null,
    sidechainId: event.sidechainId ?? null,
    toolCallId: `file-edit:${event.editId}`,
  }).callLocalId;
}

function buildRuntimeToolMeta(event: Readonly<{
  turnId?: string;
}>, kind: 'tool-call' | 'tool-result'): Record<string, unknown> {
  return {
    source: 'runtime',
    runtimeEventKind: kind,
    ...(event.turnId ? { runtimeTurnId: event.turnId } : {}),
  };
}

function readNormalizedToolChangeResult(value: unknown): NormalizedToolChangeResult | undefined {
  if (!isRecord(value) || !isRecord(value.fileMutation)) return undefined;
  const mutation = value.fileMutation;
  return {
    fileMutation: {
      ...(mutation.kind === 'create' || mutation.kind === 'update' || mutation.kind === 'delete' || mutation.kind === 'unknown'
        ? { kind: mutation.kind }
        : {}),
      ...(typeof mutation.filePath === 'string' ? { filePath: mutation.filePath } : {}),
      ...(typeof mutation.oldText === 'string' || mutation.oldText === null ? { oldText: mutation.oldText } : {}),
      ...(typeof mutation.newText === 'string' || mutation.newText === null ? { newText: mutation.newText } : {}),
    },
  };
}

export type RuntimeTurnChangeSetPublication = Readonly<{
  turnChangeSet: TurnChangeSet;
  eventKind: string;
  /** Host-private evidence: opaque tools count even when they report no file paths. */
  hasToolActivity?: boolean;
  onTurnChangeFacts?: (facts: Readonly<{ turnId: string; changedFiles: boolean | null }>) => void;
  admission?: CommittedTranscriptAdmission;
}>;

export async function publishRuntimeTurnChangeSet(params: RuntimeTurnChangeSetPublication & Readonly<{
  session: RuntimeTranscriptProjectionSession;
  provider: ACPProvider;
  source: ToolNormalizationSourceV3;
  publishTurnChangeSet?: (publication: RuntimeTurnChangeSetPublication) => Promise<void>;
  readTurnDiffBudget?: Parameters<typeof emitCanonicalTurnDiffTool>[0]['readTurnDiffBudget'];
}>): Promise<void> {
  if (params.publishTurnChangeSet) {
    await params.publishTurnChangeSet({
      turnChangeSet: params.turnChangeSet,
      eventKind: params.eventKind,
      ...(params.hasToolActivity === undefined ? {} : { hasToolActivity: params.hasToolActivity }),
      ...(params.onTurnChangeFacts === undefined ? {} : { onTurnChangeFacts: params.onTurnChangeFacts }),
      ...(params.admission === undefined ? {} : { admission: params.admission }),
    });
    return;
  }
  // The checkpoint owner forwards its final merged evidence here. An opaque
  // tool with unavailable SCM is unknown, never evidence of a clean turn.
  params.onTurnChangeFacts?.({
    turnId: params.turnChangeSet.turnId,
    changedFiles: params.turnChangeSet.files.length > 0 ? true
      : params.turnChangeSet.repositoryCheckpoint?.contentConfidence === 'exact' || params.hasToolActivity === false
        ? false : null,
  });
  const messages: Array<Readonly<{ body: ACPMessageData; localId: string }>> = [];
  emitCanonicalTurnDiffTool({
    turnChangeSet: params.turnChangeSet,
    source: params.source,
    rawToolName: 'NormalizedRuntimeToolDiff',
    readTurnDiffBudget: params.readTurnDiffBudget,
    sendToolCall: ({ toolName, input, callId }) => {
      const resolvedCallId = callId ?? `normalized-tool-diff-${params.turnChangeSet.turnId}`;
      messages.push({
        body: { type: 'tool-call', id: resolvedCallId, callId: resolvedCallId, name: toolName, input },
        localId: `${resolvedCallId}:tool-call`,
      });
      return resolvedCallId;
    },
    sendToolResult: ({ callId, output }) => {
      messages.push({
        body: { type: 'tool-result', id: callId, callId, output },
        localId: `${callId}:tool-result`,
      });
    },
  });
  for (const message of messages) {
    await commitRequiredRuntimeTranscriptMessage({
      session: params.session,
      provider: params.provider,
      body: message.body,
      localId: message.localId,
      provenance: { kind: 'non_dependent', source: 'external' },
      eventKind: params.eventKind,
      toolNormalizationSource: params.source,
      ...(params.admission === undefined ? {} : { admission: params.admission }),
    });
  }
}

function assertStreamedTranscriptFlushDurability(
  summaries: readonly StreamedTranscriptFlushSummary[],
  eventKind: 'tool-call' | 'tool-result' | 'turn-complete' | 'turn-failed' | 'turn-cancelled' | 'transcript-message-committed',
): void {
  const failedRequiredSegment = summaries
    .flatMap((summary) => summary.segments)
    .find((segment) => segment.sawText && !segment.didDurablyFlush);
  if (!failedRequiredSegment) return;
  throw new RuntimeTranscriptRequiredAdmissionError(
    'streamed_final_not_durable',
    eventKind,
  );
}

/**
 * Unnamed output carries no message identity, so its rows end only where the projection closes
 * them. Named messages keep their own identity across these boundaries.
 */
async function closeUnnamedForegroundStreams(bridge: RuntimeMessageDeltaBridge, turnId: string): Promise<Readonly<{ finalAssistantMessageSeq?: number }>> {
  const summaries = await bridge.flushAll({
    reason: 'tool-call-boundary',
    selectStream: (stream) => stream.foregroundTurnId === turnId && stream.messageId === undefined,
  });
  return readFlushedAssistantReceipt(summaries);
}

async function flushRequiredRuntimeTranscriptSegments(params: Readonly<{
  bridge: RuntimeMessageDeltaBridge;
  reason: 'tool-call-boundary' | 'turn-end' | 'abort';
  eventKind: 'tool-call' | 'turn-complete' | 'turn-failed' | 'turn-cancelled';
  interruptedReason?: string;
  turnId: string;
  /** The Session whose main answer a person's Stop cuts off here. */
  stoppedSession?: RuntimeTranscriptProjectionSession;
}>): Promise<Readonly<{ finalAssistantMessageSeq?: number }>> {
  let summaries: readonly StreamedTranscriptFlushSummary[];
  try {
    summaries = await params.bridge.flushAll({
      reason: params.reason,
      selectStream: (stream) => stream.foregroundTurnId === params.turnId,
      ...(params.interruptedReason ? { interruptedReason: params.interruptedReason } : {}),
    });
  } catch (error) {
    if (error instanceof RuntimeTranscriptRequiredAdmissionError) throw error;
    throw new RuntimeTranscriptRequiredAdmissionError(
      'streamed_finalization_failed',
      params.eventKind,
      { cause: error },
    );
  }
  assertStreamedTranscriptFlushDurability(summaries, params.eventKind);
  if (params.stoppedSession) keepStoppedAnswer(params.stoppedSession, summaries, null);
  return readFlushedAssistantReceipt(summaries);
}

function keepStoppedAnswer(session: RuntimeTranscriptProjectionSession, summaries: readonly StreamedTranscriptFlushSummary[],
  sidechainId: string | null): void {
  getSessionTranscriptProjection(session).stoppedAnswer = summaries.flatMap((summary) => summary.segments)
    .filter((segment) => segment.kind === 'assistant' && segment.sidechainId === sidechainId).at(-1)?.interrupted;
}

function readFinishedMessageReceipt(summary: StreamedTranscriptFlushSummary, eventKind: 'transcript-message-committed',
  sidechainId: string | null): TranscriptMessageCommitResult {
  assertStreamedTranscriptFlushDurability([summary], eventKind);
  const sequence = summary.segments.find(segment => segment.kind === 'assistant' && segment.sidechainId === sidechainId)?.committedSequence;
  return { persisted: true, delivered: summary.segments.every(segment => !segment.sawText || segment.didDeliver === true),
    ...(sequence === undefined ? {} : { committedSequence: sequence }) };
}

/** A one-off Run whose caller only waits for the reply stores its answer as one row at the end. */
export function writeTranscriptAnswerByHost(session: RuntimeTranscriptProjectionSession): void {
  getSessionTranscriptProjection(session).hostWritesAnswer = true;
}

/**
 * A Run's answer grows through the Run's own writer, while the Agent's record of the conversation is projected onto
 * the Run's transcript target. Both name a message by the same native id: what this writer finished, or a Stop cut
 * off, is known to the target's projection, so the record adds no second row.
 */
export function joinStreamedAnswersToTranscript({ writer, session, sidechainId, streamedSoFar }: Readonly<{
  writer: StreamedTranscriptWriter; session: RuntimeTranscriptProjectionSession; sidechainId: string;
  streamedSoFar: () => Promise<unknown>;
}>): StreamedTranscriptWriter {
  getSessionTranscriptProjection(session).streamedSoFar = streamedSoFar;
  return {
    ...writer,
    finalizeSegment: (opts) => {
      const finished = writer.finalizeSegment(opts);
      const { commits } = getSessionTranscriptProjection(session);
      if (opts.kind !== 'assistant' || opts.sidechainId !== sidechainId || commits.has(opts.sourceMessageId)) return finished;
      const result = finished.then((summary) => {
        if (!summary) throw new RuntimeTranscriptRequiredAdmissionError('durable_custody_rejected', 'transcript-message-committed');
        const receipt = readFinishedMessageReceipt(summary, 'transcript-message-committed', sidechainId);
        getSessionCommittedTranscriptLocalIds(session).add(opts.sourceMessageId);
        return receipt;
      });
      // The target puts the sidechain on what it writes; events for it carry none.
      commits.set(opts.sourceMessageId, { role: 'assistant', sidechainId: null, hasText: opts.text.trim().length > 0, result });
      result.catch(() => commits.delete(opts.sourceMessageId));
      return finished;
    },
    flushAll: async (opts) => {
      const summary = await writer.flushAll(opts);
      if (opts.reason === 'abort' && summary.assistant.sawText) keepStoppedAnswer(session, [summary], sidechainId);
      return summary;
    },
  };
}

function readFlushedAssistantReceipt(
  summaries: readonly StreamedTranscriptFlushSummary[],
): Readonly<{ finalAssistantMessageSeq?: number }> {
  let finalAssistantMessageSeq: number | undefined;
  for (const summary of summaries) for (const segment of summary.segments) {
    if (segment.kind === 'assistant' && segment.sidechainId === null && segment.didDeliver
      && typeof segment.committedSequence === 'number' && Number.isSafeInteger(segment.committedSequence)
      && segment.committedSequence >= 0) {
      finalAssistantMessageSeq = Math.max(finalAssistantMessageSeq ?? 0, segment.committedSequence);
    }
  }
  return finalAssistantMessageSeq === undefined ? {} : { finalAssistantMessageSeq };
}

export function projectRuntimeTranscriptEvent(params: Readonly<{
  session: RuntimeTranscriptProjectionSession;
  provider?: ACPProvider;
  runtimeMessageDeltaBridge?: RuntimeMessageDeltaBridge;
  admission?: CommittedTranscriptAdmission;
  /** Native replay identity, carried by the host follow adapter without filtering source evidence. */
  sourceReplayLocalId?: string;
  historicalSource?: true;
  replayCloudTranscript?: true;
  normalizedToolTurnChangeTracker?: NormalizedToolTurnChangeTracker;
  /** Foreground checkpoint finalization joins native evidence before publishing the single card. */
  publishTurnChangeSet?: (publication: RuntimeTurnChangeSetPublication) => Promise<void>;
  readTurnDiffBudget?: Parameters<typeof emitCanonicalTurnDiffTool>[0]['readTurnDiffBudget'];
  onTurnChangeFacts?: RuntimeTurnChangeSetPublication['onTurnChangeFacts'];
  /** The person the event's turn works for, for the row that closes a failed turn. */
  actionRequestAttributionV1?: ActionRequestAttributionV1;
  toolNormalizationSource?: ToolNormalizationSourceV3;
  /** Host-owned yield witness captured before asynchronous transcript projection. */
  questionWaitTurnId?: string | null;
  /** The first snapshot's source timestamp of this tool row, retained for a later native correction. */
  toolRowCreatedAtMs?: number;
  event: unknown;
  mcpServerIdentities?: Readonly<Record<string, Readonly<{ usage?: UsageMcpBindingIdentity }>>>;
  /** How often running tools show new output, and the masking of what they show. */
  liveToolOutput?: LiveToolOutputPolicy;
  recordSkillUsage?: (skills: Extract<AgentSessionRuntimeEvent, { kind: 'skill-usage' }>['skills']) => Promise<boolean>;
}>): Promise<RuntimeTranscriptProjectionResult> {
  const bound = bindSessionTranscriptProjection(params);
  const parsed = AgentSessionRuntimeEventSchema.safeParse(params.event);
  if (!parsed.success) {
    return enqueueSessionTranscriptProjection(bound.state, async () => ({ projected: false, reason: 'unsupported_event' }));
  }
  const admitted = { ...bound.params, event: carryHolderReplayRange(params.event as object, parsed.data) };
  const cancellationMarker = parsed.data.sessionId === params.session.sessionId
    && parsed.data.kind === 'turn-cancelled'
    ? commitRuntimeTurnCancellation(bound.params, parsed.data) : undefined;
  void cancellationMarker?.catch(() => undefined);
  return enqueueSessionTranscriptProjection(bound.state,
    () => projectRuntimeTranscriptEventNow(admitted, cancellationMarker));
}

async function projectRuntimeTranscriptEventNow(
  params: AdmittedRuntimeTranscriptProjectionParams,
  cancellationMarker?: Promise<TerminalSourceMessageReceipt>,
): Promise<RuntimeTranscriptProjectionResult> {
  const event = params.event;
  if (event.sessionId !== params.session.sessionId) {
    return { projected: false, reason: 'session_mismatch' };
  }
  const replayLocalId = params.sourceReplayLocalId;
  if ((!replayLocalId && !params.historicalSource && !params.replayCloudTranscript)
    || event.kind !== 'tool-call' && event.kind !== 'tool-result') {
    const result = await projectRuntimeTranscriptEventContent(params, cancellationMarker);
    if (result.projected && (event.kind === 'tool-call' || event.kind === 'tool-result')) {
      // The source log will replay this row without its host turn.
      const replayed = createReplayedAcpToolIdentity({ ...event, sidechainId: event.sidechainId ?? null });
      getSessionCommittedTranscriptLocalIds(params.session)
        .add(event.kind === 'tool-call' ? replayed.callLocalId : replayed.resultLocalId);
    }
    return result;
  }
  const committedLocalIds = getSessionCommittedTranscriptLocalIds(params.session);
  assertRequiredTranscriptAdmission(params.admission, event.kind);
  // Text/user facts use their native message ID and the receipt owner below.
  // Tools also accept the native identity retained by historical import.
  const localId = buildRuntimeToolLocalId(event, event.kind, params.session);
  if ((replayLocalId && committedLocalIds.has(replayLocalId)) || committedLocalIds.has(localId)) {
    return { projected: true, kind: event.kind };
  }
  const result = await projectRuntimeTranscriptEventContent(params, cancellationMarker);
  if (result.projected) committedLocalIds.add(replayLocalId ?? localId);
  return result;
}

type SteerReplyBoundaryState = {
  turnId: string;
  replyStreamingSinceUsageReport: boolean;
  /** Reply text has streamed in this turn; before that, the reply in progress has not started yet. */
  replyStarted: boolean;
  cutPending: boolean;
};
const steerReplyBoundaries = new WeakMap<object, SteerReplyBoundaryState>();

/** This Agent's final message closes the row of the reply in progress, so a steer must not cut that row. */
function endsRepliesWithFinalMessage(provider: ACPProvider | undefined): boolean {
  return provider !== undefined
    && getAgentRuntimeInputCapability(provider as AgentId)?.inFlightSteerReplyBoundary === 'final_message';
}

/**
 * An Agent whose steer reply starts after its usage report (`inFlightSteerReplyBoundary: usage_report`)
 * acknowledges the steered prompt at once but keeps streaming the reply in progress: that reply's
 * tail stays in its row, and the steer's reply starts a new row after the reply's usage report.
 */
function readSteerReplyBoundary(provider: ACPProvider | undefined, session: object, turnId: string): SteerReplyBoundaryState | null {
  if (!provider || getAgentRuntimeInputCapability(provider as AgentId)?.inFlightSteerReplyBoundary !== 'usage_report') return null;
  let state = steerReplyBoundaries.get(session);
  if (!state || state.turnId !== turnId) {
    state = { turnId, replyStreamingSinceUsageReport: false, replyStarted: false, cutPending: false };
    steerReplyBoundaries.set(session, state);
  }
  return state;
}

/** The Home reads local ids in the clear, and an accounting observation is named after the Agent's own ids. */
function contextReadingLocalId(observationId: string, context: Readonly<{ usedTokens?: number; windowTokens?: number | null }>): string {
  const digest = createHash('sha256').update(JSON.stringify([observationId, context.usedTokens, context.windowTokens])).digest('hex');
  return `context-usage:${digest}`;
}

async function projectRuntimeTranscriptEventContent(
  params: AdmittedRuntimeTranscriptProjectionParams,
  cancellationMarker?: Promise<TerminalSourceMessageReceipt>,
): Promise<RuntimeTranscriptProjectionResult> {
  const event = params.event;
  const holderReplay = getHolderReplayCommit(event);
  if (event.kind === 'context-compaction') return projectRuntimeCompactionEvent({ ...params, event });
  let closedReply: Readonly<{ finalAssistantMessageSeq?: number }> | undefined;
  if (event.kind === 'usage-observed' && event.source === ACP_USAGE_UPDATE_SOURCE && event.turnId) {
    const boundary = readSteerReplyBoundary(params.provider, params.session, event.turnId);
    if (boundary) {
      const reportEndsReply = boundary.replyStreamingSinceUsageReport;
      boundary.replyStreamingSinceUsageReport = false;
      // A report with no reply text since the last one (turn start, between tool rounds) ends no
      // reply, so a pending steer cut waits for the report that does.
      if (boundary.cutPending && reportEndsReply && params.runtimeMessageDeltaBridge) {
        boundary.cutPending = false;
        closedReply = await closeUnnamedForegroundStreams(params.runtimeMessageDeltaBridge, event.turnId);
      }
    }
  }
  if (event.kind === 'usage-observed') {
    const context = event.context?.source === 'provider_live' ? event.context : undefined;
    const projection = event.source === ACP_USAGE_UPDATE_SOURCE && !context
      ? getSessionTranscriptProjection(params.session) : undefined;
    const previous = projection?.acpContextUsage;
    const reportedUsed = projection ? event.context?.usedTokens : undefined;
    const reportedWindow = projection ? event.context?.windowTokens ?? event.contextWindowTokens : undefined;
    const changed = (reportedUsed !== undefined && reportedUsed !== previous?.usedTokens)
      || (reportedWindow !== undefined && reportedWindow !== previous?.windowTokens);
    const acpContext = changed ? { usedTokens: reportedUsed, windowTokens: reportedWindow } : undefined;
    const turnId = event.scope === 'turn_delta' && event.turnId && (event.tokens || event.cost)
      && params.session.isWorkflowTurn?.(event.turnId) ? event.turnId : undefined;
    if (context || acpContext || turnId) {
      if (!params.provider || !params.session.enqueueAgentMessageCommitted) {
        return { projected: false, reason: 'unsupported_event' };
      }
      // Paid tokens stay out of the body: it feeds the context gauge, and the usage publisher accounts for them.
      const key = turnId && createHash('sha256').update(JSON.stringify([turnId, event.observationId])).digest('hex');
      const result = await params.session.enqueueAgentMessageCommitted(params.provider, {
        type: 'token_count',
        ...(context ? { contextSnapshot: context } : {}),
        ...(acpContext?.usedTokens !== undefined ? { context_used_tokens: acpContext.usedTokens } : {}),
        ...(acpContext?.windowTokens !== undefined ? { context_window_tokens: acpContext.windowTokens } : {}),
      }, {
        localId: key ? `turn-usage:${key}:${event.sequence}`
          : context && !isNativeContextOnlyUsageObservation(event) ? contextReadingLocalId(event.observationId, context)
          : acpContext ? contextReadingLocalId(event.observationId, acpContext)
          : event.observationId,
        createdAt: context?.observedAtMs ?? event.emittedAtMs,
        provenance: { kind: 'non_dependent', source: 'external' },
        ...(key ? { meta: {
          runtimeTurnId: turnId,
          nativeTurnUsageV1: {
            key, source: event.source,
            tokens: event.tokens && { input: event.tokens.input, output: event.tokens.output },
            cost: event.cost && { reportedUsd: event.cost.reportedUsd, currency: event.cost.currency, costSource: event.cost.costSource },
          },
        } } : {}),
      });
      if (!result.persisted) throw new Error('Usage could not be published');
      if (projection && acpContext) {
        projection.acpContextUsage = {
          usedTokens: acpContext.usedTokens ?? previous?.usedTokens,
          windowTokens: acpContext.windowTokens ?? previous?.windowTokens,
        };
      }
      return { projected: true, kind: event.kind, ...closedReply };
    }
    if (closedReply?.finalAssistantMessageSeq !== undefined) return { projected: true, kind: event.kind, ...closedReply };
  }
  if (event.kind === 'skill-usage') {
    if (!await params.recordSkillUsage?.(event.skills)) return { projected: false, reason: 'unsupported_event' };
    return { projected: true, kind: event.kind };
  }
  if (event.kind === 'mcp-tool-usage') {
    if (!params.provider) return { projected: false, reason: 'unsupported_event' };
    const bindings = event.servers.flatMap(server => {
      const identity = params.mcpServerIdentities?.[server.serverName]?.usage;
      return identity ? [{ ...identity, toolCallCount: server.toolCallCount, schemaBytes: server.schemaBytes }] : [];
    });
    if (!bindings.length) return { projected: false, reason: 'unsupported_event' };
    const evidenceId = JSON.stringify([event.sessionId, event.turnId, event.sequence]);
    const usage = UsageMcpBindingUsageSchema.safeParse({ v: 2, evidenceId, sessionId: event.sessionId,
      turnId: event.turnId, observedAtMs: event.window.endMs, window: event.window,
      ...(event.queuedTurnCount === undefined ? {} : { queuedTurnCount: event.queuedTurnCount }),
      coverage: bindings.length === event.servers.length ? event.coverage : 'partial', bindings });
    if (!usage.success) return { projected: false, reason: 'unsupported_event' };
    await commitRequiredRuntimeTranscriptMessage({ session: params.session, provider: params.provider,
      body: { type: 'event', id: evidenceId, data: { type: 'mcp-binding-usage', usage: usage.data } }, localId: evidenceId,
      createdAt: event.window.endMs, provenance: { kind: 'non_dependent', source: 'external' },
      eventKind: event.kind, ...(params.admission ? { admission: params.admission } : {}) });
    return { projected: true, kind: event.kind };
  }
  const sessionScopedTranscript = isSessionScopedRuntimeTranscriptEvent(event);
  if (event.kind === 'turn-start') {
    params.normalizedToolTurnChangeTracker?.beginTurn({
      turnId: event.turnId,
      agentTurnId: event.agentTurnId ?? null,
      sequence: event.sequence,
    });
  } else if (!sessionScopedTranscript && 'agentTurnId' in event && event.agentTurnId) {
    params.normalizedToolTurnChangeTracker?.observeAgentTurnId(event.agentTurnId);
  }
  if (event.kind === 'input-accepted' && event.delivery.kind === 'steer' && params.runtimeMessageDeltaBridge) {
    // The reply to a steered input is a new reply, not a continuation of the row streamed before it.
    const boundary = readSteerReplyBoundary(params.provider, params.session, event.delivery.turnId);
    // A reply that has not started yet also comes before the steer's reply.
    if (boundary && (boundary.replyStreamingSinceUsageReport || !boundary.replyStarted)) boundary.cutPending = true;
    else if (!endsRepliesWithFinalMessage(params.provider)) {
      const receipt = await closeUnnamedForegroundStreams(params.runtimeMessageDeltaBridge, event.delivery.turnId);
      if (receipt.finalAssistantMessageSeq !== undefined) return { projected: true, kind: event.kind, ...receipt };
    }
    return { projected: false, reason: 'unsupported_event' };
  }
  if (event.kind === 'message-delta') {
    const committed = event.messageId && transcriptProjections.get(params.session)?.commits.get(event.messageId);
    if (committed && committed.sidechainId === (event.sidechainId ?? null)
      && committed.role === (event.channel === 'assistant' ? 'assistant' : 'reasoning')) {
      // File follow can observe the authoritative final before a delayed native
      // delta. Reuse its exact receipt rather than resurrecting a partial writer.
      return { projected: true, kind: event.kind,
        ...projectCommittedAssistantReceipt(event, await committed.result, committed.hasText) };
    }
    const deltaText = event.text;
    if (!params.runtimeMessageDeltaBridge) {
      return { projected: false, reason: 'unsupported_event' };
    }
    if (event.channel === 'assistant' && !event.messageId && !event.sidechainId && event.turnId && deltaText) {
      const boundary = readSteerReplyBoundary(params.provider, params.session, event.turnId);
      if (boundary) {
        boundary.replyStreamingSinceUsageReport = true;
        boundary.replyStarted = true;
      }
    }
    if (event.channel === 'reasoning' && !event.messageId && isForegroundTurnRuntimeTranscriptEvent(event)
      && params.runtimeMessageDeltaBridge.hasStream(buildRuntimeMessageStreamArgs(event, 'assistant').streamKey)) {
      // Reasoning streamed after visible reply text starts a new model step, so it and the reply
      // that follows are new rows rather than continuations of the rows streamed before them.
      closedReply = await closeUnnamedForegroundStreams(params.runtimeMessageDeltaBridge, event.turnId);
    }
    const appendDelta = event.channel === 'reasoning'
      ? params.runtimeMessageDeltaBridge.appendThinkingDelta
      : params.runtimeMessageDeltaBridge.appendAssistantDelta;
    let reusedSequence: number | undefined;
    await appendDelta({
      ...buildRuntimeMessageStreamArgs(event, event.channel),
      deltaText,
      ...(holderReplay ? { holderReplay: {
        ...holderReplay,
        onCommitted(sequence) {
          reusedSequence = sequence;
          holderReplay.onCommitted(sequence);
        },
      } } : {}),
    });
    return { projected: true, kind: event.kind, ...closedReply,
      ...(reusedSequence !== undefined && event.channel === 'assistant' && isForegroundTurnRuntimeTranscriptEvent(event)
        ? { finalAssistantMessageSeq: reusedSequence } : {}),
    };
  }
  if (event.kind === 'tool-progress') {
    const { provider } = params;
    const sendEphemeral = params.session.sendAgentMessageEphemeral?.bind(params.session);
    if (!provider || !sendEphemeral) {
      return { projected: false, reason: 'unsupported_event' };
    }
    const policy = params.liveToolOutput ?? DEFAULT_LIVE_TOOL_OUTPUT_POLICY;
    const localId = buildRuntimeToolLocalId(event, 'tool-call', params.session);
    const send = async (): Promise<RuntimeTranscriptProjectionResult> => {
      const snapshot = projectLiveToolSnapshot(event.progress, event.turnId, policy.redact);
      if (!snapshot) return { projected: false, reason: 'unsupported_event' };
      const rawOutcome = await sendEphemeral(
        provider,
        {
          type: 'tool-call',
          callId: event.toolCallId,
          name: snapshot.toolName,
          input: snapshot.input,
          id: localId,
          ...(event.sidechainId ? { sidechainId: event.sidechainId } : {}),
        },
        {
          localId,
          createdAt: event.emittedAtMs,
          updatedAt: event.emittedAtMs,
          meta: snapshot.meta,
          ...(params.toolNormalizationSource ? { toolNormalizationSource: params.toolNormalizationSource } : {}),
        },
      );
      return hasAcceptedEphemeralSendOutcome(rawOutcome)
        ? { projected: true, kind: event.kind }
        : { projected: false, reason: 'ephemeral_not_accepted' };
    };
    if (!carriesLiveToolOutput(event.progress)) return await send();
    const state = getSessionTranscriptProjection(params.session);
    const { liveToolOutput } = state;
    const sendsNow = liveToolOutput.offer(localId, policy.intervalMs, () => {
      // Best effort: the next update or the result replaces a lost one.
      void enqueueSessionTranscriptProjection(state, async () => liveToolOutput.isRunning(localId)
        ? await send() : { projected: true, kind: event.kind }).catch(() => undefined);
    });
    return sendsNow ? await send() : { projected: true, kind: event.kind };
  }
  if (event.kind === 'tool-call') {
    let assistantReceipt: Readonly<{ finalAssistantMessageSeq?: number }> = {};
    if (!params.historicalSource && isForegroundTurnRuntimeTranscriptEvent(event) && params.runtimeMessageDeltaBridge) {
      assistantReceipt = await flushRequiredRuntimeTranscriptSegments({
        bridge: params.runtimeMessageDeltaBridge,
        reason: 'tool-call-boundary',
        eventKind: event.kind,
        turnId: event.turnId,
      });
    }
    if (!params.provider) {
      return { projected: false, reason: 'unsupported_event' };
    }
    const localId = buildRuntimeToolLocalId(event, 'tool-call', params.session);
    const createdAt = params.toolRowCreatedAtMs ?? event.emittedAtMs;
    const receipt = await commitRequiredRuntimeTranscriptMessage({
      session: params.session,
      provider: params.provider,
      localId,
      body: {
        type: 'tool-call',
        callId: event.toolCallId,
        name: event.toolName,
        input: event.input,
        id: localId,
        ...(event.sidechainId ? { sidechainId: event.sidechainId } : {}),
      },
      meta: buildRuntimeToolMeta(event, 'tool-call'),
      ...(params.toolNormalizationSource ? { toolNormalizationSource: params.toolNormalizationSource } : {}),
      ...(params.historicalSource
        ? resolveCommittedTranscriptObservation(event, params.historicalSource)
        : {
          createdAt,
          updatedAt: Math.max(createdAt, event.emittedAtMs),
          provenance: { kind: 'non_dependent', source: event.sidechainId ? 'sidechain' : 'external' },
        }),
      eventKind: event.kind,
      ...(holderReplay ? { holderReplay } : {}),
      ...(params.admission === undefined ? {} : { admission: params.admission }),
    });
    if (receipt.delivered && transcriptProjections.get(params.session)?.sessionScopedToolIds) {
      getSessionCommittedTranscriptLocalIds(params.session).add(localId);
    }
    if (!params.historicalSource && !sessionScopedTranscript && isRecord(event.input)) {
      params.normalizedToolTurnChangeTracker?.observeToolCall({
        callId: event.toolCallId,
        toolName: event.toolName,
        args: event.input,
        parentToolUseId: event.sidechainId ?? null,
      });
    }
    return { projected: true, kind: event.kind, ...assistantReceipt };
  }
  if (event.kind === 'tool-result') {
    getSessionTranscriptProjection(params.session).liveToolOutput.settle(buildRuntimeToolLocalId(event, 'tool-call', params.session));
    if (!params.provider) {
      return { projected: false, reason: 'unsupported_event' };
    }
    const launchSidechainId = !event.sidechainId && isRecord(event.output)
      ? event.output.sidechainId
      : undefined;
    if (!params.historicalSource && typeof launchSidechainId === 'string' && params.runtimeMessageDeltaBridge) {
      const summaries = await params.runtimeMessageDeltaBridge.flushAll({
        reason: 'turn-end',
        selectStream: stream => stream.sidechainId === launchSidechainId && stream.messageId === undefined,
      });
      assertStreamedTranscriptFlushDurability(summaries, event.kind);
    }
    const localId = buildRuntimeToolLocalId(event, 'tool-result', params.session);
    const createdAt = params.toolRowCreatedAtMs ?? event.emittedAtMs;
    const receipt = await commitRequiredRuntimeTranscriptMessage({
      session: params.session,
      provider: params.provider,
      localId,
      body: {
        type: 'tool-result',
        callId: event.toolCallId,
        output: event.output,
        id: localId,
        ...(event.isError === undefined ? {} : { isError: event.isError }),
        ...(event.sidechainId ? { sidechainId: event.sidechainId } : {}),
      },
      meta: buildRuntimeToolMeta(event, 'tool-result'),
      ...(params.toolNormalizationSource ? { toolNormalizationSource: params.toolNormalizationSource } : {}),
      createdAt,
      updatedAt: Math.max(createdAt, event.emittedAtMs),
      provenance: { kind: 'non_dependent', source: params.historicalSource ? 'history' : event.sidechainId ? 'sidechain' : 'external' },
      eventKind: event.kind,
      ...(holderReplay ? { holderReplay } : {}),
      ...(params.admission === undefined ? {} : { admission: params.admission }),
    });
    if (receipt.delivered && transcriptProjections.get(params.session)?.sessionScopedToolIds) {
      getSessionCommittedTranscriptLocalIds(params.session).add(localId);
    }
    if (!params.historicalSource && !sessionScopedTranscript) params.normalizedToolTurnChangeTracker?.observeToolResult({
      callId: event.toolCallId,
      isError: event.isError === true,
      result: readNormalizedToolChangeResult(event.output),
    });
    return { projected: true, kind: event.kind };
  }
  if (event.kind === 'file-edit') {
    if (!params.provider) {
      return { projected: false, reason: 'unsupported_event' };
    }
    const localId = buildRuntimeFileEditLocalId(event);
    await commitRequiredRuntimeTranscriptMessage({
      session: params.session,
      provider: params.provider,
      localId,
      body: {
        type: 'file-edit',
        description: event.description ?? '',
        filePath: event.path,
        ...(event.diff === undefined ? {} : { diff: event.diff }),
        ...(event.oldContent === undefined ? {} : { oldContent: event.oldContent }),
        ...(event.newContent === undefined ? {} : { newContent: event.newContent }),
        id: localId,
        ...(event.sidechainId ? { sidechainId: event.sidechainId } : {}),
      },
      meta: {
        source: 'runtime',
        runtimeEventKind: event.kind,
        ...(event.turnId ? { runtimeTurnId: event.turnId } : {}),
      },
      ...(params.toolNormalizationSource ? { toolNormalizationSource: params.toolNormalizationSource } : {}),
      provenance: { kind: 'non_dependent', source: event.sidechainId ? 'sidechain' : 'external' },
      eventKind: event.kind,
      ...(holderReplay ? { holderReplay } : {}),
      ...(params.admission === undefined ? {} : { admission: params.admission }),
    });
    if (!sessionScopedTranscript) params.normalizedToolTurnChangeTracker?.observeFileEdit({
      editId: event.editId,
      filePath: event.path,
      ...(event.diff === undefined ? {} : { diff: event.diff }),
      ...(event.oldContent === undefined ? {} : { oldContent: event.oldContent }),
      ...(event.newContent === undefined ? {} : { newContent: event.newContent }),
      ...(event.description === undefined ? {} : { description: event.description }),
      parentToolUseId: event.sidechainId ?? null,
    });
    return { projected: true, kind: event.kind };
  }
  if (event.kind === 'turn-complete') {
    if (!params.runtimeMessageDeltaBridge) {
      return { projected: false, reason: 'unsupported_event' };
    }
    const assistantReceipt = await flushRequiredRuntimeTranscriptSegments({
      bridge: params.runtimeMessageDeltaBridge,
      reason: 'turn-end',
      eventKind: event.kind,
      turnId: event.turnId,
    });
    const normalizedTurnChangeSet = params.normalizedToolTurnChangeTracker?.completeTurn({
      sessionId: params.session.sessionId,
      turnId: event.turnId,
      agentTurnId: event.agentTurnId ?? null,
      sequence: event.sequence,
      status: 'completed',
    });
    if (normalizedTurnChangeSet && params.provider && params.toolNormalizationSource) {
      await publishRuntimeTurnChangeSet({
        publishTurnChangeSet: params.publishTurnChangeSet,
        readTurnDiffBudget: params.readTurnDiffBudget,
        onTurnChangeFacts: params.onTurnChangeFacts,
        session: params.session,
        provider: params.provider,
        source: params.toolNormalizationSource,
        turnChangeSet: normalizedTurnChangeSet,
        hasToolActivity: params.normalizedToolTurnChangeTracker!.hasToolActivity,
        eventKind: event.kind,
        ...(params.admission === undefined ? {} : { admission: params.admission }),
      });
    }
    // A turn with no streamed text still needs one durable typed terminal
    // observation. Session-owned Runs pass through the existing run-scoped
    // transcript target, which adds their exact sidechain and rechecks current
    // controller custody before this write can reach the parent Session.
    if (params.provider && params.session.requiresDurableTurnCompletionMarker === true
      && params.questionWaitTurnId !== event.turnId) {
      const hostPublication = params.session.readHostTurnCompletionPublication?.(event.turnId);
      if (hostPublication) {
        await hostPublication;
        return { projected: true, kind: event.kind, ...assistantReceipt };
      }
      const completion = await commitRequiredRuntimeTranscriptMessage({
        session: params.session,
        provider: params.provider,
        body: { type: 'task_complete', id: event.turnId },
        localId: `${event.turnId}:task_complete`,
        meta: {
          source: 'runtime',
          runtimeEventKind: event.kind,
          runtimeTurnId: event.turnId,
        },
        createdAt: event.emittedAtMs,
        updatedAt: event.emittedAtMs,
        provenance: { kind: 'non_dependent', source: 'external' },
        eventKind: event.kind,
        ...(params.admission === undefined ? {} : { admission: params.admission }),
      });
      return { projected: true, kind: event.kind, ...assistantReceipt, terminalSourceMessage: {
        localId: `${event.turnId}:task_complete`,
        ...(completion.committedSequence === undefined ? {} : { committedSequence: completion.committedSequence }),
        ...(completion.personalFollow ? { personalFollow: completion.personalFollow } : {}),
        ...(completion.whenCommitted ? { whenCommitted: completion.whenCommitted } : {}),
      } };
    }
    return { projected: true, kind: event.kind, ...assistantReceipt };
  }
  if (event.kind === 'turn-failed') {
    if (!params.runtimeMessageDeltaBridge) {
      return { projected: false, reason: 'unsupported_event' };
    }
    await flushRequiredRuntimeTranscriptSegments({
      bridge: params.runtimeMessageDeltaBridge,
      reason: 'abort',
      eventKind: event.kind,
      interruptedReason: 'turn-failed',
      turnId: event.turnId,
    });
    const normalizedTurnChangeSet = params.normalizedToolTurnChangeTracker?.completeTurn({
      sessionId: params.session.sessionId,
      turnId: event.turnId,
      agentTurnId: event.agentTurnId ?? null,
      sequence: event.sequence,
      status: 'interrupted',
    });
    if (normalizedTurnChangeSet && params.provider && params.toolNormalizationSource) {
      await publishRuntimeTurnChangeSet({
        publishTurnChangeSet: params.publishTurnChangeSet,
        readTurnDiffBudget: params.readTurnDiffBudget,
        onTurnChangeFacts: params.onTurnChangeFacts,
        session: params.session,
        provider: params.provider,
        source: params.toolNormalizationSource,
        turnChangeSet: normalizedTurnChangeSet,
        hasToolActivity: params.normalizedToolTurnChangeTracker!.hasToolActivity,
        eventKind: event.kind,
        ...(params.admission === undefined ? {} : { admission: params.admission }),
      });
    }
    if (params.provider && params.session.requiresDurableTurnCompletionMarker === true) {
      const marker = await commitRuntimeTurnFailureMarker({
        session: params.session, provider: params.provider, event,
        ...(params.actionRequestAttributionV1 ? { actionRequestAttributionV1: params.actionRequestAttributionV1 } : {}),
        ...(params.admission === undefined ? {} : { admission: params.admission }),
      });
      return { projected: true, kind: event.kind, terminalSourceMessage: marker };
    }
    return { projected: true, kind: event.kind };
  }
  if (event.kind === 'turn-cancelled') {
    if (!params.runtimeMessageDeltaBridge || !params.provider) {
      return { projected: false, reason: 'unsupported_event' };
    }
    const marker = cancellationMarker ?? commitRuntimeTurnCancellation(params, event);
    void marker?.catch(() => undefined);
    const assistantReceipt = await flushRequiredRuntimeTranscriptSegments({
      bridge: params.runtimeMessageDeltaBridge,
      reason: params.questionWaitTurnId === event.turnId ? 'turn-end' : 'abort',
      eventKind: event.kind,
      turnId: event.turnId,
      ...(params.questionWaitTurnId === event.turnId ? {} : { interruptedReason: 'turn-cancelled' }),
      stoppedSession: params.session,
    });
    const normalizedTurnChangeSet = params.normalizedToolTurnChangeTracker?.completeTurn({
      sessionId: params.session.sessionId,
      turnId: event.turnId,
      agentTurnId: event.agentTurnId ?? null,
      sequence: event.sequence,
      status: 'aborted',
    });
    if (normalizedTurnChangeSet && params.provider && params.toolNormalizationSource) {
      await publishRuntimeTurnChangeSet({
        publishTurnChangeSet: params.publishTurnChangeSet,
        readTurnDiffBudget: params.readTurnDiffBudget,
        onTurnChangeFacts: params.onTurnChangeFacts,
        session: params.session,
        provider: params.provider,
        source: params.toolNormalizationSource,
        turnChangeSet: normalizedTurnChangeSet,
        hasToolActivity: params.normalizedToolTurnChangeTracker!.hasToolActivity,
        eventKind: event.kind,
        ...(params.admission === undefined ? {} : { admission: params.admission }),
      });
    }
    if (params.questionWaitTurnId === event.turnId) {
      return { projected: true, kind: event.kind, ...assistantReceipt };
    }
    const terminalSourceMessage = await marker;
    return { projected: true, kind: event.kind, ...assistantReceipt,
      ...(terminalSourceMessage ? { terminalSourceMessage } : {}) };
  }
  if (event.kind !== 'transcript-message-committed' || event.role !== 'user' && !params.provider) {
    return { projected: false, reason: 'unsupported_event' };
  }

  const observation = resolveCommittedTranscriptObservation(event, params.historicalSource);
  assertRequiredTranscriptAdmission(params.admission, event.kind);
  const committedLocalIds = getSessionCommittedTranscriptLocalIds(params.session);
  const projection = getSessionTranscriptProjection(params.session);
  // The Run writer may still be attaching the native ID to its existing row.
  if (event.role === 'assistant' && projection.streamedSoFar) await projection.streamedSoFar().catch(() => undefined);
  const pending = projection.commits;
  const incumbent = pending?.get(event.messageId);
  if (incumbent) {
    // A native ID collision is not delivery evidence for another channel or
    // sidechain. Preserve the exact receipt rather than acknowledging that write.
    if (incumbent.role !== event.role || incumbent.sidechainId !== (event.sidechainId ?? null)) {
      throw new RuntimeTranscriptRequiredAdmissionError('durable_custody_rejected', event.kind);
    }
    const result = await incumbent.result;
    assertRequiredTranscriptAdmission(params.admission, event.kind);
    if (params.admission?.requireDelivery && !result.delivered) {
      throw new RuntimeTranscriptRequiredAdmissionError('delivery_not_confirmed', event.kind);
    }
    return { projected: true, kind: event.kind, ...projectCommittedAssistantReceipt(event, result) };
  }
  if (committedLocalIds.has(event.messageId)) return { projected: true, kind: event.kind };
  if (projection.hostWritesAnswer && event.role === 'assistant' && !event.sidechainId && !event.peer) {
    return { projected: true, kind: event.kind };
  }
  if (event.role === 'assistant' && !event.turnId && !event.sidechainId && !event.peer
    && projection.stoppedAnswer?.text.trim() && event.text.trim() === projection.stoppedAnswer.text.trim()) {
    // The stopped turn's row already holds this text; the Agent only names it now. The row keeps that name, so
    // a later start that reads the Agent's own record finds the answer already told.
    assertStreamedTranscriptFlushDurability([await projection.stoppedAnswer.nameSource(event.messageId, params.admission)], event.kind);
    projection.stoppedAnswer = undefined;
    committedLocalIds.add(event.messageId);
    return { projected: true, kind: event.kind };
  }
  const provider = params.provider;
  const channel = event.role;
  const commit = async (): Promise<TranscriptMessageCommitResult> => {
    if (event.role === 'user') {
      const result = await commitRequiredRuntimeTranscriptUserText({
        session: params.session,
        text: event.text,
        localId: event.messageId,
        meta: { happierProvenanceV1: buildSessionTranscriptMessageProvenanceV1('runtimeTranscript'),
          ...(event.nativeContent ? { nativeContent: event.nativeContent } : {}) },
        ...observation,
        eventKind: event.kind,
        ...(params.admission === undefined ? {} : { admission: params.admission }),
      });
      committedLocalIds.add(event.messageId);
      return result;
    }
    if (!provider) throw new RuntimeTranscriptRequiredAdmissionError('durable_enqueue_unavailable', event.kind);
    if (event.role === 'assistant' && !params.historicalSource && !event.peer && params.runtimeMessageDeltaBridge
      && isForegroundTurnRuntimeTranscriptEvent(event)) {
      // Unnamed reasoning streamed before this reply may not be stored yet. Close its row first, as a
      // tool call does, so the transcript keeps the order in which the Agent produced them.
      const reasoningStreamKey = buildRuntimeMessageStreamArgs(event, 'reasoning', null).streamKey;
      if (params.runtimeMessageDeltaBridge.hasStream(reasoningStreamKey)) {
        await params.runtimeMessageDeltaBridge.flushAll({
          reason: 'tool-call-boundary',
          selectStream: (stream) => stream.streamKey === reasoningStreamKey,
        });
      }
    }
    // Peer-delivered text is a whole message from another agent, never a stream segment of this Agent's reply.
    if (!params.historicalSource && params.runtimeMessageDeltaBridge && !event.peer
      && !event.sidechainAssistantModelId) {
      assertRequiredTranscriptAdmission(params.admission, event.kind);
      const summary = await params.runtimeMessageDeltaBridge.finalizeSegment({
        ...buildRuntimeMessageStreamArgs(event, event.role),
        channel: event.role,
        text: event.text,
        sourceMessageId: event.messageId,
        ...(isForegroundTurnRuntimeTranscriptEvent(event)
          ? { unnamedStreamKey: buildRuntimeMessageStreamArgs(event, event.role, null).streamKey }
          : {}),
        ...(params.admission ? { admission: params.admission } : {}),
      });
      assertRequiredTranscriptAdmission(params.admission, event.kind);
      if (summary) {
        const receipt = readFinishedMessageReceipt(summary, event.kind, null);
        committedLocalIds.add(event.messageId);
        return receipt;
      }
    }
    const result = await commitRequiredRuntimeTranscriptMessage({
      session: params.session,
      provider,
      body: event.role === 'reasoning'
        ? { type: 'thinking', text: event.text, ...(event.sidechainId ? { sidechainId: event.sidechainId } : {}) }
        : { type: 'message', message: event.text, ...(event.sidechainId ? { sidechainId: event.sidechainId } : {}),
          ...(event.peer ? { peer: event.peer } : {}) },
      localId: event.messageId,
      meta: {
        source: 'runtime',
        runtimeEventKind: event.kind,
        ...(event.turnId ? { runtimeTurnId: event.turnId } : {}),
        ...(event.sidechainAssistantModelId ? { sidechainAssistantModelId: event.sidechainAssistantModelId } : {}),
      },
      ...observation,
      eventKind: event.kind,
      ...(params.admission === undefined ? {} : { admission: params.admission }),
    });
    committedLocalIds.add(event.messageId);
    return result;
  };
  const publication = commit();
  pending.set(event.messageId, { role: channel, sidechainId: event.sidechainId ?? null,
    hasText: event.text.trim().length > 0, result: publication });
  try {
    const result = await publication;
    return { projected: true, kind: event.kind, ...projectCommittedAssistantReceipt(event, result) };
  } catch (error) {
    pending.delete(event.messageId);
    throw error;
  }
}
