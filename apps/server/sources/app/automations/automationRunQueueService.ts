import { AutomationTriggerIdSchema } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { deriveAutomationOccurrenceKeyV1 } from '@happier-dev/protocol/automations/automationOccurrenceV1';
import { AccountArmedWorkflowGrantV1Schema, AutomationCloudGscTargetSchema, type AutomationDefinitionDetail } from '@happier-dev/protocol/automations/automationApiV3';
import { MACHINE_RESTRICTED_TRIGGER_REASON_V1 } from '@happier-dev/protocol/automations/automationTriggerDispositionV1';
import type { Prisma } from '@prisma/client';

import {
    decodeScheduleTriggerPolicyEnvelopeV1,
    resolveWorkflowOverlapAdmissionV1,
} from "@/app/workflows/workflowPreflightAndDedupe";
import { resolveReadableWorkflowRunIdsInTx } from "@/app/workflows/workflowRunAccess";
import { hasKeptScheduleSignIn } from "@/app/auth/accountSignIns";
import { resolveEffectiveMachineAccessClassesInTx, resolveMachineAdmissionsInTx } from "@/app/machines/machineAccess";
import { db } from "@/storage/db";
import type { Tx } from "@/storage/inTx";
import { jsonPathEquals } from "@/storage/jsonPathFilter";
import type { ReadyAccountEncryptionTransitionFence } from "@/app/encryption/accountEncryptionTransition";
import { afterTx } from "@/storage/inTx";
import { portableQueryChunks } from "@/storage/portableQueryChunks";
import { prismaRuntime } from "@/storage/prisma";

import {
    admitAutomationRunsTx,
    type AutomationRunAdmissionRequest,
    toPreloadedAdmissionTrigger,
} from "./automationRunAdmissionService";
import { readActiveAutomationRunsByTriggerId } from "./automationActiveRuns";
import { publishSpentScheduleAssignmentChangesInTx } from "./automationAssignmentService";
import { computeNextDueAtForAutomation, isCanonicalScheduleKind } from "./automationSchedulingService";
import type { AutomationListItem, AutomationRunItem, AutomationScheduleKind } from "./automationTypes";
import { AUTOMATION_RUN_RELEASED_STATES, isReleasedAutomationRunState, isTerminalAutomationRunState } from "./automationTypes";
import { emitAutomationScheduleWake } from "./automationScheduleWake";
import type { AutomationPresetPoolSelection } from './automationPresetPoolSelection';
import { catchUpAutomationRunLifecycleSourcesTx, type WorkflowLifecyclePoolSelections } from "./automationRunLifecycleAdmission";
import {
    markSharedWorkflowTriggerSummariesChangedInTx,
    markSharedWorkflowTriggerSummaryChangedInTx,
} from "./automationSharedWorkflowSummaries";

function hasOneOpenScheduleOccurrence(scopeSessionId: string | null): boolean {
    return scopeSessionId === null;
}

const isEnabledSchedule = (trigger: AutomationListItem["triggers"][number]) =>
    trigger.kind === "schedule" && trigger.enabled && trigger.deletedAt === null;

function openScheduleOccurrencesWhere(triggerId: Prisma.AutomationRunWhereInput["triggerId"]) {
    return { triggerId, causeTriggerKind: "schedule",
        state: { notIn: [...AUTOMATION_RUN_RELEASED_STATES] } } satisfies Prisma.AutomationRunWhereInput;
}

type ComputerHoldReason = Exclude<NonNullable<AutomationDefinitionDetail["scheduleHolds"]>[number]["reason"], "open_occurrence">;
/** With several computers the schedule says the reason that leads on soonest. */
const COMPUTER_HOLD_REASONS = ["sign_in_ended", "machine_restricted", "signed_out", "machine_access_ended"] as const satisfies readonly ComputerHoldReason[];

/**
 * Why none of its computers can start a schedule: the same Machine access the queue checks, and on another person's computer
 * the sign-in the schedule was saved with.
 */
