import * as React from 'react';
import type { SessionPlacementSelectionV1, SessionProjectFilesSourceV1, SessionProjectFilesV1 } from '@happier-dev/protocol/sessions/creation/sessionPlacementSelectionV1';
import type { SessionAuthoringDraft } from '@/components/sessions/authoring/draft/sessionAuthoringDraft';
import type { ManagedMachineSelectionDraft } from '@/sync/domains/state/newSessionManagedMachineDraft';
import {
    projectFilesOptionId,
    projectFilesValueForOption,
    type ProjectFilesOptionId,
} from '@/sync/domains/machines/projectFiles/projectFilesOptions';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { normalizeWorkspaceRootPathV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import type { ScmCredentialFreeRepositorySelectorV1 } from '@happier-dev/protocol/scm/repositoryClone';
import type { QualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import type { GitHubAppCloneSelectionV1 } from '@happier-dev/protocol/identity/githubApps';
import { rememberLastNewSessionProjectAgent, useLastNewSessionProjectAgent } from '@/sync/domains/state/newSessionTargetUiState';
import type { AgentControllerWorkspaceSupport } from '@/agents/backendCatalog/currentAgentCapabilities';

export type NewSessionProjectFilesOutcome = Readonly<{
    placementKind: SessionPlacementSelectionV1['kind'] | null;
    source?: SessionProjectFilesSourceV1;
}> & (Readonly<{ origin: 'default' }> | Readonly<{ origin: 'override'; choice: SessionProjectFilesV1 }>);


type ManagedProjectPlacementMode = 'in_place' | 'copy';
type InPlaceSelection = Extract<SessionPlacementSelectionV1, { kind: 'in_place' }>;
export type InPlaceAgentLocation = NonNullable<InPlaceSelection['agent']>;
/** `unknown` while the controller's declaration is being read: the requested choice stands rather than flipping. */
type ControllerAgentSupport = AgentControllerWorkspaceSupport;

const MANAGED_PROJECT_COPY_DEFAULT = { kind: 'copy_once' } as const satisfies SessionProjectFilesV1;

export type ManagedProjectPlacementModel = Readonly<{
    workspace: InPlaceSelection['workspace'];
    selected: ManagedProjectPlacementMode;
    /** Where the Agent runs while `selected === 'in_place'`: in the workspace (default) or on its controller. */
    agent: InPlaceAgentLocation;
    /** Whether the Agent can run from the controller; `unavailable` keeps it in the workspace. */
    controllerAgent: ControllerAgentSupport;
    /** Active Project files mode when `selected === 'copy'` (canonical `ProjectFilesOptionId`). */
    copyOptionId: ProjectFilesOptionId | null;
    /** Active Project files choice when `selected === 'copy'`. */
    projectFiles: SessionProjectFilesV1 | undefined;
    select: (mode: ManagedProjectPlacementMode) => void;
    /** Selects controller-copy placement with one of the canonical Project files modes. */
    selectCopyOption: (optionId: ProjectFilesOptionId) => void;
    /** Runs in place with the Agent there, and remembers that for this Project on this device. */
    selectAgent: (agent: InPlaceAgentLocation) => void;
}>;

/** The Project folder on a server or guest that the chosen Machine only opens: the folder isn't on that Machine. */
export function readSelectedManagedProject(input: Readonly<{
    selectedPath?: string;
    machine: Readonly<{ serverId: string; machineId: string }> | null;
    hydratedPlacement?: SessionPlacementSelectionV1;
}>): InPlaceSelection['workspace'] | undefined {
    const { hydratedPlacement: hydrated, machine } = input;
    const source = hydrated?.kind === 'machine' ? hydrated.projectFilesSource : undefined;
    const workspace = hydrated?.kind === 'in_place' ? hydrated.workspace
        : source && 'workspace' in source ? source.workspace : undefined;
    return workspace && machine && input.selectedPath
        && areServerProfileIdentifiersEquivalent(machine.serverId, workspace.serverId)
        && machine.machineId === workspace.controller.machineId
        && normalizeWorkspaceRootPathV1(input.selectedPath) === normalizeWorkspaceRootPathV1(workspace.rootPath)
        ? workspace : undefined;
}

/** Project files is part of the current placement, never an independent preference. */
export function useNewSessionProjectFilesPlacement(input: Readonly<{
    draftKey: string;
    selectedPath?: string;
    executionTarget: SessionAuthoringDraft['executionTarget'];
    managedMachineSelection: Pick<ManagedMachineSelectionDraft, 'selection'> | null;
    hydratedPlacement?: SessionPlacementSelectionV1;
    projectFilesSource?: SessionProjectFilesSourceV1;
    controllerAgent?: ControllerAgentSupport;
    agentEnvironmentSelected?: boolean;
}>): Readonly<{
    sessionPlacement: SessionPlacementSelectionV1 | undefined;
    localSessionPlacement: SessionPlacementSelectionV1 | undefined;
    projectFilesOverride: SessionProjectFilesV1 | undefined;
    projectFilesOutcome: NewSessionProjectFilesOutcome;
    managedProjectPlacement?: ManagedProjectPlacementModel;
    onProjectFilesChange: (value: SessionProjectFilesV1 | undefined) => void;
    selectCloudRepository: (selection: Readonly<{ source: ScmCredentialFreeRepositorySelectorV1; branch: string; gitAccount?: QualifiedConnectedAccountRef; gitHubApp?: GitHubAppCloneSelectionV1 }>) => void;
    selectCloudFolder: (source: SessionProjectFilesSourceV1) => void;
    selectCloudBranch: (branch: string) => void;
    selectCloudNoFolder: () => void;
}> {
    const selectedPreset = input.managedMachineSelection?.selection.kind === 'preset'
        ? input.managedMachineSelection.selection : null;
    const machine = input.executionTarget?.kind === 'machine' ? input.executionTarget.target : null;
    const placement = React.useMemo<Exclude<SessionPlacementSelectionV1, { kind: 'in_place' }> | undefined>(() => selectedPreset
        ? { kind: 'preset', homeId: selectedPreset.homeId, presetId: selectedPreset.id }
        : input.managedMachineSelection ? { kind: 'managed' }
            : machine ? { kind: 'machine', target: machine } : undefined,
    [input.managedMachineSelection, machine, selectedPreset]);
    const hydrated = input.hydratedPlacement;
    const hydratedSource = hydrated?.kind === 'machine' ? hydrated.projectFilesSource : undefined;
    const hydratedManagedSource = hydratedSource && 'workspace' in hydratedSource ? hydratedSource : undefined;
    const managedProject = readSelectedManagedProject({
        selectedPath: input.selectedPath, hydratedPlacement: hydrated,
        machine: placement?.kind === 'machine' ? placement.target : null,
    });
    const placementKey = placement?.kind === 'preset'
        ? JSON.stringify([input.draftKey, placement.kind, placement.homeId, placement.presetId])
        : placement?.kind === 'machine' ? JSON.stringify([input.draftKey, placement.kind, placement.target.serverId,
            input.executionTarget?.kind === 'machine' && input.executionTarget.selectionOrigin?.kind === 'machine_pool'
                ? `pool:${input.executionTarget.selectionOrigin.poolId}` : placement.target.machineId,
            managedProject?.workspaceId, managedProject?.controller.installationId])
            : placement ? JSON.stringify([input.draftKey, placement.kind]) : null;
    const matchingHydrated = placement?.kind === 'preset' && hydrated?.kind === 'preset'
        ? placement.homeId === hydrated.homeId && placement.presetId === hydrated.presetId ? hydrated : undefined
        : placement?.kind === 'machine' && hydrated?.kind === 'machine'
            && areServerProfileIdentifiersEquivalent(placement.target.serverId, hydrated.target.serverId)
            && placement.target.machineId === hydrated.target.machineId
            && (!hydratedManagedSource || managedProject)
            ? hydrated : placement?.kind === 'managed' && hydrated?.kind === 'managed' ? hydrated : undefined;
    const [edit, setEdit] = React.useState<Readonly<{
        key: string | null;
        value: SessionProjectFilesV1 | undefined;
        sourceOverride?: SessionProjectFilesSourceV1;
        managedProjectMode?: ManagedProjectPlacementMode;
        agent?: InPlaceAgentLocation;
    }> | null>(null);
    const currentEdit = edit?.key === placementKey ? edit : undefined;
    const managedProjectMode = managedProject
        ? currentEdit?.managedProjectMode ?? (hydratedManagedSource ? 'copy' : 'in_place')
        : undefined;
    const rememberedAgent = useLastNewSessionProjectAgent(managedProject);
    const controllerAgent = input.controllerAgent ?? 'unknown';
    const requestedAgent: InPlaceAgentLocation = currentEdit?.agent
        ?? (hydrated?.kind === 'in_place' ? hydrated.agent : undefined) ?? rememberedAgent ?? 'workspace';
    // An Agent that cannot run from the controller is never sent there, whatever was remembered or saved.
    const agent: InPlaceAgentLocation = controllerAgent === 'unavailable' ? 'workspace' : requestedAgent;
    // The choice is always written: a saved draft reopens as it was, while a Project seed (no `agent`) takes the
    // Project's remembered choice.
    const inPlace = React.useMemo<InPlaceSelection | undefined>(() => managedProject && managedProjectMode === 'in_place'
        ? { kind: 'in_place', workspace: managedProject, agent } : undefined,
    [agent, managedProject, managedProjectMode]);
    const currentChoice = currentEdit ? currentEdit.value : matchingHydrated?.projectFiles;
    const projectFilesOverride = inPlace ? undefined : currentChoice
        ?? (managedProjectMode === 'copy' ? MANAGED_PROJECT_COPY_DEFAULT : undefined);
    const onProjectFilesChange = React.useCallback((value: SessionProjectFilesV1 | undefined) => {
        setEdit({ key: placementKey, value, managedProjectMode });
    }, [managedProjectMode, placementKey]);
    const selectCloudRepository = React.useCallback((selection: Readonly<{ source: ScmCredentialFreeRepositorySelectorV1; branch: string; gitAccount?: QualifiedConnectedAccountRef; gitHubApp?: GitHubAppCloneSelectionV1 }>) => {
        setEdit({ key: placementKey, value: { kind: 'git_clone', ...selection }, managedProjectMode });
    }, [managedProjectMode, placementKey]);
    const selectCloudFolder = React.useCallback((source: SessionProjectFilesSourceV1) => {
        setEdit({ key: placementKey, value: { kind: 'copy_once' }, sourceOverride: source, managedProjectMode });
    }, [managedProjectMode, placementKey]);
    const selectCloudBranch = React.useCallback((branch: string) => {
        if (projectFilesOverride?.kind !== 'git_clone' || !projectFilesOverride.source) return;
        setEdit({ key: placementKey, value: { ...projectFilesOverride, branch }, managedProjectMode });
    }, [managedProjectMode, placementKey, projectFilesOverride]);
    const selectCloudNoFolder = React.useCallback(() => {
        setEdit({ key: placementKey, value: { kind: 'none' }, managedProjectMode });
    }, [managedProjectMode, placementKey]);
    const selectManagedProjectPlacement = React.useCallback((mode: ManagedProjectPlacementMode) => {
        if (mode === managedProjectMode) return;
        setEdit({ key: placementKey, value: undefined, managedProjectMode: mode, agent: currentEdit?.agent });
    }, [currentEdit?.agent, managedProjectMode, placementKey]);
    const selectManagedProjectAgent = React.useCallback((next: InPlaceAgentLocation) => {
        if (next === 'controller' && controllerAgent !== 'available') return;
        setEdit({ key: placementKey, value: undefined, managedProjectMode: 'in_place', agent: next });
        if (managedProject) rememberLastNewSessionProjectAgent(managedProject, next);
    }, [controllerAgent, managedProject, placementKey]);
    const selectManagedProjectCopyOption = React.useCallback((optionId: ProjectFilesOptionId) => {
        const nextValue = projectFilesValueForOption(optionId, currentChoice);
        setEdit({ key: placementKey, value: nextValue, managedProjectMode: 'copy' });
    }, [currentChoice, placementKey]);
    const managedCopyOptionId = managedProjectMode === 'copy' ? projectFilesOptionId(projectFilesOverride) : null;
    const managedProjectPlacement = React.useMemo<ManagedProjectPlacementModel | undefined>(() => managedProject && managedProjectMode ? {
        workspace: managedProject,
        selected: managedProjectMode,
        agent,
        controllerAgent,
        copyOptionId: managedCopyOptionId,
        projectFiles: managedProjectMode === 'copy' ? projectFilesOverride : undefined,
        select: selectManagedProjectPlacement,
        selectCopyOption: selectManagedProjectCopyOption,
        selectAgent: selectManagedProjectAgent,
    } : undefined, [agent, controllerAgent, managedCopyOptionId, managedProject, managedProjectMode, projectFilesOverride,
        selectManagedProjectAgent, selectManagedProjectCopyOption, selectManagedProjectPlacement]);
    const sessionPlacement = React.useMemo(() => {
        if (!placement || inPlace) return undefined;
        const source = projectFilesOverride?.kind === 'none' || projectFilesOverride?.kind === 'git_clone' && projectFilesOverride.source && projectFilesOverride.branch
            ? undefined : currentEdit?.sourceOverride ?? (managedProject ? { kind: 'managed' as const, workspace: managedProject }
            : input.projectFilesSource ?? (placement.kind === 'machine'
                // A saved folder without a chosen way to bring it may be a default nobody chose.
                || !matchingHydrated?.projectFiles ? undefined : matchingHydrated.projectFilesSource));
        if (!matchingHydrated && !source && projectFilesOverride === undefined) return undefined;
        const { projectFiles: _previousChoice, projectFilesSource: _previousSource, ...base } = matchingHydrated ?? placement;
        return {
            ...base,
            ...(placement.kind === 'machine' ? { target: placement.target } : {}),
            ...(source ? { projectFilesSource: source } : {}),
            ...(projectFilesOverride ? { projectFiles: projectFilesOverride } : {}),
        };
    }, [currentEdit?.sourceOverride, inPlace, input.projectFilesSource, managedProject, matchingHydrated, placement, projectFilesOverride]);
    const cloudPlacement = React.useMemo<SessionPlacementSelectionV1 | undefined>(() =>
        input.agentEnvironmentSelected && placement ? { ...placement, projectFiles: { kind: 'none' } } : undefined,
    [input.agentEnvironmentSelected, placement]);
    const projectFilesOutcome = React.useMemo<NewSessionProjectFilesOutcome>(() => ({
        placementKind: inPlace?.kind ?? placement?.kind ?? null,
        ...(sessionPlacement?.projectFilesSource ? { source: sessionPlacement.projectFilesSource } : {}),
        ...(projectFilesOverride === undefined ? { origin: 'default' as const }
            : { origin: 'override' as const, choice: projectFilesOverride }),
    }), [inPlace?.kind, placement?.kind, projectFilesOverride, sessionPlacement?.projectFilesSource]);
    return {
        sessionPlacement: cloudPlacement ?? inPlace ?? sessionPlacement,
        localSessionPlacement: inPlace ?? sessionPlacement,
        projectFilesOverride, projectFilesOutcome, onProjectFilesChange,
        managedProjectPlacement, selectCloudRepository, selectCloudFolder, selectCloudBranch, selectCloudNoFolder,
    };
}
