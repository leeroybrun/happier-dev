import { normalizeVerifiedEmail } from "@happier-dev/protocol/auth/verifiedEmail";
import { PlanCapacityReachedV1Schema } from "@happier-dev/protocol/plans/accountPlanV1";
import {
    TEAM_BILLING_CANCEL_ACTION_ID_V1, TEAM_BILLING_CHECKOUT_PATH, TEAM_BILLING_PORTAL_PATH,
    TEAM_SEAT_REQUEST_DECIDE_ACTION_ID_V1, TEAM_SEATS_GET_ACTION_ID_V1,
    TeamBillingCancellationV1Schema, TeamBillingCheckoutRequestV1Schema, TeamBillingCheckoutV1Schema, TeamBillingReceiptEmailErrorV1Schema, TeamErrorV1Schema, TeamRefInputV1Schema,
    TeamSeatPaymentFailedV1Schema, TeamSeatRequestDecisionInputV1Schema, TeamSeatRequestDecisionResultV1Schema,
    TeamSeatsV1Schema, teamErrorHttpStatusV1,
} from "@happier-dev/protocol/teams";
import { z } from "zod/mini";

import { ACCOUNT_DISPLAY_PROFILE_SELECT, projectAccountDisplayProfileV1 } from "@/app/account/profile/accountDisplayProfile";
import { readOnlyVerifiedMailboxInTx } from "@/app/auth/verifiedMailboxEvidence";
import { homeDomainActionPathForMethod } from "@/app/api/routes/actions/homeDomainActionRoute";
import type { Fastify } from "@/app/api/types";
import { PresentUserRequiredResponseSchema, requirePresentUser } from "@/app/api/utils/requirePresentUser";
import { readPlansFeatureEnv } from "@/app/features/catalog/readFeatureEnv";
import { isServerFeatureEnabledForRequest, readHomeEffectiveEnv } from "@/app/features/catalog/serverFeatureGate";
import { readPlansConfig } from "@/app/plans/plansConfig";
import {
    acquireTeamMutationLockInTx,
    qualifyTeamOperationAuthenticationInTx,
    readTeamOperationAuthenticationFromRequest,
    resolveTeamActorContextInTx,
    type TeamOperationAuthenticationContext,
} from "@/app/teams/actorContext";
import { acquireAccountChangePublicationLocksInTx } from "@/app/changes/markAccountChanged";
import { selectHostedTeamSeatPrice } from "@/app/plans/teamSeatPrice";
import { hasActiveTeamPlan, hasPaidTeamSeats, readHostedTeamOffer } from "@/app/teams/memberships/teamGrowth";
import { createTeamRouteApp } from "@/app/teams/teamRouteApp";
import { publishTeamReadersChangedInTx } from "@/app/teams/teamChanges";
import { inReadSnapshot, inTx, type Tx } from "@/storage/inTx";
import { readTransactionDatabaseTime } from "@/storage/transactionDatabaseTime";

import { PolarRequestError, type PolarTeamClient } from "./polarClient";
import { isWebPlanReturnUrl, parsePlanReturnUrl } from "@/app/plans/planReturnUrl";
import { readAccountReferral } from "./accountReferralAttribution";
import { preparePolarCustomerFirstMonthDiscount, type PolarCustomerFirstMonthClient } from './customerReferralEligibility';
import { isPolarSubscriptionPastDue } from "./billingFacts";
import { confirmPendingTeamSeatRequest, readNextTeamSeatDueNow, readTeamSeatConfirmationRefusal } from "./reconcileTeamBilling";
import { enqueueTeamBillingCancellationInTx, processTeamBillingCancellation, readLivePolarTeamSubscriptions, readPendingTeamBillingCancellation } from "./teamBillingCancellation";
import { readSubscriberIntakeInTx, TEAM_SUBSCRIBER_OFFER_ID } from "./subscriberIntake";
import { countActiveTeamSeats, resolveTeamSubscriptionUnits, scheduleReleasedTeamSeatInTx } from "./teamSeats";