export async function readScheduleComputerHolds(
    reader: Tx,
    accountId: string,
    automations: readonly Pick<AutomationListItem, "id" | "enabled" | "updatedAt" | "triggers" | "assignments">[],
): Promise<Map<string, ComputerHoldReason>> {
    const holds = new Map<string, ComputerHoldReason>();
    const scheduled = automations.flatMap(automation => {
        const triggers = automation.triggers.filter(isEnabledSchedule);
        const machineIds = automation.assignments.filter(assignment => assignment.enabled).map(assignment => assignment.machineId);
        return automation.enabled && triggers.length > 0 && machineIds.length > 0 ? [{ automation, triggers, machineIds }] : [];
    });
    if (scheduled.length === 0) return holds;
    const admissions = await resolveMachineAdmissionsInTx(reader, { actorAccountId: accountId, purpose: "workflow", requesterStart: { kind: "kept_workflow" },
        machineIds: [...new Set(scheduled.flatMap(({ machineIds }) => machineIds))] });
    const elsewhere = [...admissions].flatMap(([machineId, admission]) =>
        (admission.kind === "denied" ? admission.code === "access_denied" : admission.custodianAccountId !== accountId) ? [machineId] : []);
    if (elsewhere.length === 0) return holds;
    const accessClasses = await resolveEffectiveMachineAccessClassesInTx(reader, elsewhere, accountId);
    const signedStarts = new Map((await reader.automation.findMany({ where: { id: { in: scheduled.map(({ automation }) => automation.id) },
        armedWorkflowGrant: { not: prismaRuntime.DbNull } }, select: { id: true, armedWorkflowGrant: true } })).map(row => [row.id, row.armedWorkflowGrant]));
    const readHold = async ({ automation, triggers }: typeof scheduled[number], machineId: string): Promise<ComputerHoldReason | null> => {
        const admission = admissions.get(machineId);
        const denied = admission?.kind === "denied" && admission.code === "access_denied";
        if (!denied && (admission?.kind !== "admitted" || await hasKeptScheduleSignIn(reader, { accountId, machineId,
            custodianAccountId: admission.custodianAccountId,
            schedule: { updatedAt: automation.updatedAt, armedWorkflowGrant: signedStarts.get(automation.id) ?? null } }))) return null;
        const accessClass = accessClasses.get(machineId);
        if (accessClass === "restricted") return "machine_restricted";
        if (denied || accessClass === undefined) return "machine_access_ended";
        return await reader.automationTriggerDisposition.findFirst({ where: { triggerId: { in: triggers.map(trigger => trigger.id) },
            sourceMachineId: machineId, reasonCode: MACHINE_RESTRICTED_TRIGGER_REASON_V1, observedAt: { gte: automation.updatedAt } },
            select: { id: true } }) ? "sign_in_ended" : "signed_out";
    };
    for (const entry of scheduled) {
        const reasons: (ComputerHoldReason | null)[] = [];
        for (const machineId of entry.machineIds) reasons.push(await readHold(entry, machineId));
        const reason = reasons.includes(null) ? undefined : COMPUTER_HOLD_REASONS.find(item => reasons.includes(item));
        if (reason) holds.set(entry.automation.id, reason);
    }
    return holds;
}

/** Project the same incumbent and the same computers the queue checks, including after a cadence edit. */
export async function loadAutomationScheduleHolds(
    accountId: string,
    automations: readonly Pick<AutomationListItem, "id" | "enabled" | "updatedAt" | "scopeSessionId" | "triggers" | "assignments">[],
): Promise<Map<string, NonNullable<AutomationDefinitionDetail["scheduleHolds"]>>> {
    const byAutomation = new Map<string, NonNullable<AutomationDefinitionDetail["scheduleHolds"]>>();
    const computerHolds = await readScheduleComputerHolds(db, accountId, automations);
    for (const automation of automations) {
        const reason = computerHolds.get(automation.id);
        if (reason) byAutomation.set(automation.id, automation.triggers.filter(isEnabledSchedule).map(trigger => ({
            triggerId: AutomationTriggerIdSchema.parse(trigger.id), reason })));
    }
    const candidates = new Map<string, string>();
    for (const automation of automations) {
        if (byAutomation.has(automation.id) || !automation.enabled || !hasOneOpenScheduleOccurrence(automation.scopeSessionId)) continue;
        for (const trigger of automation.triggers) {
            if (trigger.kind === "schedule" && trigger.enabled && trigger.deletedAt === null
                && (trigger.scheduleKind === "cron" || trigger.scheduleKind === "interval") && trigger.nextRunAt !== null) {
                candidates.set(trigger.id, automation.id);
            }
        }
    }
    const runs = (await Promise.all(portableQueryChunks({
        values: [...candidates.keys()], bindingsPerValue: 1, fixedBindings: 1 + AUTOMATION_RUN_RELEASED_STATES.length,
    }).map(triggerIds => db.automationRun.findMany({
        where: openScheduleOccurrencesWhere({ in: [...triggerIds] }),
        select: { id: true, automationId: true, triggerId: true, accountId: true, state: true,
            sourceArtifactId: true, visibleTeamId: true, workflowCustodyState: true },
    })))).flat().filter(run => run.triggerId !== null && candidates.get(run.triggerId) === run.automationId);
    const readable = await resolveReadableWorkflowRunIdsInTx(db, accountId, runs);
    for (const run of runs) {
        if (run.automationId === null || run.triggerId === null) continue;
        const holds = byAutomation.get(run.automationId) ?? [];
        holds.push({ triggerId: AutomationTriggerIdSchema.parse(run.triggerId), reason: "open_occurrence",
            ...(readable.has(run.id) ? { runId: run.id, runState: run.state } : {}) });
        byAutomation.set(run.automationId, holds);
    }
    return byAutomation;
}

