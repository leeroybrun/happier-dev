import { createHmac, randomUUID } from "node:crypto";

import { TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1 } from "@happier-dev/protocol/changes";
import { HAPPIER_CLOUD_PLANS_CONFIG_V1 } from "@happier-dev/protocol/plans/happierCloudPlansCatalog";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { createAuthenticatedTestApp } from "@/app/api/testkit/sqliteFastify";
import { registerAccountPlanRoute } from "@/app/plans/registerAccountPlanRoute";
import { registerTeamInvitationRoutes } from "@/app/teams/invitations/registerTeamInvitationRoutes";
import { registerTeamMemberRoutes } from "@/app/teams/memberships/registerTeamMemberRoutes";
import { registerTeamRoutes } from "@/app/teams/registerTeamRoutes";
import { db } from "@/storage/db";
import type { Tx } from "@/storage/inTx";
import { createDatabaseIntegrationHarness } from "@/testkit/databaseIntegrationHarness";
import { logger } from "@/utils/logging/log";

import { startBillingReconciliationWorker } from "./billingReconciliationWorker";
import { isPolarOrderOfCustomer, provePolarCustomer } from "./polarCheckoutReceipt";
import { createPolarClient, teamCustomerId } from "./polarClient";
import { billingRoutes } from "./registerBillingRoutes";

const productId = "34c6bbff-168b-45a7-a383-d9a54ea1cdad";
const managedServersProductId = "7d0a6a0e-6f43-4a53-9e0a-0f1b7a0c9d11";
const serverMonitorsProductId = "7d0a6a0e-6f43-4a53-9e0a-0f1b7a0c9d12";
const signingKey = Buffer.from("team-journey-webhook-signing-key");
const DAY_MS = 86_400_000;
const PERIOD_MS = 30 * DAY_MS;
const SEAT_CENTS = 2400;

type Charge = Readonly<{ reason: string; amount: number; paid: boolean }>;
type Subscription = {
    id: string; teamId: string; status: string; units: number; pendingUnits: number | null;
    start: number; end: number; cancelAtPeriodEnd: boolean; payerId: string; startedAt: number; endedAt: number | null;
};
type Customer = { readonly id: string; readonly externalId: string; email: string; readonly team: boolean; readonly name: string | null };
type Order = Charge & Readonly<{ id: string; teamId: string; subscriptionId: string; checkoutId: string | null; createdAt: number; payerId: string }>;

/**
 * Polar as the Team flow sees it. The rules follow Polar's own subscription service: an ending
 * subscription refuses unit changes, `invoice` charges the rest of the period or changes nothing,
 * and `prorate` (the organization default) puts that amount on the next bill.
 */
