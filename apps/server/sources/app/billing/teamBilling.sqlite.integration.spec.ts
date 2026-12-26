import { HAPPIER_CLOUD_PLANS_CONFIG_V1 } from '@happier-dev/protocol/plans/happierCloudPlansCatalog';
import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createAuthenticatedTestApp } from "@/app/api/testkit/sqliteFastify";
import { resolvePlansFeature } from "@/app/features/plansFeature";
import { admitAutomationRunTx } from "@/app/automations/automationRunAdmissionService";
import { registerAccountPlanRoute } from "@/app/plans/registerAccountPlanRoute";
import { createPresentUserSessionAccessAuthentication } from "@/app/session/access/sessionAccessAuthentication.testkit";
import { applySessionTurnMutation } from "@/app/session/sessionWriteService";
import { createTeamInvitationForActorInTx } from "@/app/teams/invitations/invitationService";
import { archiveTeamInTx } from "@/app/teams/lifecycle";
import { removeTeamMemberForActorInTx, setTeamMemberRoleForActorInTx } from "@/app/teams/memberships/memberAdministration";
import { admitTeamMemberInTx } from "@/app/teams/memberships/membershipService";
import { registerTeamMemberRoutes } from "@/app/teams/memberships/registerTeamMemberRoutes";
import { db } from "@/storage/db";
import { inTx } from "@/storage/inTx";
import { createDatabaseIntegrationHarness } from "@/testkit/databaseIntegrationHarness";
import { observeSqliteRequests } from "@/testkit/observeSqliteRequests";
import { billingRoutes } from "./registerBillingRoutes";
import { createPolarClient, type PolarUnitProration } from "./polarClient";
import { confirmPendingTeamSeatRequest, reconcileTeamBilling } from "./reconcileTeamBilling";
import { ACCOUNT_PLAN_CHANGE_ENTITY_ID } from "@happier-dev/protocol/plans/accountPlanV1";
import { registerTeamBillingRoutes } from "./registerTeamBillingRoutes";
import { drainTeamBillingCancellationOutbox } from "./teamBillingCancellation";
import { countActiveTeamSeats } from "./teamSeats";

const productId = "34c6bbff-168b-45a7-a383-d9a54ea1cdad";
const signingKey = Buffer.from("team-polar-webhook-signing-key");