export function resolveScheduledRunDueAt(params: Readonly<{
    now: Date;
    scheduleKind: AutomationScheduleKind;
    everyMs: number | null;
    scheduleExpr: string | null;
    timezone: string | null;
    nextRunAt: Date | null;
    scheduledAt?: Date | null;
    intervalAnchor?: Date;
}>): Date | null {
    return computeNextDueAtForAutomation(params);
}

/**
 * Initializes missing schedule cursors without admitting future work. Recipe
 * and assignment bytes remain mutable until the cursor is actually due.
 */
export async function ensureAutomationScheduleCursorsTx(params: Readonly<{
    tx: Tx;
    automationId: string;
    now: Date;
    presetPoolSelections?: WorkflowLifecyclePoolSelections;
}>): Promise<void> {
    await catchUpAutomationRunLifecycleSourcesTx(params.tx, params.automationId, params.presetPoolSelections);
    const automation = await params.tx.automation.findUnique({
        where: { id: params.automationId },
        select: {
            id: true, accountId: true, enabled: true, deletedAt: true,
            triggers: {
                where: { kind: "schedule", enabled: true, deletedAt: null },
                select: {
                    id: true, revision: true, scheduleKind: true, scheduleExpr: true,
                    everyMs: true, timezone: true, nextRunAt: true, scheduledAt: true, remainingOccurrences: true,
                },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            },
        },
    });
    if (!automation || !automation.enabled || automation.deletedAt !== null) return;
    const triggersByDueAt = new Map<number, { dueAt: Date; triggers: Array<Readonly<{ id: string; revision: number }>> }>();
    for (const trigger of automation.triggers) {
        if (!isCanonicalScheduleKind(trigger.scheduleKind) || trigger.nextRunAt !== null) continue;
        if (trigger.scheduleKind === "once" && trigger.remainingOccurrences !== 1) continue;
        // Property narrowing does not survive an object spread, so the live
        // schedule kind is passed explicitly instead of `...trigger`.
        const dueAt = resolveScheduledRunDueAt({
            now: params.now,
            scheduleKind: trigger.scheduleKind,
            everyMs: trigger.everyMs,
            scheduleExpr: trigger.scheduleExpr,
            timezone: trigger.timezone,
            nextRunAt: trigger.nextRunAt,
            scheduledAt: trigger.scheduledAt,
        });
        // A one-time instant that passed without an armed cursor is unavailable for new admission.
        if (!dueAt || (trigger.scheduleKind === "once" && dueAt <= params.now)) continue;
        const dueKey = dueAt.getTime();
        const group = triggersByDueAt.get(dueKey);
        if (group) group.triggers.push({ id: trigger.id, revision: trigger.revision });
        else triggersByDueAt.set(dueKey, { dueAt, triggers: [{ id: trigger.id, revision: trigger.revision }] });
    }
    let changed = false;
    for (const group of triggersByDueAt.values()) {
        if (group.triggers.length === 1) {
            const trigger = group.triggers[0]!;
            const updated = await params.tx.automationTrigger.updateMany({
                where: {
                    id: trigger.id,
                    automationId: automation.id,
                    revision: trigger.revision,
                    enabled: true,
                    deletedAt: null,
                    nextRunAt: null,
                },
                data: { nextRunAt: group.dueAt },
            });
            changed ||= updated.count === 1;
        } else {
            for (const chunk of portableQueryChunks({ values: group.triggers, bindingsPerValue: 2, fixedBindings: 5 })) {
                const updated = await params.tx.automationTrigger.updateMany({
                    where: {
                        automationId: automation.id,
                        enabled: true,
                        deletedAt: null,
                        nextRunAt: null,
                        OR: chunk.map((trigger) => ({ id: trigger.id, revision: trigger.revision })),
                    },
                    data: { nextRunAt: group.dueAt },
                });
                changed ||= updated.count > 0;
            }
        }
    }
    if (changed) afterTx(params.tx, emitAutomationScheduleWake);
}

export type DueAutomationScheduleTriggerCandidate = Readonly<{
    triggerId: string;
    expectedRevision: number;
    expectedNextRunAt: Date;
}>;

/**
 * Admits one exact due cursor through the canonical batch schedule-trigger
 * admission owner.
 */
export async function admitDueAutomationScheduleTriggerTx(params: Readonly<{
    tx: Tx;
    triggerId: string;
    expectedRevision: number;
    expectedNextRunAt: Date;
    now: Date;
}>): Promise<Readonly<{ kind: "admitted" | "rejoined"; run: AutomationRunItem }> | null> {
    const [result] = await admitDueAutomationScheduleTriggersTx({
        tx: params.tx,
        candidates: [{
            triggerId: params.triggerId,
            expectedRevision: params.expectedRevision,
            expectedNextRunAt: params.expectedNextRunAt,
        }],
        now: params.now,
    });
    return result ?? null;
}

