import { mergeAbortSignals } from '@happier-dev/protocol/abortSignal';
import { isPrivateEntryOpen, readPrivateEntryMediaSignal, subscribeToPrivateEntry } from '@/components/ui/forms/privateEntry';
import type { VoiceAgentSelectionObserver } from '@/voice/binding/voiceConversationBindingTypes';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { createAttemptGuard } from '@/utils/timing/attemptGuard';
import { storage } from '@/sync/domains/state/storage';
import { t } from '@/text';
import { resolveSpokenPermissionDecision } from '@/sync/domains/permissions/resolveSpokenPermissionDecision';
import { presentVoiceUsageLimitMessage } from '@/voice/runtime/machine/voiceMachineErrorCopy';
import { classifyVoiceMachineError, createVoiceMachineError, VoiceMachineFailure } from '@/voice/runtime/machine/voiceMachineError';
import type { SessionAddress } from '@/sync/domains/session/sessionAddress';
import { captureActiveServerAccountScopeCurrentness } from '@/sync/domains/scope/activeServerAccountScope';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { resolveServerIdForSessionIdFromLocalState } from '@/sync/domains/session/resolveSessionAddressFromLocalState';
import { prepareLocalVoiceSessionPicture } from './localVoiceSessionPicture';
import { getLocalVoiceVisualSessionAddress, stopVoiceSessionSharedWork } from '@/voice/session/voiceSessionStore';
import { type Settings } from '@/sync/domains/settings/settings';
import { voiceSettingsParse } from '@/sync/domains/settings/voiceSettings';
import { isRpcMethodNotAvailableError, isRpcMethodNotFoundError, type RpcErrorCarrier } from '@/sync/runtime/rpcErrors';
import { createDeviceSttController } from '@/voice/input/DeviceSttController';
import { createSherpaStreamingSttController } from '@/voice/input/SherpaStreamingSttController';
import {
  MissingBundledSpeechCredentialError,
  recordedAudioTranscriptionController,
  resolveRecordedAudioTranscriptionFailureReason,
} from '@/voice/runtime/input/recordedAudioTranscriptionController';
import { VOICE_AGENT_GLOBAL_SESSION_ID } from '@/voice/agent/voiceAgentGlobalSessionId';
import { voiceAgentSessions } from '@/voice/agent/voiceAgentSessions';
import { beginLocalVoiceSpokenDecisionLedger, readLocalVoiceSpokenDecisionLedger } from '@/sync/ops/actions/voiceActionApprovalAuthority';
import { VoiceRunStopUnconfirmedError } from '@/voice/runtime/execution/voiceRunStopReconciliation';
import { speakAssistantText } from '@/voice/output/speakAssistantText';
import { localVoiceTtsController } from '@/voice/backends/tts/localVoiceTtsController';
import { resolveVoiceNetworkTimeoutMs } from '@/voice/runtime/fetchWithTimeout';
import { createVoicePlaybackController } from '@/voice/runtime/playback/VoicePlaybackController';
import { VOICE_RUNTIME_CONFIG_DEFAULTS } from '@/voice/runtime/voiceRuntimeConfigDefaults';
import { voiceConversationRuntimeMachine } from '@/voice/runtime/machine/VoiceConversationRuntimeMachine';
import { createVoiceBargeInController } from '@/voice/runtime/machine/voiceBargeInController';
import { turnTakingTelemetry } from '@/voice/input/turnTakingTelemetry';
import {
  deriveLocalVoiceRuntimeProjection,
  deriveLocalVoiceSessionSnapshot,
} from '@/voice/runtime/machine/deriveLocalVoiceSessionSnapshot';
import {
  confirmVoiceCaptureStarted,
  surfaceRecoverableVoiceCaptureError,
  transitionVoiceRuntimeToIdle,
} from '@/voice/runtime/machine/voiceConversationRuntimeHelpers';
import { getVoiceConversationRuntimeSnapshot, useVoiceConversationRuntimeStore } from '@/voice/runtime/machine/voiceConversationRuntimeStore';
import { getVoiceAdapterRegistry } from '@/voice/session/voiceAdapterRegistry';
import {
  createLocalVoiceCaptureOwner,
  type LocalVoiceCaptureOwner,
  type LocalNeuralCaptureExecution,
  type LocalVoiceCaptureProvider,
} from '@/voice/runtime/input/LocalVoiceCaptureOwner';
import {
  createRecordedAudioArtifactCleanup,
  deleteRecordedAudioArtifact,
  type RecordedAudioArtifactCleanup,
} from '@/voice/runtime/input/recordedAudioArtifactCleanup';
import {
  voiceCaptureAdmissionController,
  type VoiceCaptureAdmissionLease,
} from '@/voice/runtime/input/VoiceCaptureAdmissionController';
import { resolveVoiceSttCapturePlan } from '@/voice/runtime/input/resolveVoiceSttCapturePlan';
import { resolveVoiceExecutionMachineIdFromState, resolveVoiceExecutionMachineSelectionFromState } from '@/voice/settings/executionMachine';
import { resolveLocalNeuralExecutionPolicy } from '@/voice/runtime/daemonInference/daemonVoiceInferencePolicy';
import type { TurnEndpointSignal } from '@/voice/runtime/input/TurnEndpointController';
import { createExpoAudioRecordingMicSession } from '@/voice/runtime/mic/NativeMicSession';
import { isMicrophoneUnavailableError } from '@/utils/platform/microphonePermissions';
import {
  voiceRuntimeLevelStore,
  type VoiceRuntimeLevelWriter,
} from '@/voice/runtime/levels/voiceRuntimeLevelStore';
import { voiceConversationBindingResolver } from '@/voice/binding/VoiceConversationBindingResolver';
import { voiceSessionBindingManager } from '@/voice/binding/voiceConversationBindingRuntime';
import {
  clearLocalVoiceCapturePartial,
  persistVoiceConversationSpokenAssistantText,
  projectLocalVoiceCapturePartial,
} from '@/voice/transcript/voiceConversationTranscript';
import { markVoiceConversationAssistantTurnInterrupted } from '@/voice/transcript/voiceTurnInterruption';
import { createTtsPlaybackClock } from '@/voice/output/ttsPlaybackTiming';
import { warmDaemonVoiceInferenceOnVoiceHomeAttach } from '@/voice/runtime/daemonInference/warmDaemonVoiceInferenceOnVoiceHomeAttach';
import { readDaemonVoiceInferenceClientErrorCode } from '@/voice/runtime/daemonInference/daemonVoiceInferenceErrors';
import { readSafeVoiceRuntimeFailureCode, readSafeVoiceRuntimeFailureFacts, recordVoiceRuntimeFailure } from '@/voice/runtime/voiceRuntimeFailureCode';
import {
  isVoiceBargeInEnabled,
  isLocalVoiceProviderSelected,
  parseLocalVoiceTtsSettings,
  resolveAdaptiveInterruptionConfig,
  resolveLocalVoiceAdapterSettings,
  resolveLocalConversationControlSessionId,
} from './localVoiceSettings';
import { resolveDirectedVoicePlaybackControl } from '@/voice/runtime/input/resolveBackchannelDecision';
import { readVoiceSpokenReplies } from '@/voice/settings/spokenReplies';
import { prepareVoiceTextTurn, sendVoiceTextTurn as sendVoiceTextTurnImpl } from './sendVoiceTextTurn';
import {
  bindCurrentUiContextVoiceToolPortToAdmission,
  describeVoiceCurrentUi,
  type VoiceCurrentUiToolPort,
} from '@/voice/tools/currentUiContextToolPort';
import {
  createCurrentUiContextAutomaticUpdateProjector,
  type CurrentUiContextAutomaticUpdateProjector,
  voiceHooks,
} from '@/voice/context/voiceHooks';

import { createNativeVoicePermissionInput, type NativeVoicePermissionInput } from './nativeVoicePermissionInput';
import { isAbortError } from '@/sync/http/abortError';
import { readVoiceHostText, type VoiceHostTextNow } from '@/voice/session/types';

let activeNativePermissionInput: NativeVoicePermissionInput | null = null;
let inFlight: Promise<void> | null = null;
let currentVoiceTurn: Promise<void> | null = null;
/** The person's words now being recognized; settles once the capture hands them over or drops them. */
let liveUtterance: Readonly<{ ended: Promise<void>; end(): void }> | null = null;
let announcementTail: Promise<void> = Promise.resolve();
type ExactAnnouncement = NonNullable<VoiceHostTextNow['exact']>;
const waitingAnnouncements = new Map<string | ExactAnnouncement, (() => boolean) | undefined>();
let activeTurnAbortController: AbortController | null = null;
let activeTurnAbortSessionId: string | null = null;
let activeDaemonWarmAbortController: AbortController | null = null;
let inputLevelWriter: VoiceRuntimeLevelWriter | null = null;
type LocalVoiceCaptureAttempt = Readonly<{
  controlSessionId: string;
  lease: VoiceCaptureAdmissionLease;
  settings: Settings;
  provider: LocalVoiceCaptureProvider;
  handsFree: boolean;
  /** The person chose the composer: the words join the Session's draft instead of being sent. */
  toComposer: boolean;
  localNeuralExecution?: LocalNeuralCaptureExecution;
  executionMachineId: string | null;
}>;

type LocalVoiceCaptureAdmission = {
  controlSessionId: string;
  lease: VoiceCaptureAdmissionLease;
  captureAttempt: LocalVoiceCaptureAttempt;
  captureAbortController: AbortController;
  inputEnabled: boolean;
  speechTurnSeq?: number;
  currentUiContext?: VoiceCurrentUiToolPort;
  currentUiContextRetirementController?: AbortController;
  currentUiContextAutomaticUpdateProjector?: CurrentUiContextAutomaticUpdateProjector;
  currentUiContextUnsubscribe?: () => void;
  accountScopeCurrentness?: Readonly<{
    isCurrent(): boolean;
    onRetire(cancel: () => void): Readonly<{ dispose(): void }>;
  }>;
  accountLifetimeRetirementRegistration?: Readonly<{ dispose(): void }>;
};

let captureAdmission: LocalVoiceCaptureAdmission | null = null;
const localVoicePreparationAttemptGuard = createAttemptGuard();
let localVoicePreparationAbortController: AbortController | null = null;

type EndpointDrivenCaptureProvider = Extract<LocalVoiceCaptureProvider, 'device' | 'local_neural'>;

const playbackController = createVoicePlaybackController();
const localVoiceCaptureOwner = createLocalVoiceCaptureOwner({
  onCaptureStarted: (controlSessionId) => confirmVoiceCaptureStarted(controlSessionId),
  onCaptureError: (error) => {
    releaseCaptureAdmission(error.controlSessionId);
    surfaceRecoverableVoiceCaptureError(error);
  },
  getSettings: () => storage.getState().settings as any,
  onEndpointSignal: (signal) => {
    return handleRuntimeOwnedEndpointSignal(signal);
  },
  onSpeechCandidateStart: ({ controlSessionId }) => {
    const admission = readCaptureAdmission(controlSessionId);
    if (!admission || isPrivateEntryOpen()) return;
    admission.speechTurnSeq ??= readLocalVoiceSpokenDecisionLedger(voiceAgentSessions)?.beginPersonTurn();
    bargeInController.onUserSpeechCandidate({
      sessionId: controlSessionId,
      bargeInEnabled: isVoiceBargeInEnabled(admission.captureAttempt.settings),
    });
  },
  onSpeechCandidateFalseAlarm: ({ controlSessionId }) => {
    const admission = readCaptureAdmission(controlSessionId);
    if (admission) admission.speechTurnSeq = undefined;
    bargeInController.cancelUserSpeechCandidate({ sessionId: controlSessionId });
  },
  onPartialTranscript: ({ controlSessionId, transcript }) => {
    if (!liveUtterance) {
      let end = () => {};
      const ended = new Promise<void>(resolve => { end = resolve; });
      liveUtterance = { ended, end };
    }
    const carrier = voiceConversationBindingResolver.resolveByControlSessionId({ controlSessionId });
    projectLocalVoiceCapturePartial(carrier?.conversationSessionId ?? controlSessionId, transcript);
  },
  onPartialTranscriptCleared: () => {
    const utterance = liveUtterance;
    liveUtterance = null;
    clearLocalVoiceCapturePartial();
    utterance?.end();
  },
  // Continuous mic amplitude stays in the runtime-owned level store. The UI
  // bridges this channel to Reanimated without importing component code here.
  onLevel: (level) => {
    inputLevelWriter?.write(level);
  },
}, {
  createRecordingMicSession: createExpoAudioRecordingMicSession,
  createDeviceSttController,
  createSherpaSttController: createSherpaStreamingSttController,
});

