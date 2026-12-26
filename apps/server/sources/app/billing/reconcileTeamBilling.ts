import { markAccountChangedForPlanInTx, writeTeamPlanStateInTx } from "@/app/plans/accountPlanState";
import { isServerFeatureEnabledForRequest } from '@/app/features/catalog/serverFeatureGate';
import { readPlansConfig } from '@/app/plans/plansConfig';
import { selectTeamSeatPrice } from "@/app/plans/teamSeatPrice";
import { readHostedTeamOffer } from "@/app/teams/memberships/teamGrowth";
import { isSeatedTeamRole } from "@/app/teams/memberships/effectiveMembership";
import { assertTeamSeatRequestCanJoinInTx, finalizeConfirmedTeamSeatRequestInTx, TeamSeatAdmissionRefusedError } from "@/app/teams/memberships/membershipService";
import { db } from "@/storage/db";
import { inReadSnapshot, inTx, type Tx } from "@/storage/inTx";
import { acquireTeamMutationLockInTx } from "@/app/teams/actorContext";
import { publishTeamChangedInTx } from "@/app/teams/teamChanges";
import { acquireTeamMutationAccountAdmissionInTx } from "@/app/teams/memberships/sessionAccessEffects";
import { readTransactionDatabaseTime } from "@/storage/transactionDatabaseTime";
import { log } from "@/utils/logging/log";

import { changeKeptPolarSubscription } from "./accountPlanSubscription";
import { isPolarSubscriptionPastDue } from "./billingFacts";
import { isOccupyingPolarSubscription, TEAM_SUBSCRIBER_OFFER_ID, writeSubscriberTermsInTx } from "./subscriberIntake";
import { latestDate } from "./subscriberPeriods";
import { PolarRequestError, teamCustomerId, type PolarClient, type PolarOrder, type PolarReferralDiscountClient, type PolarTeamClient, type PolarUnitSubscription } from "./polarClient";
import { findTeamPolarCheckoutOrder, provePolarCustomer, type PaidPolarCheckout } from "./polarCheckoutReceipt";
import { isMonthlySubscription, readRemainingPolarPeriodShare } from "./polarProductFacts";
import { acceptBillingReconcileEpochInTx, issueBillingReconcileEpochInTx, supersedeBillingReconcileEpochInTx } from "./reconcileEpoch";
import {
    isReversedPolarReferralOrder, removeRevokedPolarReferralCredits, schedulePlayReferralCredits, schedulePolarReferralCreditsForRenewal,
} from './customerReferralRewards';
import type { RevenueCatClient } from './revenueCatClient';
import { syncPolarSubscriptionUnits } from "./polarSubscriptionQuantity";
import { countActiveTeamSeats, resolveTeamSubscriptionUnits, scheduleNextTeamSeatConfirmationInTx, scheduleReleasedTeamSeatInTx } from "./teamSeats";
import { recordVerifiedPolarTeamOrders } from './revenueLedger';
import {
    endTeamPlanInTx, enqueueEndingTeamBillingInTx, enqueueTeamBillingCancellationInTx, isLivePolarTeamSubscription,
    processTeamBillingCancellation, readPendingTeamBillingCancellation,
} from "./teamBillingCancellation";

function isMonthlyTeamPlanSubscription(subscription: PolarUnitSubscription, teamId: string, productId: string): boolean {
    return subscription.product_id === productId && isLivePolarTeamSubscription(subscription, teamId)
        && isMonthlySubscription(subscription);
}

const TEAM_BILLING_LIFECYCLE_SELECT = {
    archivedAt: true, paidSeats: true, planEndsAt: true,
    memberships: { where: { role: "owner" as const }, select: { id: true }, take: 1 },
} as const;

function isTeamBillingEnded(team: Readonly<{ archivedAt: Date | null; memberships: readonly unknown[] }>) {
    return team.archivedAt !== null || team.memberships.length === 0;
}

function readLatestCancellation(reader: Pick<Tx, "teamBillingCancellation">, teamId: string) {
    return reader.teamBillingCancellation.findFirst({
        where: { teamId }, orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
        select: { id: true, completedAt: true },
    });
}

