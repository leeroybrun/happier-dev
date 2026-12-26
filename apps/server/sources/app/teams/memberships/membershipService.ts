import { randomUUID } from "node:crypto";

import { TransactionReplayRequiredError, type Tx } from "@/storage/inTx";
import { portableQueryChunks } from "@/storage/portableQueryChunks";
import { acquireTeamMutationAccountAdmissionInTx, hasAdmittedTeamSessionAccessScopeInTx, withTeamSessionAccessEffectsInTx, type TeamMutationAdmissionScope, type TeamSessionAccessImpacts } from "./sessionAccessEffects";
import {
    AccountStatus,
    type SessionHistoryAccess,
    type TeamMembershipStatus,
    type TeamRole,
} from "@/storage/enums.generated";
import { endTeamPlanForMemberInTx } from "@/app/plans/accountPlanEntitlement";
import { readTransactionDatabaseTime } from "@/storage/transactionDatabaseTime";
import { isServerFeatureEnabledForHome, readHomeEffectiveEnv, type HomeConfigSource } from "@/app/features/catalog/serverFeatureGate";
import { assertTeamCanGrowInTx, type TeamGrowthRefusal } from "./teamGrowth";
import { hasActiveTeamPlan } from "./teamGrowth";
import { scheduleNextTeamSeatConfirmationInTx, scheduleTeamSeatSyncInTx } from "@/app/billing/teamSeats";
import { isSeatedTeamRole } from "./effectiveMembership";
import { acquireTeamMutationLockInTx } from "../actorContext";
import { publishTeamChangedInTx } from "../teamChanges";
import { mintSessionAccessStartsAt, sessionHistoryAccessOf } from "./sessionHistory";
import {
    isEffectiveTeamMembership,
    type TeamMembershipLifetimeContext,
    resolveTeamMembershipContextInTx,
} from "./effectiveMembership";
import { advanceBrokerJobRevisionsForMembershipInTx } from '../credentials/brokerJobWithdrawal';

export type TeamMemberAdmissionOutcome = "added" | "already_member";

export type TeamMemberAdmissionError =
    | "teams_unavailable"
    | "team_not_found"
    | "team_archived"
    | "account_not_found"
    | "account_ineligible"
    | "team_seat_request_conflict";

export type TeamMemberAdmissionResult =
    | Readonly<{
        ok: true;
        outcome: TeamMemberAdmissionOutcome;
        membership: TeamMembershipLifetimeContext;
    }>
    | Readonly<{ ok: false; error: TeamMemberAdmissionError }>
    | Readonly<{ ok: true; outcome: "seat_pending"; requestId: string }>
    | TeamGrowthRefusal;

export type TeamSeatRequestContext = Readonly<{
    invitationId?: string;
    provisionedIdentityId?: string;
    teamIdentityConnectionId?: string;
}>;
export type TeamSeatRequestConflict = Readonly<{ ok: false; error: "team_seat_request_conflict" }>;

type TeamMemberAdmissionParams = Readonly<{
    teamId: string;
    accountId: string;
    role: TeamRole;
    historyAccess: SessionHistoryAccess;
    sessionAccessImpacts?: TeamSessionAccessImpacts;
    seatRequestContext?: TeamSeatRequestContext;
    /** An owner already agreed to the seat's charge; the caller confirms it with Polar after this transaction. */
    seatApproved?: boolean;
    /** An owner agreed when they made the invitation; the seat is confirmed in the background, like an automatic one. */
    seatApprovedEarlier?: boolean;
    publishSeatRequestChange?: boolean;
    env?: NodeJS.ProcessEnv;
}>;

/**
 * Record one pending paid-seat intent without granting the requested role. While it waits for an owner, an
 * administrator's later choice replaces it; an invitation or a directory only repeats its own request.
 */
