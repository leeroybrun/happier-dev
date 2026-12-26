import {
    AUTOMATION_SESSION_LIFECYCLE_EVENT_GROUPS_V1,
    AUTOMATION_SESSION_LIFECYCLE_ATTENTION_KINDS_V1,
    type AutomationSessionLifecycleAttentionKind,
    type AutomationSessionLifecycleEvent,
    type AutomationSessionLifecyclePolicy,
    type AutomationSessionLifecyclePolicySnapshot,
    type AutomationSessionLifecycleSubjectV1,
} from '@happier-dev/protocol/automations/automationSessionLifecycle';
import type { AutomationEventFilterV1 } from '@happier-dev/protocol/automations/automationEventFilterV1';
import type { AutomationRunLifecycleTrigger } from '@happier-dev/protocol/automations/automationRunLifecycle';
import { AutomationActionOutcomeV1Schema } from '@happier-dev/protocol/automations/automationActionIdentityV1';
import { readServiceCheckDefinitions, serviceCheckTitle } from '@/components/projects/deployments/serviceCheckPresentation';
import { DEPLOYMENT_RECEIPT_CHANGED_EVENT_REF_V1 } from '@happier-dev/protocol/deployments/deploymentReceiptEventsV1';
import { HEALTH_CHECK_EVENT_REFS_V1, HOME_MONITOR_EVENT_REFS_V1 } from '@happier-dev/protocol/deployments/healthCheckV1';
import { isFolderFileArrivedEventRefV1 } from '@happier-dev/protocol/plugins/events/machineServiceObservationV1';
import { DEPLOYMENT_DEPLOY_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import type { AutomationActionConsentTrigger, AutomationActionTrigger } from '@happier-dev/protocol/automations/automationActionTriggerV1';
import { findActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import type { AutomationPluginEventTrigger } from '@happier-dev/protocol/automations/automationTriggerProjectionV1';
import type { AutomationPluginEventDefinitionTrigger } from '@happier-dev/protocol/automations/automationTriggerDefinition';
import type { DaemonContributionRegistryProjectionAutomationEligibleEventV1 } from '@happier-dev/protocol/daemon/contributionRegistryProjection';

import { getPreferredLanguage, t } from '@/text';
import { readCachedDaemonMergedProjectionCacheEntry, type DaemonMergedProjectionInputs } from '@/agents/backendCatalog/loadDaemonMergedProjectionInputs';
import { readEligibleEventPresentation } from '@/components/automations/editor/pluginEventAutomationEventPresentation';
import { readCurrentAppShellPluginUiTranslationRuntime } from '@/components/appShell/plugins/committedPluginUiProjection';
import { arePluginContributionIdentitiesEqual } from '@/sync/domains/automations/pluginEventAutomationCurrentness';
import { createPluginLocalizedTextResolver, type PluginLocalizedTextResolver } from '@/sync/domains/plugins/ui/i18n';
import { formatWithCachedDateTimeFormatter } from '@/utils/datetime/cachedIntlFormatters';
import { HAPPIER_CLOCK_TIME_FORMAT } from '@happier-dev/plugin-ui/presentation';
import { joinList } from '@/utils/text/joinList';
import { resolveActionTitle } from '@/text/actionTitles';

import { lowerTriggerSentenceStart } from './lowerTriggerSentenceStart';
import { readOfflineTriggerEventName } from './readOfflineTriggerEventName';
import type { ScheduleHoldPresentation } from './scheduleHoldPresentation';
import { formatCalendarDate, formatClockTime, formatMonthName, formatOnceScheduleInstant, isExpiredOnceSchedule, parseCalendarSchedule, presentSpentOnceSchedule, type OnceScheduleSource } from './triggerSchedule';

function scheduledRunTimeUnits(nextRunAt: number, nowMs: number) {
    const next = new Date(nextRunAt);
    const now = new Date(nowMs);
    // Calendar days, rather than elapsed 24-hour periods, keep tomorrow truthful across DST.
    const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
    return { days: day(next) - day(now), minutes: Math.round((nextRunAt - nowMs) / MINUTE_MS) };
}

/**
 * Scheduler-owned occurrence time, shared by Automations and upcoming Work rows. A schedule held by an
 * earlier open run says why it waits (`presentScheduleHold`) instead of a time or "Pending".
 */
export function formatNextScheduledRun(nextRunAt: number | null, enabled = true, nowMs = Date.now(), hold?: ScheduleHoldPresentation | null): string {
    if (enabled && hold) return hold.text;
    if (nextRunAt === null || nextRunAt <= nowMs) {
        return t(enabled ? 'automations.list.nextRunPending' : 'automations.list.noNextRun');
    }
    return t('workflows.triggers.row.nextRun', { time: formatNextScheduledRunTime(nextRunAt, enabled, nowMs) });
}

/**
 * The same occurrence as a bare time ("in 3 h", "tomorrow"), for a trailing meta column whose
 * position already says "next": a due or unscheduled occurrence is the one word "Pending" (the
 * sentence form would crowd the title it qualifies), and a disabled one says it has none.
 */
export function formatNextScheduledRunTime(nextRunAt: number | null, enabled = true, nowMs = Date.now(), hold?: ScheduleHoldPresentation | null): string {
    if (enabled && hold) return hold.short;
    // A retained occurrence is not a future promise once it is due. Only the scheduler can
    // publish its successor; elapsed-age wording would describe a different fact (a past Run).
    if (nextRunAt === null || nextRunAt <= nowMs) {
        return t(enabled ? 'workflows.triggers.row.nextPending' : 'automations.list.noNextRun');
    }
    const { days, minutes } = scheduledRunTimeUnits(nextRunAt, nowMs);
    return days > 0
        ? t('workflows.triggers.row.nextDays', { count: days })
        : minutes < 60 ? t('workflows.triggers.row.nextMinutes', { count: Math.max(1, minutes) })
            : t('workflows.triggers.row.nextHours', { count: Math.round(minutes / 60) });
}

/** The occurrence label's actual calendar, rounded-minute/hour, or due boundary. */
export function readNextScheduledRunRefreshAtMs(nextRunAt: number | null, nowMs: number): number | null {
    if (nextRunAt === null || !Number.isFinite(nextRunAt) || !Number.isFinite(nowMs) || nextRunAt <= nowMs) return null;
    const { days, minutes } = scheduledRunTimeUnits(nextRunAt, nowMs);
    if (days > 0) {
        const now = new Date(nowMs);
        return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    }
    if (minutes <= 1) return nextRunAt;
    const nextMinutes = minutes < 60 ? minutes - 1 : Math.max(59, Math.round(minutes / 60) * 60 - 31);
    // Math.round retains the upper value at a half minute: the lower label starts one ms later.
    return nextRunAt - (nextMinutes + 0.5) * MINUTE_MS + 1;
}

/** A scheduler occurrence surrounded by the retained qualifier's static facts. */
export type ScheduledRunQualifierTime = Readonly<{ atMs: number; prefix?: string; suffix?: string }>;

export function formatScheduledRunQualifier(time: ScheduledRunQualifierTime, nowMs: number, enabled = true): string {
    return [time.prefix, formatNextScheduledRun(time.atMs, enabled, nowMs), time.suffix].filter(Boolean).join('\n');
}

/** A firing without accepted lifecycle evidence says only that it ran. */
export function formatTriggerLastOutcome(age: string, state?: string): string {
    return state === undefined ? t('workflows.triggers.row.ran', { age })
        : t('workflows.triggers.row.lastOutcome', { state, age });
}

/** Exact scheduler time for spoken labels, alongside the compact visible occurrence. */
export function formatNextScheduledRunAccessibilityLabel(nextRunAt: number | null, enabled = true, nowMs = Date.now(), hold?: ScheduleHoldPresentation | null): string {
    return (enabled && hold) || nextRunAt === null || nextRunAt <= nowMs ? formatNextScheduledRun(null, enabled, nowMs, hold)
        : t('workflows.triggers.row.nextRun', { time: formatWithCachedDateTimeFormatter(nextRunAt, getPreferredLanguage(),
            { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', ...HAPPIER_CLOCK_TIME_FORMAT,
                second: '2-digit', timeZoneName: 'short' }) });
}

/**
 * The one "when" summary of a trigger (FIN 04 §5.4, 07 S4): the chip, the Runs automatically row,
 * the column's Triggers rows and a session's trigger groups all read it from here, so the same
 * trigger reads the same everywhere ("Every day at 09:00", "When a turn ends").
 *
 * It accepts the list projection, the private detail and an editor draft alike: each carries the
 * kind and the fields this reads. A plugin event without a display label names its event.
 */
export type TriggerSummarySource =
    | Pick<AutomationActionTrigger, 'kind' | 'phase' | 'actionIds' | 'mode' | 'onFailure' | 'subject' | 'filter'>
    | AutomationActionConsentTrigger
    | Readonly<{
        kind: 'schedule';
        schedule: Readonly<{ kind: 'once'; scheduledAt: number }>
            | Readonly<{ kind: 'cron' | 'interval'; scheduleExpr: string | null; everyMs: number | null }>;
    }>
    | (Pick<AutomationPluginEventTrigger, 'kind' | 'eventRef'> & Readonly<{ displayLabel?: string; sourceConfig?: unknown }>
        & Partial<Pick<AutomationPluginEventTrigger, 'observation'>>
        & Partial<Pick<AutomationPluginEventDefinitionTrigger, 'observationTransport'>>)
    | Readonly<{ kind: 'prComment' | 'ciFailed'; pullRequest?: Readonly<{ repository: string; number: number }> }>
    | Readonly<{
        kind: 'sessionLifecycle';
        events: readonly AutomationSessionLifecycleEvent[];
        filter?: AutomationEventFilterV1;
        policy?: AutomationSessionLifecyclePolicy | AutomationSessionLifecyclePolicySnapshot;
    }>
    | Pick<AutomationRunLifecycleTrigger, 'kind' | 'condition'>;

const SESSION_ATTENTION_KIND_LABEL_KEYS = {
    any: 'sessionsList.filtersAttentionAny',
    decision: 'workflows.triggers.kind.attentionDecision',
    approval: 'workflows.triggers.kind.attentionApproval',
    blocked: 'workflows.triggers.kind.attentionBlocked',
} as const satisfies Readonly<Record<'any' | AutomationSessionLifecycleAttentionKind, string>>;

export function formatSessionAttentionKindLabel(kind: 'any' | AutomationSessionLifecycleAttentionKind): string {
    return t(SESSION_ATTENTION_KIND_LABEL_KEYS[kind]);
}

export const SESSION_ATTENTION_KIND_FILTER_POINTER = '/attentionKind';

export type SessionAttentionKindFilterSelection =
    | Readonly<{ kind: 'any' }>
    | Readonly<{ kind: 'kinds'; kinds: readonly AutomationSessionLifecycleAttentionKind[] }>
    | Readonly<{ kind: 'custom' }>;

/** Shortcut selection, not an evaluator: other attention expressions stay in the clause editor. */
export function readSessionAttentionKindFilter(
    filter: AutomationEventFilterV1 | undefined,
): SessionAttentionKindFilterSelection {
    const clauses = filter?.all.filter(candidate => candidate.field === SESSION_ATTENTION_KIND_FILTER_POINTER) ?? [];
    if (clauses.length === 0) return { kind: 'any' };
    if (clauses.length !== 1) return { kind: 'custom' };
    const clause = clauses[0]!;
    const values = clause.op === 'eq' ? [clause.value] : clause.op === 'in' ? clause.values : null;
    if (values === null) return { kind: 'custom' };
    const kinds = values.flatMap(value => {
        const kind = AUTOMATION_SESSION_LIFECYCLE_ATTENTION_KINDS_V1.find(candidate => candidate === value);
        return kind === undefined ? [] : [kind];
    });
    return kinds.length === values.length && kinds.length > 0 ? { kind: 'kinds', kinds } : { kind: 'custom' };
}

/** The one number each level trigger waits for. */
export const SESSION_LEVEL_FIELDS = { contextNearLimit: '/contextUsagePercent', costThresholdReached: '/costUsd' } as const;
export type SessionNumericThresholdField = (typeof SESSION_LEVEL_FIELDS)[keyof typeof SESSION_LEVEL_FIELDS];

export function readSessionNumericThresholdFilter(
    filter: AutomationEventFilterV1 | undefined,
    field: SessionNumericThresholdField,
): number | null {
    const clause = filter?.all.find(
        (candidate) => candidate.field === field && candidate.op === 'gte',
    );
    if (clause && clause.op === 'gte' && typeof clause.value === 'number' && Number.isFinite(clause.value)) {
        return clause.value;
    }
    return null;
}

export function formatSessionLevel(field: SessionNumericThresholdField, value: number): string {
    return field === '/costUsd' ? `$${value}` : `${value}%`;
}

const MINUTE_MS = 60_000;

const UTC_WEEKDAY_FORMAT_OPTIONS: Intl.DateTimeFormatOptions = Object.freeze({ weekday: 'long', timeZone: 'UTC' });
const FALLBACK_UTC_WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** The weekday's name in the person's language (cron day 0 is Sunday). */
export function weekdayName(day: number): string {
    // 2023-01-01 was a Sunday; formatting in UTC keeps the day stable in every time zone.
    const date = new Date(Date.UTC(2023, 0, 1 + day));
    const fallback = FALLBACK_UTC_WEEKDAY_NAMES[((day % 7) + 7) % 7]!;
    if (typeof Intl === 'undefined' || typeof Intl.DateTimeFormat !== 'function') {
        return fallback;
    }
    try {
        return formatWithCachedDateTimeFormatter(date, getPreferredLanguage(), UTC_WEEKDAY_FORMAT_OPTIONS);
    } catch {
        try {
            return formatWithCachedDateTimeFormatter(date, 'en', UTC_WEEKDAY_FORMAT_OPTIONS);
        } catch {
            return fallback;
        }
    }
}

/** The sentence a calendar cron reads as, or null when it can't be said and only its expression is true. */
export function formatCronSentence(expression: string): string | null {
    const calendar = parseCalendarSchedule(expression);
    if (calendar === null) return null;
    if (calendar.repeat === 'hourly') return t('workflows.triggers.summary.hourlyAt', { minute: String(calendar.minute).padStart(2, '0') });
    const time = joinList(calendar.times.map(formatClockTime));
    switch (calendar.repeat) {
        case 'daily':
            return t('workflows.triggers.summary.everyDayAt', { time });
        case 'weekly':
            return calendar.weekdays.join(',') === '1,2,3,4,5' ? t('workflows.triggers.summary.weekdaysAt', { time })
                : t('workflows.triggers.summary.weeklyAt', { day: joinList(calendar.weekdays.map(weekdayName)), time });
        case 'monthly':
            return t('workflows.triggers.summary.monthlyAt', { days: joinList(calendar.days.map(String)), count: calendar.days.length, time });
        case 'yearly':
            return calendar.months.length === 1 && calendar.days.length === 1
                ? t('workflows.triggers.summary.yearlyAt', { date: formatCalendarDate({ month: calendar.months[0]!, day: calendar.days[0]! }), time })
                : t('workflows.triggers.summary.monthDaysAt', { days: joinList(calendar.days.map(String)), count: calendar.days.length,
                    months: joinList(calendar.months.map(formatMonthName)), time });
    }
}

/** A cron reads as one sentence everywhere; only one that can't be said shows its expression (QA-RERUN-1113 F1). */
function formatCron(expression: string): string {
    return formatCronSentence(expression) ?? t('workflows.triggers.summary.cron', { expression: expression.trim() });
}

/** "Every hour", "Every 15 minutes": an interval schedule's one wording. */
export function formatTriggerInterval(everyMs: number): string {
    const minutes = Math.max(1, Math.round(everyMs / MINUTE_MS));
    return minutes % 60 === 0
        ? t('workflows.triggers.summary.everyHours', { count: minutes / 60 })
        : t('workflows.triggers.summary.everyMinutes', { count: minutes });
}

export type SessionLifecycleKind = keyof typeof AUTOMATION_SESSION_LIFECYCLE_EVENT_GROUPS_V1;

/**
 * The kind a session event reads as: turn-end events fire together as one "When a turn ends"; the
 * attention, start and archive events are their own kinds (07 S16).
 */
export function readSessionLifecycleKind(events: readonly AutomationSessionLifecycleEvent[]): SessionLifecycleKind {
    const groups = AUTOMATION_SESSION_LIFECYCLE_EVENT_GROUPS_V1;
    return (Object.keys(groups) as SessionLifecycleKind[]).find(kind =>
        events.length > 0 && events.every(event => (groups[kind] as readonly AutomationSessionLifecycleEvent[]).includes(event))) ?? 'turnEnds';
}

export type TriggerSummaryContext = Readonly<{
    /**
     * `clause`: a generated name needs the event clause, without the Action's execution-policy sentence.
     * `detail`: the authored selection next to a Sentence chip that already names the start.
     * `name`: what a When field calls the start ("Backup succeeded"), without the "When …" sentence around it.
     */
    form?: 'clause' | 'detail' | 'name';
    machineId?: string | null;
    serverId?: string | null;
    projection?: Pick<DaemonMergedProjectionInputs, 'automationEligibleEvents' | 'pluginUiProjection'> | null;
    localize?: PluginLocalizedTextResolver;
    /** A mounted Action catalog may supply its already-localized contributed titles. */
    actionTitle?: (actionId: string) => string | undefined;
    eventEnvironmentName?: string | null;
    /** Exact saved selection or firing evidence, with a readable source when the mount shows it. */
    sessionLifecycle?: Readonly<{ sourceName?: string | null }>;
    subjectTitle?: (subject: NonNullable<AutomationActionTrigger['subject']>) => string | undefined;
}>;

export type ActionTriggerSummaryFacts = Readonly<Pick<AutomationActionTrigger, 'phase' | 'mode' | 'onFailure'> & {
    actions: readonly Readonly<{ actionId: string; title: string }>[];
}>;

/** Authored Action policy and canonical catalog labels, without inventing matching or defaults. */
export function readActionTriggerSummaryFacts(
    trigger: Pick<AutomationActionTrigger, 'phase' | 'actionIds' | 'mode' | 'onFailure'>,
    context?: TriggerSummaryContext,
): ActionTriggerSummaryFacts {
    return { phase: trigger.phase,
        actions: trigger.actionIds.map(actionId => ({ actionId,
            title: context?.actionTitle?.(actionId) ?? resolveActionTitle(actionId, findActionSpec(actionId) ?? null) })),
        ...(trigger.mode === undefined ? {} : { mode: trigger.mode }),
        ...(trigger.onFailure === undefined ? {} : { onFailure: trigger.onFailure }),
    };
}

/**
 * What a wait-mode "before an Action" trigger makes this workflow's Result decide (05 S4 Result line), or `null`
 * when no such trigger is set: its run passing lets the Action go ahead, its failing refuses it with the reply, or
 * asks a person where the trigger lets one approve.
 */
export function formatTriggerResultDecides(triggers: readonly TriggerSummarySource[], context?: TriggerSummaryContext): string | null {
    const refused = new Set<string>();
    const asked = new Set<string>();
    for (const trigger of triggers) {
        if (trigger.kind !== 'action' || !('phase' in trigger) || trigger.phase !== 'before' || trigger.mode === 'notify') continue;
        const titles = trigger.onFailure === 'ask' ? asked : refused;
        for (const fact of readActionTriggerSummaryFacts(trigger, context).actions) titles.add(fact.title);
    }
    return [
        ...(refused.size === 0 ? [] : [t('workflows.triggers.card.decides', { action: joinList([...refused]) })]),
        ...(asked.size === 0 ? [] : [t('workflows.triggers.card.decidesAsk', { action: joinList([...asked]) })]),
    ].join(' ') || null;
}

/**
 * A declared Event's title as it reads after "When". An Event that watches a Connected Account is titled with that
 * service's name ("Slack conversation message") and reads as declared. An Event with no account behind it is
 * Happier's own plain sentence ("Task created", "Machine went offline"), so it is lowered.
 */
export function formatDeclaredEventSentenceTitle(
    entry: DaemonContributionRegistryProjectionAutomationEligibleEventV1,
    title: string,
): string {
    // The account is bound to the Event's source, or chosen when the Event is set up.
    const watchesAccount = (entry.event.automation.source.connectedAccountPurposeBindings?.length ?? 0) > 0
        || entry.setupAction.inputHints?.fields?.some((field) => field.connectedAccountOptions) === true;
    return watchesAccount ? title : lowerTriggerSentenceStart(title);
}

function readDeclaredEventTitle(
    trigger: Extract<TriggerSummarySource, { kind: 'pluginEvent' }>,
    context?: TriggerSummaryContext,
): Readonly<{ title: string; sentenceTitle: string }> | null {
    const observation = trigger.observation;
    const transport = trigger.observationTransport;
    const machineId = context?.machineId ?? (observation
        ? observation.kind === 'durablePush' ? observation.endpointMaterializationRef?.machineId : observation.watcher?.machineId
        : transport?.kind === 'durablePush' ? transport.endpointMaterializationRef.machineId : transport?.watcherMaterializationRef.machineId);
    const cached = context?.projection === undefined ? readCachedDaemonMergedProjectionCacheEntry({
        machineId, serverId: context?.serverId, sections: ['automationEligibleEvents'],
    }) : null;
    const projection = context?.projection ?? (cached && cached.kind !== 'unsupported' ? cached.inputs : null);
    const event = projection?.automationEligibleEvents?.find((entry) =>
        arePluginContributionIdentitiesEqual(entry.event.identity, trigger.eventRef));
    if (!event) return null;
    const pluginUiProjection = projection?.pluginUiProjection ?? null;
    const localize = context?.localize ?? createPluginLocalizedTextResolver({
        projection: pluginUiProjection, runtime: readCurrentAppShellPluginUiTranslationRuntime(pluginUiProjection),
    });
    const { title } = readEligibleEventPresentation(event, localize);
    return { title, sentenceTitle: formatDeclaredEventSentenceTitle(event, title) };
}

function readHealthEventSummary(event: Extract<TriggerSummarySource, { kind: 'pluginEvent' }>['eventRef']): string | undefined {
    const health = HEALTH_CHECK_EVENT_REFS_V1;
    if (event.pluginId === health.status.pluginId) {
        // A check the Home runs starts its Workflow on a failure only.
        if (event.localId === health.failed.localId || event.localId === HOME_MONITOR_EVENT_REFS_V1.monitor.localId) return t('workflows.triggers.summary.offlineHealthFailed');
        if (event.localId === health.recovered.localId) return t('workflows.triggers.summary.offlineHealthRecovered');
        if (event.localId === health.status.localId) return t('workflows.triggers.summary.offlineHealthStatus');
    }
}

function readBuiltInEventClause(event: Extract<TriggerSummarySource, { kind: 'pluginEvent' }>['eventRef']): string | undefined {
    const health = readHealthEventSummary(event);
    if (health) return health;
    if (arePluginContributionIdentitiesEqual(event, DEPLOYMENT_RECEIPT_CHANGED_EVENT_REF_V1)) {
        return t('workflows.triggers.summary.eventClause.deploymentChanged');
    }
    if (event.pluginId === HEALTH_CHECK_EVENT_REFS_V1.status.pluginId) {
        switch (event.localId) {
            case 'machine-online': return t('workflows.triggers.summary.eventClause.machineOnline');
            case 'machine-offline': return t('workflows.triggers.summary.eventClause.machineOffline');
            case 'backup-failed': return t('workflows.triggers.summary.eventClause.backupFailed');
            case 'backup-succeeded': return t('workflows.triggers.summary.eventClause.backupSucceeded');
        }
    }
    if (event.pluginId === 'happier.database' && event.localId === 'finding-observed') {
        return t('workflows.triggers.summary.eventClause.databaseFindingObserved');
    }
    if (isFolderFileArrivedEventRefV1(event)) return t('workflows.triggers.summary.eventClause.folderFileArrived');
}

/**
 * Where a session event is listened for, from the trigger's stored subject: the Source field's resting value and
 * the Sentence's scope chip ("When a turn ends in any session", "on this Machine") read this one owner.
 */
export function formatSessionLifecycleScope(subject: AutomationSessionLifecycleSubjectV1 | undefined): Readonly<{ word: 'in' | 'on'; title: string }> {
    if (subject === undefined) return { word: 'in', title: t('workflows.triggers.card.subjectKinds.session.any') };
    return { word: subject.kind === 'machine' ? 'on' : 'in', title: t(`workflows.triggers.card.subjectKinds.${subject.kind}.this`) };
}

export const DEPLOY_OUTCOME_FIELD = '/outcome';

export function isDeployFinishedTrigger(trigger: Pick<AutomationActionTrigger, 'phase' | 'actionIds'>): boolean {
    return trigger.phase === 'after' && trigger.actionIds.length === 1 && trigger.actionIds[0] === DEPLOYMENT_DEPLOY_ACTION_ID_V1;
}

/** The built-in scalar is shared by the outcome select and the trigger's sentence. */
export function readDeployOutcomeSelection(trigger: Pick<AutomationActionTrigger, 'filter'>) {
    const clauses = trigger.filter?.all.filter(clause => clause.field === DEPLOY_OUTCOME_FIELD) ?? [];
    if (clauses.length === 0) return 'any';
    if (clauses.length !== 1 || clauses[0]?.op !== 'eq') return 'custom';
    const outcome = AutomationActionOutcomeV1Schema.safeParse(clauses[0].value);
    return outcome.success ? outcome.data : 'custom';
}

export function formatActionTriggerClause(
    trigger: Pick<AutomationActionTrigger, 'phase' | 'actionIds'>,
    context?: TriggerSummaryContext,
): string {
    const facts = readActionTriggerSummaryFacts(trigger, context);
    if (facts.actions.length === 0) return t(facts.phase === 'before' ? 'workflows.triggers.card.actionBefore' : 'workflows.triggers.card.actionAfter');
    return t(facts.phase === 'before' ? 'workflows.triggers.link.beforeAction' : 'workflows.triggers.link.afterAction',
        { action: joinList(facts.actions.map(entry => entry.title)) });
}

export function formatTriggerSummary(trigger: TriggerSummarySource, context?: TriggerSummaryContext): string {
    switch (trigger.kind) {
        case 'action': {
            if (!('phase' in trigger)) return t('workflows.triggers.card.action');
            if (isDeployFinishedTrigger(trigger)) {
                const outcome = readDeployOutcomeSelection(trigger);
                if (context?.form === 'detail') {
                    const environment = trigger.subject?.kind === 'environment'
                        ? context?.subjectTitle?.(trigger.subject) ?? t('workflows.triggers.card.subjectKinds.environment.this') : null;
                    const selection = outcome === 'any' ? null : t(`workflows.triggers.card.deployOutcome.${outcome}`);
                    return [environment, selection].filter(Boolean).join(' · ') || t('workflows.page.inspector.options');
                }
                if (trigger.subject?.kind === 'environment') {
                    const environment = context?.subjectTitle?.(trigger.subject)
                        ?? t('workflows.triggers.card.subjectKinds.environment.this');
                    return t(`workflows.triggers.summary.deploy.${outcome}In`, { environment });
                }
                return t(`workflows.triggers.summary.deploy.${outcome}`);
            }
            // The trigger block's sentence (lab `actrig:v:before`): before waits or starts beside, after follows.
            const facts = readActionTriggerSummaryFacts(trigger, context);
            if (facts.actions.length === 0) return t(facts.phase === 'before' ? 'workflows.triggers.card.actionBefore' : 'workflows.triggers.card.actionAfter');
            const action = joinList(facts.actions.map(entry => entry.title));
            if (context?.form === 'clause') return formatActionTriggerClause(trigger, context);
            if (facts.phase === 'after') return t('workflows.triggers.card.actionSentence.after', { action });
            return t(facts.mode === 'notify' ? 'workflows.triggers.card.actionSentence.beforeNotify' : 'workflows.triggers.card.actionSentence.beforeWait', { action });
        }
        case 'schedule':
            // The instant in the viewer's clock, as event times and Every day read: the year only when it isn't this
            // year, and no zone (every time on screen is the viewer's own).
            if (trigger.schedule.kind === 'once') return t('workflows.triggers.once.at', {
                time: formatOnceScheduleInstant(trigger.schedule.scheduledAt),
            });
            return trigger.schedule.kind === 'cron' && trigger.schedule.scheduleExpr !== null
                ? formatCron(trigger.schedule.scheduleExpr)
                : trigger.schedule.everyMs !== null
                    ? formatTriggerInterval(trigger.schedule.everyMs)
                    : t('workflows.triggers.summary.schedule');
        case 'pluginEvent': {
            const label = trigger.displayLabel?.trim();
            const health = readHealthEventSummary(trigger.eventRef);
            const clause = context?.form === 'name' ? health : readBuiltInEventClause(trigger.eventRef);
            const declared = clause ? null : readDeclaredEventTitle(trigger, context);
            // Older plugin triggers can carry a whole title in displayLabel. Keep it when the
            // declaration is unavailable and we have no localized title for this event.
            if (context?.form !== 'detail' && !clause && !declared && label) return label;
            const title = declared?.title ?? readOfflineTriggerEventName(trigger.eventRef);
            const event = clause ?? (title === null ? t('workflows.triggers.kind.pluginEvent')
                : context?.form === 'name' ? title
                    : t('workflows.triggers.summary.event', { event: title, sentenceEvent: declared?.sentenceTitle ?? lowerTriggerSentenceStart(title) }));
            const check = health && trigger.sourceConfig !== undefined
                ? readServiceCheckDefinitions({ sourceConfig: trigger.sourceConfig })?.[0] : undefined;
            const environmentName = context?.eventEnvironmentName;
            const environmentNames = environmentName && check?.titleTarget?.kind === 'environment'
                ? new Map([[check.titleTarget.id, environmentName]]) : undefined;
            const subject = label && (!health || label !== 'Saved health checks') && label !== title && label !== event
                ? label : check ? serviceCheckTitle(check, environmentNames).title : environmentName;
            if (context?.form === 'detail') return subject ?? t('workflows.page.inspector.options');
            return subject ? [event, subject].join(' · ') : event;
        }
        case 'sessionLifecycle': {
            const { policy } = trigger;
            const attention = trigger.events.includes('userActionRequired')
                ? readSessionAttentionKindFilter(trigger.filter) : null;
            const attentionLabel = attention?.kind === 'kinds'
                ? attention.kinds.map(kind => formatSessionAttentionKindLabel(kind)).join(` ${t('common.or')} `)
                : attention?.kind === 'custom' ? t('settingsPlugins.eventAutomationComposer.addFilterClause') : null;
            if (!context?.sessionLifecycle || !policy) {
                const kind = readSessionLifecycleKind(trigger.events);
                const base = t(`workflows.triggers.kind.${kind}`);
                const levelField = kind === 'contextNearLimit' || kind === 'costThresholdReached' ? SESSION_LEVEL_FIELDS[kind] : null;
                const level = levelField ? readSessionNumericThresholdFilter(trigger.filter, levelField) : null;
                // A trigger for one chosen turn never starts again; without this the row reads like "every turn".
                const onlyTurn = policy?.kind === 'currentTurn' && context?.form === undefined
                    ? t('automations.pluralEditor.lifecyclePolicy.currentTurn') : null;
                const detail = levelField && level !== null ? formatSessionLevel(levelField, level) : attentionLabel ?? onlyTurn;
                return detail ? `${base} · ${detail}` : base;
            }
            const events = trigger.events.map(event => event === 'parentTurnStarted'
                ? t('workflows.triggers.kind.turnStarts') : t(`automations.pluralEditor.lifecycleEvent.${event}`));
            const label = t(`automations.pluralEditor.lifecyclePolicy.${policy.kind}`);
            const { sourceName } = context.sessionLifecycle;
            return [
                ...events,
                ...(attentionLabel ? [attentionLabel] : []),
                label,
                ...(policy.kind === 'nextMatches' ? [policy.count] : []),
                ...(sourceName !== undefined ? [sourceName?.trim() || t('automations.detail.trigger.sourceSession')] : []),
            ].join(' · ');
        }
        case 'runLifecycle':
            return t(trigger.condition === 'terminal'
                ? 'workflows.triggers.kind.runEnds' : 'workflows.triggers.kind.runNeedsYou');
        case 'prComment':
        case 'ciFailed':
            return t(`workflows.triggers.kind.${trigger.kind}`)
                + (trigger.pullRequest ? ` · ${trigger.pullRequest.repository} #${trigger.pullRequest.number}` : '');
    }
}

function withTriggerState(when: string, enabled: boolean | undefined): string {
    return enabled === false ? [t('workflows.triggers.row.off'), when].join(' · ') : when;
}

/**
 * When a workflow runs, as one clause the "When it runs" card and the page's summary line both read:
 * "When you press Run now" with no trigger, else every trigger's sentence joined ("When a turn ends and
 * Every weekday at 09:00"). Run now always works too, so it is said only when nothing else starts it.
 */
export function formatTriggerSetSentence(triggers: readonly (TriggerSummarySource & Readonly<{ enabled?: boolean }>)[], context?: TriggerSummaryContext): string {
    if (triggers.length === 0) return t('workflows.triggers.card.manualSentence');
    // Triggers that read the same are said once: the sentence names each way the workflow starts, not each row.
    const clauses = new Map(triggers.map(trigger => {
        const when = formatTriggerSummary(trigger, context);
        // The clause embedded in an authored name describes the trigger independently of its current state.
        return [context?.form === 'clause' ? when : withTriggerState(when, trigger.enabled), trigger] as const;
    }));
    // An Event known only by its stored label reads as that label was written.
    return joinList([...clauses].map(([clause, trigger], index) => index === 0
        || (trigger.kind === 'pluginEvent' && clause === trigger.displayLabel?.trim()) ? clause : lowerTriggerSentenceStart(clause)));
}

/**
 * A trigger set in one string: "Manual" with none, the one summary, or "{first} · {n} more". The
 * header chip and the settings-pane section use this same string for the same draft (04 §9.1).
 */
export function formatTriggerSetSummary(
    triggers: readonly (TriggerSummarySource & OnceScheduleSource & Readonly<{ enabled?: boolean }>)[],
    /** The row says Off in its own state place (a workflow table's State cell, a row's state word), so the sentence doesn't. */
    options?: Readonly<{ offSaidElsewhere?: boolean; form?: TriggerSummaryContext['form'] }>,
): string {
    const first = triggers[0];
    if (first === undefined) return t('workflows.triggers.summary.manual');
    const more = triggers.length - 1;
    const spent = presentSpentOnceSchedule(first);
    if (spent !== null) return more === 0 ? spent.line : t('workflows.triggers.summary.more', { first: spent.line, count: more });
    // A trigger that won't fire says so first, as its row does ("Off · Every day at 2:00 AM"); a spent
    // one-time schedule says how it ended ("Ran once on …"), a pending one keeps its due time.
    // A collection row never shows a raw expression: a cron that can't be said reads "On a schedule" there.
    const when = first.kind === 'schedule' && first.schedule?.kind === 'cron'
        && formatCronSentence(first.schedule.scheduleExpr ?? '') === null
        ? t('workflows.triggers.summary.schedule')
        : formatTriggerSummary(first, first.kind === 'action' && 'phase' in first && first.phase === 'before'
            ? { ...options, form: 'clause' } : options);
    const summary = first.enabled !== false && isExpiredOnceSchedule(first) ? `${when} · ${t('workflows.triggers.once.noMoreOccurrences')}`
        : options?.offSaidElsewhere ? when : withTriggerState(when, first.enabled);
    return more === 0 ? summary : t('workflows.triggers.summary.more', { first: summary, count: more });
}
