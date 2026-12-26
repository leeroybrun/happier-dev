import { crewHomeFolderNotice } from '@/components/sessions/new/startAs/crewHomeFolderNotice';
import { SelectedCrewMark } from '@/components/sessions/new/startAs/SelectedCrewMark';
import { formatPathRelativeToHome } from '@/utils/sessions/formatPathRelativeToHome';
import { resolveAutomationAuthoringAvailability } from '@/components/sessions/new/modules/automationFeatureGate';
import { isDraftSetupAsOpened, projectPresetEditorSetup } from '@/components/profiles/edit/projectPresetEditorSetup';
import { NewSessionPresetEdits } from '../components/NewSessionPresetEdits';
import { Text } from '@/components/ui/text/Text';
import { Icon, ICON_SIZE } from '@/components/ui/icons/Icon';
import { resolveSessionOwnerContentForWrite } from '@/sync/encryption/sessionDisplayCrypto';
import { getV1FavoriteModelRefs } from '@/sync/domains/models/favoriteModelSelections';
import { presentMachineAddSheet } from '@/components/machines/add/presentMachineAddSheet';
import { resolveSessionSpawnIsolationWorkKind } from '@happier-dev/protocol/actions/executor/sessionSpawn';
import { useMachineFavorites } from '@/sync/store/settingsWriters';
import { useModelCatalogMachineId } from '@/components/sessions/modelPicker/useModelCatalogMachineId';
import { sessionModelPickerValueFromRef, isTeamCredentialProviderModelPickerValue } from '@/components/sessions/modelPicker/sessionModelSelectionKey';
import { qualifiedPurposeKey, type QualifiedConnectedAccountPurposeBindingV1 } from '@happier-dev/protocol/connect/connectedAccountPurposeBindings';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import type { QualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualifiedConnectedAccountPersistence';
import { HomeCloudConsentNotice } from '@/components/sessions/new/components/HomeCloudConsentNotice';
import { useHomeCloudConsent } from '@/components/settings/connectedServices/account/useHomeCloudConsent';
import { buildCloudAgentInventoryDescriptorV1 } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor';
import type { ConnectedServiceBindingsV2 } from '@happier-dev/protocol/connect/connected-service-bindings';
import { CONNECTED_SERVICES_BINDINGS_KEY, parseConnectedServicesBindingsByServiceIdFromAgentOptionState } from '@/sync/domains/connectedServices/connectedServicesAgentOptionStateBindings';
import { createApprovalProfileComposerChip } from '@/components/approvals/createApprovalProfileComposerChip';
import { useLockedPresetReference } from '@/hooks/projects/useProjectCrewReferences';
import { resolveApprovalProfileMachineDefault, useApprovalProfiles } from '@/hooks/approvals/useApprovalProfiles';
import { RuntimeDescriptorV1Schema } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor';
import { readMachineIsolationV1 } from '@happier-dev/protocol/machines/machineIsolationV1';
import { isCrewRowPresetEligibleV1 } from '@happier-dev/protocol/sessions';
import { readSessionPlacementProjectFilesV1 } from '@happier-dev/protocol/sessions/creation/sessionPlacementSelectionV1';
import { projectAccountManagedSessionDefaults } from '@/sync/ops/teams/managedSessionDefaults';
import { sanitizeNewSessionConfigOverridesForModelSelection } from '@/components/sessions/new/modules/newSessionConfigOptionOverrideSanitization';
import { normalizeSessionConfigOptionValueId } from '@/sync/domains/sessionControl/configOptionsControl';
import { agentReceivesUserMcpServersV1 } from '@happier-dev/protocol/plugins/contributions/v2';
import { createPreflightComposerSuggestionCatalogSource, type ComposerSuggestionCatalogs } from '@/components/autocomplete/composerSuggestionCatalogs';
import type { AutocompleteSuggestionUpdate } from '@/components/autocomplete/autocompleteTypes';
import { buildSpawnEnvironmentVariablesFromUiState, buildSpawnSessionExtrasFromUiState } from '@/agents/catalog/catalog';
import { resolveNewSessionBehaviorAgentId } from '@/components/sessions/new/modules/newSessionBehaviorAgent';
import { useMachinePreset } from '@/components/settings/machines/managed/useMachinePresets';
import { resolveStrictV2ProfileSecretReadiness } from '@/components/sessions/new/modules/resolveStrictV2ProfileSecretReadiness';
import { resolveNewSessionCapabilityProbeContext } from '@/components/sessions/new/modules/newSessionCapabilityProbeContext';
import { NEW_SESSION_CAPABILITY_PROBE_TIMEOUT_MS } from '@/components/sessions/new/modules/newSessionCapabilityProbeTimeoutMs';
import { stableJsonStringify } from '@/utils/json/stableJsonStringify';
import { useAuthoringMemoryField } from '@/sync/domains/state/storage';
import { useHomeAiLaunchProfileCatalog } from '@/sync/store/useAiLaunchProfiles';
import { useSessionCollaborationAvailabilityState } from '@/hooks/session/useSessionCollaborationAvailability';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { readPresentedMachineIsolationPolicy } from '@/sync/domains/machines/machineIsolationPolicy';
import { useMachineIsolationProposedOutcome } from '@/hooks/machine/useMachineIsolationPolicy';
import { canManageMachine } from '@/sync/domains/machines/canManageMachine';
import React from 'react';
import { readLastNewSessionAgentPickerView, rememberLastNewSessionAgentPickerView } from '@/sync/domains/state/newSessionTargetUiState';
import { useMountedActionExecution } from '@/components/approvals/useMountedActionExecution';
import { useComposerTextStore } from '@/components/sessions/agentInput/composerTextStore';
import { Platform, View, useWindowDimensions } from 'react-native';
import {
    storage,
    useCurrentFavoriteModelSelectionsV1Mutable,
    useCurrentRememberedEngineSelectionsByScopeV1Mutable,
    useCurrentSecretBindingsByProfileIdMutable,
    useLaunchSelectionMachines,
    useSetting,
    useSettingMutable,
} from '@/sync/domains/state/storage';
import { useAccountSettingsScope, useActiveServerAccountScope, useSettingsSelector } from '@/sync/store/hooks';
import { OrganizationPolicyMachineNotice } from '@/components/organizationPolicy/OrganizationPolicyMachineNotice';
import { useServerCredentialAccountScopeBinding, useServerCredentialAccountScopeResolution } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { areServerAccountScopesEqual, serverAccountScopeKeySuffix, type ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { usePersistedAccountSettingsValues, useSettingsValues } from '@/sync/store/settingsReadHooks';
import { buildMultiProviderPoolSettingsRoute } from '@/components/settings/connectedServices/collection/connectedServicesCollectionRoutes';
import { createMultiProviderPoolActionChip } from '@/components/sessions/new/components/createMultiProviderPoolActionChip';
import { useFeatureLocalPolicySettings } from '@/hooks/server/useFeatureLocalPolicySettings';
import { projectCurrentSecretBindingsByProfileId } from '@/sync/domains/settings/secretBindings';
import { useCurrentRoutePathname } from '@/components/appShell/workspace/currentRouteLocation';
import { useNewSessionPlacementSessions } from '@/components/sessions/new/hooks/screenModel/useNewSessionPlacementSessions';
import { SameFolderWorktreeHint } from '@/components/sessions/new/components/SameFolderWorktreeHint';
import { OutcomeRow } from '@/components/sessions/new/placement/SessionIsolationOutcomeLine';
import { readSelectedManagedProject, useNewSessionProjectFilesPlacement } from '@/components/sessions/new/hooks/screenModel/useNewSessionProjectFilesPlacement';
import { useCurrentProjectedAgentCapabilities } from '@/agents/hooks/useCurrentProjectedAgentCapabilities';
import { supportsAgentControllerWorkspace } from '@happier-dev/protocol/plugins/contributions/agentSessionCapabilities';
import { useNewSessionPlacementMachines } from '@/components/sessions/new/hooks/screenModel/useNewSessionPlacementMachines';
import { useRemoteWorkspacePlacementPresentation } from '@/components/sessions/new/placement/useRemoteWorkspacePlacementPresentation';
import { describeAgentPlaceRefusal, resolveSessionTargetPlace } from '@/components/sessions/new/placement/sessionTargetPlace';
import {
    useNewSessionEmbeddedHost,
    useNewSessionHostDemanded,
    useNewSessionHostCreationProfile,
    useNewSessionHostSpawnExecutor,
    useNewSessionHostNavigation,
    useNewSessionHostEntry,
    useNewSessionHostFocused,
} from '@/components/sessions/new/navigation/newSessionHost';
import { useUnistyles } from 'react-native-unistyles';
import { t } from '@/text';
import { useHeaderHeight } from '@/utils/platform/responsive';
import { useChromeSafeAreaInsets } from '@/components/ui/layout/useChromeSafeAreaInsets';
import type { NewSessionData } from '@/utils/sessions/tempDataStore';
import { useNewSessionTargetRequest } from './screenModel/useNewSessionTargetRequest';
import { navigateWithBlurOnWeb } from '@/utils/platform/deferOnWeb';
import { useNewSessionAutomationCreation } from './screenModel/useNewSessionAutomationCreation';
import { isMachineStartedOnlyByOwnDevices } from '@/sync/domains/session/input/pendingActivationWakeDecision';
import type { NewSessionAutomationPreset } from '@/sync/domains/workflows/newSessionAutomationHandoffSeed';
import { machinePresetCollectionHref } from '@/components/settings/machines/collection/machineCollectionModel';
import type { NewSessionAutomationDraft } from '@/sync/domains/automations/automationDraft';
import { readBackendNewSessionOptionStateByTargetKey, type BackendNewSessionOptionStateByTargetKey } from '@/utils/sessions/backendNewSessionOptionState';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { Modal } from '@/modal';
import { admitTeamCredentialSelection } from '@/components/sessions/teamCredentials/teamCredentialSelection';
import {
    resourceHasAvailableTeamCredentialProviderModel,
} from '@/components/sessions/teamCredentials/teamCredentialProviderModelCurrentness';
import { useUsableSavedSecrets } from '@/components/secrets/useSavedSecretCatalog';
import { readExactActiveParentTurn, type ExactTurnAutomationPrefill } from '@/components/automations/sessionLifecycle/exactTurnAutomationPrefill';
import { type PermissionMode, type ModelMode } from '@/sync/domains/permissions/permissionTypes';
import {
    getProfileEnvironmentVariables,
    isProfileCompatibleWithBackendTarget,
    type AIBackendProfile,
} from '@/sync/domains/profiles/profileCompatibility';
import { getBuiltInProfile, getProfilePrimaryCli, isProfileEnabled } from '@/sync/domains/profiles/profileUtils';
import { DEFAULT_AGENT_ID, getAgentCore, isBundledAgentId, resolveBundledAgentIdFromContributionIdentity, type AgentId } from '@/agents/catalog/catalog';
import { formatAgentLikeIdForDisplay } from '@/agents/catalog/formatAgentLikeIdForDisplay';
import { useEnabledAgentIds } from '@/agents/hooks/useEnabledAgentIds';
import { buildBackendTargetRouteParams, resolveBackendTargetFromRouteParams } from '@/agents/backendCatalog/backendTargetRouteParams';
import { getResolvedBackendCatalogEntries, type ResolvedBackendCatalogEntry } from '@/agents/backendCatalog/getResolvedBackendCatalogEntries';
import { useAcpCatalog } from '@/sync/store/useAcpCatalog';
import { resolveAgentExecutionTargetForBackendTarget } from '@/agents/backendCatalog/resolveAgentExecutionTargetForBackendTarget';
import { createTemporaryComputerCreatorDependencies } from './creator/temporaryComputerCreatorDependencies';
import { createRunnerActivationClient } from '@/sync/api/ephemeralRunner/runnerActivationClient';
import { createServerFetchAtEndpoint } from '@/sync/http/client';
import { useDaemonMergedProjectionInputs } from '@/agents/backendCatalog/useDaemonMergedProjectionInputs';
import { readAgentControllerWorkspaceSupport } from '@/agents/backendCatalog/currentAgentCapabilities';
import { COMPOSER_HOST_PROJECTION_SECTIONS } from '@/sync/domains/plugins/ui/projectionSections';
import { INSTALLABLES_PROJECTION_SECTIONS } from '@/capabilities/installablesRegistry';
import { AGENT_SCOPED_PLUGIN_SETTINGS_SECTIONS } from '@/agents/registry/agentScopedPluginSettingsDeclarations';
import { EMPTY_PLUGIN_UI_PROJECTION } from '@/sync/domains/plugins/ui/projection';

import type { NewSessionDraft } from '@/sync/domains/state/persistence';
import { NewSessionActionDefaults } from '@/components/sessions/new/components/NewSessionActionDefaults';
import { NewSessionEngineOptionDetail } from '@/components/sessions/new/components/NewSessionEngineOptionDetail';
import { mergeOptionPickerProbes } from '@/components/sessions/pickers/mergeOptionPickerProbes';
import { describeInheritedDefaultSource } from '@/components/settings/teams/defaults/inheritedDefaultSourceLabel';
import { normalizeOptionalParam } from '@/profileRouteParams';
import { useFocusEffect } from 'expo-router/build/react-navigation/native/index';
import { useMachineEnvPresence } from '@/hooks/machine/useMachineEnvPresence';
import { normalizeSessionAuthoringConnectedServices } from '@/sync/domains/sessionAuthoring/sessionAuthoringNormalization';
import type { CapabilityId } from '@/sync/api/capabilities/capabilitiesProtocol';
import { getSecretSatisfaction } from '@/utils/secrets/secretSatisfaction';
import { isMobileLayoutWidth } from '@/components/sessions/layout/isMobileLayoutWidth';
import { resolveNewSessionShouldBottomAnchor } from '@/components/sessions/new/navigation/newSessionPresentation';
import { readCurrentLaunchProfileForReview, LaunchProfileEnvironmentUnavailableError, materializeLaunchProfileEnvironment, useProfileMap } from '@/components/sessions/new/modules/profileHelpers';
import { newSessionScreenStyles } from '@/components/sessions/new/newSessionScreenStyles';
import { resolveNewSessionCapabilityServerId } from '@/components/sessions/new/modules/resolveNewSessionCapabilityServerId';
import { composeConnectedServiceTeamCredentialBindingIntents } from '@/components/sessions/new/modules/connectedServicesNewSessionBindings';
import type { NewSessionTranscriptStorage } from '@/components/sessions/new/modules/newSessionTranscriptStorage';
import type { NewSessionSimplePanelProps } from '@/components/sessions/new/components/NewSessionSimplePanel';
import type { AgentInputChipPickerOption } from '@/components/sessions/agentInput/components/AgentInputChipPickerTypes';
import type { AgentInput } from '@/components/sessions/agentInput/AgentInput';
import type { AgentInputStatusBadge } from '@/components/sessions/agentInput/agentInputContracts';
import { useAutomationsSupport } from '@/hooks/server/useAutomationsSupport';
import { useHomeViewSelectionSettings } from '@/hooks/server/useHomeViewSelectionSettings';
import { useFeatureEnabled } from '@/hooks/server/useFeatureEnabled';
import { readHomeName, readHomeSentenceName } from '@/components/plans/alwaysOn/useAlwaysOnLookAfter';
import {
    buildNewSessionAuthoringDraftFromPersistedDraft,
    buildNewSessionAuthoringDraftFromTempData,
    selectsHomeCloudPlacement,
    selectsHomeCloudStart,
} from '@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters';
import { useNewSessionServerTargetState } from '@/components/sessions/new/hooks/serverTarget/useNewSessionServerTargetState';
import { useNewSessionActiveServerSource } from '@/components/sessions/new/hooks/serverTarget/useNewSessionActiveServerSource';
import { useNewSessionBackendTargetState } from '@/components/sessions/new/hooks/screenModel/useNewSessionBackendTargetState';
import { isLaunchProfileV2 } from '@happier-dev/protocol/profiles/read';
import { resolveLaunchProfilePlacementDirectoryIntentV1 } from '@happier-dev/protocol/profiles/launchPreferencesV1';
import { useNewSessionMachinePathState, type NewSessionPresetPlacement } from '@/components/sessions/new/hooks/screenModel/useNewSessionMachinePathState';
import { managedMachineCreationIntent, type ManagedMachineSelectionDraft, type ManagedMachineAcquisitionDraft, readManagedMachineSelectionName } from '@/sync/domains/state/newSessionManagedMachineDraft';
import { useManagedMachineConfigurator } from '@/components/sessions/new/components/machineSelection/ManagedMachineSelectionOffers';
import { managedOneOffEditContinuation } from '@/components/sessions/new/components/machineSelection/managedMachineSelection';
import { buildNewSessionLaunchIntentSignature, type NewSessionPreparedInstructions } from '../modules/newSessionLaunchIntent';
import { areServerProfileIdentifiersEquivalent, getServerProfileById } from '@/sync/domains/server/serverProfiles';
import { useMachinePoolGroups } from '@/components/sessions/new/hooks/machines/useMachinePoolGroups';
import { invalidateMachinePoolProjection } from '@/sync/engine/machines/machinePoolProjection';
import { useServerScopedMachineOptions } from '@/components/sessions/new/hooks/machines/useServerScopedMachineOptions';
import { resolveHomeDisplayLabel } from '@/components/settings/server/homeDisplayName';
import { useNewSessionRepoScmSnapshot } from '@/components/sessions/new/hooks/screenModel/useNewSessionRepoScmSnapshot';
import { buildAcpConfigOptionOverridesV1, type AcpConfigOptionOverridesV1 } from '@happier-dev/protocol/sessions/metadata/overrides';
import { readRequesterSignIn } from '@/components/machines/managed/requesterDisclosureNotice';
import { MachinePoolSelectionOriginV1Schema } from '@happier-dev/protocol/machines/pools/v1';
import { readBackendTargetRefV2, type BackendTargetRefV2, type PersistedBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import type { AgentExecutionTargetV1 } from '@happier-dev/protocol/agents/executionTargetV1';
import type { SessionModelSelection } from '@happier-dev/protocol/providers/selection/v2';
import { createPersonalSessionModelSelection, isSessionModelRefSourceBound, readSessionModelRefProviderConnectionId, sessionModelSelectionV2TeamBindingIntent } from '@happier-dev/protocol/providers/selection/v2';
import type { WindowsRemoteSessionLaunchMode } from '@happier-dev/protocol/sessions/metadata/windowsRemoteSessionLaunchMode';
import type {
    SessionTeamCredentialBindingIntentListV1,
    TeamCredentialProviderModelSelectionV1,
    TeamCredentialResourceCatalogEntryV1,
} from '@happier-dev/protocol/teams';
import { useHomeTeamCredentialModelCatalog } from '@/hooks/teams/useHomeTeamCredentialModelCatalog';
import { useManagedSessionDefaults } from '@/hooks/teams/useManagedSessionDefaults';
import type { ProjectSessionDefaultsContextSelectionV1 } from '@happier-dev/protocol/projects/loadManagedSessionDefaultsContextV1';
import { projectSessionDefaultsSelectionForHome } from '@/hooks/projects/useProjectSessionDefaults';
import { useNewSessionProjectContext } from './useNewSessionProjectContext';
import { buildManagedSessionDefaultsContext, resolveManagedSessionDefaults } from '@happier-dev/protocol/teams/managedDefaults';
import { useNewSessionCapabilitiesChip } from '@/components/sessions/capabilities/useSessionCapabilitiesChip';
import { resolveEffectiveWindowsRemoteSessionLaunchMode } from '@/sync/domains/session/spawn/windowsRemoteSessionLaunchMode';
import { useNewSessionAvailabilityState } from '@/components/sessions/new/hooks/screenModel/useNewSessionAvailabilityState';
import { useNewSessionMachineRefreshState } from '@/components/sessions/new/hooks/screenModel/useNewSessionMachineRefreshState';
import { useNewSessionCheckoutSelectionState } from '@/components/sessions/new/hooks/screenModel/useNewSessionCheckoutSelectionState';
import { useNewSessionProfileEditPersistence } from '@/components/sessions/new/hooks/screenModel/useNewSessionProfileEditPersistence';
import { buildNewSessionScreenVariantModel } from '@/components/sessions/new/hooks/screenModel/buildNewSessionScreenVariantModel';
import { useNewSessionTranscriptStorageState } from '@/components/sessions/new/hooks/screenModel/useNewSessionTranscriptStorageState';
import { useNewSessionAgentAuthoringOptionsState } from '@/components/sessions/new/hooks/screenModel/useNewSessionAgentAuthoringOptionsState';
import { readSharedConnectionName } from '@/components/sessions/modelPicker/buildTeamCredentialModelPickerSections';
import { buildNewSessionTeamModelBlockLine, canRetainNewSessionModelSelection, useNewSessionTeamCredentialModelState, useRetireNewSessionTeamCredentialModel } from '@/components/sessions/new/hooks/screenModel/useNewSessionTeamCredentialModelState';
import { useNewSessionPermissionModeState } from '@/components/sessions/new/hooks/screenModel/useNewSessionPermissionModeState';
import { useNewSessionPromptAutomationState } from '@/components/sessions/new/hooks/screenModel/useNewSessionPromptAutomationState';
import { useNewSessionSecretSelectionState } from '@/components/sessions/new/hooks/screenModel/useNewSessionSecretSelectionState';
import { buildSecretRequirementRouteParams } from '@/components/sessions/new/navigation/newSessionRouteParams';
import { PromptLinkComposerBanner, usePromptLinkComposerBanner, type PromptLinkTargetRow } from '@/components/sessions/composerBanners/PromptLinkComposerBanner';
import { usePromptLinkProjectCheckouts } from './screenModel/usePromptLinkProjectCheckouts';
import { readWorkspacePathSpellingV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { isManagedWorkspaceRefV2 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { resolvePromptLinkCheckoutHint } from '@/components/sessions/new/modules/newSessionCheckoutChipModel';
import type { NewSessionPullRequestReview } from './screenModel/useNewSessionCheckoutActionChip';
import { openProjectCloneDraft, useNavigateToProjectOpen } from '@/components/projects/activation/projectOpenPresentation';
import { useNewSessionHappyRouteFlag } from '@/components/sessions/new/hooks/screenModel/useNewSessionHappyRouteFlag';
import { useRouteBackendTargetSelectionSync } from '@/components/sessions/new/hooks/screenModel/useRouteBackendTargetSelectionSync';
import { useNewSessionInputPopovers } from '@/components/sessions/new/hooks/screenModel/useNewSessionInputPopovers';
import type { CloudCodePickerProps } from '@/components/sessions/new/components/CloudCodeSelectionContent';
import { useNewSessionAgentSelectionModelModeReconciliation } from '@/components/sessions/new/hooks/screenModel/useNewSessionAgentSelectionModelModeReconciliation';
import { applyNewSessionDraftAgentIntent, useNewSessionAgentPickerEngineSelectionState } from '@/components/sessions/new/hooks/screenModel/useNewSessionAgentPickerEngineSelectionState';
import { useNewSessionProfileSelectionPresentation } from '@/components/sessions/new/hooks/screenModel/useNewSessionProfileSelectionPresentation';
import { BUILT_IN_SESSION_PRESETS, DEFAULT_SESSION_PRESET_ID, readBuiltInSessionPreset } from '@happier-dev/protocol/profiles/visibilityV1';
import { projectSessionStartPresetV1, resolveSessionStartV1, type SessionStartRoutingV1 } from '@happier-dev/protocol/sessions/creation/resolveSessionStartV1';
import { roleDisplayName } from '@/sync/domains/roles/roleCatalog';
import { useRoleCatalogEntryValue, useRoleDisplayName } from '@/components/roles/catalog/useRoleCatalog';
import { useCrewDetail, useScopedCrewActions } from '@/components/settings/crews/useCrewCollection';
import { useNewSessionProfileActions } from '@/components/sessions/new/hooks/screenModel/useNewSessionProfileActions';
import {
    resolveNewSessionTargetRecentMachinePaths,
    resolveNewSessionTargetSessions,
} from '@/components/sessions/new/modules/newSessionPlacementSources';
import { useNewSessionProfilePopover } from '@/components/sessions/new/hooks/screenModel/useNewSessionProfilePopover';
import { useNewSessionCreateSessionAction } from '@/components/sessions/new/hooks/screenModel/useNewSessionCreateSessionAction';
import { useNewSessionScreenAgentInputPresentation } from '@/components/sessions/new/hooks/screenModel/useNewSessionScreenAgentInputPresentation';
import { useNewSessionScreenAuthoringState } from '@/components/sessions/new/hooks/screenModel/useNewSessionScreenAuthoringState';
import { useNewSessionComposerDocument } from '@/components/sessions/new/hooks/screenModel/useNewSessionComposerDocument';
import { useSourceSessionAccounts } from '@/components/sessions/new/sourceContext/useSourceSessionAccounts';
import { useNewSessionSourceContext } from '@/components/sessions/new/sourceContext/useNewSessionSourceContext';
import { readDestinationPoolOrigin, useNewSessionScreenSimplePanelProps } from '@/components/sessions/new/hooks/screenModel/useNewSessionScreenSimplePanelProps';
import { useNewSessionScreenWizardProps } from '@/components/sessions/new/hooks/screenModel/useNewSessionScreenWizardProps';
import { resolveNewSessionConnectedServicesAgent, useNewSessionConnectedServicesAgentOptions } from '@/components/sessions/new/hooks/screenModel/useNewSessionConnectedServicesAgentOptions';
import { useNewSessionScreenPreflightState } from '@/components/sessions/new/hooks/screenModel/useNewSessionScreenPreflightState';
import type { AgentPluginSettingsSnapshot } from '@/agents/registry/registryUiBehavior';
import { useAgentScopedPluginSettingsSnapshot } from '@/agents/registry/useAgentScopedPluginSettingsSnapshot';
import { resolveNewSessionOperationalBackendTarget } from '@/components/sessions/new/modules/newSessionCapabilityProbeContext';
import { buildNewSessionLaunchStatus, describeNewSessionStart } from '@/components/sessions/new/hooks/screenModel/newSessionLaunchStatusBadges';
import { resolveNewSessionAgentSettingsRequirement, resolveNewSessionAttachmentsRequirement, resolveNewSessionCreateAdmission, resolveNewSessionCredentialDefaultsRequirement, resolveNewSessionInitialAccessRequirement, resolveNewSessionTargetRequirement } from '@/components/sessions/new/hooks/screenModel/newSessionCreateAdmission';
import { useMachineMissing } from '@/components/sessions/access/sessionMachineAccessRemoved';
import { resolveAgentLaunchBlockedReasonForNewSession } from '@/components/sessions/new/modules/newSessionAgentSelection';
import { describeTemporaryComputerLaunchBlock, describeTemporaryComputerUnavailability } from '@/components/sessions/new/hooks/temporaryComputerCopy';
import type { NewSessionInstructionsCreationModel, NewSessionScreenModel } from '@/components/sessions/new/hooks/newSessionScreenModelTypes';
import { createNewSessionInstructionsChip, type NewSessionInstructionsChipBridge } from '@/components/sessions/new/components/NewSessionInstructions';
import type { OptionPickerProbeState } from '@/components/sessions/pickers/OptionPickerOverlay';
import { readBackendTargetKeyV2, resolveBackendTargetKeyV2 } from '@/agents/backendCatalog/backendTargetKeyV2';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { isProfileCompatibleWithResolvedBackendEntry } from '@/components/profiles/edit/profileBackendEntryStorage';
import {
    readRememberedEngineSelection,
    type RememberedEngineSelectionV1,
} from '@/sync/domains/session/authoring/rememberedEngineSelections';
import { useDeferredRememberedEngineSelection } from '@/components/sessions/new/hooks/screenModel/useDeferredRememberedEngineSelection';
import { resolveLocalFeaturePolicyEnabled } from '@/sync/domains/features/featureLocalPolicy';
import {
    NEW_SESSION_COMPOSER_SUGGESTION_KINDS,
    type ComposerReferenceSearchHost,
} from '@/components/autocomplete/composerSuggestionKinds';
import { getSuggestions } from '@/components/autocomplete/suggestions';
import { resolveNewSessionFileSuggestionScope } from '@/components/sessions/new/modules/resolveNewSessionFileSuggestionScope';
import { useLayoutPresentationActive } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import type { NewSessionLaunchAttempt } from '@/components/sessions/new/modules/newSessionLaunchAttempt';
import {
    projectAiLaunchProfileForLegacyUi,
} from '@/sync/domains/profiles/aiLaunchProfileCollection';
import { useDeleteAiLaunchProfile, useProfileFavoriteIdsMutable } from '@/sync/store/settingsWriters';
import type { NewSessionAgentPickerViewV1 } from '@/sync/domains/state/newSessionInteractionSchemas';
import { refreshSavedSecretCatalog } from '@/sync/engine/settings/savedSecretCatalogEngine';
import { getMaterializedSavedSecrets, resolveSavedSecretReference as resolveScopedSavedSecretReference } from '@/sync/store/settings/savedSecretCatalogSnapshot';
import { prepareRunnerMcpMaterial } from '@/sync/domains/ephemeralRunner/prepareRunnerMcpMaterial';
import { createRunnerCreatorSecretReader } from '@/sync/domains/ephemeralRunner/runnerCreatorSecretReader';
import { readProfileEnabledById } from '@/sync/domains/profiles/profileEnablement';
import { resolveVisibleBuiltInLaunchProfiles } from '@/sync/domains/profiles/visibleBuiltInLaunchProfiles';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { useProviderDefaultModelSelections, useProviderSettings } from '@/providers/hooks/useProviderSettings';
import type { SessionDirectoryIntentV1 } from '@happier-dev/protocol/sessions/creation/sessionDirectoryIntentV1';
import { useSessionDraftActions } from '@/components/sessions/composer/useSessionDraftActions';
import { announceAccessibilityMessage } from '@/components/ui/accessibility/announceAccessibilityMessage';
import { useHasMachineForGettingStartedGuidance } from '@/components/sessions/guidance/useHasMachineForGettingStartedGuidance';
import { resolveNewSessionFolderChipState } from '@/components/sessions/new/modules/newSessionFolderChipState';
import { captureActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { resolveLaunchProfileAuthoringIntent } from '@/sync/domains/profiles/resolveLaunchProfileAuthoringIntent';
import { useProviderModelProjection } from '@/providers/hooks/useProviderModelProjection';
import { buildConnectedServicesBindingsPayload } from '@/components/sessions/new/modules/connectedServicesNewSessionBindings';
import { sessionModelSelectionKey } from '@/components/sessions/modelPicker/sessionModelSelectionKey';
import { hiddenModelVisibilityKeys } from '@/components/sessions/modelPicker/buildSessionModelPickerSections';
import type { SessionModelPicker } from '@/components/sessions/modelPicker/SessionModelPicker';
import { findModelOptionForEffectiveModelId, resolveCanonicalModelOptionId, supportsFreeformModelSelectionForSession } from '@/sync/domains/models/modelOptions';
import { notifyComposerPresentationTargetChanged } from '@/components/sessions/presentation/sessionComposerPresentationTargets';
import { useAtmosphereComposerText, useAtmosphereSendSignal } from '@/components/atmosphere/atmosphereStage';
import { useNewSessionActionOperationReconciliation } from '@/components/sessions/new/hooks/screenModel/useNewSessionActionOperationReconciliation';
import { useNewSessionLaunchRecoveryProvided } from '@/components/sessions/new/navigation/newSessionEntry';
import { resolveSessionSpawnNewOperationFailureMessage } from '@/sync/ops/actions/sessionSpawnNewAction';
import type { ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import type { PluginUiSessionPlacementCandidateV1 } from '@happier-dev/protocol/plugins/ui';
import { useSessionPlacementCandidateRows } from '@/components/sessions/new/useSessionPlacementCandidateRows';
import { useNewSessionOrganizationPlacement } from '@/components/sessions/new/organization/useNewSessionOrganizationPlacement';
import { prepareNewSessionSpaceMembership } from '@/components/sessions/new/organization/prepareNewSessionSpaceMembership';
import { useNewSessionAccessDraft, withTeamVisibility } from '@/components/sessions/access/useNewSessionAccessDraft';
import { resolveNewSessionDraftAttachmentFlowId } from '@/components/sessions/new/attachments/newSessionDraftAttachmentFlowId';
import { randomUUID } from '@/platform/randomUUID';
import { resolveNewSessionDraftRouteScope } from '@/components/sessions/new/navigation/newSessionDraftRouteIdentity';
import {
    hasNewSessionDraftAccessConflict,
    hasNewSessionDraftPrimaryTeamConflict,
    readNewSessionDraftFromRepository,
    readNewSessionDraftProjectionFromRepository,
    writeTemporaryComputerActivationRefToRepository,
    writeNewSessionNameToRepository,
    writeNewSessionInstructionsToRepository,
    writeNewSessionBotFaceToRepository,
} from '@/components/sessions/composer/newSessionDraftRepositoryAdapter';
import { withNewBotDraftFaceSeed } from '@/components/sessions/bots/newBotDraftFace';
import type { SessionBotFaceV1 } from '@happier-dev/protocol/sessions/identity/sessionBotV1';
import { sessionInstructionsActions } from '@/sync/ops/promptLibrary/sessionInstructions';
import type { SessionInstructionsAuthoringDraft } from '@/sync/domains/state/sessionInstructionsDraft';
import { buildSessionInstructionsContextIntentV1 } from '@happier-dev/protocol/actions/sessionStateFieldActions';
import { SessionPromptStackV1Schema, writeSessionContextIntentV1ToMetadata } from '@happier-dev/protocol/sessions/context/sessionContextV1';
import type { PromptDocArtifactRefV1 } from '@happier-dev/protocol/prompts/library/promptArtifactRefsV1';
import { moveNewSessionDraftToScope, subscribeSessionDraft } from '@/sync/ops/sessionDrafts/sessionDraftRepository';
import { createApiSessionDraftsTransport } from '@/sync/api/account/apiSessionDrafts';
import { createSessionDraftCipher } from '@/sync/encryption/sessionDraftEncryption';
import { resolveAccountScopedStorageContext } from '@/sync/encryption/accountStorageContext';
import {
    resolveRunnerConnectedServiceReviewBindingsV1,
} from '@/sync/domains/ephemeralRunner/runnerConnectedServiceCustody';
import { getRandomBytes } from '@/platform/cryptoRandom';
import {
    resolveTemporaryComputerDestinationProjectionState,
    useTemporaryComputerAvailability,
} from '@/components/sessions/new/hooks/useTemporaryComputerAvailability';
import { resolveTemporaryComputerAgentCompatibility } from '@/components/sessions/new/hooks/temporaryComputerAgentCompatibility';
import { resolveTemporaryComputerLaunchBlock } from '@/components/sessions/new/hooks/temporaryComputerLaunchReadiness';
import { safeRouterBack } from '@/utils/navigation/safeRouterBack';
import {
    TemporaryComputerLaunchDependencyUnavailableError,
    type TemporaryComputerLaunchController,
} from '@/components/sessions/new/hooks/useTemporaryComputerLaunch';
import type { NewSessionTemporaryComputerLaunch } from '@/components/sessions/new/components/NewSessionLaunchSurface';
import { resolveNewSessionLaunchPresentation } from '@/components/sessions/new/modules/newSessionLaunchPresentation';
import { homeDisplayName } from '@/components/settings/home/governance/homeGovernanceLabels';
import { stageRunnerAttachments, type StagedRunnerAttachments } from '@/sync/domains/ephemeralRunner/stageRunnerAttachments';
import {
    prepareTemporaryComputerActivation,
    RunnerCreatorRecipientAuthorityError,
} from '@/sync/domains/ephemeralRunner/prepareTemporaryComputerActivation';
import { acquireRunnerArtifact } from '@/sync/domains/ephemeralRunner/package/acquireRunnerArtifact';
import { exportRunnerActivationPackage } from '@/sync/domains/ephemeralRunner/package/exportRunnerActivationPackage';
import {
    openRunnerActivationKeyCustody,
} from '@/sync/domains/ephemeralRunner/runnerActivationKeyCustody';
import {
    retireRunnerActivationKeyCustodyAfterVerifiedClaim,
    type RunnerActivationCustody,
} from '@/sync/domains/ephemeralRunner/runnerActivationCustody';
import type { HandleCreateSessionOptions } from '@/components/sessions/new/hooks/useCreateNewSession';
import type { TemporaryComputerCreatorSettlement } from '@/components/sessions/new/hooks/useCreateNewSession';
import {
    buildRunnerMaterializationRequestV1,
    prepareAndStoreRunnerActivationReviewV1,
    type RunnerReviewCustodyV1,
} from '@/sync/domains/ephemeralRunner/runnerMaterialization';
import {
    acceptRunnerCreatorActivationBinding,
    beginRunnerCreatorAttachmentStagingCustody,
    RunnerCreatorLaunchCustodyUnavailableError,
    getOrCreateRunnerMaterializationRequest,
    readAcceptedRunnerCreatorActivationBinding,
    readPreparedRunnerCreatorLaunchCustody,
    readSubmittedRunnerCreatorTeamCredentialModel,
    readReviewedRunnerCreatorLaunchCustody,
    recordRunnerCreatorStagingCustodyHandle,
    recordRunnerCreatorStagedAttachmentCustody,
    writePreparedRunnerCreatorLaunchCustody,
    writeReviewedRunnerCreatorLaunchCustody,
} from '@/sync/domains/ephemeralRunner/runnerCreatorLaunchCustody';
import {
    recoverAndCreateRunnerActivationKeyCustodyForDraft,
    removeRunnerCreatorCustodyForActivation,
} from '@/sync/domains/ephemeralRunner/runnerCreatorDraftRemoval';
import { createServerRequestForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import type { RunnerActivationProjectionV1 } from '@happier-dev/protocol/ephemeralRunner/projection';
import type { RunnerCredentialSelectionBindingV1 } from '@happier-dev/protocol/ephemeralRunner/review';
import type { ExpectedMarketplaceListingV1 } from '@happier-dev/protocol/marketplace/internal';
import { RunnerPreparedAuthoringV1Schema, type RunnerLaunchManifestV1 } from '@happier-dev/protocol/ephemeralRunner/launchManifest';
import type { RunnerActivationClient } from '@/sync/api/ephemeralRunner/runnerActivationClient';
import type { AgentState } from '@happier-dev/session-core/state';
import Constants from 'expo-constants';
import { resolveLocalDeviceLabel } from '@/utils/platform/resolveLocalDeviceLabel';
import { presentCreatedNewSession } from '@/components/sessions/new/navigation/presentCreatedNewSession';
import { captureExceptionIfEnabled } from '@/utils/system/sentry';
import {
    presentMaterializedTemporaryComputerSessionAndContinueSettlement,
    settlePersistedMaterializedTemporaryComputerSession,
} from '@/components/sessions/new/navigation/settleMaterializedTemporaryComputerSession';
import { resolveAgentSessionStartBlockLine } from '@/components/machines/agents/agentSessionStartBlockLine';
import { useStartInstallsAgent } from '@/components/machines/agents/useStartInstallsAgent';
import { describeInlineMachineAgentStartRefusal } from '@/components/machines/agents/presentMachineAgentStartRefusal';
import { getMachineSentenceName, readMachineNameBesideOwner } from '@/utils/sessions/machineDisplayNames';
import { resolveAgentCatalogProjection } from '@/agents/backendCatalog/agentCatalogProjection';
import {
    AgentSessionProviderEnvironmentV1Schema,
    AgentSessionProviderResumeV1Schema,
    readAgentSessionCloudLaunchV1,
    type AgentSessionCloudLaunchV1,
} from '@happier-dev/protocol/runtime/agentSessionConfigurationV1';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { machinePageHref } from '@/components/machines/page/machinePageHref';
import type { AgentCloudControllerProps } from '@/agents/registry/agentCloudDeclarationPresentation';
import { readCloudCredential, readCloudEnvironmentCredentialRef, readCloudEnvironmentFields, readCloudPayerLabel, translateAgentCloudLabel } from '@/agents/registry/agentCloudDeclarationPresentation';
import { resolveAgentUiBehavior } from '@/agents/registry/registryUiBehavior';
import { AgentIcon } from '@/agents/registry/AgentIcon';
import { AgentCloudEnvironmentFields, readCloudDefaultRepository } from '../placement/AgentCloudEnvironmentFields';
import { resolveScmRemoteWebLink } from '@happier-dev/protocol/scm/remoteWebUrl';

import { resolveCloudWhereAuthoring, type CloudWhereChoice } from '../placement/remoteWorkspacePlacementPresentation';
import { AgentCloudReadiness } from '@/agents/registry/AgentCloudReadiness';
import { showAgentSetupSheet } from '@/components/machines/agents/AgentSetupSheet';

// New Session reads its Machine's projection for the composer host, the Agent
// catalogue and provider declarations, connected-account options, managed
// dependency availability and the selected Agent's scoped plugin settings.
const NEW_SESSION_PROJECTION_SECTIONS = [...COMPOSER_HOST_PROJECTION_SECTIONS,
    ...INSTALLABLES_PROJECTION_SECTIONS, ...AGENT_SCOPED_PLUGIN_SETTINGS_SECTIONS] as const;

// Configuration constants
const readAbsentPreflightCatalogs = (): ComposerSuggestionCatalogs | undefined => undefined;
const subscribeAbsentPreflightCatalogs = (_listener: () => void): (() => void) => () => {};

const RECENT_PATHS_DEFAULT_VISIBLE = 5;
const styles = newSessionScreenStyles;

const readSettings = () => storage.getState().settings;

function resolveCompatibilityBackendTarget(
    agentTarget: AgentExecutionTargetV1 | null | undefined,
): BackendTargetRefV2 | null {
    if (!agentTarget) return null;
    try {
        return readBackendTargetRefV2(agentTarget);
    } catch {
        return null;
    }
}

function useLatestRef<Value>(value: Value): React.MutableRefObject<Value> {
    const ref = React.useRef(value);
    ref.current = value;
    return ref;
}

function buildNewSessionScreenAuthoringDraftSignature(draft: NewSessionDraft | null): string {
    if (draft === null) return 'null';
    try {
        // Composer text and attachments are observed by the incumbent repository
        // Composer document. Keeping them out of the screen-model signature prevents
        // that same repository notification from re-rendering the entire New Session
        // hook tree on each keystroke while authoring/routing changes still hydrate it.
        const screenAuthoringDraft = Object.fromEntries(
            Object.entries(draft).filter(([field]) => (
                field !== 'actionDefault'
                && field !== 'input'
                && field !== 'sessionName'
                && field !== 'instructionsDraft'
                && field !== 'promptStack'
                && field !== 'composerAttachments'
                && field !== 'updatedAt'
            )),
        );
        return JSON.stringify({ ...screenAuthoringDraft, actionDefault: draft.actionDefault ? {
            pluginId: draft.actionDefault.pluginId, configuredActionId: draft.actionDefault.configuredActionId,
        } : undefined }) ?? 'null';
    } catch {
        return 'unserializable';
    }
}

type EngineSelectionRememberPatch = Readonly<{
    modelMode?: ModelMode;
    modelSelection?: SessionModelSelection | null;
    acpSessionModeId?: string | null;
    sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1 | null;
}>;

function resolvePersistedWindowsLaunchOverrideForMachine(
    draft: NewSessionDraft | null,
    machineId: string | null,
): WindowsRemoteSessionLaunchMode | null {
    if (!draft?.windowsRemoteSessionLaunchModeOverride || !machineId) return null;
    return draft.windowsRemoteSessionLaunchModeOverride.machineId === machineId
        ? draft.windowsRemoteSessionLaunchModeOverride.mode
        : null;
}

/** One frozen empty projection record, so an absent projection keeps a stable identity. */
const EMPTY_PLUGIN_PROJECTION_RECORD = Object.freeze({}) as Readonly<Record<string, never>>;
const EMPTY_ROUTE_SOURCES: readonly never[] = [];
const EMPTY_CATALOG_CONNECTED_SERVICES: ConnectedServiceBindingsV2 = { v: 2, bindingsByServiceId: {} };
const EMPTY_PLACEMENT_MACHINES: Machine[] = [];
const EMPTY_DESTINATION_SERVER_IDS: readonly string[] = [];

export type TemporaryComputerCreatorDependencies = Readonly<{
    /**
     * Exact Lane 10 + endpoint authoring decision. It is responsible for the
     * managed-install, Provider-selection, and broker-resource intersection;
     * this screen must not infer those facts from an ordinary backend target.
     */
    isAuthoringCompatible: (params: Readonly<{
        backendTargetKey: string;
        agentTarget: NonNullable<ReturnType<typeof resolveAgentExecutionTargetForBackendTarget>>;
    }>) => boolean;
    /** Exact current Team resource/revision/model binding required before launch custody begins. */
    isLaunchReady: (params: Readonly<{
        backendTargetKey: string;
        agentTarget: NonNullable<ReturnType<typeof resolveAgentExecutionTargetForBackendTarget>>;
    }>) => boolean;
    /**
     * Exact reviewed distribution for an Agent contributed by an installed
     * external plugin, resolved from the marketplace index of the machine whose
     * Agent catalog this screen shows. `null` means the Runner artifact already
     * carries the reviewed generation, or that no exact commitment exists — the
     * producer records that gap and the launch fails closed.
     */
    resolveAgentPluginDistribution: (params: Readonly<{
        agentTarget: NonNullable<ReturnType<typeof resolveAgentExecutionTargetForBackendTarget>>;
        signal?: AbortSignal;
    }>) => Promise<ExpectedMarketplaceListingV1 | null>;
    resolveCredentialSelectionBinding: (params: Readonly<{
        projection: RunnerActivationProjectionV1;
        preparedAuthoring: Awaited<ReturnType<typeof readPreparedRunnerCreatorLaunchCustody>>;
        /** The Team model frozen with the submitted package; never the composer's current choice. */
        submittedTeamCredentialModel: TeamCredentialProviderModelSelectionV1 | null;
        client: RunnerActivationClient;
        signal: AbortSignal;
    }>) => Promise<Readonly<{
        binding: RunnerCredentialSelectionBindingV1;
        reviewedProviderModel: RunnerLaunchManifestV1['reviewedProviderModel'];
        displayFacts: RunnerLaunchManifestV1['displayFacts'];
    }> | null>;
    resolveMaterializationInput: (params: Readonly<{
        projection: RunnerActivationProjectionV1;
        custody: RunnerReviewCustodyV1;
    }>) => Promise<Readonly<{
        tag: string;
        agentState: AgentState | null;
        initialAccess?: Parameters<typeof buildRunnerMaterializationRequestV1>[0]['initialAccess'];
        teamCredentialBindings?: Parameters<typeof buildRunnerMaterializationRequestV1>[0]['teamCredentialBindings'];
    }> | null>;
}>;

export type NewSessionStatusTrailingActions = (state: Readonly<{
    isCreating: boolean;
    shouldBottomAnchor: boolean;
    draftAction: Pick<ReturnType<typeof useMountedActionExecution>, 'execute' | 'isCurrent'>;
}>) => React.ReactNode;

export function useNewSessionScreenModel(input?: Readonly<{
    /** Exact selected Project identity; directories never infer project authority. */
    projectContext?: ProjectSessionDefaultsContextSelectionV1 | null;
    composerTopContent?: React.ReactNode;
    draftConflict?: boolean;
    composerBottomContent?: React.ReactNode;
    draftId: string;
    /** `ordinary`: the plain New Session entry, which starts in the active Space until the person chooses. */
    draftOrigin?: 'ordinary' | null;
    statusBadges?: ReadonlyArray<AgentInputStatusBadge>;
    /** Opens a fresh draft in this surface once a Send has handed its launch to the background. */
    onStartAnother?: () => void;
    /** Lets the surface hand this model's in-flight launch to the background before it opens another draft. */
    launchHandOffRef?: React.MutableRefObject<(() => void) | null>;
    /** Draft actions beside the composer; they read this model's own launch state. */
    renderStatusTrailingActions?: NewSessionStatusTrailingActions;
    /**
     * Explicit "Use current turn" adoption for the mounted exact-turn
     * Automation binding (New Automation route). Applied through the incumbent
     * automation-draft owner; route params are never the mutation owner.
     */
    automationExactTurnRetarget?: ExactTurnAutomationPrefill | null;
    /** Exact scoped Settings values for an installed Agent declaration. */
    pluginSettings?: AgentPluginSettingsSnapshot | null;
    /** Exact producer facts owned by Lane 10 and the endpoint/materialization seam. */
    temporaryComputerCreatorDependencies?: TemporaryComputerCreatorDependencies;
    /**
     * A host that decides the directory itself (the embed's new chat passes `{kind:'managed'}`):
     * the intent is constant and the folder and checkout controls render nothing.
     */
    fixedDirectoryIntent?: SessionDirectoryIntentV1;
}>): NewSessionScreenModel {
    const { theme, rt } = useUnistyles();
    // The route objects on `/new`; the embedding host's (Home) otherwise. See `newSessionHost`.
    const { router, navigation, embedded: embeddedInHost } = useNewSessionHostNavigation();
    const embeddedHost = useNewSessionEmbeddedHost();
    const creationProfile = useNewSessionHostCreationProfile();
    const hostSpawnExecutor = useNewSessionHostSpawnExecutor();
    const hostBoundMachineId = hostSpawnExecutor && creationProfile?.hostBindsMachine
        ? creationProfile.machineId?.trim() || null
        : null;
    const requestedHostDemanded = useNewSessionHostDemanded();
    const newSessionLayoutPresented = useLayoutPresentationActive();
    const newSessionRouteIsFocused = useNewSessionHostFocused();
    const docked = embeddedHost?.kind === 'docked';
    const [postPaint, setPostPaint] = React.useState(false);
    const [agentInventoryDemanded, setAgentInventoryDemanded] = React.useState(false);
    const [wizardModelPickerOpen, setWizardModelPickerOpen] = React.useState(false);
    React.useEffect(() => {
        if (!docked || !newSessionLayoutPresented || postPaint) return;
        if (typeof requestAnimationFrame !== 'function') {
            const task = setTimeout(() => setPostPaint(true), 0);
            return () => clearTimeout(task);
        }
        // The second frame runs after the browser/native renderer has had one frame to present the field.
        let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => setPostPaint(true));
        });
        return () => cancelAnimationFrame(frame);
    }, [docked, newSessionLayoutPresented, postPaint]);
    const backgroundDetailsReady = !docked || postPaint || agentInventoryDemanded || wizardModelPickerOpen;
    // A restricted host supplies its own creation options; Account daemon catalogs are not its authority.
    const hostDemanded = requestedHostDemanded && hostBoundMachineId === null;
    const backgroundDetailsDemanded = hostDemanded && backgroundDetailsReady;
    const pathname = useCurrentRoutePathname();
    const safeArea = useChromeSafeAreaInsets();
    const headerHeight = useHeaderHeight();
    const { width: screenWidth } = useWindowDimensions();
    const selectedIndicatorColor = rt.themeName === 'dark' ? theme.colors.text.primary : theme.colors.button.primary.background;
    const popoverBoundaryRef = React.useRef<View>(null!);
    const [draftId] = React.useState(() => input?.draftId ?? randomUUID());

    const newSessionSidePadding = 16;
    const newSessionBottomPadding = Math.max(screenWidth < 420 ? 8 : 16, safeArea.bottom);
    const isNewSessionMobileLayoutWidth = isMobileLayoutWidth(screenWidth);

    // Simple (non-wizard) new-session screen spacing.
    // Keep wizard spacing unchanged (the wizard layout benefits from wider margins).
    const simpleNewSessionTopPadding = screenWidth < 420 ? 20 : 28;
    const simpleNewSessionSidePadding = screenWidth < 420 ? 16 : 24;
    const simpleNewSessionBottomPadding = 8;
    const { params: requestedRouteParams, promptLink: linkedPrompt } = useNewSessionHostEntry();
    const hostSuggestedPrompt = embeddedHost?.params.suggestedPrompt;
    const releaseFailedCreationThenRef = React.useRef<(apply: () => void) => Promise<void>>(async (apply) => apply());
    const managedDraftTouchedRef = React.useRef(false);
    const markPlacementChosen = React.useCallback(() => { managedDraftTouchedRef.current = true; }, []);
    const { params: routeParams, tempSessionData } = useNewSessionTargetRequest(
        typeof hostSuggestedPrompt === 'string'
            ? { ...requestedRouteParams, suggestedPrompt: hostSuggestedPrompt }
            : requestedRouteParams,
        releaseFailedCreationThenRef, router.setParams, markPlacementChosen,
    );
    const promptLinkBanner = usePromptLinkComposerBanner(linkedPrompt);
    const expandedPromptLink = newSessionLayoutPresented && !promptLinkBanner.collapsed ? promptLinkBanner.offer : null;
    const {
        dataId,
        machineId: machineIdParam,
        machinePoolId: machinePoolIdParam,
        worktree: worktreeParam,
        directory: directoryParam,
        directoryKind: directoryKindParam,
        path: pathParam,
        profileId: profileIdParam,
        spawnServerId: spawnServerIdParam,
        automation: automationParam,
        resumeSessionId: resumeSessionIdParam,
        secretId: secretIdParam,
        secretSessionOnlyId,
        secretRequirementResultId,
        agentType: agentTypeParam,
        backendTarget: backendTargetParam,
        backendTargetKey: backendTargetKeyParam,
        draftServerId: draftServerIdParam,
        draftAccountId: draftAccountIdParam,
        sectionId: sectionIdParam,
    } = routeParams;
    const activeDraftScope = useActiveServerAccountScope();
    const requestedDraftScopeResolution = useServerCredentialAccountScopeResolution(draftServerIdParam);
    const draftScope = resolveNewSessionDraftRouteScope({
        activeScope: activeDraftScope,
        hostScope: creationProfile?.draftScope,
        draftServerId: draftServerIdParam,
        draftAccountId: draftAccountIdParam,
        requestedScopeResolution: requestedDraftScopeResolution,
    });
    const accountLifetime = captureActiveServerAccountScopeLifetime();
    const attachmentFlowId = React.useMemo(
        () => resolveNewSessionDraftAttachmentFlowId(draftId),
        [draftId],
    );
    const shouldReplacePersistedDraftSelections = tempSessionData?.replacePersistedDraftSelections === true;
    const loadScopedNewSessionDraft = React.useCallback(() => {
        return draftScope ? readNewSessionDraftProjectionFromRepository({ scope: draftScope, draftId }) : null;
    }, [draftId, draftScope]);

    // Load persisted draft state (survives remounts/screen navigation).
    const [scopedPersistedDraftProjection, setScopedPersistedDraftProjection] = React.useState(() => loadScopedNewSessionDraft());
    const scopedPersistedDraftSignatureRef = React.useRef(buildNewSessionScreenAuthoringDraftSignature(scopedPersistedDraftProjection?.draft ?? null));
    const scopedPersistedDraftConflictSignatureRef = React.useRef<string | null>(
        JSON.stringify(scopedPersistedDraftProjection?.conflict?.fields.map((field) => field.fieldId).sort() ?? null),
    );
    const setLoadedScopedPersistedDraft = React.useCallback((nextProjection: ReturnType<typeof readNewSessionDraftProjectionFromRepository>) => {
        const nextSignature = buildNewSessionScreenAuthoringDraftSignature(nextProjection?.draft ?? null);
        const nextConflictSignature = JSON.stringify(nextProjection?.conflict?.fields.map((field) => field.fieldId).sort() ?? null);
        if (scopedPersistedDraftSignatureRef.current === nextSignature
            && scopedPersistedDraftConflictSignatureRef.current === nextConflictSignature) {
            return;
        }
        scopedPersistedDraftSignatureRef.current = nextSignature;
        scopedPersistedDraftConflictSignatureRef.current = nextConflictSignature;
        setScopedPersistedDraftProjection(nextProjection);
    }, []);
    const scopedPersistedDraft = scopedPersistedDraftProjection?.draft ?? null;
    const scopedPersistedDraftRevision = scopedPersistedDraftProjection?.revision ?? null;
    const scopedPersistedDraftAccessConflict = hasNewSessionDraftAccessConflict(scopedPersistedDraftProjection?.conflict);
    const scopedPersistedDraftPrimaryTeamConflict = hasNewSessionDraftPrimaryTeamConflict(scopedPersistedDraftProjection?.conflict);
    const persistedDraft = shouldReplacePersistedDraftSelections ? null : scopedPersistedDraft;
    const sessionNameStore = useComposerTextStore(() => persistedDraft?.sessionName ?? tempSessionData?.sessionName ?? '');
    React.useEffect(() => {
        const hydrateName = () => {
            const current = draftScope ? readNewSessionDraftFromRepository({ scope: draftScope, draftId }) : null;
            sessionNameStore.setPrompt(current?.sessionName ?? tempSessionData?.sessionName ?? '');
        };
        hydrateName();
        return draftScope ? subscribeSessionDraft(draftScope, { kind: 'newSession', draftId }, hydrateName) : undefined;
    }, [draftScope, draftId, sessionNameStore, tempSessionData?.sessionName]);
    const onSessionNameChange = React.useCallback((value: string) => {
        sessionNameStore.setPrompt(value);
        if (draftScope) writeNewSessionNameToRepository({ scope: draftScope, draftId, sessionName: value });
    }, [draftScope, draftId, sessionNameStore]);
    const instructionsDraftRef = React.useRef<SessionInstructionsAuthoringDraft | null>(
        persistedDraft?.instructionsDraft !== undefined
            ? persistedDraft.instructionsDraft : tempSessionData?.instructionsDraft ?? null);
    const instructionsStackRef = React.useRef(persistedDraft?.promptStack ?? tempSessionData?.promptStack);
    const instructionsTitleStore = useComposerTextStore(() => instructionsDraftRef.current?.title ?? '');
    const instructionsMarkdownStore = useComposerTextStore(() => instructionsDraftRef.current?.markdown ?? '');
    const authoringExecution = useMountedActionExecution(embeddedHost?.documentActive === false ? null : draftScope);
    const draftAction = React.useMemo(() => ({ execute: authoringExecution.execute, isCurrent: authoringExecution.isCurrent }),
        [authoringExecution.execute, authoringExecution.isCurrent]);
    const instructionsApprovalPendingRef = React.useRef(false);
    instructionsApprovalPendingRef.current = authoringExecution.approval.approvalPending;
    // The Instructions leaf subscribes here: attaching or authoring re-renders it, never this model.
    const [instructionsListeners] = React.useState(() => new Set<() => void>());
    const publishInstructions = React.useCallback(() => {
        for (const listener of instructionsListeners) listener();
    }, [instructionsListeners]);
    const subscribeInstructions = React.useCallback((listener: () => void) => {
        instructionsListeners.add(listener);
        return () => { instructionsListeners.delete(listener); };
    }, [instructionsListeners]);
    React.useEffect(() => {
        const hydrate = () => {
            const current = draftScope ? readNewSessionDraftFromRepository({ scope: draftScope, draftId }) : null;
            instructionsDraftRef.current = current?.instructionsDraft !== undefined
                ? current.instructionsDraft : tempSessionData?.instructionsDraft ?? null;
            instructionsStackRef.current = current?.promptStack ?? tempSessionData?.promptStack;
            instructionsTitleStore.setPrompt(instructionsDraftRef.current?.title ?? '');
            instructionsMarkdownStore.setPrompt(instructionsDraftRef.current?.markdown ?? '');
            publishInstructions();
        };
        hydrate();
        return draftScope ? subscribeSessionDraft(draftScope, { kind: 'newSession', draftId }, hydrate) : undefined;
    }, [draftScope, draftId, instructionsTitleStore, instructionsMarkdownStore, publishInstructions, tempSessionData?.instructionsDraft, tempSessionData?.promptStack]);
    const getInstructionsDraft = React.useCallback(() => instructionsDraftRef.current, []);
    const getInstructionsApprovalPending = React.useCallback(() => instructionsApprovalPendingRef.current, []);
    React.useEffect(publishInstructions, [authoringExecution.approval.approvalPending, publishInstructions]);
    const getInstructionsEntry = React.useCallback(() => instructionsStackRef.current
        ?.find(entry => entry.id === 'session.instructions' && entry.ref.kind === 'doc') ?? null, []);
    const getInstructionsPromptStack = React.useCallback(() => instructionsStackRef.current, []);
    const onInstructionsDraftChange = React.useCallback((draft: SessionInstructionsAuthoringDraft) => {
        instructionsDraftRef.current = draft;
        instructionsTitleStore.setPrompt(draft.title);
        instructionsMarkdownStore.setPrompt(draft.markdown);
        if (draftScope) writeNewSessionInstructionsToRepository({ scope: draftScope, draftId, instructionsDraft: draft });
        publishInstructions();
    }, [draftScope, draftId, instructionsTitleStore, instructionsMarkdownStore, publishInstructions]);
    const selectInstructionsReference = React.useCallback((ref: PromptDocArtifactRefV1 | null) => {
        const metadata = writeSessionContextIntentV1ToMetadata({ work: { promptStack: instructionsStackRef.current ?? [] } },
            buildSessionInstructionsContextIntentV1(ref));
        const promptStack = SessionPromptStackV1Schema.parse(metadata.work.promptStack);
        instructionsStackRef.current = promptStack;
        instructionsDraftRef.current = null;
        instructionsTitleStore.setPrompt('');
        instructionsMarkdownStore.setPrompt('');
        if (draftScope) writeNewSessionInstructionsToRepository({ scope: draftScope, draftId, instructionsDraft: null, promptStack });
        publishInstructions();
    }, [draftScope, draftId, instructionsTitleStore, instructionsMarkdownStore, publishInstructions]);
    const saveInstructionsDraft = React.useCallback(async () => {
        const draft = instructionsDraftRef.current;
        if (!draft || !draftScope) return null;
        const capturedEntry = stableJsonStringify(getInstructionsEntry());
        const created = await sessionInstructionsActions.create(draftScope.serverId, draft, undefined, draftScope.accountId,
            authoringExecution.execute);
        if (created.createdRef) {
            const current = readNewSessionDraftFromRepository({ scope: draftScope, draftId });
            if (!current) return created;
            const liveDraft = current.instructionsDraft;
            const currentEntry = current.promptStack?.find(entry => entry.id === 'session.instructions' && entry.ref.kind === 'doc') ?? null;
            // Attach/detach retires authoring. Its newer choice wins; the created document remains reusable.
            if (!liveDraft || stableJsonStringify(currentEntry) !== capturedEntry) return created;
            const metadata = writeSessionContextIntentV1ToMetadata({ work: { promptStack: current.promptStack ?? [] } },
                buildSessionInstructionsContextIntentV1(created.createdRef));
            const promptStack = SessionPromptStackV1Schema.parse(metadata.work.promptStack);
            // Clear only the authored body this Save submitted. A later edit
            // remains in its ordinary draft, alongside the reusable created ref.
            const instructionsDraft = liveDraft?.title === draft.title && liveDraft.markdown === draft.markdown
                ? null : liveDraft ?? null;
            writeNewSessionInstructionsToRepository({ scope: draftScope, draftId, instructionsDraft, promptStack });
        }
        return created;
    }, [draftScope, draftId, getInstructionsEntry, authoringExecution.execute]);
    const instructionsCreation = React.useMemo<NewSessionInstructionsCreationModel>(() => ({
        titleStore: instructionsTitleStore, markdownStore: instructionsMarkdownStore,
        getDraft: getInstructionsDraft, getEntry: getInstructionsEntry, getApprovalPending: getInstructionsApprovalPending, subscribe: subscribeInstructions,
        onDraftChange: onInstructionsDraftChange, selectReference: selectInstructionsReference, saveDraft: saveInstructionsDraft,
    }), [getInstructionsApprovalPending, getInstructionsDraft, getInstructionsEntry, instructionsMarkdownStore, instructionsTitleStore, onInstructionsDraftChange,
        saveInstructionsDraft, selectInstructionsReference, subscribeInstructions]);
    const initialSeededPlacementCandidates = React.useMemo(() => (
        persistedDraft?.placementCandidates
            ?? tempSessionData?.pluginNewSessionSeed?.placementCandidates
            ?? []
    ), [persistedDraft?.placementCandidates, tempSessionData?.pluginNewSessionSeed?.placementCandidates]);
    const [seededPlacementCandidates, setSeededPlacementCandidates] = React.useState<
        readonly PluginUiSessionPlacementCandidateV1[]
    >(() => initialSeededPlacementCandidates);
    React.useEffect(() => {
        setSeededPlacementCandidates(initialSeededPlacementCandidates);
    }, [initialSeededPlacementCandidates]);
    const [placementProjectQuery, setPlacementProjectQuery] = React.useState(persistedDraft?.placementProjectQuery);
    React.useEffect(() => {
        setPlacementProjectQuery(persistedDraft?.placementProjectQuery);
    }, [persistedDraft?.placementProjectQuery]);
    const [launchUserAttemptId, setLaunchUserAttemptId] = React.useState<string | null>(() => (
        typeof persistedDraft?.launchUserAttemptId === 'string' ? persistedDraft.launchUserAttemptId : null
    ));
    React.useEffect(() => {
        setLaunchUserAttemptId(
            typeof persistedDraft?.launchUserAttemptId === 'string' ? persistedDraft.launchUserAttemptId : null,
        );
    }, [draftScope, persistedDraft?.launchUserAttemptId]);
    const previousDraftScopeRef = React.useRef(draftScope);

    const recentMachinePaths = useAuthoringMemoryField('recentMachinePaths');
    const accountSettingsScope = useAccountSettingsScope();
    const providerDefaultModelSelectionsByAgentTargetKeyV1 = useProviderDefaultModelSelections(accountSettingsScope);
    const newSessionDefaultPersistenceModeV1 = useSetting('newSessionDefaultPersistenceModeV1');
    const newSessionDefaultPersistenceModeByTargetKeyV1 = useSetting('newSessionDefaultPersistenceModeByTargetKeyV1');

    // A/B Test Flag - determines which wizard UI to show
    // Control A (false): Simpler AgentInput-driven layout
    // Variant B (true): Enhanced profile-first wizard with sections
    // The wizard is a full page; an embedding host (Home) always shows the composer.
    const useEnhancedSessionWizard = useSettingsSelector(React.useCallback(settings => (
        !embeddedInHost && settings.useEnhancedSessionWizard
    ), [embeddedInHost]), ['useEnhancedSessionWizard']);
    const newSessionPresentationModeV1 = useSetting('newSessionPresentationModeV1');
    const newSessionWizardSectionPresentationV1 = useSettingsSelector(React.useCallback(settings => (
        useEnhancedSessionWizard ? settings.newSessionWizardSectionPresentationV1 : undefined
    ), [useEnhancedSessionWizard]), ['newSessionWizardSectionPresentationV1']);
    const newSessionWizardColumnsEnabled = useSettingsSelector(React.useCallback(settings => (
        useEnhancedSessionWizard && settings.newSessionWizardColumnsEnabled
    ), [useEnhancedSessionWizard]), ['newSessionWizardColumnsEnabled']);
    const shouldBottomAnchor = resolveNewSessionShouldBottomAnchor({
        mode: newSessionPresentationModeV1,
        platformOs: Platform.OS,
        isMobileLayoutWidth: isNewSessionMobileLayoutWidth,
    });

    useNewSessionHappyRouteFlag(pathname);

    const sessionPromptInputMaxHeight = undefined;
    const [authoredProfileId, setAuthoredProfileId] = React.useState<string | null | undefined>(undefined);
    const sessionDefaultPermissionModeByTargetKey = useSetting('sessionDefaultPermissionModeByTargetKey');
    const memberSessionDefaults = React.useMemo(() => projectAccountManagedSessionDefaults({
        sessionDefaultPermissionModeByTargetKey,
        providerDefaultModelSelectionsByAgentTargetKeyV1,
    }), [providerDefaultModelSelectionsByAgentTargetKeyV1, sessionDefaultPermissionModeByTargetKey]);
    const homeViewSelectionSettings = useHomeViewSelectionSettings();
    const executionRunsEnabled = resolveLocalFeaturePolicyEnabled('execution.runs', useFeatureLocalPolicySettings());
    const profileEnabledByIdSetting = useSetting('profileEnabledById');
    const backendEnabledByTargetKey = useSetting('backendEnabledByTargetKey');
    const terminalSettings = useSettingsValues([
        'sessionTerminalHost',
        'sessionUseTmux',
        'sessionTmuxByMachineId',
        'sessionTerminalHostByMachineId',
        'sessionTmuxSessionName',
        'sessionTmuxIsolated',
        'sessionTmuxTmpDir',
        'sessionWindowsTerminalWindowName',
    ]);
    const connectedServicesSettings = useSettingsValues([
        'connectedServicesDefaultProfileByServiceId',
    ]);
    const sessionWindowsRemoteSessionLaunchMode = useSetting('sessionWindowsRemoteSessionLaunchMode');
    const windowsLaunchSettings = React.useMemo(() => ({ sessionWindowsRemoteSessionLaunchMode }), [sessionWindowsRemoteSessionLaunchMode]);
    const availabilitySettings = React.useMemo(() => ({ ...terminalSettings, backendEnabledByTargetKey }), [backendEnabledByTargetKey, terminalSettings]);
    const activeServerSource = useNewSessionActiveServerSource();
    const {
        serverProfiles,
        resolvedSettingsTarget,
        allowedTargetServerIds,
        targetServerId,
        targetServerProfile,
        targetServerName,
        showServerPickerChip,
    } = useNewSessionServerTargetState({
        settings: homeViewSelectionSettings,
        hostTargetServerId: hostSpawnExecutor ? creationProfile?.draftScope?.serverId : embeddedHost?.targetServerId,
        activeServerId: activeServerSource.activeServerId,
        serverProfiles: activeServerSource.serverProfiles,
        request: {
            spawnServerIdParam,
            persistedTargetServerId: tempSessionData?.executionTarget?.kind === 'machine'
                ? tempSessionData.executionTarget.target.serverId
                : tempSessionData?.executionTarget?.serverId ?? persistedDraft?.targetServerId,
        },
    });
    const { resolution: targetAccountScopeResolution, binding: temporaryComputerTargetBinding } =
        useServerCredentialAccountScopeBinding(targetServerId);
    const temporaryComputerTargetScope = targetAccountScopeResolution.kind === 'bound'
        ? targetAccountScopeResolution.scope
        : null;
    // Expression packs come from the Home the Session starts on, whichever Home is focused.
    const targetAccountLifetime = targetServerId ? temporaryComputerTargetBinding ?? null : undefined;
    const { executeCaptured, getSignal } = authoringExecution;
    const temporaryComputerRegistryActionExecution = React.useMemo(() => {
        if (!temporaryComputerTargetScope || !temporaryComputerTargetBinding || embeddedHost?.documentActive === false) return undefined;
        return {
            scope: temporaryComputerTargetScope,
            execute: (...args: Parameters<typeof authoringExecution.execute>) => executeCaptured(temporaryComputerTargetBinding, ...args),
            isCurrent: () => temporaryComputerTargetBinding.isCurrent() && !getSignal().aborted,
        };
    }, [embeddedHost?.documentActive, executeCaptured, getSignal, temporaryComputerTargetBinding, temporaryComputerTargetScope]);
    const [temporaryTargetDraftRevision, bumpTemporaryTargetDraftRevision] = React.useReducer((revision: number) => revision + 1, 0);
    const targetIsDraftScope = draftScope !== null && temporaryComputerTargetScope !== null
        && areServerAccountScopesEqual(temporaryComputerTargetScope, draftScope);
    React.useEffect(() => {
        if (!temporaryComputerTargetScope || targetIsDraftScope) return;
        return subscribeSessionDraft(temporaryComputerTargetScope, { kind: 'newSession', draftId }, bumpTemporaryTargetDraftRevision);
    }, [draftId, targetIsDraftScope, temporaryComputerTargetScope]);
    const sameScopeDraft = targetIsDraftScope ? scopedPersistedDraft : null;
    const targetScopedDraft = React.useMemo(() => (
        temporaryComputerTargetScope
            ? readNewSessionDraftFromRepository({ scope: temporaryComputerTargetScope, draftId })
            : null
    ), [draftId, temporaryComputerTargetScope, temporaryTargetDraftRevision, sameScopeDraft]);
    const sourceContextState = useNewSessionSourceContext({
        continued: scopedPersistedDraft?.continuedSession, scope: draftScope, draftId,
        targetServerId: targetServerId ?? null,
    });
    // New-session capability gating should be evaluated in spawn scope (target server),
    // not in main selection scope (which can be a multi-server group).
    const automationsSupport = useAutomationsSupport({ scopeKind: 'spawn', serverId: targetServerId });

    const capabilityServerId = React.useMemo(() => {
        return resolveNewSessionCapabilityServerId({
            targetServerId,
            activeServerId: activeServerSource.activeServerId,
        });
    }, [activeServerSource.activeServerId, targetServerId]);
    const providersFeatureEnabled = useFeatureEnabled('providers', {
        scopeKind: 'spawn',
        serverId: capabilityServerId,
    });
    const credentialResourcesEnabled = useFeatureEnabled('teams.credentialResources', {
        scopeKind: 'spawn', serverId: targetServerId,
    });
    const [storedTeamCredentialModel, setStoredTeamCredentialModel] = useNewSessionTeamCredentialModelState({
        serverId: targetServerId, accountId: draftScope?.accountId ?? null, draftId, draft: persistedDraft,
    });
    const teamCredentialModelRef = useLatestRef(storedTeamCredentialModel);
    const setSelectedTeamCredentialModel = React.useCallback((selection: TeamCredentialProviderModelSelectionV1 | null) => {
        // Native selection and its remember callback can run in the same event.
        teamCredentialModelRef.current = selection;
        setStoredTeamCredentialModel(selection);
    }, [setStoredTeamCredentialModel, teamCredentialModelRef]);
    const externalSessionsFeatureEnabled = useFeatureEnabled('sessions.direct', { scopeKind: 'spawn', serverId: targetServerId });
    const useMachinePickerSearch = useSetting('useMachinePickerSearch');
    const usePathPickerSearch = useSetting('usePathPickerSearch');
    const deleteAiLaunchProfile = useDeleteAiLaunchProfile();
    const lastUsedProfile = useAuthoringMemoryField('lastUsedProfile');
    const [favoriteDirectories, setFavoriteDirectories] = useSettingMutable('favoriteDirectories');
    const [favoriteMachines, toggleFavoriteMachineId] = useMachineFavorites();
    const [favoriteProfileIds, setFavoriteProfileIds] = useProfileFavoriteIdsMutable();
    const [favoriteModelSelections, setFavoriteModelSelections] = useCurrentFavoriteModelSelectionsV1Mutable();
    const [favoriteBackendTargetKeys, setFavoriteBackendTargetKeys] = useSettingMutable('favoriteBackendTargetKeysV1');
    const setLastNewSessionAgentPickerView = React.useCallback((view: NewSessionAgentPickerViewV1) => {
        rememberLastNewSessionAgentPickerView(accountSettingsScope, view);
    }, [accountSettingsScope]);
    const rememberLastEngineSelections = useSetting('rememberLastEngineSelectionsV1') !== false;
    const [lastEngineSelectionsByScope, setLastEngineSelectionsByScope] = useCurrentRememberedEngineSelectionsByScopeV1Mutable();

    const hydratedTempAuthoringDraft = React.useMemo(() => {
        if (!tempSessionData) return null;
        return buildNewSessionAuthoringDraftFromTempData(tempSessionData);
    }, [tempSessionData]);
    const hydratedPersistedAuthoringDraft = React.useMemo(() => {
        return persistedDraft
            ? buildNewSessionAuthoringDraftFromPersistedDraft(persistedDraft)
            : null;
    }, [persistedDraft]);
    const approvalProfileDraftKey = JSON.stringify([draftScope?.serverId, draftScope?.accountId, draftId, dataId]);
    const [startAsOpen, setStartAsOpen] = React.useState(false);
    const openStartAs = React.useCallback(() => setStartAsOpen(true), []);
    const closeStartAs = React.useCallback(() => setStartAsOpen(false), []);
    const [startAsEdit, setStartAsEdit] = React.useState<Readonly<{
        key: string;
        choice: NonNullable<typeof hydratedTempAuthoringDraft>['authoredAgentChoice'];
        keepRunningAsBot?: true;
    }> | null>(null);
    const initialStartAsDraft = hydratedTempAuthoringDraft?.authoredAgentChoice ? hydratedTempAuthoringDraft : hydratedPersistedAuthoringDraft;
    const authoredAgentChoice = startAsEdit?.key === approvalProfileDraftKey ? startAsEdit.choice : initialStartAsDraft?.authoredAgentChoice;
    const keepRunningAsBot = authoredAgentChoice?.kind === 'crew' && (startAsEdit?.key === approvalProfileDraftKey
        ? startAsEdit.keepRunningAsBot : initialStartAsDraft?.keepRunningAsBot) ? true : undefined;
    const selectedRoleId = authoredAgentChoice?.kind === 'role' ? authoredAgentChoice.roleId : null;
    const selectedCrewId = authoredAgentChoice?.kind === 'crew' ? authoredAgentChoice.crewId : null;
    const selectRole = React.useCallback((roleId: string) => {
        setStartAsEdit({ key: approvalProfileDraftKey, choice: { kind: 'role', roleId } });
        setAuthoredProfileId(null);
    }, [approvalProfileDraftKey]);
    const selectCrew = React.useCallback((crewId: string) => {
        if (crewId === selectedCrewId) return;
        setStartAsEdit({ key: approvalProfileDraftKey, choice: { kind: 'crew', crewId } });
        setAuthoredProfileId(null);
    }, [approvalProfileDraftKey, selectedCrewId]);
    const setKeepRunningAsBot = React.useCallback((enabled: boolean) => {
        if (authoredAgentChoice?.kind !== 'crew') return;
        setStartAsEdit({ key: approvalProfileDraftKey, choice: authoredAgentChoice, keepRunningAsBot: enabled ? true : undefined });
    }, [approvalProfileDraftKey, authoredAgentChoice]);
    const roleSelection = React.useMemo(() => ({ value: selectedRoleId, onChange: selectRole }), [selectedRoleId, selectRole]);
    const selectedRoleName = useRoleDisplayName(selectedRoleId, undefined, targetServerId);
    const hydratedPersistedContentAuthoringDraft = React.useMemo(() => {
        return scopedPersistedDraft
            ? buildNewSessionAuthoringDraftFromPersistedDraft(scopedPersistedDraft)
            : null;
    }, [scopedPersistedDraft]);
    const suppliedProjectContext = input?.projectContext !== undefined ? input.projectContext : hydratedTempAuthoringDraft?.projectContext;
    const projectContext = useNewSessionProjectContext(suppliedProjectContext, persistedDraft, draftScope);
    // The draft keeps its Project while another Home is chosen; only that Project's own Home reads its defaults.
    const launchProjectContext = projectSessionDefaultsSelectionForHome(projectContext, targetServerId);
    const launchProject = React.useMemo(() => ({ selection: launchProjectContext }), [launchProjectContext]);
    const [approvalProfileEdit, setApprovalProfileEdit] = React.useState<Readonly<{
        key: string; value: string | null | undefined;
    }> | null>(null);
    const approvalProfileId = approvalProfileEdit?.key === approvalProfileDraftKey ? approvalProfileEdit.value
        : hydratedTempAuthoringDraft?.approvalProfileId !== undefined ? hydratedTempAuthoringDraft.approvalProfileId
        : hydratedPersistedContentAuthoringDraft?.approvalProfileId;
    const changeApprovalProfile = React.useCallback((value: string | null | undefined) => {
        setApprovalProfileEdit({ key: approvalProfileDraftKey, value });
    }, [approvalProfileDraftKey]);
    const [poolEdit, setPoolEdit] = React.useState<Readonly<{ key: string; value: string | null | undefined }> | null>(null);
    const multiProviderPoolId = poolEdit?.key === approvalProfileDraftKey ? poolEdit.value
        : hydratedTempAuthoringDraft?.multiProviderPoolId !== undefined ? hydratedTempAuthoringDraft.multiProviderPoolId
            : hydratedPersistedContentAuthoringDraft?.multiProviderPoolId;
    const changeMultiProviderPool = React.useCallback((value: string | null | undefined) => {
        setPoolEdit({ key: approvalProfileDraftKey, value });
    }, [approvalProfileDraftKey]);
    const activePoolSettings = useSettingsValues(['multiProviderPoolsV1', 'defaultMultiProviderPoolIdV1']);
    const poolSettingsAtActiveScope = !targetServerId || Boolean(accountSettingsScope
        && areServerProfileIdentifiersEquivalent(accountSettingsScope.serverId, targetServerId));
    const backgroundPoolSettings = usePersistedAccountSettingsValues(
        !poolSettingsAtActiveScope && draftScope && targetServerId
            && areServerProfileIdentifiersEquivalent(draftScope.serverId, targetServerId) ? draftScope : null,
        ['multiProviderPoolsV1', 'defaultMultiProviderPoolIdV1'],
    );
    const poolSettings = poolSettingsAtActiveScope ? activePoolSettings : backgroundPoolSettings;
    const openMultiProviderPoolSettings = React.useCallback((id?: string | null) => {
        router.push(buildMultiProviderPoolSettingsRoute(id) as never);
    }, [router]);
    const multiProviderPoolChip = React.useMemo(() => {
        if (!poolSettings || (!poolSettings.multiProviderPoolsV1.length && typeof multiProviderPoolId !== 'string')) return null;
        return createMultiProviderPoolActionChip({
            pools: poolSettings.multiProviderPoolsV1,
            defaultPoolId: poolSettings.defaultMultiProviderPoolIdV1,
            selectedPoolId: multiProviderPoolId,
            onChange: changeMultiProviderPool,
            openSettings: poolSettingsAtActiveScope ? () => openMultiProviderPoolSettings(multiProviderPoolId) : undefined,
        });
    }, [changeMultiProviderPool, multiProviderPoolId, openMultiProviderPoolSettings, poolSettings, poolSettingsAtActiveScope]);
    const poolChoiceMayApply = typeof multiProviderPoolId === 'string'
        || (multiProviderPoolId === undefined && Boolean(poolSettings?.defaultMultiProviderPoolIdV1));
    const explicitApprovalProfileChoice = React.useMemo(() => approvalProfileId === undefined
        ? undefined : { approvalProfileId }, [approvalProfileId]);
    const hydratedTempBackendTarget = React.useMemo(
        () => resolveCompatibilityBackendTarget(hydratedTempAuthoringDraft?.agentTarget),
        [hydratedTempAuthoringDraft?.agentTarget],
    );
    const hydratedPersistedBackendTarget = React.useMemo(
        () => resolveCompatibilityBackendTarget(hydratedPersistedAuthoringDraft?.agentTarget),
        [hydratedPersistedAuthoringDraft?.agentTarget],
    );
    const hydratedResumeSessionId = React.useMemo(() => {
        if (typeof hydratedTempAuthoringDraft?.resumeSessionId === 'string') {
            return hydratedTempAuthoringDraft.resumeSessionId;
        }
        if (typeof hydratedPersistedAuthoringDraft?.resumeSessionId === 'string') {
            return hydratedPersistedAuthoringDraft.resumeSessionId;
        }
        return typeof resumeSessionIdParam === 'string' ? resumeSessionIdParam : '';
    }, [hydratedPersistedAuthoringDraft?.resumeSessionId, hydratedTempAuthoringDraft?.resumeSessionId, resumeSessionIdParam]);
    const [resumeSessionId, setResumeSessionId] = React.useState(hydratedResumeSessionId);

    const hydratedBackendNewSessionOptionStateByTargetKey = React.useMemo<BackendNewSessionOptionStateByTargetKey>(() => (
        readBackendNewSessionOptionStateByTargetKey(tempSessionData)
            ?? readBackendNewSessionOptionStateByTargetKey(persistedDraft)
            ?? {}
    ), [tempSessionData, persistedDraft]);
    const hydratedBackendOptionSignature = stableJsonStringify(hydratedBackendNewSessionOptionStateByTargetKey);
    const [backendOptionHydrationSignature, setBackendOptionHydrationSignature] = React.useState(hydratedBackendOptionSignature);
    const [backendOptionState, setBackendOptionState] = React.useState(() => ({
        value: hydratedBackendNewSessionOptionStateByTargetKey,
        authoredKeysByTarget: new Map<string, ReadonlySet<string>>(),
    }));
    const setBackendNewSessionOptionStateByTargetKey = React.useCallback<React.Dispatch<React.SetStateAction<
        BackendNewSessionOptionStateByTargetKey
    >>>((next) => {
        setBackendOptionState((current) => {
            const value = typeof next === 'function' ? next(current.value) : next;
            if (value === current.value) return current;
            const authoredKeysByTarget = new Map(current.authoredKeysByTarget);
            for (const targetKey of new Set([...Object.keys(current.value), ...Object.keys(value)])) {
                const previousOptions = current.value[targetKey] ?? {};
                const nextOptions = value[targetKey] ?? {};
                if (previousOptions === nextOptions) continue;
                const authoredKeys = new Set(authoredKeysByTarget.get(targetKey));
                for (const key of new Set([...Object.keys(previousOptions), ...Object.keys(nextOptions)])) {
                    if (!Object.is(previousOptions[key], nextOptions[key])
                        || Object.prototype.hasOwnProperty.call(previousOptions, key)
                            !== Object.prototype.hasOwnProperty.call(nextOptions, key)) {
                        authoredKeys.add(key);
                    }
                }
                if (authoredKeys.size > 0) authoredKeysByTarget.set(targetKey, authoredKeys);
            }
            return { value, authoredKeysByTarget };
        });
    }, []);
    let backendNewSessionOptionStateByTargetKey = backendOptionState.value;
    // Reconcile before committing the authoring snapshot: a passive hydration
    // effect would leave autosave holding the cold screen's empty option map.
    if (backendOptionHydrationSignature !== hydratedBackendOptionSignature) {
        setBackendOptionHydrationSignature(hydratedBackendOptionSignature);
        const targets = new Map(Object.entries(hydratedBackendNewSessionOptionStateByTargetKey));
        // A cold screen can already accept an explicit option edit. Hydrate
        // untouched fields, not a whole-map replacement that erases that edit.
        for (const [targetKey, authoredKeys] of backendOptionState.authoredKeysByTarget) {
            const currentOptions = backendOptionState.value[targetKey] ?? {};
            const options = new Map(Object.entries(targets.get(targetKey) ?? {}));
            for (const key of authoredKeys) {
                if (Object.prototype.hasOwnProperty.call(currentOptions, key)) options.set(key, currentOptions[key]);
                else options.delete(key);
            }
            targets.set(targetKey, Object.fromEntries(options));
        }
        const hydratedOptions = Object.fromEntries([...targets].map(([targetKey, options]) => [
            targetKey,
            stableJsonStringify(options) === stableJsonStringify(backendOptionState.value[targetKey])
                ? backendOptionState.value[targetKey]!
                : options,
        ]));
        if (stableJsonStringify(backendOptionState.value) !== stableJsonStringify(hydratedOptions)) {
            backendNewSessionOptionStateByTargetKey = hydratedOptions;
            setBackendOptionState({ ...backendOptionState, value: hydratedOptions });
        }
    }

    const linkedEngine = expandedPromptLink?.engine;
    const linkedEngineTargetKey = React.useMemo(() => {
        if (!linkedEngine) return null;
        const target = resolveBackendTargetFromRouteParams({
            backendTarget: linkedEngine, backendTargetKey: linkedEngine, agentType: linkedEngine,
        });
        return target ? resolveBackendTargetKeyV2(target) : null;
    }, [linkedEngine]);
    const routeBackendTarget = React.useMemo(() => {
        if (linkedPrompt) return null;
        return resolveBackendTargetFromRouteParams({
            backendTarget: backendTargetParam,
            backendTargetKey: backendTargetKeyParam,
            agentType: agentTypeParam,
        });
    }, [agentTypeParam, backendTargetKeyParam, backendTargetParam, linkedPrompt]);

    useFocusEffect(
        React.useCallback(() => {
            // A newly registered Machine arrives by push (`new-machine`, or the resume census after a lost
            // socket), so focus reads no Machine list; the picker's manual refresh stays for a person's retry.
            setLoadedScopedPersistedDraft(loadScopedNewSessionDraft());
        }, [loadScopedNewSessionDraft, setLoadedScopedPersistedDraft])
    );

    React.useEffect(() => {
        if (previousDraftScopeRef.current === draftScope) {
            return;
        }
        previousDraftScopeRef.current = draftScope;
        setLoadedScopedPersistedDraft(loadScopedNewSessionDraft());
    }, [draftScope, loadScopedNewSessionDraft, setLoadedScopedPersistedDraft]);

    React.useEffect(() => {
        if (!draftScope) return;
        return subscribeSessionDraft(draftScope, { kind: 'newSession', draftId }, () => {
            setLoadedScopedPersistedDraft(loadScopedNewSessionDraft());
        });
    }, [draftId, draftScope, loadScopedNewSessionDraft, setLoadedScopedPersistedDraft]);

    // (prefetch effect moved below, after machines/recent/favorites are defined)

    const accessDraftState = useNewSessionAccessDraft({
        draftId,
        draftScope,
        targetServerId: targetServerId ?? null,
        initialAccess: persistedDraft?.access !== undefined
            ? persistedDraft.access
            : hydratedTempAuthoringDraft?.access,
        initialPrimaryTeamId: persistedDraft?.primaryTeamId !== undefined
            ? persistedDraft.primaryTeamId
            : hydratedTempAuthoringDraft?.primaryTeamId,
        sourceRevision: scopedPersistedDraftRevision,
        sourceAccessConflict: scopedPersistedDraftAccessConflict,
        sourcePrimaryTeamConflict: scopedPersistedDraftPrimaryTeamConflict,
    });
    // Placement needs the same pushed Team context before the machine-dependent
    // Agent catalog resolves. Each field owner resolves its final Agent below.
    // A host-bound start gets the Account's defaults from its host; its own sign-in can't read them.
    const managedSessionDefaults = useManagedSessionDefaults({
        enabled: backgroundDetailsReady && hostBoundMachineId === null,
        serverId: targetServerId ?? '',
        teamId: accessDraftState.primaryTeamId,
        access: accessDraftState.access,
        projectContext: launchProjectContext,
        memberDefaults: memberSessionDefaults,
        explicitChoices: explicitApprovalProfileChoice,
        agentTargetKey: resolveBackendTargetKeyV2(routeBackendTarget ?? hydratedTempBackendTarget
            ?? hydratedPersistedBackendTarget ?? { kind: 'backend', backendId: DEFAULT_AGENT_ID }),
    });
    // Session admission completes an omitted Start as with this winner. Show it without authoring it.
    const projectPresetId = React.useMemo(() => !launchProjectContext || authoredAgentChoice
        || sourceContextState.sourceContext || resumeSessionId.trim() ? null
        : resolveManagedSessionDefaults({ ...managedSessionDefaults.read.context, agentTargetKey: '' }).startAsPresetId.value ?? null,
    [authoredAgentChoice, managedSessionDefaults.read.context, launchProjectContext, resumeSessionId, sourceContextState.sourceContext]);
    const hasActionDefault = persistedDraft?.actionDefault !== undefined;
    const { profiles: launchProfiles, hasCompleteData, stale, status: profileCatalogStatus } = useHomeAiLaunchProfileCatalog(
        accountSettingsScope, undefined, newSessionRouteIsFocused && newSessionLayoutPresented,
    );
    const [secretBindingsByProfileId, setSecretBindingsByProfileId] = useCurrentSecretBindingsByProfileIdMutable(launchProfiles);
    const profileCatalogCurrent = hasCompleteData && !stale;
    const profiles = React.useMemo(() => launchProfiles.map(projectAiLaunchProfileForLegacyUi), [launchProfiles]);
    const providerSettingsForProfileIntent = useProviderSettings(accountSettingsScope);
    const profileEnabledById = React.useMemo(
        () => readProfileEnabledById(profileEnabledByIdSetting),
        [profileEnabledByIdSetting],
    );

    // Combined profiles (built-in + custom)
    const allProfiles = React.useMemo(() => {
        const builtInProfiles = resolveVisibleBuiltInLaunchProfiles({
            lastUsedProfile,
            favoriteProfileIds,
            profileEnabledById,
            secretBindingsByProfileId,
            migration: providerSettingsForProfileIntent.migration,
        });
        return [...builtInProfiles, ...profiles];
    }, [favoriteProfileIds, lastUsedProfile, profileEnabledById, profiles, providerSettingsForProfileIntent.migration, secretBindingsByProfileId]);

    // Only a list of Presets marks which ones have their secret ready; the chosen Preset reads its own.
    const presetUsesSecret = React.useMemo(() => allProfiles.some((profile) =>
        getSecretSatisfaction({ profile, secrets: [] }).hasSecretRequirements), [allProfiles]);
    const secrets = useUsableSavedSecrets({
        demanded: newSessionRouteIsFocused && newSessionLayoutPresented && presetUsesSecret
            && (startAsOpen || useEnhancedSessionWizard),
    });

    const profileMap = useProfileMap(allProfiles);
    const selectableProfiles = React.useMemo(() => {
        return allProfiles.filter((profile) => isProfileEnabled(profile, profileEnabledById));
    }, [allProfiles, profileEnabledById]);
    const activeMachines = useLaunchSelectionMachines(newSessionLayoutPresented, useEnhancedSessionWizard);
    const readPlacementSessions = useNewSessionPlacementSessions(useEnhancedSessionWizard);
    // One resolved Home-group set feeds every destination family. When an explicit settings target
    // is rejected the Machine side used to widen to the resolved allowed Homes while Pools stayed
    // projected from the empty set, so one recovery path silently dropped every Pool row.
    const destinationServerIds = allowedTargetServerIds.length > 0
        ? allowedTargetServerIds
        : resolvedSettingsTarget.allowedServerIds;
    const serverScopedMachineGroups = useServerScopedMachineOptions({
        inventoryPurpose: 'launch',
        allowedServerIds: useEnhancedSessionWizard ? destinationServerIds : EMPTY_DESTINATION_SERVER_IDS,
        activeServerId: activeServerSource.activeServerId,
        activeMachines,
        refreshToken: activeServerSource.serverProfilesSignature,
        presented: newSessionLayoutPresented,
    });
    const readPlacementMachines = useNewSessionPlacementMachines({
        serverId: targetServerId,
        activeServerId: activeServerSource.activeServerId,
    });
    const initialImplicitProfileId = React.useMemo(() => {
        const tempProfileId = typeof hydratedTempAuthoringDraft?.profileId === 'string'
            ? hydratedTempAuthoringDraft.profileId.trim()
            : '';
        if (tempProfileId.length > 0) {
            return tempProfileId;
        }
        if (tempSessionData?.selectedProfileId === null) {
            return null;
        }
        const draftProfileId = hydratedPersistedAuthoringDraft?.profileId;
        if (draftProfileId !== undefined) {
            return draftProfileId;
        }
        return null;
    }, [hydratedPersistedAuthoringDraft?.profileId, hydratedTempAuthoringDraft?.profileId, tempSessionData?.selectedProfileId]);
    const initialProfileAuthoringIntent = React.useMemo(() => {
        return resolveLaunchProfileAuthoringIntent({
            profileId: initialImplicitProfileId,
            profiles: launchProfiles,
            migration: providerSettingsForProfileIntent.migration,
        });
    }, [initialImplicitProfileId, launchProfiles, providerSettingsForProfileIntent.migration]);

    const emptyAutocompleteKinds = NEW_SESSION_COMPOSER_SUGGESTION_KINDS;

    // Read before the Machine is settled: the Agents that Machine offers decide the rest of the Preset.
    const placedProfileId = selectedRoleId || selectedCrewId ? null
        : (authoredProfileId === undefined ? initialProfileAuthoringIntent.profileId : authoredProfileId) ?? projectPresetId;
    const placedRow = placedProfileId ? profileMap.get(placedProfileId) : undefined;
    const placedProfile = placedRow && isProfileEnabled(placedRow, profileEnabledById)
        ? launchProfiles.find(row => row.id === placedProfileId) : undefined;
    const presetPlacement = React.useMemo<NewSessionPresetPlacement | null>(() => {
        const placement = placedProfile && isLaunchProfileV2(placedProfile) ? placedProfile.placement : undefined;
        if (!placement || typeof placement !== 'object' || !('fixed' in placement)) return null;
        const directory = resolveLaunchProfilePlacementDirectoryIntentV1(placement);
        return { target: placement.fixed, ...(directory?.kind === 'path' ? { directory: directory.path } : {}) };
    }, [placedProfile]);

    const effectiveMachineIdParam = React.useMemo(() => {
        if (hostBoundMachineId) return hostBoundMachineId;
        const normalizedMachineIdParam = normalizeOptionalParam(machineIdParam);
        const raw = typeof normalizedMachineIdParam === 'string' ? normalizedMachineIdParam.trim() : '';
        if (raw) return raw;
        const temp = typeof tempSessionData?.machineId === 'string' ? tempSessionData.machineId.trim() : '';
        if (temp) return temp;
        return null;
    }, [hostBoundMachineId, machineIdParam, tempSessionData?.machineId]);

    const targetRecentMachinePaths = React.useMemo(
        () => resolveNewSessionTargetRecentMachinePaths({
            targetServerId,
            accountSettingsServerId: accountSettingsScope?.serverId,
            recentMachinePaths,
        }),
        [accountSettingsScope?.serverId, recentMachinePaths, targetServerId],
    );
    const targetSessions = React.useCallback(
        () => resolveNewSessionTargetSessions({ targetServerId, draftScopeServerId: draftScope?.serverId, sessions: readPlacementSessions() }),
        [draftScope?.serverId, readPlacementSessions, targetServerId],
    );

    const persistedTargetMatches = !persistedDraft?.targetServerId
        || areServerProfileIdentifiersEquivalent(persistedDraft.targetServerId, targetServerId);
    const normalizedDirectoryKindParam = normalizeOptionalParam(directoryKindParam);
    const requestedDirectoryKind = normalizedDirectoryKindParam === 'managed' || normalizedDirectoryKindParam === 'path'
        ? normalizedDirectoryKindParam : null;
    const effectivePathParam = React.useMemo(() => {
        // A no-folder seed (new session here / fork from a no-folder session) carries no folder.
        if (requestedDirectoryKind === 'managed' || (requestedDirectoryKind !== 'path' && hydratedTempAuthoringDraft?.directoryKind === 'managed')) return null;
        const normalizedDirectoryParam = normalizeOptionalParam(directoryParam);
        const directory = readWorkspacePathSpellingV1(normalizedDirectoryParam);
        if (directory) return directory;

        const normalizedPathParam = normalizeOptionalParam(pathParam);
        const raw = readWorkspacePathSpellingV1(normalizedPathParam);
        if (raw) return raw;
        return readWorkspacePathSpellingV1(hydratedTempAuthoringDraft?.directory);
    }, [directoryParam, hydratedTempAuthoringDraft?.directory, hydratedTempAuthoringDraft?.directoryKind, pathParam, requestedDirectoryKind]);

    const effectiveWorktreeRouteMode = React.useMemo(() => {
        const normalizedWorktreeParam = normalizeOptionalParam(worktreeParam);
        const raw = typeof normalizedWorktreeParam === 'string' ? normalizedWorktreeParam.trim() : '';
        return raw || null;
    }, [worktreeParam]);

    const explicitMachineId = normalizeOptionalParam(machineIdParam)?.trim() ?? '';
    const routeSelectionOrigin = explicitMachineId
        ? MachinePoolSelectionOriginV1Schema.safeParse({
            kind: 'machine_pool',
            poolId: normalizeOptionalParam(machinePoolIdParam),
        })
        : null;
    const {
        projectFilesSource,
        executionTarget,
        managedMachineSelection,
        managedPlacementPreset,
        managedPlacementSource,
        machinePlacementLocked,
        placementForPersistence,
        setManagedMachineTarget,
        adoptManagedMachineTarget,
        cancelManagedMachineTarget,
        selectedMachineId,
        selectedMachine,
        selectedMachineDisplay,
        machineHomeDir: requesterMachineHomeDir,
        homeFolderNotChosen,
        ownIsolation,
        directoryPreflight,
        managedWake,
        selectedMachineSentenceName,
        agentCatalogMachineId,
        managedPresetCatalogControllerId,
        setSelectedMachineId,
        setSelectedMachineTarget,
        setTemporaryComputerTarget,
        selectedPath: chosenPath,
        rememberedPath,
        directoryKind: chosenDirectoryKind,
        authoredDirectoryIntent,
        directoryIntentFixed,
        setDirectoryIntent,
        setDraftSelectedPath,
        getRequestedPath,
        getBestPathForMachine,
    } = useNewSessionMachinePathState({
        presetPlacement,
        managedDefaults: managedSessionDefaults.read.context,
        isBot: Boolean((hydratedTempAuthoringDraft?.initialSessionFacts ?? hydratedPersistedAuthoringDraft?.initialSessionFacts)?.bot),
        serverId: targetServerId,
        persistedPlacementExplicit: persistedDraft?.placementExplicit,
        persistedManagedMachineSelection: persistedTargetMatches ? persistedDraft?.managedMachineSelection : null,
        requestedManagedMachineSelection: tempSessionData?.managedMachineSelection,
        persistedProjectFilesSource: readSessionPlacementProjectFilesV1(hydratedTempAuthoringDraft?.sessionPlacement).projectFilesSource
            ?? readSessionPlacementProjectFilesV1(hydratedPersistedAuthoringDraft?.sessionPlacement).projectFilesSource,
        persistedExecutionTarget: hydratedTempAuthoringDraft?.executionTarget ?? hydratedPersistedAuthoringDraft?.executionTarget ?? undefined,
        executionTargetRequestKey: hydratedTempAuthoringDraft?.executionTarget !== undefined || tempSessionData?.managedMachineSelection
            ? (typeof dataId === 'string' ? dataId : null)
            : null,
        routeSelectionOrigin: routeSelectionOrigin?.success ? routeSelectionOrigin.data : undefined,
        machines: readPlacementMachines,
        recentMachinePaths: targetRecentMachinePaths,
        sessions: targetSessions,
        machineIdParam: effectiveMachineIdParam,
        pathParam: effectivePathParam,
        directoryKindParam: requestedDirectoryKind,
        persistedMachineId: persistedDraft?.selectedMachineId ?? tempSessionData?.machineId,
        persistedPath: persistedTargetMatches ? hydratedPersistedAuthoringDraft?.directory ?? hydratedTempAuthoringDraft?.directory : undefined,
        initialDirectoryKind: hydratedTempAuthoringDraft?.directoryKind ?? hydratedPersistedAuthoringDraft?.directoryKind ?? null,
        fixedDirectoryIntent: input?.fixedDirectoryIntent,
        cacheScopeKey: capabilityServerId,
    });
    const machinePolicySummary = selectedMachine?.metadata?.organizationPolicySummaryV1;
    const machinePolicyLimits = machinePolicySummary?.status === 'managed' ? machinePolicySummary.limits : undefined;
    // A saved Machine preset is named in the composer, chosen or placed by a default: one record read, only then.
    const managedPresetId = (managedMachineSelection?.selection.kind === 'preset'
        ? managedMachineSelection.selection.id : managedPlacementPreset?.presetId) ?? null;
    const managedPlacementPresetRecord = useMachinePreset(targetServerId ?? '', managedPresetId ?? '');
    const modelMachineId = useModelCatalogMachineId(targetServerId ?? null, selectedMachineId, managedPresetId);
    const readsAccountModelCatalog = managedPresetId !== null && modelMachineId === null && !hostSpawnExecutor;
    const machines = useEnhancedSessionWizard ? readPlacementMachines() : EMPTY_PLACEMENT_MACHINES;
    const [managedMachineAcquisition, setManagedMachineAcquisition] = React.useState<ManagedMachineAcquisitionDraft | null>(
        () => !tempSessionData?.managedMachineSelection && persistedTargetMatches ? persistedDraft?.managedMachineAcquisition ?? null : null,
    );
    const managedMachineAcquisitionRef = React.useRef(managedMachineAcquisition);
    managedMachineAcquisitionRef.current = managedMachineAcquisition;
    const getManagedMachineAcquisition = React.useCallback(() => managedMachineAcquisitionRef.current, []);
    const [managedMachinePrewarm, setManagedMachinePrewarm] = React.useState<Readonly<{
        draft: ManagedMachineSelectionDraft; accountId: string;
    }> | null>(null);
    const [managedMachineSubmission, setManagedMachineSubmission] = React.useState<Readonly<{
        draft: ManagedMachineSelectionDraft; createOnly: boolean;
    }> | null>(null);
    React.useEffect(() => {
        if (!tempSessionData?.managedMachineSelection) return;
        const options = tempSessionData.managedMachineUseOptions;
        setManagedMachinePrewarm(options?.prewarmAccountId
            ? { draft: tempSessionData.managedMachineSelection, accountId: options.prewarmAccountId } : null);
        setManagedMachineSubmission(options?.send === true || options?.create === true
            ? { draft: tempSessionData.managedMachineSelection, createOnly: options.create === true } : null);
        managedDraftTouchedRef.current = true;
        setManagedMachineAcquisition(null);
    }, [dataId, tempSessionData?.managedMachineSelection, tempSessionData?.managedMachineUseOptions]);
    React.useEffect(() => {
        const recovered = persistedDraft?.managedMachineAcquisition;
        if (!managedDraftTouchedRef.current && persistedTargetMatches && recovered && managedMachineSelection
            && stableJsonStringify(recovered.selection) === stableJsonStringify(managedMachineSelection.selection)) {
            setManagedMachineAcquisition(recovered);
        }
    }, [persistedDraft?.managedMachineAcquisition, persistedTargetMatches, managedMachineSelection]);
    React.useEffect(() => {
        if (managedMachineSelection === null) setManagedMachineAcquisition(null);
    }, [managedMachineSelection]);
    // Text edits are committed by Composer. Preserve the saved continuation until it can be
    // restored on its Home or the author commits a replacement placement.
    const restoringManagedDraft = !managedDraftTouchedRef.current && !tempSessionData?.managedMachineSelection
        && Boolean(persistedDraft?.managedMachineAcquisition)
        && (!persistedTargetMatches || (!managedMachineAcquisition && (managedMachineSelection !== null
            || !placementForPersistence.placementExplicit)));
    const selectionOrigin = React.useMemo(() => readDestinationPoolOrigin(executionTarget, managedMachineSelection),
        [executionTarget, managedMachineSelection]);
    const destinationHomeGroups = React.useMemo(() => destinationServerIds.map(serverId => ({
        serverId, serverName: resolveHomeDisplayLabel(getServerProfileById(serverId), serverId),
        machines: EMPTY_PLACEMENT_MACHINES, loading: false, signedOut: false,
    })), [destinationServerIds, activeServerSource.serverProfilesSignature]);
    const poolLabelGroups = React.useMemo(() => selectionOrigin
        ? destinationHomeGroups.filter(group => areServerProfileIdentifiersEquivalent(group.serverId, targetServerId)) : [],
    [destinationHomeGroups, selectionOrigin, targetServerId]);
    const machinePoolGroups = useMachinePoolGroups(useEnhancedSessionWizard ? serverScopedMachineGroups : poolLabelGroups);
    // The Agent catalog is a machine's open plugin projection. For a machine
    // target that is the selected machine; for a Temporary computer, which has
    // no machine of its own, it is the creator's focused machine, so an
    // externally installed Agent can be chosen for it at all. Consumers that
    // need a real execution machine keep their own `selectedMachineId` guard.
    const daemonMergedProjection = useDaemonMergedProjectionInputs({
        sections: NEW_SESSION_PROJECTION_SECTIONS,
        machineId: agentCatalogMachineId,
        serverId: targetServerId,
        enabled: backgroundDetailsReady && Boolean(agentCatalogMachineId),
        // An embedded composer serves the cached projection until the person reaches for it.
        load: backgroundDetailsDemanded,
    });
    // New Session currentness gate: inputs retained while the selected
    // machine's projection is loading/errored/unsupported are inert metadata.
    // Everything projected here for Agent selection — catalog entries, model
    // and permission state, preferred target restoration, and the spawn
    // target — derives only from an authoritative `ready` projection, so a
    // same-machine generation advance can never keep displaying, restoring,
    // or launching a previous generation's external Agent. Bundled discovery
    // falls back only until a current projection establishes the admitted set.
    // Account credential choice below uses retained declarations independently
    // of execution admission.
    const projectionCurrent = daemonMergedProjection.phase === 'ready';
    const currentProjectionInputs = projectionCurrent ? daemonMergedProjection.inputs : null;
    // New Session draft records have no generation field. Revalidate them
    // only against the exact current machine/account projection; retained
    // inputs during a target/account transition are intentionally inert.
    const composerAttachmentEntriesById = currentProjectionInputs?.pluginUiProjection.composerAttachmentsById
        ?? EMPTY_PLUGIN_UI_PROJECTION.composerAttachmentsById;
    const enabledAgentIds = useEnabledAgentIds();
    const { snapshot: acpCatalog } = useAcpCatalog(temporaryComputerTargetScope);
    const acpCatalogReady = acpCatalog?.catalog.status === 'ready' && !acpCatalog.stale;
    const resolvedBackendEntries = React.useMemo(() => {
        return getResolvedBackendCatalogEntries({
            enabledAgentIds,
            acpCatalogSnapshot: acpCatalog?.catalog,
            backendEnabledByTargetKey,
            collapseConfiguredBackendProviderSentinels: true,
            mergedProviderProjectionById: currentProjectionInputs?.mergedProviderProjectionById ?? null,
            mergedBackendProjectionById: currentProjectionInputs?.mergedBackendProjectionById ?? null,
            discoveredBackendIds: currentProjectionInputs?.discoveredBackendIds,
        });
    }, [
        currentProjectionInputs?.discoveredBackendIds,
        currentProjectionInputs?.mergedBackendProjectionById,
        currentProjectionInputs?.mergedProviderProjectionById,
        enabledAgentIds,
        acpCatalog,
        backendEnabledByTargetKey,
    ]);
    const resolvedBackendTargets = React.useMemo(
        () => resolvedBackendEntries.map((entry) => entry.backendTarget),
        [resolvedBackendEntries],
    );
    const authoredSelectedProfileId = React.useMemo(() => {
        if (selectedRoleId || selectedCrewId) return null;
        const candidate = authoredProfileId === undefined ? initialProfileAuthoringIntent.profileId : authoredProfileId;
        if (!candidate || !acpCatalogReady || !projectionCurrent) return candidate;
        const profile = profileMap.get(candidate);
        // Only a current, complete Profile catalog can establish that a draft's selection is missing.
        if (!profile) return profileCatalogCurrent ? null : candidate;
        return isProfileEnabled(profile, profileEnabledById)
            && resolvedBackendEntries.some((entry) => isProfileCompatibleWithResolvedBackendEntry(profile, entry))
            ? candidate
            : null;
    }, [acpCatalogReady, authoredProfileId, initialProfileAuthoringIntent.profileId, profileEnabledById,
        profileCatalogCurrent, profileMap, projectionCurrent, resolvedBackendEntries, selectedCrewId, selectedRoleId]);
    const selectedProfileId = authoredSelectedProfileId ?? projectPresetId;
    const preset = React.useMemo(() => {
        if (!selectedProfileId) return undefined;
        const profile = readBuiltInSessionPreset(selectedProfileId) ?? launchProfiles.find(row => row.id === selectedProfileId);
        if (profile) return projectSessionStartPresetV1(profile);
        const retained = selectedProfileId === initialProfileAuthoringIntent.profileId ? initialProfileAuthoringIntent : null;
        const preferredAgentTargetKey = readBackendTargetKeyV2(retained?.preferredAgentTargetKey) ?? undefined;
        return {
            id: selectedProfileId,
            preferredAgentTargetKey,
            preferredModelSelection: retained?.modelSelection ?? undefined,
        };
    }, [initialProfileAuthoringIntent, launchProfiles, selectedProfileId]);
    const presetStartsAs = preset && 'startsAs' in preset ? preset.startsAs : undefined;
    const previewCrewId = selectedCrewId ?? (presetStartsAs?.kind === 'crew' ? presetStartsAs.crewId : null);
    const readCrewPreview = previewCrewId !== null && newSessionRouteIsFocused && newSessionLayoutPresented;
    const crewActions = useScopedCrewActions(readCrewPreview ? targetServerId : null, readCrewPreview);
    const crewPreview = useCrewDetail(crewActions.api, previewCrewId, readCrewPreview && crewActions.ready);
    const previewCrew = crewPreview.result?.ok ? crewPreview.result.value.crew : null;
    const leadSetup = previewCrew?.lead?.setup;
    const rowPresetId = leadSetup?.kind === 'preset' ? leadSetup.presetId : null;
    const rowPreset = rowPresetId ? readBuiltInSessionPreset(rowPresetId) ?? launchProfiles.find(row => row.id === rowPresetId) : undefined;
    const eligibleRowPreset = rowPreset && isCrewRowPresetEligibleV1(rowPreset, previewCrew?.lead?.roleId) ? rowPreset : undefined;
    const crewLeadSetup = leadSetup?.kind === 'custom' ? leadSetup.setup : eligibleRowPreset;
    const startRoleId = selectedRoleId ?? previewCrew?.lead?.roleId ?? (presetStartsAs?.kind === 'role' ? presetStartsAs.roleId : null);
    const startRole = useRoleCatalogEntryValue(startRoleId, targetServerId, startRoleId !== null)?.role;
    const toStartRouting = React.useCallback((backendTarget: PersistedBackendTargetRefV2): SessionStartRoutingV1 | undefined => {
        const target = resolveAgentExecutionTargetForBackendTarget({ backendTarget, daemonMergedProjectionInputs: currentProjectionInputs });
        return target ? { target, key: resolveBackendTargetKeyV2(target) } : undefined;
    }, [currentProjectionInputs]);
    const routingByKey = React.useMemo(() => {
        if (!preset && !startRole && !crewLeadSetup) return null;
        const routes = new Map<string, SessionStartRoutingV1>();
        for (const entry of resolvedBackendEntries) {
            const route = toStartRouting(entry.backendTarget);
            if (route) {
                routes.set(route.key, route);
                routes.set(entry.backendTargetKey, route);
            }
        }
        return routes;
    }, [crewLeadSetup, preset, resolvedBackendEntries, startRole, toStartRouting]);
    const previewSessionStart = React.useCallback(({ accountTarget, authoredTarget }: Readonly<{
        accountTarget: PersistedBackendTargetRefV2;
        authoredTarget: PersistedBackendTargetRefV2 | null;
    }>) => routingByKey ? resolveSessionStartV1({
        composer: { directory: authoredDirectoryIntent ?? undefined, target: authoredTarget ? toStartRouting(authoredTarget) : undefined },
        preset,
        row: crewLeadSetup,
        role: startRole ? { ok: true, selection: startRole } : undefined,
        managed: managedSessionDefaults.read.context,
        account: { target: toStartRouting(accountTarget) },
        routingFor: key => routingByKey.get(readBackendTargetKeyV2(key) ?? key),
    }) : null, [authoredDirectoryIntent, crewLeadSetup, managedSessionDefaults.read.context, preset, routingByKey, startRole, toStartRouting]);
    const [isCreatingLocally, setIsCreating] = React.useState(false);
    const [temporaryComputerLaunchActive, setTemporaryComputerLaunchActive] = React.useState(false);
    const actionOperationReconciliationCallbacksRef = React.useRef<Readonly<{
        disableDraftPersistence: () => void;
        resetLaunchRequestId: (requestId: null) => void;
        onOperationFailure: (operation: ActionOperationSnapshotV1) => void;
    }>>({
        disableDraftPersistence: () => {},
        resetLaunchRequestId: () => {},
        onOperationFailure: () => {},
    });
    const disableDraftPersistenceForActionOperation = React.useCallback(() => {
        actionOperationReconciliationCallbacksRef.current.disableDraftPersistence();
    }, []);
    const resetLaunchRequestIdForActionOperation = React.useCallback((requestId: null) => {
        actionOperationReconciliationCallbacksRef.current.resetLaunchRequestId(requestId);
    }, []);
    const presentActionOperationFailureForNewSession = React.useCallback((operation: ActionOperationSnapshotV1) => {
        actionOperationReconciliationCallbacksRef.current.onOperationFailure(operation);
    }, []);
    const recoveryProvided = useNewSessionLaunchRecoveryProvided();
    const { isCreatingFromOperation, launchApproval } = useNewSessionActionOperationReconciliation({
        draftId,
        requestId: launchUserAttemptId,
        managedMachineAcquisition,
        draftScope,
        localCreationInFlight: isCreatingLocally,
        disableDraftPersistence: disableDraftPersistenceForActionOperation,
        resetLaunchRequestId: resetLaunchRequestIdForActionOperation,
        onOperationFailure: presentActionOperationFailureForNewSession,
        isPresented: () => newSessionRouteIsFocused && newSessionLayoutPresented && hostDemanded,
        ...(recoveryProvided ? { recoveryRole: 'surface' } : {}),
        router,
    });
    const isCreating = isCreatingLocally || isCreatingFromOperation;
    // The getting-started owner's "this Home has a machine" fact (unknown stays `null`): the composer's
    // machine and folder chips and status line read it to ask where to run before any machine exists (58d AF1).
    const hasMachine = useHasMachineForGettingStartedGuidance();
    const modelSurfacePresented = newSessionRouteIsFocused && newSessionLayoutPresented && hostDemanded;
    const modelPickerDemanded = modelSurfacePresented && (agentInventoryDemanded || (useEnhancedSessionWizard && wizardModelPickerOpen));
    const {
        backendTarget,
        authoredBackendTarget,
        isDeviceDefault: agentIsDeviceDefault,
        awaitsDefaultAgent,
        previewStart,
        setBackendTarget,
        selectedCatalogAgentId: staticAgentId,
        selectedRuntimeCarrierAgentId,
        selectedUiAgentType,
        machineAgents,
    } = useNewSessionBackendTargetState({
        entries: resolvedBackendEntries,
        configuredCatalogReady: acpCatalogReady,
        managedBackendTarget: managedSessionDefaults.read.status === 'ready'
            ? managedSessionDefaults.read.defaults.agentTarget.value : null,
        isSending: isCreating || temporaryComputerLaunchActive,
        routeBackendTarget,
        persistedBackendTarget: hydratedPersistedBackendTarget,
        tempBackendTarget: routeBackendTarget
            ?? hydratedTempBackendTarget
            ?? tempSessionData?.backendTarget
            ?? null,
        previewStart: previewSessionStart,
        tempAgentType: agentTypeParam,
        projectionPhase: daemonMergedProjection.phase,
        machineTarget: { machineId: selectedMachineId, serverId: capabilityServerId, load: backgroundDetailsDemanded,
            inventoryDemanded: agentInventoryDemanded, machinesUnknown: hasMachine === null },
    });
    const selectedBackendTargetKey = React.useMemo(() => resolveBackendTargetKeyV2(backendTarget), [backendTarget]);
    // What the chosen Preset, or the lead of the chosen Crew (`row`), starts with.
    const startsWithSetup = (source: string | undefined) => source === 'preset' || source === 'row';
    const inheritedPermissionMode = previewStart?.ok && startsWithSetup(previewStart.provenance.permission)
        ? previewStart.fields.permissionMode : undefined;
    const inheritedApprovalProfileId = approvalProfileId === undefined && previewStart?.ok && startsWithSetup(previewStart.provenance.approval)
        ? previewStart.fields.approvalProfileId : undefined;
    const approvalProfiles = useApprovalProfiles(inheritedApprovalProfileId !== undefined ? inheritedApprovalProfileId
        : managedSessionDefaults.read.status === 'ready' ? managedSessionDefaults.read.defaults.approvalProfileId.value : approvalProfileId,
    targetServerId, { demand: false, machineId: selectedMachineId });
    const approvalProfileMachineDefault = React.useMemo(() => resolveApprovalProfileMachineDefault(approvalProfiles, selectedMachineId),
        [approvalProfiles.displayProfiles, approvalProfiles.machineApprovalProfiles, selectedMachineId]); // eslint-disable-line react-hooks/exhaustive-deps
    const creationDefaultsContext = React.useMemo(() => buildManagedSessionDefaultsContext({
        context: managedSessionDefaults.read.context,
        creationMachineApprovalProfileId: selectedMachineId ? approvalProfiles.machineApprovalProfiles[selectedMachineId] : undefined,
    }), [managedSessionDefaults.read.context, selectedMachineId, approvalProfiles.machineApprovalProfiles]);
    const approvalProfileDecision = React.useMemo(() => resolveManagedSessionDefaults({
        ...creationDefaultsContext,
        agentTargetKey: selectedBackendTargetKey,
        explicitChoices: inheritedApprovalProfileId !== undefined ? { approvalProfileId: inheritedApprovalProfileId } : explicitApprovalProfileChoice,
    }).approvalProfileId, [creationDefaultsContext, selectedBackendTargetKey, explicitApprovalProfileChoice, inheritedApprovalProfileId]);
    const teamCredentialCatalog = useHomeTeamCredentialModelCatalog({
        serverId: targetServerId,
        machineId: selectedMachineId,
        managedPresetCatalogControllerId,
        declarationProjection: (selectedMachineId ?? managedPresetCatalogControllerId) === agentCatalogMachineId
            ? currentProjectionInputs?.pluginProjectionV2 ?? undefined : undefined,
        loadMachineDeclarations: backgroundDetailsDemanded,
        enabled: backgroundDetailsReady && credentialResourcesEnabled,
        agentTargetKey: selectedBackendTargetKey,
    });
    const teamCredentialPresentation = React.useMemo(() => targetServerId ? {
        serverId: targetServerId,
        sources: teamCredentialCatalog.resources.flatMap(resource => {
            const teamName = teamCredentialCatalog.teamNameById[resource.teamId];
            return teamName ? [{ teamId: resource.teamId, resourceId: resource.id,
                teamName, accountName: teamCredentialCatalog.displayNames[resource.id] ?? t('common.unavailable') }] : [];
        }),
    } : undefined, [targetServerId, teamCredentialCatalog.displayNames, teamCredentialCatalog.resources, teamCredentialCatalog.teamNameById]);
    const selectedAgentScopedPluginSettings = useAgentScopedPluginSettingsSnapshot({
        agentId: selectedRuntimeCarrierAgentId,
        projectionInputs: currentProjectionInputs,
        serverId: targetServerId,
        machineId: selectedMachineId,
        accountLifetime,
        enabled: backgroundDetailsReady && projectionCurrent,
    });
    const selectedAgentPluginSettings = selectedAgentScopedPluginSettings.snapshot;
    // Explicit embedding values are accepted only when this screen has an
    // identified selected Agent. Never let an unqualified snapshot become a
    // global availability input for every catalog Agent.
    const selectedPluginSettingsAgentId = selectedRuntimeCarrierAgentId ?? staticAgentId;
    const effectiveAgentPluginSettings = selectedAgentPluginSettings
        ?? (selectedPluginSettingsAgentId ? input?.pluginSettings ?? null : null);
    const effectiveAgentPluginSettingsReadiness = selectedAgentScopedPluginSettings.readiness;
    const operationalBackendTarget = React.useMemo(() => resolveNewSessionOperationalBackendTarget({
        backendTarget,
        runtimeCarrierAgentId: selectedRuntimeCarrierAgentId,
    }), [backendTarget, selectedRuntimeCarrierAgentId]);
    const canonicalAgentTarget = React.useMemo(() => resolveAgentExecutionTargetForBackendTarget({
        backendTarget: operationalBackendTarget,
        daemonMergedProjectionInputs: currentProjectionInputs,
    }), [currentProjectionInputs, operationalBackendTarget]);
    const selectedAgentMcpContext = React.useMemo(() => {
        if (!canonicalAgentTarget) return null;
        const projected = Object.values(currentProjectionInputs?.pluginProjectionV2?.agentsById ?? {}).find(agent =>
            agent.identity?.pluginId === canonicalAgentTarget.identity.pluginId
            && agent.identity.localId === canonicalAgentTarget.identity.localId);
        if (projected) return { agentId: projected.id,
            agentAcceptsUserMcp: agentReceivesUserMcpServersV1(projected.capabilities?.tools?.delivery) };
        const bundledAgentId = resolveBundledAgentIdFromContributionIdentity(canonicalAgentTarget.identity);
        const core = bundledAgentId ? getAgentCore(bundledAgentId) : null;
        return core ? { agentId: core.id, agentAcceptsUserMcp: agentReceivesUserMcpServersV1(core.tools.delivery) } : null;
    }, [canonicalAgentTarget, currentProjectionInputs?.pluginProjectionV2]);
    const selectedAgentProviderOwnedEnvironmentKeys = React.useMemo(() => {
        if (!canonicalAgentTarget) return Object.freeze([]) as readonly string[];
        const keys = new Set<string>();
        const bundledAgentId = resolveBundledAgentIdFromContributionIdentity(canonicalAgentTarget.identity);
        const core = bundledAgentId ? getAgentCore(bundledAgentId) : null;
        if (core) {
            for (const key of core.providerOwnedEnvironmentKeys ?? []) keys.add(key);
        }
        for (const projected of Object.values(currentProjectionInputs?.pluginProjectionV2?.agentsById ?? {})) {
            if (
                !projected.identity
                || projected.identity.pluginId !== canonicalAgentTarget.identity.pluginId
                || projected.identity.localId !== canonicalAgentTarget.identity.localId
            ) continue;
            for (const key of projected.providerOwnedEnvironmentKeys) keys.add(key);
        }
        return Object.freeze([...keys]);
    }, [canonicalAgentTarget, currentProjectionInputs?.pluginProjectionV2]);

    const canChooseCloud = !directoryIntentFixed && executionTarget?.kind !== 'temporary_computer';
    const selectedBackendEntry = React.useMemo(() => {
        return resolvedBackendEntries.find((entry) => entry.backendTargetKey === selectedBackendTargetKey) ?? null;
    }, [resolvedBackendEntries, selectedBackendTargetKey]);
    const offersCloudPlacement = React.useCallback((entry: ResolvedBackendCatalogEntry) =>
        canChooseCloud && entry.agentCatalogEntry.cloudSession === true, [canChooseCloud]);
    const agentOptionState = backendNewSessionOptionStateByTargetKey[selectedBackendTargetKey] ?? null;
    const cloudOffered = selectedBackendEntry !== null && offersCloudPlacement(selectedBackendEntry);
    const cloudBehavior = cloudOffered && selectedBackendEntry
        ? resolveAgentUiBehavior(selectedBackendEntry.agentId, selectedMachineId, temporaryComputerTargetScope) : null;
    const cloudUi = cloudBehavior?.cloud;
    const cloudResumeById = cloudUi?.cloudResumeById === true;
    const translateCloud = React.useMemo(() => translateAgentCloudLabel(cloudBehavior), [cloudBehavior]);
    // A host-bound start gets its accounts from its host.
    const sourceSessionAccounts = useSourceSessionAccounts({
        sourceContext: hostBoundMachineId === null ? sourceContextState.sourceContext : null, scope: draftScope,
        optionState: backendNewSessionOptionStateByTargetKey, setOptionState: setBackendNewSessionOptionStateByTargetKey,
    });
    const hydratedCloudSelection = React.useMemo(() => hydratedTempBackendTarget
        && resolveBackendTargetKeyV2(hydratedTempBackendTarget) === selectedBackendTargetKey
        ? readAgentSessionCloudLaunchV1({
            providerEnvironment: hydratedTempAuthoringDraft?.providerEnvironment,
            providerSessionResume: cloudResumeById ? hydratedTempAuthoringDraft?.providerSessionResume : undefined,
        })
        : undefined, [cloudResumeById, hydratedTempAuthoringDraft?.providerEnvironment, hydratedTempAuthoringDraft?.providerSessionResume,
        hydratedTempBackendTarget, selectedBackendTargetKey]);
    const cloudSelected = Boolean(cloudOffered && (agentOptionState?.cloudSelected === true
        || (agentOptionState?.cloudSelected === undefined && hydratedCloudSelection !== undefined)));
    const cloudModelsOffered = selectedBackendEntry?.agentCatalogEntry.capabilities?.cloudModels === true;
    const homeCloudPlacementEligible = canChooseCloud && selectsHomeCloudPlacement({
        agentTarget: canonicalAgentTarget ?? undefined, selectedMachineId: null, managedMachineSelection, hostBoundMachineId,
    });
    const homeCloudStorageAllowed = useFeatureEnabled(homeCloudPlacementEligible ? 'encryption.plaintextStorage' : null,
        { scopeKind: 'spawn', serverId: targetServerId });
    const homeOffersCloud = homeCloudPlacementEligible && homeCloudStorageAllowed && !selectedMachineId;
    const cloudModes = homeOffersCloud || selectedBackendEntry?.agentCatalogEntry.projectionGeneration != null
        ? selectedBackendEntry?.agentCatalogEntry.capabilities?.cloudModes : undefined;
    const cloudModelDescriptor = React.useMemo(() => cloudSelected && cloudModelsOffered && canonicalAgentTarget
        ? buildCloudAgentInventoryDescriptorV1(canonicalAgentTarget.identity)
        : null, [canonicalAgentTarget, cloudSelected, cloudModelsOffered]);
    const automationAvailability = resolveAutomationAuthoringAvailability({
        automationsEnabled: automationsSupport?.enabled === true,
        cloudSelected,
    });
    const automationFeatureEnabled = automationAvailability === 'available';
    const supportsDefaultCloudEnvironment = cloudUi?.environment.supportsDefault === true;
    const cloudDefaultUsesGitHub = supportsDefaultCloudEnvironment && cloudUi?.environment.defaultRepository === 'github';
    const cloudDefaultOriginPolicy = cloudUi?.environment.defaultRepositoryOrigin;
    const cloudEnvironmentOptions = cloudUi?.environment.options;
    const cloudSelection = React.useMemo<AgentSessionCloudLaunchV1 | undefined>(() => {
        if (agentOptionState?.providerSessionResume === undefined && agentOptionState?.providerEnvironment === undefined) {
            return hydratedCloudSelection ?? (supportsDefaultCloudEnvironment ? { kind: 'environment' } : undefined);
        }
        const resume = cloudResumeById ? AgentSessionProviderResumeV1Schema.safeParse(agentOptionState.providerSessionResume) : undefined;
        const environment = AgentSessionProviderEnvironmentV1Schema.safeParse(agentOptionState.providerEnvironment);
        return readAgentSessionCloudLaunchV1({
            providerSessionResume: resume?.success ? resume.data : undefined,
            providerEnvironment: environment.success ? environment.data : undefined,
        });
    }, [agentOptionState?.providerSessionResume, agentOptionState?.providerEnvironment, cloudResumeById, hydratedCloudSelection, supportsDefaultCloudEnvironment]);
    const authoredCloudEnvironmentSelection = cloudSelection?.kind === 'environment' ? cloudSelection.selection : undefined;
    const cloudEnvironmentId = authoredCloudEnvironmentSelection && typeof authoredCloudEnvironmentSelection === 'object'
        && 'savedEnvironmentId' in authoredCloudEnvironmentSelection && typeof authoredCloudEnvironmentSelection.savedEnvironmentId === 'string'
        ? authoredCloudEnvironmentSelection.savedEnvironmentId : '';
    const objectSelection = cloudUi?.environment.selection;
    const environmentObject = objectSelection?.kind === 'object'
        && authoredCloudEnvironmentSelection && typeof authoredCloudEnvironmentSelection === 'object'
        && objectSelection.key in authoredCloudEnvironmentSelection
        ? (authoredCloudEnvironmentSelection as Record<string, unknown>)[objectSelection.key] : undefined;
    const cloudEnvironmentFields = React.useMemo(() => environmentObject && typeof environmentObject === 'object' && !Array.isArray(environmentObject)
        ? Object.fromEntries(Object.entries(environmentObject).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
        : undefined, [environmentObject]);
    const setCloudModeForTarget = React.useCallback((targetKey: string, selected: boolean) => {
        setBackendNewSessionOptionStateByTargetKey(previous => previous[targetKey]?.cloudSelected === selected ? previous : ({
            ...previous,
            [targetKey]: { ...previous[targetKey], cloudSelected: selected },
        }));
    }, [setBackendNewSessionOptionStateByTargetKey]);
    const selectCloudMode = React.useCallback((selected: boolean) => {
        setCloudModeForTarget(selectedBackendTargetKey, selected);
    }, [selectedBackendTargetKey, setCloudModeForTarget]);
    const setCloudSelection = React.useCallback((launch: AgentSessionCloudLaunchV1 | null) => {
        setBackendNewSessionOptionStateByTargetKey(previous => ({
            ...previous,
            [selectedBackendTargetKey]: {
                ...previous[selectedBackendTargetKey],
                providerEnvironment: launch?.kind === 'environment'
                    ? launch.selection === undefined ? {} : { selection: launch.selection }
                    : null,
                providerSessionResume: launch?.kind === 'resume'
                    ? { kind: 'provider_session.v1', source: 'cloud', providerSessionId: launch.providerSessionId }
                    : null,
            },
        }));
    }, [selectedBackendTargetKey, setBackendNewSessionOptionStateByTargetKey]);
    const setDeclaredCloudSelection = React.useCallback((selection: Record<string, string | Record<string, string>> | undefined) => {
        setCloudSelection(selection !== undefined || supportsDefaultCloudEnvironment
            ? { kind: 'environment', selection } : null);
    }, [setCloudSelection, supportsDefaultCloudEnvironment]);
    // CG-007 resumes the exact vendor thread with its existing environment.
    const cloudResumeSessionId = cloudSelected && cloudSelection?.kind === 'resume' ? cloudSelection.providerSessionId : '';
    const composerResumeSessionId = cloudSelected ? cloudResumeSessionId : resumeSessionId;
    const setCloudResumeSessionId = React.useCallback((next: React.SetStateAction<string>) => {
        const value = typeof next === 'function' ? next(cloudResumeSessionId) : next;
        const parsed = AgentSessionProviderResumeV1Schema.safeParse({
            kind: 'provider_session.v1', source: 'cloud', providerSessionId: value,
        });
        if (parsed.success) setCloudSelection({ kind: 'resume', providerSessionId: parsed.data.providerSessionId });
        else setDeclaredCloudSelection(undefined);
    }, [cloudResumeSessionId, setDeclaredCloudSelection, setCloudSelection]);
    const cloudUsesCheckout = cloudSelected && cloudDefaultUsesGitHub
        && cloudSelection?.kind === 'environment' && cloudSelection.selection === undefined;
    const cloudUsesManagedDirectory = cloudSelected && !cloudUsesCheckout;
    const homeCloudPurpose = homeOffersCloud && cloudUsesManagedDirectory && !executionTarget
        ? readCloudCredential(cloudUi)?.purpose.purpose : undefined;
    // A computer starts some clouds with the vendor program's own sign-in; the others need an account wherever they start from.
    const cloudAccountPurpose = homeCloudPurpose
        ?? (cloudSelected && cloudUi?.readiness.kind === 'credential' ? cloudUi.readiness.purpose.purpose : undefined);
    // Models remembered for an Agent on a Machine belong to its Machine catalog.
    const rememberEngineSelections = rememberLastEngineSelections && homeCloudPurpose === undefined;
    // The admitted entries already answer this unless they leave out retained declarations.
    const admittedEntriesHoldDeclarations = currentProjectionInputs === daemonMergedProjection.inputs;
    const connectedServicesAgent = React.useMemo(() => admittedEntriesHoldDeclarations
        ? resolvedBackendEntries.find((entry) => entry.backendTargetKey === selectedBackendTargetKey)?.agentCatalogEntry ?? null
        : resolveNewSessionConnectedServicesAgent({
            projection: daemonMergedProjection,
            selectedBackendTargetKey,
            catalog: { enabledAgentIds, acpCatalogSnapshot: acpCatalog?.catalog,
                backendEnabledByTargetKey,
                collapseConfiguredBackendProviderSentinels: true },
        }), [admittedEntriesHoldDeclarations, resolvedBackendEntries, daemonMergedProjection.inputs, selectedBackendTargetKey,
        enabledAgentIds, acpCatalog?.catalog, backendEnabledByTargetKey]);
    const rememberedEngineSelection = React.useMemo(() => readRememberedEngineSelection({
        enabled: rememberEngineSelections,
        selectionsByScope: lastEngineSelectionsByScope,
        serverId: capabilityServerId,
        backendTarget: selectedBackendEntry?.backendTarget ?? backendTarget,
    }), [
        backendTarget,
        capabilityServerId,
        lastEngineSelectionsByScope,
        rememberEngineSelections,
        selectedBackendEntry?.backendTarget,
    ]);
    const agentPolicyType = staticAgentId ?? selectedUiAgentType;
    const agentLabel = selectedBackendEntry?.title ?? formatAgentLikeIdForDisplay(selectedUiAgentType);

    const inheritsPresetDirectory = !cloudSelected && !authoredDirectoryIntent && previewStart?.ok === true
        && previewStart.fields.directory?.kind === 'managed';
    // The folder this composer starts in. Everything below reads these two; only the saved draft keeps what was chosen
    // before the Preset took the folder away.
    const directoryKind = inheritsPresetDirectory ? 'managed' : chosenDirectoryKind;
    const selectedPath = directoryKind === 'managed' ? '' : chosenPath;
    const launchDirectoryKind = cloudSelected ? cloudUsesCheckout ? 'path' : 'managed' : directoryKind;
    const setSelectedProfileId = React.useCallback<React.Dispatch<React.SetStateAction<string | null>>>((next) => {
        setStartAsEdit({ key: approvalProfileDraftKey, choice: undefined });
        setAuthoredProfileId(typeof next === 'function' ? next(selectedProfileId) : next);
    }, [approvalProfileDraftKey, selectedProfileId]);
    const managedProjectRead = managedSessionDefaults.projectRead.data;
    const startAsProjectPresetId = launchProjectContext && managedProjectRead
        ? resolveManagedSessionDefaults({ ...managedProjectRead.context, agentTargetKey: '' }).startAsPresetId.value ?? null : null;
    const lockedStartAsPreset = useLockedPresetReference(accountSettingsScope,
        Boolean(startAsProjectPresetId && hasCompleteData && !profileMap.has(startAsProjectPresetId)));
    const startAsProject = React.useMemo(() => {
        if (!launchProjectContext || !managedProjectRead) return null;
        const presetId = startAsProjectPresetId;
        return {
            name: managedProjectRead.source?.name ?? null,
            presetId,
            // A winner outside the requester's catalog stays selected, so Send returns its typed refusal.
            unlistedPreset: !presetId || profileMap.has(presetId) ? undefined
                : lockedStartAsPreset ? { label: lockedStartAsPreset.title, hint: lockedStartAsPreset.hint, unavailable: true }
                : hasCompleteData ? { label: t('projects.sessionDefaults.notShared'), unavailable: true }
                    : profileCatalogStatus === 'loading' ? { label: t('common.loading'), unavailable: false }
                        : { label: t('projects.sessionDefaults.referenceUnavailable'), unavailable: true },
            crewIds: managedProjectRead.crewAttachments?.map(attachment => attachment.ref.artifactId) ?? [],
        };
    }, [hasCompleteData, lockedStartAsPreset, managedProjectRead, profileCatalogStatus, profileMap, launchProjectContext, startAsProjectPresetId]);
    const startAsLabel = selectedCrewId ? previewCrew?.name ?? t('crews.crew')
        : selectedRoleName ?? (!selectedProfileId ? BUILT_IN_SESSION_PRESETS[DEFAULT_SESSION_PRESET_ID].name
            : authoredSelectedProfileId === null ? startAsProject?.unlistedPreset?.label : undefined);
    const chosenCrew = selectedCrewId ? previewCrew : null;
    const selectedCrewMark = React.useMemo(() => chosenCrew
        ? (size: number) => <SelectedCrewMark crew={chosenCrew} serverId={targetServerId ?? null} presets={launchProfiles} size={size} /> : null,
    [chosenCrew, launchProfiles, targetServerId]);
    const crewSelection = React.useMemo(() => ({ value: selectedCrewId, onChange: selectCrew,
        keepRunningAsBot: keepRunningAsBot === true, onKeepRunningAsBotChange: setKeepRunningAsBot,
        selectedCrew: chosenCrew,
        selectedCrewMark,
        selectedCrewFailed: crewPreview.result?.ok === false,
        retrySelectedCrew: crewPreview.retry,
        project: startAsProject,
    }), [crewPreview.result, crewPreview.retry, keepRunningAsBot, chosenCrew, selectCrew, selectedCrewId, selectedCrewMark, setKeepRunningAsBot, startAsProject]);

    useRouteBackendTargetSelectionSync({
        routeBackendTarget,
        resolvedBackendEntries,
        selectedBackendTargetKey,
        setBackendTarget,
    });

    const collaborationAvailability = useSessionCollaborationAvailabilityState(targetServerId ?? '');
    // Read once by the placement owner's initial state.
    const sectionEntryId = normalizeOptionalParam(sectionIdParam)?.trim() || null;
    const sectionEntryPlacement = sectionEntryId ? { folderId: sectionEntryId, tagIds: [] } : null;
    const organizationPlacementState = useNewSessionOrganizationPlacement({
        serverId: targetServerId,
        executionTarget: executionTarget?.kind === 'machine' ? executionTarget.target : null,
        directory: selectedPath,
        directoryKind,
        // "New session here" names its Section as entry context; a stored draft's own placement wins.
        initialPlacement: persistedDraft?.organizationPlacement ?? sectionEntryPlacement,
        initialSpaceMembership: persistedDraft?.spaceMembership,
        startInActiveSpace: input?.draftOrigin === 'ordinary',
        initialPlacementServerId: persistedDraft?.targetServerId,
        initialPlacementScope: draftScope,
    });
    const {
        modelMode,
        modelSelection,
        modelSelectionV2,
        modelSelectionForAuthoring,
        modelSelectionForPersistence,
        modelIsManagedDefault,
        modelSource,
        teamCredentialModel: selectedTeamCredentialModel,
        teamCredentialModelIntent,
        teamCredentialModelRequirement,
        setModelMode,
        correctModelMode,
        setModelSelection,
        setModelSelectionForBackendTarget,
        acpSessionModeId,
        setAcpSessionModeId,
        sessionConfigOptionOverrides,
        setSessionConfigOptionOverrides,
        correctSessionConfigOptionOverrides,
        setEngineSelectionForBackendTarget,
        authoredEngineOptions,
        engineOptionsInherited,
        setAcpConfigOptionOverride,
        capabilitySelection,
        setCapabilitySelection,
    } = useNewSessionAgentAuthoringOptionsState({
        managedDefaults: managedSessionDefaults.read.context,
        agentTarget: canonicalAgentTarget,
        explicitTeamCredentialModel: storedTeamCredentialModel,
        teamCredentialCatalog,
        teamCredentialAccess: accessDraftState,
        agentType: agentPolicyType,
        backendTargetKey: selectedBackendTargetKey,
        allowTargetlessDraftEngineSelection: routeBackendTarget === null,
        hydratedTempAuthoringDraft,
        hydratedPersistedAuthoringDraft,
        rememberedEngineSelection,
        // `row` is the lead of the chosen Crew.
        inheritedStartModel: previewStart?.ok && (previewStart.provenance.model === 'preset' || previewStart.provenance.model === 'row'
            || previewStart.provenance.model === 'role')
            ? previewStart.fields.modelSelection : undefined,
        inheritedStartConfiguration: previewStart?.ok ? previewStart.fields.configuration : undefined,
    });
    // The authoring owner composes the selected Agent's qualified Team catalog
    // with creator eligibility; picker and launch consume the same source rows.
    const composedTemporaryComputerCreator = React.useMemo(() => (
        createTemporaryComputerCreatorDependencies({
            teamCredentialResources: teamCredentialCatalog.resources,
            teamCredentialResourceStatusByKey: teamCredentialCatalog.resourceStatusByKey,
            teamCredentialServerId: targetServerId,
            selectedTeamCredentialModel,
            registryActionExecution: temporaryComputerRegistryActionExecution,
            agentCatalogMachineId,
            projectedAgentsById: currentProjectionInputs?.pluginProjectionV2?.agentsById ?? EMPTY_PLUGIN_PROJECTION_RECORD,
            installedPluginPackagesById: currentProjectionInputs?.pluginProjectionV2?.installedPackagesById ?? EMPTY_PLUGIN_PROJECTION_RECORD,
        })
    ), [agentCatalogMachineId, currentProjectionInputs?.pluginProjectionV2, selectedTeamCredentialModel,
        targetServerId, teamCredentialCatalog.resourceStatusByKey, teamCredentialCatalog.resources,
        temporaryComputerRegistryActionExecution]);
    const temporaryComputerCreator: TemporaryComputerCreatorDependencies =
        input?.temporaryComputerCreatorDependencies ?? composedTemporaryComputerCreator.dependencies;
    useRetireNewSessionTeamCredentialModel({ selection: storedTeamCredentialModel, agentTargetKey: selectedBackendTargetKey,
        setSelection: setSelectedTeamCredentialModel, setModelSelectionForBackendTarget });
    const canRetainModelSelection = React.useCallback((selection: SessionModelSelection | null) => {
        return canRetainNewSessionModelSelection(teamCredentialModelRef.current, selection);
    }, [teamCredentialModelRef]);
    const rememberRetainableEngineSelection = useDeferredRememberedEngineSelection({
        enabled: rememberEngineSelections,
        selectionsByScope: lastEngineSelectionsByScope,
        serverId: capabilityServerId,
        accountSettingsScope: draftScope,
        accountLifetime,
        commit: setLastEngineSelectionsByScope,
    });
    const rememberEngineSelection = React.useCallback<ReturnType<typeof useDeferredRememberedEngineSelection>>((target, selection) => {
        const model = selection.modelSelection;
        // Remembered engine settings cannot carry the draft's selected Account binding.
        if (model?.v === 2 && model.ref.source === 'connected_account') return;
        if (canRetainModelSelection(model)) rememberRetainableEngineSelection(target, selection);
    }, [canRetainModelSelection, rememberRetainableEngineSelection]);
    const currentEngineSelectionRef = useLatestRef({
        backendTarget: selectedBackendEntry?.backendTarget ?? backendTarget,
        modelMode,
        modelSelection,
        acpSessionModeId,
        sessionConfigOptionOverrides,
    });
    const rememberCurrentEngineSelection = React.useCallback((patch: EngineSelectionRememberPatch = {}) => {
        const current = currentEngineSelectionRef.current;
        rememberEngineSelection(current.backendTarget, {
            modelSelection: Object.prototype.hasOwnProperty.call(patch, 'modelSelection')
                ? patch.modelSelection ?? null
                : patch.modelMode === undefined
                ? current.modelSelection
                : patch.modelMode === 'default'
                    ? null
                    : current.modelSelection?.ref.modelId === patch.modelMode
                        ? current.modelSelection
                        : {
                            v: 1,
                            updatedAt: Date.now(),
                            ref: {
                                agentTargetKey: resolveBackendTargetKeyV2(current.backendTarget),
                                providerConnectionId: null,
                                modelId: patch.modelMode,
                            },
                        },
            acpSessionModeId: Object.prototype.hasOwnProperty.call(patch, 'acpSessionModeId')
                ? patch.acpSessionModeId ?? null
                : current.acpSessionModeId,
            sessionConfigOptionOverrides: Object.prototype.hasOwnProperty.call(patch, 'sessionConfigOptionOverrides')
                ? patch.sessionConfigOptionOverrides ?? null
                : current.sessionConfigOptionOverrides,
        });
    }, [currentEngineSelectionRef, rememberEngineSelection]);
    const setModelModeAndRemember = React.useCallback<React.Dispatch<React.SetStateAction<ModelMode>>>((next) => {
        const current = currentEngineSelectionRef.current.modelMode;
        const value = typeof next === 'function'
            ? (next as (value: ModelMode) => ModelMode)(current)
            : next;
        setModelMode(value);
        rememberCurrentEngineSelection({ modelMode: value });
    }, [currentEngineSelectionRef, rememberCurrentEngineSelection, setModelMode]);
    const setModelSelectionAndRemember = React.useCallback((selection: SessionModelSelection | null) => {
        setSelectedTeamCredentialModel(null);
        setModelSelection(selection);
        rememberCurrentEngineSelection({ modelSelection: selection });
    }, [rememberCurrentEngineSelection, setModelSelection, setSelectedTeamCredentialModel]);
    const pickerModelSelection = React.useMemo(() => sessionModelPickerValueFromRef(modelSelection?.ref), [modelSelection]);
    const selectedAccountPurpose = pickerModelSelection && 'source' in pickerModelSelection ? pickerModelSelection.purpose : undefined;
    const selectedConnectedAccount = selectedAccountPurpose !== undefined;
    const selectedProviderModel = pickerModelSelection != null && !isTeamCredentialProviderModelPickerValue(pickerModelSelection)
        && isSessionModelRefSourceBound(pickerModelSelection) && !selectedConnectedAccount;
    const selectedProviderConnectionId = modelSelection
        ? readSessionModelRefProviderConnectionId(modelSelection.ref)
        : null;
    const favoriteSelectionRefs = React.useMemo(() => getV1FavoriteModelRefs(favoriteModelSelections)
        .filter(ref => ref.agentTargetKey === selectedBackendTargetKey), [favoriteModelSelections, selectedBackendTargetKey]);
    const selectedProviderSourceProjection = useProviderModelProjection({
        // Route/default resolution needs only an explicit saved source, never the full catalog.
        enabled: providersFeatureEnabled && (modelMachineId !== null || readsAccountModelCatalog) && hostDemanded && selectedProviderConnectionId !== null,
        active: modelSurfacePresented,
        open: selectedProviderModel,
        machineId: modelMachineId,
        serverId: capabilityServerId,
        agentTargetKey: selectedBackendTargetKey,
        sourceConnectionId: selectedProviderConnectionId ?? undefined,
        ...(pickerModelSelection ? { currentSelection: pickerModelSelection } : {}),
    });
    const selectedAccountCatalogBindings = React.useMemo(() => selectedConnectedAccount
        ? buildConnectedServicesBindingsPayload({
            supportedConnectedServiceIds: [],
            connectedServiceProfileOptionsByServiceId: {},
            connectedServicesBindingsByServiceId: parseConnectedServicesBindingsByServiceIdFromAgentOptionState({ agentOptionState }),
            defaultProfileByServiceId: {},
        }) : null, [agentOptionState, selectedConnectedAccount]);
    const selectedAccountProjection = useProviderModelProjection({
        // The selected Account's model chip consumes its exact source, even with the picker closed.
        enabled: providersFeatureEnabled && modelMachineId !== null && hostDemanded && selectedAccountCatalogBindings !== null,
        active: modelSurfacePresented,
        open: selectedConnectedAccount,
        machineId: modelMachineId,
        serverId: capabilityServerId,
        agentTargetKey: selectedBackendTargetKey,
        connectedServices: selectedAccountCatalogBindings ?? undefined,
        connectedAccountSourcePurpose: selectedAccountPurpose,
    });
    const selectedRouteProjection = selectedConnectedAccount
        ? selectedAccountProjection
        : selectedProviderSourceProjection;
    const selectedRouteProviderSources = selectedRouteProjection.data?.groups;
    const teamCredentialSelectionContextRef = useLatestRef({
        serverId: targetServerId ?? null,
        resources: teamCredentialCatalog.resources,
        resourceStatusByKey: teamCredentialCatalog.resourceStatusByKey,
    });
    const teamCredentialProviderBinding = React.useMemo(() => modelSelectionForAuthoring?.v === 2
        && modelSelectionForAuthoring.ref.source === 'team_resource'
        ? sessionModelSelectionV2TeamBindingIntent(modelSelectionForAuthoring)
        : undefined, [modelSelectionForAuthoring]);
    const setAcpSessionModeIdAndRemember = React.useCallback<React.Dispatch<React.SetStateAction<string | null>>>((next) => {
        const current = currentEngineSelectionRef.current.acpSessionModeId;
        const value = typeof next === 'function'
            ? (next as (value: string | null) => string | null)(current)
            : next;
        setAcpSessionModeId(value);
        rememberCurrentEngineSelection({ acpSessionModeId: value });
    }, [currentEngineSelectionRef, rememberCurrentEngineSelection, setAcpSessionModeId]);
    const setAcpConfigOptionOverrideAndRemember = React.useCallback((configId: string, value: string) => {
        if (typeof configId !== 'string' || !configId.trim() || typeof value !== 'string') return;
        const updatedAt = Date.now();
        const sessionConfigOptionOverrides = buildAcpConfigOptionOverridesV1({
            updatedAt,
            overrides: {
                ...(currentEngineSelectionRef.current.sessionConfigOptionOverrides?.overrides ?? {}),
                [configId]: {
                    updatedAt,
                    value,
                },
            },
        });
        setSessionConfigOptionOverrides(sessionConfigOptionOverrides);
        rememberCurrentEngineSelection({ sessionConfigOptionOverrides });
    }, [currentEngineSelectionRef, rememberCurrentEngineSelection, setSessionConfigOptionOverrides]);

    const [pathPickerSearchQuery, setPathPickerSearchQuery] = React.useState('');
    const selectedMachineHomeDir = requesterMachineHomeDir || null;
    const displayedMachineHomeDir = selectedMachine?.isShared ? selectedMachineHomeDir
        : selectedMachineDisplay?.metadata?.homeDir ?? selectedMachineHomeDir;
    // The "Runs through" popover names the selected Agent's Gateways and Providers from this projection.
    const newSessionRouteSources = React.useMemo(() => providersFeatureEnabled && modelMachineId !== null ? {
        machineId: modelMachineId,
        serverId: capabilityServerId,
        agentTargetKey: selectedBackendTargetKey,
        shownSources: selectedRouteProviderSources ?? EMPTY_ROUTE_SOURCES,
        hiddenSources: selectedProviderSourceProjection.data?.hiddenSources ?? EMPTY_ROUTE_SOURCES,
        // The chosen accounts join this read in useNewSessionConnectedServices, which owns them.
        pickerRead: {
            includeSavedConnections: true as const,
            favoriteSelections: favoriteSelectionRefs,
            ...(pickerModelSelection ? { currentSelection: pickerModelSelection } : {}),
        },
    } : undefined, [capabilityServerId, favoriteSelectionRefs, pickerModelSelection, selectedProviderSourceProjection.data?.hiddenSources,
        providersFeatureEnabled, selectedBackendTargetKey, modelMachineId, selectedRouteProviderSources]);
    const hiddenNativeModelKeys = React.useMemo(
        () => hiddenModelVisibilityKeys(
            providerSettingsForProfileIntent,
            { providersFeatureEnabled },
        ),
        [providerSettingsForProfileIntent.modelVisibilityByRef, providersFeatureEnabled],
    );
    const [checkoutPickerOpen, setCheckoutPickerOpen] = React.useState(false);
    const [reviewedPromptLink, setReviewedPromptLink] = React.useState<typeof linkedPrompt>(null);
    const reviewingPullRequest = expandedPromptLink !== null && reviewedPromptLink === expandedPromptLink;
    const repoScmSnapshot = useNewSessionRepoScmSnapshot({
        serverId: targetServerId,
        machineId: backgroundDetailsReady ? selectedMachineId : null,
        path: selectedPath,
        machineHomeDir: selectedMachineHomeDir,
        machinePlatform: selectedMachine?.metadata?.platform ?? null,
        enabled: backgroundDetailsDemanded && !isCreating && (!cloudSelected || cloudUsesCheckout || cloudEnvironmentOptions?.repositoryFilter === true),
        enrichWorktrees: checkoutPickerOpen && !reviewingPullRequest,
    });
    // Until the chosen Preset or Crew is read, only the start itself can tell what it says about the worktree.
    const checkoutUnread = Boolean(preset && !('checkout' in preset))
        || previewCrewId !== null && (!previewCrew || rowPresetId !== null && !rowPreset);
    const [projectCheckout, setProjectCheckout] = React.useState<'create_worktree' | 'reuse_workspace' | undefined>();
    const accountCheckout = useSetting('newSessionDefaultCheckoutModeV1') === 'git_worktree' ? 'create_worktree' as const : undefined;
    const {
        checkoutCreationDraft,
        checkoutChoice,
        setCheckoutCreationDraft,
        pendingGitWorktreeBaseRefRef,
        pendingGitWorktreeSourceKindRef,
        checkoutChipModel,
    } = useNewSessionCheckoutSelectionState({
        hydratedTempAuthoringDraft,
        hydratedPersistedAuthoringDraft,
        selectedMachineId,
        // The remembered folder: removing the folder hides the checkout chip (no SCM snapshot without
        // a folder) but keeps its draft, so choosing the folder again restores it.
        selectedPath: rememberedPath,
        machineHomeDir: selectedMachineHomeDir,
        machinePlatform: selectedMachine?.metadata?.platform ?? null,
        repoScmSnapshot,
        // A continued or resumed conversation keeps its folder, and a new computer or a cloud brings its own.
        savedChoices: checkoutUnread || launchDirectoryKind === 'managed' || cloudSelected || managedMachineSelection || managedPlacementPreset || managedWake
            || !selectedMachineId || !rememberedPath || resumeSessionId.trim() || sourceContextState.sourceContext ? null
            : { preset: preset && 'checkout' in preset ? preset.checkout : undefined, row: eligibleRowPreset?.checkout,
                project: projectCheckout, account: accountCheckout },
        setCheckoutPickerOpen,
        autoOpenWorktreePickerKey: effectiveWorktreeRouteMode === 'new'
            ? `route:new:${selectedMachineId ?? ''}:${selectedPath}`
            : null,
    });
    const linkedProject = expandedPromptLink?.project;
    const linkedPullRequest = expandedPromptLink?.pr;
    const savedProjectCheckouts = usePromptLinkProjectCheckouts(Boolean(linkedProject || linkedPullRequest),
        temporaryComputerTargetBinding, activeDraftScope);
    const promptLinkCheckoutHint = React.useMemo(() => linkedProject || linkedPullRequest ? resolvePromptLinkCheckoutHint(
        { project: linkedProject, pr: linkedPullRequest },
        repoScmSnapshot,
        targetServerId && savedProjectCheckouts ? { serverId: targetServerId, workspaces: savedProjectCheckouts } : undefined,
    ) : null, [linkedProject, linkedPullRequest, repoScmSnapshot, savedProjectCheckouts, targetServerId]);

    const persistedWindowsRemoteSessionLaunchModeOverride = resolvePersistedWindowsLaunchOverrideForMachine(
        persistedDraft,
        selectedMachineId,
    );
    const [windowsRemoteSessionLaunchModeOverride, setWindowsRemoteSessionLaunchModeOverride] =
        React.useState<WindowsRemoteSessionLaunchMode | null>(() => persistedWindowsRemoteSessionLaunchModeOverride);

    const persistedWindowsRemoteSessionLaunchModeOverrideMachineId = persistedDraft?.windowsRemoteSessionLaunchModeOverride?.machineId ?? null;
    const persistedWindowsRemoteSessionLaunchModeOverrideMode = persistedDraft?.windowsRemoteSessionLaunchModeOverride?.mode ?? null;
    React.useEffect(() => {
        setWindowsRemoteSessionLaunchModeOverride(
            resolvePersistedWindowsLaunchOverrideForMachine(persistedDraft, selectedMachineId),
        );
    }, [
        persistedDraft,
        persistedWindowsRemoteSessionLaunchModeOverrideMachineId,
        persistedWindowsRemoteSessionLaunchModeOverrideMode,
        selectedMachineId,
    ]);
    const effectiveWindowsRemoteSessionLaunchMode = React.useMemo(() => {
        return resolveEffectiveWindowsRemoteSessionLaunchMode({
            machineMetadata: selectedMachine?.metadata,
            settings: windowsLaunchSettings,
            sessionOverride: windowsRemoteSessionLaunchModeOverride ?? undefined,
        }).mode;
    }, [selectedMachine?.metadata, windowsLaunchSettings, windowsRemoteSessionLaunchModeOverride]);
    const {
        machineAgentsById,
        getBackendEntryMachineAgent,
        cliAvailability,
        selectedMachineCapabilities,
        capabilitiesCacheKeySalt,
        selectedMachineCapabilitiesSnapshot,
        tmuxRequested,
        showResumePicker,
        wizardInstallableDeps,
        isAgentSelectable,
        isBackendEntrySelectable,
        getBackendEntryUnavailabilityReason,
        getBackendEntryPlacementAvailability,
        getCompatibleProfileBackendEntries,
        profileAvailabilityById,
        selectedMachineIsWindows,
        selectedMachineOnline,
        selectedMachineReachability,
        selectedMachineManagedPresence,
        selectedMachineSpawnReadiness,
        selectedMachineStartRefusal,
        selectedMachineStartsOnSend,
        windowsTerminalAvailable,
        onWindowsTerminalIntent,
    } = useNewSessionAvailabilityState({
        machineAgents,
        windowsTerminalRequested: selectedMachine?.metadata?.platform === 'win32' && effectiveWindowsRemoteSessionLaunchMode === 'windows_terminal',
        machineProbesEnabled: backgroundDetailsDemanded,
        selectedMachineId,
        selectedMachine,
        projectDirectory: cloudSelected || launchDirectoryKind === 'managed' ? null : selectedPath,
        capabilityServerId,
        externalSessionsFeatureEnabled,
        settings: availabilitySettings,
        pluginSettings: effectiveAgentPluginSettings,
        pluginSettingsAgentId: selectedRuntimeCarrierAgentId ?? staticAgentId,
        pluginSettingsReadiness: effectiveAgentPluginSettingsReadiness,
        staticAgentId,
        runtimeCarrierAgentId: selectedRuntimeCarrierAgentId,
        pluginProjectionV2: currentProjectionInputs?.pluginProjectionV2 ?? null,
        resumeSessionId,
        backendNewSessionOptionStateByTargetKey,
        resolvedBackendEntries,
        offersCloudPlacement,
        startsOnNewComputer: managedMachineSelection !== null || managedPlacementPreset !== null,
        selectedBackendEntry,
        setBackendTarget,
        machines,
        allProfiles,
    });
    const refreshCliAvailabilityRef = useLatestRef(cliAvailability.refresh);
    const refreshCliAvailability = React.useCallback(() => {
        void refreshCliAvailabilityRef.current({ bypassCache: true });
    }, [refreshCliAvailabilityRef]);
    const cliAvailabilityProbePhase: OptionPickerProbeState['phase'] = cliAvailability.isDetecting
        ? (cliAvailability.timestamp > 0 ? 'refreshing' : 'loading')
        : 'idle';

    const cliAvailabilityProbe = React.useMemo<OptionPickerProbeState | undefined>(() => {
        if (!selectedMachineId) return undefined;
        return {
            phase: cliAvailabilityProbePhase,
            onRefresh: refreshCliAvailability,
        };
    }, [cliAvailabilityProbePhase, refreshCliAvailability, selectedMachineId]);
    const applyTeamCredentialPolicy = React.useCallback((resource: TeamCredentialResourceCatalogEntryV1) => {
        if (resource.sessionUsePolicy === 'personal_allowed') return;
        accessDraftState.applyTeamCredentialPolicy(
            resource.teamId,
            resource.sessionUsePolicy === 'team_visibility_required',
        );
    }, [accessDraftState]);
    const {
        setAgentOptionStateForCurrentAgent,
        connectedServicesAuthChip,
        connectedServicesBindingsPayload,
        hasExplicitBindings,
        authoredConnectedServices,
        connectedServicesModelProbeCacheIdentity,
        connectedAccountDefaultsStatus: discoveredConnectedAccountDefaultsStatus,
        connectedAccountDefaultsBlockLine: discoveredConnectedAccountDefaultsBlockLine,
        requireConnectedAccountDefaultsReady: requireDiscoveredConnectedAccountDefaultsReady,
        presentConnectedAccountPoolFailure,
        agentNewSessionOptions,
        selectedCredentialMachineAgent,
        connectedServicesRecoveryAction,
        nativeSourceLabel: connectedServicesNativeSourceLabel,
        requesterSignInPurposes,
    } = useNewSessionConnectedServicesAgentOptions({
        managedSessionDefaults: managedSessionDefaults.read.context,
        sourceSessionAccounts,
        setupConnectedAccounts: preset && 'connectedAccounts' in preset ? preset.connectedAccounts : undefined,
        rowConnectedAccounts: crewLeadSetup && 'connectedAccounts' in crewLeadSetup ? crewLeadSetup.connectedAccounts : undefined,
        teamCredentialResourcesCurrent: teamCredentialCatalog.current,
        emitWhenAllNative: poolChoiceMayApply || undefined,
        agentTarget: canonicalAgentTarget,
        routeSources: newSessionRouteSources,
        modelSelection: selectedTeamCredentialModel ? { ...selectedTeamCredentialModel, source: 'team_resource' } : modelSelection?.ref ?? null,
        providerSources: selectedRouteProviderSources,
        providerSourcesPending: selectedRouteProjection.status === 'pending',
        providerSettings: providerSettingsForProfileIntent,
        providerProjection: currentProjectionInputs?.pluginProjectionV2,
        modelRouteTeamSources: teamCredentialCatalog.resources.map(resource => ({ teamId: resource.teamId, resourceId: resource.id, displayName: teamCredentialCatalog.displayNames[resource.id] ?? t('common.unavailable') })),
        staticAgentId,
        runtimeCarrierAgentId: selectedRuntimeCarrierAgentId,
        selectedMachineId,
        targetServerId,
        selectedBackendTargetKey,
        connectedAccounts: connectedServicesAgent?.connectedAccounts,
        sessionSource: cloudSelected ? 'cloud' : 'local',
        includeNativeAuthOption: cloudAccountPurpose === undefined,
        agentIdentity: connectedServicesAgent?.identity ?? null,
        teamCredentialResources: teamCredentialCatalog.resources,
        teamCredentialDisplayNames: teamCredentialCatalog.displayNames,
        teamCredentialResourceStatusByKey: teamCredentialCatalog.resourceStatusByKey,
        teamNameById: teamCredentialCatalog.teamNameById,
        setBackendNewSessionOptionStateByTargetKey,
        agentOptionState,
        machineAgent: selectedBackendEntry ? getBackendEntryMachineAgent(selectedBackendEntry) : null,
        settings: connectedServicesSettings,
        router,
        applyTeamCredentialPolicy,
    });
    // The injected host's spawn owner materializes Account defaults (or its bound Connected
    // Services selection) after the child submits. A spawn-only child has no Account catalog
    // authority, and reaching this profile means its machine-bound option resolution succeeded.
    const connectedAccountDefaultsStatus = hostBoundMachineId !== null
        ? 'ready' as const
        : discoveredConnectedAccountDefaultsStatus;
    const cloudAccountDeclaration = cloudAccountPurpose === undefined ? undefined
        : connectedServicesAgent?.connectedAccounts?.find(declaration => declaration.purpose === cloudAccountPurpose);
    const cloudAccountChoice = cloudAccountDeclaration && connectedServicesBindingsPayload?.bindingsByServiceId[
        buildQualifiedPluginContributionKey(cloudAccountDeclaration.service)
    ];
    const [composerPickerRequest, setComposerPickerRequest] = React.useState<NewSessionSimplePanelProps['composerPickerRequest']>();
    const cloudAccountPickerKey = connectedServicesAuthChip?.key;
    const openCloudAccountPicker = React.useCallback(() => {
        if (cloudAccountPickerKey) setComposerPickerRequest({ kind: 'chip', key: randomUUID(), chipKey: cloudAccountPickerKey });
    }, [cloudAccountPickerKey]);
    const modelCatalogConnectedServices = connectedServicesBindingsPayload ?? EMPTY_CATALOG_CONNECTED_SERVICES;
    const providerModelProjection = useProviderModelProjection({
        enabled: providersFeatureEnabled && (modelMachineId !== null || readsAccountModelCatalog) && hostDemanded,
        // Selected-model readiness is handled by the exact source while the picker is closed.
        open: readsAccountModelCatalog ? modelSurfacePresented && useEnhancedSessionWizard && wizardModelPickerOpen : modelPickerDemanded,
        machineId: modelMachineId,
        serverId: capabilityServerId,
        agentTargetKey: selectedBackendTargetKey,
        // Models of a signed-in account are read on a computer; without one the Account's saved Providers answer.
        ...(readsAccountModelCatalog ? { observeSavedCatalogs: true as const }
            : { connectedServices: modelCatalogConnectedServices, includeSavedConnections: true as const }),
        favoriteSelections: favoriteSelectionRefs,
        ...(pickerModelSelection ? { currentSelection: pickerModelSelection } : {}),
    });
    const applyDraftConnectedAccountBinding = (ref: SessionModelSelection['ref'] | null, binding: QualifiedConnectedAccountPurposeBindingV1 | undefined) => {
        if (!binding) return true;
        if (!ref) return false;
        const { target } = binding;
        const serviceId = buildQualifiedPluginContributionKey(target.kind === 'account' ? target.account.service : target.service);
        if (!isSessionModelRefSourceBound(ref)) {
            // A native catalog describes the credential already chosen for this Agent.
            // Picking its model must preserve that exact Account or Pool.
            if (ref.agentTargetKey !== selectedBackendTargetKey) return false;
            const currentBinding = connectedServicesBindingsPayload?.bindingsByServiceId[serviceId];
            return currentBinding?.source === 'connected' && (target.kind === 'account'
                ? currentBinding.selection === 'profile' && currentBinding.profileId === target.account.accountId
                : currentBinding.selection === 'group' && currentBinding.groupId === target.groupId);
        }
        if (!('source' in ref) || ref.source !== 'connected_account'
            || qualifiedPurposeKey(ref.purpose) !== qualifiedPurposeKey(binding.purpose)) return false;
        setBackendNewSessionOptionStateByTargetKey(previous => {
            const options = previous[ref.agentTargetKey] ?? {};
            return { ...previous, [ref.agentTargetKey]: { ...options, [CONNECTED_SERVICES_BINDINGS_KEY]: {
                ...parseConnectedServicesBindingsByServiceIdFromAgentOptionState({ agentOptionState: options }),
                [serviceId]: target.kind === 'account'
                    ? { source: 'connected', selection: 'profile', profileId: target.account.accountId }
                    : { source: 'connected', selection: 'group', groupId: target.groupId },
            } } };
        });
        return true;
    };
    const requireConnectedAccountDefaultsReady = React.useCallback(() => {
        if (hostBoundMachineId !== null) return;
        requireDiscoveredConnectedAccountDefaultsReady();
    }, [hostBoundMachineId, requireDiscoveredConnectedAccountDefaultsReady]);
    const teamCredentialBindings = React.useMemo(() => {
        const bindings: SessionTeamCredentialBindingIntentListV1 = [
            ...(teamCredentialProviderBinding ? [teamCredentialProviderBinding] : []),
            ...(connectedServicesBindingsPayload && canonicalAgentTarget
                ? composeConnectedServiceTeamCredentialBindingIntents({
                    consumer: canonicalAgentTarget.identity,
                    declarations: selectedBackendEntry?.agentCatalogEntry.connectedAccounts ?? [],
                    bindings: connectedServicesBindingsPayload,
                    resources: teamCredentialCatalog.resources,
                })
                : []),
        ];
        return bindings.length > 0 ? bindings : undefined;
    }, [
        canonicalAgentTarget,
        connectedServicesBindingsPayload,
        selectedBackendEntry?.agentCatalogEntry.connectedAccounts,
        teamCredentialCatalog.resources,
        teamCredentialProviderBinding,
    ]);
    const poolMaySupplyLaunchRoute = typeof multiProviderPoolId === 'string'
        || (poolChoiceMayApply && !authoredBackendTarget && !hasExplicitBindings
            && !teamCredentialBindings?.length && !resumeSessionId.trim()
            && (modelSelectionForAuthoring?.v !== 2 || modelSelectionForAuthoring.ref.source === 'native')
            && (modelSelectionForAuthoring?.v !== 1 || modelSelectionForAuthoring.ref.providerConnectionId === null));
    const hydratedSessionPlacement = hydratedTempAuthoringDraft?.sessionPlacement ?? hydratedPersistedContentAuthoringDraft?.sessionPlacement;
    // An Agent lists its models in the folder it starts in. A server's folder isn't on the Machine that lists them.
    const agentCatalogPath = readSelectedManagedProject({
        selectedPath, hydratedPlacement: hydratedSessionPlacement,
        machine: executionTarget?.kind === 'machine' && !managedMachineSelection ? executionTarget.target : null,
    }) ? '' : selectedPath;
    const includeConfiguredDefaultModel = !cloudModelDescriptor && executionTarget?.kind === 'machine' && directoryKind === 'path'
        && !checkoutCreationDraft && !managedMachineSelection && !managedPlacementPreset && !managedWake
        && !ownIsolation.launchPreparable
        && selectedMachine?.isShared !== true && !selectedMachine?.managedMachineRef
        && !hostSpawnExecutor && !creationProfile && !modelIsManagedDefault && modelMode === 'default'
        && !modelSelectionForAuthoring && !resumeSessionId.trim() && !selectedProfileId;

    const {
        connectedAccountSelected,
        preflightModels,
        preflightModelsTargetKey,
        preflightSessionModes,
        unavailableConfiguredDefaultModel,
        modelOptions,
        modelOptionsProbeState,
        acpSessionModeOptions,
        acpSessionModeProbeState,
        acpConfigOptions,
        acpConfigOptionsUnavailable,
        acpModelConfigOptionId,
        acpConfigOptionsProbeState,
    } = useNewSessionScreenPreflightState({
        backendTarget,
        modelId: modelMode,
        runtimeDescriptorV1: cloudModelDescriptor,
        cloudSession: cloudSelected ? { modeOptions: cloudModes ?? [] } : undefined,
        runtimeCarrierAgentId: selectedRuntimeCarrierAgentId,
        selectedProfileId,
        pluginSettings: effectiveAgentPluginSettings,
        pluginSettingsReadiness: effectiveAgentPluginSettingsReadiness,
        selectedMachineId: modelMachineId,
        capabilityServerId,
        cwd: agentCatalogPath,
        includeConfiguredDefaultModel,
        connectedServicesBindingsPayload,
        connectedServicesModelProbeCacheIdentity,
        selectedTeamCredentialModel,
        machineProbesEnabled: modelPickerDemanded,
        connectedAccountDefaultsReady: connectedAccountDefaultsStatus === 'ready',
        configOptionOverrides: sessionConfigOptionOverrides
            ? Object.fromEntries(Object.entries(sessionConfigOptionOverrides.overrides).flatMap(([id, override]) => {
                const value = normalizeSessionConfigOptionValueId(override.value);
                return value === null ? [] : [[id, value]];
            }))
            : null,
    });

    React.useEffect(() => {
        if (!teamCredentialModelRequirement.ready || connectedAccountSelected || modelIsManagedDefault || modelOptionsProbeState.phase !== 'idle' || modelOptionsProbeState.failed
            || (modelSelection && isSessionModelRefSourceBound(modelSelection.ref)) || selectedTeamCredentialModel) return;
        const reconciled = resolveCanonicalModelOptionId(modelOptions, modelMode, preflightModels);
        if (reconciled === modelMode) return;
        correctModelMode(reconciled);
        rememberCurrentEngineSelection({ modelMode: reconciled });
    }, [connectedAccountSelected, modelIsManagedDefault, modelMode, modelOptions, modelOptionsProbeState.failed, modelOptionsProbeState.phase, modelSelection,
        preflightModels, rememberCurrentEngineSelection, selectedTeamCredentialModel, correctModelMode, teamCredentialModelRequirement.ready]);

    React.useEffect(() => {
        if (!teamCredentialModelRequirement.ready) return;
        const acceptedSnapshot = !connectedAccountSelected && preflightModels && preflightModels.unavailable !== true
            && modelOptionsProbeState.phase === 'idle' && !modelOptionsProbeState.failed
            && !acpConfigOptionsProbeState.failed && !acpConfigOptionsUnavailable
            && !(modelSelection && isSessionModelRefSourceBound(modelSelection.ref)) && !selectedTeamCredentialModel;
        if (acpConfigOptionsProbeState.phase !== 'idle' || (!acpConfigOptionsProbeState.rejectedConfigOptionOverrides && !acceptedSnapshot)
            || !acpConfigOptions || !sessionConfigOptionOverrides) return;
        const current = sessionConfigOptionOverrides.overrides;
        const reconciled = sanitizeNewSessionConfigOverridesForModelSelection({
            providerId: selectedBackendTargetKey, configOptions: acpConfigOptions, modelOptions, selectedModelId: modelMode,
            selectedConfigOverrides: Object.fromEntries(Object.entries(current).flatMap(([id, override]) => {
                const value = normalizeSessionConfigOptionValueId(override.value);
                return value === null ? [] : [[id, value]];
            })),
            rejectedConfigOptionOverrides: acpConfigOptionsProbeState.rejectedConfigOptionOverrides,
        });
        const retained = Object.entries(current).filter(([id]) => Object.hasOwn(reconciled, id));
        if (retained.length === Object.keys(current).length) return;
        const next = retained.length ? buildAcpConfigOptionOverridesV1({ updatedAt: Date.now(), overrides: Object.fromEntries(retained) }) : null;
        correctSessionConfigOptionOverrides(next);
        rememberCurrentEngineSelection({ sessionConfigOptionOverrides: next });
    }, [connectedAccountSelected, acpConfigOptions, acpConfigOptionsUnavailable, acpConfigOptionsProbeState.failed, acpConfigOptionsProbeState.phase,
        acpConfigOptionsProbeState.rejectedConfigOptionOverrides, modelMode, modelOptions, modelOptionsProbeState.failed,
        modelOptionsProbeState.phase, modelSelection, preflightModels, rememberCurrentEngineSelection, selectedBackendTargetKey,
        selectedTeamCredentialModel, sessionConfigOptionOverrides, correctSessionConfigOptionOverrides, teamCredentialModelRequirement.ready]);

    const selectTeamCredentialModel = React.useCallback(async (selection: TeamCredentialProviderModelSelectionV1) => {
        const selectedResource = teamCredentialSelectionContextRef.current.resources.find((resource) => (
            resource.id === selection.resourceId
            && resource.teamId === selection.teamId
            && resource.resourceRevision === selection.expectedResourceRevision
        ));
        const resourceKey = `${selection.teamId}:${selection.resourceId}`;
        const expectedServerId = teamCredentialSelectionContextRef.current.serverId;
        const stillCurrent = () => {
            const current = teamCredentialSelectionContextRef.current;
            return current.serverId === expectedServerId
                && (current.resourceStatusByKey.get(resourceKey)?.kind === 'current')
                && current.resources.some((resource) => (
                resource.id === selection.resourceId
                && resource.teamId === selection.teamId
                && resourceHasAvailableTeamCredentialProviderModel(resource, selection)
            ));
        };
        const admitted = admitTeamCredentialSelection({
            resource: selectedResource,
            deliveryMode: selection.deliveryMode,
            selection,
            isCurrent: stillCurrent,
        });
        if (!admitted) return false;
        const model = admitted.resource.providerModels.find(candidate => (
            sessionModelSelectionKey(candidate.selection) === sessionModelSelectionKey(selection)
        ));
        if (!model) return false;
        applyTeamCredentialPolicy(admitted.resource);
        setSelectedTeamCredentialModel(selection);
        const previousOverrides = currentEngineSelectionRef.current.sessionConfigOptionOverrides;
        const sourceOverrides = sanitizeNewSessionConfigOverridesForModelSelection({
            providerId: selection.agentTargetKey,
            configOptions: acpConfigOptions, modelOptions,
            selectedModelId: selection.modelId,
            selectedModelConfigOptions: model.descriptor.modelOptions ?? [],
            selectedConfigOverrides: Object.fromEntries(Object.entries(previousOverrides?.overrides ?? {})
                .flatMap(([id, override]) => typeof override.value === 'string' ? [[id, override.value]] : [])),
        });
        const updatedAt = Date.now();
        setSessionConfigOptionOverrides(Object.keys(sourceOverrides).length > 0 ? buildAcpConfigOptionOverridesV1({
            updatedAt,
            overrides: Object.fromEntries(Object.entries(sourceOverrides).map(([id, value]) => [id, { updatedAt, value }])),
        }) : null);
        setModelSelection({
            v: 1,
            updatedAt: Date.now(),
            ref: {
                agentTargetKey: selection.agentTargetKey,
                providerConnectionId: null,
                modelId: selection.modelId,
            },
        });
        return true;
    }, [applyTeamCredentialPolicy, acpConfigOptions, modelOptions, currentEngineSelectionRef,
        setModelSelection, setSelectedTeamCredentialModel, setSessionConfigOptionOverrides, teamCredentialSelectionContextRef]);

    // A default or Preset that needs Team visibility brings it to this start; the person's own sharing stays theirs.
    const inheritedTeamVisibility = teamCredentialModelRequirement.inheritedTeamVisibility;
    const sharedModelResource = selectedTeamCredentialModel && teamCredentialCatalog.resources.find(resource =>
        resource.teamId === selectedTeamCredentialModel.teamId && resource.id === selectedTeamCredentialModel.resourceId);
    const sharedModelName = sharedModelResource ? readSharedConnectionName(sharedModelResource, teamCredentialCatalog.displayNames) : null;
    const sharedModelConnection = sharedModelName && { ...sharedModelName, brokered: selectedTeamCredentialModel?.deliveryMode === 'brokered' };
    const inheritedVisibilityTeamId = inheritedTeamVisibility?.teamId ?? null;
    const authoredPrimaryTeamId = managedSessionDefaults.read.context.primaryTeamId ?? accessDraftState.primaryTeamId;
    const accessForPersistence = React.useMemo(() => ({ access: accessDraftState.access, primaryTeamId: authoredPrimaryTeamId }),
        [accessDraftState.access, authoredPrimaryTeamId]);
    const launchAccess = React.useMemo(() => inheritedVisibilityTeamId === null ? accessForPersistence : {
        access: withTeamVisibility(accessForPersistence.access, inheritedVisibilityTeamId),
        primaryTeamId: managedSessionDefaults.read.context.primaryTeamId ?? inheritedVisibilityTeamId,
    }, [accessForPersistence, inheritedVisibilityTeamId, managedSessionDefaults.read.context.primaryTeamId]);

    const allProfilesRequirementNames = React.useMemo(() => {
        const names = new Set<string>();
        for (const p of selectableProfiles) {
            for (const req of p.envVarRequirements ?? []) {
                const name = typeof req?.name === 'string' ? req.name : '';
                if (name) names.add(name);
            }
        }
        return Array.from(names);
    }, [selectableProfiles]);

    const machineEnvPresence = useMachineEnvPresence(
        backgroundDetailsDemanded ? selectedMachineId ?? null : null,
        allProfilesRequirementNames,
        { ttlMs: 5 * 60_000, serverId: capabilityServerId },
    );
    const refreshMachineEnvPresence = machineEnvPresence.refresh;

    //
    // Path selection
    //

    const readExactTurn = React.useCallback((sourceSessionId: string) => (
        readExactActiveParentTurn(storage.getState().sessions[sourceSessionId])
    ), []);
    // The shared Automation editor handoff is built further down, from the live
    // composer and authoring draft; the draft owner reaches it after render.
    const openAutomationEditorRef = React.useRef<((automation: NewSessionAutomationDraft) => boolean) | null>(null);
    const handOffLegacyAutomation = React.useCallback((automation: NewSessionAutomationDraft) => {
        return openAutomationEditorRef.current?.(automation) ?? false;
    }, []);
    const {
        promptStore,
        setSessionPrompt,
        automationDraft,
        setAutomationDraft,
        automationRequestedByRoute,
        initialTriggers,
        setInitialTriggers,
    } = useNewSessionPromptAutomationState({
        dataId,
        automationParam: routeParams.prompt ? undefined : automationParam,
        persistedDraftEntryIntent: scopedPersistedDraft?.entryIntent,
        hydratedTempAuthoringDraft,
        hydratedPersistedAuthoringDraft: hydratedPersistedContentAuthoringDraft,
        initialTriggersDraftKey: `${draftScope?.serverId ?? ''}:${draftScope?.accountId ?? ''}:${draftId ?? ''}`,
        exactTurnRetargetRequest: input?.automationExactTurnRetarget ?? null,
        readExactTurn,
        handOffLegacyAutomation: automationFeatureEnabled && temporaryComputerTargetBinding ? handOffLegacyAutomation : null,
    });
    const temporaryComputerAvailability = useTemporaryComputerAvailability({
        serverId: targetServerId,
        accountScope: temporaryComputerTargetScope,
        profile: targetServerProfile,
        enabled: !docked || requestedHostDemanded,
        interactive: !automationRequestedByRoute,
    });
    // Destination eligibility (above) answers "can this Home offer a temporary
    // computer at all". Launch readiness (below) answers "can *this* authored
    // request run on one". Folding the second into the first used to delete the
    // destination row for an unsupported Agent, leaving no explanation and no
    // recovery; keeping them apart lets Send block with an exact reason while
    // the destination stays discoverable.
    const temporaryComputerDestinationProjectionState = resolveTemporaryComputerDestinationProjectionState(
        temporaryComputerAvailability,
    );
    const temporaryComputerDestinationRowCount = temporaryComputerAvailability.status === 'available'
        ? temporaryComputerAvailability.artifacts.length
        : 0;
    const temporaryComputerDestinationProjection = React.useMemo(() => ({
        state: temporaryComputerDestinationProjectionState,
        rowCount: temporaryComputerDestinationRowCount,
    }), [temporaryComputerDestinationProjectionState, temporaryComputerDestinationRowCount]);
    const renderStatusTrailingActions = input?.renderStatusTrailingActions;
    const statusTrailingActions = React.useMemo(
        () => renderStatusTrailingActions?.({ isCreating, shouldBottomAnchor, draftAction }),
        [draftAction, isCreating, renderStatusTrailingActions, shouldBottomAnchor],
    );
    // On Home or a new session the atmosphere dissolves with the send (plan R-10); typing moves nothing.
    useAtmosphereSendSignal(isCreating);
    // Home's idle resettle waits for an empty composer; the prompt store tells it without rendering this model.
    useAtmosphereComposerText(promptStore);
    const [isResumeSupportChecking, setIsResumeSupportChecking] = React.useState(false);
    const [pendingLaunchAttempt, setPendingLaunchAttempt] = React.useState<NewSessionLaunchAttempt | null>(null);
    const newSessionComposerCanSubmitRef = React.useRef(false);
    const newSessionComposerPresentedRef = React.useRef(false);
    newSessionComposerPresentedRef.current = newSessionRouteIsFocused && newSessionLayoutPresented;
    // A remote workspace's in-place Agent can run from its controller only when the Agent's daemon V2 row declares
    // it. The controller is the selected Machine, whose projection this screen already reads.
    const controllerAgentSupport = readAgentControllerWorkspaceSupport({
        projection: agentCatalogMachineId === selectedMachineId ? currentProjectionInputs?.pluginProjectionV2 : null,
        agentId: agentPolicyType,
        machineMetadata: selectedMachine?.metadata,
    });
    const projectFilesPlacement = useNewSessionProjectFilesPlacement({
        draftKey: approvalProfileDraftKey,
        selectedPath,
        executionTarget,
        managedMachineSelection,
        hydratedPlacement: hydratedSessionPlacement,
        projectFilesSource: homeFolderNotChosen || inheritsPresetDirectory ? undefined : projectFilesSource,
        controllerAgent: controllerAgentSupport,
        agentEnvironmentSelected: cloudSelected,
    });
    const { sessionPlacement } = projectFilesPlacement;
    const newSessionComposerFileScope = React.useMemo(() => cloudSelected ? null : resolveNewSessionFileSuggestionScope({
        targetServerId, selectedMachineId, selectedMachineHomeDir, selectedPath, sessionPlacement,
    }), [cloudSelected, selectedMachineHomeDir, selectedMachineId, selectedPath, sessionPlacement, targetServerId]);
    const clearBackendTargetRouteParamsAfterExplicitSelection = React.useCallback(() => {
        // Prompt-link aliases describe the unchanged offer. Choosing an agent must not create a new offer.
        if (linkedPrompt) return;
        const paramsToClear = {
            agentType: undefined,
            backendTarget: undefined,
            backendTargetKey: undefined,
        };
        if (
            typeof agentTypeParam !== 'string'
            && typeof backendTargetParam !== 'string'
            && typeof backendTargetKeyParam !== 'string'
        ) {
            return;
        }
        const setParams = (navigation as any)?.setParams ?? (router as any)?.setParams;
        if (typeof setParams === 'function') {
            setParams(paramsToClear);
            return;
        }
        const dispatch = (navigation as any)?.dispatch;
        if (typeof dispatch !== 'function') return;
        dispatch({
            type: 'SET_PARAMS',
            payload: { params: paramsToClear },
        } as never);
    }, [agentTypeParam, backendTargetKeyParam, backendTargetParam, linkedPrompt, navigation, router]);
    const engineSelectionState = useNewSessionAgentPickerEngineSelectionState({
        selectedBackendEntry, selectedBackendTargetKey, modelMode, modelSelection, canRetainModelSelection,
        modelSelectionIsExplicit: modelSelectionForPersistence !== undefined,
        acpSessionModeId, sessionConfigOptionOverrides, setBackendTarget, setModelMode,
        setAcpSessionModeId, setSessionConfigOptionOverrides, setEngineSelectionForBackendTarget,
        rememberEngineSelectionsEnabled: rememberEngineSelections,
        rememberedEngineSelectionsByScope: lastEngineSelectionsByScope,
        rememberedEngineSelectionServerId: capabilityServerId,
        onRememberEngineSelection: rememberEngineSelection,
        onExplicitBackendTargetSelection: clearBackendTargetRouteParamsAfterExplicitSelection,
    });
    const commitDirectoryIntent = React.useCallback((intent: Parameters<typeof setDirectoryIntent>[0]) => {
        markPlacementChosen();
        setDirectoryIntent(intent);
    }, [markPlacementChosen, setDirectoryIntent]);
    const newSessionComposerDocument = useNewSessionComposerDocument({
        draftId,
        draftScope,
        targetAccountLifetime,
        promptStore,
        referenceWorkspace: newSessionComposerFileScope,
        persistedAttachments: scopedPersistedDraft?.composerAttachments ?? [],
        persistedAttachmentSeeds: scopedPersistedDraft?.composerAttachmentSeeds ?? [],
        composerAttachmentEntriesById,
        composerPluginProjection: {
            machineId: selectedMachineId,
            serverId: targetServerId,
            phase: daemonMergedProjection.phase,
            inputs: daemonMergedProjection.inputs,
        },
        scopeKey: draftScope ? serverAccountScopeKeySuffix(draftScope) : null,
        canSubmitRef: newSessionComposerCanSubmitRef,
        isSubmitting: isCreating,
        isPresented: newSessionRouteIsFocused,
        documentActive: embeddedHost?.documentActive,
        setDirectoryIntent: directoryIntentFixed ? undefined : commitDirectoryIntent,
        applyAgentIntent: async intent => applyNewSessionDraftAgentIntent({ intent, entries: resolvedBackendEntries,
            getPreferredPlacement: entry => getBackendEntryPlacementAvailability(entry).preferred,
            selectEngineSelection: (entry, selection) => {
                if (applyDraftConnectedAccountBinding(selection.modelSelection?.ref ?? null, selection.connectedAccountBinding)) {
                    engineSelectionState.selectEngineSelection(entry, selection);
                    return true;
                }
                return false;
            },
            selectBackendTarget: engineSelectionState.selectBackendTarget,
            selectCloudPlacement: entry => setCloudModeForTarget(entry.backendTargetKey, true),
            setSessionMode: setAcpSessionModeIdAndRemember, setConfigOption: setAcpConfigOptionOverrideAndRemember }),
        applyModelIntent: async intent => {
            // A model chosen for the Agent on screen chooses that Agent too: a default nobody chose may still move to
            // another Agent once the computer answers, which dropped the model.
            const chooseAgentOnScreen = () => setBackendTarget(currentEngineSelectionRef.current.backendTarget);
            if (intent.kind === 'team') {
                if (intent.selection) return await selectTeamCredentialModel(intent.selection);
                setSelectedTeamCredentialModel(null);
            } else if (intent.kind === 'mode') {
                chooseAgentOnScreen();
                setModelModeAndRemember(intent.modelId);
            } else {
                if (!applyDraftConnectedAccountBinding(intent.ref, intent.connectedAccountBinding)) return false;
                const pickerValue = sessionModelPickerValueFromRef(intent.ref);
                if (isTeamCredentialProviderModelPickerValue(pickerValue)) {
                    return await selectTeamCredentialModel(pickerValue);
                }
                const selection = intent.ref && (!('source' in intent.ref) || intent.ref.source === 'connected_account')
                    ? createPersonalSessionModelSelection(intent.ref, Date.now())
                    : intent.ref?.source === 'native'
                        ? { v: 2 as const, updatedAt: Date.now(), ref: intent.ref }
                        : intent.ref?.source === 'account_provider_connection'
                            ? { v: 2 as const, updatedAt: Date.now(), ref: intent.ref }
                            : null;
                if (creationProfile) {
                    // Host-restricted choices update this draft, not the Account's remembered engine selection.
                    setSelectedTeamCredentialModel(null);
                    setModelSelection(selection);
                } else {
                    chooseAgentOnScreen();
                    setModelSelectionAndRemember(selection);
                }
            }
            return true;
        },
    });

    const suggestedPrompt = routeParams.suggestedPrompt;
    const draftConflict = input?.draftConflict === true;
    const setEmbeddedParams = embeddedHost?.setParams;
    React.useEffect(() => {
        if (!suggestedPrompt || !setEmbeddedParams || !newSessionLayoutPresented || draftConflict || !draftScope) return;
        // The person chose this local suggestion. Edit the same authoring document as typing.
        setSessionPrompt(suggestedPrompt);
        setEmbeddedParams({ suggestedPrompt: undefined });
    }, [suggestedPrompt, setEmbeddedParams, newSessionLayoutPresented, draftConflict, draftScope, setSessionPrompt]);

    const launchSessionModeId = cloudSelected && !cloudModes?.some(mode => mode.id === acpSessionModeId) ? null : acpSessionModeId;
    const draftActions = useSessionDraftActions(newSessionComposerDocument.ref, draftScope);
    const setDraftSessionMode = React.useCallback<React.Dispatch<React.SetStateAction<string | null>>>((next) => {
        const sessionModeId = typeof next === 'function' ? next(currentEngineSelectionRef.current.acpSessionModeId) : next;
        void draftActions.setAgent({ kind: 'mode', sessionModeId });
    }, [currentEngineSelectionRef, draftActions.setAgent]);
    const setDraftConfigOption = React.useCallback((configId: string, value: string) => {
        void draftActions.setAgent({ kind: 'config', configId, value });
    }, [draftActions.setAgent]);
    const setAgentType = React.useCallback((next: React.SetStateAction<AgentId>) => {
        const currentTarget = currentEngineSelectionRef.current.backendTarget;
        const currentAgentId = currentTarget.kind === 'agent'
            ? resolveBundledAgentIdFromContributionIdentity(currentTarget.identity)
            : (!currentTarget.configuredBackendId && isBundledAgentId(currentTarget.backendId) ? currentTarget.backendId : null);
        if (!currentAgentId && typeof next === 'function') return;
        const nextAgentId = typeof next === 'function' ? next(currentAgentId ?? 'claude') : next;
        const entry = resolvedBackendEntries.find(candidate => candidate.builtInAgentId === nextAgentId);
        if (!entry) return;
        void draftActions.setAgent({ kind: 'target', backendTarget: entry.backendTarget });
    }, [currentEngineSelectionRef, draftActions.setAgent, resolvedBackendEntries]);
    const selectCreationModel = React.useCallback<React.ComponentProps<typeof SessionModelPicker>['onSelect']>((ref, connectedAccountBinding) => {
        void draftActions.setModel({ kind: 'selection', ref, ...(connectedAccountBinding ? { connectedAccountBinding } : {}) });
    }, [draftActions.setModel]);
    const selectDraftTeamModel = React.useCallback(async (selection: TeamCredentialProviderModelSelectionV1) => {
        await draftActions.setModel({ kind: 'team', selection });
    }, [draftActions.setModel]);
    const setDraftModelMode = React.useCallback<React.Dispatch<React.SetStateAction<ModelMode>>>((next) => {
        const modelId = typeof next === 'function' ? next(currentEngineSelectionRef.current.modelMode) : next;
        void draftActions.setModel({ kind: 'mode', modelId });
    }, [currentEngineSelectionRef, draftActions.setModel]);
    const setDraftModelSelection = React.useCallback((selection: SessionModelSelection | null, connectedAccountBinding?: QualifiedConnectedAccountPurposeBindingV1) => {
        void draftActions.setModel({ kind: 'selection', ref: selection?.ref ?? null, ...(connectedAccountBinding ? { connectedAccountBinding } : {}) });
    }, [draftActions.setModel]);
    const setDraftPathWithAction = React.useCallback<React.Dispatch<React.SetStateAction<string>>>((next) => {
        const path = typeof next === 'function' ? next(selectedPath) : next;
        void draftActions.setDirectory({ kind: 'path', path });
    }, [draftActions.setDirectory, selectedPath]);
    const setWorkflowDirectoryWithAction = React.useCallback((directory: string) =>
        draftActions.setDirectory({ kind: 'path', path: directory }), [draftActions.setDirectory]);
    const creationModelPickerProps = React.useMemo<React.ComponentProps<typeof SessionModelPicker> | undefined>(() => {
        if (!creationProfile) return undefined;
        const hostCatalog = creationProfile.modelCatalog;
        const projection = hostCatalog ? hostCatalog.providerProjection : providerModelProjection.shownData;
        const savedProjection = !hostCatalog ? projection?.combinedProjection?.savedConnections : undefined;
        return {
            agentTargetKey: selectedBackendTargetKey,
            declarationContext: teamCredentialCatalog.declarationContext,
            purpose: !hostCatalog && readsAccountModelCatalog ? 'preference' : undefined,
            connectedServices: readsAccountModelCatalog ? undefined : modelCatalogConnectedServices,
            includeProviderConnectedAccounts: !readsAccountModelCatalog,
            sourceBrowse: !hostCatalog && providersFeatureEnabled ? { machineId: modelMachineId, serverId: capabilityServerId } : undefined,
            nativeModels: hostCatalog?.nativeModels ?? modelOptions,
            providerGroups: projection?.groups ?? [],
            hiddenNativeModelKeys,
            providerProjectionAuthoritative: hostCatalog !== undefined ? hostCatalog.providerProjection !== null : providerModelProjection.status === 'success',
            projectionError: hostCatalog ? null : providerModelProjection.error,
            projectionFailures: hostCatalog ? [] : providerModelProjection.refreshFailures,
            retryProjection: hostCatalog ? null : providerModelProjection.refresh,
            projectionApproval: hostCatalog ? null : providerModelProjection.pendingApproval,
            combinedProjection: hostCatalog ? undefined : projection?.combinedProjection,
            combinedProjectionRequested: hostCatalog ? false : providerModelProjection.combinedProjectionRequested,
            currentSelectionRecovery: savedProjection
                ? (savedProjection.status === 'success' ? projection?.currentSelectionRecovery ?? null : null)
                : projection?.currentSelectionRecovery ?? null,
            selected: pickerModelSelection,
            probe: hostCatalog ? undefined : modelOptionsProbeState,
            canEnterCustomNativeValue: supportsFreeformModelSelectionForSession(selectedUiAgentType, null),
            onSelect: selectCreationModel,
        };
    }, [modelCatalogConnectedServices, providersFeatureEnabled, capabilityServerId, modelMachineId, readsAccountModelCatalog, creationProfile, hiddenNativeModelKeys, modelOptions,
        modelOptionsProbeState, pickerModelSelection, providerModelProjection.shownData, providerModelProjection.error,
        providerModelProjection.pendingApproval, providerModelProjection.refresh, providerModelProjection.refreshFailures, providerModelProjection.status,
        providerModelProjection.combinedProjectionRequested,
        selectCreationModel, selectedBackendTargetKey, selectedUiAgentType, teamCredentialCatalog.declarationContext]);
    const modelPickerPresentation = React.useMemo<React.ComponentProps<typeof AgentInput>['modelPickerPresentation']>(() => {
        if (!pickerModelSelection) return undefined;
        const isTeamModel = isTeamCredentialProviderModelPickerValue(pickerModelSelection);
        const selectedTeam = isTeamModel ? pickerModelSelection : null;
        const selected = isTeamModel ? null : pickerModelSelection;
        if (selected && !isSessionModelRefSourceBound(selected)) return undefined;
        const picker = creationModelPickerProps;
        return {
            agentTargetKey: selectedBackendTargetKey,
            declarationContext: teamCredentialCatalog.declarationContext,
            nativeModels: picker?.nativeModels ?? modelOptions,
            providerGroups: creationProfile?.modelCatalog && !selectedConnectedAccount
                // A model just chosen keeps the name its list gave it while its own source is still being read.
                ? picker?.providerGroups ?? [] : selectedRouteProviderSources ?? providerModelProjection.shownData?.groups ?? [],
            hiddenNativeModelKeys,
            providerProjectionAuthoritative: creationProfile?.modelCatalog && !selectedConnectedAccount
                ? picker?.providerProjectionAuthoritative === true : selectedRouteProjection.status === 'success',
            providerProjectionFailed: selectedRouteProjection.status === 'error',
            selected,
            ...(selectedTeam ? {
                selectedTeamCredentialModel: selectedTeam,
                teamCredentialResources: teamCredentialCatalog.resources,
                teamCredentialDisplayNames: teamCredentialCatalog.displayNames,
                teamNameById: teamCredentialCatalog.teamNameById,
                homeNameByTeamId: teamCredentialCatalog.homeNameByTeamId,
                teamCredentialResourceStatusByKey: teamCredentialCatalog.resourceStatusByKey,
            } : {}),
            currentSelectionRecovery: picker?.currentSelectionRecovery ?? selectedRouteProjection.data?.currentSelectionRecovery,
            fallbackLabel: t('agentInput.model.unavailable'),
            fieldLabel: t('newSession.selectModelTitle'),
        };
    }, [creationModelPickerProps, creationProfile?.modelCatalog, hiddenNativeModelKeys,
        modelOptions, pickerModelSelection, selectedRouteProjection.data, selectedRouteProjection.status,
        selectedBackendTargetKey, selectedConnectedAccount, selectedRouteProviderSources, providerModelProjection.shownData, teamCredentialCatalog.declarationContext, teamCredentialCatalog.displayNames,
        teamCredentialCatalog.homeNameByTeamId, teamCredentialCatalog.resourceStatusByKey, teamCredentialCatalog.resources,
        teamCredentialCatalog.teamNameById]);

    const newSessionComposerReferenceSearchIsCurrent = newSessionComposerDocument.isReferenceSearchCurrent;
    const newSessionComposerReferenceHostRef = React.useRef<ComposerReferenceSearchHost | null>(null);
    const newSessionComposerReferenceHost = React.useMemo<ComposerReferenceSearchHost | null>(() => {
        const projection = currentProjectionInputs?.pluginProjectionV2 ?? null;
        if (
            selectedMachineId === null
            || projection === null
        ) {
            return null;
        }

        let host: ComposerReferenceSearchHost;
        host = {
            machineId: selectedMachineId,
            serverId: targetServerId,
            projection,
            pluginUiProjection: currentProjectionInputs!.pluginUiProjection,
            isCurrent: () => (
                newSessionComposerReferenceHostRef.current === host
                && newSessionComposerReferenceSearchIsCurrent()
            ),
        };
        return host;
    }, [
        currentProjectionInputs?.pluginProjectionV2,
        currentProjectionInputs?.pluginUiProjection,
        newSessionComposerReferenceSearchIsCurrent,
        selectedMachineId,
        targetServerId,
    ]);
    newSessionComposerReferenceHostRef.current = newSessionComposerReferenceHost;
    const newSessionComposerDropHost = React.useMemo<ComposerReferenceSearchHost | null>(() => (
        newSessionComposerReferenceHost ? {
            ...newSessionComposerReferenceHost,
            isCurrent: () => newSessionComposerReferenceHostRef.current === newSessionComposerReferenceHost
                && newSessionComposerDocument.isCurrent() && newSessionComposerPresentedRef.current,
        } : null
    ), [newSessionComposerDocument.isCurrent, newSessionComposerReferenceHost, newSessionLayoutPresented, newSessionRouteIsFocused]);

    React.useEffect(() => {
        setResumeSessionId(hydratedResumeSessionId);
    }, [hydratedResumeSessionId]);

    // Handle resumeSessionId param from the resume picker screen
    React.useEffect(() => {
        if (typeof resumeSessionIdParam !== 'string') {
            return;
        }
        setResumeSessionId(resumeSessionIdParam);
    }, [resumeSessionIdParam]);

    // Computed values
    const compatibleProfiles = React.useMemo(() => {
        return selectableProfiles.filter((profile) => isProfileCompatibleWithBackendTarget(profile, backendTarget));
    }, [selectableProfiles, backendTarget]);
    const selectedProfile = React.useMemo(() => {
        if (!selectedProfileId) {
            return null;
        }
        if (profileMap.has(selectedProfileId)) {
            const profile = profileMap.get(selectedProfileId)!;
            return isProfileEnabled(profile, profileEnabledById) ? profile : null;
        }
        return null;
    }, [profileEnabledById, selectedProfileId, profileMap]);

    const { chip: capabilitiesChip, skillSource: newSessionSkillSource } = useNewSessionCapabilitiesChip({
        draft: {
            machineId: selectedMachineId,
            directory: selectedPath,
            agentId: selectedUiAgentType,
            targetServerId,
            portableOnly: executionTarget?.kind === 'temporary_computer',
            sessionPlacement: sessionPlacement?.kind === 'in_place' && sessionPlacement.agent === 'controller'
                ? sessionPlacement : undefined,
            agentAcceptsUserMcp: selectedAgentMcpContext?.agentAcceptsUserMcp,
            selection: capabilitySelection,
            setSelection: setCapabilitySelection,
        },
        machineName: selectedMachineSentenceName ?? '',
        machineOnline: selectedMachineReachability === 'unknown' ? null : selectedMachineOnline,
    });

    const {
        selectedSecretIdByProfileIdByEnvVarName,
        setSelectedSecretIdByProfileIdByEnvVarName,
        sessionOnlySecretValueByProfileIdByEnvVarName,
        setSessionOnlySecretValueByProfileIdByEnvVarName,
        getSessionOnlySecretValueEncByProfileIdByEnvVarName,
        openSecretRequirementModal,
        prepareSecretPromptForProfileSelection,
        suppressNextSecretAutoPromptKeyRef,
        selectedSecretId,
        setSelectedSecretId,
        sessionOnlySecretValue,
        setSessionOnlySecretValue,
        activeSecretSource,
        secretRequirements,
        shouldShowSecretSection,
        resolveSavedSecretReference,
    } = useNewSessionSecretSelectionState({
        persistedDraft,
        selectedProfileId,
        selectedProfile,
        secretBindingsByProfileId,
        setSecretBindingsByProfileId,
        secrets,
        selectedMachineId,
        machineEnvPresence,
        setSelectedProfileId,
        router,
        navigation: navigation as any,
        routeBackendParams: buildBackendTargetRouteParams({
            agentType: agentTypeParam,
            backendTarget: backendTargetParam,
            backendTargetKey: backendTargetKeyParam,
            fallbackTarget: backendTarget,
        }),
        routeContextParams: buildSecretRequirementRouteParams({
            dataId: typeof dataId === 'string' ? dataId : undefined,
            draftId,
            selectedMachineId,
            targetServerId,
        }),
        secretIdParam: typeof secretIdParam === 'string' ? secretIdParam : undefined,
        secretSessionOnlyId: typeof secretSessionOnlyId === 'string' ? secretSessionOnlyId : undefined,
        secretRequirementResultId: typeof secretRequirementResultId === 'string' ? secretRequirementResultId : undefined,
    });

    const nativeCatalogAgentId = resolveNewSessionBehaviorAgentId({
        runtimeCarrierAgentId: selectedRuntimeCarrierAgentId,
        staticAgentId,
        agentType: selectedUiAgentType,
    });
    const nativeCatalogAgentLaunchParams = React.useMemo(() => {
        if (!nativeCatalogAgentId || effectiveAgentPluginSettingsReadiness?.ready === false || connectedAccountDefaultsStatus !== 'ready') return null;
        return () => {
            const settings = readSettings();
            const newSessionOptions = { ...(agentNewSessionOptions ?? {}), targetServerId };
            const extras = buildSpawnSessionExtrasFromUiState({
                agentId: nativeCatalogAgentId, settings, pluginSettings: effectiveAgentPluginSettings,
                machineId: selectedMachineId, resumeSessionId, newSessionOptions, sessionConfigOptionOverrides,
            });
            const probeContext = resolveNewSessionCapabilityProbeContext({
                backendTarget, runtimeCarrierAgentId: selectedRuntimeCarrierAgentId,
                modelId: modelMode,
                selectedProfileId,
                settings, pluginSettings: effectiveAgentPluginSettings, machineId: selectedMachineId,
                runtimeDescriptorV1: extras.runtimeDescriptorV1 === undefined ? undefined : RuntimeDescriptorV1Schema.parse(extras.runtimeDescriptorV1),
            });
            return {
                ...(probeContext?.capabilityParams ?? {}),
                environmentVariables: buildSpawnEnvironmentVariablesFromUiState({
                    environmentVariables: undefined,
                    agentId: nativeCatalogAgentId, settings, pluginSettings: effectiveAgentPluginSettings,
                    machineId: selectedMachineId, newSessionOptions,
                }) ?? {},
                ...(connectedServicesBindingsPayload ? { connectedServices: connectedServicesBindingsPayload } : {}),
            };
        };
    }, [agentNewSessionOptions, backendTarget, connectedAccountDefaultsStatus, connectedServicesBindingsPayload, effectiveAgentPluginSettings,
        effectiveAgentPluginSettingsReadiness?.ready, modelMode, nativeCatalogAgentId, resumeSessionId, selectedMachineId,
        selectedProfileId, selectedRuntimeCarrierAgentId, sessionConfigOptionOverrides, targetServerId]);
    const nativeCatalogProfile = selectedProfile;
    const nativeCatalogSecretChoices = nativeCatalogProfile
        ? selectedSecretIdByProfileIdByEnvVarName[nativeCatalogProfile.id] ?? {} : {};
    const nativeCatalogSessionOnlyValues = nativeCatalogProfile
        ? sessionOnlySecretValueByProfileIdByEnvVarName[nativeCatalogProfile.id] ?? {} : {};
    const nativeCatalogDefaultBindings = nativeCatalogProfile ? secretBindingsByProfileId[nativeCatalogProfile.id] ?? null : null;
    const nativeCatalogMachineEnv = Object.fromEntries(
        Object.entries(machineEnvPresence.meta ?? {}).map(([name, value]) => [name, Boolean(value?.isSet)]),
    );
    const nativeCatalogScopeKey = stableJsonStringify({
        workspace: newSessionComposerFileScope, agentId: nativeCatalogAgentId, backendTarget: operationalBackendTarget,
        accountScope: draftScope,
        launchInputs: { agentNewSessionOptions, backendTarget, connectedAccountDefaultsStatus,
            connectedServicesBindingsPayload, effectiveAgentPluginSettings, ready: effectiveAgentPluginSettingsReadiness?.ready,
            modelMode, resumeSessionId, selectedMachineId, selectedProfileId, selectedRuntimeCarrierAgentId,
            sessionConfigOptionOverrides, targetServerId },
        profile: nativeCatalogProfile, selectedSecrets: nativeCatalogSecretChoices,
        sessionOnlyValues: nativeCatalogSessionOnlyValues, defaultBindings: nativeCatalogDefaultBindings,
        machineEnv: nativeCatalogMachineEnv, connectedServicesIdentity: connectedServicesModelProbeCacheIdentity,
        projection: currentProjectionInputs?.pluginProjectionV2?.generation,
    });
    const nativeCatalogScope = React.useMemo(() => ({
        key: nativeCatalogScopeKey, workspace: newSessionComposerFileScope, agentId: nativeCatalogAgentId,
        backendTarget: operationalBackendTarget, accountScope: draftScope, launchParams: nativeCatalogAgentLaunchParams,
        profile: nativeCatalogProfile, selectedSecrets: nativeCatalogSecretChoices,
        sessionOnlyValues: nativeCatalogSessionOnlyValues, defaultBindings: nativeCatalogDefaultBindings,
        machineEnv: nativeCatalogMachineEnv, resolveSavedSecretReference,
    }), [nativeCatalogScopeKey, nativeCatalogAgentLaunchParams, resolveSavedSecretReference]);
    const preflightComposerCatalogSource = React.useMemo(() => {
        const scope = nativeCatalogScope;
        const buildLaunchParams = scope.launchParams;
        if (!scope.workspace || !scope.agentId || !buildLaunchParams) return undefined;
        return createPreflightComposerSuggestionCatalogSource({
            machineId: scope.workspace.machineId, serverId: scope.workspace.serverId,
            accountId: scope.accountScope?.serverId === scope.workspace.serverId ? scope.accountScope.accountId : null,
            agentId: scope.agentId, backendTarget: scope.backendTarget,
            capabilityParams: () => {
                const readiness = scope.profile ? resolveStrictV2ProfileSecretReadiness({
                    profile: scope.profile, defaultBindings: scope.defaultBindings, selectedSecretIds: scope.selectedSecrets,
                    sessionOnlyValues: scope.sessionOnlyValues, machineEnvReadyByName: scope.machineEnv,
                    resolveSavedSecretReference: scope.resolveSavedSecretReference,
                }) : { ok: true as const };
                if (!readiness.ok) throw new Error(`Pre-session profile unavailable (${readiness.reason})`);
                return {
                    ...buildLaunchParams(), cwd: scope.workspace!.rootPath, timeoutMs: NEW_SESSION_CAPABILITY_PROBE_TIMEOUT_MS,
                    ...('secretReferenceOverlay' in readiness && readiness.secretReferenceOverlay
                        ? { secretReferenceOverlay: readiness.secretReferenceOverlay } : {}),
                };
            },
        });
    }, [nativeCatalogScope]);
    const preflightComposerCatalogs = React.useSyncExternalStore(
        preflightComposerCatalogSource?.subscribe ?? subscribeAbsentPreflightCatalogs,
        preflightComposerCatalogSource?.getSnapshot ?? readAbsentPreflightCatalogs,
        preflightComposerCatalogSource?.getSnapshot ?? readAbsentPreflightCatalogs,
    );
    // All triggers continue through the canonical registry, including plugin references.
    const emptyAutocompleteSuggestions = React.useCallback(
        (query: string, signal: AbortSignal, onUpdate: AutocompleteSuggestionUpdate) => getSuggestions(null, query, {
            kinds: NEW_SESSION_COMPOSER_SUGGESTION_KINDS, serverId: targetServerId,
            accountLifetime: targetAccountLifetime,
            workspace: newSessionComposerFileScope, signal,
            composerReferenceHost: newSessionComposerReferenceHost,
            catalogs: preflightComposerCatalogs, loadCatalogs: preflightComposerCatalogSource?.read,
            skillSource: newSessionSkillSource,
            onUpdate,
        }),
        [newSessionComposerReferenceHost, newSessionComposerFileScope, preflightComposerCatalogs,
            preflightComposerCatalogSource, targetServerId, targetAccountLifetime, newSessionSkillSource],
    );

    // NOTE: we intentionally do NOT clear per-profile secret overrides when profile changes.
    // Users may resolve secrets for multiple profiles and then switch between them before creating a session.

    const {
        transcriptStorage,
        requestedTranscriptStorage,
        setTranscriptStorage,
        directUnavailable,
        hasUserSelectedTranscriptStorageRef,
    } = useNewSessionTranscriptStorageState({
        hydratedTempAuthoringDraft,
        hydratedPersistedAuthoringDraft,
        profileMap,
        selectedProfileId,
        newSessionDefaultPersistenceModeV1,
        newSessionDefaultPersistenceModeByTargetKeyV1,
        resolvedBackendTargets,
        agentType: agentPolicyType,
        selectedMachineId,
        computerStays: !managedMachineSelection && !cloudSelected && executionTarget?.kind !== 'temporary_computer',
        machine: selectedMachine,
        backendTarget,
        externalSessionsFeatureEnabled,
    });
    const nativeSandboxMachineIsolation = React.useMemo(
        () => readMachineIsolationV1(selectedMachine?.metadata),
        [selectedMachine?.metadata],
    );
    const isolationSnapshot = React.useMemo(() => readPresentedMachineIsolationPolicy(selectedMachine ?? null), [selectedMachine]);
    const {
        permissionMode,
        nativeSandbox,
        permissionModeForPersistence,
        permissionModeExplicit,
        permissionModeLock,
        allowedPermissionModes,
        permissionModeSource,
        handlePermissionModeChange,
    } = useNewSessionPermissionModeState({
        persistedPermissionModeExplicit: persistedDraft?.permissionModeExplicit,
        agentTarget: canonicalAgentTarget,
        agentType: agentPolicyType,
        sessionModeDescriptor: selectedBackendEntry?.agentCatalogEntry.sessionModeDescriptor,
        backendTarget,
        hydratedTempAuthoringDraft,
        hydratedPersistedAuthoringDraft,
        inheritedPermissionMode,
        enabledAgentIds,
        sessionDefaultPermissionModeByTargetKey,
        managedDefaults: managedSessionDefaults.read.context,
        machinePermissionCeiling: machinePolicyLimits?.permissionCeiling,
        machineIsolation: nativeSandboxMachineIsolation,
        machineIsolationPolicy: isolationSnapshot.status === 'ready' ? isolationSnapshot.policy : null,
        retainedNativeProfile: resumeSessionId.trim().length > 0,
        nativeSandboxAvailable: selectedRuntimeCarrierAgentId
            ? (currentProjectionInputs?.pluginProjectionV2?.agentsById[selectedRuntimeCarrierAgentId]?.capabilities?.nativeSandbox?.off
                ?? (isBundledAgentId(selectedRuntimeCarrierAgentId) ? getAgentCore(selectedRuntimeCarrierAgentId)?.nativeSandbox?.off : false)) === true
            : false,
    });
    // The names a source word uses come from the reads that decided the defaults (lab L11 vocabulary).
    const managedDefaultsProject = managedSessionDefaults.projectRead.data;
    const managedDefaultsTeamId = managedSessionDefaults.read.context?.primaryTeamId ?? null;
    const managedDefaultsTeamName = managedDefaultsProject?.teamName
        ?? (managedDefaultsTeamId ? teamCredentialCatalog.teamNameById[managedDefaultsTeamId] : undefined) ?? null;
    const inheritedSourceNames = React.useMemo(() => ({
        teamName: managedDefaultsTeamName,
        projectName: managedDefaultsProject?.source?.name ?? null,
        organization: managedSessionDefaults.read.context?.policyDefaults?.organization ?? null,
    }), [managedDefaultsTeamName, managedDefaultsProject?.source?.name, managedSessionDefaults.read.context?.policyDefaults?.organization]);
    const permissionModeAttribution = describeInheritedDefaultSource(permissionModeSource, inheritedSourceNames);

    const selectProfile = React.useCallback((profileId: string) => {
        prepareSecretPromptForProfileSelection(selectedProfileId);
        setSelectedProfileId(profileId);
    }, [prepareSecretPromptForProfileSelection, selectedProfileId, setSelectedProfileId]);

    const { onPressDefaultEnvironment, handleDeleteProfile } = useNewSessionProfileActions({
        setSelectedProfileId,
        selectedProfileId,
        defaultProfileId: startAsProject?.presetId ? DEFAULT_SESSION_PRESET_ID : null,
        deleteProfile: deleteAiLaunchProfile,
    });

    const [machinePickerDemanded, setMachinePickerDemanded] = React.useState(false);
    const onMachinePickerOpen = React.useCallback(() => {
        setMachinePickerDemanded(true);
    }, []);

    const {
        refreshMachineData,
        recentMachines,
        favoriteMachineItems,
        recentPaths,
        readRecentPaths,
    } = useNewSessionMachineRefreshState({
        focused: newSessionRouteIsFocused && newSessionLayoutPresented,
        capabilityServerId,
        selectedMachineId,
        selectedMachine,
        machines,
        recentMachinePaths: targetRecentMachinePaths,
        sessions: targetSessions,
        favoriteMachines,
        useEnhancedSessionWizard,
        prefetchCandidateMachines: machinePickerDemanded,
        refreshMachineEnvPresence,
    });

    /**
     * The one commit for "this exact Machine is the authoring target", with
     * optional Pool provenance. The default working directory is not supplied
     * here: the path owner decides whether this is a qualified target change and
     * therefore whether the authored folder may be reconciled at all.
     */
    // Every explicit replacement uses the creation owner's existing reviewed release.
    // Opening and dismissing a picker replaces nothing, so releases nothing.
    const commitExactMachineTarget = React.useCallback((target: Readonly<{
        serverId: string | null;
        machineId: string | null;
        poolId?: string;
    }>) => {
        const serverId = target.serverId;
        if (!serverId) return;
        releaseFailedCreationThenRef.current(() => {
            if (serverId === targetServerId) {
                markPlacementChosen();
                setSelectedMachineTarget({
                    machineId: target.machineId,
                    selectionOrigin: target.poolId ? { kind: 'machine_pool', poolId: target.poolId } : null,
                });
            }
            router.setParams({
                machineId: target.machineId ?? undefined,
                machinePoolId: target.poolId,
                spawnServerId: serverId,
                directory: undefined,
                path: undefined,
            });
        });
    }, [markPlacementChosen, router, setSelectedMachineTarget, targetServerId]);
    const selectHomeCloudController = React.useCallback(() => {
        commitExactMachineTarget({ serverId: targetServerId, machineId: null });
    }, [commitExactMachineTarget, targetServerId]);
    const chooseWorkflowMachine = React.useCallback((machineId: string) => {
        commitExactMachineTarget({ serverId: targetServerId, machineId });
    }, [commitExactMachineTarget, targetServerId]);
    const selectMachineTarget = React.useCallback((machine: Machine, serverId: string | null) => {
        commitExactMachineTarget({ serverId, machineId: machine.id });
    }, [commitExactMachineTarget]);
    const selectTemporaryComputer = React.useCallback((
        artifactTarget: Extract<NonNullable<typeof executionTarget>, { kind: 'temporary_computer' }>['artifactTarget'],
        workspace: Extract<NonNullable<typeof executionTarget>, { kind: 'temporary_computer' }>['workspace'],
        packageExpiresAt?: number,
    ) => {
        if (!targetServerId) return;
        void releaseFailedCreationThenRef.current(() => {
            markPlacementChosen();
            setTemporaryComputerTarget({
                serverId: targetServerId,
                artifactTarget,
                workspace,
                // Omitted is Never, the product default; only an explicit author
                // choice writes an absolute instant.
                ...(packageExpiresAt !== undefined ? { packageExpiresAt } : {}),
            });
            router.setParams({ machineId: undefined, machinePoolId: undefined, spawnServerId: targetServerId });
        });
    }, [markPlacementChosen, router, setTemporaryComputerTarget, targetServerId]);
    const selectManagedMachine = React.useCallback((draft: ManagedMachineSelectionDraft, serverId = targetServerId, options?: NewSessionData['managedMachineUseOptions']) => {
        // A stable Home identity is never a local server-profile routing id.
        if (!serverId || getServerProfileById(serverId)?.serverIdentityId !== draft.selection.homeId) return;
        releaseFailedCreationThenRef.current(() => {
            setManagedMachinePrewarm(options?.prewarmAccountId ? { draft, accountId: options.prewarmAccountId } : null);
            setManagedMachineSubmission(options?.send === true || options?.create === true
                ? { draft, createOnly: options.create === true } : null);
            managedDraftTouchedRef.current = true;
            setManagedMachineAcquisition(null);
            setManagedMachineTarget(draft, serverId);
            router.setParams({ machineId: undefined, machinePoolId: undefined, spawnServerId: serverId });
        });
    }, [router, setManagedMachineTarget, targetServerId]);
    // Read as the configurator opens, never subscribed: a drafted prompt makes its receipt "Create and start a session".
    const managedMachineStartsSession = React.useCallback(() =>
        (!cloudSelected || cloudSelection !== undefined) && promptStore.getPrompt().trim().length > 0,
    [cloudSelected, cloudSelection, promptStore]);
    const useManagedMachine = React.useCallback((draft: ManagedMachineSelectionDraft, options?: NewSessionData['managedMachineUseOptions']) => {
        selectManagedMachine(draft, undefined, options);
    }, [selectManagedMachine]);
    // Recovery beside a failed or empty Pool row calls straight into the existing owners: the
    // canonical Pool projection refresh and the existing Machine Pool settings route.
    const onRefreshMachinePools = React.useCallback((serverId: string) => {
        fireAndForget(
            invalidateMachinePoolProjection(serverId, { forceFeatures: true }),
            { tag: 'NewSessionScreen.refreshMachinePools' },
        );
    }, []);
    const onOpenMachinePoolSettings = React.useCallback((target: Readonly<{ serverId: string; poolId: string }>) => {
        router.push(`/(app)/settings/machines/pools/${encodeURIComponent(target.poolId)}?serverId=${encodeURIComponent(target.serverId)}`);
    }, [router]);
    // Presets live in the Machines collection (its "Presets" group).
    const onOpenMachinePresets = React.useCallback(() => {
        router.push('/(app)/settings/machines');
    }, [router]);
    // "Connect a machine…" opens the Add a machine flow sheet over the composer; the machine that joins comes back
    // through the one exact-target commit. Create one uses the picker's one-off owner in that same sheet.
    const onOpenAddMachine = React.useCallback(() => {
        presentMachineAddSheet({
            purpose: 'session',
            ...(targetServerId ? { serverId: targetServerId } : {}),
            onUseMachine: (machine) => commitExactMachineTarget({ serverId: machine.serverId, machineId: machine.machineId }),
            createConfiguration: targetServerId && temporaryComputerTargetBinding?.isCurrent() ? {
                serverId: targetServerId, accountId: temporaryComputerTargetBinding.accountId, preset: null,
                onUse: useManagedMachine, startsSession: managedMachineStartsSession(),
            } : undefined,
        });
    }, [commitExactMachineTarget, targetServerId, temporaryComputerTargetBinding, useManagedMachine, managedMachineStartsSession]);
    const selectMachinePoolTarget = React.useCallback((target: Readonly<{
        serverId: string;
        poolId: string;
        machineId: string;
    }>) => {
        commitExactMachineTarget(target);
    }, [commitExactMachineTarget]);
    const toggleFavoriteMachine = React.useCallback((machine: Machine) => {
        toggleFavoriteMachineId(machine.id);
    }, [toggleFavoriteMachineId]);
    const clearProfileRouteParam = React.useCallback(() => {
        const setParams = (navigation as any)?.setParams;
        if (typeof setParams === 'function') {
            setParams({ profileId: undefined });
            return;
        }
        navigation.dispatch({
            type: 'SET_PARAMS',
            payload: { params: { profileId: undefined } },
        } as never);
    }, [navigation]);

    const canSelectProfile = React.useCallback((profileId: string): boolean => {
        const profile = profileMap.get(profileId);
        if (!profile) {
            return false;
        }
        if (!isProfileEnabled(profile, profileEnabledById)) {
            return false;
        }
        // Keep profiles selectable when they still have structural backend support,
        // even if all compatible backends are currently logged out or undiscovered.
        return getCompatibleProfileBackendEntries(profile).length > 0;
    }, [getCompatibleProfileBackendEntries, profileEnabledById, profileMap]);

    const clearTeamCredentialModel = React.useCallback(() => { void draftActions.setModel({ kind: 'team', selection: null }); }, [draftActions.setModel]);
    const modelCatalogRefreshProbe = React.useMemo(() => mergeOptionPickerProbes([
        cliAvailabilityProbe,
        teamCredentialCatalog.probe,
    ]), [cliAvailabilityProbe, teamCredentialCatalog.probe]);
    const teamModels = React.useMemo<NonNullable<React.ComponentProps<typeof NewSessionEngineOptionDetail>['teamModels']>>(() => ({
        teamCredentialResources: teamCredentialCatalog.resources,
        teamCredentialDisplayNames: teamCredentialCatalog.displayNames,
        teamNameById: teamCredentialCatalog.teamNameById,
        homeNameByTeamId: teamCredentialCatalog.homeNameByTeamId,
        teamCredentialResourceStatusByKey: teamCredentialCatalog.resourceStatusByKey,
        teamCredentialCatalogCondition: teamCredentialCatalog.condition,
        selectedTeamCredentialModel,
        modelAttribution: modelIsManagedDefault ? { agentTargetKey: selectedBackendTargetKey,
            label: describeInheritedDefaultSource(modelSource, inheritedSourceNames) } : null,
        onSelectTeamCredentialModel: (selection) => { void selectDraftTeamModel(selection); },
        onSelectOtherModel: clearTeamCredentialModel,
    }), [clearTeamCredentialModel, inheritedSourceNames, modelIsManagedDefault, modelSource, selectDraftTeamModel, selectedBackendTargetKey, selectedTeamCredentialModel,
        teamCredentialCatalog.resourceStatusByKey, teamCredentialCatalog.homeNameByTeamId, teamCredentialCatalog.condition,
        teamCredentialCatalog.displayNames, teamCredentialCatalog.resources, teamCredentialCatalog.teamNameById]);
    const cloudAuthoringPlacement = React.useMemo(() => ({
        placement: sessionPlacement,
        ...(cloudSelection?.kind === 'resume'
            ? { providerSessionResume: { kind: 'provider_session.v1' as const, source: 'cloud' as const,
                providerSessionId: cloudSelection.providerSessionId } }
            : cloudSelection?.kind === 'environment' ? { providerEnvironment: cloudSelection.selection === undefined
                ? {} : { selection: cloudSelection.selection } } : {}),
        ...(cloudUsesCheckout ? { checkoutPath: selectedPath } : {}),
    }), [cloudSelection, cloudUsesCheckout, selectedPath, sessionPlacement]);
    // A Bot draft's face is drawn from the draft's own seed until another is chosen; birth carries the same seed.
    const hydratedInitialSessionFacts = hydratedTempAuthoringDraft?.initialSessionFacts ?? hydratedPersistedAuthoringDraft?.initialSessionFacts;
    const [isolationEdit, setIsolationEdit] = React.useState<Readonly<{
        key: string; value: 'directly' | undefined;
    }> | null>(null);
    const isolationOverride = isolationEdit?.key === approvalProfileDraftKey ? isolationEdit.value
        : hydratedTempAuthoringDraft?.isolationOverride ?? hydratedPersistedContentAuthoringDraft?.isolationOverride;
    const changeIsolationOverride = React.useCallback((value: 'directly' | undefined) => {
        setIsolationEdit({ key: approvalProfileDraftKey, value });
    }, [approvalProfileDraftKey]);
    const draftInitialSessionFacts = React.useMemo(
        () => withNewBotDraftFaceSeed(hydratedInitialSessionFacts, draftId),
        [hydratedInitialSessionFacts, draftId],
    );
    // The Home starts the cloud as soon as no computer does; the environment is a later step with its own requirement.
    const cloudHomeSelected = cloudSelected && selectsHomeCloudStart({ agentTarget: canonicalAgentTarget, selectedMachineId,
        managedMachineSelection, hostBoundMachineId, directoryKind: launchDirectoryKind, executionTarget, sessionPlacement });
    // A permission, mode or effort chosen here belongs to the Agent on screen, so the draft names that Agent with it.
    // A computer still to be made is set up for the Agent on screen, so a reload must not guess another one.
    // The Home starts exactly the Agent on screen, so its start names it too.
    const draftAgentTarget = authoredBackendTarget || cloudHomeSelected || permissionModeExplicit || Object.keys(authoredEngineOptions).length > 0
        || (managedMachineSelection && agentIsDeviceDefault && !poolMaySupplyLaunchRoute)
        ? canonicalAgentTarget : null;
    const {
        currentAuthoringDraft,
        buildCurrentAuthoringDraft,
        canCreate: canCreateFromAuthoring,
        buildCurrentPersistedDraft,
        persistDraftIfEnabled,
        persistCurrentDraftAndPause,
        pauseDraftPersistence,
        resumeDraftPersistence,
        disableDraftPersistence,
        draftPersistenceEnabled,
        draftPersistenceGenerationRef,
    } = useNewSessionScreenAuthoringState({
        getSessionName: sessionNameStore.getPrompt,
        getInstructionsDraft,
        getInstructionsPromptStack,
        initialSessionFacts: draftInitialSessionFacts,
        memoryEnabled: hydratedTempAuthoringDraft?.memoryEnabled ?? hydratedPersistedAuthoringDraft?.memoryEnabled,
        isolationOverride,
        sessionPlacement: projectFilesPlacement.localSessionPlacement,
        agentEnvironment: cloudSelected ? cloudAuthoringPlacement : undefined,
        approvalProfileId,
        multiProviderPoolId,
        authoringOrigin: persistedDraft?.authoringOrigin,
        automationDraft,
        automationFeatureEnabled,
        initialTriggers,
        hostBoundMachineId,
        selectedMachineId,
        targetServerId,
        executionTarget,
        managedMachineSelection,
        placementForPersistence,
        getManagedMachineAcquisition,
        temporaryComputerActivationRef: temporaryComputerTargetScope !== null
            ? targetScopedDraft?.temporaryComputerActivationRef
            : hydratedTempAuthoringDraft?.temporaryComputerActivationRef !== undefined
            ? hydratedTempAuthoringDraft.temporaryComputerActivationRef
            : hydratedPersistedAuthoringDraft?.temporaryComputerActivationRef,
        organizationPlacement: organizationPlacementState.placement,
        spaceMembership: organizationPlacementState.spaceMembership,
        access: launchAccess.access,
        primaryTeamId: launchAccess.primaryTeamId,
        accessForPersistence,
        projectContext,
        teamCredentialBindings,
        selectedMachine,
        selectedMachineSpawnReadiness,
        selectedPath: rememberedPath,
        directoryKind: chosenDirectoryKind,
        launchDirectoryKind,
        checkoutCreationDraft,
        checkoutForPersistence: { value: checkoutChoice },
        promptStore,
        staticAgentId,
        backendTarget: operationalBackendTarget,
        agentTarget: draftAgentTarget,
        transcriptStorage: requestedTranscriptStorage,
        // An inherited Project default stays omitted from the draft.
        selectedProfileId: authoredSelectedProfileId,
        authoredAgentChoice,
        keepRunningAsBot,
        resumeSessionId,
        permissionMode,
        modelSelection: modelSelectionForAuthoring,
        modelSelectionForPersistence: { value: modelSelectionForPersistence },
        engineOptionsInherited,
        permissionModeForPersistence,
        permissionModeExplicit,
        capabilitySelection,
        agentNewSessionOptions,
        settings: terminalSettings,
        effectiveWindowsRemoteSessionLaunchMode,
        windowsRemoteSessionLaunchModeOverride: selectedMachineId && windowsRemoteSessionLaunchModeOverride
            ? {
                machineId: selectedMachineId,
                mode: windowsRemoteSessionLaunchModeOverride,
            }
            : null,
        acpSessionModeId,
        sessionConfigOptionOverrides,
        automationRequestedByRoute,
        selectedSecretId,
        selectedSecretIdByProfileIdByEnvVarName,
        getSessionOnlySecretValueEncByProfileIdByEnvVarName,
        backendNewSessionOptionStateByTargetKey,
        composerAttachments: newSessionComposerDocument.attachments,
        placementCandidates: seededPlacementCandidates,
        placementProjectQuery,
        draftScope,
        draftId,
        launchUserAttemptId,
        restoringManagedDraft,
    });
    const selectSeededPlacement = React.useCallback((candidate: PluginUiSessionPlacementCandidateV1) => {
        try {
            router.setParams({
                spawnServerId: candidate.serverId,
                machineId: candidate.machineId,
                directory: candidate.rootPath,
            });
        } catch {
            return;
        }
        setSeededPlacementCandidates([]);
        setPlacementProjectQuery(null);
        // The unresolved choices belong to this draft. Clear them durably so
        // a remount or route detour cannot resurrect a choice already made.
        persistDraftIfEnabled({
            ...buildCurrentPersistedDraft(),
            targetServerId: candidate.serverId,
            selectedMachineId: candidate.machineId,
            selectedPath: candidate.rootPath,
            executionTarget: {
                kind: 'machine',
                target: {
                    serverId: candidate.serverId,
                    machineId: candidate.machineId,
                },
            },
            placementCandidates: [],
            placementProjectQuery: null,
        });
    }, [buildCurrentPersistedDraft, persistDraftIfEnabled, router]);
    const seededPlacementRows = useSessionPlacementCandidateRows(seededPlacementCandidates);
    // The folder chip's own picker lists the seeded saved projects first: one where-it-runs control.
    const seededPlacementChoices = React.useMemo(() => {
        if (placementProjectQuery && draftScope) return { query: placementProjectQuery, scope: draftScope, onSelect: selectSeededPlacement };
        return seededPlacementRows.length > 0 ? { rows: seededPlacementRows, onSelect: selectSeededPlacement } : undefined;
    }, [draftScope, placementProjectQuery, seededPlacementRows, selectSeededPlacement]);
    const effectiveCurrentAuthoringDraft = currentAuthoringDraft;
    const temporaryComputerLaunchBlock = React.useMemo(() => {
        // Same "is the Agent side even present" owner the picker uses; only the
        // creator producer differs, because this surface holds the exact model
        // selection a launch needs and the picker does not.
        const ready = resolveTemporaryComputerAgentCompatibility({
            catalogEntryPresent: selectedBackendEntry !== null,
            canonicalAgentTargetPresent: canonicalAgentTarget !== null,
            creatorReadinessProducerPresent: canonicalAgentTarget !== null
                && temporaryComputerCreator.isLaunchReady({
                    backendTargetKey: selectedBackendTargetKey,
                    agentTarget: canonicalAgentTarget,
                }),
        });
        return resolveTemporaryComputerLaunchBlock({
            ready,
            authoring: effectiveCurrentAuthoringDraft,
            selectedAgentProviderOwnedEnvironmentKeys,
            // A substituted producer publishes no gap vocabulary; an unexplained
            // "not ready" still blocks rather than opening the launch path.
            gaps: temporaryComputerCreator === composedTemporaryComputerCreator.dependencies
                ? composedTemporaryComputerCreator.readGaps()
                : [],
        });
    }, [
        canonicalAgentTarget,
        composedTemporaryComputerCreator,
        effectiveCurrentAuthoringDraft,
        selectedBackendEntry,
        selectedBackendTargetKey,
        selectedAgentProviderOwnedEnvironmentKeys,
        temporaryComputerCreator,
    ]);
    const selectedServerId = targetServerId;
    const selectNoFolder = React.useCallback(() => {
        void draftActions.setDirectory({ kind: 'managed' }).then(applied => {
            if (applied) announceAccessibilityMessage(t('newSession.folder.a11y.removed'));
        });
    }, [draftActions.setDirectory]);
    // No folder is a machine target's choice; a Temporary computer's endpoint chooses its folder.
    const offersNoFolder = executionTarget?.kind === 'machine' && !directoryIntentFixed;
    // The work this draft starts, for the isolation owner: the picker rows and the outcome line read the same kind.
    const isBotDraft = Boolean(effectiveCurrentAuthoringDraft.initialSessionFacts?.bot);
    const isolationWorkKind = resolveSessionSpawnIsolationWorkKind({ bot: isBotDraft });
    const managedProjectPlacement = projectFilesPlacement.managedProjectPlacement;
    const remoteWorkspacePlacement = useRemoteWorkspacePlacementPresentation(
        managedProjectPlacement,
        selectedMachineSentenceName,
    );
    const proposedIsolationOutcome = useMachineIsolationProposedOutcome(isolationSnapshot,
        isolationWorkKind, isolationOverride);
    const startsOnTemporaryComputer = executionTarget?.kind === 'temporary_computer';
    const sessionTargetPlace = React.useMemo(() => resolveSessionTargetPlace({
        startsElsewhere: cloudSelected || Boolean(managedMachineSelection || managedPlacementPreset) || startsOnTemporaryComputer,
        remoteWorkspace: remoteWorkspacePlacement.outcome, isolation: proposedIsolationOutcome,
    }), [cloudSelected, managedMachineSelection, managedPlacementPreset, startsOnTemporaryComputer, remoteWorkspacePlacement.outcome, proposedIsolationOutcome]);
    const getBackendEntryPlaceRefusal = React.useCallback((entry: ResolvedBackendCatalogEntry) =>
        describeAgentPlaceRefusal(getBackendEntryMachineAgent(entry), sessionTargetPlace), [getBackendEntryMachineAgent, sessionTargetPlace]);
    const {
        agentPickerOptions,
        agentPickerSelectedOptionId,
        handleAgentPickerSelect,
        handleAgentClick,
    } = useNewSessionAgentSelectionModelModeReconciliation({
        agentType: agentPolicyType,
        preflightModels,
        preflightModelsTargetKey,
        engineSelectionState: {
            selectBackendTarget: entry => { void draftActions.setAgent({ kind: 'target', backendTarget: entry.backendTarget }); },
            getEngineSelectionForTargetKey: engineSelectionState.getEngineSelectionForTargetKey,
            selectEngineSelection: (entry, selection) => { void draftActions.setAgent({ kind: 'picker', backendTarget: entry.backendTarget, selection }); },
        },
        selectedProfileId,
        profileMap,
        resolvedBackendEntries,
        machineAllowedAgentIds: machinePolicyLimits?.allowedAgents,
        getCompatibleProfileBackendEntries,
        isBackendEntrySelectable,
        getBackendEntryUnavailabilityReason,
        getBackendEntryPlaceRefusal,
        getBackendEntryPlacementAvailability,
        selectedBackendEntry,
        getBackendEntryMachineAgent,
        selectedMachineName: selectedMachineSentenceName,
        machineAgentsStatus: machineAgents.status,
        machineStartsOnSend: selectedMachineStartsOnSend,
        selectedBackendTargetKey,
        setBackendTarget,
        modelMode,
        modelSelection,
        modelSelectionV2,
        modelIsManagedDefault,
        canRetainModelSelection,
        setModelMode,
        acpSessionModeId,
        setAcpSessionModeId,
        sessionConfigOptionOverrides,
        setSessionConfigOptionOverrides,
        setEngineSelectionForBackendTarget,
        selectedMachineId,
        capabilityServerId,
        projectionCurrent,
        selectedPath: agentCatalogPath,
        favoriteModelSelections,
        setFavoriteModelSelections,
        favoriteBackendTargetKeys,
        setFavoriteBackendTargetKeys,
        initialAgentPickerView: readLastNewSessionAgentPickerView(accountSettingsScope),
        onRememberAgentPickerView: setLastNewSessionAgentPickerView,
        rememberEngineSelectionsEnabled: rememberEngineSelections,
        rememberedEngineSelectionsByScope: lastEngineSelectionsByScope,
        rememberedEngineSelectionServerId: capabilityServerId,
        onRememberEngineSelection: rememberEngineSelection,
        onExplicitBackendTargetSelection: clearBackendTargetRouteParamsAfterExplicitSelection,
        refreshProbe: modelCatalogRefreshProbe ?? null,
        modelMachineId: managedPresetId === null ? undefined : modelMachineId,
        providerProjection: readsAccountModelCatalog ? undefined : providerModelProjection,
        selectedNativeSourceLabel: connectedServicesNativeSourceLabel,
        includeSelectedConfiguredDefaultModel: includeConfiguredDefaultModel,
        teamModels,
        selectedConnectedServices: cloudModelDescriptor ? connectedServicesBindingsPayload : modelCatalogConnectedServices,
        selectedRuntimeDescriptor: cloudModelDescriptor,
    });

    const cloudCode: CloudCodePickerProps | undefined = managedMachineSelection || managedPlacementPreset
        || selectedMachine?.managedMachineRef || executionTarget?.kind === 'temporary_computer'
        ? {
            scope: targetAccountScopeResolution.kind === 'bound' ? targetAccountScopeResolution.scope : null,
            projects: [],
            selected: projectFilesPlacement.projectFilesOverride?.kind === 'git_clone'
                && projectFilesPlacement.projectFilesOverride.source && projectFilesPlacement.projectFilesOverride.branch
                ? { source: projectFilesPlacement.projectFilesOverride.source, branch: projectFilesPlacement.projectFilesOverride.branch,
                    ...(projectFilesPlacement.projectFilesOverride.gitAccount ? { gitAccount: projectFilesPlacement.projectFilesOverride.gitAccount } : {}),
                    ...(projectFilesPlacement.projectFilesOverride.gitHubApp ? { gitHubApp: projectFilesPlacement.projectFilesOverride.gitHubApp } : {}) } : null,
            selectedFolder: projectFilesPlacement.sessionPlacement?.kind !== 'in_place'
                ? projectFilesPlacement.sessionPlacement?.projectFilesSource ?? null : null,
            noFolderSelected: projectFilesPlacement.projectFilesOverride?.kind === 'none',
            onSelectRepository: choice => {
                if (choice.branch) projectFilesPlacement.selectCloudRepository({ source: choice.source, branch: choice.branch,
                    ...(choice.gitAccount ? { gitAccount: choice.gitAccount } : {}),
                    ...(choice.gitHubApp ? { gitHubApp: choice.gitHubApp } : {}) });
            },
            onSelectFolder: choice => projectFilesPlacement.selectCloudFolder(choice.source),
            onChangeBranch: projectFilesPlacement.selectCloudBranch,
            onSelectNoFolder: () => { projectFilesPlacement.selectCloudNoFolder(); selectNoFolder(); },
        } : undefined;
    const cloudUsesHome = cloudHomeSelected && homeCloudStorageAllowed;
    const cloudAccountMissing = connectedAccountDefaultsStatus === 'ready' && (cloudUsesHome
        ? cloudAccountChoice?.source !== 'connected' || cloudAccountChoice.selection !== 'profile'
        : cloudAccountDeclaration !== undefined && hostBoundMachineId === null && (cloudAccountChoice ?? { source: 'native' }).source === 'native');
    const cloudHomeName = targetServerId && homeCloudPlacementEligible && homeCloudStorageAllowed && !machinePlacementLocked
        && !remoteWorkspacePlacement.popover && !cloudUsesCheckout ? readHomeSentenceName(targetServerId) : null;
    const cloudControllerName = selectedMachineSentenceName ?? managedPlacementPresetRecord.state.value?.name
        ?? (cloudUsesHome ? cloudHomeName : null);
    // On its own as a field's value or in the chip, the Home reads as a name, not as a word in a sentence.
    const cloudStarterLabel = cloudUsesHome && cloudHomeName && targetServerId ? readHomeName(targetServerId) : cloudControllerName;
    const openCloudControllerSetup = React.useCallback(() => {
        if (!selectedMachineId || !targetServerId) return;
        const href = machinePageHref({ door: 'rail', target: { machineId: selectedMachineId, serverId: targetServerId }, page: 'agents' });
        navigateWithBlurOnWeb(() => router.push(href));
    }, [router, selectedMachineId, targetServerId]);
    const cloudScope = targetAccountScopeResolution.kind === 'bound' ? targetAccountScopeResolution.scope : null;
    const awaitingCloudController = Boolean(managedMachineSelection || managedPlacementPreset) && !selectedMachineId;
    const cloudControllerProps = React.useMemo<AgentCloudControllerProps>(() => ({
        hostedByHome: cloudUsesHome,
        machineId: selectedMachineId,
        machineName: cloudControllerName,
        scope: cloudScope,
        targetKey: selectedBackendTargetKey,
        controller: selectedMachineSpawnReadiness?.status ?? 'missing',
        awaitingWake: Boolean(managedWake),
        awaitingPreparation: awaitingCloudController,
        openAgentSetup: openCloudControllerSetup,
    }), [awaitingCloudController, cloudControllerName, cloudScope, cloudUsesHome, managedWake, openCloudControllerSetup, selectedBackendTargetKey,
        selectedMachineId, selectedMachineSpawnReadiness?.status]);
    const cloudObjectEnvironment = cloudUi?.environment.selection.kind === 'object';
    const cloudFieldsInlineInRemoteWorkspace = supportsDefaultCloudEnvironment || cloudObjectEnvironment;
    // The default environment's repository is the composer's folder: its GitHub origin, or the refusal in its place.
    const cloudDefaultRepository = React.useMemo(() => cloudDefaultUsesGitHub
        ? readCloudDefaultRepository(selectedPath, selectedMachineHomeDir, repoScmSnapshot?.repo ?? null, cloudDefaultOriginPolicy)
        : undefined, [cloudDefaultOriginPolicy, cloudDefaultUsesGitHub, repoScmSnapshot, selectedMachineHomeDir, selectedPath]);
    const cloudEnvironmentDiscovery = React.useMemo(() => {
        if (!cloudSelected || !cloudScope || !selectedMachineId || !cloudEnvironmentOptions) return undefined;
        const remotes = cloudEnvironmentOptions.repositoryFilter ? repoScmSnapshot?.repo.remotes : undefined;
        const origin = remotes?.find(remote => remote.name === 'origin') ?? remotes?.[0];
        const repositoryOrigin = resolveScmRemoteWebLink(origin?.fetchUrl ?? '')?.url;
        const credentialRef = readCloudEnvironmentCredentialRef(cloudEnvironmentOptions, connectedServicesBindingsPayload);
        return { serverId: cloudScope.serverId, accountId: cloudScope.accountId, machineId: selectedMachineId, repositoryOrigin, credentialRef };
    }, [cloudEnvironmentOptions, cloudScope, cloudSelected, connectedServicesBindingsPayload, repoScmSnapshot?.repo.remotes, selectedMachineId]);
    const cloudEnvironmentField = React.useMemo(() => cloudUi && !cloudResumeSessionId
        ? <AgentCloudEnvironmentFields key={selectedBackendTargetKey} environment={cloudUi.environment}
            savedId={cloudEnvironmentId} object={cloudEnvironmentFields} onSelection={setDeclaredCloudSelection} translate={translateCloud}
            agentName={agentLabel} discovery={cloudEnvironmentDiscovery} repository={cloudDefaultRepository} />
        : null, [agentLabel, cloudDefaultRepository, cloudEnvironmentDiscovery, cloudEnvironmentId, cloudEnvironmentFields,
        cloudResumeSessionId, cloudUi, selectedBackendTargetKey, setDeclaredCloudSelection, translateCloud]);
    const cloudPayerLabel = cloudUi ? readCloudPayerLabel(
        cloudUi.payer, cloudControllerName,
        readCloudEnvironmentFields(cloudUi.environment, cloudEnvironmentId, cloudEnvironmentFields),
        translateCloud,
    ) : null;
    // The Where step's footer says who runs it from which Machine; the line under the composer says only where and on whose
    // plan (providers-gaps r4 cl-step): each sentence has one place.
    const cloudOutcomeLabel = cloudUi ? readCloudPayerLabel(
        cloudUi.payer, null,
        readCloudEnvironmentFields(cloudUi.environment, cloudEnvironmentId, cloudEnvironmentFields),
        translateCloud,
    ) : null;
    const cloudAuthoring = resolveCloudWhereAuthoring(cloudSelection,
        cloudUi ? translateCloud(cloudUi.environment.requiredKey) : undefined);
    const cloudUnavailableLabel = cloudUi ? undefined : cloudAuthoring.reason ?? undefined;
    const cloudTitle = cloudUi ? translateCloud(cloudUi.destination.titleKey) : t('newSession.cloudWhere.inCloud');
    const cloudRepository = cloudDefaultRepository?.kind === 'github' ? cloudDefaultRepository.repository : null;
    const cloudRepositoryName = cloudRepository?.slice(cloudRepository.indexOf('/') + 1) ?? null;
    const cloudReadiness = React.useMemo(() => (
        <AgentCloudReadiness declaration={cloudUi} controllerProps={cloudControllerProps} translate={translateCloud}
            unavailableLabel={cloudUnavailableLabel} />
    ), [cloudControllerProps, cloudUi, cloudUnavailableLabel, translateCloud]);
    // A remote workspace's Where lists the cloud inline: its readiness and fields sit at the menu rows' inset.
    const cloudWhereInlineStyle = React.useMemo(() => ({ paddingHorizontal: theme.space.s12, paddingVertical: theme.space.s8,
        rowGap: theme.space.s8 }), [theme.space.s12, theme.space.s8]);
    const cloudWhere = React.useMemo<CloudWhereChoice | undefined>(() => cloudOffered ? {
        selected: cloudSelected,
        title: cloudTitle,
        listSubtitle: !cloudControllerName && !homeOffersCloud ? t('newSession.cloudWhere.controllerRequired')
            : cloudSelected && cloudControllerName && cloudRepositoryName
                ? t('newSession.cloudWhere.startedFromRepository', { machine: cloudControllerName, repository: cloudRepositoryName })
                : t('newSession.cloudWhere.runsInCloud', { agent: agentLabel }),
        readiness: cloudReadiness,
        environment: cloudEnvironmentField,
        payerLabel: cloudPayerLabel,
        label: cloudUi ? translateCloud(cloudUi.destination.labelKey) : t('newSession.cloudWhere.inCloud'),
        mark: cloudUi?.destination.mark === 'agent'
            ? <AgentIcon agentId={selectedBackendEntry?.agentId ?? null} size={ICON_SIZE.sm} />
            : <Icon name="cloud" size={ICON_SIZE.sm} />,
        controllerName: cloudStarterLabel,
        homeController: cloudHomeName ? {
            label: t('connectedServicesSettings.cloudWithoutComputer', { home: cloudHomeName }),
            selected: cloudUsesHome,
            onSelect: selectHomeCloudController,
        } : undefined,
        onSelect: () => selectCloudMode(true),
        onSelectMachine: () => selectCloudMode(false),
        content: <View style={cloudWhereInlineStyle}>
            <AgentCloudReadiness declaration={cloudUi} controllerProps={cloudControllerProps} translate={translateCloud}
                payerLabel={cloudPayerLabel ?? undefined} unavailableLabel={cloudUnavailableLabel} />
            {cloudFieldsInlineInRemoteWorkspace ? cloudEnvironmentField : null}
        </View>,
    } : undefined, [agentLabel, cloudOffered, cloudUi, cloudSelected, cloudControllerName, cloudStarterLabel, cloudControllerProps, cloudEnvironmentField,
        cloudFieldsInlineInRemoteWorkspace, cloudHomeName, cloudPayerLabel, cloudReadiness, cloudRepositoryName, cloudTitle, cloudUnavailableLabel,
        cloudUsesHome, homeOffersCloud, cloudWhereInlineStyle, selectCloudMode, selectHomeCloudController,
        selectedBackendEntry?.agentId, translateCloud]);
    const remoteWorkspaceCloudEnvironmentPopover = React.useMemo<Parameters<typeof useNewSessionInputPopovers>[0]['cloudEnvironment']>(() =>
        remoteWorkspacePlacement.popover && cloudSelected && cloudEnvironmentField && !cloudFieldsInlineInRemoteWorkspace ? {
            header: { title: t('newSession.cloudWhere.environment'), placement: 'label' },
            renderContent: cloudEnvironmentField,
            keyboardShouldPersistTaps: 'handled',
        } : undefined, [cloudEnvironmentField, cloudFieldsInlineInRemoteWorkspace, cloudSelected, remoteWorkspacePlacement.popover]);
    const cloudWhereChipLabel = cloudSelected
        ? [cloudUi ? translateCloud(cloudUi.destination.titleKey) : t('newSession.cloudWhere.inCloud'), cloudStarterLabel].filter(Boolean).join(' · ')
        : null;
    const { pathPopover: composerPathPopover, machinePopover, resumePopover } = useNewSessionInputPopovers({
        cloudWhere,
        resumeCloudWhere: cloudResumeById ? cloudWhere : undefined,
        cloudEnvironment: remoteWorkspaceCloudEnvironmentPopover,
        cloudCode: cloudSelected ? undefined : cloudCode,
        remoteWorkspaceWhere: remoteWorkspacePlacement.popover,
        isolationWorkKind,
        managedPlacementPreset,
        managedPlacementSourceLabel: managedPlacementPreset ? describeInheritedDefaultSource(managedPlacementSource, inheritedSourceNames) : null,
        machineInventory: useEnhancedSessionWizard ? undefined : {
            allowedServerIds: destinationServerIds,
            activeServerId: activeServerSource.activeServerId,
            refreshToken: activeServerSource.serverProfilesSignature,
            targetServerId,
            recentMachinePaths: targetRecentMachinePaths,
            favoriteMachineIds: favoriteMachines,
        },
        selectedMachine,
        selectedMachineId,
        selectedPath,
        setSelectedPath: setDraftPathWithAction,
        setDraftSelectedPath,
        noFolderSelected: launchDirectoryKind === 'managed',
        onSelectNoFolder: offersNoFolder && !cloudSelected ? selectNoFolder : undefined,
        placementCandidates: cloudSelected ? undefined : seededPlacementChoices,
        recentPaths,
        readRecentPaths,
        usePathPickerSearch,
        pathPickerSearchQuery,
        setPathPickerSearchQuery,
        favoriteDirectories,
        setFavoriteDirectories,
        machineGroups: serverScopedMachineGroups,
        selectedServerId,
        recentMachines,
        favoriteMachineItems,
        selectMachineTarget,
        toggleFavoriteMachine,
        useMachinePickerSearch,
        machinePoolGroups,
        machinePoolRequestKey: draftId,
        selectMachinePoolTarget,
        onRefreshMachines: refreshMachineData,
        onRefreshMachinePools,
        onOpenMachinePoolSettings,
        onOpenMachinePresets,
        onOpenAddMachine,
        onMachinePickerOpen,
        executionTarget,
        selectedManagedMachine: managedMachineSelection,
        onSelectManagedMachine: useManagedMachine,
        managedMachineStartsSession: managedMachineStartsSession,
        project: launchProject,
        temporaryComputerAvailability,
        temporaryComputerLaunchBlock,
        selectTemporaryComputer,
        targetServerId,
        externalSessionsFeatureEnabled,
        resumeSessionId: composerResumeSessionId,
        setResumeSessionId: cloudSelected ? setCloudResumeSessionId : setResumeSessionId,
        agentType: selectedUiAgentType,
        agentLabel,
        agentOptionState,
        pluginProjectionV2: currentProjectionInputs?.pluginProjectionV2 ?? null,
    });
    const composerResumePopover = cloudSelected && !cloudResumeById ? undefined : resumePopover;
    const automationPresetRead = managedPlacementPresetRecord.state;
    const buildAutomationAuthoringDraft = React.useCallback((automation: NewSessionAutomationDraft) => ({
        ...buildCurrentAuthoringDraft(automation),
        agentTarget: canonicalAgentTarget,
    }), [buildCurrentAuthoringDraft, canonicalAgentTarget]);
    const automationPreset = React.useMemo<NewSessionAutomationPreset | null>(() => {
        const selected = managedMachineSelection?.selection.kind === 'preset' ? managedMachineSelection.selection : null;
        const files = projectFilesPlacement.localSessionPlacement;
        const placement = !selected ? managedPlacementPreset
            : files?.kind === 'preset' ? files : { kind: 'preset' as const, homeId: selected.homeId, presetId: selected.id };
        return placement ? { placement, record: automationPresetRead.value ?? (automationPresetRead.error ? null : undefined) } : null;
    }, [automationPresetRead.error, automationPresetRead.value, managedMachineSelection, managedPlacementPreset, projectFilesPlacement.localSessionPlacement]);
    const newSessionAutomation = useNewSessionAutomationCreation({
        availability: automationAvailability,
        draft: automationDraft,
        setDraft: setAutomationDraft,
        accountLifetime: temporaryComputerTargetBinding,
        buildAuthoringDraft: buildAutomationAuthoringDraft,
        preset: automationPreset,
        startsFromYourDevices: automationPreset === null && selectedMachine != null && isMachineStartedOnlyByOwnDevices(selectedMachine),
        readComposer: newSessionComposerDocument.readCurrentDocumentSnapshot,
        composerDocument: newSessionComposerDocument,
        router,
    });
    openAutomationEditorRef.current = (automation) => newSessionAutomation.handoff(automation) === null;
    const onLaunchUserAttemptIdChange = React.useCallback((nextUserAttemptId: string | null) => {
        const normalized = typeof nextUserAttemptId === 'string' && nextUserAttemptId.trim().length > 0
            ? nextUserAttemptId.trim()
            : null;
        setLaunchUserAttemptId(normalized);
        const currentDraft = buildCurrentPersistedDraft();
        if (normalized) {
            persistDraftIfEnabled({ ...currentDraft, launchUserAttemptId: normalized });
            return;
        }
        const nextDraft = { ...currentDraft };
        delete nextDraft.launchUserAttemptId;
        persistDraftIfEnabled(nextDraft);
    }, [buildCurrentPersistedDraft, persistDraftIfEnabled]);
    actionOperationReconciliationCallbacksRef.current = {
        disableDraftPersistence,
        resetLaunchRequestId: onLaunchUserAttemptIdChange,
        onOperationFailure: (operation) => {
            Modal.alert(
                t('common.error'),
                resolveSessionSpawnNewOperationFailureMessage(operation),
            );
        },
    };
    const launchInstructionsDraft = getInstructionsDraft();
    const launchInstructionsPromptStack = getInstructionsPromptStack();
    const readLaunchIntentSignature = React.useCallback((preparedInstructions?: NewSessionPreparedInstructions) => buildNewSessionLaunchIntentSignature({
        draft: {
            ...effectiveCurrentAuthoringDraft,
            ...(managedMachineSelection ? { executionTarget: null } : {}),
            sessionName: sessionNameStore.getPrompt(),
            instructionsDraft: getInstructionsDraft(),
            promptStack: getInstructionsPromptStack(),
            ...preparedInstructions,
        },
        composerDocument: {
            text: promptStore.getPrompt(),
            structuredInputMentions: newSessionComposerDocument.structuredInputMentions,
            composerAttachments: newSessionComposerDocument.attachments,
        },
        selectedTeamCredentialModel: teamCredentialModelIntent,
        machineId: managedMachineSelection ? null : selectedMachineId,
        managedMachineSelection: managedMachineCreationIntent(managedMachineSelection),
        sourceContext: sourceContextState.sourceContext,
        spaceMembership: organizationPlacementState.spaceMembership,
        selectedSecretReferences: selectedSecretIdByProfileIdByEnvVarName,
        targetServerId: targetServerId ?? null,
    }), [
        effectiveCurrentAuthoringDraft,
        sessionNameStore,
        organizationPlacementState.spaceMembership,
        getInstructionsDraft,
        getInstructionsPromptStack,
        launchInstructionsDraft,
        launchInstructionsPromptStack,
        promptStore,
        newSessionComposerDocument.structuredInputMentions,
        newSessionComposerDocument.attachments,
        teamCredentialModelIntent,
        selectedMachineId,
        managedMachineSelection,
        sourceContextState.sourceContext,
        selectedSecretIdByProfileIdByEnvVarName,
        targetServerId,
    ]);
    const launchIntentPrompt = promptStore.getPrompt();
    const launchIntentName = sessionNameStore.getPrompt();
    const launchIntentSignature = React.useMemo(() => readLaunchIntentSignature(), [readLaunchIntentSignature, launchIntentPrompt, launchIntentName]);
    const previousLaunchIntentSignatureRef = React.useRef(launchIntentSignature);
    React.useEffect(() => {
        if (isCreating || previousLaunchIntentSignatureRef.current === launchIntentSignature) return;
        previousLaunchIntentSignatureRef.current = launchIntentSignature;
        if (launchUserAttemptId) onLaunchUserAttemptIdChange(null);
    }, [isCreating, launchIntentSignature, launchUserAttemptId, onLaunchUserAttemptIdChange]);
    const spawnBackendTarget = operationalBackendTarget;
    const existingTemporaryComputerActivationRef = temporaryComputerTargetScope !== null
        ? targetScopedDraft?.temporaryComputerActivationRef ?? null
        : hydratedTempAuthoringDraft?.temporaryComputerActivationRef !== undefined
        ? hydratedTempAuthoringDraft.temporaryComputerActivationRef
        : hydratedPersistedAuthoringDraft?.temporaryComputerActivationRef ?? null;

    type TemporarySubmission = NonNullable<HandleCreateSessionOptions['temporaryComputerSubmission']>;
    const [authorizeTemporaryComputerTeamAccess, setAuthorizeTemporaryComputerTeamAccess] = React.useState(false);
    const temporaryComputerTeamAccessForActivationRef = React.useRef(false);
    React.useEffect(() => {
        if (effectiveCurrentAuthoringDraft.executionTarget?.kind !== 'temporary_computer'
            || existingTemporaryComputerActivationRef !== null) {
            setAuthorizeTemporaryComputerTeamAccess(false);
        }
    }, [effectiveCurrentAuthoringDraft.executionTarget?.kind, existingTemporaryComputerActivationRef]);
    type TemporaryLocalLaunch = Readonly<{
        key: Awaited<ReturnType<typeof openRunnerActivationKeyCustody>>;
        staged: StagedRunnerAttachments | null;
        acquired: Awaited<ReturnType<typeof acquireRunnerArtifact>>;
        preparedAuthoring: Awaited<ReturnType<typeof prepareTemporaryComputerActivation>>['preparedAuthoring'] | null;
        submission: TemporarySubmission | null;
    }>;
    const temporarySubmissionRef = React.useRef<TemporarySubmission | null>(null);
    const temporaryLocalLaunchRef = React.useRef<TemporaryLocalLaunch | null>(null);
    const temporaryCreatorSettlementRef = React.useRef<TemporaryComputerCreatorSettlement | null>(null);
    const temporaryMaterializationSettlementRef = React.useRef<Readonly<{
        activationId: string;
        sessionId: string;
        run: () => Promise<void>;
    }> | null>(null);
    const temporaryPresentationAccountLifetimeRef = React.useRef<typeof accountLifetime>(null);
    if (existingTemporaryComputerActivationRef && temporaryPresentationAccountLifetimeRef.current === null) {
        temporaryPresentationAccountLifetimeRef.current = accountLifetime;
    }
    const temporaryComputerLaunchControlRef = React.useRef<TemporaryComputerLaunchController | null>(null);
    const prepareTemporaryComputerLaunchDraft = React.useCallback(async (input: Readonly<{
        sourceScope: NonNullable<typeof draftScope>;
        targetScope: NonNullable<typeof temporaryComputerTargetScope>;
        draftId: string;
    }>) => {
        // Flush the complete live authoring draft before freezing autosave. The
        // canonical cross-Home mover must read this value, not the last value
        // whose debounce happened to finish before Send.
        persistCurrentDraftAndPause(input.sourceScope);
        let resumableScope = input.sourceScope;
        let context: Awaited<ReturnType<typeof captureActionAccountContext>> | null = null;
        try {
            if (areServerAccountScopesEqual(input.sourceScope, input.targetScope)) {
                router.setParams({
                    draftServerId: input.targetScope.serverId,
                    draftAccountId: input.targetScope.accountId,
                });
                return;
            }
            const targetAccount = await captureActionAccountContext(input.targetScope.serverId);
            context = targetAccount;
            targetAccount.assertCurrent();
            if (targetAccount.accountId !== input.targetScope.accountId) throw new Error('runner_creator_scope_mismatch');
            const result = await moveNewSessionDraftToScope({
                sourceScope: input.sourceScope,
                targetScope: input.targetScope,
                draftId: input.draftId,
                target: {
                    transport: createApiSessionDraftsTransport({ request: targetAccount.request }),
                    cipher: createSessionDraftCipher({
                        accountStorage: async usage => {
                            targetAccount.assertCurrent();
                            const account = await resolveAccountScopedStorageContext(targetAccount.credentials, {
                                usage, request: targetAccount.request, readTransport: targetAccount.readTransport,
                                serverId: targetAccount.serverId, encryption: targetAccount.encryption, signal: targetAccount.invocationSignal,
                            });
                            targetAccount.assertCurrent();
                            return account;
                        },
                        getSessionContext: () => null,
                        randomBytes: getRandomBytes,
                    }),
                },
            });
            if (result.status === 'moved' || result.status === 'already_moved') {
                resumableScope = input.targetScope;
                pauseDraftPersistence(input.targetScope);
            }
            context.assertCurrent();
            if (result.status !== 'moved' && result.status !== 'already_moved') {
                throw new Error(`runner_creator_draft_move_${result.status}`);
            }
            router.setParams({
                spawnServerId: input.targetScope.serverId,
                draftServerId: input.targetScope.serverId,
                draftAccountId: input.targetScope.accountId,
            });
        } catch (error) {
            resumeDraftPersistence(resumableScope);
            throw error;
        } finally {
            context?.dispose();
        }
    }, [pauseDraftPersistence, persistCurrentDraftAndPause, resumeDraftPersistence, router]);
    const selectedTemporaryArtifact = React.useMemo(() => {
        const executionTarget = effectiveCurrentAuthoringDraft.executionTarget;
        if (executionTarget?.kind !== 'temporary_computer' || temporaryComputerAvailability.status !== 'available') {
            return null;
        }
        return temporaryComputerAvailability.artifacts.find(
            (candidate) => candidate.identity.target === executionTarget.artifactTarget,
        ) ?? null;
    }, [effectiveCurrentAuthoringDraft.executionTarget, temporaryComputerAvailability]);
    const persistTemporaryComputerActivationRef = React.useCallback((reference: NonNullable<NewSessionDraft['temporaryComputerActivationRef']>) => {
        if (!temporaryComputerTargetScope) return;
        writeTemporaryComputerActivationRefToRepository({
            scope: temporaryComputerTargetScope,
            draftId,
            activationRef: reference,
        });
    }, [draftId, temporaryComputerTargetScope]);
    const clearTemporaryComputerActivationRef = React.useCallback((activationId: string): boolean => {
        if (!temporaryComputerTargetScope) return false;
        const current = readNewSessionDraftFromRepository({ scope: temporaryComputerTargetScope, draftId });
        if (current?.temporaryComputerActivationRef?.activationId !== activationId) {
            return current?.temporaryComputerActivationRef == null;
        }
        writeTemporaryComputerActivationRefToRepository({
            scope: temporaryComputerTargetScope,
            draftId,
            activationRef: null,
        });
        return readNewSessionDraftFromRepository({ scope: temporaryComputerTargetScope, draftId })
            ?.temporaryComputerActivationRef?.activationId !== activationId;
    }, [draftId, temporaryComputerTargetScope]);
    const discardTemporaryLocalLaunch = React.useCallback(async (activationId: string) => {
        const local = temporaryLocalLaunchRef.current;
        const matchingLocal = local?.key.activationId === activationId ? local : null;
        const cleanupResults = await Promise.allSettled([
            matchingLocal?.acquired.cleanup() ?? Promise.resolve(),
            temporaryComputerTargetScope
                ? removeRunnerCreatorCustodyForActivation(temporaryComputerTargetScope, activationId)
                : matchingLocal?.staged?.cleanup() ?? Promise.resolve(),
        ]);
        const cleanupFailure = cleanupResults.find((result) => result.status === 'rejected');
        if (cleanupFailure?.status === 'rejected') throw cleanupFailure.reason;
        if (matchingLocal) temporaryLocalLaunchRef.current = null;
    }, [temporaryComputerTargetScope]);
    const prepareTemporaryActivation = React.useCallback(async (signal: AbortSignal) => {
        const submission = temporarySubmissionRef.current;
        const availability = temporaryComputerAvailability;
        const profile = targetServerProfile;
        if (!submission || !temporaryComputerTargetScope || !profile?.homeConnectionDescriptor || availability.status !== 'available' || !selectedTemporaryArtifact) {
            throw new Error('runner_activation_creator_unavailable');
        }
        if (!canonicalAgentTarget || !temporaryComputerCreator.isLaunchReady({
            backendTargetKey: selectedBackendTargetKey,
            agentTarget: canonicalAgentTarget,
        })) {
            throw new Error('team_credential_model_unselected');
        }
        // The exact Team model this readiness check just admitted is part of
        // the immutable submission (lane 13.04 §8 step 2).
        const submittedTeamCredentialModel = selectedTeamCredentialModel;
        const settlement = temporaryCreatorSettlementRef.current;
        if (!settlement) throw new Error('runner_creator_attachment_custody_unavailable');
        signal.throwIfAborted();
        // Allocate and verify the one activation-local identity before any
        // durable attachment bytes exist. The same Account index then owns
        // partial-stage recovery after a process interruption.
        // A preparation failure can happen before the public draft reference is
        // written. Recover its exact durable draft-scoped custody before minting
        // another activation identity; cleanup failure remains visible/retryable.
        const custody = await recoverAndCreateRunnerActivationKeyCustodyForDraft(
            temporaryComputerTargetScope,
            draftId,
        );
        let staged: StagedRunnerAttachments | null = null;
        let acquired: Awaited<ReturnType<typeof acquireRunnerArtifact>> | null = null;
        try {
            // Capture credential currentness before artifact acquisition can suspend.
            // The same context must still be current before using the acquired bytes.
            const context = await captureActionAccountContext(temporaryComputerTargetScope.serverId, signal);
            let prepared: Awaited<ReturnType<typeof prepareTemporaryComputerActivation>>;
            try {
                if (context.accountId !== temporaryComputerTargetScope.accountId) {
                    throw new RunnerCreatorRecipientAuthorityError('runner_creator_scope_mismatch');
                }
                await beginRunnerCreatorAttachmentStagingCustody({
                    scope: temporaryComputerTargetScope,
                    activationId: custody.activationId,
                    attachmentMessageLocalId: settlement.attachmentMessageLocalId,
                    firstTurnLocalId: settlement.firstTurnLocalId,
                    maxFileBytes: submission.maxFileBytes,
                });
                staged = await stageRunnerAttachments(submission.attachmentDrafts, {
                    maxFileBytes: submission.maxFileBytes,
                    onCustodyAcquired: (custodyFile) => recordRunnerCreatorStagingCustodyHandle({
                        scope: temporaryComputerTargetScope,
                        activationId: custody.activationId,
                        custodyFile,
                    }),
                    onStagedAttachment: ({ reviewedFile, custodyFile }) => recordRunnerCreatorStagedAttachmentCustody({
                        scope: temporaryComputerTargetScope,
                        activationId: custody.activationId,
                        reviewedFile,
                        custodyFile,
                    }),
                }, signal);
                signal.throwIfAborted();
                acquired = await acquireRunnerArtifact({ artifact: selectedTemporaryArtifact, signal });
                context.assertCurrent();
                const exactAccountSettings = await context.readSettings();
                // Every reviewed secret below belongs to the exact target
                // Account, not to whichever Account is currently in focus.
                const readReviewedSecret = await createRunnerCreatorSecretReader({
                    credentials: context.credentials,
                    scope: temporaryComputerTargetScope,
                });
                context.assertCurrent();
                const resolveReviewedSavedSecret = (ref: string) => resolveScopedSavedSecretReference(
                    temporaryComputerTargetScope, exactAccountSettings?.secrets ?? [], ref,
                );
                let reviewedAuthoring = { ...effectiveCurrentAuthoringDraft,
                    ...(selectedProfileId ? { profileId: selectedProfileId } : {}),
                    organizationPlacement: await prepareNewSessionSpaceMembership({
                        spaceMembership: organizationPlacementState.spaceMembership,
                        organizationPlacement: effectiveCurrentAuthoringDraft.organizationPlacement,
                        scope: temporaryComputerTargetScope, signal,
                    }) };
                const reviewedProfileId = reviewedAuthoring.profileId?.trim() ?? '';
                if (reviewedProfileId) {
                    const { profile: currentProfile, profiles: currentProfiles } = await readCurrentLaunchProfileForReview({
                        context, profileId: reviewedProfileId,
                        reviewedProfile: selectedProfile, signal,
                    });
                    const currentSecretBindings = projectCurrentSecretBindingsByProfileId(currentProfiles);
                    // Only here do values travel with the launch; choosing a Preset reads none.
                    // A failed read stays with the catalog and refuses the launch below.
                    if (currentSecretBindings[reviewedProfileId] || selectedSecretIdByProfileIdByEnvVarName[reviewedProfileId]) {
                        await refreshSavedSecretCatalog(temporaryComputerTargetScope).catch(() => undefined);
                        signal.throwIfAborted();
                        context.assertCurrent();
                    }
                    const sharedSecrets = getMaterializedSavedSecrets(temporaryComputerTargetScope);
                    const personalSecrets = exactAccountSettings?.secrets ?? [];
                    const launchSecrets = sharedSecrets.length === 0
                        ? personalSecrets
                        : [...personalSecrets, ...sharedSecrets];
                    const materializedProfile = materializeLaunchProfileEnvironment({
                        profile: currentProfile,
                        selectedAgentProviderOwnedEnvironmentKeys,
                        secrets: launchSecrets,
                        resolveSavedSecretReference: resolveReviewedSavedSecret,
                        defaultBindings: currentSecretBindings[reviewedProfileId] ?? null,
                        selectedSecretIds: selectedSecretIdByProfileIdByEnvVarName[reviewedProfileId] ?? {},
                        sessionOnlyValues: sessionOnlySecretValueByProfileIdByEnvVarName[reviewedProfileId] ?? {},
                        // Temporary computer has no pre-existing Machine environment.
                        machineEnvReadyByName: Object.fromEntries(
                            (currentProfile.envVarRequirements ?? []).map((requirement) => [requirement.name, false]),
                        ),
                        decryptSecretValue: readReviewedSecret,
                    });
                    if (!materializedProfile.ok) {
                        throw new LaunchProfileEnvironmentUnavailableError(materializedProfile.reason);
                    }
                    reviewedAuthoring = {
                        ...reviewedAuthoring,
                        environmentVariables: materializedProfile.environmentVariables,
                    };
                }
                context.assertCurrent();
                if (!selectedAgentMcpContext) throw new Error('runner_activation_agent_capabilities_unavailable');
                const mcpMaterial = await prepareRunnerMcpMaterial({ context,
                    capabilitySelection: reviewedAuthoring.capabilitySelection, ...selectedAgentMcpContext, signal });
                context.assertCurrent();
                // The installed generation comes from the chosen machine; its
                // matching exact listing comes from the qualified registry Actions,
                // so the sealed submission commits to those installed bytes. A
                // bundled Agent resolves to null: the Runner already carries it.
                const agentPluginDistribution = await temporaryComputerCreator
                    .resolveAgentPluginDistribution({ agentTarget: canonicalAgentTarget, signal });
                context.assertCurrent();
                prepared = await prepareTemporaryComputerActivation({
                    client: availability.client,
                    custody,
                    scope: temporaryComputerTargetScope,
                    credentials: context.credentials,
                    encryption: context.encryption,
                    draftId,
                    homeServerIdentityId: profile.homeConnectionDescriptor.homeServerIdentityId,
                    artifact: selectedTemporaryArtifact,
                    authoring: reviewedAuthoring,
                    composer: submission.composer,
                    reviewComments: RunnerPreparedAuthoringV1Schema.shape.reviewComments.parse(submission.reviewComments),
                    files: staged.reviewedFiles,
                    attachmentDestination: submission.attachmentDestination,
                    actionsSettings: normalizeActionsSettingsV1(exactAccountSettings?.actionsSettingsV1),
                    mcpMaterial,
                    selectedAgentProviderOwnedEnvironmentKeys,
                    agentPluginDistribution,
                    authorizeUnattendedTeamAccess: temporaryComputerTeamAccessForActivationRef.current,
                    signal,
                });
            } finally {
                context.dispose();
            }
            await writePreparedRunnerCreatorLaunchCustody({
                scope: temporaryComputerTargetScope,
                activationId: prepared.custody.activationId,
                preparedAuthoring: prepared.preparedAuthoring,
                // Frozen with the package: review binds exactly this choice.
                submittedTeamCredentialModel: submittedTeamCredentialModel,
                attachmentUpload: {
                    attachmentMessageLocalId: settlement.attachmentMessageLocalId,
                    firstTurnLocalId: settlement.firstTurnLocalId,
                    maxFileBytes: submission.maxFileBytes,
                    files: staged.custodyFiles,
                },
            });
            const local = {
                key: prepared.custody,
                staged,
                acquired,
                preparedAuthoring: prepared.preparedAuthoring,
                submission,
            } as const;
            temporaryLocalLaunchRef.current = local;
            return {
                request: prepared.request,
                acceptCreated: (projection: RunnerActivationProjectionV1) => acceptRunnerCreatorActivationBinding(temporaryComputerTargetScope, projection),
                createdOnDeviceLabel: resolveLocalDeviceLabel({
                    deviceName: Constants.deviceName,
                    platform: Platform.OS,
                }) ?? t('sessionDrafts.conflict.mine'),
                discard: async () => {
                    const cleanupResults = await Promise.allSettled([
                        acquired?.cleanup() ?? Promise.resolve(),
                        removeRunnerCreatorCustodyForActivation(temporaryComputerTargetScope, prepared.custody.activationId),
                    ]);
                    const cleanupFailure = cleanupResults.find((result) => result.status === 'rejected');
                    if (cleanupFailure?.status === 'rejected') throw cleanupFailure.reason;
                    if (temporaryLocalLaunchRef.current?.key.activationId === prepared.custody.activationId) {
                        temporaryLocalLaunchRef.current = null;
                    }
                },
            };
        } catch (error) {
            await removeRunnerCreatorCustodyForActivation(
                temporaryComputerTargetScope,
                custody.activationId,
            ).catch(() => undefined);
            await acquired?.cleanup().catch(() => undefined);
            throw error;
        }
    }, [
        canonicalAgentTarget,
        selectedAgentMcpContext,
        draftId,
        effectiveCurrentAuthoringDraft,
        selectedBackendTargetKey,
        organizationPlacementState.spaceMembership,
        selectedAgentProviderOwnedEnvironmentKeys,
        selectedProfile,
        selectedProfileId,
        selectedSecretIdByProfileIdByEnvVarName,
        selectedTeamCredentialModel,
        selectedTemporaryArtifact,
        sessionOnlySecretValueByProfileIdByEnvVarName,
        targetServerProfile,
        temporaryComputerAvailability,
        temporaryComputerCreator,
        temporaryComputerTargetScope,
    ]);
    const onTemporaryComputerMaterialized = React.useCallback(async (
        sessionId: string,
        materializedProjection: RunnerActivationProjectionV1,
    ) => {
        const settlement = temporaryCreatorSettlementRef.current;
        if (!temporaryComputerTargetScope) {
            throw new Error('runner_creator_materialization_custody_unavailable');
        }
        const activationId = materializedProjection.activationId;
        if (materializedProjection.state !== 'materialized'
            || materializedProjection.materialization?.sessionId !== sessionId) {
            throw new Error('runner_activation_binding_mismatch');
        }
        const presentMaterializedSession = settlement
            ? () => settlement.present(sessionId)
            : async () => {
                const result = await presentCreatedNewSession({
                    sessionId,
                    serverId: temporaryComputerTargetScope.serverId,
                    accountId: temporaryComputerTargetScope.accountId,
                    requestId: launchUserAttemptId ?? activationId,
                    router,
                    isStillActive: () => temporaryPresentationAccountLifetimeRef.current?.isCurrent() === true
                        && temporaryMaterializationSettlementRef.current?.activationId === activationId,
                });
                if (result !== 'opened') throw new Error(`created_new_session_presentation_${result}`);
            };
        const existingSettlement = temporaryMaterializationSettlementRef.current;
        if (existingSettlement) {
            if (existingSettlement.activationId !== activationId || existingSettlement.sessionId !== sessionId) {
                throw new Error('runner_creator_materialized_session_changed');
            }
            await presentMaterializedTemporaryComputerSessionAndContinueSettlement({
                present: presentMaterializedSession,
                settle: existingSettlement.run,
            });
            return;
        }
        const runSettlement = () => settlePersistedMaterializedTemporaryComputerSession({
            scope: temporaryComputerTargetScope,
            draftScope: temporaryComputerTargetScope,
            draftId,
            activationId,
            launchUserAttemptId,
            sessionId,
            projection: materializedProjection,
            present: async () => undefined,
            ...(settlement ? { complete: (uploaded) => settlement.complete(sessionId, uploaded) } : {}),
            beforeCleanup: async () => {
                temporaryCreatorSettlementRef.current = null;
                const matchingLocal = temporaryLocalLaunchRef.current?.key.activationId === activationId
                    ? temporaryLocalLaunchRef.current
                    : null;
                if (matchingLocal) temporaryLocalLaunchRef.current = null;
                await matchingLocal?.acquired.cleanup().catch(() => undefined);
            },
        });
        temporaryMaterializationSettlementRef.current = { activationId, sessionId, run: runSettlement };
        await presentMaterializedTemporaryComputerSessionAndContinueSettlement({
            present: presentMaterializedSession,
            settle: runSettlement,
        });
    }, [draftId, launchUserAttemptId, router, temporaryComputerTargetScope]);
    const onTemporaryComputerClosed = React.useCallback(async (closed: Readonly<{ activationId: string }>) => {
        temporaryCreatorSettlementRef.current?.reject();
        temporaryCreatorSettlementRef.current = null;
        if (temporaryMaterializationSettlementRef.current?.activationId === closed.activationId) {
            temporaryMaterializationSettlementRef.current = null;
        }
        await discardTemporaryLocalLaunch(closed.activationId);
        if (!clearTemporaryComputerActivationRef(closed.activationId) || !temporaryComputerTargetScope) {
            throw new Error('runner_creator_activation_reference_cleanup_failed');
        }
        resumeDraftPersistence(temporaryComputerTargetScope);
    }, [clearTemporaryComputerActivationRef, discardTemporaryLocalLaunch, resumeDraftPersistence, temporaryComputerTargetScope]);
    // Transport for an activation that already exists. New-launch eligibility —
    // the feature bit, artifact publication, Agent/broker intersection — decides
    // whether another launch may *start*; it must never make a live activation
    // unobservable or uncancelable, which would strand an open package.
    const temporaryComputerActivationTransport = React.useMemo(() => {
        if (!targetServerId || !targetServerProfile || !temporaryComputerTargetScope) return null;
        const activeRequest = createServerFetchAtEndpoint({
            endpointUrl: targetServerProfile.serverUrl,
            serverId: targetServerId,
        });
        return createRunnerActivationClient(createServerRequestForServerAccountScope({
            scope: temporaryComputerTargetScope,
            activeRequest,
        }));
    }, [targetServerId, targetServerProfile, temporaryComputerTargetScope]);
    /**
     * The one answer to "may this device act as the creator for this activation?".
     *
     * Creator custody is deliberately device-local and unsynchronized, so the
     * custody owner already decides it — by refusing to produce the prepared
     * authoring or the accepted binding. A device of the same Account that did
     * not create the package is an observer, not a failure: it inspects and
     * cancels, and the creator work is simply not available here. Translating
     * that one typed refusal into the controller's existing unavailable
     * vocabulary is what keeps a healthy launch from presenting as `failed` on
     * the second device.
     */
    const asCreatorUnavailable = React.useCallback(<T,>(
        dependency: 'review' | 'materialization',
        run: () => Promise<T>,
    ): Promise<T> => run().catch((error: unknown) => {
        if (error instanceof RunnerCreatorLaunchCustodyUnavailableError) {
            throw new TemporaryComputerLaunchDependencyUnavailableError(dependency);
        }
        throw error;
    }), []);
    const prepareTemporaryComputerReview = React.useCallback(
        async (projection: RunnerActivationProjectionV1, signal: AbortSignal): Promise<void> => {
            if (!temporaryComputerTargetScope || !temporaryComputerActivationTransport) {
                throw new TemporaryComputerLaunchDependencyUnavailableError('review');
            }
            const preparedAuthoring = await readPreparedRunnerCreatorLaunchCustody(temporaryComputerTargetScope, projection.activationId);
            const submittedTeamCredentialModel = await readSubmittedRunnerCreatorTeamCredentialModel(temporaryComputerTargetScope, projection.activationId);
            const expectedBinding = await readAcceptedRunnerCreatorActivationBinding(temporaryComputerTargetScope, projection.activationId, projection);
            const credentialSelection = await temporaryComputerCreator
                .resolveCredentialSelectionBinding({
                    projection,
                    preparedAuthoring,
                    submittedTeamCredentialModel,
                    client: temporaryComputerActivationTransport,
                    signal,
                });
            if (!credentialSelection) throw new TemporaryComputerLaunchDependencyUnavailableError('review');
            const context = await captureActionAccountContext(temporaryComputerTargetScope.serverId, signal);
            try {
                if (context.accountId !== temporaryComputerTargetScope.accountId) {
                    throw new TemporaryComputerLaunchDependencyUnavailableError('review');
                }
                const connectedServiceReviewBindings = await resolveRunnerConnectedServiceReviewBindingsV1({
                    bindings: preparedAuthoring.authoring.connectedServices ?? { v: 2, bindingsByServiceId: {} },
                    signal,
                });
                context.assertCurrent();
                await prepareAndStoreRunnerActivationReviewV1({
                    client: temporaryComputerActivationTransport,
                    projection,
                    expectedBinding,
                    preparedAuthoring,
                    credentialSelectionBinding: credentialSelection.binding,
                    reviewedProviderModel: credentialSelection.reviewedProviderModel,
                    displayFacts: credentialSelection.displayFacts,
                    credentials: context.credentials,
                    encryption: context.encryption,
                    ...(expectedBinding.endpointFactsRecipient.mode === 'e2ee' ? {
                        resolveAccountOwnerContent: async () => {
                            const { identity, accountMode } = await context.resolveAccountEncryption(signal);
                            context.assertCurrent();
                            return await resolveSessionOwnerContentForWrite({ credentials: context.credentials,
                                identity: identity ?? { mode: accountMode }, encryption: context.encryption, serverId: context.serverId });
                        },
                    } : {}),
                    connectedServiceReviewBindings,
                    readRetainedCustody: async () => {
                        try {
                            return await readReviewedRunnerCreatorLaunchCustody(
                                temporaryComputerTargetScope,
                                projection.activationId,
                            );
                        } catch {
                            return null;
                        }
                    },
                    // Retain the randomized sealed review before publication so a
                    // response-lost retry sends identical bytes and rejoins the
                    // server's exact idempotency identity.
                    retainPreparedCustody: async (custody) => await writeReviewedRunnerCreatorLaunchCustody({
                        scope: temporaryComputerTargetScope,
                        activationId: projection.activationId,
                        custody,
                    }),
                });
            } finally {
                context.dispose();
            }
        },
        [temporaryComputerActivationTransport, temporaryComputerCreator, temporaryComputerTargetScope],
    );
    const materializeTemporaryComputer = React.useCallback(
        async (projection: RunnerActivationProjectionV1) => {
            if (!temporaryComputerTargetScope || !temporaryComputerActivationTransport) {
                throw new TemporaryComputerLaunchDependencyUnavailableError('materialization');
            }
            const request = await getOrCreateRunnerMaterializationRequest({
                scope: temporaryComputerTargetScope,
                activationId: projection.activationId,
                projection,
                build: async (custody) => {
                    const materializationInput = await temporaryComputerCreator
                        .resolveMaterializationInput({ projection, custody });
                    if (!materializationInput) throw new TemporaryComputerLaunchDependencyUnavailableError('materialization');
                    const context = await captureActionAccountContext(temporaryComputerTargetScope.serverId);
                    try {
                        if (context.accountId !== temporaryComputerTargetScope.accountId) {
                            throw new TemporaryComputerLaunchDependencyUnavailableError('materialization');
                        }
                        const { identity, accountMode } = await context.resolveAccountEncryption();
                        const accountOwnerContent = await resolveSessionOwnerContentForWrite({ credentials: context.credentials,
                            identity: identity ?? { mode: accountMode }, encryption: context.encryption, serverId: context.serverId });
                        try {
                            context.assertCurrent();
                            return await buildRunnerMaterializationRequestV1({
                                projection,
                                custody,
                                credentials: context.credentials,
                                encryption: context.encryption,
                                accountOwnerContent,
                                requestRecipientEnvelopeProjection: async (accountId) => {
                                    context.assertCurrent();
                                    const response = await context.request(`/v1/user/${encodeURIComponent(accountId)}`);
                                    context.assertCurrent();
                                    return response;
                                },
                                ...materializationInput,
                            });
                        } finally {
                            accountOwnerContent.release?.();
                        }
                    } finally {
                        context.dispose();
                    }
                },
            });
            return temporaryComputerActivationTransport.materialize(request);
        },
        [temporaryComputerActivationTransport, temporaryComputerCreator, temporaryComputerTargetScope],
    );
    /**
     * The composer's own Send, registered by whichever panel owns submission.
     *
     * "Create new package" is a fresh submission, not a controller restart: the
     * closed activation already released this draft's creator settlement
     * custody, and only the Send owner allocates another one. A Home cloud
     * Start held for its account permission sends again the same way.
     */
    const temporaryComputerReplacementLaunchRef = React.useRef<(() => void) | null>(null);
    const registerTemporaryComputerReplacementLaunch = React.useCallback((send: () => void) => {
        temporaryComputerReplacementLaunchRef.current = send;
        return () => {
            if (temporaryComputerReplacementLaunchRef.current === send) {
                temporaryComputerReplacementLaunchRef.current = null;
            }
        };
    }, []);
    const requestComposerSend = React.useCallback(() => {
        temporaryComputerReplacementLaunchRef.current?.();
    }, []);
    const temporaryComputerLaunchInput: NewSessionTemporaryComputerLaunch['input'] = {
        client: temporaryComputerActivationTransport,
        requestReplacementLaunch: requestComposerSend,
        // The activation is owned by the *target* Home, not the Home the draft
        // is synchronized in. Waking on the draft Home would leave a cross-Home
        // launch permanently stale.
        serverId: targetServerId ?? null,
        draftId,
        draftLaunchOperationKey: temporaryComputerTargetScope
            ? `${serverAccountScopeKeySuffix(temporaryComputerTargetScope)}\u0000${draftId}`
            : undefined,
        existingPublicRef: existingTemporaryComputerActivationRef,
        // Send saves the temporary target before it can create an activation.
        recoverByDraftOnMount: targetScopedDraft?.executionTarget?.kind === 'temporary_computer',
        prepareActivation: prepareTemporaryActivation,
        persistPublicRef: persistTemporaryComputerActivationRef,
        prepareReview: (projection, signal) => asCreatorUnavailable(
            'review',
            () => prepareTemporaryComputerReview(projection, signal),
        ),
        materialize: (projection) => asCreatorUnavailable(
            'materialization',
            () => materializeTemporaryComputer(projection),
        ),
        onClaimed: async (claimed) => {
            if (!temporaryComputerTargetScope) {
                throw new TemporaryComputerLaunchDependencyUnavailableError('activation');
            }
            let expectedBinding;
            try {
                expectedBinding = await readAcceptedRunnerCreatorActivationBinding(
                    temporaryComputerTargetScope,
                    claimed.activationId,
                    claimed,
                );
            } catch (error) {
                // A device that never held this activation's signing key has
                // nothing to retire. Treating that as a failure is what turned
                // an otherwise healthy launch into a `failed` screen on every
                // other device of the same Account.
                if (error instanceof RunnerCreatorLaunchCustodyUnavailableError) return;
                throw error;
            }
            await retireRunnerActivationKeyCustodyAfterVerifiedClaim({
                scope: temporaryComputerTargetScope,
                expectedBinding,
                projection: claimed,
            });
        },
        onMaterialized: onTemporaryComputerMaterialized,
        onClosed: onTemporaryComputerClosed,
        onAbandoned: async () => {
            temporaryCreatorSettlementRef.current?.reject();
            temporaryCreatorSettlementRef.current = null;
            if (temporaryComputerTargetScope) resumeDraftPersistence(temporaryComputerTargetScope);
        },
    };
    const exportTemporaryComputerPackage = React.useCallback(async (projection: RunnerActivationProjectionV1) => {
        const profile = targetServerProfile;
        if (!projection || !profile?.homeConnectionDescriptor || !temporaryComputerTargetScope) return;
        const homeConnectionDescriptor = profile.homeConnectionDescriptor;
        const activationId = projection.activationId;
        const binding = await readAcceptedRunnerCreatorActivationBinding(temporaryComputerTargetScope, activationId, projection);
        let local = temporaryLocalLaunchRef.current;
        if (!local || local.key.activationId !== activationId) {
            let artifact = temporaryComputerAvailability.status === 'available'
                ? temporaryComputerAvailability.artifacts.find((candidate) => (
                    candidate.identity.product === projection.artifact.product
                    && candidate.identity.version === projection.artifact.version
                    && candidate.identity.sha256 === projection.artifact.sha256
                    && candidate.identity.target === projection.artifact.target
                )) ?? null
                : null;
            if (!artifact && temporaryComputerActivationTransport) {
                const exactAvailability = await temporaryComputerActivationTransport.listArtifacts(
                    undefined,
                    projection.artifact.version,
                );
                artifact = exactAvailability.artifacts.find((candidate) => (
                    candidate.identity.product === projection.artifact.product
                    && candidate.identity.version === projection.artifact.version
                    && candidate.identity.sha256 === projection.artifact.sha256
                    && candidate.identity.target === projection.artifact.target
                )) ?? null;
            }
            if (!artifact) throw new Error('runner_package_artifact_unavailable');
            const [key, acquired] = await Promise.all([
                openRunnerActivationKeyCustody(temporaryComputerTargetScope, activationId),
                acquireRunnerArtifact({ artifact }),
            ]);
            local = {
                key,
                staged: null,
                acquired,
                preparedAuthoring: null,
                submission: null,
            };
            // Reopened exports acquire the same verified artifact through the
            // canonical sink; retain that handle so acknowledged closure owns
            // its cleanup just like the first export.
            temporaryLocalLaunchRef.current = local;
        }
        const custody: RunnerActivationCustody = {
            scope: temporaryComputerTargetScope,
            key: local.key,
            binding,
        };
        await exportRunnerActivationPackage({
            ...local.acquired,
            custody,
            home: homeConnectionDescriptor,
            projection,
        });
    }, [targetServerProfile, temporaryComputerActivationTransport, temporaryComputerAvailability, temporaryComputerTargetScope]);
    const launchOnTemporaryComputer = React.useCallback(async (
        submission: TemporarySubmission,
        settlement: TemporaryComputerCreatorSettlement,
    ) => {
        temporaryComputerTeamAccessForActivationRef.current = authorizeTemporaryComputerTeamAccess;
        setAuthorizeTemporaryComputerTeamAccess(false);
        temporarySubmissionRef.current = submission;
        temporaryCreatorSettlementRef.current = settlement;
        temporaryMaterializationSettlementRef.current = null;
        temporaryPresentationAccountLifetimeRef.current = captureActiveServerAccountScopeLifetime();
        const controller = temporaryComputerLaunchControlRef.current;
        if (!controller) throw new TemporaryComputerLaunchDependencyUnavailableError('activation');
        await controller.start();
    }, [authorizeTemporaryComputerTeamAccess]);
    const temporaryComputerLaunch: NewSessionTemporaryComputerLaunch = {
        input: temporaryComputerLaunchInput,
        controlRef: temporaryComputerLaunchControlRef,
        scope: temporaryComputerTargetScope,
        committedTarget: executionTarget?.kind === 'temporary_computer' ? executionTarget : null,
        homeLabel: temporaryComputerTargetScope ? homeDisplayName(temporaryComputerTargetScope.serverId) : null,
        accountLabel: temporaryComputerTargetScope
            && temporaryComputerTargetScope.accountId !== activeDraftScope?.accountId
            ? temporaryComputerTargetScope.accountId : null,
        exportPackage: exportTemporaryComputerPackage,
        onActiveChange: setTemporaryComputerLaunchActive,
        // Embedded, there is no screen to leave: the page stays where it is.
        onLeave: embeddedInHost ? () => undefined : () => safeRouterBack({ router, navigation, fallbackHref: '/' }),
    };
    const launchPresentation = resolveNewSessionLaunchPresentation({
        temporaryComputerLaunchActive,
        isCreating,
        pendingLaunchAttempt,
    });

    const onManagedMachineAcquisitionChange = React.useCallback((next: ManagedMachineAcquisitionDraft | null) => {
        managedDraftTouchedRef.current = true;
        managedMachineAcquisitionRef.current = next;
        setManagedMachineAcquisition(next);
        // Persist the request identity before the Action may accept a paid resource.
        persistDraftIfEnabled(buildCurrentPersistedDraft());
    }, [buildCurrentPersistedDraft, persistDraftIfEnabled]);
    const managedEnrollmentWaiterRef = React.useRef<Readonly<{
        machineId: string;
        asleep?: boolean;
        joinedEarlier?: boolean;
        resolve: (settled?: 'away') => void;
        reject: (error: Error) => void;
        dispose: () => void;
    }> | null>(null);
    const settleManagedEnrollmentWaiter = () => {
        const waiter = managedEnrollmentWaiterRef.current;
        if (!waiter || selectedMachine?.id !== waiter.machineId) return;
        // A computer that only just joined comes online by itself; one from an earlier start may be away until a start wakes it.
        const away = waiter.asleep || waiter.joinedEarlier && selectedMachineReachability === 'unreachable';
        if (!away && (!projectionCurrent || effectiveAgentPluginSettingsReadiness?.ready === false)) return;
        managedEnrollmentWaiterRef.current = null;
        waiter.dispose();
        waiter.resolve(away ? 'away' : undefined);
    };
    const settleManagedEnrollmentWaiterRef = React.useRef(settleManagedEnrollmentWaiter);
    settleManagedEnrollmentWaiterRef.current = settleManagedEnrollmentWaiter;
    const onManagedMachineEnrolled = React.useCallback((machineId: string, signal: AbortSignal, options?: Readonly<{ waitForAgent?: boolean; asleep?: boolean; joinedEarlier?: boolean }>) => {
        if (signal.aborted) return Promise.reject(new Error('managed_creation_retired'));
        adoptManagedMachineTarget(machineId);
        if (options?.waitForAgent === false) return Promise.resolve();
        return new Promise<'away' | void>((resolve, reject) => {
            const onAbort = () => {
                const waiter = managedEnrollmentWaiterRef.current;
                if (waiter?.machineId !== machineId) return;
                managedEnrollmentWaiterRef.current = null;
                waiter.dispose();
                reject(new Error('managed_creation_retired'));
            };
            signal.addEventListener('abort', onAbort, { once: true });
            managedEnrollmentWaiterRef.current = {
                machineId, asleep: options?.asleep, joinedEarlier: options?.joinedEarlier, resolve, reject,
                dispose: () => signal.removeEventListener('abort', onAbort),
            };
            // On a second Send the computer is chosen and read already, and then nothing changes any more.
            settleManagedEnrollmentWaiterRef.current();
        });
    }, [adoptManagedMachineTarget]);
    React.useEffect(() => {
        settleManagedEnrollmentWaiterRef.current();
    }, [selectedMachine, selectedMachineReachability, projectionCurrent, effectiveAgentPluginSettingsReadiness]);
    React.useEffect(() => () => {
        const waiter = managedEnrollmentWaiterRef.current;
        managedEnrollmentWaiterRef.current = null;
        waiter?.dispose();
        waiter?.reject(new Error('managed_creation_retired'));
    }, []);

    const retireManagedMachineCreationDraft = React.useCallback(() => {
        managedDraftTouchedRef.current = true;
        setManagedMachineSubmission(null);
        setManagedMachinePrewarm(null);
        cancelManagedMachineTarget();
        setManagedMachineAcquisition(null);
    }, [cancelManagedMachineTarget]);

    const flushAuthoringDraft = React.useCallback(() => {
        // A Send without a message keeps its draft too: it holds the attempt a Retry after a reload goes on with.
        persistDraftIfEnabled(buildCurrentPersistedDraft(), 'launchInterrupted');
    }, [buildCurrentPersistedDraft, persistDraftIfEnabled]);

    const [cloudConsentRefusal, setCloudConsentRefusal] = React.useState<{
        scope: ServerAccountScope;
        account: QualifiedConnectedAccountRef;
        reason: string;
        isHeldDraft: () => boolean;
    } | null>(null);
    const chosenCloudAccountId = cloudAccountChoice?.source === 'connected' && cloudAccountChoice.selection === 'profile'
        ? cloudAccountChoice.profileId : null;
    const cloudService = cloudAccountDeclaration?.service;
    const activeCloudConsentRefusal = cloudUsesHome && cloudService && cloudConsentRefusal
        && areServerAccountScopesEqual(cloudScope, cloudConsentRefusal.scope)
        && cloudConsentRefusal.account.accountId === chosenCloudAccountId
        && buildQualifiedPluginContributionKey(cloudConsentRefusal.account.service) === buildQualifiedPluginContributionKey(cloudService)
        ? cloudConsentRefusal : null;
    const homeCloudConsent = useHomeCloudConsent(activeCloudConsentRefusal?.scope, activeCloudConsentRefusal?.account ?? null, 'start');
    const showHomeCloudConsent = (scope: ServerAccountScope, reason: string, isHeldDraft: () => boolean) => {
        if (!cloudService || !chosenCloudAccountId || !areServerAccountScopesEqual(cloudScope, scope)) return false;
        setCloudConsentRefusal({ scope, account: { service: cloudService, accountId: chosenCloudAccountId }, reason, isHeldDraft });
        return true;
    };

    const {
        handleCreateSession,
        launchPreparationFailure,
        newSessionAfterSendMode,
        handOffLaunchToBackground,
        providerLaunchError,
        agentLaunchRefusal,
        startFailureLine,
        profileLaunchFailure,
        retryProviderLaunch,
        useOwnAccountForThisStart,
        managedMachineCreationProgress,
        retainedManagedMachine,
        retryManagedMachineCreation,
        retryManagedMachineSetup,
        continueWithoutManagedMachineSetup,
        releaseFailedCreationThen,
        cancelManagedMachineCreation,
    } = useNewSessionCreateSessionAction({
        teamCredentialPresentation,
        sharedModelConnection,
        managedDefaultsContext: creationDefaultsContext,
        managedDefaultsUnavailable: managedSessionDefaults.projectRead.data?.unavailableDefaults,
        managedDefaultsAuthoredChoices: {
            ...(placementForPersistence.placementExplicit === true && placementForPersistence.executionTarget?.kind === 'machine'
                ? { executionTarget: placementForPersistence.executionTarget.target } : {}),
            ...(placementForPersistence.placementExplicit === true && effectiveCurrentAuthoringDraft.sessionPlacement
                ? { sessionPlacement: effectiveCurrentAuthoringDraft.sessionPlacement } : {}),
        },
        onStartAnother: input?.onStartAnother,
        authoringOrigin: persistedDraft?.authoringOrigin,
        spaceMembership: organizationPlacementState.spaceMembership,
        targetAccountScope: temporaryComputerTargetScope,
        flushComposerInput: newSessionComposerDocument.flushComposerInput,
        flushAuthoringDraft,
        draftId,
        router,
        selectedMachineId,
        selectedPath: cloudUsesManagedDirectory ? '' : rememberedPath,
        managedMachineSelection,
        managedMachineAcquisition,
        managedMachinePrewarm,
        onManagedMachineAcquisitionChange,
        onManagedMachineEnrolled,
        onManagedMachineDeleteRequested: retireManagedMachineCreationDraft,
        directoryKind: launchDirectoryKind,
        inheritsPresetDirectory,
        permissionModeExplicit,
        modelSelectionForPersistence,
        engineOptionsInherited,
        startDefaultsLeaveOpen: previewStart?.ok ? { agent: previewStart.provenance.target === 'account',
            model: previewStart.provenance.model === 'none' } : undefined,
        transcriptStorageExplicit: hasUserSelectedTranscriptStorageRef.current,
        getRequestedPath: cloudUsesManagedDirectory ? undefined : getRequestedPath,
        selectedMachine,
        setIsCreating,
        setIsResumeSupportChecking,
        checkoutCreationDraft: cloudSelected ? null : checkoutUnread ? checkoutChoice : checkoutCreationDraft,
        transcriptStorage,
        pluginSettings: effectiveAgentPluginSettings,
        pluginSettingsReadiness: effectiveAgentPluginSettingsReadiness,
        selectedProfileId,
        profileMap,
        recentMachinePaths,
        requireConnectedAccountDefaultsReady,
        onHomeCloudAccountRequired: cloudAccountMissing ? openCloudAccountPicker : undefined,
        onHomeCloudConsentRequired: showHomeCloudConsent,
        teamCredentialModelReady: teamCredentialModelRequirement.ready,
        agentType: selectedUiAgentType,
        presentConnectedAccountPoolFailure,
        authoredConnectedServices,
        poolLaunchSelection: poolChoiceMayApply ? {
            hasExplicitBindings,
            suppliesLaunchRoute: poolMaySupplyLaunchRoute,
            defaultPoolId: poolSettings?.defaultMultiProviderPoolIdV1,
            clear: () => changeMultiProviderPool(null),
            manage: poolSettingsAtActiveScope ? openMultiProviderPoolSettings : undefined,
        } : undefined,
        staticAgentId,
        runtimeCarrierAgentId: selectedRuntimeCarrierAgentId,
        backendTarget,
        spawnBackendTarget,
        executionRunsEnabled,
        permissionMode,
        modelMode,
        acpSessionModeId: launchSessionModeId,
        sessionConfigOptionOverrides,
        preflightModels,
        preflightModelsTargetKey,
        preflightSessionModes,
        promptStore,
        getSessionName: sessionNameStore.getPrompt,
        setSessionPrompt,
        resumeSessionId: cloudSelected ? '' : resumeSessionId,
        agentNewSessionOptions,
        currentAuthoringDraft: effectiveCurrentAuthoringDraft,
        getInstructionsDraft,
        getInstructionsPromptStack,
        capabilitySelection,
        windowsRemoteSessionLaunchModeOverride,
        machineEnvPresence,
        secretBindingsByProfileId,
        selectedSecretIdByProfileIdByEnvVarName,
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName,
        selectedMachineCapabilities,
        targetServerId,
        allowedTargetServerIds,
        daemonMergedProjectionInputs: currentProjectionInputs,
        resolvedSettingsAllowedServerIds: resolvedSettingsTarget.allowedServerIds,
        draftScope,
        temporaryComputerTargetScope,
        prepareTemporaryComputerLaunchDraft,
        disableDraftPersistence,
        onLaunchAttemptChange: setPendingLaunchAttempt,
        launchIntentSignature,
        readLaunchIntentSignature,
        launchUserAttemptId,
        onLaunchUserAttemptIdChange,
        onLaunchApprovalPending: launchApproval.request,
        sourceContext: sourceContextState.sourceContext,
        temporaryComputerLaunch: launchOnTemporaryComputer,
    });
    const {
        profilesGroupTitles,
        getProfileDisabled,
        getProfileSubtitleExtra,
        onPressProfile,
    } = useNewSessionProfileSelectionPresentation({
        profileIdParam,
        selectedProfileId,
        setSelectedProfileId,
        selectProfile,
        canSelectProfile,
        profileAvailabilityById,
        profileLaunchFailure,
        clearProfileRouteParam,
    });
    const launchHandOffRef = input?.launchHandOffRef;
    React.useLayoutEffect(() => {
        if (!launchHandOffRef) return;
        launchHandOffRef.current = handOffLaunchToBackground;
        return () => { if (launchHandOffRef.current === handOffLaunchToBackground) launchHandOffRef.current = null; };
    }, [handOffLaunchToBackground, launchHandOffRef]);
    releaseFailedCreationThenRef.current = releaseFailedCreationThen;

    // Send needs both contracts: a published artifact for the chosen platform
    // (eligibility) and an exact, current, compatible Team credential provider
    // model for the selected Agent (readiness). Launching without the second
    // would create a Session whose first real Provider request has no broker
    // authority, which the endpoint cannot recover from.
    const temporaryComputerTargetReady = effectiveCurrentAuthoringDraft.executionTarget?.kind !== 'temporary_computer'
        || (temporaryComputerAvailability.status === 'available'
            && selectedTemporaryArtifact !== null
            && temporaryComputerLaunchBlock === null);
    // Admission, the status line and recovery all consume the exact selected credential's
    // canonical state. Picker eligibility deliberately permits signed-out executables.
    const requiresLocalAgent = !cloudSelected || cloudUi?.readiness.kind === 'native';
    const composerMachineName = selectedMachineSentenceName ?? getMachineSentenceName(selectedMachine);
    const startInstallsAgent = useStartInstallsAgent({ agent: requiresLocalAgent ? selectedCredentialMachineAgent ?? null : null,
        machine: selectedMachine ?? null, serverId: targetServerId, accountId: temporaryComputerTargetScope?.accountId ?? null });
    const requestComposerPicker = React.useCallback((kind: 'model' | 'folder') => {
        setComposerPickerRequest({ kind, key: randomUUID() });
    }, []);
    const agentPlaceRefusal = describeAgentPlaceRefusal(selectedCredentialMachineAgent, sessionTargetPlace);
    const agentStartBlock = React.useMemo(() => requiresLocalAgent && selectedMachineId ? resolveAgentSessionStartBlockLine({
        agent: selectedCredentialMachineAgent ?? null, startInstallsAgent,
        machineName: composerMachineName,
        onSetUp: targetServerId === null ? undefined : (agent) => showAgentSetupSheet({ agent, serverId: targetServerId, machineId: selectedMachineId, machineName: composerMachineName }),
        connectedServicesRecoveryAction,
        placeRefusal: agentPlaceRefusal ? { text: agentPlaceRefusal, onChooseAgent: () => requestComposerPicker('model') } : null,
    }) : null, [requiresLocalAgent, selectedMachineId, selectedCredentialMachineAgent, startInstallsAgent, composerMachineName, targetServerId, connectedServicesRecoveryAction,
        agentPlaceRefusal, requestComposerPicker]);
    const agentLaunchBlockedReason = resolveAgentLaunchBlockedReasonForNewSession({
        backendTarget, selectedBackendEntry, projectionPhase: daemonMergedProjection.phase,
        acpCatalog: acpCatalog?.catalog ?? null, agentLabel, selectedCredentialMachineAgent,
        machineAgentsStatus: machineAgents.status, machineAgentsFailure: machineAgents.failure, agentStartBlock, startInstallsAgent,
        requiresLocalAgent,
        resolvedHostAgentTargetKey: creationProfile?.modelCatalog ? creationProfile.agentTargetKey : null,
    });
    const selectedMachineMissing = useMachineMissing(targetServerId ?? null, selectedMachineId);
    const createAdmission = resolveNewSessionCreateAdmission([
        { ready: !profileLaunchFailure, reason: profileLaunchFailure?.message ?? null },
        teamCredentialModelRequirement,
        resolveNewSessionTargetRequirement({
            ready: canCreateFromAuthoring || cloudUsesHome,
            hasTarget: Boolean(selectedMachineId || managedMachineSelection),
            hasMachine,
            needsFolder: launchDirectoryKind !== 'managed' && !selectedPath.trim(),
            newComputer: managedMachineSelection !== null,
            machineMissing: selectedMachineMissing,
            placedPresetReason: managedPlacementPreset && !managedMachineSelection
                ? t('newSession.reviewPresetToStart', { name: managedPlacementPresetRecord.state.value?.name ?? t('managedMachines.picker.newMachine') })
                : null,
            translate: t,
        }),
        resolveNewSessionAttachmentsRequirement({ readiness: newSessionComposerDocument.attachmentReadiness,
            unavailableReason: label => `${label} · ${t('common.unavailable')}` }),
        { ready: !cloudSelected || cloudAuthoring.ready, reason: cloudAuthoring.reason },
        { ready: !cloudHomeSelected || homeCloudStorageAllowed, reason: t('newSession.cloudWhere.controllerRequired') },
        { ready: !cloudAccountMissing, reason: t('projects.sources.chooseAccount') },
        { ready: cloudSelected || inheritsPresetDirectory || directoryPreflight.ready,
            reason: directoryPreflight.code === 'invalid_directory' ? t('errors.permissionDenied')
                : directoryPreflight.code ? t('newSession.requesterFoldersFailed') : t('common.loading') },
        { ready: (poolMaySupplyLaunchRoute && !authoredBackendTarget)
            || backendTarget.kind !== 'backend' || !backendTarget.configuredBackendId || acpCatalogReady,
            reason: agentLaunchBlockedReason ?? `${t('settings.acpCatalog')} · ${t('common.unavailable')}` },
        // What follows judges the Agent on screen, which nobody chose and which may still change.
        { ready: !awaitsDefaultAgent, reason: null, awaitsAgent: true },
        resolveNewSessionCredentialDefaultsRequirement({ status: poolMaySupplyLaunchRoute ? 'ready' : connectedAccountDefaultsStatus,
            unavailableReason: `${t('settings.connectedServices')} · ${t('common.unavailable')}` }),
        { ready: hostBoundMachineId !== null || managedSessionDefaults.read.status === 'ready',
            reason: managedSessionDefaults.read.status === 'ready'
                || managedSessionDefaults.binding.kind === 'resolving'
                || managedSessionDefaults.read.reason === 'unobserved'
                || managedSessionDefaults.read.reason === 'loading'
                ? null : `${t('teams.title')} · ${t('common.unavailable')}` },
        { ready: temporaryComputerTargetReady,
            reason: describeTemporaryComputerUnavailability(temporaryComputerAvailability)
                ?? (selectedTemporaryArtifact === null ? t('newSession.temporaryComputer.unavailable.platformRetired')
                    : temporaryComputerLaunchBlock !== null ? describeTemporaryComputerLaunchBlock(temporaryComputerLaunchBlock)
                        : t('newSession.temporaryComputer.unavailable.notAvailable')) },
        { ready: poolMaySupplyLaunchRoute || effectiveCurrentAuthoringDraft.executionTarget?.kind === 'temporary_computer'
            || agentLaunchBlockedReason === null,
            reason: agentLaunchBlockedReason ?? '' },
        resolveNewSessionInitialAccessRequirement({ access: currentAuthoringDraft.access, availability: collaborationAvailability,
            loadingReason: t('common.loading'), unsupportedReason: t('session.access.homeUnsupported') }),
        { ready: targetServerId !== null, reason: t('newSession.notConnectedToServer') },
        resolveNewSessionAgentSettingsRequirement({ readiness: selectedAgentScopedPluginSettings.readiness,
            unavailableReason: `${agentLabel} · ${t('settingsAgents.configuration')} · ${t('common.unavailable')}` }),
        { ready: organizationPlacementState.valid,
            reason: `${organizationPlacementState.placement.folderId !== null
                ? t('sessionsList.moveToFolder') : t('sessionTags.editTagsLabel')} · ${t('common.unavailable')}` },
        // V1 requires the source Session and the target to share a server. Block
        // submission rather than silently dropping the continuation recipe; the
        // user can switch back or remove the chip.
        { ready: !sourceContextState.serverMismatch, reason: t('session.sourceContext.serverMismatch') },
        { ready: !temporaryComputerLaunchActive, reason: t('newSession.startingSession') },
    ]);
    const canCreate = createAdmission.canCreate;
    // With no computer on the Home, Send opens "Which Machine should join?"; the message stays in the composer.
    const asksForMachine = createAdmission.asksForMachine === true;
    const awaitsAgent = createAdmission.awaitsAgent === true;
    const canSend = canCreate || asksForMachine || awaitsAgent;
    const [heldSubmission, setHeldSubmission] = React.useState<Readonly<{ options: Parameters<typeof handleCreateSession>[0] }> | null>(null);
    const submitSession = React.useCallback<typeof handleCreateSession>(async (options) => {
        if (awaitsAgent) return setHeldSubmission({ options });
        if (!asksForMachine) return handleCreateSession(options);
        onOpenAddMachine();
        options?.onAfterCreatedSettled?.({ status: 'rejected' });
    }, [asksForMachine, awaitsAgent, handleCreateSession, onOpenAddMachine]);
    React.useEffect(() => {
        // The Agent is known now: the existing creation owner consumes this press once, or the line above the card says why not.
        if (!heldSubmission || awaitsAgent || (!canCreate && createAdmission.disabledReason === null)) return;
        setHeldSubmission(null);
        if (canCreate) void handleCreateSession(heldSubmission.options);
        else heldSubmission.options?.onAfterCreatedSettled?.({ status: 'rejected' });
    }, [awaitsAgent, canCreate, createAdmission.disabledReason, handleCreateSession, heldSubmission]);
    React.useEffect(() => {
        // Selection commits before the existing creation owner consumes this press once.
        if (!managedMachineSubmission || managedMachineSubmission.draft !== managedMachineSelection) return;
        setManagedMachineSubmission(null);
        void handleCreateSession(managedMachineSubmission.createOnly ? { managedMachineOnly: true } : undefined);
    }, [managedMachineSubmission, managedMachineSelection, handleCreateSession]);
    newSessionComposerCanSubmitRef.current = canSend;
    React.useEffect(() => {
        notifyComposerPresentationTargetChanged(newSessionComposerDocument.ref);
    }, [canSend, newSessionComposerDocument.ref]);

    const pullRequestReview = React.useMemo<NewSessionPullRequestReview | null>(() => {
        if (!linkedPullRequest || !promptLinkCheckoutHint?.reference || directoryIntentFixed
            || targetAccountScopeResolution.kind !== 'bound') return null;
        const workspace = promptLinkCheckoutHint.workspace;
        if (workspace && isManagedWorkspaceRefV2(workspace)) return null;
        const machineId = workspace?.machineId ?? selectedMachineId;
        const path = workspace?.rootPath ?? repoScmSnapshot?.repo.rootPath ?? selectedPath;
        if (!machineId || !path || (hostBoundMachineId && hostBoundMachineId !== machineId)) return null;
        return { scope: targetAccountScopeResolution.scope, machineId, path, reference: promptLinkCheckoutHint.reference, label: linkedPullRequest };
    }, [directoryIntentFixed, hostBoundMachineId, linkedPullRequest, promptLinkCheckoutHint, repoScmSnapshot?.repo.rootPath,
        selectedMachineId, selectedPath, targetAccountScopeResolution]);
    const linkedCheckoutHome = React.useRef(temporaryComputerTargetBinding);
    linkedCheckoutHome.current = temporaryComputerTargetBinding;
    const commitLinkedCheckout = React.useCallback((machineId: string, path: string, projectFolder?: true) => {
        if (!newSessionComposerDocument.isCurrent() || !temporaryComputerTargetBinding?.isCurrent()
            || linkedCheckoutHome.current !== temporaryComputerTargetBinding) return;
        void releaseFailedCreationThenRef.current(() => {
            setReviewedPromptLink(null);
            // A pull request's checkout is where the Session works; a Project's folder still follows the saved choices.
            setCheckoutCreationDraft(null, projectFolder ? undefined : { machineId, path });
            setSelectedMachineTarget({ machineId, path });
            commitDirectoryIntent({ kind: 'path', path });
        });
    }, [commitDirectoryIntent, newSessionComposerDocument.isCurrent, setCheckoutCreationDraft, setSelectedMachineTarget, temporaryComputerTargetBinding]);

    const quickCreateWorktreeRef = React.useRef<(() => void) | null>(null);
    const sameFolderSelectedRef = React.useRef<(() => void) | null>(null);
    const {
        connectionStatus,
        agentInputExtraActionChips,
    } = useNewSessionScreenAgentInputPresentation({
        theme,
        selectedMachine,
        selectedMachineSpawnReadiness,
        selectedMachineManagedPresence,
        newSessionAutomation: newSessionAutomation.controls,
        showInitialTriggers: automationAvailability !== 'feature_unavailable',
        initialTriggers,
        onInitialTriggersChange: setInitialTriggers,
        repoScmSnapshot: cloudSelected ? null : repoScmSnapshot,
        checkoutChipModel,
        organizationPlacementActionChips: organizationPlacementState.actionChips,
        sessionAccess: accessDraftState.chip,
        checkoutPickerOpen,
        setCheckoutPickerOpen,
        checkoutCreationDraft,
        pullRequestReview: reviewingPullRequest ? pullRequestReview : null,
        onPullRequestCheckout: commitLinkedCheckout,
        selectedMachineId,
        hostBoundMachineId,
        selectedPath,
        setSelectedPath: setDraftPathWithAction,
        setCheckoutCreationDraft,
        quickCreateWorktreeRef,
        sameFolderSelectedRef,
        pendingGitWorktreeBaseRefRef,
        pendingGitWorktreeSourceKindRef,
        router,
        promptStore,
        setSessionPrompt,
        handleCreateSession,
        backendTarget: operationalBackendTarget,
        agentType: selectedUiAgentType,
        staticAgentId,
        runtimeCarrierAgentId: selectedRuntimeCarrierAgentId,
        agentOptionState,
        setAgentOptionStateForCurrentAgent,
        connectedServicesAuthChip,
        multiProviderPoolChip,
        showServerPickerChip,
        targetServerId,
        targetServerName,
        capabilitiesChip,
        externalSessionsFeatureEnabled,
        directUnavailable,
        transcriptStorage,
        hasUserSelectedTranscriptStorageRef,
        setTranscriptStorage,
        selectedMachineIsWindows,
        effectiveWindowsRemoteSessionLaunchMode,
        windowsTerminalAvailable,
        onWindowsTerminalIntent,
        setWindowsRemoteSessionLaunchModeOverride,
        temporaryComputerTeamAccess: effectiveCurrentAuthoringDraft.executionTarget?.kind === 'temporary_computer'
            && existingTemporaryComputerActivationRef === null
            ? {
                authorized: authorizeTemporaryComputerTeamAccess,
                onChange: setAuthorizeTemporaryComputerTeamAccess,
            }
            : null,
    });

    // The one folder chip: its state comes from the directory-intent owner and the machine's own
    // availability; a fixed intent (embed) renders no folder control at all.
    const pathPopover = directoryIntentFixed || (cloudUsesManagedDirectory && !remoteWorkspaceCloudEnvironmentPopover)
        ? undefined : composerPathPopover;
    const machineUnavailableReason = connectionStatus?.recovery === 'machine' ? connectionStatus.text : null;
    const folderChipState = React.useMemo(() => cloudUsesManagedDirectory ? { kind: 'environment' as const, id: cloudEnvironmentId || null } :
        resolveNewSessionFolderChipState({
        broughtCode: !cloudUsesCheckout && cloudCode ? {
            repository: cloudCode.selected?.source.repository.nameWithOwner,
            folder: cloudCode.selectedFolder ? 'directory' in cloudCode.selectedFolder
                ? cloudCode.selectedFolder.directory : cloudCode.selectedFolder.workspace.rootPath : undefined,
        } : undefined,
        directoryKind: launchDirectoryKind,
        selectedPath,
        lastKnownPath: rememberedPath || displayedMachineHomeDir,
        machineHomeDir: displayedMachineHomeDir,
        machineRequired: !selectedMachineId && !cloudCode && !managedWake,
        machineUnavailableReason,
        directoryReadFailure: !managedWake && ownIsolation.failed ? t('newSession.requesterFoldersFailed') : null,
        launchPreparable: ownIsolation.launchPreparable,
    }), [cloudCode, cloudEnvironmentId, cloudUsesCheckout, cloudUsesManagedDirectory, launchDirectoryKind, displayedMachineHomeDir, machineUnavailableReason, managedWake, ownIsolation.failed, ownIsolation.launchPreparable, rememberedPath, selectedMachineId, selectedPath]);
    const removeFolder = offersNoFolder && !cloudSelected ? selectNoFolder : undefined;

    // Auto-persist watches the composer text out of render: a keystroke re-arms the debounce
    // through the store subscription instead of re-running this model.
    const draftTextSource = React.useMemo(() => ({
        getLength: () => promptStore.getPrompt().length,
        subscribe: promptStore.subscribe,
    }), [promptStore]);
    // Automation edits need autosave without changing the identity of a Session start.
    const automationDraftChangeKey = React.useMemo(() => stableJsonStringify(automationDraft), [automationDraft]);

    const {
        openProfileEdit,
        handleAddProfile,
        handleDuplicateProfile,
        saveSetupAsPreset,
    } = useNewSessionProfileEditPersistence({
        router,
        draftId,
        draftScope,
        selectedMachineId,
        backendTargetRouteParams: buildBackendTargetRouteParams({
            agentType: agentTypeParam,
            backendTarget: backendTargetParam,
            backendTargetKey: backendTargetKeyParam,
            fallbackTarget: backendTarget,
        }),
        buildCurrentPersistedDraft,
        persistDraftIfEnabled,
        draftPersistenceEnabled,
        draftPersistenceGenerationRef,
        draftText: draftTextSource,
        // A computer made for this draft joins without changing what a Send asks for, yet the draft must remember it.
        draftChangeKey: `${launchIntentSignature}\u0000${automationDraftChangeKey}\u0000${placementForPersistence.selectedMachineId ?? ''}`,
    });

    const requesterDisclosure = React.useMemo(() => targetAccountScopeResolution.kind === 'bound' && selectedMachine?.access
        && selectedMachine.access.custodian.accountId !== targetAccountScopeResolution.scope.accountId
        ? { owner: selectedMachine.access.custodian.displayName || null,
            machine: readMachineNameBesideOwner(selectedMachine) ?? composerMachineName, signIn: readRequesterSignIn(selectedMachine.accessClass, 'session'),
            signInPurposes: requesterSignInPurposes }
        : undefined, [selectedMachine, composerMachineName, targetAccountScopeResolution, requesterSignInPurposes]);
    React.useEffect(() => {
        if (routeParams.openMachinePicker === '1') setComposerPickerRequest({ kind: 'machine', key: draftId });
    }, [draftId, routeParams.openMachinePicker]);
    const teamModelBlockLine = buildNewSessionTeamModelBlockLine(teamCredentialModelRequirement, agentLabel, () => requestComposerPicker('model'));
    const credentialDefaultsBlockLine = !poolMaySupplyLaunchRoute && connectedAccountDefaultsStatus === 'unavailable'
        ? discoveredConnectedAccountDefaultsBlockLine : null;
    const managedCreationStopping = managedMachineCreationProgress.kind === 'acquiring' && managedMachineCreationProgress.stopping === true;
    // The Home's pending row covers both prepared computers and submitted Sessions.
    // Only the pending work that took this draft's Send keeps the composer in its sending state.
    const composerIsCreating = isCreating || heldSubmission !== null
        || (managedMachineCreationProgress.kind === 'enrollment_pending' && managedMachineAcquisition !== null
            && persistedDraft?.launchUserAttemptId === managedMachineAcquisition.requestId);
    const startingText = describeNewSessionStart(selectedMachineStartsOnSend ? composerMachineName : null);
    const launchStatus = React.useMemo(
        () => buildNewSessionLaunchStatus({ isCreating: isCreating || heldSubmission !== null || temporaryComputerLaunchActive, launchPresentation,
            stopping: managedCreationStopping,
            disabledReason: createAdmission.disabledReason
                ?? (launchPreparationFailure === 'target_changed' ? t('newSession.startTargetChanged') : null),
            startingText,
            agentStartBlock: agentLaunchRefusal && selectedMachineId
                ? { text: describeInlineMachineAgentStartRefusal({
                    code: agentLaunchRefusal.code,
                    failureCause: agentLaunchRefusal.failureCause,
                    installFailureCode: agentLaunchRefusal.installFailureCode,
                    agentTitle: resolveAgentCatalogProjection(agentLaunchRefusal.agentId, { enabledAgentIds: [] }).title,
                    machineName: composerMachineName,
                    requesterMachine: requesterDisclosure,
                }), wrapText: true }
                : startFailureLine ?? teamModelBlockLine ?? credentialDefaultsBlockLine ?? (teamCredentialModelRequirement.ready && !awaitsDefaultAgent ? agentStartBlock : null),
            requesterDisclosure }),
        [isCreating, heldSubmission, awaitsDefaultAgent, temporaryComputerLaunchActive, launchPresentation, startingText, managedCreationStopping, createAdmission.disabledReason, launchPreparationFailure,
            agentLaunchRefusal, startFailureLine, selectedMachineId, composerMachineName, agentStartBlock, credentialDefaultsBlockLine,
            teamCredentialModelRequirement.ready, teamCredentialModelRequirement.providerErrorCode, agentLabel, requestComposerPicker, requesterDisclosure],
    );
    // One cause, one line: the machine's own state leads (it is the cause of a blocked launch), then the
    // launch's blocker or progress, on the status line above the card where a session states its status.
    // With nothing to report the line is empty: a docked draft's kind is said by its title (a Bot's name line)
    // or by nothing, never by a status label (owner 2026-12-15).
    const crewFolderNotice = crewHomeFolderNotice({ crew: previewCrew, path: directoryKind === 'path' ? selectedPath : '',
        homeDir: displayedMachineHomeDir, picked: authoredDirectoryIntent !== null });
    // The start may still work, so this is said before Send and never holds it up.
    const configuredModelMissing = poolMaySupplyLaunchRoute ? undefined : unavailableConfiguredDefaultModel?.modelId;
    const homeCloudConsentNotice = (() => {
        if (connectionStatus || !activeCloudConsentRefusal) return null;
        return (
            <HomeCloudConsentNotice
                consent={homeCloudConsent}
                account={connectedServicesNativeSourceLabel ?? activeCloudConsentRefusal.account.accountId}
                vendor={agentLabel}
                refusalReason={activeCloudConsentRefusal.reason}
                promptStore={promptStore}
                isHeldDraft={activeCloudConsentRefusal.isHeldDraft}
                onAllowed={() => {
                    setCloudConsentRefusal(current => current === activeCloudConsentRefusal ? null : current);
                    if (activeCloudConsentRefusal.isHeldDraft()) requestComposerSend();
                }}
                onUseComputer={() => changeManagedMachine()}
                onDismiss={() => setCloudConsentRefusal(null)}
            />
        );
    })();
    const composerConnectionStatus = React.useMemo(() => {
        if (cloudAccountMissing && cloudUi && cloudAccountPickerKey) return {
            text: t('newSession.cloudWhere.accountRequired'), wrapText: true, isPulsing: false,
            color: theme.colors.state.warning.textForeground, dotColor: theme.colors.state.warning.foreground,
            action: { label: t('projects.sources.chooseAccount'), onPress: openCloudAccountPicker },
        };
        if (!connectionStatus && !launchStatus.line && crewFolderNotice) return { text: crewFolderNotice, wrapText: true, isPulsing: false,
            color: theme.colors.state.warning.textForeground, dotColor: theme.colors.state.warning.foreground,
            action: { label: t('session.composerBanners.promptLink.chooseFolder'), onPress: () => requestComposerPicker('folder') } };
        if (!connectionStatus && !launchStatus.line && configuredModelMissing) return {
            text: t('newSession.modelMissingFromCatalogMessage', { model: configuredModelMissing }), wrapText: true, isPulsing: false,
            color: theme.colors.state.warning.textForeground, dotColor: theme.colors.state.warning.foreground,
            action: { label: t('session.providerBinding.chooseModelAction'), onPress: () => requestComposerPicker('model') } };
        if (connectionStatus?.recovery === 'machine' || !launchStatus.line || (connectionStatus && !agentLaunchRefusal && !startFailureLine)) return connectionStatus;
        return launchStatus.line.kind === 'blocked'
            ? { text: launchStatus.line.text, color: theme.colors.state.warning.textForeground,
                dotColor: theme.colors.state.warning.foreground, isPulsing: false,
                detail: launchStatus.line.detail, wrapText: launchStatus.line.wrapText,
                action: launchStatus.line.action, secondaryAction: launchStatus.line.secondaryAction }
            : { text: launchStatus.line.text, color: theme.colors.text.secondary,
                dotColor: theme.colors.status.connecting, isPulsing: true };
    }, [agentLaunchRefusal, startFailureLine, cloudAccountMissing, cloudAccountPickerKey, cloudUi, configuredModelMissing, connectionStatus, crewFolderNotice,
        launchStatus.line, openCloudAccountPicker, requestComposerPicker, theme, translateCloud]);
    const crewLeadName = previewCrew?.lead?.label ?? (startRole ? roleDisplayName(startRole) : undefined);
    const showHomeCloudPlainBadge = cloudUsesHome && homeCloudConsentNotice === null;
    const composerStatusBadges = React.useMemo((): AgentInputStatusBadge[] => {
        const badges = [...launchStatus.badges, ...(input?.statusBadges ?? []),
            ...(promptLinkBanner.statusBadge ? [promptLinkBanner.statusBadge] : [])];
        if (showHomeCloudPlainBadge) badges.push({
            key: 'home-cloud-plaintext', tone: 'warning',
            label: t('settingsAccount.notEndToEndEncrypted'),
            icon: tint => <Icon name="lock-open" size={ICON_SIZE.xs} color={tint} />,
        });
        if (selectedCrewId && previewCrew) {
            const facts = [previewCrew.name, crewLeadName, keepRunningAsBot ? t('newSession.crewStart.keepRunningAsBot') : undefined];
            badges.push({ key: 'crew-start', placement: 'withStatus', emphasis: 'quiet', label: facts.filter(Boolean).join(' · ') });
        }
        return badges;
    }, [crewLeadName, input?.statusBadges, keepRunningAsBot, launchStatus.badges, previewCrew, promptLinkBanner.statusBadge, selectedCrewId, showHomeCloudPlainBadge]);

    // Instructions before the first input (plans 60 §2, 61 I61-1) are one setup-rail chip (owner 2026-10-30):
    // a Bot draft invites them; any draft that already carries a document or retained authoring shows it,
    // so nothing is sent unseen.
    const botDraftFace = effectiveCurrentAuthoringDraft.initialSessionFacts?.botFace ?? null;
    const onBotFaceChange = React.useMemo(() => draftScope
        ? (botFace: SessionBotFaceV1 | null) => writeNewSessionBotFaceToRepository({ scope: draftScope, draftId, botFace })
        : undefined, [draftScope, draftId]);
    const instructionsChipBridge = React.useMemo<NewSessionInstructionsChipBridge>(() => ({}), []);
    const draftServerId = draftScope?.serverId ?? null;
    const instructionsChip = React.useMemo(() => draftServerId ? createNewSessionInstructionsChip({
        creation: instructionsCreation,
        serverId: draftServerId,
        invite: isBotDraft,
        getName: sessionNameStore.getPrompt,
        bridge: instructionsChipBridge,
    }) : null, [draftServerId, instructionsCreation, isBotDraft, sessionNameStore.getPrompt, instructionsChipBridge]);
    // "Machine default" names the profile the chosen Machine gives my Sessions there (OWNER Q4).
    const approvalProfileChip = React.useMemo(() => {
        const followsMachine = approvalProfileDecision.source === 'machine';
        return createApprovalProfileComposerChip({
            value: followsMachine ? undefined : approvalProfileDecision.value,
            explicitlySelected: approvalProfileId !== undefined && approvalProfileDecision.source === 'explicit', profiles: approvalProfiles.displayProfiles,
            machineDefault: approvalProfileMachineDefault,
            ready: approvalProfiles.ready, displayReady: approvalProfiles.ready || approvalProfiles.selectedDescriptor !== undefined,
            requestCatalog: approvalProfiles.requestCatalog, onChange: changeApprovalProfile,
        });
    }, [approvalProfileDecision, approvalProfileId, approvalProfiles.displayProfiles, approvalProfileMachineDefault, approvalProfiles.ready,
        approvalProfiles.selectedDescriptor, approvalProfiles.requestCatalog, changeApprovalProfile]);
    const composerExtraActionChips = React.useMemo(
        () => [...agentInputExtraActionChips, ...(instructionsChip ? [instructionsChip] : []), approvalProfileChip],
        [agentInputExtraActionChips, instructionsChip, approvalProfileChip],
    );
    const presetEdited = React.useMemo(() => {
        if (!draftPersistenceEnabled || !preset || !('name' in preset) || typeof preset.name !== 'string' || !previewStart?.ok
            || previewStart.provenance.profileId !== preset.id) return null;
        const authored = {
            agentTarget: draftAgentTarget,
            modelSelection: modelSelectionForPersistence,
            permissionMode: permissionModeForPersistence,
            permissionModeExplicit,
            approvalProfileId,
            capabilitySelection: capabilitySelection ?? undefined,
            executionTarget: placementForPersistence.executionTarget,
            directoryKind: authoredDirectoryIntent?.kind === 'managed' ? 'managed' as const : undefined,
            selectedPath: authoredDirectoryIntent?.kind === 'path' ? authoredDirectoryIntent.path : null,
            // Where each session runs is no edit, unless the Preset names its Machine and the place was changed here,
            // not brought along by the Project it opened from.
            placementExplicit: placementForPersistence.placementExplicit && preset.placement !== null
                && typeof preset.placement === 'object' && 'fixed' in preset.placement
                && !(effectiveMachineIdParam && effectiveMachineIdParam === placementForPersistence.selectedMachineId
                    && (!effectivePathParam || effectivePathParam === placementForPersistence.selectedPath)),
            checkoutCreationDraft: checkoutChoice,
            managedMachineSelection,
            ...authoredEngineOptions,
        };
        if (isDraftSetupAsOpened({ ...authored, selectedMachineId: placementForPersistence.selectedMachineId,
            selectedPath: placementForPersistence.selectedPath }, persistedDraft?.openedSetup)) return null;
        const setup = projectPresetEditorSetup(authored, preset);
        return setup.status === 'supported' && setup.editor?.changed ? preset.name : null;
    }, [approvalProfileId, authoredDirectoryIntent, authoredEngineOptions, capabilitySelection,
        checkoutChoice, draftAgentTarget, draftPersistenceEnabled, effectiveMachineIdParam, effectivePathParam, managedMachineSelection,
        modelSelectionForPersistence, permissionModeExplicit, permissionModeForPersistence, persistedDraft?.openedSetup, placementForPersistence, preset, previewStart]);
    const composerBottomContent = React.useMemo(() => <>
        {requestedTranscriptStorage !== transcriptStorage ? <OutcomeRow testID="new-session-direct-unavailable" glyph="info"
            text={t('settingsSession.defaultStorage.noDirectAgents')} link={null} /> : null}
        {input?.composerBottomContent}
        {presetEdited ? <NewSessionPresetEdits presetName={presetEdited} onSave={saveSetupAsPreset} /> : null}
        {!cloudSelected && targetServerId && selectedMachineId && selectedPath && !managedMachineSelection && !managedPlacementPreset && !managedWake
            ? <SameFolderWorktreeHint key={`worktree-hint:${draftId}`} serverId={targetServerId} machineId={selectedMachineId}
                path={selectedPath} machineHomeDir={selectedMachineHomeDir}
                machinePlatform={selectedMachine?.metadata?.platform ?? null} snapshot={repoScmSnapshot}
                composerProjectDefaults={managedSessionDefaults.projectRead}
                checkoutCreationDraft={checkoutCreationDraft} quickCreateWorktreeRef={quickCreateWorktreeRef}
                sameFolderSelectedRef={sameFolderSelectedRef} onProjectCheckoutChange={setProjectCheckout} /> : null}
        {draftScope && hasActionDefault ? <NewSessionActionDefaults key={`action-defaults:${draftId}`} scope={draftScope} draftId={draftId}
            getCurrentDraft={buildCurrentPersistedDraft} checkoutCreationDraft={checkoutCreationDraft} execute={authoringExecution.executeValue} onProfileSaved={setSelectedProfileId} /> : null}
    </>, [authoringExecution.executeValue, buildCurrentPersistedDraft, checkoutCreationDraft, cloudSelected, draftId, draftScope,
        hasActionDefault, input?.composerBottomContent, managedMachineSelection, managedPlacementPreset, managedSessionDefaults.projectRead, managedWake,
        presetEdited, repoScmSnapshot, requestedTranscriptStorage, transcriptStorage, saveSetupAsPreset, selectedMachine?.metadata?.platform, selectedMachineHomeDir, selectedMachineId, selectedPath,
        setSelectedProfileId, targetServerId, theme.colors.text.secondary]);

    const suppliedComposerTopContent = executionTarget?.kind === 'machine' ? <>
        {input?.composerTopContent}
        <OrganizationPolicyMachineNotice placement="composer" summary={machinePolicySummary} />
    </> : input?.composerTopContent;
    const navigateToProjectOpen = useNavigateToProjectOpen();

    // A failed one-off's ways forward (owner ruling 2026-12-05): the machine picker, or its step two with the reviewed
    // values kept. Choosing either replaces the selection, so the next Send starts a fresh creation.
    const changeManagedMachine = React.useCallback(() => {
        setComposerPickerRequest({ kind: 'machine', key: randomUUID() });
    }, []);
    const managedOneOffConfiguration = React.useMemo(() => managedOneOffEditContinuation(managedMachineSelection, targetServerId),
        [managedMachineSelection, targetServerId]);
    const configureManagedOneOff = useManagedMachineConfigurator({ serverId: targetServerId ?? '',
        binding: temporaryComputerTargetBinding, initialConfiguration: managedOneOffConfiguration,
        onUse: useManagedMachine, startsSession: managedMachineStartsSession });
    const editManagedMachineSettings = React.useMemo(() => managedOneOffConfiguration
        ? (creationScope?: 'session' | 'task') => configureManagedOneOff(null, { creationScope })
        : undefined, [configureManagedOneOff, managedOneOffConfiguration]);
    const linkedTargetRows = React.useMemo<readonly PromptLinkTargetRow[]>(() => {
        if (!expandedPromptLink) return [];
        const { engine, model, project, pr } = expandedPromptLink;
        const rows: PromptLinkTargetRow[] = [];
        const choose = t('session.composerBanners.promptLink.chooseTarget');
        const useChoice = t('session.composerBanners.promptLink.useChoice');
        const chooseFolder = pathPopover ? { label: t('session.composerBanners.promptLink.chooseFolder'), press: () => requestComposerPicker('folder') } : undefined;
        if (engine) {
            const target = resolvedBackendEntries.find(entry =>
                entry.backendTargetKey === linkedEngineTargetKey && isBackendEntrySelectable(entry));
            const selected = target && target.backendTargetKey === selectedBackendTargetKey;
            rows.push({ id: 'agent', label: t('session.composerBanners.promptLink.agent'), value: target?.title ?? engine,
                detail: selected ? undefined : choose,
                action: selected ? undefined : target
                    ? { label: useChoice, press: () => { void draftActions.setAgent({ kind: 'target', backendTarget: target.backendTarget }); } }
                    : { label: t('session.composerBanners.promptLink.chooseAgent'), press: () => requestComposerPicker('model') } });
        }
        if (model) {
            const option = findModelOptionForEffectiveModelId(modelOptions, model);
            const selected = option?.value === modelMode;
            rows.push({ id: 'model', label: t('session.composerBanners.promptLink.model'), value: option?.label ?? model,
                detail: selected ? undefined : option ? choose : t('session.composerBanners.promptLink.modelFallback'),
                action: selected ? undefined : option
                    ? { label: useChoice, press: () => setDraftModelMode(option.value) }
                    : { label: t('session.composerBanners.promptLink.chooseModel'), press: () => requestComposerPicker('model') } });
        }
        const matchedProject = promptLinkCheckoutHint?.projectMatches;
        const projectCheckout = promptLinkCheckoutHint?.workspace;
        const useProject = projectCheckout && !isManagedWorkspaceRefV2(projectCheckout) && !directoryIntentFixed
            && (!hostBoundMachineId || projectCheckout.machineId === hostBoundMachineId)
            ? { label: useChoice, press: () => commitLinkedCheckout(projectCheckout.machineId, projectCheckout.rootPath, true) } : chooseFolder;
        if (project) rows.push({ id: 'project', label: t('session.composerBanners.promptLink.project'), value: project,
            detail: matchedProject ? projectCheckout?.rootPath ?? selectedPath : t('session.composerBanners.promptLink.projectFallback'),
            action: matchedProject && !projectCheckout ? undefined : useProject,
            alternateAction: !matchedProject && temporaryComputerTargetBinding && targetServerId ? {
                id: 'clone', label: t('projects.identity.addClone'),
                press: () => openProjectCloneDraft(navigateToProjectOpen, targetServerId, project, temporaryComputerTargetBinding),
            } : undefined });
        if (pr) {
            const review = promptLinkCheckoutHint?.pullRequest;
            rows.push({ id: 'pr', label: t('session.composerBanners.promptLink.pullRequest'), value: pr,
                detail: t(review === 'invalid' ? 'session.composerBanners.promptLink.unrecognizedPullRequest' : 'session.composerBanners.promptLink.reviewCheckout'),
                action: pullRequestReview ? { label: t('newSession.checkout.selectTitle'), press: () => {
                    setReviewedPromptLink(expandedPromptLink);
                    setCheckoutPickerOpen(true);
                } } : review !== 'invalid' ? chooseFolder : undefined });
        }
        return rows;
    }, [commitLinkedCheckout, directoryIntentFixed, draftActions.setAgent, expandedPromptLink, hostBoundMachineId,
        isBackendEntrySelectable, linkedEngineTargetKey, modelMode, modelOptions, navigateToProjectOpen, pathPopover,
        promptLinkCheckoutHint, pullRequestReview, requestComposerPicker, resolvedBackendEntries, selectedBackendTargetKey,
        selectedPath, setDraftModelMode, targetServerId, temporaryComputerTargetBinding]);
    const composerTopContent = React.useMemo(() => (promptLinkBanner.offer || homeCloudConsentNotice) ? <>
        {suppliedComposerTopContent}
        {homeCloudConsentNotice}
        {draftScope && promptLinkBanner.offer ? <PromptLinkComposerBanner
            key={promptLinkBanner.entryRevision}
            scope={draftScope}
            composerRef={newSessionComposerDocument.ref}
            blocked={input?.draftConflict === true}
            collapsed={promptLinkBanner.collapsed}
            offer={promptLinkBanner.offer}
            onHide={promptLinkBanner.toggle}
            onDismiss={promptLinkBanner.dismiss}
            targetRows={linkedTargetRows}
        /> : null}
    </> : suppliedComposerTopContent, [draftScope, homeCloudConsentNotice, input?.draftConflict, linkedTargetRows, newSessionComposerDocument.ref,
        promptLinkBanner.collapsed, promptLinkBanner.dismiss, promptLinkBanner.entryRevision, promptLinkBanner.offer,
        promptLinkBanner.toggle, suppliedComposerTopContent]);
    const { status, openCreated, runCreated, runPending, runRejoin, dismissStatus } = newSessionAutomation;
    const automationStatus = status === null ? undefined : {
        status, onOpen: openCreated, onRunNow: () => void runCreated(), runNowPending: runPending, runNowRejoin: runRejoin, onDismiss: dismissStatus,
        onChoosePlacement: (kind: 'machine' | 'folder') => setComposerPickerRequest({ kind, key: randomUUID() }),
        ...(targetServerId && managedPresetId ? { onOpenPreset: () => navigateWithBlurOnWeb(() => router.push(
            machinePresetCollectionHref({ serverId: targetServerId, presetId: managedPresetId }) as never)) } : {}),
    };
    const savedProviderProjection = providerModelProjection.data?.combinedProjection?.savedConnections;

    const {
        layout: wizardLayoutProps,
        useColumnLayout: wizardUseColumnLayout,
        profiles: wizardProfilesProps,
        agent: wizardAgentProps,
        machine: wizardMachineProps,
        footer: wizardFooterProps,
    } = useNewSessionScreenWizardProps({
        focused: newSessionRouteIsFocused && newSessionLayoutPresented,
        layout: {
            theme,
            styles,
            safeAreaTop: safeArea.top,
            safeAreaBottom: safeArea.bottom,
            headerHeight,
            newSessionTopPadding: simpleNewSessionTopPadding,
            newSessionSidePadding,
            newSessionBottomPadding,
            shouldBottomAnchor,
        },
        sectionPresentation: newSessionWizardSectionPresentationV1,
        useColumnLayout: newSessionWizardColumnsEnabled === true,
        profiles: {
            profiles,
            favoriteProfileIds,
            setFavoriteProfileIds,
            selectedProfileId,
            startAsLabel,
            roleSelection,
            crewSelection,
            useOwnAccountForThisStart,
            openStartAs,
            closeStartAs,
            onPressDefaultEnvironment,
            onPressProfile,
            selectedMachineId,
            getProfileDisabled,
            getProfileSubtitleExtra,
            handleAddProfile,
            openProfileEdit,
            handleDuplicateProfile,
            handleDeleteProfile,
            suppressNextSecretAutoPromptKeyRef,
            openSecretRequirementModal,
            profilesGroupTitles,
        },
        profileSecrets: {
            machineEnvPresence,
            secrets,
            secretBindingsByProfileId,
            selectedSecretIdByProfileIdByEnvVarName,
            sessionOnlySecretValueByProfileIdByEnvVarName,
        },
        installables: {
            wizardInstallableDeps,
            selectedMachineCapabilities,
            capabilitiesCacheKeySalt,
        },
        agent: {
            cliAvailability,
            tmuxRequested,
            enabledAgentIds,
            isAgentSelectable,
            agentType: selectedUiAgentType,
            agentLabel,
            agentPending: awaitsDefaultAgent,
            setAgentType,
            agentPickerOptions,
            agentPickerSelectedOptionId,
            selectedBackendTargetKey,
            selectedBackendEntryTargetKey: selectedBackendEntry?.backendTargetKey,
            onAgentPickerSelect: handleAgentPickerSelect,
            selectedBackendEntry,
            modelOptions,
            modelOptionsProbeState,
            onModelPickerOpenChange: setWizardModelPickerOpen,
            onAgentPickerVisibilityChange: setAgentInventoryDemanded,
            modelPickerPresentation,
            favoriteModelSelections,
            setFavoriteModelSelections,
            acpSessionModeOptions,
            acpSessionModeProbeState: {
                phase: acpSessionModeProbeState.phase,
                onRefresh: acpSessionModeProbeState.onRefresh,
            },
            acpSessionModeId: launchSessionModeId,
            setAcpSessionModeId: setDraftSessionMode,
            acpConfigOptions: acpConfigOptions ?? undefined,
            acpModelConfigOptionId,
            acpConfigOptionsProbeState: {
                ...acpConfigOptionsProbeState,
                phase: acpConfigOptionsProbeState.phase,
                onRefresh: acpConfigOptionsProbeState.onRefresh,
            },
            acpConfigOptionOverrides: sessionConfigOptionOverrides,
            setAcpConfigOptionOverride: setDraftConfigOption,
            modelMode,
            modelSelection,
            setModelMode: setDraftModelMode,
            setModelSelection: setDraftModelSelection,
            modelSourceBrowse: providersFeatureEnabled ? { machineId: modelMachineId, serverId: capabilityServerId,
                ...(readsAccountModelCatalog ? { observeSavedCatalogs: true as const } : {}) } : undefined,
            modelCatalogConnectedServices: readsAccountModelCatalog ? undefined : modelCatalogConnectedServices,
            modelAccountCatalog: readsAccountModelCatalog,
            selectedProviderModelGroups: selectedRouteProviderSources,
            teamCredentialResources: teamCredentialCatalog.resources,
            teamCredentialDisplayNames: teamCredentialCatalog.displayNames,
            teamNameById: teamCredentialCatalog.teamNameById,
            homeNameByTeamId: teamCredentialCatalog.homeNameByTeamId,
            teamCredentialResourceStatusByKey: teamCredentialCatalog.resourceStatusByKey,
            teamCredentialCatalogCondition: teamCredentialCatalog.condition,
            selectedTeamCredentialModel,
            onSelectTeamCredentialModel: selectDraftTeamModel,
            providerModelGroups: providersFeatureEnabled ? providerModelProjection.shownData?.groups ?? [] : [],
            hiddenProviderModelSources: providersFeatureEnabled ? providerModelProjection.shownData?.hiddenSources : undefined,
            declarationContext: teamCredentialCatalog.declarationContext,
            providerModelProjectionAuthoritative: providerModelProjection.status === 'success',
            providerModelProjectionResolving: providerModelProjection.status === 'pending',
            providerModelProjectionError: providersFeatureEnabled ? providerModelProjection.error : null,
            providerModelProjectionFailures: providersFeatureEnabled ? providerModelProjection.refreshFailures : [],
            retryProviderModelProjection: providersFeatureEnabled ? providerModelProjection.refresh : null,
            providerModelProjectionApproval: providersFeatureEnabled ? providerModelProjection.pendingApproval : null,
            providerCombinedProjection: providersFeatureEnabled ? providerModelProjection.shownData?.combinedProjection : undefined,
            providerCombinedProjectionRequested: providersFeatureEnabled ? providerModelProjection.combinedProjectionRequested : false,
            providerCurrentSelectionRecovery: providersFeatureEnabled
                ? savedProviderProjection
                    ? (savedProviderProjection.status === 'success'
                        ? providerModelProjection.data?.currentSelectionRecovery ?? null
                        : null)
                    : providerModelProjection.data?.currentSelectionRecovery ?? null
                : null,
            hiddenNativeModelKeys,
            selectedIndicatorColor,
            profileMap,
            permissionMode,
            permissionModeLock,
            allowedPermissionModes,
            permissionModeAttribution,
            handlePermissionModeChange,
            nativeSandbox,
        },
        machine: {
            machines,
            // The wizard's adaptive presentation counts the same rendered destinations as the
            // picker, so it receives the one resolved Home-group set and its Pool projections.
            machineGroups: serverScopedMachineGroups,
            machinePoolGroups,
            temporaryComputerProjection: temporaryComputerDestinationProjection,
            targetServerId,
            selectedMachine: selectedMachine ?? null,
            recentMachines,
            favoriteMachineItems,
            useMachinePickerSearch,
            refreshMachineData,
            setSelectedMachineId,
            getBestPathForMachine,
            setSelectedPath: setDraftPathWithAction,
            setDraftSelectedPath,
            favoriteMachines,
            selectedPath,
            recentPaths,
            usePathPickerSearch,
            favoriteDirectories,
            setFavoriteDirectories,
        },
        footer: {
            isTemporaryComputer: executionTarget?.kind === 'temporary_computer',
            promptStore,
            composerDocument: newSessionComposerDocument,
            composerReferenceHost: newSessionComposerDropHost,
            composerFileScope: newSessionComposerFileScope,
            setSessionPrompt,
            handleCreateSession: submitSession,
            automationSubmit: newSessionAutomation.automationSubmit,
            automationStatus,
            newSessionAfterSendMode,
            registerTemporaryComputerReplacementLaunch,
            canCreate: canSend,
            isCreating: composerIsCreating,
            pendingLaunchAttempt,
            launchPendingPreviewText: launchPresentation === 'machine' ? startingText : null,
            providerLaunchError,
            retryProviderLaunch,
            launchApproval: launchApproval.notice,
            emptyAutocompleteKinds,
            emptyAutocompleteSuggestions,
            connectionStatus: composerConnectionStatus,
            statusBadges: composerStatusBadges,
            composerTopContent,
            composerPickerRequest,
            composerBottomContent,
            statusTrailingActions,
            machinePopover,
            pathPopover,
            folderChipState,
            onRemoveFolder: removeFolder,
            resumeSessionId: composerResumeSessionId,
            resumePopover: composerResumePopover,
            isResumeSupportChecking,
            sessionPromptInputMaxHeight,
            agentInputExtraActionChips: composerExtraActionChips,
            sourceContextPresentation: sourceContextState.presentation,
            attachmentFlowId,
        },
    });

    const { profilePopover } = useNewSessionProfilePopover({
        profilesProps: wizardProfilesProps,
        serverId: targetServerId,
        machineName: selectedMachineSentenceName ?? (selectedMachineId || undefined),
        folderLabel: directoryKind === 'path' && selectedPath.trim()
            ? formatPathRelativeToHome(selectedPath, displayedMachineHomeDir ?? undefined, { homeLabel: t('workspacePresentation.homeFolder') })
            : t('newSession.folder.noFolder'),
        popoverBoundaryRef,
    });

    const simplePanelProps = useNewSessionScreenSimplePanelProps({
        layout: {
            popoverBoundaryRef,
            headerHeight,
            safeAreaTop: safeArea.top,
            safeAreaBottom: safeArea.bottom,
            newSessionTopPadding: simpleNewSessionTopPadding,
            newSessionSidePadding: simpleNewSessionSidePadding,
            newSessionBottomPadding: simpleNewSessionBottomPadding,
            shouldBottomAnchor,
            containerStyle: styles.container as any,
        },
        creation: {
            promptStore,
            composerDocument: newSessionComposerDocument,
            composerReferenceHost: newSessionComposerDropHost,
            composerFileScope: newSessionComposerFileScope,
            setSessionPrompt,
            handleCreateSession: submitSession,
            automationSubmit: newSessionAutomation.automationSubmit,
            automationStatus,
            newSessionAfterSendMode,
            registerTemporaryComputerReplacementLaunch,
            canCreate: canSend,
            isCreating: composerIsCreating,
            pendingLaunchAttempt,
            launchPendingPreviewText: launchPresentation === 'machine' ? startingText : null,
            providerLaunchError,
            retryProviderLaunch,
            launchApproval: launchApproval.notice,
            emptyAutocompleteKinds,
            emptyAutocompleteSuggestions,
            sessionPromptInputMaxHeight,
            statusBadges: composerStatusBadges,
            composerTopContent,
            composerPickerRequest,
            composerBottomContent,
            statusTrailingActions,
        },
        agent: {
            agentInputExtraActionChips: composerExtraActionChips,
            sourceContextPresentation: sourceContextState.presentation,
            agentType: selectedUiAgentType,
            agentLabel,
            agentPending: awaitsDefaultAgent,
            handleAgentClick,
            agentPickerOptions,
            agentPickerSelectedOptionId,
            onAgentPickerSelect: handleAgentPickerSelect,
            agentPickerProbe: cliAvailabilityProbe,
            onAgentPickerVisibilityChange: setAgentInventoryDemanded,
            selectedBackendTargetKey,
            selectedBackendEntryTargetKey: selectedBackendEntry?.backendTargetKey,
        },
        model: {
            permissionMode,
            nativeSandbox,
            permissionModeLock,
            allowedPermissionModes,
            permissionModeAttribution,
            handlePermissionModeChange,
            modelMode,
            setModelMode: setDraftModelMode,
            modelOptions,
            modelOptionsProbeState,
            modelPickerProps: creationModelPickerProps,
            modelPickerPresentation,
        },
        acp: {
            acpSessionModeOptions,
            acpSessionModeId: launchSessionModeId,
            setAcpSessionModeId: setDraftSessionMode,
            acpConfigOptions: acpConfigOptions ?? undefined,
            acpModelConfigOptionId,
            acpConfigOptionOverrides: sessionConfigOptionOverrides,
            setAcpConfigOptionOverride: setDraftConfigOption,
            acpSessionModeProbeState: {
                phase: acpSessionModeProbeState.phase,
                onRefresh: acpSessionModeProbeState.onRefresh,
            },
            acpConfigOptionsProbeState: {
                ...acpConfigOptionsProbeState,
                phase: acpConfigOptionsProbeState.phase,
                onRefresh: acpConfigOptionsProbeState.onRefresh,
            },
        },
        machineAndResume: {
            connectionStatus: composerConnectionStatus,
            selectedMachine: selectedMachineDisplay ?? selectedMachine,
            managedMachineSelection,
            managedPlacementPreset,
            managedPlacementPresetName: managedPlacementPresetRecord.state.value?.name ?? null,
            remoteWorkspaceChipLabel: cloudWhereChipLabel ?? remoteWorkspacePlacement.chipLabel,
            hasMachine,
            executionTarget,
            destination: {
                selectionOrigin,
                machineGroups: useEnhancedSessionWizard ? serverScopedMachineGroups : destinationHomeGroups,
                poolGroups: machinePoolGroups,
            },
            machinePopover,
            onChooseWorkflowMachine: targetServerId && hostBoundMachineId === null && !machinePlacementLocked
                ? chooseWorkflowMachine : undefined,
            selectedMachineHomeDir: displayedMachineHomeDir,
            selectedPath,
            onChangeDirectory: directoryIntentFixed ? undefined : setWorkflowDirectoryWithAction,
            pathPopover,
            folderChipState,
            onRemoveFolder: removeFolder,
            showResumePicker: cloudSelected ? cloudResumeById : showResumePicker,
            resumeSessionId: composerResumeSessionId,
            resumePopover: composerResumePopover,
            isResumeSupportChecking,
        },
        profile: {
            selectedProfileId,
            selectedMachineId,
            profilePopover,
            startAsLabel,
        },
        targetServerId,
        attachmentFlowId,
    });

    const destinationWizardFooterProps = React.useMemo(() => ({
        ...wizardFooterProps,
        machineName: simplePanelProps.machineName ?? undefined,
    }), [wizardFooterProps, simplePanelProps.machineName]);

    const worktree = React.useMemo(() => {
        if (checkoutCreationDraft && !checkoutCreationDraft.automatic) return { kind: 'new' as const, name: checkoutCreationDraft.displayName };
        const checkout = checkoutChipModel.options.find(option => option.id === checkoutChipModel.selectedOptionId);
        return checkout?.kind === 'linked_checkout' && checkout.checkoutKind === 'git_worktree'
            ? { kind: 'existing' as const, name: formatPathRelativeToHome(checkout.path, displayedMachineHomeDir ?? undefined) } : undefined;
    }, [checkoutCreationDraft, checkoutChipModel, displayedMachineHomeDir]);

    return { ...buildNewSessionScreenVariantModel({
        creationReview: { draft: effectiveCurrentAuthoringDraft, serverId: targetServerId ?? null, teamCredentialPresentation,
            inheritedConsequence: inheritedTeamVisibility?.notice },
        spaceMembership: organizationPlacementState.spaceMembership,
        setSpaceMembership: organizationPlacementState.setSpaceMembership,
        sessionIsolation: { snapshot: isolationSnapshot, proposedOutcome: proposedIsolationOutcome,
            sharedMachine: requesterDisclosure, worktree, hostedByHome: cloudUsesHome,
            agentEnvironment: cloudSelected && cloudOutcomeLabel ? {
                text: cloudOutcomeLabel, textOnlyReason: cloudUi?.textOnlyKey ? translateCloud(cloudUi.textOnlyKey) : undefined,
            } : undefined,
            serverId: targetServerId ?? null, machineName: simplePanelProps.machineName ?? null,
            offline: selectedMachineReachability !== 'unknown' && selectedMachineOnline === false && !selectedMachineStartsOnSend,
            startRefusal: selectedMachineStartRefusal,
            managedPresence: selectedMachineManagedPresence,
            override: isolationOverride, progress: managedMachineCreationProgress,
            projectFilesOverride: projectFilesPlacement.projectFilesOverride,
            projectFilesOutcome: projectFilesPlacement.projectFilesOutcome,
            onProjectFilesChange: projectFilesPlacement.onProjectFilesChange,
            placementPreset: managedMachineSelection?.selection.kind === 'preset' ? { presetId: managedMachineSelection.selection.id,
                name: readManagedMachineSelectionName(managedMachineSelection) } : null,
            remoteWorkspace: remoteWorkspacePlacement.outcome,
            ...(!hostSpawnExecutor && selectedMachine && canManageMachine(selectedMachine) ? { onOverrideChange: changeIsolationOverride } : {}) },
        requesterIsolation: ownIsolation,
        instructionsCreation,
        botCreation: isBotDraft
            ? { nameStore: sessionNameStore, onSessionNameChange, face: botDraftFace, onFaceChange: onBotFaceChange }
            : undefined,
        useEnhancedSessionWizard,
        popoverBoundaryRef,
        carriedOver: sourceContextState.carriedOver,
        temporaryComputerLaunch,
        managedMachineDraft: { selection: managedMachineSelection, acquisition: managedMachineAcquisition,
            onAcquisitionChange: onManagedMachineAcquisitionChange,
            select: selectManagedMachine, progress: managedMachineCreationProgress,
            retryCreation: retryManagedMachineCreation, changeMachine: changeManagedMachine, editSettings: editManagedMachineSettings,
            ...(retainedManagedMachine ? { retainedMachine: { machine: retainedManagedMachine.machine } } : {}),
            retrySetup: retryManagedMachineSetup, continueWithoutSetup: continueWithoutManagedMachineSetup,
            cancel: cancelManagedMachineCreation, retire: retireManagedMachineCreationDraft },
        simplePanelProps,
        checkoutCreationDraft,
        setCheckoutCreationDraft,
        wizardLayoutProps,
        wizardSectionPresentation: newSessionWizardSectionPresentationV1,
        wizardUseColumnLayout,
        wizardProfilesProps,
        wizardAgentProps,
        wizardMachineProps,
        wizardFooterProps: destinationWizardFooterProps,
    }), managedDefaults: {
        context: creationDefaultsContext,
        unavailableDefaults: managedSessionDefaults.projectRead.data?.unavailableDefaults,
        agentTarget: resolveManagedSessionDefaults({ ...managedSessionDefaults.read.context,
            agentTargetKey: selectedBackendTargetKey,
            ...(authoredBackendTarget && canonicalAgentTarget ? { explicitChoices: { defaultAgentTarget: canonicalAgentTarget } } : {}),
        }).agentTarget,
        approvalProfileId: approvalProfileDecision,
        projectRead: managedSessionDefaults.projectRead,
    } };
}
