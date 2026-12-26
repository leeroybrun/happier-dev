import { useNewSessionWizardProps } from '@/components/sessions/new/hooks/useNewSessionWizardProps';

type NewSessionWizardParams = Parameters<typeof useNewSessionWizardProps>[0];
type ModelOptionsProbe = NonNullable<NewSessionWizardParams['modelOptionsProbe']>;
type AcpSessionModeProbe = NonNullable<NewSessionWizardParams['acpSessionModeProbe']>;
type AcpConfigOptionsProbe = NonNullable<NewSessionWizardParams['acpConfigOptionsProbe']>;

type ModelOptionsProbeState = ModelOptionsProbe;

type AcpSessionModeProbeState = Readonly<{
    phase: AcpSessionModeProbe['phase'];
    onRefresh: AcpSessionModeProbe['onRefresh'];
}>;

type AcpConfigOptionsProbeState = Readonly<{
    phase: AcpConfigOptionsProbe['phase'];
    onRefresh: AcpConfigOptionsProbe['onRefresh'];
    failed?: boolean;
    refreshErrorMessage?: string;
}>;

export function useNewSessionScreenWizardProps(params: Readonly<{
    focused?: boolean;
    layout: Pick<
        NewSessionWizardParams,
        | 'theme'
        | 'styles'
        | 'safeAreaTop'
        | 'safeAreaBottom'
        | 'headerHeight'
        | 'newSessionTopPadding'
        | 'newSessionSidePadding'
        | 'newSessionBottomPadding'
        | 'shouldBottomAnchor'
    >;
    sectionPresentation?: NewSessionWizardParams['sectionPresentation'];
    useColumnLayout?: NewSessionWizardParams['useColumnLayout'];
    profiles: Pick<
        NewSessionWizardParams,
        | 'profiles'
        | 'favoriteProfileIds'
        | 'setFavoriteProfileIds'
        | 'selectedProfileId'
        | 'startAsLabel'
        | 'roleSelection'
        | 'crewSelection'
        | 'useOwnAccountForThisStart'
        | 'openStartAs'
        | 'closeStartAs'
        | 'onPressDefaultEnvironment'
        | 'onPressProfile'
        | 'selectedMachineId'
        | 'getProfileDisabled'
        | 'getProfileSubtitleExtra'
        | 'handleAddProfile'
        | 'openProfileEdit'
        | 'handleDuplicateProfile'
        | 'handleDeleteProfile'
        | 'suppressNextSecretAutoPromptKeyRef'
        | 'openSecretRequirementModal'
        | 'profilesGroupTitles'
    >;
    profileSecrets: Pick<
        NewSessionWizardParams,
        | 'machineEnvPresence'
        | 'secrets'
        | 'secretBindingsByProfileId'
        | 'selectedSecretIdByProfileIdByEnvVarName'
        | 'sessionOnlySecretValueByProfileIdByEnvVarName'
    >;
    installables: Pick<NewSessionWizardParams, 'wizardInstallableDeps' | 'selectedMachineCapabilities' | 'capabilitiesCacheKeySalt'>;
    agent: Pick<
        NewSessionWizardParams,
        | 'cliAvailability'
        | 'tmuxRequested'
        | 'enabledAgentIds'
        | 'isAgentSelectable'
        | 'agentType'
        | 'agentLabel'
        | 'agentPending'
        | 'setAgentType'
        | 'agentPickerOptions'
        | 'onAgentPickerSelect'
        | 'selectedBackendEntry'
        | 'modelOptions'
        | 'onModelPickerOpenChange'
        | 'onAgentPickerVisibilityChange'
        | 'modelPickerPresentation'
        | 'favoriteModelSelections'
        | 'setFavoriteModelSelections'
        | 'acpSessionModeOptions'
        | 'acpSessionModeId'
        | 'setAcpSessionModeId'
        | 'acpConfigOptions'
        | 'acpModelConfigOptionId'
        | 'acpConfigOptionOverrides'
        | 'setAcpConfigOptionOverride'
        | 'modelMode'
        | 'modelSelection'
        | 'setModelMode'
        | 'setModelSelection'
        | 'modelSourceBrowse'
        | 'modelCatalogConnectedServices'
        | 'modelAccountCatalog'
        | 'selectedProviderModelGroups'
        | 'teamCredentialResources'
        | 'teamCredentialDisplayNames'
        | 'teamNameById'
        | 'homeNameByTeamId'
        | 'teamCredentialResourceStatusByKey'
        | 'teamCredentialCatalogCondition'
        | 'selectedTeamCredentialModel'
        | 'onSelectTeamCredentialModel'
        | 'providerModelGroups'
        | 'hiddenProviderModelSources'
        | 'declarationContext'
        | 'providerModelProjectionAuthoritative'
        | 'providerModelProjectionResolving'
        | 'providerModelProjectionError'
        | 'providerModelProjectionFailures'
        | 'providerCombinedProjection'
        | 'providerCombinedProjectionRequested'
        | 'retryProviderModelProjection'
        | 'providerModelProjectionApproval'
        | 'providerCurrentSelectionRecovery'
        | 'hiddenNativeModelKeys'
        | 'selectedIndicatorColor'
        | 'profileMap'
        | 'permissionMode'
        | 'nativeSandbox'
        | 'permissionModeLock'
        | 'allowedPermissionModes'
        | 'permissionModeAttribution'
        | 'handlePermissionModeChange'
    > & Readonly<{
        selectedBackendTargetKey: string;
        selectedBackendEntryTargetKey?: string;
        agentPickerSelectedOptionId?: string | null;
        modelOptionsProbeState: ModelOptionsProbeState;
        acpSessionModeProbeState: AcpSessionModeProbeState;
        acpConfigOptionsProbeState: AcpConfigOptionsProbeState;
    }>;
    machine: Pick<
        NewSessionWizardParams,
        | 'machines'
        | 'machineGroups'
        | 'machinePoolGroups'
        | 'temporaryComputerProjection'
        | 'targetServerId'
        | 'selectedMachine'
        | 'recentMachines'
        | 'favoriteMachineItems'
        | 'useMachinePickerSearch'
        | 'refreshMachineData'
        | 'setSelectedMachineId'
        | 'getBestPathForMachine'
        | 'setSelectedPath'
        | 'setDraftSelectedPath'
        | 'favoriteMachines'
        | 'selectedPath'
        | 'recentPaths'
        | 'usePathPickerSearch'
        | 'favoriteDirectories'
        | 'setFavoriteDirectories'
    >;
    footer: Pick<
        NewSessionWizardParams,
        | 'isTemporaryComputer'
        | 'promptStore'
        | 'composerDocument'
        | 'composerReferenceHost'
        | 'composerFileScope'
        | 'setSessionPrompt'
        | 'handleCreateSession'
        | 'automationSubmit'
        | 'automationStatus'
        | 'newSessionAfterSendMode'
        | 'registerTemporaryComputerReplacementLaunch'
        | 'canCreate'
        | 'isCreating'
        | 'pendingLaunchAttempt'
        | 'launchPendingPreviewText'
        | 'providerLaunchError'
        | 'retryProviderLaunch'
        | 'launchApproval'
        | 'submitAccessibilityLabel'
        | 'emptyAutocompleteKinds'
        | 'emptyAutocompleteSuggestions'
        | 'connectionStatus'
        | 'machinePopover'
        | 'pathPopover'
        | 'folderChipState'
        | 'onRemoveFolder'
        | 'resumeSessionId'
        | 'resumePopover'
        | 'isResumeSupportChecking'
        | 'sessionPromptInputMaxHeight'
        | 'agentInputExtraActionChips'
        | 'sourceContextPresentation'
        | 'attachmentFlowId'
        | 'statusBadges'
        | 'composerTopContent'
        | 'composerPickerRequest'
        | 'composerBottomContent'
        | 'statusTrailingActions'
    >;
}>): ReturnType<typeof useNewSessionWizardProps> {
    const {
        selectedBackendTargetKey,
        selectedBackendEntryTargetKey,
        agentPickerSelectedOptionId,
        modelOptionsProbeState,
        acpSessionModeProbeState,
        acpConfigOptionsProbeState,
        ...agentProps
    } = params.agent;

    return useNewSessionWizardProps({
        focused: params.focused,
        ...params.layout,
        ...params.profiles,
        ...params.profileSecrets,
        ...params.installables,
        sectionPresentation: params.sectionPresentation,
        useColumnLayout: params.useColumnLayout,
        ...agentProps,
        ...params.machine,
        ...params.footer,
        agentPickerSelectedOptionId: agentPickerSelectedOptionId ?? selectedBackendEntryTargetKey ?? selectedBackendTargetKey,
        modelOptionsProbe: modelOptionsProbeState,
        acpSessionModeProbe: acpSessionModeProbeState,
        acpConfigOptionsProbe: acpConfigOptionsProbeState,
    });
}