subscribeToPrivateEntry(() => {
  const admission = captureAdmission;
  if (!admission) return;
  fireAndForget(localVoiceCaptureOwner.setMuted({ sessionId: admission.controlSessionId }).catch(async () => {
    if (captureAdmission === admission) await stopLocalVoiceSession();
  }), { tag: 'localVoiceEngine.privateEntry' });
});

function detachCaptureCurrentUiContext(controlSessionId?: string): void {
  const admission = captureAdmission;
  if (!admission) return;
  if (controlSessionId && admission.controlSessionId !== controlSessionId) return;
  if (!admission.currentUiContextRetirementController?.signal.aborted) {
    admission.currentUiContextRetirementController?.abort();
  }
  admission.currentUiContextUnsubscribe?.();
  admission.currentUiContextUnsubscribe = undefined;
}

/**
 * Synchronously retires the Account-admitted Current UI port while the
 * remaining Local Voice resources stop asynchronously. Account replacement
 * must not leave a retained automatic-update callback able to read the next
 * Account through the shared AppShell port.
 */
function releaseCaptureAdmission(controlSessionId?: string): void {
  const admission = captureAdmission;
  if (!admission) return;
  if (controlSessionId && admission.controlSessionId !== controlSessionId) return;
  detachCaptureCurrentUiContext(controlSessionId);
  admission.accountLifetimeRetirementRegistration?.dispose();
  admission.accountLifetimeRetirementRegistration = undefined;
  captureAdmission = null;
  admission.captureAbortController.abort();
  admission.lease.release();
}

function abortCaptureAdmission(controlSessionId?: string): void {
  const admission = captureAdmission;
  if (!admission) return;
  if (controlSessionId && admission.controlSessionId !== controlSessionId) return;
  if (!admission.captureAbortController.signal.aborted) {
    admission.captureAbortController.abort();
  }
}

function resolveLocalVoiceCaptureAttempt(
  controlSessionId: string,
  lease: VoiceCaptureAdmissionLease,
): LocalVoiceCaptureAttempt {
  const state = storage.getState();
  const settings = state.settings;
  const capturePlan = resolveVoiceSttCapturePlan(settings);
  const { config } = resolveLocalVoiceAdapterSettings(settings);
  return Object.freeze({
    controlSessionId,
    lease,
    settings,
    provider: capturePlan.provider,
    handsFree: isHandsFreeCaptureEnabled(settings, capturePlan.provider, config),
    toComposer: config.conversationMode === 'direct_session' && config.transcriptDelivery === 'composer',
    ...(capturePlan.localNeuralExecution
      ? { localNeuralExecution: capturePlan.localNeuralExecution }
      : {}),
    executionMachineId: resolveVoiceExecutionMachineIdFromState(state),
  });
}

function acquireCaptureAdmission(
  controlSessionId: string,
  currentUiContext?: VoiceCurrentUiToolPort,
): LocalVoiceCaptureAdmission | null {
  if (captureAdmission?.controlSessionId === controlSessionId) {
    // A retained producer still owns its buffered utterance. Settings select
    // the next producer only after the incumbent capture has stopped.
    if (!localVoiceCaptureOwner.isCaptureActive(controlSessionId)) {
      captureAdmission.captureAttempt = resolveLocalVoiceCaptureAttempt(
        controlSessionId,
        captureAdmission.lease,
      );
    }
    return captureAdmission;
  }
  if (captureAdmission) {
    surfaceRecoverableVoiceCaptureError({
      controlSessionId,
      reason: 'voice_capture_busy_conversation',
      kind: 'provider_error',
    });
    return null;
  }
  const admission = voiceCaptureAdmissionController.acquire('conversation');
  if (admission.status === 'busy') {
    surfaceRecoverableVoiceCaptureError({
      controlSessionId,
      reason: `voice_capture_busy_${admission.activeOwner}`,
      kind: 'provider_error',
    });
    return null;
  }
  const currentUiContextRetirementController = currentUiContext
    ? new AbortController()
    : undefined;
  const nextAdmission: LocalVoiceCaptureAdmission = {
    controlSessionId,
    lease: admission.lease,
    captureAttempt: resolveLocalVoiceCaptureAttempt(controlSessionId, admission.lease),
    captureAbortController: new AbortController(),
    inputEnabled: true,
    ...(currentUiContext && currentUiContextRetirementController ? {
      currentUiContext: bindCurrentUiContextVoiceToolPortToAdmission(
        currentUiContext,
        currentUiContextRetirementController.signal,
      ),
      currentUiContextRetirementController,
      currentUiContextAutomaticUpdateProjector: createCurrentUiContextAutomaticUpdateProjector(),
    } : {}),
  };
  captureAdmission = nextAdmission;
  const localDecisionLedger = beginLocalVoiceSpokenDecisionLedger();
  nextAdmission.captureAbortController.signal.addEventListener('abort', localDecisionLedger.dispose, { once: true });
  if (currentUiContext) {
    nextAdmission.accountScopeCurrentness = captureActiveServerAccountScopeCurrentness();
    nextAdmission.accountLifetimeRetirementRegistration =
      nextAdmission.accountScopeCurrentness.onRetire(() => {
        if (captureAdmission !== nextAdmission) return;
        // Revoke the exact admitted port synchronously. Remaining local media
        // and Agent teardown may settle asynchronously without gaining access
        // to the replacement Account's AppShell context.
        detachCaptureCurrentUiContext(nextAdmission.controlSessionId);
      });
  }
  return nextAdmission;
}

function readCaptureAdmission(controlSessionId: string): LocalVoiceCaptureAdmission | null {
  return captureAdmission?.controlSessionId === controlSessionId
    ? captureAdmission
    : null;
}

function isCaptureAdmissionCurrent(admission: LocalVoiceCaptureAdmission): boolean {
  return captureAdmission === admission;
}

function isCaptureAttemptCurrent(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
): boolean {
  return isCaptureAdmissionCurrent(admission)
    && admission.captureAttempt === captureAttempt
    && !admission.captureAbortController.signal.aborted;
}

function isCaptureInputEnabled(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
): boolean {
  return admission.inputEnabled && isCaptureAttemptCurrent(admission, captureAttempt);
}

function readCaptureCurrentUiContext(controlSessionId: string): VoiceCurrentUiToolPort | undefined {
  return captureAdmission?.controlSessionId === controlSessionId
    ? captureAdmission.currentUiContext
    : undefined;
}

function isCaptureCurrentUiContextAdmissionCurrent(admission: LocalVoiceCaptureAdmission): boolean {
  return captureAdmission === admission
    && admission.accountScopeCurrentness?.isCurrent() !== false
    && admission.currentUiContextRetirementController?.signal.aborted !== true;
}

/**
 * The active capture admission owns this subscription. It starts only after
 * the local agent is live, and its callback must still name that exact
 * admission before publishing through the existing voice context channel.
 */
function beginAutomaticCurrentUiContextUpdates(controlSessionId: string): void {
  const admission = captureAdmission;
  const port = admission?.controlSessionId === controlSessionId
    ? admission.currentUiContext
    : undefined;
  const automaticUpdateProjector = admission?.controlSessionId === controlSessionId
    ? admission.currentUiContextAutomaticUpdateProjector
    : undefined;
  if (
    !admission
    || !port
    || !automaticUpdateProjector
    || admission.currentUiContextRetirementController?.signal.aborted === true
    || admission.currentUiContextUnsubscribe
  ) return;
  if (!voiceAgentSessions.isActive(controlSessionId)) return;

  const publishCurrentSnapshot = (): void => {
    if (!isCaptureCurrentUiContextAdmissionCurrent(admission)) return;
    const snapshot = describeVoiceCurrentUi(port, port.readCurrentUiContext());
    voiceHooks.onCurrentUiContextChanged(controlSessionId, snapshot, automaticUpdateProjector);
  };
  const unsubscribe = port.subscribe(publishCurrentSnapshot);
  if (!isCaptureCurrentUiContextAdmissionCurrent(admission)) {
    unsubscribe();
    return;
  }
  admission.currentUiContextUnsubscribe = unsubscribe;
  publishCurrentSnapshot();
}

async function startCaptureWithInputLevel(
  args: Parameters<LocalVoiceCaptureOwner['startCapture']>[0],
): Promise<void> {
  inputLevelWriter?.close();
  const writer = voiceRuntimeLevelStore.open({ channel: 'input', sourceId: args.sessionId });
  inputLevelWriter = writer;
  try {
    await localVoiceCaptureOwner.startCapture(args);
  } catch (error) {
    writer.close();
    if (inputLevelWriter === writer) inputLevelWriter = null;
    throw error;
  }
}

async function startCaptureForAdmission(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
  signal?: AbortSignal,
): Promise<void> {
  if (!isCaptureInputEnabled(admission, captureAttempt) || signal?.aborted) return;
  localVoiceTtsController.stopSay();
  await startCaptureWithInputLevel({
    sessionId: captureAttempt.controlSessionId,
    provider: captureAttempt.provider,
    capturePurpose: 'conversation',
    handsFree: captureAttempt.handsFree,
    ...(captureAttempt.localNeuralExecution
      ? { localNeuralExecution: captureAttempt.localNeuralExecution }
      : {}),
    settings: captureAttempt.settings,
    signal,
    callSignal: admission.captureAbortController.signal,
  });
}

function resetInputLevel(): void {
  inputLevelWriter?.reset();
}

function closeInputLevel(): void {
  const writer = inputLevelWriter;
  inputLevelWriter = null;
  writer?.close();
}

/**
 * Rearm leg shared by manual and automatic VAD-driven barge-in. Both drive
 * the machine through `interruptAndRearmListening`, which calls this to
 * retain the producer and utterance already captured over playback. Only a
 * missing producer needs a new capture admission.
 */
async function startBargeInRearmListening(
  sessionId: string,
  signal?: AbortSignal,
  currentUiContext?: VoiceCurrentUiToolPort,
): Promise<void> {
  if (localVoiceCaptureOwner.isCaptureActive(sessionId)) return;
  if (readCaptureAdmission(sessionId)?.inputEnabled === false) return;
  const admission = acquireCaptureAdmission(sessionId, currentUiContext);
  if (!admission) return;
  await startCaptureForAdmission(admission, admission.captureAttempt, signal);
}

// Live automatic barge-in: the SINGLE owner of the "user spoke over the
// assistant" -> interruption decision for the local path. The playback
// controller owns provisional duck/retain, false-alarm restore, and confirmed
// destructive stop semantics.
const bargeInController = createVoiceBargeInController({
  machine: voiceConversationRuntimeMachine,
  playback: playbackController,
  onConfirmedInterruption: markPlaybackInterruptedForBargeIn,
  startListening: (signal) =>
    startBargeInRearmListening(voiceConversationRuntimeMachine.getSnapshot().controlSessionId ?? '', signal),
  telemetry: turnTakingTelemetry,
});

// Single owner of "how long has the assistant been speaking" for the local
// path. It is the source for BOTH the barge-in protected-head window
// (`resolveBargeInSpeakingElapsedMs`). It is
// "unknown" until the playback layer's `onSpeaking` drives `markStarted`, in
// which case elapsed reads as `MAX_SAFE_INTEGER` (treated as past any boundary).
const ttsPlaybackClock = createTtsPlaybackClock();
let activeAssistantPlaybackEntryId: string | null = null;

function noteAssistantFinalAvailable(assistantEntryId: string | null): void {
  const normalized = typeof assistantEntryId === 'string' ? assistantEntryId.trim() : '';
  activeAssistantPlaybackEntryId = normalized || null;
}