export type TeamSeatConfirmationResult =
    | Readonly<{ ok: true; outcome: "confirmed" | "already_confirmed" }>
    | Readonly<{ ok: false; reason: "request_not_ready" | "waiting_for_prior_request" | "payment_failed" | "renewal_not_agreed" | "billing_unavailable" | "provider_unavailable" | "admission_unavailable" | "member_limit_reached" }>;

/** The refusal every route gives when an owner's yes did not add the seat; null while it is added or still being added. */
export function readTeamSeatConfirmationRefusal(result: TeamSeatConfirmationResult) {
    if (result.ok || result.reason === "waiting_for_prior_request") return null;
    switch (result.reason) {
        case "payment_failed": return { status: 402, error: "payment_failed" } as const;
        case "provider_unavailable": return { status: 502, error: "provider_unavailable" } as const;
        case "billing_unavailable":
        case "renewal_not_agreed": return { status: 409, error: "team_seat_request_conflict" } as const;
        case "admission_unavailable": return { status: 409, error: "team_seat_admission_unavailable" } as const;
        case "member_limit_reached": return { status: 409, error: "team_member_limit_reached" } as const;
        case "request_not_ready": return { status: 404, error: "team_not_found" } as const;
    }
}

/** What one more seated person charges today: the rest of the paid period, or nothing while a paid seat is free. */
export function readNextTeamSeatDueNow(
    subscription: PolarUnitSubscription, input: Readonly<{ seated: number; seatAmountMinor: number; now: Date }>,
): number | undefined {
    if (!subscription.units || isPolarSubscriptionPastDue(subscription)) return undefined;
    const added = resolveTeamSubscriptionUnits(input.seated + 1) - subscription.units;
    if (added <= 0) return 0;
    const remaining = readRemainingPolarPeriodShare(subscription, input.now);
    return remaining === null ? undefined : Math.round(added * input.seatAmountMinor * remaining);
}

const readAdmissionRefusalReason = (error: Error) =>
    error instanceof TeamSeatAdmissionRefusedError && error.refusal === "team_member_limit_reached" ? "member_limit_reached" as const : "admission_unavailable" as const;

/** Polar changes no units of a plan that is set to end, so the seat goes back first. False when somebody else joined: that keeps the plan. */
async function releaseSeatOfEndingTeam(
    polar: Pick<PolarTeamClient, "changeTeamSubscriptionUnits">, paid: PolarUnitSubscription & Readonly<{ units: number }>, teamId: string,
    chargedUnits: number, offer: NonNullable<ReturnType<typeof readHostedTeamOffer>>,
): Promise<boolean> {
    if (resolveTeamSubscriptionUnits(await countActiveTeamSeats(db, teamId)) > paid.units) return false;
    try {
        await polar.changeTeamSubscriptionUnits(paid.id, paid.units, "prorate");
    } catch {
        log({ module: "billing", level: "error", teamId, subscriptionId: paid.id }, "A seat nobody took stays charged until the Team's plan ends");
        return true;
    }
    const price = selectTeamSeatPrice(offer);
    const remaining = readRemainingPolarPeriodShare(paid, new Date());
    const creditMinor = price && remaining !== null ? Math.round((chargedUnits - paid.units) * price.amountMinor * remaining) : null;
    log({ module: "billing", level: "error", teamId, subscriptionId: paid.id, creditMinor, currency: price?.currency },
        "A seat nobody took was credited, but the Team's plan ends without another bill: refund it at Polar");
    return true;
}

/** The person did not join, so the owner is asked again instead of the seat staying half added. */
async function returnTeamSeatRequestToApproval<Reason extends "payment_failed" | "renewal_not_agreed" | "member_limit_reached" | "admission_unavailable">(
    request: Readonly<{ id: string; teamId: string }>, reason: Reason,
    /** The Team was set to end before this seat, and ends again. */
    ending?: Readonly<{ paidSeats: number; env: NodeJS.ProcessEnv }>,
) {
    await inTx(async tx => {
        if (ending) await enqueueEndingTeamBillingInTx(tx, { id: request.teamId, paidSeats: ending.paidSeats }, ending.env, false);
        const returned = await tx.teamSeatRequest.updateMany({
            where: { id: request.id, status: "pending_confirmation" }, data: { status: "pending_approval" },
        });
        if (returned.count === 0) return;
        await publishTeamChangedInTx(tx, { teamId: request.teamId, discussions: "unchanged" });
        // After a refused payment Polar is unchanged. When the Home had no place, Polar may already hold the seat.
        if (reason === "payment_failed" || reason === "renewal_not_agreed") await scheduleNextTeamSeatConfirmationInTx(tx, request.teamId);
        else if (!ending) await scheduleReleasedTeamSeatInTx(tx, request.teamId);
    });
    return { ok: false, reason } as const;
}

