import * as React from 'react';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { useCurrentUiContextCommandBridge, useCurrentUiContextLocalCommands } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import type { WorkflowProjectTargetV1 } from '@happier-dev/protocol/workflows';
import type { WorkflowWorkspaceSelection } from '@happier-dev/protocol/workflows/workflowWorkspaceV1';
import type { SessionProjectFilesSourceV1, SessionProjectFilesV1 } from '@happier-dev/protocol/sessions/creation/sessionPlacementSelectionV1';

import { AgentInputSelectionListPopover } from '@/components/sessions/agentInput/components/AgentInputSelectionListPopover';
import { SessionPlacementChips, useSessionPlacementPopovers, type SessionPlacementChipsHandle, type SessionPlacementChipTrigger, type SessionPlacementChoiceProps } from '@/components/sessions/new/placement/SessionPlacementChips';
import type { CloudCodePickerProps } from '@/components/sessions/new/components/CloudCodeSelectionContent';
import type { ConfiguredSandboxSelection } from '@/components/sessions/new/placement/configuredSandboxMachineChoices';
import type { AgentInputContentPopoverRenderArgs } from '@/components/sessions/agentInput/components/AgentInputContentPopover';
import { openMachinePathBrowserModal } from '@/components/ui/pathBrowser/openMachinePathBrowserModal';
import { useCheckoutSelectionPicker } from '@/components/sessions/new/hooks/screenModel/useCheckoutSelectionPicker';
import { useNewSessionRepoScmSnapshot } from '@/components/sessions/new/hooks/screenModel/useNewSessionRepoScmSnapshot';
import { resolveNewSessionCheckoutChipModel } from '@/components/sessions/new/modules/newSessionCheckoutChipModel';
import { WORKSPACE_NEW_WORKTREE_OPTION_ID, type WorktreeSelectionStepScope } from '@/components/sessions/new/hooks/screenModel/buildWorktreeSelectionListSteps';
import { SessionAuthoringFieldSelectTrigger } from '@/components/sessions/authoring/controls/SessionAuthoringFieldSelectTrigger';
import { useMachinePreset } from '@/components/settings/machines/managed/useMachinePresets';
import type { OpenedManagedMachinePresetV1 } from '@/sync/ops/machines/machinePresetCollectionClient';
import { Icon } from '@/components/ui/icons/Icon';
import { AgentInputRailChip } from '@/components/sessions/agentInput/definitions/agentInputChipRowReach';
import { AGENT_INPUT_CHIP_ICON_SIZE_PX, AGENT_INPUT_CHIP_ICON_STYLE } from '@/components/sessions/agentInput/definitions/agentInputChipIconMetrics';
import { useSessionAuthoringChipRenderContext } from '@/components/sessions/authoring/controls/SessionAuthoringControls';
import { normalizeNodeForView } from '@/components/ui/rendering/normalizeNodeForView';
import { Item, type ItemProps } from '@/components/ui/lists/Item';
import { SelectionListFilterChip } from '@/components/ui/selectionList';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { storage, useActiveServerAccountScope } from '@/sync/domains/state/storage';
import { useServerScopedMachine } from '@/sync/store/hooks';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { useMachinePoolGroups } from '@/components/sessions/new/hooks/machines/useMachinePoolGroups';
import { useMachinePoolName } from '@/sync/engine/machines/useMachinePoolProjections';
import { getServerProfileById, resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { buildMachineOwnershipGroups } from '@/sync/domains/machines/machineOwnershipGroups';
import {
    selectWorkflowProjectMachine,
    setWorkflowProjectDirectory,
    setWorkflowProjectFiles,
    setWorkflowProjectFilesSource,
    setWorkflowProjectSessionPlacement,
    isWorkflowPoolProject,
    isWorkflowProjectTarget,
    isWorkflowTriggerProject,
    workflowCloudProject,
    workflowPoolProject,
    type WorkflowAuthoringTarget,
    type WorkflowPoolProject,
} from '@/sync/domains/workflows/workflowProjectTarget';
import type { WorkspaceRefV1 } from '@/sync/domains/workspaces/workspaceRefModel';
import { t } from '@/text';
import { formatPathRelativeToHome } from '@/utils/sessions/formatPathRelativeToHome';
import { hasUnresolvedRequesterDirectories, resolveDefaultDirectoryForMachine, resolveMachineHomeDirectory } from '@/utils/sessions/machineDefaultDirectory';
import { useMachineOwnIsolationStatus } from '@/hooks/machine/useMachineOwnIsolationStatus';
import type { ManagedPresetChoice } from '@/components/sessions/new/components/machineSelection/managedMachineSelection';
import { useStableRecentPathsResolver } from '@/utils/sessions/useStableRecentPathsForMachine';

import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { useWorkflowEditorAccountMemory } from '../screens/useWorkflowEditorAccountMemory';
import { useWorkflowAccountLifetime } from '../workflowAccountScope';
import type { WorkflowApprovalStarts } from '../presentation/workflowApprovalStarts';
import { Modal } from '@/modal';

/**
 * Where a workflow runs: one exact Machine, its project folder and the checkout
 * of that folder's repository.
 *
 * Every choice here is the one New Session already offers. The Machine comes
 * from New Session's Machine chip and picker, a Machine's starting folder from the
 * shared default-directory policy, the folder from the canonical Machine path
 * browser, and the checkout from the one checkout picker New Session's chip
 * presents — so a workflow and a Session opened side by side agree about
 * "where". What stays Workflow-specific is only the value shape: the thin
 * `workflowProjectTarget` adapter keeps `workspaceRefId` truthful whenever the
 * folder moves. A new worktree is not a project choice here; it is authored as
 * the workflow's Workspace policy, which is why this picker offers no creation.
 */

const styles = StyleSheet.create((theme) => ({
    // Shrinks inside a narrow value row (a phone's trigger card) so its chips wrap instead of running off the card.
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space.s8,
        flexWrap: 'wrap',
        flexShrink: 1,
        minWidth: 0,
    },
    value: {
        ...Typography.variant('label', 'semiBold'),
        color: theme.colors.text.primary,
        flexShrink: 1,
    },
    unresolved: {
        ...Typography.variant('label', 'semiBold'),
        color: theme.colors.text.placeholder,
        flexShrink: 1,
    },
    fixed: {
        ...Typography.variant('meta'),
        color: theme.colors.text.secondary,
        flexShrink: 1,
    },
    fixedValue: {
        color: theme.colors.text.primary,
    },
    fixedUnresolved: {
        color: theme.colors.text.placeholder,
    },
    fixedPath: {
        ...Typography.mono(),
    },
    path: {
        ...Typography.mono(),
    },
    chip: { maxWidth: '100%', flexShrink: 1 },
    chipLabel: { minWidth: 0, flexShrink: 1 },
}));

const EMPTY_WORKSPACE_REFS: ReadonlyArray<WorkspaceRefV1> = [];

/**
 * Where a workflow's work happens, for every place that names it. On a saved cloud computer that is the preset and the
 * repository or folder it brings; the person's own computer only holds the workflow's folder.
 *
 * `summary` is the one "where it runs" text: "{machine} · {folder}". The header chip, the
 * Workflow settings field, the start composers' Where chip and the phone value
 * row all show this string, so a compacted surface truncates it and never
 * rephrases it. The separator is the app's Machine · folder one, never a slash:
 * a folder is itself a path, so "Mac / /" would read as one broken path. `null`
 * means no Machine is chosen yet.
 */
