import type {
  BundledAdmittedCanonicalTranscriptPersistenceEvent,
  BundledDirectMediaBindingOwnership,
  BundledRealtimeProviderRuntimeConfig,
  BundledRealtimeProviderRuntimeHost,
  BundledRetiringDirectMediaTranscriptDrain,
  BundledVoiceProviderMediaPort,
} from './bundledConversationRuntimeContract';
import { readVoiceProviderCredentialRemediationCode } from '@happier-dev/protocol/voice/providerOperations';
import { HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE, hostedVoiceDeadlineCauseSchema, type HostedVoiceDeadlineCause } from '@happier-dev/protocol/voice/hostedVoice';
import type { VoiceRealtimeJsonValue } from '@happier-dev/protocol/voice/realtime/events';
import type {
  PluginVoiceAgentSessionRealtimeService,
  VoiceProviderExecutionAuthority,
  VoiceRealtimeConnection,
} from '@happier-dev/plugin-sdk/voice/client';
import {
  createVoiceTextTurnRejectedBeforeEffectError,
  type BundledVoiceRuntimeContribution,
  type VoiceAdapterController,
  type VoiceHostAuthoredContextScope,
  type VoiceHostTextNow,
  readVoiceHostText,
  type VoiceSessionSnapshot,
} from '@/voice/session/types';
import type { VoiceConnectionCloseReason } from '@/voice/runtime/connection/VoiceRealtimeConnection';
import type { VoiceToolFollowUp } from '@/voice/runtime/controller/VoiceConversationController';
import { cleanupBoundAgentSessionRealtimeService } from '@/voice/runtime/agentRealtime/createAgentSessionRealtimeService';
import type {
  VoiceRealtimePreparedSession,
  VoiceRealtimeProtocolAdapter,
} from '@/voice/runtime/protocol/VoiceRealtimeProtocolAdapter';
import { createRealtimeBargeInCoordinator } from '@/voice/runtime/realtime/createRealtimeBargeInCoordinator';
import type { DirectedVoicePlaybackControl } from '@/voice/runtime/input/resolveBackchannelDecision';
import { isPrivateEntryOpen, readPrivateEntryMediaSignal, subscribeToPrivateEntry } from '@/components/ui/forms/privateEntry';
import { ensureInterruptionWordSegmentationAvailable } from '@/voice/runtime/input/segmentInterruptionWords';
import { createWebVadController } from '@/voice/runtime/input/WebVadController';
import { resolveVoiceMachineErrorKind } from '@/voice/runtime/machine/voiceMachineError';
import { resolveVoiceMachineErrorTranslationKey } from '@/voice/runtime/machine/voiceMachineErrorCopy';
import { translateVoiceReadiness } from '@/voice/settings/panels/voiceProviderReadinessPresentation';
import { speakDeviceText } from '@/voice/local/speakDeviceText';
import { VOICE_RUNTIME_CONFIG_DEFAULTS } from '@/voice/runtime/voiceRuntimeConfigDefaults';
import { markVoiceConversationAssistantTurnInterrupted } from '@/voice/transcript/voiceTurnInterruption';
import { isCanonicalVoiceTranscriptPersistenceEvent } from '@/voice/transcript/voiceConversationTranscript';
import { isPermissionDeniedMicrophoneError } from '@/utils/platform/microphonePermissions';
import { randomUUID } from '@/platform/randomUUID';
import type { VoiceVisualFeatureRegistration } from '@/voice/visual/registerVoiceVisualFeature';
import { admitRealtimeVisualTurn, finishVoiceVisualTurn } from '@/voice/visual/voiceVisualTurn';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { t } from '@/text';
import type { SpokenActionTurnOrigin } from '@/voice/tools/executeSpokenAction';
import {
  classifyHostedVoiceHandshakeError,
  normalizeVoiceRuntimeFailureCode,
  readSafeVoiceRuntimeFailureCode,
  readSafeVoiceRuntimeFailureFacts,
  recordVoiceRuntimeFailure,
  type VoiceRuntimeFailureDiagnosticReason,
  type VoiceRuntimeFailureCause,
} from '@/voice/runtime/voiceRuntimeFailureCode';
import type { VoiceMachineErrorKind } from '@/voice/runtime/machine/voiceConversationRuntimeTypes';
import { normalizeSessionAddress, type SessionAddress } from '@/sync/domains/session/sessionAddress';
import type { VoiceConversationSelection } from '@/voice/binding/voiceConversationBindingTypes';

function readRequest(value: VoiceRealtimeJsonValue): Readonly<Record<string, VoiceRealtimeJsonValue>> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Readonly<Record<string, VoiceRealtimeJsonValue>>
    : {};
}

function readConversationSelection(value: VoiceRealtimeJsonValue | undefined): VoiceConversationSelection | undefined {
  if (value === undefined) return undefined;
  const selection = readRequest(value);
  if (selection.kind === 'new' && typeof selection.creationKey === 'string' && selection.creationKey.trim()) {
    return { kind: 'new', creationKey: selection.creationKey };
  }
  const raw = selection.conversationSessionAddress;
  const record = raw === undefined ? {} : readRequest(raw);
  const address = normalizeSessionAddress(record.serverId, record.sessionId);
  return selection.kind === 'continue' && address ? { kind: 'continue', conversationSessionAddress: address } : undefined;
}

export function readRequestedTargetSessionAddress(
  request: VoiceRealtimeJsonValue,
): SessionAddress | null {
  if (!request || typeof request !== 'object' || Array.isArray(request) || !('requestedTargetSessionAddress' in request)) return null;
  const target = request.requestedTargetSessionAddress;
  if (!target || typeof target !== 'object' || Array.isArray(target)) return null;
  const targetRecord = target as Readonly<Record<string, VoiceRealtimeJsonValue>>;
  return normalizeSessionAddress(targetRecord.serverId, targetRecord.sessionId);
}

/** Asked only to tell the result, the model made one up when the tool was just a step on the way. */
const askToFinishRequest = (toolNames: readonly string[]): string => `You used ${toolNames.join(' and ')} for an earlier request, `
  + 'but the person went on speaking before you answered it. Finish that request now. If its result does not answer it yet, use more tools first; never guess. '
  + 'Then answer in one short sentence, without repeating what you already said.';

function abortIfRequested(signal: AbortSignal): void {
  if (signal.aborted) throw Object.assign(new Error('voice_attempt_aborted'), { name: 'AbortError' });
}

function isProviderSettingsSetupDeclineCode(code: unknown): code is
  | 'realtime_byo_not_configured'
  | 'realtime_agent_update_required' {
  return code === 'realtime_byo_not_configured' || code === 'realtime_agent_update_required';
}

function readActionableSetupDeclineCode(error: unknown): string | null {
  const remediationCode = readVoiceProviderCredentialRemediationCode(error);
  if (remediationCode) return remediationCode;
  const candidate = error as { code?: unknown } | null;
  const code = candidate?.code;
  return isProviderSettingsSetupDeclineCode(code) ? code : null;
}

type ActiveTranscriptAttempt = {
  controlSessionId: string;
  controllerAttemptId: number | null;
  conversationSessionId: string | null;
  epoch: number | null;
  attemptIdentity: string | null;
  lastSequence: number;
  sequenceOffsetBySource: Map<string, number>;
  stopPromise: Promise<void> | null;
};

type TypedTurnQueue = {
  tail: Promise<void>;
  abortController: AbortController;
};

function createTypedTurnQueue(): TypedTurnQueue {
  return {
    tail: Promise.resolve(),
    abortController: new AbortController(),
  };
}

async function waitForTypedTurnPredecessor(
  predecessor: Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) {
    throw createVoiceTextTurnRejectedBeforeEffectError(
      new Error('voice_transcript_attempt_ownership_mismatch'),
      'runtime_disposed_before_delivery',
    );
  }
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(createVoiceTextTurnRejectedBeforeEffectError(
        new Error('voice_transcript_attempt_ownership_mismatch'),
        'runtime_disposed_before_delivery',
      ));
    };
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    signal.addEventListener('abort', onAbort, { once: true });
    void predecessor.then(
      () => {
        cleanup();
        resolve();
      },
      () => {
        cleanup();
        resolve();
      },
    );
  });
}

/**
 * Provider-neutral first-party realtime composition. Provider packages own wire
 * semantics and media drivers; this owner centralizes app machine, mic, binding,
 * transcript, tool, context, and teardown behavior.
 */
