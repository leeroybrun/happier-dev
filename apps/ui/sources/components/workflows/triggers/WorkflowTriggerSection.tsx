import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { HappierPressable, HAPPIER_PRESS_FEEDBACK_V1 } from '@happier-dev/plugin-ui/presentation';
import { focusRingStyle } from '@/components/ui/interactions/interactionFeedback';
import type { JsonValue} from '@happier-dev/protocol/json/strictJsonValue';
import type { WorkflowTriggerSetV1 } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { createWorkflowActionTriggerEventDeclarationV1 } from '@happier-dev/protocol/workflows/workflowTriggerEventReferenceV1';
import { isFolderFileArrivedEventRefV1 } from '@happier-dev/protocol/plugins/events/machineServiceObservationV1';
import type { WorkflowRunsOnTargetV1, WorkflowTriggerProjectV1 } from '@happier-dev/protocol/workflows';
import type { WorkflowInputDefinition } from '@happier-dev/protocol/workflows/workflowV1';

import { Icon, ICON_SIZE } from '@/components/ui/icons/Icon';
import { DropdownMenu } from '@/components/ui/forms/dropdown/DropdownMenu';
import { Text } from '@/components/ui/text/Text';
import { usePresetMachine } from '@/components/settings/machines/managed/usePresetMachine';
import { useWaitingMachine } from '@/components/settings/machines/managed/useWaitingMachine';
import { WorkflowSentenceWhereStatusPlace } from '@/components/workflows/sentence/workflowSentenceWhereStatus';
import { Typography } from '@/constants/Typography';
import { WorkflowFieldPair } from '@/components/workflows/editor/WorkflowStepDataEditor';
import { workflowEditorStyles } from '@/components/workflows/editor/workflowEditorStyles';
import { ToolbarButton } from '@/components/ui/buttons/ToolbarButton';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ListPresentationProvider } from '@/components/ui/lists/listPresentation';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { SurfaceFreshnessLine } from '@/components/ui/surfaces/SurfaceFreshnessLine';
import { projectWorkflowRunInputFields } from '@/sync/domains/workflows/workflowAuthoring';
import { parseWorkflowInputText } from '@/sync/domains/workflows/workflowInputText';
import { t } from '@/text';
import { resolvePluginEventSourceFailureCopy, resolvePluginExecutionOriginReasonDetail } from '@/sync/domains/surfaces/copy/resolveReasonCopy';
import { Modal } from '@/modal';
import { useMachineDisplayNamesById } from '@/sync/store/hooks';
import { getMachineDisplayName } from '@/utils/sessions/machineUtils';
import { useSessionListRuntimeDeadlineNowMs } from '@/hooks/session/sessionListRuntimeClock';
import { useViewportClass } from '@/utils/platform/useViewportClass';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import { retryableLazy } from '@/components/ui/performance/retryableLazy';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';

import {
    formatScheduledRunQualifier,
    formatSessionLifecycleScope,
    formatTriggerSummary,
    readNextScheduledRunRefreshAtMs,
} from './formatTriggerSummary';
import { useSessionLifecycleScopeNames } from './useSessionLifecycleScopeNames';
import { readOfflineTriggerEventName } from './readOfflineTriggerEventName';
import { readTriggerScheduleHold } from './scheduleHoldPresentation';
import { isSessionLifecycleWhen, carryPullRequestApprovalProfile, readScheduleWhen, readTriggerWhen, type TriggerWhenValue } from './sessionTriggerForm';
import { presentSpentOnceSchedule } from './triggerSchedule';
import { FieldSelect } from './TriggerPopover';
import { TriggerApprovalHostContext } from './triggerApprovalHost';
import type { TriggerPluginEventRows } from './TriggerPluginEventRows';
import { PluginTriggerSourceLine, PluginTriggersNeedComputerLine } from './PluginTriggerSourceLine';
import { TriggerSetOffCard } from './TriggerSetOffCard';
import { TriggerTurnOffPendingCard } from './TriggerTurnOffPendingCard';
import { TriggerCustodyAction, TriggerCustodyItem, useTriggerPresetCustody, type TriggerCustody } from './TriggerArmCustodyRow';
import { TriggerRow } from './TriggerRow';
import { EnvironmentTriggerController, TriggerRunsOnRow } from './TriggerRunsOnRow';
import { useWorkflowDefinitionLibrary } from '../library/workflowLibraryReads';
import { isWorkflowPersonInput } from '../presentation/workflowBuiltinInputPresentation';
import { WorkflowTriggerRunHistory } from './WorkflowTriggerRunHistory';
import { resolveTriggerEditorHref } from './triggerEditorDestination';
import { WorkflowTriggerBlock } from './WorkflowTriggerBlock';
import { ScheduledQueryEstimateRows } from './ScheduledQueryEstimateRows';
import type { WorkflowTriggerScheduleModes } from './useWorkflowTriggerEditing';
import { useWorkflowTriggerEventOptions } from './useWorkflowTriggerEventOptions';
import { createWorkflowEditorReadable, useWorkflowEditorSelector } from '../editor/workflowEditorDraftStore';
import { formatWorkflowMachineEventTitle } from '../events/workflowEventFacts';
import { describeLegacyTriggerSet } from './sessionTriggerGroups';
import { WorkflowRunRoles, workflowUsedRoleIds } from '../run/WorkflowRunRoles';
import type { WorkflowEditorReadable } from '../editor/workflowEditorDraftStore';
import { useWorkflowRunVisibility } from '../run/useWorkflowRunVisibility';
import {
    editWorkflowTriggerDraft,
    isSameWorkflowTriggerPlace,
    isWorkflowTriggerDraftDirty,
    projectWorkflowTriggerRows,
    type WorkflowTriggerDraft,
    type WorkflowTriggerRowModel,
    type WorkflowTriggerSetContextDraft,
} from './workflowTriggerDraft';
import { WorkflowTriggerInspector, WorkflowTriggerSentenceLines, type WorkflowTriggerSentenceLine } from './WorkflowTriggerSentenceLines';
import {
    buildWorkflowTriggerStartOptions,
    EMPTY_WORKFLOW_TRIGGER_INCOMPLETE,
    commitWorkflowTriggerWhen,
    addWorkflowTriggerWhen,
    createWorkflowTriggerStartWhen,
    readWorkflowTriggerStartId,
    readWorkflowTriggerStartDetailGlyph,
    removeWorkflowTriggerRow,
    type WorkflowTriggerIncomplete,
    type WorkflowTriggerRowRef,
    type WorkflowTriggerStartContext,
} from './workflowTriggerStarts';

const AccountScheduleEditor = retryableLazy(async () => ({
    default: (await import('./AccountTriggersSection')).NewAccountTriggerPopover,
}));

const LazyWorkflowRunInputs = retryableLazy(async () => ({
    default: (await import('../run/WorkflowRunComposer')).WorkflowRunInputs,
}));
const EMPTY_INPUTS: Readonly<Record<string, JsonValue>> = {};

const styles = StyleSheet.create((theme) => ({
    setInputs: { paddingBottom: theme.space.s12 },
    /** A hairline between triggers, and above Add a trigger (lab `trig-card-two`). */
    rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border.default },
    empty: { ...Typography.variant('label'), color: theme.colors.text.secondary, paddingVertical: theme.space.s12 },
    runsOn: { paddingVertical: theme.space.s8 },
    runsOnValue: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: theme.space.s12, rowGap: theme.space.s4 },
    addRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space.s12, paddingVertical: theme.space.s8 },
    addAction: { flexDirection: 'row', alignItems: 'center', gap: theme.space.s8, borderRadius: theme.borderRadius.md },
    addLabel: { ...Typography.variant('label'), color: theme.colors.text.secondary },
    menuFoot: { ...Typography.variant('meta'), color: theme.colors.text.secondary, paddingHorizontal: theme.space.s12, paddingVertical: theme.space.s8,
        borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border.default },
    menuFootLine: { paddingHorizontal: theme.space.s12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border.default },
    addNote: { ...Typography.variant('meta'), color: theme.colors.text.tertiary, flexShrink: 1, textAlign: 'right' },
    // A muted line on the clause's own edge: no rule, no inset (it is the clause's note, not a menu's foot).
    pendingReason: { ...Typography.variant('meta'), color: theme.colors.text.tertiary },
    addRowStacked: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-start', gap: theme.space.s4 },
    addNoteStacked: { textAlign: 'left' },
}));

type WorkflowTriggerRoleDefinition = React.ComponentProps<typeof WorkflowRunRoles>['definition'];
const subscribeToNoDefinition = () => () => {};
const TRUE_STEPS_UNSAVED = createWorkflowEditorReadable(true);
const FALSE_STEPS_UNSAVED = createWorkflowEditorReadable(false);
const identityBoolean = (value: boolean) => value;

