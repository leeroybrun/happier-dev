import { createRequesterLaunchCatalogDemand } from '../agentRuntime/requesterLaunchCatalogs';
import { readWebLatencyTracePoint } from '../externalActions/webLatencyTrace';
import { describeProtectedSessionHostAccountCurrentness } from '@/session/transport/rpc/localSessionRpcChannel';
import { observeTransitionTargetSpawn } from '@/session/agentTransition/failedFirstLaunch';
import { randomUUID } from 'node:crypto';
import { projectSessionCommandSecretCustody } from '@/daemon/sessions/sessionSecretRequests';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { resolveSpawnTerminalPresentationHost } from '@/daemon/platform/windows/windowsSessionConsoleMode';
import type { OpenProjectInputV1 } from '@happier-dev/protocol/projects/openProjectV1';
import { isManagedWorkspaceRefV2 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { SESSION_PROJECT_FILES_OPEN_CHILDREN_V1 } from '@happier-dev/protocol/sessions/creation/sessionProjectFilesOpenV1';
import { parseActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { projectSessionRuntimeFailureCause, readSessionRuntimeFailureCause } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { invokeReviewedProjectOpen } from '@/workspaces/activation/invokeReviewedProjectOpen';
import { createMemberAgentCliLaunchContext } from '@/plugins/runtime/exec/system/tools/agentCliBinding';
import { NativeSessionDirectoryResultSchema } from '@/rpc/handlers/fileSystem/sessionDirectoryEffect';
import { prepareAdmittedScmEffect } from '@/workspaces/activation/workspaceEffect';
import { deriveScmHostingProviderConnectedAccountPurposeAuthorization } from '@/daemon/connectedServices/purposeBindings/deriveRegistryConnectedAccountPurposeAuthorizations';
import type { PersistedTakeoverAdmissionWaiter } from '../spawn/persistedTakeoverAdmission';
import { configuration } from '@/configuration';
import { resolveDefaultScmBackendRegistry } from '@/scm/scmBackendCatalog';
import { prepareManagedSessionProjectFilesSeed, prepareManagedSessionProjectFilesSync } from './prepareManagedSessionProjectFilesSync';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { measureSessionLaunchPhase } from '@/session/creation/sessionLaunchTiming';
import { admitControllerSessionWorkspace, deliverSessionTargetLaunch, observeSessionTargetRunnerExit, prepareSessionTargetPlacement, projectSessionTargetLaunchFailure, type OpenManagedSessionTarget } from '@/daemon/spawn/prepareSessionTargetPlacement';
import { invalidateVerifiedAgentIsolationMemberReadiness } from '@/daemon/agentIsolation/ensureAgentIsolationMember';
import { SESSION_TARGET_PLACEMENT_ENV_KEY, type SessionTargetPlacement } from '@/subprocess/supervision/sessionTargetRelay';
import { registerManagedWorkspaceTarget, registerSessionTargetWorkspace } from '@/daemon/sessions/sessionTargetWorkspaces';
import { resolveControllerWorkspaceToolPolicy } from '@/daemon/agentRuntime/sessionWorkspaceFileActions';
import { isCloudRuntimeDescriptor } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor-compat';
import { readAgentPrimaryRuntime } from '@/plugins/projection/registry/agentContributionDefinition';
import { persistSessionProjectFilesOrigin, retainImplicitManagedProjectFilesOrigin,
    retainManagedGitCheckoutWorkspace, persistSessionManagedGitCheckout, persistSessionPlacementCheckout, persistSessionPlacementEnded } from '@/daemon/sessions/sessionProjectFilesOrigin';
import { retainPresetRoleOnResume } from '@/daemon/sessions/retainPresetRoleOnResume';
import { readScmHostingRepositoryIdentity } from '@happier-dev/protocol/scm/hostingRepositoryIdentity';
import type { SessionProjectFilesOriginV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import type { WorkspaceManifest } from '@happier-dev/protocol/workspaces/manifestSchema';
import type { SpawnFailureLimitsReader } from '@/processes/spawnFailure/classifySpawnFailure';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { isSessionModelRefSourceBound } from '@happier-dev/protocol/providers/selection/v2';
import type {
    ConnectedServiceBindingsV2,
    QualifiedConnectedAccountPurposeBindingV1,
    QualifiedConnectedAccountPurposeV1,
} from '@happier-dev/protocol';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { createAccountServerActionDeps } from '@/api/accountServerActionDeps';
import {
    SessionTeamCredentialLaunchUnavailableError, type NormalizedSessionTeamCredentialLaunch } from '@/session/services/sessionTeamCredentialLaunch';
import type { TeamCredentialLaunchFailureCode, TeamCredentialLaunchFailurePhase } from '@/session/services/sessionTeamCredentialLaunchError';
import { prepareSessionTeamCredentialLaunch } from './prepareSessionTeamCredentialLaunch';
import { preparePoolTeamCredentialLaunch, readPoolActiveTeamCredential } from '@/session/services/poolTeamCredentialLaunch';
import { isSessionPoolTeamAccountCurrent, writeSessionPoolTeamAccount } from '../sessions/writeSessionPoolTeamAccount';
import { validateEnvVarRecordStrict } from '@/terminal/runtime/envVarSanitization';
import { resolveTerminalRequestFromSpawnOptions } from '@/terminal/runtime/terminalConfig';
import { createDefaultTerminalHostAdapterInventory } from '@/integrations/terminal/host/defaultAdapters';
import { resolveTerminalHost, resolveTerminalHostPlacementRefusal } from '@/integrations/terminal/host/resolveTerminalHost';
import { prepareHerdrTerminalContext } from '@/terminal/runtime/prepareHerdrTerminalContext';
import { openRequesterAccountSettings, readSessionRequesterPluginSettingsSource } from '../sessionEncryption/requesterPluginSettings';
import { resolveDaemonSessionTerminalPresentation } from '../sessions/resolveTrackedSessionTerminalPresentation';
import { resolveTerminalHostUnavailableSpawnErrorDetail } from '@/integrations/terminal/host/errors';
import { admitHerdrCore } from '@/integrations/herdrCore/adapter';
import { resolveHerdrCoreSocketPath } from '@/integrations/herdrCore/endpoint';
import { buildScopedProcessEnv } from '@/utils/processEnv/buildScopedProcessEnv';
import { resolveBackendExecutionSurfaces } from '@/agent/runtime/registry/engineRegistry';
import { logger } from '@/ui/logger';
import { resolveConcreteBackendTargetRefV2 } from '@/session/backendTargets/resolveConcreteBackendTargetRefs';
import type { CatalogAgentId } from '@/agent/catalog/ids';
import {
    findCatalogEntry,
    isLegacyServiceKeyedCompatibilityCatalogAgent,
} from '@/agent/catalog/registry';

import type {
    DaemonSpawnStartupReadinessFailure,
    TrackedSession,
} from '../types';
import type {
    SpawnSessionOptions,
    SpawnSessionResult,
} from '@/session/shared/spawnSessionContract';
import {
    SPAWN_SESSION_ERROR_CODES,
    projectSpawnValidationFailure,
    projectWorkspaceSpawnFailure,
    projectDaemonSpawnUnavailable,
    projectSessionRunnerLaunchAdmissionFailure,
} from '@/session/shared/spawnSessionContract';
import { resolveSpawnBackendIdentity } from '../spawn/resolveSpawnBackendIdentity';
import { projectAccountPluginCensusLaunchError, withAccountPluginProjectScopes } from '@/plugins/projection/registry/builtIn/enablement';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { HAPPIER_CONNECTED_SERVICE_ACCESS_ENDS_AT_MS_ENV_KEY } from '../connectedServices/connectedServiceChildEnvironment';
import { createSessionGrantConnectedAccounts, type SessionGrantConnectedAccounts } from '../connectedServices/sessionGrants/sessionGrantConnectedAccounts';
import type { LentConnectedAccounts } from '../connectedServices/sessionGrants/lentConnectedAccounts';
import { createSuppliedConnectedAccountSelection } from '../connectedServices/sessionGrants/suppliedConnectedAccountSelection';
import { ConnectedServicesBindingsIngressSchema } from '../connectedServices/parseConnectedServicesBindings';
import { resolveProjectFilesForManagedLaunch } from './projectFilesLaunchSelection';
import { resolveEffectiveSpawnTerminalRequest, routeSpawnModeAndWaitForWebhook, runsInSessionHost } from '../spawn/routeSpawnModeAndWaitForWebhook';
import { resolveConnectedServiceAuthForSpawn } from '../connectedServices/resolveConnectedServiceAuthForSpawn';
import { shouldResolveConnectedServiceAuthForSpawn } from '../connectedServices/shouldResolveConnectedServiceAuthForSpawn';
import { readConnectedServiceMaterializationIdentityFromSpawnOptions } from '../connectedServices/materialization/identity';
import type { ConnectedServiceLaunchAuthGroupCoordinatorFactory } from '../connectedServices/resolveConnectedServiceAuthForLaunch';
import type { ConnectedServiceRefreshCoordinator } from '../connectedServices/refresh/ConnectedServiceRefreshCoordinator';
import type { ConnectedServiceQuotasCoordinator } from '../connectedServices/quotas/ConnectedServiceQuotasCoordinator';
import { ensureSessionDirectory } from './ensureSessionDirectory';
import { expandHomeDirPath } from '@/utils/path/expandHomeDirPath';
import { createManagedSessionDirectories } from '@/session/creation/managedSessionDirectories';
import { prepareSessionCreationTarget } from '@/session/creation/prepareSessionCreationTarget';
import { seedManagedSessionDirectory } from '@/session/creation/seedManagedSessionDirectory';
import { prepareDaemonAgentIsolationIdentity } from '../spawn/prepareDaemonAgentIsolationIdentity';
import { projectPluginCodeRefusal } from '../spawn/pluginCodeRefusal';
import { projectAgentIsolationLaunchMaterialFailure } from '../agentIsolation/agentIsolationLaunchMaterialFailure';
import { projectAgentIsolationSessionBootstrap, selectManagedHappierBinaryPath } from '../agentIsolation/agentIsolationSessionContext';
import { isDefiniteSpawnPreAdmissionRejection, waitsForAgentSignIn } from '@/session/services/spawnPreAdmissionRejection';
import { readSessionCreationTerminalSpawnErrorDetail } from '@/api/session/sessionCreationTerminalSpawnErrorDetail';
import { buildSessionCreationTerminalSpawnErrorResult } from '../sessions/onHappySessionWebhook';
import { prepareExecuteSpawnSessionRequest, type PrepareExecuteSpawnSessionRequestInput } from './prepareExecuteSpawnSessionRequest';
import { resolveExistingSessionSpawnPreGate } from '../spawn/resolveExistingSessionSpawnPreGate';
import { probeSessionRunnerPresence } from '../sessions/isSessionRunnerActive';
import type { SessionAttachCleanupByKey, SpawnResourceCleanupByKey } from '../sessions/cleanupSessionResources';
import { refreshAccountSettingsForDaemonRequest } from './accountSettingsFreshness';
import {
    type ProviderSpawnAuthorizationAttempt,
} from '@/providers/spawn/authorize';
import { createProviderRedactionLease } from '@/providers/spawn/redaction';
import { createProviderLaunchResourceScope } from '@/providers/lifecycle/resourceScope';
import type { ConnectedServiceRuntimeRegistry } from '../connectedServices/runtimeRegistry/registry';
import { createSpawnPluginRuntimeLease } from '../spawn/spawnPluginRuntimeLease';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contributionIdentity';
import { resolveSessionPluginProjectAdmissionV1 } from '@happier-dev/protocol/plugins/availability/v1';
import { createSessionBirthProjectLookup } from '@/workspaces/resolveSessionProjectKey';
import { admitBirthFolderPlacement } from '../spawn/admitBirthFolderPlacement';
import { PromptStackPreparationError } from '@happier-dev/protocol/prompts/library/resolvePromptStackSystemAppendBlocksV1';
import { prepareDaemonProviderLaunch } from '../spawn/prepareDaemonProviderLaunch';
import type { PreparedConnectedAccountModelRestart } from '../plannedRunnerRestart/versionRuntimeRefreshAttemptHandoff';
import {
    prepareDaemonConnectedServices,
    type MissingConnectedServiceMaterializationIdentityRepair,
} from '../spawn/prepareDaemonConnectedServices';
import { prepareDaemonSpawnChildEnvironment } from '../spawn/prepareDaemonSpawnChildEnvironment';
import { validateSpawnAgentCliLaunch, type AdmittedSpawnAgentCliLaunch } from '../spawn/resolveSpawnChildEnvironment';
import { closeFilesystemEffectAfterResult } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemEffectAdmission';
import { resolveBackendDisabledSpawnRefusal } from '@/settings/backendEnabled';
import { prepareDaemonSpawnLifecycle } from '../spawn/prepareDaemonSpawnLifecycle';
import {
    commitDaemonLaunchSession,
    withoutFreshSessionCreationFields,
    type CommittedDaemonLaunchSession,
} from '../spawn/commitDaemonLaunchSession';
import { archiveSessionOnceInactive } from '@/session/services/archiveSessionOnceInactive';
import { settleCommittedSessionLaunchFailure } from '@/session/services/settleCommittedSessionLaunchFailure';
import { retireExactTerminalControlServiceability } from '../sessions/retireTerminalControlServiceability';
import { projectSessionSpawnFailure } from '@/session/creation/projectSessionSpawnFailure';
import { bindAgentCliLaunchSpec } from '@/packagedRuntime/managedTools/agentCliLaunchSpec';
import { AgentCliNotFoundError } from '@/packagedRuntime/managedTools/agentCliNotFoundError';
import { SessionSpawnLaunchErrorV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnLaunchErrorV1';
import {
    resolveRunnerAgentSessionDescriptorForLease,
} from '../spawn/prepareAgentRuntimeSessionBridge';
import { createRunnerAgentSessionBootstrapAuthorization } from '../agentRuntime/sessionBridgeAuthorization';
import { buildProviderSpawnErrorResult } from '../spawn/buildProviderSpawnErrorResult';
import type {
    ConnectedAccountRequestAuthSubjectRegistry,
} from '../connectedServices/requestAuth/ConnectedAccountRequestAuthSubjectRegistry';
import {
    activateConnectedAccountRequestAuthForSpawn,
} from '../connectedServices/requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import type {
    SessionSyncPendingInputServerContractResult,
} from '@/api/clientCompatibility/sessionSyncPendingInputServerContract';
import type {
    ResolveManagedProviderPurposeBindingIntent,
} from '@/providers/managed/resolvePurposeBindingSnapshot';
import type {
    ConnectedAccountPurposeBindingOwner,
} from '../connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import {
    composeConnectedAccountSessionPurposeBindingSnapshot,
    scopeConnectedAccountSessionPurposeBindingLease,
} from '../connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import type { DeviceLocalSecretStorage } from '../deviceLocalSecretStorage';
import { getActiveAccountSettingsSnapshot, getActiveAccountSettingsSnapshotLifetimeToken, type ActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { refreshActiveAcpCatalog } from '@/agent/acp/catalog/hydrateAcpCatalog';
import { AcpCatalogUnavailableError } from '@/agent/acp/catalog/configured/resolveBackend';
import { ConnectedServicesDefaultUnavailableError } from '@/session/services/spawnConnectedServicesDefaults';
import { resolveAccountSettingsScopeKey, resolveAccountSettingsScopeKeyForAccount } from '@/settings/accountSettings/accountSettingsScopeKey';
import type { AccountChangesCheckpoint } from '../../api/client/accountChangesCheckpoint';
import { readCommittedLaunchOwnerProof } from '@/agent/runtime/sessionAttachPayload';
import { retainCommittedTrackedSessionRpcContext } from '../sessionEncryption/withTrackedSessionRpc';
import { resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { createAccountScopedProviderModelProjectionReader } from '@/providers/modelManagement/remoteProjection';
import type { AcpCatalogSnapshotV1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { readLaunchValuesPresetIdV1 } from '@happier-dev/protocol/profiles/secretReferenceOverlayV1';
import { readBuiltInSessionPreset } from '@happier-dev/protocol/profiles/visibilityV1';
import { readAccountStartRoleSelection } from '@/session/roles/roleSources';
import { projectAdmittedSpawnProfileValues, refuseSpawnLaunchProfile, type ResolveSpawnLaunchProfileDefaultsResult } from '../spawn/resolveSpawnLaunchProfileDefaults';
import { resolveRequesterSessionRuntimeDirectories } from '../sessionEncryption/requesterSessionRuntimeDirectories';
import { listStartToolKeysV1 } from '@happier-dev/protocol/sessions/creation/restrictedStartToolServersV1';
import { listSelectedProviderSessionGrantsV1 } from '@happier-dev/protocol/providers/connections/selectedConnectionV1';
import { prepareProviderSettingsForCli } from '@/providers/settings/hydrate';
import { projectSelectedProviderSnapshot } from '@/providers/settings/read';
import { addScopedSessionHomeCallProof } from '../spawn/scopedSessionHomeCalls';
import { allowsNativeAccountCredentials, isScopedSessionLaunch, readScopedSessionRequester, resolveScopedSessionCredentialRefusal, type ScopedSessionRequester } from '../spawn/scopedSessionLaunch';
import { readAdmittedSessionStartValues, readRestrictedSessionBirthCarrier } from '@/daemon/sessionEncryption/restrictedSessionBirthCarrier';
import { readProfileSettingsFromAccountSnapshot,
    readAccountLaunchProfiles, ProfileCatalogUnavailableError } from '@/settings/profiles/readProfilesFromAccountSettings';
import {
    LaunchSecretReferenceOverlayError,
    createLaunchSecretReferenceOverlayProviderErrorV1,
    resolveLaunchProfileSavedSecretEnvironment,
} from '../agentRuntime/resolveForegroundProfileSavedSecretEnvironment';
import type { DaemonPluginChangeService } from '@/plugins/daemon/changeService';
import { resolveRequesterLaunchAdmissionFailure } from '../lifecycle/requesterWorkAttribution';
import { readStoredCredentialLaunchIdentity } from '@/agent/runtime/lifecycle/sessionHostCredentialHold';
import { projectSessionHostRequesterSettings } from '@/agent/runtime/lifecycle/sessionHostRequesterSettings';
import { keepScopedSessionSignIn } from '../sessions/scopedSessionSignIn';
import { requesterSessionCredentialPath, retainActionChoicesOfRequest, type RequesterSessionRuntimeContext } from '../sessionEncryption/requesterSessionCredentials';
import { decodeStoredCredentials, type StoredCredentials } from '@/persistence';
import { fetchSessionByIdCompat } from '@/session/transport/http/sessionsHttp';
import { releaseUnretainedRequesterSessionRuntimeContext } from '../sessionEncryption/requesterSessionCredentials';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { readRequesterAgentStartPolicyV1 } from '../sessionEncryption/requesterAgentStartPolicy';
import { resolveSessionMemoryCeilingBytes } from '../platform/linux/sessionMemoryCeiling';
import { readRequesterHomeWithinActionLifetime } from '../sessionEncryption/requesterCurrentness';
import { ConnectedServiceBindingsV2Schema } from '@happier-dev/protocol/connect/connected-service-bindings';
import { reportTemplateAcceptedVersionAfterLaunch } from '../sessions/reportTemplateAcceptedVersionAfterLaunch';
import type { SessionTrackingKey, TrackedSessionMap } from '@/daemon/sessions/sessionTrackingKey';
import { admitOrganizationPolicyLaunch } from '../spawn/admitOrganizationPolicyLaunch';

/** `SpawnSessionOptions.connectedServices` is wire-typed; read its team-resource selection through the canonical schema. */
function hasTeamResourceConnectedServiceBinding(connectedServices: unknown): boolean {
    const parsed = ConnectedServiceBindingsV2Schema.safeParse(connectedServices);
    return parsed.success
        && Object.values(parsed.data.bindingsByServiceId).some(binding => binding.source === 'team_resource');
}

type SpawnCredentials = NonNullable<Parameters<typeof resolveSpawnBackendIdentity>[0]['credentials']>;
type SpawnApi = Parameters<typeof resolveConnectedServiceAuthForSpawn>[0]['api'];
type SpawnAccountUsageStore = Parameters<typeof resolveConnectedServiceAuthForSpawn>[0]['accountUsageStore'];
type SpawnPredictiveSwitchGuard = Parameters<typeof resolveConnectedServiceAuthForSpawn>[0]['predictiveSwitchGuard'];
export type ExecuteSpawnSessionRequestParams = Readonly<{
    preparedProviderRestart?: PreparedConnectedAccountModelRestart;
    organizationPolicy?: import('@happier-dev/protocol/organizationPolicy/organizationPolicyV1').OrganizationPolicyLoadResult;
    prepareAgentIsolationMember?: import('../spawn/prepareDaemonConnectedServices').PrepareAgentIsolationMember;
    prepareNativeFilesystemEffect?: import('@/api/apiMachine').ApiMachineClient['prepareNativeSessionFilesystemEffect'];
    onRestrictedBirthReadiness?: import('@/api/apiMachine').ApiMachineClient['onRestrictedSessionBirthReadiness'];
    prepareNativeTeamCredentialBinding?: (input: Readonly<{
        sessionId: string;
        created: boolean;
        binding: Exclude<import('@happier-dev/protocol/teams/credentials/sessionBindingIntentV1').SessionTeamCredentialBindingIntentV1, { resourceId: null }>;
        agentTargetKey: string;
        modelId: string;
        spawnActionContext?: SpawnSessionOptions['spawnActionContext'];
        providerSettingsOperationContext?: import('@/settings/secrets/savedSecretOperationContext').SavedSecretOperationContextV1;
        signal?: AbortSignal;
    }>) => Promise<() => Promise<void>>;
    readInstalledTeamCredentialProviderModel?: import('@/providers/broker/sessionTeamCredentialNativeBinding').SessionTeamCredentialInstalledModelRead;
    agentIsolation?: import('../agentIsolation/agentIsolationLaunchPolicy').HostAgentIsolationLaunchContext;
    readMachineMetadataSnapshot?: PrepareExecuteSpawnSessionRequestInput['readMachineMetadataSnapshot'];
    signal?: AbortSignal;
    readMachineResourcesPolicy?: import('@/processes/toolIdleTimeouts').MachineResourcesPolicyReader;
    /** Present when multi-Session hosting is enabled: headless Sessions join this session host. */
    sessionHost?: import('../sessionHost/daemonSessionHost').DaemonSessionHost;
    onInFlightHostLaunchCancellation?: import('../sessionHost/daemonSessionHost').NotifyInFlightHostLaunchCancellation;
    readAccountChangesCheckpoint?: () => AccountChangesCheckpoint | undefined;
    freshCallerDemand?: AbortSignal;
    requiredWorkspaceDirectory?: string;
    /** This daemon's Machine id: carried in the session host's launch record. */
    machineId?: string;
    readSpawnFailureLimits?: SpawnFailureLimitsReader;
    checkRegistryUpdates?: () => Promise<void>;
    options: SpawnSessionOptions;
    requesterSessionRuntimeContext?: RequesterSessionRuntimeContext;
    /** Opens the runtime of a scoped Session's person from the sign-in kept for that Session. */
    resolveRequesterSessionRuntimeContext?: import('../sessionEncryption/requesterSessionCredentials').ResolveRequesterSessionRuntimeContext;
    readRequesterModelProjection?: import('@/providers/spawn/runtimeCatalog').ProviderRuntimeModelProjectionReader;
    projectProviderModelsForAccount?: import('@/providers/modelManagement/runtimeServices').RuntimeProviderModelManagementServices['projectModelsForAccount'];
    retainedTerminalRecovery?: 'adopt';
    persistedTakeoverAdmissionWaiter?: Pick<PersistedTakeoverAdmissionWaiter, 'getRegistration'>;
    credentials: SpawnCredentials;
    /** The managed driver's Session-target custody (daemon-held; see `managedTargetPlacement`). */
    openManagedSessionTarget?: OpenManagedSessionTarget;
    /** Current daemon relationship owner, resolved when target files are prepared. */
    resolveManagedProjectFilesSync?: () => import('./createProductionDaemonWorkspaceSyncRuntime').ProductionDaemonWorkspaceSyncRuntime['prepareManagedProjectFilesSync'] | null;
    resolveManagedProjectFilesSeed?: () => import('./createProductionDaemonWorkspaceSyncRuntime').ProductionDaemonWorkspaceSyncRuntime['prepareManagedProjectFilesSeed'] | null;
    resolveManagedProjectFilesBaseline?: () => import('./createProductionDaemonWorkspaceSyncRuntime').ProductionDaemonWorkspaceSyncRuntime['readManagedProjectFilesBaseline'] | null;
    deviceLocalSecretStorage?: DeviceLocalSecretStorage;
    api: SpawnApi;
    connectedServicesMaterializationBaseDir: string;
    connectedServiceRefreshCoordinator: ConnectedServiceRefreshCoordinator | null;
    connectedServiceQuotasCoordinator: ConnectedServiceQuotasCoordinator | null;
    connectedServiceRuntimeRegistry: Pick<ConnectedServiceRuntimeRegistry, 'registerTarget'>;
    providerAccountUsageStore?: SpawnAccountUsageStore;
    createConnectedServiceLaunchAuthGroupCoordinator?: ConnectedServiceLaunchAuthGroupCoordinatorFactory;
    predictiveSwitchGuard?: SpawnPredictiveSwitchGuard;
    repairMissingConnectedServiceMaterializationIdentityForSpawn?: (input: Readonly<{
        sessionId: string;
        agentId: CatalogAgentId;
        connectedServices: ConnectedServiceBindingsV2;
    }>) => Promise<MissingConnectedServiceMaterializationIdentityRepair | null>;
    trackedSessionsByKey: TrackedSessionMap;
    spawnAwaiterByKey: Map<SessionTrackingKey, (session: TrackedSession) => void>;
    spawnResultResolverByKey: Map<SessionTrackingKey, (result: SpawnSessionResult) => void>;
    spawnWebhookTimeoutByKey: Map<SessionTrackingKey, NodeJS.Timeout>;
    resolveCanonicalTrackedSessionId: (trackingKey: SessionTrackingKey) => string;
    onChildExited: (pid: number, exit: { reason: string; code: number | null; signal: string | null }) => void | Promise<void>;
    onTrackedSessionRegistered?: () => void;
    spawnResourceCleanupByKey: SpawnResourceCleanupByKey;
    sessionAttachCleanupByKey: SessionAttachCleanupByKey;
    processEnv?: NodeJS.ProcessEnv;
    /** Canonical daemon/server feature decision. Missing or non-enabled fails provider spawns closed. */
    resolveProvidersFeatureEnabled?: () => boolean | Promise<boolean>;
    connectedAccountRequestAuthRegistry?: Pick<
        ConnectedAccountRequestAuthSubjectRegistry,
        'activate' | 'retire'
    >;
    connectedAccountRequestAuthHttpPort?: number;
    connectedAccountRequestAuth?: import('@/providers/lifecycle/managedPurposeLaunch').ManagedPurposeLaunchContext['connectedAccountRequestAuth'];
    observeConnectedAccountSourceModels?: import('@/providers/lifecycle/managedPurposeLaunch').ManagedPurposeLaunchContext['observeConnectedAccountSourceModels'];
    resolveManagedPurposeBindingIntent?: ResolveManagedProviderPurposeBindingIntent;
    resolveManagedPurposeBindingIntentSelection?: import('@/providers/modelManagement/connectedAccountCatalog').ResolveManagedProviderPurposeBindingIntentSelection;
    prepareConnectedAccountOperationSelection?: ConnectedAccountPurposeBindingOwner['prepareOperationSelection'];
    managedProviderAccountAuthority?: import('@/plugins/runtime/providerBindings/runtimeTypes').ManagedProviderInvocationAccountAuthority | null;
    managedProviderOperationAuthority?: import('../connectedServices/purposeBindings/managedProviderOperationAuthority').ManagedProviderOperationAuthority;
    activateSessionPurposeBindings?: ConnectedAccountPurposeBindingOwner['activateSessionPurposeBindings'];
    activatePurposeBindings?: ConnectedAccountPurposeBindingOwner['activatePurposeBindings'];
    resolveSessionSyncPendingInputServerContractResult?: () =>
        SessionSyncPendingInputServerContractResult | null;
    controlPluginDevelopment?: DaemonPluginChangeService['controlPluginDevelopment'];
}>;

async function refreshAccountSettingsForSpawn(
    params: Pick<ExecuteSpawnSessionRequestParams, 'credentials' | 'options'>,
): Promise<void> {
    const refreshed = await refreshAccountSettingsForDaemonRequest({
        credentials: params.credentials,
        accountSettingsVersionHint: params.options.accountSettingsVersionHint,
    });
    if (!refreshed.ok) {
        logger.warn('[DAEMON RUN] Account settings freshness refresh failed before spawn; continuing with last available settings', refreshed.error);
    }
}

/** The sign-in another person's Full start brought sealed beside the Session's key; a reopening brings none. */
function readScopedSessionStartSignIn(authorization: ExternalActionExecutionAuthorizationV1): StoredCredentials | null {
    const sent = readRestrictedSessionBirthCarrier(authorization)?.birth.credentials;
    if (!sent) return null;
    const credentials = decodeStoredCredentials(sent);
    if (!credentials) throw new Error('The sign-in sent with this Session start is not readable');
    return credentials;
}

/**
 * Keeps the sign-in another person's Full start brought for its Session and opens their runtime with it. A reopening
 * finds the one kept at the start, or the one `renewScopedSessionSignIn` brought. Null when there is none, or when it no longer counts at their Home.
 */
async function openScopedSessionSignIn(input: Readonly<{
    sessionId: string;
    requester: ScopedSessionRequester;
    authorization: ExternalActionExecutionAuthorizationV1;
    materializationKey: string | undefined;
    resolveRuntime: ExecuteSpawnSessionRequestParams['resolveRequesterSessionRuntimeContext'];
    launchResourceScope: ReturnType<typeof createProviderLaunchResourceScope>;
    signal?: AbortSignal;
}>): Promise<RequesterSessionRuntimeContext | null> {
    const { sessionId, requester, authorization, signal } = input;
    // The Home names itself in the signed start; this Machine keeps custody under its own name for that Home.
    const attribution = { ...requester.attribution, serverId: configuration.activeServerId };
    const credentials = readScopedSessionStartSignIn(authorization);
    if (credentials) {
        const custody = await keepScopedSessionSignIn({ sessionId, requester, credentials,
            custodianAccountId: authorization.binding.custodianAccountId, materializationKey: input.materializationKey });
        input.launchResourceScope.register({ onFailure: custody.cleanup, onExit: () => undefined });
    }
    const runtime = await input.resolveRuntime?.(sessionId, attribution, signal) ?? null;
    if (!runtime) logger.warn('[DAEMON RUN] Another person\'s Session runs without their sign-in', { sessionId });
    return runtime;
}

export async function executeSpawnSessionRequest(
    params: ExecuteSpawnSessionRequestParams,
): Promise<SpawnSessionResult> {
    const { onInFlightHostLaunchCancellation } = params;
    const startedAt = performance.now();
    const diagnosticRequestId = readWebLatencyTracePoint()?.requestId;
    let phaseStartedAt = startedAt;
    let launchPhase = 'entered';
    let diagnosticSessionId = params.options.sessionId ?? params.options.existingSessionId
        ?? params.options.requesterSessionBootstrap?.preparedSessionId;
    const diagnosticOperationId = params.options.projectSetupOperation?.operationAcceptance?.operationId;
    const recordPreparationPhase = (phase: string, refusal?: Readonly<{
        code: TeamCredentialLaunchFailureCode; phase: TeamCredentialLaunchFailurePhase;
    }>): void => {
        const now = performance.now();
        logger.infoFile('[DAEMON RUN] Spawn preparation phase', {
            ...(diagnosticRequestId ? { requestId: diagnosticRequestId } : {}),
            ...(diagnosticSessionId ? { sessionId: diagnosticSessionId } : {}),
            ...(diagnosticOperationId ? { operationId: diagnosticOperationId } : {}),
            phase, durationMs: Math.round(now - phaseStartedAt), elapsedMs: Math.round(now - startedAt),
            ...(refusal ? { operation: 'spawn_session', outcome: 'refused', failurePhase: refusal.phase, code: refusal.code } : {}),
        });
        phaseStartedAt = now;
        launchPhase = phase;
    };
    recordPreparationPhase('entered');
    let options = params.options;
    const preparationSignal = options.projectSetupOperation?.signal;
    const requesterRuntime = options.requesterSessionBootstrap ? params.requesterSessionRuntimeContext : undefined;
    const scopedSession = !options.requesterSessionBootstrap && isScopedSessionLaunch({ token: params.credentials.token, options });
    // The shared Session host holds the installed Account for its other Sessions; one without a sign-in of its own
    // gets its own process.
    const sharedSessionHost = params.sessionHost;
    if (scopedSession) params = { ...params, sessionHost: undefined };
    // A person's start on another person's Machine brings the Agent entry and launch profile it selected.
    const scopedStartAuthorization = scopedSession ? options.spawnActionContext?.externalActionExecutionAuthorization : undefined;
    const scopedSessionRequester = scopedSession ? readScopedSessionRequester({ token: params.credentials.token, options }) : undefined;
    const followedApprovalProfile = scopedSessionRequester && options.scopedSessionReopen?.followedApprovalProfile;
    const suppliedStart = scopedSessionRequester?.startValues
        ?? (scopedStartAuthorization && readAdmittedSessionStartValues(scopedStartAuthorization));
    const suppliedProfile = suppliedStart && suppliedStart.launchProfile;
    const suppliedAcpDefinition = suppliedStart?.agent && scopedStartAuthorization
        ? { definition: suppliedStart.agent, accountId: scopedStartAuthorization.binding.accountId } : undefined;
    const suppliedProvider = scopedStartAuthorization && suppliedStart?.provider;
    const suppliedProviderGrants = suppliedProvider ? listSelectedProviderSessionGrantsV1(suppliedProvider) : [];
    const suppliedProviderSnapshot = suppliedProvider ? projectSelectedProviderSnapshot(
        { ...suppliedProvider, credentials: suppliedProviderGrants.map(({ ref }) => ({ ref, value: '' })) },
        { scopeKey: resolveAccountSettingsScopeKeyForAccount(scopedStartAuthorization.binding.accountId),
            ownerAccountId: scopedStartAuthorization.binding.accountId, withoutAccountSignIn: true }) : null;
    const suppliedAccountModel = scopedStartAuthorization && suppliedStart?.connectedAccountModel;
    // The Machine's one request service; the grants of this Session decide whose account it uses.
    const { connectedAccountRequestAuth: machineRequestAuth, managedProviderOperationAuthority } = params;
    /** The sign-in of the person a scoped start with a Team model runs for. */
    let scopedTeamCredentials: StoredCredentials | null = null;
    const readScopedTeamCredentials = async (): Promise<StoredCredentials | null> => {
        if (!scopedStartAuthorization || !scopedSessionRequester) return null;
        const reopened = options.scopedSessionReopen;
        if (!reopened) return readScopedSessionStartSignIn(scopedStartAuthorization);
        const runtime = await params.resolveRequesterSessionRuntimeContext?.(reopened.sessionId,
            { ...scopedSessionRequester.attribution, serverId: configuration.activeServerId }, params.signal) ?? null;
        if (!runtime) return null;
        await releaseUnretainedRequesterSessionRuntimeContext(runtime,
            [...params.trackedSessionsByKey.values()].map(tracked => tracked.requesterSessionRuntimeContext));
        return runtime.bootstrap.credentials;
    };
    /** Read from the Session's own grants once it exists. */
    let sessionGrantConnectedAccounts: SessionGrantConnectedAccounts | undefined;
    /** Filled when the new Session's own grants are read, before its Agent process is prepared. */
    const suppliedProviderSecrets = new Map<string, string>();
    const startToolKeys = new Map<string, string>();
    if (options.requesterSessionBootstrap) {
        if (!requesterRuntime || requesterRuntime.bootstrap !== options.requesterSessionBootstrap
            || !await readRequesterHomeWithinActionLifetime(() => requesterRuntime.isCurrent(preparationSignal), preparationSignal)) {
            return projectDaemonSpawnUnavailable('requester_session_custody_unavailable', 'Requester Account runtime unavailable');
        }
        params = { ...params, credentials: requesterRuntime.bootstrap.credentials, api: requesterRuntime.api,
            connectedServicesMaterializationBaseDir: requesterRuntime.connectedServicesMaterializationBaseDir,
            connectedServiceRefreshCoordinator: requesterRuntime.connectedServiceRefreshCoordinator,
            connectedServiceQuotasCoordinator: requesterRuntime.connectedServiceQuotasCoordinator,
            connectedServiceRuntimeRegistry: requesterRuntime.connectedServiceRuntimeRegistry,
            providerAccountUsageStore: requesterRuntime.providerAccountUsageStore,
            predictiveSwitchGuard: requesterRuntime.predictiveSwitchGuard,
            resolveManagedPurposeBindingIntent: requesterRuntime.resolveManagedPurposeBindingIntent,
            resolveManagedPurposeBindingIntentSelection: requesterRuntime.resolveManagedPurposeBindingIntentSelection,
            managedProviderAccountAuthority: params.managedProviderAccountAuthority ?? null,
            activateSessionPurposeBindings: requesterRuntime.activateSessionPurposeBindings,
            activatePurposeBindings: requesterRuntime.activatePurposeBindings };
    } else if (scopedSession) {
        // Every port that would act for the installed Account is absent, not skipped reader by reader.
        params = { ...params,
            // The Session's own Agent home sits beside other requesters' homes: outside the owner's store and
            // its age sweep, named by the Session, and removed with it.
            connectedServicesMaterializationBaseDir: resolveRequesterSessionRuntimeDirectories({
                activeServerDir: configuration.activeServerDir,
                connectedServicesMaterializationBaseDir: params.connectedServicesMaterializationBaseDir,
                attribution: { accountId: readAccountIdFromToken(params.credentials.token) ?? 'unknown' },
            }).connectedServicesMaterializationBaseDir,
            connectedServiceRefreshCoordinator: null, connectedServiceQuotasCoordinator: null,
            providerAccountUsageStore: undefined, predictiveSwitchGuard: undefined,
            createConnectedServiceLaunchAuthGroupCoordinator: undefined,
            repairMissingConnectedServiceMaterializationIdentityForSpawn: undefined,
            readRequesterModelProjection: undefined, projectProviderModelsForAccount: undefined,
            readInstalledTeamCredentialProviderModel: undefined, prepareNativeTeamCredentialBinding: undefined,
            resolveManagedPurposeBindingIntent: undefined, resolveManagedPurposeBindingIntentSelection: undefined,
            managedProviderAccountAuthority: null, connectedAccountRequestAuth: undefined,
            observeConnectedAccountSourceModels: undefined, prepareConnectedAccountOperationSelection: undefined,
            activateSessionPurposeBindings: undefined, activatePurposeBindings: undefined };
    }
    /** The one Settings source for this launch: the admitted requester's, none for a scoped Session, else the installed Account's. */
    const readLaunchSettings = (): ActiveAccountSettingsSnapshot | null => requesterRuntime
        ? requesterRuntime.readAccountSettingsSnapshot()
        : scopedSession ? null : getActiveAccountSettingsSnapshot();
    const allowNativeAccountCredentials = allowsNativeAccountCredentials(options, { token: params.credentials.token });
    const requesterAttribution = options.requesterSessionBootstrap?.attribution ?? options.requesterWorkAttributionV1;
    const credentialAccountId = readAccountIdFromToken(params.credentials.token);
    const requesterAccountId = requesterAttribution?.accountId ?? credentialAccountId;
    const requesterAdmissionFailure = await resolveRequesterLaunchAdmissionFailure(options);
    if (requesterAdmissionFailure) {
        const detail = requesterAdmissionFailure.errorDetail;
        logger.infoFile('[DAEMON RUN] Spawn launch admission refused', {
            cause: detail?.kind === 'launch_error' ? detail.code : detail?.kind,
            ...(diagnosticSessionId ? { sessionId: diagnosticSessionId } : {}),
            elapsedMs: Math.round(performance.now() - startedAt),
        });
        return requesterAdmissionFailure;
    }
    const authorization = options.executionAuthorization;
    const transitionLaunch = options.existingSessionId
        ? observeTransitionTargetSpawn(options.existingSessionId, options.spawnNonce,
            authorization?.provenance === 'user_request' ? authorization.requestId : undefined)
        : undefined;
    let takeoverAdmission: ReturnType<PersistedTakeoverAdmissionWaiter['getRegistration']> = null;
    let releaseHostHold: (() => void) | undefined;
    let stopObservingHostDemand: (() => void) | undefined;
    const prestartHost = () => {
        const { sessionHost, freshCallerDemand } = params;
        if (!sessionHost || !freshCallerDemand || freshCallerDemand.aborted || releaseHostHold) return;
        const hold = new AbortController();
        const release = () => hold.abort();
        releaseHostHold = release;
        freshCallerDemand.addEventListener('abort', release, { once: true });
        stopObservingHostDemand = () => freshCallerDemand.removeEventListener('abort', release);
        const signal = params.signal ? AbortSignal.any([hold.signal, params.signal]) : hold.signal;
        void sessionHost.prestart(signal, { preloadRunner: false }).catch(() => {
            logger.warn('[DAEMON RUN] Fresh Session host prestart failed');
        });
    };
    try {
        takeoverAdmission = options.persistedTakeoverAdmission
            ? params.persistedTakeoverAdmissionWaiter?.getRegistration(options.persistedTakeoverAdmission) ?? null
            : null;
        if (options.persistedTakeoverAdmission && !takeoverAdmission) {
            return {
                type: 'error',
                errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
                errorMessage: 'Takeover admission attempt is unavailable',
            };
        }
        // Explicit plain launches need no profile overlay to determine the
        // host. Start the idle host during account policy reads; the normal
        // placement path still admits the Session and starts its runner.
        if (options.terminal?.mode === 'plain' && !options.existingSessionId?.trim() && !options.resume?.trim()
            && resolveSpawnTerminalPresentationHost({
                requested: 'plain',
                platform: process.platform,
                windowsLaunchMode: options.windowsRemoteSessionLaunchMode ?? options.windowsRemoteSessionConsole,
                env: params.processEnv ?? process.env,
            }) === 'plain') {
            prestartHost();
        }
        // Start policy belongs to the admitted Account. A literal launch does
        // not need the unrelated Account Launch Profile catalog.
        if (requesterRuntime) {
            // Retry only Account preparation under the original accepted
            // startup's cancellation lifetime. Native launch is never replayed.
            const settingsCurrent = await readRequesterHomeWithinActionLifetime(
                () => readRequesterAgentStartPolicyV1({ runtime: requesterRuntime,
                    minSettingsVersion: options.accountSettingsVersionHint, signal: preparationSignal }), preparationSignal);
            preparationSignal?.throwIfAborted();
            if (!settingsCurrent) return projectDaemonSpawnUnavailable('requester_account_settings_unavailable', 'Requester Account settings unavailable');
        } else if (!scopedSession) await refreshAccountSettingsForSpawn(params);
        recordPreparationPhase('account_settings');

        const admittedRequesterSettings = requesterRuntime?.readAccountSettingsSnapshot();
        let activeAccountSettingsSnapshot = admittedRequesterSettings ?? readLaunchSettings();
        const acpOperationContext = requesterRuntime?.bootstrap.savedSecretOperationContext;
        void params.checkRegistryUpdates?.()
            .catch(error => logger.warn('[DAEMON RUN] Registry update check failed before spawn', error));
        const acpScopeKey = (acpOperationContext ? acpOperationContext.readSnapshot() : activeAccountSettingsSnapshot)?.scopeKey;
        const acpLifetimeToken = getActiveAccountSettingsSnapshotLifetimeToken();
        const readAcpCatalogSnapshot = async (): Promise<AcpCatalogSnapshotV1> => {
            // Custom ACP definitions live in an Account; a scoped Session has only the one it was sent.
            if (scopedSession) {
                if (!suppliedStart?.agent) throw new AcpCatalogUnavailableError('definition-not-found');
                return { status: 'ready', record: { v: 1, definitions: [suppliedStart.agent] }, revision: 1 };
            }
            const readSnapshot = () => acpOperationContext ? acpOperationContext.readSnapshot() : getActiveAccountSettingsSnapshot();
            const assertCurrent = async () => {
                const credentialScope = acpOperationContext
                    ? runWithServerHttpBaseUrl(acpOperationContext.serverHttpBaseUrl, () => resolveAccountSettingsScopeKey(params.credentials))
                    : resolveAccountSettingsScopeKey(params.credentials);
                if (!acpScopeKey || credentialScope !== acpScopeKey
                    || acpOperationContext && !await acpOperationContext.isCurrent()
                    || readSnapshot()?.scopeKey !== acpScopeKey
                    || !acpOperationContext && getActiveAccountSettingsSnapshotLifetimeToken() !== acpLifetimeToken) {
                    throw new AcpCatalogUnavailableError('scope-retired');
                }
            };
            await assertCurrent();
            // A ready projection can predate a definition just saved on another client.
            // Admission reads the owning Account row, as selected launch profiles do.
            await refreshActiveAcpCatalog({
                credentials: params.credentials, operationContext: acpOperationContext,
            });
            await assertCurrent();
            return readSnapshot()?.acpCatalog ?? { status: 'unavailable', reason: 'catalog-unobserved' };
        };
        // Not just the chosen Agent: the other plugins bring this Session's tools. Only the Agent's own result can refuse it.
        await pluginReloadController.recoverFailedAccountCensus(preparationSignal);
        let profilesSnapshot: Awaited<ReturnType<typeof readAccountLaunchProfiles>> | undefined;
        const refuseScopedPreset = (profileId: string) => scopedSessionRequester
            ? refuseSpawnLaunchProfile({
                profileId, reason: 'profile_catalog_unavailable', catalogStatus: 'unavailable',
            }, `Preset '${profileId}' can't be used on another person's Machine yet: its instructions and skills stay in your library. Choose the Agent and its settings directly instead.`)
            : projectSpawnValidationFailure('credential_scope_denied');
        const readProfileValues = async (profileId: string): Promise<SpawnSessionResult | undefined> => {
            try {
                // The Profile owner opens current values under the launch requester.
                if (requesterRuntime && !await readRequesterHomeWithinActionLifetime(
                    () => requesterRuntime.refreshAccountSettings(options.accountSettingsVersionHint, preparationSignal), preparationSignal)) {
                    return projectDaemonSpawnUnavailable('requester_account_settings_unavailable', 'Requester Account settings unavailable');
                }
                profilesSnapshot = requesterRuntime ? await requesterRuntime.readAccountLaunchProfiles()
                    : await readAccountLaunchProfiles(activeAccountSettingsSnapshot?.settings, params.credentials);
            } catch (error) {
                if (!(error instanceof ProfileCatalogUnavailableError)) throw error;
                return refuseSpawnLaunchProfile({ profileId, reason: error.code, catalogStatus: error.status }, error.message);
            }
            activeAccountSettingsSnapshot = readLaunchSettings();
            return undefined;
        };
        const readProfileFacts = () => ({
            rawSettings: readProfileSettingsFromAccountSnapshot(activeAccountSettingsSnapshot),
            profileCatalog: activeAccountSettingsSnapshot?.profileCatalog,
            artifactsById: profilesSnapshot?.artifactsById,
            profilesSnapshot,
        });
        const readRole = (roleId: string) => readAccountStartRoleSelection({
            roleId, credentials: params.credentials, scopeKey: activeAccountSettingsSnapshot?.scopeKey,
            rawSettings: activeAccountSettingsSnapshot?.rawSettings, operationContext: acpOperationContext,
            serverUrl: acpOperationContext?.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(), signal: preparationSignal,
        });
        const requestedPresetId = readLaunchValuesPresetIdV1({
            admittedPreset: options.spawnActionContext?.admittedPresetSecretBindingsV1, profileId: options.profileId });
        if (scopedSession && requestedPresetId && suppliedProfile?.id !== requestedPresetId) {
            return refuseScopedPreset(requestedPresetId);
        }
        const prepared = await prepareExecuteSpawnSessionRequest({
            request: {
                ...params,
                options,
                accountSettings: activeAccountSettingsSnapshot?.settings ?? {},
                omitConnectedServiceDefaults: scopedSession,
                ...(suppliedProfile ? { admittedScopedProfile: suppliedProfile } : {}),
                readAcpCatalogSnapshot,
                readRetainedPreset: async (profileId) => {
                    if (scopedSession) return { ok: false, result: refuseScopedPreset(profileId) };
                    const refusal = readBuiltInSessionPreset(profileId) ? undefined : await readProfileValues(profileId);
                    return refusal ? { ok: false, result: refusal } : { ok: true, facts: { ...readProfileFacts(), readRole } };
                },
                ...(acpOperationContext ? { operationContext: acpOperationContext } : {}),
            },
            validateEnvVarRecordStrict,
            onTeamCredentialRefusal: refusal => recordPreparationPhase('team_credential', refusal),
        });
        recordPreparationPhase('request_admission');
        if ('type' in prepared) {
            return prepared;
        }

        if (prepared.connectedServicesDefaultWarning) {
            logger.warn('[DAEMON] Default Connected Accounts unavailable for Team launch', prepared.connectedServicesDefaultWarning);
        }
        options = { ...options, profileId: prepared.profileId,
            sessionCreationCorrespondence: prepared.sessionCreationCorrespondence,
            ...(prepared.managedTargetPlacement ? { managedTargetPlacement: prepared.managedTargetPlacement } : {}) };
        const consumesAdmittedPreset = prepared.admittedPreset !== undefined
            || (prepared.normalizedExistingSessionId !== '' && prepared.sessionCreationCorrespondence !== undefined)
            || options.nativeForkSource !== undefined
            || (options.resume !== undefined && options.spawnActionContext !== undefined);
        const valuesPresetId = readLaunchValuesPresetIdV1({ admittedPreset: prepared.admittedPreset, profileId: options.profileId });
        if (!suppliedProfile && !prepared.retainedPresetLaunch && valuesPresetId && consumesAdmittedPreset
            && !readBuiltInSessionPreset(valuesPresetId)) {
            // A reopened Session knows its Crew row's Preset only from its birth recipe.
            if (scopedSession) return refuseScopedPreset(valuesPresetId);
            const refusal = await readProfileValues(valuesPresetId);
            if (refusal) return refusal;
        }

        // Recheck through the same admission owner now that persisted native
        // identity is resolved; an earlier per-Happier-id probe cannot see aliases.
        if (prepared.effectiveResume) {
            const admission = await resolveExistingSessionSpawnPreGate({
                existingSessionId: prepared.normalizedExistingSessionId,
                scopedSessionReopen: options.scopedSessionReopen,
                requiredWorkspaceDirectory: params.requiredWorkspaceDirectory,
                providerConversation: { backendTarget: prepared.effectiveBackendTargetV2, resumeId: prepared.effectiveResume },
                trackedSessionsByKey: params.trackedSessionsByKey,
                probeSessionRunnerPresence: async (sessionId) => await probeSessionRunnerPresence({
                    sessionId, trackedSessions: params.trackedSessionsByKey.values(),
                }),
                waitForExitTimeoutMs: configuration.daemonSpawnExistingSessionWaitForExitMs,
                waitForExitPollIntervalMs: configuration.daemonSpawnExistingSessionWaitForExitPollIntervalMs,
                logDebug: (message, payload) => logger.debug(message, payload),
                logWarn: (message, payload) => logger.warn(message, payload),
            });
            if (admission.shortCircuitResult) return admission.shortCircuitResult;
        }

        // A disabled backend never gets a new runner: fresh, forked/replayed, or resumed.
        // Live runners were already adopted above and are not relaunched.
        const backendDisabledRefusal = resolveBackendDisabledSpawnRefusal({
            backendTarget: prepared.effectiveBackendTargetV2,
            settings: activeAccountSettingsSnapshot?.settings,
        });
        if (backendDisabledRefusal) return backendDisabledRefusal;

        const retainedPresetLaunch = prepared.retainedPresetLaunch;
        const profileResolution: ResolveSpawnLaunchProfileDefaultsResult = retainedPresetLaunch
            ?? (suppliedProfile || consumesAdmittedPreset
                ? projectAdmittedSpawnProfileValues(options, prepared.admittedPreset, profilesSnapshot, suppliedProfile)
                : { ok: true as const, options });
        if (!profileResolution.ok) return profileResolution.result;
        // The cold snapshot owner already resolved the retained choices.
        if (retainedPresetLaunch) {
            options = { ...options, approvalProfileId: retainedPresetLaunch.options.approvalProfileId,
                transcriptStorage: retainedPresetLaunch.options.transcriptStorage,
                capabilitySelection: retainedPresetLaunch.options.capabilitySelection };
        }

        const {
            directory: preparedDirectory,
            sessionId,
            permissionMode: requestedPermissionMode,
            permissionModeUpdatedAt: requestedPermissionModeUpdatedAt,
            agentModeId,
            agentModeUpdatedAt,
            normalizedExistingSessionId,
            effectiveResume,
            effectiveBackendTargetV2,
            sessionAttachPayload,
            readExistingSessionMetadata,
            catalogAgentId,
            daemonSpawnHooks,
            environmentVariablesValidation,
            persistedProviderResumeState,
        } = prepared;
        // Supervision supplies this hand-off for the previously admitted Agent it verified.
        const organizationAdmission = options.adoptSessionHolder ? undefined : admitOrganizationPolicyLaunch({
            policy: params.organizationPolicy ?? configuration.organizationPolicy,
            agentId: catalogAgentId,
            sessionModeDescriptor: prepared.sessionModeDescriptor,
            backendTarget: effectiveBackendTargetV2,
            permissionMode: requestedPermissionMode,
            permissionModeUpdatedAt: requestedPermissionModeUpdatedAt,
            readExistingSessionMetadata,
            accountSettings: activeAccountSettingsSnapshot?.settings,
        });
        if (organizationAdmission?.ok === false) return { type: 'error', errorCode: organizationAdmission.error.code,
            errorMessage: organizationAdmission.error.message, errorDetail: organizationAdmission.error };
        // Warm the admitted launch's headless host alongside provider and workspace preparation.
        if (params.sessionHost && params.freshCallerDemand && !normalizedExistingSessionId
            && (options.terminal?.mode === 'plain' || (!options.terminal?.mode && !prepared.profileId))) {
            const terminal = resolveTerminalRequestFromSpawnOptions({
                happyHomeDir: configuration.happyHomeDir,
                terminal: options.terminal,
                environmentVariables: environmentVariablesValidation.env,
            });
            if (resolveSpawnTerminalPresentationHost({
                requested: terminal.requested,
                platform: process.platform,
                windowsLaunchMode: options.windowsRemoteSessionLaunchMode ?? options.windowsRemoteSessionConsole,
                env: params.processEnv ?? process.env,
            }) === 'plain') prestartHost();
        }
        const permissionMode = organizationAdmission?.permissionMode ?? requestedPermissionMode;
        const permissionModeUpdatedAt = organizationAdmission?.permissionModeUpdatedAt ?? requestedPermissionModeUpdatedAt;
        let modelSelection = prepared.modelSelection;
        diagnosticSessionId = sessionId || normalizedExistingSessionId || diagnosticSessionId;
        let directory = preparedDirectory;
        options = {
            ...options,
            ...(organizationAdmission?.permissionMode === undefined ? {} : { permissionMode, permissionModeUpdatedAt }),
            directoryKind: prepared.directoryKind,
            ...(prepared.runtimeDescriptorV1 ? { runtimeDescriptorV1: prepared.runtimeDescriptorV1 } : {}),
            ...(prepared.sessionCreationTag ? { sessionCreationTag: prepared.sessionCreationTag } : {}),
            ...(prepared.connectedServices ? { connectedServices: prepared.connectedServices } : {}),
            ...(prepared.connectedServicesUpdatedAt !== undefined
                ? { connectedServicesUpdatedAt: prepared.connectedServicesUpdatedAt } : {}),
            ...(prepared.teamCredentialBindings ? { teamCredentialBindings: prepared.teamCredentialBindings } : {}),
            ...(prepared.connectedServiceMaterializationIdentityV1
                ? { connectedServiceMaterializationIdentityV1: prepared.connectedServiceMaterializationIdentityV1 } : {}),
        };
        let managedDirectoryOwner: ReturnType<typeof createManagedSessionDirectories> | null = null;
        let managedAllocation: Readonly<{ allocationId: string; created: boolean }> | null = null;
        let childLaunchSubmitted = false;
        // The relay reads the current runner pid across wrapper-to-runner promotion.
        let trackedRunner: TrackedSession | null = null;
        const hasHostedLaunchResourceCustody = () => trackedRunner?.hostedSession !== undefined;
        const runnerReported = () => trackedRunner?.happySessionMetadataFromLocalWebhook !== undefined;
        const rollbackManagedAllocation = async () => {
            if (!managedDirectoryOwner || !managedAllocation?.created) return;
            try { await managedDirectoryOwner.rollbackFreshSpawn({ ...managedAllocation,
                ...(normalizedExistingSessionId ? { sessionId: normalizedExistingSessionId } : {}),
            }); }
            catch (error) { logger.warn('[DAEMON RUN] Managed directory rollback remains pending', { error }); }
        };

        let spawnResourceCleanupOnExit: (() => void | Promise<void>) | null = null;
        let retainResourcesForUntrackedHostedChild = false;
        let cleanupPendingSessionAttach: (() => Promise<void>) | null = null;
        const launchResourceScope = createProviderLaunchResourceScope({
            onCleanupError: (safeMessage) => {
                logger.warn('[DAEMON RUN] Provider launch cleanup failed', { error: safeMessage });
            },
        });
        const providerDiagnosticRedactionLease = createProviderRedactionLease({
            values: profileResolution.admittedEnvironment?.literalSecretValues ?? [],
        });
        launchResourceScope.setSanitizer(
            providerDiagnosticRedactionLease.redact,
        );
        launchResourceScope.register(
            providerDiagnosticRedactionLease.close,
        );
        const operationContext = requesterRuntime?.bootstrap.savedSecretOperationContext;
        const projectLookupMachineId = requesterRuntime?.bootstrap.attribution.machineId ?? options.machineId ?? params.machineId;
        const launchProject = projectLookupMachineId && !scopedSession ? createSessionBirthProjectLookup({
            credentials: params.credentials, operationContext, machineId: projectLookupMachineId,
            serverId: requesterRuntime?.bootstrap.attribution.serverId, signal: params.signal,
        }) : undefined;
        const pluginRuntimeLease = createSpawnPluginRuntimeLease(launchResourceScope, async registry => {
            const enablement = requesterRuntime
                ? withAccountPluginProjectScopes({}, await (await import('@/plugins/runtime/accountPluginActivationSource')).readCurrentAccountPluginEnablementIntents({
                    credentials: params.credentials, serverUrl: operationContext?.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(),
                    pluginIds: (registry.contributes.pluginDeclarations ?? []).map(plugin => plugin.pluginId), signal: params.signal,
                }))
                : registry.contributes.pluginEnablementById ?? {};
            const scopesByPluginId = Object.entries(enablement).flatMap(([pluginId, fact]) =>
                fact.enabled && fact.projectScope ? [[pluginId, fact.projectScope] as const] : []);
            return await resolveSessionPluginProjectAdmissionV1({ scopesByPluginId, async readAcceptedProjectKey() {
                if (!launchProject || prepared.directoryKind === 'managed') return null;
                try {
                    const project = await launchProject.readAssociation(directory);
                    return project.kind === 'resolved' ? project.projectKey : null;
                } catch (error) {
                    if (error instanceof PromptStackPreparationError) return null;
                    throw error;
                }
            } });
        });
        let launchRetirementOutcome:
            Promise<string | null> | null = null;
        const retireLaunchResources =
            (): Promise<string | null> => {
                launchRetirementOutcome ??= (async () => {
                    try {
                        await launchResourceScope.retire();
                    } catch {
                        return 'startup_retirement_incomplete:exit_cleanup_incomplete';
                    }
                    const pendingAttachCleanup =
                        cleanupPendingSessionAttach;
                    if (pendingAttachCleanup) {
                        try {
                            await pendingAttachCleanup();
                            if (
                                cleanupPendingSessionAttach
                                === pendingAttachCleanup
                            ) {
                                cleanupPendingSessionAttach = null;
                            }
                        } catch (cleanupError) {
                            logger.warn(
                                '[DAEMON RUN] Session attach cleanup failed during startup retirement',
                                {
                                    error:
                                        launchResourceScope.sanitize(
                                            cleanupError,
                                        ),
                                },
                            );
                            return 'startup_retirement_incomplete:exit_cleanup_incomplete';
                        }
                    }
                    return null;
                })();
                return launchRetirementOutcome;
            };

        let committedBirth: Pick<CommittedDaemonLaunchSession, 'sessionId' | 'created' | 'starting'> | null = null;
        const executeLaunch = async (): Promise<SpawnSessionResult> => {
        try {
            const cleanupSpawnResources = async () => {
                const incompleteRetirement =
                    await retireLaunchResources();
                if (incompleteRetirement) {
                    throw new Error(incompleteRetirement);
                }
            };
            type SpawnRefusal = Extract<
                SpawnSessionResult,
                { type: 'error' | 'requestToApproveDirectoryCreation' }
            >;
            const retireRefusedSpawnResources = async (
                result: SpawnRefusal,
            ): Promise<SpawnRefusal> => {
                const incompleteRetirement = await retireLaunchResources();
                if (!incompleteRetirement) return result;

                // Retirement reports its own failure. Keep the launch refusal;
                // a retirement proof requires cleanup to have succeeded.
                if (result.type === 'error' && (
                    result.errorCode === SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT
                    || (result.errorDetail && result.errorDetail.kind !== 'launch_retired')
                )) return result;
                return {
                    type: 'error',
                    errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
                    errorMessage: incompleteRetirement,
                };
            };
            const refuseSpawn = async (
                result: SpawnRefusal,
            ): Promise<SpawnSessionResult> => {
                const cause = result.type === 'error' && result.errorDetail?.kind === 'launch_error'
                    ? result.errorDetail.failureCause : undefined;
                if (cause?.phase === 'workspace') {
                    logger.infoFile('[DAEMON RUN] Workspace preparation refused', {
                        ...(diagnosticOperationId ? { operationId: diagnosticOperationId } : {}),
                        phase: cause.phase, code: cause.code,
                    });
                }
                await rollbackManagedAllocation();
                return retireRefusedSpawnResources(result);
            };

            const requestedSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
            const priorBindingMetadata = persistedProviderResumeState.binding
                ?? options.providerBindingMetadataV1
                ?? null;
            launchPhase = 'plugin_runtime';
            const appliedPluginRuntimeLease = await pluginRuntimeLease.acquire();
            // The Cloud factory owns its execution prerequisites. The daemon needs no local Agent executable.
            const cloudAgentCliAdmission: AdmittedSpawnAgentCliLaunch | undefined = catalogAgentId
                && isCloudRuntimeDescriptor(prepared.runtimeDescriptorV1)
                && readAgentPrimaryRuntime(
                    appliedPluginRuntimeLease.registry.contributes.agentDefinitionsById.get(catalogAgentId)?.richDefinition?.definition,
                )?.cloud === true
                ? { ok: true }
                : undefined;
            recordPreparationPhase('plugin_runtime');
            let profileLaunchEnvironment = profileResolution.environment ?? environmentVariablesValidation.env;
            const transientProfileEnvironmentNames = (profileResolution.admittedEnvironment?.extraEnvironmentVariables ?? [])
                .filter(({ name }) => !Object.hasOwn(environmentVariablesValidation.env, name))
                .map(({ name }) => name);
            let savedSecretEnvironmentNames: readonly string[] = [];
            const admittedPresetSecrets = profileResolution.admittedPreset;
            if (scopedSession) {
                const modelSource = suppliedAccountModel && modelSelection?.v === 2 && modelSelection.ref.source === 'connected_account'
                    ? modelSelection.ref.purpose : undefined;
                const modelSourceService = modelSource && appliedPluginRuntimeLease.registry.contributes.providersByContributionKey?.get(
                    buildQualifiedPluginContributionKey(modelSource.consumer))?.connectedAccountDeclarations?.connectedAccounts
                    .find(account => account.purpose === modelSource.purpose)?.service;
                const refusal = await resolveScopedSessionCredentialRefusal({ agentId: catalogAgentId,
                    ...(modelSourceService ? { modelSourceServiceId: buildQualifiedPluginContributionKey(modelSourceService) } : {}),
                    registry: appliedPluginRuntimeLease.registry, connectedServices: prepared.connectedServices,
                    environmentVariables: profileLaunchEnvironment, suppliedProvider: Boolean(suppliedProvider),
                    grantedSecrets: normalizedExistingSessionId ? undefined : options.secretReferenceOverlay,
                    suppliedSecretNames: normalizedExistingSessionId ? undefined : suppliedStart?.secretEnvironmentNames,
                    startsSession: !normalizedExistingSessionId,
                    teamCredentialBindings: options.teamCredentialBindings, modelSelection,
                    // A Workflow's step or an API key has nobody present to record a Team pick for it at the Home.
                    requesterSignIn: scopedStartAuthorization && ('credentialId' in scopedStartAuthorization.binding
                        || readRestrictedSessionBirthCarrier(scopedStartAuthorization)?.workflowStep) ? 'none'
                        : scopedStartAuthorization?.binding.sealsRequesterSignIn === true ? 'carried' : 'restricted_computer' });
                if (refusal) return await refuseSpawn(refusal);
            } else if (admittedPresetSecrets) {
                const scopeKey = activeAccountSettingsSnapshot?.scopeKey;
                try {
                    const savedSecretEnvironment = await resolveLaunchProfileSavedSecretEnvironment({
                        admitted: admittedPresetSecrets,
                        expectedScopeKey: scopeKey ?? '',
                        operationContext: requesterRuntime?.bootstrap.savedSecretOperationContext,
                        secretSources: appliedPluginRuntimeLease.registry.secretSources,
                        signal: preparationSignal,
                        foregroundSatisfiedSecretRequirementNames: [],
                        ...(allowNativeAccountCredentials ? { machineEnvironment: params.processEnv ?? process.env } : {}),
                    });
                    activeAccountSettingsSnapshot = readLaunchSettings();
                    profileLaunchEnvironment = Object.freeze({ ...profileLaunchEnvironment, ...savedSecretEnvironment });
                    savedSecretEnvironmentNames = Object.keys(savedSecretEnvironment);
                    transientProfileEnvironmentNames.push(...savedSecretEnvironmentNames);
                    providerDiagnosticRedactionLease.add(Object.values(savedSecretEnvironment));
                } catch (error) {
                    if (!(error instanceof LaunchSecretReferenceOverlayError)) throw error;
                    return await refuseSpawn(buildProviderSpawnErrorResult(createLaunchSecretReferenceOverlayProviderErrorV1(
                        error,
                        { sourceProfileId: valuesPresetId },
                    )));
                }
            } else if (options.secretReferenceOverlay) {
                return await refuseSpawn(buildProviderSpawnErrorResult(createProviderErrorV1('provider_settings_invalid')));
            }
            let teamModelRow: NormalizedSessionTeamCredentialLaunch['teamModelRow'] = null;
            const retainedTeamBinding = sessionAttachPayload?.snapshot?.acceptedTeamCredentialBinding;
            // With a pool, or a gateway that spends pools, saved as the model source, the Home's record only says what paid for the last start.
            // The step below decides it anew; a record the person set by picking an account keeps the path here.
            const poolIsModelSource = !scopedSession && modelSelection !== undefined && isSessionModelRefSourceBound(modelSelection.ref)
                && !('source' in modelSelection.ref && modelSelection.ref.source === 'team_resource');
            if (poolIsModelSource && options.teamCredentialBindings?.some(binding => binding.slot.kind === 'provider_model')) {
                options = { ...options, teamCredentialBindings: options.teamCredentialBindings.filter(binding => binding.slot.kind !== 'provider_model') };
            }
            const hasTeamSelection = (modelSelection?.v === 2 && modelSelection.ref.source === 'team_resource')
                || options.teamCredentialBindings?.some(binding => (
                    binding.resourceId !== null
                    && (binding.slot.kind === 'provider_model' || binding.deliveryMode === 'brokered')
                )) || hasTeamResourceConnectedServiceBinding(prepared.connectedServices)
                || (!poolIsModelSource && retainedTeamBinding?.slot.kind === 'provider_model' && retainedTeamBinding.resourceId !== null);
            if (scopedSession && options.managedTargetPlacement) {
                return await refuseSpawn(projectSpawnValidationFailure('credential_scope_denied'));
            }
            // A scoped start's Team picks were decided by its credential refusal above, and its direct picks arrive as
            // grants. The list of a Team's models is read as the person who picked one, never as this Machine's owner.
            const picksTeamModel = (modelSelection?.v === 2 && modelSelection.ref.source === 'team_resource')
                || options.teamCredentialBindings?.some(binding => binding.resourceId !== null && binding.slot.kind === 'provider_model');
            // With Restricted access that sign-in isn't here: the Home answers the signed start once the Session exists.
            if (scopedSession && picksTeamModel && scopedStartAuthorization?.binding.sealsRequesterSignIn === true) {
                scopedTeamCredentials = await readScopedTeamCredentials();
                if (!scopedTeamCredentials) return await refuseSpawn(projectSpawnValidationFailure('team_credential_provider_binding_unavailable'));
            }
            if (hasTeamSelection && (!scopedSession || scopedTeamCredentials)) {
                const credentials = scopedTeamCredentials ?? params.credentials;
                const { homeDomainAction, privateLabelOpen } = createAccountServerActionDeps({ token: credentials.token, credentials });
                try {
                    const normalized = await prepareSessionTeamCredentialLaunch({
                        options: { ...options, ...(modelSelection ? { modelSelection } : {}),
                            ...(normalizedExistingSessionId ? { existingSessionId: normalizedExistingSessionId } : {}) },
                        agentId: catalogAgentId, agentTargetKey: buildBackendTargetKeyV2(effectiveBackendTargetV2),
                        lease: appliedPluginRuntimeLease, homeDomainAction, privateLabelOpen,
                        executionMachineId: options.machineId,
                        acceptedTeamCredentialBinding: retainedTeamBinding,
                        readInstalledTeamCredentialProviderModel: params.readInstalledTeamCredentialProviderModel,
                        ...(params.signal ? { signal: params.signal } : {}),
                    });
                    options = normalized.options;
                    modelSelection = options.modelSelection;
                    teamModelRow = normalized.teamModelRow;
                } catch (error) {
                    if (!(error instanceof SessionTeamCredentialLaunchUnavailableError)) throw error;
                    recordPreparationPhase('team_credential', error);
                    return await refuseSpawn(projectSessionRunnerLaunchAdmissionFailure({
                        kind: 'launch_error', code: error.code, message: error.message, failureCause: error.failureCause,
                    })!);
                }
            }
            // The Provider decision runs before the workspace is created and
            // before any runner bootstrap material is written or the Agent
            // runtime contribution is activated. Cleanup can remove a bootstrap
            // file, but it cannot un-create the workspace or un-activate a
            // runtime, so every refusal this owner can already establish is
            // established first.
            const installedAccountIsCurrent = () =>
                getActiveAccountSettingsSnapshotLifetimeToken() === acpLifetimeToken
                && getActiveAccountSettingsSnapshot()?.scopeKey === resolveAccountSettingsScopeKey(params.credentials);
            const { projectProviderModelsForAccount, resolveManagedPurposeBindingIntent } = params;
            const localAdmittedProjection = !requesterRuntime && !scopedSession && params.machineId
                && projectProviderModelsForAccount && resolveManagedPurposeBindingIntent
                ? {
                    machineId: params.machineId,
                    read: (request, signal, admittedPrimaryCredential) => projectProviderModelsForAccount(request, {
                        getAccountSettingsSnapshot: getActiveAccountSettingsSnapshot,
                        resolveManagedPurposeBindingIntent,
                        resolveManagedPurposeBindingIntentSelection: params.resolveManagedPurposeBindingIntentSelection,
                        observeConnectedAccountSourceModels: params.observeConnectedAccountSourceModels,
                        admittedPrimaryCredential,
                        signal,
                        isCurrent: installedAccountIsCurrent,
                    }),
                } satisfies NonNullable<Parameters<typeof createAccountScopedProviderModelProjectionReader>[0]['localAdmittedProjection']>
                : undefined;
            const preparedProviderRestart = params.preparedProviderRestart;
            if (preparedProviderRestart) {
                modelSelection = preparedProviderRestart.modelSelection;
                const { connectedServicesUpdatedAt } = preparedProviderRestart.purpose;
                if (connectedServicesUpdatedAt !== undefined) options = { ...options, connectedServicesUpdatedAt };
                launchResourceScope.register(preparedProviderRestart.retain());
            }
            // Only the pool's owner decides which of its accounts pays. A start that names another person as
            // its requester runs on what the owner's last start recorded and reads nothing of the pool. A
            // guest's message that wakes the owner's closed Session names nobody: it counts as the owner's start.
            const requesterOwnsPool = requesterAccountId === credentialAccountId;
            const poolConnectedServices = ConnectedServiceBindingsV2Schema.safeParse(options.connectedServices).data ?? null;
            let poolTeamLaunch: Awaited<ReturnType<typeof preparePoolTeamCredentialLaunch>> | null = null;
            if (poolIsModelSource && !preparedProviderRestart && modelSelection) {
                const poolRef = modelSelection.ref;
                const { homeDomainAction, privateLabelOpen } = createAccountServerActionDeps({ token: params.credentials.token, credentials: params.credentials });
                try {
                    const active = requesterOwnsPool ? await readPoolActiveTeamCredential({
                        openHome: async () => ({ token: params.credentials.token, homeDomainAction }),
                        readProviderSettings: () => prepareProviderSettingsForCli({ readSnapshot: readLaunchSettings,
                            operationContext: requesterRuntime?.bootstrap.savedSecretOperationContext, credentials: params.credentials, signal: params.signal }),
                        contributes: appliedPluginRuntimeLease.registry.contributes, ref: poolRef, connectedServices: poolConnectedServices, signal: params.signal })
                        : retainedTeamBinding?.slot.kind === 'provider_model' && retainedTeamBinding.resourceId !== null && retainedTeamBinding.teamId
                            ? { teamId: retainedTeamBinding.teamId, resourceId: retainedTeamBinding.resourceId } : null;
                    if (active) poolTeamLaunch = await preparePoolTeamCredentialLaunch({ active, ref: poolRef,
                        connectedServices: poolConnectedServices, lease: appliedPluginRuntimeLease, homeDomainAction, privateLabelOpen,
                        directory, agentId: catalogAgentId, agentTargetKey: buildBackendTargetKeyV2(effectiveBackendTargetV2),
                        executionMachineId: options.machineId, signal: params.signal });
                } catch (error) {
                    if (!(error instanceof SessionTeamCredentialLaunchUnavailableError)) throw error;
                    recordPreparationPhase('team_credential', error);
                    return await refuseSpawn(projectSessionRunnerLaunchAdmissionFailure({
                        kind: 'launch_error', code: error.code, message: error.message, failureCause: error.failureCause,
                    })!);
                }
                // The Home records it with the new Session. An existing Session is written once this start is admitted.
                if (poolTeamLaunch && !normalizedExistingSessionId) options = { ...options,
                    teamCredentialBindings: [...options.teamCredentialBindings ?? [], poolTeamLaunch.binding] };
            }
            const providerModelSelection = poolTeamLaunch?.modelSelection ?? modelSelection;
            const providerTeamModelRow = poolTeamLaunch?.teamModelRow ?? teamModelRow;
            launchPhase = 'provider_authorization';
            const daemonProviderLaunch = await prepareDaemonProviderLaunch({
                ...(preparedProviderRestart ? { preparedManagedPurpose: preparedProviderRestart.purpose } : {}),
                admittedAgentCliLaunch: cloudAgentCliAdmission,
                agentIsolation: params.agentIsolation,
                signal: params.signal,
                // A scoped Session's requester answered with the model they picked; no Account here can.
                readModelProjection: scopedSession ? undefined : params.readRequesterModelProjection ?? createAccountScopedProviderModelProjectionReader({
                    serverUrl: requesterRuntime?.bootstrap.savedSecretOperationContext.serverHttpBaseUrl
                        ?? resolveServerHttpBaseUrl(),
                    readCredentials: async () => params.credentials,
                    readAccountSettingsSnapshot: async () => requesterRuntime
                        ? requesterRuntime.bootstrap.savedSecretOperationContext.readSnapshot()
                        : readLaunchSettings(),
                    isCurrent: async () => requesterRuntime
                        ? await requesterRuntime.isCurrent()
                        : installedAccountIsCurrent(),
                    localAdmittedProjection,
                }),
                ...(requesterRuntime ? { accountSettingsSnapshot: requesterRuntime.readAccountSettingsSnapshot(),
                    readAccountSettingsSnapshot: () => requesterRuntime.bootstrap.savedSecretOperationContext.readSnapshot(),
                    providerRuntimeHomeDir: requesterRuntime.activeServerDir,
                    savedSecretOperationContext: requesterRuntime.bootstrap.savedSecretOperationContext,
                } : scopedSession ? { accountSettingsSnapshot: suppliedProviderSnapshot,
                    ...(suppliedProvider ? { sessionGrantedSecrets: suppliedProviderSecrets } : {}),
                    ...(suppliedAccountModel ? { suppliedModel: suppliedAccountModel.descriptor,
                        readSessionAccountPorts: () => {
                            const owner = sessionGrantConnectedAccounts?.owner;
                            return owner ? { purposeBindings: owner, connectedAccountRequestAuth: machineRequestAuth,
                                accountAuthority: managedProviderOperationAuthority ? { readCredentials: async () => null, connectedAccountsOwner: owner,
                                    operationAuthority: managedProviderOperationAuthority.forPurposeBindingOwner(owner) } : null }
                                : { accountAuthority: null };
                        } } : {}) } : {}),
                options,
                effectiveBackendTarget: effectiveBackendTargetV2,
                catalogAgentId,
                ...(providerModelSelection ? { modelSelection: providerModelSelection } : {}),
                ...(!preparedProviderRestart && providerTeamModelRow ? { teamModelRow: providerTeamModelRow } : {}),
                profileEnvironmentVariables: profileLaunchEnvironment,
                launchProfileArtifacts: readProfileFacts().artifactsById,
                admittedPresetEnvironment: profileResolution.admittedEnvironment,
                daemonSpawnHooks,
                persistedProviderBinding: priorBindingMetadata,
                normalizedExistingSessionId,
                pluginRuntimeLease,
                launchResourceScope,
                resolveProvidersFeatureEnabled: params.resolveProvidersFeatureEnabled,
                ...(params.resolveManagedPurposeBindingIntent
                    ? {
                        resolveManagedPurposeBindingIntent:
                            params.resolveManagedPurposeBindingIntent,
                    }
                    : {}),
                ...(params.resolveManagedPurposeBindingIntentSelection ? { resolveManagedPurposeBindingIntentSelection: params.resolveManagedPurposeBindingIntentSelection } : {}),
                ...(suppliedAccountModel ? { resolveManagedPurposeBindingIntentSelection: createSuppliedConnectedAccountSelection({
                    connectedServices: ConnectedServicesBindingsIngressSchema.safeParse(prepared.connectedServices).data, credentialKind: suppliedAccountModel.credentialKind }) } : {}),
                managedProviderAccountAuthority: params.managedProviderAccountAuthority,
                connectedAccountRequestAuth: params.connectedAccountRequestAuth,
                purposeBindings: params.activatePurposeBindings ? { activatePurposeBindings: params.activatePurposeBindings } : undefined,
                observeConnectedAccountSourceModels: requesterRuntime ? undefined : params.observeConnectedAccountSourceModels,
                processEnv: params.processEnv ?? process.env,
            });
            recordPreparationPhase('provider_authorization');
            if (!daemonProviderLaunch.ok) {
                return await refuseSpawn(daemonProviderLaunch.result);
            }
            const preparedAgentIsolationIdentity = await prepareDaemonAgentIsolationIdentity({
                hasAgentRuntime: catalogAgentId !== null, prepareAgentIsolationMember: params.prepareAgentIsolationMember,
                requesterWorkAttributionV1: requesterAttribution,
                signal: preparationSignal ?? params.signal,
                ...(prepared.directoryKind === 'managed' ? { managedDirectory: {
                    directory, workspaceRoots: params.agentIsolation?.read()?.workspaceRoots ?? [],
                } } : {}),
            });
            if (!preparedAgentIsolationIdentity.ok) return await refuseSpawn(preparedAgentIsolationIdentity.result);
            let nativeDirectory: Extract<import('@/rpc/handlers/fileSystem/sessionDirectoryEffect').NativeSessionDirectoryResult, { ok: true }> | undefined;
            if (prepared.directoryKind !== 'managed' && preparedAgentIsolationIdentity.requesterNativeIdentity) {
                if (!params.prepareNativeFilesystemEffect) throw new Error('Session native filesystem owner is unavailable');
                const signal = preparationSignal ?? params.signal ?? new AbortController().signal;
                const scm = options.checkoutCreationDraft
                    ? await prepareAdmittedScmEffect({ registry: appliedPluginRuntimeLease.registry }) : undefined;
                const channel = await params.prepareNativeFilesystemEffect({
                    preparedIdentity: preparedAgentIsolationIdentity.requesterNativeIdentity,
                    operationKey: randomUUID(), signal,
                });
                try {
                    scm?.assertCurrent();
                    const target = NativeSessionDirectoryResultSchema.parse(await channel.request({
                        kind: 'session.directory.prepare', request: { directory: { kind: 'path', path: directory },
                            ...(options.checkoutCreationDraft ? { checkoutCreationDraft: options.checkoutCreationDraft } : {}),
                            ...(options.sessionCreationTag ? { sessionCreationTag: options.sessionCreationTag } : {}) },
                        approvedNewDirectoryCreation: options.approvedNewDirectoryCreation ?? true,
                        ...(scm ? { scm: scm.effect } : {}),
                    }));
                    if (!target.ok) {
                        if (requesterAccountId) invalidateVerifiedAgentIsolationMemberReadiness({ accountId: requesterAccountId });
                        return await refuseSpawn(target.result);
                    }
                    nativeDirectory = target;
                    directory = target.directory;
                    options = { ...options, directory, checkoutCreationDraft: undefined,
                        ...(target.checkoutCreated ? { attachMetadataIdentityPolicy: 'replace_with_runtime_identity' as const } : {}) };
                } finally {
                    await closeFilesystemEffectAfterResult(channel.dispose, options.spawnNonce);
                }
            } else {
                // This branch runs filesystem preparation locally. The native
                // branch above resolves home intent in its selected process.
                directory = expandHomeDirPath(directory, params.processEnv ?? process.env);
                if (options.checkoutCreationDraft) {
                    const target = await prepareSessionCreationTarget({
                        request: { directory: { kind: 'path', path: directory },
                            checkoutCreationDraft: options.checkoutCreationDraft,
                            ...(options.sessionCreationTag ? { sessionCreationTag: options.sessionCreationTag } : {}) },
                        env: params.processEnv ?? process.env,
                        signal: preparationSignal ?? params.signal,
                    });
                    if (!target.ok) {
                        return await refuseSpawn(projectSpawnValidationFailure(target.code));
                    }
                    directory = target.directory;
                    options = { ...options, directory, checkoutCreationDraft: undefined,
                        ...(target.checkout ? { attachMetadataIdentityPolicy: 'replace_with_runtime_identity' as const } : {}) };
                }
            }
            managedDirectoryOwner = prepared.directoryKind === 'managed'
                ? createManagedSessionDirectories({ payloadPlacement: preparedAgentIsolationIdentity.payloadPlacement }) : null;
            const managedDirectory = managedDirectoryOwner
                ? await managedDirectoryOwner.prepareForSpawn({
                    directory,
                    sessionCreationTag: options.sessionCreationTag,
                    existingSessionId: normalizedExistingSessionId,
                    existingSessionCreationTag: sessionAttachPayload?.snapshot?.ownerMetadata?.system?.sessionCreationCorrespondenceV1?.sessionCreationTag,
                    freshSessionCreation: options.freshSessionCreation,
                    approvedNewDirectoryCreation: options.approvedNewDirectoryCreation,
                    resumeRequestId: options.executionAuthorization?.requestId,
                })
                : null;
            if (managedDirectory && !managedDirectory.ok) {
                return await refuseSpawn(projectWorkspaceSpawnFailure(managedDirectory.errorCode, 'workspace_managed_missing'));
            }
            if (managedDirectory?.ok) {
                managedAllocation = { allocationId: managedDirectory.allocationId, created: managedDirectory.created === true };
                const identityChanged = directory !== managedDirectory.directory;
                directory = managedDirectory.directory;
                options = {
                    ...options, directory,
                    ...(identityChanged ? { attachMetadataIdentityPolicy: 'replace_with_runtime_identity' } : {}),
                };
            }
            const ensuredDirectory = nativeDirectory ? { ok: true as const, directoryCreated: nativeDirectory.directoryCreated } : managedDirectory?.ok
                ? { ok: true as const, directoryCreated: managedDirectory.directoryCreated === true }
                : await ensureSessionDirectory({
                    directory,
                    approvedNewDirectoryCreation: options.approvedNewDirectoryCreation ?? true,
                });
            if (!ensuredDirectory.ok) {
                logger.debug(
                    '[DAEMON RUN] Session directory setup failed',
                    ensuredDirectory.response.type === 'error'
                        ? {
                            resultType: ensuredDirectory.response.type,
                            errorCode: ensuredDirectory.response.errorCode,
                        }
                        : { resultType: ensuredDirectory.response.type },
                );
                return await refuseSpawn(ensuredDirectory.response);
            }
            const directoryCreated = ensuredDirectory.directoryCreated;
            if (managedDirectory?.ok && options.managedDirectorySeed) {
                if (normalizedExistingSessionId && !options.freshSessionCreation) {
                    return await refuseSpawn({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST,
                        errorMessage: 'Managed directory seeding requires a fresh creation allocation' });
                }
                const seeded = await seedManagedSessionDirectory({
                    activeServerDir: configuration.activeServerDir,
                    allocationId: managedDirectory.allocationId,
                    seed: options.managedDirectorySeed,
                });
                if (!seeded.ok) {
                    return await refuseSpawn(projectWorkspaceSpawnFailure(seeded.errorCode, 'workspace_seed_source_missing'));
                }
            }
            const { controlPluginDevelopment } = params;
            // The folder's own plugins build beside the start, so a stuck build holds none. A plugin whose first build
            // ends after the Agent's tools are prepared is missing from that Session; the plugin list names one that fails.
            if (controlPluginDevelopment) void (async projectRoot => {
                try {
                    const developmentRegistration = await controlPluginDevelopment({
                        kind: 'registerWorkspace',
                        projectRoot,
                    });
                    if (developmentRegistration.kind !== 'status') {
                        logger.debug('[DAEMON RUN] Workspace plugin development registration needs attention', {
                            kind: developmentRegistration.kind,
                            ...(developmentRegistration.kind === 'failed'
                                ? { code: developmentRegistration.code }
                                : {}),
                        });
                    }
                } catch (error) {
                    logger.debug('[DAEMON RUN] Workspace plugin development registration failed', error);
                }
            })(directory);
            recordPreparationPhase('workspace');
            // Resolve the runtime-owned placement once, before either daemon
            // or runner commits the fresh Session. The selected descriptor
            // travels separately from the runner's authority identity.
            let selectedTerminalRequest = resolveTerminalRequestFromSpawnOptions({
                happyHomeDir: configuration.happyHomeDir,
                terminal: options.terminal,
                environmentVariables: profileLaunchEnvironment,
            });
            const executionSurfaces = await resolveBackendExecutionSurfaces(effectiveBackendTargetV2, {
                runtimeRegistry: appliedPluginRuntimeLease.registry,
                agentTarget: options.agentTarget,
                startupRuntimeDescriptorV1: options.runtimeDescriptorV1,
                savedSecretOperationContext: acpOperationContext,
                suppliedAcpDefinition,
            });
            const selectedLaunchEnvironment = Object.fromEntries(Object.entries({
                ...(params.processEnv ?? process.env),
                ...daemonProviderLaunch.options.environmentVariables,
                ...profileLaunchEnvironment,
            }).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
            const terminalPresentation = await resolveDaemonSessionTerminalPresentation(executionSurfaces, {
                cwd: directory,
                requestedHost: resolveSpawnTerminalPresentationHost({ requested: selectedTerminalRequest.requested,
                    platform: process.platform,
                    windowsLaunchMode: options.windowsRemoteSessionLaunchMode ?? options.windowsRemoteSessionConsole,
                    env: params.processEnv ?? process.env }),
                runtimeDescriptorV1: options.runtimeDescriptorV1,
                // This is the admitted selection context, before native auth
                // materialization. The child-environment owner prepares and
                // preserves actual provider unset keys later in this launch.
                launchEnvironment: { values: selectedLaunchEnvironment, unset: [] },
                configuration: { options: Object.fromEntries(Object.entries(options.sessionConfigOptionOverrides?.overrides ?? {})
                    .map(([id, option]) => [id, { value: option.value, updatedAtMs: option.updatedAt }])) },
                needsManagedServer: Boolean(daemonProviderLaunch.attempt ?? daemonProviderLaunch.managedPurpose ?? poolTeamLaunch)
                    || shouldResolveConnectedServiceAuthForSpawn(options)
                    || (options.unlistedTools === 'deny' && options.allowedTools?.length === 0),
            }, normalizedExistingSessionId, params.retainedTerminalRecovery, requesterRuntime || scopedSession
                ? pluginId => openRequesterAccountSettings({
                    registry: appliedPluginRuntimeLease.registry, pluginId, signal: preparationSignal,
                    // Encrypted settings of another person stay closed on this Machine, so no choice of theirs is known here.
                    source: readSessionRequesterPluginSettingsSource(requesterRuntime, preparationSignal),
                }) : undefined);
            if (terminalPresentation.kind !== 'none') {
                const placementRefusal = resolveTerminalHostPlacementRefusal(
                    selectedTerminalRequest.requested, Boolean(prepared.managedTargetPlacement),
                );
                if (placementRefusal) {
                    return await refuseSpawn({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST,
                        errorMessage: placementRefusal.message });
                }
            }
            if (selectedTerminalRequest.requested === 'agent_manager' && terminalPresentation.kind !== 'none') {
                const inventory = await createDefaultTerminalHostAdapterInventory({
                    happyHomeDir: configuration.happyHomeDir,
                    preference: 'agent_manager',
                });
                const admission = resolveTerminalHost({
                    ...inventory, preference: 'agent_manager', platform: { os: process.platform, arch: process.arch },
                });
                if (admission.status === 'disabled') {
                    return await refuseSpawn({
                        type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED, errorMessage: admission.message,
                        errorDetail: { kind: 'terminal_host_unavailable', host: 'agent_manager', reason: 'installation_unavailable' },
                    });
                }
            }
            if (selectedTerminalRequest.requested === 'herdr_core'
                && terminalPresentation.kind !== 'none' && terminalPresentation.kind !== 'managed_terminal') {
                return await refuseSpawn({
                    type: 'error',
                    errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
                    errorMessage: 'Herdr Core hosts Claude sessions that use the unified terminal. Enable it for Claude or choose another terminal host.',
                });
            }
            if (selectedTerminalRequest.requested === 'herdr' && terminalPresentation.kind !== 'none') {
                const context = await prepareHerdrTerminalContext({ happyHomeDir: configuration.happyHomeDir,
                    sessionName: selectedTerminalRequest.herdr.sessionName,
                    ...(normalizedExistingSessionId ? { existingSessionId: normalizedExistingSessionId } : {}),
                    processEnv: selectedLaunchEnvironment });
                selectedTerminalRequest = { requested: 'herdr', herdr: context };
            }
            // A precommitted Session is attached before the runner can publish
            // runtime metadata. Carry the already-resolved Agent identity at
            // birth too; absent descriptor state is the same empty native
            // state the host Session metadata producer uses for a fresh Agent.
            const startupRuntimeDescriptorV1 = terminalPresentation.runtimeDescriptorV1 ?? options.runtimeDescriptorV1
                ?? (catalogAgentId ? { v: 1 as const, agentId: catalogAgentId, agent: {} } : undefined);
            const runnerAgentSessionDescriptor =
                await resolveRunnerAgentSessionDescriptorForLease({
                    target: effectiveBackendTargetV2,
                    lease: appliedPluginRuntimeLease,
                });
            const optionsWithProviderIsolation = {
                ...daemonProviderLaunch.options, directory,
                ...(startupRuntimeDescriptorV1 ? { runtimeDescriptorV1: startupRuntimeDescriptorV1 } : {}),
                ...(terminalPresentation.environmentOverlay ? { environmentVariables: {
                    ...daemonProviderLaunch.options.environmentVariables,
                    ...terminalPresentation.environmentOverlay,
                } } : {}),
                directoryKind: options.directoryKind,
                ...(options.sessionCreationTag ? { sessionCreationTag: options.sessionCreationTag } : {}),
                ...(options.attachMetadataIdentityPolicy ? { attachMetadataIdentityPolicy: options.attachMetadataIdentityPolicy } : {}),
            };
            const providerBindingAttempt: ProviderSpawnAuthorizationAttempt | null = daemonProviderLaunch.attempt;
            const providerAgentTargetKey = daemonProviderLaunch.agentTargetKey;
            const managedProviderBindingAttempt = (
                providerBindingAttempt
                && 'materializeManagedEndpoint' in providerBindingAttempt
            )
                ? providerBindingAttempt
                : null;
            if (
                managedProviderBindingAttempt
                && !runnerAgentSessionDescriptor
            ) {
                return await refuseSpawn(buildProviderSpawnErrorResult(
                    createProviderErrorV1('provider_endpoint_unavailable', {
                        connectionId:
                            managedProviderBindingAttempt.authorization.ticket.connectionId,
                        machineId:
                            managedProviderBindingAttempt.authorization.ticket.machineId,
                    }),
                ));
            }

            // The placed Session's runner process exit (its target authority outlives a Stop's resource retirement).
            let settleSessionTargetRunnerExit: () => void = () => undefined;
            const sessionTargetRunnerExit = new Promise<void>(resolve => { settleSessionTargetRunnerExit = resolve; });
            let sessionTarget: Extract<Awaited<ReturnType<typeof prepareSessionTargetPlacement>>, { ok: true }> | undefined;
            let sessionTargetWorkspace: Readonly<{ hostRoot: string; targetRoot: string }> | undefined;
            let sessionTargetBaseline: WorkspaceManifest | null | undefined;
            let sessionTargetOrigin: SessionProjectFilesOriginV1 | undefined;
            let sessionTargetGitCheckoutPath: string | undefined;
            const sessionTargetKey = optionsWithProviderIsolation.spawnNonce ?? normalizedExistingSessionId ?? randomUUID();


            // Direct Team launch material is disclosed only to an existing
            // Session carrying its Home-accepted Team binding. Every fresh launch
            // commits here and the runner attaches to the exact committed Session.
            let launchExistingSessionId = normalizedExistingSessionId;
            let launchSessionAttachPayload = sessionAttachPayload;
            if (retainedPresetLaunch?.retainedRole && normalizedExistingSessionId && sessionAttachPayload) {
                launchSessionAttachPayload = await retainPresetRoleOnResume({ credentials: params.credentials,
                    sessionId: normalizedExistingSessionId, role: retainedPresetLaunch.retainedRole,
                    attach: sessionAttachPayload, signal: preparationSignal });
            }
            let launchOptions: SpawnSessionOptions = optionsWithProviderIsolation;
            let admittedAgentCliLaunch = cloudAgentCliAdmission;
            let committedLaunchSession: CommittedDaemonLaunchSession | null = null;
            let scopedRequesterRuntime: RequesterSessionRuntimeContext | null = null;
            // A Restricted birth's picked connected accounts, served only from its own grants.
            let lentConnectedAccounts: LentConnectedAccounts = new Map();
            let birthAccountCheckpoint: AccountChangesCheckpoint | undefined;
            if (!normalizedExistingSessionId) {
                if (resolveEffectiveSpawnTerminalRequest(selectedTerminalRequest, terminalPresentation).requested === 'plain') {
                    prestartHost();
                }
                // A definite missing executable must not consume the creation
                // key with a durable row that a later retry can only rejoin.
                // Credential checks still need the Home-accepted Team binding
                // and therefore remain at final child-environment admission.
                // Member executable admission belongs to the native resolver in
                // final child-environment preparation, after launch material exists.
                // The daemon cannot establish presence in that member's private HOME.
                if (!admittedAgentCliLaunch && catalogAgentId && !preparedAgentIsolationIdentity.memberIdentity) {
                    const executable = await validateSpawnAgentCliLaunch({
                        agentId: catalogAgentId, options: optionsWithProviderIsolation,
                        happyHomeDir: configuration.happyHomeDir,
                        processEnv: params.processEnv ?? process.env,
                        profileEnvironmentVariables: { ...profileLaunchEnvironment, ...terminalPresentation.environmentOverlay },
                        allowNativeAccountCredentials,
                        pluginRuntimeRegistry: appliedPluginRuntimeLease.registry,
                        savedSecretOperationContext: acpOperationContext,
                        suppliedDefinition: suppliedAcpDefinition,
                    });
                    if (!executable.ok) return await refuseSpawn({ type: 'error',
                        errorCode: executable.errorCode ?? SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING,
                        errorMessage: executable.errorMessage, errorDetail: executable.errorDetail, agentId: catalogAgentId });
                    admittedAgentCliLaunch = executable;
                }
                // The restricted birth carries no placement.
                const birthFolderId = scopedSession ? undefined : options.sessionCreationCorrespondence?.recipe.organization.folderId;
                const folderRefusal = birthFolderId ? await admitBirthFolderPlacement({
                    credentials: params.credentials, folderId: birthFolderId, machineId: projectLookupMachineId,
                    directory, directoryKind: prepared.directoryKind === 'managed' ? 'managed' : 'path',
                    readProjectAssociation: async () => await launchProject?.readAssociation(directory),
                    readWorkspaceRefs: async () => await launchProject?.readWorkspaceRefs(directory), signal: params.signal,
                }) : null;
                if (folderRefusal) {
                    // The same no-effect refusal the Home returns for a Folder it will not accept.
                    return await refuseSpawn(buildSessionCreationTerminalSpawnErrorResult(
                        { kind: 'session_creation_organization_invalid', code: 'organization_invalid', reason: folderRefusal.errorCode }));
                }
                // Events after the durable birth still belong to the unborn host's recovery.
                birthAccountCheckpoint = params.sessionHost ? params.readAccountChangesCheckpoint?.() : undefined;
                const committed = await commitDaemonLaunchSession({
                    onCommitted: async birth => {
                        // The durable birth now owns any live hold through host admission.
                        stopObservingHostDemand?.();
                        committedBirth = birth;
                        // Retain the committed row's directory even if attach or
                        // native binding preparation refuses before returning.
                        if (managedAllocation && managedDirectoryOwner) {
                            await managedDirectoryOwner.bind({ allocationId: managedAllocation.allocationId, sessionId: birth.sessionId });
                        }
                    },
                    ...(params.prepareNativeTeamCredentialBinding ? { prepareNativeTeamCredentialBinding: async ({ sessionId: committedSessionId, created, binding, spawnActionContext }) => {
                        const model = optionsWithProviderIsolation.modelSelection?.ref;
                        if (!model) throw new SessionTeamCredentialLaunchUnavailableError();
                        return await params.prepareNativeTeamCredentialBinding!({ sessionId: committedSessionId, created, binding,
                            agentTargetKey: model.agentTargetKey, modelId: model.modelId,
                            spawnActionContext,
                            providerSettingsOperationContext: acpOperationContext,
                            signal: optionsWithProviderIsolation.projectSetupOperation?.signal ?? params.signal });
                    } } : {}),
                    ...(requesterRuntime ? {
                        accountSettings: requesterRuntime.readAccountSettingsSnapshot().settings,
                        localBirthMachineId: requesterRuntime.bootstrap.allowNativeAccountCredentials ? requesterRuntime.bootstrap.attribution.machineId : undefined,
                    } : {}),
                    api: params.api,
                    credentials: params.credentials,
                    startingMachineId: requesterRuntime && !requesterRuntime.bootstrap.allowNativeAccountCredentials
                        ? null : params.machineId ?? optionsWithProviderIsolation.machineId,
                    onRestrictedBirthReadiness: params.onRestrictedBirthReadiness,
                    ...(scopedTeamCredentials ? { readRecordedTeamModel: async (id, signal) => (await fetchSessionByIdCompat({
                        reason: 'session-control', token: scopedTeamCredentials!.token, sessionId: id, signal,
                    }))?.acceptedTeamCredentialBinding } : {}),
                    options: optionsWithProviderIsolation,
                    agentId: catalogAgentId,
                    agentIsolation: params.agentIsolation,
                    directory,
                    signal: optionsWithProviderIsolation.projectSetupOperation?.signal ?? params.signal,
                    readProjectPlacement: async () => {
                        if (!requesterRuntime || !await requesterRuntime.isCurrent(params.signal)) return undefined;
                        if (prepared.directoryKind === 'managed') return { projectKey: null };
                        try {
                            return await launchProject?.readPlacement(directory);
                        } catch (error) {
                            if (!(error instanceof PromptStackPreparationError)) throw error;
                            logger.debug('[DAEMON RUN] Project placement unavailable before Session birth', { code: error.code });
                            return undefined;
                        }
                    },
                    ...(agentModeId ? { agentModeId } : {}),
                    ...(typeof agentModeUpdatedAt === 'number' ? { agentModeUpdatedAt } : {}),
                });
                if (!committed.ok) return await refuseSpawn(committed.result);
                committedLaunchSession = committed.session;
                launchExistingSessionId = committed.session.sessionId;
                diagnosticSessionId = committed.session.sessionId;
                launchSessionAttachPayload = committed.session.attachPayload;
                launchOptions = committed.session.options;
                if (committed.session.restrictedEnvironment) {
                    const values = { ...committed.session.restrictedEnvironment };
                    // A Provider's keys and those of the person's own tool servers never reach the Agent.
                    for (const [grants, kept] of [[suppliedProviderGrants, suppliedProviderSecrets],
                        [suppliedStart?.mcp ? listStartToolKeysV1(suppliedStart.mcp) : [], startToolKeys]] as const) {
                        for (const { name, ref } of grants) {
                            const value = values[name];
                            if (value === undefined) continue;
                            kept.set(ref, value);
                            providerDiagnosticRedactionLease.add([value]);
                            delete values[name];
                        }
                    }
                    profileLaunchEnvironment = Object.freeze({ ...profileLaunchEnvironment, ...values });
                    providerDiagnosticRedactionLease.add(Object.values(values));
                }
                if (committed.session.restrictedConnectedServices) lentConnectedAccounts = committed.session.restrictedConnectedServices;
                if (committed.session.restrictedConnectedServices || committed.session.restrictedTeamCredentials) {
                    sessionGrantConnectedAccounts = createSessionGrantConnectedAccounts({
                        grants: committed.session.restrictedConnectedServices ?? new Map(),
                        registry: appliedPluginRuntimeLease.registry,
                        ...(committed.session.restrictedTeamCredentials ? { teamCredentials: committed.session.restrictedTeamCredentials } : {}),
                        reloadController: pluginReloadController });
                }
                if (committed.session.created) {
                    launchResourceScope.register({
                        // Release binding custody on refusal; the result owner
                        // below settles and archives its new Session.
                        onFailure: async () => {
                            if (childLaunchSubmitted) return;
                            await committed.session.releaseNativeBindingOnLaunchFailure?.();
                        },
                        onExit: () => undefined,
                    });
                }
            }

            recordPreparationPhase('session_commit');
            if (poolIsModelSource && requesterOwnsPool && launchExistingSessionId && launchSessionAttachPayload && modelSelection
                && !isSessionPoolTeamAccountCurrent(launchSessionAttachPayload.snapshot?.acceptedTeamCredentialBinding, poolTeamLaunch?.binding ?? null)) {
                const recorded = await writeSessionPoolTeamAccount({ credentials: params.credentials, sessionId: launchExistingSessionId,
                    choice: modelSelection, binding: poolTeamLaunch?.binding ?? null, attach: launchSessionAttachPayload, signal: params.signal });
                launchSessionAttachPayload = recorded.attach;
                modelSelection = recorded.choice;
                launchOptions = { ...launchOptions, modelSelection };
            }
            const retainedRecipe = launchSessionAttachPayload?.snapshot?.ownerMetadata?.system
                ?.sessionCreationCorrespondenceV1?.recipe;
            const inPlaceWorkspace = retainedRecipe?.inPlaceWorkspace
                ?? prepared.retainedInPlaceWorkspace
                ?? launchOptions.sessionCreationCorrespondence?.recipe.inPlaceWorkspace;
            const managedTargetPlacement = optionsWithProviderIsolation.managedTargetPlacement;
            const controllerWorkspace = inPlaceWorkspace?.agent === 'controller' ? inPlaceWorkspace : undefined;
            const controllerWorkspaceAdmission = controllerWorkspace
                ? await admitControllerSessionWorkspace({
                    workspace: controllerWorkspace,
                    target: managedTargetPlacement,
                    resolveToolPolicy: () => resolveControllerWorkspaceToolPolicy(appliedPluginRuntimeLease.registry, catalogAgentId),
                }) : null;
            if (controllerWorkspaceAdmission?.ok === false) return await refuseSpawn(controllerWorkspaceAdmission.result);
            const admittedControllerWorkspace = controllerWorkspaceAdmission?.workspace;
            // The Home has exclusively associated a fresh shared target before guest preparation.
            // Start guest target placement concurrently with host requester custody & connected-services materialization.
            const sessionTargetPlacementPromise = managedTargetPlacement
                ? prepareSessionTargetPlacement({ request: managedTargetPlacement,
                    ...(admittedControllerWorkspace ? { controllerWorkspace: admittedControllerWorkspace } : {}),
                    sessionKey: sessionTargetKey,
                    ...(launchExistingSessionId ? { committedSessionId: launchExistingSessionId } : {}),
                    requesterAccountId,
                    ...(optionsWithProviderIsolation.projectSetupOperation && !optionsWithProviderIsolation.adoptSessionHolder
                        ? { operation: optionsWithProviderIsolation.projectSetupOperation } : {}),
                    holderVersion: configuration.currentCliVersion,
                    readTrustedCallerPid: () => trackedRunner?.pid ?? null,
                    ...(params.openManagedSessionTarget ? { openManagedSessionTarget: params.openManagedSessionTarget } : {}),
                    // A respawn adopting the crashed runner's held Agent keeps that holder as the Session's primary.
                    ...(optionsWithProviderIsolation.adoptSessionHolder ? { primarySocketPath: optionsWithProviderIsolation.adoptSessionHolder.socketPath } : {}),
                    runnerExit: sessionTargetRunnerExit,
                    launchResourceScope }).then(result => {
                    recordPreparationPhase('session_target_placement');
                    return result;
                })
                : null;
            const acceptedTeamBinding = launchSessionAttachPayload?.snapshot?.acceptedTeamCredentialBinding;
            if (acceptedTeamBinding?.slot.kind === 'provider_model' && acceptedTeamBinding.resourceId !== null) {
                logger.infoFile('[DAEMON RUN] Team credential launch binding', {
                    stage: 'session_commit',
                    code: acceptedTeamBinding.deliveryMode === 'brokered' ? 'accepted_brokered_provider_model'
                        : acceptedTeamBinding.deliveryMode === 'vendor-native' ? 'accepted_vendor_native_provider_model' : 'accepted_direct_provider_model',
                    ...(diagnosticOperationId ? { operationId: diagnosticOperationId } : {}),
                    ...(launchExistingSessionId ? { sessionId: launchExistingSessionId } : {}),
                    resourceId: acceptedTeamBinding.resourceId,
                    ...(acceptedTeamBinding.teamId ? { teamId: acceptedTeamBinding.teamId } : {}),
                });
            }
            if (requesterRuntime) {
                const tag = launchOptions.sessionCreationTag;
                // The committed Session's Agent home; it is removed when that Session is deleted.
                const materializationKey = readConnectedServiceMaterializationIdentityFromSpawnOptions(launchOptions)?.id;
                const custody = normalizedExistingSessionId
                    && requesterRuntime.bootstrap.getBoundSessionId() === normalizedExistingSessionId
                    ? await requesterRuntime.bootstrap.bindExistingSession(normalizedExistingSessionId, materializationKey)
                    : launchExistingSessionId && tag
                      ? await requesterRuntime.bootstrap.bindSession(launchExistingSessionId, tag, materializationKey,
                            committedLaunchSession?.created ? {
                                sessionCreatedByCaller: true,
                                ...(committedLaunchSession.machineAccessBindingCommittedFor
                                    ? { machineAccessBindingCommittedFor: committedLaunchSession.machineAccessBindingCommittedFor } : {}),
                                ...(committedLaunchSession.openedBirthMetadata
                                    ? { openedBirthMetadata: committedLaunchSession.openedBirthMetadata } : {}),
                            } : undefined) : null;
                if (!custody) {
                    if (sessionTargetPlacementPromise) await sessionTargetPlacementPromise.catch(() => undefined);
                    return await refuseSpawn(projectDaemonSpawnUnavailable('requester_session_custody_unavailable', 'Requester Session custody unavailable'));
                }
                launchOptions = { ...launchOptions, requesterSessionCredentialFile: custody.path };
                launchResourceScope.register({ onFailure: custody.cleanup, onExit: () => undefined });
            }
            // The start also brought its person's Off and Ask choices, with Restricted access too.
            if (scopedSessionRequester && scopedStartAuthorization) {
                await retainActionChoicesOfRequest({ happyHomeDir: configuration.happyHomeDir, serverId: configuration.activeServerId,
                    binding: scopedStartAuthorization.binding, invocation: readRestrictedSessionBirthCarrier(scopedStartAuthorization)?.invocation });
            }
            // With Full access the person's sign-in came sealed in the start, beside the Session's key. Without a
            // current one the Session runs as on a restricted computer; the installed Account never stands in for it.
            if (scopedSessionRequester && launchExistingSessionId
                && scopedStartAuthorization?.binding.sealsRequesterSignIn === true) {
                scopedRequesterRuntime = await openScopedSessionSignIn({ sessionId: launchExistingSessionId,
                    requester: scopedSessionRequester, authorization: scopedStartAuthorization,
                    materializationKey: readConnectedServiceMaterializationIdentityFromSpawnOptions(launchOptions)?.id,
                    resolveRuntime: params.resolveRequesterSessionRuntimeContext, launchResourceScope, signal: params.signal });
                // Its runner gets the sign-in only in the shared host, which receives what this Machine may read of
                // the person's settings. In a terminal the Session itself has none; its Agent's Actions still do.
                if (scopedRequesterRuntime && sharedSessionHost && runsInSessionHost({ terminalPresentation,
                    terminalRequest: selectedTerminalRequest, options: launchOptions, processEnv: params.processEnv ?? process.env })) {
                    params = { ...params, sessionHost: sharedSessionHost };
                    launchOptions = { ...launchOptions, requesterSessionCredentialFile: requesterSessionCredentialPath({
                        happyHomeDir: configuration.happyHomeDir, sessionId: launchExistingSessionId,
                        attribution: scopedRequesterRuntime.bootstrap.attribution }) };
                }
            }
            recordPreparationPhase('requester_custody');

            const connectedServicesPromise = prepareDaemonConnectedServices({
                preparedAgentIsolationIdentity,
                signal: params.signal,
                ...(requesterRuntime ? { accountSettingsSnapshot: requesterRuntime.readAccountSettingsSnapshot(),
                    activeServerDir: requesterRuntime.activeServerDir,
                    connectedAccountsOwner: requesterRuntime.connectedAccountsOwner,
                    qualifiedConnectedAccountApi: requesterRuntime.qualifiedConnectedAccountApi,
                    isAccountRuntimeCurrent: requesterRuntime.bootstrap.savedSecretOperationContext.isCurrent,
                } : scopedSession ? { accountSettingsSnapshot: null } : {}),
                ...(sessionGrantConnectedAccounts ? { sessionGrantConnectedAccounts } : {}),
                allowNativeAccountCredentials,
                options: launchOptions,
                onCredentialPreflightRefused: transitionLaunch?.credentialRefused,
                transitionAccountAdmission: transitionLaunch?.accountAdmission,
                managedPurpose: daemonProviderLaunch.managedPurpose ?? (poolTeamLaunch ?? undefined),
                normalizedExistingSessionId: launchExistingSessionId,
                requestedSessionId,
                effectiveResume,
                catalogAgentId,
                candidatePersistedSessionFile: prepared.candidatePersistedSessionFile,
                credentials: params.credentials,
                api: params.api,
                ...(params.providerAccountUsageStore
                    ? { providerAccountUsageStore: params.providerAccountUsageStore }
                    : {}),
                connectedServiceRefreshCoordinator: params.connectedServiceRefreshCoordinator,
                createConnectedServiceLaunchAuthGroupCoordinator: params.createConnectedServiceLaunchAuthGroupCoordinator,
                predictiveSwitchGuard: params.predictiveSwitchGuard,
                processEnv: params.processEnv ?? process.env,
                connectedServicesMaterializationBaseDir: params.connectedServicesMaterializationBaseDir,
                pluginRuntimeRegistry: appliedPluginRuntimeLease.registry,
                ...(params.activatePurposeBindings
                    ? { activatePurposeBindings: params.activatePurposeBindings }
                    : {}),
                serverContract:
                    params
                        .resolveSessionSyncPendingInputServerContractResult?.()
                    ?? null,
                repairMissingMaterializationIdentity:
                    params.repairMissingConnectedServiceMaterializationIdentityForSpawn,
            }).then(result => {
                recordPreparationPhase('connected_services');
                return result;
            });

            const [placed, connectedServices] = await Promise.all([
                sessionTargetPlacementPromise,
                connectedServicesPromise,
            ]);
            let connectedServiceCleanupHandledByChildEnv = false;
            if (connectedServices.ok && connectedServices.auth?.cleanupOnFailure) {
                const cleanupOnFailure = connectedServices.auth.cleanupOnFailure;
                launchResourceScope.register({
                    onFailure: async () => {
                        if (connectedServiceCleanupHandledByChildEnv) return;
                        await cleanupOnFailure();
                    },
                    onExit: () => undefined,
                });
            }
            if (connectedServices.ok && connectedServices.auth?.materializationPurposeLease) {
                launchResourceScope.register({
                    onFailure: () => connectedServices.auth?.materializationPurposeLease?.dispose(),
                    onExit: () => connectedServices.auth?.materializationPurposeLease?.dispose(),
                });
            }
            if (placed) {
                if (!placed.ok) return await refuseSpawn(placed.result);
                sessionTarget = placed;
                if (controllerWorkspace && requesterAccountId) {
                    const { agent: _agent, ...workspace } = controllerWorkspace;
                    registerManagedWorkspaceTarget({ workspace, requesterAccountId, target: placed.target });
                }
            }
            if (!connectedServices.ok) {
                return await refuseSpawn(connectedServices.result);
            }
            const connectedServiceAuth = connectedServices.auth;
            // Connected Account credentials materialized into the Agent env or runtime home join
            // this launch's lease, so the runner keeps them out of the transcript.
            if (connectedServiceAuth?.secretValues?.length) {
                providerDiagnosticRedactionLease.add(connectedServiceAuth.secretValues);
            }
            const connectedServiceMaterializationIdentity = connectedServices.materializationIdentity;
            const effectiveOptionsForSpawn = connectedServices.options;
            const effectiveConnectedServicesBindings = connectedServices.effectiveBindings;
            const materializationKey = connectedServices.materializationKey;
            const connectedServiceAuthSessionId = connectedServices.authSessionId;
            const agentPurposeBindingSnapshot =
                connectedServices.qualifiedPurposeBindingSnapshot;
            const requestAuthPurposeBindings =
                connectedServiceAuth?.requestAuthPurposeBindings ?? [];
            const managedPurposeBindings = managedProviderBindingAttempt
                ? managedProviderBindingAttempt.authorization.deployment
                    .implementation.purposeBindings.bindings
                : [];
            const managedPurposes = managedPurposeBindings.map(
                (binding) => binding.purpose,
            );
            const projectFiles = resolveProjectFilesForManagedLaunch({
                inPlaceWorkspace,
                placement: effectiveOptionsForSpawn.managedTargetPlacement?.projectFiles,
                recipe: retainedRecipe?.projectFiles,
            });
            const projectFilesGitAccount = projectFiles?.kind === 'git_clone'
                ? projectFiles.gitAccount
                : undefined;
            let projectFilesScmAuthorization: Exclude<
                ReturnType<
                    typeof deriveScmHostingProviderConnectedAccountPurposeAuthorization
                >,
                null
            > | undefined;
            let projectFilesPurposeBindingSnapshot:
                | Readonly<{
                    purposes: readonly QualifiedConnectedAccountPurposeV1[];
                    bindings: readonly QualifiedConnectedAccountPurposeBindingV1[];
                }>
                | undefined;
            if (projectFilesGitAccount && projectFiles?.kind === 'git_clone') {
                const providers = (
                    appliedPluginRuntimeLease.registry.contributes
                        .scmHostingProviders ?? []
                ).filter((provider) => (
                    provider.pluginId !== undefined
                    && `${provider.pluginId}/${provider.definition.id}`
                        === projectFiles.source.provider.id
                ));
                const authorizations = providers
                    .map(
                        deriveScmHostingProviderConnectedAccountPurposeAuthorization,
                    )
                    .filter((authorization) => authorization !== null);
                const [authorization] = authorizations;
                const signal = preparationSignal
                    ?? params.signal
                    ?? new AbortController().signal;
                if (
                    authorizations.length !== 1
                    || !authorization
                    || !params.resolveManagedPurposeBindingIntentSelection
                ) {
                    return await refuseSpawn(projectSpawnValidationFailure('connected_account_session_binding_unavailable'));
                }
                try {
                    const selection =
                        await params.resolveManagedPurposeBindingIntentSelection({
                            purpose: authorization.purpose,
                            target: {
                                kind: 'account',
                                account: projectFilesGitAccount,
                            },
                            serviceRefs: authorization.serviceRefs,
                            signal,
                        });
                    if (!await selection.isCurrent(signal)) {
                        throw new Error(
                            'project_files_connected_account_selection_unavailable',
                        );
                    }
                    projectFilesScmAuthorization = authorization;
                    projectFilesPurposeBindingSnapshot = {
                        purposes: [authorization.purpose],
                        bindings: [selection.binding],
                    };
                } catch (error) {
                    const failure = projectSpawnValidationFailure('connected_account_session_binding_unavailable');
                    const failureCause = projectSessionRuntimeFailureCause(error, 'client_start', 'session.project_files.connected_account');
                    return await refuseSpawn({ ...failure, errorDetail: { ...failure.errorDetail, failureCause } });
                }
            }
            let sessionPurposeBindingSnapshot:
                ReturnType<
                    typeof composeConnectedAccountSessionPurposeBindingSnapshot
                >;
            try {
                sessionPurposeBindingSnapshot =
                    composeConnectedAccountSessionPurposeBindingSnapshot([
                        ...(agentPurposeBindingSnapshot?.purposes.length
                            ? [agentPurposeBindingSnapshot]
                            : []),
                        ...(managedPurposes.length
                            ? [{
                                purposes: managedPurposes,
                                bindings: managedPurposeBindings,
                            }]
                            : []),
                        ...(projectFilesPurposeBindingSnapshot
                            ? [projectFilesPurposeBindingSnapshot]
                            : []),
                    ]);
            } catch {
                return await refuseSpawn(projectSpawnValidationFailure('connected_account_session_binding_snapshot_invalid'));
            }
            type SessionPurposeBindingLease = ReturnType<
                ConnectedAccountPurposeBindingOwner['activateSessionPurposeBindings']
            >;
            type SessionPurposeBindingActivationResult =
                | {
                    ok: true;
                    lease: SessionPurposeBindingLease;
                }
                | {
                    ok: false;
                    failure: DaemonSpawnStartupReadinessFailure;
                };
            let sessionPurposeBindingLease: SessionPurposeBindingLease | null =
                null;
            const activateSessionPurposeBindings = sessionGrantConnectedAccounts?.owner.activateSessionPurposeBindings
                ?? params.activateSessionPurposeBindings;
            const activateSessionPurposeBindingLeaseAndAgent = async (
                canonicalSessionId: string,
            ): Promise<SessionPurposeBindingActivationResult> => {
                if (
                    sessionPurposeBindingSnapshot.purposes.length === 0
                    || !activateSessionPurposeBindings
                ) {
                    return {
                        ok: false,
                        failure: projectSpawnValidationFailure('connected_account_session_binding_unavailable'),
                    };
                }
                let activatedLease: SessionPurposeBindingLease;
                try {
                    activatedLease =
                        activateSessionPurposeBindings({
                            sessionId: canonicalSessionId,
                            purposes: sessionPurposeBindingSnapshot.purposes,
                            bindings: sessionPurposeBindingSnapshot.bindings,
                            // The composed snapshot carries purposes and bindings only;
                            // direct Team material origins come from the Agent snapshot alone.
                            ...(agentPurposeBindingSnapshot?.directMaterialOrigins?.length
                                ? { directMaterialOrigins: agentPurposeBindingSnapshot.directMaterialOrigins }
                                : {}),
                        });
                    launchResourceScope.register({
                        onFailure: () => activatedLease.dispose(),
                        onExit: () => activatedLease.dispose(),
                    });
                    await connectedServiceAuth?.materializationPurposeLease?.dispose();
                } catch {
                    return {
                        ok: false,
                        failure: projectSpawnValidationFailure('connected_account_session_binding_activation_failed'),
                    };
                }
                if (requestAuthPurposeBindings.length === 0) {
                    return { ok: true, lease: activatedLease };
                }
                const materializedRootDir =
                    connectedServiceAuth
                        ?.requestAuthMaterializedRoot
                        ?.trim() ?? '';
                const requestAuthRegistry =
                    params.connectedAccountRequestAuthRegistry;
                const requestAuthHttpPort =
                    params.connectedAccountRequestAuthHttpPort;
                if (
                    !agentPurposeBindingSnapshot?.requestAuthUses?.length
                    || !materializedRootDir
                    || !requestAuthRegistry
                    || typeof requestAuthHttpPort !== 'number'
                    || !Number.isSafeInteger(requestAuthHttpPort)
                    || requestAuthHttpPort < 1
                    || requestAuthHttpPort > 65535
                ) {
                    return {
                        ok: false,
                        failure: projectSpawnValidationFailure('connected_account_request_auth_unavailable'),
                    };
                }
                try {
                    await activateConnectedAccountRequestAuthForSpawn({
                        materializationId: materializationKey,
                        materializedRootDir,
                        httpPort: requestAuthHttpPort,
                        subject:
                            scopeConnectedAccountSessionPurposeBindingLease({
                                lease: activatedLease,
                                subjectId: activatedLease.subjectId,
                                parentSessionId: canonicalSessionId,
                                modelSourceSessionId: canonicalSessionId,
                                uses:
                                    agentPurposeBindingSnapshot.requestAuthUses,
                                ...(catalogAgentId
                                    && isLegacyServiceKeyedCompatibilityCatalogAgent(
                                        findCatalogEntry(catalogAgentId),
                                    )
                                    ? {
                                        legacyServiceKeyedCompatibility:
                                            true as const,
                                    }
                                    : {}),
                                registerRedaction:
                                    providerDiagnosticRedactionLease.add,
                                transcriptSessionId: canonicalSessionId,
                            }),
                        registry: requestAuthRegistry,
                        launchResourceScope,
                    });
                } catch {
                    return {
                        ok: false,
                        failure: projectSpawnValidationFailure('connected_account_request_auth_activation_failed'),
                    };
                }
                return { ok: true, lease: activatedLease };
            };
            if (sessionPurposeBindingSnapshot.purposes.length > 0) {
                if (!activateSessionPurposeBindings) {
                    return await refuseSpawn(projectSpawnValidationFailure('connected_account_session_binding_unavailable'));
                }
                if (connectedServiceAuthSessionId) {
                    const activation =
                        await activateSessionPurposeBindingLeaseAndAgent(
                            connectedServiceAuthSessionId,
                        );
                    if (!activation.ok) {
                        return await refuseSpawn(activation.failure);
                    }
                    sessionPurposeBindingLease = activation.lease;
                }
            } else if (requestAuthPurposeBindings.length > 0) {
                return await refuseSpawn(projectSpawnValidationFailure('connected_account_request_auth_unavailable'));
            }
            const memberAgentCliLaunch = createMemberAgentCliLaunchContext({
                material: connectedServices.agentLaunchMaterials,
                managedHappierBinaryPath: selectManagedHappierBinaryPath(params.agentIsolation,
                    connectedServices.agentLaunchMaterials?.memberIdentity, params.agentIsolation?.managedHappierBinaryPath),
                signal: params.signal,
            });
            const childEnvironment = await prepareDaemonSpawnChildEnvironment({
                admittedAgentCliLaunch: cloudAgentCliAdmission ?? (memberAgentCliLaunch ? undefined : admittedAgentCliLaunch),
                providerToolPrerequisitesAdmitted: daemonProviderLaunch.providerToolPrerequisitesAdmitted,
                memberAgentCliLaunch,
                savedSecretOperationContext: acpOperationContext,
                readMachineResourcesPolicy: params.readMachineResourcesPolicy,
                options: effectiveOptionsForSpawn,
                existingSessionMetadata: launchSessionAttachPayload?.snapshot?.metadata ?? null,
                sessionAttachPayload: launchSessionAttachPayload,
                resolvedAgentId: catalogAgentId,
                effectiveModelSelection: modelSelection,
                terminal: options.terminal,
                admittedTerminalRequest: selectedTerminalRequest,
                profileEnvironmentVariables: { ...profileLaunchEnvironment, ...terminalPresentation.environmentOverlay },
                transientProfileEnvironmentNames,
                savedSecretEnvironmentNames,
                daemonSpawnHooks,
                pluginRuntimeRegistry: appliedPluginRuntimeLease.registry,
                processEnv: params.processEnv ?? process.env,
                nativeAccountSettings: activeAccountSettingsSnapshot?.settings ?? {},
                allowNativeAccountCredentials,
                withholdSessionAccount: scopedSession,
                connectedServiceAuth,
                connectedServiceMaterializationIdentity,
                providerBindingAttempt,
                managedPurpose: daemonProviderLaunch.managedPurpose,
                retainedConnectedServices: (poolTeamLaunch && poolConnectedServices) || daemonProviderLaunch.retainedConnectedServices,
                managedTarget: controllerWorkspace ? undefined : sessionTarget?.target,
                providerAgentTargetKey,
                providerDiagnosticRedactionLease,
                launchResourceScope,
            });
            recordPreparationPhase('child_environment');
            if (!childEnvironment.ok) {
                return await refuseSpawn(childEnvironment.result);
            }
            connectedServiceCleanupHandledByChildEnv = true;
            if (selectedTerminalRequest.requested === 'herdr_core' && terminalPresentation.kind === 'managed_terminal') {
                try {
                    const core = await admitHerdrCore({ socketPath: resolveHerdrCoreSocketPath({
                        env: buildScopedProcessEnv({
                            baseEnv: params.processEnv ?? process.env,
                            explicitEnv: childEnvironment.extraEnvForChild,
                            unsetEnvKeys: childEnvironment.spawnEnvironment.unsetEnvKeys,
                        }),
                        cwd: directory,
                    }) });
                    // The runtime creates the managed terminal using the admitted endpoint.
                    childEnvironment.extraEnvForChild.HC_SOCKET = core.socketPath;
                } catch (error) {
                    return await refuseSpawn({
                        type: 'error',
                        errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
                        errorMessage: error instanceof Error ? error.message : 'Herdr Core is unavailable on this machine.',
                        errorDetail: resolveTerminalHostUnavailableSpawnErrorDetail(error),
                    });
                }
            }
            const agentLaunchMaterials = childEnvironment.agentLaunchMaterials;
            // A protected requester's runner can't open its Account ACP definition, and a scoped start's runner can't read
            // the definition its start brought: it composes the one this daemon admitted, and reads the material from here at Open.
            const admittedConfiguredAcp = requesterRuntime || suppliedAcpDefinition
                ? childEnvironment.spawnEnvironment.agentCliLaunchSpec?.configuredAcp : undefined;
            if (admittedConfiguredAcp) providerDiagnosticRedactionLease.add([...admittedConfiguredAcp.secretValues]);
            // Resolve/validate the Agent early, but write its private launch
            // carrier only after the Account owner has materialized exact refs.
            const runnerAgentSessionBootstrap = runnerAgentSessionDescriptor
                ? await measureSessionLaunchPhase('runner_bootstrap_selection', { sessionId: diagnosticSessionId }, () => createRunnerAgentSessionBootstrapAuthorization({
                    happyHomeDir: configuration.happyHomeDir,
                    publicReleaseRing: configuration.publicReleaseRing,
                    descriptor: runnerAgentSessionDescriptor,
                    requesterCatalogs: createRequesterLaunchCatalogDemand(requesterRuntime?.bootstrap,
                        options.machineId ?? params.machineId, launchSessionAttachPayload?.snapshot?.metadata,
                        options.capabilitySelection),
                    ...(organizationAdmission?.permissionMode === undefined ? {} : { admittedPermission: {
                        mode: organizationAdmission.permissionMode,
                        ...(permissionModeUpdatedAt === undefined ? {} : { updatedAt: permissionModeUpdatedAt }),
                    } }),
                    // The runner writes this Session's transcript: hand it every secret value this
                    // launch's materializers injected (the lease is complete once the child env is).
                    transcriptSecretValues: providerDiagnosticRedactionLease.values(),
                    ...(startupRuntimeDescriptorV1 ? { launch: {
                        runtimeDescriptorV1: startupRuntimeDescriptorV1,
                        ...projectAgentIsolationSessionBootstrap(params.agentIsolation, agentLaunchMaterials),
                        ...(terminalPresentation.kind === 'managed_terminal' || terminalPresentation.kind === 'provider_attach'
                            ? { terminalHostOwner: 'runtime' as const } : {}),
                        ...(connectedServices.sessionConnectedAccounts ? {
                            sessionConnectedAccounts: [...connectedServices.sessionConnectedAccounts],
                        } : {}),
                        ...(admittedConfiguredAcp ? { configuredAcp: admittedConfiguredAcp.facts } : {}),
                    } } : {}),
                }))
                : null;
            recordPreparationPhase('runner_bootstrap');
            if (runnerAgentSessionBootstrap) {
                launchResourceScope.register(runnerAgentSessionBootstrap.cleanupBootstrapFile);
            }
            const { spawnEnvironment, extraEnv, extraEnvForChild, trackedSpawnOptions, terminalRequest } = childEnvironment;
            if (sessionGrantConnectedAccounts?.accessByServiceId.size) {
                extraEnvForChild[HAPPIER_CONNECTED_SERVICE_ACCESS_ENDS_AT_MS_ENV_KEY] = String(Math.min(
                    ...[...sessionGrantConnectedAccounts.accessByServiceId.values()].map(({ expiresAtMs }) => expiresAtMs)));
            }
            if (sessionTarget?.placement.controllerWorkspace) {
                extraEnvForChild[SESSION_TARGET_PLACEMENT_ENV_KEY] = JSON.stringify(sessionTarget.placement);
            } else if (sessionTarget && effectiveOptionsForSpawn.managedTargetPlacement) {
                // The launch step: this Session's own Agent material and CLI into the target, then the placement to the runner.
                try {
                    let cloneAccountSelection: Awaited<ReturnType<ConnectedAccountPurposeBindingOwner['prepareOperationSelection']>> | undefined;
                    if (projectFilesGitAccount && projectFilesScmAuthorization) {
                        const prepareCloneAccountSelection = requesterRuntime
                            ? requesterRuntime.connectedAccountsOwner.prepareOperationSelection
                            : requesterAccountId === credentialAccountId
                                ? params.prepareConnectedAccountOperationSelection : undefined;
                        if (!prepareCloneAccountSelection) {
                            throw new PluginError({
                                code: 'project_files_connected_account_selection_unavailable',
                                message: 'The selected Git account is unavailable for this Project checkout',
                                retryable: false,
                            });
                        }
                        cloneAccountSelection = await prepareCloneAccountSelection({
                            ...projectFilesScmAuthorization,
                            account: projectFilesGitAccount,
                            operationId: sessionTarget.sessionKey,
                            signal: sessionTarget.signal,
                        });
                    }
                    try {
                    const committedRecipe = launchSessionAttachPayload?.snapshot?.ownerMetadata?.system?.sessionCreationCorrespondenceV1?.recipe;
                    const retainedOrigin = committedRecipe?.projectFilesOrigin;
                    const retainedGitCheckout = committedRecipe?.managedGitCheckout;
                    sessionTargetOrigin = retainedOrigin;
                    const managedPlacement = { ...effectiveOptionsForSpawn.managedTargetPlacement,
                        ...(retainedOrigin?.contentPolicyDigest && !isManagedWorkspaceRefV2(retainedOrigin.sourceWorkspace)
                            ? { projectFilesSourceWorkspace: retainedOrigin.sourceWorkspace } : {}) };
                    const targetPreparationSignal = AbortSignal.any([
                        sessionTarget.signal, ...(preparationSignal ? [preparationSignal] : []), ...(params.signal ? [params.signal] : []),
                    ]);
                    const projectFilesCustody = (signal: AbortSignal) => {
                        if (!requesterAccountId) throw Object.assign(new Error('Requester Sync custody is unavailable'), { code: 'project_requester_authority_unavailable' });
                        return { targetManaged: { managedId: managedPlacement.managedId,
                            ...(effectiveOptionsForSpawn.managedCreation?.controller
                                ? { controller: effectiveOptionsForSpawn.managedCreation.controller } : {}) },
                            requesterAccountId, credentials: params.credentials,
                            openProject: async (request: OpenProjectInputV1) => {
                                const result = await invokeReviewedProjectOpen({ request,
                                    role: SESSION_PROJECT_FILES_OPEN_CHILDREN_V1.target.role,
                                    invokeReviewedChild: effectiveOptionsForSpawn.spawnActionContext?.hostReviewedChild?.invoke,
                                    signal });
                                if (!result.ok) throw Object.assign(new Error(result.error, { cause: result }), {
                                    code: result.errorCode, ...(result.failureCause ? { failureCause: result.failureCause } : {}),
                                    ...(result.details !== undefined ? { details: result.details } : {}),
                                    ...(result.effectAttempted !== undefined ? { effectAttempted: result.effectAttempted } : {}),
                                });
                                return result.opened;
                            },
                            ...(managedPlacement.projectFilesSourceWorkspace ? { sourceWorkspace: managedPlacement.projectFilesSourceWorkspace } : {}),
                            ...(effectiveOptionsForSpawn.spawnActionContext ? { actionContext: effectiveOptionsForSpawn.spawnActionContext } : {}),
                            ...(requesterRuntime ? { bootstrap: requesterRuntime.bootstrap } : {}),
                            ...(preparedAgentIsolationIdentity.requesterNativeIdentity
                                ? { sourceExecutionIdentity: preparedAgentIsolationIdentity.requesterNativeIdentity.requesterIdentity,
                                    sourceHomeServerIdentityId: preparedAgentIsolationIdentity.requesterNativeIdentity.requesterIdentity.homeServerIdentityId } : {}) };
                    };
                    const launch = await deliverSessionTargetLaunch({ target: sessionTarget.target, sessionKey: sessionTarget.sessionKey,
                        sessionId: diagnosticSessionId,
                        runnerEnvironment: extraEnvForChild, onSessionEnd: sessionTarget.onSessionEnd,
                        providerEnvironmentKeys: [...new Set([...(spawnEnvironment.providerEnvKeys ?? []),
                            ...Object.keys(connectedServiceAuth?.env ?? {})])],
                        agent: catalogAgentId ? { id: catalogAgentId, catalog: appliedPluginRuntimeLease.registry } : null,
                        materializedRoot: connectedServiceAuth?.targetMaterializedRoot ?? null,
                        requestAuthMaterializedRoot: connectedServiceAuth?.requestAuthMaterializedRoot ?? null,
                        agentCommand: spawnEnvironment.agentCliLaunchSpec?.command ?? null,
                        agentProgram: spawnEnvironment.agentCliLaunchSpec?.resolvedPath ?? null,
                        workspace: { hostRoot: directory,
                            targetRoot: effectiveOptionsForSpawn.managedTargetPlacement.workspaceRoot },
                        ...(projectFiles === null ? {} : { projectFiles: { selection: projectFiles,
                            ...(retainedOrigin ? { retainedCopyRoot: retainedOrigin.targetWorkspace.rootPath } : {}),
                            ...(retainedGitCheckout?.targetWorkspace.kind === 'managed'
                                && retainedGitCheckout.targetWorkspace.managedId === managedPlacement.managedId
                                ? { retainedGitCheckoutPath: retainedGitCheckout.checkoutPath } : {}),
                            activeServerDir: configuration.activeServerDir,
                            ...(projectFiles?.kind === 'git_clone' && projectFiles.gitHubApp ? {
                                acquireGitHubAppCloneToken: async (selection, signal) => {
                                    const { acquireGitHubAppCloneToken } = await import('@/providers/broker/githubAppCloneCredential');
                                    const operation = effectiveOptionsForSpawn.projectSetupOperation;
                                    const authorization = operation?.externalActionExecutionAuthorization;
                                    const original = operation?.setupAutostart?.parent;
                                    return acquireGitHubAppCloneToken({ selection,
                                        admittedAction: authorization && original?.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1
                                            ? { authorization, input: original.input } : undefined, signal });
                                },
                            } : {}),
                            ...(effectiveOptionsForSpawn.projectSetupOperation
                                ? { onProgress: effectiveOptionsForSpawn.projectSetupOperation.operationProgress.update } : {}),
                            ...(managedPlacement.projectFilesSource ? { projectFilesSource: managedPlacement.projectFilesSource } : {}),
                            ...(managedPlacement.projectFilesSourceWorkspace ? { projectFilesSourceWorkspace: managedPlacement.projectFilesSourceWorkspace } : {}),
                            prepareSource: async request => {
                                const runtime = params.resolveManagedProjectFilesSeed?.();
                                if (!runtime) throw Object.assign(new Error('Managed Workspace Sync is unavailable'), { code: 'workspace_sync_unavailable' });
                                const prepared = await measureSessionLaunchPhase('guest_project_files', { sessionId: diagnosticSessionId }, () =>
                                    prepareManagedSessionProjectFilesSeed({ ...projectFilesCustody(request.signal), ...request, runtime,
                                        sourceRootPath: request.sourceWorkspace.rootPath }));
                                return { ...prepared, targetRootPath: prepared.targetWorkspace.rootPath };
                            },
                            prepareSync: async request => {
                                const runtime = params.resolveManagedProjectFilesSync?.();
                                if (!runtime) throw Object.assign(new Error('Managed Workspace Sync is unavailable'), { code: 'workspace_sync_unavailable' });
                                return await prepareManagedSessionProjectFilesSync({ ...projectFilesCustody(request.signal), ...request, runtime });
                            },
                            onWorkspaceSeed: (baseline, targetWorkspace, preparedContentPolicyDigest) => {
                                sessionTargetBaseline = baseline;
                                if (!sessionTargetOrigin && managedPlacement.projectFilesSourceWorkspace && targetWorkspace) {
                                    const contentPolicyDigest = preparedContentPolicyDigest ?? (managedPlacement.projectFiles
                                        && 'contentPolicy' in managedPlacement.projectFiles
                                        ? managedPlacement.projectFiles.contentPolicy?.policyDigest : undefined);
                                    sessionTargetOrigin = { sourceWorkspace: managedPlacement.projectFilesSourceWorkspace, targetWorkspace,
                                        ...(contentPolicyDigest ? { contentPolicyDigest } : {}) };
                                }
                            },
                            onManagedGitCheckout: checkoutPath => { sessionTargetGitCheckoutPath = checkoutPath; },
                            // The named account, else the requester's own default; the installed Account's only for its own starts.
                            ...(requesterRuntime || requesterAccountId !== credentialAccountId
                                ? { requesterScmAccounts: cloneAccountSelection?.owner ?? requesterRuntime?.connectedAccountsOwner ?? null } : {}),
                            resolveScmRegistry: async signal => {
                                signal.throwIfAborted();
                                const registry = await resolveDefaultScmBackendRegistry({
                                    pluginRuntimeRegistry: cloneAccountSelection
                                        ? {
                                            ...appliedPluginRuntimeLease.registry,
                                            resolveConnectedAccountPurposeBindingOwner: () => cloneAccountSelection.owner,
                                        }
                                        : appliedPluginRuntimeLease.registry,
                                    includeHostingProviders: projectFiles?.kind === 'git_clone',
                                });
                                signal.throwIfAborted();
                                return registry;
                            } } }),
                        agentCliInstall: { env: params.processEnv ?? process.env },
                        signal: targetPreparationSignal });
                    sessionTargetWorkspace = launch.workspace;
                    if (sessionTargetGitCheckoutPath && projectFiles?.kind === 'git_clone'
                        // Without a controller, the computer itself is the checkout's address.
                        && committedRecipe?.managedCreation?.controller && launchExistingSessionId && launchSessionAttachPayload) {
                        const repository = readScmHostingRepositoryIdentity({ ...projectFiles.source.provider,
                            nameWithOwner: projectFiles.source.repository.nameWithOwner });
                        if (repository) {
                            const bootstrap = requesterRuntime?.bootstrap;
                            const targetWorkspace = await retainManagedGitCheckoutWorkspace({ credentials: params.credentials,
                                creation: committedRecipe.managedCreation, checkoutPath: sessionTargetGitCheckoutPath, repository,
                                ...(bootstrap ? { sessionCustody: {
                                    accountId: bootstrap.attribution.accountId,
                                    serverId: bootstrap.homeServerIdentityId ?? bootstrap.attribution.serverId,
                                    serverHttpBaseUrl: bootstrap.serverHttpBaseUrl,
                                    isCurrent: () => bootstrap.isCurrent(targetPreparationSignal),
                                } } : {}), signal: targetPreparationSignal });
                            const retained = await persistSessionManagedGitCheckout({ credentials: params.credentials,
                                sessionId: launchExistingSessionId, checkout: { repository, targetWorkspace,
                                    checkoutPath: sessionTargetGitCheckoutPath } });
                            launchSessionAttachPayload = { ...launchSessionAttachPayload, snapshot: {
                                ...launchSessionAttachPayload.snapshot, ...retained.snapshot,
                            } };
                        }
                    }
                    if (sessionTargetGitCheckoutPath && committedRecipe?.managedTargetPlacement && launchExistingSessionId && launchSessionAttachPayload) {
                        const retained = await persistSessionPlacementCheckout({ credentials: params.credentials,
                            sessionId: launchExistingSessionId, checkoutPath: sessionTargetGitCheckoutPath });
                        launchSessionAttachPayload = { ...launchSessionAttachPayload, snapshot: {
                            ...launchSessionAttachPayload.snapshot, ...retained.snapshot,
                        } };
                    }
                    // Without a copied folder there is no origin to bring changes back to.
                    if (!sessionTargetOrigin && committedLaunchSession && launch.workspace.targetRoot !== managedPlacement.workspaceRoot
                        && (managedPlacement.projectFilesSourceWorkspace || !managedPlacement.projectFilesSource)
                        && (projectFiles === undefined || projectFiles?.kind === 'copy_once')) {
                        const bootstrap = requesterRuntime?.bootstrap;
                        sessionTargetOrigin = await retainImplicitManagedProjectFilesOrigin({ credentials: params.credentials,
                            recipe: committedRecipe, workspace: launch.workspace,
                            ...(managedPlacement.projectFilesSourceWorkspace ? { sourceWorkspace: managedPlacement.projectFilesSourceWorkspace } : {}),
                            ...(bootstrap ? { sessionCustody: {
                                accountId: bootstrap.attribution.accountId,
                                serverId: bootstrap.homeServerIdentityId ?? bootstrap.attribution.serverId,
                                serverHttpBaseUrl: bootstrap.serverHttpBaseUrl,
                                isCurrent: () => bootstrap.isCurrent(targetPreparationSignal),
                            } } : {}), signal: targetPreparationSignal });
                    }
                    if (!retainedOrigin && sessionTargetOrigin && launchExistingSessionId && launchSessionAttachPayload) {
                        const retained = await persistSessionProjectFilesOrigin({ credentials: params.credentials,
                            sessionId: launchExistingSessionId, origin: sessionTargetOrigin });
                        sessionTargetOrigin = retained.origin;
                        launchSessionAttachPayload = { ...launchSessionAttachPayload, snapshot: {
                            ...launchSessionAttachPayload.snapshot, ...retained.snapshot,
                        } };
                    }
                    if (sessionTargetBaseline === undefined && sessionTargetOrigin?.targetWorkspace.kind === 'managed'
                        && sessionTargetOrigin.contentPolicyDigest && launchExistingSessionId) {
                        sessionTargetBaseline = await params.resolveManagedProjectFilesBaseline?.()?.({
                            sessionId: launchExistingSessionId, targetWorkspace: sessionTargetOrigin.targetWorkspace, credentials: params.credentials,
                            contentPolicyDigest: sessionTargetOrigin.contentPolicyDigest,
                            signal: targetPreparationSignal,
                        }) ?? undefined;
                    }
                    extraEnvForChild[SESSION_TARGET_PLACEMENT_ENV_KEY] = JSON.stringify({ ...sessionTarget.placement, launch } satisfies SessionTargetPlacement);
                    } finally {
                        cloneAccountSelection?.dispose();
                    }
                } catch (error) {
                    return await refuseSpawn(projectSessionTargetLaunchFailure(error));
                }
                recordPreparationPhase('session_target_launch');
            }
            const runnerAgentInvocationContext =
                runnerAgentSessionBootstrap
                    ? Object.freeze({
                        cwd: directory,
                        // A Project's secret inputs default to the bindings of the Preset this launch runs on.
                        ...(valuesPresetId ? { profileId: valuesPresetId } : {}),
                        ...(launchOptions.secretReferenceOverlay ? { secretReferenceOverlay: launchOptions.secretReferenceOverlay } : {}),
                        environment: Object.freeze({}),
                        ...(spawnEnvironment.agentCliLaunchSpec
                            ? {
                                agentCliLaunch: bindAgentCliLaunchSpec({
                                    localAgentId:
                                        runnerAgentSessionBootstrap.authorization
                                            .descriptor.agentDeclaration!
                                            .definition.id,
                                    spec: spawnEnvironment.agentCliLaunchSpec,
                                }),
                            }
                            : {}),
                        providerBindingActive: Boolean(
                            spawnEnvironment.providerBindingLaunchHandoff,
                        ),
                        ...(admittedConfiguredAcp ? { configuredAcpLaunch: Object.freeze({
                            definitionId: admittedConfiguredAcp.facts.definitionId,
                            material: admittedConfiguredAcp.material,
                        }) } : {}),
                    })
                    : null;
            const activateConnectedAccountSessionBinding = async (
                canonicalSessionId: string,
            ): Promise<DaemonSpawnStartupReadinessFailure | null> => {
                const activation =
                    await activateSessionPurposeBindingLeaseAndAgent(
                        canonicalSessionId,
                    );
                if (!activation.ok) return activation.failure;
                sessionPurposeBindingLease = activation.lease;
                return null;
            };
            let activateConnectedAccountSessionBindingOnCanonicalSession:
                ((sessionId: string) => Promise<DaemonSpawnStartupReadinessFailure | null>)
                | undefined;
            if (sessionPurposeBindingSnapshot.purposes.length > 0) {
                if (!connectedServiceAuthSessionId) {
                    activateConnectedAccountSessionBindingOnCanonicalSession =
                        activateConnectedAccountSessionBinding;
                }
            }
            const protectedRuntime = requesterRuntime ?? scopedRequesterRuntime;
            const spawnLifecycle = await prepareDaemonSpawnLifecycle({
                ...(agentLaunchMaterials ? { agentLaunchMaterials } : {}),
                ...(effectiveOptionsForSpawn.projectSetupOperation ? { projectSetupOperation: effectiveOptionsForSpawn.projectSetupOperation } : {}),
                ...(protectedRuntime ? { requesterSessionRuntimeContext: protectedRuntime } : {}),
                // One registry lease per spawn: its post-report reconciliation reads this one.
                readSpawnPluginRuntimeRegistry: () => pluginRuntimeLease.currentRegistry,
                onTrackedSessionRegistered: (trackedSession) => {
                    if (options.scopedSessionReopen || normalizedExistingSessionId && !options.freshSessionCreation) trackedSession.reopensSession = true;
                    if (scopedSessionRequester) {
                        trackedSession.scopedSessionRequester = scopedSessionRequester;
                        trackedSession.followedApprovalProfile = followedApprovalProfile;
                        trackedSession.lentConnectedAccounts = lentConnectedAccounts;
                        if (suppliedProvider) trackedSession.lentProvider = { ...suppliedProvider,
                            credentials: [...suppliedProviderSecrets].map(([ref, value]) => ({ ref, value })) };
                        if (suppliedStart?.mcp) trackedSession.startToolKeys = startToolKeys;
                        trackedSession.lentTeamModelMaterial = committedLaunchSession?.restrictedTeamModelMaterial;
                        trackedSession.startSkills = committedLaunchSession?.restrictedStartSkills;
                    }
                    if (sessionGrantConnectedAccounts) trackedSession.lentConnectedAccountsOwner = sessionGrantConnectedAccounts.owner;
                    if (sessionGrantConnectedAccounts?.accessByServiceId.size) {
                        trackedSession.sessionGrantConnectedAccountAccess = sessionGrantConnectedAccounts.accessByServiceId;
                    }
                    if (suppliedAcpDefinition) trackedSession.scopedSessionAgent = suppliedAcpDefinition;
                    const admittedBinding = spawnEnvironment.providerBindingLaunchHandoff?.sessionBindingMetadata;
                    if (normalizedExistingSessionId && admittedBinding
                        && requesterRuntime?.bootstrap.accountEncryptionMode === 'e2ee') {
                        trackedSession.admittedProviderBindingMetadata = admittedBinding;
                    }
                    if (committedLaunchSession?.created) {
                        const { starting, sessionId: startedSessionId } = committedLaunchSession;
                        if (starting) {
                            trackedSession.settleDaemonSessionStarting = () => starting.settle(startedSessionId);
                        }
                        if (committedLaunchSession.launchPlacement) trackedSession.launchPlacement = committedLaunchSession.launchPlacement;
                        trackedSession.committedLaunchOwnerRead = readCommittedLaunchOwnerProof(
                            committedLaunchSession.attachPayload.snapshot?.committedLaunchTuple,
                            { token: params.credentials.token, serverHttpBaseUrl: resolveServerHttpBaseUrl(),
                                sessionId: committedLaunchSession.sessionId },
                        );
                    }
                    if (launchExistingSessionId && launchSessionAttachPayload && (scopedSessionRequester?.start
                        || protectedRuntime?.bootstrap.accountEncryptionMode === 'plain' || trackedSession.committedLaunchOwnerRead)) {
                        retainCommittedTrackedSessionRpcContext(trackedSession, {
                            sessionId: launchExistingSessionId,
                            token: params.credentials.token,
                            serverHttpBaseUrl: resolveServerHttpBaseUrl(),
                        }, launchSessionAttachPayload);
                    }
                    // This is the runtime's admitted Account and OS placement, not a
                    // Session metadata or a later Action caller's path selection.
                    // A Session without a sign-in of its own still belongs to the person who started it, never to this Machine's owner.
                    const secretsAccountId = scopedSession ? scopedSessionRequester?.attribution.accountId : requesterAccountId;
                    if (catalogAgentId && secretsAccountId && (!sessionTarget || controllerWorkspace)) {
                        trackedSession.commandSecretCustody = projectSessionCommandSecretCustody({ accountId: secretsAccountId,
                            daemonAccountId: credentialAccountId, native: preparedAgentIsolationIdentity.requesterNativeIdentity,
                            nativeStateRoot: agentLaunchMaterials?.runtimeHome });
                    }
                    if (pluginRuntimeLease.projectRefusals) trackedSession.pluginProjectRefusals = pluginRuntimeLease.projectRefusals;
                    if (sessionTarget?.placement.controllerWorkspace) {
                        trackedSession.controllerWorkspaceRelaySocketPath = sessionTarget.placement.relaySocketPath;
                    } else if (sessionTarget) {
                        trackedSession.sessionProviderTarget = sessionTarget.target;
                    }
                    trackedRunner = trackedSession;
                    void observeSessionTargetRunnerExit(trackedSession).then(settleSessionTargetRunnerExit);
                    childLaunchSubmitted = true;
                    params.onTrackedSessionRegistered?.();
                },
                runnerAgentSessionBootstrap,
                normalizedExistingSessionId: launchExistingSessionId,
                spawnNonce: effectiveOptionsForSpawn.spawnNonce,
                sessionAttachPayload: launchSessionAttachPayload ?? null,
                extraEnv,
                extraEnvForChild,
                providerBindingLaunchHandoff: spawnEnvironment.providerBindingLaunchHandoff ?? null,
                unsetEnvKeys: spawnEnvironment.unsetEnvKeys,
                processEnv: params.processEnv ?? process.env,
                effectiveConnectedServicesBindings,
                connectedServiceSelectionsEnv: connectedServiceAuth?.env,
                catalogAgentId,
                connectedServiceAuthSessionId,
                sessionDirectory: effectiveOptionsForSpawn.directory,
                materializationKey,
                ...(connectedServiceAuth?.materializedStateObservationBinding
                    ? { materializedStateObservationBinding: connectedServiceAuth.materializedStateObservationBinding }
                    : {}),
                ...(connectedServiceMaterializationIdentity
                    ? { connectedServiceMaterializationIdentityV1: connectedServiceMaterializationIdentity }
                    : {}),
                // Accounts lent to another person's Session aren't this Machine owner's to refresh, switch or withdraw.
                hasConnectedServiceAuth:
                    connectedServiceAuth !== null && !sessionGrantConnectedAccounts,
                ...(activateConnectedAccountSessionBindingOnCanonicalSession
                    ? {
                        activateConnectedAccountSessionBindingOnCanonicalSession,
                    }
                    : {}),
                connectedServiceRefreshCoordinator: params.connectedServiceRefreshCoordinator,
                connectedServiceQuotasCoordinator: params.connectedServiceQuotasCoordinator,
                connectedServiceRuntimeRegistry: params.connectedServiceRuntimeRegistry,
                spawnResourceCleanupByKey: params.spawnResourceCleanupByKey,
                sessionAttachCleanupByKey: params.sessionAttachCleanupByKey,
                setPendingSessionAttachCleanup: (cleanup) => {
                    cleanupPendingSessionAttach = cleanup;
                },
                getSpawnResourceCleanupOnExit: () => {
                    spawnResourceCleanupOnExit ??= launchResourceScope.transfer();
                    return spawnResourceCleanupOnExit;
                },
                onSpawnResourceCleanupArmed: () => undefined,
                deviceLocalSecretStorage: params.deviceLocalSecretStorage,
            });
            cleanupPendingSessionAttach = spawnLifecycle.cleanupPendingSessionAttach;
            recordPreparationPhase('launch_custody');

            let providerCleanupTransferred = false;
            const revalidateManagedProvider = childEnvironment.revalidateManagedProviderBeforeCommit;
            const revalidateProviderBeforeCommit = providerBindingAttempt || revalidateManagedProvider
                ? async (): Promise<SpawnSessionResult | null> => {
                    const providerCommitAuthorization = providerBindingAttempt
                        ? await providerBindingAttempt.revalidateBeforeCommit()
                        : await revalidateManagedProvider?.(preparationSignal ?? params.signal);
                    if (providerCommitAuthorization?.ok === false) {
                        return buildProviderSpawnErrorResult(providerCommitAuthorization.error);
                    }
                    if (providerBindingAttempt && !providerCleanupTransferred) {
                        providerCleanupTransferred = true;
                        const providerCleanupOnExit = providerBindingAttempt.takeCleanupOnExit();
                        launchResourceScope.register(providerCleanupOnExit);
                    }
                    return null;
                }
                : undefined;

            const revalidateLaunchAdmission = async (): Promise<SpawnSessionResult | null> => {
                preparationSignal?.throwIfAborted();
                const refusal = projectSessionRunnerLaunchAdmissionFailure(options.beforeSessionRunnerLaunch
                    ? await options.beforeSessionRunnerLaunch() : true);
                if (!refusal) return null;
                const cause = refusal.errorDetail?.kind === 'launch_error'
                    ? refusal.errorDetail.code : refusal.errorDetail?.kind;
                logger.infoFile('[DAEMON RUN] Spawn launch admission refused', {
                    cause, sessionId, elapsedMs: Math.round(performance.now() - startedAt),
                });
                return await refuseSpawn(refusal);
            };
            recordPreparationPhase('runner_launch');
            const launchResources = params.readMachineResourcesPolicy?.();
            // The launch record's Account: the Machine Account's own stored sign-in only (requester
            // custody and API tokens keep their per-launch read in the Session).
            const sessionHostLaunchIdentity = params.sessionHost && !requesterRuntime && !scopedSession && params.machineId
                ? readStoredCredentialLaunchIdentity(params.credentials) : null;
            const protectedBootstrap = protectedRuntime?.bootstrap;
            const protectedSessionId = protectedBootstrap?.getBoundSessionId();
            const sessionHostProtectedCurrentness = params.sessionHost && protectedBootstrap?.subscribeEncryptionCurrentness
                && protectedSessionId && protectedSessionId === launchExistingSessionId && launchOptions.requesterSessionCredentialFile
                ? {
                    scope: describeProtectedSessionHostAccountCurrentness({
                        sessionId: protectedSessionId, accountId: protectedBootstrap.attribution.accountId,
                        serverId: protectedBootstrap.attribution.serverId, token: protectedBootstrap.credentials.token,
                    }),
                    subscribe: protectedBootstrap.subscribeEncryptionCurrentness,
                } : undefined;
            const requesterSettings = params.sessionHost && protectedRuntime && protectedSessionId
                && protectedSessionId === launchExistingSessionId && launchOptions.requesterSessionCredentialFile
                && (scopedRequesterRuntime
                    || (protectedBootstrap?.accountEncryptionMode === 'e2ee' && protectedBootstrap.allowNativeAccountCredentials)
                    || spawnLifecycle.runnerAgentSessionBootstrapAuthorization?.bootstrap?.launch?.agentIsolationRuntimeHome)
                ? {
                    accountId: protectedRuntime.bootstrap.attribution.accountId,
                    serverId: protectedRuntime.bootstrap.attribution.serverId, sessionId: protectedSessionId,
                    ...(protectedRuntime.bootstrap.homeServerIdentityId
                        ? { homeServerIdentityId: protectedRuntime.bootstrap.homeServerIdentityId } : {}),
                    ...(committedLaunchSession?.launchPlacement && committedLaunchSession.sessionId === protectedSessionId
                        ? { launchPlacement: committedLaunchSession.launchPlacement } : {}),
                    versionFloor: Math.max(admittedRequesterSettings?.settingsVersion ?? 0, options.accountSettingsVersionHint ?? 0),
                    ...(followedApprovalProfile !== undefined ? { approvalProfile: followedApprovalProfile }
                        : suppliedStart?.approvalProfile && suppliedStart.approvalProfile.id === options.approvalProfileId
                            ? { approvalProfile: suppliedStart.approvalProfile } : {}),
                }
                : undefined;
            const subscribeLiveSessionSettings = requesterSettings ? protectedBootstrap?.subscribeLiveSessionSettings : undefined;
            // The caller-demand signal releases speculative warmth only. A retained
            // Start can continue after each of its clients has disconnected.
            const launchSignal = params.signal && preparationSignal
                ? AbortSignal.any([params.signal, preparationSignal])
                : preparationSignal ?? params.signal;
            let spawnResult = await routeSpawnModeAndWaitForWebhook({
                launchSignal,
                ...(onInFlightHostLaunchCancellation ? { onInFlightHostLaunchCancellation: result => {
                    protectedBootstrap?.transferLaunchCleanup();
                    onInFlightHostLaunchCancellation(committedBirth ? { ...result, sessionId: committedBirth.sessionId } : result);
                } } : {}),
                launchCorrelation: { requestId: diagnosticRequestId, operationId: diagnosticOperationId },
                ...(requesterSettings ? { sessionHostRequesterSettings: projectSessionHostRequesterSettings(
                    requesterSettings, protectedRuntime?.readAccountSettingsSnapshot(), effectiveBackendTargetV2, protectedBootstrap?.settingsWithheld,
                ) } : {}),
                ...(sessionHostProtectedCurrentness ? { sessionHostProtectedCurrentness: {
                  ...sessionHostProtectedCurrentness,
                  ...(subscribeLiveSessionSettings ? {
                    subscribeRequesterSettings: (listener: (frame: import('@/session/transport/rpc/localSessionRpcChannel').SessionHostRequesterSettingsFrame) => void) =>
                      subscribeLiveSessionSettings(settings => listener({ settings })),
                  } : {}),
                } } : {}),
                ...(birthAccountCheckpoint && committedLaunchSession?.created ? {
                    sessionHostAccountChangesCheckpoint: { ...birthAccountCheckpoint, sessionId: committedLaunchSession.sessionId },
                } : {}),
                ...(params.sessionHost ? { sessionHost: params.sessionHost, releaseHostHold } : {}),
                ...(sessionHostLaunchIdentity && params.machineId
                    ? { sessionHostLaunchAccount: { ...sessionHostLaunchIdentity, machineId: params.machineId,
                        ...(getActiveAccountSettingsSnapshot()?.settingsVersion === undefined ? {}
                            : { settingsVersion: getActiveAccountSettingsSnapshot()!.settingsVersion }) } } : {}),
                memoryHighBytes: launchResources
                    ? resolveSessionMemoryCeilingBytes(launchSessionAttachPayload?.snapshot?.metadata,
                        launchResources.status === 'ready' ? launchResources.policy.guard : undefined)
                    : prepared.memoryHighBytes,
                readSpawnFailureLimits: params.readSpawnFailureLimits,
                terminalRequest,
                terminalPresentation,
                directory,
                options: launchExistingSessionId
                    ? withoutFreshSessionCreationFields(effectiveOptionsForSpawn)
                    : effectiveOptionsForSpawn,
                trackedSpawnOptions,
                normalizedExistingSessionId: launchExistingSessionId,
                ...(committedLaunchSession?.sessionCreationOutcome
                    ? { sessionCreationOutcome: committedLaunchSession.sessionCreationOutcome }
                    : {}),
                effectiveResume,
                effectiveBackendTargetV2,
                reservedSessionId: typeof sessionId === 'string' ? sessionId : undefined,
                permissionMode,
                permissionModeUpdatedAt,
                agentModeId,
                agentModeUpdatedAt,
                modelSelection,
                directoryCreated,
                extraEnvForChildWithMessage: spawnLifecycle.extraEnvForChildWithMessage,
                unsetEnvKeys: spawnLifecycle.unsetEnvKeys,
                withholdsHostEnvironment: !allowNativeAccountCredentials,
                runnerAgentSessionBootstrapAuthorization:
                    spawnLifecycle
                        .runnerAgentSessionBootstrapAuthorization,
                runnerAgentInvocationContext,
                processEnv: params.processEnv ?? process.env,
                happyHomeDir: configuration.happyHomeDir,
                trackedSessionsByKey: params.trackedSessionsByKey,
                spawnAwaiterByKey: params.spawnAwaiterByKey,
                takeoverAdmission: takeoverAdmission ?? undefined,
                spawnResultResolverByKey: params.spawnResultResolverByKey,
                spawnWebhookTimeoutByKey: params.spawnWebhookTimeoutByKey,
                resolveCanonicalTrackedSessionId: params.resolveCanonicalTrackedSessionId,
                onChildExited: params.onChildExited,
                spawnLifecycleCallbacks: spawnLifecycle.spawnLifecycleCallbacks,
                cleanupSpawnResources,
                logDebug: (message, payload) => logger.debug(message, payload),
                warn: (message) => logger.warn(message),
                sanitizeDiagnosticText: childEnvironment.sanitizeDiagnosticText,
                createStreamingSanitizer: childEnvironment.createStreamingSanitizer,
                revalidateBeforeCommit: async () => {
                    // Preparation and Provider authorization may outlive Stop or
                    // requester custody. Reuse their admission once at physical commit.
                    if (revalidateProviderBeforeCommit) {
                        const providerRefusal = await revalidateProviderBeforeCommit();
                        if (providerRefusal) return providerRefusal;
                    }
                    return await revalidateLaunchAdmission();
                },
                onUntrackedHostedChild: () => {
                    retainResourcesForUntrackedHostedChild = true;
                },
            });
            if (spawnResult.type === 'success') diagnosticSessionId = spawnResult.sessionId || diagnosticSessionId;
            else if (preparedAgentIsolationIdentity.requesterNativeIdentity && requesterAccountId) {
                invalidateVerifiedAgentIsolationMemberReadiness({ accountId: requesterAccountId });
            }
            if (spawnResult.type === 'success' && spawnResult.sessionId && sessionTarget?.placement.primarySocketPath
                && sessionTargetWorkspace) {
                // Files/Git for this Session use its target workspace through the primary Agent's holder.
                const target = sessionTarget.target;
                const signal = sessionTarget.signal;
                registerSessionTargetWorkspace({ sessionId: spawnResult.sessionId, lifetime: signal, primarySocketPath: sessionTarget.placement.primarySocketPath,
                    target: { id: target.id, lifetime: target.lifetime, holderPath: target.holderPath, helperPath: target.helperPath, socketDirectory: target.socketDirectory,
                        exec: command => target.exec(command, signal), openChannel: argv => target.openChannel(argv, signal) },
                    workspace: sessionTargetWorkspace, baseline: sessionTargetBaseline ?? undefined });
            }
            recordPreparationPhase('runner_webhook');
            // Only a start that worked ends the old place: a refused handoff reopens the Session in its sandbox.
            if (prepared.leavesPlacement && spawnResult.type === 'success' && launchExistingSessionId) {
                await persistSessionPlacementEnded({ credentials: params.credentials, sessionId: launchExistingSessionId })
                    .catch(error => logger.warn('[DAEMON RUN] Handed-off Session still names its old sandbox', { sessionId: launchExistingSessionId, error }));
            }
            if (spawnResult.type === 'success' && spawnResult.sessionId && !launchExistingSessionId && managedAllocation && managedDirectoryOwner) {
                try {
                    await managedDirectoryOwner.bind({ allocationId: managedAllocation.allocationId, sessionId: spawnResult.sessionId });
                } catch (error) {
                    // Admission already succeeded. Retain its owner record for
                    // startup tag reconciliation and preserve the true result.
                    logger.warn('[DAEMON RUN] Managed directory binding remains pending', {
                        allocationId: managedAllocation.allocationId, sessionId: spawnResult.sessionId, error,
                    });
                }
            }
            if (spawnResult.type === 'error' && !retainResourcesForUntrackedHostedChild && !hasHostedLaunchResourceCustody()) {
                if (isDefiniteSpawnPreAdmissionRejection(spawnResult.errorCode)) await rollbackManagedAllocation();
                spawnResult = await retireRefusedSpawnResources(spawnResult);
            }
            if (!providerBindingAttempt && !retainResourcesForUntrackedHostedChild
                && (spawnResult.type !== 'error' || !hasHostedLaunchResourceCustody())) {
                await pluginRuntimeLease.release();
            }
            await reportTemplateAcceptedVersionAfterLaunch({ result: spawnResult,
                requester: requesterRuntime?.bootstrap, ownerMetadata: launchSessionAttachPayload?.snapshot?.ownerMetadata,
                signal: preparationSignal });
            return spawnResult;
        } catch (error) {
            if (!childLaunchSubmitted) await rollbackManagedAllocation();
            const creationRefusal = readSessionCreationTerminalSpawnErrorDetail(error);
            const terminalDetail = resolveTerminalHostUnavailableSpawnErrorDetail(error);
            const ownerCause = readSessionRuntimeFailureCause(error, 'client_start');
            const failureCause = ownerCause
                ?? projectSessionRuntimeFailureCause(error, 'client_start', `session.launch.${launchPhase}`);
            const actionFailure = parseActionExecuteFailure(error);
            const errorMessage = launchResourceScope.sanitize(error);
            const rawCauseCode = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
                ? launchResourceScope.sanitize(error.code) : SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED;
            let incompleteRetirement: string | null = null;
            if (!retainResourcesForUntrackedHostedChild && !hasHostedLaunchResourceCustody()) {
                incompleteRetirement =
                    await retireLaunchResources();
            }
            logger.debug('[DAEMON RUN] Session spawn failed after startup preparation', {
                error: errorMessage,
            });
            if (creationRefusal) return buildSessionCreationTerminalSpawnErrorResult(creationRefusal);
            if (error instanceof AcpCatalogUnavailableError && !incompleteRetirement) {
                if (error.reason === 'credentials-unavailable') {
                    const { failureCause } = new ConnectedServicesDefaultUnavailableError(
                        'connected_account_purpose_catalog_unavailable', 'purpose_binding', 'scope-retired',
                    );
                    const refusal = projectSpawnValidationFailure(failureCause.code);
                    return { ...refusal, errorDetail: { ...refusal.errorDetail, failureCause } };
                }
                return projectSpawnValidationFailure(error.code, 'The selected Custom ACP definition is unavailable.');
            }
            if (error instanceof AgentCliNotFoundError && !incompleteRetirement) {
                return { type: 'error', errorCode: error.errorCode, agentId: error.agentId, errorMessage };
            }
            const pluginCodeRefusal = !incompleteRetirement ? projectPluginCodeRefusal(error, { platform: process.platform,
                role: (requesterRuntime?.bootstrap.savedSecretOperationContext.machineAdmission
                    ?? options.spawnActionContext?.machineAdmission)?.role,
                target: requesterAttribution }) : undefined;
            const materialFailure = !incompleteRetirement ? projectAgentIsolationLaunchMaterialFailure(error) : undefined;
            const censusFailure = !incompleteRetirement ? projectAccountPluginCensusLaunchError(error) : null;
            // Retirement already reports its own failure. Keep the startup owner's typed cause in the reply.
            const retirementFallback = ownerCause ? null : incompleteRetirement;
            const launchCause = SessionSpawnLaunchErrorV1Schema.safeParse(pluginCodeRefusal ?? materialFailure ?? censusFailure ?? { kind: 'launch_error',
                code: retirementFallback ? 'STARTUP_RETIREMENT_INCOMPLETE' : rawCauseCode,
                message: retirementFallback ?? errorMessage,
                ...(failureCause && !retirementFallback ? { failureCause } : {}) });
            return {
                type: 'error',
                errorCode: terminalDetail && !incompleteRetirement
                    ? SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED
                    : SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
                ...(actionFailure?.failureCause ? { failureCause: actionFailure.failureCause } : {}),
                ...(actionFailure?.effectAttempted === undefined ? {} : { effectAttempted: actionFailure.effectAttempted }),
                errorDetail: terminalDetail && !incompleteRetirement ? terminalDetail
                    : launchCause.success ? launchCause.data : { kind: 'launch_error',
                        code: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
                        message: retirementFallback ?? errorMessage,
                        ...(failureCause && !retirementFallback ? { failureCause } : {}) },
                errorMessage:
                    retirementFallback
                    ?? (
                        errorMessage.startsWith(
                            'startup_retirement_incomplete:',
                        )
                            ? errorMessage
                            : `Failed to spawn session: ${errorMessage}`
                    ),
            };
        }
        };
        // Only the operation cancellation owner distinguishes a person's Cancel
        // from a disconnected transport or failed target preparation.
        let personCancelled = false;
        const stopObservingCancellation = options.projectSetupOperation?.operationCancellation?.onRequest(() => {
            personCancelled = true;
        });
        try {
            const ended = await executeLaunch();
            // Only this creator's fresh row whose runner never started, or ended without
            // ever reporting, belongs to this settlement. A timeout proves no exit.
            // Host-seeded births settle at their creator; resumed/running Sessions
            // keep their existing runner lifecycle.
            const committed = committedBirth as Pick<CommittedDaemonLaunchSession, 'sessionId' | 'created' | 'starting'> | null;
            if (ended.type !== 'error') return ended;
            const runnerEndedUnreported = ended.errorDetail?.kind === 'launch_error'
                && ended.errorDetail.childExit !== undefined && !runnerReported();
            const runnerGone = (!childLaunchSubmitted || runnerEndedUnreported) && !retainResourcesForUntrackedHostedChild;
            // What a person's Stop ends is stopped, whatever error the stopped step left behind.
            const result: SpawnSessionResult = personCancelled && runnerGone
                && !(ended.errorDetail?.kind === 'launch_error' && ended.errorDetail.code === 'STARTUP_RETIREMENT_INCOMPLETE')
                ? { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.CANCELLED, errorMessage: 'cancelled' } : ended;
            if (!committed) return result;
            if (committed.created && runnerGone) {
                await committed.starting?.settle(committed.sessionId);
                // Another person's Session belongs to them, so this Machine settles it with the start they signed.
                if (scopedSessionRequester) {
                    await addScopedSessionHomeCallProof({ token: params.credentials.token, serverId: configuration.activeServerId,
                        serverHttpBaseUrl: resolveServerHttpBaseUrl() }, committed.sessionId, scopedSessionRequester).catch(() => null);
                }
                const settleLaunch = result.errorCode === SPAWN_SESSION_ERROR_CODES.CANCELLED && personCancelled
                    ? retireExactTerminalControlServiceability({ credentials: params.credentials,
                        sessionId: committed.sessionId, terminalMode: 'plain', expectedPlainRetirement: null, stoppedAt: Date.now() })
                    : settleCommittedSessionLaunchFailure({ token: params.credentials.token,
                        sessionId: committed.sessionId, failure: result });
                await settleLaunch.catch(() => {
                    logger.warn('[DAEMON RUN] Could not record the committed Session launch outcome', { sessionId: committed.sessionId });
                });
                // Same-key Retry needs the admitted managed target. A terminal
                // refusal or a person's Cancel releases its creation scope.
                if (!waitsForAgentSignIn(result.errorCode, options.initialSessionRolesV1)
                    && (!options.managedTargetPlacement || personCancelled || !projectSessionSpawnFailure(result).retryable)) {
                    await archiveSessionOnceInactive({ token: params.credentials.token,
                        sessionId: committed.sessionId,
                        // An automatic restart may already serve this Session; never wait to archive that one.
                        ...(runnerEndedUnreported ? { timeoutMs: 0 } : {}) }).catch(() => {
                        logger.warn('[DAEMON RUN] Could not archive the unstarted Session', { sessionId: committed.sessionId });
                    });
                }
            }
            return { ...result, sessionId: committed.sessionId };
        } finally {
            (committedBirth as Pick<CommittedDaemonLaunchSession, 'starting'> | null)?.starting?.releasePreparation();
            stopObservingCancellation?.();
        }
    } catch (error) {
        logger.warn('[DAEMON RUN] Failed before spawn session work started', {
            hasExistingSessionId: typeof options.existingSessionId === 'string' && options.existingSessionId.trim().length > 0,
            hasResume: typeof options.resume === 'string' && options.resume.trim().length > 0,
            backendTargetKind: resolveConcreteBackendTargetRefV2(options.backendTarget)?.kind ?? null,
        });
        throw error;
    } finally {
        stopObservingHostDemand?.();
        releaseHostHold?.();
        transitionLaunch?.finish();
        takeoverAdmission?.cancel();
    }
}
