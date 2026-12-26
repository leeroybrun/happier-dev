import { MachineAccessLossCustodyResponseV1Schema, MachineAccessLossRequesterCensusResponseV1Schema, type MachineAccessClassV1, type MachineAccessLossCustodyRequestV1, type MachineAccessRoleV1, type MachineAdmission } from '@happier-dev/protocol/machines/machineAccessV1';
import { MACHINE_ACCESS_LOSS_SERVER_ORIGIN } from '@happier-dev/protocol/socketRpc';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { MACHINE_RPC_TIMEOUT_ERROR_CODE, RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { CLIENT_UPGRADE_REQUIRED_ERROR_CODE } from '@happier-dev/protocol/clientCompatibility/upgradeRequiredV1';
import { eventRouter } from '@/app/events/connectionEventRouter';
import { findOtherComputerSignInInTx } from '@/app/auth/accountSignIns';
import { endAccountSignIn } from '@/app/auth/endAccountSignIn';
import { noteRestrictedSchedulesInTx } from '@/app/automations/automationTriggerDispositionStore';
import { readMachineAccessKeySessionBindingsInTx } from '@/app/accessKeys/sessionMachineAccessKeyMutations';
import { inReadSnapshot, type Tx } from '@/storage/inTx';
import { log } from '@/utils/logging/log';
import { resolveMachineAdmissionInTx } from './machineAccess';
import { contributions, projectEffectiveMachineAccessClasses, projectMachineRoles, readMachineRoleGraphForMachinesInTx } from './machineRole';
import type { RpcAckResponseEmitter } from '@/app/api/socket/rpc/_types';

type MachineCustody = Readonly<{ machineId: string;
    expectedCustodianAccountId: string; expectedInstallationId: string }>;
type CustodyLoss = MachineCustody & Readonly<{ subjectAccountId: string }>;
/** What the person still may on that computer. Only a class of 'full' lets their sign-in stay there. */
type RemainingAccess = Readonly<{ role: MachineAccessRoleV1 | null; accessClass: MachineAccessClassV1 | null }>;
type CurrentCustodyAdmission = Extract<MachineAdmission, { kind: 'admitted' }>;

/** Content-free server diagnostics, never a second daemon protocol. */
export type MachineAccessLossCustodyIncompleteReason = string;
type IncompleteCustody = Readonly<{ kind: 'incomplete'; reason: MachineAccessLossCustodyIncompleteReason }>;
export type MachineAccessLossCustodyOutcome = Readonly<{ kind: 'settled' }> | IncompleteCustody;

async function readCurrentCustodyInTx(tx: Tx, input: MachineCustody): Promise<CurrentCustodyAdmission | IncompleteCustody> {
    const admission = await resolveMachineAdmissionInTx(tx, { actorAccountId: input.expectedCustodianAccountId,
        machineId: input.machineId, rpcMethod: RPC_METHODS.DAEMON_MACHINE_ACCESS_LOSS, requireOnline: true });
    if (admission.kind === 'denied') return { kind: 'incomplete', reason: `admission_refused:${admission.code}` };
    if (admission.custodianAccountId !== input.expectedCustodianAccountId) return { kind: 'incomplete', reason: 'custodian_mismatch' };
    if (admission.installationId !== input.expectedInstallationId) return { kind: 'incomplete', reason: 'installation_mismatch' };
    return admission;
}

/** Census and cleanup share the same exact current installation transport custody. */
async function forwardMachineAccessCustody(input: MachineCustody, callParams: MachineAccessLossCustodyRequestV1,
    readCurrent: () => Promise<CurrentCustodyAdmission | IncompleteCustody | null>, lifetime: Readonly<{ timeoutMs?: null }> = {},
): Promise<IncompleteCustody | Readonly<{ kind: 'forwarded'; result: unknown }> | null> {
    const current = await readCurrent();
    if (!current) return null;
    if (current.kind === 'incomplete') return current;
    const { kind: _kind, ...machineAdmission } = current;
    const sameMachine = (target: RpcAckResponseEmitter) => target.data?.clientType === 'machine-scoped'
        && target.data.userId === input.expectedCustodianAccountId && target.data.machineId === input.machineId;
    const matches = (target: RpcAckResponseEmitter) => sameMachine(target)
        && target.data?.verifiedMachineInstallationId === input.expectedInstallationId;
    let rejection: IncompleteCustody | undefined;
    const response = await eventRouter.forwardServerOwnedRpc({
        targetUserId: input.expectedCustodianAccountId, method: `${input.machineId}:${RPC_METHODS.DAEMON_MACHINE_ACCESS_LOSS}`,
        callParams, authorization: MACHINE_ACCESS_LOSS_SERVER_ORIGIN,
        // The daemon binds member retirement to this request; live and each reconnect re-dispatch mint their own.
        identifyRequest: true, ...lifetime,
        machineAdmission, targetGuard: {
            filterTargets: async targets => {
                const matched = targets.filter(matches);
                rejection = matched.length === 0 && targets.some(sameMachine)
                    ? { kind: 'incomplete', reason: 'installation_mismatch' } : undefined;
                return matched;
            },
            runOperation: async ({ operation }) => ({ status: 'current', value: await operation() }),
        },
    });
    if (!response) return { kind: 'incomplete', reason: 'forwarder_unavailable' };
    if (rejection) return rejection;
    // A delivered ACK can itself be a typed daemon refusal. Preserve its closed
    // code just like a transport refusal, without copying either error message.
    const failure = response.ok ? response.result : response;
    const errorCode = failure && typeof failure === 'object' && 'errorCode' in failure ? failure.errorCode : undefined;
    const knownCode = Object.values(RPC_ERROR_CODES).find(code => code === errorCode)
        ?? (errorCode === MACHINE_RPC_TIMEOUT_ERROR_CODE ? MACHINE_RPC_TIMEOUT_ERROR_CODE
            : failure && typeof failure === 'object' && 'error' in failure
                && failure.error === CLIENT_UPGRADE_REQUIRED_ERROR_CODE ? CLIENT_UPGRADE_REQUIRED_ERROR_CODE : undefined);
    if (response.ok && !knownCode) return { kind: 'forwarded', result: response.result };
    if (!response.ok && (errorCode === 'target_unavailable' || errorCode === RPC_ERROR_CODES.METHOD_NOT_AVAILABLE
        || errorCode === RPC_ERROR_CODES.METHOD_NOT_FOUND || errorCode === RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE)) {
        return { kind: 'incomplete', reason: 'target_not_found' };
    }
    // Only closed producer-owned codes enter diagnostics; never forward error prose.
    return { kind: 'incomplete', reason: `forward_failed:${knownCode ?? 'unknown'}` };
}

async function readRemainingAccessInTx(tx: Tx, machineId: string, accountIds: readonly string[]): Promise<ReadonlyMap<string, RemainingAccess>> {
    const graph = await readMachineRoleGraphForMachinesInTx(tx, [machineId], accountIds);
    const sources = new Map([...graph].map(([id, row]) => [id, contributions(row)]));
    const roles = projectMachineRoles(graph, accountIds, sources);
    const classes = projectEffectiveMachineAccessClasses(graph, roles, sources).get(machineId);
    return new Map(accountIds.map(accountId => [accountId,
        { role: roles.get(machineId)?.get(accountId) ?? null, accessClass: classes?.get(accountId) ?? null }]));
}

const keepsEverything = (access: RemainingAccess) => access.role === 'manage' && access.accessClass === 'full';

/**
 * Ends the one sign-in this Home made for the person's work on that computer, so no copy of it works any more.
 * Their other sign-ins stay, and so does this one when their access is Full again.
 */
export async function endSignInWithoutFullMachineAccess(input: Readonly<{ machineId: string; subjectAccountId: string }>,
    options?: Readonly<{ computerReturned: true }>): Promise<boolean> {
    try {
        await endAccountSignIn(input.subjectAccountId, async tx => {
            const { accessClass } = (await readRemainingAccessInTx(tx, input.machineId, [input.subjectAccountId])).get(input.subjectAccountId)!;
            const signInId = accessClass === 'full' ? null : await findOtherComputerSignInInTx(tx, input.subjectAccountId, input.machineId);
            // The computer coming back changes nobody's access. Work started with Restricted access stands on this sign-in, but
            // brought the computer no copy, so no connection was ever made with it: that work goes on.
            if (signInId !== null && accessClass === 'restricted' && options?.computerReturned && (await tx.accountSignIn.findUniqueOrThrow({
                where: { id: signInId }, select: { lastSeenAt: true } })).lastSeenAt === null) return null;
            if (signInId !== null && accessClass === 'restricted') await noteRestrictedSchedulesInTx(tx,
                { accountId: input.subjectAccountId, machineId: input.machineId, signInId });
            return signInId;
        }, { accessWithdrawal: true });
        return true;
    } catch {
        log({ module: 'machine-access', level: 'warn', machineId: input.machineId, subjectAccountId: input.subjectAccountId },
            "A person's sign-in on a computer they lost Full access to could not be ended");
        return false;
    }
}

/** The computer finishes the person's running work first; then, or when it can't be reached, their sign-in for it ends. */
async function settleMachineAccessLossCustody(
    input: CustodyLoss,
    remaining: RemainingAccess,
    readCurrent: () => Promise<CurrentCustodyAdmission | IncompleteCustody | null>,
    options?: Readonly<{ computerReturned: true }>,
): Promise<MachineAccessLossCustodyOutcome> {
    const outcome = await settleWorkOnMachine(input, remaining, readCurrent);
    if (remaining.accessClass === 'full' || await endSignInWithoutFullMachineAccess(input, options) || outcome.kind === 'incomplete') return outcome;
    return { kind: 'incomplete', reason: 'sign_in_not_ended' };
}

async function settleWorkOnMachine(
    input: CustodyLoss,
    remaining: RemainingAccess,
    readCurrent: () => Promise<CurrentCustodyAdmission | IncompleteCustody | null>,
): Promise<MachineAccessLossCustodyOutcome> {
    let response: Awaited<ReturnType<typeof forwardMachineAccessCustody>>;
    try {
        response = await forwardMachineAccessCustody(input, { v: 1, subjectAccountId: input.subjectAccountId,
            ...(remaining.role === 'use' ? { remainingRole: 'use' } : {}),
            ...(remaining.accessClass === 'restricted' ? { remainingClass: 'restricted' } : {}),
        // Cleanup lasts as long as the person's admitted turn (it ends at its boundary), not the
        // Home's ordinary request deadline; a disconnect still ends the forward and reconnect re-dispatches.
        }, readCurrent, { timeoutMs: null });
    } catch {
        response = { kind: 'incomplete', reason: 'custody_unavailable' };
    }
    const result = response?.kind === 'forwarded' ? MachineAccessLossCustodyResponseV1Schema.safeParse(response.result) : null;
    if (result?.success && result.data.kind === 'settled') return { kind: 'settled' };
    const outcome: IncompleteCustody = response?.kind === 'incomplete' ? response
        : { kind: 'incomplete', reason: result?.success ? 'cleanup_incomplete' : 'response_invalid' };
    log({ module: 'machine-access', level: 'warn', machineId: input.machineId,
        subjectAccountId: input.subjectAccountId, reason: outcome.reason }, 'Requester work cleanup remains incomplete');
    return outcome;
}

/** Home's current access projects full loss, Machine-only Manage withdrawal or Restricted to cleanup. */
export async function dispatchMachineAccessLossCustody(input: CustodyLoss): Promise<MachineAccessLossCustodyOutcome> {
    let current: { custody: CurrentCustodyAdmission | IncompleteCustody; remaining: RemainingAccess } | null;
    try {
        current = await inReadSnapshot(async tx => {
            const remaining = (await readRemainingAccessInTx(tx, input.machineId, [input.subjectAccountId])).get(input.subjectAccountId)!;
            if (keepsEverything(remaining)) return null;
            return { custody: await readCurrentCustodyInTx(tx, input), remaining };
        });
    } catch {
        const outcome: IncompleteCustody = { kind: 'incomplete', reason: 'custody_unavailable' };
        log({ module: 'machine-access', level: 'warn', machineId: input.machineId,
            subjectAccountId: input.subjectAccountId, reason: outcome.reason }, 'Requester work cleanup remains incomplete');
        return outcome;
    }
    if (!current) return { kind: 'settled' };
    return settleMachineAccessLossCustody(input, current.remaining, async () => current.custody);
}

/** History and live attribution supply subjects; only current access loss authorizes cleanup. */
export async function recoverMachineAccessLossCustody(input: MachineCustody): Promise<void> {
    const initial = await inReadSnapshot(async tx => {
        const admission = await readCurrentCustodyInTx(tx, input);
        if (admission.kind === 'incomplete') return null;
        const bindings = await readMachineAccessKeySessionBindingsInTx(tx, {
            accountId: input.expectedCustodianAccountId, machineId: input.machineId,
        });
        return { admission, bindings };
    });
    if (!initial) return;
    const subjects = new Set(initial.bindings.map(binding => binding.accountId));
    const response = await forwardMachineAccessCustody(input, { v: 1, kind: 'requesters' }, async () => initial.admission);
    const census = response?.kind === 'forwarded' ? MachineAccessLossRequesterCensusResponseV1Schema.safeParse(response.result) : null;
    if (census?.success) for (const accountId of census.data.accountIds) subjects.add(accountId);
    if (!census?.success || census.data.coverage !== 'complete') {
        log({ module: 'machine-access', level: 'warn', machineId: input.machineId }, 'Reconnect requester work census remains incomplete');
    }
    // The computer's own person keeps their sign-in there.
    subjects.delete(input.expectedCustodianAccountId);
    if (subjects.size === 0) return;
    const subjectList = [...subjects];
    let postCensus: {
        remaining: readonly (readonly [accountId: string, access: RemainingAccess])[];
        custody: CurrentCustodyAdmission | IncompleteCustody;
    } | null;
    try {
        postCensus = await inReadSnapshot(async tx => {
            const remaining = [...await readRemainingAccessInTx(tx, input.machineId, subjectList)].filter(([, access]) => !keepsEverything(access));
            if (remaining.length === 0) return null;
            return { remaining, custody: await readCurrentCustodyInTx(tx, input) };
        });
    } catch {
        for (const subjectAccountId of subjectList) {
            log({ module: 'machine-access', level: 'warn', machineId: input.machineId,
                subjectAccountId, reason: 'custody_unavailable' }, 'Requester work cleanup remains incomplete');
        }
        return;
    }
    if (!postCensus) return;
    const { remaining, custody } = postCensus;
    // Each person's cleanup lasts as long as their own turn; one long turn never delays another person.
    await Promise.all(remaining.map(([subjectAccountId, access]) =>
        settleMachineAccessLossCustody({ ...input, subjectAccountId }, access, async () => custody, { computerReturned: true })));
}