function WorkflowTriggerBeforeGroup(props: Readonly<{
    testIDPrefix: string;
    readState: React.ReactNode;
    hasRows: boolean;
    stepsUnsaved?: boolean;
    stepsUnsavedSource?: WorkflowEditorReadable<boolean>;
}>) {
    const subscribedUnsaved = useWorkflowEditorSelector(
        props.stepsUnsavedSource ?? (props.stepsUnsaved ? TRUE_STEPS_UNSAVED : FALSE_STEPS_UNSAVED),
        identityBoolean,
    );
    const stepsUnsaved = props.stepsUnsavedSource ? subscribedUnsaved : Boolean(props.stepsUnsaved);
    const showSaveToInclude = stepsUnsaved && props.hasRows;
    if (props.readState === null && !showSaveToInclude) return null;
    return (
        <ItemGroup header="none" surface="none">
            {props.readState}
            {showSaveToInclude ? <Item testID={`${props.testIDPrefix}-triggers-save-to-include`}
                title={t('workflows.triggers.editor.saveToInclude')} titleLines={0} mode="info" /> : null}
        </ItemGroup>
    );
}

export type WorkflowTriggerSectionProps = Readonly<{
    accountLifetime?: ServerAccountScopeLifetime | null;
    testIDPrefix: string;
    workflowDefinitionId?: string;
    /** This Account's trigger set on this workflow, as last read; `null` with none. */
    set: WorkflowTriggerSetV1 | null;
    draft: WorkflowTriggerDraft;
    onChangeDraft: (next: WorkflowTriggerDraft) => void;
    /** The editor owns mode choices across its card and sentence presentations; standalone hosts keep them here. */
    scheduleModes?: WorkflowTriggerScheduleModes;
    onEditSeedApplied?: React.ComponentProps<typeof TriggerPluginEventRows>['onEditSeedApplied'];
    retainedEvent?: React.ComponentProps<typeof TriggerPluginEventRows>['retainedEvent'];
    onRemoveRow?: (row: WorkflowTriggerRowRef, rowKey: string, title: string) => void;
    status: 'loading' | 'ready' | 'failed';
    onRetry: () => void;
    /** The steps have unsaved changes, so the description adds "Save to include your changes." */
    stepsUnsaved?: boolean;
    /** Observable source for unsaved step status so typing does not recreate the trigger section JSX. */
    stepsUnsavedSource?: WorkflowEditorReadable<boolean>;
    /** The editor's Where: it seeds the set's Runs on, and a different Runs on says Run now uses it. */
    whereTarget: WorkflowTriggerProjectV1 | null;
    whereSummary: string | null;
    /** The workflow's declared inputs, each "Same for all triggers" on the set (03 §5.3). */
    inputs: readonly WorkflowInputDefinition[];
    definition?: WorkflowTriggerRoleDefinition;
    /** The editor's existing draft source, consumed by the set's Roles and scheduled Query estimates. */
    definitionSource?: WorkflowEditorReadable<WorkflowTriggerRoleDefinition>;
    /** `card` (default): the When card's rows. `sentence`: the Sentence view's When clause (round 1116c). */
    presentation?: 'card' | 'sentence';
    /** A resource host ("Automate this…"): its own starts lead every start menu (Q5). */
    startContext?: WorkflowTriggerStartContext;
    /**
     * The editor's incomplete triggers (`useWorkflowTriggerEditing`), so the card and the sentence show the
     * same ones. A host with one presentation may leave them here.
     */
    incomplete?: Readonly<{
        state: WorkflowTriggerIncomplete;
        onChange: (update: (current: WorkflowTriggerIncomplete) => WorkflowTriggerIncomplete) => void;
    }>;
}>;

function rowWhen(row: WorkflowTriggerRowModel, set: WorkflowTriggerSetV1 | null, draft: WorkflowTriggerDraft, customSchedule: boolean): TriggerWhenValue | null {
    if (row.schedule !== null) {
        const when = readScheduleWhen(row.schedule.schedule);
        return customSchedule && row.schedule.schedule.kind === 'cron' ? { ...when, schedule: null } : when;
    }
    const input = row.kind === 'new' ? draft.adds.find((add) => add.clientId === row.clientId)?.trigger
        : draft.updates[row.triggerId]?.trigger;
    if (input?.kind === 'pluginEvent' && 'sourceInstanceId' in input) {
        return { kind: 'pluginEvent', value: { ...input, enabled: row.enabled } };
    }
    // A drafted before/after Action trigger is its own When.
    if (input?.kind === 'action' && 'phase' in input) {
        if (!('enabled' in input)) return input;
        const { enabled: _enabled, ...when } = input;
        return when;
    }
    // A drafted session event or pull request trigger; schedules are read above.
    if (input?.kind === 'sessionLifecycle' || (input?.kind === 'prComment' || input?.kind === 'ciFailed') && 'pullRequest' in input) {
        return readTriggerWhen(input);
    }
    return savedRowWhen(row, set);
}

function savedRowWhen(row: WorkflowTriggerRowModel, set: WorkflowTriggerSetV1 | null): TriggerWhenValue | null {
    const saved = row.kind === 'saved' ? set?.triggers.find((trigger) => trigger.id === row.triggerId) : null;
    return saved ? readTriggerWhen(saved) : null;
}

function rowRef(row: WorkflowTriggerRowModel): WorkflowTriggerRowRef {
    return row.kind === 'saved' ? { kind: 'saved', triggerId: row.triggerId } : { kind: 'new', clientId: row.clientId };
}

/** "Next: {time}" for a saved, enabled schedule whose owner has computed its next occurrence. */
function readNextRunAt(row: WorkflowTriggerRowModel | null): number | null {
    if (row === null || row.kind !== 'saved' || !row.enabled || row.trigger.kind !== 'schedule') return null;
    // The draft projection replaces an edited schedule with its proposed definition, which has no occurrence.
    return 'nextRunAt' in row.trigger ? row.trigger.nextRunAt : null;
}

function LegacyWorkflowTriggerSummary(props: Readonly<{ legacy: NonNullable<ReturnType<typeof describeLegacyTriggerSet>> }>) {
    const time = props.legacy.qualifierTime;
    const readNextRefresh = React.useCallback((nowMs: number) => readNextScheduledRunRefreshAtMs(time?.atMs ?? null, nowMs), [time]);
    const nowMs = useSessionListRuntimeDeadlineNowMs(readNextRefresh, time !== undefined);
    return <Item title={props.legacy.title} titleLines={0}
        subtitle={time ? formatScheduledRunQualifier(time, nowMs) : props.legacy.qualifier} subtitleLines={0} mode="info" />;
}

/** A trigger that is not complete yet (no Session or Event chosen): held beside the draft, never in it. */
type PendingStart = WorkflowTriggerIncomplete['pending'][number];

/** The fields a trigger hands the steps after it: an Event's declared payload or an Action's evidence. */
function readTriggerInputSchema(when: TriggerWhenValue | null, retained?: WorkflowTriggerRowModel['payloadSchema']) {
    if (when === null) return retained ?? null;
    if (when.kind === 'pluginEvent') return when.payloadSchema === undefined ? retained ?? null : when.payloadSchema;
    if (when.kind === 'action') return createWorkflowActionTriggerEventDeclarationV1(when.phase).payloadSchema;
    return null;
}

/**
 * Schedule and lifecycle starts expose no browsable Event payload. Lifecycle filter facts decide
 * matching; declared Workflow inputs are admitted separately and remain available to steps.
 */
function hasNoBrowsableEventPayload(when: TriggerWhenValue | null): boolean {
    return when !== null && (when.kind === 'schedule' || isSessionLifecycleWhen(when));
}

/**
 * **When it runs** (owner 11-15; lab round 1116 `trig-card-*`, `btrig-v-*`): every trigger of this
 * workflow as one block — its sentence, switch and "…", then When and only the rows its start needs —
 * and **Add a trigger**, one searchable menu of every start; with none, one line says what a trigger
 * adds. Edits are part of the editor's draft: Save writes the definition, then the trigger delta. A
 * trigger here always runs this workflow, in the editor's Where; what the set gives every trigger
 * (constant inputs, Roles, Visible to) follows the triggers.
 */