/**
 * Admits a same-Account batch of due schedule triggers through the sole Run
 * admission owner while preserving each trigger's exact firing identity,
 * open-Run suppression, per-candidate ineligibility isolation, and cursor CAS.
 * It sends no schedule wake: the pass that admits also arms the next deadline.
 */
export async function admitDueAutomationScheduleTriggersTx(params: Readonly<{
    tx: Tx;
    accountId?: string;
    accountFence?: ReadyAccountEncryptionTransitionFence;
    candidates: readonly DueAutomationScheduleTriggerCandidate[];
    now: Date;
    presetPoolSelections?: ReadonlyMap<string, AutomationPresetPoolSelection>;
    shouldStop?: () => boolean;
}>): Promise<readonly Readonly<{ kind: "admitted" | "rejoined"; run: AutomationRunItem }>[]> {
    if (params.candidates.length === 0) return [];

    const triggerRows = [];
    for (const ids of portableQueryChunks({
        values: [...new Set(params.candidates.map((candidate) => candidate.triggerId))],
        bindingsPerValue: 1,
        fixedBindings: 5,
    })) {
        triggerRows.push(...await params.tx.automationTrigger.findMany({
            where: {
                id: { in: [...ids] },
                kind: "schedule",
                enabled: true,
                deletedAt: null,
                automation: {
                    ...(params.accountId !== undefined ? { accountId: params.accountId } : {}),
                    enabled: true,
                    deletedAt: null,
                },
            },
            select: {
                id: true, automationId: true, revision: true, scheduleKind: true,
                scheduleExpr: true, everyMs: true, timezone: true, nextRunAt: true,
                schedulePolicyEnvelope: true,
                automation: { select: { accountId: true, scopeSessionId: true } },
            },
        }));
    }
    const triggerById = new Map(triggerRows.map((row) => [row.id, row] as const));

    type TriggerRow = (typeof triggerRows)[number];
    const onceTriggersToTombstone: Array<TriggerRow & Readonly<{ nextRunAt: Date }>> = [];
    const recurringTriggersToAdvance: Array<TriggerRow & Readonly<{
        scheduleKind: Exclude<AutomationScheduleKind, "once">;
        nextRunAt: Date;
        run: AutomationRunItem;
    }>> = [];
    const queueTriggerCursorAdvance = (trigger: TriggerRow, run: AutomationRunItem): void => {
        if (trigger.nextRunAt === null || !isCanonicalScheduleKind(trigger.scheduleKind)) return;
        if (trigger.scheduleKind === "once") {
            onceTriggersToTombstone.push({ ...trigger, nextRunAt: trigger.nextRunAt });
        } else {
            recurringTriggersToAdvance.push({
                ...trigger,
                scheduleKind: trigger.scheduleKind,
                nextRunAt: trigger.nextRunAt,
                run,
            });
        }
    };

    const matched = params.candidates.flatMap((candidate) => {
        const trigger = triggerById.get(candidate.triggerId);
        if (
            !trigger
            || trigger.revision !== candidate.expectedRevision
            || trigger.scheduleKind === null
            || trigger.nextRunAt === null
            || trigger.nextRunAt.getTime() !== candidate.expectedNextRunAt.getTime()
        ) {
            return [];
        }
        const { overlapPolicy } = decodeScheduleTriggerPolicyEnvelopeV1(trigger.schedulePolicyEnvelope);
        if (trigger.schedulePolicyEnvelope != null && overlapPolicy === undefined) return [];
        const triggerId = AutomationTriggerIdSchema.parse(trigger.id);
        const scheduledFor = trigger.nextRunAt.getTime();
        const occurrenceKey = deriveAutomationOccurrenceKeyV1({
            triggerId,
            evidence: { v: 1, kind: "schedule", scheduledFor },
        });
        const oneOpen = hasOneOpenScheduleOccurrence(trigger.automation.scopeSessionId);
        return [{
            trigger,
            triggerId,
            scheduledFor,
            occurrenceKey,
            oneOpen,
            overlapPolicy,
        }];
    });

    const admitted: Array<Readonly<{ kind: "admitted" | "rejoined"; run: AutomationRunItem }>> = [];
    if (matched.length > 0) {
        const accountId = params.accountId ?? matched[0]!.trigger.automation.accountId;

        const overlapCheckTriggerIds = [...new Set(matched.flatMap((item) => (
            item.oneOpen || item.overlapPolicy !== undefined ? [item.trigger.id] : []
        )))];
        const openRunsByTriggerId = await readActiveAutomationRunsByTriggerId(
            params.tx, overlapCheckTriggerIds, "schedule",
        );

        const eligible = matched.flatMap<(typeof matched)[number] & {
            terminalSkippedReason?: "overlap_coalesced";
            queuedRunDisposition?: AutomationRunAdmissionRequest['queuedRunDisposition'];
        }>((item) => {
            const activeRuns = (openRunsByTriggerId.get(item.trigger.id) ?? []).filter(
                (run) => run.automationId === item.trigger.automationId && run.occurrenceKey !== item.occurrenceKey,
            );
            const overlap = resolveWorkflowOverlapAdmissionV1({
                triggerKind: "schedule",
                scopeSessionId: item.trigger.automation.scopeSessionId,
                overlapPolicy: item.overlapPolicy,
                activeRuns,
            });
            if (overlap.action === "admit" || (!item.oneOpen && overlap.coalescedFollowUp)) {
                return [{ ...item, queuedRunDisposition: overlap.queuedRunDisposition }];
            }
            // Explicit overlapPolicy records a canonical terminal skipped Run and advances
            // nextRunAt; legacy schedules without overlapPolicy keep one-open suppression.
            if (item.overlapPolicy !== undefined) {
                return [{ ...item, queuedRunDisposition: overlap.queuedRunDisposition, terminalSkippedReason: "overlap_coalesced" }];
            }
            return [];
        });

        if (eligible.length > 0) {
            const admissions: AutomationRunAdmissionRequest[] = eligible.map((item) => ({
                automationId: item.trigger.automationId,
                now: params.now,
                queuedRunDisposition: item.queuedRunDisposition,
                cause: {
                    kind: "trigger",
                    triggerId: item.triggerId,
                    triggerRevision: item.trigger.revision,
                    triggerKind: "schedule",
                    occurrenceKey: item.occurrenceKey,
                    occurredAt: item.scheduledFor,
                    evidence: { scheduledFor: item.scheduledFor },
                },
                ...(item.terminalSkippedReason ? { terminalSkippedReason: item.terminalSkippedReason } : {}),
            }));
            const preloadedTriggers = new Map(eligible.map(({ trigger }) => [
                trigger.id, toPreloadedAdmissionTrigger({ ...trigger, enabled: true, kind: "schedule" }),
            ] as const));
            const results = await admitAutomationRunsTx({
                tx: params.tx,
                accountId,
                admissions,
                ...(params.accountFence ? { accountFence: params.accountFence } : {}),
                ...(params.presetPoolSelections ? { presetPoolSelections: params.presetPoolSelections } : {}),
                preloadedTriggers,
                ...(params.shouldStop ? { shouldStop: params.shouldStop } : {}),
            });

            for (let index = 0; index < eligible.length; index += 1) {
                const result = results[index];
                if (!result || result.kind === "ineligible") continue;
                const item = eligible[index]!;
                // A manual Run can rejoin this schedule only through the same Broker occurrence id.
                if (result.kind === 'rejoined' && result.run.causeKind === 'manual') {
                    queueTriggerCursorAdvance(item.trigger, result.run);
                } else if (
                    item.trigger.scheduleKind === "once"
                    || !item.oneOpen
                    || item.overlapPolicy !== undefined
                    || isReleasedAutomationRunState(result.run.state)
                ) {
                    if (
                        result.run.triggerId !== null
                        && result.run.causeTriggerKind === "schedule"
                        && result.run.causeTriggerRevision !== null
                        && result.run.causeScheduledFor !== null
                    ) {
                        const trigger = item.trigger;
                        if (
                            result.run.triggerId === trigger.id
                            && result.run.causeTriggerRevision === trigger.revision
                            && trigger.nextRunAt !== null
                            && result.run.causeScheduledFor.getTime() === trigger.nextRunAt.getTime()
                        ) {
                            queueTriggerCursorAdvance(trigger, result.run);
                        }
                    }
                }
                admitted.push({ kind: result.kind, run: result.run });
            }
        }
    }
    const advancedAutomationIds: string[] = [];
    const spentScheduleAutomationIds = new Set<string>();
    if (onceTriggersToTombstone.length > 0) {
        for (const chunk of portableQueryChunks({ values: onceTriggersToTombstone, bindingsPerValue: 4, fixedBindings: 2 })) {
            const updated = await params.tx.automationTrigger.updateMany({
                where: {
                    OR: chunk.map((trigger) => ({
                        id: trigger.id,
                        automationId: trigger.automationId,
                        revision: trigger.revision,
                        nextRunAt: trigger.nextRunAt,
                    })),
                },
                data: { nextRunAt: null, remainingOccurrences: 0 },
            });
            if (updated.count > 0) {
                for (const trigger of chunk) {
                    advancedAutomationIds.push(trigger.automationId);
                    spentScheduleAutomationIds.add(trigger.automationId);
                }
            }
        }
    }
    if (recurringTriggersToAdvance.length > 0) {
        const recurringByNextRunAt = new Map<string, {
            nextRunAt: Date | null;
            triggers: typeof recurringTriggersToAdvance;
        }>();
        const signedCadence = await readSignedCadenceAutomationIdsInTx(params.tx, recurringTriggersToAdvance);
        for (const trigger of recurringTriggersToAdvance) {
            const nextRunAt = resolveScheduledRunDueAt({
                now: params.now,
                scheduleKind: trigger.scheduleKind,
                everyMs: trigger.everyMs,
                scheduleExpr: trigger.scheduleExpr,
                timezone: trigger.timezone,
                nextRunAt: trigger.nextRunAt,
                intervalAnchor: signedCadence.has(trigger.automationId) ? trigger.nextRunAt : undefined,
            });
            const key = nextRunAt === null ? "null" : String(nextRunAt.getTime());
            const group = recurringByNextRunAt.get(key);
            if (group) group.triggers.push(trigger);
            else recurringByNextRunAt.set(key, { nextRunAt, triggers: [trigger] });
        }
        for (const group of recurringByNextRunAt.values()) {
            for (const chunk of portableQueryChunks({ values: group.triggers, bindingsPerValue: 4, fixedBindings: 1 })) {
                const updated = await params.tx.automationTrigger.updateMany({
                    where: {
                        OR: chunk.map((trigger) => ({
                            id: trigger.id,
                            automationId: trigger.automationId,
                            revision: trigger.revision,
                            nextRunAt: trigger.nextRunAt,
                        })),
                    },
                    data: { nextRunAt: group.nextRunAt },
                });
                if (updated.count > 0) {
                    for (const trigger of chunk) advancedAutomationIds.push(trigger.automationId);
                }
            }
        }
    }
    if (advancedAutomationIds.length > 0) {
        await markSharedWorkflowTriggerSummariesChangedInTx(params.tx, advancedAutomationIds);
    }
    await publishSpentScheduleAssignmentChangesInTx(params.tx, spentScheduleAutomationIds, params.now);
    return admitted;
}