function noteTtsStarted(
  ttsText: string | null | undefined,
  assistantEntryId: string | null = null,
): void {
  noteAssistantFinalAvailable(assistantEntryId);
  ttsPlaybackClock.markStarted();
  bargeInController.onTtsStarted(ttsText);
}

function noteTtsStopped(): void {
  activeAssistantPlaybackEntryId = null;
  ttsPlaybackClock.reset();
  bargeInController.onTtsStopped();
}

function resolveBargeInSpeakingElapsedMs(detectedAt: number): number {
  // Unknown speaking start reads as MAX_SAFE_INTEGER so the protected head does
  // not suppress a genuine barge-in. The backchannel + echo gates still apply.
  return ttsPlaybackClock.playedMs(detectedAt);
}

/**
 * Resolve the conversation transcript session that owns the exact assistant
 * final currently bound to playback.
 */
function resolveActiveConversationSessionIdForInterruption(): string | null {
  const controlSessionId = voiceConversationRuntimeMachine.getSnapshot().controlSessionId;
  if (!controlSessionId) return null;
  const binding =
    voiceConversationBindingResolver.resolveByControlSessionId({ controlSessionId })
    ?? voiceConversationBindingResolver.resolveByConversationSessionId({ conversationSessionId: controlSessionId })
    ?? null;
  const conversationSessionId =
    typeof binding?.conversationSessionId === 'string' ? binding.conversationSessionId.trim() : '';
  return conversationSessionId || null;
}

/**
 * Mark the persisted assistant turn interrupted without guessing which text
 * prefix was heard. Automatic barge-in invokes this through the generic
 * controller's confirmed-interruption hook; manual barge-in composes it with
 * the playback controller below.
 */
function markPlaybackInterruptedForBargeIn(): void {
  const conversationSessionId = resolveActiveConversationSessionIdForInterruption();
  if (conversationSessionId) {
    markVoiceConversationAssistantTurnInterrupted({
      conversationSessionId,
      assistantEntryId: activeAssistantPlaybackEntryId,
    });
  }
}

function interruptPlaybackForBargeIn(): void {
  markPlaybackInterruptedForBargeIn();
  playbackController.interrupt();
}

function getCurrentLocalRuntimeCompatState(): Readonly<{
  sessionId: string | null;
  status: ReturnType<typeof deriveLocalVoiceRuntimeProjection>['compatStatus'];
}> {
  const snapshot = voiceConversationRuntimeMachine.getSnapshot();
  return {
    sessionId: snapshot.controlSessionId,
    status: deriveLocalVoiceRuntimeProjection(snapshot).compatStatus,
  };
}

function resolveLocalVoiceCaptureProvider(settings: any): LocalVoiceCaptureProvider {
  return resolveVoiceSttCapturePlan(settings).provider;
}

async function ensureLocalConversationBindingForSession(
  settings: any,
  sessionId: string,
  requestedTargetSessionAddress?: SessionAddress | null,
  conversationSelection?: import('@/voice/binding/voiceConversationBindingTypes').VoiceConversationSelection,
  onConversationSelection?: (selection: import('@/voice/binding/voiceConversationBindingTypes').VoiceConversationSelection) => void,
  onAgentSelection?: VoiceAgentSelectionObserver,
): Promise<boolean> {
  const { config } = resolveLocalVoiceAdapterSettings(settings);
  if (config.conversationMode !== 'agent') {
    return true;
  }

  const controlSessionId = resolveLocalConversationControlSessionId(settings, sessionId);
  const normalizedSessionId = String(sessionId ?? '').trim() || VOICE_AGENT_GLOBAL_SESSION_ID;
  const isGlobalTarget = normalizedSessionId === VOICE_AGENT_GLOBAL_SESSION_ID;
  if (
    requestedTargetSessionAddress !== undefined
    && ((isGlobalTarget && requestedTargetSessionAddress !== null)
      || (!isGlobalTarget && requestedTargetSessionAddress?.sessionId !== normalizedSessionId))
  ) {
    throw Object.assign(new Error('session_unavailable'), { code: 'session_unavailable' });
  }
  const requestedTargetSessionId = requestedTargetSessionAddress === undefined
    ? (isGlobalTarget ? null : normalizedSessionId)
    : requestedTargetSessionAddress?.sessionId ?? null;
  const attempt = localVoicePreparationAttemptGuard.next();
  localVoicePreparationAbortController?.abort();
  const preparationController = new AbortController();
  localVoicePreparationAbortController = preparationController;
  voiceConversationRuntimeMachine.transitionToConnecting({ controlSessionId });
  try {
    // A Session-root carrier can run on a different Machine from speech.
    // Refuse unavailable daemon speech before preparing that carrier.
    const capturePlan = resolveVoiceSttCapturePlan(settings);
    const tts = parseLocalVoiceTtsSettings(config?.tts);
    const needsDaemonSpeech = capturePlan.localNeuralExecution === 'daemon'
      || (tts.autoSpeakReplies && tts.provider === 'local_neural'
        && resolveLocalNeuralExecutionPolicy({ requestedExecution: tts.localNeural.execution }).preferredExecution === 'daemon');
    if (needsDaemonSpeech && !resolveVoiceExecutionMachineIdFromState(storage.getState())) {
      throw Object.assign(new Error('voice_execution_machine_unavailable'), {
        code: resolveVoiceExecutionMachineSelectionFromState(storage.getState()).kind === 'selected_unknown'
          ? 'VOICE_AGENT_TARGET_MACHINE_UNOBSERVED' : 'VOICE_AGENT_TARGET_MACHINE_OFFLINE',
      });
    }
    const binding = await voiceSessionBindingManager.ensureBound({
      deferPersistence: true,
      adapterId: 'local_conversation',
      controlSessionId,
      requestedTargetSessionId,
      requestedTargetServerId: requestedTargetSessionAddress?.serverId,
      conversationSelection,
      onConversationSelection,
      onAgentSelection,
      signal: preparationController.signal,
    });
    // The Run's prompt preparation reads the carrier binding, and the Run starts
    // after this returns: overlap the binding write with Agent selection, then
    // finish only once that write has committed.
    await Promise.all([
      voiceAgentSessions.prepareAgentSelection(
        controlSessionId,
        preparationController.signal,
        binding?.carrierPreparation,
      ),
      binding?.persistence,
    ]);
  } catch (error) {
    if (!localVoicePreparationAttemptGuard.isCurrent(attempt)) {
      return false;
    }
    const current = voiceConversationRuntimeMachine.getSnapshot();
    if (
      current.adapterId !== null
      || current.controlSessionId !== controlSessionId
      || current.state !== 'connecting'
    ) {
      return false;
    }
    surfaceRecoverableVoiceCaptureError({
      controlSessionId,
      reason: readSafeVoiceRuntimeFailureCode(error) ?? 'voice_connection_failed',
      kind: 'provider_error',
      cause: error,
    });
    throw error;
  }

  if (!localVoicePreparationAttemptGuard.isCurrent(attempt)) {
    return false;
  }
  const current = voiceConversationRuntimeMachine.getSnapshot();
  return current.adapterId === null
    && current.controlSessionId === controlSessionId
    && current.state === 'connecting';
}

function isHandsFreeCaptureEnabled(settings: any, provider: LocalVoiceCaptureProvider, config: any): boolean {
  return provider !== 'recorded_audio' && config?.handsFree?.enabled === true;
}

function isEndpointDrivenCaptureProvider(provider: LocalVoiceCaptureProvider): provider is EndpointDrivenCaptureProvider {
  return provider === 'device' || provider === 'local_neural';
}

/** The admitted capture finishes the person's turn on silence, so Send is only an early finish. */
export function isLocalVoiceInputEndpointDriven(): boolean {
  const captureAttempt = captureAdmission?.captureAttempt;
  return captureAttempt?.handsFree === true && isEndpointDrivenCaptureProvider(captureAttempt.provider);
}

/** The admitted capture puts the person's words into the composer, so nothing is sent. */
export function isLocalVoiceInputForComposer(): boolean {
  return captureAdmission?.captureAttempt.toComposer === true;
}

async function maybeRearmHandsFreeCapture(
  origin: LocalVoiceCaptureAdmission,
  followUp: Readonly<{
    kind: 'none';
  } | {
    kind: 'rearm_capture';
    provider: EndpointDrivenCaptureProvider;
    sessionId: string;
  }>,
): Promise<boolean> {
  if (followUp.kind !== 'rearm_capture') {
    return false;
  }
  // The requesting turn can outlive its capture admission: End (or Account
  // retirement) aborts and releases it while that turn settles. Only the
  // admission which produced the utterance may reopen capture.
  if (!isCaptureInputEnabled(origin, origin.captureAttempt)) {
    return false;
  }

  const captureIsActive = localVoiceCaptureOwner.isCaptureActive(followUp.sessionId);
  const admission = captureIsActive
    ? readCaptureAdmission(followUp.sessionId)
    : acquireCaptureAdmission(followUp.sessionId);
  const captureAttempt = admission?.captureAttempt;
  if (
    !admission
    || !captureAttempt
    || !isCaptureInputEnabled(admission, captureAttempt)
    || !captureAttempt.handsFree
    || !isEndpointDrivenCaptureProvider(captureAttempt.provider)
  ) {
    return false;
  }

  await voiceConversationRuntimeMachine.rearmListening({
    controlSessionId: followUp.sessionId,
    startListening: (signal) => captureIsActive
      ? Promise.resolve()
      : startCaptureForAdmission(admission, captureAttempt, signal),
  });
  return true;
}

function beginEndpointDrivenStopAndSend(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
  provider: EndpointDrivenCaptureProvider,
  playbackInput?: 'stop_only' | 'submit',
): void {
  const precedingTurn = inFlight;
  if (precedingTurn && !activeNativePermissionInput?.canAccept()) return;

  const operation = stopSttAndSend(admission, captureAttempt, provider, playbackInput).finally(() => {
    if (inFlight === operation) {
      inFlight = null;
    }
  });
  if (!precedingTurn) inFlight = operation;
  // Endpoints have no awaiting UI caller. The turn owner already publishes its
  // recoverable failure; observe the retained promise so it cannot escape to Expo.
  fireAndForget(operation, { tag: 'localVoiceEngine.endpointTurn' });
}

async function holdSharedWork(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
  control: 'take_over' | 'pause',
): Promise<boolean> {
  const scope = storage.getState().profileScope;
  if (!scope || captureAttempt.controlSessionId !== VOICE_AGENT_GLOBAL_SESSION_ID) return false;
  const { captureVisualTools } = await import('@/voice/visual/voiceVisualTurn');
  const held = await captureVisualTools(scope);
  if (!held || (held.computer ?? held.browser)?.access !== 'use'
    || !isCaptureInputEnabled(admission, captureAttempt) || isPrivateEntryOpen()) return false;
  fireAndForget(held.feature.controlSharedWork(control), { tag: 'localVoiceEngine.holdSharedWork' });
  return true;
}

async function discardAndRestartEndpointCapture(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
  provider: EndpointDrivenCaptureProvider,
): Promise<void> {
  // Capture owns one utterance per endpoint. Discard these words without moving the pending turn.
  admission.speechTurnSeq = undefined;
  await localVoiceCaptureOwner.stopEndpointDrivenCapture({
    adaptiveConfig: resolveAdaptiveInterruptionConfig(), provider, sessionId: captureAttempt.controlSessionId,
  });
  if (!isCaptureInputEnabled(admission, captureAttempt)
    || voiceConversationRuntimeMachine.getSnapshot().error) return;
  await startCaptureForAdmission(admission, captureAttempt, admission.captureAbortController.signal);
}

async function interruptForSharedWorkControl(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
  provider: EndpointDrivenCaptureProvider,
): Promise<void> {
  await abortLocalVoiceTurn(captureAttempt.controlSessionId);
  await discardAndRestartEndpointCapture(admission, captureAttempt, provider);
  await resumeNativeVoiceListening(admission, captureAttempt);
}

