import type { VoiceAgentSelectionObserver } from '@/voice/binding/voiceConversationBindingTypes';
import type { PendingDeliveryBlockedReason } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import { readRpcErrorCode } from '@/sync/runtime/rpcErrors';
import { readConnectedServiceUxDiagnosticFromError, type ConnectedServiceUxDiagnosticV1 } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';
import type { SessionAddress } from '@/sync/domains/session/sessionAddress';
import type { VoiceConversationSelection } from '@/voice/binding/voiceConversationBindingTypes';
import type { VoiceConversationInUseVoice } from '@happier-dev/protocol/actions/voiceConversationActionFamily';
import type { MountedVoiceVisualTurn, VoiceMediaInput } from '@happier-dev/protocol/voice/voiceVisualFeatureContract';
import type {
  VoiceOutputFocusApplication,
  VoiceOutputFocusState,
} from '@happier-dev/plugin-sdk/voice/client';

export type VoiceAdapterId = string;
export type VoiceAdapterEngineKind = 'local' | 'realtime';
export type VoiceSessionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
export type VoiceSessionMode = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';
export type VoiceSessionPresentationState = 'reconnecting' | 'interrupted' | 'ending';
export type VoiceAdapterTranscriptMode = 'native_session' | 'synthetic';
export type VoiceInterruptionPolicy = 'disabled' | 'client_two_stage' | 'provider_immediate';
export type VoiceConversationTargeting = 'route_target' | 'bound_conversation';
/**
 * Normalized execution-owned authority over host-authored conversation
 * context. `session_context` providers let Happier author the conversation's
 * bootstrap and ongoing stored-session context. `current_ui_only` providers
 * attach to an Agent session whose own runtime owns the authoritative prompt
 * and startup context; Happier may add no bootstrap or stored-session item
 * there and sends only the authorized current-UI metadata projection.
 */
export type VoiceHostAuthoredContextScope = 'session_context' | 'current_ui_only';

/** Classifies the host-authored payload before an adapter transport delivers it. */
export type HostAuthoredContextClass = 'current_ui' | 'session_context';

export type VoiceAdapterSurfaceCapabilities = Readonly<{
  allowsGlobalStart: boolean;
  controlSessionScope: 'surface' | 'global';
  requiresVoiceAgentFeature: boolean;
  bargeInEnabled: boolean;
  canUseBrowserTools?: boolean;
  /** Omission is treated as unsupported by the host projection. */
  cancelResponse?: 'unsupported' | 'immediate';
  interruptionPolicy?: VoiceInterruptionPolicy;
  /** One held turn can start a conversation: the runtime opens muted and gates its own microphone. */
  holdToTalk?: boolean;
  /** The service can answer in text alone, so the Spoken replies preference applies to it. */
  textReplies?: boolean;
  /** Browser detector provided by the trusted host for this runtime. */
  localSpeechDetector?: 'web_vad';
  /** Qualified Agent runtime required by runtime-install recovery, when applicable. */
  agentRuntime?: Readonly<{ pluginId: string; localId: string }>;
}>;

/**
 * Host words written when they really go out, so they say what is true then. With `continuesPersonTurn` the reply goes on with
 * what the person last asked for and may look at what they shared then, but it is never the person's own yes.
 */
export type VoiceHostTextNow = (() => Readonly<{ text: string; continuesPersonTurn: boolean }>) & Readonly<{
  /** Host words spoken as written. Questions supply a playback acknowledgment. */
  exact?: Readonly<{
    signal: AbortSignal;
    heard?(): void;
    readByModel?(): void;
    shownOnCard?(): void;
  }>;
}>;

/** What to send for host words, read at the moment they go out. */
export function readVoiceHostText(text: string | VoiceHostTextNow): ReturnType<VoiceHostTextNow> {
  return typeof text === 'string' ? { text, continuesPersonTurn: false } : text();
}

export type VoiceAdapterContextChannel = Readonly<{
  /** Which host-authored context this provider's execution kind authorizes. */
  hostAuthoredContext: VoiceHostAuthoredContextScope;
  sendContextualUpdate(update: string, contextClass: HostAuthoredContextClass): void;
  /**
   * Context reaches the provider without becoming the person's visible request. The words can wait for a quiet
   * moment: `admit` runs when they really go out, and false drops them.
   */
  sendTextMessage(text: string | VoiceHostTextNow, context?: string, admit?: () => boolean): void;
  announceAssistantText?(text: string, admit?: () => boolean): void;
}>;

export type VoiceAdapterRuntimeActionResult =
  | Readonly<{ status: 'completed' }>
  | Readonly<{ status: 'unsupported' }>
  | Readonly<{ status: 'failed'; code: string }>;

export type VoiceAdapterConversationBinding = Readonly<{
  conversationSessionAddress: SessionAddress;
  transcriptMode: VoiceAdapterTranscriptMode;
  targetSessionAddress: SessionAddress | null;
}>;

