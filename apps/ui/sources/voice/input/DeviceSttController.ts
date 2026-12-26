import {
  isPermissionDeniedMicrophoneError,
  rejectRefusedMicrophone,
  requestMicrophonePermission,
  showMicrophonePermissionDeniedAlert,
} from '@/utils/platform/microphonePermissions';
import { VOICE_HANDS_FREE_ENDPOINTING_DEFAULTS } from '@/voice/adapters/local/settings';
import { resolveLocalVoiceAdapterSettings, resolveLocalVoiceRecognitionLanguage } from '@/voice/local/localVoiceSettings';
import { normalizeTurnEndpointPolicy } from '@/voice/runtime/input/TurnEndpointDetector';
import {
  createTurnEndpointController, type TurnEndpointController, type TurnEndpointSignal, } from '@/voice/runtime/input/TurnEndpointController';
import {
  createWebVadController, type WebVadController, } from '@/voice/runtime/input/WebVadController';
import { createVoiceMachineError } from '@/voice/runtime/machine/voiceMachineError';
import { normalizeNonEmptyString } from '@/voice/shared/normalizeNonEmptyString';
import { Platform } from 'react-native';
import type {
  VoiceAudioSessionCoordinator,
  VoiceAudioSessionLease,
} from '@happier-dev/audio-stream-native';
import { getOptionalSharedVoiceAudioSessionCoordinator } from '@/voice/runtime/optionalAudioStreamNative';

import type { SttController, SttStartParams, SttStopResult } from './sttController';
import { readDeviceSpeechRecognitionAvailability } from './deviceSpeechRecognitionAvailability';

type DeviceSttMuteTransition = Readonly<{
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}>;

type DeviceSttHandle = {
  sessionId: string;
  latestInterimText: string;
  finalSegments: string[];
  terminalResult: SttStopResult | null;
  module: any;
  resolveEnd: () => void;
  endPromise: Promise<void>;
  captureEndPromise: Promise<void>;
  resolveCaptureEnd: () => void;
  captureEnded: boolean;
  discardAttempt: Promise<void> | null;
  subscriptions: { remove(): void }[];
  audioStarted: boolean;
  acceptsRecognizerEvents: boolean;
  /** Detaches the D8 abort listener; idempotent and safe after teardown. */
  abortCleanup: () => void;
  recognizerStopRequested: boolean;
  desiredMuted: boolean;
  recognizerState: 'running' | 'stopping_for_mute' | 'muted' | 'stopping';
  startRecognizer: () => void;
  muteTransition: DeviceSttMuteTransition | null;
  audioSessionLease: VoiceAudioSessionLease | null;
  audioSessionReleaseAttempt: Promise<void> | null;
  speechCandidateActive: boolean;
  cleanupAttempt: Promise<void> | null;
};

type DeviceSttStartReservation = {
  cancelled: boolean;
  cancellation: Promise<void>;
  cancel: () => void;
  settled: Promise<void>;
  resolveSettled: () => void;
};

export type DeviceSttController = SttController & Readonly<{
  setMuted(muted: boolean): Promise<void>;
}>;

export type CreateDeviceSttControllerDeps = {
  getSettings: () => any;
  onEndpointSignal?: (signal: TurnEndpointSignal) => void;
  onSpeechCandidateStart?: (input: Readonly<{ sessionId: string; source: 'device_recognizer' }>) => void;
  onSpeechCandidateFalseAlarm?: (input: Readonly<{ sessionId: string; source: 'device_recognizer' }>) => void;
  endpointController?: TurnEndpointController;
  webVadController?: WebVadController;
  getAudioSessionCoordinator?: () => VoiceAudioSessionCoordinator | null;
  /** Stop wait before forcing finalize; defaults to the recognizer end timeout. */
  stopTimeoutMs?: number;
};

const DEFAULT_STOP_TIMEOUT_MS = 5_000;

function safelyNotifyObserver(notify: () => void): void {
  try {
    notify();
  } catch {
    // Observers cannot take ownership of provider state or resource cleanup.
  }
}

/**
 * Refusal stays visible. A browser recognizer can fail to use input the shared mic already
 * acquired; that is speech-engine unavailability. Native provider-managed capture has no
 * host-acquired input, so its audio-capture failure still names a missing microphone.
 */
