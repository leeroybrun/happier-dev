import { updateSessionMarkerHeldAgents } from './sessionRegistry';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { lazyZodSchema } from '@happier-dev/protocol/lazyZodSchema';
import { parseSessionTrackingKey, type SessionTrackingKey, type TrackedSessionMap } from '@/daemon/sessions/sessionTrackingKey';
/**
 * HTTP control server for daemon management
 * Provides endpoints for listing sessions, stopping sessions, and daemon shutdown
 */

import fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest, type FastifySerializerCompiler, type preHandlerAsyncHookHandler } from 'fastify';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod/mini';
import { SESSION_AGENT_TERMINAL_PATH, SessionAgentTerminalRouteRequestSchema, type SessionAgentTerminalRouteRequest } from './sessionAgentTerminalRoute';
import { SessionFollowOccurrenceNotificationSchema, type SessionFollowOccurrenceNotification } from './sessions/sessionActivityChangedContract';
import { SessionActivityChangedResponseSchema, projectSessionFollowOccurrenceDiagnostic, type SessionActivityChangedResult } from './sessions/sessionActivityChangedContract';
import { SessionInputLiveWorkSchema } from '@/agent/runtime/session/input/sessionProviderInputAdmissionRpc';
import type { PushedSessionLiveWork } from './lifecycle/sessionLiveWorkProducer';
import { InvalidSchemaError, ResponseSerializationError, serializerCompiler, validatorCompiler, ZodTypeProvider } from 'fastify-type-provider-zod';
import { isRpcError, RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { MACHINE_ROLE_CONTROL_ROUTES } from './roles/machineRoleRpcNamespaces';
import { configuration } from '@/configuration';
import { ScmDiffSummaryResultPublisherHintSchema, type ScmDiffSummaryResultPublisherHint } from '@happier-dev/protocol/scm/diffSummaryResult';
import { SessionTeamCredentialBindingRejectedError } from '@/api/session/sessionCreationInitialAccess';
import { SessionTeamCredentialLaunchUnavailableError } from '@/session/services/sessionTeamCredentialLaunchError';
import { DoctorSnapshotResourceVitalsSchema, type DoctorSnapshotResourceVitals } from '@happier-dev/protocol/diagnostics/doctorSnapshot';
import { createDaemonAdmissionDrain, DaemonAdmissionRefusalCodeSchema, EXECUTION_RUN_ADMISSION_PATH, ExecutionRunDaemonAdmissionResponseSchema, waitForDaemonAdmission, waitForSessionSpawnAdmission, type DaemonAdmissionDrain } from './lifecycle/admissionDrain';
import { AUTHORITY_CEILING_HEADER_V1, resolveInvocationAuthority } from '@happier-dev/protocol/actions/invocationAuthority';
import { logger } from '@/ui/logger';
import { MachineCarrierError } from '@/daemon/peer/iroh/machineCarrier';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions';
import { keepsOriginalWorkspaceSyncApprovalOnRequester, resolveOriginalAccountMachineActionProof } from '@/api/externalActionExecutionAuthorization';
import { projectExternalActionRunNowIdempotencyKeyV1 } from '@happier-dev/protocol/actions/externalActionApi';
import type { SessionStopIntent } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { projectActionExecuteFailure, readUnexpectedActionErrorDiagnosticV1,
  type ActionApprovalRequestCreatedResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { isPluginError } from '@happier-dev/protocol/plugins/errors';
import type { RpcHandlerContext } from '@/api/rpc/types';
import { canExecuteSessionRuntimeAction, type readGuestRuntimeActionAdmission as ReadGuestRuntimeActionAdmission } from './sessionRuntimeActionAdmission';
import { classifyActionTransportFailure, classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';
import { createDaemonControlAuthGuard } from './controlAuth';
import { PROCESS_LAUNCH_NOTIFICATION_PATH, ProcessLaunchNotificationRequestSchema,
  ProcessLaunchNotificationResultSchema, invalidateProcessLaunchDiscovery } from '@/processes/launchNotification';
import { resolveTrackedSessionRunnerIdentity } from './sessions/sessionReportCorrelation';
import { registerSkillControlRoutes } from '@/prompts/skills/store/controlRoutes';
import {
  registerExtensionBridgeControlRoutes,
  type ExtensionCdpControlTransport,
} from '@/daemon/browser/extensionBridge/extensionCdpControlTransport';
import { SessionStartedSuccessReportSchema } from './sessions/sessionStartedReportSchema';
import type { SkillStore } from '@/prompts/skills/store/skillStore';
import type { SkillUsageRecorder } from '@/prompts/skills/store/skillUsage';
import { createDaemonControlRequestLifetime } from './controlRequestLifetime';
import { createSignedRootActionApprovalAcknowledgement } from './externalActions/signedRootActionApproval';
import { isCanonicalSpawnSessionId as isCanonicalSessionId } from './sessions/isCanonicalSpawnSessionId';
import type { RecoveredSpawnNonceAdmissionResult } from './spawn/recoveredSpawnNonceAdmission';
import {
  BROWSER_RUNTIME_ACTION_CONTROL_PATH,
  BrowserRuntimeActionControlRequestSchema,
  BrowserRuntimeActionControlResponseSchema,
} from './browser/actions/controlTransport';
import { getDaemonAgentInstallJobOwner } from '@/capabilities/installJobs/agentInstallJobOwner';
import { DaemonAgentInstallStartRequestSchema, DaemonAgentInstallStartResponseSchema, DaemonAgentInstallReadRequestSchema, DaemonAgentInstallReadResponseSchema, DaemonAgentInstallCancelRequestSchema, DaemonAgentInstallCancelResponseSchema, DaemonAgentInstallListRequestSchema, DaemonAgentInstallListResponseSchema } from '@happier-dev/protocol/daemon/agent-install-jobs';
import { isUnattestedPublicV1RunnerRolloutMutation } from './plannedRunnerRestart/restartSessionRunnerOnCurrentRuntime';
import { isConnectedServiceAccountRecoveryApplicable } from './connectedServices/runtimeAuth/ConnectedServiceRecoveryPolicy';
import { SESSION_RUNNER_RESTART_ADMISSION_CURRENT_PATH, SessionRunnerRestartAdmissionIdentitySchema,
  SessionRunnerRestartAdmissionCurrentSchema } from './plannedRunnerRestart/sessionRunnerRestartAdmission';
import { Metadata, type SessionCreationOutcome } from '@/api/types';
import { CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_HEADER } from '@happier-dev/protocol/connect/connected-account-request-auth';
import {
  CONNECTED_SERVICE_APPLIED_PARENT_SELECTION_PATH,
  CONNECTED_SERVICE_RUN_BROUGHT_AGENTS_PATH,
  ConnectedServiceRunBroughtAgentsRequestSchema,
  ConnectedServiceRunBroughtAgentsResultSchema,
  type ConnectedServiceRunBroughtAgentsReader,
  ConnectedServiceAppliedParentSelectionRequestSchema,
  ConnectedServiceAppliedParentSelectionResultSchema,
  type ConnectedServiceAppliedParentSelectionReader,
  CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES,
  CONNECTED_SERVICE_RUN_MATERIALIZE_PATH,
  CONNECTED_SERVICE_RUN_GENERATION_CURRENT_PATH,
  CONNECTED_SERVICE_RUN_RELEASE_PATH,
  CONNECTED_SERVICE_RUN_REJECTED_START_PATH,
  CONNECTED_SERVICE_RUN_REFRESH_RUNTIME_AUTH_PATH,
  CONNECTED_SERVICE_RUN_RECOVER_RUNTIME_FAILURE_PATH,
  CONNECTED_SERVICE_RUN_RUNTIME_TURN_COMPLETED_PATH,
  ConnectedServiceRunRuntimeTurnCompletedRequestSchema,
  ConnectedServiceRunRuntimeTurnCompletedResultSchema,
  type ConnectedServiceRunRuntimeTurnCompletedHandler,
  ConnectedServiceRunRuntimeFailureRecoveryRequestSchema,
  ConnectedServiceRunRuntimeFailureRecoveryResultSchema,
  type ConnectedServiceRunRuntimeFailureRecoveryFrame,
  type ConnectedServiceRunRuntimeFailureRecoveryHandler,
  ConnectedServiceRunRuntimeAuthRefreshRequestSchema,
  type ConnectedServiceRunRuntimeAuthRefreshHandler,
  ConnectedServiceRunRejectedStartRequestSchema,
  ConnectedServiceRunRejectedStartResultSchema,
  ConnectedServiceRunMaterializationFailureResponseSchema,
  type ConnectedServiceRunRejectedStartHandler,
  ConnectedServiceRunMaterializeRequestSchema,
  ConnectedServiceRunMaterializeSuccessResponseSchema,
  ConnectedServiceRunReleaseRequestSchema,
  ConnectedServiceRunReleaseResultSchema,
  ConnectedServiceRunGenerationCurrentRequestSchema,
  ConnectedServiceRunGenerationCurrentResultSchema,
  ExecutionRunConnectedServicesRegistrationV1Schema,
  type ConnectedServiceRunMaterializationHandler,
  type ConnectedServiceRunReleaseHandler,
  type ConnectedServiceRunGenerationCurrentHandler,
} from './connectedServices/runs/materializeContract';
import type {
  RunnerAgentInvocationContext,
  TrackedSession,
} from './types';
import {
  StopSessionResultSchema,
  type StopSessionResult,
} from './sessions/stopSessionContract';
import {
  SPAWN_SESSION_ERROR_CODES, SpawnSessionOptions, SpawnSessionResult,
  SessionCreationOutcomeSchema, SpawnSessionControlBadRequestSchema,
  SpawnSessionControlErrorResponseSchema, SpawnSessionNonceControlResponseSchema,
  projectSpawnSessionControlErrorResponse,
} from '@/session/shared/spawnSessionContract';
import { mergeSpawnSessionOptions, SpawnDaemonSessionRequestSchema } from '@/rpc/handlers/spawnSessionOptionsContract';
import { createRandomSpawnNonce } from '@/session/shared/spawnNonce';
import { parseSessionContinueWithReplayRpcParamsCompatIngress } from '@/session/replay/continueWithReplayCompatIngress';
import { getSessionHostBridge } from '@/agent/runtime/bridges/session/SessionHostBridge';
import {
  SessionConnectedServiceAuthSwitchReceiptSchema,
  SessionConnectedServiceAuthSwitchRpcParamsSchema,
  type SessionConnectedServiceAuthSwitchReceipt,
  type SessionConnectedServiceAuthSwitchRpcParams,
} from '@happier-dev/protocol/connect/sessionConnectedServiceAuthSwitch';
import { createProviderErrorV1, ProviderErrorV1Schema } from '@happier-dev/protocol/providers/errors';
import { ConnectedServiceCredentialRevisionV1Schema, ConnectedServiceUsageSourceV1Schema } from '@happier-dev/protocol/connect/connected-service-schemas';
import { ConnectedServiceAuthGroupIdSchema, ConnectedServiceIdSchema, ConnectedServiceProfileIdSchema } from '@happier-dev/protocol/connect/connected-service-bindings';
import { CONNECTED_ACCOUNT_REQUEST_AUTH_FAILURE_PATH, CONNECTED_ACCOUNT_REQUEST_AUTH_ERROR_HTTP_STATUS_V1, CONNECTED_ACCOUNT_REQUEST_AUTH_LOOKUP_PATH, CONNECTED_ACCOUNT_REQUEST_AUTH_QUOTA_FAILURE_PATH, ConnectedAccountAuthFailureRequestV1Schema, ConnectedAccountQuotaFailureRequestV1Schema, ConnectedAccountRequestAuthErrorResponseV1Schema, ConnectedAccountRequestAuthFailureSuccessResponseV1Schema, ConnectedAccountRequestAuthLookupRequestV1Schema, ConnectedAccountRequestAuthLookupSuccessResponseV1Schema, getConnectedAccountRequestAuthErrorHttpStatusV1 } from '@happier-dev/protocol/connect/connected-account-request-auth';
import { DaemonLocalServicePublicPreviewStatusRequestV1Schema, LocalServicePublicPreviewSnapshotV1Schema } from '@happier-dev/protocol/local/services/public/v1';
import { DaemonSimulatorPreviewActionRequestV1Schema, SimulatorPreviewActionResultV1Schema, SimulatorPreviewSnapshotV1Schema } from '@happier-dev/protocol/devices/simulator/runtimeV1';
import { LocalServiceLauncherSnapshotV1Schema } from '@happier-dev/protocol/local/services/launcher/v1';
import { LocalServiceActionRequestV1Schema, LocalServiceActionResultV1Schema } from '@happier-dev/protocol/local/services/actions/v1';
import { LocalServicePreviewSnapshotV1Schema } from '@happier-dev/protocol/local/services/preview/v1';
import { ProviderAccountUsageSnapshotV1Schema } from '@happier-dev/protocol/connect/account-usage-primitives';
import { RestartAllSessionRunnersRequestV1Schema, RestartAllSessionRunnersResultV1Schema, RestartSessionRunnerRequestV1Schema, RestartSessionRunnerResultV1Schema } from '@happier-dev/protocol/sessions/control/sessionRunnerRestartV1';
import { RestartSessionRunnerRequestV2Schema, RestartSessionRunnerConfirmedBackgroundRequestSchema } from '@happier-dev/protocol/sessions/control/sessionRunnerRestartV2';
import { SessionRunnerStatusGetRequestV1Schema, SessionRunnerRuntimeStateV1Schema } from '@happier-dev/protocol/sessions/control/sessionRunnerRuntimeV1';
import { SessionRunnerRuntimeStatusV2Schema } from '@happier-dev/protocol/sessions/control/sessionRunnerRuntimeV2';
import { SessionCreationTerminalSpawnErrorDetailSchema, SpawnSessionErrorCodeSchema } from '@happier-dev/protocol/spawnSession';
import { SessionUsageLimitRecoveryResumePromptModeV1Schema } from '@happier-dev/protocol/sessions/state/valueSchemas/usageLimitRecovery';
import { SshTunnelEnsureRequestSchema, SshTunnelProbeRequestSchema, SshTunnelReleaseRequestSchema, SshTunnelStopRequestSchema } from '@happier-dev/protocol/ssh/tunnels';
import { projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { createUnavailableRuntimeActionExecutor } from '@happier-dev/protocol/actions/executor/dispatch';
import type { RuntimeActionExecute, ConnectedServiceId, ConnectedServiceQuotaRecoveryCreditConsumeRequestV1, ConnectedServiceUsageSourceV1, ProviderAccountUsageSnapshotV1, RestartAllSessionRunnersRequestV1, RestartAllSessionRunnersResultV1, RestartSessionRunnerRequestV1, RestartSessionRunnerRequestV2, RestartSessionRunnerResultV1, SessionRunnerStatusGetRequestV1, SessionRunnerRuntimeStateV1, SessionRunnerRuntimeStatusV2, SessionCreationTerminalSpawnErrorDetail, SpawnSessionErrorCode, SpawnSessionErrorDetail, SessionMetadataPublisherPreconditionV1, SessionUsageLimitRecoveryResumePromptModeV1 } from '@happier-dev/protocol';
import { ConnectedServiceQuotaRecoveryCreditConsumeRequestV1Schema } from '@happier-dev/protocol/sessions/work/state/sessionWorkStateRpc';
import { pluginSourceCustodyV1Equal } from '@happier-dev/protocol/plugins/runtime/sourceCustody';
import {
  CONNECTED_ACCOUNT_EXHAUSTED_HEADER,
  ConnectedAccountRequestAuthError,
  type ConnectedAccountRequestAuthService,
  type ConnectedAccountRequestAuthSubject,
} from './connectedServices/requestAuth/ConnectedAccountRequestAuthService';
import {
  ProviderAccountUsageAdoptionV1Schema,
  type ProviderAccountUsageAdoptionV1,
} from './connectedServices/accountUsage/adoption';
import {
  ConnectedServiceTurnLifecycleRequestBodySchema,
  ConnectedServiceTurnLifecycleResultSchema,
  type ConnectedServiceTurnLifecycleRequestBody,
  type ConnectedServiceTurnLifecycleResult,
} from './connectedServices/connectedServiceTurnLifecycleContract';
import { readAuthenticationStatus } from '@/api/client/httpStatusError';
import { toSshTunnelErrorResponse, type SshTunnelSupervisor } from '@/daemon/ssh/tunnels';
import type { LocalServiceInventoryRoutes } from './local/services/inventory/routes';
import type { LocalServiceLauncherRoutes } from './local/services/launch/routes';
import type { LocalServiceActionRoutes } from './local/services/actions/routes';
import type { LocalServicePreviewRoutes } from './local/services/preview/routes';
import type { LocalServicePublicPreviewRoutes } from './local/services/public/routes';
import {
  readAgentRuntimeDaemonServiceAuthorityForVerifiedMarker,
  verifyAgentRuntimeSessionBridgeToken,
  type AgentRuntimeDaemonServiceAuthorityDocumentV2,
  type AgentRuntimeDaemonServiceAuthorityRunnerIdentity,
} from './agentRuntime/sessionBridgeAuthorization';
import {
  areRunnerManagedProviderRetainedAuthoritiesEqual,
  type RunnerManagedProviderRetainedAuthorityV1,
} from '@/plugins/runtime/runner/runnerManagedDependencyRetention';
import { constantTimeEqualUtf8 } from './privateBearerFile';
import type {
  PersistedTakeoverAdmissionPhase,
  TakeoverAdmissionMode,
} from './spawn/persistedTakeoverAdmission';
import {
  AGENT_RUNTIME_DAEMON_SERVICES_PATH,
  PROVIDER_BROKER_CARRIER_OPEN_PHASE,
  AgentRuntimeDaemonServiceRequestV1Schema,
  AgentRuntimeDaemonServiceResponseV1Schema,
  isTurnPreparationOperation,
  type AgentRuntimeDaemonServiceRequestV1,
  type AgentRuntimeDaemonServiceResponseV1,
} from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import type { ForegroundAgentRuntimeAdmissionOwner, ForegroundDaemonServiceSubject } from './agentRuntime/foregroundAdmission';
import {
  FOREGROUND_AGENT_RUNTIME_ADMISSION_PATH,
  FOREGROUND_AGENT_RUNTIME_CLAIM_PATH,
  FOREGROUND_AGENT_RUNTIME_RELEASE_PATH,
  FOREGROUND_AGENT_RUNTIME_SESSION_OPTIONS_PATH,
  ForegroundAgentRuntimeAdmissionRequestV1Schema,
  ForegroundAgentRuntimeAdmissionResponseV1Schema,
  ForegroundAgentRuntimeClaimRequestV1Schema,
  ForegroundAgentRuntimeClaimResponseV1Schema,
  ForegroundAgentRuntimeReleaseRequestV1Schema,
  ForegroundAgentRuntimeReleaseResponseV1Schema,
  ForegroundAgentRuntimeSessionOptionsRequestV1Schema,
  ForegroundAgentRuntimeSessionOptionsResponseV1Schema,
} from './agentRuntime/foregroundAdmissionContract';
import type { SimulatorPreviewRoutes } from './devices/simulator/previewRoutes.types';
import { findTrackedSessionByHappySessionId, type RequesterSessionAccountContextCustody } from './sessionEncryption/requesterSessionAccountContextCustody';
import {
  ConnectedServiceRuntimeAuthFailureKindSchema,
  type ConnectedServiceRuntimeFailureClassification,
} from './connectedServices/runtimeAuth/types';
import { sanitizeConnectedServiceRuntimeFailureClassification } from './connectedServices/runtimeAuth/sanitizeConnectedServiceRuntimeFailureClassification';
import { ConnectedServiceRuntimeAuthRefreshSelectionSchema, ConnectedServiceRuntimeAuthRefreshServiceIdSchema } from './connectedServices/runtimeAuthRefreshAuthorization';

const MemoryCommittedRowsSchema = z.strictObject({
  sessionId: z.string().check(z.minLength(1)),
  accountId: z.string().check(z.minLength(1)),
  serverId: z.string().check(z.minLength(1)),
  hostPid: z.number().check(z.int(), z.positive()),
  rows: z.array(z.strictObject({
    seq: z.number().check(z.int(), z.positive()),
    createdAtMs: z.number().check(z.int(), z.nonnegative()),
    role: z.enum(['user', 'agent']),
    content: z.unknown(),
    meta: z.optional(z.unknown()),
  })).check(z.minLength(1)),
});
type MemoryCommittedRowsHandler = (batch: z.infer<typeof MemoryCommittedRowsSchema>) => Promise<boolean>;

export type AgentRuntimeDaemonServiceRoutes = Readonly<{
  /** The live Session Run owner verifies child occurrence and active turn. */
  authorizeExecutionRunAction?(
    operation: Extract<AgentRuntimeDaemonServiceRequestV1['operation'], { kind: 'action.execute' }>,
    context: Readonly<{ sessionId: string; trackedSession: TrackedSession; signal: AbortSignal }>,
  ): Promise<boolean | Readonly<{ actionInvocation: import('@happier-dev/protocol/sessions/creation/externalActionRequesterInvocationBaseV1').ExternalActionRequesterInvocationBaseV1 }>>;
  dispatch(
    request: AgentRuntimeDaemonServiceRequestV1,
    context: Readonly<{
      actionInvocation?: import('@happier-dev/protocol/sessions/creation/externalActionRequesterInvocationBaseV1').ExternalActionRequesterInvocationBaseV1;
      sessionId: string;
      runner: AgentRuntimeDaemonServiceAuthorityRunnerIdentity;
      retainedAgent: AgentSessionRunnerBindingV1;
      invocationContext: RunnerAgentInvocationContext;
      trackedSession?: TrackedSession;
      signal?: AbortSignal;
      isCurrent(): Promise<boolean>;
    }>,
  ): Promise<AgentRuntimeDaemonServiceResponseV1>;
}>;
type AgentRuntimeDaemonServiceAdmission = Readonly<{
  turnId: string;
  inputId: string;
  userMessageSeq: number | null;
  userMessageSeqs: readonly number[];
}>;
import type {
  RuntimeAuthRecoveryScheduleResult,
  RuntimeAuthRecoverySchedulerLike,
} from './connectedServices/runtimeAuth/RuntimeAuthRecoveryScheduler';
import { buildRuntimeAuthRecoveryAttemptId } from './connectedServices/runtimeAuth/RuntimeAuthRecoveryScheduler';
import { buildRuntimeAuthRecoveryKey } from './connectedServices/runtimeAuth/runtimeAuthRecoveryKey';
import {
  ConnectedServiceDaemonAuthBridgeRefreshResultSchema,
  type SessionConnectedServiceRuntimeAuthRefreshHandler,
} from './connectedServices/sessionRuntimeAuthRefresh';
import { sanitizeConnectedServiceDiagnosticString } from './connectedServices/runtimeAuth/sanitizeConnectedServiceDiagnosticString';
import {
  isLocallyCompleteWithoutProof,
} from './connectedServices/runtimeAuth/resolveRuntimeAuthRecoveryOutcome';
import type {
  AgentSessionRunnerBindingV1,
} from '@/plugins/runtime/runner/agentSessionRunnerFactoryBinding';
import {
  authorizeTrackedRunnerAgentDaemonServiceOperation,
} from './agentRuntime/authorizeTrackedRunnerAgentDaemonServiceOperation';
import { nativeRealtimeInputAdmissionV1Equal, nativeRealtimeInputWitnessMatchesV1 } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceTurnWitness';
import { buildConnectedServiceRuntimeAuthSwitchAttemptLogContext } from './connectedServices/runtimeAuth/buildConnectedServiceRuntimeAuthSwitchAttemptLogContext';
import { registerDaemonControlRequestTiming } from './diagnostics/registerDaemonControlRequestTiming';
import { registerBugReportDiagnosticsRoute } from './diagnostics/registerBugReportDiagnosticsRoute';
import {
  applyAuthorizedRuntimeAuthFailureSourceBinding,
  type RuntimeAuthFailureSourceAuthorization,
} from './connectedServices/runtimeAuth/handleConnectedServiceRuntimeAuthFailureForSession';
import { buildRuntimeAuthRecoveryScheduledResult } from './connectedServices/runtimeAuth/projection/connectedServiceRuntimeAuthRecoveryProjection';
import { isRecord } from './connectedServices/quotas/quotaNormalization';
import type { DaemonPluginChangeService } from '@/plugins/daemon/changeService';
import {
  executeAppliedDaemonPluginActionWithController,
  registerDaemonPluginChangeRoutes,
} from '@/plugins/daemon/controlRoutes';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import type {
  TargetActionCurrentIntentRequest,
  TargetActionCurrentIntentResult,
} from '@/plugins/runtime/invocation/actionExecutor';
import type { DaemonPatVerifier } from './auth/daemonPatVerifier';
import type { AccountServerPatReader } from './auth/accountServerPatEncryptionAccess';
import {
  registerDaemonExternalActionRoute,
} from './externalActions/registerDaemonExternalActionRoute';
import {
  executeExternalAction,
  type ExternalActionExecutor,
  type ResolveExternalActionTarget,
  type ResolveExternalActionEncryption,
} from './externalActions/executeExternalAction';
import {
  PRIVATE_ACTION_INPUT_CONTINUE_PATH,
  SIGNED_ROOT_ACTION_EXECUTE_PATH,
  SignedRootActionExecuteRequestSchema,
  type SignedRootActionExecuteRequest,
} from './externalActions/signedRootActionControl';
import { PrivateActionInputContinuationV1Schema } from '@happier-dev/protocol/approvals/privateSecretContinuationV1';
import { SECRET_REQUEST_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';

const E2E_DAEMON_CONTROL_PORT_ENV_KEY = 'HAPPIER_E2E_DAEMON_CONTROL_PORT';
const DAEMON_DIST_CLOSURE_FINGERPRINT_PATTERN = /^[a-f0-9]{16}$/;
const DaemonDistClosureFingerprintSchema = lazyZodSchema(() => z.string().check(z.regex(DAEMON_DIST_CLOSURE_FINGERPRINT_PATTERN)));
type DaemonSelfRestartRequest = Readonly<{
  successorDistClosureFingerprint?: string;
  successorServerUrls?: Readonly<{
    serverUrl: string;
    webappUrl: string;
  }>;
}>;
type DaemonExternalActionApi = Readonly<{
  currentServerId: string;
  currentAccountId?: string;
  admitPlainOwnAccount?: Parameters<typeof executeExternalAction>[0]['admitPlainOwnAccount'];
  currentServerHttpBaseUrl?: string;
  verifyPat: DaemonPatVerifier;
  readEncryptionAccess?: AccountServerPatReader;
  readAccountCurrentness?: AccountServerPatReader;
  executor: ExternalActionExecutor;
  approvalAcknowledgement?: Parameters<typeof executeExternalAction>[0]['approvalAcknowledgement'];
  executeOriginalAccountAction?: (request: SignedRootActionExecuteRequest & Readonly<{
    authority: 'present_user' | 'account_automation'; signal: AbortSignal;
  }>) => Promise<ActionExecuteResult>;
  resolveManagedControlControllerTarget?: (actionId: string, input: unknown, signal: AbortSignal) => Promise<Readonly<{ kind: 'machine'; machineId: string }> | null>;
  acquirePluginRuntimeRegistryLease?: Parameters<typeof executeExternalAction>[0]['acquirePluginRuntimeRegistryLease'];
  resolvePluginExecutionOriginContext?: Parameters<typeof executeExternalAction>[0]['resolvePluginExecutionOriginContext'];
  resolveAccountPluginExecutionSelection?: Parameters<typeof executeExternalAction>[0]['resolveAccountPluginExecutionSelection'];
  resolvePatExecutor?: Parameters<typeof registerDaemonExternalActionRoute>[1]['resolvePatExecutor'];
  mintExecutionAuthorization?: Parameters<typeof registerDaemonExternalActionRoute>[1]['mintExecutionAuthorization'];
  externalActionMachineRequestPrivateKey?: Parameters<typeof registerDaemonExternalActionRoute>[1]['externalActionMachineRequestPrivateKey'];
  resolveInstallationId?: Parameters<typeof registerDaemonExternalActionRoute>[1]['resolveInstallationId'];
  verifyExecutionAuthorization?: Parameters<typeof registerDaemonExternalActionRoute>[1]['verifyExecutionAuthorization'];
  resolveTarget: ResolveExternalActionTarget;
  resolveEncryption?: ResolveExternalActionEncryption;
}>;
const DEFAULT_SPAWN_NONCE_PENDING_TTL_MS = 5 * 60_000;

function resolveDaemonControlListenPort(env: NodeJS.ProcessEnv): number {
  const raw = env[E2E_DAEMON_CONTROL_PORT_ENV_KEY]?.trim();
  if (!raw) return 0;
  if (!/^\d+$/.test(raw)) {
    throw new Error(`${E2E_DAEMON_CONTROL_PORT_ENV_KEY} must be an integer port`);
  }
  const port = Number(raw);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`${E2E_DAEMON_CONTROL_PORT_ENV_KEY} must be between 1 and 65535`);
  }
  return port;
}

// Session SDK callbacks carry non-authoritative launch hints. Its incumbent ingress drops
// extras; Run identity envelopes use the same canonical schema with strict unknown handling.
const SessionConnectedServiceRuntimeAuthRefreshSelectionSchema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: undefined }) as z.ZodMiniObject<T['shape'], z.core.$strip>)(ConnectedServiceRuntimeAuthRefreshSelectionSchema._zod.def.options[0]),
  (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: undefined }) as z.ZodMiniObject<T['shape'], z.core.$strip>)(ConnectedServiceRuntimeAuthRefreshSelectionSchema._zod.def.options[1]),
]));


