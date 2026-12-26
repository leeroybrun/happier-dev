import { randomUUID } from 'node:crypto';
import { refuseActionOnSessionWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { isSideQuestionAsker } from '@/agent/executionRuns/profiles/sideQuestion/SideQuestionProfile';
import { bindRequesterReviewRunPorts } from '@/agent/executionRuns/profiles/review/reviewComments';
import { refuseExecutionRunOutsideCallerLimits, type ExecutionRunCallerLimits } from '@/agent/runtime/bridges/executionRun/callerLimits';
import { narrowWorkAuthority } from '@/agent/runtime/bridges/executionRun/takeExecutionRunInput';
import type { ExecutionRunRequestedBy, ExecutionRunReviewRoundCustody, ExecutionRunState } from '@/agent/runtime/bridges/executionRun/executionRunTypes';
import { projectExecutionRunGetResponse } from '@/agent/runtime/bridges/executionRun/publicState';
import { resolveExecutionRunLaunchAuthority } from '@/agent/runtime/bridges/executionRun/requesterScope';
import { isPluginError } from '@happier-dev/cli-common/plugins/errors';
import { startsEncryptedForeignRunV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { readReviewEngineRunSelectionV1 } from '@happier-dev/protocol/actions/executor/review/engineRunSelection';
import { ReviewNativeNewRoundInputV1Schema } from '@happier-dev/protocol/reviews/reviewRoundActionsV1';
import type { ReviewEngineReviewerSelectionV1 } from '@happier-dev/protocol/reviews/reviewStart';
import { ACTION_ID_FAMILIES_V1, EXECUTION_RUN_ENSURE_OR_START_ACTION_ID_V1, EXECUTION_RUN_GET_ACTION_ID_V1, EXECUTION_RUN_SEND_ACTION_ID_V1, EXECUTION_RUN_START_ACTION_ID_V1, isExecutionRunObservationActionIdV1, isReviewRunStartActionIdV1, REVIEW_NEW_ROUND_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { refuseExecutionRunSendV1 } from '@happier-dev/protocol/actions/actionRefusalDiagnostic';
import { ActionFailureCauseV1Schema, createActionExecuteFailureError, parseActionExecuteFailure, readUnexpectedActionErrorDiagnosticV1, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { carryActionFailureDiagnostic } from '@happier-dev/protocol/actions/executor/actionFailureDiagnostic';
import { readActionFailureEnvelope } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { resolveExecutionRunScope } from '@happier-dev/protocol/actions/executor/sessionScope';
import { isHomeAdmittedPresentUserHostInvocation, isOwnWorkflowStepV1, isPresentUserHostInvocation } from '@happier-dev/protocol/actions/invocationAuthority';
import { readActionWorkflowOriginRunIdV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { isActionEnabledByActionsSettings } from '@happier-dev/protocol/actions/actionSettings';
import { ExecutionRunEnsureOrStartRequestSchema, ExecutionRunEnsureRequestSchema, ExecutionRunActionRequestSchema, ExecutionRunSendRequestSchema } from '@happier-dev/protocol/execution/runs/index';
import { ExecutionRunCancelTurnRequestSchema } from '@happier-dev/protocol/execution/runs/cancelTurn';
import { ExecutionRunGetRequestSchema, ExecutionRunListRequestSchema, readExecutionRunStartRunCreation, withExecutionRunStartFailureDetails, ExecutionRunTransportErrorCodeSchema, type ExecutionRunStartFailureDetailsV1 } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { ExecutionRunLaunchOriginSchema, ExecutionRunStartAdmissionRequestSchema, readExecutionRunBackgroundTaskIdV1 } from '@happier-dev/protocol/execution/runs/startRequest';
import { canSaveOwnTokenReview, canUseLocalRuntimeReviewAccount, carriesNonLocalRequesterAuthority, projectRpcRequesterWorkAttribution, readAdmittedActionRequesterAccountId, withoutSessionOwnerReceipt } from '@/daemon/lifecycle/requesterWorkAttribution';
import { resolveHostRequesterAgentExecutionIdentity, selectHostRequesterExecutionIdentity } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { readRetainedVerifiedExternalActionRequester } from '@/daemon/agentIsolation/verifiedExternalActionRequester';
import { readRequesterAccountActionContext, readRequesterAccountActionTransportContext, readRunRequesterAuthorization } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { createPullRequestComparisonPageReader } from '@/scm/comparisons/readPullRequestComparisonPage';
import { executeScmSourceReadForRequester } from '@/scm/hostingProviders/resolveRefForHost';
import { sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { ExecutionRunTurnStreamCancelRequestSchema, ExecutionRunTurnStreamStartRequestSchema } from '@happier-dev/protocol/execution/runs/streaming';
import { readBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { resolveCatalogAgentConnectedAccountServiceIds } from '@/agent/catalog/registry';
import { ExecutionRunTurnStreamReadRequestSchema, startsRunOnAgentDefaultAccountV1 } from '@happier-dev/protocol/execution/runs/runPrimitives';
import { isExecutionRunWaitingForReopen, normalizeExecutionRunWaitTimeoutMs, waitForExecutionRunTerminal } from '@happier-dev/protocol/execution/runs/waitForTerminal';
import { ProviderErrorCodeV1Schema, ProviderErrorV1Schema } from '@happier-dev/protocol/providers/errors';
import { projectAccountRoleActionRefusalV1 } from '@happier-dev/protocol/prompts/roles/accountRoleActions';
import { resolveExecutionRunImplicitRoleIdV1 } from '@happier-dev/protocol/prompts/roles/builtInRolesV1';
import { createRoleLeftOutFailureV1 } from '@happier-dev/protocol/prompts/roles/roleLeftOutV1';
import { REQUESTER_ACCOUNT_SETTINGS_WITHHELD_V1 } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import { ScmDiffSummaryErrorCodeSchema } from '@happier-dev/protocol/scm/diffSummary';
import { readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import type { ActionExecutorDeps, ActionExecutorContext, ActionExecuteResult, RuntimeActionIdV1, SessionInputCausalPermissionAuthorityV1, RequiredSessionTeamCredentialV1 } from '@happier-dev/protocol';
import { isRuntimeActionIdV1 } from '@happier-dev/protocol/actions/actionIds';
import { isAgentStartActionV1 } from '@happier-dev/protocol/actions/executor/agentStartAdmission';
import { AGENT_START_REFUSAL_CODES_V1 } from '@happier-dev/protocol/account/settings/admitAgentStartV1';
import { WorkflowTargetUnavailableReasonV1Schema } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { projectNativeJsonValueForTransport, sameStrictJsonValue, type JsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { isRecord, readRecord } from '@happier-dev/protocol/inputs/inputRecords';

import type { SimulatorPreviewRoutes } from '@/daemon/devices/simulator/previewRoutes.types';
import type { BrowserDaemonControlRoutes } from '@/daemon/browser/control/routes';
import type { BrowserContextRoutes } from '@/daemon/browser/context/routes';
import type { BrowserAutomationRoutes } from '@/daemon/browser/automation/routes';
import type { BrowserRecordingRoutes } from '@/daemon/browser/recording/routes';
import type { BrowserDiagnosticsActionRoutes } from '@/daemon/browser/diagnostics/actionRoutes';
import type {
  BrowserRecordingComposerAttachInput,
  BrowserRecordingComposerAttachResult,
} from '../../../daemon/recording/attachToComposer';
import type { LocalServicesRuntimeActionRoutes } from '@/daemon/local/services/actions/runtimeActionExecutor';
import type { DaemonPeerMediationObservabilityRuntimeActionContext } from '@/daemon/peer/mediation/observability/runtimeActionExecutor';
import { createDaemonRuntimeActionExecutor, type BrowserUiAutomationRouteOwner } from '@/daemon/runtimeActionExecutor';
import {
  resolveExecutionRunIntentPolicy,
  resolveExecutionRunStartBoundedTimeoutMs,
  validateExecutionRunStartIntentPolicy,
  type ExecutionRunPolicy,
} from '@/agent/executionRuns/policy/executionRunPolicy';
import type { ExecutionRunHostBridgeContract, ExecutionRunRequestBridgeContract } from '@/agent/runtime/bridges/executionRun/executionRunBridgeContract';
import {
  resolveExecutionRunRuntimeBackendId,
  resolveExecutionRunRuntimeBackendTarget,
} from '@/agent/runtime/bridges/executionRun/backendTargets';
import { VoiceAgentError } from '@/agent/voice/agent/VoiceAgentManager';
import { resolveReviewExecutionRunIntentInput } from '@/agent/reviews/resolveReviewExecutionRunIntentInput';
import { resolveCliFeatureDecision } from '@/features/featureDecisionService';
import { normalizeServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { bindRequesterSessionCredentialScope } from '@/persistence';
import { takeRunStartHandoverForSession, type HeldReviewRunKey } from '@/daemon/sessionEncryption/reviewRunKeyHandover';
import type { RunStartEnvironmentV1 } from '@happier-dev/protocol/workflows/workflowRunSignInsV1';
import { readReviewRunRequestV1 } from '@happier-dev/protocol/reviews/reviewRoundBindingV1';
import type { CliServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import {
  createActionSettingsProvider,
  readBoundCliApprovalProfile,
  type RuntimeActionSettingsProvider,
} from '@/settings/actionsSettingsProvider';
import { needsKnownAccountSettings } from '@/settings/accountSettings/unreadAccountSettings';
import type { ProtectedSessionRunSettings } from '@/agent/runtime/lifecycle/sessionHostRequesterSettings';
import type { ExecutionRunPermissionRequestStore } from '@/agent/runtime/bridges/executionRun/executionRunPermissionResponseTarget';
import {
  readExecutionRunWorkflowObservationSink,
} from '@/agent/runtime/bridges/executionRun/executionRunWorkflowObservation';
import { readExecutionRunErrorCode, readExecutionRunErrorMessage, readTeamCredentialRefusal } from '@/agent/runtime/bridges/executionRun/errors';
import { CONNECTED_SERVICE_BINDING_UNSUPPORTED } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { createRequesterSettingsUnavailableError } from '@/settings/secrets/savedSecretOperationContext';

import { buildActionExecutorContextForRpc, type RpcActionExecutor, type RpcActionExecutorContext } from '../_actionDispatchAdapter';
import type { ExecutionRunRpcHandlerContext } from './registerExecutionRunRpcHandlers';
import type { ExecutionRunProjectLaunchContext } from '@/agent/runtime/registry/engineRegistryTypes';

export type ExecutionRunRpcApprovalDeps = Pick<
  ActionExecutorDeps,
  | 'approvalsCreate'
  | 'approvalsGet'
  | 'approvalsList'
  | 'approvalsResolveBlockingDecision'
  | 'approvalsUpdate'
  | 'approvalsWaitForDecision'
  | 'isApprovalExecutionOriginCurrent'
  | 'reviewCommentAction'
  | 'reviewRecords'
>;

type ExecutionRunRpcFailure = Readonly<{
  ok: false;
  error: string;
  errorCode: string;
  details?: unknown;
  failureCause?: ActionFailureCauseV1;
}>;

/** Consume the signed Account-host invocation; neither Run input nor Session origin supplies it. */
function readAdmittedVoiceRunActionInvocation(context: ActionExecutorContext | undefined, actionId: 'execution.run.start' | 'execution.run.ensure' | 'execution.run.ensure_or_start') {
  const binding = context?.externalActionExecutionAuthorization?.binding;
  if (!binding || !('authentication' in binding) || binding.authentication.kind !== 'account'
    || binding.actionId !== actionId || binding.sessionActionOrigin || binding.sessionActionSource || binding.workflowActionOrigin
    || context?.surface !== 'voice' || context.actionCaller?.kind !== 'host') return undefined;
  return { caller: { kind: 'host' as const }, surface: 'voice' as const,
    authority: context.authority ?? 'account_automation' as const };
}

function executionRunSetupFailure(error: unknown, providerFallback?: string): ExecutionRunRpcFailure {
  const refusal = parseActionExecuteFailure(error);
  if (refusal) return refusal;
  const providerCode = ProviderErrorCodeV1Schema.safeParse(
    error && typeof error === 'object' && 'code' in error ? error.code : undefined,
  );
  const provider = ProviderErrorV1Schema.safeParse(error);
  return {
    ok: false,
    errorCode: providerCode.success ? providerCode.data : 'execution_run_failed',
    error: error instanceof Error ? error.message : providerCode.success ? providerFallback ?? providerCode.data : 'Execution setup failed',
    ...(provider.success && provider.data.failureCause ? { failureCause: provider.data.failureCause } : {}),
  };
}

/** The Agent and model a changed reviewer runs on, in the shape caller limits read. */
function readChangedReviewRun(reviewer: ReviewEngineReviewerSelectionV1) {
  const selection = readReviewEngineRunSelectionV1(reviewer.engineId, reviewer);
  if (!selection) return {};
  const { runnerAgentTarget, modelId, teamCredentialModel } = selection;
  const backendTarget = resolveExecutionRunRuntimeBackendTarget(selection.backendTarget);
  const modelSelection = selection.modelSelection ?? undefined;
  return { ...(backendTarget ? { backendTarget } : {}), launch: { runnerAgentTarget, modelId, modelSelection, teamCredentialModel } };
}

/** A caller's own turn: Voice belongs to the present user, not its opener, and any Run to a caller whose limits cover it. */
export function admitExecutionRunCallerTurn(
  run: Parameters<typeof refuseExecutionRunOutsideCallerLimits>[0],
  authority: ActionExecutorContext['authority'],
  caller: ExecutionRunCallerLimits | undefined,
): ExecutionRunRpcFailure | null {
  return run.intent === 'voice_agent' && authority !== 'present_user'
    ? { ok: false, errorCode: 'execution_run_not_allowed', error: 'Voice turns require present-user authority' }
    : refuseExecutionRunOutsideCallerLimits(run, caller);
}
/**
 * Grants the Team visibility a Session-owned Run's selected resource requires,
 * through the Session access owner, after the user confirmed it. The Run keeps
 * its own selection; the parent Session's model and binding are never touched.
 */
export type GrantAttachedRunTeamVisibility = (input: Readonly<{
  sessionId: string;
  teamId: string;
  requiredTeamCredential: RequiredSessionTeamCredentialV1;
  signal?: AbortSignal;
}>) => Promise<Readonly<{ ok: true } | ExecutionRunRpcFailure>>;
// The host bridge owns what a started run reports; this dispatcher only marks
// the successful case, so it reads that shape back instead of restating it.
type ExecutionRunStartResult =
  | (Readonly<{ ok: true }> & Awaited<ReturnType<ExecutionRunHostBridgeContract['start']>>)
  | ExecutionRunRpcFailure;

type ExecutionRunRpcActionDepsParams = Readonly<{
  manager: ExecutionRunRequestBridgeContract;
  context: ExecutionRunRpcActionContext;
  policy: ExecutionRunPolicy;
  isExecutionRunsEnabled: () => boolean;
  registrationEnvironment?: NodeJS.ProcessEnv;
  actionsSettingsProvider?: RuntimeActionSettingsProvider;
  approvalDeps?: Partial<ExecutionRunRpcApprovalDeps>;
}>;

type ExecutionRunRpcActionContext = Pick<ExecutionRunRpcHandlerContext, 'machineId' | 'readHomeServerIdentityId' | 'guestSession'> & Readonly<{
  /** Installed host Account whose Review ports this registration holds. */
  runtimeAccountId?: string;
  projectLaunchContext?: import('@/agent/runtime/registry/engineRegistryTypes').ExecutionRunProjectLaunchContext;
  projectSetupOperation?: import('@/workspaces/projectSetup/projectSetupExecution').ProjectSetupOperationContext;
  /** The handler's fixed authoritative scope; null is the daemon detached scope. */
  sessionId: string | null;
  cwd: string;
  resolveProjectLaunchContext?: (context: RpcActionExecutorContext) => Promise<ExecutionRunProjectLaunchContext | null>;
  serverId?: string;
  serverUrl?: string;
  budgetRegistry?: unknown;
  browserControl?: BrowserDaemonControlRoutes | null;
  browserContext?: BrowserContextRoutes | null;
  browserAutomation?: BrowserAutomationRoutes | null;
  getBrowserUiAutomation?: () => BrowserUiAutomationRouteOwner | null;
  browserDiagnostics?: BrowserDiagnosticsActionRoutes | null;
  browserRecording?: BrowserRecordingRoutes | null;
  // Canonical composer/session-media attach owner for finalized browser recordings. When
  // present, the `browser.recording.attachToComposer` leaf routes the recording's reference-only
  // mediaRef here; absent, the attach leaf stays fail-closed (`browser_recording_route_unavailable`).
  attachBrowserRecordingToComposer?: (
    input: BrowserRecordingComposerAttachInput,
  ) => Promise<BrowserRecordingComposerAttachResult>;
  localServices?: LocalServicesRuntimeActionRoutes | null;
  simulatorPreview?: SimulatorPreviewRoutes | null;
  // PMS-WIRE: the shared peer-mediation observability store + daemon scope, handed across the Api
  // provider bridge from the machine-sync bootstrap (write-path owner) so the read-path executor
  // here returns LIVE flow counters rather than a separate, empty store.
  peerMediationObservability?: DaemonPeerMediationObservabilityRuntimeActionContext | null;
  getServerFeaturesSnapshot?: () => CliServerFeaturesSnapshot | undefined;
  resolveAccountSettings?: ExecutionRunRpcHandlerContext['resolveAccountSettings'];
  readProtectedRunSettings?: ExecutionRunRpcHandlerContext['readProtectedRunSettings'];
  /** Session-owned Run listing dependency, injected by the runtime principal owner. */
  sessionList?: ActionExecutorDeps['sessionList'];
  /** Exact target-host role/context owner for a present-user start. */
  resolveAgentStartContext?: ExecutionRunRpcHandlerContext['resolveAgentStartContext'];
  readPromptCredentials?: () => Promise<import('@/persistence').StoredCredentials | null>;
  resolveOwnAccountActionExecutor?: ExecutionRunRpcHandlerContext['resolveOwnAccountActionExecutor'];
  /** In-process child of an already admitted attached Action. */
  attachedRequesterAuthorization?: ActionExecutorContext['externalActionExecutionAuthorization'];
  readRequesterNativeOfferedModel?: ExecutionRunRpcHandlerContext['readRequesterNativeOfferedModel'];
  readRequesterWorkAttributionV1?: () => Promise<import('@/daemon/lifecycle/requesterWorkAttribution').RequesterWorkAttributionV1 | null>;
  /** Session access owner for a Run's consented Team visibility requirement. */
  grantAttachedRunTeamVisibility?: GrantAttachedRunTeamVisibility;
}>;

function executionRunsDisabled(): ExecutionRunRpcFailure {
  return { ok: false, error: 'Execution runs feature disabled', errorCode: 'execution_run_not_allowed' };
}

function invalidParams(): ExecutionRunRpcFailure {
  return { ok: false, error: 'Invalid params', errorCode: 'execution_run_invalid_action_input' };
}

function executionRunNotFound(): ExecutionRunRpcFailure {
  return { ok: false, error: 'Not found', errorCode: 'execution_run_not_found' };
}

function executionRunScopeMismatch(): ExecutionRunRpcFailure {
  return { ok: false, error: 'Execution-run scope does not match this daemon handler', errorCode: 'execution_run_scope_mismatch' };
}

function runtimeActionResultToExecutionRunActionResponse(
  result: ActionExecuteResult,
): Readonly<{ ok: true; result: unknown } | { ok: false; errorCode: string; error: string; details?: unknown }> {
  return result.ok
    ? { ok: true, result: result.result }
    : result;
}

function readParentRef(raw: unknown, key: 'parentRunId' | 'parentCallId'): string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return '';
  }
  const value = (raw as Record<string, unknown>)[key];
  return typeof value === 'string' ? value.trim() : '';
}

async function unsupportedActionDependency(): Promise<never> {
  throw new Error('action_not_supported_in_execution_run_rpc');
}

// Detached execution-run hosts admit no Session corpus, so `session.list` fails with the
// canonical typed SessionListActionResult failure instead of a thrown generic action error.
async function unsupportedSessionListDependency(): Promise<Readonly<{
  ok: false;
  errorCode: 'unsupported_action';
  error: 'unsupported_action:session.list';
}>> {
  return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action:session.list' };
}

function readPermissionRequestStore(value: unknown): ExecutionRunPermissionRequestStore | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.publishRequest === 'function'
    && typeof candidate.publishRequestAndWait === 'function'
    && typeof candidate.registerResponseTargetHandler === 'function'
    ? value as ExecutionRunPermissionRequestStore
    : null;
}

const runInvocation = Symbol('runInvocation');
type RunInvocation = Pick<ExecutionRunRpcActionContext, 'projectLaunchContext' | 'projectSetupOperation'> & Readonly<{
  protectedSettings?: ProtectedSessionRunSettings;
  requesterQualification?: RunRequesterQualification;
  /** The Discussion key this Session's daemon left for exactly this Review request. */
  heldReviewRunKey?: HeldReviewRunKey;
  heldStartEnvironment?: RunStartEnvironmentV1;
}>;
const personRunStarterAccountId = Symbol('personRunStarterAccountId');
type RunRequesterQualification = Readonly<{
  hasAdmittedRequester: boolean;
  carriedRequester: ReturnType<typeof projectRpcRequesterWorkAttribution>;
  nativeRequester: Parameters<ExecutionRunHostBridgeContract['start']>[0]['nativeRequester'];
}>;

type RunInvocationContext = ActionExecutorContext & Readonly<{
  [runInvocation]?: RunInvocation;
  [personRunStarterAccountId]?: string;
}>;

/** The Account a Run is admitted for. This Session's owner receipt names the host's own Account. */
function readRunAdmission(
  sessionId: string | null,
  caller: RpcActionExecutorContext | undefined,
  authorization?: ActionExecutorContext['externalActionExecutionAuthorization'],
): Pick<ExecutionRunReviewRoundCustody, 'admittedAccountId' | 'admittedWithoutAccount'> {
  const request = withoutSessionOwnerReceipt(sessionId, caller);
  const { rpcSessionAuthorization: receipt, ...withoutReceipt } = request ?? {};
  const sessionReceipt = sessionId !== null && receipt?.kind === 'session.write' && receipt.sessionId === sessionId;
  const admittedAccountId = readAdmittedActionRequesterAccountId(request, authorization) ?? null;
  // A Home that names the owner never sends a start with only this receipt.
  return { admittedAccountId, admittedWithoutAccount: admittedAccountId === null && sessionReceipt
    && !carriesNonLocalRequesterAuthority(withoutReceipt) ? 'session_receipt' : undefined };
}

/**
 * Whose accounts a Run started by another Run's Agent works on, when that Run is kept off this Machine's own sign-in.
 * Its Agent speaks through the Session, so its call names the owner whoever asked. Only the owner's own request does.
 */
function readCallingRunRequester(
  callingRun: ExecutionRunState | null,
  caller: RpcActionExecutorContext | undefined,
  runtimeAccountId: string | undefined,
): ExecutionRunState | undefined {
  if (!callingRun || resolveExecutionRunLaunchAuthority({ run: callingRun, installedAccountId: runtimeAccountId }) !== 'requester') return undefined;
  const asker = caller?.actionRequestAttributionV1?.requester?.accountId;
  return asker !== undefined && asker === runtimeAccountId ? undefined : callingRun;
}

/** Who a Session's Run works for. A person's own request, such as a start in the App, names them only through its admission. */
function readRunRequestAttribution(
  host: ExecutionRunRpcActionContext,
  sessionId: string | null,
  caller: RpcActionExecutorContext | undefined,
  accountId: string | null | undefined,
): ExecutionRunRequestedBy {
  if (caller?.actionRequestAttributionV1) return caller.actionRequestAttributionV1;
  const { serverId } = host;
  // An Agent's call that names nobody comes from an older host: it isn't proof of the owner's own request.
  if (accountId && accountId === host.runtimeAccountId && caller?.authority === 'present_user') return 'account_owner';
  if (!sessionId || !serverId || !accountId || accountId === host.runtimeAccountId) return 'not_named';
  return { requestRef: caller?.actionRequestId ?? randomUUID(), requester: { serverId, accountId },
    persona: { serverId, sessionId }, origin: null };
}

/** The owner's own request, unless something limits it, may do in the Session whatever the Session's mode allows once the Run reports back. */
function readRunRequestAuthority(
  requestedBy: ExecutionRunRequestedBy,
  caller: RpcActionExecutorContext | undefined,
  admitted: SessionInputCausalPermissionAuthorityV1 | undefined,
): Readonly<{ causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1 }> {
  if (admitted) return { causalPermissionAuthority: admitted };
  return requestedBy === 'account_owner' && caller?.callerPermissionMode === undefined && caller?.callerInputConstraints === undefined
    ? { causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'yolo' } } : {};
}

/** A Run's next turn is handed one ceiling, so the mode its caller works in has to be part of it. */
function readRunTurnAuthority(options: Readonly<{
  causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1; effectiveCallerPermissionMode?: string;
}> | undefined): SessionInputCausalPermissionAuthorityV1 | undefined {
  const admitted = options?.causalPermissionAuthority;
  const mode = options?.effectiveCallerPermissionMode;
  return admitted && mode !== undefined ? narrowWorkAuthority(admitted, mode) : admitted;
}

/** The same answer for a Run call its host receives outside the Action executor. */
export function readRpcRunRequestedBy(host: ExecutionRunRpcActionContext, caller: Parameters<typeof buildActionExecutorContextForRpc>[0] | undefined): ExecutionRunRequestedBy {
  const context = buildActionExecutorContextForRpc({ ...caller });
  return readRunRequestAttribution(host, host.sessionId, context, readRunAdmission(host.sessionId, context).admittedAccountId);
}

/** Reconcile an attached start's admitted requester with this host. Launch consumes the result. */
async function qualifyAttachedRunRequester(
  host: ExecutionRunRpcActionContext,
  sessionId: string,
  caller: RpcActionExecutorContext | undefined,
  attachedRequesterAuthorization: ActionExecutorContext['externalActionExecutionAuthorization'],
): Promise<RunRequesterQualification | ExecutionRunRpcFailure> {
  const machineAdmission = caller?.machineAdmission ?? caller?.admittedHostWorkflowRequester;
  const localRoot = caller?.authenticatedLocalRootCustody;
  const binding = attachedRequesterAuthorization?.binding ?? caller?.callerInputAuthorization?.binding;
  const hasAdmittedRequester = !!(binding || machineAdmission || localRoot
    || caller?.requesterWorkAttributionV1 || caller?.requesterSessionBootstrap);
  const carriedRequester = projectRpcRequesterWorkAttribution(attachedRequesterAuthorization
    ? { callerInputAuthorization: attachedRequesterAuthorization } : caller, host.serverId);
  if (!hasAdmittedRequester) return { hasAdmittedRequester, carriedRequester, nativeRequester: undefined };
  let nativeRequester: RunRequesterQualification['nativeRequester'] = null;
  const receiver = machineAdmission ?? binding ?? localRoot;
  const home = host.readHomeServerIdentityId?.();
  if (receiver && receiver.machineId === host.machineId) {
    const identity = resolveHostRequesterAgentExecutionIdentity(selectHostRequesterExecutionIdentity({
      actionContext: { ...caller, externalActionExecutionAuthorization: attachedRequesterAuthorization },
      hostHomeServerIdentityId: home === undefined ? binding?.serverIdentityId ?? localRoot?.serverIdentityId ?? null : home,
      hostCustodianAccountId: machineAdmission?.custodianAccountId ?? binding?.custodianAccountId ?? localRoot?.accountId,
      hostExecutionTarget: { machineId: receiver.machineId, installationId: receiver.installationId },
    }));
    if (identity.kind === 'isolated') nativeRequester = identity;
    // A protected runner's retained signed root was admitted only for this reconciliation.
    else if (readRetainedVerifiedExternalActionRequester(caller?.callerInputAuthorization)) {
      return { ok: false, errorCode: identity.reason, error: identity.reason };
    }
  } else if (!receiver && carriedRequester && host.sessionId === sessionId) {
    // A local Session hop can carry attribution without a Machine receipt.
    // Reuse Session qualification only for its own authenticated principal.
    const sessionRequester = await host.readRequesterWorkAttributionV1?.();
    if (sessionRequester && sameStrictJsonValue(sessionRequester, carriedRequester)) nativeRequester = undefined;
  }
  return { hasAdmittedRequester, carriedRequester, nativeRequester };
}

function readRunInvocation(context?: ActionExecutorContext) {
  return (context as RunInvocationContext | undefined)?.[runInvocation];
}

/** This host stamps the admitted policy. Action input and transport cannot set the private invocation facts. */
function withHostActionsSettings<Context extends ActionExecutorContext>(
  provider: RuntimeActionSettingsProvider,
  context: Context,
  invocation?: RunInvocation,
) {
  return { ...context, [runInvocation]: invocation,
    actionsSettings: invocation?.protectedSettings?.actionsSettingsV1 ?? provider.getActionsSettings() };
}

type ExecutionRunRpcInstalledActionDeps = ActionExecutorDeps & Required<Pick<ActionExecutorDeps,
  'executionRunStart' | 'executionRunGet' | 'executionRunWait' | 'executionRunAction'>>;

export function createExecutionRunRpcActionDeps(params: ExecutionRunRpcActionDepsParams): ExecutionRunRpcInstalledActionDeps {
  const actionsSettingsProvider = params.actionsSettingsProvider ?? createActionSettingsProvider();
  const ensureEnabled = (): ExecutionRunRpcFailure | null => params.isExecutionRunsEnabled()
    ? null
    : executionRunsDisabled();
  // One daemon composition owner serves execution-run actions and plugin API actions. This adapter
  // contributes the execution-run's routes, current UI owner and cached server-feature accessor.
  const runtimeActionExecute = createDaemonRuntimeActionExecutor({
    env: params.registrationEnvironment ?? sessionProcessEnvironment(),
    resolveRouteOwners: () => ({
      ...params.context,
      browserUiAutomation: params.context.getBrowserUiAutomation?.() ?? null,
    }),
    resolveServerFeaturesSnapshot: () => params.context.getServerFeaturesSnapshot?.(),
  });
  let actionDeps: ExecutionRunRpcInstalledActionDeps | null = null;
  let runtimeActionExecutorForRunActions: ReturnType<typeof createActionExecutor> | null = null;

  async function executeRuntimeActionFromRunAction(
    actionId: RuntimeActionIdV1,
    input: unknown,
    context: Readonly<{
      defaultSessionId: string;
      serverId?: string | null;
      authority?: ActionExecutorContext['authority'];
      actionCaller?: ActionExecutorContext['actionCaller'];
      actionRequestAttributionV1: ActionExecutorContext['actionRequestAttributionV1'];
      runtimeAccountId?: string;
      runtimeRunId?: string;
      actionRequestId?: string;
      externalActionCredential?: ActionExecutorContext['externalActionCredential'];
      externalActionExecutionAuthorization?: ActionExecutorContext['externalActionExecutionAuthorization'];
      signExternalActionApprovalInput?: ActionExecutorContext['signExternalActionApprovalInput'];
      externalActionTarget?: ActionExecutorContext['externalActionTarget'];
      defaultSessionMachineId?: string;
      callerPermissionMode?: string | null;
      approvalProfileId?: string | null;
      approvalProfileTeamOrGroupDerived?: boolean;
      causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
    }>,
    protectedSettings?: RunInvocation['protectedSettings'],
  ): Promise<ActionExecuteResult> {
    if (!actionDeps) {
      return { ok: false, errorCode: 'execution_run_failed', error: 'execution_run_action_executor_unavailable' };
    }
    runtimeActionExecutorForRunActions ??= createActionExecutor(actionDeps);
    return await runtimeActionExecutorForRunActions.execute(actionId, input, withHostActionsSettings(actionsSettingsProvider, {
      defaultSessionId: context.defaultSessionId,
      approvalProfileId: context.approvalProfileId ?? null,
      approvalProfileTeamOrGroupDerived: context.approvalProfileTeamOrGroupDerived === true,
      ...(context.serverId ? { serverId: context.serverId } : {}),
      ...(context.authority ? { authority: context.authority } : {}),
      ...(context.actionCaller ? { actionCaller: context.actionCaller } : {}),
      ...(context.actionRequestAttributionV1 ? { actionRequestAttributionV1: context.actionRequestAttributionV1 } : {}),
      ...(context.runtimeAccountId ? { runtimeAccountId: context.runtimeAccountId } : {}),
      ...(context.runtimeRunId ? { runtimeRunId: context.runtimeRunId } : {}),
      ...(context.actionRequestId ? { actionRequestId: context.actionRequestId } : {}),
      ...(context.externalActionCredential ? { externalActionCredential: context.externalActionCredential } : {}),
      ...(context.externalActionExecutionAuthorization
        ? { externalActionExecutionAuthorization: context.externalActionExecutionAuthorization }
        : {}),
      ...(context.signExternalActionApprovalInput
        ? { signExternalActionApprovalInput: context.signExternalActionApprovalInput }
        : {}),
      ...(context.externalActionTarget ? { externalActionTarget: context.externalActionTarget } : {}),
      ...(context.defaultSessionMachineId ? { defaultSessionMachineId: context.defaultSessionMachineId } : {}),
      surface: 'agent',
      authority: context.authority ?? 'account_automation',
      sessionListAccess: 'current_session',
      placement: null,
      ...(context.callerPermissionMode ? { callerPermissionMode: context.callerPermissionMode } : {}),
      ...(context.causalPermissionAuthority
        ? { causalPermissionAuthority: context.causalPermissionAuthority }
        : {}),
    }, { protectedSettings }));
  }

  function readProjectLaunchContext(context?: ActionExecutorContext) {
    return readRunInvocation(context)?.projectLaunchContext ?? params.context.projectLaunchContext;
  }

  /** Decided once for Get, Wait and List: a protected Session shows a requester only their own Runs. */
  function readProtectedObservationAccountId(
    sessionId: string | null,
    caller: RpcActionExecutorContext | undefined,
  ): string | null | undefined {
    let protectedObservationAccountId: string | null | undefined;
    if (sessionId !== null && hasProtectedObservationScope(params.context)) {
      const receipt = caller?.rpcSessionAuthorization;
      const sessionOwner = receipt?.kind === 'session.write' && receipt.authority === 'sessionOwner'
        && receipt.sessionId === sessionId;
      const { runtimeAccountId: _hostAccountId, ...callerIdentity } = caller ?? {};
      protectedObservationAccountId = readAdmittedActionRequesterAccountId(callerIdentity)
        ?? (sessionOwner ? params.context.runtimeAccountId : undefined) ?? null;
    }
    return protectedObservationAccountId;
  }

  function readObservedRun(
    runId: string,
    sessionId: string | null,
    opts: Parameters<NonNullable<ActionExecutorDeps['executionRunGet']>>[2],
    refreshRetained = true,
  ) {
    const protectedObservationAccountId = readProtectedObservationAccountId(sessionId, opts?.runtimeAccountContext);
    return params.manager.getForRequest(runId, sessionId, opts?.requesterWorkAttributionV1,
      { refreshRetained, protectedObservationAccountId });
  }

  function isAuthoritativeScope(sessionId: string | null): boolean {
    return sessionId === params.context.sessionId;
  }

  function readDetachedRunRequester(
    authorization: ActionExecutorContext['externalActionExecutionAuthorization'],
    projectLaunchContext: ExecutionRunProjectLaunchContext | undefined,
  ) {
    if (authorization) {
      const requester = readRequesterAccountActionContext(authorization);
      return { credentials: requester?.credentials, readNativeOfferedModel: requester?.readNativeOfferedModel };
    }
    const bootstrap = projectLaunchContext?.requester?.bootstrap;
    const readNativeOfferedModel = params.context.readRequesterNativeOfferedModel;
    return { credentials: bootstrap?.credentials, readNativeOfferedModel: bootstrap && readNativeOfferedModel
      ? (request: Parameters<typeof readNativeOfferedModel>[1], signal?: AbortSignal) => readNativeOfferedModel(bootstrap, request, signal)
      : undefined };
  }

  async function startAdmittedRun(
    raw: unknown,
    sessionId: string | null,
    actionId: 'execution.run.start' | 'execution.run.ensure_or_start',
    actionOptions?: Parameters<NonNullable<ActionExecutorDeps['executionRunStart']>>[2],
  ): Promise<ExecutionRunStartResult> {
    const classifyFailure = (
      failure: ExecutionRunRpcFailure,
      runCreation: 'noRunCreated' | 'outcomeUnknown',
      error?: unknown,
    ): ExecutionRunRpcFailure => carryActionFailureDiagnostic({
      ...failure,
      details: withExecutionRunStartFailureDetails(failure.details, runCreation,
        error === undefined ? undefined : readUnexpectedActionErrorDiagnosticV1(error).errorClass),
    }, error ?? failure);
    const beforeStart = (failure: ExecutionRunRpcFailure, error?: unknown) => classifyFailure(failure, 'noRunCreated', error);

    // Request-bound recovery belongs to the manager's identity lookup.
    let input = raw;
    if (sessionId !== null && isRecord(raw) && raw.intent === 'side_question' && raw.backendTarget === undefined) {
      const parent = await params.manager.readAppliedBackendTarget?.(sessionId);
      if (parent?.status !== 'applied') return beforeStart({
        ok: false, errorCode: 'execution_run_parent_selection_unavailable', error: 'The Session Agent is unavailable',
        ...(parent?.failureCause ? { failureCause: parent.failureCause } : {}),
      });
      input = { ...raw, backendTarget: parent.backendTarget };
    }
    const parsed = ExecutionRunStartAdmissionRequestSchema.safeParse(input);
    if (!parsed.success) return beforeStart(invalidParams());
    if (
      parsed.data.initialInput?.kind === 'deferred_session_pending'
      && (sessionId === null || actionOptions?.actionCaller?.kind !== 'workflowRun')
    ) {
      return beforeStart(invalidParams());
    }
    const backendTarget = parsed.data.backendTarget ? resolveExecutionRunRuntimeBackendTarget(parsed.data.backendTarget) : null;
    const task = readExecutionRunBackgroundTaskIdV1(parsed.data);
    const usesBackgroundTaskRunner = task !== undefined && task !== 'memory_hints';
    if (!backendTarget && !usesBackgroundTaskRunner) return beforeStart(invalidParams());
    const backendId = backendTarget ? resolveExecutionRunRuntimeBackendId(backendTarget) : undefined;
    let normalizedReviewIntentInput: unknown;
    let hasNormalizedReviewIntentInput = false;
    if (parsed.data.intent === 'review') {
      if (!backendId) return beforeStart(invalidParams());
      const reviewInput = resolveReviewExecutionRunIntentInput(parsed.data.intentInput, {
        engineId: backendId,
        instructions: parsed.data.instructions ?? '',
      });
      if (reviewInput.kind === 'invalid') {
        return beforeStart({
          ok: false,
          error: 'Invalid review intentInput; omit it for a default prompt review or provide a valid review start or follow-up payload',
          errorCode: 'execution_run_invalid_action_input',
        });
      }
      if (reviewInput.kind === 'review_start') {
        normalizedReviewIntentInput = reviewInput.input;
        hasNormalizedReviewIntentInput = true;
      }
    }
    const intentPolicy = resolveExecutionRunIntentPolicy(parsed.data.intent);
    if (intentPolicy.requiredFeatureId) {
      const featureId = intentPolicy.requiredFeatureId;
      const serverSnapshot = params.context.getServerFeaturesSnapshot?.();
      const featureDecision = resolveCliFeatureDecision({ featureId, serverSnapshot });

      if (featureDecision.state !== 'enabled') {
        return beforeStart({
          ok: false,
          error: featureId === 'voice' || featureId.startsWith('voice.')
            ? 'Voice feature disabled'
            : 'Feature disabled',
          errorCode: 'execution_run_not_allowed',
          details: {
            featureId,
            blockedBy: featureDecision.blockedBy,
            blockerCode: featureDecision.blockerCode,
          },
        });
      }
    }
    const policyValidation = validateExecutionRunStartIntentPolicy({
      intent: parsed.data.intent,
      permissionMode: parsed.data.permissionMode,
      retentionPolicy: parsed.data.retentionPolicy,
      runClass: parsed.data.runClass,
      ioMode: parsed.data.ioMode,
    });
    if (!policyValidation.ok) {
      return beforeStart(policyValidation);
    }
    if (intentPolicy.startPreflight) {
      if (!backendId) return beforeStart(invalidParams());
      const preflight = await intentPolicy.startPreflight({
        backendId,
        intentInput: parsed.data.intentInput,
        cwd: params.context.cwd,
        env: sessionProcessEnvironment(),
      });
      if (!preflight.ok) {
        return beforeStart(preflight);
      }
    }
    if (!params.policy.allowIoModes.has(parsed.data.ioMode)) {
      return beforeStart({ ok: false, error: 'Unsupported ioMode', errorCode: 'execution_run_not_allowed' });
    }

    const parentRunId = readParentRef(raw, 'parentRunId');
    const parentCallId = readParentRef(raw, 'parentCallId');
    const invocation = readRunInvocation(actionOptions?.runtimeAccountContext);
    const projectLaunchContext = readProjectLaunchContext(actionOptions?.runtimeAccountContext);
    const projectSetupOperation = invocation?.projectSetupOperation ?? params.context.projectSetupOperation;
    let accountSettings: Record<string, unknown> | null;
    try {
      accountSettings = invocation?.protectedSettings ?? await params.context.resolveAccountSettings?.() ?? null;
    } catch (error) {
      return beforeStart(executionRunSetupFailure(error), error);
    }

    try {
      const permissionRequestStore = readPermissionRequestStore(actionOptions?.permissionRequestStore);
      if (actionOptions?.permissionRequestStore !== undefined && !permissionRequestStore) {
        return beforeStart(invalidParams());
      }
      const workflowObservationSink = readExecutionRunWorkflowObservationSink(
        actionOptions?.workflowObservationSink,
      );
      if (actionOptions?.workflowObservationSink !== undefined && !workflowObservationSink) {
        return beforeStart(invalidParams());
      }
      if (workflowObservationSink && !parsed.data.localInputId) {
        return beforeStart(invalidParams());
      }
      // Qualify the admitted requester once, before any Session effect.
      const caller: (RpcActionExecutorContext & RunInvocationContext) | undefined = actionOptions?.runtimeAccountContext;
      const callingRunId = actionOptions?.agentStartContext?.caller.kind === 'session'
        && actionOptions.agentStartContext.caller.sessionId === sessionId
        ? actionOptions.agentStartContext.attachedCallerRunId : undefined;
      const callingRunRequester = callingRunId
        ? readCallingRunRequester(await params.manager.getForRequest(callingRunId, sessionId, actionOptions?.requesterWorkAttributionV1),
          caller, params.context.runtimeAccountId) : undefined;
      const attachedRequesterAuthorization = sessionId === null ? undefined : params.context.attachedRequesterAuthorization
        ?? (callingRunRequester ? callingRunRequester.executionAuthorization : actionOptions?.externalActionExecutionAuthorization);
      const starterAccountId = callingRunRequester ? callingRunRequester.personStarterAccountId : caller?.[personRunStarterAccountId];
      const admittedWorkflowRun = caller && readActionWorkflowOriginRunIdV1(caller);
      const openedRequester = readRequesterAccountActionTransportContext(attachedRequesterAuthorization);
      const qualification = sessionId === null || callingRunRequester ? undefined
        : invocation?.requesterQualification
          ?? await qualifyAttachedRunRequester(params.context, sessionId, caller, attachedRequesterAuthorization);
      if (qualification && 'ok' in qualification) return beforeStart(qualification);
      const nativeRequester = callingRunRequester ? callingRunRequester.nativeRequester : qualification?.nativeRequester;
      // A detached Run belongs to the admitted requester it runs for, including a local child's
      // carried Action. The same choice selects its Account settings and defaults.
      const runRequester = readRequesterAccountActionContext(readRunRequesterAuthorization({
        callerInputAuthorization: caller?.callerInputAuthorization,
        localActionContext: { externalActionExecutionAuthorization: actionOptions?.externalActionExecutionAuthorization } }));
      const requesterWorkAttributionV1 = callingRunRequester ? callingRunRequester.requesterWorkAttributionV1 : sessionId === null ? actionOptions?.requesterWorkAttributionV1
        ?? (runRequester ? projectRpcRequesterWorkAttribution({ callerInputAuthorization: runRequester.authorization },
          params.context.serverId) : undefined)
        : qualification?.carriedRequester
          ?? (!qualification?.hasAdmittedRequester && params.context.sessionId === sessionId
            ? await params.context.readRequesterWorkAttributionV1?.() : undefined)
          ?? actionOptions?.requesterWorkAttributionV1;
      const { replay } = parsed.data;
      if (replay?.kind === 'side_question.v1' && replay.sessionId) {
        // An attached question is about its own Session.
        if (sessionId !== null) return beforeStart(invalidParams());
        // The Session is read with the person's own sign-in, past the limits of an Agent, a Workflow or a token.
        if (!isSideQuestionAsker(requesterWorkAttributionV1?.accountId, caller && { ...caller, requesterWorkAttributionV1 }, 'execution.run.start')) {
          return beforeStart({ ok: false, errorCode: 'present_user_required', error: 'Only a person can ask about a Session outside it' });
        }
      }
      const runAdmission = callingRunRequester ? { admittedAccountId: callingRunRequester.admittedAccountId,
        admittedWithoutAccount: callingRunRequester.admittedWithoutAccount } : readRunAdmission(sessionId, caller,
        attachedRequesterAuthorization ?? actionOptions?.externalActionExecutionAuthorization);
      if (parsed.data.teamCredentialSessionBindingConsent?.sessionId !== undefined
          && parsed.data.teamCredentialSessionBindingConsent.sessionId !== sessionId) {
        return beforeStart(invalidParams());
      }
      // The Run's Team selection is its own binding (`PLAN.md` §2.3): it travels
      // with the Run to its broker open and is never committed to the parent
      // Session. Only a Team-visibility requirement the user confirmed touches
      // the parent, and only its access, through the Session access owner.
      const consent = parsed.data.teamCredentialSessionBindingConsent;
      if (sessionId !== null && parsed.data.teamCredentialModel && consent) {
        const grantVisibility = params.context.grantAttachedRunTeamVisibility;
        if (!grantVisibility) {
          return beforeStart({
            ok: false,
            error: 'Session access owner is unavailable',
            errorCode: 'execution_run_team_session_binding_unavailable',
          });
        }
        let granted: Awaited<ReturnType<GrantAttachedRunTeamVisibility>>;
        try {
          granted = await grantVisibility({
            sessionId, teamId: consent.teamId,
            ...(actionOptions?.signal ? { signal: actionOptions.signal } : {}),
            requiredTeamCredential: {
              resourceId: parsed.data.teamCredentialModel.resourceId,
              expectedResourceRevision: parsed.data.teamCredentialModel.expectedResourceRevision,
              deliveryMode: parsed.data.teamCredentialModel.deliveryMode,
            },
          });
        } catch (error) {
          return beforeStart({
            ok: false,
            error: error instanceof Error ? error.message : 'Team visibility grant failed',
            errorCode: 'execution_run_team_session_binding_rejected',
          }, error);
        }
        if (!granted.ok) {
          const cause = granted.failureCause;
          const refusal = readTeamCredentialRefusal({
            code: granted.errorCode,
            reason: cause && 'nativeErrorReason' in cause ? cause.nativeErrorReason : undefined,
          });
          return beforeStart(refusal ? carryActionFailureDiagnostic({
            ...granted, details: { ...readRecord(granted.details), reason: refusal.reason },
          }, granted) : granted);
        }
      }
      const {
        teamCredentialSessionBindingConsent: _teamCredentialSessionBindingConsent,
        // Nonsecret custody facts are still host-only. A passthrough public
        // request must not acquire identity merely by naming the internal field.
        actionRequestId: _callerActionRequestId,
        actionRequestAttributionV1: _callerActionRequestAttribution,
        fanoutIndex,
        requesterWorkAttributionV1: _callerAttribution,
        requesterExecutionAuthorization: _callerRequesterExecutionAuthorization,
        requesterReviewPorts: _callerRequesterReviewPorts,
        installedReviewCustody: _callerInstalledReviewCustody,
        nativeRequester: _callerNativeRequester,
        projectLaunchContext: _callerProjectLaunchContext,
        admittedWithoutAccount: _callerAdmittedWithoutAccount,
        projectSetupOperation: _callerProjectSetupOperation,
        runReportPolicy: _callerRunReportPolicy,
        personStarterAccountId: _callerPersonStarterAccountId,
        ownWorkflowStep: _callerOwnWorkflowStep,
        admittedAccountId: _callerAdmittedAccountId,
        reviewVerification: _callerReviewVerification,
        startedCrewRow: _callerStartedCrewRow,
        actionInvocation: _callerActionInvocation,
        approvalProfileTeamOrGroupDerived: _callerApprovalProfileTeamOrGroupDerived,
        nativeSandbox,
        codingPromptBehaviorOverrides,
        ...runStartRequest
      } = parsed.data;
      const requester = sessionId === null
        ? readDetachedRunRequester(actionOptions?.externalActionExecutionAuthorization, projectLaunchContext) : undefined;
      // Work with captured requester custody reads through that Account.
      let promptCredentials = attachedRequesterAuthorization
        ? openedRequester?.credentials
        : sessionId === null && actionOptions?.externalActionExecutionAuthorization
          ? requester?.credentials
          : requester?.credentials ?? await params.context.readPromptCredentials?.() ?? undefined;
      if (promptCredentials && !promptCredentials.requesterSessionCredentialScope) {
        // Ordinary Session credentials also need their captured Home. Missing
        // custody stays unavailable; memory preparation must not select ambient state.
        promptCredentials = params.context.serverId && params.context.serverUrl
          ? bindRequesterSessionCredentialScope({ ...promptCredentials }, {
            serverId: params.context.serverId,
            serverHttpBaseUrl: normalizeServerHttpBaseUrl(params.context.serverUrl),
          })
          : undefined;
      }
      // Decide once whether this Review Run may spend the installed Account's
      // Review ports; materialization and settlement consume the stamp.
      const reviewRound = isRecord(parsed.data.intentInput) ? parsed.data.intentInput.reviewRound : undefined;
      const reviewBound = parsed.data.intent === 'review' || reviewRound !== undefined;
      const reviewCaller = actionOptions?.runtimeAccountContext
        ?? { ...actionOptions, serverId: actionOptions?.serverId ?? params.context.serverId };
      const reviewAccountId = params.context.runtimeAccountId ?? null;
      const installedReviewCustodyRefused = reviewBound && (callingRunRequester !== undefined
        || !await canUseLocalRuntimeReviewAccount(reviewCaller, reviewAccountId, params.context.serverId)
        && !await canSaveOwnTokenReview(reviewCaller, reviewAccountId, params.context.serverId,
          isRecord(reviewRound) ? reviewRound : undefined));
      const requesterReviewPorts = invocation?.heldReviewRunKey ? bindRequesterReviewRunPorts({ held: invocation.heldReviewRunKey }) : undefined;
      const requestedBy = readRunRequestAttribution(params.context, sessionId, caller, runAdmission.admittedAccountId);
      const startCaller = usesBackgroundTaskRunner ? actionOptions : caller?.admittedWorkflowStepStart ? caller : undefined;
      const detachedStartEnvironments = runRequester?.runSignIns?.startEnvironments;
      const hasStartEnvironmentReceipt = invocation?.heldStartEnvironment?.receipt !== undefined
        || (Array.isArray(detachedStartEnvironments) && detachedStartEnvironments.some(environment => environment.receipt !== undefined));
      const workflowStep = actionOptions?.actionCaller?.kind === 'workflowRun';
      const started = await params.manager.start({
        ...runStartRequest,
        ...(requesterReviewPorts ? { requesterReviewPorts } : {}),
        requestedBy,
        ...(isOwnWorkflowStepV1(actionOptions?.actionCaller) ? { ownWorkflowStep: true as const } : {}),
        ...(starterAccountId ? { personStarterAccountId: starterAccountId } : {}),
        ...(actionOptions?.startedCrewRow ? { startedCrewRow: actionOptions.startedCrewRow } : {}),
        ...(installedReviewCustodyRefused ? { installedReviewCustody: 'refused' as const } : {}),
        ...(caller?.reviewVerification ? { reviewVerification: caller.reviewVerification } : {}),
        ...(sessionId === null && nativeSandbox !== undefined ? { nativeSandbox } : {}),
        ...(parsed.data.intent === 'voice_agent' ? {
          actionInvocation: readAdmittedVoiceRunActionInvocation(actionOptions, actionId),
        } : {}),
        approvalProfileId: runStartRequest.approvalProfileId === undefined && sessionId !== null
          ? actionOptions?.approvalProfileId : runStartRequest.approvalProfileId,
        approvalProfileTeamOrGroupDerived: actionOptions?.approvalProfileTeamOrGroupDerived === true,
        signal: parsed.data.intent === 'voice_agent' || usesBackgroundTaskRunner || params.context.attachedRequesterAuthorization
          ? actionOptions?.signal : undefined,
        ...(projectLaunchContext ? { projectLaunchContext } : {}),
        ...(projectSetupOperation ? { projectSetupOperation } : {}),
        accountSettings,
        ...(requesterWorkAttributionV1 ? { requesterWorkAttributionV1 } : {}),
        ...runAdmission,
        ...(nativeRequester !== undefined ? { nativeRequester } : {}),
        // The accepted Action context supplies role content and write policy;
        // the public request carries identity only.
        resolvedRole: parsed.data.roleId
          ? actionOptions?.startedCrewRole ?? actionOptions?.agentStartContext?.roles[parsed.data.roleId]
          : undefined,
        promptCredentials,
        admittedRunPromptBehaviorOverrides: admittedWorkflowRun ? codingPromptBehaviorOverrides : undefined,
        ...(attachedRequesterAuthorization ? { requesterExecutionAuthorization: attachedRequesterAuthorization } : {}),
        ...(parsed.data.intent === 'side_question' && sessionId
          ? { launchOrigin: { kind: 'session' as const, sessionId } } : {}),
        // Detached admission uses the accepted requester's private catalog owner.
        // Attached Runs acquire their reader from the retained Session snapshot.
        readNativeOfferedModel: requester?.readNativeOfferedModel,
        workspaceWrites: parsed.data.workspaceWrites ?? actionOptions?.workspaceWrites,
        workDepth: actionOptions?.workDepth ?? 0,
        // The outer Action/RPC scope is authoritative; a passthrough field in
        // the nested start request must not select a second scope.
        sessionId,
        backendTarget: backendTarget ?? undefined,
        ...(hasNormalizedReviewIntentInput ? { intentInput: normalizedReviewIntentInput } : {}),
        ...readRunRequestAuthority(requestedBy, caller, actionOptions?.causalPermissionAuthority),
        ...(actionOptions?.actionRequestId && (workflowStep || hasStartEnvironmentReceipt)
          ? { actionRequestId: actionOptions.actionRequestId,
              ...(workflowStep && typeof fanoutIndex === 'number' ? { fanoutIndex } : {}) }
          : {}),
        ...(permissionRequestStore
          ? { getPermissionRequestStore: () => permissionRequestStore }
          : {}),
        ...(workflowObservationSink ? { workflowObservationSink } : {}),
        // Explicitly replace any passthrough request field with host-only proof.
        workerUpdateParentRunId: callingRunId,
        workflowRunId: actionOptions?.workflowRunId,
        workflowScope: actionOptions?.workflowScope,
        workflowOriginSessionId: readAdmittedWorkflowOriginSessionId(sessionId, actionOptions),
        ...(() => {
          const boundedTimeoutMs = resolveExecutionRunStartBoundedTimeoutMs({
            policy: params.policy,
            intent: parsed.data.intent,
          });
          return typeof boundedTimeoutMs === 'number' ? { boundedTimeoutMs } : {};
        })(),
        ...(parentRunId ? { parentRunId } : {}),
        ...(parentCallId ? { parentCallId } : {}),
      }, invocation?.heldStartEnvironment
        ? { ...startCaller, heldStartEnvironment: invocation.heldStartEnvironment }
        : startCaller);
      return { ok: true, ...started };
    } catch (error) {
      const actionRefusal = parseActionExecuteFailure(error);
      if (usesBackgroundTaskRunner && actionRefusal) return beforeStart(actionRefusal, error);
      const errorDetails = error && typeof error === 'object'
        ? (error as { details?: unknown }).details
        : undefined;
      const rawDetails = withExecutionRunStartFailureDetails(errorDetails,
        readExecutionRunStartRunCreation(errorDetails), readUnexpectedActionErrorDiagnosticV1(error).errorClass);
      const runCreation = readExecutionRunStartRunCreation(rawDetails);
      const roleRefusal = projectAccountRoleActionRefusalV1(error);
      if (roleRefusal) return classifyFailure({ ...roleRefusal, details: rawDetails }, runCreation, error);
      if (actionRefusal?.errorCode === 'requester_account_material_unavailable') {
        return classifyFailure({ ...actionRefusal, details: rawDetails }, runCreation, error);
      }
      const teamRefusal = readTeamCredentialRefusal(error);
      if (teamRefusal) {
        return classifyFailure({ ok: false, errorCode: teamRefusal.code, error: readExecutionRunErrorMessage(error),
          details: { ...rawDetails, reason: teamRefusal.reason } }, runCreation, error);
      }
      const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
      if (typeof code === 'string' && (AGENT_START_REFUSAL_CODES_V1 as readonly string[]).includes(code)) {
        return classifyFailure({ ok: false, errorCode: code, error: code,
          ...(rawDetails !== undefined ? { details: rawDetails } : {}) }, runCreation, error);
      }

      if (code === 'execution_run_not_allowed') {
        return classifyFailure({
          ok: false,
          error: error instanceof Error ? error.message : 'Execution run is not allowed in this scope',
          errorCode: 'execution_run_not_allowed',
          ...(rawDetails !== undefined ? { details: rawDetails } : {}),
        }, runCreation, error);
      }
      const providerErrorCode = ProviderErrorCodeV1Schema.safeParse(code);
      if (providerErrorCode.success) {
        return classifyFailure({
          ...executionRunSetupFailure(error, 'Provider launch failed'),
          ...(rawDetails !== undefined ? { details: rawDetails } : {}),
        }, runCreation, error);
      }
      const runErrorCode = readExecutionRunErrorCode(error);
      if (error instanceof VoiceAgentError || runErrorCode === CONNECTED_SERVICE_BINDING_UNSUPPORTED) {
        return classifyFailure({
          ok: false,
          error: error instanceof VoiceAgentError ? error.message : readExecutionRunErrorMessage(error),
          errorCode: error instanceof VoiceAgentError ? error.code : CONNECTED_SERVICE_BINDING_UNSUPPORTED,
          ...(rawDetails !== undefined ? { details: rawDetails } : {}),
        }, runCreation, error);
      }
      const transportCode = ExecutionRunTransportErrorCodeSchema.safeParse(code);
      const scmErrorCode = ScmDiffSummaryErrorCodeSchema.safeParse(code);
      const refusalCode = scmErrorCode.success ? scmErrorCode.data
        : transportCode.success ? undefined : readRpcErrorCode(error);
      if (refusalCode) {
        return classifyFailure({
          ok: false,
          // A Run's coded refusal says why, with secrets masked. Any other error sends only its code.
          error: error && typeof error === 'object' && 'executionRunErrorCode' in error ? readExecutionRunErrorMessage(error, refusalCode) : refusalCode,
          errorCode: refusalCode,
          ...(rawDetails !== undefined ? { details: rawDetails } : {}),
        }, runCreation, error);
      }
      // A producer's closed cause, such as the parent's model refusal, rides the refusal unchanged.
      const failureCause = ActionFailureCauseV1Schema.safeParse(
        error && typeof error === 'object' ? (error as { failureCause?: unknown }).failureCause : undefined);
      return classifyFailure({
        ok: false,
        error: error instanceof Error ? error.message : 'Execution failed',
        errorCode: transportCode.success ? transportCode.data : 'execution_run_failed',
        ...(rawDetails !== undefined ? { details: rawDetails } : {}),
        ...(failureCause.success ? { failureCause: failureCause.data } : {}),
      }, runCreation, error);
    }
  }

  actionDeps = {
    // This executor is already running inside the exact V2-capable daemon
    // owner. Remote callers perform exact-machine capability preflight before
    // reaching it; local daemon composition must not recursively probe itself.
    executionRunCheckProtocolV2: async () => ({ ok: true }),
    executionRunStart: async (sessionId, request, actionOptions) => {
      const disabled = ensureEnabled();
      if (disabled) {
        return {
          ...disabled,
          details: withExecutionRunStartFailureDetails(disabled.details, 'noRunCreated'),
        };
      }
      if (!isAuthoritativeScope(sessionId)) {
        const mismatch = executionRunScopeMismatch();
        return {
          ...mismatch,
          details: withExecutionRunStartFailureDetails(mismatch.details, 'noRunCreated'),
        };
      }
      const started = await startAdmittedRun(request, sessionId, 'execution.run.start', actionOptions);
      if (started.ok && params.context.machineId) actionOptions?.onStartMachine?.(params.context.machineId);
      return started.ok
        ? {
            runId: started.runId,
            callId: started.callId,
            sidechainId: started.sidechainId,
            ...(started.requestedConfiguration
              ? { requestedConfiguration: started.requestedConfiguration }
              : {}),
            ...(started.preparedInstructionsFor ? { preparedInstructionsFor: started.preparedInstructionsFor } : {}),
            ...(started.voiceImageDestination && started.actionInvocation?.authority === 'present_user'
              ? { voiceImageDestination: started.voiceImageDestination } : {}),
            ...(started.voiceReady && started.actionInvocation?.authority === 'present_user'
              ? { voiceReady: started.voiceReady } : {}),
            ...(started.actionInvocation ? { actionInvocation: started.actionInvocation } : {}),
          }
        : started;
    },
    executionRunList: async (sessionId, request, opts) => {
      const disabled = ensureEnabled();
      if (disabled) return disabled;
      if (!isAuthoritativeScope(sessionId)) return executionRunScopeMismatch();
      await params.manager.recoverRetainedRuns();
      const listRequest = ExecutionRunListRequestSchema.parse(request);
      const runs = params.manager.listPublicForRequest(listRequest, sessionId, opts?.requesterWorkAttributionV1,
        readProtectedObservationAccountId(sessionId, opts?.runtimeAccountContext));
      return runs ? { runs } : executionRunNotFound();
    },
    executionRunGet: async (sessionId, request, opts) => {
      const disabled = ensureEnabled();
      if (disabled) return disabled;
      if (!isAuthoritativeScope(sessionId)) return executionRunScopeMismatch();
      const parsed = ExecutionRunGetRequestSchema.parse(request);
      const admittedRun = await readObservedRun(parsed.runId, sessionId, opts);
      if (!admittedRun) return executionRunNotFound();
      opts?.signal?.throwIfAborted();
      if (parsed.waitForInputId && opts?.permissionRequestStore !== undefined) {
        const store = readPermissionRequestStore(opts.permissionRequestStore);
        if (!store || !opts.workflowRunId || !params.manager.rebindWorkflowInputPermissionRequestStore(parsed.runId, {
          workflowRunId: opts.workflowRunId, localInputId: parsed.waitForInputId, store,
        })) return invalidParams();
      }
      if (parsed.waitForOutput) await params.manager.waitForOutput(parsed.runId, parsed.waitForOutput, opts?.signal);
      const observedInputTurn = parsed.waitForInputId
        ? await params.manager.waitForInputTurn(parsed.runId, parsed.waitForInputId, opts?.signal)
        : null;
      if (observedInputTurn && 'refusedCode' in observedInputTurn) {
        return { ok: false, errorCode: observedInputTurn.refusedCode, error: `The Run didn't take this message: ${observedInputTurn.refusedCode}` };
      }
      const run = parsed.waitForOutput || parsed.waitForInputId
        ? await readObservedRun(parsed.runId, sessionId, opts, false)
        : admittedRun;
      if (!run) return executionRunNotFound();
      const projected = await projectExecutionRunGetResponse(run, parsed, params.manager);
      const attention = projected.run.attention;
      const questionRequestIds = attention?.kind === 'user_action_required' ? attention.requestIds : attention?.questionRequestIds;
      const questionOffers = sessionId === null && parsed.includeStructured === true && questionRequestIds?.length
        ? params.manager.projectDetachedQuestionOffers(run, questionRequestIds) : [];
      const response = {
        ...projected,
        ...(questionOffers.length ? { questionOffers } : {}),
        ...(run.launch?.startEnvironment?.receipt
          && (projected.run.lifecycle?.state === 'recoverable_with_input' || projected.run.lifecycle?.state === 'recoverable')
          ? { startEnvironmentReceipt: run.launch.startEnvironment.receipt } : {}),
      };
      if (!observedInputTurn) return response;
      const projectedTurns = response.run.inputTurns;
      return {
        ...response,
        run: {
          ...response.run,
          inputTurns: {
            occurrenceId: observedInputTurn.occurrenceId,
            ...(projectedTurns?.occurrenceId === observedInputTurn.occurrenceId && projectedTurns.current
              ? { current: projectedTurns.current }
              : {}),
            last: observedInputTurn.turn,
          },
        },
      };
    },
    detachedExecutionRunSend: async (sessionId, request, actionOptions) => {
      const disabled = ensureEnabled();
      if (disabled) return disabled;
      if (!isAuthoritativeScope(sessionId)) return executionRunScopeMismatch();
      const parsed = ExecutionRunSendRequestSchema.parse(request);
      const run = await params.manager.getForRequest(parsed.runId, sessionId, actionOptions?.requesterWorkAttributionV1, { refreshRetained: true });
      if (!run) return executionRunNotFound();
      if (sessionId !== null) {
        // Ordinary attached input uses Session Pending. Exact recovery takes
        // the same checkpoint lifecycle decision the host publishes to callers.
        const lifecycle = run.intent === 'side_question' ? undefined : params.manager.projectPublicState(run).lifecycle?.state;
        const recoverable = lifecycle === 'recoverable_with_input';
        const canSend = run.intent === 'side_question'
          ? run.promoted === true
          : parsed.resume === true && parsed.localInputId !== undefined && recoverable;
        if (!canSend) {
          return refuseExecutionRunSendV1(recoverable ? 'not_continuing'
            : run.status === 'running' && run.intent !== 'side_question' ? 'working'
              : lifecycle === 'recoverable' && isExecutionRunWaitingForReopen(run) ? 'waiting' : 'closed');
        }
      }
      const refusal = admitExecutionRunCallerTurn(run, actionOptions?.authority, actionOptions?.runtimeAccountContext);
      if (refusal) return refusal;
      const permissionRequestStore = readPermissionRequestStore(actionOptions?.permissionRequestStore);
      if (actionOptions?.permissionRequestStore !== undefined && !permissionRequestStore) {
        return { ok: false, errorCode: 'execution_run_invalid_action_input', error: 'Invalid interaction target' };
      }
      const workflowObservationSink = readExecutionRunWorkflowObservationSink(
        actionOptions?.workflowObservationSink,
      );
      if (actionOptions?.workflowObservationSink !== undefined && !workflowObservationSink) {
        return { ok: false, errorCode: 'execution_run_invalid_action_input', error: 'Invalid Workflow observation target' };
      }
      if (workflowObservationSink && !parsed.localInputId) {
        return { ok: false, errorCode: 'execution_run_invalid_action_input', error: 'Workflow observation requires an exact local input id' };
      }
      const projectLaunchContext = readProjectLaunchContext(actionOptions?.runtimeAccountContext);
      const requestedBy = readRunRequestAttribution(params.context, sessionId, actionOptions?.runtimeAccountContext,
        readRunAdmission(sessionId, actionOptions?.runtimeAccountContext, actionOptions?.externalActionExecutionAuthorization).admittedAccountId);
      const startEnvironment = readRunInvocation(actionOptions?.runtimeAccountContext)?.heldStartEnvironment;
      const sent = await params.manager.send(parsed.runId, {
        ...(startEnvironment ? { startEnvironment } : {}),
        admittedRun: run,
        message: parsed.message,
        resume: parsed.resume,
        delivery: parsed.delivery,
        requestedBy,
        ...(projectLaunchContext ? { projectLaunchContext } : {}),
        ...(parsed.localInputId ? { localInputId: parsed.localInputId } : {}),
        ...(actionOptions?.actionRequestId ? { actionRequestId: actionOptions.actionRequestId } : {}),
        ...(parsed.resultContract ? { resultContract: parsed.resultContract } : {}),
        ...(parsed.structuredInput ? { structuredInput: parsed.structuredInput } : {}),
        ...(actionOptions?.effectiveCallerPermissionMode === undefined || actionOptions.causalPermissionAuthority
          ? readRunRequestAuthority(requestedBy, actionOptions?.runtimeAccountContext, readRunTurnAuthority(actionOptions)) : {}),
        ...(actionOptions?.effectiveCallerPermissionMode !== undefined
          ? { effectiveCallerPermissionMode: actionOptions.effectiveCallerPermissionMode }
          : {}),
        ...(actionOptions?.signal ? { signal: actionOptions.signal } : {}),
        ...(permissionRequestStore ? { permissionRequestStore } : {}),
        ...(workflowObservationSink ? { workflowObservationSink } : {}),
      });
      if (!sent.ok) {
        return {
          ok: false,
          error: sent.error ?? 'Send failed',
          errorCode: sent.errorCode ?? 'execution_run_failed',
          ...(sent.details ? { details: sent.details } : {}),
          ...(sent.failureCause ? { failureCause: sent.failureCause } : {}),
        };
      }
      return { ok: true };
    },
    executionRunEnsure: async (sessionId, request, actionOptions) => {
      const disabled = ensureEnabled();
      if (disabled) return disabled;
      if (!isAuthoritativeScope(sessionId)) return executionRunScopeMismatch();
      const parsed = ExecutionRunEnsureRequestSchema.parse(request);
      const admittedRun = await params.manager.getForRequest(parsed.runId, sessionId, actionOptions?.requesterWorkAttributionV1, { refreshRetained: true });
      if (!admittedRun) return executionRunNotFound();
      const refusal = refuseExecutionRunOutsideCallerLimits(admittedRun, actionOptions?.runtimeAccountContext);
      if (refusal) return refusal;
      const projectLaunchContext = readProjectLaunchContext(actionOptions?.runtimeAccountContext);
      const ensured = await params.manager.ensure(parsed.runId, {
        admittedRun,
        actionInvocation: readAdmittedVoiceRunActionInvocation(actionOptions, 'execution.run.ensure'),
        ...(actionOptions?.externalActionExecutionAuthorization
          ? { executionAuthorization: actionOptions.externalActionExecutionAuthorization } : {}),
        resume: parsed.resume,
        ...(actionOptions?.signal ? { signal: actionOptions.signal } : {}),
        ...(projectLaunchContext ? { projectLaunchContext } : {}),
        ...(actionOptions?.causalPermissionAuthority
          ? { causalPermissionAuthority: actionOptions.causalPermissionAuthority }
          : {}),
      });
      if (!ensured.ok) {
        return {
          ok: false,
          error: ensured.error ?? 'Ensure failed',
          ...(ensured.errorCode ? { errorCode: ensured.errorCode } : {}),
          ...(ensured.details ? { details: ensured.details } : {}),
        };
      }
      return { ok: true, ...(ensured.actionInvocation ? { actionInvocation: ensured.actionInvocation } : {}) };
    },
    executionRunEnsureOrStart: async (sessionId, request, actionOptions) => {
      const disabled = ensureEnabled();
      if (disabled) return disabled;
      if (!isAuthoritativeScope(sessionId)) return executionRunScopeMismatch();
      const parsed = ExecutionRunEnsureOrStartRequestSchema.parse(request);
      const runId = typeof parsed.runId === 'string' ? parsed.runId.trim() : '';
      if (runId) {
        const admittedRun = await params.manager.getForRequest(runId, sessionId, actionOptions?.requesterWorkAttributionV1, { refreshRetained: true });
        if (!admittedRun) return executionRunNotFound();
        const refusal = refuseExecutionRunOutsideCallerLimits(admittedRun, actionOptions?.runtimeAccountContext);
        if (refusal) return refusal;
        const projectLaunchContext = readProjectLaunchContext(actionOptions?.runtimeAccountContext);
        const ensured = await params.manager.ensure(runId, {
          admittedRun,
          actionInvocation: readAdmittedVoiceRunActionInvocation(actionOptions, 'execution.run.ensure_or_start'),
          ...(actionOptions?.externalActionExecutionAuthorization
            ? { executionAuthorization: actionOptions.externalActionExecutionAuthorization } : {}),
          resume: parsed.resume,
          ...(actionOptions?.signal ? { signal: actionOptions.signal } : {}),
          ...(projectLaunchContext ? { projectLaunchContext } : {}),
          ...(actionOptions?.causalPermissionAuthority
            ? { causalPermissionAuthority: actionOptions.causalPermissionAuthority }
            : {}),
        });
        if (!ensured.ok) {
          return {
            ok: false,
            error: ensured.error ?? 'Ensure failed',
            ...(ensured.errorCode ? { errorCode: ensured.errorCode } : {}),
            ...(ensured.details ? { details: ensured.details } : {}),
          };
        }
        return { ok: true, runId, created: false, ...(ensured.actionInvocation ? { actionInvocation: ensured.actionInvocation } : {}) };
      }

      const started = await startAdmittedRun(parsed.start, sessionId, 'execution.run.ensure_or_start', actionOptions);
      if (!started.ok) return started;
      const { voiceReady: _voiceReady, ...result } = started;
      return { ...result, created: true };
    },
    executionRunStreamStart: async (sessionId, request, actionOptions) => {
      const disabled = ensureEnabled();
      if (disabled) return disabled;
      if (!isAuthoritativeScope(sessionId)) return executionRunScopeMismatch();
      const parsed = ExecutionRunTurnStreamStartRequestSchema.parse(request);
      const run = await params.manager.getForRequest(parsed.runId, sessionId, actionOptions?.requesterWorkAttributionV1, { refreshRetained: true });
      if (!run) return executionRunNotFound();
      const refusal = admitExecutionRunCallerTurn(run, actionOptions?.authority, actionOptions?.runtimeAccountContext);
      if (refusal) return refusal;
      const turnAuthority = readRunTurnAuthority(actionOptions);
      const started = await params.manager.startTurnStream(parsed.runId, {
        message: parsed.message,
        ...(parsed.speechSegmentTargetChars !== undefined
          ? { speechSegmentTargetChars: parsed.speechSegmentTargetChars }
          : {}),
        ...(typeof parsed.displayMessage === 'string' ? { displayMessage: parsed.displayMessage } : {}),
        images: parsed.images,
        requestedBy: readRunRequestAttribution(params.context, sessionId, actionOptions?.runtimeAccountContext,
          readRunAdmission(sessionId, actionOptions?.runtimeAccountContext, actionOptions?.externalActionExecutionAuthorization).admittedAccountId),
        resume: parsed.resume,
        ...(turnAuthority ? { causalPermissionAuthority: turnAuthority } : {}),
      });
      if (!started.ok) {
        return { ok: false, error: started.error, errorCode: started.errorCode };
      }
      return { streamId: started.streamId };
    },
    executionRunStreamRead: async (sessionId, request, actionOptions) => {
      const disabled = ensureEnabled();
      if (disabled) return disabled;
      if (!isAuthoritativeScope(sessionId)) return executionRunScopeMismatch();
      const parsed = ExecutionRunTurnStreamReadRequestSchema.parse(request);
      if (!await params.manager.getForRequest(parsed.runId, sessionId, actionOptions?.requesterWorkAttributionV1, { refreshRetained: true })) return executionRunNotFound();
      const read = await params.manager.readTurnStream(parsed.runId, {
        streamId: parsed.streamId,
        cursor: parsed.cursor,
        maxEvents: parsed.maxEvents,
        waitForEvents: parsed.waitForEvents,
        ...(actionOptions?.signal ? { signal: actionOptions.signal } : {}),
      });
      if (!read.ok) {
        return { ok: false, error: read.error, errorCode: read.errorCode };
      }
      return { streamId: read.streamId, events: read.events, nextCursor: read.nextCursor, done: read.done,
        ...(read.preparedInstructionsFor ? { preparedInstructionsFor: read.preparedInstructionsFor } : {}) };
    },
    executionRunStreamCancel: async (sessionId, request, actionOptions) => {
      const disabled = ensureEnabled();
      if (disabled) return disabled;
      if (!isAuthoritativeScope(sessionId)) return executionRunScopeMismatch();
      const parsed = ExecutionRunTurnStreamCancelRequestSchema.parse(request);
      if (!await params.manager.getForRequest(parsed.runId, sessionId, actionOptions?.requesterWorkAttributionV1, { refreshRetained: true })) return executionRunNotFound();
      const cancelled = await params.manager.cancelTurnStream(parsed.runId, { streamId: parsed.streamId });
      if (!cancelled.ok) {
        return { ok: false, error: cancelled.error, errorCode: cancelled.errorCode };
      }
      return { ok: true };
    },
    executionRunCancelTurn: async (sessionId, request, actionOptions) => {
      const disabled = ensureEnabled();
      if (disabled) return disabled;
      if (!isAuthoritativeScope(sessionId)) return executionRunScopeMismatch();
      const parsed = ExecutionRunCancelTurnRequestSchema.parse(request);
      if (!await params.manager.getForRequest(parsed.runId, sessionId, actionOptions?.requesterWorkAttributionV1, { refreshRetained: true })) return executionRunNotFound();
      return await params.manager.cancelCurrentTurn(parsed.runId, parsed);
    },
    executionRunStop: async (sessionId, request, actionOptions) => {
      const disabled = ensureEnabled();
      if (disabled) return disabled;
      if (!isAuthoritativeScope(sessionId)) return executionRunScopeMismatch();
      const parsed = ExecutionRunGetRequestSchema.parse(request);
      const run = await params.manager.getForRequest(parsed.runId, sessionId, actionOptions?.requesterWorkAttributionV1, { refreshRetained: true });
      if (!run) return executionRunNotFound();
      if (run.intent === 'side_question' || request.sideQuestion === true) {
        const caller: RpcActionExecutorContext | undefined = actionOptions?.runtimeAccountContext;
        const askerAccountId = run.requesterWorkAttributionV1?.accountId;
        const attribution = projectRpcRequesterWorkAttribution(caller, params.context.serverId);
        const { rpcSessionAuthorization: ownerReceipt, ...callerWithoutReceipt } = caller ?? {};
        // The generic Session Stop RPC authenticates the Session's own Account
        // without the signed Side Question Action's requester context.
        const genericOwnerStop = ownerReceipt?.kind === 'session.write' && ownerReceipt.authority === 'sessionOwner'
          && ownerReceipt.sessionId === sessionId && params.context.sessionId === sessionId
          && caller?.surface === 'rpc' && (!caller.actionCaller || caller.actionCaller.kind === 'host')
          && !caller.machineAdmission && !carriesNonLocalRequesterAuthority(callerWithoutReceipt);
        const callerAccountId = attribution?.accountId ?? (genericOwnerStop ? params.context.runtimeAccountId : undefined);
        if (run.intent !== 'side_question' || !askerAccountId || callerAccountId !== askerAccountId) {
          return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Only the person who asked can stop this side question' };
        }
      }
      const stopped = await params.manager.stop(parsed.runId, run);
      if (!stopped.ok) {
        return {
          ok: false,
          error: stopped.error ?? 'Stop failed',
          errorCode: stopped.errorCode ?? 'execution_run_failed',
        };
      }
      return { ok: true, status: stopped.status, ...(stopped.outcome ? { outcome: stopped.outcome } : {}) };
    },
    executionRunAction: async (sessionId, request, opts) => {
      const disabled = ensureEnabled();
      if (disabled) return disabled;
      if (!isAuthoritativeScope(sessionId)) return executionRunScopeMismatch();
      const parsed = ExecutionRunActionRequestSchema.parse(request);
      const runState = await params.manager.getForRequest(parsed.runId, sessionId, opts?.requesterWorkAttributionV1, { refreshRetained: true });
      // Triage may outlive its Run, but never reaches a Run attached to another Session.
      if (!runState && (parsed.actionId !== 'review.triage'
        || (sessionId !== null && params.manager.hasAttachedRun(parsed.runId)))) return executionRunNotFound();
      // Only a Review's next Run takes over this Run's model and access. Other actions name their own.
      // With another reviewer the next Run names its own Agent and model.
      const newRound = parsed.actionId === REVIEW_NEW_ROUND_ACTION_ID_V1 ? ReviewNativeNewRoundInputV1Schema.safeParse(parsed.input ?? {}) : null;
      const reviewer = newRound?.data?.reviewer;
      const refusal = runState ? admitExecutionRunCallerTurn(reviewer
        ? { ...runState, launch: undefined, ...readChangedReviewRun(reviewer) } : runState, opts?.authority,
        isReviewRunStartActionIdV1(parsed.actionId) ? opts?.runtimeAccountContext : undefined) : null;
      if (refusal) return refusal;
      if (isRuntimeActionIdV1(parsed.actionId)) {
        if (sessionId === null) {
          return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Runtime actions require a Session scope' };
        }
        return runtimeActionResultToExecutionRunActionResponse(await executeRuntimeActionFromRunAction(
          parsed.actionId,
          parsed.input,
          {
            defaultSessionId: sessionId,
            approvalProfileId: runState?.approvalProfileId ?? null,
            approvalProfileTeamOrGroupDerived: runState?.approvalProfileTeamOrGroupDerived === true,
            ...(opts?.serverId ? { serverId: opts.serverId } : {}),
            ...(opts?.authority ? { authority: opts.authority } : {}),
            ...(opts?.actionCaller ? { actionCaller: opts.actionCaller } : {}),
            actionRequestAttributionV1: opts?.runtimeAccountContext?.actionRequestAttributionV1,
            ...(opts?.runtimeAccountId ? { runtimeAccountId: opts.runtimeAccountId } : {}),
            runtimeRunId: parsed.runId,
            ...(opts?.actionRequestId ? { actionRequestId: opts.actionRequestId } : {}),
            ...(opts?.externalActionCredential ? { externalActionCredential: opts.externalActionCredential } : {}),
            ...(opts?.externalActionExecutionAuthorization
              ? { externalActionExecutionAuthorization: opts.externalActionExecutionAuthorization }
              : {}),
            ...(opts?.signExternalActionApprovalInput
              ? { signExternalActionApprovalInput: opts.signExternalActionApprovalInput }
              : {}),
            ...(opts?.externalActionTarget ? { externalActionTarget: opts.externalActionTarget } : {}),
            ...(opts?.defaultSessionMachineId ? { defaultSessionMachineId: opts.defaultSessionMachineId } : {}),
            ...(opts?.effectiveCallerPermissionMode
              ? { callerPermissionMode: opts.effectiveCallerPermissionMode }
              : {}),
            ...(opts?.causalPermissionAuthority
              ? { causalPermissionAuthority: opts.causalPermissionAuthority }
              : {}),
          },
          readRunInvocation(opts?.runtimeAccountContext)?.protectedSettings,
        ));
      }
      const projectLaunchContext = readProjectLaunchContext(opts?.runtimeAccountContext);
      const startsReview = isReviewRunStartActionIdV1(parsed.actionId);
      const childContext = runState && startsReview
        // The Role is prepared for the request that asked for this Run, as a start's is.
        ? await prepareRoleStartContext({ ...opts, ...opts?.runtimeAccountContext }, {
            roleId: runState.roleId, intent: runState.intent, sessionId: runState.sessionId,
            backendTarget: runState.backendTarget, cwd: runState.launch?.cwd,
          }, params.context.resolveAgentStartContext)
        : { ok: true as const, context: opts ?? {} };
      if (!childContext.ok) return childContext;
      const readNativeOfferedModel = runState && startsReview && sessionId === null
        ? readDetachedRunRequester(childContext.context.externalActionExecutionAuthorization, projectLaunchContext).readNativeOfferedModel : undefined;
      const roundContext = parsed.actionId === REVIEW_NEW_ROUND_ACTION_ID_V1
        ? opts?.runtimeAccountContext as RpcActionExecutorContext | undefined : undefined;
      let reviewRoundCustody: ExecutionRunReviewRoundCustody | undefined;
      let canUseInstalledAccount = false;
      if (parsed.actionId === REVIEW_NEW_ROUND_ACTION_ID_V1) {
        const requesterReviewPorts = bindRequesterReviewRunPorts({
          held: readRunInvocation(opts?.runtimeAccountContext)?.heldReviewRunKey,
          authorization: roundContext?.callerInputAuthorization ?? opts?.externalActionExecutionAuthorization
            ?? projectLaunchContext?.ingress?.callerInputAuthorization,
          bootstrap: projectLaunchContext?.requester?.bootstrap ?? roundContext?.requesterSessionBootstrap,
        });
        canUseInstalledAccount = await canUseLocalRuntimeReviewAccount(
          roundContext ?? { ...opts, serverId: opts?.serverId ?? params.context.serverId },
          params.context.runtimeAccountId ?? null, params.context.serverId);
        const ownerReceipt = roundContext?.rpcSessionAuthorization;
        const retainedRequester = runState?.requesterWorkAttributionV1;
        // Home admits a direct Session owner without exporting a new Machine stamp.
        // This exact Session can continue its saved requester only for its own Account.
        const sessionOwnerRequester = canUseInstalledAccount && sessionId !== null
          && ownerReceipt?.kind === 'session.write' && ownerReceipt.authority === 'sessionOwner'
          && ownerReceipt.sessionId === sessionId && retainedRequester?.accountId === params.context.runtimeAccountId
          && retainedRequester?.serverId === params.context.serverId ? retainedRequester : undefined;
        reviewRoundCustody = {
          requesterReviewPorts,
          installedReviewCustody: canUseInstalledAccount ? undefined : 'refused',
          requesterWorkAttributionV1: projectRpcRequesterWorkAttribution(roundContext, params.context.serverId)
            ?? opts?.requesterWorkAttributionV1 ?? sessionOwnerRequester,
          ...readRunAdmission(sessionId, roundContext, opts?.externalActionExecutionAuthorization),
        };
      }
      const reviewRoundCapture = roundContext ? {
        signal: opts?.signal,
        // A signed request reads with its own Account executor. An unsigned one reads with this
        // Session's Account only when the round was admitted to that sign-in above.
        readPullRequestComparisonPage: createPullRequestComparisonPageReader(async (action, input) => {
          const ownExecutor = canUseInstalledAccount && !roundContext.externalActionExecutionAuthorization
            ? await params.context.resolveOwnAccountActionExecutor?.(opts?.signal) ?? undefined : undefined;
          // The admission above consumed the Session owner's receipt; the read is the Account's own call.
          const { rpcSessionAuthorization: _ownerReceipt, ...ownContext } = roundContext;
          const result = await executeScmSourceReadForRequester(ownExecutor, action, input, ownExecutor ? ownContext : roundContext);
          if (!result.ok) throw createActionExecuteFailureError(result);
          return result.result;
        }),
      } : undefined;
      const callerContext = opts?.runtimeAccountContext;
      const turnAuthority = readRunTurnAuthority(opts);
      const accountSettings = readRunInvocation(callerContext)?.protectedSettings;
      const acted = await params.manager.applyAction(parsed.runId, {
        actionId: parsed.actionId,
        input: parsed.input,
        ...(callerContext ? { caller: {
          surface: callerContext.surface,
          authority: callerContext.authority,
          actionCaller: callerContext.actionCaller,
          externalActionCredential: callerContext.externalActionCredential,
          externalActionExecutionAuthorization: callerContext.externalActionExecutionAuthorization,
          rpcSessionAuthorization: callerContext.rpcSessionAuthorization,
          requesterWorkAttributionV1: projectRpcRequesterWorkAttribution(callerContext, params.context.serverId),
        } } : {}),
      }, {
        requestedBy: readRunRequestAttribution(params.context, sessionId, callerContext,
          readRunAdmission(sessionId, callerContext, opts?.externalActionExecutionAuthorization).admittedAccountId),
        ...(projectLaunchContext ? { projectLaunchContext } : {}),
        ...(childContext.context.agentStartContext ? { agentStartContext: childContext.context.agentStartContext } : {}),
        ...(accountSettings ? { accountSettings } : {}),
        ...(reviewRoundCapture ? { reviewRoundCapture } : {}),
        ...(reviewRoundCustody ? { reviewRoundCustody } : {}),
        ...(readNativeOfferedModel
          ? { readNativeOfferedModel: (request: Parameters<typeof readNativeOfferedModel>[0], signal?: AbortSignal) => (
              readNativeOfferedModel(request, signal ?? opts?.signal)
            ) }
          : {}),
        ...(turnAuthority ? { causalPermissionAuthority: turnAuthority } : {}),
        ...(opts?.effectiveCallerPermissionMode
          ? { effectiveCallerPermissionMode: opts.effectiveCallerPermissionMode }
          : {}),
      });
      if (!acted.ok) {
        return carryActionFailureDiagnostic(
          readActionFailureEnvelope({
            ...acted,
            ok: false,
            errorCode: acted.errorCode ?? 'execution_run_action_not_supported',
            error: acted.error ?? 'Unsupported',
          }) ?? {
            ok: false,
            error: acted.error ?? 'Unsupported',
            errorCode: acted.errorCode ?? 'execution_run_action_not_supported',
            ...(acted.details !== undefined ? { details: acted.details } : {}),
          },
          acted,
        );
      }
      return {
        ok: true as const,
        ...(typeof acted.updatedToolResult !== 'undefined' ? { updatedToolResult: acted.updatedToolResult } : {}),
        ...(typeof acted.result !== 'undefined' ? { result: acted.result } : {}),
      };
    },
    executionRunWait: async (sessionId, request, opts) => {
      const disabled = ensureEnabled();
      if (disabled) return disabled;
      if (!isAuthoritativeScope(sessionId)) return executionRunScopeMismatch();
      const runId = typeof request.runId === 'string' ? request.runId.trim() : '';
      if (!runId) return invalidParams();

      // Start-and-wait has already admitted exactly one run. Reuse the shared
      // observer with this daemon's fixed scope; it only reads that run and
      // never retries, stops, or retargets it when observation is interrupted.
      return await waitForExecutionRunTerminal({
        runId,
        timeoutMs: normalizeExecutionRunWaitTimeoutMs(request.timeoutSeconds),
        ...(request.condition ? { condition: request.condition } : {}),
        ...(request.after ? { after: request.after } : {}),
        ...(opts?.signal ? { signal: opts.signal } : {}),
        waitForTerminal: async (observedRunId, signal) => {
          await params.manager.waitForTerminal(observedRunId, { signal });
        },
        waitForChange: (observedRunId, signal) => params.manager.waitForRunStateChange(observedRunId, signal),
        readRun: async ({ runId: observedRunId }, signal) => {
          const run = await readObservedRun(observedRunId, sessionId, opts);
          signal.throwIfAborted();
          if (!run) {
            return { ok: false, code: 'execution_run_not_found', message: 'Not found' } as const;
          }
          const result = await projectExecutionRunGetResponse(run, { includeStructured: true }, params.manager);
          return result
            ? { ok: true, data: result } as const
            : { ok: false, code: 'execution_run_not_found', message: 'Not found' } as const;
        },
      });
    },
    runtimeActionExecute,

    sessionOpen: unsupportedActionDependency,
    sessionFork: unsupportedActionDependency,
    sessionRollback: unsupportedActionDependency,
    sessionSpawnNew: unsupportedActionDependency,

    pathsListRecent: unsupportedActionDependency,
    machinesList: unsupportedActionDependency,
    serversList: unsupportedActionDependency,
    reviewEnginesList: unsupportedActionDependency,
    agentsBackendsList: unsupportedActionDependency,
    agentsModelsList: unsupportedActionDependency,

    sessionSendMessage: unsupportedActionDependency,
    sessionModeSet: unsupportedActionDependency,
    sessionModesList: unsupportedActionDependency,

    sessionTargetPrimarySet: unsupportedActionDependency,
    sessionTargetTrackedSet: unsupportedActionDependency,
    sessionList: params.context.sessionId && params.context.sessionList
      ? params.context.sessionList
      : unsupportedSessionListDependency,
    sessionActivityGet: unsupportedActionDependency,
    sessionRecentMessagesGet: unsupportedActionDependency,

    resetGlobalVoiceAgent: unsupportedActionDependency,

    daemonMemorySearch: unsupportedActionDependency,
    daemonMemoryGetWindow: unsupportedActionDependency,
    daemonMemoryEnsureUpToDate: unsupportedActionDependency,

    ...(params.approvalDeps ?? {}),

    // Child Actions read the retained Run's selection through the same Account policy provider.
    readApprovalProfile: (id, context) => {
      const read = () => readBoundCliApprovalProfile(actionsSettingsProvider, id, context.signal);
      return params.context.serverUrl ? runWithServerHttpBaseUrl(params.context.serverUrl, read) : read();
    },

    isActionEnabled: (id, ctx) => isProtectedRunObservation(params.context, id) || isActionEnabledByActionsSettings(
      id,
      readRunInvocation(ctx)?.protectedSettings?.actionsSettingsV1 ?? actionsSettingsProvider.getActionsSettings(),
      {
        surface: ctx.surface ?? null,
        placement: ctx.placement ?? null,
      },
    ),
  };
  return actionDeps;
}

async function prepareRoleStartContext(
  context: RpcActionExecutorContext,
  input: Readonly<Record<string, unknown>>,
  resolveAgentStartContext: ExecutionRunRpcHandlerContext['resolveAgentStartContext'],
): Promise<Readonly<{ ok: true; context: RpcActionExecutorContext }> | Extract<Awaited<ReturnType<RpcActionExecutor['execute']>>, { ok: false }>> {
  if (typeof input.roleId !== 'string' || context.agentStartContext) return { ok: true, context };
  let refusal: NonNullable<ExecutionRunStartFailureDetailsV1['executionRunStart']['refusal']> = {
    code: 'agent_start_context_unavailable', phase: 'agent_start_context',
  };
  let resolved: Awaited<ReturnType<NonNullable<ActionExecutorDeps['resolveAgentStartContext']>>> | undefined;
  let errorCode = 'target_unavailable';
  try {
    resolved = await resolveAgentStartContext?.(context, undefined, input);
  } catch (error) {
    const code = readRpcErrorCode(error) ?? (error && typeof error === 'object' && 'code' in error ? error.code : undefined);
    const reason = WorkflowTargetUnavailableReasonV1Schema.safeParse(
      code === 'account_role_overrides_unavailable' ? 'role_overrides_unavailable' : code);
    if (!reason.success) throw error;
    refusal = { code: reason.data, phase: 'agent_start_context' };
    errorCode = typeof code === 'string' ? code : 'target_unavailable';
    context.recordActionStartDiagnostic?.({ phase: 'agent_start_context', refusalReason: reason.data });
    resolved = null;
  }
  if (resolved && 'ok' in resolved) return { ...resolved,
    details: withExecutionRunStartFailureDetails(resolved.details, 'noRunCreated') };
  if (!resolved) return { ok: false, errorCode,
    error: 'The selected role cannot be prepared for this Session. Check its Account and role availability.',
    details: withExecutionRunStartFailureDetails({ executionRunStart: {
      v: 1, runCreation: 'noRunCreated', refusal,
    } }, 'noRunCreated') };
  return { ok: true, context: { ...context, agentStartContext: resolved } };
}

/**
 * Decided once at Run admission: a detached Run started by an admitted Workflow
 * keeps that Workflow's accepted origin Session, whose SCM evidence it reads.
 */
function isProtectedRunObservation(context: ExecutionRunRpcActionContext, actionId: string): boolean {
  return context.sessionId !== null && hasProtectedObservationScope(context)
    && isExecutionRunObservationActionIdV1(actionId);
}

/**
 * Run observation reads Run records, not Account settings. A Session that either holds a protected
 * requester's settings or is a scoped (guest) Session with no settings custody authorizes it by the
 * admitted requester and never falls back to the installed Account's settings.
 */
function hasProtectedObservationScope(context: Pick<ExecutionRunRpcActionContext, 'readProtectedRunSettings' | 'guestSession'>): boolean {
  return context.readProtectedRunSettings !== undefined || context.guestSession === true;
}

function readAdmittedWorkflowOriginSessionId(sessionId: string | null,
  actionOptions: Readonly<{ workflowRunId?: string; runtimeAccountContext?: ActionExecutorContext
    & Pick<RpcActionExecutorContext, 'executionRunWorkflowOriginSessionId'> }> | undefined): string | undefined {
  return sessionId === null && actionOptions?.workflowRunId
    ? actionOptions.runtimeAccountContext?.executionRunWorkflowOriginSessionId : undefined;
}

export function createExecutionRunRpcActionExecutor(
  inputParams: ExecutionRunRpcActionDepsParams,
): RpcActionExecutor {
  const actionsSettingsProvider = inputParams.actionsSettingsProvider ?? createActionSettingsProvider();
  const params = { ...inputParams, actionsSettingsProvider };
  const deps = createExecutionRunRpcActionDeps(params);
  const defaultExecutor = createActionExecutor(deps);
  return {
    execute: async (actionId, input, callerContext) => {
      // Decided once, before any Account read: a guest's Session has no sign-in here to start Runs with.
      if (params.context.guestSession
        && (isAgentStartActionV1(actionId) || actionId === EXECUTION_RUN_ENSURE_OR_START_ACTION_ID_V1)) {
        return { ...refuseActionOnSessionWithoutRequesterSignInV1(), details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated') };
      }
      // Qualify a protected runner's signed requester before their settings, Project
      // custody or approvals are read or written. The start consumes this result.
      let requesterQualification: RunRequesterQualification | undefined;
      if (actionId === EXECUTION_RUN_START_ACTION_ID_V1 && params.context.sessionId !== null
        && readRetainedVerifiedExternalActionRequester(callerContext?.callerInputAuthorization)) {
        const qualified = await qualifyAttachedRunRequester(params.context, params.context.sessionId, callerContext,
          params.context.attachedRequesterAuthorization ?? callerContext?.externalActionExecutionAuthorization);
        if ('ok' in qualified) return { ...qualified, details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated') };
        requesterQualification = qualified;
      }
      const retainedRunId = input && typeof input === 'object' && 'runId' in input
        && typeof input.runId === 'string' ? input.runId.trim() : '';
      const startsRun = actionId === EXECUTION_RUN_START_ACTION_ID_V1
        || (actionId === EXECUTION_RUN_ENSURE_OR_START_ACTION_ID_V1 && !retainedRunId);
      const { readProtectedRunSettings } = params.context;
      const observesProtectedRun = isProtectedRunObservation(params.context, actionId);
      let protectedSettings: RunInvocation['protectedSettings'];
      let heldReviewRunKey: RunInvocation['heldReviewRunKey'];
      let heldStartEnvironment: RunInvocation['heldStartEnvironment'];
      const signedStart = callerContext?.callerInputAuthorization?.binding;
      const readsProtectedSettings = !observesProtectedRun && readProtectedRunSettings !== undefined
        && (ACTION_ID_FAMILIES_V1.execution_run_control as readonly string[]).includes(actionId);
      const encryptedGuestRun = signedStart !== undefined && startsEncryptedForeignRunV1(signedStart);
      const request = readRecord(input);
      const handoverCaller = withoutSessionOwnerReceipt(params.context.sessionId, callerContext);
      // The daemon may reach the guest's Session with an automation ceiling on its local RPC.
      // The signed start it admitted has its own request ID and private file.
      const resumesByMessage = actionId === EXECUTION_RUN_SEND_ACTION_ID_V1 && request.resume === true;
      const admittedLocalStart = handoverCaller?.bypassApprovals === true
        && isPresentUserHostInvocation({ ...handoverCaller, authority: 'present_user' });
      if (params.context.sessionId !== null && handoverCaller?.actionRequestId && !handoverCaller.agentAuthoredContent
        && (admittedLocalStart || isPresentUserHostInvocation(handoverCaller) || isHomeAdmittedPresentUserHostInvocation(handoverCaller, actionId))
        && (actionId === EXECUTION_RUN_START_ACTION_ID_V1 || resumesByMessage || readReviewRunRequestV1(actionId, request))) {
        const handover = await takeRunStartHandoverForSession(handoverCaller.actionRequestId);
        heldReviewRunKey = handover?.review;
        heldStartEnvironment = handover?.startEnvironment;
      } else if (params.context.sessionId === null && resumesByMessage && retainedRunId
        && handoverCaller && !handoverCaller.agentAuthoredContent
        && isHomeAdmittedPresentUserHostInvocation(handoverCaller, actionId)) {
        const requester = readRequesterAccountActionTransportContext(handoverCaller.externalActionExecutionAuthorization
          ?? handoverCaller.callerInputAuthorization);
        const environments = requester?.runSignIns?.startEnvironments;
        if (Array.isArray(environments) && environments.length === 1) heldStartEnvironment = environments[0];
      }
      if (readsProtectedSettings || encryptedGuestRun) {
        try {
          if (readsProtectedSettings) protectedSettings = await readProtectedRunSettings(callerContext);
          if (protectedSettings?.settingsWithheld || encryptedGuestRun) {
            const start = actionId === EXECUTION_RUN_START_ACTION_ID_V1 ? request
              : actionId === EXECUTION_RUN_ENSURE_OR_START_ACTION_ID_V1 && !request.runId ? readRecord(request.start) : null;
            const newReview = start?.intent === 'review' && resolveReviewExecutionRunIntentInput(start.intentInput).kind !== 'review_follow_up';
            const rolesLeftOut = protectedSettings?.rolesLeftOut;
            // A background Review writes with the Discussion key its own request brought.
            const bringsReviewKey = !readsProtectedSettings
              && readRequesterAccountActionContext(callerContext?.callerInputAuthorization)?.reviewRunKey !== undefined;
            if (newReview && !rolesLeftOut && !bringsReviewKey && !heldReviewRunKey) {
              throw createRequesterSettingsUnavailableError('requester_account_settings', REQUESTER_ACCOUNT_SETTINGS_WITHHELD_V1);
            }
            const roleId = start?.roleId ?? (newReview ? resolveExecutionRunImplicitRoleIdV1('review') : undefined);
            const leftOut = rolesLeftOut?.find(entry => entry.roleId === roleId);
            if (leftOut) throw createActionExecuteFailureError(createRoleLeftOutFailureV1(leftOut));
            // Only the person's own device knows their default account, and it names it before the start gets here.
            const agentTarget = readBackendTargetKeyV2(start?.runnerAgentTarget ?? start?.backendTarget);
            if (protectedSettings?.settingsWithheld && startsRunOnAgentDefaultAccountV1(EXECUTION_RUN_START_ACTION_ID_V1, start)
              && agentTarget && resolveCatalogAgentConnectedAccountServiceIds(resolveExecutionRunRuntimeBackendId(agentTarget)).length > 0) {
              throw createActionExecuteFailureError({ ok: false, errorCode: 'connected_account_not_lent', effectAttempted: false,
                error: "Your default AI account for this Agent isn't known on this computer. Choose an AI account for the Run, or the Agent's own sign-in there." });
            }
          }
        } catch (error) {
          const typed = parseActionExecuteFailure(error);
          const failure = carryActionFailureDiagnostic(typed ?? (isPluginError(error)
            ? { ok: false as const, error: error.message, errorCode: error.code }
            : executionRunSetupFailure(error)), error);
          return startsRun || isAgentStartActionV1(actionId)
            ? { ...failure, details: withExecutionRunStartFailureDetails(typed?.details, 'noRunCreated') }
            : failure;
        }
      }
      const createsRun = startsRun
        || (actionId === 'execution.run.action' && input && typeof input === 'object'
          && 'actionId' in input && typeof input.actionId === 'string'
          && isReviewRunStartActionIdV1(input.actionId));
      const startsWork = createsRun || isAgentStartActionV1(actionId);
      // While Home is away, a start decided here is refused and another change, such as continuing a Run, needs at least
      // a stored copy of the choices. What the host already decided, reading and stopping go on.
      const allowCacheFallback = !needsKnownAccountSettings(actionId, callerContext) || (startsWork ? false : 'stored' as const);
      // Account governance precedes Project custody/preparation. A disabled
      // Action must still report its own policy result without a launch context.
      try {
        if (!observesProtectedRun && !protectedSettings) {
          await params.context.resolveAccountSettings?.(actionId, { allowCacheFallback });
        }
      } catch (error) {
        if (!startsWork) {
          const refusal = parseActionExecuteFailure(error);
          if (refusal) return refusal;
          throw error;
        }
        return {
          ...executionRunSetupFailure(error),
          details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated',
            readUnexpectedActionErrorDiagnosticV1(error).errorClass),
        };
      }
      // The settings just read, or the protected snapshot, supply Action governance and native launch.
      let context: RpcActionExecutorContext & RunInvocationContext = observesProtectedRun
        ? callerContext ?? {}
        : withHostActionsSettings(actionsSettingsProvider, callerContext ?? {}, { protectedSettings, requesterQualification, heldReviewRunKey, heldStartEnvironment });
      if (observesProtectedRun && context.surface === 'agent' && context.actionCaller?.kind === 'session'
        && context.actionCaller.sessionId === params.context.sessionId) {
        const cause = context.actionRequestAttributionV1;
        const requester = cause?.requester;
        // An admitted turn's attribution describes who asked. Only the exact Session's
        // authenticated requester stamp can give that person local observation custody.
        if (requester && cause?.persona.sessionId === params.context.sessionId) {
          const stamp = await params.context.readRequesterWorkAttributionV1?.();
          if (stamp?.accountId === requester.accountId && stamp.serverId === requester.serverId) {
            context = { ...context, requesterWorkAttributionV1: stamp };
          }
        }
      }
      const executor = context.actionAutomationPort
        ? createActionExecutor({ ...deps, actionAutomations: context.actionAutomationPort }) : defaultExecutor;
      if (await deps.isActionEnabled?.(actionId, context ?? {}) === false) return await executor.execute(actionId, input, context);
      const detachedRunAction = params.context.sessionId === null && actionId.startsWith('execution.run.');
      const requesterServerId = context?.serverId ?? params.context.serverId;
      // This computer's own daemon hands a detached request over with its admitted Action, as a start reads it.
      const localRequester = detachedRunAction
        ? readRequesterAccountActionContext(context?.externalActionExecutionAuthorization) : null;
      const requesterAttribution = projectRpcRequesterWorkAttribution(context, requesterServerId)
        ?? (localRequester ? projectRpcRequesterWorkAttribution({ callerInputAuthorization: localRequester.authorization },
          requesterServerId) : undefined);
      // Get admits the exact Run in its read owner, then uses that record for the response.
      if (detachedRunAction && retainedRunId && actionId !== EXECUTION_RUN_GET_ACTION_ID_V1) {
        if (!await params.manager.getForRequest(retainedRunId, null, requesterAttribution)) return executionRunNotFound();
      }
      if (detachedRunAction && requesterAttribution && context) {
        // Derive once from admitted ingress for both start stamping and list selection.
        context = { ...context, requesterWorkAttributionV1: requesterAttribution };
      }
      const resumesRun = (actionId === 'execution.run.ensure' || actionId === 'execution.run.send'
        || actionId === 'execution.run.ensure_or_start')
        && input && typeof input === 'object' && 'resume' in input && input.resume === true;
      const projectSetupOperation = !params.context.projectSetupOperation && context?.signal && context.operationProgress
        && context.operationOwnerUpdate && context.operationAcceptance ? {
          signal: context.signal, actionRequestId: context.actionRequestId ?? undefined, operationProgress: context.operationProgress,
          operationOwnerUpdate: context.operationOwnerUpdate, operationAcceptance: context.operationAcceptance,
          ...(context.operationCancellation ? { operationCancellation: context.operationCancellation } : {}),
          ...(context.operationReview ? { operationReview: context.operationReview } : {}),
        } : undefined;
      if ((createsRun || resumesRun) && (params.context.resolveProjectLaunchContext || projectSetupOperation)) {
        const launchContext = await params.context.resolveProjectLaunchContext?.(callerContext ? context : { surface: 'rpc' });
        const projectLaunchContext = launchContext && context ? { ...launchContext, setupAutostart: {
          parent: { actionId, input: projectNativeJsonValueForTransport(input) as Record<string, JsonValue> },
          // This exact executor admits the containing Run before native setup
          // consumes the retained child port. It is never serialized with a Run.
          context: { ...context, executeHostReviewedChildAction: context.executeHostReviewedChildAction
            ?? ((childId, childInput, childContext) => executor.execute(childId, childInput, childContext)) },
        } } satisfies ExecutionRunProjectLaunchContext : launchContext;
        if (createsRun && params.context.resolveProjectLaunchContext && !projectLaunchContext) return { ok: false, errorCode: 'project_requester_credentials_unavailable',
          error: 'Project launch requester custody is unavailable', details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated') };
        context = { ...context, [runInvocation]: {
          protectedSettings, requesterQualification, heldReviewRunKey, heldStartEnvironment, projectLaunchContext: projectLaunchContext ?? undefined, projectSetupOperation,
        } };
      }
      const hostRoleStart = context?.authority === 'present_user'
        || context?.authority === 'account_automation'
          && (context.actionCaller?.kind === 'host' || context.actionCaller?.kind === 'plugin'
            || context.surface === 'rpc' && !context.actionCaller);
      const runStartInput = !startsRun ? undefined
        : actionId === EXECUTION_RUN_START_ACTION_ID_V1 ? readRecord(input) : readRecord(readRecord(input).start);
      if (hostRoleStart && context && !context.startedCrewRunRow && (runStartInput || isAgentStartActionV1(actionId) && isRecord(input))) {
        const prepared = await prepareRoleStartContext(context, runStartInput ?? readRecord(input), params.context.resolveAgentStartContext);
        if (!prepared.ok) return prepared;
        context = prepared.context;
      }
      if (startsRun && params.context.sessionId !== null) {
        const sessionId = params.context.sessionId;
        const { rpcSessionAuthorization: ownerReceipt, ...withoutOwnerReceipt } = context;
        const localOwner = ownerReceipt?.kind === 'session.write' && ownerReceipt.authority === 'sessionOwner'
          && ownerReceipt.sessionId === sessionId && context.surface === 'rpc' && context.authority === 'present_user'
          && (!context.actionCaller || context.actionCaller.kind === 'host')
          && !params.context.attachedRequesterAuthorization && !carriesNonLocalRequesterAuthority(withoutOwnerReceipt);
        const admittedOwnerAccountId = params.context.runtimeAccountId;
        const carriedContext = withoutSessionOwnerReceipt(sessionId, context) ?? context;
        const localStarter = context.admittedSessionRunStarter;
        const carriedAccountId = localStarter?.sessionId === sessionId ? localStarter.accountId
          : isHomeAdmittedPresentUserHostInvocation(carriedContext, actionId)
            ? readAdmittedActionRequesterAccountId(carriedContext) : undefined;
        const carriedOwner = admittedOwnerAccountId !== undefined && carriedAccountId === admittedOwnerAccountId
          && !context.actionRequestAttributionV1;
        if ((localOwner || carriedOwner) && !context.agentAuthoredContent
          && resolveExecutionRunScope(input, context) === sessionId) {
          const origin = ExecutionRunLaunchOriginSchema.safeParse(runStartInput?.launchOrigin);
          const accountId = carriedOwner ? admittedOwnerAccountId : context.machineAdmission?.actorAccountId ?? admittedOwnerAccountId;
          context = {
            ...context,
            ...(accountId ? { [personRunStarterAccountId]: accountId } : {}),
            ...(!context.executionRunLaunchOrigin && origin.success && origin.data.kind === 'session'
              && origin.data.sessionId === sessionId && origin.data.draftCorrelationId
              ? { executionRunLaunchOrigin: origin.data } : {}),
          };
        }
      }
      return await executor.execute(actionId, input, context);
    },
  };
}