export function WorkflowTriggerSection(props: WorkflowTriggerSectionProps): React.ReactElement {
    const rows = React.useMemo(() => projectWorkflowTriggerRows(props.set, props.draft), [props.draft, props.set]);
    const definitionIds = React.useMemo(() => props.workflowDefinitionId ? [props.workflowDefinitionId] : [], [props.workflowDefinitionId]);
    const shared = useWorkflowDefinitionLibrary({ enabled: definitionIds.length > 0, definitionIds, accountLifetime: props.accountLifetime });
    const sharedTriggers = shared.definitions.flatMap(definition => definition.triggers.flatMap(trigger =>
        trigger.automationId && trigger.triggerId && trigger.automationId !== props.set?.automationId
            ? [{ ...trigger, automationId: trigger.automationId, triggerId: trigger.triggerId }] : []));
    const [historyKey, setHistoryKey] = React.useState<string | null>(null);
    const triggerSet = props.set?.context;
    const approvalHost = React.useMemo(() => ({ definition: props.definition, definitionSource: props.definitionSource, triggerSet }),
        [props.definition, props.definitionSource, triggerSet]);
    const [inspector, setInspector] = React.useState<Readonly<{ key: string; anchorRef: React.RefObject<View | null> }> | null>(null);
    const toggleHistory = (key: string) => setHistoryKey(current => current === key ? null : key);
    const [localScheduleModes, setLocalScheduleModes] = React.useState<WorkflowTriggerScheduleModes['state']>({});
    const scheduleModes = props.scheduleModes?.state ?? localScheduleModes;
    const setScheduleModes = props.scheduleModes?.onChange ?? setLocalScheduleModes;
    const [localIncomplete, setLocalIncomplete] = React.useState(EMPTY_WORKFLOW_TRIGGER_INCOMPLETE);
    const incomplete = props.incomplete?.state ?? localIncomplete;
    const updateIncomplete = props.incomplete?.onChange ?? setLocalIncomplete;
    const { pending, edits } = incomplete;
    const setPending = (update: (current: readonly PendingStart[]) => readonly PendingStart[]) =>
        updateIncomplete((current) => ({ ...current, pending: update(current.pending) }));
    const removePending = (clientId: string, title: string) => {
        if (props.onRemoveRow) props.onRemoveRow({ kind: 'new', clientId }, `new:${clientId}`, title);
        else setPending(current => current.filter(item => item.clientId !== clientId));
    };
    const setEdits = (update: (current: WorkflowTriggerIncomplete['edits']) => WorkflowTriggerIncomplete['edits']) =>
        updateIncomplete((current) => ({ ...current, edits: update(current.edits) }));
    const [addOpen, setAddOpen] = React.useState(false);
    const [scheduleSetup, setScheduleSetup] = React.useState<Readonly<{ openSettings: ((key: string) => void) | undefined }> | null>(null);
    const scheduleAnchor = React.useRef<View>(null);
    // The plugin Event catalog is read once a menu that lists it opens, or while a plugin trigger shows.
    const [catalogDemanded, setCatalogDemanded] = React.useState(false);
    const demandCatalog = React.useCallback((open: boolean) => { if (open) setCatalogDemanded(true); }, []);
    const compact = useViewportClass() === 'compact';
    const { theme } = useUnistyles();

    const change = props.onChangeDraft;
    const removeRow = (row: WorkflowTriggerRowModel) => {
        if (props.onRemoveRow) {
            props.onRemoveRow(rowRef(row), row.key, formatTriggerSummary(row.trigger, { form: 'name' }));
            return;
        }
        setEdits(({ [row.key]: _dropped, ...rest }) => rest);
        change(removeWorkflowTriggerRow(props.draft, rowRef(row)));
    };
    const toggleEnabled = useEventCallback((row: WorkflowTriggerRowModel) => {
        if (props.accountLifetime?.isCurrent() === false || !rows.includes(row) || edits[row.key] !== undefined
            || !row.enabled && cannotStart) return;
        if (row.kind === 'saved') {
            change(editWorkflowTriggerDraft(props.draft, { kind: 'update', triggerId: row.triggerId, enabled: !row.enabled }));
            return;
        }
        const add = props.draft.adds.find(candidate => candidate.clientId === row.clientId);
        if (add) change(editWorkflowTriggerDraft(props.draft, {
            kind: 'add', clientId: row.clientId, trigger: { ...add.trigger, enabled: !row.enabled },
        }));
    });
    const sessionContext = props.startContext?.session;
    const lifetimeSessionId = sessionContext?.subject.sessionId ?? props.set?.scopeSessionId ?? undefined;
    // One Runs on per trigger set: a pending change, the set's, or the editor's Where for a new set.
    const deploymentEnvironment = props.set?.deploymentEnvironment;
    const runsOn = deploymentEnvironment
        ? props.set?.project ?? null
        : props.draft.context?.project ?? props.set?.project ?? props.whereTarget;
    const runsOnDiffers = props.set?.executionPlacement === 'cloud' || (runsOn !== null
        && (props.whereTarget === null || !isSameWorkflowTriggerPlace(runsOn, props.whereTarget)));
    const custody = useTriggerPresetCustody({
        accountLifetime: props.accountLifetime,
        // Read once there is a trigger, or one is about to be added.
        target: rows.length > 0 || pending.length > 0 || catalogDemanded ? runsOn : null,
        // A save arms only a set that is on; a set that is off says nothing keeps its access.
        off: props.set?.enabled === false || !rows.some(row => row.enabled),
        arming: props.draft.context?.project === undefined ? props.set?.arming : undefined,
        outdated: props.set?.armedWorkflowOutdated,
        kept: props.set ?? undefined,
        unchangedSet: isWorkflowTriggerDraftDirty(props.draft) ? undefined : props.set ?? undefined,
        definition: props.definition,
        definitionSource: props.definitionSource,
    });
    const cannotStart = custody?.cannotStart === true;
    const shownCustody = rows.length > 0 || cannotStart && pending.length > 0 ? custody : null;
    const serverId = props.accountLifetime?.scope.serverId ?? null;
    const placement = { machineId: runsOn?.machineId ?? null, serverId };
    const rowWhens = rows.map((row) => edits[row.key] ?? rowWhen(row, props.set, props.draft, scheduleModes[row.key] === true));
    const showsEvent = [...rowWhens, ...pending.map((item) => item.when)].some((when) => when?.kind === 'pluginEvent');
    const bringsSession = rowWhens.every((when) => when !== null && isSessionLifecycleWhen(when));
    const runsBeforeActions = rowWhens.some((when) => when?.kind === 'action' && when.phase === 'before');
    // The Home decides at write whether a before-trigger reaches other people's Actions (R22); until it says so
    // (a new trigger, no subject, a subject the author only views) it runs on the author's own Actions.
    const reachesOthers = rows.some((row) => row.trigger.kind === 'action' && 'phase' in row.trigger && row.trigger.phase === 'before')
        && rows.every((row) => row.trigger.kind !== 'action' || !('phase' in row.trigger) || row.trigger.phase !== 'before'
            || ('reachesOthers' in row.trigger && row.trigger.reachesOthers === true));
    const catalogNeeded = catalogDemanded || showsEvent;
    // Where the Workflow names a saved cloud computer alone, that preset's own computer has the plugins.
    const presetId = runsOn?.machineId === undefined && runsOn?.sessionPlacement?.kind === 'preset' ? runsOn.sessionPlacement.presetId : null;
    const presetMachine = usePresetMachine(serverId, catalogNeeded ? presetId : null);
    const eventMachineId = placement.machineId ?? (presetMachine?.kind === 'machine' ? presetMachine.machineId : null);
    const waitingMachine = useWaitingMachine(serverId, catalogNeeded ? eventMachineId : null);
    const catalog = useWorkflowTriggerEventOptions({ serverId, machineId: eventMachineId, accountLifetime: props.accountLifetime, enabled: catalogNeeded });
    const startOptions = React.useMemo(() => buildWorkflowTriggerStartOptions(catalog.events, undefined, props.startContext),
        [catalog.events, props.startContext]);
    const referencedMachineIds = React.useMemo(() => [
        ...(eventMachineId ? [eventMachineId] : []),
        ...(props.set?.placements ?? []).map((entry) => entry.machineId),
        ...pending.flatMap((item) => item.nativeEvent?.machineId ? [item.nativeEvent.machineId] : []),
    ], [pending, eventMachineId, props.set?.placements]);
    const machineNamesById = useMachineDisplayNamesById(referencedMachineIds, { serverId: serverId ?? undefined });
    const lifecycleSubject = (when: TriggerWhenValue | null) => when !== null && isSessionLifecycleWhen(when) ? when.subject : undefined;
    const scopeName = useSessionLifecycleScopeNames(rowWhens.map(lifecycleSubject), serverId);
    // The menu's foot says where plugin triggers come from: the trigger set's Machine.
    const catalogMachineName = eventMachineId === null ? null
        : machineNamesById[eventMachineId] ?? t('machine.unnamedMachine');
    const legacy = props.set ? describeLegacyTriggerSet(props.set,
        (id) => machineNamesById[id] ?? getMachineDisplayName({ id, absence: 'unlisted' })) : null;
    const readState = props.status === 'ready' ? null : rows.length > 0 || legacy ? (
        <SurfaceFreshnessLine testID={`${props.testIDPrefix}-triggers-read`} busy={props.status === 'loading'}
            tone={props.status === 'failed' ? 'warning' : 'neutral'}
            reason={props.status === 'failed' ? t('workflows.triggers.section.loadFailed') : t('common.loading')}
            {...(props.status === 'failed' ? { action: { label: t('workflows.triggers.popover.tryAgain'), onPress: props.onRetry } } : {})} />
    ) : (
        <SurfaceStateCard testID={`${props.testIDPrefix}-triggers-read`} size="line"
            kind={props.status === 'failed' ? 'error' : 'loading'}
            title={props.status === 'failed' ? t('workflows.triggers.section.loadFailed') : t('common.loading')}
            {...(props.status === 'failed' ? { action: { testID: `${props.testIDPrefix}-triggers-read-retry`, label: t('workflows.triggers.popover.tryAgain'), onPress: props.onRetry } } : {})} />
    );
    if (legacy && props.set) {
        const set = props.set;
        const removedTriggerIds = new Set(props.draft.removes);
        const retained = set.triggers.filter((trigger) => !removedTriggerIds.has(trigger.id));
        return (
            <ItemGroup header="none" surface="none">
                {readState}
                <Item title={t('workflows.triggers.editor.editInWorkflows')} titleLines={0} mode="info" />
                {retained.length === 0 ? (
                    <LegacyWorkflowTriggerSummary legacy={legacy} />
                ) : retained.map((trigger) => (
                    <TriggerRow
                        key={trigger.id}
                        testID={`${props.testIDPrefix}-trigger:${trigger.id}`}
                        title={legacy.title} qualifier={legacy.qualifier} qualifierTime={legacy.qualifierTime} multiline
                        enabled={set.enabled && trigger.enabled} toggleDisabled onToggle={() => {}}
                        onPress={() => {
                            void Modal.confirm(t('workflows.triggers.editor.editInWorkflows'), undefined, {
                                confirmText: t('workflows.triggers.popover.deleteTrigger'), destructive: true,
                            }).then((confirmed) => {
                                if (confirmed) change(editWorkflowTriggerDraft(props.draft, { kind: 'remove', triggerId: trigger.id }));
                            });
                        }}
                    />
                ))}
            </ItemGroup>
        );
    }

    const rememberScheduleMode = (key: string, when: TriggerWhenValue) => {
        setScheduleModes(current => {
            const { [key]: _previous, ...rest } = current;
            return when.kind === 'schedule' && when.schedule === null && when.once === undefined && when.everyMs === undefined
                ? { ...rest, [key]: true } : rest;
        });
    };
    // A complete When joins the draft; an incomplete one stays on screen until it is.
    const editRow = (row: WorkflowTriggerRowModel, when: TriggerWhenValue) => {
        rememberScheduleMode(row.key, when);
        const next = commitWorkflowTriggerWhen({ draft: props.draft, row: rowRef(row), when, enabled: row.enabled,
            sessionId: lifetimeSessionId });
        if (next === null && row.kind === 'new') {
            // A previously complete add must leave the save draft while its replacement is incomplete.
            setPending(current => [...current, { clientId: row.clientId, when, enabled: row.enabled }]);
            change(removeWorkflowTriggerRow(props.draft, rowRef(row)));
            return;
        }
        setEdits(({ [row.key]: _previous, ...rest }) => next === null ? { ...rest, [row.key]: when } : rest);
        if (next !== null) change(next);
        else if (row.kind === 'saved') change(editWorkflowTriggerDraft(props.draft, { kind: 'discardWhen', triggerId: row.triggerId }));
    };
    const editPending = (clientId: string, when: TriggerWhenValue) => {
        rememberScheduleMode(`new:${clientId}`, when);
        const enabled = pending.find(item => item.clientId === clientId)?.enabled ?? true;
        const next = commitWorkflowTriggerWhen({ draft: props.draft, row: { kind: 'new', clientId }, when, enabled,
            sessionId: lifetimeSessionId });
        setPending(current => next === null
            ? current.some(item => item.clientId === clientId)
                ? current.map(item => item.clientId === clientId
                    ? { ...item, when, ...(readWorkflowTriggerStartId(item.when) === readWorkflowTriggerStartId(when) ? {} : { eventSeed: undefined, eventEditSeed: undefined, nativeEvent: undefined, deploymentEvent: undefined, deploymentEnvironmentName: undefined }) }
                    : item) : [...current, { clientId, when }]
            : current.filter(item => item.clientId !== clientId));
        if (next !== null) change(next);
    };
    const readSelectedPluginStart = (when: TriggerWhenValue) => {
        if (when.kind !== 'pluginEvent') return null;
        const eventRef = when.value?.eventRef ?? when.eventRef;
        if (!eventRef) return null;
        // The menu groups equivalent starts. A selected event keeps its exact declaration.
        const { option, failure } = catalog.readSelectedEvent(eventRef);
        return {
            title: option?.title ?? readOfflineTriggerEventName(eventRef) ?? eventRef.localId,
            failure,
        };
    };
    const startTitle = (when: TriggerWhenValue) => readSelectedPluginStart(when)?.title
        ?? startOptions.find((option) => option.id === readWorkflowTriggerStartId(when))?.title ?? '';
    // What the trigger set's Machine says about its plugin triggers; null once it has some to list.
    const catalogReason = catalogMachineName === null ? null
        : catalog.status === 'ready'
            ? catalog.events.length === 0 ? t('workflows.triggers.card.noPluginTriggersOn', { machine: catalogMachineName }) : null
            : catalog.status === 'unavailable' ? t('workflows.triggers.card.pluginTriggersUnavailable', { machine: catalogMachineName })
                : t('workflows.triggers.card.pluginTriggersLoading', { machine: catalogMachineName });
    // The computer that lists and sets up plugin triggers is off, still being made or not there yet: that, and its one step.
    const renderCatalogWait = (testID: string): React.ReactElement | null => {
        if (presetMachine?.kind === 'making') return <PluginTriggerSourceLine testID={testID} busy={!presetMachine.failed}
            tone={presetMachine.failed ? 'warning' : 'neutral'} reason={presetMachine.line} />;
        if (presetMachine?.kind === 'none' && serverId !== null && presetId !== null) {
            return <PluginTriggersNeedComputerLine testID={testID} serverId={serverId} presetId={presetId} />;
        }
        if (waitingMachine === null) return null;
        const line = waitingMachine.action && catalog.status !== 'ready' && catalogReason !== null ? catalogReason : waitingMachine.title;
        return <PluginTriggerSourceLine testID={testID} busy={waitingMachine.action === undefined} tone={waitingMachine.tone}
            reason={[line, waitingMachine.reason].filter(Boolean).join('\n')} action={waitingMachine.action} />;
    };
    const pendingRows = pending.map(item => {
        const eventRef = item.when.kind === 'pluginEvent' ? item.when.value?.eventRef ?? item.when.eventRef : undefined;
        const native = item.nativeEvent;
        const name = native === undefined ? null : machineNamesById[native.machineId] ?? null;
        const selected = readSelectedPluginStart(item.when);
        const environment = item.deploymentEvent
            ? item.deploymentEnvironmentName ?? t('projects.deployments.review.environment') : undefined;
        const reason = environment !== undefined ? null
            : native !== undefined ? native.machineId === eventMachineId && name === null ? catalogReason : null
            : item.when.kind !== 'pluginEvent' ? null
                : selected?.failure ? resolvePluginEventSourceFailureCopy(selected.failure) ?? t('automations.form.trigger.sourceUnavailable')
                    : catalog.status === 'ready' && selected !== null ? null : catalogReason;
        const folderWatch = eventRef !== undefined && isFolderFileArrivedEventRefV1(eventRef);
        return { item, reason, unsaved: folderWatch,
            folderSetup: folderWatch && native === undefined && item.eventEditSeed === undefined,
            title: native !== undefined ? formatWorkflowMachineEventTitle(native, name)
                : startTitle(item.when) || (environment !== undefined ? t('workflows.triggers.guided.starter.deploymentFailed')
                    : item.when.kind === 'pluginEvent' ? t('automations.form.trigger.chooseEvent') : ''),
            nativeSourceName: environment ?? (native === undefined ? undefined : name ?? t('workflows.events.someMachine')),
            incomplete: environment === undefined && (native === undefined || name === null),
        };
    });
    // The shared status line reads each distinct reason once.
    const pendingReason = [...new Set(pendingRows.flatMap(({ reason }) => reason === null ? [] : [reason]))].join('\n');
    // The When select's choice; a session event keeps its Session, and choosing the same start keeps the rows as they are.
    const selectStart = (when: TriggerWhenValue | null, id: string, apply: (next: TriggerWhenValue) => void, saved: TriggerWhenValue | null = null) => {
        if (when !== null && readWorkflowTriggerStartId(when) === id) return;
        const next = createWorkflowTriggerStartWhen(id, when, props.startContext);
        if (next !== null) apply(carryPullRequestApprovalProfile(next, when, saved));
    };
    // This Account's set has no trigger; the library may still list others' triggers on this workflow.
    const ownNone = rows.length === 0 && pending.length === 0 && props.status === 'ready';
    const sharedSettled = definitionIds.length === 0 || shared.status === 'loaded';
    const nothingYet = ownNone && sharedTriggers.length === 0 && sharedSettled;
    const renderHistory = (row: WorkflowTriggerRowModel) => {
        const set = props.set;
        if (row.kind !== 'saved' || !set) return null;
        return <WorkflowTriggerRunHistory automationId={set.automationId} triggerId={row.triggerId}
            nextRunAt={set.enabled ? readNextRunAt(row) : null} accountLifetime={props.accountLifetime}
            hold={set.enabled ? readTriggerScheduleHold(set, row.triggerId) : undefined}
            triggerName={formatTriggerSummary(row.trigger)} trigger={row.trigger} />;
    };
    const eventSourceIssues = rows.map(row => {
        const trigger = row.trigger;
        if (row.kind !== 'saved' || edits[row.key] !== undefined || trigger.kind !== 'pluginEvent'
            || !('observation' in trigger) || trigger.observation.kind === 'durablePush'
            || eventMachineId === null || trigger.observation.watcher?.machineId !== eventMachineId
            || catalog.status !== 'ready') return undefined;
        const { failure, missingInstallation } = catalog.readSelectedEvent(trigger.eventRef, trigger.observation.watcher);
        if (!failure) return undefined;
        return missingInstallation ? resolvePluginExecutionOriginReasonDetail('no_materialization')
            : resolvePluginEventSourceFailureCopy(failure) ?? t('automations.form.trigger.sourceUnavailable');
    });
    const blocks = [
        ...rows.map((row, index) => {
            const edited = edits[row.key];
            const when = rowWhens[index] ?? null;
            const savedSchedule = row.kind === 'saved' && row.trigger.kind === 'schedule' && edited === undefined;
            return (
                <WorkflowTriggerBlock
                    key={row.key}
                    testID={`${props.testIDPrefix}-trigger:${row.key}`}
                    title={edited !== undefined ? startTitle(edited) : formatTriggerSummary(row.trigger)}
                    when={when}
                    enabled={row.enabled}
                    scheduleSetOff={props.set?.enabled === false}
                    unsaved={row.trigger.kind === 'pluginEvent' && isFolderFileArrivedEventRefV1(row.trigger.eventRef)
                        && (row.kind === 'new' || row.changed)}
                    incomplete={edited !== undefined}
                    startOptions={when === null ? startOptions : buildWorkflowTriggerStartOptions(catalog.events,
                        { when, title: formatTriggerSummary(row.trigger, { form: 'name' }) }, props.startContext)}
                    onStartsOpenChange={demandCatalog}
                    onSelectStart={(id) => selectStart(when, id, (next) => editRow(row, next), savedRowWhen(row, props.set))}
                    {...placement} eventMachineId={eventMachineId}
                    workspaceRefId={runsOn?.workspaceRefId}
                    accountLifetime={props.accountLifetime}
                    retainedEvent={props.retainedEvent}
                    eventSourceIssue={eventSourceIssues[index]}
                    sessionId={lifetimeSessionId}
                    sessionContext={sessionContext}
                    {...(savedSchedule ? { savedNextRunAt: props.set?.enabled ? readNextRunAt(row) : null,
                        savedScheduleHold: readTriggerScheduleHold(props.set, row.kind === 'saved' ? row.triggerId : null),
                        spentOnce: presentSpentOnceSchedule(row.trigger) } : {})}
                    {...(isViewOnlySubjectTrigger(row.trigger, when, edited !== undefined) ? { viewOnlySubject: true } : {})}
                    {...(row.kind === 'saved' && props.set && row.trigger.kind === 'pluginEvent'
                        ? { eventEdit: { automationId: props.set.automationId, triggerId: row.triggerId } } : {})}
                    {...(props.onEditSeedApplied ? { onEditSeedApplied: props.onEditSeedApplied } : {})}
                    onChangeWhen={(next) => editRow(row, next)}
                    onRemove={() => removeRow(row)}
                    {...(edited !== undefined || !row.enabled && cannotStart ? {} : { onToggleEnabled: () => toggleEnabled(row) })}
                    onOpenInspector={props.presentation === 'sentence' ? undefined : anchorRef => setInspector({ key: row.key, anchorRef })}
                    {...(props.presentation !== 'sentence' && row.kind === 'saved' && props.set ? {
                        onToggleHistory: () => toggleHistory(row.key),
                        history: historyKey === row.key ? renderHistory(row) : undefined,
                    } : {})}
                />
            );
        }),
        ...pendingRows.map(({ item, title, nativeSourceName, incomplete, unsaved, folderSetup }) => (
            <WorkflowTriggerBlock key={`new:${item.clientId}`} testID={`${props.testIDPrefix}-trigger:new:${item.clientId}`}
                title={title} when={item.when} enabled={item.enabled ?? true} incomplete={incomplete} unsaved={unsaved} folderSetup={folderSetup}
                startOptions={buildWorkflowTriggerStartOptions(catalog.events, { when: item.when, title }, props.startContext)}
                initialEventSeed={item.eventSeed} initialEventEditSeed={item.eventEditSeed} nativeSourceName={nativeSourceName}
                {...(incomplete || !(item.enabled ?? true) && cannotStart ? {} : { onToggleEnabled: () => setPending(current => current.map(candidate =>
                    candidate.clientId === item.clientId ? { ...candidate, enabled: !(candidate.enabled ?? true) } : candidate)) })}
                onStartsOpenChange={demandCatalog}
                onSelectStart={(id) => selectStart(item.when, id, (next) => editPending(item.clientId, next))}
                {...placement} eventMachineId={eventMachineId} workspaceRefId={runsOn?.workspaceRefId} accountLifetime={props.accountLifetime} sessionId={lifetimeSessionId} sessionContext={sessionContext}
                onChangeWhen={(when) => editPending(item.clientId, when)}
                onOpenInspector={props.presentation === 'sentence' ? undefined : anchorRef => setInspector({ key: `new:${item.clientId}`, anchorRef })}
                onRemove={() => removePending(item.clientId, title)} />
        )),
        // Around each block: a phone's inspector hosts them outside this tree, where context from above would be lost.
    ].map((block) => <TriggerApprovalHostContext.Provider key={block.key} value={approvalHost}>{block}</TriggerApprovalHostContext.Provider>);
    const catalogWait = catalog.status === 'ready' ? null : renderCatalogWait(`${props.testIDPrefix}-triggers-add-source`);
    const addFooter = catalogWait !== null ? <View style={styles.menuFootLine}>{catalogWait}</View> : catalogMachineName === null ? undefined : (
        <Text testID={`${props.testIDPrefix}-triggers-add-source`} style={styles.menuFoot}>
            {catalogReason ?? t('workflows.triggers.card.pluginTriggersOn', { count: catalog.events.length, machine: catalogMachineName })}
        </Text>
    );
    const usesAttachedScheduleSettings = props.presentation === 'sentence'
        && lifetimeSessionId === undefined && props.set?.deploymentEnvironment === undefined;
    const addStart = (id: string, openSettings?: (key: string) => void) => {
        const when = createWorkflowTriggerStartWhen(id, null, props.startContext);
        if (when === null) return;
        if (when.kind === 'schedule' && lifetimeSessionId === undefined
            && (!usesAttachedScheduleSettings || runsOn === null)) {
            setScheduleSetup({ openSettings });
            return;
        }
        const clientId = addWorkflowTriggerWhen({ draft: props.draft, when, onChangeDraft: change, updateIncomplete,
            sessionId: lifetimeSessionId, enabled: !cannotStart });
        openSettings?.(`new:${clientId}`);
    };
    const queryEstimates = [...rowWhens, ...pending.map(row => row.when)].some(when => when !== null)
        ? <ScheduledQueryEstimateRows testIDPrefix={props.testIDPrefix} definition={props.definition}
            definitionSource={props.definitionSource} machineId={runsOn?.machineId ?? null} accountLifetime={props.accountLifetime} />
        : null;
    const scheduleEditor = scheduleSetup !== null ? <React.Suspense fallback={null}>
        <AccountScheduleEditor anchorRef={scheduleAnchor} scheduleOnly accountLifetime={props.accountLifetime}
            initialProject={runsOn ?? undefined} deploymentEnvironment={deploymentEnvironment}
            onRequestClose={() => setScheduleSetup(null)}
            onAddWorkflowSchedule={(when, project) => {
                const draft = project === null || project === runsOn ? props.draft
                    : editWorkflowTriggerDraft(props.draft, { kind: 'setContext', context: { project } });
                const clientId = addWorkflowTriggerWhen({ draft, when, onChangeDraft: change, updateIncomplete, sessionId: lifetimeSessionId });
                scheduleSetup.openSettings?.(`new:${clientId}`);
            }} />
    </React.Suspense> : null;
    const controllerField = deploymentEnvironment
        ? <>
            {props.set?.executionPlacement === 'cloud' ? <WorkflowTriggerRunsOnRow testIDPrefix={props.testIDPrefix}
                accountLifetime={props.accountLifetime} runsOn={runsOn} whereTarget={props.whereTarget} executionPlacement="cloud"
                onChange={(project) => change(editWorkflowTriggerDraft(props.draft, { kind: 'setContext', context: { project } }))} /> : null}
            <EnvironmentTriggerController environment={deploymentEnvironment}
                label={props.set?.executionPlacement === 'cloud' ? t('projects.deployments.sectionController') : undefined}
                testID={`${props.testIDPrefix}-trigger-${props.set?.executionPlacement === 'cloud' ? 'controller' : 'runs-on'}`} />
        </>
        : null;
    const setStateCard = props.set?.turnOffPending || props.set?.contentLost ? <TriggerTurnOffPendingCard testID={`${props.testIDPrefix}-trigger-turn-off-pending`}
        set={props.set} accountLifetime={props.accountLifetime} />
        : props.set?.enabled === false ? <TriggerSetOffCard testID={`${props.testIDPrefix}-triggers-off`}
            set={props.set} accountLifetime={props.accountLifetime} onRetry={props.onRetry} /> : null;
    // Triggers in another set that run this workflow (a Team's, another Automation's) are read here with their
    // History, in the card and on the Canvas's Starts card alike.
    const sharedRows = sharedTriggers.map(trigger => {
        const key = `${trigger.automationId}:${trigger.triggerId}`;
        const title = formatTriggerSummary(trigger);
        return <React.Fragment key={key}>
            <Item testID={`${props.testIDPrefix}-trigger:${key}`} title={title} mode="info"
                rightElement={<ToolbarButton testID={`${props.testIDPrefix}-trigger:${key}-history`}
                    label={t('workflows.destination.history.title')} active={historyKey === key}
                    onPress={() => toggleHistory(key)} />} />
            {historyKey === key ? <WorkflowTriggerRunHistory automationId={trigger.automationId}
                nextRunAt={trigger.kind === 'schedule' ? trigger.nextRunAt : null}
                triggerId={trigger.triggerId} accountLifetime={props.accountLifetime} triggerName={title} /> : null}
        </React.Fragment>;
    });
    const sharedReadFailure = shared.status === 'failed' ? <SurfaceFreshnessLine tone="warning"
        reason={t('workflows.triggers.section.loadFailed')}
        action={{ label: t('workflows.triggers.popover.tryAgain'), onPress: shared.retry }} /> : null;
    // Both presentations open the same rows, handlers and pickers. List only projects the inspector while open.
    const lines: WorkflowTriggerSentenceLine[] = props.presentation === 'sentence' || inspector !== null ? [
            ...rows.map((row, index): WorkflowTriggerSentenceLine => {
                const edited = edits[row.key];
                const when = rowWhens[index] ?? null;
                const startId = when === null ? null : readWorkflowTriggerStartId(when);
                const outcome = eventSourceIssues[index] ?? (row.kind === 'saved' && !row.changed && edited === undefined
                    ? presentSpentOnceSchedule(row.trigger)?.line : undefined);
                const summary = formatTriggerSummary(row.trigger);
                const title = edited !== undefined ? startTitle(edited) : startId === null ? summary : startTitle(when!) || summary;
                const historyHref = row.kind === 'saved' && row.trigger.kind === 'pluginEvent' && props.set && serverId
                    ? resolveTriggerEditorHref({ automationId: props.set.automationId, triggerId: row.triggerId,
                        serverId, scopeSessionId: props.set.scopeSessionId, view: 'history' })
                    : undefined;
                return { key: row.key, startId, startTitle: title, ...(edited === undefined ? { sentence: summary } : {}), enabled: row.enabled, incomplete: edited !== undefined,
                    // A session event's summary is its start again ("When a turn ends"), so the chip says where it listens,
                    // from the trigger's stored subject: "When a session finishes a turn in any session" (NF-29).
                    ...(startId !== null && row.trigger.kind === 'sessionLifecycle'
                        ? (({ word, title: scope }) => ({ detail: scopeName(lifecycleSubject(when)) ?? scope,
                            detailWord: t(`workflows.sentence.${word}`) }))(formatSessionLifecycleScope(lifecycleSubject(when)))
                        : { outcome, detail: startId === null ? null
                            : row.trigger.kind === 'pluginEvent' || row.trigger.kind === 'action'
                                ? formatTriggerSummary(row.trigger, { form: 'detail' })
                                : summary === title || row.trigger.kind === 'runLifecycle' ? t('workflows.page.inspector.options') : summary }),
                    onSelectStart: (id) => selectStart(when, id, (next) => editRow(row, next), savedRowWhen(row, props.set)),
                    onRemove: () => removeRow(row),
                    payloadless: hasNoBrowsableEventPayload(when),
                    readInputSchema: () => readTriggerInputSchema(when, edited === undefined ? row.payloadSchema : undefined),
                    renderOutput: () => renderHistory(row),
                    historyHref,
                    renderRows: () => when?.kind === 'schedule' && row.kind === 'new' && usesAttachedScheduleSettings ? <>
                            {blocks[index]}
                            <WorkflowTriggerRunsOnRow testIDPrefix={props.testIDPrefix} accountLifetime={props.accountLifetime}
                                runsOn={runsOn} whereTarget={props.whereTarget} executionPlacement={props.set?.executionPlacement}
                                onChange={(project) => change(editWorkflowTriggerDraft(props.draft, { kind: 'setContext', context: { project } }))} />
                        </> : blocks[index] };
            }),
            ...pendingRows.map(({ item, title, nativeSourceName, incomplete, folderSetup }, index): WorkflowTriggerSentenceLine => ({ key: `new:${item.clientId}`,
                startId: readWorkflowTriggerStartId(item.when), startTitle: title, detail: nativeSourceName ?? null, enabled: item.enabled ?? true, incomplete,
                onSelectStart: (id) => selectStart(item.when, id, (next) => editPending(item.clientId, next)),
                onRemove: () => removePending(item.clientId, title),
                payloadless: hasNoBrowsableEventPayload(item.when), folderSetup,
                readInputSchema: () => readTriggerInputSchema(item.when),
                renderRows: () => blocks[rows.length + index] })),
    ] : [];
    if (props.presentation === 'sentence') {
        return (
            <View ref={scheduleAnchor} collapsable={false}>
                <WorkflowTriggerSentenceLines testIDPrefix={props.testIDPrefix} lines={lines} startOptions={startOptions}
                    onAdd={addStart} onStartsOpenChange={demandCatalog} addFooter={addFooter}
                    status={props.status === 'failed' ? readState : setStateCard ?? <WorkflowTriggerSentenceStatus testIDPrefix={props.testIDPrefix} custody={shownCustody}
                        pendingReason={pendingReason} pendingWait={pendingRows.some(row => row.item.when.kind === 'pluginEvent' && row.item.nativeEvent === undefined && row.incomplete)
                            ? renderCatalogWait(`${props.testIDPrefix}-triggers-pending-reason`) : null} />} editable />
                {controllerField ?? (rows.length > 0 && runsOnDiffers
                    ? <WorkflowTriggerRunsOnRow testIDPrefix={props.testIDPrefix} accountLifetime={props.accountLifetime}
                        runsOn={runsOn} whereTarget={props.whereTarget} executionPlacement={props.set?.executionPlacement}
                        onChange={(project) => change(editWorkflowTriggerDraft(props.draft, { kind: 'setContext', context: { project } }))} /> : null)}
                {rows.length > 0 ? <WorkflowTriggerSetInputs {...props} machineId={runsOn?.machineId ?? null} bringsSession={bringsSession} /> : null}
                {sharedRows.length === 0 && sharedReadFailure === null && rows.length === 0 ? null : (
                    <ItemGroup header="none" surface="none">{sharedRows}{sharedReadFailure}{rows.length === 0 ? null
                        : <WorkflowTriggerAudienceRow {...props} />}</ItemGroup>
                )}
                {queryEstimates}
                {scheduleEditor}
            </View>
        );
    }
    const after = sharedTriggers.length > 0 || shared.status === 'failed' || rows.length > 0;
    const inspected = inspector === null ? undefined : lines.find(line => line.key === inspector.key);
    return (
        // Rows only: the editor's "When it runs" card owns the title and the one-sentence summary. The
        // triggers and Add a trigger sit on the card's text edge and label track; list rows keep their group.
        <View>
            <WorkflowTriggerBeforeGroup testIDPrefix={props.testIDPrefix} readState={readState}
                hasRows={rows.length > 0} stepsUnsaved={props.stepsUnsaved} stepsUnsavedSource={props.stepsUnsavedSource} />
            {nothingYet ? (
                <Text testID={`${props.testIDPrefix}-triggers-empty`} style={styles.empty}>{t('workflows.triggers.card.empty')}</Text>
            ) : null}
            {blocks.map((block, index) => index === 0 ? block : <View key={`rule:${index}`} style={styles.rule}>{block}</View>)}
            {inspector === null || inspected === undefined ? null : <WorkflowTriggerInspector
                {...inspected} key={inspected.key} testID={`${props.testIDPrefix}-trigger:${inspected.key}-inspector`} title={inspected.startTitle}
                glyph={readWorkflowTriggerStartDetailGlyph(startOptions.find(option => option.id === inspected.startId)) ?? 'lightning'} compact={compact}
                anchorRef={inspector.anchorRef} onClose={() => setInspector(null)} /> }
            {controllerField ?? (rows.length > 0 && runsOnDiffers ? (
                <WorkflowTriggerRunsOnRow testIDPrefix={props.testIDPrefix} accountLifetime={props.accountLifetime}
                    runsOn={runsOn} whereTarget={props.whereTarget} executionPlacement={props.set?.executionPlacement}
                    onChange={(project) => change(editWorkflowTriggerDraft(props.draft, { kind: 'setContext', context: { project } }))} />
            ) : null)}
            {setStateCard ?? <WorkflowTriggerCustodyField testIDPrefix={props.testIDPrefix} custody={shownCustody} />}
            {rows.length > 0 ? <WorkflowTriggerSetInputs {...props} machineId={runsOn?.machineId ?? null} bringsSession={bringsSession} /> : null}
            {after ? (
                <ItemGroup header="none" surface="none">
                    {sharedRows}
                    {sharedReadFailure}
                    {rows.length === 0 ? null : (
                        <WorkflowTriggerSetRows {...props} runsOn={runsOn} />
                    )}
                </ItemGroup>
            ) : null}
            {ownNone && !sharedSettled ? null : (
                <View ref={scheduleAnchor} collapsable={false} style={styles.rule}>
                    <DropdownMenu
                        testID={`${props.testIDPrefix}-triggers-add-menu`}
                        open={addOpen}
                        onOpenChange={(open) => { setAddOpen(open); demandCatalog(open); }}
                        items={startOptions.map((option) => ({
                            id: option.id,
                            testID: `${props.testIDPrefix}-triggers-add:${option.id}`,
                            title: option.title,
                            subtitle: option.description,
                            category: option.group,
                            icon: option.glyph ? <Icon name={option.glyph} size={ICON_SIZE.xs} color={theme.colors.text.secondary} /> : undefined,
                        }))}
                        showCategoryTitles
                        showEdgeIndicators={false}
                        footer={addFooter}
                        search
                        searchPlaceholder={t('workflows.triggers.card.searchTriggers')}
                        emptyLabel={t('workflows.triggers.card.noTriggersFound')}
                        placement="bottom"
                        popoverAnchorAlign="start"
                        matchTriggerWidth={false}
                        onSelect={(id) => {
                            setAddOpen(false);
                            addStart(id);
                        }}
                        trigger={({ toggle, open }) => (
                            <View style={[styles.addRow, compact ? styles.addRowStacked : null]}>
                                <HappierPressable
                                    testID={`${props.testIDPrefix}-triggers-add`}
                                    accessibilityRole="button"
                                    accessibilityLabel={t('workflows.triggers.card.add')}
                                    expanded={open}
                                    hasPopup="menu"
                                    onPress={toggle}
                                    style={(state) => [styles.addAction, state.pressed ? { opacity: HAPPIER_PRESS_FEEDBACK_V1.opacitySubtle } : null,
                                        focusRingStyle({ focused: state.focused, color: theme.colors.border.focus })]}
                                >
                                    <Icon name="plus" size={ICON_SIZE.xs} color={theme.colors.text.secondary} />
                                    <Text style={styles.addLabel}>{t('workflows.triggers.card.add')}</Text>
                                </HappierPressable>
                                {/* A before-trigger says where it applies (D6/R22): only Actions started from Happier wait for it. That
                                  * truth stays on a phone, beneath the action; the Run now reminder would only crowd it there. */}
                                {rows.length > 0 && (!compact || runsBeforeActions) ? (
                                    <Text testID={`${props.testIDPrefix}-triggers-add-note`} style={[styles.addNote, compact ? styles.addNoteStacked : null]}>
                                        {t(!runsBeforeActions ? 'workflows.triggers.card.runNowToo'
                                            : reachesOthers ? 'workflows.triggers.card.startedFromHappier' : 'workflows.triggers.card.startedFromHappierOwn')}
                                    </Text>
                                ) : null}
                            </View>
                        )}
                    />
                    {queryEstimates}
                    {scheduleEditor}
                </View>
            )}
        </View>
    );
}

