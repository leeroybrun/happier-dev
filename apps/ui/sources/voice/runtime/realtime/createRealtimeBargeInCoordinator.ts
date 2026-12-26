import {
  DEFAULT_ADAPTIVE_INTERRUPTION_IGNORED_PHRASES,
  isInProtectedSpeechHead,
  resolveBackchannelDecision,
  resolveDirectedVoicePlaybackControl,
  type DirectedVoicePlaybackControl,
} from '@/voice/runtime/input/resolveBackchannelDecision';
import type {
  VoicePlaybackInterruptionMode,
  VoicePlaybackInterruptionResolution,
} from '@/voice/runtime/playback/VoicePlaybackController';
import { VOICE_RUNTIME_CONFIG_DEFAULTS } from '@/voice/runtime/voiceRuntimeConfigDefaults';
import type { VoiceInterruptionPolicy } from '@/voice/session/types';

type TranscriptEvent = Readonly<{
  role: 'user' | 'assistant';
  finalAtSpeechEndpoint?: boolean;
  type: string;
  text: string;
  itemId?: string;
  assistantEntryId?: string | null;
}>;

type InterruptedPlayback = Readonly<{ itemId: string; playedMs: number }>;
type PlaybackControlHook = (playback?: InterruptedPlayback) => Promise<void>;

const backchannelConfig = { ignoredPhrases: DEFAULT_ADAPTIVE_INTERRUPTION_IGNORED_PHRASES };