export async function queueTeamSeatRequestInTx(
    tx: Tx,
    input: Readonly<{
        teamId: string;
        accountId: string;
        requestedRole: TeamRole;
        historyAccess: SessionHistoryAccess;
        autoApproveSeats: boolean;
        seatApproved?: boolean;
        context?: TeamSeatRequestContext;
        publishChange?: boolean;
    }>,
): Promise<Readonly<{ ok: true; outcome: "seat_pending"; requestId: string }> | TeamSeatRequestConflict> {
    if (!isSeatedTeamRole(input.requestedRole)) throw new Error("team_seat_request_role_invalid");
    const previous = await tx.teamSeatRequest.findUnique({
        where: { teamId_accountId: { teamId: input.teamId, accountId: input.accountId } },
        select: { id: true, status: true, requestedRole: true, historyAccess: true,
            invitationId: true, provisionedIdentityId: true, teamIdentityConnectionId: true },
    });
    let context = input.context;
    if (previous?.status === "pending_approval" || previous?.status === "pending_confirmation") {
        const sameSource = context === undefined || (previous.invitationId === (context.invitationId ?? null)
            && previous.provisionedIdentityId === (context.provisionedIdentityId ?? null)
            && previous.teamIdentityConnectionId === (context.teamIdentityConnectionId ?? null));
        if (!sameSource) return { ok: false, error: "team_seat_request_conflict" };
        if (context !== undefined
            || (previous.requestedRole === input.requestedRole && previous.historyAccess === input.historyAccess)) {
            if (input.seatApproved) await tx.teamSeatRequest.updateMany({
                where: { id: previous.id, status: "pending_approval" }, data: { status: "pending_confirmation" },
            });
            return { ok: true, outcome: "seat_pending", requestId: previous.id };
        }
        // Billing is already adding the seat as it was asked for.
        if (previous.status === "pending_confirmation") return { ok: false, error: "team_seat_request_conflict" };
        context = {
            invitationId: previous.invitationId ?? undefined,
            provisionedIdentityId: previous.provisionedIdentityId ?? undefined,
            teamIdentityConnectionId: previous.teamIdentityConnectionId ?? undefined,
        };
    }
    // A new request gets its own id and date, so an answer to the earlier one can't approve this one.
    if (previous) {
        const replaced = await tx.teamSeatRequest.deleteMany({ where: { id: previous.id, status: previous.status } });
        if (replaced.count === 0) return { ok: false, error: "team_seat_request_conflict" };
    }
    const request = await tx.teamSeatRequest.create({
        data: {
            teamId: input.teamId, accountId: input.accountId, requestedRole: input.requestedRole,
            historyAccess: input.historyAccess,
            status: input.seatApproved || input.autoApproveSeats ? "pending_confirmation" : "pending_approval",
            invitationId: context?.invitationId,
            provisionedIdentityId: context?.provisionedIdentityId,
            teamIdentityConnectionId: context?.teamIdentityConnectionId,
        },
        select: { id: true },
    });
    if (input.autoApproveSeats && !input.seatApproved) await scheduleNextTeamSeatConfirmationInTx(tx, input.teamId);
    if (input.publishChange !== false) await publishTeamChangedInTx(tx, { teamId: input.teamId });
    return { ok: true, outcome: "seat_pending", requestId: request.id };
}

/** The person stays or joins as a guest after all: a seat request that still waits for an owner goes away. */
export async function withdrawWaitingTeamSeatRequestInTx(
    tx: Tx, input: Readonly<{ teamId: string; accountId: string }>,
): Promise<TeamSeatRequestConflict | null> {
    const withdrawn = await tx.teamSeatRequest.updateMany({
        where: { ...input, status: "pending_approval" }, data: { status: "cancelled" },
    });
    if (withdrawn.count > 0) {
        await publishTeamChangedInTx(tx, { teamId: input.teamId });
        return null;
    }
    return await hasPendingTeamSeatRequestInTx(tx, input) ? { ok: false, error: "team_seat_request_conflict" } : null;
}

export async function hasPendingTeamSeatRequestInTx(tx: Tx, input: Readonly<{ teamId: string; accountId: string }>): Promise<boolean> {
    return await tx.teamSeatRequest.count({
        where: { ...input, status: { in: ["pending_approval", "pending_confirmation"] } },
    }) > 0;
}

