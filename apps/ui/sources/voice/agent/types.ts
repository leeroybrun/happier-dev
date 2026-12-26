import type {
  ExecutionRunUserTranscriptDirective,
  ExecutionRunTurnStreamReadResponse} from '@happier-dev/protocol/execution/runs/streaming';
import type {
  ExecutionRunReplaySeedRequest,
  ExecutionRunResumeHandle,
  ExecutionRunVoiceAgentIntentInputV1} from '@happier-dev/protocol/execution/runs/startRequest';
import type {
  AcpConfigOptionOverridesV1} from '@happier-dev/protocol/sessions/metadata/overrides';
import type {
  ProviderBoundModelRef} from '@happier-dev/protocol/providers/selection/v1';
import type {
  ConnectedServiceBindingsV2} from '@happier-dev/protocol/connect/connected-service-bindings';
import type {
  VoiceAgentOutputEffectV1,
  VoiceAgentOutputEventV1} from '@happier-dev/protocol/voice/outputEvents';
import type {
  VoiceAssistantAction} from '@happier-dev/protocol/voice/actions';
import type {
  BackendTargetRefV2,
} from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import type { PermissionIntent } from '@happier-dev/agents';
import type { ExternalActionRequesterInvocationBaseV1 } from '@happier-dev/protocol/sessions/creation/externalActionRequesterInvocationBaseV1';
import type { TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol/teams';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';

export type VoiceAgentAgentSource = 'session' | 'agent';
export type VoiceAgentVerbosity = 'short' | 'balanced';
export type VoiceAgentTranscriptPersistenceMode = 'ephemeral' | 'persistent';

export type VoiceAgentAcceptedOutputV1 = Readonly<{
  event: VoiceAgentOutputEventV1;
  effects: readonly VoiceAgentOutputEffectV1[];
}>;

export type VoiceAgentSpokenPicture = Readonly<{
  images: readonly import('@happier-dev/protocol/voice/voiceVisualFeatureContract').VoiceMediaImagePart[];
  source: Readonly<{ signal: AbortSignal; isCurrent?(): boolean }>;
}>;

export type VoiceAgentSendTurnOptions = Readonly<{
  /** Captured by the UI turn owner, never supplied by provider tool arguments. */
  turnOrigin?: import('@/voice/tools/executeSpokenAction').SpokenActionTurnOrigin;
  personTurnSeq?: number;
  includeSharedPicture?: boolean;
  /** Same host read-back used by native tools during this provider turn. */
  playHostText?: import('@happier-dev/plugin-sdk/voice/client').VoiceHostTextPlayback;
  /** Host-authored facts for this turn, excluded from the person's transcript. */
  context?: string;
  onOutputEvent?: (output: VoiceAgentAcceptedOutputV1) => void | Promise<void>;
  /** Called after the daemon has accepted the user transcript, before response streaming. */
  onUserTranscriptAccepted?: () => void | Promise<void>;
  onPreparedInstructionsFor?: (target: NonNullable<ExecutionRunTurnStreamReadResponse['preparedInstructionsFor']>) => void | Promise<void>;
  signal?: AbortSignal;
  userTranscript?: ExecutionRunUserTranscriptDirective;
}>;

export type VoiceAgentStartParams = Readonly<{
  sessionId: string;
  /** Account Launch Profile; distinct from plugin-owned execution Profile custody. */
  launchProfileId?: string | null;
  agentSource?: VoiceAgentAgentSource;
  agentId?: string;
  /** Exact Session target, including configured ACP definitions; never substitute the saved Agent. */
  backendTarget?: BackendTargetRefV2;
  verbosity?: VoiceAgentVerbosity;
  /** Omitted attached choices are resolved from the applied Session by the host. */
  chatModelId?: string;
  commitModelId?: string;
  chatModelSelection?: ProviderBoundModelRef;
  commitModelSelection?: ProviderBoundModelRef;
  chatTeamCredentialModel?: TeamCredentialProviderModelSelectionV1;
  commitTeamCredentialModel?: TeamCredentialProviderModelSelectionV1;
  sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1;
  /** Session-sourced Voice starts follow the bound target Agent's applied auth selection. */
  connectedServices?: ConnectedServiceBindingsV2;
  /**
   * Daemon-only: forces commits to use a separate vendor session even when commitModelId matches chatModelId.
   */
  commitIsolation?: boolean;
  permissionIntent: PermissionIntent;
  idleTtlSeconds: number;
  initialContext: string;
  voicePolicy?: ExecutionRunVoiceAgentIntentInputV1['voicePolicy'];
  /**
   * Daemon-only: controls whether initial context is injected during bootstrap or deferred until
   * the first real user turn.
   */
  initialContextMode?: 'bootstrap' | 'first_turn';
  /**
   * Daemon-only: optional bootstrap behavior for newly created sessions.
   * When enabled, the daemon will warm the vendor session before the first user turn.
   */
  bootstrapMode?: 'ready_handshake' | 'none';
  /**
   * Daemon-only: explicit legacy READY response budget, after native provisioning
   * and prompt admission. Ordinary starts use the daemon's response budget.
   */
  bootstrapTimeoutMs?: number;
  transcript?: Readonly<{ persistenceMode?: VoiceAgentTranscriptPersistenceMode; epoch?: number }>;
  replay?: ExecutionRunReplaySeedRequest | null;
  /**
   * Daemon-only: if provided, the client will attempt to ensure/reattach to this execution run id.
   */
  existingRunId?: string | null;
  /**
   * Daemon-only: when ensuring a runId, controls whether the daemon may vendor-resume the run
   * when it is present but not currently running.
   */
  resumeWhenInactive?: boolean;
  /**
   * Daemon-only: resume handle used when starting a new execution run via provider resume.
   */
  resumeHandle?: ExecutionRunResumeHandle | null;
  /**
   * Daemon-only: controls execution-run retention policy.
   */
  retentionPolicy?: 'ephemeral' | 'resumable';
  /**
   * Unified voice tool surface for the current UI state. Used by both local and daemon-backed
   * voice agents so prompts never advertise tools that the UI will reject or privacy-block.
   */
  disabledActionIds?: readonly string[];
}>;

export type VoiceAgentStartResult = Readonly<{
  voiceAgentId: string;
  voiceImageDestination?: string;
  voiceReady?: import('@happier-dev/protocol/execution/runs/responseSchemas').ExecutionRunStartResponse['voiceReady'];
  actionInvocation?: ExternalActionRequesterInvocationBaseV1;
  preparedInstructionsFor?: ExecutionRunTurnStreamReadResponse['preparedInstructionsFor'];
  effective?: {
    chatModelId: string;
    commitModelId: string;
    permissionIntent: PermissionIntent;
  };
}>;

export type VoiceAgentTurnStreamEvent =
  | Readonly<{ t: 'voice_output'; output: VoiceAgentOutputEventV1 }>
  | Readonly<{ t: 'delta'; textDelta: string }>
  | Readonly<{ t: 'done'; assistantText: string; actions?: VoiceAssistantAction[] }>
  | Readonly<import('@happier-dev/protocol/execution/runs/streaming').ExecutionRunTurnStreamEventError>
  | Readonly<{ t: 'cancelled' }>;

const PROCESS_LOCAL_VOICE_AGENT_ACTION_EFFECT_ID = Symbol.for(
  'happier.voice.processLocalVoiceAgentActionEffectId',
);

/**
 * Carries canonical stream identity through the current UI process's internal turn response
 * without adding a field to the public VoiceAssistantAction protocol shape. This metadata is not
 * persisted and provides no cross-restart guarantee. Transport normalization preserves the action
 * object reference, while JSON/protocol consumers continue to see only `{ t, args }`.
 */
export type VoiceAgentActionWithEffectId = VoiceAssistantAction & Readonly<{
  [PROCESS_LOCAL_VOICE_AGENT_ACTION_EFFECT_ID]?: string;
}>;

export function attachVoiceAgentActionEffectId(
  action: VoiceAssistantAction,
  effectId: string,
): VoiceAgentActionWithEffectId {
  const actionWithEffectId = { ...action } as VoiceAgentActionWithEffectId;
  Object.defineProperty(actionWithEffectId, PROCESS_LOCAL_VOICE_AGENT_ACTION_EFFECT_ID, {
    configurable: false,
    enumerable: false,
    value: effectId,
    writable: false,
  });
  return actionWithEffectId;
}

export function readVoiceAgentActionEffectId(action: unknown): string | null {
  if (!action || typeof action !== 'object') return null;
  const effectId = (action as VoiceAgentActionWithEffectId)[PROCESS_LOCAL_VOICE_AGENT_ACTION_EFFECT_ID];
  return typeof effectId === 'string' && effectId.trim().length > 0 ? effectId : null;
}

export type VoiceAgentHandle = Readonly<{
  signal?: AbortSignal;
  actionInvocation?: ExternalActionRequesterInvocationBaseV1;
  /** Current provider send on this existing Run; native and MCP tools share its origin. */
  toolTurnContext?: { current?: Readonly<Pick<VoiceAgentSendTurnOptions, 'turnOrigin' | 'personTurnSeq' | 'playHostText'>> };
  voicePolicy?: ExecutionRunVoiceAgentIntentInputV1['voicePolicy'];
  voiceImageDestination?: string;
  accountLifetime: ServerAccountScopeLifetime;
  /** Transcript-memory boundary admitted with this handle, shared by replay and welcome. */
  transcriptEpoch: number;
  metadataSessionId: string | null;
  client: VoiceAgentClient;
  voiceAgentId: string;
  backend: 'daemon';
  rpcSessionId: string;
  agentBackendId: string | null;
  agentBackendTarget?: import('@happier-dev/protocol/backends/targets/backendTargetRef').BackendTargetRefV1;
}>;

export interface VoiceAgentClient {
  start(params: VoiceAgentStartParams): Promise<VoiceAgentStartResult>;
  sendTurn(
    params: Readonly<{
      sessionId: string;
      voiceAgentId: string;
      userText: string;
      displayUserText?: string;
      picture?: VoiceAgentSpokenPicture;
      /**
       * Aborts the in-flight non-streaming daemon turn so barge-in / user cancel actually terminates
       * the read loop and cancels the daemon turn stream, instead of letting it poll to timeout.
       */
      signal?: AbortSignal;
      userTranscript?: ExecutionRunUserTranscriptDirective;
      onUserTranscriptAccepted?: () => void | Promise<void>;
      onPreparedInstructionsFor?: VoiceAgentSendTurnOptions['onPreparedInstructionsFor'];
    }>,
  ): Promise<{ assistantText: string; actions?: VoiceAssistantAction[] }>;
  welcome(
    params: Readonly<{ sessionId: string; voiceAgentId: string; welcomeText?: string }>,
  ): Promise<{ assistantText: string; preparedInstructionsFor?: ExecutionRunTurnStreamReadResponse['preparedInstructionsFor'] }>;
  startTurnStream(
    params: Readonly<{
      sessionId: string;
      voiceAgentId: string;
      userText: string;
      displayUserText?: string;
      images?: readonly import('@happier-dev/protocol/execution/runs/streaming').ExecutionRunVoiceTurnImage[];
      speechSegmentTargetChars?: number;
      resume?: boolean;
      userTranscript?: ExecutionRunUserTranscriptDirective;
      signal?: AbortSignal;
    }>,
  ): Promise<{ streamId: string }>;
  readTurnStream(
    params: Readonly<{ sessionId: string; voiceAgentId: string; streamId: string; cursor: number; maxEvents?: number; waitForEvents?: boolean; signal?: AbortSignal }>,
  ): Promise<ExecutionRunTurnStreamReadResponse>;
  cancelTurnStream(params: Readonly<{ sessionId: string; voiceAgentId: string; streamId: string }>): Promise<{ ok: true }>;
  commitUserTranscript?(params: Readonly<{
    sessionId: string;
    voiceAgentId: string;
    text: string;
    displayText?: string;
    localId: string;
  }>): Promise<{ ok: true }>;
  commit(params: Readonly<{ sessionId: string; voiceAgentId: string; kind: 'session_instruction'; maxChars?: number }>): Promise<{ commitText: string }>;
  stop(params: Readonly<{ sessionId: string; voiceAgentId: string; signal?: AbortSignal }>): Promise<{ ok: true }>;
}