export function useWorkflowPlace(params: Readonly<{
    target: WorkflowAuthoringTarget | WorkflowPoolProject | null | undefined;
    machineName: string | null;
    machineHomeDir?: string | null;
}>): Readonly<{
    machineName: string | null;
    /** `null`: the work has no folder or repository. */
    code: Readonly<{ kind: 'repository' | 'directory'; value: string; label: string }> | null;
    summary: string | null;
    /** The saved cloud computer chosen here, once it is read. */
    preset: OpenedManagedMachinePresetV1 | null;
}> {
    const { target, machineHomeDir } = params;
    const placement = target && 'sessionPlacement' in target ? target.sessionPlacement : undefined;
    const preset = placement?.kind === 'preset' ? placement : null;
    const pool = placement?.kind === 'pool' ? placement : null;
    const poolName = useMachinePoolName(pool ? resolveServerProfileScopeIdForIdentifier(pool.homeId) : '', pool?.poolId);
    // Neither names a computer of the person, so only the files chosen for it say what the work is about.
    const made = preset ?? pool;
    const sandbox = placement?.kind === 'machine' && placement.configuredSandbox ? placement : null;
    const { state: { value: held } } = useMachinePreset(preset?.homeId ?? sandbox?.target.serverId ?? '',
        preset?.presetId ?? sandbox?.configuredSandbox?.presetId ?? '');
    const machineName = preset ? held?.name ?? t('managedMachines.picker.newMachine') : pool ? poolName ?? t('machinePools.title') : params.machineName;
    const source = made?.projectFiles?.kind === 'none' ? undefined : made?.projectFilesSource;
    const repository = made?.projectFiles?.kind === 'git_clone' ? made.projectFiles.source?.repository.nameWithOwner : undefined;
    const directory = made ? source && ('directory' in source ? source.directory : source.workspace.rootPath)
        : typeof target?.directory === 'string' ? target.directory.trim() : undefined;
    const code = repository ? { kind: 'repository' as const, value: repository, label: repository }
        : directory ? { kind: 'directory' as const, value: directory, label: formatPathRelativeToHome(directory, machineHomeDir, {
            homeLabel: t('workspacePresentation.homeFolder'),
        }) } : null;
    const summary = !target || machineName === null ? null : [
        machineName,
        ...(code ? [code.label] : made || typeof target.directory !== 'string' ? [t('newSession.folder.noFolder')] : []),
        ...(sandbox ? [held?.name ?? sandbox.configuredSandbox!.presetId] : []),
    ].join(' · ');
    return { machineName, code, summary, preset: preset ? held : null };
}

export type WorkflowWhereRowRenderer = (row: 'machine' | 'folder' | 'workspace', label: string, control: React.ReactNode) => React.ReactNode;
export type WorkflowWhereWorkspace = Readonly<{
    value: WorkflowWorkspaceSelection | undefined;
    onChange?: (next: WorkflowWorkspaceSelection) => void;
    /** A step's Workspace: its own rows lead the popover, and it never moves the workflow's folder. */
    step?: WorkflowStepWorkspaceScope;
}>;

/**
 * A step's choices beyond the workflow's ("Same as the workflow", "Where a step left it"), and the step's
 * current choice as the popover's selected row and the field's words.
 */
export type WorkflowStepWorkspaceScope = WorktreeSelectionStepScope & Readonly<{
    selection: Readonly<{ optionId: string; label: string }> | undefined;
}>;

/** What the Workspace field says, in the checkout picker's own words. */
function workflowWorkspaceFieldLabel(value: WorkflowWorkspaceSelection | undefined): string {
    return value?.kind === 'new_worktree' ? t('newSession.checkout.newWorktree') : t('newSession.checkout.noWorktree');
}

/** Opens the Where owner's picker from elsewhere (Run now with no Machine chosen). */
export type WorkflowProjectTargetControlHandle = Readonly<{ openPicker: () => void }>;

type WorkflowProjectTargetControlProps = Readonly<{
    currentUiContextCommandScope?: string;
    accountLifetime?: ServerAccountScopeLifetime | null;
    purpose?: 'workflow' | 'trigger' | 'background';
    target: WorkflowAuthoringTarget | null | undefined;
    /** With `onChangePool`: the host can start on a Machine Pool, so Pools are offered; `pool` is the one it holds instead of `target`. */
    pool?: WorkflowPoolProject | null;
    onChangePool?: (target: WorkflowPoolProject) => void;
    /** The display name of the target Machine; `null` stays visibly unresolved. */
    machineName: string | null;
    /** Supplying `machines` or `machineEditable` makes the Machine editable; omitting both shows it read-only. */
    machines?: readonly Machine[];
    /** Allows choosing any Machine from the Home lazily when the picker opens, without subscribing to the full fleet while closed. */
    machineEditable?: boolean;
    /** Home directory for a frozen/read-only target whose machine inventory is not editable. */
    machineHomeDir?: string | null;
    /** Allows a folder choice on an already fixed Machine without Machine/account-memory discovery. */
    directoryEditable?: boolean;
    onChange?: (target: WorkflowAuthoringTarget) => void;
    /**
     * `chip`: the editor header's chip ("MacBook Pro · ~/src/happier", or the
     * quiet "Choose where it runs" while missing). `field`: one settings row —
     * its label, its description and one field select showing the same summary
     * (Workflow settings' "Machine and project", a trigger set's "Runs on").
     * Both open the one content-sized popover with the Machine, folder and
     * checkout choices. `inline` (the default): those choices in place, for a
     * host that is already that popover (a run composer's Where chip).
     * `value`: the value of a label/value row that already names it (How and
     * where it runs' "Machine and folder"): the bordered chips while editable,
     * otherwise what the field's read-only value says. `rows`: Machine, Folder
     * and Workspace each on a row the host draws on its own label track
     * (`renderRow`), each a bordered field select.
     */
    presentation?: 'chip' | 'field' | 'inline' | 'value' | 'rows' | 'sentence';
    /** `chip` and `inline`: one half of the place, for a host that parts them (see `SessionPlacementChips`). */
    part?: 'machine' | 'folder';
    /** `rows`: draws one labelled row of the host's track. */
    renderRow?: WorkflowWhereRowRenderer;
    /** `sentence`: the host draws the Machine and folder triggers (the workflow's sentence, round 1116c). */
    renderChip?: (chip: SessionPlacementChipTrigger) => React.ReactNode;
    /**
     * The workflow's Workspace (WF-REDESIGN-1116 change a): the checkout picker, New Session's, writes
     * this choice ("New worktree" per run, or the project folder) instead of only moving the folder.
     */
    workspace?: WorkflowWhereWorkspace;
    /** The field row's label; `field` only. */
    title?: string;
    /** The field row's description (its consequence), wrapping; `field` only. */
    subtitle?: string;
    /** What the chosen machine or Pool means, right under its field; `field` only. */
    machineNote?: React.ReactNode;
    /** Explicit field layout for a narrow desktop popover; defaults to the settings row's stack. */
    accessoryLayout?: ItemProps['accessoryLayout'];
    testIDPrefix: string;
}>;