/** Rolls the admission back, so the person is confirmed again against the current number of seats. */
class TeamSeatTakenError extends Error {}

/** Confirm Polar quantity before the membership owner publishes a seated role. */
export async function confirmPendingTeamSeatRequest(input: Readonly<{
    teamId: string;
    requestId: string;
    env: NodeJS.ProcessEnv;
    polar: Pick<PolarTeamClient, "listSubscriptionsForTeam" | "changeTeamSubscriptionUnits" | "resumeSubscription" | "cancelSubscriptionAtPeriodEnd">;
    /** False when no owner is looking: only their own yes turns the renewal of an ending plan on again. */
    mayRenew?: boolean;
}>): Promise<TeamSeatConfirmationResult> {
    const request = await db.teamSeatRequest.findUnique({ where: { id: input.requestId } });
    if (!request || request.teamId !== input.teamId || !isSeatedTeamRole(request.requestedRole)) {
        return { ok: false, reason: "request_not_ready" };
    }
    if (request.status === "confirmed") return { ok: true, outcome: "already_confirmed" };
    if (request.status !== "pending_confirmation") return { ok: false, reason: "request_not_ready" };
    const oldest = await db.teamSeatRequest.findFirst({
        where: { teamId: input.teamId, status: "pending_confirmation" },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
    });
    if (oldest?.id !== request.id) {
        // One that got stuck when Polar didn't answer is tried again now, so it doesn't hold up this one.
        await inTx(async tx => { await scheduleNextTeamSeatConfirmationInTx(tx, input.teamId); });
        return { ok: false, reason: "waiting_for_prior_request" };
    }

    const [team, pendingCancellation] = await Promise.all([
        db.team.findUnique({ where: { id: input.teamId }, select: TEAM_BILLING_LIFECYCLE_SELECT }),
        readPendingTeamBillingCancellation(db, input.teamId),
    ]);
    if (!team || isTeamBillingEnded(team) || pendingCancellation) {
        return { ok: false, reason: "billing_unavailable" };
    }
    const offer = readHostedTeamOffer(input.env);
    if (!offer) return { ok: false, reason: "billing_unavailable" };
    try {
        await inReadSnapshot(tx => assertTeamSeatRequestCanJoinInTx(tx, { requestId: request.id, env: input.env }));
    } catch (error) {
        if (error instanceof TeamSeatAdmissionRefusedError) return await returnTeamSeatRequestToApproval(request, readAdmissionRefusalReason(error));
        throw error;
    }
    let subscriptions: PolarUnitSubscription[];
    try {
        subscriptions = await input.polar.listSubscriptionsForTeam(input.teamId);
    } catch {
        return { ok: false, reason: "provider_unavailable" };
    }
    const subscription = subscriptions.find(candidate => isMonthlyTeamPlanSubscription(candidate, input.teamId, offer.polarProductId));
    if (subscription && isPolarSubscriptionPastDue(subscription)) return await returnTeamSeatRequestToApproval(request, "payment_failed");
    if (!subscription || !["active", "trialing"].includes(subscription.status) || !subscription.units) {
        return { ok: false, reason: "billing_unavailable" };
    }
    const planEndsAt = subscription.current_period_end ? new Date(subscription.current_period_end) : null;
    if (planEndsAt && Number.isNaN(planEndsAt.getTime())) return { ok: false, reason: "provider_unavailable" };
    // The same request can be confirmed twice at once; its person is one seat, whether or not they already joined.
    const desired = resolveTeamSubscriptionUnits(await countActiveTeamSeats(db, input.teamId, request.accountId) + 1);
    const current = { ...subscription, units: subscription.units };
    // An ending plan needs no change at Polar for a seat it already paid for, and it still ends.
    const keepsPlan = subscription.cancel_at_period_end === true && current.units < desired;
    if (keepsPlan && input.mayRenew === false) return await returnTeamSeatRequestToApproval(request, "renewal_not_agreed");
    let confirmedUnits = current.units;
    try {
        if (keepsPlan || !subscription.cancel_at_period_end) {
            // A new seat is paid for when it starts; otherwise ending the plan before the next bill would leave it unpaid.
            confirmedUnits = await changeKeptPolarSubscription(input.polar, subscription, () => syncPolarSubscriptionUnits(
                { changeSubscriptionUnits: input.polar.changeTeamSubscriptionUnits },
                current,
                subscription.pending_update?.units != null ? desired : Math.max(current.units, desired),
                true,
                "invoice",
            ));
        }
    } catch (error) {
        if (error instanceof PolarRequestError && error.status === 402) return await returnTeamSeatRequestToApproval(request, "payment_failed");
        return { ok: false, reason: "provider_unavailable" };
    }
    if (confirmedUnits < desired) return { ok: false, reason: "provider_unavailable" };

    let result: Awaited<ReturnType<typeof finalizeConfirmedTeamSeatRequestInTx>>;
    try {
        result = await inTx(async tx => {
            const finalized = await finalizeConfirmedTeamSeatRequestInTx(tx, {
                requestId: request.id, teamId: input.teamId,
                accountId: request.accountId, requestedRole: request.requestedRole, env: input.env,
            });
            if (finalized.outcome === "already_confirmed") return finalized;
            // Membership finalization holds the Team lock through quantity publication.
            // Another approval can take the seat this one was given while Polar answered.
            if (await countActiveTeamSeats(tx, input.teamId) > confirmedUnits) throw new TeamSeatTakenError();
            await supersedeBillingReconcileEpochInTx(tx, teamCustomerId(input.teamId));
            await writeTeamPlanStateInTx(tx, input.teamId, {
                paidSeats: confirmedUnits, planEndsAt, planVoiceBillingBlocked: false,
                planCancellationScheduled: subscription.cancel_at_period_end === true && !keepsPlan,
            });
            // Filling a seat the Team already paid for changes this person's plan, not the Team's.
            await markAccountChangedForPlanInTx(tx, request.accountId);
            await scheduleNextTeamSeatConfirmationInTx(tx, input.teamId);
            return finalized;
        });
    } catch (error) {
        if (error instanceof TeamSeatTakenError) return await confirmPendingTeamSeatRequest({ ...input, mayRenew: keepsPlan });
        if (error instanceof Error && error.message.startsWith("team_seat_request_")) {
            const endsWithoutSeat = keepsPlan && await releaseSeatOfEndingTeam(input.polar, current, input.teamId, confirmedUnits, offer);
            return await returnTeamSeatRequestToApproval(request, readAdmissionRefusalReason(error), endsWithoutSeat ? { paidSeats: current.units, env: input.env } : undefined);
        }
        throw error;
    }
    return { ok: true, outcome: result.outcome };
}