function stopSpokenSharedWork(): void {
  fireAndForget(stopVoiceSessionSharedWork(), { tag: 'localVoiceEngine.spokenStop' });
}

function handleRuntimeOwnedEndpointSignal(signal: TurnEndpointSignal): boolean {
  const current = getCurrentLocalRuntimeCompatState();
  const admission = readCaptureAdmission(signal.sessionId);
  if (!admission?.inputEnabled || isPrivateEntryOpen()) return false;
  const captureAttempt = admission.captureAttempt;
  const { settings, provider } = captureAttempt;

  // Live barge-in: a runtime-owned endpoint that lands WHILE the assistant is
  // speaking is forwarded to the single barge-in owner instead of being dropped.
  // The controller re-validates machine state/session, the backchannel gate, and
  // the textual echo guard before it aborts playback + interrupt-and-rearms.
  if (current.status === 'speaking') {
    if (!isEndpointDrivenCaptureProvider(provider)) return false;
    const precedingTurn = inFlight;
    fireAndForget(
      (async () => {
        const playbackInput = await bargeInController.handleUserSpeechDuringPlayback({
          sessionId: signal.sessionId,
          source: signal.source,
          transcript: signal.transcript,
          durationMs: signal.durationMs,
          confidence: signal.confidence,
          speakingElapsedMs: resolveBargeInSpeakingElapsedMs(signal.detectedAt),
          bargeInEnabled: isVoiceBargeInEnabled(settings),
          answersPresentedRequest: (activeNativePermissionInput?.canAccept()
            ? activeNativePermissionInput.recognizesAnswer(signal.transcript ?? '')
            : !!resolveSpokenPermissionDecision(signal.transcript ?? '', { yes: t('common.yes'), no: t('common.no') }))
            && readLocalVoiceSpokenDecisionLedger(voiceAgentSessions)?.canAnswerPresentedRequest(admission.speechTurnSeq),
          onStopSharedWork: !captureAttempt.toComposer && !activeNativePermissionInput?.canAccept()
            ? stopSpokenSharedWork : undefined,
          onHoldSharedWork: control => !captureAttempt.toComposer && !activeNativePermissionInput?.canAccept()
            ? holdSharedWork(admission, captureAttempt, control) : Promise.resolve(false),
        });
        if (!isCaptureInputEnabled(admission, captureAttempt)) return;
        if (playbackInput === 'held_shared_work') {
          await interruptForSharedWorkControl(admission, captureAttempt, provider);
        } else if (playbackInput === 'submit' || playbackInput === 'stop_only') {
          // Playback settles the preceding send. Keep the recognizer which
          // produced this utterance; manual input remains buffered for Send.
          await precedingTurn?.catch(() => {});
          if (!isCaptureInputEnabled(admission, captureAttempt)) return;
          if (captureAttempt.handsFree || playbackInput === 'stop_only') {
            beginEndpointDrivenStopAndSend(admission, captureAttempt, provider, playbackInput);
          }
        } else {
          await discardAndRestartEndpointCapture(admission, captureAttempt, provider);
        }
      })(),
      { tag: 'localVoiceEngine.bargeIn.handleUserSpeechDuringPlayback' },
    );
    return true;
  }

  const control = resolveDirectedVoicePlaybackControl(signal.transcript ?? '');
  if (current.status === 'sending' && current.sessionId === signal.sessionId
    && isEndpointDrivenCaptureProvider(provider) && !captureAttempt.toComposer && !activeNativePermissionInput?.canAccept()
    && (control === 'take_over' || control === 'pause')) {
    fireAndForget((async () => {
      if (await holdSharedWork(admission, captureAttempt, control)) {
        await interruptForSharedWorkControl(admission, captureAttempt, provider);
      }
    })(), { tag: 'localVoiceEngine.endpointSharedWorkHold' });
    return true;
  }

  if (current.status === 'sending' && current.sessionId === signal.sessionId
    && isEndpointDrivenCaptureProvider(provider) && !captureAttempt.toComposer && !activeNativePermissionInput?.canAccept()
    && (control === 'stop' || control === 'stop_speaking')) {
    if (control === 'stop') stopSpokenSharedWork();
    fireAndForget(interruptForSharedWorkControl(admission, captureAttempt, provider), { tag: 'localVoiceEngine.endpointStop' });
    return true;
  }

  const endpointAction = localVoiceCaptureOwner.resolveEndpointSignalAction({
    currentSessionId: current.sessionId,
    currentStatus: current.status,
    handsFreeEnabled: captureAttempt.handsFree
      && isEndpointDrivenCaptureProvider(provider)
      && localVoiceCaptureOwner.isHandsFreeCaptureSession({ provider, sessionId: signal.sessionId }),
    inFlight: inFlight !== null && !activeNativePermissionInput?.canAccept(),
    provider,
    signal,
  });
  if (endpointAction.kind !== 'stop_capture') {
    return false;
  }

  beginEndpointDrivenStopAndSend(admission, captureAttempt, endpointAction.provider);
  return true;
}

function isUnsupportedVoiceAgentPrewarmError(error: unknown): boolean {
  const carrier: RpcErrorCarrier =
    error && typeof error === 'object'
      ? (error as RpcErrorCarrier)
      : { message: typeof error === 'string' ? error : undefined };
  return isRpcMethodNotAvailableError(carrier) || isRpcMethodNotFoundError(carrier);
}

function isAbortedVoiceTurnError(error: unknown): boolean {
  if (isAbortError(error)) return true;
  return error instanceof Error && error.message === 'turn_aborted';
}

function isMicPermissionDeniedError(error: unknown): boolean {
  return error instanceof Error && error.message.includes('permission_denied');
}

async function startLocalVoiceCapture(args: Readonly<{
  sessionId: string;
  interrupted?: boolean;
  currentUiContext?: VoiceCurrentUiToolPort;
}>): Promise<void> {
  const admission = acquireCaptureAdmission(args.sessionId, args.currentUiContext);
  if (!admission) {
    return;
  }
  admission.inputEnabled = true;
  const captureAttempt = admission.captureAttempt;

  let startError: unknown = null;
  const startListening = async (signal?: AbortSignal) => {
    try {
      if (!args.interrupted || !localVoiceCaptureOwner.isCaptureActive(args.sessionId)) {
        await startCaptureForAdmission(admission, captureAttempt, signal);
      }
    } catch (error) {
      startError = error;
      throw error;
    }
  };

  if (args.interrupted) {
    await voiceConversationRuntimeMachine.interruptAndRearmListening({
      controlSessionId: args.sessionId,
      startListening,
    });
  } else {
    await voiceConversationRuntimeMachine.rearmListening({
      controlSessionId: args.sessionId,
      startListening,
    });
  }

  // Read aloud can retire physical input while retaining this admission for
  // an already submitted turn and its Current UI authority.
  if (!isCaptureInputEnabled(admission, captureAttempt)) return;
  const startedState = getCurrentLocalRuntimeCompatState();
  if (
    !isCaptureAdmissionCurrent(admission)
    ||
    startedState.sessionId !== args.sessionId
    || startedState.status !== 'recording'
  ) {
    if (isCaptureAdmissionCurrent(admission)) {
      releaseCaptureAdmission(args.sessionId);
    }
  } else {
    beginAutomaticCurrentUiContextUpdates(args.sessionId);
    startNativePermissionInput(admission, captureAttempt);
  }

  if (captureAttempt.provider !== 'recorded_audio' || !startError) {
    return;
  }

  if (isMicPermissionDeniedError(startError)) {
    transitionVoiceRuntimeToIdle({
      controlSessionId: args.sessionId,
      reason: 'mic_permission_denied',
      kind: 'mic_permission_denied',
    });
    return;
  }
  if (isMicrophoneUnavailableError(startError)) {
    transitionVoiceRuntimeToIdle({ controlSessionId: args.sessionId, reason: 'mic_unavailable', kind: 'mic_unavailable' });
    return;
  }

  transitionVoiceRuntimeToIdle({
    controlSessionId: args.sessionId,
    reason: 'recording_start_failed',
  });
  throw startError;
}

async function readNativeTurnMessage(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
  text: string,
  listen: boolean,
  isPromptCurrent: () => boolean,
  onStarted: () => void,
  playbackEpoch = playbackController.captureEpoch(),
  onTextOnly?: () => void,
): Promise<void> {
  const sessionId = captureAttempt.controlSessionId;
  const isCurrent = () => isPromptCurrent() && isCaptureAttemptCurrent(admission, captureAttempt);
  if (!isCurrent()) return;
  let assistantEntryId: string | null;
  try {
    assistantEntryId = await persistLocalVoiceAgentAssistantText(sessionId, text);
  } catch (error) {
    if (isCurrent()) await surfaceLocalVoiceTurnFailure(sessionId,
      new VoiceMachineFailure('provider_error', 'voice_transcript_persist_failed', error), admission, captureAttempt);
    return;
  }
  if (!isCurrent() || !playbackController.isEpochCurrent(playbackEpoch)) return;
  const { config } = resolveLocalVoiceAdapterSettings(captureAttempt.settings);
  if (config?.tts?.autoSpeakReplies === false) {
    onTextOnly?.();
    return;
  }
  const duplex = listen && isEndpointDrivenCaptureProvider(captureAttempt.provider) && isVoiceBargeInEnabled(captureAttempt.settings);
  if (!duplex && localVoiceCaptureOwner.isCaptureActive(sessionId)) {
    await localVoiceCaptureOwner.stopSession(sessionId);
    if (!isCurrent() || !playbackController.isEpochCurrent(playbackEpoch)) return;
  }
  let spoken = false;
  let interrupted = false;
  const registerPlaybackStopper = playbackController.registerStopper.captureAttempt?.() ?? playbackController.registerStopper;
  try {
    await speakAssistantText({
      sessionId, text, settings: captureAttempt.settings,
      networkTimeoutMs: resolveVoiceNetworkTimeoutMs(config?.networkTimeoutMs, 15_000),
      registerPlaybackStopper: stopper => registerPlaybackStopper(() => { interrupted = true; stopper(); }),
      onSpeaking: () => {
        if (!isCurrent() || spoken) return;
        spoken = true;
        onStarted();
        noteTtsStarted(text, assistantEntryId);
        voiceConversationRuntimeMachine.transitionToSpeaking({ controlSessionId: sessionId });
      },
    });
  } catch (error) {
    if (!isCurrent() || interrupted) return;
    // Only speech failed. Keep the native turn and its pending request alive
    // while retiring the failed capture through the usual failure cleanup.
    await surfaceLocalVoiceTurnFailure(
      sessionId, new VoiceMachineFailure('tts_failed', 'tts_failed', error), admission, captureAttempt,
    );
  } finally { noteTtsStopped(); }
  if (!isCurrent() || interrupted) return;
  voiceConversationRuntimeMachine.transitionToThinking({ controlSessionId: sessionId });
  if (!listen || !spoken || !isCaptureInputEnabled(admission, captureAttempt)) return;
  if (localVoiceCaptureOwner.isCaptureActive(sessionId)) {
    voiceConversationRuntimeMachine.transitionToListening({ controlSessionId: sessionId });
    return;
  }
  await voiceConversationRuntimeMachine.rearmListening({
    controlSessionId: sessionId,
    startListening: signal => startCaptureForAdmission(admission, captureAttempt, signal),
  });
}

async function resumeNativeVoiceListening(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
): Promise<void> {
  const sessionId = captureAttempt.controlSessionId;
  if (!isCaptureInputEnabled(admission, captureAttempt)
    || getCurrentLocalRuntimeCompatState().status !== 'idle'
    || voiceConversationRuntimeMachine.getSnapshot().error) return;
  if (await activeNativePermissionInput?.resumeReadout()) return;
  if (!isCaptureInputEnabled(admission, captureAttempt)) return;
  if (localVoiceCaptureOwner.isCaptureActive(sessionId)) {
    // Keep duplex input which may already contain the next utterance.
    voiceConversationRuntimeMachine.transitionToListening({ controlSessionId: sessionId });
  } else if (voiceConversationBindingResolver.resolveByControlSessionId({ controlSessionId: sessionId })?.transcriptMode === 'native_session') {
    await voiceConversationRuntimeMachine.rearmListening({
      controlSessionId: sessionId,
      startListening: signal => startCaptureForAdmission(admission, captureAttempt, signal),
    });
  }
}