/**
 * Where a workflow runs, as one owner with two presentations and one summary
 * string ({@link useWorkflowPlace}).
 */
export const WorkflowProjectTargetControl = React.forwardRef<
    WorkflowProjectTargetControlHandle,
    WorkflowProjectTargetControlProps
>(function WorkflowProjectTargetControl(props, ref): React.ReactElement {
    const { target, testIDPrefix } = props;
    const machine = target === undefined || target === null
        ? undefined
        : props.machines?.find((candidate) => candidate.id === target.machineId);
    const machineHomeDir = machine?.metadata?.homeDir ?? props.machineHomeDir ?? undefined;
    const place = useWorkflowPlace({ target: props.pool ?? target, machineName: props.machineName, machineHomeDir });
    const machineEditable = props.machines !== undefined || props.machineEditable === true;
    const editable = props.onChange !== undefined && (machineEditable || props.directoryEditable === true);
    // Machine and folder are New Session's two chips and pickers (owner 2026-11-12); the checkout follows.
    const chipsRef = React.useRef<SessionPlacementChipsHandle | null>(null);
    const editor = props.onChange !== undefined && (machineEditable || (props.directoryEditable === true && target)) ? (
        <WorkflowWhereChips
            handleRef={chipsRef}
            currentUiContextCommandScope={props.currentUiContextCommandScope}
            accountLifetime={props.accountLifetime}
            purpose={props.purpose}
            target={target ?? null}
            pool={props.pool}
            onChangePool={props.onChangePool}
            machines={props.machines}
            machineEditable={props.machineEditable}
            machineName={props.pool ? place.machineName : props.machineName}
            machineHomeDir={machineHomeDir ?? null}
            onChange={props.onChange}
            testIDPrefix={testIDPrefix}
            {...(props.part === undefined ? {} : { part: props.part })}
            // One owner, two presentations by context (owner rulings 2026-11-13): chips in chip rows,
            // bordered where the editor header's other chips are; a labelled field row in forms.
            {...(props.presentation === 'rows' && props.renderRow !== undefined ? {
                presentation: 'fields' as const,
                renderRow: props.renderRow,
                ...(props.workspace === undefined ? {} : { workspace: props.workspace }),
            } : props.presentation === 'field' ? {
                presentation: 'fields' as const,
                title: props.title ?? t('workflows.page.sections.machineAndProject'),
                ...(props.subtitle === undefined ? {} : { subtitle: props.subtitle }),
                machineNote: props.machineNote,
                rowTestID: `${testIDPrefix}-machine-row`,
            } : props.presentation === 'sentence' && props.renderChip !== undefined ? { renderChip: props.renderChip }
                : props.presentation === 'chip' || props.presentation === 'value' ? { chipVariant: 'bordered' as const } : {})}
        />
    ) : null;
    const scope = props.currentUiContextCommandScope;
    const firstPicker = machineEditable ? 'machine' as const : 'folder' as const;
    const openPicker = React.useCallback(() => chipsRef.current?.open(firstPicker), [firstPicker]);
    useCurrentUiContextLocalCommands(scope === undefined || !editable ? [] : [
        { key: 'open', title: props.title ?? t('workflows.page.where.label'), description: `${scope}.open`, invoke: openPicker },
        { key: 'close', title: t('common.close'), description: `${scope}.close`, invoke: () => chipsRef.current?.close() },
    ], { foregroundOverlay: true, contextKey: scope });
    React.useImperativeHandle(ref, () => ({
        openPicker: () => { if (editable) openPicker(); },
    }), [editable, openPicker]);

    if (props.presentation === 'chip') {
        if (editor) return <View testID={`${testIDPrefix}-where-chips`} style={styles.row}>{editor}</View>;
        // Read-only: the place reads as one quiet chip that cannot be chosen.
        const summary = props.part === 'machine' ? place.machineName : place.summary;
        return (
            <SelectionListFilterChip
                filter={{
                    id: 'workflow-where',
                    label: t('workflows.page.where.label'),
                    valueLabel: summary ?? (props.part === 'machine' ? t('agentInput.runOn') : t('workflows.page.where.choose')),
                    icon: <WhereChipIcon />,
                    muted: summary === null,
                    disabled: true,
                    testID: `${testIDPrefix}-where-chip`,
                }}
            />
        );
    }

    // What a person who can't edit reads: what is, never an ask to choose (FIN-DESIGN-REVIEW M7).
    const readOnlyValue = place.summary === null ? (
        <Text testID={`${testIDPrefix}-machine`} style={styles.unresolved}>
            {place.machineName ?? (target === undefined || target === null
                ? t('workflows.editor.targetNotChosen') : t('workflows.editor.targetOtherMachine'))}
        </Text>
    ) : (
        <Text testID={`${testIDPrefix}-project-directory-readonly`} style={styles.value}>
            {place.summary}
        </Text>
    );

    if (props.presentation === 'rows' && props.renderRow !== undefined) {
        if (editor) return editor;
        // Read-only: what is, on the same rows (FIN-DESIGN-REVIEW M7).
        return (
            <>
                {props.renderRow('machine', t('newSession.wizardSection.machine'), <Text testID={`${testIDPrefix}-machine`}
                    style={place.machineName === null ? styles.unresolved : styles.value}>
                    {place.machineName ?? (target === undefined || target === null ? t('workflows.editor.targetNotChosen') : t('workflows.editor.targetOtherMachine'))}
                </Text>)}
                {target === undefined || target === null ? null : props.renderRow('folder', t('newSession.wizardSection.folder'),
                    <Text testID={`${testIDPrefix}-project-directory-readonly`} style={place.code?.kind === 'directory' ? [styles.value, styles.path] : styles.value}>
                        {place.code?.label ?? t('newSession.folder.noFolder')}
                    </Text>)}
                {props.workspace === undefined ? null : props.renderRow('workspace', t('workflows.workspace.title'),
                    <Text testID={`${testIDPrefix}-workspace-readonly`} style={styles.value}>{workflowWorkspaceFieldLabel(props.workspace.value)}</Text>)}
            </>
        );
    }

    if (props.presentation === 'value') {
        return <View testID={`${testIDPrefix}-where-chips`} style={styles.row}>{editor ?? readOnlyValue}</View>;
    }
    if (props.presentation === 'sentence') {
        if (editor) return editor;
        // Read-only: the same triggers, which cannot be chosen.
        const noop = () => {};
        return <>
            {props.renderChip?.({ field: 'machine', title: t('newSession.wizardSection.machine'), value: place.machineName,
                placeholder: t('workflows.editor.targetNotChosen'), anchorRef: React.createRef<View>(), open: false, disabled: true, onPress: noop,
                testID: `${testIDPrefix}-machine` })}
            {props.renderChip?.({ field: 'folder', title: t('newSession.wizardSection.folder'), value: place.code?.label ?? null,
                placeholder: t('newSession.folder.noFolder'), anchorRef: React.createRef<View>(), open: false, disabled: true, onPress: noop,
                testID: `${testIDPrefix}-project-directory-readonly` })}
        </>;
    }

    if (props.presentation !== 'field') {
        return (
            <View testID={`${testIDPrefix}-machine-row`} style={styles.row}>
                {editable ? editor : props.part === 'folder' ? (
                    // The host's other half already names the Machine.
                    <Text testID={`${testIDPrefix}-project-directory-readonly`} style={styles.fixed} numberOfLines={2}>
                        {target === undefined || target === null ? t('newSession.folder.chooseMachineFirst')
                            : place.code ? <Text style={place.code.kind === 'directory' ? styles.fixedPath : undefined}>{place.code.label}</Text>
                                : t('newSession.folder.noFolder')}
                    </Text>
                ) : (
                    // A fixed place is a fact of the start, said in one quiet line (lab flRun: the
                    // Session's Machine), not a field that looks like it could be chosen.
                    <Text style={styles.fixed} numberOfLines={2}>
                        {t('workflows.triggers.editor.runsOn')}{' '}
                        <Text testID={`${testIDPrefix}-machine`} style={place.machineName === null ? styles.fixedUnresolved : styles.fixedValue}>
                            {place.machineName ?? t('workflows.editor.targetRequired')}
                        </Text>
                        {target === undefined || target === null ? null : <>
                            {' \u00B7 '}
                            <Text testID={`${testIDPrefix}-project-directory-readonly`} style={place.code?.kind === 'directory' ? styles.fixedPath : undefined}>
                                {place.code?.label ?? t('newSession.folder.noFolder')}
                            </Text>
                        </>}
                    </Text>
                )}
            </View>
        );
    }

    if (editor) return editor;
    return (
        <WhereField
            title={props.title ?? t('workflows.page.sections.machineAndProject')}
            accessoryLayout={props.accessoryLayout}
            {...(props.subtitle === undefined ? {} : { subtitle: props.subtitle })}
            readOnlyValue={readOnlyValue}
            testIDPrefix={testIDPrefix}
        />
    );
});

