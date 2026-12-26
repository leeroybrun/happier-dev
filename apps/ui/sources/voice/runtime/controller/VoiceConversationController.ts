import type {
  VoiceRealtimeCanonicalEvent,
  VoiceRealtimeConnection,
  VoiceOutputFocusApplication,
  VoiceOutputFocusState,
  VoiceRealtimePreparation,
} from '@happier-dev/plugin-sdk/voice/client';
import type {
  VoiceRealtimeJsonValue,
  VoiceRealtimeToolCallV1,
  VoiceTranscriptCanonicalEventV1,
} from '@happier-dev/protocol/voice/realtime/events';
import type {
  VoiceConnectionCloseReason,
  VoiceRealtimeTransportEvent,
} from '@/voice/runtime/connection/VoiceRealtimeConnection';
import type {
  VoicePlaybackInterruptionMode,
  VoicePlaybackInterruptionResolution,
} from '@/voice/runtime/playback/VoicePlaybackController';
import type {
  VoiceRealtimePreparedSession,
  VoiceRealtimeProtocolAdapter,
} from '@/voice/runtime/protocol/VoiceRealtimeProtocolAdapter';
import {
  resolveVoiceTurnControlAction,
  type VoiceTurnControlAction,
} from '@/voice/runtime/protocol/VoiceTurnControlCapabilities';
import { VOICE_RUNTIME_CONFIG_DEFAULTS } from '@/voice/runtime/voiceRuntimeConfigDefaults';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { readPrivateEntryMediaSignal } from '@/components/ui/forms/privateEntry';
import type { SpokenActionTurnOrigin } from '@/voice/tools/executeSpokenAction';
import { createVoiceSpokenDecisionLedger, registerActiveVoiceDecisionLedger, type VoiceSpokenDecisionLedger } from '@/sync/ops/actions/voiceActionApprovalAuthority';
import {
  normalizeVoiceRuntimeFailureCode,
  recordVoiceRuntimeFailure,
  readSafeVoiceRuntimeFailureCode,
  readSafeVoiceRuntimeFailureDiagnosticReason,
  readSafeVoiceRuntimeFailureFacts,
  type VoiceRuntimeFailureCause,
  type VoiceRuntimeFailureDiagnosticReason,
} from '@/voice/runtime/voiceRuntimeFailureCode';

const RECOVERABLE_WEBRTC_TRANSPORT_FAILURE_CODES: ReadonlySet<string> = new Set([
  'voice_webrtc_ice_closed',
  'voice_webrtc_ice_failed',
  'voice_webrtc_closed',
  'voice_webrtc_failed',
  'voice_webrtc_data_channel_closed',
  'voice_webrtc_data_channel_error',
]);

function isRecoverableWebRtcTransportFailure(
  connection: VoiceRealtimeConnection,
  code: string,
): boolean {
  return connection.kind === 'webrtc' && RECOVERABLE_WEBRTC_TRANSPORT_FAILURE_CODES.has(code);
}

export type VoiceConversationToolBarrier = Readonly<{
  run(input: Readonly<{
    responseId: string;
    calls: readonly VoiceRealtimeToolCallV1[];
    signal?: AbortSignal | null;
    turnOrigin?: SpokenActionTurnOrigin;
    personTurnSeq?: number;
    /** Aborts when the person stops this reply. */
    stopSignal?: AbortSignal;
  }>): Promise<Readonly<{ status: 'submitted' | 'cancelled' | 'failed' }>>;
  /** Terminal response/attempt cancellation. */
  cancel(responseId: string): void;
  dispose(): void;
}>;

export type VoiceConversationControllerStartResult =
  | Readonly<{ status: 'connected' }>
  | Readonly<{ status: 'declined'; code: string }>
  | Readonly<{ status: 'aborted' }>
  | Readonly<{ status: 'failed'; code: string }>;

export type VoiceConversationControllerMachinePort = Readonly<{
  connecting(input: Readonly<{ controlSessionId: string; attemptId: number }>): void;
  reconnecting?(input: Readonly<{
    controlSessionId: string;
    attemptId: number;
    active: boolean;
    /** True throughout reconnecting; Retry expedites waiting backoff or joins the active try. */
    retryAvailable?: boolean;
  }>): void;
  connected(input: Readonly<{ controlSessionId: string; attemptId: number }>): void;
  ending(input: Readonly<{ controlSessionId: string; attemptId: number }>): void;
  disconnected(input: Readonly<{ controlSessionId: string; attemptId: number; code?: string; failureCause?: VoiceRuntimeFailureCause }>): void;
  failed(input: Readonly<{
    controlSessionId: string;
    attemptId: number;
    code: string;
    diagnosticReason?: VoiceRuntimeFailureDiagnosticReason;
    providerCode?: string;
    failureCause?: VoiceRuntimeFailureCause;
  }>): void;
}>;

export type VoiceConversationControllerDeps = Readonly<{
  /** A concrete capture owner that can temporarily open and restore input. */
  holdCapture?: Readonly<{
    /** Null restores the capture owner's current policy, including user Mute. */
    setOpen(input: Readonly<{ controlSessionId: string; attemptId: number; open: boolean | null }>): Promise<void>;
  }>;
  adapter: VoiceRealtimeProtocolAdapter;
  machine: VoiceConversationControllerMachinePort;
  createConnection(
    session: VoiceRealtimePreparedSession,
    attemptId: number,
    signal: AbortSignal,
    reason: Parameters<VoiceRealtimeProtocolAdapter['prepare']>[0]['reason'],
  ): Promise<VoiceRealtimeConnection>;
  isSelectionCurrent(): boolean;
  onCanonicalEvent(event: VoiceRealtimeCanonicalEvent, signal: AbortSignal): Promise<void>;
  projectTranscript?(input: Readonly<{
    controlSessionId: string;
    attemptId: number;
    connectionId: number;
    event: VoiceTranscriptCanonicalEventV1;
  }>): void;
  onTransportEvent?(event: VoiceRealtimeTransportEvent, signal: AbortSignal): Promise<void>;
  onInputCommitted?(connection: VoiceRealtimeConnection, signal: AbortSignal): Promise<boolean>;
  /** Told at once and never waited for: the person's next words must not queue behind it. */
  onPersonTurnAdmitted?(ledger: VoiceSpokenDecisionLedger, seq: number): void;
  onPersonTurnFinished?(ledger: VoiceSpokenDecisionLedger, seq: number): void;
  /** Something that `isAnswering` or `isTurnQuiet` reads may have changed. */
  onTurnActivity?(): void;
  /** The provider never answers committed speech by itself; the App reports each request it makes. */
  clientRequestsResponses?: boolean;
  onConnectionReady?(input: Readonly<{
    controlSessionId: string;
    attemptId: number;
    reason: 'initial' | 'reconnect' | 'auth_refresh';
    request: VoiceRealtimeJsonValue;
    session: VoiceRealtimePreparedSession;
    connection: VoiceRealtimeConnection;
    signal: AbortSignal;
  }>): Promise<void>;
  createToolBarrier?(input: Readonly<{
    controlSessionId: string;
    attemptId: number;
    decisionLedger: VoiceSpokenDecisionLedger;
  }>): VoiceConversationToolBarrier;
  resources?: Readonly<{
    preflight?(input: Readonly<{
      controlSessionId: string;
      attemptId: number;
      request: VoiceRealtimeJsonValue;
      signal: AbortSignal;
    }>): Promise<void>;
    prepare(input: Readonly<{
      controlSessionId: string;
      attemptId: number;
      request: VoiceRealtimeJsonValue;
      session: VoiceRealtimePreparedSession;
      signal: AbortSignal;
    }>): Promise<void | Extract<VoiceRealtimePreparation, { kind: 'declined' }>>;
    release(input: Readonly<{
      controlSessionId: string;
      attemptId: number;
      reason: VoiceConnectionCloseReason;
    }>): Promise<void>;
  }>;
  sessionLifecycle?: Readonly<{
    connected(input: Readonly<{
      controlSessionId: string;
      attemptId: number;
      providerSessionId: string;
    }>): Promise<void>;
    ended(input: Readonly<{
      controlSessionId: string;
      attemptId: number;
      providerSessionId: string;
      reason: VoiceConnectionCloseReason['code'] | 'reconnect';
    }>): Promise<void>;
  }>;
  waitBeforeReconnect?(attempt: number, signal: AbortSignal): Promise<void>;
  connectionReadyTimeoutMs?: number;
}>;