function startNativePermissionInput(admission: LocalVoiceCaptureAdmission, captureAttempt: LocalVoiceCaptureAttempt): void {
  const sessionId = captureAttempt.controlSessionId;
  activeNativePermissionInput?.dispose();
  activeNativePermissionInput = null;
  activeNativePermissionInput = createNativeVoicePermissionInput({
    controlSessionId: sessionId,
    signal: admission.captureAbortController.signal,
    readVoiceAgentHandle: () => voiceAgentSessions.readVoiceAgentHandle(sessionId),
    isConversationTurnPending: () => activeTurnAbortSessionId === sessionId,
    readOut: (text, listen, isCurrent, onStarted) => readNativeTurnMessage(admission, captureAttempt, text, listen, isCurrent, onStarted),
    commitTranscript: (text, localId) => voiceAgentSessions.commitUserTranscript(sessionId, text, localId),
    onResponding: () => voiceConversationRuntimeMachine.transitionToThinking({ controlSessionId: sessionId }),
    onResponseSettled: async result => {
      const failure = !result.ok ? result.error : null;
      const stopped = result.ok && result.decision === 'abort';
      const scopedAcknowledgement = result.ok ? result.acknowledgement : undefined;
      const acknowledgement = scopedAcknowledgement ?? (stopped ? t('voice.readiness.permissionCommandStopped')
        : t(result.ok && result.decision === 'approved' ? 'approvals.status.approved' : 'approvals.status.rejected'));
      if (result.ok) {
        voiceAgentSessions.appendAttemptContextUpdate(sessionId,
          `Native permission response: ${JSON.stringify({ decision: result.decision })}. ${acknowledgement}`);
      }
      const pendingTurn = activeTurnAbortSessionId === sessionId ? inFlight : null;
      if (pendingTurn && !failure) {
        // A settled permission response must not wait for the Agent's turn.
        // Its final can rearm the current capture, including a recovered one.
        const settlement = pendingTurn.then(
          async () => {
            if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
            if (stopped || scopedAcknowledgement) {
              await readNativeTurnMessage(admission, captureAttempt,
                acknowledgement, false, () => true, () => {});
              if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
              transitionVoiceRuntimeToIdle({ controlSessionId: sessionId });
            }
            await resumeNativeVoiceListening(admission, captureAttempt);
          },
          async turnError => {
            if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
            await surfaceLocalVoiceTurnFailure(sessionId, turnError, admission, captureAttempt);
          },
        );
        fireAndForget(settlement, { tag: 'voice.nativePermission.turnSettlement' });
        return;
      }
      if (failure && pendingTurn) {
        activeTurnAbortController?.abort();
        await pendingTurn.catch(() => {});
      }
      if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
      if (failure) {
        recordVoiceRuntimeFailure('local_conversation', 'provider_error', 'provider_error', readSafeVoiceRuntimeFailureCode(failure) ?? 'provider_error', undefined, undefined, readSafeVoiceRuntimeFailureFacts(failure).failureCause);
        await readNativeTurnMessage(admission, captureAttempt,
          `${t('approvals.decisionError')} ${t('voice.readiness.permissionTapRequired')}`, false, () => true, () => {});
      } else if (result.ok && !pendingTurn) {
        await readNativeTurnMessage(admission, captureAttempt,
          acknowledgement,
          false, () => true, () => {});
      }
      if (failure || !pendingTurn) {
        if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
        transitionVoiceRuntimeToIdle({ controlSessionId: sessionId });
        await resumeNativeVoiceListening(admission, captureAttempt);
      }
    },
  });
}

async function runVoiceTurnWithSendFailureHandling(
  sessionId: string,
  runner: (signal: AbortSignal) => Promise<void>,
): Promise<void> {
  const turn = submitVoiceTurn(sessionId, runner);
  currentVoiceTurn = turn;
  try {
    await turn;
  } finally {
    if (currentVoiceTurn === turn) currentVoiceTurn = null;
  }
}

async function submitVoiceTurn(
  sessionId: string,
  runner: (signal: AbortSignal) => Promise<void>,
): Promise<void> {
  const admission = readCaptureAdmission(sessionId);
  const captureAttempt = admission?.captureAttempt;
  let startsPlaybackCapture = false;
  const permissionInput = activeNativePermissionInput;
  permissionInput?.beginTurn();
  try {
    const ttsSettings = admission
      ? parseLocalVoiceTtsSettings(resolveLocalVoiceAdapterSettings(admission.captureAttempt.settings).config?.tts)
      : null;
    startsPlaybackCapture = !!admission && admission.inputEnabled && isEndpointDrivenCaptureProvider(admission.captureAttempt.provider)
      && isVoiceBargeInEnabled(admission.captureAttempt.settings)
      && ttsSettings?.autoSpeakReplies !== false
      && !localVoiceCaptureOwner.isCaptureActive(sessionId);
    // Rearm duplex input alongside the submitted turn: microphone readiness
    // must not delay dispatch. Observe startup immediately, including failures
    // which settle after End has retired this admission.
    const playbackCapture = admission && captureAttempt && startsPlaybackCapture
      ? startCaptureForAdmission(admission, captureAttempt, admission.captureAbortController.signal).catch(error => {
        if (!isCaptureAttemptCurrent(admission, captureAttempt) || isAbortedVoiceTurnError(error)) return;
        throw error;
      })
      : Promise.resolve();
    const binding = voiceConversationBindingResolver.resolveByControlSessionId({ controlSessionId: sessionId });
    try {
      await runAbortableVoiceTurn(sessionId, async signal => {
        await Promise.all([playbackCapture, runner(signal)]);
      });
    } catch (error) {
      const code = readSafeVoiceRuntimeFailureCode(error);
      const responseInput = readCaptureAdmission(sessionId) ? activeNativePermissionInput : permissionInput;
      if (code === 'usage_limit' && binding?.transcriptMode === 'native_session' && admission && captureAttempt) {
        if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
        // Read the same localized refusal that remains in the compact surface.
        // The native Run owns any retained recovery; Voice retires only capture.
        await readNativeTurnMessage(admission, captureAttempt,
          presentVoiceUsageLimitMessage(classifyVoiceMachineError(error, { kind: 'provider_error' }).usageLimit), false, () => true, () => {});
        if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
        throw error;
      } else if (code !== 'claude_error_during_execution'
        || await responseInput?.waitForResponseSettlement() !== 'denied') throw error;
      recordVoiceRuntimeFailure('local_conversation', 'provider_error', 'provider_error', code, undefined, undefined, readSafeVoiceRuntimeFailureFacts(error).failureCause);
    }
    beginAutomaticCurrentUiContextUpdates(sessionId);
    if (admission && captureAttempt) await resumeNativeVoiceListening(admission, captureAttempt);
  } catch (error) {
    if (isAbortedVoiceTurnError(error)) {
      return;
    }
    await surfaceLocalVoiceTurnFailure(sessionId, error, admission, captureAttempt);
    throw error;
  }
}

async function surfaceLocalVoiceTurnFailure(
  sessionId: string,
  error: unknown,
  admission?: LocalVoiceCaptureAdmission | null,
  captureAttempt?: LocalVoiceCaptureAttempt,
): Promise<void> {
  if (admission && captureAttempt) {
    if (!isCaptureAttemptCurrent(admission, captureAttempt)) throw error;
    // Release the complete capture before publishing a failure without Stop.
    // The native Run and its pending Session request retain their own lifetime.
    detachCaptureCurrentUiContext(sessionId);
    abortCaptureAdmission(sessionId);
    await localVoiceCaptureOwner.stopSession(sessionId);
    if (!isCaptureAdmissionCurrent(admission)) throw error;
    closeInputLevel();
    releaseCaptureAdmission(sessionId);
  }
  const microphoneFailureKind = isMicPermissionDeniedError(error)
    ? 'mic_permission_denied'
    : isMicrophoneUnavailableError(error) ? 'mic_unavailable' : undefined;
  transitionVoiceRuntimeToIdle({
    controlSessionId: sessionId,
    reason: readSafeVoiceRuntimeFailureCode(error) ?? microphoneFailureKind ?? 'send_failed',
    ...(error instanceof VoiceMachineFailure ? { kind: error.kind } : microphoneFailureKind ? { kind: microphoneFailureKind } : {}),
    cause: error,
  });
}

/**
 * The words join the Session's draft for the person to send, and no reply follows.
 * A hands-free call listens on; any other call ends.
 */
async function deliverTranscriptToComposer(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
  text: string,
  rearm?: () => Promise<boolean>,
): Promise<boolean> {
  if (!captureAttempt.toComposer) return false;
  const sessionId = captureAttempt.controlSessionId;
  try {
    const directAddress = getLocalVoiceVisualSessionAddress();
    const serverId = (directAddress?.sessionId === sessionId ? directAddress.serverId : null)
      ?? resolveServerIdForSessionIdFromLocalState(storage.getState(), sessionId) ?? getActiveServerSnapshot().serverId;
    const preparingPicture = prepareLocalVoiceSessionPicture({ sessionId, serverId }, admission.captureAbortController.signal);
    const picture = preparingPicture ? await preparingPicture : null;
    if (!picture || !await picture.stage(text)) {
      if (!isCaptureAttemptCurrent(admission, captureAttempt)) return true;
      const { appendSessionDraftText } = await import('@/components/sessions/composer/sessionDraftAppendAction');
      await appendSessionDraftText({ sessionId, serverId, text });
    }
  } catch (error) {
    await surfaceLocalVoiceTurnFailure(sessionId, error, admission, captureAttempt);
    throw error;
  }
  if (isCaptureAttemptCurrent(admission, captureAttempt) && !await rearm?.()) await stopLocalVoiceSession();
  return true;
}

function surfaceRecordedAudioCleanupFailure(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
): void {
  const current = voiceConversationRuntimeMachine.getSnapshot();
  if (current.controlSessionId !== captureAttempt.controlSessionId) {
    return;
  }
  // End Voice aborts and later releases this attempt while its recorded STT
  // cleanup can still settle. The failure remains an observable terminal fact
  // for that same session, but cannot regain live-turn authority.
  const endedAttempt = admission.captureAbortController.signal.aborted
    && (current.state === 'ending' || current.state === 'disconnected');
  if (!endedAttempt && (
    !isCaptureAdmissionCurrent(admission)
    || admission.captureAttempt !== captureAttempt
    || current.state === 'ending'
    || current.state === 'disconnected'
  )) return;
  transitionVoiceRuntimeToIdle({
    controlSessionId: captureAttempt.controlSessionId,
    reason: 'recording_cleanup_failed',
    kind: 'provider_error',
  });
}