function resolveThrownSpawnSessionErrorCode(error: unknown): string {
  const record = error as any;
  const candidates = [record?.code, record?.errorCode]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value) => value.length > 0);
  return candidates.find((value) => SpawnSessionErrorCodeSchema.safeParse(value).success)
    ?? SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED;
}
function resolveSpawnControlFailureStatus(
  result: Pick<Extract<SpawnSessionResult, { type: 'error' }>, 'errorDetail'>,
): 400 | 500 {
  const detail = result.errorDetail;
  return detail?.kind === 'launch_error' && detail.code === 'ACP_CATALOG_UNAVAILABLE' ? 400 : 500;
}

const DEFAULT_SPAWN_NONCE_SUCCESS_TTL_MS = 60 * 60_000;
const SPAWN_NONCE_PENDING_TTL_ENV_KEY = 'HAPPIER_DAEMON_SPAWN_NONCE_PENDING_TTL_MS';
const SPAWN_NONCE_SUCCESS_TTL_ENV_KEY = 'HAPPIER_DAEMON_SPAWN_NONCE_SUCCESS_TTL_MS';
const DAEMON_CONTROL_ERROR_MESSAGE_MAX_LENGTH = 500;

function readSafeDaemonControlErrorDiagnostic(error: unknown): Readonly<{
  name: string;
  message: string;
}> {
  if (error instanceof Error) {
    return {
      name: error.name || 'Error',
      message: sanitizeConnectedServiceDiagnosticString(error.message).slice(0, DAEMON_CONTROL_ERROR_MESSAGE_MAX_LENGTH),
    };
  }
  return {
    name: typeof error,
    message: sanitizeConnectedServiceDiagnosticString(String(error)).slice(0, DAEMON_CONTROL_ERROR_MESSAGE_MAX_LENGTH),
  };
}

function isProviderAccountUsageSnapshotIntakeAccepted(result: unknown): boolean {
  if (
    !isRecord(result)
    || typeof result.recordId !== 'string'
    || result.recordId.length === 0
  ) {
    return false;
  }
  if (result.status === 'credential_fingerprint_mismatch') {
    // Exact stale evidence is terminally rejected before store/persistence mutation.
    // Retrying cannot make that claimed source current and would only burn the bounded
    // producer retry budget.
    return result.persisted === false;
  }
  return result.status !== 'session_not_found' && result.persisted === true;
}

function isProviderAccountUsageAdoptionIntakeAccepted(result: unknown): boolean {
  return (
    isRecord(result)
    && (result.status === 'adopted' || result.status === 'already_adopted')
    && typeof result.fromRecordId === 'string'
    && result.fromRecordId.length > 0
    && typeof result.toRecordId === 'string'
    && result.toRecordId.length > 0
    && result.persisted === true
  );
}

type TrackedAgentRuntimeDaemonServiceAuthority = Readonly<{
  tracked: TrackedSession;
  authorityPath: string;
  capabilityHash: string;
  authority: AgentRuntimeDaemonServiceAuthorityDocumentV2;
  runner: AgentRuntimeDaemonServiceAuthorityRunnerIdentity;
  retainedAgent: AgentSessionRunnerBindingV1;
  adoptedManagedProviderAuthority:
    RunnerManagedProviderRetainedAuthorityV1 | null;
  invocationContext: RunnerAgentInvocationContext;
}>;

/**
 * Admits one runner service request: the tracked runner's published authority file, bound to this
 * runner generation and capability. Plugins are trusted code (ruling 2026-10-29): a hard-revoked
 * plugin's runner is fenced and stopped by the revocation owner, not re-checked per request.
 */
export async function resolveTrackedAgentRuntimeDaemonServiceAuthority(
  tracked: TrackedSession,
  sessionId: string,
): Promise<TrackedAgentRuntimeDaemonServiceAuthority | null> {
  const authorityPath =
    typeof tracked.agentRuntimeDaemonServiceAuthorityFilePath === 'string'
      ? tracked.agentRuntimeDaemonServiceAuthorityFilePath.trim()
      : '';
  const capabilityHash =
    typeof tracked.agentRuntimeDaemonServiceCapabilityHash === 'string'
      ? tracked.agentRuntimeDaemonServiceCapabilityHash
      : '';
  const runnerIdentity = resolveTrackedSessionRunnerIdentity(tracked);
  if (!runnerIdentity) return null;
  const { pid: runnerPid, processStartTimeMs, processCommandHash } = runnerIdentity;
  const invocationContext = tracked.runnerAgentInvocationContext;
  if (
    tracked.agentRuntimeRunnerRestartDisposition
      === 'runner_authority_unavailable'
    || tracked.happySessionId !== sessionId
    || !authorityPath
    || !capabilityHash
    || !Number.isSafeInteger(runnerPid)
    || runnerPid < 1
    || typeof processStartTimeMs !== 'number'
    || !Number.isSafeInteger(processStartTimeMs)
    || processStartTimeMs < 0
    || typeof processCommandHash !== 'string'
    || !invocationContext
  ) {
    return null;
  }
  const authority =
    await readAgentRuntimeDaemonServiceAuthorityForVerifiedMarker({
      happyHomeDir: configuration.happyHomeDir,
      publicReleaseRing: configuration.publicReleaseRing,
      path: authorityPath,
      sessionId,
      runner: {
        pid: runnerPid,
        processStartTimeMs,
        processCommandHash,
      },
    });
  if (
    !authority
    || !tracked.runnerAgentSourceCustodyV1
    || !pluginSourceCustodyV1Equal(
      tracked.runnerAgentSourceCustodyV1,
      authority.retainedAgent.sourceCustody,
    )
    || !verifyAgentRuntimeSessionBridgeToken({
      providedToken: authority.capability,
      expectedTokenHash: capabilityHash,
    })
  ) {
    return null;
  }
  const trackedAdoptedManagedProviderAuthority = tracked
    .runnerManagedDependencyRetentionV1
    ?.adoptedManagedProviderAuthority;
  const adoptedManagedProviderAuthority = trackedAdoptedManagedProviderAuthority
    ? Object.freeze({ ...trackedAdoptedManagedProviderAuthority })
    : null;
  return Object.freeze({
    tracked,
    authorityPath,
    capabilityHash,
    authority,
    runner: authority.runner,
    retainedAgent: authority.retainedAgent,
    adoptedManagedProviderAuthority,
    invocationContext,
  });
}

/**
 * The request's admitted runner authority still holds, from the daemon's own tracked state: the
 * same tracked runner generation, authority file and capability (a refresh or revocation rotates
 * or clears it), source and invocation context. The authority file was read once at admission.
 */
function trackedAgentRuntimeDaemonServiceAuthorityRemainsCurrent(
  admitted: TrackedAgentRuntimeDaemonServiceAuthority,
  sessionId: string,
): boolean {
  const tracked = admitted.tracked;
  const runner = resolveTrackedSessionRunnerIdentity(tracked);
  return Boolean(
    tracked.agentRuntimeRunnerRestartDisposition !== 'runner_authority_unavailable'
    && tracked.happySessionId === sessionId
    && tracked.agentRuntimeDaemonServiceAuthorityFilePath?.trim() === admitted.authorityPath
    && tracked.agentRuntimeDaemonServiceCapabilityHash === admitted.capabilityHash
    && tracked.runnerAgentInvocationContext === admitted.invocationContext
    && runner
    && runner.pid === admitted.runner.pid
    && runner.processStartTimeMs === admitted.runner.processStartTimeMs
    && runner.processCommandHash === admitted.runner.processCommandHash
    && tracked.runnerAgentSourceCustodyV1
    && pluginSourceCustodyV1Equal(tracked.runnerAgentSourceCustodyV1, admitted.retainedAgent.sourceCustody)
    && areRunnerManagedProviderRetainedAuthoritiesEqual(
      tracked.runnerManagedDependencyRetentionV1?.adoptedManagedProviderAuthority ?? null,
      admitted.adoptedManagedProviderAuthority,
    ),
  );
}

function findAgentRuntimeDaemonServiceAuthorizedSession(
  request: AgentRuntimeDaemonServiceRequestV1,
  sessions: Iterable<TrackedSession>,
  providedCapability: string,
): TrackedSession | null {
  for (const tracked of sessions) {
    if (
      tracked.agentRuntimeRunnerRestartDisposition
        === 'runner_authority_unavailable'
      || tracked.happySessionId
        !== request.context.sessionId
      || !tracked
        .agentRuntimeDaemonServiceCapabilityHash
    ) {
      continue;
    }
    const authorized = (
      verifyAgentRuntimeSessionBridgeToken({
        providedToken: providedCapability,
        expectedTokenHash:
          tracked.agentRuntimeDaemonServiceCapabilityHash,
      })
      && verifyAgentRuntimeSessionBridgeToken({
        providedToken: request.context.token,
        expectedTokenHash:
          tracked.agentRuntimeDaemonServiceCapabilityHash,
      })
    );
    if (authorized) return tracked;
  }
  return null;
}

function sendBadRequest(reply: FastifyReply, body: Readonly<{
  success: false;
  error: string;
  errorCode?: string;
}>): void {
  void reply.code(400).send(body);
}