type TeamBillingReconcileInput = Readonly<{
    env: NodeJS.ProcessEnv;
    polar: Omit<PolarTeamClient, "prepareTeamCustomer" | "createTeamCheckout" | "createTeamCustomerSession" | "resumeSubscription"> & Partial<Pick<PolarClient, 'listSubscriptionsForRef' | keyof PolarReferralDiscountClient>>;
    revenueCat?: RevenueCatClient | null;
    membershipChanged?: boolean;
    paidCheckout?: PaidPolarCheckout;
}>;

/**
 * A verified event or checkout identifies the Team. Re-read Polar before granting any paid state.
 * Orders only feed the revenue ledger and prove a new checkout, so a failed order read doesn't stop the seats from
 * settling; it is still reported, and Polar or the daily sweep then delivers the payment again.
 */
export async function reconcileTeamBilling(teamId: string, input: TeamBillingReconcileInput) {
    let ordersFailure: PolarRequestError | undefined;
    const result = await reconcileTeamSubscription(teamId, input, async () => {
        try {
            return await input.polar.listOrdersForTeam?.(teamId) ?? [];
        } catch (error) {
            if (input.paidCheckout || !(error instanceof PolarRequestError)) throw error;
            ordersFailure = error;
            return [];
        }
    });
    if (ordersFailure) throw ordersFailure;
    return result;
}