type Deps = Readonly<{
  beginOutputInterruptionCandidate(): VoicePlaybackInterruptionMode;
  resolveOutputInterruptionCandidate(resolution: VoicePlaybackInterruptionResolution): void;
  readPlaybackCursorMs?(): number | null;
  onConfirmedInterruption?(input: Readonly<{
    controlSessionId: string;
    playedMs: number;
    assistantEntryId: string | null;
  }>): void;
  interrupt: PlaybackControlHook;
  onStop?(playback?: InterruptedPlayback, outputAlreadyInterrupted?: boolean): Promise<void>;
  onPause?: PlaybackControlHook;
  onTakeOver?: PlaybackControlHook;
  onContinue?: PlaybackControlHook;
  onHangUp?: PlaybackControlHook;
  onStopWatching?: PlaybackControlHook;
  onStopSharing?: PlaybackControlHook;
  continueAfterConfirmedSpeech?(): Promise<void>;
  /** Gives up a reply still being made that nobody has heard. False when there is none. */
  takeBackOpenReply?(): boolean;
  transitionToSpeaking(controlSessionId: string): void;
  transitionToConnected(controlSessionId: string): void;
  getControlSessionId(): string | null;
  getInterruptionPolicy(): VoiceInterruptionPolicy;
  onInterruptError?(error: unknown): void;
  now?: () => number;
  candidateMaxMs?: number;
  speechConfirmMs?: number;
  setTimer?: (task: () => void, waitMs: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}>;

/**
 * Provider-neutral owner of realtime speech/output edges and provisional
 * interruption. Provider adapters only translate their wire events; this
 * coordinator decides whether a user utterance is substantive before the
 * response is destructively cancelled.
 */
export function createRealtimeBargeInCoordinator(deps: Deps) {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((task, waitMs) => setTimeout(task, waitMs));
  const clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer));
  const candidateMaxMs = Math.max(1, Math.floor(
    deps.candidateMaxMs ?? VOICE_RUNTIME_CONFIG_DEFAULTS.turnTaking.interruption.candidateMaxMs,
  ));
  const speechConfirmMs = Math.max(1, Math.floor(
    deps.speechConfirmMs ?? VOICE_RUNTIME_CONFIG_DEFAULTS.turnTaking.endpointHysteresis.confirmMs,
  ));
  let outputStartedAtMs: number | null = null;
  let outputStartedAtPlaybackCursorMs: number | null = null;
  let activeAssistantOutputItemId: string | null = null;
  let activeAssistantEntryId: string | null = null;
  let idleReplyRequested = false;
  type Candidate = {
    controlSessionId: string;
    providerSpeechStartedAtMs: number | null;
    assistantOutputStartedAtMs: number;
    speechStoppedAtMs: number | null;
    failSafeTimer: ReturnType<typeof setTimeout> | null;
    confirmTimer: ReturnType<typeof setTimeout> | null;
    playedMs: number | null;
    assistantOutputItemId: string | null;
    assistantEntryId: string | null;
  };
  let candidate: Candidate | null = null;
  /** Speech that began in silence, until it ends or a reply starts over it. */
  let idleSpeech: { startedAtMs: number; itemId?: string | null; stopOnly?: boolean } | null = null;
  /** Speech that ended over a reply which was over before its words arrived. */
  let awaitingWords: Candidate | null = null;
  type ConfirmedTurn = {
    controlSessionId: string;
    speechStopped: boolean;
    outputStopped: boolean;
    interruptSettled: boolean;
    continuationStarted: boolean;
    continuation: (() => Promise<void>) | undefined;
    awaitingProtectedFinal: boolean;
    playedMs: number | null;
    assistantOutputItemId: string | null;
    assistantEntryId: string | null;
    exactInterruptionReported: boolean;
  };
  let confirmedTurn: ConfirmedTurn | null = null;

  const controlHook = (control: DirectedVoicePlaybackControl | null): PlaybackControlHook | undefined => {
    switch (control) {
      case 'stop': return deps.onStop ?? deps.interrupt;
      case 'stop_speaking': return deps.interrupt;
      case 'pause': return deps.onPause;
      case 'take_over': return deps.onTakeOver;
      case 'continue': return deps.onContinue;
      case 'hang_up': return deps.onHangUp;
      case 'stop_watching': return deps.onStopWatching;
      case 'stop_sharing': return deps.onStopSharing;
      default: return undefined;
    }
  };

  const interruptedPlayback = ({ assistantOutputItemId, playedMs }: Candidate | ConfirmedTurn): InterruptedPlayback | undefined =>
    assistantOutputItemId && playedMs !== null ? { itemId: assistantOutputItemId, playedMs: Math.floor(playedMs) } : undefined;

  const clearCandidate = (resolution: VoicePlaybackInterruptionResolution): boolean => {
    const active = candidate;
    if (!active) return false;
    candidate = null;
    if (active.failSafeTimer !== null) clearTimer(active.failSafeTimer);
    if (active.confirmTimer !== null) clearTimer(active.confirmTimer);
    deps.resolveOutputInterruptionCandidate(resolution);
    return true;
  };

  const readPlayedMs = (): number | null => {
    const cursorAtSpeechOnset = deps.readPlaybackCursorMs?.();
    return outputStartedAtPlaybackCursorMs !== null
      && typeof cursorAtSpeechOnset === 'number'
      && Number.isFinite(cursorAtSpeechOnset)
      ? Math.max(0, cursorAtSpeechOnset - outputStartedAtPlaybackCursorMs)
      : null;
  };

  const beginCandidate = (): Candidate | null => {
    const controlSessionId = deps.getControlSessionId();
    if (!controlSessionId || outputStartedAtMs === null) return null;
    if (candidate?.controlSessionId === controlSessionId) return candidate;
    clearCandidate('false_alarm');
    deps.beginOutputInterruptionCandidate();
    candidate = {
      controlSessionId,
      providerSpeechStartedAtMs: null,
      assistantOutputStartedAtMs: outputStartedAtMs,
      speechStoppedAtMs: null,
      failSafeTimer: null,
      confirmTimer: null,
      playedMs: readPlayedMs(),
      assistantOutputItemId: activeAssistantOutputItemId,
      assistantEntryId: activeAssistantEntryId,
    };
    return candidate;
  };

  /** The person's speech and the reply's sound overlap: sustained speech confirms by itself, short speech by its words. */
  const judgeSpeechOverOutput = (speech: Candidate, speechStartedAtMs: number): void => {
    speech.providerSpeechStartedAtMs = speechStartedAtMs;
    speech.failSafeTimer = setTimer(() => {
      if (candidate === speech) clearCandidate('false_alarm');
    }, candidateMaxMs);
    const protectedHead = speechStartedAtMs >= speech.assistantOutputStartedAtMs
      && isInProtectedSpeechHead(speechStartedAtMs - speech.assistantOutputStartedAtMs);
    speech.confirmTimer = setTimer(() => {
      // Sustained speech may stop output while its protected-head transcript is still pending.
      void confirmCandidate(speech, protectedHead ? undefined : deps.continueAfterConfirmedSpeech, {
        awaitingProtectedFinal: protectedHead,
      }).catch((error) => deps.onInterruptError?.(error));
    }, Math.max(0, speechStartedAtMs + speechConfirmMs - now()));
  };

  const isBackchannel = (speech: Candidate, event: TranscriptEvent): boolean => {
    const { providerSpeechStartedAtMs: startedAtMs, assistantOutputStartedAtMs } = speech;
    const speechStoppedAtMs = speech.speechStoppedAtMs ?? (event.finalAtSpeechEndpoint ? now() : null);
    return startedAtMs !== null && resolveBackchannelDecision({
      config: backchannelConfig,
      transcript: event.text,
      durationMs: speechStoppedAtMs === null ? null : Math.max(0, speechStoppedAtMs - startedAtMs),
      // Words begun before the reply was heard don't acknowledge it.
      speaking: startedAtMs < assistantOutputStartedAtMs ? null : { speakingElapsedMs: startedAtMs - assistantOutputStartedAtMs },
    }).isBackchannel;
  };

  const maybeContinueConfirmedTurn = async (expected: ConfirmedTurn): Promise<void> => {
    if (confirmedTurn !== expected || !expected.interruptSettled || expected.awaitingProtectedFinal) return;
    if (!expected.continuation) {
      if (
        expected.speechStopped
        && (expected.assistantOutputItemId === null || expected.assistantEntryId !== null)
      ) {
        confirmedTurn = null;
      }
      return;
    }
    if (!expected.speechStopped || !expected.outputStopped || expected.continuationStarted) return;
    expected.continuationStarted = true;
    try {
      await expected.continuation();
    } catch (error) {
      deps.onInterruptError?.(error);
    } finally {
      if (
        confirmedTurn === expected
        && (
          expected.assistantOutputItemId === null
          || expected.assistantEntryId !== null
        )
      ) {
        confirmedTurn = null;
      }
    }
  };

  const reportLateExactInterruption = (expected: ConfirmedTurn): void => {
    if (
      confirmedTurn !== expected
      || expected.exactInterruptionReported
      || expected.playedMs === null
      || expected.assistantEntryId === null
    ) {
      return;
    }
    expected.exactInterruptionReported = true;
    deps.onConfirmedInterruption?.({
      controlSessionId: expected.controlSessionId,
      playedMs: expected.playedMs,
      assistantEntryId: expected.assistantEntryId,
    });
    if (
      expected.interruptSettled
      && !expected.awaitingProtectedFinal
      && expected.speechStopped
      && (
        !expected.continuation
        || (expected.continuationStarted && expected.outputStopped)
      )
    ) {
      confirmedTurn = null;
    }
  };

  const confirmCandidate = async (
    expected: Candidate,
    continuation: (() => Promise<void>) | undefined,
    options?: Readonly<{ interrupt?: PlaybackControlHook; awaitingProtectedFinal?: boolean }>,
  ): Promise<void> => {
    if (candidate !== expected) return;
    const shouldInterrupt = outputStartedAtMs !== null;
    const confirmed: ConfirmedTurn = {
      controlSessionId: expected.controlSessionId,
      speechStopped: expected.speechStoppedAtMs !== null,
      outputStopped: !shouldInterrupt,
      interruptSettled: false,
      continuationStarted: false,
      continuation,
      awaitingProtectedFinal: options?.awaitingProtectedFinal === true,
      playedMs: expected.playedMs,
      assistantOutputItemId: expected.assistantOutputItemId,
      assistantEntryId: expected.assistantEntryId,
      exactInterruptionReported: expected.assistantEntryId !== null,
    };
    confirmedTurn = confirmed;
    clearCandidate('confirmed');
    if (expected.playedMs !== null) {
      deps.onConfirmedInterruption?.({
        controlSessionId: expected.controlSessionId,
        playedMs: expected.playedMs,
        assistantEntryId: expected.assistantEntryId,
      });
    }
    try {
      if (shouldInterrupt) {
        await (options?.interrupt ?? deps.interrupt)(interruptedPlayback(expected));
      }
    } catch (error) {
      if (confirmedTurn === confirmed) confirmedTurn = null;
      deps.onInterruptError?.(error);
      return;
    }
    if (confirmedTurn !== confirmed) return;
    confirmed.interruptSettled = true;
    await maybeContinueConfirmedTurn(confirmed);
  };

  const discardInput = (): void => {
    clearCandidate('false_alarm');
    confirmedTurn = null;
    idleReplyRequested = false;
    idleSpeech = null;
    awaitingWords = null;
  };

  const reset = (): void => {
    discardInput();
    outputStartedAtMs = null;
    outputStartedAtPlaybackCursorMs = null;
    activeAssistantOutputItemId = null;
    activeAssistantEntryId = null;
  };

  return Object.freeze({
    onAssistantOutputStarted(input?: Readonly<{ itemId?: string | null }>): void {
      const controlSessionId = deps.getControlSessionId();
      if (!controlSessionId) return;
      const itemId = typeof input?.itemId === 'string' && input.itemId.trim()
        ? input.itemId.trim()
        : null;
      if (outputStartedAtMs === null) {
        outputStartedAtMs = now();
        const cursor = deps.readPlaybackCursorMs?.();
        outputStartedAtPlaybackCursorMs = typeof cursor === 'number' && Number.isFinite(cursor) && cursor >= 0
          ? cursor
          : null;
        activeAssistantOutputItemId = itemId;
        activeAssistantEntryId = null;
      } else if (activeAssistantOutputItemId === null && itemId !== null) {
        // Some providers announce remote audio before they can name its
        // transcript item. This is the same active output acquiring its exact
        // persistence correlation, not a second output authority.
        activeAssistantOutputItemId = itemId;
        activeAssistantEntryId = null;
        if (candidate) {
          candidate.assistantOutputItemId = itemId;
          candidate.assistantEntryId = null;
        }
      } else if (itemId !== activeAssistantOutputItemId) {
        // Concurrent/overlapping output cannot be attributed to one persisted
        // final. Keep the acoustic lifecycle active but fail identity closed.
        activeAssistantOutputItemId = null;
        activeAssistantEntryId = null;
        if (candidate) {
          candidate.assistantOutputItemId = null;
          candidate.assistantEntryId = null;
        }
      }
      deps.transitionToSpeaking(controlSessionId);
      if (idleSpeech && !idleSpeech.stopOnly && deps.getInterruptionPolicy() === 'client_two_stage') {
        const speech = beginCandidate();
        if (speech) judgeSpeechOverOutput(speech, idleSpeech.startedAtMs);
        idleSpeech = null;
      }
    },
    onAssistantOutputStopped(): void {
      const controlSessionId = deps.getControlSessionId();
      awaitingWords = candidate && candidate.speechStoppedAtMs !== null ? candidate : null;
      clearCandidate('false_alarm');
      outputStartedAtMs = null;
      outputStartedAtPlaybackCursorMs = null;
      activeAssistantOutputItemId = null;
      activeAssistantEntryId = null;
      const confirmed = confirmedTurn;
      if (confirmed && !confirmed.outputStopped) {
        confirmed.outputStopped = true;
        void maybeContinueConfirmedTurn(confirmed);
      }
      if (controlSessionId) deps.transitionToConnected(controlSessionId);
    },
    onLocalSpeechStarted(): void {
      if (deps.getInterruptionPolicy() === 'client_two_stage') beginCandidate();
    },
    onLocalSpeechEnded(): void {
      if (candidate?.providerSpeechStartedAtMs === null) clearCandidate('false_alarm');
    },
    onInputSpeechStarted(input?: Readonly<{ itemId?: string | null }>): InterruptedPlayback | undefined {
      const policy = deps.getInterruptionPolicy();
      idleReplyRequested = false;
      idleSpeech = outputStartedAtMs === null ? { startedAtMs: now(), itemId: input?.itemId } : null;
      if (policy === 'provider_immediate') {
        // The provider already ended this response. Reconcile only the known
        // item and the audio the user heard before the output-stopped edge.
        if (activeAssistantOutputItemId === null) return;
        const playedMs = readPlayedMs();
        return playedMs === null ? undefined : { itemId: activeAssistantOutputItemId, playedMs };
      }
      if (policy !== 'client_two_stage') return;
      // The person's next words are a turn of their own. A cut reply may never get the transcript the last one still waits for.
      if (confirmedTurn?.speechStopped && (confirmedTurn.awaitingProtectedFinal || confirmedTurn.continuationStarted
        || confirmedTurn.interruptSettled && !confirmedTurn.continuation)) confirmedTurn = null;
      awaitingWords = null;
      const speech = beginCandidate();
      if (speech?.providerSpeechStartedAtMs === null) judgeSpeechOverOutput(speech, now());
    },
    onInputSpeechStopped(): void {
      const stopOnly = idleSpeech?.stopOnly;
      idleSpeech = null;
      if (stopOnly) return;
      if (candidate && candidate.providerSpeechStartedAtMs !== null && candidate.speechStoppedAtMs === null) {
        candidate.speechStoppedAtMs = now();
        if (candidate.confirmTimer !== null) {
          clearTimer(candidate.confirmTimer);
          candidate.confirmTimer = null;
        }
        return;
      }
      const confirmed = confirmedTurn;
      if (confirmed) {
        if (confirmed.speechStopped) return;
        confirmed.speechStopped = true;
        void maybeContinueConfirmedTurn(confirmed);
        return;
      }
      if (candidate || outputStartedAtMs !== null || !deps.continueAfterConfirmedSpeech) return;
      idleReplyRequested = true;
      // The person went on before the last reply was heard. A provider makes one at a time, so the next takes its place.
      const reply = deps.takeBackOpenReply?.()
        ? deps.interrupt().then(deps.continueAfterConfirmedSpeech)
        : deps.continueAfterConfirmedSpeech();
      void reply.catch((error) => deps.onInterruptError?.(error));
    },
    async onTranscript(event: TranscriptEvent): Promise<void> {
      if (
        event.role === 'assistant'
        && event.type === 'voice.transcript.final'
      ) {
        const assistantEntryId =
          typeof event.assistantEntryId === 'string' && event.assistantEntryId.trim()
            ? event.assistantEntryId.trim()
            : null;
        if (
          activeAssistantOutputItemId !== null
          && event.itemId === activeAssistantOutputItemId
        ) {
          activeAssistantEntryId = assistantEntryId;
          if (candidate?.assistantOutputItemId === activeAssistantOutputItemId) {
            candidate.assistantEntryId = activeAssistantEntryId;
          }
        }
        const confirmed = confirmedTurn;
        if (
          confirmed
          && confirmed.assistantOutputItemId !== null
          && event.itemId === confirmed.assistantOutputItemId
        ) {
          confirmed.assistantEntryId = assistantEntryId;
          reportLateExactInterruption(confirmed);
        }
        return;
      }
      if (event.role !== 'user' || event.type !== 'voice.transcript.final' || !deps.getControlSessionId()) return;
      const active = candidate;
      const confirmed = confirmedTurn;
      const directed = resolveDirectedVoicePlaybackControl(event.text);
      const keepsRequest = directed === 'stop_then_request';
      const control = keepsRequest ? 'stop' : directed;
      const isStop = control === 'stop' || control === 'stop_speaking';
      const hook = controlHook(control);
      const endsSharedWork = control === 'stop_watching' || control === 'stop_sharing';
      const holdsSharedWork = control === 'pause' || control === 'take_over';
      if (hook && !keepsRequest && (isStop || endsSharedWork || holdsSharedWork) && idleSpeech
        && (!idleSpeech.itemId || !event.itemId || idleSpeech.itemId === event.itemId)) {
        idleSpeech.stopOnly = true;
      }
      const cancelIdleReply = idleReplyRequested;
      idleReplyRequested = false;
      const heardLate = awaitingWords;
      awaitingWords = null;
      if (hook && confirmed && !keepsRequest) confirmed.continuation = undefined;

      // "Continue" gives control back; the reply already asked for goes on with the work.
      if (hook && cancelIdleReply && control !== 'continue') {
        // This response already answers the same utterance.
        if (keepsRequest) return;
        const output = active ?? beginCandidate();
        const interrupt = isStop ? hook : deps.interrupt;
        await Promise.all([
          output ? confirmCandidate(output, undefined, { interrupt }) : interrupt(),
          isStop ? undefined : hook(),
        ]);
        return;
      }

      if (hook && (endsSharedWork || control === 'continue')) {
        clearCandidate('false_alarm');
        if (confirmed) {
          confirmed.awaitingProtectedFinal = false;
        }
        await hook();
        if (confirmed) await maybeContinueConfirmedTurn(confirmed);
        return;
      }

      if (confirmed?.awaitingProtectedFinal && !active) {
        if (keepsRequest || (!hook && !resolveBackchannelDecision({
          config: backchannelConfig,
          transcript: event.text,
          speaking: { speakingElapsedMs: null },
        }).isBackchannel)) {
          confirmed.continuation = deps.continueAfterConfirmedSpeech;
        }
        confirmed.awaitingProtectedFinal = false;
        try {
          // The timer already interrupted output. Only a supplied control hook has work left.
          if (control === 'stop') await deps.onStop?.(interruptedPlayback(confirmed), true);
          else if (control !== 'stop_speaking') await hook?.(interruptedPlayback(confirmed));
        } catch (error) {
          deps.onInterruptError?.(error);
        }
        await maybeContinueConfirmedTurn(confirmed);
        return;
      }
      if (hook) {
        if (keepsRequest && confirmed && !active) return; // It already has its continuation.
        const output = active ?? beginCandidate();
        if (holdsSharedWork) {
          const holding = hook();
          await Promise.all([
            holding,
            output ? confirmCandidate(output, undefined) : deps.interrupt(),
          ]);
        } else if (output) {
          await confirmCandidate(output, keepsRequest ? deps.continueAfterConfirmedSpeech : undefined, { interrupt: hook });
        } else if (keepsRequest && heardLate) {
          await deps.onStop?.(interruptedPlayback(heardLate), true);
          await deps.continueAfterConfirmedSpeech?.();
        } else {
          await hook();
        }
        return;
      }
      if (!active && heardLate && !isBackchannel(heardLate, event)) {
        await deps.continueAfterConfirmedSpeech?.().catch((error) => deps.onInterruptError?.(error));
        return;
      }
      if (!active || active.providerSpeechStartedAtMs === null) return;
      if (isBackchannel(active, event)) {
        clearCandidate('false_alarm');
        return;
      }
      await confirmCandidate(active, deps.continueAfterConfirmedSpeech);
    },
    reset,
    discardInput,
  });
}