type ScheduleCadence = Readonly<{ run: AutomationRunItem; automationId: string; scheduleKind: string | null }>;

/** The Automations whose person signed when each due time is, so an interval stays on those times instead of moving with its Runs. */
async function readSignedCadenceAutomationIdsInTx(tx: Tx, schedules: readonly ScheduleCadence[]): Promise<ReadonlySet<string>> {
    const signed = new Set<string>();
    const workflows = new Set<string>();
    for (const { run, automationId, scheduleKind } of schedules) {
        if (scheduleKind !== "interval") continue;
        if (run.cloudJobKind === null) workflows.add(automationId);
        else if (run.cloudJobKind === "data_view_run" || (run.cloudJobKind === "gsc_sync"
            && AutomationCloudGscTargetSchema.safeParse(run.cloudGrowthTarget).data?.secret.issuer === "private_broker")) signed.add(automationId);
    }
    for (const ids of portableQueryChunks({ values: [...workflows], bindingsPerValue: 1, fixedBindings: 2 })) {
        const rows = await tx.automation.findMany({ where: { id: { in: [...ids] },
            armedWorkflowGrant: jsonPathEquals(["issuerMode"], "private_provision_broker") }, select: { id: true } });
        for (const { id } of rows) signed.add(id);
    }
    return signed;
}

