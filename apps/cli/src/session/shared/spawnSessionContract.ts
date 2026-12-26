import type { LaunchProfileRevisionV1 } from '@happier-dev/protocol/profiles/launchProfileRevisionV1';
import { z } from 'zod/mini';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ActionExecutorContext } from '@happier-dev/protocol';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { SessionIdSchema, TurnIdSchema } from '@happier-dev/protocol/sessions/idsV1';
import { SessionOrganizationPlacementV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { SPAWN_SESSION_ERROR_CODES, SpawnSessionErrorCodeSchema, normalizeSpawnSessionErrorDetail } from '@happier-dev/protocol/spawnSession';
import type { SessionSpawnLaunchErrorV1 } from '@happier-dev/protocol/spawnSession';
import { SessionRuntimeFailureCauseV1Schema, type SessionWorkspaceFailureCodeV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { projectSessionWorkspaceLaunchErrorV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnLaunchErrorV1';
import { SessionTurnProviderCheckpointV1Schema } from '@happier-dev/protocol/sessions/turns/sessionTurnMutationV1';
import type { AcpConfigOptionOverridesV1, AgentExecutionTargetV1, AgentSessionStartupInstructionsV1, BackendTargetRefV2, CallerInputConstraintsV1, MachinePoolSelectionOriginV1, ConnectedServiceMaterializationIdentityV1, RuntimeDescriptorV1, SessionAttachMetadataIdentityPolicy, SessionCapabilitySelectionV1, SessionInitialAccessDraftV1, SessionManagerV1, SessionRolesV1, SessionInitialGoalRequestV1, SessionCreateOriginFieldsV1, SessionProviderBindingMetadataV1, SecretReferenceOverlayV1, SpawnSessionExecutionAuthorization, SpawnSessionErrorCode, SpawnSessionErrorDetail } from '@happier-dev/protocol';

import type { PermissionMode, SessionCreationOutcome } from '@/api/types';
import type {
  HostPrivatePersistedTakeoverAdmission,
} from '@/daemon/spawn/persistedTakeoverAdmission';
import type { TerminalSpawnOptions } from '@/terminal/runtime/terminalConfig';
import { asHostProtocolZod } from '@/plugins/runtime/protocolComposableZodAdapter';
import type { RequesterWorkAttributionV1 } from '@/daemon/lifecycle/requesterWorkAttribution';
import type { AdmittedRequesterSessionBootstrap, RequesterSessionRuntimeContext } from '@/daemon/sessionEncryption/requesterSessionCredentials';

import type { RequesterSessionCustodyRefusalCode } from '@/daemon/sessionEncryption/requesterCurrentness';

export { SPAWN_SESSION_ERROR_CODES };
export type { SpawnSessionErrorCode, SpawnSessionErrorDetail } from '@happier-dev/protocol';

export const AGENT_SESSION_CONTINUATION_UNREACHABLE_ERROR_NAME =
  'AgentSessionContinuationUnreachableError';

export function isAgentSessionContinuationUnreachableError(error: unknown): error is Error {
  return error instanceof Error
    && error.name === AGENT_SESSION_CONTINUATION_UNREACHABLE_ERROR_NAME;
}

export const SESSION_RUNNER_EXIT_CODES = Object.freeze({
  CONTINUATION_UNREACHABLE: 78,
  TERMINAL_FOLLOW_ADMISSION_FAILED: 79,
});

const SESSION_RUNNER_FAILURE_CAUSE_PREFIX = 'happier-session-runner-failure-cause:';

/** Typed, redacted terminal diagnostic on the runner's existing stderr transport. */
export function formatSessionRunnerFailureCause(
  cause: NonNullable<SessionSpawnLaunchErrorV1['failureCause']>,
): string {
  return `\n${SESSION_RUNNER_FAILURE_CAUSE_PREFIX}${JSON.stringify(cause)}`;
}

/** The daemon validates the process-boundary payload with the canonical cause schema. */
export function readSessionRunnerFailureCause(stderr: string): SessionSpawnLaunchErrorV1['failureCause'] {
  for (const line of stderr.split(/\r?\n/u)) {
    if (!line.startsWith(SESSION_RUNNER_FAILURE_CAUSE_PREFIX)) continue;
    try {
      const parsed = SessionRuntimeFailureCauseV1Schema.safeParse(JSON.parse(line.slice(SESSION_RUNNER_FAILURE_CAUSE_PREFIX.length)) as unknown);
      if (parsed.success) return parsed.data;
    } catch { /* Incomplete stream records remain ordinary stderr evidence. */ }
  }
  return undefined;
}

export function omitSessionRunnerFailureCauseRecords(stderr: string): string {
  return stderr.split(/\r?\n/u).filter(line => !line.startsWith(SESSION_RUNNER_FAILURE_CAUSE_PREFIX)).join('\n');
}

const NativeForkProviderSessionIdSchema = z.string().check(z.minLength(1), z.maxLength(2_000), z.refine((value) => value === value.trim(), 'Provider session id must not contain leading or trailing whitespace'));
const NativeForkCwdSchema = z.string().check(z.minLength(1), z.maxLength(10_000), z.refine((value) => value.trim().length > 0, 'Native fork cwd must not be blank'));

export const NativeForkSourceSchema = z.readonly(z.strictObject({
  sessionId: asHostProtocolZod(SessionIdSchema),
  providerSessionId: NativeForkProviderSessionIdSchema,
  cwd: NativeForkCwdSchema,
  target: z.optional(z.readonly(z.strictObject({
    turnId: TurnIdSchema,
    providerCheckpoint: SessionTurnProviderCheckpointV1Schema,
  }))),
}));
export type NativeForkSource = z.infer<typeof NativeForkSourceSchema>;

const NATIVE_FORK_SOURCE_V1_TRANSPORT_PREFIX = 'nfs1:';
const NATIVE_FORK_SOURCE_V1_TRANSPORT_MAX_LENGTH = 24_000;
const nativeForkSourceTextEncoder = new TextEncoder();
const nativeForkSourceTextDecoder = new TextDecoder('utf-8', { fatal: true });

/** Secret-free, canonical argv transport between the daemon and its session runner. */
export function serializeNativeForkSourceV1(source: NativeForkSource): string {
  const parsed = NativeForkSourceSchema.parse(source);
  const encoded = `${NATIVE_FORK_SOURCE_V1_TRANSPORT_PREFIX}${encodeBase64(
    nativeForkSourceTextEncoder.encode(JSON.stringify(parsed)),
    'base64url',
  ).replace(/=+$/u, '')}`;
  if (encoded.length > NATIVE_FORK_SOURCE_V1_TRANSPORT_MAX_LENGTH) {
    throw new Error('Native fork source transport exceeds its maximum length');
  }
  return encoded;
}

export function deserializeNativeForkSourceV1(value: string): NativeForkSource {
  if (
    value.length > NATIVE_FORK_SOURCE_V1_TRANSPORT_MAX_LENGTH
    || !/^nfs1:[A-Za-z0-9_-]+$/u.test(value)
  ) {
    throw new Error('Invalid native fork source transport');
  }
  try {
    const parsed = NativeForkSourceSchema.parse(JSON.parse(nativeForkSourceTextDecoder.decode(decodeBase64(
      value.slice(NATIVE_FORK_SOURCE_V1_TRANSPORT_PREFIX.length),
      'base64url',
    ))) as unknown);
    if (serializeNativeForkSourceV1(parsed) !== value) {
      throw new Error('Invalid native fork source transport');
    }
    return parsed;
  } catch {
    throw new Error('Invalid native fork source transport');
  }
}

/**
 * Canonical daemon session-spawn contract shared by API, daemon, and session owners.
 *
 * Keep this module free of RPC registration/runtime imports so lower-level session code never
 * depends on the high-level handler graph merely to describe a spawn request or response.
 */
export interface SpawnSessionOptions extends SessionCreateOriginFieldsV1 {
  /** Admitted managed creation identity carried to native Project files custody. */
  managedCreation?: import('@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1').SessionManagedCreationV1;
  /** Birth-only private provenance; never an existing Session mutation. */
  authoringOrigin?: import('@happier-dev/protocol/plugins/ui').PluginUiNewSessionSeedOriginV1;
  /** Authored Session ceiling, committed before the native runner opens. */
  workspaceWrites?: 'allow' | 'deny';
  nativeSandbox?: 'on' | 'off';
  /** Original cold-start operation, retained only until native Session open. Never serialized. */
  projectSetupOperation?: import('@/workspaces/projectSetup/projectSetupExecution').ProjectSetupOperationContext;
  allowedTools?: readonly string[];
  unlistedTools?: 'ask' | 'deny';
  /** Invocation-only verified credential/policy owner; excluded from durable spawn state. */
  requesterSessionBootstrap?: AdmittedRequesterSessionBootstrap;
  /** Existing invocation runtime passed by recovery; adopted by the ordinary tracked Session only. */
  requesterSessionRuntimeContext?: RequesterSessionRuntimeContext;
  /** Host-only private custody reference; never a transported Action or respawn credential. */
  requesterSessionCredentialFile?: string;
  /** Host-only facts from verified requester admission; never accepted from raw spawn input. */
  requesterWorkAttributionV1?: RequesterWorkAttributionV1;
  /** Launch-time Home access recheck. Never persisted or retained as runtime authority. */
  verifyRequesterMachineAdmissionCurrent?: () => Promise<boolean>;
  /** Host-owned launch admission; a typed refusal is presentation, never launch authority. Never persisted. */
  beforeSessionRunnerLaunch?: () => Promise<boolean | SessionSpawnLaunchErrorV1>;
  /** Exact attach snapshot consumed by an admitted encrypted Pending wake. Host-private and invocation-only. */
  admittedPendingSessionAttach?: Readonly<{ sessionId: string;
    context: import('@/daemon/sessionEncryption/resolveExistingSessionAttachContext').ExistingSessionAttachContext }>;
  /** Invocation-only admitted Resume caller; raw spawn requests cannot supply this. */
  resumeActionContext?: ActionExecutorContext;
  /** Verified spawn invocation and its reviewed native children. Never serialized or reused for release. */
  spawnActionContext?: import('@/rpc/handlers/_actionDispatchAdapter').RpcActionExecutorContext;
  /** Host-only: another person's stopped Session, run again on its signed start. Its launch creates no Session. */
  scopedSessionReopen?: Readonly<{ sessionId: string; waitingMessageId: string; requestedAt: number; localPersonStopAt?: number;
    requester: import('@/daemon/spawn/scopedSessionLaunch').ScopedSessionRequester;
    followedApprovalProfile?: import('@happier-dev/protocol/actions/approvalProfileActionRowV1').SessionApprovalProfilePolicyV1 | null }>;
  machineId?: string;
  directory: string;
  /** Daemon-owned directory routing fact; filesystem authority comes from the allocation record. */
  directoryKind?: 'path' | 'managed';
  /** Trusted creator evidence for a fresh replay row committed before runner launch. */
  freshSessionCreation?: boolean;
  /** Authored checkout intent retained until the selected Machine realizes its first launch. */
  checkoutCreationDraft?: import('@happier-dev/protocol/sessions/authoring/creationFieldsV1').SessionAuthoringCheckoutCreationDraftV1;
  /** Host-private fork seed; the daemon must prove source allocation ownership before reading. */
  managedDirectorySeed?: Readonly<{
    sourceSessionId: string;
    sourceSessionCreationTag?: string;
    sourcePath: string;
  }>;
  /**
   * Daemon-only spawn idempotency salt.
   *
   * When set, the daemon treats the spawn request as unique for the purposes of spawn request
   * coalescing (prevents returning a recent success session id for rapid consecutive spawns).
   *
   * It remains in-memory only. Fresh runners may receive it through the protected
   * `HAPPIER_SESSION_STARTUP_SPAWN_NONCE` environment carrier solely to settle their
   * own terminal startup result; it is not persisted or exposed as a general child control.
   */
  spawnNonce?: string;
  /**
   * Opaque host-derived create-or-rejoin identity for a canonical Session
   * spawn. It is distinct from the daemon-local spawn nonce and is carried
   * only through daemon-to-runner transport.
  */
  sessionCreationTag?: import('@happier-dev/protocol').SessionCreationTagV1;
  /** Full immutable create-or-rejoin recipe carried with the admitted tag. */
  sessionCreationCorrespondence?: import('@happier-dev/protocol').SessionCreationCorrespondenceV1;
  /** Informational creation origin; never an execution target or runtime authority. */
  placementOrigin?: MachinePoolSelectionOriginV1;
  /** Mutable presentation state committed inside the fresh Session create transaction. */
  initialTitle?: string;
  /** Ordinary Session birth facts; never reapplied on attach or resume. */
  identity?: import('@happier-dev/protocol/sessions/identity/sessionBotV1').SessionIdentityAdditions;
  memoryEnabled?: boolean;
  approvalProfileId?: string | null;
  approvalProfileTeamOrGroupDerived?: boolean;
  promptStack?: import('@happier-dev/protocol/sessions/context/sessionContextV1').SessionPromptStackV1;
  initialAccess?: SessionInitialAccessDraftV1;
  /** Canonical host-sealed trigger intents committed with fresh Session birth. */
  initialTriggers?: readonly import('@happier-dev/protocol').SessionInitialTriggerAdmissionV1[];
  preparedFinalSessionId?: string;
  manager?: SessionManagerV1;
  /** Host-resolved role selection and complete lead snapshot, seeded in fresh owner metadata only. */
  initialSessionRolesV1?: SessionRolesV1;
  /** Requester-admitted, secret-free definition written to protected owner metadata at birth. */
  /** Target-local pool decision captured before the first committed Session launch. */
  multiProviderPoolLaunchAdmission?: import('@/session/creation/admitMultiProviderPoolLaunchRoute').MultiProviderPoolLaunchAdmission;
  primaryTeamId?: string | null;
  teamCredentialBindings?: import('@happier-dev/protocol/teams').SessionTeamCredentialBindingIntentListV1;
  /**
   * Daemon-only, one-shot admission correlation for an explicit persisted takeover.
   *
   * This is handed to the spawned host process and omitted from durable respawn state.
   */
  persistedTakeoverAdmission?: HostPrivatePersistedTakeoverAdmission;
  sessionId?: string;
  /** Resume an existing provider session by its provider-owned id. */
  resume?: string;
  /**
   * Respawn after a runner crash only: the crashed runner's held primary Agent,
   * which the new runner adopts instead of starting one (single use; never persisted).
   */
  adoptSessionHolder?: Readonly<{ socketPath: string; holderPid: number; agentPid: number; turnId?: string }>;
  /**
   * Placement "target": run this Session's Agents in a managed target this daemon
   * controls (a container/sandbox with no daemon inside). Its custody stays here;
   * only the row's custodian may place a Session on it (managed driver `openSessionTarget`).
   */
  /** `workspaceRoot` is the Session workspace root inside the target; the spawn directory maps onto it. */
  managedTargetPlacement?: Readonly<import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2').SessionManagedTargetPlacementV1>;
  /** Set by this Machine for the handoff it prepared. `existing` also verifies the native state of a no-copy launch. */
  handoffStateTransfer?: 'transfer' | 'existing';
  /** Secret-free source consumed once by the child native Agent session opener. */
  nativeForkSource?: NativeForkSource;
  /**
   * Trusted host-authored, non-transcript startup context. Raw text remains
   * ephemeral and is never included in persisted respawn/session metadata.
   */
  agentSessionStartupInstructionsV1?: AgentSessionStartupInstructionsV1;
  /** Opaque Agent-owned launch/resume facts. Generic host code does not interpret its payload. */
  runtimeDescriptorV1?: RuntimeDescriptorV1;
  /** Existing Happier session id to reconnect to instead of creating a new session. */
  existingSessionId?: string;
  /** Attach cursor used when a wake prompt was committed before the runner resumed. */
  initialTranscriptAfterSeq?: number;
  /** One-shot goal intent delivered to the resumed runtime after it opens. */
  initialGoal?: SessionInitialGoalRequestV1;
  executionAuthorization?: SpawnSessionExecutionAuthorization;
  attachMetadataIdentityPolicy?: SessionAttachMetadataIdentityPolicy;
  permissionMode?: PermissionMode;
  /** Host-only caller authority for this launch; never part of the raw spawn wire or respawn state. */
  creationAuthorization?: import('@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1').SessionCreationAuthorizationV1;
  callerInputConstraints?: CallerInputConstraintsV1;
  permissionModeUpdatedAt?: number;
  agentModeId?: string;
  agentModeUpdatedAt?: number;
  modelSelection?: import('@happier-dev/protocol/providers/selection/v2').SessionModelSelection;
  /** Daemon-owned continuity metadata; transport callers cannot author this value. */
  providerBindingMetadataV1?: SessionProviderBindingMetadataV1;
  accountSettingsVersionHint?: number;
  sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1;
  approvedNewDirectoryCreation?: boolean;
  /** Canonical plugin-qualified Agent execution identity. */
  agentTarget?: AgentExecutionTargetV1;
  /** Launch-only opaque native Agent arguments, retained in their original order. */
  agentArgs?: string[];
  /** Released backend routing ingress and configured-ACP target only. */
  backendTarget?: BackendTargetRefV2;
  terminal?: TerminalSpawnOptions;
  windowsRemoteSessionLaunchMode?: 'hidden' | 'windows_terminal' | 'console';
  /** Legacy compatibility for the prior visible-console boolean selection. */
  windowsRemoteSessionConsole?: 'hidden' | 'visible';
  windowsTerminalWindowName?: string;
  /**
   * Stable Account Launch Profile identity. The daemon resolves its sparse
   * defaults at admission; explicit sparse fields remain authoritative while
   * profile-owned environment names stay canonical.
   */
  profileId?: string;
  /** The approved version of `profileId`; the Profile's launch owner refuses any other. */
  profileRevision?: LaunchProfileRevisionV1;
  /** Value-free Saved Secret binding overrides for this launch only. */
  secretReferenceOverlay?: SecretReferenceOverlayV1;
  environmentVariables?: Record<string, string>;
  /** Secret-free bindings resolved and materialized by the daemon. */
  connectedServices?: unknown;
  connectedServicesUpdatedAt?: number;
  connectedServiceMaterializationIdentityV1?: ConnectedServiceMaterializationIdentityV1;
  capabilitySelection?: SessionCapabilitySelectionV1;
  transcriptStorage?: 'persisted' | 'direct';
}

export type SpawnSessionResult =
  | {
      type: 'success';
      sessionId?: string;
      spawnNonce?: string;
      sessionIdStatus?: 'pending' | 'available';
      /** Host-only result of adopting a runner whose controls already serve this Session. */
      adoptedExistingRunner?: true;
      /** Exact immediate `POST /v1/sessions` transaction fact, when observed. */
      sessionCreationOutcome?: SessionCreationOutcome;
    }
  | { type: 'requestToApproveDirectoryCreation'; directory: string }
  | {
    type: 'error';
    errorCode: SpawnSessionErrorCode;
    errorMessage: string;
    agentId?: string;
    errorDetail?: SpawnSessionErrorDetail;
    /** Session committed by this launch before it failed. */
    sessionId?: string;
    /** Host-private probe fact; public spawn transport continues to project its established error shape. */
    runtimeFailureReason?: import('@happier-dev/protocol/sessions/pending/pendingActivationAuthorizationV1').PendingActivationFailureDetailsV1['runtimeReason'];
  } & Pick<ActionExecuteFailure, 'failureCause' | 'effectAttempted'>;

export function projectWorkspaceSpawnFailure(
  errorCode: SpawnSessionErrorCode,
  code: SessionWorkspaceFailureCodeV1,
): Extract<SpawnSessionResult, { type: 'error' }> {
  const errorDetail = projectSessionWorkspaceLaunchErrorV1(code);
  return { type: 'error', errorCode, errorMessage: errorDetail.message, errorDetail };
}

/** The Agent has no home of its own for somebody else here (`requester_agent_credential_isolation_unavailable`). */
export const REQUESTER_AGENT_HOME_UNAVAILABLE_MESSAGE =
  'This Agent can’t keep your sign-in apart from the owner’s on this computer. Choose another Agent, or use your own computer.';

export function projectSpawnValidationFailure(
  code: SessionSpawnLaunchErrorV1['code'],
  message = code,
): { type: 'error'; errorCode: typeof SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED; errorMessage: string; errorDetail: SessionSpawnLaunchErrorV1 } {
  return {
    type: 'error',
    errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
    errorMessage: message,
    errorDetail: { kind: 'launch_error', code, message },
  };
}

export function projectDaemonSpawnUnavailable(
  code: SessionSpawnLaunchErrorV1['code'],
  message: string,
): Extract<SpawnSessionResult, { type: 'error' }> {
  return {
    type: 'error',
    errorCode: SPAWN_SESSION_ERROR_CODES.DAEMON_RPC_UNAVAILABLE,
    errorMessage: message,
    errorDetail: { kind: 'launch_error', code, message },
  };
}

export function projectRequesterSessionCustodyLaunchError(
  message: string,
  reason?: RequesterSessionCustodyRefusalCode,
): SessionSpawnLaunchErrorV1 {
  return { kind: 'launch_error', code: 'requester_session_custody_unavailable', message,
    ...(reason ? { failureCause: { phase: 'client_start', failureReason: 'unknown', code: reason } } : {}) };
}

/** One projection for private launch checks; the detail is presentation, never authority. */
export function projectSessionRunnerLaunchAdmissionFailure(
  admission: boolean | SessionSpawnLaunchErrorV1,
): Extract<SpawnSessionResult, { type: 'error' }> | null {
  if (admission === true) return null;
  return !admission
    ? projectDaemonSpawnUnavailable('session_handoff_launch_custody_unavailable', 'Session handoff launch custody unavailable')
    : {
        type: 'error',
        errorCode: admission.code === 'intent_changed'
          ? SPAWN_SESSION_ERROR_CODES.DAEMON_RPC_UNAVAILABLE
          : SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
        errorMessage: admission.message,
        errorDetail: admission,
      };
}

export const SessionCreationOutcomeSchema = z.strictObject({
  disposition: z.enum(['created', 'rejoined']),
  organizationPlacement: SessionOrganizationPlacementV1Schema,
});

function normalizeControlErrorDetail(value: unknown, context: z.core.ParsePayload) {
  const detail = normalizeSpawnSessionErrorDetail(value);
  if (detail) return detail;
  context.issues.push({ code: 'custom', message: 'Invalid Session spawn error detail', input: value });
  return z.NEVER;
}

/** Local daemon control transport schemas, consumed by the real HTTP routes. */
const SpawnSessionControlErrorDetailSchema = z.codec(z.unknown(), z.custom<SpawnSessionErrorDetail>(), {
  decode: normalizeControlErrorDetail,
  encode: normalizeControlErrorDetail,
});

export const SpawnSessionControlBadRequestSchema = z.object({
  success: z.boolean(),
  error: z.string(),
  errorCode: z.optional(z.string()),
  agentId: z.optional(z.string()),
  errorDetail: z.optional(SpawnSessionControlErrorDetailSchema),
});

export const SpawnSessionControlErrorResponseSchema = z.object({
  sessionId: z.optional(z.string().check(z.refine((value) => SessionIdSchema.safeParse(value).success))),
  success: z.boolean(),
  error: z.optional(z.string()),
  errorCode: z.optional(z.string()),
  agentId: z.optional(z.string()),
  errorDetail: z.optional(SpawnSessionControlErrorDetailSchema),
});

export const SpawnSessionNonceControlResponseSchema = z.object({
  success: z.literal(true),
  status: z.enum(['success', 'error', 'pending', 'not_found']),
  sessionId: z.optional(z.string()),
  sessionCreationOutcome: z.optional(SessionCreationOutcomeSchema),
  errorCode: z.optional(SpawnSessionErrorCodeSchema),
  errorMessage: z.optional(z.string()),
  agentId: z.optional(z.string()),
  errorDetail: z.optional(z.unknown()),
});

export function projectSpawnSessionControlErrorResponse(
  error: Pick<Extract<SpawnSessionResult, { type: 'error' }>, 'errorCode' | 'errorMessage' | 'agentId' | 'errorDetail' | 'sessionId'>,
) {
  const errorDetail = normalizeSpawnSessionErrorDetail(error.errorDetail);
  return {
    success: false as const,
    error: error.errorMessage,
    errorCode: error.errorCode,
    ...(error.sessionId !== undefined ? { sessionId: error.sessionId } : {}),
    ...(error.agentId !== undefined ? { agentId: error.agentId } : {}),
    ...(errorDetail ? { errorDetail } : {}),
  };
}