async function stopAndSendRecordedTurn(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
): Promise<void> {
  const sessionId = captureAttempt.controlSessionId;
  if (
    !isCaptureAttemptCurrent(admission, captureAttempt)
    || captureAttempt.provider !== 'recorded_audio'
  ) {
    return;
  }
  const privacy = readPrivateEntryMediaSignal();
  const dispatch = prepareVoiceTextTurn({ sessionId, playbackController, voiceAgentSessions });
  const permissionResponse = activeNativePermissionInput?.captureResponse();
  voiceConversationRuntimeMachine.transitionToTranscribing({ controlSessionId: sessionId });
  let uri: string | null = null;
  let artifactCleanup: RecordedAudioArtifactCleanup | null = null;
  try {
    try {
      const stopped = await localVoiceCaptureOwner.stopCapture({
        sessionId,
        provider: captureAttempt.provider,
      });
      resetInputLevel();
      uri = stopped.provider === 'recorded_audio' ? stopped.uri : null;
      if (uri) {
        artifactCleanup = createRecordedAudioArtifactCleanup(deleteRecordedAudioArtifact);
        artifactCleanup.admit(uri);
      }
    } catch {
      if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
      transitionVoiceRuntimeToIdle({
        controlSessionId: sessionId,
        reason: 'recording_stop_failed',
      });
      return;
    }

    if (!uri) {
      if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
      transitionVoiceRuntimeToIdle({
        controlSessionId: sessionId,
        reason: 'recording_uri_missing',
      });
      return;
    }

    if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
    if (privacy.aborted) {
      transitionVoiceRuntimeToIdle({ controlSessionId: sessionId });
      return;
    }

    let text: string | null = null;
    const transcription = mergeAbortSignals([admission.captureAbortController.signal, privacy]);
    try {
      text = await recordedAudioTranscriptionController.transcribe({
        sessionId,
        uri,
        executionMachineId: captureAttempt.executionMachineId,
        settings: captureAttempt.settings,
        signal: transcription.signal,
      });
    } catch (error) {
      if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
      if (privacy.aborted) {
        transitionVoiceRuntimeToIdle({ controlSessionId: sessionId });
        return;
      }
      if (error instanceof MissingBundledSpeechCredentialError) {
        transitionVoiceRuntimeToIdle({
          controlSessionId: sessionId,
          reason: 'missing_stt_api_key',
        });
        throw error;
      }
      transitionVoiceRuntimeToIdle({
        controlSessionId: sessionId,
        reason: resolveRecordedAudioTranscriptionFailureReason(error),
      });
      return;
    } finally {
      transcription.dispose();
    }

    if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
    if (privacy.aborted) {
      transitionVoiceRuntimeToIdle({ controlSessionId: sessionId });
      return;
    }
    if (permissionResponse && await permissionResponse(text ?? '')) return;
    if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
    if (!text) {
      transitionVoiceRuntimeToIdle({ controlSessionId: sessionId });
      await resumeNativeVoiceListening(admission, captureAttempt);
      return;
    }
    if (await deliverTranscriptToComposer(admission, captureAttempt, text)) return;
    const control = resolveDirectedVoicePlaybackControl(text);
    if (control === 'stop') stopSpokenSharedWork();
    if (control === 'stop' || control === 'stop_speaking'
      || ((control === 'take_over' || control === 'pause') && await holdSharedWork(admission, captureAttempt, control))) {
      if (isCaptureInputEnabled(admission, captureAttempt)) {
        transitionVoiceRuntimeToIdle({ controlSessionId: sessionId });
        await resumeNativeVoiceListening(admission, captureAttempt);
      }
      return;
    }
    const currentUiContext = admission.currentUiContext;
    await runVoiceTurnWithSendFailureHandling(sessionId, (signal) =>
      dispatch({
        settings: captureAttempt.settings,
        userText: text,
        onTtsStarted: noteTtsStarted,
        onAssistantFinalAvailable: noteAssistantFinalAvailable,
        onTtsStopped: noteTtsStopped,
        waitForPendingReadout: activeNativePermissionInput?.waitForPendingReadout,
        signal,
        ...(currentUiContext ? { currentUiContext } : {}),
      }),
    );
  } finally {
    const cleanupResult = await artifactCleanup?.cleanup();
    if (cleanupResult?.kind === 'failed') {
      surfaceRecordedAudioCleanupFailure(admission, captureAttempt);
    }
  }
}

async function stopSttAndSend(
  admission: LocalVoiceCaptureAdmission,
  captureAttempt: LocalVoiceCaptureAttempt,
  provider: Extract<LocalVoiceCaptureProvider, 'device' | 'local_neural'>,
  playbackInput?: 'stop_only' | 'submit',
): Promise<void> {
  const sessionId = captureAttempt.controlSessionId;
  if (!isCaptureAttemptCurrent(admission, captureAttempt)) {
    return;
  }
  if (captureAttempt.provider !== provider) {
    transitionVoiceRuntimeToIdle({
      controlSessionId: sessionId,
      reason: 'recording_stop_failed',
    });
    return;
  }
  const privacy = readPrivateEntryMediaSignal();
  const dispatch = prepareVoiceTextTurn({ sessionId, playbackController, voiceAgentSessions });
  const speechTurnSeq = admission.speechTurnSeq;
  admission.speechTurnSeq = undefined;
  const permissionResponse = activeNativePermissionInput?.captureResponse(speechTurnSeq);
  voiceConversationRuntimeMachine.transitionToTranscribing({ controlSessionId: sessionId });

  const endpointDecision = await localVoiceCaptureOwner.stopEndpointDrivenCapture({
    adaptiveConfig: resolveAdaptiveInterruptionConfig(),
    provider,
    sessionId,
  });
  resetInputLevel();
  if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;

  if (privacy.aborted) {
    transitionVoiceRuntimeToIdle({ controlSessionId: sessionId });
    await resumeNativeVoiceListening(admission, captureAttempt);
    return;
  }
  if (endpointDecision.kind === 'ignore') {
    if (voiceConversationRuntimeMachine.getSnapshot().error) {
      return;
    }
    if (permissionResponse) {
      await permissionResponse('');
      return;
    }
    if (!await maybeRearmHandsFreeCapture(admission, endpointDecision.followUp)) {
      if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
      transitionVoiceRuntimeToIdle({ controlSessionId: sessionId });
      await resumeNativeVoiceListening(admission, captureAttempt);
    }
    if (endpointDecision.reason === 'empty_transcript' && isCaptureInputEnabled(admission, admission.captureAttempt)) {
      voiceConversationRuntimeMachine.setCaptureNotice({
        controlSessionId: sessionId,
        notice: createVoiceMachineError({ kind: 'provider_error', reason: endpointDecision.reason }),
      });
    }
    return;
  }

  if (permissionResponse && await permissionResponse(endpointDecision.transcript)) return;
  if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
  if (await deliverTranscriptToComposer(admission, captureAttempt, endpointDecision.transcript,
    () => maybeRearmHandsFreeCapture(admission, endpointDecision.followUp))) return;

  const control = playbackInput === undefined
    ? resolveDirectedVoicePlaybackControl(endpointDecision.transcript)
    : null;
  if (control === 'stop') stopSpokenSharedWork();
  if (playbackInput === 'stop_only' || control === 'stop' || control === 'stop_speaking'
    || ((control === 'take_over' || control === 'pause') && await holdSharedWork(admission, captureAttempt, control))) {
    if (!await maybeRearmHandsFreeCapture(admission, endpointDecision.followUp)
      && isCaptureAttemptCurrent(admission, captureAttempt)) {
      transitionVoiceRuntimeToIdle({ controlSessionId: sessionId });
      await resumeNativeVoiceListening(admission, captureAttempt);
    }
    return;
  }

  await runVoiceTurnWithSendFailureHandling(sessionId, (signal) =>
    dispatch({
      settings: captureAttempt.settings,
      userText: endpointDecision.transcript,
      speechTurnSeq,
      onTtsStarted: noteTtsStarted,
      onAssistantFinalAvailable: noteAssistantFinalAvailable,
      onTtsStopped: noteTtsStopped,
      waitForPendingReadout: activeNativePermissionInput?.waitForPendingReadout,
      signal,
      ...(admission.currentUiContext ? { currentUiContext: admission.currentUiContext } : {}),
    }),
  );

  if (await maybeRearmHandsFreeCapture(admission, endpointDecision.followUp)) {
    return;
  }
}

export async function stopLocalVoiceAgent(sessionId: string): Promise<void> {
  localVoiceCaptureOwner.clearHandsFree({ sessionId, provider: 'device' });
  localVoiceCaptureOwner.clearHandsFree({ sessionId, provider: 'local_neural' });
  await voiceAgentSessions.stop(sessionId);
}

export function readLocalVoiceSpokenPictureDestination(sessionId: string): string | undefined {
  if (sessionId !== VOICE_AGENT_GLOBAL_SESSION_ID) return undefined;
  const handle = voiceAgentSessions.readVoiceAgentHandle(sessionId);
  return handle?.accountLifetime.isCurrent() && !handle.signal?.aborted ? handle.voiceImageDestination : undefined;
}

export function isLocalVoiceAgentActive(sessionId: string): boolean {
  return voiceAgentSessions.isActive(sessionId);
}

export function appendLocalVoiceAgentAttemptContextUpdate(sessionId: string, update: string): void {
  const settings = storage.getState().settings as any;
  const resolvedSessionId = resolveLocalConversationControlSessionId(settings, sessionId);
  voiceAgentSessions.appendAttemptContextUpdate(resolvedSessionId, update);
}

export function appendLocalVoiceAgentAutomaticUiContextUpdate(sessionId: string, update: string): void {
  const settings = storage.getState().settings as any;
  const resolvedSessionId = resolveLocalConversationControlSessionId(settings, sessionId);
  voiceAgentSessions.appendAutomaticUiContextUpdate(resolvedSessionId, update);
}

async function persistLocalVoiceAgentAssistantText(sessionId: string, text: string): Promise<string | null> {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return null;

  const binding =
    voiceConversationBindingResolver.resolveByControlSessionId({ controlSessionId: sessionId })
    ?? voiceConversationBindingResolver.resolveByConversationSessionId({ conversationSessionId: sessionId })
    ?? null;
  const conversationSessionId = typeof binding?.conversationSessionId === 'string' ? binding.conversationSessionId.trim() : '';
  if (!conversationSessionId) return null;

  return await persistVoiceConversationSpokenAssistantText({
    conversationSessionId,
    text: trimmed,
  });
}

export function readLocalVoiceInputDeviceLabel(controlSessionId: string): string | undefined {
  return localVoiceCaptureOwner.getInputDeviceLabel(controlSessionId);
}

/** Waits until neither the person nor Voice has the floor; false when there was nothing to wait for. */
async function waitForQuietMoment(admission: LocalVoiceCaptureAdmission): Promise<boolean> {
  let waited = false;
  while (isCaptureAdmissionCurrent(admission) && !admission.captureAbortController.signal.aborted) {
    const { state } = voiceConversationRuntimeMachine.getSnapshot();
    const busy = inFlight ?? currentVoiceTurn ?? liveUtterance?.ended
      ?? (state === 'speaking' || state === 'transcribing'
        ? new Promise<void>(resolve => {
          const unsubscribe = useVoiceConversationRuntimeStore.subscribe(() => { unsubscribe(); resolve(); });
        })
        : null);
    if (!busy) break;
    waited = true;
    await busy.catch(() => {});
  }
  return waited;
}

export function announceLocalVoiceAgentAssistantText(sessionId: string, text: string, admit?: () => boolean, exact?: ExactAnnouncement): void {
  const settings = storage.getState().settings;
  const controlSessionId = resolveLocalConversationControlSessionId(settings, sessionId);
  const admission = readCaptureAdmission(controlSessionId);
  const binding = voiceConversationBindingResolver.resolveByControlSessionId({ controlSessionId });
  if (!admission || binding?.transcriptMode !== 'native_session') {
    if (!exact) fireAndForget(persistLocalVoiceAgentAssistantText(sessionId, text), { tag: 'voice.assistantAnnouncement.persist' });
    return;
  }
  // A part that keeps changing still has one thing to say.
  const key = exact ?? text;
  const alreadyWaits = waitingAnnouncements.has(key);
  waitingAnnouncements.set(key, admit);
  if (alreadyWaits) return;
  const requestedEpoch = playbackController.captureEpoch();
  // A delegated Session can finish after the carrier Voice turn has settled.
  // Its sync announcement still uses the active attempt's playback and rearm.
  // Announcements keep their order and never talk over the person or a reply.
  const announcement = announcementTail.then(async () => {
    const waited = await waitForQuietMoment(admission);
    const shouldSpeak = waitingAnnouncements.get(key);
    waitingAnnouncements.delete(key);
    if (shouldSpeak?.() === false || exact?.signal.aborted) return;
    if (await activeNativePermissionInput?.waitForPendingReadout()) return;
    await readNativeTurnMessage(admission, admission.captureAttempt, text, true,
      () => !exact || !exact.signal.aborted && shouldSpeak?.() !== false, exact?.heard ?? (() => {}),
      waited ? playbackController.captureEpoch() : requestedEpoch, exact?.shownOnCard);
  });
  announcementTail = announcement.catch(() => {});
  fireAndForget(announcement, { tag: 'voice.nativeSession.announce' });
}