/** The field presentation for a host that fixes the place: its label and what is, never a choice. */
function WhereField(props: Readonly<{
    title: string;
    subtitle?: string;
    accessoryLayout?: ItemProps['accessoryLayout'];
    readOnlyValue: React.ReactNode;
    testIDPrefix: string;
}>): React.ReactElement {
    return (
        <Item
            testID={`${props.testIDPrefix}-machine-row`}
            title={props.title}
            {...(props.subtitle === undefined ? {} : { subtitle: props.subtitle, subtitleLines: 0 })}
            accessoryLayout={props.accessoryLayout ?? 'stacked'}
            showChevron={false}
            selected={false}
            mode="info"
            rightElement={props.readOnlyValue}
        />
    );
}

function WhereChipIcon(): React.ReactElement {
    const { theme } = useUnistyles();
    return <Icon name="desktop" size={14} color={theme.colors.text.secondary} />;
}

type WorkflowWhereInput = Readonly<{
    accountLifetime?: ServerAccountScopeLifetime | null;
    /** `workflow` and `trigger`: the place may be a saved cloud computer alone; every other place starts from a Machine. */
    purpose?: 'workflow' | 'trigger' | 'background';
    target: WorkflowAuthoringTarget | null;
    /** The host's eligible Machines; absent with `machineEditable`: this Home's Machines resolved when opened. */
    machines?: readonly Machine[];
    machineEditable?: boolean;
    machineName: string | null;
    machineHomeDir: string | null;
    /** Absent: the place is decided (an accepted Run) and only shown. */
    onChange?: (target: WorkflowAuthoringTarget) => void;
}>;

/** A start's place, which may also be a Machine Pool. `onChangePool`: the host can start there, so Pools are offered. */
type WorkflowWhereOrPoolInput = WorkflowWhereInput & Readonly<{
    /** Held instead of `target`, which stays the place to go back to. */
    pool?: WorkflowPoolProject | null;
    onChangePool?: (target: WorkflowPoolProject) => void;
}>;

const WORKFLOW_ISOLATION_WORK_KIND = 'automationsWorkflows';

/**
 * The workflow rules New Session's Machine and folder pickers don't have: a Machine's starting folder
 * from the shared default-directory policy (a shared Machine's requester folder included), the Account's
 * recent folders, and `workspaceRefId` kept truthful whenever the folder moves. The chips here and the
 * run composers' Machine and folder chips both read their choices from this one owner.
 */