const TEAM_BILLING_FAILURES = {
    400: TeamErrorV1Schema,
    403: TeamErrorV1Schema,
    404: TeamErrorV1Schema,
    409: TeamErrorV1Schema,
    503: TeamErrorV1Schema,
} as const;

export async function qualifyTeamBillingOwnerInTx(tx: Tx, input: Readonly<{
    teamId: string;
    actorAccountId: string;
    authentication: TeamOperationAuthenticationContext;
}>) {
    const context = await resolveTeamActorContextInTx(tx, input);
    if (!context?.teamCapabilities.viewTeam) return { ok: false, error: "team_not_found" } as const;
    if (!context.teamCapabilities.manageOwners) return { ok: false, error: "team_forbidden" } as const;
    const qualified = await qualifyTeamOperationAuthenticationInTx(tx, { context, ...input.authentication });
    return qualified.ok ? { ok: true as const, team: context.team } : qualified;
}

async function readTeamBillingOfferInTx(
    tx: Tx,
    team: Readonly<{ paidSeats: number; planEndsAt: Date | null; autoApproveSeats: boolean }>,
    env: NodeJS.ProcessEnv,
    canVerifyCheckout: boolean,
) {
    const offer = readHostedTeamOffer(env);
    if (!offer) return null;
    const now = await readTransactionDatabaseTime(tx);
    const active = hasActiveTeamPlan(team, now);
    const maxMembers = readPlansFeatureEnv(env).teamsMaxMembers;
    const price = selectHostedTeamSeatPrice(offer, canVerifyCheckout);
    const checkoutConfigured = !active && price !== null
        && (maxMembers === null || maxMembers > offer.freeSeats);
    const intakeFull = checkoutConfigured && (await readSubscriberIntakeInTx(tx, [{
        kind: "team", planId: TEAM_SUBSCRIBER_OFFER_ID, cap: offer.maxActiveSubscribers,
    }], now)).team === true;
    return { offer, price, active, freeSeats: active ? 0 : offer.freeSeats, paidSeats: active ? team.paidSeats : 0,
        autoApproveSeats: team.autoApproveSeats, checkoutConfigured, intakeFull };
}