/**
 * A saved before-trigger on a chosen subject that the Home scoped to its author's own Actions: the author can only view
 * that subject (R22). Until the Home has saved it (a new or edited trigger) nothing is known, so nothing is said.
 */
function isViewOnlySubjectTrigger(trigger: unknown, when: TriggerWhenValue | null, edited: boolean): boolean {
    if (edited || when?.kind !== 'action' || when.phase !== 'before' || when.subject === undefined) return false;
    // The Home grants reach to an author who can manage the subject; a saved `false` on a subject is view-only.
    return typeof trigger === 'object' && trigger !== null && 'reachesOthers' in trigger && trigger.reachesOthers === false;
}

/**
 * What the trigger set gives every trigger: its Runs on while it differs from the editor's Where, the
 * inputs a trigger starts with, Roles and who can watch the runs.
 */
function WorkflowTriggerSetRows(props: WorkflowTriggerSectionProps & Readonly<{
    runsOn: WorkflowRunsOnTargetV1 | null;
}>) {
    const change = props.onChangeDraft;
    const setContext = (context: WorkflowTriggerSetContextDraft) => change(editWorkflowTriggerDraft(props.draft, { kind: 'setContext', context }));
    const definition = useTriggerSetDefinition(props);
    const roleIds = React.useMemo(() => definition ? workflowUsedRoleIds(definition) : [], [definition]);
    const overrides = props.draft.context?.roleOverrides ?? props.set?.context?.roleOverrides ?? [];
    const [rolesOpen, setRolesOpen] = React.useState(false);
    const rolesTestID = `${props.testIDPrefix}-trigger-roles`;
    return (
        <>
            {roleIds.length > 0 && definition ? <>
                <Item testID={rolesTestID} title={t('workflows.triggers.editor.roles')}
                    subtitle={t('workflows.triggers.editor.sameForAllTriggers')}
                    detail={overrides.length > 0 ? t('workflows.triggers.editor.rolesChanged', { count: overrides.length })
                        : t('workflows.start.rolesYour')}
                    onPress={() => setRolesOpen(open => !open)} />
                {rolesOpen ? <WorkflowRunRoles definition={definition} roleIds={roleIds} overrides={overrides}
                    onChange={(roleOverrides) => setContext({ roleOverrides })} pending={false} prefix={rolesTestID}
                    serverId={props.accountLifetime?.scope.serverId} machineId={props.runsOn?.machineId ?? null}
                    directory={props.runsOn?.directory ?? null} /> : null}
            </> : null}
            <WorkflowTriggerAudienceRow {...props} />
        </>
    );
}