export function createBundledRealtimeProviderRuntime(
  host: BundledRealtimeProviderRuntimeHost,
  config: BundledRealtimeProviderRuntimeConfig,
): BundledVoiceRuntimeContribution {
  const providerId = config.providerId;
  const toolExposure = config.execution.kind === 'direct_media' ? 'voice_assistant' : 'current_ui_only';
  const usesProviderManagedMic = config.microphoneMode === 'provider_managed';
  let runtime: ReturnType<BundledRealtimeProviderRuntimeHost['createConversationController']> | null = null;
  type ResourceAttempt = {
    microphoneMode: BundledRealtimeProviderRuntimeConfig['microphoneMode'];
    audioModeLease: Readonly<{ release(): Promise<void> }> | null;
    directMediaConversation: Readonly<{
      controlSessionId: string;
      conversationSessionId: string;
      transcriptAttemptIdentity: string;
      targetSessionAddress: SessionAddress | null;
      retiringTranscriptDrain: BundledRetiringDirectMediaTranscriptDrain | null;
      bindingOwnership: BundledDirectMediaBindingOwnership | null;
    }> | null;
    transcriptCarrierRebindPromise: Promise<void> | null;
    transcriptCarrierRebindDrain: BundledRetiringDirectMediaTranscriptDrain | null;
    micRequested: boolean;
    inputMuted: boolean;
    holdCaptureOpen: boolean | null;
    appliedInputMuted: boolean;
    inputMuteTail: Promise<void>;
    preparePromise: Promise<void | Readonly<{ kind: 'declined'; code: string }>> | null;
    releasePromise: Promise<void> | null;
    /** The last `isAnswering` told to the adapter's subscribers. */
    answering: boolean;
    silentSince: number | null;
    inUseVoice: VoiceSessionSnapshot['inUseVoice'];
    preparedInstructionsFor: VoiceSessionSnapshot['preparedInstructionsFor'];
  };
  const resourceAttempts = new Map<number, ResourceAttempt>();
  const directMediaReleaseByAttemptIdentity = new Map<string, Promise<void>>();
  let inputLevelWriter: ReturnType<BundledRealtimeProviderRuntimeHost['openLevelWriter']> | null = null;
  let outputLevelWriter: ReturnType<BundledRealtimeProviderRuntimeHost['openLevelWriter']> | null = null;
  let outputLevelSourceId: string | null = null;
  let disposed = false;
  const isCurrentGeneration = (): boolean => host.isCurrentGeneration?.() !== false;
  let disposePromise: Promise<void> | null = null;
  let activeStartAttempt: Readonly<{
    onConversationSelection?: (selection: VoiceConversationSelection) => void;
    startMuted?: boolean;
  }> | null = null;
  /**
   * Whether a machine port already named the current start's outcome. It keeps
   * the unsettled-outcome record below from duplicating a decline or failure the
   * machine (and therefore the surface) already carries.
   */
  let startOutcomeNamed = false;
  const recordMachinePortFailure = (
    outcome: 'declined' | 'failed',
    kind: string,
    reason: string,
    diagnosticReason?: VoiceRuntimeFailureDiagnosticReason,
    providerCode?: string,
    failureCause?: VoiceRuntimeFailureCause,
  ): void => {
    startOutcomeNamed = true;
    recordVoiceRuntimeFailure(providerId, outcome, kind, reason, diagnosticReason, providerCode, failureCause);
  };
  /**
   * Guards already recorded for the current Start, keyed by attempt and guard.
   *
   * A refused transcript event repeats for every later event of the same turn,
   * so the record is bounded to one line per guard per controller attempt and
   * reset by the next Start. It never carries transcript text.
   */
  const recordedTranscriptDrops = new Set<string>();
  const recordTranscriptDrop = (
    attemptId: number,
    kind: string,
    reason: string,
    failureCause?: VoiceRuntimeFailureCause,
  ): void => {
    const key = `${attemptId}:${kind}`;
    if (recordedTranscriptDrops.has(key)) return;
    recordedTranscriptDrops.add(key);
    recordVoiceRuntimeFailure(providerId, 'transcript_dropped', kind, reason, undefined, undefined, failureCause);
  };
  type VisualConnection = Readonly<{
    attemptId: string | null;
    connection: VoiceRealtimeConnection;
    feature: Promise<VoiceVisualFeatureRegistration | null> | null;
    signal: AbortSignal;
  }> & {
    /** The feature once it is there, so that Stop reaches it at once. */
    ready?: VoiceVisualFeatureRegistration | null;
  };
  let visualConnection: VisualConnection | null = null;
  let stopPublishingSharedContext: (() => void) | undefined;
  let spokenObservation: AbortController | null = null;
  let bargeInCoordinator: ReturnType<typeof createRealtimeBargeInCoordinator> | null = null;
  let activeTranscriptAttempt: ActiveTranscriptAttempt | null = null;
  let activeTypedTurnAcceptanceBarrier: Promise<void> | null = null;
  const pendingAdmittedPersistenceCustodyByAttemptIdentity = new Map<
    string,
    Set<Promise<void>>
  >();
  const trackAdmittedPersistenceCustody = (
    attemptIdentity: string,
    custody: Promise<void>,
  ): void => {
    let pending = pendingAdmittedPersistenceCustodyByAttemptIdentity.get(attemptIdentity);
    if (!pending) {
      pending = new Set();
      pendingAdmittedPersistenceCustodyByAttemptIdentity.set(attemptIdentity, pending);
    }
    pending.add(custody);
    const forget = (): void => {
      if (!pending?.delete(custody)) return;
      if (
        pending.size === 0
        && pendingAdmittedPersistenceCustodyByAttemptIdentity.get(attemptIdentity) === pending
      ) {
        pendingAdmittedPersistenceCustodyByAttemptIdentity.delete(attemptIdentity);
      }
    };
    void custody.then(forget, forget);
  };
  const settleAdmittedPersistenceCustody = async (attemptIdentity: string): Promise<void> => {
    for (;;) {
      const pending = pendingAdmittedPersistenceCustodyByAttemptIdentity.get(attemptIdentity);
      if (!pending || pending.size === 0) return;
      await Promise.allSettled([...pending]);
      if (
        pendingAdmittedPersistenceCustodyByAttemptIdentity.get(attemptIdentity) === pending
        && pending.size === 0
      ) {
        return;
      }
    }
  };
  let typedTurnQueue = createTypedTurnQueue();
  const retireTypedTurnQueue = (): void => {
    typedTurnQueue.abortController.abort();
    typedTurnQueue = createTypedTurnQueue();
  };
  let activeHostedLease: Readonly<{
    controlSessionId: string;
    expiresAtMs: number;
    deadlineCause: HostedVoiceDeadlineCause;
    reservedSeconds?: number;
  }> | null = null;
  // The Hosted lease the adapter published on its prepared session: its signed deadline and cause.
  const readHostedLease = (safeMetadata: VoiceRealtimePreparedSession['safeMetadata']) => {
    const metadata = safeMetadata && typeof safeMetadata === 'object' && !Array.isArray(safeMetadata)
      ? safeMetadata as Readonly<Record<string, VoiceRealtimeJsonValue>>
      : {};
    return metadata.billingMode === 'happier' && typeof metadata.expiresAtMs === 'number' && Number.isFinite(metadata.expiresAtMs)
      ? { expiresAtMs: metadata.expiresAtMs,
          deadlineCause: hostedVoiceDeadlineCauseSchema.safeParse(metadata.deadlineCause).data ?? 'voice_lease_expired',
          ...(typeof metadata.reservedSeconds === 'number' ? { reservedSeconds: metadata.reservedSeconds } : {}) }
      : null;
  };
  /** The call whose limit was said: connecting again after a lost connection does not say it twice. */
  let limitSaidForAttempt: number | null = null;
  let hostedLeaseWarningTimer: ReturnType<typeof setTimeout> | null = null;
  let hostedLeaseExpiryTimer: ReturnType<typeof setTimeout> | null = null;
  const clearHostedLeaseNotices = (): void => {
    if (hostedLeaseWarningTimer) clearTimeout(hostedLeaseWarningTimer);
    if (hostedLeaseExpiryTimer) clearTimeout(hostedLeaseExpiryTimer);
    hostedLeaseWarningTimer = null;
    hostedLeaseExpiryTimer = null;
  };
  const scheduleHostedLeaseNotices = (controlSessionId: string, attemptId: number): void => {
    clearHostedLeaseNotices();
    const lease = activeHostedLease;
    if (!lease || lease.controlSessionId !== controlSessionId) return;
    const remainingMs = lease.expiresAtMs - Date.now();
    if (!Number.isFinite(remainingMs) || remainingMs <= 0) return;
    const admission = { controlSessionId, attemptId, providerId,
      ...(lease.reservedSeconds === undefined ? {} : { reservedSeconds: lease.reservedSeconds }) };
    if (limitSaidForAttempt !== attemptId) {
      limitSaidForAttempt = attemptId;
      host.presentHostedLeaseNotice({
        ...admission,
        phase: 'started',
        remainingMs,
      });
    }
    const warningDelayMs = remainingMs - 60_000;
    if (warningDelayMs <= 0) {
      host.presentHostedLeaseNotice({
        ...admission,
        phase: 'expiring',
        remainingMs,
      });
    } else {
      hostedLeaseWarningTimer = setTimeout(() => {
        host.presentHostedLeaseNotice({
          ...admission,
          phase: 'expiring',
          remainingMs: Math.max(0, lease.expiresAtMs - Date.now()),
        });
      }, warningDelayMs);
    }
    hostedLeaseExpiryTimer = setTimeout(() => {
      if (lease.reservedSeconds !== undefined && runtime?.getOwnedControlSessionId() === controlSessionId) {
        fireAndForget(runtime.fail(lease.deadlineCause), { tag: 'VoiceConversation.hostedLeaseExpiry' });
        return;
      }
      host.presentHostedLeaseNotice({
        ...admission,
        phase: 'expired',
        remainingMs: 0,
      });
    }, remainingMs);
  };
  const mic = host.createMicSession({
    onFailure(failure) {
      if (runtime?.getOwnedControlSessionId()) {
        fireAndForget(runtime.fail(failure.kind), { tag: 'VoiceConversation.microphoneFailure' });
      }
    },
    onLevel(level: number) {
      inputLevelWriter?.write(level);
    },
  });
  const createResourceAttempt = (): ResourceAttempt => ({
    microphoneMode: config.microphoneMode,
    audioModeLease: null,
    directMediaConversation: null,
    transcriptCarrierRebindPromise: null,
    transcriptCarrierRebindDrain: null,
    micRequested: false,
    // A Start that asked for a closed microphone is muted before any resource exists.
    inputMuted: activeStartAttempt?.startMuted === true,
    holdCaptureOpen: null,
    appliedInputMuted: false,
    inputMuteTail: Promise.resolve(),
    preparePromise: null,
    releasePromise: null,
    answering: false,
    silentSince: null,
    inUseVoice: undefined,
    preparedInstructionsFor: undefined,
  });
  // Provider mute hooks may control one physical capture resource shared by
  // consecutive controller attempts. The public hook has no cancellation
  // signal, so an entered operation cannot safely overlap a replacement. Keep
  // attempt-local desired/applied state and serialization, and fail a newer
  // attempt closed before provider capture construction while the retired
  // attempt's external side effect remains unsettled.
  let activeProviderInputMuteAttempt: ResourceAttempt | null = null;
  const retireUnpreparedResourceAttempt = (attemptId: number): void => {
    const attempt = resourceAttempts.get(attemptId);
    if (!attempt || attempt.preparePromise !== null || attempt.releasePromise !== null) return;
    resourceAttempts.delete(attemptId);
    const hasNewerMicOwner = [...resourceAttempts].some(
      ([candidateAttemptId, candidate]) => (
        candidateAttemptId > attemptId
        && candidate.inputMuted
        && candidate.releasePromise === null
      ),
    );
    if (!usesProviderManagedMic && !hasNewerMicOwner) mic.setMuted(false);
  };
  const settleInputMute = (
    controlSessionId: string,
    attemptId: number,
    attempt: ResourceAttempt,
    readMuted: () => boolean,
  ): Promise<boolean | null> => {
    const operation = attempt.inputMuteTail.then(async () => {
      const applyInputMute = async (): Promise<boolean | null> => {
        const activeRuntime = runtime;
        if (
          disposed
          || !activeRuntime
          || resourceAttempts.get(attemptId) !== attempt
          || attempt.releasePromise !== null
          || activeRuntime.getOwnedControlSessionId() !== controlSessionId
          || activeRuntime.getOwnedAttemptId() !== attemptId
        ) {
          return null;
        }
        const muted = readMuted();
        await config.setInputMuted?.(isPrivateEntryOpen() || (attempt.holdCaptureOpen === null ? muted : !attempt.holdCaptureOpen));
        return muted;
      };
      if (!config.setInputMuted) return await applyInputMute();
      if (
        activeProviderInputMuteAttempt
        && activeProviderInputMuteAttempt !== attempt
      ) {
        throw Object.assign(new Error('voice_input_mute_failed'), {
          code: 'voice_input_mute_failed',
        });
      }
      activeProviderInputMuteAttempt = attempt;
      try {
        return await applyInputMute();
      } finally {
        if (activeProviderInputMuteAttempt === attempt) {
          activeProviderInputMuteAttempt = null;
        }
      }
    });
    attempt.inputMuteTail = operation.then(() => undefined, () => undefined);
    return operation;
  };
  const closeOutputLevelWriter = (): void => {
    const outputWriter = outputLevelWriter;
    outputLevelWriter = null;
    outputWriter?.close();
  };
  const closeLevelWriters = (): void => {
    const inputWriter = inputLevelWriter;
    inputLevelWriter = null;
    outputLevelSourceId = null;
    inputWriter?.close();
    closeOutputLevelWriter();
  };
  const protocol: VoiceRealtimeProtocolAdapter = Object.freeze({
    ...config.protocol,
    async prepare(input) {
      try {
        const attempt = resourceAttempts.get(input.attemptId) ?? createResourceAttempt();
        resourceAttempts.set(input.attemptId, attempt);
        const prepared = await config.protocol.prepare(input);
        if (attempt && !input.signal.aborted && !disposed && isCurrentGeneration()
          && resourceAttempts.get(input.attemptId) === attempt && attempt.releasePromise === null
          && runtime?.getOwnedAttemptId() === input.attemptId) {
          attempt.inUseVoice = prepared.kind === 'prepared' ? prepared.inUseVoice : undefined;
          attempt.preparedInstructionsFor = prepared.kind === 'prepared' ? prepared.preparedInstructionsFor : undefined;
        }
        return prepared;
      } catch (error) {
        const declineCode = readActionableSetupDeclineCode(error);
        if (declineCode) return { kind: 'declined', code: declineCode };
        throw error;
      }
    },
  });

  const beginTranscriptProjection = (input: Readonly<{
    controlSessionId: string;
    attemptId: number;
  }>): Readonly<{
    conversationSessionId: string;
    epoch: number;
    attemptIdentity: string;
  }> => {
    const transcriptAttempt = activeTranscriptAttempt;
    if (!transcriptAttempt || transcriptAttempt.controlSessionId !== input.controlSessionId) {
      throw new Error('voice_transcript_attempt_ownership_mismatch');
    }
    if (
      transcriptAttempt.controllerAttemptId !== null
      && input.attemptId < transcriptAttempt.controllerAttemptId
    ) {
      throw new Error('voice_transcript_attempt_ownership_mismatch');
    }
    const conversationSessionId = host.resolveConversationSessionId(
      input.controlSessionId,
      providerId,
    );
    if (!conversationSessionId) throw new Error('voice_transcript_conversation_unavailable');
    if (
      transcriptAttempt.controllerAttemptId === input.attemptId
      && transcriptAttempt.conversationSessionId === conversationSessionId
      && transcriptAttempt.epoch !== null
      && transcriptAttempt.attemptIdentity !== null
    ) {
      return Object.freeze({
        conversationSessionId,
        epoch: transcriptAttempt.epoch,
        attemptIdentity: transcriptAttempt.attemptIdentity,
      });
    }
    const attempt = host.beginTranscriptAttempt({ conversationSessionId });
    if (attempt === null) throw new Error('voice_transcript_attempt_epoch_unavailable');
    transcriptAttempt.controllerAttemptId = input.attemptId;
    transcriptAttempt.conversationSessionId = conversationSessionId;
    transcriptAttempt.epoch = attempt.epoch;
    transcriptAttempt.attemptIdentity = attempt.attemptIdentity;
    return Object.freeze({
      conversationSessionId,
      epoch: attempt.epoch,
      attemptIdentity: attempt.attemptIdentity,
    });
  };

  const resolveInterruptionPolicy = (capabilities: ReturnType<typeof config.resolveSurfaceCapabilities>) => {
    if (capabilities?.interruptionPolicy === 'provider_immediate') return 'provider_immediate';
    return capabilities?.bargeInEnabled === true
      ? capabilities.interruptionPolicy ?? 'client_two_stage'
      : 'disabled';
  };
  let interruptionPolicyProjection: {
    settings: ReturnType<typeof host.getSettings>;
    policy: ReturnType<typeof resolveInterruptionPolicy>;
  } | undefined;
  const getInterruptionPolicy = () => {
    const settings = host.getSettings();
    if (interruptionPolicyProjection && interruptionPolicyProjection.settings === settings) {
      return interruptionPolicyProjection.policy;
    }
    const policy = resolveInterruptionPolicy(config.resolveSurfaceCapabilities(settings));
    interruptionPolicyProjection = { settings, policy };
    return policy;
  };
  const isClientBargeInEnabled = () => getInterruptionPolicy() === 'client_two_stage';
  const endLocalSpeechCandidate = ({ sessionId }: { sessionId: string }): void => {
    if (sessionId === String(runtime?.getOwnedAttemptId())) bargeInCoordinator?.onLocalSpeechEnded();
  };
  let webVad: ReturnType<typeof createWebVadController> | null = null;
  const getWebVad = () => webVad ??= createWebVadController({
    onSpeechCandidateStart: ({ sessionId }) => {
      if (sessionId === String(runtime?.getOwnedAttemptId()) && !mic.isMuted()) {
        bargeInCoordinator?.onLocalSpeechStarted();
      }
    },
    onEndpointSignal: endLocalSpeechCandidate,
    onSpeechCandidateFalseAlarm: endLocalSpeechCandidate,
  });
  const resources = Object.freeze({
    async preflight(input: Readonly<{
      controlSessionId: string; attemptId: number; request: VoiceRealtimeJsonValue; signal: AbortSignal;
    }>) {
      const request = readRequest(input.request);
      if (request.textOnly !== true && isClientBargeInEnabled()) {
        ensureInterruptionWordSegmentationAvailable();
      }
      const targetSessionAddress = readRequestedTargetSessionAddress(request);
      const conversationSelection = readConversationSelection(request.conversationSelection);
      if (config.execution.kind === 'direct_media') {
        // Provider preparation needs the carrier's persistence authority, but
        // must still precede microphone/audio acquisition. Keep carrier custody
        // in this existing pre-media phase and its incumbent release owner.
        const attempt = resourceAttempts.get(input.attemptId) ?? createResourceAttempt();
        resourceAttempts.set(input.attemptId, attempt);
        const acquiring = (async () => {
          const acquired = await host.acquireDirectMediaConversation({
            adapterId: providerId, controlSessionId: input.controlSessionId,
            requestedTargetSessionAddress: targetSessionAddress,
            ...(conversationSelection?.kind === 'continue' ? { continuationSessionAddress: conversationSelection.conversationSessionAddress } : {}),
          });
          attempt.directMediaConversation = Object.freeze({
            controlSessionId: input.controlSessionId, conversationSessionId: acquired.conversationSessionId,
            transcriptAttemptIdentity: beginTranscriptProjection(input).attemptIdentity,
            targetSessionAddress, retiringTranscriptDrain: null,
            bindingOwnership: acquired.bindingOwnership ?? null,
          });
          abortIfRequested(input.signal);
        })();
        attempt.preparePromise = acquiring;
        try { await acquiring; }
        finally { if (attempt.preparePromise === acquiring) attempt.preparePromise = null; }
        return;
      }
      await host.ensureBound({
        adapterId: providerId,
        controlSessionId: input.controlSessionId,
        requestedTargetSessionAddress: targetSessionAddress,
        signal: input.signal,
        conversationSelection,
        onConversationSelection: activeStartAttempt?.onConversationSelection,
      });
      abortIfRequested(input.signal);
      beginTranscriptProjection(input);
    },
    async prepare(input: Readonly<{
      controlSessionId: string; attemptId: number; request: VoiceRealtimeJsonValue; signal: AbortSignal;
      session: VoiceRealtimePreparedSession;
    }>) {
      if (config.execution.kind === 'direct_media') {
        const transcriptAttempt = activeTranscriptAttempt;
        if (
          !transcriptAttempt
          || transcriptAttempt.controlSessionId !== input.controlSessionId
          || (
            transcriptAttempt.controllerAttemptId !== null
            && input.attemptId < transcriptAttempt.controllerAttemptId
          )
        ) {
          throw new Error('voice_transcript_attempt_ownership_mismatch');
        }
      }
      const existingAttempt = resourceAttempts.get(input.attemptId);
      if (existingAttempt?.preparePromise) {
        return await existingAttempt.preparePromise;
      }
      const attempt: ResourceAttempt = existingAttempt ?? createResourceAttempt();
      resourceAttempts.set(input.attemptId, attempt);
      if (!usesProviderManagedMic) attempt.microphoneMode = input.session.microphoneMode ?? config.microphoneMode;
      const usesHostWebRtcMic = attempt.microphoneMode === 'host_webrtc';
      const usesHostPcmCapture = attempt.microphoneMode === 'host_pcm';
      if (!existingAttempt?.preparePromise) {
        // Mute belongs to the controller attempt. A fresh Start establishes an
        // unmuted baseline once; reconnect/auth-refresh reuse the same resource
        // attempt and therefore preserve an intentional user mute.
        if (!usesProviderManagedMic) mic.setMuted(isPrivateEntryOpen());
      }
      // Mic ownership is claimed synchronously, before preparation's first
      // await. Release must be able to invalidate this attempt's acquisition
      // without first joining a preparation that the invalidation is what
      // settles, so the claim cannot be written from inside that preparation.
      // Web PCM uses the mic-owned AudioContext. Native PCM acquires its own stream.
      if (usesHostWebRtcMic || (usesHostPcmCapture && host.getPlatform() === 'web')) attempt.micRequested = true;
      const prepare = (async () => {
        if (usesHostWebRtcMic) {
          host.machine.transitionToAcquiringMic(input.controlSessionId, providerId, input.attemptId);
          try {
            // Prompt, lease, THEN capture. The platform audio session is chosen
            // when the capture track is created — Android reads
            // `AudioManager.mode`, the communication route and AEC availability
            // at that moment — so opening the WebRTC track before the canonical
            // lease is held leaves the whole call on the media route without
            // echo cancellation. Permission prompting is deliberately split out
            // so an unanswered prompt does not hold the exclusive lease.
            await mic.ensurePermission?.();
            abortIfRequested(input.signal);
            attempt.audioModeLease = await host.acquireAudioMode(providerId);
            abortIfRequested(input.signal);
            await mic.ensureActive();
          } catch (error) {
            if (isPermissionDeniedMicrophoneError(error)) {
              return { kind: 'declined' as const, code: 'mic_permission_denied' };
            }
            throw error;
          }
          abortIfRequested(input.signal);
        }
        if (usesHostPcmCapture) {
          // Web PCM capture starts inside the connection's media rather than in
          // a separate acquisition phase, so the machine stays on
          // connecting -> connected there. Native keeps its own mic phase.
          if (host.getPlatform() !== 'web') {
            host.machine.transitionToAcquiringMic(input.controlSessionId, providerId, input.attemptId);
          }
          try {
            if (host.getPlatform() === 'web') {
              // Web PCM capture reads the mic-owned AudioContext, which only
              // exists once the mic session has been acquired. Permission alone
              // would leave `getAudioContext()` null and fail media start.
              await mic.ensureActive();
            } else {
              if (!mic.ensurePermission) {
                throw Object.assign(new Error('voice_pcm_capture_permission_unavailable'), {
                  code: 'voice_pcm_capture_permission_unavailable',
                });
              }
              await mic.ensurePermission();
            }
          } catch (error) {
            if (isPermissionDeniedMicrophoneError(error)) {
              return { kind: 'declined' as const, code: 'mic_permission_denied' };
            }
            throw error;
          }
          abortIfRequested(input.signal);
        }
        // Native host-PCM capture acquires the existing coordinator lease at
        // its stream owner. Taking the provider-managed exclusive lease here
        // would create a competing capture authority before PCM starts.
        // `host_webrtc` already took the lease above, ahead of its capture track.
        if (!usesHostWebRtcMic && (!usesHostPcmCapture || host.getPlatform() === 'web')) {
          attempt.audioModeLease = await host.acquireAudioMode(providerId);
        }
        abortIfRequested(input.signal);
        // Establish the exact attempt's desired input state before provider
        // connection construction. This resets provider-owned desired state
        // for a fresh attempt and carries an interruption that arrived before
        // resource preparation into late SDK/media startup.
        const settledMuted = await settleInputMute(
          input.controlSessionId,
          input.attemptId,
          attempt,
          () => attempt.inputMuted,
        );
        abortIfRequested(input.signal);
        if (
          settledMuted !== null
          && resourceAttempts.get(input.attemptId) === attempt
          && attempt.inputMuted === settledMuted
        ) {
          attempt.appliedInputMuted = settledMuted;
          if (!usesProviderManagedMic) mic.setMuted(isPrivateEntryOpen() || settledMuted);
          if (settledMuted) inputLevelWriter?.reset();
          host.machine.setMuted(
            input.controlSessionId,
            providerId,
            input.attemptId,
            settledMuted,
          );
        }
        // Microphone and audio setup can outlast a short final-credit lease. A lease that ended
        // before the transport opened is a Start refusal carrying its signed cause.
        const hostedLease = readHostedLease(input.session?.safeMetadata);
        if (hostedLease && hostedLease.expiresAtMs <= Date.now()) {
          return { kind: 'declined' as const, code: hostedLease.deadlineCause };
        }
        if (usesHostPcmCapture && readRequest(input.request).textOnly !== true) {
          const capabilities = config.resolveSurfaceCapabilities(host.getSettings());
          if (capabilities?.localSpeechDetector === 'web_vad' && resolveInterruptionPolicy(capabilities) === 'client_two_stage') {
            const { confirmMs, silenceMs } = VOICE_RUNTIME_CONFIG_DEFAULTS.turnTaking.endpointHysteresis;
            fireAndForget(getWebVad().startSession({
              sessionId: String(input.attemptId),
              minSpeechMs: confirmMs,
              redemptionMs: silenceMs,
              micSession: mic,
            }), { tag: 'VoiceConversation.webVad' });
          }
        }
      })();
      attempt.preparePromise = prepare;
      return await prepare;
    },
    async release(input: Readonly<{ attemptId: number }>) {
      const attempt = resourceAttempts.get(input.attemptId);
      if (!attempt) return;
      if (attempt.releasePromise) {
        await attempt.releasePromise;
        return;
      }
      const releaseAttemptMic = async (): Promise<void> => {
        const hasNewerMicOwner = [...resourceAttempts].some(
          ([attemptId, candidate]) => attemptId > input.attemptId && candidate.micRequested,
        );
        if (!attempt.micRequested || hasNewerMicOwner) return;
        // A terminal attempt releases its physical mute together with the
        // capture resource. Do not reset a newer attempt sharing this
        // host-owned mic session: its prepare path already established the
        // new attempt's unmuted baseline and may have received a new mute.
        mic.setMuted(false);
        await mic.teardown().catch(() => {});
      };
      const release = (async () => {
        // Teardown precedes the preparation join. Teardown is what invalidates
        // an unsettled acquisition, so joining first makes Stop wait for a
        // `getUserMedia` that only this teardown can release.
        if (webVad) await webVad.stopSession(String(input.attemptId));
        await releaseAttemptMic();
        await attempt.preparePromise?.catch(() => {});
        await attempt.transcriptCarrierRebindPromise?.catch(() => {});
        const audioModeLease = attempt.audioModeLease;
        const directMediaConversation = attempt.directMediaConversation;
        attempt.directMediaConversation = null;
        if (directMediaConversation) {
          // A final admitted before a typed-turn acceptance barrier may still
          // be waiting to enter the existing exact-attempt persistence tail.
          // Stop keeps that one custody task ahead of release so the canonical
          // release below joins its ACK rather than racing an unowned write.
          await settleAdmittedPersistenceCustody(
            directMediaConversation.transcriptAttemptIdentity,
          );
          // End Voice has already fenced provider input and released live media
          // before reaching this point. Transcript persistence is an outbound
          // durability drain and may remain pending through a network timeout;
          // it must not retain the ending machine state or the capture lease.
          // The adapter-level stop still awaits this exact attempt below so its
          // public settlement retains the admitted-write durability contract.
          const transcriptRelease = (async () => {
            await host.releaseDirectMediaConversation({
              adapterId: providerId,
              controlSessionId: directMediaConversation.controlSessionId,
              conversationSessionId: directMediaConversation.conversationSessionId,
              transcriptAttemptIdentity:
                directMediaConversation.transcriptAttemptIdentity,
              ...(directMediaConversation.retiringTranscriptDrain
                ? { retiringTranscriptDrain: directMediaConversation.retiringTranscriptDrain }
                : {}),
              ...(directMediaConversation.bindingOwnership
                ? { bindingOwnership: directMediaConversation.bindingOwnership }
                : {}),
            });
          })();
          directMediaReleaseByAttemptIdentity.set(
            directMediaConversation.transcriptAttemptIdentity,
            transcriptRelease,
          );
          fireAndForget(transcriptRelease, {
            tag: 'BundledRealtimeProviderRuntime.releaseDirectMediaConversation',
          });
          const forgetTranscriptRelease = (): void => {
            if (
              directMediaReleaseByAttemptIdentity.get(
                directMediaConversation.transcriptAttemptIdentity,
              ) === transcriptRelease
            ) {
              directMediaReleaseByAttemptIdentity.delete(
                directMediaConversation.transcriptAttemptIdentity,
              );
            }
          };
          void transcriptRelease.then(forgetTranscriptRelease, forgetTranscriptRelease);
        }
        // A failed native release retains coordinator custody. Keep this exact
        // lease reachable so a later End joins that same cleanup obligation
        // instead of reporting terminal success while the lease is still held.
        await audioModeLease?.release();
        attempt.audioModeLease = null;
        if (resourceAttempts.get(input.attemptId) === attempt) {
          resourceAttempts.delete(input.attemptId);
        }
      })();
      attempt.releasePromise = release;
      try {
        await release;
      } catch (error) {
        attempt.releasePromise = null;
        throw error;
      }
    },
  });

  runtime = host.createConversationController({
    adapter: protocol,
    // The host microphone gates both its WebRTC track and its PCM chunks. A provider-managed
    // microphone has no such gate, so it cannot advertise hold. The service declares the rest: that its
    // turns can be held. The same declaration answers at rest, so a call never offers what rest refused.
    ...(config.microphoneMode !== 'provider_managed' && config.holdToTalk === true ? { holdCapture: {
      async setOpen({ controlSessionId, attemptId, open }: Readonly<{
        controlSessionId: string; attemptId: number; open: boolean | null;
      }>) {
        const attempt = resourceAttempts.get(attemptId);
        if (!attempt || attempt.releasePromise || runtime?.getOwnedAttemptId() !== attemptId) return;
        attempt.holdCaptureOpen = open;
        const muted = await settleInputMute(controlSessionId, attemptId, attempt, () => attempt.inputMuted);
        if (muted === null || resourceAttempts.get(attemptId) !== attempt
          || attempt.releasePromise || runtime?.getOwnedAttemptId() !== attemptId) return;
        const captureMuted = isPrivateEntryOpen() || (attempt.holdCaptureOpen === null ? muted : !attempt.holdCaptureOpen);
        mic.setMuted(captureMuted);
        if (captureMuted) inputLevelWriter?.reset();
      },
    } } : {}),
    machine: {
      connecting: ({ controlSessionId, attemptId }: Readonly<{ controlSessionId: string; attemptId: number }>) =>
        host.machine.transitionToConnecting(controlSessionId, providerId, attemptId),
      reconnecting: ({ controlSessionId, attemptId, active, retryAvailable }: Readonly<{
        controlSessionId: string; attemptId: number; active: boolean; retryAvailable?: boolean;
      }>) => {
        if (active) {
          bargeInCoordinator?.reset();
          const attempt = resourceAttempts.get(attemptId);
          if (attempt) {
            attempt.holdCaptureOpen = null;
            if (!usesProviderManagedMic) mic.setMuted(isPrivateEntryOpen() || attempt.inputMuted);
          }
        }
        if (retryAvailable === undefined) {
          host.machine.setReconnecting(controlSessionId, providerId, active, attemptId);
        } else {
          host.machine.setReconnecting(controlSessionId, providerId, active, attemptId, retryAvailable);
        }
      },
      connected: ({ controlSessionId, attemptId }: Readonly<{ controlSessionId: string; attemptId: number }>) => {
        host.machine.transitionToConnected(controlSessionId, providerId, attemptId);
        scheduleHostedLeaseNotices(controlSessionId, attemptId);
      },
      ending: ({ controlSessionId, attemptId }: Readonly<{ controlSessionId: string; attemptId: number }>) =>
        host.machine.transitionToEnding(controlSessionId, providerId, attemptId),
      disconnected: ({ controlSessionId, attemptId, code, failureCause }: Readonly<{
        controlSessionId: string; attemptId: number; code?: string; failureCause?: VoiceRuntimeFailureCause;
      }>) => {
        clearHostedLeaseNotices();
        activeHostedLease = null;
        bargeInCoordinator?.reset();
        closeLevelWriters();
        retireUnpreparedResourceAttempt(attemptId);
        let declineError: ReturnType<typeof host.createMachineError> | null = null;
        if (code) {
          const kind = resolveVoiceMachineErrorKind(code);
          recordMachinePortFailure('declined', kind, code, undefined, undefined, failureCause);
          declineError = host.createMachineError({ kind, reason: code, ...(failureCause ? { cause: { failureCause } } : {}) });
        }
        host.machine.transitionToDisconnected(controlSessionId, providerId, declineError, attemptId);
      },
      failed: ({ controlSessionId, attemptId, code, diagnosticReason, providerCode, failureCause }: Readonly<{
        controlSessionId: string;
        attemptId: number;
        code: string;
        diagnosticReason?: VoiceRuntimeFailureDiagnosticReason;
        providerCode?: string;
        failureCause?: VoiceRuntimeFailureCause;
      }>) => {
        clearHostedLeaseNotices();
        activeHostedLease = null;
        bargeInCoordinator?.reset();
        closeLevelWriters();
        retireUnpreparedResourceAttempt(attemptId);
        const kind = resolveVoiceMachineErrorKind(code);
        recordMachinePortFailure('failed', kind, code, diagnosticReason, providerCode, failureCause);
        host.machine.setError(
          controlSessionId,
          providerId,
          host.createMachineError({ kind, reason: code, ...(failureCause ? { cause: { failureCause } } : {}) }),
          attemptId,
        );
        if (code === HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE) {
          fireAndForget(speakDeviceText(translateVoiceReadiness(resolveVoiceMachineErrorTranslationKey(kind, code)), undefined, {
            isCurrent: () => !disposed && isCurrentGeneration(),
          }), { tag: 'VoiceConversation.hostedProviderUnavailable' });
        }
      },
    },
    resources,
    createConnection: async (session, attemptId, signal, reason) => {
      abortIfRequested(signal);
      const microphoneMode = resourceAttempts.get(attemptId)?.microphoneMode ?? config.microphoneMode;
      closeOutputLevelWriter();
      const attemptOutputWriter = config.outputLevelMeter === 'measured'
        ? host.openLevelWriter({
            channel: 'output',
            sourceId: `${outputLevelSourceId ?? providerId}:attempt-${attemptId}`,
          })
        : null;
      outputLevelWriter = attemptOutputWriter;
      let mediaFactoryOpen = true;
      let mediaConnection: VoiceRealtimeConnection | null = null;
      let executionLifetime: AbortController | null = null;
      let agentSessionRealtimeService: PluginVoiceAgentSessionRealtimeService | null = null;
      const cleanupAgentSessionRealtime = async (reason?: unknown): Promise<void> => {
        executionLifetime?.abort(reason);
        if (agentSessionRealtimeService) {
          await cleanupBoundAgentSessionRealtimeService(agentSessionRealtimeService);
        }
      };
      const controlSessionId = runtime?.getOwnedControlSessionId();
      if (!controlSessionId) throw new Error('voice_execution_control_session_unavailable');
      const hostedLease = readHostedLease(session.safeMetadata);
      activeHostedLease = hostedLease ? Object.freeze({ controlSessionId, ...hostedLease }) : null;
      let execution: VoiceProviderExecutionAuthority;
      if (config.execution.kind === 'direct_media') {
        execution = Object.freeze({ kind: 'direct_media' as const });
      } else {
        const { provider, agent } = config.execution;
        execution = await (async () => {
          const lifetime = new AbortController();
          const resourceAttempt = resourceAttempts.get(attemptId);
          executionLifetime = lifetime;
          const abortLifetime = (): void => lifetime.abort();
          signal.addEventListener('abort', abortLifetime, { once: true });
          const service = await host.createAgentSessionRealtimeService?.({
            provider,
            agent,
            adapterId: providerId,
            controlSessionId,
            applicationAttemptId: `voice:${attemptId}`,
            signal: lifetime.signal,
            onStarted(handle, preparedInstructionsFor) {
              if (resourceAttempt && !signal.aborted && !lifetime.signal.aborted && !disposed && isCurrentGeneration()
                && resourceAttempts.get(attemptId) === resourceAttempt && resourceAttempt.releasePromise === null
                && runtime?.getOwnedAttemptId() === attemptId) {
                resourceAttempt.preparedInstructionsFor = preparedInstructionsFor;
              }
              handle.watch((event) => {
                if (signal.aborted || lifetime.signal.aborted) return;
                fireAndForget(runtime?.fail(
                  event.diagnostic?.code ?? `agent_realtime_${event.reason}`,
                ), { tag: 'VoiceConversation.agentRealtimeFailure' });
              });
            },
          });
          if (!service) {
            signal.removeEventListener('abort', abortLifetime);
            lifetime.abort();
            throw new Error('voice_agent_realtime_execution_authority_unavailable');
          }
          agentSessionRealtimeService = service;
          return Object.freeze({
            kind: 'experimental_agent_session_realtime' as const,
            agentSessionRealtime: service,
          });
        })();
      }
      const readMediaConnection = (): VoiceRealtimeConnection | null => mediaConnection;
      const assertMediaConnectionAvailable = (): void => {
        abortIfRequested(signal);
        if (!mediaFactoryOpen) throw new Error('voice_media_factory_expired');
        if (mediaConnection) throw new Error('voice_media_connection_already_created');
      };
      const media = Object.freeze({
        createSdkHandleConnection(input: Parameters<typeof host.createSdkHandleConnection>[0]) {
          assertMediaConnectionAvailable();
          if (!usesProviderManagedMic) {
            throw new Error('voice_provider_sdk_media_mode_required');
          }
          mediaConnection = host.createSdkHandleConnection(input);
          return mediaConnection;
        },
        createWebRtcConnection(input: Parameters<BundledVoiceProviderMediaPort['createWebRtcConnection']>[0]) {
          assertMediaConnectionAvailable();
          if (microphoneMode !== 'host_webrtc') {
            throw new Error('voice_webrtc_microphone_mode_required');
          }
          const micStream = mic.getStream();
          if (!micStream) throw new Error('voice_webrtc_mic_stream_unavailable');
          mediaConnection = host.createWebRtcConnection({
            signaling: input.signaling,
            control: input.control,
            micStream,
            duckGain: VOICE_RUNTIME_CONFIG_DEFAULTS.turnTaking.interruption.duckGain,
            ...(executionLifetime
              ? {
                  onClosed: async (reason: VoiceConnectionCloseReason) => {
                    await cleanupAgentSessionRealtime(reason);
                  },
                }
              : {}),
          });
          return mediaConnection;
        },
        createPcmConnection(input: Parameters<BundledVoiceProviderMediaPort['createPcmConnection']>[0]) {
          assertMediaConnectionAvailable();
          if (microphoneMode !== 'host_pcm') {
            throw new Error('voice_pcm_microphone_mode_required');
          }
          const pcmMedia = host.createWebSocketPcmMedia({
            mic,
            input: input.input,
            output: input.output,
            onInputChunk: input.onInputChunk,
            ...(input.onInputError ? { onInputError: input.onInputError } : {}),
            onOutputLevel: (level) => {
              if (outputLevelWriter === attemptOutputWriter) attemptOutputWriter?.write(level);
            },
          });
          const connection = host.createWebSocketPcmConnection({
            driver: hostedLease && reason === 'initial' ? {
              ...input.driver,
              async open(handlers) {
                await input.driver.open(handlers).catch(error => { throw classifyHostedVoiceHandshakeError(error); });
              },
            } : input.driver,
            pcm: pcmMedia.pcm,
          });
          mediaConnection = connection;
          return Object.freeze({
            connection,
            enqueueOutput: pcmMedia.enqueueOutput,
            clearOutput: pcmMedia.clearOutput,
            waitForOutputDrain: pcmMedia.waitForOutputDrain,
            ...(pcmMedia.captureOutputPlayback ? { captureOutputPlayback: pcmMedia.captureOutputPlayback } : {}),
          });
        },
      });
      try {
        const connection = await config.createConnection({
          controlSessionId,
          session,
          attemptId,
          mic,
          interruption: {
            duckGain: VOICE_RUNTIME_CONFIG_DEFAULTS.turnTaking.interruption.duckGain,
            retainedOutputMaxMs: VOICE_RUNTIME_CONFIG_DEFAULTS.turnTaking.interruption.retainedOutputMaxMs,
          },
          levels: {
            onOutputLevel: (level) => {
              if (outputLevelWriter === attemptOutputWriter) attemptOutputWriter?.write(level);
            },
          },
          media,
          signal,
          execution,
          onSyntheticResponseRequested: () => runtime!.noteSyntheticResponseRequested(attemptId),
        });
        mediaFactoryOpen = false;
        abortIfRequested(signal);
        // SDK/native or text-only providers may own no host media. Once a
        // provider opts into this facade, its returned connection must match.
        if (mediaConnection && connection !== mediaConnection) {
          throw new Error('voice_media_connection_mismatch');
        }
        return connection;
      } catch (error) {
        mediaFactoryOpen = false;
        const createdMediaConnection = readMediaConnection();
        if (createdMediaConnection) {
          await createdMediaConnection.close({
            code: signal.aborted ? 'aborted' : 'error',
            detail: 'voice_connection_creation_failed',
          }).catch(() => {});
        }
        await cleanupAgentSessionRealtime().catch(() => {});
        if (outputLevelWriter === attemptOutputWriter) outputLevelWriter = null;
        attemptOutputWriter?.close();
        throw error;
      } finally {
        mediaFactoryOpen = false;
      }
    },
    isSelectionCurrent: () => host.projectVoiceSettings(host.getSettings(), providerId)?.providerId === providerId,
    projectTranscript: ({ controlSessionId, attemptId, connectionId, event }) => {
      if (disposed || !isCurrentGeneration()) {
        recordTranscriptDrop(
          attemptId,
          disposed ? 'transcript_runtime_disposed' : 'transcript_generation_retired',
          'voice_transcript_attempt_ownership_mismatch',
        );
        return;
      }
      const transcriptAttempt = activeTranscriptAttempt;
      if (
        !transcriptAttempt
        || transcriptAttempt.controlSessionId !== controlSessionId
        || transcriptAttempt.controllerAttemptId !== attemptId
        || transcriptAttempt.conversationSessionId === null
        || transcriptAttempt.epoch === null
        || transcriptAttempt.attemptIdentity === null
      ) {
        recordTranscriptDrop(
          attemptId,
          'transcript_attempt_unowned',
          'voice_transcript_attempt_ownership_mismatch',
        );
        return;
      }
      const sourceKey = `${connectionId}:${event.epoch}`;
      let sequenceOffset = transcriptAttempt.sequenceOffsetBySource.get(sourceKey);
      if (sequenceOffset === undefined) {
        sequenceOffset = transcriptAttempt.lastSequence + 1 - event.sequence;
        transcriptAttempt.sequenceOffsetBySource.set(sourceKey, sequenceOffset);
      }
      const normalizedEvent = Object.freeze({
        ...event,
        epoch: transcriptAttempt.epoch,
        sequence: event.sequence + sequenceOffset,
      });
      transcriptAttempt.lastSequence = Math.max(
        transcriptAttempt.lastSequence,
        normalizedEvent.sequence,
      );
      const projectEvent = (
        conversationSessionId: string,
        projectedEvent: typeof normalizedEvent,
        retiringTranscriptDrain: BundledRetiringDirectMediaTranscriptDrain | null,
      ): string | null => host.projectTranscript({
        conversationSessionId,
        event: projectedEvent,
        ...(config.providerSource ? { source: config.providerSource } : {}),
        ...(retiringTranscriptDrain ? { retiringTranscriptDrain } : {}),
      });
      const notifyProjectedTranscript = (
        conversationSessionId: string,
        projectedEvent: typeof normalizedEvent,
        attemptIdentity: string,
        assistantEntryId: string | null,
        retiringTranscriptDrain: BundledRetiringDirectMediaTranscriptDrain | null = null,
      ): void => {
        const transcript = projectedEvent as Readonly<{
          role?: unknown;
          type?: unknown;
          text?: unknown;
          itemId?: unknown;
        }>;
        if (
          (transcript.role === 'user' || transcript.role === 'assistant')
          && typeof transcript.type === 'string'
          && typeof transcript.text === 'string'
        ) {
          const role = transcript.role;
          const type = transcript.type;
          const text = transcript.text;
          if (role === 'user' && projectedEvent.provenance === 'replay') return;
          const itemId = typeof transcript.itemId === 'string'
            ? transcript.itemId
            : null;
          const notifyTranscript = (): Promise<void> => bargeInCoordinator?.onTranscript({
            role,
            type,
            text,
            ...(role === 'user' && activeHostedLease ? { finalAtSpeechEndpoint: true } : {}),
            ...(itemId
              ? { itemId }
              : {}),
            ...(role === 'assistant' ? { assistantEntryId } : {}),
          }) ?? Promise.resolve();
          const failInterruptionIfCurrent = (): void => {
            host.runCurrentGenerationEffect(() => {
              fireAndForget(runtime?.fail('voice_interruption_failed'), { tag: 'VoiceConversation.interruptionFailure' });
            });
          };
          const notifyTranscriptIfCurrent = (): void => {
            // A rebind drain proves only that this final was admitted before
            // an await. It may still be current now, so the generation owner
            // atomically decides whether this may enter live barge-in state.
            host.runCurrentGenerationEffect(() => {
              if (runtime?.getOwnedAttemptId() !== attemptId) return;
              void notifyTranscript().catch(failInterruptionIfCurrent);
            });
          };
          if (role === 'assistant' && assistantEntryId) {
            void host.settleTranscriptPersistence({
              conversationSessionId,
              attemptIdentity,
              ...(retiringTranscriptDrain ? { retiringTranscriptDrain } : {}),
            }).then(notifyTranscriptIfCurrent).catch(failInterruptionIfCurrent);
          } else {
            notifyTranscriptIfCurrent();
          }
        }
      };
      const projectEventAndNotify = (
        conversationSessionId: string,
        projectedEvent: typeof normalizedEvent,
        attemptIdentity: string,
        retiringTranscriptDrain: BundledRetiringDirectMediaTranscriptDrain | null = null,
      ): void => {
        const assistantEntryId = projectEvent(
          conversationSessionId,
          projectedEvent,
          retiringTranscriptDrain,
        );
        notifyProjectedTranscript(
          conversationSessionId,
          projectedEvent,
          attemptIdentity,
          assistantEntryId,
          retiringTranscriptDrain,
        );
      };
      const projectNormalizedEvent = (): void => {
        if (
          activeTranscriptAttempt !== transcriptAttempt
          || transcriptAttempt.controllerAttemptId !== attemptId
          || transcriptAttempt.attemptIdentity === null
        ) {
          recordTranscriptDrop(
            attemptId,
            'transcript_attempt_superseded',
            'voice_transcript_attempt_ownership_mismatch',
          );
          return;
        }
        const resolvedConversationSessionId = host.resolveConversationSessionId(
          controlSessionId,
          providerId,
        );
        if (
          config.execution.kind === 'direct_media'
          && resolvedConversationSessionId !== transcriptAttempt.conversationSessionId
        ) {
          if (normalizedEvent.type !== 'voice.transcript.final') {
            // Clearing targetless Voice History is delete-wins for the old
            // carrier. Interim updates and corrections to deleted rows may
            // continue arriving from the live provider attempt, but only its
            // next final is allowed to acquire the fresh fixed-tag carrier.
            return;
          }
          const resourceAttempt = resourceAttempts.get(attemptId);
          const directMediaConversation = resourceAttempt?.directMediaConversation ?? null;
          if (
            !resourceAttempt
            || !directMediaConversation
            || directMediaConversation.targetSessionAddress !== null
            || resourceAttempt.releasePromise !== null
          ) {
            // The attempt's carrier is no longer the one this control session
            // resolves to and no recreation is available: a targeted carrier
            // cannot be re-acquired under a different identity, and a released
            // attempt owns no carrier at all. Writing the provider's words to
            // whatever the control session resolves to now would attribute them
            // to a conversation the user never held, so the event is refused —
            // but never in silence.
            recordTranscriptDrop(
              attemptId,
              'transcript_carrier_unavailable',
              resolvedConversationSessionId === null
                ? 'voice_transcript_conversation_unavailable'
                : 'voice_transcript_carrier_changed',
            );
            return;
          }
          let rebind = resourceAttempt.transcriptCarrierRebindPromise;
          let retiringTranscriptDrain = resourceAttempt.transcriptCarrierRebindDrain
            ?? resourceAttempt.directMediaConversation?.retiringTranscriptDrain
            ?? null;
          if (!rebind) {
            const captureRetiringDrain = host.captureRetiringDirectMediaTranscriptDrain;
            retiringTranscriptDrain = captureRetiringDrain
              ? captureRetiringDrain()
              : null;
            // Real hosts must capture this synchronously, while legacy test
            // hosts without the narrow custody port retain their existing
            // deterministic behavior.
            if (captureRetiringDrain && !retiringTranscriptDrain) {
              recordTranscriptDrop(
                attemptId,
                'transcript_generation_retired',
                'voice_transcript_attempt_ownership_mismatch',
              );
              return;
            }
            resourceAttempt.transcriptCarrierRebindDrain = retiringTranscriptDrain;
            rebind = (async () => {
              let adoptedRetiringDrain = false;
              try {
                const acquired = await host.acquireDirectMediaConversation({
                  adapterId: providerId,
                  controlSessionId,
                  requestedTargetSessionAddress: null,
                  ...(retiringTranscriptDrain ? { retiringTranscriptDrain } : {}),
                });
                if (
                  activeTranscriptAttempt !== transcriptAttempt
                  || transcriptAttempt.controllerAttemptId !== attemptId
                  || resourceAttempts.get(attemptId) !== resourceAttempt
                  || resourceAttempt.directMediaConversation !== directMediaConversation
                ) {
                  return;
                }
                const nextAttempt = host.beginTranscriptAttempt({
                  conversationSessionId: acquired.conversationSessionId,
                  ...(retiringTranscriptDrain ? { retiringTranscriptDrain } : {}),
                });
                if (!nextAttempt) {
                  throw new Error('voice_transcript_attempt_epoch_unavailable');
                }
                transcriptAttempt.conversationSessionId = acquired.conversationSessionId;
                transcriptAttempt.epoch = nextAttempt.epoch;
                transcriptAttempt.attemptIdentity = nextAttempt.attemptIdentity;
                resourceAttempt.directMediaConversation = Object.freeze({
                  controlSessionId,
                  conversationSessionId: acquired.conversationSessionId,
                  transcriptAttemptIdentity: nextAttempt.attemptIdentity,
                  targetSessionAddress: null,
                  retiringTranscriptDrain,
                  bindingOwnership: acquired.bindingOwnership ?? null,
                });
                if (resourceAttempt.transcriptCarrierRebindDrain === retiringTranscriptDrain) {
                  resourceAttempt.transcriptCarrierRebindDrain = null;
                }
                adoptedRetiringDrain = true;
                fireAndForget(
                  Promise.resolve(host.releaseDirectMediaConversation({
                    adapterId: providerId,
                    controlSessionId: directMediaConversation.controlSessionId,
                    conversationSessionId:
                      directMediaConversation.conversationSessionId,
                    transcriptAttemptIdentity:
                      directMediaConversation.transcriptAttemptIdentity,
                    ...(directMediaConversation.bindingOwnership
                      ? { bindingOwnership: directMediaConversation.bindingOwnership }
                      : {}),
                  })),
                  { tag: 'BundledRealtimeProviderRuntime.releaseDeletedTranscriptCarrier' },
                );
              } finally {
                if (!adoptedRetiringDrain && retiringTranscriptDrain) {
                  if (resourceAttempt.transcriptCarrierRebindDrain === retiringTranscriptDrain) {
                    resourceAttempt.transcriptCarrierRebindDrain = null;
                  }
                  host.releaseRetiringDirectMediaTranscriptDrain?.(retiringTranscriptDrain);
                }
              }
            })();
            resourceAttempt.transcriptCarrierRebindPromise = rebind;
          }
          const clearRebind = (): void => {
            if (resourceAttempt.transcriptCarrierRebindPromise === rebind) {
              resourceAttempt.transcriptCarrierRebindPromise = null;
            }
          };
          void rebind.then(
            () => {
              clearRebind();
              if (
                activeTranscriptAttempt !== transcriptAttempt
                || transcriptAttempt.controllerAttemptId !== attemptId
                || !transcriptAttempt.conversationSessionId
                || transcriptAttempt.epoch === null
                || transcriptAttempt.attemptIdentity === null
              ) {
                recordTranscriptDrop(
                  attemptId,
                  'transcript_carrier_rebind_superseded',
                  'voice_transcript_attempt_ownership_mismatch',
                );
                return;
              }
              projectEventAndNotify(
                transcriptAttempt.conversationSessionId,
                Object.freeze({
                  ...normalizedEvent,
                  epoch: transcriptAttempt.epoch,
                }),
                transcriptAttempt.attemptIdentity,
                retiringTranscriptDrain,
              );
            },
            (error) => {
              clearRebind();
              recordTranscriptDrop(
                attemptId,
                'transcript_carrier_rebind_failed',
                'voice_transcript_carrier_rebind_failed',
                readSafeVoiceRuntimeFailureFacts(error).failureCause,
              );
            },
          );
          return;
        }
        if (!resolvedConversationSessionId) {
          recordTranscriptDrop(
            attemptId,
            'transcript_carrier_unresolved',
            'voice_transcript_conversation_unavailable',
          );
          return;
        }
        projectEventAndNotify(
          resolvedConversationSessionId,
          normalizedEvent,
          transcriptAttempt.attemptIdentity,
        );
      };
      const acceptanceBarrier = activeTypedTurnAcceptanceBarrier;
      if (
        acceptanceBarrier
        && isCanonicalVoiceTranscriptPersistenceEvent(normalizedEvent)
        && transcriptAttempt.conversationSessionId !== null
        && transcriptAttempt.attemptIdentity !== null
      ) {
        const admittedConversationSessionId = transcriptAttempt.conversationSessionId;
        const admittedAttemptIdentity = transcriptAttempt.attemptIdentity;
        const resolvedConversationSessionId = host.resolveConversationSessionId(
          controlSessionId,
          providerId,
        );
        // Recovery onto a newly-created carrier remains owned by the existing
        // direct-media rebind path below. This exact persistence-event custody
        // applies only when the event has a stable A carrier before it enters
        // the barrier.
        if (resolvedConversationSessionId === admittedConversationSessionId) {
          const admission: BundledAdmittedCanonicalTranscriptPersistenceEvent | null =
            host.admitTranscriptPersistenceEvent({
              conversationSessionId: admittedConversationSessionId,
              event: normalizedEvent,
              ...(config.providerSource ? { source: config.providerSource } : {}),
            });
          // Canonical admission already named invalid/conflicting input. Do not
          // defer a second mutable projection path for the same event.
          if (!admission) return;
          let committed = false;
          const custody = acceptanceBarrier.then(
            () => {
              const assistantEntryId = host.commitAdmittedTranscriptPersistenceEvent(admission);
              committed = true;
              if (assistantEntryId === null) return;
              notifyProjectedTranscript(
                admittedConversationSessionId,
                normalizedEvent,
                admittedAttemptIdentity,
                assistantEntryId,
              );
            },
            () => {
              host.releaseAdmittedTranscriptPersistenceEvent(admission);
            },
          ).catch(() => {
            if (!committed) host.releaseAdmittedTranscriptPersistenceEvent(admission);
          });
          trackAdmittedPersistenceCustody(admittedAttemptIdentity, custody);
          return;
        }
      }
      if (acceptanceBarrier) {
        void acceptanceBarrier.then(projectNormalizedEvent, () => {});
      } else {
        projectNormalizedEvent();
      }
    },
    onCanonicalEvent: async (event, signal) => {
      if (disposed || !isCurrentGeneration()) return;
      // The call goes on without this reply. Other provider errors may still be followed by one.
      if (event.type === 'provider_error' && (event.code === 'voice_response_incomplete' || event.code === 'rate_limited')) {
        noteOnLiveCall('voice_response_incomplete');
        // The failed reply settles what was owed, so this sentence is never said about itself.
        if (config.playHostText && runtime!.isAnswerOwed()) {
          fireAndForget(config.playHostText({ text: t('settingsVoice.local.machineErrors.voice_response_incomplete'), signal }),
            { tag: 'VoiceConversation.failedReply', logError: false });
        }
      }
      if (event.type === 'assistant_output_started') {
        bargeInCoordinator?.onAssistantOutputStarted({ itemId: event.itemId });
      }
      if (event.type === 'assistant_output_stopped') {
        bargeInCoordinator?.onAssistantOutputStopped();
        outputLevelWriter?.reset();
      }
      if (event.type === 'input_speech_started') {
        spokenObservation?.abort();
        const playback = bargeInCoordinator?.onInputSpeechStarted({ itemId: event.itemId });
        if (playback && config.encodePostCancelControls) {
          fireAndForget(sendEvents(config.encodePostCancelControls(playback)), {
            tag: 'VoiceConversation.providerInterruption',
          });
        }
      }
      if (event.type === 'input_speech_stopped') {
        bargeInCoordinator?.onInputSpeechStopped();
      }
    },
    onTurnActivity: () => {
      publishAnswering();
      sendWaitingRequest();
    },
    clientRequestsResponses: config.encodePostBargeInControls !== undefined,
    onPersonTurnAdmitted: (ledger, seq) => {
      if (visualConnection) void admitRealtimeVisualTurn(ledger, seq, visualConnection);
    },
    onPersonTurnFinished: finishVoiceVisualTurn,
    onInputCommitted: sendSpokenObservation,
    onConnectionReady: async ({ controlSessionId, attemptId, request, session, connection, signal }: Readonly<{
      controlSessionId: string;
      attemptId: number;
      request: VoiceRealtimeJsonValue;
      session: VoiceRealtimePreparedSession;
      connection: VoiceRealtimeConnection;
      signal: AbortSignal;
    }>) => {
      const resourceAttempt = resourceAttempts.get(attemptId);
      if (resourceAttempt) {
        // Read at queue execution, not callback registration. A mute pressed
        // while connection setup is pending must not be overwritten by a stale
        // initial/reconnect unmute operation.
        const settledMuted = await settleInputMute(
          controlSessionId,
          attemptId,
          resourceAttempt,
          () => resourceAttempt.inputMuted,
        );
        if (
          settledMuted !== null
          && resourceAttempts.get(attemptId) === resourceAttempt
          && resourceAttempt.inputMuted === settledMuted
        ) {
          resourceAttempt.appliedInputMuted = settledMuted;
          if (!usesProviderManagedMic) mic.setMuted(isPrivateEntryOpen() || settledMuted);
          if (settledMuted) inputLevelWriter?.reset();
          host.machine.setMuted(controlSessionId, providerId, attemptId, settledMuted);
        }
      }
      if (config.execution.kind === 'direct_media') {
        const { getRegisteredVoiceVisualFeature, getVoiceSessionAttemptId } = await import('@/voice/session/voiceSessionStore');
        abortIfRequested(signal);
        stopPublishingSharedContext?.();
        spokenObservation?.abort();
        const attemptId = getVoiceSessionAttemptId();
        const binding: VisualConnection = { attemptId, connection, signal, feature: getRegisteredVoiceVisualFeature(attemptId) };
        visualConnection = binding;
        void binding.feature?.then(feature => {
          binding.ready = feature;
          if (!feature?.available || signal.aborted || visualConnection !== binding) return;
          let lastContext: string | null = null;
          const publish = () => {
            if (signal.aborted || visualConnection !== binding || connection.state() !== 'open') return;
            const next = feature.readSharedContext();
            if (next === lastContext) return;
            lastContext = next;
            for (const event of config.encodeContextUpdate(next)) {
              fireAndForget(connection.sendControl(event), { tag: 'VoiceConversation.sharedContext' });
            }
          };
          const unsubscribe = feature.subscribeSharedContext(publish);
          const stop = () => {
            unsubscribe();
            signal.removeEventListener('abort', stop);
            stopPublishingSharedContext = undefined;
          };
          stopPublishingSharedContext = stop;
          signal.addEventListener('abort', stop, { once: true });
          publish();
        }).catch(error => fireAndForget(Promise.reject(error), { tag: 'VoiceConversation.visualRegistration' }));
      }
      if (session.initialContextDelivery === 'prepared') return;
      const initialContext = readRequest(request).initialContext;
      if (typeof initialContext !== 'string' || !initialContext.trim()) return;
      for (const [index, event] of config.encodeContextUpdate(initialContext).entries()) {
        abortIfRequested(signal);
        const sent = await runtime!.sendClientControl(event, index === 0 ? { turnOrigin: 'synthetic', opensResponse: false } : undefined);
        if (sent.status !== 'sent') throw new Error('voice_connection_not_open');
      }
    },
    createToolBarrier: ({ controlSessionId, decisionLedger }) => host.createToolBarrier({
      ...(config.playHostText ? { playHostText: config.playHostText } : {}),
      ...(decisionLedger ? { decisionLedger } : {}),
      controlSessionId,
      // The controller owns teardown as well as the typed setup presentation.
      onSetupRequired: error => fireAndForget(runtime!.fail(error.reason), { tag: 'VoiceConversation.agentSetupRequired' }),
      adapterId: providerId,
      exposure: toolExposure,
      canSubmitImage: () => !!config.readImageTurnDestination?.(),
      resolveSessionId: (explicitSessionId) => explicitSessionId
        ?? host.resolveConversationSessionId(controlSessionId, providerId),
      async submitResults(responseId, results, signal) {
        toolNamesByResponseId.set(responseId, [...new Set(results.map(result => result.toolName))]);
        for (const event of config.encodeToolResults(results)) {
          abortIfRequested(signal);
          const sent = await runtime!.sendClientControl(event);
          if (sent.status !== 'sent') throw new Error('voice_connection_not_open');
        }
      },
      async continueResponse(responseId, signal, turnOrigin, personTurnSeq, hostText) {
        abortIfRequested(signal);
        const result = runtime!.captureFollowUp(responseId);
        const toolNames = toolNamesByResponseId.get(responseId) ?? [];
        toolNamesByResponseId.delete(responseId);
        await config.beforeToolContinuation?.(responseId, signal);
        abortIfRequested(signal);
        if (runtime!.isResponseStopped(responseId)) return;
        // A provider that can't speak exact words lets the model put them.
        if (hostText && config.playHostText && (await config.playHostText({ text: hostText, signal })).status !== 'unavailable') {
          result.noteTold();
          return;
        }
        requestFollowUp({ responseId, turnOrigin, personTurnSeq, toolNames, result });
      },
    }),
    sessionLifecycle: { connected: async () => {}, ended: async () => {} },
  });

  const toolNamesByResponseId = new Map<string, readonly string[]>();
  const answeringListeners = new Set<() => void>();
  const publishAnswering = () => {
    const attemptId = runtime!.getOwnedAttemptId();
    const attempt = attemptId === null ? undefined : resourceAttempts.get(attemptId);
    const answering = runtime!.isAnswering();
    const silentSince = runtime!.silentSince();
    if (!attempt || attempt.answering === answering && attempt.silentSince === silentSince) return;
    attempt.answering = answering;
    attempt.silentSince = silentSince;
    for (const listener of [...answeringListeners]) listener();
  };
  const projectAdapterSnapshot = (snapshot: unknown) => {
    const attemptId = runtime?.getOwnedAttemptId();
    const projected = {
      ...host.machine.projectSnapshot(providerId, snapshot),
      canCommitInput: runtime?.canCommitInput() === true,
      canHoldToTalk: runtime?.canHoldToTalk?.() === true,
      inputHeld: attemptId != null && resourceAttempts.get(attemptId)?.holdCaptureOpen === true ? true : undefined,
      inUseVoice: attemptId != null ? resourceAttempts.get(attemptId)?.inUseVoice : undefined,
      preparedInstructionsFor: attemptId != null ? resourceAttempts.get(attemptId)?.preparedInstructionsFor : undefined,
    };
    // The machine follows sound; between sounds the reply being made is what Voice is doing.
    if (projected.status === 'connected' && projected.mode === 'idle' && runtime?.isAnswering()) projected.mode = 'thinking';
    if (projected.status === 'connected') projected.silentSince = runtime?.silentSince() ?? undefined;
    if (projected.status !== 'connected') projected.inUseVoice = undefined;
    if (projected.status !== 'connected') projected.preparedInstructionsFor = undefined;
    // A connected call can carry a notice; only an ended one has a terminal code.
    const terminalCode = projected.status !== 'connected' && projected.errorCode === 'provider_error'
      && typeof projected.errorMessage === 'string'
      && projected.errorMessage.startsWith('voice_')
      ? normalizeVoiceRuntimeFailureCode(projected.errorMessage)
      : null;
    if (!terminalCode || terminalCode !== projected.errorMessage) return projected;
    return {
      ...projected,
      status: 'error' as const,
      errorCode: terminalCode,
      errorPresentation: 'error' as const,
    };
  };

  const sendEvents = async (events: readonly VoiceRealtimeJsonValue[], turnOrigin?: SpokenActionTurnOrigin, opensResponse = true, resumesPersonTurn = false): Promise<void> => {
    for (const [index, event] of events.entries()) {
      const sent = await runtime!.sendClientControl(event, turnOrigin && index === 0 ? { turnOrigin, opensResponse, resumesPersonTurn } : undefined).catch(() => {
        // Native SDK exceptions are not a public diagnostic channel. The
        // failed promise alone cannot prove whether bytes reached the provider,
        // so retain an ordinary unknown-outcome failure, not before-effect custody.
        throw new Error('voice_service_unavailable');
      });
      if (sent.status !== 'sent') throw new Error('voice_service_unavailable');
    }
  };

  const interruptActiveResponse = async (
    playback?: Parameters<NonNullable<BundledRealtimeProviderRuntimeConfig['encodePostCancelControls']>>[0],
  ): Promise<void> => {
    spokenObservation?.abort();
    runtime!.beginOutputInterruptionCandidate();
    runtime!.resolveOutputInterruptionCandidate('confirmed');
    let localFailure: unknown = null;
    try {
      await config.beforeInterrupt?.();
    } catch (error) {
      localFailure = error;
    }
    const cancelled = await runtime!.performTurnControl('cancel_response');
    if (cancelled.status === 'sent' && config.encodePostCancelControls) {
      await sendEvents(config.encodePostCancelControls(playback));
    }
    if (localFailure) throw localFailure;
  };

  async function controlSharedWork(control: Exclude<DirectedVoicePlaybackControl, 'hang_up' | 'stop_speaking'>): Promise<void> {
    if (control === 'stop_sharing') spokenObservation?.abort();
    const binding = visualConnection;
    if (!binding?.feature || binding.signal.aborted) return;
    const feature = binding.ready ?? await binding.feature;
    if (!feature?.available || visualConnection !== binding || binding.signal.aborted) return;
    await feature.controlSharedWork(control);
  }

  const retireActiveReply = (replyOnly = false) => {
    runtime!.stopActiveResponse({ replyOnly });
    publishAnswering();
  };

  const holdSharedWork = (control: 'pause' | 'take_over') => {
    const holding = controlSharedWork(control);
    retireActiveReply(true);
    return holding;
  };

  const stopActiveWork = async (
    playback?: Parameters<typeof interruptActiveResponse>[0],
    outputAlreadyInterrupted = false,
  ): Promise<void> => {
    // First, because ending the reply is the quiet moment a finished request waits for to be told.
    const stoppingSharedWork = controlSharedWork('stop');
    retireActiveReply();
    await Promise.all([
      stoppingSharedWork,
      outputAlreadyInterrupted ? undefined : interruptActiveResponse(playback),
    ]);
  };

  /** Something the live call could not do, said on the call without ending it. */
  function noteOnLiveCall(reason: string): void {
    const controlSessionId = runtime?.getOwnedControlSessionId();
    const attemptId = runtime?.getOwnedAttemptId();
    if (!controlSessionId || attemptId == null) return;
    host.machine.setCaptureNotice?.(controlSessionId, providerId,
      host.createMachineError({ kind: 'provider_error', reason }), attemptId);
  }

  async function sendSpokenObservation(connection: VoiceRealtimeConnection, signal: AbortSignal): Promise<boolean> {
    if (isPrivateEntryOpen()) return true;
    const destination = config.readImageTurnDestination?.();
    const binding = visualConnection;
    if (!binding?.feature || binding.connection !== connection || signal.aborted) return false;

    const turn = new AbortController();
    spokenObservation?.abort();
    spokenObservation = turn;
    const abort = () => turn.abort();
    signal.addEventListener('abort', abort, { once: true });
    try {
      const observation = await binding.feature.then(feature => {
        if (!feature?.available || turn.signal.aborted) return null;
        if (destination) return feature.prepareSharedSpokenTurn(randomUUID(), destination, turn.signal);
        return feature.readSharedObservation('Shared visual source')
          ? { status: 'refused', code: 'observation_unavailable' } as const : null;
      }).catch(error => {
        fireAndForget(Promise.reject(error), { tag: 'VoiceConversation.spokenObservation', logError: false });
        return { status: 'refused', code: 'observation_unavailable' } as const;
      });
      // Cancellation of this audio turn suppresses its response. A missing
      // picture leaves the ordinary audio response path available.
      const cancelled = () => turn.signal.aborted || visualConnection !== binding || connection.state() !== 'open';
      if (cancelled()) return true;
      if (!observation) return false;
      const code = observation.status === 'refused' ? observation.code
        : observation.result.source.signal.aborted || observation.result.source.isCurrent?.() === false ? 'observation_unavailable' : null;
      if (code) {
        if (code !== 'tool_cancelled') noteOnLiveCall(code);
        return false;
      }
      if (observation.status !== 'sent') return false;

      // The provider's multimodal encoder places user input first, before any response controls.
      const pictures = config.encodeTextTurn('', observation.result.images);
      // Only a reply that is really asked for may take its place before the person's next words.
      runtime!.noteResponseRequested();
      if (pictures.length === 0) return false;
      for (const [index, event] of pictures.entries()) {
        if (cancelled()) return true;
        await connection.sendControl(event);
        if (index === 0) observation.result.source.didSendImage?.();
      }
      return true;
    } finally {
      signal.removeEventListener('abort', abort);
      if (spokenObservation === turn) spokenObservation = null;
    }
  }

  const encodePostBargeInControls = config.encodePostBargeInControls;
  bargeInCoordinator = createRealtimeBargeInCoordinator({
    beginOutputInterruptionCandidate: () => runtime!.beginOutputInterruptionCandidate(),
    resolveOutputInterruptionCandidate: (resolution) => runtime!.resolveOutputInterruptionCandidate(resolution),
    readPlaybackCursorMs: () => runtime!.playbackCursorMs(),
    onConfirmedInterruption: ({ controlSessionId, assistantEntryId }) => {
      const conversationSessionId = host.resolveConversationSessionId(controlSessionId, providerId);
      if (!conversationSessionId) return;
      markVoiceConversationAssistantTurnInterrupted({
        conversationSessionId,
        assistantEntryId,
      });
    },
    interrupt: interruptActiveResponse,
    takeBackOpenReply: () => runtime!.takeBackOpenReply(),
    onStop: stopActiveWork,
    onPause: () => holdSharedWork('pause'),
    onTakeOver: () => holdSharedWork('take_over'),
    onContinue: () => controlSharedWork('continue'),
    async onHangUp() {
      const sessionId = runtime?.getOwnedControlSessionId();
      const attemptId = runtime?.getOwnedAttemptId();
      if (!sessionId) return;
      const { voiceSessionManager } = await import('@/voice/session/voiceSession');
      if (runtime?.getOwnedAttemptId() === attemptId && isCurrentGeneration()) {
        await voiceSessionManager.stop(sessionId);
      }
    },
    onStopWatching: () => controlSharedWork('stop_watching'),
    onStopSharing: () => controlSharedWork('stop_sharing'),
    ...(encodePostBargeInControls
      ? { continueAfterConfirmedSpeech: async () => {
          if (isPrivateEntryOpen()) return;
          const binding = visualConnection;
          if (binding && await sendSpokenObservation(binding.connection, binding.signal)) return;
          runtime!.noteResponseRequested();
          return sendEvents(encodePostBargeInControls());
        } }
      : {}),
    onInterruptError: () => {
      if (runtime) fireAndForget(runtime.fail('voice_interruption_failed'), { tag: 'VoiceConversation.interruptionFailure' });
    },
    transitionToSpeaking: (controlSessionId) => host.machine.transitionToSpeaking(controlSessionId, providerId),
    transitionToConnected: (controlSessionId) => host.machine.transitionToConnected(controlSessionId, providerId),
    getControlSessionId: () => runtime!.getOwnedControlSessionId(),
    getInterruptionPolicy,
  });

  const unsubscribePrivateEntry = subscribeToPrivateEntry(open => {
    const controlSessionId = runtime?.getOwnedControlSessionId();
    const attemptId = runtime?.getOwnedAttemptId();
    if (!controlSessionId || attemptId == null || !isCurrentGeneration()) return;
    const attempt = resourceAttempts.get(attemptId);
    if (!attempt || attempt.releasePromise) return;
    if (!usesProviderManagedMic) mic.setMuted(open || attempt.inputMuted);
    if (open) {
      inputLevelWriter?.reset();
      spokenObservation?.abort();
      bargeInCoordinator?.discardInput();
    }
    fireAndForget((async () => {
      await settleInputMute(controlSessionId, attemptId, attempt, () => attempt.inputMuted);
      if (open) {
        if (runtime?.getOwnedAttemptId() !== attemptId || !isPrivateEntryOpen()) return;
        await runtime.cancelHoldToTalk?.();
        if (runtime.getOwnedAttemptId() === attemptId && isPrivateEntryOpen()) {
          await runtime.performTurnControl('clear_input');
        }
      }
    })().catch(async error => {
      if (isPrivateEntryOpen() && runtime?.getOwnedAttemptId() === attemptId) {
        await runtime.fail('voice_input_mute_failed');
      }
      throw error;
    }), { tag: 'VoiceConversation.privateEntry', logError: false });
  });

  /**
   * Normalized execution-owned context authority. An Agent-session realtime
   * attachment runs against an Agent runtime that already owns the
   * authoritative realtime prompt and startup context, so Happier contributes
   * no bootstrap or stored-session item there.
   */
  const hostAuthoredContext: VoiceHostAuthoredContextScope =
    config.execution.kind === 'experimental_agent_session_realtime'
      ? 'current_ui_only'
      : 'session_context';

  const start = async (input: Parameters<VoiceAdapterController['start']>[0]) => {
    if (disposed || !isCurrentGeneration()) {
      throw Object.assign(new Error('voice_runtime_generation_revoked'), {
        code: 'voice_runtime_generation_revoked',
      });
    }
    const startAttempt = { onConversationSelection: input.onConversationSelection, startMuted: input.startMuted };
    activeStartAttempt = startAttempt;
    startOutcomeNamed = false;
    recordedTranscriptDrops.clear();
    const isStartAttemptCurrent = (): boolean => (
      !disposed && activeStartAttempt === startAttempt
    );
    const normalized = String(input.sessionId ?? '').trim();
    const controlSessionId = normalized || host.globalVoiceSessionId;
    const requestedTargetSessionAddress = input.requestedTargetSessionAddress;
    const targetMatchesControlSession = requestedTargetSessionAddress?.sessionId === controlSessionId;
    if (
      (controlSessionId === host.globalVoiceSessionId && requestedTargetSessionAddress !== null)
      || (controlSessionId !== host.globalVoiceSessionId && !targetMatchesControlSession)
    ) {
      throw Object.assign(new Error('session_unavailable'), { code: 'session_unavailable' });
    }
    if (requestedTargetSessionAddress) {
      try {
        await host.applyTargetSelection({
          controlSessionId,
          targetSessionAddress: requestedTargetSessionAddress,
          updateLastFocused: true,
        });
      } catch (error) {
        if (!isStartAttemptCurrent()) return;
        activeStartAttempt = null;
        // Target selection runs before the controller exists, so no machine
        // port can name this refusal and the surface keeps its previous label.
        recordVoiceRuntimeFailure(
          providerId,
          'unstarted',
          'target_selection_rejected',
          readSafeVoiceRuntimeFailureCode(error) ?? 'voice_target_selection_failed',
          undefined,
          undefined,
          readSafeVoiceRuntimeFailureFacts(error).failureCause,
        );
        throw error;
      }
      if (!isStartAttemptCurrent()) return;
    }
    const initialContext = input.initialContext
      ?? host.voiceHooks.onStarted(input.sessionId, hostAuthoredContext);
    host.clearAttemptStatus(controlSessionId);
    const transcriptAttempt: ActiveTranscriptAttempt = {
      controlSessionId,
      controllerAttemptId: null,
      conversationSessionId: null,
      epoch: null,
      attemptIdentity: null,
      lastSequence: 0,
      sequenceOffsetBySource: new Map(),
      stopPromise: null,
    };
    activeTranscriptAttempt = transcriptAttempt;
    closeLevelWriters();
    const levelSourceId = `${providerId}:${controlSessionId}`;
    outputLevelSourceId = levelSourceId;
    if (!usesProviderManagedMic) {
      inputLevelWriter = host.openLevelWriter({ channel: 'input', sourceId: levelSourceId });
    }
    let result;
    try {
      result = await runtime!.start({
        controlSessionId,
        request: {
          ...(initialContext ? { initialContext } : {}),
          ...(requestedTargetSessionAddress ? { requestedTargetSessionAddress } : {}),
          textOnly: input.textOnly === true,
          ...(input.conversationSelection ? { conversationSelection: input.conversationSelection } : {}),
        },
      });
    } catch (error) {
      if (!isStartAttemptCurrent()) return;
      activeStartAttempt = null;
      if (activeTranscriptAttempt === transcriptAttempt) activeTranscriptAttempt = null;
      closeLevelWriters();
      await runtime!.stop().catch(() => {});
      host.voiceHooks.onStopped();
      throw error;
    }
    if (!isStartAttemptCurrent()) return;
    activeStartAttempt = null;
    if (result.status === 'connected') {
      host.voiceHooks.onConnected?.(controlSessionId);
      if (usesProviderManagedMic) {
        inputLevelWriter = host.openLevelWriter({ channel: 'input', sourceId: levelSourceId });
      }
    }
    if (result.status !== 'connected') {
      if (activeTranscriptAttempt === transcriptAttempt) activeTranscriptAttempt = null;
      closeLevelWriters();
      host.voiceHooks.onStopped();
      if (!startOutcomeNamed) {
        // The controller refused or abandoned this Start without reaching a
        // machine port: no state changed, no request was made, and the surface
        // still shows whatever it showed before. Name it once here — this is the
        // only place that observes the outcome.
        recordVoiceRuntimeFailure(
          providerId,
          'unsettled',
          result.status,
          result.status === 'declined'
            ? normalizeVoiceRuntimeFailureCode(result.code)
            : 'voice_start_not_settled',
        );
      }
      if (result.status === 'failed') {
        const code = normalizeVoiceRuntimeFailureCode(result.code);
        throw Object.assign(new Error(code), { code });
      }
    }
  };

  const stop = (): Promise<void> => {
    const transcriptAttempt = activeTranscriptAttempt;
    if (transcriptAttempt?.stopPromise) return transcriptAttempt.stopPromise;
    const completeStop = async (): Promise<void> => {
      const transcriptAttemptIdentityBeforeStop = transcriptAttempt?.attemptIdentity ?? null;
      retireTypedTurnQueue();
      activeStartAttempt = null;
      bargeInCoordinator?.reset();
      closeLevelWriters();
      try {
        await runtime!.stop();
      } finally {
        // Native teardown failure does not retire accepted transcript custody.
        // Join this attempt's carrier drain before propagating the stop result.
        const transcriptAttemptIdentity = activeTranscriptAttempt === transcriptAttempt
          ? transcriptAttempt?.attemptIdentity ?? null
          : transcriptAttemptIdentityBeforeStop;
        const transcriptRelease = transcriptAttemptIdentity
          ? directMediaReleaseByAttemptIdentity.get(transcriptAttemptIdentity)
          : null;
        await transcriptRelease?.catch(() => {});
        if (activeTranscriptAttempt === transcriptAttempt) {
          activeTranscriptAttempt = null;
          host.voiceHooks.onStopped();
        }
      }
    };
    if (!transcriptAttempt) return completeStop();

    let resolveStop!: () => void;
    let rejectStop!: (error: unknown) => void;
    const stopPromise = new Promise<void>((resolve, reject) => {
      resolveStop = resolve;
      rejectStop = reject;
    });
    // The adapter owns transcript-attempt settlement, while the controller owns
    // provider teardown. Publish this attempt's stop before entering controller
    // teardown so duplicate adapter Stops share the same durability drain.
    transcriptAttempt.stopPromise = stopPromise;
    void completeStop().then(
      () => {
        if (transcriptAttempt.stopPromise === stopPromise) {
          transcriptAttempt.stopPromise = null;
        }
        resolveStop();
      },
      (error: unknown) => {
        if (transcriptAttempt.stopPromise === stopPromise) {
          transcriptAttempt.stopPromise = null;
        }
        rejectStop(error);
      },
    );
    return stopPromise;
  };

  const sendContextEvents = (events: readonly VoiceRealtimeJsonValue[], opensResponse: boolean, resumesPersonTurn = false): void => {
    void sendEvents(events, 'synthetic', opensResponse, resumesPersonTurn).catch(async () => {
      await runtime!.fail('voice_context_update_failed').catch(() => {});
    });
  };

  // What asks for a reply while another may be open waits here, goes out one at a time, and ends with its call.
  // Host text never talks over the person or Voice. The reply to a tool's result only waits for the open reply's end,
  // and stays here until it is heard: once another reply came first, it asks again as host text does.
  type FollowUp = Readonly<{ responseId: string; turnOrigin: SpokenActionTurnOrigin; personTurnSeq?: number;
    toolNames: readonly string[]; result: VoiceToolFollowUp }>;
  let waitingRequests: ({ attemptId: number; admit?: () => boolean } & (
    | { followUp: FollowUp }
    | { followUp?: undefined; text: string | VoiceHostTextNow; context?: string }
  ))[] = [];
  function requestFollowUp(followUp: FollowUp): void {
    const attemptId = runtime!.getOwnedAttemptId();
    if (attemptId === null) return;
    waitingRequests.push({ attemptId, followUp });
    sendWaitingRequest();
  }
  const sendHostText = (text: string | VoiceHostTextNow, context?: string, admit?: () => boolean): void => {
    const attemptId = runtime!.getOwnedAttemptId();
    if (attemptId === null) return;
    // A part that keeps changing still has one thing to say.
    const same = waitingRequests.find(waiting => waiting.attemptId === attemptId && !waiting.followUp && waiting.text === text);
    if (same) same.admit = admit;
    else waitingRequests.push({ attemptId, text, context, admit });
    sendWaitingRequest();
  };
  let playingHostStatement = false;
  function sendWaitingRequest(): void {
    if (waitingRequests.length === 0) return;
    const attemptId = runtime!.getOwnedAttemptId();
    waitingRequests = waitingRequests.filter(waiting => waiting.attemptId === attemptId && waiting.followUp?.result.isUntold() !== false);
    // A muted PCM microphone sends nothing, not even the silence that ends a sound.
    const inputClosed = attemptId !== null && resourceAttempts.get(attemptId)?.microphoneMode === 'host_pcm' && mic.isMuted();
    if (spokenObservation || playingHostStatement) return;
    const speaking = projectAdapterSnapshot(host.machine.getSnapshot()).mode === 'speaking';
    const isReady = ({ followUp }: typeof waitingRequests[number]) => followUp && !followUp.result.isOvertaken()
      // Some providers need their last sound to end before a tool's reply begins.
      ? !(speaking && config.beforeToolContinuation) && runtime!.isTurnQuiet(inputClosed, followUp.responseId)
      : !speaking && runtime!.isTurnQuiet(inputClosed);
    for (let next = waitingRequests.find(isReady); next; next = waitingRequests.find(isReady)) {
      if (next.followUp) {
        const { responseId, turnOrigin, personTurnSeq, toolNames, result } = next.followUp;
        const [first, ...rest] = result.isOvertaken() ? config.encodeTextTurn(askToFinishRequest(toolNames)) : [config.encodeToolContinuation(responseId)];
        void runtime!.sendClientControl(first!, { turnOrigin, continuation: true, personTurnSeq, followUp: result }).then(() => sendEvents(rest))
          .catch(async () => { await runtime!.fail('voice_tool_result_delivery_unrecoverable').catch(() => {}); });
        return;
      }
      waitingRequests.splice(waitingRequests.indexOf(next), 1);
      if (next.admit?.() === false) continue;
      const { text, continuesPersonTurn } = readVoiceHostText(next.text);
      const exact = typeof next.text === 'function' ? next.text.exact : undefined;
      if (exact) {
        if (exact.signal.aborted) continue;
        const acknowledge = exact.heard;
        if (!acknowledge) {
          playingHostStatement = true;
          const play = async () => {
            try {
              const output = await config.playHostText?.({ text, signal: exact.signal });
              if (!output || output.status === 'unavailable') {
                await speakDeviceText(text, undefined, { signal: exact.signal, isCurrent: next.admit });
              }
            } finally {
              playingHostStatement = false;
              sendWaitingRequest();
            }
          };
          fireAndForget(play(), { tag: 'VoiceConversation.exactAnnouncement' });
          return;
        }
        const askModel = () => {
          if (!exact.readByModel || runtime!.getOwnedAttemptId() !== next.attemptId) return;
          sendHostText(() => {
            exact.readByModel?.();
            return { text: `Read this question aloud to the person. ${text}`, continuesPersonTurn };
          }, next.context, () => !exact.signal.aborted && next.admit?.() !== false);
        };
        if (!config.playHostText) {
          if (!exact.readByModel) continue;
          askModel();
          return;
        }
        let started = false;
        const onStarted = () => {
          if (started || exact.signal.aborted) return;
          started = true;
          acknowledge();
        };
        fireAndForget(config.playHostText({ text, signal: exact.signal, onStarted }).then(({ status }) => {
          if (status === 'completed') onStarted();
          else if (status === 'unavailable' && !started) askModel();
        }), { tag: 'VoiceConversation.exactAnnouncement' });
        return;
      }
      const events = [...(next.context === undefined ? [] : config.encodeContextUpdate(next.context)), ...config.encodeTextTurn(text)];
      if (events.length === 0) continue;
      sendContextEvents(events, true, continuesPersonTurn);
      return;
    }
  }
  const unsubscribeWaitingRequests = host.machine.subscribe(sendWaitingRequest);

  const adapter: VoiceAdapterController = Object.freeze({
    id: providerId,
    engineKind: 'realtime',
    ...(config.providerSource ? { transcriptSource: config.providerSource } : {}),
    conversationTargeting: config.execution.kind === 'experimental_agent_session_realtime'
      ? 'bound_conversation'
      : 'route_target',
    start,
    stop,
    async toggle(input) {
      if (runtime!.getActiveControlSessionId()) await stop();
      else await start({ ...input, requestedTargetSessionAddress: null });
    },
    async retry() {
      await runtime?.requestReconnect();
    },
    async interrupt({ replyOnly }) {
      if (!replyOnly) return stopActiveWork();
      retireActiveReply(true);
      await interruptActiveResponse();
    },
    async commitInput({ sessionId }) {
      if (isPrivateEntryOpen() || !runtime || runtime.getActiveControlSessionId() !== sessionId) return;
      await runtime.performTurnControl('commit_input');
    },
    beginHoldToTalk({ sessionId }) {
      if (isPrivateEntryOpen() || runtime?.getActiveControlSessionId() !== sessionId) return null;
      const held = runtime.beginHoldToTalk?.() ?? null;
      const { mode } = projectAdapterSnapshot(host.machine.getSnapshot());
      // Holding is the person's turn: a reply still being made or spoken gives way to it.
      if (held && (mode === 'speaking' || mode === 'thinking')) {
        fireAndForget(interruptActiveResponse(), { tag: 'VoiceConversation.heldInterruption' });
      }
      return held;
    },
    async cancelHoldToTalk({ sessionId }) {
      if (runtime?.getOwnedControlSessionId() !== sessionId) return;
      await runtime.cancelHoldToTalk?.();
    },
    async bargeIn() {
      await stopActiveWork();
    },
    setOutputFocusState({ state }) {
      return runtime?.setOutputFocusState?.(state) ?? 'unsupported';
    },
    async setMuted({ muted }) {
      const controlSessionId = runtime?.getOwnedControlSessionId();
      const attemptId = runtime?.getOwnedAttemptId();
      if (!controlSessionId || attemptId === null || attemptId === undefined) return;
      if (muted) {
        await runtime?.cancelHoldToTalk?.();
        if (runtime?.getOwnedAttemptId() !== attemptId || runtime.getOwnedControlSessionId() !== controlSessionId) return;
      }
      // The controller owns the attempt before resource preparation begins.
      // Retain an interruption/user mute on that exact attempt immediately so
      // the eventual capture/connection cannot publish an unmuted resource.
      const resourceAttempt = resourceAttempts.get(attemptId) ?? createResourceAttempt();
      if (!resourceAttempts.has(attemptId)) {
        resourceAttempts.set(attemptId, resourceAttempt);
      }
      if (
        resourceAttempt.inputMuted === muted
        && resourceAttempt.appliedInputMuted === muted
      ) {
        return;
      }
      const previousDesiredMuted = resourceAttempt.inputMuted;
      resourceAttempt.inputMuted = muted;
      // Host capture fails safe toward silence. Unmute is deliberately delayed
      // until the provider/transport has accepted it, so physical audio can
      // never escape while the canonical surface still reports muted.
      if (muted && !usesProviderManagedMic) {
        mic.setMuted(true);
        inputLevelWriter?.reset();
      }
      let settledMuted: boolean | null;
      try {
        settledMuted = await settleInputMute(
          controlSessionId,
          attemptId,
          resourceAttempt,
          () => muted,
        );
      } catch (error) {
        const muteStillOwned = (
          resourceAttempts.get(attemptId) === resourceAttempt
          && resourceAttempt.releasePromise === null
          && runtime?.getOwnedControlSessionId() === controlSessionId
          && runtime.getOwnedAttemptId() === attemptId
        );
        const rejectedValueStillDesired = (
          muteStillOwned
          && resourceAttempt.inputMuted === muted
        );
        if (rejectedValueStillDesired) {
          resourceAttempt.inputMuted = previousDesiredMuted;
        }
        // Any declared provider mute hook may own a secondary capture path.
        // A rejected mute therefore cannot prove physical silence even when
        // the host track is already muted. Retire that exact attempt instead
        // of leaving a truthful-looking muted surface over live input.
        // Rejected unmute stays safely muted and remains explicitly retryable.
        if (rejectedValueStillDesired && config.setInputMuted && muted) {
          await runtime?.fail('voice_input_mute_failed').catch(() => undefined);
        }
        throw error;
      }
      if (
        settledMuted === null
        || resourceAttempts.get(attemptId) !== resourceAttempt
        || resourceAttempt.inputMuted !== settledMuted
      ) {
        return;
      }
      resourceAttempt.appliedInputMuted = settledMuted;
      if (!usesProviderManagedMic) mic.setMuted(isPrivateEntryOpen() || settledMuted);
      if (settledMuted) inputLevelWriter?.reset();
      host.machine.setMuted(controlSessionId, providerId, attemptId, settledMuted);
    },
    sendContextUpdate({ update }) {
      if (runtime!.getActiveControlSessionId()) {
        sendContextEvents(config.encodeContextUpdate(update), false);
      }
    },
    sendContextText({ text }) {
      if (runtime!.getActiveControlSessionId()) {
        sendHostText(text);
      }
    },
    resolveVisualTurn(controlSessionId) {
      if (config.execution.kind !== 'direct_media' || runtime?.getActiveControlSessionId() !== controlSessionId) return null;
      return { nativeDestination: config.readImageTurnDestination?.() ?? null };
    },
    prepareTextTurn({ controlSessionId, conversationSessionId, text, media }) {
      const privateEntry = media && readPrivateEntryMediaSignal();
      const assertCurrentMedia = () => {
        if (media && (privateEntry?.aborted || !media.isCurrent())) {
          throw createVoiceTextTurnRejectedBeforeEffectError(
            Object.assign(new Error('tool_cancelled'), { code: 'tool_cancelled' }),
            'runtime_disposed_before_delivery',
          );
        }
      };
      return async ({ localId, onAccepted }) => {
      const queue = typedTurnQueue;
      const previousTurn = queue.tail;
      let releaseTurn!: () => void;
      queue.tail = new Promise<void>((resolve) => {
        releaseTurn = resolve;
      });
      try {
        await waitForTypedTurnPredecessor(previousTurn, queue.abortController.signal);
        if (disposed || queue !== typedTurnQueue || queue.abortController.signal.aborted) {
          throw createVoiceTextTurnRejectedBeforeEffectError(
            new Error('voice_transcript_attempt_ownership_mismatch'),
            'runtime_disposed_before_delivery',
          );
        }
        assertCurrentMedia();
        let providerText = text;
        const images = media?.input.parts.filter(part => part.kind === 'image');
        if (media) {
          for (const part of media.input.parts) {
            if (part.kind === 'image_description') providerText += `\n\n[Visual observation]\n${part.text}`;
          }
          if (media.input.parts.some(part => part.kind === 'audio')
            || (images?.length && !config.readImageTurnDestination)) {
            throw createVoiceTextTurnRejectedBeforeEffectError(
              Object.assign(new Error('observation_unavailable'), { code: 'observation_unavailable' }),
              'unsupported_action',
            );
          }
        }
        const encodeTurn = () => config.encodeTextTurn(providerText, images?.length ? images : undefined, { typedByPerson: true });
        let events = encodeTurn();
        if (events.length === 0) {
          throw createVoiceTextTurnRejectedBeforeEffectError(
            new Error('voice_text_turn_unsupported'),
            'unsupported_action',
          );
        }
        if (!runtime!.getActiveControlSessionId()) {
          await start({
            sessionId: controlSessionId,
            requestedTargetSessionAddress: null,
            textOnly: true,
          });
          // How the answer comes back is the started conversation's choice.
          events = encodeTurn();
        }
        if (host.resolveConversationSessionId(controlSessionId, providerId) !== conversationSessionId) {
          throw createVoiceTextTurnRejectedBeforeEffectError(
            new Error('voice_transcript_carrier_changed'),
            'provider_rejected_before_acceptance',
          );
        }
        const transcriptAttempt = activeTranscriptAttempt;
        const attemptIdentity = transcriptAttempt?.attemptIdentity ?? null;
        if (
          !transcriptAttempt
          || transcriptAttempt.controlSessionId !== controlSessionId
          || transcriptAttempt.conversationSessionId !== conversationSessionId
          || !attemptIdentity
        ) {
          throw createVoiceTextTurnRejectedBeforeEffectError(
            new Error('voice_transcript_attempt_ownership_mismatch'),
            'provider_rejected_before_acceptance',
          );
        }
        let resolveAcceptanceBarrier!: () => void;
        let rejectAcceptanceBarrier!: (reason: unknown) => void;
        let acceptanceBarrierSettled = false;
        const acceptanceBarrier = new Promise<void>((resolve, reject) => {
          resolveAcceptanceBarrier = () => {
            if (acceptanceBarrierSettled) return;
            acceptanceBarrierSettled = true;
            resolve();
          };
          rejectAcceptanceBarrier = (reason: unknown) => {
            if (acceptanceBarrierSettled) return;
            acceptanceBarrierSettled = true;
            reject(reason);
          };
        });
        // Most turns have no concurrent transcript callback. Keep an acceptance
        // failure observable to a captured final while avoiding an unhandled
        // rejection when there was nothing waiting on this barrier.
        void acceptanceBarrier.catch(() => {});
        activeTypedTurnAcceptanceBarrier = acceptanceBarrier;
        try {
          assertCurrentMedia();
          await sendEvents(events.slice(0, 1), 'person');
          if (images?.length) media?.didSendImage?.();
          if (host.resolveConversationSessionId(controlSessionId, providerId) !== conversationSessionId) {
            throw new Error('voice_transcript_carrier_changed');
          }
          if (
            activeTranscriptAttempt !== transcriptAttempt
            || transcriptAttempt.attemptIdentity !== attemptIdentity
          ) {
            throw new Error('voice_transcript_attempt_ownership_mismatch');
          }
          await host.settleTranscriptPersistence({
            conversationSessionId,
            attemptIdentity,
          });
          await onAccepted();
          resolveAcceptanceBarrier();
          if (activeTypedTurnAcceptanceBarrier === acceptanceBarrier) {
            activeTypedTurnAcceptanceBarrier = null;
          }
          if (host.resolveConversationSessionId(controlSessionId, providerId) !== conversationSessionId) {
            throw new Error('voice_transcript_carrier_changed');
          }
          if (
            activeTranscriptAttempt !== transcriptAttempt
            || transcriptAttempt.attemptIdentity !== attemptIdentity
          ) {
            throw new Error('voice_transcript_attempt_ownership_mismatch');
          }
          await sendEvents(events.slice(1));
        } catch (error) {
          rejectAcceptanceBarrier(error);
          throw error;
        } finally {
          rejectAcceptanceBarrier(new Error('voice_typed_turn_acceptance_unsettled'));
          if (activeTypedTurnAcceptanceBarrier === acceptanceBarrier) {
            activeTypedTurnAcceptanceBarrier = null;
          }
        }
      } finally {
        releaseTurn();
      }
      };
    },
    getSnapshot: () => projectAdapterSnapshot(host.machine.getSnapshot()),
    subscribe(listener) {
      const unsubscribe = host.machine.subscribe(listener);
      answeringListeners.add(listener);
      return () => {
        answeringListeners.delete(listener);
        unsubscribe();
      };
    },
    ...(config.resolveConversationBinding
      ? { resolveConversationBinding: config.resolveConversationBinding }
      : {}),
    resolveSurfaceCapabilities(settings) {
      const capability = config.resolveSurfaceCapabilities(settings);
      if (!capability) return null;
      return Object.freeze({
        allowsGlobalStart: capability.allowsGlobalStart,
        controlSessionScope: capability.controlSessionScope,
        requiresVoiceAgentFeature: capability.requiresVoiceAgentFeature,
        bargeInEnabled: capability.bargeInEnabled,
        ...(capability.holdToTalk === true ? { holdToTalk: true } : {}),
        ...(capability.textReplies === true ? { textReplies: true } : {}),
        ...(toolExposure === 'voice_assistant' ? { canUseBrowserTools: true } : {}),
        cancelResponse: config.protocol.turnControls.cancelResponse,
        ...(capability.interruptionPolicy !== undefined
          ? { interruptionPolicy: capability.interruptionPolicy }
          : {}),
        ...(config.execution.kind === 'experimental_agent_session_realtime'
          ? { agentRuntime: config.execution.agent }
          : {}),
      });
    },
    async performRuntimeAction(actionId) {
      const action = config.runtimeActions?.[actionId];
      if (!action) return { status: 'unsupported' };
      await action();
      return { status: 'completed' };
    },
    resolveContextChannel(settings) {
      if (!runtime!.getActiveControlSessionId() || !config.resolveSurfaceCapabilities(settings)) return null;
      return {
        hostAuthoredContext,
        sendContextualUpdate: (update) => { sendContextEvents(config.encodeContextUpdate(update), false); },
        sendTextMessage: sendHostText,
      };
    },
  });

  return Object.freeze({
    adapter,
    dispose() {
      disposePromise ??= (async () => {
        disposed = true;
        unsubscribePrivateEntry();
        unsubscribeWaitingRequests();
        retireTypedTurnQueue();
        activeStartAttempt = null;
        clearHostedLeaseNotices();
        activeHostedLease = null;
        bargeInCoordinator?.reset();
        closeLevelWriters();
        await stop();
        activeTranscriptAttempt = null;
        recordedTranscriptDrops.clear();
      })().catch((error: unknown) => {
        disposePromise = null;
        throw error;
      });
      return disposePromise;
    },
  });
}