/** Non-secret preparation facts retained with an attempt, including its terminal recovery. */
export type VoiceAttemptRecoveryTarget = Readonly<{
  serverId: string;
  machineId: string;
  machineLabel: string | null;
  agentRuntime: VoiceAdapterSurfaceCapabilities['agentRuntime'] | null;
}>;

export type VoiceSessionSnapshot = Readonly<{
  adapterId: VoiceAdapterId | null;
  sessionId: string | null;
  status: VoiceSessionStatus;
  mode: VoiceSessionMode;
  canStop: boolean;
  canCommitInput?: boolean;
  /** The capture finishes the turn itself on silence; Send is only an early finish. */
  inputEndsOnSilence?: boolean;
  /** Finishing the turn puts the words into the composer; nothing is sent. */
  inputToComposer?: boolean;
  canHoldToTalk?: boolean;
  micMuted?: boolean;
  /** A held turn has the microphone open now, whatever `micMuted` says about the call. */
  inputHeld?: boolean;
  errorCode?: string;
  hostedQuotaRecovery?: 'admission_refused' | 'stopped';
  errorMessage?: string;
  /** Sanitized provider prose from the runtime error-copy owner. */
  errorProviderMessage?: string;
  errorProviderError?: import('@happier-dev/protocol/providers/errors').ProviderErrorV1;
  errorUsageLimit?: import('@/voice/runtime/machine/voiceConversationRuntimeTypes').VoiceMachineError['usageLimit'];
  errorFailureCause?: import('@/voice/runtime/voiceRuntimeFailureCode').VoiceRuntimeFailureCause;
  /** Native/provider turn dispatch only; Pending persistence can remain indeterminate. */
  errorEffectAttempted?: boolean;
  errorConnectedServiceDiagnostic?: ConnectedServiceUxDiagnosticV1;
  errorRecoveryAction?: import('@/voice/runtime/machine/voiceConversationRuntimeTypes').VoiceMachineRecoveryAction;
  errorPresentation?: import('@/voice/runtime/machine/voiceConversationRuntimeTypes').VoiceMachineErrorPresentation;
  presentationState?: VoiceSessionPresentationState;
  /** The owned realtime controller admits Retry throughout reconnecting. */
  reconnectRetryAvailable?: boolean;
  /** The current connected adapter's accepted application snapshot. Unknown is omitted. */
  inputDeviceLabel?: string;
  inUseVoice?: VoiceConversationInUseVoice;
  hostedLeaseWarningMinutes?: number;
  /** Exact Session instructions accepted by this attempt's supported carrier; unknown is omitted. */
  preparedInstructionsFor?: SessionAddress;
  /** When the person stopped speaking, until Voice's first sound or the person's next words. */
  silentSince?: number;
  agentRuntime?: import('@/voice/runtime/machine/voiceConversationRuntimeTypes').VoiceAgentRuntimeProjection;
  recoveryTarget?: VoiceAttemptRecoveryTarget | null;
}>;

export type VoiceAdapterController = Readonly<{
  id: VoiceAdapterId;
  engineKind: VoiceAdapterEngineKind;
  /** Exact provider contribution persisted on synthetic realtime turns. */
  transcriptSource?: Readonly<{ pluginId: string; contributionId: string }>;
  /**
   * Normalized execution-owned navigation semantics. Agent-session attachments
   * open their exact bound conversation; route-target providers may re-resolve
   * when the visible target changes. Omission preserves legacy route targeting.
   */
  conversationTargeting?: VoiceConversationTargeting;
  start(input: Readonly<{
    conversationSelection?: VoiceConversationSelection;
    onConversationSelection?: (selection: VoiceConversationSelection) => void;
    onAgentSelection?: VoiceAgentSelectionObserver;
    sessionId: string;
    requestedTargetSessionAddress: SessionAddress | null;
    initialContext?: string;
    textOnly?: boolean;
    /** Opens the conversation with the microphone closed: the person is holding to talk, or typing. */
    startMuted?: boolean;
  }>): Promise<void>;
  stop(input: Readonly<{ sessionId: string; reason?: 'continued_elsewhere'; signal?: AbortSignal }>): Promise<void>;
  toggle(input: Readonly<{ sessionId: string }>): Promise<void>;
  /** Routes a recovery through the exact active attempt without replacing it. */
  retry?(input: Readonly<{
    sessionId: string;
    requestedTargetSessionAddress: SessionAddress | null;
  }>): Promise<void>;
  interrupt(input: Readonly<{ sessionId: string; replyOnly?: boolean }>): Promise<void>;
  commitInput?(input: Readonly<{ sessionId: string }>): Promise<void>;
  beginHoldToTalk?(input: Readonly<{ sessionId: string }>): import('@/voice/runtime/controller/VoiceConversationController').VoiceHeldInput | null;
  cancelHoldToTalk?(input: Readonly<{ sessionId: string }>): Promise<void>;
  bargeIn?(input: Readonly<{ sessionId: string }>): Promise<void>;
  /**
   * Applies the native audio-session's provider-neutral output policy through
   * the admitted runtime attempt. Omission is a fail-closed unsupported result.
   */
  setOutputFocusState?(input: Readonly<{
    sessionId: string;
    state: VoiceOutputFocusState;
  }>): VoiceOutputFocusApplication;
  setMuted(input: Readonly<{ sessionId: string; muted: boolean }>): Promise<void>;
  sendContextUpdate(input: Readonly<{ sessionId: string; update: string }>): void;
  sendContextText?(input: Readonly<{ sessionId: string; text: string }>): void;
  /** Omission means this adapter cannot carry even a helper description on a turn. */
  readSpokenPictureDestination?(controlSessionId: string): string | undefined;
  resolveVisualTurn?(controlSessionId: string): Readonly<{
    nativeDestination: string | null;
    helper?: MountedVoiceVisualTurn['helper'];
  }> | null;
  prepareTextTurn?(input: Readonly<{
    controlSessionId: string;
    conversationSessionId: string;
    text: string;
    /** Ephemeral parts. Only the original text goes into Pending. */
    media?: Readonly<{ input: VoiceMediaInput; isCurrent(): boolean; didSendImage?(): void }>;
  }>): (dispatch: Readonly<{
    localId: string;
    deliveryCommand: 'interrupt_and_send';
    onAccepted(): Promise<void>;
  }>) => Promise<void>;
  getSnapshot(): VoiceSessionSnapshot;
  subscribe?(listener: () => void): () => void;
  resolveConversationBinding?(input: Readonly<{
    conversationSelection?: VoiceConversationSelection;
    onConversationSelection?: (selection: VoiceConversationSelection) => void;
    onAgentSelection?: VoiceAgentSelectionObserver;
    controlSessionId: string;
    requestedTargetSessionAddress: SessionAddress | null;
    settings: unknown;
    signal?: AbortSignal;
  }>): Promise<VoiceAdapterConversationBinding | null>;
  resolveBindingTranscriptMode?(settings: unknown): VoiceAdapterTranscriptMode | null;
  resolveSurfaceCapabilities?(voiceSettings: unknown): VoiceAdapterSurfaceCapabilities | null;
  resolveContextChannel?(voiceSettings: unknown): VoiceAdapterContextChannel | null;
  performRuntimeAction?(actionId: string): Promise<VoiceAdapterRuntimeActionResult>;
}>;

