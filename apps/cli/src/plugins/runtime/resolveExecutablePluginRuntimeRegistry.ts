import { SEP3415_MCP_EVENTS_PLUGIN_ID_V1 } from '@happier-dev/protocol/mcp/protocol2026V1';
import { declareMachineMcpEvents, readDeclaringMachineMcpEventSources } from '@/mcp/events/declaredMachineMcpEvents';
import { resolveCliRuntimeAssetPath } from '@/packagedRuntime/assets/resolveCliRuntimeAssetPath';
import type { AccountPluginDeclarationCensus } from '@/plugins/availability/accountReads';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { isCanvasEditDecisionPerson } from '@happier-dev/protocol/actions';
import { areServerProfileIdentifiersEquivalent } from '@happier-dev/protocol/features/payload/capabilities/serverIdentityCapabilities';

import { readProjectEffectiveDefinition } from '@/workspaces/projectSetup/projectEffectiveDefinition';
import { readSessionCarriedProjectSetup } from '@/workspaces/projectSetup/projectAcceptedSetup';
import { resolveWorkspaceRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { isManagedWorkspaceRefV2 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { createProjectDotenvPreparation, databaseDiscoveryEnvironmentNames } from '@/workspaces/projectSetup/projectDotenv';
import { readAcceptedWorkspaceRequesterRefusal, resolveProjectSetupAcceptedWorkspace } from '@/workspaces/projectSetup/projectSetupAcceptedWorkspace';
import { validatePath } from '@/rpc/handlers/pathSecurity';
import { currentWorkspaceSource } from '@/workspaces/source/workspaceSource';
import type { RequesterWorkspaceReader, ResolveRequesterWorkspaceReader } from '@/workspaces/projectSetup/projectSetupReadiness';
import { projectRuntimeAccountRowsInput } from '@/workspaces/projectAccountRows';
import { bindWorktreeCheckoutAdmission, type OpenWorktreeCheckout } from './invocation/services/worktreeCheckout';
import { createDatabaseEnginesService } from './lifecycle/contributions/databaseEngines';
import { readCliHasAfterActionAutomationsV1 } from '@/api/actionAutomations';
import { prepareServiceLaunchEnvironments } from './lifecycle/contributions/targetServiceLaunchEnvironments';
import { deploymentUnavailableDiagnostic } from '@/deployments/deploymentFailure';
import { createAccountMachineSourceDeclarationReader } from './invocation/actions/accountMachineSourceDeclarations';
import { resolveAvailableAccountSettings } from '@/settings/accountSettings/resolveAvailableAccountSettings';
import { createProductionPluginSettingsHostFactory } from './invocation/services/settingsHost';
import { createPluginInvocationHostEventsService, createStablePluginEventsBroker, type DeclaredEventHandler, type DeclaredEventSubscriptionRegistration } from './invocation/services/events';
import { resolveAgentAccountSettingsApplicationContext } from './agentPluginSettings';
import { readConfiguredExternalSessionSettings } from '@/session/external/configuredSourceSettings';
import { prepareAgentAuxiliaryNativeOperation } from './agentAuxiliaryNativeOperation';

import type { ManagedExecutableRef } from '@happier-dev/protocol';
import type { ProviderBrokerRetainedCurrentnessInvalidation } from '@/providers/broker/brokerRetainedCurrentnessInvalidation';
import { materializeActionRequestAttributionV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { createCommittedContributedActionDefinitionLister, createCommittedContributedActionInvoker, listRuntimeContributedActionDefinitions } from './invocation/actions/createCommittedContributedActionDeps';
import type { PluginReloadController } from './reload/controller';
import { readResolvedActionContribution } from '@/plugins/projection/registry/actions';
import { derivePluginDaemonContributionRegistrationRights } from '@happier-dev/protocol/plugins/contributions/catalog';
import { resolveProjectNativeAdapter, type ProjectNativeAdapterResolutionV1 } from './lifecycle/contributions/targetProjectNativeAdapters';
import type { ProjectNativeAdapterRoleV1 } from '@happier-dev/protocol/plugins/contributions/projectNativeAdapters';
import type { ResolvedPluginExecutable } from './invocation/services/exec';
import { authorizePluginExecLaunchForHost } from './invocation/services/exec';
import { createHostScmCommandRunner, type ScmCommandRunner } from '@/scm/runtime';
import { createHash, randomUUID } from 'node:crypto';
import type { ExecService } from '@happier-dev/plugin-sdk/exec';
import type { DaemonPluginStoredImageReadRequest } from '@happier-dev/protocol';
import { projectPluginSessionAccessIdentity } from '@happier-dev/protocol/sessions/pluginAccess';
import type { PluginUiReadStoredImageResultV1 } from '@happier-dev/protocol/plugins/ui';
import { readAccountEncryptionCurrentnessForRead } from '@/api/client/accountEncryptionCurrentnessObservation';
import { fetchSessionById } from '@/session/transport/http/sessionsHttp';
import { tryDecryptSessionPresentationMetadataView, resolveSessionMetadataCryptoFromCredentials } from '@/session/transport/encryption/sessionEncryptionContext';
import { sessionMediaToStructuredImageInput, verifySessionStructuredImageInput } from '@/session/attachments/resolveTrustedSessionAttachmentLocalImagePaths';
import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { SharedManagedProviderGatewayBinding } from './invocation/services/managedServicesAdapter';
import type { ManagedServicesInvocationOwner } from './invocation/services/managedServicesAdapter';
import { isCanonicalAbsolutePathInsideRoot } from '@/utils/path/expandHomeDirPath';
import { parseActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { readPluginInvocationRequester, readRequesterAccountActionContext, readRequesterAccountActionTransportContext, resolvePluginInvocationSecretCustody } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { createPluginTokenSessionReadPorts } from '@/session/services/pluginTokenSessionReads';
import type { RpcActionExecutorContext } from '@/rpc/handlers/_actionDispatchAdapter';
import { readRetainedVerifiedExternalActionRequester, retainVerifiedExternalActionRequester } from '@/daemon/agentIsolation/verifiedExternalActionRequester';
import {
    createPluginRuntimeOccurrenceId,
    type PluginRuntimeOccurrenceId,
    type PluginRuntimeSlotOccurrence,
} from './runtimeSlots';
import { retireAccountLifetimePluginPermissionGrantsForPlugin } from './lifecycle/permissions/pluginPermissionGrantListReader';
import {
    pluginSourceCustodyEqual,
    resolvePluginSourceCustody,
    type PluginSourceCustody,
} from './sourceAuthority';
import {
    projectReleaseLessPluginDeclarations,
    type ReleaseLessPluginDeclaration,
} from '@/plugins/availability/releaseLessDeclarations';
import {
    assemblePluginRuntimeActivation,
    type PluginRuntimeActivationRegistryLease,
} from './composition/activationAssembly';
import { assemblePluginRuntimeConsumers } from './composition/consumerAssembly';
import { createCredentialedConnectedAccountAuthenticationHost } from './connectedAccounts/authenticationHost';
import { observePluginConfigurationActivation } from './lifecycle/activation/configuration';
import {
    assembleConnectedAccountRuntime,
    projectConnectedAccountPurposeBindingOwner,
} from './composition/connectedAccountAssembly';
import { createMcpSignInConnectedAccountRegistration } from '@/mcp/oauth/mcpSignInRuntime';
import { assembleAutomationRuntime } from './composition/automationAssembly';
import { createCliHealthCheckSourceSnapshotReader, createCliSavedEnvironmentHealthCheckDefinitionsReader } from '@/session/actions/workflowTriggers';
import { readSavedEnvironmentHealthResults } from '@happier-dev/plugins-machine-services/health-results';
import { createSavedHealthChecksHost } from '@/deployments/healthChecks/savedHealthChecks';
import { closeRemovedEnvironmentNoticesForHost } from '@/deployments/deploymentServiceHealthNotices';
import { resolveServerProfileHomeIdentityId } from '@/server/serverProfiles';
import { HEALTH_CHECK_BUILTIN_PLUGIN_ID_V1 } from '@happier-dev/protocol/deployments/healthCheckV1';
import { publishSavedServiceHealthResult } from '@/deployments/healthChecks/publishServiceHealth';
import { createPluginWebhookHeartbeatClient } from './webhooks/heartbeatClient';
import { createPluginWebhookDaemonPost } from './webhooks/daemonHttp';
import {
    PLUGIN_WEBHOOK_AUTOMATION_REPLY_RECEIPT_PATH_V1,
    PluginWebhookAutomationReplyReceiptRequestV1Schema,
} from '@happier-dev/protocol/plugins/webhooks/deliveryV1';
import { createCurrentDomainEdgeObservation } from '@/deployments/healthChecks/currentDomainEdgeObservation';
import { readAdoptedHealthCheckBatch } from '@/deployments/healthChecks/readAdoptedHealthCheckBatch';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import {
    AutomationEventStoredDefinitionsConflictError,
    createAutomationEventStoredDefinitionsHttpTransportV1,
} from './automations/automationEventAdoptedDefinitionSetHost';
import { isCallerScopedStoredDefinitionsConflictCode } from './automations/automationEventAdoptedDefinitionSet';
import type { AutomationEventSourcesListTransportV1 } from '@happier-dev/protocol';
import { attestRetainedManagedProvider } from './composition/retainedProviderAssembly';
import type { PreparedPluginDevelopmentActivationGraph } from '@/plugins/authoring/sourceModule';
import {
    BUNDLED_FIRST_PARTY_PLUGIN_METADATA,
} from '../projection/registry/sources/generatedBundledPluginManifests';
import { createMergedContributionRegistry, createResolvedContributionRegistry } from '../projection/registry/createResolvedContributionRegistry';
import { resolveMergedContributionRegistry } from '../projection/registry/createResolvedContributionRegistry';
import { projectManifestAgentAcpCatalogPreflight, projectManifestAgentContribution } from '../projection/registry/projectManifestAgentContribution';
import { projectNativeAgentCliRuntimeDescriptor } from '../projection/registry/agentCliMetadata';
import { resolveAgentContributionQualifiedId, resolveAgentRoutingId } from '../projection/registry/agentRoutingIdentity';
import {
    projectAgentCliAuthCatalogEntry,
    projectAgentCliSessionCommandCatalogEntry,
    projectAgentConnectedAccountLaunchCatalogEntry,
    projectAgentDaemonSpawnHooksCatalogEntry,
    projectAgentExperimentalVendorResumeSupportCatalogEntry,
    projectAgentPreflightSessionControlsCatalogEntry,
    projectAgentProviderCliAttachCatalogEntry,
    projectAgentSessionStartupCatalogEntry,
    projectAgentTerminalPromptSubmitVerificationCatalogEntry,
} from '../projection/registry/agentCatalogEntryHooks';
import {
    dropTargetedContributionAdmissionDiagnostics,
} from '../projection/registry/targetedContributions';
import { createTargetedAdmissionLifecycle } from './composition/targetedAdmissionLifecycle';
import type {
    ResolvedCatalogEntry,
    ResolvedContributionRegistry,
    ResolvedManagedProviderRuntime,
    ResolvedProviderCatalogParsers,
    ResolvedProviderContribution,
    ResolvedProviderUsageParsers,
} from '../projection/registry/types';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { arePluginMachineMaterializationRefsEqual, arePluginMachineExecutionOriginsEqual } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import { resolvePluginMachineExecutionOrigin } from './resolvePluginMachineExecutionOrigin';
import { createPluginContributionIdentity } from '@happier-dev/protocol/plugins/contribution-identity';
import { evaluatePluginFinalPolicy } from '@happier-dev/protocol/plugins/actions/policy';
import { isDynamicPluginResourceContributionV2 } from '@happier-dev/protocol/plugins/contributions/v2';
import { McpDetectedProviderV1Schema } from '@happier-dev/protocol/mcp/servers/daemonRpcV1';
import { normalizePluginAccountCollectionContractsV1 } from '@happier-dev/protocol/plugins/data/collectionsV1';
import { PluginMachineMaterializationRefV1Schema } from '@happier-dev/protocol/plugins/availability/materializationRefV1';
import { TargetActionApprovalReplayPlacementV1Schema } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';
import { resolveProviderManagedRuntimeDeclarationV1,
    resolveProviderManagedRuntimeFromContributionV1, createProviderManagedPurposeBindingsEqualityKeyV1, createProviderManagedRuntimeBindingEqualityKeyV1 } from '@happier-dev/protocol/providers/contributions';
import { resolveAttentionDeliveryPolicyDecision } from '@happier-dev/protocol/account/settings/attentionDeliveryPolicyDecision';
import { createCredentialedAccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import { createPluginNativeNotificationDelivery } from '@/notifications/activity/pluginNativeNotificationDelivery';
import { resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { acquireRequesterAccountEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentnessObservation';
import { createDeploymentTelemetryHost } from '@/deployments/telemetry/collectorHost';
import { createCollectorDatabaseFindingDemand, readCollectorDatabaseBindings } from '@/deployments/telemetry/readCollectorDatabaseBindings';
import { readInstalledCollectorCaddy } from '@/deployments/telemetry/collectorDomainBridge';
import { QualifiedConnectedAccountPurposeBindingsV1Schema, qualifiedPurposeKey } from '@happier-dev/protocol/connect/connected-account-purpose-bindings';
import { SessionExecutionTargetV1Schema } from '@happier-dev/protocol/sessions/creation/sessionExecutionTargetV1';
import type { QualifiedConnectedAccountPurposeBindingsV1, ConnectedAccountRequestAuthUseV1, ProviderRuntimeBindingBasisV1, PluginContributionIdentityV1, PluginMachineExecutionOriginV1, PluginMachineMaterializationRefV1, TargetActionApprovalReplayPlacementV1, NormalizedPluginAccountCollectionContractV1, PluginCollectionCandidatePreparationBindingV1, PluginCollectionContractRefV1, PluginReleaseRefV1, PluginUiArtifactDigestV1, PluginResourceContextV1, PluginActionPresentUserGatePolicy } from '@happier-dev/protocol';
import { ProviderRuntimeBindingBasisV1Schema } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import { readContributedProviderCatalogParserIds, readContributedProviderUsageParserIds } from '@happier-dev/protocol/plugins/contributions/catalog';
import type { DaemonMcpServersDetectWarningV1, HostSemanticEventV1 } from '@happier-dev/protocol';
import type { HostStructuredMessageDescriptorV1 } from './invocation/services/structuredMessageDescriptor';
import type { CurrentMachineExecutionOriginContext } from '@/api/machine/resolveCurrentMachineExecutionOriginContext';
import { projectExternalActionRequesterHttpAuthorization, type ExternalActionHomeBinding } from '@/api/externalActionExecutionAuthorization';
import { selectHostRequesterWorkspaceIdentity } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';

import {
    activatePluginRuntimeRegistry,
    type ActivatedPluginRuntimeRegistry,
} from './lifecycle/manager';
import {
    createBundledActivationSourceResolver,
    createRuntimeBundledActivationSourceResolver,
    resolveBundledActivationSourceRepoRoot,
} from './bundledActivationSource';
import { createPluginActivationSourceResolver } from './pluginActivationSource';
import { resolveAccountPluginActivationSources, type AccountPluginActivationSourcesInput } from './accountPluginActivationSource';
import { getResolvedContributionRegistry } from '../projection/registry/builtIn/snapshot';
import type {
    PluginDaemonModuleNamespace,
    PreparedPluginActivationGraph,
    ResolvedPluginHookHandler,
} from './types';
import type { PluginActivationSource } from './activationSources';
import {
    projectAdmittedBackgroundServicePlugin,
    type AdmittedBackgroundServicePlugin,
} from './lifecycle/contributions/backgroundServiceProcessSource';
import {
    collectActivationTargets,
    deriveActivationTargetRegistrationRights,
    isAutomaticActivationSuppressedByMachineRoles,
    shouldActivateTargetOnEventDemand,
    type ActivationTarget,
} from './lifecycle/activation/targets';
import {
    createDeclarativeAcpAgentRuntimeRegistry,
    createTargetAgentRuntimeRegistry,
} from './lifecycle/contributions/targetAgents';
import type {
    AgentExternalSessionsManagedEndpointReadHost,
} from '@/session/external/agentExternalSessionsInvocation';
import type {
    ManagedServiceSessionBaseUrlResolver,
    ManagedServiceSessionClientAccessResolver,
} from './invocation/services/managedServiceEndpointProjection';
import type {
    ExternalSessionPluginAdmissionOwner,
} from '@/session/actions/externalSessions/pluginExternalSessionAdmissionOwner';
import { createTargetVoiceSpeechRegistry } from './lifecycle/contributions/targetVoiceSpeech';
import { createTargetComposerAttachmentRegistry } from './lifecycle/contributions/targetComposerAttachments';
import { createTargetComposerReferenceRegistry } from './lifecycle/contributions/targetComposerReferences';
import { createTargetSecretSources, type SecretSourceCallOptionsV1 } from './lifecycle/contributions/targetSecretSources';
import { assertVoiceSpeechHttpRecipient, assertVoiceSpeechPlaintextDestinationLocal } from './lifecycle/contributions/voiceSpeechHttpPolicy';
import { projectTargetProviderRuntimes } from './lifecycle/contributions/targetProviders';
import { buildTargetActionInvocationRegistry } from './invocation/buildTargetActionRegistry';
import { createDeploymentTargetRoleAdmissionHost } from '@/deployments/targets/createDeploymentTargetRoleAdmissionHost';
import { createDeploymentDatabasesInvocationServicesForHost } from '@/deployments/targets/createDeploymentDatabasesInvocationServicesForHost';
import { createDynamicResourceActionBinding } from './invocation/services/resourceActions';
import { executeContributedAction, isGuestAgentPluginChild, type ClientContributedActionExecutor } from './invocation/actions/executeContributedAction';
import { createHostContributedActionInvoker } from './invocation/actions/hostContributedActionInvoker';
import {
    resolveCurrentSessionCapabilityBinding,
    resolveCurrentSessionUiBinding,
} from '@/session/presentation/currentSessionUiBindings';
import { readStoredCredentials, type StoredCredentials } from '@/persistence';
import { materializePluginSessionAttachment } from '@/session/attachments/materializePluginSessionAttachment';
import { readAccountIdFromToken, sameAccountSignIn } from '@/cloud/decodeJwtPayload';
import { canUseLocalRuntimeAccount, carriesNonLocalRequesterAuthority, hasInstalledRuntimeAccountCustody, hasOriginalRuntimeAccountAuthorities, readAdmittedActionRequesterAccountId, type RequesterWorkAttributionV1 } from '@/daemon/lifecycle/requesterWorkAttribution';
import { bindDaemonDesignRenderAction } from '@/daemon/browser/sidecar/designRenderRoute';
import type { DaemonRuntimeActionExecutor } from '@/daemon/runtimeActionExecutor';
import { createManagedProviderAuthorityError, type ManagedProviderRefusalPredicate } from '@/daemon/agentRuntime/managedProviderAuthorityError';
import type { RuntimeActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { type SavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { createActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { formatQualifiedPluginActionId, parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { isEnvironmentIssuesReadAdmissionV1, isSelectedDeploymentDatabaseReadV1, projectDeploymentReadAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { DATABASE_ACCESS_READ_ACTION_ID_V1, DATABASE_PLUGIN_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { DATABASE_CAPTURE_RESOURCE_REF_V1, DATABASE_CONNECTION_RESOURCE_ID_V1 } from '@happier-dev/protocol/databases/databaseResourceIdentityV1';
import { isRestrictedDeploymentCarrierCodecV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { DatabaseAccessReadResultV1Schema } from '@happier-dev/plugin-sdk/database';
import { createPluginSessionsInventory } from '@/session/services/pluginSessionsInventory';
import { executePluginSessionMessageAction } from '@/session/services/executePluginSessionMessageAction';
import { createAgentExternalSessionsExecutionSurface } from '@/agent/runtime/registry/agentExternalSessionsExecutionSurface';
import {
    createCurrentGlobalExternalSessionsAuthorBinding,
    createCurrentGlobalExternalSessionsAuthorService,
} from '@/session/external/currentGlobalAuthorService';
import { createContributionOwnedManagedServiceEndpointReadHostCache } from '@/session/external/contributionOwnedManagedServiceEndpointRead';
import {
    resolveHostApplicableExternalSessionsPublicScopes,
    type CurrentGlobalExternalSessionsRouter,
} from '@/session/external/currentGlobalRouting';
import type { ExternalSessionHostOperationOwner } from '@/session/external/hostOperationOwner';
import {
    createPluginSessionHandleCapabilitiesFactory,
} from '@/session/services/pluginSessionHandleCapabilities';
import { createUnavailablePluginServices } from './invocation/services/unavailable';
import { projectOrdinaryPluginSessionLiveCapabilities } from './context/session/ordinaryPluginSessionLiveCapabilities';
import {
    createCliActionExecutorFromCredentials,
    type CliActionMachineAdmissionTransport,
} from '@/session/actions/createCliActionExecutorFromCredentials';
import {
    createProductionPluginInvocationServiceOwners,
    type ManagedProviderRuntimeInvocationServices,
} from './invocation/services/production';
import { createAccountPluginSettingsRecordStorage } from './context/accountPluginSettingsRecordStorage';
import type {
    PluginAccountSettingsRecordAdapter,
} from './invocation/services/settings';
import { createStablePluginComposerContentOwner } from './invocation/services/composerContent';
import { projectContributedActionExecuteResult, type InvokeContributedAction } from './invocation/services/actions';
import { createRequesterActionsHostExecutor } from './invocation/services/requesterActions';
import type { StableTargetedContributionsOwner } from './invocation/services/targetedContributions';
import { createManifestTargetedContributionsService, mergeTargetedContributionManifestDeclarations, resolveManifestTargetedContributions, type TargetedContributionManifestSnapshot } from '@happier-dev/cli-common/plugins/registration';
import { createCredentialedTargetActionCurrentIntent } from '@/session/actions/approvals/credentialedTargetActionCurrentIntent';
import { invokeAccountMachineSourceAction, resolveAccountMachineSourceActionMachine } from './invocation/actions/accountMachineActionTransport';
import {
    createStablePluginDaemonDatabaseHost,
    type PluginDaemonDatabaseLimitsPolicy,
    type PluginDaemonDatabasePreparedContract,
    type PluginDaemonDatabaseQuiescence,
    type PluginDaemonDatabaseRuntimeProjection,
} from './context/daemonDatabase';
import {
    createAccountPluginDataStorageHost,
    type CollectionMigrationCandidateHandle,
    type AccountPluginDataStorageHostDependencies,
} from './context/accountPluginDataStorage';
import { processAccountPluginWriterClaims } from './context/accountWriterClaims';
import type { CliServerFeaturesSnapshot } from '@/features/featureDecisionService';
import {
    collectResolvedGeneratedReactNativeCollectionMigrationArtifactOwners,
    findGeneratedReactNativeCollectionMigrationsModule,
} from '../projection/registry/ui/generatedUiArtifactOwners';
import {
    resolveManifestHostAccessRequests,
    resolveManifestHostAccessRequestsForQualifiedContribution,
    resolvePluginManifestHostAccessRequests,
} from './hostAccess/manifestRequests';
import { createPluginResourceAccountStorageResolver, projectPluginResourceHostAccessSelections } from './hostAccess/resolve';
import type { StablePluginConnectedAccountsOwner } from './invocation/services/connectedAccounts';
import type { StablePluginNotificationsOwner } from './invocation/services/notifications';
import type { ConnectedAccountPurposeBindingOwner } from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import type {
    QualifiedConnectedAccountEstablishedRuntimeOwner,
} from '@/daemon/connectedServices/qualifiedConnectedAccountEstablishedRuntimeOwner';
import {
    createRetainedRunnerPluginResources,
    createStablePluginResourcesOwner,
    type ResolveSessionResourceAccess,
    type ResourceGeneration,
    type ResourceSessionAccessWitness,
    type StablePluginResourcesOwner,
    type StableDynamicPluginResourceProducer,
} from './invocation/services/resources';
import {
    createStablePluginUiResourceWatchOwner,
    type PluginUiResourceWatchPollResult,
} from './invocation/services/uiResourceWatch';
import {
    resolveStablePluginStructuredMessageConsumer,
    type StablePluginStructuredMessageResolution,
} from './invocation/services/structuredMessageConsumer';

import {
    createStablePluginMcpHost,
    invokePeer,
    type DeclaredTransportConnector,
    type StablePluginMcpFinalPolicyEffect,
} from './invocation/services/mcp';
import { createStableDeclaredMcpTransportConnector } from './invocation/services/mcpDeclaredTransport';
import { createPluginInvocationPresentation } from './invocation/services/interactions';
import {
    createPluginInvocationLifetime,
    type PluginInvocationLifetime,
} from './invocation/lifetime';
import {
    PluginError,
    isPluginError,
    type JsonValue,
    type PluginInvocationContext,
} from '@happier-dev/plugin-sdk';
import type { AgentCliSessionCommandPluginSettingsV1 } from '@happier-dev/plugin-sdk/agents/runtime';
import { type PluginEvents } from '@happier-dev/plugin-sdk/events';
import { type McpDiscoveredEndpoint as PluginMcpDiscoveredEndpoint, type McpDiscoveryRequest as PluginMcpDiscoveryRequest, type McpDiscoveryResult as PluginMcpDiscoveryResult, type McpServerRef as PluginMcpServerRef } from '@happier-dev/plugin-sdk/mcp';
import { type PluginResourceKind } from '@happier-dev/plugin-sdk/resources';
import type {
    ScopedSettingsService,
    SettingsScopeRef,
} from '@happier-dev/plugin-sdk/settings';
import type { SecretsService } from '@happier-dev/plugin-sdk/secrets';
import type { DeclaredDaemonPluginSecretAdministrationPort } from './context/secrets';
import type { ResolvedMcpEndpointDiscoveryResult } from '@/mcp/runtimeTypes';
import type {
    TargetPluginInterceptedRequest as PluginInterceptedRequest,
    TargetPluginInterceptorResult as PluginInterceptorResult,
    TargetRequestInterceptorBinding,
} from './lifecycle/contributions/targetRequestInterceptors';
import type {
    AgentInvocationTurnAdmissionWitness,
    CreateAgentInvocationServices,
    PluginInvocationServiceBinding,
    PluginInvocationServicesSeed,
    PluginProviderOperationsSource,
} from './invocation/services/types';

import {
    createHostSessionPresentationOwner,
    type HostCurrentSessionUiServices,
} from '@/agent/runtime/state/currentSessionUiTypes';
import type { HostRuntimeLimitMeasurementRecorder } from '@/agent/runtime/state/runtimeLimitMeasurement';
import type {
    createConnectedAccountContributionRegistry,
    ConnectedAccountRuntimeLease,
} from './connectedAccounts/contributionRegistry';
import type {
    createConnectedAccountHostRuntimeInvoker,
    ConnectedAccountHostRuntimeInvoker,
} from './connectedAccounts/runtimeInvoker';
import type { StablePluginManagedDependenciesHost } from './invocation/services/managedDependencies';
import { composeProviderBindingProcessAccess } from './providerBindings/invocationAccess';
import {
    loadRetainedAgentRuntimeLeaf,
    verifyRunnerAgentBindingAgainstGeneration,
    type RetainedRunnerAgentServiceBinding,
} from './runner/loadRetainedAgentRuntimeLeaf';
import { isRunnerPinnedDevelopmentAgentSource, retainedAgentSourceMatchesRunner } from './retainedPluginSourceAttestation';
import type {
    AgentExecutionRunRunnerBindingV1,
} from './runner/agentSessionRunnerFactoryBinding';
import { verifyAgentExecutionRunRunnerBindingV1 } from './runner/agentSessionRunnerFactoryBinding';
import { createStablePluginManagedDependenciesHost } from './invocation/services/managedDependencies';
import { createV2ManagedDependencySourceModel } from './invocation/services/managedDependencySourceModel';
import { createProductionManagedDependencySourceAdapter } from './invocation/services/managedDependencySourceAdapters';
import { createStableManagedExecutableResolver } from './invocation/services/managedExecutableResolver';
import {
    createRetainedRunnerManagedDependenciesHost,
} from './invocation/services/retainedRunnerManagedDependencies';
import { createManagedServiceProcessSupervisorHost } from './invocation/services/managedProcessSupervisor';
import { managedServiceUnavailable } from './invocation/services/managedServiceUnavailable';
import {
    createManagedServicesOwner,
    type ManagedProviderExplicitStartOperationInput,
    type ManagedProviderExplicitStartOperationResult,
} from './invocation/services/managedServicesOwner';
import { createDeclaredManagedServiceSecretResolver } from './invocation/services/declaredManagedServiceSecret';
import {
    createManagedServiceCredentialFileOwner,
} from './invocation/services/managedServiceCredentialFileOwner';
import type {
    ManagedServiceCredentialFileOwner,
} from './invocation/services/managedServicesAdapter';
import type {
    ManagedProviderOperationAuthority,
} from '@/daemon/connectedServices/purposeBindings/managedProviderOperationAuthority';
import type { RpcHandlerInvoker } from '@/api/rpc/types';
import { configuration } from '@/configuration';
import { createDaemonSpawnToolResolutionContext } from '@/daemon/spawnHooks';
import {
    readExactLiveRunnerManagedDependencyRetention,
} from '@/daemon/agentRuntime/runnerManagedDependencyRetention';
import {
    mergeRunnerManagedDependencyRetentionV1,
    type RunnerManagedDependencyRetentionV1,
} from './runner/runnerManagedDependencyRetention';
import { createPluginAgentCliReadinessService } from './context/agents';
import {
    createPluginExecSystemToolResolver,
} from './exec/system/tools/resolveGrant';
import {
    createAgentCliHostResolutionEnvironment,
    createDeclaredAgentCliSystemToolService,
    readMemberAgentCliLaunchContext,
} from './exec/system/tools/agentCliBinding';
import type {
    BoundAgentCliLaunchSpec,
} from '@/packagedRuntime/managedTools/agentCliLaunchSpec';
import { projectPluginSystemToolContributions } from './exec/system/tools/definitions';
import type {
    PluginContributionRef,
    PluginServices,
} from '@happier-dev/plugin-sdk';
import { getRuntimeInstallableAdapter } from '@/packagedRuntime/installables/registry';
import { resolveAuthoritativePackagedRuntimeCustody } from '@/packagedRuntime/resolvePackagedRuntimeEntrypoint';
import {
    resolveFirstPartyManagedProviderRuntimeExecutable,
} from '@/providers/lifecycle/resolveManagedProviderRuntimeLaunch';
import { resolveExecutableManagedDependenciesRegistry } from '../projection/registry/managedDependencyExecutables';
import { resolvePluginStorePaths } from '../store/paths';
import {
    resolveNotificationChannelSettingsContributions,
} from '../settings/notificationChannelSettings';
import { collectDeclaredPluginSecrets } from './context/declaredPluginSecrets';
import {
    projectConnectedAccountPurposeDeclarationsToHostAccess,
} from './hostAccess/resolve';
import { isPluginHostAccessRequestAuthorizedBySelection } from './hostAccess/resourceSelection';
import {
    assertContainedRegularGenerationFile,
    ImmutablePluginGenerationRecordSchema,
    readCurrentCommittedPluginGenerations,
    readCurrentPluginHardRevocationRevision,
    readPreparedImmutablePluginGeneration,
    type CurrentCommittedPluginGeneration,
} from '../store/registry/generationStore';
import {
    resolveCurrentInstalledPluginGenerationRuntimeExecutable,
} from './installedGenerationRuntimeExecutable';
import { readPluginManifest } from '../manifest/read';
import { ingestCanonicalPluginManifest } from '../manifest/ingest';
import { pluginSourceProvenanceForKind } from '../manifest/sourceProvenance';
import { serializeCanonicalPluginManifest } from '../manifest/serialize';
import { projectPluginAuthorModule } from '../authoring/sourceModule';
import { loadPluginModule } from './loadPluginModule';
import { projectPluginFailureText } from './lifecycle/utils';
import { logger } from '@/ui/logger';
import { bindPromptAssetContributionBlocks } from '@/agent/prompting/contributions/bindPromptAssetContributionBlocks';
import type { OptionalPromptAssetUnavailable } from '@/agent/prompting/contributions/resolvePromptAssetContributionBlocks';
import type { PromptBlockV1 } from '@happier-dev/protocol';
import type { RuntimeActionExecute } from '@happier-dev/protocol';
import {
    resolveInvocationContributionPolicyFacts,
    resolveTargetActionAvailability,
    resolveTargetActionResourceSelectionFacts,
    type ContributionPolicyFacts,
    type TargetActionAuthorizationFacts,
} from './policy/evaluate';
import {
    resolvePluginFinalPolicyAuthorizationFacts,
    type PluginFinalPolicyCurrentRuntime,
} from './policy/facts';
import {
    resolveCatalogTargetActionPolicy,
    resolvePresentUserGatePolicy,
    type ResolvedTargetAction,
} from './invocation/actionExecutor';
import {
    createStablePluginHttpHost,
} from './fetch/service';
import { createConnectedAccountPluginHttpPurposeHost } from './fetch/connectedAccountPurpose';
import {
    createVoiceAccountPluginHttpCredentialBindingHost,
} from './fetch/voiceAccountCredentialBinding';
import {
    createGlobalFetchRuntime,
} from './fetch/globalFetchRuntime';
import { createVoiceCredentialResolver } from '@/daemon/voice/credentials/resolver';
import {
    createPluginMcpSessionResolver,
} from './context/mcp';
import { projectPluginMcpServerItems } from '@/mcp/runtime/pluginMcpServerItems';
import { mcpPluginItemIdV1, parseMcpPluginItemIdV1, type McpPluginItemV1 } from '@happier-dev/protocol/mcp/servers/settingsV1';
import type { McpServerCatalogV1 } from '@happier-dev/protocol/mcp/servers/serverRowsV1';
import type { PluginExecutionScopeV1 } from '@happier-dev/protocol';
import {
    createPluginHostedMcpServerHandle,
    createPluginHostedMcpServerRegistry,
} from '@/mcp/createPluginHostedMcpServerHandle';
import { startPluginHostedMcpLoopbackServer } from '@/mcp/hosted/startPluginHostedMcpLoopbackServer';
import type { PluginHostedMcpServerSpec } from '@/mcp/hosted/runtimeTypes';
import type {
    McpSessionResolutionInput,
    PluginMcpSessionResolver,
    ResolvedSessionMcpServer,
} from '@/mcp/runtimeTypes';
import {
    getActiveAccountSettingsSnapshot,
    getActiveAccountSettingsSnapshotLifetimeToken,
    resolveActiveAccountConfiguredExternalSessionSourceRevision,
    subscribeActiveAccountSettingsKeys,
} from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { createExplicitManagedProviderOperationClaimId, resolveExplicitManagedProviderOperationClaimId, createManagedProviderBrokerOperationClaimId, qualifyManagedProviderRequestAuthUses, isSharedProviderAdmission } from './providerBindings/operationClaims';
import type { PluginRuntimeGenerationAuthority, PluginContributionRuntimeLifecycle, ResolvedExecutablePluginRuntimeRegistry, PluginRuntimeMachineAdmissionTransport } from './composition/executableTypes';
import type { ResolvedManagedProviderRuntimeInvocationServices, ManagedProviderSessionCustodyBinding, ManagedProviderSessionBootstrapPreparation, ManagedProviderRuntimeOperationClaim, ManagedProviderExplicitStartJoinResult, ManagedProviderExplicitStartJoinInput, RetainedManagedProviderRuntimeInvocationScope, ManagedProviderAdoptedPublicOutcome, ManagedProviderInvocationAccountAuthority } from './providerBindings/runtimeTypes';
import { projectActivatedAgentContributions, mergeActivatedContributes, mergePluginDiagnostics } from './composition/activatedContributions';
import { createRuntimeDiagnostics } from './composition/runtimeDiagnostics';
import { assertCommittedResourceActivationIdentity } from './lifecycle/activation/committedResourceIdentity';
import { loadDaemonPluginActivationModule, resolveActivationSource } from './lifecycle/activation/source';
import { isJsonRecord, cloneLegacyMcpHandlerInput, projectPluginMcpDiscoveredEndpoints, projectPluginMcpDiscoveryWarnings, projectPluginMcpDiscoveryWarningsToLegacyDetection } from './invocation/mcpDiscoveryProjection';

/**
 * Read the callbacks from the admitted activation module. The Data host
 * validates their correspondence with the manifest declarations.
 */
function readDaemonDatabaseRuntimeProjection(
    module: PluginDaemonModuleNamespace | undefined,
): PluginDaemonDatabaseRuntimeProjection {
    const projection = module?.daemonDatabases;
    if (!projection || typeof projection !== 'object' || Array.isArray(projection)) {
        return Object.freeze({}) as PluginDaemonDatabaseRuntimeProjection;
    }
    return projection as PluginDaemonDatabaseRuntimeProjection;
}

function resolveManagedDependencyHostPlatform(): 'darwin' | 'linux' | 'win32' {
    if (process.platform === 'darwin' || process.platform === 'linux' || process.platform === 'win32') {
        return process.platform;
    }
    throw new PluginError({
        code: 'plugin_managed_dependency_platform_unsupported',
        message: 'Managed dependencies are unavailable on this host platform',
    });
}

// The literal canonical id always parses; the database plugin owns this read-only Action.
const DATABASE_ACCESS_READ_REF = parseQualifiedPluginActionId(DATABASE_ACCESS_READ_ACTION_ID_V1)!;
export async function resolveExecutablePluginRuntimeRegistry(
    params?: Readonly<{
        agentIsolation?: import('@/daemon/agentIsolation/agentIsolationLaunchPolicy').HostAgentIsolationLaunchContext;
        /** Source and lifetime of the authenticated invoking Account process. */
        accountExecution?: Pick<AccountPluginActivationSourcesInput, 'credentials' | 'serverUrl' | 'isCurrent' | 'isCredentialCurrent'>
            & Readonly<{ machineId?: string; explicitMachineId?: string; serverId?: string; serverIdentityId?: string;
                /** Actual process custody, distinct from a selected remote Machine. */
                hostMachineId?: string;
                savedSecretOperationContext?: import('@/settings/secrets/savedSecretOperationContext').SavedSecretOperationContextV1;
                /** This Account's own Home features (its web app and advertised public OAuth clients). */
                readHomeFeatures?: () => Promise<CliServerFeaturesSnapshot | undefined> }>;
        signal?: AbortSignal;
        /** Daemon startup joins Account policy/catalog readiness before executable assembly. */
        awaitAccountSettingsReadiness?: () => Promise<void>;
        readSpawnFailureLimits?: import('@/processes/spawnFailure/classifySpawnFailure').SpawnFailureLimitsReader;
        happyHomeDir?: string;
        contributes?: ResolvedContributionRegistry;
        generation?: number;
        /** The daemon will publish its release-less declarations after binding the registry. */
        declarationPublication?: Readonly<{
            census?: AccountPluginDeclarationCensus;
        }>;
        /** Daemon-owned live machine identity for host-stamped nested Action callers. */
        resolveCurrentMachineId?: () => string | null;
        localInference?: import('@/daemon/inference/createLocalInferenceService').DaemonLocalInferenceService;
        /** Existing daemon Machine/Account attribution owner; no requester fallback. */
        readDaemonRequesterWorkAttribution?: () => RequesterWorkAttributionV1 | null;
        ensureEnvironmentServices?: import('@/plugins/runtime/invocation/services/environmentServiceRecovery').EnsureEnvironmentServices;
        acquireServiceExportForward?: import('@/deployments/targets/ownServer/ownServerDeploymentHostRuntime').OwnServerDeploymentRuntimeHostInput['acquireServiceExportForward'];
        executeClientAction?: ClientContributedActionExecutor;
        /** Existing authenticated Machine admission authority for protected Session input. */
        machineAdmissionTransport?: PluginRuntimeMachineAdmissionTransport;
        /** The receiving daemon's existing private carrier for admitted native Actions. */
        machineActionDirectTargetTransport?: Parameters<typeof createCliActionExecutorFromCredentials>[0]['machineActionDirectTargetTransport'];
        externalActionHomeBinding?: ExternalActionHomeBinding;
        /** Captured daemon custody for deployment admission; does not select an execution realm. */
        deploymentAccountExecution?: Parameters<typeof createDeploymentTargetRoleAdmissionHost>[1]['accountExecution'];
        /** Existing daemon-local transfer carrier for host-authored media bytes. */
        resolveComposerMediaStageTransferRpcHandler?: () => RpcHandlerInvoker | null;
        openWorktreeCheckout?: OpenWorktreeCheckout;
        /** Decides under which system user this Machine opens files an admitted requester names. */
        resolveRequesterWorkspaceReader?: ResolveRequesterWorkspaceReader;
        worktreeReadTransfers?: import('@/transfers/worktreeReadTransfer').WorktreeReadTransfers;
        /** Fresh server/machine identity; never a retained feature snapshot. */
        resolveCurrentMachineExecutionOriginContext?: (
            signal?: AbortSignal,
        ) => Promise<CurrentMachineExecutionOriginContext | null>;
        resolveSessionResourceAccess?: ResolveSessionResourceAccess;
        /** The daemon's server-verified Account id, owned by its Machine connection. */
        resolveAuthenticatedAccountId?: (signal?: AbortSignal) => Promise<string>;
        pluginIds?: readonly string[];
        generationAuthority?: PluginRuntimeGenerationAuthority;
        retainedManagedGenerations?: PluginRuntimeGenerationAuthority['generations'];
        resolveDevelopmentSourceAuthority?: Parameters<
            typeof createBundledActivationSourceResolver
        >[0]['resolveDevelopmentSourceAuthority'];
        preparedActivationGraphsByPluginId?: ReadonlyMap<string, PreparedPluginActivationGraph>;
        preparedDevelopmentActivationGraphsByPluginId?: ReadonlyMap<
            string,
            PreparedPluginDevelopmentActivationGraph
        >;
        /** Daemon startup injects the measured Background Indexer policy. */
        daemonDatabaseLimits?: PluginDaemonDatabaseLimitsPolicy;
        connectedAccounts?: StablePluginConnectedAccountsOwner;
        settleEventWatcherMaterialization?: (registry: ResolvedExecutablePluginRuntimeRegistry) => Promise<void>;
        automationEventWatcherTransport?: import('@/providers/broker/teamCredentialWatcherClient').TeamCredentialWatcherTransport;
        /** Optional SEP-3415 MCP Events collaborator overrides for the daemon's automation assembly. */
        mcpEvents?: Parameters<typeof assembleAutomationRuntime>[0]['mcpEvents'];
        connectMcpEventServer?: import('@/mcp/events/connectMachineMcpEventServer').MachineMcpEventConnector;
        /** Canonical current Account resolver for dynamic target-Action form refs. */
        actionFormConnectedAccounts?: Pick<
            ConnectedAccountPurposeBindingOwner,
            'resolveBindingIntent'
        > & Partial<Pick<ConnectedAccountPurposeBindingOwner, 'activatePurposeBindings' | 'resolveBindingIntentSelection'>>;
        /** Process-owned Account/system boundary dependencies for the canonical host. */
        accountStorageDependencies?: AccountPluginDataStorageHostDependencies;
        /**
         * The daemon's one retained server features snapshot. Every plugin-facing
         * consumer of a server-represented feature decision reads it from here, so
         * the host never grows a second features cache or currentness path.
         */
        resolveServerFeaturesSnapshot?: () => CliServerFeaturesSnapshot | undefined;
        providers?: PluginProviderOperationsSource;
        managedProviderOperationAuthority?: ManagedProviderOperationAuthority;
        qualifiedConnectedAccountEstablishedRuntimeOwner?:
            Pick<QualifiedConnectedAccountEstablishedRuntimeOwner, 'invoke'>;
        retainedActivationRegistryLeases?: readonly PluginRuntimeActivationRegistryLease[];
        /**
         * The serving occurrence of every unchanged admitted plugin, from the
         * runtime owner's slot map. A successor keeps these identities even
         * for a plugin that has no activation component to retain yet.
         */
        servingPluginOccurrences?: ReadonlyMap<string, PluginRuntimeSlotOccurrence>;
        preparedActivationRegistryLeases?: readonly PluginRuntimeActivationRegistryLease[];
        recordRuntimeLimitMeasurement?: HostRuntimeLimitMeasurementRecorder;
        stableEventsBroker?: import('./invocation/services/events').StablePluginEventsBroker;
        runtimeActionExecute?: RuntimeActionExecute;
        /**
         * Exact host-admitted Action authority for a scoped executable registry.
         * When present, every nested plugin Action uses this credential/policy
         * pair and this registry never consults ambient CLI Account storage.
         */
        scopedActionRuntime?: Readonly<{
            credentials: StoredCredentials | null;
            actionsSettingsProvider: RuntimeActionSettingsProvider;
            savedSecretOperationContext?: import('@/settings/secrets/savedSecretOperationContext').SavedSecretOperationContextV1;
        }>;
        /** Controller-lifetime target-local observer owner; never generation-local. */
        targetedContributions?: StableTargetedContributionsOwner;
        managedEndpointRead?: AgentExternalSessionsManagedEndpointReadHost;
        resolveManagedServiceSessionBaseUrl?: ManagedServiceSessionBaseUrlResolver;
        resolveManagedServiceSessionClientAccess?: ManagedServiceSessionClientAccessResolver;
        externalSessionPluginAdmissionOwner?: ExternalSessionPluginAdmissionOwner;
        resolveExternalSessionCurrentMachineId?: () => string | null;
        externalSessionHostOperationOwner?: ExternalSessionHostOperationOwner;
        externalSessionsActiveServerDir?: string;
        externalSessionsActiveServerId?: string;
        /**
         * Daemon/controller-lifetime public current-global External Sessions
         * router. Production registry construction always provides it. A
         * registry without the controller router has no public External
         * Sessions authority; it must never silently target itself.
         */
        currentGlobalExternalSessionsRouter?: CurrentGlobalExternalSessionsRouter;
        /** The existing daemon publication owner for retained callers' next Action. */
        runtimeRegistryController?: Pick<PluginReloadController, 'acquireRuntimeRegistry' | 'acquireExecutableRuntimeRegistry' | 'tryAcquireRuntimeRegistry' | 'isRuntimeRegistryCurrent' | 'subscribe'>;
        /** Credential materializers held by the containing operation, independently of Account Action execution. */
        connectedAccountRuntimeRegistry?: Parameters<typeof createDeploymentTargetRoleAdmissionHost>[1]['connectedAccountRuntimeRegistry'];
        executeTeamCredentialBrokerAction?: Parameters<typeof createDeploymentTargetRoleAdmissionHost>[1]['executeTeamCredentialBrokerAction'];
        /** Invalidates projections after a same-generation lazy activation fails terminally. */
        onTerminalActivationFailure?: (pluginId: string) => void;
        /** Testable port for the canonical Account plugin-settings persistence owner. */
        accountSettingsRecordAdapter?: PluginAccountSettingsRecordAdapter;
    }>,
): Promise<ResolvedExecutablePluginRuntimeRegistry> {
    const generation = params?.generation ?? 0;
    const scopedActionRuntime = params?.scopedActionRuntime;
    const readSessionCredentials = params?.accountExecution
        ? async () => await params.accountExecution!.isCredentialCurrent?.() === false
            ? null : params.accountExecution!.credentials
        : scopedActionRuntime
        ? async () => scopedActionRuntime.credentials
        : readStoredCredentials;
    const capturedSavedSecretOperationContext = params?.accountExecution?.savedSecretOperationContext
        ?? scopedActionRuntime?.savedSecretOperationContext;
    const savedSecretOperationContext = capturedSavedSecretOperationContext
        ? Object.freeze({ ...capturedSavedSecretOperationContext,
            get secretSources() { return resolvedRuntimeRegistryOwner?.secretSources; } })
        : undefined;
    const accountCredentialAuthority = scopedActionRuntime || params?.accountExecution
        ? Object.freeze({
            readCredentials: readSessionCredentials,
            actionsSettingsProvider: scopedActionRuntime?.actionsSettingsProvider
                ?? createActionSettingsProvider({ scopeKey: resolveAccountSettingsScopeKey(params!.accountExecution!.credentials) }),
            ...(savedSecretOperationContext
                ? { savedSecretOperationContext }
                : {}),
        })
        : undefined;
    const pluginStorePaths = resolvePluginStorePaths({
        happyHomeDir: params?.happyHomeDir,
    });
    // DATA-DAEMON-DB has one registry-generation-local owner. It remains
    // unavailable until daemon startup injects the measured policy; this
    // resolver supplies no fallback quota or alternative activation path.
    const daemonDatabaseHost = createStablePluginDaemonDatabaseHost({
        paths: pluginStorePaths,
        ...(params?.daemonDatabaseLimits
            ? { daemonDatabaseLimits: params.daemonDatabaseLimits }
            : {}),
    });
    const managedServiceCredentialFiles =
        createManagedServiceCredentialFileOwner({
            rootDir: join(
                pluginStorePaths.secretsDir,
                'managed-services',
            ),
        });
    const daemonDeclarationPublication = params?.declarationPublication ? {
        prepared: Promise.withResolvers<void>(),
        transportReady: Promise.withResolvers<void>(),
    } : undefined;
    let daemonDeclarationTransportReady = false;
    let deferredEagerStartupAutomationRefresh = false;
    const awaitDaemonDeclarationTransportReady = async (signal?: AbortSignal): Promise<void> => {
        if (!daemonDeclarationPublication || daemonDeclarationTransportReady) return;
        signal?.throwIfAborted();
        await new Promise<void>((resolve, reject) => {
            const onAbort = () => reject(signal?.reason ?? new Error('aborted'));
            if (signal) {
                if (signal.aborted) {
                    onAbort();
                    return;
                }
                signal.addEventListener('abort', onAbort, { once: true });
            }
            void daemonDeclarationPublication.transportReady.promise.then(() => {
                signal?.removeEventListener('abort', onAbort);
                resolve();
            });
        });
    };
    let pendingDeclarationClaims: Promise<void> | undefined;
    let declarationCensus = params?.declarationPublication?.census;
    let contributes = params?.contributes
        ?? (params?.accountExecution ? getResolvedContributionRegistry() : await resolveMergedContributionRegistry({
            happyHomeDir: params?.happyHomeDir,
            accountStorageDependencies: params?.accountStorageDependencies,
            ...(params?.declarationPublication
                ? { onDeclarationCensus: (observed: AccountPluginDeclarationCensus) => { declarationCensus = observed; } }
                : {}),
        }));
    const admitted = params?.accountExecution ? null : params?.generationAuthority ?? await readCurrentCommittedPluginGenerations(
        pluginStorePaths,
        {
            isolateInvalidInstalledGenerations: true,
        },
    );
    const retainedManagedGenerations = params?.retainedManagedGenerations;
    const committed = admitted && retainedManagedGenerations?.size ? {
        ...admitted,
        generations: new Map([...admitted.generations, ...retainedManagedGenerations]),
    } : admitted;
    const resolveOptionalAccess = committed?.resolveOptionalAccess ?? ((pluginId: string) =>
        committed?.generations.get(pluginId)?.installation?.optionalAccess ?? Object.freeze([]));
    const committedImmutableGenerationIdsByPluginId = new Map(
        [...(committed?.generations.entries() ?? [])].map(([pluginId, admitted]) => [
            pluginId,
            admitted.immutableGenerationId,
        ]),
    );
    let retainedActivationRegistryLeases = [
        ...(params?.retainedActivationRegistryLeases ?? []),
    ];
    // One scope for every plugin this registry may admit: an incremental
    // re-resolution keeps retained and serving occurrences, which must load
    // from the same packaged closure as the plugins it re-resolves.
    const scopedCandidatePluginIds = params?.pluginIds === undefined
        ? undefined
        : new Set([
            ...params.pluginIds,
            ...retainedActivationRegistryLeases.flatMap((lease) => [...lease.pluginIds]),
            ...(params.servingPluginOccurrences?.keys() ?? []),
        ]);
    const packagedRuntimeRoot = resolveAuthoritativePackagedRuntimeCustody();
    const mcpEventMachineId = params?.connectMcpEventServer && !params.accountExecution ? params.resolveCurrentMachineId?.() : null;
    const mcpEventSources = mcpEventMachineId ? readDeclaringMachineMcpEventSources(getActiveAccountSettingsSnapshot(), mcpEventMachineId) : [];
    const cliRoot = mcpEventSources.length > 0 ? packagedRuntimeRoot?.root ?? dirname(resolveCliRuntimeAssetPath('package.json')) : null;
    const machineMcpEvents = cliRoot ? declareMachineMcpEvents({
        sources: mcpEventSources, cliRoot, version: configuration.currentCliVersion,
        readHistoryGapTransport: (...args) => automationAssembly.readMcpHistoryGapTransport(...args),
        acknowledgeHistoryGap: (...args) => automationAssembly.acknowledgeMcpHistoryGap(...args),
    }) : null;
    if (machineMcpEvents) contributes = createMergedContributionRegistry(machineMcpEvents.contributes, contributes);

    const resolveBundledActivationSource = createRuntimeBundledActivationSourceResolver({
        activationTargets: params?.accountExecution ? [] : contributes.activationTargets.filter((target) => (
            scopedCandidatePluginIds === undefined || scopedCandidatePluginIds.has(target.pluginId)
        )),
        bundledDeclarations: contributes.pluginDeclarations,
        signal: params?.signal,
        resolveDevelopmentSourceAuthority: params?.resolveDevelopmentSourceAuthority,
        packagedRuntime: packagedRuntimeRoot,
    });
    const accountActivationSources = params?.accountExecution
        ? await resolveAccountPluginActivationSources({
            ...params.accountExecution, contributes, paths: pluginStorePaths,
            machineEnabledById: (await (await import('@/plugins/store/registry/currentState'))
                .readCurrentPluginRegistryEnablement(pluginStorePaths))?.bundledPluginEnabledById,
            resolveBundledActivationSource,
            ...(scopedCandidatePluginIds ? { pluginIds: [...scopedCandidatePluginIds] } : {}),
            ...(params.signal ? { signal: params.signal } : {}),
        }) : null;
    if (accountActivationSources) contributes = accountActivationSources.contributes;
    const resolveInstalledActivationSource = createPluginActivationSourceResolver({
        committed,
        resolveBundledActivationSource,
        ...(params?.resolveDevelopmentSourceAuthority
            ? { resolveDevelopmentSourceAuthority: params.resolveDevelopmentSourceAuthority }
            : {}),
        ...(params?.preparedActivationGraphsByPluginId
            ? { preparedActivationGraphsByPluginId: params.preparedActivationGraphsByPluginId }
            : {}),
        ...(params?.preparedDevelopmentActivationGraphsByPluginId
            ? { preparedDevelopmentActivationGraphsByPluginId: params.preparedDevelopmentActivationGraphsByPluginId }
            : {}),
        ...(params?.happyHomeDir !== undefined ? { happyHomeDir: params.happyHomeDir } : {}),
    });
    const resolveCommittedActivationSource: typeof resolveInstalledActivationSource = accountActivationSources
        ? (target) => accountActivationSources.sourcesByPluginId.get(target.pluginId) ?? null
        : (target) => target.pluginId === SEP3415_MCP_EVENTS_PLUGIN_ID_V1 && machineMcpEvents && cliRoot ? {
            kind: 'prepared', module: machineMcpEvents.module,
            sourceAuthority: { kind: 'bundled_first_party', resolvedRoot: cliRoot,
                packagedRuntime: packagedRuntimeRoot?.packagedRuntime ?? { kind: 'source_declaration', packageName: '@happier-dev/cli' } },
        } : resolveInstalledActivationSource(target);
    const activationTargets = accountActivationSources?.contributes.activationTargets ?? collectActivationTargets(contributes);
    const candidatePluginIds = scopedCandidatePluginIds ?? new Set([
            ...activationTargets.map((target) => target.pluginId),
            ...(contributes.pluginDeclarations ?? []).map((declaration) => declaration.pluginId),
            ...contributes.agents.flatMap((agent) => agent.pluginId ? [agent.pluginId] : []),
            ...(contributes.roles ?? []).map((role) => role.pluginId),
            ...(contributes.workflows ?? []).map((workflow) => workflow.pluginId),
            ...(contributes.inputTypes ?? []).map((type) => type.pluginId),
            ...(contributes.dragSources ?? []).map((source) => source.pluginId),
            ...(contributes.dropTargets ?? []).map((target) => target.pluginId),
        ]);
    const candidateOccurrenceIdsByPluginId = new Map<string, PluginRuntimeOccurrenceId>();
    const retainedDatabaseBindings = new Map<string, NonNullable<PluginRuntimeActivationRegistryLease['daemonDatabase']>>();
    const resolveDaemonDatabaseBinding = (pluginId: string) => retainedDatabaseBindings.get(pluginId) ?? daemonDatabaseHost;
    const admittedPluginSourceCustodiesByPluginId = new Map<string, PluginSourceCustody>();
    for (const pluginId of candidatePluginIds) {
        const target = activationTargets.find((candidate) => candidate.pluginId === pluginId);
        const declaration = contributes.pluginDeclarations?.find((candidate) => candidate.pluginId === pluginId);
        // A plugin this candidate no longer declares (removal) has no occurrence.
        if (!target
            && !declaration
            && !contributes.agents.some((agent) => agent.pluginId === pluginId)
            && !(contributes.roles ?? []).some((role) => role.pluginId === pluginId)
            && !(contributes.workflows ?? []).some((workflow) => workflow.pluginId === pluginId)
            && !(contributes.inputTypes ?? []).some((type) => type.pluginId === pluginId)
            && !(contributes.dragSources ?? []).some((source) => source.pluginId === pluginId)
            && !(contributes.dropTargets ?? []).some((dropTarget) => dropTarget.pluginId === pluginId)) continue;
        // An unchanged retained component still owns its admitted source. A
        // committed package is only a source candidate for plugins being replaced.
        const retainedSourceCustody = params?.pluginIds !== undefined && !params.pluginIds.includes(pluginId)
            ? retainedActivationRegistryLeases.find(lease => lease.pluginIds.has(pluginId))
                ?.registry.readPluginSourceCustody(pluginId)
                ?? (retainedManagedGenerations?.has(pluginId)
                    ? params.servingPluginOccurrences?.get(pluginId)?.sourceCustody ?? null
                    : null)
            : null;
        const activationSource = retainedSourceCustody ? null : accountActivationSources?.sourcesByPluginId.get(pluginId)
            ?? (target ? resolveCommittedActivationSource(target) : null);
        let candidateSourceCustody = retainedSourceCustody ?? (activationSource?.sourceAuthority
            ? resolvePluginSourceCustody(activationSource.sourceAuthority)
            : null);
        // Client-only declarations have no daemon module to resolve or load,
        // but use the same admitted package/development custody as executable
        // peers. A bundled id alone never establishes source authority.
        if (!candidateSourceCustody && !target && declaration?.sourceSpec.kind === 'bundled') {
            const metadata = BUNDLED_FIRST_PARTY_PLUGIN_METADATA.find((candidate) => (
                candidate.pluginId === pluginId
                && candidate.packageName === declaration.sourceSpec.locator
            ));
            if (metadata) {
                if (packagedRuntimeRoot) {
                    candidateSourceCustody = Object.freeze({
                        kind: 'bundled_first_party', packagedRuntime: packagedRuntimeRoot.packagedRuntime,
                    });
                } else {
                    const authority = params?.resolveDevelopmentSourceAuthority?.({
                        pluginId,
                        rootPath: resolve(resolveBundledActivationSourceRepoRoot(import.meta.url), 'packages', 'plugins', metadata.pluginPackageId),
                    });
                    if (authority) candidateSourceCustody = resolvePluginSourceCustody(authority);
                }
            }
        }
        const admitted = committed?.generations.get(pluginId);
        if (!candidateSourceCustody && admitted?.installation?.trust) {
            candidateSourceCustody = {
                kind: 'managed',
                immutableGenerationId: admitted.immutableGenerationId,
                installSource: admitted.installation.source.distribution.kind,
            };
        }
        // A retained component keeps its occurrence unless this candidate binds
        // it to different custody. A peer the candidate does not re-source (an
        // unchanged development plugin has no prepared graph here) keeps the
        // retained component's identity.
        const retainedIdentity = retainedActivationRegistryLeases.flatMap((lease) => {
            if (!lease.pluginIds.has(pluginId)) return [];
            const occurrenceId = lease.registry.readPluginOccurrenceId(pluginId);
            const sourceCustody = lease.registry.readPluginSourceCustody(pluginId);
            return occurrenceId
                && sourceCustody
                && (!candidateSourceCustody || pluginSourceCustodyEqual(sourceCustody, candidateSourceCustody))
                ? [{ occurrenceId, sourceCustody, daemonDatabase: lease.daemonDatabase }]
                : [];
        }).at(0) ?? (() => {
            // An unchanged plugin with no component to retain (declared but not
            // activated yet) keeps the identity its slot serves.
            if (params?.pluginIds?.includes(pluginId)) return undefined;
            const serving = params?.servingPluginOccurrences?.get(pluginId);
            if (!serving) return undefined;
            if (
                candidateSourceCustody
                && serving.sourceCustody
                && !pluginSourceCustodyEqual(serving.sourceCustody, candidateSourceCustody)
            ) return undefined;
            const sourceCustody = serving.sourceCustody ?? candidateSourceCustody;
            return sourceCustody
                ? { occurrenceId: serving.occurrenceId, sourceCustody, daemonDatabase: undefined }
                : undefined;
        })();
        // Every admitted occurrence must have fresh or retained source custody.
        // A target without either is isolated from this serving registry rather
        // than poisoning unrelated contribution projections during publication.
        if (!candidateSourceCustody && !retainedIdentity) continue;
        candidateOccurrenceIdsByPluginId.set(
            pluginId,
            retainedIdentity?.occurrenceId ?? createPluginRuntimeOccurrenceId(pluginId),
        );
        if (retainedIdentity) {
            admittedPluginSourceCustodiesByPluginId.set(pluginId, retainedIdentity.sourceCustody);
            if (retainedIdentity.daemonDatabase) retainedDatabaseBindings.set(pluginId, retainedIdentity.daemonDatabase);
            continue;
        }
        if (activationSource?.sourceAuthority) {
            admittedPluginSourceCustodiesByPluginId.set(
                pluginId,
                candidateSourceCustody!,
            );
            continue;
        }
        if (candidateSourceCustody) {
            admittedPluginSourceCustodiesByPluginId.set(pluginId, candidateSourceCustody);
        }
    }
    // Daemon-selected plugins with Account-scoped declarations claim a
    // release-less Account intent and execute through this machine
    // materialization through the caller-materialization owner below. This
    // declaration does not grant install-registry projection authority.
    const releaseLessDeclarationsByPluginId = projectReleaseLessPluginDeclarations({
        activationTargets: contributes.pluginDeclarations ?? activationTargets,
        sourceCustodiesByPluginId: admittedPluginSourceCustodiesByPluginId,
        registryMaterializationIdsByPluginId: contributes.materializationIdsByPluginId ?? {},
        observedAt: Date.now(),
    });
    contributes = createResolvedContributionRegistry({
        ...contributes,
        // The first normalization can precede durable generation selection and
        // immutable generation selection. Re-run every targeted admission fact
        // only from this one committed manifest snapshot.
        pluginDiagnosticsByPluginId: dropTargetedContributionAdmissionDiagnostics(
            contributes.pluginDiagnosticsByPluginId,
        ),
        immutableGenerationIdsByPluginId: Object.freeze(Object.fromEntries(
            committedImmutableGenerationIdsByPluginId,
        )),
        occurrenceIdsByPluginId: Object.freeze(Object.fromEntries(
            candidateOccurrenceIdsByPluginId,
        )),
    });
    const committedContributes = committed
        ? (params?.generationAuthority
            ? contributes
            : params?.contributes
            ? await resolveMergedContributionRegistry({ happyHomeDir: params.happyHomeDir })
            : contributes)
        : null;
    if (admitted && committedContributes) {
        await assertCommittedResourceActivationIdentity({
            candidate: contributes,
            canonical: committedContributes,
            committed: admitted,
        });
    }
    // Activation only registers handlers. Their invocation-service view is
    // late-bound here because the canonical owner needs the completed
    // activation registry to construct its event/MCP/resource hosts.
    let invocationServiceOwners: ReturnType<typeof createProductionPluginInvocationServiceOwners>;
    // Agent CLI declarations are projected before the generation-owned
    // invocation/Settings owner is constructed. Keep this late-bound closure
    // so launch callbacks read from that one owner when they execute.
    let resolveAgentPluginSettings: (input: Readonly<{
        pluginId: string;
        localAgentId: string;
        includeDefaults?: boolean;
        signal?: AbortSignal;
    }>) => Promise<AgentCliSessionCommandPluginSettingsV1 | null> = async () => null;
    let targetActionInvocations: ReturnType<typeof buildTargetActionInvocationRegistry> | null = null;
    let disposeInvocationServiceOwners: () => Promise<void> = async () => {};
    let resolvedRuntimeRegistryOwner: ResolvedExecutablePluginRuntimeRegistry | null = null;
    // Holds `fenceTerminalActivationFailure` below, published once the
    // projections it refreshes exist. Until then this registry has nothing to
    // fence: its initial build reads the activation facts a failure already
    // wrote.
    let terminalActivationFailureFence:
        ((pluginId: string) => Promise<void>) | null = null;
    const retainedActivationPluginIds = new Set(
        retainedActivationRegistryLeases.flatMap((lease) => [...lease.pluginIds]),
    );
    // Startup activation stays scoped to requested components. Resource
    // admission also retains serving peers, including dormant occurrences
    // that will only register a producer when demanded.
    const scopedActivationPluginIds = params?.pluginIds === undefined
        ? undefined
        : Object.freeze([...new Set(params.pluginIds)].sort());
    const scopedResourcePluginIds = scopedActivationPluginIds === undefined
        ? null
        : new Set([
            ...scopedActivationPluginIds,
            ...retainedActivationPluginIds,
            // An unchanged dormant plugin has a serving occurrence but no
            // activation component to retain. Keep its declared Resources
            // available for demand without activating it during replacement.
            ...(params?.servingPluginOccurrences?.keys() ?? []),
        ]);
    const immutableGenerationIdsByPluginId = new Map(
        committedImmutableGenerationIdsByPluginId,
    );
    // Source-in-place graph evaluation is scoped to this admitted source.
    // Keep the same source for activation and daemon database preparation.
    const daemonDatabaseActivationSources = new Map<string, PluginActivationSource<PluginDaemonModuleNamespace>>();
    const resolveDaemonActivationSource: typeof resolveCommittedActivationSource = (target) => {
        if (target.account || target.manifest.contributes.daemonDatabases.length === 0) {
            return resolveCommittedActivationSource(target);
        }
        const existing = daemonDatabaseActivationSources.get(target.pluginId);
        if (existing) return existing;
        const source = resolveCommittedActivationSource(target);
        if (source?.kind === 'bundled' && source.sourceAuthority?.kind === 'development') {
            daemonDatabaseActivationSources.set(target.pluginId, source);
        }
        return source;
    };
    let captureActivatedPluginConsumerPreparation: ((pluginId: string) => () => Promise<boolean>) | undefined;
    const activationParams: Omit<
        Parameters<typeof activatePluginRuntimeRegistry>[0],
        'pluginIds' | 'retainedRegistries' | 'adoptActivationComponent'
    > = {
        contributes,
        generation,
        immutableGenerationIdsByPluginId,
        occurrenceIdsByPluginId: candidateOccurrenceIdsByPluginId,
        admittedPluginSourceCustodiesByPluginId,
        ...(params?.accountExecution && accountActivationSources ? {
            isActivationCurrent: params.accountExecution.isCurrent,
            accountActivationTargets: accountActivationSources.contributes.activationTargets,
        } : {}),
        activationAdmissionFailuresByPluginId: new Map(
            [...(committed?.rejectedGenerations.entries() ?? [])].map(([pluginId, rejected]) => [
                pluginId,
                Object.freeze({
                    immutableGenerationId: rejected.immutableGenerationId,
                    message: rejected.message,
                    cause: rejected.cause,
                }),
            ]),
        ),
        happyHomeDir: params?.happyHomeDir,
        resolveActivationSource(target) {
            const source = resolveDaemonActivationSource(target);
            // Admission must establish custody before activate() can publish
            // callable Actions. Consumer refresh retains its invariant check;
            // an unavailable source is isolated by the activation owner instead.
            if (source
                && !source.sourceAuthority
                && !admittedPluginSourceCustodiesByPluginId.has(target.pluginId)
                && derivePluginDaemonContributionRegistrationRights(target.manifest.contributes)
                    .some((right) => right.family === 'actions')) {
                throw new Error(`Plugin '${target.pluginId}' lacks admitted source custody for daemon Actions`);
            }
            return source;
        },
        // Route terminal activation failures through this registry's fence
        // before the host callback, so
        // no reader keeps seeing a fenced plugin's applied generation, stale
        // diagnostics, or live consumer generation.
        onTerminalActivationFailure: (pluginId: string) => {
            void terminalActivationFailureFence?.(pluginId).catch((error: unknown) => {
                logger.warn('[PLUGIN RUNTIME] Terminal activation-failure fencing failed', {
                    pluginId,
                    error: projectPluginFailureText(error),
                });
            });
            params?.onTerminalActivationFailure?.(pluginId);
        },
        captureActivatedPluginConsumerPreparation: pluginId => captureActivatedPluginConsumerPreparation?.(pluginId),
        readDeploymentTelemetryAssignmentHomeId: () => deploymentTelemetry ? collectorAssignmentHomeId : undefined,
        ...(!scopedActionRuntime && !params?.accountExecution ? {
            readBackgroundServiceRequester: () => readDaemonManagedServiceRequester(),
        } : {}),
        invocationServices: {
            resolveCurrentPluginMaterializationRef(pluginId) {
                return resolveCurrentPluginMaterializationRef(pluginId);
            },
            createOrdinaryServiceBinding(bindingGeneration, id) {
                return invocationServiceOwners.createOrdinaryServiceBinding(
                    bindingGeneration,
                    id,
                );
            },
            createServices(seed, binding) {
                return invocationServiceOwners.createServices(seed, binding);
            },
            prepareBackgroundServiceProcessLocalPolicy(seed, binding) {
                return invocationServiceOwners.prepareBackgroundServiceProcessLocalPolicy(seed, binding);
            },
            resolveInvocationHostPolicy(target, context) {
                return invocationServiceOwners.resolveInvocationHostPolicy(target, context);
            },
        },
    };
    if (params?.awaitAccountSettingsReadiness) await params.awaitAccountSettingsReadiness();
    params?.signal?.throwIfAborted();
    const activationAssembly = await assemblePluginRuntimeActivation({
        activationParams,
        ...(scopedActivationPluginIds === undefined
            ? {}
            : { scopedPluginIds: scopedActivationPluginIds }),
        retainedLeases: retainedActivationRegistryLeases,
        preparedLeases: params?.preparedActivationRegistryLeases,
        daemonDatabase: daemonDatabaseHost,
        disposeInvocationServices: async () => await disposeInvocationServiceOwners(),
    });
    const activatedRegistry = activationAssembly.activatedRegistry;
    const activationRegistryLease = activationAssembly.activationRegistryLease;
    const preparedActivationRegistryLeaseOwners =
        activationAssembly.preparedActivationRegistryLeaseOwners;
    retainedActivationRegistryLeases =
        activationAssembly.retainedActivationRegistryLeases;
    let resourcesOwner: Awaited<ReturnType<typeof createStablePluginResourcesOwner>> | undefined;
    const pluginOccurrenceFenceListeners =
        new Set<(pluginId: string, occurrenceId: PluginRuntimeOccurrenceId) => void>();
    const consumerAssembly = assemblePluginRuntimeConsumers({
        activatedRegistry,
        onFencePlugin(pluginId) {
            const fencedOccurrenceId = readCurrentPluginOccurrenceId(pluginId)!;
            retireAccountLifetimePluginPermissionGrantsForPlugin(pluginId);
            resourcesOwner?.retirePlugin(pluginId);
            invocationServiceOwners.retireEphemeralStorageOccurrence(
                fencedOccurrenceId,
                pluginId,
            );
            if (!fencedOccurrenceId) return;
            for (const listener of pluginOccurrenceFenceListeners) {
                listener(pluginId, fencedOccurrenceId);
            }
        },
        retirePluginDatabases: async (pluginIds) => {
            await daemonDatabaseHost.retire(pluginIds);
        },
    });
    const resolveAgentPreflightLifecycle = (pluginId: string) => {
        const lifecycle = consumerAssembly.resolveLifecycle(pluginId);
        return {
            isCurrent: lifecycle.isCurrent,
            // Catalog processes must retire before daemon RPC draining can
            // postpone registry disposal. Ordinary admitted writes keep their
            // existing drain lifetime; only preflight borrows this signal.
            retirementSignal: params?.signal
                ? AbortSignal.any([lifecycle.retirementSignal, params.signal])
                : lifecycle.retirementSignal,
        };
    };
    const initialAuthoritativeContributes = mergeActivatedContributes(
        contributes,
        activatedRegistry,
        immutableGenerationIdsByPluginId,
        (pluginId) => (
            consumerAssembly.isPluginCurrent(pluginId)
        ),
        params?.resolveManagedServiceSessionBaseUrl,
        params?.resolveManagedServiceSessionClientAccess,
        (input) => resolveAgentPluginSettings(input),
        bindAgentPreflightManagedServices,
        resolveAgentPreflightManagedExecutable,
        resolveAgentPreflightLifecycle,
        params?.agentIsolation,
    );
    const targetedAdmission = createTargetedAdmissionLifecycle(
        initialAuthoritativeContributes, pluginId => consumerAssembly.isPluginCurrent(pluginId),
    );
    const authoritativeContributes = targetedAdmission.contributes;
    const resolveExactActivationTarget = (pluginId: string) => {
        const targets = authoritativeContributes.activationTargets.filter((target) => (
            target.pluginId === pluginId
        ));
        return targets.length === 1 || (targets.length > 0 && targets.every(target => target.account && target.manifest === targets[0]!.manifest))
            ? targets[0]! : null;
    };
    const canonicalResourceActivationTargets =
        committedContributes?.activationTargets
        ?? authoritativeContributes.activationTargets;
    const resolveCanonicalResourceActivationTarget = (pluginId: string, localId?: string) => {
        const targets = canonicalResourceActivationTargets.filter((target) => (
            target.pluginId === pluginId
            && (localId === undefined || deriveActivationTargetRegistrationRights(target)
                .some(right => right.family === 'resources' && right.localId === localId))
        ));
        return targets.length === 1 ? targets[0]! : null;
    };
    const resourceGenerations = new Map<string, ResourceGeneration>(
        [...(committed?.generations.entries() ?? [])].map(([pluginId, generation]) => {
            const target = resolveCanonicalResourceActivationTarget(pluginId);
            return [
                pluginId,
                Object.freeze({
                    pluginId,
                    immutableGenerationId: generation.immutableGenerationId,
                    rootPath: generation.rootPath,
                    files: generation.record.files,
                    ...(target?.manifest.brand?.iconResourceId === undefined
                        ? {}
                        : { brandIconResourceId: target.manifest.brand.iconResourceId }),
                    ...(target?.manifest.brand?.monochrome === undefined
                        ? {}
                        : { brandMonochrome: target.manifest.brand.monochrome }),
                }),
            ];
        }),
    );
    // Some runtime callers provide an already-resolved registry for their own
    // projection lifecycle. Resource authority must not be inherited from that
    // optional handoff: re-resolve the store-owned current projection before
    // joining declarations to the durable commit. The authoritative execution
    // scope still bounds which canonical resource plugins this runtime may expose.
    const admittedResourcePluginIds = new Set([
        ...authoritativeContributes.resources.flatMap((resource) => (
            resource.pluginId ? [resource.pluginId] : []
        )),
        ...(authoritativeContributes.promptAssets ?? []).map((asset) => asset.pluginId),
    ]);
    const canonicalResourceRegistry = committedContributes ?? authoritativeContributes;
    const committedResourceContributes = canonicalResourceRegistry.resources
        .filter((resource) => (
            resource.pluginId !== undefined
            && admittedResourcePluginIds.has(resource.pluginId)
            // Full catalog projection deliberately retains unrelated dynamic
            // declarations during a scoped candidate. Do not make a cold
            // plugin's producer an install prerequisite; do keep a requested
            // plugin's declaration so the strict Resource owner rejects a
            // missing producer instead of silently omitting it.
            && (
                !isDynamicPluginResourceContributionV2(resource.definition)
                || (
                    (committed || accountActivationSources)
                    && (resource.definition.execution?.target ?? 'daemon') === (params?.accountExecution ? 'account' : 'daemon')
                    &&
                    // A restored development declaration can precede source
                    // re-admission. Only the canonical admission map grants
                    // Resource authority; declarations alone cannot bind it.
                    candidateOccurrenceIdsByPluginId.has(resource.pluginId)
                    && (
                        scopedResourcePluginIds === null
                        || scopedResourcePluginIds.has(resource.pluginId)
                    )
                )
            )
        ));
    // Bundled and development occurrences have no immutable package generation.
    // Bind their file declarations to the same admitted source as activation.
    if (!params?.accountExecution) {
        const packagedResourcePluginIds = new Set(committedResourceContributes.flatMap(resource => (
            resource.pluginId && !isDynamicPluginResourceContributionV2(resource.definition)
                ? [resource.pluginId] : []
        )));
        for (const declaration of canonicalResourceRegistry.pluginDeclarations ?? []) {
            const { pluginId } = declaration;
            if (!packagedResourcePluginIds.has(pluginId) || resourceGenerations.has(pluginId)) continue;
            const occurrenceId = candidateOccurrenceIdsByPluginId.get(pluginId);
            const custody = admittedPluginSourceCustodiesByPluginId.get(pluginId);
            if (!occurrenceId || !custody) continue;
            const target = resolveCanonicalResourceActivationTarget(pluginId);
            const authority = (target
                ? resolveCommittedActivationSource(target)
                : resolveBundledActivationSource(declaration))?.sourceAuthority;
            if (!authority) continue;
            const rootPath = authority.kind === 'bundled_first_party' ? authority.resolvedRoot
                : authority.kind === 'development' ? authority.canonicalRoot : null;
            if (!rootPath || (target && !pluginSourceCustodyEqual(resolvePluginSourceCustody(authority), custody))) continue;
            const brand = (target?.manifest ?? declaration.manifest).brand;
            resourceGenerations.set(pluginId, {
                pluginId, immutableGenerationId: occurrenceId, rootPath, files: null,
                ...(brand?.iconResourceId === undefined ? {} : { brandIconResourceId: brand.iconResourceId }),
                ...(brand?.monochrome === undefined ? {} : { brandMonochrome: brand.monochrome }),
            });
        }
    }
    const hasCommittedResourceActivationTarget = (pluginId: string): boolean => {
        const targets = canonicalResourceActivationTargets.filter((target) => (
            target.pluginId === pluginId
        ));
        return targets.length === 1 || (targets.length > 0 && targets.every(target => target.account
            && target.manifest === targets[0]!.manifest));
    };
    const resolveServerFeaturesSnapshot = params?.resolveServerFeaturesSnapshot;
    // Both portable and release-less preparation load the exact module through
    // the canonical activation source/loader, without activating it.
    const loadCollectionMigrationModule = async (
        source: NonNullable<ReturnType<typeof resolveCommittedActivationSource>>,
        target: Parameters<typeof resolveCommittedActivationSource>[0],
    ) => {
        if (source.kind === 'bundled' && source.prepare) {
            try { await source.prepare(); } catch { await source.prepare(); }
        }
        const cacheKey = resolveCollectionCandidateModuleCacheKey(source);
        const module = await loadPluginModule({ source, ...(cacheKey ? { cacheKey } : {}) });
        // A prepared graph already projected its author manifest at admission;
        // its executable namespace contains callbacks, not a second manifest.
        return projectPluginAuthorModule(source.kind === 'prepared'
            ? { ...module, manifest: target.manifest }
            : module);
    };
    const accountStorageHost = createAccountPluginDataStorageHost({
        retirementSignal: consumerAssembly.allRetirementSignal,
        contracts: scopedActionRuntime
            ? Object.freeze([])
            : (authoritativeContributes.accountCollections ?? Object.freeze([]))
                .map((entry) => entry.definition),
        writerClaims: processAccountPluginWriterClaims,
        ...(params?.accountStorageDependencies ?? {}),
        ...(accountCredentialAuthority && !params?.accountExecution
            ? {
                readCredentials: accountCredentialAuthority.readCredentials,
                isCurrentAccount: () => false,
                resolveAccountScopeKey: () => null,
                subscribeChanges: () => () => {},
            }
            : {}),
        ...(params?.accountExecution ? {
            readCredentials: readSessionCredentials,
            isCurrentAccount: async () => await params.accountExecution!.isCredentialCurrent?.() !== false
                && params.accountExecution!.isCurrent(),
            resolveAccountScopeKey: () => resolveAccountSettingsScopeKey(params.accountExecution!.credentials),
            resolveBaseUrl: () => params.accountExecution!.serverUrl,
        } : {}),
        // Collection admission and plugin-facing feature decisions consume the SAME
        // daemon snapshot resolver; the host does not keep a second one.
        ...(resolveServerFeaturesSnapshot ? { resolveServerFeaturesSnapshot } : {}),
        // Bundled first-party and development/drop-in custody is selected by
        // this daemon, not by a portable Account release, so only those claim
        // a release-less Account intent with their admitted manifest.
        resolveReleaseLessDeclaration: (pluginId) => (
            scopedActionRuntime || !releaseLessDeclarationsByPluginId.get(pluginId)?.claimsAccountIntent
                ? null : releaseLessDeclarationsByPluginId.get(pluginId)?.manifest ?? null
        ),
        resolveReleaseLessCollectionMigrations: async (pluginId) => {
            const declaration = releaseLessDeclarationsByPluginId.get(pluginId)?.manifest;
            const target = resolveExactActivationTarget(pluginId);
            if (scopedActionRuntime || !declaration || !target) return null;
            const source = resolveCommittedActivationSource(target);
            if (!source) return null;
            const projected = await loadCollectionMigrationModule(source, target);
            if (target.sourceSpec?.kind === 'bundled') {
                // Publication can compact Action schemas independently of the
                // daemon module. Bind callbacks to the exact Collection declarations.
                const manifest = projected.manifest;
                if (manifest.id !== declaration.id || manifest.version !== declaration.version
                    || !isDeepStrictEqual(manifest.contributes.accountCollections, declaration.contributes.accountCollections)) return null;
            } else if (serializeCanonicalPluginManifest(projected.manifest) !== serializeCanonicalPluginManifest(declaration)) {
                return null;
            }
            return projected.module.collectionMigrations;
        },
    });
    const bindDynamicResourceAccountStorage = createPluginResourceAccountStorageResolver({
        accountStorage: accountStorageHost,
    });
    // §3.6.1: the dynamic arm of the resource family is bound to the runtime
    // producer its plugin registered during activation. The packaged arm has no
    // producer and contributes nothing here.
    const dynamicResourceProducers = committedResourceContributes.flatMap((resource): StableDynamicPluginResourceProducer[] => {
        if (!resource.pluginId || !isDynamicPluginResourceContributionV2(resource.definition)) return [];
        const pluginId = resource.pluginId;
        const localId = resource.definition.id;
        const target = resolveCanonicalResourceActivationTarget(pluginId, localId);
        if (!target) throw new Error(`Resource activation target is unavailable for '${pluginId}'`);
        const readRegisteredRuntime = () => {
            const entry = [...activatedRegistry.targetRegistrations].reverse().find((candidate) => (
                candidate.pluginId === pluginId
                && candidate.registration.family === 'resources'
                && candidate.registration.localId === localId
            ));
            if (!entry || entry.registration.family !== 'resources'
                || !activatedRegistry.isPluginOccurrenceCurrent(pluginId, entry.occurrenceId)) {
                throw new PluginError({ code: 'plugin_resource_producer_unavailable',
                    message: 'Dynamic resource has no current registered runtime producer' });
            }
            return entry.registration.value;
        };
        const cold = !activatedRegistry.targetActivationFacts.some((fact) => fact.pluginId === pluginId);
        const revalidateResourceSource = async (signal: AbortSignal) => {
            if (accountActivationSources && !await accountActivationSources.revalidate(pluginId, signal)) {
                signal.throwIfAborted();
                throw new PluginError({ code: 'plugin_generation_stale', message: 'Account Resource custody is no longer current' });
            }
        };
        type DynamicRuntime = StableDynamicPluginResourceProducer['runtime'];
        // Host-private preparation adds the optional method only when the
        // admitted registration supplies it; absence is not an undefined arm.
        const runtime: { -readonly [Key in keyof DynamicRuntime]: DynamicRuntime[Key] } = {
            async read(options) {
                await revalidateResourceSource(options.signal);
                return await readRegisteredRuntime().read(options);
            },
            observe(invalidate, options) { return readRegisteredRuntime().observe(invalidate, options); },
        };
        const hostAccessRequests = resolveManifestHostAccessRequests({
            manifest: target.manifest, pluginId,
            contribution: { family: 'resources', localId },
            requestIds: resource.definition.hostAccess,
        });
        return [Object.freeze({
            pluginId, localId,
            hostAccessRequests: projectPluginResourceHostAccessSelections(
                pluginId, hostAccessRequests, resolveOptionalAccess(pluginId),
            ),
            // Activation facts also include unavailable plugins. Resolve at
            // the Resource callback boundary so admission can contain the
            // failure and preserve activation's plugin-scoped diagnostic.
            // Eager resolution here would reject the entire daemon registry.
            runtime,
            // Resource callbacks can call the Action owner and other Resources.
            // Admit their first bytes after the complete registry is published.
            async prepareRuntime() {
                const previousFacts = activatedRegistry.targetActivationFacts;
                if (cold) await activatedRegistry.activateContributionsOnDemand([{ pluginId, family: 'resources', localId }]);
                await refreshActivatedConsumersIfChanged(previousFacts);
                const createProducer = readRegisteredRuntime().createProducer;
                if (createProducer) runtime.createProducer = async options => {
                    await revalidateResourceSource(options.signal);
                    const producer = await createProducer.call(readRegisteredRuntime(), options);
                    return {
                        ...(producer.invoke ? { invoke: producer.invoke.bind(producer) } : {}),
                        ...(producer.notify ? { notify: producer.notify.bind(producer) } : {}),
                        async read(readOptions) {
                            await revalidateResourceSource(readOptions.signal);
                            return await producer.read(readOptions);
                        },
                        observe: (invalidate, observeOptions) => producer.observe(invalidate, observeOptions),
                        dispose: () => producer.dispose(),
                    };
                };
            },
        })];
    });
    resourcesOwner = resourceGenerations.size > 0 || dynamicResourceProducers.length > 0
        ? await createStablePluginResourcesOwner({
            registry: {
                resources: committedResourceContributes.flatMap((resource) => {
                    if (resource.pluginId === undefined) return [];
                    if (
                        scopedActionRuntime
                        && isDynamicPluginResourceContributionV2(resource.definition)
                        && (resource.definition.hostAccess?.length ?? 0) > 0
                    ) return [];
                    const generation = resourceGenerations.get(resource.pluginId);
                    const dynamic = isDynamicPluginResourceContributionV2(resource.definition);
                    if (!generation && !dynamic) return [];
                    if (generation && generation.files === null && !dynamic) {
                        return [Object.freeze({ ...resource, pluginRootPath: generation.rootPath })];
                    }
                    if (!hasCommittedResourceActivationTarget(resource.pluginId)) {
                        throw new Error(`Committed resource activation target is unavailable for '${resource.pluginId}'`);
                    }
                    const target = resolveCanonicalResourceActivationTarget(resource.pluginId,
                        isDynamicPluginResourceContributionV2(resource.definition) ? resource.definition.id : undefined)!;
                    return [Object.freeze({
                        ...resource,
                        pluginRootPath: generation?.rootPath ?? dirname(target.manifestPath),
                    })];
                }),
            },
            generations: resourceGenerations,
            dynamicOccurrenceIdsByPluginId: candidateOccurrenceIdsByPluginId,
            isDynamicOccurrenceCurrent: (pluginId, occurrenceId) => (
                activatedRegistry.isPluginOccurrenceCurrent(
                    pluginId,
                    occurrenceId as PluginRuntimeOccurrenceId,
                )
            ),
            dynamicProducers: scopedActionRuntime
                ? dynamicResourceProducers.filter((producer) => (
                    (producer.hostAccessRequests?.length ?? 0) === 0
                ))
                : dynamicResourceProducers,
            bindDynamicResourceAccountStorage,
            readDemandAccountId: () => !params?.accountExecution && !scopedActionRuntime && sessionCredentials
                && getActiveAccountSettingsSnapshot()?.scopeKey === resolveAccountSettingsScopeKey(sessionCredentials)
                ? readAccountIdFromToken(sessionCredentials.token) : null,
            bindDynamicResourceCustody: async binding => {
                const approvalContext = binding.approvalContext;
                const authorization = approvalContext?.externalActionExecutionAuthorization;
                if (authorization && authorization.binding.accountId !== binding.requesterAccountId) {
                    throw new PluginError({ code: 'plugin_resource_demand_unavailable', message: 'Resource demand belongs to another requester' });
                }
                if (approvalContext && authorization?.binding.telemetryCollectorCodec === true
                    && binding.pluginId === DATABASE_CAPTURE_RESOURCE_REF_V1.pluginId
                    && binding.resourceId === DATABASE_CAPTURE_RESOURCE_REF_V1.contributionId
                    && readRetainedVerifiedExternalActionRequester(authorization)) {
                    // The collector codec carries Home's admitted Environment facts without requester credentials.
                    const services = createProjectionPluginServices({ pluginId: binding.pluginId, signal: binding.signal,
                        approvalContext: { ...approvalContext, signal: binding.signal } });
                    if (services?.availability('storage').status !== 'available') return undefined;
                    return Object.freeze({ daemonStorage: services.storage.daemon, deploymentDatabases: services.deploymentDatabases });
                }
                const requester = readRequesterAccountActionContext(authorization);
                if (!requester && approvalContext && authorization && isRestrictedDeploymentCarrierCodecV1(authorization.binding)
                    && isSelectedDeploymentDatabaseReadV1(authorization.binding.deploymentReadAdmission)
                    && binding.pluginId === DATABASE_PLUGIN_ID_V1 && binding.resourceId === DATABASE_CONNECTION_RESOURCE_ID_V1
                    && readRetainedVerifiedExternalActionRequester(authorization)) {
                    // Follows share this producer, so the admitted root lives as long as it does, not as long as the first follow.
                    const http = authorization.requesterHttpProjection;
                    const installation = readInstallationIdentityIfExistsSync();
                    if (!http || !installation) return undefined;
                    const isCurrent = async () => !binding.signal.aborted
                        && readInstallationIdentityIfExistsSync()?.installationId === installation.installationId;
                    const retained = await projectExternalActionRequesterHttpAuthorization({ authorization, rootAdmitted: true,
                        serverId: http.serverId, serverIdentityId: http.serverIdentityId, serverHttpBaseUrl: http.serverHttpBaseUrl,
                        target: authorization.binding.target, installationId: installation.installationId,
                        privateKey: installation.privateKey, isCurrent, signal: binding.signal });
                    if (!retained) return undefined;
                    const services = createProjectionPluginServices({ pluginId: binding.pluginId, signal: binding.signal,
                        approvalContext: { ...approvalContext, signal: binding.signal, externalActionExecutionAuthorization:
                            retainVerifiedExternalActionRequester({ authorization: retained, isCurrent }) } });
                    if (services?.availability('deploymentDatabases').status !== 'available') return undefined;
                    return Object.freeze({ requesterAccount: { accountId: binding.requesterAccountId },
                        deploymentDatabases: services.deploymentDatabases });
                }
                if (authorization && !requester?.retainForOperation) return undefined;
                // Keep the installed occurrence while replacing the finite
                // ingress lifetime with its already-admitted requester custody.
                const retained = await requester?.retainForOperation?.(binding.signal);
                const captured = readRequesterAccountActionContext(retained?.authorization);
                if (binding.signal.aborted || (retained && !captured)) {
                    await retained?.dispose();
                    return undefined;
                }
                const release = async () => {
                    binding.signal.removeEventListener('abort', onAbort);
                    await retained?.dispose();
                };
                const onAbort = () => {
                    void release().catch(() => logger.debug('[PLUGIN RESOURCE] Requester custody cleanup failed'));
                };
                if (retained) binding.signal.addEventListener('abort', onAbort, { once: true });
                try {
                    const retainedApprovalContext = approvalContext && {
                        ...approvalContext,
                        ...(retained ? { externalActionExecutionAuthorization: retained.authorization } : {}),
                        signal: binding.signal,
                    };
                    const sessionAccount = captured?.savedSecretOperationContext;
                    const accountStorage = bindDynamicResourceAccountStorage({
                        ...binding,
                        requester: {
                            ...binding.requesterContext,
                            accountId: binding.requesterAccountId,
                            approvalContext: retainedApprovalContext,
                            sessionAccount,
                        },
                    });
                    const services = createProjectionPluginServices({ pluginId: binding.pluginId, signal: binding.signal,
                        ...(retainedApprovalContext ? { approvalContext: retainedApprovalContext } : {}),
                        ...(sessionAccount ? { requesterAccount: sessionAccount } : {}) });
                    if (services?.availability('secrets').status !== 'available') {
                        if (accountStorage) return Object.freeze({ accountStorage });
                        await release();
                        return undefined;
                    }
                    const machineId = params?.resolveCurrentMachineId?.();
                    const identity = readInstallationIdentityIfExistsSync();
                    return Object.freeze({ secrets: Object.freeze({ readSavedSecret: services.secrets.readSavedSecret }),
                        ...(accountStorage ? { accountStorage } : {}),
                        ...(machineId && identity ? { chosenMachine: Object.freeze({ machineId, installationId: identity.installationId }) } : {}),
                        ...(services.availability('storage').status === 'available' ? { daemonStorage: services.storage.daemon } : {}),
                        ...(services.availability('deploymentDatabases').status === 'available' ? { deploymentDatabases: services.deploymentDatabases } : {}),
                        ...(services.databaseEngines ? { databaseEngines: services.databaseEngines } : {}),
                        ...(services.worktreeEnvironment ? { worktreeEnvironment: services.worktreeEnvironment } : {}),
                    });
                } catch (error) {
                    onAbort();
                    throw error;
                }
            },
            invokeDemand: input => uiResourceWatches.invokeDemand(input),
            // The Account activation source and invocation own this registry's
            // authority. Receiver Settings hydration is a different lifetime.
            ...(params?.accountExecution ? { accountContext: 'admitted' as const } : {}),
            bindDynamicResourceActions: binding => createDynamicResourceActionBinding({
                binding,
                invoke: request => invokeContributedAction(request),
                readCaller: () => {
                    if (!isCurrentPluginOccurrence(binding.pluginId, binding.occurrenceId)) return null;
                    const sourceCustody = readCurrentPluginSourceCustody(binding.pluginId);
                    if (!sourceCustody) return null;
                    return Object.freeze({ kind: 'plugin' as const, pluginId: binding.pluginId,
                        occurrenceId: binding.occurrenceId, sourceCustody,
                        contribution: Object.freeze({ id: binding.resourceId, qualifiedId: `${binding.pluginId}/resources/${binding.resourceId}` }),
                    });
                },
            }),
            ...(params?.resolveSessionResourceAccess
                ? { resolveSessionResourceAccess: params.resolveSessionResourceAccess }
                : {}),
            isPluginCurrent: pluginId => consumerAssembly.isPluginCurrent(pluginId)
                && (accountActivationSources?.isCurrent(pluginId) ?? true),
        })
        : undefined;
    for (const asset of authoritativeContributes.promptAssets ?? []) {
        const assetGeneration = committed?.generations.get(asset.pluginId);
        if (assetGeneration && !hasCommittedResourceActivationTarget(asset.pluginId)) {
            throw new Error(`Committed prompt asset activation target is unavailable for '${asset.pluginId}'`);
        }
    }
    const resolveRuntimeConsumerLifecycle = consumerAssembly.resolveLifecycle;
    const devicePoolAdapters = new WeakMap<object, import('@/daemon/devices/simulator/adapter').SimulatorPlatformPreviewAdapter>();
    const isPluginConsumerCurrent = (pluginId: string): boolean => consumerAssembly.isPluginCurrent(pluginId)
        && (accountActivationSources?.isCurrent(pluginId) ?? true);
    const readCurrentPluginOccurrenceId = (pluginId: string): PluginRuntimeOccurrenceId | null => isPluginConsumerCurrent(pluginId)
        ? consumerAssembly.readPluginOccurrenceId(pluginId) : null;
    const isCurrentPluginOccurrence = (pluginId: string, occurrenceId: string): boolean => (
        readCurrentPluginOccurrenceId(pluginId) === occurrenceId
    );
    async function prepareUiResourceDemand(input: Readonly<{
        callerPluginId: string;
        expectedCallerOccurrenceId: string;
        resourceId?: string;
        readAuthority?: import('@happier-dev/protocol/plugins/ui/client').PluginUiReadAuthorityReferenceV1['readAuthority'];
        signal?: AbortSignal;
    }>): Promise<void> {
        if (isCurrentPluginOccurrence(input.callerPluginId, input.expectedCallerOccurrenceId)) return;
        // A mounted cold declaration names the source-admitted desired
        // occurrence. A stale or undeclared request cannot activate code.
        if (!consumerAssembly.isOccurrenceCurrent()
            || !consumerAssembly.isPluginCurrent(input.callerPluginId)
            || candidateOccurrenceIdsByPluginId.get(input.callerPluginId) !== input.expectedCallerOccurrenceId) return;
        const localId = input.readAuthority?.consumer.localId ?? input.resourceId;
        const family = input.readAuthority ? 'actions' as const : 'resources' as const;
        const resource = input.readAuthority ? authoritativeContributes.actions.find(candidate => (
            candidate.pluginId === input.callerPluginId && candidate.definition.id === localId
        )) : committedResourceContributes.find((candidate) => (
            candidate.pluginId === input.callerPluginId
            && candidate.definition.id === localId
            && isDynamicPluginResourceContributionV2(candidate.definition)
        ));
        if (!resource || !localId || input.readAuthority && input.readAuthority.consumer.pluginId !== input.callerPluginId) return;
        if (input.signal?.aborted) {
            throw new PluginError({ code: 'plugin_resource_aborted', message: 'Resource operation was aborted' });
        }
        await activateContributionsOnDemand([{
            pluginId: input.callerPluginId, family, localId,
        }]);
    }
    const readCurrentPluginSourceCustody = (pluginId: string): PluginSourceCustody | null => isPluginConsumerCurrent(pluginId)
        ? consumerAssembly.readPluginSourceCustody(pluginId) : null;
    const captureCurrentPluginOccurrence = (
        pluginId: string,
    ): Readonly<{
        occurrenceId: PluginRuntimeOccurrenceId;
        sourceCustody: PluginSourceCustody;
    }> | null => {
        if (
            !isPluginConsumerCurrent(pluginId)
            || !activatedRegistry.activatedPluginIds.has(pluginId)
        ) return null;
        const occurrenceId = readCurrentPluginOccurrenceId(pluginId);
        if (!occurrenceId) return null;
        const sourceCustody = readCurrentPluginSourceCustody(pluginId);
        if (
            !sourceCustody
            || !isCurrentPluginOccurrence(pluginId, occurrenceId)
        ) return null;
        return Object.freeze({ occurrenceId, sourceCustody });
    };
    const isCapturedPluginOccurrenceCurrent = (input: Readonly<{
        pluginId: string;
        occurrenceId: PluginRuntimeOccurrenceId;
    }>): boolean => isPluginConsumerCurrent(input.pluginId)
        && isCurrentPluginOccurrence(input.pluginId, input.occurrenceId);
    const resolveAdmittedPluginMaterializationRef = (
        pluginId: string,
    ): PluginMachineMaterializationRefV1 | null => {
        if (!isPluginConsumerCurrent(pluginId)) return null;
        let machineId: string | null | undefined;
        try {
            machineId = params?.resolveCurrentMachineId?.();
        } catch {
            return null;
        }
        const materialization = PluginMachineMaterializationRefV1Schema.safeParse({
            machineId,
            materializationId:
                authoritativeContributes.materializationIdsByPluginId?.[pluginId]
                ?? releaseLessDeclarationsByPluginId.get(pluginId)?.materializationId,
            pluginId,
        });
        return materialization.success ? Object.freeze(materialization.data) : null;
    };
    const resolveCurrentPluginMaterializationRef = (
        pluginId: string,
    ): PluginMachineMaterializationRefV1 | null => {
        // Effect callers require an active runtime. Host review and demand
        // reads can resolve the admitted declaration without starting it.
        return activatedRegistry.activatedPluginIds.has(pluginId)
            ? resolveAdmittedPluginMaterializationRef(pluginId)
            : null;
    };
    const configuredEventDemandCallerConflicts = new Map<string, string>();
    const clearConfiguredEventDemandCallerConflicts = (pluginIds?: readonly string[]): void => {
        if (pluginIds === undefined) {
            configuredEventDemandCallerConflicts.clear();
            return;
        }
        for (const key of configuredEventDemandCallerConflicts.keys()) {
            const separator = key.indexOf('\u0000');
            const pluginId = separator === -1 ? key : key.slice(0, separator);
            if (pluginIds.includes(pluginId)) configuredEventDemandCallerConflicts.delete(key);
        }
    };
    let automationEventCatalogInvalidationEpoch = 0;
    let observedEmptyEventCatalog: Readonly<{
        accountLifetime: ReturnType<typeof getActiveAccountSettingsSnapshotLifetimeToken>;
        epoch: number;
    }> | null = null;
    let activeAutomationCatalogRefresh: Promise<void> | null = null;
    const invalidateObservedEmptyEventCatalog = (): void => {
        automationEventCatalogInvalidationEpoch += 1;
        observedEmptyEventCatalog = null;
    };
    const isObservedAccountEventCatalogEmpty = (
        accountLifetime: ReturnType<typeof getActiveAccountSettingsSnapshotLifetimeToken>,
    ): boolean => (
        observedEmptyEventCatalog !== null
        && observedEmptyEventCatalog.accountLifetime === accountLifetime
        && observedEmptyEventCatalog.epoch === automationEventCatalogInvalidationEpoch
    );
    const observeAccountEventCatalogReadResult = (observation: Readonly<{
        accountLifetime: ReturnType<typeof getActiveAccountSettingsSnapshotLifetimeToken>;
        readEpoch: number;
        result: unknown;
    }>): void => {
        if (
            observation.readEpoch !== automationEventCatalogInvalidationEpoch
            || getActiveAccountSettingsSnapshotLifetimeToken() !== observation.accountLifetime
        ) return;
        if (!observation.result || typeof observation.result !== 'object') return;
        const record = observation.result as Readonly<{ kind?: unknown; revision?: unknown; definitions?: unknown }>;
        if (
            record.revision === '0'
            && (record.kind === 'unchanged'
                || (record.kind === 'page' && Array.isArray(record.definitions) && record.definitions.length === 0))
        ) {
            observedEmptyEventCatalog = {
                accountLifetime: observation.accountLifetime,
                epoch: observation.readEpoch,
            };
        } else if (record.kind === 'page' || record.kind === 'unchanged') {
            observedEmptyEventCatalog = null;
        }
    };
    const awaitActiveAutomationCatalogRefresh = async (signal: AbortSignal): Promise<void> => {
        const inFlight = activeAutomationCatalogRefresh;
        if (!inFlight) return;
        signal.throwIfAborted();
        let onAbort: (() => void) | undefined;
        try {
            await Promise.race([
                inFlight.catch(() => undefined),
                new Promise<void>((_, reject) => {
                    onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
                    signal.addEventListener('abort', onAbort, { once: true });
                }),
            ]);
        } finally {
            if (onAbort) signal.removeEventListener('abort', onAbort);
        }
    };
    async function readConfiguredAutomationEventSourceDemand(
        pluginId: string,
        signal: AbortSignal,
    ): Promise<boolean> {
        signal.throwIfAborted();
        const accountLifetime = getActiveAccountSettingsSnapshotLifetimeToken();
        const target = resolveExactActivationTarget(pluginId);
        if (!target) throw new Error('automation_event_source_demand_unavailable');
        const transportKinds = new Set<AutomationEventSourcesListTransportV1['kind']>();
        for (const event of target.manifest.contributes.events ?? []) {
            if (event.kind !== 'event' || event.automation?.eligible !== true) continue;
            for (const kind of event.automation.source.supportedObservationTransports) transportKinds.add(kind);
        }
        if (transportKinds.size === 0) return false;
        const occurrenceId = candidateOccurrenceIdsByPluginId.get(pluginId);
        const sourceCustody = admittedPluginSourceCustodiesByPluginId.get(pluginId);
        const materialization = resolveAdmittedPluginMaterializationRef(pluginId);
        if (!occurrenceId || !sourceCustody || !materialization) {
            throw new Error('automation_event_source_demand_unavailable');
        }
        const conflictKey = `${pluginId}\u0000${occurrenceId}\u0000${materialization.materializationId}`;
        if (configuredEventDemandCallerConflicts.has(conflictKey)) return false;
        const actionIds = [...new Set((target.manifest.contributes.events ?? []).flatMap(event =>
            event.kind === 'event' && event.automation?.completionOutcome !== undefined
                ? event.automation.completesActionIds ?? [] : []))];
        const readAfterActionDemand = async (credentials: StoredCredentials): Promise<boolean> =>
            actionIds.length > 0 && await readCliHasAfterActionAutomationsV1({
                token: credentials.token, serverHttpBaseUrl: resolveServerHttpBaseUrl(),
            }, actionIds);
        await awaitActiveAutomationCatalogRefresh(signal);
        signal.throwIfAborted();
        if (isObservedAccountEventCatalogEmpty(accountLifetime)) {
            if (actionIds.length > 0) {
                const credentials = await readSessionCredentials();
                signal.throwIfAborted();
                if (!credentials) throw new Error('automation_event_source_demand_unavailable');
                if (getActiveAccountSettingsSnapshotLifetimeToken() !== accountLifetime) {
                    throw new Error('automation_event_source_demand_unavailable');
                }
                return await readAfterActionDemand(credentials);
            }
            return false;
        }
        // Let machine availability publication and this plugin's own release-less
        // declaration claim settle before probing stored definitions so cold
        // startups do not hit 409 caller_materialization_not_current races.
        await awaitDaemonDeclarationTransportReady(signal);
        signal.throwIfAborted();
        await claimReleaseLessDeclaration(pluginId).catch(() => undefined);
        signal.throwIfAborted();
        const credentials = await readSessionCredentials();
        signal.throwIfAborted();
        if (!credentials) throw new Error('automation_event_source_demand_unavailable');
        // An adopted catalog may have refreshed while this probe was waiting for publication.
        if (isObservedAccountEventCatalogEmpty(accountLifetime)) {
            if (getActiveAccountSettingsSnapshotLifetimeToken() !== accountLifetime) {
                throw new Error('automation_event_source_demand_unavailable');
            }
            return await readAfterActionDemand(credentials);
        }
        const transport = createAutomationEventStoredDefinitionsHttpTransportV1({
            credentials,
            revalidateCaller: async () => {
                const current = resolveAdmittedPluginMaterializationRef(pluginId);
                const currentCustody = admittedPluginSourceCustodiesByPluginId.get(pluginId);
                return current !== null
                    && arePluginMachineMaterializationRefsEqual(current, materialization)
                    && candidateOccurrenceIdsByPluginId.get(pluginId) === occurrenceId
                    && currentCustody !== undefined
                    && pluginSourceCustodyEqual(currentCustody, sourceCustody);
            },
        });
        const readEpoch = automationEventCatalogInvalidationEpoch;
        const remainingReads = new AbortController();
        const readSignal = AbortSignal.any([signal, remainingReads.signal]);
        const reads = [...transportKinds].map(kind => transport.read({
            caller: { pluginId, occurrenceId, sourceCustody, materialization },
            input: { transport: { kind }, pageSize: 1 },
            signal: readSignal,
        }).then(
            page => ({ ok: true, page }) as const,
            error => ({ ok: false, error }) as const,
        ));
        try {
            // Start the independent Home reads together, but retain the
            // declaration's precedence for a positive result or refusal.
            for (const read of reads) {
                const result = await read;
                if (!result.ok) {
                    if (
                        result.error instanceof AutomationEventStoredDefinitionsConflictError
                        && isCallerScopedStoredDefinitionsConflictCode(result.error.code)
                    ) {
                        configuredEventDemandCallerConflicts.set(conflictKey, result.error.code);
                        return false;
                    }
                    throw result.error;
                }
                signal.throwIfAborted();
                if (getActiveAccountSettingsSnapshotLifetimeToken() !== accountLifetime) {
                    throw new Error('automation_event_source_demand_unavailable');
                }
                // A demand read supplies no revision or cursor, so it requires a page.
                const { page } = result;
                if (!page || typeof page !== 'object'
                    || !('kind' in page) || page.kind !== 'page'
                    || !('definitions' in page) || !Array.isArray(page.definitions)) {
                    throw new Error('automation_event_source_demand_unavailable');
                }
                observeAccountEventCatalogReadResult({ accountLifetime, readEpoch, result: page });
                if (page.definitions.length > 0) return true;
            }
        } finally {
            remainingReads.abort();
        }
        return await readAfterActionDemand(credentials);
    }
    const resolveCurrentMediatorContributionMaterializationRef = (
        mediator: Readonly<{
            pluginId: string;
            contributionLocalId: string;
        }>,
    ): PluginMachineMaterializationRefV1 | null => {
        const materialization = resolveCurrentPluginMaterializationRef(mediator.pluginId);
        if (!materialization) return null;
        const registered = activatedRegistry.targetRegistrations.some((entry) => (
            entry.pluginId === mediator.pluginId
            && isCurrentPluginOccurrence(entry.pluginId, entry.occurrenceId)
            && entry.registration.localId === mediator.contributionLocalId
        ));
        return registered ? materialization : null;
    };
    const revalidatePluginActionCallerMaterialization = async (
        candidate: PluginMachineMaterializationRefV1,
    ): Promise<boolean> => {
        const current = resolveCurrentPluginMaterializationRef(candidate.pluginId);
        return current !== null && arePluginMachineMaterializationRefsEqual(current, candidate);
    };
    const revalidatePluginActionCallerOccurrence = async (
        candidate: Readonly<{ pluginId: string; occurrenceId: string }>,
    ): Promise<boolean> => isCurrentPluginOccurrence(
        candidate.pluginId,
        candidate.occurrenceId as PluginRuntimeOccurrenceId,
    );
    const resolveCurrentPluginExecutionOrigin = async (
        pluginId: string,
        signal?: AbortSignal,
    ): Promise<PluginMachineExecutionOriginV1 | null> => {
        signal?.throwIfAborted();
        if (!params?.resolveCurrentMachineExecutionOriginContext) return null;
        const readCurrentCandidate = () => {
            const occurrenceId = readCurrentPluginOccurrenceId(pluginId);
            if (!occurrenceId) return null;
            if (authoritativeContributes.materializationIdsByPluginId?.[pluginId] !== undefined) {
                const materialization = resolveCurrentPluginMaterializationRef(pluginId);
                return materialization ? {
                    occurrenceId,
                    machineId: materialization.machineId,
                    materializationId: materialization.materializationId,
                } : null;
            }
            const sourceCustody = readCurrentPluginSourceCustody(pluginId);
            if (!sourceCustody || sourceCustody.kind === 'managed') return null;
            let machineId: string | null | undefined;
            try {
                machineId = params.resolveCurrentMachineId?.();
            } catch {
                return null;
            }
            return machineId ? { occurrenceId, machineId, sourceCustody } : null;
        };
        const before = readCurrentCandidate();
        if (!before) return null;
        let context: CurrentMachineExecutionOriginContext | null;
        try {
            context = await params.resolveCurrentMachineExecutionOriginContext(signal);
        } catch {
            return null;
        }
        signal?.throwIfAborted();
        const after = readCurrentCandidate();
        if (
            !context
            || !after
            || before.occurrenceId !== after.occurrenceId
            || context.machineId !== before.machineId
            || context.machineId !== after.machineId
        ) return null;
        const beforeOrigin = resolvePluginMachineExecutionOrigin({ pluginId, context, ...before });
        const afterOrigin = resolvePluginMachineExecutionOrigin({ pluginId, context, ...after });
        return beforeOrigin && afterOrigin && arePluginMachineExecutionOriginsEqual(beforeOrigin, afterOrigin)
            ? afterOrigin : null;
    };
    const resolveCurrentPluginApprovalReplayPlacement = async (
        pluginId: string,
        signal?: AbortSignal,
    ): ReturnType<NonNullable<ResolvedExecutablePluginRuntimeRegistry['resolveCurrentPluginApprovalReplayPlacement']>> => {
        signal?.throwIfAborted();
        if (!params?.resolveCurrentMachineExecutionOriginContext) return null;
        const captured = captureCurrentPluginOccurrence(pluginId);
        if (!captured) return null;
        let context: CurrentMachineExecutionOriginContext | null;
        try {
            context = await params.resolveCurrentMachineExecutionOriginContext(signal);
        } catch {
            return null;
        }
        signal?.throwIfAborted();
        if (
            !context
            || !isCapturedPluginOccurrenceCurrent({
                pluginId,
                occurrenceId: captured.occurrenceId,
            })
        ) return null;
        const placement = TargetActionApprovalReplayPlacementV1Schema.safeParse({
            // Replay uses the local profile; its portable Home identity travels
            // separately to the approval origin writer, never into placement.
            serverId: configuration.activeServerId,
            machineId: context.machineId,
        });
        return placement.success ? Object.freeze({ ...placement.data, serverIdentityId: context.serverIdentityId }) : null;
    };
    const collectionContractMatchesRef = (
        contract: NormalizedPluginAccountCollectionContractV1,
        ref: PluginCollectionContractRefV1,
    ): boolean => (
        contract.pluginId === ref.pluginId
        && contract.collectionId === ref.collectionId
        && contract.schemaVersion === ref.schemaVersion
        && contract.contractDigest === ref.contractDigest
    );
    const sameCollectionContractSet = (
        left: readonly NormalizedPluginAccountCollectionContractV1[],
        right: readonly PluginCollectionContractRefV1[],
    ): boolean => (
        left.length === right.length
        && left.every((contract) => right.some((ref) => collectionContractMatchesRef(contract, ref)))
    );

    const resolveCollectionCandidateModuleCacheKey = (
        source: PluginActivationSource<PluginDaemonModuleNamespace>,
    ): string | undefined => {
        if (source.kind !== 'bundled' || !source.sourceAuthority) return undefined;
        switch (source.sourceAuthority.kind) {
            case 'managed':
                return `managed:${source.sourceAuthority.immutableGenerationId}`;
            case 'bundled_first_party':
                return `packaged-runtime:${JSON.stringify(source.sourceAuthority.packagedRuntime)}`;
            case 'development':
                return [
                    'development',
                    source.sourceAuthority.registeredRootId,
                    source.sourceAuthority.observedRevision,
                ].join(':');
            case 'account_release':
                return undefined;
        }
    };
    const resolveExactCurrentCollectionMigrationArtifactDigest = (input: Readonly<{
        pluginId: string;
        releaseVersion: string;
        artifactDigest: PluginUiArtifactDigestV1;
    }>): PluginUiArtifactDigestV1 | null => {
        const matches = collectResolvedGeneratedReactNativeCollectionMigrationArtifactOwners(authoritativeContributes)
            .flatMap((owner) => {
                if (
                    owner.pluginId !== input.pluginId
                    || owner.pluginVersion !== input.releaseVersion
                ) return [];
                return (['web', 'ios', 'android'] as const).flatMap((platform) => {
                    const migration = findGeneratedReactNativeCollectionMigrationsModule({
                        owner,
                        platform,
                    });
                    return migration.entry?.digest === input.artifactDigest
                        ? [migration.entry]
                        : [];
                });
            });
        // The digest is a public stage identity only after it has been resolved
        // from a current, committed generated graph with the declared migration
        // export. A request cannot mint a parallel stage namespace by varying
        // this opaque value.
        return matches[0]?.digest ?? null;
    };
    const prepareCollectionMigrationCandidates = async (input: Readonly<{
        source: Readonly<{
            release: PluginReleaseRefV1;
            collectionContracts: readonly NormalizedPluginAccountCollectionContractV1[];
        }>;
        candidate: Readonly<{
            release: PluginReleaseRefV1;
            artifactDigest: PluginUiArtifactDigestV1;
            origin: PluginMachineExecutionOriginV1;
            collectionContracts: readonly PluginCollectionContractRefV1[];
        }>;
        signal: AbortSignal;
        isRequestCurrent(): boolean | Promise<boolean>;
    }>): Promise<
        | Readonly<{
            kind: 'prepared';
            bindings: readonly PluginCollectionCandidatePreparationBindingV1[];
        }>
        | Readonly<{
            kind: 'unavailable';
            code:
                | 'candidate_contract_mismatch'
                | 'candidate_currentness_changed'
                | 'candidate_preparation_unavailable';
        }>
    > => {
        const unavailable = (
            code: 'candidate_contract_mismatch' | 'candidate_currentness_changed' | 'candidate_preparation_unavailable',
        ) => Object.freeze({ kind: 'unavailable' as const, code });
        if (input.source.release.pluginId !== input.candidate.release.pluginId) {
            return unavailable('candidate_contract_mismatch');
        }
        const pluginId = input.candidate.release.pluginId;
        const captured = captureCurrentPluginOccurrence(pluginId);
        if (!captured) return unavailable('candidate_currentness_changed');
        const isCandidateCurrent = async (): Promise<boolean> => {
            if (input.signal.aborted) return false;
            let requestCurrent = false;
            try {
                requestCurrent = await input.isRequestCurrent();
            } catch {
                return false;
            }
            if (!requestCurrent || input.signal.aborted) return false;
            try {
                const currentOrigin = await resolveCurrentPluginExecutionOrigin(pluginId, input.signal);
                return !input.signal.aborted
                    && isCapturedPluginOccurrenceCurrent({
                        pluginId,
                        occurrenceId: captured.occurrenceId,
                    })
                    && currentOrigin !== null
                    && arePluginMachineExecutionOriginsEqual(currentOrigin, input.candidate.origin);
            } catch {
                return false;
            }
        };
        if (!await isCandidateCurrent()) return unavailable('candidate_currentness_changed');

        const target = resolveExactActivationTarget(pluginId);
        if (
            !target
            || target.manifest.version !== input.candidate.release.version
        ) {
            return unavailable('candidate_contract_mismatch');
        }
        const artifactDigest = resolveExactCurrentCollectionMigrationArtifactDigest({
            pluginId,
            releaseVersion: input.candidate.release.version,
            artifactDigest: input.candidate.artifactDigest,
        });
        if (!artifactDigest) {
            return unavailable('candidate_contract_mismatch');
        }

        let projected: ReturnType<typeof projectPluginAuthorModule>;
        try {
            const source = resolveCommittedActivationSource(target);
            if (!source) return unavailable('candidate_preparation_unavailable');
            const sourceCustody = source.sourceAuthority
                ? resolvePluginSourceCustody(source.sourceAuthority)
                : null;
            if (
                !sourceCustody
                || !pluginSourceCustodyEqual(sourceCustody, captured.sourceCustody)
            ) return unavailable('candidate_currentness_changed');
            if (!await isCandidateCurrent()) return unavailable('candidate_currentness_changed');
            projected = await loadCollectionMigrationModule(source, target);
            if (!await isCandidateCurrent()) return unavailable('candidate_currentness_changed');
            // This validates the static manifest and callback projection but
            // intentionally never invokes `activate`.
        } catch {
            return !await isCandidateCurrent()
                ? unavailable('candidate_currentness_changed')
                : unavailable('candidate_preparation_unavailable');
        }
        if (
            serializeCanonicalPluginManifest(projected.manifest)
                !== serializeCanonicalPluginManifest(target.manifest)
        ) {
            return unavailable('candidate_contract_mismatch');
        }

        let targetContracts: readonly NormalizedPluginAccountCollectionContractV1[];
        try {
            targetContracts = normalizePluginAccountCollectionContractsV1({
                pluginId,
                contributions: projected.manifest.contributes.accountCollections,
            });
        } catch {
            return unavailable('candidate_contract_mismatch');
        }
        if (!sameCollectionContractSet(targetContracts, input.candidate.collectionContracts)) {
            return unavailable('candidate_contract_mismatch');
        }

        const stages: CollectionMigrationCandidateHandle[] = [];
        const bindings: PluginCollectionCandidatePreparationBindingV1[] = [];
        const retireStages = async (): Promise<void> => {
            await Promise.all(stages.map(async (stage) => {
                try {
                    await stage.retire();
                } catch {
                    // Each handle retains only its exact already-admitted
                    // Account authority; a later Availability retry owns any
                    // durable cleanup that could not complete here.
                }
            }));
        };
        try {
            for (const sourceContract of input.source.collectionContracts) {
                if (
                    sourceContract.pluginId !== input.source.release.pluginId
                    || !await isCandidateCurrent()
                ) {
                    await retireStages();
                    return unavailable('candidate_currentness_changed');
                }
                const targetContract = targetContracts.find((contract) => (
                    contract.collectionId === sourceContract.collectionId
                ));
                if (!targetContract) {
                    await retireStages();
                    return unavailable('candidate_contract_mismatch');
                }
                const binding: PluginCollectionCandidatePreparationBindingV1 = Object.freeze({
                    source: Object.freeze({
                        pluginId: sourceContract.pluginId,
                        collectionId: sourceContract.collectionId,
                        schemaVersion: sourceContract.schemaVersion,
                        contractDigest: sourceContract.contractDigest,
                    }),
                    target: Object.freeze({
                        pluginId: targetContract.pluginId,
                        collectionId: targetContract.collectionId,
                        schemaVersion: targetContract.schemaVersion,
                        contractDigest: targetContract.contractDigest,
                    }),
                    candidate: Object.freeze({
                        releaseVersion: input.candidate.release.version,
                        artifactDigest,
                    }),
                });
                const stage = accountStorageHost.createCollectionMigrationCandidate({
                    binding,
                    sourceContract,
                    targetContract,
                    declarations: projected.manifest.contributes.accountCollections,
                    runtime: projected.module.collectionMigrations,
                    signal: input.signal,
                    isOccurrenceCurrent: isCandidateCurrent,
                });
                stages.push(stage);
                await stage.prepare();
                bindings.push(binding);
            }
            if (!await isCandidateCurrent()) {
                await retireStages();
                return unavailable('candidate_currentness_changed');
            }
            return Object.freeze({
                kind: 'prepared' as const,
                bindings: Object.freeze(bindings),
            });
        } catch {
            await retireStages();
            return !await isCandidateCurrent()
                ? unavailable('candidate_currentness_changed')
                : unavailable('candidate_preparation_unavailable');
        }
    };
    const retireCollectionMigrationCandidates = async (input: Readonly<{
        bindings: readonly PluginCollectionCandidatePreparationBindingV1[];
        signal: AbortSignal;
        isRequestCurrent(): boolean | Promise<boolean>;
    }>): Promise<void> => {
        const isCurrent = async (): Promise<boolean> => {
            if (input.signal.aborted) return false;
            try {
                return await input.isRequestCurrent() && !input.signal.aborted;
            } catch {
                return false;
            }
        };
        if (!await isCurrent()) {
            throw new Error('Collection candidate retirement request is no longer current');
        }
        const results = await Promise.allSettled(input.bindings.map(async (binding) => {
            await accountStorageHost.retireCollectionMigrationCandidate({
                binding,
                signal: input.signal,
                isCurrent,
            });
        }));
        const failure = results.find((result) => result.status === 'rejected');
        if (failure) throw failure.reason;
    };
    /**
     * EU-4b: the daemon half of the live-resource transport for mounted plugin
     * UI surfaces. Resource invalidation and admitted read-authority withdrawal
     * share this subscription owner; each producer retains its own admission.
     */
    const uiResourceWatches = createStablePluginUiResourceWatchOwner({
            resources: resourcesOwner,
            isPluginConsumerCurrent,
            readPluginOccurrenceId: (pluginId) => readCurrentPluginOccurrenceId(pluginId),
            async observeReadAuthority({ authority, context, signal, retire }) {
                const runtimeRegistry = resolvedRuntimeRegistryOwner;
                if (!runtimeRegistry) throw new PluginError({ code: 'plugin_action_registry_unavailable' });
                let subscription: import('@happier-dev/plugin-sdk').Disposable | undefined;
                const attempt = await executeContributedAction({ runtimeRegistry,
                    actionId: buildQualifiedPluginContributionKey(authority.consumer), input: authority.input,
                    requiredReadOnly: true,
                    readObservation: { authorityPurpose: authority.purpose, invalidate() {}, retire,
                        accept(value) { subscription = value; } },
                    ...(params?.scopedActionRuntime ? { actionsSettings: params.scopedActionRuntime.actionsSettingsProvider.getActionsSettings() } : {}),
                    context: { surface: 'ui', signal,
                        ...(context?.kind === 'session' ? { defaultSessionId: context.sessionId } : {}) },
                });
                if (!attempt.matched || !attempt.result.ok || !subscription) {
                    await subscription?.dispose();
                    throw new PluginError(!attempt.matched || attempt.result.ok
                        ? { code: 'plugin_action_read_observation_unavailable' }
                        : { code: attempt.result.errorCode ?? 'plugin_action_read_observation_unavailable', message: attempt.result.error });
                }
                return subscription;
            },
            ...(params?.recordRuntimeLimitMeasurement
                ? { recordRuntimeLimitMeasurement: params.recordRuntimeLimitMeasurement }
                : {}),
        });
    const composePluginConsumerSignal = consumerAssembly.composeSignal;
    const prepareDaemonDatabases = async (input: Readonly<{
        pluginIds: readonly string[];
        deferStorageOpen?: boolean;
        incumbentContractsByPluginId?: ReadonlyMap<
            string,
            readonly PluginDaemonDatabasePreparedContract[]
        >;
    }>): Promise<void> => {
        for (const pluginId of [...new Set(input.pluginIds)].sort()) {
            const target = resolveExactActivationTarget(pluginId);
            if (!target || target.manifest.contributes.daemonDatabases.length === 0) continue;
            const declarations = target.manifest.contributes.daemonDatabases;
            const lifecycle = resolveRuntimeConsumerLifecycle(pluginId);
            const module = await loadDaemonPluginActivationModule({
                source: resolveActivationSource(target, resolveDaemonActivationSource),
                pluginId,
                generation,
                immutableGenerationId: immutableGenerationIdsByPluginId.get(pluginId),
                accountArtifactId: target.account?.artifactId,
            });
            const incumbentContracts = input.incumbentContractsByPluginId?.get(pluginId);
            await daemonDatabaseHost.prepare({
                pluginId,
                occurrenceId: readCurrentPluginOccurrenceId(pluginId)!,
                signal: lifecycle.retirementSignal,
                isOccurrenceCurrent: lifecycle.isCurrent,
                declarations,
                runtime: readDaemonDatabaseRuntimeProjection(module),
                deferStorageOpen: input.deferStorageOpen,
                ...(incumbentContracts
                    ? { incumbentContracts }
                    : {}),
            });
        }
    };
    const quiesceDaemonDatabases = async (
        pluginIds: readonly string[],
    ): Promise<PluginDaemonDatabaseQuiescence> => await daemonDatabaseHost.quiesce(pluginIds);
    const collectorDatabaseDemand = createCollectorDatabaseFindingDemand(pluginId => {
        const materialization = resolveCurrentPluginMaterializationRef(pluginId);
        const occurrence = readCurrentPluginOccurrenceId(pluginId);
        return materialization && occurrence
            ? resolveAutomationEventAdoptedDefinitionSet(materialization, occurrence, { kind: 'checkpointedPull' })
            : null;
    });
    const fencePluginConsumers = (pluginIds: readonly string[]): void => {
        consumerAssembly.fencePlugins(pluginIds);
        collectorDatabaseDemand.notifyChanged(pluginIds);
        targetedAdmission.refresh();
        uiResourceWatches?.retirePlugins(pluginIds);
    };
    const retirePluginConsumers = async (pluginIds: readonly string[]) => {
        const retirement = consumerAssembly.retirePlugins(pluginIds);
        collectorDatabaseDemand.notifyChanged(pluginIds);
        targetedAdmission.refresh();
        await Promise.all([
            retirement,
            projectManagedServicesOwner.retireSharedProviderServices(pluginIds),
        ]);
    };
    const createAgentInvocationServices: CreateAgentInvocationServices = async (
        agentParams,
    ) => {
        if (!resolvedRuntimeRegistryOwner) {
            throw new Error(
                'Executable plugin runtime registry is not ready for Agent invocation',
            );
        }
        return await resolvedRuntimeRegistryOwner
            .createAgentInvocationServices(agentParams);
    };
    // Survives Agent lease rebuilds: an unchanged occurrence keeps its one daemon-owned server.
    const contributionOwnedManagedEndpointReads = createContributionOwnedManagedServiceEndpointReadHostCache();
    const buildAgentRuntimeRegistry = () => createDeclarativeAcpAgentRuntimeRegistry({
        // A cold manifest declaration becomes executable only after this
        // registry admitted its ordinary plugin slot. This also keeps a
        // deliberately scoped registry from synthesizing runtimes for
        // unrelated manifests that have no occurrence in the scope.
        agents: authoritativeContributes.agents.filter((agent) => (
            !agent.pluginId || readCurrentPluginOccurrenceId(agent.pluginId) !== null
        )),
        registered: createTargetAgentRuntimeRegistry({
            agents: authoritativeContributes.agents,
            activationTargets: collectActivationTargets(authoritativeContributes),
            targetRegistrations: activatedRegistry.targetRegistrations,
            immutableGenerationIdsByPluginId,
            readPluginOccurrenceId: readCurrentPluginOccurrenceId,
            readPluginSourceCustody: readCurrentPluginSourceCustody,
            isOccurrenceCurrent: consumerAssembly.isOccurrenceCurrent,
            resolveOccurrenceLifecycle: resolveRuntimeConsumerLifecycle,
            createAgentInvocationServices,
            readAgentAccountSettings: async input => (await resolveAgentPluginSettings(input))?.account ?? null,
            contributionOwnedManagedEndpointReads,
            ...(params?.managedEndpointRead
                ? { managedEndpointRead: params.managedEndpointRead }
                : {}),
            onDuplicate() {
                // Each component activation validates its registrations against
                // the complete authoritative Agent graph and owns diagnostics.
            },
        }),
        immutableGenerationIdsByPluginId,
        readPluginOccurrenceId: readCurrentPluginOccurrenceId,
        readPluginSourceCustody: readCurrentPluginSourceCustody,
        isOccurrenceCurrent: consumerAssembly.isOccurrenceCurrent,
        resolveOccurrenceLifecycle: resolveRuntimeConsumerLifecycle,
        createAgentInvocationServices,
    });
    const agentRuntimesByAgentId = buildAgentRuntimeRegistry();
    const refreshAgentRuntimeRegistry = (): void => {
        const next = buildAgentRuntimeRegistry();
        agentRuntimesByAgentId.clear();
        for (const [agentId, lease] of next) {
            agentRuntimesByAgentId.set(agentId, lease);
        }
    };
    const sessionCredentialsServerId = configuration.activeServerId;
    const sessionCredentialsHomeServerIdentityId = params?.externalActionHomeBinding?.serverIdentityId;
    const notificationServerUrl = params?.accountExecution?.serverUrl ?? configuration.serverUrl;
    const notificationServerHttpBaseUrl = params?.accountExecution?.serverUrl ?? resolveServerHttpBaseUrl();
    const sessionCredentials = await readSessionCredentials();
    // Daemon-owned background services and probes run with the installed
    // Account's custody. Shared Provider bindings must also match their admitted Account.
    const readDaemonManagedServiceRequester = (): RequesterWorkAttributionV1 | undefined => {
        try {
            if (!sessionCredentials || configuration.activeServerId !== sessionCredentialsServerId) return undefined;
            const accountId = readAccountIdFromToken(sessionCredentials.token);
            const machineId = params?.resolveCurrentMachineId?.();
            const requester = params?.readDaemonRequesterWorkAttribution?.();
            if (!requester || !accountId || !machineId || requester.serverId !== sessionCredentialsHomeServerIdentityId
                || requester.accountId !== accountId || requester.machineId !== machineId) return undefined;
            return requester;
        } catch { return undefined; }
    };
    const configuredExternalSessionAgentDemands = scopedActionRuntime
        ? Object.freeze([])
        : Object.freeze(
            authoritativeContributes.agents.flatMap((agent) => (
                agent.pluginId
                && agent.richDefinition?.definition.surfaces?.externalSession.sources
                    .some((source) => (source.instances?.length ?? 0) > 0) === true
                    ? [Object.freeze({
                        pluginId: agent.pluginId,
                        family: 'agents' as const,
                        localId: agent.identity?.localId ?? agent.id,
                    })]
                    : []
            )),
        );
    let currentGlobalExternalSessions: Awaited<
        ReturnType<typeof createCurrentGlobalExternalSessionsAuthorService>
    > | null = null;
    type CurrentGlobalExternalSessionsPublicationBasis = Readonly<{
        agents: readonly Readonly<{
            agentId: string;
            pluginId: string | null;
            identity: PluginContributionIdentityV1 | null;
            externalSessionDefinition: unknown;
            occurrenceId: string;
            sourceCustody: PluginSourceCustody;
        }>[];
    }>;
    let currentGlobalExternalSessionsPublicationBasis:
        CurrentGlobalExternalSessionsPublicationBasis | null = null;
    // Remember an unchanged construction failure for diagnostic deduplication.
    // Candidate-specific refusals belong to the live configured-source owner;
    // construction failures remain retryable on demand.
    let failedExternalSessionsPublication: Readonly<{
        basis: CurrentGlobalExternalSessionsPublicationBasis;
        accountRevision: string;
        cause: string | null;
        error: string;
    }> | null = null;
    // A single lazy plugin activation can satisfy several public calls. Each
    // caller still reaches this publication boundary, so serialize the owner
    // replacement rather than letting stale pre-await snapshots publish.
    let currentGlobalExternalSessionsPublicationTail: Promise<void> = Promise.resolve();
    const readExternalSessionsFailureCause = (error: unknown): string | null => {
        const cause = (error as { cause?: unknown } | null | undefined)?.cause;
        if (cause === undefined || cause === null) return null;
        return cause instanceof Error
            ? `${cause.name}: ${cause.message}`
            : String(cause);
    };
    const refreshCurrentGlobalExternalSessionsAuthorUnlocked = async (): Promise<void> => {
        if (scopedActionRuntime) return;
        if (!sessionCredentials) return;
        const runtimeRegistry = resolvedRuntimeRegistryOwner;
        if (!runtimeRegistry) return;
        const activeAgents = authoritativeContributes.agents.flatMap((agent) => {
            const lease = agentRuntimesByAgentId.get(agent.id);
            if (
                !lease?.externalSessions
                || !lease.sourceCustody
                || !lease.isCurrent()
                || agent.richDefinition?.definition.surfaces?.externalSession.sources
                    .some((source) => (source.instances?.length ?? 0) > 0) !== true
            ) {
                return [];
            }
            return [Object.freeze({ agent, lease })];
        });
        if (activeAgents.length === 0) {
            currentGlobalExternalSessions?.dispose();
            currentGlobalExternalSessions = null;
            currentGlobalExternalSessionsPublicationBasis = null;
            failedExternalSessionsPublication = null;
            refreshExternalSessionProjectionDiagnostics(
                Object.freeze([]),
                Object.freeze([]),
            );
            return;
        }
        const agents = Object.freeze(activeAgents.map(({ agent }) => agent));
        // Account revisions are owned by the live configured-source materializer
        // within this service. Rebuilding here would create a second Account
        // lifecycle owner and unnecessarily retire active author operations.
        const publicationBasis: CurrentGlobalExternalSessionsPublicationBasis = Object.freeze({
            agents: Object.freeze(activeAgents.flatMap(({ agent, lease }) => {
                const sourceCustody = lease.sourceCustody;
                if (!sourceCustody) return [];
                return [Object.freeze({
                agentId: agent.id,
                pluginId: agent.pluginId ?? null,
                identity: agent.identity ?? null,
                externalSessionDefinition:
                    agent.richDefinition?.definition.surfaces?.externalSession ?? null,
                occurrenceId: lease.occurrenceId,
                sourceCustody,
                })];
            })),
        });
        if (
            currentGlobalExternalSessions
            && currentGlobalExternalSessionsPublicationBasis
            && isDeepStrictEqual(
                currentGlobalExternalSessionsPublicationBasis,
                publicationBasis,
            )
        ) {
            return;
        }
        const activeServerId = params?.externalSessionsActiveServerId ?? null;
        const admittedHomeIdentityId = activeServerId === sessionCredentialsServerId
            ? sessionCredentialsHomeServerIdentityId : undefined;
        const serverIdentityId = activeServerId
            ? admittedHomeIdentityId ?? await resolveServerProfileHomeIdentityId(activeServerId)
            : null;
        const accountRevision = resolveActiveAccountConfiguredExternalSessionSourceRevision(
            getActiveAccountSettingsSnapshot(),
            agents.flatMap(agent => agent.richDefinition?.definition.surfaces?.externalSession.sources ?? []),
            activeServerId,
            false,
            serverIdentityId,
        );
        const previous = currentGlobalExternalSessions;
        try {
            const next = await createCurrentGlobalExternalSessionsAuthorService({
                agents,
                readConfiguredSettings: signal => readConfiguredExternalSessionSettings({
                    agents, registry: runtimeRegistry, signal, readAmbientReleasedSettings: readAmbientReleasedAgentSettings,
                }),
                // activeAgents already holds current activated runtime leases;
                // project their executable facts without re-entering publication.
                resolveCatalogEntry: async (agentId) => projectActivatedAgentContributions(
                    contributes, activatedRegistry,
                    (pluginId) => isPluginConsumerCurrent(pluginId),
                    params?.resolveManagedServiceSessionBaseUrl,
                    params?.resolveManagedServiceSessionClientAccess,
                    (input) => resolveAgentPluginSettings(input),
                    bindAgentPreflightManagedServices,
                    resolveAgentPreflightManagedExecutable,
                    resolveAgentPreflightLifecycle,
                    agentId,
                    params?.agentIsolation,
                ).agents.find(agent => agent.id === agentId)?.catalogEntry ?? null,
                ...(params?.externalSessionsActiveServerDir
                    ? { activeServerDir: params.externalSessionsActiveServerDir }
                    : {}),
                ...(activeServerId ? { activeServerId } : {}),
                serverIdentityId,
                readCredentials: readSessionCredentials,
                resolveMachineId: () =>
                    params?.resolveExternalSessionCurrentMachineId?.() ?? null,
                resolveAgentRuntime(agentId) {
                    const lease = agentRuntimesByAgentId.get(agentId);
                    if (!lease?.externalSessions || !lease.sourceCustody || !lease.isCurrent()) return null;
                    return Object.freeze({
                        occurrenceId: lease.occurrenceId,
                        sourceCustody: lease.sourceCustody,
                        retirementSignal: lease.retirementSignal,
                        isCurrent: lease.isCurrent,
                        surface: createAgentExternalSessionsExecutionSurface(
                            lease.externalSessions,
                            // Both takeover storage modes resolve their
                            // post-admission launch through this exact
                            // generation's takeover contribution, so the
                            // capability projection may only advertise what
                            // this lease admitted.
                            Boolean(lease.externalSessionTakeover),
                        ),
                    });
                },
                ...(params?.externalSessionHostOperationOwner
                    ? {
                        externalSessionHostOperationOwner:
                            params.externalSessionHostOperationOwner,
                    }
                    : {}),
                onSourceRefusalsChanged: (refusals) => {
                    refreshExternalSessionProjectionDiagnostics(agents, refusals);
                },
                isCurrent: consumerAssembly.isOccurrenceCurrent,
            });
            currentGlobalExternalSessions = next;
            currentGlobalExternalSessionsPublicationBasis = publicationBasis;
            failedExternalSessionsPublication = null;
            refreshExternalSessionProjectionDiagnostics(agents, next.sourceRefusals);
            previous?.dispose();
        } catch (error) {
            // Only a host-integrity failure reaches here now — an unreadable
            // Account, or an undeclared/duplicate configured source identity the
            // host itself owns. Those make the host's own view of which sources
            // exist untrustworthy, so the service still fails closed; a single
            // candidate's admission/provider refusal no longer takes this path. Never silent:
            // this is the only record of why every caller now sees unavailable.
            previous?.dispose();
            currentGlobalExternalSessions = null;
            currentGlobalExternalSessionsPublicationBasis = null;
            refreshExternalSessionProjectionDiagnostics(
                Object.freeze([]),
                Object.freeze([]),
            );
            const failure = Object.freeze({
                basis: publicationBasis,
                accountRevision,
                cause: readExternalSessionsFailureCause(error),
                error: error instanceof Error ? error.message : String(error),
            });
            const alreadyReported = isDeepStrictEqual(failedExternalSessionsPublication, failure);
            failedExternalSessionsPublication = failure;
            if (alreadyReported) return;
            logger.warn(
                '[PLUGIN RUNTIME] Current-global External Sessions service is unavailable',
                {
                    agentOccurrences: publicationBasis.agents.map((agent) => ({
                        agentId: agent.agentId,
                        occurrenceId: agent.occurrenceId,
                    })),
                    agentIds: agents.map((agent) => agent.id),
                    error: error instanceof Error ? error.message : String(error),
                    ...(typeof (error as { code?: unknown } | null)?.code === 'string'
                        ? { code: (error as unknown as { code: string }).code }
                        : {}),
                    // The typed code alone is what hid this failure before; the
                    // owner attaches the real rebuild failure as `cause`.
                    ...(readExternalSessionsFailureCause(error) === null
                        ? {}
                        : { cause: readExternalSessionsFailureCause(error) }),
                },
            );
        }
    };
    /**
     * This registry's own public current-global authority. It becomes THE
     * authority only while this registry is the published one; long-lived
     * callers reach it through the daemon-lifetime router below.
     */
    const currentGlobalExternalSessionsTarget: CurrentGlobalExternalSessionsRouter =
        Object.freeze({
            resolveCurrent: () => currentGlobalExternalSessions,
            activateConfiguredSources: async (agentId?: string) => {
                // Callers address an Agent by its host routing id; an
                // activation demand names the Agent's durable
                // `{pluginId, localId}` contribution identity. Resolve one to
                // the other through the catalog instead of comparing a routing
                // id to a local id, which never matches for an installed Agent
                // or for a bundled Agent whose manifest id is cased
                // differently.
                const identity = agentId
                    ? authoritativeContributes.agentDefinitionsById
                        .get(agentId)?.identity
                    : undefined;
                const demands = agentId
                    ? (identity
                        ? configuredExternalSessionAgentDemands.filter(
                            (demand) => demand.pluginId === identity.pluginId
                                && demand.localId === identity.localId,
                        )
                        : [])
                    : configuredExternalSessionAgentDemands;
                if (demands.length === 0) return;
                await activateContributionsOnDemand(demands);
            },
            readPublicCallerAccess: (caller) => {
                const target = resolveExactActivationTarget(caller.pluginId);
                const occurrenceId = target && readCurrentPluginOccurrenceId(target.pluginId);
                const hostAccessRequests = target && resolveManifestHostAccessRequestsForQualifiedContribution({
                    manifest: target.manifest,
                    pluginId: target.pluginId,
                    contribution: caller.contribution,
                });
                if (!target || !occurrenceId || !hostAccessRequests) {
                    return { status: 'unavailable' };
                }
                const { serviceBinding } = invocationServiceOwners.resolveInvocationHostPolicy({
                    pluginId: target.pluginId,
                    occurrenceId,
                    qualifiedId: caller.contribution.qualifiedId,
                }, {
                    hostAccessRequests,
                    surface: caller.surface,
                    ...(caller.sessionId ? { sessionId: caller.sessionId } : {}),
                });
                if (!serviceBinding.sessionScopes?.length) {
                    return { status: 'denied' };
                }
                const scopes = resolveHostApplicableExternalSessionsPublicScopes({
                    scopes: serviceBinding.sessionScopes,
                    resolveCurrentMachineId: () => params?.resolveExternalSessionCurrentMachineId?.() ?? null,
                });
                return scopes.length > 0
                    ? { status: 'available', scopes }
                    : { status: 'unavailable', code: 'plugin_session_scope_unavailable' };
            },
        });
    const publicCurrentGlobalExternalSessions = scopedActionRuntime
        ? undefined
        : params?.currentGlobalExternalSessionsRouter;
    /**
     * The public External Sessions service has one router binding regardless of
     * whether it came from an ordinary SDK context or a retained Runner. The
     * caller's generation remains a hard-revocation boundary, while source
     * choice and HostAccess are deliberately re-read from the current global
     * owner by each service method.
    */
    const bindCurrentGlobalExternalSessionsForPublicCaller = (input: Readonly<{
        pluginId: string;
        contribution: Readonly<{
            id: string;
            qualifiedId: string;
        }>;
        surface: string;
        sessionId?: string;
        signal: AbortSignal;
        isOccurrenceCurrent(): boolean;
    }>) => createCurrentGlobalExternalSessionsAuthorBinding({
        pluginId: input.pluginId,
        signal: input.signal,
        isOccurrenceCurrent: input.isOccurrenceCurrent,
        ...(params?.externalSessionsActiveServerDir
            ? { activeServerDir: params.externalSessionsActiveServerDir }
            : {}),
        ...(params?.externalSessionPluginAdmissionOwner?.takeoverStart
            ? {
                takeoverStart:
                    params.externalSessionPluginAdmissionOwner.takeoverStart,
            }
            : {}),
        resolveCurrent: () =>
            publicCurrentGlobalExternalSessions?.resolveCurrent() ?? null,
        activateConfiguredSources: async (agentId) =>
            await publicCurrentGlobalExternalSessions
                ?.activateConfiguredSources(agentId),
        readCurrentPublicAccess: () =>
            publicCurrentGlobalExternalSessions
                ?.readPublicCallerAccess?.({
                    pluginId: input.pluginId,
                    contribution: input.contribution,
                    surface: input.surface,
                    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
                }) ?? { status: 'unavailable' },
    });
    const refreshCurrentGlobalExternalSessionsAuthor = async (): Promise<void> => {
        const previousPublication = currentGlobalExternalSessionsPublicationTail;
        let releasePublication!: () => void;
        currentGlobalExternalSessionsPublicationTail = new Promise<void>((resolve) => {
            releasePublication = resolve;
        });
        try {
            await previousPublication;
            await refreshCurrentGlobalExternalSessionsAuthorUnlocked();
        } finally {
            releasePublication();
        }
    };
    const systemToolDefinitionsByPluginId = new Map(
        activatedRegistry.systemToolDefinitionsByPluginId,
    );
    const systemToolServicesByPluginId = new Map<
        string,
        ReturnType<typeof createPluginExecSystemToolResolver>
    >();
    const refreshSystemToolRegistries = (): void => {
        const declarativeAcpPluginIds = new Set(
            [...agentRuntimesByAgentId.values()]
                .filter((lease) => !activatedRegistry.agentRuntimesByAgentId.has(lease.agentId))
                .map((lease) => lease.pluginId),
        );
        const nextDefinitionsByPluginId = new Map(
            activatedRegistry.systemToolDefinitionsByPluginId,
        );
        for (const tool of authoritativeContributes.systemTools ?? []) {
            if (!tool.pluginId || !declarativeAcpPluginIds.has(tool.pluginId)) continue;
            const existing = nextDefinitionsByPluginId.get(tool.pluginId) ?? Object.freeze([]);
            if (existing.some((definition) => definition.id === tool.definition.id)) continue;
            nextDefinitionsByPluginId.set(
                tool.pluginId,
                Object.freeze([...existing, tool.definition]),
            );
        }
        systemToolDefinitionsByPluginId.clear();
        systemToolServicesByPluginId.clear();
        for (const [pluginId, definitions] of nextDefinitionsByPluginId) {
            systemToolDefinitionsByPluginId.set(pluginId, definitions);
            systemToolServicesByPluginId.set(
                pluginId,
                createPluginExecSystemToolResolver({
                    definitions: projectPluginSystemToolContributions(definitions),
                    // Stable invocation services consume the returned launch
                    // immediately; no V1 grant identity crosses this boundary.
                    registerGrant() {},
                }),
            );
        }
    };
    const agentCliService = createPluginAgentCliReadinessService();
    refreshSystemToolRegistries();
    const emptySystemToolService = createPluginExecSystemToolResolver({
        definitions: Object.freeze([]),
        registerGrant() {},
    });
    function createMcpTargetContext(contextParams: Readonly<{
        ref: PluginMcpServerRef;
        family: 'mcp.servers' | 'mcp.discoverySources';
        entry: (typeof activatedRegistry.targetRegistrations)[number];
        pluginVersion: string;
        callerSeed: PluginInvocationServicesSeed;
        signal?: AbortSignal;
    }>): Readonly<{
        context: PluginInvocationContext;
        lifetime: PluginInvocationLifetime;
        redact(value: string): string;
    }> {
        const lifetime = createPluginInvocationLifetime(
            contextParams.signal ?? contextParams.callerSeed.signal,
        );
        const immutableGenerationId = immutableGenerationIdsByPluginId.get(
            contextParams.ref.pluginId,
        );
        const occurrenceId = readCurrentPluginOccurrenceId(contextParams.ref.pluginId);
        const sourceCustody = readCurrentPluginSourceCustody(contextParams.ref.pluginId);
        if (!occurrenceId || !sourceCustody) {
            throw new PluginError({
                code: 'plugin_final_generation_retired',
                message: 'Plugin runtime identity is unavailable',
            });
        }
        const runtimeSeed = Object.freeze({
            plugin: Object.freeze({ id: contextParams.ref.pluginId, version: contextParams.pluginVersion }),
            contribution: Object.freeze({
                id: contextParams.ref.localId,
                qualifiedId: `${contextParams.ref.pluginId}/${contextParams.family}/${contextParams.ref.localId}`,
            }),
            occurrenceId,
            sourceCustody,
            correlationId: randomUUID(),
            surface: 'mcp' as const,
            ...(contextParams.callerSeed.session ? { session: contextParams.callerSeed.session } : {}),
            ...(contextParams.callerSeed.currentSession
                ? { currentSession: contextParams.callerSeed.currentSession }
                : {}),
            signal: lifetime.signal,
            redactionLifetimeSignal: lifetime.redactionLifetimeSignal,
            isOccurrenceCurrent: () => (
                contextParams.callerSeed.isOccurrenceCurrent()
                && isCurrentPluginOccurrence(contextParams.ref.pluginId, occurrenceId)
                && activatedRegistry.targetRegistrations.includes(contextParams.entry)
            ),
        });
        const presentationOwner = runtimeSeed.session
            && runtimeSeed.currentSession
            && immutableGenerationId
            ? createHostSessionPresentationOwner({
                pluginId: runtimeSeed.plugin.id,
                contributionId: runtimeSeed.contribution.id,
                generationId: immutableGenerationId,
                invocationId: runtimeSeed.correlationId,
            })
            : undefined;
        try {
            const serviceBinding = resolveDeclaredInvocationServiceBinding(runtimeSeed);
            const services = invocationServiceOwners.createServices(runtimeSeed, serviceBinding);
            return Object.freeze({
                context: Object.freeze({
                    plugin: runtimeSeed.plugin,
                    contribution: runtimeSeed.contribution,
                    surface: runtimeSeed.surface,
                    invokedAtMs: lifetime.invokedAtMs,
                    ...(runtimeSeed.session ? { session: runtimeSeed.session } : {}),
                    signal: runtimeSeed.signal,
                    services,
                    ui: createPluginInvocationPresentation({
                        currentSession: runtimeSeed.session ? runtimeSeed.currentSession ?? null : null,
                        signal: runtimeSeed.signal,
                        isOccurrenceCurrent: runtimeSeed.isOccurrenceCurrent,
                        ...(presentationOwner ? { presentationOwner } : {}),
                    }),
                }),
                lifetime,
                redact: (value: string) => invocationServiceOwners.redactDiagnosticText({
                    pluginId: runtimeSeed.plugin.id,
                    occurrenceId: runtimeSeed.occurrenceId,
                    correlationId: runtimeSeed.correlationId,
                }, value),
            });
        } catch (error) {
            lifetime.complete();
            throw error;
        }
    }
    const mcpDiscoveryAttachments = new Map<string, Readonly<{
        endpoints: NonNullable<PluginMcpDiscoveryResult['endpoints']>;
        detectedServers?: PluginMcpDiscoveryResult['detectedServers'];
        warnings: NonNullable<PluginMcpDiscoveryResult['warnings']>;
    }>>();
    const mcpDiscoveryAttachmentKey = (
        correlationId: string,
        ref: Readonly<{ pluginId: string; localId: string }>,
    ) => `${correlationId}\0${ref.pluginId}\0${ref.localId}`;
    let declaredMcpTransportConnector: DeclaredTransportConnector | null = null;
    const mcpHost = createStablePluginMcpHost({
        servers: authoritativeContributes.mcpServers ?? Object.freeze([]),
        discoverySources: authoritativeContributes.mcpDiscoverySources ?? Object.freeze([]),
        async activateOnDemand(ref, family) {
            await activateContributionsOnDemand([{
                pluginId: ref.pluginId,
                family,
                localId: ref.localId,
            }]);
        },
        readServer(ref) {
            const entry = [...activatedRegistry.targetRegistrations].reverse().find((candidate) => (
                candidate.pluginId === ref.pluginId
                && isCurrentPluginOccurrence(candidate.pluginId, candidate.occurrenceId)
                && candidate.registration.family === 'mcp.servers'
                && candidate.registration.localId === ref.localId
            ));
            if (!entry || entry.registration.family !== 'mcp.servers') return null;
            const pluginVersion = [...activatedRegistry.targetActivationFacts].reverse().find((fact) => (
                fact.pluginId === ref.pluginId
                && fact.status === 'active'
            ))?.pluginVersion;
            if (!pluginVersion) return null;
            const runtime = entry.registration.value;
            return Object.freeze({
                occurrenceId: entry.occurrenceId,
                qualifiedId: `${ref.pluginId}/${ref.localId}`,
                isCurrent: () => activatedRegistry.targetRegistrations.includes(entry),
                async listTools(request, callerSeed, options, projectResult) {
                    const { context, lifetime, redact } = createMcpTargetContext({
                        ref, family: 'mcp.servers', entry, pluginVersion, callerSeed,
                        ...(options?.signal ? { signal: options.signal } : {}),
                    });
                    try {
                        return projectResult(await invokePeer(() => runtime.listTools(request, context, options)), redact);
                    } finally {
                        lifetime.complete();
                    }
                },
                async callTool(request, callerSeed, options, projectResult) {
                    const { context, lifetime, redact } = createMcpTargetContext({
                        ref, family: 'mcp.servers', entry, pluginVersion, callerSeed,
                        ...(options?.signal ? { signal: options.signal } : {}),
                    });
                    try {
                        return projectResult(await invokePeer(() => runtime.callTool(request, context, options)), redact);
                    } finally {
                        lifetime.complete();
                    }
                },
                async listResources(request, callerSeed, options, projectResult) {
                    const { context, lifetime, redact } = createMcpTargetContext({
                        ref, family: 'mcp.servers', entry, pluginVersion, callerSeed,
                        ...(options?.signal ? { signal: options.signal } : {}),
                    });
                    try {
                        return projectResult(await invokePeer(() => runtime.listResources(request, context, options)), redact);
                    } finally {
                        lifetime.complete();
                    }
                },
                async listResourceTemplates(request, callerSeed, options, projectResult) {
                    const { context, lifetime, redact } = createMcpTargetContext({
                        ref, family: 'mcp.servers', entry, pluginVersion, callerSeed,
                        ...(options?.signal ? { signal: options.signal } : {}),
                    });
                    try {
                        return projectResult(await invokePeer(() => runtime.listResourceTemplates(request, context, options)), redact);
                    } finally {
                        lifetime.complete();
                    }
                },
                async readResource(request, callerSeed, options, projectResult) {
                    const { context, lifetime, redact } = createMcpTargetContext({
                        ref, family: 'mcp.servers', entry, pluginVersion, callerSeed,
                        ...(options?.signal ? { signal: options.signal } : {}),
                    });
                    try {
                        return projectResult(await invokePeer(() => runtime.readResource(request, context, options)), redact);
                    } finally {
                        lifetime.complete();
                    }
                },
                async subscribeResource(request, listener, callerSeed, options) {
                    const { context, lifetime } = createMcpTargetContext({
                        ref, family: 'mcp.servers', entry, pluginVersion, callerSeed,
                        ...(options?.signal ? { signal: options.signal } : {}),
                    });
                    try {
                        return await runtime.subscribeResource(request, listener, context, options);
                    } finally {
                        lifetime.complete();
                    }
                },
                async listPrompts(request, callerSeed, options, projectResult) {
                    const { context, lifetime, redact } = createMcpTargetContext({
                        ref, family: 'mcp.servers', entry, pluginVersion, callerSeed,
                        ...(options?.signal ? { signal: options.signal } : {}),
                    });
                    try {
                        return projectResult(await invokePeer(() => runtime.listPrompts(request, context, options)), redact);
                    } finally {
                        lifetime.complete();
                    }
                },
                async getPrompt(request, callerSeed, options, projectResult) {
                    const { context, lifetime, redact } = createMcpTargetContext({
                        ref, family: 'mcp.servers', entry, pluginVersion, callerSeed,
                        ...(options?.signal ? { signal: options.signal } : {}),
                    });
                    try {
                        return projectResult(await invokePeer(() => runtime.getPrompt(request, context, options)), redact);
                    } finally {
                        lifetime.complete();
                    }
                },
            });
        },
        readDiscoverySource(ref) {
            const entry = [...activatedRegistry.targetRegistrations].reverse().find((candidate) => (
                candidate.pluginId === ref.pluginId
                && isCurrentPluginOccurrence(candidate.pluginId, candidate.occurrenceId)
                && candidate.registration.family === 'mcp.discoverySources'
                && candidate.registration.localId === ref.localId
            ));
            if (!entry || entry.registration.family !== 'mcp.discoverySources') return null;
            const pluginVersion = [...activatedRegistry.targetActivationFacts].reverse().find((fact) => (
                fact.pluginId === ref.pluginId
                && fact.status === 'active'
            ))?.pluginVersion;
            if (!pluginVersion) return null;
            const discover = entry.registration.value;
            return Object.freeze({
                occurrenceId: entry.occurrenceId,
                qualifiedId: `${ref.pluginId}/${ref.localId}`,
                isCurrent: () => activatedRegistry.targetRegistrations.includes(entry),
                async discover(query, callerSeed, options) {
                    const { context, lifetime } = createMcpTargetContext({
                        ref, family: 'mcp.discoverySources', entry, pluginVersion, callerSeed,
                        ...(options?.signal ? { signal: options.signal } : {}),
                    });
                    const inputQuery = query.input !== undefined
                        && isJsonRecord(query.input)
                        && typeof query.input.query === 'string'
                        ? query.input.query
                        : undefined;
                    const inputRecord = query.input !== undefined && isJsonRecord(query.input)
                        ? query.input
                        : null;
                    try {
                        const result = await discover(Object.freeze({
                            ...(inputQuery === undefined ? {} : { query: inputQuery }),
                            ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
                            ...(query.limit === undefined ? {} : { limit: query.limit }),
                            ...(callerSeed.session ? { sessionId: callerSeed.session.id } : {}),
                            ...(typeof inputRecord?.accountId === 'string' ? { accountId: inputRecord.accountId } : {}),
                            ...(typeof inputRecord?.workspaceId === 'string' ? { workspaceId: inputRecord.workspaceId } : {}),
                            ...(typeof inputRecord?.directory === 'string' ? { directory: inputRecord.directory } : {}),
                        }), context);
                        mcpDiscoveryAttachments.set(
                            mcpDiscoveryAttachmentKey(callerSeed.correlationId, ref),
                            Object.freeze({
                                endpoints: projectPluginMcpDiscoveredEndpoints(result.endpoints),
                                ...(result.detectedServers ? { detectedServers: Object.freeze([...result.detectedServers]) } : {}),
                                warnings: projectPluginMcpDiscoveryWarnings(result.warnings),
                            }),
                        );
                        return Object.freeze({
                            items: Object.freeze([...(result.items ?? [])]),
                            ...(result.nextCursor === undefined ? {} : { nextCursor: result.nextCursor }),
                        });
                    } finally {
                        lifetime.complete();
                    }
                },
            });
        },
        connectDeclaredTransport: async (connectorParams) => {
            if (!declaredMcpTransportConnector) {
                throw new PluginError({
                    code: 'plugin_mcp_transport_unavailable',
                    message: 'Declared MCP transport is unavailable',
                });
            }
            return await declaredMcpTransportConnector(connectorParams);
        },
        isDeclaredTransportAvailable: (declaration) => (
            declaration.definition.kind === 'static'
            && (
                declaration.definition.transport.kind === 'http'
                || declaration.definition.transport.kind === 'stdio'
            )
        ),
        revalidateFinalPolicy: async (effect) => await revalidateStableMcpFinalPolicy(effect),
    });
    const currentGlobalRequestInterceptorRegistry = Object.freeze({
        declarations: Object.freeze((authoritativeContributes.requestInterceptors ?? []).flatMap((entry) => (
            entry.pluginId
                ? [Object.freeze({ pluginId: entry.pluginId, contribution: entry.definition })]
                : []
        ))),
        activateContributionsOnDemand,
        readBindings: (caller: PluginInvocationServicesSeed) => Object.freeze((activatedRegistry.requestInterceptors ?? []).map((binding) => Object.freeze({
            pluginId: binding.pluginId,
            contribution: binding.contribution,
            invoke: async (
                request: PluginInterceptedRequest,
                signal: AbortSignal | undefined,
            ) => await invokeRequestInterceptor(binding, request, signal, caller),
        }))),
    });
    const stableHttpHost = createStablePluginHttpHost({
        ...(params?.connectedAccounts ? { purposeHost: createConnectedAccountPluginHttpPurposeHost(params.connectedAccounts, {
            registerRawForRedaction(seed, value) { invocationServiceOwners.registerRawForRedaction(seed, value); },
        }) } : {}),
        containsRegisteredSecret({ seed, value }) {
            return invocationServiceOwners.containsRegisteredDiagnosticValue({
                pluginId: seed.plugin.id, occurrenceId: seed.occurrenceId, correlationId: seed.correlationId,
            }, value);
        },
        adapter: createGlobalFetchRuntime(),
        credentialBindingHost: createVoiceAccountPluginHttpCredentialBindingHost({
            voiceProviders: authoritativeContributes.voiceProviders ?? Object.freeze([]),
            // App-client requests are account-scoped and must not inherit a
            // daemon machine's credential override.
            credentialResolver: createVoiceCredentialResolver({ machineId: null }),
            recordResponseDiagnostic(seed, diagnostic) {
                invocationServiceOwners.recordHostDiagnostic(seed, {
                    code: 'plugin_voice_account_operation_response_rejected',
                    severity: 'warning',
                    message: 'Voice account operation response rejected',
                    details: diagnostic,
                });
            },
        }),
        interceptorRegistry: currentGlobalRequestInterceptorRegistry,
    });
    const managedDependencySourceModel = createV2ManagedDependencySourceModel({
        platform: resolveManagedDependencyHostPlatform(),
        architecture: process.arch,
        contributions: authoritativeContributes.managedDependencies ?? Object.freeze([]),
    });
    const managedDependencies = createStablePluginManagedDependenciesHost({
        isCurrent: consumerAssembly.isOccurrenceCurrent,
        // V2 request semantics remain source-model owned. Complete managed
        // PyPI sources also project through the same installables descriptor
        // owner used by capability/UI installation.
        installablesRegistry: resolveExecutableManagedDependenciesRegistry(
            authoritativeContributes.managedDependencies ?? Object.freeze([]),
        ),
        sourceModel: managedDependencySourceModel,
        immutableGenerationIdsByPluginId:
            committedImmutableGenerationIdsByPluginId,
        sourceCustodiesByPluginId: new Map(
            // Source declarations are admitted before their runtime is demanded.
            // Retention must include those owners even while they remain inactive.
            [...new Set(managedDependencySourceModel.snapshot().dependencies.map(
                (dependency) => dependency.identity.pluginId,
            ))].flatMap((pluginId) => {
                const sourceCustody = readCurrentPluginSourceCustody(pluginId);
                return sourceCustody ? [[pluginId, sourceCustody] as const] : [];
            }),
        ),
        readLiveRunnerRetention:
            readExactLiveRunnerManagedDependencyRetention,
        getSettings: () => ({}),
        resolveAdapter: getRuntimeInstallableAdapter,
        resolveSourceAdapter: createProductionManagedDependencySourceAdapter,
        async removeManagedInstall() {
            throw new PluginError({
                code: 'plugin_managed_dependency_remove_unsupported',
                message: 'Managed dependency removal is unavailable for this source',
            });
        },
        async removeManagedSource({ adapter }) {
            if (!adapter.removeManagedInstall) {
                throw new PluginError({
                    code: 'plugin_managed_dependency_remove_unsupported',
                    message: 'Managed dependency removal is unavailable for this source',
                });
            }
            await adapter.removeManagedInstall();
        },
    });
    const systemToolContext = createDaemonSpawnToolResolutionContext({ processEnv: process.env });
    const resolveDeclaredSystemTool = async (request: Readonly<{
        toolId: string;
        executableNames: readonly string[];
    }>) => {
        const resolved = await systemToolContext.resolveSystemTool({
            toolId: request.toolId,
            lookupNames: request.executableNames,
            reason: 'Execute a plugin-declared system tool',
        });
        if (!resolved.ok) {
            throw new PluginError({
                code: 'plugin_system_tool_unavailable',
                message: 'System tool is unavailable',
            });
        }
        return Object.freeze({
            toolId: request.toolId,
            command: resolved.command,
            args: resolved.args,
            env: Object.freeze({ PATH: '' }),
        });
    };
    const executableResolver = createStableManagedExecutableResolver({
        systemTools: authoritativeContributes.systemTools ?? Object.freeze([]),
        managedDependencies,
        resolveSystemTool: resolveDeclaredSystemTool,
        async resolvePackagedRuntimeBinary(ref, context) {
            const provider = (authoritativeContributes.providers ?? []).find(
                (candidate) => (
                    candidate.identity.pluginId === context.pluginId
                    && candidate.identity.localId === context.providerLocalId
                ),
            );
            let command: string | null = null;
            if (provider?.provenance === 'external') {
                const generation = committed?.generations.get(context.pluginId);
                if (committed && generation?.installation) {
                    command = await resolveCurrentInstalledPluginGenerationRuntimeExecutable({
                        executable: ref,
                        rootPath: generation.rootPath,
                        files: generation.record.files,
                        isCurrent: async () => {
                            try {
                                if (context.physicalSourceCustody) {
                                    return context.isCurrent()
                                        && provider.definition.managedRuntime?.sharing === 'connectionMachine'
                                        && context.physicalSourceCustody.kind === 'managed'
                                        && generation.immutableGenerationId === context.physicalSourceCustody.immutableGenerationId
                                        && isRetainedPhysicalSourceCurrent?.(context.pluginId, context.occurrenceId, context.physicalSourceCustody) === true;
                                }
                                return context.isCurrent()
                                    && isPluginConsumerCurrent(context.pluginId);
                            } catch {
                                return false;
                            }
                        },
                    });
                }
            } else if (provider?.provenance === 'first_party') {
                command = await resolveFirstPartyManagedProviderRuntimeExecutable(ref);
            }
            if (!command) {
                throw new PluginError({
                    code: 'plugin_packaged_runtime_binary_unavailable',
                    message: 'Packaged managed Provider runtime binary is unavailable',
                });
            }
            return Object.freeze({ command });
        },
    });
    const daemonManagedServiceProcessSupervisorHost = createManagedServiceProcessSupervisorHost({
        readSpawnFailureLimits: params?.readSpawnFailureLimits,
        custodyOwner: 'daemon',
    });
    const daemonManagedServicesHostBindings = {
        dependencies: (scope) => managedDependencies.bind(scope.pluginId),
        async resolveManagedExecutable(scope, executable, isCurrent) {
            const source = scope.sourceCustody;
            const provider = (authoritativeContributes.providers ?? []).find(candidate => (
                `${candidate.identity.pluginId}/providers/${candidate.identity.localId}` === scope.contributionQualifiedId
                && candidate.identity.pluginId === scope.pluginId
                && candidate.definition.managedRuntime?.sharing === 'connectionMachine'
            ));
            const sourceCurrent = () => Boolean(source && isCurrent()
                && isRetainedPhysicalSourceCurrent?.(scope.pluginId, scope.occurrenceId, source) === true);
            if (!source || !provider || !sourceCurrent()) throw new PluginError({
                code: 'plugin_packaged_runtime_binary_unavailable', message: 'Retained managed Provider executable source is unavailable',
            });
            const resolved = await executableResolver(executable, scope.pluginId, Object.freeze({
                kind: 'managedProviderRuntime' as const, pluginId: scope.pluginId,
                providerLocalId: provider.identity.localId, contributionQualifiedId: scope.contributionQualifiedId,
                occurrenceId: scope.occurrenceId, physicalSourceCustody: source, isCurrent: sourceCurrent,
            }));
            if (!sourceCurrent()) {
                resolved.release?.();
                throw new PluginError({ code: 'plugin_packaged_runtime_binary_unavailable', message: 'Retained managed Provider executable source changed' });
            }
            return resolved;
        },
        async resolveNativeLifecycle(scope, instance, admission) {
            const scopeIsCurrent = (): boolean => {
                try {
                    return !scope.signal?.aborted
                        && scope.isOccurrenceCurrent() === true
                        && scope.occurrenceId === readCurrentPluginOccurrenceId(scope.pluginId)
                        && isPluginConsumerCurrent(scope.pluginId);
                } catch {
                    return false;
                }
            };
            if (!scopeIsCurrent()) return null;
            const resolution = await resolvedRuntimeRegistryOwner?.resolveProjectNativeAdapter(
                instance.adapter,
                'nativeServiceLifecycle',
            );
            if (!scopeIsCurrent() || resolution?.kind !== 'ready' || resolution.lease.isCurrent() !== true) {
                return null;
            }
            // Use the incumbent exec authorizer to resolve the SDK's cwd/path and
            // effective environment. This is admission, not another starter.
            const launch = await authorizePluginExecLaunchForHost(admission.exec, admission.launch, { agentIsolation: null });
            const captured = await (async () => {
                try {
                    return resolution.lease.captureNativeServiceLifecycle(instance, {
                        // An omitted cwd has exactly the OS spawn owner's current directory.
                        root: launch.cwd ?? process.cwd(), environment: launch.env,
                    });
                } finally { await launch.release(); }
            })();
            if (!scopeIsCurrent() || resolution.lease.isCurrent() !== true || captured.kind !== 'ready') {
                return null;
            }
            return Object.freeze({
                ...captured.lifecycle,
                async stop(...args: Parameters<typeof captured.lifecycle.stop>) {
                    const result = await captured.lifecycle.stop(...args);
                    if ('status' in result && result.status === 'stopped') await captured.release();
                    return result;
                },
            });
        },
        resolveDeclaredSecret: createDeclaredManagedServiceSecretResolver(),
        registerRawForRedaction(scope, value) {
            const correlationId = scope.operationId?.trim();
            if (!correlationId) {
                throw managedServiceUnavailable('redaction_scope_unavailable', 'Managed-service redaction scope is unavailable',
                    { pluginId: scope.pluginId });
            }
            invocationServiceOwners.registerRawForRedaction({
                plugin: Object.freeze({ id: scope.pluginId }),
                occurrenceId: scope.occurrenceId,
                correlationId,
            }, value);
        },
        resolveScope(seed, context) {
            const managedProvider = context?.managedProvider;
            const retainedManagedProviderScope = Boolean(
                managedProvider
                && seed.contributionQualifiedId
                    === `${seed.pluginId}/providers/${managedProvider.providerLocalId}`
                && managedProvider.isCurrent() === true
                && seed.isOccurrenceCurrent(),
            );
            if (
                seed.pluginId.trim().length === 0
                || !seed.contributionQualifiedId.startsWith(
                    `${seed.pluginId}/`,
                )
                || (
                    !retainedManagedProviderScope
                    && (
                        seed.occurrenceId
                            !== readCurrentPluginOccurrenceId(seed.pluginId)
                        || !isPluginConsumerCurrent(seed.pluginId)
                        || !seed.isOccurrenceCurrent()
                    )
                )
            ) return null;
            const gateway = managedProvider?.sharedGateway;
            const requester = gateway ? readDaemonManagedServiceRequester() : undefined;
            return Object.freeze({
                ...seed,
                ...(requester && gateway && requester.accountId === gateway.accountId && requester.machineId === gateway.machineId
                    ? { requesterWorkAttributionV1: requester } : {}),
                ...(context?.declaredSecretReadPort
                    ? {
                        declaredSecretReadPort:
                            context.declaredSecretReadPort,
                    }
                    : {}),
            });
        },
    } satisfies Omit<Parameters<typeof createManagedServicesOwner>[0], 'processSupervisorHost' | 'sharedGatewayAccessDirectory'>;
    const daemonManagedServicesOwner = createManagedServicesOwner({
        ...daemonManagedServicesHostBindings,
        processSupervisorHost: daemonManagedServiceProcessSupervisorHost,
        projectServiceStateDirectory: join(pluginStorePaths.storageDir, 'project-services'),
        sharedGatewayAccessDirectory: join(pluginStorePaths.storageDir, 'managed-provider-consumers'),
    });
    let projectManagedServicesOwner: ReturnType<NonNullable<
        ResolvedExecutablePluginRuntimeRegistry['retainProjectManagedServicesOwner']
    >> = daemonManagedServicesOwner;
    let preserveProjectServicesOnRegistryRetirement = false;
    let isRetainedPhysicalSourceCurrent: Parameters<NonNullable<ResolvedExecutablePluginRuntimeRegistry['retainProjectManagedServicesOwner']>>[1];
    // Ordinary invocation services remain root-owned. Only the canonical
    // admitted shared binding transfers into the retained generic owner.
    const invocationManagedServicesOwner: ManagedServicesInvocationOwner = {
        isAvailable: daemonManagedServicesOwner.isAvailable,
        bind: daemonManagedServicesOwner.bind,
        bindWithExec(seed, exec, context) {
            return (context.managedProvider?.sharedGateway ? projectManagedServicesOwner : daemonManagedServicesOwner)
                .bindWithExec!(seed, exec, context);
        },
        retireGeneration: daemonManagedServicesOwner.retireGeneration,
        async projectManagedProviderEndpointAccess(input) {
            const ordinary = await daemonManagedServicesOwner.projectManagedProviderEndpointAccess!(input);
            return ordinary ?? (projectManagedServicesOwner === daemonManagedServicesOwner ? null
                : await projectManagedServicesOwner.projectManagedProviderEndpointAccess!(input));
        },
    };
    async function resolveAgentPreflightManagedExecutable(input: Readonly<{
        pluginId: string; executable: Extract<ManagedExecutableRef, { kind: 'managedDependency' }>;
        isCurrent(): boolean;
    }>): Promise<ResolvedPluginExecutable> {
        if (!input.isCurrent() || !isPluginConsumerCurrent(input.pluginId)) {
            throw new Error('Agent preflight managed executable belongs to a retired occurrence');
        }
        const resolved = await managedDependencies.resolveExecutable(input.executable, input.pluginId, { requireReady: true });
        if (!input.isCurrent() || !isPluginConsumerCurrent(input.pluginId)) {
            resolved.release();
            throw new Error('Agent preflight managed executable belongs to a retired occurrence');
        }
        return resolved;
    }
    function bindAgentPreflightManagedServices(input: Readonly<{
        pluginId: string; localAgentId: string; occurrenceId: string;
        exec: ExecService; signal: AbortSignal; isCurrent(): boolean;
    }>): PluginServices['managedServices'] {
        const isCurrent = () => input.isCurrent()
            && readCurrentPluginOccurrenceId(input.pluginId) === input.occurrenceId
            && isPluginConsumerCurrent(input.pluginId);
        if (!isCurrent()) throw new Error('Agent preflight managed service belongs to a retired occurrence');
        const requester = readDaemonManagedServiceRequester();
        return daemonManagedServicesOwner.bindScope({
            pluginId: input.pluginId, occurrenceId: input.occurrenceId,
            contributionQualifiedId: `${input.pluginId}/agents/${input.localAgentId}`,
            operationId: randomUUID(), signal: input.signal, isOccurrenceCurrent: isCurrent,
            ...(requester ? { requesterWorkAttributionV1: requester } : {}),
            ...(readCurrentPluginSourceCustody(input.pluginId) ? { sourceCustody: readCurrentPluginSourceCustody(input.pluginId)! } : {}),
        }, input.exec);
    }
    declaredMcpTransportConnector = createStableDeclaredMcpTransportConnector({
        resolveExecutable: executableResolver,
    });
    // Initial adoption precedes the health consumers; later adoptions reconcile
    // synchronously after the canonical source snapshot has been replaced.
    let reconcileAdoptedHealthChecks: (() => void) | undefined;
    // Demand-driven SEP-3415 MCP Events transport map: zero work until a connected
    // MCP server registers or an MCP event trigger is discovered/reconciled.
    const registeredMcpEventTransports = new Map<
        string,
        import('@/mcp/events/sep3415EventObserver').Sep3415ClientTransport
    >();
    function registerMcpEventTransport(serverId: string, transport: import('@/mcp/events/sep3415EventObserver').Sep3415ClientTransport) {
        registeredMcpEventTransports.set(serverId, transport);
        return () => {
            if (registeredMcpEventTransports.get(serverId) === transport) registeredMcpEventTransports.delete(serverId);
        };
    }
    const automationAssembly = assembleAutomationRuntime({
        credentials: sessionCredentials,
        ...(params?.resolveAuthenticatedAccountId ? { resolveAccountId: params.resolveAuthenticatedAccountId } : {}),
        ...(params?.automationEventWatcherTransport ? { watcherTransport: params.automationEventWatcherTransport } : {}),
        ...(params?.connectMcpEventServer ? { mcpEventDemand: {
            connectServer: params.connectMcpEventServer,
            registerTransport: registerMcpEventTransport,
            bindCheckpointStore() {
                const pluginId = SEP3415_MCP_EVENTS_PLUGIN_ID_V1;
                const occurrenceId = readCurrentPluginOccurrenceId(pluginId);
                const signal = consumerAssembly.allRetirementSignal;
                const storage = occurrenceId ? accountStorageHost.bind({ pluginId, occurrenceId, signal,
                    isOccurrenceCurrent: () => isCurrentPluginOccurrence(pluginId, occurrenceId) }) : null;
                const requireKv = () => {
                    if (!storage) throw new Error('mcp_event_checkpoint_storage_unavailable');
                    return storage.kv;
                };
                return {
                    async loadCursor(subscriptionId) {
                        const entry = await requireKv().get(`sep3415-cursor:${subscriptionId}`, { signal });
                        return entry && 'value' in entry && typeof entry.value === 'string' ? entry.value : null;
                    },
                    async saveCursor(subscriptionId, cursor) {
                        const kv = requireKv();
                        const key = `sep3415-cursor:${subscriptionId}`;
                        const entry = await kv.get(key, { signal });
                        await kv.set(key, cursor, { expectedVersion: entry?.version ?? 'absent', signal });
                    },
                };
            },
        } } : {}),
        mcpEvents: {
            resolveTransport: (serverId) => (
                registeredMcpEventTransports.get(serverId)
                ?? params?.mcpEvents?.resolveTransport(serverId)
                ?? null
            ),
            ...(params?.mcpEvents?.checkpointStore ? { checkpointStore: params.mcpEvents.checkpointStore } : {}),
            ...(params?.mcpEvents?.admitOccurrence ? { admitOccurrence: params.mcpEvents.admitOccurrence } : {}),
            ...(params?.mcpEvents?.onStatus ? { onStatus: params.mcpEvents.onStatus } : {}),
            ...(params?.mcpEvents?.onCatalogRefreshed ? { onCatalogRefreshed: params.mcpEvents.onCatalogRefreshed } : {}),
        },
        async readNativePresence(definition, target, signal) {
            const activation = resolveExactActivationTarget(definition.eventRef.pluginId);
            const occurrenceId = readCurrentPluginOccurrenceId(definition.eventRef.pluginId);
            const sourceCustody = readCurrentPluginSourceCustody(definition.eventRef.pluginId);
            if (!activation || !occurrenceId || !sourceCustody) throw new PluginError({
                code: 'target_unavailable', message: 'The native Event owner is unavailable.' });
            const lifetime = createPluginInvocationLifetime(composePluginConsumerSignal(definition.eventRef.pluginId, signal));
            const seed: PluginInvocationServicesSeed = {
                plugin: { id: definition.eventRef.pluginId, version: activation.manifest.version },
                contribution: { id: definition.eventRef.localId,
                    qualifiedId: `${definition.eventRef.pluginId}/events/${definition.eventRef.localId}` },
                occurrenceId, sourceCustody, correlationId: randomUUID(), surface: 'cli',
                signal: lifetime.signal, redactionLifetimeSignal: lifetime.redactionLifetimeSignal,
                isOccurrenceCurrent: () => !lifetime.signal.aborted
                    && isCurrentPluginOccurrence(definition.eventRef.pluginId, occurrenceId),
            };
            try {
                const services = invocationServiceOwners.createServices(seed, resolveDeclaredInvocationServiceBinding(seed));
                return await services.actions.execute('machines.presence.read', target, { signal: lifetime.signal });
            } finally { await lifetime.complete(); }
        },
        ...(sessionCredentials ? { readHealthSources: createCliHealthCheckSourceSnapshotReader({
            credentials: sessionCredentials, serverHttpBaseUrl: notificationServerHttpBaseUrl,
            signal: consumerAssembly.allRetirementSignal,
        }) } : {}),
        activationTargets: authoritativeContributes.activationTargets,
        activatedPluginIds: { has: pluginId => activatedRegistry.activatedPluginIds.has(pluginId) },
        resolveCurrentMaterialization: resolveCurrentPluginMaterializationRef,
        readPluginOccurrenceId: readCurrentPluginOccurrenceId,
        readPluginSourceCustody: readCurrentPluginSourceCustody,
        resolveConsumerLifecycle: resolveRuntimeConsumerLifecycle,
        revalidateCallerMaterialization: revalidatePluginActionCallerMaterialization,
        revalidateCallerOccurrence: revalidatePluginActionCallerOccurrence,
        isEagerStartupReadReady: () => {
            if (!daemonDeclarationPublication || daemonDeclarationTransportReady) return true;
            deferredEagerStartupAutomationRefresh = true;
            return false;
        },
        beforeReadStoredDefinitions: async (pluginId, signal) => {
            await awaitDaemonDeclarationTransportReady(signal);
            signal?.throwIfAborted();
            await claimReleaseLessDeclaration(pluginId).catch(() => undefined);
            signal?.throwIfAborted();
        },
        onStoredDefinitionsReadStart: () => {
            const accountLifetime = getActiveAccountSettingsSnapshotLifetimeToken();
            const readEpoch = automationEventCatalogInvalidationEpoch;
            return (result) => {
                observeAccountEventCatalogReadResult({ accountLifetime, readEpoch, result });
            };
        },
        onAdopted(pluginId) {
            reconcileAdoptedHealthChecks?.();
            collectorDatabaseDemand.notifyChanged([pluginId]);
        },
    });
    const resolveAutomationEventAdoptedDefinitionSet =
        automationAssembly.resolveAdoptedDefinitionSet;
    const resolveAutomationEventHistoryGapSource =
        automationAssembly.resolveHistoryGapSource;
    const createAccountSourceMachineResolver = (seed: PluginInvocationServicesSeed): PluginInvocationServicesSeed['resolveAccountSourceMachine'] => {
        const authority = params?.accountExecution;
        if (!authority) return undefined;
        const declaration = readResolvedActionContribution(authoritativeContributes, { pluginId: seed.plugin.id,
            localId: seed.contribution.id })?.definition.sessionTarget;
        const context = seed.approvalContext;
        const defaultSessionId = seed.session?.id;
        const explicitMachineId = authority.explicitMachineId
            ?? (context?.externalActionTarget?.kind === 'machine' ? context.externalActionTarget.machineId : undefined)
            ?? context?.executionRunTargetMachineId;
        if (!explicitMachineId && declaration?.cardinality !== 'one' && !defaultSessionId) return undefined;
        let selection: ReturnType<typeof resolveAccountMachineSourceActionMachine> | undefined;
        return () => selection ??= resolveAccountMachineSourceActionMachine({ ...authority,
            ...(defaultSessionId ? { defaultSessionId } : {}),
            ...(explicitMachineId ? { explicitMachineId } : {}), declaration, input: seed.actionInput, signal: seed.signal });
    };
    const readAccountMachineSourceDeclarations = params?.accountExecution
        ? createAccountMachineSourceDeclarationReader(params.accountExecution) : undefined;
    const readCurrentAccountTargetedDeclarations = async (targetPluginId: string, signal?: AbortSignal,
        resolveMachine?: PluginInvocationServicesSeed['resolveAccountSourceMachine'],
        explicitMachineId?: string): Promise<TargetedContributionManifestSnapshot> => {
        const accountDeclarations = (authoritativeContributes.pluginDeclarations ?? []).flatMap(declaration => {
            const occurrenceId = readCurrentPluginOccurrenceId(declaration.pluginId);
            const sourceCustody = readCurrentPluginSourceCustody(declaration.pluginId);
            return occurrenceId && sourceCustody ? [{ manifest: declaration.manifest, occurrenceId, sourceCustody }] : [];
        });
        let machineSnapshot: TargetedContributionManifestSnapshot = { declarations: [] };
        let machineId: string | undefined;
        try {
            // Missing Session placement removes Machine sources only. Account
            // sources remain usable, and never borrow an ambient Machine.
            if (resolveMachine) {
                const selection = await resolveMachine(signal);
                if (selection.status === 'available') machineId = selection.machineId;
            } else machineId = explicitMachineId ?? params?.accountExecution?.machineId;
        } catch { signal?.throwIfAborted(); }
        if (machineId && params?.accountExecution) {
            try {
                machineSnapshot = await readAccountMachineSourceDeclarations!({ machineId, targetPluginId, ...(signal ? { signal } : {}) });
            } catch { signal?.throwIfAborted(); }
        }
        return {
            declarations: mergeTargetedContributionManifestDeclarations({ targetPluginId, accountDeclarations, machineDeclarations: machineSnapshot.declarations }),
            unavailablePlugins: [...(authoritativeContributes.unavailablePlugins ?? []), ...(machineSnapshot.unavailablePlugins ?? [])],
        };
    };
    const invokeContributedActionInRegistry = async (
        request: Parameters<InvokeContributedAction>[0],
        runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry | null,
    ): ReturnType<InvokeContributedAction> => {
        if (!runtimeRegistry) {
            return Object.freeze({
                status: 'unavailable' as const,
                code: 'plugin_action_registry_unavailable',
                message: 'Plugin action registry is not yet committed',
                actionHandlerInvocation: 'notStarted' as const,
            });
        }
        const explicitTarget = request.approvalContext?.contributedActionMachineTarget;
        if (explicitTarget && !params?.accountExecution) return {
            status: 'unavailable', code: 'plugin_action_execution_placement_unavailable',
            message: 'Exact Machine routing requires an Account Action caller', actionHandlerInvocation: 'notStarted',
        };
        if (params?.accountExecution) {
            const definition = readResolvedActionContribution(runtimeRegistry.contributes, request.action)?.definition;
            const localAccountAction = typeof definition?.execution === 'object' && definition.execution !== null
                && 'target' in definition.execution && definition.execution.target === 'account';
            if (localAccountAction && explicitTarget) return {
                status: 'unavailable', code: 'plugin_action_execution_placement_unavailable',
                message: 'Exact Machine routing requires a daemon Action', actionHandlerInvocation: 'notStarted',
            };
            if (!localAccountAction) {
                const selection = explicitTarget ? { status: 'available' as const, machineId: explicitTarget.machineId }
                    : request.resolveAccountSourceMachine ? await request.resolveAccountSourceMachine(request.signal)
                    : await resolveAccountMachineSourceActionMachine({ ...params.accountExecution,
                        ...(request.sessionId ? { defaultSessionId: request.sessionId } : {}),
                        declaration: definition?.sessionTarget, input: request.input, signal: request.signal });
                if (selection.status === 'unavailable') return selection;
                const machineId = selection.machineId;
                if (!machineId) return { status: 'unavailable' as const, code: 'plugin_action_machine_required',
                    message: 'This source requires a selected Machine', actionHandlerInvocation: 'notStarted' as const };
                const callerManifest = authoritativeContributes.pluginDeclarations?.find(declaration => declaration.pluginId === request.caller.pluginId)?.manifest;
                const callerSourceCustody = readCurrentPluginSourceCustody(request.caller.pluginId);
                if (!callerManifest || !callerSourceCustody || !request.caller.sourceCustody || !request.caller.occurrenceId
                    || readCurrentPluginOccurrenceId(request.caller.pluginId) !== request.caller.occurrenceId
                    || !pluginSourceCustodyEqual(callerSourceCustody, request.caller.sourceCustody)) return {
                    status: 'unavailable' as const, code: 'plugin_action_generation_retired', message: 'The Account caller is retired',
                    actionHandlerInvocation: 'notStarted' as const };
                const context = request.approvalContext;
                if (context?.admittedReadOnlyContributedAction) {
                    const actionId = formatQualifiedPluginActionId(request.action);
                    if (machineId !== params.accountExecution.hostMachineId) return {
                        status: 'unavailable', code: 'credential_scope_denied', message: 'credential_scope_denied',
                        actionHandlerInvocation: 'notStarted', data: { details: { reason: 'target_not_granted', actionId } },
                    };
                    if (!await accountActivationSources!.revalidate(request.caller.pluginId, request.signal)) return {
                        status: 'unavailable', code: 'plugin_action_generation_retired',
                        message: 'The Account caller is retired', actionHandlerInvocation: 'notStarted',
                    };
                    // The signed root already reached this daemon. Spend that admission in its committed
                    // registry, without creating an unrelated RPC invocation under the installed bearer.
                    const invoke = createCommittedContributedActionInvoker({ inheritedInvocation: {
                        caller: request.caller, operationRequestId: request.requestId, requiredReadOnly: true,
                    } });
                    return projectContributedActionExecuteResult(await invoke({
                        action: request.action, input: request.input, context, signal: request.signal,
                        requiredDangerLevel: request.requiredDangerLevel,
                    }));
                }
                // Work signed for a Session borrows no sign-in it was not given. Its own host starts a
                // Machine child through the Session; elsewhere the signed root ends at this Account Action,
                // the same rule canUseLocalRuntimeAccount applies to an Account Action on a Machine.
                if (context?.externalActionExecutionAuthorization?.binding.sessionActionOrigin) return {
                    status: 'unavailable', code: 'plugin_action_execution_placement_unavailable',
                    message: 'This plugin step can\'t run from a Session', actionHandlerInvocation: 'notStarted',
                };
                const invocation = { action: request.action, input: request.input };
                const issueRead = explicitTarget && !request.readObservation && !request.admittedTargetedOperation
                    && !request.captureExecutionOrigin && !request.expectedExecutionOrigin && !request.expectedExecutionRouting
                    && request.expectedContributorOccurrenceId === undefined && request.caller.pluginId === request.action.pluginId
                    && isEnvironmentIssuesReadAdmissionV1(projectDeploymentReadAdmissionV1(ACTION_INVOKE_ACTION_ID_V1, invocation));
                if (issueRead) {
                    // The Account source was admitted locally. Home and the collector admit the
                    // finite Environment read under that same Account, with no mounted-caller custody.
                    const account = params.accountExecution;
                    if (!await accountActivationSources!.revalidate(request.caller.pluginId, request.signal)) return {
                        status: 'unavailable', code: 'plugin_action_generation_retired', message: 'The Account caller is retired',
                        actionHandlerInvocation: 'notStarted',
                    };
                    await request.beforeHandlerInvocation?.();
                    const { dispatchOriginalAccountAction } = await import('@/api/externalActionExecutionAuthorization');
                    const result = await dispatchOriginalAccountAction({
                        actionId: ACTION_INVOKE_ACTION_ID_V1, input: invocation, requestId: request.requestId ?? randomUUID(),
                        target: { kind: 'machine', machineId }, credentials: account.credentials,
                        serverIdentityId: account.serverIdentityId, serverHttpBaseUrl: account.serverUrl,
                        authority: 'account_automation', signal: request.signal,
                        isCurrent: async () => await account.isCredentialCurrent?.() !== false && account.isCurrent(),
                        invocation: { caller: { kind: 'host' },
                            surface: request.originSurface === 'agent' || request.originSurface === 'mcp' ? request.originSurface : 'cli',
                            authority: 'account_automation' },
                    });
                    return projectContributedActionExecuteResult(result);
                }
                // An ordinary call names another plugin's own Action. Only a targeted contribution is
                // looked up among what other plugins contribute to the caller.
                const targetPluginId = request.admittedTargetedOperation ? request.caller.pluginId : request.action.pluginId;
                const { declarations: sources } = await readAccountMachineSourceDeclarations!({ machineId,
                    targetPluginId, sourcePluginId: request.action.pluginId, signal: request.signal,
                    ...(explicitTarget?.availability === 'current' ? { requireOnlineIfKnown: true } : {}) });
                const source = sources.find(row => row.manifest.id === request.action.pluginId
                    && (request.expectedContributorOccurrenceId === undefined || row.occurrenceId === request.expectedContributorOccurrenceId)
                    && (request.admittedTargetedOperation === undefined
                        || row.occurrenceId === request.admittedTargetedOperation.contributorOccurrenceId)
                    && row.manifest.contributes.actions.some(action => action.id === request.action.localId && action.execution.target === 'daemon'));
                if (!source) return { status: 'unavailable' as const, code: 'plugin_action_handler_missing',
                    message: 'The selected Machine has no current source Action', actionHandlerInvocation: 'notStarted' as const };
                if (!await accountActivationSources!.revalidate(request.caller.pluginId, request.signal)) return {
                    status: 'unavailable' as const, code: 'plugin_action_generation_retired', message: 'The Account caller is retired',
                    actionHandlerInvocation: 'notStarted' as const };
                return await invokeAccountMachineSourceAction({ ...params.accountExecution, machineId, request,
                    callerManifest, callerSourceCustody, source });
            }
        }
        const definition = readResolvedActionContribution(runtimeRegistry.contributes, request.action)?.definition;
        const accountTarget = typeof definition?.execution === 'object' && definition.execution !== null
            && 'target' in definition.execution && definition.execution.target === 'account';
        // SDK children consume the requester already admitted at ingress or reopened for Run replay.
        const carriedRequester = accountTarget ? readPluginInvocationRequester(request.approvalContext).carried : null;
        const requester = request.requesterAccount ?? (accountTarget
            ? (carriedRequester && 'savedSecretOperationContext' in carriedRequester ? carriedRequester.savedSecretOperationContext : undefined)
                ?? request.approvalContext?.requesterSessionBootstrap?.savedSecretOperationContext
            : undefined);
        // Only this runtime's own Account may borrow its credentials: local
        // ingress, or a current custodian Machine admission. A guest admission,
        // another Account's attributed work (e.g. its automation), or received
        // requester/Session authority must carry its own requester.
        const localAccountCredentials = !requester && accountTarget && !params?.accountExecution && sessionCredentials
            && await canUseLocalRuntimeAccount({ ...request.approvalContext, signal: request.signal },
                readAccountIdFromToken(sessionCredentials.token), sessionCredentialsServerId)
            ? sessionCredentials : null;
        // An admitted API-token root carries no Account credential; ask the same Account executor that direct
        // ingress uses and let it admit or refuse (host Account, Home identity and current projection), so the
        // installed credentials are offered only to that owner and never used for the token's own Home effects.
        const tokenRootAuthorization = accountTarget && !requester && !localAccountCredentials && !params?.accountExecution && sessionCredentials
            ? readPluginInvocationRequester(request.approvalContext).authorization : undefined;
        const tokenRootAdmitted = tokenRootAuthorization !== undefined && 'credentialId' in tokenRootAuthorization.binding
            && tokenRootAuthorization.requesterHttpProjection !== undefined;
        const accountCredentials = requester?.credentials ?? localAccountCredentials ?? (tokenRootAdmitted ? sessionCredentials : null);

        const accountOperation = requester ?? (localAccountCredentials ? savedSecretOperationContext : undefined);
        if (definition && requester?.prepareSettings) await requester.prepareSettings(request.signal);
        const accountServerId = request.approvalContext?.serverId ?? sessionCredentialsServerId;
        const accountAttempt = !params?.accountExecution && accountTarget && accountCredentials
            && !request.captureExecutionOrigin && !request.expectedExecutionOrigin && !request.expectedExecutionRouting
            ? await (await import('@/session/actions/executeAccountPluginAction')).executeAccountPluginAction({
                host: {
                    credentials: accountCredentials,
                    serverHttpBaseUrl: requester?.serverHttpBaseUrl ?? notificationServerHttpBaseUrl,
                    serverId: accountServerId,
                    serverIdentityId: sessionCredentialsHomeServerIdentityId,
                    ...(accountOperation ? { savedSecretOperationContext: accountOperation,
                        isCredentialCurrent: () => accountOperation.isCurrent(request.signal) } : {}),
                    ...(params?.happyHomeDir ? { happyHomeDir: params.happyHomeDir } : {}),
                    ...(params?.executeTeamCredentialBrokerAction
                        ? { executeTeamCredentialBrokerAction: params.executeTeamCredentialBrokerAction }
                        : {}),
                },
                deps: (await import('@/session/actions/createCliActionDeps')).createCliActionDeps({
                    token: accountCredentials.token,
                    credentials: accountCredentials,
                    // The Account host has no bound Session. The routing Session
                    // stays a contextual default, not this executor's own Session.
                    sessionId: '',
                    ...resolveSessionMetadataCryptoFromCredentials(accountCredentials),
                    serverId: accountServerId,
                    // The Home this runtime talks to, from the host: the signed root is spent only there.
                    ...(sessionCredentialsHomeServerIdentityId ? { serverIdentityId: sessionCredentialsHomeServerIdentityId } : {}),
                    serverHttpBaseUrl: requester?.serverHttpBaseUrl ?? notificationServerHttpBaseUrl,
                    ...(accountOperation ? { savedSecretOperationContext: accountOperation } : {}),
                }),
                actionId: formatQualifiedPluginActionId(request.action),
                input: request.input,
                context: { ...request.approvalContext, serverId: accountServerId, surface: 'plugin', authority: 'account_automation',
                    ...(tokenRootAdmitted && tokenRootAuthorization ? { externalActionExecutionAuthorization: tokenRootAuthorization } : {}),
                    expectedContributedActionOccurrenceId: request.expectedContributorOccurrenceId,
                    actionCaller: request.initiatingActionCaller,
                    ...(request.sessionId ? { defaultSessionId: request.sessionId } : {}), signal: request.signal },
                inheritedInvocation: {
                    caller: request.caller,
                    ...(request.requestId === undefined ? {} : { operationRequestId: request.requestId }),
                    ...(request.requiredDangerLevel ? { requiredDangerLevel: request.requiredDangerLevel } : {}),
                    ...(request.requiredReadOnly ? { requiredReadOnly: request.requiredReadOnly } : {}),
                    ...(request.resourceSessionId ? { resourceSessionId: request.resourceSessionId } : {}),
                    ...(request.readObservation ? { readObservation: request.readObservation } : {}),
                    ...(request.admittedTargetedOperation && request.beforeHandlerInvocation ? {
                        inheritedTargetedOperation: {
                            targetProtocol: request.admittedTargetedOperation.targetProtocol,
                            beforeHandlerInvocation: request.beforeHandlerInvocation,
                        },
                    } : {}),
                },
            }) : null;
        if (accountAttempt?.matched) return projectContributedActionExecuteResult(accountAttempt.result);
        if (accountActivationSources && accountTarget) {
            // A child already on the Account host bypasses current-process
            // selection. Admit its target after checking its caller.
            if (!await accountActivationSources.revalidate(request.caller.pluginId, request.signal)) {
                return { status: 'failed', code: 'plugin_action_generation_retired',
                    message: 'The Account caller is retired', actionHandlerInvocation: 'notStarted' };
            }
            // Same-plugin calls share the custody observation just made above.
            if (request.action.pluginId !== request.caller.pluginId
                && !await accountActivationSources.revalidate(request.action.pluginId, request.signal)) {
                return { status: 'failed', code: 'plugin_action_generation_retired',
                    message: 'The Account target is retired', actionHandlerInvocation: 'notStarted' };
            }
        }
        // A guest's Agent child keeps its Ask in the Account its Session works for, where a direct call keeps it.
        const guestCustody = !params?.accountExecution && isGuestAgentPluginChild(request.surface, request.approvalContext)
            ? resolvePluginInvocationSecretCustody(request.approvalContext) : null;
        const intentCredentials = params?.accountExecution ? sessionCredentials
            : guestCustody && !guestCustody.requesterSavedSecretCustodyWithheld
                ? (request.requesterAccount ?? guestCustody.requesterAccount)?.credentials ?? sessionCredentials : null;
        const attempt = await executeContributedAction({
            runtimeRegistry,
            ...(intentCredentials ? {
                requestCurrentIntent: createCredentialedTargetActionCurrentIntent(intentCredentials),
            } : {}),
            ...(request.approvalContext ? { approvalContext: request.approvalContext } : {}),
            ...(request.presentUserIntent ? { presentUserIntent: request.presentUserIntent } : {}),
            actionId: buildQualifiedPluginContributionKey(
                createPluginContributionIdentity({
                    pluginId: request.action.pluginId,
                    localId: request.action.localId,
                }),
            ),
            input: request.input,
            ...(request.expectedContributorOccurrenceId === undefined ? {} : { expectedContributorOccurrenceId: request.expectedContributorOccurrenceId }),
            ...(request.requiredDangerLevel ? { requiredDangerLevel: request.requiredDangerLevel } : {}),
            ...(request.requiredReadOnly ? { requiredReadOnly: true as const } : {}),
            ...(request.resourceSessionId ? { resourceSessionId: request.resourceSessionId } : {}),
            ...(request.readObservation ? { readObservation: request.readObservation } : {}),
            ...(params?.scopedActionRuntime
                ? {
                    actionsSettings:
                        params.scopedActionRuntime.actionsSettingsProvider.getActionsSettings(),
                }
                : {}),
            ...(request.captureExecutionOrigin ? { captureExecutionOrigin: true as const } : {}),
            ...(request.expectedExecutionOrigin === undefined
                ? {}
                : { expectedExecutionOrigin: request.expectedExecutionOrigin }),
            ...(request.expectedExecutionRouting === undefined
                ? {}
                : { expectedExecutionRouting: request.expectedExecutionRouting }),
            ...(request.admittedTargetedOperation === undefined
                ? {}
                : {
                    admittedTargetedOperation: request.admittedTargetedOperation,
                }),
            context: {
                surface: request.surface,
                ...(request.requestId === undefined ? {} : { operationRequestId: request.requestId }),
                ...(request.originSurface ? { originSurface: request.originSurface } : {}),
                caller: request.caller,
                ...(request.initiatingActionCaller ? { initiatingActionCaller: request.initiatingActionCaller } : {}),
                ...(request.sessionId ? { defaultSessionId: request.sessionId } : {}),
                ...(request.beforeHandlerInvocation ? { beforeHandlerInvocation: request.beforeHandlerInvocation } : {}),
                signal: request.readObservation ? composePluginConsumerSignal(request.action.pluginId, request.signal) : request.signal,
            },
        });
        if (!attempt.matched) {
            return Object.freeze({
                status: 'unavailable' as const,
                code: 'plugin_action_handler_missing',
                message: 'No declared contributed action matches the exact plugin reference',
                actionHandlerInvocation: 'notStarted' as const,
            });
        }
        if (attempt.result.ok) {
            if (request.captureExecutionOrigin && !attempt.result.executionOrigin) {
                return Object.freeze({
                    status: 'failed' as const,
                    code: 'plugin_action_execution_origin_unavailable',
                    message: 'Current target execution origin is unavailable',
                });
            }
            return Object.freeze({
                status: 'executed' as const,
                value: attempt.result.result,
                ...(request.captureExecutionOrigin
                    ? { executionOrigin: attempt.result.executionOrigin,
                        ...(attempt.result.executionMaterialization ? { executionMaterialization: attempt.result.executionMaterialization } : {}) }
                    : {}),
            });
        }
        return Object.freeze({
            status: 'failed' as const,
            code: attempt.result.errorCode,
            message: attempt.result.error,
            ...(attempt.result.retryable === undefined
                ? {}
                : { retryable: attempt.result.retryable }),
            ...(attempt.result.data === undefined
                ? {}
                : { data: attempt.result.data }),
            ...(attempt.result.actionHandlerInvocation === undefined
                ? {}
                : { actionHandlerInvocation: attempt.result.actionHandlerInvocation }),
        });
    };
    const runtimeRegistryController = params?.runtimeRegistryController;
    const invokeContributedAction: InvokeContributedAction = async request => {
        const lease = await runtimeRegistryController?.acquireExecutableRuntimeRegistry(request.signal);
        try {
            // Retained activation components outlive the registry that made
            // their SDK context. Admission still runs through the current
            // registry's canonical handler/caller/authority checks.
            return await invokeContributedActionInRegistry(request, runtimeRegistryController
                ? lease?.registry ?? null : resolvedRuntimeRegistryOwner);
        } finally {
            await lease?.release();
        }
    };
    const listContributedActionDefinitions = runtimeRegistryController
        ? createCommittedContributedActionDefinitionLister({
            tryAcquireRuntimeRegistryLease: () => runtimeRegistryController.tryAcquireRuntimeRegistry(),
        })
        : (selection: Parameters<typeof listRuntimeContributedActionDefinitions>[1]) =>
            listRuntimeContributedActionDefinitions(resolvedRuntimeRegistryOwner, selection);
    const pluginActionMachineId = params?.resolveCurrentMachineId?.();
    const pluginActionExecutorOptions = sessionCredentials
        ? {
            credentials: sessionCredentials,
            readCredentials: readSessionCredentials,
            ...(savedSecretOperationContext ? { savedSecretOperationContext } : {}),
            serverId: configuration.activeServerId,
            serverApiUrl: resolveServerHttpBaseUrl(),
            ...(pluginActionMachineId ? { machineId: pluginActionMachineId } : {}),
            ...params?.externalActionHomeBinding,
            ...(params?.agentIsolation ? { readScmAgentIsolation: () => params.agentIsolation?.read() } : {}),
            ...(runtimeRegistryController || params?.accountExecution
                ? { pluginActionExecutionOwner: 'current_process' as const } : {}),
            ...(params?.accountExecution ? {
                // This runtime already owns Account admission and any explicit
                // nested Machine dispatch; do not re-enter daemon placement.
                serverId: params.accountExecution.serverId ?? configuration.activeServerId,
                serverApiUrl: params.accountExecution.serverUrl,
                ...(params.accountExecution.serverIdentityId
                    ? { serverIdentityId: params.accountExecution.serverIdentityId } : {}),
            } : {}),
            ...(params?.scopedActionRuntime
                ? { actionsSettingsProvider: params.scopedActionRuntime.actionsSettingsProvider }
                : {}),
            ...(resolveServerFeaturesSnapshot ? { resolveServerFeaturesSnapshot } : {}),
            ...(params?.machineAdmissionTransport
                ? { machineAdmissionTransport: params.machineAdmissionTransport }
                : {}),
            ...(params?.machineActionDirectTargetTransport
                ? { machineActionDirectTargetTransport: params.machineActionDirectTargetTransport }
                : {}),
            ...(params?.executeTeamCredentialBrokerAction
                ? { executeTeamCredentialBrokerAction: params.executeTeamCredentialBrokerAction }
                : {}),
            resolvePluginNotifications: () => invocationServiceOwners.notifications,
            readPluginVoiceProviders: () => resolvedRuntimeRegistryOwner?.contributes.voiceProviders ?? [],
            listContributedActionDefinitions,
            revalidatePluginActionCallerMaterialization,
            revalidatePluginActionCallerOccurrence,
            invokeContributedAction: createHostContributedActionInvoker({
                invokeContributedAction,
                revalidatePluginActionCallerMaterialization,
                revalidatePluginActionCallerOccurrence,
                ...(params?.resolveCurrentMachineExecutionOriginContext ? { resolveCurrentPluginExecutionOrigin } : {}),
            }),
            resolveAutomationEventAdoptedDefinitionSet,
            ...(params?.resolveAuthenticatedAccountId
                ? { resolveAuthenticatedAccountId: params.resolveAuthenticatedAccountId } : {}),
            acquireAutomationEventObservationRegistry: async () => {
                const lease = runtimeRegistryController?.tryAcquireRuntimeRegistry();
                if (lease) return lease;
                // Finite hosts borrow their invocation's already-owned registry.
                const registry = runtimeRegistryController ? null : resolvedRuntimeRegistryOwner;
                if (!registry) throw Object.assign(new Error('deployment_target_role_unavailable'), { code: 'deployment_target_role_unavailable' });
                return { registry, release: async () => {} };
            },
            ...(params?.runtimeActionExecute
                ? { runtimeActionExecute: params.runtimeActionExecute }
                : {}),
            ...(params?.externalSessionPluginAdmissionOwner
                ? {
                    externalSessionPluginAdmissionOwner:
                        params.externalSessionPluginAdmissionOwner,
                }
                : {}),
            // Read at dispatch, never at construction: this registry's own
            // Composer attachment target is built below, and a plugin
            // `SessionHandle.send` reaches it only while executing an Action.
            resolveComposerAttachmentSendPreparation: () => composerAttachments,
            ...(params?.accountExecution ? { composerAttachmentPreparationTarget: 'session' as const } : {}),
        } satisfies Parameters<typeof createCliActionExecutorFromCredentials>[0]
        : null;
    const pluginActionExecutor = pluginActionExecutorOptions
        ? createCliActionExecutorFromCredentials(pluginActionExecutorOptions) : null;
    const pluginActionsHostExecutor = pluginActionExecutor
        ? createRequesterActionsHostExecutor(pluginActionExecutorOptions!, pluginActionExecutor) : null;
    const resolveCurrentComposerExecutionTarget = () => {
        let machineId: string | null | undefined;
        try {
            machineId = params?.resolveCurrentMachineId?.();
        } catch {
            return null;
        }
        const target = SessionExecutionTargetV1Schema.safeParse({
            serverId: configuration.activeServerId,
            machineId,
        });
        return target.success ? Object.freeze(target.data) : null;
    };
    const composerExecutionTarget = resolveCurrentComposerExecutionTarget();
    const composerContent = composerExecutionTarget
        ? createStablePluginComposerContentOwner({
            executionTarget: composerExecutionTarget,
            resolveCurrentExecutionTarget: resolveCurrentComposerExecutionTarget,
            resolveTransferRpcHandler: () => (
                params?.resolveComposerMediaStageTransferRpcHandler?.() ?? null
            ),
        })
        : null;
    const resolveDaemonPluginFileSystemRoots = (pluginId: string) => {
        const pluginData = join(pluginStorePaths.storageDir, pluginId, 'fs');
        return Object.freeze({
            pluginData,
            // Daemon contributions have no ambient workspace. Keep the
            // mandatory SDK root map inside the same plugin-owned directory.
            workspace: pluginData,
            projects: new Map<string, string>(),
        });
    };
    const accountTargetedContributions: StableTargetedContributionsOwner | undefined = params?.accountExecution
        ? { bind(binding) { return createManifestTargetedContributionsService({
            readCurrentDeclarations: () => readCurrentAccountTargetedDeclarations(binding.pluginId, binding.signal),
            // A finite CLI invocation does not replace its admitted source set;
            // release/Account retirement is enforced by the captured binding.
            subscribeToCatalogChanges: () => () => {},
        }).bind(binding); } } : undefined;
    const accountExecution = params?.accountExecution;
    const accountSettingsRecordAdapter = params?.accountSettingsRecordAdapter
        ?? (accountExecution ? createAccountPluginSettingsRecordStorage({
            readCredentials: readSessionCredentials,
            isCurrentAccount: async () => await accountExecution.isCredentialCurrent?.() !== false
                && accountExecution.isCurrent(),
            resolveBaseUrl: () => accountExecution.serverUrl,
        }) : undefined);
    const currentDomainEdgeObservation = createCurrentDomainEdgeObservation();
    consumerAssembly.allRetirementSignal.addEventListener('abort', () => currentDomainEdgeObservation.dispose(), { once: true });
    const notificationAccountId = sessionCredentials ? readAccountIdFromToken(sessionCredentials.token) : null;
    // A notification belongs to the person whose work sends it, on somebody else's computer too.
    const readOtherNotificationRequesterId = (seed: Pick<PluginInvocationServicesSeed, 'requesterAccount' | 'admittedRequesterAccountId'>): string | null => {
        const accountId = seed.requesterAccount ? readAccountIdFromToken(seed.requesterAccount.credentials.token) : seed.admittedRequesterAccountId;
        return !scopedActionRuntime && accountId && accountId !== notificationAccountId ? accountId : null;
    };
    const readOtherNotificationRequester = (seed: Pick<PluginInvocationServicesSeed, 'requesterAccount' | 'admittedRequesterAccountId'>) =>
        readOtherNotificationRequesterId(seed) ? seed.requesterAccount ?? null : null;
    const telemetryMachineId = params?.resolveCurrentMachineId?.();
    // Keep the collector on the daemon's Home even when registry preparation inherits a finite request's HTTP scope.
    const collectorConnection = params?.deploymentAccountExecution;
    const collectorCredentials = collectorConnection?.credentials ?? sessionCredentials;
    const collectorAccountId = collectorCredentials ? readAccountIdFromToken(collectorCredentials.token) : null;
    const collectorServerHttpBaseUrl = collectorConnection?.serverUrl ?? notificationServerHttpBaseUrl;
    const collectorAssignmentHomeId = collectorConnection
        && params?.externalActionHomeBinding?.serverId === collectorConnection.serverId
        ? sessionCredentialsHomeServerIdentityId : undefined;
    const collectorDatabaseBindingHome = collectorAccountId === notificationAccountId ? collectorAssignmentHomeId : undefined;
    const readAssignedCollectorDatabaseBindings = async (environmentId: string, signal: AbortSignal,
        demand: Parameters<typeof readCollectorDatabaseBindings>[3], endpointKey?: string) => {
        const reader = await readDeploymentTargetRoleAdmissionHost({ signal });
        return reader ? readCollectorDatabaseBindings(reader, environmentId, signal, demand, endpointKey) : [];
    };
    const deploymentTelemetry = !accountExecution && collectorCredentials && collectorAccountId && telemetryMachineId
        ? createDeploymentTelemetryHost({
            serverBaseUrl: collectorServerHttpBaseUrl, token: collectorCredentials.token, machineId: telemetryMachineId,
            readDomainArtifacts(artifactIds, signal) {
                return runWithServerHttpBaseUrl(collectorServerHttpBaseUrl, () =>
                    createCredentialedAccountArtifactStore(collectorCredentials).readArtifactContents(artifactIds, { signal }));
            },
            readInstalledCollectorCaddy,
            ...(params?.ensureEnvironmentServices ? { restoreLocalDeploymentRelays: () => params.ensureEnvironmentServices!() } : {}),
            ...(collectorConnection && { databaseBindings: {
                async read(environmentId, signal) {
                    const home = collectorDatabaseBindingHome;
                    if (!home) return [];
                    const demand = await collectorDatabaseDemand.read(home, telemetryMachineId, signal);
                    if (demand !== true && !demand.size) return [];
                    return readAssignedCollectorDatabaseBindings(environmentId, signal, demand);
                },
                subscribeChanged(listener) {
                    let environmentAccessAvailable = false;
                    const unsubscribeDemand = collectorDatabaseDemand.subscribeChanged(() => {
                        if (environmentAccessAvailable) listener({ kind: 'reset' });
                    });
                    const accountChanges = acquireRequesterAccountEncryptionCurrentness({ accountId: collectorAccountId,
                        token: collectorCredentials.token, serverBaseUrl: collectorServerHttpBaseUrl });
                    const unsubscribe = accountChanges.subscribeEnvironmentAccess(change => {
                        environmentAccessAvailable = change.kind !== 'retired';
                        listener(change);
                    });
                    return () => {
                        unsubscribeDemand();
                        unsubscribe();
                        void accountChanges.dispose();
                    };
                },
            } }),
            subscribeMachineChanges(listener) {
                const accountChanges = acquireRequesterAccountEncryptionCurrentness({ accountId: collectorAccountId,
                    token: collectorCredentials.token, serverBaseUrl: collectorServerHttpBaseUrl });
                const unsubscribe = accountChanges.subscribeRunFollowAvailability(change => {
                    if (change.kind === 'machine') listener(change.machineId);
                    else if (change.kind === 'reconnected') listener(null);
                });
                return () => { unsubscribe(); void accountChanges.dispose(); };
            },
            onRefreshError() { logger.warn('[PLUGIN RUNTIME] Telemetry assignments could not be refreshed'); },
        }) : null;
    if (!accountExecution && sessionCredentials && notificationAccountId) {
        // The observer's admitted Account/Home already owns this push feed. Domain and Environment
        // writes by any entitled client invalidate its current fact without another probe or timer.
        const accountChanges = acquireRequesterAccountEncryptionCurrentness({ accountId: notificationAccountId,
            token: sessionCredentials.token, serverBaseUrl: notificationServerHttpBaseUrl });
        const unsubscribe = accountChanges.subscribeEnvironmentAccess(change => {
            if (change.kind === 'changes') {
                for (const environmentId of change.environmentIds) currentDomainEdgeObservation.withdraw(environmentId);
            } else currentDomainEdgeObservation.reconcile(() => false);
        });
        consumerAssembly.allRetirementSignal.addEventListener('abort', () => {
            unsubscribe();
            void accountChanges.dispose();
        }, { once: true });
    }
    // Reuse the runtime's captured Account scope for finite health transports.
    const readHealthCheckCredentials = async () => {
        const current = await readSessionCredentials();
        return current && sessionCredentials && readAccountIdFromToken(current.token)
            && readAccountIdFromToken(current.token) === readAccountIdFromToken(sessionCredentials.token)
            ? current : null;
    };
    /** A saved check of another person reads with that person's own admitted sign-in, or not at all. */
    const readHealthCheckCredentialsFor = async (requester?: Parameters<typeof readRequesterAccountActionContext>[0]) =>
        requester ? readRequesterAccountActionContext(requester)?.credentials ?? null : readHealthCheckCredentials();
    const heartbeatClient = createPluginWebhookHeartbeatClient({
        readCredentials: readHealthCheckCredentials,
        serverHttpBaseUrl: notificationServerHttpBaseUrl,
    });
    const postAutomationReplyReceipt = !accountExecution && sessionCredentials
        ? createPluginWebhookDaemonPost(sessionCredentials, notificationServerHttpBaseUrl)
        : null;
    const resolveHealthCheckSourceOwner = () => {
        const caller = resolveCurrentPluginMaterializationRef(HEALTH_CHECK_BUILTIN_PLUGIN_ID_V1);
        const occurrenceId = readCurrentPluginOccurrenceId(HEALTH_CHECK_BUILTIN_PLUGIN_ID_V1);
        return caller && occurrenceId ? { caller, occurrenceId } : null;
    };
    const installedHostEventAccount = readDaemonManagedServiceRequester();
    invocationServiceOwners = createProductionPluginInvocationServiceOwners({
        ...(installedHostEventAccount ? { installedHostEventAccount } : {}),
        connectedAccountDiagnosticLocation: {
            homeId: params?.accountExecution?.serverIdentityId ?? sessionCredentialsHomeServerIdentityId ?? undefined,
            machineId: pluginActionMachineId ?? undefined,
        },
        ...(deploymentTelemetry ? { deploymentTelemetry } : {}),
        ...(postAutomationReplyReceipt ? { reportAutomationReplyDelivered: {
            bind: signal => async input => {
                const body = PluginWebhookAutomationReplyReceiptRequestV1Schema.parse({ v: 1, ...input });
                await postAutomationReplyReceipt(PLUGIN_WEBHOOK_AUTOMATION_REPLY_RECEIPT_PATH_V1, body, signal);
            },
        } } : {}),
        readSecretSources: () => resolvedRuntimeRegistryOwner?.secretSources,
        resolveRetirementSignal: pluginId => resolveRuntimeConsumerLifecycle(pluginId).retirementSignal,
        ...(!params?.accountExecution ? { healthChecks: createSavedHealthChecksHost({
            serverId: sessionCredentialsServerId,
            homeServerIdentityId: sessionCredentialsHomeServerIdentityId ?? await resolveServerProfileHomeIdentityId(sessionCredentialsServerId),
            sourceAccountId: notificationAccountId,
            resolveAdoptedDefinitionSet: resolveAutomationEventAdoptedDefinitionSet,
            readKinds: () => (authoritativeContributes.healthCheckKinds ?? []).map(entry => ({
                pluginId: entry.pluginId, ...entry.definition,
            })),
            resolveSourceOwner: resolveHealthCheckSourceOwner,
            readSavedSource: sourceInstanceId => automationAssembly.readHealthAlertSource(sourceInstanceId),
            async readEnvironmentSavedResults(request, seed, signal) {
                const credentials = await readHealthCheckCredentials();
                const owner = resolveHealthCheckSourceOwner();
                if (!credentials || !owner) throw new PluginError({ code: 'target_unavailable', retryable: true });
                // This is the observer's private checkpoint port. The requester and its signed admission
                // remain bound to the enclosing Action, and only the closed member projection can leave.
                const storage = accountStorageHost.bind({ pluginId: owner.caller.pluginId, occurrenceId: owner.occurrenceId, signal,
                    isOccurrenceCurrent: () => seed.isOccurrenceCurrent() && isCurrentPluginOccurrence(owner.caller.pluginId, owner.occurrenceId) });
                if (!storage) throw new PluginError({ code: 'target_unavailable', retryable: true });
                const readDefinitions = createCliSavedEnvironmentHealthCheckDefinitionsReader({ credentials,
                    serverHttpBaseUrl: notificationServerHttpBaseUrl, signal });
                const definitions = await readDefinitions(request);
                if (definitions.length !== request.triggerIds.length) throw new PluginError({ code: 'source_changed', retryable: true });
                return readSavedEnvironmentHealthResults(storage.kv, { environmentId: request.environmentId, definitions }, signal);
            },
            async onDomainRemoved(request) {
                const credentials = await readHealthCheckCredentialsFor(request.requester);
                if (!credentials || readAccountIdFromToken(credentials.token) !== request.accountId) return false;
                return closeRemovedEnvironmentNoticesForHost({ credentials, serverId: request.serverId,
                    serverHttpBaseUrl: request.requester?.requesterHttpProjection?.serverHttpBaseUrl ?? notificationServerHttpBaseUrl },
                request.environmentId, request.signal, request.domainId);
            },
            readCollectorTelemetry: async request => {
                const credentials = await readHealthCheckCredentialsFor(request.requester);
                if (!credentials || readAccountIdFromToken(credentials.token) !== request.accountId) {
                    return { ok: false as const, errorCode: 'admission_unavailable', error: 'The saved check Account is unavailable.' };
                }
                const { dispatchOriginalAccountAction } = await import('@/api/externalActionExecutionAuthorization');
                return dispatchOriginalAccountAction({ actionId: ACTION_INVOKE_ACTION_ID_V1, input: request.invocation,
                    target: { kind: 'machine', machineId: request.machineId }, credentials, requestId: request.requestId,
                    serverIdentityId: request.serverId, serverHttpBaseUrl: notificationServerHttpBaseUrl,
                    signal: request.signal, authority: 'account_automation',
                    invocation: { caller: { kind: 'host' }, surface: 'cli', authority: 'account_automation' } });
            },
            readAccountSettings: async signal => {
                signal.throwIfAborted();
                const credentials = await readHealthCheckCredentials();
                if (!credentials) throw new PluginError({ code: 'account_settings_unavailable', message: 'Account settings are unavailable' });
                const accountId = readAccountIdFromToken(credentials.token);
                if (!accountId) throw new PluginError({ code: 'account_settings_unavailable', message: 'Account settings are unavailable' });
                const settings = await runWithServerHttpBaseUrl(notificationServerHttpBaseUrl, () => resolveAvailableAccountSettings({
                    credentials, publication: 'invocation', signal,
                }));
                if (!settings) {
                    throw new PluginError({ code: 'account_settings_unavailable', message: 'Account settings are unavailable' });
                }
                return { accountId, settings };
            },
            enrollHeartbeat: heartbeatClient.enroll,
            readHeartbeatReceipt: heartbeatClient.read,
            manageHeartbeat: heartbeatClient.manage,
            onDomainResult: value => currentDomainEdgeObservation.publish(value),
            onServiceResult: value => publishSavedServiceHealthResult(projectManagedServicesOwner, value),
            openDomainArtifacts: async (artifactIds, signal, requester) => {
                if (artifactIds.length === 0) return [];
                const current = await readHealthCheckCredentialsFor(requester);
                if (!current) return artifactIds.map(() => ({ status: 'fulfilled' as const, value: null }));
                const settled = await runWithServerHttpBaseUrl(notificationServerHttpBaseUrl,
                    () => createCredentialedAccountArtifactStore(current).readArtifactContents(artifactIds, { signal }));
                return settled.map(result => result.status === 'rejected' ? result : {
                    status: 'fulfilled' as const,
                    value: result.value && typeof result.value.body === 'string'
                        ? { artifactId: result.value.artifactId, header: result.value.header,
                            body: result.value.body, revision: result.value.revision }
                        : null,
                });
            },
            readObserver: () => {
                const machineId = params?.resolveCurrentMachineId?.();
                const identity = readInstallationIdentityIfExistsSync();
                return machineId && identity ? { machineId, installationId: identity.installationId } : null;
            },
        }) } : {}),
        ...(!params?.accountExecution ? {
            demandBackgroundService: (target) => activatedRegistry.demandBackgroundService(target),
        } : {}),
        ...(params?.stableEventsBroker
            ? { eventsBroker: params.stableEventsBroker }
            : {}),
        ...(accountSettingsRecordAdapter
            ? { accountSettingsRecordAdapter }
            : {}),
        ...(accountCredentialAuthority ? { accountCredentialAuthority } : {}),
        ...(pluginActionsHostExecutor ? { actionExecutor: {
            ...pluginActionsHostExecutor,
            async readLocalObservationAccount() {
                const credentials = await readSessionCredentials();
                if (!credentials || !sessionCredentials || !sameAccountSignIn(credentials.token, sessionCredentials.token)
                    || (!accountExecution && configuration.activeServerId !== sessionCredentialsServerId)) return null;
                return { token: credentials.token, serverUrl: notificationServerHttpBaseUrl, serverId: sessionCredentialsServerId };
            },
        } } : {}),
        resolveCurrentPluginMaterializationRef,
        ...(params?.resolveCurrentMachineExecutionOriginContext ? { resolveCurrentPluginExecutionOrigin } : {}),
        invokeContributedAction,
        ...((params?.targetedContributions ?? accountTargetedContributions)
            ? { targetedContributions: params?.targetedContributions ?? accountTargetedContributions }
            : {}),
        ...(composerContent ? { composerContent } : {}),
        resolveFilesystemRoots: resolveDaemonPluginFileSystemRoots,
        ...(params?.recordRuntimeLimitMeasurement
            ? { recordRuntimeLimitMeasurement: params.recordRuntimeLimitMeasurement }
            : {}),
        ...(params?.connectedAccounts ? { connectedAccounts: params.connectedAccounts } : {}),
        ...(params?.providers ? { providers: params.providers } : {}),
        managedServiceCredentialFiles,
        ...(sessionCredentials ? {
            sessions: {
                bind(seed, binding, interactions, filesystemRoots) {
                    if (!seed.occurrenceId || !seed.sourceCustody) {
                        return createUnavailablePluginServices().sessions;
                    }
                    const occurrenceId = seed.occurrenceId;
                    const sourceCustody = seed.sourceCustody;
                    // Session reads use the admitted requester's custody. Only work for this
                    // runtime's own Account may borrow its ambient credential (same owner as
                    // the contributed Session read set); another person's root reads nothing.
                    const { carried, authorization: requesterAuthorization } = readPluginInvocationRequester(
                        seed.approvalContext, seed.externalActionContext?.externalActionExecutionAuthorization,
                    );
                    const requester = carried ?? seed.requesterAccount;
                    // An API-token root has no Account credential: it reads its exact Session through its own signed projection.
                    const tokenReads = requester ? null : createPluginTokenSessionReadPorts(requesterAuthorization, seed.signal);
                    const requesterCredentials = requester?.credentials;
                    const ambientAuthority = { ...seed.approvalContext,
                        ...(seed.approvalContext?.externalActionExecutionAuthorization
                            || !seed.externalActionContext?.externalActionExecutionAuthorization ? {}
                            : { externalActionExecutionAuthorization: seed.externalActionContext.externalActionExecutionAuthorization }),
                        signal: seed.signal };
                    const isOwnRuntimeAccountWork = async () => {
                        if (seed.requireAdmittedSessionInventoryRequester && !seed.requesterAccount?.credentials) return false;
                        const installedAccountId = readAccountIdFromToken(sessionCredentials.token);
                        if (seed.requireAdmittedSessionInventoryRequester) {
                            return seed.admittedRequesterAccountId === installedAccountId
                                && await canUseLocalRuntimeAccount(ambientAuthority, installedAccountId, sessionCredentialsServerId);
                        }
                        return Boolean(scopedActionRuntime || params?.accountExecution)
                            || await canUseLocalRuntimeAccount(ambientAuthority, installedAccountId, sessionCredentialsServerId);
                    };
                    const readInventoryCredentials = requester
                        ? async () => await requester.isCurrent(seed.signal) ? requester.credentials : null
                        : tokenReads ? tokenReads.readCredentials!
                        : async () => await isOwnRuntimeAccountWork() ? await readSessionCredentials() : null;
                    return createPluginSessionsInventory({
                        materializeAttachment: async (input) => {
                            // The local transfer carries no requester; only this runtime's own
                            // Account may stage files into a Session workspace through it.
                            if (!await isOwnRuntimeAccountWork()) throw new PluginError({
                                code: 'plugin_sessions_not_authenticated',
                                message: 'Session inventory authentication is unavailable',
                            });
                            const rpc = params?.resolveComposerMediaStageTransferRpcHandler?.();
                            if (!rpc) throw new PluginError({
                                code: 'plugin_session_attachment_unavailable',
                                message: 'The local Session attachment transfer owner is unavailable',
                                retryable: true,
                            });
                            return await materializePluginSessionAttachment({ ...input, rpc });
                        },
                        executeMessageAction: async ({ sessionId, request, signal }) => (
                            await executePluginSessionMessageAction({
                                execute: async (actionId, input, context) => (
                                    await pluginActionsHostExecutor!.execute(actionId, input, context)
                                ),
                                pluginId: seed.plugin.id,
                                contributionLocalId: seed.contribution.id,
                                occurrenceId,
                                sourceCustody,
                                admittedAuthority: ambientAuthority,
                                ...(seed.initiatingActionCaller ? { initiatingActionCaller: seed.initiatingActionCaller } : {}),
                                ...(seed.resolveCurrentPluginMaterializationRef
                                    ? {
                                        resolveCallerMaterialization:
                                            seed.resolveCurrentPluginMaterializationRef,
                                    }
                                    : {}),
                                sessionId,
                                request,
                                signal,
                            })
                        ),
                        credentials: requesterCredentials ?? sessionCredentials,
                        signal: seed.signal,
                        readCredentials: readInventoryCredentials,
                        ...(tokenReads ? { fetchById: tokenReads.fetchById, fetchPage: tokenReads.fetchPage, fetchByIds: tokenReads.fetchByIds,
                            readAccountEncryptionCurrentness: tokenReads.readAccountEncryptionCurrentness } : {}),
                        serverUrl: requester?.serverHttpBaseUrl ?? tokenReads?.serverUrl ?? notificationServerUrl,
                        ...(resolveServerFeaturesSnapshot ? { resolveServerFeaturesSnapshot } : {}),
                        currentSessionId: seed.session?.id ?? null,
                        sessionScopes: binding.sessionScopes ?? Object.freeze([]),
                        isCurrent: seed.isOccurrenceCurrent,
                        external: bindCurrentGlobalExternalSessionsForPublicCaller({
                            pluginId: seed.plugin.id,
                            contribution: seed.contribution,
                            surface: seed.surface,
                            signal: seed.signal,
                            isOccurrenceCurrent:
                                seed.isOccurrenceCurrent,
                            ...(seed.session?.id
                                ? { sessionId: seed.session.id }
                                : {}),
                        }),
                        createHandleCapabilities: ({ sessionId, readSummary }) => (
                            createPluginSessionHandleCapabilitiesFactory({
                                credentials: requesterCredentials ?? sessionCredentials,
                                readCredentials: readInventoryCredentials,
                                caller: {
                                    pluginId: seed.plugin.id,
                                    contributionId: seed.contribution.id,
                                    sourceCustody,
                                    runtimeId: seed.contribution.qualifiedId,
                                },
                                signal: seed.signal,
                                isCurrent: seed.isOccurrenceCurrent,
                                readAgentId: async (_boundSessionId, signal) => (
                                    (await readSummary({ signal })).agentId ?? null
                                ),
                                resolveLiveCapabilities: (boundSessionId) => {
                                    const live = resolveCurrentSessionCapabilityBinding(boundSessionId);
                                    return live
                                        ? projectOrdinaryPluginSessionLiveCapabilities({
                                            live,
                                            interactions,
                                        })
                                        : null;
                                },
                            })(sessionId)
                        ),
                    });
                },
            },
        } : {}),
        async isOccurrenceCurrent(action) {
            return isPluginConsumerCurrent(action.pluginId)
                && action.occurrenceId === readCurrentPluginOccurrenceId(action.pluginId)
                && activatedRegistry.activatedPluginIds.has(action.pluginId);
        },
        storagePaths: pluginStorePaths,
        daemonDatabase: { bind: input => resolveDaemonDatabaseBinding(input.pluginId).bind(input) },
        accountStorage: accountStorageHost,
        settingsDeclarations: [
            ...(authoritativeContributes.settings ?? []),
            ...resolveNotificationChannelSettingsContributions(
                authoritativeContributes.notificationChannels ?? [],
            ),
        ].flatMap((entry) => (
            entry.pluginId
                ? [Object.freeze({ pluginId: entry.pluginId, contribution: entry.definition })]
                : []
        )),
        onPluginSettingsUnavailable({ pluginId, error }) {
            logger.warn('[PLUGIN RUNTIME] Settings group excluded: its declaration is invalid', {
                pluginId,
                reason: projectPluginFailureText(
                    error instanceof Error ? error : new Error(String(error)),
                ),
            });
        },
        secretDeclarations: collectDeclaredPluginSecrets(
            authoritativeContributes.activationTargets,
            {
                onSecretDeclarationRefused({ pluginId, secretId }) {
                    logger.warn('[PLUGIN RUNTIME] Declared secret is unavailable: contradictory custody declarations', {
                        pluginId,
                        secretId,
                    });
                },
            },
        ),
        eventDeclarationsByPluginId: activatedRegistry.eventDeclarationsByPluginId,
        // Activation is live after serving startup; retain the canonical
        // membership reader, not the getter's cold-start Set projection.
        activePluginIds: { has: pluginId => activatedRegistry.activatedPluginIds.has(pluginId) },
        notifications: {
            categories: authoritativeContributes.notifications ?? Object.freeze([]),
            channels: authoritativeContributes.notificationChannels ?? Object.freeze([]),
            readFailedActivationPluginIds: () => activatedRegistry.failedActivationPluginIds,
            readOtherRequesterId: readOtherNotificationRequesterId,
            async readAttentionPolicy(seed, signal) {
                if (scopedActionRuntime) return undefined;
                if (!readOtherNotificationRequesterId(seed)) return getActiveAccountSettingsSnapshot()?.settings.attentionDeliveryPolicyV1;
                const requester = seed.requesterAccount;
                const code = 'requester_account_material_unavailable';
                try { await requester?.prepareSettings?.(signal); }
                catch (error) {
                    signal.throwIfAborted();
                    throw new PluginError({ code: parseActionExecuteFailure(error)?.errorCode ?? code, message: 'The notification settings of the person who asked are unavailable here' });
                }
                const snapshot = requester?.readSnapshot();
                if (!snapshot) throw new PluginError({ code, message: 'The sign-in of the person who asked is unavailable here' });
                return snapshot.settings.attentionDeliveryPolicyV1;
            },
            ...(!scopedActionRuntime && sessionCredentials ? {
                sendNative: createPluginNativeNotificationDelivery({ credentials: sessionCredentials,
                    readOtherRequester: readOtherNotificationRequester,
                    readCredentials: readSessionCredentials, serverUrl: notificationServerUrl,
                    serverHttpBaseUrl: notificationServerHttpBaseUrl,
                    serverId: params?.accountExecution?.serverId ?? sessionCredentialsServerId,
                    isCurrent: async () => params?.accountExecution
                        ? await params.accountExecution.isCredentialCurrent?.() !== false && params.accountExecution.isCurrent()
                        : configuration.activeServerId === sessionCredentialsServerId && configuration.serverUrl === notificationServerUrl,
                    ...(resolveServerFeaturesSnapshot ? { resolveServerFeaturesSnapshot } : {}),
                }),
            } : {}),
            async resolveNoticeArtifacts(seed) {
                // Restricted Session credentials do not gain private Account
                // Artifact authority through a plugin notification.
                if (scopedActionRuntime || !sessionCredentials) return null;
                const requester = readOtherNotificationRequester(seed);
                if (!requester && readOtherNotificationRequesterId(seed)) return null;
                const readCredentials = async () => !requester ? await readSessionCredentials()
                    : await requester.isCurrent(seed.signal) ? requester.credentials : null;
                const accountId = readAccountIdFromToken((requester?.credentials ?? sessionCredentials).token);
                const current = await readCredentials();
                if (!accountId || !current || readAccountIdFromToken(current.token) !== accountId) return null;
                const store = createCredentialedAccountArtifactStore(current);
                return { accountId, store: { writeNotice: async input => {
                    if (input.page && !authoritativeContributes.uiViewsV2?.some(page => page.pluginId === seed.plugin.id
                        && page.definition.container === 'appPage' && page.definition.id === input.page!.pageId)) {
                        throw new PluginError({ code: 'plugin_notification_page_undeclared', message: 'Notification page is not declared by this plugin' });
                    }
                    return await store.writeNotice({ ...input, beforeWrite: async () => {
                        const active = await readCredentials();
                        if (!active || readAccountIdFromToken(active.token) !== accountId) {
                            throw new PluginError({ code: 'plugin_notification_account_retired', message: 'Notification Account custody is no longer current' });
                        }
                        await input.beforeWrite?.();
                    } });
                } } };
            },
            preferencePolicy: {
                read(preference) {
                    if (scopedActionRuntime) {
                        return Object.freeze({
                            enabled: true,
                            revision: 'unavailable',
                        });
                    }
                    const isForOther = readOtherNotificationRequesterId(preference) !== null;
                    const snapshot = isForOther ? preference.requesterAccount?.readSnapshot() ?? null : getActiveAccountSettingsSnapshot();
                    // Somebody else's work never answers with the owner's choices.
                    if (isForOther && !snapshot) return Object.freeze({ enabled: false, revision: 'unavailable' });
                    const enabled = preference.channelKind === 'plugin'
                        ? true
                        : resolveAttentionDeliveryPolicyDecision({
                            policy: snapshot?.settings.attentionDeliveryPolicyV1,
                            event: preference.eventIds[0] ?? preference.categoryId,
                            channel: preference.channelKind,
                            now: new Date(),
                        }).delivery !== 'suppress';
                    return Object.freeze({
                        enabled,
                        revision: snapshot
                            ? `${snapshot.scopeKey ?? snapshot.source}:${snapshot.settingsVersion}`
                            : 'unavailable',
                    });
                },
                watch(preference) {
                    // The settings watched here are this computer's own Account's.
                    if (scopedActionRuntime || readOtherNotificationRequesterId(preference)) {
                        return Object.freeze({ dispose: () => {} });
                    }
                    const unsubscribe = subscribeActiveAccountSettingsKeys({ settings: ['attentionDeliveryPolicyV1'] }, () => {
                        preference.listener();
                    });
                    return Object.freeze({ dispose: unsubscribe });
                },
            },
            async activateChannel(ref) {
                await activateContributionsOnDemand([{
                    pluginId: ref.pluginId,
                    family: 'notificationChannels',
                    localId: ref.localId,
                }]);
            },
            readChannel(ref, callerSeed) {
                const entry = [...activatedRegistry.targetRegistrations].reverse().find((candidate) => (
                    candidate.pluginId === ref.pluginId
                    && isCurrentPluginOccurrence(candidate.pluginId, candidate.occurrenceId)
                    && candidate.registration.family === 'notificationChannels'
                    && candidate.registration.localId === ref.localId
                ));
                if (!entry || entry.registration.family !== 'notificationChannels') return null;
                const sender = entry.registration.value;
                const pluginVersion = [...activatedRegistry.targetActivationFacts].reverse().find((fact) => (
                    fact.pluginId === ref.pluginId
                    && fact.status === 'active'
                ))?.pluginVersion;
                if (!pluginVersion) return null;
                const channelTarget = authoritativeContributes.activationTargets.find((target) => (
                    target.pluginId === ref.pluginId
                    && target.manifest.contributes.notificationChannels?.some((channel) => (
                        channel.id === ref.localId
                    )) === true
                ));
                if (!channelTarget) return null;
                const isChannelLocallyCurrent = (): boolean => (
                    isCurrentPluginOccurrence(ref.pluginId, entry.occurrenceId)
                    && (callerSeed === undefined || callerSeed.isOccurrenceCurrent())
                    && activatedRegistry.targetRegistrations.includes(entry)
                );
                const channelHostAccessRequests = resolveManifestHostAccessRequests({
                    manifest: channelTarget.manifest,
                    pluginId: ref.pluginId,
                    contribution: {
                        family: 'notificationChannels',
                        localId: ref.localId,
                    },
                });
                return Object.freeze({
                    occurrenceId: entry.occurrenceId,
                    retirementSignal: resolveRuntimeConsumerLifecycle(ref.pluginId).retirementSignal,
                    isCurrent: isChannelLocallyCurrent,
                    async send(request, signal, actionContext?: RpcActionExecutorContext, notifiedAccount?: SavedSecretOperationContextV1) {
                        const lifetime = createPluginInvocationLifetime(
                            composePluginConsumerSignal(ref.pluginId, signal),
                        );
                        const immutableGenerationId = immutableGenerationIdsByPluginId.get(ref.pluginId);
                        const sourceCustody = readCurrentPluginSourceCustody(ref.pluginId);
                        const approvalContext = actionContext ?? callerSeed?.approvalContext;
                        // The Account whose push and webhook addresses the host read is also the one this channel answers to.
                        const notifiedPerson = readOtherNotificationRequester({ requesterAccount: notifiedAccount });
                        const { requesterAccount, requesterSavedSecretCustodyWithheld } = (notifiedPerson
                            ? { requesterAccount: notifiedPerson, requesterSavedSecretCustodyWithheld: undefined }
                            : actionContext ? resolvePluginInvocationSecretCustody(actionContext)
                            : callerSeed) ?? {};
                        const initiatingActionCaller = actionContext?.actionCaller ?? callerSeed?.initiatingActionCaller;
                        const channelSeed = Object.freeze({
                            plugin: Object.freeze({ id: ref.pluginId, version: pluginVersion }),
                            contribution: Object.freeze({
                                id: ref.localId,
                                qualifiedId: `${ref.pluginId}/notificationChannels/${ref.localId}`,
                            }),
                            occurrenceId: entry.occurrenceId,
                            ...(sourceCustody ? { sourceCustody } : {}),
                            ...(approvalContext ? { approvalContext } : {}),
                            ...(requesterAccount ? { requesterAccount } : {}),
                            ...(requesterSavedSecretCustodyWithheld ? { requesterSavedSecretCustodyWithheld } : {}),
                            ...(initiatingActionCaller ? { initiatingActionCaller } : {}),
                            ...(callerSeed?.admittedRequesterAccountId === undefined ? {} : { admittedRequesterAccountId: callerSeed.admittedRequesterAccountId }),
                            ...(callerSeed?.externalActionContext ? { externalActionContext: callerSeed.externalActionContext } : {}),
                            correlationId: randomUUID(),
                            surface: callerSeed?.surface ?? 'background',
                            ...(callerSeed?.session ? { session: callerSeed.session } : {}),
                            ...(callerSeed?.currentSession
                                ? { currentSession: callerSeed.currentSession }
                                : {}),
                            signal: lifetime.signal,
                            redactionLifetimeSignal: lifetime.redactionLifetimeSignal,
                            isOccurrenceCurrent: isChannelLocallyCurrent,
                        });
                        const presentationOwner = channelSeed.session
                            && channelSeed.currentSession
                            && immutableGenerationId
                            ? createHostSessionPresentationOwner({
                                pluginId: channelSeed.plugin.id,
                                contributionId: channelSeed.contribution.id,
                                generationId: immutableGenerationId,
                                invocationId: channelSeed.correlationId,
                            })
                            : undefined;
                        try {
                            const hostPolicy = invocationServiceOwners.resolveInvocationHostPolicy({
                                pluginId: ref.pluginId,
                                occurrenceId: entry.occurrenceId,
                                qualifiedId: channelSeed.contribution.qualifiedId,
                            }, {
                                hostAccessRequests: channelHostAccessRequests,
                                surface: channelSeed.surface,
                                signal: channelSeed.signal,
                            });
                            const services = invocationServiceOwners.createServices(
                                channelSeed,
                                Object.freeze({
                                    ...hostPolicy.serviceBinding,
                                    accountStorageCurrentness: isChannelLocallyCurrent,
                                }),
                            );
                            const context: PluginInvocationContext = Object.freeze({
                                plugin: channelSeed.plugin,
                                contribution: channelSeed.contribution,
                                surface: channelSeed.surface,
                                invokedAtMs: lifetime.invokedAtMs,
                                ...(channelSeed.session ? { session: channelSeed.session } : {}),
                                signal: channelSeed.signal,
                                services,
                                ui: createPluginInvocationPresentation({
                                    currentSession: callerSeed?.session
                                        ? callerSeed.currentSession ?? null
                                        : null,
                                    signal: channelSeed.signal,
                                    isOccurrenceCurrent: channelSeed.isOccurrenceCurrent,
                                    ...(presentationOwner ? { presentationOwner } : {}),
                                }),
                            });
                            return await Reflect.apply(sender, undefined, [request, context]);
                        } finally {
                            lifetime.complete();
                        }
                    },
                });
            },
        },
        mcp: mcpHost,
        http: stableHttpHost,
        ...(resourcesOwner ? { resources: resourcesOwner } : {}),
        exec: {
            ...(params?.agentIsolation ? { agentIsolation: params.agentIsolation } : {}),
            readSpawnFailureLimits: params?.readSpawnFailureLimits,
            agentCli: agentCliService,
            systemToolsForPlugin(pluginId) {
                return systemToolServicesByPluginId.get(pluginId) ?? emptySystemToolService;
            },
            resolveExecutable: executableResolver,
            async resolvePath() {
                throw new PluginError({
                    code: 'plugin_exec_cwd_unavailable',
                    message: 'Plugin working-directory resolution requires an authorized filesystem owner',
                });
            },
        },
        managedServices: invocationManagedServicesOwner,
    });
    const runTrackedAutomationCatalogRefresh = (pluginIds?: readonly string[]): Promise<void> => {
        const previous = activeAutomationCatalogRefresh;
        const refreshPromise = (async () => {
            if (previous) await previous.catch(() => undefined);
            await automationAssembly.refreshSourceDefinitions(pluginIds);
        })();
        activeAutomationCatalogRefresh = refreshPromise;
        void refreshPromise.then(
            () => { if (activeAutomationCatalogRefresh === refreshPromise) activeAutomationCatalogRefresh = null; },
            () => { if (activeAutomationCatalogRefresh === refreshPromise) activeAutomationCatalogRefresh = null; },
        );
        return refreshPromise;
    };
    // Subscribe before service consumers: one host push dirties each shared
    // adopted catalog once, irrespective of its number of observers.
    const automationCatalogSubscription = invocationServiceOwners.stableEventsBroker.subscribeHost({
        target: { eventId: '@happier/automation/event-sources-invalidated', scope: { kind: 'account' } },
        async listener(event) {
            if (event.eventId !== '@happier/automation/event-sources-invalidated') return;
            if (event.payload.reason === 'reconnect') automationAssembly.resetWatcherBrokerOnReconnect();
            if (event.payload.definitionsChanged !== false) {
                const preserveCallerConflict = event.payload.reason !== 'reconnect'
                    && event.payload.pluginIds === undefined;
                if (!preserveCallerConflict) clearConfiguredEventDemandCallerConflicts(event.payload.pluginIds);
                invalidateObservedEmptyEventCatalog();
                automationAssembly.invalidateSourceDefinitions(event.payload.pluginIds, { preserveCallerConflict });
                await runTrackedAutomationCatalogRefresh(event.payload.pluginIds);
                await automationAssembly.replayMachinePresence(event.payload.pluginIds);
            }
            if (event.payload.machinePresenceOccurrences) await automationAssembly.admitMachinePresenceOccurrences(event.payload.machinePresenceOccurrences);
        },
        isCurrent: () => consumerAssembly.isOccurrenceCurrent(),
    });
    consumerAssembly.allRetirementSignal.addEventListener('abort', () => { void automationCatalogSubscription.dispose(); }, { once: true });
    // The installed Account's list names only its own checks; another person's results end through their own withdrawal.
    const reconcileHealthChecks = params?.accountExecution ? undefined : () => {
        currentDomainEdgeObservation.reconcile(entry => {
            if (entry.requesterAccountId !== undefined) return true;
            const batch = readAdoptedHealthCheckBatch({ resolveAdoptedDefinitionSet: resolveAutomationEventAdoptedDefinitionSet,
                caller: entry.caller, occurrenceId: entry.occurrenceId,
                sourceInstanceId: entry.sourceInstanceId, signal: consumerAssembly.allRetirementSignal });
            return batch.kind === 'available' && batch.source.subject.kind === 'environment'
                && batch.source.subject.environmentId === entry.environmentId
                && isDeepStrictEqual(batch.source.checks.find(check => check.checkId === entry.checkId), entry.check);
        });
        projectManagedServicesOwner.machineServiceRows.reconcileHealthResults(entry => {
            if (entry.requesterAccountId !== undefined) return true;
            const batch = readAdoptedHealthCheckBatch({ resolveAdoptedDefinitionSet: resolveAutomationEventAdoptedDefinitionSet,
                caller: entry.caller, occurrenceId: entry.occurrenceId,
                sourceInstanceId: entry.sourceInstanceId, signal: consumerAssembly.allRetirementSignal });
            return batch.kind === 'available' && isDeepStrictEqual(batch.source.subject, entry.subject)
                && isDeepStrictEqual(batch.source.checks.find(check => check.checkId === entry.check.checkId), entry.check);
        });
    };
    disposeInvocationServiceOwners = async () => {
        await automationCatalogSubscription.dispose();
        // A composite can own no new activation components. Its local services
        // may settle while a successor retains its peers, so only dispose local
        // consumers here. Explicit occurrence retirement still fences services.
        disposeConsumers();
        currentGlobalExternalSessions?.dispose();
        currentGlobalExternalSessions = null;
        currentGlobalExternalSessionsPublicationBasis = null;
        const results = await Promise.allSettled([
            automationAssembly.disposeMcpEventObserver(),
            invocationServiceOwners.dispose(),
            daemonManagedServicesOwner.dispose({
                preserveProjectServices: preserveProjectServicesOnRegistryRetirement,
                preserveSharedProviderServices: preserveProjectServicesOnRegistryRetirement,
            }),
            daemonDatabaseHost.close(),
        ]);
        const failures = results.flatMap((result) => (
            result.status === 'rejected' ? [result.reason] : []
        ));
        if (failures.length === 1) throw failures[0];
        if (failures.length > 1) {
            throw new AggregateError(
                failures,
                'Failed to dispose executable plugin invocation-service owners',
            );
        }
    };
    function resolveDeclaredInvocationServiceBinding(
        seed: PluginInvocationServicesSeed,
    ): PluginInvocationServiceBinding {
        const target = resolveExactActivationTarget(seed.plugin.id);
        const hostAccessRequests = target && resolveManifestHostAccessRequestsForQualifiedContribution({
            manifest: target.manifest,
            pluginId: seed.plugin.id,
            contribution: seed.contribution,
        });
        if (!hostAccessRequests) {
            throw new PluginError({
                code: 'plugin_contribution_unavailable',
                message: 'Plugin invocation declaration is unavailable',
            });
        }
        return invocationServiceOwners.resolveInvocationHostPolicy({
            pluginId: seed.plugin.id,
            occurrenceId: seed.occurrenceId,
            qualifiedId: seed.contribution.qualifiedId,
        }, {
            hostAccessRequests,
            surface: seed.surface,
            ...(seed.session ? { sessionId: seed.session.id } : {}),
            signal: seed.signal,
        }).serviceBinding;
    }
    const declaredEventSubscriptionBindings = new Map<string, Awaited<ReturnType<
        typeof invocationServiceOwners.bindDeclaredEventSubscriptions
    >>>();
    let configurationActivationObserver: Awaited<ReturnType<typeof observePluginConfigurationActivation>> | undefined;
    let configurationActivationStart: Promise<void> | undefined;
    let declaredEventSubscriptionsPublished = false;
    const isSameServingPluginOccurrence = (serving: ResolvedExecutablePluginRuntimeRegistry, pluginId: string): boolean => {
        const occurrence = candidateOccurrenceIdsByPluginId.get(pluginId);
        const custody = admittedPluginSourceCustodiesByPluginId.get(pluginId);
        if (!occurrence || !custody || serving.readPluginOccurrenceId(pluginId) !== occurrence) return false;
        const servingCustody = serving.readPluginSourceCustody?.(pluginId);
        return !!servingCustody && pluginSourceCustodyEqual(custody, servingCustody);
    };
    const publishDeclaredEventSubscriptions: NonNullable<ResolvedExecutablePluginRuntimeRegistry['publishDeclaredEventSubscriptions']> =
        (serving, changedPluginIds = []) => {
            if (!consumerAssembly.isOccurrenceCurrent()) return;
            const previousBindings = serving?.declaredEventSubscriptionBindings;
            if (serving && previousBindings?.size && previousBindings !== declaredEventSubscriptionBindings) {
                const changed = new Set(changedPluginIds);
                for (const [key, binding] of declaredEventSubscriptionBindings) {
                    const previous = previousBindings.get(key);
                    if (previous) binding.retainDeliveryQueuesFrom(previous, pluginId =>
                        !changed.has(pluginId) && isSameServingPluginOccurrence(serving, pluginId));
                }
            }
            declaredEventSubscriptionsPublished = true;
            // No current route admitted these remaining queues. Cancel them
            // at publication even when another caller still leases the old registry.
            if (previousBindings && previousBindings !== declaredEventSubscriptionBindings) {
                for (const previous of previousBindings.values()) previous.cancelDeliveryQueues();
            }
        };
    /**
     * Hand declared event delivery to the successor synchronously at
     * publication, while retiring mounted UI watches only for occurrences that
     * were actually replaced. A parked `watch.next` poll holds a registry lease,
     * so a changed occurrence must still receive its terminal result immediately;
     * an unchanged peer remains bound to the stable watch owner across reloads.
     */
    const retireLiveSubscriptionConsumers = (pluginIds?: readonly string[]): void => {
        // Declared handlers are handed from the predecessor registry to the
        // successor at this same synchronous publication boundary. Mounted UI
        // watches instead stay with their exact occurrence and therefore retire
        // only when that owning plugin changed.
        declaredEventSubscriptionsPublished = false;
        configurationActivationObserver?.dispose();
        if (pluginIds) uiResourceWatches?.retirePlugins(pluginIds);
        else uiResourceWatches?.retire();
    };
    const eventDemandPluginIds = new Set(activationTargets.filter(shouldActivateTargetOnEventDemand)
        .map(target => target.pluginId));
    type EventSubscriptionBindingCandidate = Readonly<{
        registration: DeclaredEventSubscriptionRegistration;
        isCurrent(): boolean;
    }>;
    function* readEventSubscriptionBindingCandidates(includeDormant: boolean): Iterable<EventSubscriptionBindingCandidate> {
        for (const entry of activatedRegistry.targetRegistrations) {
            if (entry.registration.family !== 'events' || !activatedRegistry.activatedPluginIds.has(entry.pluginId)) continue;
            const registration = entry.registration;
            const pluginVersion = [...activatedRegistry.targetActivationFacts].reverse().find(fact => (
                fact.pluginId === entry.pluginId && fact.status === 'active'
            ))?.pluginVersion;
            if (!pluginVersion) {
                throw new Error(`Active event subscription '${entry.pluginId}/${registration.localId}' has no activation identity`);
            }
            const handler: DeclaredEventHandler = (payload, context) =>
                Reflect.apply(registration.value, undefined, [payload, context]);
            yield {
                registration: {
                    pluginId: entry.pluginId,
                    pluginVersion,
                    occurrenceId: entry.occurrenceId,
                    localId: registration.localId,
                    ...(eventDemandPluginIds.has(entry.pluginId) ? {
                        prepareHandler: () => {
                            const pending = activatedRegistry.pendingPluginActivations.get(entry.pluginId);
                            return pending ? pending.result.then(() => handler) : handler;
                        },
                    } : { handler }),
                },
                isCurrent: () => isPluginConsumerCurrent(entry.pluginId)
                    && activatedRegistry.targetRegistrations.includes(entry)
                    && activatedRegistry.activatedPluginIds.has(entry.pluginId),
            };
        }
        if (!includeDormant) return;
        for (const target of activationTargets) {
            const { pluginId, manifest } = target;
            const occurrenceId = candidateOccurrenceIdsByPluginId.get(pluginId);
            if (!occurrenceId || !eventDemandPluginIds.has(pluginId)
                || activatedRegistry.activatedPluginIds.has(pluginId) || activatedRegistry.failedActivationPluginIds.has(pluginId)) continue;
            const isCurrent = () => isPluginConsumerCurrent(pluginId)
                && candidateOccurrenceIdsByPluginId.get(pluginId) === occurrenceId
                && !activatedRegistry.failedActivationPluginIds.has(pluginId);
            for (const right of deriveActivationTargetRegistrationRights(target)) {
                const { localId } = right;
                let readyHandler: DeclaredEventHandler | undefined;
                const prepare = async (signal: AbortSignal) => {
                    // The activation owner commits registrations before its serving consumers finish preparing.
                    const pending = activatedRegistry.pendingPluginActivations.get(pluginId);
                    if (pending) {
                        await pending.result;
                    } else if (!activatedRegistry.activatedPluginIds.has(pluginId)) {
                        await activateContributionsOnDemand([{ pluginId, family: 'events', localId }]);
                    }
                    if (signal.aborted || !isCurrent() || !isCurrentPluginOccurrence(pluginId, occurrenceId)
                        || !activatedRegistry.activatedPluginIds.has(pluginId)) return null;
                    const entry = activatedRegistry.targetRegistrations.find(candidate => candidate.pluginId === pluginId
                        && candidate.occurrenceId === occurrenceId && candidate.registration.family === 'events'
                        && candidate.registration.localId === localId);
                    if (entry?.registration.family !== 'events') return null;
                    const { value } = entry.registration;
                    readyHandler = (payload, context) => Reflect.apply(value, undefined, [payload, context]);
                    return readyHandler;
                };
                yield {
                    registration: {
                        pluginId, pluginVersion: manifest.version, occurrenceId, localId,
                        prepareHandler: signal => readyHandler ?? prepare(signal),
                    },
                    isCurrent,
                };
            }
        }
    }
    async function refreshDeclaredEventSubscriptionBindings(includeDormant = false): Promise<boolean> {
        let activationChanged = false;
        for (const { registration, isCurrent } of readEventSubscriptionBindingCandidates(includeDormant)) {
            const { pluginId, occurrenceId, localId } = registration;
            const key = `${pluginId}\u0000${occurrenceId}\u0000${localId}`;
            if (declaredEventSubscriptionBindings.has(key) || !isCurrent()) continue;
            try {
                const binding = invocationServiceOwners.bindDeclaredEventSubscriptions({
                    registrations: [registration],
                    isOccurrenceCurrent: isCurrent,
                    isEffectCapable: () =>
                        declaredEventSubscriptionsPublished,
                    createContext(contextInput) {
                        const lifetime = createPluginInvocationLifetime(
                            composePluginConsumerSignal(pluginId, contextInput.signal),
                        );
                        const sourceCustody = readCurrentPluginSourceCustody(contextInput.pluginId);
                        const seed = Object.freeze({
                            plugin: Object.freeze({ id: contextInput.pluginId, version: contextInput.pluginVersion }),
                            contribution: Object.freeze({
                                id: contextInput.localId,
                                qualifiedId: `${contextInput.pluginId}/events/${contextInput.localId}`,
                            }),
                            occurrenceId: contextInput.occurrenceId,
                            ...(sourceCustody ? { sourceCustody } : {}),
                            ...(contextInput.hostEventAccountAudience ? { hostEventAccountAudience: contextInput.hostEventAccountAudience } : {}),
                            correlationId: randomUUID(),
                            surface: 'cli' as const,
                            ...(contextInput.sessionId
                                ? {
                                    session: Object.freeze({
                                        id: contextInput.sessionId,
                                    }),
                                }
                                : {}),
                            signal: lifetime.signal,
                            redactionLifetimeSignal: lifetime.redactionLifetimeSignal,
                            isOccurrenceCurrent: () => (
                                !contextInput.signal.aborted
                                && declaredEventSubscriptionsPublished
                                && isCurrent()
                                && isCurrentPluginOccurrence(pluginId, occurrenceId)
                                && activatedRegistry.activatedPluginIds.has(pluginId)
                            ),
                        });
                        try {
                            const serviceBinding = resolveDeclaredInvocationServiceBinding(seed);
                            const services = invocationServiceOwners.createServices(seed, serviceBinding);
                            return Object.freeze({
                                context: Object.freeze({
                                    plugin: seed.plugin,
                                    contribution: seed.contribution,
                                    surface: seed.surface,
                                    invokedAtMs: lifetime.invokedAtMs,
                                    ...(seed.session
                                        ? { session: seed.session }
                                        : {}),
                                    signal: seed.signal,
                                    services,
                                    ui: createPluginInvocationPresentation({
                                        currentSession: null,
                                        signal: seed.signal,
                                        isOccurrenceCurrent: seed.isOccurrenceCurrent,
                                    }),
                                }),
                                complete: () => lifetime.complete(),
                            });
                        } catch (error) {
                            lifetime.complete();
                            throw error;
                        }
                    },
                });
                declaredEventSubscriptionBindings.set(key, binding);
            } catch (error) {
                // Failed required bindings retire the subscriber through the
                // same consumer fence as other terminal activation failures.
                await recordPluginActivationFailure(pluginId, projectPluginFailureText(error));
                activationChanged = true;
                const pluginKey = `${pluginId}\u0000`;
                for (const [bindingKey, binding] of declaredEventSubscriptionBindings) {
                    if (!bindingKey.startsWith(pluginKey)) continue;
                    declaredEventSubscriptionBindings.delete(bindingKey);
                    await binding.dispose();
                }
            }
        }
        return activationChanged;
    }
    const resolveCurrentFinalPolicyRuntime = (
        pluginId: string,
    ): PluginFinalPolicyCurrentRuntime | null => {
        const activationTarget = resolveExactActivationTarget(pluginId);
        const declaration = authoritativeContributes.pluginDeclarations?.find((candidate) => candidate.pluginId === pluginId);
        const clientOnlyDeclaration = !activationTarget && declaration
            && !declaration.daemonEntryPath && !declaration.devDaemonEntryPath;
        // Final-policy readers retain the exact admitted runtime identity after
        // terminal fencing so they can distinguish `applied: false` from an
        // unknown plugin. Public currentness readers still fail closed through
        // the consumer assembly once this occurrence is retired.
        const occurrenceId = activatedRegistry.readPluginOccurrenceId(pluginId);
        const sourceCustody = activatedRegistry.readPluginSourceCustody(pluginId);
        if (
            (!activationTarget && !clientOnlyDeclaration)
            || !occurrenceId
            || !sourceCustody
        ) return null;
        const activationApplied = clientOnlyDeclaration
            ? isPluginConsumerCurrent(pluginId)
            : Boolean(
                activatedRegistry.activatedPluginIds.has(pluginId)
                && activatedRegistry.targetActivationFacts.some((fact) => (
                    fact.pluginId === pluginId
                    && fact.status === 'active'
                )),
            );
        const desiredOccurrenceId = isPluginConsumerCurrent(pluginId)
            ? occurrenceId
            : null;
        const appliedOccurrenceId = activationApplied
            ? occurrenceId
            : null;
        return Object.freeze({
            occurrenceId,
            sourceCustody,
            desiredOccurrenceId,
            appliedOccurrenceId,
            applied: appliedOccurrenceId === occurrenceId,
            selectedAccess: Object.freeze([...resolveOptionalAccess(pluginId)]),
        });
    };
    const resolveVoiceProviderRuntimeLifecycle = (
        identity: PluginContributionIdentityV1,
    ): PluginContributionRuntimeLifecycle | null => {
        const providers = (authoritativeContributes.voiceProviders ?? []).filter((provider) => (
            provider.identity.pluginId === identity.pluginId
            && provider.identity.localId === identity.localId
        ));
        if (providers.length !== 1) return null;
        const current = resolveCurrentFinalPolicyRuntime(identity.pluginId);
        if (
            !current
        ) {
            return null;
        }
        const lifecycle = resolveRuntimeConsumerLifecycle(identity.pluginId);
        const isCurrent = () => {
            const refreshed = resolveCurrentFinalPolicyRuntime(identity.pluginId);
            return lifecycle.isCurrent()
                && refreshed?.occurrenceId === current.occurrenceId;
        };
        return Object.freeze({
            occurrenceId: current.occurrenceId,
            isCurrent,
            retirementSignal: lifecycle.retirementSignal,
            readCredentialReviewMaterialization: () => isCurrent()
                ? resolveAdmittedPluginMaterializationRef(identity.pluginId)
                : null,
        });
    };
    const revalidateStableMcpFinalPolicy = async (
        effect: StablePluginMcpFinalPolicyEffect,
    ): Promise<void> => {
        const pluginId = effect.seed.plugin.id;
        const current = resolveCurrentFinalPolicyRuntime(pluginId);
        if (
            !current?.applied
            || effect.seed.occurrenceId !== current.occurrenceId
            || !effect.seed.sourceCustody
            || !pluginSourceCustodyEqual(
                effect.seed.sourceCustody,
                current.sourceCustody,
            )
        ) {
            throw new PluginError({
                code: 'plugin_final_generation_retired',
                message: 'Plugin runtime is no longer current',
            });
        }
        const target = resolveExactActivationTarget(pluginId);
        if (!target) {
            throw new PluginError({
                code: 'plugin_final_package_untrusted',
                message: 'Plugin package identity is unavailable',
            });
        }
        const hostOwnedDiscovery = effect.operation === 'discover'
            && effect.seed.plugin.id === effect.ref.pluginId
            && effect.seed.contribution.qualifiedId
                === `${effect.ref.pluginId}/mcp.discoverySources/${effect.ref.localId}`;
        const hostOwnedServer = effect.seed.plugin.id === effect.ref.pluginId
            && effect.seed.contribution.qualifiedId === `${effect.ref.pluginId}/mcp.servers/${effect.ref.localId}`
            && authoritativeContributes.mcpServers?.some(entry => entry.pluginId === effect.ref.pluginId && entry.definition.id === effect.ref.localId);
        const resourceSelections = hostOwnedDiscovery || hostOwnedServer
            ? Object.freeze([])
            : (() => {
                const operation = effect.operation === 'connect'
                    ? null
                    : effect.operation === 'list'
                        ? 'listTools' as const
                        : effect.operation;
                const requestAllowsEffect = (request: (typeof target.manifest.hostAccess.required)[number]) => {
                    if (request.capability !== 'mcp') return false;
                    const operationAllowed = operation === null
                        ? request.scope.operations.some((candidate) => candidate === 'listTools' || candidate === 'callTools')
                        : request.scope.operations.includes(operation);
                    if (!operationAllowed) return false;
                    const references = effect.operation === 'discover'
                        ? request.scope.discoverySourceRefs
                        : request.scope.serverRefs;
                    return references.some((reference) => (
                        typeof reference === 'string'
                            ? reference === effect.ref.localId && pluginId === effect.ref.pluginId
                            : reference.pluginId === effect.ref.pluginId && reference.localId === effect.ref.localId
                    ));
                };
                if (target.manifest.hostAccess.required.some(requestAllowsEffect)) return Object.freeze([]);
                const optionalRequest = target.manifest.hostAccess.optional.find(requestAllowsEffect);
                const selected = optionalRequest === undefined
                    ? null
                    : isPluginHostAccessRequestAuthorizedBySelection({
                        pluginId,
                        request: optionalRequest,
                        required: false,
                        optionalAccess: current?.selectedAccess ?? Object.freeze([]),
                    })
                        ? optionalRequest
                        : null;
                const resourceId = `mcp:${effect.ref.pluginId}/${effect.ref.localId}:${effect.operation}`;
                return Object.freeze([Object.freeze({
                    id: optionalRequest?.id ?? resourceId,
                    required: true,
                    requestedResourceId: resourceId,
                    ...(selected ? { selectedResourceId: resourceId } : {}),
                })]);
            })();
        const authorizationFacts = resolvePluginFinalPolicyAuthorizationFacts({
            pluginId,
            current,
            targetGenerationMode: 'retained',
            resourceSelections,
        });
        const decision = evaluatePluginFinalPolicy({
            ...authorizationFacts,
            serviceAvailability: [Object.freeze({
                id: 'mcp',
                required: true,
                status: 'available' as const,
            })],
            currentIntent: 'notRequired',
        });
        if (decision.outcome !== 'visible') {
            throw new PluginError({ code: decision.code, message: 'MCP operation is not currently authorized' });
        }
    };
    const resolveTargetActionAuthorizationFacts = (
        action: ResolvedTargetAction,
        purpose?: 'declaration',
    ): TargetActionAuthorizationFacts => {
        const activationTarget = resolveExactActivationTarget(action.pluginId);
        const admittedTarget = readResolvedActionContribution(authoritativeContributes, {
            pluginId: action.pluginId,
            localId: action.localId,
        })?.admittedTarget;
        const current = activationTarget && admittedTarget
            ? resolveCurrentFinalPolicyRuntime(action.pluginId)
            : null;
        return resolvePluginFinalPolicyAuthorizationFacts({
            pluginId: action.pluginId,
            current,
            // Discovery consumes the admitted declaration, not an applied handler.
            // Invocation omits this purpose and retains exact applied eligibility.
            ...(purpose ? { purpose } : {}),
            resourceSelections: resolveTargetActionResourceSelectionFacts(action),
        });
    };
    const resolveActionPresentUserGatePolicy = (
        pluginId: string,
        localId: string,
    ): PluginActionPresentUserGatePolicy | null => {
        try {
            const activationTarget = resolveExactActivationTarget(pluginId);
            const admittedTarget = readResolvedActionContribution(authoritativeContributes, {
                pluginId,
                localId,
            })?.admittedTarget;
            const current = activationTarget && admittedTarget
                ? resolveCurrentFinalPolicyRuntime(pluginId)
                : null;
            if (!admittedTarget || !current) return null;
            const definition = admittedTarget.declaration;
            const availability = resolveTargetActionAvailability({
                availability: definition.availability,
                facts: resolveInvocationContributionPolicyFacts(),
            });
            const action = resolveCatalogTargetActionPolicy({
                pluginId,
                localId,
                occurrenceId: current.occurrenceId,
                sourceCustody: current.sourceCustody,
                dangerLevel: definition.dangerLevel,
                ...(definition.personOnly ? { personOnly: definition.personOnly } : {}),
                scopes: definition.scopes,
                surfaces: definition.surfaces,
                hostAccessRequests: admittedTarget.hostAccessRequests,
                ...(availability === undefined ? {} : { availability }),
                ...(definition.confirmation === undefined
                    ? {}
                    : { confirmation: definition.confirmation }),
                resolveHostPolicy: invocationServiceOwners.resolveHostPolicy,
            });
            return resolvePresentUserGatePolicy(
                action,
                resolveTargetActionAuthorizationFacts(action),
            );
        } catch {
            return null;
        }
    };
    function readDeploymentTargetRoleAdmissionHost(context: import('@happier-dev/protocol').ActionExecutorContext) {
        const machineId = params?.resolveCurrentMachineId?.() ?? params?.accountExecution?.machineId ?? null;
        // Custody and execution realm are separate: a daemon runtime may
        // use its explicitly captured Account without becoming an Account runtime.
        const accountExecution = params?.accountExecution ?? params?.deploymentAccountExecution ?? (scopedActionRuntime && sessionCredentials ? {
            credentials: sessionCredentials,
            serverUrl: notificationServerHttpBaseUrl,
            serverId: sessionCredentialsServerId,
            serverIdentityId: params?.externalActionHomeBinding?.serverIdentityId ?? sessionCredentialsServerId,
            ...(machineId ? { machineId } : {}),
            ...(savedSecretOperationContext ? { savedSecretOperationContext } : {}),
            isCurrent: async () => configuration.activeServerId === sessionCredentialsServerId,
        } : undefined);
        return createDeploymentTargetRoleAdmissionHost(context, {
            resolveRequesterIdentity: async actionContext => {
                const physical = params?.readDaemonRequesterWorkAttribution?.();
                return selectHostRequesterWorkspaceIdentity({ actionContext,
                    hostHomeServerIdentityId: physical?.serverId ?? null,
                    hostCustodianAccountId: physical?.accountId ?? null,
                    ...(physical ? { hostExecutionTarget: { machineId: physical.machineId, installationId: physical.installationId } } : {}) },
                    () => params?.agentIsolation?.read());
            },
            ...(accountExecution ? { accountExecution: { ...accountExecution,
                ...((!('resolveServerFeaturesSnapshot' in accountExecution) || !accountExecution.resolveServerFeaturesSnapshot)
                    && params?.resolveServerFeaturesSnapshot
                    ? { resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot } : {}),
                isCurrent: async () => accountExecution.isCurrent() } } : {}),
            ...(params?.acquireServiceExportForward ? { acquireServiceExportForward: params.acquireServiceExportForward } : {}),
            readCurrentMachineId: () => machineId,
            connectedAccountRuntimeRegistry: params?.connectedAccountRuntimeRegistry ?? runtimeRegistryController,
            ...(params?.executeTeamCredentialBrokerAction
                ? { executeTeamCredentialBrokerAction: params.executeTeamCredentialBrokerAction }
                : {}),
        });
    }
    const databaseEngines = createDatabaseEnginesService({ targets: authoritativeContributes.activationTargets, registry: activatedRegistry });
    const readSeedAuthorization = (seed: PluginInvocationServicesSeed) => seed.approvalContext?.externalActionExecutionAuthorization
        ?? seed.externalActionContext?.externalActionExecutionAuthorization;
    /** The installed Account's own local request; it carries nobody else's authority. */
    const isInstalledAccountSeed = (seed: PluginInvocationServicesSeed) => {
        const context = seed.approvalContext;
        const requesterAccountId = context?.machineAdmission?.actorAccountId ?? context?.runtimeAccountId;
        return !readSeedAuthorization(seed) && sessionCredentials !== undefined && sessionCredentials !== null
            && configuration.activeServerId === sessionCredentialsServerId
            && !carriesNonLocalRequesterAuthority(context)
            && (!requesterAccountId || requesterAccountId === readAccountIdFromToken(sessionCredentials.token))
            && (!seed.requesterAccount || seed.requesterAccount.credentials.token === sessionCredentials.token);
    };
    /** Who reads files for this requester, asked of the placement owner once and only when a file is needed. */
    function bindRequesterWorkspaceReader(seed: PluginInvocationServicesSeed): () => Promise<RequesterWorkspaceReader> {
        let reader: Promise<RequesterWorkspaceReader> | undefined;
        return () => reader ??= (async () => {
            // The computer's owner is never a separated requester, whichever way their own work arrived.
            if (isInstalledAccountSeed(seed) || seed.admittedRequesterAccountId && seed.admittedRequesterAccountId === notificationAccountId) {
                return { kind: 'daemon' };
            }
            const context = seed.approvalContext;
            const authorization = readSeedAuthorization(seed);
            return context && params?.resolveRequesterWorkspaceReader
                ? await params.resolveRequesterWorkspaceReader({ context, ...(authorization ? { authorization } : {}), signal: seed.signal })
                : { kind: 'unavailable' };
        })();
    }
    function bindWorktreeEnvironment(seed: PluginInvocationServicesSeed, binding: PluginInvocationServiceBinding,
        readRequesterReader: () => Promise<RequesterWorkspaceReader>): PluginInvocationServicesSeed['worktreeEnvironment'] {
        const machineId = params?.resolveCurrentMachineId?.();
        if (!machineId) return undefined;
        const authorization = readSeedAuthorization(seed);
        const admitCheckout = params?.openWorktreeCheckout && bindWorktreeCheckoutAdmission({ machineId, seed, binding,
            openFilesystem: params.openWorktreeCheckout,
            async readAccount() {
                const context: RpcActionExecutorContext | undefined = seed.approvalContext;
                if (!context) return undefined;
                const requesterAccountId = context.machineAdmission?.actorAccountId ?? authorization?.binding.accountId ?? context.runtimeAccountId;
                if (authorization && requesterAccountId !== authorization.binding.accountId) return undefined;
                const carried = readRequesterAccountActionTransportContext(authorization);
                const bootstrap = context.requesterSessionBootstrap;
                const held = carried ?? (authorization ? undefined : bootstrap ?? seed.requesterAccount);
                if (held) {
                    const accountId = readAccountIdFromToken(held.credentials.token);
                    if (!accountId || requesterAccountId && requesterAccountId !== accountId) return undefined;
                    const serverId = authorization?.requesterAccountProjection?.serverId ?? bootstrap?.attribution.serverId
                        ?? context.serverId ?? sessionCredentialsServerId;
                    const homeServerId = authorization?.binding.serverIdentityId ?? bootstrap?.homeServerIdentityId
                        ?? sessionCredentialsHomeServerIdentityId ?? await resolveServerProfileHomeIdentityId(serverId);
                    if (!homeServerId) return undefined;
                    const sessionCustody = { accountId, serverId, serverHttpBaseUrl: held.serverHttpBaseUrl,
                        isCurrent: () => held.isCurrent(seed.signal) };
                    return { account: projectRuntimeAccountRowsInput({ credentials: held.credentials, sessionCustody }),
                        serverId, homeServerId, serverHttpBaseUrl: held.serverHttpBaseUrl };
                }
                if (authorization) {
                    const projection = authorization.requesterAccountProjection;
                    const http = authorization.requesterHttpProjection;
                    if (!projection || !http) return undefined;
                    return { account: projectRuntimeAccountRowsInput({ accountAuthorization: authorization }),
                        serverId: projection.serverId, homeServerId: authorization.binding.serverIdentityId,
                        serverHttpBaseUrl: http.serverHttpBaseUrl };
                }
                if (configuration.activeServerId !== sessionCredentialsServerId) return undefined;
                if (!sessionCredentials || !requesterAccountId || readAccountIdFromToken(sessionCredentials.token) !== requesterAccountId
                    || !await canUseLocalRuntimeAccount(context, requesterAccountId, sessionCredentialsServerId)) return undefined;
                const homeServerId = sessionCredentialsHomeServerIdentityId ?? await resolveServerProfileHomeIdentityId(sessionCredentialsServerId);
                if (!homeServerId) return undefined;
                return { account: projectRuntimeAccountRowsInput({ credentials: sessionCredentials }), serverId: sessionCredentialsServerId, homeServerId,
                    serverHttpBaseUrl: notificationServerHttpBaseUrl };
            },
        });
        type DotenvScope = Parameters<NonNullable<PluginInvocationServicesSeed['worktreeEnvironment']>['listDotenv']>[0];
        const readAcceptedWorkspace = async ({ workspace, projectKey }: DotenvScope) => {
            seed.signal.throwIfAborted();
            if (workspace.kind === 'managed' || workspace.machineId !== machineId) return undefined;
            const projection = authorization?.requesterAccountProjection;
            if (!authorization && !isInstalledAccountSeed(seed)) return undefined;
            const serverId = projection?.serverId ?? sessionCredentialsServerId;
            const serverHttpBaseUrl = authorization?.requesterHttpProjection?.serverHttpBaseUrl ?? notificationServerHttpBaseUrl;
            const account = authorization ? projectRuntimeAccountRowsInput({ accountAuthorization: authorization })
                : sessionCredentials ? projectRuntimeAccountRowsInput({ credentials: sessionCredentials }) : undefined;
            if (!account) return undefined;
            try {
                const accepted = await resolveProjectSetupAcceptedWorkspace({
                    ...account, address: workspace, serverId, serverHttpBaseUrl, signal: seed.signal,
                });
                if (accepted.project.projectId !== projectKey) return undefined;
                return { accepted, account, serverHttpBaseUrl };
            } catch (error) {
                seed.signal.throwIfAborted();
                // The Rows owner's typed requester cause reaches the person
                // unchanged; only a genuinely absent Workspace reads as none.
                const code = readAcceptedWorkspaceRequesterRefusal(error);
                if (code) throw new PluginError({ code, message: code });
                return undefined;
            }
        };
        type AcceptedCheckout = NonNullable<Awaited<ReturnType<typeof readAcceptedWorkspace>>>
            | Readonly<{ accepted: NonNullable<Awaited<ReturnType<typeof readAcceptedWorkspace>>>['accepted'];
                acceptedSetup: Awaited<ReturnType<typeof readSessionCarriedProjectSetup>>; serverHttpBaseUrl: string }>;
        const projectContext = seed.approvalContext as RpcActionExecutorContext | undefined;
        const openSessionHere = projectContext?.openRequesterSessionHere;
        const sourceSessionId = seed.session?.id;
        const readScopedProject = authorization?.requesterAccountProjection?.projectRequestRows === null && openSessionHere && sourceSessionId
            ? async () => {
                const session = await openSessionHere(sourceSessionId, seed.signal);
                if (!session) return undefined;
                session.material.dataEncryptionKey.fill(0);
                return await session.readProjectWorkspace();
            } : undefined;
        let scopedProject: ReturnType<NonNullable<typeof readScopedProject>> | undefined;
        const readScopedCheckout = readScopedProject
            ? async ({ workspace, projectKey }: DotenvScope): Promise<AcceptedCheckout | undefined> => {
                if (workspace.kind === 'managed' || workspace.machineId !== machineId) return undefined;
                const loaded = await (scopedProject ??= readScopedProject());
                if (!loaded) return undefined;
                const { resolution, rows } = loaded;
                if (resolution.kind !== 'resolved' || !resolution.ref || resolution.projectKey.projectKey !== projectKey) return undefined;
                const match = resolveWorkspaceRefV1([resolution.ref], workspace);
                if (match.kind !== 'resolved' || isManagedWorkspaceRefV2(match.ref)) return undefined;
                const project = { serverId: resolution.projectKey.serverId, projectId: projectKey };
                return { accepted: { workspace: match.ref, project },
                    acceptedSetup: await readSessionCarriedProjectSetup(rows, project, seed.signal),
                    serverHttpBaseUrl: authorization?.requesterHttpProjection?.serverHttpBaseUrl ?? notificationServerHttpBaseUrl };
            } : undefined;
        /** Read an accepted checkout as whoever this requester's files belong to on this Machine. */
        const readCheckout = async <T>(scope: DotenvScope, read: (selected: AcceptedCheckout) => Promise<T | undefined>): Promise<T | undefined> => {
            const selected = await (readScopedCheckout ?? readAcceptedWorkspace)(scope);
            if (!selected) return undefined;
            const reader = await readRequesterReader();
            seed.signal.throwIfAborted();
            if (reader.kind === 'unavailable') return undefined;
            if (reader.kind === 'daemon') return await read(selected);
            try {
                return await reader.read(selected.accepted.workspace, () => read(selected));
            } catch (error) {
                seed.signal.throwIfAborted();
                // A folder outside the requester's own workspace is no Workspace of theirs.
                if (parseActionExecuteFailure(error)?.errorCode === 'project_workspace_unavailable') return undefined;
                throw error;
            }
        };
        const readDeclaredDotenv = (scope: DotenvScope, variable?: string) => readCheckout(scope, async selected => {
            try {
                const { accepted, serverHttpBaseUrl } = selected;
                const root = accepted.workspace.rootPath;
                const setupSource = 'acceptedSetup' in selected ? { acceptedSetup: selected.acceptedSetup } : { account: selected.account };
                const { effectiveDefinition } = await readProjectEffectiveDefinition({ root, ...setupSource,
                    project: accepted.project, serverHttpBaseUrl, signal: seed.signal });
                const declaredNames = databaseDiscoveryEnvironmentNames(effectiveDefinition.effectiveManifest?.environmentVariables ?? [])
                    .filter(name => variable === undefined || name === variable);
                const input = await createProjectDotenvPreparation(root).readAvailable(declaredNames);
                seed.signal.throwIfAborted();
                return input;
            } catch {
                seed.signal.throwIfAborted();
                return undefined;
            }
        });
        return {
            ...(admitCheckout ? { admitCheckout } : {}),
            ...(params?.worktreeReadTransfers && seed.approvalContext ? {
                readTransfer: (input: Parameters<NonNullable<import('@happier-dev/plugin-sdk').WorktreeEnvironmentServiceV1['readTransfer']>>[0]) => {
                    seed.signal.throwIfAborted();
                    return params.worktreeReadTransfers!.read(seed.approvalContext!, input);
                },
                closeTransfer: (input: Readonly<{ id: string }>) => params.worktreeReadTransfers!.close(seed.approvalContext!, input),
            } : {}),
            async readDotenv(input) {
                const selected = await readDeclaredDotenv(input, input.variable);
                if (!selected?.refusal && selected?.sources.some(source => source.name === input.variable && source.file === input.path)) {
                    return selected.environment[input.variable];
                }
                return undefined;
            },
            async listDotenv(scope) {
                const selected = await readDeclaredDotenv(scope);
                const refusal = selected?.refusal;
                return selected ? {
                    candidates: selected.sources.map(({ name, file }) => ({ path: file, variable: name, value: selected.environment[name] })),
                    filesRead: selected.filesRead,
                    discovery: selected.discovery,
                    ...(refusal ? { unavailable: refusal.diagnostics.map(details => ({
                        code: refusal.code, details,
                    })) } : {}),
                } : undefined;
            },
            async readFiles({ paths, ...scope }) {
                const selected = await readAcceptedWorkspace(scope);
                if (!selected) return undefined;
                const root = selected.accepted.workspace.rootPath;
                return Promise.all(paths.map(async path => {
                    const file = validatePath(path, root);
                    if (!file.valid) return undefined;
                    try {
                        if (!(await stat(file.resolvedPath)).isFile()) return undefined;
                        return await readFile(file.resolvedPath, { signal: seed.signal });
                    } catch (error) {
                        seed.signal.throwIfAborted();
                        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') return undefined;
                        throw error;
                    }
                }));
            },
            async resolveExistingFile({ path, ...scope }) {
                return readCheckout(scope, async ({ accepted }) => {
                    try {
                        const source = currentWorkspaceSource();
                        const file = source.validatePathWithinRoot
                            ? await source.validatePathWithinRoot(path, accepted.workspace.rootPath)
                            : validatePath(path, accepted.workspace.rootPath);
                        if (!file.valid) return undefined;
                        const info = await source.stat(file.resolvedPath);
                        seed.signal.throwIfAborted();
                        return info.isFile() ? file.resolvedPath : undefined;
                    } catch {
                        seed.signal.throwIfAborted();
                        return undefined;
                    }
                });
            },
        };
    }
    const createCapturedPluginInvocationServices = createDeploymentDatabasesInvocationServicesForHost({
        contributes: authoritativeContributes, targetRegistrations: activatedRegistry.targetRegistrations,
        readHost: readDeploymentTargetRoleAdmissionHost,
        async readTelemetryFindingWorkflowSubject({ serverId, environmentId, endpointKey }, signal) {
            if (serverId !== collectorDatabaseBindingHome) return undefined;
            const [binding] = await readAssignedCollectorDatabaseBindings(environmentId, signal, true, endpointKey);
            return binding?.subject;
        },
        ...(params?.ensureEnvironmentServices ? { ensureEnvironmentServices: params.ensureEnvironmentServices } : {}),
        prepareTarget: async (pluginId, localId) => {
            await activateContributionsOnDemand([{ pluginId, family: 'deploymentTargets', localId }]);
        },
        readCurrentOccurrenceId: readCurrentPluginOccurrenceId,
        readCurrentSourceCustody: readCurrentPluginSourceCustody,
        createServices: (seed, binding) => {
            const readRequesterReader = bindRequesterWorkspaceReader(seed);
            const worktreeEnvironment = bindWorktreeEnvironment(seed, binding, readRequesterReader);
            const localInference = params?.localInference;
            const accountExecution = params?.accountExecution;
            const approval = seed.approvalContext;
            const authorization = approval?.externalActionExecutionAuthorization ?? seed.externalActionContext?.externalActionExecutionAuthorization;
            const carriedGrowthAccount = readRequesterAccountActionTransportContext(authorization);
            const requestedHome = approval?.serverIdentityId ?? approval?.serverId;
            const installedHome = sessionCredentialsHomeServerIdentityId ?? sessionCredentialsServerId;
            const sameHome = requestedHome && (areServerProfileIdentifiersEquivalent(installedHome, requestedHome)
                || (!approval?.serverIdentityId && areServerProfileIdentifiersEquivalent(sessionCredentialsServerId, requestedHome)));
            const accountGrowthPlacement: PluginInvocationServicesSeed['growthPlacementAccount'] = accountExecution ? {
                credentials: accountExecution.credentials,
                serverHttpBaseUrl: accountExecution.serverUrl,
                isCurrent: async signal => {
                    signal?.throwIfAborted();
                    return await accountExecution.isCredentialCurrent?.() !== false && accountExecution.isCurrent();
                },
            } : undefined;
            const installedGrowthAccount: PluginInvocationServicesSeed['growthPlacementAccount'] = sessionCredentials
                && notificationAccountId && seed.admittedRequesterAccountId === notificationAccountId && approval && sameHome
                ? {
                    credentials: sessionCredentials,
                    serverHttpBaseUrl: notificationServerHttpBaseUrl,
                    async isCurrent(signal) {
                        signal?.throwIfAborted();
                        return configuration.activeServerId === sessionCredentialsServerId
                            && await canUseLocalRuntimeAccount({ ...approval, externalActionExecutionAuthorization: authorization, signal },
                                notificationAccountId, sessionCredentialsServerId)
                            && sameAccountSignIn((await readSessionCredentials())?.token ?? '', sessionCredentials.token);
                    },
                } : undefined;
            const readCheckpointedSourceAutomation: PluginInvocationServicesSeed['readCheckpointedSourceAutomation'] =
                !accountExecution && sameHome && notificationAccountId && seed.admittedRequesterAccountId === notificationAccountId
                && hasInstalledRuntimeAccountCustody(approval?.machineAdmission, authorization)
                && hasOriginalRuntimeAccountAuthorities({ ...approval, externalActionExecutionAuthorization: authorization }, notificationAccountId)
                    ? source => {
                        if (configuration.activeServerId !== sessionCredentialsServerId
                            || source.eventRef.pluginId !== seed.plugin.id) return undefined;
                        const materialization = seed.resolveCurrentPluginMaterializationRef?.();
                        return materialization
                            ? resolveAutomationEventAdoptedDefinitionSet(materialization, seed.occurrenceId, { kind: 'checkpointedPull' })
                                ?.readCheckpointedSourceAutomation?.(source, seed.signal)
                            : undefined;
                    }
                    : undefined;
            return invocationServiceOwners.createServices({ ...seed, worktreeEnvironment,
                databaseEngines: { ...databaseEngines, mayUseComputerFiles: async () => (await readRequesterReader()).kind === 'daemon' },
                readCheckpointedSourceAutomation,
                requesterAccount: seed.requesterAccount ?? accountExecution?.savedSecretOperationContext,
                growthPlacementAccount: carriedGrowthAccount ?? accountGrowthPlacement ?? installedGrowthAccount,
                homeMediaReadFeatures: accountExecution?.readHomeFeatures,
                localInference: localInference ? {
                    status: localInference.status,
                    run: async (input, options) => {
                        const signal = options?.signal ? AbortSignal.any([seed.signal, options.signal]) : seed.signal;
                        if (seed.requesterAccount?.prepareSettings) await seed.requesterAccount.prepareSettings(signal);
                        return localInference.run(input, { ...options, signal }, {
                            approvalContext: { ...seed.approvalContext, signal,
                                externalActionExecutionAuthorization: seed.approvalContext?.externalActionExecutionAuthorization
                                    ?? seed.externalActionContext?.externalActionExecutionAuthorization },
                            requesterAccount: seed.requesterAccount,
                            installedCredentials: sessionCredentials,
                            machineId: params?.resolveCurrentMachineId?.(),
                            serverId: sessionCredentialsServerId,
                        });
                    },
                } : undefined,
            }, binding);
        },
        resolveInvocationHostPolicy: invocationServiceOwners.resolveInvocationHostPolicy,
        beginDiagnosticScope: invocationServiceOwners.beginDiagnosticScope,
        completeDiagnosticScope: invocationServiceOwners.completeDiagnosticScope,
    });
    const readMachineLocalDatabaseAgentLevel: Parameters<typeof buildTargetActionInvocationRegistry>[0]['readMachineLocalDatabaseAgentLevel'] =
        async (target, context) => {
            // Read the Machine's database level through the owner's read-only Action as the same requester.
            const action = { pluginId: DATABASE_ACCESS_READ_REF.pluginId, localId: DATABASE_ACCESS_READ_REF.localId };
            const occurrenceId = readCurrentPluginOccurrenceId(action.pluginId);
            const sourceCustody = readCurrentPluginSourceCustody(action.pluginId);
            if (!occurrenceId || !sourceCustody) return undefined;
            const result = await invokeContributedAction({ action, input: { target }, surface: 'plugin', requiredReadOnly: true,
                caller: Object.freeze({ kind: 'plugin' as const, pluginId: action.pluginId, occurrenceId, sourceCustody,
                    contribution: Object.freeze({ id: action.localId, qualifiedId: DATABASE_ACCESS_READ_ACTION_ID_V1 }) }),
                approvalContext: context, signal: context.signal ?? new AbortController().signal });
            if (result.status !== 'executed') return { ok: false, errorCode: result.code, error: result.message };
            const read = DatabaseAccessReadResultV1Schema.safeParse(result.value);
            return read.success && read.data.setBy === 'machine' ? read.data : undefined;
        };
    const daemonRuntimeActions: DaemonRuntimeActionExecutor | undefined = params?.runtimeActionExecute;
    const designRender = daemonRuntimeActions?.designRender;
    targetActionInvocations = buildTargetActionInvocationRegistry({
        ...(designRender ? { bindNativeDaemonAction: identity => bindDaemonDesignRenderAction(designRender, identity) } : {}),
        ...(params?.resolveSessionResourceAccess ? {
            resourceSessionHomeServerId: sessionCredentialsHomeServerIdentityId ?? sessionCredentialsServerId,
        } : {}),
        ...(pluginActionExecutor ? { admitContributedSessionReadSet: async (declaration, input, context) => {
            const authorization = context.externalActionExecutionAuthorization;
            const requester = readRequesterAccountActionContext(authorization);
            const ownAccountId = readAccountIdFromToken(sessionCredentials!.token);
            // The Session transport consumes signed requester custody. A bare Machine
            // grant can use the runtime's Account only for that same Account.
            if (!requester && !await canUseLocalRuntimeAccount(context, ownAccountId, sessionCredentialsServerId)) {
                return { ok: false as const, errorCode: 'session_target_unavailable', error: 'session_target_unavailable' };
            }
            return pluginActionExecutor.admitContributedSessionReadSet(declaration, input, context);
        } } : {}),
        ...(params?.ensureEnvironmentServices ? { ensureEnvironmentServices: params.ensureEnvironmentServices } : {}),
        readDeploymentTargetRoleAdmissionHost,
        async resolveEnvironmentApprovalScope(request) {
            const host = await readDeploymentTargetRoleAdmissionHost(request.context);
            return host?.resolveEnvironmentApprovalScope?.(request)
                ?? deploymentUnavailableDiagnostic({ ok: false as const, errorCode: 'deployment_unavailable', error: 'deployment_unavailable' },
                    'deployment.target_role.approval_scope.host', 'client_required');
        },
        readMachineLocalDatabaseAgentLevel,
        bindCanvasEditDecision(context) {
            const authority = params?.accountExecution;
            const serverId = authority?.serverIdentityId ?? authority?.serverId;
            const requestedHome = context.serverId;
            if (!authority || !serverId || !requestedHome || !isCanvasEditDecisionPerson(context)
                || ![serverId, authority.serverId].some(id => id && areServerProfileIdentifiersEquivalent(id, requestedHome)))
                return undefined;
            return async (input, prepare) => {
                const errorCode = 'doc_edit_proposal_present_person_required';
                const credentials = await readSessionCredentials();
                if (!credentials || !await authority.isCurrent()
                    || !await canUseLocalRuntimeAccount(context, readAccountIdFromToken(credentials.token), serverId))
                    return { ok: false, errorCode, error: errorCode };
                const { createDiscussionActionDeps } = await import('@/discussions/discussionActionDeps');
                const discussion = createDiscussionActionDeps({ credentials, serverId: requestedHome, serverHttpBaseUrl: authority.serverUrl,
                    ...(authority.readHomeFeatures ? { resolveServerFeaturesSnapshot: authority.readHomeFeatures } : {}) }).discussionAction;
                return await runWithServerHttpBaseUrl(authority.serverUrl, () =>
                    createCredentialedAccountArtifactStore(credentials).decideCanvasEditProposal(input, context, args => discussion({ ...args,
                        context: { ...args.context, externalActionExecutionAuthorization: undefined } }), prepare));
            };
        },
        async readAccountScope(signal) {
            const authority = params?.accountExecution;
            const serverId = authority?.serverIdentityId ?? authority?.serverId;
            if (signal.aborted || !authority || !serverId || !await authority.isCurrent()) return undefined;
            const credentials = await readSessionCredentials();
            const accountId = credentials ? readAccountIdFromToken(credentials.token) : null;
            if (signal.aborted || !accountId || !await authority.isCurrent()) return undefined;
            return Object.freeze({ serverId, accountId });
        },
        ...(params?.accountExecution ? { readCurrentTargetedDeclarations: readCurrentAccountTargetedDeclarations,
            createAccountSourceMachineResolver } : {}),
        ...(accountActivationSources ? { executionRealm: 'account' as const } : {}),
        contributes: authoritativeContributes,
        readRuntimeRegistry: () => resolvedRuntimeRegistryOwner,
        resolveCurrentPluginMaterializationRef,
        readCurrentPluginOccurrenceId,
        readCurrentPluginSourceCustody,
        targetRegistrations: activatedRegistry.targetRegistrations,
        readTargetActivationFacts: consumerAssembly.readServingTargetActivationFacts,
        resolveAuthorizationFacts: resolveTargetActionAuthorizationFacts,
        resolvePresentUserGatePolicy: resolveActionPresentUserGatePolicy,
        resolveHostBinding: invocationServiceOwners.resolveHostBinding,
        resolveHostPolicy: invocationServiceOwners.resolveHostPolicy,
        createServices: createCapturedPluginInvocationServices,
        async prepareInvocationServices({ pluginId, localId, family }) {
            await activateContributionsOnDemand([{ pluginId, family: family ?? 'actions', localId }]);
        },
        beginDiagnosticScope: invocationServiceOwners.beginDiagnosticScope,
        redactDiagnosticText: invocationServiceOwners.redactDiagnosticText,
        completeDiagnosticScope: invocationServiceOwners.completeDiagnosticScope,
        resolveCurrentSessionUi: resolveCurrentSessionUiBinding,
        ...(params?.actionFormConnectedAccounts
            ? { actionFormConnectedAccounts: params.actionFormConnectedAccounts }
            : {}),
        resolveAutomationEventHistoryGapSource,
        bindAutomationEventWatcherRead: automationAssembly.bindAutomationEventWatcherRead,
        bindPreviewSourceRead: automationAssembly.bindPreviewSourceRead,
        resolveOptionalAccess,
    });
    const committedTargetActionInvocations = targetActionInvocations;
    const voiceSpeechProviders = createTargetVoiceSpeechRegistry({
        voiceProviders: authoritativeContributes.voiceProviders ?? Object.freeze([]),
        targetRegistrations: activatedRegistry.targetRegistrations,
        readPluginOccurrenceId: activatedRegistry.readPluginOccurrenceId,
        resolveOccurrenceLifecycle: resolveRuntimeConsumerLifecycle,
        createHttp(input) {
            const pluginVersion = [...activatedRegistry.targetActivationFacts].reverse().find((fact) => (
                fact.pluginId === input.pluginId
                && fact.status === 'active'
            ))?.pluginVersion;
            const current = captureCurrentPluginOccurrence(input.pluginId);
            if (!pluginVersion || !current || current.occurrenceId !== input.occurrenceId) {
                throw new Error(`Voice speech contribution '${input.pluginId}/${input.localId}' has no active plugin identity`);
            }
            const seed = Object.freeze({
                plugin: Object.freeze({ id: input.pluginId, version: pluginVersion }),
                contribution: Object.freeze({
                    id: input.localId,
                    qualifiedId: `${input.pluginId}/voiceProviders/${input.localId}`,
                }),
                occurrenceId: input.occurrenceId,
                sourceCustody: current.sourceCustody,
                correlationId: randomUUID(),
                surface: 'cli' as const,
                signal: input.signal,
                isOccurrenceCurrent: () => (
                    !input.signal.aborted
                    && input.isCurrent()
                    && activatedRegistry.activatedPluginIds.has(input.pluginId)
                ),
            });
            const binding = invocationServiceOwners.createOrdinaryServiceBinding(
                seed.occurrenceId,
                `${seed.contribution.qualifiedId}:${seed.correlationId}:binding`,
            );
            const transport = createGlobalFetchRuntime(input.endpointPolicy
                ? { plaintextDestinationGuard: assertVoiceSpeechPlaintextDestinationLocal }
                : {});
            const validateRecipient = (requestUrl: string) => {
                if (input.endpointPolicy) assertVoiceSpeechHttpRecipient({ policy: input.endpointPolicy, requestUrl });
            };
            // This compares the actual recipient with the selected credential scope;
            // it does not re-admit the Action or plugin generation.
            return stableHttpHost.prepareAdapterBinding!(seed, binding)({ ...transport,
                async request(request, options) {
                    validateRecipient(request.url);
                    return await transport.request(request, options);
                },
                async requestStream(request, options) {
                    validateRecipient(request.url);
                    return await transport.requestStream!(request, options);
                },
            });
        },
    });
    const composerReferences = createTargetComposerReferenceRegistry({
        composerReferences: (authoritativeContributes.composerReferences ?? []).filter((entry) => (
            candidateOccurrenceIdsByPluginId.has(entry.pluginId)
        )),
        targetRegistrations: activatedRegistry.targetRegistrations,
        async activateReferenceOnDemand(reference) {
            await activateContributionsOnDemand([{ ...reference, family: 'composerReferences' }]);
        },
        resolveOccurrenceLifecycle: resolveRuntimeConsumerLifecycle,
        createInvocationContext(input) {
            const pluginVersion = [...activatedRegistry.targetActivationFacts].reverse().find((fact) => (
                fact.pluginId === input.reference.pluginId
                && fact.status === 'active'
            ))?.pluginVersion;
            if (!pluginVersion) {
                throw new Error(`Active Composer reference '${input.reference.pluginId}/${input.reference.localId}' has no activation identity`);
            }
            const lifetime = createPluginInvocationLifetime(input.signal);
            const immutableGenerationId = immutableGenerationIdsByPluginId.get(input.reference.pluginId);
            const currentSession = input.sessionId ? resolveCurrentSessionUiBinding(input.sessionId) : null;
            const sourceCustody = readCurrentPluginSourceCustody(input.reference.pluginId);
            const admittedRequesterAccountId = readAdmittedActionRequesterAccountId(input.approvalContext);
            const seed = Object.freeze({
                plugin: Object.freeze({ id: input.reference.pluginId, version: pluginVersion }),
                contribution: Object.freeze({
                    id: input.reference.localId,
                    qualifiedId: `${input.reference.pluginId}/composerReferences/${input.reference.localId}`,
                }),
                occurrenceId: input.occurrenceId,
                ...(sourceCustody ? { sourceCustody } : {}),
                correlationId: randomUUID(),
                surface: 'cli' as const,
                ...(input.approvalContext ? { approvalContext: input.approvalContext } : {}),
                ...(admittedRequesterAccountId ? { admittedRequesterAccountId } : {}),
                ...resolvePluginInvocationSecretCustody(input.approvalContext),
                ...(input.sessionId ? { session: Object.freeze({ id: input.sessionId }) } : {}),
                signal: lifetime.signal,
                redactionLifetimeSignal: lifetime.redactionLifetimeSignal,
                isOccurrenceCurrent: () => (
                    !input.signal.aborted
                    && input.isCurrent()
                    && activatedRegistry.activatedPluginIds.has(input.reference.pluginId)
                ),
            });
            const presentationOwner = currentSession && immutableGenerationId
                ? createHostSessionPresentationOwner({
                    pluginId: seed.plugin.id,
                    contributionId: seed.contribution.id,
                    generationId: immutableGenerationId,
                    invocationId: seed.correlationId,
                })
                : undefined;
            try {
                const serviceBinding = resolveDeclaredInvocationServiceBinding(seed);
                const services = invocationServiceOwners.createServices(seed, serviceBinding);
                return Object.freeze({
                    context: Object.freeze({
                        plugin: seed.plugin,
                        contribution: seed.contribution,
                        surface: seed.surface,
                        invokedAtMs: lifetime.invokedAtMs,
                        ...(input.sessionId ? { session: Object.freeze({ id: input.sessionId }) } : {}),
                        signal: seed.signal,
                        services,
                        ui: createPluginInvocationPresentation({
                            currentSession: currentSession ?? null,
                            signal: seed.signal,
                            isOccurrenceCurrent: seed.isOccurrenceCurrent,
                            ...(presentationOwner ? { presentationOwner } : {}),
                        }),
                    }),
                    complete: () => lifetime.complete(),
                });
            } catch (error) {
                lifetime.complete();
                throw error;
            }
        },
    });
    const composerAttachments = createTargetComposerAttachmentRegistry({
        targetRegistrations: activatedRegistry.targetRegistrations,
        declaredAttachments: (authoritativeContributes.composerAttachments ?? Object.freeze([])).map((entry) => Object.freeze({
            attachment: entry.identity,
            title: entry.definition.title,
            cardinality: entry.definition.cardinality,
            valueSchema: entry.definition.valueSchema,
            ...(entry.definition.preparedValueSchema === undefined
                ? {}
                : { preparedValueSchema: entry.definition.preparedValueSchema }),
            ...(entry.definition.runtime === undefined
                ? {}
                : { runtime: entry.definition.runtime }),
        })),
        resolveOccurrenceLifecycle: resolveRuntimeConsumerLifecycle,
        async activateAttachmentOnDemand(attachment) {
            await activateContributionsOnDemand([{
                pluginId: attachment.pluginId,
                family: 'composerAttachments',
                localId: attachment.localId,
            }]);
        },
        createInvocationContext(input) {
            const pluginVersion = [...activatedRegistry.targetActivationFacts].reverse().find((fact) => (
                fact.pluginId === input.attachment.pluginId
                && fact.status === 'active'
            ))?.pluginVersion;
            if (!pluginVersion) {
                throw new Error(`Active Composer attachment '${input.attachment.pluginId}/${input.attachment.localId}' has no activation identity`);
            }
            // This Machine registry's storage belongs to its admitted Account.
            // A shared-Machine guest must never borrow that storage while its
            // nested source Action is dispatched with different Account custody.
            if (input.requesterAccount && (!sessionCredentials
                || input.requesterAccount.readSnapshot()?.scopeKey !== resolveAccountSettingsScopeKey(sessionCredentials))) {
                throw new PluginError({ code: 'plugin_action_caller_unavailable',
                    message: 'Composer attachment Account custody is unavailable on this Machine' });
            }
            const lifetime = createPluginInvocationLifetime(input.signal);
            const immutableGenerationId = immutableGenerationIdsByPluginId.get(input.attachment.pluginId);
            const currentSession = input.scope.kind === 'session'
                ? resolveCurrentSessionUiBinding(input.scope.sessionId)
                : null;
            const sourceCustody = readCurrentPluginSourceCustody(input.attachment.pluginId);
            const seed = Object.freeze({
                plugin: Object.freeze({ id: input.attachment.pluginId, version: pluginVersion }),
                contribution: Object.freeze({
                    id: input.attachment.localId,
                    qualifiedId: `${input.attachment.pluginId}/composerAttachments/${input.attachment.localId}`,
                }),
                occurrenceId: input.occurrenceId,
                ...(sourceCustody ? { sourceCustody } : {}),
                correlationId: randomUUID(),
                surface: 'cli' as const,
                scope: input.scope,
                ...(input.requesterAccount ? { requesterAccount: input.requesterAccount } : {}),
                ...(input.scope.kind === 'session'
                    ? { session: Object.freeze({ id: input.scope.sessionId }) }
                    : {}),
                signal: lifetime.signal,
                redactionLifetimeSignal: lifetime.redactionLifetimeSignal,
                isOccurrenceCurrent: () => (
                    !input.signal.aborted
                    && input.isCurrent()
                    && activatedRegistry.activatedPluginIds.has(input.attachment.pluginId)
                ),
            });
            const presentationOwner = currentSession && immutableGenerationId
                ? createHostSessionPresentationOwner({
                    pluginId: seed.plugin.id,
                    contributionId: seed.contribution.id,
                    generationId: immutableGenerationId,
                    invocationId: seed.correlationId,
                })
                : undefined;
            try {
                const serviceBinding = resolveDeclaredInvocationServiceBinding(seed);
                const services = invocationServiceOwners.createServices(seed, serviceBinding);
                const scope = input.scope;
                const context = scope.kind === 'session'
                    ? Object.freeze({
                        plugin: seed.plugin,
                        contribution: seed.contribution,
                        surface: seed.surface,
                        invokedAtMs: lifetime.invokedAtMs,
                        scope,
                        session: Object.freeze({ id: scope.sessionId }),
                        signal: seed.signal,
                        services,
                        ui: createPluginInvocationPresentation({
                            currentSession: currentSession ?? null,
                            signal: seed.signal,
                            isOccurrenceCurrent: seed.isOccurrenceCurrent,
                            ...(presentationOwner ? { presentationOwner } : {}),
                        }),
                    })
                    : Object.freeze({
                        plugin: seed.plugin,
                        contribution: seed.contribution,
                        surface: seed.surface,
                        invokedAtMs: lifetime.invokedAtMs,
                        scope,
                        signal: seed.signal,
                        services,
                        ui: createPluginInvocationPresentation({
                            currentSession: null,
                            signal: seed.signal,
                            isOccurrenceCurrent: seed.isOccurrenceCurrent,
                        }),
                    });
                return Object.freeze({
                    context,
                    complete: () => lifetime.complete(),
                });
            } catch (error) {
                lifetime.complete();
                throw error;
            }
        },
    });
    const projectHookHandlers = (
        handlers: readonly ResolvedPluginHookHandler[],
    ): readonly ResolvedPluginHookHandler[] => Object.freeze(handlers.map((resolved) => Object.freeze({
        ...resolved,
        async handler(event?: unknown, context?: unknown) {
            if (!isPluginConsumerCurrent(resolved.pluginId)) {
                throw new Error(`Plugin '${resolved.pluginId}' hook handler is no longer active`);
            }
            const contextRecord = context && typeof context === 'object' && !Array.isArray(context)
                ? context as Readonly<Record<string, unknown>>
                : {};
            const callerSignal = contextRecord.signal instanceof AbortSignal
                ? contextRecord.signal
                : undefined;
            const scopedContext = Object.freeze({
                ...contextRecord,
                signal: composePluginConsumerSignal(resolved.pluginId, callerSignal),
            });
            return await resolved.handler(event, scopedContext);
        },
    })));
    const hookHandlersByHookId = new Map(
        [...activatedRegistry.hookHandlersByHookId].map(([hookId, handlers]) => (
            [hookId, projectHookHandlers(handlers)] as const
        )),
    );
    const {
        pluginDiagnosticsByPluginId,
        readCurrentScmBackendDiagnostics,
        refreshPluginDiagnostics,
        refreshExternalSessionProjectionDiagnostics,
        recordProviderProjectionRefusals,
    } = createRuntimeDiagnostics({
        contributions: authoritativeContributes,
        activation: activatedRegistry,
    });
    /**
     * Derived on read from the same live activation owner the internal
     * final-policy checks consult. A materialized copy would be a second
     * decision-maker for one authorization fact: every future path that mutates
     * activation and forgets to refresh it would keep publishing `applied: true`
     * for a plugin the activation owner already dropped.
     */
    function resolveCurrentPluginFinalPolicyRuntimes():
    ReadonlyMap<string, PluginFinalPolicyCurrentRuntime> {
        const currentRuntimes = new Map<string, PluginFinalPolicyCurrentRuntime>();
        // Source-backed bundled plugins and packaged runtimes carry admitted
        // custody without a managed installation generation. Enumerate that
        // same custody owner, then retain the exact per-runtime policy checks.
        for (const pluginId of admittedPluginSourceCustodiesByPluginId.keys()) {
            const current = resolveCurrentFinalPolicyRuntime(pluginId);
            if (current) currentRuntimes.set(pluginId, current);
        }
        return currentRuntimes;
    }
    // The activation owner has already recorded the one `unavailable` fact and
    // dropped the plugin from the activated set, so the derived final-policy
    // generation is already fenced for every reader. Refresh the diagnostics
    // projection, which is materialized, then retire the plugin's live consumer
    // generation and release its per-plugin activation component. A terminally
    // fenced component cannot serve a successor, so retaining its cleanup and
    // runtime-disposable custody until whole-registry shutdown has no owner.
    async function fenceTerminalActivationFailure(pluginId: string): Promise<void> {
        refreshPluginDiagnostics(pluginId, readCurrentScmBackendDiagnostics([pluginId]));
        const activationComponentLeases = retainedActivationRegistryLeases.filter((lease) => (
            lease.pluginIds.size === 1 && lease.pluginIds.has(pluginId)
        ));
        const retireConsumers = retirePluginConsumers([pluginId]);
        const cleanupResults = await Promise.allSettled([
            retireConsumers,
            activatedRegistry.settleRetiredBackgroundServices([pluginId]),
            ...activationComponentLeases.map((lease) => lease.release()),
        ]);
        const failures = cleanupResults.flatMap((result) => (
            result.status === 'rejected' ? [result.reason] : []
        ));
        if (failures.length === 1) throw failures[0];
        if (failures.length > 1) {
            throw new AggregateError(
                failures,
                `Failed to settle terminal activation failure for plugin '${pluginId}'`,
            );
        }
    }
    terminalActivationFailureFence = fenceTerminalActivationFailure;
    // Binding can reject an optional plugin. Construct the diagnostic and
    // retirement owners first so that rejection settles before publication.
    if (await refreshDeclaredEventSubscriptionBindings(true)) {
        committedTargetActionInvocations.refresh();
    }

    function mergeActivatedHookHandlers(): void {
        for (const [hookId, handlers] of activatedRegistry.hookHandlersByHookId.entries()) {
            hookHandlersByHookId.set(hookId, projectHookHandlers(handlers));
        }
    }

    async function invokeRequestInterceptor(
        binding: TargetRequestInterceptorBinding,
        request: PluginInterceptedRequest,
        signal: AbortSignal | undefined,
        caller: PluginInvocationServicesSeed,
    ): Promise<PluginInterceptorResult> {
        const lifetime = createPluginInvocationLifetime(
            composePluginConsumerSignal(binding.pluginId, signal),
        );
        const occurrenceId = readCurrentPluginOccurrenceId(binding.pluginId);
        const sourceCustody = readCurrentPluginSourceCustody(binding.pluginId);
        // It works for whom the changed request works. A caller that names no Account can be a guest's,
        // so it stays an unknown Agent caller. A daemon background service names the installed Account.
        const namesAccount = Boolean(caller.requesterAccount || caller.admittedRequesterAccountId
            || readAdmittedActionRequesterAccountId(caller.approvalContext, caller.externalActionContext?.externalActionExecutionAuthorization));
        const seed = Object.freeze({
            plugin: Object.freeze({ id: binding.pluginId, version: binding.pluginVersion }),
            contribution: Object.freeze({
                id: binding.contribution.id,
                qualifiedId: `${binding.pluginId}/requestInterceptors/${binding.contribution.id}`,
            }),
            occurrenceId: binding.occurrenceId,
            ...(occurrenceId ? { occurrenceId } : {}),
            ...(sourceCustody ? { sourceCustody } : {}),
            resolveCurrentPluginMaterializationRef: () =>
                resolveCurrentPluginMaterializationRef(binding.pluginId),
            correlationId: randomUUID(),
            surface: namesAccount ? caller.surface : 'agent' as const,
            ...(caller.approvalContext ? { approvalContext: caller.approvalContext } : {}),
            ...(caller.externalActionContext ? { externalActionContext: caller.externalActionContext } : {}),
            ...(caller.initiatingActionCaller ? { initiatingActionCaller: caller.initiatingActionCaller } : {}),
            ...(caller.admittedRequesterAccountId === undefined ? {} : { admittedRequesterAccountId: caller.admittedRequesterAccountId }),
            ...(caller.requesterAccount ? { requesterAccount: caller.requesterAccount } : {}),
            ...(caller.requesterSavedSecretCustodyWithheld ? { requesterSavedSecretCustodyWithheld: true as const } : {}),
            ...(caller.accountUseRefusal ? { accountUseRefusal: caller.accountUseRefusal } : {}),
            signal: lifetime.signal,
            redactionLifetimeSignal: lifetime.redactionLifetimeSignal,
            isOccurrenceCurrent: () => (
                isPluginConsumerCurrent(binding.pluginId)
                && activatedRegistry.activatedPluginIds.has(binding.pluginId)
            ),
        });
        try {
            const serviceBinding = resolveDeclaredInvocationServiceBinding(seed);
            const services = invocationServiceOwners.createServices(seed, serviceBinding);
            const context: PluginInvocationContext = Object.freeze({
                plugin: seed.plugin,
                contribution: seed.contribution,
                surface: seed.surface,
                invokedAtMs: lifetime.invokedAtMs,
                signal: seed.signal,
                services,
                ui: createPluginInvocationPresentation({
                    currentSession: null,
                    signal: seed.signal,
                    isOccurrenceCurrent: seed.isOccurrenceCurrent,
                }),
            });
            return await Reflect.apply(binding.handler, undefined, [request, context]);
        } finally {
            lifetime.complete();
        }
    }

    async function refreshActivatedConsumersIfChanged(
        previousFacts: typeof activatedRegistry.targetActivationFacts,
    ): Promise<void> {
        const currentFacts = activatedRegistry.targetActivationFacts;
        // Lifecycle facts are immutable and retain their identities until
        // activation or retirement changes them. A repeated warm demand does
        // not publish registrations and must not reconstruct bound consumers.
        if (
            previousFacts.length === currentFacts.length
            && previousFacts.every((fact, index) => fact === currentFacts[index])
        ) return;
        // Lazy activation publishes into the generation-owned registration/fact
        // arrays. Rebuild the complete immutable action index before exposing
        // the activation result so dispatch can never observe a half-published
        // target generation or fall through to the retired legacy path.
        const refreshProjections = () => {
            committedTargetActionInvocations.refresh();
            mergeActivatedHookHandlers();
            refreshAgentRuntimeRegistry();
            refreshSystemToolRegistries();
        };
        // Successful bindings are installed synchronously, including when
        // this is called at the serving-registry publication boundary.
        const settledBindings = refreshDeclaredEventSubscriptionBindings();
        refreshProjections();
        if (await settledBindings) refreshProjections();
    }

    function resolveReleaseLessDeclarationBinding(pluginId: string):
        Parameters<typeof accountStorageHost.claimReleaseLessDeclaration>[0] | null {
        if (scopedActionRuntime || !releaseLessDeclarationsByPluginId.get(pluginId)?.claimsAccountIntent) return null;
        // Publication admits the existing candidate, including dormant targets.
        const occurrenceId = candidateOccurrenceIdsByPluginId.get(pluginId);
        if (!occurrenceId) return null;
        const lifecycle = resolveRuntimeConsumerLifecycle(pluginId);
        return { pluginId, occurrenceId, signal: lifecycle.retirementSignal,
            isOccurrenceCurrent: () => lifecycle.isCurrent()
                && candidateOccurrenceIdsByPluginId.get(pluginId) === occurrenceId };
    }

    async function claimReleaseLessDeclaration(pluginId: string): Promise<void> {
        const binding = resolveReleaseLessDeclarationBinding(pluginId);
        if (binding) await accountStorageHost.claimReleaseLessDeclaration(binding);
    }

    async function publishReleaseLessDeclarationClaims(): Promise<void> {
        if (scopedActionRuntime) return;
        const bindings = [...releaseLessDeclarationsByPluginId.keys()]
            .map(resolveReleaseLessDeclarationBinding).filter(binding => binding !== null);
        const census = declarationCensus;
        declarationCensus = undefined;
        const claims = daemonDeclarationPublication
            ? await accountStorageHost.claimReleaseLessDeclarations(bindings, census, {
                onPrepared: daemonDeclarationPublication.prepared.resolve,
                transportReady: daemonDeclarationPublication.transportReady.promise,
            })
            : await Promise.allSettled(bindings.map(binding => accountStorageHost.claimReleaseLessDeclaration(binding)));
        const failures = claims.flatMap((claim, index) => {
            if (claim.status === 'fulfilled') return [];
            const error: unknown = claim.reason;
            return [new PluginError({
                code: isPluginError(error) ? error.code : 'plugin_account_declaration_publication_failed',
                details: { pluginId: bindings[index]!.pluginId },
            }, { cause: error })];
        });
        if (failures.length > 0) throw new AggregateError(failures, 'Plugin Account declaration publication failed');
    }

    function prepareDaemonDeclarationClaims(): Promise<void> {
        pendingDeclarationClaims ??= publishReleaseLessDeclarationClaims().finally(() => {
            daemonDeclarationPublication?.prepared.resolve();
            pendingDeclarationClaims = undefined;
        });
        return pendingDeclarationClaims;
    }

    async function activateContributionsOnDemand(
        demands: Parameters<typeof activatedRegistry.activateContributionsOnDemand>[0],
        trigger: 'configuration' | 'consumer' = 'consumer',
    ): Promise<Awaited<ReturnType<typeof activatedRegistry.activateContributionsOnDemand>>> {
        const previousFacts = activatedRegistry.targetActivationFacts;
        const results = await activatedRegistry.activateContributionsOnDemand(demands);
        await refreshActivatedConsumersIfChanged(previousFacts);
        // Configuration activation is awaited by daemon restoration. Resource
        // producers can themselves invoke Actions that join that restoration.
        if (trigger === 'consumer') {
            for (const { pluginId } of results) {
                if (activatedRegistry.activatedPluginIds.has(pluginId)) await resourcesOwner?.preparePlugin(pluginId);
            }
        }
        // The External Sessions author service invokes each configured Agent's
        // `resolveSource` leaf while it is built, and that leaf needs this
        // generation's Agent CLI system-tool services. Publish the synchronous
        // registries first so a lazily activated Agent is not rejected with
        // `plugin_agent_cli_system_tool_unavailable`, which would fail the whole
        // current-global service closed for every caller.
        await refreshCurrentGlobalExternalSessionsAuthor();
        const scmDiagnosticsByPluginId = readCurrentScmBackendDiagnostics(results.map((result) => result.pluginId));
        for (const result of results) {
            refreshPluginDiagnostics(result.pluginId, scmDiagnosticsByPluginId);
        }
        for (const demand of demands) {
            if (demand.family !== 'actions') continue;
            const source = authoritativeContributes.automationEligibleEvents?.find(entry =>
                entry.setupAction.identity.pluginId === demand.pluginId
                && entry.setupAction.identity.localId === demand.localId);
            if (!source) continue;
            await claimReleaseLessDeclaration(source.event.identity.pluginId);
            // The mounted Action must settle the watcher the source will hand
            // to Save. Background activation remains independent of this join.
            if (trigger === 'consumer' && resolvedRuntimeRegistryOwner) {
                await params?.settleEventWatcherMaterialization?.(resolvedRuntimeRegistryOwner);
            }
        }
        return results;
    }

    async function acquireAgentCatalogEntry(
        agentId: string,
    ): Promise<ResolvedCatalogEntry | null> {
        const declared = authoritativeContributes.agents.find((agent) => agent.id === agentId);
        if (!declared?.catalogEntry) return null;
        if (!declared.identity) return declared.catalogEntry;
        await activateContributionsOnDemand([{
            pluginId: declared.identity.pluginId,
            family: 'agents',
            localId: declared.identity.localId,
        }]);
        const projected = projectActivatedAgentContributions(
            contributes,
            activatedRegistry,
            (pluginId) => isPluginConsumerCurrent(pluginId),
            params?.resolveManagedServiceSessionBaseUrl,
            params?.resolveManagedServiceSessionClientAccess,
            (input) => resolveAgentPluginSettings(input),
            bindAgentPreflightManagedServices,
            resolveAgentPreflightManagedExecutable,
            resolveAgentPreflightLifecycle,
            agentId,
            params?.agentIsolation,
        );
        return projected.agents.find((agent) => agent.id === agentId)?.catalogEntry ?? null;
    }

    async function activatePluginsForValidation(
        pluginIds: readonly string[],
    ): Promise<Awaited<ReturnType<typeof activatedRegistry.activatePluginsForValidation>>> {
        const previousFacts = activatedRegistry.targetActivationFacts;
        const results = await activatedRegistry.activatePluginsForValidation(pluginIds);
        await refreshActivatedConsumersIfChanged(previousFacts);
        // Resource callbacks can dispatch Actions that await this registry's
        // readiness. Serving demand owns their first read after publication.
        // The External Sessions author service invokes each configured Agent's
        // `resolveSource` leaf while it is built, and that leaf needs this
        // generation's Agent CLI system-tool services. Publish the synchronous
        // registries first so a lazily activated Agent is not rejected with
        // `plugin_agent_cli_system_tool_unavailable`, which would fail the whole
        // current-global service closed for every caller.
        await refreshCurrentGlobalExternalSessionsAuthor();
        const scmDiagnosticsByPluginId = readCurrentScmBackendDiagnostics(results.map((result) => result.pluginId));
        for (const result of results) {
            refreshPluginDiagnostics(result.pluginId, scmDiagnosticsByPluginId);
        }
        return results;
    }

    // Isolating a rejected readiness participant is only half of the contract:
    // an isolated plugin that stays advertised as ready is exactly the fail-open
    // this fence exists to close. The activation owner records the one typed
    // diagnostic and drops the plugin from the activated set; retiring its
    // consumers and settling its activation component here fences and cleans
    // the failed generation while its peers keep serving.
    async function recordPluginActivationFailure(
        pluginId: string,
        failure: Parameters<typeof activatedRegistry.recordPluginActivationFailure>[1],
    ): Promise<void> {
        activatedRegistry.recordPluginActivationFailure(pluginId, failure);
        await fenceTerminalActivationFailure(pluginId);
    }

    async function failServingEventActivation(pluginId: string, error: unknown): Promise<never> {
        if (declaredEventSubscriptionsPublished && isPluginConsumerCurrent(pluginId)) {
            await recordPluginActivationFailure(pluginId, projectPluginFailureText(error));
        }
        throw error;
    }

    async function acquireManagedProviderRuntime(
        ref: PluginContributionRef,
    ): Promise<ResolvedManagedProviderRuntime | null> {
        const provider = (authoritativeContributes.providers ?? []).find((candidate) => (
            candidate.identity.pluginId === ref.pluginId
            && candidate.identity.localId === ref.localId
        ));
        const target = resolveExactActivationTarget(ref.pluginId);
        if (
            !target
            || provider?.definition.managedRuntime?.kind !== 'managed'
        ) return null;

        await activateContributionsOnDemand([{
            pluginId: ref.pluginId,
            family: 'providers',
            localId: ref.localId,
        }]);
        const projected = projectTargetProviderRuntimes({
            providers: Object.freeze([provider]),
            activationTargets: Object.freeze([target]),
            targetRegistrations: activatedRegistry.targetRegistrations.filter((entry) => (
                entry.pluginId === ref.pluginId
                && entry.registration.family === 'providers'
                && entry.registration.localId === ref.localId
            )),
            sourceCustodiesByPluginId: new Map(
                readCurrentPluginSourceCustody(ref.pluginId)
                    ? [[ref.pluginId, readCurrentPluginSourceCustody(ref.pluginId)!]]
                    : [],
            ),
            isRegistrationCurrent: (entry) => (
                isPluginConsumerCurrent(entry.pluginId)
                && activatedRegistry.activatedPluginIds.has(entry.pluginId)
                && readCurrentPluginOccurrenceId(entry.pluginId) === entry.occurrenceId
            ),
        });
        recordProviderProjectionRefusals(ref.pluginId, projected.diagnosticsByPluginId);
        const managedRuntime = projected.providers[0]?.managedRuntime ?? null;
        return managedRuntime?.isCurrent() === true ? managedRuntime : null;
    }

    /**
     * Acquires the exact activation-owned catalog wire formats a Provider
     * contributes. Provider contributions activate on demand, so the catalog
     * probe reaches the plugin through the same demand path the managed runtime
     * uses rather than a second registry.
     */
    async function acquireProviderOperationProjection(
        ref: PluginContributionRef,
        kind: 'catalog' | 'usage' | 'requestCost' | 'batch',
    ): Promise<ResolvedProviderContribution | null> {
        const provider = (authoritativeContributes.providers ?? []).find((candidate) => (
            candidate.identity.pluginId === ref.pluginId
            && candidate.identity.localId === ref.localId
        ));
        const target = resolveExactActivationTarget(ref.pluginId);
        if (
            !target
            || !provider
            || (kind === 'requestCost' || kind === 'batch' ? provider.definition[kind] === undefined
                : (kind === 'catalog' ? readContributedProviderCatalogParserIds : readContributedProviderUsageParserIds)(
                    provider.definition as unknown as Readonly<Record<string, unknown>>,
                ).length === 0)
        ) return null;

        await activateContributionsOnDemand([{
            pluginId: ref.pluginId,
            family: 'providers',
            localId: ref.localId,
        }]);
        const projected = projectTargetProviderRuntimes({
            providers: Object.freeze([provider]),
            activationTargets: Object.freeze([target]),
            targetRegistrations: activatedRegistry.targetRegistrations.filter((entry) => (
                entry.pluginId === ref.pluginId
                && entry.registration.family === 'providers'
                && entry.registration.localId === ref.localId
            )),
            sourceCustodiesByPluginId: new Map(
                readCurrentPluginSourceCustody(ref.pluginId)
                    ? [[ref.pluginId, readCurrentPluginSourceCustody(ref.pluginId)!]]
                    : [],
            ),
            isRegistrationCurrent: (entry) => (
                isPluginConsumerCurrent(entry.pluginId)
                && activatedRegistry.activatedPluginIds.has(entry.pluginId)
                && readCurrentPluginOccurrenceId(entry.pluginId) === entry.occurrenceId
            ),
        });
        recordProviderProjectionRefusals(ref.pluginId, projected.diagnosticsByPluginId);
        return projected.providers[0] ?? null;
    }

    async function acquireProviderCatalogParsers(ref: PluginContributionRef): Promise<ResolvedProviderCatalogParsers | null> {
        const parsers = (await acquireProviderOperationProjection(ref, 'catalog'))?.catalogParsers ?? null;
        return parsers?.isCurrent() === true ? parsers : null;
    }

    async function acquireProviderUsageParsers(ref: PluginContributionRef): Promise<ResolvedProviderUsageParsers | null> {
        const parsers = (await acquireProviderOperationProjection(ref, 'usage'))?.usageParsers ?? null;
        return parsers?.isCurrent() === true ? parsers : null;
    }
    async function acquireProviderRequestCostParser(ref: PluginContributionRef) {
        const parser = (await acquireProviderOperationProjection(ref, 'requestCost'))?.requestCostParser ?? null;
        return parser?.isCurrent() === true ? parser : null;
    }

    async function acquireProviderBatch(ref: PluginContributionRef) {
        const batch = (await acquireProviderOperationProjection(ref, 'batch'))?.batch ?? null;
        return batch?.isCurrent() === true ? batch : null;
    }

    async function runManagedProviderExplicitStart(
        input: ManagedProviderExplicitStartJoinInput,
    ): Promise<ManagedProviderExplicitStartJoinResult> {
        const identity = input.identity;
        const provider = (authoritativeContributes.providers ?? []).find(
            (candidate) => (
                candidate.identity.pluginId === identity.pluginId
                && candidate.identity.localId === identity.localId
            ),
        );
        if (
            !provider
            || provider.definition.managedRuntime?.kind !== 'managed'
            || !resolveExactActivationTarget(identity.pluginId)
        ) {
            return Object.freeze({ status: 'unavailable' as const });
        }
        let operationId: string | null;
        let poolOperationId: string | null = null;
        let purposeBindingsEqualityKey: string;
        try {
            operationId = resolveExplicitManagedProviderOperationClaimId({
                identity,
                machineId: input.machineId,
                sharedGateway: input.sharedGateway,
                ...(input.operationClaim
                    ? { operationClaim: input.operationClaim }
                    : {}),
            });
            if (input.operationClaim?.poolMemberKey) {
                const { poolMemberKey: _member, ...operationClaim } = input.operationClaim;
                poolOperationId = resolveExplicitManagedProviderOperationClaimId({ identity,
                    machineId: input.machineId, sharedGateway: input.sharedGateway, operationClaim });
            }
            purposeBindingsEqualityKey =
                createProviderManagedPurposeBindingsEqualityKeyV1(
                    input.purposeBindings,
                );
        } catch {
            return Object.freeze({ status: 'unavailable' as const });
        }
        if (!operationId) {
            return Object.freeze({ status: 'unavailable' as const });
        }
        let inputCurrent: boolean;
        try {
            inputCurrent = input.isCurrent() === true;
        } catch {
            inputCurrent = false;
        }
        if (!inputCurrent) {
            return Object.freeze({ status: 'not_current' as const });
        }
        const declaration = resolveProviderManagedRuntimeFromContributionV1({
            implementationIdentity: identity,
            definition: { ...provider.definition, managedRuntime: provider.definition.managedRuntime },
            connectedAccountDeclarations: provider.connectedAccountDeclarations,
        });
        const sharedProvider = input.sharedGateway !== undefined && isSharedProviderAdmission(
            declaration, input.purposeBindings, qualifyManagedProviderRequestAuthUses(identity, declaration),
        );
        const operationOwner = sharedProvider ? projectManagedServicesOwner : daemonManagedServicesOwner;
        const operationOccurrenceId = readCurrentPluginOccurrenceId(identity.pluginId)!;
        const operationSource = readCurrentPluginSourceCustody(identity.pluginId);
        // Runtime acquisition has one owner: the public managed Provider lifecycle
        // coordinator invoked by `input.establish`. Pre-acquiring it here made a
        // permanently missing/integrity-rejected runtime collapse into the joiner's
        // generic `unavailable` result before that coordinator could return its
        // existing `managed_provider_runtime_unavailable` outcome. The registry
        // generation itself is already the exact SVC09 operation generation; this
        // closure only fences that admitted generation and the caller authority.
        // Activation is demanded by acquisition, not a precondition for demand.
        const readsOperationCurrent = (): boolean => {
            try {
                return input.isCurrent() === true
                    && (sharedProvider && isRetainedPhysicalSourceCurrent && operationSource
                        ? isRetainedPhysicalSourceCurrent(identity.pluginId, operationOccurrenceId, operationSource)
                        : isPluginConsumerCurrent(identity.pluginId)
                            && isCurrentPluginOccurrence(identity.pluginId, operationOccurrenceId));
            } catch {
                return false;
            }
        };
        if (!readsOperationCurrent()) {
            return Object.freeze({ status: 'not_current' as const });
        }
        return await operationOwner.runManagedProviderExplicitStart({
            ...(input.existingOnly ? { existingOnly: true as const } : {}),
            ...(sharedProvider ? { sharedProvider: true as const } : {}),
            ...(input.retirementGroup ? { retirementGroup: input.retirementGroup } : {}),
            operationId,
            ...(poolOperationId ? { poolOperationId } : {}),
            pluginId: identity.pluginId,
            contributionQualifiedId:
                `${identity.pluginId}/providers/${identity.localId}`,
            occurrenceId: operationOccurrenceId,
            purposeBindingsEqualityKey,
            ...(input.signal ? { signal: input.signal } : {}),
            lifecycleKind: input.operationClaim
                ? 'providerBroker'
                : 'publicExplicitStart',
            ...(input.revalidateRetainedCurrentness
                ? {
                    revalidateRetainedCurrentness:
                        input.revalidateRetainedCurrentness,
                }
                : {}),
            isCurrent: readsOperationCurrent,
            establish: input.establish,
        });
    }

    async function retireManagedProviderExplicitStart(input: Readonly<{
        identity: PluginContributionRef;
        machineId: string;
        sharedGateway?: SharedManagedProviderGatewayBinding;
        operationClaim?: Extract<
            ManagedProviderRuntimeOperationClaim,
            { kind: 'providerBroker' }
        >;
    }>): Promise<boolean> {
        const operationId = resolveExplicitManagedProviderOperationClaimId(
            input,
        );
        if (!operationId) return false;
        const claim = {
                operationId,
                pluginId: input.identity.pluginId,
                contributionQualifiedId:
                    `${input.identity.pluginId}/providers/${input.identity.localId}`,
            };
        const ordinary = await daemonManagedServicesOwner.retireManagedProviderExplicitStart(claim);
        return projectManagedServicesOwner === daemonManagedServicesOwner ? ordinary
            : await projectManagedServicesOwner.retireManagedProviderExplicitStart(claim) || ordinary;
    }

    async function retireManagedProviderExternalApiKey(input: Readonly<{
        identity: PluginContributionRef;
        externalApiKeyId: string;
        operationId: string;
    }>): Promise<boolean> {
        const operationId = createManagedProviderBrokerOperationClaimId({
            identity: input.identity,
            operationKind: 'external_api_key',
            operationIdentity: JSON.stringify([input.externalApiKeyId, input.operationId]),
        });
        if (!operationId) return false;
        const claim = {
            operationId,
            pluginId: input.identity.pluginId,
            contributionQualifiedId:
                `${input.identity.pluginId}/providers/${input.identity.localId}`,
        };
        const ordinary = await daemonManagedServicesOwner.retireManagedProviderExplicitStart(claim);
        return projectManagedServicesOwner === daemonManagedServicesOwner ? ordinary
            : await projectManagedServicesOwner.retireManagedProviderExplicitStart(claim) || ordinary;
    }

    async function revalidateManagedProviderExplicitStarts(
        signal?: AbortSignal,
        selector?: Parameters<typeof retireManagedProviderExplicitStart>[0],
        invalidation?: ProviderBrokerRetainedCurrentnessInvalidation,
    ): Promise<number> {
        signal?.throwIfAborted();
        const operationId = selector
            ? resolveExplicitManagedProviderOperationClaimId(selector)
            : null;
        if (selector && !operationId) return 0;
        const claim = selector && operationId ? {
            operationId,
            pluginId: selector.identity.pluginId,
            contributionQualifiedId:
                `${selector.identity.pluginId}/providers/${selector.identity.localId}`,
        } : undefined;
        const ordinary = await daemonManagedServicesOwner.revalidateManagedProviderExplicitStarts(signal, claim, invalidation);
        return ordinary + (projectManagedServicesOwner === daemonManagedServicesOwner ? 0
            : await projectManagedServicesOwner.revalidateManagedProviderExplicitStarts(signal, claim, invalidation));
    }

    async function retireManagedProviderExplicitStarts(
        lifecycleKind: 'publicExplicitStart' | 'providerBroker',
    ): Promise<number> {
        const ordinary = await daemonManagedServicesOwner.retireManagedProviderExplicitStarts(lifecycleKind);
        return ordinary + (projectManagedServicesOwner === daemonManagedServicesOwner ? 0
            : await projectManagedServicesOwner.retireManagedProviderExplicitStarts(lifecycleKind));
    }

    type ManagedProviderInvocationPreparation = Readonly<{
            accountAuthority?: ManagedProviderInvocationAccountAuthority;
            identity: PluginContributionRef;
            purposeBindings: QualifiedConnectedAccountPurposeBindingsV1;
            memberPools?: QualifiedConnectedAccountPurposeBindingsV1['bindings'];
            bindingSelections?: readonly import('@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner').ConnectedAccountPurposeBindingIntentSelection[];
            modelCatalogs?: import('./invocation/services/managedServicesAdapter').ManagedProviderRuntimeInvocationBinding['modelCatalogs'];
            operationClaim?: Exclude<ManagedProviderRuntimeOperationClaim, { kind: 'sessionDemand' }>
                | Pick<Extract<ManagedProviderRuntimeOperationClaim, { kind: 'sessionDemand' }>, 'kind' | 'sessionId' | 'runtimeBindingBasis'>;
            sharedGateway?: SharedManagedProviderGatewayBinding;
            retained?: Readonly<{
                declaration: ReturnType<
                    typeof resolveProviderManagedRuntimeDeclarationV1
                >;
                pluginVersion: string;
                occurrenceId: string;
                sourceCustody: PluginSourceCustody;
                manifestAuthority:
                    'external' | 'bundled_first_party';
                requiredHostAccess:
                    readonly import('@happier-dev/protocol')
                        .PluginHostAccessRequestV2[];
                operationClaimId: string;
                sessionId: string;
            }>;
            signal: AbortSignal;
            isCurrent(): boolean;
        }>;
    async function createManagedProviderRuntimeInvocationServicesInternal(
        input: ManagedProviderInvocationPreparation,
        preparation: 'bootstrapOnly',
    ): Promise<ResolvedManagedProviderRuntimeInvocationServices['bootstrap'] | null>;
    async function createManagedProviderRuntimeInvocationServicesInternal(
        input: ManagedProviderInvocationPreparation,
    ): Promise<ResolvedManagedProviderRuntimeInvocationServices | null>;
    async function createManagedProviderRuntimeInvocationServicesInternal(
        input: ManagedProviderInvocationPreparation,
        preparation?: 'bootstrapOnly',
    ): Promise<ResolvedManagedProviderRuntimeInvocationServices | ResolvedManagedProviderRuntimeInvocationServices['bootstrap'] | null> {
        const refuse = (predicate: ManagedProviderRefusalPredicate<'runtime_invocation_preparation'>): null => {
            if (!input.retained && input.operationClaim?.kind === 'sessionDemand') {
                throw createManagedProviderAuthorityError('runtime_invocation_preparation', predicate);
            }
            return null;
        };
        const target = input.retained
            ? null
            : resolveExactActivationTarget(input.identity.pluginId);
        const targetProvider = target?.manifest.contributes.providers.find(
            (candidate) => candidate.id === input.identity.localId,
        );
        const declaration = input.retained?.declaration
            ?? (targetProvider?.managedRuntime ? resolveProviderManagedRuntimeFromContributionV1({
                implementationIdentity: input.identity,
                definition: { ...targetProvider, managedRuntime: targetProvider.managedRuntime },
            }) : null);
        if (!declaration) return refuse('managed_declaration');
        if (input.signal.aborted) return refuse('initial_abort');
        if (input.sharedGateway) {
            const binding = input.sharedGateway;
            const [origin, credentials] = await Promise.all([
                params?.resolveCurrentMachineExecutionOriginContext?.(
                    input.signal,
                ).catch(() => null),
                (input.accountAuthority?.readCredentials ?? readSessionCredentials)().catch(() => null),
            ]);
            const sessionClaim = input.operationClaim?.kind === 'sessionDemand'
                ? input.operationClaim
                : null;
            if (!origin) return refuse('gateway_origin_unavailable');
            if (!credentials) return refuse('gateway_account_authority_unavailable');
            if (input.signal.aborted) return refuse('gateway_abort');
            if (!input.isCurrent()) return refuse('gateway_session_currentness');
            if (origin.serverIdentityId !== binding.homeId) return refuse('gateway_home_mismatch');
            if (origin.machineId !== binding.machineId) return refuse('gateway_machine_mismatch');
            if (readAccountIdFromToken(credentials.token) !== binding.accountId) return refuse('gateway_account_mismatch');
            if (Object.values(binding).some((value) => value.length === 0 || value.trim() !== value)) {
                return refuse('gateway_binding_shape');
            }
            if (sessionClaim && sessionClaim.sessionId !== binding.consumerId) return refuse('gateway_consumer_mismatch');
            if (sessionClaim && sessionClaim.runtimeBindingBasis.connectionId !== binding.connectionId) {
                return refuse('gateway_connection_mismatch');
            }
        }
        const purposeBindings = input.retained
            ? input.purposeBindings
            : QualifiedConnectedAccountPurposeBindingsV1Schema.parse(input.purposeBindings);
        if (!input.retained && input.operationClaim?.kind === 'sessionDemand') {
            const basis = ProviderRuntimeBindingBasisV1Schema.safeParse(input.operationClaim.runtimeBindingBasis);
            if (!basis.success) return refuse('session_binding_schema');
            if (basis.data.deployment.kind !== 'managedLocal') return refuse('session_binding_deployment');
            const deployment = basis.data.deployment;
            const endpoint = targetProvider?.endpointTemplates.find(candidate => candidate.id === basis.data.endpoint.endpointTemplateId);
            if (createProviderManagedRuntimeBindingEqualityKeyV1(deployment)
                !== createProviderManagedRuntimeBindingEqualityKeyV1({
                    implementationIdentity: input.identity,
                    managedRuntime: declaration,
                    purposeBindings,
                })) return refuse('session_binding_equality');
            if (!declaration.endpointTemplateIds.includes(basis.data.endpoint.endpointTemplateId)) return refuse('session_endpoint_id');
            if (endpoint?.protocol !== basis.data.endpoint.protocol) return refuse('session_endpoint_protocol');
        }
        const declarationsByPurpose = new Map(
            declaration.connectedAccounts.map((entry) => [
                entry.purpose,
                entry,
            ]),
        );
        const bindingPurposeKeys = new Set<string>();
        for (const binding of purposeBindings.bindings) {
            const entry = declarationsByPurpose.get(binding.purpose.purpose);
            const targetService = binding.target.kind === 'account'
                ? binding.target.account.service
                : binding.target.service;
            const purposeKey = qualifiedPurposeKey(binding.purpose);
            if (
                binding.purpose.consumer.pluginId !== input.identity.pluginId
                || binding.purpose.consumer.localId !== input.identity.localId
                || !entry
                || entry.service.pluginId !== targetService.pluginId
                || entry.service.localId !== targetService.localId
                || bindingPurposeKeys.has(purposeKey)
            ) return refuse('purpose_binding_identity_or_duplicate');
            bindingPurposeKeys.add(purposeKey);
        }
        if (declaration.connectedAccounts.some((entry) => (
            entry.required === true
            && !purposeBindings.bindings.some((binding) => (
                binding.purpose.purpose === entry.purpose
            ))
        ))) return refuse('required_purpose_binding');
        const purposes = Object.freeze(
            declaration.connectedAccounts.map((entry) => Object.freeze({
                consumer: Object.freeze({
                    pluginId: input.identity.pluginId,
                    localId: input.identity.localId,
                }),
                purpose: entry.purpose,
            })),
        );
        const qualifiedRequestAuthUses = qualifyManagedProviderRequestAuthUses(input.identity, declaration);
        const declaredSharingEligible = input.sharedGateway !== undefined
            && isSharedProviderAdmission(declaration, purposeBindings, qualifiedRequestAuthUses);
        // A shared Gateway is supervised by this daemon. A retained claim
        // can keep its old occurrence only as the consumer's identity.
        const activeRuntime = !input.retained || declaredSharingEligible
            ? await acquireManagedProviderRuntime(input.identity)
            : null;
        if (declaredSharingEligible && (!activeRuntime || (
            input.retained && !pluginSourceCustodyEqual(activeRuntime.sourceCustody, input.retained.sourceCustody)
        ))) return refuse('shared_runtime_source');
        const runtime = activeRuntime ?? (input.retained
            ? Object.freeze({
                activationOccurrenceId: input.retained.occurrenceId,
                sourceCustody: input.retained.sourceCustody,
                isCurrent: input.isCurrent,
            })
            : null);
        if (!runtime) return refuse('managed_runtime');
        const activeProviderRegistration = input.retained
            ? null
            : activatedRegistry.targetRegistrations.find((entry) => (
                entry.pluginId === input.identity.pluginId
                && entry.occurrenceId === runtime.activationOccurrenceId
                && entry.registration.family === 'providers'
                && entry.registration.localId === input.identity.localId
            ));
        const admittedProvider = input.retained ?? activeProviderRegistration;
        if (!admittedProvider) return refuse('active_provider_registration');
        const { manifestAuthority } = admittedProvider;
        const readsInvocationCurrent = (): boolean => {
            try {
                return !input.signal.aborted
                    && input.isCurrent() === true
                    && (declaredSharingEligible && isRetainedPhysicalSourceCurrent
                        ? isRetainedPhysicalSourceCurrent(input.identity.pluginId, runtime.activationOccurrenceId, runtime.sourceCustody)
                        : runtime.isCurrent() === true
                            && (input.retained !== undefined || isPluginConsumerCurrent(input.identity.pluginId)));
            } catch {
                return false;
            }
        };
        if (!readsInvocationCurrent()) return refuse('invocation_currentness');
        const operationClaimId = input.retained?.operationClaimId ?? (() => {
            if (!input.operationClaim) {
                return `managed-provider-bounded:${randomUUID()}`;
            }
            if (input.operationClaim.kind === 'explicitStart') {
                return createExplicitManagedProviderOperationClaimId(
                    input.identity,
                    input.operationClaim.machineId,
                    input.sharedGateway,
                );
            }
            if (input.operationClaim.kind === 'providerBroker') {
                return resolveExplicitManagedProviderOperationClaimId({
                    identity: input.identity,
                    machineId: '',
                    operationClaim: input.operationClaim,
                    sharedGateway: input.sharedGateway,
                });
            }
            const sessionId = input.operationClaim.sessionId.trim();
            // The runner carries an opaque bounded ID, not this variable-size
            // source/placement tuple. Retained invocations keep their issued ID.
            return sessionId
                ? `managed-provider-session-demand:${createHash('sha256').update(JSON.stringify([
                    'managed-provider-session-demand',
                    sessionId,
                    input.identity.pluginId,
                    input.identity.localId,
                    runtime.activationOccurrenceId,
                    readCurrentPluginSourceCustody(
                        input.identity.pluginId,
                    ),
                    manifestAuthority,
                    ...(input.sharedGateway ? [input.sharedGateway] : []),
                ])).digest('hex')}`
                : null;
        })();
        if (!operationClaimId) return refuse('operation_claim_id');
        const bootstrapOccurrenceId = input.retained?.occurrenceId
            ?? readCurrentPluginOccurrenceId(input.identity.pluginId);
        const bootstrapSourceCustody = input.retained?.sourceCustody
            ?? readCurrentPluginSourceCustody(input.identity.pluginId);
        if (!bootstrapOccurrenceId) return refuse('bootstrap_occurrence');
        if (!bootstrapSourceCustody) return refuse('bootstrap_source');
        if (preparation === 'bootstrapOnly') {
            // A peer attests its current source, but borrows execution and
            // request-auth custody from the hub. Development source admission
            // is valid here too; retained reconstruction has its own attestation.
            if (!readsInvocationCurrent()) return refuse('bootstrap_currentness');
            return Object.freeze({
                identity: Object.freeze({ ...input.identity }),
                occurrenceId: bootstrapOccurrenceId,
                sourceCustody: bootstrapSourceCustody,
                manifestAuthority,
                operationClaimId,
                requestAuth: null,
            });
        }
        const lifetime = createPluginInvocationLifetime(
            input.retained || declaredSharingEligible
                ? input.signal
                : composePluginConsumerSignal(
                    input.identity.pluginId,
                    input.signal,
                ),
        );
        let operationAuthority: Awaited<ReturnType<
            ManagedProviderOperationAuthority['activate']
        >> | null = null;
        if (purposes.length > 0) {
            const authority = input.accountAuthority?.operationAuthority ?? params?.managedProviderOperationAuthority;
            if (!authority) {
                lifetime.complete();
                return refuse('operation_authority');
            }
            const modelSourceSessionId = input.retained?.sessionId
                ?? (input.operationClaim?.kind === 'sessionDemand' ? input.operationClaim.sessionId : undefined);
            try {
                operationAuthority =
                    await authority.activate({
                        identity: input.identity,
                        operationId: operationClaimId,
                        ...(modelSourceSessionId ? { modelSourceSessionId } : {}),
                        purposes,
                        purposeBindings,
                        ...(input.memberPools ? { memberPools: input.memberPools } : {}),
                        ...(input.bindingSelections ? { bindingSelections: input.bindingSelections } : {}),
                        requestAuthUses: qualifiedRequestAuthUses,
                        isCurrent: readsInvocationCurrent,
                    });
            } catch (error) {
                lifetime.complete();
                throw error;
            }
        }
        const requestAuth = operationAuthority?.requestAuth ?? null;
        // A contribution can use ordinary Provider credentials as well as
        // connected subscriptions. Only admitted request-auth purposes select
        // shared consumer custody; an opt-in or placement alone is not enough.
        const sharingEligible = isSharedProviderAdmission(declaration, purposeBindings, requestAuth?.qualifiedRequestAuthUses ?? []);
        const sharedGateway = sharingEligible ? input.sharedGateway : undefined;
        // A Team Connected Account/Pool source has no Provider Connection.
        // Its admitted broker operation already owns process and request-auth
        // custody; only connection-backed callers require a shared placement.
        if (sharingEligible && !sharedGateway && input.operationClaim?.kind !== 'providerBroker') {
            lifetime.complete();
            await operationAuthority?.cleanup().catch(() => undefined);
            return refuse('shared_gateway_binding');
        }
        const readsPhysicalOccurrenceCurrent = (): boolean => {
            try {
                if (isRetainedPhysicalSourceCurrent) return isRetainedPhysicalSourceCurrent(
                    input.identity.pluginId, runtime.activationOccurrenceId, runtime.sourceCustody,
                );
                const source = readCurrentPluginSourceCustody(input.identity.pluginId);
                return isPluginConsumerCurrent(input.identity.pluginId)
                    && isCurrentPluginOccurrence(input.identity.pluginId, runtime.activationOccurrenceId)
                    && source !== null && source !== undefined
                    && pluginSourceCustodyEqual(source, runtime.sourceCustody);
            } catch {
                return false;
            }
        };
        const seed = Object.freeze({
            plugin: Object.freeze({
                id: input.identity.pluginId,
                version: input.retained?.pluginVersion
                    ?? target!.manifest.version,
            }),
            contribution: Object.freeze({
                id: input.identity.localId,
                qualifiedId:
                    `${input.identity.pluginId}/providers/${input.identity.localId}`,
            }),
            occurrenceId: runtime.activationOccurrenceId,
            sourceCustody: runtime.sourceCustody,
            correlationId: randomUUID(),
            surface: 'cli' as const,
            signal: lifetime.signal,
            redactionLifetimeSignal: lifetime.redactionLifetimeSignal,
            isOccurrenceCurrent: readsInvocationCurrent,
        });
        const storePaths = resolvePluginStorePaths({
            happyHomeDir: params?.happyHomeDir,
        });
        const services = invocationServiceOwners
            .createManagedProviderRuntimeInvocationServices(seed, {
                ...(input.accountAuthority ? { connectedAccountsOwner: input.accountAuthority.connectedAccountsOwner } : {}),
                filesystemRoots: Object.freeze({
                    pluginData: join(
                        storePaths.storageDir,
                        input.identity.pluginId,
                        'fs',
                    ),
                    workspace: join(
                        storePaths.storageDir,
                        input.identity.pluginId,
                        'fs',
                    ),
                    projects: new Map(),
                }),
                managedProviderRuntime: Object.freeze({
                    realm: 'managedProviderStart' as const,
                    providerLocalId: input.identity.localId,
                    operationClaimId,
                    ...(input.modelCatalogs ? { modelCatalogs: input.modelCatalogs } : {}),
                    ...(sharedGateway ? { sharedGateway, isPhysicalOccurrenceCurrent: readsPhysicalOccurrenceCurrent } : {}),
                    requestAuth,
                    isCurrent: readsInvocationCurrent,
                }),
                ...(operationAuthority?.exactPurposeBindingSubjectId
                    ? {
                        exactPurposeBindingSubjectId:
                            operationAuthority.exactPurposeBindingSubjectId,
                    }
                    : {}),
                hostAccessRequests: Object.freeze([
                    ...(input.retained?.requiredHostAccess
                        ?? target!.manifest.hostAccess.required)
                        .filter((request) => (
                            request.capability === 'process'
                        ))
                        .map((request) => Object.freeze({
                            request,
                            required: true,
                        })),
                    ...projectConnectedAccountPurposeDeclarationsToHostAccess(
                        declaration.connectedAccounts ?? [],
                    ),
                ]),
            });
        if (!services) {
            lifetime.complete();
            await operationAuthority?.cleanup().catch(() => undefined);
            return refuse('invocation_service_availability');
        }
        let cleaned = false;
        let cleanupPromise: Promise<void> | null = null;
        let lifetimeCompleted = false;
        let operationAuthorityCleaned = operationAuthority === null;
        const invocation = {
            ...services,
            materializeManagedProviderAgentBinding:
                (sharedGateway ? projectManagedServicesOwner : daemonManagedServicesOwner).materializeManagedProviderAgentBinding,
            bootstrap: Object.freeze({
                identity: Object.freeze({ ...input.identity }),
                occurrenceId: bootstrapOccurrenceId,
                sourceCustody: bootstrapSourceCustody,
                manifestAuthority,
                operationClaimId,
                requestAuth: requestAuth
                    ? Object.freeze({
                        capabilityPath: requestAuth.capabilityPath,
                        requestAuthUses:
                            requestAuth.requestAuthUses,
                    })
                    : null,
            }),
            async cleanup() {
                if (cleaned) return;
                if (cleanupPromise) return await cleanupPromise;
                const attempt = (async () => {
                    if (!lifetimeCompleted) {
                        lifetime.complete();
                        lifetimeCompleted = true;
                    }
                    if (!operationAuthorityCleaned) {
                        await operationAuthority!.cleanup();
                        operationAuthorityCleaned = true;
                    }
                    cleaned = true;
                })();
                cleanupPromise = attempt;
                try {
                    await attempt;
                } finally {
                    if (!cleaned && cleanupPromise === attempt) {
                        cleanupPromise = null;
                    }
                }
            },
        };
        return Object.freeze(sharedGateway && activeRuntime
            ? { ...invocation, lifetime: 'sharedConsumer' as const, sharedGatewayRuntime: activeRuntime }
            : invocation);
    }

    async function createManagedProviderRuntimeInvocationServices(
        input: Readonly<{
            accountAuthority?: ManagedProviderInvocationAccountAuthority;
            identity: PluginContributionRef;
            purposeBindings: QualifiedConnectedAccountPurposeBindingsV1;
            memberPools?: QualifiedConnectedAccountPurposeBindingsV1['bindings'];
            bindingSelections?: readonly import('@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner').ConnectedAccountPurposeBindingIntentSelection[];
            modelCatalogs?: import('./invocation/services/managedServicesAdapter').ManagedProviderRuntimeInvocationBinding['modelCatalogs'];
            operationClaim?: ManagedProviderRuntimeOperationClaim;
            sharedGateway?: SharedManagedProviderGatewayBinding;
            signal: AbortSignal;
            isCurrent(): boolean;
        }>,
    ): Promise<ResolvedManagedProviderRuntimeInvocationServices | null> {
        const invocation =
            await createManagedProviderRuntimeInvocationServicesInternal(
            input,
        );
        if (!invocation || input.operationClaim?.kind !== 'sessionDemand') {
            return invocation;
        }
        // The preparation owner validated this exact basis before acquiring
        // any request-auth or managed-service authority.
        const runtimeBindingBasis = input.operationClaim.runtimeBindingBasis;
        if (invocation.lifetime === 'sharedConsumer') return invocation;
        const scope: RetainedManagedProviderRuntimeInvocationScope =
            Object.freeze({
                sessionId: input.operationClaim.sessionId,
                runtimeBindingBasis,
                identity: invocation.bootstrap.identity,
                occurrenceId: invocation.bootstrap.occurrenceId,
                sourceCustody: invocation.bootstrap.sourceCustody,
                manifestAuthority:
                    invocation.bootstrap.manifestAuthority,
                operationClaimId:
                    invocation.bootstrap.operationClaimId,
            });
        let custody: ManagedProviderSessionCustodyBinding;
        try {
            custody = await input.operationClaim.bindSessionCustody(
                scope,
                invocation.managedServices.dependencies,
            );
        } catch {
            await Promise.resolve(invocation.cleanup())
                .catch(() => undefined);
            throw createManagedProviderAuthorityError('runtime_invocation_preparation', 'session_custody');
        }
        let cleaned = false;
        let cleanupPromise: Promise<void> | null = null;
        let custodyCleaned = custody.cleanup === undefined;
        let invocationCleaned = false;
        return Object.freeze({
            ...invocation,
            managedServices: custody.managedServices,
            projectEndpointAccess:
                custody.projectEndpointAccess,
            adoptService: custody.adoptService,
            async cleanup() {
                if (cleaned) return;
                if (cleanupPromise) return await cleanupPromise;
                const attempt = (async () => {
                    const outcomes = await Promise.allSettled([
                        (async () => {
                            if (custodyCleaned) return;
                            await custody.cleanup!();
                            custodyCleaned = true;
                        })(),
                        (async () => {
                            if (invocationCleaned) return;
                            await invocation.cleanup();
                            invocationCleaned = true;
                        })(),
                    ]);
                    const failures = outcomes.flatMap((outcome) =>
                        outcome.status === 'rejected'
                            ? [outcome.reason]
                            : []);
                    if (failures.length === 1) throw failures[0];
                    if (failures.length > 1) {
                        throw new AggregateError(
                            failures,
                            'Managed Provider Session custody cleanup failed',
                        );
                    }
                    cleaned = true;
                })();
                cleanupPromise = attempt;
                try {
                    await attempt;
                } finally {
                    if (!cleaned && cleanupPromise === attempt) {
                        cleanupPromise = null;
                    }
                }
            },
        });
    }

    async function prepareManagedProviderSessionBootstrap(
        input: ManagedProviderSessionBootstrapPreparation,
    ): Promise<ResolvedManagedProviderRuntimeInvocationServices['bootstrap'] | null> {
        const refuse = (predicate: ManagedProviderRefusalPredicate<'peer_bootstrap'>): null => {
            if (!input.retainedScope) throw createManagedProviderAuthorityError('peer_bootstrap', predicate);
            return null;
        };
        if (input.sessionId.trim() !== input.sessionId || !input.sessionId) return refuse('session_id');
        if (input.signal.aborted) return refuse('initial_abort');
        if (!input.isCurrent()) return refuse('session_currentness');
        const basis = input.retainedScope
            ? input.runtimeBindingBasis
            : ProviderRuntimeBindingBasisV1Schema.safeParse(input.runtimeBindingBasis).data;
        if (!basis) return refuse('session_binding_schema');
        if (basis.deployment.kind !== 'managedLocal') return refuse('session_binding_deployment');
        const deployment = basis.deployment;
        const current = await acquireManagedProviderRuntime(deployment.implementationIdentity);
        if (!current) return refuse('managed_runtime');
        if (!current.isCurrent()) return refuse('runtime_currentness');
        let retained: ManagedProviderInvocationPreparation['retained'];
        if (input.retainedScope) {
            const scope = input.retainedScope;
            // A replacement daemon has its own activation occurrence. Keep the
            // runner's claim and attest its exact source in this registry.
            if (scope.sessionId !== input.sessionId
                || !isDeepStrictEqual(scope.runtimeBindingBasis, basis)
                || buildQualifiedPluginContributionKey(scope.identity)
                    !== buildQualifiedPluginContributionKey(deployment.implementationIdentity)
                || !isDeepStrictEqual(scope.sourceCustody, current.sourceCustody)) return null;
            const attested = await attestRetainedManagedProvider({
                paths: resolvePluginStorePaths({ happyHomeDir: params?.happyHomeDir }),
                sessionId: scope.sessionId,
                identity: scope.identity,
                occurrenceId: scope.occurrenceId,
                sourceCustody: scope.sourceCustody,
                manifestAuthority: scope.manifestAuthority,
                runnerSnapshotIdentity: scope.runnerSnapshotIdentity,
                runtimeBindingBasis: basis,
            });
            if (!attested) return null;
            retained = Object.freeze({
                declaration: attested.declaration,
                pluginVersion: attested.pluginVersion,
                occurrenceId: attested.occurrenceId,
                sourceCustody: attested.sourceCustody,
                manifestAuthority: attested.manifestAuthority,
                requiredHostAccess: attested.requiredHostAccess,
                operationClaimId: scope.operationClaimId,
                sessionId: scope.sessionId,
            });
        }
        const bootstrap = await createManagedProviderRuntimeInvocationServicesInternal({
            identity: deployment.implementationIdentity,
            purposeBindings: deployment.purposeBindings,
            operationClaim: { kind: 'sessionDemand', sessionId: input.sessionId, runtimeBindingBasis: basis },
            ...(retained ? { retained } : {}),
            signal: input.signal,
            isCurrent: () => input.isCurrent() && current.isCurrent(),
        }, 'bootstrapOnly');
        if (input.signal.aborted) return refuse('final_abort');
        if (!input.isCurrent()) return refuse('final_session_currentness');
        if (!current.isCurrent()) return refuse('final_runtime_currentness');
        return bootstrap;
    }

    async function createRetainedManagedProviderRuntimeInvocationServices(
        input: Readonly<{
            scope: RetainedManagedProviderRuntimeInvocationScope;
            sharedGateway?: SharedManagedProviderGatewayBinding;
            accountAuthority?: ManagedProviderInvocationAccountAuthority;
            modelCatalogs?: import('./invocation/services/managedServicesAdapter').ManagedProviderRuntimeInvocationBinding['modelCatalogs'];
            signal: AbortSignal;
            isCurrent(): boolean;
            readAdoptedPublicOutcome():
                Promise<ManagedProviderAdoptedPublicOutcome | null>;
            revalidatePolicy(): Promise<boolean>;
        }>,
    ): Promise<ResolvedManagedProviderRuntimeInvocationServices | null> {
        if (input.signal.aborted || !input.isCurrent()) return null;
        let adoptedPublicOutcome: ManagedProviderAdoptedPublicOutcome | null = null;
        try {
            const candidate = input.sharedGateway
                ? null
                : await input.readAdoptedPublicOutcome();
            if (
                !input.sharedGateway && (!candidate
                || candidate.operationClaimId
                    !== input.scope.operationClaimId
                || candidate.serviceId.trim().length === 0
                || candidate.endpointAccess !== 'runnerProjected'
                || candidate.endpointTemplateIds.length === 0
                || new Set(candidate.endpointTemplateIds).size
                    !== candidate.endpointTemplateIds.length
                || candidate.endpoints.length
                    !== candidate.endpointTemplateIds.length
                || candidate.endpoints.some((endpoint, index) => (
                    endpoint.endpointTemplateId
                        !== candidate.endpointTemplateIds[index]
                    || !endpoint.servicePath.startsWith('/')
                )))
            ) return null;
            adoptedPublicOutcome = candidate ? Object.freeze({
                ...candidate,
                endpointTemplateIds: Object.freeze([
                    ...candidate.endpointTemplateIds,
                ]),
                endpoints: Object.freeze(candidate.endpoints.map(
                    (endpoint) => Object.freeze({ ...endpoint }),
                )),
            }) : null;
        } catch {
            return null;
        }
        if (await input.revalidatePolicy() !== true) return null;
        const scope = input.scope;
        const retainedProvider = await attestRetainedManagedProvider({
            paths: resolvePluginStorePaths({ happyHomeDir: params?.happyHomeDir }),
            sessionId: scope.sessionId,
            identity: scope.identity,
            occurrenceId: scope.occurrenceId,
            sourceCustody: scope.sourceCustody,
            manifestAuthority: scope.manifestAuthority,
            runnerSnapshotIdentity: scope.runnerSnapshotIdentity,
            runtimeBindingBasis: scope.runtimeBindingBasis,
        });
        if (
            !retainedProvider
            || (adoptedPublicOutcome && !adoptedPublicOutcome.endpointTemplateIds.includes(
                retainedProvider.runtimeBindingBasis.endpoint.endpointTemplateId,
            ))
            || (input.sharedGateway && (
                retainedProvider.declaration.sharing !== 'connectionMachine'
                || input.sharedGateway.consumerId !== scope.sessionId
                || input.sharedGateway.connectionId
                    !== retainedProvider.runtimeBindingBasis.connectionId
            ))
        ) return null;
        if (!input.isCurrent()) return null;
        const invocation =
            await createManagedProviderRuntimeInvocationServicesInternal({
                identity: retainedProvider.identity,
                purposeBindings:
                    retainedProvider.runtimeBindingBasis.deployment.purposeBindings,
                ...(input.sharedGateway ? { sharedGateway: input.sharedGateway } : {}),
                ...(input.accountAuthority ? { accountAuthority: input.accountAuthority } : {}),
                ...(input.modelCatalogs === undefined ? {} : { modelCatalogs: input.modelCatalogs }),
                retained: Object.freeze({
                    declaration: retainedProvider.declaration,
                    pluginVersion: retainedProvider.pluginVersion,
                    occurrenceId: retainedProvider.occurrenceId,
                    sourceCustody: retainedProvider.sourceCustody,
                    manifestAuthority: retainedProvider.manifestAuthority,
                    requiredHostAccess:
                        retainedProvider.requiredHostAccess,
                    operationClaimId: scope.operationClaimId,
                    sessionId: scope.sessionId,
                }),
                signal: input.signal,
                isCurrent: input.isCurrent,
            });
        if (!invocation) return null;
        try {
            if (!input.signal.aborted && input.isCurrent()) return invocation;
        } catch { /* An unavailable currentness check retires this invocation. */ }
        try {
            await invocation.cleanup();
        } catch {
            try { logger.warn('[PLUGIN RUNTIME] Retained Provider invocation cleanup failed'); }
            catch { /* Diagnostics cannot replace the preparation result. */ }
        }
        return null;
    }

    const connectedAccountAssembly = assembleConnectedAccountRuntime({
        hostRuntimes: [createMcpSignInConnectedAccountRegistration()],
        resolveRetirementSignal: pluginId => resolveRuntimeConsumerLifecycle(pluginId).retirementSignal,
        readPluginOccurrenceId: readCurrentPluginOccurrenceId,
        readPluginSourceCustody: readCurrentPluginSourceCustody,
        isPluginOccurrenceCurrent: isCurrentPluginOccurrence,
        // The one unavailable activation fact carries the typed diagnostic that refused it.
        readPluginActivationFailure: pluginId => activatedRegistry.failedActivationPluginIds.has(pluginId)
            ? activatedRegistry.targetActivationFacts.find(fact => fact.pluginId === pluginId && fact.status === 'unavailable')
                ?.diagnostics.at(-1) ?? activatedRegistry.pluginDiagnosticsByPluginId[pluginId]?.at(-1)
                ?? { code: 'plugin_activation_failed', message: `Plugin '${pluginId}' did not activate` }
            : undefined,
        unavailablePlugins: authoritativeContributes.unavailablePlugins,
        descriptors: authoritativeContributes.connectedAccountDescriptors ?? Object.freeze([]),
        onDescriptorUnavailable(ref, error) {
            const rejected = committed?.rejectedGenerations.get(ref.pluginId);
            logger.warn('[PLUGIN RUNTIME] Connected Account descriptor is unavailable', {
                pluginId: ref.pluginId,
                localId: ref.localId,
                reason: projectPluginFailureText(error ?? new Error(
                    rejected?.message
                    ?? 'The plugin has no admitted occurrence or source custody in this runtime',
                )),
                ...(rejected?.cause ? { cause: rejected.cause } : {}),
            });
        },
        async activateOnDemand(ref) {
            await activateContributionsOnDemand([{
                pluginId: ref.pluginId,
                family: 'connectedAccountDescriptors',
                localId: ref.localId,
            }]);
        },
        readRegistrations: () => activatedRegistry.targetRegistrations.flatMap((entry) => {
            const registration = entry.registration;
            if (registration.family !== 'connectedAccountDescriptors') return [];
            const runtime = 'realm' in registration
                ? { realm: registration.realm, runtime: registration.value }
                : { runtime: registration.value };
            return [Object.freeze({ pluginId: entry.pluginId, occurrenceId: entry.occurrenceId,
                localId: registration.localId, ...runtime })];
        }),
        invocationServiceOwners,
        resolvePlugin(ref) {
            const target = resolveExactActivationTarget(ref.pluginId);
            if (
                !target
                || !target.manifest.contributes.connectedAccountDescriptors.some(
                    (candidate) => candidate.id === ref.localId,
                )
            ) return null;
            return Object.freeze({
                version: target.manifest.version,
                hostAccessRequests: resolveManifestHostAccessRequests({
                    manifest: target.manifest,
                    pluginId: target.pluginId,
                    contribution: {
                        family: 'connectedAccountDescriptors',
                        localId: ref.localId,
                    },
                }),
            });
        },
    });
    const connectedAccountContributions = connectedAccountAssembly.contributions;
    const connectedAccountRuntimeInvoker = connectedAccountAssembly.invoker;
    const connectedAccountAuthenticationHost = params?.accountExecution
        ? createCredentialedConnectedAccountAuthenticationHost({
            credentials: params.accountExecution.credentials, serverHttpBaseUrl: params.accountExecution.serverUrl,
            ...(savedSecretOperationContext ? { operationContext: savedSecretOperationContext } : {}),
            ...(params.accountExecution.readHomeFeatures ? { readHomeFeatures: params.accountExecution.readHomeFeatures } : {}),
            contributes: authoritativeContributes, contributions: connectedAccountContributions, invoker: connectedAccountRuntimeInvoker,
        }) : undefined;
    let consumersRetired = false;
    const connectedAccountPurposeBindingOwner =
        projectConnectedAccountPurposeBindingOwner(params?.connectedAccounts);
    // One occurrence guard for every live-resource call, so a retired or
    // replaced plugin cannot answer a poll it no longer owns.
    function requireCurrentUiResourceWatches(
        pluginId: string,
        expectedOccurrenceId: string,
    ) {
        if (!consumerAssembly.isOccurrenceCurrent()) {
            throw new PluginError({ code: 'plugin_generation_stale', message: 'Plugin generation is stale' });
        }
        if (!isCurrentPluginOccurrence(pluginId, expectedOccurrenceId)) {
            throw new PluginError({ code: 'plugin_generation_stale', message: 'Plugin generation is stale' });
        }
        if (!uiResourceWatches) {
            throw new PluginError({
                code: 'plugin_resource_service_unavailable',
                message: 'Committed plugin resources are unavailable',
            });
        }
        return uiResourceWatches;
    }

    const disposeConsumers = (): void => {
        if (consumersRetired) return;
        consumersRetired = true;
        retireLiveSubscriptionConsumers();
        consumerAssembly.dispose(
            new Error('Executable plugin runtime registry consumer retired'),
        );
        invocationServiceOwners.retireConnectedAccountConsumers();
        committedTargetActionInvocations.dispose();
        connectedAccountContributions.dispose();
    };
    const retireConsumers = (): void => {
        consumerAssembly.retireAll(
            new Error('Executable plugin runtime registry consumer retired'),
        );
        disposeConsumers();
    };

    const verifyRetainedRunnerAgentServiceBinding = async (
        binding: AgentExecutionRunRunnerBindingV1,
        unavailableCode: string,
        runnerSnapshotIdentity?: string,
    ) => {
        try {
            const verifiedBinding = verifyAgentExecutionRunRunnerBindingV1(binding);
            if (verifiedBinding.sourceCustody.kind === 'development') {
                if (runnerSnapshotIdentity
                    && isRunnerPinnedDevelopmentAgentSource(verifiedBinding)
                    && retainedAgentSourceMatchesRunner(runnerSnapshotIdentity, verifiedBinding)) {
                    return await verifyRunnerAgentBindingAgainstGeneration({
                        paths: resolvePluginStorePaths({ happyHomeDir: params?.happyHomeDir }),
                        binding: verifiedBinding,
                        developmentRunnerSnapshotIdentity: runnerSnapshotIdentity,
                    });
                }
                const currentSourceCustody = readCurrentPluginSourceCustody(
                    verifiedBinding.pluginId,
                );
                const currentOccurrenceId = readCurrentPluginOccurrenceId(
                    verifiedBinding.pluginId,
                );
                const target = resolveExactActivationTarget(
                    verifiedBinding.pluginId,
                );
                const sourceAuthority = target
                    ? resolveCommittedActivationSource(target)?.sourceAuthority
                    : undefined;
                const declaredAgent = target?.manifest.contributes.agents.find(
                    (candidate) => candidate.id === verifiedBinding.localAgentId,
                );
                if (
                    !currentSourceCustody
                    || !currentOccurrenceId
                    || !pluginSourceCustodyEqual(
                        currentSourceCustody,
                        verifiedBinding.sourceCustody,
                    )
                    || !target
                    || sourceAuthority?.kind !== 'development'
                    || !pluginSourceCustodyEqual(
                        resolvePluginSourceCustody(sourceAuthority),
                        verifiedBinding.sourceCustody,
                    )
                    || target.manifest.version !== verifiedBinding.pluginVersion
                    || !declaredAgent
                ) {
                    throw new Error('Development retained Agent is not available from the current trusted slot');
                }
                return Object.freeze({
                    binding: verifiedBinding,
                    sourceKind: 'development' as const,
                    rootPath: sourceAuthority.canonicalRoot,
                    cacheIdentity: currentOccurrenceId,
                    assertStillAvailable: async () => {
                        const latestCustody = readCurrentPluginSourceCustody(
                            verifiedBinding.pluginId,
                        );
                        if (
                            !latestCustody
                            || !pluginSourceCustodyEqual(
                                latestCustody,
                                verifiedBinding.sourceCustody,
                            )
                        ) {
                            throw new Error('Development retained Agent source custody is no longer current');
                        }
                    },
                    manifest: target.manifest,
                    manifestAuthority: target.provenance === 'first_party'
                        ? 'bundled_first_party' as const
                        : 'external' as const,
                    declaredAgent,
                });
            }
            return await verifyRunnerAgentBindingAgainstGeneration({
                paths: resolvePluginStorePaths({
                    happyHomeDir: params?.happyHomeDir,
                }),
                binding,
            });
        } catch {
            throw new PluginError({
                code: unavailableCode,
                message:
                    'Exact retained Runner Agent generation bytes are unavailable',
            });
        }
    };

    const retainedAgentHostAccessRequests = (
        attested: Awaited<ReturnType<
            typeof verifyRetainedRunnerAgentServiceBinding
        >>,
    ) => Object.freeze([
        ...resolveManifestHostAccessRequests({
            manifest: attested.manifest,
            pluginId: attested.binding.pluginId,
            contribution: {
                family: 'agents',
                localId: attested.binding.localAgentId,
            },
        }),
        ...projectConnectedAccountPurposeDeclarationsToHostAccess(
            attested.declaredAgent.connectedAccounts ?? Object.freeze([]),
        ),
    ]);

    const requireCurrentGlobalRetainedAgentTarget = (
        binding: AgentExecutionRunRunnerBindingV1,
    ) => {
        const target = resolveExactActivationTarget(binding.pluginId);
        if (!target) {
            throw new PluginError({
                code: 'plugin_services_current_global_unavailable',
                message:
                    `Current global services for retained Agent '${binding.agentId}' are unavailable`,
            });
        }
        return target;
    };

    const currentGlobalHostAccessRequests = (
        target: ReturnType<typeof requireCurrentGlobalRetainedAgentTarget>,
        localAgentId: string,
    ) => Object.freeze([
        ...resolveManifestHostAccessRequests({
            manifest: target.manifest,
            pluginId: target.pluginId,
            contribution: { family: 'agents', localId: localAgentId },
        }),
        ...projectConnectedAccountPurposeDeclarationsToHostAccess(
            target.manifest.contributes.agents.find(
                (candidate) => candidate.id === localAgentId,
            )?.connectedAccounts ?? Object.freeze([]),
        ),
    ]);

    /**
     * One exact-current projection identity for daemon/UI consumers. Settings
     * and SDK services may build an ordinary binding from it; secret-native
     * daemon custody consumes this identity directly without a Settings model.
     */
    const createProjectionPluginInvocationSeed = (input: Readonly<{
        pluginId: string;
        signal?: AbortSignal;
        approvalContext?: ActionExecutorContext;
        requesterAccount?: PluginInvocationServicesSeed['requesterAccount'];
    }>): PluginInvocationServicesSeed | null => {
        // Descriptor-only plugins have admitted declarations and occurrences but
        // no executable activation target. Settings consume that same authority.
        const declarations = authoritativeContributes.pluginDeclarations?.filter(declaration => declaration.pluginId === input.pluginId);
        const target = declarations?.length
            ? declarations.length === 1 ? declarations[0] : null
            : resolveExactActivationTarget(input.pluginId);
        const occurrenceId = readCurrentPluginOccurrenceId(input.pluginId);
        if (!target || !occurrenceId) return null;
        const signal = composePluginConsumerSignal(input.pluginId, input.signal);
        return Object.freeze({
            plugin: Object.freeze({
                id: input.pluginId,
                version: target.manifest.version,
            }),
            contribution: Object.freeze({
                id: 'settings',
                qualifiedId: `${input.pluginId}/settings`,
            }),
            occurrenceId,
            correlationId: randomUUID(),
            surface: 'ui' as const,
            ...(input.approvalContext ? { approvalContext: input.approvalContext } : {}),
            ...(input.requesterAccount ? { requesterAccount: input.requesterAccount } : {}),
            signal,
            isOccurrenceCurrent: () => (
                !signal.aborted && isPluginConsumerCurrent(input.pluginId)
            ),
        });
    };

    /**
     * One projection-facing ordinary service path. It preserves declaration
     * ownership while giving Settings and SDK consumers only their narrow
     * service surface.
     */
    const createProjectionPluginServices = (input: Readonly<{
        pluginId: string;
        signal?: AbortSignal;
        approvalContext?: ActionExecutorContext;
        requesterAccount?: PluginInvocationServicesSeed['requesterAccount'];
    }>) => {
        const seed = createProjectionPluginInvocationSeed(input);
        if (!seed) return null;
        const binding = invocationServiceOwners.createOrdinaryServiceBinding(
            seed.occurrenceId,
            `${seed.contribution.qualifiedId}:${seed.correlationId}:binding`,
        );
        return createCapturedPluginInvocationServices(seed, binding);
    };

    const readAmbientReleasedAgentSettings = () => capturedSavedSecretOperationContext
        ? capturedSavedSecretOperationContext.readSnapshot()?.rawSettings ?? null
        : params?.accountExecution || scopedActionRuntime
            ? null : getActiveAccountSettingsSnapshot()?.rawSettings ?? null;

    const createAmbientPluginSettingsService: NonNullable<ResolvedExecutablePluginRuntimeRegistry['createPluginSettingsService']> =
        (settingsParams) => {
            const services = createProjectionPluginServices(settingsParams);
            return services?.availability('settings').status === 'available'
                ? services.settings.forScope(settingsParams.scope)
                : null;
        };

    resolveAgentPluginSettings = async ({ pluginId, localAgentId, includeDefaults = true, signal }) => {
        const context = await resolveAgentAccountSettingsApplicationContext({
            mode: 'ambient', identity: { pluginId, localId: localAgentId }, includeDefaults, signal,
            registry: { contributes: authoritativeContributes, createPluginSettingsService: createAmbientPluginSettingsService },
            readReleasedAccountSettings: readAmbientReleasedAgentSettings,
        });
        return context?.pluginSettings ?? null;
    };

    async function prepareAgentInvocationServiceOperation(agentParams: Parameters<CreateAgentInvocationServices>[0]) {
        const declaredAgent = authoritativeContributes.agents.find((candidate) => (
            candidate.pluginId === agentParams.pluginId
            && candidate.id === agentParams.agentId
        ));
        if (!declaredAgent) {
            throw new PluginError({
                code: 'plugin_agent_operation_undeclared',
                message: `Agent '${agentParams.agentId}' is not declared by plugin '${agentParams.pluginId}'`,
            });
        }
        const currentOccurrenceId = readCurrentPluginOccurrenceId(agentParams.pluginId);
        if (
            !currentOccurrenceId
            || agentParams.occurrenceId !== currentOccurrenceId
            || !agentParams.isOccurrenceCurrent()
        ) {
            throw new PluginError({
                code: 'plugin_generation_stale',
                message: `Agent '${agentParams.agentId}' belongs to a retired plugin generation`,
            });
        }
        const declaredAgentLocalId = declaredAgent.identity?.localId ?? declaredAgent.id;
        const nativeOperation = agentParams.nativeOperation ?? (agentParams.auxiliaryNativeOperation && params?.agentIsolation?.read()?.enabled
            ? await prepareAgentAuxiliaryNativeOperation({ machine: params.agentIsolation,
                requester: readDaemonManagedServiceRequester(), correlationId: agentParams.correlationId,
                signal: agentParams.signal })
            : undefined);
        if (nativeOperation && agentParams.auxiliaryNativeOperation) agentParams.auxiliaryNativeOperation.retainCleanup(nativeOperation);
        const agentIsolation = nativeOperation?.agentIsolation ?? params?.agentIsolation;
        const agentSystemTools = createDeclaredAgentCliSystemToolService({
            ...(!agentParams.agentCliLaunch ? { readMemberLaunch: () => readMemberAgentCliLaunchContext(agentIsolation, 'agent_invocation_services') } : {}),
            agentId: agentParams.agentId,
            localAgentId: declaredAgentLocalId,
            binding: declaredAgent.catalogEntry?.agentCliSystemTool,
            runtimeSpec: declaredAgent.runtimeSpec,
            agentCliLaunch: agentParams.agentCliLaunch,
            definitions: projectPluginSystemToolContributions(
                systemToolDefinitionsByPluginId.get(agentParams.pluginId) ?? Object.freeze([]),
            ),
            processEnv: createAgentCliHostResolutionEnvironment({
                ...(params?.happyHomeDir ? { happyHomeDir: params.happyHomeDir } : {}),
            }),
            delegate: declaredAgent.catalogEntry?.agentCliSystemTool
                ? systemToolServicesByPluginId.get(agentParams.pluginId)
                : undefined,
        });
        const storePaths = resolvePluginStorePaths({ happyHomeDir: params?.happyHomeDir });
        // Callers address an Agent by its host routing id, which is
        // qualified for an installed Agent and differently cased for some
        // bundled ones. A plugin-contribution identity is always
        // `{pluginId, localId}`, so it is resolved from the Agent's own
        // durable identity here rather than re-read from the routing id.
        const agentLocalId = declaredAgent.identity?.localId ?? agentParams.agentId;
        const currentSession = agentParams.currentSession ?? agentParams.session?.current;
        const sourceCustody = readCurrentPluginSourceCustody(agentParams.pluginId);
        const seed = Object.freeze({
            plugin: Object.freeze({ id: agentParams.pluginId, version: agentParams.pluginVersion }),
            contribution: Object.freeze({
                id: agentLocalId,
                qualifiedId: resolveAgentContributionQualifiedId({
                    pluginId: agentParams.pluginId,
                    localId: agentLocalId,
                }),
            }),
            occurrenceId: currentOccurrenceId,
            correlationId: agentParams.correlationId,
            surface: 'agent' as const,
            ...(agentParams.workflowActionContext ? { workflowActionContext: agentParams.workflowActionContext } : {}),
            ...(agentParams.approvalContext || agentParams.actionTarget ? { approvalContext: {
                ...agentParams.approvalContext,
                ...(agentParams.actionTarget ? { externalActionTarget: agentParams.actionTarget } : {}),
            } } : {}),
            ...(agentParams.readApprovalProfileSelection ? { readApprovalProfileSelection: agentParams.readApprovalProfileSelection } : {}),
            ...(agentParams.processOwner ? { processOwner: agentParams.processOwner } : {}),
            ...(agentParams.readActiveTurnAdmissionWitness
                ? { readActiveTurnAdmissionWitness: agentParams.readActiveTurnAdmissionWitness }
                : {}),
            ...(!agentParams.readActiveTurnAdmissionWitness && agentParams.actionRequestAttributionV1
                ? { actionRequestAttributionV1: materializeActionRequestAttributionV1(agentParams.actionRequestAttributionV1) }
                : {}),
            ...(sourceCustody ? { sourceCustody } : {}),
            ...(agentParams.session ? {
                session: Object.freeze({ id: agentParams.session.id }),
            } : {}),
            ...(currentSession ? { currentSession } : {}),
            signal: agentParams.signal,
            isOccurrenceCurrent: () => (
                isCurrentPluginOccurrence(agentParams.pluginId, currentOccurrenceId)
                && agentParams.isOccurrenceCurrent()
            ),
        });
        const requiredHostAccess = composeProviderBindingProcessAccess({
            requests: declaredAgent.hostAccess?.required ?? [],
            providerRequirements: declaredAgent.definition.providerRequirements,
            environment: agentParams.environment,
            providerBindingActive: agentParams.providerBindingActive === true,
        });
        const admittedEnvironmentKeys = Object.keys(agentParams.environment ?? {});
        const invocationHostAccess = admittedEnvironmentKeys.length === 0
            ? requiredHostAccess
            : requiredHostAccess.map((request) => request.capability === 'process'
                ? Object.freeze({
                    ...request,
                    scope: Object.freeze({
                        ...request.scope,
                        envKeys: [
                            ...new Set([
                                ...(request.scope.envKeys ?? []),
                                ...admittedEnvironmentKeys,
                            ]),
                        ],
                    }),
                })
                : request);
        const connectedAccountHostAccess = projectConnectedAccountPurposeDeclarationsToHostAccess(
            declaredAgent.richDefinition?.definition.connectedAccounts ?? Object.freeze([]),
        );
        const connectedAccountsOwner = agentParams.connectedAccountsOwner ?? params?.connectedAccounts;
        const exactPurposeBindingSubjectId = agentParams.exactPurposeBindingSubjectId
            ?? (agentParams.processOwner?.kind === 'run'
                ? connectedAccountsOwner?.readExecutionRunPurposeBindingSubjectId?.(agentParams.processOwner.runId)
                : undefined);
        return { seed, operation: {
            filesystemRoots: Object.freeze({
                pluginData: join(storePaths.storageDir, agentParams.pluginId, 'fs'),
                workspace: agentParams.nativeOperation ? agentParams.cwd : nativeOperation?.workingDirectory ?? agentParams.cwd,
                projects: new Map(),
            }),
            hostAccessRequests: Object.freeze([
                ...invocationHostAccess.map((request) => Object.freeze({ request, required: true })),
                ...connectedAccountHostAccess,
            ]),
            ...(agentParams.environment ? { environment: agentParams.environment } : {}),
            ...(nativeOperation ? { agentIsolation: nativeOperation.agentIsolation,
                requesterIdentity: nativeOperation.requesterIdentity, defaultCwd: agentParams.nativeOperation ? agentParams.cwd : nativeOperation.workingDirectory } : {}),
            ...(agentParams.prepareAgentNativeLaunch ? { prepareAgentNativeLaunch: agentParams.prepareAgentNativeLaunch } : {}),
            ...(agentParams.assertLaunchCurrent ? { assertLaunchCurrent: agentParams.assertLaunchCurrent } : {}),
            ...(exactPurposeBindingSubjectId ? { exactPurposeBindingSubjectId } : {}),
            ...(agentParams.connectedAccountsOwner ? { connectedAccountsOwner: agentParams.connectedAccountsOwner } : {}),
            ...(agentParams.selectedHttpPurposeOwner ? { selectedHttpPurposeOwner: agentParams.selectedHttpPurposeOwner } : {}),
            ...(agentSystemTools ? { systemTools: agentSystemTools } : {}),
        } };
    }

    const resolvedRuntimeRegistry: ResolvedExecutablePluginRuntimeRegistry = {
        withManagedDataEndpoint: createCapturedPluginInvocationServices.withManagedDataEndpoint,
        ...(params?.agentIsolation ? { scmCommandRunner: createHostScmCommandRunner({
            agentIsolation: params.agentIsolation, isCurrent: () => consumerAssembly.isOccurrenceCurrent(),
        }), scmAgentIsolation: params.agentIsolation } : {}),
        ...(accountActivationSources ? { executionRealm: 'account' as const,
            revalidateAccountExecution: accountActivationSources.revalidate,
            readAccountExecutionSelection: accountActivationSources.readSelection,
            async readAccountMachineTargetedContributions({ targetPluginId, pointId, protocol, machineId, signal }) {
                const snapshot = await readCurrentAccountTargetedDeclarations(targetPluginId, signal, undefined, machineId);
                return resolveManifestTargetedContributions(snapshot.declarations, snapshot.unavailablePlugins)
                    .read({ targetPluginId, pointId, protocol });
            },
        } : {}),
        resolveReadyManagedExecutable: (executable, pluginId) =>
            executableResolver(executable, pluginId, undefined, { requireReady: true }),
        get projectManagedServices() {
            return projectManagedServicesOwner;
        },
        currentDomainEdgeObservation,
        withdrawRequesterHealthResults(accountId) {
            currentDomainEdgeObservation.reconcile(entry => entry.requesterAccountId !== accountId);
            projectManagedServicesOwner.machineServiceRows.reconcileHealthResults(entry => entry.requesterAccountId !== accountId);
        },
        readTelemetryCollectorEndpoint: () => deploymentTelemetry?.readEndpoint() ?? null,
        ...(deploymentTelemetry ? {
            resolveTelemetryCollectorEndpoint: deploymentTelemetry.resolveEndpoint,
            acquireTelemetryCollectorDomainEndpoint: deploymentTelemetry.acquireDomainEndpoint,
        } : {}),
        readHealthAlertSource: automationAssembly.readHealthAlertSource,
        readHealthCheckSource(sourceInstanceId, signal) {
            const owner = params?.accountExecution ? null : resolveHealthCheckSourceOwner();
            return owner ? readAdoptedHealthCheckBatch({ ...owner, sourceInstanceId, signal,
                resolveAdoptedDefinitionSet: resolveAutomationEventAdoptedDefinitionSet })
                : { kind: 'unavailable' as const, reason: 'source_unavailable' as const };
        },
        readSharedProviderGatewayRuntime(input) {
            return projectManagedServicesOwner.readSharedProviderGatewayRuntime(input);
        },
        retainProjectManagedServicesOwner(owner, isPhysicalSourceCurrent) {
            if (owner && owner !== projectManagedServicesOwner) {
                if (daemonManagedServicesOwner.listProjectServices().length > 0) {
                    throw new Error('Cannot replace established Project service custody');
                }
                projectManagedServicesOwner = owner;
            }
            projectManagedServicesOwner.configureHostBindings(daemonManagedServicesHostBindings);
            // Start recovery only after selecting the retained owner. Registry reload
            // must not make a temporary replacement adopt the same processes twice.
            void projectManagedServicesOwner.restoreProjectServices().catch(error => {
                logger.infoFile('[ProjectServices] Restart reconciliation unavailable', error);
            });
            isRetainedPhysicalSourceCurrent = isPhysicalSourceCurrent;
            preserveProjectServicesOnRegistryRetirement = projectManagedServicesOwner === daemonManagedServicesOwner;
            return projectManagedServicesOwner;
        },
        contributes: authoritativeContributes,
        durableRevision: committed?.commit?.revision ?? -1,
        declarationContributes: contributes,
        generation: activatedRegistry.generation,
        readPluginOccurrenceId: readCurrentPluginOccurrenceId,
        isPluginOccurrenceCurrent: isCurrentPluginOccurrence,
        readPluginSourceCustody: readCurrentPluginSourceCustody,
        readRetainedManagedGenerations(occurrences) {
            const generations = new Map<string, CurrentCommittedPluginGeneration>();
            for (const [pluginId, { sourceCustody }] of occurrences) {
                if (sourceCustody?.kind !== 'managed') continue;
                const generation = committed?.generations.get(pluginId);
                if (generation?.immutableGenerationId === sourceCustody.immutableGenerationId) {
                    generations.set(pluginId, generation);
                }
            }
            return generations;
        },
        readAdmittedBackgroundServicePlugins(pluginIds) {
            return Object.freeze([...new Set(pluginIds)].map((pluginId) => {
                const target = activationTargets.find((candidate) => candidate.pluginId === pluginId);
                const occurrenceId = readCurrentPluginOccurrenceId(pluginId);
                const sourceCustody = readCurrentPluginSourceCustody(pluginId);
                const source = target
                    ? resolveCommittedActivationSource(target)
                    : null;
                if (!target || !occurrenceId || !sourceCustody || !source
                    || !isCurrentPluginOccurrence(pluginId, occurrenceId)) {
                    throw new Error(`Background service source '${pluginId}' is unavailable`);
                }
                return projectAdmittedBackgroundServicePlugin({ target, occurrenceId, sourceCustody, source });
            }));
        },
        // Read current serving facts while preserving typed activation failures.
        get targetActivationFacts() {
            return consumerAssembly.readServingTargetActivationFacts();
        },
        targetActionInvocations: committedTargetActionInvocations,
        ...(params?.executeClientAction ? { executeClientAction: params.executeClientAction } : {}),
        resolveActionPresentUserGatePolicy,
        ...(authoritativeContributes.readAdmittedTargetedContributions
            ? { readAdmittedTargetedContributions: authoritativeContributes.readAdmittedTargetedContributions }
            : {}),
        resolveAdmittedPluginMaterializationRef,
        resolveCurrentPluginMaterializationRef,
        resolveCurrentMediatorContributionMaterializationRef,
        readReleaseLessMaterializations: () => Object.freeze([...releaseLessDeclarationsByPluginId.values()]
            .flatMap((declaration) => (
                declaration.runtimeMaterialization
                    ? [declaration.runtimeMaterialization]
                    : []
            ))),
        async prepareDevelopmentCollectionMigration(pluginId) {
            const binding = resolveReleaseLessDeclarationBinding(pluginId);
            return binding ? await accountStorageHost.prepareReleaseLessCollectionMigration(binding) : undefined;
        },
        async claimReleaseLessDeclarations(): Promise<void> {
            daemonDeclarationTransportReady = true;
            daemonDeclarationPublication?.transportReady.resolve();
            await (daemonDeclarationPublication ? prepareDaemonDeclarationClaims() : publishReleaseLessDeclarationClaims());
            if (configuredEventDemandCallerConflicts.size > 0) {
                configuredEventDemandCallerConflicts.clear();
                invalidateObservedEmptyEventCatalog();
                automationAssembly.invalidateSourceDefinitions();
            }
            if (deferredEagerStartupAutomationRefresh && consumerAssembly.isOccurrenceCurrent()) {
                deferredEagerStartupAutomationRefresh = false;
                void (async () => {
                    await runTrackedAutomationCatalogRefresh();
                    if (consumerAssembly.isOccurrenceCurrent()) {
                        await automationAssembly.replayMachinePresence();
                    }
                })().catch((error: unknown) => {
                    if (consumerAssembly.isOccurrenceCurrent()) {
                        logger.debug('[PLUGIN RUNTIME] Deferred eager automation source refresh failed', {
                            error: projectPluginFailureText(error),
                        });
                    }
                });
            }
        },
        ...(params?.resolveCurrentMachineExecutionOriginContext
            ? {
                resolveCurrentPluginExecutionOrigin,
                resolveCurrentPluginApprovalReplayPlacement,
            }
            : {}),
        prepareCollectionMigrationCandidates,
        retireCollectionMigrationCandidates,
        retirementSignal: consumerAssembly.allRetirementSignal,
        stableEventsBroker:
            invocationServiceOwners.stableEventsBroker,
        publishHostEvent(event) {
            invocationServiceOwners.publishHostEvent(event);
        },
        hookHandlersByHookId,
        agentRuntimesByAgentId,
        scmHostingProvidersById: activatedRegistry.scmHostingProvidersById,
        scmBackendsById: activatedRegistry.scmBackendsById,
        scmBackendRegistrations: activatedRegistry.scmBackendRegistrations,
        requestInterceptors: activatedRegistry.requestInterceptors,
        invokeRequestInterceptor,
        voiceSpeechProviders,
        composerReferences,
        composerAttachments,
        ...(invocationServiceOwners.notifications
            ? { pluginNotifications: invocationServiceOwners.notifications }
            : {}),
        systemToolDefinitionsByPluginId,
        envAllowedNamesByPluginId: activatedRegistry.envAllowedNamesByPluginId,
        filesystemReadAllowedPathsByPluginId: activatedRegistry.filesystemReadAllowedPathsByPluginId,
        runtimeCapabilitiesByPluginId: activatedRegistry.runtimeCapabilitiesByPluginId,
        eventDeclarationsByPluginId: activatedRegistry.eventDeclarationsByPluginId,
        get pluginDiagnosticsByPluginId() {
            const writerDiagnostics = accountStorageHost.readWriterClaimDiagnostics(
                releaseLessDeclarationsByPluginId.keys(),
                (pluginId, occurrenceId) => {
                    const binding = resolveReleaseLessDeclarationBinding(pluginId);
                    return binding !== null && binding.occurrenceId === occurrenceId && binding.isOccurrenceCurrent() === true;
                },
            );
            return Object.keys(writerDiagnostics).length === 0 ? pluginDiagnosticsByPluginId
                : mergePluginDiagnostics(pluginDiagnosticsByPluginId, writerDiagnostics);
        },
        get pluginFinalPolicyCurrentRuntimesById() {
            return resolveCurrentPluginFinalPolicyRuntimes();
        },
        resolveVoiceProviderRuntimeLifecycle,
        resolveOptionalAccess,
        ...(resolveServerFeaturesSnapshot ? { resolveServerFeaturesSnapshot } : {}),
        get activatedPluginIds() {
            return activatedRegistry.activatedPluginIds;
        },
        activateContributionsOnDemand,
        acquireAgentCatalogEntry,
        prepareServiceLaunchEnvironments(input, startContext) {
            const admission = startContext?.machineAdmission;
            // Later observations use the Machine publisher. Only Start can bind an eligible member to it.
            const ownStart = admission && admission.actorAccountId === admission.custodianAccountId;
            return prepareServiceLaunchEnvironments({ targets: authoritativeContributes.activationTargets, registry: activatedRegistry,
                ...(admission && startContext ? {
                    bindAccountKv(pluginId, occurrenceId) {
                        return accountStorageHost.bind({
                            pluginId, occurrenceId, signal: startContext.signal,
                            requester: { accountId: admission.actorAccountId, approvalContext: startContext },
                            isOccurrenceCurrent: () => activatedRegistry.isPluginOccurrenceCurrent(pluginId, occurrenceId),
                        })?.kv.get;
                    },
                } : {}),
                input: { ...input, ...(ownStart ? {
                    async admitWorktreeDatabaseAutomation(target) {
                        const access = await readMachineLocalDatabaseAgentLevel(target, { ...startContext, authority: 'account_automation' });
                        return access !== undefined && !('ok' in access);
                    },
                } : {}) },
            });
        },
        secretSources: createTargetSecretSources({
            targets: authoritativeContributes.activationTargets,
            registry: {
                activateContributionsOnDemand,
                get targetRegistrations() { return activatedRegistry.targetRegistrations; },
                isPluginOccurrenceCurrent: isCurrentPluginOccurrence,
            },
            createInvocationContext(reference, occurrenceId, { signal, requester }: SecretSourceCallOptionsV1 = {}) {
                const target = resolveExactActivationTarget(reference.pluginId);
                if (!target) throw new Error('Secret source occurrence is unavailable');
                const lifetime = createPluginInvocationLifetime(composePluginConsumerSignal(reference.pluginId, signal));
                try {
                    const seed: PluginInvocationServicesSeed = {
                        plugin: { id: reference.pluginId, version: target.manifest.version },
                        contribution: { id: reference.localId, qualifiedId: `${reference.pluginId}/secretSources/${reference.localId}` },
                        ...(requester ? { requesterAccount: requester } : {}),
                        occurrenceId, sourceCustody: readCurrentPluginSourceCustody(reference.pluginId) ?? undefined,
                        correlationId: randomUUID(), surface: 'cli', signal: lifetime.signal,
                        redactionLifetimeSignal: lifetime.redactionLifetimeSignal,
                        isOccurrenceCurrent: () => !lifetime.signal.aborted && isCurrentPluginOccurrence(reference.pluginId, occurrenceId),
                    };
                    const hostAccessRequests = resolveManifestHostAccessRequestsForQualifiedContribution({
                        manifest: target.manifest, pluginId: reference.pluginId, contribution: seed.contribution,
                    });
                    if (!hostAccessRequests) throw new Error('Secret source HostAccess is unavailable');
                    const services = invocationServiceOwners.createOperationServices(seed, {
                        filesystemRoots: { pluginData: join(pluginStorePaths.storageDir, reference.pluginId, 'fs'), projects: new Map() },
                        executionKind: 'machine_native', hostAccessRequests, environment: {},
                    });
                    return { context: { plugin: seed.plugin, contribution: seed.contribution, surface: seed.surface,
                        invokedAtMs: lifetime.invokedAtMs, signal: lifetime.signal, services }, complete: lifetime.complete };
                } catch (error) { lifetime.complete(); throw error; }
            },
        }),
        resolveProjectNativeAdapter(reference, role) {
            return resolveProjectNativeAdapter({
                reference, role, targets: authoritativeContributes.activationTargets,
                registry: {
                    activateContributionsOnDemand,
                    get targetRegistrations() { return activatedRegistry.targetRegistrations; },
                    get failedActivationPluginIds() { return activatedRegistry.failedActivationPluginIds; },
                    readPluginOccurrenceId: readCurrentPluginOccurrenceId,
                    isPluginOccurrenceCurrent: isCurrentPluginOccurrence,
                },
                isAdmitted: () => resolveRuntimeConsumerLifecycle(reference.pluginId).isCurrent(),
                createInvocationContext(input) {
                    const target = resolveExactActivationTarget(reference.pluginId);
                    if (!target || !input.isCurrent()) throw new Error('Native adapter occurrence is unavailable');
                    const lifetime = createPluginInvocationLifetime(composePluginConsumerSignal(reference.pluginId, input.signal));
                    try {
                        const seed: PluginInvocationServicesSeed = {
                            plugin: { id: reference.pluginId, version: target.manifest.version },
                            contribution: { id: reference.localId, qualifiedId: `${reference.pluginId}/projectNativeAdapters/${reference.localId}` },
                            occurrenceId: input.occurrenceId,
                            sourceCustody: readCurrentPluginSourceCustody(reference.pluginId) ?? undefined,
                            correlationId: randomUUID(), surface: 'cli',
                            signal: lifetime.signal, redactionLifetimeSignal: lifetime.redactionLifetimeSignal,
                            isOccurrenceCurrent: () => !lifetime.signal.aborted && input.isCurrent(),
                        };
                        const hostAccessRequests = resolveManifestHostAccessRequestsForQualifiedContribution({
                            manifest: target.manifest, pluginId: reference.pluginId, contribution: seed.contribution,
                        });
                        if (!hostAccessRequests) throw new Error('Native adapter HostAccess is unavailable');
                        const services = invocationServiceOwners.createOperationServices(seed, {
                            filesystemRoots: { pluginData: join(pluginStorePaths.storageDir, reference.pluginId, 'fs'),
                                ...(input.machine ? {} : { workspace: input.root }), projects: new Map() },
                            ...(input.machine ? { executionKind: 'machine_native' as const }
                                : { agentLaunchKind: 'workspaceExec' as const, executionKind: input.executionKind,
                                    requesterIdentity: input.requesterIdentity }),
                            assertLaunchCurrent: input.assertLaunchCurrent,
                            hostAccessRequests, environment: input.environment,
                        });
                        return { context: { plugin: seed.plugin, contribution: seed.contribution, surface: seed.surface,
                            invokedAtMs: lifetime.invokedAtMs, signal: lifetime.signal, services }, complete: lifetime.complete };
                    } catch (error) { lifetime.complete(); throw error; }
                },
            });
        },
        async resolveDevicePools(installationId) {
            const declarations = authoritativeContributes.activationTargets.flatMap(target =>
                (target.manifest.contributes.devicePools ?? []).map(declaration => ({ pluginId: target.pluginId, declaration })));
            if (declarations.length === 0) return [];
            const { createDevicePoolAdapter, isDevicePoolRuntime } = await import('@/daemon/devices/simulator/devicePool');
            await activateContributionsOnDemand(declarations.map(({ pluginId, declaration }) => ({
                pluginId, family: 'devicePools', localId: declaration.id,
            })));
            return declarations.flatMap(({ pluginId, declaration }) => {
                const entry = activatedRegistry.targetRegistrations.find(candidate => candidate.pluginId === pluginId
                    && candidate.registration.family === 'devicePools' && candidate.registration.localId === declaration.id);
                if (!entry || !isCurrentPluginOccurrence(pluginId, entry.occurrenceId)
                    || !isDevicePoolRuntime(entry.registration.value)) return [];
                const existing = devicePoolAdapters.get(entry);
                if (existing) return [existing];
                const adapter = createDevicePoolAdapter({ installationId, contribution: { pluginId, localId: declaration.id },
                    platform: declaration.platform, displayName: declaration.displayName,
                    retirementSignal: resolveRuntimeConsumerLifecycle(pluginId).retirementSignal,
                    runtime: entry.registration.value });
                devicePoolAdapters.set(entry, adapter);
                return [adapter];
            });
        },
        async resolveCaptureSource(reference) {
            const target = authoritativeContributes.activationTargets.find(candidate => candidate.pluginId === reference.pluginId);
            const declaration = target?.manifest.contributes.captureSources?.find(candidate => candidate.id === reference.localId);
            if (!declaration) return null;
            await activateContributionsOnDemand([{ pluginId: reference.pluginId, family: 'captureSources', localId: reference.localId }]);
            const entry = activatedRegistry.targetRegistrations.find(candidate => candidate.pluginId === reference.pluginId
                && candidate.registration.family === 'captureSources' && candidate.registration.localId === reference.localId);
            if (!entry || entry.registration.family !== 'captureSources' || !isCurrentPluginOccurrence(reference.pluginId, entry.occurrenceId)) return null;
            const lifecycle = resolveRuntimeConsumerLifecycle(reference.pluginId);
            return Object.freeze({ declaration, runtime: entry.registration.value, occurrenceId: entry.occurrenceId,
                retirementSignal: lifecycle.retirementSignal,
                isCurrent: () => lifecycle.isCurrent() && isCurrentPluginOccurrence(reference.pluginId, entry.occurrenceId)
                    && activatedRegistry.targetRegistrations.includes(entry),
            });
        },
        acquireManagedProviderRuntime,
        acquireProviderCatalogParsers,
        acquireProviderUsageParsers,
        acquireProviderRequestCostParser,
        acquireProviderBatch,
        runManagedProviderExplicitStart,
        retireManagedProviderExplicitStart,
        retireManagedProviderExternalApiKey,
        revalidateManagedProviderExplicitStarts,
        retireManagedProviderExplicitStarts,
        createManagedProviderRuntimeInvocationServices,
        prepareManagedProviderSessionBootstrap,
        createRetainedManagedProviderRuntimeInvocationServices,
        activatePluginsForValidation,
        recordPluginActivationFailure,
        prepareDaemonDatabases,
        quiesceDaemonDatabases,
        readPreparedDaemonDatabaseContracts(pluginId) {
            return daemonDatabaseHost.readPreparedContracts(pluginId);
        },
        readDaemonDatabaseCapability(pluginId) {
            return resolveDaemonDatabaseBinding(pluginId).readCapability(pluginId);
        },
        runDaemonDatabaseRetention: (days, nowMs, operation) => daemonDatabaseHost.runRetention(days, nowMs, operation),
        connectedAccountContributions,
        resolveConnectedAccountRuntime: connectedAccountContributions.resolve,
        resolveAccountConnectedAccountRuntime: connectedAccountContributions.resolveAccount,
        connectedAccountRuntimeInvoker,
        connectedAccountAuthenticationHost,
        resolveQualifiedConnectedAccountEstablishedRuntimeOwner() {
            return consumerAssembly.isOccurrenceCurrent()
                ? params?.qualifiedConnectedAccountEstablishedRuntimeOwner ?? null
                : null;
        },
        resolveConnectedAccountPurposeBindingOwner() {
            return consumerAssembly.isOccurrenceCurrent()
                ? connectedAccountPurposeBindingOwner
                : null;
        },
        resolveManagedServiceCredentialFileOwner() {
            return consumerAssembly.isOccurrenceCurrent()
                ? managedServiceCredentialFiles
                : null;
        },
        managedDependencies,
        async reserveManagedDependencyRetention(retainedAgent) {
            const verified =
                await verifyRetainedRunnerAgentServiceBinding(
                    retainedAgent,
                    'plugin_services_retained_managed_dependency_unavailable',
                );
            return managedDependencies.reserveRunnerRetention(
                retainedAgent,
                retainedAgentHostAccessRequests(verified),
            );
        },
        addRuntimeDisposable: activatedRegistry.addRuntimeDisposable,
        projectMcpServerItems(catalog, projectRefusals) {
            const declarations = authoritativeContributes.mcpServers ?? [];
            return projectPluginMcpServerItems({ catalog,
                activePlugins: projectRefusals?.size ? declarations.filter(entry => !entry.pluginId || !projectRefusals.has(entry.pluginId)) : declarations,
                resolveExecutable: async (ref, pluginId) => {
                    const executable = await executableResolver(ref, pluginId);
                    if (executable.release) activatedRegistry.addRuntimeDisposable(pluginId, { dispose: executable.release });
                    return executable;
                },
            });
        },
        async materializePluginMcpServers(input) {
            let servers = input.servers;
            const pluginIds = [...new Set(servers.flatMap(server => {
                const ref = parseMcpPluginItemIdV1(server.id);
                const declaration = ref && authoritativeContributes.mcpServers?.find(entry => entry.pluginId === ref.pluginId && entry.definition.id === ref.localId);
                return ref && declaration?.definition.kind === 'dynamic' ? [ref.pluginId] : [];
            }))];
            for (const pluginId of pluginIds) {
                input.signal?.throwIfAborted();
                const declarations = authoritativeContributes.mcpServers?.filter(entry => entry.pluginId === pluginId && entry.definition.kind === 'dynamic'
                    && servers.some(server => server.id === mcpPluginItemIdV1({ pluginId, localId: entry.definition.id }))) ?? [];
                await activateContributionsOnDemand(declarations.map(entry => ({ pluginId, family: 'mcp.servers', localId: entry.definition.id })));
                const target = resolveExactActivationTarget(pluginId);
                const resolutionInput: McpSessionResolutionInput = input.scope.kind === 'session' ? { sessionId: input.scope.sessionId }
                    : { executionRunId: input.scope.executionRunId };
                const resolver = target && resolvedRuntimeRegistryOwner?.createPluginMcpSessionResolver?.({ pluginId,
                    pluginVersion: target.manifest.version, signal: input.signal, addDisposable: input.addDisposable, permissionHandler: input.permissionHandler,
                    resolveHostSession: async () => ({ bindingId: input.scope.kind === 'session' ? input.scope.sessionId : input.scope.executionRunId,
                        ...resolutionInput, directory: input.directory,
                        servers, ...(input.currentSession ? { currentSession: input.currentSession } : {}) }),
                });
                if (!resolver) throw new PluginError({ code: 'plugin_mcp_transport_unavailable', message: 'Plugin MCP attachment is unavailable' });
                servers = await resolver.resolveForSession({ ...resolutionInput, directory: input.directory });
            }
            input.signal?.throwIfAborted();
            return servers;
        },
        createPluginMcpSessionResolver(mcpParams) {
            const target = resolveExactActivationTarget(mcpParams.pluginId);
            if (!target || target.manifest.version !== mcpParams.pluginVersion) return null;
            const occurrenceId = readCurrentPluginOccurrenceId(mcpParams.pluginId);
            const sourceCustody = readCurrentPluginSourceCustody(mcpParams.pluginId);
            if (!occurrenceId || !sourceCustody) return null;
            const isOccurrenceCurrent = () => (
                isPluginConsumerCurrent(mcpParams.pluginId)
                && activatedRegistry.activatedPluginIds.has(mcpParams.pluginId)
                && activatedRegistry.targetActivationFacts.some((fact) => (
                    fact.pluginId === mcpParams.pluginId
                    && fact.status === 'active'
                ))
            );
            const hostedRegistry = createPluginHostedMcpServerRegistry();
            const sessionAttachments = new Map<string, Promise<Readonly<{
                resolved: ResolvedSessionMcpServer;
                dispose(): Promise<void>;
            }>>>();
            let attachmentDisposalPromise: Promise<void> | null = null;
            const disposeSessionAttachments = () => {
                attachmentDisposalPromise ??= (async () => {
                    const results = await Promise.allSettled(
                        [...sessionAttachments.values()].map(async (attachment) => {
                            await (await attachment).dispose();
                        }),
                    );
                    sessionAttachments.clear();
                    const failures = results.flatMap((result) => (
                        result.status === 'rejected' ? [result.reason] : []
                    ));
                    if (failures.length === 1) throw failures[0];
                    if (failures.length > 1) {
                        throw new AggregateError(failures, 'MCP session attachment cleanup failed');
                    }
                })();
                return attachmentDisposalPromise;
            };
            activatedRegistry.addRuntimeDisposable(mcpParams.pluginId, Object.freeze({
                dispose: disposeSessionAttachments,
            }));
            return createPluginMcpSessionResolver({
                resolveForSession: async (input) => {
                    const hostSession = await mcpParams.resolveHostSession(input);
                    mcpParams.signal?.throwIfAborted();
                    if (!hostSession) {
                        return Object.freeze([]);
                    }
                    const seed: PluginInvocationServicesSeed = Object.freeze({
                        plugin: Object.freeze({
                            id: mcpParams.pluginId,
                            version: mcpParams.pluginVersion,
                        }),
                        contribution: Object.freeze({
                            id: 'mcp.session',
                            qualifiedId: `${mcpParams.pluginId}/mcp/session`,
                        }),
                        occurrenceId,
                        sourceCustody,
                        correlationId: randomUUID(),
                        surface: 'agent',
                        ...(hostSession.sessionId ? { session: Object.freeze({ id: hostSession.sessionId }) } : {}),
                        currentSession: hostSession.currentSession,
                        signal: mcpParams.signal ?? new AbortController().signal,
                        isOccurrenceCurrent,
                    });
                    const projected: ResolvedSessionMcpServer[] = [...hostSession.servers];
                    for (const [index, selected] of hostSession.servers.entries()) {
                        const ref = parseMcpPluginItemIdV1(selected.id);
                        const declaration = ref && authoritativeContributes.mcpServers?.find(entry => entry.pluginId === mcpParams.pluginId
                            && entry.pluginId === ref.pluginId && entry.definition.id === ref.localId);
                        if (!ref || declaration?.definition.kind !== 'dynamic') continue;
                        const item = { ref };
                        const currentSession = hostSession.sessionId && mcpParams.permissionHandler
                            ? (await import('@/agent/runtime/registry/engineRegistry/nativeAgentSessionInteractions')).createNativeAgentCurrentSessionUiServices({
                                permissionHandler: mcpParams.permissionHandler, pluginId: ref.pluginId, contributionId: ref.localId,
                                runtimeId: `${ref.pluginId}/mcp.servers/${ref.localId}`, sessionId: hostSession.sessionId,
                                occurrenceId, sourceCustody, signal: mcpParams.signal, isCurrent: isOccurrenceCurrent,
                            }) : hostSession.currentSession;
                        const stableService = mcpHost.bind({ ...seed, contribution: { id: ref.localId,
                            qualifiedId: `${ref.pluginId}/mcp.servers/${ref.localId}` }, ...(currentSession ? { currentSession } : {}) });
                        const attachmentKey = [
                            mcpParams.pluginId,
                            occurrenceId,
                            hostSession.sessionId,
                            hostSession.bindingId,
                            item.ref.pluginId,
                            item.ref.localId,
                        ].join('\0');
                        let attachment = sessionAttachments.get(attachmentKey);
                        if (!attachment) {
                            attachment = (async () => {
                                const client = await stableService.connect(item.ref, hostSession.sessionId
                                    ? { sessionId: hostSession.sessionId, elicitation: { mode: 'hostMediated', sessionId: hostSession.sessionId } }
                                    : { elicitation: { mode: 'reject' } });
                                try {
                                    const tools = await client.listTools();
                                    const spec: PluginHostedMcpServerSpec = Object.freeze({
                                        id: `stable-${randomUUID()}`,
                                        name: selected.name,
                                        transport: Object.freeze({
                                            kind: 'hosted',
                                            exposure: Object.freeze({
                                                kind: 'loopbackHttp',
                                                requested: true,
                                            }),
                                        }),
                                        hosted: Object.freeze({
                                            tools: Object.freeze(tools.items.map((tool) => Object.freeze({
                                                name: tool.name,
                                                ...(tool.description === undefined ? {} : { description: tool.description }),
                                                inputSchema: tool.inputSchema,
                                                ...(tool.outputSchema === undefined ? {} : { outputSchema: tool.outputSchema }),
                                                async handler(args: unknown, context: Readonly<{ signal: AbortSignal }>) {
                                                    const result = await client.callTool(
                                                        tool.name,
                                                        cloneLegacyMcpHandlerInput(args),
                                                        { signal: context.signal },
                                                    );
                                                    return Object.freeze({
                                                        content: Object.freeze([Object.freeze({
                                                            type: 'text' as const,
                                                            text: JSON.stringify(result),
                                                        })]),
                                                    });
                                                },
                                            }))),
                                        }),
                                    });
                                    const handle = await createPluginHostedMcpServerHandle({
                                        pluginId: mcpParams.pluginId,
                                        spec,
                                        registry: hostedRegistry,
                                        startRuntimeEndpoint: startPluginHostedMcpLoopbackServer,
                                        toolNameSource: 'mcpServer',
                                    });
                                    if (!handle.endpoint || handle.endpoint.kind !== 'loopbackHttp') {
                                        await handle.dispose();
                                        throw new PluginError({
                                            code: 'plugin_mcp_transport_unavailable',
                                            message: 'Hosted MCP session attachment is unavailable',
                                        });
                                    }
                                    let disposed = false;
                                    const dispose = async () => {
                                        if (disposed) return;
                                        disposed = true;
                                        sessionAttachments.delete(attachmentKey);
                                        const results = await Promise.allSettled([
                                            handle.dispose(),
                                            client.dispose(),
                                        ]);
                                        const failures = results.flatMap((result) => (
                                            result.status === 'rejected' ? [result.reason] : []
                                        ));
                                        if (failures.length > 0) {
                                            throw new AggregateError(failures, 'MCP session attachment cleanup failed');
                                        }
                                    };
                                    const resolved: ResolvedSessionMcpServer = Object.freeze({
                                        id: selected.id,
                                        name: selected.name,
                                        ...(selected.title ? { title: selected.title } : {}),
                                        transport: Object.freeze({
                                            kind: 'http',
                                            url: handle.endpoint.url,
                                            headers: handle.endpoint.headers,
                                        }),
                                        scope: Object.freeze({
                                            ...(hostSession.sessionId ? { sessionId: hostSession.sessionId } : { executionRunId: hostSession.executionRunId }),
                                            directory: hostSession.directory,
                                        }),
                                    });
                                    const owned = Object.freeze({ resolved, dispose });
                                    mcpParams.addDisposable?.(owned);
                                    return owned;
                                } catch (error) {
                                    await Promise.resolve(client.dispose()).catch(() => {});
                                    throw error;
                                }
                            })().catch((error) => {
                                sessionAttachments.delete(attachmentKey);
                                throw error;
                            });
                            sessionAttachments.set(attachmentKey, attachment);
                        }
                        projected[index] = (await attachment).resolved;
                    }
                    return Object.freeze(projected.sort((left, right) => (
                        left.id.localeCompare(right.id) || left.name.localeCompare(right.name)
                    )));
                },
            });
        },
        async discoverMcpServersForDetection(detectionParams) {
            const declaration = (authoritativeContributes.mcpDiscoverySources ?? []).find((candidate) => (
                candidate.pluginId === detectionParams.pluginId
                && candidate.definition.id === detectionParams.localId
            ));
            const target = authoritativeContributes.activationTargets.find((candidate) => (
                candidate.pluginId === detectionParams.pluginId
            ));
            if (!declaration || !target) {
                throw new PluginError({
                    code: 'plugin_mcp_discovery_source_undeclared',
                    message: 'MCP discovery source is not declared',
                });
            }
            const occurrenceId = readCurrentPluginOccurrenceId(detectionParams.pluginId);
            if (!occurrenceId) {
                throw new PluginError({
                    code: 'plugin_generation_stale',
                    message: 'MCP discovery source occurrence is no longer current',
                });
            }
            const correlationId = randomUUID();
            const ref = Object.freeze({
                pluginId: detectionParams.pluginId,
                localId: detectionParams.localId,
            });
            const attachmentKey = mcpDiscoveryAttachmentKey(correlationId, ref);
            const seed: PluginInvocationServicesSeed = Object.freeze({
                plugin: Object.freeze({
                    id: detectionParams.pluginId,
                    version: target.manifest.version,
                }),
                contribution: Object.freeze({
                    id: detectionParams.localId,
                    qualifiedId: `${detectionParams.pluginId}/mcp.discoverySources/${detectionParams.localId}`,
                }),
                occurrenceId,
                sourceCustody: readCurrentPluginSourceCustody(detectionParams.pluginId) ?? undefined,
                correlationId,
                surface: 'cli',
                ...(detectionParams.input.sessionId
                    ? { session: Object.freeze({ id: detectionParams.input.sessionId }) }
                    : {}),
                signal: composePluginConsumerSignal(detectionParams.pluginId, detectionParams.signal),
                // Discovery is itself an activation demand. The generation may
                // be current before this source has published its binding;
                // the stable MCP owner demands it and final policy then
                // revalidates activation/currentness before peer execution.
                isOccurrenceCurrent: () => isPluginConsumerCurrent(detectionParams.pluginId),
            });
            try {
                await mcpHost.bind(seed).discover(ref, {
                    input: Object.freeze({
                        ...(detectionParams.input.accountId === undefined
                            ? {}
                            : { accountId: detectionParams.input.accountId }),
                        ...(detectionParams.input.workspaceId === undefined
                            ? {}
                            : { workspaceId: detectionParams.input.workspaceId }),
                        ...(detectionParams.input.directory === undefined
                            ? {}
                            : { directory: detectionParams.input.directory }),
                    }),
                }, { signal: detectionParams.signal });
                const attachment = mcpDiscoveryAttachments.get(attachmentKey);
                return Object.freeze({
                    endpoints: attachment?.endpoints ?? Object.freeze([]),
                    ...(attachment?.detectedServers ? { detectedServers: attachment.detectedServers } : {}),
                    warnings: projectPluginMcpDiscoveryWarningsToLegacyDetection(
                        declaration.definition.metadata?.agentId,
                        attachment?.warnings,
                    ),
                });
            } finally {
                mcpDiscoveryAttachments.delete(attachmentKey);
            }
        },
        createPluginSettingsService(settingsParams) {
            if (settingsParams.accountSettingsRecordAdapter) {
                // A requester supplies an Account record owner, never an ambient daemon record.
                if (settingsParams.scope.kind !== 'account') return null;
                const seed = createProjectionPluginInvocationSeed(settingsParams);
                if (!seed) return null;
                const host = createProductionPluginSettingsHostFactory({
                    accountScoped: true,
                    accountSettingsRecordAdapter: settingsParams.accountSettingsRecordAdapter,
                    broker: createStablePluginEventsBroker(),
                })((authoritativeContributes.settings ?? []).flatMap(entry => entry.pluginId && entry.definition.scope === 'account'
                    ? [{ pluginId: entry.pluginId, contribution: entry.definition }] : []));
                return host.bind(seed)?.forScope(settingsParams.scope) ?? null;
            }
            return createAmbientPluginSettingsService(settingsParams);
        },
        createPluginSecretsService(secretParams) {
            const services = createProjectionPluginServices(secretParams);
            return services?.availability('secrets').status === 'available'
                ? services.secrets
                : null;
        },
        createDaemonPluginSecretAdministrationPort(secretParams) {
            const seed = createProjectionPluginInvocationSeed(secretParams);
            return seed
                ? invocationServiceOwners.bindDaemonPluginSecretAdministrationPort(seed)
                : null;
        },
        createPluginEventsService(eventParams) {
            const signal = composePluginConsumerSignal(
                eventParams.pluginId,
                eventParams.signal,
            );
            const seed = Object.freeze({
                plugin: Object.freeze({ id: eventParams.pluginId, version: eventParams.pluginVersion }),
                contribution: Object.freeze({ id: 'events', qualifiedId: `${eventParams.pluginId}/events` }),
                occurrenceId: readCurrentPluginOccurrenceId(eventParams.pluginId)!,
                correlationId: randomUUID(),
                surface: 'agent' as const,
                signal,
                isOccurrenceCurrent: () => (
                    !signal.aborted
                    && isPluginConsumerCurrent(eventParams.pluginId)
                    && activatedRegistry.activatedPluginIds.has(eventParams.pluginId)
                ),
            });
            const binding = invocationServiceOwners.createOrdinaryServiceBinding(
                seed.occurrenceId,
                `${seed.contribution.qualifiedId}:${seed.correlationId}:binding`,
            );
            const services = invocationServiceOwners.createServices(seed, binding);
            return services.availability('events').status === 'available' ? services.events.plugin : null;
        },
        async attestRetainedRunnerAgentServiceBinding(input) {
            return await verifyRetainedRunnerAgentServiceBinding(
                input.binding,
                'plugin_services_retained_generation_untrusted',
                input.runnerSnapshotIdentity,
            );
        },
        async acquireRetainedRunnerAgentPurposeContributions(input) {
            const paths = resolvePluginStorePaths({
                happyHomeDir: params?.happyHomeDir,
            });
            const readHardRevocationRevision = async () =>
                await readCurrentPluginHardRevocationRevision({
                    paths,
                    pluginId: input.binding.pluginId,
                });
            if (
                await readHardRevocationRevision()
                    !== input.pluginHardRevocationRevision
            ) return null;
            const verified =
                await verifyRetainedRunnerAgentServiceBinding(
                    input.binding,
                    'plugin_services_retained_generation_untrusted',
                    input.runnerSnapshotIdentity,
                );
            if (
                await readHardRevocationRevision()
                    !== input.pluginHardRevocationRevision
            ) return null;

            const provenance = verified.manifestAuthority
                === 'bundled_first_party'
                ? 'first_party' as const
                : 'external' as const;
            const declaredAgent = projectManifestAgentContribution({
                definition: verified.declaredAgent,
                provenance,
                source: {
                    kind: provenance === 'first_party'
                        ? 'bundled'
                        : 'package',
                },
                pluginId: verified.binding.pluginId,
                admittedAgentId: verified.binding.agentId,
                systemTools: verified.manifest.contributes.systemTools,
                hostAccess: verified.manifest.hostAccess,
            });
            const retainedLeaf = await loadRetainedAgentRuntimeLeaf({
                paths,
                binding: verified.binding,
                ...(verified.sourceKind === 'development' ? {
                    developmentOccurrenceId: verified.cacheIdentity,
                    ...(isRunnerPinnedDevelopmentAgentSource(verified.binding) ? {
                        developmentRunnerSnapshotIdentity: input.runnerSnapshotIdentity,
                    } : {}),
                } : {}),
            });
            let acquired = false;
            try {
                const catalogEntry = retainedLeaf.resolveConnectedAccountLaunchCatalogEntry
                    ? await retainedLeaf.resolveConnectedAccountLaunchCatalogEntry()
                    : retainedLeaf.catalogEntry;
                if (await readHardRevocationRevision() !== input.pluginHardRevocationRevision) {
                    return null;
                }
                const retainedAgent = Object.freeze({
                    ...declaredAgent,
                    catalogEntry,
                });
                const retainedContributes = createResolvedContributionRegistry({
                    agents: Object.freeze([retainedAgent]),
                    actions: Object.freeze([]),
                    resources: Object.freeze([]),
                    activationTargets: Object.freeze([]),
                    immutableGenerationIdsByPluginId:
                        verified.binding.sourceCustody.kind === 'managed'
                            ? Object.freeze({
                                [verified.binding.pluginId]:
                                    verified.binding.sourceCustody
                                        .immutableGenerationId,
                            })
                            : Object.freeze({}),
                });
                let released = false;
                const lease = Object.freeze({
                    contributes: retainedContributes,
                    // The Session marker/authority document retains G. Current H/I
                    // may move without invalidating G; hard revocation is fenced by
                    // the daemon authority owner and the revision reads above.
                    isCurrent: () => !released,
                    async release() {
                        if (released) return;
                        released = true;
                        await retainedLeaf.dispose();
                    },
                });
                acquired = true;
                return lease;
            } finally {
                if (!acquired) await retainedLeaf.dispose();
            }
        },
        async createRetainedRunnerAgentCurrentGlobalActionsService(
            agentParams,
        ) {
            const verified =
                await verifyRetainedRunnerAgentServiceBinding(
                    agentParams.binding,
                    'plugin_services_retained_generation_unavailable',
                    agentParams.runnerSnapshotIdentity,
                );
            if (!agentParams.isOccurrenceCurrent()) {
                throw new PluginError({
                    code:
                        'plugin_services_retained_generation_untrusted',
                    message:
                        `Retained Agent '${verified.binding.agentId}' no longer has exact live daemon-service authority`,
                });
            }
            const currentTarget =
                requireCurrentGlobalRetainedAgentTarget(
                    verified.binding,
                );
            const currentOccurrenceId = readCurrentPluginOccurrenceId(
                verified.binding.pluginId,
            );
            const currentSourceCustody = readCurrentPluginSourceCustody(
                verified.binding.pluginId,
            );
            if (!currentOccurrenceId || !currentSourceCustody) {
                throw new PluginError({
                    code: 'plugin_services_current_global_unavailable',
                    message: `Current global services for retained Agent '${verified.binding.agentId}' are unavailable`,
                });
            }
            const seed = Object.freeze({
                plugin: Object.freeze({
                    id: currentTarget.pluginId,
                    version: currentTarget.manifest.version,
                }),
                contribution: Object.freeze({
                    id: verified.binding.localAgentId,
                    qualifiedId:
                        resolveAgentContributionQualifiedId({
                            pluginId: verified.binding.pluginId,
                            localId: verified.binding.localAgentId,
                        }),
                }),
                occurrenceId: currentOccurrenceId,
                sourceCustody: currentSourceCustody,
                resolveCurrentPluginMaterializationRef: () =>
                    resolveCurrentPluginMaterializationRef(
                        currentTarget.pluginId,
                    ),
                correlationId: agentParams.correlationId,
                ...(agentParams.processOwner ? { processOwner: agentParams.processOwner } : {}),
                surface: 'agent' as const,
                session: Object.freeze({
                    id: agentParams.sessionId,
                }),
                signal: agentParams.signal,
                ...(agentParams.readActiveTurnAdmissionWitness
                    ? {
                        readActiveTurnAdmissionWitness:
                            agentParams.readActiveTurnAdmissionWitness,
                    }
                    : {}),
                isOccurrenceCurrent:
                    agentParams.isOccurrenceCurrent,
            });
            const binding =
                invocationServiceOwners
                    .createOrdinaryServiceBinding(
                        seed.occurrenceId,
                        `${seed.contribution.qualifiedId}:${seed.correlationId}:current-global-actions`,
                    );
            return invocationServiceOwners.createServices(seed, binding).actions;
        },
        async createRetainedRunnerAgentCurrentGlobalMcpService(
            agentParams,
        ) {
            const verified =
                await verifyRetainedRunnerAgentServiceBinding(
                    agentParams.binding,
                    'plugin_services_retained_generation_unavailable',
                    agentParams.runnerSnapshotIdentity,
                );
            if (!agentParams.isOccurrenceCurrent()) {
                throw new PluginError({
                    code:
                        'plugin_services_retained_generation_untrusted',
                    message:
                        `Retained Agent '${verified.binding.agentId}' no longer has exact live daemon-service authority`,
                });
            }
            const currentTarget =
                requireCurrentGlobalRetainedAgentTarget(
                    verified.binding,
                );
            const currentOccurrenceId = readCurrentPluginOccurrenceId(
                verified.binding.pluginId,
            );
            const currentSourceCustody = readCurrentPluginSourceCustody(
                verified.binding.pluginId,
            );
            if (!currentOccurrenceId || !currentSourceCustody) {
                throw new PluginError({
                    code: 'plugin_services_current_global_unavailable',
                    message: `Current global services for retained Agent '${verified.binding.agentId}' are unavailable`,
                });
            }
            const seed = Object.freeze({
                plugin: Object.freeze({
                    id: currentTarget.pluginId,
                    version: currentTarget.manifest.version,
                }),
                contribution: Object.freeze({
                    id: verified.binding.localAgentId,
                    qualifiedId:
                        resolveAgentContributionQualifiedId({
                            pluginId: verified.binding.pluginId,
                            localId: verified.binding.localAgentId,
                        }),
                }),
                occurrenceId: currentOccurrenceId,
                sourceCustody: currentSourceCustody,
                resolveCurrentPluginMaterializationRef: () =>
                    resolveCurrentPluginMaterializationRef(
                        currentTarget.pluginId,
                    ),
                correlationId: agentParams.correlationId,
                surface: 'agent' as const,
                session: Object.freeze({
                    id: agentParams.sessionId,
                }),
                signal: agentParams.signal,
                isOccurrenceCurrent:
                    agentParams.isOccurrenceCurrent,
            });
            const policy = invocationServiceOwners
                .resolveInvocationHostPolicy({
                    pluginId: currentTarget.pluginId,
                    occurrenceId: seed.occurrenceId,
                    qualifiedId:
                        seed.contribution.qualifiedId,
                }, {
                    hostAccessRequests:
                        currentGlobalHostAccessRequests(
                            currentTarget,
                            verified.binding.localAgentId,
                        ),
                    surface: seed.surface,
                    sessionId: agentParams.sessionId,
                    signal: seed.signal,
                });
            return invocationServiceOwners
                .createServices(seed, policy.serviceBinding)
                .mcp;
        },
        async createRetainedRunnerAgentCurrentGlobalExternalSessionsService(
            agentParams,
        ) {
            const verified =
                await verifyRetainedRunnerAgentServiceBinding(
                    agentParams.binding,
                    'plugin_services_retained_generation_unavailable',
                    agentParams.runnerSnapshotIdentity,
                );
            if (!agentParams.isOccurrenceCurrent()) {
                throw new PluginError({
                    code:
                        'plugin_services_retained_generation_untrusted',
                    message:
                        `Retained Agent '${verified.binding.agentId}' no longer has exact live daemon-service authority`,
                });
            }
            return bindCurrentGlobalExternalSessionsForPublicCaller({
                pluginId: verified.binding.pluginId,
                contribution: Object.freeze({
                    id: verified.binding.localAgentId,
                    qualifiedId:
                        resolveAgentContributionQualifiedId({
                            pluginId: verified.binding.pluginId,
                            localId: verified.binding.localAgentId,
                        }),
                }),
                surface: 'agent',
                sessionId: agentParams.sessionId,
                signal: agentParams.signal,
                isOccurrenceCurrent: agentParams.isOccurrenceCurrent,
            });
        },
        async createRetainedRunnerAgentInvocationServices(agentParams) {
            const storePaths = resolvePluginStorePaths({
                happyHomeDir: params?.happyHomeDir,
            });
            const verified =
                await verifyRetainedRunnerAgentServiceBinding(
                    agentParams.binding,
                    'plugin_services_retained_managed_dependency_unavailable',
                    agentParams.runnerSnapshotIdentity,
                );
            const {
                binding,
                manifest,
                manifestAuthority,
                declaredAgent,
            } = verified;
            if (!agentParams.isOccurrenceCurrent()) {
                throw new PluginError({
                    code:
                        'plugin_services_retained_generation_untrusted',
                    message:
                        `Retained Agent '${binding.agentId}' no longer has exact live daemon-service authority`,
                });
            }

            const optionalAccess = resolveOptionalAccess(binding.pluginId);
            // The retained declaration bounds the purpose. Current selection
            // must cover any optional Connected Account request at admission.
            const retainedHostAccess = retainedAgentHostAccessRequests(verified)
                .filter(({ request, required }) => (
                    request.capability !== 'connectedAccounts'
                    || isPluginHostAccessRequestAuthorizedBySelection({
                        pluginId: binding.pluginId,
                        request,
                        required,
                        optionalAccess,
                    })
                ));
            const currentSourceCustody = readCurrentPluginSourceCustody(
                binding.pluginId,
            );
            const currentOccurrenceId = currentSourceCustody
                && pluginSourceCustodyEqual(
                    currentSourceCustody,
                    binding.sourceCustody,
                )
                ? readCurrentPluginOccurrenceId(binding.pluginId)
                : null;
            const retainedInvocationOccurrenceId = currentOccurrenceId
                ?? createPluginRuntimeOccurrenceId(binding.pluginId);
            const seed = Object.freeze({
                plugin: Object.freeze({
                    id: binding.pluginId,
                    version: binding.pluginVersion,
                }),
                contribution: Object.freeze({
                    id: binding.localAgentId,
                    qualifiedId: resolveAgentContributionQualifiedId({
                        pluginId: binding.pluginId,
                        localId: binding.localAgentId,
                    }),
                }),
                occurrenceId: retainedInvocationOccurrenceId,
                sourceCustody: binding.sourceCustody,
                correlationId: agentParams.correlationId,
                surface: 'agent' as const,
                session: Object.freeze({ id: agentParams.sessionId }),
                signal: agentParams.signal,
                // Immutable retained services follow the admitted runner invocation lifetime.
                ...(verified.sourceKind === 'managed' ? { retirementSignal: agentParams.signal } : {}),
                isOccurrenceCurrent: agentParams.isOccurrenceCurrent,
            });
            const composedHostAccess = composeProviderBindingProcessAccess({
                requests: retainedHostAccess.map(
                    ({ request }) => request,
                ),
                providerRequirements:
                    declaredAgent.providerRequirements ?? null,
                environment: agentParams.environment,
                providerBindingActive: agentParams.providerBindingActive,
            });
            const invocationHostAccess = composedHostAccess.map(
                (request, index) => Object.freeze({
                    request,
                    required:
                        retainedHostAccess[index]!
                            .required,
                }),
            );
            const systemToolDefinitions = projectPluginSystemToolContributions(
                manifest.contributes.systemTools ?? [],
            );
            const genericSystemTools = createPluginExecSystemToolResolver({
                definitions: systemToolDefinitions,
                registerGrant() {},
            });
            const systemTools = createDeclaredAgentCliSystemToolService({
                ...(!agentParams.agentCliLaunch ? { readMemberLaunch: () => readMemberAgentCliLaunchContext(params?.agentIsolation, 'retained_runner_agent_services') } : {}),
                agentId: binding.agentId,
                localAgentId: binding.localAgentId,
                binding: declaredAgent.catalog?.agentCliSystemTool,
                ...(declaredAgent.cli ? { runtimeSpec: projectNativeAgentCliRuntimeDescriptor({
                    agentId: binding.agentId, pluginId: binding.pluginId, title: declaredAgent.title, cli: declaredAgent.cli,
                }) } : {}),
                agentCliLaunch: agentParams.agentCliLaunch,
                definitions: systemToolDefinitions,
                processEnv: createAgentCliHostResolutionEnvironment({
                    ...(params?.happyHomeDir ? { happyHomeDir: params.happyHomeDir } : {}),
                }),
                delegate: genericSystemTools,
            });
            const retainedManagedDependencies = binding.sourceCustody.kind === 'development'
                && currentOccurrenceId
                ? managedDependencies
                : await createRetainedRunnerManagedDependenciesHost({
                    paths: storePaths,
                    binding,
                    hostAccessRequests: retainedHostAccess,
                    retention:
                        mergeRunnerManagedDependencyRetentionV1(
                            agentParams.managedDependencyRetention,
                        ),
                    agentManifestAuthority: manifestAuthority,
                    ...(agentParams.runnerSnapshotIdentity
                        ? { runnerSnapshotIdentity: agentParams.runnerSnapshotIdentity }
                        : {}),
                    env: process.env,
                });
            const retainedExecutableResolver =
                createStableManagedExecutableResolver({
                    systemTools: (manifest.contributes.systemTools ?? [])
                        .map(
                            (definition) => Object.freeze({
                                provenance:
                                    manifestAuthority
                                        === 'bundled_first_party'
                                        ? 'first_party' as const
                                        : 'external' as const,
                                source: Object.freeze({
                                    kind:
                                        manifestAuthority
                                            === 'bundled_first_party'
                                            ? 'bundled' as const
                                            : 'path' as const,
                                }),
                                pluginId: binding.pluginId,
                                definition,
                            }),
                        ),
                    managedDependencies:
                        retainedManagedDependencies,
                    resolveSystemTool:
                        resolveDeclaredSystemTool,
                });
            const eventDeclarationsByPluginId = new Map(
                activatedRegistry.eventDeclarationsByPluginId,
            );
            eventDeclarationsByPluginId.set(
                binding.pluginId,
                Object.freeze([
                    ...(manifest.contributes.events ?? []),
                ]),
            );
            const activePluginIds = new Set(
                activatedRegistry.activatedPluginIds,
            );
            activePluginIds.add(binding.pluginId);
            const sourceIdentity = binding.sourceCustody.kind === 'managed'
                ? binding.sourceCustody.immutableGenerationId : verified.cacheIdentity;
            const retainedResources = (manifest.contributes.resources ?? []).length > 0
                ? await createRetainedRunnerPluginResources({
                    sourceIdentity,
                    pluginId: binding.pluginId,
                    rootPath: verified.rootPath,
                    declarations: manifest.contributes.resources ?? [],
                    ...(manifest.brand?.iconResourceId === undefined ? {} : { brandIconResourceId: manifest.brand.iconResourceId }),
                    ...(manifest.brand?.monochrome === undefined ? {} : { brandMonochrome: manifest.brand.monochrome }),
                    ...(verified.sourceKind === 'managed' ? { files: (await readPreparedImmutablePluginGeneration({
                        paths: storePaths, immutableGenerationId: sourceIdentity,
                    })).record.files } : {}),
                    isSourceCurrent: agentParams.isOccurrenceCurrent,
                    ...(currentOccurrenceId && resourcesOwner ? { liveOwner: resourcesOwner } : {}),
                })
                : null;
            const services = invocationServiceOwners.createOperationServices(
                seed,
                {
                    filesystemRoots: Object.freeze({
                        pluginData: join(
                            storePaths.storageDir,
                            binding.pluginId,
                            'fs',
                        ),
                        workspace: agentParams.cwd,
                        projects: new Map(),
                    }),
                    hostAccessRequests:
                        Object.freeze(invocationHostAccess),
                    executionRealm: 'runner',
                    resolveExecutable:
                        retainedExecutableResolver,
                    ...(agentParams.exactPurposeBindingSubjectId
                        ? { exactPurposeBindingSubjectId: agentParams.exactPurposeBindingSubjectId }
                        : {}),
                    ...(agentParams.connectedAccountsOwner
                        ? { connectedAccountsOwner: agentParams.connectedAccountsOwner }
                        : {}),
                    // Launch-time Provider/profile environment is runner-only.
                    // Stable daemon services rematerialize current account and
                    // HostAccess facts through their owning services.
                    environment: Object.freeze({}),
                    systemTools,
                    settingsDeclarations: Object.freeze(
                        (manifest.contributes.settings ?? []).map(
                            (contribution) => Object.freeze({
                                pluginId: binding.pluginId,
                                contribution,
                            }),
                        ),
                    ),
                    secretDeclarations: collectDeclaredPluginSecrets([
                        Object.freeze({
                            pluginId: binding.pluginId,
                            manifest,
                        }),
                    ]),
                    eventDeclarationsByPluginId,
                    activePluginIds,
                    resources: retainedResources?.owner ?? null,
                    retainedRunner: { detached: currentOccurrenceId === null },
                    // Exact G HostAccess scopes and the live daemon turn
                    // authority fence the stable binary-safe transport.
                    // Request interception is installation-wide current-global
                    // policy, while Voice credentials and final policy remain
                    // separate G-incompatible private callback authorities.
                    httpBinding: Object.freeze({
                        interceptorRegistry:
                            currentGlobalRequestInterceptorRegistry,
                        credentialBindingHost: null,
                    }),
                    notificationCategories: Object.freeze(
                        (manifest.contributes.notifications ?? [])
                            .map((definition) => Object.freeze({
                                pluginId:
                                    binding.pluginId,
                                definition,
                            })),
                    ),
                },
            );
            const resourceDescriptors = retainedResources && services.availability('resources').status === 'available'
                ? retainedResources.describe(services.resources) : {};
            const eventSubscriptions = Object.freeze(
                (manifest.contributes.events ?? []).flatMap(
                    (entry): PluginContributionRef[] => {
                        if (entry.kind !== 'subscription') return [];
                        if (entry.target.kind !== 'plugin') return [];
                        return [
                            typeof entry.target.event === 'string'
                                ? Object.freeze({
                                    pluginId:
                                        binding.pluginId,
                                    localId: entry.target.event,
                                })
                                : Object.freeze({
                                    ...entry.target.event,
                                }),
                        ];
                    },
                ),
            );
            return Object.freeze({
                services,
                ...(services.availability('events').status === 'available' ? {
                    bindHostEventsForAccount: (audience: import('./invocation/services/events').HostEventAccountAudience | undefined) => (
                        createPluginInvocationHostEventsService({
                            seed: audience ? { ...seed, hostEventAccountAudience: audience } : seed,
                            broker: invocationServiceOwners.stableEventsBroker,
                        })
                    ),
                } : {}),
                ...(params?.agentIsolation ? { agentIsolation: params.agentIsolation } : {}),
                resourceDescriptors:
                    Object.freeze(resourceDescriptors),
                subscriptionCapabilities: Object.freeze({
                    settingsWatch:
                        services.availability('settings').status
                            === 'available',
                    eventSubscriptions,
                    resourceWatches: Object.freeze([]),
                    notificationPreferencesWatch:
                        services.availability('notifications').status
                            === 'available',
                }),
            });
        },
        async createAgentInvocationServices(agentParams) {
            const prepared = await prepareAgentInvocationServiceOperation(agentParams);
            return invocationServiceOwners.createOperationServices(prepared.seed, prepared.operation);
        },
        async prepareBackgroundServiceProcessAgentServices(agentParams) {
            const prepared = await prepareAgentInvocationServiceOperation({
                ...agentParams,
                isOccurrenceCurrent: () => isCurrentPluginOccurrence(agentParams.pluginId, agentParams.occurrenceId),
            });
            return invocationServiceOwners.prepareBackgroundServiceProcessOperationServices(prepared.seed, prepared.operation);
        },
        ...(resourcesOwner ? {
            getPluginUiResourceCapability(pluginId: string) {
                return resourcesOwner.getPluginUiResourceCapability(pluginId);
            },
            applyResourceSessionAccessWitness(params: ResourceSessionAccessWitness) {
                resourcesOwner.applySessionAccessWitness(params);
            },
            getPluginBrandAsset(pluginId: string) {
                return resourcesOwner.getPluginBrandAsset(pluginId);
            },
        } : {}),
        async resolvePromptAssetBlocks(promptParams) {
            const routingId = resolveAgentRoutingId(promptParams.agentId, authoritativeContributes.agents);
            if (routingId === null) return Object.freeze([]);
            const agents = authoritativeContributes.agents.filter((agent) => (
                agent.id === routingId && agent.pluginId
            ));
            if (agents.length === 0) return Object.freeze([]);
            if (agents.length !== 1) {
                throw new Error(`Prompt asset Agent identity '${promptParams.agentId}' is ambiguous`);
            }
            const agent = agents[0]!;
            const excludedPluginIds = new Set(
                promptParams.excludePluginIds ?? [],
            );
            return await bindPromptAssetContributionBlocks({
                onOptionalUnavailable: promptParams.onOptionalUnavailable,
                promptAssets: (authoritativeContributes.promptAssets ?? [])
                    .filter((asset) => !excludedPluginIds.has(asset.pluginId)),
                resolveContributionOccurrence: (pluginId) => (
                    candidateOccurrenceIdsByPluginId.get(pluginId) ?? null
                ),
                isContributionOccurrenceCurrent: (pluginId, occurrenceId) => (
                    consumerAssembly.isPluginCurrent(pluginId)
                    && candidateOccurrenceIdsByPluginId.get(pluginId) === occurrenceId
                ),
                resources: resourcesOwner,
                agent: {
                    pluginId: agent.pluginId!,
                    localId: agent.identity?.localId ?? agent.definition.id,
                },
                ...(promptParams.selectedAsset ? { selectedAsset: promptParams.selectedAsset } : {}),
                signal: promptParams.signal ?? new AbortController().signal,
                isOccurrenceCurrent: () => isPluginConsumerCurrent(agent.pluginId!),
                facts: {
                    'plugin.enabled': true,
                    'session.exists': Boolean(promptParams.sessionId),
                    'session.agentId': routingId,
                    'project.exists': Boolean(promptParams.projectId),
                    'browser.exists': false,
                    'host.platform': 'desktop',
                    'host.feature': Object.freeze([...(promptParams.featureIds ?? [])]),
                    ...(promptParams.machineId ? { 'machine.id': promptParams.machineId } : {}),
                    ...(promptParams.projectId ? { 'project.id': promptParams.projectId } : {}),
                },
            });
        },
        async readUiResource(resourceParams) {
            await prepareUiResourceDemand(resourceParams);
            if (!consumerAssembly.isOccurrenceCurrent()) {
                throw new PluginError({ code: 'plugin_generation_stale', message: 'Plugin generation is stale' });
            }
            if (!isCurrentPluginOccurrence(
                resourceParams.callerPluginId,
                resourceParams.expectedCallerOccurrenceId,
            )) {
                throw new PluginError({ code: 'plugin_generation_stale', message: 'Plugin generation is stale' });
            }
            if (!resourcesOwner || !resourcesOwner.hasPlugin(resourceParams.callerPluginId)) {
                throw new PluginError({
                    code: 'plugin_resource_service_unavailable',
                    message: 'Committed plugin resources are unavailable',
                });
            }
            const readController = new AbortController();
            const signal = resourceParams.signal
                ? AbortSignal.any([resourceParams.signal, readController.signal]) : readController.signal;
            const isResourceBindingCurrent = () => (
                consumerAssembly.isOccurrenceCurrent()
                && isCurrentPluginOccurrence(
                    resourceParams.callerPluginId,
                    resourceParams.expectedCallerOccurrenceId,
                )
            );
            const assertResourceBindingCurrent = (): void => {
                if (signal.aborted) {
                    throw new PluginError({
                        code: 'plugin_resource_aborted',
                        message: 'Resource operation was aborted',
                    });
                }
                if (!isResourceBindingCurrent()) {
                    throw new PluginError({ code: 'plugin_generation_stale', message: 'Plugin generation is stale' });
                }
            };
            try {
                assertResourceBindingCurrent();
                const service = await resourcesOwner.bindForResource({
                    pluginId: resourceParams.callerPluginId,
                    resourceId: resourceParams.resourceId,
                    preferDemandedSnapshot: true,
                    ...(resourceParams.requesterAccountId ? { requesterAccountId: resourceParams.requesterAccountId } : {}),
                    ...(resourceParams.requesterContext ? { requesterContext: resourceParams.requesterContext } : {}),
                    ...(resourceParams.query ? { query: resourceParams.query } : {}),
                    signal,
                    isOccurrenceCurrent: isResourceBindingCurrent,
                    ...(resourceParams.context === undefined ? {} : { context: resourceParams.context }),
                });
                assertResourceBindingCurrent();
                return await service.read(resourceParams.resourceId, { signal });
            } finally { readController.abort(); }
        },
        async readUiStoredImage(imageParams) {
            const current = () => !imageParams.signal?.aborted && consumerAssembly.isOccurrenceCurrent()
                && isCurrentPluginOccurrence(imageParams.callerPluginId, imageParams.expectedCallerOccurrenceId);
            const assertCurrent = () => {
                if (!current()) throw new PluginError({ code: 'plugin_generation_stale', message: 'Plugin image reader retired' });
            };
            assertCurrent();
            const target = resolveExactActivationTarget(imageParams.callerPluginId);
            if (!target) throw new PluginError({ code: 'plugin_session_scope_unavailable', message: 'Plugin Session read scope is unavailable' });
            const { serviceBinding } = invocationServiceOwners.resolveInvocationHostPolicy({
                pluginId: target.pluginId,
                occurrenceId: imageParams.expectedCallerOccurrenceId,
                qualifiedId: `${target.pluginId}/ui/stored-image`,
            }, {
                hostAccessRequests: resolvePluginManifestHostAccessRequests(target.manifest),
                surface: 'ui',
                sessionId: imageParams.media.file.sessionId,
                ...(imageParams.signal ? { signal: imageParams.signal } : {}),
            });
            const sessionScopes = serviceBinding.sessionScopes?.filter(scope => scope.access.includes('read'));
            if (!sessionScopes?.length) {
                throw new PluginError({ code: 'plugin_session_scope_unavailable', message: 'Plugin Session read scope is unavailable' });
            }
            const credentials = imageParams.requester?.credentials ?? await readSessionCredentials();
            if (!credentials) throw new PluginError({ code: 'plugin_sessions_not_authenticated', message: 'Session image read requires an Account' });
            const [raw, account] = await runWithServerHttpBaseUrl(imageParams.requester?.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(), () => Promise.all([
                fetchSessionById({ reason: 'session-content', token: credentials.token, sessionId: imageParams.media.file.sessionId, signal: imageParams.signal }),
                readAccountEncryptionCurrentnessForRead({ credentials, token: credentials.token, signal: imageParams.signal }),
            ]));
            assertCurrent();
            if (!raw || (raw.encryptionMode !== 'plain' && raw.encryptionMode !== 'e2ee') || raw.encryptionMode !== account.mode) {
                throw new PluginError({ code: 'plugin_session_media_encryption_mismatch', message: 'Session image encryption mode is unavailable or inconsistent' });
            }
            const metadata = tryDecryptSessionPresentationMetadataView({ credentials, rawSession: raw, accountEncryptionMode: account.mode });
            if (!metadata || typeof metadata.path !== 'string') {
                throw new PluginError({ code: 'plugin_session_media_unavailable', message: 'Session image metadata is unavailable' });
            }
            const verification = await verifySessionStructuredImageInput({
                cwd: metadata.path, sessionId: raw.id, image: sessionMediaToStructuredImageInput(imageParams.media),
                maxBytes: configuration.filesUploadMaxFileBytes,
                pluginAccess: {
                    scopes: sessionScopes,
                    session: projectPluginSessionAccessIdentity(raw, metadata),
                    accountEncryptionMode: account.mode, sessionEncryptionMode: raw.encryptionMode,
                },
            });
            assertCurrent();
            if (verification.status !== 'verified') throw new PluginError({ code: 'plugin_session_media_unavailable', message: 'Session image is outside the declared read scope or unavailable' });
            return { bytesBase64: verification.bytes.toString('base64'), mimeType: 'image/png', width: imageParams.media.width, height: imageParams.media.height };
        },
        async openUiResourceWatch(watchParams) {
            await prepareUiResourceDemand(watchParams);
            const watches = requireCurrentUiResourceWatches(
                watchParams.callerPluginId,
                watchParams.expectedCallerOccurrenceId,
            );
            return await watches.open({
                ...(watchParams.requesterAccountId ? { requesterAccountId: watchParams.requesterAccountId } : {}),
                ...(watchParams.requesterContext ? { requesterContext: watchParams.requesterContext } : {}),
                callerPluginId: watchParams.callerPluginId,
                subscriptionId: watchParams.subscriptionId,
                ...(watchParams.resourceId === undefined ? {} : { resourceId: watchParams.resourceId }),
                ...(watchParams.readAuthority === undefined ? {} : { readAuthority: watchParams.readAuthority }),
                ...(watchParams.selectedHostResource ? { selectedHostResource: watchParams.selectedHostResource } : {}),
                ...(watchParams.selectedSourcePluginId ? { selectedSourcePluginId: watchParams.selectedSourcePluginId } : {}),
                ...(watchParams.followHost ? { followHost: watchParams.followHost } : {}),
                ...(watchParams.context === undefined ? {} : { context: watchParams.context }),
            });
        },
        async pollUiResourceWatch(watchParams) {
            if (accountActivationSources && !await accountActivationSources.revalidate(watchParams.callerPluginId, watchParams.signal)) {
                if (watchParams.signal?.aborted) {
                    throw new PluginError({ code: 'plugin_resource_aborted', message: 'Resource operation was aborted' });
                }
                resourcesOwner?.retirePlugin(watchParams.callerPluginId);
                throw new PluginError({ code: 'plugin_generation_stale', message: 'Account Resource custody is no longer current' });
            }
            const watches = requireCurrentUiResourceWatches(
                watchParams.callerPluginId,
                watchParams.expectedCallerOccurrenceId,
            );
            return await watches.next({
                ...(watchParams.requesterAccountId ? { requesterAccountId: watchParams.requesterAccountId } : {}),
                callerPluginId: watchParams.callerPluginId,
                subscriptionId: watchParams.subscriptionId,
                ...(watchParams.waitMs === undefined ? {} : { waitMs: watchParams.waitMs }),
                ...(watchParams.signal ? { signal: watchParams.signal } : {}),
            });
        },
        closeUiResourceWatch(watchParams) {
            if (!uiResourceWatches) return false;
            return uiResourceWatches.close({
                ...(watchParams.requesterAccountId ? { requesterAccountId: watchParams.requesterAccountId } : {}),
                callerPluginId: watchParams.callerPluginId,
                subscriptionId: watchParams.subscriptionId,
            }) === true;
        },
        async resolveStructuredMessage(messageParams) {
            if (!consumerAssembly.isOccurrenceCurrent()) {
                throw new PluginError({ code: 'plugin_generation_stale', message: 'Plugin generation is stale' });
            }
            const consumer = resolveStablePluginStructuredMessageConsumer({
                registry: authoritativeContributes,
                expectedContributorOccurrenceId: messageParams.expectedContributorOccurrenceId,
                kind: messageParams.kind,
                payload: messageParams.payload,
                ...(messageParams.resourceRefs ? { resourceRefs: messageParams.resourceRefs } : {}),
                facts: messageParams.facts,
            });
            if (consumer.model.resources.length === 0) {
                return Object.freeze({ ...consumer, resources: Object.freeze([]) });
            }
            if (!resourcesOwner) {
                throw new PluginError({
                    code: 'plugin_resource_service_unavailable',
                    message: 'Committed plugin resources are unavailable',
                });
            }
            const signal = messageParams.signal ?? new AbortController().signal;
            const resources = await Promise.all(consumer.model.resources.map(async (reference) => {
                if (!resourcesOwner.hasPlugin(reference.identity.pluginId)) {
                    throw new PluginError({
                        code: 'plugin_resource_service_unavailable',
                        message: 'Committed plugin resources are unavailable',
                    });
                }
                const isResourceBindingCurrent = () => (
                    consumerAssembly.isOccurrenceCurrent()
                    && authoritativeContributes.occurrenceIdsByPluginId?.[consumer.model.identity.pluginId]
                        === messageParams.expectedContributorOccurrenceId
                    && isPluginConsumerCurrent(reference.identity.pluginId)
                );
                const assertResourceBindingCurrent = (): void => {
                    if (signal.aborted) {
                        throw new PluginError({
                            code: 'plugin_resource_aborted',
                            message: 'Resource operation was aborted',
                        });
                    }
                    if (!isResourceBindingCurrent()) {
                        throw new PluginError({ code: 'plugin_generation_stale', message: 'Plugin generation is stale' });
                    }
                };
                assertResourceBindingCurrent();
                const service = await resourcesOwner.bindForResource({
                    pluginId: reference.identity.pluginId,
                    resourceId: reference.identity.localId,
                    signal,
                    isOccurrenceCurrent: isResourceBindingCurrent,
                });
                assertResourceBindingCurrent();
                const value = await service.read(reference.identity.localId, { signal });
                return Object.freeze({ reference, ...value });
            }));
            return Object.freeze({ ...consumer, resources: Object.freeze(resources) });
        },
        async dispose(options) {
            retireLiveSubscriptionConsumers();
            const [mcpEventsResult, subscriptionsResult, activationResult] = await Promise.allSettled([
                automationAssembly.disposeMcpEventObserver(),
                Promise.all([...declaredEventSubscriptionBindings.values()].map((binding) => binding.dispose())),
                activationRegistryLease.release({
                    ...(options?.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
                    ...(options?.onError ? {
                        onError(event) {
                            switch (event.phase) {
                                case 'runtime_disposables':
                                case 'registered_disposables':
                                    options.onError?.({ pluginId: event.pluginId, phase: event.phase, error: event.error });
                                    break;
                                case 'target_activation':
                                    break;
                            }
                        },
                    } : {}),
                }),
            ]);
            registeredMcpEventTransports.clear();
            declaredEventSubscriptionBindings.clear();
            const failures = [mcpEventsResult, subscriptionsResult, activationResult]
                .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
                .map((result) => result.reason);
            if (failures.length === 1) throw failures[0];
            if (failures.length > 1) {
                throw new AggregateError(failures, 'Failed to dispose executable plugin runtime registry owners');
            }
        },
        uiResourceWatches,
        registerMcpEventTransport,
        discoverMcpEventCatalog: automationAssembly.discoverMcpEventCatalog,
        readMcpEventCatalog: automationAssembly.readMcpEventCatalog,
        reconcileMcpEventSubscriptions: automationAssembly.reconcileMcpEventSubscriptions,
        getMcpEventOpenConnectionCount: automationAssembly.getMcpEventOpenConnectionCount,
        fencePluginConsumers,
        subscribePluginOccurrenceFence(listener) {
            pluginOccurrenceFenceListeners.add(listener);
            return () => {
                pluginOccurrenceFenceListeners.delete(listener);
            };
        },
        retirePluginConsumers,
        retireConsumers,
        settleRetiredBackgroundServices: async (pluginIds) => {
            await activatedRegistry.settleRetiredBackgroundServices(pluginIds);
        },
        startAdoptedBackgroundServices: () => {
            if (!daemonDeclarationPublication) {
                activatedRegistry.startAdoptedBackgroundServices();
                return;
            }
            // Assemble claims locally before starting background consumers.
            // Their Collection demand shares the same receipts. The daemon
            // releases the transport after reporting Machine materializations.
            void prepareDaemonDeclarationClaims().catch(error => {
                if (consumerAssembly.isOccurrenceCurrent()) {
                    logger.debug('[PLUGIN RUNTIME] Adopted background declaration publication failed', {
                        error: projectPluginFailureText(error),
                    });
                }
            });
            void daemonDeclarationPublication.prepared.promise.then(() => {
                if (consumerAssembly.isOccurrenceCurrent()) activatedRegistry.startAdoptedBackgroundServices();
            }).catch(error => logger.warn('[PLUGIN RUNTIME] Adopted background-service start failed', {
                error: projectPluginFailureText(error),
            }));
        },
        startConfiguredActivation,
        isKnownUnconfigured: (pluginId, accountId) => sessionCredentials !== null
            && accountId === readAccountIdFromToken(sessionCredentials.token)
            && configurationActivationObserver?.isKnownEmpty(pluginId) === true,
        publishDeclaredEventSubscriptions,
        retireLiveSubscriptionConsumers,
        currentGlobalExternalSessionsTarget,
        // A retired plugin's activation component is fenced, not reusable: its
        // background services, runtime disposables and generation lifecycle are
        // already retired here. Donating it would re-merge its `active` facts and
        // handlers into the successor registry and silently undo the fence.
        retainPluginActivationComponent: (pluginId) => {
            if (consumerAssembly.isPluginRetired(pluginId)) return null;
            return retainedActivationRegistryLeases.find((lease) => (
                lease.pluginIds.size === 1 && lease.pluginIds.has(pluginId)
            ))?.retain() ?? null;
        },
        pendingPluginActivations: activatedRegistry.pendingPluginActivations,
        declaredEventSubscriptionBindings,
        retainLatePluginActivations(serving, changedPluginIds, holdServing) {
            const changed = new Set(changedPluginIds);
            // A prepared successor may have retained a component before the
            // serving composition recorded a terminal readiness failure. The
            // occurrence only carries across when its source custody matches.
            for (const fact of serving.targetActivationFacts ?? []) {
                const { pluginId } = fact;
                if (fact.status !== 'unavailable' || !eventDemandPluginIds.has(pluginId) || changed.has(pluginId)
                    || fact.occurrenceId !== candidateOccurrenceIdsByPluginId.get(pluginId)
                    || activatedRegistry.failedActivationPluginIds.has(pluginId)) continue;
                const diagnostic = fact.diagnostics.at(-1);
                if (diagnostic) {
                    void recordPluginActivationFailure(pluginId, diagnostic).catch(error => {
                        logger.warn('[PLUGIN RUNTIME] Retained activation failure cleanup failed', {
                            error: projectPluginFailureText(error),
                        });
                    });
                }
            }
            const activated = activatedRegistry.activatedPluginIds;
            const failed = activatedRegistry.failedActivationPluginIds;
            const sameServingOccurrence = (pluginId: string) =>
                !changed.has(pluginId) && !failed.has(pluginId) && isSameServingPluginOccurrence(serving, pluginId);
            const servingPending = serving.pendingPluginActivations;
            const retain = (pluginId: string) => {
                const component = serving.retainPluginActivationComponent?.(pluginId);
                if (!component) return;
                activationAssembly.retainComponent(component);
                if (component.daemonDatabase) {
                    retainedDatabaseBindings.set(pluginId, component.daemonDatabase);
                }
                return component.registry;
            };
            const refreshConsumers = async (previousFacts: typeof activatedRegistry.targetActivationFacts, pluginIds: readonly string[]) => {
                const consumerRefresh = refreshActivatedConsumersIfChanged(previousFacts);
                const scmDiagnostics = readCurrentScmBackendDiagnostics();
                for (const pluginId of pluginIds) refreshPluginDiagnostics(pluginId, scmDiagnostics);
                await consumerRefresh;
                for (const pluginId of pluginIds) await automationAssembly.refreshActivatedPlugin(pluginId);
            };
            const onRefreshError = (error: unknown) => logger.warn('[PLUGIN RUNTIME] Retained activation consumer refresh failed', {
                error: projectPluginFailureText(error),
            });
            const previousFacts = activatedRegistry.targetActivationFacts;
            const retained: string[] = [];
            for (const pluginId of serving.activatedPluginIds) {
                if (activated.has(pluginId) || !sameServingOccurrence(pluginId)) continue;
                if (eventDemandPluginIds.has(pluginId) && servingPending?.has(pluginId)) continue;
                if (retain(pluginId)) retained.push(pluginId);
            }
            if (retained.length) void refreshConsumers(previousFacts, retained).catch(onRefreshError);

            const pending = [...servingPending ?? []].filter(([pluginId]) => (
                sameServingOccurrence(pluginId) && (eventDemandPluginIds.has(pluginId)
                    || (!retained.includes(pluginId) && !activated.has(pluginId)))
            ));
            if (!pending.length) return;
            // Until registrations are ready the serving assembly still owns
            // their construction. Hold it until its component can be retained.
            const release = holdServing();
            void Promise.allSettled(pending.map(([pluginId, work]) => (
                activatedRegistry.joinPendingPluginActivation(pluginId, async registrationsReady => {
                    await work.registrationsReady;
                    if (!consumerAssembly.isOccurrenceCurrent() || consumerAssembly.isPluginRetired(pluginId)) return;
                    const facts = activatedRegistry.targetActivationFacts;
                    const component = activatedRegistry.activatedPluginIds.has(pluginId)
                        ? retainedActivationRegistryLeases.find(lease => (
                            lease.pluginIds.size === 1 && lease.pluginIds.has(pluginId)
                        ))?.registry
                        : retain(pluginId);
                    if (!component) return;
                    registrationsReady();
                    if (eventDemandPluginIds.has(pluginId)) {
                        // The activation component retains its database owner.
                        // Wait for that owner's readiness before serving its FIFO.
                        await work.result.catch(error => failServingEventActivation(pluginId, error));
                        if (!declaredEventSubscriptionsPublished || !isPluginConsumerCurrent(pluginId)) return;
                    }
                    await refreshConsumers(facts, [pluginId]);
                    return component;
                }).catch(onRefreshError)
            ))).then(release).catch(onRefreshError);
        },
        ...(preparedActivationRegistryLeaseOwners.length > 0 ? {
            retainPreparedActivationRegistryComponents: () => Object.freeze(
                preparedActivationRegistryLeaseOwners
                    .filter((owner) => ![...owner.pluginIds].some((pluginId) => (
                        consumerAssembly.isPluginRetired(pluginId)
                    )))
                    .map((owner) => owner.retain()),
            ),
        } : {}),
    };
    resolvedRuntimeRegistryOwner = resolvedRuntimeRegistry;
    // Adopting Automation sources replays retained Machine presence through
    // the registry's Action services. Install those owners before replay.
    await automationAssembly.refreshActivatedPlugin();
    reconcileAdoptedHealthChecks = reconcileHealthChecks;
    reconcileAdoptedHealthChecks?.();
    // Constructor-time activation still starts only at publication. Once this
    // registry serves, bind newly registered subscriptions before their service
    // can emit its first Event, using the same canonical binding owner.
    captureActivatedPluginConsumerPreparation = pluginId => {
        const wasServing = declaredEventSubscriptionsPublished;
        const hasServingCustody = () => {
            // A held predecessor lease can keep the component physically alive
            // after its live subscription custody moved to the successor.
            if (!wasServing || declaredEventSubscriptionsPublished) return true;
            if (!isPluginConsumerCurrent(pluginId)) {
                throw new PluginError({ code: 'plugin_generation_stale', message: 'Plugin serving generation retired during consumer preparation' });
            }
            return false;
        };
        return async () => {
            // An unchanged Event occurrence keeps its activation component's
            // database owner when its delivery queue moves to a successor.
            if (!hasServingCustody() && !eventDemandPluginIds.has(pluginId)) return false;
            if (wasServing) {
                const capability = resolveDaemonDatabaseBinding(pluginId).readCapability(pluginId);
                if (capability.status === 'unavailable' && capability.code === 'daemon_database_unavailable') {
                    // A cold demand-only occurrence skipped readiness preparation.
                    // Use the same executable declarations and defer opening SQLite until first use.
                    try {
                        await prepareDaemonDatabases({ pluginIds: [pluginId], deferStorageOpen: true });
                    } catch (error) {
                        if (!eventDemandPluginIds.has(pluginId)) throw error;
                        await failServingEventActivation(pluginId, error);
                    }
                }
            }
            if (!hasServingCustody()) return false;
            await refreshDeclaredEventSubscriptionBindings();
            await automationAssembly.refreshActivatedPlugin(pluginId);
            return hasServingCustody();
        };
    };
    async function startConfiguredActivation(): Promise<void> {
        if (params?.accountExecution || !declaredEventSubscriptionsPublished || !consumerAssembly.isOccurrenceCurrent()) return;
        configurationActivationStart ??= (async () => {
            if (daemonDeclarationPublication) await daemonDeclarationPublication.prepared.promise;
            if (!declaredEventSubscriptionsPublished || !consumerAssembly.isOccurrenceCurrent()) return;
            if (machineMcpEvents) await automationAssembly.refreshSourceDefinitions([SEP3415_MCP_EVENTS_PLUGIN_ID_V1]);
            configurationActivationObserver = await observePluginConfigurationActivation({
                // A plugin whose continuous work all belongs to Machine roles that are off is not
                // activated by configuration; demand (Actions, notifications) still activates it.
                targets: activationTargets.filter(target => !isAutomaticActivationSuppressedByMachineRoles(target)),
                accountStorage: accountStorageHost,
                readAutomationEventSourceDemand: readConfiguredAutomationEventSourceDemand,
                async readArtifactKindDemand(kinds, signal) {
                    const lifetime = getActiveAccountSettingsSnapshotLifetimeToken();
                    const credentials = await readSessionCredentials();
                    signal.throwIfAborted();
                    if (!credentials) throw new Error('artifact_presence_unavailable');
                    const present = await createCredentialedAccountArtifactStore(credentials).hasAny(kinds, signal);
                    if (getActiveAccountSettingsSnapshotLifetimeToken() !== lifetime) throw new Error('artifact_presence_unavailable');
                    return present;
                },
                subscribeArtifactKinds(listener) {
                    const subscription = invocationServiceOwners.stableEventsBroker.subscribeHost({
                        target: { eventId: '@happier/account/entities-invalidated', scope: { kind: 'account' } },
                        listener: event => {
                            if (event.eventId === '@happier/account/entities-invalidated' && event.payload.artifactKinds !== undefined) {
                                listener(event.payload.artifactKinds);
                            }
                        },
                        isCurrent: () => declaredEventSubscriptionsPublished && consumerAssembly.isOccurrenceCurrent(),
                    });
                    return () => { void subscription.dispose(); };
                },
                subscribeAutomationEventSources(listener) {
                    const subscription = invocationServiceOwners.stableEventsBroker.subscribeHost({
                        target: { eventId: '@happier/automation/event-sources-invalidated', scope: { kind: 'account' } },
                        listener: event => {
                            if (event.eventId === '@happier/automation/event-sources-invalidated') listener(event.payload);
                        },
                        isCurrent: () => declaredEventSubscriptionsPublished && consumerAssembly.isOccurrenceCurrent(),
                    });
                    return () => { void subscription.dispose(); };
                },
                activate: demands => activateContributionsOnDemand(demands, 'configuration'),
                isActivated: pluginId => activatedRegistry.activatedPluginIds.has(pluginId),
                isTargetCurrent: pluginId => consumerAssembly.isPluginCurrent(pluginId),
                readOccurrenceId: pluginId => candidateOccurrenceIdsByPluginId.get(pluginId) ?? null,
                isCurrent: () => declaredEventSubscriptionsPublished && consumerAssembly.isOccurrenceCurrent(),
                signal: consumerAssembly.allRetirementSignal,
            });
            if (!declaredEventSubscriptionsPublished) configurationActivationObserver.dispose();
        })();
        await configurationActivationStart;
    }
    // The first current-global publication invokes every configured Agent's
    // `resolveSource` leaf, and that leaf reaches back through this registry's
    // own Agent invocation services. Publishing it before the owner above is
    // assigned made each leaf reject with `agent_error`, so a registry whose
    // Agents were already activated published a permanently sourceless owner:
    // the publication basis was recorded, so no later same-basis refresh could
    // repair it. Keep this the last construction step.
    await refreshCurrentGlobalExternalSessionsAuthor();
    return resolvedRuntimeRegistry;
}

export type { ResolvedManagedProviderRuntimeInvocationServices, ManagedProviderSessionCustodyBinding, ManagedProviderSessionBootstrapPreparation, ManagedProviderRuntimeOperationClaim, ManagedProviderExplicitStartJoinResult, ManagedProviderExplicitStartJoinInput, RetainedManagedProviderRuntimeInvocationScope, ManagedProviderAdoptedPublicOutcome, ManagedProviderInvocationAccountAuthority } from './providerBindings/runtimeTypes';

export type { PluginRuntimeGenerationAuthority, PluginContributionRuntimeLifecycle, ResolvedExecutablePluginRuntimeRegistry, PluginRuntimeMachineAdmissionTransport } from './composition/executableTypes';