/** Discover current membership Account identities, then admit the complete
 * actor/target batch before callers reread current authority or mutate resources. */
export async function acquireTeamMembershipAccountAdmissionInTx(
    tx: Tx,
    input: Omit<TeamMutationAdmissionScope, "affectedAccountIds"> & Readonly<{ membershipIds: readonly string[] }>,
): Promise<() => Promise<void>> {
    const uniqueMembershipIds = [...new Set(input.membershipIds)];
    const memberships: Array<{ id: string; accountId: string }> = [];
    for (const chunk of portableQueryChunks({ values: uniqueMembershipIds, bindingsPerValue: 1 })) {
        memberships.push(...await tx.teamMembership.findMany({
            where: { id: { in: [...chunk] } },
            select: { id: true, accountId: true },
        }));
    }
    const accountIds = [...input.accountIds, ...memberships.map(member => member.accountId)];
    const recheck = await acquireTeamMutationAccountAdmissionInTx(tx, {
        ...input, accountIds, affectedAccountIds: accountIds,
    });
    if (memberships.length > 0) {
        const admitted = new Map(memberships.map(member => [member.id, member.accountId]));
        for (const chunk of portableQueryChunks({ values: memberships.map(member => member.id), bindingsPerValue: 1 })) {
            const current = await tx.teamMembership.findMany({
                where: { id: { in: [...chunk] } },
                select: { id: true, accountId: true },
            });
            if (current.some(member => admitted.get(member.id) !== member.accountId)) {
                throw new TransactionReplayRequiredError("transaction-account-audience-changed");
            }
        }
    }
    return recheck;
}

/**
 * Admit one Account to a Team, minting its membership lifetime and history horizon.
 *
 * This is the single admission entry. Team creation, direct add, invitation
 * acceptance, and the external-fact adapters all call it, which is what makes
 * "one membership produced exactly once per native, email, and directory path" a
 * property of the code rather than a convention each caller must remember.
 *
 * The actor or internal source is validated by the calling mutation service, which
 * also owns the capability decision; this function deliberately does not re-decide
 * authorization, so there is exactly one place that answers "may you do this".
 *
 * Admission is idempotent by design. An Account that is already a member is
 * reported as `already_member` with its current lifetime, and its role, status, and
 * horizon are left exactly as they are: a retried invitation acceptance or a
 * directory replay must never silently widen someone's history or restore a role an
 * administrator has since changed. Only the explicit role, status, and management
 * mutations change those facts.
 */
export async function admitTeamMemberInTx(
    tx: Tx,
    params: TeamMemberAdmissionParams,
): Promise<TeamMemberAdmissionResult> {
    return await admitTeamMemberWithConfirmedRequestInTx(tx, params);
}