export function registerTeamBillingRoutes(
    app: Fastify,
    input: Readonly<{
        env?: NodeJS.ProcessEnv;
        polar: PolarTeamClient;
        customerReferralPolar?: PolarCustomerFirstMonthClient;
        canVerifyCheckout: boolean;
    }>,
): void {
    const teams = createTeamRouteApp(app, { env: input.env });
    teams.post(homeDomainActionPathForMethod(TEAM_BILLING_CANCEL_ACTION_ID_V1, "POST"), {
        preHandler: app.authenticate,
        config: { allowAdmittedRemoteMcpAction: true },
        attachValidation: true,
        schema: {
            body: TeamRefInputV1Schema,
            response: { 200: TeamBillingCancellationV1Schema, ...TEAM_BILLING_FAILURES },
        },
    }, async (request, reply) => {
        if (request.validationError) return reply.code(400).send({ error: "invalid_team_input" });
        const env = await readHomeEffectiveEnv({ env: input.env, request });
        if (!isServerFeatureEnabledForRequest("plans", env)) return reply.code(503).send({ error: "teams_unavailable" });
        const { teamId } = request.body;
        const admission = await inTx(async tx => {
            await acquireAccountChangePublicationLocksInTx(tx, [request.userId], { includeSingleAccount: true, intent: "exclusive" });
            await acquireTeamMutationLockInTx(tx, teamId);
            const qualified = await qualifyTeamBillingOwnerInTx(tx, {
                teamId, actorAccountId: request.userId, authentication: readTeamOperationAuthenticationFromRequest(request, env),
            });
            return qualified.ok ? { ok: true as const, intent: await enqueueTeamBillingCancellationInTx(tx, teamId, false) } : qualified;
        }, { transactionClass: "billing.team-cancellation.admit", isolationLevel: "ReadCommitted" });
        if (!admission.ok) return reply.code(teamErrorHttpStatusV1(admission.error)).send({ error: admission.error });
        return reply.send({ status: await processTeamBillingCancellation(admission.intent, input.polar) });
    });
    teams.post(TEAM_BILLING_PORTAL_PATH, {
        preHandler: [app.authenticate, requirePresentUser],
        schema: {
            params: z.pick(TeamRefInputV1Schema, { teamId: true }),
            response: {
                200: TeamBillingCheckoutV1Schema,
                ...TEAM_BILLING_FAILURES,
                403: z.union([TeamErrorV1Schema, PresentUserRequiredResponseSchema]),
                404: z.union([TeamErrorV1Schema, z.strictObject({ error: z.literal("customer_not_found") })]),
                502: z.strictObject({ error: z.literal("provider_unavailable") }),
            },
        },
    }, async (request, reply) => {
        const env = await readHomeEffectiveEnv({ env: input.env, request });
        if (!isServerFeatureEnabledForRequest("plans", env)) return reply.code(503).send({ error: "teams_unavailable" });
        const { teamId } = request.params;
        const qualified = await inReadSnapshot(tx => qualifyTeamBillingOwnerInTx(tx, {
            teamId, actorAccountId: request.userId, authentication: readTeamOperationAuthenticationFromRequest(request, env),
        }));
        if (!qualified.ok) return reply.code(teamErrorHttpStatusV1(qualified.error)).send({ error: qualified.error });
        try {
            const url = await input.polar.createTeamCustomerSession(teamId);
            return reply.header("cache-control", "no-store").send({ url });
        } catch (error) {
            if (!(error instanceof PolarRequestError)) throw error;
            if (error.status === 404) return reply.code(404).send({ error: "customer_not_found" });
            return reply.code(502).send({ error: "provider_unavailable" });
        }
    });
    teams.post(homeDomainActionPathForMethod(TEAM_SEAT_REQUEST_DECIDE_ACTION_ID_V1, "POST"), {
        preHandler: app.authenticate,
        config: { allowAdmittedRemoteMcpAction: true },
        attachValidation: true,
        schema: {
            body: TeamSeatRequestDecisionInputV1Schema,
            response: {
                200: TeamSeatRequestDecisionResultV1Schema,
                ...TEAM_BILLING_FAILURES,
                402: TeamSeatPaymentFailedV1Schema,
                502: z.strictObject({ error: z.literal("provider_unavailable") }),
            },
        },
    }, async (request, reply) => {
        if (request.validationError) return reply.code(400).send({ error: "invalid_team_input" });
        const env = await readHomeEffectiveEnv({ env: input.env, request });
        if (!isServerFeatureEnabledForRequest("plans", env)) return reply.code(503).send({ error: "teams_unavailable" });
        const { teamId, requestId, decision } = request.body;
        const decided = await inTx(async tx => {
            const qualified = await qualifyTeamBillingOwnerInTx(tx, {
                teamId, actorAccountId: request.userId,
                authentication: readTeamOperationAuthenticationFromRequest(request, env),
            });
            if (!qualified.ok) return qualified;
            const seatRequest = await tx.teamSeatRequest.findUnique({
                where: { id: requestId }, select: { teamId: true, accountId: true, status: true },
            });
            if (!seatRequest || seatRequest.teamId !== teamId || seatRequest.status === "cancelled") {
                return { ok: false, error: "team_not_found" } as const;
            }
            if (decision === "reject") {
                if (seatRequest.status === "confirmed") return { ok: false, error: "team_seat_request_conflict" } as const;
                // Take the requester's Account lock before writing the request, in confirmation order.
                await acquireAccountChangePublicationLocksInTx(tx, [seatRequest.accountId], {
                    includeSingleAccount: true, intent: "exclusive",
                });
                const declined = await tx.teamSeatRequest.updateMany({
                    where: { id: requestId, status: { in: ["pending_approval", "pending_confirmation"] } },
                    data: { status: "cancelled" },
                });
                if (declined.count === 0) {
                    const now = await tx.teamSeatRequest.findUnique({ where: { id: requestId }, select: { status: true } });
                    if (now?.status === "confirmed") return { ok: false, error: "team_seat_request_conflict" } as const;
                    return { ok: false, error: "team_not_found" } as const;
                }
                if (seatRequest.status === "pending_confirmation") await scheduleReleasedTeamSeatInTx(tx, teamId);
                await publishTeamReadersChangedInTx(tx, { teamId, accountIds: [seatRequest.accountId] });
                return { ok: true, status: "cancelled" } as const;
            }
            if (seatRequest.status === "confirmed") return { ok: true, status: "confirmed" } as const;
            if (seatRequest.status === "pending_approval") {
                // The request can be corrected or withdrawn at the same moment; this yes was for what the owner saw.
                const approved = await tx.teamSeatRequest.updateMany({
                    where: { id: requestId, status: "pending_approval" }, data: { status: "pending_confirmation" },
                });
                if (approved.count === 0) {
                    // Another owner's yes at the same moment is the same yes.
                    const now = await tx.teamSeatRequest.findUnique({ where: { id: requestId }, select: { status: true } });
                    if (now?.status !== "pending_confirmation" && now?.status !== "confirmed") {
                        return { ok: false, error: "team_seat_request_conflict" } as const;
                    }
                }
            }
            return { ok: true, status: "pending_confirmation" } as const;
        });
        if (!decided.ok) return reply.code(teamErrorHttpStatusV1(decided.error)).send({ error: decided.error });
        if (decided.status !== "pending_confirmation") return reply.send({ requestId, status: decided.status });
        const confirmed = await confirmPendingTeamSeatRequest({ teamId, requestId, env, polar: input.polar });
        const refusal = readTeamSeatConfirmationRefusal(confirmed);
        if (refusal?.status === 402) return reply.code(402).send({ error: refusal.error });
        if (refusal?.status === 502) return reply.code(502).send({ error: refusal.error });
        if (refusal) return reply.code(refusal.status).send({ error: refusal.error });
        return reply.send({ requestId, status: confirmed.ok ? "confirmed" : "pending_confirmation" });
    });
    teams.post(homeDomainActionPathForMethod(TEAM_SEATS_GET_ACTION_ID_V1, "POST"), {
        preHandler: app.authenticate,
        config: { allowAdmittedRemoteMcpAction: true },
        attachValidation: true,
        schema: {
            body: TeamRefInputV1Schema,
            response: { 200: TeamSeatsV1Schema, ...TEAM_BILLING_FAILURES },
        },
    }, async (request, reply) => {
        if (request.validationError) return reply.code(400).send({ error: "invalid_team_input" });
        const env = await readHomeEffectiveEnv({ env: input.env, request });
        if (!isServerFeatureEnabledForRequest("plans", env)) return reply.code(503).send({ error: "teams_unavailable" });
        const { teamId } = request.body;
        const supporterEnabled = isServerFeatureEnabledForRequest("supporter", env);
        const result = await inReadSnapshot(async tx => {
            const qualified = await qualifyTeamBillingOwnerInTx(tx, {
                teamId, actorAccountId: request.userId, authentication: readTeamOperationAuthenticationFromRequest(request, env),
            });
            if (!qualified.ok) return qualified;
            const billing = await readTeamBillingOfferInTx(tx, qualified.team, env, input.canVerifyCheckout);
            if (!billing) return { ok: false, error: "teams_unavailable" } as const;
            const cancellationPending = Boolean(await readPendingTeamBillingCancellation(tx, teamId));
            const roles = await tx.teamMembership.groupBy({
                by: ["role"],
                where: { teamId, status: "active" },
                _count: { _all: true },
            });
            const requests = await tx.teamSeatRequest.findMany({
                where: { teamId, status: { in: ["pending_approval", "pending_confirmation"] } },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                select: { id: true, accountId: true, requestedRole: true, status: true, createdAt: true,
                    account: { select: ACCOUNT_DISPLAY_PROFILE_SELECT } },
            });
            const pendingRequests = requests.flatMap(row =>
                row.requestedRole !== "guest" && (row.status === "pending_approval" || row.status === "pending_confirmation")
                    ? [{ id: row.id, accountId: row.accountId, requestedRole: row.requestedRole,
                        status: row.status, createdAt: row.createdAt.toISOString(),
                        profile: projectAccountDisplayProfileV1(row.account, supporterEnabled) }] : []);
            const monthly = billing.price;
            return {
                ok: true,
                active: billing.active,
                cancellationPending,
                hadPaidSeats: hasPaidTeamSeats(qualified.team),
                planEndsAt: hasPaidTeamSeats(qualified.team) ? qualified.team.planEndsAt : null,
                planCancellationScheduled: qualified.team.planCancellationScheduled === true,
                checkoutConfigured: billing.checkoutConfigured,
                intakeFull: billing.intakeFull,
                seats: {
                    freeSeats: billing.freeSeats,
                    paidSeats: billing.paidSeats,
                    autoApproveSeats: billing.autoApproveSeats,
                    pendingRequests,
                    monthlyPrice: monthly ? { amountMinor: monthly.amountMinor, currency: monthly.currency } : null,
                    activeMemberCount: roles.reduce((count, row) => count + row._count._all, 0),
                    activeGuestCount: roles.find((row) => row.role === "guest")?._count._all ?? 0,
                },
            } as const;
        });
        if (!result.ok) return reply.code(teamErrorHttpStatusV1(result.error)).send({ error: result.error });
        const subscriptions = await readLivePolarTeamSubscriptions(input.polar, teamId).catch((error: unknown) => {
            if (error instanceof PolarRequestError) return null;
            throw error;
        });
        const hasObligation = subscriptions === null ? result.active : subscriptions.length > 0;
        // While Polar can't be read, the Team's last known state answers: an ending plan must not look renewed.
        const scheduled = hasObligation && (subscriptions === null ? result.planCancellationScheduled
            : subscriptions.every(subscription => subscription.cancel_at_period_end === true));
        const eligibleForCheckout = subscriptions !== null && result.checkoutConfigured && !hasObligation && !result.cancellationPending;
        const { activeMemberCount, activeGuestCount, monthlyPrice } = result.seats;
        const [subscription] = subscriptions ?? [];
        const nextSeatDueNowMinor = subscription && monthlyPrice ? readNextTeamSeatDueNow(subscription, {
            seated: activeMemberCount - activeGuestCount, seatAmountMinor: monthlyPrice.amountMinor, now: new Date(),
        }) : undefined;
        // Every paid period runs out before the Team loses its plan.
        const periodEnds = (subscriptions ?? []).map(item => Date.parse(item.current_period_end ?? ""));
        const periodEndsAt = periodEnds.length > 0 ? Math.max(...periodEnds)
            : subscriptions === null || !result.active ? result.planEndsAt?.getTime() ?? Number.NaN : Number.NaN;
        return reply.send({
            ...result.seats,
            ...(nextSeatDueNowMinor !== undefined && { nextSeatDueNowMinor }),
            checkoutAvailable: eligibleForCheckout && !result.intakeFull,
            ...(eligibleForCheckout && result.intakeFull ? { full: true as const } : {}),
            billingActions: {
                portalAvailable: result.hadPaidSeats || hasObligation,
                cancellationAvailable: result.cancellationPending || (hasObligation && !scheduled),
                cancellationPending: result.cancellationPending,
                cancellationScheduled: scheduled,
                ...(Number.isNaN(periodEndsAt) ? {} : { periodEndsAt: new Date(periodEndsAt).toISOString() }),
                ...(subscriptions?.some(isPolarSubscriptionPastDue) ? { paymentOverdue: true as const } : {}),
            },
        });
    });
    teams.post(TEAM_BILLING_CHECKOUT_PATH, {
        preHandler: app.authenticate,
        schema: {
            params: z.pick(TeamRefInputV1Schema, { teamId: true }),
            body: z.nullish(TeamBillingCheckoutRequestV1Schema),
            response: {
                200: TeamBillingCheckoutV1Schema,
                ...TEAM_BILLING_FAILURES,
                409: z.union([TeamErrorV1Schema, z.strictObject({ error: z.literal("checkout_unavailable") }), PlanCapacityReachedV1Schema,
                    TeamBillingReceiptEmailErrorV1Schema]),
                502: z.strictObject({ error: z.literal("provider_unavailable") }),
            },
        },
    }, async (request, reply) => {
        const env = await readHomeEffectiveEnv({ env: input.env, request });
        if (!isServerFeatureEnabledForRequest("plans", env)) return reply.code(503).send({ error: "teams_unavailable" });
        const { teamId } = request.params;
        const given = request.body?.receiptEmail === undefined ? null : normalizeVerifiedEmail(request.body.receiptEmail);
        if (given === null && request.body?.receiptEmail !== undefined) return reply.code(409).send({ error: "receipt_email_refused" });
        const admission = await inReadSnapshot(async tx => {
            const qualified = await qualifyTeamBillingOwnerInTx(tx, {
                teamId, actorAccountId: request.userId, authentication: readTeamOperationAuthenticationFromRequest(request, env),
            });
            if (!qualified.ok) return qualified;
            const snapshotEnv = await readHomeEffectiveEnv({ env: input.env, tx });
            const billing = await readTeamBillingOfferInTx(tx, qualified.team, snapshotEnv, input.canVerifyCheckout);
            if (!billing?.checkoutConfigured) return null;
            if (await readPendingTeamBillingCancellation(tx, teamId)) return null;
            if (billing.intakeFull) return { error: "plan_capacity_reached" } as const;
            const activeSeats = await countActiveTeamSeats(tx, teamId);
            return { productId: billing.offer.polarProductId, units: resolveTeamSubscriptionUnits(activeSeats), price: billing.price,
                teamName: qualified.team.name, verifiedEmail: (await readOnlyVerifiedMailboxInTx(tx, request.userId))?.address ?? null };
        });
        if (!admission) return reply.code(409).send({ error: "checkout_unavailable" });
        if (admission.error !== undefined) {
            if (admission.error === "plan_capacity_reached") return reply.code(409).send({ error: admission.error });
            const status = teamErrorHttpStatusV1(admission.error);
            return reply.code(status).send({ error: admission.error });
        }
        try {
            if ((await readLivePolarTeamSubscriptions(input.polar, teamId)).length > 0) {
                return reply.code(409).send({ error: "checkout_unavailable" });
            }
            const customer = await input.polar.prepareTeamCustomer({ teamId, teamName: admission.teamName,
                typedEmail: given?.address ?? null, verifiedEmail: admission.verifiedEmail });
            if (customer !== "ready") return reply.code(409).send({ error: customer });
            const origin = parsePlanReturnUrl(request.headers.origin ?? "");
            const affonsoReferral = origin && isWebPlanReturnUrl(origin) ? await readAccountReferral(request.userId) : null;
            const { productId, units, price } = admission;
            const plans = readPlansConfig(env);
            const discountId = !affonsoReferral && input.customerReferralPolar && plans.ok && plans.config && price
                ? await preparePolarCustomerFirstMonthDiscount(input.customerReferralPolar, plans.config, {
                    accountId: request.userId, teamId, productId, amountMinor: price.amountMinor * units, currency: price.currency,
                }) : undefined;
            const checkout = await input.polar.createTeamCheckout({ productId, units, teamId, billingAccountId: request.userId,
                customerIp: request.ip, affonsoReferral: affonsoReferral ?? undefined, discountId });
            return reply.send(checkout);
        } catch (error) {
            if (error instanceof PolarRequestError) return reply.code(502).send({ error: "provider_unavailable" });
            throw error;
        }
    });
}