/** Who can watch the runs these triggers start: said wherever triggers are edited, before they are saved. */
function WorkflowTriggerAudienceRow(props: WorkflowTriggerSectionProps): React.ReactElement {
    const visibleTeamId = props.draft.context?.visibleTeamId === undefined ? props.set?.context?.visibleTeamId : props.draft.context.visibleTeamId;
    const visibility = useWorkflowRunVisibility(props.workflowDefinitionId, {
        selectedTeamId: visibleTeamId ?? undefined,
        onChange: (next) => props.onChangeDraft(editWorkflowTriggerDraft(props.draft, { kind: 'setContext', context: { visibleTeamId: next } })),
    });
    // A saved private audience stays private: the only Team is an offer here, never shown as already chosen.
    const selectedTeamId = visibleTeamId !== null && visibility.resolution.ok ? visibility.resolution.visibleTeamId : null;
    const selectedTeam = visibility.teams.find(team => team.id === selectedTeamId);
    const visibilityDescription = selectedTeam
        ? t('workflows.triggers.editor.visibleToDescription', { team: selectedTeam.name ?? selectedTeam.id }) : undefined;
    return (
        <>
            {visibility.selectionUnavailable ? <SurfaceFreshnessLine tone="warning" reason={t('teams.errors.notFound')} /> : null}
            {/* Most workflows are shared with no Team, so the row usually never exists: while the grants load
                nothing is drawn here rather than a "Loading…" line that leaves (07 §7). */}
            {visibility.status === 'failed' ? <SurfaceFreshnessLine tone="warning"
                reason={t('workflows.start.visibility.loadFailed')}
                action={{ label: t('common.retry'), onPress: visibility.retry }} />
                : visibility.status === 'loading' || visibility.teams.length === 0 ? null
                    : visibility.teams.length === 1 && selectedTeam ? <Item title={t('workflows.triggers.editor.visibleTo')}
                        // The sentence wraps whole; the Team name moves beneath on a phone (Item's detail layout), and
                        // stays in the sentence alone on the narrow Starts card.
                        subtitle={visibilityDescription} subtitleLines={0} mode="info"
                        detail={props.presentation === 'sentence' ? undefined : selectedTeam.name ?? selectedTeam.id} />
                        : <FieldSelect testID={`${props.testIDPrefix}-trigger-roles-visible-to`} title={t('workflows.triggers.editor.visibleTo')}
                            subtitle={visibilityDescription} items={[...(selectedTeam ? [] : [{ id: '', title: t('workflows.start.visibility.chooseTeam'), prompt: true }]),
                                ...visibility.teams.map(team => ({ id: team.id, title: team.name ?? team.id }))]}
                            selectedId={selectedTeamId} onSelect={visibility.onChange} />}
        </>
    );
}