/** The first due time of an interval is the one the person signed for their private Broker, not one counted from this save. */
export async function startSignedIntervalInTx(tx: Tx, automationId: string, armedWorkflowGrant: unknown): Promise<void> {
    const grant = AccountArmedWorkflowGrantV1Schema.safeParse(armedWorkflowGrant).data;
    if (grant?.issuerMode !== "private_provision_broker" || grant.brokerArm.trigger.schedule.kind !== "interval") return;
    await tx.automationTrigger.updateMany({
        where: { id: grant.brokerArm.triggerId, automationId, scheduleKind: "interval", enabled: true, deletedAt: null },
        data: { nextRunAt: new Date(grant.brokerArm.startsAt) },
    });
    afterTx(tx, emitAutomationScheduleWake);
}

function resolveSettledScheduleCursor(params: Parameters<typeof resolveScheduledRunDueAt>[0] & Readonly<{
    signedCadence: boolean;
    nextRunAt: Date;
}>): Date | null {
    if (params.scheduleKind !== "interval" || !params.signedCadence) {
        return resolveScheduledRunDueAt(params);
    }
    // The exact occurrence cursor is on the signed cadence. Keep the next tick
    // at or after settlement, and always advance beyond the settled occurrence.
    const now = new Date(Math.max(params.nextRunAt.getTime(), params.now.getTime() - 1));
    return resolveScheduledRunDueAt({ ...params, now, intervalAnchor: params.nextRunAt });
}