describe("Team seats and checkout (database integration)", () => {
    let harness: Awaited<ReturnType<typeof createDatabaseIntegrationHarness>>;
    beforeAll(async () => {
        harness = await createDatabaseIntegrationHarness({ tempDirPrefix: "happier-team-billing-", initAuth: false });
    }, 120_000);
    afterAll(async () => { if (harness) await harness.close(); });

    it("shares run allowances across seated members after Polar confirms a promotion", async () => {
        const periodEnd = new Date(Date.now() + 30 * 86_400_000);
        const team = await db.team.create({ data: { name: "Team with a shared turn allowance", paidSeats: 1, planEndsAt: periodEnd } });
        const createAccount = () => db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        const [owner, guest] = await Promise.all([createAccount(), createAccount()]);
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });
        const membership = await db.teamMembership.create({ data: { teamId: team.id, accountId: guest.id, role: "guest" } });
        const env = {
            POLAR_ACCESS_TOKEN: "polar_oat_team_fixture",
            HAPPIER_FEATURE_PLANS__ENABLED: "true",
            HAPPIER_PLANS__CONFIG: JSON.stringify({
                v: 1, graceDays: 90, supporter: null,
                plans: [{ id: "plus", name: "Plus", prices: [], limits: {
                    sessionRetentionDays: null, subagentRetentionDays: null, toolOutputRetentionDays: null,
                    pinnedSessions: null, artifactStorageBytes: null, concurrentInteractiveRuns: 2, automationConcurrentRuns: 1,
                } }],
                teams: { freeSeats: 3, limitsFromPlanId: "plus", polarProductId: productId, seatPrices: [] },
            }),
        };
        let providerUnits = 1;
        const polar = createPolarClient({ accessToken: "fixture", baseUrl: "https://api.polar.sh", webhookSecret: null }, async (url, init) => {
            const path = new URL(String(url)).pathname;
            if (path === "/v1/subscriptions/pool-subscription" && init?.method === "PATCH") {
                providerUnits = JSON.parse(String(init.body)).units;
                return Response.json({ units: providerUnits });
            }
            if (path === "/v1/subscriptions/") return Response.json({
                items: [{ id: "pool-subscription", product_id: productId, status: "active", units: providerUnits,
                    recurring_interval: "month", current_period_end: periodEnd.toISOString(), metadata: { team_id: team.id },
                    product: { metadata: { happier_kind: "team" } } }],
                pagination: { max_page: 1, total_count: 1 },
            });
            return Response.json({ items: [], pagination: { max_page: 1, total_count: 0 } });
        });
        const app = createAuthenticatedTestApp();
        registerTeamBillingRoutes(app, { env, polar, canVerifyCheckout: true });
        registerAccountPlanRoute(app);
        Object.entries(env).forEach(([key, value]) => vi.stubEnv(key, value));
        try {
            const request = await inTx(tx => setTeamMemberRoleForActorInTx(tx, {
                teamId: team.id, actorAccountId: owner.id, membershipId: membership.id, role: "member",
            }));
            expect(request).toMatchObject({ ok: true, outcome: "seat_pending" });
            const pending = await db.teamSeatRequest.findFirstOrThrow({ where: { teamId: team.id, accountId: guest.id } });
            const decision = (accountId: string) => app.inject({
                method: "POST", url: "/v1/teams/seats/requests/decide", headers: { "x-test-user-id": accountId },
                payload: { v: 1, teamId: team.id, requestId: pending.id, decision: "approve" },
            });
            expect((await decision(guest.id)).statusCode).toBe(403);
            expect(providerUnits).toBe(1);
            const confirmed = await decision(owner.id);
            expect(confirmed.statusCode, confirmed.body).toBe(200);
            expect(confirmed.json()).toMatchObject({ status: "confirmed" });
            expect(providerUnits).toBe(2);
            const begin = async (accountId: string) => {
                const session = await db.session.create({ data: { accountId, tag: randomUUID(), metadata: "{}" } });
                return applySessionTurnMutation({ actorUserId: accountId, authentication: createPresentUserSessionAccessAuthentication(),
                    mutation: { v: 1, sessionId: session.id, turnId: randomUUID(), mutationId: randomUUID(),
                        observedAt: Date.now(), action: "begin", workDepth: 0 } });
            };
            const ownersTurns = [await begin(owner.id), await begin(owner.id), await begin(owner.id)];
            const promotedMemberTurn = await begin(guest.id);
            const refused = await begin(guest.id);
            const createAutomation = async (accountId: string) => {
                const machine = await db.machine.create({ data: { id: randomUUID(), accountId, kind: "persistent", metadata: "{}" } });
                return db.automation.create({ data: { accountId, name: "Shared allowance", enabled: true, targetType: "new_session",
                    templateCiphertext: JSON.stringify({ kind: "happier_automation_template_plain_v1", payload: { prompt: "ping" } }),
                    templateVersion: 1, assignments: { create: { machineId: machine.id, enabled: true, priority: 0 } } } });
            };
            const [ownerAutomation, promotedMemberAutomation] = await Promise.all([createAutomation(owner.id), createAutomation(guest.id)]);
            const run = (automation: typeof ownerAutomation) => {
                const now = new Date();
                return inTx(tx => admitAutomationRunTx({ tx, accountId: automation.accountId, automationId: automation.id, now,
                    cause: { kind: "manual", invokedAt: now.getTime() }, manualIdempotencyKey: randomUUID() }));
            };
            const ownerRuns = [await run(ownerAutomation), await run(ownerAutomation)];
            const refusedRun = await run(promotedMemberAutomation);
            const plan = await app.inject({ method: "GET", url: "/v1/account/plan?includeQuota=1",
                headers: { "x-test-user-id": guest.id } });
            expect(plan.statusCode, plan.body).toBe(200);
            expect.soft(ownersTurns.map(result => result.ok)).toEqual([true, true, true]);
            expect.soft(promotedMemberTurn).toMatchObject({ ok: true });
            expect.soft(plan.json()).toMatchObject({
                limits: { concurrentInteractiveRuns: 4, automationConcurrentRuns: 2 },
                quota: { live: { concurrentAgents: 4, workflowRuns: 2 } },
            });
            expect.soft(refused).toMatchObject({ ok: false, code: "concurrent_interactive_runs_limit", limit: 4, current: 4 });
            expect.soft(ownerRuns.map(result => result.kind)).toEqual(["admitted", "admitted"]);
            expect.soft(refusedRun).toEqual({ kind: "ineligible", reason: "concurrentRunLimitReached" });
            await db.team.update({ where: { id: team.id }, data: { paidSeats: 3 } });
            const seats = await app.inject({
                method: "POST", url: "/v1/teams/billing/seats", headers: { "x-test-user-id": owner.id },
                payload: { v: 1, teamId: team.id },
            });
            expect(seats.statusCode, seats.body).toBe(200);
            expect(seats.json()).toMatchObject({ paidSeats: 3, activeMemberCount: 2, activeGuestCount: 0 });
            const guests = await Promise.all(Array.from({ length: 10 }, createAccount));
            await db.teamMembership.createMany({ data: guests.map(account => ({ teamId: team.id, accountId: account.id, role: "guest" })) });
            const nextGuest = await createAccount();
            await expect(inTx(tx => admitTeamMemberInTx(tx, {
                teamId: team.id, accountId: nextGuest.id, role: "guest", historyAccess: "from_membership",
            }))).resolves.toEqual({ ok: false, error: "team_seats_required", details: { current: 10, free: 10 } });
        } finally {
            await app.close();
            vi.unstubAllEnvs();
        }
    });

    it("commits cancellation with Team archive and retries a verified Team contract outside that transaction", async () => {
        const team = await db.team.create({ data: { name: "Archive paid Team", paidSeats: 2 } });
        const owner = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });
        const archive = (tx: Parameters<typeof archiveTeamInTx>[0]) => archiveTeamInTx(tx, {
            teamId: team.id, actorAccountId: owner.id, env: {},
        });
        await expect(inTx(async tx => {
            expect(await archive(tx)).toMatchObject({ ok: true });
            throw new Error("archive transaction rolled back");
        })).rejects.toThrow("archive transaction rolled back");
        expect(await db.teamBillingCancellation.count({ where: { teamId: team.id } })).toBe(0);
        await expect(db.team.findUniqueOrThrow({ where: { id: team.id } })).resolves.toMatchObject({ archivedAt: null });
        await expect(inTx(archive)).resolves.toMatchObject({ ok: true });
        await expect(inTx(archive)).resolves.toMatchObject({ ok: true });
        expect(await db.teamBillingCancellation.count({ where: { teamId: team.id, completedAt: null } })).toBe(1);

        let providerAvailable = false;
        const revocations: string[] = [];
        const polar = createPolarClient({ accessToken: "fixture", baseUrl: "https://api.polar.sh", webhookSecret: null }, async (input, init) => {
            if (!providerAvailable) return new Response(null, { status: 503 });
            const url = new URL(String(input));
            if (init?.method === "DELETE") {
                revocations.push(url.pathname);
                const current = await db.team.findUniqueOrThrow({ where: { id: team.id } });
                expect(current.archivedAt).toBeInstanceOf(Date);
                return new Response(null, { status: 204 });
            }
            return Response.json({
                items: [{
                    id: "archive-polar-sub", status: "active", product_id: productId,
                    metadata: { team_id: team.id }, product: { metadata: { happier_kind: "team" } },
                }],
                pagination: { max_page: 1, total_count: 1 },
            });
        });
        await expect(drainTeamBillingCancellationOutbox(polar)).resolves.toMatchObject({ pending: 1 });
        await expect(db.teamBillingCancellation.findFirstOrThrow({ where: { teamId: team.id } })).resolves.toMatchObject({
            completedAt: null, lastProviderFailure: "http_503",
        });
        providerAvailable = true;
        await expect(drainTeamBillingCancellationOutbox(polar)).resolves.toMatchObject({ completed: 1, pending: 0 });
        await expect(drainTeamBillingCancellationOutbox(polar)).resolves.toMatchObject({ examined: 0 });
        expect(revocations).toEqual(["/v1/subscriptions/archive-polar-sub"]);
        await expect(db.teamBillingCancellation.findFirstOrThrow({ where: { teamId: team.id } })).resolves.toMatchObject({
            completedAt: expect.any(Date), providerOutcome: "revoked",
        });
    });

    it("confines the Team portal to its own customer and retries an ambiguous cancellation through the same endpoint", async () => {
        const team = await db.team.create({ data: { name: "Team billing owner", paidSeats: 2 } });
        const [owner, member] = await Promise.all([0, 1].map(() => db.account.create({
            data: { publicKey: randomUUID(), encryptionMode: "plain" },
        })));
        await db.teamMembership.createMany({ data: [
            { teamId: team.id, accountId: owner.id, role: "owner" },
            { teamId: team.id, accountId: member.id, role: "member" },
        ] });
        let scheduled = false;
        let revoked = false;
        const portalCustomers: string[] = [];
        const cancellations: string[] = [];
        const subscriptions = () => [
            { id: "team-polar-sub", status: revoked ? "canceled" : "active", product_id: productId, cancel_at_period_end: scheduled,
                metadata: { team_id: team.id }, product: { metadata: { happier_kind: "team" } } },
            { id: "foreign-team-sub", status: "active", product_id: productId,
                metadata: { team_id: "another-team" }, product: { metadata: { happier_kind: "team" } } },
        ];
        const fetchImpl: typeof fetch = async (input, init) => {
            const path = new URL(String(input)).pathname;
            if (path === "/v1/customer-sessions/") {
                portalCustomers.push(JSON.parse(String(init?.body)).external_customer_id);
                return Response.json({ customer_portal_url: "https://polar.sh/team-portal" });
            }
            if (path === "/v1/subscriptions/") return Response.json({
                items: subscriptions(), pagination: { max_page: 1, total_count: 2 },
            });
            if (init?.method === "DELETE") {
                revoked = true;
                return new Response(null, { status: 204 });
            }
            if (init?.method !== "PATCH") return new Response(null, { status: 404 });
            expect(JSON.parse(String(init.body))).toEqual({ cancel_at_period_end: true });
            cancellations.push(path);
            scheduled = true;
            throw new Error("Polar scheduled cancellation and the response was lost");
        };
        const app = createAuthenticatedTestApp();
        billingRoutes(app, { env: {
            POLAR_ACCESS_TOKEN: "polar_oat_team_fixture",
            HAPPIER_FEATURE_PLANS__ENABLED: "true",
            HAPPIER_PLANS__CONFIG: JSON.stringify({
                v: 1, graceDays: 90, plans: HAPPIER_CLOUD_PLANS_CONFIG_V1.plans, supporter: null,
                teams: { freeSeats: 3, limitsFromPlanId: "plus", polarProductId: productId, seatPrices: [] },
            }),
        }, fetchImpl });
        try {
            const post = (accountId: string, operation: "portal" | "cancel") => app.inject({
                method: "POST", headers: { "x-test-user-id": accountId },
                ...(operation === "portal"
                    ? { url: `/v1/teams/${team.id}/billing/portal` }
                    : { url: "/v1/teams/billing/cancel", payload: { v: 1, teamId: team.id } }),
            });
            expect((await post(member.id, "portal")).statusCode).toBe(403);
            expect((await post(member.id, "cancel")).statusCode).toBe(403);
            const apiPortal = await app.inject({
                method: "POST", url: `/v1/teams/${team.id}/billing/portal`,
                headers: { "x-test-user-id": owner.id, "x-test-auth-token-kind": "api_token" },
            });
            expect(apiPortal.statusCode).toBe(403);
            expect(portalCustomers).toEqual([]);
            expect(cancellations).toEqual([]);

            const portal = await post(owner.id, "portal");
            expect(portal.statusCode).toBe(200);
            expect(portal.headers["cache-control"]).toBe("no-store");
            expect(portal.json()).toEqual({ url: "https://polar.sh/team-portal" });
            expect(portalCustomers).toEqual([`team:${team.id}`]);
            const seats = () => app.inject({
                method: "POST", url: "/v1/teams/billing/seats", headers: { "x-test-user-id": owner.id },
                payload: { v: 1, teamId: team.id },
            });
            expect((await post(owner.id, "cancel")).json()).toEqual({ status: "pending" });
            expect((await seats()).json()).toMatchObject({ billingActions: { cancellationPending: true } });
            expect((await post(owner.id, "cancel")).json()).toEqual({ status: "scheduled" });
            expect((await seats()).json()).toMatchObject({ billingActions: {
                portalAvailable: true, cancellationAvailable: false, cancellationPending: false, cancellationScheduled: true,
            } });
            expect(cancellations).toEqual(["/v1/subscriptions/team-polar-sub"]);
            await expect(db.team.findUniqueOrThrow({ where: { id: team.id } })).resolves.toMatchObject({
                planEndsAt: null, planCancellationScheduled: true,
            });
            await expect(inTx(tx => archiveTeamInTx(tx, {
                teamId: team.id, actorAccountId: owner.id, env: {},
            }))).resolves.toMatchObject({ ok: true });
            const polar = createPolarClient({ accessToken: "fixture", baseUrl: "https://api.polar.sh", webhookSecret: null }, fetchImpl);
            await expect(drainTeamBillingCancellationOutbox(polar)).resolves.toMatchObject({ completed: 1, pending: 0 });
            expect(revoked).toBe(true);
            await expect(db.team.findUniqueOrThrow({ where: { id: team.id } })).resolves.toMatchObject({
                planEndsAt: expect.any(Date), planCancellationScheduled: true,
            });
        } finally {
            await app.close();
        }
    });

    it("counts active seated roles without charging for guests or suspended members", async () => {
        const team = await db.team.create({ data: { name: "Seated roles" } });
        const account = () => db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        const [owner, member, guest, suspended] = await Promise.all([account(), account(), account(), account()]);
        await db.teamMembership.createMany({ data: [
            { teamId: team.id, accountId: owner.id, role: "owner" },
            { teamId: team.id, accountId: member.id, role: "member" },
            { teamId: team.id, accountId: guest.id, role: "guest" },
            { teamId: team.id, accountId: suspended.id, role: "admin", status: "suspended" },
        ] });

        expect(await countActiveTeamSeats(db, team.id)).toBe(2);
    });

    it("does not restore a guest removed while their paid seat is being confirmed", async () => {
        const periodEnd = new Date(Date.now() + 30 * 86_400_000);
        const team = await db.team.create({ data: { name: "Withdraw pending promotion", paidSeats: 1, planEndsAt: periodEnd } });
        const [owner, guest] = await Promise.all([0, 1].map(() => db.account.create({
            data: { publicKey: randomUUID(), encryptionMode: "plain" },
        })));
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });
        const membership = await db.teamMembership.create({ data: { teamId: team.id, accountId: guest.id, role: "guest" } });
        const memberInput = { teamId: team.id, actorAccountId: owner.id, membershipId: membership.id };
        const requested = await inTx((tx) => setTeamMemberRoleForActorInTx(tx, { ...memberInput, role: "member" }));
        expect(requested).toMatchObject({ ok: true, outcome: "seat_pending" });
        const request = await db.teamSeatRequest.update({
            where: { teamId_accountId: { teamId: team.id, accountId: guest.id } },
            data: { status: "pending_confirmation" },
        });
        const env = {
            POLAR_ACCESS_TOKEN: "polar_oat_team_fixture",
            HAPPIER_PLANS__CONFIG: JSON.stringify({
                v: 1, graceDays: 90, plans: [{ id: "plus", name: "Plus", prices: [], limits: {
                    sessionRetentionDays: null, subagentRetentionDays: null, toolOutputRetentionDays: null,
                    pinnedSessions: null, artifactStorageBytes: null,
                } }], supporter: null,
                teams: { freeSeats: 3, limitsFromPlanId: "plus", polarProductId: productId, seatPrices: [] },
            }),
        };
        let pendingBillingReads = 0;
        let overlappingBillingReads = 0;
        let providerStarted = false;
        const stop = observeSqliteRequests({ before: async ({ model, action }) => {
            if (providerStarted || !((model === 'Team' && action === 'findUnique')
                || (model === 'TeamBillingCancellation' && action === 'findFirst'))) return;
            pendingBillingReads++;
            await new Promise<void>(resolve => setImmediate(resolve));
            overlappingBillingReads = Math.max(overlappingBillingReads, pendingBillingReads);
            pendingBillingReads--;
        } });
        const result = await confirmPendingTeamSeatRequest({ teamId: team.id, requestId: request.id, env, polar: {
            listSubscriptionsForTeam: async () => {
                providerStarted = true;
                return [{
                    id: "removed-guest-subscription", product_id: productId, status: "active", units: 1,
                    recurring_interval: "month",
                    current_period_end: periodEnd.toISOString(), metadata: { team_id: team.id },
                    product: { metadata: { happier_kind: "team" } },
                }];
            },
            changeTeamSubscriptionUnits: async (_id, units) => {
                await expect(inTx((tx) => removeTeamMemberForActorInTx(tx, memberInput)))
                    .resolves.toMatchObject({ ok: true, value: { status: "removed" } });
                return { units };
            },
            resumeSubscription: vi.fn(),
            cancelSubscriptionAtPeriodEnd: vi.fn(),
        } }).finally(stop);
        expect(result).toEqual({ ok: false, reason: "admission_unavailable" });
        await expect(db.teamSeatRequest.findUniqueOrThrow({ where: { id: request.id } })).resolves.toMatchObject({ status: "cancelled" });
        expect(await db.teamMembership.count({ where: { teamId: team.id, accountId: guest.id } })).toBe(0);
        expect(overlappingBillingReads).toBe(2);
    });

    it.each(["retry", "decline"] as const)("reconciles an unacknowledged Team seat purchase on %s", async (decision) => {
        const periodEnd = new Date(Date.now() + 30 * 86_400_000);
        const team = await db.team.create({ data: { name: "Pending paid seat", paidSeats: 1, planEndsAt: periodEnd } });
        const [owner, guest] = await Promise.all([0, 1].map(() => db.account.create({
            data: { publicKey: randomUUID(), encryptionMode: "plain" },
        })));
        await db.teamMembership.createMany({ data: [
            { teamId: team.id, accountId: owner.id, role: "owner" },
            { teamId: team.id, accountId: guest.id, role: "guest" },
        ] });
        const request = await db.teamSeatRequest.create({ data: {
            teamId: team.id, accountId: guest.id, requestedRole: "member",
            historyAccess: "from_membership", status: "pending_confirmation",
        } });
        const env = {
            POLAR_ACCESS_TOKEN: "polar_oat_team_fixture",
            HAPPIER_PLANS__CONFIG: JSON.stringify({
                v: 1, graceDays: 90, plans: HAPPIER_CLOUD_PLANS_CONFIG_V1.plans, supporter: null,
                teams: { freeSeats: 3, limitsFromPlanId: "plus", polarProductId: productId, seatPrices: [] },
            }),
        };
        let providerUnits = 1;
        let failPatch = true;
        let losePatchResponse = true;
        const polar = {
            listSubscriptionsForTeam: vi.fn(async () => [{
                id: "pending-seat-subscription", product_id: productId, status: "active", units: providerUnits,
                recurring_interval: "month",
                current_period_end: periodEnd.toISOString(), metadata: { team_id: team.id },
                product: { metadata: { happier_kind: "team" } },
            }]),
            changeTeamSubscriptionUnits: vi.fn(async (_id: string, units: number, proration?: PolarUnitProration) => {
                if (failPatch) throw new Error("Polar unavailable");
                if (proration === "next_period") return { units: providerUnits };
                providerUnits = units;
                if (losePatchResponse) throw new Error("Polar response lost");
                return { units };
            }),
            createTeamCheckout: vi.fn(),
            revokeSubscription: vi.fn(),
            resumeSubscription: vi.fn(),
            cancelSubscriptionAtPeriodEnd: vi.fn(),
        };
        const confirm = () => confirmPendingTeamSeatRequest({ teamId: team.id, requestId: request.id, env, polar });

        await expect(confirm()).resolves.toEqual({ ok: false, reason: "provider_unavailable" });
        await expect(db.teamSeatRequest.findUniqueOrThrow({ where: { id: request.id } })).resolves.toMatchObject({ status: "pending_confirmation" });
        await expect(db.teamMembership.findFirstOrThrow({ where: { teamId: team.id, accountId: guest.id } })).resolves.toMatchObject({ role: "guest" });
        expect(await countActiveTeamSeats(db, team.id)).toBe(1);

        failPatch = false;
        await expect(confirm()).resolves.toEqual({ ok: false, reason: "provider_unavailable" });
        expect(providerUnits).toBe(2);
        await expect(db.teamSeatRequest.findUniqueOrThrow({ where: { id: request.id } })).resolves.toMatchObject({ status: "pending_confirmation" });
        await expect(db.teamMembership.findFirstOrThrow({ where: { teamId: team.id, accountId: guest.id } })).resolves.toMatchObject({ role: "guest" });
        const { reconcileTeamBilling } = await import("./reconcileTeamBilling");
        await reconcileTeamBilling(team.id, { env, polar });
        expect(providerUnits).toBe(2);
        const ownerChanges = () => db.accountChange.findMany({ where: { accountId: owner.id }, orderBy: { cursor: "asc" } });
        const beforeReplay = await ownerChanges();
        await reconcileTeamBilling(team.id, { env, polar });
        expect(await ownerChanges()).toEqual(beforeReplay);
        await expect(db.team.findUniqueOrThrow({ where: { id: team.id } })).resolves.toMatchObject({ paidSeats: 1 });

        losePatchResponse = false;
        if (decision === "decline") {
            await db.teamSeatRequest.update({ where: { id: request.id }, data: { status: "cancelled" } });
            await reconcileTeamBilling(team.id, { env, polar, membershipChanged: true });

            expect(providerUnits).toBe(1);
            await expect(db.team.findUniqueOrThrow({ where: { id: team.id } })).resolves.toMatchObject({ paidSeats: 1 });
            await expect(db.teamMembership.findFirstOrThrow({ where: { teamId: team.id, accountId: guest.id } })).resolves.toMatchObject({ role: "guest" });
            return;
        }
        const guestMembership = await db.teamMembership.findFirstOrThrow({ where: { teamId: team.id, accountId: guest.id } });
        await db.teamMembership.update({ where: { id: guestMembership.id }, data: { status: "suspended" } });
        await expect(confirm()).resolves.toEqual({ ok: false, reason: "admission_unavailable" });
        await expect(db.teamSeatRequest.findUniqueOrThrow({ where: { id: request.id } })).resolves.toMatchObject({ status: "pending_approval" });
        await db.teamMembership.update({ where: { id: guestMembership.id }, data: { status: "active" } });
        await db.teamSeatRequest.update({ where: { id: request.id }, data: { status: "pending_confirmation" } });
        const secondProviderRead = vi.fn(async () => Response.json({ items: [], pagination: { max_page: 1 } }));
        // The confirmation uses its supplied provider. A queued membership sync would use the default network client.
        vi.stubGlobal('fetch', secondProviderRead);
        Object.entries(env).forEach(([key, value]) => vi.stubEnv(key, value));
        try {
            await expect(confirm()).resolves.toEqual({ ok: true, outcome: "confirmed" });
            await expect(db.team.findUniqueOrThrow({ where: { id: team.id } })).resolves.toMatchObject({ paidSeats: 2 });
            await vi.waitFor(() => expect(secondProviderRead).toHaveBeenCalled(), { timeout: 500 }).catch(() => undefined);
            expect(secondProviderRead).not.toHaveBeenCalled();
        } finally {
            vi.unstubAllEnvs();
            vi.unstubAllGlobals();
        }
        await expect(db.teamSeatRequest.findUniqueOrThrow({ where: { id: request.id } })).resolves.toMatchObject({ status: "confirmed" });
        await expect(db.teamMembership.findFirstOrThrow({ where: { teamId: team.id, accountId: guest.id } })).resolves.toMatchObject({ role: "member" });
        expect(await countActiveTeamSeats(db, team.id)).toBe(2);
        expect(providerUnits).toBe(2);
        await expect(confirm()).resolves.toEqual({ ok: true, outcome: "already_confirmed" });
        expect(polar.changeTeamSubscriptionUnits).toHaveBeenCalledTimes(2);
    });

    it("tells a new member that their plan changed when the Team already paid for the seat", async () => {
        const periodEnd = new Date(Date.now() + 30 * 86_400_000);
        const team = await db.team.create({ data: { name: "Spare paid seat", paidSeats: 2, planEndsAt: periodEnd } });
        const [owner, member] = await Promise.all([0, 1].map(() => db.account.create({
            data: { publicKey: randomUUID(), encryptionMode: "plain" },
        })));
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });
        const request = await db.teamSeatRequest.create({ data: {
            teamId: team.id, accountId: member.id, requestedRole: "member",
            historyAccess: "from_membership", status: "pending_confirmation",
        } });
        const env = { POLAR_ACCESS_TOKEN: "polar_oat_team_fixture", HAPPIER_PLANS__CONFIG: JSON.stringify({
            v: 1, graceDays: 90, plans: HAPPIER_CLOUD_PLANS_CONFIG_V1.plans, supporter: null,
            teams: { freeSeats: 3, limitsFromPlanId: "plus", polarProductId: productId, seatPrices: [] },
        }) };
        await expect(confirmPendingTeamSeatRequest({ teamId: team.id, requestId: request.id, env, polar: {
            listSubscriptionsForTeam: async () => [{
                id: "spare-seat-subscription", product_id: productId, status: "active", units: 2,
                recurring_interval: "month", current_period_end: periodEnd.toISOString(), metadata: { team_id: team.id },
                product: { metadata: { happier_kind: "team" } },
            }],
            changeTeamSubscriptionUnits: async (_id, units) => ({ units }),
            resumeSubscription: vi.fn(),
            cancelSubscriptionAtPeriodEnd: vi.fn(),
        } })).resolves.toEqual({ ok: true, outcome: "confirmed" });
        expect(await db.accountChange.count({ where: { accountId: member.id, entityId: ACCOUNT_PLAN_CHANGE_ENTITY_ID } })).toBe(1);
    });

    it("tells the owner to sign in for the Team before checkout and starts nothing at the provider", async () => {
        const team = await db.team.create({ data: { name: "Restricted checkout", authenticationPolicy: {
            v: 1, mode: "restricted", accepted: [{ kind: "home_method", methodId: "key_challenge" }],
        } } });
        const owner = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });
        const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({ url: "https://buy.polar.sh/team-fixture" }));
        const app = createAuthenticatedTestApp();
        billingRoutes(app, { env: { POLAR_ACCESS_TOKEN: "polar_oat_team_fixture", HAPPIER_FEATURE_PLANS__ENABLED: "true",
            HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED: "1",
            HAPPIER_PLANS__CONFIG: JSON.stringify({ v: 1, graceDays: 90, plans: HAPPIER_CLOUD_PLANS_CONFIG_V1.plans, supporter: null,
                teams: { freeSeats: 3, limitsFromPlanId: "plus", polarProductId: productId, seatPrices: [] } }) }, fetchImpl });
        try {
            const response = await app.inject({
                method: "POST", url: `/v1/teams/${team.id}/billing/checkout`, headers: { "x-test-user-id": owner.id },
            });
            expect(response.statusCode, response.body).toBe(403);
            expect(response.json()).toEqual({ error: "team_authentication_required" });
            expect(fetchImpl).not.toHaveBeenCalled();
        } finally {
            await app.close();
        }
    });

    it("keeps Team billing closed when Plans is off or signed activation is unavailable", async () => {
        const team = await db.team.create({ data: { name: "Unavailable billing" } });
        const owner = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });
        const env = {
            POLAR_ACCESS_TOKEN: "polar_oat_team_fixture",
            HAPPIER_PLANS__CONFIG: JSON.stringify({
                v: 1, graceDays: 90, plans: HAPPIER_CLOUD_PLANS_CONFIG_V1.plans, supporter: null,
                teams: { freeSeats: 3, limitsFromPlanId: "plus", polarProductId: productId, seatPrices: [] },
            }),
        };
        const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({ url: "https://buy.polar.sh/team-fixture" }));
        for (const [overrides, expected] of [
            [{ HAPPIER_FEATURE_PLANS__ENABLED: "false" }, 503],
            [{ HAPPIER_FEATURE_PLANS__ENABLED: "true" }, 409],
        ] as const) {
            const app = createAuthenticatedTestApp();
            billingRoutes(app, { env: { ...env, ...overrides }, fetchImpl });
            try {
                const response = await app.inject({
                    method: "POST", url: `/v1/teams/${team.id}/billing/checkout`, headers: { "x-test-user-id": owner.id },
                });
                expect(response.statusCode).toBe(expected);
            } finally {
                await app.close();
            }
        }
        // Checkout also fails closed when no positive monthly seat price is configured or a yearly seat price is present.
        for (const seatPrices of [
            [],
            [{ interval: "month", amountMinor: 0, currency: "usd" }],
            [{ interval: "year", amountMinor: 10000, currency: "usd" }],
            [
                { interval: "month", amountMinor: 1000, currency: "usd" },
                { interval: "year", amountMinor: 10000, currency: "usd" },
            ],
        ]) {
            const app = createAuthenticatedTestApp();
            billingRoutes(app, {
                env: {
                    POLAR_ACCESS_TOKEN: "polar_oat_team_fixture",
                    POLAR_WEBHOOK_SECRET: `whsec_${signingKey.toString("base64")}`,
                    HAPPIER_FEATURE_PLANS__ENABLED: "true",
                    HAPPIER_PLANS__CONFIG: JSON.stringify({
                        v: 1, graceDays: 90, plans: HAPPIER_CLOUD_PLANS_CONFIG_V1.plans, supporter: null,
                        teams: { freeSeats: 3, limitsFromPlanId: "plus", polarProductId: productId, seatPrices },
                    }),
                },
                fetchImpl,
            });
            try {
                const response = await app.inject({
                    method: "POST", url: `/v1/teams/${team.id}/billing/checkout`, headers: { "x-test-user-id": owner.id },
                });
                expect(response.statusCode).toBe(409);
            } finally {
                await app.close();
            }
        }
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it.each([
        { name: "empty", seatPrices: [], expectedPrice: null },
        { name: "zero", seatPrices: [{ interval: "month", amountMinor: 0, currency: "usd" }], expectedPrice: null },
        { name: "yearly", seatPrices: [{ interval: "year", amountMinor: 24_000, currency: "usd" }], expectedPrice: null },
        { name: "mixed", seatPrices: [{ interval: "month", amountMinor: 2400, currency: "usd" }, { interval: "year", amountMinor: 24_000, currency: "usd" }], expectedPrice: null },
        { name: "positive monthly without a mapped product", seatPrices: [{ interval: "month", amountMinor: 2400, currency: "usd" }], expectedPrice: null, hasProduct: false },
        { name: "positive monthly without checkout verification", seatPrices: [{ interval: "month", amountMinor: 2400, currency: "usd" }], expectedPrice: null, hasVerification: false },
        { name: "monthly", seatPrices: [{ interval: "month", amountMinor: 2400, currency: "usd" }], expectedPrice: { amountMinor: 2400, currency: "usd" } },
    ])("publishes and quotes the $name Team-only catalog consistently", async ({ seatPrices, expectedPrice, hasProduct = true, hasVerification = true }) => {
        const team = await db.team.create({ data: { name: "Available Team" } });
        const owner = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        await db.accountEmail.create({ data: { accountId: owner.id, address: "owner@example.com", normalizedEmail: "owner@example.com" } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });
        const env = {
            POLAR_ACCESS_TOKEN: "polar_oat_team_fixture",
            ...(hasVerification ? { POLAR_WEBHOOK_SECRET: `whsec_${signingKey.toString("base64")}` } : {}),
            HAPPIER_FEATURE_PLANS__ENABLED: "true",
            HAPPIER_PLANS__CONFIG: JSON.stringify({
                ...HAPPIER_CLOUD_PLANS_CONFIG_V1,
                plans: HAPPIER_CLOUD_PLANS_CONFIG_V1.plans.map(plan => ({ ...plan, prices: [] })),
                teams: { freeSeats: 3, limitsFromPlanId: "plus", ...(hasProduct && { polarProductId: productId }), seatPrices },
            }),
        };
        vi.stubEnv("POLAR_WEBHOOK_SECRET", env.POLAR_WEBHOOK_SECRET);
        Object.entries(env).forEach(([key, value]) => vi.stubEnv(key, value));
        let subscription = false;
        const periodEnd = new Date(Date.now() + 30 * 86_400_000);
        const app = createAuthenticatedTestApp();
        billingRoutes(app, { env, fetchImpl: async (url, init) => {
            const path = new URL(String(url)).pathname;
            if (path.startsWith("/v1/customers/")) return init?.method === "POST" ? Response.json({ id: "team-customer" }) : new Response(null, { status: 404 });
            if (path === "/v1/checkouts/") return Response.json({ url: "https://buy.polar.sh/team-fixture" });
            const items = path === "/v1/subscriptions/" && subscription ? [{
                id: "team-subscription", product_id: productId, status: "active", units: 3,
                recurring_interval: "month", current_period_end: periodEnd.toISOString(), metadata: { team_id: team.id },
                product: { metadata: { happier_kind: "team" } },
            }] : [];
            return Response.json({ items, pagination: { max_page: 1, total_count: items.length } });
        } });
        registerAccountPlanRoute(app);
        const headers = { "x-test-user-id": owner.id };
        const read = () => app.inject({ method: "POST", url: "/v1/teams/billing/seats", headers, payload: { v: 1, teamId: team.id } });
        const checkout = () => app.inject({ method: "POST", url: `/v1/teams/${team.id}/billing/checkout`, headers });
        try {
            expect.soft(resolvePlansFeature(env).features?.plans).toMatchObject({ enabled: true, paid: { enabled: expectedPrice !== null } });
            const plan = await app.inject({ method: "GET", url: "/v1/account/plan", headers });
            expect(plan.statusCode, plan.body).toBe(200);
            expect.soft(plan.json().offers?.teams?.seatPrices).toEqual(expectedPrice ? [{ ...expectedPrice, interval: "month" }] : []);
            const seats = await read();
            if (!hasProduct) {
                expect(seats.statusCode, seats.body).toBe(404);
                expect((await checkout()).statusCode).toBe(409);
                return;
            }
            expect(seats.statusCode, seats.body).toBe(200);
            expect.soft(seats.json()).toMatchObject({ monthlyPrice: expectedPrice, checkoutAvailable: expectedPrice !== null });
            expect.soft((await checkout()).statusCode).toBe(expectedPrice === null ? 409 : 200);

            subscription = true;
            await db.team.update({ where: { id: team.id }, data: { paidSeats: 3, planEndsAt: periodEnd } });
            const retained = await read();
            expect(retained.statusCode, retained.body).toBe(200);
            expect(retained.json()).toMatchObject({ paidSeats: 3, checkoutAvailable: false,
                billingActions: { portalAvailable: true, cancellationAvailable: true } });
            expect((await checkout()).statusCode).toBe(409);
        } finally {
            vi.unstubAllEnvs();
            await app.close();
        }
    });

    it("queues multiple paid seats without provider work or membership before approval", async () => {
        const periodEnd = new Date(Date.now() + 30 * 86_400_000);
        const team = await db.team.create({ data: { name: "Seat census", paidSeats: 4, planEndsAt: periodEnd } });
        const account = () => db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        const [owner, first, second, third, fourth] = await Promise.all([account(), account(), account(), account(), account()]);
        await db.teamMembership.createMany({ data: [
            { teamId: team.id, accountId: owner.id, role: "owner" },
            { teamId: team.id, accountId: first.id, role: "member" },
            { teamId: team.id, accountId: second.id, role: "member" },
        ] });
        const listOrPatch = vi.fn<typeof fetch>(async (url, init) => {
            if (init?.method === "PATCH") {
                expect(JSON.parse(String(init.body))).toEqual({ units: 5 });
                return Response.json({ units: 5 });
            }
            if (new URL(String(url)).pathname === '/v1/orders/') {
                return Response.json({ items: [], pagination: { total_count: 0, max_page: 1 } });
            }
            return Response.json({
                items: [{ id: "team-subscription", product_id: productId, status: "active", units: 4,
                    recurring_interval: "month",
                    current_period_end: periodEnd.toISOString(), metadata: { team_id: team.id },
                    product: { metadata: { happier_kind: "team" } } }],
                pagination: { total_count: 1, max_page: 1 },
            });
        });
        vi.stubEnv("POLAR_ACCESS_TOKEN", "polar_oat_team_fixture");
        vi.stubEnv("HAPPIER_PLANS__CONFIG", JSON.stringify({
            v: 1, graceDays: 90, plans: HAPPIER_CLOUD_PLANS_CONFIG_V1.plans, supporter: null,
            teams: { freeSeats: 3, limitsFromPlanId: "plus", polarProductId: productId, seatPrices: [] },
        }));
        vi.stubGlobal("fetch", listOrPatch);
        const app = createAuthenticatedTestApp();
        registerTeamMemberRoutes(app);
        try {
            for (const accountId of [third.id, fourth.id]) {
                const response = await app.inject({
                    method: "POST", url: "/v1/teams/members/add", headers: { "x-test-user-id": owner.id },
                    payload: { v: 1, teamId: team.id, accountId, role: "member", historyAccess: "from_membership" },
                });
                expect(response.statusCode, response.body).toBe(200);
                expect(response.json()).toMatchObject({ outcome: "seat_pending" });
            }
            expect(await db.team.findUniqueOrThrow({ where: { id: team.id } })).toMatchObject({ paidSeats: 4 });
            expect(await db.teamMembership.count({ where: { teamId: team.id } })).toBe(3);
            expect(await db.teamSeatRequest.count({ where: { teamId: team.id, status: "pending_approval" } })).toBe(2);
            expect(listOrPatch).not.toHaveBeenCalled();
        } finally {
            await app.close();
            vi.unstubAllGlobals();
            vi.unstubAllEnvs();
        }
    });

    it("projects the Team plan after the owner confirms the exact reused-customer checkout, before any webhook", async () => {
        await harness.resetDbTables([() => db.planSubscriberOccupancy.deleteMany()]);
        const team = await db.team.create({ data: { name: "Team billing" } });
        const account = () => db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        const [owner, teammate, applicant] = await Promise.all([account(), account(), account()]);
        const applicantTeam = await db.team.create({ data: { name: "Team applying after the cap fills" } });
        await db.teamMembership.createMany({ data: [
            { teamId: team.id, accountId: owner.id, role: "owner" },
            { teamId: team.id, accountId: teammate.id, role: "member" },
            { teamId: applicantTeam.id, accountId: applicant.id, role: "owner" },
        ] });
        await db.accountEmail.create({ data: { accountId: owner.id, address: "owner@example.com", normalizedEmail: "owner@example.com" } });

        const app = createAuthenticatedTestApp();
        const env = {
            POLAR_ACCESS_TOKEN: "polar_oat_team_fixture",
            POLAR_WEBHOOK_SECRET: `whsec_${signingKey.toString("base64")}`,
            HAPPIER_FEATURE_PLANS__ENABLED: "true",
            HAPPIER_PLANS__CONFIG: JSON.stringify({
                v: 1, graceDays: 90, plans: HAPPIER_CLOUD_PLANS_CONFIG_V1.plans, supporter: null,
                teams: {
                    freeSeats: 3, limitsFromPlanId: "plus", polarProductId: productId, maxActiveSubscribers: 1,
                    seatPrices: [{ interval: "month", amountMinor: 2400, currency: "usd" }],
                },
            }),
        };
        const periodEnd = new Date(Date.now() + 30 * 86_400_000);
        let units = 0;
        const checkoutId = randomUUID();
        let checkoutCustomerId: string | null = randomUUID();
        let orderCustomerId: string | null = checkoutCustomerId;
        let orderCustomerExternalId = `team:${applicantTeam.id}`;
        let orderCheckoutId = randomUUID();
        const checkoutMetadata: Array<{ team_id: string; billing_account_id?: string; affonso_referral?: string }> = [];
        const orderId = "team-payer-order";
        const order = () => ({
            id: orderId, status: "paid", paid: true, product_id: productId, checkout_id: orderCheckoutId,
            net_amount: 2400, currency: "usd", created_at: new Date().toISOString(),
            subscription_id: "team-subscription", billing_reason: "subscription_cycle",
            metadata: checkoutMetadata[0], customer_id: orderCustomerId, customer: { external_id: orderCustomerExternalId },
            product: { metadata: { happier_kind: "team" } },
        });
        const renewals: Array<ReturnType<typeof order>> = [];
        const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
            const url = new URL(String(input));
            expect(new Headers(init?.headers).get("Polar-Version")).toBe("2026-10");
            if (url.pathname === "/v1/checkouts/" && init?.method === "POST") {
                const checkout = JSON.parse(String(init.body));
                expect(checkout).toMatchObject({ products: [productId], units: 2, external_customer_id: `team:${team.id}` });
                checkoutMetadata.push(checkout.metadata);
                return Response.json({ id: checkoutId, url: "https://buy.polar.sh/team-fixture" });
            }
            if (url.pathname.startsWith("/v1/customers/")) return init?.method === "POST" ? Response.json({ id: "team-customer" }) : new Response(null, { status: 404 });
            if (url.pathname === `/v1/checkouts/${checkoutId}`) return Response.json({
                status: "succeeded", product_id: productId, external_customer_id: `team:${team.id}`, customer_id: checkoutCustomerId,
            });
            if (url.pathname === "/v1/subscriptions/" && url.searchParams.get("metadata[team_id]") === team.id) {
                const items = units === 0 ? [] : [{
                    id: "team-subscription", product_id: productId, status: "active", units,
                    recurring_interval: "month",
                    current_period_end: periodEnd.toISOString(),
                    product: { metadata: { happier_kind: "team" } },
                    metadata: { team_id: team.id }, customer_id: "team-reused-customer",
                }];
                return Response.json({ items, pagination: { total_count: items.length, max_page: 1 } });
            }
            if (url.pathname === "/v1/subscriptions/" && url.searchParams.get("metadata[team_id]") === applicantTeam.id) {
                return Response.json({ items: [], pagination: { total_count: 0, max_page: 1 } });
            }
            if (url.pathname === "/v1/subscriptions/team-subscription" && init?.method === "PATCH") {
                units = JSON.parse(String(init.body)).units;
                return Response.json({ units });
            }
            if (url.pathname === '/v1/orders/') {
                const items = units === 0 ? [] : [order(), ...renewals];
                return Response.json({ items, pagination: { total_count: items.length, max_page: 1 } });
            }
            if (url.pathname === `/v1/orders/${orderId}`) return Response.json(order());
            return new Response(null, { status: 404 });
        });
        Object.entries(env).forEach(([key, value]) => vi.stubEnv(key, value));
        billingRoutes(app, { env: process.env, fetchImpl });
        registerAccountPlanRoute(app);
        try {
            const readPlan = async (accountId: string) => {
                const response = await app.inject({
                    method: "GET", url: "/v1/account/plan", headers: { "x-test-user-id": accountId },
                });
                expect(response.statusCode, response.body).toBe(200);
                return response.json().plan;
            };
            const seats = (accountId: string) => app.inject({
                method: "POST", url: "/v1/teams/billing/seats",
                headers: { "x-test-user-id": accountId },
                payload: { v: 1, teamId: team.id },
            });
            expect((await seats(teammate.id)).statusCode).toBe(403);
            expect(fetchImpl).not.toHaveBeenCalled();
            const initial = await seats(owner.id);
            expect(initial.statusCode).toBe(200);
            expect(initial.json()).toMatchObject({
                freeSeats: 3, paidSeats: 0, checkoutAvailable: true,
                activeMemberCount: 2, activeGuestCount: 0,
            });
            expect(initial.json()).not.toHaveProperty('members');
            const createInvite = (requestKey: string) => inTx(tx => createTeamInvitationForActorInTx(tx, {
                teamId: team.id, actorAccountId: owner.id, role: "member", historyAccess: "from_membership",
                recipientEmailNormalized: null, emailDeliveryAvailable: true, requestKey,
            }));
            await expect(createInvite(randomUUID())).resolves.toMatchObject({ ok: true });
            const requestKey = randomUUID();
            await expect(createInvite(requestKey)).resolves.toEqual({
                ok: false, error: "team_seats_required", details: { current: 3, free: 3 },
            });

            const url = `/v1/teams/${team.id}/billing/checkout`;
            const checkout = (accountId: string, fromWeb: boolean) => app.inject({
                method: "POST", url, headers: {
                    "x-test-user-id": accountId,
                    cookie: "affonso_referral=first-team-cookie",
                    ...(fromWeb ? { origin: "https://cloud.happier.dev" } : {}),
                },
            });
            const callsBeforeForbiddenCheckout = fetchImpl.mock.calls.length;
            expect((await checkout(teammate.id, true)).statusCode).toBe(403);
            expect(fetchImpl).toHaveBeenCalledTimes(callsBeforeForbiddenCheckout);
            await expect(db.accountReferralAttribution.findUnique({ where: { accountId: teammate.id } })).resolves.toBeNull();
            const created = await checkout(owner.id, true);
            expect(created.statusCode).toBe(200);
            expect.soft(created.json()).toEqual({ url: "https://buy.polar.sh/team-fixture", checkoutId });
            await expect(db.accountReferralAttribution.findUnique({ where: { accountId: owner.id } })).resolves.toBeNull();
            await db.accountReferralAttribution.create({
                data: { accountId: owner.id, source: "affiliate", referralCode: "verified-team-click" },
            });
            expect((await checkout(owner.id, true)).statusCode).toBe(200);
            expect((await checkout(owner.id, false)).statusCode).toBe(200);
            units = 2;
            const checkAgain = (accountId: string, teamId = team.id) => app.inject({
                method: "POST", url: "/v1/billing/refresh", headers: { "x-test-user-id": accountId },
                payload: { teamId, checkoutId },
            });
            expect.soft((await checkAgain(teammate.id)).json()).toMatchObject({
                checkoutReceipt: { status: "refused", reason: "checkout_unavailable" },
            });
            expect.soft((await checkAgain(applicant.id, applicantTeam.id)).json()).toMatchObject({
                checkoutReceipt: { status: "refused", reason: "checkout_unavailable" },
            });
            expect.soft((await checkAgain(owner.id)).json()).toMatchObject({ checkoutReceipt: { status: "pending" } });
            expect.soft((await seats(owner.id)).json()).toMatchObject({ paidSeats: 0 });
            expect(await readPlan(teammate.id)).toBeNull();
            orderCheckoutId = checkoutId;
            const settled = await checkAgain(owner.id);
            expect.soft(settled.statusCode, settled.body).toBe(200);
            expect.soft(settled.json()).toMatchObject({ checkoutReceipt: { status: "settled" } });
            expect.soft((await seats(owner.id)).json()).toMatchObject({ paidSeats: 2 });
            expect(await readPlan(teammate.id)).toMatchObject({ id: "plus", via: "team" });
            expect(await readPlan(applicant.id)).toBeNull();
            await expect(db.billingRevenueEntry.findUnique({ where: { id: `polar:order:${orderId}` }, select: { accountId: true } }))
                .resolves.toEqual({ accountId: owner.id });
            orderCustomerId = randomUUID();
            orderCustomerExternalId = `team:${team.id}`;
            expect.soft((await checkAgain(owner.id)).json()).toMatchObject({ checkoutReceipt: { status: "pending" } });
            checkoutCustomerId = null;
            orderCustomerId = null;
            expect.soft((await checkAgain(owner.id)).json()).toMatchObject({ checkoutReceipt: { status: "settled" } });
            const deliver = (type = "subscription.updated", data: object = { metadata: { team_id: team.id } }) => {
                const body = JSON.stringify({ type, data });
                const webhookId = randomUUID();
                const stamp = String(Math.floor(Date.now() / 1000));
                const signature = createHmac("sha256", signingKey).update(`${webhookId}.${stamp}.${body}`).digest("base64");
                return app.inject({
                    method: "POST", url: "/v1/billing/polar", payload: body,
                    headers: { "content-type": "application/json", "webhook-id": webhookId, "webhook-timestamp": stamp, "webhook-signature": `v1,${signature}` },
                });
            };
            expect((await deliver()).statusCode).toBe(200);
            await expect(db.billingRevenueEntry.findUnique({ where: { id: `polar:order:${orderId}` } }))
                .resolves.toMatchObject({ accountId: owner.id, grossCents: 2400 });
            // A webhook renewal has no checkout: the Team's own subscription proves the reused customer's payer.
            renewals.push({ ...order(), id: "team-reused-renewal", checkout_id: randomUUID(), customer_id: "team-reused-customer",
                customer: { external_id: `team:${applicantTeam.id}` } });
            expect((await deliver()).statusCode).toBe(200);
            await expect.soft(db.billingRevenueEntry.findUnique({ where: { id: "polar:order:team-reused-renewal" }, select: { accountId: true } }))
                .resolves.toEqual({ accountId: owner.id });
            expect(checkoutMetadata).toEqual([
                { team_id: team.id, billing_account_id: owner.id },
                { team_id: team.id, billing_account_id: owner.id, affonso_referral: "verified-team-click" },
                { team_id: team.id, billing_account_id: owner.id },
            ]);
            expect((await deliver("refund.created", { id: "team-payer-refund", order_id: orderId,
                status: "succeeded", amount: 300, currency: "usd", created_at: new Date().toISOString() })).statusCode).toBe(200);
            await expect(db.billingRevenueEntry.findUnique({ where: { id: "polar:refund:team-payer-refund" } }))
                .resolves.toMatchObject({ accountId: owner.id, grossCents: -300, relatedEntryId: `polar:order:${orderId}` });
            await expect(db.team.findUniqueOrThrow({ where: { id: team.id } })).resolves.toMatchObject({ paidSeats: 2, planEndsAt: periodEnd });
            const paidSeats = await seats(owner.id);
            expect(paidSeats.json()).toMatchObject({
                freeSeats: 0, paidSeats: 2, checkoutAvailable: false, billingActions: { portalAvailable: true },
            });
            expect(paidSeats.json()).not.toHaveProperty("full", true);
            const applicantSeats = await app.inject({
                method: "POST", url: "/v1/teams/billing/seats",
                headers: { "x-test-user-id": applicant.id },
                payload: { v: 1, teamId: applicantTeam.id },
            });
            expect(applicantSeats.statusCode).toBe(200);
            expect(applicantSeats.json()).toMatchObject({ paidSeats: 0, checkoutAvailable: false, full: true });
            const full = await app.inject({
                method: "POST", url: `/v1/teams/${applicantTeam.id}/billing/checkout`,
                headers: { "x-test-user-id": applicant.id },
            });
            expect(full.statusCode).toBe(409);
            expect(full.json()).toEqual({ error: "plan_capacity_reached" });
            expect(checkoutMetadata).toHaveLength(3);
            await expect(createInvite(requestKey)).resolves.toMatchObject({ ok: true });
            const patches = () => fetchImpl.mock.calls.filter(([, init]) => init?.method === "PATCH").length;
            expect(patches()).toBe(0);
            expect((await deliver()).statusCode).toBe(200);
            expect(patches()).toBe(0);
        } finally {
            await app.close();
            vi.unstubAllEnvs();
        }
    });

    it.each([3, 12])("keeps %i-month Team obligations manageable without granting paid seats", async recurringIntervalCount => {
        const team = await db.team.create({ data: { name: "Team with a non-monthly subscription" } });
        const owner = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });
        const applicant = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        const pending = await db.teamSeatRequest.create({ data: {
            teamId: team.id, accountId: applicant.id, requestedRole: "member",
            historyAccess: "from_membership", status: "pending_approval",
        } });
        const env = {
            POLAR_ACCESS_TOKEN: "polar_oat_team_fixture",
            HAPPIER_FEATURE_PLANS__ENABLED: "true",
            HAPPIER_PLANS__CONFIG: JSON.stringify({
                v: 1, graceDays: 0, plans: HAPPIER_CLOUD_PLANS_CONFIG_V1.plans, supporter: null,
                teams: { freeSeats: 3, limitsFromPlanId: "plus", polarProductId: productId,
                    seatPrices: [{ interval: "month", amountMinor: 2400, currency: "usd" }] },
            }),
        };
        let scheduled = false;
        let providerAvailable = true;
        let monthlyEnding = false;
        const polar = createPolarClient({ accessToken: "fixture", baseUrl: "https://api.polar.sh", webhookSecret: null }, async (input, init) => {
            const path = new URL(String(input)).pathname;
            if (path === "/v1/orders/") {
                return Response.json({ items: [], pagination: { max_page: 1, total_count: 0 } });
            }
            if (path === "/v1/checkouts/") return Response.json({ url: "https://buy.polar.sh/duplicate" });
            if (path === "/v1/subscriptions/team-multi-month" && init?.method === "PATCH") {
                scheduled = JSON.parse(String(init.body)).cancel_at_period_end === true;
                return Response.json({});
            }
            if (!providerAvailable) return Response.json({}, { status: 503 });
            const subscription = {
                id: "team-multi-month", product_id: productId, status: "active", units: 1,
                recurring_interval: "month", recurring_interval_count: recurringIntervalCount, metadata: { team_id: team.id },
                cancel_at_period_end: scheduled, product: { metadata: { happier_kind: "team" } },
            };
            const items = monthlyEnding ? [{ ...subscription, id: "team-monthly", recurring_interval_count: 1,
                cancel_at_period_end: true }, subscription] : [subscription];
            return Response.json({ items, pagination: { max_page: 1, total_count: items.length } });
        });
        await reconcileTeamBilling(team.id, { env, polar });
        await expect(db.team.findUniqueOrThrow({ where: { id: team.id } })).resolves.toMatchObject({ paidSeats: 0 });
        const app = createAuthenticatedTestApp();
        registerTeamBillingRoutes(app, { env, polar, canVerifyCheckout: true });
        const headers = { "x-test-user-id": owner.id };
        const post = (url: string, payload?: object) => app.inject({ method: "POST", url, headers, payload });
        const seats = () => post("/v1/teams/billing/seats", { v: 1, teamId: team.id });
        try {
            const checkout = await post(`/v1/teams/${team.id}/billing/checkout`);
            expect.soft(checkout.statusCode, checkout.body).toBe(409);
            expect.soft(checkout.json()).toEqual({ error: "checkout_unavailable" });
            expect.soft((await seats()).json()).toMatchObject({
                paidSeats: 0, checkoutAvailable: false,
                billingActions: { portalAvailable: true, cancellationAvailable: true },
            });
            expect((await post("/v1/teams/billing/cancel", { v: 1, teamId: team.id })).json()).toEqual({ status: "scheduled" });
            expect((await seats()).json()).toMatchObject({
                paidSeats: 0, checkoutAvailable: false,
                billingActions: { portalAvailable: true, cancellationAvailable: false, cancellationScheduled: true },
            });
            providerAvailable = false;
            const duringOutage = await seats();
            expect.soft(duringOutage.statusCode, duringOutage.body).toBe(200);
            expect.soft(duringOutage.json()).toMatchObject({
                paidSeats: 0, freeSeats: 3, checkoutAvailable: false,
                pendingRequests: [expect.objectContaining({ id: pending.id })],
            });
            providerAvailable = true;

            scheduled = false;
            monthlyEnding = true;
            await reconcileTeamBilling(team.id, { env, polar });
            await expect(db.team.findUniqueOrThrow({ where: { id: team.id } })).resolves.toMatchObject({
                paidSeats: 1, planCancellationScheduled: true,
            });
            expect((await seats()).json()).toMatchObject({
                paidSeats: 1, checkoutAvailable: false,
                billingActions: { portalAvailable: true, cancellationAvailable: true, cancellationScheduled: false },
            });

            providerAvailable = false;
            const mixedDuringOutage = await seats();
            expect(mixedDuringOutage.statusCode).toBe(200);
            // Only the Team plan's own state is stored; the odd second subscription is unknown until Polar answers.
            expect(mixedDuringOutage.json()).toMatchObject({
                paidSeats: 1, checkoutAvailable: false,
                billingActions: { portalAvailable: true, cancellationAvailable: false, cancellationScheduled: true },
            });
            expect((await post("/v1/teams/billing/cancel", { v: 1, teamId: team.id })).json()).toEqual({ status: "pending" });
            await expect(db.teamBillingCancellation.count({ where: { teamId: team.id, completedAt: null } })).resolves.toBe(1);
        } finally {
            await app.close();
        }
    });

    it("records periodEnd on a past_due Team subscription so it expires after grace instead of staying paid forever", async () => {
        const pastEnd = new Date(Date.now() - 2 * 86_400_000);
        const team = await db.team.create({ data: { name: "Past due team", paidSeats: 2, planEndsAt: null } });
        const owner = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: "plain" } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });
        const { reconcileTeamBilling } = await import("./reconcileTeamBilling");
        const env = {
            POLAR_ACCESS_TOKEN: "polar_oat_team_fixture",
            HAPPIER_PLANS__CONFIG: JSON.stringify({
                v: 1, graceDays: 90, plans: HAPPIER_CLOUD_PLANS_CONFIG_V1.plans, supporter: null,
                teams: { freeSeats: 3, limitsFromPlanId: "plus", polarProductId: productId, seatPrices: [{ interval: "month", amountMinor: 2400, currency: "usd" }] },
            }),
        };
        let status = "past_due";
        const polar = {
            listSubscriptionsForTeam: vi.fn(async () => [{
                id: "sub-past-due", product_id: productId, status, units: 1,
                recurring_interval: "month",
                current_period_end: pastEnd.toISOString(), cancel_at_period_end: false,
                metadata: { team_id: team.id }, product: { metadata: { happier_kind: "team" } },
            }]),
            createTeamCheckout: vi.fn(),
            changeTeamSubscriptionUnits: vi.fn(async (_id: string, units: number) => ({ units })),
            changeSubscriptionUnits: vi.fn(async (_id: string, units: number) => ({ units })),
            revokeSubscription: vi.fn(),
            cancelSubscriptionAtPeriodEnd: vi.fn(),
        };
        await reconcileTeamBilling(team.id, { env, polar });
        await expect(db.team.findUniqueOrThrow({ where: { id: team.id } })).resolves.toMatchObject({
            paidSeats: 1,
            planEndsAt: pastEnd,
            planVoiceBillingBlocked: true,
        });

        status = "canceled";
        await reconcileTeamBilling(team.id, { env, polar });
        await expect(db.team.findUniqueOrThrow({ where: { id: team.id } })).resolves.toMatchObject({
            paidSeats: 1,
            planEndsAt: pastEnd,
            planVoiceBillingBlocked: false,
        });
    });
});