/** The Workflow as the editor holds it now. */
function useTriggerSetDefinition(props: Pick<WorkflowTriggerSectionProps, 'definition' | 'definitionSource'>) {
    const readDefinition = () => props.definitionSource?.get() ?? props.definition;
    return React.useSyncExternalStore(props.definitionSource?.subscribe ?? subscribeToNoDefinition, readDefinition, readDefinition);
}

/** The inputs the trigger set gives every run, asked for by the same fields a start by hand has. */
function WorkflowTriggerSetInputs(props: WorkflowTriggerSectionProps & Readonly<{
    machineId: string | null;
    /** Every trigger in the set brings its own Session, which wins over a value given here. */
    bringsSession: boolean;
}>): React.ReactElement | null {
    const values: Readonly<Record<string, JsonValue>> = props.draft.context?.inputs ?? props.set?.context?.inputs ?? EMPTY_INPUTS;
    // Text as it was typed, so a value that can't be used yet stays in its field.
    const [rawTextValues, setRawTextValues] = React.useState<Readonly<Record<string, string>>>({});
    const definition = useTriggerSetDefinition(props);
    const inputs = React.useMemo(() => props.bringsSession ? props.inputs.filter(input => input.name !== 'sourceSessionId') : props.inputs,
        [props.bringsSession, props.inputs]);
    const fields = React.useMemo(() => projectWorkflowRunInputFields({ inputs, definition, values, rawTextValues }),
        [inputs, definition, values, rawTextValues]);
    if (!fields.some(field => isWorkflowPersonInput(field.definition))) return null;
    const changeValue = (name: string, value: JsonValue | undefined) => {
        const { [name]: _previous, ...rest } = values;
        props.onChangeDraft(editWorkflowTriggerDraft(props.draft, { kind: 'setContext',
            context: { inputs: value === undefined ? rest : { ...rest, [name]: value } } }));
    };
    return (
        <View style={styles.setInputs}>
            <React.Suspense fallback={null}>
                <LazyWorkflowRunInputs flush fields={fields} values={values} rawTextValues={rawTextValues} pending={false}
                    machineId={props.machineId} serverId={props.accountLifetime?.scope.serverId ?? null}
                    prefix={`${props.testIDPrefix}-trigger-input`}
                    onChangeText={(name, text) => {
                        const input = props.inputs.find(candidate => candidate.name === name);
                        if (!input) return;
                        setRawTextValues(current => ({ ...current, [name]: text }));
                        changeValue(name, parseWorkflowInputText(input, text));
                    }}
                    onChangeValue={(name, value) => {
                        setRawTextValues(({ [name]: _previous, ...rest }) => rest);
                        changeValue(name, value);
                    }} />
            </React.Suspense>
            <Text style={workflowEditorStyles.metaText}>{t('workflows.triggers.editor.sameForAllTriggers')}</Text>
        </View>
    );
}