function useWorkflowWhereChoices(props: WorkflowWhereOrPoolInput) {
    const { machines, onChange, onChangePool, target } = props;
    const pool = props.pool ?? null;
    const accountLifetime = useWorkflowAccountLifetime(props.accountLifetime);
    const activeScope = useActiveServerAccountScope();
    const serverId = accountLifetime === undefined ? activeScope?.serverId ?? null : accountLifetime?.scope.serverId ?? null;
    const { recentMachinePaths, workspaceRefs: workspaceRefsSetting } = useWorkflowEditorAccountMemory(accountLifetime);
    const workspaceRefs = Array.isArray(workspaceRefsSetting) ? workspaceRefsSetting : EMPTY_WORKSPACE_REFS;
    const resolveRecentPathsForMachine = useStableRecentPathsResolver({
        recentMachinePaths: Array.isArray(recentMachinePaths) ? recentMachinePaths : [],
        // The Account's own recent-folder list is the canonical source here;
        // deriving paths from every Session would subscribe an open editor to
        // the whole Session list for a default it rarely needs.
        sessions: null,
    });

    const listed = target === null ? undefined : machines?.find((candidate) => candidate.id === target.machineId);
    const stored = useServerScopedMachine(serverId, listed ? null : target?.machineId ?? null);
    const machine = listed ?? stored ?? undefined;
    const ownIsolation = useMachineOwnIsolationStatus({ machineId: machine?.id, machine, serverId,
        enabled: machine?.isShared === true || hasUnresolvedRequesterDirectories({ machine }) });
    const machineHomeDir = resolveMachineHomeDirectory({ machine, ownStatus: ownIsolation.status }) ?? props.machineHomeDir;
    const machinePlatform = machine?.metadata?.platform ?? null;
    const readOwnStatus = ownIsolation.readStatus;
    const canChooseMachine = (machines !== undefined || props.machineEditable === true) && onChange !== undefined;
    const selectMachine = React.useCallback(async (selected: Machine) => {
        if (!canChooseMachine || !onChange) return;
        const needsRequesterStatus = selected.isShared === true || hasUnresolvedRequesterDirectories({ machine: selected });
        const ownStatus = needsRequesterStatus ? await readOwnStatus(selected.id) : null;
        onChange(selectWorkflowProjectMachine({
            current: target,
            machineId: selected.id,
            defaultDirectory: resolveDefaultDirectoryForMachine({
                machineId: selected.id,
                machines: machines ?? [selected],
                recentPaths: resolveRecentPathsForMachine(selected.id),
                ownStatus,
            }),
            serverId,
            workspaceRefs,
        }));
    }, [canChooseMachine, machines, onChange, readOwnStatus, resolveRecentPathsForMachine, serverId, target, workspaceRefs]);
    const placement = target !== null && isWorkflowTriggerProject(target) ? target.sessionPlacement : undefined;
    const presetPlacement = placement?.kind === 'preset' ? placement : null;
    const sandboxPlacement = placement?.kind === 'machine' && placement.configuredSandbox ? placement : undefined;
    const selectConfiguredSandbox = React.useCallback((configuredSandbox: ConfiguredSandboxSelection | undefined) => {
        if (!onChange || target?.machineId === undefined || !serverId) return;
        onChange(setWorkflowProjectSessionPlacement(target, configuredSandbox ? {
            ...sandboxPlacement,
            kind: 'machine',
            target: { machineId: target.machineId, serverId },
            configuredSandbox,
        } : undefined, serverId, machineHomeDir));
    }, [machineHomeDir, onChange, sandboxPlacement, serverId, target]);
    const purpose = props.purpose;
    const selectManagedPreset = React.useCallback(async (chosen: Parameters<ManagedPresetChoice>[0]) => {
        if (!onChange) return;
        // A folder or repository already chosen for a cloud preset stays chosen for the next one.
        const { projectFiles, projectFilesSource } = pool?.sessionPlacement ?? presetPlacement ?? {};
        const preset = { ...(projectFiles ? { projectFiles } : {}), ...(projectFilesSource ? { projectFilesSource } : {}),
            kind: 'preset' as const, homeId: chosen.homeId, presetId: chosen.id };
        const controllerId = chosen.controller?.machineId;
        let projectTarget = target;
        if (controllerId) {
            const controller = machines?.find(candidate => candidate.id === controllerId)
                ?? resolveServerScopedMachine(storage.getState(), serverId, controllerId);
            if (!controller || !serverId || serverId !== chosen.homeId) {
                Modal.alert(t('common.error'), t('newSession.noMachineSelected'));
                return;
            }
            const ownStatus = controller.isShared || hasUnresolvedRequesterDirectories({ machine: controller })
                ? await readOwnStatus(controllerId) : null;
            projectTarget = selectWorkflowProjectMachine({ current: target, machineId: controllerId,
                defaultDirectory: resolveDefaultDirectoryForMachine({ machineId: controllerId,
                    machines: machines ?? [controller], recentPaths: resolveRecentPathsForMachine(controllerId), ownStatus }),
                serverId, workspaceRefs });
        }
        if (projectTarget !== null) onChange(setWorkflowProjectSessionPlacement(projectTarget, preset, serverId));
        // The computer is found or made for the Run, so a Workflow needs none of the person's own.
        else if (purpose === 'trigger' || purpose === 'workflow') onChange(workflowCloudProject(preset));
        else Modal.alert(t('common.error'), t('newSession.noMachineSelected'));
    }, [machines, onChange, pool, presetPlacement, purpose, readOwnStatus, resolveRecentPathsForMachine, serverId, target, workspaceRefs]);
    // The folder this work uses: the one copied to a cloud computer, else the target's own.
    const copied = (pool?.sessionPlacement ?? presetPlacement)?.projectFilesSource;
    const copiedMachine = copied && 'target' in copied && 'machineId' in copied.target ? { machineId: copied.target.machineId, path: copied.directory } : null;
    const project = copiedMachine ? { folder: copiedMachine } : target !== null && isWorkflowProjectTarget(target)
        ? { folder: { machineId: target.machineId, path: target.directory, ...(target.workspaceRefId ? { workspaceId: target.workspaceRefId } : {}) } } : null;
    const choosePool = React.useCallback((chosen: Readonly<{ serverId: string; poolId: string }>) => {
        const homeId = getServerProfileById(chosen.serverId)?.serverIdentityId;
        if (!homeId) { Modal.alert(t('common.error'), t('machinePools.resolveFailed')); return; }
        // A folder or repository already chosen for a cloud computer or another Pool stays chosen.
        onChangePool?.(workflowPoolProject({ homeId, poolId: chosen.poolId }, pool?.sessionPlacement ?? presetPlacement ?? undefined));
    }, [onChangePool, pool, presetPlacement]);
    const latest = React.useRef({ target, pool, serverId, workspaceRefs, onChange, onChangePool });
    latest.current = { target, pool, serverId, workspaceRefs, onChange, onChangePool };
    const moveToDirectory = React.useCallback((openedFor: WorkflowAuthoringTarget, directory: string) => {
        if (latest.current.target !== openedFor) return;
        latest.current.onChange?.(setWorkflowProjectDirectory({ current: openedFor, directory,
            serverId: latest.current.serverId, workspaceRefs: latest.current.workspaceRefs }));
    }, []);
    const selectPath = React.useCallback((directory: string) => {
        if (latest.current.target) moveToDirectory(latest.current.target, directory);
    }, [moveToDirectory]);
    const choice: SessionPlacementChoiceProps = {
        serverId: serverId ?? '',
        machine: machine ?? null,
        machineName: props.machineName,
        machineHomeDir,
        recentPaths: target?.machineId === undefined ? EMPTY_RECENT_PATHS : resolveRecentPathsForMachine(target.machineId),
        path: target !== null && isWorkflowProjectTarget(target) ? target.directory : '',
        ...(canChooseMachine ? { ...(machines ? { machines } : {}), resolveMachineAvailability: workflowMachineAvailability, onSelectMachine: (selected: Machine) => { void selectMachine(selected); },
            // A saved preset is a placement a workflow can keep; a one-off machine belongs to one Session.
            managedPlacementPreset: presetPlacement, onSelectManagedPreset: selectManagedPreset, project,
            ...(serverId && target && isWorkflowProjectTarget(target) ? { configuredSandboxChoice: {
                workKind: WORKFLOW_ISOLATION_WORK_KIND, selected: sandboxPlacement?.configuredSandbox, onSelect: selectConfiguredSandbox,
            } } : {}) } : {}),
        onSelectPath: selectPath,
    };
    const ownPlacement = presetPlacement ?? sandboxPlacement;
    const filesPlacement = pool?.sessionPlacement ?? ownPlacement;
    /** One choice of files, for the held Pool or for the place on a computer. */
    const changeFiles = (projectFiles: SessionProjectFilesV1, projectFilesSource?: SessionProjectFilesSourceV1) => {
        const { target: current, pool: held } = latest.current;
        if (held) latest.current.onChangePool?.(workflowPoolProject(held.sessionPlacement, { projectFiles,
            projectFilesSource: projectFilesSource ?? held.sessionPlacement.projectFilesSource }));
        else if (current) latest.current.onChange?.(setWorkflowProjectFiles(current, projectFiles, latest.current.serverId));
    };
    const cloudCode: CloudCodePickerProps | undefined = filesPlacement && (pool ? onChangePool : target && onChange) ? {
        scope: accountLifetime === undefined ? activeScope : accountLifetime?.scope ?? null,
        projects: [],
        selected: filesPlacement.projectFiles?.kind === 'git_clone' && filesPlacement.projectFiles.source
            && filesPlacement.projectFiles.branch ? { source: filesPlacement.projectFiles.source,
                branch: filesPlacement.projectFiles.branch,
                ...(filesPlacement.projectFiles.gitAccount ? { gitAccount: filesPlacement.projectFiles.gitAccount } : {}),
                ...(filesPlacement.projectFiles.gitHubApp ? { gitHubApp: filesPlacement.projectFiles.gitHubApp } : {}) } : null,
        selectedFolder: filesPlacement.projectFilesSource ?? null,
        noFolderSelected: filesPlacement.projectFiles?.kind === 'none',
        onSelectRepository: selected => {
            if (selected.branch) changeFiles({
                kind: 'git_clone', source: selected.source, branch: selected.branch,
                ...(selected.gitAccount ? { gitAccount: selected.gitAccount } : {}),
                ...(selected.gitHubApp ? { gitHubApp: selected.gitHubApp } : {}),
            });
        },
        onSelectFolder: selected => {
            const { serverId: homeId, machineId, rootPath } = selected.workspaceRef;
            if (latest.current.pool) { changeFiles({ kind: 'copy_once' }, { target: { serverId: homeId, machineId }, directory: rootPath }); return; }
            const current = latest.current.target;
            if (current) latest.current.onChange?.(setWorkflowProjectFilesSource(current, selected.workspaceRef));
        },
        onChangeBranch: branch => {
            const current = latest.current.pool ?? latest.current.target;
            if (!current || !isWorkflowPoolProject(current) && !isWorkflowTriggerProject(current)) return;
            const held = current.sessionPlacement && current.sessionPlacement.kind !== 'in_place'
                ? current.sessionPlacement.projectFiles : undefined;
            if (held?.kind === 'git_clone' && held.source) changeFiles({ ...held, branch });
        },
        onSelectNoFolder: () => changeFiles({ kind: 'none' }),
    } : undefined;
    const projectFiles = ownPlacement && onChange ? {
        source: ownPlacement.projectFilesSource,
        override: ownPlacement.projectFiles,
        onChange: (value: SessionProjectFilesV1 | undefined) => {
            const current = latest.current.target;
            if (current !== null) latest.current.onChange?.(setWorkflowProjectFiles(current, value, latest.current.serverId, machineHomeDir));
        },
    } : undefined;
    return { choice: cloudCode ? { ...choice, cloudCode } : choice, serverId, machineHomeDir, machinePlatform, moveToDirectory, latest, projectFiles, pool, choosePool };
}