/** Advances only the exact schedule occurrence that just became terminal. */
export async function advanceAutomationScheduleCursorAfterTerminalRunTx(params: Readonly<{
    tx: Tx;
    run: AutomationRunItem;
    now: Date;
}>): Promise<void> {
    if (!isTerminalAutomationRunState(params.run.state)) return;
    await advanceAutomationScheduleCursorTx(params);
}

/**
 * Batched terminal schedule cursor advancement for multi-run settlement paths.
 * Uses 1 batched trigger read, grouped CAS updates, and 1 shared summary invalidation
 * using sequential single-connection portable Prisma queries.
 */
export async function advanceAutomationScheduleCursorsAfterTerminalRunsTx(params: Readonly<{
    tx: Tx;
    runs: readonly AutomationRunItem[];
    now: Date;
}>): Promise<void> {
    const candidatesByKey = new Map<string, Readonly<{
        run: AutomationRunItem;
        triggerId: string;
        revision: number;
        scheduledForMs: number;
    }>>();
    for (const run of params.runs) {
        if (
            !isTerminalAutomationRunState(run.state)
            || run.triggerId === null
            || run.causeTriggerKind !== "schedule"
            || run.causeTriggerRevision === null
            || run.causeScheduledFor === null
        ) continue;
        const scheduledForMs = run.causeScheduledFor.getTime();
        const key = `${run.triggerId}:${run.causeTriggerRevision}:${scheduledForMs}`;
        if (!candidatesByKey.has(key)) {
            candidatesByKey.set(key, {
                run,
                triggerId: run.triggerId,
                revision: run.causeTriggerRevision,
                scheduledForMs,
            });
        }
    }
    if (candidatesByKey.size === 0) return;
    if (candidatesByKey.size === 1) {
        const only = candidatesByKey.values().next().value!;
        await advanceAutomationScheduleCursorTx({ tx: params.tx, run: only.run, now: params.now });
        return;
    }

    afterTx(params.tx, emitAutomationScheduleWake);
    const uniqueTriggerIds = [...new Set([...candidatesByKey.values()].map((c) => c.triggerId))];
    const triggersById = new Map<string, {
        id: string;
        automationId: string;
        revision: number;
        enabled: boolean;
        deletedAt: Date | null;
        scheduleKind: string | null;
        scheduleExpr: string | null;
        everyMs: number | null;
        timezone: string | null;
        nextRunAt: Date | null;
    }>();
    for (const chunk of portableQueryChunks({ values: uniqueTriggerIds, bindingsPerValue: 1, fixedBindings: 2 })) {
        const rows = await params.tx.automationTrigger.findMany({
            where: {
                id: { in: [...chunk] },
                kind: "schedule",
                nextRunAt: { not: null },
            },
            select: {
                id: true, automationId: true, revision: true, enabled: true, deletedAt: true,
                scheduleKind: true, scheduleExpr: true, everyMs: true, timezone: true, nextRunAt: true,
            },
        });
        for (const row of rows) triggersById.set(row.id, row);
    }

    type MatchedTrigger = Readonly<{
        id: string;
        automationId: string;
        revision: number;
        nextRunAt: Date;
    }>;
    const onceTriggers: MatchedTrigger[] = [];
    const recurringByNextRunAt = new Map<string, { nextRunAt: Date | null; triggers: MatchedTrigger[] }>();

    const signedCadence = await readSignedCadenceAutomationIdsInTx(params.tx, [...candidatesByKey.values()].flatMap(({ run, triggerId }) => {
        const trigger = triggersById.get(triggerId);
        return trigger ? [{ run, automationId: trigger.automationId, scheduleKind: trigger.scheduleKind }] : [];
    }));
    for (const candidate of candidatesByKey.values()) {
        const trigger = triggersById.get(candidate.triggerId);
        if (
            !trigger
            || trigger.revision !== candidate.revision
            || !isCanonicalScheduleKind(trigger.scheduleKind)
            || trigger.nextRunAt === null
            || trigger.nextRunAt.getTime() !== candidate.scheduledForMs
        ) continue;

        const matched: MatchedTrigger = {
            id: trigger.id,
            automationId: trigger.automationId,
            revision: trigger.revision,
            nextRunAt: trigger.nextRunAt,
        };
        if (trigger.scheduleKind === "once") {
            onceTriggers.push(matched);
            continue;
        }
        const nextRunAt = trigger.enabled && trigger.deletedAt === null
            ? resolveSettledScheduleCursor({
                now: params.now,
                signedCadence: signedCadence.has(trigger.automationId),
                scheduleKind: trigger.scheduleKind,
                everyMs: trigger.everyMs,
                scheduleExpr: trigger.scheduleExpr,
                timezone: trigger.timezone,
                nextRunAt: trigger.nextRunAt,
            })
            : null;
        const key = nextRunAt === null ? "null" : String(nextRunAt.getTime());
        const group = recurringByNextRunAt.get(key);
        if (group) group.triggers.push(matched);
        else recurringByNextRunAt.set(key, { nextRunAt, triggers: [matched] });
    }

    const advancedAutomationIds: string[] = [];
    const spentScheduleAutomationIds = new Set<string>();
    if (onceTriggers.length > 0) {
        for (const chunk of portableQueryChunks({ values: onceTriggers, bindingsPerValue: 4, fixedBindings: 2 })) {
            const updated = await params.tx.automationTrigger.updateMany({
                where: {
                    OR: chunk.map((trigger) => ({
                        id: trigger.id,
                        automationId: trigger.automationId,
                        revision: trigger.revision,
                        nextRunAt: trigger.nextRunAt,
                    })),
                },
                data: { nextRunAt: null, remainingOccurrences: 0 },
            });
            if (updated.count > 0) {
                for (const trigger of chunk) {
                    advancedAutomationIds.push(trigger.automationId);
                    spentScheduleAutomationIds.add(trigger.automationId);
                }
            }
        }
    }
    for (const group of recurringByNextRunAt.values()) {
        for (const chunk of portableQueryChunks({ values: group.triggers, bindingsPerValue: 4, fixedBindings: 1 })) {
            const updated = await params.tx.automationTrigger.updateMany({
                where: {
                    OR: chunk.map((trigger) => ({
                        id: trigger.id,
                        automationId: trigger.automationId,
                        revision: trigger.revision,
                        nextRunAt: trigger.nextRunAt,
                    })),
                },
                data: { nextRunAt: group.nextRunAt },
            });
            if (updated.count > 0) {
                for (const trigger of chunk) advancedAutomationIds.push(trigger.automationId);
            }
        }
    }
    if (advancedAutomationIds.length > 0) {
        await markSharedWorkflowTriggerSummariesChangedInTx(params.tx, advancedAutomationIds);
    }
    await publishSpentScheduleAssignmentChangesInTx(params.tx, spentScheduleAutomationIds, params.now);
}