function createPolarSimulator() {
    const checkouts = new Map<string, { teamId: string; payerId: string; units: number; paid: boolean }>();
    /** One individual customer per e-mail; a customer of type team only names its owner's e-mail. */
    const customers: Customer[] = [];
    /** Customers with a running plan of their own: the organization allows one running subscription per customer. */
    const personalPlans = new Set<string>();
    /** Always-On extras a person pays for themselves. */
    const extras: { id: string; accountId: string; productId: string; units: number; status: string; start: number; end: number }[] = [];
    let openExtraCheckout: { accountId: string; productId: string; units: number } | null = null;
    const personalOrders: { id: string; accountId: string; customerId: string }[] = [];
    const customerOf = (externalId: string) => customers.find(item => item.externalId === externalId);
    const teamCustomer = (teamId: string) => customerOf(`team:${teamId}`)?.id ?? null;
    const subscriptions: Subscription[] = [];
    const orders: Order[] = [];
    const nextBill = new Map<string, number>();
    const state = { cardRefused: false, unitChangesDown: false, unitAnswersLost: false, unitAnswersCutOff: false, ordersDown: false, teamListDown: false, customerRefused: false };
    /** Runs once, after Polar answered the first unit change and before the Home hears it. */
    let duringUnitChange: (() => Promise<void>) | null = null;
    /** Customer lookups that wait for each other, so two presses see the same moment. */
    let customerLookups: { expected: number; arrived: number; all: Promise<void>; open: () => void } | null = null;
    let unitChangeAttempts = 0;
    const order = (subscription: Subscription, reason: string, amount: number, paid: boolean, checkoutId: string | null = null) => {
        orders.push({ id: randomUUID(), teamId: subscription.teamId, subscriptionId: subscription.id, checkoutId,
            reason, amount, paid, createdAt: Date.now(), payerId: subscription.payerId });
    };
    const live = (teamId: string) => {
        const found = subscriptions.find(item => item.teamId === teamId && item.status !== "canceled");
        if (!found) throw new Error("No live Team subscription");
        return found;
    };
    const page = (items: readonly object[]) => Response.json({ items, pagination: { max_page: 1, total_count: items.length } });
    const projectSubscription = (item: Subscription) => ({
        id: item.id, product_id: productId, status: item.status, units: item.units, recurring_interval: "month",
        recurring_interval_count: 1, amount: item.units * SEAT_CENTS, currency: "usd", customer_id: teamCustomer(item.teamId),
        current_period_start: new Date(item.start).toISOString(), current_period_end: new Date(item.end).toISOString(),
        cancel_at_period_end: item.cancelAtPeriodEnd, pending_update: item.pendingUnits === null ? null : { units: item.pendingUnits },
        started_at: new Date(item.startedAt).toISOString(), ended_at: item.endedAt === null ? null : new Date(item.endedAt).toISOString(),
        metadata: { team_id: item.teamId, billing_account_id: item.payerId }, product: { metadata: { happier_kind: "team" } },
    });
    const patch = (item: Subscription, body: Record<string, unknown>): Response => {
        if (typeof body.cancel_at_period_end === "boolean") {
            if (body.cancel_at_period_end === item.cancelAtPeriodEnd) return new Response(null, { status: 403 });
            item.cancelAtPeriodEnd = body.cancel_at_period_end;
        } else if (typeof body.units === "number") {
            if (item.cancelAtPeriodEnd) return new Response(null, { status: 403 });
            if (body.proration_behavior === "next_period") {
                item.pendingUnits = body.units;
            } else {
                const remaining = (item.end - Date.now()) / (item.end - item.start);
                const amount = Math.round((body.units - item.units) * SEAT_CENTS * remaining);
                if (body.proration_behavior === "invoice" && amount > 0) {
                    if (state.cardRefused) return new Response(null, { status: 402 });
                    order(item, "subscription_update", amount, true);
                } else if (amount !== 0) {
                    nextBill.set(item.id, (nextBill.get(item.id) ?? 0) + amount);
                }
                item.units = body.units;
                item.pendingUnits = null;
            }
        }
        return Response.json(projectSubscription(item));
    };
    const fetchImpl: typeof fetch = async (input, init) => {
        const url = new URL(String(input));
        const [, , resource, id] = url.pathname.split("/");
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        const teamId = url.searchParams.get("metadata[team_id]");
        if (resource === "customers" && init?.method === "POST") {
            const taken = customerOf(body.external_id) !== undefined
                || (body.type !== "team" && customers.some(item => !item.team && item.email === body.email));
            // Polar takes no web address as a customer's name.
            if (/https?:\/\//i.test(body.name ?? "")) return new Response(null, { status: 422 });
            if (state.customerRefused || taken || !(body.type === "team" ? body.owner?.email : body.email)) return new Response(null, { status: 422 });
            const created = { id: randomUUID(), externalId: body.external_id, email: body.owner?.email ?? body.email,
                team: body.type === "team", name: body.name ?? null };
            customers.push(created);
            return Response.json({ id: created.id, external_id: created.externalId }, { status: 201 });
        }
        if (resource === "customers" && url.pathname.includes("/members")) {
            const [, , , , key, , memberId] = url.pathname.split("/");
            const found = id === "external" ? customerOf(decodeURIComponent(key)) : customers.find(item => item.id === id);
            if (!found) return new Response(null, { status: 404 });
            if (init?.method === "PATCH") {
                if (url.pathname !== `/v1/customers/${found.id}/members/owner-${found.id}` || memberId === "") return new Response(null, { status: 404 });
                if (state.customerRefused) return new Response(null, { status: 422 });
                found.email = body.email;
            }
            const member = { id: `owner-${found.id}`, customer_id: found.id, email: found.email, role: "owner" };
            return init?.method === "PATCH" ? Response.json(member) : page([member]);
        }
        if (resource === "customers") {
            const found = customerOf(decodeURIComponent(url.pathname.split("/").at(-1) ?? ""));
            const together = customerLookups;
            if (together && together.arrived < together.expected) {
                together.arrived += 1;
                if (together.arrived === together.expected) together.open();
                await together.all;
            }
            return found ? Response.json({ id: found.id, external_id: found.externalId }) : new Response(null, { status: 404 });
        }
        if (resource === "customer-sessions") {
            const found = customerOf(body.external_customer_id);
            return found ? Response.json({ customer_portal_url: `https://polar.sh/portal/${found.id}` })
                : Response.json({ detail: [{ loc: ["body", "external_customer_id"], msg: "Customer does not exist." }] }, { status: 422 });
        }
        if (resource === "checkouts" && init?.method === "POST" && body.metadata.reference_id) {
            openExtraCheckout = { accountId: body.metadata.reference_id, productId: body.products[0], units: body.units };
            return Response.json({ id: randomUUID(), url: "https://buy.polar.sh/extra" });
        }
        if (resource === "checkouts" && init?.method === "POST") {
            const checkoutId = randomUUID();
            checkouts.set(checkoutId, { teamId: body.metadata.team_id, payerId: body.metadata.billing_account_id, units: body.units, paid: false });
            return Response.json({ id: checkoutId, url: `https://buy.polar.sh/${checkoutId}` });
        }
        if (resource === "checkouts" && id) {
            const checkout = checkouts.get(id);
            if (!checkout) return new Response(null, { status: 404 });
            return Response.json({ status: checkout.paid ? "succeeded" : "open", product_id: productId,
                external_customer_id: `team:${checkout.teamId}`, customer_id: teamCustomer(checkout.teamId) });
        }
        const extra = resource === "subscriptions" && id ? extras.find(item => item.id === id && item.status === "active") : undefined;
        if (extra && init?.method === "DELETE") {
            extra.status = "canceled";
            return Response.json({ id });
        }
        if (resource === "subscriptions" && id) {
            const item = subscriptions.find(candidate => candidate.id === id);
            if (!item || item.status === "canceled") return new Response(null, { status: 404 });
            if (init?.method === "PATCH") {
                if (typeof body.units !== "number") return patch(item, body);
                unitChangeAttempts += 1;
                if (state.unitChangesDown) return new Response(null, { status: 503 });
                const answer = patch(item, body);
                const interleaved = duringUnitChange;
                duringUnitChange = null;
                await interleaved?.();
                if (state.unitAnswersCutOff) return new Response('{"id":', { status: 200 });
                return state.unitAnswersLost ? new Response(null, { status: 504 }) : answer;
            }
        }
        const extraOwner = url.searchParams.get("metadata[reference_id]");
        if (resource === "subscriptions" && extraOwner) return page(extras.filter(item => item.accountId === extraOwner).map(item => ({
            id: item.id, product_id: item.productId, status: item.status, units: item.units, recurring_interval: "month",
            recurring_interval_count: 1, started_at: new Date(item.start).toISOString(), cancel_at_period_end: false,
            current_period_end: new Date(item.end).toISOString(), metadata: { reference_id: item.accountId }, product: { metadata: {} },
        })));
        if (resource === "subscriptions" && state.teamListDown) return new Response(null, { status: 503 });
        if (resource === "subscriptions") return page(subscriptions.filter(item => item.teamId === teamId).map(projectSubscription));
        if (resource === "orders" && state.ordersDown) return new Response(null, { status: 503 });
        const accountId = url.searchParams.get("metadata[reference_id]");
        if (resource === "orders" && accountId) return page(personalOrders.filter(item => item.accountId === accountId).map(item => ({
            id: item.id, status: "paid", paid: true, product_id: randomUUID(), net_amount: 900, currency: "usd",
            created_at: new Date().toISOString(), customer_id: item.customerId, customer: { external_id: accountId },
            metadata: { reference_id: accountId },
        })));
        if (resource === "orders") return page(orders.filter(item => item.teamId === teamId).map(item => ({
            id: item.id, status: item.paid ? "paid" : "pending", paid: item.paid, product_id: productId, net_amount: item.amount,
            currency: "usd", created_at: new Date(item.createdAt).toISOString(), checkout_id: item.checkoutId,
            subscription_id: item.subscriptionId, billing_reason: item.reason, customer_id: teamCustomer(item.teamId),
            customer: { external_id: `team:${item.teamId}` }, metadata: { team_id: item.teamId, billing_account_id: item.payerId },
            product: { metadata: { happier_kind: "team" } },
        })));
        if (resource === "discounts") return Response.json({ id: randomUUID() });
        return page([]);
    };
    return {
        state, fetchImpl, live,
        holdCustomerLookupsUntil(expected: number) {
            const gate = Promise.withResolvers<void>();
            customerLookups = { expected, arrived: 0, all: gate.promise, open: gate.resolve };
        },
        payExtra() {
            if (!openExtraCheckout) throw new Error("No open checkout for an extra");
            extras.push({ ...openExtraCheckout, id: randomUUID(), status: "active", start: Date.now(), end: Date.now() + PERIOD_MS });
            openExtraCheckout = null;
        },
        runningExtras: (accountId: string) => extras.filter(item => item.accountId === accountId && item.status === "active")
            .map(({ productId, units }) => ({ productId, units })),
        teamCustomers: (teamId: string) => customers.filter(item => item.externalId === `team:${teamId}`),
        /** The person bought a plan for themselves with this e-mail. */
        addPersonalCustomer(accountId: string, email: string, running: boolean) {
            if (customers.some(item => !item.team && item.email === email)) throw new Error("The e-mail has a customer already");
            const id = randomUUID();
            customers.push({ id, externalId: accountId, email, team: false, name: null });
            if (running) personalPlans.add(id);
            personalOrders.push({ id: randomUUID(), accountId, customerId: id });
            return id;
        },
        unitChangeAttempts: () => unitChangeAttempts,
        interleaveNextUnitChange(run: () => Promise<void>) { duringUnitChange = run; },
        /** What this Team's card was charged, in order. */
        charges: (teamId: string): Charge[] => orders.filter(item => item.teamId === teamId)
            .map(({ reason, amount, paid }) => ({ reason, amount, paid })),
        owedOnNextBill: (teamId: string) => nextBill.get(live(teamId).id) ?? 0,
        pay(checkoutId: string) {
            const checkout = checkouts.get(checkoutId);
            if (!checkout) throw new Error("Unknown checkout");
            // Without a customer of its own the checkout falls to whoever already has the payer's e-mail.
            const customerId = teamCustomer(checkout.teamId) ?? customers.find(item => !item.team)?.id;
            if (customerId && personalPlans.has(customerId)) throw new Error("You already have an active subscription");
            checkout.paid = true;
            const subscription: Subscription = { id: randomUUID(), teamId: checkout.teamId, status: "active", units: checkout.units,
                pendingUnits: null, start: Date.now(), end: Date.now() + PERIOD_MS, cancelAtPeriodEnd: false, payerId: checkout.payerId, startedAt: Date.now(), endedAt: null };
            subscriptions.push(subscription);
            order(subscription, "subscription_create", checkout.units * SEAT_CENTS, true, checkoutId);
        },
        /** Half of the paid month is over. */
        reachMidPeriod(teamId: string) {
            const item = live(teamId);
            item.start = Date.now() - PERIOD_MS / 2;
            item.end = Date.now() + PERIOD_MS / 2;
        },
        reachPeriodEnd(teamId: string) {
            const item = live(teamId);
            if (item.cancelAtPeriodEnd) {
                item.status = "canceled";
                item.end = item.endedAt = Date.now();
                return;
            }
            item.units = item.pendingUnits ?? item.units;
            item.pendingUnits = null;
            item.start = Date.now();
            item.end = Date.now() + PERIOD_MS;
            item.status = state.cardRefused ? "past_due" : "active";
            order(item, "subscription_cycle", item.units * SEAT_CENTS + (nextBill.get(item.id) ?? 0), !state.cardRefused);
            nextBill.delete(item.id);
        },
        payOpenBill(teamId: string) {
            const index = orders.findIndex(item => item.teamId === teamId && !item.paid);
            orders[index] = { ...orders[index], paid: true };
            live(teamId).status = "active";
        },
    };
}

describe("A Team's plan from purchase to repurchase (database integration)", () => {
    let harness: Awaited<ReturnType<typeof createDatabaseIntegrationHarness>>;
    let polar: ReturnType<typeof createPolarSimulator>;
    let app: ReturnType<typeof createAuthenticatedTestApp>;
    let env: Record<string, string>;

    beforeAll(async () => {
        harness = await createDatabaseIntegrationHarness({ tempDirPrefix: "happier-team-plan-journey-", initAuth: false });
    }, 120_000);
    afterAll(async () => { if (harness) await harness.close(); });
    beforeEach(() => {
        polar = createPolarSimulator();
        env = {
            POLAR_ACCESS_TOKEN: "polar_oat_team_journey",
            POLAR_WEBHOOK_SECRET: `whsec_${signingKey.toString("base64")}`,
            HAPPIER_FEATURE_PLANS__ENABLED: "true",
            HAPPIER_PLANS__CONFIG: JSON.stringify({
                ...HAPPIER_CLOUD_PLANS_CONFIG_V1, teams: { ...HAPPIER_CLOUD_PLANS_CONFIG_V1.teams, polarProductId: productId },
                plans: HAPPIER_CLOUD_PLANS_CONFIG_V1.plans.map(plan => plan.id !== "pro" ? plan
                    : { ...plan, prices: plan.prices.map(price => price.interval === "month" ? { ...price, storeProductId: "dev.happier.app.pro.monthly" } : price) }),
                alwaysOn: { planId: "pro", managedServers: { polarProductId: managedServersProductId, amountMinor: 400 },
                    serverMonitors: { polarProductId: serverMonitorsProductId, amountMinor: 900 } },
            }),
        };
        // Membership changes tell Polar after their transaction, with the Home's own settings and fetch.
        Object.entries(env).forEach(([key, value]) => vi.stubEnv(key, value));
        vi.stubGlobal("fetch", polar.fetchImpl);
        app = createAuthenticatedTestApp();
        billingRoutes(app, { env, fetchImpl: polar.fetchImpl });
        registerTeamRoutes(app);
        registerTeamMemberRoutes(app);
        registerTeamInvitationRoutes(app, {
            resolveJoinLinkTarget: async () => ({ applicationOrigin: "https://app.example", homeTarget: "home" }),
            resolveJoinScreenHomeIdentity: async () => ({ serverId: "home", displayName: "Home", storageMode: "plain", hosting: null }),
            email: { isDeliveryReady: () => false, delivery: { isReady: async () => false, deliver: async () => ({ status: "sent" }) } },
        });
        registerAccountPlanRoute(app);
    });
    afterEach(async () => {
        await app.close();
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    const post = (url: string, accountId: string, payload?: object) =>
        app.inject({ method: "POST", url, headers: { "x-test-user-id": accountId }, ...(payload && { payload }) });
    const createAccount = async (plan: object = {}, email: string | null = `${randomUUID()}@example.com`) =>
        (await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain", ...plan,
            ...(email && { AccountEmail: { create: { address: email, normalizedEmail: email } } }) }, select: { id: true } })).id;
    const createTeam = async (name: string, ownerId: string, memberIds: readonly string[]) => {
        const team = await db.team.create({ data: { name }, select: { id: true } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: ownerId, role: "owner" } });
        for (const accountId of memberIds) await db.teamMembership.create({ data: { teamId: team.id, accountId, role: "member" } });
        return team.id;
    };
    /** Polar tells the Home that something about this Team's subscription changed. */
    const deliver = (teamId: string, type = "subscription.updated", expected = 200) => deliverFor({ team_id: teamId }, type, expected);
    const deliverFor = async (metadata: object, type: string, expected = 200) => {
        const body = JSON.stringify({ type, data: { metadata } });
        const id = randomUUID();
        const stamp = String(Math.floor(Date.now() / 1000));
        const signature = createHmac("sha256", signingKey).update(`${id}.${stamp}.${body}`).digest("base64");
        const response = await app.inject({ method: "POST", url: "/v1/billing/polar", payload: body, headers: {
            "content-type": "application/json", "webhook-id": id, "webhook-timestamp": stamp, "webhook-signature": `v1,${signature}`,
        } });
        expect(response.statusCode, response.body).toBe(expected);
    };
    const readSeats = async (teamId: string, accountId: string) => {
        const response = await post("/v1/teams/billing/seats", accountId, { v: 1, teamId });
        expect(response.statusCode, response.body).toBe(200);
        return response.json();
    };
    const readPlan = async (accountId: string) => {
        const response = await app.inject({ method: "GET", url: "/v1/account/plan", headers: { "x-test-user-id": accountId } });
        expect(response.statusCode, response.body).toBe(200);
        return response.json().plan;
    };
    const buy = async (teamId: string, ownerId: string, payload?: object) => {
        const checkout = await post(`/v1/teams/${teamId}/billing/checkout`, ownerId, payload);
        expect(checkout.statusCode, checkout.body).toBe(200);
        const { checkoutId } = checkout.json();
        polar.pay(checkoutId);
        const receipt = await post("/v1/billing/refresh", ownerId, { teamId, checkoutId });
        expect(receipt.json(), receipt.body).toMatchObject({ checkoutReceipt: { status: "settled" } });
    };
    const requestSeat = async (teamId: string, ownerId: string, accountId: string): Promise<string> => {
        const response = await post("/v1/teams/members/add", ownerId, { v: 1, teamId, accountId, role: "member", historyAccess: "from_membership" });
        expect(response.statusCode, response.body).toBe(200);
        expect(response.json()).toMatchObject({ outcome: "seat_pending" });
        return response.json().requestId;
    };
    const approve = (teamId: string, ownerId: string, requestId: string) =>
        post("/v1/teams/seats/requests/decide", ownerId, { v: 1, teamId, requestId, decision: "approve" });
    const addMember = async (teamId: string, ownerId: string, accountId: string) => {
        const decided = await approve(teamId, ownerId, await requestSeat(teamId, ownerId, accountId));
        expect(decided.json(), decided.body).toMatchObject({ status: "confirmed" });
    };
    const removeMember = async (teamId: string, ownerId: string, accountId: string, unitsAtRenewal: number) => {
        const membership = await db.teamMembership.findUniqueOrThrow({
            where: { teamId_accountId: { teamId, accountId } }, select: { id: true },
        });
        const response = await post("/v1/teams/members/remove", ownerId, { v: 1, teamId, membershipId: membership.id });
        expect(response.statusCode, response.body).toBe(200);
        await vi.waitFor(() => expect(polar.live(teamId).pendingUnits).toBe(unitsAtRenewal), { timeout: 10_000 });
    };

    it("charges each change once and gives each member the plan for as long as they hold a paid seat", async () => {
        const [owner, first, second] = [await createAccount(), await createAccount(), await createAccount()];
        // This person already pays for their own Pro; that one also sits in another paid Team.
        const ownPro = await createAccount({ plan: "pro", planSource: "polar", planEndsAt: new Date(Date.now() + 20 * DAY_MS), planRenews: true });
        const teamId = await createTeam("Journey Team", owner, [first]);
        const otherOwner = await createAccount();
        const otherTeamId = await createTeam("Other Team", otherOwner, [second]);
        expect(await readPlan(owner)).toBeNull();
        const subscribers = async () => (await db.planSubscriberPeriod.findMany({ where: { subjectId: { in: [teamId, owner, first, second, ownPro] } } }))
            .map(({ subjectKind, planId, endedMonth }) => `${subjectKind} ${planId} ${endedMonth === null ? "pays" : "ended"}`).sort();

        await buy(teamId, owner);
        await buy(otherTeamId, otherOwner);
        expect(polar.charges(teamId)).toEqual([{ reason: "subscription_create", amount: 2 * SEAT_CENTS, paid: true }]);
        expect(await readSeats(teamId, owner)).toMatchObject({ paidSeats: 2, freeSeats: 0, monthlyPrice: { amountMinor: SEAT_CENTS } });
        for (const accountId of [owner, first]) expect(await readPlan(accountId)).toMatchObject({ id: "pro", via: "team" });

        // Two more people join halfway through the paid month: each costs half a seat now.
        polar.reachMidPeriod(teamId);
        await addMember(teamId, owner, second);
        await addMember(teamId, owner, ownPro);
        const joined = polar.charges(teamId).slice(1);
        expect(joined.map(({ reason, paid }) => ({ reason, paid }))).toEqual(
            Array.from({ length: 2 }, () => ({ reason: "subscription_update", paid: true })));
        for (const { amount } of joined) expect(Math.abs(amount - SEAT_CENTS / 2)).toBeLessThanOrEqual(1);
        expect(polar.owedOnNextBill(teamId)).toBe(0);
        expect(await readSeats(teamId, owner)).toMatchObject({ paidSeats: 4, activeMemberCount: 4 });
        expect(await readPlan(ownPro)).toMatchObject({ id: "pro" });

        // Leaving costs and refunds nothing now; the next bill is lower.
        await removeMember(teamId, owner, second, 3);
        await removeMember(teamId, owner, ownPro, 2);
        expect(polar.charges(teamId)).toHaveLength(3);
        expect(await readSeats(teamId, owner)).toMatchObject({ paidSeats: 4, activeMemberCount: 2 });
        expect(await readPlan(second)).toMatchObject({ id: "pro", via: "team" });
        expect(await readPlan(ownPro)).toMatchObject({ id: "pro", via: "account", renews: true });

        // A seat that is still paid for is filled without a new charge.
        await addMember(teamId, owner, second);
        expect(polar.charges(teamId)).toHaveLength(3);
        await vi.waitFor(() => expect(polar.live(teamId).pendingUnits).toBe(3), { timeout: 10_000 });

        polar.reachPeriodEnd(teamId);
        await deliver(teamId, "subscription.cycled");
        expect(polar.charges(teamId).at(-1)).toEqual({ reason: "subscription_cycle", amount: 3 * SEAT_CENTS, paid: true });
        expect(await readSeats(teamId, owner)).toMatchObject({ paidSeats: 3 });

        // A refused renewal keeps the plan while Polar retries, and paying the bill settles it.
        polar.state.cardRefused = true;
        polar.reachPeriodEnd(teamId);
        await deliver(teamId, "subscription.past_due");
        expect(polar.charges(teamId).at(-1)).toEqual({ reason: "subscription_cycle", amount: 3 * SEAT_CENTS, paid: false });
        expect(await readPlan(first)).toMatchObject({ id: "pro", via: "team" });
        expect((await readSeats(teamId, owner)).billingActions).toMatchObject({ paymentOverdue: true, portalAvailable: true });
        // The Team is one subscriber, whatever its seats; its members pay nothing themselves.
        expect(await subscribers()).toEqual(["team team pays"]);
        polar.state.cardRefused = false;
        polar.payOpenBill(teamId);
        await deliver(teamId, "subscription.active");
        expect((await readSeats(teamId, owner)).billingActions).not.toHaveProperty("paymentOverdue");
        expect(await db.team.findUniqueOrThrow({ where: { id: teamId } })).toMatchObject({ planVoiceBillingBlocked: false, paidSeats: 3 });

        const ending = await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });
        expect(ending.json(), ending.body).toEqual({ status: "scheduled" });
        expect(await readSeats(teamId, owner)).toMatchObject({ billingActions: { cancellationScheduled: true,
            periodEndsAt: new Date(polar.live(teamId).end).toISOString() } });
        expect(await readPlan(first)).toMatchObject({ id: "pro", via: "team" });
        expect(await subscribers()).toEqual(["team team pays"]);
        const chargesBeforeEnd = polar.charges(teamId).length;
        polar.reachPeriodEnd(teamId);
        await deliver(teamId, "subscription.revoked");
        expect(polar.charges(teamId)).toHaveLength(chargesBeforeEnd);
        expect(await subscribers()).toEqual(["team team ended"]);
        // The Seats page still says when the plan ended.
        const { planEndsAt } = await db.team.findUniqueOrThrow({ where: { id: teamId }, select: { planEndsAt: true } });
        expect((await readSeats(teamId, owner)).billingActions).toMatchObject({ periodEndsAt: planEndsAt?.toISOString() });
        expect((await readPlan(first))?.graceEndsAt ?? null).not.toBeNull();
        // The other Team still pays for this person.
        expect(await readPlan(second)).toMatchObject({ id: "pro", via: "team", graceEndsAt: null });

        expect(await readSeats(teamId, owner)).toMatchObject({ paidSeats: 0, checkoutAvailable: true });
        await buy(teamId, owner);
        expect(polar.charges(teamId).at(-1)).toEqual({ reason: "subscription_create", amount: 3 * SEAT_CENTS, paid: true });
        expect(await readPlan(first)).toMatchObject({ id: "pro", via: "team", graceEndsAt: null });
        // Bought again in the same month: the Team stayed.
        expect(await subscribers()).toEqual(["team team pays"]);
        const revenue = await db.billingRevenueEntry.findMany({ where: { accountId: owner }, select: { grossCents: true } });
        expect(revenue.reduce((sum, entry) => sum + entry.grossCents, 0))
            .toBe(polar.charges(teamId).reduce((sum, charge) => sum + charge.amount, 0));
    });

    describe("extras a member without a plan of their own pays for", () => {
        const readExtras = async (accountId: string) => {
            const response = await app.inject({ method: "GET", url: "/v1/account/plan", headers: { "x-test-user-id": accountId } });
            const { status } = response.json().offers.alwaysOn.alwaysOn;
            const { managedServers, serverMonitors } = response.json().offers.alwaysOn;
            return { status, servers: managedServers.addOnUnits, monitors: serverMonitors.addOnUnits };
        };
        /** The comparison with Polar the Home runs by itself every day. */
        const runDailyComparison = async () => {
            const { count } = await db.globalLock.deleteMany({ where: { key: "server.billing.daily-reconciliation" } });
            expect(count).toBeLessThanOrEqual(1);
            const worker = startBillingReconciliationWorker({ env, fetchImpl: polar.fetchImpl });
            try {
                await vi.waitFor(async () => {
                    const lock = await db.globalLock.findUnique({ where: { key: "server.billing.daily-reconciliation" } });
                    expect(lock?.expiresAt.getTime()).toBe((Math.floor(Date.now() / DAY_MS) + 1) * DAY_MS);
                }, { timeout: 20_000 });
            } finally {
                await worker.stop();
            }
        };
        const both = [{ productId: managedServersProductId, units: 1 }, { productId: serverMonitorsProductId, units: 1 }];
        const startWithExtras = async (own: object = {}) => {
            const [owner, member] = [await createAccount(), await createAccount(own)];
            const teamId = await createTeam("Extras Team", owner, [member]);
            await buy(teamId, owner);
            for (const addOn of ["managedServers", "serverMonitors"]) {
                const opened = await post("/v1/billing/always-on/add-ons/set", member, { addOn, units: 1 });
                expect(opened.json(), opened.body).toMatchObject({ ok: true, kind: "checkout" });
                polar.payExtra();
                await deliverFor({ reference_id: member }, "subscription.created");
            }
            return { owner, member, teamId };
        };

        it("keeps them while the seat lasts and ends them once it is gone", async () => {
            const { owner, member, teamId } = await startWithExtras();
            expect(polar.runningExtras(member)).toEqual(both);
            expect(await readExtras(member)).toEqual({ status: "active", servers: 1, monitors: 1 });
            await runDailyComparison();
            expect(polar.runningExtras(member)).toEqual(both);

            await removeMember(teamId, owner, member, 1);
            expect(await readPlan(member)).toMatchObject({ id: "pro", graceEndsAt: expect.any(Number) });
            expect(await readExtras(member)).toEqual({ status: "available", servers: 0, monitors: 0 });
            await runDailyComparison();
            expect(polar.runningExtras(member)).toEqual([]);
        });

        it("ends them after the Team's plan ended", async () => {
            const { owner, member, teamId } = await startWithExtras();
            await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });
            await runDailyComparison();
            expect(polar.runningExtras(member)).toEqual(both);
            polar.reachPeriodEnd(teamId);
            await deliver(teamId, "subscription.revoked");
            await runDailyComparison();
            expect(polar.runningExtras(member)).toEqual([]);
        });

        /** One part of what the Home asks of Polar and the stores gets this answer instead. */
        const answerWhen = (matches: (url: URL) => boolean, answer: () => Response) => {
            const real = polar.fetchImpl;
            const fetchImpl: typeof fetch = async (input, init) => matches(new URL(String(input))) ? answer() : real(input, init);
            polar.fetchImpl = fetchImpl;
            vi.stubGlobal("fetch", fetchImpl);
            return () => {
                polar.fetchImpl = real;
                vi.stubGlobal("fetch", real);
            };
        };
        const teamUnreadable = () => answerWhen(url => url.searchParams.has("metadata[team_id]"), () => new Response(null, { status: 503 }));
        const passStoredTeamEnd = (teamId: string) => db.team.update({ where: { id: teamId }, data: { planEndsAt: new Date(Date.now() - 60_000) } });

        it.each([
            { while: "the Team's comparison fails", compare: async () => {
                const restore = teamUnreadable();
                await runDailyComparison();
                restore();
            } },
            { while: "only the extra's own message has arrived", compare: (member: string) => deliverFor({ reference_id: member }, "subscription.updated") },
        ])("keeps them after the Team's stored end while $while", async ({ compare }) => {
            const { member, teamId } = await startWithExtras();
            polar.reachPeriodEnd(teamId);
            await passStoredTeamEnd(teamId);
            await compare(member);
            expect(polar.runningExtras(member)).toEqual(both);
            await deliver(teamId);
            expect(await readExtras(member)).toEqual({ status: "active", servers: 1, monitors: 1 });
        });

        it("keeps them while Polar itself still shows the Team's old period end", async () => {
            const { member, teamId } = await startWithExtras();
            polar.live(teamId).end = Date.now() - 60_000;
            await runDailyComparison();
            expect(polar.runningExtras(member)).toEqual(both);
            // Only the extras stay; what the seat gives still waits for the Team's renewal.
            expect(await readExtras(member)).toEqual({ status: "available", servers: 0, monitors: 0 });
        });

        it("ends them with the first comparison that reads a Team whose plan really ended", async () => {
            const { member, teamId } = await startWithExtras();
            const restore = teamUnreadable();
            await passStoredTeamEnd(teamId);
            polar.live(teamId).status = "canceled";
            await runDailyComparison();
            expect(polar.runningExtras(member)).toEqual(both);
            restore();
            await runDailyComparison();
            expect(polar.runningExtras(member)).toEqual([]);
        });

        const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();
        /** The person's plan comes from the app store alone: they left the Team, and the extras went on. */
        const startWithStorePlan = async () => {
            const { owner, member, teamId } = await startWithExtras();
            env.REVENUECAT_SECRET_KEY = "rc-team-journey";
            env.REVENUECAT_WEBHOOK_AUTH = "Bearer rc-team-journey";
            const product = "dev.happier.app.pro.monthly";
            const purchase: Record<string, unknown> = { store: "app_store", is_sandbox: false, refunded_at: null,
                purchase_date: new Date(Date.now() - 29 * DAY_MS).toISOString(), expires_date: fromNow(DAY_MS) };
            answerWhen(url => url.hostname === "api.revenuecat.com", () => Response.json({ subscriber: {
                entitlements: { pro: { product_identifier: product } }, subscriptions: { [product]: purchase }, non_subscriptions: {},
            } }));
            await runDailyComparison();
            await removeMember(teamId, owner, member, 1);
            await runDailyComparison();
            expect(polar.runningExtras(member)).toEqual(both);
            expect(await readPlan(member)).toMatchObject({ id: "pro", source: "app_store", overdue: false });
            return { member, purchase };
        };

        it.each([
            { ending: "cancels it in the store", facts: { unsubscribe_detected_at: fromNow(0) } },
            { ending: "can't pay for it and the store gives no grace period", facts: { billing_issues_detected_at: fromNow(0), grace_period_expires_date: null } },
        ])("keeps them between the end of an app store plan and its renewal, until the person $ending", async ({ facts }) => {
            const { member, purchase } = await startWithStorePlan();
            purchase.expires_date = fromNow(-60_000);
            await runDailyComparison();
            expect(polar.runningExtras(member)).toEqual(both);
            expect(await readPlan(member)).toMatchObject({ id: "pro", renews: true, overdue: true });

            Object.assign(purchase, facts);
            await runDailyComparison();
            expect(polar.runningExtras(member)).toEqual([]);
            expect(await readPlan(member)).toMatchObject({ renews: false, overdue: false });
        });

        it.each([{ outcome: "collects" }, { outcome: "gives up" }])("keeps them usable while the app store's grace period runs after a failed payment, and then the store $outcome", async ({ outcome }) => {
            const { member, purchase } = await startWithStorePlan();
            Object.assign(purchase, { expires_date: fromNow(-DAY_MS), billing_issues_detected_at: fromNow(-DAY_MS), grace_period_expires_date: fromNow(15 * DAY_MS) });
            await runDailyComparison();
            expect(polar.runningExtras(member)).toEqual(both);
            expect(await readPlan(member)).toMatchObject({ id: "pro", renews: true, overdue: true, graceEndsAt: null });
            expect(await readExtras(member)).toEqual({ status: "active", servers: 1, monitors: 1 });

            if (outcome === "collects") {
                Object.assign(purchase, { expires_date: fromNow(29 * DAY_MS), billing_issues_detected_at: null, grace_period_expires_date: null });
                await runDailyComparison();
                expect(polar.runningExtras(member)).toEqual(both);
                expect(await readPlan(member)).toMatchObject({ id: "pro", renews: true, overdue: false });
                return;
            }
            const fetchImpl = vi.fn(polar.fetchImpl);
            polar.fetchImpl = fetchImpl;
            purchase.grace_period_expires_date = fromNow(-60_000);
            await runDailyComparison();
            await runDailyComparison();
            expect(polar.runningExtras(member)).toEqual([]);
            expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(both.length);
            expect(await readPlan(member)).toMatchObject({ renews: false, overdue: false });
        });
    });

    describe("with the e-mail a person already pays their own plan with", () => {
        const openCheckout = (teamId: string, ownerId: string, payload?: object) =>
            post(`/v1/teams/${teamId}/billing/checkout`, ownerId, payload);
        const answer = (response: Awaited<ReturnType<typeof post>>) => ({ status: response.statusCode, body: response.json() });

        it.each([{ own: "running" }, { own: "ended" }])("sells the Team its seats and opens the Team's own billing page (own plan $own)", async ({ own }) => {
            const email = `${randomUUID()}@example.com`;
            const owner = await createAccount({}, email);
            const personal = polar.addPersonalCustomer(owner, email, own === "running");
            const teamId = await createTeam("Same Mail Team", owner, [await createAccount()]);

            await buy(teamId, owner);

            expect(await readSeats(teamId, owner)).toMatchObject({ paidSeats: 2 });
            const [customer] = polar.teamCustomers(teamId);
            expect(customer).toMatchObject({ team: true, email, name: "Same Mail Team" });
            const portal = await post(`/v1/teams/${teamId}/billing/portal`, owner);
            expect(answer(portal)).toEqual({ status: 200, body: { url: `https://polar.sh/portal/${customer.id}` } });
            expect(customer.id).not.toBe(personal);
        });

        it("keeps the person's orders and the Team's apart", async () => {
            const email = `${randomUUID()}@example.com`;
            const owner = await createAccount({}, email);
            const personal = polar.addPersonalCustomer(owner, email, false);
            const teamId = await createTeam("Apart Team", owner, []);
            await buy(teamId, owner);
            const client = createPolarClient({ baseUrl: "https://api.polar.sh", accessToken: "t", webhookSecret: null }, polar.fetchImpl);
            const [own, team] = await Promise.all([client.listOrdersForRef(owner), client.listOrdersForTeam?.(teamId) ?? []]);
            const subscriptions = await client.listSubscriptionsForTeam(teamId);
            const ofPerson = provePolarCustomer(owner, { orders: [...own, ...team] });
            const ofTeam = provePolarCustomer(teamCustomerId(teamId), { subscriptions, orders: [...own, ...team] });
            expect([...ofPerson.customerIds]).toEqual([personal]);
            expect([...ofTeam.customerIds]).toEqual([polar.teamCustomers(teamId)[0].id]);
            expect([...own, ...team].map(order => [isPolarOrderOfCustomer(ofPerson, order), isPolarOrderOfCustomer(ofTeam, order)]))
                .toEqual([[true, false], [false, true]]);
        });

        it("makes one customer for two presses at once, a later press and buying again", async () => {
            const owner = await createAccount();
            const teamId = await createTeam("Two Press Team", owner, []);
            polar.holdCustomerLookupsUntil(2);
            const pressed = await Promise.all([openCheckout(teamId, owner), openCheckout(teamId, owner)]);
            expect(pressed.map(response => response.statusCode)).toEqual([200, 200]);
            await buy(teamId, owner);
            await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });
            polar.reachPeriodEnd(teamId);
            await deliver(teamId, "subscription.revoked");
            await buy(teamId, owner);
            expect(polar.teamCustomers(teamId)).toHaveLength(1);
        });

        it("gives each of an owner's two Teams its own customer", async () => {
            const owner = await createAccount();
            const teams = [await createTeam("First Team", owner, []), await createTeam("Second Team", owner, [])];
            for (const teamId of teams) await buy(teamId, owner);
            const ids = teams.map(teamId => polar.teamCustomers(teamId)[0].id);
            expect(new Set(ids).size).toBe(2);
            for (const teamId of teams) expect(await readSeats(teamId, owner)).toMatchObject({ paidSeats: 1 });
        });

        it("sells the owner a plan of their own after the Team, with the same e-mail", async () => {
            const email = `${randomUUID()}@example.com`;
            const owner = await createAccount({}, email);
            const teamId = await createTeam("Team First", owner, []);
            await buy(teamId, owner);
            const [customer] = polar.teamCustomers(teamId);

            const personal = polar.addPersonalCustomer(owner, email, true);
            await deliver(teamId, "subscription.updated");

            expect(polar.teamCustomers(teamId)).toEqual([customer]);
            expect(personal).not.toBe(customer.id);
            expect(await readSeats(teamId, owner)).toMatchObject({ paidSeats: 1 });
            const client = createPolarClient({ baseUrl: "https://api.polar.sh", accessToken: "t", webhookSecret: null }, polar.fetchImpl);
            const [own] = await client.listOrdersForRef(owner);
            const [team] = await client.listOrdersForTeam?.(teamId) ?? [];
            const ofTeam = provePolarCustomer(teamCustomerId(teamId), { orders: [own, team] });
            expect([own, team].map(order => isPolarOrderOfCustomer(ofTeam, order))).toEqual([false, true]);
        });

        it("asks which address to use when the Account has more than one verified e-mail", async () => {
            const owner = await createAccount({}, "a-first@example.com");
            await db.accountEmail.create({ data: { accountId: owner, address: "b-second@example.com", normalizedEmail: "b-second@example.com" } });
            const teamId = await createTeam("Two Mail Team", owner, []);
            expect(answer(await openCheckout(teamId, owner))).toEqual({ status: 409, body: { error: "receipt_email_required" } });
            expect((await openCheckout(teamId, owner, { receiptEmail: "b-second@example.com" })).statusCode).toBe(200);
            expect(polar.teamCustomers(teamId)).toMatchObject([{ email: "b-second@example.com" }]);
        });

        it.each([{ name: "Join https://acme.example" }, { name: "HTTP://ACME" }])("sells seats to a Team named $name", async ({ name }) => {
            const owner = await createAccount();
            const teamId = await createTeam(name, owner, []);
            await buy(teamId, owner);
            expect(polar.teamCustomers(teamId)).toMatchObject([{ name: null }]);
        });

        it("asks an owner without a verified e-mail where receipts go until the Team has paid", async () => {
            const owner = await createAccount({}, null);
            const teamId = await createTeam("No Mail Team", owner, []);
            expect(answer(await openCheckout(teamId, owner))).toEqual({ status: 409, body: { error: "receipt_email_required" } });
            expect(polar.teamCustomers(teamId)).toEqual([]);
            const invalid = await openCheckout(teamId, owner, { receiptEmail: "not an address" });
            expect(invalid.statusCode).toBe(409);
            expect(invalid.json()).toEqual({ error: "receipt_email_refused" });

            expect((await openCheckout(teamId, owner, { receiptEmail: "billing@example.com" })).statusCode).toBe(200);
            expect(polar.teamCustomers(teamId)).toMatchObject([{ email: "billing@example.com" }]);
            expect(await db.accountEmail.count({ where: { accountId: owner } })).toBe(0);

            // Nothing is paid yet, so a wrong address can still be corrected.
            expect(answer(await openCheckout(teamId, owner))).toEqual({ status: 409, body: { error: "receipt_email_required" } });
            polar.state.customerRefused = true;
            expect(answer(await openCheckout(teamId, owner, { receiptEmail: "refused@example.com" })))
                .toEqual({ status: 409, body: { error: "receipt_email_refused" } });
            polar.state.customerRefused = false;
            await buy(teamId, owner, { receiptEmail: "right@example.com" });
            expect(polar.teamCustomers(teamId)).toMatchObject([{ email: "right@example.com" }]);

            // After the first payment nothing is asked or changed, also when buying again.
            await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });
            polar.reachPeriodEnd(teamId);
            await deliver(teamId, "subscription.revoked");
            expect((await openCheckout(teamId, owner, { receiptEmail: "other@example.com" })).statusCode).toBe(200);
            expect((await openCheckout(teamId, owner)).statusCode).toBe(200);
            expect(polar.teamCustomers(teamId)).toMatchObject([{ email: "right@example.com" }]);
        });

        it("keeps the address one owner typed when another owner with a verified e-mail presses", async () => {
            const [first, second] = [await createAccount({}, null), await createAccount({}, "second-owner@example.com")];
            const teamId = await createTeam("Two Owner Team", first, []);
            await db.teamMembership.create({ data: { teamId, accountId: second, role: "owner" } });
            expect((await openCheckout(teamId, first, { receiptEmail: "typed@example.com" })).statusCode).toBe(200);

            expect((await openCheckout(teamId, second)).statusCode).toBe(200);
            expect(polar.teamCustomers(teamId)).toMatchObject([{ email: "typed@example.com" }]);

            expect((await openCheckout(teamId, second, { receiptEmail: "chosen@example.com" })).statusCode).toBe(200);
            expect(polar.teamCustomers(teamId)).toMatchObject([{ email: "chosen@example.com" }]);
        });

        it("changes nothing and opens no checkout while the Team's orders can't be read", async () => {
            const owner = await createAccount({}, null);
            const teamId = await createTeam("Unreadable Orders Team", owner, []);
            await openCheckout(teamId, owner, { receiptEmail: "typed@example.com" });
            polar.state.ordersDown = true;
            expect(answer(await openCheckout(teamId, owner, { receiptEmail: "other@example.com" })))
                .toEqual({ status: 502, body: { error: "provider_unavailable" } });
            expect(polar.teamCustomers(teamId)).toMatchObject([{ email: "typed@example.com" }]);
            polar.state.ordersDown = false;
        });

        it("opens no checkout when Polar refuses the e-mail", async () => {
            const owner = await createAccount();
            const teamId = await createTeam("Refused Mail Team", owner, []);
            polar.state.customerRefused = true;
            expect(answer(await openCheckout(teamId, owner))).toEqual({ status: 409, body: { error: "receipt_email_refused" } });
            expect(await readSeats(teamId, owner)).toMatchObject({ paidSeats: 0, checkoutAvailable: true });
            polar.state.customerRefused = false;
            await buy(teamId, owner);
        });

        it("lets a new owner open the same billing page after the first one leaves", async () => {
            const [first, second] = [await createAccount(), await createAccount()];
            const teamId = await createTeam("Handed Over Team", first, []);
            await buy(teamId, first);
            await db.teamMembership.update({ where: { teamId_accountId: { teamId, accountId: first } }, data: { accountId: second } });
            const [customer] = polar.teamCustomers(teamId);
            expect(answer(await post(`/v1/teams/${teamId}/billing/portal`, second))).toEqual({ status: 200, body: { url: `https://polar.sh/portal/${customer.id}` } });
            expect((await post(`/v1/teams/${teamId}/billing/portal`, first)).statusCode).not.toBe(200);
        });
    });

    it("keeps a Team's plan when its owner adds a person after choosing to end it", async () => {
        const [owner, first, joining] = [await createAccount(), await createAccount(), await createAccount()];
        const teamId = await createTeam("Ending Team", owner, [first]);
        await buy(teamId, owner);
        await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });

        await addMember(teamId, owner, joining);

        expect(polar.live(teamId)).toMatchObject({ units: 3, cancelAtPeriodEnd: false });
        expect(await readSeats(teamId, owner)).toMatchObject({ paidSeats: 3, billingActions: { cancellationScheduled: false } });
        expect(await db.team.findUniqueOrThrow({ where: { id: teamId } })).toMatchObject({ planCancellationScheduled: false });
    });

    it("fills a seat an ending Team already paid for and lets the plan end", async () => {
        const [owner, first, joining] = [await createAccount(), await createAccount(), await createAccount()];
        const teamId = await createTeam("Ending Team with a spare seat", owner, [first]);
        await buy(teamId, owner);
        await removeMember(teamId, owner, first, 1);
        await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });

        await addMember(teamId, owner, joining);

        expect(polar.live(teamId)).toMatchObject({ units: 2, cancelAtPeriodEnd: true });
        expect(polar.charges(teamId)).toHaveLength(1);
        expect(await db.team.findUniqueOrThrow({ where: { id: teamId } })).toMatchObject({ planCancellationScheduled: true });
    });

    it.each([{ ending: false }, { ending: true }])("refuses a seat whose payment fails and lets the owner try again (ending: $ending)", async ({ ending }) => {
        const [owner, joining] = [await createAccount(), await createAccount()];
        const teamId = await createTeam("Refused card Team", owner, []);
        await buy(teamId, owner);
        if (ending) await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });
        const requestId = await requestSeat(teamId, owner, joining);
        polar.state.cardRefused = true;
        const teamChanges = async () => (await db.accountChange.findUniqueOrThrow({
            where: { accountId_kind_entityId: { accountId: owner, kind: "account", entityId: TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1 } },
        })).cursor;
        const announced = await teamChanges();

        const refused = await approve(teamId, owner, requestId);

        expect({ status: refused.statusCode, body: refused.json() }).toEqual({ status: 402, body: { error: "payment_failed" } });
        expect(polar.live(teamId)).toMatchObject({ units: 1, cancelAtPeriodEnd: ending });
        expect((await readSeats(teamId, owner)).pendingRequests).toMatchObject([{ id: requestId, status: "pending_approval" }]);
        expect(await db.teamMembership.count({ where: { teamId, accountId: joining } })).toBe(0);
        // Other open pages hear that the request waits for the owner again.
        expect(await teamChanges()).toBeGreaterThan(announced);

        polar.state.cardRefused = false;
        const approved = await approve(teamId, owner, requestId);
        expect(approved.json(), approved.body).toMatchObject({ status: "confirmed" });
    });

    it("adds and charges each new person at once after an owner lets new seats through", async () => {
        const [owner, admin] = [await createAccount(), await createAccount()];
        const teamId = await createTeam("Automatic Team", owner, []);
        await db.teamMembership.create({ data: { teamId, accountId: admin, role: "admin" } });
        await buy(teamId, owner);
        const setAutomatic = (accountId: string, autoApproveSeats: boolean) =>
            post("/v1/teams/policy/set", accountId, { v: 1, teamId, autoApproveSeats });
        const isMember = async (accountId: string) =>
            await db.teamMembership.count({ where: { teamId, accountId, status: "active" } }) === 1;

        // Only an owner may agree to pay for people nobody asks about.
        const refused = await setAutomatic(admin, true);
        expect({ status: refused.statusCode, body: refused.json() }).toMatchObject({ status: 403, body: { error: "team_forbidden" } });
        expect(await readSeats(teamId, owner)).toMatchObject({ autoApproveSeats: false });

        const allowed = await setAutomatic(owner, true);
        expect(allowed.statusCode, allowed.body).toBe(200);
        expect(await readSeats(teamId, owner)).toMatchObject({ autoApproveSeats: true });
        const first = await createAccount();
        await requestSeat(teamId, admin, first);
        await vi.waitFor(async () => expect(await isMember(first)).toBe(true), { timeout: 10_000 });
        expect(polar.live(teamId).units).toBe(3);
        expect(polar.charges(teamId).slice(1)).toMatchObject([{ reason: "subscription_update", paid: true }]);

        // A refused card and an ending plan still come back to the owner.
        polar.state.cardRefused = true;
        const second = await createAccount();
        const secondId = await requestSeat(teamId, admin, second);
        await vi.waitFor(async () => expect((await readSeats(teamId, owner)).pendingRequests)
            .toMatchObject([{ id: secondId, status: "pending_approval" }]), { timeout: 10_000 });
        polar.state.cardRefused = false;
        await post("/v1/teams/seats/requests/decide", owner, { v: 1, teamId, requestId: secondId, decision: "reject" });
        expect(await db.accountChange.findUnique({
            where: { accountId_kind_entityId: { accountId: second, kind: "account", entityId: TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1 } },
        })).not.toBeNull();
        await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });
        const third = await createAccount();
        const thirdId = await requestSeat(teamId, admin, third);
        await vi.waitFor(async () => expect((await readSeats(teamId, owner)).pendingRequests)
            .toMatchObject([{ id: thirdId, status: "pending_approval" }]), { timeout: 10_000 });
        expect(polar.live(teamId)).toMatchObject({ units: 3, cancelAtPeriodEnd: true });
        expect(polar.charges(teamId)).toHaveLength(2);

        // Turned off again, the next person waits for an owner's yes.
        await setAutomatic(owner, false);
        await requestSeat(teamId, admin, await createAccount());
        expect((await readSeats(teamId, owner)).pendingRequests).toMatchObject([{ status: "pending_approval" }, { status: "pending_approval" }]);
    });

    it.each([
        ["confirmed", 409, "team_seat_request_conflict"],
        ["cancelled", 404, "team_not_found"],
    ] as const)("preserves a %s seat decision made before decline writes", async (status, code, error) => {
        const [owner, admin, joining] = [await createAccount(), await createAccount(), await createAccount()];
        const teamId = await createTeam("Contended seat", owner, []);
        await db.teamMembership.create({ data: { teamId, accountId: admin, role: "admin" } });
        await buy(teamId, owner);
        const requestId = await requestSeat(teamId, admin, joining);
        await db.teamSeatRequest.update({ where: { id: requestId }, data: { status: "pending_confirmation" } });
        const changeWhere = { accountId_kind_entityId: { accountId: joining, kind: "account", entityId: TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1 } };
        const before = await db.accountChange.findUnique({ where: changeWhere });
        const transaction = db.$transaction;
        let interleaved = false;

        // Inject the competing write at the database boundary. SQLite serializes
        // writers, so use the same transaction to reproduce the stale-read outcome.
        db.$transaction = ((run: (tx: Tx) => Promise<unknown>, options?: Parameters<typeof transaction>[1]) => transaction(async tx => {
            const delegate = tx.teamSeatRequest;
            const seatRequests = new Proxy(delegate, {
                get(target, prop) {
                    const method = Reflect.get(target, prop);
                    if (prop !== "update" && prop !== "updateMany") return method;
                    return async (args: Parameters<typeof delegate.updateMany>[0]) => {
                        if (!interleaved && args.where?.id === requestId && args.data.status === "cancelled") {
                            interleaved = true;
                            await delegate.update({ where: { id: requestId }, data: { status } });
                        }
                        return Reflect.apply(method, target, [args]);
                    };
                },
            });
            return run(new Proxy(tx, {
                get(target, prop) {
                    return prop === "teamSeatRequest" ? seatRequests : Reflect.get(target, prop);
                },
            }));
        }, options)) as typeof transaction;
        let response;
        try {
            response = await post("/v1/teams/seats/requests/decide", owner, { v: 1, teamId, requestId, decision: "reject" });
        } finally {
            db.$transaction = transaction;
        }
        expect(interleaved).toBe(true);
        expect({ status: response.statusCode, body: response.json() }).toEqual({ status: code, body: { error } });
        expect(await db.teamSeatRequest.findUniqueOrThrow({ where: { id: requestId }, select: { status: true } })).toEqual({ status });
        expect(await db.accountChange.findUnique({ where: changeWhere })).toEqual(before);
    });

    it("quotes what one more seat costs today", async () => {
        const [owner, first] = [await createAccount(), await createAccount()];
        const teamId = await createTeam("Quoted Team", owner, [first]);
        await buy(teamId, owner);
        polar.reachMidPeriod(teamId);
        const quoted = (await readSeats(teamId, owner)).nextSeatDueNowMinor;
        expect(Math.abs(quoted - SEAT_CENTS / 2)).toBeLessThanOrEqual(1);

        await removeMember(teamId, owner, first, 1);
        expect((await readSeats(teamId, owner)).nextSeatDueNowMinor).toBe(0);
    });

    it("takes an owner's own add as the yes to the seat's charge, and nobody else's", async () => {
        const [owner, admin] = [await createAccount(), await createAccount()];
        const teamId = await createTeam("Owner adds Team", owner, []);
        await db.teamMembership.create({ data: { teamId, accountId: admin, role: "admin" } });
        await buy(teamId, owner);
        const add = async (actor: string, accountId: string) =>
            await post("/v1/teams/members/add", actor, { v: 1, teamId, accountId, role: "member", historyAccess: "from_membership", approveSeat: true });

        const [first, second, third] = [await createAccount(), await createAccount(), await createAccount()];
        const added = await add(owner, first);
        expect(added.statusCode, added.body).toBe(200);
        expect(added.json()).toMatchObject({ accountId: first, role: "member", status: "active" });
        expect(polar.charges(teamId).slice(1)).toMatchObject([{ reason: "subscription_update", paid: true }]);

        // An admin can't say yes to the owner's money; the owner's own add then answers the waiting request.
        expect((await add(admin, second)).json()).toMatchObject({ outcome: "seat_pending" });
        expect((await readSeats(teamId, owner)).pendingRequests).toMatchObject([{ accountId: second, status: "pending_approval" }]);
        expect(polar.charges(teamId)).toHaveLength(2);
        expect((await add(owner, second)).json()).toMatchObject({ accountId: second, status: "active" });
        expect(polar.charges(teamId)).toHaveLength(3);

        // A refused card adds nobody; the same press works once the card does.
        polar.state.cardRefused = true;
        const refused = await add(owner, third);
        expect({ status: refused.statusCode, body: refused.json() }).toEqual({ status: 402, body: { error: "payment_failed" } });
        expect(await db.teamMembership.count({ where: { teamId, accountId: third } })).toBe(0);
        polar.state.cardRefused = false;
        polar.state.unitChangesDown = true;
        // Polar didn't answer: the yes stands, and the owner's next add brings the stuck person along.
        const stuck = await add(owner, third);
        expect({ status: stuck.statusCode, body: stuck.json() }).toMatchObject({ status: 200, body: { outcome: "seat_pending" } });
        polar.state.unitChangesDown = false;
        const fourth = await createAccount();
        expect((await add(owner, fourth)).json()).toMatchObject({ outcome: "seat_pending" });
        await vi.waitFor(async () => expect(await db.teamMembership.count({
            where: { teamId, accountId: { in: [third, fourth] }, status: "active" } })).toBe(2), { timeout: 10_000 });
        expect(polar.charges(teamId)).toHaveLength(5);
        expect((await readSeats(teamId, owner)).pendingRequests).toEqual([]);
    });

    it("charges an owner's invitation when it is accepted, without asking again, and lets an admin's wait", async () => {
        const [owner, admin] = [await createAccount(), await createAccount()];
        const teamId = await createTeam("Inviting Team", owner, []);
        await db.teamMembership.create({ data: { teamId, accountId: admin, role: "admin" } });
        const invite = async (actor: string, seat: object = { approveSeat: true }) => {
            const response = await post("/v1/teams/invitations/create", actor, { v: 1, teamId, role: "member",
                historyAccess: "from_membership", recipientEmail: null, requestKey: randomUUID(), ...seat });
            expect(response.statusCode, response.body).toBe(200);
            return response.json() as { invitation: { id: string }; joinUrl: string };
        };
        const accept = async (joinUrl: string) => {
            const accountId = await createAccount();
            const token = new URL(joinUrl).pathname.split("/").at(-1);
            const response = await post("/v1/team-invitations/accept", accountId, { v: 1, token });
            expect(response.json(), response.body).toMatchObject({ outcome: "seat_pending" });
            return accountId;
        };
        const joins = (accountId: string) => vi.waitFor(async () => expect(await db.teamMembership.count({
            where: { teamId, accountId, status: "active" } })).toBe(1), { timeout: 10_000 });
        const waits = async (accountId: string) => {
            expect((await readSeats(teamId, owner)).pendingRequests).toMatchObject([{ accountId, status: "pending_approval" }]);
            expect((await post("/v1/teams/seats/requests/decide", owner, { v: 1, teamId, decision: "reject",
                requestId: (await readSeats(teamId, owner)).pendingRequests[0].id })).statusCode).toBe(200);
        };

        // Before the Team has a plan no price stands beside the button, so there is no yes to keep.
        const early = await invite(owner);
        await buy(teamId, owner);
        await waits(await accept(early.joinUrl));
        expect(polar.charges(teamId)).toHaveLength(1);

        // Nothing is charged for the invitation itself.
        const link = await invite(owner);
        expect(polar.charges(teamId)).toHaveLength(1);
        await joins(await accept(link.joinUrl));
        expect(polar.charges(teamId).slice(1)).toMatchObject([{ reason: "subscription_update", paid: true }]);

        // A fresh link can go to anybody: the owner's keeps their yes, an admin's waits.
        const renew = async (actor: string) => (await post("/v1/teams/invitations/reissue", actor, { v: 1, teamId,
            invitationId: (await invite(owner)).invitation.id, recipientEmail: null, requestKey: randomUUID() })).json().joinUrl;
        await waits(await accept(await renew(admin)));
        expect(polar.charges(teamId)).toHaveLength(2);
        await joins(await accept(await renew(owner)));
        expect(polar.charges(teamId)).toHaveLength(3);

        // An admin's invitation, or an owner's made without seeing the price, waits.
        await waits(await accept((await invite(admin)).joinUrl));
        await waits(await accept((await invite(owner, {})).joinUrl));

        // An ending plan isn't renewed by somebody joining: the owner is asked.
        const late = await invite(owner);
        await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });
        await vi.waitFor(() => expect(polar.live(teamId).cancelAtPeriodEnd).toBe(true), { timeout: 10_000 });
        const lateJoiner = await accept(late.joinUrl);
        await vi.waitFor(() => waits(lateJoiner), { timeout: 10_000 });
        expect(polar.charges(teamId)).toHaveLength(3);
    });

    it("lets a waiting request follow a corrected role", async () => {
        const [owner, admin] = [await createAccount(), await createAccount()];
        const teamId = await createTeam("Corrected Team", owner, []);
        await db.teamMembership.create({ data: { teamId, accountId: admin, role: "admin" } });
        await buy(teamId, owner);
        const add = async (accountId: string, role: string) =>
            await post("/v1/teams/members/add", admin, { v: 1, teamId, accountId, role, historyAccess: "from_membership" });
        const setRole = async (membershipId: string, role: string) =>
            await post("/v1/teams/members/role/set", admin, { v: 1, teamId, membershipId, role });
        const waiting = async () => (await readSeats(teamId, owner)).pendingRequests;

        // Someone new: member becomes admin, and an approval of the old role no longer counts.
        const joining = await createAccount();
        const asMember = (await add(joining, "member")).json().requestId;
        const corrected = await add(joining, "admin");
        expect(corrected.statusCode, corrected.body).toBe(200);
        expect(await waiting()).toMatchObject([{ id: corrected.json().requestId, requestedRole: "admin", status: "pending_approval" }]);
        expect((await approve(teamId, owner, asMember)).statusCode).toBe(404);
        // Billing is adding it already: the check of today decides.
        polar.state.unitChangesDown = true;
        await approve(teamId, owner, corrected.json().requestId);
        polar.state.unitChangesDown = false;
        for (const role of ["member", "guest"]) expect((await add(joining, role)).json()).toMatchObject({ error: "team_seat_request_conflict" });
        await approve(teamId, owner, corrected.json().requestId);
        expect(await db.teamMembership.findFirstOrThrow({ where: { teamId, accountId: joining } })).toMatchObject({ role: "admin" });
        expect(polar.charges(teamId)).toHaveLength(2);

        // Someone new, after all as a guest: they join and nothing waits or is charged.
        const visitor = await createAccount();
        await add(visitor, "member");
        expect((await add(visitor, "guest")).json()).toMatchObject({ accountId: visitor, role: "guest" });
        expect(await waiting()).toEqual([]);

        // A guest whose new role waits: corrected, then taken back.
        const guest = await db.teamMembership.findFirstOrThrow({ where: { teamId, accountId: visitor }, select: { id: true } });
        await setRole(guest.id, "member");
        await setRole(guest.id, "admin");
        expect(await waiting()).toMatchObject([{ accountId: visitor, requestedRole: "admin" }]);
        expect((await setRole(guest.id, "guest")).json()).toMatchObject({ role: "guest" });
        expect(await waiting()).toEqual([]);

        // A suspended person who waits to come back.
        const member = await db.teamMembership.create({
            data: { teamId, accountId: await createAccount(), role: "member", status: "suspended" }, select: { id: true, accountId: true } });
        await post("/v1/teams/members/reactivate", admin, { v: 1, teamId, membershipId: member.id });
        expect((await setRole(member.id, "admin")).json()).toMatchObject({ role: "admin", status: "suspended" });
        const [back] = await waiting();
        expect(back).toMatchObject({ accountId: member.accountId, requestedRole: "admin" });
        expect((await approve(teamId, owner, back.id)).json()).toMatchObject({ status: "confirmed" });
        expect(polar.charges(teamId)).toHaveLength(3);
    });

    it("adds everyone let through after Polar failed once for the first of them", async () => {
        const owner = await createAccount();
        const teamId = await createTeam("Interrupted Team", owner, []);
        await buy(teamId, owner);
        await post("/v1/teams/policy/set", owner, { v: 1, teamId, autoApproveSeats: true });
        const people = [await createAccount(), await createAccount(), await createAccount()];
        const members = () => db.teamMembership.count({ where: { teamId, accountId: { in: people }, status: "active" } });
        /** Polar has heard the attempt when it is asked for the change, whatever it answers. */
        const failOnce = async (state: "unitChangesDown" | "unitAnswersLost", accountId: string) => {
            const attempts = polar.unitChangeAttempts();
            polar.state[state] = true;
            await requestSeat(teamId, owner, accountId);
            await vi.waitFor(() => expect(polar.unitChangeAttempts()).toBeGreaterThan(attempts), { timeout: 10_000 });
            await vi.waitFor(async () => expect((await readSeats(teamId, owner)).pendingRequests)
                .toMatchObject([{ accountId, status: "pending_confirmation" }]));
            polar.state[state] = false;
        };

        // The next person brings the first one along.
        await failOnce("unitChangesDown", people[0]!);
        await requestSeat(teamId, owner, people[1]!);
        await vi.waitFor(async () => expect(await members()).toBe(2), { timeout: 10_000 });
        expect(polar.live(teamId).units).toBe(3);
        expect(polar.charges(teamId)).toHaveLength(3);

        // Nobody else is added: the Team's own reconcile finishes a seat that is already paid.
        await failOnce("unitAnswersLost", people[2]!);
        await deliver(teamId);
        await vi.waitFor(async () => expect(await members()).toBe(3), { timeout: 10_000 });
        expect(polar.live(teamId).units).toBe(4);
        expect(polar.charges(teamId)).toHaveLength(4);
        expect((await readSeats(teamId, owner)).pendingRequests).toEqual([]);
    });

    describe("seat requests and removals that overlap", () => {
        const startTeam = async (memberCount: number) => {
            const owner = await createAccount();
            const members = await Promise.all(Array.from({ length: memberCount - 1 }, () => createAccount()));
            const teamId = await createTeam("Overlap Team", owner, members);
            await buy(teamId, owner);
            return { owner, members, teamId };
        };
        /** Two approved seats Polar has not heard of yet; the second yes tries the first one again before its own turn. */
        const approveBothDuringOutage = async (teamId: string, owner: string, firstId: string, secondId: string) => {
            polar.state.unitChangesDown = true;
            expect((await approve(teamId, owner, firstId)).statusCode).toBe(502);
            const attempts = polar.unitChangeAttempts();
            expect((await approve(teamId, owner, secondId)).json()).toMatchObject({ status: "pending_confirmation" });
            await vi.waitFor(() => expect(polar.unitChangeAttempts()).toBeGreaterThan(attempts), { timeout: 10_000 });
            polar.state.unitChangesDown = false;
        };
        const isMember = async (teamId: string, accountId: string) =>
            await db.teamMembership.count({ where: { teamId, accountId, status: "active" } }) === 1;

        it("lowers the next bill after a removal while a seat Polar never received still waits", async () => {
            const { owner, members, teamId } = await startTeam(3);
            const joining = await createAccount();
            const requestId = await requestSeat(teamId, owner, joining);
            polar.state.unitChangesDown = true;
            expect((await approve(teamId, owner, requestId)).statusCode).toBe(502);
            polar.state.unitChangesDown = false;

            const leaving = await db.teamMembership.findFirstOrThrow({ where: { teamId, accountId: members[0]! }, select: { id: true } });
            let lowered: number | null = null;
            polar.interleaveNextUnitChange(async () => { lowered = polar.live(teamId).pendingUnits; });
            await post("/v1/teams/members/remove", owner, { v: 1, teamId, membershipId: leaving.id });

            // The bill is lowered, then the waiting person gets the seat that is still paid for.
            await vi.waitFor(async () => expect(await isMember(teamId, joining)).toBe(true), { timeout: 10_000 });
            expect(lowered).toBe(2);
            expect(polar.live(teamId)).toMatchObject({ units: 3, pendingUnits: null });
            expect(polar.charges(teamId)).toHaveLength(1);
        });

        it("keeps a seat Polar added although its answer was lost, and charges it once", async () => {
            const { owner, teamId } = await startTeam(3);
            const joining = await createAccount();
            const requestId = await requestSeat(teamId, owner, joining);
            polar.state.unitAnswersLost = true;
            expect((await approve(teamId, owner, requestId)).statusCode).toBe(502);
            polar.state.unitAnswersLost = false;
            await deliver(teamId);
            expect(polar.live(teamId)).toMatchObject({ units: 4, pendingUnits: null });

            const retried = await approve(teamId, owner, requestId);
            expect(retried.statusCode, retried.body).toBe(200);
            expect(retried.json()).toMatchObject({ status: "confirmed" });
            expect(await isMember(teamId, joining)).toBe(true);
            expect(polar.charges(teamId)).toHaveLength(2);
        });

        it("admits only one of two overlapping approvals for the last available seat", async () => {
            const { owner, teamId } = await startTeam(3);
            env.HAPPIER_TEAMS__MAX_MEMBERS = "4";
            vi.stubEnv("HAPPIER_TEAMS__MAX_MEMBERS", "4");
            const [first, second] = [await createAccount(), await createAccount()];
            const firstId = await requestSeat(teamId, owner, first);
            const secondId = await requestSeat(teamId, owner, second);
            const providerAccepted = Promise.withResolvers<void>();
            const answer = Promise.withResolvers<void>();
            polar.interleaveNextUnitChange(async () => {
                providerAccepted.resolve();
                await answer.promise;
            });

            const leading = approve(teamId, owner, firstId);
            try {
                await Promise.race([providerAccepted.promise, leading.then(response => {
                    throw new Error(`First approval finished before the provider accepted it: ${response.body}`);
                })]);
                const following = await approve(teamId, owner, secondId);
                expect(following.statusCode, following.body).toBe(200);
                expect(following.json()).toMatchObject({ status: "pending_confirmation" });
            } finally {
                answer.resolve();
                await leading;
            }
            const confirmed = await leading;
            expect(confirmed.statusCode, confirmed.body).toBe(200);
            expect(confirmed.json()).toMatchObject({ status: "confirmed" });
            await vi.waitFor(async () => expect(await readSeats(teamId, owner)).toMatchObject({
                paidSeats: 4, pendingRequests: [{ id: secondId, status: "pending_approval" }],
            }));
            expect(await isMember(teamId, first)).toBe(true);
            expect(await isMember(teamId, second)).toBe(false);
            expect(polar.live(teamId)).toMatchObject({ units: 4, pendingUnits: null });
            expect(polar.charges(teamId).slice(1)).toEqual([
                expect.objectContaining({ reason: "subscription_update", paid: true }),
            ]);
        });

        it.each([
            { first: "older", ending: false }, { first: "newer", ending: false }, { first: "newer", ending: true },
        ])("adds both people when two approvals overlap, $first first (ending: $ending)", async ({ first, ending }) => {
            const { owner, teamId } = await startTeam(3);
            if (ending) await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });
            const joining = [await createAccount(), await createAccount()];
            const older = await requestSeat(teamId, owner, joining[0]!);
            const newer = await requestSeat(teamId, owner, joining[1]!);
            const [leading, following] = first === "older" ? [older, newer] : [newer, older];
            polar.interleaveNextUnitChange(async () => { await approve(teamId, owner, following); });

            await approve(teamId, owner, leading);

            await vi.waitFor(async () => {
                for (const accountId of joining) expect(await isMember(teamId, accountId)).toBe(true);
                expect(polar.live(teamId).units).toBe(5);
                expect(await readSeats(teamId, owner)).toMatchObject({ paidSeats: 5, pendingRequests: [] });
            }, { timeout: 10_000 });
            // Each seat is charged when it starts, and nothing is left for the next bill.
            const added = polar.charges(teamId).slice(1);
            expect(added).toHaveLength(2);
            for (const charge of added) {
                expect(charge).toMatchObject({ reason: "subscription_update", paid: true });
                expect(Math.abs(charge.amount - SEAT_CENTS)).toBeLessThanOrEqual(1);
            }
            expect(polar.owedOnNextBill(teamId)).toBe(0);
            expect(polar.live(teamId).cancelAtPeriodEnd).toBe(false);
            expect(await db.team.findUniqueOrThrow({ where: { id: teamId } })).toMatchObject({ planCancellationScheduled: false });
        });

        it.each([{ outcome: "declined" }, { outcome: "refused by the card" }])("continues an approved seat once the one before it is $outcome", async ({ outcome }) => {
            const { owner, teamId } = await startTeam(3);
            const [blocked, waiting] = [await createAccount(), await createAccount()];
            const blockedId = await requestSeat(teamId, owner, blocked);
            const waitingId = await requestSeat(teamId, owner, waiting);
            await approveBothDuringOutage(teamId, owner, blockedId, waitingId);

            if (outcome === "declined") {
                await post("/v1/teams/seats/requests/decide", owner, { v: 1, teamId, requestId: blockedId, decision: "reject" });
                await vi.waitFor(async () => expect(await isMember(teamId, waiting)).toBe(true), { timeout: 10_000 });
                expect(polar.live(teamId).units).toBe(4);
            } else {
                // The same card pays for both, so both come back to the owner instead of one staying half added.
                polar.state.cardRefused = true;
                expect((await approve(teamId, owner, blockedId)).statusCode).toBe(402);
                await vi.waitFor(async () => expect((await readSeats(teamId, owner)).pendingRequests).toMatchObject([
                    { id: blockedId, status: "pending_approval" }, { id: waitingId, status: "pending_approval" },
                ]), { timeout: 10_000 });
            }
        });

        it("asks the owner again before a waiting seat renews a Team that is set to end", async () => {
            const { owner, teamId } = await startTeam(3);
            const declinedId = await requestSeat(teamId, owner, await createAccount());
            const waiting = await createAccount();
            const waitingId = await requestSeat(teamId, owner, waiting);
            await approveBothDuringOutage(teamId, owner, declinedId, waitingId);
            await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });

            await post("/v1/teams/seats/requests/decide", owner, { v: 1, teamId, requestId: declinedId, decision: "reject" });

            await vi.waitFor(async () => expect((await readSeats(teamId, owner)).pendingRequests)
                .toMatchObject([{ id: waitingId, status: "pending_approval" }]), { timeout: 10_000 });
            expect(polar.live(teamId)).toMatchObject({ units: 3, cancelAtPeriodEnd: true });
            expect(polar.charges(teamId)).toHaveLength(1);

            // The owner's own yes buys the seat and keeps the plan.
            expect((await approve(teamId, owner, waitingId)).json()).toMatchObject({ status: "confirmed" });
            expect(polar.live(teamId)).toMatchObject({ units: 4, cancelAtPeriodEnd: false });
        });

        it.each([{ answer: "unitAnswersLost" }, { answer: "unitAnswersCutOff" }] as const)("keeps a charged seat and its plan when Polar's answer is lost on a Team that is set to end ($answer)", async ({ answer }) => {
            const { owner, teamId } = await startTeam(3);
            const joining = await createAccount();
            const requestId = await requestSeat(teamId, owner, joining);
            await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });
            polar.state[answer] = true;
            expect((await approve(teamId, owner, requestId)).statusCode).toBe(502);
            polar.state[answer] = false;
            expect(polar.live(teamId)).toMatchObject({ units: 4, cancelAtPeriodEnd: false });

            expect((await approve(teamId, owner, requestId)).json()).toMatchObject({ status: "confirmed" });
            expect(polar.charges(teamId)).toHaveLength(2);
            expect(await db.team.findUniqueOrThrow({ where: { id: teamId } })).toMatchObject({ paidSeats: 4, planCancellationScheduled: false });
        });

        it("continues the next approved seat when the person before it leaves the Team", async () => {
            const { owner, teamId } = await startTeam(3);
            const [guest, waiting] = [await createAccount(), await createAccount()];
            const membership = await db.teamMembership.create({ data: { teamId, accountId: guest, role: "guest" } });
            const promoted = await post("/v1/teams/members/role/set", owner, { v: 1, teamId, membershipId: membership.id, role: "member" });
            expect(promoted.statusCode, promoted.body).toBe(200);
            const waitingId = await requestSeat(teamId, owner, waiting);
            await approveBothDuringOutage(teamId, owner, promoted.json().requestId, waitingId);

            const removed = await post("/v1/teams/members/remove", owner, { v: 1, teamId, membershipId: membership.id });
            expect(removed.statusCode, removed.body).toBe(200);

            await vi.waitFor(async () => expect(await isMember(teamId, waiting)).toBe(true), { timeout: 10_000 });
            expect(polar.live(teamId).units).toBe(4);
        });

        it("does not let an old approval answer a later request of the same person", async () => {
            const { owner, teamId } = await startTeam(3);
            const joining = await createAccount();
            const declinedId = await requestSeat(teamId, owner, joining);
            await post("/v1/teams/seats/requests/decide", owner, { v: 1, teamId, requestId: declinedId, decision: "reject" });
            const asAdmin = await post("/v1/teams/members/add", owner, { v: 1, teamId, accountId: joining, role: "admin", historyAccess: "all_existing" });
            expect(asAdmin.statusCode, asAdmin.body).toBe(200);
            const adminRequestId = asAdmin.json().requestId;

            const stale = await approve(teamId, owner, declinedId);
            expect(stale.statusCode, stale.body).toBe(404);
            expect(await isMember(teamId, joining)).toBe(false);

            expect((await approve(teamId, owner, adminRequestId)).json()).toMatchObject({ status: "confirmed" });
            // The same approval sent twice still reports the seat it added.
            expect((await approve(teamId, owner, adminRequestId)).json()).toMatchObject({ status: "confirmed" });
            expect(polar.charges(teamId)).toHaveLength(2);
        });

        it.each([{ when: "before" }, { when: "during" }])("charges nobody for a seat the Home's member limit no longer allows, filled $when the charge", async ({ when }) => {
            const { owner, teamId } = await startTeam(2);
            env.HAPPIER_TEAMS__MAX_MEMBERS = "3";
            vi.stubEnv("HAPPIER_TEAMS__MAX_MEMBERS", "3");
            const [joining, guest] = [await createAccount(), await createAccount()];
            const requestId = await requestSeat(teamId, owner, joining);
            const fillLastPlace = async () => {
                const added = await post("/v1/teams/members/add", owner, { v: 1, teamId, accountId: guest, role: "guest", historyAccess: "from_membership" });
                expect(added.statusCode, added.body).toBe(200);
            };
            if (when === "before") await fillLastPlace();
            else polar.interleaveNextUnitChange(fillLastPlace);

            const refused = await approve(teamId, owner, requestId);

            // The owner reads why, and decides again when there is a place.
            expect.soft({ status: refused.statusCode, body: refused.json() }).toEqual({ status: 409, body: { error: "team_member_limit_reached" } });
            expect(await isMember(teamId, joining)).toBe(false);
            await deliver(teamId);
            expect.soft(await readSeats(teamId, owner)).toMatchObject({ paidSeats: 2, pendingRequests: [{ id: requestId, status: "pending_approval" }] });
            // What was charged in between comes back on the next bill.
            await vi.waitFor(() => expect(polar.live(teamId)).toMatchObject({ units: 2, pendingUnits: null }), { timeout: 10_000 });
            const charged = polar.charges(teamId).slice(1).reduce((sum, charge) => sum + charge.amount, 0);
            expect(charged > 0).toBe(when === "during");
            expect(Math.abs(charged + polar.owedOnNextBill(teamId))).toBeLessThanOrEqual(1);

            vi.stubEnv("HAPPIER_TEAMS__MAX_MEMBERS", "4");
            env.HAPPIER_TEAMS__MAX_MEMBERS = "4";
            expect((await approve(teamId, owner, requestId)).json()).toMatchObject({ status: "confirmed" });
            expect(await isMember(teamId, joining)).toBe(true);
        });

        it("lets a Team that was set to end still end when the person got no place after the charge", async () => {
            const { owner, teamId } = await startTeam(2);
            env.HAPPIER_TEAMS__MAX_MEMBERS = "3";
            vi.stubEnv("HAPPIER_TEAMS__MAX_MEMBERS", "3");
            const [joining, guest] = [await createAccount(), await createAccount()];
            const requestId = await requestSeat(teamId, owner, joining);
            await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });
            polar.interleaveNextUnitChange(async () => {
                await post("/v1/teams/members/add", owner, { v: 1, teamId, accountId: guest, role: "guest", historyAccess: "from_membership" });
            });
            const errors = vi.spyOn(logger, "error");
            onTestFinished(() => errors.mockRestore());

            expect((await approve(teamId, owner, requestId)).json()).toEqual({ error: "team_member_limit_reached" });
            await vi.waitFor(() => expect(polar.live(teamId)).toMatchObject({ units: 2, cancelAtPeriodEnd: true }), { timeout: 10_000 });
            await deliver(teamId);
            expect(await readSeats(teamId, owner)).toMatchObject({
                pendingRequests: [{ id: requestId, status: "pending_approval" }], billingActions: { cancellationScheduled: true, cancellationPending: false },
            });
            expect(await db.team.findUniqueOrThrow({ where: { id: teamId } })).toMatchObject({ paidSeats: 2, planCancellationScheduled: true });
            const charged = polar.charges(teamId).slice(1).reduce((sum, charge) => sum + charge.amount, 0);
            expect(charged).toBeGreaterThan(0);
            expect(Math.abs(charged + polar.owedOnNextBill(teamId))).toBeLessThanOrEqual(1);
            // No later bill uses that credit, so the operator has to learn what to refund.
            const logged = errors.mock.calls.map(([fields]) => fields as { teamId?: string; creditMinor?: number }).filter(fields => fields.creditMinor !== undefined);
            expect(logged).toEqual([expect.objectContaining({ teamId, subscriptionId: polar.live(teamId).id, currency: "usd" })]);
            expect(Math.abs(logged[0]!.creditMinor! - charged)).toBeLessThanOrEqual(1);
        });

        it("still says that a Team ends, and when, while Polar cannot be read", async () => {
            const { owner, teamId } = await startTeam(2);
            await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });
            await deliver(teamId);
            const { billingActions } = await readSeats(teamId, owner);
            expect(billingActions).toMatchObject({ cancellationScheduled: true, cancellationAvailable: false, periodEndsAt: expect.any(String) });
            polar.state.teamListDown = true;
            expect((await readSeats(teamId, owner)).billingActions).toEqual(billingActions);
        });

        it("lets a Team that was set to end still end when the owner declines during the charge", async () => {
            const { owner, teamId } = await startTeam(2);
            const requestId = await requestSeat(teamId, owner, await createAccount());
            await post("/v1/teams/billing/cancel", owner, { v: 1, teamId });
            polar.interleaveNextUnitChange(async () => {
                await post("/v1/teams/seats/requests/decide", owner, { v: 1, teamId, requestId, decision: "reject" });
            });
            await approve(teamId, owner, requestId);
            await vi.waitFor(() => expect(polar.live(teamId)).toMatchObject({ units: 2, cancelAtPeriodEnd: true }), { timeout: 10_000 });
            expect(await readSeats(teamId, owner)).toMatchObject({ pendingRequests: [] });
        });

        it.each([{ when: "before" }, { when: "during" }])("holds no paid seat for a guest suspended $when the charge", async ({ when }) => {
            const { owner, teamId } = await startTeam(2);
            const guest = await createAccount();
            const added = await post("/v1/teams/members/add", owner, { v: 1, teamId, accountId: guest, role: "guest", historyAccess: "from_membership" });
            expect(added.statusCode, added.body).toBe(200);
            const request = await db.teamSeatRequest.create({ data: { teamId, accountId: guest, requestedRole: "member",
                historyAccess: "from_membership", status: "pending_approval" }, select: { id: true } });
            const setStatus = async (status: "active" | "suspended") => {
                await db.teamMembership.update({ where: { teamId_accountId: { teamId, accountId: guest } }, data: { status } });
            };
            if (when === "before") await setStatus("suspended");
            else polar.interleaveNextUnitChange(() => setStatus("suspended"));

            const refused = await approve(teamId, owner, request.id);
            expect.soft({ status: refused.statusCode, body: refused.json() }).toEqual({ status: 409, body: { error: "team_seat_admission_unavailable" } });
            expect.soft(await readSeats(teamId, owner)).toMatchObject({ pendingRequests: [{ id: request.id, status: "pending_approval" }] });
            await vi.waitFor(() => expect(polar.live(teamId).units).toBe(2), { timeout: 10_000 });
            expect(polar.charges(teamId)).toHaveLength(when === "during" ? 2 : 1);

            await setStatus("active");
            expect((await approve(teamId, owner, request.id)).json()).toMatchObject({ status: "confirmed" });
        });

        it("lowers the next bill although Polar's order list fails, and records the payment later", async () => {
            const { owner, members, teamId } = await startTeam(3);
            polar.state.ordersDown = true;
            await removeMember(teamId, owner, members[0]!, 2);
            polar.reachPeriodEnd(teamId);
            const recorded = () => db.billingRevenueEntry.count({ where: { accountId: owner } });
            const before = await recorded();
            await deliver(teamId, "order.paid", 502);
            expect(await db.team.findUniqueOrThrow({ where: { id: teamId } })).toMatchObject({ paidSeats: 2 });
            polar.state.ordersDown = false;
            await deliver(teamId, "order.paid");
            expect(await recorded()).toBe(before + 1);
        });

        it("grants nothing for a checkout whose order can't be read", async () => {
            const owner = await createAccount();
            const teamId = await createTeam("Unproven Team", owner, []);
            const { checkoutId } = (await post(`/v1/teams/${teamId}/billing/checkout`, owner)).json();
            polar.pay(checkoutId);
            polar.state.ordersDown = true;
            expect((await post("/v1/billing/refresh", owner, { teamId, checkoutId })).statusCode).toBe(502);
            expect(await db.team.findUniqueOrThrow({ where: { id: teamId } })).toMatchObject({ paidSeats: 0 });
        });
    });
});
