import type { Prisma } from '@prisma/client';
import type { MachineAccessRoleV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { isHomeManagedStartUnderway } from './managedMachineProjection';
import { resolveManagedMachineRuntimeV1 } from '@happier-dev/protocol/machines/managed/resolveMachineRetentionPolicyV1';
import { isMachineReachableV1 } from '@happier-dev/protocol/machines/machineReachabilityV1';
import type { ManagedWakeTargetV1 } from '@happier-dev/protocol/machines/managed/managedIntentV1';
import { isManagedStartV1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { isSessionSpawnNewActionIdV1, SESSION_MESSAGE_SEND_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { isManagedWakeOwnPressActionId } from '@happier-dev/protocol/actions/agentStartActions';
import { resolveEffectiveMachineAccessForMachinesInTx } from '@/app/machines/machineAccess';
import { classifyMachineAvailabilityState } from '@/app/machines/machineStateGuards';
import { serializeMachinePresence } from '@/app/machines/machineSerialization';
import { readCurrentServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { getDbProviderFromEnv } from '@/storage/db';
import { resolveDbSqlDialect } from '@/config/databaseProvider';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import type { Tx } from '@/storage/inTx';
import { ManagedMachineError, hasBoundManagedLifecycle, hasManagedProviderPowerAction, projectManagedMachine, readManagedController,
    readManagedEnrollmentAccountId, requireManagedControllerFromFacts, resolveManagedMachineRole, type StoredManagedMachine } from './managedRows';
import { requireCapturedMachinePresetAccessInTx } from './machinePresetService';

type WakeActor = Readonly<{ actorAccountId: string; machineId: string }>;
const WAKE_MACHINE_SELECT = {
    id: true,
    accountId: true,
    kind: true,
    installationId: true,
    installationPublicKey: true,
    active: true,
    lastActiveAt: true,
    revokedAt: true,
    replacedByMachineId: true,
    account: { select: { status: true } },
} as const;
type WakeMachine = Prisma.MachineGetPayload<{ select: typeof WAKE_MACHINE_SELECT }>;

/** The commands that bring a message: a Send, or a new Session's first one. */
export function isManagedWakeMessageActionId(actionId: string | undefined): boolean {
    return actionId !== undefined && (actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 || isSessionSpawnNewActionIdV1(actionId));
}

/** Ordinary Sends honor the wake preference; explicit power authority remains role-based. */
export function hasManagedWakeAuthority(controllerRole: 'manage' | 'use' | null, wakeOnAcceptedMessage: boolean,
    origin: ManagedWakeTargetV1['origin']['kind'], finiteActionId?: string): boolean {
    if (origin === 'finite-command' && finiteActionId === SESSION_MESSAGE_SEND_ACTION_ID_V1) {
        return wakeOnAcceptedMessage;
    }
    // Whoever may use the computer has it start for every kind of accepted work. Of single commands, only for a message,
    // a terminal or a Run.
    return controllerRole === 'manage' || wakeOnAcceptedMessage && (origin !== 'finite-command'
        || finiteActionId !== undefined && (isManagedWakeMessageActionId(finiteActionId) || isManagedWakeOwnPressActionId(finiteActionId)));
}

/**
 * A computer that a Team Preset made for a member runs on the Team's account: it starts for that member's work only while
 * they may start from that Preset. Archiving the Preset ends new computers, not this one. Whoever manages it is not asked.
 */
export async function mayMemberStillStartInTx(tx: Tx, row: StoredManagedMachine): Promise<boolean> {
    const memberAccountId = readManagedEnrollmentAccountId(row);
    if (memberAccountId === row.custodianAccountId) return true;
    const preset = row.presetId === null ? null : await tx.managedMachinePreset.findFirst({
        where: { id: row.presetId, homeId: row.homeId, team: { archivedAt: null } }, select: { id: true, teamId: true } });
    if (!preset?.teamId) return false;
    try {
        await requireCapturedMachinePresetAccessInTx(tx, { accountId: memberAccountId, custodianAccountId: row.custodianAccountId,
            delegated: true, preset: { id: preset.id, homeId: row.homeId, owner: { kind: 'team', teamId: preset.teamId } } });
        return true;
    } catch (error) {
        if (error instanceof ManagedMachineError) return false;
        throw error;
    }
}

/**
 * Every change to a computer is Manage, except its Start: when its owner lets messages start it, whoever may use it can
 * start it with a message, so their Start is the same wish. Like a message, it never takes back a Delete. One that a Team
 * Preset made for a member is started by that member, not by others who may use it.
 */
export async function mayControlManagedMachineInTx(tx: Tx, row: StoredManagedMachine, actorAccountId: string, role: MachineAccessRoleV1 | null,
    control: Readonly<{ actionId: string; input: object }>): Promise<boolean> {
    if (role !== 'use') return role === 'manage';
    const memberAccountId = readManagedEnrollmentAccountId(row);
    return isManagedStartV1(control) && row.wakeOnAcceptedMessage && row.desired !== 'delete'
        && (memberAccountId === row.custodianAccountId || memberAccountId === actorAccountId) && await mayMemberStillStartInTx(tx, row);
}

function projectWakeBinding(homeId: string, row: StoredManagedMachine | undefined, guest: WakeMachine | undefined,
    controller: WakeMachine | undefined, guestRole: MachineAccessRoleV1 | null, controllerRole: MachineAccessRoleV1 | null,
    target: WakeActor) {
    if (!row || row.homeId !== homeId || row.archivedAt !== null || row.creationState !== 'active'
        || row.allocation !== 'bound' || row.desired === 'delete' || !hasBoundManagedLifecycle(row)) return undefined;
    const controllerBinding = readManagedController(row);
    try { requireManagedControllerFromFacts({ custodianAccountId: row.custodianAccountId, controller: controllerBinding }, controller); }
    catch (error) { if (error instanceof ManagedMachineError) return undefined; throw error; }
    if (classifyMachineAvailabilityState(guest ?? null) !== 'available' || !guestRole) return undefined;
    let projected;
    try { projected = projectManagedMachine(row); } catch { return undefined; }
    const homeStarting = isHomeManagedStartUnderway(row);
    const runtime = resolveManagedMachineRuntimeV1(projected, target.machineId,
        guest !== undefined && isMachineReachableV1({ machine: serializeMachinePresence(guest) }), homeStarting);
    if (!runtime.available) return undefined;
    const role = resolveManagedMachineRole(row, target.actorAccountId, controllerRole, guestRole);
    return { binding: { homeId, managedId: row.id, enrolledMachineId: target.machineId,
        expectedIntentRevision: row.intentRevision, controller: controllerBinding, reason: 'admitted-work' as const },
        controllerAccountId: controllerBinding ? controller?.accountId : undefined,
        owners: { actorAccountId: target.actorAccountId, custodianAccountId: row.custodianAccountId },
        controllerRole: role, canControlPower: role === 'manage' && hasManagedProviderPowerAction(row),
        wakeOnAcceptedMessage: row.wakeOnAcceptedMessage, inspectionRequired: runtime.inspectionRequired, wakeState: runtime.wakeState,
        homeStarting, poweringOff: runtime.state === 'stopping',
        observedPower: projected.observation?.power };
}

/** Point admission and publication use one eligibility projection over exact current facts. */
export async function readManagedWakeTargetBindingsInTx(tx: Tx, targets: readonly WakeActor[]) {
    if (targets.length === 0) return [];
    const homeId = await readCurrentServerIdentityId(process.env, tx);
    if (!homeId) return targets.map(() => undefined);
    const dialect = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
    const guestIds = [...new Set(targets.map(target => target.machineId))];
    const rows: StoredManagedMachine[] = [];
    if (dialect === 'postgres') rows.push(...await tx.$queryRawUnsafe<StoredManagedMachine[]>(
        'SELECT * FROM "ManagedMachine" WHERE "enrolledMachineId" = ANY($1::text[])', guestIds));
    else for (const ids of portableQueryChunks({ values: guestIds, bindingsPerValue: 1, fixedBindings: 1 })) {
        rows.push(...await tx.managedMachine.findMany({ where: { enrolledMachineId: { in: [...ids] } } }));
    }
    if (rows.length === 0) return targets.map(() => undefined);
    const byGuest = new Map(rows.map(row => [row.enrolledMachineId, row]));
    const machineIds = [...new Set([...guestIds, ...rows.flatMap(row => row.controllerMachineId ? [row.controllerMachineId] : [])])];
    const machines: WakeMachine[] = [];
    if (dialect === 'postgres') machines.push(...await tx.$queryRawUnsafe<WakeMachine[]>(
        `SELECT m."id", m."accountId", m."kind", m."installationId", m."installationPublicKey",
                m."active", m."lastActiveAt", m."revokedAt", m."replacedByMachineId",
                jsonb_build_object('status', a."status") AS "account"
         FROM "Machine" m
         JOIN "Account" a ON a."id" = m."accountId"
         WHERE m."id" = ANY($1::text[])`, machineIds));
    else for (const ids of portableQueryChunks({ values: machineIds, bindingsPerValue: 1, fixedBindings: 2 })) {
        machines.push(...await tx.machine.findMany({ where: { id: { in: [...ids] } }, select: WAKE_MACHINE_SELECT }));
    }
    const byMachine = new Map(machines.map(machine => [machine.id, machine]));
    const roles = await resolveEffectiveMachineAccessForMachinesInTx(tx, { machineIds,
        accountIds: [...new Set(targets.map(target => target.actorAccountId))] });
    /** The member whose start ended, by computer. Only they learn it as the reason; nobody else with Use starts it either. */
    const ended = new Map<string, string>();
    for (const row of rows) if (row.wakeOnAcceptedMessage && !await mayMemberStillStartInTx(tx, row)) ended.set(row.id, readManagedEnrollmentAccountId(row));
    return targets.map(target => {
        const row = byGuest.get(target.machineId);
        const binding = projectWakeBinding(homeId, row, byMachine.get(target.machineId),
            row?.controllerMachineId ? byMachine.get(row.controllerMachineId) : undefined,
            roles.get(target.machineId)?.get(target.actorAccountId) ?? null,
            row?.controllerMachineId ? roles.get(row.controllerMachineId)?.get(target.actorAccountId) ?? null : null, target);
        const endedFor = binding && binding.controllerRole !== 'manage' ? ended.get(binding.binding.managedId) : undefined;
        return binding && { ...binding, memberStartEnded: endedFor === target.actorAccountId,
            wakeOnAcceptedMessage: binding.wakeOnAcceptedMessage && endedFor === undefined };
    });
}

/** Accepted-origin correlation only; this never admits a power Action or changes desired intent. */
export async function readManagedWakeTargetBindingInTx(tx: Tx, target: WakeActor) {
    return (await readManagedWakeTargetBindingsInTx(tx, [target]))[0];
}