/** Scoped admission and unscoped terminal settlement share the exact cursor CAS. */
async function advanceAutomationScheduleCursorTx(params: Readonly<{
    tx: Tx;
    run: AutomationRunItem;
    now: Date;
}>): Promise<void> {
    if (
        params.run.triggerId === null
        || params.run.causeTriggerKind !== "schedule"
        || params.run.causeTriggerRevision === null
        || params.run.causeScheduledFor === null
    ) return;
    // A cadence edit intentionally invalidates the old cursor CAS, but this
    // terminal fact still releases one-open-per-trigger suppression.
    afterTx(params.tx, emitAutomationScheduleWake);
    const trigger = await params.tx.automationTrigger.findFirst({
        where: {
            id: params.run.triggerId,
            revision: params.run.causeTriggerRevision,
            kind: "schedule",
            nextRunAt: params.run.causeScheduledFor,
        },
        select: {
            id: true, automationId: true, revision: true, enabled: true, deletedAt: true,
            scheduleKind: true, scheduleExpr: true, everyMs: true, timezone: true, nextRunAt: true,
        },
    });
    if (!trigger || !isCanonicalScheduleKind(trigger.scheduleKind) || trigger.nextRunAt === null) return;
    // Property narrowing does not survive an object spread, so the live
    // schedule kind is passed explicitly instead of `...trigger`. A disabled
    // or deleted trigger still tombstones its cursor to null below.
    const nextRunAt = trigger.scheduleKind !== "once" && trigger.enabled && trigger.deletedAt === null
        ? resolveSettledScheduleCursor({
            now: params.now,
            signedCadence: (await readSignedCadenceAutomationIdsInTx(params.tx, [{ run: params.run, ...trigger }])).has(trigger.automationId),
            scheduleKind: trigger.scheduleKind,
            everyMs: trigger.everyMs,
            scheduleExpr: trigger.scheduleExpr,
            timezone: trigger.timezone,
            nextRunAt: trigger.nextRunAt,
        })
        : null;
    const updated = await params.tx.automationTrigger.updateMany({
        where: {
            id: trigger.id,
            automationId: trigger.automationId,
            revision: trigger.revision,
            nextRunAt: trigger.nextRunAt,
        },
        data: { nextRunAt, ...(trigger.scheduleKind === "once" ? { remainingOccurrences: 0 } : {}) },
    });
    if (updated.count > 0) {
        await markSharedWorkflowTriggerSummaryChangedInTx(params.tx, trigger.automationId);
        if (trigger.scheduleKind === "once") {
            await publishSpentScheduleAssignmentChangesInTx(params.tx, new Set([trigger.automationId]), params.now);
        }
    }
}
