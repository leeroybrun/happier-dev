import { readForeignSessionCollectorRelaySourceV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { recordFailureCause } from '@/diagnostics/recordFailureCause';
import { logger } from '@/ui/logger';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { MACHINE_REACHABILITY_ACTION_IDS_V1 } from '@happier-dev/protocol/machines/reachability/actionIdsV1';
import { ACTION_INVOKE_ACTION_ID_V1, isMachineAgentInventoryReadActionIdV1, REVIEW_START_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { readReviewedMachineRpcChildFamilyV1 } from '@happier-dev/protocol/machines/peer/mediation/rpc/reviewedChildFamilyV1';
import { readSessionOperationGetRpcMethodV1, resolveMachineRpcExternalActionEffectV1 } from '@happier-dev/protocol/machines/peer/mediation/rpc/routePolicyV1';
import { projectSessionSpawnNewActionAuthoringInputV2 } from "@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2";
import { readRestrictedSessionBirthCarrier } from '@/daemon/sessionEncryption/restrictedSessionBirthCarrier';
import { isManagedControllerCodecRootV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { prepareManagedMachineSetupApplyInput } from '@happier-dev/cli-common/machines/managed';
import { createRequesterBoundDeploymentActionDeps, needsDaemonDeploymentActionDeps } from './deploymentActionDeps';
import { carriesNonLocalRequesterAuthority, isCustodianMachineAdmission, projectRpcRequesterWorkAttribution } from '@/daemon/lifecycle/requesterWorkAttribution';
import { executeScmSourceReadForRequester } from '@/scm/hostingProviders/resolveRefForHost';
import type { MachineVitalsSampleV1 } from "@happier-dev/protocol/machines/vitals/machineVitalsSampleV1";
import { createOwnServerDeploymentRuntimeForHost } from "@/deployments/targets/ownServer/ownServerDeploymentHostRuntime";
import { actionStartTargetUnavailableV1, measureActionStartPhaseV1, readSessionOriginAgentStartAdmissionV1 } from "@happier-dev/protocol/actions/executor/agentStartAdmission";
import { DiscussionAgentPublisherResponseV1Schema } from "@happier-dev/protocol/discussions/api";
import { prepareApprovedDiscussionAgentPublication, type DiscussionAgentPublisherPrivateRequestV1 } from "@/discussions/discussionAgentPublisher";
import { createApprovedDiscussionAgentPublisher } from "@/discussions/approvedDiscussionAgentPublisher";
import { createApprovedWorkflowDiscussionPublisher } from "@/discussions/approvedWorkflowDiscussionPublisher";
import { runTracedExternalActionStage } from "@/daemon/externalActions/externalActionPhase";
import { timeApprovalPhase, withApprovalActionTrace } from '@/daemon/externalActions/webLatencyTrace';
import { createEndOwnerRemainder } from "@/daemon/processes/endOwnerRemainder";
import { createApprovedApiTokenExecutionPreparer } from "@/daemon/externalActions/prepareApprovedApiTokenExecution";
import { createDaemonApprovalExecutionAuthorizationPreparer } from "@/daemon/externalActions/approvalExecutionAuthorization";
import { join } from "node:path";
import { createDaemonManagedMachineActionAdapter } from "@/daemon/startup/managedMachineActionAdapter";
import type { RecordedApprovalExecutionObservationArgs } from '@/session/actions/createCliActionExecutorHarness';
import { observeAccountChanges } from "@/api/observeAccountChanges";
import type { ActionExecuteResult, ActionExecutorContext } from "@happier-dev/protocol";
import type { RpcActionExecutorContext } from "@/rpc/handlers/_actionDispatchAdapter";
import { projectNativeJsonValueForTransport, sameStrictJsonValue } from "@happier-dev/protocol/json/strictJsonValue";
import { invokeHostAdmittedSignedReviewedChildV1 } from '@happier-dev/protocol/actions/executor/deploymentRoleChild';
import { BACKUP_RECEIVER_SETUP_CHILDREN_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { isDeploymentBackupConfigureNativeAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentCandidatePublicationV1';
import { arePluginMachineMaterializationRefsEqual } from "@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1";
import { getActionSpec, type ActionExecutionPlacement } from "@happier-dev/protocol/actions/actionSpecs";
import { resolveRuntimeActionExecutionFamily } from "@happier-dev/protocol/actions/executor/dispatch";
import { callExactMachineRpc } from "@/session/transport/rpc/machineRpc";
import { isRpcError } from '@happier-dev/protocol/rpcErrors';
import { completeSpawnActionResult, normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { createActionExecuteFailureError, parseActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { createClientActionReverseDispatcher } from "@/session/actions/clientActionReverseDispatch";
import { createCliApprovalsArtifactStore } from '@/session/actions/approvals/artifactStore';
import { createHostExternalSessionActionAdapter, type HostExternalSessionActionHandler } from '@/session/actions/externalSessions/hostExternalSessionActionTransport';
import type { ApiMachineClient } from "@/api/apiMachine";
import type { RuntimeProviderAccountModelProjectionContext } from '@/providers/modelManagement/runtimeServices';
import type { ConnectedAccountPurposeBindingOwner } from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import { createProviderErrorV1 as createForegroundProviderError } from "@happier-dev/protocol/providers/errors";
import { configuration } from "@/configuration";
import { runWithServerHttpBaseUrl } from "@/api/client/serverHttpBaseUrl";
import { fetchChangesAccountId } from "@/api/changes";
import type { RequesterSessionRuntimeContext } from "@/daemon/sessionEncryption/requesterSessionCredentials";
import { isGuestApiTokenActionCustody, projectInstalledCredentialsForCall, readRequesterDeploymentArtifactStore, startsOnComputerSignIn } from "@/daemon/sessionEncryption/requesterAccountActionProjection";
import { readRequesterAccountActionContext, rebindRequesterAccountActionContext, type RequesterAccountActionContext } from "@/daemon/sessionEncryption/requesterAccountActionContext";
import { withAgentPreflightCatalog } from '@/capabilities/probes/withAgentPreflightCatalog';
import { modelCatalogUnavailable, readNativeExecutionRunOfferedModel } from '@/agent/runtime/bridges/executionRun/structuredOutputAdmission';
import { resolveExecutionRunRuntimeBackendId } from '@/agent/runtime/bridges/executionRun/backendTargets';
import { createProjectFiniteAction } from "@/workspaces/projectSetup/projectFiniteAction";
import type { RpcHandlerContext } from "@/api/rpc/types";
import { decodeBase64 } from "@happier-dev/protocol/crypto/base64";
import { readAccountIdFromToken as readPreviewAccountIdFromToken } from "@/cloud/decodeJwtPayload";
import { createSnapshotActionSettingsProvider } from "@/settings/actionsSettingsProvider";
import { bootstrapAccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { createWithheldRequesterAccountSettings } from '@/settings/accountSettings/withheldRequesterAccountSettings';
import { createCommittedInputTypeDeps } from "@/plugins/runtime/invocation/actions/createCommittedContributedActionDeps";
import { lendRequesterSessionBootstrap, prepareRequesterSessionBootstrap } from "@/daemon/sessionEncryption/requesterSessionCredentials";
import { findTrackedSessionByHappySessionId } from "@/daemon/sessionEncryption/requesterSessionAccountContextCustody";
import { keepSignInsForSessionRuns } from "@/daemon/connectedServices/sessionGrants/lentConnectedAccounts";
import { readRequesterHomeWithinActionLifetime } from "@/daemon/sessionEncryption/requesterCurrentness";
import { createRequesterConnectedAccountPurposeBindingRuntime } from "@/daemon/connectedServices/purposeBindings/createRequesterConnectedAccountPurposeBindingRuntime";
import { acquireAuthoritativePluginRuntimeRegistryLease } from "@/plugins/runtime/reload/runtimeLease";
import { createSessionTranscriptFollowLeaseRegistry } from "@/api/session/transcriptQueries";
import { createClientActionMachineRpcExecutor } from '@/plugins/runtime/invocation/actions/clientActionMachineRpc';
import { createCliActionExecutorFromCredentials } from "@/session/actions/createCliActionExecutorFromCredentials";
import { createMachineRecipeReadAction } from "@/machines/setup/machineRecipeActionDeps";
import { createLocalServicesDaemonRestartPreparation, createLocalServicesDaemonRuntimeActionExecutor } from "@/daemon/local/services/actions/runtimeActionExecutor";
import { createLocalServicesDaemonFeatureGate } from "@/daemon/local/services/featureGate";
import { dispatchManagedSessionStart, dispatchManagedWorkflowStart, dispatchManagedMachineSetup, dispatchManagedMachineSetupPlan, managedChildRequiresRequesterMaterial,
  isManagedSessionStartTransportAvailable, isReviewedMachineRpcChild } from "@/api/externalActionExecutionAuthorization";
import { applyLocalManagedCreationSetup } from '@/machines/setup/managedCreationSetup';
import type { SessionSpawnDirectTargetTransport } from "@/session/actions/createCliActionDeps";
import type { ExternalSessionPluginAdmissionOwner } from "@/session/actions/externalSessions/pluginExternalSessionAdmissionOwner";
import type { ActionExecutorDeps, ActionPrepareResult, RuntimeActionExecute } from "@happier-dev/protocol/actions";
import { createDaemonExternalActionContributedApprovalReplay, createDaemonExternalActionContributedDefinitionLister, createDaemonExternalActionContributedInvoker } from "@/daemon/externalActions/createDaemonExternalActionContributedInvoker";
import { createDaemonApprovalExecutionOriginCurrentnessFromCredentials, type AdmittedWorkflowApprovalRequester } from "@/daemon/externalActions/daemonExternalActionTargetResolver";
import type { ExternalActionApprovalReplay, ExternalActionIngressOwner } from "@/rpc/handlers/externalAction";
import type { CurrentMachineExecutionOriginContext } from "@/api/machine/resolveCurrentMachineExecutionOriginContext";
import { readInstallationIdentityIfExistsSync } from "@/daemon/identity/store";
import { readStoredCredentialsForServerId, sameStoredCredentials } from "@/persistence";
import { createDaemonShutdownCancellationDomains } from "@/daemon/startup/shutdownCancellationDomains";
import type { DaemonPluginChangeService } from "@/plugins/daemon/changeService";
import { type LocalServicesDaemonRuntime } from "@/daemon/local/services/runtime";
import { type CliServerFeaturesSnapshot } from "@/features/serverFeaturesClient";
import type { LocalServicesRuntimeActionRoutes } from "@/daemon/local/services/actions/runtimeActionExecutor";
import { SPAWN_SESSION_ERROR_CODES } from "@/session/shared/spawnSessionContract";
import { readAccountEncryptionModeFromCurrentness } from "@/api/client/accountEncryptionMode";
import type { executeSpawnSessionRequest } from "@/daemon/startup/executeSpawnSessionRequest";
import { type ConnectedAccountRequestAuthSubjectRegistry } from "@/daemon/connectedServices/requestAuth/ConnectedAccountRequestAuthSubjectRegistry";
import { createProviderRedactionLease } from "@/providers/spawn/redaction";
import { createManagedProviderOperationAuthority } from "@/daemon/connectedServices/purposeBindings/managedProviderOperationAuthority";
import { createMachineSharedProviderGatewayResolver } from "@/providers/lifecycle/sharedGatewayIdentity";
import type { QualifiedConnectedAccountV4Support } from "@/daemon/connectedServices/qualifiedConnectedAccountV4Support";
import { readHeldWorkflowStepInteraction } from '@/daemon/workflows/heldStepInteraction';
import { acquireWorkflowApprovalRequester, createWorkflowRequesterCustody } from '@/daemon/workflows/requesterCustody';
import { isSessionPresetMadeByHomeV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { deliverAdmittedExternalActionRoot, projectSessionActionRequesterInvocation } from '@/api/externalActionExecutionAuthorization';
import { OpenedTargetActionAskV1Schema } from '@happier-dev/protocol/approvals/openedTargetActionAskV1';
import { isAxiosError } from 'axios';
import { projectRequestedSecretAnswer } from './requestedSecretAnswer';

type DaemonExternalActionExecutor = Pick<ReturnType<typeof createCliActionExecutorFromCredentials>,
  'execute' | 'prepare' | 'continueConfidentialApprovalRequest'> & Readonly<{ replayApprovedApprovalRequest: ExternalActionApprovalReplay;
    observeSessionBirth: NonNullable<import('./executeExternalAction').ExternalActionExecutor['observeSessionBirth']> }>;

/** HTTP ingress consumes the same Home-admitted facts as Socket RPC ingress. */
export function projectAdmittedExternalActionMachineContext(context: RpcActionExecutorContext | undefined,
  machineId: string, encryptionMode: 'plain' | 'e2ee'): RpcActionExecutorContext | undefined {
  const root = context?.externalActionExecutionAuthorization?.binding;
  if (!context || context.machineAdmission || !context.verifyMachineAdmissionCurrent
    || !root?.admittedMachineRole || root.machineId !== machineId) return context;
  return { ...context, machineAdmission: {
    actorAccountId: root.accountId, custodianAccountId: root.custodianAccountId,
    machineId: root.machineId, installationId: root.installationId,
    role: root.admittedMachineRole, encryptionMode,
  } };
}

export { createRequesterAccountOperationContext, requiresPortableSessionSpawnServerIdentity } from './executionAdmission';
import type { createRequesterAccountOperationContext } from './executionAdmission';

/** One decide call's carried Ask key, held in memory for that call only; the store refuses any other row. */
function readCarriedOpenedAsk(input: unknown) {
  if (!input || typeof input !== 'object' || !('openedAsk' in input) || !('artifactId' in input)
    || typeof input.artifactId !== 'string') return undefined;
  const opened = OpenedTargetActionAskV1Schema.safeParse(input.openedAsk);
  if (!opened.success) return undefined;
  const { dataKey, dataEncryptionKey, headerVersion, bodyVersion, bodySha256 } = opened.data;
  return { dataKey: decodeBase64(dataKey, 'base64'), dataEncryptionKey,
    expected: { artifactId: input.artifactId, headerVersion, bodyVersion, bodySha256 } };
}

export type DaemonExternalActionExecutorFactory = (credentials: Parameters<typeof createCliActionExecutorFromCredentials>[0]['credentials'], getCurrentTurnWorkDepth?: Parameters<
      typeof createCliActionExecutorFromCredentials
    >[0]['getCurrentTurnWorkDepth'], isSessionActionCallerCurrent?: () => Promise<boolean>, managedAgentStartMachineId?: string, requesterRuntime?: RequesterSessionRuntimeContext | null, managedPolicyAction?: Readonly<{
      managedMachineAction?: NonNullable<ActionExecutorDeps['managedMachineAction']>;
      managedPolicyOperation?: true;
      hostActionApprovalLifetime: NonNullable<ActionExecutorDeps['hostActionApprovalLifetime']>;
    }>, requesterAccountContext?: RequesterAccountActionContext, postAgentDiscussionMessage?: Parameters<typeof createCliActionExecutorFromCredentials>[0]['postAgentDiscussionMessage'],
      /** The invoked Action's placement when the caller already read its descriptor; a fact, never a grant. */
      knownExecutionPlacement?: ActionExecutionPlacement) => DaemonExternalActionExecutor;

/** The placement half of the Account realm decision; credential admission stays with the factory. */
export function offersAccountPluginRealm(actionId: string, knownExecutionPlacement?: ActionExecutionPlacement): boolean {
  return actionId === 'action.spec.get' || actionId === 'action.spec.search'
    || knownExecutionPlacement === undefined || knownExecutionPlacement === 'account';
}

export function createDaemonExternalActionExecution({
  prepareInstalledRequester,
  readGuestHomeHostIdentity,
  readHostedSessionMetadata,
  consumeConnectedServiceRecoveryCredit,
  params, requiresPortableSessionSpawnServerIdentity, requesterAccountOperationContext, acquireDaemonPluginRuntimeRegistryLease, shutdownCancellationDomains, isSessionCallerCurrent, externalActionApprovalExecutionOriginCurrentness, externalActionIngressOwner, externalActionContributedApprovalReplay, observeContributedPluginExecution, relayDiscussionAgentPublication, externalActionInstallationIdentity, ownerRemainder, isRuntimePublicationQuiescing, pluginRuntimeController, connectedAccountRequestAuthRegistry, requireConnectedAccountRequestAuthHttpPort, localServicesActionFeatureGate, localServicesRuntimeActionRoutes, localServicesRuntime, externalActionContributedInvoker, externalActionContributedDefinitionLister, externalActionTranscriptFollowLeaseRegistry, resolveTransitionConnectedServiceAdmission, restartSessionWithConnectedAccount,
}: Readonly<{
  consumeConnectedServiceRecoveryCredit?: Parameters<typeof createCliActionExecutorFromCredentials>[0]['consumeConnectedServiceRecoveryCredit'];
  restartSessionWithConnectedAccount?: (
    request: Parameters<NonNullable<ActionExecutorDeps['sessionRuntimeRefresh']>>[0],
    owner: Readonly<{
      provider: RuntimeProviderAccountModelProjectionContext;
      purposeBindings: Pick<ConnectedAccountPurposeBindingOwner, 'activatePurposeBindings'>;
      accountId: string;
      releaseAccount: () => Promise<void>;
    }>,
  ) => Promise<unknown>;
  readHostedSessionMetadata?: Parameters<typeof createCliActionExecutorFromCredentials>[0]['readHostedSessionMetadata'];
  readGuestHomeHostIdentity?: Parameters<typeof createDaemonManagedMachineActionAdapter>[0]['readGuestHomeHostIdentity'];
  prepareInstalledRequester?: (accountId: string, signal?: AbortSignal, machineAdmission?: NonNullable<ActionExecutorContext['machineAdmission']>) =>
    ReturnType<typeof prepareRequesterSessionBootstrap>;
  params: Readonly<{
machineId: string;
trackedSessionsByKey?: import('@/daemon/sessions/sessionTrackingKey').TrackedSessionMap;
api?: Partial<Pick<import('@/api/api').ApiClient, 'forCredentials'>>;
readMachine?: (machineId: string, options?: Readonly<{ signal?: AbortSignal }>) => Promise<import('@/api/types').Machine | null>;
readDoctorResourceVitals?: () => Readonly<{ sample: MachineVitalsSampleV1 | null }>;
projectProviderModels?: import('@/providers/modelManagement/runtimeServices').RuntimeProviderModelManagementServices['projectModels'];
projectProviderModelsForAccount?: import('@/providers/modelManagement/runtimeServices').RuntimeProviderModelManagementServices['projectModelsForAccount'];
executeProviderForAccount?: import('@/providers/runtimeServices').RuntimeProviderAccountAction;
describeProviderForRequester?: import('@/providers/runtimeServices').RuntimeRequesterProviderDescribe;
prepareTeamCredentialNativeSource?: import('@/providers/modelManagement/runtimeServices').RuntimeProviderModelManagementServices['prepareTeamCredentialNativeSource'];
serverId: string;
serverBaseUrl: string;
runtimeActionExecute?: RuntimeActionExecute;
acquireServiceExportForward?: import('@/deployments/targets/ownServer/ownServerDeploymentHostRuntime').OwnServerDeploymentRuntimeHostInput['acquireServiceExportForward'];
listActionFormConnectedAccountOptions?: import('@/daemon/connectedServices/purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime').DaemonConnectedAccountPurposeBindingRuntime['listActionFormConnectedAccountOptions'];
managedProviderOperationAuthority?: import('@/daemon/connectedServices/purposeBindings/managedProviderOperationAuthority').ManagedProviderOperationAuthority;
readManagedMachinePolicyCurrent?: Parameters<typeof createDaemonManagedMachineActionAdapter>[0]['readPolicyCurrent'];
executeTeamCredentialBrokerAction?: import('@/daemon/connectedServices/purposeBindings/teamDirectMaterialAdmission').ExecuteTeamCredentialBrokerAction;
openTeamCredentialQuotaTunnel?: import('@/providers/broker/teamCredentialQuotaClient').TeamCredentialQuotaTunnelOpen;
restoreManagedWorkflowWorkspaceSource?: Parameters<typeof createCliActionExecutorFromCredentials>[0]['restoreManagedWorkflowWorkspaceSource'];
workflowAcceptedAuthorizationCurrentness?: Parameters<
      typeof createCliActionExecutorFromCredentials
    >[0]['workflowAcceptedAuthorizationCurrentness'];
resolveRequesterWorkFolder?: (requester: Parameters<typeof import('@/daemon/agentIsolation/sessionPreparation').resolveRequesterWorkFolder>[1],
      ...input: Parameters<import('@/daemon/workflows/resolveWorkflowWorkspace').ResolveWorkflowRequesterFolder>) => Promise<string | undefined>;
resolveCurrentMachineExecutionOriginContext?: (
      signal?: AbortSignal,
    ) => Promise<CurrentMachineExecutionOriginContext | null>;
resolveExternalSessionHostAction?: () =>
      | HostExternalSessionActionHandler
      | undefined;
resolveProjectAction?: () => ActionExecutorDeps['projectAction'];
resolveProjectWorkerAction?: () => ActionExecutorDeps['projectWorkerAction'];
externalSessionPluginAdmissionOwner?: ExternalSessionPluginAdmissionOwner;
resolveSessionSpawnDirectTargetTransport?: () =>
      | SessionSpawnDirectTargetTransport
      | undefined;
credentials: NonNullable<
      Parameters<typeof executeSpawnSessionRequest>[0]['credentials']
    >;
resolveQualifiedConnectedAccountV4Support?: () => QualifiedConnectedAccountV4Support;
getApiMachineForSessions: () => ApiMachineClient | null;
pluginChangeService?: DaemonPluginChangeService;
resolveServerFeaturesSnapshot?: () =>
      | Promise<CliServerFeaturesSnapshot | undefined>
      | CliServerFeaturesSnapshot
      | undefined;
}>;
  requiresPortableSessionSpawnServerIdentity: (actionId: string, input: unknown) => boolean;
  requesterAccountOperationContext: ReturnType<typeof createRequesterAccountOperationContext>;
  acquireDaemonPluginRuntimeRegistryLease: () => ReturnType<typeof acquireAuthoritativePluginRuntimeRegistryLease>;
  shutdownCancellationDomains: ReturnType<typeof createDaemonShutdownCancellationDomains>;
  isSessionCallerCurrent: NonNullable<
    Parameters<
      typeof createDaemonApprovalExecutionOriginCurrentnessFromCredentials
    >[0]['isSessionCallerCurrent']
  >;
  externalActionApprovalExecutionOriginCurrentness: ReturnType<typeof createDaemonApprovalExecutionOriginCurrentnessFromCredentials>;
  externalActionIngressOwner: ExternalActionIngressOwner | undefined;
  externalActionContributedApprovalReplay: ReturnType<typeof createDaemonExternalActionContributedApprovalReplay> | null;
  observeContributedPluginExecution: (request: Parameters<ApiMachineClient['observePluginActionExecution']>[0]) => ReturnType<ApiMachineClient['observePluginActionExecution']>;
  relayDiscussionAgentPublication: (credentials: Parameters<typeof createCliActionExecutorFromCredentials>[0]['credentials'], serverHttpBaseUrl: string, publication: DiscussionAgentPublisherPrivateRequestV1, signal?: AbortSignal) => Promise<ReturnType<typeof DiscussionAgentPublisherResponseV1Schema.parse>>;
  externalActionInstallationIdentity: ReturnType<typeof readInstallationIdentityIfExistsSync>;
  ownerRemainder: ReturnType<typeof createEndOwnerRemainder>;
  isRuntimePublicationQuiescing: () => boolean;
  pluginRuntimeController: import('@/plugins/runtime/reload/controller').PluginReloadController;
  connectedAccountRequestAuthRegistry: ConnectedAccountRequestAuthSubjectRegistry;
  requireConnectedAccountRequestAuthHttpPort: () => number;
  localServicesActionFeatureGate: ReturnType<typeof createLocalServicesDaemonFeatureGate>;
  localServicesRuntimeActionRoutes: LocalServicesRuntimeActionRoutes;
  localServicesRuntime: LocalServicesDaemonRuntime;
  externalActionContributedInvoker: ReturnType<typeof createDaemonExternalActionContributedInvoker> | null;
  externalActionContributedDefinitionLister: ReturnType<typeof createDaemonExternalActionContributedDefinitionLister> | null;
  externalActionTranscriptFollowLeaseRegistry: ReturnType<typeof createSessionTranscriptFollowLeaseRegistry> | null;
  resolveTransitionConnectedServiceAdmission?: (
    credentials: NonNullable<Parameters<typeof executeSpawnSessionRequest>[0]['credentials']>, requester: RequesterSessionRuntimeContext | null,
    request: Readonly<{ sessionId: string; signal?: AbortSignal }>,
  ) => Promise<import('@/session/agentTransition/sessionAgentTransitionCoordinator').SessionAgentTransitionParams['connectedServiceAdmission']>;
}>): DaemonExternalActionExecutorFactory {
  let usageHistory: ReturnType<typeof import('@/usage/readCliUsageHistory').createCliUsageHistoryPort> | undefined;
  const usageHistoryPort: NonNullable<Parameters<typeof createCliActionExecutorFromCredentials>[0]['usageHistoryPort']> =
    async (...request) => {
      if (!usageHistory) {
        const { createCliUsageHistoryPort } = await import('@/usage/readCliUsageHistory');
        usageHistory ??= createCliUsageHistoryPort();
      }
      return await usageHistory(...request);
    };
  const createExternalActionExecutor: DaemonExternalActionExecutorFactory = (
    custodyCredentials: typeof params.credentials,
    getCurrentTurnWorkDepth?: Parameters<
      typeof createCliActionExecutorFromCredentials
    >[0]['getCurrentTurnWorkDepth'],
    isSessionActionCallerCurrent?: () => Promise<boolean>,
    managedAgentStartMachineId?: string,
    requesterRuntime?: RequesterSessionRuntimeContext | null,
    managedPolicyAction?: Readonly<{
      managedMachineAction?: NonNullable<ActionExecutorDeps['managedMachineAction']>;
      managedPolicyOperation?: true;
      hostActionApprovalLifetime: NonNullable<ActionExecutorDeps['hostActionApprovalLifetime']>;
    }>,
    requesterAccountContext?: RequesterAccountActionContext,
    postAgentDiscussionMessage?: Parameters<typeof createCliActionExecutorFromCredentials>[0]['postAgentDiscussionMessage'],
    knownExecutionPlacement?: ActionExecutionPlacement,
  ): DaemonExternalActionExecutor => {
    // The one decision for this credential's Account plugin realm. It is offered
    // exactly where the Account owner can admit the caller: requester custody, or
    // an admitted root for this credential's own Account (any ingress, including
    // API tokens, whose grants Home already enforced). A foreign root keeps
    // Machine-only dispatch. A known non-Account placement skips a redundant read.
    const usesAccountPluginRealm = (actionId: string, context: RpcActionExecutorContext | undefined) => {
      if (requesterAccountContext) return true;
      const authorization = context?.externalActionExecutionAuthorization;
      if (authorization && !readRequesterAccountActionContext(authorization)
        && (authorization.binding.accountId !== readPreviewAccountIdFromToken(custodyCredentials.token)
          // A guest's API key brings no sign-in, so nothing here reads their Account's plugin choices.
          || isGuestApiTokenActionCustody(authorization.binding))) return false;
      return offersAccountPluginRealm(actionId, knownExecutionPlacement);
    };
    const invoke = async (
      actionId: Parameters<ReturnType<typeof createCliActionExecutorFromCredentials>['execute']>[0],
      input: unknown,
      context?: RpcActionExecutorContext,
      replay?: Parameters<ReturnType<typeof createCliActionExecutorFromCredentials>['replayApprovedApprovalRequest']>[0],
      confidential?: Readonly<{ input: unknown }>,
      replayIngress?: Parameters<ExternalActionApprovalReplay>[1],
      preparation?: Readonly<{
        options?: Parameters<ReturnType<typeof createCliActionExecutorFromCredentials>['prepare']>[3];
        settle: (prepared: ActionPrepareResult) => void;
      }>,
    ): Promise<ActionExecuteResult> => withApprovalActionTrace(actionId, () => timeApprovalPhase<ActionExecuteResult>('approval.daemon.invoke', async () => {
      // Every reader below takes the keys this call was admitted with. An approved
      // replay carries its person's own decision, not the connection's root.
      const credentials = projectInstalledCredentialsForCall(custodyCredentials, context?.externalActionExecutionAuthorization);
      context?.recordActionStartDiagnostic?.({ phase: 'credentialed_factory', requesterRuntimeBound: Boolean(requesterRuntime) });
      const trace = <T>(stage: string, operation: () => T | Promise<T>) => runTracedExternalActionStage(
        actionId, context?.actionRequestId, stage, operation);
      if (requesterAccountContext) {
        // The private opener already admitted this exact invocation at Home.
        // Keep its local custody live; Home admits the next invocation.
        if (!await trace('daemon.requester_currentness', () => (requesterAccountContext.isCustodyCurrent ?? requesterAccountContext.isCurrent)())
          || requesterAccountContext.accountSettingsContext !== null
          && !await trace('daemon.requester_settings', () => requesterAccountContext.refreshAccountSettings(context?.signal ?? replay?.signal))) {
          const code = (context?.signal ?? replay?.signal)?.aborted ? 'cancelled' : 'not_authenticated';
          return { ok: false, errorCode: code, error: code };
        }
      } else if (requesterRuntime && !await trace('daemon.requester_settings', () => requesterRuntime.bootstrap.ensureAccountSettingsCurrent(context?.signal ?? replay?.signal))) {
        const code = (context?.signal ?? replay?.signal)?.aborted ? 'cancelled' : 'not_authenticated';
        return { ok: false, errorCode: code, error: code };
      }
      const readRequesterAccountSnapshot = () => {
        // The requester's device decided this Action; its host-selected children have no readable Settings here.
        if (requesterAccountContext && !requesterAccountContext.accountSettingsContext) {
          return createWithheldRequesterAccountSettings(requesterAccountContext.credentials,
            requesterAccountContext.accountEncryptionCurrentness.settingsVersion ?? 0);
        }
        const snapshot = requesterAccountContext?.savedSecretOperationContext.readSnapshot();
        if (!snapshot) throw new Error('requester_account_context_retired');
        return snapshot;
      };
      let executionContext = context;
      let executeAdmittedSessionCollectorRead: Parameters<NonNullable<typeof externalActionContributedInvoker>>[2];
      let admittedBackupSetup: Pick<Parameters<typeof invokeHostAdmittedSignedReviewedChildV1>[0], 'child' | 'receivingAdmission'> | undefined;
      let observedServerIdentityId: string | null = null;
      if (context?.externalActionExecutionAuthorization) {
        const actionSignal = context.signal;
        let origin: CurrentMachineExecutionOriginContext | null = null;
        let originError: unknown;
        try {
          origin =
            await measureActionStartPhaseV1(context, 'machine_origin', async () =>
              await params.resolveCurrentMachineExecutionOriginContext?.(actionSignal) ?? null);
        } catch (error) {
          origin = null;
          originError = error;
        }
        if (
          !origin ||
          origin.machineId !== params.machineId ||
          origin.serverIdentityId !==
            context.externalActionExecutionAuthorization.binding
              .serverIdentityId
        ) {
          const cancelled = context.signal?.aborted === true;
          return recordFailureCause(originError, 'external_action.machine_origin', {
            ok: false as const,
            errorCode: cancelled ? 'cancelled' : 'not_authenticated',
            error: cancelled ? 'cancelled' : 'not_authenticated',
          });
        }
        observedServerIdentityId = origin.serverIdentityId;
        const binding = context.externalActionExecutionAuthorization.binding;
        const archiveAdmission = context.deploymentArchiveAdmission;
        if (archiveAdmission && actionSignal?.aborted) {
          return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
        }
        const movePacket = context.workspaceSyncSourceExecution;
        // The one cross-Machine child owner names the family of this signed packet's child.
        const childMethod = !archiveAdmission && movePacket ? getActionSpec(actionId).bindings?.rpcMethod : undefined;
        const childFamily = movePacket && childMethod && movePacket.method === `${params.machineId}:${childMethod}`
          ? readReviewedMachineRpcChildFamilyV1({ binding, effectActionId: actionId, method: childMethod,
            target: context.machineAdmission, reviewedChild: movePacket.externalActionExecution.reviewedChild }) : null;
        const setupChild = childFamily === 'setup_plan' || childFamily === 'backup_receiver_setup';
        // A Move child is deliberately SOURCE-bound. The receiving RPC owner
        // has already opened its exact requester/recipient custody; keep that
        // root while executing the reviewed child at this installed native owner.
        const admittedMoveChild = childFamily !== null && (binding.machineId !== params.machineId || setupChild) && movePacket
          && context.machineAdmission?.machineId === params.machineId
          && context.machineAdmission.installationId === readInstallationIdentityIfExistsSync()?.installationId
          && context.machineAdmission.actorAccountId === binding.accountId
          && (!setupChild || context.machineAdmission.role === 'manage')
          && context.verifyMachineAdmissionCurrent && await context.verifyMachineAdmissionCurrent()
          && movePacket.externalActionExecution.authorization.token === context.externalActionExecutionAuthorization.token
          && sameStrictJsonValue(movePacket.externalActionExecution.authorization.binding, binding)
          && sameStrictJsonValue(movePacket.originalActionEnvelope, context.originalActionEnvelope)
          && await isReviewedMachineRpcChild(childFamily, { authorization: context.externalActionExecutionAuthorization,
            envelope: context.originalActionEnvelope, actionId, machineId: params.machineId, params: input,
            method: childMethod,
            ...(childFamily === 'creation' || childFamily === 'backup_receiver_setup' || childFamily === 'session_project_files_source'
              ? { reviewedChild: movePacket.externalActionExecution.reviewedChild } : {}),
            ...(childFamily === 'stop' ? { target: context.externalActionTarget } : {}),
            ...(context.signal ? { signal: context.signal } : {}) });
        if (setupChild && movePacket && !admittedMoveChild) {
          return actionStartTargetUnavailableV1(context, 'credentialed_factory', 'target_binding_mismatch');
        }
        if (admittedMoveChild && childFamily === 'backup_receiver_setup'
          && actionId === BACKUP_RECEIVER_SETUP_CHILDREN_V1.apply.action
          && context.machineAdmission && movePacket.externalActionExecution.reviewedChild
          && isDeploymentBackupConfigureNativeAdmissionV1(binding.deploymentNativeAdmission)) {
          if (binding.deploymentNativeAdmission.receiverInstallationId !== context.machineAdmission.installationId) {
            return actionStartTargetUnavailableV1(context, 'credentialed_factory', 'target_binding_mismatch');
          }
          const { actionId, role, inputDigest } = movePacket.externalActionExecution.reviewedChild;
          admittedBackupSetup = {
            receivingAdmission: context.machineAdmission,
            child: { actionId, role, inputDigest, environmentId: binding.deploymentNativeAdmission.environmentId,
              input: projectNativeJsonValueForTransport(input) },
          };
        }
        // Only the external ingress reads the plugin caller Home bound into a Session's plugin child,
        // so the Session's own host delivers that child there for every Machine, this one included.
        // The ingress then executes it as the plugin.
        const deliversSessionPluginChild = binding.sessionPluginChild !== undefined && context.actionCaller?.kind === 'session';
        if ((binding.machineId !== params.machineId || deliversSessionPluginChild) && !archiveAdmission && !admittedMoveChild) {
          const installation = readInstallationIdentityIfExistsSync();
          const target = context.externalActionTarget;
          if (!installation || !binding.sessionActionOrigin || !binding.sessionActionSource
            || binding.sessionActionSource.machineId !== params.machineId
            || binding.sessionActionSource.installationId !== installation.installationId
            || context.defaultSessionMachineId !== params.machineId
            || binding.actionId !== actionId || binding.requestId !== context.actionRequestId
            || target?.kind !== 'machine' || target.machineId !== binding.machineId
            || !isSessionActionCallerCurrent || !await isSessionActionCallerCurrent()) {
            return actionStartTargetUnavailableV1(context, 'credentialed_factory', 'target_binding_mismatch');
          }
          // Cancellation and verified Session operation reads use the incumbent
          // Action adapter to project the qualified Address to the raw operation
          // operand, after the same source admission above.
          // Session Stop's own owner records the hold and sends the receiving
          // Machine the native Stop operand that Home admits with a Session proof.
          if (actionId !== 'action.operations.cancel'
            && !readSessionOperationGetRpcMethodV1(actionId, binding.sessionActionOrigin)
            && getActionSpec(actionId).bindings?.rpcMethod !== RPC_METHODS.STOP_SESSION) {
            const spec = getActionSpec(actionId);
            const registeredMethod = spec.surfaces.rpc ? spec.bindings?.rpcMethod : undefined;
            // Home relays an Action's own method only where the route policy lets this root spend it.
            const unrouted = registeredMethod !== undefined && spec.executionPlacement !== 'session'
              && binding.accountId === binding.custodianAccountId
              && resolveMachineRpcExternalActionEffectV1(registeredMethod, binding) !== actionId;
            const rpcMethod = unrouted ? undefined : registeredMethod;
            const serverUrl = requesterRuntime?.bootstrap.serverHttpBaseUrl ?? params.serverBaseUrl;
            // Only registered and routed Action RPC handlers open a targeted Action packet.
            // Other roots send their original signed envelope through Home's relay.
            // A collector read's codec opens only at the external Action ingress.
            const envelope = context.originalActionEnvelope;
            const authorization = context.externalActionExecutionAuthorization;
            if (readForeignSessionCollectorRelaySourceV1(binding)) {
              if (!envelope || binding.accountId !== readPreviewAccountIdFromToken(credentials.token)) {
                return { ok: false, errorCode: 'approval_context_unavailable', error: 'approval_context_unavailable', effectAttempted: false };
              }
              executeAdmittedSessionCollectorRead = async () => await deliverAdmittedExternalActionRoot({
                authorization, envelope, actionInput: input, credentials, serverHttpBaseUrl: serverUrl,
                admittedSessionCollector: installation, isCurrent: isSessionActionCallerCurrent,
                ...(actionSignal ? { signal: actionSignal } : {}),
              });
            } else if (!rpcMethod || binding.telemetryCollectorCodec || deliversSessionPluginChild) {
              if (!envelope) {
                return actionStartTargetUnavailableV1(context, 'credentialed_factory', 'target_binding_mismatch');
              }
              return await deliverAdmittedExternalActionRoot({ authorization, envelope, actionInput: input,
                credentials, serverHttpBaseUrl: serverUrl, isCurrent: isSessionActionCallerCurrent,
                ...(context.signal ? { signal: context.signal } : {}) });
            } else {
              // Another person's computer can open neither this Session nor this person's Settings. Their own computer decides here.
              const invocation = binding.accountEncryptionMode === 'e2ee' && binding.accountId !== binding.custodianAccountId && credentials.encryption
                ? await projectSessionActionRequesterInvocation({ actionId, actionInput: input, context, binding, credentials, serverHttpBaseUrl: serverUrl })
                : undefined;
              if (invocation && 'ok' in invocation) return { ...invocation, error: invocation.errorCode };
              let result: unknown;
              try {
                result = await callExactMachineRpc({ credentials, machineId: binding.machineId,
                  serverUrl, authorityCeiling: 'account_automation', method: rpcMethod,
                  request: { v: 1, kind: 'targeted_action_rpc', target, input }, requestId: binding.requestId,
                  timeoutMs: null, requireCurrentMachine: true,
                  externalAction: { context, effectActionId: actionId, ...(invocation ? { invocation } : {}),
                    installationId: installation.installationId, privateKey: installation.privateKey },
                  ...(context.signal ? { signal: context.signal } : {}) });
              } catch (error) {
                // Home answers 404 when this requester cannot read the target Machine row.
                if (isAxiosError(error) && error.response?.status === 404)
                  return actionStartTargetUnavailableV1(context, 'credentialed_factory', 'machine_check_failed');
                if (!isRpcError(error)) throw error;
                const failure = normalizeActionExecutorThrownError(error);
                return { ok: false, ...failure, error: failure.errorCode };
              }
              const failure = parseActionExecuteFailure(result);
              if (failure) return { ...failure, error: failure.errorCode };
              if (result && typeof result === 'object' && 'errorCode' in result && typeof result.errorCode === 'string') {
                return { ok: false, errorCode: result.errorCode, error: result.errorCode };
              }
              // The Session RPC answers a refused start as its result; the caller gets it as the failure it is.
              return actionId === 'session.spawn_new' ? completeSpawnActionResult(result) : { ok: true, result };
            }
          }
        }
      }
      if (requiresPortableSessionSpawnServerIdentity(actionId, input)) {
        let origin: CurrentMachineExecutionOriginContext | null = null;
        let originError: unknown;
        try {
          origin =
            (await params.resolveCurrentMachineExecutionOriginContext?.(
              context?.signal,
            )) ?? null;
        } catch (error) {
          origin = null;
          originError = error;
        }
        if (!origin || origin.machineId !== params.machineId) {
          const cancelled = context?.signal?.aborted === true;
          return cancelled ? { ok: false, errorCode: 'cancelled', error: 'cancelled' }
            : recordFailureCause(originError, 'external_action.machine_origin',
              actionStartTargetUnavailableV1(context, 'machine_origin', 'target_binding_mismatch'));
        }
        observedServerIdentityId = origin.serverIdentityId;
        executionContext = {
          ...(context ?? {}),
          serverIdentityId: origin.serverIdentityId,
        };
      }
      if (!observedServerIdentityId && params.resolveCurrentMachineExecutionOriginContext) {
        // The connected Machine owner already holds this Home binding. Using
        // it for approval routing must not refresh the entire feature/catalog
        // projection on every unsigned Action; effect admission stays fresh.
        const origin = await params.resolveCurrentMachineExecutionOriginContext(context?.signal ?? replay?.signal)
          .catch(() => null);
        if (origin?.machineId === params.machineId) observedServerIdentityId = origin.serverIdentityId;
      }
      // Machine-sync owners can be replaced after the control listener
      // starts. Resolve their exact current adapters at the request
      // boundary rather than retaining a stale one.
      const localExternalSessionAction =
        params.resolveExternalSessionHostAction?.();
      const hostExternalSessionAction = localExternalSessionAction
        ? createHostExternalSessionActionAdapter({
          credentials, receivingMachineId: params.machineId, execute: localExternalSessionAction,
        })
        : undefined;
      const currentSessionSpawnDirectTargetTransport =
        params.resolveSessionSpawnDirectTargetTransport?.();
      // A fresh managed continuation has a real, newly enrolled target.
      // Its ordinary remote transport must not reuse this controller's
      // exact local receiver. All other ingress keeps its existing binding.
      const resolvedSessionSpawnDirectTargetTransport =
        managedAgentStartMachineId !== undefined &&
        currentSessionSpawnDirectTargetTransport?.machineId !==
          managedAgentStartMachineId
          ? undefined
          : currentSessionSpawnDirectTargetTransport;
      const requesterSpawnCustody = requesterRuntime
        ? {
            machineAdmission: requesterRuntime.bootstrap.savedSecretOperationContext.machineAdmission,
            attribution: requesterRuntime.bootstrap.attribution,
            homeServerIdentityId: requesterRuntime.bootstrap.homeServerIdentityId,
            serverHttpBaseUrl: requesterRuntime.bootstrap.serverHttpBaseUrl,
            isCurrent: () => requesterRuntime.isCurrent(),
          }
        : requesterAccountContext
          ? {
              machineAdmission: {
                actorAccountId: requesterAccountContext.authorization.binding.accountId,
                custodianAccountId: requesterAccountContext.authorization.binding.custodianAccountId,
              },
              attribution: {
                serverId: params.serverId,
                accountId: requesterAccountContext.authorization.binding.accountId,
                machineId: requesterAccountContext.authorization.binding.machineId,
                installationId: requesterAccountContext.authorization.binding.installationId,
              },
              homeServerIdentityId: requesterAccountContext.authorization.binding.serverIdentityId,
              serverHttpBaseUrl: requesterAccountContext.serverHttpBaseUrl,
              isCurrent: () => requesterAccountContext.isCurrent(),
            }
          : null;
      const openRequesterSessionHere: RpcActionExecutorContext['openRequesterSessionHere'] = requesterSpawnCustody
        ? async (sessionId, signal) => {
            const { attribution, homeServerIdentityId } = requesterSpawnCustody;
            if (!homeServerIdentityId) return undefined;
            return (await import('../spawn/resolveRestrictedDaemonSessionAttach')).openOwnSessionHere({ sessionId, person: { attribution, homeServerIdentityId },
              home: { token: params.credentials.token, serverId: params.serverId, serverHttpBaseUrl: params.serverBaseUrl }, signal });
          }
        : undefined;
      const prepareRequesterLaunch = (signal?: AbortSignal) => {
        if (!requesterSpawnCustody) return Promise.resolve(null);
        return readRequesterHomeWithinActionLifetime(() => prepareRequesterSessionBootstrap({
          ownRequestEvidence: { kind: 'admitted' },
          credentials,
          ...(!requesterRuntime && requesterAccountContext ? { admittedAccount: requesterAccountContext } : {}),
          machineAdmission: requesterSpawnCustody.machineAdmission,
          attribution: requesterSpawnCustody.attribution,
          homeServerIdentityId: requesterSpawnCustody.homeServerIdentityId,
          boundary: {
            serverId: params.serverId,
            serverHttpBaseUrl: requesterSpawnCustody.serverHttpBaseUrl,
            happyHomeDir: configuration.happyHomeDir,
          },
          verifyMachineAdmissionCurrent: requesterSpawnCustody.isCurrent,
          ...(signal ? { signal } : {}),
        }), signal);
      };
      // Decided once per start: the person's own full sign-in on this computer runs on the computer's
      // stored sign-in, which it renews, and needs no private copy of the app's token.
      let computerSignInStart: Promise<boolean> | undefined;
      const startsOnThisComputerSignIn = (signal?: AbortSignal) => computerSignInStart ??= !requesterRuntime && requesterAccountContext
        ? startsOnComputerSignIn(requesterAccountContext, params.credentials, signal) : Promise.resolve(false);
      let poolRequesterLaunch: ReturnType<typeof prepareRequesterLaunch> | undefined;
      let poolLaunchTransferred = false;
      const sessionSpawnDirectTargetTransport =
        requesterSpawnCustody && resolvedSessionSpawnDirectTargetTransport
          ? {
              ...resolvedSessionSpawnDirectTargetTransport,
              ...(resolvedSessionSpawnDirectTargetTransport.admitMultiProviderPoolLaunchRoute ? {
                admitMultiProviderPoolLaunchRoute: async (candidate: Parameters<NonNullable<SessionSpawnDirectTargetTransport['admitMultiProviderPoolLaunchRoute']>>[0]) => {
                  if (await startsOnThisComputerSignIn(candidate.signal)) {
                    return await resolvedSessionSpawnDirectTargetTransport.admitMultiProviderPoolLaunchRoute!(candidate);
                  }
                  poolRequesterLaunch ??= prepareRequesterLaunch(candidate.signal);
                  const prepared = await poolRequesterLaunch;
                  if (!prepared) throw new Error('requester_session_custody_runtime_unavailable');
                  return await resolvedSessionSpawnDirectTargetTransport.admitMultiProviderPoolLaunchRoute!(candidate, prepared.admitted);
                },
              } : {}),
              spawnedSession: {
                ...resolvedSessionSpawnDirectTargetTransport.spawnedSession,
                spawn: async (
                  ...args: Parameters<
                    typeof resolvedSessionSpawnDirectTargetTransport.spawnedSession.spawn
                  >
                ) => {
                  const [request, options] = args;
                  if (await startsOnThisComputerSignIn(options?.signal)) {
                    // The running Session uses the installed sign-in, while its process
                    // marker retains the original admitted requester.
                    return await resolvedSessionSpawnDirectTargetTransport.spawnedSession.spawn(request, {
                      ...options,
                      localActionContext: {
                        ...options?.localActionContext,
                        requesterWorkAttributionV1: requesterSpawnCustody.attribution,
                      },
                    });
                  }
                  const prepared = await (poolRequesterLaunch ?? prepareRequesterLaunch(args[1]?.signal));
                  if (!prepared)
                    return {
                      type: 'error',
                      errorCode:
                        SPAWN_SESSION_ERROR_CODES.DAEMON_RPC_UNAVAILABLE,
                      errorMessage: 'Requester Session credential unavailable',
                      incompatibleTarget: { reason: 'requester_credentials_unavailable' },
                    };
                  try {
                    const result =
                      await resolvedSessionSpawnDirectTargetTransport.spawnedSession.spawn(
                        args[0],
                        {
                          ...args[1],
                          requesterSessionBootstrap: prepared.admitted,
                        },
                      );
                    if (
                      !result ||
                      typeof result !== 'object' ||
                      !('type' in result) ||
                      (result.type !== 'success' && result.type !== 'pending')
                    ) {
                      if (!poolRequesterLaunch) await prepared.cleanupOnFailure();
                    } else {
                      poolLaunchTransferred = true;
                    }
                    return result;
                  } catch (error) {
                    if (!poolRequesterLaunch) await prepared.cleanupOnFailure();
                    throw error;
                  }
                },
              },
            }
          : resolvedSessionSpawnDirectTargetTransport;
      const projectWorkerAction = params.resolveProjectWorkerAction?.();
      const apiMachineForSessions = params.getApiMachineForSessions();
      if (apiMachineForSessions) {
        // Home already decided Machine access for this exact signed root. HTTP
        // ingress has no separate Socket RPC admission carrier; project the same
        // admitted facts here, with resource mode from the installed Machine.
        executionContext = projectAdmittedExternalActionMachineContext(executionContext,
          params.machineId, apiMachineForSessions.getMachineEncryptionMode());
        context = executionContext;
      }
      const filesystemActionExecute = apiMachineForSessions?.createFilesystemActionExecutor(params.serverId);
      // A native replay spends the Workflow Run custody its verified origin admitted,
      // as the live Run transport and the contributed replay do.
      let workflowReplayRequester: Awaited<ReturnType<typeof acquireWorkflowApprovalRequester>> = null;
      let workflowReplayAuthorization: ActionExecutorContext['externalActionExecutionAuthorization'];
      let workflowReplayRunId: string | undefined;
      const readWorkflowReplayRequester = (context?: Pick<RpcActionExecutorContext, 'executionRunWorkflowRunId' | 'actionRequestId'>) => {
        const admitted = workflowReplayRequester?.context;
        return admitted && context && context.executionRunWorkflowRunId === admitted.executionRunWorkflowRunId
          && context.actionRequestId === admitted.actionRequestId ? admitted : undefined;
      };
      const resolveRequesterIngress = (context?: RpcActionExecutorContext): RpcHandlerContext | undefined => {
        const workflowRequester = readWorkflowReplayRequester(context);
        if (workflowRequester) {
          const { requesterSessionBootstrap, machineAdmission, verifyMachineAdmissionCurrent } = workflowRequester;
          // The signed origin stays on the Action. Its Run custody is the
          // receiving Machine's ingress, as on the live Workflow transport.
          return { signal: context?.signal ?? replay?.signal ?? new AbortController().signal,
            requesterSessionBootstrap, callerAuthority: 'account_automation', machineAdmission, verifyMachineAdmissionCurrent };
        }
        // Replay restores the original private requester ports after constructing
        // this executor. Resolve them at the effect, not from approval.request.decide.
        const authorization = context?.externalActionExecutionAuthorization ?? requesterAccountContext?.authorization;
        const requester = readRequesterAccountActionContext(authorization) ?? requesterAccountContext;
        // Ordinary credentialed Session RPC already carries Home's verified
        // Machine ingress. Preserve it for the installed requester/runtime
        // owner; only that owner may select Account custody and assess readiness.
        if (!requester) {
          // A complete effect-context pair wins. Never combine half of it with
          // a different replay ingress, and never replace the Artifact's root.
          if (context?.machineAdmission !== undefined || context?.verifyMachineAdmissionCurrent !== undefined) {
            return context.machineAdmission && typeof context.verifyMachineAdmissionCurrent === 'function'
              ? { ...context, signal: context.signal ?? new AbortController().signal } : undefined;
          }
          if (replayIngress !== undefined) {
            const receivingAdmission = replayIngress.machineAdmission;
            const receivingCurrentness = replayIngress.verifyMachineAdmissionCurrent;
            if (!receivingAdmission || typeof receivingCurrentness !== 'function' || !replay?.signal) return undefined;
            // The registered replay owner already selected the admitted Account;
            // retain only its receiving pair, never the deciding Action's root.
            return { ...context, signal: context?.signal ?? replay.signal,
              machineAdmission: receivingAdmission, verifyMachineAdmissionCurrent: receivingCurrentness };
          }
          const binding = authorization?.binding;
          const http = authorization?.requesterHttpProjection;
          const installation = externalActionInstallationIdentity;
          // Home's operation-reader carrier grants only the scoped read, without a Machine grant.
          const role = binding?.admittedMachineRole ?? (binding?.requesterOperationRead ? 'use' : undefined);
          if (!authorization || !binding || !role || !apiMachineForSessions || !installation || !http
            || !isManagedControllerCodecRootV1(binding) || binding.actionId !== actionId
            || binding.accountId === binding.custodianAccountId
            || binding.custodianAccountId !== readPreviewAccountIdFromToken(credentials.token)
            || binding.machineId !== params.machineId || binding.installationId !== installation.installationId
            || binding.serverIdentityId !== observedServerIdentityId
            || http.accountId !== binding.accountId || http.serverId !== params.serverId
            || http.serverIdentityId !== binding.serverIdentityId
            || http.accountEncryptionMode !== binding.accountEncryptionMode
            // Its admission opened the box once; an authorization that never had one for this computer is not admitted here.
            || !(binding.restrictedReviewStartCodec && context?.verifiedExternalActionRequester?.authorization === authorization)
              && !readRestrictedSessionBirthCarrier(authorization)
              && authorization.requesterAccountContext?.installationId !== installation.installationId) return undefined;
          return { signal: context?.signal ?? new AbortController().signal,
            machineAdmission: { actorAccountId: binding.accountId, custodianAccountId: binding.custodianAccountId,
              machineId: params.machineId, installationId: installation.installationId,
              role,
              encryptionMode: apiMachineForSessions.getMachineEncryptionMode() },
            callerInputAuthorization: authorization,
            verifyMachineAdmissionCurrent: async () => !context?.signal?.aborted
              && readInstallationIdentityIfExistsSync()?.installationId === installation.installationId
              && await http.isCurrent() && !context?.signal?.aborted,
          };
        }
        // Deferred approval resumes the Session's original signed ingress.
        // The deciding client's context must not select the process credential scope.
        const sessionActionOrigin = authorization?.binding.sessionActionOrigin ?? context?.sessionActionOrigin;
        return requester && apiMachineForSessions ? {
          ...requesterAccountOperationContext(apiMachineForSessions, requester, context?.signal),
          ...(context?.machineAdmission ? { machineAdmission: context.machineAdmission,
            verifyMachineAdmissionCurrent: context.verifyMachineAdmissionCurrent } : {}),
          signal: context?.signal ?? new AbortController().signal,
          callerInputAuthorization: authorization,
          ...(context?.originalActionEnvelope ? { originalActionEnvelope: context.originalActionEnvelope } : {}),
          ...(context?.workspaceSyncSourceExecution ? { workspaceSyncSourceExecution: context.workspaceSyncSourceExecution } : {}),
          ...(context?.callerInputConstraints ? { callerInputConstraints: context.callerInputConstraints } : {}),
          ...(context?.authority ? { callerAuthority: context.authority } : {}),
          ...(sessionActionOrigin ? { sessionActionOrigin } : {}),
          ...(context ? { localActionContext: {
            ...context,
            executionRunTargetMachineId: context.executionRunTargetMachineId ?? undefined,
            executionRunWorkflowRunId: context.executionRunWorkflowRunId ?? undefined,
          } } : {}),
        } : undefined;
      };
      const root = executionContext?.externalActionExecutionAuthorization;
      // The exact source Session admitted above runs the Ask before relay.
      // Only a receiving invocation opens foreign controller custody here.
      if (!executeAdmittedSessionCollectorRead && !requesterAccountContext && root && root.binding.accountId !== root.binding.custodianAccountId
        && isManagedControllerCodecRootV1(root.binding)) {
        const ingress = resolveRequesterIngress(executionContext);
        if (!ingress?.machineAdmission || !ingress.verifyMachineAdmissionCurrent
          || !await ingress.verifyMachineAdmissionCurrent()) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
        executionContext = { ...executionContext, machineAdmission: ingress.machineAdmission,
          verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent, callerInputAuthorization: root };
      }
      const fallbackProjectAction = params.resolveProjectAction?.();
      let deploymentHomeId = observedServerIdentityId ?? executionContext?.serverIdentityId;
      const needsDeploymentDeps = needsDaemonDeploymentActionDeps(actionId,
        executionContext?.externalActionExecutionAuthorization?.binding.deploymentReadAdmission);
      if (needsDeploymentDeps && !deploymentHomeId) {
        const origin = await params.resolveCurrentMachineExecutionOriginContext?.(executionContext?.signal);
        if (origin?.machineId === params.machineId) deploymentHomeId = origin.serverIdentityId;
      }
      if (needsDeploymentDeps && !deploymentHomeId) {
        return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      }
      const withDeploymentIngress = (context: ActionExecutorContext) => {
        const ingress = resolveRequesterIngress(context);
        return { ...context,
          ...(ingress?.machineAdmission ? { machineAdmission: ingress.machineAdmission,
            verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent } : {}),
          ...(ingress?.requesterSessionBootstrap ? { requesterSessionBootstrap: ingress.requesterSessionBootstrap } : {}),
        };
      };
      const readOwnedMachine = !requesterAccountContext && !requesterRuntime && sameStoredCredentials(credentials, params.credentials)
        ? params.readMachine
        : undefined;
      let workflowTriggerList: import('@/session/actions/workflowFamily').CliWorkflowTriggerList | undefined;
      const deploymentDeps = (needsDeploymentDeps || actionId === 'approval.request.decide') && deploymentHomeId ? createRequesterBoundDeploymentActionDeps({
        ...(readRequesterDeploymentArtifactStore(executionContext?.externalActionExecutionAuthorization)
          ? { accountArtifacts: readRequesterDeploymentArtifactStore(executionContext?.externalActionExecutionAuthorization)! } : {}),
        credentials, installedCredentials: params.credentials, serverId: deploymentHomeId,
        readActiveBackupAutomationIds: async (environment, context) => {
          if (!workflowTriggerList) throw Object.assign(new Error('source_unavailable'), { code: 'source_unavailable' });
          const result = await workflowTriggerList({ deploymentBackupEnvironment: {
            serverId: deploymentHomeId, environmentId: environment.environment.id,
          } }, context);
          return result.sets.flatMap(set => set.enabled && set.triggers.some(trigger => trigger.enabled) ? [set.automationId] : []);
        },
        resolveRequesterIdentity: async context => apiMachineForSessions
          ? await apiMachineForSessions.resolveDeploymentSourceRequesterIdentity(context)
          : { kind: 'unknown', reason: 'requester_authority_unavailable' },
        resolveRepositoryRemovalRuntime: async context => {
          const ingress = resolveRequesterIngress(context);
          const runtime = ingress && apiMachineForSessions ? await apiMachineForSessions.resolveProjectFiniteRuntime(ingress) : null;
          return runtime && ingress ? { runtime, ingress } : null;
        },
        acquirePluginRuntimeRegistryLease: acquireDaemonPluginRuntimeRegistryLease,
        listActionFormConnectedAccountOptions: params.listActionFormConnectedAccountOptions,
        executeSourceReadAction: (action, input, context) => executeScmSourceReadForRequester(executor, action, input, context),
        executePreparedPendingDeploy: (input, context) => executor.execute('deployments.deploy', input, context),
        ...(apiMachineForSessions ? { runActionOperation: request => apiMachineForSessions.runActionOperation({
          ...request, context: withDeploymentIngress(request.context),
        }) } : {}),
        ...(apiMachineForSessions ? { preparePendingDeploymentObservation: async (request: Parameters<ApiMachineClient['preparePendingDeploymentObservation']>[0]) => {
          const observe = await apiMachineForSessions.preparePendingDeploymentObservation({ ...request, context: withDeploymentIngress(request.context) });
          return observe ? (context: ActionExecutorContext) => observe(withDeploymentIngress(context)) : undefined;
        }, readOperation: (operationId: string, context: ActionExecutorContext) => apiMachineForSessions.readRestorePreparation({
          operationId, context: withDeploymentIngress(context),
        }), readBackupOperations: (target, context) => apiMachineForSessions.readDeploymentBackupOperations({
          target, context: withDeploymentIngress(context),
        }), acquireUpload: (input, context) => apiMachineForSessions.acquireDeploymentRestoreUpload(input,
          withDeploymentIngress(context)) } : {}),
        ...(requesterAccountContext ? { savedSecretOperationContext: requesterAccountContext.savedSecretOperationContext }
          : requesterRuntime ? { savedSecretOperationContext: requesterRuntime.bootstrap.savedSecretOperationContext } : {}),
        serverHttpBaseUrl: requesterAccountContext?.serverHttpBaseUrl ?? requesterRuntime?.bootstrap.serverHttpBaseUrl ?? params.serverBaseUrl,
        machineId: params.machineId,
        ...(readOwnedMachine ? { readMachine: readOwnedMachine } : {}),
        readMachineVitals: () => params.readDoctorResourceVitals?.().sample ?? null,
        ...(apiMachineForSessions ? { ensureServiceObservations: scope => apiMachineForSessions.ensureEnvironmentServices(scope) } : {}),
        runtime: createOwnServerDeploymentRuntimeForHost({
          ...(apiMachineForSessions ? { ensureServiceObservations: scope => apiMachineForSessions.ensureEnvironmentServices(scope) } : {}),
          // The native receiver consumes only installation grants and the admitted
          // requester's source projection, never the controller's Account keys.
          credentials: params.credentials,
          credentialProfileId: params.serverId,
          resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot,
          resolveRequesterIdentity: async context => apiMachineForSessions
            ? await apiMachineForSessions.resolveDeploymentSourceRequesterIdentity(context)
            : { kind: 'unknown', reason: 'requester_authority_unavailable' },
          serverId: deploymentHomeId, serverHttpBaseUrl: params.serverBaseUrl, machineId: params.machineId,
          ...(params.readMachine ? { readMachine: params.readMachine } : {}),
          acquirePluginRuntimeRegistryLease: acquireDaemonPluginRuntimeRegistryLease,
          assertInstalledCurrent: async () => {
            shutdownCancellationDomains.daemonWorkSignal.throwIfAborted();
          },
          signal: shutdownCancellationDomains.daemonWorkSignal,
          ...(params.acquireServiceExportForward ? { acquireServiceExportForward: params.acquireServiceExportForward } : {}),
        }),
      }) : null;
      const fallbackRuntimeActionExecute = params.runtimeActionExecute;
      const projectAction: ActionExecutorDeps['projectAction'] = apiMachineForSessions
        ? async request => {
          const ingress = resolveRequesterIngress(request.context);
          if (!ingress) return fallbackProjectAction ? fallbackProjectAction(request)
            : { ok: false, errorCode: 'machine_admission_required', error: 'machine_admission_required' };
          const runtime = await apiMachineForSessions.resolveProjectFiniteRuntime(ingress);
          return runtime ? createProjectFiniteAction(runtime, ingress)(request)
            : { ok: false, errorCode: 'project_finite_execution_unavailable', error: 'project_finite_execution_unavailable' };
        } : fallbackProjectAction;
      const resolveInstalledObservationRuntime = async (context: ActionExecutorContext) => {
        if (!context.signal) return null;
        const runtime = await apiMachineForSessions?.resolveInstalledAccountObservationRuntime(context.signal);
        const origin = await params.resolveCurrentMachineExecutionOriginContext?.(context.signal);
        const homeId = context.externalActionExecutionAuthorization?.binding.serverIdentityId ?? context.serverIdentityId;
        return runtime && runtime.machineId === params.machineId && runtime.serverId === params.serverId
          && origin?.machineId === params.machineId && origin.serverIdentityId === homeId && await runtime.isCurrent?.() ? runtime : null;
      };
      const isInstalledManagedAccountCurrent = async (context: ActionExecutorContext, machine: import('@happier-dev/protocol').ManagedMachineV1) => {
        const runtime = await resolveInstalledObservationRuntime(context);
        return Boolean(runtime && runtime.accountId === machine.custodianAccountId
          && sameStoredCredentials(custodyCredentials, runtime.credentials) && await runtime.isCurrent?.());
      };
      const observeRecordedApprovalExecution = (args: RecordedApprovalExecutionObservationArgs): Promise<ActionExecuteResult> => executor.observeRecordedApprovalExecution(args);
      const invocationApprovalCurrentness = requesterAccountContext
        ? createDaemonApprovalExecutionOriginCurrentnessFromCredentials({
            credentials, machineId: params.machineId, serverId: params.serverId,
            serverApiUrl: requesterAccountContext.serverHttpBaseUrl, isSessionCallerCurrent,
            ...(params.resolveServerFeaturesSnapshot
              ? { resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot } : {}),
          })
        : externalActionApprovalExecutionOriginCurrentness;
      const replayApprovalCurrentness: typeof invocationApprovalCurrentness = (replay || actionId === 'approval.request.decide')
        && invocationApprovalCurrentness
        ? async args => {
            let admitted: AdmittedWorkflowApprovalRequester | undefined;
            if (!await invocationApprovalCurrentness({ ...args, replayArtifactId: replay?.artifactId ?? args.replayArtifactId,
              onWorkflowRequesterAdmitted: requester => { admitted = requester; } })) return false;
            if (admitted) {
              workflowReplayAuthorization = args.origin.externalActionExecutionAuthorization;
              workflowReplayRunId = admitted.runId;
            }
            if (admitted && externalActionInstallationIdentity && !workflowReplayRequester) {
              workflowReplayRequester = await acquireWorkflowApprovalRequester({ requester: admitted,
                serverHttpBaseUrl: params.serverBaseUrl, happyHomeDir: configuration.happyHomeDir,
                installedCredentials: params.credentials, installationId: externalActionInstallationIdentity.installationId, ...(args.signal ? { signal: args.signal } : {}) });
            }
            return true;
          }
        : invocationApprovalCurrentness;
      const prepareRequesterApprovalExecutionAuthorization = createDaemonApprovalExecutionAuthorizationPreparer({
        machineId: params.machineId, serverId: params.serverId, serverBaseUrl: params.serverBaseUrl,
        resolveCurrentMachineExecutionOriginContext: params.resolveCurrentMachineExecutionOriginContext,
        requesterAccountContext,
        prepareRequesterAccountContext: externalActionIngressOwner?.prepareRequesterAccountContext,
        prepareWorkflowRequester: ({ authorization }) => {
          if (!workflowReplayAuthorization || authorization.token !== workflowReplayAuthorization.token
            || !sameStrictJsonValue(authorization.binding, workflowReplayAuthorization.binding)) return undefined;
          if (!workflowReplayRequester || !workflowReplayRunId) throw createActionExecuteFailureError({ ok: false,
            errorCode: 'project_requester_credentials_unavailable', error: 'Project launch requester custody is unavailable', effectAttempted: false });
          const snapshot = workflowReplayRequester.context.requesterSessionBootstrap.savedSecretOperationContext.readSnapshot();
          return { authorization, actionsSettings: snapshot?.settings.actionsSettingsV1, runId: workflowReplayRunId };
        },
        resolveEncryption: externalActionIngressOwner?.resolveEncryption,
        admitPlainOwnAccount: externalActionIngressOwner?.admitPlainOwnAccount,
        readAdmittedRequesterActionsSettings: async ({ authorization, signal }) => {
          const workSignal = signal ?? shutdownCancellationDomains.daemonWorkSignal;
          const runtime = await resolveInstalledObservationRuntime({
            externalActionExecutionAuthorization: authorization, signal: workSignal,
          });
          if (!runtime || runtime.accountId !== authorization.binding.accountId) return null;
          const snapshot = await runWithServerHttpBaseUrl(runtime.serverHttpBaseUrl, () =>
            bootstrapAccountSettingsContext({ credentials: runtime.credentials, signal: workSignal,
              mode: 'blocking', publication: 'invocation' }));
          return snapshot.settings.actionsSettingsV1;
        },
        daemonWorkSignal: shutdownCancellationDomains.daemonWorkSignal,
      });
      const prepareInvocationApprovalExecutionAuthorization: ReturnType<typeof createDaemonApprovalExecutionAuthorizationPreparer> = async request => {
        const prepared = await prepareRequesterApprovalExecutionAuthorization(request);
        return prepared ? { ...prepared, authorization: decorateRequesterAuthorization(prepared.authorization) } : null;
      };
      // The deciding requester's own App carried this one Ask's key inside the call sealed to this installation.
      const openedAsk = actionId === 'approval.request.decide' && requesterAccountContext?.accountEncryptionCurrentness.mode === 'e2ee'
        ? readCarriedOpenedAsk(input) : undefined;
      const decisionApprovalStore = actionId === 'approval.request.decide'
        && (requesterAccountContext || externalActionContributedApprovalReplay)
        ? createCliApprovalsArtifactStore({ credentials, serverId: params.serverId,
            ...(openedAsk ? { openedAsk } : {}),
            serverIdentityId: requesterAccountContext?.authorization.binding.serverIdentityId ?? observedServerIdentityId ?? undefined,
            serverHttpBaseUrl: requesterAccountContext?.serverHttpBaseUrl ?? params.serverBaseUrl,
            operationContext: requesterAccountContext?.savedSecretOperationContext,
            resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot,
            retainTargetDecisionBasis: true }) : undefined;
      const invocationContributedApprovalReplay = requesterAccountContext || externalActionContributedApprovalReplay
        ? createDaemonExternalActionContributedApprovalReplay({ credentials,
            ...(decisionApprovalStore ? { targetActionApprovals: decisionApprovalStore } : {}),
            isApprovalExecutionOriginCurrent: invocationApprovalCurrentness,
            prepareApprovalExecutionAuthorization: prepareInvocationApprovalExecutionAuthorization,
            resolvePreparedApprovalExecutionOriginCurrentness: authorization => {
              const source = readRequesterAccountActionContext(authorization);
              if (!source) return undefined;
              const currentness = createDaemonApprovalExecutionOriginCurrentnessFromCredentials({
                credentials: source.credentials, machineId: params.machineId, serverId: params.serverId,
                serverApiUrl: source.serverHttpBaseUrl, isSessionCallerCurrent,
                ...(params.resolveCurrentMachineExecutionOriginContext ? {
                  resolveCurrentMachineExecutionOriginContext: params.resolveCurrentMachineExecutionOriginContext,
                } : {}),
                ...(params.resolveServerFeaturesSnapshot ? { resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot } : {}),
              });
              return currentness ? async args => await source.isCurrent() && await currentness(args) : undefined;
            },
            ...(apiMachineForSessions ? {
              observePluginExecution: observeContributedPluginExecution,
              createFileDownloadPublisher: source => apiMachineForSessions.createFileDownloadPublisher(params.serverId, source),
            } : {}),
          })
        : externalActionContributedApprovalReplay;
      const providerProjectionAccount = requesterAccountContext ? {
        operationContext: requesterAccountContext.savedSecretOperationContext,
        accountId: requesterAccountContext.authorization.binding.accountId,
        custodianAccountId: requesterAccountContext.authorization.binding.custodianAccountId,
        isCurrent: requesterAccountContext.isCurrent,
      } : requesterRuntime ? {
        operationContext: requesterRuntime.bootstrap.savedSecretOperationContext,
        accountId: requesterRuntime.bootstrap.attribution.accountId,
        custodianAccountId: requesterRuntime.bootstrap.savedSecretOperationContext.machineAdmission?.custodianAccountId,
        isCurrent: () => requesterRuntime.isCurrent(),
      } : null;
      const foreignProjectionAccount = providerProjectionAccount?.custodianAccountId
        && providerProjectionAccount.accountId !== providerProjectionAccount.custodianAccountId;
      const observesInventoryModels = isMachineAgentInventoryReadActionIdV1(actionId) || actionId === REVIEW_START_ACTION_ID_V1;
      // Only the ordinary installed-credential invocation leaves the existing
      // authenticated Machine transport in charge. Any native/requester/replay
      // claim, even a half pair, stays with the native owner and fails closed.
      const ordinaryReachabilityTransport = (actionId === 'machines.reachability.inspect'
        || actionId === 'machines.reachability.configure')
        && sameStoredCredentials(credentials, params.credentials)
        && replay === undefined && replayIngress === undefined
        && requesterAccountContext === undefined && requesterRuntime == null
        && executionContext?.machineAdmission === undefined
        && executionContext?.verifyMachineAdmissionCurrent === undefined
        && !carriesNonLocalRequesterAuthority(executionContext);
      const reachabilityHost = !ordinaryReachabilityTransport && apiMachineForSessions
        && (!MACHINE_REACHABILITY_ACTION_IDS_V1.some(id => id === actionId)
          || input && typeof input === 'object' && 'machineId' in input && input.machineId === params.machineId)
        ? apiMachineForSessions : null;
      let composerAttachmentLease: ReturnType<typeof pluginRuntimeController.tryAcquireRuntimeRegistry> = null;
      const createRequesterAccountReaders = (account: typeof providerProjectionAccount) => {
        let requesterPurposeRuntime: ReturnType<typeof createRequesterConnectedAccountPurposeBindingRuntime> | undefined;
        const readRequesterPurposeRuntime = async (signal?: AbortSignal) => {
          if (!account) return null;
          const isCurrent = async (operationSignal = signal) => !operationSignal?.aborted && !isRuntimePublicationQuiescing()
            && await account.isCurrent()
            && await account.operationContext.isCurrent(operationSignal);
          if (!await isCurrent()) return null;
          requesterPurposeRuntime ??= createRequesterConnectedAccountPurposeBindingRuntime({
            executeTeamCredentialBrokerAction: params.executeTeamCredentialBrokerAction,
            serverId: params.serverId, operationContext: account.operationContext,
            accountId: account.accountId, machineId: params.machineId,
            reloadController: pluginRuntimeController, isCurrent,
            getAccountEncryptionMode: options => readAccountEncryptionModeFromCurrentness({
              credentials: account.operationContext.credentials,
              token: account.operationContext.credentials.token,
              serverBaseUrl: account.operationContext.serverHttpBaseUrl,
              ...(options?.signal ? { signal: options.signal } : {}),
            }, options),
            allowNativeAccountCredentials: account.operationContext.machineAdmission?.actorAccountId
              === account.accountId
              && isCustodianMachineAdmission(account.operationContext.machineAdmission),
            resolveQualifiedConnectedAccountV4Support: () => params.resolveQualifiedConnectedAccountV4Support?.() ?? 'indeterminate',
          });
          return { purposes: requesterPurposeRuntime.purposes,
            invokeConnectedAccountNativeModels: requesterPurposeRuntime.invokeConnectedAccountNativeModels, isCurrent };
        };
        const createProviderReadContext = async (actionContext: ActionExecutorContext,
          preparedRuntime?: NonNullable<Awaited<ReturnType<typeof readRequesterPurposeRuntime>>>): Promise<import('@/providers/modelManagement/runtimeServices').RuntimeProviderAccountModelProjectionContext | null> => {
          const signal = actionContext.signal ?? new AbortController().signal;
          const runtime = preparedRuntime ?? await readRequesterPurposeRuntime(signal);
          if (!runtime || !account) return null;
          const { purposes, isCurrent } = runtime;
          const admittedAccount = actionContext.externalActionExecutionAuthorization?.binding;
          return {
            ...(admittedAccount ? { admittedAccount: { accountId: admittedAccount.accountId,
              homeId: admittedAccount.serverIdentityId } } : {}),
            getAccountSettingsSnapshot: account.operationContext.readSnapshot,
            resolveManagedPurposeBindingIntent: purposes.resolveBindingIntent,
            resolveManagedPurposeBindingIntentSelection: purposes.resolveBindingIntentSelection,
            listProviderConnectedAccountProfiles: purposes.listCoordinatorAccounts,
            invokeConnectedAccountNativeModels: runtime.invokeConnectedAccountNativeModels,
            savedSecretOperationContext: account.operationContext,
            managedRuntimeAccount: {
              readCredentials: async () => await isCurrent() ? account.operationContext.credentials : null,
              connectedAccountsOwner: purposes.owner,
              operationAuthority: createManagedProviderOperationAuthority({
                materializationBaseDir: join(configuration.happyHomeDir, 'providers', 'managed-operation-auth'),
                purposeBindingOwner: purposes, requestAuthRegistry: connectedAccountRequestAuthRegistry,
                resolveRequestAuthHttpPort: requireConnectedAccountRequestAuthHttpPort,
                createRedactionLease: () => createProviderRedactionLease({ values: [] }),
              }),
              resolveSharedGateway: createMachineSharedProviderGatewayResolver({ machineId: params.machineId,
                readAccountId: () => account.accountId,
                readOrigin: async () => await isCurrent()
                  ? await params.resolveCurrentMachineExecutionOriginContext?.(signal) ?? null : null }),
            },
            accountReadScope: {
              serverUrl: account.operationContext.serverHttpBaseUrl,
              readCredentials: async () => account.operationContext.credentials,
              readAccountSettingsSnapshot: async () => account.operationContext.readSnapshot(),
              isCurrent,
            },
            signal, isCurrent,
          };
        };
        const readNativeOfferedModel: NonNullable<RequesterAccountActionContext['readNativeOfferedModel']> = async (request, signal) => {
          const runtime = await readRequesterPurposeRuntime(signal);
          const snapshot = account?.operationContext.readSnapshot();
          if (!runtime || !snapshot || !account) {
            throw modelCatalogUnavailable(request.modelId, 'requester_account_context_unavailable');
          }
          const operation = account.operationContext;
          return await withAgentPreflightCatalog({ agentId: resolveExecutionRunRuntimeBackendId(request.backendTarget), signal },
            catalog => readNativeExecutionRunOfferedModel({ ...request, ...catalog, signal,
              promptCredentials: operation.credentials, accountSettings: snapshot.settings,
              machineId: params.machineId,
              ...(params.projectProviderModelsForAccount ? { readProviderModels: async (projectionRequest: import('@happier-dev/protocol/rpc/providers').DaemonProviderModelProjectionRequestV1) => {
                const context = await createProviderReadContext({ signal }, runtime);
                if (!context) throw modelCatalogUnavailable(request.modelId, 'requester_account_context_unavailable');
                return await params.projectProviderModelsForAccount!(projectionRequest, context);
              } } : {}),
              preflightDependencies: {
                savedSecretOperationContext: operation,
                createApiClient: async credentials => await runWithServerHttpBaseUrl(operation.serverHttpBaseUrl,
                  async () => params.api?.forCredentials?.(credentials) ?? (await import('@/api/api')).ApiClient.create(credentials)),
                activatePurposeBindings: runtime.purposes.activatePurposeBindings,
                connectedAccountsOwner: runtime.purposes.owner,
              },
            }));
        };
        return { readRequesterPurposeRuntime, readNativeOfferedModel, createProviderReadContext };
      };
      const requesterAccountReaders = createRequesterAccountReaders(providerProjectionAccount);
      const createProviderReadContext = requesterAccountReaders.createProviderReadContext;
      const decorateRequesterAuthorization = (authorization: Parameters<typeof rebindRequesterAccountActionContext>[0]) => {
        const requester = readRequesterAccountActionContext(authorization);
        if (!requester) return authorization;
        const readers = requester.savedSecretOperationContext === providerProjectionAccount?.operationContext
          ? requesterAccountReaders
          : createRequesterAccountReaders({
              operationContext: requester.savedSecretOperationContext,
              accountId: authorization.binding.accountId,
              custodianAccountId: authorization.binding.custodianAccountId,
              isCurrent: requester.isCurrent,
            });
        return rebindRequesterAccountActionContext(authorization, authorization,
          { ...requester, readNativeOfferedModel: readers.readNativeOfferedModel });
      };
      const nativeManagedMachineAdapter = createDaemonManagedMachineActionAdapter({
          preparationShutdownSignal: shutdownCancellationDomains.daemonWorkSignal,
          readGuestHomeHostIdentity,
          credentials,
          controllerCredentials: params.credentials,
          executeTeamCredentialBrokerAction: params.executeTeamCredentialBrokerAction,
          ...(params.prepareTeamCredentialNativeSource ? { prepareTeamCredentialNativeSource: params.prepareTeamCredentialNativeSource } : {}),
          machineId: params.machineId,
          serverBaseUrl: params.serverBaseUrl,
          serverId: params.serverId,
          subscribeManagedMachineChanges: listener => {
            const apiMachine = params.getApiMachineForSessions();
            if (!apiMachine) throw Object.assign(new Error('target_unavailable'), { code: 'target_unavailable' });
            return apiMachine.onManagedMachinePolicyInvalidated(listener);
          },
          subscribeEnvironmentSetupChanges: async (context, callbacks) => {
            const runtime = await resolveInstalledObservationRuntime(context);
            if (!runtime)
              throw Object.assign(new Error('controller_unavailable'), { code: 'controller_unavailable' });
            return observeAccountChanges({ token: runtime.credentials.token, serverUrl: runtime.serverHttpBaseUrl }, callbacks);
          },
          executeEnvironmentSetup: async (machine, context, isCurrent) => {
            if (!machine.enrolledMachineId || !machine.preset || !machine.machineSetup) return { ok: false, errorCode: 'intent_changed', error: 'intent_changed' };
            const preset = machine.preset;
            const setup = machine.machineSetup.setup;
            const target = { homeId: machine.homeId, machineId: machine.enrolledMachineId };
            const authorization = context.externalActionExecutionAuthorization;
            if (authorization) {
              if (!externalActionInstallationIdentity || machine.homeId !== authorization.binding.serverIdentityId
                || machine.controller?.machineId !== authorization.binding.machineId
                || machine.controller?.installationId !== authorization.binding.installationId) return { ok: false, errorCode: 'intent_changed', error: 'intent_changed' };
              const requiresMaterial = managedChildRequiresRequesterMaterial(authorization.binding);
              const encryption = requiresMaterial
                ? await (requesterAccountContext ? requesterAccountContext.resolveEncryption : externalActionIngressOwner?.resolveEncryption)?.(context.signal, authorization) : undefined;
              if (requiresMaterial && encryption?.serverIdentityId !== authorization.binding.serverIdentityId)
                return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
              const child = { serverId: params.serverId, authorization, authority: context.authority, context, observeRecordedApprovalExecution,
                continuation: { managedId: machine.id, creationRequestId: authorization.binding.requestId, expectedIntentRevision: machine.intentRevision },
                installationId: externalActionInstallationIdentity.installationId, privateKey: externalActionInstallationIdentity.privateKey,
                serverHttpBaseUrl: params.serverBaseUrl, ...(encryption ? { encryption, credentials } : {}), ...(context.signal ? { signal: context.signal } : {}) };
              const input = await prepareManagedMachineSetupApplyInput({ target, creation: { preset, setup },
                readPlan: input => dispatchManagedMachineSetupPlan({ ...child, input, retainedCreationSetup: { preset, setup } }) });
              if ('ok' in input) return input;
              return dispatchManagedMachineSetup({ ...child, input });
            }
            return applyLocalManagedCreationSetup({ machine, context, credentials, observeRecordedApprovalExecution,
              serverHttpBaseUrl: params.serverBaseUrl, isCurrent: async () => await isCurrent()
                && await isInstalledManagedAccountCurrent(context, machine) });
          },
          preflightSessionStart: async (context: RpcActionExecutorContext) => {
            const root = context.externalActionExecutionAuthorization?.binding;
            if (
              !root ||
              (root.actionId !== 'machines.managed.acquire' &&
                !(root.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 && root.sessionPresetAcquisition?.admission)) ||
              root.machineId !== params.machineId ||
              root.installationId !==
                externalActionInstallationIdentity?.installationId ||
              root.requestId !== context.actionRequestId ||
              !root.accountEncryptionMode
            )
              return false;
            // A signed source admission already decided this Agent start with the
            // requester's policy; the controller consumes it instead of requiring
            // the requester's own credentials. Home still verifies the child mint.
            if (root.sessionActionOrigin && !readSessionOriginAgentStartAdmissionV1(context)) {
              const requesterHttp = context.externalActionExecutionAuthorization?.requesterHttpProjection;
              const admission = context.machineAdmission;
              // The captured HTTP owner already applies accepted-continuation
              // currentness; an ended source turn must not impose a new cutoff.
              const requesterCurrent = isSessionActionCallerCurrent
                ? true
                : Boolean(admission && context.verifyMachineAdmissionCurrent
                  && admission.machineId === root.machineId
                  && admission.installationId === root.installationId
                  && admission.actorAccountId === root.accountId
                  && admission.custodianAccountId === root.custodianAccountId
                  && await context.verifyMachineAdmissionCurrent());
              if (!root.sessionActionSource || !requesterCurrent
                || readPreviewAccountIdFromToken(credentials.token) !== root.accountId
                || !requesterHttp || requesterHttp.accountId !== root.accountId
                || requesterHttp.serverIdentityId !== root.serverIdentityId
                || requesterHttp.accountEncryptionMode !== root.accountEncryptionMode
                || !await requesterHttp.isCurrent()) return false;
            }
            const controllerCustody = root.accountId !== root.custodianAccountId;
            const encryption =
              root.accountEncryptionMode === 'e2ee' && !controllerCustody
                ? await (requesterAccountContext ? requesterAccountContext.resolveEncryption : externalActionIngressOwner?.resolveEncryption)?.(
                    context.signal,
                    context.externalActionExecutionAuthorization,
                  )
                : undefined;
            return (
              (controllerCustody || root.accountEncryptionMode === 'plain' ||
                encryption?.serverIdentityId === root.serverIdentityId) &&
              isManagedSessionStartTransportAvailable({
                authorization: context.externalActionExecutionAuthorization,
                installationId: root.installationId,
                ...(encryption ? { encryption } : {}),
              })
            );
          },
          executeSessionStart: async (input, context, machine, sessionCreationTag, approvedAsk) => {
            const authorization = context.externalActionExecutionAuthorization;
            if (authorization) {
              if (
                !externalActionInstallationIdentity ||
                machine.homeId !== authorization.binding.serverIdentityId ||
                (isSessionPresetMadeByHomeV1(authorization.binding.sessionPresetAcquisition)
                  ? machine.controller !== undefined
                  : machine.controller?.machineId !== authorization.binding.machineId ||
                    machine.controller?.installationId !== authorization.binding.installationId) ||
                machine.enrolledMachineId !== input.executionTarget.machineId
              ) {
                return {
                  ok: false,
                  errorCode: 'intent_changed',
                  error: 'intent_changed',
                };
              }
              const controllerCustody = authorization.binding.accountId !== authorization.binding.custodianAccountId;
              const encryption =
                authorization.binding.accountEncryptionMode === 'e2ee' && !controllerCustody
                  ? await (requesterAccountContext ? requesterAccountContext.resolveEncryption : externalActionIngressOwner?.resolveEncryption)?.(
                      context.signal,
                      authorization,
                    )
                  : undefined;
              if (
                !controllerCustody && authorization.binding.accountEncryptionMode === 'e2ee' &&
                encryption?.serverIdentityId !==
                  authorization.binding.serverIdentityId
              ) {
                return {
                  ok: false,
                  errorCode: 'admission_unavailable',
                  error: 'admission_unavailable',
                };
              }
              return await dispatchManagedSessionStart({
                observeRecordedApprovalExecution,
                input,
                authorization,
                ...(sessionCreationTag ? { sessionCreationTag } : {}),
                ...(approvedAsk ? { approvedAsk } : {}),
                authority: context.authority,
                context,
                continuation: {
                  managedId: machine.id,
                  creationRequestId: authorization.binding.requestId,
                  expectedIntentRevision: machine.intentRevision,
                },
                serverHttpBaseUrl: params.serverBaseUrl,
                installationId:
                  externalActionInstallationIdentity.installationId,
                privateKey: externalActionInstallationIdentity.privateKey,
                ...(encryption ? { encryption, credentials } : {}),
                ...(context.signal ? { signal: context.signal } : {}),
              });
            }
            return await createExternalActionExecutor(
              credentials,
              getCurrentTurnWorkDepth,
              isSessionActionCallerCurrent,
              input.executionTarget.machineId,
              requesterRuntime,
            ).execute('session.spawn_new', projectSessionSpawnNewActionAuthoringInputV2(input), context);
          },
          executeWorkflowStart: async (input, project, context, machine) => {
            const authorization = context.externalActionExecutionAuthorization;
            if (!authorization || !externalActionInstallationIdentity) {
              return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
            }
            const requiresMaterial = managedChildRequiresRequesterMaterial(authorization.binding);
            const encryption = requiresMaterial
              ? await (requesterAccountContext ? requesterAccountContext.resolveEncryption : externalActionIngressOwner?.resolveEncryption)?.(
                  context.signal, authorization)
              : undefined;
            if (requiresMaterial && encryption?.serverIdentityId !== authorization.binding.serverIdentityId) {
              return { ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' };
            }
            return await dispatchManagedWorkflowStart({ input, project, context, authorization, serverId: params.serverId,
              observeRecordedApprovalExecution, authority: context.authority,
              continuation: { managedId: machine.id, creationRequestId: input.runId,
                expectedIntentRevision: machine.intentRevision },
              serverHttpBaseUrl: params.serverBaseUrl,
              installationId: externalActionInstallationIdentity.installationId,
              privateKey: externalActionInstallationIdentity.privateKey,
              ...(encryption ? { encryption, credentials } : {}),
              ...(context.signal ? { signal: context.signal } : {}),
            });
          },
          observeRecordedApprovalExecution,
          ...(apiMachineForSessions ? { waitForActionOperationCompletion:
            (...args: Parameters<ApiMachineClient['waitForActionOperationCompletion']>) =>
              apiMachineForSessions.waitForActionOperationCompletion(...args) } : {}),
          observeActionExecution: request => {
            if (!apiMachineForSessions) return Promise.resolve({ ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' });
            const rpcContext = resolveRequesterIngress(executionContext);
            return apiMachineForSessions.observeActionExecution({ ...request, ...(rpcContext ? { rpcContext } : {}) });
          },
          resolveCurrentMachineExecutionOriginContext:
            params.resolveCurrentMachineExecutionOriginContext,
          installationIdentity: externalActionInstallationIdentity,
          managedProviderOperationAuthority:
            params.managedProviderOperationAuthority,
          readPolicyCurrent: params.readManagedMachinePolicyCurrent,
          acquireRuntimeRegistryLease:
            acquireDaemonPluginRuntimeRegistryLease,
        });
      const resolveAuthenticatedAccountId = requesterAccountContext?.credentials.token === credentials.token
        ? async (signal?: AbortSignal) => {
            signal?.throwIfAborted();
            if (!await requesterAccountContext.isCurrent()) throw new Error('requester_account_context_unavailable');
            signal?.throwIfAborted();
            return requesterAccountContext.authorization.binding.accountId;
          }
        : apiMachineForSessions && !requesterRuntime && !requesterAccountContext
          && credentials.token === params.credentials.token
          ? async (signal?: AbortSignal) => {
              const accountId = await apiMachineForSessions.resolveAuthenticatedAccountIdForBearer({
                token: credentials.token, serverId: params.serverId, serverHttpBaseUrl: params.serverBaseUrl, signal,
              });
              if (accountId === null) throw new Error('requester_account_context_unavailable');
              return accountId ?? await fetchChangesAccountId({
                token: credentials.token, serverHttpBaseUrl: params.serverBaseUrl, signal,
              });
            }
          : undefined;
      const executor: ReturnType<
        typeof createCliActionExecutorFromCredentials
      > = await trace('daemon.cli_factory', () => createCliActionExecutorFromCredentials({
        usageHistoryPort,
        consumeConnectedServiceRecoveryCredit,
        readHostedSessionMetadata,
        ...(decisionApprovalStore ? { decisionApprovalStore } : {}),
        readRequesterWorkspaceScope: async () => {
          const ingress = resolveRequesterIngress(executionContext);
          return apiMachineForSessions && ingress ? await apiMachineForSessions.readRequesterWorkspaceScope(ingress)
            : { kind: 'unavailable', reason: 'requester_authority_unavailable' };
        },
        executeTeamCredentialBrokerAction: params.executeTeamCredentialBrokerAction,
        openTeamCredentialQuotaTunnel: params.openTeamCredentialQuotaTunnel,
        resolveTransitionConnectedServiceAdmission: request => resolveTransitionConnectedServiceAdmission?.(
          credentials, requesterRuntime ?? null, request) ?? Promise.resolve(undefined),
        registerWorkflowTriggerList: list => { workflowTriggerList = list; },
        ...(requesterAccountContext ? { workflowRequesterCustody: createWorkflowRequesterCustody({
          credentials: requesterAccountContext.credentials, happyHomeDir: configuration.happyHomeDir,
          attribution: { serverId: params.serverId, accountId: requesterAccountContext.authorization.binding.accountId,
            machineId: params.machineId, installationId: requesterAccountContext.authorization.binding.installationId },
          serverHttpBaseUrl: requesterAccountContext.serverHttpBaseUrl,
          machineAdmission: executionContext?.machineAdmission ?? requesterAccountContext.savedSecretOperationContext.machineAdmission,
          ...(observedServerIdentityId ? { homeServerIdentityId: observedServerIdentityId } : {}),
        }) } : {}),
        // Resolve only when Session input needs declarations, and keep the
        // canonical runtime alive through preparation and acceptance.
        resolveComposerAttachmentSendPreparation: () => {
          composerAttachmentLease ??= pluginRuntimeController.tryAcquireRuntimeRegistry();
          return composerAttachmentLease?.registry.composerAttachments ?? null;
        },
        ...(resolveAuthenticatedAccountId ? { resolveAuthenticatedAccountId } : {}),
        ...(requesterAccountContext ? { admittedAccountEncryptionMode: requesterAccountContext.accountEncryptionCurrentness?.mode ?? 'unknown' } : {}),
        ...(restartSessionWithConnectedAccount ? { restartSessionWithConnectedAccount: async request => {
          const authority = request.context.externalActionExecutionAuthorization;
          const target = request.context.externalActionTarget;
          const requester = readRequesterAccountActionContext(authority);
          const refusal = { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' } as const;
          if (!requester?.retainForOperation || !authority || !('authentication' in authority.binding) || authority.binding.authentication.kind !== 'account'
            || authority.binding.target.kind !== 'machine' || authority.binding.target.machineId !== params.machineId
            || request.machineId !== params.machineId || request.context.expectedSessionMachineId !== request.machineId
            || target?.kind !== 'session' || target.sessionId !== request.sessionId) return refusal;
          const retained = await requester.retainForOperation(shutdownCancellationDomains.daemonWorkSignal);
          let handedOff = false;
          try {
            const selected = readRequesterAccountActionContext(retained.authorization);
            if (!selected) return refusal;
            const readers = createRequesterAccountReaders({ operationContext: selected.savedSecretOperationContext,
              accountId: retained.authorization.binding.accountId, custodianAccountId: retained.authorization.binding.custodianAccountId,
              isCurrent: selected.isCurrent });
            // The replacement outlives the incoming Action transport. Its native
            // credential owner keeps the already admitted installed custody.
            const lifetime = shutdownCancellationDomains.daemonWorkSignal;
            const runtime = await readers.readRequesterPurposeRuntime(lifetime);
            const provider = runtime && await readers.createProviderReadContext({ signal: lifetime }, runtime);
            if (!provider || !runtime) return refusal;
            handedOff = true;
            return await restartSessionWithConnectedAccount(request, { provider, purposeBindings: runtime.purposes,
              accountId: retained.authorization.binding.accountId, releaseAccount: retained.dispose });
          } finally {
            if (!handedOff) await retained.dispose().catch(() => logger.warn('[DAEMON] Failed to release requester Provider Action custody'));
          }
        } } : {}),
        postWorkflowDiscussionMessage: createApprovedWorkflowDiscussionPublisher({
          credentials, machineId: params.machineId, serverId: params.serverId,
          serverUrl: requesterAccountContext?.serverHttpBaseUrl ?? requesterRuntime?.bootstrap.serverHttpBaseUrl ?? params.serverBaseUrl,
          callerAuthority: executionContext?.authority,
          isApprovalExecutionOriginCurrent: invocationApprovalCurrentness,
          resolveCurrentMachineExecutionOriginContext: params.resolveCurrentMachineExecutionOriginContext,
          executeSourceAction: (sourceActionId, sourceInput, sourceContext) => executor.execute(sourceActionId, sourceInput, sourceContext),
          getClient: () => params.getApiMachineForSessions(),
        }),
        postAgentDiscussionMessage: async (request, options) => {
          if (options?.approvedActionReplay?.artifactId && !('operation' in request)) {
            const serverHttpBaseUrl = requesterAccountContext?.serverHttpBaseUrl
              ?? requesterRuntime?.bootstrap.serverHttpBaseUrl ?? params.serverBaseUrl;
            if (!invocationApprovalCurrentness) return { v: 1, ok: false, error: 'discussion_post_denied' };
            return await createApprovedDiscussionAgentPublisher({ credentials,
              machineId: params.machineId, serverId: params.serverId, serverUrl: serverHttpBaseUrl,
              isApprovalExecutionOriginCurrent: invocationApprovalCurrentness,
              publish: (publication, publicationOptions) => params.getApiMachineForSessions()?.postAgentDiscussionMessage(publication, publicationOptions)
                ?? Promise.resolve({ v: 1, ok: false, error: 'discussions_unavailable' }),
              executeSourceAction: (sourceActionId, sourceInput, sourceContext) => executor.execute(sourceActionId, sourceInput, sourceContext),
            })(request, { ...options, approvedActionReplay: options.approvedActionReplay,
              callerAuthority: executionContext?.authority,
              ...(executionContext?.requesterApprovalDecision ? { requesterApprovalDecision: executionContext.requesterApprovalDecision } : {}),
            });
          }
          if (options?.approvedActionReplay?.artifactId) {
            const publication = prepareApprovedDiscussionAgentPublication({ request, replay: options.approvedActionReplay });
            if (!publication) return { v: 1, ok: false, error: 'discussion_post_denied' };
            const serverHttpBaseUrl = requesterAccountContext?.serverHttpBaseUrl
              ?? requesterRuntime?.bootstrap.serverHttpBaseUrl ?? params.serverBaseUrl;
            return await relayDiscussionAgentPublication(credentials, serverHttpBaseUrl,
              publication, options.signal);
          }
          return postAgentDiscussionMessage ? await postAgentDiscussionMessage(request, options)
            : { v: 1, ok: false, error: 'discussion_post_denied' };
        },
        // The factory projects this sign-in for each call, nested ones included.
        credentials: custodyCredentials,
        ...(readOwnedMachine ? { readOwnedMachine } : {}),
        clientActionExecute: createClientActionReverseDispatcher(() => params.getApiMachineForSessions()),
        executeInvokingUiAction: createClientActionMachineRpcExecutor(params.getApiMachineForSessions),
        ...(observedServerIdentityId ? { machineRecipesRead: createMachineRecipeReadAction({
          homeId: observedServerIdentityId, machineId: params.machineId,
          ...(apiMachineForSessions ? { readMachineMetadataSnapshot: () => apiMachineForSessions.getMachineMetadataSnapshot() } : {}),
          acquirePluginRuntimeRegistryLease: acquireDaemonPluginRuntimeRegistryLease,
          isCurrent: async readContext => {
            const origin = await params.resolveCurrentMachineExecutionOriginContext?.(readContext.signal);
            if (!origin || origin.machineId !== params.machineId || origin.serverIdentityId !== observedServerIdentityId) return false;
            const ingress = resolveRequesterIngress(readContext);
            return !ingress?.machineAdmission || ingress.machineAdmission.machineId === params.machineId
              && Boolean(ingress.verifyMachineAdmissionCurrent && await ingress.verifyMachineAdmissionCurrent());
          },
        }) } : {}),
        ...(apiMachineForSessions ? { runActionOperation: request => {
          const ingress = resolveRequesterIngress(request.context);
          const authorization = request.context.externalActionExecutionAuthorization;
          // Exact replay reopens the Move's requester, while this factory may
          // still belong to approval.request.decide. Its private readers retire
          // when that decision returns the accepted handle. Bind the operation
          // to the reopened root's executor; runHostActionOperation retains that
          // root until settlement, including its canonical child Actions.
          const moveExecutor = request.actionId === 'projects.service.relocate'
            && authorization?.binding.actionId === request.actionId
            && (!requesterAccountContext || authorization.token !== requesterAccountContext.authorization.token
              || !sameStrictJsonValue(authorization.binding, requesterAccountContext.authorization.binding))
            ? authorization.requesterAccountExecutor : undefined;
          return apiMachineForSessions.runActionOperation({ ...request,
            ...(request.actionId === 'deployments.deploy' && deploymentDeps ? {
              recoverPendingDeployment: () => deploymentDeps.readPendingDeploymentRecovery(request.input, request.context),
            } : {}), context: { ...request.context,
            ...(ingress?.machineAdmission ? { machineAdmission: ingress.machineAdmission,
              verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent } : {}),
            ...(ingress?.requesterSessionBootstrap ? { requesterSessionBootstrap: ingress.requesterSessionBootstrap } : {}),
          }, ...(moveExecutor ? { execute: operation => moveExecutor.execute('projects.service.relocate', request.input, operation) } : {}) });
        } } : {}),
        prepareHostReviewedChildren: async request => {
          if (request.actionId === 'localServices.actions.restartManaged') {
            const ingress = resolveRequesterIngress(request.context);
            await localServicesActionFeatureGate.refresh();
            return createLocalServicesDaemonRestartPreparation({ routes: localServicesRuntimeActionRoutes,
              ingress, featureGate: localServicesActionFeatureGate })(request);
          }
          const deployment = await deploymentDeps?.prepareHostReviewedChildren(request);
          if (deployment) return deployment;
          if (!reachabilityHost || request.actionId !== 'machines.reachability.inspect'
            && request.actionId !== 'machines.reachability.configure') return null;
          const ingress = resolveRequesterIngress(request.context);
          if (!ingress) return {
            ok: false as const, errorCode: 'admission_unavailable', error: 'admission_unavailable',
          };
          return reachabilityHost.prepareMachineReachabilityReviewedChildren(request, ingress);
        },
        ...(reachabilityHost ? {
          machineReachabilityAction: async request => {
            const ingress = resolveRequesterIngress(request.context);
            if (!ingress || request.input.machineId !== params.machineId) return {
              ok: false as const, errorCode: 'admission_unavailable', error: 'admission_unavailable',
            };
            return reachabilityHost.executeMachineReachabilityAction(request, ingress);
          },
        } : {}),
        // This Machine's own setup plan. The combined setup owner routes each
        // target to it or to the Machine transport, for every enclosing Action.
        ...(apiMachineForSessions ? {
          receivingMachineSetupPlan: { machineId: params.machineId, plan: async request => {
            const origin = await params.resolveCurrentMachineExecutionOriginContext?.(request.signal ?? request.context.signal);
            if (!origin || origin.machineId !== params.machineId) return { ok: false as const, errorCode: 'target_unavailable', error: 'target_unavailable' };
            const ingress = resolveRequesterIngress(request.context);
            const { createMachineSetupPlanAction } = await import('@/machines/setup/machineSetupAction');
            return createMachineSetupPlanAction({ apiMachine: apiMachineForSessions, machineId: params.machineId,
              ...(externalActionInstallationIdentity ? { installation: externalActionInstallationIdentity } : {}),
              ...(deploymentDeps ? { appPreparation: {
                prepareDeploymentTemplateInstantiation: deploymentDeps.prepareDeploymentTemplateInstantiation,
                deploymentAction: deploymentDeps.deploymentAction,
                readArtifact: deploymentDeps.readSetupAppArtifact,
                readAppRuntime: context => {
                  const authorization = context.externalActionExecutionAuthorization;
                  const reader = authorization ? authorization.requesterAccountExecutor : executor;
                  if (!reader) return null;
                  return { execute: (actionId, input, readContext) => reader.execute(actionId, input, readContext),
                    isCurrent: async () => !context.signal?.aborted
                      && (!authorization || Boolean(await authorization.requesterAccountProjection?.isCurrent())) };
                },
              } } : {}),
              homeId: origin.serverIdentityId, acquirePluginRuntimeRegistryLease: acquireDaemonPluginRuntimeRegistryLease })({ ...request,
                context: { ...request.context, ...(ingress?.machineAdmission ? { machineAdmission: ingress.machineAdmission,
                  verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent } : {}) } });
          } },
        } : {}),
        ...(requesterAccountContext ? { savedSecretOperationContext: requesterAccountContext.savedSecretOperationContext }
          : requesterRuntime ? { savedSecretOperationContext: requesterRuntime.bootstrap.savedSecretOperationContext } : {}),
        ...(params.projectProviderModelsForAccount && providerProjectionAccount && (foreignProjectionAccount || observesInventoryModels) ? {
            projectModelsForAccount: async (request, actionContext) => {
              const account = await createProviderReadContext(actionContext);
              return account ? await params.projectProviderModelsForAccount!(request, account)
                : { status: 'error', error: createForegroundProviderError('provider_authorization_changed') };
            },
          } : observesInventoryModels && params.projectProviderModels ? {
            projectModelsForAccount: (request, actionContext) => params.projectProviderModels!(request, actionContext.signal, {
              callerInputAuthorization: actionContext.externalActionExecutionAuthorization,
            }),
          } : {}),
        ...(params.describeProviderForRequester ? { describeProviderForRequester: params.describeProviderForRequester } : {}),
        ...(foreignProjectionAccount ? {
            ...(params.executeProviderForAccount ? {
              executeProviderForAccount: async (request, actionContext) => {
                const account = await createProviderReadContext(actionContext);
                return account ? await params.executeProviderForAccount!(request, account)
                  : { status: 'error', error: createForegroundProviderError('provider_authorization_changed') };
              },
            } : {}),
          } : {}),
        ...(requesterRuntime
          ? { requesterSessionBootstrap: requesterRuntime.bootstrap,
              openRequesterSessionHere }
          : {}),
        ...(projectAction ? { projectAction } : {}),
        ...(deploymentDeps ? { deploymentAction: deploymentDeps.deploymentAction,
          deploymentTelemetrySet: deploymentDeps.deploymentTelemetrySet,
          deploymentRestore: deploymentDeps.deploymentRestore,
          deploymentBackupAction: deploymentDeps.deploymentBackupAction,
          projectReadinessRead: deploymentDeps.projectReadinessRead,
          prepareDeploymentEnvironmentCreate: deploymentDeps.prepareDeploymentEnvironmentCreate,
          deploymentTemplateInstantiate: deploymentDeps.deploymentTemplateInstantiate,
          deploymentMoveToRepository: deploymentDeps.deploymentMoveToRepository,
          prepareDeploymentTemplateInstantiation: deploymentDeps.prepareDeploymentTemplateInstantiation,
          resolveEnvironmentApprovalScope: deploymentDeps.resolveEnvironmentApprovalScope,
          prepareDeploymentAction: deploymentDeps.prepareDeploymentAction,
          prepareDeploymentTeardown: deploymentDeps.prepareDeploymentTeardown } : {}),
        ...(projectWorkerAction ? { projectWorkerAction: request => {
          const ingress = resolveRequesterIngress(request.context);
          const context: RpcActionExecutorContext | undefined = ingress ? { ...request.context,
            machineAdmission: ingress.machineAdmission,
            verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent,
            ...(ingress.callerInputAuthorization
              ? { externalActionExecutionAuthorization: ingress.callerInputAuthorization } : {}),
          } : request.context;
          return projectWorkerAction({ ...request, context });
        } } : {}),
        ...(apiMachineForSessions
          ? {
              projectDefinitionAction: request =>
                apiMachineForSessions.createProjectDefinitionAction(
                  params.serverId,
                  resolveRequesterIngress(request.context),
                )(request),
            }
          : {}),
        ...(apiMachineForSessions
          ? {
              ...(filesystemActionExecute ? { filesystemActionExecute: async (request: Parameters<NonNullable<ActionExecutorDeps['filesystemActionExecute']>>[0]) => {
                const ingress = resolveRequesterIngress(request.context);
                // Carry only the admitted receiving pair; the approved Action
                // keeps its original root, authority, input and cancellation.
                return await filesystemActionExecute({ ...request, context: { ...request.context,
                  ...(ingress?.machineAdmission && ingress.verifyMachineAdmissionCurrent ? {
                    machineAdmission: ingress.machineAdmission,
                    verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent,
                  } : {}),
                } });
              } } : {}),
              workspaceFilesReplace: apiMachineForSessions.createWorkspaceFileReplaceActionExecutor(params.serverId),
              workspaceFilesReplacePreview: apiMachineForSessions.createWorkspaceFileReplacePreviewActionExecutor(params.serverId),
              workspaceFilesExec: apiMachineForSessions.createWorkspaceFileExecActionExecutor(params.serverId),
              languageIntelligenceApply: apiMachineForSessions.createLanguageIntelligenceApplyActionExecutor(params.serverId),
              skillMachineActionExecute: apiMachineForSessions.createMachineSkillActionExecutor({ credentials,
                ...(requesterAccountContext ? { operationContext: requesterAccountContext.savedSecretOperationContext } : {}) }),
            }
          : {}),
        ...(getCurrentTurnWorkDepth ? { getCurrentTurnWorkDepth } : {}),
        readCredentials: requesterAccountContext
          // Admission and native-effect boundaries own fresh Home proof. Reading
          // this invocation's captured credentials only needs its live custody.
          ? async () => await (requesterAccountContext.isCustodyCurrent ?? requesterAccountContext.isCurrent)() ? credentials : null
          : requesterRuntime
          ? async () =>
              (await requesterRuntime.isCurrent())
                ? credentials
                : null
          // The installed replay and all its nested effects retain the same
          // Account/Home holder. Ambient profile changes belong to later work.
          : actionId === 'approval.request.decide' ? async () => credentials
          // An admitted API-token invocation acts with that token, which Home
          // verifies on every call. The stored profile is this Machine's
          // custodian, never the token's Account.
          : credentials.token === context?.externalActionExecutionAuthorization?.token
            && 'credentialId' in context.externalActionExecutionAuthorization.binding ? async () => credentials
          : async () => await readStoredCredentialsForServerId(params.serverId),
        ...(requesterAccountContext
          ? { actionsSettingsProvider: createSnapshotActionSettingsProvider(readRequesterAccountSnapshot, requesterAccountContext.savedSecretOperationContext) }
          : requesterRuntime
          ? {
              actionsSettingsProvider: createSnapshotActionSettingsProvider(() => requesterRuntime.readAccountSettingsSnapshot(), requesterRuntime.bootstrap.savedSecretOperationContext),
            }
          : {}),
        serverId: params.serverId,
        serverApiUrl: requesterAccountContext?.serverHttpBaseUrl ?? params.serverBaseUrl,
        machineId: params.machineId,
        ...(managedPolicyAction
          ? { hostActionApprovalLifetime: managedPolicyAction.hostActionApprovalLifetime,
              ...(managedPolicyAction.managedPolicyOperation ? { managedPolicyOperation: managedPolicyAction.managedPolicyOperation } : {}) }
          : {}),
        ...(observedServerIdentityId
          ? { serverIdentityId: observedServerIdentityId }
          : {}),
        ...(params.resolveServerFeaturesSnapshot
          ? {
              resolveServerFeaturesSnapshot:
                params.resolveServerFeaturesSnapshot,
            }
          : {}),
        ...(externalActionInstallationIdentity
          ? {
              externalActionMachineRequestPrivateKey:
                externalActionInstallationIdentity.privateKey,
              externalActionMachineInstallationId:
                externalActionInstallationIdentity.installationId,
            }
          : {}),
        pluginActionExecutionOwner: 'current_process',
        organizationPolicy: configuration.organizationPolicy,
        // Admitted Account custody owns portable Account Actions, including
        // preparation reads before a reviewed child Action is dispatched.
        ...(usesAccountPluginRealm(actionId, context) ? { accountPluginActions: true as const } : {}),
        ...(params.pluginChangeService ? { pluginChangeService: params.pluginChangeService } : {}),
        revalidatePluginActionCallerMaterialization: async (reference) => {
          const lease = await acquireDaemonPluginRuntimeRegistryLease();
          try {
            const current = lease.resolveCurrentPluginMaterializationRef?.(reference.pluginId) ?? null;
            return current !== null && arePluginMachineMaterializationRefsEqual(current, reference);
          } finally { await lease.release(); }
        },
        revalidatePluginActionCallerOccurrence: async (caller) => {
          const lease = await acquireDaemonPluginRuntimeRegistryLease();
          try {
            const current = lease.registry.readPluginOccurrenceId?.(caller.pluginId);
            return current != null && current === caller.occurrenceId
              && lease.registry.isPluginOccurrenceCurrent?.(caller.pluginId, current) === true;
          } finally { await lease.release(); }
        },
        managedMachineAction: managedPolicyAction?.managedMachineAction ?? nativeManagedMachineAdapter,
        // Once the acquire returns, its sign-in follow belongs to this installed daemon's Account,
        // even though the finite approval request has released its private credential context.
        managedAcquireSignInCustody: {
          credentials: params.credentials,
          readExecutorMachine: params.readMachine,
          signal: shutdownCancellationDomains.daemonWorkSignal,
          isCurrent: async () => sameStoredCredentials(params.credentials, await readStoredCredentialsForServerId(params.serverId)),
        },
        acquireSessionIsolationSandbox: nativeManagedMachineAdapter.acquireSessionIsolationSandbox,
        acquireWorkflowPlacement: nativeManagedMachineAdapter.acquireWorkflowPlacement,
        machinePresetPrepare: nativeManagedMachineAdapter.preparePreset,
        ...(fallbackRuntimeActionExecute
          ? { runtimeActionExecute: async request => {
              const family = resolveRuntimeActionExecutionFamily(request.actionId);
              if (family !== 'localServices' && family !== 'browser') {
                return fallbackRuntimeActionExecute(request);
              }
              const ingress = resolveRequesterIngress(request.context);
              if (!ingress) return fallbackRuntimeActionExecute(request);
              if (family === 'browser') {
                const context: RpcActionExecutorContext = { ...request.context,
                  machineAdmission: ingress.machineAdmission,
                  verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent,
                  ...(ingress.callerInputAuthorization
                    ? { externalActionExecutionAuthorization: ingress.callerInputAuthorization } : {}),
                };
                return fallbackRuntimeActionExecute({ ...request, context });
              }
              await localServicesActionFeatureGate.refresh();
              return createLocalServicesDaemonRuntimeActionExecutor({
                routes: localServicesRuntimeActionRoutes,
                ingress,
                featureGate: localServicesActionFeatureGate,
              })(request);
            } }
          : {}),
        prepareLocalServiceStartApproval: async ({ input, context, executeCanonicalAction }) => {
          const ingress = resolveRequesterIngress(context);
          await localServicesActionFeatureGate.refresh();
          const prepare = localServicesRuntime.launcherRoutes.prepareStartApproval;
          if (!ingress || !prepare || !localServicesActionFeatureGate.isEnabled('localServices.launcher')) return {
            ok: false, errorCode: 'approval_context_unavailable', error: 'approval_context_unavailable',
          };
          return prepare(input, ingress, context, executeCanonicalAction);
        },
        machineGuardAction: async request => {
          const apiMachine = params.getApiMachineForSessions();
          return apiMachine ? apiMachine.executeMachineGuardAction(request)
            : { ok: false, errorCode: 'scope-retired', error: 'scope-retired' };
        },
        ...(params.restoreManagedWorkflowWorkspaceSource ? { restoreManagedWorkflowWorkspaceSource: params.restoreManagedWorkflowWorkspaceSource } : {}),
        resolveWorkflowRequesterFolder: async (context, work, signal) => {
          const authorization = context.externalActionExecutionAuthorization;
          const ingress = resolveRequesterIngress(context);
          const attribution = projectRpcRequesterWorkAttribution(ingress ?? { callerInputAuthorization: authorization }, params.serverId)
            ?? requesterSpawnCustody?.attribution;
          const homeServerIdentityId = authorization?.binding.serverIdentityId ?? requesterSpawnCustody?.homeServerIdentityId;
          return attribution && homeServerIdentityId ? await params.resolveRequesterWorkFolder?.({ bootstrap: { attribution,
            homeServerIdentityId, savedSecretOperationContext: { machineAdmission: ingress?.machineAdmission } } }, work, signal) : undefined;
        },
        ...(params.workflowAcceptedAuthorizationCurrentness
          ? {
              workflowAcceptedAuthorizationCurrentness:
                params.workflowAcceptedAuthorizationCurrentness,
            }
          : {}),
        invokeContributedAction: request => externalActionContributedInvoker!({ ...request,
          context: { ...request.context, ...(apiMachineForSessions ? {
            prepareFileDownload: apiMachineForSessions.createFileDownloadPublisher(params.serverId, request.context),
          } : {}) },
        }, credentials, executeAdmittedSessionCollectorRead),
        targetActionApprovalReplay: invocationContributedApprovalReplay!,
        isApprovalExecutionOriginCurrent: replayApprovalCurrentness,
        prepareApprovalExecutionAuthorization: prepareInvocationApprovalExecutionAuthorization,
        ...(requesterAccountContext && actionId === 'approval.request.decide'
          && (replay?.artifactId || input && typeof input === 'object' && 'artifactId' in input && typeof input.artifactId === 'string')
          ? { bindApprovedApiTokenExecution: execute => createApprovedApiTokenExecutionPreparer({
              requester: requesterAccountContext,
              artifactId: replay?.artifactId ?? (input as { artifactId: string }).artifactId,
              authority: executionContext?.authority,
              ...(executionContext?.surface ? { surface: executionContext.surface } : {}),
              ...(executionContext?.signal ? { signal: executionContext.signal } : {}),
              execute,
            }) } : {}),
        listContributedActionDefinitions:
          externalActionContributedDefinitionLister!,
        inputTypeDeps: createCommittedInputTypeDeps(),
        ...(hostExternalSessionAction ? { hostExternalSessionAction } : {}),
        ...(params.externalSessionPluginAdmissionOwner
          ? {
              externalSessionPluginAdmissionOwner:
                params.externalSessionPluginAdmissionOwner,
            }
          : {}),
        ...(sessionSpawnDirectTargetTransport
          ? { sessionSpawnDirectTargetTransport }
          : {}),
        ...(apiMachineForSessions
          ? {
              sessionActionRpcTransport: async (request) => {
                if (request.executionAuthorization) {
                  return await apiMachineForSessions.callSessionActionRpc(request);
                }
                const current = isSessionActionCallerCurrent
                  ? await isSessionActionCallerCurrent()
                  : await isSessionCallerCurrent({
                      caller: request.origin.caller,
                      signal: request.signal,
                    });
                if (!current)
                  throw Object.assign(new Error('target_unavailable'), {
                    code: 'target_unavailable',
                  });
                return await apiMachineForSessions.callSessionActionRpc(
                  request,
                );
              },
              machineActionDirectTargetTransport: {
                machineId: params.machineId,
                get workflowRunId() { return workflowReplayRequester?.context.executionRunWorkflowRunId ?? undefined; },
                hasWorkflowApprovalRequester: context => readWorkflowReplayRequester(context) !== undefined,
                prepareRequesterCredentials: apiMachineForSessions.prepareRequesterCredentials,
                keepRunSignIns: (sessionId, requesterAccountId, signIns) => keepSignInsForSessionRuns(
                  findTrackedSessionByHappySessionId(params.trackedSessionsByKey?.values() ?? [], sessionId), requesterAccountId, signIns),
                // The request that asked may end first: its signal never reaches the Run's own requester.
                acquireInstalledRequester: async admission => {
                  const prepared = await prepareInstalledRequester?.(admission.actorAccountId, undefined, admission);
                  return prepared ? lendRequesterSessionBootstrap(prepared) : null;
                },
                sessionDelete: async request => {
                  const ingress = resolveRequesterIngress(request.context);
                  if (!ingress) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
                  return apiMachineForSessions.executeSessionDeleteAction(request, ingress);
                },
                workspaceSyncPreflightTarget: async (request, context) => {
                  const ingress = resolveRequesterIngress(context.localActionContext ?? executionContext);
                  if (!ingress?.machineAdmission || !ingress.verifyMachineAdmissionCurrent) {
                    throw Object.assign(new Error('target_unavailable'), { code: 'target_unavailable' });
                  }
                  return apiMachineForSessions.preflightWorkspaceSyncRelationshipTarget(request, { ...context, ...ingress });
                },
                machineSetupUpdatesApply: async request => {
                  if (request.input.machineId !== params.machineId)
                    return { ok: false as const, errorCode: 'target_mismatch', error: 'target_mismatch' };
                  const origin = await params.resolveCurrentMachineExecutionOriginContext?.(request.signal ?? request.context.signal);
                  if (!origin || !externalActionInstallationIdentity || origin.machineId !== params.machineId)
                    return { ok: false as const, errorCode: 'target_unavailable', error: 'target_unavailable' };
                  const ingress = resolveRequesterIngress(request.context);
                  const { createMachineSetupUpdatesAction } = await import('@/machines/setup/machineSetupUpdatesAction');
                  return createMachineSetupUpdatesAction({ apiMachine: apiMachineForSessions, machineId: params.machineId,
                    homeId: origin.serverIdentityId, installation: externalActionInstallationIdentity, ownerRemainder })({ ...request,
                      context: { ...request.context, ...(ingress?.machineAdmission ? { machineAdmission: ingress.machineAdmission,
                        verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent } : {}) } });
                },
                machineSetupRemove: async request => {
                  if (request.input.machineId !== params.machineId)
                    return { ok: false as const, errorCode: 'target_mismatch', error: 'target_mismatch' };
                  const origin = await params.resolveCurrentMachineExecutionOriginContext?.(request.signal ?? request.context.signal);
                  if (!origin || !externalActionInstallationIdentity || origin.machineId !== params.machineId)
                    return { ok: false as const, errorCode: 'target_unavailable', error: 'target_unavailable' };
                  const ingress = resolveRequesterIngress(request.context);
                  const { createMachineSetupRemoveAction } = await import('@/machines/setup/machineSetupAction');
                  return createMachineSetupRemoveAction({ apiMachine: apiMachineForSessions, machineId: params.machineId,
                    homeId: origin.serverIdentityId, installation: externalActionInstallationIdentity, ownerRemainder })({ ...request,
                      context: { ...request.context, ...(ingress?.machineAdmission ? { machineAdmission: ingress.machineAdmission,
                        verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent } : {}) } });
                },
                machineSetupApply: async request => {
                  const target = request.input.targets[0];
                  if (request.input.targets.length !== 1 || !target || target.machineId !== params.machineId
                    || request.input.machineId !== target.machineId || request.input.homeId !== target.homeId) {
                    return { ok: false as const, errorCode: 'target_mismatch', error: 'target_mismatch' };
                  }
                  const origin = await params.resolveCurrentMachineExecutionOriginContext?.(request.signal ?? request.context.signal);
                  if (!origin || !externalActionInstallationIdentity || origin.machineId !== params.machineId)
                    return { ok: false as const, errorCode: 'target_unavailable', error: 'target_unavailable' };
                  const ingress = resolveRequesterIngress(request.context);
                  const { createMachineSetupAction } = await import('@/machines/setup/machineSetupAction');
                  return createMachineSetupAction({ apiMachine: apiMachineForSessions, machineId: params.machineId,
                    homeId: origin.serverIdentityId, installation: externalActionInstallationIdentity, ownerRemainder, ingress })({ ...request, input: target,
                      context: { ...request.context, ...(ingress?.machineAdmission ? { machineAdmission: ingress.machineAdmission,
                        verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent } : {}) } });
                },
                machineServiceAction: request => apiMachineForSessions.executeMachineServiceAction(request),
                // Same receiving lifecycle owner as the startup factory; never re-enter Machine RPC,
                // which would lose this invocation's approval origin.
                machineReboot: request => {
                  const ingress = resolveRequesterIngress(request.context);
                  return apiMachineForSessions.executeMachineRebootAction({ ...request, context: { ...request.context,
                    ...(ingress?.machineAdmission ? { machineAdmission: ingress.machineAdmission,
                      verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent } : {}) } });
                },
                openProject: async (input, context) => {
                  const ingress = resolveRequesterIngress(context);
                  if (!ingress?.machineAdmission || !ingress.verifyMachineAdmissionCurrent) {
                    return { kind: 'refused', code: 'machine_admission_required' };
                  }
                  return await apiMachineForSessions.callProjectOpen({ input, rpcContext: ingress,
                    context: { ...context, machineAdmission: ingress.machineAdmission,
                      verifyMachineAdmissionCurrent: ingress.verifyMachineAdmissionCurrent } });
                },
                invoke: async (method, request, options) => {
                  const ingress = resolveRequesterIngress(options?.localActionContext ?? executionContext);
                  const approvedStep = readWorkflowReplayRequester(options?.localActionContext);
                  return await apiMachineForSessions
                    .invokeLocalMachineAction(method, request, { ...options,
                      // The step that asked is still waiting: its Agent's questions go to it, as without an Ask.
                      ...(approvedStep ? readHeldWorkflowStepInteraction(approvedStep) : {}),
                      ...(ingress ? { rpcContext: ingress } : {}),
                      ...(options?.localActionContext ?? ingress?.localActionContext
                        ? { localActionContext: options?.localActionContext ?? ingress?.localActionContext } : {}),
                    });
                },
              },
            }
          : {}),
        ...(apiMachineForSessions
          ? {
              machineAdmissionTransport: async (request, options) =>
                await apiMachineForSessions.enqueueSessionPendingByMachine(
                  request,
                  options,
                ),
            }
          : {}),
        transcriptFollowLeaseRegistry:
          externalActionTranscriptFollowLeaseRegistry!,
      }));
      const executeAccepted = async (acceptedContext: RpcActionExecutorContext | undefined) => {
        const release = requesterAccountContext?.retain();
        try {
          const authorization = acceptedContext?.externalActionExecutionAuthorization;
          if (authorization) {
            acceptedContext = { ...acceptedContext,
              externalActionExecutionAuthorization: decorateRequesterAuthorization(authorization),
            };
          }
          const signedPersonInvocation = requesterAccountContext?.invocation;
          const signedSessionId = signedPersonInvocation?.caller.kind === 'host'
            && signedPersonInvocation.authority === 'present_user'
            ? signedPersonInvocation.defaultSessionId : undefined;
          if (acceptedContext && openRequesterSessionHere) {
            if (requesterRuntime) {
              acceptedContext = { ...acceptedContext, openRequesterSessionHere };
            } else if (signedSessionId && actionId === ACTION_INVOKE_ACTION_ID_V1) {
              acceptedContext = { ...acceptedContext, openRequesterSessionHere: async (sessionId, signal) =>
                sessionId === signedSessionId ? await openRequesterSessionHere(sessionId, signal) : undefined };
            }
          }
          if (!confidential && !replay && !preparation && actionId === REVIEW_START_ACTION_ID_V1) {
            await pluginRuntimeController.recoverFailedAccountCensus(acceptedContext?.signal);
          }
          // Preparation admits on this same factory and custody; its result
          // travels through settle, and a settled refusal is also returned here.
          const prepareAccepted = async (settle: NonNullable<typeof preparation>['settle']): Promise<ActionExecuteResult> => {
            const prepared = await executor.prepare(actionId, input, acceptedContext, preparation?.options);
            settle(prepared);
            return prepared.kind === 'settled' ? prepared.result : { ok: true, result: null };
          };
          const secretAnswer = actionId === 'approval.request.decide' ? requesterAccountContext?.secretAnswer : undefined;
          const answerRequestedSecret = async (answer: NonNullable<typeof secretAnswer>): Promise<ActionExecuteResult> => {
            const continuation = await projectRequestedSecretAnswer({ answer, decision: input,
              accountEncryptionMode: requesterAccountContext!.accountEncryptionCurrentness.mode,
              readRequest: artifactId => decisionApprovalStore!.approvalsGet({ artifactId, serverId: null }) });
            return 'ok' in continuation ? continuation : await executor.continueConfidentialApprovalRequest(continuation, acceptedContext);
          };
          const execute = () => confidential
            ? executor.continueConfidentialApprovalRequest(confidential.input, acceptedContext)
            : replay ? executor.replayApprovedApprovalRequest(replay, replayIngress)
              : preparation ? prepareAccepted(preparation.settle)
                : secretAnswer ? answerRequestedSecret(secretAnswer)
                : executor.execute(actionId, input, acceptedContext);
          return requesterAccountContext
            ? await runWithServerHttpBaseUrl(requesterAccountContext.serverHttpBaseUrl,
              execute)
            : await execute();
        } catch (error) {
          const failure = parseActionExecuteFailure(error);
          if (failure?.errorCode === 'admission_unavailable' && failure.effectAttempted === false) return failure;
          throw error;
        } finally {
          if (poolRequesterLaunch && !poolLaunchTransferred) {
            await poolRequesterLaunch.then(prepared => prepared?.cleanupOnFailure()).catch(error => {
              logger.warn('[DAEMON] Pool launch requester custody cleanup failed', { errorClass: error instanceof Error ? error.name : 'unknown' });
            });
          }
          await composerAttachmentLease?.release();
          await timeApprovalPhase('approval.daemon.requester_release', () => release?.());
          await workflowReplayRequester?.release();
        }
      };
      // Native owners, including Project finite execution, attach observation
      // after approval. Recording an Ask here caches its receipt as execution.
      if (admittedBackupSetup && executionContext) {
        return await invokeHostAdmittedSignedReviewedChildV1({
          ...admittedBackupSetup, context: executionContext,
          execute: (_input, issuedContext) => executeAccepted(issuedContext),
        });
      }
      return await executeAccepted(executionContext);
    }), replay?.artifactId, context?.actionRequestId);
    return {
      execute: (actionId, input, context) => invoke(actionId, input, context),
      // A Session source admits an Agent start once, before Home signs its root,
      // through the same requester custody and credentialed factory as execution.
      prepare: async (actionId, input, context, options) => {
        let prepared: ActionPrepareResult | undefined;
        const result = await invoke(actionId, input, context, undefined, undefined, undefined,
          { ...(options ? { options } : {}), settle: value => { prepared = value; } });
        return prepared ?? { kind: 'settled', result };
      },
      observeSessionBirth: async (actionInput, context) => {
        const { observeExternalSessionBirth } = await import('@/session/creation/observeExternalSessionBirth');
        return runWithServerHttpBaseUrl(requesterAccountContext?.serverHttpBaseUrl ?? params.serverBaseUrl,
          () => observeExternalSessionBirth({ credentials: projectInstalledCredentialsForCall(custodyCredentials,
            context?.externalActionExecutionAuthorization), actionInput, context }));
      },
      // Keep the private operand on its existing continuation owner, with the same
      // captured Home, native dependencies and requester lifetime as ordinary admission.
      continueConfidentialApprovalRequest: (input, context) => invoke('approval.request.decide', undefined,
        context, undefined, { input }),
      // The existing replay owner loads and rechecks the immutable native origin;
      // the fresh reviewer context supplies custody, not a replacement native root.
      replayApprovedApprovalRequest: (args, machineIngress) => invoke('approval.request.decide', undefined,
        { ...(args.signal ? { signal: args.signal } : {}),
          ...(args.callerAuthority ? { authority: args.callerAuthority } : {}) }, args, undefined, machineIngress),
    };
  };
  return createExternalActionExecutor;
}