/** The saved arm while the set still runs where it was saved, otherwise what saving would request. */
type WorkflowTriggerCustodyProps = Readonly<{ testIDPrefix: string; custody: TriggerCustody | null }>;

/**
 * Under the sentence's "on ⟨Machine⟩" line: why that Machine can't watch yet (R15), and the custody row only while it
 * holds a choice for the person or a step can't run there. The card states the custody in every case.
 */
function WorkflowTriggerSentenceStatus(props: WorkflowTriggerCustodyProps & Readonly<{ pendingReason: string; pendingWait: React.ReactElement | null }>) {
    const custody = props.custody?.action || props.custody?.cannotStart ? props.custody : null;
    if (!props.pendingReason && !props.pendingWait && !custody) return null;
    return (
        <WorkflowSentenceWhereStatusPlace>
            {props.pendingWait ?? (props.pendingReason ? <Text testID={`${props.testIDPrefix}-triggers-pending-reason`} style={styles.pendingReason}>{props.pendingReason}</Text> : null)}
            {/* The row stands on the sentence's own edge. */}
            {custody ? <ListPresentationProvider value="page" pageInsets="contained"><ItemGroup header="none" surface="none">
                <TriggerCustodyItem testID={`${props.testIDPrefix}-trigger-custody`} custody={custody} />
            </ItemGroup></ListPresentationProvider> : null}
        </WorkflowSentenceWhereStatusPlace>
    );
}