/** The Machine and folder (New Session's), then the checkout picker, with the workflow rules. */
function WorkflowWhereChips(props: WorkflowWhereOrPoolInput & Readonly<{
    handleRef: React.Ref<SessionPlacementChipsHandle>;
    currentUiContextCommandScope?: string;
    testIDPrefix: string;
    presentation?: 'chips' | 'fields';
    chipVariant?: 'composer' | 'bordered';
    part?: 'machine' | 'folder';
    title?: string;
    subtitle?: string;
    machineNote?: React.ReactNode;
    rowTestID?: string;
    renderRow?: WorkflowWhereRowRenderer;
    renderChip?: (chip: SessionPlacementChipTrigger) => React.ReactNode;
    workspace?: WorkflowWhereWorkspace;
}>): React.ReactElement {
    const { target } = props;
    const { choice, serverId, machineHomeDir, machinePlatform, moveToDirectory, latest, projectFiles, pool, choosePool } = useWorkflowWhereChoices(props);
    // An agent browses folders with the Machine path browser under `${scope}.browser`, as before the chips.
    const scope = props.currentUiContextCommandScope;
    const CommandBridge = useCurrentUiContextCommandBridge();
    const browseDirectory = React.useCallback((callerContext?: ActionExecutorContext) => {
        const openedFor = latest.current.target;
        if (openedFor === null || openedFor.machineId === undefined) return;
        const machineId = openedFor.machineId;
        void (async () => {
            const directory = await openMachinePathBrowserModal({
                currentUiContextCommandScope: scope === undefined ? undefined : `${scope}.browser`,
                commandBridge: scope === undefined ? undefined : CommandBridge,
                callerContext,
                machineId,
                serverId,
                initialPath: isWorkflowProjectTarget(openedFor) ? openedFor.directory : machineHomeDir ?? undefined,
                selectionMode: 'directory',
                title: t('workflows.workspace.projectCheckout'),
            });
            if (directory !== null) moveToDirectory(openedFor, directory);
        })();
    }, [CommandBridge, latest, machineHomeDir, moveToDirectory, scope, serverId]);
    useCurrentUiContextLocalCommands(scope === undefined || target?.machineId === undefined ? [] : [
        { key: 'browse', title: t('workflows.workspace.projectCheckout'), description: `${scope}.browse`, invoke: (_input, context) => browseDirectory(context) },
    ], { foregroundOverlay: true, contextKey: scope });

    return (
        <SessionPlacementChips
            {...choice}
            // The open picker reads this Home's Pools itself, beside its Machines.
            {...(props.onChangePool === undefined ? {} : { machinePoolChoice: { groups: NO_POOL_GROUPS, onChoose: choosePool,
                selected: pool && serverId ? { serverId, poolId: pool.sessionPlacement.poolId } : null } })}
            handleRef={props.handleRef}
            testIDPrefix={props.testIDPrefix}
            {...(scope === undefined ? {} : { currentUiContextCommandScope: scope })}
            {...(props.presentation === undefined ? {} : { presentation: props.presentation })}
            {...(props.chipVariant === undefined ? {} : { chipVariant: props.chipVariant })}
            {...(props.part === undefined ? {} : { part: props.part })}
            {...(props.title === undefined ? {} : { title: props.title })}
            {...(props.subtitle === undefined ? {} : { subtitle: props.subtitle })}
            machineNote={props.machineNote}
            {...(props.rowTestID === undefined ? {} : { rowTestID: props.rowTestID })}
            isolationWorkKind={WORKFLOW_ISOLATION_WORK_KIND}
            {...(projectFiles ? { projectFiles } : {})}
            {...(props.renderRow === undefined ? {} : { renderFieldRow: props.renderRow })}
            {...(props.renderChip === undefined ? {} : { renderChip: props.renderChip })}
            trailing={props.renderChip === undefined && target !== null && isWorkflowProjectTarget(target) ? (() => {
                const picker = <ProjectCheckoutPicker
                    currentUiContextCommandScope={scope}
                    // In the composer's chip row the checkout is the third chip, beside the Machine and folder (U8 R4 E1).
                    chip={props.presentation !== 'fields' && props.chipVariant !== 'bordered'}
                    target={target}
                    serverId={serverId}
                    machineHomeDir={machineHomeDir}
                    machinePlatform={machinePlatform}
                    onSelectDirectory={moveToDirectory}
                    {...(props.workspace === undefined ? {} : { workspace: props.workspace })}
                    testIDPrefix={props.testIDPrefix}
                />;
                return props.renderRow === undefined ? picker : props.renderRow('workspace', t('workflows.workspace.title'), picker);
            })() : null}
        />
    );
}

/**
 * A run composer's Machine or folder chip content: New Session's picker for that chip, with the
 * workflow rules (see `useWorkflowWhereChoices`). Mounted only while its chip's popover is open.
 */