async function admitTeamMemberWithConfirmedRequestInTx(
    tx: Tx,
    params: TeamMemberAdmissionParams & Readonly<{ confirmedSeatRequestId?: string }>,
): Promise<TeamMemberAdmissionResult> {
    const membershipChange = { kind: "teamMembership" as const, teamId: params.teamId };
    if (!hasAdmittedTeamSessionAccessScopeInTx(tx, params.sessionAccessImpacts, {
        teamId: params.teamId, accountIds: [params.accountId], change: membershipChange,
    })) {
        await acquireTeamMutationAccountAdmissionInTx(tx, {
            teamId: params.teamId, accountIds: [params.accountId], affectedAccountIds: [params.accountId], membershipChange,
        });
    }
    // This membership leaf is the effect-time feature boundary shared by native,
    // invitation, directory, OAuth, and mTLS admission. Callers may also use the
    // same function below as a cheap preflight before starting an external flow,
    // but this final check is what prevents a feature change between start and
    // commit from creating membership or consuming its enclosing transaction.
    const env = await readHomeEffectiveEnv({ tx, env: params.env });
    if (!await isTeamMembershipAdmissionEnabled({ env })) {
        return { ok: false, error: "teams_unavailable" };
    }
    const team = await tx.team.findUnique({
        where: { id: params.teamId },
        select: { id: true, archivedAt: true, paidSeats: true, planEndsAt: true, autoApproveSeats: true },
    });
    if (!team) return { ok: false, error: "team_not_found" };
    // An archived Team accepts no new members; its retained rows exist for restoration.
    if (team.archivedAt !== null) return { ok: false, error: "team_archived" };

    const account = await tx.account.findUnique({
        where: { id: params.accountId },
        select: { id: true, status: true },
    });
    if (!account) return { ok: false, error: "account_not_found" };
    if (account.status !== AccountStatus.active) {
        return { ok: false, error: "account_ineligible" };
    }

    const existing = await readCurrentMembershipInTx(tx, params);
    if (existing) return { ok: true, outcome: "already_member", membership: existing };

    // The horizon must come from the database clock of this transaction attempt, read
    // after admission checks. A process clock on a skewed replica would mint a cutoff
    // that disagrees with the grant timestamps it is later compared against, and a
    // value captured before a retry would no longer belong to the committing attempt.
    const activationNow = await readTransactionDatabaseTime(tx);
    const refusal = await assertTeamCanGrowInTx(tx, {
        teamId: params.teamId, env, now: activationNow, countPending: false, role: params.role, teamPlan: team,
    });
    if (refusal) return refusal;
    if (params.role === "guest" && params.seatRequestContext === undefined) {
        const conflict = await withdrawWaitingTeamSeatRequestInTx(tx, { teamId: params.teamId, accountId: params.accountId });
        if (conflict) return conflict;
    }
    if (hasActiveTeamPlan(team, activationNow) && isSeatedTeamRole(params.role)) {
        if (params.confirmedSeatRequestId === undefined) {
            return await queueTeamSeatRequestInTx(tx, {
                teamId: params.teamId, accountId: params.accountId, requestedRole: params.role,
                historyAccess: params.historyAccess,
                autoApproveSeats: team.autoApproveSeats || params.seatApprovedEarlier === true,
                context: params.seatRequestContext, seatApproved: params.seatApproved,
                publishChange: params.publishSeatRequestChange,
            });
        }
        const confirmed = await tx.teamSeatRequest.findUnique({
            where: { id: params.confirmedSeatRequestId },
            select: { teamId: true, accountId: true, requestedRole: true, status: true },
        });
        if (confirmed?.teamId !== params.teamId || confirmed.accountId !== params.accountId
            || confirmed.requestedRole !== params.role || confirmed.status !== "pending_confirmation") {
            throw new Error("team_seat_request_not_ready");
        }
    }
    // Guest is an access boundary, not merely a display role. Even a stale or
    // bypassing caller that submits all_existing cannot mint pre-membership
    // history for a Guest through the canonical admission owner.
    const historyAccess = params.role === "guest" ? "from_membership" : params.historyAccess;
    const sessionAccessStartsAt = mintSessionAccessStartsAt(historyAccess, activationNow);

    return withTeamSessionAccessEffectsInTx(tx, {
        teamId: params.teamId, accountIds: [params.accountId], sessionAccessImpacts: params.sessionAccessImpacts,
    }, async () => {
        // Upsert is the provider-safe conditional create. In particular, it
        // never catches a PostgreSQL uniqueness error and then tries to keep
        // using the transaction that PostgreSQL has already aborted.
        const proposedId = randomUUID();
        const created = await tx.teamMembership.upsert({
            where: { teamId_accountId: { teamId: params.teamId, accountId: params.accountId } },
            create: {
                id: proposedId,
                teamId: params.teamId,
                accountId: params.accountId,
                role: params.role,
                sessionAccessStartsAt,
            },
            update: {},
            select: {
                id: true, teamId: true, accountId: true, role: true, status: true,
                sessionAccessStartsAt: true,
                account: { select: { status: true } },
            },
        });
        if (created.id === proposedId && isSeatedTeamRole(created.role) && !params.confirmedSeatRequestId) {
            scheduleTeamSeatSyncInTx(tx, params.teamId);
        }
        return {
            ok: true,
            outcome: created.id === proposedId ? "added" : "already_member",
            membership: {
                teamMembershipId: created.id,
                teamId: created.teamId,
                accountId: created.accountId,
                role: created.role,
                status: created.status,
                sessionAccessStartsAt: created.sessionAccessStartsAt,
                historyAccess: sessionHistoryAccessOf(created.sessionAccessStartsAt),
                effective: isEffectiveTeamMembership({
                    accountStatus: created.account.status,
                    membershipStatus: created.status,
                    teamArchivedAt: null,
                }),
            },
        };
    });
}