function resolveRecognizerErrorKind(reason: string, inputAcquired: boolean): 'mic_permission_denied' | 'mic_unavailable' | 'speech_recognition_unavailable' | 'provider_error' {
  if (reason === 'not-allowed') return 'mic_permission_denied';
  if (reason === 'service-not-allowed') return 'speech_recognition_unavailable';
  if (reason === 'audio-capture') return inputAcquired ? 'speech_recognition_unavailable' : 'mic_unavailable';
  return 'provider_error';
}

function isEmptyRecognitionTerminalReason(reason: string): boolean {
  return reason === 'no-speech' || reason === 'speech-timeout';
}

/**
 * Resolve whether to request continuous recognition for this platform/turn.
 *
 * - Web / any DOM runtime: false — Web Speech is single-utterance; turn
 *   continuity is driven by the long-lived {@link WebMicSession} stream + WebVAD
 *   endpointing rather than recognizer-level continuity.
 * - Android < 13 (API 33): false — `SpeechRecognizer` has no reliable continuous
 *   mode; the recognizer auto-stops and hands-free rearm restarts it.
 * - iOS / Android >= 13: true — iOS non-continuous recognition auto-stops after
 *   ~3s of silence, so continuous is requested to let a hands-free turn outlive
 *   natural pauses.
 */
function resolveDeviceContinuousRecognition(args: Readonly<{
  platformOs: string;
  isDomRuntime: boolean;
}>): boolean {
  if (args.isDomRuntime || args.platformOs === 'web') {
    return false;
  }
  if (args.platformOs === 'android') {
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version);
    if (!Number.isFinite(apiLevel) || apiLevel < 33) {
      return false;
    }
  }
  return true;
}

