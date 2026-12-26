import { AccountArmedWorkflowGrantV1Schema } from '@happier-dev/protocol/automations/automationApiV3';
import { createCanonicalJsonSigningInput } from '@happier-dev/protocol/crypto/canonicalJson';
import { randomUUID } from "node:crypto";
import { deriveAutomationOccurrenceKeyV1 } from '@happier-dev/protocol/automations/automationOccurrenceV1';

import {
    AutomationTriggerIdSchema,
} from "@happier-dev/protocol";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { db } from "@/storage/db";
import { inTx } from "@/storage/inTx";
import { eventRouter } from "@/app/events/eventRouter";
import { retainMachinePresenceTransitionInTx } from "@/app/presence/machinePresenceTransitions";
import { cancelWorkflowRunTx } from "@/app/workflows/workflowRunService";
import { createDatabaseIntegrationHarness } from "@/testkit/databaseIntegrationHarness";
import { createRotatedE2eeAccount } from "@/testkit/rotatedAccount";
import { readCurrentAccountPqBindingInTx } from "@/app/encryption/accountContentKeyAdmission";
import { computeAccountPqBindingDigestV1 } from "@happier-dev/protocol/auth/accountRecoveryRotation";
import { createLegacyCredentialFixtureIdentity } from "@/app/api/routes/connect/testkit/qualifiedConnectedAccountFixtureIdentity";
import { createAutomationWorkflowRecipeFixture } from "@/testkit/automationWorkflowRecipe";
import { observePrismaRequests } from "@/testkit/observeSqliteRequests";