async function reconcileTeamSubscription(
    teamId: string, input: TeamBillingReconcileInput, listOrders: () => Promise<PolarOrder[]>,
) {
    const team = await db.team.findUnique({
        where: { id: teamId }, select: TEAM_BILLING_LIFECYCLE_SELECT,
    });
    if (!team || (input.membershipChanged && team.paidSeats === 0)) return;
    const previousCancellation = await readLatestCancellation(db, teamId);
    if (previousCancellation && previousCancellation.completedAt === null) {
        await processTeamBillingCancellation({ id: previousCancellation.id, teamId }, input.polar);
        return;
    }

    const offer = readHostedTeamOffer(input.env);
    const ended = isTeamBillingEnded(team);
    if (!ended && !offer) return;

    const ref = teamCustomerId(teamId);
    const epoch = ended ? null : await inTx(async tx => {
        await acquireTeamMutationLockInTx(tx, teamId);
        return issueBillingReconcileEpochInTx(tx, ref);
    }, { transactionClass: "billing.team-reconcile-issue", isolationLevel: "ReadCommitted" });
    const [subscriptions, orders] = await Promise.all([
        input.polar.listSubscriptionsForTeam(teamId),
        isServerFeatureEnabledForRequest('plans', input.env) ? listOrders() : [],
    ]);
    const checkoutOrder = input.paidCheckout && findTeamPolarCheckoutOrder(input.paidCheckout, teamId, orders);
    if (input.paidCheckout && !checkoutOrder) return;
    const customer = provePolarCustomer(ref, { checkout: input.paidCheckout, subscriptions, orders });
    const referrers = await recordVerifiedPolarTeamOrders(teamId, orders, input.env, ended ? undefined : offer?.polarProductId, customer);
    await removeRevokedPolarReferralCredits(input.polar, orders.flatMap(order =>
        order.metadata?.team_id === teamId && isReversedPolarReferralOrder(order) ? [order.id] : []));
    if (ended) {
        if (!subscriptions.some(subscription => isLivePolarTeamSubscription(subscription, teamId))) return;
        // A checkout opened before the lifecycle ended can still settle at Polar.
        // Confirm that the Team still ended, then reuse the existing outbox owner.
        const intent = await inTx(async tx => {
            await acquireTeamMutationLockInTx(tx, teamId);
            const current = await tx.team.findUnique({ where: { id: teamId }, select: TEAM_BILLING_LIFECYCLE_SELECT });
            return current && isTeamBillingEnded(current) ? enqueueTeamBillingCancellationInTx(tx, teamId, true) : null;
        }, { transactionClass: "billing.team-cancellation.late-checkout", isolationLevel: "ReadCommitted" });
        if (intent) await processTeamBillingCancellation(intent, input.polar);
        return;
    }
    if (!offer || epoch === null) return;

    const applyProjection = (apply: (tx: Tx) => Promise<void>) => inTx(async tx => {
        const recheck = await acquireTeamMutationAccountAdmissionInTx(tx, { teamId, accountIds: [], intent: "exclusive" });
        await acquireTeamMutationLockInTx(tx, teamId);
        await recheck();
        const currentCancellation = await readLatestCancellation(tx, teamId);
        // A cancellation admitted while Polar answered wins over this stale projection.
        if (currentCancellation?.id !== previousCancellation?.id
            || currentCancellation?.completedAt?.getTime() !== previousCancellation?.completedAt?.getTime()) return false;
        if (!await acceptBillingReconcileEpochInTx(tx, ref, epoch)) return false;
        await apply(tx);
        return true;
    }, { transactionClass: "billing.team-reconcile", isolationLevel: "ReadCommitted" });

    if (referrers?.length) {
        const plans = readPlansConfig(input.env);
        if (plans.ok && plans.config) {
            const polarReferrers = new Map(referrers.filter(({ source }) => source === 'polar').map(({ id }) => [id, null]));
            await schedulePolarReferralCreditsForRenewal(input.polar, plans.config, polarReferrers, input.env);
            if (input.revenueCat) {
                const playReferrers = new Map(referrers.filter(({ source }) => source === 'play').map(({ id }) => [id, null]));
                await schedulePlayReferralCredits(input.revenueCat, plans.config, playReferrers, new Date());
            }
        }
    }
    const monthlySubscriptions = subscriptions.filter(candidate => isMonthlyTeamPlanSubscription(candidate, teamId, offer.polarProductId));
    const [subscription] = monthlySubscriptions;
    if (checkoutOrder && (!subscription || checkoutOrder.subscription_id !== subscription.id)) return;
    if (!subscription) {
        // Keep the last purchased quantity for Team history and storage grace.
        const endedAt = latestDate(subscriptions.filter(candidate => candidate.product_id === offer.polarProductId)
            .map(candidate => candidate.ended_at ? new Date(candidate.ended_at) : null));
        await applyProjection(async tx => endTeamPlanInTx(tx, teamId, await readTransactionDatabaseTime(tx), endedAt));
        return;
    }

    const periodEnd = subscription.current_period_end ? new Date(subscription.current_period_end) : null;
    if (!subscription.units || (periodEnd && Number.isNaN(periodEnd.getTime()))) {
        throw new PolarRequestError("Invalid Polar Team subscription facts", null);
    }
    const seated = resolveTeamSubscriptionUnits(await countActiveTeamSeats(db, teamId));
    // Only an increase beyond the seats already paid for can be a pending seat whose answer was lost.
    const pendingConfirmation = subscription.units === seated + 1 && subscription.units > team.paidSeats
        ? await db.teamSeatRequest.findFirst({ where: { teamId, status: "pending_confirmation" }, select: { id: true } })
        : null;
    const quantityClient = { changeSubscriptionUnits: input.polar.changeTeamSubscriptionUnits };
    let paidSeats: number | undefined = subscription.units;
    if (pendingConfirmation) {
        // A lost response can leave the pending seat at Polar before membership admission.
        // Keep the paid-seat projection at the last admitted quantity.
        paidSeats = undefined;
    } else if (!subscription.cancel_at_period_end) {
        const admittedUnits = Math.max(seated, team.paidSeats);
        const hasUnpublishedIncrease = team.paidSeats > 0 && subscription.units === admittedUnits + 1;
        const current = hasUnpublishedIncrease
            ? { ...subscription, units: await syncPolarSubscriptionUnits(
                quantityClient, { ...subscription, units: subscription.units }, admittedUnits,
            ), pending_update: null }
            : { ...subscription, units: subscription.units };
        // Reductions for seats the Team already admitted still take effect at renewal.
        paidSeats = await syncPolarSubscriptionUnits(quantityClient, current, seated, true);
    }
    // Never write `planEndsAt = null` on `past_due`: keep the period end (or `now` if absent)
    // so an unpaid Team cannot stay entitled forever and downgrades cleanly after grace.
    // An active Team that schedules cancellation keeps its paid Voice until that period ends.
    const pastDue = isPolarSubscriptionPastDue(subscription);
    const planEndsAt = periodEnd ?? (pastDue ? new Date() : null);
    const subscriberTerms = monthlySubscriptions.flatMap(candidate => {
        if (!isOccupyingPolarSubscription(candidate.status)) return [];
        const endsAt = candidate.current_period_end ? new Date(candidate.current_period_end) : null;
        return endsAt && !Number.isFinite(endsAt.getTime()) ? [] : [{ planId: TEAM_SUBSCRIBER_OFFER_ID, endsAt }];
    });
    const paying = subscription.status !== "trialing";
    const paid = { plan: paying ? { planId: TEAM_SUBSCRIBER_OFFER_ID,
        startedAt: subscription.started_at ? new Date(subscription.started_at) : null } : null, endedAt: null };
    return await applyProjection(async tx => {
        await writeSubscriberTermsInTx(tx, "team", teamId, subscriberTerms, paid, new Date());
        await writeTeamPlanStateInTx(tx, teamId, { ...(paidSeats !== undefined && { paidSeats }), planEndsAt,
            planVoiceBillingBlocked: pastDue, planCancellationScheduled: subscription.cancel_at_period_end === true });
        await scheduleNextTeamSeatConfirmationInTx(tx, teamId);
    });
}
