import { readManagedMachineTriggerAction } from '@happier-dev/protocol/actions/executor/workflowTriggerActions';
import type { AttachedTriggerPage } from './useWorkflowTriggerSets';
import type { WorkflowAttachedTriggerV1, WorkflowTriggerSetV1 } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';

import type { IconName } from '@/components/ui/icons/Icon';

import { joinHappierFacts } from '@happier-dev/plugin-ui/presentation';

import { t } from '@/text';

import { formatTriggerSetSummary } from './formatTriggerSummary';
import { describeLegacyTriggerSet, describeTriggerTarget, isWorkflowTriggerSourceGone } from './sessionTriggerGroups';
import { resolveTriggerEventGroup } from './triggerEventGroups';

const OFF_SAID_BY_ROW = Object.freeze({ offSaidElsewhere: true });

export type AccountTriggerRow = Readonly<{
    automationId: string;
    triggerId: WorkflowTriggerSetV1['triggers'][number]['id'] | null;
    /** "{when}": this trigger's summary (07 S1, 04 §3.3); a manual set leads with what it runs instead. */
    title: string;
    /** The event's glyph, as every trigger list draws it; a manual set reads as the Manual row's play. */
    glyph: IconName;
    /** "{then}": what it runs, or the neutral unavailable line when its source is gone. */
    subtitle: string;
    /** What it runs is a saved workflow whose name is still being read: the row holds its title slot. */
    subtitlePending?: true;
    /** Turned off: the row says "Off". */
    off: boolean;
    /** Turned off by the person, but it may still start: the row says so, and its switch turns it off again. */
    turnOffPending?: true;
    /** Its Workflow can no longer be opened: the row offers only Remove trigger. */
    sourceGone?: true;
    legacy?: NonNullable<ReturnType<typeof describeLegacyTriggerSet>>;
    /** Admitted selected-row facts, including relation, author, access, source and last Run. */
    attachment?: WorkflowAttachedTriggerV1;
    /** The trigger kind/phase, distinct from the selected owner's direct/context membership. */
    relation?: Extract<WorkflowAttachedTriggerV1['summary'], { kind: 'action' }>['phase'] | 'event' | 'schedule';
    setUpBy?: WorkflowAttachedTriggerV1['setUpBy'];
    /** Presentation of the admitted Automation author, independent of Workflow permissions. */
    yours?: boolean;
    readOnly?: boolean;
    /** Latest-started Run evidence; omission is unread, null is no Run. */
    outcome?: Readonly<{ state: NonNullable<WorkflowAttachedTriggerV1['lastRun']>['state']; atMs: number }> | null;
}>;

/**
 * Retained host props translated by useResourceAutomationsSection into canonical subject identity.
 * The service page is its Machine's view. New hosts pass AutomationSubjectV1 and explicit execution context.
 */
export type TriggerSubject = Readonly<
    | { kind: 'machine'; machineId: string }
    | { kind: 'environment'; machineId: string; environmentId: string }
    | { kind: 'service'; machineId: string; serviceId: string }
>;

/**
 * The column's Triggers rows (F1): the Account's trigger sets that hold their own steps, exactly as
 * `workflow.trigger.list {scope:'account_inline'}` returns them — the same membership agents read.
 * A saved workflow's triggers and a session's triggers are not in that list.
 */