/**
 * Who keeps what the set needs while the person is away, on the card's label track; nothing when the set's
 * placement has no arm.
 */
function WorkflowTriggerCustodyField(props: WorkflowTriggerCustodyProps) {
    const { custody } = props;
    if (!custody) return null;
    const testID = `${props.testIDPrefix}-trigger-custody`;
    return (
        <View style={[workflowEditorStyles.actionFieldRow, styles.runsOn]} testID={testID}>
            <WorkflowFieldPair label={t('workflows.triggers.custody.rowTitle')} trackKey="trigger-custody"
                note={<Text style={workflowEditorStyles.actionFieldNote}>
                    {custody.description}
                </Text>}>
                <View style={styles.runsOnValue}>
                    <Text style={workflowEditorStyles.actionFieldText}>{custody.value}</Text>
                    {custody.action ? <TriggerCustodyAction testID={testID} action={custody.action} /> : null}
                </View>
            </WorkflowFieldPair>
        </View>
    );
}

/**
 * The trigger set's Machine and folder, shown while the How card's Where doesn't already say it (lab Q1): it
 * differs, or the Workflow has none. One row on the card's label track; "Use the same" needs a Where to follow.
 */
function WorkflowTriggerRunsOnRow(props: Readonly<{
    testIDPrefix: string;
    accountLifetime?: ServerAccountScopeLifetime | null;
    runsOn: WorkflowRunsOnTargetV1 | null;
    whereTarget: WorkflowTriggerProjectV1 | null;
    executionPlacement?: WorkflowTriggerSetV1['executionPlacement'];
    onChange: (project: WorkflowRunsOnTargetV1) => void;
}>) {
    return <TriggerRunsOnRow testID={`${props.testIDPrefix}-trigger-runs-on`} accountLifetime={props.accountLifetime}
        target={props.runsOn} executionPlacement={props.executionPlacement} presentation="value" description=""
        onChange={props.onChange} onUseSame={props.whereTarget === null ? undefined : () => {
            if (props.whereTarget) props.onChange(props.whereTarget);
        }} />;
}