export function prepareLocalVoiceAgentTextTurn(sessionId: string, text: string): (
  durableDispatch?: Readonly<{ localId: string; deliveryCommand: 'interrupt_and_send' }>,
  onAccepted?: () => Promise<void>,
) => Promise<void> {
  const trimmed = text.trim();
  const saved = storage.getState().settings;
  const voice = voiceSettingsParse(saved.voice);
  // Automatic answers typed words in text; the turn itself carries that choice to every speech owner.
  const settings = readVoiceSpokenReplies(voice) === 'automatic' ? { ...saved, voice: { ...voice, spokenReplies: 'off' as const } } : saved;
  const resolvedSessionId = resolveLocalConversationControlSessionId(settings, sessionId);
  const currentUiContext = readCaptureCurrentUiContext(resolvedSessionId);
  const dispatch = prepareVoiceTextTurn({ sessionId: resolvedSessionId, playbackController, voiceAgentSessions });
  return async (durableDispatch, onAccepted) => {
    if (!trimmed) return;
    await runVoiceTurnWithSendFailureHandling(resolvedSessionId, signal => dispatch({
      settings, userText: trimmed,
      onTtsStarted: noteTtsStarted,
      onAssistantFinalAvailable: noteAssistantFinalAvailable,
      onTtsStopped: noteTtsStopped,
      waitForPendingReadout: activeNativePermissionInput?.waitForPendingReadout,
      signal, durableDispatch, onUserTranscriptAccepted: onAccepted,
      ...(currentUiContext ? { currentUiContext } : {}),
    }));
  };
}

export async function sendLocalVoiceAgentTextTurn(
  sessionId: string,
  text: string,
  durableDispatch?: Readonly<{ localId: string; deliveryCommand: 'interrupt_and_send' }>,
  onAccepted?: () => Promise<void>,
): Promise<void> {
  return prepareLocalVoiceAgentTextTurn(sessionId, text)(durableDispatch, onAccepted);
}

export async function sendLocalVoiceAgentTextUpdate(sessionId: string, update: string | VoiceHostTextNow, context?: string, admit?: () => boolean): Promise<void> {
  if (typeof update === 'function' && update.exact) {
    announceLocalVoiceAgentAssistantText(sessionId, update().text, admit, update.exact);
    return;
  }
  const settings = storage.getState().settings as any;
  const resolvedSessionId = resolveLocalConversationControlSessionId(settings, sessionId);
  const currentUiContext = readCaptureCurrentUiContext(resolvedSessionId);
  if (admit) {
    // Words that can wait never cut off the person or a reply.
    const admission = readCaptureAdmission(resolvedSessionId);
    if (admission) await waitForQuietMoment(admission);
    if (!admit()) return;
  }
  const { text, continuesPersonTurn } = readVoiceHostText(update);
  const userText = text.trim();
  if (!userText) return;
  await runVoiceTurnWithSendFailureHandling(resolvedSessionId, (signal) =>
    sendVoiceTextTurnImpl({
      sessionId: resolvedSessionId,
      settings,
      userText,
      ...(context ? { context } : {}),
      playbackController,
      voiceAgentSessions: {
        sendTurn: (nextSessionId, userText, opts) =>
          voiceAgentSessions.sendInterruptingTextUpdate(nextSessionId, userText, opts),
        stop: (nextSessionId) => voiceAgentSessions.stop(nextSessionId),
      },
      turnOrigin: 'synthetic',
      ...(continuesPersonTurn ? { continuesPersonTurn } : {}),
      onTtsStarted: noteTtsStarted,
      onAssistantFinalAvailable: noteAssistantFinalAvailable,
      onTtsStopped: noteTtsStopped,
      waitForPendingReadout: activeNativePermissionInput?.waitForPendingReadout,
      signal,
      ...(currentUiContext ? { currentUiContext } : {}),
    }),
  );
}

async function runAbortableVoiceTurn(sessionId: string, runner: (signal: AbortSignal) => Promise<void>): Promise<void> {
  const controller = new AbortController();
  if (activeTurnAbortController) {
    try {
      activeTurnAbortController.abort();
    } catch {
      // ignore
    }
  }
  activeTurnAbortController = controller;
  activeTurnAbortSessionId = sessionId;
  try {
    await runner(controller.signal);
  } catch (error) {
    // A concurrent capture failure retires the submitted turn's response wait
    // and playback as well as surfacing the original capture error.
    controller.abort();
    throw error;
  } finally {
    if (activeTurnAbortController === controller) {
      activeTurnAbortController = null;
      activeTurnAbortSessionId = null;
    }
  }
}

async function settleEndingTransition(
  controlSessionId: string,
  work: () => Promise<void>,
): Promise<void> {
  voiceConversationRuntimeMachine.transitionToEnding({ controlSessionId });
  try {
    await work();
  } finally {
    const currentSnapshot = voiceConversationRuntimeMachine.getSnapshot();
    voiceConversationRuntimeMachine.transitionToDisconnected({
      controlSessionId,
      error: currentSnapshot.controlSessionId === controlSessionId ? currentSnapshot.error : null,
    });
  }
}

/** Retire only input and output; submitted turns and their context retain their admission. */
export async function prepareLocalVoiceForReadAloud(): Promise<void> {
  localVoicePreparationAttemptGuard.cancel();
  localVoicePreparationAbortController?.abort();
  localVoicePreparationAbortController = null;
  playbackController.interrupt();
  noteTtsStopped();
  const admission = captureAdmission;
  if (admission) admission.inputEnabled = false;
  closeInputLevel();
  const snapshot = voiceConversationRuntimeMachine.getSnapshot();
  const controlSessionId = admission?.controlSessionId
    ?? (snapshot.adapterId === null ? snapshot.controlSessionId : null);
  if (!controlSessionId) return;
  if (
    snapshot.adapterId === null
    && snapshot.controlSessionId === controlSessionId
    && snapshot.state !== 'disconnected'
    && snapshot.state !== 'ending'
    && snapshot.state !== 'error'
    && snapshot.state !== 'mic_error'
  ) {
    voiceConversationRuntimeMachine.transitionToConnected({ controlSessionId });
  }
  await localVoiceCaptureOwner.stopSession(controlSessionId, { mode: 'read_aloud' });
}

export async function abortLocalVoiceTurn(sessionId: string, resumeListening = false): Promise<void> {
  const current = getCurrentLocalRuntimeCompatState();
  const settings = storage.getState().settings as any;
  const resolvedSessionId = resolveLocalConversationControlSessionId(settings, sessionId);
  if (!current.sessionId) return;
  if (current.sessionId !== resolvedSessionId) return;
  const snapshot = voiceConversationRuntimeMachine.getSnapshot();
  if (
    snapshot.state === 'disconnected'
    || snapshot.state === 'ending'
    || snapshot.state === 'error'
    || snapshot.state === 'mic_error'
  ) {
    return;
  }

  if (resumeListening && snapshot.state === 'speaking') interruptPlaybackForBargeIn();
  else playbackController.interrupt();
  noteTtsStopped();
  // Cancelling a response keeps the call connected. `ending` is reserved for
  // retiring the call; projecting it here falsely announced a new connection
  // while the daemon acknowledged the cancelled turn.
  voiceConversationRuntimeMachine.transitionToConnected({ controlSessionId: resolvedSessionId });
  if (activeTurnAbortController && activeTurnAbortSessionId === resolvedSessionId) {
    try {
      activeTurnAbortController.abort();
    } catch {
      // ignore
    }
  }

  const admission = readCaptureAdmission(resolvedSessionId);
  const captureAttempt = admission?.captureAttempt;
  if (inFlight) {
    await inFlight.catch(() => {});
  }
  if (resumeListening && admission && captureAttempt) await resumeNativeVoiceListening(admission, captureAttempt);
}

export async function setLocalVoiceMuted(sessionId: string, muted: boolean): Promise<void> {
  const current = getCurrentLocalRuntimeCompatState();
  const settings = storage.getState().settings as any;
  const resolvedSessionId = resolveLocalConversationControlSessionId(settings, sessionId);
  if (!current.sessionId) return;
  if (current.sessionId !== resolvedSessionId) return;

  try {
    if (!await localVoiceCaptureOwner.setMuted({ muted, sessionId: resolvedSessionId })) return;
  } catch (error) {
    // Provider-managed capture could not prove the requested physical mute.
    // Retire the existing attempt through its canonical owner rather than
    // publish a mute fact while recognition may still be live.
    await stopLocalVoiceSession().catch(() => undefined);
    throw error;
  }
  if (muted) resetInputLevel();
  voiceConversationRuntimeMachine.setMuted({
    controlSessionId: resolvedSessionId,
    adapterId: null,
    attemptId: null,
    micMuted: muted,
  });
}