/**
 * The single Teams feature decision used by admission preflight and effect time, on the Home-effective
 * configuration: pass the transaction when inside one, the request overlay otherwise.
 */
export async function isTeamMembershipAdmissionEnabled(source: HomeConfigSource): Promise<boolean> {
    return await isServerFeatureEnabledForHome("teams", source);
}

/**
 * Change the reversible status of one retained Team-membership lifetime.
 *
 * Actor capability and external-source ownership stay with their respective
 * adapters. This leaf owns the shared status write and its retained-lifecycle
 * Session effects, preserving the membership ID, role, history horizon, Group
 * rows, and membership-scoped grants.
 */
export async function setTeamMembershipStatusInTx(
    tx: Tx,
    params: Readonly<{
        teamId: string;
        membershipId: string;
        accountId: string;
        status: TeamMembershipStatus;
        sessionAccessImpacts?: TeamSessionAccessImpacts;
        /** Seat confirmation supplies the verified provider quantity in this transaction. */
        confirmedSeatRequestId?: string;
    }>,
): Promise<void> {
    const membershipChange = { kind: "teamMembership" as const, teamId: params.teamId };
    if (!hasAdmittedTeamSessionAccessScopeInTx(tx, params.sessionAccessImpacts, {
        teamId: params.teamId, accountIds: [params.accountId], change: membershipChange,
    })) {
        await acquireTeamMutationAccountAdmissionInTx(tx, {
            teamId: params.teamId, accountIds: [params.accountId], affectedAccountIds: [params.accountId], membershipChange,
        });
    }
    await withTeamSessionAccessEffectsInTx(tx, {
        teamId: params.teamId,
        accountIds: [params.accountId],
        change: { kind: "teamMembership", teamId: params.teamId },
        sessionAccessImpacts: params.sessionAccessImpacts,
    }, async () => {
        const current = await tx.teamMembership.findUniqueOrThrow({
            where: { id: params.membershipId }, select: { status: true, role: true },
        });
        if (current.status === 'active' && params.status === 'suspended') {
            await endTeamPlanForMemberInTx(tx, params.accountId, params.teamId);
        }
        await tx.teamMembership.update({
            where: { id: params.membershipId },
            data: { status: params.status },
            select: { id: true },
        });
        if (current.status !== params.status && isSeatedTeamRole(current.role) && !params.confirmedSeatRequestId) {
            scheduleTeamSeatSyncInTx(tx, params.teamId);
        }
        if (current.status === 'active' && params.status === 'suspended') {
            await advanceBrokerJobRevisionsForMembershipInTx(tx, {
                teamId: params.teamId, teamMembershipId: params.membershipId, accountId: params.accountId,
            });
        }
    });
}

async function readCurrentMembershipInTx(
    tx: Tx,
    params: Readonly<{ teamId: string; accountId: string }>,
): Promise<TeamMembershipLifetimeContext | null> {
    const current = await tx.teamMembership.findUnique({
        where: { teamId_accountId: { teamId: params.teamId, accountId: params.accountId } },
        select: { id: true },
    });
    if (!current) return null;

    const resolved = await resolveTeamMembershipContextInTx(tx, {
        teamId: params.teamId,
        teamMembershipId: current.id,
        expectedAccountId: params.accountId,
    });
    return resolved.ok ? resolved.membership : null;
}