function resolvePositiveIntFromEnv(key: string, fallback: number): number {
  const raw = String(process.env[key] ?? '').trim();
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

function isRuntimeAuthRecoveryScheduled(value: unknown): boolean {
  return Boolean(value)
    && typeof value === 'object'
    && !Array.isArray(value)
    && (value as { status?: unknown }).status === 'scheduled'
    && (value as { retryable?: unknown }).retryable === true;
}

function isConnectedServiceRuntimeAuthApplyFailure(result: unknown): boolean {
  const outer = result && typeof result === 'object' && !Array.isArray(result)
    ? result as { status?: unknown; result?: unknown }
    : null;
  const inner = outer?.result && typeof outer.result === 'object' && !Array.isArray(outer.result)
    ? outer.result as { status?: unknown; applyResult?: unknown }
    : null;
  return outer?.status === 'switch_attempted'
    && inner?.status === 'apply_failed'
    && Boolean(inner.applyResult);
}

async function beginRuntimeAuthRecoveryIntake(input: Readonly<{
  reportId?: string;
  runtimeAuthRecoveryScheduler?: RuntimeAuthRecoverySchedulerLike | null;
  sessionId: string;
  switchesThisTurn: number;
  classification: ConnectedServiceRuntimeFailureClassification;
  resumePromptMode: SessionUsageLimitRecoveryResumePromptModeV1;
  deferToScheduler?: boolean;
}>): Promise<Readonly<{
  ok: true;
  created: boolean;
  recovery?: RuntimeAuthRecoveryScheduleResult;
}> | Readonly<{ ok: false; error: unknown }>> {
  if (!input.runtimeAuthRecoveryScheduler?.beginClassifiedFailure) return { ok: true, created: false };
  try {
    const recovery = await input.runtimeAuthRecoveryScheduler.beginClassifiedFailure({
      ...(input.reportId ? { reportId: input.reportId } : {}),
      sessionId: input.sessionId,
      switchesThisTurn: input.switchesThisTurn,
      classification: input.classification,
      resumePromptMode: input.resumePromptMode,
      ...(input.deferToScheduler ? { deferToScheduler: true } : {}),
    });
    return { ok: true, created: true, recovery };
  } catch (error) {
    return { ok: false, error };
  }
}

function readRuntimeAuthRecoveryResumePromptMode(
  recovery: unknown,
): SessionUsageLimitRecoveryResumePromptModeV1 {
  const record = recovery && typeof recovery === 'object' && !Array.isArray(recovery)
    ? recovery as Readonly<Record<string, unknown>>
    : null;
  return record?.resumePromptMode === 'off' || record?.resumePromptMode === 'custom'
    ? record.resumePromptMode
    : 'standard';
}

function readRuntimeAuthRecoveryAttemptId(recovery: unknown): string | null {
  const record = recovery && typeof recovery === 'object' && !Array.isArray(recovery)
    ? recovery as Readonly<Record<string, unknown>>
    : null;
  return typeof record?.attemptId === 'string' && record.attemptId.trim() ? record.attemptId.trim() : null;
}

type SpawnNonceCorrelationRecord = Readonly<{
  terminal?: { promise: Promise<void>; resolve: () => void; activeWaits: number };
  status: 'pending' | 'success' | 'error';
  sessionId?: string;
  sessionCreationOutcome?: SessionCreationOutcome;
  errorCode?: SpawnSessionErrorCode;
  errorMessage?: string;
  agentId?: string;
  errorDetail?: SpawnSessionErrorDetail;
  updatedAtMs: number;
  expiresAtMs: number;
}>;

type SpawnNonceAdmissionResult =
  | { type: 'none' }
  | { type: 'claimed' }
  | { type: 'pending' }
  | ({ type: 'error' } & Pick<Extract<SpawnSessionResult, { type: 'error' }>,
      'errorCode' | 'errorMessage' | 'sessionId' | 'agentId' | 'errorDetail'>)
  | { type: 'success'; sessionId: string; sessionCreationOutcome?: SessionCreationOutcome };

// Success remains shape-compatible with released runners; failure is a strict
// terminal counterpart on the same authenticated callback and carries no
// Session/metadata truth because no Session was created or rejoined.
const SessionStartedFailureReportSchema = lazyZodSchema(() => z.strictObject({
  result: z.literal('failure'),
  spawnNonce: z.string().check(z.trim(), z.minLength(1)),
  errorDetail: SessionCreationTerminalSpawnErrorDetailSchema,
}));

const SessionStartedReportSchema = lazyZodSchema(() => z.union([
  SessionStartedSuccessReportSchema,
  SessionStartedFailureReportSchema,
]));

export type ConnectedAccountRequestAuthControlRoutes = Readonly<{
  authenticate: (capability: unknown) => ConnectedAccountRequestAuthSubject | null;
}> & Pick<
  ConnectedAccountRequestAuthService,
  'lookupRequestAuth' | 'refreshAfterAuthFailure' | 'reportQuotaFailure'
>;

type RuntimeAuthFailureReportIntake = (body: Readonly<{
  reportId?: string;
  sessionId: string;
  switchesThisTurn?: number;
  resumePromptMode?: SessionUsageLimitRecoveryResumePromptModeV1;
  classification?: ConnectedServiceRuntimeFailureClassification;
  requestedSwitch?: true;
  /** A failed turn whose model a pool pays for. The runner can't name the refused account; the daemon can. */
  modelSourceFailure?: Readonly<{ runtimeIssueFingerprint: string }>;
}>) => Promise<
  | Readonly<{ ok: true; result: unknown; resumePromptMode?: SessionUsageLimitRecoveryResumePromptModeV1;
      recoveryReceipt?: Readonly<{ reportId: string; attemptId: string }> }>
  | Readonly<{ ok: false; errorCode: 'connected_service_runtime_auth_invalid_classification'
      | 'connected_service_runtime_auth_handler_unavailable' | 'connected_service_runtime_auth_recovery_intake_failed' }>
>;

/**
 * The control socket's half of the Machine role registration seam (the Machine RPC half is the
 * role activation runtime). Fastify fixes its route table at listen, so a route owned by a split
 * role (`MACHINE_ROLE_CONTROL_ROUTES`) gets one extra pre-handler, after its own authentication:
 * while that role is inactive it answers the same typed refusal as the role's RPC namespaces.
 */
function registerMachineRoleControlRoutes(app: FastifyInstance, isMachineRoleActive: ((roleId: string) => boolean) | undefined): void {
  if (!isMachineRoleActive) return;
  const roleByPath = new Map<string, string>(Object.entries(MACHINE_ROLE_CONTROL_ROUTES)
    .flatMap(([roleId, paths]) => paths.map(path => [path, roleId] as const)));
  app.addHook('onRoute', route => {
    const roleId = roleByPath.get(route.url);
    if (!roleId) return;
    const refuseWhileInactive: preHandlerAsyncHookHandler = async (_request, reply) => {
      if (isMachineRoleActive(roleId)) return;
      // The route's own response schemas describe its domain results; this refusal is the role's.
      await reply.code(503).serializer(JSON.stringify).send({ success: false,
        error: 'The Machine role that serves this route is not active', errorCode: RPC_ERROR_CODES.MACHINE_ROLE_INACTIVE, roleId });
    };
    route.preHandler = [...(route.preHandler ? [route.preHandler].flat() : []), refuseWhileInactive];
  });
}

export function createDaemonControlApp({
  skillStore,
  skillUsageRecorder,
  trackedSessionsByKey,
  getChildren,
  machineId,
  runtimeId = '',
  readDoctorResourceVitals,
  prepareStopSession,
  stopSession,
  spawnSession,
  requestShutdown,
  beforeShutdown,
  purgeBrowserStorageForLogout,
  isShuttingDown,
  admissionDrain: suppliedAdmissionDrain,
  onHappySessionWebhook,
  onSessionActivityChanged,
  onMemoryCommittedRows,
  onScmDiffSummaryResultUpdated,
  onSessionStartupFailure,
  resolveRecoveredSpawnNonce,
  admitPersistedTakeover,
  controlToken,
  connectedAccountRequestAuth,
  verifyRunMaterializeToken,
  readAppliedSessionConnectedServices,
  materializeConnectedServicesForExecutionRun,
  readBroughtAgentsForExecutionRun,
  recoverConnectedServicesRejectedStartForExecutionRun,
  recoverConnectedServiceRuntimeFailureForExecutionRun,
  completeConnectedServiceRuntimeTurnForExecutionRun,
  refreshConnectedServiceRuntimeAuthForExecutionRun,
  checkConnectedServicesGenerationForExecutionRun,
  releaseConnectedServicesForExecutionRun,
  sshTunnels,
  prepareAutomaticResumeAdmission,
  handleConnectedServiceRuntimeAuthFailure,
  authorizeConnectedServiceRuntimeAuthFailure,
  completeModelSourceRuntimeAuthFailure,
  resolveConnectedServiceRuntimeAuthResumePromptMode,
  runtimeAuthRecoveryScheduler,
  handleSessionConnectedServiceAuthSwitch,
  handleSessionConnectedServiceRuntimeAuthRefresh,
  handleSessionRunnerRestart,
  handleSessionRunnerRestartAll,
  handleSessionRunnerStatusGet,
  handleSessionRunnerStatusV2Get,
  handleSessionAgentTerminal,
  handleConnectedServiceTurnLifecycle,
  handleConnectedServiceUsageLimitWaitResumeCancel,
  handleConnectedServiceQuotaRecoveryCreditConsume,
  handleProviderAccountUsageSnapshot,
  handleProviderAccountUsageAdoption,
  localServicesInventory,
  localServicesLauncher,
  localServicesPreview,
  localServicesActions,
  localServicesPublicPreview,
  agentRuntimeDaemonServices,
  recordAgentRuntimeDaemonServiceAdmission,
  clearAgentRuntimeDaemonServiceAdmission,
  foregroundAgentRuntimeAdmission,
  resolveSimulatorPreview,
  requestSelfRestart,
  pluginChangeService,
  pluginActionCurrentIntent,
  externalActionApi,
  runtimeActionExecute,
  readPluginCatalogProjection,
  hasObservedWork,
  isMachineRoleActive,
  withSessionAccountContext,
  readGuestRuntimeActionAdmission,
  extensionBridge,
}: {
  skillStore?: SkillStore;
  skillUsageRecorder?: SkillUsageRecorder;
  extensionBridge?: ExtensionCdpControlTransport;
  trackedSessionsByKey?: TrackedSessionMap;
  getChildren: () => TrackedSession[];
  machineId: string;
  runtimeId?: string;
  readDoctorResourceVitals?: () => DoctorSnapshotResourceVitals;
  readPluginCatalogProjection?: () => import('@/plugins/daemon/catalogProjection').DaemonPluginCatalogProjection;
  hasObservedWork?: () => boolean | undefined;
  prepareStopSession?: (trackedSession: TrackedSession) => Promise<void> | void;
  stopSession: (sessionId: string, intent: SessionStopIntent, signal?: AbortSignal) => Promise<StopSessionResult>;
  spawnSession: (options: SpawnSessionOptions) => Promise<SpawnSessionResult>;
  requestShutdown: () => void;
  beforeShutdown?: () => Promise<void>;
  purgeBrowserStorageForLogout?: () => Promise<void>;
  // True once daemon shutdown / control-server stop has begun. Recovery handlers early-return when
  // set so switch/restart work is never run into a tearing-down daemon (a deferral, not an attempt).
  isShuttingDown?: () => boolean;
  admissionDrain?: DaemonAdmissionDrain;
  onHappySessionWebhook: (
    sessionId: string,
    metadata: Metadata,
    reconcileCanonicalReadiness?: (tracked: TrackedSession) => Promise<void>,
    sessionCreationOutcome?: SessionCreationOutcome,
    reportedTrackingKey?: SessionTrackingKey | null,
  ) => void | Promise<void>;
  onMemoryCommittedRows?: MemoryCommittedRowsHandler;
  onSessionActivityChanged?: (sessionId: string | null, followOccurrence?: SessionFollowOccurrenceNotification, executionRunId?: string, providerInputAdmissionReady?: boolean, liveWork?: PushedSessionLiveWork, executionAuthorizationToken?: string) => void | SessionActivityChangedResult | Promise<void | SessionActivityChangedResult>;
  onScmDiffSummaryResultUpdated?: (change: ScmDiffSummaryResultPublisherHint) => void;
  /**
   * Settles the existing PID-correlated spawn waiter for a strict terminal
   * creation failure. It is intentionally separate from ordinary Session
   * reporting because failure has no Session truth to reconcile.
   */
  onSessionStartupFailure?: (input: Readonly<{
    spawnNonce: string;
    errorDetail: SessionCreationTerminalSpawnErrorDetail;
  }>) => boolean | Promise<boolean>;
  resolveRecoveredSpawnNonce?: (spawnNonce: string) => Promise<RecoveredSpawnNonceAdmissionResult>;
  admitPersistedTakeover?: (input: Readonly<{
    sessionId: string;
    mode: TakeoverAdmissionMode;
    operationId: string;
    attemptId: string;
    phase: PersistedTakeoverAdmissionPhase;
    publisherPrecondition: SessionMetadataPublisherPreconditionV1;
    signal: AbortSignal;
  }>) => Promise<void>;
  controlToken: string;
  connectedAccountRequestAuth?: ConnectedAccountRequestAuthControlRoutes;
  /**
   * Validates the scoped execution-run materialization capability token. The
   * `/connected-service-run/*` bridge endpoints accept only this scoped token and reject the
   * master control token. When unset the run bridge endpoints fail closed.
   */
  verifyRunMaterializeToken?: (provided: string) => boolean;
  readAppliedSessionConnectedServices?: ConnectedServiceAppliedParentSelectionReader;
  /**
   * Resolves + materializes connected-service auth for an execution run (RUN-scoped
   * materialization key) and registers the run PID as a runtime-registry target. Implemented by
   * the daemon wiring over the canonical spawn-auth owner (`resolveConnectedServiceAuthForSpawn`).
   * When unset the materialize endpoint fails closed with 501.
   */
  materializeConnectedServicesForExecutionRun?: ConnectedServiceRunMaterializationHandler;
  readBroughtAgentsForExecutionRun?: ConnectedServiceRunBroughtAgentsReader;
  recoverConnectedServicesRejectedStartForExecutionRun?: ConnectedServiceRunRejectedStartHandler;
  recoverConnectedServiceRuntimeFailureForExecutionRun?: ConnectedServiceRunRuntimeFailureRecoveryHandler;
  completeConnectedServiceRuntimeTurnForExecutionRun?: ConnectedServiceRunRuntimeTurnCompletedHandler;
  refreshConnectedServiceRuntimeAuthForExecutionRun?: ConnectedServiceRunRuntimeAuthRefreshHandler;
  checkConnectedServicesGenerationForExecutionRun?: ConnectedServiceRunGenerationCurrentHandler;
  /**
   * Unregisters the run from the canonical runtime registry and runs the retained materialization
   * cleanup for a finished execution run. Optional; release is best-effort at run end.
   */
  releaseConnectedServicesForExecutionRun?: ConnectedServiceRunReleaseHandler;
  sshTunnels?: Pick<SshTunnelSupervisor, 'ensureTunnel' | 'listTunnels' | 'probeTunnel' | 'releaseTunnel' | 'stopTunnel'>;
  handleConnectedServiceRuntimeAuthFailure?: (input: Readonly<{
    sessionId: string;
    switchesThisTurn: number;
    interruptedOriginId?: string;
    resumePromptMode?: SessionUsageLimitRecoveryResumePromptModeV1;
    classification: ConnectedServiceRuntimeFailureClassification;
    sourceAuthorization?: RuntimeAuthFailureSourceAuthorization;
    requestedSwitch?: true;
  }>) => Promise<unknown>;
  completeModelSourceRuntimeAuthFailure?: (input: Readonly<{ sessionId: string; runtimeIssueFingerprint: string }>) =>
    ConnectedServiceRuntimeFailureClassification | null;
  authorizeConnectedServiceRuntimeAuthFailure?: (input: Readonly<{
    sessionId: string;
    classification: ConnectedServiceRuntimeFailureClassification;
    requestedSwitch?: true;
  }>) => Promise<RuntimeAuthFailureSourceAuthorization | Readonly<{ status: 'account_left' }>>;
  prepareAutomaticResumeAdmission?: (sessionId: string) => () => boolean;
  resolveConnectedServiceRuntimeAuthResumePromptMode?: (input: Readonly<{
    sessionId: string;
    classification: ConnectedServiceRuntimeFailureClassification;
    explicit?: SessionUsageLimitRecoveryResumePromptModeV1;
  }>) => Promise<SessionUsageLimitRecoveryResumePromptModeV1>;
  runtimeAuthRecoveryScheduler?: RuntimeAuthRecoverySchedulerLike | null;
  handleConnectedServiceTurnLifecycle?: (
    input: ConnectedServiceTurnLifecycleRequestBody,
  ) => Promise<ConnectedServiceTurnLifecycleResult>;
  handleConnectedServiceUsageLimitWaitResumeCancel?: (input: Readonly<{
    sessionId: string;
    attemptId: string;
  }>) => Promise<unknown>;
  handleSessionConnectedServiceAuthSwitch?: (input: SessionConnectedServiceAuthSwitchRpcParams, signal: AbortSignal) => Promise<SessionConnectedServiceAuthSwitchReceipt>;
  handleSessionConnectedServiceRuntimeAuthRefresh?: SessionConnectedServiceRuntimeAuthRefreshHandler;
  handleSessionRunnerRestart?: (request: RestartSessionRunnerRequestV1 | RestartSessionRunnerRequestV2, options?: Readonly<{ allowNativeBackgroundInterruption: true }>) => Promise<RestartSessionRunnerResultV1>;
  handleSessionRunnerRestartAll?: (request: RestartAllSessionRunnersRequestV1) => Promise<RestartAllSessionRunnersResultV1>;
  handleSessionRunnerStatusGet?: (request: SessionRunnerStatusGetRequestV1) => Promise<SessionRunnerRuntimeStateV1>;
  handleSessionRunnerStatusV2Get?: (request: SessionRunnerStatusGetRequestV1) => Promise<SessionRunnerRuntimeStatusV2>;
  /** `happier attach` on a Session's Agent terminal: forwarded to the process holding the Session (its session RPC). */
  handleSessionAgentTerminal?: (request: SessionAgentTerminalRouteRequest, signal: AbortSignal) => Promise<unknown>;
  handleConnectedServiceQuotaRecoveryCreditConsume?: (
    input: ConnectedServiceQuotaRecoveryCreditConsumeRequestV1,
  ) => Promise<unknown>;
  handleProviderAccountUsageSnapshot?: (input: Readonly<{
    sessionId: string;
    snapshot: ProviderAccountUsageSnapshotV1;
    source?: ConnectedServiceUsageSourceV1;
    deriveCredentialFingerprintFromSource?: true;
    credentialFingerprint?: string | null;
    sourceProviderAccountId?: string;
    policyDisposition?: 'evidence_only';
  }>) => Promise<unknown>;
  handleProviderAccountUsageAdoption?: (input: Readonly<{
    sessionId: string;
    adoption: ProviderAccountUsageAdoptionV1;
  }>) => Promise<unknown>;
  localServicesInventory?: LocalServiceInventoryRoutes;
  localServicesLauncher?: LocalServiceLauncherRoutes;
  localServicesPreview?: Pick<LocalServicePreviewRoutes, 'getSnapshot'>;
  localServicesActions?: LocalServiceActionRoutes;
  localServicesPublicPreview?: LocalServicePublicPreviewRoutes;
  agentRuntimeDaemonServices?: AgentRuntimeDaemonServiceRoutes;
  recordAgentRuntimeDaemonServiceAdmission?: (
    tracked: TrackedSession,
    admission: AgentRuntimeDaemonServiceAdmission,
  ) => Promise<boolean>;
  clearAgentRuntimeDaemonServiceAdmission?: (
    tracked: TrackedSession,
    admission: AgentRuntimeDaemonServiceAdmission,
  ) => Promise<boolean>;
  foregroundAgentRuntimeAdmission?: ForegroundAgentRuntimeAdmissionOwner;
  /** The active `devices` role's simulator preview; null while the role is off. */
  resolveSimulatorPreview?: () => SimulatorPreviewRoutes | null;
  requestSelfRestart?: (request?: DaemonSelfRestartRequest) => Promise<unknown>;
  pluginChangeService?: DaemonPluginChangeService;
  pluginActionCurrentIntent?: (
    request: TargetActionCurrentIntentRequest
  ) => Promise<TargetActionCurrentIntentResult>;
  /** Public PAT-only ingress; intentionally outside the daemon control-token guard. */
  externalActionApi?: DaemonExternalActionApi;
  /** Canonical daemon runtime owner; session processes have already admitted their Action. */
  runtimeActionExecute?: RuntimeActionExecute;
  /** Machine core's requester custody: the Session-local ingress resolves an attributed Session through it. */
  withSessionAccountContext?: RequesterSessionAccountContextCustody['withSessionAccountContext'];
  readGuestRuntimeActionAdmission?: (tracked: TrackedSession | undefined, actionId: Parameters<typeof ReadGuestRuntimeActionAdmission>[0]['actionId']) => RpcHandlerContext['machineAdmission'];
  /** The Machine's role set (one owner, P03-ROLES-POLICY); missing = every role, as today. */
  isMachineRoleActive?: (roleId: string) => boolean;
}): FastifyInstance {
  const normalizedRuntimeId = runtimeId.trim();
  const normalizedControlToken = controlToken.trim();
  if (!normalizedControlToken) {
    throw new Error('Daemon control token is required');
  }

  const app = fastify({
    logger: false, // We use our own logger
    // Control payloads follow the native parser/buffer boundary. Individual
    // transports with a declared envelope budget retain their route limits.
    bodyLimit: Number.MAX_SAFE_INTEGER,
  });
  registerDaemonControlRequestTiming(app, {
    debug: (message, data) => logger.debug(message, data),
    warn: (message, data) => logger.warnLocalFile(message, data),
  });
  registerMachineRoleControlRoutes(app, isMachineRoleActive);

  // Set up Zod type provider
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Protocol projections parse wire values in one direction.
  const serializeProjectedResponse: FastifySerializerCompiler<unknown> = (route) => {
    const { schema } = route;
    if (!(schema instanceof z.core.$ZodType)) {
      if (schema && typeof schema === 'object' && 'properties' in schema
        && schema.properties instanceof z.core.$ZodType) {
        return serializerCompiler({ ...route, schema: { properties: schema.properties } });
      }
      throw new InvalidSchemaError(JSON.stringify(schema));
    }
    return (data) => {
      const result = z.core.safeParse(schema, data);
      if (result.error) {
        throw new ResponseSerializationError(route.method, route.url, { cause: result.error });
      }
      return JSON.stringify(result.data);
    };
  };
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const approvalAcknowledgement = externalActionApi?.approvalAcknowledgement ?? createSignedRootActionApprovalAcknowledgement();
  if (externalActionApi) {
    if (!externalActionApi.approvalAcknowledgement) app.addHook('onClose', approvalAcknowledgement.close);
    registerDaemonExternalActionRoute(app, {
      currentMachineId: machineId,
      ...externalActionApi,
      approvalAcknowledgement,
      get currentServerHttpBaseUrl() { return externalActionApi.currentServerHttpBaseUrl; },
    });
  }
  const runtimeAuthReportClaims = new Map<string, Readonly<{
    claimedAtMs: number;
    result: Promise<unknown>;
    settled: boolean;
  }>>();
  const runtimeAuthReportClaimTtlMs = 24 * 60 * 60_000;
  const runtimeAuthReportClaimMaxSettledEntries = 256;
  const claimRuntimeAuthReport = async <T>(input: Readonly<{
    reportId?: string;
    execute: () => Promise<T>;
    retainSettled?: (result: T) => boolean;
    onResult?: (result: T) => void;
  }>): Promise<T> => {
    const reportId = typeof input.reportId === 'string' ? input.reportId.trim() : '';
    if (!reportId) return await input.execute();
    const nowMs = Date.now();
    for (const [key, claim] of runtimeAuthReportClaims) {
      if (claim.settled && nowMs - claim.claimedAtMs > runtimeAuthReportClaimTtlMs) {
        runtimeAuthReportClaims.delete(key);
      }
    }
    const existing = runtimeAuthReportClaims.get(reportId);
    if (existing) {
      const joined = await existing.result as T;
      input.onResult?.(joined);
      return joined;
    }
    let settledEntries = 0;
    for (const claim of runtimeAuthReportClaims.values()) {
      if (claim.settled) settledEntries += 1;
    }
    if (settledEntries >= runtimeAuthReportClaimMaxSettledEntries) {
      for (const [key, claim] of runtimeAuthReportClaims) {
        if (!claim.settled) continue;
        runtimeAuthReportClaims.delete(key);
        break;
      }
    }
    const result = input.execute();
    runtimeAuthReportClaims.set(reportId, { claimedAtMs: nowMs, result, settled: false });
    void result.then((settled) => {
      if (input.retainSettled?.(settled) === false && runtimeAuthReportClaims.get(reportId)?.result === result) {
        runtimeAuthReportClaims.delete(reportId);
      } else if (runtimeAuthReportClaims.get(reportId)?.result === result) {
        runtimeAuthReportClaims.set(reportId, { claimedAtMs: nowMs, result, settled: true });
      }
    }).catch(() => {
      if (runtimeAuthReportClaims.get(reportId)?.result === result) {
        runtimeAuthReportClaims.delete(reportId);
      }
    });
    const settled = await result;
    input.onResult?.(settled);
    return settled;
  };
  const requestAuthPrincipalByRequest = new WeakMap<object, ConnectedAccountRequestAuthSubject>();
  const spawnNoncePendingTtlMs = resolvePositiveIntFromEnv(
    SPAWN_NONCE_PENDING_TTL_ENV_KEY,
    DEFAULT_SPAWN_NONCE_PENDING_TTL_MS,
  );
  const spawnNonceSuccessTtlMs = resolvePositiveIntFromEnv(
    SPAWN_NONCE_SUCCESS_TTL_ENV_KEY,
    DEFAULT_SPAWN_NONCE_SUCCESS_TTL_MS,
  );
  const spawnNonceCorrelationByNonce = new Map<string, SpawnNonceCorrelationRecord>();
  let restartState: 'idle' | 'restarting' = 'idle';
  const admissionDrain = suppliedAdmissionDrain ?? createDaemonAdmissionDrain({ isShutdownRequested: isShuttingDown });
  const isDaemonQuiescing = admissionDrain.isQuiescing;
  const daemonAdmissionRefusal = () => admissionDrain.isFinalShutdown()
    ? { errorCode: 'daemon_shutting_down' as const, error: 'Daemon is shutting down' }
    : { errorCode: 'daemon_draining' as const, error: 'Daemon is draining' };
  const daemonAdmissionRefusedResponse = () => ({
    ok: false as const,
    errorCode: daemonAdmissionRefusal().errorCode,
  });
  const daemonAdmissionRefusedRouteResponseSchema = z.strictObject({
    ok: z.literal(false),
    errorCode: DaemonAdmissionRefusalCodeSchema,
  });
  const daemonAdmissionRefusedErrorResponse = () => ({
    ok: false as const,
    ...daemonAdmissionRefusal(),
  });
  const awaitSpawnAdmission = async (request: FastifyRequest, reply: FastifyReply) => {
    const lifetime = createDaemonControlRequestLifetime(request, reply);
    try {
      const errorCode = await waitForSessionSpawnAdmission(admissionDrain, lifetime.signal);
      lifetime.signal.throwIfAborted();
      if (!errorCode) return;
      reply.code(503);
      return { success: false as const, errorCode,
        error: errorCode === 'daemon_shutting_down' ? 'Daemon is shutting down' : 'Daemon is draining' };
    } finally {
      lifetime.dispose();
    }
  };

  const pruneSpawnNonceCorrelation = (nowMs: number = Date.now()): void => {
    for (const [spawnNonce, record] of spawnNonceCorrelationByNonce.entries()) {
      if (record.expiresAtMs <= nowMs && !record.terminal?.activeWaits) {
        spawnNonceCorrelationByNonce.delete(spawnNonce);
        record.terminal?.resolve();
      }
    }
  };

  const markSpawnNoncePending = (spawnNonce: string): void => {
    const normalizedNonce = spawnNonce.trim();
    if (!normalizedNonce) return;
    const nowMs = Date.now();
    pruneSpawnNonceCorrelation(nowMs);
    const current = spawnNonceCorrelationByNonce.get(normalizedNonce);
    if ((current?.status === 'success' || current?.status === 'error') && current.expiresAtMs > nowMs) return;
    if (current?.status === 'pending') return;
    let resolve!: () => void;
    const promise = new Promise<void>((settle) => { resolve = settle; });
    spawnNonceCorrelationByNonce.set(normalizedNonce, {
      status: 'pending',
      terminal: { promise, resolve, activeWaits: 0 },
      updatedAtMs: nowMs,
      expiresAtMs: nowMs + spawnNoncePendingTtlMs,
    });
  };

  const markSpawnNonceSuccess = (
    spawnNonce: string,
    sessionId: string,
    sessionCreationOutcome?: SessionCreationOutcome,
  ): void => {
    const normalizedNonce = spawnNonce.trim();
    const normalizedSessionId = sessionId.trim();
    if (!normalizedNonce || !isCanonicalSessionId(normalizedSessionId)) return;
    const nowMs = Date.now();
    pruneSpawnNonceCorrelation(nowMs);
    const current = spawnNonceCorrelationByNonce.get(normalizedNonce);
    if (current?.status === 'error' && current.expiresAtMs > nowMs) return;
    spawnNonceCorrelationByNonce.set(normalizedNonce, {
      status: 'success',
      sessionId: normalizedSessionId,
      ...(sessionCreationOutcome ? { sessionCreationOutcome } : {}),
      updatedAtMs: nowMs,
      expiresAtMs: nowMs + spawnNonceSuccessTtlMs,
    });
    current?.terminal?.resolve();
  };

  const markSpawnNonceError = (
    spawnNonce: string,
    error: Omit<Extract<SpawnNonceAdmissionResult, { type: 'error' }>, 'type'>,
  ): void => {
    const normalizedNonce = spawnNonce.trim();
    const errorMessage = error.errorMessage.trim();
    if (!normalizedNonce || !errorMessage) return;
    const nowMs = Date.now();
    pruneSpawnNonceCorrelation(nowMs);
    const current = spawnNonceCorrelationByNonce.get(normalizedNonce);
    if ((current?.status === 'success' || current?.status === 'error') && current.expiresAtMs > nowMs) return;
    spawnNonceCorrelationByNonce.set(normalizedNonce, {
      status: 'error',
      errorCode: error.errorCode,
      errorMessage,
      ...(error.sessionId !== undefined ? { sessionId: error.sessionId } : {}),
      ...(error.agentId !== undefined ? { agentId: error.agentId } : {}),
      ...(error.errorDetail ? { errorDetail: error.errorDetail } : {}),
      updatedAtMs: nowMs,
      expiresAtMs: nowMs + spawnNonceSuccessTtlMs,
    });
    current?.terminal?.resolve();
  };

  const clearSpawnNonceCorrelation = (spawnNonce: string): void => {
    const normalizedNonce = spawnNonce.trim();
    if (!normalizedNonce) return;
    const current = spawnNonceCorrelationByNonce.get(normalizedNonce);
    spawnNonceCorrelationByNonce.delete(normalizedNonce);
    current?.terminal?.resolve();
  };

  const readTrackedSpawnNonceAdmission = async (spawnNonce: string): Promise<Exclude<SpawnNonceAdmissionResult, { type: 'none' | 'claimed' }> | null> => {
    const normalizedNonce = spawnNonce.trim();
    if (!normalizedNonce) return null;
    if (resolveRecoveredSpawnNonce) {
      try {
        const result = await resolveRecoveredSpawnNonce(normalizedNonce);
        return result.type === 'not_found' ? null : result;
      } catch {
        logger.warn('[DAEMON RUN] Recovered spawn readiness proof failed; keeping nonce pending');
        return { type: 'pending' };
      }
    }
    return getChildren().some(child => child.spawnOptions?.spawnNonce?.trim() === normalizedNonce)
      ? { type: 'pending' } : null;
  };

  const claimSpawnNonceAdmission = async (spawnNonce: string): Promise<SpawnNonceAdmissionResult> => {
    const normalizedNonce = spawnNonce.trim();
    if (!normalizedNonce) return { type: 'none' };
    const nowMs = Date.now();
    pruneSpawnNonceCorrelation(nowMs);
    const current = spawnNonceCorrelationByNonce.get(normalizedNonce);
    if (current?.status === 'success' && isCanonicalSessionId(current.sessionId)) {
      return {
        type: 'success',
        sessionId: current.sessionId.trim(),
        ...(current.sessionCreationOutcome
          ? { sessionCreationOutcome: current.sessionCreationOutcome }
          : {}),
      };
    }
    if (current?.status === 'pending') {
      return { type: 'pending' };
    }
    if (current?.status === 'error' && current.errorCode && current.errorMessage) {
      return {
        type: 'error',
        errorCode: current.errorCode,
        errorMessage: current.errorMessage,
        ...(current.sessionId !== undefined ? { sessionId: current.sessionId } : {}),
        ...(current.agentId !== undefined ? { agentId: current.agentId } : {}),
        ...(current.errorDetail ? { errorDetail: current.errorDetail } : {}),
      };
    }
    markSpawnNoncePending(normalizedNonce);
    const reservation = spawnNonceCorrelationByNonce.get(normalizedNonce);
    const tracked = await readTrackedSpawnNonceAdmission(normalizedNonce);
    if (spawnNonceCorrelationByNonce.get(normalizedNonce) !== reservation) {
      return await claimSpawnNonceAdmission(normalizedNonce);
    }
    if (tracked?.type === 'success') {
      markSpawnNonceSuccess(
        normalizedNonce,
        tracked.sessionId,
        tracked.sessionCreationOutcome,
      );
      return tracked;
    }
    if (tracked?.type === 'pending') {
      return tracked;
    }
    if (tracked?.type === 'error') {
      markSpawnNonceError(normalizedNonce, tracked);
      return tracked;
    }
    return { type: 'claimed' };
  };

  const readSpawnNonceSnapshot = (spawnNonce: string): z.infer<typeof SpawnSessionNonceControlResponseSchema> => {
    const record = spawnNonceCorrelationByNonce.get(spawnNonce);
    if (record?.status === 'success' && isCanonicalSessionId(record.sessionId)) {
      return { success: true, status: 'success', sessionId: record.sessionId,
        ...(record.sessionCreationOutcome ? { sessionCreationOutcome: record.sessionCreationOutcome } : {}) };
    }
    if (record?.status === 'error' && record.errorCode && record.errorMessage) {
      return { success: true, status: 'error', errorCode: record.errorCode, errorMessage: record.errorMessage,
        ...(record.sessionId !== undefined ? { sessionId: record.sessionId } : {}),
        ...(record.agentId !== undefined ? { agentId: record.agentId } : {}),
        ...(record.errorDetail ? { errorDetail: record.errorDetail } : {}) };
    }
    return { success: true, status: record?.status === 'pending' ? 'pending' : 'not_found' };
  };

  const markSpawnNonceFromTrackedSession = (sessionId: string): void => {
    const normalizedSessionId = sessionId.trim();
    if (!isCanonicalSessionId(normalizedSessionId)) return;
    for (const child of getChildren()) {
      const trackedNonce = typeof child.spawnOptions?.spawnNonce === 'string'
        ? child.spawnOptions.spawnNonce.trim()
        : '';
      const trackedSessionId = typeof child.happySessionId === 'string'
        ? child.happySessionId.trim()
        : '';
      if (!trackedNonce || trackedSessionId !== normalizedSessionId) continue;
      markSpawnNonceSuccess(
        trackedNonce,
        trackedSessionId,
        child.sessionCreationOutcome,
      );
    }
  };

  const authSchema401 = z.object({
    success: z.literal(false),
    error: z.string(),
  });

  const requireAuth = createDaemonControlAuthGuard(normalizedControlToken);
  registerBugReportDiagnosticsRoute(app, { controlToken: normalizedControlToken, machineId });
  typed.post(PROCESS_LAUNCH_NOTIFICATION_PATH, {
    onRequest: requireAuth,
    schema: { body: ProcessLaunchNotificationRequestSchema, response: { 200: ProcessLaunchNotificationResultSchema } },
  }, async () => {
    invalidateProcessLaunchDiscovery();
    return { accepted: true as const };
  });
  typed.post('/doctor/vitals', {
    onRequest: requireAuth,
    schema: { body: z.strictObject({}), response: { 200: z.nullable(DoctorSnapshotResourceVitalsSchema) } },
  }, async () => readDoctorResourceVitals?.() ?? null);
  typed.post('/agents/install/start', {
    onRequest: requireAuth,
    schema: { body: DaemonAgentInstallStartRequestSchema, response: { 200: DaemonAgentInstallStartResponseSchema } },
  }, async (request) => await getDaemonAgentInstallJobOwner().start(request.body));
  typed.post('/agents/install/read', {
    onRequest: requireAuth,
    schema: { body: DaemonAgentInstallReadRequestSchema, response: { 200: DaemonAgentInstallReadResponseSchema } },
  }, async (request) => await getDaemonAgentInstallJobOwner().read(request.body));
  typed.post('/agents/install/cancel', {
    onRequest: requireAuth,
    schema: { body: DaemonAgentInstallCancelRequestSchema, response: { 200: DaemonAgentInstallCancelResponseSchema } },
  }, async (request) => await getDaemonAgentInstallJobOwner().cancel(request.body));
  typed.post('/agents/install/list', {
    onRequest: requireAuth,
    schema: { body: DaemonAgentInstallListRequestSchema, response: { 200: DaemonAgentInstallListResponseSchema } },
  }, async () => await getDaemonAgentInstallJobOwner().list());
  /** The owner of this computer, asking here: this private server's token stands for their own sign-in. */
  const readLocalOwnerCustody = async (signal: AbortSignal) => {
    let origin: Awaited<ReturnType<NonNullable<DaemonExternalActionApi['resolvePluginExecutionOriginContext']>>> = null;
    try { origin = await externalActionApi?.resolvePluginExecutionOriginContext?.() ?? null; }
    catch { signal.throwIfAborted(); }
    const installationId = externalActionApi?.resolveInstallationId?.();
    return origin?.machineId === machineId && installationId && externalActionApi?.currentAccountId ? Object.freeze({
      serverIdentityId: origin.serverIdentityId, accountId: externalActionApi.currentAccountId, machineId, installationId,
    }) : undefined;
  };
  if (externalActionApi) {
    app.post(PRIVATE_ACTION_INPUT_CONTINUE_PATH, { preHandler: requireAuth }, async (request, reply) => {
      const failure = (code: string): ActionExecuteResult => ({ ok: false, errorCode: code, error: code });
      if (request.headers[AUTHORITY_CEILING_HEADER_V1] === 'account_automation') return failure('present_user_required');
      const parsed = PrivateActionInputContinuationV1Schema.safeParse(request.body);
      if (!parsed.success || parsed.data.actionId !== SECRET_REQUEST_ACTION_ID_V1) return failure('invalid_parameters');
      const continuation = parsed.data;
      const lifetime = createDaemonControlRequestLifetime(request, reply);
      try {
        return await lifetime.run(async () => {
          const origin = await externalActionApi.resolvePluginExecutionOriginContext?.();
          if (!externalActionApi.currentAccountId || !origin || continuation.machineId !== origin.machineId
            || !externalActionApi.executor.continueConfidentialApprovalRequest) return failure('target_unavailable');
          return await externalActionApi.executor.continueConfidentialApprovalRequest(continuation, {
            surface: 'cli', authority: 'present_user', runtimeAccountId: externalActionApi.currentAccountId,
            serverId: externalActionApi.currentServerId, serverIdentityId: origin.serverIdentityId,
            defaultSessionMachineId: origin.machineId, signal: lifetime.signal,
          });
        });
      } catch (error) {
        const rawCode = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' && error.code.trim()
          ? error.code.trim()
          : null;
        return failure(lifetime.signal.aborted ? 'cancelled' : rawCode ?? 'approval_execution_outcome_unknown');
      } finally {
        for (const { choice } of continuation.choices) if (choice.kind === 'once') choice.value = '';
      }
    });
    app.post(SIGNED_ROOT_ACTION_EXECUTE_PATH, { preHandler: requireAuth }, async (request, reply) => {
      const parsed = SignedRootActionExecuteRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return await reply.code(400).send({
          ok: false,
          errorCode: 'invalid_action_request',
          error: 'invalid_action_request',
        });
      }
      const lifetime = createDaemonControlRequestLifetime(request, reply);
      const streamsApproval = request.headers.accept?.split(',').some(value => value.trim() === 'application/x-ndjson');
      const writeFrame = (result: ActionExecuteResult) => {
        if (!reply.sent) {
          reply.hijack();
          reply.raw.writeHead(200, { 'content-type': 'application/x-ndjson' });
        }
        reply.raw.write(`${JSON.stringify(result)}\n`);
      };
      const settle = (result: ActionExecuteResult) => {
        // Keep a terminal approval receipt in the JSON response unless progress already opened the stream.
        if (!reply.sent) return result;
        writeFrame(result);
        reply.raw.end();
        return reply;
      };
      try {
        return await lifetime.run(async () => {
          const surface = parsed.data.surface ?? 'cli';
          let idempotencyKey: string | undefined;
          try {
            idempotencyKey = projectExternalActionRunNowIdempotencyKeyV1(parsed.data.actionId, parsed.data.input);
          } catch {
            return await reply.code(400).send({ ok: false, errorCode: 'invalid_envelope', error: 'invalid_envelope' });
          }
          // Preserve the local caller's ceiling through Home admission and Ask replay.
          const authority = surface === 'mcp' || request.headers[AUTHORITY_CEILING_HEADER_V1] === 'account_automation'
            ? 'account_automation'
            : resolveInvocationAuthority({ credential: 'terminal', surface });
          const controlControllerTarget = await externalActionApi.resolveManagedControlControllerTarget?.(
            parsed.data.actionId, parsed.data.input, lifetime.signal) ?? null;
          const proof = keepsOriginalWorkspaceSyncApprovalOnRequester(parsed.data.actionId) ? null
            : resolveOriginalAccountMachineActionProof(parsed.data.actionId, parsed.data.input, {
              surface, externalActionTarget: parsed.data.target ?? controlControllerTarget ?? { kind: 'machine', machineId },
            });
          if (proof && !proof.ok) return proof;
          if (proof?.required) {
            if (!externalActionApi.executeOriginalAccountAction)
              return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
            return await externalActionApi.executeOriginalAccountAction({
              ...parsed.data, ...(parsed.data.target ? {} : controlControllerTarget ? { target: controlControllerTarget } : {}),
              surface, authority, signal: lifetime.signal,
            });
          }
          const authenticatedLocalRootCustody = await readLocalOwnerCustody(lifetime.signal);
          const result = await approvalAcknowledgement.execute({ actionId: parsed.data.actionId, surface, signal: lifetime.signal,
            ...(streamsApproval ? { onApprovalRequested: (approval: ActionApprovalRequestCreatedResult) => {
              writeFrame({ ok: true, result: approval });
            } } : {}),
            run: async (signal, operationOwnerUpdate) => {
              const execution = await executeExternalAction({
                actionId: parsed.data.actionId,
                envelope: {
                  v: 1,
                  input: parsed.data.input,
                  ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
                  ...(parsed.data.target ? { target: parsed.data.target } : {}),
                  ...(parsed.data.actionRequestId ? { requestId: parsed.data.actionRequestId } : {}),
                },
                principal: {
                  authority,
                },
                localRootInvocation: { caller: { kind: 'host' }, surface, authority },
                surface,
                currentMachineId: machineId,
                currentServerId: externalActionApi.currentServerId,
                currentAccountId: externalActionApi.currentAccountId,
                ...(authenticatedLocalRootCustody ? { authenticatedLocalRootCustody } : {}),
                resolveTarget: externalActionApi.resolveTarget,
                executor: externalActionApi.executor,
                acquirePluginRuntimeRegistryLease: externalActionApi.acquirePluginRuntimeRegistryLease,
                resolvePluginExecutionOriginContext: externalActionApi.resolvePluginExecutionOriginContext,
                resolveAccountPluginExecutionSelection: externalActionApi.resolveAccountPluginExecutionSelection,
                signal,
                ...(operationOwnerUpdate ? { operationOwnerUpdate } : {}),
              });
              if (execution.kind === 'invalid_request') {
                reply.code(400);
                return {
                  ok: false,
                  errorCode: execution.errorCode,
                  error: execution.errorCode,
                };
              }
              if (execution.response.v !== 1) throw new Error('Local signed Action returned an unexpected envelope version');
              return execution.response.execution;
            },
          });
          return settle(result);
        });
      } catch (error) {
        const { loadActionSpecAsync } = await import('@happier-dev/protocol/actions/actionSpecsAsync');
        const actionSpec = await loadActionSpecAsync(parsed.data.actionId)
          ?? (await import('@happier-dev/protocol/actions/actionSpecs')).getActionSpec(parsed.data.actionId);
        const { sideEffectClass } = actionSpec;
        const errorCode = classifyActionTransportFailure(error, {
          mutation: sideEffectClass !== 'none' && sideEffectClass !== 'read',
          requestIssued: true, cancelled: lifetime.signal.aborted,
        }) ?? 'internal_error';
        logger.debug('[CONTROL SERVER] Root Action request ended', { requestId: request.id, actionId: parsed.data.actionId, errorCode });
        return settle({ ok: false, errorCode, error: errorCode });
      } finally {
        lifetime.dispose();
      }
    });
  }

  const connectedAccountRequestAuthErrorResponses = {
    [CONNECTED_ACCOUNT_REQUEST_AUTH_ERROR_HTTP_STATUS_V1.request_auth_unauthorized]:
      ConnectedAccountRequestAuthErrorResponseV1Schema,
    [CONNECTED_ACCOUNT_REQUEST_AUTH_ERROR_HTTP_STATUS_V1.request_auth_purpose_forbidden]:
      ConnectedAccountRequestAuthErrorResponseV1Schema,
    [CONNECTED_ACCOUNT_REQUEST_AUTH_ERROR_HTTP_STATUS_V1.request_auth_not_active]:
      ConnectedAccountRequestAuthErrorResponseV1Schema,
    [CONNECTED_ACCOUNT_REQUEST_AUTH_ERROR_HTTP_STATUS_V1.request_auth_unavailable]:
      ConnectedAccountRequestAuthErrorResponseV1Schema,
  } as const;
  const sendConnectedAccountRequestAuthError = (
    reply: FastifyReply,
    code: Parameters<typeof getConnectedAccountRequestAuthErrorHttpStatusV1>[0],
  ): void => {
    const body = {
      ok: false,
      error: { code },
    } satisfies z.infer<typeof ConnectedAccountRequestAuthErrorResponseV1Schema>;
    reply.code(getConnectedAccountRequestAuthErrorHttpStatusV1(code)).send(body);
  };
  const requireConnectedAccountRequestAuth = async (request: {
    headers: Record<string, unknown>;
  }, reply: FastifyReply): Promise<void> => {
    if (admissionDrain.isPublicationQuiescing()) {
      return sendConnectedAccountRequestAuthError(
        reply,
        'request_auth_unavailable',
      );
    }
    const provided = request.headers[CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_HEADER];
    const principal = typeof provided === 'string'
      ? connectedAccountRequestAuth?.authenticate(provided) ?? null
      : null;
    if (!principal || !principal.isCurrent()) {
      return sendConnectedAccountRequestAuthError(
        reply,
        'request_auth_unauthorized',
      );
    }
    requestAuthPrincipalByRequest.set(request, principal);
  };

  const takeConnectedAccountRequestAuthPrincipal = (
    request: object,
  ): ConnectedAccountRequestAuthSubject | null => {
    const principal = requestAuthPrincipalByRequest.get(request) ?? null;
    requestAuthPrincipalByRequest.delete(request);
    return principal?.isCurrent() === true ? principal : null;
  };

  const sendConnectedAccountRequestAuthFailure = (
    reply: FastifyReply,
    error: unknown,
  ) => {
    if (error instanceof ConnectedAccountRequestAuthError) {
      const code = error.code === 'request_auth_purpose_forbidden'
        || error.code === 'request_auth_not_active'
        ? error.code
        : 'request_auth_unavailable';
      return sendConnectedAccountRequestAuthError(reply, code);
    }
    logger.debug('[CONTROL SERVER] Connected-account request-auth operation failed', {
      errorCode: 'unexpected_error',
    });
    return sendConnectedAccountRequestAuthError(reply, 'request_auth_unavailable');
  };

  typed.post(BROWSER_RUNTIME_ACTION_CONTROL_PATH, {
    schema: { body: BrowserRuntimeActionControlRequestSchema },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) return reply.code(503).send(daemonAdmissionRefusedResponse());
    const tracked = getChildren().find(child => child.happySessionId === request.body.sessionId);
    const lifetime = createDaemonControlRequestLifetime(request, reply);
    const execute = async (requester: TrackedSession['requesterSessionRuntimeContext'] | null, guest?: RpcHandlerContext['machineAdmission']) => {
      if (!canExecuteSessionRuntimeAction(request.body, () => guest ?? (requester
        ? { role: requester.bootstrap.savedSecretOperationContext.machineAdmission?.role } : undefined))) {
        return { result: { ok: false, errorCode: 'access_denied', error: 'access_denied' } };
      }
      const result = await (runtimeActionExecute ?? createUnavailableRuntimeActionExecutor())({
        actionId: request.body.actionId,
        input: request.body.input,
        context: { defaultSessionId: request.body.sessionId, signal: lifetime.signal,
          authority: 'account_automation',
          ...(requester ? { requesterSessionBootstrap: requester.bootstrap } : {}),
          // The admission holds for as long as this exact Session is tracked here.
          ...(guest ? { machineAdmission: guest,
            verifyMachineAdmissionCurrent: async () => getChildren().some(child => child === tracked) } : {}),
          ...(request.body.approvalAdmitted ? { bypassApprovals: true } : {}),
          ...(request.body.actionRequestAttributionV1 ? { actionRequestAttributionV1: request.body.actionRequestAttributionV1 } : {}) },
      });
      const response = BrowserRuntimeActionControlResponseSchema.safeParse({ result });
      return response.success ? response.data : {
        result: { ok: false, errorCode: 'invalid_action_output', error: 'invalid_action_output' },
      };
    };
    try {
      const attribution = tracked?.requesterWorkAttributionV1 ?? tracked?.spawnOptions?.requesterWorkAttributionV1;
      if (tracked?.requesterSessionRuntimeContext || (!attribution && !tracked?.scopedSessionRequester)) {
        return await execute(tracked?.requesterSessionRuntimeContext);
      }
      // A guest whose sign-in is kept here acts through it, below.
      const guest = attribution ? undefined : readGuestRuntimeActionAdmission?.(tracked, request.body.actionId);
      if (guest) return await execute(null, guest);
      // "No requester context yet" never means the Machine owner: an attributed Session
      // (after a restart, or a withdrawn guest) resolves its own custody before admission.
      const refuse = (code: string) => ({ result: { ok: false, errorCode: code, error: code } });
      if (!withSessionAccountContext) return refuse('requester_session_not_current');
      let admitted = false;
      try {
        return await withSessionAccountContext(request.body.sessionId, requester => {
          admitted = true;
          return execute(requester);
        }, attribution, lifetime.signal);
      } catch (error) {
        if (admitted) throw error;
        return refuse(isPluginError(error) ? error.code : 'requester_session_not_current');
      }
    } finally {
      lifetime.dispose();
    }
  });

  registerSkillControlRoutes(app, { skillStore, skillUsageRecorder, getChildren, trackedSessionsByKey, requireAuth, isShuttingDown: isDaemonQuiescing });
  if (extensionBridge) {
    registerExtensionBridgeControlRoutes(app, { requireAuth, bridge: extensionBridge });
  }


  // Least-privilege gate for the execution-run connected-services bridge. Accepts only the scoped
  // run-materialize capability token via the injected verifier; the master control token is
  // rejected. Fails closed when no verifier is wired.
  const requireRunMaterializeAuth = async (request: { headers: Record<string, unknown> }, reply: any): Promise<void> => {
    const rawHeader = (request.headers as any)['x-happier-daemon-token'];
    const provided = typeof rawHeader === 'string' ? rawHeader : Array.isArray(rawHeader) ? rawHeader[0] : null;
    if (!provided || !verifyRunMaterializeToken || !verifyRunMaterializeToken(provided)) {
      reply.code(401);
      return reply.send({ success: false as const, error: 'Unauthorized' });
    }
  };

  typed.post(EXECUTION_RUN_ADMISSION_PATH, {
    schema: { body: z.strictObject({}), response: { 200: ExecutionRunDaemonAdmissionResponseSchema, 401: authSchema401 } },
    preHandler: requireRunMaterializeAuth,
  }, async () => admissionDrain.isQuiescing()
    ? { admitted: false as const, reason: daemonAdmissionRefusal().errorCode }
    : { admitted: true as const });

  typed.post(CONNECTED_SERVICE_APPLIED_PARENT_SELECTION_PATH, {
    schema: { body: ConnectedServiceAppliedParentSelectionRequestSchema,
      response: { 200: ConnectedServiceAppliedParentSelectionResultSchema, 401: authSchema401 } },
    preHandler: requireRunMaterializeAuth,
  }, async (request) => readAppliedSessionConnectedServices
    ? await readAppliedSessionConnectedServices(request.body)
    : { status: 'unavailable' as const });

  typed.post(CONNECTED_SERVICE_RUN_BROUGHT_AGENTS_PATH, {
    schema: { body: ConnectedServiceRunBroughtAgentsRequestSchema,
      response: { 200: ConnectedServiceRunBroughtAgentsResultSchema, 401: authSchema401 } },
    preHandler: requireRunMaterializeAuth,
  }, async request => await readBroughtAgentsForExecutionRun?.(request.body)
    ?? { ok: false as const, errorCode: CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES.unavailable });

  if (pluginChangeService) {
    registerDaemonPluginChangeRoutes(app, {
      service: pluginChangeService,
      requireAuth,
      executeAction: async (request, signal) => {
        const notificationOptions = request.actionId === 'action.options.resolve'
          && await (await import('@/session/actions/createDaemonPluginActionExecutor'))
            .readsDaemonNotificationCatalog(request.actionId, request.input);
        const daemonAccountId = externalActionApi?.currentAccountId;
        let runtimeAccountId: string | undefined;
        if (notificationOptions && (request.surface === 'mcp' || (request.surface === 'cli' && request.defaultSessionId === 'cli-global'))) {
          // External MCP authenticates the Account even when a Session is its focus.
          runtimeAccountId = daemonAccountId;
        } else if (daemonAccountId && request.defaultSessionId) {
          const tracked = findTrackedSessionByHappySessionId(
            trackedSessionsByKey?.values() ?? getChildren(), request.defaultSessionId,
          );
          const requester = tracked?.requesterWorkAttributionV1 ?? tracked?.spawnOptions?.requesterWorkAttributionV1;
          if (tracked && (!requester || requester.accountId === daemonAccountId)) {
            runtimeAccountId = daemonAccountId;
          }
        } else if (request.surface === 'cli') {
          runtimeAccountId = daemonAccountId;
        }
        // A typed command outside a Session is its owner's own; a Session, an Agent or MCP names its requester elsewhere.
        const authenticatedLocalRootCustody = request.surface === 'cli' && !request.defaultSessionId
          ? await readLocalOwnerCustody(signal) : undefined;
        const authority = resolveInvocationAuthority({ credential: 'terminal', surface: request.surface });

        if (externalActionApi
          && (request.actionId === 'action.spec.search'
            || request.actionId === 'action.spec.get'
            || (request.actionId === 'action.options.resolve' && notificationOptions)
            || request.actionId === 'action.invoke')) {
          if (notificationOptions && !runtimeAccountId) return { matched: true, result: {
            ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
          } };
          const execution = await externalActionApi.executor.execute(
            request.actionId,
            request.input,
            {
              surface: request.surface,
              signal,
              authority,
              actionCaller: { kind: 'host' },
              ...(runtimeAccountId ? { runtimeAccountId } : {}),
              ...(authenticatedLocalRootCustody ? { authenticatedLocalRootCustody } : {}),
              ...(request.requiredDangerLevel ? { requiredContributedActionDangerLevel: request.requiredDangerLevel } : {}),
              ...(request.defaultSessionId ? { defaultSessionId: request.defaultSessionId } : {}),
              ...(request.actionRequestId ? { actionRequestId: request.actionRequestId } : {}),
            },
          );
          if (!execution.ok) {
            return {
              matched: true,
              result: projectActionExecuteFailure(execution),
            };
          }
          try {
            return {
              matched: true,
              result: { ok: true, result: projectNativeJsonValueForTransport(execution.result) },
            };
          } catch {
            return {
              matched: true,
              result: {
                ok: false,
                errorCode: 'invalid_action_output',
                error: 'The Action returned a non-JSON result',
              },
            };
          }
        }
        return await executeAppliedDaemonPluginActionWithController(
          request, pluginReloadController, pluginActionCurrentIntent, signal, runtimeAccountId,
          authenticatedLocalRootCustody
            ? { surface: request.surface, authority, actionCaller: { kind: 'host' }, authenticatedLocalRootCustody } : undefined,
        );
      },
      ...(pluginActionCurrentIntent ? { requestCurrentIntent: pluginActionCurrentIntent } : {}),
      recoverFailedAccountCensus: pluginReloadController.recoverFailedAccountCensus,
      readCatalogSnapshot: async (request) => {
        const { readCurrentDaemonPluginCatalogSnapshot } = await import('@/plugins/daemon/currentCatalog');
        return await readCurrentDaemonPluginCatalogSnapshot({
          reloadController: pluginReloadController,
          selection: request?.selection,
        });
      },
      ...(readPluginCatalogProjection ? { readCatalogProjection: readPluginCatalogProjection } : {}),
    });
  }

  typed.post('/ping', {
    schema: {
      response: {
        200: z.object({
          status: z.literal('ok'),
          runtimeId: z.optional(z.string().check(z.minLength(1))),
          distClosureFingerprint: z.optional(DaemonDistClosureFingerprintSchema),
          workObserved: z.optional(z.boolean()),
        }),
        401: authSchema401,
      }
    },
    preHandler: requireAuth,
  }, async () => {
    const distClosureFingerprint = String(
      process.env.HAPPIER_CLI_SUBPROCESS_DAEMON_DIST_CLOSURE_FINGERPRINT ?? '',
    ).trim();
    return {
      status: 'ok' as const,
      ...(normalizedRuntimeId ? { runtimeId: normalizedRuntimeId } : {}),
      ...(DAEMON_DIST_CLOSURE_FINGERPRINT_PATTERN.test(distClosureFingerprint)
        ? { distClosureFingerprint }
        : {}),
      workObserved: hasObservedWork?.(),
    };
  });

  typed.post(CONNECTED_ACCOUNT_REQUEST_AUTH_LOOKUP_PATH, {
    schema: {
      body: ConnectedAccountRequestAuthLookupRequestV1Schema,
      response: {
        200: ConnectedAccountRequestAuthLookupSuccessResponseV1Schema,
        ...connectedAccountRequestAuthErrorResponses,
      },
    },
    preHandler: requireConnectedAccountRequestAuth,
  }, async (request, reply) => {
    const principal = takeConnectedAccountRequestAuthPrincipal(request);
    if (!principal || !connectedAccountRequestAuth) {
      return sendConnectedAccountRequestAuthError(reply, 'request_auth_unauthorized');
    }
    const requestLifetime = createDaemonControlRequestLifetime(request, reply);
    try {
      const value = await connectedAccountRequestAuth.lookupRequestAuth({
        subject: principal,
        purpose: request.body.purpose,
        signal: requestLifetime.signal,
      });
      if (!principal.isCurrent()) {
        return sendConnectedAccountRequestAuthError(reply, 'request_auth_not_active');
      }
      return { ok: true as const, value };
    } catch (error) {
      return sendConnectedAccountRequestAuthFailure(reply, error);
    } finally {
      requestLifetime.dispose();
    }
  });

  typed.post(CONNECTED_ACCOUNT_REQUEST_AUTH_FAILURE_PATH, {
    schema: {
      body: ConnectedAccountAuthFailureRequestV1Schema,
      response: {
        200: ConnectedAccountRequestAuthFailureSuccessResponseV1Schema,
        ...connectedAccountRequestAuthErrorResponses,
      },
    },
    preHandler: requireConnectedAccountRequestAuth,
  }, async (request, reply) => {
    const principal = takeConnectedAccountRequestAuthPrincipal(request);
    if (!principal || !connectedAccountRequestAuth) {
      return sendConnectedAccountRequestAuthError(reply, 'request_auth_unauthorized');
    }
    const requestLifetime = createDaemonControlRequestLifetime(request, reply);
    try {
      const value = await connectedAccountRequestAuth.refreshAfterAuthFailure({
        subject: principal,
        request: request.body,
        signal: requestLifetime.signal,
      });
      if (!principal.isCurrent()) {
        return sendConnectedAccountRequestAuthError(reply, 'request_auth_not_active');
      }
      return { ok: true as const, value };
    } catch (error) {
      return sendConnectedAccountRequestAuthFailure(reply, error);
    } finally {
      requestLifetime.dispose();
    }
  });

  typed.post(CONNECTED_ACCOUNT_REQUEST_AUTH_QUOTA_FAILURE_PATH, {
    schema: {
      body: ConnectedAccountQuotaFailureRequestV1Schema,
      response: {
        200: ConnectedAccountRequestAuthFailureSuccessResponseV1Schema,
        ...connectedAccountRequestAuthErrorResponses,
      },
    },
    preHandler: requireConnectedAccountRequestAuth,
  }, async (request, reply) => {
    const principal = takeConnectedAccountRequestAuthPrincipal(request);
    if (!principal || !connectedAccountRequestAuth) {
      return sendConnectedAccountRequestAuthError(reply, 'request_auth_unauthorized');
    }
    const requestLifetime = createDaemonControlRequestLifetime(request, reply);
    try {
      const { accountExhausted, ...value } = await connectedAccountRequestAuth.reportQuotaFailure({
        subject: principal,
        request: request.body,
        signal: requestLifetime.signal,
      });
      if (!principal.isCurrent()) {
        return sendConnectedAccountRequestAuthError(reply, 'request_auth_not_active');
      }
      if (accountExhausted) reply.header(CONNECTED_ACCOUNT_EXHAUSTED_HEADER, '1');
      return { ok: true as const, value };
    } catch (error) {
      return sendConnectedAccountRequestAuthFailure(reply, error);
    } finally {
      requestLifetime.dispose();
    }
  });

  typed.post('/connected-service-auth/session/switch', {
    serializerCompiler: serializeProjectedResponse,
    schema: {
      body: SessionConnectedServiceAuthSwitchRpcParamsSchema,
      response: {
        200: z.object({
          ok: z.literal(true),
          result: SessionConnectedServiceAuthSwitchReceiptSchema,
        }),
        401: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema,
        501: z.object({
          ok: z.literal(false),
          errorCode: z.literal('connected_service_auth_switch_handler_unavailable'),
        }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!handleSessionConnectedServiceAuthSwitch) {
      reply.code(501);
      return {
        ok: false as const,
        errorCode: 'connected_service_auth_switch_handler_unavailable' as const,
      };
    }
    const lifetime = createDaemonControlRequestLifetime(request, reply);
    try {
      const result = await handleSessionConnectedServiceAuthSwitch(request.body, lifetime.signal);
      return { ok: true as const, result };
    } finally {
      lifetime.dispose();
    }
  });

  typed.post('/connected-service-auth/session/refresh-runtime-auth', {
    schema: {
      body: z.object({
        sessionId: z.string().check(z.trim(), z.minLength(1)),
        serviceId: ConnectedServiceRuntimeAuthRefreshServiceIdSchema,
        refreshAttemptId: z.string().check(z.trim(), z.minLength(1)),
        selection: SessionConnectedServiceRuntimeAuthRefreshSelectionSchema,
        planType: z.optional(z.nullable(z.string().check(z.trim(), z.minLength(1)))),
        failingAccessTokenFingerprint: z.optional(z.nullable(z.string().check(z.trim(), z.minLength(1)))),
        expectedCredentialRevision: ConnectedServiceCredentialRevisionV1Schema,
        reason: z.optional(z.nullable(z.string().check(z.trim(), z.minLength(1)))),
      }),
      response: {
        200: z.object({ ok: z.literal(true), result: ConnectedServiceDaemonAuthBridgeRefreshResultSchema }),
        400: z.object({
          ok: z.literal(false),
          errorCode: z.literal('connected_service_session_refresh_service_id_mismatch'),
        }),
        401: authSchema401,
        403: z.object({
          ok: z.literal(false),
          errorCode: z.literal('connected_service_session_refresh_forbidden'),
        }),
        501: z.object({
          ok: z.literal(false),
          errorCode: z.literal('connected_service_daemon_auth_bridge_unavailable'),
        }),
        503: daemonAdmissionRefusedRouteResponseSchema,
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (request.body.serviceId !== request.body.selection.serviceId) {
      reply.code(400);
      return {
        ok: false as const,
        errorCode: 'connected_service_session_refresh_service_id_mismatch' as const,
      };
    }
    if (admissionDrain.isPublicationQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!handleSessionConnectedServiceRuntimeAuthRefresh) {
      reply.code(501);
      return {
        ok: false as const,
        errorCode: 'connected_service_daemon_auth_bridge_unavailable' as const,
      };
    }
    const result = await handleSessionConnectedServiceRuntimeAuthRefresh({
      sessionId: request.body.sessionId,
      refreshAttemptId: request.body.refreshAttemptId,
      selection: request.body.selection,
      ...(request.body.planType === undefined ? {} : { planType: request.body.planType }),
      ...(request.body.failingAccessTokenFingerprint === undefined
        ? {}
        : { failingAccessTokenFingerprint: request.body.failingAccessTokenFingerprint }),
      expectedCredentialRevision: request.body.expectedCredentialRevision,
      ...(request.body.reason === undefined ? {} : { reason: request.body.reason }),
    });
    if (!result.ok) {
      reply.code(result.errorCode === 'connected_service_session_refresh_forbidden' ? 403 : 501);
      return result;
    }
    return result;
  });

  for (const restartRoute of [
    { path: '/session-runners/restart', confirmedBackground: false },
    { path: '/session-runners/restart-confirmed-background', confirmedBackground: true },
  ] as const) {
    typed.post(restartRoute.path, {
      schema: {
        body: restartRoute.confirmedBackground ? RestartSessionRunnerConfirmedBackgroundRequestSchema : RestartSessionRunnerRequestV1Schema,
        response: {
          200: RestartSessionRunnerResultV1Schema,
          401: authSchema401,
          503: daemonAdmissionRefusedRouteResponseSchema,
          501: z.object({
            ok: z.literal(false),
            status: z.literal('unsupported_daemon'),
            sessionId: z.string(),
            reasonCode: z.literal('unsupported_daemon_version'),
          }),
        },
      },
      preHandler: requireAuth,
    }, async (request, reply) => {
      if (isDaemonQuiescing()) {
        reply.code(503);
        return daemonAdmissionRefusedResponse();
      }
      if (!handleSessionRunnerRestart) {
        reply.code(501);
        return {
          ok: false as const,
          status: 'unsupported_daemon' as const,
          sessionId: request.body.sessionId,
          reasonCode: 'unsupported_daemon_version' as const,
        };
      }
      if (isUnattestedPublicV1RunnerRolloutMutation(request.body)) {
        return {
          ok: false as const,
          status: 'ineligible' as const,
          sessionId: request.body.sessionId,
          reasonCode: 'runner_generation_unattested' as const,
        };
      }
      return restartRoute.confirmedBackground
        ? await handleSessionRunnerRestart(request.body, { allowNativeBackgroundInterruption: true })
        : await handleSessionRunnerRestart(request.body);
    });
  }

  typed.post('/session-runners/restart-v2', {
    schema: {
      body: RestartSessionRunnerRequestV2Schema,
      response: {
        200: RestartSessionRunnerResultV1Schema,
        401: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema,
        501: z.object({
          ok: z.literal(false),
          status: z.literal('unsupported_daemon'),
          sessionId: z.string(),
          reasonCode: z.literal('unsupported_daemon_version'),
        }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!handleSessionRunnerRestart) {
      reply.code(501);
      return {
        ok: false as const,
        status: 'unsupported_daemon' as const,
        sessionId: request.body.sessionId,
        reasonCode: 'unsupported_daemon_version' as const,
      };
    }
    return await handleSessionRunnerRestart(request.body);
  });

  typed.post('/session-runners/restart-all', {
    schema: {
      body: RestartAllSessionRunnersRequestV1Schema,
      response: {
        200: RestartAllSessionRunnersResultV1Schema,
        401: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema,
        501: RestartAllSessionRunnersResultV1Schema,
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!handleSessionRunnerRestartAll) {
      reply.code(501);
      return {
        ok: false as const,
        mode: request.body.mode,
        requestedCount: 0,
        restartedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        results: [],
      };
    }
    if (isUnattestedPublicV1RunnerRolloutMutation(request.body)) {
      return {
        ok: false as const,
        mode: request.body.mode,
        requestedCount: 0,
        restartedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        results: [],
      };
    }
    return await handleSessionRunnerRestartAll({
      mode: request.body.mode,
      dryRun: request.body.dryRun === true,
      reason: request.body.reason,
    });
  });

  typed.post('/session-runners/status', {
    schema: {
      body: SessionRunnerStatusGetRequestV1Schema,
      response: {
        200: SessionRunnerRuntimeStateV1Schema,
        401: authSchema401,
        501: z.object({
          ok: z.literal(false),
          errorCode: z.literal('unsupported_daemon_version'),
        }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (!handleSessionRunnerStatusGet) {
      reply.code(501);
      return {
        ok: false as const,
        errorCode: 'unsupported_daemon_version' as const,
      };
    }
    return await handleSessionRunnerStatusGet({ sessionId: request.body.sessionId });
  });

  typed.post('/session-runners/status-v2', {
    schema: {
      body: SessionRunnerStatusGetRequestV1Schema,
      response: {
        200: SessionRunnerRuntimeStatusV2Schema,
        401: authSchema401,
        501: z.object({
          ok: z.literal(false),
          errorCode: z.literal('unsupported_daemon_version'),
        }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (!handleSessionRunnerStatusV2Get) {
      reply.code(501);
      return {
        ok: false as const,
        errorCode: 'unsupported_daemon_version' as const,
      };
    }
    return await handleSessionRunnerStatusV2Get({ sessionId: request.body.sessionId });
  });

  typed.post(SESSION_AGENT_TERMINAL_PATH, {
    schema: {
      body: SessionAgentTerminalRouteRequestSchema,
      response: {
        200: z.unknown(),
        401: authSchema401,
        501: z.object({ ok: z.literal(false), code: z.literal('unsupported_daemon_version'), message: z.string() }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (!handleSessionAgentTerminal) {
      reply.code(501);
      return { ok: false as const, code: 'unsupported_daemon_version' as const, message: 'This daemon cannot attach to Agent terminals' };
    }
    // A held read lives as long as the attaching terminal's request.
    const lifetime = new AbortController();
    const end = () => { if (!reply.raw.writableEnded) lifetime.abort(); };
    request.raw.once('aborted', end);
    reply.raw.once('close', end);
    try {
      return await handleSessionAgentTerminal(request.body, lifetime.signal);
    } catch (error) {
      if (!isRpcError(error)) throw error;
      return { ok: false as const, code: error.rpcErrorCode, message: error.message };
    } finally {
      request.raw.removeListener('aborted', end);
      reply.raw.removeListener('close', end);
    }
  });

  typed.post(SESSION_RUNNER_RESTART_ADMISSION_CURRENT_PATH, {
    schema: { body: SessionRunnerRestartAdmissionIdentitySchema,
      response: { 200: SessionRunnerRestartAdmissionCurrentSchema, 401: authSchema401 } },
    preHandler: requireAuth,
  }, async request => {
    const { expectedPid, requestId } = request.body;
    return { current: getChildren().some(tracked => {
      const attempt = tracked.plannedRestartAdmission;
      return (tracked.sessionRunnerPid ?? tracked.pid) === expectedPid
        && attempt?.requestId === requestId && !attempt.signal.aborted;
    }) };
  });

  // The one machine result store is written by both Session and daemon processes.
  typed.post('/scm-diff-summary-result-updated', {
    schema: { body: ScmDiffSummaryResultPublisherHintSchema,
      response: { 200: z.strictObject({ ok: z.literal(true) }), 401: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema } },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (admissionDrain.isPublicationQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    onScmDiffSummaryResultUpdated?.(request.body);
    return { ok: true as const };
  });

  // A runner reports its held primary Agent (or none), recorded on the tracked
  // Session and its marker so a crashed runner's Agent can be spared and adopted.
  typed.post('/session-holder', {
    schema: {
      body: z.strictObject({
        sessionId: z.string().check(z.minLength(1)),
        runnerPid: z.number().check(z.int(), z.positive()),
        heldAgentsV1: z.array(z.strictObject({
          role: z.literal('primary'),
          socketPath: z.string().check(z.minLength(1), z.maxLength(4096)),
          holderPid: z.number().check(z.int(), z.positive()),
          agentPid: z.number().check(z.int(), z.positive()),
          relaySocketPath: z.optional(z.string().check(z.minLength(1), z.maxLength(4096))),
        })).check(z.maxLength(1)),
      }),
      response: { 200: z.strictObject({ ok: z.boolean() }), 401: authSchema401 },
    },
    preHandler: requireAuth,
  }, async (request) => {
    const { sessionId, runnerPid, heldAgentsV1 } = request.body;
    const tracked = getChildren().find(child => child.pid === runnerPid && child.happySessionId === sessionId);
    if (!tracked) return { ok: false };
    tracked.heldAgentsV1 = heldAgentsV1;
    await updateSessionMarkerHeldAgents({ trackingKey: tracked.trackingKey, sessionId, heldAgentsV1 });
    return { ok: true };
  });

  typed.post('/memory/session-committed-rows', {
    onRequest: requireAuth,
    schema: { body: MemoryCommittedRowsSchema },
  }, async request => {
    if (admissionDrain.isPublicationQuiescing() || !onMemoryCommittedRows) return { accepted: false };
    try {
      return { accepted: await onMemoryCommittedRows(request.body) };
    } catch {
      logger.debug('[DAEMON] Local Memory handoff unavailable', { sessionId: request.body.sessionId });
      return { accepted: false };
    }
  });

  // Session reports itself after creation
  typed.post('/session-activity-changed', {
    schema: {
      body: z.strictObject({ sessionId: z.nullable(z.string().check(z.minLength(1))), followOccurrence: z.optional(SessionFollowOccurrenceNotificationSchema),
        executionRunId: z.optional(z.string().check(z.minLength(1))),
        executionAuthorizationToken: z.optional(z.string().check(z.minLength(1))),
        providerInputAdmissionReady: z.optional(z.boolean()),
        liveWork: z.optional(z.strictObject({ runnerPid: z.number().check(z.int(), z.positive()),
          revision: z.number().check(z.int(), z.positive()), activity: SessionInputLiveWorkSchema })) }),
      response: { 200: SessionActivityChangedResponseSchema, 401: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (admissionDrain.isPublicationQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    const occurrence = request.body.followOccurrence;
    const runOriginal = occurrence && 'original' in occurrence ? occurrence.original : undefined;
    const diagnose = (status: 'started' | 'completed' | 'failed' | 'ignored', error?: unknown) => {
      const failure = status === 'failed' ? readUnexpectedActionErrorDiagnosticV1(error) : null;
      const classification = status === 'failed' ? classifyServerEndpointError(error) : null;
      if (occurrence && 'sourceSessionId' in occurrence) logger.debug('[Session Follow] Occurrence ingress', {
        requestId: request.id, status,
        // Reuse closed diagnostic vocabularies; exception text and transport
        // payloads may carry private source content or credentials.
        ...(failure && classification ? { ...failure, phase: 'dispatch',
          errorCode: failure.errorCode ?? (isPluginError(error) && error.code === 'project_requester_home_unavailable'
            ? error.code : classification.kind), retryable: classification.retryable } : {}),
        // An ignored source has not matched a tracked Session. Its authored
        // identity cannot become diagnostic content merely by reaching ingress.
        ...(status === 'ignored' ? {} : projectSessionFollowOccurrenceDiagnostic(occurrence)),
      });
    };
    if (runOriginal || request.body.executionRunId || getChildren().some(tracked => tracked.happySessionId === request.body.sessionId)) {
      if (runOriginal ? runOriginal.source.kind === 'workflow_run'
        || ('sessionId' in runOriginal.source ? runOriginal.source.sessionId === request.body.sessionId
          : request.body.sessionId === null && runOriginal.source.machineId === machineId)
        : !occurrence || 'sourceSessionId' in occurrence && occurrence.sourceSessionId === request.body.sessionId) {
        diagnose('started');
        let result: void | SessionActivityChangedResult;
        try { result = request.body.executionAuthorizationToken !== undefined
          ? await onSessionActivityChanged?.(request.body.sessionId, request.body.followOccurrence, request.body.executionRunId,
            request.body.providerInputAdmissionReady, request.body.liveWork, request.body.executionAuthorizationToken)
          : request.body.liveWork !== undefined
          ? await onSessionActivityChanged?.(request.body.sessionId, request.body.followOccurrence, request.body.executionRunId, request.body.providerInputAdmissionReady, request.body.liveWork)
          : request.body.providerInputAdmissionReady !== undefined
          ? await onSessionActivityChanged?.(request.body.sessionId, request.body.followOccurrence, request.body.executionRunId, request.body.providerInputAdmissionReady)
          : await onSessionActivityChanged?.(request.body.sessionId, request.body.followOccurrence, request.body.executionRunId); }
        catch (error) { diagnose('failed', error); throw error; }
        diagnose('completed');
        if (result?.personalFollow?.sourceSessionId === request.body.sessionId) {
          return { ok: true as const, personalFollow: result.personalFollow };
        }
        return { ok: true as const };
      }
    }
    diagnose('ignored');
    return { ok: true as const };
  });

  typed.post('/session-started', {
    schema: {
      body: SessionStartedReportSchema,
      response: {
        200: z.object({
          status: z.literal('ok')
        }),
        401: authSchema401,
        503: z.object({
          status: z.literal('error'),
          errorCode: z.enum([
            SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT,
            'session_startup_reconciliation_failed',
            'session_startup_failure_unavailable',
            'persisted_takeover_admission_failed',
            'persisted_takeover_admission_upgrade_required',
          ]),
        }),
      }
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if ('result' in request.body && request.body.result === 'failure') {
      if (!onSessionStartupFailure) {
        reply.code(503);
        return {
          status: 'error' as const,
          errorCode: 'session_startup_failure_unavailable' as const,
        };
      }
      logger.debug('[CONTROL SERVER] Session startup failure report received');
      await onSessionStartupFailure({
        spawnNonce: request.body.spawnNonce,
        errorDetail: request.body.errorDetail,
      });
      return { status: 'ok' as const };
    }

    const successReport = SessionStartedSuccessReportSchema.parse(request.body);
    const {
      sessionId,
      metadata,
      sessionCreationOutcome,
      persistedTakeoverAdmission,
    } = successReport;
    const reportedTrackingKey = parseSessionTrackingKey(successReport.trackingKey);

    if (persistedTakeoverAdmission) {
      // The host sends this strict, attempt-scoped request only after its ordinary startup
      // report has completed. Admission must not replay that report or its spawn-nonce side effect.
      if (!admitPersistedTakeover || !persistedTakeoverAdmission.phase) {
        reply.code(503);
        return {
          status: 'error' as const,
          errorCode: 'persisted_takeover_admission_upgrade_required' as const,
        };
      }
      const requestLifetime = new AbortController();
      const abortRequestLifetime = () => {
        if (!requestLifetime.signal.aborted) {
          requestLifetime.abort(
            new Error('Persisted takeover admission control request ended'),
          );
        }
      };
      const abortIfResponseDidNotFinish = () => {
        if (!reply.raw.writableEnded) {
          abortRequestLifetime();
        }
      };
      request.raw.once('aborted', abortRequestLifetime);
      reply.raw.once('close', abortIfResponseDidNotFinish);
      if (request.raw.aborted) {
        abortRequestLifetime();
      }
      try {
        await admitPersistedTakeover({
          sessionId,
          mode: persistedTakeoverAdmission.mode,
          operationId: persistedTakeoverAdmission.operationId,
          attemptId: persistedTakeoverAdmission.attemptId,
          phase: persistedTakeoverAdmission.phase,
          publisherPrecondition: persistedTakeoverAdmission.publisherPrecondition,
          signal: requestLifetime.signal,
        });
        return { status: 'ok' as const };
      } catch (error) {
        logger.debug('[CONTROL SERVER] Persisted takeover admission failed');
        reply.code(503);
        return {
          status: 'error' as const,
          errorCode: 'persisted_takeover_admission_failed' as const,
        };
      } finally {
        request.raw.removeListener('aborted', abortRequestLifetime);
        reply.raw.removeListener('close', abortIfResponseDidNotFinish);
      }
    }

    logger.debug('[CONTROL SERVER] Session startup report received');
    let requiredReadiness: Promise<void>;
    try {
      requiredReadiness = Promise.resolve(
        onHappySessionWebhook(
          sessionId,
          metadata,
          undefined,
          sessionCreationOutcome,
          reportedTrackingKey,
        ),
      );
    } catch (error) {
      requiredReadiness = Promise.reject(error);
    }
    try {
      await requiredReadiness;
    } catch (error) {
      logger.debug('[CONTROL SERVER] Session startup reconciliation failed');
      reply.code(503);
      return {
        status: 'error' as const,
        errorCode: resolveThrownSpawnSessionErrorCode(error) === SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT
          ? SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT
          : 'session_startup_reconciliation_failed' as const,
      };
    }
    markSpawnNonceFromTrackedSession(sessionId);

    return { status: 'ok' as const };
  });

  const intakeRuntimeAuthFailureReport: RuntimeAuthFailureReportIntake = async (body) => {
    return await claimRuntimeAuthReport({
      reportId: body.reportId,
      retainSettled: result => result.ok === true,
      execute: async () => {
    if (!handleConnectedServiceRuntimeAuthFailure) {

      return {
        ok: false as const,
        errorCode: 'connected_service_runtime_auth_handler_unavailable' as const,
      };
    }
    const startedAtMs = Date.now();
    const sessionId = body.sessionId;
    const switchesThisTurn = body.switchesThisTurn ?? 0;
    const reported = body.modelSourceFailure
      ? completeModelSourceRuntimeAuthFailure?.({ sessionId, ...body.modelSourceFailure }) ?? null : body.classification;
    if (reported === null) {
      return { ok: true as const, result: { status: 'not_applicable' as const, reason: 'no_connected_service_binding' as const } };
    }
    let classification = sanitizeConnectedServiceRuntimeFailureClassification(reported);
    if (!classification) {

      return {
        ok: false as const,
        errorCode: 'connected_service_runtime_auth_invalid_classification' as const,
      };
    }
    if (!isConnectedServiceAccountRecoveryApplicable(classification)) {
      return { ok: true as const, result: { status: 'not_classified' as const } };
    }
    if (admissionDrain.isPublicationQuiescing()) {
      return {
        ok: true as const,
        result: {
          status: 'daemon_lifecycle_unavailable' as const,
          reason: 'recovery_deferred_shutdown' as const,
        },
      };
    }
    const isCurrent = !body.requestedSwitch && classification.kind === 'auth_expired' && classification.groupId === null
      ? prepareAutomaticResumeAdmission?.(sessionId) : undefined;
    let sourceAuthorization: Awaited<ReturnType<NonNullable<
      typeof authorizeConnectedServiceRuntimeAuthFailure
    >>> | undefined;
    try {
      sourceAuthorization = await authorizeConnectedServiceRuntimeAuthFailure?.({ sessionId, classification,
        ...(body.requestedSwitch ? { requestedSwitch: true as const } : {}) });
    } catch (error) {
      logger.warn('[CONTROL SERVER] Connected-service runtime auth source verification unavailable', {
        sessionId,
        serviceId: classification.serviceId,
        error: readSafeDaemonControlErrorDiagnostic(error),
      });

      return {
        ok: false as const,
        errorCode: 'connected_service_runtime_auth_recovery_intake_failed' as const,
      };
    }
    if (sourceAuthorization?.status === 'scoped_access_ended' || sourceAuthorization?.status === 'not_classified'
      || sourceAuthorization?.status === 'account_left') {
      return { ok: true as const, result: sourceAuthorization };
    }
    classification = applyAuthorizedRuntimeAuthFailureSourceBinding(classification, sourceAuthorization);
    let resumePromptMode: SessionUsageLimitRecoveryResumePromptModeV1;
    try {
      resumePromptMode = await (resolveConnectedServiceRuntimeAuthResumePromptMode?.({
        sessionId,
        classification,
        ...(body.resumePromptMode ? { explicit: body.resumePromptMode } : {}),
      }) ?? Promise.resolve(body.resumePromptMode ?? 'standard'));
    } catch (error) {
      // The Agent reports a failed turn once. Whether to continue is read again before anything is sent.
      logger.warn('[CONTROL SERVER] Runtime-auth continuation policy unavailable', {
        sessionId, error: readSafeDaemonControlErrorDiagnostic(error),
      });
      resumePromptMode = body.resumePromptMode ?? 'standard';
    }
    if (isCurrent?.() === false) {
      return { ok: true as const, result: { status: 'recovery_superseded', reason: 'session_stopped' } };
    }
    if (sourceAuthorization?.status === 'authorized') {
      classification = runtimeAuthRecoveryScheduler?.classifyDirectSignInRefusal?.(sessionId, classification) ?? classification;
    }
    const deferToScheduler = sourceAuthorization?.status === 'recovery_superseded'
      && 'adoptedTarget' in sourceAuthorization
      && Boolean(sourceAuthorization.adoptedTarget)
      && Boolean(runtimeAuthRecoveryScheduler?.beginClassifiedFailure);
    if (sourceAuthorization && sourceAuthorization.status !== 'authorized' && !deferToScheduler) {
      const result = await handleConnectedServiceRuntimeAuthFailure({
        sessionId,
        switchesThisTurn,
        ...(body.reportId ? { interruptedOriginId: buildRuntimeAuthRecoveryAttemptId(body.reportId) } : {}),
        resumePromptMode,
        classification,
        sourceAuthorization,
      });
      return {
        ok: true as const,
        result,
        ...(resolveConnectedServiceRuntimeAuthResumePromptMode ? { resumePromptMode } : {}),
      };
    }
    const recoveryKey = {
      sessionId,
      serviceId: classification.serviceId,
      profileId: classification.profileId ?? null,
      groupId: classification.groupId ?? null,
      failingAccessTokenFingerprint: classification.failingAccessTokenFingerprint ?? null,
    };
    const intake = await beginRuntimeAuthRecoveryIntake({
      ...(body.reportId ? { reportId: body.reportId } : {}),
      runtimeAuthRecoveryScheduler,
      sessionId,
      switchesThisTurn,
      classification,
      resumePromptMode,
      ...(deferToScheduler ? { deferToScheduler: true } : {}),
    });
    if (!intake.ok) {
      const diagnostic = readSafeDaemonControlErrorDiagnostic(intake.error);
      logger.warn('[CONTROL SERVER] Connected-service runtime auth recovery intake failed', {
        ...buildConnectedServiceRuntimeAuthSwitchAttemptLogContext({
          sessionId,
          classification,
          handlerFailure: {
            errorCode: 'runtime_auth_recovery_intake_failed',
            errorName: diagnostic.name,
            errorMessage: diagnostic.message,
          },
          routedThroughFsm: false,
          startedAtMs,
          finishedAtMs: Date.now(),
        }),
        kind: classification.kind,
        error: diagnostic,
      });

      return {
        ok: false as const,
        errorCode: 'connected_service_runtime_auth_recovery_intake_failed' as const,
      };
    }
    if (intake.created) {
      resumePromptMode = readRuntimeAuthRecoveryResumePromptMode(intake.recovery);
    }
    const recoveryAttemptId = readRuntimeAuthRecoveryAttemptId(intake.recovery);
    const recoveryReceipt = body.reportId && recoveryAttemptId
      ? {
          reportId: body.reportId,
          attemptId: recoveryAttemptId,
        }
      : null;
    const buildAcceptedResponse = (result: unknown) => ({
      ok: true as const,
      result,
      ...(resolveConnectedServiceRuntimeAuthResumePromptMode ? { resumePromptMode } : {}),
      ...(recoveryReceipt ? { recoveryReceipt } : {}),
    });
    if (intake.created && !isRuntimeAuthRecoveryScheduled(intake.recovery)) {
      return buildAcceptedResponse(intake.recovery);
    }
    if (deferToScheduler) {
      return buildAcceptedResponse(buildRuntimeAuthRecoveryScheduledResult({ classification, recovery: intake.recovery }));
    }
    try {
      const result = await handleConnectedServiceRuntimeAuthFailure({
        sessionId,
        switchesThisTurn,
        interruptedOriginId: recoveryAttemptId ?? buildRuntimeAuthRecoveryKey(recoveryKey),
        resumePromptMode,
        classification,
        ...(sourceAuthorization ? { sourceAuthorization } : {}),
        ...(body.requestedSwitch ? { requestedSwitch: true as const } : {}),
      });
      if (isConnectedServiceRuntimeAuthApplyFailure(result) && runtimeAuthRecoveryScheduler) {
        try {
          const recovery = await runtimeAuthRecoveryScheduler.enqueueApplyFailure({
            ...(body.reportId ? { reportId: body.reportId } : {}),
            ...(recoveryAttemptId ? { expectedAttemptId: recoveryAttemptId } : {}),
            sessionId,
            switchesThisTurn,
            classification,
            result,
          });
          if (isRuntimeAuthRecoveryScheduled(recovery)) {
            return buildAcceptedResponse({
                ...buildRuntimeAuthRecoveryScheduledResult({
                  classification,
                  recovery,
                  originalResult: result,
                }),
            });
          }
        } catch (schedulerError) {
          logger.warn('[CONTROL SERVER] Connected-service runtime auth recovery scheduling failed after apply failure', {
            sessionId,
            error: readSafeDaemonControlErrorDiagnostic(schedulerError),
          });
        }
      }
      await runtimeAuthRecoveryScheduler?.settleResultByKey?.({
        ...recoveryKey,
        ...(recoveryAttemptId ? { expectedAttemptId: recoveryAttemptId } : {}),
        result,
        classificationFailureKind: classification.kind,
        classificationResetsAtMs: classification.resetsAtMs ?? null,
      }).catch((error) => {
        logger.warn('[CONTROL SERVER] Connected-service runtime auth recovery result settlement failed', {
          sessionId,
          error: readSafeDaemonControlErrorDiagnostic(error),
        });
      });
      if (isLocallyCompleteWithoutProof(result)) {
        await runtimeAuthRecoveryScheduler?.markAwaitingProviderOutcomeProofByKey?.({
          ...recoveryKey,
          ...(recoveryAttemptId ? { expectedAttemptId: recoveryAttemptId } : {}),
          result,
        }).catch((error) => {
          logger.warn('[CONTROL SERVER] Connected-service runtime auth recovery proof-wait mark failed after local completion', {
            sessionId,
            error: readSafeDaemonControlErrorDiagnostic(error),
          });
        });
      }
      return buildAcceptedResponse(result);
    } catch (error) {
      const diagnostic = readSafeDaemonControlErrorDiagnostic(error);
      logger.warn('[CONTROL SERVER] Connected-service runtime auth failure handler failed', {
        ...buildConnectedServiceRuntimeAuthSwitchAttemptLogContext({
          sessionId,
          classification,
          handlerFailure: {
            errorCode: 'unexpected_error',
            errorName: diagnostic.name,
            errorMessage: diagnostic.message,
          },
          routedThroughFsm: false,
          startedAtMs,
          finishedAtMs: Date.now(),
        }),
        kind: classification.kind,
        error: diagnostic,
      });
      if (runtimeAuthRecoveryScheduler) {
        try {
          const recovery = await runtimeAuthRecoveryScheduler.enqueueHandlerFailure({
            ...(body.reportId ? { reportId: body.reportId } : {}),
            ...(recoveryAttemptId ? { expectedAttemptId: recoveryAttemptId } : {}),
            sessionId,
            switchesThisTurn,
            classification,
            error,
          });
          if (isRuntimeAuthRecoveryScheduled(recovery)) {
            return buildAcceptedResponse({
                ...buildRuntimeAuthRecoveryScheduledResult({
                  classification,
                  recovery,
                }),
            });
          }
        } catch (schedulerError) {
          logger.warn('[CONTROL SERVER] Connected-service runtime auth recovery scheduling failed after handler failure', {
            sessionId,
            error: readSafeDaemonControlErrorDiagnostic(schedulerError),
          });
        }
      }
      return buildAcceptedResponse({
          status: 'recovery_handler_failed' as const,
          errorCode: 'unexpected_error' as const,
      });
    }
      },
    });
  };

  typed.post('/connected-service-runtime-auth/failure', {
    schema: {
      body: z.object({
        reportId: z.optional(z.string().check(z.minLength(1), z.maxLength(256))),
        originDaemonExecutionGenerationV1: z.optional(z.string().check(z.minLength(1), z.maxLength(256))),
        sessionId: z.string().check(z.minLength(1)),
        switchesThisTurn: z.optional(z.number().check(z.int(), z.nonnegative())),
        resumePromptMode: z.optional(SessionUsageLimitRecoveryResumePromptModeV1Schema),
        requestedSwitch: z.optional(z.literal(true)),
        modelSourceFailure: z.optional(z.object({ runtimeIssueFingerprint: z.string().check(z.minLength(1)) })),
        classification: z.optional(z.looseObject({
          kind: ConnectedServiceRuntimeAuthFailureKindSchema,
          serviceId: z.string().check(z.minLength(1)),
          profileId: z.nullable(z.string()),
          groupId: z.nullable(z.string()),
          resetsAtMs: z.nullable(z.number()),
          planType: z.nullable(z.string()),
          rateLimits: z.nullable(z.unknown()),
          source: z.enum(['structured_provider_error', 'stable_provider_message', 'provider_runtime_marker']),
        })),
      }),
      response: {
        200: z.object({
          ok: z.literal(true),
          result: z.unknown(),
          resumePromptMode: z.optional(SessionUsageLimitRecoveryResumePromptModeV1Schema),
          recoveryReceipt: z.optional(z.object({
            reportId: z.string().check(z.minLength(1), z.maxLength(256)),
            attemptId: z.string().check(z.minLength(1), z.maxLength(256)),
          })),
        }),
        401: authSchema401,
        400: z.object({
          ok: z.literal(false),
          errorCode: z.literal('connected_service_runtime_auth_invalid_classification'),
        }),
        501: z.object({
          ok: z.literal(false),
          errorCode: z.literal('connected_service_runtime_auth_handler_unavailable'),
        }),
        503: z.object({
          ok: z.literal(false),
          errorCode: z.literal('connected_service_runtime_auth_recovery_intake_failed'),
        }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    const result = await intakeRuntimeAuthFailureReport(request.body);
    if (!result.ok) reply.code(result.errorCode === 'connected_service_runtime_auth_invalid_classification'
      ? 400 : result.errorCode === 'connected_service_runtime_auth_handler_unavailable' ? 501 : 503);
    return result;
  });

  typed.post('/connected-service-turn-lifecycle', {
    schema: {
      body: ConnectedServiceTurnLifecycleRequestBodySchema,
      response: {
        200: z.object({
          ok: z.literal(true),
          result: ConnectedServiceTurnLifecycleResultSchema,
        }),
        401: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema,
        501: z.object({
          ok: z.literal(false),
          errorCode: z.literal('connected_service_turn_lifecycle_handler_unavailable'),
        }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    const releasesInput = request.body.event === 'prompt_or_steer';
    if (releasesInput ? isDaemonQuiescing() : admissionDrain.isPublicationQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!handleConnectedServiceTurnLifecycle) {
      reply.code(501);
      return {
        ok: false as const,
        errorCode: 'connected_service_turn_lifecycle_handler_unavailable' as const,
      };
    }
    const result = await handleConnectedServiceTurnLifecycle({
      sessionId: request.body.sessionId,
      ...(request.body.turnId ? { turnId: request.body.turnId } : {}),
      event: request.body.event,
      ...(request.body.terminalStatus ? { terminalStatus: request.body.terminalStatus } : {}),
      ...(request.body.providerAnswered ? { providerAnswered: true } : {}),
      ...(request.body.connectedServiceSelectionsEnvRaw
        ? { connectedServiceSelectionsEnvRaw: request.body.connectedServiceSelectionsEnvRaw }
        : {}),
      ...(request.body.requestedAction
        ? { requestedAction: request.body.requestedAction }
        : {}),
      ...(request.body.activeTurnId !== undefined
        ? { activeTurnId: request.body.activeTurnId }
        : {}),
    });
    return { ok: true as const, result };
  });

  typed.post('/connected-service-usage-limit/wait-resume-cancel', {
    schema: {
      body: z.object({
        sessionId: z.string().check(z.minLength(1)),
        attemptId: z.string().check(z.trim(), z.minLength(1)),
      }),
      response: {
        200: z.object({ ok: z.literal(true), result: z.unknown() }),
        401: authSchema401,
        501: z.object({
          ok: z.literal(false),
          errorCode: z.literal('connected_service_usage_limit_wait_resume_cancel_handler_unavailable'),
        }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (!handleConnectedServiceUsageLimitWaitResumeCancel) {
      reply.code(501);
      return {
        ok: false as const,
        errorCode: 'connected_service_usage_limit_wait_resume_cancel_handler_unavailable' as const,
      };
    }
    return {
      ok: true as const,
      result: await handleConnectedServiceUsageLimitWaitResumeCancel(request.body),
    };
  });

  typed.post('/connected-service-quota-recovery-credit/consume', {
    schema: {
      body: ConnectedServiceQuotaRecoveryCreditConsumeRequestV1Schema,
      response: {
        200: z.object({
          ok: z.literal(true),
          result: z.unknown(),
        }),
        401: authSchema401,
        503: z.object({
          ok: z.literal(false),
          errorCode: DaemonAdmissionRefusalCodeSchema,
        }),
        501: z.object({
          ok: z.literal(false),
          errorCode: z.literal('connected_service_quota_recovery_credit_handler_unavailable'),
        }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!handleConnectedServiceQuotaRecoveryCreditConsume) {
      reply.code(501);
      return {
        ok: false as const,
        errorCode: 'connected_service_quota_recovery_credit_handler_unavailable' as const,
      };
    }
    const result = await handleConnectedServiceQuotaRecoveryCreditConsume({
      serviceId: request.body.serviceId,
      profileId: request.body.profileId,
      idempotencyKey: request.body.idempotencyKey,
      ...(request.body.providerCreditId ? { providerCreditId: request.body.providerCreditId } : {}),
    });
    return { ok: true as const, result };
  });

	  typed.post('/provider-account-usage-snapshot', {
    schema: {
      body: z.object({
        sessionId: z.string().check(z.trim(), z.minLength(1)),
        snapshot: ProviderAccountUsageSnapshotV1Schema,
        source: z.optional(ConnectedServiceUsageSourceV1Schema),
        deriveCredentialFingerprintFromSource: z.optional(z.literal(true)),
        credentialFingerprint: z.optional(z.nullable(z.string().check(z.regex(/^sha256:[a-f0-9]{8}$/u)))),
        sourceProviderAccountId: z.optional(z.string().check(z.trim(), z.minLength(1))),
        policyDisposition: z.optional(z.literal('evidence_only')),
      }),
      response: {
        200: z.object({
          ok: z.literal(true),
          result: z.unknown(),
        }),
        401: authSchema401,
        503: z.union([
          daemonAdmissionRefusedRouteResponseSchema,
          z.object({
            ok: z.literal(false),
            errorCode: z.literal('provider_account_usage_snapshot_intake_failed'),
          }),
        ]),
        501: z.object({
          ok: z.literal(false),
          errorCode: z.literal('provider_account_usage_snapshot_handler_unavailable'),
        }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (admissionDrain.isPublicationQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!handleProviderAccountUsageSnapshot) {
      reply.code(501);
      return {
        ok: false as const,
        errorCode: 'provider_account_usage_snapshot_handler_unavailable' as const,
      };
    }
    try {
      const result = await handleProviderAccountUsageSnapshot({
        sessionId: request.body.sessionId,
        snapshot: request.body.snapshot,
        ...(request.body.source ? { source: request.body.source } : {}),
        ...(request.body.deriveCredentialFingerprintFromSource
          ? { deriveCredentialFingerprintFromSource: true as const }
          : {}),
        ...(request.body.credentialFingerprint !== undefined ? { credentialFingerprint: request.body.credentialFingerprint } : {}),
        ...(request.body.sourceProviderAccountId ? { sourceProviderAccountId: request.body.sourceProviderAccountId } : {}),
        ...(request.body.policyDisposition ? { policyDisposition: request.body.policyDisposition } : {}),
      });
      if (!isProviderAccountUsageSnapshotIntakeAccepted(result)) {
        logger.warn('[CONTROL SERVER] Provider account usage snapshot canonical intake failed', {
          sessionId: request.body.sessionId,
          observation: result,
        });
        reply.code(503);
        return {
          ok: false as const,
          errorCode: 'provider_account_usage_snapshot_intake_failed' as const,
        };
      }
      return { ok: true as const, result };
    } catch (error) {
      logger.warn('[CONTROL SERVER] Provider account usage snapshot canonical intake failed', {
        sessionId: request.body.sessionId,
        error: readSafeDaemonControlErrorDiagnostic(error),
      });
      reply.code(503);
      return {
        ok: false as const,
        errorCode: 'provider_account_usage_snapshot_intake_failed' as const,
      };
    }
	  });

	  typed.post('/provider-account-usage-adoption', {
	    schema: {
	      body: z.object({
	        sessionId: z.string().check(z.trim(), z.minLength(1)),
	        adoption: ProviderAccountUsageAdoptionV1Schema,
	      }),
	      response: {
	        200: z.object({
	          ok: z.literal(true),
	          result: z.unknown(),
	        }),
        401: authSchema401,
        503: z.object({
          ok: z.literal(false),
          errorCode: z.union([
            DaemonAdmissionRefusalCodeSchema,
            z.literal('provider_account_usage_adoption_intake_failed'),
          ]),
        }),
        501: z.object({
          ok: z.literal(false),
          errorCode: z.literal('provider_account_usage_adoption_handler_unavailable'),
        }),
	      },
	    },
	    preHandler: requireAuth,
	  }, async (request, reply) => {
        if (admissionDrain.isPublicationQuiescing()) {
          reply.code(503);
          return daemonAdmissionRefusedResponse();
        }
	    if (!handleProviderAccountUsageAdoption) {
	      reply.code(501);
	      return {
	        ok: false as const,
	        errorCode: 'provider_account_usage_adoption_handler_unavailable' as const,
	      };
	    }
      try {
        const result = await handleProviderAccountUsageAdoption({
          sessionId: request.body.sessionId,
          adoption: request.body.adoption,
        });
        if (!isProviderAccountUsageAdoptionIntakeAccepted(result)) {
          throw new Error('provider_account_usage_adoption_canonical_custody_unavailable');
        }
        return { ok: true as const, result };
      } catch (error) {
        logger.warn('[CONTROL SERVER] Provider account usage adoption canonical intake failed', {
          sessionId: request.body.sessionId,
          error: readSafeDaemonControlErrorDiagnostic(error),
        });
        reply.code(503);
        return {
          ok: false as const,
          errorCode: 'provider_account_usage_adoption_intake_failed' as const,
        };
      }
	  });

  // Execution-run connected-services bridge: the RUNNER (which spawns run backends in-process)
  // asks the daemon — the sole connected-services owner — to resolve + materialize the selected
  // auth for a RUN-scoped materialization key and register the run PID as a runtime-registry
  // target. Gated by the SCOPED run-materialize capability token (master token rejected).
  typed.post(CONNECTED_SERVICE_RUN_MATERIALIZE_PATH, {
    serializerCompiler: serializeProjectedResponse,
    schema: {
      body: ConnectedServiceRunMaterializeRequestSchema,
      response: {
        200: ConnectedServiceRunMaterializeSuccessResponseSchema,
        401: authSchema401,
        403: ConnectedServiceRunMaterializationFailureResponseSchema,
        501: z.object({
          ok: z.literal(false),
          errorCode: z.literal(CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES.unavailable),
        }),
      },
    },
    preHandler: requireRunMaterializeAuth,
  }, async (request, reply) => {
    if (!materializeConnectedServicesForExecutionRun) {
      reply.code(501);
      return {
        ok: false as const,
        errorCode: CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES.unavailable,
      };
    }
    const lifetime = createDaemonControlRequestLifetime(request, reply);
    try {
      const result = await materializeConnectedServicesForExecutionRun(request.body, lifetime.signal);
      if (!result.ok) {
        reply.code(403);
        return {
          ok: false as const,
          errorCode: result.errorCode,
          ...('modelId' in result && result.modelId ? { modelId: result.modelId } : {}),
          ...(result.errorMessage ? { errorMessage: result.errorMessage } : {}),
          ...(result.uxDiagnostic ? { uxDiagnostic: result.uxDiagnostic } : {}),
          ...(result.failureCause ? { failureCause: result.failureCause } : {}),
        };
      }
      const { ok, unsetEnvKeys, producedConnectedAccountPurposes, secretValues, ...materialization } = result;
      return {
        ok,
        result: {
          ...materialization,
          ...(producedConnectedAccountPurposes ? { producedConnectedAccountPurposes: [...producedConnectedAccountPurposes] } : {}),
          ...(secretValues ? { secretValues: [...secretValues] } : {}),
          ...(unsetEnvKeys ? { unsetEnvKeys: [...unsetEnvKeys] } : {}),
        },
      };
    } finally {
      // Keep materialization cancellation live through response delivery.
      // Write completion ends this transport's cancellation lifetime; it does
      // not establish runner receipt. An interrupted write aborts the exact entry.
      const disposeLifetime = () => {
        lifetime.dispose();
        reply.raw.removeListener('finish', disposeLifetime);
        reply.raw.removeListener('close', disposeLifetime);
      };
      if (reply.raw.writableFinished || reply.raw.destroyed) disposeLifetime();
      else {
        reply.raw.once('finish', disposeLifetime);
        reply.raw.once('close', disposeLifetime);
      }
    }
  });

  typed.post(CONNECTED_SERVICE_RUN_REFRESH_RUNTIME_AUTH_PATH, {
    schema: {
      body: ConnectedServiceRunRuntimeAuthRefreshRequestSchema,
      response: {
        200: z.strictObject({ ok: z.literal(true), result: ConnectedServiceDaemonAuthBridgeRefreshResultSchema }),
        401: authSchema401,
      },
    },
    preHandler: requireRunMaterializeAuth,
  }, async (request) => {
    const result = admissionDrain.isPublicationQuiescing()
      ? { status: 'unavailable' as const, reason: daemonAdmissionRefusal().errorCode }
      : refreshConnectedServiceRuntimeAuthForExecutionRun
        ? await refreshConnectedServiceRuntimeAuthForExecutionRun(request.body)
        : { status: 'unavailable' as const, reason: 'connected_service_daemon_auth_bridge_unavailable' };
    return { ok: true as const, result };
  });

  typed.post(CONNECTED_SERVICE_RUN_REJECTED_START_PATH, {
    serializerCompiler: serializeProjectedResponse,
    schema: {
      body: ConnectedServiceRunRejectedStartRequestSchema,
      response: { 200: ConnectedServiceRunRejectedStartResultSchema, 401: authSchema401 },
    },
    preHandler: requireRunMaterializeAuth,
  }, async (request) => {
    if (!recoverConnectedServicesRejectedStartForExecutionRun) {
      return { ok: false as const, errorCode: CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES.unavailable };
    }
    return await recoverConnectedServicesRejectedStartForExecutionRun(request.body);
  });

  typed.post(CONNECTED_SERVICE_RUN_RECOVER_RUNTIME_FAILURE_PATH, {
    schema: { body: ConnectedServiceRunRuntimeFailureRecoveryRequestSchema,
      response: { 200: ConnectedServiceRunRuntimeFailureRecoveryResultSchema, 401: authSchema401 } },
    preHandler: requireRunMaterializeAuth,
  }, async (request, reply) => {
    if (admissionDrain.isPublicationQuiescing() || !recoverConnectedServiceRuntimeFailureForExecutionRun) {
      return { status: 'failed' as const, reason: 'runtime_recovery_unavailable' };
    }
    const lifetime = createDaemonControlRequestLifetime(request, reply);
    try {
      if (!request.headers.accept?.split(',').some(value => value.trim() === 'application/x-ndjson')) {
        return await recoverConnectedServiceRuntimeFailureForExecutionRun(request.body, lifetime.signal);
      }
      reply.hijack();
      reply.raw.writeHead(200, { 'content-type': 'application/x-ndjson' });
      const writeFrame = (frame: ConnectedServiceRunRuntimeFailureRecoveryFrame) => {
        reply.raw.write(`${JSON.stringify(frame)}\n`);
      };
      try {
        const result = await recoverConnectedServiceRuntimeFailureForExecutionRun(request.body, lifetime.signal,
          recovery => { writeFrame({ type: 'waiting', recovery }); });
        writeFrame({ type: 'result', result });
      } catch {
        writeFrame({ type: 'result', result: { status: 'failed', reason: 'runtime_recovery_unavailable' } });
      }
      reply.raw.end();
      return reply;
    }
    finally { lifetime.dispose(); }
  });

  typed.post(CONNECTED_SERVICE_RUN_RUNTIME_TURN_COMPLETED_PATH, {
    schema: { body: ConnectedServiceRunRuntimeTurnCompletedRequestSchema,
      response: { 200: ConnectedServiceRunRuntimeTurnCompletedResultSchema, 401: authSchema401 } },
    preHandler: requireRunMaterializeAuth,
  }, async (request) => {
    return admissionDrain.isPublicationQuiescing() || !completeConnectedServiceRuntimeTurnForExecutionRun
      ? { ok: true as const, accepted: false }
      : await completeConnectedServiceRuntimeTurnForExecutionRun(request.body);
  });

  typed.post(CONNECTED_SERVICE_RUN_GENERATION_CURRENT_PATH, {
    schema: {
      body: ConnectedServiceRunGenerationCurrentRequestSchema,
      response: {
        200: ConnectedServiceRunGenerationCurrentResultSchema,
        401: authSchema401,
      },
    },
    preHandler: requireRunMaterializeAuth,
  }, async (request) => {
    if (!checkConnectedServicesGenerationForExecutionRun) {
      return { ok: true as const, current: false };
    }
    return await checkConnectedServicesGenerationForExecutionRun(request.body);
  });

  // Execution-run release: unregister the run from the canonical runtime registry and run retained
  // materialization cleanup. A failed cleanup retains exact custody for a later
  // release or runner exit; unavailable wiring cannot report successful cleanup.
  typed.post(CONNECTED_SERVICE_RUN_RELEASE_PATH, {
    schema: {
      body: ConnectedServiceRunReleaseRequestSchema,
      response: {
        200: ConnectedServiceRunReleaseResultSchema,
        401: authSchema401,
      },
    },
    preHandler: requireRunMaterializeAuth,
  }, async (request) => {
    if (!releaseConnectedServicesForExecutionRun) {
      return { ok: false as const, errorCode: 'connected_service_run_cleanup_unavailable' as const };
    }
    return await releaseConnectedServicesForExecutionRun(request.body);
  });

  // List all tracked sessions
  typed.post('/list', {
    schema: {
      response: {
        200: z.object({
          children: z.array(z.object({
            startedBy: z.string(),
            happySessionId: z.string(),
            pid: z.number()
          }))
        }),
        401: authSchema401,
      }
    },
    preHandler: requireAuth,
  }, async () => {
    const children = getChildren();
    logger.debug(`[CONTROL SERVER] Listing ${children.length} sessions`);
    return { 
      children: children
        .filter(child => child.happySessionId !== undefined)
        .map(child => ({
          startedBy: child.startedBy,
          happySessionId: child.happySessionId!,
          pid: child.pid
        }))
    }
  });

  typed.post('/local-services/inventory/snapshot', {
    schema: {
      response: {
        200: z.object({ ok: z.literal(true), snapshot: z.unknown() }),
        401: authSchema401,
        501: z.object({ ok: z.literal(false), errorCode: z.literal('local_services_inventory_unavailable') }),
      },
    },
    preHandler: requireAuth,
  }, async (_request, reply) => {
    if (!localServicesInventory) {
      reply.code(501);
      return { ok: false as const, errorCode: 'local_services_inventory_unavailable' as const };
    }
    return { ok: true as const, snapshot: await localServicesInventory.getSnapshot() };
  });

  typed.post('/local-services/inventory/refresh', {
    schema: {
      response: {
        200: z.object({ ok: z.literal(true), snapshot: z.unknown() }),
        401: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema,
        501: z.object({ ok: z.literal(false), errorCode: z.literal('local_services_inventory_unavailable') }),
      },
    },
    preHandler: requireAuth,
  }, async (_request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!localServicesInventory) {
      reply.code(501);
      return { ok: false as const, errorCode: 'local_services_inventory_unavailable' as const };
    }
    return { ok: true as const, snapshot: await localServicesInventory.refreshSnapshot() };
  });

  typed.post('/local-services/inventory/labels/patch', {
    schema: {
      body: z.object({
        inventoryId: z.string().check(z.trim(), z.minLength(1)),
        label: z.object({ text: z.string().check(z.trim(), z.minLength(1), z.maxLength(200)) }),
        source: z._default(z.optional(z.enum(['user', 'plugin'])), 'user'),
      }),
      response: {
        200: z.object({ ok: z.literal(true) }),
        401: authSchema401,
        404: z.object({ ok: z.literal(false), reason: z.literal('unknown_inventory_entry') }),
        503: daemonAdmissionRefusedRouteResponseSchema,
        501: z.object({ ok: z.literal(false), errorCode: z.literal('local_services_inventory_unavailable') }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!localServicesInventory) {
      reply.code(501);
      return { ok: false as const, errorCode: 'local_services_inventory_unavailable' as const };
    }
    const result = await localServicesInventory.patchLabel({
      inventoryId: request.body.inventoryId,
      label: request.body.label,
      source: request.body.source,
      now: Date.now(),
    });
    if (!result.ok) {
      reply.code(404);
    }
    return result;
  });

  typed.post('/local-services/preview/snapshot', {
    serializerCompiler: serializeProjectedResponse,
    schema: {
      response: {
        200: z.object({ ok: z.literal(true), snapshot: LocalServicePreviewSnapshotV1Schema }),
        401: authSchema401,
        501: z.object({ ok: z.literal(false), errorCode: z.literal('local_services_preview_unavailable') }),
      },
    },
    preHandler: requireAuth,
  }, async (_request, reply) => {
    if (!localServicesPreview) {
      reply.code(501);
      return { ok: false as const, errorCode: 'local_services_preview_unavailable' as const };
    }
    return { ok: true as const, snapshot: await localServicesPreview.getSnapshot() };
  });

  typed.post('/local-services/public-preview/status', {
    schema: {
      body: DaemonLocalServicePublicPreviewStatusRequestV1Schema,
      response: {
        200: z.object({ ok: z.literal(true), snapshot: LocalServicePublicPreviewSnapshotV1Schema }),
        401: authSchema401,
        501: z.object({ ok: z.literal(false), errorCode: z.literal('local_services_public_preview_unavailable') }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (!localServicesPublicPreview) {
      reply.code(501);
      return { ok: false as const, errorCode: 'local_services_public_preview_unavailable' as const };
    }
    return { ok: true as const, snapshot: await localServicesPublicPreview.getStatus(request.body) };
  });

  typed.post('/local-services/launcher/snapshot', {
    schema: {
      response: {
        200: z.object({ ok: z.literal(true), snapshot: LocalServiceLauncherSnapshotV1Schema }),
        401: authSchema401,
        501: z.object({ ok: z.literal(false), errorCode: z.literal('local_services_launcher_unavailable') }),
      },
    },
    preHandler: requireAuth,
  }, async (_request, reply) => {
    if (!localServicesLauncher) {
      reply.code(501);
      return { ok: false as const, errorCode: 'local_services_launcher_unavailable' as const };
    }
    return { ok: true as const, snapshot: await localServicesLauncher.getSnapshot() };
  });

  typed.post('/devices/simulator/preview/snapshot', {
    schema: {
      response: {
        200: z.object({ ok: z.literal(true), snapshot: SimulatorPreviewSnapshotV1Schema }),
        401: authSchema401,
        501: z.object({ ok: z.literal(false), errorCode: z.literal('simulator_preview_unavailable') }),
      },
    },
    preHandler: requireAuth,
  }, async (_request, reply) => {
    const simulatorPreview = resolveSimulatorPreview?.();
    if (!simulatorPreview) {
      reply.code(501);
      return { ok: false as const, errorCode: 'simulator_preview_unavailable' as const };
    }
    return { ok: true as const, snapshot: await simulatorPreview.getSnapshot() };
  });

  typed.post('/devices/simulator/preview/action', {
    schema: {
      body: DaemonSimulatorPreviewActionRequestV1Schema,
      response: {
        200: z.object({ ok: z.literal(true), result: SimulatorPreviewActionResultV1Schema }),
        401: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema,
        501: z.object({ ok: z.literal(false), errorCode: z.literal('simulator_preview_unavailable') }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    const simulatorPreview = resolveSimulatorPreview?.();
    if (!simulatorPreview) {
      reply.code(501);
      return { ok: false as const, errorCode: 'simulator_preview_unavailable' as const };
    }
    return { ok: true as const, result: await simulatorPreview.dispatchAction(request.body.event) };
  });

  typed.post('/local-services/actions/execute', {
    serializerCompiler: serializeProjectedResponse,
    schema: {
      body: LocalServiceActionRequestV1Schema,
      response: {
        200: z.object({ ok: z.literal(true), result: LocalServiceActionResultV1Schema }),
        401: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema,
        501: z.object({ ok: z.literal(false), errorCode: z.literal('local_services_actions_unavailable') }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!localServicesActions) {
      reply.code(501);
      return { ok: false as const, errorCode: 'local_services_actions_unavailable' as const };
    }
    return { ok: true as const, result: await localServicesActions.execute(request.body) };
  });

  typed.post(AGENT_RUNTIME_DAEMON_SERVICES_PATH, {
    serializerCompiler: serializeProjectedResponse,
    schema: {
      body: AgentRuntimeDaemonServiceRequestV1Schema,
      response: {
        200: AgentRuntimeDaemonServiceResponseV1Schema,
        401: authSchema401,
        403: AgentRuntimeDaemonServiceResponseV1Schema,
        501: AgentRuntimeDaemonServiceResponseV1Schema,
        503: z.union([
          daemonAdmissionRefusedRouteResponseSchema,
          AgentRuntimeDaemonServiceResponseV1Schema,
        ]),
      },
    },
  }, async (request, reply) => {
    const rawCapability =
      request.headers['x-happier-daemon-token'];
    const providedCapability =
      typeof rawCapability === 'string'
        ? rawCapability.trim()
        : Array.isArray(rawCapability)
          ? rawCapability[0]?.trim() ?? ''
          : '';
    if (!providedCapability) {
      reply.code(401);
      return { success: false as const, error: 'Unauthorized' };
    }
    const requestLifetime = createDaemonControlRequestLifetime(request, reply);
    try {
    const serviceSessions = getChildren();
    const authorizedTracked = constantTimeEqualUtf8(
      providedCapability,
      request.body.context.token,
    )
      ? findAgentRuntimeDaemonServiceAuthorizedSession(
        request.body,
        serviceSessions,
        providedCapability,
      )
      : null;
    const trackedAuthority = authorizedTracked
      ? await requestLifetime.run(() => resolveTrackedAgentRuntimeDaemonServiceAuthority(
        authorizedTracked,
        request.body.context.sessionId,
      ))
      : null;
    requestLifetime.signal.throwIfAborted();
    const tracked = trackedAuthority?.tracked ?? null;
    const canonicalTrackedSubjectExists =
      serviceSessions.some((candidate) =>
        candidate.happySessionId
          === request.body.context.sessionId
      );
    const foregroundSubject = tracked
      ? null
      : canonicalTrackedSubjectExists
        ? null
        : foregroundAgentRuntimeAdmission
          ?.authorizeDaemonServiceRequest({
            request: request.body,
            providedCapability,
          }) ?? null;
    if (!trackedAuthority && !foregroundSubject) {
      reply.code(403);
      return {
        ok: false as const,
        error: {
          code:
            'agent_runtime_daemon_service_forbidden',
          message:
            'Agent runtime daemon service request is forbidden',
        },
      };
    }
    if (
      request.body.operation.kind === 'session.open.attest'
      && !trackedAuthority
    ) {
      reply.code(403);
      return {
        ok: false as const,
        error: {
          code:
            'agent_runtime_daemon_service_session_open_attestation_forbidden',
          message:
            'Runner Agent session-open attestation requires tracked marker custody',
        },
      };
    }
    const releasesNewWork = request.body.operation.kind === 'turn.admission.authorize'
      || request.body.operation.kind === 'native_realtime.input.admit'
      || request.body.operation.kind === 'execution_run.snapshot.acquire_v1'
      || request.body.operation.kind === 'mcp.request_auth.open'
      || request.body.operation.kind === 'mcp.plugin.prepare'
      || request.body.operation.kind === 'mcp.plugin.materialize'
      || request.body.operation.kind === 'mcp.plugin.discover'
      || request.body.operation.kind === 'session.input.admit'
      || request.body.operation.kind === 'managed_server.supervision.authorize';
    // A message whose preparation arrives during a replacement waits like its turn. Nothing of it has started.
    const preparesTurn = !request.body.context.executionRunSnapshotId && isTurnPreparationOperation(request.body.operation);
    if (request.body.operation.kind !== 'native_realtime.input.retire'
      && (releasesNewWork || preparesTurn ? admissionDrain.isFinalShutdown() : admissionDrain.isPublicationQuiescing())) {
      reply.code(503);
      const refusal = daemonAdmissionRefusal();
      return admissionDrain.isFinalShutdown() ? daemonAdmissionRefusedResponse() : {
        ok: false as const,
        error: { code: refusal.errorCode, message: refusal.error },
      };
    }
    if (!agentRuntimeDaemonServices) {
      reply.code(501);
      return {
        ok: false as const,
        error: {
          code:
            'agent_runtime_daemon_service_unavailable',
          message:
            'Agent runtime daemon service is unavailable',
        },
      };
    }
    const operationWitness =
      request.body.operation.kind === 'managed_server.endpoint.resolve'
      || request.body.operation.kind === 'action.execute'
        ? request.body.operation.witness
        : null;
    const childAction = request.body.operation.kind === 'action.execute' && request.body.operation.executionRun
      ? request.body.operation : null;
    let childActionAuthorized = false;
    let childActionInvocation: Parameters<AgentRuntimeDaemonServiceRoutes['dispatch']>[1]['actionInvocation'];
    const authorizeChild = agentRuntimeDaemonServices.authorizeExecutionRunAction;
    if (childAction && trackedAuthority && authorizeChild) {
      try {
        const admission = await requestLifetime.run(() => authorizeChild(childAction, {
          sessionId: request.body.context.sessionId, trackedSession: trackedAuthority.tracked, signal: requestLifetime.signal,
        }));
        childActionAuthorized = Boolean(admission);
        childActionInvocation = typeof admission === 'object' ? admission.actionInvocation : undefined;
      } catch (error) {
        requestLifetime.signal.throwIfAborted();
        // A refusal status would reach the runner as a generic transport miss.
        return { ok: false as const, error: {
          code: isPluginError(error) ? error.code : 'agent_runtime_daemon_service_unavailable',
          message: isPluginError(error) ? error.message : 'The Run behind this Action could not be verified',
          failureCause: projectActionFailureCauseV1(error, 'execution_run.action.admission'),
        } };
      }
      requestLifetime.signal.throwIfAborted();
    }
    const turnWitnessIsCurrent = (
      subject: ForegroundDaemonServiceSubject | null = foregroundSubject,
    ): boolean => {
      if (!operationWitness) return true;
      const witness = operationWitness;
      if (witness.agentStartCaller
        && witness.agentStartCaller.sessionId !== request.body.context.sessionId) {
        return false;
      }
      if (childAction) return !witness.nativeRealtimeAdmission && childActionAuthorized;
      const foregroundAdmission =
        subject?.readAdmission() ?? null;
      const trackedWitnessAuthorized = trackedAuthority
        ? authorizeTrackedRunnerAgentDaemonServiceOperation({
          tracked: trackedAuthority.tracked,
          sessionId: request.body.context.sessionId,
          runner: trackedAuthority.runner,
          retainedAgent: trackedAuthority.retainedAgent,
          witness,
          allowIdleCurrentGeneration: false,
        })
        : false;
      const foregroundWitnessAuthorized = witness.nativeRealtimeAdmission
        ? nativeRealtimeInputWitnessMatchesV1(subject?.readNativeRealtimeAdmission(), witness, request.body.context.sessionId)
        : Boolean(foregroundAdmission
        && foregroundAdmission.turnId
          === witness.turnId
        && foregroundAdmission.inputId
          === witness.inputId
        && foregroundAdmission.userMessageSeq
          === witness.userMessageSeq
        && foregroundAdmission.userMessageSeqs.length
          === witness.userMessageSeqs.length
        && foregroundAdmission.userMessageSeqs.every(
          (sequence, index) =>
            sequence
              === witness.userMessageSeqs[index],
        ),
      );
      return trackedAuthority
        ? trackedWitnessAuthorized
        : foregroundWitnessAuthorized;
    };
    if (!turnWitnessIsCurrent()) {
      reply.code(403);
      return {
        ok: false as const,
        error: {
          code:
            'agent_runtime_daemon_service_turn_forbidden',
          message:
            'Agent runtime daemon service turn witness is forbidden',
        },
      };
    }
    const trackedAuthorityAtDispatch = trackedAuthority;
    const trackedAuthorityRemainsCurrent = async (): Promise<boolean> => {
      requestLifetime.signal.throwIfAborted();
      if (!trackedAuthorityAtDispatch) return true;
      const current = trackedAuthorityAtDispatch.tracked;
      if (
        current.agentRuntimeRunnerRestartDisposition
          === 'runner_authority_unavailable'
        || !getChildren().some(
          (candidate) => candidate === current,
        )
      ) {
        return false;
      }
      return trackedAgentRuntimeDaemonServiceAuthorityRemainsCurrent(trackedAuthorityAtDispatch, request.body.context.sessionId);
    };
    const isCurrent = async (): Promise<boolean> => {
      requestLifetime.signal.throwIfAborted();
      // The exact turn witness admitted this Action above. Native completion
      // may precede a slow MCP result; it does not revoke an accepted effect.
      // Runner replacement, source retirement and request cancellation still
      // own its lifetime, and a new request still needs a live turn witness.
      const acceptedAction = request.body.operation.kind === 'action.execute'
        && !request.body.operation.witness.nativeRealtimeAdmission;
      if (trackedAuthorityAtDispatch) {
        return await trackedAuthorityRemainsCurrent() && (acceptedAction || turnWitnessIsCurrent());
      }
      if (getChildren().some((candidate) => candidate.happySessionId === request.body.context.sessionId)) {
        return false;
      }
      const current = foregroundAgentRuntimeAdmission?.authorizeDaemonServiceRequest({
        request: request.body,
        providedCapability,
      }) ?? null;
      return Boolean(
        foregroundSubject
        && current
        && current.capabilityDigest === foregroundSubject.capabilityDigest
        && isDeepStrictEqual(current.runner, foregroundSubject.runner)
        && isDeepStrictEqual(current.retainedAgent, foregroundSubject.retainedAgent)
        && isDeepStrictEqual(current.invocationContext, foregroundSubject.invocationContext)
        && (acceptedAction || turnWitnessIsCurrent(current)),
      );
    };
    const admissionCustodyUnavailable = () => {
      reply.code(503);
      return {
        ok: false as const,
        error: {
          code:
            'agent_runtime_daemon_service_admission_custody_unavailable',
          message:
            'Agent runtime daemon service admission custody is unavailable',
        },
      };
    };
    let result: AgentRuntimeDaemonServiceResponseV1;
    try {
    if (request.body.operation.kind === 'turn.admission.authorize'
      && request.body.operation.witness.nativeRealtimeAdmission) {
      reply.code(403);
      return { ok: false as const, error: { code: 'agent_runtime_daemon_service_turn_forbidden',
        message: 'Native input is not a Queue turn admission' } };
    }
    // New native input uses the same incumbent drain lifetime as ordinary admission.
    while (releasesNewWork ? isDaemonQuiescing() : preparesTurn && admissionDrain.isPublicationQuiescing()) {
      try {
        await waitForDaemonAdmission(admissionDrain, requestLifetime.signal);
      } catch (error) {
        if (!admissionDrain.isFinalShutdown()) throw error;
        reply.code(503);
        return daemonAdmissionRefusedResponse();
      }
      requestLifetime.signal.throwIfAborted();
      if (!await isCurrent()) {
        reply.code(403);
        return { ok: false as const, error: { code: 'agent_runtime_daemon_service_forbidden',
          message: 'Agent runtime daemon service request is forbidden' } };
      }
    }
    const nativeOperation = request.body.operation;
    if (nativeOperation.kind === 'native_realtime.input.admit' || nativeOperation.kind === 'native_realtime.input.retire') {
      if (!await isCurrent()) return admissionCustodyUnavailable();
      requestLifetime.signal.throwIfAborted();
      const admission = nativeOperation.admission;
      if (trackedAuthority) {
        const current = trackedAuthority.tracked;
        const native = current.agentRuntimeDaemonServiceNativeRealtimeAdmission;
        // A fact cannot survive replacement of its exact runner/source owner.
        if (native && (!isDeepStrictEqual(native.runner, trackedAuthority.runner)
          || !pluginSourceCustodyV1Equal(native.sourceCustody, trackedAuthority.retainedAgent.sourceCustody))) {
          delete current.agentRuntimeDaemonServiceNativeRealtimeAdmission;
        }
        const live = current.agentRuntimeDaemonServiceNativeRealtimeAdmission;
        if (nativeOperation.kind === 'native_realtime.input.admit') {
          if (live && !nativeRealtimeInputAdmissionV1Equal(live.admission, admission)) {
            reply.code(403);
            return { ok: false as const, error: { code: 'agent_runtime_daemon_service_turn_forbidden',
              message: 'A different native input is already live' } };
          }
          current.agentRuntimeDaemonServiceNativeRealtimeAdmission ??= Object.freeze({
            admission: Object.freeze({ ...admission }), runner: trackedAuthority.runner,
            sourceCustody: trackedAuthority.retainedAgent.sourceCustody,
          });
        } else if (nativeRealtimeInputAdmissionV1Equal(live?.admission, admission)) {
          delete current.agentRuntimeDaemonServiceNativeRealtimeAdmission;
        }
      } else if (nativeOperation.kind === 'native_realtime.input.admit') {
        if (!foregroundSubject?.admitNativeRealtimeInput(admission)) {
          reply.code(403);
          return { ok: false as const, error: { code: 'agent_runtime_daemon_service_turn_forbidden',
            message: 'Native input admission is unavailable' } };
        }
      } else foregroundSubject?.retireNativeRealtimeInput(admission);
      if (nativeOperation.kind === 'native_realtime.input.admit') {
        const retireExactAdmission = () => {
          if (trackedAuthority) {
            const current = trackedAuthority.tracked;
            if (nativeRealtimeInputAdmissionV1Equal(current.agentRuntimeDaemonServiceNativeRealtimeAdmission?.admission, admission)) {
              delete current.agentRuntimeDaemonServiceNativeRealtimeAdmission;
            }
          } else foregroundSubject?.retireNativeRealtimeInput(admission);
        };
        try {
          if (!await isCurrent()) {
            retireExactAdmission();
            return admissionCustodyUnavailable();
          }
          requestLifetime.signal.throwIfAborted();
          const currentAdmission = trackedAuthority
            ? trackedAuthority.tracked.agentRuntimeDaemonServiceNativeRealtimeAdmission?.admission
            : foregroundSubject?.readNativeRealtimeAdmission();
          if (!nativeRealtimeInputAdmissionV1Equal(currentAdmission, admission)) return admissionCustodyUnavailable();
        } catch (error) {
          retireExactAdmission();
          throw error;
        }
      }
      return nativeOperation.kind === 'native_realtime.input.admit'
        ? { ok: true as const, result: { kind: 'native_realtime.input.admission' as const, admission } }
        : { ok: true as const, result: { kind: 'native_realtime.input.retired' as const } };
    }
      requestLifetime.signal.throwIfAborted();
      result = await agentRuntimeDaemonServices.dispatch(
        request.body,
        trackedAuthority
          ? {
            sessionId: request.body.context.sessionId,
            runner: trackedAuthority.runner,
            retainedAgent: trackedAuthority.retainedAgent,
            invocationContext: trackedAuthority.invocationContext,
            trackedSession: trackedAuthority.tracked,
            ...(childActionInvocation ? { actionInvocation: childActionInvocation } : {}),
            signal: requestLifetime.signal,
            isCurrent,
          }
          : {
            sessionId: request.body.context.sessionId,
            runner: foregroundSubject!.runner,
            retainedAgent: foregroundSubject!.retainedAgent,
            invocationContext: foregroundSubject!.invocationContext,
            signal: requestLifetime.signal,
            isCurrent,
          },
      );
    } catch (error) {
      if (request.body.operation.kind === 'provider_broker.binding.open' && error instanceof MachineCarrierError) {
        reply.code(403);
        return { ok: false as const, error: {
          code: error.code,
          message: 'Provider broker carrier refused to open.',
          failureCause: {
            phase: PROVIDER_BROKER_CARRIER_OPEN_PHASE,
            errorClass: 'Error' as const,
            errorCode: error.code,
            httpStatus: 403,
          },
        } };
      }
      if (request.body.operation.kind === 'provider_broker.binding.open') {
        const refusal = error instanceof SessionTeamCredentialBindingRejectedError && error.reason === 'access_removed'
          ? new SessionTeamCredentialLaunchUnavailableError(error.reason, 'resource_catalog')
          : error;
        if (refusal instanceof SessionTeamCredentialLaunchUnavailableError) {
          return { ok: false as const, error: {
            code: refusal.code, message: refusal.message,
            failureCause: projectActionFailureCauseV1(refusal),
          } };
        }
      }
      if (request.body.operation.kind === 'model_transition.authorize') {
        const providerError = ProviderErrorV1Schema.safeParse(error);
        if (providerError.success) {
          return {
            ok: false as const,
            error: { code: providerError.data.code, message: providerError.data.code,
              ...(providerError.data.failureCause ? { failureCause: providerError.data.failureCause } : {}),
            },
          };
        }
      }
      logger.warnLocalFile(
        '[CONTROL SERVER] Agent runtime daemon service request failed',
        {
          route: AGENT_RUNTIME_DAEMON_SERVICES_PATH,
          sessionId: request.body.context.sessionId,
          error,
        },
      );
      throw error;
    }
    requestLifetime.signal.throwIfAborted();
    if (request.body.operation.kind === 'action.execute'
      ? !await isCurrent()
      : tracked && !await trackedAuthorityRemainsCurrent()) {
      return admissionCustodyUnavailable();
    }
    if (
      request.body.operation.kind
        === 'turn.admission.authorize'
      && result.ok
      && result.result.kind === 'turn.admission'
      && result.result.status === 'admitted'
    ) {
      if (!constantTimeEqualUtf8(
          JSON.stringify(result.result.witness),
          JSON.stringify(request.body.operation.witness),
        )) {
        reply.code(503);
        return {
          ok: false as const,
          error: {
            code:
              'agent_runtime_daemon_service_admission_invalid',
            message:
              'Agent runtime daemon service admission result is invalid',
          },
        };
      }
      const admission = {
        turnId: result.result.witness.turnId,
        inputId: result.result.witness.inputId,
        userMessageSeq:
          result.result.witness.userMessageSeq,
        userMessageSeqs:
          result.result.witness.userMessageSeqs,
      } satisfies AgentRuntimeDaemonServiceAdmission;
      requestLifetime.signal.throwIfAborted();
      const admissionRecorded = await (
        tracked
          ? recordAgentRuntimeDaemonServiceAdmission?.(
            tracked,
            admission,
          ) ?? false
          : foregroundSubject?.recordAdmission({
            turnId: result.result.witness.turnId,
            inputId: result.result.witness.inputId,
            userMessageSeq:
              result.result.witness.userMessageSeq,
            userMessageSeqs:
              result.result.witness.userMessageSeqs,
          }) ?? false
      );
      if (!admissionRecorded) {
        return admissionCustodyUnavailable();
      }
      // A marker write may finish after the caller has gone. Retire that exact
      // admission through the existing stale-custody cleanup before returning.
      const recordedAuthorityIsCurrent = tracked
        ? await trackedAuthorityRemainsCurrent().catch((error: unknown) => {
          if (requestLifetime.signal.aborted) return false;
          throw error;
        })
        : !requestLifetime.signal.aborted;
      if (tracked && !recordedAuthorityIsCurrent) {
        try {
          await clearAgentRuntimeDaemonServiceAdmission?.(
            tracked,
            admission,
          );
        } catch (error) {
          logger.debug(
            '[CONTROL SERVER] Failed to clear stale Runner Agent admission custody',
            error,
          );
        }
        return admissionCustodyUnavailable();
      }
      requestLifetime.signal.throwIfAborted();
      if (tracked) {
        tracked.activeTurnId =
          result.result.witness.turnId;
        tracked.agentRuntimeDaemonServiceAdmittedTurnId =
          result.result.witness.turnId;
        tracked.agentRuntimeDaemonServiceAdmittedInputId =
          result.result.witness.inputId;
        tracked.agentRuntimeDaemonServiceAdmittedUserMessageSeq =
          result.result.witness.userMessageSeq;
        tracked.agentRuntimeDaemonServiceAdmittedUserMessageSeqs = [
          ...result.result.witness.userMessageSeqs,
        ];
      }
    }
    return result;
    } finally {
      requestLifetime.dispose();
    }
  });

  typed.post(FOREGROUND_AGENT_RUNTIME_ADMISSION_PATH, {
    serializerCompiler: serializeProjectedResponse,
    schema: {
      body: ForegroundAgentRuntimeAdmissionRequestV1Schema,
      response: {
        200: ForegroundAgentRuntimeAdmissionResponseV1Schema,
        401: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema,
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!foregroundAgentRuntimeAdmission) {
      return {
        ok: false as const,
        error: createProviderErrorV1(
          'provider_agent_runtime_unsupported',
          { machineId },
        ),
      };
    }
    const admission = { ...request.body, machineId };
    if (!admission.sessionBirth) return await foregroundAgentRuntimeAdmission.admit(admission);

    const lifetime = createDaemonControlRequestLifetime(request, reply);
    const cancelBirth = () => {
      void foregroundAgentRuntimeAdmission.release(admission.attemptId, admission.sessionId).catch(error => {
        logger.debug('[CONTROL SERVER] Failed to release interrupted foreground admission', error);
      });
    };
    lifetime.signal.addEventListener('abort', cancelBirth, { once: true });
    try {
      lifetime.signal.throwIfAborted();
      return await foregroundAgentRuntimeAdmission.admit(admission, lifetime.signal);
    } finally {
      const disposeLifetime = () => {
        lifetime.signal.removeEventListener('abort', cancelBirth);
        lifetime.dispose();
        reply.raw.removeListener('finish', disposeLifetime);
        reply.raw.removeListener('close', disposeLifetime);
      };
      if (reply.raw.writableFinished || reply.raw.destroyed) disposeLifetime();
      else {
        reply.raw.once('finish', disposeLifetime);
        reply.raw.once('close', disposeLifetime);
      }
    }
  });

  typed.post(FOREGROUND_AGENT_RUNTIME_CLAIM_PATH, {
    serializerCompiler: serializeProjectedResponse,
    schema: {
      body: ForegroundAgentRuntimeClaimRequestV1Schema,
      response: {
        200: ForegroundAgentRuntimeClaimResponseV1Schema,
        401: authSchema401,
        403: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema,
      },
    },
  }, async (request, reply) => {
    const rawCapability =
      request.headers['x-happier-daemon-token'];
    const providedCapability =
      typeof rawCapability === 'string'
        ? rawCapability.trim()
        : Array.isArray(rawCapability)
          ? rawCapability[0]?.trim() ?? ''
          : '';
    if (!providedCapability) {
      reply.code(401);
      return { success: false as const, error: 'Unauthorized' };
    }
    if (
      !constantTimeEqualUtf8(
        providedCapability,
        request.body.capability,
      )
    ) {
      reply.code(403);
      return { success: false as const, error: 'Unauthorized' };
    }
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!foregroundAgentRuntimeAdmission) {
      reply.code(403);
      return { success: false as const, error: 'Unauthorized' };
    }
    return await foregroundAgentRuntimeAdmission.claimEnvironment(
      request.body,
    );
  });

  typed.post(FOREGROUND_AGENT_RUNTIME_SESSION_OPTIONS_PATH, {
    serializerCompiler: serializeProjectedResponse,
    schema: {
      body: ForegroundAgentRuntimeSessionOptionsRequestV1Schema,
      response: {
        200: ForegroundAgentRuntimeSessionOptionsResponseV1Schema,
        401: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema,
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    if (!foregroundAgentRuntimeAdmission) {
      return {
        ok: false as const,
        error: createProviderErrorV1(
          'provider_agent_runtime_unsupported',
          { machineId },
        ),
      };
    }
    return await foregroundAgentRuntimeAdmission.resolveSessionRuntimePreferences({
      ...request.body,
    });
  });

  typed.post(FOREGROUND_AGENT_RUNTIME_RELEASE_PATH, {
    schema: {
      body: ForegroundAgentRuntimeReleaseRequestV1Schema,
      response: {
        200: ForegroundAgentRuntimeReleaseResponseV1Schema,
        401: authSchema401,
        503: daemonAdmissionRefusedRouteResponseSchema,
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedResponse();
    }
    await foregroundAgentRuntimeAdmission?.release(
      request.body.attemptId,
      request.body.sessionId,
    );
    return { ok: true as const };
  });

  typed.post('/ssh-tunnels/ensure', {
    schema: {
      body: z.unknown(),
      response: {
        200: z.unknown(),
        400: z.object({ ok: z.literal(false), errorCode: z.string(), error: z.string() }),
        401: authSchema401,
        503: z.looseObject({ ok: z.literal(false), errorCode: z.string(), error: z.string() }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedErrorResponse();
    }
    if (!sshTunnels) {
      reply.code(503);
      return { ok: false as const, errorCode: 'ssh_tunnel_unavailable', error: 'ssh_tunnel_unavailable' };
    }
    const parsed = SshTunnelEnsureRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false as const, errorCode: 'ssh_tunnel_invalid_request', error: 'ssh_tunnel_invalid_request' };
    }
    try {
      return { ok: true as const, lease: await sshTunnels.ensureTunnel(parsed.data) };
    } catch (error) {
      const response = toSshTunnelErrorResponse(error);
      if (response) {
        reply.code(503);
        return response;
      }
      throw error;
    }
  });

  typed.post('/ssh-tunnels/list', {
    schema: {
      response: {
        200: z.unknown(),
        401: authSchema401,
        503: z.looseObject({ ok: z.literal(false), errorCode: z.string(), error: z.string() }),
      },
    },
    preHandler: requireAuth,
  }, async (_request, reply) => {
    if (!sshTunnels) {
      reply.code(503);
      return { ok: false as const, errorCode: 'ssh_tunnel_unavailable', error: 'ssh_tunnel_unavailable' };
    }
    return { ok: true as const, tunnels: await sshTunnels.listTunnels() };
  });

  typed.post('/ssh-tunnels/probe', {
    schema: {
      body: z.unknown(),
      response: {
        200: z.unknown(),
        400: z.object({ ok: z.literal(false), errorCode: z.string(), error: z.string() }),
        401: authSchema401,
        503: z.looseObject({ ok: z.literal(false), errorCode: z.string(), error: z.string() }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (!sshTunnels) {
      reply.code(503);
      return { ok: false as const, errorCode: 'ssh_tunnel_unavailable', error: 'ssh_tunnel_unavailable' };
    }
    const parsed = SshTunnelProbeRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false as const, errorCode: 'ssh_tunnel_invalid_request', error: 'ssh_tunnel_invalid_request' };
    }
    try {
      return { ok: true as const, health: await sshTunnels.probeTunnel(parsed.data.tunnelKey) };
    } catch (error) {
      const response = toSshTunnelErrorResponse(error);
      if (response) {
        reply.code(503);
        return response;
      }
      throw error;
    }
  });

  typed.post('/ssh-tunnels/release', {
    schema: {
      body: z.unknown(),
      response: {
        200: z.unknown(),
        400: z.object({ ok: z.literal(false), errorCode: z.string(), error: z.string() }),
        401: authSchema401,
        503: z.looseObject({ ok: z.literal(false), errorCode: z.string(), error: z.string() }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedErrorResponse();
    }
    if (!sshTunnels) {
      reply.code(503);
      return { ok: false as const, errorCode: 'ssh_tunnel_unavailable', error: 'ssh_tunnel_unavailable' };
    }
    const parsed = SshTunnelReleaseRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false as const, errorCode: 'ssh_tunnel_invalid_request', error: 'ssh_tunnel_invalid_request' };
    }
    try {
      await sshTunnels.releaseTunnel(parsed.data.leaseId);
      return { ok: true as const };
    } catch (error) {
      const response = toSshTunnelErrorResponse(error);
      if (response) {
        reply.code(503);
        return response;
      }
      throw error;
    }
  });

  typed.post('/ssh-tunnels/stop', {
    schema: {
      body: z.unknown(),
      response: {
        200: z.unknown(),
        400: z.object({ ok: z.literal(false), errorCode: z.string(), error: z.string() }),
        401: authSchema401,
        503: z.looseObject({ ok: z.literal(false), errorCode: z.string(), error: z.string() }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(503);
      return daemonAdmissionRefusedErrorResponse();
    }
    if (!sshTunnels) {
      reply.code(503);
      return { ok: false as const, errorCode: 'ssh_tunnel_unavailable', error: 'ssh_tunnel_unavailable' };
    }
    const parsed = SshTunnelStopRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false as const, errorCode: 'ssh_tunnel_invalid_request', error: 'ssh_tunnel_invalid_request' };
    }
    try {
      await sshTunnels.stopTunnel(parsed.data.tunnelKey);
      return { ok: true as const };
    } catch (error) {
      const response = toSshTunnelErrorResponse(error);
      if (response) {
        reply.code(503);
        return response;
      }
      throw error;
    }
  });

  // Stop specific session
  typed.post('/stop-session', {
    schema: {
      body: z.object({
        sessionId: z.string()
      }),
      response: {
        200: StopSessionResultSchema,
        401: authSchema401,
      }
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    const { sessionId } = request.body;

    logger.debug(`[CONTROL SERVER] Stop session request: ${sessionId}`);
    const lifetime = createDaemonControlRequestLifetime(request, reply);
    try {
      return await lifetime.run(() => stopSession(sessionId, 'explicit_stop', lifetime.signal));
    } finally { lifetime.dispose(); }
  });

  // Spawn new session
      typed.post('/spawn-session', {
        schema: {
          body: z.unknown(),
      response: {
        200: z.object({
          success: z.boolean(),
          sessionId: z.optional(z.string()),
          sessionCreationOutcome: z.optional(SessionCreationOutcomeSchema),
          approvedNewDirectoryCreation: z.optional(z.boolean())
        }),
        202: z.object({
          success: z.literal(false),
          status: z.literal('pending'),
          errorCode: z.literal(SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT),
        }),
        400: SpawnSessionControlBadRequestSchema,
        401: authSchema401,
        409: z.object({
          success: z.boolean(),
          requiresUserApproval: z.optional(z.boolean()),
          actionRequired: z.optional(z.string()),
          directory: z.optional(z.string())
        }),
        503: z.object({
          success: z.literal(false),
          error: z.string(),
          errorCode: DaemonAdmissionRefusalCodeSchema,
        }),
        500: SpawnSessionControlErrorResponseSchema,
      }
    },
    preHandler: requireAuth,
      }, async (request, reply) => {
        if (isDaemonQuiescing()) {
          const refusal = await awaitSpawnAdmission(request, reply);
          if (refusal) return refusal;
        }
        const parsedRequest = SpawnDaemonSessionRequestSchema.safeParse(request.body);
        if (!parsedRequest.success) {
          sendBadRequest(reply, {
            success: false,
            error: 'Invalid params',
            errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST,
          });
          return;
        }

        const requestBody = parsedRequest.data;
        const { existingSessionId } = requestBody;
        const normalizedExistingSessionId = typeof existingSessionId === 'string' && existingSessionId.trim().length > 0
          ? existingSessionId.trim()
          : undefined;
        // A fresh runner adopts its canonical Session id only with the launch nonce recorded
        // here (session marker adoption). Callers that omit it still get one launch.
        const spawnNonce = typeof requestBody.spawnNonce === 'string' && requestBody.spawnNonce.trim()
          ? requestBody.spawnNonce.trim()
          : normalizedExistingSessionId ? '' : createRandomSpawnNonce('daemon.spawn_session');
        const nonceAdmission = await claimSpawnNonceAdmission(spawnNonce);
        if (nonceAdmission.type === 'success') {
          return {
            success: true,
            sessionId: nonceAdmission.sessionId,
            ...(nonceAdmission.sessionCreationOutcome
              ? { sessionCreationOutcome: nonceAdmission.sessionCreationOutcome }
              : {}),
            approvedNewDirectoryCreation: true,
          };
        }
        if (nonceAdmission.type === 'pending') {
          reply.code(202);
          return {
            success: false as const,
            status: 'pending' as const,
            errorCode: SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT,
          };
        }
        if (nonceAdmission.type === 'error') {
          reply.code(resolveSpawnControlFailureStatus(nonceAdmission));
          return projectSpawnSessionControlErrorResponse(nonceAdmission);
        }

        let result: SpawnSessionResult;
        try {
          result = await spawnSession(
            mergeSpawnSessionOptions(
              spawnNonce ? { ...requestBody, spawnNonce } : requestBody,
              normalizedExistingSessionId ? { existingSessionId: normalizedExistingSessionId } : {},
              { omit: normalizedExistingSessionId ? ['sessionId', 'handoffStateTransfer'] : ['handoffStateTransfer'] },
            ) as SpawnSessionOptions,
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const errorCode = resolveThrownSpawnSessionErrorCode(error);
          if (spawnNonce) {
            markSpawnNonceError(spawnNonce, {
              errorCode: SpawnSessionErrorCodeSchema.parse(errorCode),
              errorMessage: `Failed to spawn session: ${message}`,
            });
          }
          reply.code(500);
          return {
        success: false,
        error: `Failed to spawn session: ${message}`,
        errorCode,
      };
    }

    switch (result.type) {
      case 'success':
        // Check if sessionId exists, if not return error
        if (!result.sessionId) {
          if (spawnNonce) {
            clearSpawnNonceCorrelation(spawnNonce);
          }
          reply.code(500);
          return {
            success: false,
            error: 'Failed to spawn session: no session ID returned'
          };
        }
        if (spawnNonce) {
          markSpawnNonceSuccess(
            spawnNonce,
            result.sessionId,
            result.sessionCreationOutcome,
          );
        }
        return {
          success: true,
          sessionId: result.sessionId,
          ...(result.sessionCreationOutcome
            ? { sessionCreationOutcome: result.sessionCreationOutcome }
            : {}),
          approvedNewDirectoryCreation: true
        };
      
      case 'requestToApproveDirectoryCreation':
        if (spawnNonce) {
          clearSpawnNonceCorrelation(spawnNonce);
        }
        reply.code(409); // Conflict - user input needed
        return { 
          success: false,
          requiresUserApproval: true,
          actionRequired: 'CREATE_DIRECTORY',
          directory: result.directory
        };
      
      case 'error':
        if (spawnNonce && result.errorCode === SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT) {
          reply.code(202);
          return {
            success: false as const,
            status: 'pending' as const,
            errorCode: SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT,
          };
        }
        if (spawnNonce) {
          markSpawnNonceError(spawnNonce, result);
        }
        reply.code(resolveSpawnControlFailureStatus(result));
        return projectSpawnSessionControlErrorResponse(result);
    }
  });

  typed.post('/spawn-session/resolve', {
    schema: {
      body: z.object({
        spawnNonce: z.string(),
        timeoutMs: z.optional(z.number().check(z.int(), z.nonnegative())),
      }),
      response: {
        200: SpawnSessionNonceControlResponseSchema,
        401: authSchema401,
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    const normalizedNonce = request.body.spawnNonce.trim();
    if (!normalizedNonce) {
      return {
        success: true as const,
        status: 'not_found' as const,
      };
    }

    pruneSpawnNonceCorrelation();
    const timeoutMs = request.body.timeoutMs;
    const deadlineMs = Date.now() + (timeoutMs ?? 0);
    const cached = spawnNonceCorrelationByNonce.get(normalizedNonce);
    const needsRecovery = !cached || cached.status === 'pending';
    if (needsRecovery && getChildren().some(child => child.spawnOptions?.spawnNonce?.trim() === normalizedNonce)) {
      // Recover observation before I/O, without claiming an unknown nonce.
      markSpawnNoncePending(normalizedNonce);
    }
    let terminal: SpawnNonceCorrelationRecord['terminal'];
    let ended = false;
    const retainTerminal = () => {
      if (!terminal) {
        terminal = spawnNonceCorrelationByNonce.get(normalizedNonce)?.terminal;
        if (terminal) terminal.activeWaits += 1;
      }
      return terminal;
    };
    const observe = async () => {
      if (needsRecovery) {
        const recovery = readTrackedSpawnNonceAdmission(normalizedNonce);
        const pending = timeoutMs ? retainTerminal() : undefined;
        const tracked = await (pending
          ? Promise.race([recovery, pending.promise.then(() => null)])
          : recovery);
        // A startup callback can settle while recovered proof awaits I/O.
        const current = spawnNonceCorrelationByNonce.get(normalizedNonce);
        if (!current || current.status === 'pending') {
          if (tracked?.type === 'success') markSpawnNonceSuccess(normalizedNonce, tracked.sessionId, tracked.sessionCreationOutcome);
          else if (tracked?.type === 'error') markSpawnNonceError(normalizedNonce, tracked);
          else if (tracked?.type === 'pending') markSpawnNoncePending(normalizedNonce);
        }
      }
      if (timeoutMs && !ended && Date.now() < deadlineMs) {
        await retainTerminal()?.promise;
      }
      return readSpawnNonceSnapshot(normalizedNonce);
    };
    if (!timeoutMs) return await observe();
    // One containing deadline, including recovered-admission I/O. No cadence.
    return await new Promise<z.infer<typeof SpawnSessionNonceControlResponseSchema>>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        ended = true;
        clearTimeout(timer);
        request.raw.removeListener('aborted', finish);
        reply.raw.removeListener('close', finish);
        if (terminal) terminal.activeWaits -= 1;
      };
      const finish = () => { if (!ended) { cleanup(); resolve(readSpawnNonceSnapshot(normalizedNonce)); } };
      const armDeadline = () => {
        timer = setTimeout(() => {
          if (Date.now() < deadlineMs) { armDeadline(); return; }
          finish();
        }, Math.min(2_147_483_647, Math.max(0, deadlineMs - Date.now())));
      };
      armDeadline();
      request.raw.once('aborted', finish);
      reply.raw.once('close', finish);
      void observe().then(() => { if (!ended) finish(); }, (error: unknown) => {
        if (!ended) { cleanup(); reject(error); }
      });
    });
  });

  typed.post('/continue-with-replay', {
    schema: {
      body: z.unknown(),
      response: {
        200: z.object({
          success: z.boolean(),
          sessionId: z.optional(z.string()),
          approvedNewDirectoryCreation: z.optional(z.boolean()),
        }),
        400: SpawnSessionControlBadRequestSchema,
        401: authSchema401,
        403: authSchema401,
        409: z.object({
          success: z.boolean(),
          requiresUserApproval: z.optional(z.boolean()),
          actionRequired: z.optional(z.string()),
          directory: z.optional(z.string()),
        }),
        503: z.object({
          success: z.literal(false),
          error: z.string(),
          errorCode: DaemonAdmissionRefusalCodeSchema,
        }),
        500: z.object({
          success: z.boolean(),
          error: z.optional(z.string()),
          errorCode: z.optional(z.string()),
        }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      const refusal = await awaitSpawnAdmission(request, reply);
      if (refusal) return refusal;
    }
    const parsedRequest = parseSessionContinueWithReplayRpcParamsCompatIngress(request.body);
    if (!parsedRequest.success) {
      sendBadRequest(reply, {
        success: false,
        error: 'Invalid params',
        errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST,
      });
      return;
    }
    const requestBody = parsedRequest.data;

    const resolvedBackend = await getSessionHostBridge().resolveContinueWithReplayBackendTarget({
      backendTarget: requestBody.backendTarget,
    });
    if (!resolvedBackend.ok) {
      sendBadRequest(reply, {
        success: false,
        error: resolvedBackend.errorMessage,
        errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST,
      });
      return;
    }

    let result: SpawnSessionResult;
    try {
      const { continueSessionWithReplay } = await import('@/session/replay/continueWithReplay');
      result = await continueSessionWithReplay(
        {
          directory: requestBody.directory,
          backendTarget: resolvedBackend.backendTargetV2,
          approvedNewDirectoryCreation: requestBody.approvedNewDirectoryCreation,
          permissionMode: requestBody.permissionMode,
          permissionModeUpdatedAt: requestBody.permissionModeUpdatedAt,
          modelSelection: requestBody.modelSelection,
          replay: requestBody.replay,
        },
        { spawnSession },
      );
    } catch (error) {
      const authStatus = readAuthenticationStatus(error);
      if (authStatus) {
        reply.code(authStatus);
        return {
          success: false,
          error: 'not_authenticated',
        };
      }
      const message = error instanceof Error ? error.message : String(error);
      const errorCode = resolveThrownSpawnSessionErrorCode(error);
      reply.code(500);
      return {
        success: false,
        error: `Failed to spawn session: ${message}`,
        errorCode,
      };
    }

    switch (result.type) {
      case 'success':
        if (!result.sessionId) {
          reply.code(500);
          return { success: false, error: 'Failed to spawn session: no session ID returned' };
        }
        return { success: true, sessionId: result.sessionId, approvedNewDirectoryCreation: true };
      case 'requestToApproveDirectoryCreation':
        reply.code(409);
        return {
          success: false,
          requiresUserApproval: true,
          actionRequired: 'CREATE_DIRECTORY',
          directory: result.directory,
        };
      case 'error':
        reply.code(result.errorCode === SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST ? 400 : resolveSpawnControlFailureStatus(result));
        return projectSpawnSessionControlErrorResponse(result);
    }
  });

  typed.post('/restart', {
    schema: {
      body: z.nullish(z.strictObject({
          stopSessions: z.optional(z.boolean()),
          restartSessionRunners: z.optional(z.boolean()),
          successorDistClosureFingerprint: z.optional(DaemonDistClosureFingerprintSchema),
          successorServerUrls: z.optional(z.strictObject({
            serverUrl: z.string().check(z.url()),
            webappUrl: z.string().check(z.url()),
          })),
        })),
      response: {
        202: z.object({
          status: z.enum(['restarting', 'already_restarting']),
        }),
        400: z.union([
          z.object({
            status: z.literal('unsupported_restart_options'),
          }),
          z.object({
            statusCode: z.literal(400),
            code: z.string(),
            error: z.string(),
            message: z.string(),
          }),
        ]),
        401: authSchema401,
        409: z.object({
          status: z.literal('shutting_down'),
        }),
        501: z.object({
          status: z.literal('restart_unavailable'),
        }),
      },
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    if (isDaemonQuiescing()) {
      reply.code(409);
      return { status: 'shutting_down' as const };
    }
    if (!requestSelfRestart) {
      reply.code(501);
      return { status: 'restart_unavailable' as const };
    }
    if (
      request.body &&
      (request.body.stopSessions !== undefined || request.body.restartSessionRunners !== undefined)
    ) {
      reply.code(400);
      return { status: 'unsupported_restart_options' as const };
    }
    if (restartState === 'restarting') {
      reply.code(202);
      return { status: 'already_restarting' as const };
    }

    restartState = 'restarting';
    reply.code(202).send({ status: 'restarting' as const });
    // The response acknowledges admission. The Stack client separately waits for
    // the successor's authenticated /ping; startup work must not consume the
    // control request's short HTTP timeout.
    void (async () => {
      try {
        await requestSelfRestart({
          ...(request.body?.successorDistClosureFingerprint
            ? { successorDistClosureFingerprint: request.body.successorDistClosureFingerprint }
            : {}),
          ...(request.body?.successorServerUrls
            ? { successorServerUrls: request.body.successorServerUrls }
            : {}),
        });
      } catch (error) {
        logger.debug('[CONTROL SERVER] Daemon self-restart request failed; keeping current daemon alive', error);
      } finally {
        restartState = 'idle';
      }
    })();
    return reply;
  });

  // Stop daemon
  typed.post('/stop', {
    schema: {
      body: z.nullish(z.strictObject({
          stopSessions: z.optional(z.boolean()),
          logout: z.optional(z.boolean()),
        })),
      response: {
        200: z.object({
          status: z.string(),
          sessionResults: z.optional(z.array(z.object({
            sessionId: z.string(),
            result: StopSessionResultSchema,
          }))),
        }),
        401: authSchema401,
      }
    },
    preHandler: requireAuth,
  }, async (request, reply) => {
    const stopSessions = request.body?.stopSessions === true;
    const sessionResults: Array<{ sessionId: string; result: StopSessionResult }> = [];
    const releaseDrain = admissionDrain.beginTemporaryDrain();
    try {
    logger.debug('[CONTROL SERVER] Stop daemon request received', {
      stopSessions,
    });

    if (stopSessions) {
      let cleanupComplete = true;
      for (const child of getChildren()) {
        const sessionId = typeof child.happySessionId === 'string' ? child.happySessionId.trim() : '';
        const fallbackSessionId = Number.isFinite(child.pid) && child.pid > 1 ? `PID-${Math.trunc(child.pid)}` : '';
        const id = sessionId || fallbackSessionId;
        if (!id) {
          cleanupComplete = false;
          continue;
        }
        if (prepareStopSession) {
          try {
            // eslint-disable-next-line no-await-in-loop
            await prepareStopSession(child);
          } catch (error) {
            logger.debug(`[CONTROL SERVER] Failed to prepare session ${id} for stop`, error);
          }
        }
        try {
          // eslint-disable-next-line no-await-in-loop
          const result = await stopSession(id, 'lifecycle_control');
          sessionResults.push({ sessionId: id, result });
          if (result.status !== 'stopped' && result.status !== 'not_found') {
            cleanupComplete = false;
            logger.debug(`[CONTROL SERVER] Session ${id} stop incomplete`, result);
          }
        } catch (error) {
          cleanupComplete = false;
          sessionResults.push({ sessionId: id, result: { status: 'incomplete', reason: 'explicit_stop_failed' } });
          logger.debug(`[CONTROL SERVER] Failed to stop session ${id}`, error);
        }
      }
      if (!cleanupComplete) {
        return { status: 'session_cleanup_incomplete', sessionResults };
      }
    }

    // Logout uses the live profile owner before shutdown retires its engines.
    if (request.body?.logout === true) await purgeBrowserStorageForLogout?.();

    admissionDrain.beginShutdown();

    // Accepted Stop survives a lost caller, but teardown must not race a
    // response whose native write is still pending.
    const shutdownAfterResponse = () => {
      reply.raw.removeListener('finish', shutdownAfterResponse);
      reply.raw.removeListener('close', shutdownAfterResponse);
      logger.debug('[CONTROL SERVER] Triggering daemon shutdown');
      void (async () => {
        try {
          await beforeShutdown?.();
        } catch (error) {
          logger.debug('[CONTROL SERVER] beforeShutdown hook failed (best-effort)', error);
        }
      })();
      // Enter the lifecycle owner immediately: its existing watchdog must cover
      // this drain too. Cleanup joins the same once-only daemon drain while the
      // control runtime finishes retiring its own resources.
      requestShutdown();
    };
    if (reply.raw.writableFinished || reply.raw.destroyed) {
      shutdownAfterResponse();
    } else {
      reply.raw.once('finish', shutdownAfterResponse);
      reply.raw.once('close', shutdownAfterResponse);
    }

    return { status: 'stopping', ...(stopSessions ? { sessionResults } : {}) };
    } finally { releaseDrain(); }
  });

  return app;
}

export function startDaemonControlServer({
  skillStore,
  skillUsageRecorder,
  trackedSessionsByKey,
  getChildren,
  machineId,
  runtimeId = '',
  readDoctorResourceVitals,
  prepareStopSession,
  stopSession,
  spawnSession,
  requestShutdown,
  beforeShutdown,
  purgeBrowserStorageForLogout,
  isShuttingDown,
  admissionDrain,
  onHappySessionWebhook,
  onSessionActivityChanged,
  onMemoryCommittedRows,
  onScmDiffSummaryResultUpdated,
  onSessionStartupFailure,
  resolveRecoveredSpawnNonce,
  admitPersistedTakeover,
  controlToken,
  connectedAccountRequestAuth,
  sshTunnels,
  localServicesInventory,
  localServicesLauncher,
  localServicesPreview,
  localServicesActions,
  localServicesPublicPreview,
  agentRuntimeDaemonServices,
  recordAgentRuntimeDaemonServiceAdmission,
  clearAgentRuntimeDaemonServiceAdmission,
  foregroundAgentRuntimeAdmission,
  resolveSimulatorPreview,
  prepareAutomaticResumeAdmission,
  handleConnectedServiceRuntimeAuthFailure,
  authorizeConnectedServiceRuntimeAuthFailure,
  completeModelSourceRuntimeAuthFailure,
  resolveConnectedServiceRuntimeAuthResumePromptMode,
  runtimeAuthRecoveryScheduler,
  handleSessionConnectedServiceAuthSwitch,
  handleSessionConnectedServiceRuntimeAuthRefresh,
  handleSessionRunnerRestart,
  handleSessionRunnerRestartAll,
  handleSessionRunnerStatusGet,
  handleSessionRunnerStatusV2Get,
  handleSessionAgentTerminal,
  handleConnectedServiceTurnLifecycle,
  handleConnectedServiceUsageLimitWaitResumeCancel,
  handleConnectedServiceQuotaRecoveryCreditConsume,
  handleProviderAccountUsageSnapshot,
  handleProviderAccountUsageAdoption,
  verifyRunMaterializeToken,
  readAppliedSessionConnectedServices,
  materializeConnectedServicesForExecutionRun,
  readBroughtAgentsForExecutionRun,
  recoverConnectedServicesRejectedStartForExecutionRun,
  recoverConnectedServiceRuntimeFailureForExecutionRun,
  completeConnectedServiceRuntimeTurnForExecutionRun,
  refreshConnectedServiceRuntimeAuthForExecutionRun,
  checkConnectedServicesGenerationForExecutionRun,
  releaseConnectedServicesForExecutionRun,
  requestSelfRestart,
  pluginChangeService,
  pluginActionCurrentIntent,
  externalActionApi,
  runtimeActionExecute,
  readPluginCatalogProjection,
  hasObservedWork,
  isMachineRoleActive,
  withSessionAccountContext,
  readGuestRuntimeActionAdmission,
  extensionBridge,
}: {
  skillStore?: SkillStore;
  skillUsageRecorder?: SkillUsageRecorder;
  extensionBridge?: ExtensionCdpControlTransport;
  trackedSessionsByKey?: TrackedSessionMap;
  getChildren: () => TrackedSession[];
  machineId: string;
  runtimeId?: string;
  readDoctorResourceVitals?: () => DoctorSnapshotResourceVitals;
  readPluginCatalogProjection?: () => import('@/plugins/daemon/catalogProjection').DaemonPluginCatalogProjection;
  hasObservedWork?: () => boolean | undefined;
  prepareStopSession?: (trackedSession: TrackedSession) => Promise<void> | void;
  stopSession: (sessionId: string, intent: SessionStopIntent, signal?: AbortSignal) => Promise<StopSessionResult>;
  spawnSession: (options: SpawnSessionOptions) => Promise<SpawnSessionResult>;
  requestShutdown: () => void;
  beforeShutdown?: () => Promise<void>;
  purgeBrowserStorageForLogout?: () => Promise<void>;
  // True once daemon shutdown / control-server stop has begun. Recovery handlers early-return when
  // set so switch/restart work is never run into a tearing-down daemon (a deferral, not an attempt).
  isShuttingDown?: () => boolean;
  admissionDrain?: DaemonAdmissionDrain;
  onHappySessionWebhook: (
    sessionId: string,
    metadata: Metadata,
    reconcileCanonicalReadiness?: (tracked: TrackedSession) => Promise<void>,
    sessionCreationOutcome?: SessionCreationOutcome,
    reportedTrackingKey?: SessionTrackingKey | null,
  ) => void | Promise<void>;
  onMemoryCommittedRows?: MemoryCommittedRowsHandler;
  onSessionActivityChanged?: (sessionId: string | null, followOccurrence?: SessionFollowOccurrenceNotification, executionRunId?: string, providerInputAdmissionReady?: boolean, liveWork?: PushedSessionLiveWork, executionAuthorizationToken?: string) => void | SessionActivityChangedResult | Promise<void | SessionActivityChangedResult>;
  onScmDiffSummaryResultUpdated?: (change: ScmDiffSummaryResultPublisherHint) => void;
  onSessionStartupFailure?: (input: Readonly<{
    spawnNonce: string;
    errorDetail: SessionCreationTerminalSpawnErrorDetail;
  }>) => boolean | Promise<boolean>;
  resolveRecoveredSpawnNonce?: (spawnNonce: string) => Promise<RecoveredSpawnNonceAdmissionResult>;
  admitPersistedTakeover?: (input: Readonly<{
    sessionId: string;
    mode: TakeoverAdmissionMode;
    operationId: string;
    attemptId: string;
    phase: PersistedTakeoverAdmissionPhase;
    publisherPrecondition: SessionMetadataPublisherPreconditionV1;
    signal: AbortSignal;
  }>) => Promise<void>;
  controlToken: string;
  connectedAccountRequestAuth?: ConnectedAccountRequestAuthControlRoutes;
  /** Validates the scoped execution-run materialization token (see createDaemonControlApp). */
  verifyRunMaterializeToken?: (provided: string) => boolean;
  readAppliedSessionConnectedServices?: ConnectedServiceAppliedParentSelectionReader;
  /** Execution-run connected-services materialization handler (see createDaemonControlApp). */
  materializeConnectedServicesForExecutionRun?: ConnectedServiceRunMaterializationHandler;
  readBroughtAgentsForExecutionRun?: ConnectedServiceRunBroughtAgentsReader;
  recoverConnectedServicesRejectedStartForExecutionRun?: ConnectedServiceRunRejectedStartHandler;
  recoverConnectedServiceRuntimeFailureForExecutionRun?: ConnectedServiceRunRuntimeFailureRecoveryHandler;
  completeConnectedServiceRuntimeTurnForExecutionRun?: ConnectedServiceRunRuntimeTurnCompletedHandler;
  refreshConnectedServiceRuntimeAuthForExecutionRun?: ConnectedServiceRunRuntimeAuthRefreshHandler;
  /** Exact run-key current-generation admission check before provider Send/Steer. */
  checkConnectedServicesGenerationForExecutionRun?: ConnectedServiceRunGenerationCurrentHandler;
  /** Execution-run connected-services release handler (see createDaemonControlApp). */
  releaseConnectedServicesForExecutionRun?: ConnectedServiceRunReleaseHandler;
  sshTunnels?: Pick<SshTunnelSupervisor, 'ensureTunnel' | 'listTunnels' | 'probeTunnel' | 'releaseTunnel' | 'stopTunnel'>;
  localServicesInventory?: LocalServiceInventoryRoutes;
  localServicesLauncher?: LocalServiceLauncherRoutes;
  localServicesPreview?: Pick<LocalServicePreviewRoutes, 'getSnapshot'>;
  localServicesActions?: LocalServiceActionRoutes;
  localServicesPublicPreview?: LocalServicePublicPreviewRoutes;
  agentRuntimeDaemonServices?: AgentRuntimeDaemonServiceRoutes;
  recordAgentRuntimeDaemonServiceAdmission?: (
    tracked: TrackedSession,
    admission: AgentRuntimeDaemonServiceAdmission,
  ) => Promise<boolean>;
  clearAgentRuntimeDaemonServiceAdmission?: (
    tracked: TrackedSession,
    admission: AgentRuntimeDaemonServiceAdmission,
  ) => Promise<boolean>;
  foregroundAgentRuntimeAdmission?: ForegroundAgentRuntimeAdmissionOwner;
  /** The active `devices` role's simulator preview; null while the role is off. */
  resolveSimulatorPreview?: () => SimulatorPreviewRoutes | null;
  handleConnectedServiceRuntimeAuthFailure?: (input: Readonly<{
    sessionId: string;
    switchesThisTurn: number;
    interruptedOriginId?: string;
    resumePromptMode?: SessionUsageLimitRecoveryResumePromptModeV1;
    classification: ConnectedServiceRuntimeFailureClassification;
    sourceAuthorization?: RuntimeAuthFailureSourceAuthorization;
    requestedSwitch?: true;
  }>) => Promise<unknown>;
  completeModelSourceRuntimeAuthFailure?: (input: Readonly<{ sessionId: string; runtimeIssueFingerprint: string }>) =>
    ConnectedServiceRuntimeFailureClassification | null;
  authorizeConnectedServiceRuntimeAuthFailure?: (input: Readonly<{
    sessionId: string;
    classification: ConnectedServiceRuntimeFailureClassification;
    requestedSwitch?: true;
  }>) => Promise<RuntimeAuthFailureSourceAuthorization | Readonly<{ status: 'account_left' }>>;
  prepareAutomaticResumeAdmission?: (sessionId: string) => () => boolean;
  resolveConnectedServiceRuntimeAuthResumePromptMode?: (input: Readonly<{
    sessionId: string;
    classification: ConnectedServiceRuntimeFailureClassification;
    explicit?: SessionUsageLimitRecoveryResumePromptModeV1;
  }>) => Promise<SessionUsageLimitRecoveryResumePromptModeV1>;
  runtimeAuthRecoveryScheduler?: RuntimeAuthRecoverySchedulerLike | null;
  handleConnectedServiceTurnLifecycle?: (
    input: ConnectedServiceTurnLifecycleRequestBody,
  ) => Promise<ConnectedServiceTurnLifecycleResult>;
  handleConnectedServiceUsageLimitWaitResumeCancel?: (input: Readonly<{
    sessionId: string;
    attemptId: string;
  }>) => Promise<unknown>;
  handleSessionConnectedServiceAuthSwitch?: (input: SessionConnectedServiceAuthSwitchRpcParams, signal: AbortSignal) => Promise<SessionConnectedServiceAuthSwitchReceipt>;
  handleSessionConnectedServiceRuntimeAuthRefresh?: SessionConnectedServiceRuntimeAuthRefreshHandler;
  handleSessionRunnerRestart?: (request: RestartSessionRunnerRequestV1 | RestartSessionRunnerRequestV2, options?: Readonly<{ allowNativeBackgroundInterruption: true }>) => Promise<RestartSessionRunnerResultV1>;
  handleSessionRunnerRestartAll?: (request: RestartAllSessionRunnersRequestV1) => Promise<RestartAllSessionRunnersResultV1>;
  handleSessionRunnerStatusGet?: (request: SessionRunnerStatusGetRequestV1) => Promise<SessionRunnerRuntimeStateV1>;
  handleSessionRunnerStatusV2Get?: (request: SessionRunnerStatusGetRequestV1) => Promise<SessionRunnerRuntimeStatusV2>;
  /** `happier attach` on a Session's Agent terminal: forwarded to the process holding the Session (its session RPC). */
  handleSessionAgentTerminal?: (request: SessionAgentTerminalRouteRequest, signal: AbortSignal) => Promise<unknown>;
  handleConnectedServiceQuotaRecoveryCreditConsume?: (
    input: ConnectedServiceQuotaRecoveryCreditConsumeRequestV1,
  ) => Promise<unknown>;
	  handleProviderAccountUsageSnapshot?: (input: Readonly<{
	    sessionId: string;
	    snapshot: ProviderAccountUsageSnapshotV1;
      source?: ConnectedServiceUsageSourceV1;
	    deriveCredentialFingerprintFromSource?: true;
	    credentialFingerprint?: string | null;
    sourceProviderAccountId?: string;
      policyDisposition?: 'evidence_only';
	  }>) => Promise<unknown>;
	  handleProviderAccountUsageAdoption?: (input: Readonly<{
	    sessionId: string;
	    adoption: ProviderAccountUsageAdoptionV1;
	  }>) => Promise<unknown>;
  requestSelfRestart?: (request?: DaemonSelfRestartRequest) => Promise<unknown>;
  pluginChangeService?: DaemonPluginChangeService;
  pluginActionCurrentIntent?: (
    request: TargetActionCurrentIntentRequest
  ) => Promise<TargetActionCurrentIntentResult>;
  /** Public PAT-only ingress; intentionally outside the daemon control-token guard. */
  externalActionApi?: DaemonExternalActionApi;
  runtimeActionExecute?: RuntimeActionExecute;
  isMachineRoleActive?: (roleId: string) => boolean;
  withSessionAccountContext?: RequesterSessionAccountContextCustody['withSessionAccountContext'];
  readGuestRuntimeActionAdmission?: (tracked: TrackedSession | undefined, actionId: Parameters<typeof ReadGuestRuntimeActionAdmission>[0]['actionId']) => RpcHandlerContext['machineAdmission'];
}): Promise<{ port: number; stop: () => Promise<void> }> {
  return new Promise((resolve) => {
    const app = createDaemonControlApp({
      skillStore,
      skillUsageRecorder,
      extensionBridge,
      trackedSessionsByKey,
      getChildren,
      machineId,
      runtimeId,
      readDoctorResourceVitals,
      prepareStopSession,
      stopSession,
      spawnSession,
      requestShutdown,
      beforeShutdown,
      purgeBrowserStorageForLogout,
      isShuttingDown,
      admissionDrain,
      onHappySessionWebhook,
      onSessionActivityChanged,
      onMemoryCommittedRows,
      onScmDiffSummaryResultUpdated,
      onSessionStartupFailure,
      resolveRecoveredSpawnNonce,
      admitPersistedTakeover,
      controlToken,
      connectedAccountRequestAuth,
      verifyRunMaterializeToken,
      readAppliedSessionConnectedServices,
      materializeConnectedServicesForExecutionRun,
      readBroughtAgentsForExecutionRun,
      recoverConnectedServicesRejectedStartForExecutionRun,
      recoverConnectedServiceRuntimeFailureForExecutionRun,
      completeConnectedServiceRuntimeTurnForExecutionRun,
      refreshConnectedServiceRuntimeAuthForExecutionRun,
      checkConnectedServicesGenerationForExecutionRun,
      releaseConnectedServicesForExecutionRun,
      sshTunnels,
      localServicesInventory,
      localServicesLauncher,
      localServicesPreview,
      localServicesActions,
      localServicesPublicPreview,
      agentRuntimeDaemonServices,
      recordAgentRuntimeDaemonServiceAdmission,
      clearAgentRuntimeDaemonServiceAdmission,
      foregroundAgentRuntimeAdmission,
      resolveSimulatorPreview,
      prepareAutomaticResumeAdmission,
      handleConnectedServiceRuntimeAuthFailure,
      authorizeConnectedServiceRuntimeAuthFailure,
      completeModelSourceRuntimeAuthFailure,
      resolveConnectedServiceRuntimeAuthResumePromptMode,
      runtimeAuthRecoveryScheduler,
      handleSessionConnectedServiceAuthSwitch,
      handleSessionConnectedServiceRuntimeAuthRefresh,
      handleSessionRunnerRestart,
      handleSessionRunnerRestartAll,
      handleSessionRunnerStatusGet,
      handleSessionRunnerStatusV2Get,
      handleSessionAgentTerminal,
	      handleConnectedServiceTurnLifecycle,
	      handleConnectedServiceUsageLimitWaitResumeCancel,
	      handleConnectedServiceQuotaRecoveryCreditConsume,
	      handleProviderAccountUsageSnapshot,
	      handleProviderAccountUsageAdoption,
      requestSelfRestart,
      pluginChangeService,
      pluginActionCurrentIntent,
      externalActionApi,
      runtimeActionExecute,
      readPluginCatalogProjection,
      hasObservedWork,
      ...(isMachineRoleActive ? { isMachineRoleActive } : {}),
      ...(withSessionAccountContext ? { withSessionAccountContext } : {}),
      ...(readGuestRuntimeActionAdmission ? { readGuestRuntimeActionAdmission } : {}),
    });

    app.listen({ port: resolveDaemonControlListenPort(process.env), host: '127.0.0.1' }, (err, address) => {
      if (err) {
        logger.debug('[CONTROL SERVER] Failed to start:', err);
        throw err;
      }

      const port = parseInt(address.split(':').pop()!);
      logger.debug(`[CONTROL SERVER] Started on port ${port}`);

      resolve({
        port,
        stop: async () => {
          logger.debug('[CONTROL SERVER] Stopping server');
          await app.close();
          logger.debug('[CONTROL SERVER] Server stopped');
        }
      });
    });
  });
}