import { claimAutomationRun } from "./automationClaimService";
import { listDaemonAssignments } from "./automationAssignmentService";
import { createAutomation, runAutomationNow, setAutomationEnabled, updateAutomationTrigger } from "./automationCrudService";
import { runAutomationScheduleWorkerPass, startAutomationScheduleWorker } from "./automationScheduleWorker";
import { readAutomationRunNowMachineReachRefusalInTx } from "./automationRunAdmissionService";
import { emitAutomationScheduleWake } from "./automationScheduleWake";
import { ensureAutomationScheduleCursorsTx, startSignedIntervalInTx } from "./automationRunQueueService";
import { toAutomationDefinitionListItemApiDto } from "./automationApiProjection";
import { getOrCreateServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { MACHINE_PLAIN_DATA_KEY_MARKER, encodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import { storedPlainPrivateLabel } from '@/testkit/privateLabelFixture';
import tweetnacl from 'tweetnacl';
import { withAuthenticatedTestApp } from '@/app/api/testkit/sqliteFastify';
import { automationRoutes } from '@/app/api/routes/automations/automationRoutes';
import { ACCOUNT_ML_DSA_65_PUBLIC_KEY_BYTES, ACCOUNT_ML_DSA_65_SIGNATURE_BYTES, deriveAccountMlDsa65PublicKey, signInitialAccountMlDsa65Proof } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { deriveAccountSigningSeedV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { signRestrictedArmingDelegationV1 } from '@happier-dev/protocol/deployments/machineSecretGrantV1';
import { createPrivateProvisionBrokerArmSigningInputV1, derivePrivateProvisionBrokerIdsV1, type PrivateProvisionBrokerArmV1 } from '@happier-dev/protocol/machines/managed/privateProvisionBrokerV1';
import { HAPPIER_CLOUD_TERMS_VERSION } from '@happier-dev/protocol/auth/hostedTermsAcceptance';

// Only the external push service is replaced.
const sendPush = vi.hoisted(() => vi.fn(async (messages: unknown[]) => messages.map(() => ({ status: 'ok' }))));
vi.mock('expo-server-sdk', () => ({ Expo: class {
    static isExpoPushToken() { return true; }
    chunkPushNotifications(messages: unknown[]) { return [messages]; }
    async sendPushNotificationsAsync(messages: unknown[]) { return await sendPush(messages); }
    async getPushNotificationReceiptsAsync() { return {}; }
} }));

const MACHINE_ID = "machine-schedule-firing";

function executionRecipe() {
    // The canonical current-definition fixture: the strict parsed recipe
    // object that createAutomation itself serializes when it seals the
    // stored definition (same pattern as the automationCrudService
    // integration fixtures).
    return createAutomationWorkflowRecipeFixture({ templateVersion: 1,
        directory: "/tmp/schedule-firing", prompt: "Two schedule firing recipe" });
}

/** The seed of the person's rotated fixture Account. */
const accountSeed = 81;

/** One Workflow signed for a Broker, as the person's own App does it. */
async function signForBroker({ homeId, accountId, presetId, automationId, templateVersion = 1, triggerId, trigger, startsAt }: Readonly<{
    homeId: string; accountId: string; presetId: string; automationId: string; templateVersion?: number; triggerId: ReturnType<typeof AutomationTriggerIdSchema.parse>;
    trigger: PrivateProvisionBrokerArmV1['trigger']; startsAt: number;
}>) {
    const armingGrantId = randomUUID();
    const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
    const recoverySecret = new Uint8Array(32).fill(accountSeed + 12);
    const signingSeed = deriveAccountSigningSeedV2(recoverySecret);
    const delegateSeed = random(32);
    const scope = { v: 1 as const, homeId, accountId, automationId, templateVersion,
        armingGrantId, resources: [] };
    const accountSigningPublicKey = encodeBase64(await deriveAccountMlDsa65PublicKey(signingSeed), 'base64url');
    const armingDelegation = await signRestrictedArmingDelegationV1({
        scope: { ...scope, presetId, capability: 'restrictedEnrollmentAndFirstRun',
            delegate: { kind: 'home', keyId: armingGrantId,
                mlDsa65Pk: encodeBase64(await deriveAccountMlDsa65PublicKey(delegateSeed), 'base64url') } },
        accountMlDsa65Pk: accountSigningPublicKey, recoverySecret, randomBytes: random,
    });
    const unsigned = { v: 1 as const, brokerId: 'broker', homeId, accountId,
        armId: armingGrantId, automationId, templateVersion, presetId, triggerId, trigger,
        startsAt, accountSigningPublicKey, withdrawalPublicKey: accountSigningPublicKey,
        home: { v: 1 as const, homeServerIdentityId: homeId, canonicalServerUrl: 'https://home.example.test', revision: 1,
            endpoints: [{ kind: 'https' as const, url: 'https://home.example.test' }] },
        funding: { kind: 'home' as const, size: 'small' as const }, maxLeaseSeconds: 300,
        setupDigest: `sha256:${'a'.repeat(64)}`, issuedAt: startsAt - 1_000,
        armingDelegation, envelope: { keyId: 'test-wrap', ciphertext: 'AA' } };
    if (!armingDelegation) throw new Error('Expected the signed standing delegation');
    const signature = await signInitialAccountMlDsa65Proof(createPrivateProvisionBrokerArmSigningInputV1({ ...unsigned, armingDelegation }),
        recoverySecret, random);
    expect(signature).toHaveLength(ACCOUNT_ML_DSA_65_SIGNATURE_BYTES);
    const requestArm = {
        v: 1 as const, homeId, automationId, templateVersion, armingGrantId,
        resources: [], issuerMode: 'private_provision_broker' as const,
        brokerArm: { ...unsigned, armingDelegation, accountSignature: encodeBase64(signature, 'base64url') },
    };
    return { armingGrantId, requestArm, recoverySecret, signingSeed, delegateSeed, random };
}

function intervalTrigger(everyMs: number, enabled = true) {
    return {
        kind: "schedule" as const,
        enabled,
        schedule: { kind: "interval" as const, scheduleExpr: null, everyMs, timezone: null },
    };
}

/**
 * Delays of the timers the schedule worker arms. Prisma 7 runs its transaction timers in
 * JavaScript, so a bare setTimeout spy under fake timers also sees database timeouts.
 */
function spyScheduleWorkerTimers(): Readonly<{ delays: number[]; restore: () => void }> {
    const delays: number[] = [];
    const armed = globalThis.setTimeout;
    const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((handler: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
        if (new Error().stack?.includes("automationScheduleWorker")) delays.push(Number(delay));
        return armed(handler, delay, ...args);
    }) as typeof setTimeout);
    return { delays, restore: () => spy.mockRestore() };
}

describe("Automation schedule trigger firing (integration)", () => {
    let harness: Awaited<ReturnType<typeof createDatabaseIntegrationHarness>>;
    let accountId: string;
    let automationId: string;
    let fastTriggerId: string;
    let slowTriggerId: string;
    let disabledTriggerId: string;

    const dueAt = new Date("2026-08-27T12:00:00.000Z");

    beforeAll(async () => {
        harness = await createDatabaseIntegrationHarness({ tempDirPrefix: "happier-automation-schedule-firing-" });
    }, 120_000);

    afterAll(async () => await harness.close());

    afterEach(async () => {
        harness.resetEnv();
        await harness.resetDbTables([
            () => db.accountChange.deleteMany(),
            () => db.automationRunEvent.deleteMany(),
            () => db.automationRun.deleteMany(),
            () => db.automationAssignment.deleteMany(),
            () => db.automationTrigger.deleteMany(),
            () => db.automation.deleteMany(),
            () => db.managedMachine.deleteMany(),
            () => db.managedMachinePreset.deleteMany(),
            () => db.session.deleteMany(),
            () => db.machine.deleteMany(),
            () => db.accountPushToken.deleteMany(),
            () => db.account.deleteMany(),
        ]);
    });

    async function seedTwoScheduleTriggers(scoped = false, machineId = MACHINE_ID): Promise<void> {
        const account = await db.account.create({
            data: { id: `account-${randomUUID()}`, encryptionMode: "plain" },
            select: { id: true },
        });
        accountId = account.id;
        await db.machine.create({
            data: {
                id: machineId,
                accountId,
                metadata: "{}",
                installationId: `installation-${machineId}`,
            },
        });
        const source = scoped ? await db.session.create({ data: { accountId, tag: randomUUID(),
            encryptionMode: "plain", metadata: JSON.stringify({ machineId, path: "/tmp/schedule-firing" }) } }) : null;
        const created = await createAutomation({
            accountId,
            input: {
                automationId: randomUUID(),
                name: "Two schedule firing",
                enabled: true,
                ...(source ? { scopeSessionId: source.id } : {}),
                executionRecipe: executionRecipe(),
                assignments: [{ machineId, enabled: true, priority: 1 }],
                triggers: [
                    { triggerId: AutomationTriggerIdSchema.parse(randomUUID()), trigger: intervalTrigger(60_000) },
                    { triggerId: AutomationTriggerIdSchema.parse(randomUUID()), trigger: intervalTrigger(120_000) },
                    // An independently disabled sibling must never fire.
                    { triggerId: AutomationTriggerIdSchema.parse(randomUUID()), trigger: intervalTrigger(60_000, false) },
                ],
            },
        });
        automationId = created.id;
        // Trigger rows are returned in their canonical stable-id order, not
        // the request array order. Select by semantic cadence/enablement so
        // this fixture does not couple to persistence ordering.
        const fast = created.triggers.find((trigger) =>
            trigger.kind === "schedule" && trigger.enabled && trigger.everyMs === 60_000,
        );
        const slow = created.triggers.find((trigger) =>
            trigger.kind === "schedule" && trigger.enabled && trigger.everyMs === 120_000,
        );
        const disabled = created.triggers.find((trigger) =>
            trigger.kind === "schedule" && !trigger.enabled && trigger.everyMs === 60_000,
        );
        expect(fast).toBeDefined();
        expect(slow).toBeDefined();
        expect(disabled).toBeDefined();
        expect(fast).toMatchObject({ kind: "schedule", enabled: true, everyMs: 60_000 });
        expect(slow).toMatchObject({ kind: "schedule", enabled: true, everyMs: 120_000 });
        expect(disabled).toMatchObject({ kind: "schedule", enabled: false, everyMs: 60_000 });
        fastTriggerId = fast!.id;
        slowTriggerId = slow!.id;
        disabledTriggerId = disabled!.id;
    }

    async function readRuns() {
        return await db.automationRun.findMany({
            where: { automationId },
            select: {
                id: true,
                triggerId: true,
                state: true,
                errorCode: true,
                causeScheduledFor: true,
                causeKind: true,
                causeTriggerKind: true,
                causeTriggerRevision: true,
                causeOccurredAt: true,
                occurrenceKey: true,
            },
            orderBy: [{ triggerId: "asc" }, { id: "asc" }],
        });
    }

    async function seedOnce(active = true, paused = false) {
        accountId = `account-${randomUUID()}`;
        await db.account.create({ data: { id: accountId, encryptionMode: "plain" } });
        await db.machine.create({ data: { id: MACHINE_ID, accountId, metadata: "{}",
            installationId: `installation-${MACHINE_ID}`, active } });
        const source = paused ? await db.session.create({ data: {
            accountId, tag: randomUUID(), encryptionMode: "plain",
            metadata: JSON.stringify({ machineId: MACHINE_ID, path: "/tmp/schedule-firing" }),
        } }) : null;
        if (source) {
            await db.session.updateMany({ where: { id: source.id }, data: { botPausedAt: BigInt(dueAt.getTime() - 1) } });
        }
        const created = await createAutomation({ accountId, input: {
            automationId: randomUUID(), name: "Run once", enabled: true,
            ...(source ? { scopeSessionId: source.id } : {}),
            executionRecipe: executionRecipe(), assignments: [{ machineId: MACHINE_ID }],
            triggers: [{ triggerId: AutomationTriggerIdSchema.parse(randomUUID()), trigger: {
                kind: "schedule", enabled: true, schedule: { kind: "once", scheduledAt: dueAt.getTime() },
            } }],
        } });
        automationId = created.id;
        expect(toAutomationDefinitionListItemApiDto(created, null).triggers[0]).toMatchObject({
            schedule: { kind: "once", scheduledAt: dueAt.getTime() }, remainingOccurrences: 1, nextRunAt: dueAt.getTime(),
        });
        return created.triggers[0]!;
    }

    it("admits one absolute occurrence once and never rearms a spent schedule", async () => {
        const trigger = await seedOnce();
        await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() - 1) });
        await expect(readRuns()).resolves.toHaveLength(0);
        await runAutomationScheduleWorkerPass({ now: dueAt });
        await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 60_000) });
        await expect(readRuns()).resolves.toMatchObject([{ state: "queued", causeScheduledFor: dueAt }]);
        await expect(db.automationTrigger.findUniqueOrThrow({ where: { id: trigger.id } }))
            .resolves.toMatchObject({ nextRunAt: null, remainingOccurrences: 0, enabled: true });
        await updateAutomationTrigger({ accountId, automationId, triggerId: trigger.id,
            expectedRevision: trigger.revision, enabled: false });
        await updateAutomationTrigger({ accountId, automationId, triggerId: trigger.id,
            expectedRevision: trigger.revision + 1, enabled: true });
        await inTx(tx => ensureAutomationScheduleCursorsTx({ tx, automationId, now: new Date(dueAt.getTime() + 120_000) }));
        await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 120_000) });
        await expect(readRuns()).resolves.toHaveLength(1);
    });

    it.each(["online", "offline", "workflow off"] as const)(
        "does not record a one-time occurrence that passed while disabled (%s)",
        async (scenario) => {
            vi.useFakeTimers({ toFake: ["Date"] });
            try {
                vi.setSystemTime(new Date(dueAt.getTime() - 60_000));
                const trigger = await seedOnce(scenario !== "offline");
                const io = { to: () => ({ emit: () => {} }) } as Parameters<typeof setAutomationEnabled>[0]["io"];
                const setEnabled = async (enabled: boolean, expectedRevision: number) => {
                    if (scenario === "workflow off") {
                        await setAutomationEnabled({ accountId, automationId, enabled, io });
                    } else {
                        await updateAutomationTrigger({ accountId, automationId, triggerId: trigger.id,
                            enabled, expectedRevision, trigger: { kind: "schedule", schedule: {
                                kind: "once", scheduledAt: dueAt.getTime(),
                            } } });
                    }
                };
                await setEnabled(false, trigger.revision);
                vi.setSystemTime(new Date(dueAt.getTime() + 1));
                await runAutomationScheduleWorkerPass({ now: new Date() });
                await expect(readRuns()).resolves.toEqual([]);

                await setEnabled(true, trigger.revision + 1);
                await runAutomationScheduleWorkerPass({ now: new Date() });
                await expect(readRuns()).resolves.toEqual([]);
            } finally {
                vi.useRealTimers();
            }
        },
    );

    it("withdraws Machine retention residency once the one-time schedule has fired", async () => {
        await seedOnce();
        const readAssignments = () => listDaemonAssignments({ accountId, machineId: MACHINE_ID,
            includeAssignmentResidency: true });
        await expect(readAssignments()).resolves.toMatchObject([{ keepsMachineInUse: true }]);

        const emit = vi.fn();
        eventRouter.setIo({ to: vi.fn().mockReturnValue({ emit }) } as never);
        try {
            await runAutomationScheduleWorkerPass({ now: dueAt });
            await expect(readRuns()).resolves.toMatchObject([{ state: "queued" }]);
            await expect(readAssignments()).resolves.toMatchObject([{ keepsMachineInUse: false }]);
            expect(emit).toHaveBeenCalledWith("update", expect.objectContaining({ body: expect.objectContaining({
                t: "automation-assignment-updated", machineId: MACHINE_ID, automationId, reconcile: "automation",
            }) }));
        } finally {
            eventRouter.clearIo();
        }
    });

    it('limits an Agent Run Now on a new preset Machine and still schedules the saved run', async () => {
        const homeId = await getOrCreateServerIdentityId();
        const requester = await db.account.create({ data: { id: `requester-${randomUUID()}`, encryptionMode: 'plain' } });
        const controller = await db.machine.create({ data: { id: `controller-${randomUUID()}`,
            accountId: requester.id, metadata: encodePlainMachineStoredContent({}),
            dataEncryptionKey: Buffer.from(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64'), installationId: randomUUID() } });
        const laptop = await db.machine.create({ data: { id: `laptop-${randomUUID()}`,
            accountId: requester.id, metadata: '{}', installationId: randomUUID() } });
        const preset = await db.managedMachinePreset.create({ data: { homeId, custodianAccountId: requester.id,
            name: 'Cloud', controllerMachineId: controller.id, controllerInstallationId: controller.installationId,
            launch: { contentEncryptionMode: 'plain', content: { t: 'plain', v: { v: 1, name: 'Cloud',
                launch: { provider: { pluginId: 'fixture.machine', localId: 'sandbox' }, schemaVersion: 1,
                    name: 'Cloud', choices: {} } } }, recipients: [] } } });
        const triggerId = AutomationTriggerIdSchema.parse(randomUUID());
        const recipe = { ...executionRecipe(), presetTarget: { homeId, presetId: preset.id } };
        const automation = await createAutomation({ accountId: requester.id, input: {
            automationId: randomUUID(), name: 'Cloud repository', enabled: true, executionRecipe: recipe,
            assignments: [{ machineId: laptop.id }],
            triggers: [{ triggerId, trigger: { kind: 'schedule', enabled: true,
                schedule: { kind: 'once', scheduledAt: dueAt.getTime() } } }],
        } });
        await db.machine.update({ where: { id: controller.id }, data: { driveReach: { kind: 'own_machine' } } });
        // The acquired Machine spends reach even when the Agent is on the preset controller.
        await expect(inTx(tx => readAutomationRunNowMachineReachRefusalInTx(tx, {
            accountId: requester.id, automationId: automation.id, callerMachineId: controller.id,
        }))).resolves.toMatchObject({ code: 'machine_reach_denied', details: { rule: { kind: 'own_machine' } } });
        await expect(db.automationRun.count({ where: { automationId: automation.id } })).resolves.toBe(0);
        await runAutomationScheduleWorkerPass({ now: dueAt });
        const run = await db.automationRun.findFirstOrThrow({ where: { automationId: automation.id },
            include: { assignments: true } });
        expect(run.state).toBe('queued');
        expect(run.assignments).toHaveLength(0);
        expect(run.admittedPresetPlacement).toMatchObject({ kind: 'controller', homeId, presetId: preset.id,
            controllerMachineId: controller.id, controllerInstallationId: controller.installationId });
    });

    it.each([
        { withdrawn: 'the person signed out everywhere', placed: true },
        { withdrawn: 'the person signed out everywhere', placed: false },
        { withdrawn: 'the owner took back a shared secret', placed: false },
        { withdrawn: 'an account needs a new sign-in, after a check that failed for a moment', placed: false },
        { withdrawn: 'an account needs a new sign-in, after a check that failed for a moment', placed: true },
    ] as const)('ends a preset first start whose arm no longer holds: $withdrawn (placed: $placed)', async ({ withdrawn, placed }) => {
        process.env.HAPPIER_FEATURE_SESSIONS_FOLLOWING__ENABLED = 'true';
        sendPush.mockClear();
        const homeId = await getOrCreateServerIdentityId();
        const { accountId, tokenEpoch } = await createRotatedE2eeAccount();
        await db.accountPushToken.create({ data: { accountId, token: `ExponentPushToken[${randomUUID()}]` } });
        const account = { id: accountId };
        const binding = await inTx(tx => readCurrentAccountPqBindingInTx(tx, accountId));
        if (!binding) throw new Error('Expected the current Account binding');
        const secretOwner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const secret = await db.savedSecretResource.create({ data: { ownerAccountId: secretOwner.id, displayName: 'Shared key',
            kind: 'api_key', encryptionMode: 'plain', revision: 1, storedContent: JSON.stringify({ t: 'plain', v: { value: 'fixture' } }) } });
        await db.savedSecretAccountGrant.create({ data: { resourceId: secret.id, accountId, createdByAccountId: secretOwner.id,
            allowTeamAutomations: true } });
        const identity = createLegacyCredentialFixtureIdentity({ serviceId: 'openai-codex', profileId: 'own' });
        const credentialRevision = `csr_${'a'.repeat(22)}`;
        const accountMetadata = (status: 'connected' | 'refresh_failed_retryable' | 'needs_reauth') => ({ v: 4, storage: 'stored_envelope_v1',
            credentialRevision, values: { scopes: [] }, health: { v: 1, status, reconnectRequired: status === 'needs_reauth' } });
        const connected = await db.serviceAccountToken.create({ data: { accountId, vendor: 'openai-codex', profileId: 'own', ...identity,
            token: Buffer.from('encrypted'), metadata: accountMetadata('connected') } });
        const setAccountStatus = (status: Parameters<typeof accountMetadata>[0]) =>
            db.serviceAccountToken.update({ where: { id: connected.id }, data: { metadata: accountMetadata(status) } });
        const controller = await db.machine.create({ data: { id: randomUUID(), accountId: account.id,
            installationId: randomUUID(), metadata: '{}' } });
        const guest = await db.machine.create({ data: { id: randomUUID(), accountId: account.id,
            installationId: randomUUID(), metadata: '{}' } });
        const presetId = randomUUID();
        const automationId = randomUUID();
        const armingGrantId = randomUUID();
        const recipe = { ...executionRecipe(), workflow: { t: 'encrypted' as const, c: 'sealed-fixture-workflow' }, presetTarget: { homeId, presetId, controllerMachineId: controller.id } };
        const scope = { v: 1 as const, homeId, accountId: account.id, automationId,
            templateVersion: 1, armingGrantId,
            resources: [{ kind: 'savedSecret' as const, ownerAccountId: secretOwner.id, resourceId: secret.id, resourceRevision: secret.revision },
            { kind: 'connectedService' as const, ownerAccountId: accountId, credentialRevision, ref: { accountId: identity.connectedAccountId,
                service: { pluginId: identity.servicePluginId, localId: identity.serviceLocalId } } }] };
        const grant = AccountArmedWorkflowGrantV1Schema.parse({ ...scope, tokenEpoch,
            recipientBindingDigest: computeAccountPqBindingDigestV1(binding.proof), sealedContent: 'sealed-fixture-arm',
            armingDelegation: { ...scope, presetId, capability: 'restrictedEnrollmentAndFirstRun',
                delegate: { kind: 'teamController', accountId: account.id, machineId: controller.id,
                    installationId: controller.installationId,
                    mlDsa65Pk: encodeBase64(new Uint8Array(ACCOUNT_ML_DSA_65_PUBLIC_KEY_BYTES), 'base64url') },
                accountSignature: encodeBase64(new Uint8Array(ACCOUNT_ML_DSA_65_SIGNATURE_BYTES), 'base64url') } });
        await db.automation.create({ data: { id: automationId, accountId: account.id, name: 'Bound first start',
            templateCiphertext: JSON.stringify(recipe), templateVersion: 1, enabled: true, armedWorkflowGrant: grant } });
        const run = await db.automationRun.create({ data: { accountId: account.id, linkedAccountId: account.id, automationId,
            causeKind: 'manual', causeOccurredAt: dueAt, scheduledAt: dueAt, dueAt, workflowCustodyState: 'pending',
            executionInputEnvelope: createCanonicalJsonSigningInput(recipe.workflow),
            admittedPresetPlacement: { kind: 'controller', homeId, presetId, templateVersion: 1,
                controllerMachineId: controller.id, controllerInstallationId: controller.installationId },
            assignments: { create: { machineId: guest.id, admittedMachineInstallationId: guest.installationId,
                admittedMachineRole: 'manage' } } } });
        const claim = () => claimAutomationRun({ accountId: account.id, machineId: guest.id,
            leaseDurationMs: 30_000, scope: 'execution', recipeFeaturePolicy: { workflowsEnabled: true } });
        // A genuinely unplaced first start remains private to its controller.
        await expect(claim()).resolves.toMatchObject({ run: null });
        await expect(db.automationRun.findUniqueOrThrow({ where: { id: run.id } }))
            .resolves.toMatchObject({ state: 'queued', errorCode: null });
        if (placed) {
            const managed = await db.managedMachine.create({ data: { homeId, custodianAccountId: account.id,
                controllerMachineId: controller.id, controllerInstallationId: controller.installationId,
                admittedActionRequestId: run.id, admittedInput: {}, launch: {}, retention: {},
                wakeOnAcceptedMessage: false, allocation: 'bound', enrolledMachineId: guest.id } });
            await db.automationRun.update({ where: { id: run.id }, data: { managedCreationId: managed.id } });
        }
        if (withdrawn === 'the owner took back a shared secret') await db.savedSecretAccountGrant.deleteMany({ where: { resourceId: secret.id } });
        else if (withdrawn === 'the person signed out everywhere') await db.account.update({ where: { id: accountId }, data: { tokenEpoch: { increment: 1 } } });
        else {
            // The check may succeed again with the same sign-in, so the Run waits through this.
            await setAccountStatus('refresh_failed_retryable');
            await expect(claim()).resolves.toMatchObject({ run: null });
            await expect(db.automationRun.findUniqueOrThrow({ where: { id: run.id } }))
                .resolves.toMatchObject({ state: 'queued', errorCode: null });
            await setAccountStatus('needs_reauth');
        }
        await expect(claim()).resolves.toMatchObject({ run: null });
        await expect(db.automationRun.findUniqueOrThrow({ where: { id: run.id } }))
            .resolves.toMatchObject({ state: 'failed', errorCode: 'automation_rearm_required' });
        // No computer ever had this Run, so the Home tells the person.
        await vi.waitFor(() => expect(sendPush).toHaveBeenCalled());
        expect(sendPush.mock.calls.flatMap(([batch]) => batch)).toEqual([expect.objectContaining({ title: 'Workflow failed',
            data: { topic: 'workflow_run_update', runId: run.id, updateKind: 'failed', accountId } })]);
    });

    it.each(['once', 'interval'] as const)('names the Run of a signed due time as the Broker does, and stays on the signed times (%s)', async scheduleKind => {
        const homeId = await getOrCreateServerIdentityId();
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        const preset = await db.managedMachinePreset.create({ data: { homeId, custodianAccountId: account.id, name: 'Funded sandbox',
            launch: { contentEncryptionMode: 'plain', content: { t: 'plain', v: { v: 1, name: 'Funded sandbox',
                funding: { kind: 'home', size: 'small' },
                launch: { provider: { pluginId: 'happier.machine.e2b', localId: 'e2b' }, schemaVersion: 1,
                    name: 'Sandbox', choices: {} } } }, recipients: [] } } });
        const triggerId = AutomationTriggerIdSchema.parse(randomUUID());
        const trigger = { kind: 'schedule' as const, enabled: true,
            schedule: scheduleKind === 'once' ? { kind: 'once' as const, scheduledAt: dueAt.getTime() } : { kind: 'interval' as const, everyMs: 60_000, timezone: null, scheduleExpr: null } };
        const automation = await createAutomation({ accountId: account.id, input: {
            automationId: randomUUID(), name: 'Funded', enabled: true,
            executionRecipe: { ...executionRecipe(), presetTarget: { homeId, presetId: preset.id } },
            triggers: [{ triggerId, trigger }],
        } });
        const { armingGrantId, requestArm, recoverySecret, signingSeed, delegateSeed, random } = await signForBroker({
            homeId, accountId: account.id, presetId: preset.id, automationId: automation.id, triggerId, trigger, startsAt: dueAt.getTime() });
        const { runId: pinnedRunId } = derivePrivateProvisionBrokerIdsV1({ homeId, accountId: account.id, armId: armingGrantId }, dueAt.getTime());
        const storedArm = { ...requestArm, accountId: account.id, tokenEpoch: 0, recipientBindingDigest: encodeBase64(random(32), 'base64url') };
        const { templateCiphertext } = await db.automation.update({ where: { id: automation.id }, data: { armedWorkflowGrant: storedArm },
            select: { templateCiphertext: true } });

        // What saving the signed form does: an interval starts at the signed time, not one interval after this save.
        const readNextDueAt = async () => (await db.automationTrigger.findUniqueOrThrow({ where: { id: triggerId } })).nextRunAt;
        await inTx(tx => startSignedIntervalInTx(tx, automation.id, storedArm));
        expect(await readNextDueAt()).toEqual(dueAt);
        await runAutomationScheduleWorkerPass({ now: dueAt });
        const runs = await db.automationRun.findMany({ where: { automationId: automation.id }, select: { id: true, state: true } });
        expect(runs).toEqual([{ id: pinnedRunId, state: 'queued' }]);
        if (scheduleKind === 'interval') {
            // Home looks half an interval late. The next due time is one the person signed, not one counted from now.
            expect(await readNextDueAt()).toEqual(new Date(dueAt.getTime() + 60_000));
            await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 90_000) });
            expect(await readNextDueAt()).toEqual(new Date(dueAt.getTime() + 120_000));
        }
        const { loadAutomationArmingReadbacks, prepareArmedWorkflowGrantInTx, readArmedWorkflowStartForRunInTx } = await import('./automationArmingGrant');
        const { setAutomationHostedEscrowSetting } = await import('./automationSettingsService');
        const readStart = () => inTx(tx => readArmedWorkflowStartForRunInTx(tx, { accountId: account.id, runId: pinnedRunId }));
        await expect(readStart(), 'signed with a key that is not the person’s now').resolves.toEqual({ status: 'automation_rearm_required' });

        const { createRotatedE2eeAccount } = await import('@/testkit/rotatedAccount');
        await createRotatedE2eeAccount({ existingAccountId: account.id, seed: accountSeed });
        await expect(readStart()).resolves.toMatchObject({ privateStartRequired: true, privateProvision: { scheduledFor: dueAt.getTime() } });
        const previousCanonicalUrl = process.env.HAPPIER_CANONICAL_SERVER_URL;
        process.env.HAPPIER_CANONICAL_SERVER_URL = 'https://api.happier.dev';
        try {
            const admit = (termsAcceptance?: { version: typeof HAPPIER_CLOUD_TERMS_VERSION }, recipe = templateCiphertext) => inTx(tx => prepareArmedWorkflowGrantInTx(tx, {
                accountId: account.id, automationId: automation.id, enabled: true, scopeSessionId: null,
                templateVersion: 1, templateCiphertext: recipe, grant: requestArm, ...(termsAcceptance ? { termsAcceptance } : {}),
            }));
            const terms = { version: HAPPIER_CLOUD_TERMS_VERSION } as const;
            const acceptances = () => db.accountLegalAcceptance.count({ where: { accountId: account.id, context: 'hosted_secret_delegation' } });
            // A Broker's keys are held by Happier: the Account's hosted opt-in decides before anything is accepted.
            await expect(admit(terms)).rejects.toThrow('automation_rearm_required');
            expect(await acceptances()).toBe(0);
            await expect(setAutomationHostedEscrowSetting(account.id, true)).resolves.toBe(true);
            await expect(admit()).rejects.toThrow('terms_acceptance_required');
            await expect(admit(terms, JSON.stringify({ ...executionRecipe(), presetTarget: { homeId, presetId: 'other-preset' } })))
                .rejects.toThrow('automation_rearm_required');
            await expect(admit(terms)).resolves.toMatchObject({
                issuerMode: 'private_provision_broker', brokerArm: { armId: armingGrantId },
            });
            expect(await acceptances()).toBe(1);

            // It reads back as held by Happier, and the one opt-out withdraws it with its queued occurrence.
            await expect(loadAutomationArmingReadbacks(account.id, [{ id: automation.id }]))
                .resolves.toEqual(new Map([[automation.id, { kind: 'hosted', scope: 'own' }]]));
            await expect(setAutomationHostedEscrowSetting(account.id, false)).resolves.toBe(true);
            await expect(db.automation.findUniqueOrThrow({ where: { id: automation.id }, select: { armedWorkflowGrant: true } }))
                .resolves.toEqual({ armedWorkflowGrant: null });
            await expect(db.automationRun.findUniqueOrThrow({ where: { id: pinnedRunId }, select: { state: true } }))
                .resolves.not.toEqual({ state: 'queued' });
            await expect(loadAutomationArmingReadbacks(account.id, [{ id: automation.id }])).resolves.toBeUndefined();
        } finally {
            if (previousCanonicalUrl === undefined) delete process.env.HAPPIER_CANONICAL_SERVER_URL;
            else process.env.HAPPIER_CANONICAL_SERVER_URL = previousCanonicalUrl;
            recoverySecret.fill(0);
            signingSeed.fill(0);
            delegateSeed.fill(0);
        }
    });

    it.each(['refuses it', 'does not answer'] as const)('saves nothing and leaves the earlier version as it is when the Broker %s', async answer => {
        const homeId = await getOrCreateServerIdentityId();
        const { id: accountId } = await db.account.create({ data: { encryptionMode: 'plain' } });
        const preset = await db.managedMachinePreset.create({ data: { homeId, custodianAccountId: accountId, name: 'Funded sandbox',
            launch: { contentEncryptionMode: 'plain', content: { t: 'plain', v: { v: 1, name: 'Funded sandbox', funding: { kind: 'home', size: 'small' },
                launch: { provider: { pluginId: 'happier.machine.e2b', localId: 'e2b' }, schemaVersion: 1, name: 'Sandbox', choices: {} } } }, recipients: [] } } });
        const { createRotatedE2eeAccount } = await import('@/testkit/rotatedAccount');
        await createRotatedE2eeAccount({ existingAccountId: accountId, seed: accountSeed });
        // The recipe below stands for sealed content; its format is not this test's subject.
        await db.account.update({ where: { id: accountId }, data: { accountScopedWriteV2At: null } });
        const { setAutomationHostedEscrowSetting } = await import('./automationSettingsService');
        await setAutomationHostedEscrowSetting(accountId, true);
        // The Broker behind the network boundary.
        vi.stubEnv('HAPPIER_PRIVATE_DEPLOYMENT_BROKER_ORIGIN', 'https://test-broker.invalid');
        vi.stubEnv('HAPPIER_PRIVATE_DEPLOYMENT_BROKER_SUBMIT_TOKEN', 'test-private-relay');
        let takes = false;
        const broker = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
            if (takes) return Response.json({ state: 'armed' });
            if (answer === 'does not answer') throw new Error('offline');
            return Response.json({ ok: false, errorCode: 'broker_operation_unavailable', error: 'broker_operation_unavailable' }, { status: 400 });
        });
        try {
            await withAuthenticatedTestApp((app) => { automationRoutes(app as never); }, async (app) => {
                const automationId = randomUUID();
                const triggerId = AutomationTriggerIdSchema.parse(randomUUID());
                const readRows = async () => ({
                    automation: await db.automation.findUnique({ where: { id: automationId }, include: { triggers: true } }),
                    runs: await db.automationRun.count({ where: { accountId } }), computers: await db.managedMachine.count({ where: { custodianAccountId: accountId } }) });
                const save = async (method: 'POST' | 'PUT', templateVersion: number, everyMs: number) => {
                    const schedule = { kind: 'interval' as const, everyMs, timezone: null, scheduleExpr: null };
                    const { requestArm } = await signForBroker({ homeId, accountId, presetId: preset.id, automationId, templateVersion, triggerId,
                        trigger: { kind: 'schedule', enabled: true, schedule }, startsAt: dueAt.getTime() });
                    const body = { name: 'Signed', enabled: true, executionRecipe: { v: 2, templateVersion,
                            workflow: { t: 'encrypted', c: 'sealed-definition' }, triggerEvidence: null, presetTarget: { homeId, presetId: preset.id } },
                        restrictedArmingGrant: requestArm, termsAcceptance: { version: HAPPIER_CLOUD_TERMS_VERSION } };
                    const revision = (await db.automationTrigger.findUnique({ where: { id: triggerId } }))?.revision;
                    return await app.inject({ method, url: method === 'POST' ? '/v3/automations' : `/v3/automations/${automationId}`,
                        headers: { 'x-test-user-id': accountId }, payload: method === 'POST'
                            ? { ...body, automationId, triggers: [{ triggerId, trigger: { kind: 'schedule', enabled: true, schedule } }] }
                            : { ...body, description: null, expectedTemplateVersion: templateVersion - 1, assignments: [], removedTriggers: [],
                                triggers: [{ kind: 'existing', triggerId, expectedRevision: revision, enabled: true, trigger: { kind: 'schedule', schedule } }] } });
                };
                const refused = await save('POST', 1, 60_000);
                expect(refused.statusCode, refused.body).toBe(409);
                expect(refused.json()).toMatchObject({ ok: false, errorCode: 'automation_broker_unavailable' });
                // Its due time comes and finds nothing.
                await runAutomationScheduleWorkerPass({ now: dueAt });
                expect(await readRows()).toEqual({ automation: null, runs: 0, computers: 0 });

                takes = true;
                const saved = await save('POST', 1, 60_000);
                expect(saved.statusCode, saved.body).toBe(200);
                const before = await readRows();
                takes = false;
                const changed = await save('PUT', 2, 120_000);
                expect(changed.statusCode, changed.body).toBe(409);
                expect(await readRows()).toEqual(before);
                takes = true;
                const changedLater = await save('PUT', 2, 120_000);
                expect(changedLater.statusCode, changedLater.body).toBe(200);
                expect((await readRows()).automation).toMatchObject({ templateVersion: 2 });
            });
        } finally {
            broker.mockRestore();
            vi.unstubAllEnvs();
        }
    });

    it('schedules a Team preset on its requester’s own pool and refuses an outsider', async () => {
        const homeId = await getOrCreateServerIdentityId();
        const requester = await db.account.create({ data: { id: `pool-requester-${randomUUID()}`, encryptionMode: 'plain' } });
        const outsider = await db.account.create({ data: { id: `pool-outsider-${randomUUID()}`, encryptionMode: 'plain' } });
        const team = await db.team.create({ data: { name: 'Automation pool Team' } });
        await db.teamMembership.createMany({ data: [
            { teamId: team.id, accountId: requester.id, role: 'admin' },
        ] });
        const controller = await db.machine.create({ data: { id: `pool-controller-${randomUUID()}`,
            accountId: requester.id, metadata: encodePlainMachineStoredContent({}),
            dataEncryptionKey: Buffer.from(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64'),
            installationId: randomUUID(), installationPublicKey: Buffer.from(tweetnacl.sign.keyPair().publicKey),
            pluginMaterializationRevision: BigInt(1) } });
        const poolId = randomUUID();
        await db.machinePool.create({ data: { id: poolId, accountId: requester.id, teamId: team.id,
            name: storedPlainPrivateLabel('Automation pool'),
            members: { create: { machineId: controller.id, priorityTier: 0 } } } });
        const preset = await db.managedMachinePreset.create({ data: { homeId, teamId: team.id,
            teamAcquireDelegated: true, name: 'Pool',
            launch: { contentEncryptionMode: 'plain', content: { t: 'plain', v: { v: 1, name: 'Pool',
                launch: { provider: { pluginId: 'fixture.machine', localId: 'sandbox' }, schemaVersion: 1,
                    name: 'Pool', choices: {} } } }, recipients: [], controllerPoolId: poolId } } });
        const recipe = { ...executionRecipe(), presetTarget: { homeId, presetId: preset.id } };
        const make = async (accountId: string) => createAutomation({ accountId, input: {
            automationId: randomUUID(), name: 'Pool repository', enabled: true, executionRecipe: recipe,
            assignments: [], triggers: [{ triggerId: AutomationTriggerIdSchema.parse(randomUUID()),
                trigger: { kind: 'schedule', enabled: true,
                    schedule: { kind: 'once', scheduledAt: dueAt.getTime() } } }],
        } });
        const allowed = await make(requester.id);
        const denied = await make(outsider.id);
        const io = { in: () => ({ fetchSockets: async () => [{ data: {
            clientType: 'machine-scoped', userId: requester.id, machineId: controller.id,
        } }] }) };
        await runAutomationScheduleWorkerPass({ now: dueAt, io });
        const run = await db.automationRun.findFirstOrThrow({ where: { automationId: allowed.id } });
        expect(run).toMatchObject({ state: 'queued', accountId: requester.id,
            admittedPresetPlacement: { kind: 'controller', homeId, presetId: preset.id,
                controllerMachineId: controller.id, controllerInstallationId: controller.installationId } });
        expect(await db.automationRun.count({ where: { automationId: denied.id, state: 'queued' } })).toBe(0);
        const source = await db.automationRun.create({ data: { accountId: requester.id, linkedAccountId: requester.id, originKind: 'direct',
            causeKind: null, state: 'succeeded', scheduledAt: new Date(), dueAt: new Date(),
            workflowCustodyState: 'settled', workflowAcceptedSnapshotEnvelope: '{}', revision: 1 } });
        const watcher = await db.automationTrigger.create({ data: { automationId: allowed.id, kind: 'runLifecycle',
            enabled: true, sourceRunId: source.id, remainingOccurrences: 1,
            runLifecycleConfigurationJson: JSON.stringify({ kind: 'runLifecycle',
                source: { kind: 'workflow_run', runId: source.id }, condition: 'terminal' }) } });
        await setAutomationEnabled({ accountId: requester.id, automationId: allowed.id, enabled: false, io });
        await setAutomationEnabled({ accountId: requester.id, automationId: allowed.id, enabled: true, io });
        expect(await db.automationRun.findFirst({ where: { triggerId: watcher.id } })).toMatchObject({
            accountId: requester.id, state: 'queued', admittedPresetPlacement: {
                kind: 'controller', controllerMachineId: controller.id,
                controllerInstallationId: controller.installationId,
            },
        });
        await db.machinePoolMember.updateMany({ where: { poolId }, data: { enabled: false } });
        await expect(runAutomationNow({ accountId: requester.id, automationId: allowed.id, io })).rejects.toMatchObject({ code: 'pool_no_available_machine' });
        await withAuthenticatedTestApp((app) => {
            app.decorate('machineDaemonPresence', io);
            return automationRoutes(app);
        }, async app => {
            const response = await app.inject({ method: 'POST', url: `/v3/automations/${allowed.id}/run-now`,
                headers: { 'x-test-user-id': requester.id, 'idempotency-key': randomUUID() } });
            expect(response.statusCode).toBe(409);
            expect(response.json()).toEqual({ error: 'pool_no_available_machine' });
        });
    });

    it("records a paused Bot's absolute occurrence as skipped and never replays it after resume", async () => {
        const trigger = await seedOnce(true, true);
        await runAutomationScheduleWorkerPass({ now: dueAt });
        await expect(readRuns()).resolves.toMatchObject([{
            state: "skipped", errorCode: "bot_paused", causeScheduledFor: dueAt,
        }]);
        await expect(db.automationTrigger.findUniqueOrThrow({ where: { id: trigger.id } }))
            .resolves.toMatchObject({ nextRunAt: null, remainingOccurrences: 0 });
        await db.session.updateMany({ where: { accountId }, data: { botPausedAt: null } });
        await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 60_000) });
        await expect(readRuns()).resolves.toHaveLength(1);
        await expect(claimAutomationRun({ accountId, machineId: MACHINE_ID, leaseDurationMs: 30_000 }))
            .resolves.toMatchObject({ run: null });
    });

    it("records offline at the instant as missed and never runs it on reconnect", async () => {
        await seedOnce(false);
        await runAutomationScheduleWorkerPass({ now: dueAt });
        await expect(readRuns()).resolves.toMatchObject([{ state: "missed", errorCode: "machine_offline", causeScheduledFor: dueAt }]);
        await db.machine.update({ where: { id: MACHINE_ID }, data: { active: true } });
        await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 60_000) });
        await expect(readRuns()).resolves.toMatchObject([{ state: "missed", errorCode: "machine_offline" }]);
        await expect(claimAutomationRun({ accountId, machineId: MACHINE_ID, leaseDurationMs: 30_000 }))
            .resolves.toMatchObject({ run: null });
    });

    it("does not admit late after a Machine reconnects beyond the scheduled instant", async () => {
        await seedOnce(false);
        // The canonical presence owner retained an offline-to-online transition
        // while the schedule worker was unavailable; current online is too late.
        await db.machine.update({ where: { id: MACHINE_ID }, data: { active: true,
            presenceTransitions: JSON.stringify({ v: 1, revision: 2,
                offline: { revision: 1, occurredAt: dueAt.getTime() - 1_000 },
                online: { revision: 2, occurredAt: dueAt.getTime() + 1_000 } }) } });
        await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 2_000) });
        await expect(readRuns()).resolves.toMatchObject([{ state: "missed", errorCode: "machine_offline" }]);
    });

    it("marks erased on-time presence missed after a later disconnect and reconnect", async () => {
        await seedOnce();
        // The retained pair is indistinguishable from an offline-at-due target
        // that reconnected twice. Prefer visible missed over firing uncertain work.
        await db.machine.update({ where: { id: MACHINE_ID }, data: {
            presenceTransitions: JSON.stringify({ v: 1, revision: 2,
                offline: { revision: 1, occurredAt: dueAt.getTime() + 1_000 },
                online: { revision: 2, occurredAt: dueAt.getTime() + 2_000 } }) } });
        await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 3_000) });
        await expect(readRuns()).resolves.toMatchObject([{ state: "missed", errorCode: "machine_presence_at_due_unavailable" }]);
    });

    it("never fires late when multiple reconnects erase offline-at-due evidence", async () => {
        await seedOnce(false);
        for (const [active, offset] of [[false, -1_000], [true, 1_000], [false, 2_000], [true, 3_000]] as const) {
            await inTx(async tx => {
                await tx.machine.update({ where: { id: MACHINE_ID }, data: { active } });
                await retainMachinePresenceTransitionInTx(tx, {
                    machineId: MACHINE_ID, active, occurredAt: dueAt.getTime() + offset,
                    recipientAccountIds: [accountId],
                });
            });
        }
        await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 4_000) });
        await expect(readRuns()).resolves.toMatchObject([{ state: "missed", errorCode: "machine_presence_at_due_unavailable" }]);
        await expect(claimAutomationRun({ accountId, machineId: MACHINE_ID, leaseDurationMs: 30_000 }))
            .resolves.toMatchObject({ run: null });
    });

    it("retains proven on-time presence across a later disconnect without reconnect", async () => {
        await seedOnce();
        await db.machine.update({ where: { id: MACHINE_ID }, data: { active: false,
            presenceTransitions: JSON.stringify({ v: 1, revision: 2,
                online: { revision: 1, occurredAt: dueAt.getTime() - 1_000 },
                offline: { revision: 2, occurredAt: dueAt.getTime() + 1_000 } }) } });
        await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 2_000) });
        await expect(readRuns()).resolves.toMatchObject([{ state: "queued" }]);
    });

    it("freezes only on-time targets when the highest-priority assignment is offline", async () => {
        await seedOnce(false);
        const onlineId = `${MACHINE_ID}-online`;
        await db.machine.create({ data: { id: onlineId, accountId, metadata: "{}", active: true, installationId: onlineId } });
        await db.automationAssignment.updateMany({ where: { automationId }, data: { priority: 2 } });
        await db.automationAssignment.create({ data: { automationId, machineId: onlineId, priority: 1, enabled: true } });
        await runAutomationScheduleWorkerPass({ now: dueAt });
        const runs = await readRuns();
        expect(runs).toMatchObject([{ state: "queued" }]);
        await expect(db.automationRunAssignment.findMany({ where: { runId: runs[0]!.id }, select: { machineId: true } }))
            .resolves.toEqual([{ machineId: onlineId }]);
    });

    it("edits and cancels a pending absolute occurrence before it is due", async () => {
        const trigger = await seedOnce();
        const later = new Date(dueAt.getTime() + 60_000);
        await updateAutomationTrigger({ accountId, automationId, triggerId: trigger.id,
            expectedRevision: trigger.revision, trigger: { kind: "schedule", schedule: { kind: "once", scheduledAt: later.getTime() } } });
        await runAutomationScheduleWorkerPass({ now: dueAt });
        await expect(readRuns()).resolves.toHaveLength(0);
        await updateAutomationTrigger({ accountId, automationId, triggerId: trigger.id,
            expectedRevision: trigger.revision + 1, enabled: false });
        await runAutomationScheduleWorkerPass({ now: later });
        await expect(readRuns()).resolves.toHaveLength(0);
        await expect(db.automationTrigger.findUniqueOrThrow({ where: { id: trigger.id } }))
            .resolves.toMatchObject({ nextRunAt: null, remainingOccurrences: 1, enabled: false });
    });

    it("retains a refused occurrence and arms the later deadline for a ready Account", async () => {
        await seedTwoScheduleTriggers();
        const inconsistentAccountId = accountId;
        const inconsistentAutomationId = automationId;
        await db.automationTrigger.updateMany({ where: { automationId }, data: { nextRunAt: dueAt } });
        // This persisted inconsistency is refused by the real content fence,
        // not a mocked transition result.
        await db.account.update({ where: { id: accountId }, data: { encryptionMode: "e2ee" } });
        await seedTwoScheduleTriggers(false, `${MACHINE_ID}-ready`);
        const later = new Date(dueAt.getTime() + 60_000);
        await db.automationTrigger.updateMany({ where: { automationId }, data: { nextRunAt: later } });

        await expect(runAutomationScheduleWorkerPass({ now: dueAt })).resolves.toMatchObject({
            progressed: false, failed: false, nextDueAt: later,
        });
        await expect(db.automationTrigger.count({
            where: { automationId: inconsistentAutomationId, enabled: true, nextRunAt: dueAt },
        })).resolves.toBe(2);
        await expect(readRuns()).resolves.toHaveLength(0);

        await runAutomationScheduleWorkerPass({ now: later });
        await expect(db.automationRun.count({ where: { accountId: inconsistentAccountId,
            automationId: inconsistentAutomationId } })).resolves.toBe(0);
        await expect(readRuns()).resolves.toHaveLength(2);
    });

    it("rolls back one failed due transaction and continues admitting the next eligible trigger", async () => {
        await seedTwoScheduleTriggers();
        await db.automationTrigger.update({ where: { id: fastTriggerId }, data: { nextRunAt: dueAt } });
        await db.automationTrigger.update({ where: { id: slowTriggerId }, data: { nextRunAt: new Date(dueAt.getTime() + 1) } });
        let failedReads = 0;
        const release = observePrismaRequests(db, { before: request => {
            const where = (request.args as { where?: { id?: string | { in?: readonly string[] } } }).where;
            const targetsFastTrigger = where?.id === fastTriggerId
                || (typeof where?.id === "object" && where.id !== null && Array.isArray(where.id.in) && where.id.in.includes(fastTriggerId));
            if (request.model === "AutomationTrigger" && (request.action === "findFirst" || request.action === "findMany") && targetsFastTrigger) {
                failedReads += 1;
                throw new Error("Persistence boundary unavailable for this trigger");
            }
        } });
        try {
            await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 1) });
        } finally { release(); }

        expect(failedReads).toBeGreaterThan(0);
        await expect(readRuns()).resolves.toMatchObject([{ triggerId: slowTriggerId, state: "queued" }]);
        await expect(db.automationTrigger.findUniqueOrThrow({ where: { id: fastTriggerId }, select: { nextRunAt: true } }))
            .resolves.toEqual({ nextRunAt: dueAt });
    });

    it("stops before another admission and resumes the remaining valid work on the next pass", async () => {
        await seedTwoScheduleTriggers();
        await db.automationTrigger.updateMany({ where: { automationId }, data: { nextRunAt: dueAt } });
        let admitted = 0;
        const release = observePrismaRequests(db, { after: (request, result) => {
            if (request.model === "AutomationRun" && result && typeof result === "object"
                && "id" in result && "state" in result && result.state === "queued") admitted += 1;
        } });
        try {
            await runAutomationScheduleWorkerPass({ now: dueAt, shouldStop: () => admitted > 0 });
        } finally { release(); }
        await expect(readRuns()).resolves.toHaveLength(1);
        await runAutomationScheduleWorkerPass({ now: dueAt });
        await expect(readRuns()).resolves.toHaveLength(2);
    });

    it.each([128, 384])("scans each retained page only once before finding the final deadline (%i open Runs)", async (heldCount) => {
        await seedTwoScheduleTriggers();
        await db.automationTrigger.updateMany({ where: { automationId }, data: { schedulePolicyEnvelope: null } });
        const template = await db.automationTrigger.findUniqueOrThrow({ where: { id: fastTriggerId } });
        const heldIds = [fastTriggerId, ...Array.from({ length: heldCount - 1 }, () => randomUUID())];
        await db.automationTrigger.createMany({ data: heldIds.slice(1).map(id => ({ ...template, id, nextRunAt: dueAt })) });
        await db.automationTrigger.update({ where: { id: fastTriggerId }, data: { nextRunAt: dueAt } });
        const future = new Date(dueAt.getTime() + 60_000);
        await db.automationTrigger.update({ where: { id: slowTriggerId }, data: { nextRunAt: future } });
        await db.automationRun.createMany({ data: heldIds.map(triggerId => ({
            id: randomUUID(), accountId, linkedAccountId: accountId, automationId, originKind: "automation", state: "queued",
            triggerId, causeKind: "trigger", causeTriggerKind: "schedule", causeTriggerRevision: template.revision,
            causeOccurredAt: dueAt, causeScheduledFor: dueAt, dueAt, scheduledAt: dueAt,
            occurrenceKey: deriveAutomationOccurrenceKeyV1({ triggerId: AutomationTriggerIdSchema.parse(triggerId),
                evidence: { v: 1, kind: "schedule", scheduledFor: dueAt.getTime() } }),
        })) });
        let scans = 0;
        const release = observePrismaRequests(db, { before: request => {
            if (request.model === "AutomationTrigger" && request.action === "findMany") scans += 1;
        } });
        let cursor: import("./automationScheduleWorker").AutomationScheduleScanCursor | null = null;
        let result: Awaited<ReturnType<typeof runAutomationScheduleWorkerPass>>;
        try {
            do {
                result = await runAutomationScheduleWorkerPass({ now: dueAt, scanCursor: cursor });
                cursor = result.continuationCursor;
            } while (cursor !== null);
        } finally { release(); }
        expect(result!.nextDueAt).toEqual(future);
        // The due pages and their empty tail are read once. The next deadline
        // query starts after the due window and skips all retained due rows.
        expect(scans).toBe(heldCount / 128 + 2);
        await expect(readRuns()).resolves.toHaveLength(heldCount);
    });

    it.each([[0, 1], [384, 4]] as const)("reads the due window once when a due trigger fires behind %i open Runs", async (heldCount, duePasses) => {
        await seedTwoScheduleTriggers();
        const now = Date.now();
        const heldDueAt = new Date(now - 2_000);
        await db.automationTrigger.update({ where: { id: slowTriggerId }, data: { nextRunAt: new Date(now - 1_000) } });
        const template = await db.automationTrigger.findUniqueOrThrow({ where: { id: fastTriggerId } });
        const heldIds = Array.from({ length: heldCount }, () => randomUUID());
        if (heldCount > 0) {
            await db.automationTrigger.createMany({ data: heldIds.map(id => ({ ...template, id, schedulePolicyEnvelope: null, nextRunAt: heldDueAt })) });
            await db.automationRun.createMany({ data: heldIds.map(triggerId => ({
                id: randomUUID(), accountId, linkedAccountId: accountId, automationId, originKind: "automation", state: "queued",
                triggerId, causeKind: "trigger", causeTriggerKind: "schedule", causeTriggerRevision: template.revision,
                causeOccurredAt: heldDueAt, causeScheduledFor: heldDueAt, dueAt: heldDueAt, scheduledAt: heldDueAt,
                occurrenceKey: deriveAutomationOccurrenceKeyV1({ triggerId: AutomationTriggerIdSchema.parse(triggerId),
                    evidence: { v: 1, kind: "schedule", scheduledFor: heldDueAt.getTime() } }),
            })) });
        }
        let dueReads = 0;
        const release = observePrismaRequests(db, { before: request => {
            const where = (request.args as { where?: { nextRunAt?: { lte?: Date } } } | undefined)?.where;
            if (request.model === "AutomationTrigger" && request.action === "findMany" && where?.nextRunAt?.lte) dueReads += 1;
        } });
        const timers = spyScheduleWorkerTimers();
        const worker = startAutomationScheduleWorker();
        try {
            // The worker rests once it has armed the next deadline.
            await vi.waitFor(() => expect(timers.delays.some(delay => delay > 1_000)).toBe(true), { timeout: 10_000 });
            await new Promise(resolve => setTimeout(resolve, 300));
            expect(dueReads).toBe(duePasses);
        } finally { await worker.stop(); timers.restore(); release(); }
        await expect(db.automationRun.count({ where: { triggerId: slowTriggerId } })).resolves.toBe(1);
    });

    it("takes a wake that arrives while a pass is reading", async () => {
        await seedTwoScheduleTriggers();
        let dueReads = 0;
        let woken = false;
        const release = observePrismaRequests(db, { before: request => {
            const where = (request.args as { where?: { nextRunAt?: { lte?: Date; gt?: Date } } } | undefined)?.where;
            if (request.model !== "AutomationTrigger" || request.action !== "findMany") return;
            if (where?.nextRunAt?.lte) dueReads += 1;
            if (where?.nextRunAt?.gt && !woken) { woken = true; emitAutomationScheduleWake(); }
        } });
        const worker = startAutomationScheduleWorker();
        try {
            await vi.waitFor(() => expect(dueReads).toBe(2), { timeout: 5_000 });
        } finally { await worker.stop(); release(); }
    });

    it("arms a trigger again when its open Run ends", async () => {
        await seedTwoScheduleTriggers();
        await db.automationTrigger.update({ where: { id: slowTriggerId }, data: { enabled: false } });
        await db.automationTrigger.update({ where: { id: fastTriggerId },
            data: { schedulePolicyEnvelope: null, nextRunAt: new Date(Date.now() - 1_000) } });
        const timers = spyScheduleWorkerTimers();
        const worker = startAutomationScheduleWorker();
        try {
            await vi.waitFor(async () => expect(await readRuns()).toHaveLength(1), { timeout: 5_000 });
            const claim = await claimAutomationRun({ accountId, machineId: MACHINE_ID, leaseDurationMs: 30_000,
                claimRequest: { machineInstallationId: `installation-${MACHINE_ID}`, nonce: randomUUID(),
                    expiresAt: new Date(Date.now() + 300_000) } });
            expect(timers.delays.filter(delay => delay > 40_000 && delay <= 60_000)).toHaveLength(0);
            await inTx(tx => cancelWorkflowRunTx(tx, { accountId, runId: claim.run!.id,
                expectedRevision: claim.run!.revision, accountEncryptionMode: "plain" }));
            await vi.waitFor(() => expect(timers.delays.filter(delay => delay > 40_000 && delay <= 60_000)).toHaveLength(1), { timeout: 5_000 });
        } finally { await worker.stop(); timers.restore(); }
    });

    it("continues past a full retained open-Run cohort without omitting later valid work", async () => {
        await seedTwoScheduleTriggers();
        const template = await db.automationTrigger.findUniqueOrThrow({ where: { id: fastTriggerId } });
        const heldTriggerIds = [fastTriggerId, ...Array.from({ length: 127 }, () => randomUUID())];
        await db.automationTrigger.createMany({ data: heldTriggerIds.slice(1).map(id => ({ ...template, id, nextRunAt: dueAt })) });
        await db.automationTrigger.update({ where: { id: fastTriggerId }, data: { nextRunAt: dueAt } });
        await db.automationTrigger.update({ where: { id: slowTriggerId }, data: { nextRunAt: new Date(dueAt.getTime() + 1) } });
        // Retained admitted Runs exercise the real indexed open-work filter;
        // none is a new claim or needs to materialize its private recipe.
        await db.automationRun.createMany({ data: heldTriggerIds.map(triggerId => ({
            id: randomUUID(), accountId, linkedAccountId: accountId, automationId, originKind: "automation", state: "queued",
            triggerId, causeKind: "trigger", causeTriggerKind: "schedule", causeTriggerRevision: template.revision,
            causeOccurredAt: dueAt, causeScheduledFor: dueAt, dueAt, scheduledAt: dueAt,
            occurrenceKey: deriveAutomationOccurrenceKeyV1({ triggerId: AutomationTriggerIdSchema.parse(triggerId),
                evidence: { v: 1, kind: "schedule", scheduledFor: dueAt.getTime() } }),
        })) });
        await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 1), shouldStop: () => true });
        await expect(db.automationRun.count({ where: { triggerId: slowTriggerId } })).resolves.toBe(0);

        const worker = startAutomationScheduleWorker();
        try {
            await vi.waitFor(async () => {
                await expect(db.automationRun.count({ where: { triggerId: slowTriggerId } })).resolves.toBe(1);
            }, { timeout: 2_000, interval: 20 });
        } finally { await worker.stop(); }
        await expect(readRuns()).resolves.toHaveLength(heldTriggerIds.length + 1);
        let readsAfterStop = 0;
        const release = observePrismaRequests(db, { before: request => {
            if (request.model === "AutomationTrigger" && request.action.startsWith("find")) readsAfterStop += 1;
        } });
        try {
            emitAutomationScheduleWake();
            await Promise.resolve();
            expect(readsAfterStop).toBe(0);
        } finally { release(); }
    });

    it("retains admission failure recovery after later scan pages make no progress", async () => {
        await seedTwoScheduleTriggers();
        await db.automationTrigger.updateMany({ where: { automationId }, data: { schedulePolicyEnvelope: null } });
        const failedDueAt = new Date(Date.now() - 1_000);
        const template = await db.automationTrigger.findUniqueOrThrow({ where: { id: fastTriggerId } });
        const heldIds = Array.from({ length: 127 }, () => randomUUID());
        await db.automationTrigger.createMany({ data: heldIds.map(id => ({ ...template, id, nextRunAt: failedDueAt })) });
        await db.automationTrigger.update({ where: { id: fastTriggerId }, data: { nextRunAt: failedDueAt } });
        await db.automationTrigger.update({ where: { id: slowTriggerId }, data: { nextRunAt: new Date(failedDueAt.getTime() + 1) } });
        await db.automationRun.createMany({ data: [...heldIds, slowTriggerId].map(triggerId => ({
            id: randomUUID(), accountId, linkedAccountId: accountId, automationId, originKind: "automation", state: "queued",
            triggerId, causeKind: "trigger", causeTriggerKind: "schedule", causeTriggerRevision: template.revision,
            causeOccurredAt: failedDueAt, causeScheduledFor: failedDueAt, dueAt: failedDueAt, scheduledAt: failedDueAt,
            occurrenceKey: deriveAutomationOccurrenceKeyV1({ triggerId: AutomationTriggerIdSchema.parse(triggerId),
                evidence: { v: 1, kind: "schedule", scheduledFor: failedDueAt.getTime() } }),
        })) });
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        const timers = spyScheduleWorkerTimers();
        let failed = false;
        const release = observePrismaRequests(db, { before: request => {
            const where = (request.args as { where?: { id?: string | { in?: readonly string[] } } }).where;
            const targetsFastTrigger = where?.id === fastTriggerId
                || (typeof where?.id === "object" && where.id !== null && Array.isArray(where.id.in) && where.id.in.includes(fastTriggerId));
            if (!failed && request.model === "AutomationTrigger" && (request.action === "findFirst" || request.action === "findMany") && targetsFastTrigger) {
                failed = true; throw new Error("Temporary admission database failure");
            }
        } });
        const worker = startAutomationScheduleWorker();
        try {
            await vi.waitFor(() => expect(timers.delays.some((delay) => delay === 10_000)).toBe(true));
            expect(failed).toBe(true);
            await vi.advanceTimersByTimeAsync(10_000);
            await vi.waitFor(async () => expect(await db.automationRun.count({ where: { triggerId: fastTriggerId } })).toBe(1));
        } finally { await worker.stop(); release(); timers.restore(); vi.useRealTimers(); }
    });

    it("retries a failed database scan once, then leaves a healthy future schedule idle", async () => {
        await seedTwoScheduleTriggers();
        await db.automationTrigger.updateMany({ where: { automationId },
            data: { nextRunAt: new Date(Date.now() + 600_000) } });
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        const timers = spyScheduleWorkerTimers();
        let reads = 0;
        let failNextScan = true;
        const release = observePrismaRequests(db, { before: request => {
            if (request.model !== "AutomationTrigger" || !request.action.startsWith("find")) return;
            reads += 1;
            if (failNextScan) { failNextScan = false; throw new Error("Database temporarily unavailable"); }
        } });
        const worker = startAutomationScheduleWorker();
        try {
            await vi.waitFor(() => expect(timers.delays.filter((delay) => typeof delay === "number" && (delay === 10_000 || delay > 500_000))).toHaveLength(1));
            expect(reads).toBe(1);
            await vi.advanceTimersByTimeAsync(10_000);
            await vi.waitFor(() => expect(timers.delays.filter((delay) => typeof delay === "number" && (delay === 10_000 || delay > 500_000))).toHaveLength(2));
            const recoveredReads = reads;
            expect(recoveredReads).toBeGreaterThan(1);
            await vi.advanceTimersByTimeAsync(60_000);
            expect(reads).toBe(recoveredReads);
        } finally { await worker.stop(); release(); timers.restore(); vi.useRealTimers(); }
    });

    it("does no idle scans and wakes for a committed schedule change before its old deadline", async () => {
        await seedTwoScheduleTriggers();
        const futureAt = new Date(Date.now() + 600_000);
        await db.automationTrigger.updateMany({ where: { automationId }, data: { nextRunAt: futureAt } });
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        const timers = spyScheduleWorkerTimers();
        let reads = 0;
        const release = observePrismaRequests(db, { before: request => {
            if (request.model === "AutomationTrigger" && request.action.startsWith("find")) reads += 1;
        } });
        const worker = startAutomationScheduleWorker();
        try {
            await vi.waitFor(() => expect(timers.delays.some((delay) => typeof delay === "number" && (delay === 10_000 || delay > 500_000))).toBe(true));
            const startupReads = reads;
            await vi.advanceTimersByTimeAsync(60_000);
            expect(reads - startupReads).toBe(0);
            const trigger = await db.automationTrigger.findUniqueOrThrow({ where: { id: fastTriggerId } });
            const scheduledAt = Date.now() + 60_000;
            await updateAutomationTrigger({ accountId, automationId, triggerId: fastTriggerId,
                expectedRevision: trigger.revision,
                trigger: { kind: "schedule", schedule: { kind: "once", scheduledAt } } });
            await vi.waitFor(() => expect(timers.delays.some((delay) => typeof delay === "number" && delay > 1_000 && delay <= 60_000)).toBe(true));
            await vi.advanceTimersByTimeAsync(Math.max(0, scheduledAt - Date.now()));
            await vi.waitFor(async () => expect(await readRuns()).toMatchObject([{ triggerId: fastTriggerId, causeScheduledFor: new Date(scheduledAt) }]));
            await worker.stop();
            const stoppedReads = reads;
            emitAutomationScheduleWake();
            await vi.advanceTimersByTimeAsync(600_000);
            expect(reads).toBe(stoppedReads);
        } finally {
            await worker.stop(); release(); timers.restore(); vi.useRealTimers();
        }
    });

    it("admits one independent occurrence per enabled schedule trigger and never fires a disabled sibling", async () => {
        await seedTwoScheduleTriggers();

        for (const triggerId of [fastTriggerId, slowTriggerId, disabledTriggerId]) {
            await db.automationTrigger.update({
                where: { id: triggerId },
                data: { nextRunAt: dueAt },
            });
        }

        const firstPass = await runAutomationScheduleWorkerPass({ now: dueAt });
        expect(firstPass.progressed).toBe(true);

        const runs = await readRuns();
        expect(runs).toHaveLength(2);
        const runByTriggerId = new Map(runs.map((run) => [run.triggerId, run]));
        expect([...runByTriggerId.keys()].sort()).toEqual([fastTriggerId, slowTriggerId].sort());
        expect(runByTriggerId.has(disabledTriggerId)).toBe(false);

        for (const [triggerId, run] of runByTriggerId) {
            if (triggerId === null) throw new Error("Schedule Run must retain its trigger identity");
            const trigger = await db.automationTrigger.findUniqueOrThrow({
                where: { id: triggerId },
                select: { revision: true },
            });
            expect(run).toMatchObject({
                state: "queued",
                causeKind: "trigger",
                causeTriggerKind: "schedule",
                causeTriggerRevision: trigger.revision,
            });
            expect(run.occurrenceKey).toEqual(expect.any(String));
        }
        expect(new Set(runs.map((run) => run.occurrenceKey)).size).toBe(2);

        // An immediate replay pass of the same due moment admits nothing new:
        // each occurrence is owned by its own trigger.
        const replayPass = await runAutomationScheduleWorkerPass({ now: dueAt });
        expect(replayPass.progressed).toBe(false);
        await expect(readRuns()).resolves.toHaveLength(2);
    });

    it("coalesces scoped schedule firings behind an active Run and releases only the latest pending occurrence", async () => {
        await seedTwoScheduleTriggers(true);
        await db.automationTrigger.update({ where: { id: fastTriggerId }, data: { nextRunAt: dueAt } });
        await db.automationTrigger.update({ where: { id: slowTriggerId }, data: { nextRunAt: new Date(dueAt.getTime() + 240_000) } });
        await runAutomationScheduleWorkerPass({ now: dueAt });
        const active = await claimAutomationRun({ accountId, machineId: MACHINE_ID, leaseDurationMs: 30_000,
            claimRequest: { machineInstallationId: `installation-${MACHINE_ID}`, nonce: randomUUID(),
                expiresAt: new Date(Date.now() + 300_000) } });
        expect(active.run).not.toBeNull();
        const secondDue = new Date(dueAt.getTime() + 60_000);
        const newestDue = new Date(dueAt.getTime() + 120_000);
        await runAutomationScheduleWorkerPass({ now: secondDue });
        await runAutomationScheduleWorkerPass({ now: newestDue });
        const runs = await readRuns();
        expect(runs).toHaveLength(3);
        expect(runs.find(run => run.id === active.run!.id)).toMatchObject({ state: "claimed", causeScheduledFor: dueAt });
        expect(runs.find(run => run.causeScheduledFor?.getTime() === secondDue.getTime()))
            .toMatchObject({ state: "skipped", errorCode: "superseded_by_newer_occurrence" });
        const newest = runs.find(run => run.causeScheduledFor?.getTime() === newestDue.getTime());
        expect(newest).toMatchObject({ state: "queued" });
        await expect(db.automationTrigger.findUniqueOrThrow({ where: { id: fastTriggerId }, select: { nextRunAt: true } }))
            .resolves.toEqual({ nextRunAt: new Date(newestDue.getTime() + 60_000) });
        const claim = () => claimAutomationRun({ accountId, machineId: MACHINE_ID, leaseDurationMs: 30_000,
            claimRequest: { machineInstallationId: `installation-${MACHINE_ID}`, nonce: randomUUID(),
                expiresAt: new Date(Date.now() + 300_000) } });
        expect((await claim()).run).toBeNull();
        await inTx(tx => cancelWorkflowRunTx(tx, { accountId, runId: active.run!.id,
            expectedRevision: active.run!.revision, accountEncryptionMode: "plain" }));
        expect((await claim()).run?.id).toBe(newest!.id);
    });

    it("starts each later time while earlier Runs are interrupted, and still waits for one that works or waits for an answer", async () => {
        await seedTwoScheduleTriggers();
        await db.automationTrigger.update({ where: { id: slowTriggerId }, data: { enabled: false } });
        await db.automationTrigger.update({ where: { id: fastTriggerId }, data: { nextRunAt: dueAt } });
        const at = (minutes: number) => new Date(dueAt.getTime() + minutes * 60_000);
        const runAt = async (minutes: number) => {
            await runAutomationScheduleWorkerPass({ now: at(minutes) });
            return await db.automationRun.findFirstOrThrow({ where: { triggerId: fastTriggerId, causeScheduledFor: at(minutes) } });
        };
        const setState = (id: string, state: "interrupted" | "running" | "waiting_for_review") => db.automationRun.update({ where: { id }, data: { state } });
        const first = await runAt(0);
        await setState(first.id, "interrupted");
        const second = await runAt(1);
        expect(second.state).toBe("queued");
        await setState(second.id, "interrupted");
        const third = await runAt(2);
        expect(third.state).toBe("queued");
        for (const [index, state] of (["running", "waiting_for_review"] as const).entries()) {
            await setState(third.id, state);
            expect(await runAt(3 + index)).toMatchObject({ state: "skipped", errorCode: "overlap_coalesced" });
        }
        expect(await db.automationRun.count({ where: { triggerId: fastTriggerId, state: "interrupted" } })).toBe(2);
    });

    it("goes on with a schedule from before overlap choices whose Run was already interrupted", async () => {
        await seedTwoScheduleTriggers();
        await db.automationTrigger.update({ where: { id: slowTriggerId }, data: { enabled: false } });
        await db.automationTrigger.update({ where: { id: fastTriggerId }, data: { nextRunAt: dueAt, schedulePolicyEnvelope: null } });
        await runAutomationScheduleWorkerPass({ now: dueAt });
        await db.automationRun.updateMany({ where: { triggerId: fastTriggerId }, data: { state: "interrupted" } });
        const later = new Date(dueAt.getTime() + 60_000);
        await runAutomationScheduleWorkerPass({ now: later });
        const { nextRunAt } = await db.automationTrigger.findUniqueOrThrow({ where: { id: fastTriggerId } });
        expect(nextRunAt!.getTime()).toBeGreaterThan(dueAt.getTime());
        await runAutomationScheduleWorkerPass({ now: nextRunAt! });
        expect((await readRuns()).map(run => run.state).sort()).toEqual(["interrupted", "queued"]);
    });

    it("lets the next occurrence of a Session's schedule begin once the one before it is interrupted", async () => {
        await seedTwoScheduleTriggers(true);
        await db.automationTrigger.update({ where: { id: slowTriggerId }, data: { enabled: false } });
        await db.automationTrigger.update({ where: { id: fastTriggerId }, data: { nextRunAt: dueAt } });
        const claim = () => claimAutomationRun({ accountId, machineId: MACHINE_ID, leaseDurationMs: 30_000,
            claimRequest: { machineInstallationId: `installation-${MACHINE_ID}`, nonce: randomUUID(),
                expiresAt: new Date(Date.now() + 300_000) } });
        await runAutomationScheduleWorkerPass({ now: dueAt });
        const first = (await claim()).run!;
        await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 60_000) });
        expect((await claim()).run).toBeNull();
        await db.automationRun.update({ where: { id: first.id }, data: { state: "interrupted" } });
        expect((await claim()).run).toMatchObject({ causeScheduledFor: new Date(dueAt.getTime() + 60_000) });
    });

    it("keeps open-Run suppression scoped to one trigger so a terminal sibling fires again", async () => {
        await seedTwoScheduleTriggers();
        await db.automationTrigger.updateMany({ where: { automationId }, data: { schedulePolicyEnvelope: null } });
        await db.automationTrigger.update({
            where: { id: fastTriggerId },
            data: { nextRunAt: dueAt },
        });
        await db.automationTrigger.update({
            where: { id: slowTriggerId },
            data: { nextRunAt: dueAt },
        });
        await runAutomationScheduleWorkerPass({ now: dueAt });
        const firstRuns = await readRuns();
        expect(firstRuns).toHaveLength(2);

        // Terminal-settle whichever trigger's Run the canonical claim owner
        // admits first (same-due admission order follows Run identity); the
        // sibling trigger's Run stays open.
        const claim = await claimAutomationRun({
            accountId,
            machineId: MACHINE_ID,
            leaseDurationMs: 30_000,
            claimRequest: {
                machineInstallationId: `installation-${MACHINE_ID}`,
                nonce: `schedule-firing-${randomUUID()}`,
                expiresAt: new Date(Date.now() + 300_000),
            },
        });
        expect(claim.run).not.toBeNull();
        expect(claim.accountCurrentness).not.toBeNull();
        const settledTriggerId = claim.run!.triggerId!;
        const otherTriggerId = settledTriggerId === fastTriggerId ? slowTriggerId : fastTriggerId;
        const otherRun = firstRuns.find((run) => run.triggerId === otherTriggerId)!;
        expect(otherRun.state).toBe("queued");

        // Before root admission the canonical Workflow cancellation owner
        // terminal-settles custody and applies the Automation terminal effects.
        const cancelled = await inTx((tx) => cancelWorkflowRunTx(tx, {
            accountId,
            runId: claim.run!.id,
            expectedRevision: claim.run!.revision,
            accountEncryptionMode: "plain",
        }));
        expect(cancelled.row).toMatchObject({ id: claim.run!.id, state: "cancelled" });


        // At the next joint due moment the terminal trigger admits its own
        // second occurrence while the open sibling stays suppressed.
        const secondDue = new Date(dueAt.getTime() + 120_000);
        await db.automationTrigger.update({
            where: { id: fastTriggerId },
            data: { nextRunAt: secondDue },
        });
        await db.automationTrigger.update({
            where: { id: slowTriggerId },
            data: { nextRunAt: secondDue },
        });
        const secondPass = await runAutomationScheduleWorkerPass({ now: secondDue });

        const allRuns = await readRuns();
        expect(secondPass.progressed).toBe(true);
        expect(allRuns).toHaveLength(3);
        const settledTriggerRuns = allRuns.filter((run) => run.triggerId === settledTriggerId);
        const otherTriggerRuns = allRuns.filter((run) => run.triggerId === otherTriggerId);
        expect(settledTriggerRuns).toHaveLength(2);
        expect(settledTriggerRuns.map((run) => run.state).sort()).toEqual(["cancelled", "queued"]);
        expect(otherTriggerRuns).toEqual([otherRun]);
        expect(otherRun.state).toBe("queued");
        expect(new Set(settledTriggerRuns.map((run) => run.occurrenceKey)).size).toBe(2);
        expect(new Set(allRuns.map((run) => run.occurrenceKey)).size).toBe(3);

    });

    it("combines same-Account due schedule triggers into one admission transaction while keeping distinct Accounts isolated", async () => {
        const accountA = await db.account.create({
            data: { id: `account-a-${randomUUID()}`, encryptionMode: "plain" },
            select: { id: true },
        });
        const accountB = await db.account.create({
            data: { id: `account-b-${randomUUID()}`, encryptionMode: "plain" },
            select: { id: true },
        });
        const machineA = `machine-a-${randomUUID()}`;
        const machineB = `machine-b-${randomUUID()}`;
        await db.machine.createMany({
            data: [
                { id: machineA, accountId: accountA.id, metadata: "{}", installationId: `inst-${machineA}` },
                { id: machineB, accountId: accountB.id, metadata: "{}", installationId: `inst-${machineB}` },
            ],
        });

        const a1T1 = AutomationTriggerIdSchema.parse(randomUUID());
        const a1T2 = AutomationTriggerIdSchema.parse(randomUUID());
        const a2T1 = AutomationTriggerIdSchema.parse(randomUUID());
        const a2Once = AutomationTriggerIdSchema.parse(randomUUID());
        const b1T1 = AutomationTriggerIdSchema.parse(randomUUID());
        const b1T2 = AutomationTriggerIdSchema.parse(randomUUID());

        const autoA1 = await createAutomation({
            accountId: accountA.id,
            input: {
                automationId: randomUUID(),
                name: "Account A Rule 1",
                enabled: true,
                executionRecipe: executionRecipe(),
                assignments: [{ machineId: machineA, enabled: true, priority: 1 }],
                triggers: [
                    { triggerId: a1T1, trigger: intervalTrigger(60_000) },
                    { triggerId: a1T2, trigger: intervalTrigger(120_000) },
                ],
            },
        });
        const autoA2 = await createAutomation({
            accountId: accountA.id,
            input: {
                automationId: randomUUID(),
                name: "Account A Rule 2",
                enabled: true,
                executionRecipe: executionRecipe(),
                assignments: [{ machineId: machineA, enabled: true, priority: 1 }],
                triggers: [
                    { triggerId: a2T1, trigger: intervalTrigger(90_000) },
                    { triggerId: a2Once, trigger: { kind: "schedule", enabled: true, schedule: { kind: "once", scheduledAt: dueAt.getTime() + 1_500 } } },
                ],
            },
        });
        const autoB1 = await createAutomation({
            accountId: accountB.id,
            input: {
                automationId: randomUUID(),
                name: "Account B Rule 1",
                enabled: true,
                executionRecipe: executionRecipe(),
                assignments: [{ machineId: machineB, enabled: true, priority: 1 }],
                triggers: [
                    { triggerId: b1T1, trigger: intervalTrigger(60_000) },
                    { triggerId: b1T2, trigger: intervalTrigger(120_000) },
                ],
            },
        });

        const dueA1T1 = dueAt;
        const dueA1T2 = new Date(dueAt.getTime() + 1_000);
        const dueA2T1 = new Date(dueAt.getTime() + 500);
        const dueA2Once = new Date(dueAt.getTime() + 1_500);
        const dueB1T1 = new Date(dueAt.getTime() + 250);
        const dueB1T2 = new Date(dueAt.getTime() + 1_250);
        await db.automationTrigger.update({ where: { id: a1T1 }, data: { nextRunAt: dueA1T1 } });
        await db.automationTrigger.update({ where: { id: a1T2 }, data: { nextRunAt: dueA1T2 } });
        await db.automationTrigger.update({ where: { id: a2T1 }, data: { nextRunAt: dueA2T1 } });
        await db.automationTrigger.update({ where: { id: a2Once }, data: { nextRunAt: dueA2Once } });
        await db.automationTrigger.update({ where: { id: b1T1 }, data: { nextRunAt: dueB1T1 } });
        await db.automationTrigger.update({ where: { id: b1T2 }, data: { nextRunAt: dueB1T2 } });

        const accountByTriggerId = new Map<string, string>([
            [a1T1, accountA.id],
            [a1T2, accountA.id],
            [a2T1, accountA.id],
            [a2Once, accountA.id],
            [b1T1, accountB.id],
            [b1T2, accountB.id],
        ]);
        const txIdsAll = new Set<string>();
        const txIdsByAccount = new Map<string, Set<string>>();
        const release = observePrismaRequests(db, {
            before: (request) => {
                if (!request.transactionId) return;
                txIdsAll.add(request.transactionId);
            },
            after: (request, result) => {
                if (!request.transactionId) return;
                if (request.model === "AutomationRun" && result && typeof result === "object" && "triggerId" in result) {
                    const triggerId = (result as { triggerId?: string | null }).triggerId;
                    const runAccountId = triggerId ? accountByTriggerId.get(triggerId) : undefined;
                    if (runAccountId) {
                        const set = txIdsByAccount.get(runAccountId) ?? new Set<string>();
                        set.add(request.transactionId);
                        txIdsByAccount.set(runAccountId, set);
                    }
                }
            },
        });
        let passResult: Awaited<ReturnType<typeof runAutomationScheduleWorkerPass>>;
        try {
            passResult = await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 2_000) });
        } finally {
            release();
        }

        expect(passResult.progressed).toBe(true);
        expect(passResult.failed).toBe(false);
        // Exactly 2 admission transactions: 1 for Account A (4 triggers across 2 automations) + 1 for Account B (2 triggers).
        expect(txIdsAll.size).toBe(2);
        const txIdsA = txIdsByAccount.get(accountA.id) ?? new Set<string>();
        const txIdsB = txIdsByAccount.get(accountB.id) ?? new Set<string>();
        expect(txIdsA.size).toBe(1);
        expect(txIdsB.size).toBe(1);
        expect([...txIdsA][0]).not.toBe([...txIdsB][0]);

        const runs = await db.automationRun.findMany({
            where: { automationId: { in: [autoA1.id, autoA2.id, autoB1.id] } },
            select: {
                accountId: true,
                automationId: true,
                triggerId: true,
                state: true,
                causeScheduledFor: true,
                occurrenceKey: true,
            },
        });
        expect(runs).toHaveLength(6);
        const byTrigger = new Map(runs.map((run) => [run.triggerId, run]));
        const expectedSchedules: Array<readonly [typeof a1T1, string, Date]> = [
            [a1T1, accountA.id, dueA1T1],
            [a1T2, accountA.id, dueA1T2],
            [a2T1, accountA.id, dueA2T1],
            [a2Once, accountA.id, dueA2Once],
            [b1T1, accountB.id, dueB1T1],
            [b1T2, accountB.id, dueB1T2],
        ];
        for (const [triggerId, expectedAccountId, expectedDue] of expectedSchedules) {
            const run = byTrigger.get(triggerId);
            expect(run).toMatchObject({
                accountId: expectedAccountId,
                state: "queued",
                causeScheduledFor: expectedDue,
                occurrenceKey: deriveAutomationOccurrenceKeyV1({
                    triggerId,
                    evidence: { v: 1, kind: "schedule", scheduledFor: expectedDue.getTime() },
                }),
            });
        }
        await expect(db.automationTrigger.findUniqueOrThrow({ where: { id: a2Once }, select: { nextRunAt: true, remainingOccurrences: true } }))
            .resolves.toEqual({ nextRunAt: null, remainingOccurrences: 0 });
    });

    it("fails closed on a revoked or ineligible candidate in a same-Account batch without blocking valid siblings", async () => {
        const account = await db.account.create({
            data: { id: `account-revoked-sibling-${randomUUID()}`, encryptionMode: "plain" },
            select: { id: true },
        });
        const validMachineId = `machine-valid-${randomUUID()}`;
        const revokedMachineId = `machine-revoked-${randomUUID()}`;
        await db.machine.createMany({
            data: [
                { id: validMachineId, accountId: account.id, metadata: "{}", installationId: `inst-${validMachineId}` },
                { id: revokedMachineId, accountId: account.id, metadata: "{}", installationId: `inst-${revokedMachineId}` },
            ],
        });

        const validTrigger1 = AutomationTriggerIdSchema.parse(randomUUID());
        const revokedTrigger = AutomationTriggerIdSchema.parse(randomUUID());
        const validTrigger2 = AutomationTriggerIdSchema.parse(randomUUID());

        const autoValid1 = await createAutomation({
            accountId: account.id,
            input: {
                automationId: randomUUID(),
                name: "Valid sibling 1",
                enabled: true,
                executionRecipe: executionRecipe(),
                assignments: [{ machineId: validMachineId, enabled: true, priority: 1 }],
                triggers: [{ triggerId: validTrigger1, trigger: intervalTrigger(60_000) }],
            },
        });
        const autoRevoked = await createAutomation({
            accountId: account.id,
            input: {
                automationId: randomUUID(),
                name: "Revoked target sibling",
                enabled: true,
                executionRecipe: executionRecipe(),
                assignments: [{ machineId: revokedMachineId, enabled: true, priority: 1 }],
                triggers: [{ triggerId: revokedTrigger, trigger: intervalTrigger(60_000) }],
            },
        });
        const autoValid2 = await createAutomation({
            accountId: account.id,
            input: {
                automationId: randomUUID(),
                name: "Valid sibling 2",
                enabled: true,
                executionRecipe: executionRecipe(),
                assignments: [{ machineId: validMachineId, enabled: true, priority: 1 }],
                triggers: [{ triggerId: validTrigger2, trigger: intervalTrigger(120_000) }],
            },
        });

        // Revoke the second automation's sole machine target before due admission.
        await db.machine.update({
            where: { id: revokedMachineId },
            data: { revokedAt: new Date(dueAt.getTime() - 1_000) },
        });
        await db.automationTrigger.update({ where: { id: validTrigger1 }, data: { nextRunAt: dueAt } });
        await db.automationTrigger.update({ where: { id: revokedTrigger }, data: { nextRunAt: new Date(dueAt.getTime() + 500) } });
        await db.automationTrigger.update({ where: { id: validTrigger2 }, data: { nextRunAt: new Date(dueAt.getTime() + 1_000) } });

        const txIds = new Set<string>();
        const release = observePrismaRequests(db, {
            before: (request) => {
                if (request.transactionId) txIds.add(request.transactionId);
            },
        });
        let passResult: Awaited<ReturnType<typeof runAutomationScheduleWorkerPass>>;
        try {
            passResult = await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 1_000) });
        } finally {
            release();
        }

        expect(passResult.progressed).toBe(true);
        expect(passResult.failed).toBe(false);
        expect(txIds.size).toBe(1);

        const runs = await db.automationRun.findMany({
            where: { automationId: { in: [autoValid1.id, autoRevoked.id, autoValid2.id] } },
            select: { triggerId: true, state: true, causeScheduledFor: true },
            orderBy: [{ causeScheduledFor: "asc" }],
        });
        expect(runs).toEqual([
            { triggerId: validTrigger1, state: "queued", causeScheduledFor: dueAt },
            { triggerId: validTrigger2, state: "queued", causeScheduledFor: new Date(dueAt.getTime() + 1_000) },
        ]);
    });

    it("fails closed on an Account whose encryption transition fence is not ready without blocking another Account", async () => {
        const fencedAccount = await db.account.create({
            data: { id: `account-fenced-${randomUUID()}`, encryptionMode: "plain" },
            select: { id: true },
        });
        const readyAccount = await db.account.create({
            data: { id: `account-ready-${randomUUID()}`, encryptionMode: "plain" },
            select: { id: true },
        });
        const fencedMachine = `machine-fenced-${randomUUID()}`;
        const readyMachine = `machine-ready-${randomUUID()}`;
        await db.machine.createMany({
            data: [
                { id: fencedMachine, accountId: fencedAccount.id, metadata: "{}", installationId: `inst-${fencedMachine}` },
                { id: readyMachine, accountId: readyAccount.id, metadata: "{}", installationId: `inst-${readyMachine}` },
            ],
        });

        const fencedTrigger1 = AutomationTriggerIdSchema.parse(randomUUID());
        const fencedTrigger2 = AutomationTriggerIdSchema.parse(randomUUID());
        const readyTrigger1 = AutomationTriggerIdSchema.parse(randomUUID());
        const readyTrigger2 = AutomationTriggerIdSchema.parse(randomUUID());

        const autoFenced = await createAutomation({
            accountId: fencedAccount.id,
            input: {
                automationId: randomUUID(),
                name: "Fenced Account Rule",
                enabled: true,
                executionRecipe: executionRecipe(),
                assignments: [{ machineId: fencedMachine, enabled: true, priority: 1 }],
                triggers: [
                    { triggerId: fencedTrigger1, trigger: intervalTrigger(60_000) },
                    { triggerId: fencedTrigger2, trigger: intervalTrigger(120_000) },
                ],
            },
        });
        const autoReady = await createAutomation({
            accountId: readyAccount.id,
            input: {
                automationId: randomUUID(),
                name: "Ready Account Rule",
                enabled: true,
                executionRecipe: executionRecipe(),
                assignments: [{ machineId: readyMachine, enabled: true, priority: 1 }],
                triggers: [
                    { triggerId: readyTrigger1, trigger: intervalTrigger(60_000) },
                    { triggerId: readyTrigger2, trigger: intervalTrigger(120_000) },
                ],
            },
        });

        // Put fencedAccount into an inconsistent encryption state (e2ee mode without contentPublicKey).
        await db.account.update({
            where: { id: fencedAccount.id },
            data: { encryptionMode: "e2ee", contentPublicKey: null, contentPublicKeySig: null },
        });
        await db.automationTrigger.update({ where: { id: fencedTrigger1 }, data: { nextRunAt: dueAt } });
        await db.automationTrigger.update({ where: { id: fencedTrigger2 }, data: { nextRunAt: new Date(dueAt.getTime() + 250) } });
        await db.automationTrigger.update({ where: { id: readyTrigger1 }, data: { nextRunAt: dueAt } });
        await db.automationTrigger.update({ where: { id: readyTrigger2 }, data: { nextRunAt: new Date(dueAt.getTime() + 500) } });

        const txIds = new Set<string>();
        const release = observePrismaRequests(db, {
            before: (request) => {
                if (request.transactionId) txIds.add(request.transactionId);
            },
        });
        let passResult: Awaited<ReturnType<typeof runAutomationScheduleWorkerPass>>;
        try {
            passResult = await runAutomationScheduleWorkerPass({ now: new Date(dueAt.getTime() + 500) });
        } finally {
            release();
        }
        expect(passResult.progressed).toBe(true);
        expect(passResult.failed).toBe(false);
        expect(txIds.size).toBe(2);

        await expect(db.automationRun.count({ where: { automationId: autoFenced.id } })).resolves.toBe(0);
        const readyRuns = await db.automationRun.findMany({
            where: { automationId: autoReady.id },
            select: { triggerId: true, state: true },
        });
        expect(readyRuns).toHaveLength(2);
        expect(readyRuns.map((run) => run.triggerId).sort()).toEqual([readyTrigger1, readyTrigger2].sort());
    });
});