export type VoiceConversationController = Readonly<{
  start(input: Readonly<{
    controlSessionId: string;
    request?: VoiceRealtimeJsonValue;
  }>): Promise<VoiceConversationControllerStartResult>;
  stop(): Promise<void>;
  stopActiveResponse(options?: { replyOnly?: boolean }): void;
  isResponseStopped(responseId: string): boolean;
  fail(code: string): Promise<void>;
  performTurnControl(
    action: VoiceTurnControlAction,
    payload?: VoiceRealtimeJsonValue,
  ): Promise<
    | Readonly<{ status: 'sent' }>
    | Readonly<{
        status: 'unavailable';
        code: 'voice_turn_action_unsupported' | 'voice_connection_not_open';
      }>
  >;
  sendClientControl(event: VoiceRealtimeJsonValue, input?: Readonly<{
    turnOrigin: SpokenActionTurnOrigin;
    continuation?: boolean;
    opensResponse?: boolean;
    personTurnSeq?: number;
    /** The tool result this reply is asked for. */
    followUp?: VoiceToolFollowUp;
    /** The person approved a request of an earlier turn: this reply goes on for their latest one, if there was any. */
    resumesPersonTurn?: boolean;
  }>): Promise<
    | Readonly<{ status: 'sent' }>
    | Readonly<{ status: 'unavailable'; code: 'voice_connection_not_open' }>
  >;
  /** The App asked the provider to answer the person's committed speech. */
  noteResponseRequested(): void;
  /** Gives up the reply being made for words the person has since added to. True when the provider still has one to cancel. */
  takeBackOpenReply(): boolean;
  noteSyntheticResponseRequested(attemptId: number): void;
  getActiveControlSessionId(): string | null;
  /**
   * Nobody is taking a turn: the person isn't talking and no reply is asked for, being made or waiting on a tool.
   * With `followUpTo` only another reply counts: that one's tools have ended, and other tools may still run.
   * With `inputClosed` no more audio reaches the provider, so it can't report the end of speech it already heard.
   */
  isTurnQuiet(inputClosed?: boolean, followUpTo?: string): boolean;
  /** The results of this reply's tools have just entered the conversation. They need a reply of their own. */
  captureFollowUp(responseId: string): VoiceToolFollowUp;
  /** Whether the person still waits to hear something: the reply to their own words, or what a tool found out. */
  isAnswerOwed(): boolean;
  /** A reply that the person hasn't stopped is asked for, being made or waiting on a tool. */
  isAnswering(): boolean;
  /** When the person stopped speaking, until Voice's first sound, the person's next words or the end of the work. */
  silentSince(): number | null;
  canCommitInput(): boolean;
  canHoldToTalk(): boolean;
  beginHoldToTalk(): VoiceHeldInput | null;
  cancelHoldToTalk(): Promise<void>;
  getOwnedControlSessionId(): string | null;
  /** Existing attempt identity for a current owner-scoped side effect. */
  getOwnedAttemptId(): number | null;
  requestReconnect(): Promise<boolean>;
  playbackCursorMs(): number | null;
  beginOutputInterruptionCandidate(): VoicePlaybackInterruptionMode;
  resolveOutputInterruptionCandidate(resolution: VoicePlaybackInterruptionResolution): void;
  /**
   * Retains the native audio-session output policy across connection creation
   * and reconnects for this exact attempt owner.
   */
  setOutputFocusState?(state: VoiceOutputFocusState): VoiceOutputFocusApplication;
}>;

/** Admission belongs to one connection; an early release never opens capture. */
export type VoiceHeldInput = Readonly<{
  ready: Promise<boolean>;
  release(): Promise<void>;
  cancel(): Promise<void>;
}>;

export type CreateVoiceConversationController = (
  input: VoiceConversationControllerDeps,
) => VoiceConversationController;

export type VoiceToolFollowUp = Readonly<{
  /** Until its own reply is heard or ends, the person says Stop, or the connection is a new one. */
  isUntold(): boolean;
  /** Another reply was made since, so the provider needs to hear again what this one is for. */
  isOvertaken(): boolean;
  /** The App said it itself. */
  noteTold(): void;
}>;

type ResponseInput = { origin: SpokenActionTurnOrigin; audioItemId?: string; speechTurnSeq?: number; personTurnSeq?: number; hasToolCalls?: boolean; stopped?: boolean; followUp?: VoiceToolFollowUp;
  /** Only for a service that doesn't name its replies: see releaseAnsweredTurn. */
  toolsRunning?: number; answered?: boolean; contextAdded?: boolean };

type Attempt = {
  heldInput: VoiceHeldInput | null;
  id: number;
  controlSessionId: string;
  abortController: AbortController;
  connection: VoiceRealtimeConnection | null;
  /**
   * The native audio-session owner projects this exact attempt's desired output
   * state. Retaining it covers a late connection or reconnect without letting
   * a completed attempt govern its successor.
   */
  outputFocusState: VoiceOutputFocusState;
  outputResponseId: string | null;
  outputStoppedByPerson: boolean;
  closePromise: Promise<void> | null;
  terminalSettled: boolean;
  reconnecting: boolean;
  reconnectPromise: Promise<void> | null;
  pendingReconnectBackoffAbortController: AbortController | null;
  toolBarrier: VoiceConversationToolBarrier | null;
  activeToolResponseIds: Set<string>;
  /** The person's Stop of each reply; an aborted one is a stopped reply. */
  responseStops: Map<string, AbortController>;
  toolTasks: Set<Promise<void>>;
  inputCommitRequired: boolean;
  heldInputControls: Extract<VoiceRealtimePreparation, Readonly<{ kind: 'prepared' }>>['session']['heldInput'];
  request: VoiceRealtimeJsonValue;
  resourcesPrepared: boolean;
  resourceReleasePromise: Promise<void> | null;
  providerSessionId: string | null;
  providerSessionEndPromise: Promise<void> | null;
  providerPreparationReleasePromise: Promise<void> | null;
  connectionSequence: number;
  hasPersonInput: boolean;
  /** Input awaiting an independent provider response.created edge. */
  pendingResponseInput: ResponseInput | null;
  /** Whether pending speech will be answered. Always true when the provider answers by itself. */
  responseRequested: boolean;
  /** Last actual input for SDKs that expose call IDs but no response identity. */
  currentTurnInput: ResponseInput | null;
  responseInputs: Map<string, ResponseInput>;
  /** A reply was asked for and the provider has not begun it yet. */
  replyAwaited: boolean;
  /** Tool results whose own reply was not heard yet. */
  untoldResults: Set<VoiceToolFollowUp>;
  repliesBegun: number;
  /** How this provider has shown that a reply begins; nothing waits for a sign it may never give. */
  replySign: 'response' | 'sound' | null;
  personSpeaking: boolean;
  silentSince: number | null;
  decisionLedger: VoiceSpokenDecisionLedger;
  unregisterDecisionLedger: () => void;
  pendingReadoutForReply: ReadonlySet<string> | null;
  replyIdForReadout: string | null;
};

function invalidatePendingReadout(attempt: Attempt): void {
  attempt.pendingReadoutForReply = null;
  attempt.replyIdForReadout = null;
}

function readResponseStop(attempt: Attempt, responseId: string): AbortController {
  let stop = attempt.responseStops.get(responseId);
  if (!stop) attempt.responseStops.set(responseId, stop = new AbortController());
  return stop;
}

function isStopped(attempt: Attempt, responseId: string): boolean {
  return attempt.responseStops.get(responseId)?.signal.aborted === true;
}

function clearInputOrigins(attempt: Attempt): void {
  attempt.pendingResponseInput = null;
  attempt.currentTurnInput = null;
  attempt.responseInputs.clear();
  attempt.responseStops.clear();
  attempt.outputResponseId = null;
  attempt.outputStoppedByPerson = false;
  attempt.replyAwaited = false;
  attempt.untoldResults.clear();
  attempt.personSpeaking = false;
  attempt.silentSince = null;
}

function unattendedTurnOrigin(attempt: Attempt): 'before_person_input' | 'synthetic' {
  return attempt.hasPersonInput ? 'synthetic' : 'before_person_input';
}

/**
 * A service that doesn't name its replies may open one by itself. Once the person's request is answered, text the App
 * added, which can be an Agent's, may be what such a reply acts on, so the turn is nobody's then.
 */
function releaseAnsweredTurn(attempt: Attempt): void {
  if (attempt.currentTurnInput?.answered && attempt.currentTurnInput.contextAdded) attempt.currentTurnInput = { origin: unattendedTurnOrigin(attempt) };
}

function recordResponseInput(attempt: Attempt, input: ResponseInput, opensResponse: boolean, continuation = false): void {
  // A reply that goes on after a step has also heard what the person asked since, so it acts for that request
  // unless another reply already took it.
  const newest = attempt.currentTurnInput;
  if (continuation && (input.origin === 'person' || input.personTurnSeq !== undefined) && newest && (newest.audioItemId !== undefined || newest.origin === 'person')
    && newest === attempt.pendingResponseInput && newest.personTurnSeq !== input.personTurnSeq) input = newest;
  if (input.origin === 'person' || input.audioItemId !== undefined) attempt.hasPersonInput = true;
  // Context the App adds opens no reply, so the next one still answers whoever asked last, if nothing answered them yet.
  if (!opensResponse) {
    if (attempt.currentTurnInput) attempt.currentTurnInput.contextAdded = true;
    releaseAnsweredTurn(attempt);
    return;
  }
  if (input.origin === 'synthetic') input.origin = unattendedTurnOrigin(attempt);
  // An unanswered backchannel and a cancelled request leave no pending input
  // to attribute to the next response.
  const unanswered = !attempt.responseRequested && attempt.pendingResponseInput?.audioItemId !== undefined;
  const pending = unanswered || attempt.pendingResponseInput?.stopped ? null : attempt.pendingResponseInput;
  if (continuation || input.audioItemId === undefined || attempt.responseRequested) attempt.replyAwaited = true;
  // response.created has no opening-input identity. Overlapping distinct
  // inputs therefore cannot grant person authority to either response.
  attempt.pendingResponseInput = pending && pending !== input ? {
    origin: pending.origin === 'before_person_input' || input.origin === 'before_person_input'
      ? 'before_person_input' : 'synthetic',
  } : input;
  if (!continuation) attempt.currentTurnInput = input;
}