export function WorkflowStartPlacementPicker(props: WorkflowWhereOrPoolInput & Readonly<{
    picker: 'machine' | 'folder';
    ownedMachinesOnly?: boolean;
    args: AgentInputContentPopoverRenderArgs;
    testIDPrefix: string;
}>): React.ReactElement | null {
    const { choice, serverId, pool, choosePool } = useWorkflowWhereChoices(props);
    const offersPools = props.onChangePool !== undefined && !props.ownedMachinesOnly && props.picker === 'machine';
    const poolGroups = useMachinePoolGroups(React.useMemo(() => offersPools && serverId
        ? [{ serverId, serverName: '', machines: choice.machines ?? [] }] : [], [choice.machines, offersPools, serverId]));
    const ownedMachines = React.useMemo(() => props.ownedMachinesOnly
        ? buildMachineOwnershipGroups(choice.machines ?? []).find(group => group.key === 'owned')?.machines ?? []
        : undefined, [choice.machines, props.ownedMachinesOnly]);
    const { machinePopover, pathPopover } = useSessionPlacementPopovers({
        ...choice,
        testIDPrefix: props.testIDPrefix,
        ...(offersPools ? { machinePoolChoice: { groups: poolGroups, onChoose: choosePool,
            selected: pool && serverId ? { serverId, poolId: pool.sessionPlacement.poolId } : null } } : {}),
        ...(ownedMachines === undefined ? {} : {
            machine: null,
            machines: ownedMachines,
            onSelectManagedPreset: undefined,
            configuredSandboxChoice: undefined,
        }),
    });
    const content = (props.picker === 'machine' ? machinePopover : pathPopover).renderContent;
    return <>{typeof content === 'function' ? content(props.args) : content}</>;
}

const EMPTY_RECENT_PATHS: readonly string[] = [];
/** A Workflow brings its person's sign-in, which a Restricted Machine never takes (`requireMachineRequesterCustodyAccessV1`). */
const workflowMachineAvailability: SessionPlacementChoiceProps['resolveMachineAvailability'] = machine => machine.accessClass === 'restricted'
    ? { selectable: false, detail: t('errors.restrictedMachineOperationUnsupported') } : undefined;
const NO_POOL_GROUPS: ReturnType<typeof useMachinePoolGroups> = [];

