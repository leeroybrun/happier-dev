import { readActiveMachineId } from '@/daemon/machineIdentity/machineRegistrationStore';
import { startsRunsFromOwnDeviceV1 } from '@happier-dev/protocol/actions/agentStartActions';
import { SESSION_INPUT_RESULT_GET_ACTION_ID_V1, SESSION_OPEN_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { actionInputValidationFailure } from '@happier-dev/protocol/actions/executor/actionInputValidation';
import { isMachineManagedInstallationActionIdV1 } from '@happier-dev/protocol/actions/specs/machineConnectionActionIdsV1';
import type { CliReceivingMachineSetupPlan } from './cliActionDeps/types';
import { BotTemplateInstantiateInputV1Schema, projectBotTemplateInstantiationRequesterInputV1 } from '@happier-dev/protocol/bots/templates/botTemplateActionSchemasV1';
import { readDeploymentReadReceiverMachineId } from '@/deployments/deploymentReadReceiver';
import { createSessionFollowActionDeps, createSessionTrackedTargetCompatibilityDep } from '@/api/sessionFollowActionDeps';
import { measureActionStartPhaseV1 } from '@happier-dev/protocol/actions/executor/agentStartAdmission';
import { projectReviewNewRoundRunInvocationV1 } from '@happier-dev/protocol/actions/executor/executionRuns';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { isProviderActionIdV1 } from '@happier-dev/protocol/providers/providerActionIdsV1';
import { requesterProviderConnectionReaderV1 } from '@happier-dev/protocol/providers/providerActionOwnershipV1';
import { isSessionChannelActionV1, readSignedSessionActionRpcV1 } from '@happier-dev/protocol/rpc/socketSessionAuthorization';
import { createOriginDaemonApprovalOutcomePublisher } from './approvals/publishOutcome';
import { timeApprovalPhase, withApprovalActionTrace } from '@/daemon/externalActions/webLatencyTrace';
import { createSessionReadStateActionDeps } from '@/api/sessionReadStateActionDeps';
import {
  DEFAULT_SESSION_TRANSCRIPT_FOLLOW_LEASE_IDLE_TTL_MS,
  createSessionTranscriptFollowLeaseRegistry,
  type SessionTranscriptFollowLeaseRegistry,
} from '@/api/session/followSessionTranscript';
import type { SessionTranscriptActionItem } from '@/api/session/sessionTranscriptActionInput';
import { createAccountServerActionDeps } from '@/api/accountServerActionDeps';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import { createCliDeploymentActionDeps } from '@/deployments/createCliDeploymentActionDeps';
import { requesterDeploymentHomeStop, resolveRequesterDeploymentPlacement, type RequesterDeploymentPlacementContext } from '@/deployments/resolveRequesterDeploymentMachine';
import { isManagedWorkspaceRefV2, type WorkspaceRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { DeploymentEnvironmentGetResultV1Schema, DeploymentEnvironmentCreateIntentInputV1Schema, isDeploymentEnvironmentPlacementActionV1, resolveDeploymentEnvironmentExecutionMachineIdV1, resolveDeploymentPreviewExecutionMachineIdV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { readApiTokenDeploymentController } from '@/deployments/readApiTokenDeploymentController';
import { DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_MOVE_TO_REPOSITORY_ACTION_ID_V1, DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1, isDeploymentReadActionIdV1, isDeploymentReceiptObservationActionIdV1, isDeploymentTransportActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { admitDeploymentRepositoryCaptureWorkspaceV1, DeploymentMoveToRepositoryInputV1Schema, resolveDeploymentMoveToRepositoryExecutionMachineIdV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentTemplateInstantiateInputV1Schema, resolveDeploymentTemplateExecutionMachineIdV1 } from '@happier-dev/protocol/deployments/deploymentTemplateInstantiationV1';
import { resolveCurrentAccountAdministrationMachine, resolveCurrentAccountMachineTarget } from '@/api/machine/resolveCurrentAccountMachineTarget';
import { configuration } from '@/configuration';
import { logger } from '@/ui/logger';
import { readUnexpectedActionErrorDiagnosticV1 } from '@happier-dev/protocol/actions/actionFailureCauseV1';
import { isServerProfileHomeIdentity, resolveServerProfileHomeIdentityId } from '@/server/serverProfiles';
import { getDaemonMachineAdmissionTransport, getDaemonClientActionExecutor, getDaemonConfidentialSecretFillExecutor, getDaemonConfidentialActionInputsExecutor, getDaemonSessionSecretRequestTargetResolver, MachineAdmissionTransportUnavailableError } from '@/daemon/machineAdmissionTransport';
import { resolveCliApiTokenForSdk } from '@/auth/cliApiToken';
import {
  normalizeServerHttpBaseUrl,
  runWithServerHttpBaseUrl,
} from '@/api/client/serverHttpBaseUrl';
import {
  hasStoredSessionCredentialProvenance,
  isMachineCliSignIn,
  readStoredCredentialsForServerId,
  sameStoredCredentials,
  type StoredCredentials,
} from '@/persistence';
import {
  isFullSessionId,
  resolveSessionIdOrPrefix,
  resolveSessionIdOrPrefixFromSessionList,
  type SessionSelectorListPage,
} from '@/session/query/resolveSessionId';
import {
  resolveSessionMetadataCryptoFromCredentials,
  tryDecryptSessionOwnerMetadataView,
  type SessionTransportEncryptionMaterial,
} from '@/session/transport/encryption/sessionEncryptionContext';
import { resolveSessionTransportContext } from '@/session/services/resolveSessionTransportContext';
import { isSessionCrewRowActionIdV1 } from '@happier-dev/protocol/prompts/roles/roleActionIdsV1';
import { CREW_UPDATE_ACTION_ID_V1 } from '@happier-dev/protocol/sessions/crews/crewActionIdsV1';
import { readCliActionBoundSessionId, resolveCliActionCallerWorkflowTarget } from './resolveCliActionCallerSession';
import { rejectMissingOrArchivedSessionInputV1, requiresMachineAdmissionForSessionInput, resolveSessionInputTargetMachineId, resolveProtectedSessionInputActionTarget, supportsAccountPendingForCliSessionInput } from '@/session/services/sessionInputAdmissionIdentity';
export { resolveProtectedSessionInputActionTarget } from '@/session/services/sessionInputAdmissionIdentity';
import { buildTrustedHostSessionInputAdmissionV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { isSessionMachineNotSharedV1, readSessionAccessProjectionRoleV1, refuseSessionMachineNotSharedV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { SESSION_METADATA_LAYOUT_VERSION_V1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import type { FilesystemAccessPolicy } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemAccessPolicy';
import { loadActionSpecAsync, loadSignedRootActionSpecAsync, resolveActionExecutionPlacementForInput } from '@happier-dev/protocol/actions/actionSpecsAsync';
import { hasDeclaredActionDaemonIngress } from '@happier-dev/protocol/actions/originalExecution';
import { resolveActionApprovalFlow } from '@happier-dev/protocol/actions/actionApprovalMetadata';
import { SessionSendMessageInputSchema } from '@happier-dev/protocol/actions/specs/session/messages';
import type { ActionId, ActionSpec, SignedRootActionId } from '@happier-dev/protocol';
import { bindCallerInput } from '@happier-dev/protocol/actions/actionExecutor';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { createActionExecuteFailureError, isActionExecuteFailure, parseActionExecuteFailure, projectActionFailureCauseV1, readActionErrorCodeV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readActionOutputDiagnostic } from '@happier-dev/protocol/actions/executor/actionFailureDiagnostic';
import { ManagedMachineControllerError } from '@/machines/managed/controllerErrors';
import {
  createDaemonPluginActionExecutor, isPluginActionExecutionDispatchId, readPluginActionExecutionReference,
  type PluginActionExecutionRequestOwner,
} from './createDaemonPluginActionExecutor';
import { readCliPluginActionDiscovery } from './cliPluginActionDiscoveryScope';
import { awaitCliActionResult } from './awaitCliActionResult';
import { formatQualifiedPluginActionId, parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { withExecutionRunStartFailureDetails } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { ACCOUNT_IDENTITY_CONNECT_ACTION_ID_V1, ACCOUNT_IDENTITY_DISCONNECT_ACTION_ID_V1, ACTION_INVOKE_ACTION_ID_V1, ACTION_OPTIONS_RESOLVE_ACTION_ID_V1, ActionIdSchema, isActionSpecReadActionIdV1, isApprovalRequestObservationActionIdV1, isLocalServiceStopActionIdV1, isPersonSignedSessionControlActionIdV1, isWorkspaceSyncRelationshipWriteActionId, PROJECT_SERVICE_RELOCATE_ACTION_ID_V1, SESSION_ROLLBACK_ACTION_ID_V1, SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_SPAWN_CONNECTED_SERVICES_LIST_ACTION_ID_V1, SESSION_STORED_CONVERSATION_READ_ACTION_IDS_V1, WORKFLOW_RUN_START_ACTION_ID_V1, WorkflowActionIdV1Schema } from '@happier-dev/protocol/actions/actionIds';
import { workflowActionAddressesRepositoryV1 } from '@happier-dev/protocol/workflows/actionsV1';
import { TELEMETRY_COSTS_READ_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { hasApiTokenUsageAppCallsScopeV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { isUsageAppCallsReadParentActionIdV1 } from '@happier-dev/protocol/usage/usageActionIdsV1';
import { isSelectedDeploymentDatabaseReadV1, projectDeploymentReadAdmissionV1, projectDeploymentTelemetryReadAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { isSettingsDeclarationActionIdV1, SettingsDeclarationActionInputSchemasV1 } from '@happier-dev/protocol/actions/settingsDeclarationActionFamily';
import { deploymentPreparationOperationForActionV1 } from '@happier-dev/protocol/deployments/deploymentPreparationAdmissionV1';
import { enrichCliActionApprovalContext } from './enrichCliActionApprovalContext';
import { createCliApprovalsArtifactStore } from './approvals/artifactStore';
import { replayLiveCliApprovalOrigin } from './approvals/replayLiveOrigin';
import { readPluginInstallApprovalPendingReview } from '@happier-dev/protocol/actions/actionApprovalPresentation';
import { selectApprovalReplayCredentials } from './approvals/replayCredentials';
import { createTargetActionApprovalDecision, publishTargetActionApprovalResult } from '@happier-dev/protocol/actions/targetActionApprovalDecision';
import { TargetActionApprovalRequestV1Schema } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';
import { normalizeServerIdentityIdCapability } from '@happier-dev/protocol/features/payload/capabilities/serverIdentityCapabilities';
import { resolveActionSessionListAccessFailure } from '@happier-dev/protocol/actions/executor/sessionListAccess';
import { readActionSessionTargetField, replaceActionSessionTargetField } from '@happier-dev/protocol/actions/executor/sessionTargets';
import { normalizeSessionTargetV1 } from '@happier-dev/protocol/actions/sessionTargetV1';
import { SessionListResultSchema } from '@happier-dev/protocol/sessions/control/listResult';
import type { ApprovalExecutionOriginV1, ActionExecuteFailure, ActionExecuteResult, ActionExecutorContext, ActionExecutorDeps, RuntimeActionExecute, TargetActionApprovalRequestV1 } from '@happier-dev/protocol';
import type { RpcActionExecutorContext } from '@/rpc/handlers/_actionDispatchAdapter';
import type {
  ActionTarget,
  PublicActionInputById,
} from '@happier-dev/sdk';
import type { sendSessionMessage } from '@/session/services/sendSessionMessage';
import type {
  ExternalSessionPluginAdmissionOwner,
} from './externalSessions/pluginExternalSessionAdmissionOwner';
import type {
  ResolveAutomationEventAdoptedDefinitionSetV1,
} from '@/plugins/runtime/automations/automationEventActionExecutor';
import type {
  RevalidatePluginActionCallerOccurrence,
  RevalidatePluginActionCallerMaterialization,
} from '@/plugins/runtime/invocation/services/actionCaller';
import type { ComposerAttachmentSendPreparationRegistryV1 } from '@/session/composer/prepareComposerAttachmentDraftsForSendV1';
import type {
  createCliActionDeps,
  CliActionExactHomeTarget,
  MachineActionDirectTargetTransport,
  SessionActionRpcTransport,
  SessionSpawnDirectTargetTransport,
} from './createCliActionDeps';
import type { createCliActionExecutor as CreateCliActionExecutor } from './createCliActionExecutor';
import { createCliTeamCredentialUsageExportAction } from './teamCredentialUsageExportAction';
import type { RecordedApprovalExecutionObservationArgs } from './createCliActionExecutorHarness';
import { consumeDeferredCliApprovalResult } from './approvals/deferredResult';
import { executeLiveDaemonSignedRootAction, type LiveDaemonTargetProbe } from './liveDaemonSignedRootAction';
import { executeOriginalAccountCliApprovalRequest } from './approvals/originalAccountRequest';
import { createScopedAccountEncryptionModeCache, runWithScopedAccountEncryptionModeCache } from '@/api/client/accountEncryptionMode';
import { ConnectedServiceCredentialHttpClient } from '@/api/client/connectedServiceCredentialApi';
import { isControllerDeploymentMutationAction, readControllerDeploymentDispatch } from './controllerDeploymentDispatch';
import { createCredentialedWorkflowActionAdmissionReader, withWorkflowStepAdmissionWitness } from '@/daemon/workflows/workflowActionAdmission';
import { readWorkflowActionPolicyAdmissionContext } from '@/daemon/workflows/workflowActionContext';
import { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { resolveActionOriginationPreferenceFailureV1 } from '@happier-dev/protocol/actions/executor/actionOriginationPreferences';
import { createActionSettingsProvider, createSnapshotActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { readWorkflowReviewVerifierRequester } from '@/daemon/lifecycle/requesterWorkAttribution';
import { matchesAdmittedReviewVerificationSuggestion } from '@happier-dev/protocol/reviews/reviewRoundBindingV1';
import { resolveAccountSettingsScopeKeyForToken } from '@/settings/accountSettings/accountSettingsScopeKey';
import { resolveFilesystemTransferCustodyFailure } from './filesystemTransferCustody';
import { ensureCliActionPolicySettings } from './ensureCliActionPolicySettings';
import { reconcileExternalActionTarget, requiresManagedMachineDaemonIngress, resolveManagedControlControllerTarget, resolveExternalActionMachineTarget, resolveSelectedExternalActionMachineTarget } from '@/daemon/externalActions/reconcileExternalActionTarget';
import { isActionRefusedWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { dispatchLocalManagedMachineSetup, dispatchLocalManagedMachineSetupPlan, dispatchOriginalAccountAction, keepsOriginalWorkspaceSyncApprovalOnRequester, prepareOriginalAccountPresetAcquire, readExactProviderRestartMachineId, readExternalActionRequesterInvocation, requiresOriginalAccountMachineActionProof, resolveExternalActionServerRequestHeaders, resolveOriginalAccountActionPlacement, withScopedExternalActionAuthorizationVerification, type ExternalActionMachineRequestSigningKey } from '@/api/externalActionExecutionAuthorization';
import { projectInstalledCredentialsForCall, projectRequesterAccountActionAuthorization, readRequesterActionCredentialRefusal, requireAccountKeysForClientActions } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { observeManagedChildApprovalExecution } from '@/api/managedChildApproval';
import { ManagedResourceTargetV1Schema, MachineSetupApplyInputV1Schema, MachineSetupPlanInputV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import { readManagedMachineRead } from '@/machines/managed/readManagedMachine';
import { isMachineSetupPlanOrApplyActionIdV1, MACHINE_SETUP_APPLY_ACTION_ID_V1, MANAGED_EXEC_ACTION_ID_V1, MANAGED_GET_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { isHostAdmittedReviewedChildPolicyV1, readHostReviewedChildOperationV1 } from '@happier-dev/protocol/actions/actionExecutor';
import {
  fetchServerFeaturesSnapshot,
  type CliServerFeaturesSnapshot,
} from '@/features/serverFeaturesClient';
import type { RuntimeActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { isSessionBoardActionIdV1 } from '@happier-dev/protocol/sessions/board/actionIds';
import { ProjectServiceRelocateInputV1Schema } from '@happier-dev/protocol/workspaces/projectServiceRelocationV1';
import { isWorkspaceSyncStopAction, prepareWorkspaceSyncStopPlacement } from '@/workspaces/sync/resolveWorkspaceSyncStopController';
import { WORKSPACE_SYNC_RELATIONSHIP_WRITE_ACTION_INPUT_SCHEMAS_V1 } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { DeploymentPrepareInputV1Schema } from '@happier-dev/protocol/deployments/deploymentPreparationV1';
import { LOCAL_SERVICE_CONTROL_ACTION_RPC_METHODS, readLocalServiceControlActionRequest } from '@happier-dev/protocol/actions/specs/localServices';
import { PROJECT_FINITE_ACTION_RPC_METHODS_V1 } from '@happier-dev/protocol/actions/projectActionFamily';
import { readAuthTokenProvenance } from '@happier-dev/protocol/auth/authToken';
import { decodeJwtPayload, readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { readProjectAccountRows } from '@/workspaces/projectAccountRows';
import { resolveWorkspaceRefById } from '@/workspaces/workspaceRefsV1';
import { FilesystemPreparedCopyInputSchema, FilesystemTargetCopyInputSchema, FilesystemUploadOutputSchema } from '@happier-dev/protocol/actions/filesystemActionFamily';
import { ActionApprovalRequestCreatedResultSchema, ActionExecuteFailureSchema,
  type ActionApprovalRequestCreatedResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readExternalActionRequesterPolicy, resolveActionApprovalRouting } from '@happier-dev/protocol/actions/actionApprovalPolicy';
import { PROVIDER_CONNECTION_DESCRIBE_ACTION_ID_V1 } from '@happier-dev/protocol/providers/providerActionIdsV1';
import { isActionEnabledByActionsSettings } from '@happier-dev/protocol/actions/actionSettings';
import { readInitiatingActionCallerV1, resolveInvocationAuthority } from '@happier-dev/protocol/actions/invocationAuthority';
import { MachineAccessGrantsListResultV1Schema, MachineAvailabilityDiagnosticV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { requireMachineRequesterCustodyAccessV1 } from '@happier-dev/protocol/sessions/creation/requesterCustodyAccessV1';
import { readActionFailureEnvelope } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { bindPresentUserActionConfirmationV1 } from '@happier-dev/protocol/actions/executor/approvalReview';
import { projectRequesterSessionCredentialDisclosure, projectExternalActionRequesterInvocationV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { createTargetedActionRpcRequestV1 } from '@happier-dev/protocol/actions/actionRpcTransport';
import { callExactMachineRpc, readMachineRpcRequestDisposition } from '@/session/transport/rpc/machineRpc';
import { callSessionRpc } from '@/session/transport/rpc/sessionRpc';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import type { createCredentialedFilesystemTransferClient } from '@/machines/transfer/createCredentialedFilesystemTransferClient';
import type { createPreparedFilesystemTransferClient } from '@/machines/transfer/preparedFilesystemTransferClient';
import { settleFilesystemTransferCleanup } from '@/machines/transfer/settleFilesystemTransferCleanup';
import { resolveActionCliCredentialTarget } from '@/cli/actions/actionServerTarget';
import type { AdmittedDeploymentArchiveChildForHost } from '@/api/deploymentChildExecutionAuthorization';
import { projectDeploymentFailure } from '@/deployments/deploymentFailure';
import { executeActionOperationActionV1 } from '@happier-dev/protocol/actions/executor/actionOperationActions';
import { ActionOperationActionInputSchemasV1 } from '@happier-dev/protocol/actions/specs/actionOperations';
import { ACTION_OPERATION_CANCEL_ACTION_ID_V1 } from '@happier-dev/protocol/actions/operations/actionIdsV1';
import { getServerProfile } from '@/server/serverProfiles';
import { areServerProfileIdentifiersEquivalent } from '@happier-dev/protocol/features/payload/capabilities/serverIdentityCapabilities';
import { readSessionMemoryEnabledV1 } from '@happier-dev/protocol/sessions/context/sessionContextV1';
import { SessionSpawnNewMachineActionInputV2Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { getActiveAccountSettingsSnapshot, getActiveAccountSettingsSnapshotLifetimeToken } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { createInvocationSavedSecretOperationContextV1, createRequesterSettingsUnavailableError } from "@/settings/secrets/savedSecretOperationContext";
import { createCliPersonalSavedSecretActionExecute } from '@/settings/secrets/personalSavedSecretActionHost';
import { isRequesterAppWorkflowStartV1, readApprovalRequesterDecisionV1, readLiveCliApprovalOriginScope, resolveApprovalExecutor, type ApprovalRequestV2, type StoredApprovalRequestV2 } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { resolveCliApprovalDecisionPlacement } from './approvals/decisionPlacement';
import { isCliTerminalAccountLifecycleActionId, isOriginalCliActionContext } from './cliActionDeps/terminalClientActions';
import { hasSessionMcpContext } from '@/mcp/runtime/sessionMcpLocalContext';
import { executeAgentShellAction } from './agentShellAction';
import { ExternalActionExecutionAuthorizationV1Schema, isExternalActionDeploymentWorkflowActionIdV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { hasPresentUserActionConsentV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import { isApprovalDecisionReviewerBindingV1 } from '@happier-dev/protocol/actions/externalActionBindingAuthority';
import { isMachineTerminalActionId } from '@happier-dev/protocol/actions/specs/machineTerminal';
import { createHostApprovalOriginCurrentness } from './approvals/hostOriginCurrentness';
import { runTracedExternalActionStage, runTracedExternalActionInnerStage } from '@/daemon/externalActions/externalActionPhase';
import { rethrowRequesterHomeReadFailure } from "@/daemon/sessionEncryption/requesterCurrentness";
import {
  executePatPublicAction,
  executePatPublicActionPlan,
  readAccountWorkspaceRef,
  readSourceWorkspaceSelector,
  readSourceWorkspaceWrite,
  resolveAccountWorkspaceMachine,
  resolveConfiguredMachineTarget,
  resolvePatActionTransportPlan,
  resolvePatMachineTarget,
  resolvePatSessionTarget,
  type CliActionMachineTarget,
  type CliActionSessionTarget,
  type PatActionTransportPlan,
  type PatReadyActionTransportPlan,
} from './patPublicActionExecutor';
export { readSourceWorkspaceWrite, resolveAccountWorkspaceMachine };

type CliActionExecutor = ReturnType<typeof CreateCliActionExecutor>;

async function loadActionSpec(actionId: ActionId): Promise<ActionSpec> {
  return await loadActionSpecAsync(actionId)
    ?? (await import('@happier-dev/protocol/actions/actionSpecs')).getActionSpec(actionId);
}

async function parseSignedRootActionId(actionId: string): Promise<SignedRootActionId | null> {
  const spec = await loadSignedRootActionSpecAsync(actionId);
  return spec ? spec.id as SignedRootActionId : null;
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized ? normalized : null;
}

function readRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Readonly<Record<string, unknown>>
    : null;
}

function actionResolutionFailure(params: Readonly<{
  code: string;
  candidates?: readonly string[];
  details?: Readonly<Record<string, unknown>>;
}>): ActionExecuteResult {
  return {
    ok: false,
    errorCode: params.code,
    error: params.code,
    ...(params.details || params.candidates && params.candidates.length > 0
      ? { details: { ...params.details, ...(params.candidates?.length ? { candidates: params.candidates } : {}) } }
      : {}),
  };
}

function actionFailure(errorCode: string): ActionExecuteFailure {
  return { ok: false, errorCode, error: errorCode };
}

function projectRoutingDispatchException(actionId: string, error: unknown, signal?: AbortSignal): ActionExecuteFailure {
  if (signal?.aborted) return actionFailure('cancelled');
  const phase = 'action.routing.dispatch';
  const readCode = readActionErrorCodeV1(error);
  // The shared normalizer names the cause: an unreachable Home is that, not a socket code.
  const code = readCode && normalizeActionExecutorThrownError(error, phase, readCode).errorCode;
  if (code && actionId === SESSION_ROLLBACK_ACTION_ID_V1) {
    return { ok: false, ...normalizeActionExecutorThrownError(error, phase, code) };
  }
  if (!code) {
    logger.warnLocalFile('[Action] Unexpected routing dispatch error', { actionId, phase, ...readUnexpectedActionErrorDiagnosticV1(error) });
  }
  return { ...actionFailure(code ?? 'internal_error'), failureCause: projectActionFailureCauseV1(error, phase) };
}

/**
 * A stored terminal credential can never mint the fresh `approval.request.decide`
 * root a replay needs (Protocol reviewer owner), and this computer's Account sign-in
 * never mints it for an agent. Refuse approve before any consent write or mint so
 * the person is sent to an Account sign-in.
 */
function readTerminalApprovalReviewerRefusal(credentials: StoredCredentials,
  authority: ActionExecutorContext['authority']): ActionExecuteFailure | null {
  if (!hasStoredSessionCredentialProvenance(credentials)) return null;
  const provenance = readAuthTokenProvenance(decodeJwtPayload(credentials.token), { allowLegacyHome: true })?.provenance;
  if (provenance?.kind === 'terminal' ? isApprovalDecisionReviewerBindingV1({ authentication: { kind: 'terminal' } })
    : authority !== 'account_automation' || !isMachineCliSignIn(credentials)) return null;
  return { ok: false, errorCode: 'present_user_required', error: 'present_user_required', effectAttempted: false,
    details: { reason: 'approval_reviewer_required' } };
}

function combineInvocationSignals(
  invocationSignal: AbortSignal | undefined,
  requestSignal: AbortSignal | undefined,
): AbortSignal | undefined {
  if (!invocationSignal) return requestSignal;
  if (!requestSignal || requestSignal === invocationSignal) return invocationSignal;
  return AbortSignal.any([invocationSignal, requestSignal]);
}

function createOneShotPatInvocation(runOnce: () => Promise<ActionExecuteResult>) {
  let resultPromise: Promise<ActionExecuteResult> | null = null;
  return Object.freeze({
    run: () => {
      resultPromise ??= Promise.resolve().then(runOnce);
      return resultPromise;
    },
  });
}

/**
 * Whether an approved replay re-enters requester admission with a fresh
 * `approval.request.decide` root. The stored origin has no private
 * credentials, so the deciding requester supplies them; Workflow roots need
 * the same custody even on the requester's own controller. A retained plugin
 * review is delivered to its daemon instead, like the UI replay adapter.
 */
function readApprovalReplayDecisionAdmission(request: ApprovalRequestV2 | StoredApprovalRequestV2): 'fresh' | 'foreign_target_only' | null {
  if (request.actionId === 'plugins.install' && readPluginInstallApprovalPendingReview(request.preview) !== null) return null;
  // A stored Artifact carries the root as JSON; parse it once with its schema.
  const authorization = request.executionOriginV1.externalActionExecutionAuthorization;
  if (authorization === undefined) return 'foreign_target_only';
  const parsed = ExternalActionExecutionAuthorizationV1Schema.safeParse(authorization);
  if (!parsed.success) return null;
  const binding = parsed.data.binding;
  return 'authentication' in binding && (binding.accountId !== binding.custodianAccountId
    || binding.workflowActionOrigin && !binding.workflowActionOrigin.sessionLeaf
      && !binding.workflowActionOrigin.sessionAuthority) ? 'fresh' : null;
}

function shouldUsePatPublicActionTransport(
  credentials: StoredCredentials,
  _context: ActionExecutorContext | undefined,
): boolean {
  return credentials.credentialProvenance === 'api_token';
}

type CliActionFixedServerTarget =
  | Readonly<{ serverId?: undefined; serverApiUrl?: undefined }>
  | Readonly<{ serverId: string; serverApiUrl: string }>;

export type CliActionMachineAdmissionTransport = NonNullable<
  Parameters<typeof sendSessionMessage>[0]['machineAdmissionTransport']
>;

const invocationServerFeaturesStorage = new AsyncLocalStorage<Map<string, CliServerFeaturesSnapshot>>();

function createApprovalRoutingContext(
  params: Pick<Parameters<typeof createCliActionExecutionCoreFromCredentials>[0],
    'serverIdentityId' | 'machineId' | 'resolveServerFeaturesSnapshot'>,
  fixedServerId: string | null,
  approvalServerApiUrl: string,
) {
  // Reuse one ready authenticated snapshot across invocations on this executor
  // for the same exact Home and bearer token. Non-ready results are reused only
  // within the same invocation (preventing redundant retries inside one call)
  // and never across invocations; a token change forces a fresh observation.
  let readySnapshot: Readonly<{ token: string; snapshot: CliServerFeaturesSnapshot }> | null = null;
  let pendingSnapshot: Readonly<{ token: string; promise: Promise<CliServerFeaturesSnapshot> }> | null = null;
  const resolveServerFeaturesSnapshotForCredentials = async (
    credentials: StoredCredentials,
    signal?: AbortSignal,
  ): Promise<CliServerFeaturesSnapshot | undefined> => {
    if (params.resolveServerFeaturesSnapshot) return await params.resolveServerFeaturesSnapshot();
    signal?.throwIfAborted();
    if (readySnapshot && readySnapshot.token === credentials.token) {
      return readySnapshot.snapshot;
    }
    const invocationCache = invocationServerFeaturesStorage.getStore();
    const invocationSnapshot = invocationCache?.get(credentials.token);
    if (invocationSnapshot) {
      return invocationSnapshot;
    }
    if (pendingSnapshot && pendingSnapshot.token === credentials.token) {
      const pending = pendingSnapshot.promise;
      if (!signal) return await pending;
      return await new Promise<CliServerFeaturesSnapshot>((resolve, reject) => {
        const onAbort = () => {
          signal.removeEventListener('abort', onAbort);
          reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
        };
        signal.addEventListener('abort', onAbort, { once: true });
        pending.then(
          snapshot => { signal.removeEventListener('abort', onAbort); resolve(snapshot); },
          error => { signal.removeEventListener('abort', onAbort); reject(error); },
        );
        if (signal.aborted) onAbort();
      });
    }
    const token = credentials.token;
    const promise = fetchServerFeaturesSnapshot({
      serverUrl: approvalServerApiUrl,
      token,
      ...(signal ? { signal } : {}),
    }).then(snapshot => {
      if (snapshot.status === 'ready') {
        readySnapshot = { token, snapshot };
      }
      invocationCache?.set(token, snapshot);
      return snapshot;
    }).finally(() => {
      if (pendingSnapshot?.promise === promise) pendingSnapshot = null;
    });
    if (!signal) {
      pendingSnapshot = { token, promise };
    }
    return await promise;
  };
  const enrichApprovalRoutingContext = async (
    context: ActionExecutorContext | undefined,
    credentials: StoredCredentials,
  ): Promise<ActionExecutorContext> => enrichCliActionApprovalContext({
    context,
    serverIdentityId: params.serverIdentityId,
    machineId: params.machineId,
    fixedServerId,
    resolveServerFeaturesSnapshot: () => resolveServerFeaturesSnapshotForCredentials(credentials),
  });
  const resolveInvocationRoutingContext = async (context: ActionExecutorContext | undefined, credentials: StoredCredentials,
    actionId?: string) => {
    // Resolve dependency Home identity without caller identity, then reuse that
    // exact observation for context enrichment and factory binding. Nothing is
    // retained across invocations; caller-provided identity remains descriptive.
    // Ordinary original-host Account reads do not consume cryptographic Home
    // identity. Approval-origin construction owns that demand if policy asks.
    const deferHomeIdentity = actionId === 'account.security.get' && isOriginalCliActionContext(context ?? {});
    const routingScope = context?.surface === 'cli' && context.defaultSessionId
      ? { surface: context.surface, defaultSessionId: context.defaultSessionId }
      : undefined;
    const runtimeContext = deferHomeIdentity
      ? await enrichCliActionApprovalContext({ context: routingScope, serverIdentityId: params.serverIdentityId,
          machineId: params.machineId, fixedServerId, resolveServerFeaturesSnapshot: async () => undefined })
      : await enrichApprovalRoutingContext(routingScope, credentials);
    return {
      serverIdentityId: runtimeContext.serverIdentityId,
      ...(deferHomeIdentity || !runtimeContext.serverIdentityId ? { prepareApprovalExecutionOriginContext: async () => ({
        serverIdentityId: runtimeContext.serverIdentityId
          ?? (deferHomeIdentity ? (await enrichApprovalRoutingContext(undefined, credentials)).serverIdentityId : undefined),
      }) } : {}),
      context: await enrichCliActionApprovalContext({
        context, serverIdentityId: runtimeContext.serverIdentityId,
        machineId: runtimeContext.defaultSessionMachineId, fixedServerId,
        resolveServerFeaturesSnapshot: async () => undefined,
      }),
    };
  };
  return { resolveServerFeaturesSnapshotForCredentials, enrichApprovalRoutingContext, resolveInvocationRoutingContext };
}

function createCredentialSelectionReader(params: Readonly<{
  credentials: StoredCredentials;
  readCredentials?: () => Promise<StoredCredentials | null>;
}>) {
  // This executor acts for the Account it was built with. A fresh read naming
  // another Account (a sign-in stored while this process lives) is not a refresh.
  const executorAccountId = readAccountIdFromToken(params.credentials.token);
  return async (): Promise<Readonly<{ credentials: StoredCredentials | null; accountChanged: boolean }>> => {
    const current = params.readCredentials
      ? await params.readCredentials().catch(error => { rethrowRequesterHomeReadFailure(error); return null; })
      : params.credentials;
    const accountChanged = Boolean(current && executorAccountId && readAccountIdFromToken(current.token) !== executorAccountId);
    return { credentials: accountChanged ? null : current, accountChanged };
  };
}

function createCliActionExecutionCoreFromCredentials(params: Readonly<{
  credentials: StoredCredentials;
  accountIdentityConnectAction?: ActionExecutorDeps['accountIdentityConnectAction'];
  presentUserActionConfirmation?: ActionExecutorDeps['presentUserActionConfirmation'];
  happyHomeDir?: Parameters<typeof CreateCliActionExecutor>[0]['happyHomeDir'];
  admittedAccountEncryptionMode?: Parameters<typeof createCliActionDeps>[0]['admittedAccountEncryptionMode'];
  decisionApprovalStore?: Parameters<typeof createCliActionDeps>[0]['decisionApprovalStore'];
  connectedAccountAuthenticationHost?: Parameters<typeof createCliActionDeps>[0]['connectedAccountAuthenticationHost'];
  readHostedSessionMetadata?: Parameters<typeof createCliActionDeps>[0]['readHostedSessionMetadata'];
  consumeConnectedServiceRecoveryCredit?: Parameters<typeof createCliActionDeps>[0]['consumeConnectedServiceRecoveryCredit'];
  openTeamCredentialQuotaTunnel?: Parameters<typeof createCliActionDeps>[0]['openTeamCredentialQuotaTunnel'];
  executeTeamCredentialBrokerAction?: Parameters<typeof CreateCliActionExecutor>[0]['executeTeamCredentialBrokerAction'];
  requesterSessionBootstrap?: Parameters<typeof createCliActionDeps>[0]['requesterSessionBootstrap'];
  savedSecretOperationContext?: Parameters<typeof createCliActionDeps>[0]['savedSecretOperationContext'];
  resolveTransitionConnectedServiceAdmission?: Parameters<typeof createCliActionDeps>[0]['resolveTransitionConnectedServiceAdmission'];
  providerPreparedSavedSecret?: Parameters<typeof createCliActionDeps>[0]['providerPreparedSavedSecret'];
  projectModelsForAccount?: Parameters<typeof createCliActionDeps>[0]['projectModelsForAccount'];
  executeProviderForAccount?: Parameters<typeof createCliActionDeps>[0]['executeProviderForAccount'];
  describeProviderForRequester?: Parameters<typeof createCliActionDeps>[0]['describeProviderForRequester'];
  sessionMessageReplyPublisher?: Parameters<typeof createCliActionDeps>[0]['sessionMessageReplyPublisher'];
  postAgentDiscussionMessage?: Parameters<typeof createCliActionDeps>[0]['postAgentDiscussionMessage'];
  postWorkflowDiscussionMessage?: Parameters<typeof createCliActionDeps>[0]['postWorkflowDiscussionMessage'];
  workflowRequesterCustody?: Parameters<typeof createCliActionDeps>[0]['workflowRequesterCustody'];
  scmFilesystemAccessPolicy?: FilesystemAccessPolicy;
  readScmAgentIsolation?: import('./cliActionDeps/types').CliActionDepsParams['readScmAgentIsolation'];
  usageHistoryPort?: Parameters<typeof createAccountServerActionDeps>[0]['usageHistoryPort'];
  /** Receives the exact dispatch boundary for Home-owned HTTP Actions. */
  onAccountServerRequestIssued?: () => void;
  onApprovalRequested?: Parameters<typeof CreateCliActionExecutor>[0]['onApprovalRequested'];
  /** Nobody can answer here: an Action that asks is refused instead of leaving a request in the Inbox. */
  refuseUnansweredAsk?: true;
  onPublicLinkIssued?: Parameters<typeof CreateCliActionExecutor>[0]['onPublicLinkIssued'];
  managedAcquireSignInCustody?: Parameters<typeof CreateCliActionExecutor>[0]['managedAcquireSignInCustody'];
  /**
   * Stored-content material this composition already holds for one exact
   * Session, for a host whose credentials carry no Account encryption material.
   */
  resolveExactSessionEncryptionMaterial?: (sessionId: string) => SessionTransportEncryptionMaterial | null;
  openRequesterSessionHere?: Parameters<typeof createCliActionDeps>[0]['openRequesterSessionHere'];
  /** Credential-scoped canonical policy shared with pre-execution discovery. */
  actionsSettingsProvider?: RuntimeActionSettingsProvider;
  /** Exact admitted-turn depth supplied by the authenticated Session host. */
  getCurrentTurnWorkDepth?: Parameters<typeof CreateCliActionExecutor>[0]['getCurrentTurnWorkDepth'];
  resolvePluginNotifications?: Parameters<typeof CreateCliActionExecutor>[0]['resolvePluginNotifications'];
  readPluginVoiceProviders?: Parameters<typeof CreateCliActionExecutor>[0]['readPluginVoiceProviders'];
  /** Explicit CLI machine selector for public Action transport. */
  machineId?: string;
  includeInheritedHistory?: true;
  readCredentials?: () => Promise<StoredCredentials | null>;
  /** In-process observation admitted by this host with its installed credentials and live Account policy. */
  installedAccountActionSignal?: AbortSignal;
  readOwnedMachine?: Parameters<typeof createCliActionDeps>[0]['readOwnedMachine'];
  resolveAutomationEventAdoptedDefinitionSet?: ResolveAutomationEventAdoptedDefinitionSetV1;
  resolveAuthenticatedAccountId?: (signal?: AbortSignal) => Promise<string>;
  acquireAutomationEventObservationRegistry?: Parameters<typeof CreateCliActionExecutor>[0]['acquireAutomationEventObservationRegistry'];
  revalidatePluginActionCallerMaterialization?: RevalidatePluginActionCallerMaterialization;
  revalidatePluginActionCallerOccurrence?: RevalidatePluginActionCallerOccurrence;
  runtimeActionExecute?: RuntimeActionExecute;
  prepareLocalServiceStartApproval?: ActionExecutorDeps['prepareLocalServiceStartApproval'];
  clientActionExecute?: ActionExecutorDeps['clientActionExecute'];
  confidentialSecretFill?: ActionExecutorDeps['confidentialSecretFill'];
  confidentialActionInputs?: ActionExecutorDeps['confidentialActionInputs'];
  workflowAction?: ActionExecutorDeps['workflowAction'];
  acquireWorkflowPlacement?: ActionExecutorDeps['acquireWorkflowPlacement'];
  registerWorkflowTriggerList?: Parameters<typeof createCliActionDeps>[0]['registerWorkflowTriggerList'];
  managedMachineAction?: ActionExecutorDeps['managedMachineAction'];
  managedPolicyOperation?: true;
  machinePresetPrepare?: ActionExecutorDeps['machinePresetPrepare'];
  acquireSessionIsolationSandbox?: Parameters<typeof createCliActionDeps>[0]['acquireSessionIsolationSandbox'];
  machineRecipesRead?: ActionExecutorDeps['machineRecipesRead'];
  /** The receiving daemon's native plan for its own Machine; see `CliActionDepsParams`. */
  receivingMachineSetupPlan?: CliReceivingMachineSetupPlan;
  machineReachabilityAction?: ActionExecutorDeps['machineReachabilityAction'];
  sessionStop?: ActionExecutorDeps['sessionStop'];
  restartSessionWithConnectedAccount?: ActionExecutorDeps['sessionRuntimeRefresh'];
  hostActionApprovalLifetime?: ActionExecutorDeps['hostActionApprovalLifetime'];
  runActionOperation?: ActionExecutorDeps['runActionOperation'];
  projectAction?: ActionExecutorDeps['projectAction'];
  deploymentAction?: ActionExecutorDeps['deploymentAction'];
  deploymentTelemetrySet?: ActionExecutorDeps['deploymentTelemetrySet'];
  deploymentBackupAction?: ActionExecutorDeps['deploymentBackupAction'];
  deploymentRestore?: ActionExecutorDeps['deploymentRestore'];
  projectReadinessRead?: ActionExecutorDeps['projectReadinessRead'];
  deploymentTemplateInstantiate?: ActionExecutorDeps['deploymentTemplateInstantiate'];
  deploymentMoveToRepository?: ActionExecutorDeps['deploymentMoveToRepository'];
  prepareDeploymentTemplateInstantiation?: ActionExecutorDeps['prepareDeploymentTemplateInstantiation'];
  resolveEnvironmentApprovalScope?: ActionExecutorDeps['resolveEnvironmentApprovalScope'];
  prepareDeploymentAction?: ActionExecutorDeps['prepareDeploymentAction'];
  prepareDeploymentTeardown?: ActionExecutorDeps['prepareDeploymentTeardown'];
  prepareDeploymentEnvironmentCreate?: ActionExecutorDeps['prepareDeploymentEnvironmentCreate'];
  prepareHostReviewedChildren?: ActionExecutorDeps['prepareHostReviewedChildren'];
  readApprovedOperation?: ActionExecutorDeps['readApprovedOperation'];
  deploymentPrepare?: ActionExecutorDeps['deploymentPrepare'];
  machineGuardAction?: ActionExecutorDeps['machineGuardAction'];
  organizationPolicy?: ActionExecutorDeps['organizationPolicy'];
  projectWorkerAction?: ActionExecutorDeps['projectWorkerAction'];
  projectDefinitionAction?: ActionExecutorDeps['projectDefinitionAction'];
  filesystemActionExecute?: ActionExecutorDeps['filesystemActionExecute'];
  workspaceFilesReplace?: ActionExecutorDeps['workspaceFilesReplace'];
  workspaceFilesReplacePreview?: ActionExecutorDeps['workspaceFilesReplacePreview'];
  workspaceFilesExec?: ActionExecutorDeps['workspaceFilesExec'];
  languageIntelligenceApply?: ActionExecutorDeps['languageIntelligenceApply'];
  skillMachineActionExecute?: ActionExecutorDeps['skillMachineActionExecute'];
  restoreManagedWorkflowWorkspaceSource?: Parameters<typeof createCliActionDeps>[0]['restoreManagedWorkflowWorkspaceSource'];
  resolveWorkflowRequesterFolder?: Parameters<typeof createCliActionDeps>[0]['resolveWorkflowRequesterFolder'];
  workflowAcceptedAuthorizationCurrentness?: Parameters<typeof CreateCliActionExecutor>[0]['workflowAcceptedAuthorizationCurrentness'];
  sessionActionConfirmation?: ActionExecutorDeps['sessionActionConfirmation'];
  /** Current committed contributed Action declarations for catalog discovery. */
  listContributedActionDefinitions?: ActionExecutorDeps['listContributedActionDefinitions'];
  inputTypeDeps?: Pick<ActionExecutorDeps, 'resolveInputType' | 'readInputTypeResource'>;
  /** Daemon-owned execution bypasses its own authenticated control bridge. */
  pluginActionExecutionOwner?: 'daemon_control' | 'current_process';
  /** Credentialed capability receiver; not an Account grant or source selector. */
  accountPluginActions?: true;
  executeInvokingUiAction?: import('@/plugins/runtime/invocation/actions/executeContributedAction').ClientContributedActionExecutor;
  /** In-process daemon owner for plugin review/apply custody. */
  pluginChangeService?: Parameters<typeof createCliActionDeps>[0]['pluginChangeService'];
  /** Root `happier actions` is a signed client of the daemon External Action API. */
  externalActionClient?: true;
  externalSessionPluginAdmissionOwner?: ExternalSessionPluginAdmissionOwner;
  /** The committed plugin-runtime owner for the built-in `action.invoke` Action. */
  invokeContributedAction?: ActionExecutorDeps['invokeContributedAction'];
  /** Exact daemon replay for API target-action approvals. */
  targetActionApprovalReplay?: ActionExecutorDeps['targetActionApprovalReplay'];
  /** Current Account/Home/target proof for durable core Action replay. */
  isApprovalExecutionOriginCurrent?: ActionExecutorDeps['isApprovalExecutionOriginCurrent'];
  prepareApprovalExecutionAuthorization?: ActionExecutorDeps['prepareApprovalExecutionAuthorization'];
  bindApprovedApiTokenExecution?: (execute: NonNullable<ActionExecutorDeps['accountApiTokensCreateAction']>) =>
    NonNullable<ActionExecutorDeps['prepareApprovedApiTokenExecution']>;
  /** Canonical daemon Automation occurrence owner for durable replay. */
  isAutomationRunCurrent?: (caller: Extract<
    ApprovalExecutionOriginV1['caller'],
    Readonly<{ kind: 'automationRun' }>
  >) => Promise<boolean> | boolean;
  /** The exact daemon external-session RPC owner for host-stamped API requests. */
  hostExternalSessionAction?: ActionExecutorDeps['hostExternalSessionAction'];
  /** Canonical daemon-owned workspace conflict Action execution. */
  /** Exact daemon-owned Session spawn transport; never a generic peer forwarder. */
  sessionSpawnDirectTargetTransport?: SessionSpawnDirectTargetTransport;
  /** In-process transport to the current daemon's canonical machine Action handlers. */
  machineActionDirectTargetTransport?: MachineActionDirectTargetTransport;
  readRequesterWorkspaceScope?: Parameters<typeof createCliActionDeps>[0]['readRequesterWorkspaceScope'];
  sessionActionRpcTransport?: SessionActionRpcTransport;
  machineAdmissionTransport?: CliActionMachineAdmissionTransport;
  /** Late-bound plugin-runtime Composer attachments for declared Session input. */
  resolveComposerAttachmentSendPreparation?: () => ComposerAttachmentSendPreparationRegistryV1 | null;
  /** Account runtimes qualify declarations locally and prepare through the target Session. */
  composerAttachmentPreparationTarget?: 'session';
  sessionLogAccess?: Readonly<{
    workingDirectory: string;
    accessPolicy: FilesystemAccessPolicy;
    getAdditionalAllowedReadDirs?: () => ReadonlyArray<string>;
  }>;
  /**
   * Daemon composition injects its process-lifetime registry so finite Action
   * requests can release leases retained by earlier requests.
   */
  transcriptFollowLeaseRegistry?: SessionTranscriptFollowLeaseRegistry;
  /** Exact installation key used only for proof-bound external Action Home requests. */
  externalActionMachineRequestPrivateKey?: ExternalActionMachineRequestSigningKey;
  externalActionMachineInstallationId?: string;
  /** Cryptographic identity observed from this exact Home endpoint. */
  serverIdentityId?: string;
  /** Installed Account for the exact credential, including opaque API credentials. */
  finiteTransferAccountId?: string;
  /** Exact Action Home's existing feature snapshot source; never probes from a detail read. */
  resolveServerFeaturesSnapshot?: () =>
    | CliServerFeaturesSnapshot
    | undefined
    | Promise<CliServerFeaturesSnapshot | undefined>;
  /**
   * Explicit opt-in for one-shot CLI commands to share a scoped account
   * encryption mode cache across sequential calls on this executor. Long-lived
   * hosts (daemons, MCP servers, agent runners) keep per-invocation scopes.
   */
  shareAccountEncryptionModeCache?: boolean;
  /**
   * One-shot live daemon probe already observed by the CLI fast-path during
   * this same invocation, consumed once for the matching `serverId` so a
   * fallback does not re-ping the same daemon.
   */
  initialLiveDaemonTargetProbe?: LiveDaemonTargetProbe;
}> & CliActionFixedServerTarget): ReturnType<typeof CreateCliActionExecutor> & Readonly<{
  bindInvocation(signal: AbortSignal, approvalLifetime?: ActionExecutorDeps['hostActionApprovalLifetime']): ReturnType<typeof CreateCliActionExecutor>;
  resolveSessionTarget(idOrPrefix: string): Promise<CliActionSessionTarget>;
  resolveMachineTarget(): Promise<CliActionMachineTarget>;
}> {
  if (
    (params.serverId === undefined) !== (params.serverApiUrl === undefined)
    || (params.serverId !== undefined && params.serverId.trim().length === 0)
    || (params.serverApiUrl !== undefined && params.serverApiUrl.trim().length === 0)
  ) {
    throw new Error('fixed_action_server_target_incomplete');
  }
  // The guard above already proved both halves travel together; keeping them as
  // one value is what lets the pair reach each Home-bound dependency owner intact.
  const fixedHome: CliActionExactHomeTarget =
    params.serverId !== undefined && params.serverApiUrl !== undefined
      ? {
          serverId: params.serverId.trim(),
          serverHttpBaseUrl: normalizeServerHttpBaseUrl(params.serverApiUrl),
        }
      : {};
  const fixedServerId = fixedHome.serverId ?? null;
  const fixedServerApiUrl = fixedHome.serverHttpBaseUrl ?? null;
  const approvalServerId = fixedServerId ?? configuration.activeServerId;
  let pendingInitialLiveDaemonTargetProbe = params.initialLiveDaemonTargetProbe;
  const consumeInitialLiveDaemonTargetProbe = (serverId: string): LiveDaemonTargetProbe | null => {
    if (!pendingInitialLiveDaemonTargetProbe) return null;
    const probe = pendingInitialLiveDaemonTargetProbe;
    pendingInitialLiveDaemonTargetProbe = undefined;
    return probe.serverId === serverId ? probe : null;
  };
  const daemonMachineAdmissionTransport = getDaemonMachineAdmissionTransport(approvalServerId);
  if (configuration.isDaemonProcess && !daemonMachineAdmissionTransport) {
    throw new MachineAdmissionTransportUnavailableError();
  }
  const machineAdmissionTransport = daemonMachineAdmissionTransport ?? params.machineAdmissionTransport;
  const approvalServerApiUrl = fixedServerApiUrl ?? resolveServerHttpBaseUrl();
  // A standalone terminal performs its person's own Account lifecycle effect;
  // daemons and owned runtimes keep their client delivery.
  const terminalAccountLifecycle = !configuration.isDaemonProcess && !machineAdmissionTransport
    && !params.machineActionDirectTargetTransport && params.pluginActionExecutionOwner !== 'current_process'
    && !params.clientActionExecute && !getDaemonClientActionExecutor(approvalServerId);
  // One placement decision for an approved replay: the pre-consent reviewer refusal
  // and the replay itself read the same answer about where (and whether) it mints.
  const resolveApprovalReplayPlacement = (request: ApprovalRequestV2 | StoredApprovalRequestV2) => resolveCliApprovalDecisionPlacement({ request,
    hostsMachineExecution: Boolean(machineAdmissionTransport || params.machineActionDirectTargetTransport
      || params.pluginActionExecutionOwner === 'current_process'),
    hasClientPort: Boolean(params.clientActionExecute || getDaemonClientActionExecutor(approvalServerId)),
    ...(terminalAccountLifecycle ? { executesTerminalClientAction: isCliTerminalAccountLifecycleActionId } : {}) });
  const resolveActionServerApiUrl = (): string => fixedServerApiUrl ?? resolveServerHttpBaseUrl();
  // One-shot CLI commands explicitly opt in to share one scoped identity cache across calls
  // (admitCliReportedAccountMode still runs on every hit and fresh-authority paths always hit
  // the network). Daemons, MCP servers, and agent runners keep per-invocation scopes by default.
  const executorEncryptionModeCache = params.shareAccountEncryptionModeCache === true && !configuration.isDaemonProcess
    ? createScopedAccountEncryptionModeCache()
    : null;
  const invocationEncryptionModeCache = () => executorEncryptionModeCache ?? createScopedAccountEncryptionModeCache();
  const runWithActionServer = <T>(
    run: () => T,
    modeCache = invocationEncryptionModeCache(),
    featuresCache = new Map<string, CliServerFeaturesSnapshot>(),
  ): T => invocationServerFeaturesStorage.run(
    featuresCache,
    () => runWithScopedAccountEncryptionModeCache(
      modeCache,
      () => (fixedServerApiUrl ? runWithServerHttpBaseUrl(fixedServerApiUrl, run) : run()),
    ),
  );
  const { resolveServerFeaturesSnapshotForCredentials, enrichApprovalRoutingContext, resolveInvocationRoutingContext } =
    createApprovalRoutingContext(params, fixedServerId, approvalServerApiUrl);
  const bindExecutorToActionServer = (source: CliActionExecutor): CliActionExecutor => ({
    requestApprovalForAdmittedInvocation: args => runWithActionServer(() => source.requestApprovalForAdmittedInvocation(args)),
    admitContributedSessionReadSet: (...args) => runWithActionServer(() => source.admitContributedSessionReadSet(...args)),
    readApprovalScope: (...args) => runWithActionServer(() => source.readApprovalScope(...args)),
    observeRecordedApprovalExecution: async args => await runWithActionServer(() => source.observeRecordedApprovalExecution(args)),
    ...(source.quoteBoardDigest ? { quoteBoardDigest: (...args) => runWithActionServer(() => source.quoteBoardDigest!(...args)) } : {}),
    resolveReviewServices: async context => await runWithActionServer(async () =>
      await source.resolveReviewServices?.(context) ?? {}),
    prepare: async (...args) => {
      const modeCache = invocationEncryptionModeCache();
      const featuresCache = new Map<string, CliServerFeaturesSnapshot>();
      const prepared = await runWithActionServer(async () => await source.prepare(...args), modeCache, featuresCache);
      if (prepared.kind !== 'ready') return prepared;
      const invocation = prepared.invocation;
      return {
        ...prepared,
        invocation: {
          ...invocation,
          run: () => runWithActionServer(() => invocation.run(), modeCache, featuresCache),
        },
      };
    },
    execute: async (...args) => await runWithActionServer(async () => await source.execute(...args)),
    continueConfidentialApprovalRequest: async (...args) => await runWithActionServer(
      async () => await source.continueConfidentialApprovalRequest(...args),
    ),
    replayApprovedApprovalRequest: async (...args) => await runWithActionServer(
      async () => await source.replayApprovedApprovalRequest(...args),
    ),
  });
  const createFollowLeaseRegistry = (): SessionTranscriptFollowLeaseRegistry => (
    params.transcriptFollowLeaseRegistry
    ?? createSessionTranscriptFollowLeaseRegistry({
      idleTtlMs: DEFAULT_SESSION_TRANSCRIPT_FOLLOW_LEASE_IDLE_TTL_MS,
    })
  );
  const readCredentialSelection = createCredentialSelectionReader(params);
  const readCurrentCredentials = async (): Promise<StoredCredentials | null> => (await readCredentialSelection()).credentials;
  const readApprovalReplayCredentials = async (expectedAccountId?: string) => selectApprovalReplayCredentials(
    params.credentials, await readCurrentCredentials(), expectedAccountId);
  const createPluginActionRequestOwner = (routeHostChildAction: NonNullable<ActionExecutorDeps['routeHostChildAction']>):
    PluginActionExecutionRequestOwner => async (request, options, invocation) => {
    const context = invocation?.context;
    if (invocation && context && isOriginalCliActionContext(context)
      // Turn-bound occurrence/read-only custody stays on its incumbent
      // private transport; it is not an original public CLI invocation.
      && !request.expectedContributorOccurrenceId && !request.requiredDangerLevel) {
      const action = parseQualifiedPluginActionId(invocation.actionId);
      const actionId = action ? ACTION_INVOKE_ACTION_ID_V1 : ActionIdSchema.parse(invocation.actionId);
      const input = action ? { action, input: request.input } : request.input;
      // Account placement has already had first refusal. A deployment data
      // Action also needs its Home-signed scope on the CLI's own Machine.
      if (params.machineId || context.externalActionTarget?.kind === 'machine'
        || requiresOriginalAccountMachineActionProof(actionId, input, context)) {
        const result = await routeHostChildAction({ actionId, input, context });
        if (result) return { matched: true as const, result };
      }
    }
    const { requestDaemonPluginActionExecution } = await import('@/daemon/controlClient');
    return await requestDaemonPluginActionExecution(request, options);
  };

  const createExecutor = (
    createCliActionExecutor: typeof CreateCliActionExecutor,
    credentials: StoredCredentials,
    invocationSignal: AbortSignal | undefined,
    transcriptFollowLeaseRegistry: ReturnType<typeof createFollowLeaseRegistry>,
    sessionMemoryEnabled?: boolean,
    serverIdentityId = params.serverIdentityId,
    readAdmittedInputTypeOptions?: ActionExecutorDeps['readAdmittedInputTypeOptions'],
    approvalLifetime?: ActionExecutorDeps['hostActionApprovalLifetime'],
    routeHostChildAction?: ActionExecutorDeps['routeHostChildAction'],
    prepareApprovalExecutionOriginContext?: ActionExecutorDeps['prepareApprovalExecutionOriginContext'],
    requesterManagedExec?: Readonly<{
      managedMachineAction: NonNullable<ActionExecutorDeps['managedMachineAction']>;
      onApprovalRequested?: typeof params.onApprovalRequested;
    }>,
    requesterProviderDescribe = false,
    verifierRequester?: ReturnType<typeof readWorkflowReviewVerifierRequester>,
    requesterWorkflowStart?: Parameters<typeof CreateCliActionExecutor>[0]['requesterWorkflowStart'],
  ): CliActionExecutor => {
    const managedMachineAction = requesterManagedExec?.managedMachineAction ?? params.managedMachineAction;
    const onApprovalRequested = requesterManagedExec ? requesterManagedExec.onApprovalRequested : params.onApprovalRequested;
    const resolveServerFeaturesSnapshot = params.resolveServerFeaturesSnapshot
      ?? (async (signal?: AbortSignal) => await resolveServerFeaturesSnapshotForCredentials(credentials, signal));
    const cryptoContext = resolveSessionMetadataCryptoFromCredentials(credentials);
    const actionsSettingsProvider: RuntimeActionSettingsProvider | undefined = requesterProviderDescribe
      ? { getActionsSettings: () => { throw createRequesterSettingsUnavailableError('requester_actions_policy'); } }
      : params.actionsSettingsProvider;
    const savedSecretOperationContext = requesterProviderDescribe ? undefined : resolveSavedSecretOperationContext();
    function resolveSavedSecretOperationContext() {
      const snapshot = getActiveAccountSettingsSnapshot();
      const snapshotLifetime = getActiveAccountSettingsSnapshotLifetimeToken();
      // Ordinary invocation bootstrap already admitted this exact Account. Its
      // material readers must use the factory's credentials, not ambient disk.
      // Explicit daemon custody and the admitted Session bootstrap retain their
      // own holder; an ambient Account snapshot cannot replace either one.
      // A call without the Account's keys cannot read its opened Settings either.
      return credentials.encryptionUnavailable
        ? createInvocationSavedSecretOperationContextV1({ credentials, snapshot: null, serverHttpBaseUrl: approvalServerApiUrl,
            isCurrent: async () => !invocationSignal?.aborted })
        : verifierRequester?.savedSecretOperationContext ?? params.savedSecretOperationContext
        ?? params.requesterSessionBootstrap?.savedSecretOperationContext
        ?? (snapshot?.scopeKey === resolveAccountSettingsScopeKeyForToken(credentials.token)
          ? createInvocationSavedSecretOperationContextV1({ credentials, snapshot, serverHttpBaseUrl: approvalServerApiUrl,
              isCurrent: async () => getActiveAccountSettingsSnapshotLifetimeToken() === snapshotLifetime
                && getActiveAccountSettingsSnapshot()?.scopeKey === snapshot.scopeKey
                && !invocationSignal?.aborted })
          : undefined);
    }

    const isApprovalExecutionOriginCurrent = createHostApprovalOriginCurrentness({
      credentials, serverId: approvalServerId, serverApiUrl: approvalServerApiUrl, resolveServerFeaturesSnapshot,
      checkDaemonOrigin: async args => {
        // A daemon's live-custody callback owns exact replay, not an Account proposal.
        if (params.isApprovalExecutionOriginCurrent) return await params.isApprovalExecutionOriginCurrent(args);
        // A standalone fixed-Home terminal approval already names its exact
        // Machine. Reconcile that signed request through the existing selector;
        // the currentness checker still verifies Home, Account and installation.
        const terminalTarget = isMachineTerminalActionId(args.request.actionId)
          ? resolveExternalActionMachineTarget({ actionId: args.request.actionId,
              rawInput: args.request.actionArgs, target: args.origin.target,
              context: { actionCaller: args.origin.caller, surface: args.origin.surface } }) : null;
        if (terminalTarget?.kind === 'rejected') return false;
        const currentMachineId = readNonEmptyString(params.machineId)
          ?? (terminalTarget?.kind === 'ready' ? terminalTarget.machineId : null)
          ?? (fixedServerId === null
            ? await readActiveMachineId().catch(() => null)
            : null);
        if (!currentMachineId) return false;
        const { createDaemonApprovalExecutionOriginCurrentnessFromCredentials } = await import(
          '@/daemon/externalActions/daemonExternalActionTargetResolver'
        );
        const checker = createDaemonApprovalExecutionOriginCurrentnessFromCredentials({
          credentials,
          machineId: currentMachineId,
          serverId: approvalServerId,
          serverApiUrl: approvalServerApiUrl,
          resolveServerFeaturesSnapshot,
          ...(params.isAutomationRunCurrent ? { isAutomationRunCurrent: params.isAutomationRunCurrent } : {}),
        });
        return checker ? await checker(args) : false;
      },
    });

    const sessionFollowActionDeps = createSessionFollowActionDeps({
      token: credentials.token,
      credentials,
      ...fixedHome,
      ...(serverIdentityId ? { serverIdentityId } : {}),
      ...(params.externalActionMachineRequestPrivateKey
        ? { externalActionMachineRequestPrivateKey: params.externalActionMachineRequestPrivateKey }
        : {}),
      ...(params.externalActionMachineInstallationId
        ? { externalActionMachineInstallationId: params.externalActionMachineInstallationId }
        : {}),
      prepareSourceKeyAfterSet: async input => {
        const { createSessionFollowSourceKeyPreparationAfterSet } = await import('@/agent/runtime/session/follow/createSessionFollowSourceKeyPreparationAfterSet');
        return await createSessionFollowSourceKeyPreparationAfterSet({
          credentials,
          serverHttpBaseUrl: approvalServerApiUrl,
          ...(serverIdentityId ? { serverIdentityId } : {}),
          resolveServerFeaturesSnapshot,
          ...(params.externalActionMachineRequestPrivateKey
            ? { externalActionMachineRequestPrivateKey: params.externalActionMachineRequestPrivateKey }
            : {}),
          ...(params.externalActionMachineInstallationId
            ? { externalActionMachineInstallationId: params.externalActionMachineInstallationId }
            : {}),
        })(input);
      },
    });
    const accountServerActionDeps = createAccountServerActionDeps({
      openTeamCredentialQuotaTunnel: params.openTeamCredentialQuotaTunnel,
      ...(params.usageHistoryPort ? { usageHistoryPort: params.usageHistoryPort } : {}),
      token: credentials.token,
      ...(params.machineId ? { machineId: params.machineId } : {}),
      ...(params.onAccountServerRequestIssued ? { onRequestIssued: params.onAccountServerRequestIssued } : {}),
      credentials,
      ...fixedHome,
      ...(serverIdentityId ? { serverIdentityId } : {}),
      ...(params.externalActionMachineRequestPrivateKey
        ? { externalActionMachineRequestPrivateKey: params.externalActionMachineRequestPrivateKey } : {}),
      ...(params.externalActionMachineInstallationId
        ? { externalActionMachineInstallationId: params.externalActionMachineInstallationId } : {}),
      resolveServerFeaturesSnapshot,
    });
    const personalSavedSecretActionExecute = accountServerActionDeps.homeDomainAction
      ? createCliPersonalSavedSecretActionExecute({ credentials, home: accountServerActionDeps.homeDomainAction,
          serverIdentityId,
          readingMachineId: params.machineActionDirectTargetTransport?.machineId ?? (machineAdmissionTransport ? params.machineId : undefined),
          operationContext: savedSecretOperationContext, serverHttpBaseUrl: approvalServerApiUrl,
          resolveNativeSecretSourceRuntime: async (contribution, signal) => {
            const { resolveExecutablePluginRuntimeRegistry } = await import('@/plugins/runtime/resolveExecutablePluginRuntimeRegistry');
            return await resolveExecutablePluginRuntimeRegistry({
              ...(params.happyHomeDir ? { happyHomeDir: params.happyHomeDir } : {}),
              ...(signal ? { signal } : {}),
              pluginIds: [contribution.pluginId],
              scopedActionRuntime: { credentials,
                actionsSettingsProvider: params.actionsSettingsProvider ?? createActionSettingsProvider({
                  scopeKey: resolveAccountSettingsScopeKeyForToken(credentials.token),
                }),
                ...(savedSecretOperationContext ? { savedSecretOperationContext } : {}) },
            });
          } }) : undefined;
    const teamCredentialUsageExport = accountServerActionDeps.homeDomainAction
      ? createCliTeamCredentialUsageExportAction({
          credentials,
          serverBaseUrl: approvalServerApiUrl,
          homeDomainAction: accountServerActionDeps.homeDomainAction,
        })
      : undefined;
    return createCliActionExecutor({
      ...cryptoContext,
      ...(onApprovalRequested ? { onApprovalRequested } : {}),
      ...(requesterWorkflowStart ? { requesterWorkflowStart } : {}),
      ...(credentials.encryptionUnavailable ? { installedCredentials: params.credentials } : {}),
      ...(!requesterManagedExec && params.onPublicLinkIssued ? { onPublicLinkIssued: params.onPublicLinkIssued } : {}),
      ...(requesterManagedExec ? { reviewManagedExecForRemoteDispatch: true } : {}),
      ...(params.happyHomeDir ? { happyHomeDir: params.happyHomeDir } : {}),
      ...(personalSavedSecretActionExecute ? { personalSavedSecretActionExecute } : {}),
      ...(params.admittedAccountEncryptionMode !== undefined
        ? { admittedAccountEncryptionMode: params.admittedAccountEncryptionMode } : {}),
      ...(params.decisionApprovalStore ? { decisionApprovalStore: params.decisionApprovalStore } : {}),
      ...(params.connectedAccountAuthenticationHost ? { connectedAccountAuthenticationHost: params.connectedAccountAuthenticationHost } : {}),
      ...(params.consumeConnectedServiceRecoveryCredit ? { consumeConnectedServiceRecoveryCredit: params.consumeConnectedServiceRecoveryCredit } : {}),
      ...(params.executeTeamCredentialBrokerAction ? { executeTeamCredentialBrokerAction: params.executeTeamCredentialBrokerAction } : {}),
      ...(routeHostChildAction ? { routeHostChildAction } : {}),
      ...(readAdmittedInputTypeOptions ? { readAdmittedInputTypeOptions } : {}),
      ...(sessionMemoryEnabled !== undefined ? { sessionMemoryEnabled } : {}),
      ...(teamCredentialUsageExport ? { teamCredentialUsageExport } : {}),
      ...(params.externalActionClient ? {
        machineManagedInstallationRespond: (async (input, context) => {
          const { createCliManagedInstallationRespond } = await import('@/machines/managed/installationResponse');
          return createCliManagedInstallationRespond({
            credentials, serverId: approvalServerId, serverIdentityId, serverUrl: approvalServerApiUrl,
          })(input, context);
        }) satisfies NonNullable<ActionExecutorDeps['machineManagedInstallationRespond']>,
      } : {}),
      clientActionExecute: requireAccountKeysForClientActions(credentials,
        params.clientActionExecute ?? getDaemonClientActionExecutor(approvalServerId)),
      ...(terminalAccountLifecycle && hasStoredSessionCredentialProvenance(credentials) ? {
        accountLifecycleAction: (async args => (await import('./cliActionDeps/accountLifecycle')).createCliAccountLifecycleAction({
          credentials, serverId: approvalServerId, serverHttpBaseUrl: resolveActionServerApiUrl,
          retireLocalSignIn: async signal => (await import('@/cli/commands/auth/retireActiveHomeSignIn'))
            .retireActiveHomeSignInFor(credentials, approvalServerId, signal) })(args)
          ) satisfies NonNullable<ActionExecutorDeps['accountLifecycleAction']>,
      } : {}),
      confidentialSecretFill: params.confidentialSecretFill ?? getDaemonConfidentialSecretFillExecutor(approvalServerId),
      confidentialActionInputs: params.confidentialActionInputs ?? getDaemonConfidentialActionInputsExecutor(approvalServerId, savedSecretOperationContext),
      resolveSessionSecretRequestTarget: getDaemonSessionSecretRequestTargetResolver(approvalServerId),
      ...(params.scmFilesystemAccessPolicy ? { scmFilesystemAccessPolicy: params.scmFilesystemAccessPolicy } : {}),
      ...(params.readScmAgentIsolation ? { readScmAgentIsolation: params.readScmAgentIsolation } : {}),
      ...(params.resolveExactSessionEncryptionMaterial
        ? { resolveExactSessionEncryptionMaterial: params.resolveExactSessionEncryptionMaterial }
        : {}),
      ...(params.openRequesterSessionHere ? { openRequesterSessionHere: params.openRequesterSessionHere } : {}),
      ...(verifierRequester ? { actionsSettingsProvider: createSnapshotActionSettingsProvider(() => {
        const snapshot = verifierRequester.savedSecretOperationContext.readSnapshot();
        if (!snapshot) throw new Error('source_unavailable');
        return snapshot;
      }, verifierRequester.savedSecretOperationContext) }
        : actionsSettingsProvider ? { actionsSettingsProvider } : {}),
      ...(params.pluginChangeService ? { pluginChangeService: params.pluginChangeService } : {}),
      ...(managedMachineAction ? { managedMachineAction } : {}),
      ...(params.managedPolicyOperation ? { managedPolicyOperation: params.managedPolicyOperation } : {}),
      ...(params.machinePresetPrepare ? { machinePresetPrepare: params.machinePresetPrepare } : {}),
      ...(params.machineRecipesRead ? { machineRecipesRead: params.machineRecipesRead } : {}),
      ...(params.receivingMachineSetupPlan ? { receivingMachineSetupPlan: params.receivingMachineSetupPlan } : {}),
      ...(params.machineReachabilityAction ? { machineReachabilityAction: params.machineReachabilityAction } : {}),
      ...(params.sessionStop ? { sessionStop: params.sessionStop } : {}),
      ...(params.restartSessionWithConnectedAccount ? { restartSessionWithConnectedAccount: params.restartSessionWithConnectedAccount } : {}),
      ...((approvalLifetime ?? params.hostActionApprovalLifetime) ? { hostActionApprovalLifetime: approvalLifetime ?? params.hostActionApprovalLifetime } : {}),
      ...(params.runActionOperation ? { runActionOperation: params.runActionOperation } : {}),
      ...(params.projectAction ? { projectAction: params.projectAction } : {}),
      ...(params.deploymentAction ? { deploymentAction: params.deploymentAction } : {}),
      ...(params.deploymentTelemetrySet ? { deploymentTelemetrySet: params.deploymentTelemetrySet } : {}),
      ...(params.deploymentBackupAction ? { deploymentBackupAction: params.deploymentBackupAction } : {}),
      ...(params.deploymentRestore ? { deploymentRestore: params.deploymentRestore } : {}),
      ...(params.projectReadinessRead ? { projectReadinessRead: params.projectReadinessRead } : {}),
      ...(params.deploymentTemplateInstantiate ? { deploymentTemplateInstantiate: params.deploymentTemplateInstantiate } : {}),
      ...(params.deploymentMoveToRepository ? { deploymentMoveToRepository: params.deploymentMoveToRepository } : {}),
      ...(params.prepareDeploymentTemplateInstantiation ? { prepareDeploymentTemplateInstantiation: params.prepareDeploymentTemplateInstantiation } : {}),
      ...(params.resolveEnvironmentApprovalScope ? { resolveEnvironmentApprovalScope: params.resolveEnvironmentApprovalScope } : {}),
      ...(params.prepareDeploymentAction ? { prepareDeploymentAction: params.prepareDeploymentAction } : {}),
      ...(params.prepareDeploymentTeardown ? { prepareDeploymentTeardown: params.prepareDeploymentTeardown } : {}),
      ...(params.prepareDeploymentEnvironmentCreate ? { prepareDeploymentEnvironmentCreate: params.prepareDeploymentEnvironmentCreate } : {}),
      ...(params.prepareHostReviewedChildren ? { prepareHostReviewedChildren: params.prepareHostReviewedChildren } : {}),
      ...(params.readApprovedOperation ? { readApprovedOperation: params.readApprovedOperation } : {}),
      ...(params.deploymentPrepare ? { deploymentPrepare: params.deploymentPrepare } : {}),
      ...(params.projectWorkerAction ? { projectWorkerAction: params.projectWorkerAction } : {}),
      ...(params.projectDefinitionAction ? { projectDefinitionAction: params.projectDefinitionAction } : {}),
      ...(params.filesystemActionExecute ? { filesystemActionExecute: params.filesystemActionExecute } : {}),
      ...(params.workspaceFilesReplace ? { workspaceFilesReplace: params.workspaceFilesReplace } : {}),
      ...(params.workspaceFilesReplacePreview ? { workspaceFilesReplacePreview: params.workspaceFilesReplacePreview } : {}),
      ...(params.workspaceFilesExec ? { workspaceFilesExec: params.workspaceFilesExec } : {}),
      ...(params.languageIntelligenceApply ? { languageIntelligenceApply: params.languageIntelligenceApply } : {}),
      ...(params.skillMachineActionExecute ? { skillMachineActionExecute: params.skillMachineActionExecute } : {}),
      serverId: approvalServerId,
      ...(serverIdentityId ? { serverIdentityId } : {}),
      serverHttpBaseUrl: approvalServerApiUrl,
      ...(params.externalActionMachineRequestPrivateKey
        ? { externalActionMachineRequestPrivateKey: params.externalActionMachineRequestPrivateKey }
        : {}),
      ...(params.externalActionMachineInstallationId
        ? { externalActionMachineInstallationId: params.externalActionMachineInstallationId }
        : {}),
      sessionFollowActionDeps,
      sessionTrackedTargetCompatibilityDeps: createSessionTrackedTargetCompatibilityDep({
        serverId: approvalServerId,
        replaceSessionVoiceInclusions: sessionFollowActionDeps.replaceSessionVoiceInclusions,
      }),
      sessionReadStateActionDeps: createSessionReadStateActionDeps({
        token: credentials.token,
        ...fixedHome,
        ...(serverIdentityId ? { serverIdentityId } : {}),
        ...(params.externalActionMachineRequestPrivateKey
          ? { externalActionMachineRequestPrivateKey: params.externalActionMachineRequestPrivateKey }
          : {}),
        ...(params.externalActionMachineInstallationId
          ? { externalActionMachineInstallationId: params.externalActionMachineInstallationId }
          : {}),
      }),
      ...(params.presentUserActionConfirmation ? { presentUserActionConfirmation: params.presentUserActionConfirmation } : {}),
      accountServerActionDeps: {
        ...accountServerActionDeps,
        ...(params.accountIdentityConnectAction ? { accountIdentityConnectAction: params.accountIdentityConnectAction } : {}),
      },
      token: credentials.token,
      credentials,
      ...(params.readOwnedMachine && sameStoredCredentials(credentials, params.credentials)
        ? { readOwnedMachine: params.readOwnedMachine } : {}),
      ...(verifierRequester ? { isCredentialCurrent: () => verifierRequester.isCurrent(invocationSignal) }
        : !requesterProviderDescribe && params.readCredentials ? { isCredentialCurrent: async () => {
        const current = await readCurrentCredentials();
        return credentials.encryptionUnavailable ? current?.token === credentials.token : sameStoredCredentials(credentials, current);
      } } : {}),
      ...(params.managedAcquireSignInCustody ? { managedAcquireSignInCustody: params.managedAcquireSignInCustody } : {}),
      ...(prepareApprovalExecutionOriginContext ? { prepareApprovalExecutionOriginContext } : {}),
      ...(params.requesterSessionBootstrap ? { requesterSessionBootstrap: params.requesterSessionBootstrap } : {}),
      ...(savedSecretOperationContext ? { savedSecretOperationContext } : {}),
      openTeamCredentialQuotaTunnel: params.openTeamCredentialQuotaTunnel,
      resolveTransitionConnectedServiceAdmission: params.resolveTransitionConnectedServiceAdmission,
      readHostedSessionMetadata: params.readHostedSessionMetadata,
      ...(params.providerPreparedSavedSecret ? { providerPreparedSavedSecret: params.providerPreparedSavedSecret } : {}),
      ...(params.projectModelsForAccount ? { projectModelsForAccount: params.projectModelsForAccount } : {}),
      ...(params.executeProviderForAccount ? { executeProviderForAccount: params.executeProviderForAccount } : {}),
      ...(params.describeProviderForRequester ? { describeProviderForRequester: params.describeProviderForRequester } : {}),
      ...(requesterProviderDescribe ? { requesterProviderDescribe: true as const } : {}),
      resolveServerFeaturesSnapshot,
      ...(params.resolvePluginNotifications ? { resolvePluginNotifications: params.resolvePluginNotifications } : {}),
      ...(params.readPluginVoiceProviders ? { readPluginVoiceProviders: params.readPluginVoiceProviders } : {}),
      ...(params.pluginActionExecutionOwner
        ? { pluginActionExecutionOwner: params.pluginActionExecutionOwner }
        : {}),
      ...(routeHostChildAction ? { requestPluginActionExecution: createPluginActionRequestOwner(routeHostChildAction) } : {}),
      ...(params.accountPluginActions ? { accountPluginActions: true as const } : {}),
      ...(params.executeInvokingUiAction ? { executeInvokingUiAction: params.executeInvokingUiAction } : {}),
      sessionId: 'cli-global',
      ...(params.includeInheritedHistory ? { includeInheritedHistory: true as const } : {}),
      ...(params.sessionMessageReplyPublisher ? { sessionMessageReplyPublisher: params.sessionMessageReplyPublisher } : {}),
      ...(params.postAgentDiscussionMessage ? { postAgentDiscussionMessage: params.postAgentDiscussionMessage } : {}),
      ...(params.postWorkflowDiscussionMessage ? { postWorkflowDiscussionMessage: params.postWorkflowDiscussionMessage } : {}),
      ...(params.workflowRequesterCustody ? { workflowRequesterCustody: params.workflowRequesterCustody } : {}),
      ...(params.getCurrentTurnWorkDepth ? { getCurrentTurnWorkDepth: params.getCurrentTurnWorkDepth } : {}),
      ...(params.resolveAutomationEventAdoptedDefinitionSet
        ? { resolveAutomationEventAdoptedDefinitionSet: params.resolveAutomationEventAdoptedDefinitionSet }
        : {}),
      ...(params.resolveAuthenticatedAccountId
        ? { resolveAuthenticatedAccountId: params.resolveAuthenticatedAccountId }
        : {}),
      ...(params.acquireAutomationEventObservationRegistry
        ? { acquireAutomationEventObservationRegistry: params.acquireAutomationEventObservationRegistry }
        : {}),
      ...(params.revalidatePluginActionCallerMaterialization
        ? { revalidatePluginActionCallerMaterialization: params.revalidatePluginActionCallerMaterialization }
        : {}),
      ...(params.revalidatePluginActionCallerOccurrence
        ? { revalidatePluginActionCallerOccurrence: params.revalidatePluginActionCallerOccurrence }
        : {}),
      ...(params.sessionActionConfirmation ? { sessionActionConfirmation: params.sessionActionConfirmation } : {}),
      ...(params.machineId ? { runtimeActionMachineId: params.machineId } : {}),
      ...(params.runtimeActionExecute
        ? { runtimeActionExecute: params.runtimeActionExecute }
        : {}),
      ...(params.machineGuardAction ? { machineGuardAction: params.machineGuardAction } : {}),
      ...(params.organizationPolicy ? { organizationPolicy: params.organizationPolicy } : {}),
      ...(params.workflowAction ? { workflowAction: params.workflowAction } : {}),
      ...(params.acquireWorkflowPlacement ? { acquireWorkflowPlacement: params.acquireWorkflowPlacement } : {}),
      ...(params.registerWorkflowTriggerList ? { registerWorkflowTriggerList: params.registerWorkflowTriggerList } : {}),
      ...(params.restoreManagedWorkflowWorkspaceSource ? { restoreManagedWorkflowWorkspaceSource: params.restoreManagedWorkflowWorkspaceSource } : {}),
      ...(params.resolveWorkflowRequesterFolder ? { resolveWorkflowRequesterFolder: params.resolveWorkflowRequesterFolder } : {}),
      ...(params.workflowAcceptedAuthorizationCurrentness
        ? { workflowAcceptedAuthorizationCurrentness: params.workflowAcceptedAuthorizationCurrentness }
        : {}),
      ...(params.invokeContributedAction
        ? { invokeContributedAction: params.invokeContributedAction }
        : {}),
      ...(params.targetActionApprovalReplay
        ? { targetActionApprovalReplay: params.targetActionApprovalReplay }
        : !machineAdmissionTransport && params.pluginActionExecutionOwner !== 'current_process'
          ? { targetActionApprovalReplay: (async ({ artifactId, decision, bySettings, initialRead, context, callerGrant, signal, publishResult }) => {
            // Only the App reads the settings and sends the saved data along.
            if (bySettings) return actionFailure('present_user_required');
            // Account live-only decisions use the same Artifact decision owner;
            // Machine custody still returns to its exact admitting daemon.
            const store = createCliApprovalsArtifactStore({ credentials, serverId: approvalServerId,
              serverIdentityId: params.serverIdentityId, serverHttpBaseUrl: approvalServerApiUrl, resolveServerFeaturesSnapshot,
              ...(params.admittedAccountEncryptionMode !== undefined
                ? { getAccountEncryptionMode: async () => params.admittedAccountEncryptionMode! } : {}) });
            let request: TargetActionApprovalRequestV1 | null;
            try {
              const initial = initialRead ? TargetActionApprovalRequestV1Schema.safeParse(initialRead.request) : null;
              request = initialRead ? initial?.success ? initial.data : null
                : await runWithServerHttpBaseUrl(approvalServerApiUrl, () => store.targetActionApprovalsGet({ artifactId }));
            }
            catch { return actionFailure('approval_unavailable'); }
            if (!request) return null;
            const origin = request.executionOriginV1;
            const executor = resolveApprovalExecutor(request);
            if (executor.kind === 'unavailable') return actionFailure('approval_origin_unavailable');
            const machineId = executor.kind === 'daemon' ? executor.machineId
              : executor.kind === 'live_invocation' ? executor.daemonMachineId : null;
            const localLiveDecision = executor.kind === 'live_invocation' && !executor.daemonMachineId;
            if (!localLiveDecision && (!origin?.serverIdentityId || !machineId)) return actionFailure('approval_origin_unavailable');
            if (origin) {
              if (signal?.aborted) return actionFailure('cancelled');
              const snapshot = await resolveServerFeaturesSnapshot();
              const currentHome = snapshot?.status === 'ready' && snapshot.provenance === 'authenticated'
                ? normalizeServerIdentityIdCapability(snapshot.features.capabilities.serverIdentity?.serverIdentityId) : null;
              if (!currentHome) return actionFailure('approval_origin_unavailable');
              if (currentHome !== origin.serverIdentityId) return actionFailure('approval_stale');
            }
            // Origin may include a contextual Machine; only replay placement selects an
            // exact remote owner. Account operands stay in the live invocation.
            if (localLiveDecision) {
              // Settled receipts and active claims are read by the decision owner;
              // their original process may already have closed its live endpoint.
              const live = request.status === 'open' || request.status === 'approved'
                ? await replayLiveCliApprovalOrigin({ artifactId, request, decision, context: context ?? {}, ...(signal ? { signal } : {}) }, {
                  token: credentials.token, serverUrl: approvalServerApiUrl,
                }) : null;
              if (live) return live;
              if (signal?.aborted) return actionFailure('cancelled');
              const result = await createTargetActionApprovalDecision({
                read: id => runWithServerHttpBaseUrl(approvalServerApiUrl,
                  () => store.targetActionApprovalsGet({ artifactId: id })),
                update: async args => {
                  if (signal?.aborted) return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
                  return runWithServerHttpBaseUrl(approvalServerApiUrl, () => store.targetActionApprovalsUpdate(args));
                },
              })({ artifactId, decision, context, ...(callerGrant ? { callerGrant } : {}), ...(signal ? { signal } : {}) });
              return result;
            }
            // Narrow the Machine branch after the local live decision above.
            if (!origin?.serverIdentityId || !machineId) return actionFailure('approval_origin_unavailable');
            if (signal?.aborted) return actionFailure('cancelled');
            // This branch always mints a fresh decision root; withdrawals stay allowed.
            const reviewerRefusal = decision === 'approve' ? readTerminalApprovalReviewerRefusal(credentials, context?.authority) : null;
            if (reviewerRefusal) return reviewerRefusal;
            // The requester owns this Account approval, including when its
            // original invocation ran on a shared Machine. Reuse signed Action
            // admission; the unsigned public decision RPC remains custodian-only.
            const invocation = context ? readExternalActionRequesterInvocation(context) : undefined;
            if (!invocation) return actionFailure('admission_unavailable');
            const result = await dispatchOriginalAccountAction({ actionId: 'approval.request.decide',
              input: { artifactId, decision, serverIdentityId: origin.serverIdentityId, originServerId: origin.serverId },
              target: { kind: 'machine', machineId }, requestId: context?.actionRequestId ?? randomUUID(), credentials,
              serverHttpBaseUrl: approvalServerApiUrl, serverIdentityId: origin.serverIdentityId,
              invocation, authority: invocation.authority,
              ...(signal ? { signal } : {}) });
            // The computer answers this Account; the finished request's result then goes to the Session that asked.
            return result && await publishTargetActionApprovalResult({ artifactId, result, publishResult,
              request: publishResult ? await runWithServerHttpBaseUrl(approvalServerApiUrl,
                () => store.targetActionApprovalsGet({ artifactId })).catch(() => null) : null,
              update: args => runWithServerHttpBaseUrl(approvalServerApiUrl, () => store.targetActionApprovalsUpdate(args)) });
          }) satisfies NonNullable<ActionExecutorDeps['targetActionApprovalReplay']> }
          : {}),
      admitOpenApprovalDecision: ({ request, context }) => {
        if (readLiveCliApprovalOriginScope(request) !== null || readApprovalRequesterDecisionV1(request, 'approve')) return null;
        if (isRequesterAppWorkflowStartV1(request)) return { ok: false, errorCode: 'present_user_required', effectAttempted: false,
          error: 'Approve this in your App. It starts the Workflow with your accounts.' };
        const placement = resolveApprovalReplayPlacement(request).kind;
        if (placement === 'local') return { kind: 'local' };
        const decisionAdmission = readApprovalReplayDecisionAdmission(request);
        // Origin replay with a fresh root requires a person credential before consent.
        const refusal = hasStoredSessionCredentialProvenance(credentials) && decisionAdmission === 'fresh'
          ? readTerminalApprovalReviewerRefusal(credentials, context.authority) : null;
        return refusal ?? (context.surface === 'cli' && placement === 'origin' && decisionAdmission ? { kind: 'origin' } : null);
      },
      ...(!machineAdmissionTransport && !params.machineActionDirectTargetTransport
        && params.pluginActionExecutionOwner !== 'current_process'
        && hasStoredSessionCredentialProvenance(credentials)
        ? { approvalRequestOutcomePublication: createOriginDaemonApprovalOutcomePublisher({ credentials, serverUrl: approvalServerApiUrl }) }
        : {}),
      approvalRequestApprovedReplay: async args => {
        const { artifactId, request, decision, context, requestId, signal, onReplayDispatched } = args;
        // A decision sent while its Ask is still open goes only to another person's Machine, so a refusal there
        // leaves the Ask to answer again. That Machine records the approval and claims the Ask before it runs it.
        const decideOnForeignMachineOnly = request.v === 2 && request.status === 'open' && context.surface === 'cli';
        // The computer that decides answers with the decided request itself, or with its refusal.
        const readDecisionResult = async (response: unknown): Promise<ActionExecuteResult> => {
          const failure = ActionExecuteFailureSchema.safeParse(response);
          if (failure.success) return failure.data;
          const value = readRecord(response);
          const output = (await loadActionSpec('approval.request.decide')).outputSchema?.safeParse(
            value?.ok === true && Object.hasOwn(value, 'result') ? value.result : response);
          return output?.success ? { ok: true, result: output.data } : actionFailure('invalid_action_transport_output');
        };
        try {
        const live = await replayLiveCliApprovalOrigin(args, { token: credentials.token,
          serverUrl: approvalServerApiUrl,
        });
        if (live) return live;
        const requesterDecision = readApprovalRequesterDecisionV1(request, decision);
        if (requesterDecision) {
          const { subject, decision } = requesterDecision;
          if (!serverIdentityId || request.executionOriginV1?.serverIdentityId !== serverIdentityId) return actionFailure('approval_stale');
          const result = await runWithServerHttpBaseUrl(approvalServerApiUrl, async () => {
            const transport = await resolveSessionTransportContext({ reason: 'session-action', credentials, idOrPrefix: subject.personaSessionRef.sessionId,
              serverFeaturesSnapshot: await resolveServerFeaturesSnapshot(),
              ...(signal ? { signal } : {}) });
            if (!transport.ok || transport.sessionId !== subject.personaSessionRef.sessionId) return actionFailure('approval_stale');
            onReplayDispatched?.();
            return await callSessionRpc({ ...transport, token: credentials.token, sessionId: transport.sessionId,
              method: `${transport.sessionId}:${RPC_METHODS.APPROVAL_REQUEST_DECIDE}`,
              request: { artifactId, sessionId: transport.sessionId, decision }, timeoutMs: null,
              ...(signal ? { signal } : {}) });
          });
          return await readDecisionResult(result);
        }
        if (request.v !== 2) return null;
        // This is placement only: the existing replay owner admits the decision.
        // A live effect stays in its original waiter, and a forwarded Session Ask
        // stays with the daemon that holds its signed carrier. Machine RPC only
        // carries the authenticated decision to that process; it never rebuilds input.
        const placement = resolveApprovalReplayPlacement(request);
        if (placement.kind === 'unavailable') return actionFailure('approval_origin_unavailable');
        if (placement.kind === 'local') return null;
        const { machineId } = placement;
        const forwardedDecision = decision ?? (placement.executor === 'live_invocation' ? 'approve' as const : undefined);
        if (!request.executionOriginV1.serverIdentityId) return actionFailure('approval_origin_unavailable');
        if (signal?.aborted) return actionFailure('cancelled');
        onReplayDispatched?.();
        const decisionAdmission = readApprovalReplayDecisionAdmission(request);
        if (decisionAdmission) {
          const invocation = readExternalActionRequesterInvocation(context);
          if (!invocation) return actionFailure('admission_unavailable');
          const admittedDecision = await dispatchOriginalAccountAction({ actionId: 'approval.request.decide',
            input: { artifactId, decision: forwardedDecision ?? 'approve',
              serverIdentityId: request.executionOriginV1.serverIdentityId,
              originServerId: request.executionOriginV1.serverId },
            target: { kind: 'machine', machineId }, requestId: requestId ?? randomUUID(), credentials,
            serverHttpBaseUrl: approvalServerApiUrl, serverIdentityId: request.executionOriginV1.serverIdentityId,
            invocation, authority: invocation.authority,
            ...(decideOnForeignMachineOnly || decisionAdmission === 'foreign_target_only' ? { foreignTargetOnly: true as const } : {}),
            ...(signal ? { signal } : {}) });
          if (admittedDecision || decideOnForeignMachineOnly) return admittedDecision;
        }
        const replay = await callExactMachineRpc({ credentials, serverUrl: approvalServerApiUrl,
          machineId,
          method: forwardedDecision ? RPC_METHODS.APPROVAL_REQUEST_DECIDE : RPC_METHODS.APPROVAL_REQUEST_REPLAY_APPROVED,
          request: forwardedDecision ? { artifactId, decision: forwardedDecision, serverIdentityId: request.executionOriginV1.serverIdentityId,
            originServerId: request.executionOriginV1.serverId } : { artifactId },
          ...(requestId ? { requestId } : {}), requireCurrentMachine: true, timeoutMs: null,
          ...(signal ? { signal } : {}) });
        if (forwardedDecision) return await readDecisionResult(replay);
        const result = readRecord(replay);
        if (result?.ok === true && Object.hasOwn(result, 'result')) return { ok: true, result: result.result };
        const failure = ActionExecuteFailureSchema.safeParse(replay);
        return failure.success ? failure.data : actionFailure('invalid_action_transport_output');
        } catch (error) {
          if (readMachineRpcRequestDisposition(error) === 'notSent') {
            onReplayDispatched?.(false);
            return { ok: false, ...normalizeActionExecutorThrownError(error), effectAttempted: false };
          }
          throw error;
        }
      },
      isApprovalExecutionOriginCurrent,
      ...(params.prepareApprovalExecutionAuthorization
        ? { prepareApprovalExecutionAuthorization: params.prepareApprovalExecutionAuthorization }
        : {}),
      ...(params.prepareLocalServiceStartApproval ? { prepareLocalServiceStartApproval: params.prepareLocalServiceStartApproval } : {}),
      ...(params.bindApprovedApiTokenExecution && accountServerActionDeps.accountApiTokensCreateAction
        ? { prepareApprovedApiTokenExecution: params.bindApprovedApiTokenExecution(accountServerActionDeps.accountApiTokensCreateAction) } : {}),
      ...(params.listContributedActionDefinitions
        ? { listContributedActionDefinitions: params.listContributedActionDefinitions }
        : {}),
      ...(params.inputTypeDeps ? { inputTypeDeps: params.inputTypeDeps } : {}),
      ...(params.hostExternalSessionAction
        ? { hostExternalSessionAction: params.hostExternalSessionAction }
        : {}),
      ...(params.sessionSpawnDirectTargetTransport
        ? { sessionSpawnDirectTargetTransport: params.sessionSpawnDirectTargetTransport }
        : {}),
      ...(params.acquireSessionIsolationSandbox ? { acquireSessionIsolationSandbox: params.acquireSessionIsolationSandbox } : {}),
      ...(params.machineActionDirectTargetTransport
        ? { machineActionDirectTargetTransport: params.machineActionDirectTargetTransport }
        : {}),
      ...(params.readRequesterWorkspaceScope ? { readRequesterWorkspaceScope: params.readRequesterWorkspaceScope } : {}),
      ...(params.machineId ? { explicitMachineId: params.machineId } : {}),
      ...(params.sessionActionRpcTransport ? { sessionActionRpcTransport: params.sessionActionRpcTransport } : {}),
      ...(params.externalSessionPluginAdmissionOwner
        ? {
            externalSessionPluginAdmissionOwner:
              params.externalSessionPluginAdmissionOwner,
          }
        : {}),
      ...(machineAdmissionTransport
        ? { machineAdmissionTransport }
        : {}),
      ...(params.composerAttachmentPreparationTarget
        ? { composerAttachmentPreparationTarget: params.composerAttachmentPreparationTarget } : {}),
      ...(params.resolveComposerAttachmentSendPreparation
        ? {
            resolveComposerAttachmentSendPreparation:
              params.resolveComposerAttachmentSendPreparation,
          }
        : {}),
      resolveTranscriptStore: async (sessionId) => {
        const [{ createServerBackedSessionTranscriptStore }, { fetchOpenedSessionStateFromServer }] = await Promise.all([
          import('@/api/session/createServerBackedSessionTranscriptStore'), import('@/api/session/snapshotSync'),
        ]);
        const serverFeaturesSnapshot = await resolveServerFeaturesSnapshotForCredentials(credentials);
        const transport = await resolveSessionTransportContext({
          reason: 'session-action',
          credentials,
          idOrPrefix: sessionId,
          ...(serverFeaturesSnapshot ? { serverFeaturesSnapshot } : {}),
        });
        if (!transport.ok) {
          throw createActionExecuteFailureError({ ok: false, errorCode: transport.code, error: transport.code });
        }
        const snapshotAccess =
          transport.rawSession.metadataLayoutVersion === SESSION_METADATA_LAYOUT_VERSION_V1
          && readSessionAccessProjectionRoleV1(transport.rawSession) === 'recipient'
            ? { metadataAuthority: 'shared_editor' as const, accountEncryptionCurrentness: null }
            : { credentials, accountEncryptionCurrentness: transport.accountEncryptionCurrentness };
        return createServerBackedSessionTranscriptStore({
          token: credentials.token,
          sessionId: transport.sessionId,
          ...(transport.mode === 'plain' ? { mode: transport.mode, ctx: null } : { mode: transport.mode, ctx: transport.ctx }),
          readOpenedSessionState: (versions) => fetchOpenedSessionStateFromServer({
            reason: 'session-action',
            token: credentials.token,
            sessionId: transport.sessionId,
            ...snapshotAccess,
            currentMetadataLayoutVersion: transport.rawSession.metadataLayoutVersion ?? 0,
            currentMetadataVersion: versions.sharedMetadataVersion,
            currentAgentStateVersion: versions.agentStateVersion,
            ...(transport.mode === 'plain' ? { mode: transport.mode, ctx: null } : { mode: transport.mode, ctx: transport.ctx }),
          }),
        });
      },
      transcriptFollowLeaseRegistry,
      writeTranscriptItems: async (sessionId: string, items: readonly SessionTranscriptActionItem[]) =>
        await (await import('@/session/transport/http/sessionsHttp')).importHistoricalSessionTranscript({
          token: credentials.token,
          sessionId,
          items,
        }),
      ...(params.sessionLogAccess ? { sessionLogAccess: params.sessionLogAccess } : {}),
    });
  };

  const createCredentialRefreshingExecutor = (
    transcriptFollowLeaseRegistry: ReturnType<typeof createFollowLeaseRegistry>,
    invocationSignal?: AbortSignal,
    approvalLifetime?: ActionExecutorDeps['hostActionApprovalLifetime'],
  ): CliActionExecutor => {
    // Routing refusals precede Start transport. Dispatched failures retain the
    // receiver's own evidence and must never be relabeled as an uncreated Run.
    const routingFailure = (actionId: string, result: ActionExecuteResult): ActionExecuteResult =>
      actionId === 'execution.run.start' && !result.ok
        ? { ...result, details: withExecutionRunStartFailureDetails(result.details, 'noRunCreated') } : result;
    const resolveBoundCliWorkflowTarget = (context: ActionExecutorContext, credentials: StoredCredentials, boundSessionId: string) =>
      resolveCliActionCallerWorkflowTarget({ context, credentials, boundSessionId,
        resolveTransportForSession: async (sessionId, signal) => {
          const serverFeaturesSnapshot = await resolveServerFeaturesSnapshotForCredentials(credentials);
          return await resolveSessionTransportContext({ reason: 'session-action', credentials, idOrPrefix: sessionId,
            ...(serverFeaturesSnapshot ? { serverFeaturesSnapshot } : {}), ...(signal ? { signal } : {}) });
        },
        ...(context.externalActionTarget ? { target: context.externalActionTarget } : {}),
      });
    const routeHostChildAction = (credentials: StoredCredentials): NonNullable<ActionExecutorDeps['routeHostChildAction']> =>
      async ({ actionId, input, context, admittedTerminalMachineEffect }) => {
        const root = context.externalActionExecutionAuthorization?.binding;
        const target = context.externalActionTarget;
        if (admittedTerminalMachineEffect) {
          if (!isOriginalCliActionContext(context) || target?.kind !== 'machine' || !context.actionRequestId
            || context.authenticatedLocalRootCustody || context.machineAdmission
            || params.machineActionDirectTargetTransport?.machineId === target.machineId) return null;
          const signedRootId = await parseSignedRootActionId(actionId);
          if (!signedRootId) return null;
          const replay = context.approvedActionReplay;
          const approval = context.presentUserApproval;
          const approvedAsk = replay?.artifactId && approval?.artifactId === replay.artifactId && approval.actionId === actionId
            && replay.origin?.surface === 'cli' && replay.origin.caller.kind === 'host'
            && hasPresentUserActionConsentV1(actionId, input, context)
            ? { artifactId: approval.artifactId, actionId } : undefined;
          if (replay?.artifactId && !approvedAsk) return null;
          const accountId = readAccountIdFromToken(credentials.token);
          const serverId = context.serverIdentityId ?? context.serverId;
          const provenance = readAuthTokenProvenance(decodeJwtPayload(credentials.token), { allowLegacyHome: true });
          const authentication = provenance?.provenance.kind;
          const invocation = accountId && serverId && (authentication === 'account' || authentication === 'terminal')
            ? projectExternalActionRequesterInvocationV1({ actionId, context, account: { accountId, serverId },
              target, authentication: { kind: authentication } })
            : null;
          if (!invocation) return actionFailure('admission_unavailable');
          return dispatchOriginalAccountAction({ actionId: signedRootId, input, target, requestId: context.actionRequestId,
            credentials, serverHttpBaseUrl: resolveActionServerApiUrl(), serverIdentityId: context.serverIdentityId,
            authority: invocation.authority, signal: context.signal, foreignTargetOnly: true,
            invocation: { ...invocation, requesterPolicy: {
              actionId, requestId: context.actionRequestId, approvalRequired: false,
              ...(approvedAsk ? { approvedAsk } : {}),
            } },
          });
        }
        const tokenUsage = root && !('authentication' in root) && hasApiTokenUsageAppCallsScopeV1(root.grant);
        if (root && isUsageAppCallsReadParentActionIdV1(root.actionId)
          && (tokenUsage || 'authentication' in root && root.authentication.kind === 'account')
          && !root.sessionActionOrigin && !root.workflowActionOrigin && context.requiredContributedActionDangerLevel === 'safe'
          && target?.kind === 'machine' && !target.project) {
          const collectorRead = projectDeploymentTelemetryReadAdmissionV1(actionId, input);
          if (collectorRead && formatQualifiedPluginActionId(collectorRead.action) === TELEMETRY_COSTS_READ_ACTION_ID_V1) {
            // The Environment selects the collector. Mint the same exact Home proof as a direct read.
            const invocation = readExternalActionRequesterInvocation(context);
            if (!context.actionRequestId || !invocation || readAccountIdFromToken(credentials.token) !== root.accountId) {
              return actionFailure('admission_unavailable');
            }
            return dispatchOriginalAccountAction({ actionId, input, target, credentials,
              requestId: context.actionRequestId, invocation, authority: context.authority,
              serverIdentityId: root.serverIdentityId, serverHttpBaseUrl: resolveActionServerApiUrl(), signal: context.signal,
              ...(tokenUsage ? { usageCollectorParent: context } : {}) });
          }
        }
        if (params.pluginActionExecutionOwner === 'current_process') {
          // Account plugin runtimes also own their local plugin invocation;
          // only a daemon-applied registry establishes Machine runtime custody.
          const { tryAcquireAuthoritativePluginRuntimeRegistryLease } = await import('@/plugins/runtime/reload/runtimeLease');
          const lease = tryAcquireAuthoritativePluginRuntimeRegistryLease();
          if (lease) { await lease.release(); return null; }
          // Without a daemon-applied registry this process has no Machine runtime
          // (a standalone CLI's Account plugin runtime). A plugin's Machine-placed
          // child, such as Panel Approaches' Workflow Start, goes to its Machine
          // through Home like a Machine-hosted SDK caller's.
          const machineTarget = context.externalActionTarget?.kind === 'machine' ? context.externalActionTarget : null;
          const boundWorkflowSession = actionId === WORKFLOW_RUN_START_ACTION_ID_V1
            ? readCliActionBoundSessionId(context.defaultSessionId ?? '') : null;
          if ((machineTarget || boundWorkflowSession) && await isPluginMachineChildAdmittedAtHome(actionId, input, context, false)) {
            // A linked SDK Session selects its own workspace before the new
            // signed root. The CLI's ambient Machine cannot supply that route.
            const target = boundWorkflowSession && !machineTarget?.project
              ? await resolveBoundCliWorkflowTarget(context, credentials, boundWorkflowSession) : machineTarget;
            return target ? await prepareHomeAdmittedPluginChild(actionId, input, context, credentials, target).invocation.run()
              : routingFailure(actionId, actionFailure('target_unavailable'));
          }
        }
        if (!isOriginalCliActionContext(context)) {
          // A receiving RPC already owns its host-stamped route. Keep its
          // existing local dependency/Session transport after the same semantic
          // selector proves that this child does not retarget that receiver.
          const receiverMachineId = params.machineActionDirectTargetTransport?.machineId
            ?? (context.externalActionTarget?.kind === 'machine' ? context.externalActionTarget.machineId : null);
          if (!receiverMachineId) return routingFailure(actionId, actionFailure('target_unavailable'));
          const selected = resolveExternalActionMachineTarget({ actionId, rawInput: input,
            target: context.externalActionTarget, ownerMachineId: receiverMachineId, context });
          if (selected.kind === 'rejected') return routingFailure(actionId, selected.execution);
          if (isMachineSetupPlanOrApplyActionIdV1(actionId)) {
            const operation = readHostReviewedChildOperationV1(context, actionId, input);
            if (isHostAdmittedReviewedChildPolicyV1(operation, actionId, input)) {
              // A signed child already carries its requester's root and grant.
              // Continue through the ordinary executor rather than minting an
              // unrelated root with the installed Account's credential.
              if (context.externalActionExecutionAuthorization) return null;
              if (context.externalActionCredential) return actionFailure('credential_scope_denied');
              const accountId = readAccountIdFromToken(credentials.token);
              if (!accountId) return actionFailure('admission_unavailable');
              const localContext: RpcActionExecutorContext = context;
              const common = { context, credentials, custodianAccountId: accountId,
                serverHttpBaseUrl: resolveActionServerApiUrl(),
                isCurrent: async () => !localContext.signal?.aborted
                  && (!localContext.verifiedExternalActionRequester || await localContext.verifiedExternalActionRequester.isCurrent()),
                observeRecordedApprovalExecution: async (args: RecordedApprovalExecutionObservationArgs) =>
                  await (await resolveExecutor(credentials)).observeRecordedApprovalExecution(args) };
              if (actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1) {
                const setup = MachineSetupApplyInputV1Schema.safeParse(input);
                return setup.success ? await dispatchLocalManagedMachineSetup({ ...common, input: setup.data })
                  : actionFailure('invalid_input');
              }
              const setup = MachineSetupPlanInputV1Schema.safeParse(input);
              return setup.success ? await dispatchLocalManagedMachineSetupPlan({ ...common, input: setup.data })
                : actionFailure('invalid_input');
            }
          }
          return null;
        }
        const prepared = await prepareOriginalCliActionInvocation(actionId, input, context, credentials, true);
        return prepared.invocation ? await prepared.invocation.run() : routingFailure(actionId, actionFailure('target_unavailable'));
      };
    const readInputTypeOptions = (credentials: StoredCredentials): NonNullable<ActionExecutorDeps['readAdmittedInputTypeOptions']> =>
      async ({ input, context }) => {
        // The schema/consumer was admitted by the local input owner. Resolve
        // live choices through the same authenticated built-in ingress, never
        // the contributed-plugin endpoint or a locally invented registry.
        if (!isOriginalCliActionContext(context)) return actionFailure('input_type_options_unavailable');
        const prepared = await prepareOriginalCliActionInvocation('action.options.resolve', input, context, credentials, true);
        if (!prepared.invocation) return actionFailure('input_type_options_unavailable');
        const result = await prepared.invocation.run();
        return result.ok ? result.result : result;
      };
    // Policy readers capture the Account lifetime once an authorized local
    // invocation actually needs an executor.
    let fixedExecutor: CliActionExecutor | null = null;
    let fixedExecutorServerIdentityId = params.serverIdentityId;
    const resolveExecutor = async (credentials: StoredCredentials, sessionMemoryEnabled?: boolean,
      routing?: Pick<ActionExecutorContext, 'serverIdentityId'> & Pick<ActionExecutorDeps, 'prepareApprovalExecutionOriginContext'>,
      installedCredentials = !params.readCredentials, requesterProviderDescribe = false,
      verifierRequester?: ReturnType<typeof readWorkflowReviewVerifierRequester>) => {
      // A call without the Account's keys never shares an executor with one that has them.
      const usesFixedCredentials = installedCredentials && !credentials.encryptionUnavailable;
      // Resolve at the invocation boundary, not during synchronous composition.
      // Caller context never supplies dependency Home authority.
      const serverIdentityId = routing ? routing.serverIdentityId : params.serverIdentityId
        ?? (await enrichApprovalRoutingContext(undefined, credentials)).serverIdentityId;
      const { createCliActionExecutor } = await import('./createCliActionExecutor');
      if (requesterProviderDescribe || verifierRequester || routing?.prepareApprovalExecutionOriginContext) {
        // The scoped custody or deferred Home fact belongs to this invocation.
        return createExecutor(createCliActionExecutor, credentials, invocationSignal, transcriptFollowLeaseRegistry, sessionMemoryEnabled, serverIdentityId,
          readInputTypeOptions(credentials), approvalLifetime, routeHostChildAction(credentials),
          routing?.prepareApprovalExecutionOriginContext, undefined, requesterProviderDescribe, verifierRequester);
      }
      if (!usesFixedCredentials || !fixedExecutor || sessionMemoryEnabled !== undefined) {
        const executor = createExecutor(createCliActionExecutor, credentials, invocationSignal, transcriptFollowLeaseRegistry, sessionMemoryEnabled, serverIdentityId, readInputTypeOptions(credentials), approvalLifetime, routeHostChildAction(credentials));
        if (usesFixedCredentials && sessionMemoryEnabled === undefined) {
          fixedExecutor = executor;
          fixedExecutorServerIdentityId = serverIdentityId;
        }
        return executor;
      }
      if (fixedExecutorServerIdentityId !== serverIdentityId) {
        fixedExecutor = createExecutor(createCliActionExecutor, credentials, invocationSignal, transcriptFollowLeaseRegistry, undefined, serverIdentityId, readInputTypeOptions(credentials), approvalLifetime, routeHostChildAction(credentials));
        fixedExecutorServerIdentityId = serverIdentityId;
      }
      return fixedExecutor;
    };
    const originationPreferenceFailure = async (actionId: string, credentials: StoredCredentials,
      context: ActionExecutorContext | undefined) => {
      if (actionId !== 'machines.managed.acquire' || context?.externalActionExecutionAuthorization || context?.surface === 'rpc') return null;
      if (!params.actionsSettingsProvider) await ensureCliActionPolicySettings(credentials, resolveActionServerApiUrl());
      const provider = params.actionsSettingsProvider ?? createActionSettingsProvider({
        scopeKey: resolveAccountSettingsScopeKeyForToken(credentials.token),
      });
      return resolveActionOriginationPreferenceFailureV1(actionId, {
        managedMachineCreationEnabled: provider.getAccountSettings?.()?.managedMachineCreationEnabled,
      });
    };
    // A Machine-hosted SDK caller defaults to its own host. Retain the plugin
    // invocation in Home admission, just as an explicitly placed CLI root does.
    // Signed children already belong to their receiving execution owner.
    const prepareHomeAdmittedPluginChild = (actionId: string, input: unknown, context: ActionExecutorContext,
      credentials: StoredCredentials, originalTarget: NonNullable<ActionExecutorContext['externalActionTarget']>) => {
        // The plugin stays the caller. Its Workflow Start also says that a person began it.
        const invocation = readExternalActionRequesterInvocation(actionId === WORKFLOW_RUN_START_ACTION_ID_V1
          && context.actionCaller?.kind === 'plugin' && readInitiatingActionCallerV1(context.actionCaller)?.kind === 'host'
          ? { ...context, actionCaller: { ...context.actionCaller, startedBy: 'user' } } : context);
        const serverIdentityId = context.serverIdentityId ?? params.serverIdentityId;
        return { context, invocation: createOneShotPatInvocation(async () => {
          if (!invocation || !serverIdentityId) return actionFailure('admission_unavailable');
          const serverHttpBaseUrl = resolveActionServerApiUrl();
          let target = originalTarget;
          if (actionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1) {
            const authored = DeploymentEnvironmentCreateIntentInputV1Schema.safeParse(input);
            if (authored.success && authored.data.preview) {
              const { deploymentAction } = createCliDeploymentActionDeps({ serverHttpBaseUrl,
                admitAccount: async serverId => await isServerProfileHomeIdentity(approvalServerId, serverId)
                  ? null : actionFailure('server_scope_mismatch'),
                resolveRequestHeaders: () => ({ ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
                  Authorization: `Bearer ${credentials.token}` }),
                dispatchReceipt: async () => actionFailure('deployment_executor_unavailable') });
              const selected = await resolveDeploymentPreviewExecutionMachineIdV1(authored.data, {
                listEnvironments: query => deploymentAction!('deployments.environments.list', query, context),
                async readTemplateController() {
                  const loaded = await deploymentAction!('deployments.environments.get', { serverId: authored.data.serverId,
                    environmentId: authored.data.preview!.templateEnvironmentId }, context);
                  if (isActionExecuteFailure(loaded)) return loaded;
                  const result = DeploymentEnvironmentGetResultV1Schema.parse(loaded);
                  return result.ok ? { ok: true, machineId: result.environment.controllerMachineId } : actionFailure(result.error);
                },
              });
              if (!selected.ok) return selected;
              const resolved = resolveExternalActionMachineTarget({ actionId, rawInput: input,
                target: context.externalActionTarget, ownerMachineId: selected.machineId, context });
              if (resolved.kind === 'rejected') return resolved.execution;
              target = { kind: 'machine', machineId: selected.machineId };
            }
          }
          const repositoryWorkspaceParams = { credentials, serverId: approvalServerId, serverIdentityId, serverApiUrl: serverHttpBaseUrl,
            ...(context.signal ? { signal: context.signal } : {}) };
          if (actionId === DEPLOYMENT_ENVIRONMENT_MOVE_TO_REPOSITORY_ACTION_ID_V1) {
            const parsed = DeploymentMoveToRepositoryInputV1Schema.safeParse(input);
            if (!parsed.success) return actionFailure('invalid_parameters');
            const selected = await resolveDeploymentMoveToRepositoryExecutionMachineIdV1(parsed.data, async workspace => {
              const resolved = await readAccountWorkspaceRef({ ...repositoryWorkspaceParams, workspace });
              return resolved.ok ? admitDeploymentRepositoryCaptureWorkspaceV1(resolved.ref) : actionFailure(resolved.code);
            });
            if (!selected.ok) return selected;
            target = { kind: 'machine', machineId: selected.machineId };
          }
          if (actionId === DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1) {
            const parsed = DeploymentTemplateInstantiateInputV1Schema.safeParse(input);
            if (!parsed.success) return actionFailure('invalid_parameters');
            const selected = await resolveDeploymentTemplateExecutionMachineIdV1(parsed.data, async request => {
              const { deploymentAction } = createCliDeploymentActionDeps({ serverHttpBaseUrl,
                admitAccount: async serverId => await isServerProfileHomeIdentity(approvalServerId, serverId)
                  ? null : actionFailure('server_scope_mismatch'),
                resolveRequestHeaders: () => ({ ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
                  Authorization: `Bearer ${credentials.token}` }),
                dispatchReceipt: async () => actionFailure('deployment_executor_unavailable'),
              });
              const loaded = await deploymentAction!('deployments.environments.get', request, context);
              return isActionExecuteFailure(loaded) ? loaded : DeploymentEnvironmentGetResultV1Schema.parse(loaded);
            }, async ({ workspace }) => {
              const resolved = await resolveAccountWorkspaceMachine({ ...repositoryWorkspaceParams, workspace });
              return resolved.ok ? resolved : actionFailure(resolved.code);
            });
            if (!selected.ok) return selected;
            target = { kind: 'machine', machineId: selected.machineId };
          }
          const signedRootId = await parseSignedRootActionId(actionId);
          if (!signedRootId) throw new Error('Action is not available to the signed interactive root');
          return dispatchOriginalAccountAction({ actionId: signedRootId, input,
            requestId: context.actionRequestId ?? randomUUID(), target,
            credentials, serverHttpBaseUrl, serverIdentityId,
            authority: invocation.authority, invocation,
            ...(context.signal ? { signal: context.signal } : {}) });
        }) };
    };
    const isPluginMachineChildAdmittedAtHome = async (actionId: string, input: unknown, context: ActionExecutorContext,
      ownsMachineRuntime = params.pluginActionExecutionOwner === 'current_process') =>
      context.surface === 'plugin' && context.actionCaller?.kind === 'plugin'
        && !context.externalActionExecutionAuthorization
        && (!ownsMachineRuntime
          || isDeploymentReceiptObservationActionIdV1(actionId)
            && !(await import('@/deployments/pendingDeploy')).hasRetainedPlatformDeploymentObservationForInput(input, context.actionCaller))
        && !isPluginActionExecutionDispatchId(actionId)
        && resolveActionExecutionPlacementForInput(await loadActionSpec(ActionIdSchema.parse(actionId)), input, context.actionCaller, context.surface) === 'machine';
    const prepareOriginalCliActionInvocationCore = async (actionId: string, input: unknown,
      context: ActionExecutorContext, credentials: StoredCredentials, requireDaemonIngress = false): Promise<Readonly<{
        context: ActionExecutorContext;
        invocation?: ReturnType<typeof createOneShotPatInvocation> | null;
        preparedSessionInput?: unknown;
      }>> => {
      if (params.machineId && await isPluginMachineChildAdmittedAtHome(actionId, input, context)) {
        return prepareHomeAdmittedPluginChild(actionId, input, context, credentials,
          context.externalActionTarget ?? { kind: 'machine' as const, machineId: params.machineId });
      }
      // Use the approval credential owner before issuing a person-start root.
      // Private Session custody authenticates the Account, never a present person.
      if (actionId === 'workflow.run.start' && isOriginalCliActionContext(context)
        && !hasStoredSessionCredentialProvenance(credentials)) return { context,
          invocation: createOneShotPatInvocation(async () => actionFailure('approval_requester_unavailable')) };
      const binding = context.externalActionExecutionAuthorization?.binding;
      const workflowOrigin = binding?.workflowActionOrigin;
      if (actionId === ACTION_INVOKE_ACTION_ID_V1 && params.pluginActionExecutionOwner === 'current_process'
        && context.actionCaller?.kind === 'workflowRun' && context.actionCaller.authorization.principal.kind === 'host'
        && (!binding || binding.actionId === WORKFLOW_RUN_START_ACTION_ID_V1 && !workflowOrigin)
        && isSelectedDeploymentDatabaseReadV1(projectDeploymentReadAdmissionV1(actionId, input))) {
        return { context, invocation: createOneShotPatInvocation(async () => {
          const machineId = params.machineId;
          const serverIdentityId = params.serverIdentityId;
          const installationId = params.externalActionMachineInstallationId;
          const privateKey = params.externalActionMachineRequestPrivateKey;
          if (!machineId || !serverIdentityId || !installationId || !privateKey
            || (context.runtimeAccountId && context.runtimeAccountId !== readAccountIdFromToken(credentials.token))) {
            return actionFailure('admission_unavailable');
          }
          // Run starts retain their own root. After the coordinator commits this
          // leaf's dispatch, Home mints the separate exact database read for its starter.
          const target = { kind: 'machine' as const, machineId };
          const serverId = context.serverId ?? approvalServerId;
          const serverHttpBaseUrl = resolveActionServerApiUrl();
          const { prepareInstalledWorkflowActionAuthorizationResult } = await import('@/api/installedWorkflowActionAuthorization');
          const admitted = await prepareInstalledWorkflowActionAuthorizationResult({ credentials, context,
            actionId, input, target, machineId, serverId, serverIdentityId, installationId, privateKey, serverHttpBaseUrl });
          if (!admitted) return actionFailure('admission_unavailable');
          if ('ok' in admitted) return { ...actionFailure(admitted.code ?? 'admission_unavailable'),
            ...(admitted.details === undefined ? {} : { details: admitted.details }),
            ...(admitted.requestId === undefined ? {} : { requestId: admitted.requestId }),
            ...(admitted.failureCause ? { failureCause: admitted.failureCause } : {}) };
          // The installed starter owns both the signed HTTP transport and the
          // Account material needed to open the admitted Environment artifacts.
          const accountId = admitted.authorization.binding.accountId;
          const authorization = await projectRequesterAccountActionAuthorization({ authorization: admitted.authorization,
            serverIdentityId, signal: context.signal, bootstrap: { credentials,
              attribution: { accountId, machineId, installationId, serverId },
              serverHttpBaseUrl, isCurrent: async () => !context.signal?.aborted } });
          if (!authorization) return actionFailure('requester_account_context_unavailable');
          return (await resolveExecutor(credentials)).execute(actionId, input, { ...context, serverId, serverIdentityId,
            runtimeAccountId: accountId, externalActionTarget: target,
            externalActionExecutionAuthorization: authorization, originalActionEnvelope: admitted.envelope });
        }) };
      }
      // An approved step already carries its admitted receipt. Foreign Machine roots
      // still use the Home-admitted host route, which need not open the requester's Run.
      if (!context.approvedActionReplay && binding?.actionId === actionId && workflowOrigin
        && !workflowOrigin.sessionLeaf && !workflowOrigin.sessionAuthority
        && !('stepApprovalArtifactId' in workflowOrigin && workflowOrigin.stepApprovalArtifactId)
        && (isControllerDeploymentMutationAction(actionId, input)
          || (binding.accountId === binding.custodianAccountId && !workflowOrigin.reviewedChild
            && isExternalActionDeploymentWorkflowActionIdV1(actionId)))) {
        try {
          const requester = readRequesterAccountActionContext(context.externalActionExecutionAuthorization);
          const serverBaseUrl = requester?.serverHttpBaseUrl ?? resolveActionServerApiUrl();
          const readAdmission = createCredentialedWorkflowActionAdmissionReader({ credentials, serverHttpBaseUrl: serverBaseUrl });
          const admission = await readAdmission({ runId: workflowOrigin.runId, context });
          const nativeAccountId = readAccountIdFromToken(credentials.token) ?? undefined;
          const policyAdmission = admission && admission.run.ownerAccountId === binding.accountId
            && binding.accountId === nativeAccountId
            ? await readWorkflowActionPolicyAdmissionContext({ admission, actionId, input, context }) : null;
          if (!policyAdmission || !admission) return { context,
            invocation: createOneShotPatInvocation(async () => actionFailure('admission_unavailable')) };
          // The signed root admits the effect; its accepted Run owns caller provenance and selected policy.
          const nextContext = { ...context, ...policyAdmission.policy, executionRunWorkflowRunId: admission.run.id };
          context = withWorkflowStepAdmissionWitness(nextContext, {
            kind: 'step_witness',
            runId: admission.run.id,
            actionRequestId: nextContext.actionRequestId ?? workflowOrigin.requestId,
            ...(nativeAccountId ? { nativeAccountId } : {}),
            externalAuthorization: nextContext.externalActionExecutionAuthorization,
            actionCaller: nextContext.actionCaller,
            admission,
            actionInvocation: policyAdmission.actionInvocation,
            structure: policyAdmission.structure,
            ancestorRowsById: policyAdmission.ancestorRowsById,
          });
        } catch {
          return { context, invocation: createOneShotPatInvocation(async () => actionFailure('admission_unavailable')) };
        }
      }
      // This receiver already owns admission and execution. A Machine selector
      // must not send its host/CLI context back through its own root endpoint.
      if (params.pluginActionExecutionOwner === 'current_process' && !requireDaemonIngress) return { context };
      const originalCliCaller = isOriginalCliActionContext(context);
      // The implicit daemon hop and an unanswered Ask read the policy the executor applies; it still decides at dispatch.
      const readCliAsk = async (spec: ActionSpec, actionInput: unknown) => {
        if (!params.actionsSettingsProvider) {
          await ensureCliActionPolicySettings(credentials, resolveActionServerApiUrl());
        }
        const policy = params.actionsSettingsProvider ?? createActionSettingsProvider({
          scopeKey: resolveAccountSettingsScopeKeyForToken(credentials.token),
        });
        const authority = context.authority === 'account_automation' ? 'account_automation' : resolveInvocationAuthority({
          credential: 'terminal', surface: 'cli',
        });
        return resolveActionApprovalRouting({ actionId: spec.id, spec, input: actionInput,
          settings: policy.getActionsSettings(), context: { ...context, surface: 'cli', authority } });
      };
      if (params.refuseUnansweredAsk && originalCliCaller && !isPluginActionExecutionDispatchId(actionId)) {
        const spec = await loadActionSpec(ActionIdSchema.parse(actionId));
        const ask = await readCliAsk(spec, input);
        if (ask.required && !ask.deciderRequirement) return { context, invocation: createOneShotPatInvocation(async () => ({
          ok: false, errorCode: 'action_interactive_review_required', effectAttempted: false,
          error: "This needs your yes and there is no terminal to ask in. Nothing was done. Run it again with --yes.",
        })) };
      }
      // Team-backed Options need the signed root before a Resource can read
      // through the broker, even when its plugin executes in Account placement.
      requireDaemonIngress ||= originalCliCaller && actionId === ACTION_OPTIONS_RESOLVE_ACTION_ID_V1
        && hasStoredSessionCredentialProvenance(credentials)
        && requiresOriginalAccountMachineActionProof(actionId, input, context);
      // Plugin Actions and their discovery/invocation meta-Actions belong to
      // the placement-aware plugin owner, not the finite root transport map.
      // Credential admission and approval context are already established;
      // carry them unchanged to that owner rather than fabricating API custody.
      // An admitted input-type callback explicitly requests the existing root
      // ingress; ordinary CLI plugin discovery still selects placement first.
      if (!requireDaemonIngress && isPluginActionExecutionDispatchId(actionId)) return { context };
      // Consent belongs to the Account approval owner, regardless of the outer
      // Machine selector. Its approved-Artifact continuation owns placement.
      if (actionId === 'approval.request.decide' && hasStoredSessionCredentialProvenance(credentials)) return { context };
      // Stop's exact handle needs no requester credentials. Keep its proposal
      // and Ask at this Account; native delivery spends a new signed Stop.
      if (isOriginalCliActionContext(context)
        && (isLocalServiceStopActionIdV1(actionId) || actionId === ACTION_OPERATION_CANCEL_ACTION_ID_V1)) return { context };
      const mountedFilesystemCopy = params.filesystemActionExecute && actionId === 'daemon.filesystem.copy'
        && (FilesystemPreparedCopyInputSchema.safeParse(input).success || FilesystemTargetCopyInputSchema.safeParse(input).success);
      // Finite original CLI work is admitted at Home before the selected
      // retained guest is online. Keep policy/approval in the shared executor;
      // admitted Session/Run origins retain their existing credentialed owner.
      // Untargeted approval observations use the caller's Account Artifact store.
      // An explicit target or daemon ingress keeps its existing admission path.
      if (originalCliCaller && params.externalActionClient && !requireDaemonIngress
        && !params.machineId && !context.externalActionTarget && isApprovalRequestObservationActionIdV1(actionId)) {
        return { context };
      }
      // The signed-in reader's terminal opens stored conversation with its own Account custody.
      if (originalCliCaller && !requireDaemonIngress && context.authority !== 'account_automation'
        && !params.machineId && !context.externalActionTarget && hasStoredSessionCredentialProvenance(credentials)
        && SESSION_STORED_CONVERSATION_READ_ACTION_IDS_V1.some(id => id === actionId)) return { context };
      // The deployment owner resolves the Environment controller for original
      // template roots and unselected mutations, preserving host policy before
      // admitting preparation/Ask.
      if (!requireDaemonIngress && readControllerDeploymentDispatch({ credentials,
        deploymentAction: params.deploymentAction, deploymentTemplateInstantiate: params.deploymentTemplateInstantiate,
        deploymentMoveToRepository: params.deploymentMoveToRepository,
        deploymentTelemetrySet: params.deploymentTelemetrySet,
        deploymentBackupAction: params.deploymentBackupAction,
        deploymentRestore: params.deploymentRestore,
        machineId: params.machineId }, actionId, input, context)?.caller === 'host') return {
          context: { ...context, actionRequestId: context.actionRequestId ?? randomUUID() },
        };
      // Update preparation reads its owned Session before its software setup
      // hook; ordinary metadata-only work uses the captured Account credential.
      if (originalCliCaller && actionId === 'template.updates.apply') return { context };
      const workflowActionId = WorkflowActionIdV1Schema.safeParse(actionId);
      const repositoryWorkflow = workflowActionId.success && workflowActionAddressesRepositoryV1(workflowActionId.data, input);
      const boundWorkflowSession = originalCliCaller && (actionId === WORKFLOW_RUN_START_ACTION_ID_V1 || repositoryWorkflow)
        ? readCliActionBoundSessionId(context.defaultSessionId ?? '') : null;
      if (boundWorkflowSession && !(context.externalActionTarget?.kind === 'machine' && context.externalActionTarget.project)) {
        const target = await resolveBoundCliWorkflowTarget(context, credentials, boundWorkflowSession);
        if (!target) return { context,
          invocation: createOneShotPatInvocation(async () => actionFailure('target_unavailable')) };
        context = { ...context, externalActionTarget: target };
      }
      // Archive state belongs to Home. The archive service requests Stop only
      // when Home reports an active Session; an inactive record must remain
      // archivable after its worker grant or daemon has gone away.
      if (originalCliCaller && (actionId === 'session.archive' || actionId === 'session.unarchive')) return { context };
      const provenance = readAuthTokenProvenance(decodeJwtPayload(credentials.token), { allowLegacyHome: true });
      const ordinary = provenance?.provenance.kind === 'account' && provenance.provenance.authority === 'present_user'
        && context.authority !== 'account_automation';
      // A paired terminal uses its own daemon ingress when locally placed;
      // another selected Machine uses Home's named Session-start admission.
      // Both retain terminal policy and exact Machine admission.
      const cliSessionCreation = actionId === 'session.spawn_new' && isMachineCliSignIn(credentials)
        ? SessionSpawnNewMachineActionInputV2Schema.safeParse(input) : null;
      // A standalone CLI has no UI reverse-dispatch connection. The own daemon
      // already owns client placement, Account binding and terminal policy.
      const settingsAction = isSettingsDeclarationActionIdV1(actionId);
      const settingsInput = settingsAction ? SettingsDeclarationActionInputSchemasV1[actionId].safeParse(input) : null;
      let admittedInput = settingsInput?.success ? settingsInput.data : input;
      let preparedSessionInput: unknown;
      const spec = await loadActionSpec(ActionIdSchema.parse(actionId));
      if (originalCliCaller && spec.cli?.wholeInputSchema) {
        // Raw Session Actions and prepared/signed-root dispatch use the same
        // terminal authoring admission as compiled whole-input CLI commands.
        const cliInput = spec.cli.wholeInputSchema.safeParse(admittedInput);
        if (!cliInput.success) return { context,
          invocation: createOneShotPatInvocation(async () => actionInputValidationFailure(cliInput.error)) };
        admittedInput = cliInput.data;
      }
      if (originalCliCaller && actionId === 'session.spawn_new' && !context.sessionCreationDefaults
        && hasStoredSessionCredentialProvenance(credentials)) {
        const authored = SessionSpawnNewMachineActionInputV2Schema.safeParse(admittedInput);
        if (authored.success) {
          // Defaults and saved profiles belong to the requester. A signed Machine root
          // bypasses the local executor, so use its existing preparation owner
          // before binding the exact Machine and sealing the effective input.
          const signal = combineInvocationSignals(invocationSignal, context.signal);
          try {
            if (!params.actionsSettingsProvider) {
              await ensureCliActionPolicySettings(credentials, resolveActionServerApiUrl());
            }
            const executor = await resolveExecutor(credentials, undefined, context);
            const prepare = executor.prepareSessionSpawnNewInput;
            if (prepare) {
              const prepared = await prepare(authored.data, signal ? { ...context, signal } : context);
              preparedSessionInput = prepared.input;
              admittedInput = preparedSessionInput;
              context = { ...prepared.context, sessionCreationDefaults: prepared.defaults };
            }
          } catch (error) {
            const failure = { ok: false as const,
              ...normalizeActionExecutorThrownError(error, 'session.creation.preparation', signal?.aborted ? 'cancelled' : 'action_failed'),
              effectAttempted: false };
            return { context, invocation: createOneShotPatInvocation(async () => failure) };
          }
        }
      }
      // A local profile is routing state of this CLI. Seal its declared Home
      // selector as the portable identity before another Machine stores/replays it.
      const selectedServerId = spec.invocationServerIdForInput?.(admittedInput);
      if (originalCliCaller && selectedServerId && context.serverIdentityId && selectedServerId === approvalServerId
        && readRecord(admittedInput)?.serverId === selectedServerId) {
        admittedInput = { ...readRecord(admittedInput), serverId: context.serverIdentityId };
      }
      // A show-once result needs the same live invocation that receives the
      // authenticated decision. The daemon already owns exact approval replay;
      // retaining this signed request there also retains its private return path.
      let liveResultCustody = spec.approvalResultCustody === 'live_only'
        && resolveActionApprovalFlow(spec.approval) === 'blocking';
      if (liveResultCustody && originalCliCaller && hasStoredSessionCredentialProvenance(credentials)
        && !params.externalActionClient) {
        // Only an implicit daemon hop depends on whether approval is needed.
        // Read the same credential-scoped policy and authority owners as the
        // executor; a confirmation alone cannot waive explicit Ask or elevate
        // an automation caller. Core admission still rechecks before effects.
        liveResultCustody = (await readCliAsk(spec, admittedInput)).required;
      }
      const placement = resolveOriginalAccountActionPlacement(spec, admittedInput, context);
      if (!placement.ok) return { context, invocation: createOneShotPatInvocation(async () => placement) };
      const executionPlacement = placement.placement;
      // The Session's Home serves Board records, including for shared and stopped Sessions.
      if (originalCliCaller && isSessionBoardActionIdV1(actionId) && !requireDaemonIngress
        && !params.externalActionClient && !params.machineId && !context.externalActionTarget) return { context };
      // The person's Account keeps this change to their own connection. A selected computer that may be
      // somebody else's holds neither that connection nor their Settings, so it is only named in the input.
      if (originalCliCaller && !requireDaemonIngress && executionPlacement === 'account'
        && isProviderActionIdV1(actionId) && requesterProviderConnectionReaderV1(actionId)
        && hasStoredSessionCredentialProvenance(credentials)) return { context };
      // A certificate chosen at this terminal must keep its review and proof in that process.
      if (originalCliCaller && !requireDaemonIngress && !params.machineId && !context.externalActionTarget
        && params.presentUserActionConfirmation && params.accountIdentityConnectAction
        && (actionId === ACCOUNT_IDENTITY_CONNECT_ACTION_ID_V1 || actionId === ACCOUNT_IDENTITY_DISCONNECT_ACTION_ID_V1)) {
        return { context, invocation: null };
      }
      // This invocation owns native answering-client custody; retain ordinary Action admission locally.
      if (originalCliCaller && params.externalActionClient && isMachineManagedInstallationActionIdV1(actionId)
        && executionPlacement === 'client') return { context, invocation: null };
      if (originalCliCaller && actionId === 'template.instantiate' && executionPlacement === 'account') {
        const parsed = BotTemplateInstantiateInputV1Schema.safeParse(admittedInput);
        if (!parsed.success) return { context,
          invocation: createOneShotPatInvocation(async () => actionFailure('invalid_parameters')) };
        const selected = resolveExternalActionMachineTarget({ actionId, rawInput: parsed.data,
          target: context.externalActionTarget ?? (params.machineId ? { kind: 'machine', machineId: params.machineId } : undefined),
          ownerMachineId: parsed.data.creation.executionTarget?.machineId, context });
        if (selected.kind === 'rejected') return { context,
          invocation: createOneShotPatInvocation(async () => selected.execution) };
        const requestId = context.actionRequestId ?? randomUUID();
        const requesterContext = { ...context, actionRequestId: requestId };
        return { context: requesterContext, invocation: createOneShotPatInvocation(() => dispatchOriginalAccountAction({
          actionId, input: parsed.data, requestId, target: { kind: 'machine', machineId: selected.machineId },
          credentials, serverHttpBaseUrl: resolveActionServerApiUrl(), serverIdentityId: context.serverIdentityId ?? params.serverIdentityId,
          authority: context.authority, ...(context.signal ? { signal: context.signal } : {}),
          // The shared Account dispatcher admits the root; the ordinary executor
          // owns its local policy, source read, review and composed children.
          executeOnRequester: {
            input: { ...readRecord(spec.projectObservationInput?.(parsed.data) ?? parsed.data),
              creation: projectBotTemplateInstantiationRequesterInputV1(parsed.data).creation },
            run: async () => (await resolveExecutor(credentials)).execute(actionId, parsed.data, requesterContext),
          },
        })) };
      }
      if (originalCliCaller && actionId === 'machines.managed.acquire' && executionPlacement === 'account') {
        const invocation = readExternalActionRequesterInvocation({ ...context, surface: 'cli',
          authority: context.authority ?? 'account_automation' });
        if (!invocation) return { context,
          invocation: createOneShotPatInvocation(async () => actionFailure('admission_unavailable')) };
        const selected = await prepareOriginalAccountPresetAcquire({ actionId, input: admittedInput,
          requestId: context.actionRequestId ?? randomUUID(), credentials,
          serverHttpBaseUrl: resolveActionServerApiUrl(), serverIdentityId: context.serverIdentityId ?? params.serverIdentityId,
          ...(params.machineId ? { requestingMachineId: params.machineId } : {}),
          invocation, authority: invocation.authority, ...(context.signal ? { signal: context.signal } : {}) });
        if (selected) return { context, invocation: createOneShotPatInvocation(selected) };
      }
      let selectedMachineHint = params.machineId;
      if (originalCliCaller && isWorkspaceSyncStopAction(actionId) && hasStoredSessionCredentialProvenance(credentials)) {
        const placement = await prepareWorkspaceSyncStopPlacement({ rawInput: admittedInput, credentials,
          serverId: context.serverIdentityId ?? params.serverIdentityId ?? approvalServerId,
          serverHttpBaseUrl: resolveActionServerApiUrl(), machineId: selectedMachineHint, target: context.externalActionTarget,
          signal: combineInvocationSignals(invocationSignal, context.signal),
        });
        if (placement) {
          if (!placement.ok) return { context, invocation: createOneShotPatInvocation(async () => placement) };
          admittedInput = placement.input;
          selectedMachineHint = placement.target.machineId;
          context = { ...context, externalActionTarget: placement.target };
        }
      }
      if (originalCliCaller && keepsOriginalWorkspaceSyncApprovalOnRequester(actionId)) {
        return {
          context: { ...context, actionRequestId: context.actionRequestId ?? randomUUID() },
          ...(admittedInput !== input ? { preparedSessionInput: admittedInput } : {}),
        };
      }
      // The Account sign-in of this computer takes the same placement and automation ceiling as a paired terminal.
      const machineCliSignIn = originalCliCaller && isMachineCliSignIn(credentials);
      const presentRequester = ordinary || (machineCliSignIn && context.authority !== 'account_automation');
      let controlControllerTarget: Awaited<ReturnType<typeof resolveManagedControlControllerTarget>> = null;
      try {
        if (originalCliCaller) controlControllerTarget = await resolveManagedControlControllerTarget({
          actionId, rawInput: admittedInput, credentials, serverHttpBaseUrl: resolveActionServerApiUrl(),
          ...(context.signal ? { signal: context.signal } : {}),
        });
      } catch (error) {
        if (!(error instanceof ManagedMachineControllerError)) throw error;
        return { context, invocation: createOneShotPatInvocation(async () => ({
          ok: false, ...normalizeActionExecutorThrownError(error, actionId),
        })) };
      }
      const managedMachineDaemonIngress = requiresManagedMachineDaemonIngress(spec.id, executionPlacement, controlControllerTarget,
        ordinary || machineCliSignIn ? admittedInput : undefined);
      const clientAction = spec.cli !== undefined && (!settingsAction || settingsInput?.success)
        && executionPlacement === 'client';
      const declaredDaemonIngress = hasDeclaredActionDaemonIngress(spec, 'cli');
      const allowsDaemonIngress = spec.originalExecution?.daemonIngressSurfaces === undefined || declaredDaemonIngress;
      // An external client's Machine-placed Action keeps its signed original
      // carrier; UI-only ingress declarations narrow Session delivery below.
      const environmentPlacement = originalCliCaller
        && isDeploymentEnvironmentPlacementActionV1(actionId, admittedInput, executionPlacement, { canPrepareAccountBindings: true })
        // Native reads keep their existing read receiver and transport.
        && !isDeploymentReadActionIdV1(actionId);
      let selectedOriginalMachine = (environmentPlacement || requireDaemonIngress || params.externalActionClient || managedMachineDaemonIngress
        || requiresOriginalAccountMachineActionProof(spec.id, admittedInput, context, executionPlacement)
        || declaredDaemonIngress)
        && (environmentPlacement || executionPlacement === 'machine' || controlControllerTarget !== null) && originalCliCaller
        ? resolveSelectedExternalActionMachineTarget({ actionId: spec.id, rawInput: admittedInput,
          target: context.externalActionTarget ?? controlControllerTarget ?? undefined, fallbackMachineId: selectedMachineHint, context }) : null;
      if (environmentPlacement && !selectedOriginalMachine) {
        const selected = await resolveRequesterDeploymentPlacement({ actionId, input: admittedInput, credentials,
          serverApiUrl: resolveActionServerApiUrl(), serverId: approvalServerId,
          context: { ...context, signal: combineInvocationSignals(invocationSignal, context.signal) } });
        if (!selected.ok) return { context, invocation: createOneShotPatInvocation(async () => selected) };
        if (selected.machineId === null) {
          const homeContext: RequesterDeploymentPlacementContext = { ...context, [requesterDeploymentHomeStop]: selected };
          return { context: homeContext };
        }
        selectedOriginalMachine = { kind: 'ready', machineId: selected.machineId };
      }
      if (selectedOriginalMachine && (selectedOriginalMachine.kind === 'rejected'
        || selectedMachineHint && selectedMachineHint !== selectedOriginalMachine.machineId)) return { context,
          invocation: createOneShotPatInvocation(async () => routingFailure(actionId,
            selectedOriginalMachine.kind === 'rejected' ? selectedOriginalMachine.execution : actionFailure('target_unavailable'))) };
      let requiresSessionDaemonAdmission = false;
      let sessionDispatch: Readonly<{
        sessionId: string;
        machineId: string;
        active: boolean;
      }> | null = null;
      // Reuse ingress's schema-admitted Session selector/placement owner. Group
      // selector intent stays with the executor rather than naming one publisher.
      const sessionPlaced = executionPlacement === 'session';
      const sessionDefault = readNonEmptyString(context.defaultSessionId);
      if (originalCliCaller && sessionDefault && sessionPlaced
        && !readRecord(admittedInput)?.sessionId) {
        const withDefault = { ...readRecord(admittedInput), sessionId: sessionDefault };
        if (spec.inputSchema.safeParse(withDefault).success) admittedInput = withDefault;
      }
      const reconciliation = reconcileExternalActionTarget({ actionId: spec.id, rawInput: admittedInput,
        target: context.externalActionTarget, currentMachineId: params.machineId ?? '', context,
        ...(originalCliCaller && sessionPlaced && sessionDefault ? { selectedSessionId: sessionDefault } : {}) });
      if (originalCliCaller && sessionPlaced && context.externalActionTarget?.kind === 'session'
        && reconciliation.kind === 'rejected') return { context,
          invocation: createOneShotPatInvocation(async () => reconciliation.execution) };
      const sessionTarget = sessionPlaced && reconciliation.kind === 'ready' && reconciliation.target?.kind === 'session'
        ? reconciliation.target.sessionId : null;
      // The exact Provider choice already names its receiving Machine. Home
      // verifies the committed Session placement without the CLI opening its owner metadata.
      const exactRestartMachineId = originalCliCaller && ordinary
        ? readExactProviderRestartMachineId(actionId, admittedInput) : undefined;
      if (exactRestartMachineId && ((params.machineId && params.machineId !== exactRestartMachineId)
        || (context.externalActionTarget?.kind === 'machine' && context.externalActionTarget.machineId !== exactRestartMachineId))) {
        return { context, invocation: createOneShotPatInvocation(async () => actionFailure('target_unavailable')) };
      }
      if (!exactRestartMachineId && sessionTarget && originalCliCaller && !machineAdmissionTransport
        && allowsDaemonIngress
        && hasStoredSessionCredentialProvenance(credentials)) {
        const signal = combineInvocationSignals(invocationSignal, context.signal);
        const transport = await resolveSessionTransportContext({
          reason: 'session-action',
          credentials, idOrPrefix: sessionTarget,
          serverFeaturesSnapshot: await resolveServerFeaturesSnapshotForCredentials(credentials),
          ...(signal ? { signal } : {}),
        });
        if (actionId === 'session.message.send' && (transport.ok
          ? transport.rawSession.archivedAt != null : transport.code === 'session_not_found')) {
          return { context, invocation: createOneShotPatInvocation(async () => ({
            ok: true, result: rejectMissingOrArchivedSessionInputV1(),
          })) };
        }
        if (!transport.ok) return { context,
          invocation: createOneShotPatInvocation(async () => actionResolutionFailure(transport)) };
        // The Home keeps a note itself; no computer has to take it.
        if (actionId === 'session.message.send' && readRecord(admittedInput)?.kind === 'notice') return { context };
        const request = buildTrustedHostSessionInputAdmissionV1(context.surface, context.actionRequestAttributionV1).request;
        const sessionRole = readSessionAccessProjectionRoleV1(transport.rawSession);
        const selectedTarget = context.externalActionTarget;
        const pinnedMachineId = params.machineId ?? (selectedTarget?.kind === 'machine' ? selectedTarget.machineId : undefined);
        const send = actionId === 'session.message.send' && presentRequester && !requireDaemonIngress
          && (!pinnedMachineId || sessionRole === 'owner')
          ? SessionSendMessageInputSchema.safeParse(admittedInput) : undefined;
        const usesAccountPending = send?.success && 'message' in send.data && supportsAccountPendingForCliSessionInput({
          ...send.data, request, cliSession: { role: sessionRole, pairedTerminal: machineCliSignIn || ordinary },
        });
        if (usesAccountPending && !pinnedMachineId) {
          // Home Pending admits the Account and exact Session placement before accepting input.
          return { context: { ...context, accountPendingSessionId: transport.sessionId } };
        }
        // Session Actions enter their owning daemon. Protected message input
        // retains publisher custody; plain human sends retain HTTP Pending admission.
        requiresSessionDaemonAdmission = actionId !== 'session.message.send' || requiresMachineAdmissionForSessionInput({
          request,
          mode: transport.mode,
        });
        if (requiresSessionDaemonAdmission || usesAccountPending) {
          const requestedMachineId = usesAccountPending ? pinnedMachineId : params.machineId;
          const machineId = resolveSessionInputTargetMachineId({ rawSession: transport.rawSession,
            decryptedMetadata: tryDecryptSessionOwnerMetadataView({ credentials, rawSession: transport.rawSession,
              accountEncryptionMode: transport.accountEncryptionCurrentness.mode }),
            ...(requestedMachineId ? { targetMachineId: requestedMachineId } : {}),
          });
          if (isSessionMachineNotSharedV1({ role: sessionRole, machineId })) {
            return { context, invocation: createOneShotPatInvocation(async () => refuseSessionMachineNotSharedV1()) };
          }
          if (!machineId || selectedTarget && (selectedTarget.kind === 'machine'
            ? selectedTarget.machineId !== machineId : selectedTarget.sessionId !== transport.sessionId)) {
            return { context, invocation: createOneShotPatInvocation(async () => actionFailure('target_unavailable')) };
          }
          if (usesAccountPending) {
            // Keep the pin on the Pending write instead of relaying the person's send through the daemon.
            return { context: { ...context, accountPendingSessionId: transport.sessionId },
              preparedSessionInput: { ...readRecord(admittedInput), sessionId: transport.sessionId } };
          }
          if (!requireDaemonIngress && presentRequester && sessionRole === 'owner'
            && (isSessionCrewRowActionIdV1(actionId) || actionId === CREW_UPDATE_ACTION_ID_V1)) {
            // The signed-in owner edits saved Crew metadata in this process.
            return { context, preparedSessionInput: { ...readRecord(admittedInput), sessionId: transport.sessionId } };
          }
          if (machineCliSignIn && !requireDaemonIngress && context.authority !== 'account_automation'
            && sessionRole === 'owner'
            && (actionId === 'session.role.set' || ((actionId === 'session.model.set' || actionId === 'session.permission_mode.set') && transport.mode === 'e2ee') || (actionId === 'session.stop'
              && readRecord(admittedInput)?.stopIntent !== 'lifecycle_control'))) {
            // Keep the person's intent with the requester-side Session writer. The
            // terminal-authenticated Home Action relay carries automation authority.
            // Another person's computer can't open an encrypted person's model or permission mode choice.
            return { context };
          }
          sessionDispatch = {
            sessionId: transport.sessionId,
            machineId,
            active: transport.rawSession.active !== false,
          };
          // The resolved id must also reach receiver reconciliation and the
          // Action owner; routing a prefix while retaining it as an operand
          // would disagree with the exact Session target at the destination.
          if (transport.sessionId !== sessionTarget && readRecord(admittedInput)?.sessionId === sessionTarget) {
            admittedInput = { ...readRecord(admittedInput), sessionId: transport.sessionId };
          }
        }
      }
      let workspaceMachineId: string | undefined;
      const workspaceHomeId = context.serverIdentityId ?? params.serverIdentityId;
      const workspace = originalCliCaller ? readSourceWorkspaceSelector(actionId, admittedInput, workspaceHomeId ?? approvalServerId) : undefined;
      if (workspace !== undefined) {
        if (!workspace) return { context, invocation: createOneShotPatInvocation(async () => actionFailure('invalid_parameters')) };
        const signal = combineInvocationSignals(invocationSignal, context.signal);
        const source = await resolveAccountWorkspaceMachine({ credentials, workspace, serverId: approvalServerId,
          ...(workspaceHomeId ? { serverIdentityId: workspaceHomeId } : {}),
          serverApiUrl: resolveActionServerApiUrl(), ...(signal ? { signal } : {}) });
        if (!source.ok) return { context, invocation: createOneShotPatInvocation(async () => actionResolutionFailure(source)) };
        const captured = context.externalActionTarget;
        if (params.machineId && params.machineId !== source.machineId
          || captured && (captured.kind !== 'machine' || captured.machineId !== source.machineId)) {
          return { context, invocation: createOneShotPatInvocation(async () => actionFailure('target_unavailable')) };
        }
        workspaceMachineId = source.machineId;
      }
      // A semantic Machine selector needs the same admitted delivery as an
      // outer CLI selector, even for Machine-placed friendly commands.
      const needsDaemonIngress = Boolean(exactRestartMachineId) || managedMachineDaemonIngress || Boolean(boundWorkflowSession) || requiresSessionDaemonAdmission
        || selectedOriginalMachine?.kind === 'ready' || workspaceMachineId !== undefined && allowsDaemonIngress || liveResultCustody || requireDaemonIngress || declaredDaemonIngress;
      const usesDaemonIngress = needsDaemonIngress || params.externalActionClient && allowsDaemonIngress;
      const daemonTargetServerId = fixedServerId ?? approvalServerId;
      const probedDaemonTarget = usesDaemonIngress && originalCliCaller
        ? consumeInitialLiveDaemonTargetProbe(daemonTargetServerId)
        : null;
      const originalDaemonTarget = usesDaemonIngress && originalCliCaller
        ? (probedDaemonTarget
          ? probedDaemonTarget.target
          : await (await import('@/daemon/multiDaemon')).resolveLiveDaemonControlTargetForServer(
            daemonTargetServerId,
          ).catch(() => null))
        : undefined;
      const ownDaemon = originalDaemonTarget?.accountId
        && originalDaemonTarget.accountId === readAccountIdFromToken(credentials.token);
      const originalContext = context;
      const originalMachineSetup = actionId === 'machines.setup.apply' && originalCliCaller
        ? MachineSetupApplyInputV1Schema.safeParse(input) : null;
      if (originalMachineSetup && (!originalMachineSetup.success
        || originalMachineSetup.data.homeId !== context.serverIdentityId)) return { context: originalContext,
          invocation: createOneShotPatInvocation(async () => actionFailure('target_unavailable')) };
      const liveResultMachineId = liveResultCustody && originalCliCaller
        && hasStoredSessionCredentialProvenance(credentials) && !ownDaemon
        && !params.machineId && !context.externalActionTarget && !workspaceMachineId
        && selectedOriginalMachine?.kind !== 'ready'
        ? await resolveCurrentAccountAdministrationMachine({ token: credentials.token,
          serverHttpBaseUrl: resolveActionServerApiUrl(),
          signal: combineInvocationSignals(invocationSignal, context.signal) }) : null;
      const originalMachineTarget = workspaceMachineId !== undefined || sessionDispatch !== null || selectedOriginalMachine?.kind === 'ready' || (context.externalActionTarget
        ? context.externalActionTarget.kind === 'machine' : Boolean(params.machineId || liveResultMachineId));
      const ownManagedNativeIngress = (ordinary || machineCliSignIn) && managedMachineDaemonIngress && executionPlacement === 'account'
        && !controlControllerTarget && !originalMachineTarget;
      if (ownManagedNativeIngress && !ownDaemon) return { context: originalContext,
          invocation: createOneShotPatInvocation(async () => ({ ok: false, errorCode: 'daemon_unavailable',
            error: 'No daemon is running for this Account and Home.', effectAttempted: false,
            details: { phase: 'managed_machine_daemon_ingress',
              remedy: 'Start a daemon using this CLI identity and Home, then retry.' } })) };
      if (originalCliCaller && hasStoredSessionCredentialProvenance(credentials) && executionPlacement === 'machine'
        && deploymentPreparationOperationForActionV1(spec.id) === 'create' && !ownDaemon && !originalMachineTarget) {
        const configuredTarget = await resolveConfiguredMachineTarget();
        const machineId = configuredTarget?.kind === 'machine' ? configuredTarget.machineId : undefined;
        return { context: originalContext, invocation: createOneShotPatInvocation(async () => ({
          ok: false, errorCode: 'daemon_unavailable', effectAttempted: false,
          error: `${machineId ? `Machine ${machineId}` : 'This CLI Machine'} has no running daemon for this Account and server. Select a running Machine with --machine-id <machineId>.`,
          ...(machineId ? { details: { machineId } } : {}),
        })) };
      }
      if (liveResultCustody && originalCliCaller && hasStoredSessionCredentialProvenance(credentials)
        && !ownDaemon && !originalMachineTarget) return { context: originalContext,
          invocation: createOneShotPatInvocation(async () => actionFailure('daemon_unavailable')) };
      const originalFiniteProjectAction = Object.hasOwn(PROJECT_FINITE_ACTION_RPC_METHODS_V1, actionId) && originalCliCaller;
      if (usesDaemonIngress && hasStoredSessionCredentialProvenance(credentials)
        && originalCliCaller && (!settingsAction || clientAction && (ownDaemon || originalMachineTarget))
        && (((ordinary || machineCliSignIn) && ownDaemon) || cliSessionCreation?.success || originalMachineTarget)
        && !mountedFilesystemCopy && !originalFiniteProjectAction) {
        const parsedSignedRootId = await parseSignedRootActionId(actionId);
        if (!parsedSignedRootId) return { context: originalContext,
          invocation: createOneShotPatInvocation(async () => actionFailure('unsupported')) };
        const parsedActionId = { success: true as const, data: parsedSignedRootId };
        const signal = combineInvocationSignals(invocationSignal, context?.signal);
        const executeApprovalAction = async (...args: Parameters<ReturnType<typeof CreateCliActionExecutor>['execute']>) => {
          // A fresh deciding-person invocation owns its Account custody. Bootstrap
          // before the lazy executor captures it, as ordinary CLI execution does.
          if (!params.actionsSettingsProvider && !args[2]?.externalActionExecutionAuthorization) {
            await ensureCliActionPolicySettings(credentials, resolveActionServerApiUrl());
          }
          return (await resolveExecutor(credentials)).execute(...args);
        };
        // A deployment read is minted for the Machine its admission names, wherever this CLI runs.
        const readReceiverMachineId = readDeploymentReadReceiverMachineId(actionId, admittedInput);
        let target = (exactRestartMachineId ? { kind: 'machine' as const, machineId: exactRestartMachineId } : undefined)
          ?? context.externalActionTarget
          ?? (readReceiverMachineId ? { kind: 'machine' as const, machineId: readReceiverMachineId } : undefined)
          ?? (params.machineId ? { kind: 'machine' as const, machineId: params.machineId } : undefined)
          ?? (liveResultMachineId ? { kind: 'machine' as const, machineId: liveResultMachineId } : undefined)
          ?? (selectedOriginalMachine?.kind === 'ready'
            ? { kind: 'machine' as const, machineId: selectedOriginalMachine.machineId } : undefined)
          ?? (workspaceMachineId ? { kind: 'machine' as const, machineId: workspaceMachineId } : undefined);
        if (sessionDispatch) {
          // Message input uses its live publisher or the Machine enqueue/resume
          // path. Retained Session effects bind the exact Session before signing.
          target = reconciliation.kind === 'ready' && (reconciliation.sessionPlacementFromTarget
            || spec.originalExecution?.nativePurpose === 'session_board_write'
            || isPersonSignedSessionControlActionIdV1(actionId)
            || readSignedSessionActionRpcV1(actionId) !== undefined)
            ? { kind: 'session', sessionId: sessionDispatch.sessionId }
            : actionId === 'session.message.send' ? resolveProtectedSessionInputActionTarget(sessionDispatch)
              : { kind: 'machine', machineId: sessionDispatch.machineId };
        }
        if (originalMachineSetup?.success) {
          if (target && (target.kind !== 'machine' || target.machineId !== originalMachineSetup.data.machineId)) return { context: originalContext,
            invocation: createOneShotPatInvocation(async () => actionFailure('target_unavailable')) };
          target ??= { kind: 'machine', machineId: originalMachineSetup.data.machineId };
        }
        const daemonControlTarget = originalDaemonTarget;
        const needsMachineProof = !target && !ownManagedNativeIngress
          && requiresOriginalAccountMachineActionProof(parsedActionId.data, admittedInput, context, executionPlacement);
        if (needsMachineProof && ownDaemon && daemonControlTarget?.machineId) {
          target = { kind: 'machine', machineId: daemonControlTarget.machineId };
        }
        if (needsMachineProof && !target && !ownDaemon) {
          const inputRecord = readRecord(admittedInput);
          const explicitControllerMachineId = readNonEmptyString(inputRecord?.controllerMachineId);
          const targetPluginId = readNonEmptyString(readRecord(inputRecord?.target)?.pluginId)
            ?? readNonEmptyString(readRecord(inputRecord?.action)?.pluginId)
            ?? (typeof inputRecord?.actionId === 'string' ? parseQualifiedPluginActionId(inputRecord.actionId)?.pluginId : undefined);
          const resolvedMachineId = explicitControllerMachineId ?? await resolveCurrentAccountAdministrationMachine({
            token: credentials.token,
            serverHttpBaseUrl: resolveActionServerApiUrl(),
            ...(targetPluginId ? { requiredPluginId: targetPluginId } : {}),
            signal: combineInvocationSignals(invocationSignal, context.signal),
          });
          if (!resolvedMachineId) {
            return { context: originalContext, invocation: createOneShotPatInvocation(async () => actionFailure('target_unavailable')) };
          }
          target = { kind: 'machine', machineId: resolvedMachineId };
        }
        // Untargeted Account Actions can use their authenticated Home executor before this CLI has a daemon.
        if (!target && !daemonControlTarget && !needsDaemonIngress && !needsMachineProof
          && executionPlacement === 'account' && !spec.machineRuntimeDemandForInput) return { context };
        return { context: originalContext, invocation: createOneShotPatInvocation(async () => {
          // Preparation captured the credential used by every receiving call.
          if (signal?.aborted) return actionFailure('cancelled');
          if (sessionDispatch && target?.kind === 'session') {
            try {
              const result = await dispatchOriginalAccountAction({ actionId: parsedActionId.data,
                input: admittedInput,
                requestId: context.actionRequestId ?? randomUUID(), target, credentials,
                // Message input keeps the custody its Session already holds on the host.
                ...((ordinary || machineCliSignIn) && (spec.originalExecution?.sessionReceiver === 'linked_source_machine'
                  || spec.originalExecution?.machineAdmission === 'requester_own_work' && actionId !== 'session.message.send')
                  ? { sessionMachineId: sessionDispatch.machineId } : {}),
                serverHttpBaseUrl: resolveActionServerApiUrl(), serverIdentityId: context.serverIdentityId,
                ...(originalContext.authority ? { authority: originalContext.authority } : {}),
                ...(signal ? { signal } : {}) });
              return actionId === SESSION_ROLLBACK_ACTION_ID_V1 ? await consumeDeferredCliApprovalResult(result, {
                onApprovalRequested: params.onApprovalRequested,
                token: credentials.token, serverHttpBaseUrl: resolveActionServerApiUrl(), execute: executeApprovalAction,
                context: signal ? { ...context, signal } : context,
              }) : result;
            } catch (error) {
              return projectRoutingDispatchException(actionId, error, signal);
            }
          }
          const providerHomeId = context.serverIdentityId;
          const providerMachineId = target?.kind === 'machine' ? target.machineId : undefined;
          const providerAccountId = presentRequester && providerHomeId && providerMachineId && isProviderActionIdV1(parsedActionId.data)
            ? readAccountIdFromToken(credentials.token) : undefined;
          const consumeMachineApproval = (result: ActionExecuteResult, requestId: string) => consumeDeferredCliApprovalResult(result, {
            onApprovalRequested: params.onApprovalRequested,
            token: credentials.token, serverHttpBaseUrl: resolveActionServerApiUrl(), execute: executeApprovalAction,
            context: signal ? { ...context, signal } : context,
            ...(providerAccountId && providerHomeId && providerMachineId ? {
              // Return the Account's exact private outcome to its originating request. The public receipt stays projected.
              readRecordedExecution: async (artifactId: string, receiptSignal: AbortSignal) =>
                await (await resolveExecutor(credentials, undefined, { serverIdentityId: providerHomeId })).observeRecordedApprovalExecution({
                  artifactId, signal: receiptSignal,
                  terminalReceipt: true, expectedOrigin: { actionId: parsedActionId.data, requestId, accountId: providerAccountId,
                    serverIdentityId: providerHomeId, machineId: providerMachineId } }),
            } : {}),
          });
          if (target?.kind === 'machine') {
            // Home's API URL need not be the daemon's control URL. Preserve
            // the fixed-Home publication's own Account/Machine offline dispatcher.
            const { resolveLiveDaemonExternalActionEndpoint } = await import('@/daemon/multiDaemon');
            const localEndpoint = await resolveLiveDaemonExternalActionEndpoint(resolveActionServerApiUrl()).catch(() => null);
            const accountId = readAccountIdFromToken(credentials.token);
            const localPublication = daemonControlTarget ?? localEndpoint;
            const ownLocal = (ordinary || machineCliSignIn) && accountId && localPublication?.machineId === target.machineId
              && localPublication.accountId === accountId;
            const machineProofRequired = requiresOriginalAccountMachineActionProof(parsedActionId.data, admittedInput, context, executionPlacement, target);
            if (!ownLocal || machineProofRequired) {
              try {
                const settlesChoicesHere = spec.originalExecution?.requesterCredentials === 'none';
                if (machineProofRequired && !settlesChoicesHere) {
                  if (!params.actionsSettingsProvider) await ensureCliActionPolicySettings(credentials, resolveActionServerApiUrl());
                  const policy = params.actionsSettingsProvider ?? createActionSettingsProvider({
                    scopeKey: resolveAccountSettingsScopeKeyForToken(credentials.token),
                  });
                  const settings = policy.getActionsSettings();
                  if (!isActionEnabledByActionsSettings(parsedActionId.data, settings, { surface: 'cli', placement: context.placement ?? null })) {
                    return actionFailure('action_disabled');
                  }
                  const { isUnpreservableOriginalCliApproval } = await import('./createCliActionExecutorHarness');
                  if (isUnpreservableOriginalCliApproval(parsedActionId.data, admittedInput, originalContext, settings, policy)) {
                    return actionFailure('approval_context_unavailable');
                  }
                }
                const requestId = context.actionRequestId ?? randomUUID();
                const requesterTarget = target;
                const requesterContext = { ...originalContext, actionRequestId: requestId,
                  sessionCreationDefaults: context.sessionCreationDefaults, actionCaller: { kind: 'host' as const },
                  surface: 'cli' as const, authority: originalContext.authority ?? resolveInvocationAuthority({ credential: 'terminal', surface: 'cli' }),
                  externalActionTarget: requesterTarget, ...(signal ? { signal } : {}) };
                // The executor sent this step here after its parent admitted it; executing it again would only return here.
                const admittedChild = settlesChoicesHere
                  && readHostReviewedChildOperationV1(requesterContext, parsedActionId.data, admittedInput) !== null;
                if (admittedChild) {
                  const delivered = await routeHostChildAction(credentials)({ actionId: parsedActionId.data, input: admittedInput,
                    context: requesterContext, admittedTerminalMachineEffect: true });
                  if (delivered) return delivered;
                } else if (settlesChoicesHere) {
                  if (!params.actionsSettingsProvider) await ensureCliActionPolicySettings(credentials, resolveActionServerApiUrl());
                  return await (await resolveExecutor(credentials, undefined, context)).execute(parsedActionId.data, admittedInput, requesterContext);
                }
                const projectRequesterInvocation = (requester: ActionExecutorContext) => accountId ? projectExternalActionRequesterInvocationV1({
                  actionId: parsedActionId.data,
                  account: { accountId, serverId: approvalServerId,
                    ...(context.serverIdentityId ? { serverIdentityId: context.serverIdentityId } : {}) },
                  context: requester,
                  target: requesterTarget, authentication: { kind: provenance?.provenance.kind === 'terminal' ? 'terminal' : 'account' },
                }) : null;
                const requesterPresenter = params.onApprovalRequested;
                const observesRequesterApproval = Boolean(requesterPresenter && accountId && context.serverIdentityId);
                const run = (invocation: NonNullable<ReturnType<typeof projectRequesterInvocation>>, input: unknown,
                  requestSignal?: AbortSignal) => dispatchOriginalAccountAction({ actionId: parsedActionId.data, input,
                  requestId, target: requesterTarget, credentials,
                  serverHttpBaseUrl: resolveActionServerApiUrl(), serverIdentityId: context.serverIdentityId,
                  invocation,
                  ...(parsedActionId.data === SESSION_SPAWN_NEW_ACTION_ID_V1 ? {
                    ...(context.resumeActionRequest ? { resumeActionRequest: true as const } : {}),
                    runRestrictedSpawnWithBeforeActions: async () => {
                      const executor = await resolveExecutor(credentials, undefined, context);
                      return await executor.execute(SESSION_SPAWN_NEW_ACTION_ID_V1, admittedInput, {
                        ...context, actionRequestId: requestId, externalActionTarget: requesterTarget,
                        ...(requestSignal ? { signal: requestSignal } : {}),
                      });
                    },
                  } : {}),
                  ...(parsedActionId.data === SESSION_MESSAGE_SEND_ACTION_ID_V1 && accountId && requesterPresenter?.presentPendingChild ? {
                    observeManagedWake: (managedWake, deliver) => executeOriginalAccountCliApprovalRequest({
                      actionId: SESSION_MESSAGE_SEND_ACTION_ID_V1, requestId, target: requesterTarget,
                      accountId, homeId: managedWake.homeId, managedWake, token: credentials.token,
                      serverHttpBaseUrl: resolveActionServerApiUrl(), onApprovalRequested: requesterPresenter,
                      execute: executeApprovalAction, context: requestSignal ? { ...context, signal: requestSignal } : context,
                      run: deliver,
                    }),
                  } : {}),
                  ...(parsedActionId.data === MANAGED_EXEC_ACTION_ID_V1 && accountId && requesterPresenter ? {
                    reviewManagedExecOnRequester: async deliver => {
                      if (!params.actionsSettingsProvider) await ensureCliActionPolicySettings(credentials, resolveActionServerApiUrl());
                      const signal = requestSignal ?? new AbortController().signal;
                      const { createCliActionExecutor } = await import('./createCliActionExecutor');
                      const executor = createExecutor(createCliActionExecutor, credentials, signal, transcriptFollowLeaseRegistry, undefined, context.serverIdentityId,
                        readInputTypeOptions(credentials), { actionId: MANAGED_EXEC_ACTION_ID_V1, signal }, undefined, undefined,
                        { onApprovalRequested: observesRequesterApproval ? undefined : requesterPresenter,
                          managedMachineAction: async request => {
                            if (request.actionId === MANAGED_GET_ACTION_ID_V1) {
                              const target = ManagedResourceTargetV1Schema.parse(request.input);
                              return await readManagedMachineRead({ ...target, credentials,
                                serverHttpBaseUrl: resolveActionServerApiUrl(), signal: request.signal ?? signal });
                            }
                            if (request.actionId !== MANAGED_EXEC_ACTION_ID_V1) return actionFailure('admission_unavailable');
                            // Without a question the typed command itself is the yes that the other computer checks.
                            const answered = request.context.presentUserApproval ? request.context
                              : bindPresentUserActionConfirmationV1(request.actionId, request.input, { ...request.context,
                                runtimeAccountId: accountId, serverIdentityId: context.serverIdentityId, actionRequestId: requestId, externalActionTarget: requesterTarget });
                            const reviewed = projectExternalActionRequesterInvocationV1({ actionId: request.actionId, context: answered,
                              account: { accountId, serverId: approvalServerId, serverIdentityId: context.serverIdentityId },
                              target: requesterTarget, authentication: { kind: provenance?.provenance.kind === 'terminal' ? 'terminal' : 'account' } });
                            if (!reviewed?.presentUserConfirmation) return actionFailure('approval_context_unavailable');
                            const result = await deliver(reviewed, request.signal ?? signal);
                            return result.ok ? result.result : result;
                          },
                        });
                      return await executor.execute(MANAGED_EXEC_ACTION_ID_V1, admittedInput,
                        { ...originalContext, actionRequestId: requestId, externalActionTarget: requesterTarget, signal });
                    },
                  } : {}),
                  // Accepted legacy publications omit Account identity. Keep their
                  // incumbent own-target bridge while Home still admits foreign work.
                  ...(ordinary && localPublication && !localPublication.accountId ? { foreignTargetOnly: true as const } : {}),
                  ...(originalContext.authority ? { authority: originalContext.authority } : {}),
                  ...(requestSignal ? { signal: requestSignal } : {}) });
                if (parsedActionId.data === WORKFLOW_RUN_START_ACTION_ID_V1 && originalCliCaller && !ownLocal
                  && accountId && (ordinary || machineCliSignIn) && requesterContext.authority === 'present_user'
                  && !originalContext.presentUserApproval && !originalContext.presentUserConfirmation) {
                  const access = await createAccountServerActionDeps({ credentials, token: credentials.token,
                    serverId: approvalServerId, serverHttpBaseUrl: resolveActionServerApiUrl(),
                  }).machineAccessAction!({ actionId: 'machines.access.grants.list',
                    input: { serverId: approvalServerId, machineId: requesterTarget.machineId, includeAccessClass: true },
                    context: requesterContext, ...(signal ? { signal } : {}) });
                  const accessFailure = readActionFailureEnvelope(access);
                  if (accessFailure) return accessFailure;
                  const selected = MachineAccessGrantsListResultV1Schema.safeParse(access);
                  if (!selected.success || 'kind' in selected.data || selected.data.machineId !== requesterTarget.machineId) {
                    return actionFailure('target_unavailable');
                  }
                  const { access: machineAccess, custodian } = selected.data;
                  if (custodian.accountId !== accountId) {
                    if (machineAccess.accessState !== 'ready') {
                      return actionFailure(machineAccess.accessState === 'key_pending' ? 'session_data_key_unavailable' : 'permission_denied');
                    }
                    const effectiveAccessClass = machineAccess.effectiveAccessClass;
                    await requireMachineRequesterCustodyAccessV1({ requesterAccountId: accountId,
                      machine: { access: machineAccess, accessClass: effectiveAccessClass },
                      accountEncryptionMode: async () => {
                        const mode = await runWithServerHttpBaseUrl(resolveActionServerApiUrl(), () =>
                          new ConnectedServiceCredentialHttpClient(credentials).getAccountEncryptionMode({
                            signal: context.signal, throwOnTransportError: true,
                          }));
                        if (mode === 'unknown') throw createActionExecuteFailureError(actionFailure('content_unavailable'));
                        return mode;
                      },
                    });
                    if (!params.actionsSettingsProvider) await ensureCliActionPolicySettings(credentials, resolveActionServerApiUrl());
                    const disclosure = { ...projectRequesterSessionCredentialDisclosure({ disposition: 'ordinary_requester',
                      accountId, custodian, machineId: requesterTarget.machineId, effectiveAccessClass }), effectiveAccessClass };
                    const { createCliActionExecutor } = await import('./createCliActionExecutor');
                    const executor = createExecutor(createCliActionExecutor, credentials, signal, transcriptFollowLeaseRegistry,
                      undefined, context.serverIdentityId, readInputTypeOptions(credentials), undefined, undefined, undefined, undefined,
                      false, undefined, {
                        disclosure,
                        execute: async ({ input, context: reviewed }) => {
                          const invocation = projectRequesterInvocation(reviewed);
                          if (!invocation?.presentUserConfirmation) return actionFailure('approval_context_unavailable');
                          return await consumeMachineApproval(await run(invocation, input, reviewed.signal ?? signal), requestId);
                        },
                      });
                    return await executor.execute(WORKFLOW_RUN_START_ACTION_ID_V1, admittedInput, {
                      ...requesterContext, requesterReviewRequired: true, runtimeAccountId: accountId,
                    });
                  }
                }
                const invocation = projectRequesterInvocation(requesterContext);
                if (!invocation) return actionFailure('admission_unavailable');
                const dispatch = (requestSignal?: AbortSignal) => run(invocation, admittedInput, requestSignal);
                // Deferred proposals return immediately and are consumed below;
                // only action.invoke (dynamic plugin custody/child ops), live-only custody, or explicit blocking flow
                // can hold the initial HTTP invocation open for a live Ask.
                const canHoldForLiveApproval = parsedActionId.data === ACTION_INVOKE_ACTION_ID_V1
                  || spec.approvalInputCustody === 'live_only'
                  || spec.approvalResultCustody === 'live_only'
                  || spec.approval?.flow === 'blocking';
                const requester = params.onApprovalRequested && accountId && context.serverIdentityId && canHoldForLiveApproval
                  ? await executeOriginalAccountCliApprovalRequest({ actionId: parsedActionId.data, input: admittedInput, requestId,
                    target: requesterTarget, accountId, homeId: context.serverIdentityId,
                    token: credentials.token, serverHttpBaseUrl: resolveActionServerApiUrl(),
                    onApprovalRequested: params.onApprovalRequested,
                    execute: executeApprovalAction,
                    context: signal ? { ...context, signal } : context, run: dispatch })
                  : await dispatch(signal);
                const settled = requester && await consumeMachineApproval(requester, requestId);
                if (settled?.ok && parsedActionId.data === 'providers.connections.enabled.set') {
                  const [{ saveReturnedProviderMachineGrantV1 }, { parseProviderActionRequestV1 }, { createCliAccountProviderActionExecuteV1 }] = await Promise.all([
                    import('@happier-dev/protocol/providers/executeProviderActionV1'), import('@happier-dev/protocol/providers/providerActionsV1'),
                    import('@/providers/connections/accountActions')]);
                  // The guest approved this Machine, so a grant it returns for any other one is refused.
                  return await saveReturnedProviderMachineGrantV1(parseProviderActionRequestV1(parsedActionId.data,
                    { ...readRecord(admittedInput), machineId: requesterTarget.machineId }), settled.result, requesterContext,
                  createCliAccountProviderActionExecuteV1({ credentials, serverHttpBaseUrl: resolveActionServerApiUrl() }));
                }
                if (settled) return settled;
              } catch (error) {
                return projectRoutingDispatchException(actionId, error, signal);
              }
            }
          }
          if (fixedServerId && !daemonControlTarget) return actionFailure('daemon_unavailable');
          const requestId = context.actionRequestId ?? randomUUID();
          return await executeLiveDaemonSignedRootAction({
            actionId: parsedActionId.data,
            input: admittedInput,
            ...(target ? { target } : {}),
            requestId,
            ...(daemonControlTarget ? { daemonControlTarget } : {}),
            liveResultCustody,
            ...(machineCliSignIn && context.authority === 'account_automation'
              ? { authorityCeiling: 'account_automation' as const }
              : {}),
            ...(params.onApprovalRequested ? { onApprovalRequested: params.onApprovalRequested } : {}),
            executeApprovalAction,
            consumeDeferredApproval: consumeMachineApproval,
            context: { ...context, actionRequestId: requestId, ...(signal ? { signal } : {}) },
            ...(signal ? { signal } : {}),
          });
        }) };
      }
      return { context: originalContext, invocation: null, preparedSessionInput };
    };
    const prepareOriginalCliActionInvocation = async (actionId: string, input: unknown,
      context: ActionExecutorContext, credentials: StoredCredentials, requireDaemonIngress = false) => {
      // Asked for as a Run's Action, a new Review round takes the way of the Review Action it stands for.
      const reviewRun = isOriginalCliActionContext(context) && projectReviewNewRoundRunInvocationV1(actionId, input, context);
      const prepared = reviewRun
        ? { ...await prepareOriginalCliActionInvocationCore(reviewRun.actionId, reviewRun.input, context, credentials, requireDaemonIngress), preparedSessionInput: undefined }
        : await prepareOriginalCliActionInvocationCore(actionId, input, context, credentials, requireDaemonIngress);
      if (!prepared.invocation || !credentials.encryption
        || prepared.context.externalActionExecutionAuthorization || prepared.context.externalActionCredential) {
        return prepared;
      }
      const inner = prepared.invocation;
      return {
        ...prepared,
        invocation: createOneShotPatInvocation(async () => {
          const executed = await inner.run();
          if (!executed.ok || !isDeploymentTransportActionIdV1(actionId)) return executed;
          try {
            const { withDeploymentEnvironmentRecipientDeliveryV1 } = await import('@happier-dev/deployments');
            await withDeploymentEnvironmentRecipientDeliveryV1(
              async () => executed.result as never,
              () => {
                const serverHttpBaseUrl = resolveActionServerApiUrl();
                const serverIdentityId = prepared.context.serverIdentityId ?? params.serverIdentityId;
                const { deploymentAction } = createCliDeploymentActionDeps({
                  serverHttpBaseUrl,
                  admitAccount: async serverId => (serverIdentityId && serverId === serverIdentityId)
                    || await isServerProfileHomeIdentity(approvalServerId, serverId)
                    ? null : actionFailure('server_scope_mismatch'),
                  resolveRequestHeaders: () => ({
                    ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
                    Authorization: `Bearer ${credentials.token}`,
                  }),
                  dispatchReceipt: async () => actionFailure('deployment_executor_unavailable'),
                });
                return {
                  deploymentAction: deploymentAction!,
                  readDefaults: async () => actionFailure('unsupported_action'),
                  prepareArtifactRecipients: async (artifactIds: readonly string[], prepareContext: ActionExecutorContext) => {
                    const { createCredentialedAccountArtifactStore } = await import('@/api/artifacts/accountArtifactStore');
                    const artifacts = createCredentialedAccountArtifactStore(credentials, {
                      ...(serverIdentityId ? { serverIdentityId } : {}),
                      ...(params.resolveServerFeaturesSnapshot ? { resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot } : {}),
                      ...(params.admittedAccountEncryptionMode !== undefined
                        ? { getAccountEncryptionMode: async () => params.admittedAccountEncryptionMode! } : {}),
                    });
                    return runWithServerHttpBaseUrl(serverHttpBaseUrl, () => artifacts.prepareRecipients(artifactIds, prepareContext.signal));
                  },
                };
              },
            )(actionId, input as never, prepared.context);
          } catch {
            // Committed remote mutation stands; best-effort recipient key delivery never fails it.
          }
          return executed;
        }),
      };
    };
    const selectReader = async (rawContext: ActionExecutorContext, actionId?: ActionId) => {
      const requester = readRequesterAccountActionContext(rawContext.externalActionExecutionAuthorization);
      const selected = requester?.credentials ?? await readCurrentCredentials();
      if (!selected) return null;
      const credentials = projectInstalledCredentialsForCall(selected, rawContext.externalActionExecutionAuthorization);
      const routing = await resolveInvocationRoutingContext(rawContext, credentials, actionId);
      const signal = combineInvocationSignals(invocationSignal, routing.context?.signal);
      const executor = requester
        ? createExecutor((await import('./createCliActionExecutor')).createCliActionExecutor,
          credentials, signal, transcriptFollowLeaseRegistry, undefined, routing.serverIdentityId)
        : await resolveExecutor(credentials, undefined, routing);
      return { executor, context: { ...routing.context, signal } };
    };
    return bindExecutorToActionServer({
      requestApprovalForAdmittedInvocation: async args => {
        const requester = readRequesterAccountActionContext(args.context.externalActionExecutionAuthorization);
        const credentials = requester?.credentials ?? await readCurrentCredentials();
        if (!credentials) return actionFailure('not_authenticated');
        const routing = await resolveInvocationRoutingContext(args.context, credentials, args.actionId);
        const signal = combineInvocationSignals(invocationSignal, routing.context?.signal);
        const executor = requester
          ? createExecutor((await import('./createCliActionExecutor')).createCliActionExecutor,
            credentials, signal, transcriptFollowLeaseRegistry, undefined, routing.serverIdentityId)
          : await resolveExecutor(credentials, undefined, routing);
        return await executor.requestApprovalForAdmittedInvocation({ ...args, context: { ...routing.context, signal } });
      },
      admitContributedSessionReadSet: async (declaration, input, rawContext) => {
        const reader = await selectReader(rawContext);
        return reader ? reader.executor.admitContributedSessionReadSet(declaration, input, reader.context) : actionFailure('not_authenticated');
      },
      readApprovalScope: async (actionId, input, rawContext) => {
        const reader = await selectReader(rawContext, actionId);
        return reader ? reader.executor.readApprovalScope(actionId, input, reader.context) : actionFailure('not_authenticated');
      },
      quoteBoardDigest: async (input, context, budget) => {
        const authorization = context.externalActionExecutionAuthorization;
        const requester = readRequesterAccountActionContext(authorization);
        const selected = requester?.credentials ?? await readCurrentCredentials();
        if (!selected) return actionFailure('not_authenticated');
        const credentials = projectInstalledCredentialsForCall(selected, authorization);
        const routing = await resolveInvocationRoutingContext(context, credentials);
        const signal = combineInvocationSignals(invocationSignal, routing.context?.signal);
        const executor = await resolveExecutor(credentials, undefined, routing, !requester && !params.readCredentials);
        const quote = executor.quoteBoardDigest;
        return quote ? await quote(input, { ...routing.context, ...(signal ? { signal } : {}) }, budget)
          : actionFailure('source_unavailable');
      },
      resolveReviewServices: async rawContext => {
        const authorization = rawContext?.externalActionExecutionAuthorization;
        const requester = readRequesterAccountActionContext(authorization);
        const selected = requester?.credentials ?? await readCurrentCredentials();
        if (!selected) return {};
        const credentials = projectInstalledCredentialsForCall(selected, authorization);
        const routing = await resolveInvocationRoutingContext(rawContext, credentials);
        const signal = combineInvocationSignals(invocationSignal, routing.context?.signal);
        const executor = await resolveExecutor(credentials, undefined, routing, !requester && !params.readCredentials);
        return await executor.resolveReviewServices?.(signal ? { ...routing.context, signal } : routing.context) ?? {};
      },
      observeRecordedApprovalExecution: async args => {
        // An admitted operation supplies its own retained currentness, which the
        // observer rechecks before every read. The invocation reader may have
        // ended with the request that admitted it; captured custody still has
        // to name the expected Account.
        const selection = selectApprovalReplayCredentials(params.credentials,
          await readCurrentCredentials() ?? (args.isCurrent ? params.credentials : null), args.expectedOrigin.accountId);
        if (!selection.ok) return selection;
        const { credentials } = selection;
        const executor = await resolveExecutor(credentials);
        const signal = combineInvocationSignals(invocationSignal, args.signal) ?? args.signal;
        return await executor.observeRecordedApprovalExecution({ ...args, signal });
      },
      prepare: async (...args) => {
        const listAccessFailure = resolveActionSessionListAccessFailure(args[0], args[2]);
        if (listAccessFailure) return { kind: 'settled' as const, result: listAccessFailure };
        const selection = args[0] === 'approval.request.decide'
          ? await readApprovalReplayCredentials(args[2]?.runtimeAccountId) : null;
        if (selection && !selection.ok) return { kind: 'settled' as const, result: selection };
        const [actionId, input, rawContext, options] = args;
        const verificationSuggestion = matchesAdmittedReviewVerificationSuggestion(rawContext?.reviewVerification, actionId, input);
        const verifierRequester = verificationSuggestion ? readWorkflowReviewVerifierRequester(rawContext) : undefined;
        if (verificationSuggestion && !verifierRequester) {
          return { kind: 'settled' as const, result: actionFailure('review_comment_account_custody_denied') };
        }
        const selected = verifierRequester?.credentials ?? (selection?.ok ? selection.credentials : await readCurrentCredentials());
        if (!selected) {
          return {
            kind: 'settled' as const,
            result: { ok: false as const, errorCode: 'not_authenticated', error: 'not_authenticated' },
          };
        }
        const credentials = projectInstalledCredentialsForCall(selected, rawContext?.externalActionExecutionAuthorization);
        const credentialRefusal = readRequesterActionCredentialRefusal(credentials, actionId, input,
          rawContext?.externalActionExecutionAuthorization);
        if (credentialRefusal) return { kind: 'settled' as const, result: credentialRefusal };
        if (rawContext?.signal?.aborted || invocationSignal?.aborted) {
          return { kind: 'settled' as const, result: actionFailure('cancelled') };
        }
        if (params.providerPreparedSavedSecret && shouldUsePatPublicActionTransport(credentials, rawContext)) {
          // The public relay admits serialized operands, not this invocation's
          // private prompted material. Never turn its reference into a detached write.
          return { kind: 'settled' as const, result: actionFailure('private_action_preparation_transport_unsupported') };
        }
        const preferenceFailure = await originationPreferenceFailure(actionId, credentials, rawContext);
        if (preferenceFailure) return { kind: 'settled' as const, result: preferenceFailure };
        if (shouldUsePatPublicActionTransport(credentials, rawContext)) {
          const plan = await resolvePatActionTransportPlan({
            actionId,
            input,
            context: rawContext,
            credentials,
            ...(params.machineId !== undefined ? { machineId: params.machineId } : {}),
            ...(invocationSignal ? { invocationSignal } : {}),
            serverId: approvalServerId,
            ...(params.serverIdentityId ? { serverIdentityId: params.serverIdentityId } : {}),
            serverApiUrl: resolveActionServerApiUrl(),
            allowConfiguredMachineTarget: fixedServerId === null,
          });
          if (plan.kind === 'settled') {
            return { kind: 'settled' as const, result: plan.result };
          }
          return {
            kind: 'ready' as const,
            invocation: createOneShotPatInvocation(async () => await executePatPublicActionPlan({
              actionId,
              credentials,
              plan,
              context: rawContext,
              ...(invocationSignal ? { invocationSignal } : {}),
              serverApiUrl: resolveActionServerApiUrl(),
            })),
          };
        }
        const routing = await resolveInvocationRoutingContext(rawContext, credentials, actionId);
        const signal = combineInvocationSignals(invocationSignal, routing.context?.signal);
        let context = signal ? { ...routing.context, signal } : routing.context;
        const prepared = await prepareOriginalCliActionInvocation(actionId, input, context, credentials);
        if (prepared.invocation) return { kind: 'ready' as const, invocation: prepared.invocation };
        context = prepared.context;
        // An explicitly supplied policy provider is already the admitted
        // principal's policy authority. Do not widen it by bootstrapping
        // ambient Account settings before execution.
        if (
          !verifierRequester && !params.actionsSettingsProvider
          && !context?.externalActionExecutionAuthorization
          && actionId !== 'machines.managed.acquire'
        ) {
          await measureActionStartPhaseV1(context, 'account_settings',
            () => runTracedExternalActionInnerStage('cli.account_settings',
              () => ensureCliActionPolicySettings(credentials, resolveActionServerApiUrl())));
        }
        const executor = await resolveExecutor(credentials, undefined, routing, undefined, false, verifierRequester);
        return await executor.prepare(actionId, prepared.preparedSessionInput ?? input, context, options);
      },
      execute: async (...args) => withApprovalActionTrace(args[0], () => timeApprovalPhase<ActionExecuteResult>('approval.execute', async () => {
        const listAccessFailure = resolveActionSessionListAccessFailure(args[0], args[2]);
        if (listAccessFailure) return listAccessFailure;
        const [actionId, input, rawContext] = args;
        if (rawContext?.signal?.aborted || invocationSignal?.aborted) return actionFailure('cancelled');
        const trace = <T>(stage: string, operation: () => T | Promise<T>) => rawContext?.actionRequestId
          ? runTracedExternalActionStage(actionId, rawContext.actionRequestId, stage, operation)
          : runTracedExternalActionInnerStage(stage, operation);
        const selection = actionId === 'approval.request.decide'
          ? await trace('cli.credentials', () => readApprovalReplayCredentials(rawContext?.runtimeAccountId)) : null;
        if (selection && !selection.ok) return selection;
        const verificationSuggestion = matchesAdmittedReviewVerificationSuggestion(rawContext?.reviewVerification, actionId, input);
        const verifierRequester = verificationSuggestion ? readWorkflowReviewVerifierRequester(rawContext) : undefined;
        if (verificationSuggestion && !verifierRequester) return actionFailure('review_comment_account_custody_denied');
        const requesterProviderDescribe = actionId === PROVIDER_CONNECTION_DESCRIBE_ACTION_ID_V1
          && readExternalActionRequesterPolicy(actionId, rawContext)?.providerDescribe !== undefined;
        // Bind the live upload's existing Approval store and notification port
        // to the admitted Account, including on a Machine another Account owns.
        const uploadRequester = approvalLifetime && 'actionId' in approvalLifetime && 'signedInvocation' in approvalLifetime
          && approvalLifetime.signedInvocation === true && rawContext?.signal === approvalLifetime.signal
          ? readRequesterAccountActionContext(rawContext.externalActionExecutionAuthorization) : null;
        const usesInstalledAccount = !verifierRequester && !uploadRequester && !selection && (requesterProviderDescribe
          || (params.installedAccountActionSignal !== undefined && rawContext?.signal === params.installedAccountActionSignal));
        const current = verifierRequester || uploadRequester || selection?.ok || usesInstalledAccount ? null : await trace('cli.credentials', readCredentialSelection);
        if (current?.accountChanged) {
          return { ok: false, errorCode: 'provider_authorization_changed', error: 'requester_not_current' };
        }
        const selected = verifierRequester?.credentials ?? uploadRequester?.credentials
          ?? (usesInstalledAccount ? params.credentials : selection?.ok ? selection.credentials : current?.credentials);
        if (!selected) {
          return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
        }
        // Every reader below takes the keys this call was admitted with.
        const credentials = projectInstalledCredentialsForCall(selected, rawContext?.externalActionExecutionAuthorization);
        const credentialRefusal = readRequesterActionCredentialRefusal(credentials, actionId, input,
          rawContext?.externalActionExecutionAuthorization);
        if (credentialRefusal) return credentialRefusal;
        // A contributed child of another Account's Session root cannot run as this
        // executor's Account. Its requester's Session executor re-admits it under
        // that requester's own runtime and policy.
        const sessionRoot = rawContext?.externalActionExecutionAuthorization?.binding;
        const sessionChild = actionId === ACTION_INVOKE_ACTION_ID_V1 ? rawContext?.executeOrdinaryChildAction : undefined;
        if (sessionChild && sessionRoot && 'sessionActionOrigin' in sessionRoot && sessionRoot.sessionActionOrigin
          && sessionRoot.accountId !== readAccountIdFromToken(credentials.token)) {
          return await sessionChild(actionId, input, { actionRequestId: randomUUID(),
            ...(rawContext?.signal ? { signal: rawContext.signal } : {}),
            ...(rawContext?.externalActionTarget ? { externalActionTarget: rawContext.externalActionTarget } : {}) });
        }
        if (params.providerPreparedSavedSecret && shouldUsePatPublicActionTransport(credentials, rawContext)) {
          return actionFailure('private_action_preparation_transport_unsupported');
        }
        const preferenceFailure = await trace('cli.origination_preference', () => originationPreferenceFailure(actionId, credentials, rawContext));
        if (preferenceFailure) return preferenceFailure;
        if (shouldUsePatPublicActionTransport(credentials, rawContext)) {
          return await executePatPublicAction({
            actionId,
            input,
            context: rawContext,
            credentials,
            ...(params.machineId !== undefined ? { machineId: params.machineId } : {}),
            ...(invocationSignal ? { invocationSignal } : {}),
            serverId: approvalServerId,
            ...(params.serverIdentityId ? { serverIdentityId: params.serverIdentityId } : {}),
            serverApiUrl: resolveActionServerApiUrl(),
            allowConfiguredMachineTarget: fixedServerId === null,
          });
        }
        const routing = await trace('cli.approval_context', () => resolveInvocationRoutingContext(rawContext, credentials, actionId));
        const context = routing.context;
        const { context: originalContext, invocation, preparedSessionInput } = await trace('cli.original_invocation', () => prepareOriginalCliActionInvocation(actionId, input, context, credentials));
        if (invocation) {
          const result = await invocation.run();
          // That Machine runs the Session without this sign-in. What the CLI does itself, over the Home and the
          // Session's own channel, continues below; work declared for the Machine stays refused.
          // For a computer that is off, opening a Session continues too: it says so, by the computer's name.
          const opensOnOfflineMachine = !result.ok && actionId === SESSION_OPEN_ACTION_ID_V1
            && MachineAvailabilityDiagnosticV1Schema.safeParse(result.details).data?.reason === 'machine_offline';
          const spec = isActionRefusedWithoutRequesterSignInV1(result) || opensOnOfflineMachine ? await loadActionSpec(ActionIdSchema.parse(actionId)) : null;
          const machineAdmission = spec?.originalExecution?.machineAdmission;
          // An input's result is a Home read; that Machine adds nothing to it. A Resume waits at the Home.
          // What the running Session serves itself (a goal, a rewind and more) is asked of it. The Home decides each call by that method's own rule.
          const servedWithoutMachine = spec !== null && (spec.id === SESSION_INPUT_RESULT_GET_ACTION_ID_V1
            || spec.id === SESSION_OPEN_ACTION_ID_V1 || isSessionChannelActionV1(spec.id)
            // The person's own device starts a Review or hands off a task in their Session; only the Runs inside it are asked of that Machine.
            || startsRunsFromOwnDeviceV1(spec.id, input));
          if (spec?.executionPlacement !== 'session' || !servedWithoutMachine && (machineAdmission === 'requester_own_work'
            || machineAdmission === 'custodian_only' || spec.originalExecution?.accountRoot)) return result;
        }
        const signal = combineInvocationSignals(invocationSignal, context?.signal);
        let sessionMemoryEnabled: boolean | undefined;
        const catalogSessionId = readNonEmptyString(context?.defaultSessionId);
        if (params.pluginActionExecutionOwner === 'current_process' && context?.surface === 'agent'
          && catalogSessionId && isActionSpecReadActionIdV1(actionId)) {
          const localContext: RpcActionExecutorContext = context;
          if (typeof localContext.readAdmittedSessionMemoryEnabled === 'function' && !credentials.encryptionUnavailable
            && sameStoredCredentials(credentials, params.credentials)) {
            sessionMemoryEnabled = localContext.readAdmittedSessionMemoryEnabled(catalogSessionId, context.actionRequestId);
          }
          if (sessionMemoryEnabled === undefined) {
            const { createCliBoundSessionMetadataReader } = await import('./resolveCliActionCallerSession');
            const readMetadata = createCliBoundSessionMetadataReader({
              credentials, token: credentials.token, sessionId: catalogSessionId,
              ...resolveSessionMetadataCryptoFromCredentials(credentials),
              resolveTransportForSession: async (sessionId) => resolveSessionTransportContext({
                reason: 'session-action',
                credentials, idOrPrefix: sessionId,
                serverFeaturesSnapshot: await resolveServerFeaturesSnapshotForCredentials(credentials),
                ...(signal ? { signal } : {}),
              }),
            });
            const metadata = await readMetadata() ?? params.readHostedSessionMetadata?.(catalogSessionId);
            if (!metadata) return actionFailure(signal?.aborted ? 'cancelled' : 'target_unavailable');
            sessionMemoryEnabled = readSessionMemoryEnabledV1(metadata);
          }
          if (signal?.aborted) return actionFailure('cancelled');
        }
        if (
          !verifierRequester && !usesInstalledAccount
          && !params.actionsSettingsProvider
          && !context?.externalActionExecutionAuthorization
          && actionId !== 'machines.managed.acquire'
        ) {
          await measureActionStartPhaseV1(context, 'account_settings',
            () => runTracedExternalActionInnerStage('cli.account_settings',
              () => ensureCliActionPolicySettings(credentials, resolveActionServerApiUrl())));
        }
        const executorContext = {
          ...originalContext,
          ...(params.machineId && !originalContext?.executionRunTargetMachineId
            ? { executionRunTargetMachineId: params.machineId } : {}),
          ...(signal ? { signal } : {}),
        };
        const targetInput = preparedSessionInput ?? input;
        const executeWithFullExecutor = async () => {
          const executor = await timeApprovalPhase('approval.cli.credentialed_factory', () =>
            measureActionStartPhaseV1(originalContext, 'credentialed_factory',
              () => resolveExecutor(credentials, sessionMemoryEnabled, routing,
                usesInstalledAccount || !params.readCredentials, requesterProviderDescribe, verifierRequester)));
          return await executor.execute(actionId, targetInput, executorContext);
        };
        const scope = params.externalActionClient && !params.pluginActionExecutionOwner && !params.actionsSettingsProvider
          && originalContext && isOriginalCliActionContext(originalContext) && hasStoredSessionCredentialProvenance(credentials)
          ? readCliPluginActionDiscovery(originalContext.actionRequestId) : undefined;
        const placement = scope?.placement;
        if (scope && placement && (actionId === 'action.spec.get' || actionId === ACTION_INVOKE_ACTION_ID_V1)) {
          const reference = readPluginActionExecutionReference(actionId, targetInput);
          if (reference?.pluginId === placement.pluginId && reference.localId === placement.localId
            && placement.token === credentials.token && placement.serverHttpBaseUrl === approvalServerApiUrl
            && placement.lifetime === getActiveAccountSettingsSnapshotLifetimeToken()
            && (actionId === 'action.spec.get' || placement.machine)
            && placement.selection.kind === 'available' && placement.selection.manifest.contributes.actions.some(
              declaration => declaration.id === reference.localId && declaration.execution.target === 'daemon')) {
            if ((params.readCredentials && !sameStoredCredentials(credentials, await readCurrentCredentials()))
              || placement.lifetime !== getActiveAccountSettingsSnapshotLifetimeToken()) {
              return actionFailure('plugin_action_generation_retired');
            }
            if (actionId === ACTION_INVOKE_ACTION_ID_V1) delete scope.placement;
            // The scoped Account selection already directed this exact declaration to
            // the signed Machine placement owner. Its unresolved fallback still uses the
            // canonical executor, which is also the only path for Account effects.
            const provider = createActionSettingsProvider({ scopeKey: resolveAccountSettingsScopeKeyForToken(credentials.token) });
            const pluginExecutor = createDaemonPluginActionExecutor({
              base: { execute: executeWithFullExecutor },
              requestPluginActionExecution: createPluginActionRequestOwner(routeHostChildAction(credentials)),
            });
            return await timeApprovalPhase('approval.cli.execute', () => awaitCliActionResult(() =>
              pluginExecutor.execute(actionId, targetInput, {
                ...executorContext, surface: 'cli',
                authority: executorContext.authority === 'account_automation' ? 'account_automation'
                  : resolveInvocationAuthority({ credential: 'terminal', surface: 'cli' }),
                actionsSettings: provider.getActionsSettings(),
                sessionAgentSpawnPolicyV1: executorContext.sessionAgentSpawnPolicyV1 ?? provider.getAccountSettings?.()?.sessionAgentSpawnPolicyV1,
              }), signal));
          }
        }
        return await timeApprovalPhase('approval.cli.execute', executeWithFullExecutor);
      }), undefined, args[2]?.actionRequestId),
      continueConfidentialApprovalRequest: async (input, context) => {
        const selection = await readApprovalReplayCredentials(context?.runtimeAccountId);
        if (!selection.ok) return selection;
        const { credentials } = selection;
        const signal = combineInvocationSignals(invocationSignal, context?.signal);
        const routing = await resolveInvocationRoutingContext(
          // The receiver's bound or authenticated Home identity admits a private
          // claim; an invocation context cannot substitute another Home's stamp.
          { ...context, ...(signal ? { signal } : {}), serverIdentityId: params.serverIdentityId },
          credentials,
        );
        const executor = await resolveExecutor(credentials, undefined, routing);
        return await executor.continueConfidentialApprovalRequest(input, routing.context);
      },
      replayApprovedApprovalRequest: async (args, machineIngress) => withApprovalActionTrace('approval.request.decide', () => timeApprovalPhase('approval.replay', () => withScopedExternalActionAuthorizationVerification(async () => {
        const selection = await timeApprovalPhase('approval.replay.credentials', readApprovalReplayCredentials);
        if (!selection.ok) return selection;
        const { credentials } = selection;
        const executor = await timeApprovalPhase('approval.replay.executor', () => resolveExecutor(credentials));
        const signal = combineInvocationSignals(invocationSignal, args.signal);
        return await executor.replayApprovedApprovalRequest({
          ...args,
          ...(signal ? { signal } : {}),
        }, machineIngress);
      })), args.artifactId),
    });
  };

  const executor = createCredentialRefreshingExecutor(createFollowLeaseRegistry());
  const resolveSessionTarget = async (idOrPrefix: string): Promise<CliActionSessionTarget> =>
    await runWithActionServer(async () => {
      const credentials = await readCurrentCredentials();
      if (!credentials) {
        return { ok: false, code: 'not_authenticated' };
      }
      // A canonical ID needs no selector or stored-content read. The receiving
      // Action owns current access and effect authorization, including Stop
      // when Account encryption material is unavailable.
      const sessionId = idOrPrefix.trim();
      if (isFullSessionId(sessionId)) return { ok: true, sessionId };
      if (shouldUsePatPublicActionTransport(credentials, { surface: 'cli' })) {
        return await resolvePatSessionTarget({
          credentials,
          idOrPrefix,
          ...(params.machineId !== undefined ? { machineId: params.machineId } : {}),
          serverApiUrl: resolveActionServerApiUrl(),
          allowConfiguredMachineTarget: fixedServerId === null,
        });
      }
      const serverFeaturesSnapshot = await resolveServerFeaturesSnapshotForCredentials(credentials);
      const resolved = await resolveSessionIdOrPrefix({
        reason: 'session-action',
        credentials,
        idOrPrefix,
        ...(serverFeaturesSnapshot ? { serverFeaturesSnapshot } : {}),
      });
      return resolved.ok
        ? { ok: true, sessionId: resolved.sessionId }
        : {
            ok: false,
            code: resolved.code,
            ...(resolved.candidates ? { candidates: resolved.candidates } : {}),
          };
    });
  return Object.freeze({
    ...executor,
    resolveSessionTarget,
    async resolveMachineTarget() {
      return await runWithActionServer(async () => {
        const credentials = await readCurrentCredentials();
        if (!credentials) return { ok: false as const, code: 'not_authenticated' };
        return await resolvePatMachineTarget({
          credentials,
          ...(params.machineId !== undefined ? { requestedMachineId: params.machineId } : {}),
          serverApiUrl: resolveActionServerApiUrl(),
          allowConfiguredMachineTarget: fixedServerId === null,
        });
      });
    },
    bindInvocation(signal: AbortSignal, approvalLifetime?: ActionExecutorDeps['hostActionApprovalLifetime']) {
      if (params.transcriptFollowLeaseRegistry) {
        return createCredentialRefreshingExecutor(params.transcriptFollowLeaseRegistry, signal, approvalLifetime);
      }
      const transcriptFollowLeaseRegistry = createFollowLeaseRegistry();
      const dispose = (): void => {
        void transcriptFollowLeaseRegistry.dispose().catch(() => undefined);
      };
      if (signal.aborted) dispose();
      else signal.addEventListener('abort', dispose, { once: true });
      return createCredentialRefreshingExecutor(transcriptFollowLeaseRegistry, signal, approvalLifetime);
    },
  });
}

/** Public caller ingress; concrete byte drivers alone consume the private transport core. */
export type DeploymentChildFilesystemActionRequest = Readonly<{
  actionId: 'daemon.filesystem.copy'; input: unknown; context: ActionExecutorContext; assertCurrent(): Promise<void>;
  receiver: AdmittedDeploymentArchiveChildForHost;
  archiveOrigin: Readonly<{ environmentId: string; deploymentId: string; holderMachineId: string; holderInstallationId: string }>;
}>;
type DeploymentChildFilesystemExecutor = Readonly<{
  executeDeploymentChildFilesystemAction(request: DeploymentChildFilesystemActionRequest): Promise<ActionExecuteResult>;
}>;

export function createCliActionExecutorFromCredentials(params: Parameters<typeof createCliActionExecutionCoreFromCredentials>[0]): ReturnType<typeof createCliActionExecutionCoreFromCredentials> & DeploymentChildFilesystemExecutor {
  const core = createCliActionExecutionCoreFromCredentials(params);
  const readCredentialSelection = createCredentialSelectionReader(params);
  const { enrichApprovalRoutingContext } = createApprovalRoutingContext(
    params,
    params.serverId?.trim() ?? null,
    params.serverApiUrl ? normalizeServerHttpBaseUrl(params.serverApiUrl.trim()) : resolveServerHttpBaseUrl(),
  );
  const wrap = (executor: CliActionExecutor, invocationSignal?: AbortSignal): CliActionExecutor & DeploymentChildFilesystemExecutor => {
    const prepareConcreteCopy = async (input: unknown, context: ActionExecutorContext | undefined, deploymentAdmission?: Readonly<{
      assertCurrent(): Promise<void>; archiveOrigin: DeploymentChildFilesystemActionRequest['archiveOrigin'];
      receiver: AdmittedDeploymentArchiveChildForHost;
    }>) => {
      const copy = FilesystemPreparedCopyInputSchema.safeParse(input);
      const targetCopy = copy.success ? null : FilesystemTargetCopyInputSchema.safeParse(input);
      const parsed = copy.success ? copy.data : targetCopy?.success ? targetCopy.data : null;
      if (!parsed) return null;
      if (parsed.kind === 'prepared_transfer' && parsed.source.kind === 'entry_tree') {
        return { failure: actionFailure('filesystem_transfer_custody_required') };
      }
      const signal = combineInvocationSignals(invocationSignal, context?.signal);
      try {
        signal?.throwIfAborted();
        const outerCredentials = (await readCredentialSelection()).credentials;
        if (!outerCredentials) return { failure: actionFailure('not_authenticated') };
        const pat = !deploymentAdmission && shouldUsePatPublicActionTransport(outerCredentials, context);
        if (pat && parsed.kind === 'target_copy') {
          return { failure: actionFailure('filesystem_transfer_custody_required') };
        }
        if ((params.serverId && !await isServerProfileHomeIdentity(params.serverId, parsed.destination.serverId))
          || (context?.serverId && !await isServerProfileHomeIdentity(context.serverId, parsed.destination.serverId))
          || (params.machineId && params.machineId !== parsed.destination.machineId)
          || (context?.externalActionTarget && (context.externalActionTarget.kind !== 'machine'
            || context.externalActionTarget.machineId !== parsed.destination.machineId))) return { failure: actionFailure('target_unavailable') };
        const resolveHome = async (serverId: string, capturedCredentials?: StoredCredentials) => {
          const target = await resolveActionCliCredentialTarget({ requestedServerId: serverId,
            deps: { readCredentialsFn: async () => null,
              readCredentialsForServerIdFn: capturedCredentials ? async () => capturedCredentials : readStoredCredentialsForServerId,
              getServerProfileFn: getServerProfile } });
          const fixedServer = target.fixedServer;
          if (!target.credentials || !fixedServer || !areServerProfileIdentifiersEquivalent(fixedServer.serverId, serverId,
            identifier => identifier === fixedServer.serverId || identifier === fixedServer.serverIdentityId
              ? fixedServer.serverIdentityId ?? fixedServer.serverId : null)) throw new Error('Exact copy Home credentials are unavailable');
          return { credentials: target.credentials, ...fixedServer };
        };
        // Capture local custody before policy/approval awaits; the effect never
        // resolves a replacement Account after the containing Action is admitted.
        const destinationHomePromise = resolveHome(parsed.destination.serverId, outerCredentials);
        const sourceHomePromise = isServerProfileHomeIdentity(parsed.source.serverId, parsed.destination.serverId)
          .then(sameHome => sameHome ? destinationHomePromise : resolveHome(parsed.source.serverId));
        const [destination, source] = await Promise.allSettled([destinationHomePromise, sourceHomePromise]);
        // Report the destination refusal when neither Home can be resolved.
        if (destination.status === 'rejected') throw destination.reason;
        if (source.status === 'rejected') throw source.reason;
        const { value: destinationHome } = destination;
        const { value: sourceHome } = source;
        const matchesCapturedHome = (home: typeof sourceHome, serverId: string | null | undefined) =>
          areServerProfileIdentifiersEquivalent(home.serverId, serverId,
            identifier => identifier === home.serverId || identifier === home.serverIdentityId ? home.serverIdentityId ?? home.serverId : null);
        if (params.serverApiUrl && normalizeServerHttpBaseUrl(params.serverApiUrl) !== normalizeServerHttpBaseUrl(destinationHome.serverApiUrl)) {
          return { failure: actionFailure('not_authenticated') };
        }
        const assertCurrent = async () => {
          signal?.throwIfAborted();
          await deploymentAdmission?.assertCurrent();
        };
        const currentCredentialsFor = (home: typeof sourceHome) => async () => {
          await assertCurrent();
          return home.credentials;
        };
        const concreteContext: ActionExecutorContext = { ...context, serverId: destinationHome.serverId,
          externalActionTarget: { kind: 'machine', machineId: parsed.destination.machineId }, ...(signal ? { signal } : {}) };
        const run = async (admittedContext: ActionExecutorContext): Promise<ActionExecuteResult> => {
          const signal = combineInvocationSignals(invocationSignal, context?.signal);
          let sourceTransport: Awaited<ReturnType<typeof createCredentialedFilesystemTransferClient>> | undefined;
          let destinationTransport: Awaited<ReturnType<typeof createCredentialedFilesystemTransferClient>> | undefined;
          let preparedAdmission: Extract<ReturnType<typeof FilesystemUploadOutputSchema.parse>, { success: true; status: 'accepted' }> | undefined;
          try {
            await assertCurrent();
            const [{ createCredentialedFilesystemTransferClient }, { createPreparedFilesystemTransferClient }] = await Promise.all([
              import('@/machines/transfer/createCredentialedFilesystemTransferClient'),
              import('@/machines/transfer/preparedFilesystemTransferClient'),
            ]);
            const invoke = (home: typeof sourceHome, machineId: string): Parameters<typeof createPreparedFilesystemTransferClient>[0]['executeAction'] => async (id, value, targetContext) => {
              await assertCurrent();
              if (deploymentAdmission && id !== 'daemon.filesystem.download' && id !== 'daemon.filesystem.copy'
                && id !== 'action.operations.get') return actionFailure('action_forbidden');
              if (!matchesCapturedHome(home, targetContext.serverId) || targetContext.externalActionTarget?.kind !== 'machine'
                || targetContext.externalActionTarget.machineId !== machineId) return actionFailure('target_unavailable');
              const endpointContext = { ...(deploymentAdmission ? admittedContext : {}), ...targetContext,
                ...(admittedContext.surface ? { surface: admittedContext.surface } : {}), ...(admittedContext.authority ? { authority: admittedContext.authority } : {}),
                ...(admittedContext.actionRequestId ? { actionRequestId: admittedContext.actionRequestId } : {}) };
              let result: ActionExecuteResult;
              if (!deploymentAdmission && shouldUsePatPublicActionTransport(home.credentials, endpointContext)) {
                const endpointExecutor = createCliActionExecutionCoreFromCredentials({ ...home, machineId,
                  readCredentials: currentCredentialsFor(home) });
                result = await endpointExecutor.execute(id, value, endpointContext);
              } else {
                const invokePhase = async (method: string, payload: unknown) => callExactMachineRpc({ credentials: home.credentials, serverUrl: home.serverApiUrl,
                  machineId, method, request: payload,
                  requireCurrentMachine: true, timeoutMs: null,
                  ...(deploymentAdmission && params.externalActionMachineInstallationId && params.externalActionMachineRequestPrivateKey
                    ? { externalAction: { context: { ...endpointContext,
                        externalActionTarget: endpointContext.externalActionExecutionAuthorization?.binding.target }, effectActionId: id,
                        installationId: params.externalActionMachineInstallationId, privateKey: params.externalActionMachineRequestPrivateKey,
                        deploymentArchive: { origin: deploymentAdmission.archiveOrigin, receiver: deploymentAdmission.receiver } } } : {}),
                  ...(admittedContext.authority === 'account_automation' ? { authorityCeiling: 'account_automation' as const } : {}),
                  ...(admittedContext.actionRequestId ? { requestId: admittedContext.actionRequestId } : {}), ...(signal ? { signal } : {}) });
                const method = (await loadActionSpec(id)).bindings?.rpcMethod;
                const response = id === 'action.operations.get'
                  ? await executeActionOperationActionV1({ actionId: id,
                      input: ActionOperationActionInputSchemasV1[id].parse(value), ...(signal ? { signal } : {}),
                      transport: ({ method, payload }) => invokePhase(method, payload) })
                  : method ? await invokePhase(method, createTargetedActionRpcRequestV1(value, { kind: 'machine', machineId }, admittedContext))
                    : actionFailure('unsupported');
                const failure = ActionExecuteFailureSchema.safeParse(response);
                result = failure.success ? failure.data : { ok: true, result: response };
              }
              await assertCurrent();
              return result;
            };
            const executeSource = invoke(sourceHome, parsed.source.machineId);
            const executeDestination = invoke(destinationHome, parsed.destination.machineId);
            const deploymentArchive = deploymentAdmission && params.machineId && params.externalActionMachineInstallationId
              && params.externalActionMachineRequestPrivateKey ? {
                context: { ...admittedContext, externalActionTarget: admittedContext.externalActionExecutionAuthorization?.binding.target },
                receiver: deploymentAdmission.receiver, installationId: params.externalActionMachineInstallationId,
                privateKey: params.externalActionMachineRequestPrivateKey, archiveOrigin: deploymentAdmission.archiveOrigin, assertCurrent,
              } : undefined;
            if (pat) {
              // The existing API admits this exact prepared-file write once.
              // Deferred approval is preserved without preparing a source.
              const admission = await executeDestination('daemon.filesystem.copy', parsed, concreteContext);
              if (!admission.ok) return admission;
              if (ActionApprovalRequestCreatedResultSchema.safeParse(admission.result).success) return admission;
              const receipt = FilesystemUploadOutputSchema.parse(admission.result);
              if (!receipt.success || receipt.status !== 'accepted') return admission;
              preparedAdmission = receipt;
            }
            const createTransferTransport = async (home: typeof sourceHome, executeAction: Parameters<typeof createCredentialedFilesystemTransferClient>[0]['executeAction']) => {
              const exactHome = params.serverApiUrl !== undefined
                && normalizeServerHttpBaseUrl(params.serverApiUrl) === normalizeServerHttpBaseUrl(home.serverApiUrl);
              const exactCredential = params.credentials?.token === home.credentials.token;
              return await createCredentialedFilesystemTransferClient({ ...home, executeAction,
                ...(exactCredential ? { accountId: params.finiteTransferAccountId } : {}),
                ...(exactHome && exactCredential ? { serverFeaturesSnapshot: await params.resolveServerFeaturesSnapshot?.() } : {}),
                ...(deploymentArchive ? { deploymentArchive } : {}), ...(signal ? { signal } : {}) });
            };
            const client = createPreparedFilesystemTransferClient({
              openMachineTunnel: async request => {
                await assertCurrent();
                let transport: typeof sourceTransport;
                if (matchesCapturedHome(sourceHome, request.serverId) && request.targetMachineId === parsed.source.machineId) {
                  sourceTransport ??= await createTransferTransport(sourceHome, executeSource);
                  transport = sourceTransport;
                } else if (matchesCapturedHome(destinationHome, request.serverId) && request.targetMachineId === parsed.destination.machineId) {
                  if (destinationHome === sourceHome) {
                    sourceTransport ??= await createTransferTransport(sourceHome, executeSource);
                    transport = sourceTransport;
                  } else {
                    destinationTransport ??= await createTransferTransport(destinationHome, executeDestination);
                    transport = destinationTransport;
                  }
                } else throw new Error('Copy endpoint is outside the captured operation');
                await assertCurrent();
                const tunnel = await transport.openMachineTunnel(request);
                try {
                  await assertCurrent();
                } catch (error) {
                  await settleFilesystemTransferCleanup('daemon.filesystem.copy.cleanup.tunnel', tunnel.close);
                  throw error;
                }
                return tunnel;
              },
              executeAction: async (id, value, targetContext) => {
                if (matchesCapturedHome(sourceHome, targetContext.serverId) && targetContext.externalActionTarget?.kind === 'machine'
                  && targetContext.externalActionTarget.machineId === parsed.source.machineId) return await executeSource(id, value, targetContext);
                if (matchesCapturedHome(destinationHome, targetContext.serverId) && targetContext.externalActionTarget?.kind === 'machine'
                  && targetContext.externalActionTarget.machineId === parsed.destination.machineId) return await executeDestination(id, value, targetContext);
                return actionFailure('target_unavailable');
              },
            });
            const result = await client.copy({ ...parsed, ...(preparedAdmission ? { preparedAdmission } : {}), ...(signal ? { signal } : {}) });
            const failureCause = readActionOutputDiagnostic(result)?.failureCause;
            return 'kind' in result || result.success ? { ok: true, result }
              : { ok: false, errorCode: result.errorCode ?? 'filesystem_transfer_failed', error: result.error, details: result,
                  ...(failureCause ? { failureCause } : {}) };
          } catch (error) {
            if (preparedAdmission) return { ok: false, errorCode: 'indeterminate',
              error: 'The admitted copy could not confirm its terminal outcome',
              details: { success: false, status: 'unknown', operationId: preparedAdmission.operationId, errorCode: 'indeterminate' } };
            return { ok: false, errorCode: signal?.aborted ? 'cancelled'
              : error && typeof error === 'object' && 'errorCode' in error && typeof error.errorCode === 'string' ? error.errorCode : 'target_unavailable',
              error: error instanceof Error ? error.message : 'Copy target is unavailable' };
          } finally {
            await Promise.all([
              settleFilesystemTransferCleanup('daemon.filesystem.copy.cleanup.source_transport', () => sourceTransport?.close()),
              settleFilesystemTransferCleanup('daemon.filesystem.copy.cleanup.destination_transport', () => destinationTransport?.close()),
            ]);
          }
        };
        if (pat) return { patRun: () => run(concreteContext) };
        const mounted = createCliActionExecutionCoreFromCredentials({ ...params, ...destinationHome,
          readCredentials: currentCredentialsFor(destinationHome), filesystemActionExecute: async request => {
            const result = await run(request.context);
            return result.ok ? result.result : result;
          } });
        return { executor: invocationSignal ? mounted.bindInvocation(invocationSignal) : mounted, context: concreteContext,
          ...(deploymentAdmission ? { deploymentRun: () => run(concreteContext) } : {}) };
      } catch (error) {
        return { failure: { ok: false as const, errorCode: signal?.aborted ? 'cancelled' : 'target_unavailable',
          error: error instanceof Error ? error.message : 'Copy target is unavailable' } };
      }
    };
    const execute: CliActionExecutor['execute'] = async (actionId, input, context) => {
      if (isOriginalCliActionContext(context ?? {}) && context?.authority !== 'account_automation' && hasSessionMcpContext()) {
        const { credentials } = await readCredentialSelection();
        // Only an API token somebody named is a caller of its own; the computer's stored sign-in is the person's.
        if (credentials?.credentialProvenance !== 'api_token') {
          const asked = await executeAgentShellAction(actionId, input, { ...context, signal: combineInvocationSignals(invocationSignal, context?.signal) },
            { ...(params.machineId ? { machineId: params.machineId } : {}), privateMaterial: params.providerPreparedSavedSecret !== undefined });
          if (asked) return asked;
        }
      }
      if (!params.filesystemActionExecute && actionId === 'daemon.filesystem.copy') {
        const copy = await prepareConcreteCopy(input, context);
        if (copy?.failure) return copy.failure;
        if (copy?.patRun) return await copy.patRun();
        if (copy?.executor) return await copy.executor.execute(actionId, input, copy.context);
      }
      const custodyFailure = params.filesystemActionExecute ? null : resolveFilesystemTransferCustodyFailure(actionId, context ?? {});
      return custodyFailure ?? await executor.execute(actionId, input, context);
    };
    return {
      ...executor, execute,
      executeDeploymentChildFilesystemAction: async request => {
        if (!params.machineId || !params.externalActionMachineInstallationId || !params.externalActionMachineRequestPrivateKey
          || !FilesystemTargetCopyInputSchema.safeParse(request.input).success) return actionFailure('action_forbidden');
        try {
          await request.assertCurrent();
          const copy = await prepareConcreteCopy(request.input, { ...request.context,
            externalActionTarget: { kind: 'machine', machineId: params.machineId } }, {
            assertCurrent: request.assertCurrent, archiveOrigin: request.archiveOrigin, receiver: request.receiver });
          if (copy?.failure) return copy.failure;
          if (!copy || !('deploymentRun' in copy) || !copy.deploymentRun) return actionFailure('filesystem_transfer_custody_required');
          return await copy.deploymentRun();
        } catch (error) {
          // The deployment failure owner keeps typed causes and recovery; refusals stay content-free.
          return projectDeploymentFailure(request.context.signal?.aborted ? 'cancelled'
            : error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : 'action_forbidden',
          error, 'deployment.archive.copy');
        }
      },
      prepare: async (actionId, input, context, options) => {
        const custodyFailure = !params.filesystemActionExecute && resolveFilesystemTransferCustodyFailure(actionId, context ?? {});
        if (custodyFailure) return { kind: 'settled', result: custodyFailure };
        if (!params.filesystemActionExecute && actionId === 'daemon.filesystem.copy'
          && (FilesystemPreparedCopyInputSchema.safeParse(input).success || FilesystemTargetCopyInputSchema.safeParse(input).success)) {
          const copy = await prepareConcreteCopy(input, context);
          if (copy?.failure) return { kind: 'settled', result: copy.failure };
          if (copy?.patRun) return { kind: 'ready', invocation: createOneShotPatInvocation(copy.patRun) };
          if (copy?.executor) return await copy.executor.prepare(actionId, input, copy.context);
        }
        return await executor.prepare(actionId, input, context, options);
      },
    };
  };
  return Object.freeze({ ...core, ...wrap(core), bindInvocation: (signal, approvalLifetime) => wrap(core.bindInvocation(signal, approvalLifetime), signal) });
}
