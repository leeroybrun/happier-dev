import { randomUUID } from 'node:crypto';
import tweetnacl from 'tweetnacl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serializeAutomationStoredWorkflowDefinitionRecipeV2 } from '@happier-dev/protocol/automations/automationWorkflowRecipeV2';
import {
    HOSTED_SANDBOX_DELETE_AFTER_MS,
} from '@happier-dev/protocol/machines/managed/managedMachineV1';

import { observeSqliteRequests } from '@/testkit/observeSqliteRequests';
import { encodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import { machinesRoutes } from '@/app/api/routes/machines/machinesRoutes';
import { createAuthenticatedTestApp } from '@/app/api/testkit/sqliteFastify';
import { admitAutomationRunTx } from '@/app/automations/automationRunAdmissionService';
import { emitHostedPresetWake } from '@/app/automations/automationScheduleWake';
import { findAndClaimStoppedHostedPresetMachineInTx } from '@/app/machines/managed/hostedPresetController';
import { projectManagedMachine } from '@/app/machines/managed/managedMachineProjection';
import { resolveLimitTable } from '@/app/plans/accountLimits';
import { readAccountPlanEntitlementInTx, readAccountPlanLapseStateInTx } from '@/app/plans/accountPlanEntitlement';
import { reopenHomeComputerInTx } from '@/app/sandboxes/homeComputeProviders';
import { recordSandboxCreditEntryInTx } from '@/app/sandboxes/sandboxLedger';
import { enqueuePendingMessage } from '@/app/session/pending/pendingMessageService';
import { createPresentUserSessionAccessAuthentication } from '@/app/session/access/sessionAccessAuthentication.testkit';
import { createSessionMachineAccessKeyInTx } from '@/app/accessKeys/sessionMachineAccessKeyMutations';
import { db } from '@/storage/db';
import { inTx } from '@/storage/inTx';
import { restoreEnv, snapshotEnv } from '@/testkit/env';
import { createLightSqliteHarness, type LightSqliteHarness } from '@/testkit/lightSqliteHarness';
import { createE2bWeb, homeGuestCliEnv } from './hostedE2bWeb.testkit';
import { startHostedPresetWorker } from './hostedPresetWorker';

const homeId = `srv_${'d'.repeat(32)}`;
const homeProvider = { id: 'main', provider: { pluginId: 'happier.machine.e2b', localId: 'e2b' }, state: 'active' };
const initialEnv = snapshotEnv();
let harness: LightSqliteHarness | undefined;

beforeEach(async () => {
    harness = await createLightSqliteHarness({
        tempDirPrefix: 'hosted-preset-lifecycle-',
        initAuth: true,
        initEncrypt: true,
        env: {
            HAPPIER_SERVER_IDENTITY_ID: homeId,
            ...homeGuestCliEnv(),
            HAPPIER_CANONICAL_SERVER_URL: 'https://home.example.test',
            HAPPIER_PUBLIC_SERVER_URL: 'https://home.example.test',
            HAPPIER_COMPUTE_PROVIDERS: JSON.stringify([homeProvider]),
            HAPPIER_COMPUTE_PROVIDER_KEYS: JSON.stringify({ main: 'key' }),
            // Every hour in these tests is a recorded one.
            HAPPIER_COMPUTE_ACCESS: JSON.stringify({ who: 'nobody' }),
        },
    });
}, 120_000);

afterEach(async () => {
    try {
        await harness?.close();
    } finally {
        restoreEnv(initialEnv);
    }
});

async function createHomePreset(input: Readonly<{
    accountId: string;
    presetId: string;
    effect?: 'stop' | 'delete';
}>) {
    const app = createAuthenticatedTestApp();
    machinesRoutes(app);
    await app.ready();
    try {
        const saved = await app.inject({
            method: 'POST',
            url: '/v1/machines/presets/create',
            headers: { 'x-test-user-id': input.accountId },
            payload: {
                homeId,
                id: input.presetId,
                owner: { kind: 'account', accountId: input.accountId },
                contentEncryptionMode: 'plain',
                retention: { kind: 'unused', afterMs: 60_000, effect: input.effect ?? 'stop' },
                wakeOnAcceptedMessage: true,
                content: {
                    t: 'plain',
                    v: {
                        v: 1,
                        name: 'Cloud computer',
                        funding: { kind: 'home', size: 'small' },
                    },
                },
                recipients: [],
            },
        });
        expect(saved.statusCode, saved.body).toBe(200);
    } finally {
        await app.close();
    }
}

async function admitRunForPreset(accountId: string, presetId: string) {
    const recipe = serializeAutomationStoredWorkflowDefinitionRecipeV2({
        v: 2,
        templateVersion: 1,
        triggerEvidence: null,
        workflow: {
            t: 'plain',
            v: {
                workspace: { directory: '/repo' },
                executionTarget: { kind: 'session' },
                inlineDefinition: {
                    version: 1,
                    blocks: [{
                        kind: 'action',
                        id: 'notice',
                        actionId: 'notifications.notify_me',
                        input: { message: { kind: 'literal', value: 'Run' } },
                    }],
                },
            },
        },
        presetTarget: { homeId, presetId },
    });
    if (recipe.kind !== 'available') throw new Error('Recipe serialization failed');
    const automation = await db.automation.create({
        data: {
            accountId,
            name: 'Credits Lifecycle Run',
            enabled: true,
            templateVersion: 1,
            templateCiphertext: recipe.serialized,
        },
    });
    const now = new Date();
    const admitted = await inTx(tx => admitAutomationRunTx({
        tx,
        accountId,
        automationId: automation.id,
        cause: { kind: 'manual', invokedAt: now.getTime() },
        manualIdempotencyKey: randomUUID(),
        triggerEvidenceEnvelope: null,
        now,
    }));
    expect(admitted.kind).toBe('admitted');
    if (admitted.kind !== 'admitted') throw new Error('Expected admitted run');
    return { automation, run: admitted.run };
}

describe('hostedPresetWorker Decision 1D funded Cloud sandbox lifecycle', () => {
    it('reuses a stopped funded Machine via billed lease re-wake, resets deleteAt, and refuses unbilled reuse', async () => {
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        // Ten minutes of a small computer, and nothing after that.
        await inTx(tx => recordSandboxCreditEntryInTx(tx, {
            key: `grant-1:${account.id}`,
            accountId: account.id,
            kind: 'included',
            credits: 84,
        }));

        const presetId = randomUUID();
        await createHomePreset({ accountId: account.id, presetId, effect: 'stop' });
        const { run: firstRun } = await admitRunForPreset(account.id, presetId);

        let clockMs = Date.now();
        const provisionSpy = vi.fn(async ({ managed }: { managed: { id: string } }) => ({
            nativeResource: { sandboxId: `sbx-${managed.id}` },
            installationPublicKey: tweetnacl.sign.keyPair().publicKey,
        }));
        const wakeStoppedSpy = vi.fn(async () => undefined);
        const stopSpy = vi.fn(async () => undefined);
        const onError = vi.fn();

        const worker = startHostedPresetWorker({
            redisEnabled: false,
            now: () => new Date(clockMs),
            provisionSandbox: provisionSpy,
            wakeStoppedMachine: wakeStoppedSpy,
            stopHostedMachine: stopSpy,
            onError,
        });

        try {
            await worker.settled();
            expect(provisionSpy).toHaveBeenCalledTimes(1);
            const managed = await db.managedMachine.findFirstOrThrow({ where: { presetId } });

            // Stop after 10 minutes -> debits all 84 credits.
            clockMs += 10 * 60_000;
            const idleSince = new Date(Date.now() - 120_000);
            await db.managedMachine.update({ where: { id: managed.id }, data: { createdAt: idleSince } });
            await db.machine.update({
                where: { id: managed.enrolledMachineId! },
                data: { active: true, lastActiveAt: new Date(), managedActivityKind: 'idle', managedActivityIdleSince: idleSince },
            });
            await db.automationRun.update({ where: { id: firstRun.id }, data: { state: 'succeeded', finishedAt: new Date() } });
            worker.wake();
            await worker.settled();
            expect(stopSpy).toHaveBeenCalledTimes(1);

            // Insufficient credits must refuse reuse cleanly (never wake unbilled).
            const { run: deniedRun } = await admitRunForPreset(account.id, presetId);
            worker.wake();
            await worker.settled();
            expect(wakeStoppedSpy).not.toHaveBeenCalled();
            expect(provisionSpy).toHaveBeenCalledTimes(1);
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: deniedRun.id } }))
                .toMatchObject({ state: 'failed', errorCode: 'insufficient_credits' });

            // Top up credits -> reuse the SAME Stopped Machine with a billed lease and reset deleteAt.
            await inTx(tx => recordSandboxCreditEntryInTx(tx, {
                key: `grant-2:${account.id}`,
                accountId: account.id,
                kind: 'purchased',
                credits: 2_000,
                createdAt: new Date(clockMs),
            }));
            const { run: resumeStoppedRun } = await admitRunForPreset(account.id, presetId);
            worker.wake();
            await worker.settled();

            expect(wakeStoppedSpy).toHaveBeenCalledTimes(1);
            expect(provisionSpy).toHaveBeenCalledTimes(1);
            const resumedStopped = await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } });
            expect(resumedStopped.admittedActionRequestId).toBe(resumeStoppedRun.id);
            expect(projectManagedMachine(resumedStopped).hostedLifecycle).toEqual({
                state: 'running',
                deleteAt: null,
            });
            expect(await db.hostedSandboxLease.findUniqueOrThrow({ where: { managedMachineId: managed.id } }))
                .toMatchObject({ status: 'running' });
        } finally {
            await worker.stop();
        }
    });

    it('fails the accepted message when the funded Start cannot finish', async () => {
        process.env.HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY = 'optional';
        let clockMs = Date.now();
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        await inTx(tx => recordSandboxCreditEntryInTx(tx, {
            key: `grant:${account.id}`, accountId: account.id, kind: 'purchased', credits: 5_000,
        }));
        const presetId = randomUUID();
        await createHomePreset({ accountId: account.id, presetId });
        const { run } = await admitRunForPreset(account.id, presetId);
        const onError = vi.fn();
        const web = createE2bWeb(homeId);
        let refuseConnect = false;
        const connect = vi.fn(() => { throw new TypeError('provider connection lost'); });
        const worker = startHostedPresetWorker({
            redisEnabled: false,
            now: () => new Date(clockMs),
            fetch: async (url, init) => {
                if (refuseConnect && String(url).endsWith('/connect')) connect();
                return await web.request(url, init);
            },
            onError,
        });
        try {
            await vi.waitFor(async () => {
                expect((await db.automationRun.findUniqueOrThrow({ where: { id: run.id }, include: { assignments: true } })).assignments)
                    .toHaveLength(1);
            }, { timeout: 20_000 });
            await worker.settled();
            const managed = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
            const machineId = managed.enrolledMachineId!;
            await db.automationRun.update({ where: { id: run.id }, data: { state: 'succeeded', finishedAt: new Date() } });
            clockMs += 10 * 60_000;
            await db.managedMachine.update({ where: { id: managed.id }, data: { desired: 'stop', desiredWhen: 'now', intentRevision: { increment: 1 } } });
            worker.wake({ kind: 'machine', machineId });
            await worker.settled();
            expect(await db.hostedSandboxLease.findUniqueOrThrow({ where: { managedMachineId: managed.id } }),
                onError.mock.calls.map(([error]) => String(error)).join('\n'))
                .toMatchObject({ status: 'hibernated' });

            await db.machine.update({ where: { id: machineId }, data: { active: false, lastActiveAt: new Date(),
                operationProtocolCapabilitiesRevision: 1, operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } } } });
            const session = await db.session.create({ data: { accountId: account.id, tag: randomUUID(), metadata: '{}',
                encryptionMode: 'plain', active: false } });
            expect(await inTx(tx => createSessionMachineAccessKeyInTx(tx, { accountId: account.id, sessionId: session.id,
                machineId, data: 'fixture-session-key' }))).toMatchObject({ ok: true });
            refuseConnect = true;
            // The wish was saved before the worker received the accepted-work hint.
            const starting = await db.managedMachine.update({ where: { id: managed.id },
                data: { desired: 'start', desiredWhen: 'now', intentRevision: { increment: 1 } } });
            expect(starting.observation).toMatchObject({ power: 'stopped' });
            const sent = await enqueuePendingMessage({ actorUserId: account.id, authentication: createPresentUserSessionAccessAuthentication(),
                sessionId: session.id, localId: randomUUID(), targetMachineId: machineId, requestedAction: { v: 1, kind: 'send_now' },
                content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Start and send' } } } });
            expect(sent, JSON.stringify(sent)).toMatchObject({ ok: true });
            await worker.settled();

            expect(connect).toHaveBeenCalled();
            expect.soft(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({ pendingActivationStatus: 'failed' });
            expect.soft(await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } })).toMatchObject({
                desired: 'stop', intentRevision: starting.intentRevision + 1, observation: { power: 'stopped' },
            });
        } finally {
            await worker.stop();
        }
    });

    it('stops immediately on plan lapse, blocks new compute while lapsed, retains 30 days, and restores same Machine on renewal', async () => {
        let clockMs = Date.now();
        const account = await db.account.create({
            data: {
                encryptionMode: 'plain',
                plan: 'pro',
                planSource: 'polar',
                planEndsAt: new Date(clockMs + 10 * 24 * 60 * 60 * 1000),
                planRenews: true,
            },
        });
        await inTx(tx => recordSandboxCreditEntryInTx(tx, {
            key: `grant:${account.id}`,
            accountId: account.id,
            // Bought time, which outlasts the month: the renewal is 20 days later.
            kind: 'purchased',
            credits: 5_000,
        }));

        const presetId = randomUUID();
        await createHomePreset({ accountId: account.id, presetId, effect: 'stop' });
        const { run: initialRun } = await admitRunForPreset(account.id, presetId);

        const provisionSpy = vi.fn(async ({ managed }: { managed: { id: string } }) => ({
            nativeResource: { sandboxId: `sbx-${managed.id}` },
            installationPublicKey: tweetnacl.sign.keyPair().publicKey,
        }));
        const stopSpy = vi.fn(async () => undefined);
        const wakeSpy = vi.fn(async () => undefined);
        const destroySpy = vi.fn(async (row: { id: string }) => {
            await db.managedMachine.update({
                where: { id: row.id },
                data: { archivedAt: new Date(clockMs), allocation: 'confirmed-absent' },
            });
            return true;
        });

        const worker = startHostedPresetWorker({
            redisEnabled: false,
            now: () => new Date(clockMs),
            provisionSandbox: provisionSpy,
            stopHostedMachine: stopSpy,
            wakeStoppedMachine: wakeSpy,
            destroyHostedMachine: destroySpy,
        });

        try {
            await worker.settled();
            const managed = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
            await db.automationRun.update({ where: { id: initialRun.id }, data: { state: 'succeeded', finishedAt: new Date() } });

            // Payment failure / plan lapse at T + 20m.
            clockMs += 20 * 60_000;
            const lapsedAt = clockMs;
            await db.account.update({
                where: { id: account.id },
                data: { planEndsAt: new Date(lapsedAt), planRenews: false, planVoiceBillingBlocked: true },
            });

            worker.wake();
            await worker.settled();

            expect(stopSpy).toHaveBeenCalledTimes(1);
            expect(destroySpy).not.toHaveBeenCalled();
            expect(projectManagedMachine(await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } })).hostedLifecycle)
                .toEqual({
                    state: 'stopped',
                    stoppedAt: lapsedAt,
                    deleteAt: lapsedAt + HOSTED_SANDBOX_DELETE_AFTER_MS,
                    lapsedAt,
                });

            // New compute while lapsed is blocked with plan_lapsed (0 allocations, 0 starts).
            const { run: blockedRun } = await admitRunForPreset(account.id, presetId);
            worker.wake();
            await worker.settled();
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: blockedRun.id } }))
                .toMatchObject({ state: 'failed', errorCode: 'plan_lapsed' });
            expect(provisionSpy).toHaveBeenCalledTimes(1);
            expect(wakeSpy).not.toHaveBeenCalled();

            // Renewal at lapsedAt + 20d starts the SAME retained Machine.
            clockMs = lapsedAt + 20 * 24 * 60 * 60 * 1000;
            await db.account.update({
                where: { id: account.id },
                data: {
                    planEndsAt: new Date(clockMs + 30 * 24 * 60 * 60 * 1000),
                    planRenews: true,
                    planVoiceBillingBlocked: false,
                },
            });
            const { run: renewedRun } = await admitRunForPreset(account.id, presetId);
            worker.wake();
            await worker.settled();

            expect(wakeSpy).toHaveBeenCalledWith(expect.objectContaining({
                managedId: managed.id,
                enrolledMachineId: managed.enrolledMachineId,
            }));
            expect(provisionSpy).toHaveBeenCalledTimes(1);
            expect(projectManagedMachine(await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } })).hostedLifecycle)
                .toEqual({
                    state: 'running',
                    deleteAt: null,
                });
            expect((await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } })).admittedActionRequestId)
                .toBe(renewedRun.id);
        } finally {
            await worker.stop();
        }
    });

    it('destroys immediately on explicit Delete even when stopped well before deleteAt', async () => {
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        await inTx(tx => recordSandboxCreditEntryInTx(tx, {
            key: `grant:${account.id}`,
            accountId: account.id,
            kind: 'included',
            credits: 5_000,
        }));

        const presetId = randomUUID();
        await createHomePreset({ accountId: account.id, presetId, effect: 'stop' });
        const { run } = await admitRunForPreset(account.id, presetId);

        let clockMs = Date.now();
        const destroySpy = vi.fn(async (row: { id: string }) => {
            await db.managedMachine.update({
                where: { id: row.id },
                data: { archivedAt: new Date(clockMs), allocation: 'confirmed-absent' },
            });
            return true;
        });

        const worker = startHostedPresetWorker({
            redisEnabled: false,
            now: () => new Date(clockMs),
            provisionSandbox: async ({ managed }) => ({
                nativeResource: { sandboxId: `sbx-${managed.id}` },
                installationPublicKey: tweetnacl.sign.keyPair().publicKey,
            }),
            stopHostedMachine: async () => undefined,
            destroyHostedMachine: destroySpy,
        });

        try {
            await worker.settled();
            const managed = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
            clockMs += 5 * 60_000;
            const idleSince = new Date(Date.now() - 120_000);
            await db.managedMachine.update({ where: { id: managed.id }, data: { createdAt: idleSince } });
            await db.machine.update({
                where: { id: managed.enrolledMachineId! },
                data: { active: true, lastActiveAt: new Date(), managedActivityKind: 'idle', managedActivityIdleSince: idleSince },
            });
            await db.automationRun.update({ where: { id: run.id }, data: { state: 'succeeded', finishedAt: new Date() } });
            worker.wake();
            await worker.settled();
            expect(destroySpy).not.toHaveBeenCalled();

            // Explicit Delete destroys immediately even though deleteAt is 30 days away.
            await db.managedMachine.update({
                where: { id: managed.id },
                data: { desired: 'delete', desiredWhen: 'now', intentRevision: { increment: 1 } },
            });
            worker.wake();
            await worker.settled();

            expect(destroySpy).toHaveBeenCalledTimes(1);
            expect((await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } })).archivedAt).not.toBeNull();
        } finally {
            await worker.stop();
        }
    });

    it('stops (never deletes) when running lease becomes unusable/exhausted, retains for 30 days, and restores same Machine ID on top-up', async () => {
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        // Exactly 1h hold (500 credits); after 1h expires, 0 credits remain until top-up.
        await inTx(tx => recordSandboxCreditEntryInTx(tx, {
            key: `grant-initial:${account.id}`,
            accountId: account.id,
            kind: 'included',
            credits: 500,
        }));

        const presetId = randomUUID();
        await createHomePreset({ accountId: account.id, presetId, effect: 'stop' });
        const { run: firstRun } = await admitRunForPreset(account.id, presetId);

        let clockMs = Date.now();
        const provisionSpy = vi.fn(async ({ managed }: { managed: { id: string } }) => ({
            nativeResource: { sandboxId: `sbx-${managed.id}` },
            installationPublicKey: tweetnacl.sign.keyPair().publicKey,
        }));
        const stopSpy = vi.fn(async () => undefined);
        const wakeSpy = vi.fn(async () => undefined);
        const destroySpy = vi.fn(async () => true);

        const worker = startHostedPresetWorker({
            redisEnabled: false,
            now: () => new Date(clockMs),
            provisionSandbox: provisionSpy,
            stopHostedMachine: stopSpy,
            wakeStoppedMachine: wakeSpy,
            destroyHostedMachine: destroySpy,
        });

        try {
            await worker.settled();
            const managed = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
            await db.machine.update({
                where: { id: managed.enrolledMachineId! },
                data: { active: true, lastActiveAt: new Date(), managedActivityKind: 'busy', managedActivityIdleSince: null },
            });

            // Exhaust the 1h lease while busy -> MUST stop (NEVER delete).
            clockMs += 60 * 60_000 + 1_000;
            const expiredAt = clockMs;
            worker.wake();
            await worker.settled();

            expect(stopSpy).toHaveBeenCalledTimes(1);
            expect(destroySpy).not.toHaveBeenCalled();

            const afterExpiry = await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } });
            expect(afterExpiry.archivedAt).toBeNull();
            expect(afterExpiry.allocation).toBe('bound');
            expect(projectManagedMachine(afterExpiry).hostedLifecycle).toEqual({
                state: 'stopped',
                stoppedAt: expiredAt,
                deleteAt: expiredAt + HOSTED_SANDBOX_DELETE_AFTER_MS,
            });
            expect(await db.hostedSandboxLease.findUniqueOrThrow({ where: { managedMachineId: managed.id } }))
                .toMatchObject({ status: 'hibernated', endedAt: new Date(expiredAt) });
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: firstRun.id } }))
                .toMatchObject({ state: 'failed', errorCode: 'lease_unavailable' });

            // New Run while credits are exhausted refuses cleanly (0 starts, 0 allocations).
            const { run: exhaustedRun } = await admitRunForPreset(account.id, presetId);
            worker.wake();
            await worker.settled();
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: exhaustedRun.id } }))
                .toMatchObject({ state: 'failed', errorCode: 'insufficient_credits' });
            expect(wakeSpy).not.toHaveBeenCalled();
            expect(provisionSpy).toHaveBeenCalledTimes(1);

            // Top up credits before +30d -> starts the EXACT same Machine ID and resets deleteAt.
            clockMs = expiredAt + 10 * 24 * 60 * 60 * 1000;
            await inTx(tx => recordSandboxCreditEntryInTx(tx, {
                key: `grant-topup:${account.id}`,
                accountId: account.id,
                kind: 'purchased',
                credits: 2_000,
                createdAt: new Date(clockMs),
            }));
            const { run: restoredRun } = await admitRunForPreset(account.id, presetId);
            worker.wake();
            await worker.settled();

            expect(wakeSpy).toHaveBeenCalledWith(expect.objectContaining({
                managedId: managed.id,
                enrolledMachineId: managed.enrolledMachineId,
            }));
            expect(provisionSpy).toHaveBeenCalledTimes(1);
            const restoredRow = await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } });
            expect(restoredRow.id).toBe(managed.id);
            expect(restoredRow.enrolledMachineId).toBe(managed.enrolledMachineId);
            expect(restoredRow.admittedActionRequestId).toBe(restoredRun.id);
            expect(projectManagedMachine(restoredRow).hostedLifecycle).toEqual({
                state: 'running',
                deleteAt: null,
            });
        } finally {
            await worker.stop();
        }
    });

    it('F2: readAccountPlanLapseStateInTx shares canonical Team-winner precedence with readAccountPlanEntitlementInTx', async () => {
        const now = new Date('2026-12-09T12:00:00Z');
        const cloudEnv: NodeJS.ProcessEnv = { ...process.env, HAPPIER_PLANS__CONFIG: 'cloud' };
        const table = resolveLimitTable(cloudEnv, now);
        const account = await db.account.create({
            data: {
                encryptionMode: 'plain',
                plan: 'pro',
                planSource: 'polar',
                planEndsAt: new Date('2026-12-01T00:00:00Z'), // personal plan expired
                planRenews: false,
            },
        });
        // Without a team, personal expired plan is lapsed (matches readAccountPlanEntitlementInTx).
        const [lapsedPersonal, personalEnt] = await inTx(tx => Promise.all([
            readAccountPlanLapseStateInTx(tx, account.id, cloudEnv, now),
            readAccountPlanEntitlementInTx(tx, account.id, table, now),
        ]));
        expect(personalEnt?.team).toBeNull();
        expect(personalEnt?.resolved.graceEndsAt).not.toBeNull();
        expect(lapsedPersonal).toMatchObject({ lapsed: true, reason: 'plan_expired' });

        // Active paid Team covers the account -> NOT lapsed (matches readAccountPlanEntitlementInTx).
        const team = await db.team.create({
            data: {
                name: 'Paid Team',
                paidSeats: 5,
                planEndsAt: new Date('2027-01-01T00:00:00Z'),
                planVoiceBillingBlocked: false,
            },
        });
        await db.teamMembership.create({
            data: { teamId: team.id, accountId: account.id, role: 'member', status: 'active' },
        });
        const [coveredByTeam, teamEnt] = await inTx(tx => Promise.all([
            readAccountPlanLapseStateInTx(tx, account.id, cloudEnv, now),
            readAccountPlanEntitlementInTx(tx, account.id, table, now),
        ]));
        expect(teamEnt?.team?.id).toBe(team.id);
        expect(teamEnt?.resolved.graceEndsAt).toBeNull();
        expect(coveredByTeam).toMatchObject({ lapsed: false });

        // When Team billing becomes blocked, account is lapsed with billing_blocked.
        await db.team.update({ where: { id: team.id }, data: { planVoiceBillingBlocked: true } });
        const teamBlocked = await inTx(tx => readAccountPlanLapseStateInTx(tx, account.id, cloudEnv, now));
        expect(teamBlocked).toMatchObject({ lapsed: true, reason: 'billing_blocked' });
    });

    it('F4: abort arriving during wake still begins the billed lease once provider wake succeeds', async () => {
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        await inTx(tx => recordSandboxCreditEntryInTx(tx, {
            key: `grant-f4:${account.id}`,
            accountId: account.id,
            kind: 'included',
            credits: 5_000,
        }));

        const presetId = randomUUID();
        await createHomePreset({ accountId: account.id, presetId, effect: 'stop' });
        const { run: firstRun } = await admitRunForPreset(account.id, presetId);

        let clockMs = Date.now();
        let enteredWake!: () => void;
        let finishWake!: () => void;
        const wakeEntered = new Promise<void>(resolve => { enteredWake = resolve; });
        const wakeGate = new Promise<void>(resolve => { finishWake = resolve; });

        const worker = startHostedPresetWorker({
            redisEnabled: false,
            now: () => new Date(clockMs),
            provisionSandbox: async ({ managed }) => ({
                nativeResource: { sandboxId: `sbx-${managed.id}` },
                installationPublicKey: tweetnacl.sign.keyPair().publicKey,
            }),
            stopHostedMachine: async () => undefined,
            wakeStoppedMachine: async () => {
                enteredWake();
                await wakeGate;
            },
        });

        try {
            await worker.settled();
            const managed = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
            clockMs += 5 * 60_000;
            const idleSince = new Date(Date.now() - 120_000);
            await db.managedMachine.update({ where: { id: managed.id }, data: { createdAt: idleSince } });
            await db.machine.update({
                where: { id: managed.enrolledMachineId! },
                data: { active: true, lastActiveAt: new Date(), managedActivityKind: 'idle', managedActivityIdleSince: idleSince },
            });
            await db.automationRun.update({ where: { id: firstRun.id }, data: { state: 'succeeded', finishedAt: new Date() } });
            worker.wake();
            await worker.settled();

            // Trigger wake, abort worker while wake is in-flight, then let provider wake resolve.
            await admitRunForPreset(account.id, presetId);
            worker.wake();
            await wakeEntered;
            const stopping = worker.stop();
            finishWake();
            await stopping;

            // Lease MUST have transitioned to 'running' (never left running unbilled!).
            expect(await db.hostedSandboxLease.findUniqueOrThrow({ where: { managedMachineId: managed.id } }))
                .toMatchObject({ status: 'running' });
        } finally {
            finishWake();
            await worker.stop();
        }
    });

    it('F5: counts every start of the same Machine toward the monthly limit of its provider', async () => {
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        await inTx(tx => recordSandboxCreditEntryInTx(tx, {
            key: `grant-f5:${account.id}`,
            accountId: account.id,
            kind: 'included',
            credits: 10_000,
        }));

        const presetId = randomUUID();
        await createHomePreset({ accountId: account.id, presetId, effect: 'stop' });
        const { run: run1 } = await admitRunForPreset(account.id, presetId);

        let clockMs = Date.now();
        // A small computer costs $0.50 an hour here: 20 minutes are $0.167, twice that is over the $0.30 of the month.
        process.env.HAPPIER_COMPUTE_PROVIDERS = JSON.stringify([{ ...homeProvider, standardHourUsd: 1, monthlySpendUsd: 0.3 }]);
        const worker = startHostedPresetWorker({
            redisEnabled: false,
            now: () => new Date(clockMs),
            provisionSandbox: async ({ managed }) => ({
                nativeResource: { sandboxId: `sbx-${managed.id}` },
                installationPublicKey: tweetnacl.sign.keyPair().publicKey,
            }),
            stopHostedMachine: async () => undefined,
            wakeStoppedMachine: async () => undefined,
        });

        try {
            await worker.settled();
            const managed = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
            const idleSince = new Date(Date.now() - 120_000);

            // Segment 1: 20 minutes awake -> stop & settle (~167 mc debited).
            clockMs += 20 * 60_000;
            await db.managedMachine.update({ where: { id: managed.id }, data: { createdAt: idleSince } });
            await db.machine.update({
                where: { id: managed.enrolledMachineId! },
                data: { active: true, lastActiveAt: new Date(), managedActivityKind: 'idle', managedActivityIdleSince: idleSince },
            });
            await db.automationRun.update({ where: { id: run1.id }, data: { state: 'succeeded', finishedAt: new Date() } });
            worker.wake();
            await worker.settled();

            // Segment 2: $0.167 of $0.30 used, so it starts again; run 20m -> stop & settle.
            const { run: run2 } = await admitRunForPreset(account.id, presetId);
            worker.wake();
            await worker.settled();
            expect(await db.hostedSandboxLease.findUniqueOrThrow({ where: { managedMachineId: managed.id } }))
                .toMatchObject({ status: 'running' });

            clockMs += 20 * 60_000;
            // Quiet time counts from the last start, so that one is long ago too.
            await db.managedMachine.update({ where: { id: managed.id }, data: { createdAt: idleSince,
                observation: { availability: 'present', power: 'running', observedAt: idleSince.getTime() } } });
            await db.machine.update({
                where: { id: managed.enrolledMachineId! },
                data: { active: true, lastActiveAt: new Date(), managedActivityKind: 'idle', managedActivityIdleSince: idleSince },
            });
            await db.automationRun.update({ where: { id: run2.id }, data: { state: 'succeeded', finishedAt: new Date() } });
            worker.wake();
            await worker.settled();

            // Segment 3: $0.334 used, over the limit -> refused.
            const { run: run3 } = await admitRunForPreset(account.id, presetId);
            worker.wake();
            await worker.settled();
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: run3.id } }))
                .toMatchObject({ state: 'failed', errorCode: 'spend_limit_reached' });
        } finally {
            await worker.stop();
        }
    });

    it('W21B-5: Team expired past grace still reports lapsed: true when Account has no active personal plan', async () => {
        const now = new Date('2026-12-09T12:00:00Z');
        const cloudEnv: NodeJS.ProcessEnv = { ...process.env, HAPPIER_PLANS__CONFIG: 'cloud' };
        const account = await db.account.create({
            data: { encryptionMode: 'plain', plan: null, planEndsAt: null, planRenews: false },
        });
        // Team expired 120 days ago (past 90-day grace window!).
        const pastGraceEndedAt = new Date(now.getTime() - 120 * 24 * 60 * 60 * 1000);
        const team = await db.team.create({
            data: {
                name: 'Past-Grace Team',
                paidSeats: 3,
                planEndsAt: pastGraceEndedAt,
                planVoiceBillingBlocked: false,
            },
        });
        await db.teamMembership.create({
            data: { teamId: team.id, accountId: account.id, role: 'member', status: 'active' },
        });
        const lapse = await inTx(tx => readAccountPlanLapseStateInTx(tx, account.id, cloudEnv, now));
        expect(lapse).toMatchObject({ lapsed: true, reason: 'plan_expired', lapsedAt: pastGraceEndedAt });
    });

    it('W21B-8: best-effort stops woken VM if beginHostedSandboxLeaseInTx fails after wake succeeds', async () => {
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        await inTx(tx => recordSandboxCreditEntryInTx(tx, {
            key: `grant-w21b8:${account.id}`,
            accountId: account.id,
            kind: 'included',
            credits: 5_000,
        }));

        const presetId = randomUUID();
        await createHomePreset({ accountId: account.id, presetId, effect: 'stop' });
        const { run: run1 } = await admitRunForPreset(account.id, presetId);

        let clockMs = Date.now();
        const stopSpy = vi.fn(async () => undefined);
        const worker = startHostedPresetWorker({
            redisEnabled: false,
            now: () => new Date(clockMs),
            provisionSandbox: async ({ managed }) => ({
                nativeResource: { sandboxId: `sbx-${managed.id}` },
                installationPublicKey: tweetnacl.sign.keyPair().publicKey,
            }),
            stopHostedMachine: stopSpy,
            wakeStoppedMachine: async ({ managedId }) => {
                // Corrupt lease fenceToken mid-wake so beginHostedSandboxLeaseInTx throws lease_unavailable.
                await db.hostedSandboxLease.update({
                    where: { managedMachineId: managedId },
                    data: { fenceToken: 'rotated-concurrently' },
                });
            },
            onError: vi.fn(),
        });

        try {
            await worker.settled();
            const managed = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
            clockMs += 5 * 60_000;
            const idleSince = new Date(Date.now() - 120_000);
            await db.managedMachine.update({ where: { id: managed.id }, data: { createdAt: idleSince } });
            await db.machine.update({
                where: { id: managed.enrolledMachineId! },
                data: { active: true, lastActiveAt: new Date(), managedActivityKind: 'idle', managedActivityIdleSince: idleSince },
            });
            await db.automationRun.update({ where: { id: run1.id }, data: { state: 'succeeded', finishedAt: new Date() } });
            worker.wake();
            await worker.settled();
            expect(stopSpy).toHaveBeenCalledTimes(1);

            const { run: run2 } = await admitRunForPreset(account.id, presetId);
            worker.wake();
            await worker.settled();

            // W21B-8: best-effort stop MUST have been called after beginHostedSandboxLeaseInTx failed!
            expect(stopSpy).toHaveBeenCalledTimes(2);
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: run2.id } }))
                .toMatchObject({ state: 'failed', errorCode: 'lease_unavailable' });
            expect((await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } })).desired).toBe('stop');
        } finally {
            await worker.stop();
        }
    });

    it('W21C-2 + W21C-5: +7d retains stopped with zero errors/5s retry storm, and Team expired >30d ago still gets 30d retention', async () => {
        let clockMs = Date.now();
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        await inTx(tx => recordSandboxCreditEntryInTx(tx, {
            key: `grant-w21c25:${account.id}`,
            accountId: account.id,
            kind: 'included',
            credits: 5_000,
        }));

        const presetId = randomUUID();
        await createHomePreset({ accountId: account.id, presetId, effect: 'stop' });
        const { run } = await admitRunForPreset(account.id, presetId);

        const onError = vi.fn();
        const stopSpy = vi.fn(async () => undefined);
        const destroySpy = vi.fn(async () => true);

        const worker = startHostedPresetWorker({
            redisEnabled: false,
            now: () => new Date(clockMs),
            provisionSandbox: async ({ managed }) => ({
                nativeResource: { sandboxId: `sbx-${managed.id}` },
                installationPublicKey: tweetnacl.sign.keyPair().publicKey,
            }),
            stopHostedMachine: stopSpy,
            destroyHostedMachine: destroySpy,
            onError,
        });

        try {
            await worker.settled();
            const managed = await db.managedMachine.findFirstOrThrow({ where: { presetId } });

            // W21C-5: Join a Team whose planEndsAt expired 120 days ago -> MUST NOT delete immediately; MUST stop and grant full 30d retention from now!
            const pastGraceTeam = await db.team.create({
                data: {
                    name: 'Old Lapsed Team',
                    paidSeats: 3,
                    planEndsAt: new Date(clockMs - 120 * 24 * 60 * 60 * 1000),
                    planVoiceBillingBlocked: false,
                },
            });
            await db.teamMembership.create({
                data: { teamId: pastGraceTeam.id, accountId: account.id, role: 'member', status: 'active' },
            });
            await db.automationRun.update({ where: { id: run.id }, data: { state: 'succeeded', finishedAt: new Date() } });

            const lapseObservedAt = clockMs;
            worker.wake();
            await worker.settled();

            expect(stopSpy).toHaveBeenCalledTimes(1);
            expect(destroySpy).not.toHaveBeenCalled();
            expect(onError).not.toHaveBeenCalled();
            const afterLapse = await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } });
            expect(afterLapse.archivedAt).toBeNull();
            expect(projectManagedMachine(afterLapse).hostedLifecycle).toMatchObject({
                state: 'stopped',
                deleteAt: lapseObservedAt + HOSTED_SANDBOX_DELETE_AFTER_MS,
            });

            // W21C-2: Advance past +7d (to +10d) -> still retained cleanly with ZERO errors (no 5s retry storm!).
            clockMs = lapseObservedAt + 10 * 24 * 60 * 60 * 1000;
            worker.wake();
            await worker.settled();
            expect(destroySpy).not.toHaveBeenCalled();
            expect(onError).not.toHaveBeenCalled();
        } finally {
            await worker.stop();
        }
    });

    it('P1-2: a stop at the real provider keeps lapsedAt and deleteAt', async () => {
        let clockMs = Date.now();
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        await inTx(tx => recordSandboxCreditEntryInTx(tx, {
            key: `grant-p1-2:${account.id}`,
            accountId: account.id,
            kind: 'included',
            credits: 5_000,
        }));
        const presetId = randomUUID();
        await createHomePreset({ accountId: account.id, presetId });
        const { run } = await admitRunForPreset(account.id, presetId);

        const web = createE2bWeb(homeId);
        const onError = vi.fn();
        const worker = startHostedPresetWorker({
            redisEnabled: false,
            fetch: web.request,
            now: () => new Date(clockMs),
            onError,
        });

        try {
            await vi.waitFor(async () => {
                expect((await db.hostedSandboxLease.findFirst({ where: { accountId: account.id } }))?.status,
                    onError.mock.calls.map(([error]) => error?.stack).join('\n')).toBe('running');
            }, { timeout: 20_000 });
            await worker.settled();
            const managed = await db.managedMachine.findFirstOrThrow({ where: { presetId } });

            const teamExpiredAt = new Date(clockMs - 120 * 24 * 60 * 60 * 1000);
            const pastGraceTeam = await db.team.create({
                data: { name: 'Native Stop Lapsed Team', paidSeats: 3, planEndsAt: teamExpiredAt, planVoiceBillingBlocked: false },
            });
            await db.teamMembership.create({
                data: { teamId: pastGraceTeam.id, accountId: account.id, role: 'member', status: 'active' },
            });
            await db.automationRun.update({ where: { id: run.id }, data: { state: 'succeeded', finishedAt: new Date() } });

            clockMs += 60_000;
            const lapseObservedAt = clockMs;
            worker.wake();
            await worker.settled();

            expect(onError).not.toHaveBeenCalled();
            expect([...web.sandboxes.values()].map(({ state }) => state)).toEqual(['paused']);
            const afterNativeStop = await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } });
            expect(afterNativeStop.desired).toBe('stop');
            expect(projectManagedMachine(afterNativeStop).hostedLifecycle).toMatchObject({
                state: 'stopped',
                lapsedAt: teamExpiredAt.getTime(),
                deleteAt: lapseObservedAt + HOSTED_SANDBOX_DELETE_AFTER_MS,
            });
        } finally {
            await worker.stop();
        }
    });

    it.each(['the Home went down before it started the computer', 'the sweep looks at the computer meanwhile'])('charges a Run\'s start of a stopped computer once when %s', async trouble => {
        let ahead = 0;
        const now = () => new Date(Date.now() + ahead);
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        await inTx(tx => recordSandboxCreditEntryInTx(tx, { key: `grant:${account.id}`, accountId: account.id, kind: 'purchased', credits: 5_000 }));
        const presetId = randomUUID();
        await createHomePreset({ accountId: account.id, presetId });
        const web = createE2bWeb(homeId);
        let onConnect: (() => Promise<void>) | undefined;
        const onError = vi.fn();
        const open = () => startHostedPresetWorker({ redisEnabled: false, now, onError, fetch: async (url, init) => {
            if (String(url).endsWith('/connect')) await onConnect?.();
            return await web.request(url, init);
        } });
        const said = () => onError.mock.calls.map(([error]) => `${error?.code} ${error?.stack}`).join('\n');
        const lease = () => db.hostedSandboxLease.findFirstOrThrow({ where: { accountId: account.id } });
        const machine = () => db.managedMachine.findFirstOrThrow({ where: { presetId } });
        const debits = async () => (await db.sandboxCreditEntry.findMany({ where: { accountId: account.id, kind: 'adjustment' } })).map(({ credits }) => credits);
        const finish = async (runId: string) => {
            await vi.waitFor(async () => {
                expect((await db.automationRun.findUniqueOrThrow({ where: { id: runId }, include: { assignments: true } })).assignments, said()).toHaveLength(1);
            }, { timeout: 20_000 });
            await worker.settled();
            expect(await lease(), said()).toMatchObject({ status: 'running' });
            expect([...web.sandboxes.values()].map(({ state }) => state)).toEqual(['running']);
            await db.automationRun.update({ where: { id: runId }, data: { state: 'succeeded', finishedAt: new Date() } });
            ahead += 10 * 60_000;
            await db.managedMachine.update({ where: { id: (await machine()).id }, data: { desired: 'stop', desiredWhen: 'now', intentRevision: { increment: 1 } } });
            worker.wake();
            await worker.settled();
            expect(await lease(), said()).toMatchObject({ status: 'hibernated' });
        };
        let worker = open();
        try {
            const first = await admitRunForPreset(account.id, presetId);
            worker.wake();
            await finish(first.run.id);
            expect(await debits()).toHaveLength(1);

            const { id: managedId, enrolledMachineId } = await machine();
            if (trouble.startsWith('the Home')) {
                await worker.stop();
                const { run } = await admitRunForPreset(account.id, presetId);
                // What the Home had committed for this Run when it went down.
                await inTx(async tx => {
                    const held = await reopenHomeComputerInTx(tx, { accountId: account.id, managedMachineId: managedId, now: now() });
                    expect(await findAndClaimStoppedHostedPresetMachineInTx(tx, { homeId, requesterAccountId: account.id, presetId, runId: run.id, managedId,
                        fundedLease: { leaseId: held.id, fenceToken: held.fenceToken } })).toMatchObject({ managedId });
                });
                worker = open();
                await finish(run.id);
            } else {
                let connects = 0;
                onConnect = async () => {
                    if (connects++ > 0) return;
                    emitHostedPresetWake({ kind: 'machine', machineId: enrolledMachineId! });
                    await new Promise(resolve => setTimeout(resolve, 500));
                };
                const { run } = await admitRunForPreset(account.id, presetId);
                worker.wake();
                await finish(run.id);
            }
            const [once, again, ...more] = await debits();
            expect(more).toEqual([]);
            for (const credits of [once!, again!]) { expect(credits).toBeLessThanOrEqual(-83); expect(credits).toBeGreaterThan(-100); }
            expect((await db.managedMachine.findMany({ where: { presetId } }))).toHaveLength(1);
        } finally {
            await worker.stop();
        }
    }, 90_000);

    describe('a quiet computer whose Happier is older than the Home\'s', () => {
        const oldFolder = `/root/.happier/cli-dev/versions/local-${'b'.repeat(64)}`, homeFolder = `/root/.happier/cli-dev/versions/local-${'a'.repeat(64)}`;

        /** A running computer of the Home, two minutes quiet, whose daemon reports this Happier. */
        async function createQuietComputer(options: Readonly<{ version?: string; folder?: string; env?: Record<string, string>;
            answer?: (url: string, init: RequestInit | undefined, next: () => Promise<Response>) => Promise<Response> }> = {}) {
            for (const [key, value] of Object.entries(options.env ?? {})) process.env[key] = value;
            const account = await db.account.create({ data: { encryptionMode: 'plain' } });
            await inTx(tx => recordSandboxCreditEntryInTx(tx, { key: `grant:${account.id}`, accountId: account.id, kind: 'included', credits: 5_000 }));
            const presetId = randomUUID();
            await createHomePreset({ accountId: account.id, presetId });
            const { run } = await admitRunForPreset(account.id, presetId);
            const web = createE2bWeb(homeId);
            const onError = vi.fn();
            let made = false;
            const worker = startHostedPresetWorker({ serverRole: 'all', redisEnabled: false, onError, fetch: async (url, init) => {
                const next = () => web.request(url, init);
                return made && options.answer ? await options.answer(String(url), init, next) : await next();
            } });
            const said = () => onError.mock.calls.map(([error]) => error?.stack).join('\n');
            await vi.waitFor(async () => {
                expect((await db.hostedSandboxLease.findFirst({ where: { accountId: account.id } }))?.status, said()).toBe('running');
            }, { timeout: 20_000 });
            await worker.settled();
            expect(said()).toBe('');
            const managed = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
            const machineId = managed.enrolledMachineId!, idleSince = new Date(Date.now() - 120_000);
            const sandbox = [...web.sandboxes.values()][0]!;
            const report = async (folder: string, activity: Readonly<{ managedActivityKind: string; managedActivityIdleSince: Date | null }>) => {
                await db.machine.update({ where: { id: machineId }, data: { active: true, lastActiveAt: new Date(), ...activity,
                    metadata: encodePlainMachineStoredContent({ host: 'guest', platform: 'linux', arch: 'x64', happyCliVersion: options.version ?? '0.3.0',
                        homeDir: '/root', happyHomeDir: '/root/.happier', happyLibDir: folder }) } });
                emitHostedPresetWake({ kind: 'machine', machineId });
            };
            // The new daemon connects and is idle from then on.
            sandbox.guest.daemon.restart = () => report(homeFolder, { managedActivityKind: 'idle', managedActivityIdleSince: new Date() });
            await db.managedMachine.update({ where: { id: managed.id }, data: { createdAt: idleSince,
                observation: { ...managed.observation as object, observedAt: idleSince.getTime() } } });
            await db.automationRun.update({ where: { id: run.id }, data: { state: 'succeeded', finishedAt: new Date() } });
            sandbox.guest.commands.length = 0;
            made = true;
            return { account, managed, machineId, sandbox, web, worker, said, report,
                lease: () => db.hostedSandboxLease.findFirstOrThrow({ where: { accountId: account.id } }),
                restarts: () => sandbox.guest.commands.filter(command => /\bdaemon\b.*\brestart\b/s.test(command)),
                becomeQuiet: async () => {
                    await report(options.folder ?? oldFolder, { managedActivityKind: 'idle', managedActivityIdleSince: idleSince });
                    worker.wake();
                } };
        }
        const isPackage = (url: string) => new URL(url).pathname.startsWith('/v1/runtime/guest-cli/payloads/');

        it('gets the Home\'s Happier before it is stopped, on the included hours it already held', async () => {
            const computer = await createQuietComputer();
            try {
                const { expiresAt } = await computer.lease();
                await computer.becomeQuiet();
                await vi.waitFor(() => expect(computer.sandbox.state, computer.said()).toBe('paused'), { timeout: 20_000 });
                await computer.worker.settled();
                expect(computer.said()).toBe('');
                expect(computer.restarts()).toHaveLength(1);
                expect(computer.restarts()[0]).not.toContain('service');
                expect(await computer.lease()).toMatchObject({ status: 'hibernated', expiresAt });
            } finally { await computer.worker.stop(); }
        }, 60_000);

        it.each([
            ['runs the Home\'s Happier already', { folder: homeFolder }],
            ['has a newer one than the Home', { version: '99.0.0' }],
            ['has one that a person put there', { folder: '/srv/happier/apps/cli' }],
        ])('is only stopped when it %s', async (_name, options) => {
            const computer = await createQuietComputer(options);
            try {
                await computer.becomeQuiet();
                await vi.waitFor(() => expect(computer.sandbox.state, computer.said()).toBe('paused'), { timeout: 20_000 });
                expect(computer.sandbox.guest.commands).toEqual([]);
                expect(computer.said()).toBe('');
            } finally { await computer.worker.stop(); }
        }, 60_000);

        it('is only stopped when its hours are nearly used up', async () => {
            const computer = await createQuietComputer();
            try {
                await db.hostedSandboxLease.updateMany({ data: { expiresAt: new Date(Date.now() + 60_000) } });
                const { expiresAt } = await computer.lease();
                await computer.becomeQuiet();
                await vi.waitFor(() => expect(computer.sandbox.state, computer.said()).toBe('paused'), { timeout: 20_000 });
                expect(computer.sandbox.guest.commands).toEqual([]);
                expect(await computer.lease()).toMatchObject({ status: 'hibernated', expiresAt });
            } finally { await computer.worker.stop(); }
        }, 60_000);

        it.each(['fails', 'hangs'])('is stopped all the same when the install %s, and the package is not tried again at the next stop', async trouble => {
            let copies = 0;
            const computer = await createQuietComputer({ env: { HAPPIER_PRESENCE_MACHINE_TIMEOUT_MS: '3000' }, answer: async (url, init, next) => {
                if (!isPackage(url)) return await next();
                copies += 1;
                if (trouble === 'fails') return new Response(null, { status: 500 });
                return await new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)));
            } });
            try {
                await computer.becomeQuiet();
                await vi.waitFor(() => expect(computer.sandbox.state).toBe('paused'), { timeout: 20_000 });
                await computer.worker.settled();
                expect(computer.restarts()).toEqual([]);
                expect(copies).toBe(1);
                // Somebody starts it, and it gets quiet once more.
                await db.managedMachine.update({ where: { id: computer.managed.id }, data: { desired: 'start', desiredWhen: 'now', intentRevision: { increment: 1 } } });
                computer.worker.wake();
                await vi.waitFor(() => expect(computer.sandbox.state).toBe('running'), { timeout: 20_000 });
                await computer.worker.settled();
                const { observation } = await db.managedMachine.findUniqueOrThrow({ where: { id: computer.managed.id } });
                await db.managedMachine.update({ where: { id: computer.managed.id }, data: { observation: { ...observation as object, observedAt: Date.now() - 120_000 } } });
                await computer.becomeQuiet();
                await vi.waitFor(() => expect(computer.sandbox.state).toBe('paused'), { timeout: 20_000 });
                expect(copies).toBe(1);
            } finally { await computer.worker.stop(); }
        }, 90_000);

        it('lets the daemon restart finish after a slow install, and still stops when the new daemon never says that it is idle', async () => {
            const computer = await createQuietComputer({ env: { HAPPIER_PRESENCE_MACHINE_TIMEOUT_MS: '3000' }, answer: async (url, init, next) => {
                if (isPackage(url)) await new Promise(resolve => setTimeout(resolve, 2_000));
                const response = await next();
                init?.signal?.throwIfAborted();
                return response;
            } });
            try {
                let finished = false;
                computer.sandbox.guest.daemon.restart = async () => {
                    await new Promise(resolve => setTimeout(resolve, 2_000));
                    finished = true;
                };
                await computer.becomeQuiet();
                await vi.waitFor(async () => {
                    // It is connected all the time.
                    await db.machine.update({ where: { id: computer.machineId }, data: { active: true, lastActiveAt: new Date() } });
                    expect(computer.sandbox.state, computer.said()).toBe('paused');
                }, { timeout: 20_000, interval: 500 });
                expect(finished).toBe(true);
                expect(computer.said()).toBe('');
            } finally { await computer.worker.stop(); }
        }, 60_000);

        it('is not looked at without pause when the new daemon never knows whether it is idle', async () => {
            const computer = await createQuietComputer({ env: { HAPPIER_PRESENCE_MACHINE_TIMEOUT_MS: '3000' } });
            let sweeps = 0;
            const stopObserving = observeSqliteRequests({ before: ({ model, action }) => { if (model === 'ManagedMachine' && action === 'findMany') sweeps += 1; } });
            try {
                computer.sandbox.guest.daemon.restart = () => computer.report(homeFolder, { managedActivityKind: 'unknown', managedActivityIdleSince: null });
                await computer.becomeQuiet();
                await vi.waitFor(() => expect(computer.restarts(), computer.said()).toHaveLength(1), { timeout: 20_000 });
                // Past the time in which the new daemon had to answer.
                await new Promise(resolve => setTimeout(resolve, 7_000));
                sweeps = 0;
                await new Promise(resolve => setTimeout(resolve, 2_000));
                expect(sweeps).toBeLessThan(5);
                expect(computer.sandbox.state).toBe('running');
                expect(computer.said()).toBe('');
            } finally {
                stopObserving();
                await computer.worker.stop();
            }
        }, 60_000);

        it('stays on for a message that arrives while its daemon restarts', async () => {
            const computer = await createQuietComputer();
            try {
                const { account, machineId, sandbox } = computer;
                const answer = sandbox.guest.daemon.restart!;
                sandbox.guest.daemon.restart = async () => {
                    const session = await db.session.create({ data: { accountId: account.id, tag: randomUUID(), metadata: '{}' } });
                    await db.accessKey.create({ data: { accountId: account.id, machineId, sessionId: session.id, data: '' } });
                    await db.sessionPendingMessage.create({ data: { sessionId: session.id, localId: 'hello', authorAccountId: account.id, messageRole: 'user', position: 1,
                        requestedAction: { v: 1, kind: 'enqueue' }, content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Hello' } } } } });
                    await answer();
                };
                await computer.becomeQuiet();
                await vi.waitFor(() => expect(computer.restarts(), computer.said()).toHaveLength(1), { timeout: 20_000 });
                await computer.worker.settled();
                expect(computer.said()).toBe('');
                expect(sandbox.state).toBe('running');
                await computer.report(homeFolder, { managedActivityKind: 'busy', managedActivityIdleSince: null });
                await computer.worker.settled();
                expect(computer.said()).toBe('');
                expect(sandbox.state).toBe('running');
            } finally { await computer.worker.stop(); }
        }, 60_000);

        it.each(['starts', 'starts and ends'])('keeps its daemon and stays on when work %s while Happier is copied', async work => {
            const computer = await createQuietComputer({ answer: async (url, _init, next) => {
                if (isPackage(url)) {
                    await computer.report(oldFolder, { managedActivityKind: 'busy', managedActivityIdleSince: null });
                    if (work === 'starts and ends') await computer.report(oldFolder, { managedActivityKind: 'idle', managedActivityIdleSince: new Date() });
                }
                return await next();
            } });
            try {
                await computer.becomeQuiet();
                await vi.waitFor(() => expect(computer.sandbox.guest.commands).toContain('installation-public-key'), { timeout: 20_000 });
                await computer.worker.settled();
                expect(computer.restarts()).toEqual([]);
                expect(computer.sandbox.state).toBe('running');
                expect(computer.said()).toBe('');
            } finally { await computer.worker.stop(); }
        }, 60_000);
    });
});