export type BundledVoiceRuntimeContribution = Readonly<{
  adapter: VoiceAdapterController;
  dispose(): Promise<void>;
}>;

/**
 * A provider may name a turn rejection only while it can still prove that no
 * provider text event was sent. The durable pending owner consumes this marker
 * to settle that exact row terminally; all unmarked errors remain uncertain.
 */
export const VOICE_TEXT_TURN_REJECTED_BEFORE_EFFECT = 'VOICE_TEXT_TURN_REJECTED_BEFORE_EFFECT' as const;

export type VoiceTextTurnRejectedBeforeEffectReason = Extract<
  PendingDeliveryBlockedReason,
  | 'provider_unavailable_before_acceptance'
  | 'runtime_disposed_before_delivery'
  | 'provider_rejected_before_acceptance'
  | 'unsupported_action'
>;

export type VoiceTextTurnRejectedBeforeEffectError = Error & Readonly<{
  code: typeof VOICE_TEXT_TURN_REJECTED_BEFORE_EFFECT;
  pendingDeliveryBlockedReason: VoiceTextTurnRejectedBeforeEffectReason;
  cause: unknown;
}>;

export function createVoiceTextTurnRejectedBeforeEffectError(
  error: unknown,
  pendingDeliveryBlockedReason: VoiceTextTurnRejectedBeforeEffectReason,
): VoiceTextTurnRejectedBeforeEffectError {
  const rejection = new Error(
    error instanceof Error ? error.message
      : typeof error === 'string' && error.trim() ? error : 'voice_text_turn_rejected_before_effect',
    { cause: error },
  );
  if (error instanceof Error) rejection.name = error.name;
  const rpcErrorCode = readRpcErrorCode(error);
  const uxDiagnostic = readConnectedServiceUxDiagnosticFromError(error);
  return Object.assign(rejection, {
    code: VOICE_TEXT_TURN_REJECTED_BEFORE_EFFECT,
    pendingDeliveryBlockedReason,
    cause: error,
    ...(rpcErrorCode ? { rpcErrorCode } : {}),
    ...(uxDiagnostic ? { uxDiagnostic } : {}),
  });
}

export function isVoiceTextTurnRejectedBeforeEffectError(
  error: unknown,
): error is VoiceTextTurnRejectedBeforeEffectError {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as Readonly<{
    code?: unknown;
    pendingDeliveryBlockedReason?: unknown;
  }>;
  return candidate.code === VOICE_TEXT_TURN_REJECTED_BEFORE_EFFECT
    && (
      candidate.pendingDeliveryBlockedReason === 'provider_unavailable_before_acceptance'
      || candidate.pendingDeliveryBlockedReason === 'runtime_disposed_before_delivery'
      || candidate.pendingDeliveryBlockedReason === 'provider_rejected_before_acceptance'
      || candidate.pendingDeliveryBlockedReason === 'unsupported_action'
    );
}