/** The canonical checkout picker for the selected project folder, when it is a Git repository. */
function ProjectCheckoutPicker(props: Readonly<{
    currentUiContextCommandScope?: string;
    target: WorkflowProjectTargetV1;
    serverId: string | null;
    machineHomeDir: string | null;
    machinePlatform: string | null;
    onSelectDirectory: (openedFor: WorkflowProjectTargetV1, directory: string) => void;
    /** Present: the picker is the workflow's Workspace field and writes the choice (change a). */
    workspace?: WorkflowWhereWorkspace;
    /** Opened from another control (a step card's Workspace chip): mounted open, hung from it, no own trigger. */
    controlled?: Readonly<{ anchorRef: React.RefObject<React.ComponentRef<typeof View> | null>; onClose: () => void }>;
    /** Drawn as a chip of the composer's placement row (New Session's checkout chip), not a quiet value. */
    chip?: boolean;
    testIDPrefix: string;
}>): React.ReactElement | null {
    const { onSelectDirectory, target } = props;
    const workspaceValue = props.workspace?.value;
    const onChangeWorkspace = props.workspace?.onChange;
    const stepScope = props.workspace?.step;
    const [openState, setOpen] = React.useState(false);
    const open = props.controlled !== undefined || openState;
    const onControlledClose = props.controlled?.onClose;
    const applyClose = React.useCallback(() => {
        setOpen(false);
        onControlledClose?.();
    }, [onControlledClose]);
    const ownAnchorRef = React.useRef<React.ComponentRef<typeof View> | null>(null);
    const anchorRef = props.controlled?.anchorRef ?? ownAnchorRef;
    const chipContext = useSessionAuthoringChipRenderContext(anchorRef);
    const repoScmSnapshot = useNewSessionRepoScmSnapshot({
        serverId: props.serverId,
        machineId: target.machineId,
        path: target.directory,
        machineHomeDir: props.machineHomeDir,
        machinePlatform: props.machinePlatform,
    });
    const checkoutChipModel = React.useMemo(() => resolveNewSessionCheckoutChipModel({
        selectedPath: target.directory,
        machineHomeDir: props.machineHomeDir,
        machinePlatform: props.machinePlatform,
        checkoutCreationDraft: null,
        repoSnapshot: repoScmSnapshot,
    }), [props.machineHomeDir, props.machinePlatform, repoScmSnapshot, target.directory]);
    const selectCheckoutPath = React.useCallback((path: string | null) => {
        applyClose();
        // A step works in the workflow's folder; only the workflow's own Workspace moves it.
        if (stepScope === undefined && path !== null && path !== target.directory) onSelectDirectory(target, path);
        // An existing checkout is the folder itself: the workflow works in it as it is.
        onChangeWorkspace?.({ kind: 'project_checkout' });
    }, [applyClose, onChangeWorkspace, onSelectDirectory, stepScope, target]);
    const workflowScope = React.useMemo(() => onChangeWorkspace === undefined ? undefined : {
        newWorktree: { onSelect: () => { applyClose(); onChangeWorkspace({ kind: 'new_worktree', source: { kind: 'original' } }); } },
        ...(stepScope === undefined ? {} : { step: {
            sameAsWorkflow: { subtitle: stepScope.sameAsWorkflow.subtitle,
                onSelect: () => { applyClose(); stepScope.sameAsWorkflow.onSelect(); } },
            fromSteps: stepScope.fromSteps.map((fromStep) => ({ ...fromStep,
                onSelect: () => { applyClose(); fromStep.onSelect(); } })),
        } }),
    }, [applyClose, onChangeWorkspace, stepScope]);
    const workspaceKind = workspaceValue?.kind;
    const selection = React.useMemo(() => stepScope !== undefined ? stepScope.selection : workspaceKind === 'new_worktree'
        ? { optionId: WORKSPACE_NEW_WORKTREE_OPTION_ID, label: t('newSession.checkout.newWorktree') } : undefined, [stepScope, workspaceKind]);
    const picker = useCheckoutSelectionPicker({
        repoScmSnapshot,
        checkoutChipModel,
        serverId: props.serverId,
        selectedMachineId: target.machineId,
        selectedPath: target.directory,
        machineHomeDir: props.machineHomeDir,
        machinePlatform: props.machinePlatform,
        onSelectCheckoutPath: selectCheckoutPath,
        ...(workflowScope === undefined ? {} : { workflowScope }),
        ...(selection === undefined ? {} : { selection }),
    });
    const scope = props.currentUiContextCommandScope;
    const commands = useCurrentUiContextLocalCommands(scope === undefined || picker === null ? [] : [
        { key: 'open', title: t('newSession.checkout.selectTitle'), description: `${scope}.checkout.open`, invoke: () => setOpen(true) },
        { key: 'close', title: t('common.close'), description: `${scope}.checkout.close`, invoke: applyClose },
    ], { foregroundOverlay: true, contextKey: scope });
    const togglePicker = scope === undefined ? () => setOpen(current => !current) : () => { void commands.invoke(open ? 'close' : 'open'); };
    if (props.controlled !== undefined) {
        return picker === null ? null : <AgentInputSelectionListPopover
            open
            anchorRef={anchorRef}
            rootStep={picker.rootStep}
            selectedOptionId={picker.selectedOptionId}
            onSelect={() => {
                // Each option's own `onSelect` is the action source; this wrapper owns only the close path.
            }}
            onRequestClose={applyClose}
            maxHeightCap={480}
            anchor="field"
        />;
    }
    if (props.workspace !== undefined) {
        // The Workspace row keeps its place where the folder is no Git repository (or not read yet): it
        // says the workflow works in the folder, and offers nothing it could not honour.
        const label = picker?.selectedLabel ?? stepScope?.selection?.label ?? workflowWorkspaceFieldLabel(workspaceValue);
        return (
            <>
                <SessionAuthoringFieldSelectTrigger
                    anchorRef={anchorRef}
                    title={t('workflows.workspace.title')}
                    label={label}
                    span="column"
                    open={open}
                    disabled={picker === null || onChangeWorkspace === undefined}
                    onPress={togglePicker}
                    testID={`${props.testIDPrefix}-project-checkout`}
                />
                {picker === null ? null : <AgentInputSelectionListPopover
                    currentUiContextCommandScope={scope === undefined ? undefined : `${scope}.checkout.list`}
                    open={open}
                    anchorRef={anchorRef}
                    rootStep={picker.rootStep}
                    selectedOptionId={picker.selectedOptionId}
                    onSelect={() => {
                        // Each option's own `onSelect` is the action source; this wrapper owns only the close path.
                    }}
                    onRequestClose={(context?: ActionExecutorContext) => {
                        if (scope === undefined || context !== undefined) applyClose();
                        else void commands.invoke('close');
                    }}
                    maxHeightCap={480}
                    anchor="field"
                />}
            </>
        );
    }
    if (picker === null) return null;

    const toggle = scope === undefined ? () => setOpen(current => !current) : () => { void commands.invoke(open ? 'close' : 'open'); };
    return (
        <>
            {props.chip === true ? (
                // The checkout reads as one of the row's chips, in New Session's checkout chip anatomy.
                <AgentInputRailChip
                    ref={anchorRef}
                    testID={`${props.testIDPrefix}-project-checkout`}
                    onPress={toggle}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('newSession.checkout.selectTitle')}: ${picker.selectedLabel}`}
                    accessibilityState={{ expanded: open }}
                    hasPopup="listbox"
                    style={(pressed: boolean) => [chipContext.chipStyle(pressed), styles.chip]}
                >
                    {normalizeNodeForView(<Icon name="stack-simple" size={AGENT_INPUT_CHIP_ICON_SIZE_PX} color={chipContext.iconColor}
                        style={AGENT_INPUT_CHIP_ICON_STYLE} />)}
                    <Text numberOfLines={1} style={[chipContext.textStyle, styles.chipLabel]}>{picker.selectedLabel}</Text>
                </AgentInputRailChip>
            ) : <SessionAuthoringFieldSelectTrigger
                anchorRef={anchorRef}
                title={t('newSession.checkout.selectTitle')}
                label={picker.selectedLabel}
                span="column"
                open={open}
                onPress={toggle}
                testID={props.testIDPrefix + '-project-checkout'}
            />}
            <AgentInputSelectionListPopover
                currentUiContextCommandScope={scope === undefined ? undefined : `${scope}.checkout.list`}
                open={open}
                anchorRef={anchorRef}
                rootStep={picker.rootStep}
                selectedOptionId={picker.selectedOptionId}
                onSelect={() => {
                    // Each option's own `onSelect` is the action source; this
                    // wrapper owns only the close path.
                }}
                onRequestClose={(context?: ActionExecutorContext) => {
                    if (scope === undefined || context !== undefined) applyClose();
                    else void commands.invoke('close');
                }}
                maxHeightCap={480}
                anchor="field"
            />
        </>
    );
}

/**
 * A step's Workspace field (WF-REDESIGN-1116 change a): the same checkout picker as the workflow's
 * Workspace row, for the workflow's place, with the step's own rows leading. Mounted only while the
 * step's options are open.
 */
export function WorkflowStepWorkspaceField(props: Readonly<{
    accountLifetime?: ServerAccountScopeLifetime | null;
    target: WorkflowAuthoringTarget | null | undefined;
    machines?: readonly Machine[];
    machineName: string | null;
    workspace: WorkflowWhereWorkspace & Readonly<{ step: WorkflowStepWorkspaceScope }>;
    currentUiContextCommandScope?: string;
    testIDPrefix: string;
}>): React.ReactElement {
    const target = props.target ?? null;
    const { serverId, machineHomeDir, machinePlatform, moveToDirectory } = useWorkflowWhereChoices({
        ...(props.accountLifetime === undefined ? {} : { accountLifetime: props.accountLifetime }),
        target,
        ...(props.machines === undefined ? {} : { machines: props.machines }),
        machineName: props.machineName,
        machineHomeDir: null,
    });
    const anchorRef = React.useRef<React.ComponentRef<typeof View> | null>(null);
    if (target === null || !isWorkflowProjectTarget(target)) {
        // No folder chosen yet: the field says the step's choice and waits for the workflow's place.
        return <SessionAuthoringFieldSelectTrigger anchorRef={anchorRef} title={t('workflows.workspace.title')}
            label={props.workspace.step.selection?.label ?? workflowWorkspaceFieldLabel(props.workspace.value)}
            span="column" open={false} disabled onPress={() => {}} testID={`${props.testIDPrefix}-project-checkout`} />;
    }
    return (
        <ProjectCheckoutPicker
            currentUiContextCommandScope={props.currentUiContextCommandScope}
            target={target}
            serverId={serverId}
            machineHomeDir={machineHomeDir}
            machinePlatform={machinePlatform}
            onSelectDirectory={moveToDirectory}
            workspace={props.workspace}
            testIDPrefix={props.testIDPrefix}
        />
    );
}

/**
 * The same step-scope checkout picker opened from a step card's Workspace chip (WF-ACCEPT-1118 item 2): mounted
 * only while open, hung from the chip, closing on a choice or a dismissal. A workflow with no folder yet has
 * no checkout to offer; the chip opens the step's options instead.
 */
export function WorkflowStepWorkspacePicker(props: Readonly<{
    place: WorkflowStepPlace;
    workspace: WorkflowWhereWorkspace & Readonly<{ step: WorkflowStepWorkspaceScope }>;
    anchorRef: React.RefObject<React.ComponentRef<typeof View> | null>;
    onClose: () => void;
    testIDPrefix: string;
}>): React.ReactElement | null {
    const target = props.place.target ?? null;
    const { serverId, machineHomeDir, machinePlatform, moveToDirectory } = useWorkflowWhereChoices({
        ...(props.place.accountLifetime === undefined ? {} : { accountLifetime: props.place.accountLifetime }),
        target,
        ...(props.place.machines === undefined ? {} : { machines: props.place.machines }),
        machineName: props.place.machineName,
        machineHomeDir: null,
    });
    const controlled = React.useMemo(() => ({ anchorRef: props.anchorRef, onClose: props.onClose }), [props.anchorRef, props.onClose]);
    if (target === null || !isWorkflowProjectTarget(target)) return null;
    return (
        <ProjectCheckoutPicker
            target={target}
            serverId={serverId}
            machineHomeDir={machineHomeDir}
            machinePlatform={machinePlatform}
            onSelectDirectory={moveToDirectory}
            workspace={props.workspace}
            controlled={controlled}
            testIDPrefix={props.testIDPrefix}
        />
    );
}

/** The workflow's place, as a step's Workspace reads it: provided once by the editor page. */
export type WorkflowStepPlace = Pick<React.ComponentProps<typeof WorkflowStepWorkspaceField>, 'target' | 'machineName' | 'machines' | 'accountLifetime'>
    & Readonly<{
        /** Every way the workflow starts, so a step can say which approval profile it really gets. */
        approvals?: WorkflowApprovalStarts;
    }>;
export const WorkflowStepPlaceContext = React.createContext<WorkflowStepPlace | null>(null);