/** The Home can't take this person now, whatever Polar holds: the seat goes back to the owner instead of staying paid for nobody. */
export class TeamSeatAdmissionRefusedError extends Error {
    constructor(readonly refusal: Extract<TeamMemberAdmissionResult, { ok: false }>["error"] | "team_seat_admission_unavailable") {
        super("team_seat_request_admission_failed");
    }
}

/** What changed about this person since the request was made: their directory source, their Account or their place in the Team. */
async function assertTeamSeatRequestStillFitsInTx(
    tx: Tx,
    request: Readonly<{ teamId: string; accountId: string; requestedRole: string; provisionedIdentityId: string | null; teamIdentityConnectionId: string | null }>,
) {
    const { teamId, accountId, requestedRole } = request;
    const existing = await tx.teamMembership.findUnique({
        where: { teamId_accountId: { teamId, accountId } },
        select: { id: true, role: true, status: true, account: { select: { status: true } },
            provisionedIdentity: { select: { id: true } },
            identityConnectionManagement: { select: { teamIdentityConnectionId: true } } },
    });
    if (request.provisionedIdentityId !== null) {
        const identity = await tx.teamProvisionedIdentity.findUnique({
            where: { id: request.provisionedIdentityId },
            select: { id: true, teamId: true, boundAccountId: true, state: true, teamMembershipId: true,
                source: { select: { state: true } } },
        });
        if (identity?.teamId !== teamId || identity.boundAccountId !== accountId
            || identity.state !== "active" || identity.source.state !== "active"
            || (identity.teamMembershipId !== null && identity.teamMembershipId !== existing?.id)
            || (existing && existing.provisionedIdentity?.id !== identity.id)) {
            throw new TeamSeatAdmissionRefusedError("team_seat_admission_unavailable");
        }
    }
    if (request.teamIdentityConnectionId !== null) {
        const connection = await tx.teamIdentityConnection.findUnique({
            where: { id: request.teamIdentityConnectionId }, select: { id: true, teamId: true, enabled: true },
        });
        if (connection?.teamId !== teamId || !connection.enabled
            || (existing && existing.identityConnectionManagement?.teamIdentityConnectionId !== connection.id)) {
            throw new TeamSeatAdmissionRefusedError("team_seat_admission_unavailable");
        }
    }
    if (!existing) return null;
    const joins = existing.role === "guest" && existing.status === "active";
    const returns = existing.role === requestedRole && existing.status === "suspended";
    if (existing.account.status !== "active" || (!joins && !returns)) {
        throw new TeamSeatAdmissionRefusedError("team_seat_admission_unavailable");
    }
    return { id: existing.id, joins };
}

/** Asked before a seat is charged: throws `TeamSeatAdmissionRefusedError` when its person could not take it now. */
export async function assertTeamSeatRequestCanJoinInTx(
    tx: Tx, input: Readonly<{ requestId: string; env: NodeJS.ProcessEnv }>,
): Promise<void> {
    const request = await tx.teamSeatRequest.findUnique({ where: { id: input.requestId } });
    // Another confirmation of the same request may have finished meanwhile.
    if (request?.status !== "pending_confirmation" || await assertTeamSeatRequestStillFitsInTx(tx, request)) return;
    const refusal = await assertTeamCanGrowInTx(tx, {
        teamId: request.teamId, env: input.env, role: request.requestedRole, countPending: false, now: await readTransactionDatabaseTime(tx),
    });
    if (refusal?.error === "team_member_limit_reached") throw new TeamSeatAdmissionRefusedError(refusal.error);
}