export async function toggleLocalVoiceTurn(
  sessionId: string,
  currentUiContext?: VoiceCurrentUiToolPort,
  requestedTargetSessionAddress?: SessionAddress | null,
  conversationSelection?: import('@/voice/binding/voiceConversationBindingTypes').VoiceConversationSelection,
  onConversationSelection?: (selection: import('@/voice/binding/voiceConversationBindingTypes').VoiceConversationSelection) => void,
  onAgentSelection?: VoiceAgentSelectionObserver,
): Promise<void> {
  const initialSettings = storage.getState().settings as any;
  if (!isLocalVoiceProviderSelected(initialSettings)) {
    return;
  }
  const controlSessionId = resolveLocalConversationControlSessionId(initialSettings, sessionId);

  // The runtime machine is the single lifecycle source; derive the realtime
  // session snapshot from it (the transport no longer keeps a private snapshot).
  // The machine slot is shared, so only treat it as a live realtime call when
  // the realtime adapter actually owns it — a local session (ownerless slot)
  // projects `disconnected` for the realtime adapter id and must not block here.
  const machineSnapshot = getVoiceConversationRuntimeSnapshot();
  const machineOwnerId = machineSnapshot.adapterId;
  const machineOwner = machineOwnerId
    ? getVoiceAdapterRegistry().get(machineOwnerId)
    : null;
  // A non-null machine owner is non-local by contract. Consult its semantic
  // registration when present; unknown owners fail closed as realtime so a
  // newly added/temporarily unavailable adapter cannot overlap the mic.
  const ownerEngineKind = machineOwner?.engineKind ?? (machineOwnerId ? 'realtime' : null);
  const realtimeSessionSnapshot = machineOwnerId && ownerEngineKind === 'realtime'
    ? deriveLocalVoiceSessionSnapshot(machineOwnerId, ownerEngineKind, machineSnapshot)
    : null;
  if (
    realtimeSessionSnapshot
    && (realtimeSessionSnapshot.status === 'connected' || realtimeSessionSnapshot.status === 'connecting')
  ) {
    // Avoid audio-session conflicts: local voice should not start while a realtime call is active.
    return;
  }

  const initialState = getCurrentLocalRuntimeCompatState();
  const { config: initialConfig } = resolveLocalVoiceAdapterSettings(initialSettings);
  const initialProvider = resolveLocalVoiceCaptureProvider(initialSettings);
  const initialBargeInDecision = localVoiceCaptureOwner.resolveManualBargeInAction({
    bargeInEnabled: isVoiceBargeInEnabled(initialSettings),
    currentSessionId: initialState.sessionId,
    currentStatus: initialState.status,
    handsFree: isHandsFreeCaptureEnabled(initialSettings, initialProvider, initialConfig),
    provider: initialProvider,
    requestedSessionId: controlSessionId,
  });

  if (initialBargeInDecision.kind === 'noop' && initialBargeInDecision.reason === 'barge_in_disabled') {
    return;
  }

  if (initialState.status === 'sending' || initialState.status === 'transcribing') {
    // A fresh Start supersedes finite work, even if its provider ignores abort.
    // End releases capture and invalidates playback without joining that work.
    await stopLocalVoiceSession();
  } else if (inFlight && !machineSnapshot.error && initialBargeInDecision.kind !== 'interrupt_and_rearm') {
    await inFlight;
  }

  const current = getCurrentLocalRuntimeCompatState();
  const startLocalVoiceAgentOnConnect = (params: Readonly<{ settings: any; config: any; captureReady: Promise<void> }>): void => {
    const { config } = params;
    if (config?.conversationMode !== 'agent') return;
    const admission = readCaptureAdmission(controlSessionId);
    if (!admission) return;
    const captureAttempt = admission.captureAttempt;
    const playbackEpoch = playbackController.captureEpoch();

    const welcome = voiceSettingsParse(params.settings?.voice).welcome;
    const shouldWelcome = welcome.enabled && welcome.mode === 'immediate' && config?.tts?.autoSpeakReplies !== false;
    // Explicit Start acquires the Run; prewarm controls its readiness handshake.

    fireAndForget(
      (async () => {
        const registerPlaybackStopper =
          playbackController.registerStopper.captureAttempt?.() ?? playbackController.registerStopper;
        const networkTimeoutMs = resolveVoiceNetworkTimeoutMs(config?.networkTimeoutMs, 15_000);
        if (shouldWelcome) {
          const assistantText = await voiceAgentSessions.ensureRunningAndMaybeWelcome(controlSessionId);
          await params.captureReady;
          if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
          beginAutomaticCurrentUiContextUpdates(controlSessionId);
          const text = typeof assistantText === 'string' ? assistantText.trim() : '';
          if (text && !await activeNativePermissionInput?.waitForPendingReadout()) {
            const assistantEntryId = await persistLocalVoiceAgentAssistantText(controlSessionId, text);
            // A spoken turn admitted during startup owns playback and its call phase.
            if (!isCaptureAttemptCurrent(admission, captureAttempt)
              || !playbackController.isEpochCurrent(playbackEpoch)
              || activeTurnAbortSessionId === controlSessionId) return;
            await speakAssistantText({
              sessionId,
              text,
              settings: params.settings,
              networkTimeoutMs,
              registerPlaybackStopper,
              onSpeaking: () => {
                noteTtsStarted(text, assistantEntryId);
                voiceConversationRuntimeMachine.transitionToSpeaking({ controlSessionId });
              },
            });
            noteTtsStopped();
            if (!isCaptureAttemptCurrent(admission, captureAttempt)
              || !playbackController.isEpochCurrent(playbackEpoch)) return;
            transitionVoiceRuntimeToIdle({ controlSessionId });
            await resumeNativeVoiceListening(admission, captureAttempt);
          }
          return;
        }

        await voiceAgentSessions.ensureRunning(controlSessionId);
        await params.captureReady;
        if (!isCaptureAttemptCurrent(admission, captureAttempt)) return;
        beginAutomaticCurrentUiContextUpdates(controlSessionId);
      })().catch(async error => {
        if (isUnsupportedVoiceAgentPrewarmError(error)) return;
        await surfaceLocalVoiceTurnFailure(controlSessionId, error, admission, captureAttempt);
      }),
      { tag: 'localVoiceEngine.startLocalVoiceAgentOnConnect' },
    );
  };

  const prewarmDaemonVoiceInferenceOnConnect = (params: Readonly<{ settings: any }>): void => {
    if (VOICE_RUNTIME_CONFIG_DEFAULTS.daemonInference.warmOnVoiceHomeAttach !== true) {
      return;
    }

    activeDaemonWarmAbortController?.abort();
    const warmAbortController = new AbortController();
    activeDaemonWarmAbortController = warmAbortController;
    const warmPromise = warmDaemonVoiceInferenceOnVoiceHomeAttach({
        settings: params.settings,
        sessionId: controlSessionId,
        signal: warmAbortController.signal,
      }).finally(() => {
        if (activeDaemonWarmAbortController === warmAbortController) {
          activeDaemonWarmAbortController = null;
        }
      });
    fireAndForget(
      warmPromise,
      {
        tag: 'localVoiceEngine.prewarmDaemonVoiceInferenceOnConnect',
        onError: (error) => {
          const current = voiceConversationRuntimeMachine.getSnapshot();
          if (
            current.controlSessionId !== controlSessionId
            || current.state === 'disconnected'
            || current.state === 'ending'
            || current.state === 'error'
            || current.state === 'mic_error'
          ) {
            return;
          }
          surfaceRecoverableVoiceCaptureError({
            controlSessionId,
            reason: `daemon_voice_inference_${readDaemonVoiceInferenceClientErrorCode(error)}`,
            cause: error,
          });
        },
      },
    );
  };

  if (current.status === 'speaking') {
    const settings = storage.getState().settings as any;
    const { config } = resolveLocalVoiceAdapterSettings(settings);
    const provider = resolveLocalVoiceCaptureProvider(settings);
    const activeControlSessionId = resolveLocalConversationControlSessionId(settings, sessionId);
    const bargeInDecision = localVoiceCaptureOwner.resolveManualBargeInAction({
      bargeInEnabled: isVoiceBargeInEnabled(settings),
      currentSessionId: current.sessionId,
      currentStatus: current.status,
      handsFree: isHandsFreeCaptureEnabled(settings, provider, config),
      provider,
      requestedSessionId: activeControlSessionId,
    });
    if (bargeInDecision.kind !== 'interrupt_and_rearm') {
      return;
    }

    interruptPlaybackForBargeIn();
    noteTtsStopped();
    if (inFlight) {
      await inFlight.catch(() => {});
    }

    prewarmDaemonVoiceInferenceOnConnect({ settings });
    if (!await ensureLocalConversationBindingForSession(settings, sessionId, requestedTargetSessionAddress, conversationSelection, onConversationSelection, onAgentSelection)) {
      return;
    }
    const operation = startLocalVoiceCapture({
      sessionId: resolveLocalConversationControlSessionId(settings, bargeInDecision.sessionId),
      interrupted: true,
      ...(currentUiContext ? { currentUiContext } : {}),
    }).finally(() => {
      if (inFlight === operation) inFlight = null;
    });
    inFlight = operation;
    startLocalVoiceAgentOnConnect({ settings, config, captureReady: operation });
    await operation;
    return;
  }

  // Stop retains a terminal error for diagnostics; a fresh Start must still acquire a new capture.
  if (current.status === 'idle' || current.status === 'error') {
    const precedingTurn = inFlight;
    const settings = storage.getState().settings as any;
    const { config } = resolveLocalVoiceAdapterSettings(settings);
    prewarmDaemonVoiceInferenceOnConnect({ settings });
    if (!await ensureLocalConversationBindingForSession(settings, sessionId, requestedTargetSessionAddress, conversationSelection, onConversationSelection, onAgentSelection)) {
      return;
    }
    const operation = startLocalVoiceCapture({
      sessionId: controlSessionId,
      ...(currentUiContext ? { currentUiContext } : {}),
    }).finally(() => {
      if (inFlight === operation) inFlight = null;
    });
    if (!precedingTurn) inFlight = operation;
    startLocalVoiceAgentOnConnect({ settings, config, captureReady: operation });
    await operation;
    return;
  }

  if (current.status === 'recording') {
    if (current.sessionId) await commitLocalVoiceInput(current.sessionId);
  }
}

/** Submit only the current capture; a stale Send can never start a microphone. */
export async function commitLocalVoiceInput(sessionId: string): Promise<void> {
  const current = getCurrentLocalRuntimeCompatState();
  if (current.status !== 'recording' || current.sessionId !== sessionId) return;
  const precedingTurn = inFlight;
  if (precedingTurn && !activeNativePermissionInput?.canAccept()) {
    await precedingTurn;
    return;
  }
  const admission = readCaptureAdmission(sessionId);
  if (!admission) return;
  const captureAttempt = admission.captureAttempt;
  const provider = captureAttempt.provider;
  if (provider === 'device' || provider === 'local_neural') {
    localVoiceCaptureOwner.clearHandsFree({ provider, sessionId });
  }
  const operation = (provider === 'recorded_audio'
    ? stopAndSendRecordedTurn(admission, captureAttempt)
    : stopSttAndSend(admission, captureAttempt, provider)).finally(() => {
    if (inFlight === operation) inFlight = null;
  });
  if (!precedingTurn) inFlight = operation;
  await operation;
}

export async function stopLocalVoiceSession(reason?: 'continued_elsewhere', signal?: AbortSignal): Promise<void> {
  // A Voice Home carrier may still be resolving before capture starts. Fence
  // that work before reading the machine so a late completion cannot revive
  // the microphone after Stop (including a same-session retry).
  localVoicePreparationAttemptGuard.cancel();
  localVoicePreparationAbortController?.abort();
  localVoicePreparationAbortController = null;
  activeDaemonWarmAbortController?.abort();
  activeDaemonWarmAbortController = null;
  const current = getCurrentLocalRuntimeCompatState();
  if (!current.sessionId) {
    releaseCaptureAdmission();
    return;
  }

  const activeSessionId = current.sessionId;
  const endingOperation = inFlight;
  // The UI-context subscription carries the admitting Account's authority.
  // Revoke it synchronously; native capture cleanup may yield while the next
  // Account is already publishing through the shared current-UI port.
  detachCaptureCurrentUiContext(activeSessionId);
  // Recorded STT is an attempt-local asynchronous boundary. Cancel it before
  // any teardown can yield, and retain the same admission as its currentness
  // owner until capture cleanup releases the lease.
  abortCaptureAdmission(activeSessionId);
  await settleEndingTransition(activeSessionId, async () => {
    playbackController.interrupt();
    noteTtsStopped();
    let captureCleanupError: unknown = null;
    // Capture the admitted run before native cleanup yields across a Home/Account switch.
    let agentCleanupError: unknown = null;
    let unconfirmedStop: VoiceRunStopUnconfirmedError | null = null;
    const agentStop = voiceAgentSessions.stop(activeSessionId, reason, signal).catch(error => {
      if (error instanceof VoiceRunStopUnconfirmedError) unconfirmedStop = error;
      else if (signal) agentCleanupError = error;
    });

    if (activeTurnAbortController && activeTurnAbortSessionId === activeSessionId) {
      try {
        activeTurnAbortController.abort();
      } catch {
        // ignore
      }
      activeTurnAbortController = null;
      activeTurnAbortSessionId = null;
    }

    try {
      await localVoiceCaptureOwner.stopSession(activeSessionId);
    } catch (error) {
      // Capture cleanup reports its own error fact. End Voice must still
      // complete the independent input and Local Agent teardown below before
      // the original cleanup failure reaches the caller.
      captureCleanupError = error;
    }
    voiceConversationRuntimeMachine.setMuted({
      controlSessionId: activeSessionId,
      adapterId: null,
      attemptId: null,
      micMuted: false,
    });
    // Invalidate the attempt-bound input writer so late mic frames cannot
    // revive the visual after teardown.
    closeInputLevel();

    if (typeof activeSessionId === 'string' && activeSessionId.trim().length > 0) {
      try {
        await agentStop;
      } catch {
        // ignore
      }
    }
    // Release only after capture/session cleanup, but before the runtime
    // publishes disconnected and a configured provider switch may start its
    // replacement capture path synchronously.
    releaseCaptureAdmission(activeSessionId);
    if (captureCleanupError) {
      throw captureCleanupError;
    }
    if (agentCleanupError) throw agentCleanupError;
    if (unconfirmedStop) {
      // Local capture is released. Keep remote uncertainty visible as recovery,
      // rather than either claiming a remote Stop or retaining a Start barrier.
      transitionVoiceRuntimeToIdle({ controlSessionId: activeSessionId,
        reason: 'voice_previous_session_stop_failed', kind: 'provider_error', cause: unconfirmedStop });
    } else if (voiceConversationRuntimeMachine.getSnapshot().error?.reason === 'voice_previous_session_stop_failed') {
      // A later acknowledged Stop (or a confirmed gone target) retires the
      // retained uncertainty rather than preserving a stale recovery prompt.
      voiceConversationRuntimeMachine.transitionToDisconnected({ controlSessionId: activeSessionId, error: null });
    }
  }).finally(() => {
    releaseCaptureAdmission(activeSessionId);
    // Retired finite work may settle later, but cannot retain or clear the
    // replacement attempt's operation slot.
    if (inFlight === endingOperation) inFlight = null;
  });
}