export function projectAccountTriggerRows(params: Readonly<{
    sets: readonly WorkflowTriggerSetV1[];
    /** The query owner already selected membership; placement never filters this page. */
    attachedPage?: AttachedTriggerPage;
    accountId?: string;
    resolveWorkflowTitle: (ref: string) => string | null;
    isWorkflowTitlePending?: (ref: string) => boolean;
    resolveMachineTitle?: (id: string) => string | null;
    /** The sets that say what an attached row's own steps are, are still being read. */
    setsPending?: boolean;
}>): readonly AccountTriggerRow[] {
    if (params.attachedPage) {
        const setsById = new Map(params.sets.map(set => [set.automationId, {
            set, triggers: new Map(set.triggers.map(trigger => [trigger.id, trigger])),
        }]));
        return params.attachedPage.attached.map<AccountTriggerRow>(attachment => {
            const yours = attachment.setUpBy.accountId === params.accountId;
            const selected = setsById.get(attachment.automationId);
            const set = selected?.set;
            const trigger = selected?.triggers.get(attachment.triggerId);
            // The editable Session trigger carries its turn policy, which the list-safe summary omits.
            const summary = trigger?.kind === 'sessionLifecycle' ? trigger : attachment.summary;
            const legacy = set ? describeLegacyTriggerSet(trigger ? { ...set, triggers: [trigger] } : set, params.resolveMachineTitle) : null;
            const target = set ? set.health === 'available' ? set.target : undefined
                : attachment.workflowDefinitionId ? { kind: 'workflow' as const, ref: attachment.workflowDefinitionId } : undefined;
            // The page only lists an automation that holds its own steps: unread steps never make it a deleted workflow.
            const ownStepsUnread = !set && !target;
            return {
                automationId: attachment.automationId,
                triggerId: attachment.triggerId,
                // The row says Off in its own state place (`off`), so the sentence never repeats it ("Off · Off").
                title: formatTriggerSetSummary([summary], OFF_SAID_BY_ROW),
                glyph: resolveTriggerEventGroup(attachment.summary).glyph,
                subtitle: legacy ? `${legacy.title}\n${legacy.qualifier}`
                    : ownStepsUnread ? t('workflows.triggers.then.runWorkflow')
                    : describeTriggerTarget(target, params.resolveWorkflowTitle),
                ...(!legacy && (ownStepsUnread ? params.setsPending
                    : target?.kind === 'workflow' && params.isWorkflowTitlePending?.(target.ref)) ? { subtitlePending: true as const } : {}),
                off: set?.turnOffPending !== true && !attachment.enabled,
                ...(set?.turnOffPending ? { turnOffPending: true as const } : {}),
                ...(set && isWorkflowTriggerSourceGone(set) ? { sourceGone: true as const } : {}),
                ...(legacy ? { legacy } : {}),
                attachment,
                relation: attachment.summary.kind === 'action' ? attachment.summary.phase
                    : attachment.summary.kind === 'schedule' ? 'schedule' : 'event',
                setUpBy: attachment.setUpBy,
                yours,
                readOnly: !yours || attachment.relation === 'context',
                ...(attachment.lastRun === undefined ? {} : { outcome: attachment.lastRun === null ? null
                    : { state: attachment.lastRun.state, atMs: Date.parse(attachment.lastRun.startedAt) } }),
            };
        });
    }
    return params.sets.flatMap((set) => {
        const triggers = set.triggers.length > 0 ? set.triggers : [null];
        return triggers.map((trigger) => {
        const legacy = describeLegacyTriggerSet(trigger ? { ...set, triggers: [trigger] } : set, params.resolveMachineTitle);
        const when = formatTriggerSetSummary(trigger ? [trigger] : [], OFF_SAID_BY_ROW);
        const then = legacy ? `${legacy.title}\n${legacy.qualifier}` : describeTriggerTarget(set.health === 'available' ? set.target : undefined, params.resolveWorkflowTitle);
        // A set with no event is run by hand: "Manual" says nothing that tells one such row from the next, so
        // what it runs leads and "Manual" is the quiet line (a legacy row keeps its own name).
        const leadsWithThen = trigger === null && !legacy;
        return {
            automationId: set.automationId,
            triggerId: trigger?.id ?? null,
            title: leadsWithThen ? then : when,
            glyph: trigger ? resolveTriggerEventGroup(trigger).glyph : 'play',
            subtitle: leadsWithThen ? when : then,
            off: set.turnOffPending !== true && (!set.enabled || trigger?.enabled === false),
            ...(set.turnOffPending ? { turnOffPending: true as const } : {}),
            ...(isWorkflowTriggerSourceGone(set) ? { sourceGone: true as const } : {}),
            ...(legacy ? { legacy } : {}),
        };
        });
    });
}

/**
 * "Also runs here" names what runs and opens its workflow, so one workflow is one row however many of its triggers
 * match here (U8-R2 SH1): each distinct "when" joins its line, it reads on while any trigger is on, and different
 * authors stay apart because the row says who set it up. Rows without a saved workflow group by their set.
 */
export function projectAlsoRunsHereRows(rows: readonly AccountTriggerRow[]): readonly AccountTriggerRow[] {
    const groups = new Map<string, AccountTriggerRow[]>();
    for (const row of rows) {
        const key = `${row.attachment?.workflowDefinitionId ?? `set:${row.automationId}`}\u0000${row.setUpBy?.accountId ?? ''}`;
        const group = groups.get(key);
        if (group) group.push(row);
        else groups.set(key, [row]);
    }
    if (groups.size === rows.length) return rows;
    return [...groups.values()].map((group) => {
        if (group.length === 1) return group[0]!;
        const lead = group.find(row => !row.off) ?? group[0]!;
        const title = joinHappierFacts(...new Set(group.map(row => row.title)));
        return { ...lead, title, off: group.every(row => row.off) };
    });
}

/** The Home's recipe-free schedule projects through the same marker as plugin Event observations. */
export function readAccountCloudDataViewSchedule(
    set: Pick<WorkflowTriggerSetV1, 'observationOnly' | 'triggers'>,
) {
    const [trigger] = set.triggers;
    return set.observationOnly && set.triggers.length === 1 && trigger?.kind === 'schedule' ? trigger : undefined;
}

/**
 * The `workflow.trigger.remove` request for Delete on an Account trigger row. A standalone Cloud
 * schedule or inline Workflow with just one trigger is removed as a whole. A saved Workflow keeps
 * its Manual set, and a managed Machine stop/delete rule keeps the record that Machine's Keep choice
 * reads. A row without a trigger is the set. One whose content no longer opens can't be turned off first, so its
 * question says that its Broker can't be told.
 */
export function accountTriggerRemoval(
    set: Pick<WorkflowTriggerSetV1, 'automationId' | 'target' | 'observationOnly' | 'triggers' | 'contentLost'>,
    triggerId: WorkflowTriggerSetV1['triggers'][number]['id'] | null,
): Readonly<{ automationId: WorkflowTriggerSetV1['automationId']; triggerId?: WorkflowTriggerSetV1['triggers'][number]['id']; mayStillStart?: true }> {
    if (set.contentLost) return { automationId: set.automationId, mayStillStart: true };
    const onlyTrigger = set.target?.kind === 'inline' && readManagedMachineTriggerAction(set.target) === null
        && set.triggers.length === 1 && set.triggers[0]?.id === triggerId;
    const cloudSchedule = readAccountCloudDataViewSchedule(set);
    return triggerId === null || onlyTrigger || cloudSchedule?.id === triggerId
        ? { automationId: set.automationId } : { automationId: set.automationId, triggerId };
}
