import { readOwnAccountXWingPublicKey } from '@/api/encryption/resourceDataKey';
import { projectSessionHostHomeFeatures } from '@/features/sessionHostHomeFeatures';
import { renewStoredCredentialsForActiveHome } from '@/auth/refreshStoredCredentials';
import { rejectUnavailableSessionInputV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { resolveConnectedAccountStatusConsentContext } from './connectedServices/consent/connectedAccountStatusConsent';
import { createCliPrivateLabelActionOpener } from '@/api/privateLabels';
import { readSessionTargetHolderArtifacts } from '@/subprocess/supervision/sessionHolderTargetArtifacts';
import { readSessionCreationCorrespondence } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { resolveExistingSessionAttachContext } from './sessionEncryption/resolveExistingSessionAttachContext';
import { fetchSessionByIdCompat, fetchSessionListQueryPage } from '@/session/transport/http/sessionsHttp';
import { createManagedCheckoutOccupancyQuery, readManagedCheckoutAccountUse, type ManagedCheckoutAccountUsePass } from './sessions/readManagedCheckoutAccountUse';
import { readManagedTargetWorkspaceUse } from './sessions/sessionTargetWorkspaces';
import { currentWorkspaceSource } from '@/workspaces/source/workspaceSource';
import { createArchivedManagedCheckoutExitRetry } from './sessions/subscribeArchivedManagedCheckoutCleanup';
import { retireManagedSessionCheckout } from '@/scm/workspace/retireManagedSessionCheckout';
import { publishDaemonHostEvent } from './events/publishDaemonHostEvent';
import { MACHINE_SERVICE_OBSERVED_HOST_EVENT_V1 } from '@happier-dev/protocol/plugins/events/machineServiceObservationV1';
import { readRequesterAccountActionContext } from './sessionEncryption/requesterAccountActionContext';
import { enableLocalSessionRpcCalls } from '@/session/transport/rpc/localSessionRpcChannel';
import { createServiceExportMachineForward } from './peer/iroh/serviceExportMachineForward';
import { observeSourceRuntimeDependencies } from '@happier-dev/cli-common/sourceRuntimeEntries';
import { combineRecordingStorageOwners, type RecordingStorageOwner } from './recording/service';
import { randomUUID } from 'node:crypto';
import { writeSync } from 'node:fs';
import { createDaemonMcpRequestAuthForTest } from './connectedServices/requestAuth/createDaemonMcpRequestAuthForTest';
import { homedir, hostname } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { serializeAxiosErrorForLog } from '@/api/client/serializeAxiosErrorForLog';
import { HomeClientCertificateFailureReasonSchema, type DaemonHomeRouteObservation } from '@happier-dev/protocol/diagnostics/doctorSnapshot';
import type { ReadinessProbeResult } from '@happier-dev/connection-supervisor';
import { DaemonHomeReadinessError } from './peer/iroh/failureClassification';
import { createManagedActivityInventory, createLiveWorkProducerGroup, type LiveWorkProducerV1 } from './lifecycle/managedActivity';
import { projectDaemonRequesterWorkAttribution } from './lifecycle/requesterWorkAttribution';
import { createExecutionRunLiveWorkProducer } from './executionRunRegistry';
import type { ManagedTargetRequesterV1 } from '@happier-dev/protocol/machines/managed/managedPolicyV1';
import { createDaemonManagedMachinePolicyRuntime, readManagedMachinePolicyCensus } from './startup/managedMachinePolicyRuntime';
import { createRecoveredSessionMachineControlReconciler } from './sessions/reconcileRecoveredSessionMachineControl';
import { settleRequesterPendingSessionPreparationRefusal } from './sessions/pendingSessionActivationRecovery';
import { readHttpStatus } from '@/api/client/httpStatusError';
import type { ApiMachineClient, ApiMachineClientLifecycleDependencies } from '@/api/apiMachine';
import { buildActionExecutorContextForRpc } from '@/rpc/handlers/_actionDispatchAdapter';
import { installDaemonMachineAdmissionTransport } from './machineAdmissionTransport';
import { adoptSessionSecretFiles, createSessionSecretRequestTargetResolver } from './sessions/sessionSecretRequests';
import { createClientActionReverseDispatcher } from '@/session/actions/clientActionReverseDispatch';
import { TrackedSession } from './types';
import { readTrackedSessionDirectory } from './sessions/readTrackedSessionDirectory';
import { MachineMetadata } from '@/api/types';
import type { SpawnSessionResult } from '@/session/shared/spawnSessionContract';
import { prepareProjectOpenReceiptPersistence, type RetainedProjectOpenReceipt } from './actionOperations/projectOpenReceiptPersistence';
import { logger } from '@/ui/logger';
import { startEventLoopFreezeWatch } from '@/utils/diagnostics/eventLoopFreezeWatch';
import { DAEMON_STDERR_LOG_PATH_ENV } from '@/utils/logs/logRetention';
import { configuration } from '@/configuration';
import { formatProcessOwnerTag, PROCESS_OWNER_ENV_KEY } from '@/processes/ownerTag';
import {
  createSpawnConnectedServicesTeamResourceCatalogResolver,
  resolvePurposeTeamCredentialBindingIntentsFromHome,
} from '@/session/services/spawnConnectedServicesDefaults';
import { createDaemonKeepAwake } from './resources/daemonKeepAwake';
import { createDaemonStorageVitalsBindings } from './resources/createDaemonStorageVitalsBindings';
import { projectStorageProcessUse } from './resources/projectStorageProcessUse';
import { createDaemonGuard, readAdmittedDaemonGuardPolicy } from './guard/createDaemonGuard';
import { createGuardSessionRestoration } from './guard/sessionRestoration';
import { createGuardSessionAccess } from './guard/sessionAccess';
import { isGuardMemoryScarce, type GuardPolicyWorkPlan } from './guard/guardRuntime';
import { WARM_SESSION_HOST_IDLE_RSS_BYTES } from '@happier-dev/protocol/machines/resources/machineResourcesPolicyV1';
import { createLeftBehindActuator, readLeftBehindRestoration } from './guard/actuators/leftBehind';
import { createIdleTerminalPolicy } from './guard/idleTerminalPolicy';
import { createGuardNotifications } from './guard/notifications';
import { createMachineMaintenance } from './lifecycle/machineMaintenance';
import { systemTasksCapability } from '@/capabilities/registry/toolSystemTasks';
import { runRemoteCliUpdateTask } from '@happier-dev/protocol/system/tasks/spec';
import { readCliUpdateFactsForThisCli } from '@/cli/runtime/update/cliUpdateFacts';
import { maybeRefreshCliUpdateCacheInBackground } from '@/cli/runtime/update/autoUpdateNotice';
import { createSessionMemoryCeiling, type SessionMemoryCeilingReadTarget } from './platform/linux/sessionMemoryCeiling';
import { waitForChangeOrDeadline } from './lifecycle/waitForChangeOrDeadline';
import { processRef } from './processes/view/processRef';
import { readSessionRowsPredecessorHistory, tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { withCliReadRecoveryHistory } from '@/api/client/accountKvJsonTransport';
import { createReadGuardFacts } from './guard/readGuardFacts';
import { createLinuxPssReader } from '@/processes/census/linux';
import { readLinuxProcFile } from '@/processes/census/linuxProcfs';
import { readGuardSessionTitle } from './guard/readGuardSessionTitle';
import { readCurrentSessionEligibility } from './guard/sessionEligibility';
import { browserClose } from './guard/actuators/browserClose';
import { serviceStop } from './guard/actuators/serviceStop';
import { sessionStop as stopGuardSession } from './guard/actuators/sessionStop';
import { createComputerSessionStop, createGuardSessionRunnerStop } from './guard/actuators/sessionRunnerStop';
import { applySessionMemoryCeilingOverrideToMetadata, readSessionMemoryCeilingOverride } from '@happier-dev/protocol/machines/guard/sessionGuardStateV1';
import { updateSessionMetadataForTarget } from '@/session/services/updateSessionMetadataForTarget';
import { createCredentialedAccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import { createMachineVitalsAlerts } from './vitals/alerts/machineVitalsAlerts';
import { readMachineVitalsWorkingSessionCount } from './vitals/alerts/dispatchMachineVitalsAlertNotification';
import { dispatchActiveAccountMachineVitalsAlertNotificationAsync } from './vitals/alerts/activeAccountNotification';
import { createDaemonStorageRoutes, type DaemonStorageRoutes } from '@/rpc/handlers/storage';
import { projectWorkspaceRefV1, workspaceAddressFromRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { readMachineProjectWorkspaceRefs } from '@/workspaces/readMachineProjectWorkspaceRefs';
import type { VoiceInferenceWorkerHandle } from './voiceInference/voiceInferenceWorker';
import type { DaemonPublicVoiceModelPackRuntime } from './voiceInference/publicModelPacks/runtime';
import type { BrowserRecordingDaemonRuntime } from './browser/recording/runtime';
import { scmWorktreeMutationActivity } from '@/scm/worktreeMutationActivity';
import packageJson from '../../package.json' with { type: 'json' };
import { getEnvironmentInfo } from '@/ui/getEnvironmentInfo';
import {
  buildHappyCliSubprocessLaunchSpec,
  pruneHappyCliRunnerSnapshots,
} from '@/utils/spawnHappyCLI';
import { projectPath } from '@/projectPath';
import { resolveRunningCliRuntimeIdentity } from '@/packagedRuntime/resolveRunningCliRuntimeIdentity';
import {
  acquireDaemonLock,
  clearDaemonStateForLockOwner,
  releaseDaemonLock,
  readStoredCredentials,
  readStoredCredentialsForServerId,
  sameStoredCredentials,
  type StoredCredentials,
  writeDaemonStateForLockOwner,
  accountKeyUseChangedAfterStart,
} from '@/persistence';

import { reattachTrackedSessionsFromMarkers } from './sessions/reattachFromMarkers';
import { createSkillStore } from '@/prompts/skills/store/skillStore';
import { timeWebLatencyPhase } from '@/daemon/externalActions/webLatencyTrace';
import { createSkillUsageRecorder } from '@/prompts/skills/store/skillUsage';
import { readSkillLibraryDigests } from '@/prompts/skills/library/readSkillLibraryContent';
import { listSessionMarkers } from './sessionRegistry';
import { equalProcessStart, processOwnerKey } from './processes/ownership/types';
import { resolveProcessOwnerRequester } from './processes/ownership/resolveProcessOwnerRequester';
import { createProcessActionExecutor } from './processes/actions/processActionExecutor';
import { createMachineProcessesView, type MachineProcessesView } from './processes/view/createMachineProcessesView';
import { readProcessRoleCatalog } from '@/processes/classification/processRoleCatalog';
import { reconstructEndedSessionProcessRoot, type HappierProcessRootSource } from './processes/roots/listHappierProcessRoots';
import type { createLeftBehindPass } from './processes/leftBehind/leftBehindPass';
import { resolveLiveRunnerSnapshotFingerprints } from './sessionRunnerRuntime/resolveLiveRunnerSnapshotFingerprints';
import { createDefaultTerminalHostAdapterInventory } from '@/integrations/terminal/host/defaultAdapters';
import { createOnHappySessionWebhook } from './sessions/onHappySessionWebhook';
import type { SessionAttachCleanupByKey, SpawnResourceCleanupByKey } from './sessions/cleanupSessionResources';
import { createAcceptedSessionWorkspaceRegistration } from './sessions/registerAcceptedSessionWorkspace';
import { supportsSessionListCheckoutWorkspaceSelectionV1 } from '@happier-dev/protocol/sessions/listing/query';
import { createMachineSessionProjectReclassification, subscribeMachineSessionProjectReclassification } from './sessions/reclassifyMachineSessionProjects';
import { subscribeActiveProjectAccountRowsSnapshot } from '@/workspaces/projectAccountRows';
import { getServerProfile, resolveServerProfileHomeIdentityId } from '@/server/serverProfiles';
import { reconcileAgentRuntimeRestartDisposition } from './sessions/reconcileAgentRuntimeRestartDisposition';
import { findTrackedSessionByHappySessionId } from './sessionEncryption/requesterSessionAccountContextCustody';
import { createDaemonSessionHandoffMetadataBridge } from './sessions/createDaemonSessionHandoffMetadataBridge';
import { startDaemonHeartbeatLoop } from './lifecycle/heartbeat';

import { initialMachineMetadata } from './machine/metadata';
import { createDaemonShutdownController } from './lifecycle/shutdown';
import { getDaemonAgentInstallJobOwner } from '@/capabilities/installJobs/agentInstallJobOwner';
import { installDaemonAcpCatalogHydrationObserver, readActiveAcpCatalog } from '@/agent/acp/catalog/hydrateAcpCatalog';
import { sweepRemovedAgentInstalls } from '@/agent/acp/catalog/registry/sweepRemovedAgentInstalls';
import { isAgentInstallTargetInUse } from '@/agent/acp/catalog/registry/managedAgentInstalls';
import { createBeforeShutdownDrain } from './lifecycle/createBeforeShutdownDrain';
import { createDaemonAdmissionDrain } from './lifecycle/admissionDrain';
import { createAccountKeyReplacement, takeAccountKeyReceived } from './identity/accountKeyReplacement';
import { isWaitingForAccountKey } from './identity/waitingForAccountKey';
import { startDaemonRuntimeBootstrap } from './startup/startDaemonRuntimeBootstrap';
import { captureNativePublicProfileRefresh } from './account/nativePublicProfileRefreshActions';
import type { SingleFlightIntervalLoopHandle } from './lifecycle/singleFlightIntervalLoop';
import { createRequesterSessionRuntimeContext } from './sessionEncryption/createRequesterSessionRuntimeContext';
import { resolveRequesterSessionRuntimeDirectories } from './sessionEncryption/requesterSessionRuntimeDirectories';
import type { AdmittedRequesterSessionBootstrap, RequesterSessionRuntimeContext } from './sessionEncryption/requesterSessionCredentials';
import { createRequesterSessionRuntimeContextResolver, resolveRequesterSessionBootstrapFromCustody, bindRequesterSessionRuntimeMachineAdmissionCurrentness, listRequesterSessionCredentialBindings, releaseUnretainedRequesterSessionRuntimeContext } from './sessionEncryption/requesterSessionCredentials';
import { notifyActiveAccountConnectedServicesProjection } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { warmDaemonAccountCatalogs } from './startup/warmDaemonAccountCatalogs';
import { getActiveProjectAccountRowsSnapshot, readProjectAccountRows } from '@/workspaces/projectAccountRows';
import { readGuardCeilingCapability } from './platform/linux/systemdUserResourceGovernor';
import { resolveFilesystemAccessPolicy } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemAccessPolicy';
import {
  isCurrentTrackedSession,
  trackedSessionForSingleSessionProcess,
  type SessionTrackingKey,
} from '@/daemon/sessions/sessionTrackingKey';
export { buildTmuxSpawnConfig, buildTmuxWindowEnv } from './platform/tmux/spawnConfig';
import { SPAWN_SESSION_ERROR_CODES } from '@/session/shared/spawnSessionContract';
import { resolveWaitForAuthConfig } from './startup/waitForAuthConfig';
import { acquireDaemonStartupLock } from './startup/acquireDaemonStartupLock';
import { waitForInitialCredentials } from './startup/waitForInitialCredentials';
import { createDaemonSelfVitalsReader } from './diagnostics/daemonEventLoopStallMonitor';
import { ensureDaemonStartupOwnership } from './startup/ensureDaemonStartupOwnership';
import { settleDaemonOptionalCapability, type DaemonOptionalCapabilityResult } from './startup/optionalCapabilities';
import { createDaemonCleanupAndShutdown } from './startup/createDaemonCleanupAndShutdown';
import { releaseDaemonOwnershipAfterFatal } from './lifecycle/cleanupAndShutdown';
import type { AutomationWorkerHandle } from './automation/automationWorker';
import type { MachineRoleActivationRuntime } from './roles/machineRoleActivation';
import { createDaemonConnectivityCoordinator } from './connection/createDaemonConnectivityCoordinator';
import { sanitizeConnectedServiceDiagnosticError } from './connectedServices/runtimeAuth/sanitizeConnectedServiceDiagnosticString';
import type { ConnectedServiceRefreshCoordinator } from './connectedServices/refresh/ConnectedServiceRefreshCoordinator';
import { settleQualifiedConnectedAccountRenewals } from './connectedServices/refresh/refreshQualifiedConnectedAccount';
import type { ConnectedServiceQuotasCoordinator } from './connectedServices/quotas/ConnectedServiceQuotasCoordinator';
import { ConnectedServiceRuntimeRegistry } from './connectedServices/runtimeRegistry/registry';
import type { DaemonServerWorkScheduler } from './serverWork';
import type { ConnectedServiceQuotasLoopHandle } from './connectedServices/quotas/startConnectedServiceQuotasLoop';
import { getReleaseRingCatalogEntry } from '@happier-dev/release-runtime/releaseRings';
import { ConnectedServiceBindingsV2IngressSchema } from '@happier-dev/protocol/connect/connected-service-bindings';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { readServerEnabledBit } from '@happier-dev/protocol/features/serverEnabledBit';
import type { ConnectedServiceId } from '@happier-dev/protocol';
import { trimCliProcessAllocator } from '@/packagedRuntime/installables/resolveCliIrohNative';
import { releaseDaemonAllocatorEnvironment } from './runtime/daemonAllocatorEnvironment';
import { resolveDaemonServiceIrohRelayConfig } from './service/resolveDaemonServiceIrohRelayConfig';
import { readHomeApplicationCarrierEligibilityFromEnv } from '@happier-dev/cli-common/homeEnrollment';
import { readOrCreateInstallationIdentity } from './identity/store';
import { createInstalledProjectFiniteRuntime } from './startup/createInstalledProjectFiniteRuntime';
import {
  startPluginWebhookDaemonWorkerV1,
  type PluginWebhookDaemonWorkerHandleV1,
} from '@/plugins/runtime/webhooks/pluginWebhookDaemonWorker';
import { attachPluginWebhookDaemonWakeV1 } from '@/plugins/runtime/webhooks/pluginWebhookDaemonWake';
import { resolveDaemonServiceLabelFromEnv, resolveDaemonTakeoverRequestedFromEnv, resolveDaemonStartupSourceFromEnv } from '@/daemon/ownership/daemonOwnershipMetadata';
import { DaemonOwnershipConflictError } from '@/daemon/ownership/DaemonOwnershipConflictError';
import { resolveDaemonOwnershipConflictExitCode } from '@/daemon/ownership/resolveDaemonOwnershipConflictExitCode';
import type { startDaemonSessionControlRuntime as StartDaemonSessionControlRuntime } from './startup/startDaemonSessionControlRuntime';
import { prepareDaemonBootstrapContext } from './startup/prepareDaemonBootstrapContext';
import { clearDaemonRegistryConfigsAfterLock } from '@/deployments/secrets/environmentRegistryConfig';
import { createDaemonMachineBootstrapRuntime } from './startup/createDaemonMachineBootstrapRuntime';
import { LOCAL_SERVICE_PUBLIC_PREVIEW_REVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions';
import { listOwnServerTemporaryDomainRoutesForHost } from '@/deployments/targets/ownServer/ownServerTemporaryDomainRoutes';
import type { LocalServicePublicPreviewRoutes } from './local/services/public/routes';
import type { createProductionDaemonWorkflowRuntime } from './workflows/daemonRuntime';
import { createKeptWorkflowAccountRenewal, observeOwnAgentsKeptElsewhere } from './workflows/renewKeptWorkflowAccounts';
import { prepareWorkflowSessionRequester, runObservedWorkflowSessionStartup } from './workflows/workflowSessionStartup';
import { startsOnInstalledSignIn } from './sessionEncryption/ownMachineAccountKeys';
import { createMachineSessionSpawnRpcHandler } from '@/session/actions/sessionLifecycleActions';
import { createRequesterAccountOperationContext } from './externalActions/executionAdmission';
import { normalizeSpawnSessionNonceResolution } from '@happier-dev/protocol/sessions/spawnSessionNonce';
import { ACTION_OPERATION_RPC_METHODS_V1, ACTION_OPERATION_RPC_METHODS_V2 } from '@happier-dev/protocol/actions/operations/v1';
import { isWorkflowRuntimeEnabled } from './automation/workflowFeatureGate';
import type { ProductionDaemonWorkspaceSyncRuntime } from './startup/createProductionDaemonWorkspaceSyncRuntime';
import { createDaemonWorkspaceSyncRuntimeCustody } from './startup/daemonWorkspaceSyncRuntimeCustody';
import { createProjectWorkerAdmission } from '@/workspaces/execution/projectWorkerAdmission';
import { createProjectWorkerMemorySource } from '@/workspaces/execution/projectWorkerMemorySource';
import { createProjectWorkerAction } from '@/workspaces/execution/projectWorkerAction';
import { createProjectNativeIo } from '@/workspaces/projectSetup/projectNativeIo';
import { readProjectFiniteIngressRefusal } from '@/workspaces/projectSetup/projectFiniteAction';
import { readSavedHttpHomeIdentityIds } from '@/api/client/savedHttpHomeAnswer';
import { captureServerHttpBaseUrl, resolveActiveHomeHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { readInstallationIdentityIfExistsSync } from './identity/store';
import { prepareDaemonPluginRemoval } from './startup/prepareDaemonPluginRemoval';
import type { ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import { cleanupDaemonHomeMachineWorkspace } from './startup/daemonHomeMachineWorkspaceCleanup';
import { createSshTunnelSupervisor } from './ssh/tunnels';
import { createConnectedServiceGroupHomeCleanupScheduler } from './connectedServices/homes/createConnectedServiceGroupHomeCleanupScheduler';
import { createConnectedServiceMaterializedHomeCleanupScheduler, sanitizeStoppedConnectedServiceMaterializedHome } from './connectedServices/materialize/cleanup/createConnectedServiceMaterializedHomeCleanupScheduler';
import { readRetainedConnectedServiceMaterializationKeys } from './connectedServices/materialize/cleanup/readRetainedConnectedServiceMaterializationKeys';
import { resolveConnectedServicesMaterializationBaseDir } from './connectedServices/materialize/resolveConnectedServicesMaterializationBaseDir';
import { createDaemonMachineRpcRouteAttachmentCache } from './machineRpcRouteAttachments';
import { createDaemonMachineReachabilityRoutes } from '@/machines/reachability/createDaemonMachineReachabilityRoutes';
import { createMachineVitalsSampler, type MachineVitalsSampler } from './vitals/createMachineVitalsSampler';
import { registerMachineVitalsLiveStream } from './vitals/registerMachineVitalsLiveStream';
import { machineNativeEffectAdmission } from './local/services/launch/machineNativeEffectAdmission';
import { machineServiceAdmissionFailure } from './local/services/launch/machineServiceFailure';
import { createMachineVitalsReader } from './vitals/createMachineVitalsReader';
import { createMinuteHistoryStore } from './vitals/history/minuteHistoryStore';
import { createMachineResourceSummary, type MachineResourceSummary } from './resources/machineResourceSummary';
import { createMachineResourcesPolicyRuntime, type MachineResourcesPolicyRuntime } from './resources/machineResourcesPolicy';
import { createDaemonMachineRolesRuntime, type MachineRolesRuntime } from './roles/machineRolesRuntime';
import { machineRoleCatalogFromPluginsV1, projectPublishedMachineRolesV1 } from '@happier-dev/protocol/machines/roles/machineRolesV1';
import { bindMachineRoleAdmission } from '@/plugins/projection/registry/builtIn/machineRoles';
import { createPersistedTakeoverAdmissionWaiter } from './spawn/persistedTakeoverAdmission';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import type { RpcActionExecutor } from '@/rpc/handlers/_actionDispatchAdapter';
import type { SessionSpawnDirectTargetTransport } from '@/session/actions/createCliActionDeps';
import type {
  ExternalSessionPersistedTakeoverAdmissionOwner,
} from '@/session/actions/externalSessions/persistedTakeoverAdmission';
import type {
  ExternalSessionPluginAdmissionOwner,
} from '@/session/actions/externalSessions/pluginExternalSessionAdmissionOwner';
import type { LocalServiceInventoryRoutes } from './local/services/inventory/routes';
import { createMachineLiveStreamCaptureRegistry } from './peer/mediation/stream';
import { createSimulatorInputLeaseManager } from './devices/simulator/lease';
import type {
  AgentExternalSessionsManagedEndpointReadHost,
} from '@/session/external/agentExternalSessionsInvocation';
import type {
  ManagedServiceSessionBaseUrlResolver,
  ManagedServiceSessionClientAccessResolver,
} from '@/plugins/runtime/invocation/services/managedServiceEndpointProjection';
import { createBoundMachineTargetResolver, createCurrentMachineExecutionOriginContextResolver, readMachineHomeId } from '@/api/machine/resolveCurrentMachineExecutionOriginContext';
import { createServerUrlServerFeaturesSnapshotStore, readServerFeaturesSnapshot } from '@/features/serverFeaturesSnapshotStore';
import { startServerFeaturesSnapshotRefreshLoop } from './serverFeaturesSnapshotRefreshLoop';
import { resolveMachineConnectionHandover } from './lifecycle/requestDaemonSelfRestart';
import { createDaemonPeerMediationObservabilityRuntime } from './machine/peerMediationObservabilityRuntime';
import { resolvePeerMediationTrustRoots as resolvePeerMediationTrustRootsFromSnapshot } from './peer/mediation/resolvePeerMediationTrustRoots';
import { readSavedHttpHomeWait } from './homeRouteStatus';
import type { DaemonMachineIrohRuntime } from './peer/iroh/daemonMachineIrohRuntime';
import { prepareDaemonMachineIrohRuntime, createNativeRuntimeAbsentProviderBrokerError } from './startup/prepareDaemonMachineIrohRuntime';
import { createWorkspaceMachineCarrierTunnelOpen } from './peer/iroh/workspaceMachineCarrierTunnelOpen';
import { createProviderBrokerMachineCarrierTunnelOpen } from './peer/iroh/providerBrokerMachineCarrierTunnelOpen';
import {
  applyDaemonHomeDescriptorRefresh,
  prepareDaemonHomeIrohTransport,
  readExactProfileHomeMachineRelayUrls,
  resolveCurrentDaemonHomeProfile,
  type DaemonHomeTransport,
} from './peer/iroh/daemonHomeIrohTransport';
import { resolveCurrentCliHomeTarget } from '@/server/homeTarget';
import { createDaemonSessionMutationCustody } from './connectedServices/usageLimitRecovery/createDaemonUsageLimitRecoveryMutationCustody';
import { installPeerMediationObservabilityRuntimeActionContextProvider } from './peer/mediation/observability/runtimeActionContextProvider';
import {
  requestDaemonSelfRestartWithLockHandoff,
  resolveDaemonSelfRestartEnvironment,
} from './lifecycle/requestDaemonSelfRestartWithLockHandoff';
import {
  readDaemonRestartVerifyPollMs,
  readDaemonRestartVerifyTimeoutMs,
} from './startupWaitDefaults';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { startDaemonExternalSessionIdentityBackfill } from './startup/externalSessionIdentityBackfill';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { acquireAuthoritativePluginRuntimeRegistryLease, PluginDaemonRuntimeUnavailableError } from '@/plugins/runtime/reload/runtimeLease';
import { readAdmittedAgentCatalogSnapshotForRequest } from '@/agent/catalog/snapshot';
import { resolveLegacyPluginGenerationRoot } from '@/plugins/store/pathLayout';
import type { DaemonPluginChangeOwner } from '@/plugins/daemon/changeService';
import { createDaemonPluginRuntimeOwner, createDaemonPluginTransferRpcResolver } from '@/plugins/daemon/runtimeOwner';
import { createMachineMcpEventConnector } from '@/mcp/events/connectMachineMcpEventServer';
import { createDaemonMachineAdminAccessRoutes } from '@/machines/adminAccess/createDaemonMachineAdminAccessRoutes';
import { createAgentIsolationNativeReadinessQualification } from './agentIsolation/agentIsolationReadiness';
import { isHostAgentIsolationPolicyUnread } from './agentIsolation/agentIsolationLaunchPolicy';
import { createMachineIsolationReadinessSignal, resolveRequesterWorkFolder } from './agentIsolation/sessionPreparation';
import { createDaemonAgentIsolationEffects } from './agentIsolation/createDaemonAgentIsolationEffects';
import { resolveAgentIsolationSharedLaunchCli } from './agentIsolation/memberCliRuntime';
import { createDaemonPluginDevelopmentReviewApprovalPublisher } from '@/plugins/daemon/developmentReviewApproval';
import { createCliApprovalsArtifactStore } from '@/session/actions/approvals/artifactStore';
import { createCliRegistryHostV1 } from '@/registries/createCliRegistryHost';
import { startBackgroundRegistryUpdateCheck } from '@/registries/updates/startBackgroundRegistryUpdateCheck';
import { createRequiredPluginInstaller } from '@/plugins/daemon/requiredPlugins';
import { createCliRegistryUpdateCheck } from '@/registries/updates/createCliRegistryUpdateCheck';
import { createClientActionMachineRpcExecutor } from '@/plugins/runtime/invocation/actions/clientActionMachineRpc';
import { createMachinePluginDaemonDatabaseLimitsPolicy } from '@/plugins/runtime/context/daemonDatabaseLimitsPolicy';
import { createDaemonPluginAvailabilityReporter } from '@/plugins/availability/daemonReporter';
import { createDaemonPluginRegistryProjectionInvalidation } from './pluginRegistryProjectionInvalidation';
import { readTrackedSessionRequester } from './sessionEncryption/requesterSessionAccountContextCustody';
import { withTrackedSessionRpc, withTrackedSessionRpcContext } from './sessionEncryption/withTrackedSessionRpc';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { createExternalSessionHostOperationOwner } from '@/session/external/hostOperationOwner';
import {
  resolveFirstPartyQualifiedConnectedAccountServiceForLegacyServiceId,
} from '@/plugins/projection/registry/connectedAccountPurposeCompatibility';
import { createDaemonConnectedAccountPurposeBindingRuntime } from './connectedServices/purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime';
import { createConnectedAccountActionTeamResourceCatalogReader } from './connectedServices/purposeBindings/actionTeamResourceCatalog';
import { createTeamCredentialBrokerActionExecutor } from '@/providers/broker/teamCredentialActionExecution';
import { createTeamCredentialBrokerWatcherRead } from '@/providers/broker/teamCredentialBrokerWatcherRead';
import { withTeamCredentialActionRuntime } from '@/providers/broker/teamCredentialActionRuntime';
import { createTeamCredentialBrokerActionPurposeExecutor } from '@/providers/broker/teamCredentialActionClient';
import { openTeamCredentialProviderBroker } from '@/api/client/providerBrokerApi';
import { createDefaultPluginInstallationPublisherHeader } from '@/plugins/installations/publisherProof';
import { PROVIDER_BROKER_OPEN_HTTP_PATH_V1 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import { PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1 } from '@happier-dev/protocol/plugins/installations/manifests';
import { PluginError } from '@happier-dev/plugin-sdk';
import {
  createDaemonTeamCredentialDirectMaterialReconciler,
  subscribeTeamCredentialDirectMaterialAccountChanges,
  subscribeTeamCredentialDirectMaterialSourceChanges,
  type TeamCredentialDirectMaterialWakeReason,
  type TeamCredentialDirectMaterialSourceWake,
} from './connectedServices/directMaterial/daemonTeamCredentialDirectMaterialReconciler';
import { createRequesterTeamCredentialDirectMaterialClient } from './connectedServices/directMaterial/teamCredentialDirectMaterialClient';
import { createTeamCredentialNativeHomeCredentialReconciler } from './connectedServices/stateSharing/reconcileTeamCredentialNativeHomeCredentials';
import { createAccountServerActionDeps } from '@/api/accountServerActionDeps';
import { projectMachineRequesterDisplayIdentities, readAccountIdsWithFullMachineAccess } from '@/api/machine/machineRequesterDisplayIdentities';
import { createProviderCatalogAdmissionError, readProviderSettingsForCli } from '@/providers/settings/read';
import { prepareProviderConnectionsCatalogForCli } from '@/providers/settings/hydrate';
import type { ProviderBrokerApplicationBindingV1, ProviderBrokerRelayApplicationBindingV1 } from '@happier-dev/protocol';
import type { ProviderBrokerSourceApplicationBindingV1 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import { resolveTeamCredentialExternalRequestPolicy, resolveTeamCredentialResourceTestRequestPolicy } from '@/providers/broker/externalRequestPolicy';
import type { TeamCredentialResourceSummaryV1 } from '@happier-dev/protocol/teams';
import {
  revalidateExternalProviderBrokerAuthorization,
  resolveRunnerCredentialSelectionCurrentness,
} from '@/providers/broker/daemonProviderBrokerRuntime';
import { createTeamCredentialQuotaContributionReader } from '@/providers/broker/teamCredentialQuotaRead';
import { readTeamCredentialBrokerResource, startDaemonProviderBrokerRuntimeWithCustody } from '@/providers/broker/startDaemonProviderBrokerRuntimeWithCustody';
import { projectTeamCredentialNativeProviderSourceAuthority } from '@/providers/broker/teamCredentialNativeProviderSource';
import {
  createConnectedServicesBrokerSourceMemberSelect,
  createConnectedServicesBrokerSourceOpen,
} from '@/providers/broker/connectedServicesSource';
import {
  createTeamCredentialBrokerSourceOwner,
} from '@/providers/broker/teamCredentialBrokerSourceOwner';
import { isSameTeamCredentialBrokerApplication } from '@/providers/broker/teamCredentialModelCatalog';
import { resolveTeamCredentialBrokerRequestPolicy } from '@/providers/broker/requestPolicySnapshot';
import {
  createProviderConnectionBrokerSourceOpen,
  isProviderConnectionDirectSourceCurrent,
  materializeProviderConnectionDirectCredential,
  resolveAdmittedProviderConnectionDirectSourceSnapshot,
} from '@/providers/broker/providerConnectionSource';
import { createProviderConnectionTeamCredentialSourceSnapshot } from '@/providers/broker/teamCredentialSourceSnapshot';
import { createTeamCredentialShareAdmission, subscribeTeamCredentialShareChanges } from '@/providers/broker/teamCredentialShareAdmission';
import { readTeamCredentialShares } from '@/providers/broker/readTeamCredentialShares';
import { createProviderConnectionHttpTransport } from '@/providers/broker/providerConnectionHttpTransport';
import { createAccountConnectionBrokerSourceOpen, retireAccountConnectionBrokerSource } from '@/providers/broker/accountConnectionSource';
import { openAccountConnectionProviderBrokerAccess, reportAccountConnectionProviderBrokerOpenFailure } from '@/providers/broker/accountConnectionClient';
import { createDaemonAccountConnectionManagedConsumerOpen } from './providers/accountConnectionManagedConsumerComposition';
import { collectProviderConnectionDnsEvidence } from '@/providers/registry/dnsEvidence';
import { resolveProviderContributionRegistryView } from '@/providers/registry';
import { createProviderOperationLifetime } from '@/providers/operationLifetime';
import {
  getActiveAccountSettingsSnapshot,
} from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { hydrateSavedSecretCatalog } from "@/settings/secrets/savedSecretCatalogRead";
import { createManagedProviderExplicitStartCustody } from '@/providers/connections/publicManagedRuntimeStart';
import { createManagedProviderOperationAuthority } from './connectedServices/purposeBindings/managedProviderOperationAuthority';
import { createConnectedAccountRequestAuthSubjectRegistry } from './connectedServices/requestAuth/ConnectedAccountRequestAuthSubjectRegistry';
import { resolveQualifiedPurposeBindingSnapshotForAgentSpawn } from './connectedServices/requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import { createProviderRedactionLease } from '@/providers/spawn/redaction';
import { createDaemonSessionTeamCredentialNativeOpen, createDetachedRunTeamCredentialProviderBindingPreparer, openDaemonSessionTeamCredentialProviderBinding, readDaemonSessionTeamCredentialNativeBinding } from './providers/sessionTeamCredentialProviderBindingComposition';
import { createDaemonSessionTeamCredentialNativeRelease, releaseDaemonSessionTeamCredentialNativeBindings } from './providers/sessionTeamCredentialNativeLifetime';
import { SessionTeamCredentialLaunchUnavailableError } from '@/session/services/sessionTeamCredentialLaunchError';
import {
  createCurrentRuntimeProviderOperationsSource,
  type RuntimeProviderOperationsProducer,
} from '@/providers/runtimeServices';
import {
  createConnectedAccountDaemonConfigurationOwner,
  createConnectedAccountDaemonRuntime,
} from './connectedServices/ConnectedAccountDaemonRuntime';
import {
  createActiveAccountSettingsConnectedAccountSecrets,
  createQualifiedConnectedAccountDaemonPersistence,
} from './connectedServices/qualifiedConnectedAccountDaemonPersistence';
import {
  createQualifiedConnectedAccountEstablishedRuntimeOwner,
} from './connectedServices/qualifiedConnectedAccountEstablishedRuntimeOwner';
import {
  createQualifiedConnectedAccountAttemptTransactionAdapters,
} from './connectedServices/qualifiedConnectedAccountAttemptTransactionAdapters';
import {
  reconcileConnectedServicesProjectionForPluginConsumers as reconcileProjectionAndInvalidateConnectedAccounts,
} from './connectedServices/purposeBindings/reconcileConnectedServicesProjectionForPluginConsumers';
import {
  listQualifiedConnectedAccountGroupsV4,
  listQualifiedConnectedAccountsV4,
  readQualifiedConnectedAccountGroupV4,
  resolveQualifiedConnectedAccountAtomicV4Negotiation,
  resolveQualifiedConnectedAccountRemovalReviewNegotiation,
  resolveQualifiedConnectedAccountPeerClass,
  resolveQualifiedConnectedAccountPeerOperationTransport,
} from '@/api/client/qualifiedConnectedAccountApi';

function resolvePositiveIntEnv(raw: string | undefined, fallback: number, bounds: { min: number; max: number }): number {
  const value = (raw ?? '').trim();
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(bounds.max, Math.max(bounds.min, parsed));
}

export function resolveDaemonRuntimeId(processEnv: NodeJS.ProcessEnv = process.env,
  retained: readonly RetainedProjectOpenReceipt[] = [], fallbackRuntimeId?: string): string {
  const inheritedRuntimeId = String(processEnv.HAPPIER_DAEMON_RUNTIME_ID ?? '').trim();
  return inheritedRuntimeId || retained.find(receipt => receipt.setupRestartResult !== undefined
    && receipt.snapshot.state === 'running' && receipt.setupRestartRuntimeId)?.setupRestartRuntimeId || fallbackRuntimeId || randomUUID();
}

function resolveDaemonPluginRecoveryRequestedFromEnv(
  processEnv: NodeJS.ProcessEnv = process.env,
): boolean {
  return String(processEnv.HAPPIER_DAEMON_PLUGIN_RECOVERY ?? '').trim() === '1';
}

export async function startDaemon(
  options: Readonly<{ takeover?: boolean; pluginRecovery?: boolean }> = {},
): Promise<void> {
  process.env[PROCESS_OWNER_ENV_KEY] = formatProcessOwnerTag({ happierHomeDir: configuration.happyHomeDir,
    owner: { kind: 'happier' } });
  // glibc already applied the daemon's allocator settings at exec; no child process inherits them.
  releaseDaemonAllocatorEnvironment(process.env);
  const accountKeyReceived = takeAccountKeyReceived(process.env);
  // This process is the daemon its Session hosts admit on the same-machine Session RPC channel.
  enableLocalSessionRpcCalls();
  // We don't have cleanup function at the time of server construction
  // Control flow is:
  // 1. Create promise that will resolve when shutdown is requested
  // 2. Setup signal handlers to resolve this promise with the source of the shutdown
  // 3. Once our setup is complete - if all goes well - we await this promise
  // 4. When it resolves we can cleanup and exit
  //
  const { requestShutdown, resolvesWhenShutdownRequested } = createDaemonShutdownController({
    beforeAccountRetirement: () => pluginReloadController.retireResourceWatches(),
  });
  const homeTransportCancellation = new AbortController();
  let approvalRecovery: Promise<void> | undefined;
  let stopTailscaleTransferServeLifecycle: (() => Promise<void>) | undefined;
  let publicProfileRefreshHandle: SingleFlightIntervalLoopHandle | null = null;
  void resolvesWhenShutdownRequested.then(() => homeTransportCancellation.abort());

  if (process.env[DAEMON_STDERR_LOG_PATH_ENV]) {
    writeSync(2, `Detached daemon PID: ${process.pid}\n`);
  }
  logger.debug('[DAEMON RUN] Starting daemon process...');
  // Which bytes this daemon is about to run. `startedWithCliVersion` is identical across
  // every bundle built from the same package version, so it cannot distinguish a current
  // build from one an earlier package build left in the checkout; this line can.
  const runningRuntime = resolveRunningCliRuntimeIdentity();
  logger.infoFile(
    `[DAEMON RUN] Runtime ${runningRuntime.tree ?? 'unknown'} ${runningRuntime.entrypoint ?? '(unresolved)'}`
    + ` built ${runningRuntime.builtAt ?? '(unverified)'}`,
  );
  logger.debugLargeJson('[DAEMON RUN] Environment', getEnvironmentInfo());

  const isInteractive = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const { waitForAuthEnabled, waitForAuthTimeoutMs } = resolveWaitForAuthConfig(process.env);

  let daemonLockHandle: Awaited<ReturnType<typeof acquireDaemonLock>> = null;
  let stopObservingDependencies = () => {};
  let daemonStateOwner: Parameters<typeof writeDaemonStateForLockOwner>[1] | null = null;
  const publishHomeRoute = (homeRoute: DaemonHomeRouteObservation): void => {
    if (!daemonLockHandle || !daemonStateOwner || isDeepStrictEqual(daemonStateOwner.homeRoute, homeRoute)) return;
    const state = { ...daemonStateOwner, homeRoute };
    if (writeDaemonStateForLockOwner(daemonLockHandle, state)) daemonStateOwner = state;
    else requestShutdown('exception', 'daemon_state_publication_ownership_lost');
  };
  const isWaitingForSavedHttpHome = (
    readiness: ReadinessProbeResult,
  ): readiness is Extract<ReadinessProbeResult, { status: 'server_unreachable' | 'retry_later' }> =>
    (readiness.status === 'server_unreachable' || readiness.status === 'retry_later')
    && readSavedHttpHomeIdentityIds(configuration.activeServerId, resolveActiveHomeHttpBaseUrl()).length > 0;
  const observeProtectedHomeRefusal = (readiness: ReadinessProbeResult): void => {
    if (readiness.status === 'ready' || readiness.status === 'auth_failed') return;
    const failure = readiness.status === 'server_unreachable' ? readiness.failure : undefined;
    if (failure?.code === 'invalid_home_proxy_configuration') {
      publishHomeRoute({ carrier: null, proxyReason: failure.code });
      return;
    }
    if (failure?.code === 'client_certificate_unavailable') {
      const reason = HomeClientCertificateFailureReasonSchema.safeParse(failure.reason);
      if (reason.success) publishHomeRoute({ carrier: null, certificateReason: reason.data });
      return;
    }
    if (failure?.retryable !== false || isWaitingForSavedHttpHome(readiness)) publishHomeRoute(readSavedHttpHomeWait(readiness));
  };
  const observeReadyHomeRoute = (route: DaemonHomeTransport): void => {
    publishHomeRoute(route.carrier === 'standard' ? { carrier: 'standard' } : {
      carrier: 'iroh',
      ...(route.selectionReason === 'client_certificate_missing' ? { certificateReason: 'missing' } : {}),
    });
  };
  let machineVitals: MachineVitalsSampler | null = null;
  let machineVitalsAlerts: ReturnType<typeof createMachineVitalsAlerts> | null = null;
  let processLeftBehindPass: ReturnType<typeof createLeftBehindPass> | null = null;
  let machineResourceSummary: MachineResourceSummary | null = null;
  let machineResourcesPolicy: MachineResourcesPolicyRuntime | null = null;
  // The Machine's role set (OWNER-RULINGS 2026-11-12). Role registration (P03-HANDLER-SPLIT) reads activeRoles().
  let machineRoles: MachineRolesRuntime | null = null;
  let releaseMachineRoleAdmission: (() => void) | null = null;
  let machineProcessesView: MachineProcessesView | null = null;
  let daemonKeepAwake: ReturnType<typeof createDaemonKeepAwake> | null = null;
  let daemonGuard: Awaited<ReturnType<typeof createDaemonGuard>> | null = null;
  let stopProviderAccountSettings: (() => Promise<void>) | null = null;
  const shutdownProviderAccountSettings = async () => {
    await stopProviderAccountSettings?.().catch(stopError =>
      logger.warn('[DAEMON RUN] Agent Account settings shutdown failed', stopError));
    stopProviderAccountSettings = null;
  };
  let sessionCeiling: ReturnType<typeof createSessionMemoryCeiling> | undefined;
  let guardSessionRestoration: ReturnType<typeof createGuardSessionRestoration> | null = null;
  let storageRoutes: DaemonStorageRoutes | null = null;
  const workspaceSyncRuntimeCustody =
    createDaemonWorkspaceSyncRuntimeCustody<ProductionDaemonWorkspaceSyncRuntime & Pick<ApiMachineClientLifecycleDependencies, 'createProjectFiniteRuntime' | 'readProjectFiniteLoad'>>();
  let projectWorkerAdmission: ReturnType<typeof createProjectWorkerAdmission> | null = null;
  let projectWorkerAction: ActionExecutorDeps['projectWorkerAction'];
  const requesterServiceForwards = new Map<string, Set<Readonly<{ close(): Promise<void> }>>>();
  const closeRequesterServiceForwards = async (accountId: string) => {
    const forwards = requesterServiceForwards.get(accountId);
    requesterServiceForwards.delete(accountId);
    if (forwards) await Promise.all([...forwards].map(forward => forward.close()));
  };
  let serviceExportTunnels: import('./peer/mediation/tunnel/registerRoutes').ServiceExportTunnelOwner | undefined;
  let machineIrohRuntime: DaemonMachineIrohRuntime | null = null;
  let homeIrohTransport: DaemonHomeTransport | null = null;
  const preparedIrohState: {
    machine: DaemonMachineIrohRuntime | null;
    home: DaemonHomeTransport | null;
    failedStartupCleanup: (() => Promise<void>) | null;
  } = { machine: null, home: null, failedStartupCleanup: null };
  let stopMachineIrohAcceptor: () => Promise<void> = async () => {};
  let refreshMachinePeerMediationEndpointPublication: (() => Promise<unknown>) | null = null;
  const stopWorkspaceSyncRuntime = workspaceSyncRuntimeCustody.stop;
  let runtimeId = resolveDaemonRuntimeId(process.env);
  const startupSource = resolveDaemonStartupSourceFromEnv(process.env);
  const serviceLabel = resolveDaemonServiceLabelFromEnv(process.env);
  const takeoverRequested = options.takeover ?? resolveDaemonTakeoverRequestedFromEnv(process.env);
  const pluginRecoveryRequested = options.pluginRecovery
    ?? resolveDaemonPluginRecoveryRequestedFromEnv(process.env);
  if (pluginRecoveryRequested) {
    logger.warn(
      '[PLUGIN RUNTIME] Recovery startup is skipping externally installed plugin activation; disable, remove, or repair the faulty plugin before a normal restart.',
    );
  }
  const publicReleaseChannel = getReleaseRingCatalogEntry(configuration.publicReleaseRing)
    .publicLabel;

  // One plugin-runtime retirement for every daemon exit: ordinary shutdown drains through it, a
  // self-restart runs it after handover, and the fatal startup exit runs it, so daemon-custody
  // managed services never outlive their owner.
  const disposePluginRuntimeRegistry = async (options?: Readonly<{ retainProjectServices?: boolean }>) => {
    await pluginReloadController.shutdown({
      timeoutMs: resolvePositiveIntEnv(
        process.env.HAPPIER_DAEMON_PLUGIN_RUNTIME_SHUTDOWN_TIMEOUT_MS,
        5_000,
        { min: 0, max: 60_000 },
      ),
      ...(options?.retainProjectServices ? { retainProjectServices: true } : {}),
    });
  };
  let apiMachineForSessions: ApiMachineClient | null = null;
  const daemonSelfVitals = createDaemonSelfVitalsReader();
  const stopFreezeWatch = startEventLoopFreezeWatch('daemon', (fields) => {
    logger.warnLocalFile('[Event loop] Freeze detected', fields);
  }, {
    readActiveOperations: () => apiMachineForSessions?.getActiveRpcHandlerExecutions()
      .map(({ method }) => method).filter(method => /^[a-zA-Z][a-zA-Z0-9_.-]*$/.test(method)) ?? [],
    onSample: daemonSelfVitals.sample,
  });
  try {
    const ownershipGate = await ensureDaemonStartupOwnership({
      takeoverRequested,
      startupSource,
      runtimeId,
    });
    if (ownershipGate.action === 'exit') {
      return;
    }

    // Publish local ownership before authentication or Home transport can wait.
    // The same lock and state owner govern startup, the live listener and cleanup.
    daemonLockHandle = await acquireDaemonStartupLock();
    if (!daemonLockHandle) return;
    const startupState = {
      pid: process.pid,
      httpPort: 0,
      startedAt: Date.now(),
      startedWithCliVersion: configuration.currentCliVersion,
      startedWithPublicReleaseChannel: publicReleaseChannel,
      ...(runningRuntime.entrypoint ? { startedWithRuntimeEntrypoint: runningRuntime.entrypoint } : {}),
      ...(runningRuntime.builtAt ? { startedWithRuntimeBuiltAt: runningRuntime.builtAt } : {}),
      runtimeId,
      startupSource,
      ...(serviceLabel ? { serviceLabel } : {}),
      machineControlReady: false,
      daemonLogPath: logger.logFilePath,
    };
    if (!writeDaemonStateForLockOwner(daemonLockHandle, startupState)) {
      throw new Error('Daemon startup lost lifecycle ownership before publication');
    }
    daemonStateOwner = startupState;

    const credentialsGate = await waitForInitialCredentials({
      isInteractive,
      waitForAuthEnabled,
      waitForAuthTimeoutMs,
      credentialsPath: configuration.privateKeyFile,
      readCredentials: readStoredCredentials,
      releaseDaemonLock: async handle => {
        if (daemonStateOwner) clearDaemonStateForLockOwner(handle, daemonStateOwner);
        await releaseDaemonLock(handle);
      },
      resolvesWhenShutdownRequested,
      logger,
      daemonLockHandle,
    });
    if (credentialsGate.action === 'exit') {
      await releaseDaemonOwnershipAfterFatal({ daemonLockHandle, daemonStateOwner });
      logger.flushSync();
      process.exit(credentialsGate.exitCode);
      return;
    }
    if (credentialsGate.action === 'shutdown') {
      return;
    }
    daemonLockHandle = credentialsGate.daemonLockHandle;

    const bootstrapContext = await prepareDaemonBootstrapContext({
      daemonLockHandle,
      initialMachineMetadata,
      persistedCredentials: credentialsGate.persistedCredentials,
      prepareServerTransport: async ({ persistedCredentials }) => {
        const applicationCarrierEligibility = readHomeApplicationCarrierEligibilityFromEnv(process.env);
        const initialHomeProfile = await resolveCurrentDaemonHomeProfile();
        // Local native-endpoint initialization is optional carrier
        // preparation. Its failure is handed to the Home transport owner as
        // native-runtime unavailability; that owner is the single owner of the
        // declared-origin-or-stop decision. An Iroh-only Home waits for a reached
        // Home to become ready, and stops startup on a carrier it cannot acquire
        // or on an identity, authentication or descriptor-integrity failure.
        // No fallback decision is made here.
        const createdIrohRuntime = await prepareDaemonMachineIrohRuntime({
          applicationCarrierEligibility,
          homeDescriptor: initialHomeProfile.homeConnectionDescriptor,
          readRuntimeOptions: () => ({
            happyHomeDir: configuration.happyHomeDir,
            relayConfig: resolveDaemonServiceIrohRelayConfig({
              processEnv: process.env,
              homeMachineRelayUrls: readExactProfileHomeMachineRelayUrls(initialHomeProfile),
            }),
          }),
        });
        if (createdIrohRuntime?.available) {
          preparedIrohState.machine = createdIrohRuntime;
        } else if (createdIrohRuntime) {
          if (createdIrohRuntime.reason === 'startup_failed') {
            preparedIrohState.failedStartupCleanup = createdIrohRuntime.shutdown;
          }
          logger.warn('[DAEMON RUN] Iroh carrier is unavailable; the Home transport owner evaluates independently trusted HTTPS', {
            reason: createdIrohRuntime.reason,
          });
        }
        preparedIrohState.home = await prepareDaemonHomeIrohTransport({
          signal: homeTransportCancellation.signal,
          runtime: preparedIrohState.machine,
          profile: initialHomeProfile,
          applicationCarrierEligibility,
          observeUnavailable: observeProtectedHomeRefusal,
          ...(persistedCredentials ? { token: persistedCredentials.token } : {}),
        });
        logger.info('[DAEMON RUN] Home transport prepared', {
          carrier: preparedIrohState.home.carrier,
          observedPath: preparedIrohState.home.observedPath,
        });
      },
      verifyServerTransport: async ({ credentials }) => {
        if (!preparedIrohState.home) return;
        const readiness = await preparedIrohState.home.verifyAuthenticated(credentials.token);
        if (readiness.status !== 'ready') {
          observeProtectedHomeRefusal(readiness);
          if (isWaitingForSavedHttpHome(readiness)) return;
          throw new DaemonHomeReadinessError(readiness);
        }
        observeReadyHomeRoute(preparedIrohState.home);
      },
    });
    machineIrohRuntime = preparedIrohState.machine;
    homeIrohTransport = preparedIrohState.home;
    const readDaemonHomeServerHttpBaseUrl = captureServerHttpBaseUrl();
    daemonLockHandle = bootstrapContext.daemonLockHandle;
    approvalRecovery = bootstrapContext.approvalRecovery;
    try {
      await clearDaemonRegistryConfigsAfterLock(configuration.daemonLockFile);
    } catch {
      logger.warn('[DAEMON RUN] Could not clear abandoned deployment registry configs for this daemon');
    }
    const credentials = bootstrapContext.credentials;
    const api = bootstrapContext.api;
    // Authentication can establish a descriptor for a credential-seeded or
    // predecessor profile. Downstream owners consume that same persisted binding.
    const homeTarget = await resolveCurrentCliHomeTarget();
    const applyAdoptedHomeMachineRelayUrls = async (
      machineRelayUrls: readonly string[] | undefined,
    ): Promise<boolean> => {
      if (!machineIrohRuntime?.applyRelayConfig || !machineRelayUrls?.length) return false;
      const nextRelayConfig = resolveDaemonServiceIrohRelayConfig({
        processEnv: process.env,
        homeMachineRelayUrls: machineRelayUrls,
      });
      if (nextRelayConfig.explicitlyConfigured
        || nextRelayConfig.relayPolicy !== 'automatic'
        || nextRelayConfig.relayUrls.length === 0) {
        return false;
      }
      try {
        return await machineIrohRuntime.applyRelayConfig(nextRelayConfig);
      } catch (error) {
        logger.warn('[DAEMON RUN] Failed to adopt Home machineRelayUrls onto live Iroh endpoint', {
          message: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
    };
    if (machineIrohRuntime && homeTarget.profileId) {
      const adoptedHomeProfile = await getServerProfile(homeTarget.profileId).catch(() => null);
      await applyAdoptedHomeMachineRelayUrls(readExactProfileHomeMachineRelayUrls(adoptedHomeProfile));
    }
    // Missing/refused Project rows leave Project effects unavailable, while
    // unrelated daemon services remain usable with supported older Homes.
    const projectRowsReadiness = readProjectAccountRows({
      credentials,
      publication: 'installed',
      serverId: configuration.activeServerId,
      signal: homeTransportCancellation.signal,
    }).catch((error) => {
      if (homeTransportCancellation.signal.aborted) return;
      logger.warn('[DAEMON RUN] Project Account rows unavailable during startup', {
        message: error instanceof Error ? error.message : String(error),
      });
    });
    const preferredHost = bootstrapContext.preferredHost;
    const metadataForRegistration: MachineMetadata = bootstrapContext.metadataForRegistration;
    // This is the Account subject of the daemon's currently authenticated
    // connection, not a request claim or a persisted Account projection. An
    // opaque/malformed connection credential leaves public PAT ingress off.
    const externalActionAccountId = readAccountIdFromToken(credentials.token);
    const daemonSecretSources: import('@/plugins/runtime/lifecycle/contributions/targetSecretSources').TargetSecretSourcesV1 = {
      list: () => pluginReloadController.getState().activeRegistry?.secretSources?.list() ?? [],
      async acquire(source, options) {
        try {
          const lease = await acquireAuthoritativePluginRuntimeRegistryLease({
            happyHomeDir: configuration.happyHomeDir, controller: pluginReloadController,
          });
          try {
            return await lease.registry.secretSources?.acquire(source, options)
              ?? { ok: false, code: 'source_unavailable', repair: 'configure' };
          } finally { await lease.release(); }
        } catch {
          return options?.signal?.aborted ? { ok: false, code: 'cancelled' }
            : { ok: false, code: 'source_unavailable', repair: 'configure' };
        }
      },
      async listFields(contribution, input, options) {
        try {
          const lease = await acquireAuthoritativePluginRuntimeRegistryLease({
            happyHomeDir: configuration.happyHomeDir, controller: pluginReloadController,
          });
          try {
            return await lease.registry.secretSources?.listFields(contribution, input, options)
              ?? { ok: false, code: 'source_unavailable', repair: 'configure' };
          } finally { await lease.release(); }
        } catch {
          return options?.signal?.aborted ? { ok: false, code: 'cancelled' }
            : { ok: false, code: 'source_unavailable', repair: 'configure' };
        }
      },
      async store(contribution, input, options) {
        try {
          const lease = await acquireAuthoritativePluginRuntimeRegistryLease({
            happyHomeDir: configuration.happyHomeDir, controller: pluginReloadController,
          });
          try {
            return await lease.registry.secretSources?.store(contribution, input, options)
              ?? { ok: false, code: 'source_unavailable', repair: 'configure' };
          } finally { await lease.release(); }
        } catch {
          return options?.signal?.aborted ? { ok: false, code: 'cancelled' }
            : { ok: false, code: 'source_unavailable', repair: 'configure' };
        }
      },
      async verify(contribution, input, options) {
        try {
          const lease = await acquireAuthoritativePluginRuntimeRegistryLease({
            happyHomeDir: configuration.happyHomeDir, controller: pluginReloadController,
          });
          try {
            return await lease.registry.secretSources?.verify(contribution, input, options)
              ?? { ok: false, code: 'source_unavailable', repair: 'configure' };
          } finally {
            await lease.release().catch(() => logger.warn('[DAEMON] Failed to release the verification registry lease'));
          }
        } catch {
          return options?.signal?.aborted ? { ok: false, code: 'cancelled' }
            : { ok: false, code: 'source_unavailable', repair: 'configure' };
        }
      },
    };
    let pluginChangeService: DaemonPluginChangeOwner | null = null;
    const admissionDrain = createDaemonAdmissionDrain({
      isPluginHandoffQuiescing: () => pluginChangeService?.isQuiescing() === true,
    });
    let workflowRuntime: ReturnType<typeof createProductionDaemonWorkflowRuntime> | null = null;
    const getWorkflowRuntime = externalActionAccountId
      ? async (scope?: Readonly<{ credentials: StoredCredentials; accountId: string; serverId: string; machineOwnRuntime?: true }>) => {
          const { createProductionDaemonWorkflowRuntime } = await import('./workflows/daemonRuntime');
          if (scope) {
            return createProductionDaemonWorkflowRuntime({ ...scope, secretSources: daemonSecretSources, admissionDrain });
          }
          return workflowRuntime ??= createProductionDaemonWorkflowRuntime({
            secretSources: daemonSecretSources,
            credentials,
            accountId: externalActionAccountId,
            serverId: configuration.activeServerId,
            admissionDrain,
            machineOwnRuntime: true,
          });
        }
      : null;
    let machineId = bootstrapContext.machineId;
    // The local lock is held: recover the supervised restart identity before any
    // Machine client or runtime captures it. Reuse this adapter for operation recovery.
    const projectOpenReceiptPersistence = externalActionAccountId ? await prepareProjectOpenReceiptPersistence({
      directory: join(configuration.activeServerDir, 'action-operations'), keyPath: configuration.deviceLocalSecretKeyFile,
      accountId: externalActionAccountId, machineId,
    }).catch(() => {
      logger.warn('Action operation receipt storage is unavailable; new Open and recovery operations will be refused before execution');
      return null;
    }) : null;
    runtimeId = resolveDaemonRuntimeId(process.env, projectOpenReceiptPersistence?.retained, runtimeId);
    if (runtimeId !== daemonStateOwner!.runtimeId) {
      const state = { ...daemonStateOwner!, runtimeId };
      if (!writeDaemonStateForLockOwner(daemonLockHandle, state)) {
        throw new Error('Daemon startup lost lifecycle ownership before restart identity publication');
      }
      daemonStateOwner = state;
    }
    const bootMachineRoles = await createDaemonMachineRolesRuntime({
      serverId: configuration.activeServerId,
      resolveMachineId: () => machineId,
      credentialToken: credentials.token,
      // Registry publications refresh admitted plugin roles.
      readPluginCatalog: () => machineRoleCatalogFromPluginsV1((pluginReloadController.getState().activeRegistry?.contributes.machineRoles ?? [])
        .map(entry => ({ pluginId: entry.pluginId, declaration: entry.definition }))),
      port: {
        read: async () => apiMachine?.getMachineMetadataSnapshot() ?? { status: 'unavailable' },
        compareAndSwap: async input => apiMachine ? apiMachine.compareAndSwapMachineMetadata(input) : { status: 'unavailable' },
      },
    });
    machineRoles = bootMachineRoles;
    // Plugin `machineRoles` resolve against this applied set at the bundled admission owner.
    releaseMachineRoleAdmission = bindMachineRoleAdmission(() => bootMachineRoles.appliedMetadata());
    const requesterRuntimeServerId = configuration.activeServerId;
    const deviceLocalSecretStorage = bootstrapContext.deviceLocalSecretStorage;

    let connectedServiceRefreshCoordinator: ConnectedServiceRefreshCoordinator | null = null;
    let connectedServiceRefreshLoopHandle: Readonly<{
      stop: () => void;
      pause: () => void;
      resume: () => void;
    }> | null = null;
    let readConnectedServiceQuotasCoordinator = (): ConnectedServiceQuotasCoordinator | null => null;
    let connectedServiceQuotaRuntime: ConnectedServiceQuotasCoordinator | null = null;
    let connectedServiceQuotasLoopHandle: ConnectedServiceQuotasLoopHandle | null = null;
    let teamCredentialDirectMaterialChangeCleanup: (() => void) | null = null;
    let teamCredentialDirectMaterialAccountChangeCleanup: (() => void) | null = null;
    let reconcileTeamCredentialDirectMaterialAfterSourceChange = (_reason: TeamCredentialDirectMaterialWakeReason): void => {};
    let daemonServerWorkScheduler: DaemonServerWorkScheduler | null = null;
    const postWorkflowMessage: NonNullable<import('./workflows/production').WorkflowProductionExecutionDeps['postWorkflowMessage']> = async (publication, options) => {
      const client = apiMachineForSessions;
      if (!client || homeTransportCancellation.signal.aborted || isDaemonQuiescing()
        || configuration.activeServerId !== requesterRuntimeServerId) {
        return { v: 1, ok: false, error: 'discussions_unavailable' };
      }
      return await client.postAgentDiscussionMessage(publication, options);
    };
    let managedMachinePolicyRuntime: ReturnType<typeof createDaemonManagedMachinePolicyRuntime> | null = null;
    let confidentialSecretFill: ReturnType<typeof api.createConfidentialSecretFillExecutor> | null = null;
    let confidentialActionInputs: ReturnType<typeof api.createConfidentialActionInputsExecutor> | null = null;
    let resolveSessionSecretRequestTarget: ReturnType<typeof createSessionSecretRequestTargetResolver> | null = null;
    const machineAdmissionTransport = async (
      request: Parameters<ApiMachineClient['enqueueSessionPendingByMachine']>[0],
      options?: Parameters<ApiMachineClient['enqueueSessionPendingByMachine']>[1],
    ) => {
      const currentApiMachine = apiMachineForSessions;
      if (!currentApiMachine) {
        return rejectUnavailableSessionInputV1('session.input.daemon_machine_client');
      }
      return await currentApiMachine.enqueueSessionPendingByMachine(request, options);
    };
    const releaseMachineAdmissionTransport = installDaemonMachineAdmissionTransport({
      serverId: configuration.activeServerId,
      transport: machineAdmissionTransport,
      clientActionExecute: createClientActionReverseDispatcher(() => apiMachineForSessions),
      confidentialSecretFill: async (args) => confidentialSecretFill
        ? await confidentialSecretFill(args) : { status: 'refused', code: 'target_unavailable' },
      confidentialActionInputs: async (args, operationContext) => confidentialActionInputs
        ? await confidentialActionInputs(args, operationContext) : { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' },
      resolveSessionSecretRequestTarget: args => resolveSessionSecretRequestTarget?.(args) ?? null,
    });
    let apiMachine: ApiMachineClient | null = null;
    let machineBootstrapRuntime: ReturnType<typeof createDaemonMachineBootstrapRuntime> | null = null;
    let homeTransportReplacementPending = false;
    let localServiceInventoryRoutes: Pick<LocalServiceInventoryRoutes, 'getSnapshot' | 'watchSnapshot'> | null = null;
    let readNativePreviewRoutes: LocalServicePublicPreviewRoutes['readNativeRoutes'];
    let localServiceSummary: Parameters<typeof createDaemonMachineBootstrapRuntime>[0]['localServiceSummary'];
    let isProjectServiceExecutionLive: (() => boolean) | undefined;
    let acquireLocalServicePreviewApplication: Parameters<typeof createDaemonMachineBootstrapRuntime>[0]['acquireLocalServicePreviewApplication'];
    let resolveLocalServicePreviewApplication: Parameters<typeof createDaemonMachineBootstrapRuntime>[0]['resolveLocalServicePreviewApplication'];
    const persistedTakeoverAdmissionWaiter =
      createPersistedTakeoverAdmissionWaiter();
    let persistedTakeoverAdmissionOwner:
      ExternalSessionPersistedTakeoverAdmissionOwner | null = null;
    const attachPersistedTakeoverAdmissionOwner = (
      owner: ExternalSessionPersistedTakeoverAdmissionOwner,
    ): (() => void) => {
      persistedTakeoverAdmissionOwner = owner;
      return () => {
        if (persistedTakeoverAdmissionOwner === owner) {
          persistedTakeoverAdmissionOwner = null;
        }
      };
    };
    const machineRpcRouteAttachments = createDaemonMachineRpcRouteAttachmentCache({
      getApiMachineForSessions: () => apiMachineForSessions,
      readTeamCredentialQuota: request => readRecipientTeamCredentialQuota(request),
    });
    machineResourcesPolicy = createMachineResourcesPolicyRuntime({
      port: {
        read: async () => apiMachine?.getMachineMetadataSnapshot() ?? { status: 'unavailable' },
        compareAndSwap: async input => apiMachine
          ? apiMachine.compareAndSwapMachineMetadata(input) : { status: 'unavailable' },
      },
      readVolumeCapacityBytes: () => {
        const disk = machineVitals?.latest()?.disk;
        return disk?.reported ? disk.volumes.map(volume => volume.totalBytes) : [];
      },
    });
    const { configureLanguageServerHost } = await import('@/lsp/languageServerHost');
    configureLanguageServerHost({
      readPolicy: () => machineResourcesPolicy?.read() ?? { status: 'unavailable' },
    });
    const machineVitalsHistory = await createMinuteHistoryStore({
      directory: join(dirname(configuration.daemonStateFile), 'vitals'),
    });
    const machineVitalsReader = createMachineVitalsReader({ signal: homeTransportCancellation.signal });
    machineVitals = createMachineVitalsSampler({
      readers: machineVitalsReader,
      historyStore: machineVitalsHistory,
      readServiceUsage: async () => apiMachine?.sampleMachineServiceUsage() ?? [],
      readPolicy: () => {
        const snapshot = machineResourcesPolicy?.read();
        return snapshot?.status === 'ready' ? snapshot.policy : null;
      },
      subscribeMonitoring: listener => machineResourcesPolicy?.subscribeKey('monitoring', listener) ?? (() => {}),
      onTick: () => { machineResourceSummary?.refresh(); daemonGuard?.refreshOnTick(); void projectWorkerAdmission?.notifyChanged('memory'); },
    });
    const storageVitals = createDaemonStorageVitalsBindings(machineVitalsReader, machineVitals);
    homeTransportCancellation.signal.addEventListener('abort', storageVitals.close, { once: true });
    const machineVitalsReadiness = machineVitals.start();
    daemonKeepAwake = createDaemonKeepAwake({ policy: machineResourcesPolicy, power: storageVitals });
    await Promise.all([machineVitalsReadiness, daemonKeepAwake.start()]);
    machineResourceSummary = createMachineResourceSummary({
      sampler: machineVitals,
      readNearlyFull: () => {
        const snapshot = machineResourcesPolicy?.read();
        return snapshot?.status === 'ready' ? snapshot.policy.alerts.disk.threshold : null;
      },
      onError: error => logger.warn('[DAEMON RUN] Machine resources summary publication failed', error),
    });
    machineResourcesPolicy.subscribe(() => machineResourceSummary?.refresh());
    const machineResourceTarget = () => {
      const installation = readInstallationIdentityIfExistsSync();
      const custodianAccountId = readAccountIdFromToken(credentials.token);
      if (!machineId || !installation || !custodianAccountId) return null;
      return { serverId: configuration.activeServerId, machineId,
        installationId: installation.installationId, custodianAccountId };
    };
    machineRpcRouteAttachments.attachMachineResourcesPolicyRoutes({ policy: machineResourcesPolicy, target: machineResourceTarget });
    machineRpcRouteAttachments.attachMachineRolesRoutes({ roles: bootMachineRoles, target: machineResourceTarget });
    machineRpcRouteAttachments.attachMachineIsolationRoutes({ target: machineResourceTarget });
    const machineAdminAccessRoutes = createDaemonMachineAdminAccessRoutes({
      getMachineClient: () => apiMachine, target: machineResourceTarget,
      homeIdentity: () => resolveBoundHomeServerIdentityId(),
    });
    machineRpcRouteAttachments.attachMachineAdminAccessRoutes(machineAdminAccessRoutes);
    machineRpcRouteAttachments.attachMachineVitalsRoutes({
      sampler: machineVitals,
      target: machineResourceTarget,
      readAttention: () => machineResourceSummary?.getSummary()?.attention,
    });
    const liveStreamCaptureRegistry = createMachineLiveStreamCaptureRegistry();
    registerMachineVitalsLiveStream({ registry: liveStreamCaptureRegistry, sampler: machineVitals,
      readAttention: () => machineResourceSummary?.getSummary()?.attention, signal: homeTransportCancellation.signal });
    const simulatorInputLeaseManager = createSimulatorInputLeaseManager({ ttlMs: 30_000 });
    // PMS-WIRE: own the peer-mediation observability store ONCE at startup. Its emitter is handed to
    // the machine-sync bootstrap relay terminators (write-path) and its store is published on the Api
    // provider bridge below so the runtime-action dispatch (read-path) returns LIVE counters from the
    // SAME store. The daemon's own scope is derived from the credential subject; without it the bridge
    // stays unregistered and the read-path executor fails closed.
    const peerMediationObservabilityRuntime = createDaemonPeerMediationObservabilityRuntime({
      isEnabled: () => {
        const snapshot = serverFeaturesSnapshotStore.getSnapshot();
        return snapshot?.status === 'ready'
          && readServerEnabledBit(snapshot.features, 'machines.peerMediation.observability') === true;
      },
    });
    installPeerMediationObservabilityRuntimeActionContextProvider({
      api,
      credentialsToken: credentials.token,
      runtime: peerMediationObservabilityRuntime,
      machineId: () => machineId,
      logger,
    });
    // G9-E: own the daemon-wide cached server-features snapshot ONCE at startup and publish its
    // synchronous read on the Api provider bridge so the runtime-action front door's feature gate
    // reads the LIVE server bits cold. Without this, `getServerFeaturesSnapshot` is undefined
    // daemon-wide and every server-represented runtime-action family (e.g. localServices.preview)
    // fails closed even when the server enables it. The store reuses the same `/v1/features` fetch
    // source the local-services inventory + browser daemon gates already use — no second fetch path.
    let retireProviderBrokerClaimsForFeatureDisable: (() => Promise<void>) | null = null;
    const serverFeaturesSnapshotStore = createServerUrlServerFeaturesSnapshotStore({
      serverUrl: readDaemonHomeServerHttpBaseUrl,
      token: credentials.token,
      signal: homeTransportCancellation.signal,
      onAuthenticatedReady: async (features) => {
        await applyDaemonHomeDescriptorRefresh({
          features,
          homeTarget,
          onExactDescriptorAdopted: async (descriptor) => {
            if (await applyAdoptedHomeMachineRelayUrls(descriptor.machineRelayUrls)) {
              await refreshMachinePeerMediationEndpointPublication?.();
            }
          },
          requestReconnect: () => {
            if (!apiMachine?.requestServerTransportReconnect()) {
              homeTransportReplacementPending = true;
              return;
            }
            homeTransportReplacementPending = false;
          },
        });
        await apiMachine?.refreshProviderBrokerIngressAdvertisement(features);
        await hydrateSavedSecretCatalog({
          token: credentials.token,
        }).catch((error) => {
          logger.debug('[DAEMON RUN] Saved Secret catalog feature reconciliation failed (non-fatal)', {
            error: serializeAxiosErrorForLog(error),
          });
        });
        if (readServerEnabledBit(features, 'teams.credentialResources') !== true) {
          await retireProviderBrokerClaimsForFeatureDisable?.();
        }
      },
      onError: (error) => {
        logger.debug('[DAEMON RUN] Server-features snapshot refresh failed (non-fatal)', error);
      },
    });
    const resolveBoundHomeServerIdentityId = () => {
      if (homeTransportCancellation.signal.aborted) return null;
      // Home transport authenticates the binding at startup/reconnect.
      // Origin stamps carry that identity; each real use still admits it.
      const boundIdentity = homeIrohTransport?.authenticatedHomeServerIdentityId ?? homeTarget.homeServerIdentityId;
      if (boundIdentity) return boundIdentity;
      const snapshot = serverFeaturesSnapshotStore.getSnapshot();
      return snapshot?.status === 'ready'
        ? snapshot.features.capabilities.serverIdentity.serverIdentityId ?? null
        : null;
    };
    const resolvePeerMediationTrustRoots = () => {
      return resolvePeerMediationTrustRootsFromSnapshot(
        serverFeaturesSnapshotStore.getSnapshot(),
        Date.now(),
      );
    };
    let refreshBrowserRouteOwners: (() => Promise<void>) | null = null;
    const minimumServerFeaturesSnapshotRefreshIntervalMs = 30_000;
    // Prime offline-safe (non-blocking): a freshly booted daemon warms the cache so the first
    // session runtime-action dispatch reads real bits rather than failing closed. After the session
    // control runtime exists, the same refresh also gives browser route owners a late-registration
    // chance if the server was temporarily unreachable during startup.
    const serverFeaturesSnapshotRefreshLoop = startServerFeaturesSnapshotRefreshLoop({
      refresh: async () => {
        await serverFeaturesSnapshotStore.refresh();
        // The webhook worker parks while `plugins.webhooks` is off; a refreshed
        // snapshot is the only way that bit changes, so it is the worker's wake.
        pluginWebhookWorker?.capabilityChanged();
      },
      hasReadySnapshot: () => serverFeaturesSnapshotStore.getSnapshot()?.status === 'ready',
      isTransitionActive: serverFeaturesSnapshotStore.isRefreshTransitionActive,
      transitionIntervalMs: minimumServerFeaturesSnapshotRefreshIntervalMs,
      onError: (error) => {
        logger.debug('[DAEMON RUN] Server-features scheduled refresh failed (non-fatal)', error);
      },
    });
    const refreshServerFeaturesSnapshot = async (...args: Parameters<typeof serverFeaturesSnapshotRefreshLoop.refresh>) => {
      await serverFeaturesSnapshotRefreshLoop.refresh(...args);
      return serverFeaturesSnapshotStore.getSnapshot();
    };
    const refreshServerFeaturesAndBrowserRouteOwners = async (...args: Parameters<typeof refreshServerFeaturesSnapshot>): Promise<void> => {
      await refreshServerFeaturesSnapshot(...args);
      // The route owner's gate may request features itself. Keep that consumer
      // outside the feature fetch flight, so it cannot await its own producer.
      await refreshBrowserRouteOwners?.();
    };
    api.setServerFeaturesSnapshotProvider(
      () => serverFeaturesSnapshotStore.getSnapshot(),
      refreshServerFeaturesSnapshot,
    );
    let automationWorker: AutomationWorkerHandle | null = null;
    let roleActivations: MachineRoleActivationRuntime | null = null;
    let pluginWebhookWorker: PluginWebhookDaemonWorkerHandleV1 | null = null;
    let pluginWebhookWakeCleanup: (() => void) | null = null;
    let providerOperationsProducer: RuntimeProviderOperationsProducer | null = null;
    let externalSessionPluginAdmissionOwner:
      ExternalSessionPluginAdmissionOwner | null = null;
    let externalSessionHostActionExecutor: RpcActionExecutor | null = null;
    let sessionSpawnDirectTargetTransport:
      SessionSpawnDirectTargetTransport | null = null;
    const pluginAdmissionOwner: ExternalSessionPluginAdmissionOwner =
      Object.freeze({
        async materializeStart(input) {
          const start = externalSessionPluginAdmissionOwner?.materializeStart;
          if (!start) {
            return {
              ok: false,
              error: {
                code: 'source_unavailable',
                message: 'External-session materialization is unavailable.',
              },
            };
          }
          return await start(input);
        },
        async takeoverStart(input, context) {
          const start = externalSessionPluginAdmissionOwner?.takeoverStart;
          if (!start) {
            return {
              ok: false,
              error: {
                code: 'source_unavailable',
                message: 'External-session takeover is unavailable.',
              },
            };
          }
          return await start(input, context);
        },
        async hookManagementAction(actionId, input, options) {
          const execute =
            externalSessionPluginAdmissionOwner?.hookManagementAction;
          if (!execute) {
            return {
              ok: false,
              errorCode: 'unsupported_action',
              error: `unsupported_action:${actionId}`,
            };
          }
          return await execute(actionId, input, options);
        },
      });
    const providerOperationsSource =
      createCurrentRuntimeProviderOperationsSource(
        () => providerOperationsProducer,
      );
    let resolveInitialPluginRegistryPublished!: () => void;
    const initialPluginRegistryPublished = new Promise<void>((resolve) => {
      resolveInitialPluginRegistryPublished = resolve;
    });
    let resolveMachineProviderBindingSettled!: () => void;
    const machineProviderBindingSettled = new Promise<void>((resolve) => {
      resolveMachineProviderBindingSettled = resolve;
    });
    const daemonSessionMutationCustody = createDaemonSessionMutationCustody({ credentials });
    let cancelInactiveSessionUsageLimitRecoveryAfterExplicitStop = async (
      _input: Readonly<{ sessionId: string }>,
    ): Promise<unknown> => null;
    let recoverWaitingSessionStart: NonNullable<Parameters<typeof StartDaemonSessionControlRuntime>[0]['recoverWaitingSessionStart']> = async () => {};
    let machineConnectionStateCleanup: (() => void) | null = null;
    let stopPeerMediationLoopbackServer: () => Promise<void> = async () => {};
    let daemonConnectivityCoordinator: ReturnType<typeof createDaemonConnectivityCoordinator> | null = null;
    const isDaemonQuiescing = admissionDrain.isQuiescing;
    let publishSessionPluginCatalogInvalidation = (_revision: number): void => {};
    const pluginRegistryProjectionInvalidation =
      createDaemonPluginRegistryProjectionInvalidation({
        getApiMachine: () => apiMachine,
        isDaemonQuiescing: admissionDrain.isPublicationQuiescing,
        onProjectionInvalidated: revision => publishSessionPluginCatalogInvalidation(revision),
        onPublicationFailure: (error) => {
          logger.warn('[DAEMON RUN] Failed to publish durable plugin registry invalidation', {
            error: error instanceof Error ? error.message : String(error),
          });
        },
      });
    const publishDaemonStateForCurrentOwner = (
      state: Parameters<typeof writeDaemonStateForLockOwner>[1],
    ): boolean => {
      const currentHomeRoute = daemonStateOwner?.homeRoute;
      const next = currentHomeRoute ? { ...state, homeRoute: currentHomeRoute } : state;
      const published = !admissionDrain.isPublicationQuiescing()
      && daemonLockHandle !== null
      && writeDaemonStateForLockOwner(daemonLockHandle, next);
      if (published) daemonStateOwner = next;
      return published;
    };
    let resumeQuiescedMachineRegistration = (): void => {};
    let resumeQuiescedMachineConnectionPublications = async (): Promise<void> => {};
    let resumeQuiescedMachineSyncStartup = async (): Promise<void> => {};
    let resumeQuiescedTransferStatePublication = async (): Promise<void> => {};
    let replaceDaemonIfDue: (() => Promise<void>) | undefined;
    let givesWayForAccountKey = false;
    const accountKeyReplacement = createAccountKeyReplacement(() => replaceDaemonIfDue?.());
    // A confirmed successor is final: Session starts parked here are refused, and their messages go to it.
    const releaseSessionStartsToSuccessor = async () => { admissionDrain.beginRetainedDrain(); };
    const quiescePluginChangesForLockHandoff = async () => {
      if (!pluginChangeService) {
        throw new Error('Daemon plugin-change service is unavailable for lock handoff');
      }
      const quiescence = await pluginChangeService.quiesceForHandoff();
      admissionDrain.notifyPluginHandoffChanged();
      return {
        resume: async () => {
          await quiescence.resume();
          // A successor that ended before it was ready removed the published state with its own.
          // Without it nobody can reach this daemon, and no later successor can take over from it.
          try {
            if (daemonStateOwner) publishDaemonStateForCurrentOwner(daemonStateOwner);
          } catch (error) {
            logger.warn('[DAEMON RUN] Publishing the daemon state again after a failed handoff failed', { error });
          }
          admissionDrain.notifyPluginHandoffChanged();
          pluginRegistryProjectionInvalidation.resume();
          resumeQuiescedMachineRegistration();
          await resumeQuiescedMachineConnectionPublications();
          try {
            await resumeQuiescedMachineSyncStartup();
          } finally {
            await resumeQuiescedTransferStatePublication();
          }
        },
      };
    };

    const trackedSessionsByKey = new Map<SessionTrackingKey, TrackedSession>();
    let releaseAcpCatalogHydrationObserver: (() => void) | undefined;
    let storageModelPacks: DaemonPublicVoiceModelPackRuntime | null = null;
    let residentVoiceWorker: VoiceInferenceWorkerHandle | null = null;
    let storageRecordings: BrowserRecordingDaemonRuntime | null = null;
    let storageComputerRecordings: RecordingStorageOwner | null = null;
    const recordingStorage = combineRecordingStorageOwners(() => {
      const browser = storageRecordings;
      return [browser ? { ...browser.service,
        cleanupExpiredRecordings: ({ beforeEffect, ...request }: Parameters<RecordingStorageOwner['cleanupExpiredRecordings']>[0]) =>
          browser.routes.cleanupExpiredRecordings(request, { beforeEffect }),
      } : null, storageComputerRecordings].filter((owner): owner is RecordingStorageOwner => !!owner);
    });
    const storageOwnerListeners = new Set<() => void>();
    let unsubscribeStorageRecordings: (() => void) | undefined;
    let unsubscribeStorageModels: (() => void) | undefined;
    const notifyStorageOwnerChanged = () => { for (const listener of storageOwnerListeners) listener(); };
    const subscribeStorageModels = () => {
      const cleanups = [storageModelPacks?.subscribeChanges(notifyStorageOwnerChanged),
        storageModelPacks?.subscribeInvalidations?.(notifyStorageOwnerChanged)];
      return () => { for (const cleanup of cleanups) cleanup?.(); };
    };
    const bindStorageRecordings = (runtime: BrowserRecordingDaemonRuntime | null) => {
      unsubscribeStorageRecordings?.();
      unsubscribeStorageRecordings = undefined;
      storageRecordings = runtime;
      if (storageOwnerListeners.size) unsubscribeStorageRecordings = recordingStorage.subscribeStorageChanges(notifyStorageOwnerChanged);
      notifyStorageOwnerChanged();
    };
    const bindStorageModels = (runtime: DaemonPublicVoiceModelPackRuntime | null, worker: VoiceInferenceWorkerHandle | null) => {
      residentVoiceWorker = worker;
      unsubscribeStorageModels?.();
      unsubscribeStorageModels = undefined;
      storageModelPacks = runtime;
      if (storageOwnerListeners.size) unsubscribeStorageModels = subscribeStorageModels();
      notifyStorageOwnerChanged();
    };
    let sessionActivityOwner: LiveWorkProducerV1 | null = null;
    const sessionActivity = createLiveWorkProducerGroup(() => sessionActivityOwner ? [sessionActivityOwner] : null, 'sessions');
    const machineActivity = createLiveWorkProducerGroup(() => apiMachineForSessions
      ? [apiMachineForSessions.getLiveWorkProducer()] : null, 'machine');
    const automationActivity = createLiveWorkProducerGroup(() => automationWorker
      ? [automationWorker.liveWorkProducer] : null, 'automations');
    const serviceActivity = createLiveWorkProducerGroup(() => {
      const lease = pluginReloadController.tryAcquireRuntimeRegistry();
      if (!lease) return null;
      const source = lease.registry.projectManagedServices.activity;
      void lease.release();
      return [source];
    }, 'services');
    const syncActivity = createLiveWorkProducerGroup(() => {
      const runtime = workspaceSyncRuntimeCustody.get();
      return runtime ? [runtime.activity] : null;
    }, 'workspaceSync');
    let transferActivityOwner: LiveWorkProducerV1 | null = null;
    const transferActivity = createLiveWorkProducerGroup(() => transferActivityOwner ? [transferActivityOwner] : null, 'transfers');
    const executionRunActivity = createExecutionRunLiveWorkProducer();
    const managedActivity = createManagedActivityInventory({ producers: [
      sessionActivity, machineActivity, automationActivity, serviceActivity, syncActivity,
      transferActivity, executionRunActivity, getDaemonAgentInstallJobOwner({ admissionDrain,
        invalidateInventory: pluginRegistryProjectionInvalidation.invalidateProjection,
        accountId: readAccountIdFromToken(credentials.token) ?? undefined,
        readTrackedSessions: () => trackedSessionsByKey.values(), readAcpCatalog: () => {
          const snapshot = getActiveAccountSettingsSnapshot();
          return snapshot?.scopeKey === resolveAccountSettingsScopeKey(credentials) ? snapshot.acpCatalog : undefined;
        } }).activity,
    ] });
    const releaseManagedActivityRegistryEdges = pluginReloadController.subscribe(() => serviceActivity.notifyChanged());
    daemonKeepAwake.bindActivity(managedActivity);
    // The Roles catalog: plugin role declarations this Machine admitted, published once per real
    // change (and once per Machine connection) for the Account-side `machines.roles.list`.
    let publishedPluginMachineRoles: Readonly<{ target: ApiMachineClient; key: string }> | null = null;
    const publishPluginMachineRoles = (): void => {
      const target = apiMachine;
      if (!target || admissionDrain.isPublicationQuiescing()) return;
      const machineRolesPublication = projectPublishedMachineRolesV1((pluginReloadController.getState().activeRegistry?.contributes.machineRoles ?? [])
        .map(entry => ({ pluginId: entry.pluginId, declaration: entry.definition })));
      const key = JSON.stringify(machineRolesPublication);
      if (publishedPluginMachineRoles?.target === target && publishedPluginMachineRoles.key === key) return;
      publishedPluginMachineRoles = { target, key };
      void target.updateDaemonState(state => ({ ...(state ?? { status: 'running' as const }), machineRoles: machineRolesPublication }))
        .catch(error => {
          if (publishedPluginMachineRoles?.key === key) publishedPluginMachineRoles = null;
          logger.warn('[DAEMON RUN] Machine roles catalog publication failed', error);
        });
    };
    const releaseMachineRolesCatalogEdges = pluginReloadController.subscribe(() => {
      machineRoles?.refreshCatalog();
      publishPluginMachineRoles();
    });
    machineVitalsAlerts = createMachineVitalsAlerts({
      sampler: machineVitals, historyStore: machineVitalsHistory, policy: machineResourcesPolicy,
      emit: transition => {
        const target = machineResourceTarget();
        const serverId = resolveBoundHomeServerIdentityId();
        if (!target || !serverId) throw new Error('machine_vitals_event_account_unavailable');
        if (!apiMachine) throw new Error('machine_vitals_event_account_unavailable');
        void apiMachine.publishMachineResourceOutcome({ kind: 'pressure', serverId, machineId: target.machineId,
          episode: transition.episode, since: transition.since })
          .catch(error => logger.warn('[DAEMON RUN] Machine pressure summary publication failed', error));
      },
      notify: async (transition, sample, policy) => {
        const target = machineResourceTarget();
        if (!target)
          throw new Error('machine_vitals_notification_account_unavailable');
        const inventory = await managedActivity.read();
        const workingSessionCount = readMachineVitalsWorkingSessionCount(inventory);
        const metadata = apiMachine?.getMachineMetadataSnapshot();
        const displayName = metadata?.status === 'ready' && typeof metadata.metadata.displayName === 'string'
          ? metadata.metadata.displayName.trim() : undefined;
        const hostName = metadata?.status === 'ready' && typeof metadata.metadata.host === 'string'
          ? metadata.metadata.host : undefined;
        await dispatchActiveAccountMachineVitalsAlertNotificationAsync({
          transition, latest: sample, machineId: target.machineId, machineName: displayName || hostName,
          ...(workingSessionCount === undefined ? {} : { workingSessionCount }),
          guardEnabled: policy.guard.memoryGuard.enabled,
          credentials,
          isCurrent: () => !homeTransportCancellation.signal.aborted,
          expoPushSender: api.push(),
          usageNoticeArtifactStore: { accountId: target.custodianAccountId, store: createCredentialedAccountArtifactStore(credentials) },
        });
      },
      onError: error => logger.warn('[DAEMON RUN] Machine vitals alert failed', error),
    });
    const spawnResourceCleanupByKey: SpawnResourceCleanupByKey = new Map();
    const prepareSessionSecretNativeOperation: ApiMachineClient['prepareNativeOperation'] = async args => {
      if (!apiMachineForSessions) throw new Error('Session command secret native execution unavailable');
      return await apiMachineForSessions.prepareNativeOperation(args);
    };
    resolveSessionSecretRequestTarget = createSessionSecretRequestTargetResolver({
      trackedSessions: trackedSessionsByKey, cleanup: spawnResourceCleanupByKey, machineId: () => machineId,
      daemonAccountId: externalActionAccountId, isQuiescing: () => isDaemonQuiescing() || homeTransportCancellation.signal.aborted,
      prepareNativeOperation: prepareSessionSecretNativeOperation,
    });
    const sessionAttachCleanupByKey: SessionAttachCleanupByKey = new Map();
    const connectedServicesRestartRequestedSessions = new Set<SessionTrackingKey>();
    const connectedServicesMaterializationBaseDir = resolveConnectedServicesMaterializationBaseDir(configuration.happyHomeDir);
    const connectedServiceRuntimeRegistry = new ConnectedServiceRuntimeRegistry();
    const spawnAwaiterByKey = new Map<SessionTrackingKey, (session: TrackedSession) => void>();
    const spawnResultResolverByKey = new Map<SessionTrackingKey, (result: SpawnSessionResult) => void>();
    const spawnWebhookTimeoutByKey = new Map<SessionTrackingKey, NodeJS.Timeout>();
    let hasPendingRunnerRestarts = () => false;
    // Project services keep serving across a handover; what the successor cannot adopt retires.
    // The successor holds the Machine connection now, so this process first gives up reconnecting to it.
    const retireRuntimeForSelfRestartHandover = async () => {
      await apiMachineForSessions?.retireServerConnection();
      await settleQualifiedConnectedAccountRenewals();
      await disposePluginRuntimeRegistry({ retainProjectServices: true });
    };
    const beforeShutdown = createBeforeShutdownDrain({
      hasPendingRunnerRestarts: () => hasPendingRunnerRestarts(),
      admissionDrain,
      spawnAwaiterByKey,
      spawnResultResolverByKey,
      spawnWebhookTimeoutByKey,
      trackedSessionsByKey,
      shutdownSpawnDrainGraceMs: resolvePositiveIntEnv(
        process.env.HAPPIER_DAEMON_SHUTDOWN_SPAWN_DRAIN_GRACE_MS,
        10_000,
        { min: 0, max: 120_000 },
      ),
      shutdownSpawnDrainPollMs: resolvePositiveIntEnv(
        process.env.HAPPIER_DAEMON_SHUTDOWN_SPAWN_DRAIN_POLL_MS,
        100,
        { min: 10, max: 5_000 },
      ),
      getApiMachineForSessions: () => apiMachineForSessions,
      retireFiniteExecution: async () => await machineBootstrapRuntime?.retireProjectFiniteExecution(),
      buildUnexpectedSpawnResult: (errorMessage) => ({
        type: 'error',
        errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED,
        errorMessage,
      }),
      buildIncompleteRetirementResult: () => ({
        type: 'error',
        errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
        errorMessage:
          'startup_retirement_incomplete:exit_cleanup_incomplete',
      }),
      drainBackgroundServerWork: async () => {
        homeTransportCancellation.abort();
        await shutdownProviderAccountSettings();
        releaseAcpCatalogHydrationObserver?.();
        storageRoutes?.dispose();
        storageRoutes = null;
        await daemonGuard?.stop();
        daemonGuard = null;
        await daemonKeepAwake?.stop();
        daemonKeepAwake = null;
        processLeftBehindPass?.dispose();
        processLeftBehindPass = null;
        machineProcessesView?.dispose();
        machineProcessesView = null;
        await machineVitalsAlerts?.stop();
        machineVitalsAlerts = null;
        machineResourceSummary?.stop();
        machineResourceSummary = null;
        machineResourcesPolicy?.stop();
        machineResourcesPolicy = null;
        machineRoles?.stop();
        machineRoles = null;
        releaseMachineRoleAdmission?.();
        releaseMachineRoleAdmission = null;
        await machineVitals?.stop();
        machineVitals = null;
        await managedMachinePolicyRuntime?.stop();
        managedMachinePolicyRuntime = null;
        releaseManagedActivityRegistryEdges();
        releaseMachineRolesCatalogEdges();
        managedActivity.dispose();
        for (const source of [sessionActivity, machineActivity, automationActivity, serviceActivity, syncActivity, transferActivity]) source.dispose();
        await getDaemonAgentInstallJobOwner().shutdown();
        await stopWorkspaceSyncRuntime();
        pluginWebhookWakeCleanup?.();
        pluginWebhookWakeCleanup = null;
        await pluginWebhookWorker?.stop();
        pluginWebhookWorker = null;
        await pluginChangeService?.shutdown();
        pluginChangeService = null;
        teamCredentialDirectMaterialChangeCleanup?.();
        teamCredentialDirectMaterialChangeCleanup = null;
        teamCredentialDirectMaterialAccountChangeCleanup?.();
        teamCredentialDirectMaterialAccountChangeCleanup = null;
        serverFeaturesSnapshotRefreshLoop.stop();
        await connectedServiceQuotaRuntime?.flushInBandQuotaPersistence(2_000);
        await daemonServerWorkScheduler?.flushAll(2_000);
      },
      disposePluginRuntimeRegistry: async () => await disposePluginRuntimeRegistry(),
    });
    let archivedManagedCheckoutExitRetry: ReturnType<typeof createArchivedManagedCheckoutExitRetry> | null = null;
    const {
      loadLocalSessionMetadataForHandoff,
      resolveHostedSessionWorkingDirectory,
    } = createDaemonSessionHandoffMetadataBridge({
      trackedSessionsByKey,
      getMachineId: () => machineId,
    });
    const sshTunnelSupervisor = createSshTunnelSupervisor();


    let orphanedDeadDaemonSessions: Awaited<
      ReturnType<typeof reattachTrackedSessionsFromMarkers>
    >['orphanedDeadDaemonSessions'] = [];
    let disconnectedTerminalHostCandidates: NonNullable<
      Awaited<ReturnType<typeof reattachTrackedSessionsFromMarkers>>['disconnectedTerminalHostCandidates']
    > = [];
    let unresolvedTerminalHostSessionIds: ReadonlyArray<string> = [];
    let heldAgentRespawnCandidates: ReadonlyArray<TrackedSession> = [];
    let terminalHostAdapterInventoryPromise: ReturnType<typeof createDefaultTerminalHostAdapterInventory> | null = null;
    const loadTerminalHostAdapters = async () => {
      terminalHostAdapterInventoryPromise ??= createDefaultTerminalHostAdapterInventory({
        happyHomeDir: configuration.happyHomeDir,
        preference: process.platform === 'win32' ? 'zellij' : 'auto',
        forExistingAttachments: true,
      });
      return (await terminalHostAdapterInventoryPromise).adapters;
    };
    const skillStore = createSkillStore({ happyHomeDir: configuration.happyHomeDir,
      readLibraryDigests: () => readSkillLibraryDigests(credentials) });
    const skillUsageRecorder = createSkillUsageRecorder({ credentials, signal: homeTransportCancellation.signal });
    const [startupProcessMarkers] = await Promise.all([
      listSessionMarkers(),
      sshTunnelSupervisor.adoptPersistedTunnels(),
    ]);
    // Retain known lifecycle facts, not process membership or native handles. All membership is re-read.
    const endedProcessRoots = new Map<string, HappierProcessRootSource>();
    const retainEndedProcessRoot = (root: HappierProcessRootSource) => {
      const key = `${processOwnerKey(root.owner)}:${root.pid}`;
      endedProcessRoots.set(key, { ...root, live: false });
    };
    // An ended owner is what lets managed-service recovery act; it re-reads native ownership only then.
    let requestManagedServiceRecovery = (): void => {};
    const startupReattachResult = await reattachTrackedSessionsFromMarkers({
      trackedSessionsByKey,
      credentials,
      deviceLocalSecretStorage,
      loadTerminalHostAdapters,
    });
    orphanedDeadDaemonSessions = startupReattachResult.orphanedDeadDaemonSessions;
    await adoptSessionSecretFiles({ trackedSessions: trackedSessionsByKey, cleanup: spawnResourceCleanupByKey,
      inventoryReliable: startupReattachResult.inventoryReliable, prepareNativeOperation: prepareSessionSecretNativeOperation });
    for (const session of orphanedDeadDaemonSessions) {
      if (session.recoveredLiveSession || session.processStartTimeMs === undefined) continue;
      const marker = startupProcessMarkers.find(candidate => candidate.pid === session.pid
        && candidate.happySessionId === session.sessionId && candidate.processStartTimeMs === session.processStartTimeMs);
      if (!marker) continue;
      const root = reconstructEndedSessionProcessRoot({ marker, session, endedAtMs: Date.now() });
      if (root) endedProcessRoots.set(`${processOwnerKey(root.owner)}:${root.pid}`, root);
    }
    disconnectedTerminalHostCandidates = startupReattachResult.disconnectedTerminalHostCandidates ?? [];
    unresolvedTerminalHostSessionIds = startupReattachResult.unresolvedTerminalHostSessionIds ?? [];
    heldAgentRespawnCandidates = startupReattachResult.heldAgentRespawnCandidates ?? [];
    const skillCleanupReadiness = skillStore.reconcileSkillSessionDirs({
      liveSessionIds: startupReattachResult.inventoryReliable === true
        ? [...trackedSessionsByKey.values()].map(tracked => tracked.happySessionId).filter((id): id is string => Boolean(id))
        : null,
    }).catch(error => logger.warn('[DAEMON RUN] Skill store startup reconciliation unavailable', { error }));
    const sessionMachineControlRecovery = createRecoveredSessionMachineControlReconciler({
      credentials, machineId,
      withSessionAccountContext: async (sessionId, operation) =>
        sessionId !== null && readTrackedSessionRequester(trackedSessionsByKey.values(), sessionId, requesterRuntimeServerId)?.accountId === externalActionAccountId
          ? await operation(null) : await withSessionAccountContext(sessionId, operation),
      recoveredSessionIds: startupReattachResult.recoveredLiveSessionIds ?? [],
      getLiveSessions: () => trackedSessionsByKey.values(),
      isMachineReady: () => Boolean(apiMachineForSessions),
      onError: (error, sessionId) => {
        logger.warn('[DAEMON RUN] Failed to reconcile recovered session machine control; will retry on reconnect', {
          sessionId, machineId, error: serializeAxiosErrorForLog(error),
        });
      },
    });
    pruneHappyCliRunnerSnapshots(
      resolveLiveRunnerSnapshotFingerprints(trackedSessionsByKey.values()),
    );

    const resolveGroupDeletionAuthority = async ({
      serviceId,
      groupId,
    }: Readonly<{
      serviceId: ConnectedServiceId;
      groupId: string;
    }>) => {
      if (
        resolveQualifiedConnectedAccountAtomicV4Negotiation(
          serverFeaturesSnapshotStore.getSnapshot(),
        ) !== 'advertised'
      ) {
        return { status: 'unknown' as const };
      }
      const service =
        resolveFirstPartyQualifiedConnectedAccountServiceForLegacyServiceId(
          serviceId,
        );
      if (!service) return { status: 'unknown' as const };
      try {
        const group = await readQualifiedConnectedAccountGroupV4({
          token: credentials.token,
          group: { service, groupId },
        });
        return { status: group === null ? 'deleted' as const : 'exists' as const };
      } catch (error) {
        if (readHttpStatus(error) === 404) return { status: 'unknown' as const };
        throw error;
      }
    };
    const connectedServiceGroupHomeCleanupScheduler = createConnectedServiceGroupHomeCleanupScheduler({
      activeServerDir: configuration.activeServerDir,
      additionalAccountHomeRoots: externalActionAccountId ? [resolveRequesterSessionRuntimeDirectories({
        activeServerDir: configuration.activeServerDir, connectedServicesMaterializationBaseDir,
        attribution: { accountId: externalActionAccountId },
      }).activeServerDir] : [],
      runtimeRegistry: connectedServiceRuntimeRegistry,
      trackedSessionsByKey,
      resolveGroupDeletionAuthority,
    });
    void connectedServiceGroupHomeCleanupScheduler.reconcileDeletedGroupHomes({
      resolveGroupDeletionAuthority,
    }).catch((error) => {
      logger.debug('[DAEMON RUN] Connected-service group home startup reconciliation failed (non-fatal)', error);
    });
    const connectedServiceMaterializedHomeCleanupScheduler = createConnectedServiceMaterializedHomeCleanupScheduler({
      baseDir: connectedServicesMaterializationBaseDir,
      isolationBaseDir: join(configuration.activeServerDir, 'isolation'),
      trackedSessionsByKey,
      orphanTtlMs: resolvePositiveIntEnv(
        process.env.HAPPIER_CONNECTED_SERVICES_MATERIALIZED_HOME_ORPHAN_TTL_MS,
        7 * 24 * 60 * 60_000,
        { min: 60_000, max: 90 * 24 * 60 * 60_000 },
      ),
      attemptTtlMs: resolvePositiveIntEnv(
        process.env.HAPPIER_CONNECTED_SERVICES_MATERIALIZED_HOME_ATTEMPT_TTL_MS,
        60 * 60_000,
        { min: 60_000, max: 7 * 24 * 60 * 60_000 },
      ),
      getRetainedMaterializationKeys: async () => await readRetainedConnectedServiceMaterializationKeys({
        credentials,
      }).catch((error) => {
        logger.debug('[DAEMON RUN] Connected-service materialized home retained-session scan failed (non-fatal)', error);
        return { status: 'unavailable' };
      }),
      sanitizeRetainedMaterializedHome: sanitizeStoppedConnectedServiceMaterializedHome,
    });
    // Startup reconciles once the initial plugin catalog is published (below), so each Agent's
    // retained-home hook is present. Later cleanup is edge-driven: every runner exit runs
    // `cleanupPendingMaterializedHomes` (session control `onChildExited`). No hourly sweep (I6).

    let onTrackedSessionPidPromoted:
      NonNullable<
        Parameters<
          typeof createOnHappySessionWebhook
        >[0]['onPidPromoted']
      >
      | null = null;
    const onHappySessionWebhook = createOnHappySessionWebhook({
      trackedSessionsByKey,
      spawnAwaiterByKey,
      deviceLocalSecretStorage,
      registerAcceptedWorkspace: createAcceptedSessionWorkspaceRegistration({
        credentials,
        serverId: configuration.activeServerId,
        get machineId() { return machineId; },
        resolveServerFeaturesSnapshot: () => {
          const snapshot = serverFeaturesSnapshotStore.getSnapshot();
          return snapshot?.status === 'ready' ? snapshot.features : null;
        },
        signal: homeTransportCancellation.signal,
        requesterSessionCustody: {
          resolve: async sessionId => {
            const context = await resolveRequesterSessionRuntimeContext(sessionId);
            if (!context) return null;
            return { ...context.bootstrap, isCurrent: context.isCurrent,
              release: () => releaseRequesterSessionRuntimeContext(context) };
          },
        },
      }),
      onTrackedSessionReady: async (tracked) => {
        const sessionId = typeof tracked.happySessionId === 'string' ? tracked.happySessionId.trim() : '';
        if (!sessionId) return;
        readConnectedServiceQuotasCoordinator()?.updateSpawnTargetSessionId({
          pid: tracked.pid,
          sessionId,
          spawnTrackingKey: tracked.trackingKey,
          soleSessionOfProcess:
            trackedSessionForSingleSessionProcess(trackedSessionsByKey, tracked.pid)?.trackingKey === tracked.trackingKey,
        });
        daemonGuard?.runtime.invalidate();
      },
      onPidPromoted: (input) => {
        if (!onTrackedSessionPidPromoted) {
          throw new Error(
            'Daemon session PID-promotion owner is unavailable',
          );
        }
        onTrackedSessionPidPromoted(input);
      },
    });
    // A folder opened as a Project (or a checkout forgotten) reclassifies this Machine's Sessions now,
    // not at their next start; each Machine's daemon receives the same Project row change.
    const stopSessionProjectReclassification = subscribeMachineSessionProjectReclassification({
      subscribe: subscribeActiveProjectAccountRowsSnapshot,
      reclassify: createMachineSessionProjectReclassification({
        credentials, get machineId() { return machineId; }, signal: homeTransportCancellation.signal,
        resolveHomeServerId: () => resolveServerProfileHomeIdentityId(configuration.activeServerId),
      }),
      onError: (error) => {
        if (homeTransportCancellation.signal.aborted) return;
        logger.warn('[DAEMON RUN] Session Project reclassification failed', error);
      },
    });
    void resolvesWhenShutdownRequested.then(stopSessionProjectReclassification);
    // A successor that connects to this daemon's server takes over its machine socket; until the
    // server moves it, the incumbent keeps serving (requestDaemonSelfRestart owns the handover).
    const withMachineConnectionHandover = (successorServerUrl?: string) => resolveMachineConnectionHandover({
      ...(successorServerUrl ? { successorServerUrl } : {}),
      configuredServerUrl: configuration.apiServerUrl,
      getMachineClient: () => apiMachineForSessions,
    });
    const requestControlServerSelfRestart = async (
      {
        successorDistClosureFingerprint,
        successorServerUrls,
        onReplacementConfirmed,
    }: {
      successorDistClosureFingerprint?: string;
        successorServerUrls?: Readonly<{ serverUrl: string; webappUrl: string }>;
      onReplacementConfirmed?: () => Promise<void>;
    } = {},
    ): Promise<void> => {
      const restartVerifyTimeoutMs = readDaemonRestartVerifyTimeoutMs();
      const result = await requestDaemonSelfRestartWithLockHandoff({
        getCurrentDaemonLockHandle: () => daemonLockHandle,
        setCurrentDaemonLockHandle: (lockHandle) => {
          daemonLockHandle = lockHandle;
        },
        quiesceBeforeLockRelease: quiescePluginChangesForLockHandoff,
        releaseDaemonLock,
        acquireDaemonLock: () => acquireDaemonLock(5, 200),
        requestShutdown,
        selfRestartParams: {
          runtimeId,
          expectedCliVersion: '',
          ownPid: process.pid,
          timeoutMs: restartVerifyTimeoutMs,
          deadlineAtMs: Date.now() + restartVerifyTimeoutMs,
          pollMs: readDaemonRestartVerifyPollMs(),
          postConfirmationOverlapMs: resolvePositiveIntEnv(
            process.env.HAPPIER_DAEMON_RESTART_OVERLAP_EXIT_GRACE_MS,
            1_000,
            { min: 0, max: 5_000 },
          ),
          onReplacementConfirmed: async () => {
            await releaseSessionStartsToSuccessor();
            await onReplacementConfirmed?.();
          },
          retireOwnedRuntimeBeforeExit: retireRuntimeForSelfRestartHandover,
          ...withMachineConnectionHandover(successorServerUrls?.serverUrl),
          takeover: true,
          env: resolveDaemonSelfRestartEnvironment(
            successorDistClosureFingerprint,
            successorServerUrls,
          ),
        },
      });
      if (result.status !== 'exited') {
        throw new Error(`Daemon self-restart did not exit current process (${result.status})`);
      }
    };
    const connectedAccountPersistence =
      createQualifiedConnectedAccountDaemonPersistence({
        credentials,
        getAccountEncryptionMode: async options => await api.getAccountEncryptionMode(options),
        resolveServerFeaturesSnapshot: () =>
          serverFeaturesSnapshotStore.getSnapshot(),
        resolveSessionSyncPendingInputServerContractResult: () =>
          apiMachineForSessions
            ?.getSessionSyncPendingInputServerContractResult()
            ?? null,
        secrets: createActiveAccountSettingsConnectedAccountSecrets({
          expectedScopeKey: resolveAccountSettingsScopeKey(credentials),
          secretSources: daemonSecretSources,
        }),
        onAccountSettled: async (settled) => {
          const coordinator = readConnectedServiceQuotasCoordinator();
          if (!coordinator) throw new Error('Qualified quota source initializer is unavailable');
          await coordinator.initializeQualifiedAccountQuotaSource(settled);
        },
        // Attempt durability is Account-mode aware, so a plaintext Account keeps the
        // same OAuth/device restart recovery as an E2EE one. Key presence never
        // decides installation.
        attemptTransactions:
          createQualifiedConnectedAccountAttemptTransactionAdapters({
            credentials,
            getMachineId: () => machineId,
            getAccountEncryptionMode: async options =>
              await api.getAccountEncryptionMode(options),
          }),
      });
    const connectedAccountConfigurationOwner =
      createConnectedAccountDaemonConfigurationOwner({
        reloadController: pluginReloadController,
        persistence: connectedAccountPersistence.configuration,
      });
    const establishedConnectedAccountRuntimeOwner =
      createQualifiedConnectedAccountEstablishedRuntimeOwner({
        reloadController: pluginReloadController,
        credentials,
        getAccountEncryptionMode: (signal, options) => api.getAccountEncryptionMode({ ...options, signal }),
        configuration: connectedAccountPersistence.configuration,
        configurationOwner: connectedAccountConfigurationOwner,
        enrichCredentialContext: input => connectedServiceRefreshCoordinator
          ? connectedServiceRefreshCoordinator.enrichQualifiedConnectedAccountCredentialContext(input)
          : Promise.resolve({ status: 'unavailable' as const }),
      });
    const teamCredentialDirectMaterialClient = createRequesterTeamCredentialDirectMaterialClient({
      credentials,
      get serverHttpBaseUrl() { return readDaemonHomeServerHttpBaseUrl(); },
      readAccountEncryptionMode: signal => api.getAccountEncryptionMode({ signal }),
    });
    const openTeamCredentialQuotaTunnel: import('@/providers/broker/teamCredentialQuotaClient').TeamCredentialQuotaTunnelOpen = async request => {
      const runtime = machineIrohRuntime;
      if (!runtime) throw new PluginError({ code: 'broker_unavailable', message: 'The Machine carrier is unavailable' });
      return await createProviderBrokerMachineCarrierTunnelOpen({
        accountId: request.brokerOpen.authority.payload.initiator.accountId,
        localMachineId: machineId, runtime, resolveTrustRoots: resolvePeerMediationTrustRoots,
      })(request);
    };
    const readRecipientTeamCredentialQuota: import('@/providers/broker/teamCredentialQuotaClient').TeamCredentialQuotaReader = async request => {
      const { createTeamCredentialQuotaReader, openTeamCredentialQuotaAtHome } = await import('@/providers/broker/teamCredentialQuotaClient');
      if (!externalActionAccountId || isDaemonQuiescing() || homeTransportCancellation.signal.aborted) {
        return { ok: false, reasonCode: 'quota_unavailable' };
      }
      return await createTeamCredentialQuotaReader({
        initiatorMachineId: machineId, initiatorAccountId: externalActionAccountId,
        openBroker: (body, signal, includeFreshness) => openTeamCredentialQuotaAtHome({
          serverHttpBaseUrl: readDaemonHomeServerHttpBaseUrl(), request: body, signal,
          includeFreshness,
          requestHeaders: { authorization: `Bearer ${credentials.token}` },
        }),
        openTunnel: openTeamCredentialQuotaTunnel,
      })(request);
    };
    const executeTeamCredentialBrokerAction = createTeamCredentialBrokerActionPurposeExecutor({
      get initiatorMachineId() { return machineId; },
      openBroker: async (request, signal, requestHeaders) => await runWithServerHttpBaseUrl(
        readDaemonHomeServerHttpBaseUrl(), () => api.openTeamCredentialProviderBroker(request, { signal, requestHeaders })),
      openTunnel: async request => {
        const runtime = machineIrohRuntime;
        if (!runtime) throw new PluginError({ code: 'broker_unavailable', message: 'The Machine carrier is unavailable' });
        return await createProviderBrokerMachineCarrierTunnelOpen({
          accountId: request.brokerOpen.authority.payload.initiator.accountId,
          localMachineId: machineId, runtime, resolveTrustRoots: resolvePeerMediationTrustRoots,
        })(request);
      },
    });
    const connectedAccountPurposeBindingRuntime = createDaemonConnectedAccountPurposeBindingRuntime({
      credentialOwnerAccountId: readAccountIdFromToken(credentials.token) ?? undefined,
      coordinatorInventoryIsObserved: () => apiMachine?.hasCurrentAccountChangesObserver() === true,
      readQuotaRuntime: () => {
        const quotaRuntime = connectedServiceQuotaRuntime;
        return quotaRuntime ? {
          probeGroupQuotaSnapshots: request => runWithServerHttpBaseUrl(readDaemonHomeServerHttpBaseUrl(),
            () => quotaRuntime.probeGroupQuotaSnapshots(request)),
        } : null;
      },
      get workerMachineId() { return machineId; },
      establishedRuntimeOwner: establishedConnectedAccountRuntimeOwner,
      openTeamDirect: teamCredentialDirectMaterialClient.open,
      executeTeamCredentialBrokerAction,
      listTeamResources: createConnectedAccountActionTeamResourceCatalogReader({
        privateLabelOpen: createCliPrivateLabelActionOpener(credentials.encryption),
        homeDomainAction: (...args) => createAccountServerActionDeps({ token: credentials.token, credentials,
          serverId: configuration.activeServerId, serverHttpBaseUrl: readDaemonHomeServerHttpBaseUrl() }).homeDomainAction!(...args),
      }),
      resolveQualifiedConnectedAccountV4Support: () =>
        resolveQualifiedConnectedAccountAtomicV4Negotiation(
          serverFeaturesSnapshotStore.getSnapshot(),
        ),
      resolveConnectedAccountEndpoints: async ({ account, signal }) =>
        await establishedConnectedAccountRuntimeOwner.readConfiguredEndpoints({
          account,
          signal,
        }),
      qualifiedApi: {
        async listAccountsForServices(services, signal) {
          signal.throwIfAborted();
          const result = await listQualifiedConnectedAccountsV4({ token: credentials.token, services, signal,
            requestPurpose: 'connected-accounts:daemon-coordinator' });
          signal.throwIfAborted();
          return result;
        },
        async listAccounts(service, signal) {
          signal.throwIfAborted();
          const result = await listQualifiedConnectedAccountsV4({
            token: credentials.token,
            service,
            signal,
            requestPurpose: 'connected-accounts:purpose-binding',
          });
          signal.throwIfAborted();
          return result;
        },
        async listGroups(service, signal) {
          signal.throwIfAborted();
          const result = await listQualifiedConnectedAccountGroupsV4({
            token: credentials.token,
            service,
            signal,
          });
          signal.throwIfAborted();
          return result;
        },
        async readGroup(group, signal) {
          signal.throwIfAborted();
          const result = await readQualifiedConnectedAccountGroupV4({
            token: credentials.token,
            group,
            signal,
          });
          signal.throwIfAborted();
          return result;
        },
      },
      reloadController: pluginReloadController,
    });
    const connectedAccountRequestAuthRegistry =
      createConnectedAccountRequestAuthSubjectRegistry();
    let connectedAccountRequestAuthHttpPort: number | null = null;
    const readConnectedAccountRequestAuthHttpPort = () => {
      if (connectedAccountRequestAuthHttpPort === null) {
        throw new Error('connected_account_request_auth_http_port_unavailable');
      }
      return connectedAccountRequestAuthHttpPort;
    };
    let managedServiceEndpointReadHost:
      AgentExternalSessionsManagedEndpointReadHost | null = null;
    let managedServiceSessionBaseUrlResolver:
      ManagedServiceSessionBaseUrlResolver | null = null;
    let managedServiceSessionClientAccessResolver:
      ManagedServiceSessionClientAccessResolver | null = null;
    const managedProviderOperationAuthority =
      createManagedProviderOperationAuthority({
        materializationBaseDir: join(
          configuration.happyHomeDir,
          'providers',
          'managed-operation-auth',
        ),
        purposeBindingOwner: connectedAccountPurposeBindingRuntime,
        listActionFormConnectedAccountOptions:
          connectedAccountPurposeBindingRuntime.listActionFormConnectedAccountOptions,
        requestAuthRegistry: connectedAccountRequestAuthRegistry,
        resolveRequestAuthHttpPort: readConnectedAccountRequestAuthHttpPort,
        createRedactionLease: () =>
          createProviderRedactionLease({ values: [] }),
      });
    if (!daemonLockHandle) {
      throw new Error('Plugin runtime startup requires exclusive daemon ownership');
    }
    const reportOptionalCapabilityUnavailable = (result: Extract<DaemonOptionalCapabilityResult, { status: 'unavailable' }>) => {
      if (homeTransportCancellation.signal.aborted) return;
      logger.warn('[DAEMON RUN] Optional capability unavailable', {
        status: result.status,
        capability: result.capability,
        error: serializeAxiosErrorForLog(result.error),
      });
    };
    const accountCatalogWarmup = warmDaemonAccountCatalogs({
      credentials,
      logger,
      signal: homeTransportCancellation.signal,
    });
    const accountCatalogReadiness = settleDaemonOptionalCapability(
      'account_catalogs', accountCatalogWarmup.catalogsReady, reportOptionalCapabilityUnavailable,
    );
    releaseAcpCatalogHydrationObserver = installDaemonAcpCatalogHydrationObserver({ credentials,
      onReady: async input => {
        try {
          const accountId = readAccountIdFromToken(credentials.token);
          if (!accountId) return;
          await sweepRemovedAgentInstalls({ ...input, accountId, env: process.env,
            isDefinitionInUse: definitionId => isAgentInstallTargetInUse({ agentId: 'custom-acp', definitionId }, trackedSessionsByKey.values()) });
        } catch (error) {
          if (!input.signal?.aborted) logger.warn('[DAEMON RUN] Removed ACP install cleanup failed', error);
        }
      } });
    const externalSessionHostOperationOwner =
      createExternalSessionHostOperationOwner();
    if (!homeTarget.homeServerIdentityId && !serverFeaturesSnapshotStore.getSnapshot()) {
      // URL-only predecessor profiles join the existing startup discovery.
      await refreshServerFeaturesSnapshot();
    }
    const resolveCurrentMachineTarget = createBoundMachineTargetResolver({
      resolveCurrentMachineId: () => machineId,
      resolveCurrentServerIdentityId: resolveBoundHomeServerIdentityId,
    });
    const resolveCurrentMachineExecutionOriginContext =
      createCurrentMachineExecutionOriginContextResolver({
        get serverUrl() { return readManagedPolicyServerHttpBaseUrl(); },
        resolveCurrentMachineId: () => machineId,
        resolveCurrentServerIdentityId: resolveBoundHomeServerIdentityId,
      });
    const readManagedPolicyServerHttpBaseUrl = captureServerHttpBaseUrl();
    const pluginRemovalOrigin = await resolveCurrentMachineExecutionOriginContext();
    const managedPolicyHomeId = pluginRemovalOrigin?.serverIdentityId ?? null;
    const resolveWorkflowHomeServerIdentityId = (): string | undefined =>
      managedPolicyHomeId ?? resolveBoundHomeServerIdentityId() ?? undefined;
    const { installation: pluginRemovalInstallation, managedResourcePreflight } = await prepareDaemonPluginRemoval({
      credentials, get machineId() { return machineId; }, origin: pluginRemovalOrigin, readServerUrl: readManagedPolicyServerHttpBaseUrl,
      signal: homeTransportCancellation.signal,
    });
    const readCurrentManagedPolicyController = () => {
      const installation = readInstallationIdentityIfExistsSync();
      if (!managedPolicyHomeId || !installation || !externalActionAccountId) return null;
      return { homeId: managedPolicyHomeId, controller: { machineId, installationId: installation.installationId },
        custodianAccountId: externalActionAccountId, privateKey: installation.privateKey,
        token: credentials.token, serverUrl: readManagedPolicyServerHttpBaseUrl() };
    };
    const readCurrentManagedMachinePolicies = async (signal?: AbortSignal, selection?: Readonly<{
      managedId?: string; managedIds?: readonly string[]; target?: ManagedTargetRequesterV1;
    }>) => {
      const origin = await resolveCurrentMachineExecutionOriginContext(signal);
      const controller = readCurrentManagedPolicyController();
      if (!controller || !origin || origin.serverIdentityId !== controller.homeId || origin.machineId !== controller.controller.machineId) {
        throw Object.assign(new Error('controller_unavailable'), { code: 'controller_unavailable' });
      }
      return await readManagedMachinePolicyCensus({ ...controller, signal, ...selection });
    };
    const readCurrentManagedMachinePolicy = async (managedId: string, signal?: AbortSignal) =>
      (await readCurrentManagedMachinePolicies(signal, { managedId })).machines[0] ?? null;
    const readCurrentManagedMachineTarget = async (managedId: string, target: ManagedTargetRequesterV1, signal: AbortSignal) => {
      const { machines: [machine], targetAdmitted, targetPresetContent, targetRepositoryCacheSafe } = await readCurrentManagedMachinePolicies(signal, { managedId, target });
      return machine && targetAdmitted !== undefined ? { machine, admitted: targetAdmitted,
        repositoryCacheSafe: targetRepositoryCacheSafe === true, presetContent: targetPresetContent } : null;
    };
    const browserRuntimeActionExecute = api.createBrowserRuntimeActionExecutor({
      observeExecution: request => apiMachineForSessions
        ? apiMachineForSessions.observeActionExecution(request)
        : Promise.resolve({ ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' }),
    });
    confidentialSecretFill = api.createConfidentialSecretFillExecutor({ secretSources: daemonSecretSources,
      machineId: () => machineId, readHostIdentity: resolveCurrentMachineExecutionOriginContext });
    confidentialActionInputs = api.createConfidentialActionInputsExecutor({ secretSources: daemonSecretSources,
      machineId: () => machineId, readHostIdentity: resolveCurrentMachineExecutionOriginContext });
    const readPluginRegistrySourceHome = captureServerHttpBaseUrl();
    const pluginRegistrySourceHost = createCliRegistryHostV1({ credentials, secretSources: daemonSecretSources });
    const isolationWorkspaceScope = `${requesterRuntimeServerId}:${resolveAccountSettingsScopeKey(credentials)}`;
    const readIsolationRoots = () => {
      const workspaces = getActiveProjectAccountRowsSnapshot();
      if (configuration.activeServerId !== requesterRuntimeServerId) return null;
      return readMachineProjectWorkspaceRefs(workspaces, { scopeKey: isolationWorkspaceScope,
        serverId: requesterRuntimeServerId, homeServerIdentityId: resolveBoundHomeServerIdentityId(), machineId })
        ?.map(ref => ({ rootId: ref.id, path: ref.rootPath })) ?? null;
    };
    const isolationEffects = createDaemonAgentIsolationEffects({ getMachineClient: () => apiMachineForSessions,
      adminAccess: machineAdminAccessRoutes, readRoots: readIsolationRoots,
      subscribeRoots: subscribeActiveProjectAccountRowsSnapshot,
      trackedSessions: trackedSessionsByKey, sessionChanges: sessionActivity,
      protectedRoots: [configuration.happyHomeDir, '/opt/happier', '/var/lib/happier-agent'],
      privateRoots: [configuration.happyHomeDir],
      legacyPluginCodeRoot: resolveLegacyPluginGenerationRoot(configuration.happyHomeDir),
      releaseChannel: configuration.publicReleaseRing,
      prepareSyncEngine: async () => await (await import('@/workspaces/sync/workspaceSyncNativeRuntime'))
        .resolveWorkspaceSyncNativeRuntime({ releaseChannel: configuration.publicReleaseRing }),
      readMemberBindingScope: () => {
        const target = machineAdminAccessRoutes.target();
        const homeServerIdentityId = resolveBoundHomeServerIdentityId();
        return target && homeServerIdentityId ? { activeServerDir: configuration.activeServerDir,
          homeServerIdentityId, machineId: target.machineId, installationId: target.installationId } : null;
      },
    });
    machineRpcRouteAttachments.attachMachineAgentIsolationRoutes(isolationEffects);
    const readAgentIsolationSnapshot = () => {
      const snapshot = apiMachineForSessions?.getAgentIsolationSnapshot()
        ?? { enabled: true, status: { kind: 'unavailable' as const, code: 'metadata_unavailable' as const } };
      const workspaceRoots = (readIsolationRoots() ?? []).map(root => root.path);
      return { ...snapshot, workspaceRoots, daemonObservation: machineAdminAccessRoutes.observer.read() };
    };
    const agentIsolationReadiness = createMachineIsolationReadinessSignal({
      read: readAgentIsolationSnapshot,
      isUnread: isHostAgentIsolationPolicyUnread,
    });
    void resolvesWhenShutdownRequested.then(() => agentIsolationReadiness.close());
    const agentIsolation: import('./agentIsolation/agentIsolationLaunchPolicy').HostAgentIsolationLaunchContext = {
      managedHappierBinaryPath: resolveAgentIsolationSharedLaunchCli(isolationEffects),
      memberManagedHappierBinaryPath: isolationEffects.memberCliRuntime?.executable,
      qualifyNativeReadiness: createAgentIsolationNativeReadinessQualification({
        read: () => agentIsolation.read(), effects: isolationEffects,
      }),
      async readMember(input) {
        const machine = apiMachineForSessions;
        if (!machine) throw new Error('agent_isolation_unavailable');
        return machine.readAgentIsolationMember(input);
      },
      async prepareMember(input) {
        const machine = apiMachineForSessions;
        if (!machine) throw new Error('agent_isolation_unavailable');
        return machine.prepareAgentIsolationMember(input);
      },
      // Resolves only when Machine metadata is actually readable (or when the
      // daemon stops / registration terminally settles without a binding).
      awaitReadable: agentIsolationReadiness.awaitReadable,
      read: readAgentIsolationSnapshot,
    };
    /** Where a Run without a folder works for this requester, started by hand, by a schedule or by an Agent. */
    const readRequesterWorkFolder = (requester: Parameters<typeof resolveRequesterWorkFolder>[1], work: 'agent' | 'command', signal?: AbortSignal) =>
      resolveRequesterWorkFolder({ machineId, custodianAccountId: externalActionAccountId, agentIsolation,
        resolveCurrentMachineExecutionOriginContext }, requester, work, homeTransportCancellation.signal, signal);
    const deploymentAccountHomeServerId = configuration.activeServerId;
    const acquireServiceExportForward: NonNullable<ApiMachineClientLifecycleDependencies['acquireServiceExportForward']> = async input => {
        const runtime = machineIrohRuntime;
        const authorization = input.context.externalActionExecutionAuthorization;
        const requester = authorization ? readRequesterAccountActionContext(authorization) : undefined;
        const accountId = authorization?.binding.accountId ?? externalActionAccountId;
        const requesterCredentials = authorization ? requester?.credentials : credentials;
        if (!runtime || !accountId || !requesterCredentials || !machineId) throw Object.assign(
          new Error('The private service carrier is unavailable'), { code: 'machine_carrier_unavailable' });
        const requesterApi = await api.forCredentials(requesterCredentials);
        const nativeForward = await createServiceExportMachineForward({ accountId, localMachineId: machineId, runtime,
          resolveTrustRoots: resolvePeerMediationTrustRoots,
          readTargetMachine: (targetMachineId, signal) => runWithServerHttpBaseUrl(readDaemonHomeServerHttpBaseUrl(),
            () => requesterApi.getMachine(targetMachineId, { signal })),
          mintGrant: (request, signal) => runWithServerHttpBaseUrl(readDaemonHomeServerHttpBaseUrl(),
            () => requesterApi.mintPeerMediationRouteGrant(request, { signal })),
        })({ targetMachineId: input.targetMachineId, serviceExport: input.serviceExport, signal: input.signal,
          preferredListenPort: input.preferredListenPort, onFailure: input.onFailure, onRecovered: input.onRecovered });
        const forwardSignal = input.signal;
        const forget = () => {
          const owned = requesterServiceForwards.get(accountId);
          owned?.delete(forward);
          if (!owned?.size) requesterServiceForwards.delete(accountId);
          forwardSignal.removeEventListener('abort', forget);
        };
        const forward = { ...nativeForward, async close() {
          forget();
          await nativeForward.close();
        } };
        const owned = requesterServiceForwards.get(accountId) ?? new Set();
        owned.add(forward);
        requesterServiceForwards.set(accountId, owned);
        forwardSignal.addEventListener('abort', forget, { once: true });
        if (forwardSignal.aborted) forget();
        return forward;
    };
    let machineRegistrationSettled = false;
    let connectedAccountExportRefreshPending = false;
    const refreshConnectedAccountExports = async (): Promise<void> => {
      const signal = homeTransportCancellation.signal;
      if (signal.aborted) return;
      try {
        const accounts = await connectedAccountPurposeBindingRuntime.listCoordinatorAccounts(signal);
        await Promise.all(accounts.filter(profile => profile.revisionSemantics === 'revisioned').map(async profile => {
          try {
            await establishedConnectedAccountRuntimeOwner.refreshExportProjection({ account: profile.ref, signal });
          } catch (error) {
            if (!signal.aborted) logger.warn('[DAEMON RUN] Connected Account export metadata publication unavailable', {
              service: profile.ref.service,
              error: sanitizeConnectedServiceDiagnosticError(error, { redactedValues: [credentials.token] }),
            });
          }
        }));
      } catch (error) {
        if (!signal.aborted) logger.warn('[DAEMON RUN] Connected Account export metadata inventory unavailable', {
          error: sanitizeConnectedServiceDiagnosticError(error, { redactedValues: [credentials.token] }),
        });
      }
    };
    const issueMcpEventRequestAuth = createDaemonMcpRequestAuthForTest({ credentials, materializationBaseDir: connectedServicesMaterializationBaseDir,
      establishedOwner: establishedConnectedAccountRuntimeOwner,
      activatePurposeBindings: connectedAccountPurposeBindingRuntime.activatePurposeBindings,
      registry: connectedAccountRequestAuthRegistry,
      getHttpPort: readConnectedAccountRequestAuthHttpPort,
      isCurrent: () => !isDaemonQuiescing() && !homeTransportCancellation.signal.aborted,
    });
    const connectMcpEventServer = createMachineMcpEventConnector({
      credentials, readMachineId: () => machineId, readServerHttpBaseUrl: captureServerHttpBaseUrl(),
      issueRequestAuth: issueMcpEventRequestAuth,
    });
    let localInference: Promise<import('@/daemon/inference/createLocalInferenceService').DaemonLocalInferenceService> | undefined;
    const loadLocalInference = () => localInference ??= import('./inference/createLocalInferenceService')
      .then(({ createLocalInferenceService }) => createLocalInferenceService(() => machineBootstrapRuntime?.readInferenceWorker() ?? null));
    const pluginRuntimeOwner = createDaemonPluginRuntimeOwner({
      connectMcpEventServer,
      localInference: {
        status: async (request) => (await loadLocalInference()).status(request),
        run: async (...args) => (await loadLocalInference()).run(...args),
      },
      automationEventWatcherTransport: {
        async openBroker(request, signal) {
          signal.throwIfAborted();
          const publisherProof = await createDefaultPluginInstallationPublisherHeader({
            method: 'POST', path: PROVIDER_BROKER_OPEN_HTTP_PATH_V1, body: request,
          });
          signal.throwIfAborted();
          if (!publisherProof) throw new PluginError({ code: 'broker_unavailable', message: 'The watcher publisher proof is unavailable' });
          return await openTeamCredentialProviderBroker({ request, signal, token: credentials.token,
            serverBaseUrl: readDaemonHomeServerHttpBaseUrl(),
            requestHeaders: { [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: publisherProof } });
        },
        async openTunnel(request) {
          const runtime = machineIrohRuntime;
          if (!runtime || !externalActionAccountId) throw new PluginError({ code: 'broker_unavailable', message: 'The Machine carrier is unavailable' });
          return await createProviderBrokerMachineCarrierTunnelOpen({
            accountId: externalActionAccountId, localMachineId: machineId, runtime, resolveTrustRoots: resolvePeerMediationTrustRoots,
          })(request);
        },
      },
      acquireServiceExportForward,
      executeTeamCredentialBrokerAction,
      deploymentAccountExecution: {
        credentials,
        get serverUrl() { return readDaemonHomeServerHttpBaseUrl(); },
        serverId: deploymentAccountHomeServerId,
        serverIdentityId: managedPolicyHomeId ?? deploymentAccountHomeServerId,
        ...(machineId ? { machineId } : {}),
        connectedAccountPurposes: connectedAccountPurposeBindingRuntime,
        resolveServerFeaturesSnapshot: () => serverFeaturesSnapshotStore.getSnapshot(),
        isCurrent: async () => !homeTransportCancellation.signal.aborted
          && configuration.activeServerId === deploymentAccountHomeServerId,
      },
      agentIsolation,
      approvalStore: createCliApprovalsArtifactStore({ credentials,
        resolveServerFeaturesSnapshot: () => readServerFeaturesSnapshot(serverFeaturesSnapshotStore, refreshServerFeaturesSnapshot) }),
      readDaemonRights: () => apiMachineForSessions?.getMachineAdminAccessRights()
        ?? { observation: machineAdminAccessRoutes.observer.read(), freshness: 'stale' },
      signal: homeTransportCancellation.signal,
      publishDevelopmentReview: createDaemonPluginDevelopmentReviewApprovalPublisher({
        credentials,
        happyHomeDir: configuration.happyHomeDir,
        resolveCurrentMachineExecutionOriginContext,
      }),
      readSpawnFailureLimits: () => machineVitals?.latest()?.limits,
      ensureEnvironmentServices: async scope => {
        if (!apiMachineForSessions) throw new Error('Machine service recovery is unavailable');
        await apiMachineForSessions.ensureEnvironmentServices(scope);
      },
      happyHomeDir: configuration.happyHomeDir,
      marketplaceRegistryHost: {
        withSource: (sourceId, use) => runWithServerHttpBaseUrl(readPluginRegistrySourceHome(), () => pluginRegistrySourceHost.withSource(sourceId, use)),
      },
      ...(managedResourcePreflight ? { managedResourcePreflight } : {}),
      daemonDatabaseLimits: createMachinePluginDaemonDatabaseLimitsPolicy(),
      resolveCurrentMachineId: () => machineId,
      readDaemonRequesterWorkAttribution: () => projectDaemonRequesterWorkAttribution(
        machineResourceTarget(), resolveBoundHomeServerIdentityId()),
      machineAdmissionTransport,
      executeClientAction: createClientActionMachineRpcExecutor(() => apiMachineForSessions),
      machineActionDirectTargetTransport: {
        machineId,
        get prepareRequesterCredentials() { return apiMachineForSessions?.prepareRequesterCredentials; },
        machineServiceAction: request => apiMachineForSessions
          ? apiMachineForSessions.executeMachineServiceAction(request)
          : Promise.resolve(machineServiceAdmissionFailure('service.runtime.port')),
        invoke: async (method, request, options) => {
          const machine = apiMachineForSessions;
          if (!machine) throw Object.assign(new Error('Machine transport is unavailable'), { code: 'machine_transport_unavailable' });
          return await machine.invokeLocalMachineAction(method, request, options);
        },
      },
      resolveComposerMediaStageTransferRpcHandler: createDaemonPluginTransferRpcResolver(() => apiMachineForSessions),
      async openWorktreeCheckout(input) {
        if (!apiMachineForSessions) throw new PluginError({ code: 'filesystem_identity_custody_unavailable',
          message: 'Requester-bound checkout access is unavailable' });
        return await apiMachineForSessions.openPluginWorktreeCheckout(input);
      },
      resolveRequesterWorkspaceReader: async input => await apiMachineForSessions?.resolveRequesterWorkspaceReader(input)
        ?? { kind: 'unavailable' },
      worktreeReadTransfers: {
        read: (context, input) => {
          if (!apiMachineForSessions) throw new PluginError({ code: 'source_unavailable' });
          return apiMachineForSessions.worktreeReadTransfers.read(context, input);
        },
        close: (context, input) => apiMachineForSessions?.worktreeReadTransfers.close(context, input) ?? Promise.resolve(),
      },
      externalActionHomeBinding: {
        serverId: configuration.activeServerId,
        ...(managedPolicyHomeId ? { serverIdentityId: managedPolicyHomeId } : {}),
        ...(pluginRemovalInstallation ? {
          externalActionMachineRequestPrivateKey: pluginRemovalInstallation.privateKey,
          externalActionMachineInstallationId: pluginRemovalInstallation.installationId,
        } : {}),
      },
      resolveCurrentMachineExecutionOriginContext,
      resolveSessionResourceAccess: async (input) => {
        const currentApiMachine = apiMachineForSessions;
        if (!currentApiMachine) {
          throw new Error('plugin_resource_session_access_unavailable');
        }
        return await currentApiMachine.resolvePluginResourceSessionAccess(input);
      },
      // Automation Event Actions seal evidence with the Account id the Machine
      // connection already verified; they never re-read the profile per call.
      resolveAuthenticatedAccountId: async (signal) => {
        const accountId = await apiMachineForSessions?.resolveAuthenticatedAccountId(signal);
        if (!accountId) throw new Error('account_identity_unavailable');
        return accountId;
      },
      // Account Collection client preflight and plugin-facing feature decisions are
      // both advisory reads of this existing daemon-owned snapshot. Supplying it once
      // here keeps a single cache/currentness path; the resolved runtime fans it out.
      resolveServerFeaturesSnapshot: () => serverFeaturesSnapshotStore.getSnapshot(),
      staleCandidateCleanup: 'exclusiveHome',
      reloadController: pluginReloadController,
      availabilityReporter: createDaemonPluginAvailabilityReporter({
        credentials,
        getHomeServerIdentityId: resolveBoundHomeServerIdentityId,
        getMachineId: () => machineId,
        resolveServerUrl: readDaemonHomeServerHttpBaseUrl,
        signal: homeTransportCancellation.signal,
      }),
      connectedAccounts: connectedAccountPurposeBindingRuntime.owner,
      actionFormConnectedAccounts: Object.freeze({
        admitActionPurposeBindings:
          connectedAccountPurposeBindingRuntime.admitActionPurposeBindings,
        resolveBindingIntent:
          connectedAccountPurposeBindingRuntime.resolveBindingIntent,
        resolveBindingIntentSelection:
          connectedAccountPurposeBindingRuntime.resolveBindingIntentSelection,
        activatePurposeBindings:
          connectedAccountPurposeBindingRuntime.activatePurposeBindings,
      }),
      providers: providerOperationsSource,
      // Wait for the Account warmup attempt so healthy startup sees its hydrated
      // settings. The plugin census owns admission when Home is unavailable.
      awaitAccountSettingsReadiness: async () => { await accountCatalogReadiness; },
      accountStorageDependencies: {
        resolveBaseUrl: readDaemonHomeServerHttpBaseUrl,
        readTransportIdentity: () => apiMachine?.readServerTransportIdentity() ?? null,
        isAccountChangesCurrent: () => apiMachine?.hasCurrentAccountChangesFeed() === true,
      },
      onInitialRegistryPublished: resolveInitialPluginRegistryPublished,
      awaitInitialRuntimeActivation: async () => {
        await Promise.race([
          machineProviderBindingSettled,
          resolvesWhenShutdownRequested.then(() => undefined),
        ]);
      },
      onDurableRegistryApplied: () => {
        pluginRegistryProjectionInvalidation.invalidateProjection();
        reconcileTeamCredentialDirectMaterialAfterSourceChange('registry-applied');
      },
      onRuntimeProjectionInvalidated: () => {
        pluginRegistryProjectionInvalidation.invalidateProjection();
        reconcileTeamCredentialDirectMaterialAfterSourceChange('registry-invalidated');
      },
      managedProviderOperationAuthority,
      qualifiedConnectedAccountEstablishedRuntimeOwner:
        establishedConnectedAccountRuntimeOwner,
      reconcileConnectedAccountPurposePublication: async input => {
        await connectedAccountPurposeBindingRuntime.reconcileRegistryPublication(input);
        // Export metadata is a projection of the published registry. Purpose
        // admission above still settles atomically with that publication.
        if (machineRegistrationSettled) void refreshConnectedAccountExports();
        else connectedAccountExportRefreshPending = true;
      },
      runtimeActionExecute: browserRuntimeActionExecute,
      managedEndpointRead: async (input) => {
        const host = managedServiceEndpointReadHost;
        if (!host) {
          throw new Error(
            'Managed server endpoint read owner is unavailable',
          );
        }
        return await host(input);
      },
      resolveManagedServiceSessionBaseUrl: async (input) => {
        const resolver = managedServiceSessionBaseUrlResolver;
        if (!resolver) {
          throw new Error('Managed server Session endpoint owner is unavailable');
        }
        return await resolver(input);
      },
      resolveManagedServiceSessionClientAccess: async (input) => {
        const resolver = managedServiceSessionClientAccessResolver;
        if (!resolver) {
          throw new Error('Managed server Session client access owner is unavailable');
        }
        return await resolver(input);
      },
      externalSessionPluginAdmissionOwner: pluginAdmissionOwner,
      resolveExternalSessionCurrentMachineId: () => machineId,
      externalSessionHostOperationOwner,
      externalSessionsActiveServerDir: configuration.activeServerDir,
      externalSessionsActiveServerId: configuration.activeServerId,
      ...(pluginRecoveryRequested ? { startupMode: 'pluginRecovery' as const } : {}),
    });
    pluginChangeService = pluginRuntimeOwner.changeService;
    // Plugin startup can execute Actions and materialize Session resources.
    await Promise.all([approvalRecovery, projectRowsReadiness, skillCleanupReadiness]);
    homeTransportCancellation.signal.throwIfAborted();
    const pluginRuntimeInitialization = settleDaemonOptionalCapability(
      'plugin_runtime', pluginRuntimeOwner.initialize(), reportOptionalCapabilityUnavailable,
    );
    // The installed Event declaration owner subscribes before the first catalog read.
    const mcpEventSourcesReady = pluginRuntimeInitialization.then(async result => {
      if (result.status === 'ready') {
        await pluginRuntimeOwner.prepareMcpEventSources(accountCatalogWarmup.prepareMcpEventSources);
      }
    }).catch(() => logger.debug('[DAEMON RUN] MCP event catalog warmup unavailable'));
    const recoverPluginDatabaseAllocations = () => {
      void pluginRuntimeOwner.recoverDaemonDatabaseAllocations();
    };
    const unsubscribeDatabaseVolumeRecovery = storageVitals.subscribeVolumes(recoverPluginDatabaseAllocations);
    homeTransportCancellation.signal.addEventListener('abort', unsubscribeDatabaseVolumeRecovery, { once: true });
    // A role toggle republishes only the plugins whose role admission changed; no restart.
    bootMachineRoles.subscribe(() => {
      void pluginRuntimeInitialization.then(() => pluginRuntimeOwner.refreshMachineRoleAdmission())
        .catch(error => logger.warn('[DAEMON RUN] Machine role plugin admission refresh failed', error));
    });
    // The connected Account lifecycle starts migration. Native capture can
    // observe that work without starting an inventory on a Session event.
    type IdentityBackfill = ReturnType<typeof startDaemonExternalSessionIdentityBackfill>;
    let externalSessionIdentityBackfill: { machineId: string; settled: IdentityBackfill } | undefined;
    const migrateLegacySessionState = async (requestedSignal: AbortSignal): Promise<boolean> => {
      const binding = machineId;
      const signal = AbortSignal.any([requestedSignal, homeTransportCancellation.signal]);
      if (signal.aborted) return false;
      const retained = externalSessionIdentityBackfill;
      if (retained && retained.machineId === binding) return await retained.settled !== null;
      const settled: IdentityBackfill = (async () => {
        if (!binding || signal.aborted) return null;
        let unresolved: Awaited<IdentityBackfill> = null;
        const capability = await settleDaemonOptionalCapability(
          'external_session_identity_backfill',
          startDaemonExternalSessionIdentityBackfill({
            credentials, machineId: binding, reloadController: pluginReloadController, signal,
          }).then(result => { unresolved = result; }),
          failure => { if (!signal.aborted) reportOptionalCapabilityUnavailable(failure); },
        );
        return capability.status === 'ready' && binding === machineId ? unresolved : null;
      })().then(unresolved => {
        if (!unresolved && externalSessionIdentityBackfill?.settled === settled) externalSessionIdentityBackfill = undefined;
        return unresolved;
      });
      externalSessionIdentityBackfill = { machineId: binding, settled };
      return await settled !== null;
    };
    const waitForExternalSessionIdentityBackfill = async () => {
      const retained = externalSessionIdentityBackfill;
      return retained && retained.machineId === machineId ? await retained.settled : null;
    };
    await accountCatalogReadiness;
    const registryUpdateCheck = createCliRegistryUpdateCheck({ credentials, secretSources: daemonSecretSources, signal: homeTransportCancellation.signal });
    const installRequiredPlugins = createRequiredPluginInstaller({
      happyHomeDir: configuration.happyHomeDir, changeService: pluginRuntimeOwner.changeService,
    });
    // A Session start tries again what an unreachable catalogue left missing.
    const checkRegistryUpdates = async () => {
      await pluginRuntimeInitialization;
      await runWithServerHttpBaseUrl(readPluginRegistrySourceHome(), installRequiredPlugins);
      await startBackgroundRegistryUpdateCheck(registryUpdateCheck);
    };
    void checkRegistryUpdates()
      .catch(error => { if (!homeTransportCancellation.signal.aborted) logger.warn('[DAEMON RUN] Registry update check failed', error); });
    await Promise.race([
      initialPluginRegistryPublished,
      pluginRuntimeInitialization,
    ]);
    void connectedServiceMaterializedHomeCleanupScheduler.reconcile().catch((error) => {
      logger.debug('[DAEMON RUN] Connected-service materialized home startup reconciliation failed (non-fatal)', error);
    });
    // Publish the restart fence before any spawn admission can reuse a stale
    // process. Physical retirement waits for machine mutation custody below.
    await reconcileAgentRuntimeRestartDisposition({
      trackedSessions: trackedSessionsByKey.values(),
      isShuttingDown: isDaemonQuiescing,
      deferRunnerAuthorityReattach: true,
    });
    const connectedAccountDaemonRuntime = createConnectedAccountDaemonRuntime({
      reloadController: pluginReloadController,
      persistence: connectedAccountPersistence,
      configurationOwner: connectedAccountConfigurationOwner,
      resolveExecutionMachine: resolveCurrentMachineTarget,
      resolvePeerOperationTransport: ({ service, operation }) =>
        resolveQualifiedConnectedAccountPeerOperationTransport({
          snapshot: serverFeaturesSnapshotStore.getSnapshot(),
          serverContract:
            apiMachineForSessions
              ?.getSessionSyncPendingInputServerContractResult()
              ?? null,
          service,
          operation,
        }),
      configurationConsequences: {
        prepareScopeChange: establishedConnectedAccountRuntimeOwner.prepareScopeChange,
        async assertAvailable() {
          if (!connectedServiceRefreshCoordinator) {
            throw Object.assign(
              new Error(
                'Connected-account configuration consequence coordinator is unavailable',
              ),
              {
                code:
                  'connected_account_configuration_consequence_unavailable',
              },
            );
          }
        },
        async apply(input) {
          const coordinator = connectedServiceRefreshCoordinator;
          if (!coordinator) {
            throw Object.assign(
              new Error(
                'Connected-account configuration consequence coordinator became unavailable',
              ),
              {
                code:
                  'connected_account_configuration_consequence_unavailable',
              },
            );
          }
          await coordinator
            .applyQualifiedConnectedAccountConfigurationConsequence(input);
        },
      },
      revocation: {
        token: credentials.token,
        establishedRuntimeOwner: establishedConnectedAccountRuntimeOwner,
        cleanupAccountHomes: account => connectedServiceGroupHomeCleanupScheduler.scheduleDeletedAccountCleanup({ account }),
        legacyCredentialApi: api,
        resolveV4Support: () =>
          resolveQualifiedConnectedAccountAtomicV4Negotiation(
            serverFeaturesSnapshotStore.getSnapshot(),
          ),
        resolveRemovalReviewSupport: () =>
          resolveQualifiedConnectedAccountRemovalReviewNegotiation(
            serverFeaturesSnapshotStore.getSnapshot(),
          ),
      },
    });
    const createDaemonAccountServerActions = () => createAccountServerActionDeps({
        token: credentials.token,
        credentials,
        serverId: configuration.activeServerId,
        serverHttpBaseUrl: readDaemonHomeServerHttpBaseUrl(),
        resolveServerFeaturesSnapshot: () => serverFeaturesSnapshotStore.getSnapshot(),
      });
    const homeDomainAction = externalActionAccountId
      ? (...args: Parameters<NonNullable<ReturnType<typeof createAccountServerActionDeps>['homeDomainAction']>>) =>
          createDaemonAccountServerActions().homeDomainAction!(...args)
      : undefined;
    const teamCredentialShareAdmission = createTeamCredentialShareAdmission({
      read: () => readTeamCredentialShares({ credentials, serverBaseUrl: readDaemonHomeServerHttpBaseUrl(),
        signal: homeTransportCancellation.signal }),
    });
    if (externalActionAccountId && homeDomainAction) {
        const reconciler = createDaemonTeamCredentialDirectMaterialReconciler({
          token: credentials.token,
          accountId: externalActionAccountId,
          readXWingPublicKey: () => readOwnAccountXWingPublicKey(credentials),
          signal: homeTransportCancellation.signal,
          homeDomainAction,
          shareAdmission: teamCredentialShareAdmission,
          isAccountChangesObserverCurrent: () => apiMachine?.hasCurrentAccountChangesObserver() === true,
          establishedRuntimeOwner: establishedConnectedAccountRuntimeOwner,
          async listAccounts(service, signal) {
            return await listQualifiedConnectedAccountsV4({ token: credentials.token, service, signal,
              requestPurpose: 'connected-accounts:team-reconciliation' });
          },
          async readGroup(source, signal) {
            return await readQualifiedConnectedAccountGroupV4({
              token: credentials.token,
              group: source.target,
              signal,
            });
          },
          async resolveProviderSource(source, signal) {
            const expectedScopeKey = resolveAccountSettingsScopeKey(credentials);
            const catalog = await prepareProviderConnectionsCatalogForCli({ expectedScopeKey, signal });
            if (catalog.status !== 'ready') throw createProviderCatalogAdmissionError(catalog);
            const accountSnapshot = getActiveAccountSettingsSnapshot();
            if (!accountSnapshot) throw createProviderErrorV1('provider_authorization_changed');
            const lease = await acquireAuthoritativePluginRuntimeRegistryLease({
              happyHomeDir: configuration.happyHomeDir,
              controller: pluginReloadController,
            });
            try {
              const registry = resolveProviderContributionRegistryView(
                lease.registry.contributes,
                lease.durableRevision,
                lease.registry.readPluginOccurrenceId,
              );
              const dnsEvidenceByEndpointUrl = await collectProviderConnectionDnsEvidence({
                connectionId: source.connectionId,
                machineId,
                providerSettings: readProviderSettingsForCli(accountSnapshot).settings,
                registry,
                lifetime: createProviderOperationLifetime({
                  signal,
                }),
              });
              const resolved = await resolveAdmittedProviderConnectionDirectSourceSnapshot({
                source,
                machineId,
                expectedScopeKey,
                registry,
                dnsEvidenceByEndpointUrl,
                getAccountSettingsSnapshot: getActiveAccountSettingsSnapshot,
                signal,
              });
              if (!resolved.ok) throw resolved.error;
              const credential = await materializeProviderConnectionDirectCredential({
                expected: resolved.snapshot,
                registry,
                dnsEvidenceByEndpointUrl,
                getAccountSettingsSnapshot: getActiveAccountSettingsSnapshot,
              });
              if (!credential.ok) throw credential.error;
              const directSnapshot = createProviderConnectionTeamCredentialSourceSnapshot({
                sourceAccountId: externalActionAccountId,
                expected: resolved.snapshot,
                resolvedCredential: credential.credential,
                isPersistedSourceCurrent: () => true,
                async isProviderSourceCurrent(expected) {
                  const currentSnapshot = getActiveAccountSettingsSnapshot();
                  if (!currentSnapshot) return false;
                  const currentLease = await acquireAuthoritativePluginRuntimeRegistryLease({
                    happyHomeDir: configuration.happyHomeDir,
                    controller: pluginReloadController,
                  });
                  try {
                    const currentRegistry = resolveProviderContributionRegistryView(
                      currentLease.registry.contributes,
                      currentLease.durableRevision,
                      currentLease.registry.readPluginOccurrenceId,
                    );
                    const currentDnsEvidence = await collectProviderConnectionDnsEvidence({
                      connectionId: source.connectionId,
                      machineId,
                      providerSettings: readProviderSettingsForCli(currentSnapshot).settings,
                      registry: currentRegistry,
                      lifetime: createProviderOperationLifetime({
                        signal,
                      }),
                    });
                    return isProviderConnectionDirectSourceCurrent({
                      expected,
                      registry: currentRegistry,
                      dnsEvidenceByEndpointUrl: currentDnsEvidence,
                      getAccountSettingsSnapshot: getActiveAccountSettingsSnapshot,
                    });
                  } finally {
                    await currentLease.release();
                  }
                },
              });
              if (!directSnapshot) throw createProviderErrorV1('provider_credential_transport_unavailable');
              return directSnapshot;
            } finally {
              await lease.release();
            }
          },
        });
        const reconcileNativeHomes = createTeamCredentialNativeHomeCredentialReconciler({
          baseDir: connectedServicesMaterializationBaseDir,
          homeDomainAction,
          signal: homeTransportCancellation.signal,
        });
        const reconcileIfEnabled = async (
          wakeReason?: TeamCredentialDirectMaterialWakeReason,
          sourceWake?: TeamCredentialDirectMaterialSourceWake,
        ) => {
          const snapshot = serverFeaturesSnapshotStore.getSnapshot();
          if (
            snapshot?.status !== 'ready'
            || readServerEnabledBit(snapshot.features, 'teams.credentialResources') !== true
          ) return { prepared: 0, remaining: 0, failures: [] };
          const cleanup = !wakeReason || wakeReason === 'request' || wakeReason === 'startup' || wakeReason.startsWith('account-')
            ? reconcileNativeHomes()
            : Promise.resolve();
          // Both duties consume the existing natural wake; report either failure.
          const [publication, withdrawal] = await Promise.allSettled([reconciler.reconcile(wakeReason, sourceWake), cleanup]);
          const failures = [publication, withdrawal].flatMap(result => result.status === 'rejected' ? [result.reason] : []);
          if (failures.length) throw new AggregateError(failures, 'Team credential reconciliation failed');
          if (publication.status === 'fulfilled') return publication.value;
          throw publication.reason;
        };
        const reconcileDirectMaterialBestEffort = (wakeReason: TeamCredentialDirectMaterialWakeReason, sourceWake?: TeamCredentialDirectMaterialSourceWake) => void reconcileIfEnabled(wakeReason, sourceWake).catch((error) => logger.debug(
            '[DAEMON RUN] Team credential direct-material reconciliation failed (non-fatal)',
            { error: serializeAxiosErrorForLog(error) },
          ));
        reconcileTeamCredentialDirectMaterialAfterSourceChange = reconcileDirectMaterialBestEffort;
        // Direct preparation consumes Provider settings, Saved Secrets and the
        // Account lifetime from the snapshot, which publishes only on change;
        // Team grant, recipient and connected-service facts arrive through the
        // AccountChange wake attached with the machine client below.
        teamCredentialDirectMaterialChangeCleanup = subscribeTeamCredentialDirectMaterialSourceChanges(
          (_previous, _next, wake) => reconcileDirectMaterialBestEffort('source-snapshot', wake),
        );
    }
    machineRpcRouteAttachments.attachConnectedAccountDaemonRuntime(
      connectedAccountDaemonRuntime,
    );
    machineRpcRouteAttachments.attachConnectedAccountPurposeBindingRuntime(
      connectedAccountPurposeBindingRuntime,
    );
    const openTeamCredentialProviderBinding: NonNullable<
      Parameters<typeof StartDaemonSessionControlRuntime>[0]['openTeamCredentialProviderBinding']
    > | undefined = homeDomainAction && externalActionAccountId
      ? async (input) => {
          const workerMachineId = machineId;
          return await openDaemonSessionTeamCredentialProviderBinding(input, {
            machineId: workerMachineId,
            accountId: externalActionAccountId,
            serverId: requesterRuntimeServerId,
            serverHttpBaseUrl: readRequesterRuntimeServerHttpBaseUrl(),
            credentials,
            happyHomeDir: configuration.happyHomeDir,
            controller: pluginReloadController,
            runtime: machineIrohRuntime,
            resolveTrustRoots: resolvePeerMediationTrustRoots,
            openVendorNative: createDaemonSessionTeamCredentialNativeOpen({
              machineId: workerMachineId, accountId: externalActionAccountId, credentials,
              providerSettingsOperationContext: input.providerSettingsOperationContext,
              serverHttpBaseUrl: readRequesterRuntimeServerHttpBaseUrl(),
              installationIdentity: readInstallationIdentityIfExistsSync(),
              resolveCurrentMachineExecutionOriginContext: async signal =>
                isDaemonQuiescing() || homeTransportCancellation.signal.aborted ? null
                  : await resolveCurrentMachineExecutionOriginContext(signal),
            }),
          });
        }
      : undefined;
    let createRequesterRuntime: ((bootstrap: AdmittedRequesterSessionBootstrap, signal?: AbortSignal,
      options?: Readonly<{ bootstrapOwnership?: 'borrowed' }>) => Promise<RequesterSessionRuntimeContext | null>) | null = null;
    // Settles when the factory above is installed (startup finished) or Home transport ends.
    // Sessions recovered before then (a host update hands its Sessions over during startup)
    // wait for it instead of being refused as having no requester custody.
    let markRequesterRuntimeCreatable!: () => void;
    const requesterRuntimeCreatable = new Promise<void>(resolve => { markRequesterRuntimeCreatable = resolve; });
    homeTransportCancellation.signal.addEventListener('abort', () => markRequesterRuntimeCreatable(), { once: true });
    const whenRequesterRuntimeCreatable = async (signal?: AbortSignal): Promise<void> => {
      if (createRequesterRuntime || signal?.aborted) return;
      await new Promise<void>(resolve => {
        const done = () => { signal?.removeEventListener('abort', done); resolve(); };
        signal?.addEventListener('abort', done, { once: true });
        void requesterRuntimeCreatable.then(done);
      });
    };
    const readRequesterRuntimeServerHttpBaseUrl = captureServerHttpBaseUrl();
    const renewKeptWorkflowAccounts = createKeptWorkflowAccountRenewal(() => {
      const serverIdentityId = resolveBoundHomeServerIdentityId();
      return serverIdentityId && !isDaemonQuiescing() ? { credentials, machineId, serverId: requesterRuntimeServerId, serverIdentityId,
        serverHttpBaseUrl: readRequesterRuntimeServerHttpBaseUrl(),
        resolveServerFeaturesSnapshot: () => serverFeaturesSnapshotStore.getSnapshot() } : null;
    });
    homeTransportCancellation.signal.addEventListener('abort', observeOwnAgentsKeptElsewhere(renewKeptWorkflowAccounts), { once: true });
    // For a sign-in replaced while this computer was off, or whose renewal failed. Once, not at each reconnect.
    let renewKeptWorkflowAccountsAtStart: (() => void) | undefined = renewKeptWorkflowAccounts;
    const openProviderBrokerForAccount: Parameters<typeof StartDaemonSessionControlRuntime>[0]['openAccountConnectionProviderBrokerAccess'] =
      managedPolicyHomeId && externalActionAccountId ? async (request, requester) => {
        const runtime = machineIrohRuntime;
        if (!runtime) throw createNativeRuntimeAbsentProviderBrokerError(request);
        const accountId = requester?.bootstrap.attribution.accountId ?? externalActionAccountId;
        const homeId = requester?.homeId ?? managedPolicyHomeId;
        return await openAccountConnectionProviderBrokerAccess({
          ...request, homeId, accountId, initiatorMachineId: machineId,
          openBroker: (openRequest, signal) => requester
            ? runWithServerHttpBaseUrl(requester.bootstrap.serverHttpBaseUrl,
              () => requester.api.openAccountConnectionProviderBroker(openRequest, { signal }))
            : api.openAccountConnectionProviderBroker(openRequest, { signal }),
          openTunnel: createProviderBrokerMachineCarrierTunnelOpen({
            homeId, accountId, localMachineId: machineId,
            runtime, resolveTrustRoots: resolvePeerMediationTrustRoots,
          }),
        });
      } : undefined;
    const openRunAccountConnectionSource: Parameters<typeof StartDaemonSessionControlRuntime>[0]['openAccountConnectionManagedConsumerSource'] =
      managedPolicyHomeId && externalActionAccountId && openProviderBrokerForAccount
      ? async (context, requester) => {
        if (requester && requester.bootstrap.homeServerIdentityId !== managedPolicyHomeId) return null;
        return await createDaemonAccountConnectionManagedConsumerOpen({
          homeId: managedPolicyHomeId, accountId: requester?.bootstrap.attribution.accountId ?? externalActionAccountId,
          machineId: () => machineId,
          isHomeCurrent: () => !isDaemonQuiescing() && configuration.activeServerId === requesterRuntimeServerId,
          custody: targetMachineId => createManagedProviderExplicitStartCustody({ machineId: targetMachineId,
            happyHomeDir: configuration.happyHomeDir, controller: pluginReloadController,
            ...(requester ? { accountAuthority: requester.createManagedProviderAccountAuthority(managedProviderOperationAuthority) } : {}),
          }),
          withRegistry: async read => {
            const lease = await acquireAuthoritativePluginRuntimeRegistryLease({
              happyHomeDir: configuration.happyHomeDir, controller: pluginReloadController,
            });
            try { return await read(resolveProviderContributionRegistryView(lease.registry.contributes,
              lease.durableRevision, lease.registry.readPluginOccurrenceId)); }
            finally { await lease.release(); }
          },
          projectModelsForAccount: async (request, context) => {
            const producer = providerOperationsProducer;
            if (!producer) throw new Error('provider_source_projection_unavailable');
            return await producer.machineServices.projectModelsForAccount(request, context);
          },
          openRemote: async (request) => {
            if (!machineIrohRuntime) {
              reportAccountConnectionProviderBrokerOpenFailure({ reason: 'native_runtime_absent' });
              return null;
            }
            return await openProviderBrokerForAccount(request, requester ? { ...requester, homeId: managedPolicyHomeId } : undefined);
          },
        })(context);
      }
      : undefined;
    const requesterMachineAdmissionBoundary = (attribution?: AdmittedRequesterSessionBootstrap['attribution']) => ({
      machineId, daemonToken: credentials.token, readInstallation: readInstallationIdentityIfExistsSync,
      getObservedServerIdentityId: () => resolveBoundHomeServerIdentityId(),
      signal: homeTransportCancellation.signal,
      readAgentIsolation: () => agentIsolation.read(),
      awaitAgentIsolationReadable: agentIsolation.awaitReadable,
      isHomeCurrent: () => configuration.activeServerId === requesterRuntimeServerId
        && (!attribution || attribution.serverId === requesterRuntimeServerId && attribution.machineId === machineId),
    });
    const releaseRequesterSessionRuntimeContext = async (context: RequesterSessionRuntimeContext): Promise<void> => {
      await releaseUnretainedRequesterSessionRuntimeContext(context,
        [...trackedSessionsByKey.values()].map(tracked => tracked.requesterSessionRuntimeContext));
    };
    const resolveRequesterSessionRuntimeContext = createRequesterSessionRuntimeContextResolver({
      trackedSessions: trackedSessionsByKey,
      getCreateRuntime: () => createRequesterRuntime,
      whenRuntimeCreatable: whenRequesterRuntimeCreatable,
      onRecoveryRefused: refusal => settleRequesterPendingSessionPreparationRefusal({ refusal,
        onActivationRejected: async event => { await guardSessionRestoration?.onActivationRejected(event); } }),
      recoverBootstrap: ({ sessionId, attribution: stamp, tracked, signal, onRecoveryRefused, pendingBootstrap, observeAuthorizedSessionSnapshot }) => resolveRequesterSessionBootstrapFromCustody({ happyHomeDir: configuration.happyHomeDir,
        serverId: requesterRuntimeServerId, sessionId, serverHttpBaseUrl: readRequesterRuntimeServerHttpBaseUrl(),
        signal,
        onRecoveryRefused,
        pendingBootstrap,
        observeAuthorizedSessionSnapshot,
        machineAdmissionBoundary: requesterMachineAdmissionBoundary(),
        readInstalledAccountCredentials: async () => credentials,
        ...(stamp ? { expectedAttribution: stamp } : {}),
        // Retained attribution is not proof that a legacy Session has a
        // private file. Its actual owner is still verified by the custody owner.
        ...(tracked || stamp?.accountId === externalActionAccountId ? { legacyOwnerCredentials: credentials } : {}) }),
    });
    publishSessionPluginCatalogInvalidation = revision => {
      const projection = { runtimeId, contributionRegistryProjectionRevision: revision };
      for (const tracked of trackedSessionsByKey.values()) {
        if (!tracked.happySessionId) continue;
        void (async () => {
          const requester = await resolveRequesterSessionRuntimeContext(tracked.happySessionId!, tracked.requesterWorkAttributionV1);
          try {
            const result = await withTrackedSessionRpcContext({
              tracked, credentials, custodianAccountId: externalActionAccountId,
              serverId: requesterRuntimeServerId, machineId,
              serverHttpBaseUrl: readRequesterRuntimeServerHttpBaseUrl(),
              ...(requester ? { requesterBootstrap: requester.bootstrap } : {}),
              isTrackedCurrent: () => !admissionDrain.isPublicationQuiescing()
                && isCurrentTrackedSession(trackedSessionsByKey, tracked),
            }, callRpc => callRpc(SESSION_RPC_METHODS.SESSION_PLUGIN_CATALOG_INVALIDATE_V1, projection));
            if (!result || typeof result !== 'object' || !('ok' in result) || result.ok !== true) {
              logger.debug('[DAEMON RUN] Session plugin catalog hint unavailable', { sessionId: tracked.happySessionId });
            }
          } finally {
            if (requester) await releaseRequesterSessionRuntimeContext(requester);
          }
        })().catch(error => logger.debug('[DAEMON RUN] Session plugin catalog hint failed', {
          sessionId: tracked.happySessionId, error: error instanceof Error ? error.message : String(error),
        }));
      }
    };
    const ownedConnectedServiceRuntimeRegistry = connectedServiceRuntimeRegistry.scopeToRequester(target => {
      const tracked = trackedSessionForSingleSessionProcess(trackedSessionsByKey, target.pid)
        ?? [...trackedSessionsByKey.values()].find(candidate => candidate.happySessionId === target.sessionId);
      const stamp = target.requesterWorkAttributionV1 ?? tracked?.requesterWorkAttributionV1 ?? tracked?.spawnOptions?.requesterWorkAttributionV1;
      return !stamp || stamp.serverId === configuration.activeServerId && stamp.accountId === externalActionAccountId;
    }, externalActionAccountId ? { serverId: requesterRuntimeServerId, accountId: externalActionAccountId } : undefined);

    let recordingTransferLifecycle: import('@/machines/transfer/directTransferServerLifecycle').DirectTransferServerLifecycle | null = null;
    const { startDaemonSessionControlRuntime } = await import('./startup/startDaemonSessionControlRuntime');
    const {
      processOwnershipRuntime,
      processActionLifecycle,
      processActionOwnerAdapters,
      guardSources,
      executeGuardLeftBehindAction,
      ownerRemainder,
      sessionLiveWorkProducer,
      sessionLaunchActivity,
      dispatchSessionFollowOccurrence,
      spawnSession,
      spawnSessionForInternalResume,
      stopSession,
      stopRequesterSessionForHandoff,
      isSessionAlreadyRunning,
      isSessionRespawnPending,
      isSessionAgentKept,
      sessionRunnerStatus,
      restartStaleSessionRunnersAfterDaemonStart,
      endRunnersWithoutTheirSignIn,
      hasPendingRunnerRestarts: readPendingRunnerRestarts,
      onChildExited,
      onTrackedSessionHealthy,
      releaseExitedForegroundOwners,
      controlPort,
      controlToken,
      daemonWorkSignal,
      stopControlServer,
      initializeReattachedSessions,
      activateRuntimeAuthRecoveryAfterStatePublication,
      connectedServiceAuthGroupPreTurnSwitchCoordinator,
      connectedServicePredictiveSwitchGuard,
      consumeCommittedAuthGroupGeneration,
      requestConnectedServiceRefreshRestartSignal,
      cancelConnectedServiceRuntimeAuthRecovery,
      checkRuntimeAuthUsageLimitRecovery,
      settleLostRuntimeAuthUsageLimitWait,
      ownsProtectedSessionUsageLimitRecovery,
      wakeRuntimeAuthRecoveryPresentation,
      retryTemporaryThrottleNow,
      cancelTemporaryThrottleRecovery,
      restoreReattachedSessionTargetRelays,
      reconcileReattachedConnectedServiceCredentialProjection,
      reconcileConnectedServicesProjection,
      awaitAgentSessionOpen,
      prestartSessionHost,
      setSessionHostIdleWarmth,
      installExternalSessionHostOperations,
      readMaterializedStateObservationBinding,
      resolveExecutionRunLiveBrokerAuthority,
      readRequesterNativeOfferedModel,
      multiProviderPoolLaunch,
      withSessionConfigOptionEnvironment,
      readSessionConnectedServiceAuthOptions,
      withSessionAccountContext,
      providerAccountUsageStore,
      resolveProviderAccountUsageStore,
      flushProviderAccountUsagePersistence,
      connectedServiceRuntimeQuotaSnapshots,
      createAgentCatalogObservation,
      connectedAccountProviderRequestAuth,
      connectedAccountUsage,
      externalActionIngressOwner,
      managedMachinePolicyAdapter,
      readManagedServiceCurrentLogPaths,
      retireEndedRunnerOwnedState,
      retireSessionRunnerOwnedManagedServices,
      requestManagedServiceRecovery: requestManagedServiceRecoveryFromSessionControl,
      refreshBrowserRouteOwners: refreshBrowserRouteOwnersFromSessionControl,
      purgeBrowserStorageForSessionDeleted,
      processLeftBehindPass: sessionControlLeftBehindPass,
      materializeSessionProcessEnvironment,
    } = await startDaemonSessionControlRuntime({
      accountKeyReceived,
      readRecordingTransferLifecycle: () => recordingTransferLifecycle,
      onMemoryCommittedRows: async batch => await roleActivations?.get('memory')?.worker?.noteCommittedRows?.(batch) ?? false,
      acquireServiceExportForward,
      subscribeSessionHostHomeFeatures: (listener, retire) => {
        const signal = homeTransportCancellation.signal;
        if (signal.aborted) {
          retire();
          return () => {};
        }
        let sent: ReturnType<typeof projectSessionHostHomeFeatures> | undefined;
        const unsubscribe = serverFeaturesSnapshotStore.subscribe(snapshot => {
          const projected = projectSessionHostHomeFeatures(snapshot);
          if (!isDeepStrictEqual(sent, projected)) {
            sent = projected;
            listener(projected);
          }
        });
        signal.addEventListener('abort', retire, { once: true });
        return () => {
          signal.removeEventListener('abort', retire);
          unsubscribe();
        };
      },
      listActionFormConnectedAccountOptions: connectedAccountPurposeBindingRuntime.listActionFormConnectedAccountOptions,
      agentIsolation,
      observeSessionScopeExit: async tracked => {
        const result = await sessionCeiling?.observeRunnerExit(tracked);
        if (result?.status === 'unavailable') logger.warn('[DAEMON RUN] Session scope exit memory evidence unavailable', { sessionId: tracked.happySessionId });
        void archivedManagedCheckoutExitRetry?.onSessionExit();
      },
      readSpawnFailureLimits: () => machineVitals?.latest()?.limits,
      readMachineResourcesPolicy: () => machineResourcesPolicy?.read() ?? { status: 'unavailable' },
      readDoctorResourceVitals: () => ({ sample: machineVitals?.latest() ?? null,
        attention: machineResourceSummary?.getSummary()?.attention ?? null, self: daemonSelfVitals.snapshot() }),
      readMachine: (id, options) => api.getMachine(id, options),
      checkRegistryUpdates,
      openTeamCredentialQuotaTunnel,
      readRecipientTeamCredentialQuota,
      skillStore,
      skillUsageRecorder,
      endedProcessRoots: () => [...endedProcessRoots.values()],
      retainEndedProcessRoots: roots => {
        for (const root of roots) retainEndedProcessRoot(root);
        requestManagedServiceRecovery();
      },
      admissionDrain,
      isWaitingForAccountKey: () => isWaitingForAccountKey(credentials, readDaemonHomeServerHttpBaseUrl()),
      isAccountKeyReceived: accountKeyReplacement.isReceived,
      requesterSessionCustodyServerId: requesterRuntimeServerId,
      readLiveWorkInventory: managedActivity.read,
      projectManagedServiceActivity: serviceActivity,
      // Registration can replace the bootstrap identity after this runtime starts.
      get machineId() { return machineId; },
      managedProviderOperationAuthority,
      executeTeamCredentialBrokerAction,
      prepareTeamCredentialNativeSource: async (request, signal) => {
        const producer = providerOperationsProducer;
        if (!producer || isDaemonQuiescing() || homeTransportCancellation.signal.aborted) {
          throw Object.assign(new Error('provider_authorization_changed'), { code: 'provider_authorization_changed' });
        }
        return await producer.machineServices.prepareTeamCredentialNativeSource(request, signal);
      },
      readManagedMachinePolicyCurrent: readCurrentManagedMachinePolicy,
      readManagedMachineTargetCurrent: readCurrentManagedMachineTarget,
      externalActionAccountId,
      resolveProjectWorkerAction: () => projectWorkerAction,
      resolveWorkspaceSyncHandoffAdapter: () => workspaceSyncRuntimeCustody.get()?.handoffAdapter ?? null,
      resolveManagedProjectFilesSync: () => workspaceSyncRuntimeCustody.get()?.prepareManagedProjectFilesSync ?? null,
      resolveManagedProjectFilesSeed: () => workspaceSyncRuntimeCustody.get()?.prepareManagedProjectFilesSeed ?? null,
      resolveManagedProjectFilesBaseline: () => workspaceSyncRuntimeCustody.get()?.readManagedProjectFilesBaseline ?? null,
      readHelperProcessRoots: () => [...machineBootstrapRuntime?.readInferenceWorker()?.readProcessRoots() ?? [],
        ...workspaceSyncRuntimeCustody.get()?.readProcessRoots() ?? []],
      readTerminalRequesterAttribution: terminalId => {
        const custody = apiMachineForSessions?.getFiniteTerminalSessions()?.getCustody(terminalId);
        return custody?.homeServerIdentityId ? { serverId: custody.homeServerIdentityId, machineId: custody.machineId,
          installationId: custody.installationId, accountId: custody.requesterAccountId } : undefined;
      },
      serverId: configuration.activeServerId,
      get serverBaseUrl() { return readDaemonHomeServerHttpBaseUrl(); },
      runtimeActionExecute: browserRuntimeActionExecute,
      restoreManagedWorkflowWorkspaceSource: async input => {
        const { ensureAcceptedManagedWorkspaceTarget } = await import('./sessions/sessionTargetWorkspaces');
        return await ensureAcceptedManagedWorkspaceTarget({ ...input, openTarget: openManagedProjectWorkspace });
      },
      resolveRequesterWorkFolder: readRequesterWorkFolder,
      ...(getWorkflowRuntime
        ? {
            workflowAcceptedAuthorizationCurrentness:
              async input => await workflowRuntime?.isAcceptedAuthorizationCurrent(input) ?? false,
          }
        : {}),
      currentMachineHost: metadataForRegistration.host,
      currentMachineHomeDir: metadataForRegistration.homeDir,
      resolveCurrentMachineExecutionOriginContext,
      resolveExternalSessionHostAction: () => {
        const executor = externalSessionHostActionExecutor;
        if (!executor) return undefined;
        return async ({ actionId, input, context, signal, externalSessionOperationAdmission }) =>
          await executor.execute(actionId, input, {
            ...context,
            ...(externalSessionOperationAdmission ? { externalSessionOperationAdmission } : {}),
            ...(signal ? { signal } : {}),
          });
      },
      externalSessionPluginAdmissionOwner: pluginAdmissionOwner,
      resolveSessionSpawnDirectTargetTransport: () =>
        sessionSpawnDirectTargetTransport ?? undefined,
      externalSessionHostOperationOwner,
      runtimeId,
      credentials,
      readPluginCatalogProjection: () => ({ runtimeId,
        contributionRegistryProjectionRevision: pluginRegistryProjectionInvalidation.readRevision() }),
      hasObservedWork: managedActivity.hasObservedWork,
      createRequesterSessionRuntimeContext: async (bootstrap, options) => {
        await whenRequesterRuntimeCreatable(homeTransportCancellation.signal);
        return await createRequesterRuntime?.(bootstrap, undefined, options) ?? null;
      },
      resolveRequesterSessionRuntimeContext,
      releaseRequesterSessionRuntimeContext,
      daemonSessionMutationCustody,
      cancelInactiveSessionUsageLimitRecoveryAfterExplicitStop: async (input) =>
        await cancelInactiveSessionUsageLimitRecoveryAfterExplicitStop(input),
      recoverWaitingSessionStart: async (sessionId, startedFor) => await recoverWaitingSessionStart(sessionId, startedFor),
      deviceLocalSecretStorage,
      api,
      ...(openTeamCredentialProviderBinding ? { openTeamCredentialProviderBinding } : {}),
      ...(externalActionAccountId ? {
        prepareNativeTeamCredentialBinding: async input => {
          if (isDaemonQuiescing() || homeTransportCancellation.signal.aborted) throw new SessionTeamCredentialLaunchUnavailableError();
          const open = createDaemonSessionTeamCredentialNativeOpen({ machineId, accountId: externalActionAccountId, credentials,
            serverHttpBaseUrl: readRequesterRuntimeServerHttpBaseUrl(), installationIdentity: readInstallationIdentityIfExistsSync(),
            resolveCurrentMachineExecutionOriginContext,
            spawnActionContext: input.spawnActionContext, providerSettingsOperationContext: input.providerSettingsOperationContext });
          const { sessionId, binding } = input;
          const releaseInput = { sessionId, bindings: [binding],
            owningAccountId: input.spawnActionContext?.externalActionExecutionAuthorization?.binding.accountId ?? externalActionAccountId };
          const lifetime = { machineId, credentials: input.providerSettingsOperationContext?.credentials ?? credentials,
            serverHttpBaseUrl: input.providerSettingsOperationContext?.serverHttpBaseUrl ?? readRequesterRuntimeServerHttpBaseUrl(),
            homeServerIdentityId: input.spawnActionContext?.externalActionExecutionAuthorization?.binding.serverIdentityId,
            installationIdentity: readInstallationIdentityIfExistsSync(), resolveCurrentMachineExecutionOriginContext };
          const release = async () => { await releaseDaemonSessionTeamCredentialNativeBindings(releaseInput, lifetime); };
          let borrowed: Awaited<ReturnType<typeof open>> | undefined;
          try {
            borrowed = await open({ ...input, consumer: { kind: 'session', sessionId },
              signal: input.signal ?? homeTransportCancellation.signal });
          }
          catch (error) { if (input.created) await release(); throw error; }
          finally { await borrowed?.cleanup(); }
          return release;
        },
        releaseSessionOwnedNativeBindings: createDaemonSessionTeamCredentialNativeRelease({
          get machineId() { return machineId; }, accountId: externalActionAccountId, credentials, get serverHttpBaseUrl() { return readRequesterRuntimeServerHttpBaseUrl(); },
          readInstallationIdentity: readInstallationIdentityIfExistsSync, resolveCurrentMachineExecutionOriginContext,
        }),
      } : {}),
      ...(externalActionAccountId ? { readInstalledTeamCredentialProviderModel: async input => {
        if (isDaemonQuiescing() || homeTransportCancellation.signal.aborted) throw new SessionTeamCredentialLaunchUnavailableError();
        const result = await readDaemonSessionTeamCredentialNativeBinding(input, {
          machineId, accountId: externalActionAccountId, credentials,
          serverHttpBaseUrl: readRequesterRuntimeServerHttpBaseUrl(),
          installationIdentity: readInstallationIdentityIfExistsSync(),
          resolveCurrentMachineExecutionOriginContext,
        });
        if (result.status !== 'ready' || !isDeepStrictEqual(result.binding, input.binding.nativeDelivery)
          || isDaemonQuiescing() || homeTransportCancellation.signal.aborted) throw new SessionTeamCredentialLaunchUnavailableError();
        return result.model;
      } } : {}),
      ...(openRunAccountConnectionSource ? { openAccountConnectionManagedConsumerSource: openRunAccountConnectionSource } : {}),
      ...(openProviderBrokerForAccount ? { openAccountConnectionProviderBrokerAccess: openProviderBrokerForAccount } : {}),
      connectedServicesMaterializationBaseDir,
      getConnectedServiceRefreshCoordinator: () => connectedServiceRefreshCoordinator,
      // Passive reads of admitted quota and explicit recovery use the Account-bound runtime before automation starts.
      getConnectedServiceQuotasCoordinator: (purpose) =>
        purpose === undefined ? readConnectedServiceQuotasCoordinator() : connectedServiceQuotaRuntime,
      resolveQualifiedConnectedAccountV4Support: () =>
        resolveQualifiedConnectedAccountAtomicV4Negotiation(
          serverFeaturesSnapshotStore.getSnapshot(),
        ),
      resolveQualifiedConnectedAccountRequestAuthTransport: (service) =>
        resolveQualifiedConnectedAccountPeerOperationTransport({
          snapshot: serverFeaturesSnapshotStore.getSnapshot(),
          serverContract:
            apiMachineForSessions
              ?.getSessionSyncPendingInputServerContractResult()
              ?? null,
          service,
          operation: 'request_auth',
        }),
      establishedConnectedAccountRuntimeOwner,
      connectedAccountRequestAuthRegistry,
      onConnectedAccountRequestAuthHttpPortReady(port) {
        connectedAccountRequestAuthHttpPort = port;
      },
      connectedServiceRuntimeRegistry,
      ownedConnectedServiceRuntimeRegistry,
      trackedSessionsByKey,
      spawnAwaiterByKey,
      spawnResultResolverByKey,
      spawnWebhookTimeoutByKey,
      persistedTakeoverAdmissionWaiter,
      getApiMachineForSessions: () => apiMachineForSessions,
      onLocalServicesRoutesReady: (routes) => {
        localServiceInventoryRoutes = routes.localServicesInventory ?? null;
        readNativePreviewRoutes = routes.localServicesPublicPreview?.readNativeRoutes;
        machineRpcRouteAttachments.attachLocalServicesRoutes(routes);
      },
      onComputerRoutesReady: provider => {
        machineRpcRouteAttachments.attachDevicesRoleRoutes({ resolveComputer: provider });
        unsubscribeStorageRecordings?.();
        storageComputerRecordings = provider()?.recordingStorage ?? null;
        unsubscribeStorageRecordings = storageOwnerListeners.size ? recordingStorage.subscribeStorageChanges(notifyStorageOwnerChanged) : undefined;
        notifyStorageOwnerChanged();
      },
      // The devices role's routes register on the Machine transport as one owned set; stopping
      // the role withdraws them (its namespaces then answer machine_role_inactive).
      machineRoles: bootMachineRoles,
      onDevicesRoleStopped: () => {
        machineRpcRouteAttachments.attachDevicesRoleRoutes(null);
        unsubscribeStorageRecordings?.();
        storageComputerRecordings = null;
        unsubscribeStorageRecordings = storageOwnerListeners.size ? recordingStorage.subscribeStorageChanges(notifyStorageOwnerChanged) : undefined;
        notifyStorageOwnerChanged();
      },
      onLocalServicesSummaryReady: (source) => {
        localServiceSummary = source;
        isProjectServiceExecutionLive = source.isProjectServiceExecutionLive;
      },
      onManagedServiceEndpointReadHostReady: (host) => {
        managedServiceEndpointReadHost = host;
      },
      onManagedServiceSessionBaseUrlResolverReady: (resolver) => {
        managedServiceSessionBaseUrlResolver = resolver;
      },
      onManagedServiceSessionClientAccessResolverReady: (resolver) => {
        managedServiceSessionClientAccessResolver = resolver;
      },
      onLocalServicesPreviewRoutesReady: (routes) => {
        acquireLocalServicePreviewApplication = routes.acquireNativeApplication;
        resolveLocalServicePreviewApplication = routes.resolveApplication;
      },
      onBrowserControlRoutesReady: browserControl => machineRpcRouteAttachments.attachDevicesRoleRoutes({ browserControl }),
      onBrowserViewDiscoveryReady: (browserViewDiscovery, browserBridgeStatus) => machineRpcRouteAttachments.attachDevicesRoleRoutes({
        browserViewDiscovery, ...(browserBridgeStatus ? { browserBridgeStatus } : {}),
      }),
      onBrowserContextRoutesReady: browserContext => machineRpcRouteAttachments.attachDevicesRoleRoutes({ browserContext }),
      onBrowserDiagnosticsRoutesReady: browserDiagnostics => machineRpcRouteAttachments.attachDevicesRoleRoutes({ browserDiagnostics }),
      onBrowserRecordingRuntimeReady: bindStorageRecordings,
      onSimulatorPreviewRoutesReady: simulatorPreview => machineRpcRouteAttachments.attachDevicesRoleRoutes({ simulatorPreview }),
      onMachineAccessLossReceiverReady: machineRpcRouteAttachments.attachMachineAccessLossReceiver,
      cleanupRequesterServiceForwards: async accountId => {
        await Promise.all([closeRequesterServiceForwards(accountId), serviceExportTunnels?.closeByRequester(accountId),
          workspaceSyncRuntimeCustody.get()?.endRequesterLinks(accountId)]);
      },
      readRequesterServiceForwardAccountIds: () => [...new Set([
        ...requesterServiceForwards.keys(), ...(serviceExportTunnels?.readRequesterAccountIds() ?? []),
        ...(workspaceSyncRuntimeCustody.get()?.readRequesterAccountIds() ?? []),
      ])],
      onConnectedServicePoolSelectionReadReady: machineRpcRouteAttachments.attachConnectedServicePoolSelectionRead,
      resolveServerFeaturesSnapshot: () => readServerFeaturesSnapshot(serverFeaturesSnapshotStore, refreshServerFeaturesSnapshot),
      liveStreamCaptureRegistry,
      simulatorInputLeaseManager,
      spawnResourceCleanupByKey,
      sessionAttachCleanupByKey,
      connectedServicesRestartRequestedSessions,
      loadTerminalHostAdapters,
      startupTerminalRecovery: {
        disconnectedTerminalHostCandidates,
        unresolvedTerminalHostSessionIds,
        heldAgentRespawnCandidates,
      },
      onAlreadyRunningSessionAdopted: async (sessionId) => {
        await sessionMachineControlRecovery.reconcileSession(sessionId);
      },
      connectedServiceGroupHomeCleanupScheduler,
      connectedServiceMaterializedHomeCleanupScheduler,
      beforeShutdown,
      onHappySessionWebhook,
      setOnTrackedSessionPidPromoted: (handler) => {
        onTrackedSessionPidPromoted = handler;
      },
      admitPersistedTakeover: async (input) => {
        const owner = persistedTakeoverAdmissionOwner;
        if (!owner) {
          throw new Error('persisted_takeover_admission_owner_unavailable');
        }
        if (input.phase === 'admit') {
          await owner.admit(input);
          return;
        }
        await owner.runtimeBound(input);
      },
      sshTunnelSupervisor,
      requestShutdown,
      requestSelfRestart: requestControlServerSelfRestart,
      pluginChangeService,
      hardRevokeRunningSessionsForGenerationIntegrityFailure:
        pluginRuntimeOwner
          .hardRevokeRunningSessionsForGenerationIntegrityFailure,
      resolveManagedPurposeBindingIntent:
        connectedAccountPurposeBindingRuntime.resolveBindingIntent,
      resolveManagedPurposeBindingIntentSelection: connectedAccountPurposeBindingRuntime.resolveBindingIntentSelection,
      prepareConnectedAccountOperationSelection: connectedAccountPurposeBindingRuntime.owner.prepareOperationSelection,
      observeConnectedAccountSourceModels: async request =>
        await (providerOperationsProducer?.machineServices.observeConnectedAccountSourceModels?.(request)
          ?? Promise.resolve({ source: 'static', models: [], stale: false })),
      projectProviderModels: async (request, signal, context) => {
        const producer = providerOperationsProducer;
        if (!producer) throw new Error('provider_source_projection_unavailable');
        return await producer.machineServices.projectModels(request, signal, context);
      },
      projectProviderModelsForAccount: async (request, context) => {
        const producer = providerOperationsProducer;
        if (!producer) throw new Error('provider_source_projection_unavailable');
        return await producer.machineServices.projectModelsForAccount(request, context);
      },
      describeProviderForRequester: async (machineId, projection, signal) =>
        await providerOperationsProducer?.describeForRequester?.(machineId, projection, signal)
          ?? { status: 'error', error: createProviderErrorV1('provider_catalog_unavailable', { machineId }) },
      executeProviderForAccount: async (request, context) => {
        const producer = providerOperationsProducer;
        if (!producer) throw new Error('provider_source_projection_unavailable');
        return await producer.executeForAccount(request, context);
      },
      activateSessionPurposeBindings:
        connectedAccountPurposeBindingRuntime.activateSessionPurposeBindings,
      sessionConnectedAccountProcessRuntime: connectedAccountPurposeBindingRuntime,
      resolveCurrentSessionPurposeBindingSnapshot:
        connectedAccountPurposeBindingRuntime
          .resolveCurrentSessionPurposeBindingSnapshot,
      ...(externalActionAccountId && homeDomainAction
        ? {
            resolveSessionTeamCredentialBindingIntents: async ({ teamResourceSelections, signal }) =>
              await resolvePurposeTeamCredentialBindingIntentsFromHome({
                teamResourceSelections,
                signal,
                resolveTeamCredentialResourceCatalog:
                  createSpawnConnectedServicesTeamResourceCatalogResolver({
                    homeDomainAction,
                    serverId: configuration.activeServerId,
                    accountId: externalActionAccountId,
                  }),
              }),
          }
        : {}),
      resolveCurrentRequestAuthBinding:
        connectedAccountPurposeBindingRuntime
          .resolveCurrentRequestAuthBinding,
      materializeRequestAuthBearer:
        connectedAccountPurposeBindingRuntime.materializeRequestAuthBearer,
      activatePurposeBindings:
        connectedAccountPurposeBindingRuntime.activatePurposeBindings,
      readBindingObservation:
        connectedAccountPurposeBindingRuntime.readBindingObservation,
      processEnv: process.env,
    });

    requestManagedServiceRecovery = requestManagedServiceRecoveryFromSessionControl;
    machineRpcRouteAttachments.attachConnectedAccountPurposeBindingRuntime({
      ...connectedAccountPurposeBindingRuntime, materializeSessionProcessEnvironment,
    });
    machineRpcRouteAttachments.attachMachineReachabilityRoutes(createDaemonMachineReachabilityRoutes({
      getMachineClient: () => apiMachine, target: machineResourceTarget,
      homeIdentity: resolveBoundHomeServerIdentityId, agentIsolation, adminAccess: machineAdminAccessRoutes, ownerRemainder,
    }));
    hasPendingRunnerRestarts = readPendingRunnerRestarts;
    processLeftBehindPass = sessionControlLeftBehindPass;
    const [, ceilingCapability] = await Promise.all([
      processLeftBehindPass.firstPass(),
      readGuardCeilingCapability(),
    ]);
    const requesterForProcessOwner = (
      owner: Parameters<typeof resolveProcessOwnerRequester>[0], roots: Parameters<typeof resolveProcessOwnerRequester>[1],
    ) => {
      const target = machineResourceTarget();
      const serverId = resolveBoundHomeServerIdentityId();
      return target && serverId ? resolveProcessOwnerRequester(owner, roots, {
        target: { ...target, serverId }, custodianAccountId: target.custodianAccountId,
      }) : null;
    };
    const allProcessesVisible = () => {
      const snapshot = machineResourcesPolicy?.read();
      return snapshot?.status === 'ready' && snapshot.policy.processes.allProcessesVisible;
    };
    machineProcessesView = createMachineProcessesView({
      onRequesterEvidenceUnavailable: failure => logger.debug('[DAEMON PROCESSES] Owner requester evidence unavailable', failure),
      processOwnershipRuntime, leftBehind: sessionControlLeftBehindPass, machineVitals,
      platform: process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux',
      allProcessesVisible, requesterForOwner: requesterForProcessOwner, roleCatalog: readProcessRoleCatalog(),
      readCeiling: root => sessionCeiling?.readObservation(root),
      ...(localServiceInventoryRoutes ? { localServiceRoutes: localServiceInventoryRoutes } : {}),
      readRequesterIdentities: async requesterAccountIds => {
        const target = machineResourceTarget();
        const readAccess = externalActionAccountId ? createDaemonAccountServerActions().machineAccessAction : undefined;
        if (!target || !readAccess || homeTransportCancellation.signal.aborted) return new Map();
        const raw = await readAccess({ actionId: 'machines.access.grants.list',
          input: { serverId: target.serverId, machineId: target.machineId, requesterAccountIds },
          context: { surface: 'cli', serverId: target.serverId }, signal: homeTransportCancellation.signal });
        const current = machineResourceTarget();
        if (homeTransportCancellation.signal.aborted || !current
          || current.machineId !== target.machineId || current.installationId !== target.installationId
          || current.custodianAccountId !== target.custodianAccountId || current.serverId !== target.serverId) return new Map();
        return projectMachineRequesterDisplayIdentities(raw, target, requesterAccountIds)?.identities ?? new Map();
      },
    });
    const processActions = createProcessActionExecutor({
      ...processActionOwnerAdapters, ownership: processOwnershipRuntime, leftBehind: sessionControlLeftBehindPass,
      allProcessesVisible, requesterForOwner: requesterForProcessOwner,
      prepareKill: processActionLifecycle.prepareKill,
      onRootEnded: root => {
        retainEndedProcessRoot({ ...root, endedAtMs: Date.now() });
        requestManagedServiceRecovery();
      },
      stopOwner: async (root, execution) => {
        if (root.owner.kind === 'session') {
          return await processActionLifecycle.stopExactSession({ sessionId: root.owner.sessionId,
            pid: root.pid, start: root.start, signal: execution.signal,
            ...(execution.actionContext ? { actionContext: execution.actionContext } : {}),
            ...(execution.rpcContext ? { rpcContext: execution.rpcContext } : {}),
            ...(execution.physicalStopEffect ? { physicalStopEffect: execution.physicalStopEffect } : {}) });
        }
        return await processActionOwnerAdapters.stopOwner(root, execution);
      },
      closeTerminal: async (owner, execution) => {
        if (execution.signal?.aborted) return false;
        const manager = apiMachineForSessions?.getFiniteTerminalSessions();
        if (!manager || !manager.list().some(terminal => terminal.terminalId === owner.terminalId)) return false;
        return manager.close({ terminalId: owner.terminalId });
      },
    });
    machineRpcRouteAttachments.attachMachineProcessesRoutes({
      target: machineResourceTarget, view: machineProcessesView, actions: processActions,
    });
    sessionActivityOwner = sessionLiveWorkProducer;
    sessionActivity.notifyChanged();
    const { withAccess: withGuardAccess, sendNotice: sendGuardSessionNotice } = createGuardSessionAccess({
      readAccess: () => ({ credentials, custodianAccountId: externalActionAccountId,
        retainedRecordSignal: homeTransportCancellation.signal,
        serverId: requesterRuntimeServerId, machineId, serverHttpBaseUrl: readRequesterRuntimeServerHttpBaseUrl() }),
      resolveRequesterSessionRuntimeContext, releaseRequesterSessionRuntimeContext,
      isTrackedCurrent: tracked => !admissionDrain.isPublicationQuiescing() && isCurrentTrackedSession(trackedSessionsByKey, tracked),
      onStopped: ({ record, sessionId, accountId, serverHttpBaseUrl }) => {
        const target = machineResourceTarget();
        const serverId = resolveBoundHomeServerIdentityId();
        // This broker belongs to the native Account; requester stop records remain in their own Home.
        if (!target || !serverId || accountId !== externalActionAccountId || serverHttpBaseUrl !== readDaemonHomeServerHttpBaseUrl()) return;
        publishDaemonHostEvent({ eventId: MACHINE_SERVICE_OBSERVED_HOST_EVENT_V1, scope: { kind: 'account' },
          payload: { kind: 'guard_stop', serverId, machineId: target.machineId, sessionId,
              at: record.at, ...(record.settledAt !== undefined ? { settledAt: record.settledAt } : {}), rule: record.rule } },
          () => homeTransportCancellation.signal.aborted);
      },
    });
    const computerStop: Parameters<typeof createComputerSessionStop>[0] = { stopSession: (id, options) => stopSession(id, options),
      withAccess: withGuardAccess, ownSettingsRead: accountCatalogWarmup.settingsReady };
    const stopGuardSessionRunner = createGuardSessionRunnerStop(computerStop);
    const stopRestartedSession = createComputerSessionStop(computerStop);
    const readGuardEligibility = async (tracked: TrackedSession, signal?: AbortSignal) =>
      withGuardAccess(tracked, access => readCurrentSessionEligibility({ access }), signal);
    const guardFacts = createReadGuardFacts({ ...guardSources,
      ...(process.platform === 'linux' ? { readSessionPss: createLinuxPssReader({ readFile: readLinuxProcFile }) } : {}),
      trackedSessions: () => trackedSessionsByKey.values(),
      readInventory: scope => managedActivity.read(scope),
      readSessionEligibility: async (tracked, inventory, signal) =>
        // Every potential candidate and every viewer needs current Session record facts (resume id, Pending).
        withGuardAccess(tracked, access => readCurrentSessionEligibility({ access, inventory }), signal),
    });
    const readGuardPolicy = () => readAdmittedDaemonGuardPolicy(machineResourcesPolicy?.read());
    const recordGuardSessionReplacement = async (previous: TrackedSession) => {
      const replacement = [...trackedSessionsByKey.values()].find(item => item !== previous
        && item.happySessionId === previous.happySessionId && item.happySessionMetadataFromLocalWebhook
        && !item.reattachedFromDiskMarker && item.stopRequestedAtMs === undefined && !item.spawnStartupReadinessFailure);
      if (!replacement || spawnAwaiterByKey.has(replacement.trackingKey)) return;
      await replacement.canonicalWebhookReconciliation;
      if (!isCurrentTrackedSession(trackedSessionsByKey, replacement) || replacement.spawnStartupReadinessFailure
        || replacement.stopRequestedAtMs !== undefined) return;
      const replacementPids = [...new Set([replacement.pid, replacement.sessionRunnerPid].filter(
        (pid): pid is number => typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0,
      ))];
      if (replacementPids.length === 0) return;
      const ownership = await processOwnershipRuntime.readOwners({
        freshness: 'fresh',
        pids: replacementPids,
        fields: ['cgroup', 'ownershipEnvironment'],
        requesterAttribution: 'retained',
      });
      if (ownership.status === 'ok' && ownership.rows.some(row => row.level === 'proven' && !row.ownerEnded
        && row.owner?.kind === 'session' && row.owner.sessionId === replacement.happySessionId
        && row.pid === (replacement.sessionRunnerPid ?? replacement.pid)))
        await guardSessionRestoration?.onSessionRunnerStarted(replacement);
    };
    let idleTerminals: ReturnType<typeof createIdleTerminalPolicy> | undefined;
    const guardNotifications = createGuardNotifications({ credentials, requesterAccountId: externalActionAccountId,
      readTarget: machineResourceTarget, signal: homeTransportCancellation.signal,
      secretSources: daemonSecretSources, expoPushSender: api.push(),
      notifySessionWarning: async (sessionId, warning, signal) => {
        const tracked = [...trackedSessionsByKey.values()].find(item => item.happySessionId === sessionId);
        return !!tracked && await sendGuardSessionNotice(tracked, warning, signal);
      },
    });
    daemonGuard = await createDaemonGuard({
      activeServerDir: configuration.activeServerDir, policy: machineResourcesPolicy,
      sampler: machineVitals, keepAwake: daemonKeepAwake, summary: machineResourceSummary,
      ownership: processOwnershipRuntime, inventory: managedActivity,
      readIdleSessionHost: guardSources.readIdleSessionHost,
      // The planning tick reads only runners whose pushed live-work changed; actions confirm fresh.
      readFacts: async (ownership, signal, scope, demand) => guardFacts({ ownership, inventory: await managedActivity.read(scope), signal, scope, demand }),
      readTarget: () => {
        const target = machineResourceTarget();
        if (!target) throw new Error('machine_target_unavailable');
        return target;
      },
      readLeftBehind: ownership => {
        if (ownership.status !== 'ok') return { count: sessionControlLeftBehindPass.confirmed().length, footprintBytes: null };
        const rows = new Map(ownership.snapshot.rows.map(row => [row.pid, row]));
        const confirmed = sessionControlLeftBehindPass.confirmed().filter(item => {
          const row = rows.get(item.pid);
          return row && equalProcessStart(item.start, row.start);
        });
        const measured = confirmed.map(item => rows.get(item.pid)?.memory?.bytes);
        return { count: confirmed.length, footprintBytes: measured.every((bytes): bytes is number => bytes !== undefined)
          ? measured.reduce((total, bytes) => total + bytes, 0) : null };
      },
      stopTarget: (candidate, signal) => candidate.kind === 'browser' ? browserClose(candidate, signal)
        : candidate.kind === 'service' ? serviceStop(candidate, signal)
        : stopGuardSession({ candidate, signal,
          readCurrentTracked: id => [...trackedSessionsByKey.values()].find(tracked => tracked.happySessionId === id),
          readCurrentEligibility: readGuardEligibility,
          stopSession: (id, tracked) => stopGuardSessionRunner(id, tracked, signal),
        }),
      onSessionStopRecorded: async candidate => {
        if (candidate.target.kind === 'session') await recordGuardSessionReplacement(candidate.target.tracked);
      },
      notice: async (candidate, state, signal) => {
        if (candidate.target.kind !== 'session') return false;
        return sendGuardSessionNotice(candidate.target.tracked, state, signal);
      },
      notifyEpisode: guardNotifications.notifyEpisode,
      createPolicyWork: activityLog => {
        const changed = new Set<() => void>();
        const leftBehind = createLeftBehindActuator({
          readPolicy: () => readGuardPolicy().leftBehind,
          confirmed: sessionControlLeftBehindPass.confirmed,
          readRestoration: owner => readLeftBehindRestoration({ owner, endedRoots: endedProcessRoots.values(), machineId }),
          executeAction: executeGuardLeftBehindAction,
          activity: activityLog,
        });
        let lastAuxPolicy: string | undefined;
        sessionCeiling = createSessionMemoryCeiling({ capability: ceilingCapability, activityLog, activeServerDir: configuration.activeServerDir,
          readPolicy: readGuardPolicy,
          onSessionStopRecorded: recordGuardSessionReplacement,
          hasSessionOverrides: () => [...trackedSessionsByKey.values()].some(tracked =>
            typeof readSessionMemoryCeilingOverride(tracked.happySessionMetadataFromLocalWebhook) === 'number'),
          readSessions: async callerSignal => {
            const signal = callerSignal ?? homeTransportCancellation.signal;
            const targets: SessionMemoryCeilingReadTarget[] = [];
            await waitForChangeOrDeadline({ signal, waitForChange: async () => {
              signal.throwIfAborted();
              const trackedPids = [...new Set([...trackedSessionsByKey.values()].flatMap(item =>
                [item.pid, item.sessionRunnerPid].filter((pid): pid is number => typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0),
              ))];
              if (trackedPids.length === 0) return;
              const ownership = await processOwnershipRuntime.readOwners({
                freshness: 'fresh',
                pids: trackedPids,
                fields: ['cgroup', 'ownershipEnvironment'],
              });
              signal.throwIfAborted();
              if (ownership.status !== 'ok') throw new Error('guard_ceiling_ownership_unavailable');
              for (const root of ownership.roots) {
                if (!root.live || root.owner.kind !== 'session' || !root.requesterWorkAttributionV1) continue;
                const ownerSessionId = root.owner.sessionId;
                const tracked = [...trackedSessionsByKey.values()].find(item => item.happySessionId === ownerSessionId
                  && (item.sessionRunnerPid ?? item.pid) === root.pid);
                // A scoped Session left no sign-in here to open its metadata with.
                if (!tracked || tracked.scopedSessionRequester) continue;
                // Read-only metadata scan on every plan pass: borrow the held Account observation. Each root's
                // read carries its own (possibly requester) credentials, so its lazy history lease is that read's.
                const target = await withGuardAccess(tracked, guardAccess => withTrackedSessionRpc({ ...guardAccess, usage: 'read' }, async (_callRpc, access) => {
                  const metadata = await withCliReadRecoveryHistory({ credentials: access.credentials,
                    admittedCurrentness: access.accountEncryptionCurrentness, serverBaseUrl: access.serverHttpBaseUrl, signal }, async history => {
                    const predecessorHistory = await readSessionRowsPredecessorHistory({ credentials: access.credentials,
                      accountEncryptionMode: access.accountEncryptionMode, rows: [access.rawSession], history });
                    return tryDecryptSessionOwnerMetadataView({ credentials: access.credentials,
                      accountEncryptionMode: access.accountEncryptionMode, rawSession: access.rawSession,
                      ...(predecessorHistory ? { predecessorHistory } : {}) });
                  });
                  if (!metadata) return null;
                  return { tracked, root, label: readGuardSessionTitle(metadata),
                    attribution: root.requesterWorkAttributionV1!, metadata };
                }), signal).catch((cause: unknown): SessionMemoryCeilingReadTarget => ({ tracked, root,
                  failure: { code: 'guard_ceiling_session_metadata_unavailable', cause } }));
                signal.throwIfAborted();
                if (!target && isCurrentTrackedSession(trackedSessionsByKey, tracked))
                  targets.push({ tracked, root, failure: { code: 'guard_ceiling_session_metadata_unavailable' } });
                if (target) targets.push(target);
              }
            } });
            signal.throwIfAborted();
            return targets;
          },
          readEligibility: readGuardEligibility,
          stopSession: (id, tracked) => stopGuardSessionRunner(id, tracked, homeTransportCancellation.signal),
          notice: sendGuardSessionNotice,
          clearNotice: tracked => sendGuardSessionNotice(tracked, { kind: 'clear' }, homeTransportCancellation.signal),
          notify: async ({ kind, sessionId, memory }) => {
            const tracked = [...trackedSessionsByKey.values()].find(item => item.happySessionId === sessionId);
            if (!tracked || !await sendGuardSessionNotice(tracked, { kind: 'notify_ceiling', notice: kind, ...(memory ? { memory } : {}) }, homeTransportCancellation.signal))
              throw new Error('guard_notification_session_unavailable');
          },
        });
        const ceiling = sessionCeiling;
        idleTerminals = createIdleTerminalPolicy({
          getTerminals: () => apiMachineForSessions?.getFiniteTerminalSessions() ?? null,
          ownership: processOwnershipRuntime, activityLog, readPolicy: readGuardPolicy,
          readTarget: () => {
            const target = machineResourceTarget();
            if (!target) throw new Error('machine_target_unavailable');
            return target;
          },
          notifyWarning: guardNotifications.notifyWarning,
        });
        const terminals = idleTerminals;
        return {
          enabled: policy => policy.leftBehind.mode !== 'off' || ceiling.enabled(policy) || policy.idleTerminals.enabled,
          terminalState: terminals.terminalState,
          subscribe: listener => {
            changed.add(listener);
            const releases = [managedActivity.subscribeFacts(() => { leftBehind.invalidateFailures(); listener(); }),
              ceiling.subscribe(listener), terminals.subscribe(listener)];
            return () => { changed.delete(listener); for (const release of releases) release(); };
          },
          readPlan: async request => {
            const readSignal = request.readSignal ?? request.signal;
            readSignal.throwIfAborted();
            const policyIdentity = JSON.stringify(request.policy);
            if (policyIdentity !== lastAuxPolicy) { leftBehind.invalidateFailures(); lastAuxPolicy = policyIdentity; }
            const reads: readonly Promise<GuardPolicyWorkPlan>[] = [
              ceiling.enabled(request.policy) ? ceiling.readPlan(request) : Promise.resolve({}),
              terminals.readPlan(request),
              (async (): Promise<GuardPolicyWorkPlan> => {
                if (request.policy.leftBehind.mode === 'off') return {};
                await sessionControlLeftBehindPass.readConfirmed();
                readSignal.throwIfAborted();
                const plan = leftBehind.plan();
                const due = plan.due[0];
                return { nextAt: plan.nextAt, ...(due ? { run: async () => { await leftBehind.execute(due, request.signal); } } : {}) };
              })(),
            ];
            const results = await Promise.allSettled(reads);
            readSignal.throwIfAborted();
            const plans = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
            const errors: unknown[] = results.flatMap(result => result.status === 'rejected' ? [result.reason] : result.value.errors ?? []);
            const deadlines = plans.flatMap(plan => plan.nextAt === undefined ? [] : [plan.nextAt]);
            return { ...(deadlines.length ? { nextAt: Math.min(...deadlines) } : {}), ...(plans.some(plan => plan.run) ? {
              run: async () => {
                const errors: unknown[] = [];
                // Keep one successful auxiliary effect per turn; a failed owner
                // cannot monopolize the turn ahead of a healthy sibling.
                for (const plan of plans) {
                  if (!plan.run) continue;
                  try {
                    const result = await plan.run();
                    if (result) errors.push(...result.errors);
                    return errors.length ? { errors } : undefined;
                  } catch (error) {
                    request.signal.throwIfAborted();
                    errors.push(error);
                  }
                }
                return { errors };
              },
            } : {}), ...(errors.length ? { errors } : {}) };
          },
          refreshOnTick: () => { leftBehind.invalidateFailures(); ceiling.refreshOnTick(); terminals.refreshOnTick(); for (const listener of [...changed]) listener(); },
          deactivate: () => { terminals.deactivate(); ceiling.deactivate(); },
          stop: () => { terminals.stop(); ceiling.stop(); changed.clear(); },
        };
      },
      ceilingCapability, signal: homeTransportCancellation.signal,
      onError: error => logger.warn('[DAEMON RUN] Guard operation failed', error),
    });
    const currentGuard = daemonGuard;
    guardSessionRestoration = createGuardSessionRestoration({ activity: currentGuard.activityLog,
      readCustodianTarget: machineResourceTarget });
    machineRpcRouteAttachments.attachMachineGuardRoutes({ target: machineResourceTarget,
      guard: currentGuard.watch, activity: currentGuard.activityLog,
      keepRunning: async (request, _requester, signal) => {
        if (request.terminalId) return idleTerminals?.keepRunning({ terminalId: request.terminalId }, _requester, signal) ?? { status: 'not_pending' };
        return currentGuard.keepRunning(request, _requester, signal);
      },
      setSessionCeiling: async (request, requester, signal) => {
        if (signal?.aborted) throw new Error('machine_target_unavailable');
        if (ceilingCapability.status === 'unavailable') return { status: 'unavailable', appliesAt: 'next_start', reason: ceilingCapability.reason };
        const tracked = [...trackedSessionsByKey.values()].find(item => item.happySessionId === request.sessionId);
        const target = machineResourceTarget();
        if (!tracked) {
          if (!target || requester.serverId !== target.serverId) throw new Error('session_owner_unavailable');
          const context = await resolveRequesterSessionRuntimeContext(request.sessionId);
          try {
            const attribution = context?.bootstrap.attribution;
            if (context && (!await context.isCurrent() || attribution?.serverId !== target.serverId
              || attribution.machineId !== target.machineId || attribution.installationId !== target.installationId
              || !requester.isCustodian && attribution.accountId !== requester.accountId))
              throw new Error('session_owner_unavailable');
            if (!context && !requester.isCustodian) throw new Error('session_owner_unavailable');
            const written = await runWithServerHttpBaseUrl(context?.bootstrap.serverHttpBaseUrl ?? readRequesterRuntimeServerHttpBaseUrl(),
              () => updateSessionMetadataForTarget({ credentials: context?.bootstrap.credentials ?? credentials,
                idOrPrefix: request.sessionId, expectedSessionId: request.sessionId,
                currentness: { signal, verifyCurrent: async () => !homeTransportCancellation.signal.aborted
                  && (!context || await context.isCurrent()) },
                updater: metadata => {
                  if (metadata.machineId !== target.machineId) throw new Error('session_machine_mismatch');
                  return applySessionMemoryCeilingOverrideToMetadata(metadata, request.bytes);
                },
              }));
            if (!written.ok) throw new Error(`session_ceiling_${written.code}`);
            const started = [...trackedSessionsByKey.values()].find(item => item.happySessionId === request.sessionId);
            if (started && sessionCeiling) {
              await started.canonicalWebhookReconciliation;
              signal?.throwIfAborted();
              const applied = await sessionCeiling.apply(request, signal);
              currentGuard.runtime.invalidate();
              return applied;
            }
            currentGuard.runtime.invalidate();
            return { status: 'applied', appliesAt: 'next_start' };
          } finally {
            if (context) await releaseRequesterSessionRuntimeContext(context);
          }
        }
        const stamp = tracked?.requesterWorkAttributionV1 ?? tracked?.spawnOptions?.requesterWorkAttributionV1;
        if (!tracked || !target || requester.serverId !== target.serverId || !requester.isCustodian
          && (!stamp || stamp.serverId !== requester.serverId || stamp.accountId !== requester.accountId
            || stamp.machineId !== target.machineId || stamp.installationId !== target.installationId))
          throw new Error('session_owner_unavailable');
        if (!await sendGuardSessionNotice(tracked, { kind: 'ceiling', bytes: request.bytes }, signal)) throw new Error('session_guard_notice_unavailable');
        if (signal?.aborted || !sessionCeiling) throw new Error('machine_target_unavailable');
        const result = await sessionCeiling.apply(request, signal);
        currentGuard.runtime.invalidate();
        return result;
      },
    });
    storageRoutes = createDaemonStorageRoutes({
      target: machineResourceTarget,
      readOwnSessionIds: async accountId => {
        const target = machineResourceTarget();
        if (!target) return new Set<string>();
        const own = new Set<string>();
        for (const tracked of trackedSessionsByKey.values()) {
          const stamp = tracked.requesterWorkAttributionV1 ?? tracked.spawnOptions?.requesterWorkAttributionV1;
          if (tracked.happySessionId && stamp?.accountId === accountId && stamp.serverId === target.serverId
            && stamp.machineId === target.machineId && stamp.installationId === target.installationId) own.add(tracked.happySessionId);
        }
        // Protected requester custody proves the immutable Session/Account binding, not liveness.
        const custody = await listRequesterSessionCredentialBindings({ happyHomeDir: configuration.happyHomeDir, ...target });
        if (custody.status === 'ready') for (const binding of custody.bindings) {
          if (binding.attribution.accountId === accountId) own.add(binding.sessionId);
        }
        return own;
      },
      deps: async target => {
        const home = configuration.happyHomeDir;
        const activeServerDir = configuration.activeServerDir;
        const capturedCredentials = credentials;
        const [{ createManagedSessionDirectories }, projectRows, { getSharedTerminalProcessRegistry }, { readStorageWorktrees },
          { readStorageComposerMediaStageFacts }, { readStorageSessionHandoffFacts }, { resolveCanonicalAbsolutePath },
          { readResidentVoiceModelPackPaths }, { readSessionDraftPresence },
          { createStorageWorktreeOperations }, { createLogRetentionOwner }, { createProjectWorkspaceRetirement },
          { resolveTrackedSessionRuntimeAgentId }, { resolveVendorResumeIdFromSessionMetadata }, { storagePolicyUnavailableError }] = await Promise.all([
          import('@/session/creation/managedSessionDirectories'), import('@/workspaces/projectAccountRows'),
          import('./local/services/inventory/terminalRegistry'), import('./resources/readStorageWorktrees'),
          import('@/transfers/staging/composerMediaStageStore'), import('@/session/handoff/state/sessionHandoffSourceExportStore'),
          import('@/utils/path/expandHomeDirPath'),
          import('./voiceInference/publicModelPacks/storagePaths'),
          import('@/session/drafts/readSessionDraftPresence'),
          import('@/storage/worktrees/storageWorktreeOperations'),
          import('@/utils/logs/logRetention'),
          import('@/workspaces/projectWorkspaceRetirement'),
          import('./sessions/resolveTrackedSessionCatalogAgentId'),
          import('@happier-dev/agents'),
          import('@/storage/storagePolicy'),
        ]);
        // Storage reads policy only through this runtime (created before Storage, retired at shutdown).
        const resourcesPolicy = machineResourcesPolicy;
        if (!resourcesPolicy) throw storagePolicyUnavailableError();
        let localHistory: Promise<ReturnType<typeof import('@/storage/agentSessions/localHistoryService').createLocalHistoryService>> | undefined;
        const getLocalHistory = () => localHistory ??= import('@/storage/agentSessions/localHistoryService').then(({ createLocalHistoryService }) => {
          const metadata = apiMachine?.getMachineMetadataSnapshot();
          return createLocalHistoryService({
            machineId: target.machineId, serverId: target.serverId, activeServerDir,
            initialKeptDueAtMs: metadata?.status === 'ready' ? metadata.metadata.keptDueAtMs : undefined,
            readCredentials: async () => credentials === capturedCredentials ? capturedCredentials : null,
            projectItems: async rows => (await storageRoutes!.getService(target)).projectAgentSessionItems(rows),
            async publishKeptDueAtMs(keptDueAtMs) {
              const current = machineResourceTarget();
              if (!apiMachine || credentials !== capturedCredentials || !current || current.serverId !== target.serverId
                || current.machineId !== target.machineId || current.installationId !== target.installationId
                || current.custodianAccountId !== target.custodianAccountId) {
                throw Object.assign(new Error('Machine publication is unavailable'), { code: 'machine_unavailable' });
              }
              const outcome = await apiMachine.publishKeptReviewDate(keptDueAtMs);
              if (outcome === 'suppressed') throw Object.assign(new Error('Machine publication is unavailable'), { code: 'machine_unavailable' });
            },
          });
        });
        const readTrackedSessions = () => [...trackedSessionsByKey.values()].flatMap(tracked => {
          const cwd = readTrackedSessionDirectory(tracked);
          if (!tracked.happySessionId || !cwd) return [];
          const agentId = resolveTrackedSessionRuntimeAgentId(tracked);
          const nativeSessionId = (agentId && resolveVendorResumeIdFromSessionMetadata(agentId, tracked.happySessionMetadataFromLocalWebhook))
            || tracked.vendorResumeId;
          return [{ sessionId: tracked.happySessionId, cwd, running: true, ...(agentId ? { agentId } : {}),
            ...(nativeSessionId ? { nativeSessionId } : {}) }];
        });
        const readProjects = () => {
          const expectedScope = `${target.serverId}:${resolveAccountSettingsScopeKey(capturedCredentials)}`;
          const snapshot = projectRows.getActiveProjectAccountRowsSnapshot();
          const workspaceRefs = readMachineProjectWorkspaceRefs(snapshot, { scopeKey: expectedScope,
            serverId: target.serverId, homeServerIdentityId: resolveBoundHomeServerIdentityId(), machineId: target.machineId });
          if (!workspaceRefs) return { status: 'unavailable' as const };
          let unresolvedRoot = false;
          const projects = workspaceRefs.flatMap(ref => {
              const root = resolveCanonicalAbsolutePath(ref.rootPath);
              if (!root) unresolvedRoot = true;
              return root ? [{ repositoryRoot: root.path, projectId: projectWorkspaceRefV1(ref).projectKey }] : [];
            });
          if (unresolvedRoot) return { status: 'unavailable' as const, projects };
          return { status: 'ready' as const, projects };
        };
        const hostBootedAt = machineVitals?.host()?.bootedAt;
        const storageIdle = async () => (await managedActivity.readDecision()).kind === 'idle'
          && scmWorktreeMutationActivity.isIdle();
        const subscribeStorageIdle = (listener: () => void) => {
          const releases = [managedActivity.subscribe(listener), scmWorktreeMutationActivity.subscribe(listener)];
          return () => { for (const release of releases) release(); };
        };
        const subscribeStorageRecordings = (listener: () => void) => {
          storageOwnerListeners.add(listener);
          if (storageOwnerListeners.size === 1) {
            unsubscribeStorageRecordings = recordingStorage.subscribeStorageChanges(notifyStorageOwnerChanged);
            unsubscribeStorageModels = subscribeStorageModels();
          }
          return () => {
            storageOwnerListeners.delete(listener);
            if (!storageOwnerListeners.size) {
              unsubscribeStorageRecordings?.(); unsubscribeStorageRecordings = undefined;
              unsubscribeStorageModels?.(); unsubscribeStorageModels = undefined;
            }
          };
        };
        return {
          serverId: target.serverId, machineId: target.machineId, custodianAccountId: target.custodianAccountId, localHistory: getLocalHistory,
          ...(await import('@/storage/dockerStorage')).createStorageDockerForHost({
            credentials: capturedCredentials, serverId: target.serverId, serverHttpBaseUrl: configuration.serverUrl,
            machineId: target.machineId, installationId: target.installationId, happyHomeDir: home,
            async assertInstalledCurrent() {
              const current = machineResourceTarget();
              if (credentials !== capturedCredentials || !current || current.serverId !== target.serverId
                || current.machineId !== target.machineId || current.installationId !== target.installationId
                || current.custodianAccountId !== target.custodianAccountId)
                throw Object.assign(new Error('Storage deployment authority changed'), { code: 'unauthorized' });
            },
          }),
          homeDir: homedir(), activityLog: currentGuard.activityLog,
          formerAccess: {
            async readMemberWorkspaces() {
              const homeServerIdentityId = resolveBoundHomeServerIdentityId();
              if (!homeServerIdentityId) return [];
              const { readAgentIsolationMemberBindings, projectAgentIsolationMemberBinding } = await import('./agentIsolation/memberBindings');
              const { bindings } = await readAgentIsolationMemberBindings({ activeServerDir,
                homeServerIdentityId, machineId: target.machineId, installationId: target.installationId });
              return bindings.map(binding => ({ accountId: binding.accountId, agentUid: binding.uid,
                workspaceRoot: projectAgentIsolationMemberBinding(binding).workspaceRoot }));
            },
            async readMachineAccess(requestSignal, requesterAccountIds) {
              if (externalActionAccountId !== target.custodianAccountId || credentials !== capturedCredentials
                || homeTransportCancellation.signal.aborted) return undefined;
              const signal = requestSignal ? AbortSignal.any([requestSignal, homeTransportCancellation.signal]) : homeTransportCancellation.signal;
              return createDaemonAccountServerActions().machineAccessAction?.({ actionId: 'machines.access.grants.list',
                input: { serverId: target.serverId, machineId: target.machineId, requesterAccountIds },
                context: { surface: 'cli', serverId: target.serverId }, signal });
            },
          },
          attributionFor: accountId => ({ serverId: target.serverId, accountId,
            machineId: target.machineId, installationId: target.installationId }),
          resourcesPolicy,
          canRunStorageOwnerOperation: storageIdle,
          readLowPower: async () => {
            await storageVitals.refreshPower();
            const sample = machineVitals?.latest();
            return storageVitals.readOnAC() === false || sample?.thermal?.state === 'serious'
              || sample?.thermal?.state === 'critical' || sample?.thermal?.throttled === true;
          },
          maintenance: {
            subscribeVolumes: storageVitals.subscribeVolumes,
            isIdle: storageIdle, subscribeIdle: subscribeStorageIdle,
            isOnPower: storageVitals.isOnPower,
            subscribePower: storageVitals.subscribePower,
            logs: createLogRetentionOwner({ happyHomeDir: home,
              currentLogPaths: async () => [logger.logFilePath, ...await readManagedServiceCurrentLogPaths()],
              daemonDatabases: { async runRetention(days, nowMs, operation) {
                const lease = pluginReloadController.tryAcquireRuntimeRegistry();
                if (!lease) return { pruned: 0, nextDueAtMs: null };
                try {
                  return await lease.registry.runDaemonDatabaseRetention?.(days, nowMs, operation)
                    ?? { pruned: 0, nextDueAtMs: null };
                } finally { await lease.release(); }
              } },
              onError: error => logger.warn('[DAEMON RUN] Storage log retention failed', error) }),
            recordings: {
              nextExpiryAtMs: () => recordingStorage.nextExpiryAtMs(),
              listStorageRecordings: () => recordingStorage.listStorageRecordings(),
              cleanupExpiredRecordings: request => recordingStorage.cleanupExpiredRecordings(request),
              subscribeStorageChanges: subscribeStorageRecordings,
            },
            activityLog: currentGuard.activityLog, actorAccountId: target.custodianAccountId,
            onError: error => logger.warn('[DAEMON RUN] Storage maintenance failed', error),
          },
          catalog: {
            happyHomeDir: home, activeServerDir, installDir: projectPath(),
            ...(hostBootedAt !== undefined ? { bootedAt: hostBootedAt } : {}),
            managedSessionDirectories: createManagedSessionDirectories({ activeServerDir,
              nativeOperationRuntime: { prepareNativeOperation: request => apiMachine!.prepareNativeOperation(request),
                readMemberFolderOwner: directory => apiMachine!.readMemberFolderOwner(directory) },
              resolveProjectRuntime: async ingress => await apiMachine?.resolveProjectFiniteRuntime(ingress) ?? null }),
            worktreeOperations: createStorageWorktreeOperations({ happyHomeDir: home,
              resolveProjectRuntime: async ingress => await apiMachine?.resolveProjectFiniteRuntime(ingress) ?? null }),
            checkoutReferences: createProjectWorkspaceRetirement({ authority: { credentials: capturedCredentials, serverId: target.serverId },
              serverId: target.serverId, machineId: target.machineId,
              assertCurrentAuthority: async () => {
                const current = machineResourceTarget();
                if (credentials !== capturedCredentials || !current || current.serverId !== target.serverId
                  || current.machineId !== target.machineId || current.installationId !== target.installationId
                  || current.custodianAccountId !== target.custodianAccountId)
                  throw Object.assign(new Error('Storage reference authority changed'), { code: 'unauthorized' });
              } }),
            readProjects, readTrackedSessions,
            agentSessions: {
              roots: async () => (await getLocalHistory()).inventory.roots(),
              find: async paths => (await getLocalHistory()).inventory.find(paths),
              invalidate: () => { void localHistory?.then(owner => owner.inventory.invalidate(), () => {}); },
            },
            readAcpCatalog: () => getActiveAccountSettingsSnapshot()?.scopeKey === resolveAccountSettingsScopeKey(capturedCredentials)
              ? readActiveAcpCatalog() : undefined,
            acpAccountId: target.custodianAccountId,
            isAcpDefinitionInUse: definitionId => isAgentInstallTargetInUse({ agentId: 'custom-acp', definitionId }, trackedSessionsByKey.values()),
            readWorktrees: async () => {
              const facts = readProjects();
              return readStorageWorktrees({ happyHomeDir: home,
                cwds: [...(facts.projects ?? []).map(project => project.repositoryRoot),
                  ...readTrackedSessions().map(session => session.cwd)] });
            },
            readRecordings: async () => recordingStorage.listStorageRecordings(),
            readModelPackRuntime: async () => await machineBootstrapRuntime?.readInferenceWorker()?.getPublicModelPacks().catch(() => null) ?? null,
            readRecordingRuntime: () => recordingStorage,
            readSessionDraftPresence: async sessionId => {
              const tracked = [...trackedSessionsByKey.values()].find(session => session.happySessionId === sessionId);
              if (!tracked) return { status: 'unknown' as const };
              try {
                return await withGuardAccess(tracked, guardAccess => withTrackedSessionRpc({ ...guardAccess, usage: 'read' }, async (_rpc, access) => readSessionDraftPresence({
                  sessionId, requester: { token: access.credentials.token, serverHttpBaseUrl: access.serverHttpBaseUrl,
                    isCurrent: access.isCurrent },
                }))) ?? { status: 'unknown' as const };
              } catch { return { status: 'unknown' as const }; }
            },
            readTemporaryFacts: async () => (await Promise.all([
              readStorageComposerMediaStageFacts({ activeServerDir }), readStorageSessionHandoffFacts({ activeServerDir }),
            ])).flat(),
            readLiveRunnerSnapshotPaths: () => {
              const live = resolveLiveRunnerSnapshotFingerprints(trackedSessionsByKey.values());
              return { reliable: live.reliable, paths: new Set([...live.fingerprints].map(fingerprint => join(home, '.runner-snapshots', fingerprint))) };
            },
            readLiveSkillCachePaths: skillStore.readLiveSkillCachePaths,
            readInUsePaths: async () => {
              const [owners, residentModels] = await Promise.all([
                timeWebLatencyPhase('storage.facts.process-census', () => processOwnershipRuntime.readOwners({ freshness: 'shared' })),
                timeWebLatencyPhase('storage.facts.resident-models', () => readResidentVoiceModelPackPaths({ worker: residentVoiceWorker, modelPacks: storageModelPacks,
                  packsRootDir: join(activeServerDir, 'voiceInference', 'packs') })),
              ]);
              const paths = [projectPath(), process.execPath, ...residentModels.paths];
              for (const tracked of trackedSessionsByKey.values()) {
                const launch = tracked.runnerAgentInvocationContext?.agentCliLaunch?.spec;
                if (launch) paths.push(launch.resolvedPath, launch.command, ...launch.args.filter(arg => isAbsolute(arg)));
              }
              const processUse = projectStorageProcessUse(owners);
              paths.push(...processUse.paths);
              const unresolvedRetainedRoots = [...trackedSessionsByKey.values()].some(tracked =>
                tracked.runnerManagedDependencyRetentionV1?.sourceCustodies.some(source => source.kind === 'managed'));
              return { reliable: residentModels.reliable && processUse.reliable && !unresolvedRetainedRoots,
                paths, cwdPaths: [...(processUse.cwdPaths ?? []),
                  ...readTrackedSessions().map(session => session.cwd),
                  ...getSharedTerminalProcessRegistry().listProcesses().map(terminal => terminal.workspacePath)], sessions: processUse.sessions };
            },
            currentLogPaths: async () => [logger.logFilePath, ...await readManagedServiceCurrentLogPaths()],
          },
          readVolumes: storageVitals.readVolumes,
          readDisplayVolumes: storageVitals.readDisplayVolumes,
          readVolumesReported: storageVitals.readVolumesReported,
          refreshVolumes: storageVitals.refreshVolumes,
          subscribeChanges: (listener: () => void) => {
            const cleanup = [storageVitals.subscribeVolumes(listener), subscribeStorageRecordings(listener), sessionLiveWorkProducer.subscribe(listener), executionRunActivity.subscribe(listener), transferActivity.subscribe(listener),
              projectRows.subscribeActiveProjectAccountRowsSnapshot(listener)];
            return () => {
              for (const unsubscribe of cleanup) unsubscribe?.();
            };
          },
        };
      },
    });
    machineRpcRouteAttachments.attachStorageRoutes(storageRoutes);
    const storageTarget = machineResourceTarget();
    if (storageTarget) await storageRoutes.getService(storageTarget);
    connectedAccountPurposeBindingRuntime.bindSessionRestartOwner(({ sessionId, purpose, target }) => {
      const tracked = Array.from(trackedSessionsByKey.values())
        .find((candidate) => candidate.happySessionId === sessionId);
      if (!tracked) {
        logger.debug('[DAEMON RUN] Connected Account purpose changed without a live session runner', {
          sessionId,
          purpose: purpose.purpose,
        });
        return;
      }
      void requestConnectedServiceRefreshRestartSignal({
        trackingKey: tracked.trackingKey,
        delayMs: 0,
        preferProcessGroup: tracked.startedBy === 'daemon',
        restartDiagnostic: {
          trigger: 'reconnect_propagation',
          sessionId,
          reason: `connected_account_purpose_changed:${purpose.purpose}`,
          ...target,
        },
        onSignalFailure: (error) => {
          logger.debug('[DAEMON RUN] Failed to request Connected Account purpose restart', error);
        },
      }).catch((error) => {
        logger.debug('[DAEMON RUN] Connected Account purpose restart owner failed', error);
      });
    });
    const reconcileConnectedServicesProjectionForPluginConsumers = async (
      notification: Parameters<typeof reconcileConnectedServicesProjection>[0],
    ): Promise<void> => {
      notification.signal.throwIfAborted();
      await reconcileProjectionAndInvalidateConnectedAccounts({
        notification,
        reconcile: reconcileConnectedServicesProjection,
        invalidateConfiguredExternalSessionSources: () => {
          notifyActiveAccountConnectedServicesProjection(
            resolveAccountSettingsScopeKey(credentials),
            notification.connectedServiceRefs,
          );
        },
        invalidateConnectedAccounts: () => {
          connectedAccountPurposeBindingRuntime.invalidate({
            ...(notification.connectedServiceRefs ? { services: notification.connectedServiceRefs } : {}),
            ...(notification.quotaRefreshOnly ? { quotaRefreshOnly: true } : {}),
            ...(notification.quotaRefreshRecordIds
              ? { quotaRefreshRecordIds: notification.quotaRefreshRecordIds } : {}),
            ...(['startup', 'reconnect', 'cursor-gone'].includes(notification.source)
              ? { resetQuotaSchedule: true } : {}),
          }, notification.source === 'changes' ? 'machine-account-changes' : 'machine-recovery');
        },
      });
    };
    refreshBrowserRouteOwners = refreshBrowserRouteOwnersFromSessionControl;
    void refreshServerFeaturesAndBrowserRouteOwners({ ifUnavailable: true });
    const filesystemAccessPolicy = resolveFilesystemAccessPolicy({ env: process.env });
    const resolveConnectedAccountUsageIdentity: NonNullable<Parameters<typeof startDaemonRuntimeBootstrap>[0]['resolveConnectedAccountUsageIdentity']> = async (service) => {
        const contributes = await readAdmittedAgentCatalogSnapshotForRequest();
        if (!contributes) throw new PluginDaemonRuntimeUnavailableError();
        return contributes.connectedAccountDescriptorsById
            .get(buildQualifiedPluginContributionKey(service))?.definition.usageIdentity ?? null;
    };
    const resolveConnectedAccountStatusConsent: NonNullable<Parameters<typeof startDaemonRuntimeBootstrap>[0]['resolveConnectedAccountStatusConsent']> = async (service) => {
        const lease = await acquireAuthoritativePluginRuntimeRegistryLease({
          happyHomeDir: configuration.happyHomeDir, controller: pluginReloadController,
        });
        try {
          return resolveConnectedAccountStatusConsentContext(lease.registry.contributes, service);
        } finally { await lease.release(); }
    };
    const nativeAccountRefresh = await captureNativePublicProfileRefresh({
        credentials, serverId: configuration.activeServerId, get serverHttpBaseUrl() { return readDaemonHomeServerHttpBaseUrl(); },
        signal: homeTransportCancellation.signal,
        resolveServerFeaturesSnapshot: () => serverFeaturesSnapshotStore.getSnapshot(),
        onError: error => logger.debug('[DAEMON RUN] Public-profile refresh deferred', serializeAxiosErrorForLog(error)),
      });
    createRequesterRuntime = async (bootstrap, signal, options) => {
      if (bootstrap.serverHttpBaseUrl !== readRequesterRuntimeServerHttpBaseUrl()
        || !requesterMachineAdmissionBoundary(bootstrap.attribution).isHomeCurrent()) return null;
      if (options?.bootstrapOwnership !== 'borrowed') bindRequesterSessionRuntimeMachineAdmissionCurrentness({
        bootstrap, boundary: requesterMachineAdmissionBoundary(bootstrap.attribution),
      });
      return await createRequesterSessionRuntimeContext({ bootstrap, signal, ...options,
        providerAccountUsageStore: resolveProviderAccountUsageStore(bootstrap.attribution),
        activeServerDir: configuration.activeServerDir, connectedServicesMaterializationBaseDir,
        resolveQualifiedConnectedAccountV4Support: () => resolveQualifiedConnectedAccountAtomicV4Negotiation(serverFeaturesSnapshotStore.getSnapshot()),
        coordinatorInput: {
          machineId, machineIdProvider: () => machineId, runtimeId, happyHomeDir: configuration.happyHomeDir,
          logger, processEnv: process.env, trackedSessionsByKey, connectedServiceRuntimeRegistry,
          connectedServiceAuthGroupPreTurnSwitchCoordinator, connectedServicePredictiveSwitchGuard,
          consumeCommittedAuthGroupGeneration,
          resolveConnectedAccountUsageIdentity, resolveConnectedAccountStatusConsent,
          resolveQualifiedConnectedAccountPeerClass: () => resolveQualifiedConnectedAccountPeerClass(
            serverFeaturesSnapshotStore.getSnapshot(), apiMachineForSessions?.getSessionSyncPendingInputServerContractResult() ?? null),
          resolveQualifiedConnectedAccountPeerOperationTransport: ({ service, operation }) => resolveQualifiedConnectedAccountPeerOperationTransport({
            snapshot: serverFeaturesSnapshotStore.getSnapshot(), serverContract: apiMachineForSessions?.getSessionSyncPendingInputServerContractResult() ?? null,
            service, operation,
          }),
          resolveConnectedServiceQualifiedPurposeBindingSnapshot: async ({ agentId, connectedServicesBindingsRaw }) => {
            const bindings = ConnectedServiceBindingsV2IngressSchema.safeParse(connectedServicesBindingsRaw);
            if (!bindings.success) return null;
            const lease = await acquireAuthoritativePluginRuntimeRegistryLease({ happyHomeDir: configuration.happyHomeDir });
            try { return resolveQualifiedPurposeBindingSnapshotForAgentSpawn({ agentId, bindings: bindings.data,
              contributions: lease.registry.contributes,
              catalogEntry: await lease.registry.acquireAgentCatalogEntry?.(agentId) }); }
            finally { await lease.release(); }
          },
        },
      });
    };
    markRequesterRuntimeCreatable();
    // Retained Sessions recover requester custody through the factory installed above.
    await initializeReattachedSessions();
    const openManagedProjectWorkspace: NonNullable<ApiMachineClientLifecycleDependencies['openManagedProjectWorkspace']> =
      request => managedMachinePolicyAdapter.openProjectWorkspaceTarget({
        ...request, lifetime: AbortSignal.any([request.lifetime, homeTransportCancellation.signal]),
        holder: { version: configuration.currentCliVersion, resolveArtifacts: readSessionTargetHolderArtifacts },
      });
    const cleanupArchivedManagedCheckout = async (sessionId: string, pass?: ManagedCheckoutAccountUsePass): Promise<void> => {
      const requester = await resolveRequesterSessionRuntimeContext(sessionId);
      if (!requester) return;
      const lifetime = new AbortController();
      try {
        if (!await requester.isCurrent(lifetime.signal)) return;
        const token = requester.bootstrap.credentials.token;
        const attached = await runWithServerHttpBaseUrl(requester.bootstrap.serverHttpBaseUrl,
          () => resolveExistingSessionAttachContext({ sessionId, token, credentials: requester.bootstrap.credentials }));
        if (!attached.ok || typeof attached.archivedAt !== 'number') return;
        const checkout = readSessionCreationCorrespondence(attached.metadata)?.recipe.managedGitCheckout;
        const workspace = checkout?.targetWorkspace;
        if (!checkout || !workspace || workspace.serverId !== requester.bootstrap.attribution.serverId) return;
        if (workspace.kind !== 'managed') {
          logger.warn('[DAEMON RUN] Archived managed checkout retained',
            { sessionId, reason: 'local_project_occupancy_unavailable' });
          return;
        }
        if (workspace.controller.machineId !== machineId
          || workspace.controller.installationId !== requester.bootstrap.attribution.installationId) return;
        if (await isSessionAlreadyRunning(sessionId)) {
          archivedManagedCheckoutExitRetry?.defer(sessionId);
          return;
        }
        const featuresSnapshot = serverFeaturesSnapshotStore.getSnapshot();
        const checkoutSelectionSupported = featuresSnapshot?.status === 'ready'
          && supportsSessionListCheckoutWorkspaceSelectionV1(featuresSnapshot.features);
        const exactWorkspaceId = checkoutSelectionSupported && attached.workspaceId === workspace.workspaceId
          ? workspace.workspaceId : undefined;
        // One lazy recovery-history lease per occupancy check, for Sessions written before a recovery-key replacement.
        // This check admits no Account currentness of its own, so the lease reads it only if a row needs the history.
        const accountHasOtherControllerSession = await withCliReadRecoveryHistory({
          credentials: requester.bootstrap.credentials, serverBaseUrl: requester.bootstrap.serverHttpBaseUrl,
          signal: lifetime.signal }, async history => await readManagedCheckoutAccountUse({
            sessionId, machineId, managedId: workspace.managedId,
            ...(exactWorkspaceId ? { workspaceId: exactWorkspaceId } : {}),
            ...(pass ? { pass, scopeKey: JSON.stringify([requester.bootstrap.serverHttpBaseUrl,
              requester.bootstrap.attribution.accountId, token]) } : {}),
            readManagedId: async otherSessionId => {
              const other = await runWithServerHttpBaseUrl(requester.bootstrap.serverHttpBaseUrl,
                () => resolveExistingSessionAttachContext({ sessionId: otherSessionId, token,
                  credentials: requester.bootstrap.credentials, history }));
              if (!other.ok) return null;
              const recipe = readSessionCreationCorrespondence(other.metadata)?.recipe;
              const identities = [recipe?.managedCreation?.managedId, recipe?.inPlaceWorkspace?.managedId,
                recipe?.managedGitCheckout?.targetWorkspace.kind === 'managed'
                  ? recipe.managedGitCheckout.targetWorkspace.managedId : undefined]
                .filter((id): id is string => !!id);
              return identities.length && identities.every(id => id === identities[0]) ? identities[0]! : null;
            },
            fetchPage: async cursor => await runWithServerHttpBaseUrl(requester.bootstrap.serverHttpBaseUrl,
              () => fetchSessionListQueryPage({ token, signal: lifetime.signal, query: createManagedCheckoutOccupancyQuery(cursor) })),
            ...(exactWorkspaceId ? { fetchExactPage: async (cursor?: string) => await runWithServerHttpBaseUrl(requester.bootstrap.serverHttpBaseUrl,
              () => fetchSessionListQueryPage({ token, signal: lifetime.signal,
                query: createManagedCheckoutOccupancyQuery(cursor, exactWorkspaceId) })) } : {}),
          }));
        if (accountHasOtherControllerSession || isSessionRespawnPending(sessionId)
          || sessionLaunchActivity.hasInFlightRequests()
          || await readManagedTargetWorkspaceUse({ managedId: workspace.managedId, checkoutPath: checkout.checkoutPath,
            exceptSessionId: sessionId })) {
          archivedManagedCheckoutExitRetry?.defer(sessionId);
          logger.warn('[DAEMON RUN] Archived managed checkout retained', { sessionId, reason: 'checkout_use_unproven' });
          return;
        }
        const target = await managedMachinePolicyAdapter.openProjectWorkspaceTarget({
          workspace, requesterAccountId: requester.bootstrap.attribution.accountId,
          lifetime: AbortSignal.any([lifetime.signal, homeTransportCancellation.signal]),
          holder: { version: configuration.currentCliVersion, resolveArtifacts: readSessionTargetHolderArtifacts },
        });
        const result = await retireManagedSessionCheckout({ target, checkoutPath: checkout.checkoutPath,
          repository: checkout.repository, signal: lifetime.signal,
          verifyArchivedAndCheckoutUnused: async () => {
            if (lifetime.signal.aborted || !await requester.isCurrent(lifetime.signal)
              || isSessionRespawnPending(sessionId) || sessionLaunchActivity.hasInFlightRequests()
              || await readManagedTargetWorkspaceUse({ managedId: workspace.managedId, checkoutPath: checkout.checkoutPath,
                exceptSessionId: sessionId, resolveRealPath: path => currentWorkspaceSource().realpath(path) })
              || await isSessionAlreadyRunning(sessionId)) return false;
            const current = await runWithServerHttpBaseUrl(requester.bootstrap.serverHttpBaseUrl,
              () => fetchSessionByIdCompat({ token, sessionId, reason: 'manual-recovery' }));
            return typeof current?.archivedAt === 'number';
          },
        });
        if (result.status !== 'removed') logger.warn('[DAEMON RUN] Archived managed checkout retained',
          { sessionId, ...result });
      } catch (error) {
        logger.warn('[DAEMON RUN] Archived managed checkout cleanup unavailable',
          { sessionId, error: serializeAxiosErrorForLog(error) });
      } finally {
        lifetime.abort();
        await releaseRequesterSessionRuntimeContext(requester);
      }
    };
    archivedManagedCheckoutExitRetry = createArchivedManagedCheckoutExitRetry(cleanupArchivedManagedCheckout);
    const runtimeBootstrap = await startDaemonRuntimeBootstrap({
      quotaStartupSignal: homeTransportCancellation.signal,
      nativeAccountSettingsReady: accountCatalogWarmup.settingsReady,
      publishConnectedServiceObservation: observation => {
        const target = machineResourceTarget();
        const serverId = resolveBoundHomeServerIdentityId();
        if (!target || !serverId) return;
        publishDaemonHostEvent({ eventId: MACHINE_SERVICE_OBSERVED_HOST_EVENT_V1, scope: { kind: 'account' },
          payload: { ...observation, serverId, machineId: target.machineId } },
          () => homeTransportCancellation.signal.aborted);
      },
      secretSources: daemonSecretSources,
      publicProfileRefresh: nativeAccountRefresh,
      artifactQueryHints: { signal: nativeAccountRefresh.signal,
        resolveServerFeaturesSnapshot: () => serverFeaturesSnapshotStore.getSnapshot() },
      api,
      credentials,
      daemonSessionMutationCustody,
      logger,
      processEnv: process.env,
      controlPort,
      get machineId() { return machineId; },
      machineIdProvider: () => machineId,
      runtimeId,
      cliVersion: packageJson.version,
      runningRuntime,
      startupSource,
      serviceLabel,
      daemonLogPath: logger.logFilePath,
      controlToken,
      publishDaemonState: publishDaemonStateForCurrentOwner,
      onDaemonStatePublished: activateRuntimeAuthRecoveryAfterStatePublication,
      happyHomeDir: configuration.happyHomeDir,
      activeServerDir: configuration.activeServerDir,
      filesystemAccessPolicy,
      publicReleaseChannel,
      admissionDrain,
      isDaemonQuiescing: admissionDrain.isPublicationQuiescing,
      connectedServicesRestartRequestedSessions,
      trackedSessionsByKey,
      qualifiedConnectedAccountEstablishedRuntimeOwner:
        establishedConnectedAccountRuntimeOwner,
      resolveConnectedAccountUsageIdentity,
      resolveConnectedAccountStatusConsent,
      listScheduledQualifiedConnectedAccounts:
        (service, signal) => connectedAccountPurposeBindingRuntime.listCoordinatorAccounts(signal, service),
      subscribeConnectedAccountInvalidations:
        connectedAccountPurposeBindingRuntime.subscribeInvalidations,
      listQualifiedConnectedAccountGroupQuotaTargets:
        connectedAccountPurposeBindingRuntime.listGroupQuotaTargets,
      resolveConnectedServiceQualifiedPurposeBindingSnapshot: async ({
        agentId,
        connectedServicesBindingsRaw,
      }) => {
        const bindings = ConnectedServiceBindingsV2IngressSchema.safeParse(
          connectedServicesBindingsRaw,
        );
        if (!bindings.success) return null;
        const lease =
          await acquireAuthoritativePluginRuntimeRegistryLease({
            happyHomeDir: configuration.happyHomeDir,
          });
        try {
          return resolveQualifiedPurposeBindingSnapshotForAgentSpawn({
            agentId,
            bindings: bindings.data,
            contributions: lease.registry.contributes,
            catalogEntry: await lease.registry.acquireAgentCatalogEntry?.(agentId),
          });
        } finally {
          await lease.release();
        }
      },
      activatePurposeBindings:
        connectedAccountPurposeBindingRuntime.activatePurposeBindings,
      bindSignedOutPoolMove: connectedAccountPurposeBindingRuntime.bindSignedOutPoolMove,
      onQualifiedConnectedAccountCredentialUpdated: (account, options) => {
        connectedAccountPurposeBindingRuntime.invalidate({ services: [account.service] }, 'credential-updated');
        if (options?.reason !== 'provider_context') renewKeptWorkflowAccounts();
      },
      resolveQualifiedConnectedAccountV4Support: () =>
        resolveQualifiedConnectedAccountAtomicV4Negotiation(
          serverFeaturesSnapshotStore.getSnapshot(),
        ),
      resolveQualifiedConnectedAccountPeerClass: () =>
        resolveQualifiedConnectedAccountPeerClass(
          serverFeaturesSnapshotStore.getSnapshot(),
          apiMachineForSessions
            ?.getSessionSyncPendingInputServerContractResult()
            ?? null,
        ),
      resolveQualifiedConnectedAccountPeerOperationTransport: ({
        service,
        operation,
      }) =>
        resolveQualifiedConnectedAccountPeerOperationTransport({
          snapshot: serverFeaturesSnapshotStore.getSnapshot(),
          serverContract:
            apiMachineForSessions
              ?.getSessionSyncPendingInputServerContractResult()
            ?? null,
          service,
          operation,
        }),
      stopSession,
      connectedServiceRuntimeRegistry: ownedConnectedServiceRuntimeRegistry,
      // K2: FSM-routed proactive quota coordinator (built by the session-control runtime).
      connectedServiceAuthGroupPreTurnSwitchCoordinator,
      connectedServicePredictiveSwitchGuard,
      consumeCommittedAuthGroupGeneration,
      // K2: shared single runtime quota-snapshot store (proactive selection + quotas coordinator).
      connectedServiceRuntimeQuotaSnapshots,
      // Canonical provider-account usage source of truth for quota switching/fanout policy.
      providerAccountUsageStore,
    });
    const {
      fileState,
      initialDaemonState,
      directPeerServerLifecycle,
      transferLiveWorkProducer,
      directTransferRegistryHost,
      transferRuntimeStatePublisher,
      stopDirectPeerServer,
    } = runtimeBootstrap;
    recordingTransferLifecycle = directPeerServerLifecycle;
    stopTailscaleTransferServeLifecycle = runtimeBootstrap.stopTailscaleTransferServeLifecycle;
    stopObservingDependencies = observeSourceRuntimeDependencies(
      process.env.HAPPIER_CLI_SUBPROCESS_ENTRYPOINT ?? '', status => {
        if (admissionDrain.isPublicationQuiescing()) return;
        if (fileState.sourceRuntimeReloadRequired?.subtype === status?.subtype) return;
        if (status) fileState.sourceRuntimeReloadRequired = status;
        else delete fileState.sourceRuntimeReloadRequired;
        if (!publishDaemonStateForCurrentOwner({ ...daemonStateOwner!,
          sourceRuntimeReloadRequired: fileState.sourceRuntimeReloadRequired })) {
          requestShutdown('exception', 'daemon_state_publication_ownership_lost');
        }
      },
    );
    void resolvesWhenShutdownRequested.then(stopObservingDependencies);
    transferActivityOwner = transferLiveWorkProducer;
    transferActivity.notifyChanged();
    resumeQuiescedTransferStatePublication = async () => {
      await transferRuntimeStatePublisher?.resume();
    };
    connectedServiceRefreshCoordinator = runtimeBootstrap.connectedServiceRefreshCoordinator;
    reconcileTeamCredentialDirectMaterialAfterSourceChange('startup');
    connectedServiceRefreshLoopHandle = runtimeBootstrap.connectedServiceRefreshLoopHandle;
    readConnectedServiceQuotasCoordinator = () => runtimeBootstrap.connectedServiceQuotasCoordinator;
    connectedServiceQuotaRuntime = runtimeBootstrap.connectedServiceQuotaRuntime;
    connectedServiceQuotasLoopHandle = runtimeBootstrap.connectedServiceQuotasLoopHandle;
    publicProfileRefreshHandle = runtimeBootstrap.publicProfileRefreshHandle;
    daemonServerWorkScheduler = runtimeBootstrap.daemonServerWorkScheduler;
    const { startDaemonMachineRegistrationRuntime } = await import('./startup/startDaemonMachineRegistrationRuntime');
    const machineRegistrationRuntime = startDaemonMachineRegistrationRuntime({
      api,
      credentials,
      onRegistrationSettled: () => {
        resolveMachineProviderBindingSettled();
        if (!apiMachineForSessions) agentIsolationReadiness.close();
        else agentIsolationReadiness.notifyChanged();
        if (homeTransportCancellation.signal.aborted) return;
        machineRegistrationSettled = true;
        if (connectedAccountExportRefreshPending) void refreshConnectedAccountExports();
        void runtimeBootstrap.observeInitialTailscaleTransferState();
      },
      metadataForRegistration,
      initialDaemonState,
      processEnv: process.env,
      resolvePositiveIntEnv,
      resolvesWhenShutdownRequested,
      initialPreflightMachineRegistration: null,
      resolveMachineId: () => machineId,
      setMachineId: (resolvedMachineId) => {
        if (admissionDrain.isPublicationQuiescing()) return;
        if (fileState.machineId === resolvedMachineId) {
          machineId = resolvedMachineId;
          return;
        }
        const nextFileState = {
          ...fileState,
          machineId: resolvedMachineId,
        };
        if (!publishDaemonStateForCurrentOwner(nextFileState)) {
          requestShutdown(
            'exception',
            'daemon_state_publication_ownership_lost',
          );
          return;
        }
        fileState.machineId = resolvedMachineId;
        machineId = resolvedMachineId;
      },
      isShuttingDown: admissionDrain.isFinalShutdown,
      isQuiescing: admissionDrain.isPublicationQuiescing,
      bootstrapRuntime: machineBootstrapRuntime = createDaemonMachineBootstrapRuntime({
        predecessorDaemonPid: ownershipGate.predecessorPid,
        readStartingTrackedSessions: () => trackedSessionsByKey.values(),
        cleanupArchivedManagedCheckout,
        sessionLaunchActivity,
        organizationPolicySummaryV1: metadataForRegistration.organizationPolicySummaryV1,
        ...(machineRoles ? { machineRoles } : {}),
        readMachineSecurityAgentUse: () => trackedSessionsByKey.size > 0,
        readMachineSecurityPrivateRoutes: admission => {
          const serverId = resolveBoundHomeServerIdentityId();
          const domains = serverId
            ? listOwnServerTemporaryDomainRoutesForHost({ serverId, accountId: admission.actorAccountId }) : [];
          const previews = readNativePreviewRoutes?.(admission.actorAccountId) ?? [];
          return {
            routes: [
              ...domains.map(({ audience }) => ({ kind: audience === 'public' ? 'publicApplication' as const : 'gated' as const })),
              ...previews.map(route => route.kind === 'restricted' ? route : route.audience === 'tailnet' ? { kind: 'gated' as const }
                : { kind: 'unrestricted' as const, repair: { actionId: LOCAL_SERVICE_PUBLIC_PREVIEW_REVOKE_ACTION_ID_V1, target: route.target } }),
            ],
            // The Home's own and off-host routes are outside this computer's view.
            coverage: 'local',
          };
        },
        onMachineControlReadinessChange: machineControlReady => {
          if (admissionDrain.isPublicationQuiescing()) return;
          // Registration may finish before bootstrap begins reading status.
          // Publish through the existing lock owner at the transition, not the heartbeat.
          if (!publishDaemonStateForCurrentOwner({ ...daemonStateOwner!, machineControlReady })) {
            requestShutdown('exception', 'daemon_state_publication_ownership_lost');
            return;
          }
          fileState.machineControlReady = machineControlReady;
        },
        secretSources: daemonSecretSources,
        api,
        controlPort,
        credentials,
        providerAccountUsageStore,
        providerAccountSettings: {
          scopeKey: resolveAccountSettingsScopeKey(credentials),
          processEnv: process.env,
          materializationBaseDir: connectedServicesMaterializationBaseDir,
          activeServerDir: configuration.activeServerDir,
        },
        requesterServerId: requesterRuntimeServerId,
        resolveCurrentMachineExecutionOriginContext,
        resolveCurrentServerIdentityId: resolveBoundHomeServerIdentityId,
        homeApplicationUrl: homeTarget.applicationUrl,
        resolveRequesterSessionRuntimeContext,
        resolveExecutionRunLiveBrokerAuthority,
        readRequesterNativeOfferedModel,
        multiProviderPoolLaunch,
        withSessionConfigOptionEnvironment,
        readSessionConnectedServiceAuthOptions,
        withSessionAccountContext,
        onActivationRejected: async event => { await guardSessionRestoration?.onActivationRejected(event); },
        readRequesterSessionCredentialBindings: async () => {
          const installation = readInstallationIdentityIfExistsSync();
          if (!installation || configuration.activeServerId !== requesterRuntimeServerId) {
            return { status: 'unavailable', reason: 'requester_session_custody_unavailable' };
          }
          return await listRequesterSessionCredentialBindings({ happyHomeDir: configuration.happyHomeDir,
            serverId: requesterRuntimeServerId, machineId, installationId: installation.installationId });
        },
        releaseRequesterSessionRuntimeContext,
        dispatchSessionFollowOccurrence,
        readSessionRequester: sessionId => readTrackedSessionRequester(trackedSessionsByKey.values(), sessionId, requesterRuntimeServerId),
        stopRequesterSessionForHandoff,
        daemonSessionMutationCustody,
        deviceLocalSecretStorage,
        waitForExternalSessionIdentityBackfill,
        migrateLegacySessionState,
        ...(openRunAccountConnectionSource ? { openAccountConnectionManagedConsumerSource: openRunAccountConnectionSource } : {}),
        ...(openTeamCredentialProviderBinding
          ? { prepareRunTeamCredentialProviderBinding: createDetachedRunTeamCredentialProviderBindingPreparer(
              openTeamCredentialProviderBinding, () => machineId,
            ) }
          : {}),
        ...(homeDomainAction
          ? {
              startProviderBrokerApplication: async ({
                machineId: registeredMachineId,
                apiMachine: brokerApiMachine,
              }) => {
                const readResource = async (
                  resourceId: string,
                  signal: AbortSignal,
                ): Promise<TeamCredentialResourceSummaryV1 | null> =>
                  await readTeamCredentialBrokerResource(api, resourceId, signal);
                const brokerManagedProviderCustody = createManagedProviderExplicitStartCustody({
                  machineId: registeredMachineId,
                  happyHomeDir: configuration.happyHomeDir,
                  controller: pluginReloadController,
                });
                const withBrokerProviderRegistry: import('@/providers/broker/providerConnectionSource').ProviderConnectionRegistryReader = async (read) => {
                  const lease = await acquireAuthoritativePluginRuntimeRegistryLease({
                    happyHomeDir: configuration.happyHomeDir,
                    controller: pluginReloadController,
                  });
                  try {
                    return await read(resolveProviderContributionRegistryView(
                      lease.registry.contributes,
                      lease.durableRevision,
                      lease.registry.readPluginOccurrenceId,
                    ));
                  } finally {
                    await lease.release();
                  }
                };
                const sourceOwner = createTeamCredentialBrokerSourceOwner({
                  machineId: registeredMachineId,
                  custody: brokerManagedProviderCustody,
                  selectConnectedServicesSourceMember: createConnectedServicesBrokerSourceMemberSelect({
                    readBrokerSelection: connectedAccountPurposeBindingRuntime.readBrokerSelection,
                    withRegistry: withBrokerProviderRegistry,
                    resolveBindingIntentSelection: connectedAccountPurposeBindingRuntime.resolveBindingIntentSelection,
                  }),
                  openConnectedServicesSource: createConnectedServicesBrokerSourceOpen({
                    readBrokerSelection: connectedAccountPurposeBindingRuntime.readBrokerSelection,
                    withRegistry: withBrokerProviderRegistry,
                    resolveBindingIntentSelection: connectedAccountPurposeBindingRuntime.resolveBindingIntentSelection,
                    purposeBindings: connectedAccountPurposeBindingRuntime,
                    requestAuth: connectedAccountProviderRequestAuth,
                    custody: brokerManagedProviderCustody,
                    readModelProjection: async (request, signal) => providerOperationsProducer
                      ? await providerOperationsProducer.machineServices.readSourceModelCatalogs(request, signal)
                      : { status: 'error', error: createProviderErrorV1('provider_catalog_unavailable') },
                  }),
                  openProviderConnectionSource: createProviderConnectionBrokerSourceOpen({
                    acquireRequestCostParser: async (identity) => {
                      const lease = await acquireAuthoritativePluginRuntimeRegistryLease({
                        happyHomeDir: configuration.happyHomeDir, controller: pluginReloadController,
                      });
                      try { return await lease.registry.acquireProviderRequestCostParser?.(identity) ?? null; }
                      finally { await lease.release(); }
                    },
                    machineId: registeredMachineId,
                    readResource: async (resourceId, signal) => {
                      const resource = await readResource(resourceId, signal);
                      return resource?.source && resource.brokerPlacement
                        ? {
                            teamId: resource.teamId,
                            source: resource.source,
                            brokerPlacement: resource.brokerPlacement,
                            revision: resource.revision,
                            enabled: resource.enabled,
                          }
                        : null;
                    },
                    withRegistry: withBrokerProviderRegistry,
                    getAccountSettingsSnapshot: getActiveAccountSettingsSnapshot,
                    collectDnsEvidence: async ({ source, registry, signal }) => {
                      const snapshot = getActiveAccountSettingsSnapshot();
                      if (!snapshot) return new Map();
                      return await collectProviderConnectionDnsEvidence({
                        connectionId: source.connectionId,
                        machineId: registeredMachineId,
                        providerSettings: readProviderSettingsForCli(snapshot).settings,
                        registry,
                        lifetime: createProviderOperationLifetime({
                          signal,
                        }),
                      });
                    },
                    openProviderConnectionTransport: createProviderConnectionHttpTransport().open,
                    resolveExactSelection: async (request) => await (
                      providerOperationsProducer?.machineServices
                        .resolveTeamCredentialBrokerSourceSelection(request)
                      ?? Promise.resolve(null)
                    ),
                  }),
                });
                const authorizeExternalAuthorization = async (input: Readonly<{
                  binding: Extract<ProviderBrokerRelayApplicationBindingV1, { kind: 'external_api_key' }>;
                  expectedResourceRevision: number;
                  application: ProviderBrokerSourceApplicationBindingV1;
                  signal?: AbortSignal;
                }>) => await api.authorizeTeamCredentialProviderModelCatalog({
                  v: 1,
                  binding: input.binding,
                  brokerMachineId: registeredMachineId,
                  expectedResourceRevision: input.expectedResourceRevision,
                  application: input.application,
                }, input.signal ? { signal: input.signal } : undefined);
                const runtimeInput: Parameters<typeof startDaemonProviderBrokerRuntimeWithCustody>[0]['runtime'] = {
                  machineId: registeredMachineId,
                  shareAdmission: teamCredentialShareAdmission,
                  quotaRead: createTeamCredentialQuotaContributionReader({
                    credentials,
                    shareAdmission: teamCredentialShareAdmission,
                    admit: (authority, signal) => api.admitTeamCredentialProviderBrokerRequest({ v: 4, authority }, { signal }),
                    readInstallationPrivateKey: () => {
                      const installation = readInstallationIdentityIfExistsSync();
                      return installation ? Buffer.from(installation.privateKey, 'base64url') : null;
                    },
                  }),
                  watcherReads: createTeamCredentialBrokerWatcherRead({ purposeBindings: connectedAccountPurposeBindingRuntime }),
                  actionOperations: {
                    admit: async (request, signal) => await api.admitTeamCredentialProviderBrokerRequest(request, { signal }),
                    execute: createTeamCredentialBrokerActionExecutor({
                      purposeBindings: connectedAccountPurposeBindingRuntime,
                      withRuntime: async (read, request) => {
                        const lease = await acquireAuthoritativePluginRuntimeRegistryLease({
                          happyHomeDir: configuration.happyHomeDir,
                          controller: pluginReloadController,
                        });
                        try { return await withTeamCredentialActionRuntime({ native: lease, action: request.action,
                          account: {
                            happyHomeDir: configuration.happyHomeDir, signal: request.signal,
                            purposeBindings: connectedAccountPurposeBindingRuntime,
                            accountExecution: { credentials, serverUrl: readDaemonHomeServerHttpBaseUrl(),
                              serverId: deploymentAccountHomeServerId,
                              serverIdentityId: managedPolicyHomeId ?? deploymentAccountHomeServerId,
                              machineId: registeredMachineId, explicitMachineId: registeredMachineId,
                              isCurrent: () => !request.signal.aborted && !homeTransportCancellation.signal.aborted },
                          },
                        }, read); }
                        finally { await lease.release(); }
                      },
                    }),
                  },
                  ...(managedPolicyHomeId && externalActionAccountId ? {
                    accountConnection: {
                      homeId: managedPolicyHomeId,
                      accountId: externalActionAccountId,
                      retire: async ({ authority }) => await retireAccountConnectionBrokerSource({
                        homeId: managedPolicyHomeId, accountId: externalActionAccountId, machineId: registeredMachineId,
                        custody: brokerManagedProviderCustody, authority,
                      }),
                      open: createAccountConnectionBrokerSourceOpen({
                        homeId: managedPolicyHomeId,
                        accountId: externalActionAccountId,
                        machineId: registeredMachineId,
                        expectedAccountSettingsScopeKey: resolveAccountSettingsScopeKey(credentials),
                        custody: brokerManagedProviderCustody,
                        withRegistry: withBrokerProviderRegistry,
                        getAccountSettingsSnapshot: getActiveAccountSettingsSnapshot,
                        resolveBindingIntent: connectedAccountPurposeBindingRuntime.resolveBindingIntent,
                        projectModels: async request => {
                          const producer = providerOperationsProducer;
                          if (!producer) throw new Error('provider_source_projection_unavailable');
                          return await producer.machineServices.projectModels(request);
                        },
                        admitConsumer: async (authority, signal) => revalidateExternalProviderBrokerAuthorization(
                          await api.admitAccountConnectionProviderBroker({ v: 2, authority }, { signal }),
                        ),
                      }),
                    },
                  } : {}),
                  resolveTrustRoots: resolvePeerMediationTrustRoots,
                  nowMs: () => Date.now(),
                  createRequestId: randomUUID,
                  sourceOwner,
                  checkRunnerCredentialSelectionCurrentness: async ({ selection, modelId, signal }) => {
                    const resolveEligibility = providerOperationsProducer?.machineServices
                      .resolveTeamCredentialBrokerEligibility;
                    if (!resolveEligibility) return { kind: 'update_required' };
                    return await resolveRunnerCredentialSelectionCurrentness({
                      registeredMachineId,
                      selection,
                      modelId,
                      signal,
                      readResource,
                      resolveEligibility: async (request, currentnessSignal) =>
                        await resolveEligibility(request, currentnessSignal),
                    });
                  },
                  resolveRequestPolicy: async ({ authority, request, authorizedResource, poolRetry }) => await resolveTeamCredentialBrokerRequestPolicy({
                    machineId: registeredMachineId, authority, readResource, poolRetry,
                    shareAdmission: teamCredentialShareAdmission,
                    ...(authorizedResource ? { authorizedResource } : {}),
                    signal: request.signal ?? new AbortController().signal,
                    readSourceModelCatalogs: async (input, signal) => {
                      const producer = providerOperationsProducer;
                      if (!producer) throw new Error('provider_source_projection_unavailable');
                      return await producer.machineServices.readSourceModelCatalogs(input, signal);
                    },
                  }),
                  admitRequest: async (request) => await api.admitTeamCredentialProviderBrokerRequest({
                    v: 1,
                    authority: request.authority,
                    expectedResourceRevision: request.expectedResourceRevision,
                    sourceMemberKey: request.sourceMemberKey,
                    requestId: request.requestId,
                    requestFacts: request.requestFacts,
                  }, { signal: request.request.signal }),
                  authorizeModelCatalog: async ({ authorization, expectedResourceRevision, request }) => {
                    if (authorization.kind === 'private') {
                      return await api.authorizeTeamCredentialProviderModelCatalog({
                        v: 1,
                        authority: authorization.authority,
                        ...(expectedResourceRevision === undefined
                          ? { includeRequestPolicy: true } : { expectedResourceRevision }),
                      }, { signal: request.signal });
                    }
                    if (authorization.kind === 'resource_test' || expectedResourceRevision === undefined) {
                      return { ok: false as const, reasonCode: 'resource_unavailable' as const };
                    }
                    return await authorizeExternalAuthorization({
                      binding: authorization.binding,
                      expectedResourceRevision,
                      application: authorization.application,
                      ...(request.signal ? { signal: request.signal } : {}),
                    });
                  },
                  resolveExternalRequestPolicy: async ({ binding, request }) => {
                    const producer = providerOperationsProducer;
                    if (!producer) return null;
                    return resolveTeamCredentialExternalRequestPolicy({ machineId: registeredMachineId, binding, request,
                      shareAdmission: teamCredentialShareAdmission, readResource, readSourceModelCatalogs: (catalogRequest, signal) =>
                        producer.machineServices.readSourceModelCatalogs(catalogRequest, signal) });
                  },
                  admitExternalRequest: async (request) => await api.admitTeamCredentialExternalProviderRequest({
                    v: 1,
                    binding: request.binding,
                    brokerMachineId: registeredMachineId,
                    expectedResourceRevision: request.expectedResourceRevision,
                    application: request.application,
                    requestFacts: request.requestFacts,
                  }, { signal: request.request.signal }),
                  retireExternalApiKey: async ({ externalApiKeyId, operationId, application }) =>
                    await brokerManagedProviderCustody.retireExternalApiKey({
                      identity: application.implementationIdentity,
                      externalApiKeyId,
                      operationId,
                    }),
                  retireExternalOperation: async ({ externalApiKeyId, operationId, brokerMachineId }) => {
                    if (brokerMachineId !== registeredMachineId) throw new Error('Broker Machine changed');
                    await brokerApiMachine.retireTeamCredentialExternalProviderOperation({ externalApiKeyId, operationId });
                  },
                  recordExternalTerminalUsage: async (request) =>
                    await api.recordTeamCredentialExternalProviderTerminalUsage(request),
                  resolveResourceTestRequestPolicy: async ({ binding, request }) => {
                    const producer = providerOperationsProducer;
                    if (!producer) return null;
                    return resolveTeamCredentialResourceTestRequestPolicy({ machineId: registeredMachineId, binding, request,
                      shareAdmission: teamCredentialShareAdmission, readResource,
                      readSourceModelCatalogs: (catalogRequest, signal) =>
                        producer.machineServices.readSourceModelCatalogs(catalogRequest, signal) });
                  },
                  admitResourceTestRequest: async (request) => await api.admitTeamCredentialResourceTestRequest({
                    v: 1,
                    binding: request.binding,
                    brokerMachineId: registeredMachineId,
                    relayAuthorization: request.relayAuthorization,
                    requestFacts: request.requestFacts,
                  }, { signal: request.request.signal }),
                };
                const runtime = await startDaemonProviderBrokerRuntimeWithCustody({
                  runtime: runtimeInput,
                  apiMachine: brokerApiMachine,
                  custody: brokerManagedProviderCustody,
                });
                retireProviderBrokerClaimsForFeatureDisable = runtime.retireAllClaims;
                return Object.freeze({
                  ...runtime,
                  async close() {
                    if (retireProviderBrokerClaimsForFeatureDisable === runtime.retireAllClaims) {
                      retireProviderBrokerClaimsForFeatureDisable = null;
                    }
                    await runtime.close();
                  },
                });
              },
            }
          : {}),
        createWorkspaceSyncRuntime: async ({
          machineId: registeredMachineId,
          onReadinessPublished,
          onStatusPublished,
        }) => {
          return await workspaceSyncRuntimeCustody.acquire(registeredMachineId, async () => {
            const finiteServerId = configuration.activeServerId;
            const workspaceMachineIrohRuntime = machineIrohRuntime;
            const isCurrent = async () => {
              const refuse = (reason: string) => {
                logger.debug('[ProjectFinite] Installed runtime refused', { reason });
                return false;
              };
              if (admissionDrain.isFinalShutdown()) return refuse('daemon_shutdown');
              if (configuration.activeServerId !== finiteServerId) return refuse('installed_home_changed');
              return true;
            };
            const admission = createProjectWorkerAdmission({ machineId: registeredMachineId, admissionDrain,
              readPolicy: async () => await isCurrent() && apiMachine
                ? apiMachine.readProjectFinitePolicy(registeredMachineId) : { status: 'unavailable' },
              ...createProjectWorkerMemorySource(() => machineVitals),
            });
            projectWorkerAdmission = admission;
            const resolveVerifiedHomeId = async () =>
              readMachineHomeId(await resolveCurrentMachineExecutionOriginContext(), registeredMachineId);
            const openMachineCarrierTunnel = machineIrohRuntime && externalActionAccountId
              ? createWorkspaceMachineCarrierTunnelOpen({
                accountId: externalActionAccountId,
                localMachineId: registeredMachineId,
                runtime: machineIrohRuntime,
                resolveTrustRoots: resolvePeerMediationTrustRoots,
                resolveVerifiedHomeId,
                readTargetMachine: async (targetMachineId, signal) => await api.getMachineOperationCapabilities(targetMachineId, { signal }),
                mintGrant: async (request, signal) => await api.mintPeerMediationRouteGrantWithTargetEndpoint(request, { signal }),
              })
              : undefined;
            const { createProductionDaemonWorkspaceSyncRuntime } = await import('./startup/createProductionDaemonWorkspaceSyncRuntime');
            // A Home on plain http has no saved identity here. This computer just registered there, so it can be asked.
            if (!resolveBoundHomeServerIdentityId()) await refreshServerFeaturesSnapshot();
            const runtime = await createProductionDaemonWorkspaceSyncRuntime({
              homeTarget: { ...homeTarget, homeServerIdentityId: resolveBoundHomeServerIdentityId() },
              resolveProjectRuntime: async ingress => await apiMachineForSessions?.resolveProjectFiniteRuntime(ingress) ?? null,
              agentIsolation,
              happyHomeDir: configuration.happyHomeDir,
              activeServerDir: configuration.activeServerDir,
              activeServerId: configuration.activeServerId,
              localMachineId: registeredMachineId,
              releaseChannel: configuration.publicReleaseRing,
              credentials,
              openManagedProjectWorkspace,
              openManagedWorkspaceTarget: ({ workspace, relationshipId, requesterAccountId, lifetime }) =>
                managedMachinePolicyAdapter.openWorkspaceSyncTarget({ managedId: workspace.managedId,
                  workspace, relationshipId, requesterAccountId, lifetime,
                  holder: { version: configuration.currentCliVersion, resolveArtifacts: readSessionTargetHolderArtifacts } }),
              isCurrent,
              callWorkspaceProjectSource: async (request, context) => {
                const client = apiMachineForSessions;
                if (!client) throw Object.assign(new Error('Workspace source authority is unavailable'), { code: 'peer_unavailable' });
                return await client.callWorkspaceSyncProjectSource({ ...request, context });
              },
              callWorkspacePrepareBetween: async (descriptor, ingress) => {
                const client = apiMachineForSessions;
                const authorization = ingress.callerInputAuthorization;
                if (!client || !authorization) throw Object.assign(new Error('Workspace source authority is unavailable'), { code: 'peer_unavailable' });
                return await client.callWorkspaceSyncProjectSource({ ...descriptor, credentials, context: ingress,
                  operationId: authorization.binding.requestId,
                  method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_PREPARE_BETWEEN });
              },
              callWorkspaceTargetPhase: async (descriptor, ingress) => {
                const client = apiMachineForSessions;
                const custodianCredentials = await readStoredCredentialsForServerId(finiteServerId).catch(() => null);
                if (!client || !custodianCredentials) throw Object.assign(new Error('Workspace target authority is unavailable'), { code: 'peer_unavailable' });
                return await client.callWorkspaceSyncTargetPhase({ ...descriptor, credentials: custodianCredentials,
                  context: buildActionExecutorContextForRpc({ ...ingress, serverId: finiteServerId }) });
              },
              callWorkspaceSeedExport: async (descriptor, ingress) => {
                const client = apiMachineForSessions;
                const custodianCredentials = await readStoredCredentialsForServerId(finiteServerId).catch(() => null);
                if (!client || !custodianCredentials) throw Object.assign(new Error('Workspace seed authority is unavailable'), { code: 'peer_unavailable' });
                return await client.callWorkspaceSyncSeedExport({ ...descriptor, credentials: custodianCredentials,
                  context: buildActionExecutorContextForRpc({ ...ingress, serverId: finiteServerId }) });
              },
              readProjectWorkerDependencies: (workspaceRefId, relationshipId) => admission.dependencies({ workspaceRefId,
                ...(relationshipId ? { relationshipId } : {}) }),
              readTrackedSessionDirectories: function* () {
                for (const tracked of trackedSessionsByKey.values()) {
                  const directory = readTrackedSessionDirectory(tracked);
                  if (directory) yield directory;
                }
              },
              onReadinessPublished,
              onStatusPublished,
              ...(openMachineCarrierTunnel ? { openMachineCarrierTunnel } : {}),
              ...(workspaceMachineIrohRuntime ? {
                createRequesterMachineCarrierTunnel: ({ credentials: requesterCredentials, accountId }: Readonly<{
                  credentials: StoredCredentials; accountId: string;
                }>) => {
                  const requesterApi = api.forCredentials(requesterCredentials);
                  return createWorkspaceMachineCarrierTunnelOpen({ accountId, localMachineId: registeredMachineId,
                    runtime: workspaceMachineIrohRuntime, resolveTrustRoots: resolvePeerMediationTrustRoots, resolveVerifiedHomeId,
                    readTargetMachine: async (machineId, signal) => (await requesterApi).getMachineOperationCapabilities(machineId, { signal }),
                    mintGrant: async (request, signal) => (await requesterApi).mintPeerMediationRouteGrantWithTargetEndpoint(request, { signal }),
                  });
                },
              } : {}),
              privateCheckout: { prepareNativeOperation: async request => {
                const machine = apiMachineForSessions;
                if (!machine) throw Object.assign(new Error('Requester native execution is unavailable'), { code: 'agent_isolation_unavailable' });
                return machine.prepareNativeOperation(request);
              } },
              requesterMachineAdmissionBoundary: requesterMachineAdmissionBoundary(),
              ...(directPeerServerLifecycle
                ? { requestDirectTransferPayloadFile: directPeerServerLifecycle.requestPayloadFile }
                : {}),
            });
            const stopObservingHomeIdentity = serverFeaturesSnapshotStore.subscribe(() => {
              const homeServerIdentityId = resolveBoundHomeServerIdentityId();
              if (homeServerIdentityId) runtime.adoptHomeServerIdentityId(homeServerIdentityId);
            });
            projectWorkerAction = createProjectWorkerAction({ machineId: registeredMachineId,
              serverId: configuration.activeServerId, get serverHttpBaseUrl() { return readDaemonHomeServerHttpBaseUrl(); },
              credentials, ...(externalActionAccountId ? { accountId: externalActionAccountId } : {}),
              admission, workspaceSync: runtime.workspaceSync,
              isFiniteExecutionLive: () => apiMachineForSessions?.isProjectFiniteExecutionLive() === true,
              isServiceExecutionLive: () => isProjectServiceExecutionLive?.() === true });
            const createProjectFiniteRuntime = createInstalledProjectFiniteRuntime({
              publishSetupSettlement: settlement => {
                const serverId = resolveBoundHomeServerIdentityId();
                if (!serverId) return;
                publishDaemonHostEvent({ eventId: MACHINE_SERVICE_OBSERVED_HOST_EVENT_V1, scope: { kind: 'account' },
                  payload: { kind: 'projectSetupSettled', serverId, machineId: registeredMachineId, occurredAt: Date.now(),
                    settlement: { ...settlement, workspace: workspaceAddressFromRefV1(settlement.workspace) } } },
                  () => homeTransportCancellation.signal.aborted);
              },
              api, credentials, externalActionAccountId, finiteServerId,
              get finiteServerHttpBaseUrl() { return readDaemonHomeServerHttpBaseUrl(); },
              registeredMachineId, admission, isCurrent, resolveCurrentMachineExecutionOriginContext,
              nativeIo: createProjectNativeIo({ ownerRemainder, agentIsolation }), agentIsolation, successHomeDir: configuration.happyHomeDir,
              prepareBetween: (request, signal, context, admittedRoute) => runtime.handoffAdapter.prepareBetween(request, signal, context, admittedRoute),
              plugins: { secretSources: daemonSecretSources, async resolveProjectNativeAdapter(reference, role) {
                if (!await isCurrent()) return { kind: 'refused', code: 'native_adapter_retired' };
                const lease = await acquireAuthoritativePluginRuntimeRegistryLease({
                  happyHomeDir: configuration.happyHomeDir, controller: pluginReloadController,
                });
                try { return await lease.registry.resolveProjectNativeAdapter(reference, role); }
                finally { await lease.release(); }
              } },
            });
            const readProjectFiniteLoad: NonNullable<ApiMachineClientLifecycleDependencies['readProjectFiniteLoad']> = async () => {
              const live = () => projectWorkerAdmission === admission
                && apiMachineForSessions?.isProjectFiniteExecutionLive() === true;
              if (!live() || !await isCurrent()) return { kind: 'unknown' };
              const { load } = await admission.observeFiniteEligibility();
              return live() && await isCurrent() ? load : { kind: 'unknown' };
            };
            return { ...runtime, createProjectFiniteRuntime, readProjectFiniteLoad,
              stop: async () => { stopObservingHomeIdentity(); await runtime.stop(); } };
          });
        },
        onMachineMetadataChanged: change => {
          agentIsolationReadiness.notifyChanged();
          if (change.finitePolicyChanged) void projectWorkerAdmission?.notifyChanged();
          void machineResourcesPolicy?.reload().catch(error => logger.debug('[DAEMON RUN] Resources policy refresh failed', error));
          void machineRoles?.reload().catch(error => logger.debug('[DAEMON RUN] Machine roles refresh failed', error));
        },
        onProjectOperationInspection: () => projectWorkerAdmission?.notifyChanged(),
        projectOpenReceiptPersistence,
        readKnownProjectRoots: (requesterAccountId?: string | null) => {
          const roots: string[] = [];
          for (const tracked of trackedSessionsByKey.values()) {
            const scopedOwner = tracked.scopedSessionRequester?.attribution.accountId ?? tracked.requesterWorkAttributionV1?.accountId ?? null;
            if (scopedOwner && requesterAccountId && scopedOwner !== requesterAccountId) continue;
            if (scopedOwner && !requesterAccountId) continue;
            if (!scopedOwner && requesterAccountId && externalActionAccountId && requesterAccountId !== externalActionAccountId) continue;
            const dir = tracked.spawnOptions?.directory ?? tracked.happySessionMetadataFromLocalWebhook?.path ?? tracked.runnerAgentInvocationContext?.cwd;
            if (typeof dir === 'string' && dir.trim().length > 0) roots.push(dir);
          }
          return roots;
        },
        runtimeId,
        publicReleaseChannel,
        startupSource,
        serviceLabel,
        transferRuntimeStatePublisher,
        spawnSession: async options => {
          const result = await spawnSession(options);
          if (result.type === 'success' && result.sessionId) {
            const tracked = [...trackedSessionsByKey.values()].find(item => item.happySessionId === result.sessionId);
            if (tracked) await guardSessionRestoration?.onSessionRunnerStarted(tracked);
          }
          return result;
        },
        spawnSessionForInternalResume: async (options, pendingActivation) => {
          const result = await spawnSessionForInternalResume(options, pendingActivation);
          if (result.type === 'success' && result.sessionId) {
            const tracked = [...trackedSessionsByKey.values()].find(item => item.happySessionId === result.sessionId);
            if (tracked) await guardSessionRestoration?.onSessionRunnerStarted(tracked);
          }
          return result;
        },
        stopSession,
        purgeBrowserStorageForSessionDeleted,
        sessionRunnerStatus,
        awaitAgentSessionOpen,
        prestartSessionHost,
        installExternalSessionHostOperations,
        readMaterializedStateObservationBinding,
        isSessionAlreadyRunning,
        isSessionRespawnPending,
        isSessionAgentKept,
        loadLocalSessionMetadataForHandoff,
        resolveHostedSessionWorkingDirectory,
        beforeShutdown,
        requestShutdown,
        directPeerServerLifecycle,
        ...(machineIrohRuntime ? { machineIrohRuntime } : {}),
        onServiceExportTunnelsReady: owner => { serviceExportTunnels = owner; },
        prepareServerTransportForReconnect: async () => {
          if (!homeIrohTransport) return { status: 'ready' as const };
          const readiness = await homeIrohTransport.reacquire();
          if (!admissionDrain.isPublicationQuiescing()) {
            if (readiness.status === 'ready') observeReadyHomeRoute(homeIrohTransport);
            else observeProtectedHomeRefusal(readiness);
          }
          return readiness;
        },
        acquireWorkspaceSyncMachineIngress: async (input) => {
          const runtime = workspaceSyncRuntimeCustody.get();
          if (!runtime) throw new Error('Workspace sync runtime is not ready');
          return await runtime.acquireWorkspaceSyncMachineIngress(input);
        },
        directTransferRegistryHost,
        daemonServerWorkScheduler,
        publicProfileRefreshHandle,
        cancelConnectedServiceRuntimeAuthRecovery,
        checkRuntimeAuthUsageLimitRecovery,
        settleLostRuntimeAuthUsageLimitWait,
        ownsProtectedSessionUsageLimitRecovery,
        wakeRuntimeAuthRecoveryPresentation,
        retryTemporaryThrottleNow,
        cancelTemporaryThrottleRecovery,
        liveStreamCaptureRegistry,
        readActiveLiveStreamControlLease: (input) => simulatorInputLeaseManager.read(input),
        peerMediationObservabilityEmitter: peerMediationObservabilityRuntime.emitter,
        setDaemonServerWorkOnline: runtimeBootstrap.setDaemonServerWorkOnline,
        orphanedDeadDaemonSessions,
        retireSessionRunnerOwnedManagedServices,
        onMachineConnectionOnline: async () => {
          void pluginRuntimeOwner.recoverAccountCensusAfterConnect();
          recoverPluginDatabaseAllocations();
          if (machineResourcesPolicy?.read().status !== 'ready') {
            void machineResourcesPolicy?.reload().catch(error => logger.debug('[DAEMON RUN] Resources policy refresh failed', error));
          }
          await sessionMachineControlRecovery.reconcilePending();
          await refreshServerFeaturesAndBrowserRouteOwners();
          renewKeptWorkflowAccountsAtStart?.();
          renewKeptWorkflowAccountsAtStart = undefined;
          pluginRuntimeOwner.reportCurrentAvailability();
          await connectedServiceQuotaRuntime?.flushInBandQuotaPersistence(0);
          await flushProviderAccountUsagePersistence(0);
        },
        onHomeGovernanceChanged: refreshServerFeaturesAndBrowserRouteOwners,
        onAccountKeyReceived: accountKeyReplacement.onReceived,
        reconcileConnectedServicesProjection: reconcileConnectedServicesProjectionForPluginConsumers,
        subscribeConnectedAccountInvalidations:
          connectedAccountPurposeBindingRuntime.subscribeInvalidations,
        isShuttingDown: isDaemonQuiescing,
        admissionDrain,
        managedActivity: { activity: managedActivity, admissionDrain },
        openManagedProjectWorkspace,
        machineReboot: {
          nativeAdmission: machineNativeEffectAdmission,
          vitals: { host: () => machineVitals?.host() ?? null },
          readServiceFacts: async request => {
            const lease = pluginReloadController.tryAcquireRuntimeRegistry();
            if (!lease) return { coverage: 'unknown', services: [] };
            try { return await lease.registry.projectManagedServices.readMachineRebootServices(request); }
            finally { await lease.release(); }
          },
        },
        isPublicationQuiescing: admissionDrain.isPublicationQuiescing,
        readSpawnFailureLimits: () => machineVitals?.latest()?.limits,
        agentIsolation,
        ownerRemainder,
        readMachineEffectiveCores: () => machineVitals?.host()?.effectiveCores,
        getServerFeaturesSnapshot: () => serverFeaturesSnapshotStore.getSnapshot(),
        resolvePeerMediationTrustRoots,
        refreshServerFeaturesSnapshot,
        readLocalServiceInventorySnapshot: async () => localServiceInventoryRoutes?.getSnapshot() ?? null,
        localServiceSummary,
        onPublicVoiceModelPackRuntimeReady: bindStorageModels,
        ...(machineResourceSummary ? { machineResourceSummary } : {}),
        acquireServiceExportForward,
        async resolveServiceExport({ binding, signal }) {
          const homeId = managedPolicyHomeId;
          if (!homeId || !machineId) return null;
          const acquirePluginRuntimeRegistryLease = async () => {
            const lease = pluginReloadController.tryAcquireRuntimeRegistry();
            if (!lease) throw Object.assign(new Error('Service runtime is unavailable'), { code: 'service_unavailable' });
            return lease;
          };
          const host = { credentials, serverId: homeId, serverHttpBaseUrl: readDaemonHomeServerHttpBaseUrl(), machineId,
            readMachine: (id: string, options?: Readonly<{ signal?: AbortSignal }>) => api.getMachine(id, options),
            ensureServiceObservations: async (scope: import('@/plugins/runtime/invocation/services/environmentServiceRecovery').EnvironmentServiceRecoveryScope | undefined) => {
              if (!apiMachineForSessions) throw new Error('Machine service recovery is unavailable');
              await apiMachineForSessions.ensureEnvironmentServices(scope);
            },
            resolveRequesterIdentity: async () => ({ kind: 'unknown', reason: 'requester_authority_unavailable' } as const),
            acquirePluginRuntimeRegistryLease };
          // Deployment dependencies load on the first service-export binding (P03-CODE-COVERAGE).
          const [{ createDaemonDeploymentActionDeps }, { createOwnServerDeploymentRuntimeForHost }] = await Promise.all([
            import('@/deployments/createDaemonDeploymentActionDeps'),
            import('@/deployments/targets/ownServer/ownServerDeploymentHostRuntime'),
          ]);
          const dependencies = createDaemonDeploymentActionDeps({ ...host,
            runtime: createOwnServerDeploymentRuntimeForHost(host) });
          return await dependencies.resolveServiceExportBinding(binding, signal ?? homeTransportCancellation.signal);
        },
        acquireLocalServicePreviewApplication,
        resolveLocalServicePreviewApplication,
        resolveManagedPurposeBindingIntent:
          connectedAccountPurposeBindingRuntime.resolveBindingIntent,
        resolveManagedPurposeBindingIntentSelection:
          connectedAccountPurposeBindingRuntime.resolveBindingIntentSelection,
        observeConnectedAccountTargetAvailability:
          connectedAccountPurposeBindingRuntime.observeTargetAvailability,
        readConnectedPoolBrokerSelection: connectedAccountPurposeBindingRuntime.readBrokerSelection,
        teamCredentialShareAdmission,
        ...(externalActionAccountId ? { teamCredentialNativeSource: {
          controllerAccountId: externalActionAccountId,
          shareAdmission: teamCredentialShareAdmission,
          async readResource(resourceId: string, signal: AbortSignal) {
            if (isDaemonQuiescing() || homeTransportCancellation.signal.aborted) return null;
            const resource = await readTeamCredentialBrokerResource(api, resourceId, signal);
            if (!resource || isDaemonQuiescing() || homeTransportCancellation.signal.aborted) return null;
            return projectTeamCredentialNativeProviderSourceAuthority(resource, externalActionAccountId);
          },
        } } : {}),
        mcpServers: {
          readCredentials: async () => credentials,
          requestAuth: { materializationBaseDir: connectedServicesMaterializationBaseDir,
            registry: connectedAccountRequestAuthRegistry, getHttpPort: readConnectedAccountRequestAuthHttpPort },
          issueRequestAuth: issueMcpEventRequestAuth,
          connectEventServer: connectMcpEventServer,
          awaitEventSourcesReady: () => mcpEventSourcesReady,
        },
        createAgentCatalogObservation,
        connectedAccountProviderRequestAuth,
        connectedAccountUsage,
        listProviderConnectedAccountProfiles: connectedAccountPurposeBindingRuntime.listCoordinatorAccounts,
        onAutomationWorkerStarted: (worker: AutomationWorkerHandle) => {
          automationWorker = worker;
          automationActivity.notifyChanged();
        },
        ...(getWorkflowRuntime
          ? {
              isWorkflowFeatureEnabled: () => isWorkflowRuntimeEnabled(
                process.env,
                serverFeaturesSnapshotStore.getSnapshot(),
              ),
              createWorkflowRunCoordinatorForMachine: async (input) => {
                const selectedCredentials = input.runCredentials?.credentials ?? credentials;
                // getWorkflowRuntime is available only with a controller Account.
                const selectedAccountId = input.requesterWorkAttributionV1?.accountId ?? externalActionAccountId!;
                const machineOwnRuntime = input.runCredentials?.kind !== 'requester';
                const runtime = await getWorkflowRuntime(machineOwnRuntime && selectedCredentials === credentials ? undefined : {
                  credentials: selectedCredentials, accountId: selectedAccountId, serverId: requesterRuntimeServerId,
                  ...(machineOwnRuntime ? { machineOwnRuntime: true } : {}),
                });
                const installation = readInstallationIdentityIfExistsSync();
                const workflowServerIdentityId = resolveWorkflowHomeServerIdentityId();
                return runtime.createCoordinatorForMachine({ ...input, managedMachineAction: managedMachinePolicyAdapter, openManagedProjectWorkspace,
                  resolveRequesterFolder: async (work, signal) => {
                    const attribution = input.requesterWorkAttributionV1;
                    return attribution && workflowServerIdentityId ? await readRequesterWorkFolder({
                      bootstrap: { attribution, homeServerIdentityId: workflowServerIdentityId,
                        savedSecretOperationContext: input.savedSecretOperationContext ?? {} },
                    }, work, signal) : undefined;
                  },
                  postWorkflowMessage,
                  sessionStartup: input.sessionStartup ?? (async request => {
                    const client = apiMachineForSessions;
                    const stamp = input.requesterWorkAttributionV1;
                    const current = async () => Boolean(client && client === apiMachineForSessions
                      && !homeTransportCancellation.signal.aborted && !isDaemonQuiescing()
                      && stamp && stamp.accountId === selectedAccountId && stamp.machineId === input.machineId
                      && stamp.serverId === requesterRuntimeServerId && configuration.activeServerId === requesterRuntimeServerId
                      && stamp.installationId === readInstallationIdentityIfExistsSync()?.installationId);
                    if (!client || !stamp || !externalActionAccountId || !sameStoredCredentials(request.request.credentials, selectedCredentials) || !await current()) {
                      throw Object.assign(new Error('Workflow requester Session authority unavailable'), { code: 'project_requester_credentials_unavailable' });
                    }
                    // An encrypted guest's step Session starts as that guest's scoped Session: no sign-in or Account key goes with it.
                    const held = !request.retainedOperation && selectedCredentials.heldWorkflowRun && installation && request.actionAdmission
                      ? await (await import('./workflows/heldWorkflowSessionStart')).prepareHeldWorkflowSessionStart({
                        credentials: selectedCredentials, runId: selectedCredentials.heldWorkflowRun.runId, creationKey: request.creationKey,
                        workDepth: request.request.workDepth ?? 0, admission: request.actionAdmission, serverId: stamp.serverId,
                        serverIdentityId: resolveBoundHomeServerIdentityId() ?? '', serverHttpBaseUrl: readRequesterRuntimeServerHttpBaseUrl(),
                        machineId: input.machineId, installation, isCurrent: current,
                        isAcceptedStep: request.isAcceptedStep ?? (() => false),
                        ...(request.request.signal ? { signal: request.request.signal } : {}) }) : null;
                    const prepared = request.retainedOperation || held ? null : await prepareWorkflowSessionRequester({
                      credentials: request.request.credentials, attribution: stamp,
                      savedSecretOperationContext: input.savedSecretOperationContext,
                      boundary: { serverId: stamp.serverId, serverHttpBaseUrl: readRequesterRuntimeServerHttpBaseUrl(),
                        happyHomeDir: configuration.happyHomeDir, getObservedServerIdentityId: resolveBoundHomeServerIdentityId },
                      verifyMachineAdmissionCurrent: current,
                      ...(request.request.signal ? { signal: request.request.signal } : {}),
                    });
                    if (!request.retainedOperation && !prepared && !held) throw Object.assign(new Error('Workflow requester Session authority unavailable'), {
                      code: 'project_requester_credentials_unavailable',
                    });
                    const handler = createMachineSessionSpawnRpcHandler({ handlers: { spawnSession, stopSession },
                      serverId: stamp.serverId, awaitAgentSessionOpen });
                    let startedAsOwn = false;
                    return await runObservedWorkflowSessionStartup(held ? { ...request, actionAdmission: held.admission } : request, { serverId: stamp.serverId, machineId: input.machineId,
                      machineActionDirectTargetTransport: input.machineActionDirectTargetTransport,
                      readMachineMetadataSnapshot: () => client.getMachineMetadataSnapshot(),
                      managedMachineAction: managedMachinePolicyAdapter,
                      ...(installation ? { sessionCreationInstallation: installation } : {}),
                      observeExecution: observed => client.observeActionExecution({ ...observed, execute: async operation => {
                        try { return await observed.execute(operation); }
                        // The rest of the start still reads the prepared settings; no Session took them over.
                        finally { if (startedAsOwn) await prepared?.cleanupOnFailure().catch(error => logger.warn('[WORKFLOW] Could not release a started step', { error })); }
                      } }),
                      runActionOperation: input.runActionOperation,
                      rpcContext: prepared ? { requesterSessionBootstrap: prepared.admitted }
                        : held ? createRequesterAccountOperationContext({ machineId: input.machineId, custodianAccountId: externalActionAccountId,
                          installationIdentity: installation })(client, { authorization: held.authorization, isCurrent: current }) : {},
                      transport: operation => ({
                        spawn: async (spawnRequest, options) => {
                          if (held && await current()) return await spawnSession({ ...spawnRequest, ...options,
                            spawnActionContext: { ...options?.localActionContext, ...operation }, projectSetupOperation: operation });
                          if (!prepared || !await current()) throw new Error('project_requester_credentials_unavailable');
                          // The person's own step starts as their click does, so the prepared custody goes to no Session.
                          startedAsOwn = await startsOnInstalledSignIn(credentials, prepared.admitted);
                          return await handler(spawnRequest, { ...options, signal: operation.signal,
                            ...(startedAsOwn ? {} : { requesterSessionBootstrap: prepared.admitted }),
                            localActionContext: { ...options?.localActionContext, ...operation } });
                        },
                        resolveSpawnSessionByNonce: async (spawnNonce, options) => normalizeSpawnSessionNonceResolution(
                          await input.machineActionDirectTargetTransport.invoke(RPC_METHODS.DAEMON_SPAWN_SESSION_RESOLVE_BY_NONCE,
                            { spawnNonce }, options?.signal ? { signal: options.signal } : undefined)),
                      }),
                      observeOperation: async (operation, options) => await input.machineActionDirectTargetTransport.invoke(
                        ACTION_OPERATION_RPC_METHODS_V2.get, { operationId: operation.operationId,
                          ...(options.waitForTerminal ? { waitForTerminal: true } : {}),
                          ...(options.includeSetupReview ? { includeSetupReview: true } : {}) },
                        options.signal ? { signal: options.signal } : undefined),
                      cancelOperation: async operation => await input.machineActionDirectTargetTransport.invoke(
                        ACTION_OPERATION_RPC_METHODS_V1.cancel, { operationId: operation.operationId }),
                      cleanupOnFailure: async () => { await prepared?.cleanupOnFailure(); },
                    });
                  }),
                  ...(installation ? { installationIdentity: installation } : {}),
                  ...(workflowServerIdentityId ? { serverIdentityId: workflowServerIdentityId } : {}),
                  sessionActionRpcTransport: async request => {
                    if (!apiMachineForSessions) throw new Error('machine_socket_unavailable');
                    return await apiMachineForSessions.callSessionActionRpc(request);
                  } });
              },
              createWorkflowRecoveryForMachine: async (input) => {
                const runtime = await getWorkflowRuntime(input.requesterCredentials && input.requesterWorkAttributionV1 ? {
                  credentials: input.requesterCredentials, accountId: input.requesterWorkAttributionV1.accountId,
                  serverId: requesterRuntimeServerId,
                } : undefined);
                const workflowServerIdentityId = resolveWorkflowHomeServerIdentityId();
                const installation = readInstallationIdentityIfExistsSync();
                return runtime.createRecoveryForMachine({ ...input,
                  ...(installation ? { installationIdentity: installation } : {}),
                  ...(workflowServerIdentityId ? { serverIdentityId: workflowServerIdentityId } : {}),
                  postWorkflowMessage });
              },
            }
          : {}),
        prepareApiMachineForSessions:
          machineRpcRouteAttachments.prepareApiMachineForSessions,
        persistedTakeoverAdmissionWaiter,
        attachPersistedTakeoverAdmissionOwner,
        ...(externalActionIngressOwner
          ? { externalActionIngressOwner }
          : {}),
      }),
      onMachineSyncRuntime: async (machineSyncRuntime) => {
        cancelInactiveSessionUsageLimitRecoveryAfterExplicitStop =
          machineSyncRuntime.cancelInactiveSessionUsageLimitRecoveryAfterExplicitStop;
        recoverWaitingSessionStart = machineSyncRuntime.recoverWaitingSessionStart;
        // Without a change the connection was away, and what it missed may be about this computer.
        machineSyncRuntime.apiMachine?.onManagedMachinePolicyInvalidated(change => {
          if (!change || change.kind !== 'currentness' && change.machineIds?.includes(machineId)) void endRunnersWithoutTheirSignIn(async () => {
            const target = machineResourceTarget();
            const readAccess = externalActionAccountId ? createDaemonAccountServerActions().machineAccessAction : undefined;
            return target && readAccess ? readAccountIdsWithFullMachineAccess(await readAccess({ actionId: 'machines.access.grants.list',
              input: { serverId: target.serverId, machineId: target.machineId, includeAccessClass: true },
              context: { surface: 'cli', serverId: target.serverId }, signal: homeTransportCancellation.signal }), target) : new Set();
          });
        });
        let didCompleteMachineSyncStartup = false;
        let machineSyncStartupInFlight: Promise<void> | null = null;
        const completeMachineSyncStartup = async (): Promise<void> => {
          if (admissionDrain.isPublicationQuiescing() || didCompleteMachineSyncStartup) return;
          if (machineSyncStartupInFlight) {
            try {
              await machineSyncStartupInFlight;
            } catch {
              // The original caller owns the failure. A concurrent resume retries
              // only while this daemon is still current and no completed result exists.
            }
            if (!admissionDrain.isPublicationQuiescing() && !didCompleteMachineSyncStartup) {
              await completeMachineSyncStartup();
            }
            return;
          }

          const operation = (async () => {
            if (machineSyncRuntime.apiMachine) {
              const mutationCustody = machineSyncRuntime.daemonSessionMutationCustody;
              if (!mutationCustody) {
                throw new Error('Daemon session mutation custody is unavailable during journal recovery');
              }
              const recovery = await machineSyncRuntime.apiMachine.recoverDaemonTerminalSessionMutationJournals({
                bindUsageLimitRecoveryJournals: (sessionIds) =>
                  mutationCustody.bindRecoveredJournals(sessionIds),
                isShuttingDown: admissionDrain.isPublicationQuiescing,
              });
              if (admissionDrain.isPublicationQuiescing()) return;

              if (recovery.retainedSessionIds.length > 0) {
                logger.warn('[DAEMON RUN] Retained daemon mutation journals without a resolvable session binding', {
                  sessionIds: recovery.retainedSessionIds,
                });
              }
            }
            didCompleteMachineSyncStartup = true;
          })();
          machineSyncStartupInFlight = operation;
          try {
            await operation;
          } finally {
            if (machineSyncStartupInFlight === operation) {
              machineSyncStartupInFlight = null;
            }
          }
        };
        // The canonical stop lifecycle serializes this with public Stop/Resume. Home has to confirm each end
        // before a waiting message can start the next runner, so this needs the attached Machine client.
        const retireRestartedSessions = async (): Promise<void> => {
          if (!machineSyncRuntime.apiMachine) return;
          const restartRetirementResults =
            await reconcileAgentRuntimeRestartDisposition({
              trackedSessions: trackedSessionsByKey.values(),
              retireSession: async sessionId => {
                const tracked = findTrackedSessionByHappySessionId(trackedSessionsByKey.values(), sessionId);
                return tracked ? await stopRestartedSession(sessionId, tracked) : { status: 'not_found' };
              },
              isShuttingDown: admissionDrain.isPublicationQuiescing,
            });
          for (const { sessionId, result } of restartRetirementResults) {
            if (
              result.status !== 'stopped'
              && result.status !== 'not_found'
            ) {
              logger.warn(
                '[DAEMON RUN] Reattached Agent runtime remains fenced after incomplete startup retirement',
                {
                  sessionId,
                  result,
                },
              );
            }
          }
        };
        const resumeMachineSyncStartup = async (): Promise<void> => {
          await completeMachineSyncStartup();
          await retireRestartedSessions();
        };
        const previousResumeQuiescedMachineSyncStartup = resumeQuiescedMachineSyncStartup;
        resumeQuiescedMachineSyncStartup = resumeMachineSyncStartup;
        try {
          await completeMachineSyncStartup();
        } catch (error) {
          // This continuation must be present while a lock handoff interrupts
          // recovery, but a rejected attempt must not remain resumable after
          // its registration owner retires it.
          if (resumeQuiescedMachineSyncStartup === resumeMachineSyncStartup) {
            resumeQuiescedMachineSyncStartup = previousResumeQuiescedMachineSyncStartup;
          }
          throw error;
        }

        const attemptedApiMachine = machineSyncRuntime.apiMachine;
        const attemptedApiMachineForSessions = machineSyncRuntime.apiMachineForSessions;
        const attemptedRefreshMachinePeerMediationEndpointPublication =
          machineSyncRuntime.refreshPeerMediationEndpointPublication ?? null;
        const attemptedProviderOperationsProducer =
          machineSyncRuntime.providerOperationsProducer;
        const attemptedExternalSessionPluginAdmissionOwner =
          machineSyncRuntime.externalSessionPluginAdmissionOwner ?? null;
        const attemptedExternalSessionHostActionExecutor =
          machineSyncRuntime.externalSessionHostActionExecutor ?? null;
        const attemptedSessionSpawnDirectTargetTransport =
          machineSyncRuntime.sessionSpawnDirectTargetTransport ?? null;
        let attemptedManagedMachinePolicyRuntime: ReturnType<typeof createDaemonManagedMachinePolicyRuntime> | null = null;
        try {
          await managedMachinePolicyRuntime?.stop();
          managedMachinePolicyRuntime = null;
          apiMachine = attemptedApiMachine;
          void projectWorkerAdmission?.notifyChanged();
          attemptedApiMachine?.onConnectionStateChange(state => {
            if (state.phase !== 'online' || homeTransportCancellation.signal.aborted) return;
            void runtimeBootstrap.quotaAutomationStatus.then(async status => {
              if (apiMachine !== attemptedApiMachine || homeTransportCancellation.signal.aborted) return;
              await attemptedApiMachine.updateDaemonState(current => {
                const state = current ?? { status: 'running' };
                if (status) return { ...state, quotaAutomation: status };
                const { quotaAutomation: _previous, ...rest } = state;
                return rest;
              });
            }).catch(error => logger.warn('[DAEMON RUN] Quota automation status publication failed', error));
            const target = machineResourceTarget();
            const serverId = resolveBoundHomeServerIdentityId();
            if (!target || !serverId) return;
            if (storageRoutes) void storageRoutes.getService(target)
              .then(async service => (await service.localHistory?.())?.refreshKeptNotices())
              .catch(() => logger.debug('[localHistory] kept-session startup refresh unavailable'));
            const pressure = machineVitalsHistory.alertTransitions().map(transition => ({ kind: 'pressure' as const,
              serverId, machineId: target.machineId, episode: transition.episode, since: transition.since }));
            void attemptedApiMachine.replayMachineResourceOutcomes(pressure)
              .catch(error => logger.warn('[DAEMON RUN] Machine outcome replay failed', error));
          });
          await machineResourcesPolicy?.reload();
          await machineRoles?.reload();
          if (homeTransportReplacementPending && attemptedApiMachine) {
            homeTransportReplacementPending = !attemptedApiMachine.requestServerTransportReconnect();
          }
          apiMachineForSessions = attemptedApiMachineForSessions;
          agentIsolationReadiness.notifyChanged();
          machineRpcRouteAttachments.attachApiMachineForSessions(apiMachineForSessions);
          await retireRestartedSessions();
          workspaceSyncRuntimeCustody.get()?.start();
          attemptedApiMachineForSessions?.registerDeploymentChildRoutes(daemonWorkSignal, managedMachinePolicyAdapter.snapshotAdmitted);
          machineActivity.notifyChanged();
          syncActivity.notifyChanged();
          sessionLiveWorkProducer.notifyChanged();
          // Recovery must not hold provider readiness behind an unrelated Session.
          void sessionMachineControlRecovery.reconcilePending();
          providerOperationsProducer = attemptedProviderOperationsProducer;
          externalSessionPluginAdmissionOwner =
            attemptedExternalSessionPluginAdmissionOwner;
          externalSessionHostActionExecutor =
            attemptedExternalSessionHostActionExecutor;
          sessionSpawnDirectTargetTransport =
            attemptedSessionSpawnDirectTargetTransport;
          resolveMachineProviderBindingSettled();
          // Direct-material preparation is woken by the relevant AccountChange
          // (grant, recipient, Team and connected-service changes) and by every
          // reconnect, whose census reconstructs missing work (teams-lane-10 06 §11).
          teamCredentialDirectMaterialAccountChangeCleanup?.();
          if (attemptedApiMachine) {
            // Drop the kept share record before direct delivery acts on the same change.
            const stopShareChanges = subscribeTeamCredentialShareChanges(attemptedApiMachine, teamCredentialShareAdmission);
            const stopDirectChanges = subscribeTeamCredentialDirectMaterialAccountChanges(
              attemptedApiMachine,
              wakeReason => reconcileTeamCredentialDirectMaterialAfterSourceChange(wakeReason),
            );
            teamCredentialDirectMaterialAccountChangeCleanup = () => { stopShareChanges(); stopDirectChanges(); };
          } else teamCredentialDirectMaterialAccountChangeCleanup = null;
          if (attemptedApiMachineForSessions) {
            attemptedApiMachineForSessions.registerManagedFiniteWake({
              readCurrent: readCurrentManagedMachinePolicy,
              executePolicy: managedMachinePolicyAdapter.executePolicy,
              observePolicy: managedMachinePolicyAdapter.observePolicy,
            });
            attemptedApiMachineForSessions.registerManagedRepositoryPresence({
              machineId,
              openTarget: managedMachinePolicyAdapter.openRepositoryPresenceTarget,
            });
            attemptedManagedMachinePolicyRuntime = createDaemonManagedMachinePolicyRuntime({
              apiMachine: attemptedApiMachineForSessions,
              executorMachineId: machineId,
              isAvailable: () => readCurrentManagedPolicyController() !== null,
              loadMachine: (id, signal) => runWithServerHttpBaseUrl(readManagedPolicyServerHttpBaseUrl(),
                () => api.getMachine(id, { signal })),
              readCensus: (signal, managedIds) => readCurrentManagedMachinePolicies(signal,
                managedIds?.length === 1 ? { managedId: managedIds[0] } : { managedIds }),
              executePolicy: managedMachinePolicyAdapter.executePolicy,
              acquirePresetForRun: managedMachinePolicyAdapter.acquirePresetForRun,
              onUnavailable: error => logger.debug('[DAEMON RUN] Managed policy execution unavailable', error),
              reconcileObservation: managedMachinePolicyAdapter.reconcileObservation,
              reconcileNativeCredentials: managedMachinePolicyAdapter.reconcileNativeCredentials,
              supportsNativeLifetimeRenewal: managedMachinePolicyAdapter.supportsNativeLifetimeRenewal,
            });
            managedMachinePolicyRuntime = attemptedManagedMachinePolicyRuntime;
          }
          automationWorker = machineSyncRuntime.automationWorker;
          roleActivations = machineSyncRuntime.roleActivations;
          daemonConnectivityCoordinator = machineSyncRuntime.daemonConnectivityCoordinator;
          machineConnectionStateCleanup = machineSyncRuntime.machineConnectionStateCleanup;
          stopProviderAccountSettings = machineSyncRuntime.stopProviderAccountSettings ?? null;
          stopPeerMediationLoopbackServer = machineSyncRuntime.stopPeerMediationLoopbackServer;
          stopMachineIrohAcceptor = machineSyncRuntime.stopMachineIrohAcceptor;
          refreshMachinePeerMediationEndpointPublication =
            attemptedRefreshMachinePeerMediationEndpointPublication;
          resumeQuiescedMachineConnectionPublications =
            machineSyncRuntime.resumeMachineConnectionPublications;
          // Restored targets subscribe through the bound Machine transport and use its provider authority.
          void restoreReattachedSessionTargetRelays();
          void settleDaemonOptionalCapability(
            'connected_service_reconcile',
            reconcileReattachedConnectedServiceCredentialProjection(),
            reportOptionalCapabilityUnavailable,
          );
          await pluginRuntimeInitialization;
          if (homeTransportCancellation.signal.aborted) return;
          publishPluginMachineRoles();
          if (!pluginWebhookWorker) {
            const installationIdentity = await readOrCreateInstallationIdentity();
            pluginWebhookWorker = startPluginWebhookDaemonWorkerV1({
              credentials,
              machineId: () => machineId,
              machineInstallationId: installationIdentity.installationId,
              enabled: () => {
                const snapshot = serverFeaturesSnapshotStore.getSnapshot();
                return snapshot?.status === 'ready'
                  ? readServerEnabledBit(snapshot.features, 'plugins.webhooks') === true
                  : false;
              },
              logger,
            });
          }
          pluginWebhookWakeCleanup?.();
          pluginWebhookWakeCleanup = attemptedApiMachine
            ? attachPluginWebhookDaemonWakeV1({
                apiMachine: attemptedApiMachine,
                getWorker: () => pluginWebhookWorker,
              })
            : null;
        } catch (error) {
          await attemptedManagedMachinePolicyRuntime?.stop();
          if (managedMachinePolicyRuntime === attemptedManagedMachinePolicyRuntime) managedMachinePolicyRuntime = null;
          if (apiMachine === attemptedApiMachine) apiMachine = null;
          if (
            refreshMachinePeerMediationEndpointPublication
            === attemptedRefreshMachinePeerMediationEndpointPublication
          ) {
            refreshMachinePeerMediationEndpointPublication = null;
          }
          if (apiMachineForSessions === attemptedApiMachineForSessions) {
            apiMachineForSessions = null;
            machineActivity.notifyChanged();
          }
          if (providerOperationsProducer === attemptedProviderOperationsProducer) {
            providerOperationsProducer = null;
          }
          if (
            externalSessionPluginAdmissionOwner
            === attemptedExternalSessionPluginAdmissionOwner
          ) {
            externalSessionPluginAdmissionOwner = null;
          }
          if (
            externalSessionHostActionExecutor
            === attemptedExternalSessionHostActionExecutor
          ) {
            externalSessionHostActionExecutor = null;
          }
          if (
            sessionSpawnDirectTargetTransport
            === attemptedSessionSpawnDirectTargetTransport
          ) {
            sessionSpawnDirectTargetTransport = null;
          }
          throw error;
        }
      },
      filesystemAccessPolicy,
      takeoverRequested,
      preferredHost,
      connectedServiceRefreshLoopHandle,
      connectedServiceQuotasLoopHandle,
    });
    resumeQuiescedMachineRegistration = () => {
      machineRegistrationRuntime?.resume();
    };
    // Startup reconciliation has populated the existing tracked census.
    // Reattached Sessions may still hold the previous daemon's catalog.
    publishSessionPluginCatalogInvalidation(pluginRegistryProjectionInvalidation.readRevision());

    const maintenanceInstallation = readInstallationIdentityIfExistsSync();
    const machineMaintenance = createMachineMaintenance({
      getMachine: () => apiMachineForSessions, target: machineResourceTarget, homeId: resolveBoundHomeServerIdentityId,
      installation: maintenanceInstallation, ownerRemainder, inventory: managedActivity,
      bootedAt: () => machineVitals?.host()?.bootedAt,
      reboot: async request => apiMachineForSessions?.executeMachineRebootAction(request),
      happier: {
        readFacts: readCliUpdateFactsForThisCli,
        refreshFacts: () => maybeRefreshCliUpdateCacheInBackground({ homeDir: configuration.happyHomeDir,
          cliRootDir: projectPath(), env: process.env, publicReleaseRing: configuration.publicReleaseRing }),
        startUpdate: () => runRemoteCliUpdateTask(async request => ({ supported: true, response: await systemTasksCapability.invoke!(request) })),
      },
      notifyUpdateFailed: failure => {
        const opened = apiMachineForSessions?.getMachineMetadataSnapshot();
        const metadata = opened?.status === 'ready' ? opened.metadata : null;
        return guardNotifications.notifyUpdateFailed({ ...failure, computerName: metadata?.displayName ?? metadata?.host ?? hostname() });
      },
      signal: homeTransportCancellation.signal,
    });

    // Observes runners whose exit the daemon cannot see and restarts onto a newer installed CLI.
    const restartOnStaleVersionAndHeartbeat = startDaemonHeartbeatLoop({
      trackedSessionsByKey,
      ...(process.platform === 'linux' ? {
        allocatorMaintenance: { activity: managedActivity, trim: trimCliProcessAllocator },
      } : {}),
      spawnResourceCleanupByKey,
      sessionAttachCleanupByKey,
      getApiMachineForSessions: () => apiMachineForSessions,
      onChildExited,
      onTrackedSessionHealthy,
      releaseExitedForegroundOwners,
      observePlatformFacts: storageVitals.refreshDemanded,
      runMachineMaintenance: machineMaintenance.tick,
      retireEndedRunnerOwnedState,
      fileState,
      currentCliVersion: configuration.currentCliVersion,
      isShuttingDown: admissionDrain.isPublicationQuiescing,
      renewCredentials: async () => {
        const renewed = await renewStoredCredentialsForActiveHome();
        givesWayForAccountKey = renewed !== null && accountKeyUseChangedAfterStart(credentials, renewed);
        return renewed !== null && (renewed.token !== credentials.token || givesWayForAccountKey);
      },
      isSessionStarting: () => sessionLaunchActivity.hasInFlightRequests()
        || (apiMachineForSessions?.getActiveRpcHandlerExecutions() ?? []).some(({ method }) =>
          method === RPC_METHODS.SPAWN_HAPPY_SESSION || method === RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE),
      onReplacementCheckReady: check => {
        replaceDaemonIfDue = check;
        sessionLaunchActivity.subscribeChanges(accountKeyReplacement.follow);
      },
      requestSelfRestart: async (selfRestartParams) =>
        await accountKeyReplacement.restart(() => requestDaemonSelfRestartWithLockHandoff({
          getCurrentDaemonLockHandle: () => daemonLockHandle,
          setCurrentDaemonLockHandle: (lockHandle) => {
            daemonLockHandle = lockHandle;
          },
          quiesceBeforeLockRelease: quiescePluginChangesForLockHandoff,
          releaseDaemonLock,
          acquireDaemonLock: () => acquireDaemonLock(5, 200),
          requestShutdown,
          selfRestartParams: {
            ...selfRestartParams,
            accountKeyReceived: givesWayForAccountKey,
            onReplacementConfirmed: releaseSessionStartsToSuccessor,
            retireOwnedRuntimeBeforeExit: retireRuntimeForSelfRestartHandover,
            ...withMachineConnectionHandover(),
          },
        })),
    });

    logger.debug('[DAEMON RUN] Daemon started successfully, waiting for shutdown request');

    // Reattach and restart dependencies are ready. The pass contains and logs its failures.
    void restartStaleSessionRunnersAfterDaemonStart();

    // The host is optional after-ready work. Machine metadata and the
    // existing memory sampler own its policy and allocation facts.
    const hasSessionHostHeadroom = () => {
      const policy = machineResourcesPolicy?.read();
      const memory = machineVitals?.latest()?.memory;
      if (policy?.status !== 'ready' || policy.policy.monitoring.mode !== 'always'
        || machineVitals?.state().state !== 'reporting' || !memory?.reported || memory.totalBytes <= 0) return false;
      return !isGuardMemoryScarce({
        totalBytes: memory.totalBytes,
        availableBytes: memory.availableBytes - WARM_SESSION_HOST_IDLE_RSS_BYTES,
      });
    };
    let warmHostMode: boolean | null = false;
    let warmHostHeadroom = false;
    const updateSessionHostWarmth = () => {
      const snapshot = machineResourcesPolicy?.read();
      const mode = snapshot?.status === 'ready' ? snapshot.policy.processes.warmSessionHost ?? null : false;
      const headroom = mode === null && hasSessionHostHeadroom();
      const shouldReconcile = mode !== warmHostMode || (headroom && !warmHostHeadroom);
      warmHostMode = mode;
      warmHostHeadroom = headroom;
      if (shouldReconcile) void setSessionHostIdleWarmth(mode !== false, mode === true ? () => true : hasSessionHostHeadroom);
    };
    if (!daemonWorkSignal.aborted && machineResourcesPolicy) {
      const releaseSessionHostWarmth = machineResourcesPolicy.subscribeKey('processes', updateSessionHostWarmth);
      const releaseMonitoringWarmth = machineResourcesPolicy.subscribeKey('monitoring', updateSessionHostWarmth);
      const releaseWarmthMemorySample = machineVitals?.subscribeLive(updateSessionHostWarmth);
      daemonWorkSignal.addEventListener('abort', () => {
        releaseSessionHostWarmth();
        releaseMonitoringWarmth();
        releaseWarmthMemorySample?.();
      }, { once: true });
      updateSessionHostWarmth();
    }

    // Wait for shutdown request
    const shutdownRequest = await resolvesWhenShutdownRequested;
    const cleanupAndShutdown = createDaemonCleanupAndShutdown({
      stopKeepAwake: async () => { await daemonGuard?.stop(); daemonGuard = null; await daemonKeepAwake?.stop(); daemonKeepAwake = null; },
      markShutdownInitiated: () => {
        admissionDrain.beginShutdown();
      },
      processEnv: process.env,
      resolvePositiveIntEnv,
      restartOnStaleVersionAndHeartbeat,
      connectedServiceRefreshLoopHandle,
      connectedServiceQuotasLoopHandle,
      beforeShutdown: async () => {
        try {
          await beforeShutdown();
        } finally {
          await machineBootstrapRuntime?.stopInferenceWorker();
        }
      },
      publicProfileRefreshHandle,
      apiMachine,
      closeDaemonMutationCustody: async () => {
        connectedAccountDaemonRuntime.dispose();
        await daemonSessionMutationCustody.close();
      },
      machineConnectionStateCleanup,
      automationWorker,
      roleActivations,
      trackedSessionCount: trackedSessionsByKey.size,
      stopDirectPeerServer: async () => {
        await cleanupDaemonHomeMachineWorkspace({
          stopWorkspaceSync: stopWorkspaceSyncRuntime,
          stopMachineAcceptor: stopMachineIrohAcceptor,
          stopPeerMediation: stopPeerMediationLoopbackServer,
          stopDirectPeer: stopDirectPeerServer,
          releaseHomeTransport: async () => await homeIrohTransport?.release(),
          shutdownMachineIroh: async () => await machineIrohRuntime?.shutdown(),
          cleanupFailedIrohStartup: async () => await preparedIrohState.failedStartupCleanup?.(),
        });
      },
      stopTailscaleTransferServeLifecycle,
      stopSshTunnelsOnShutdown: sshTunnelSupervisor.stopAllTunnels,
      stopControlServer,
      daemonStateOwner: fileState,
      daemonLockHandle,
      releaseDaemonLock,
    });
    await cleanupAndShutdown(shutdownRequest.source, shutdownRequest.errorMessage);
    releaseMachineAdmissionTransport();
  } catch (error) {
    stopObservingDependencies();
    homeTransportCancellation.abort();
    await approvalRecovery;
    await stopTailscaleTransferServeLifecycle?.().catch(stopError =>
      logger.warn('[DAEMON RUN] Tailscale transfer retirement failed during startup cleanup', stopError));
    await shutdownProviderAccountSettings();
    await publicProfileRefreshHandle?.stop().catch(stopError =>
      logger.debug('[DAEMON RUN] Public-profile refresh drain failed during startup cleanup', stopError));
    storageRoutes?.dispose();
    storageRoutes = null;
    await daemonGuard?.stop().catch(stopError => logger.warn('[DAEMON RUN] Guard shutdown failed', stopError));
    daemonGuard = null;
    await daemonKeepAwake?.stop().catch(stopError => logger.warn('[keep awake] Shutdown failed', stopError));
    daemonKeepAwake = null;
    processLeftBehindPass?.dispose();
    processLeftBehindPass = null;
    machineProcessesView?.dispose();
    machineProcessesView = null;
    await machineVitalsAlerts?.stop().catch(stopError => logger.warn('[DAEMON RUN] Machine vitals alert shutdown failed', stopError));
    machineVitalsAlerts = null;
    machineResourceSummary?.stop();
    machineResourceSummary = null;
    machineResourcesPolicy?.stop();
    machineResourcesPolicy = null;
    machineRoles?.stop();
    machineRoles = null;
    releaseMachineRoleAdmission?.();
    releaseMachineRoleAdmission = null;
    await disposePluginRuntimeRegistry().catch(stopError =>
      logger.warn('[DAEMON RUN] Plugin runtime retirement failed during startup cleanup', stopError));
    await machineVitals?.stop().catch((stopError) => {
      logger.debug('[DAEMON RUN] Machine vitals cleanup failed during shutdown', stopError);
    });
    machineVitals = null;
    await getDaemonAgentInstallJobOwner().shutdown().catch(() => {
      logger.debug('[DAEMON RUN] Agent installer process cleanup could not be verified during shutdown');
    });
    await cleanupDaemonHomeMachineWorkspace({
      stopWorkspaceSync: stopWorkspaceSyncRuntime,
      stopMachineAcceptor: stopMachineIrohAcceptor,
      stopPeerMediation: async () => undefined,
      stopDirectPeer: async () => undefined,
      releaseHomeTransport: async () => await (homeIrohTransport ?? preparedIrohState.home)?.release(),
      shutdownMachineIroh: async () => await (machineIrohRuntime ?? preparedIrohState.machine)?.shutdown(),
      cleanupFailedIrohStartup: async () => await preparedIrohState.failedStartupCleanup?.(),
    }).catch(() => undefined);
    try {
      await releaseDaemonOwnershipAfterFatal({
        daemonLockHandle,
        daemonStateOwner,
      });
    } catch {
      // ignore
    }
    if (error instanceof DaemonOwnershipConflictError) {
      process.exit(resolveDaemonOwnershipConflictExitCode(startupSource));
    }
    if (error === homeTransportCancellation.signal.reason) {
      const shutdownRequest = await resolvesWhenShutdownRequested;
      logger.debug('[DAEMON RUN] Startup interrupted; owned preparation and daemon ownership released', {
        source: shutdownRequest.source,
      });
      logger.flushSync();
      process.exit(shutdownRequest.source === 'exception' ? 1 : 0);
      return;
    }
    // IMPORTANT: Do not log raw Axios errors here; they can contain bearer tokens.
    logger.error('[DAEMON RUN][FATAL] Failed somewhere unexpectedly - exiting with code 1', serializeAxiosErrorForLog(error));
    logger.flushSync();
    process.exit(1);
  } finally {
    stopFreezeWatch();
  }
}