/** Publish a paid seat only after the billing owner has verified Polar quantity. */
export async function finalizeConfirmedTeamSeatRequestInTx(
    tx: Tx,
    input: Readonly<{ requestId: string; teamId: string; accountId: string; requestedRole: TeamRole; env?: NodeJS.ProcessEnv }>,
): Promise<Readonly<{ outcome: "confirmed" | "already_confirmed"; membershipId: string }>> {
    const recheckAdmission = await acquireTeamMutationAccountAdmissionInTx(tx, {
        teamId: input.teamId,
        accountIds: [input.accountId],
        affectedAccountIds: [input.accountId],
        membershipChange: { kind: "teamMembership", teamId: input.teamId },
    });
    // The webhook and a manual retry can confirm the same paid seat. Read
    // its status under the Team lock so a replay sees the committed result.
    await acquireTeamMutationLockInTx(tx, input.teamId);
    await recheckAdmission();
    const request = await tx.teamSeatRequest.findUnique({
        where: { id: input.requestId },
    });
    if (!request || request.teamId !== input.teamId || request.accountId !== input.accountId
        || request.requestedRole !== input.requestedRole || !isSeatedTeamRole(request.requestedRole)) {
        throw new Error("team_seat_request_not_ready");
    }
    if (request.status !== "pending_confirmation" && request.status !== "confirmed") {
        throw new Error("team_seat_request_not_ready");
    }
    if (request.status === "confirmed") {
        const member = await tx.teamMembership.findUnique({
            where: { teamId_accountId: { teamId: input.teamId, accountId: input.accountId } }, select: { id: true, role: true },
        });
        if (member?.role !== input.requestedRole) throw new Error("team_seat_request_membership_changed");
        return { outcome: "already_confirmed", membershipId: member.id };
    }
    const team = await tx.team.findUnique({
        where: { id: input.teamId }, select: { archivedAt: true, paidSeats: true, planEndsAt: true },
    });
    if (!team || team.archivedAt !== null || !hasActiveTeamPlan(team, await readTransactionDatabaseTime(tx))) {
        throw new Error("team_seat_request_team_inactive");
    }
    if (request.provisionedIdentityId !== null && request.teamIdentityConnectionId !== null) {
        throw new Error("team_seat_request_source_conflict");
    }
    const existing = await assertTeamSeatRequestStillFitsInTx(tx, request);
    let membershipId: string;
    if (existing) {
        if (existing.joins) {
            await withTeamSessionAccessEffectsInTx(tx, {
                teamId: input.teamId, accountIds: [input.accountId],
                change: { kind: "teamRole", teamId: input.teamId },
            }, async () => {
                await tx.teamMembership.update({ where: { id: existing.id }, data: { role: input.requestedRole }, select: { id: true } });
            });
        } else {
            await setTeamMembershipStatusInTx(tx, {
                teamId: input.teamId, membershipId: existing.id,
                accountId: input.accountId, status: "active",
                confirmedSeatRequestId: request.id,
            });
        }
        membershipId = existing.id;
    } else {
        const admitted = await admitTeamMemberWithConfirmedRequestInTx(tx, {
            teamId: input.teamId, accountId: input.accountId, role: input.requestedRole,
            historyAccess: request.historyAccess, confirmedSeatRequestId: request.id, env: input.env,
        });
        if (!admitted.ok) throw new TeamSeatAdmissionRefusedError(admitted.error);
        if (admitted.outcome !== "added") throw new Error("team_seat_request_admission_failed");
        membershipId = admitted.membership.teamMembershipId;
    }
    if (request.provisionedIdentityId !== null && !existing) {
        await tx.teamProvisionedIdentity.update({
            where: { id: request.provisionedIdentityId },
            data: { teamMembershipId: membershipId, teamMembershipTeamId: input.teamId },
            select: { id: true },
        });
    }
    if (request.teamIdentityConnectionId !== null && !existing) {
        await tx.teamMembershipIdentityConnectionManagement.create({
            data: { teamMembershipId: membershipId, teamId: input.teamId,
                teamIdentityConnectionId: request.teamIdentityConnectionId },
            select: { teamMembershipId: true },
        });
    }
    const confirmed = await tx.teamSeatRequest.updateMany({
        where: { id: request.id, status: "pending_confirmation" }, data: { status: "confirmed" },
    });
    if (confirmed.count !== 1) throw new Error("team_seat_request_not_ready");
    await publishTeamChangedInTx(tx, { teamId: input.teamId, additionalAccountIds: [input.accountId] });
    return { outcome: "confirmed", membershipId };
}
