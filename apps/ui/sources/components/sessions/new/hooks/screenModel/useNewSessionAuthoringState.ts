import type { Settings } from '@/sync/domains/settings/settings';
import * as React from 'react';
import { useServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';

import { buildNewSessionAuthoringContext } from '@/components/sessions/authoring/context/buildNewSessionAuthoringContext';
import {
    buildNewSessionAuthoringDraftFromResolvedInputs,
    buildPersistedNewSessionDraftFromAuthoringDraft,
} from '@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters';
import type { SessionAuthoringDraft } from '@/components/sessions/authoring/draft/sessionAuthoringDraft';
import { resolveNewSessionCompatAgentType } from '@/components/sessions/new/modules/resolveNewSessionCompatAgentType';
import { writeNewSessionAuthoringDraftToRepository } from '@/components/sessions/composer/newSessionDraftRepositoryAdapter';
import { resolveTerminalSpawnOptions, type TerminalSpawnSettings } from '@/sync/domains/settings/terminalSettings';
import { getStorage } from '@/sync/domains/state/storageStore';
import { normalizeSessionAuthoringConnectedServices } from '@/sync/domains/sessionAuthoring/sessionAuthoringNormalization';
import type { NewSessionAutomationDraft } from '@/sync/domains/automations/automationDraft';
import type { Machine } from '@/sync/domains/state/storageTypes';
import type { NewSessionCheckoutCreationDraft } from '@/sync/domains/state/newSessionCheckoutDraft';
import type { PermissionMode } from '@/sync/domains/permissions/permissionTypes';
import type { AgentExecutionTargetV1} from '@happier-dev/protocol/agents/executionTargetV1';
import type { BackendTargetRefV2} from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import type { SessionModelSelection} from '@happier-dev/protocol/providers/selection/v2';
import { sessionModelSelectionV2TeamBindingIntent } from '@happier-dev/protocol/providers/selection/v2';
import type { SessionOrganizationPlacementV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import type { AgentId } from '@/agents/catalog/catalog';
import type { PluginUiSessionPlacementCandidateV1, PluginUiSessionPlacementProjectQueryV1 } from '@happier-dev/protocol/plugins/ui';
import type { NewSessionPromptStore } from './newSessionPromptStore';
import type { BackendNewSessionOptionStateByTargetKey } from '@/utils/sessions/backendNewSessionOptionState';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import {
    createNewSessionDraftPersistenceBinding,
    persistNewSessionDraftAndPause,
} from './newSessionDraftPersistenceBinding';
import type { MachineSpawnReadiness } from '@/sync/domains/machines/identity/resolveMachineSpawnReadiness';
import type { NewSessionDraft } from '@/sync/domains/state/persistence';
import type { ManagedMachineSelectionDraft, ManagedMachineAcquisitionDraft } from '@/sync/domains/state/newSessionManagedMachineDraft';
import type { NewSessionPlacementForPersistence } from './useNewSessionMachinePathState';

type PersistedDraft = Omit<ReturnType<typeof buildPersistedNewSessionDraftFromAuthoringDraft>, 'executionTarget'> & {
    executionTarget?: SessionAuthoringDraft['executionTarget'];
};
type BuildResolvedInputs = Parameters<typeof buildNewSessionAuthoringDraftFromResolvedInputs>[0];
type BuildPersistedInputs = Parameters<typeof buildPersistedNewSessionDraftFromAuthoringDraft>[0];

export function useNewSessionAuthoringState(params: Readonly<{
    automationDraft: NewSessionAutomationDraft;
    automationFeatureEnabled: boolean;
    selectedMachineId: string | null;
    targetServerId: string | null;
    windowsRemoteSessionLaunchModeOverride: BuildPersistedInputs['windowsRemoteSessionLaunchModeOverride'];
    selectedMachine: Machine | null;
    hostBoundMachineId?: string | null;
    selectedMachineSpawnReadiness?: MachineSpawnReadiness | null;
    /** The authored folder; kept while there is no folder, so choosing it again restores it. */
    selectedPath: string;
    /** `managed`: no folder (the machine keeps a private one). What the person chose; the saved draft keeps it. */
    directoryKind: 'path' | 'managed';
    /** What the work composed here starts in, with a Preset's own "no folder" and the cloud applied. */
    launchDirectoryKind: 'path' | 'managed';
    executionTarget: SessionAuthoringDraft['executionTarget'];
    managedMachineSelection?: ManagedMachineSelectionDraft | null;
    /** Read as the draft is written: a start captured earlier writes it too, and must not forget the computer made since. */
    getManagedMachineAcquisition?: () => ManagedMachineAcquisitionDraft | null;
    temporaryComputerActivationRef?: SessionAuthoringDraft['temporaryComputerActivationRef'];
    organizationPlacement: SessionOrganizationPlacementV1;
    spaceMembership?: NewSessionDraft['spaceMembership'];
    access?: SessionAuthoringDraft['access'];
    primaryTeamId?: SessionAuthoringDraft['primaryTeamId'];
    projectContext?: SessionAuthoringDraft['projectContext'];
    teamCredentialBindings?: SessionAuthoringDraft['teamCredentialBindings'];
    initialTriggers?: SessionAuthoringDraft['initialTriggers'];
    getSessionName?: () => string;
    getInstructionsDraft?: () => SessionAuthoringDraft['instructionsDraft'];
    getInstructionsPromptStack?: () => SessionAuthoringDraft['promptStack'];
    initialSessionFacts?: SessionAuthoringDraft['initialSessionFacts'];
    memoryEnabled?: SessionAuthoringDraft['memoryEnabled'];
    isolationOverride?: SessionAuthoringDraft['isolationOverride'];
    sessionPlacement?: SessionAuthoringDraft['sessionPlacement'];
    agentEnvironment?: Readonly<{
        placement: SessionAuthoringDraft['sessionPlacement'];
        providerEnvironment?: SessionAuthoringDraft['providerEnvironment'];
        providerSessionResume?: SessionAuthoringDraft['providerSessionResume'];
        checkoutPath?: string;
    }>;
    checkoutCreationDraft: NewSessionCheckoutCreationDraft | null;
    /** The person's own choice: the draft must not keep a saved default as one. */
    checkoutForPersistence?: Readonly<{ value: NewSessionCheckoutCreationDraft | null | undefined }>;
    promptStore: NewSessionPromptStore;
    /** Compatibility-only bundled identity for persisted legacy draft fields. */
    staticAgentId: AgentId | null;
    backendTarget: BackendTargetRefV2 | null;
    agentTarget: AgentExecutionTargetV1 | null;
    transcriptStorage: BuildResolvedInputs['transcriptStorage'];
    selectedProfileId: string | null;
    authoredAgentChoice?: BuildResolvedInputs['authoredAgentChoice'];
    keepRunningAsBot?: true;
    approvalProfileId?: SessionAuthoringDraft['approvalProfileId'];
    multiProviderPoolId?: SessionAuthoringDraft['multiProviderPoolId'];
    resumeSessionId: string;
    permissionMode: PermissionMode;
    permissionModeForPersistence?: PermissionMode;
    permissionModeExplicit?: boolean;
    modelSelection: SessionModelSelection | null;
    modelSelectionForPersistence?: Readonly<{ value: SessionModelSelection | null | undefined }>;
    /** The person's own sharing, when an inherited Team model adds to it for this start only. */
    accessForPersistence?: Pick<SessionAuthoringDraft, 'access' | 'primaryTeamId'>;
    /** Mode and options come from the Preset or Crew row; the draft keeps following it. */
    engineOptionsInherited?: boolean;
    placementForPersistence?: NewSessionPlacementForPersistence;
    capabilitySelection: BuildResolvedInputs['capabilitySelection'];
    agentNewSessionOptions: Record<string, unknown> | null;
    settings: TerminalSpawnSettings & Pick<Settings, 'sessionWindowsTerminalWindowName'>;
    effectiveWindowsRemoteSessionLaunchMode: BuildResolvedInputs['windowsRemoteSessionLaunchMode'];
    acpSessionModeId: string | null;
    sessionConfigOptionOverrides: BuildResolvedInputs['sessionConfigOptionOverrides'];
    automationRequestedByRoute: boolean;
    selectedSecretId: string | null;
    selectedSecretIdByProfileIdByEnvVarName: BuildPersistedInputs['selectedSecretIdByProfileIdByEnvVarName'];
    getSessionOnlySecretValueEncByProfileIdByEnvVarName: () => BuildPersistedInputs['sessionOnlySecretValueEncByProfileIdByEnvVarName'];
    backendNewSessionOptionStateByTargetKey: BackendNewSessionOptionStateByTargetKey;
    composerAttachments?: BuildPersistedInputs['composerAttachments'];
    draftScope?: ServerAccountScope | null;
    draftId?: string;
    launchUserAttemptId?: string | null;
    restoringManagedDraft?: boolean;
    placementCandidates?: readonly PluginUiSessionPlacementCandidateV1[];
    placementProjectQuery?: PluginUiSessionPlacementProjectQueryV1 | null;
    authoringOrigin?: NewSessionDraft['authoringOrigin'];
}>): Readonly<{
    authoringContext: ReturnType<typeof buildNewSessionAuthoringContext>;
    currentAuthoringDraft: SessionAuthoringDraft;
    /**
     * Rebuilds the authoring draft from live input at the moment it is called.
     *
     * `currentAuthoringDraft` is a render projection and can lag the composer,
     * so an action that hands the draft somewhere else — persisting, submitting
     * or the Automation chip — must build from here instead.
     */
    buildCurrentAuthoringDraft: (effectiveAutomationDraft: NewSessionAutomationDraft) => SessionAuthoringDraft;
    effectiveAutomationDraft: NewSessionAutomationDraft;
    canCreate: boolean;
    buildCurrentPersistedDraft: () => PersistedDraft;
    persistDraftIfEnabled: (draft: PersistedDraft, materializationIntent?: 'seeded' | 'launchInterrupted') => void;
    persistCurrentDraftAndPause: (scope: ServerAccountScope) => void;
    pauseDraftPersistence: (scope: ServerAccountScope) => void;
    resumeDraftPersistence: (scope: ServerAccountScope) => void;
    disableDraftPersistence: () => void;
    draftPersistenceEnabled: boolean;
    draftPersistenceGenerationRef: React.MutableRefObject<number>;
}> {
    const { binding } = useServerCredentialAccountScopeBinding(params.targetServerId);
    const scope = binding?.isCurrent() ? binding.scope : null;
    const initiallyFrozenByActivation = params.draftScope !== null
        && params.draftScope !== undefined
        && params.temporaryComputerActivationRef != null;
    const [draftPersistenceEnabled, setDraftPersistenceEnabled] = React.useState(!initiallyFrozenByActivation);
    const draftPersistenceBindingRef = React.useRef(createNewSessionDraftPersistenceBinding(params.draftScope ?? null));
    draftPersistenceBindingRef.current.follow(params.draftScope ?? null);
    // Reopening a waiting draft must be frozen before the first autosave effect,
    // including while an explicitly routed Home binding resolves after mount.
    if (params.draftScope && params.temporaryComputerActivationRef != null) {
        draftPersistenceBindingRef.current.pause(params.draftScope);
    }
    const draftPersistenceGenerationRef = React.useRef(0);
    React.useEffect(() => {
        if (params.draftScope && params.temporaryComputerActivationRef != null) {
            setDraftPersistenceEnabled(false);
        }
    }, [params.draftScope, params.temporaryComputerActivationRef]);
    const draftAgentId = React.useMemo(() => resolveNewSessionCompatAgentType({
        backendTarget: params.backendTarget,
        persistedAgentId: readLastUsedBackendSelection(getStorage().getState().settingsScope).lastUsedAgent,
        selectedBuiltInAgentId: params.staticAgentId,
    }), [params.backendTarget, params.staticAgentId]);

    // The live composer text is read from its store at build time instead of being a render
    // dependency: typing must not rebuild the authoring draft, but every build (render-time
    // or imperative, e.g. persist/submit) must see the current text.
    const promptStore = params.promptStore;
    const { agentEnvironment } = params;
    const { launchDirectoryKind } = params;
    const launchDirectory = agentEnvironment ? agentEnvironment.checkoutPath ?? '' : params.selectedPath;
    const buildCurrentAuthoringDraft = React.useCallback((effectiveAutomationDraft: NewSessionAutomationDraft) => {
        const sessionPrompt = promptStore.getPrompt();
        return buildNewSessionAuthoringDraftFromResolvedInputs({
        sessionName: params.getSessionName?.(),
        instructionsDraft: params.getInstructionsDraft?.(),
        promptStack: params.getInstructionsPromptStack?.(),
        initialSessionFacts: params.initialSessionFacts,
        memoryEnabled: params.memoryEnabled,
        isolationOverride: params.isolationOverride,
        sessionPlacement: agentEnvironment ? agentEnvironment.placement : params.sessionPlacement,
        providerEnvironment: agentEnvironment?.providerEnvironment,
        providerSessionResume: agentEnvironment?.providerSessionResume,
        executionTarget: params.executionTarget,
        temporaryComputerActivationRef: params.temporaryComputerActivationRef,
        directory: launchDirectory,
        directoryKind: launchDirectoryKind,
        checkoutCreationDraft: agentEnvironment ? null : params.checkoutCreationDraft,
        organizationPlacement: params.organizationPlacement,
        access: params.access,
        primaryTeamId: params.primaryTeamId,
        projectContext: params.projectContext,
        teamCredentialBindings: params.teamCredentialBindings,
        initialTriggers: agentEnvironment ? undefined : params.initialTriggers,
        prompt: sessionPrompt,
        displayText: sessionPrompt,
        agentTarget: params.agentTarget,
        transcriptStorage: params.transcriptStorage ?? null,
        profileId: params.selectedProfileId ?? null,
        authoredAgentChoice: params.authoredAgentChoice,
        keepRunningAsBot: params.keepRunningAsBot,
        approvalProfileId: params.approvalProfileId,
        multiProviderPoolId: params.multiProviderPoolId,
        environmentVariables: null,
        resumeSessionId: agentEnvironment ? null : params.resumeSessionId,
        permissionMode: params.permissionMode,
        permissionModeUpdatedAt: null,
        modelSelection: params.modelSelection,
        capabilitySelection: params.capabilitySelection ?? null,
        connectedServices: normalizeSessionAuthoringConnectedServices(params.agentNewSessionOptions?.connectedServices ?? null),
        terminal: resolveTerminalSpawnOptions({
            settings: params.settings,
            machineId: params.selectedMachineId,
        }) ?? null,
        windowsRemoteSessionLaunchMode: params.effectiveWindowsRemoteSessionLaunchMode ?? null,
        windowsRemoteSessionConsole: null,
        // Reuse the destination's Windows applicability decision for its Account default.
        windowsTerminalWindowName: params.effectiveWindowsRemoteSessionLaunchMode != null
            && typeof params.settings.sessionWindowsTerminalWindowName === 'string'
            ? params.settings.sessionWindowsTerminalWindowName.trim() || null
            : null,
        runtimeDescriptorV1: null,
        acpSessionModeId: params.acpSessionModeId ?? null,
        sessionConfigOptionOverrides: params.sessionConfigOptionOverrides,
        automation: effectiveAutomationDraft.enabled && effectiveAutomationDraft.creationMode !== 'composer'
            ? effectiveAutomationDraft : null,
        });
    }, [
        agentEnvironment,
        params.getSessionName,
        params.getInstructionsDraft,
        params.getInstructionsPromptStack,
        params.initialSessionFacts,
        params.memoryEnabled,
        params.isolationOverride,
        params.sessionPlacement,
        params.acpSessionModeId,
        params.temporaryComputerActivationRef,
        params.staticAgentId,
        params.agentNewSessionOptions,
        params.backendTarget,
        params.agentTarget,
        params.checkoutCreationDraft,
        draftAgentId,
        params.effectiveWindowsRemoteSessionLaunchMode,
        params.capabilitySelection,
        params.modelSelection,
        params.permissionMode,
        params.resumeSessionId,
        params.selectedMachineId,
        launchDirectory,
        launchDirectoryKind,
        params.executionTarget,
        params.organizationPlacement,
        params.access,
        params.primaryTeamId,
        params.projectContext,
        params.teamCredentialBindings,
        params.initialTriggers,
        params.selectedProfileId,
        params.authoredAgentChoice,
        params.keepRunningAsBot,
        params.approvalProfileId,
        params.multiProviderPoolId,
        params.sessionConfigOptionOverrides,
        promptStore,
        params.settings,
        params.transcriptStorage,
    ]);

    const authoringContext = React.useMemo(() => buildNewSessionAuthoringContext({
        automationDraft: params.automationDraft,
        automationFeatureEnabled: params.automationFeatureEnabled,
        selectedMachineId: params.selectedMachineId,
        managedMachineSelection: params.managedMachineSelection,
        selectedMachine: params.selectedMachine,
        scope,
        hostBoundMachineId: params.hostBoundMachineId,
        selectedMachineSpawnReadiness: params.selectedMachineSpawnReadiness ?? null,
        selectedPath: launchDirectory,
        directoryKind: launchDirectoryKind,
        buildDraft: buildCurrentAuthoringDraft,
    }), [
        launchDirectoryKind,
        buildCurrentAuthoringDraft,
        params.automationDraft,
        params.automationFeatureEnabled,
        params.selectedMachine,
        params.hostBoundMachineId,
        params.selectedMachineSpawnReadiness,
        params.managedMachineSelection,
        params.selectedMachineId,
        launchDirectory,
        scope,
    ]);

    const currentAuthoringDraft = authoringContext.draft;
    const effectiveAutomationDraft = authoringContext.effectiveAutomationDraft;
    const canCreate = authoringContext.canSubmit;

    const buildCurrentPersistedDraft = React.useCallback(() => {
        // Rebuild from the live composer text rather than the last-rendered draft: the model
        // no longer re-renders per keystroke, so `currentAuthoringDraft` can lag the input.
        let draft = buildCurrentAuthoringDraft(agentEnvironment ? params.automationDraft : effectiveAutomationDraft);
        // An automation that is off is written too, so removing it clears the saved one.
        if (params.automationDraft.creationMode === 'composer' || !params.automationDraft.enabled) {
            draft = { ...draft, automation: params.automationDraft };
        }
        // A Preset's "no folder" is never saved as the person's own choice: another Preset may bring the folder back.
        draft = { ...draft, directoryKind: params.directoryKind,
            ...(params.checkoutForPersistence && !agentEnvironment ? { checkoutCreationDraft: params.checkoutForPersistence.value } : {}) };
        if (agentEnvironment) {
            draft = {
                ...draft,
                directory: params.selectedPath,
                checkoutCreationDraft: params.checkoutForPersistence ? params.checkoutForPersistence.value : params.checkoutCreationDraft,
                sessionPlacement: params.sessionPlacement,
                resumeSessionId: params.resumeSessionId,
                providerEnvironment: undefined,
                providerSessionResume: undefined,
                initialTriggers: params.initialTriggers,
            };
        }
        if (params.accessForPersistence) draft = { ...draft, ...params.accessForPersistence };
        if (params.engineOptionsInherited) draft = { ...draft, acpSessionModeId: null, sessionConfigOptionOverrides: null };
        if (params.modelSelectionForPersistence) {
            const selection = params.modelSelectionForPersistence.value;
            const otherBindings = draft.teamCredentialBindings?.filter((binding) => binding.slot.kind !== 'provider_model');
            const teamBinding = selection?.v === 2 && selection.ref.source === 'team_resource'
                ? sessionModelSelectionV2TeamBindingIntent(selection)
                : null;
            draft = {
                ...draft,
                modelSelection: selection,
                teamCredentialBindings: teamBinding ? [...(otherBindings ?? []), teamBinding] : otherBindings,
            };
        }
        const placement = params.placementForPersistence;
        if (placement || !params.automationRequestedByRoute) {
            draft = {
                ...draft,
                ...(placement ? { executionTarget: placement.executionTarget ?? null } : {}),
                directory: placement?.selectedPath ?? params.selectedPath,
            };
        }
        const persistedDraft = buildPersistedNewSessionDraftFromAuthoringDraft({
            draft,
            managedMachineSelection: params.placementForPersistence
                ? params.placementForPersistence.managedMachineSelection : params.managedMachineSelection,
            managedMachineAcquisition: params.getManagedMachineAcquisition?.(),
            machineId: params.placementForPersistence
                ? params.placementForPersistence.selectedMachineId : params.selectedMachineId,
            targetServerId: params.targetServerId,
            windowsRemoteSessionLaunchModeOverride: params.windowsRemoteSessionLaunchModeOverride,
            entryIntent: params.automationRequestedByRoute ? 'automation' : 'session',
            selectedSecretId: params.selectedSecretId,
            selectedSecretIdByProfileIdByEnvVarName: params.selectedSecretIdByProfileIdByEnvVarName,
            sessionOnlySecretValueEncByProfileIdByEnvVarName: params.getSessionOnlySecretValueEncByProfileIdByEnvVarName(),
            backendNewSessionOptionStateByTargetKey: params.backendNewSessionOptionStateByTargetKey,
            composerAttachments: params.composerAttachments,
            placementCandidates: params.placementCandidates,
            placementProjectQuery: params.placementProjectQuery,
            preferredPersistedAgentId: draftAgentId,
            updatedAt: Date.now(),
        });

        const launchUserAttemptId = typeof params.launchUserAttemptId === 'string'
            ? params.launchUserAttemptId.trim()
            : '';
        return {
            ...persistedDraft,
            permissionMode: params.permissionModeForPersistence ?? params.permissionMode,
            ...(params.permissionModeExplicit === true ? { permissionModeExplicit: true } : {}),
            ...(params.placementForPersistence ? { executionTarget: params.placementForPersistence.executionTarget,
                placementExplicit: params.placementForPersistence.placementExplicit } : {}),
            ...(params.spaceMembership === undefined ? {} : { spaceMembership: params.spaceMembership }),
            ...(params.authoringOrigin === undefined ? {} : { authoringOrigin: params.authoringOrigin }),
            ...(launchUserAttemptId ? { launchUserAttemptId } : {}),
            agentType: resolveNewSessionCompatAgentType({
                backendTarget: persistedDraft.backendTarget ?? null,
                persistedAgentId: draftAgentId,
                selectedBuiltInAgentId: params.staticAgentId ?? draftAgentId,
            }),
        };
    }, [
        agentEnvironment,
        params.automationDraft,
        params.initialTriggers,
        buildCurrentAuthoringDraft,
        effectiveAutomationDraft,
        params.checkoutForPersistence?.value,
        params.checkoutCreationDraft,
        params.directoryKind,
        params.resumeSessionId,
        params.sessionPlacement,
        params.staticAgentId,
        params.backendNewSessionOptionStateByTargetKey,
        params.composerAttachments,
        params.placementCandidates,
        params.placementProjectQuery,
        params.managedMachineSelection,
        params.getManagedMachineAcquisition,
        params.modelSelectionForPersistence,
        params.accessForPersistence,
        params.engineOptionsInherited,
        params.permissionModeForPersistence,
        params.permissionModeExplicit,
        params.placementForPersistence,
        params.automationRequestedByRoute,
        draftAgentId,
        params.getSessionOnlySecretValueEncByProfileIdByEnvVarName,
        params.launchUserAttemptId,
        params.authoringOrigin,
        params.spaceMembership,
        params.selectedMachineId,
        params.selectedPath,
        params.selectedSecretId,
        params.selectedSecretIdByProfileIdByEnvVarName,
        params.targetServerId,
        params.windowsRemoteSessionLaunchModeOverride,
    ]);

    const restoringManagedDraftRef = React.useRef(params.restoringManagedDraft);
    restoringManagedDraftRef.current = params.restoringManagedDraft;
    const persistDraftIfEnabled = React.useCallback((draft: PersistedDraft, materializationIntent?: 'seeded' | 'launchInterrupted') => {
        const scope = draftPersistenceBindingRef.current.readScopeForWrite();
        if (!scope || !params.draftId || restoringManagedDraftRef.current) return;
        writeNewSessionAuthoringDraftToRepository({
            scope,
            draftId: params.draftId,
            draft,
            preserveLiveSessionName: true,
            materializationIntent,
        });
    }, [params.draftId]);

    const pauseDraftPersistence = React.useCallback((scope: ServerAccountScope) => {
        draftPersistenceBindingRef.current.pause(scope);
        draftPersistenceGenerationRef.current += 1;
        setDraftPersistenceEnabled(false);
    }, []);

    const persistCurrentDraftAndPause = React.useCallback((scope: ServerAccountScope) => {
        const draftId = params.draftId;
        if (!draftId) {
            throw new Error('runner_creator_draft_unavailable');
        }
        persistNewSessionDraftAndPause({
            binding: draftPersistenceBindingRef.current,
            scope,
            persist: (exactScope) => {
                writeNewSessionAuthoringDraftToRepository({
                    scope: exactScope,
                    draftId,
                    draft: buildCurrentPersistedDraft(),
                });
            },
        });
        draftPersistenceGenerationRef.current += 1;
        setDraftPersistenceEnabled(false);
    }, [buildCurrentPersistedDraft, params.draftId]);

    const resumeDraftPersistence = React.useCallback((scope: ServerAccountScope) => {
        if (!draftPersistenceBindingRef.current.resume(scope)) return;
        draftPersistenceGenerationRef.current += 1;
        setDraftPersistenceEnabled(true);
    }, []);

    const disableDraftPersistence = React.useCallback(() => {
        draftPersistenceBindingRef.current.disable();
        draftPersistenceGenerationRef.current += 1;
        setDraftPersistenceEnabled(false);
    }, []);

    return {
        authoringContext,
        currentAuthoringDraft,
        buildCurrentAuthoringDraft,
        effectiveAutomationDraft,
        canCreate,
        buildCurrentPersistedDraft,
        persistDraftIfEnabled,
        persistCurrentDraftAndPause,
        pauseDraftPersistence,
        resumeDraftPersistence,
        disableDraftPersistence,
        draftPersistenceEnabled,
        draftPersistenceGenerationRef,
    };
}
import { readLastUsedBackendSelection } from '@/sync/domains/state/newSessionTargetUiState';