export function createDeviceSttController(deps: CreateDeviceSttControllerDeps): DeviceSttController {
  let handle: DeviceSttHandle | null = null;
  const unretiredCaptures = new Set<DeviceSttHandle>();
  let startReservation: DeviceSttStartReservation | null = null;
  let completedResult: SttStopResult | null = null;

  const isDomRuntime = (): boolean => typeof window !== 'undefined' && typeof document !== 'undefined';
  const normalizeSessionId = (sessionId: string | null | undefined): string | null => normalizeNonEmptyString(sessionId);
  const stopTimeoutMs = typeof deps.stopTimeoutMs === 'number' && deps.stopTimeoutMs >= 0
    ? deps.stopTimeoutMs
    : DEFAULT_STOP_TIMEOUT_MS;

  const settleMuteTransition = (
    target: DeviceSttHandle,
    result: Readonly<{ status: 'resolved' }> | Readonly<{ status: 'rejected'; error: Error }>,
  ): void => {
    const transition = target.muteTransition;
    if (!transition) return;
    target.muteTransition = null;
    clearTimeout(transition.timeout);
    if (result.status === 'resolved') {
      transition.resolve();
    } else {
      transition.reject(result.error);
    }
  };

  const resolveAdapterSettings = () => {
    return resolveLocalVoiceAdapterSettings(deps.getSettings()).config;
  };

  const endpointController = deps.endpointController ?? createTurnEndpointController({
    onSignal: (signal) => {
      safelyNotifyObserver(() => deps.onEndpointSignal?.(signal));
    },
  });
  const webVadController = deps.webVadController ?? createWebVadController({
    onEndpointSignal: signal => endpointController.signalEndpointDetected({ ...signal, source: 'web_vad' }),
  });

  const resolveHandsFreeTurnEndpointPolicy = () => {
    const adapter = resolveAdapterSettings();
    return normalizeTurnEndpointPolicy({
      silenceMs: adapter?.handsFree?.endpointing?.silenceMs ?? VOICE_HANDS_FREE_ENDPOINTING_DEFAULTS.silenceMs,
      minSpeechMs: adapter?.handsFree?.endpointing?.minSpeechMs ?? VOICE_HANDS_FREE_ENDPOINTING_DEFAULTS.minSpeechMs,
    });
  };

  const releaseAudioSessionLease = async (target: DeviceSttHandle): Promise<void> => {
    if (!target.audioSessionLease) return;
    if (target.audioSessionReleaseAttempt) return await target.audioSessionReleaseAttempt;
    const lease = target.audioSessionLease;
    const attempt = lease.release();
    target.audioSessionReleaseAttempt = attempt;
    if (target.audioSessionLease === lease) target.audioSessionLease = null;
    try {
      await attempt;
    } finally {
      if (target.audioSessionReleaseAttempt === attempt) target.audioSessionReleaseAttempt = null;
    }
  };

  const cleanupCaptureOwners = async (target: DeviceSttHandle): Promise<void> => {
    const failures: unknown[] = [];
    try {
      await webVadController.stopSession(target.sessionId);
    } catch (error) {
      failures.push(error);
    }
    try {
      await releaseAudioSessionLease(target);
    } catch (error) {
      failures.push(error);
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) throw new AggregateError(failures, 'Device STT capture-owner cleanup failed.');
  };

  const removeRecognizerSubscriptions = (target: DeviceSttHandle): void => {
    for (const subscription of target.subscriptions.splice(0)) {
      try { subscription.remove(); } catch { /* Advisory listener cleanup. */ }
    }
  };

  const cleanupHandle = async (target: DeviceSttHandle): Promise<void> => {
    if (target.cleanupAttempt) return await target.cleanupAttempt;
    const attempt = (async () => {
      target.acceptsRecognizerEvents = false;
      settleMuteTransition(target, {
        status: 'rejected',
        error: new Error('device_stt_mute_cancelled'),
      });
      endpointController.clearSession(target.sessionId);
      target.abortCleanup();
      if (target.captureEnded) removeRecognizerSubscriptions(target);
      await cleanupCaptureOwners(target);
      if (target.terminalResult) completedResult = target.terminalResult;
      if (handle === target) handle = null;
    })();
    target.cleanupAttempt = attempt;
    try {
      await attempt;
    } catch (error) {
      if (target.cleanupAttempt === attempt) target.cleanupAttempt = null;
      throw error;
    }
  };

  const start = async ({ capturePurpose = 'dictation', micSession, sink, signal }: SttStartParams) => {
    if (signal?.aborted) {
      completedResult = {
        error: createVoiceMachineError({ kind: 'turn_aborted', reason: 'turn_aborted' }),
      };
      return;
    }
    if (handle || startReservation) {
      throw new Error('device_stt_already_started');
    }
    let resolveReservation!: () => void;
    let resolveCancellation!: () => void;
    const reservation: DeviceSttStartReservation = {
      cancelled: false,
      cancellation: new Promise<void>((resolve) => { resolveCancellation = resolve; }),
      cancel: () => {
        if (reservation.cancelled) return;
        reservation.cancelled = true;
        resolveCancellation();
      },
      settled: new Promise<void>((resolve) => { resolveReservation = resolve; }),
      resolveSettled: () => resolveReservation(),
    };
    startReservation = reservation;
    const onSetupAbort = () => {
      reservation.cancel();
    };
    signal?.addEventListener('abort', onSetupAbort, { once: true });
    let permissionDeniedAlertPresented = false;
    const presentPermissionDenied = (canAskAgain = false): void => {
      if (capturePurpose !== 'dictation' || permissionDeniedAlertPresented) return;
      permissionDeniedAlertPresented = true;
      showMicrophonePermissionDeniedAlert(canAskAgain);
    };

    const recordSetupCancellation = () => {
      if (!signal?.aborted) return;
      completedResult = {
        error: createVoiceMachineError({ kind: 'turn_aborted', reason: 'turn_aborted' }),
      };
    };

    const runSetupStage = async <T,>(
      startStage: () => Promise<T>,
      cleanupLateValue?: (value: T) => void | Promise<void>,
    ): Promise<Readonly<{ cancelled: true }> | Readonly<{ cancelled: false; value: T }>> => {
      if (signal?.aborted || reservation.cancelled) {
        return { cancelled: true };
      }

      const operation = startStage();
      const operationOutcome = operation.then(
        (value) => ({ kind: 'resolved' as const, value }),
        (error: unknown) => ({ kind: 'rejected' as const, error }),
      );
      const outcome = await Promise.race([
        operationOutcome,
        reservation.cancellation.then(() => ({ kind: 'cancelled' as const })),
      ]);

      if (outcome.kind === 'cancelled') {
        void operationOutcome.then(async (lateOutcome) => {
          if (lateOutcome.kind === 'resolved' && cleanupLateValue) {
            await cleanupLateValue(lateOutcome.value);
          }
        }).catch(() => {});
        return { cancelled: true };
      }
      if (outcome.kind === 'rejected') {
        throw outcome.error;
      }
      if (signal?.aborted || reservation.cancelled) {
        if (cleanupLateValue) {
          const cleanup = Promise.resolve(cleanupLateValue(outcome.value));
          void cleanup.catch(() => {});
        }
        return { cancelled: true };
      }
      return { cancelled: false, value: outcome.value };
    };

    try {
    if (!micSession) {
      throw new Error('mic_session_required');
    }

    const recognitionModuleStage = await runSetupStage(() => import('expo-speech-recognition'));
    if (recognitionModuleStage.cancelled) {
      recordSetupCancellation();
      return;
    }
    const { ExpoSpeechRecognitionModule } = recognitionModuleStage.value;

    if (readDeviceSpeechRecognitionAvailability(ExpoSpeechRecognitionModule) !== 'available') {
      const unavailableError = createVoiceMachineError({
        kind: 'speech_recognition_unavailable',
        reason: 'device_stt_unavailable',
      });
      completedResult = { error: unavailableError };
      safelyNotifyObserver(() => sink.onError(unavailableError));
      return;
    }

    const microphonePermissionStage = await runSetupStage(requestMicrophonePermission);
    if (microphonePermissionStage.cancelled) {
      recordSetupCancellation();
      return;
    }
    rejectRefusedMicrophone(microphonePermissionStage.value, presentPermissionDenied);

    // `expo-speech-recognition` logs noisy "not supported on web" warnings for this call.
    // Prefer DOM detection over Platform.OS so web builds remain resilient even if Platform.OS is surprising.
    if (Platform.OS !== 'web' && !isDomRuntime()) {
      try {
        const permissionsStage = await runSetupStage(async () => {
          return await ExpoSpeechRecognitionModule.requestPermissionsAsync?.();
        });
        if (permissionsStage.cancelled) {
          recordSetupCancellation();
          return;
        }
        const permissionsResponse = permissionsStage.value;
        if (permissionsResponse && permissionsResponse.granted === false) {
          presentPermissionDenied(permissionsResponse.canAskAgain === true);
          throw new Error('mic_permission_denied');
        }
      } catch (error) {
        if (error instanceof Error && error.message === 'mic_permission_denied') {
          presentPermissionDenied(false);
          throw error;
        }
        if (isPermissionDeniedMicrophoneError(error)) {
          presentPermissionDenied(false);
          throw new Error('mic_permission_denied');
        }
        // Permission request best-effort otherwise.
      }
    }

    endpointController.clearSession();
    const previousVadStopStage = await runSetupStage(() => webVadController.stopSession());
    if (previousVadStopStage.cancelled) {
      recordSetupCancellation();
      return;
    }

    let resolveEnd: null | (() => void) = null;
    const endPromise = new Promise<void>((resolve) => {
      resolveEnd = resolve;
    });

    // Capture a stable session key for guards; the runtime owner correlates the
    // active capture, so the controller keys its own handle off a synthetic id.
    const sessionKey = normalizeSessionId(`device-${Date.now()}-${Math.random()}`) ?? 'device-capture';
    const platformOs = Platform.OS;
    const dom = isDomRuntime();
    const usesProviderManagedNativeCapture = platformOs !== 'web' && !dom;
    let audioSessionLease: VoiceAudioSessionLease | null = null;
    if (usesProviderManagedNativeCapture) {
      const coordinator = (deps.getAudioSessionCoordinator ?? getOptionalSharedVoiceAudioSessionCoordinator)();
      if (!coordinator) {
        const audioSessionUnavailableError = createVoiceMachineError({
          kind: 'provider_error',
          reason: 'device_stt_audio_session_unavailable',
        });
        safelyNotifyObserver(() => sink.onError(audioSessionUnavailableError));
        throw new Error('device_stt_audio_session_unavailable');
      }
      try {
        const audioSessionStage = await runSetupStage(
          () => coordinator.acquire({
            ownerId: `device-stt:${sessionKey}`,
            mode: capturePurpose,
            input: true,
            output: false,
            aec: 'off',
            capture: 'provider_managed_exclusive',
          }),
          (lateLease) => lateLease.release(),
        );
        if (audioSessionStage.cancelled) {
          recordSetupCancellation();
          return;
        }
        audioSessionLease = audioSessionStage.value;
      } catch (error) {
        const audioSessionAcquireError = createVoiceMachineError({
          kind: 'provider_error',
          reason: 'device_stt_audio_session_acquire_failed',
        });
        safelyNotifyObserver(() => sink.onError(audioSessionAcquireError));
        throw error;
      }
    } else {
      // Browser WebVAD and Web Speech share the browser-owned mic session.
      const micStage = await runSetupStage(() => micSession.ensureActive());
      if (micStage.cancelled) {
        recordSetupCancellation();
        return;
      }
    }

    const nextHandle: DeviceSttHandle = {
      sessionId: sessionKey,
      latestInterimText: '',
      finalSegments: [],
      terminalResult: null,
      module: ExpoSpeechRecognitionModule,
      resolveEnd: () => resolveEnd?.(),
      endPromise,
      captureEndPromise: Promise.resolve(),
      resolveCaptureEnd: () => {},
      captureEnded: true,
      discardAttempt: null,
      subscriptions: [],
      audioStarted: false,
      acceptsRecognizerEvents: true,
      abortCleanup: () => {},
      recognizerStopRequested: false,
      desiredMuted: micSession.isMuted(),
      recognizerState: micSession.isMuted() ? 'muted' : 'running',
      startRecognizer: () => {},
      muteTransition: null,
      audioSessionLease,
      audioSessionReleaseAttempt: null,
      speechCandidateActive: false,
      cleanupAttempt: null,
    };

    try {
      endpointController.startSession(sessionKey);
      const handsFreeTurnEndpointPolicy = resolveHandsFreeTurnEndpointPolicy();
      if (platformOs === 'web') {
        const vadStage = await runSetupStage(
          () => webVadController.startSession({
            sessionId: sessionKey,
            minSpeechMs: handsFreeTurnEndpointPolicy.minSpeechMs,
            redemptionMs: handsFreeTurnEndpointPolicy.silenceMs,
            // Drive WebVAD off the canonical capture stream + shared AudioContext so
            // web hands-free runs on one mic acquisition instead of a self-opened one.
            micSession,
          }),
          () => webVadController.stopSession(sessionKey),
        );
        if (vadStage.cancelled) {
          endpointController.clearSession(sessionKey);
          void webVadController.stopSession(sessionKey).catch(() => {});
          nextHandle.resolveEnd();
          recordSetupCancellation();
          return;
        }
      }
      handle = nextHandle;

    const markAudioStarted = () => {
      if (!nextHandle.acceptsRecognizerEvents || handle !== nextHandle || nextHandle.audioStarted) {
        return;
      }
      nextHandle.audioStarted = true;
      safelyNotifyObserver(() => sink.onAudioStarted());
    };

    const stopRecognizerOnce = () => {
      if (nextHandle.recognizerStopRequested) {
        return;
      }
      nextHandle.recognizerStopRequested = true;
      nextHandle.recognizerState = 'stopping';
      try {
        nextHandle.module?.stop?.();
      } catch {
        // ignore
      }
    };

    const markSpeechCandidateStarted = () => {
      endpointController.signalSpeechActivity({ sessionId: sessionKey });
      if (nextHandle.speechCandidateActive) return;
      nextHandle.speechCandidateActive = true;
      safelyNotifyObserver(() => deps.onSpeechCandidateStart?.({
        sessionId: sessionKey,
        source: 'device_recognizer',
      }));
    };

    const resolveSpeechCandidateFalseAlarm = () => {
      if (!nextHandle.speechCandidateActive) return;
      nextHandle.speechCandidateActive = false;
      safelyNotifyObserver(() => deps.onSpeechCandidateFalseAlarm?.({
        sessionId: sessionKey,
        source: 'device_recognizer',
      }));
    };

    const committedTranscript = (): string => nextHandle.finalSegments.join(' ').trim();

    const resolveTerminalResult = (): SttStopResult => {
      const finalText = committedTranscript();
      if (finalText) return { finalText };
      if (nextHandle.latestInterimText) {
        return {
          error: createVoiceMachineError({
            kind: 'provider_error',
            reason: 'device_stt_finalization_failed',
          }),
        };
      }
      if (!nextHandle.recognizerStopRequested) {
        return {
          error: createVoiceMachineError({
            kind: 'provider_error',
            reason: 'device_stt_error',
          }),
        };
      }
      return { finalText: '' };
    };

    const acceptsRecognizerEvent = (): boolean => {
      return nextHandle.acceptsRecognizerEvents && handle === nextHandle;
    };

    const finalizeTranscriptEndpoint = (transcript: string) => {
      safelyNotifyObserver(() => sink.onFinal(transcript));
      safelyNotifyObserver(() => sink.onEndpoint('silence'));
      // A loaded acoustic detector can miss a short utterance that the recognizer finalized.
      safelyNotifyObserver(() => endpointController.signalHeuristicTranscriptFinalized({
        sessionId: sessionKey,
        transcript,
        policy: handsFreeTurnEndpointPolicy,
      }));
    };

    nextHandle.subscriptions.push(
      ExpoSpeechRecognitionModule.addListener('audiostart', () => {
        if (!acceptsRecognizerEvent()) return;
        if (nextHandle.desiredMuted) return;
        markAudioStarted();
      })
    );

    nextHandle.subscriptions.push(
      ExpoSpeechRecognitionModule.addListener('speechstart', () => {
        if (!acceptsRecognizerEvent()) return;
        if (nextHandle.desiredMuted) return;
        markSpeechCandidateStarted();
      })
    );

    nextHandle.subscriptions.push(
      ExpoSpeechRecognitionModule.addListener('nomatch', () => {
        if (!acceptsRecognizerEvent()) return;
        resolveSpeechCandidateFalseAlarm();
      })
    );

    nextHandle.subscriptions.push(
      ExpoSpeechRecognitionModule.addListener('result', (event: any) => {
        if (!acceptsRecognizerEvent()) return;
        const results = Array.isArray(event?.results) ? event.results : [];
        const transcript = typeof results?.[0]?.transcript === 'string' ? results[0].transcript.trim() : '';
        if (nextHandle.desiredMuted) return;
        markAudioStarted();
        if (!transcript) return;
        markSpeechCandidateStarted();

        if (event?.isFinal) {
          nextHandle.finalSegments.push(transcript);
          nextHandle.latestInterimText = '';
          finalizeTranscriptEndpoint(committedTranscript());
        } else {
          nextHandle.latestInterimText = transcript;
          safelyNotifyObserver(() => sink.onPartial(transcript));
        }
      })
    );

    nextHandle.subscriptions.push(
      ExpoSpeechRecognitionModule.addListener('end', () => {
        // Native end follows audio-engine teardown; logical abort can finish
        // earlier. Keep this acknowledgement until physical input retires.
        nextHandle.captureEnded = true;
        nextHandle.resolveCaptureEnd();
        unretiredCaptures.delete(nextHandle);
        if (!acceptsRecognizerEvent()) {
          removeRecognizerSubscriptions(nextHandle);
          return;
        }
        if (nextHandle.recognizerState === 'stopping_for_mute') {
          nextHandle.recognizerState = 'muted';
          settleMuteTransition(nextHandle, { status: 'resolved' });
          return;
        }
        nextHandle.acceptsRecognizerEvents = false;
        let shouldPublishTerminalFailure = false;
        try {
          if (!nextHandle.terminalResult) {
            nextHandle.terminalResult = resolveTerminalResult();
            shouldPublishTerminalFailure = 'error' in nextHandle.terminalResult;
          }
          if (!committedTranscript()) {
            resolveSpeechCandidateFalseAlarm();
          }
        } catch {
          // Observer failures cannot strand the provider-owned native lease.
        } finally {
          void releaseAudioSessionLease(nextHandle).catch(() => {}).then(() => {
            const terminalResult = nextHandle.terminalResult;
            if (!shouldPublishTerminalFailure || !terminalResult || !('error' in terminalResult)) {
              return;
            }
            safelyNotifyObserver(() => sink.onError(terminalResult.error));
          });
          nextHandle.resolveEnd();
        }
      })
    );

    nextHandle.subscriptions.push(
      ExpoSpeechRecognitionModule.addListener('error', (event: any) => {
        if (!acceptsRecognizerEvent()) return;
        if (nextHandle.recognizerState === 'stopping_for_mute') {
          nextHandle.recognizerState = 'muted';
          settleMuteTransition(nextHandle, { status: 'resolved' });
          return;
        }
        nextHandle.acceptsRecognizerEvents = false;
        const reason = normalizeNonEmptyString(event?.error) ?? 'device_stt_error';
        resolveSpeechCandidateFalseAlarm();
        const finalText = committedTranscript();
        const providerError = createVoiceMachineError({
          kind: resolveRecognizerErrorKind(reason, !usesProviderManagedNativeCapture),
          reason,
        });
        // A no-speech/speech-timeout event is only a benign empty result when
        // the product already asked the recognizer to stop. When the provider
        // terminates an otherwise active capture on its own, the Voice owner
        // must receive the failure instead of continuing with a dead recognizer.
        const isExpectedEmptyStop = nextHandle.recognizerStopRequested
          && isEmptyRecognitionTerminalReason(reason);
        const shouldPublishProviderError = !finalText && !isExpectedEmptyStop;
        nextHandle.terminalResult ??= finalText
          ? { finalText }
          : shouldPublishProviderError
            ? { error: providerError }
            : { finalText: '' };
        void cleanupHandle(nextHandle).catch(() => {}).then(() => {
          nextHandle.resolveEnd();
          if (shouldPublishProviderError) {
            safelyNotifyObserver(() => sink.onError(providerError));
          }
        });
      })
    );

    // Honor the D8 abort signal mid-flight. The entry guard only covers
    // pre-start abort; once `ExpoSpeechRecognitionModule.start()` is running,
    // firing the signal must stop the recognizer promptly. Mirrors the
    // AbortController bridge in SherpaStreamingSttController; the listener is
    // detached on stop()/abort so it does not leak on the (possibly long-lived)
    // signal.
    const onAbort = () => {
      if (!acceptsRecognizerEvent()) return;
      nextHandle.acceptsRecognizerEvents = false;
      nextHandle.terminalResult ??= {
        error: createVoiceMachineError({ kind: 'turn_aborted', reason: 'turn_aborted' }),
      };
      resolveSpeechCandidateFalseAlarm();
      stopRecognizerOnce();
      void cleanupHandle(nextHandle).catch(() => {});
      nextHandle.resolveEnd();
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
      nextHandle.abortCleanup = () => {
        try {
          signal.removeEventListener('abort', onAbort);
        } catch {
          // ignore
        }
      };
    }

    // The signal may have aborted during async setup (permissions, exclusive
    // lease acquisition, or web VAD start) before the listener attached above;
    // do not start a recognizer we
    // were already told to abort.
    if (signal?.aborted || reservation.cancelled) {
      nextHandle.acceptsRecognizerEvents = false;
      if (signal?.aborted) {
        nextHandle.terminalResult ??= {
          error: createVoiceMachineError({ kind: 'turn_aborted', reason: 'turn_aborted' }),
        };
      }
      await cleanupHandle(nextHandle);
      nextHandle.resolveEnd();
      return;
    }

    const settings = deps.getSettings();
    const language = resolveLocalVoiceRecognitionLanguage(settings, capturePurpose);

    const recognizerStartOptions = {
      ...(language ? { lang: language } : {}),
      interimResults: true,
      maxAlternatives: 1,
      continuous: resolveDeviceContinuousRecognition({ platformOs, isDomRuntime: dom }),
    } as any;
    const startCapture = () => {
      nextHandle.captureEnded = false;
      nextHandle.captureEndPromise = new Promise<void>(resolve => { nextHandle.resolveCaptureEnd = resolve; });
      unretiredCaptures.add(nextHandle);
      ExpoSpeechRecognitionModule.start(recognizerStartOptions);
    };
    nextHandle.startRecognizer = () => {
      if (
        handle !== nextHandle
        || !nextHandle.acceptsRecognizerEvents
        || nextHandle.desiredMuted
        || nextHandle.recognizerState === 'running'
        || nextHandle.recognizerState === 'stopping_for_mute'
        || nextHandle.recognizerState === 'stopping'
      ) {
        return;
      }
      nextHandle.recognizerStopRequested = false;
      nextHandle.recognizerState = 'running';
      try {
        startCapture();
      } catch (error) {
        nextHandle.recognizerState = 'muted';
        throw error;
      }
    };
    if (!nextHandle.desiredMuted) {
      startCapture();
    }
    } catch (error) {
      const startError = createVoiceMachineError({
        kind: 'provider_error',
        reason: 'device_stt_start_failed',
      });
      safelyNotifyObserver(() => sink.onError(startError));
      nextHandle.resolveEnd();
      try {
        await cleanupHandle(nextHandle);
      } catch (releaseError) {
        throw new AggregateError([error, releaseError], 'Device STT startup and audio-session release both failed.');
      }
      throw error;
    }
    } finally {
      try {
        signal?.removeEventListener('abort', onSetupAbort);
      } catch {
        // ignore
      }
      if (startReservation === reservation) startReservation = null;
      reservation.resolveSettled();
    }
  };

  const stop = async () => {
    const pendingStart = startReservation;
    if (pendingStart) {
      pendingStart.cancel();
      await pendingStart.settled;
    }
    const current = handle;
    if (!current) {
      const result = completedResult ?? { finalText: '' };
      completedResult = null;
      return result;
    }
    if (!current.recognizerStopRequested) {
      current.recognizerStopRequested = true;
      const captureAlreadyStopped = current.recognizerState === 'muted';
      current.recognizerState = 'stopping';
      if (captureAlreadyStopped) current.resolveEnd();
      try {
        if (!captureAlreadyStopped) current.module?.stop?.();
      } catch {
        // ignore
      }
    }

    let providerEnded = false;
    await Promise.race([
      current.endPromise.then(() => { providerEnded = true; }),
      new Promise<void>((resolve) => setTimeout(resolve, stopTimeoutMs)),
    ]);
    if (!providerEnded) {
      try {
        current.module?.abort?.();
      } catch {
        // Cleanup below still releases the aggregate audio-session owner.
      }
    }

    current.terminalResult ??= (() => {
      const finalText = current.finalSegments.join(' ').trim();
      if (finalText) return { finalText };
      if (current.latestInterimText) {
        return {
          error: createVoiceMachineError({
            kind: 'provider_error',
            reason: 'device_stt_finalization_failed',
          }),
        };
      }
      return { finalText: '' };
    })();
    const result = current.terminalResult;
    await cleanupHandle(current);
    completedResult = null;

    return result;
  };

  const discardInput = async (): Promise<void> => {
    await Promise.all([...unretiredCaptures].map(current => {
      if (current.discardAttempt) return current.discardAttempt;
      const attempt = (async () => {
        current.acceptsRecognizerEvents = false;
        current.recognizerStopRequested = true;
        current.recognizerState = 'stopping';
        try { current.module?.abort?.(); } catch { /* End remains the acknowledgement. */ }
        let timer: ReturnType<typeof setTimeout> | undefined;
        const ended = await Promise.race([
          current.captureEndPromise.then(() => true),
          new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), stopTimeoutMs); }),
        ]);
        if (timer !== undefined) clearTimeout(timer);
        if (!ended) throw new Error('device_stt_stop_unconfirmed');
        await cleanupHandle(current);
      })().finally(() => {
        if (current.discardAttempt === attempt) current.discardAttempt = null;
      });
      current.discardAttempt = attempt;
      return attempt;
    }));
  };

  return {
    start,
    discardInput,
    hasUnretiredInput: () => unretiredCaptures.size > 0,
    setMuted: async (nextMuted) => {
      const current = handle;
      if (!current) return;
      if (current.desiredMuted === nextMuted) {
        await current.muteTransition?.promise;
        return;
      }
      current.desiredMuted = nextMuted;
      if (nextMuted) {
        if (current.recognizerState !== 'running') return;
        current.recognizerState = 'stopping_for_mute';
        let resolveTransition!: () => void;
        let rejectTransition!: (error: Error) => void;
        const promise = new Promise<void>((resolve, reject) => {
          resolveTransition = resolve;
          rejectTransition = reject;
        });
        let transition!: DeviceSttMuteTransition;
        const timeout = setTimeout(() => {
          if (current.muteTransition !== transition) return;
          settleMuteTransition(current, {
            status: 'rejected',
            error: new Error('device_stt_mute_timeout'),
          });
        }, stopTimeoutMs);
        transition = {
          promise,
          resolve: resolveTransition,
          reject: rejectTransition,
          timeout,
        };
        current.muteTransition = transition;
        try {
          current.module?.stop?.();
        } catch (error) {
          settleMuteTransition(current, {
            status: 'rejected',
            error: error instanceof Error ? error : new Error('device_stt_mute_failed'),
          });
        }
        try {
          await promise;
        } catch (error) {
          if (handle === current && current.desiredMuted) {
            current.desiredMuted = false;
          }
          throw error;
        }
        return;
      }
      await current.muteTransition?.promise;
      if (current.recognizerState === 'muted') current.startRecognizer();
    },
    stop,
  };
}