class VoiceConnectionReadyTimeoutError extends Error {
  readonly code = 'voice_connection_timeout' as const;

  constructor() {
    super('voice_connection_timeout');
    this.name = 'VoiceConnectionReadyTimeoutError';
  }
}

export function createVoiceConversationController(
  deps: VoiceConversationControllerDeps,
): VoiceConversationController {
  let sequence = 0;
  let current: Attempt | null = null;
  const reconnectDefaults = VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.reconnect;
  const connectionReadyTimeoutMs = Math.max(1, Math.floor(
    deps.connectionReadyTimeoutMs ?? VOICE_RUNTIME_CONFIG_DEFAULTS.realtime.connectionReadyTimeoutMs,
  ));

  const waitBeforeReconnect = deps.waitBeforeReconnect ?? (async (attempt: number, signal: AbortSignal) => {
    const delayMs = Math.min(
      reconnectDefaults.maxBackoffMs,
      reconnectDefaults.baseBackoffMs
        * reconnectDefaults.backoffFactor ** Math.max(0, attempt - 1),
    );
    await new Promise<void>((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const timer = setTimeout(resolve, delayMs);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
    });
  });

  const owns = (attempt: Attempt): boolean => current === attempt && !attempt.abortController.signal.aborted;

  const applyOutputFocusState = (
    attempt: Attempt,
    connection: VoiceRealtimeConnection,
  ): VoiceOutputFocusApplication => (
    connection.setOutputFocusState?.(attempt.outputFocusState)
      ?? (attempt.outputFocusState === 'active' ? 'applied' : 'unsupported')
  );

  const awaitConnectionReady = async (operation: Promise<void>): Promise<void> => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new VoiceConnectionReadyTimeoutError());
      }, connectionReadyTimeoutMs);
    });
    try {
      await Promise.race([operation, timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const disposeToolBarrier = (attempt: Attempt): void => {
    const barrier = attempt.toolBarrier;
    if (!barrier) return;
    for (const responseId of attempt.activeToolResponseIds) barrier.cancel(responseId);
    barrier.dispose();
    attempt.toolBarrier = null;
    attempt.activeToolResponseIds.clear();
  };

  const recordPreparedSessionPolicy = (
    attempt: Attempt,
    preparation: Extract<VoiceRealtimePreparation, Readonly<{ kind: 'prepared' }>>,
  ): void => {
    attempt.inputCommitRequired = preparation.session.inputCommitRequired === true;
    attempt.heldInputControls = preparation.session.heldInput;
  };

  const createToolBarrier = (attempt: Attempt): void => {
    attempt.toolBarrier = deps.createToolBarrier?.({
      controlSessionId: attempt.controlSessionId,
      attemptId: attempt.id,
      decisionLedger: attempt.decisionLedger,
    }) ?? null;
  };

  const releaseTerminalOwnership = (attempt: Attempt): void => {
    attempt.unregisterDecisionLedger();
    attempt.abortController.abort();
    if (current === attempt) current = null;
  };

  const endProviderSession = async (
    attempt: Attempt,
    reason: VoiceConnectionCloseReason['code'] | 'reconnect',
  ): Promise<void> => {
    const providerSessionId = attempt.providerSessionId;
    if (!providerSessionId) return;
    attempt.providerSessionEndPromise ??= deps.sessionLifecycle?.ended({
      controlSessionId: attempt.controlSessionId,
      attemptId: attempt.id,
      providerSessionId,
      reason,
    }) ?? Promise.resolve();
    try {
      await attempt.providerSessionEndPromise;
    } catch (error) {
      attempt.providerSessionEndPromise = null;
      throw error;
    }
    if (attempt.providerSessionId === providerSessionId) attempt.providerSessionId = null;
  };

  const bindProviderSessionIdentity = async (
    attempt: Attempt,
    connection: VoiceRealtimeConnection,
    providerSessionId: string,
  ): Promise<void> => {
    if (!owns(attempt) || attempt.connection !== connection) return;
    if (attempt.providerSessionId === providerSessionId) return;
    if (attempt.providerSessionId) await endProviderSession(attempt, 'reconnect');
    if (!owns(attempt) || attempt.connection !== connection) return;
    attempt.providerSessionId = providerSessionId;
    attempt.providerSessionEndPromise = null;
    await deps.sessionLifecycle?.connected({
      controlSessionId: attempt.controlSessionId,
      attemptId: attempt.id,
      providerSessionId,
    });
  };

  const closeAttempt = async (
    attempt: Attempt,
    reason: VoiceConnectionCloseReason,
  ): Promise<void> => {
    void attempt.heldInput?.cancel().catch(() => undefined);
    disposeToolBarrier(attempt);
    clearInputOrigins(attempt);
    // Media/audio release is independent of hosted attestation and starts now.
    if (attempt.resourcesPrepared) {
      attempt.resourceReleasePromise ??= deps.resources?.release({
        controlSessionId: attempt.controlSessionId,
        attemptId: attempt.id,
        reason,
      }) ?? Promise.resolve();
      // Observe rejection now while the independent provider settlement is pending.
      void attempt.resourceReleasePromise.catch(() => undefined);
    }
    const failures: unknown[] = [];
    if (attempt.connection) {
      attempt.closePromise ??= attempt.connection.close(reason);
      try {
        await attempt.closePromise;
      } catch (error) {
        attempt.closePromise = null;
        failures.push(error);
      }
    }
    try {
      await endProviderSession(attempt, reason.code);
    } catch (error) {
      failures.push(error);
    }
    attempt.providerPreparationReleasePromise ??= (async () => {
      await deps.adapter.releasePrepared?.({
        controlSessionId: attempt.controlSessionId,
        attemptId: attempt.id,
        reason,
      });
    })();
    try {
      await attempt.providerPreparationReleasePromise;
    } catch (error) {
      attempt.providerPreparationReleasePromise = null;
      failures.push(error);
    }
    try {
      await attempt.resourceReleasePromise;
    } catch (error) {
      attempt.resourceReleasePromise = null;
      failures.push(error);
    }
    if (failures.length) throw failures[0];
  };

  const settleDisconnected = (attempt: Attempt, code?: string, failureCause?: VoiceRuntimeFailureCause): void => {
    if (attempt.terminalSettled || current !== attempt) return;
    attempt.terminalSettled = true;
    releaseTerminalOwnership(attempt);
    deps.machine.disconnected({
      controlSessionId: attempt.controlSessionId,
      attemptId: attempt.id,
      ...(code ? { code } : {}),
      ...(failureCause ? { failureCause } : {}),
    });
  };

  const claimAttemptOwnership = (attempt: Attempt): Promise<void> | void => {
    const previous = current;
    if (!previous) {
      current = attempt;
      return;
    }
    previous.abortController.abort();
    return closeAttempt(previous, { code: 'replaced' }).then(() => {
      if (current === previous) current = null;
      if (sequence === attempt.id) current = attempt;
    });
  };

  const settleReconnectFailure = async (
    attempt: Attempt,
    code: string,
    providerCode?: string,
    failureCause?: VoiceRuntimeFailureCause,
  ): Promise<void> => {
    if (!owns(attempt) || attempt.terminalSettled) return;
    const cleanup = closeAttempt(attempt, { code: 'error', detail: code });
    fireAndForget(cleanup, { tag: 'VoiceConversation.failureCleanup' });
    await cleanup.catch(() => undefined);
    if (!owns(attempt) || attempt.terminalSettled) return;
    attempt.terminalSettled = true;
    releaseTerminalOwnership(attempt);
    deps.machine.failed({
      controlSessionId: attempt.controlSessionId,
      attemptId: attempt.id,
      code,
      ...(providerCode === undefined ? {} : { providerCode }),
      ...(failureCause ? { failureCause } : {}),
    });
  };

  const settleSelectionInvalidated = async (attempt: Attempt): Promise<void> => {
    if (!owns(attempt) || deps.isSelectionCurrent()) return;
    attempt.abortController.abort();
    await closeAttempt(attempt, { code: 'replaced', detail: 'voice_provider_not_selected' });
    if (current !== attempt || attempt.terminalSettled) return;
    if (attempt.reconnecting) {
      attempt.reconnecting = false;
      deps.machine.reconnecting?.({
        controlSessionId: attempt.controlSessionId,
        attemptId: attempt.id,
        active: false,
        retryAvailable: false,
      });
    }
    settleDisconnected(attempt, 'voice_provider_not_selected');
  };

  const reconnect = (
    attempt: Attempt,
    reason: 'reconnect' | 'auth_refresh',
  ): Promise<void> => {
    if (!owns(attempt) || attempt.terminalSettled) return Promise.resolve();
    if (attempt.reconnectPromise) return attempt.reconnectPromise;
    if (attempt.activeToolResponseIds.size > 0) {
      return settleReconnectFailure(attempt, 'voice_tool_result_delivery_unrecoverable');
    }

    const reconnectPromise = (async () => {
    attempt.reconnecting = true;
    invalidatePendingReadout(attempt);
    void attempt.heldInput?.cancel().catch(() => undefined);
    const previousConnection = attempt.connection;
    try {
      if (reason === 'auth_refresh') {
        let refreshed = false;
        try {
          refreshed = await deps.adapter.refreshAuth?.(attempt.abortController.signal) ?? false;
        } catch {
          refreshed = false;
        }
        if (!owns(attempt)) return;
        if (!refreshed) {
          await settleReconnectFailure(attempt, 'voice_auth_refresh_failed');
          return;
        }
      }

      for (let reconnectAttempt = 1; owns(attempt); reconnectAttempt += 1) {
        const backoffAbortController = new AbortController();
        const abortBackoff = () => backoffAbortController.abort();
        if (attempt.abortController.signal.aborted) {
          abortBackoff();
        } else {
          attempt.abortController.signal.addEventListener('abort', abortBackoff, { once: true });
        }
        attempt.pendingReconnectBackoffAbortController = backoffAbortController;
        deps.machine.reconnecting?.({
          controlSessionId: attempt.controlSessionId,
          attemptId: attempt.id,
          active: true,
          retryAvailable: true,
        });
        try {
          if (reconnectAttempt === 1 && previousConnection) {
            clearInputOrigins(attempt);
            if (attempt.connection === previousConnection) attempt.connection = null;
            await previousConnection.close({ code: 'remote_close' }).catch(() => {});
            await endProviderSession(attempt, 'reconnect');
          }
          await waitBeforeReconnect(reconnectAttempt, backoffAbortController.signal);
        } finally {
          attempt.abortController.signal.removeEventListener('abort', abortBackoff);
          if (attempt.pendingReconnectBackoffAbortController === backoffAbortController) {
            attempt.pendingReconnectBackoffAbortController = null;
          }
        }
        if (!owns(attempt)) return;
        if (!deps.isSelectionCurrent()) {
          await settleSelectionInvalidated(attempt);
          return;
        }
        deps.machine.connecting({ controlSessionId: attempt.controlSessionId, attemptId: attempt.id });
        let preparation: VoiceRealtimePreparation;
        try {
          preparation = await deps.adapter.prepare({
            controlSessionId: attempt.controlSessionId,
            attemptId: attempt.id,
            reason,
            request: attempt.request,
            signal: attempt.abortController.signal,
          });
        } catch {
          if (!owns(attempt)) return;
          continue;
        }
        if (!owns(attempt)) return;
        if (!deps.isSelectionCurrent()) {
          await settleSelectionInvalidated(attempt);
          return;
        }
        if (preparation.kind === 'declined') {
          await settleReconnectFailure(
            attempt,
            normalizeVoiceRuntimeFailureCode(preparation.code),
            undefined,
            preparation.failureCause,
          );
          return;
        }
        if (preparation.kind === 'aborted') {
          return;
        }
        recordPreparedSessionPolicy(attempt, preparation);

        let nextConnection: VoiceRealtimeConnection;
        try {
          nextConnection = await deps.createConnection(
            preparation.session,
            attempt.id,
            attempt.abortController.signal,
            reason,
          );
        } catch {
          if (!owns(attempt)) return;
          continue;
        }
        if (!owns(attempt)) {
          await nextConnection.close({ code: 'aborted' }).catch(() => {});
          return;
        }
        if (!deps.isSelectionCurrent()) {
          await nextConnection.close({ code: 'aborted' }).catch(() => {});
          await settleSelectionInvalidated(attempt);
          return;
        }
        attempt.connection = nextConnection;
        attempt.closePromise = null;
        if (
          attempt.outputFocusState !== 'active'
          && applyOutputFocusState(attempt, nextConnection) === 'unsupported'
        ) {
          await settleReconnectFailure(attempt, 'voice_output_focus_unsupported');
          return;
        }
        try {
          await awaitConnectionReady(nextConnection.connect(attempt.abortController.signal));
          if (!owns(attempt) || attempt.connection !== nextConnection) {
            await nextConnection.close({ code: 'aborted' }).catch(() => {});
            return;
          }
          await awaitConnectionReady(Promise.resolve(deps.onConnectionReady?.({
            controlSessionId: attempt.controlSessionId,
            attemptId: attempt.id,
            reason,
            request: attempt.request,
            session: preparation.session,
            connection: nextConnection,
            signal: attempt.abortController.signal,
          })));
        } catch (error) {
          await nextConnection.close({ code: 'error' }).catch(() => {});
          if (!owns(attempt)) return;
          const code = readSafeVoiceRuntimeFailureCode(error);
          // A connection that could not be established is retried with the same backoff; only typed refusals end it.
          if (code && code !== 'voice_connection_failed') {
            const { failureCause } = readSafeVoiceRuntimeFailureFacts(error);
            await settleReconnectFailure(attempt, code, undefined, failureCause);
            return;
          }
          continue;
        }
        if (!owns(attempt)) {
          await nextConnection.close({ code: 'aborted' }).catch(() => {});
          return;
        }
        if (!deps.isSelectionCurrent()) {
          await settleSelectionInvalidated(attempt);
          return;
        }
        const providerSessionId = nextConnection.currentProviderSessionId();
        if (providerSessionId) {
          await bindProviderSessionIdentity(attempt, nextConnection, providerSessionId);
          if (!owns(attempt) || attempt.connection !== nextConnection) return;
          if (!deps.isSelectionCurrent()) {
            await settleSelectionInvalidated(attempt);
            return;
          }
        }
        deps.machine.connected({ controlSessionId: attempt.controlSessionId, attemptId: attempt.id });
        if (!owns(attempt) || attempt.connection !== nextConnection) return;
        if (!deps.isSelectionCurrent()) {
          await settleSelectionInvalidated(attempt);
          return;
        }
        if (!attempt.toolBarrier) createToolBarrier(attempt);
        attempt.reconnecting = false;
        const connectionId = ++attempt.connectionSequence;
        fireAndForget(pumpControlEvents(attempt, nextConnection, connectionId), { tag: 'VoiceConversation.controlEvents' });
        fireAndForget(pumpTransportEvents(attempt, nextConnection), { tag: 'VoiceConversation.transportEvents' });
        return;
      }
    } finally {
      if (current === attempt) {
        attempt.reconnecting = false;
        deps.machine.reconnecting?.({
          controlSessionId: attempt.controlSessionId,
          attemptId: attempt.id,
          active: false,
          retryAvailable: false,
        });
      }
    }
    })();
    attempt.reconnectPromise = reconnectPromise;
    const clearReconnectPromise = (): void => {
      if (attempt.reconnectPromise === reconnectPromise) {
        attempt.reconnectPromise = null;
      }
    };
    void reconnectPromise.then(clearReconnectPromise, clearReconnectPromise);
    return reconnectPromise;
  };

  const pumpControlEvents = async (
    attempt: Attempt,
    connection: VoiceRealtimeConnection = attempt.connection!,
    connectionId = attempt.connectionSequence,
  ): Promise<void> => {
    if (!connection) return;
    let speech: Readonly<{ privacy: AbortSignal; itemId?: string; personTurnSeq?: number }> | undefined;
    const privateAudioItems = new Set<string>();
    try {
      for await (const control of connection.controlEvents(attempt.abortController.signal)) {
        if (!owns(attempt) || attempt.connection !== connection) return;
        // A still-owned attempt whose selection went stale must end, not be
        // abandoned. Returning here used to leave a WebRTC conversation alive on
        // its media tracks — still heard, still hearing — while transcripts,
        // tool calls, and turn edges stopped forever with nothing recorded.
        if (!deps.isSelectionCurrent()) {
          await settleSelectionInvalidated(attempt);
          return;
        }
        const events = deps.adapter.decodeControl(control);
        for (const event of events) {
          if (!owns(attempt) || attempt.connection !== connection) return;
          if (!deps.isSelectionCurrent()) {
            await settleSelectionInvalidated(attempt);
            return;
          }
          if (event.type === 'input_speech_started') attempt.personSpeaking = true;
          if (event.type === 'input_speech_stopped' || event.type === 'input_audio_committed') attempt.personSpeaking = false;
          const privacy = readPrivateEntryMediaSignal();
          if (event.type === 'input_speech_started') {
            if (speech?.privacy.aborted && speech.itemId) privateAudioItems.add(speech.itemId);
            speech = {
              privacy,
              itemId: event.itemId,
              personTurnSeq: privacy.aborted ? undefined : attempt.decisionLedger.beginPersonTurn(),
            };
          }
          const userTranscript = event.type === 'transcript' && event.event.role === 'user' ? event.event : null;
          if (userTranscript || event.type === 'input_speech_started' || event.type === 'input_speech_stopped'
            || event.type === 'input_audio_committed' || event.type === 'input_transcript_finished') {
            const itemId = userTranscript?.itemId ?? ('itemId' in event ? event.itemId : undefined);
            const currentSpeech = !speech?.itemId || !itemId || itemId === speech.itemId;
            const privateSpeech = privacy.aborted || (currentSpeech && speech?.privacy.aborted)
              || (itemId !== undefined && privateAudioItems.has(itemId));
            if (userTranscript?.type === 'voice.transcript.final' && currentSpeech) speech = undefined;
            if (privateSpeech) {
              if (itemId !== undefined) privateAudioItems.add(itemId);
              continue;
            }
          }
          if (event.type === 'auth_expired') {
            await reconnect(attempt, 'auth_refresh');
            return;
          }
          if (event.type === 'provider_error') {
            invalidatePendingReadout(attempt);
            attempt.replyAwaited = false;
            // A reply the provider would not begin is not asked for again.
            attempt.pendingResponseInput?.followUp?.noteTold();
            // The provider dropped the speech it was hearing and reports no end for it.
            if (event.code === 'voice_transcription_failed') attempt.personSpeaking = false;
            if (event.terminal) {
              await settleReconnectFailure(attempt, event.code, event.providerCode, event.failureCause);
              return;
            }
            recordVoiceRuntimeFailure(
              deps.adapter.id,
              'provider_error',
              'provider_error',
              event.code,
              undefined,
              event.providerCode,
              event.failureCause,
            );
            await deps.onCanonicalEvent(event, attempt.abortController.signal);
            continue;
          }
          if (event.type === 'input_audio_committed') {
            // Hold to talk may end without a detected stop.
            attempt.silentSince ??= Date.now();
            const input: ResponseInput = {
              origin: 'synthetic',
              audioItemId: event.itemId,
              speechTurnSeq: !speech?.itemId || speech.itemId === event.itemId ? speech?.personTurnSeq : undefined,
            };
            recordResponseInput(attempt, input, true);
            continue;
          }
          if (event.type === 'input_transcript_finished') {
            if (event.itemId === undefined) {
              // The SDK's finished mic callback has no independent response
              // identity. A later host input replaces this conservative fallback.
              const personTurnSeq = speech?.personTurnSeq ?? attempt.decisionLedger.beginPersonTurn();
              speech = undefined;
              deps.onPersonTurnAdmitted?.(attempt.decisionLedger, personTurnSeq);
              const input: ResponseInput = { origin: 'person', personTurnSeq };
              recordResponseInput(attempt, input, true);
            } else {
              // Transcription can finish after response.created. Mutate only
              // the input descriptor bound to that exact committed audio item.
              let input = attempt.pendingResponseInput?.audioItemId === event.itemId
                ? attempt.pendingResponseInput
                : attempt.currentTurnInput?.audioItemId === event.itemId
                  ? attempt.currentTurnInput
                  : null;
              if (!input) {
                for (const candidate of attempt.responseInputs.values()) {
                  if (candidate.audioItemId !== event.itemId) continue;
                  input = candidate;
                  break;
                }
              }
              if (input) {
                input.origin = 'person';
                if (input.personTurnSeq === undefined) {
                  input.personTurnSeq = input.speechTurnSeq ?? attempt.decisionLedger.beginPersonTurn();
                  deps.onPersonTurnAdmitted?.(attempt.decisionLedger, input.personTurnSeq);
                }
              }
            }
            continue;
          }
          if (event.type === 'input_speech_stopped') attempt.silentSince = Date.now();
          if (event.type === 'input_speech_started' || event.type === 'assistant_output_started') attempt.silentSince = null;
          // The end of words that the person spoke over: the silence begins only here.
          if (event.type === 'assistant_output_stopped' && attempt.silentSince !== null) attempt.silentSince = Date.now();
          // A provider that answers by itself owes its reply from here, before it commits the audio.
          if (event.type === 'input_speech_stopped' && !deps.clientRequestsResponses) attempt.replyAwaited = true;
          if ((event.type === 'assistant_output_started' || event.type === 'assistant_output_stopped') && attempt.replySign !== 'response') {
            if (event.type === 'assistant_output_started') attempt.replySign = 'sound';
            attempt.replyAwaited = false;
            // A word said while the turn's tool runs is not its answer yet.
            if (event.type === 'assistant_output_stopped' && attempt.currentTurnInput && !attempt.currentTurnInput.toolsRunning) {
              attempt.currentTurnInput.answered = true;
              releaseAnsweredTurn(attempt);
            }
          }
          if (event.type === 'assistant_output_started' && event.responseId) {
            if (isStopped(attempt, event.responseId)) continue;
            attempt.outputResponseId = event.responseId;
            if (attempt.outputStoppedByPerson) {
              attempt.outputStoppedByPerson = false;
              connection.setOutputFocusState?.(attempt.outputFocusState);
            }
          } else if (event.type === 'assistant_output_started' && attempt.outputStoppedByPerson) {
            continue;
          }
          if (event.type === 'assistant_output_started' && event.responseId) attempt.responseInputs.get(event.responseId)?.followUp?.noteTold();
          if (event.type === 'assistant_output_started') {
            if (attempt.replySign !== 'response') {
              attempt.decisionLedger.markReadoutBegun();
            } else if (attempt.pendingReadoutForReply && (event.responseId === undefined || event.responseId === attempt.replyIdForReadout)) {
              attempt.decisionLedger.markReadoutBegun(attempt.pendingReadoutForReply);
              invalidatePendingReadout(attempt);
            }
          }
          if (event.type === 'response_created') {
            attempt.replySign = 'response';
            attempt.replyAwaited = false;
            attempt.repliesBegun += 1;
            if (attempt.pendingResponseInput?.stopped) {
              readResponseStop(attempt, event.responseId).abort();
              attempt.pendingResponseInput = null;
              attempt.responseRequested = !deps.clientRequestsResponses;
            }
            if (isStopped(attempt, event.responseId)) continue;
            attempt.responseRequested = !deps.clientRequestsResponses;
            attempt.pendingReadoutForReply = attempt.decisionLedger.snapshotPendingReadout();
            attempt.replyIdForReadout = event.responseId;
            if (!attempt.responseInputs.has(event.responseId)) {
              attempt.responseInputs.set(event.responseId, attempt.pendingResponseInput ?? { origin: unattendedTurnOrigin(attempt) });
              attempt.pendingResponseInput = null;
            }
            continue;
          }
          if (event.type === 'response_finished') {
            // Decoder order admits this response's tool batch before retirement.
            const input = attempt.responseInputs.get(event.responseId);
            attempt.responseInputs.delete(event.responseId);
            if (input?.personTurnSeq !== undefined && !input.hasToolCalls) {
              deps.onPersonTurnFinished?.(attempt.decisionLedger, input.personTurnSeq);
            }
            if (isStopped(attempt, event.responseId)) continue;
            // It may have been text alone, gone on to another tool, or failed: it is not asked for again.
            input?.followUp?.noteTold();
            if (attempt.activeToolResponseIds.has(event.responseId)) {
              if (attempt.replyIdForReadout === event.responseId) invalidatePendingReadout(attempt);
            } else if (!isAnswering()) {
              attempt.silentSince = null;
            }
            continue;
          }
          if (event.type === 'transcript') {
            // Speech without words may get no reply at all, and no sign of that either.
            if (userTranscript?.type === 'voice.transcript.final' && !userTranscript.text.trim()
              && userTranscript.itemId === attempt.currentTurnInput?.audioItemId) attempt.replyAwaited = false;
            if (deps.projectTranscript) {
              deps.projectTranscript({
                controlSessionId: attempt.controlSessionId,
                attemptId: attempt.id,
                connectionId,
                event: event.event,
              });
            }
            continue;
          }
          if (event.type === 'tool_calls') {
            const barrier = attempt.toolBarrier;
            if (!barrier) throw new Error('voice_tool_barrier_unavailable');
            const responseId = event.responseId ?? event.calls[0]?.responseId;
            // A stopped reply's calls run nothing, yet the provider waits for their results.
            if (!responseId) continue;
            const unattributedOrigin = attempt.pendingResponseInput?.origin === 'before_person_input'
              ? 'before_person_input' : unattendedTurnOrigin(attempt);
            const attributedInput = event.responseId === undefined
              ? attempt.currentTurnInput
              : attempt.responseInputs.get(event.responseId);
            const turnOrigin = attributedInput?.origin ?? unattributedOrigin;
            // A reply that goes on after a tap may look at what the person shared in that turn, without speaking for them.
            const personTurnSeq = attributedInput?.personTurnSeq;
            if (attributedInput) {
              attributedInput.hasToolCalls = true;
              attributedInput.toolsRunning = (attributedInput.toolsRunning ?? 0) + 1;
              // What was said before this tool was not the answer.
              attributedInput.answered = false;
            }
            attempt.activeToolResponseIds.add(responseId);
            const runBarrier = async () => await barrier.run({
              responseId,
              calls: event.calls,
              signal: attempt.abortController.signal,
              turnOrigin,
              personTurnSeq,
              stopSignal: readResponseStop(attempt, responseId).signal,
            });
            const task = runBarrier().then(async (result) => {
              if (!owns(attempt) || result.status === 'cancelled' || result.status === 'submitted') return;

              await settleReconnectFailure(attempt, 'voice_tool_result_delivery_unrecoverable');
            }).catch(async () => {
              if (owns(attempt)) await settleReconnectFailure(attempt, 'voice_tool_barrier_failed');
            }).finally(() => {
              attempt.activeToolResponseIds.delete(responseId);
              if (attributedInput?.toolsRunning) attributedInput.toolsRunning -= 1;
              attempt.toolTasks.delete(task);
              deps.onTurnActivity?.();
            });
            attempt.toolTasks.add(task);
            continue;
          }
          await deps.onCanonicalEvent(event, attempt.abortController.signal);
        }
        deps.onTurnActivity?.();
      }
      if (owns(attempt) && attempt.connection === connection && connection.state() === 'closed') {
        await reconnect(attempt, 'reconnect');
      }
    } catch (error) {
      if (!owns(attempt) || attempt.connection !== connection) return;
      const failureCode = readSafeVoiceRuntimeFailureCode(error)
        ?? 'voice_control_event_failure';
      if (isRecoverableWebRtcTransportFailure(connection, failureCode)) {
        await reconnect(attempt, 'reconnect');
        return;
      }
      await settleReconnectFailure(attempt, failureCode);
    }
  };

  const pumpTransportEvents = async (
    attempt: Attempt,
    connection: VoiceRealtimeConnection = attempt.connection!,
  ): Promise<void> => {
    if (!connection) return;
    try {
      for await (const event of connection.transportEvents(attempt.abortController.signal)) {
        if (!owns(attempt) || attempt.connection !== connection) return;
        if (!deps.isSelectionCurrent()) {
          await settleSelectionInvalidated(attempt);
          return;
        }
        await deps.onTransportEvent?.(event, attempt.abortController.signal);
        if (!owns(attempt) || attempt.connection !== connection) return;
        if (!deps.isSelectionCurrent()) {
          await settleSelectionInvalidated(attempt);
          return;
        }
        if (event.type === 'session_identity') {
          await bindProviderSessionIdentity(attempt, connection, event.sessionId);
          if (!owns(attempt) || attempt.connection !== connection) return;
          if (!deps.isSelectionCurrent()) {
            await settleSelectionInvalidated(attempt);
            return;
          }
        }
        if (event.type === 'webrtc_ice_state' && event.state === 'failed') {
          if (connection.state() === 'closed') continue;
          await reconnect(attempt, 'reconnect');
          return;
        }
      }
    } catch (error) {
      if (!owns(attempt) || attempt.connection !== connection) return;
      const failureCode = readSafeVoiceRuntimeFailureCode(error)
        ?? 'voice_transport_event_failure';
      if (isRecoverableWebRtcTransportFailure(connection, failureCode)) {
        await reconnect(attempt, 'reconnect');
        return;
      }
      await settleReconnectFailure(attempt, failureCode);
    }
  };

  const start = async (input: Readonly<{
    controlSessionId: string;
    request?: VoiceRealtimeJsonValue;
  }>): Promise<VoiceConversationControllerStartResult> => {
    // A stale registry selection must not acquire microphone/audio resources or
    // supersede the currently owned conversation. Selection is checked again
    // after every asynchronous boundary below because it can change in flight.
    if (!deps.isSelectionCurrent()) {
      return { status: 'declined', code: 'voice_provider_not_selected' };
    }
    const attempt: Attempt = {
      id: ++sequence,
      controlSessionId: input.controlSessionId,
      abortController: new AbortController(),
      connection: null,
      outputFocusState: 'active',
      closePromise: null,
      terminalSettled: false,
      reconnecting: false,
      reconnectPromise: null,
      pendingReconnectBackoffAbortController: null,
      toolBarrier: null,
      activeToolResponseIds: new Set(),
      responseStops: new Map(),
      outputResponseId: null,
      outputStoppedByPerson: false,
      toolTasks: new Set(),
      inputCommitRequired: false,
      heldInputControls: undefined,
      heldInput: null,
      request: input.request ?? null,
      resourcesPrepared: false,
      resourceReleasePromise: null,
      providerSessionId: null,
      providerSessionEndPromise: null,
      providerPreparationReleasePromise: null,
      connectionSequence: 0,
      hasPersonInput: false,
      pendingResponseInput: null,
      responseRequested: !deps.clientRequestsResponses,
      currentTurnInput: null,
      responseInputs: new Map(),
      replyAwaited: false,
      untoldResults: new Set(),
      repliesBegun: 0,
      replySign: null,
      personSpeaking: false,
      silentSince: null,
      decisionLedger: (() => {
        const ledger = createVoiceSpokenDecisionLedger();
        return ledger;
      })(),
      unregisterDecisionLedger: () => {},
      pendingReadoutForReply: null,
      replyIdForReadout: null,
    };
    attempt.unregisterDecisionLedger = registerActiveVoiceDecisionLedger(attempt.decisionLedger);
    const claiming = claimAttemptOwnership(attempt);
    if (claiming) await claiming;

    try {
      if (!owns(attempt)) {
        await closeAttempt(attempt, { code: 'aborted' });
        settleDisconnected(attempt);
        return { status: 'aborted' };
      }
      deps.machine.connecting({ controlSessionId: attempt.controlSessionId, attemptId: attempt.id });
      const providerPreflight = await deps.adapter.preflight?.({
        controlSessionId: attempt.controlSessionId,
        attemptId: attempt.id,
        request: attempt.request,
        signal: attempt.abortController.signal,
      });
      if (!owns(attempt) || !deps.isSelectionCurrent()) {
        await closeAttempt(attempt, { code: 'aborted' });
        settleDisconnected(attempt);
        return { status: 'aborted' };
      }
      if (providerPreflight?.kind === 'aborted') {
        await closeAttempt(attempt, { code: 'aborted' });
        settleDisconnected(attempt);
        return { status: 'aborted' };
      }
      if (providerPreflight?.kind === 'declined') {
        const failureCode = normalizeVoiceRuntimeFailureCode(providerPreflight.code);
        await closeAttempt(attempt, { code: 'error', detail: failureCode });
        settleDisconnected(attempt, failureCode, providerPreflight.failureCause);
        return { status: 'declined', code: failureCode };
      }
      if (deps.resources?.preflight) {
        // Preflight can admit a non-media carrier. Its partial custody must be
        // released if provider preparation declines or Stop interrupts it.
        attempt.resourcesPrepared = true;
        await deps.resources.preflight({
          controlSessionId: attempt.controlSessionId,
          attemptId: attempt.id,
          request: attempt.request,
          signal: attempt.abortController.signal,
        });
      }
      if (!owns(attempt) || !deps.isSelectionCurrent()) {
        await closeAttempt(attempt, { code: 'aborted' });
        settleDisconnected(attempt);
        return { status: 'aborted' };
      }

      // Provider preparation is deliberately pre-media. A selected-source
      // switch, deletion, or revocation before short-lived auth issuance fails
      // here without acquiring the microphone. Successful issuance admits that
      // exact attempt; later source changes apply to the next attempt. Public
      // provider preparation has no media capability; the host supplies
      // microphone/media only to createConnection.
      const preparation = await deps.adapter.prepare({
        controlSessionId: attempt.controlSessionId,
        attemptId: attempt.id,
        reason: 'initial',
        request: attempt.request,
        signal: attempt.abortController.signal,
      });
      if (!owns(attempt) || !deps.isSelectionCurrent()) {
        await closeAttempt(attempt, { code: 'aborted' });
        settleDisconnected(attempt);
        return { status: 'aborted' };
      }
      if (preparation.kind === 'aborted') {
        await closeAttempt(attempt, { code: 'aborted' });
        settleDisconnected(attempt);
        return { status: 'aborted' };
      }
      if (preparation.kind === 'declined') {
        const failureCode = normalizeVoiceRuntimeFailureCode(preparation.code);
        await closeAttempt(attempt, { code: 'error', detail: failureCode });
        settleDisconnected(attempt, failureCode, preparation.failureCause);
        return { status: 'declined', code: failureCode };
      }
      recordPreparedSessionPolicy(attempt, preparation);

      if (deps.resources) {
        attempt.resourcesPrepared = true;
        const resourcePreparation = await deps.resources.prepare({
          controlSessionId: attempt.controlSessionId,
          attemptId: attempt.id,
          request: attempt.request,
          session: preparation.session,
          signal: attempt.abortController.signal,
        });
        if (!owns(attempt) || !deps.isSelectionCurrent()) {
          await closeAttempt(attempt, { code: 'aborted' });
          settleDisconnected(attempt);
          return { status: 'aborted' };
        }
        if (resourcePreparation?.kind === 'declined') {
          const failureCode = normalizeVoiceRuntimeFailureCode(resourcePreparation.code);
          await closeAttempt(attempt, { code: 'error', detail: failureCode });
          settleDisconnected(attempt, failureCode, resourcePreparation.failureCause);
          return { status: 'declined', code: failureCode };
        }
        // Resource owners may project an acquiring-mic state while preparing;
        // restore connecting before opening the provider transport.
        deps.machine.connecting({ controlSessionId: attempt.controlSessionId, attemptId: attempt.id });
      }

      const connection = await deps.createConnection(
        preparation.session,
        attempt.id,
        attempt.abortController.signal,
        'initial',
      );
      attempt.connection = connection;
      if (!owns(attempt) || !deps.isSelectionCurrent()) {
        await closeAttempt(attempt, { code: 'aborted' });
        settleDisconnected(attempt);
        return { status: 'aborted' };
      }

      if (
        attempt.outputFocusState !== 'active'
        && applyOutputFocusState(attempt, connection) === 'unsupported'
      ) {
        throw Object.assign(new Error('voice_output_focus_unsupported'), {
          code: 'voice_output_focus_unsupported',
        });
      }

      await awaitConnectionReady(connection.connect(attempt.abortController.signal));
      if (!owns(attempt) || !deps.isSelectionCurrent()) {
        await closeAttempt(attempt, { code: 'aborted' });
        settleDisconnected(attempt);
        return { status: 'aborted' };
      }
      await awaitConnectionReady(Promise.resolve(deps.onConnectionReady?.({
        controlSessionId: attempt.controlSessionId,
        attemptId: attempt.id,
        reason: 'initial',
        request: attempt.request,
        session: preparation.session,
        connection,
        signal: attempt.abortController.signal,
      })));
      if (!owns(attempt) || !deps.isSelectionCurrent()) {
        await closeAttempt(attempt, { code: 'aborted' });
        settleDisconnected(attempt);
        return { status: 'aborted' };
      }
      const providerSessionId = connection.currentProviderSessionId();
      if (providerSessionId) {
        await bindProviderSessionIdentity(attempt, connection, providerSessionId);
        if (!owns(attempt) || attempt.connection !== connection) {
          return { status: 'aborted' };
        }
        if (!deps.isSelectionCurrent()) {
          await settleSelectionInvalidated(attempt);
          return { status: 'aborted' };
        }
      }
      deps.machine.connected({ controlSessionId: attempt.controlSessionId, attemptId: attempt.id });
      if (!owns(attempt) || attempt.connection !== connection) {
        return { status: 'aborted' };
      }
      if (!deps.isSelectionCurrent()) {
        await settleSelectionInvalidated(attempt);
        return { status: 'aborted' };
      }
      createToolBarrier(attempt);
      const connectionId = ++attempt.connectionSequence;
      fireAndForget(pumpControlEvents(attempt, connection, connectionId), { tag: 'VoiceConversation.controlEvents' });
      fireAndForget(pumpTransportEvents(attempt, connection), { tag: 'VoiceConversation.transportEvents' });
      return { status: 'connected' };
    } catch (error) {
      const aborted = attempt.abortController.signal.aborted || current !== attempt || !deps.isSelectionCurrent();
      const timedOut = !aborted && error instanceof VoiceConnectionReadyTimeoutError;
      const failureCode = timedOut
        ? error.code
        : readSafeVoiceRuntimeFailureCode(error) ?? 'voice_connection_failed';
      const cleanup = closeAttempt(attempt, {
        code: aborted ? 'aborted' : 'error',
        ...(!aborted && failureCode !== 'voice_connection_failed' ? { detail: failureCode } : {}),
      });
      fireAndForget(cleanup, { tag: 'VoiceConversation.startFailureCleanup', logError: false });
      await cleanup.catch(() => undefined);
      if (aborted) {
        settleDisconnected(attempt);
        return { status: 'aborted' };
      }
      if (current === attempt && !attempt.terminalSettled) {
        const { failureCause } = readSafeVoiceRuntimeFailureFacts(error);
        attempt.terminalSettled = true;
        releaseTerminalOwnership(attempt);
        deps.machine.failed({
          controlSessionId: attempt.controlSessionId,
          attemptId: attempt.id,
          code: failureCode,
          diagnosticReason: readSafeVoiceRuntimeFailureDiagnosticReason(error),
          ...(failureCause ? { failureCause } : {}),
        });
      }
      return { status: 'failed', code: failureCode };
    }
  };

  const stop = async (): Promise<void> => {
    const attempt = current;
    if (!attempt) return;
    attempt.abortController.abort();
    if (!attempt.terminalSettled) {
      deps.machine.ending({ controlSessionId: attempt.controlSessionId, attemptId: attempt.id });
    }
    try {
      await closeAttempt(attempt, { code: 'user_stop' });
    } finally {
      // While the device's audio is still held, Stop stays and the next Stop releases it.
      const audioHeld = attempt.resourcesPrepared && !attempt.resourceReleasePromise;
      if (current === attempt && !audioHeld) current = null;
      if (!audioHeld && !attempt.terminalSettled && sequence === attempt.id) {
        attempt.terminalSettled = true;
        deps.machine.disconnected({ controlSessionId: attempt.controlSessionId, attemptId: attempt.id });
      }
    }
  };

  const fail = async (code: string): Promise<void> => {
    const attempt = current;
    if (!attempt) return;
    attempt.abortController.abort();
    await closeAttempt(attempt, { code: 'error', detail: code });
    if (current === attempt) current = null;
    if (attempt.terminalSettled || sequence !== attempt.id) return;
    attempt.terminalSettled = true;
    deps.machine.failed({
      controlSessionId: attempt.controlSessionId,
      attemptId: attempt.id,
      code,
    });
  };

  const performTurnControl = async (
    action: VoiceTurnControlAction,
    payload?: VoiceRealtimeJsonValue,
    heldInput?: VoiceHeldInput,
  ): Promise<Readonly<{ status: 'sent' }> | Readonly<{
    status: 'unavailable';
    code: 'voice_turn_action_unsupported' | 'voice_connection_not_open';
  }>> => {
    const attempt = current;
    if (action === 'commit_input' && attempt?.heldInput && attempt.heldInput !== heldInput) {
      return { status: 'unavailable', code: 'voice_turn_action_unsupported' };
    }
    const availability = resolveVoiceTurnControlAction(
      action === 'commit_input'
        ? { ...deps.adapter.turnControls, commitInput: attempt?.inputCommitRequired === true || heldInput !== undefined }
        : deps.adapter.turnControls,
      action,
    );
    if (availability.status === 'unavailable') return availability;
    if (!attempt?.connection || !owns(attempt) || attempt.connection.state() !== 'open') {
      return { status: 'unavailable', code: 'voice_connection_not_open' };
    }
    const encoded = deps.adapter.encodeTurnControl(action, payload);
    if (encoded === null) return { status: 'unavailable', code: 'voice_turn_action_unsupported' };
    if (action === 'cancel_response' || action === 'truncate_playback') {
      invalidatePendingReadout(attempt);
    }
    const connection = attempt.connection;
    await connection.sendControl(encoded);
    // Discarded speech never gets its own end from the provider.
    if (action === 'clear_input') attempt.personSpeaking = false;
    if (action === 'commit_input') {
      const ownsConnection = () => owns(attempt) && deps.isSelectionCurrent()
        && attempt.connection === connection && connection.state() === 'open';
      if (!ownsConnection()) return { status: 'unavailable', code: 'voice_connection_not_open' };
      if (!await deps.onInputCommitted?.(connection, attempt.abortController.signal)) {
        noteResponseRequested();
        for (const event of deps.adapter.encodePostInputCommitControls?.() ?? []) {
          if (!ownsConnection()) return { status: 'unavailable', code: 'voice_connection_not_open' };
          await connection.sendControl(event);
        }
      }
      if (!ownsConnection()) return { status: 'unavailable', code: 'voice_connection_not_open' };
    }
    return { status: 'sent' };
  };

  const sendClientControl = async (
    event: VoiceRealtimeJsonValue,
    input?: Readonly<{ turnOrigin: SpokenActionTurnOrigin; continuation?: boolean; opensResponse?: boolean; personTurnSeq?: number; followUp?: VoiceToolFollowUp; resumesPersonTurn?: boolean }>,
  ): Promise<Readonly<{ status: 'sent' }> | Readonly<{
    status: 'unavailable';
    code: 'voice_connection_not_open';
  }>> => {
    const attempt = current;
    const connection = attempt?.connection;
    if (!attempt || !connection || !owns(attempt) || connection.state() !== 'open') {
      return { status: 'unavailable', code: 'voice_connection_not_open' };
    }
    if (input) {
      // A continuation keeps its opening response's origin and turn sequence
      // unless the person has asked for something newer since,
      // and never grants a new person turn proof.
      // A resumed turn had already ended, so what it may look at is admitted again. The
      // host opened that reply, so nothing in it counts as the person's own yes.
      const resumed = input.resumesPersonTurn ? attempt.decisionLedger.currentPersonTurnSeq() || undefined : undefined;
      const fromPerson = input.turnOrigin === 'person';
      const personTurnSeq = resumed ?? (input.continuation
        ? input.personTurnSeq ?? (fromPerson ? attempt.currentTurnInput?.personTurnSeq : undefined)
        : fromPerson ? attempt.decisionLedger.beginPersonTurn() : undefined);
      if (personTurnSeq !== undefined && !input.continuation) deps.onPersonTurnAdmitted?.(attempt.decisionLedger, personTurnSeq);
      recordResponseInput(attempt, { origin: input.turnOrigin, ...(personTurnSeq !== undefined ? { personTurnSeq } : {}) },
        input.opensResponse !== false, input.continuation);
      // A provider that never shows which reply is which can't say that this one was heard.
      if (attempt.replySign !== 'response') input.followUp?.noteTold();
      else if (input.followUp && attempt.pendingResponseInput) attempt.pendingResponseInput.followUp = input.followUp;
    }
    await connection.sendControl(event);
    return { status: 'sent' };
  };

  const noteSyntheticResponseRequested = (attemptId: number): void => {
    const attempt = current;
    if (!attempt || attempt.id !== attemptId || !owns(attempt)) return;
    recordResponseInput(attempt, { origin: 'synthetic' }, true);
  };

  const noteResponseRequested = (): void => {
    if (!current || !owns(current)) return;
    current.responseRequested = true;
    current.replyAwaited = true;
  };

  const captureFollowUp = (responseId: string): VoiceToolFollowUp => {
    const attempt = current;
    const besideAnother = [...attempt?.responseInputs.keys() ?? []].some(id => id !== responseId);
    const begun = attempt?.repliesBegun;
    const followUp: VoiceToolFollowUp = Object.freeze({
      isUntold: () => !!attempt && owns(attempt) && attempt.untoldResults.has(followUp),
      isOvertaken: () => besideAnother || attempt?.repliesBegun !== begun,
      noteTold: () => { attempt?.untoldResults.delete(followUp); },
    });
    attempt?.untoldResults.add(followUp);
    return followUp;
  };

  const isAnswerOwed = (): boolean => {
    const attempt = current;
    return !!attempt && (attempt.untoldResults.size > 0 || [...attempt.responseInputs].some(([id, input]) =>
      input.personTurnSeq !== undefined && !input.hasToolCalls && id !== attempt.outputResponseId && !isStopped(attempt, id)));
  };

  const takeBackOpenReply = (): boolean => {
    const attempt = current;
    if (!attempt || !owns(attempt)) return false;
    const open = [...attempt.responseInputs.keys()].filter(id => !isStopped(attempt, id));
    for (const id of open) {
      // Only Stop ends work that has begun.
      if (attempt.activeToolResponseIds.has(id)) continue;
      readResponseStop(attempt, id).abort();
      // It answered nothing, so its end does not end the person's turn.
      attempt.responseInputs.delete(id);
    }
    const taken = open.length > 0 || attempt.responseRequested;
    // The reply that takes its place is asked for next; nothing goes in between.
    if (taken) attempt.replyAwaited = true;
    return taken;
  };

  const stopActiveResponse = ({ replyOnly = false }: { replyOnly?: boolean } = {}): void => {
    const attempt = current;
    if (!attempt || !owns(attempt)) return;
    if (!replyOnly) {
      attempt.untoldResults.clear();
      for (const id of attempt.activeToolResponseIds) readResponseStop(attempt, id).abort();
    }
    const stopReply = (id: string) => {
      if (!replyOnly || !attempt.activeToolResponseIds.has(id)) readResponseStop(attempt, id).abort();
    };
    for (const id of attempt.responseInputs.keys()) stopReply(id);
    if (attempt.outputResponseId) stopReply(attempt.outputResponseId);
    if (attempt.responseRequested) {
      // Speech stop can request a response before the provider identifies its input.
      if (deps.clientRequestsResponses) attempt.pendingResponseInput ??= { origin: unattendedTurnOrigin(attempt) };
      if (attempt.pendingResponseInput) attempt.pendingResponseInput.stopped = true;
    }
    if (attempt.connection?.kind === 'webrtc' && (attempt.outputResponseId || attempt.pendingResponseInput?.stopped)) {
      attempt.outputStoppedByPerson = true;
      attempt.connection.setOutputFocusState?.('suspended');
    }
    const personTurnSeq = attempt.currentTurnInput?.personTurnSeq;
    if (personTurnSeq !== undefined && (!replyOnly || attempt.activeToolResponseIds.size === 0)) {
      deps.onPersonTurnFinished?.(attempt.decisionLedger, personTurnSeq);
    }
    invalidatePendingReadout(attempt);
  };

  const getActiveControlSessionId = (): string | null => {
    const attempt = current;
    return attempt && owns(attempt) && attempt.connection?.state() === 'open'
      ? attempt.controlSessionId
      : null;
  };

  const isAnswering = (): boolean => {
    const attempt = current;
    if (!attempt) return false;
    return (attempt.replyAwaited && !!attempt.replySign && !attempt.pendingResponseInput?.stopped)
      || [...attempt.responseInputs.keys(), ...attempt.activeToolResponseIds].some(id => !isStopped(attempt, id));
  };

  const isTurnQuiet = (inputClosed = false, followUpTo?: string): boolean => {
    const attempt = current;
    return !!attempt && getActiveControlSessionId() !== null && !attempt.reconnecting && !attempt.heldInput
      && (inputClosed || !attempt.personSpeaking) && !(attempt.replyAwaited && attempt.replySign)
      && [...attempt.responseInputs.keys()].every(id => id === followUpTo)
      && (followUpTo !== undefined || attempt.activeToolResponseIds.size === 0);
  };

  const canCommitInput = (): boolean => {
    const attempt = current;
    return attempt?.inputCommitRequired === true && owns(attempt) && attempt.connection?.state() === 'open';
  };

  const canHoldToTalk = (): boolean => (canCommitInput()
    || (current?.heldInputControls !== undefined && owns(current) && current.connection?.state() === 'open'))
    && current?.reconnecting !== true
    && deps.isSelectionCurrent()
    && deps.holdCapture !== undefined
    && deps.adapter.turnControls.clearInput
    && deps.adapter.encodeTurnControl('clear_input') !== null
    && (deps.adapter.encodePostInputCommitControls?.().length ?? 0) > 0;

  const beginHoldToTalk = (): VoiceHeldInput | null => {
    const attempt = current;
    const capture = deps.holdCapture;
    if (!attempt?.connection || !capture || !canHoldToTalk() || attempt.heldInput) return null;
    const connection = attempt.connection;
    const isCurrent = () => owns(attempt) && deps.isSelectionCurrent()
      && attempt.connection === connection && connection.state() === 'open';
    let finishing: Promise<void> | null = null;
    let settled = false;
    let opened = false;
    const setOpen = (open: boolean | null) => capture.setOpen({
      controlSessionId: attempt.controlSessionId, attemptId: attempt.id, open,
    });
    const turnControls = attempt.heldInputControls;
    let turnHeld = false;
    const ready = (async () => {
      await setOpen(false);
      if (settled || !isCurrent()) return false;
      for (const event of turnControls?.begin ?? []) {
        turnHeld = true;
        await connection.sendControl(event);
        if (settled || !isCurrent()) return false;
      }
      await performTurnControl('clear_input');
      if (settled || !isCurrent()) return false;
      opened = true;
      await setOpen(true);
      return !settled && isCurrent();
    })();
    const finish = (commit: boolean): Promise<void> => {
      if (finishing) return finishing;
      settled = true;
      finishing = (async () => {
        try {
          let admitted = false;
          try { admitted = await ready; }
          finally { if (opened) await setOpen(false); }
          if (!opened || !isCurrent()) return;
          await performTurnControl(commit && admitted ? 'commit_input' : 'clear_input', undefined, hold);
        } finally {
          try {
            // Hands-free turns return before the capture's own mute policy does.
            for (const event of turnHeld && isCurrent() ? turnControls?.end ?? [] : []) await connection.sendControl(event);
          } finally {
            try { await setOpen(null); }
            finally {
              if (attempt.heldInput === hold) attempt.heldInput = null;
              deps.onTurnActivity?.();
            }
          }
        }
      })();
      return finishing;
    };
    const hold: VoiceHeldInput = Object.freeze({ ready, release: () => finish(true), cancel: () => finish(false) });
    attempt.heldInput = hold;
    // Retiring the attempt makes every late gesture inert; resource teardown
    // remains the capture owner's responsibility even if admission is pending.
    void ready.catch(() => { void hold.cancel().catch(() => undefined); });
    return hold;
  };

  const getOwnedControlSessionId = (): string | null => {
    const attempt = current;
    return attempt && owns(attempt) ? attempt.controlSessionId : null;
  };

  const getOwnedAttemptId = (): number | null => {
    const attempt = current;
    return attempt && owns(attempt) ? attempt.id : null;
  };

  const requestReconnect = async (): Promise<boolean> => {
    const attempt = current;
    if (!attempt || !owns(attempt) || attempt.terminalSettled) return false;
    if (attempt.reconnecting) {
      attempt.pendingReconnectBackoffAbortController?.abort();
      await attempt.reconnectPromise;
      return owns(attempt) && attempt.connection?.state() === 'open';
    }
    await reconnect(attempt, 'reconnect');
    return owns(attempt) && attempt.connection?.state() === 'open';
  };

  const beginOutputInterruptionCandidate = (): VoicePlaybackInterruptionMode => {
    const attempt = current;
    if (!attempt?.connection || !owns(attempt) || attempt.connection.state() !== 'open') {
      return 'unsupported';
    }
    return attempt.connection.beginOutputInterruptionCandidate();
  };

  const playbackCursorMs = (): number | null => {
    const attempt = current;
    if (!attempt?.connection || !owns(attempt) || attempt.connection.state() !== 'open') return null;
    return attempt.connection.playbackCursorMs();
  };

  const resolveOutputInterruptionCandidate = (
    resolution: VoicePlaybackInterruptionResolution,
  ): void => {
    const attempt = current;
    if (!attempt?.connection || !owns(attempt) || attempt.connection.state() !== 'open') return;
    attempt.connection.resolveOutputInterruptionCandidate(resolution);
  };

  const setOutputFocusState = (
    state: VoiceOutputFocusState,
  ): VoiceOutputFocusApplication => {
    const attempt = current;
    if (!attempt || !owns(attempt)) return 'unsupported';
    attempt.outputFocusState = state;
    if (!attempt.connection) return 'applied';
    return attempt.connection.setOutputFocusState?.(attempt.outputStoppedByPerson ? 'suspended' : state)
      ?? (state === 'active' ? 'applied' : 'unsupported');
  };

  return Object.freeze({
    start,
    stop,
    stopActiveResponse,
    isResponseStopped: responseId => !!current && isStopped(current, responseId),
    fail,
    performTurnControl,
    sendClientControl,
    noteSyntheticResponseRequested,
    noteResponseRequested,
    takeBackOpenReply,
    getActiveControlSessionId,
    isTurnQuiet,
    captureFollowUp,
    isAnswerOwed,
    isAnswering,
    silentSince: () => current?.silentSince ?? null,
    canCommitInput,
    canHoldToTalk,
    beginHoldToTalk,
    cancelHoldToTalk: async () => { await current?.heldInput?.cancel(); },
    getOwnedControlSessionId,
    getOwnedAttemptId,
    requestReconnect,
    playbackCursorMs,
    beginOutputInterruptionCandidate,
    resolveOutputInterruptionCandidate,
    setOutputFocusState,
  });
}
