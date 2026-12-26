import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import tweetnacl from 'tweetnacl';
import { Server } from 'socket.io';
import { APPROVAL_ARTIFACT_KINDS_V1 } from '@happier-dev/protocol/approvals/approvalArtifactKindV1';
import { APPROVAL_REQUEST_DECIDE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { prepareManagedFiniteActionWake } from '@/app/machines/managed/managedWake';
import { serializeManagedInputRuntime } from '@/app/machines/machineSerialization';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { ManagedMachineNativeRefusal } from '@happier-dev/cli-common/machines/managed/controllerErrors';
import { signMachineInstallationProof, verifyMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { serializeAutomationStoredWorkflowDefinitionRecipeV2 } from '@happier-dev/protocol/automations/automationWorkflowRecipeV2';
import { machinesRoutes } from '@/app/api/routes/machines/machinesRoutes';
import { createAuthenticatedTestApp } from '@/app/api/testkit/sqliteFastify';
import { registerTermsAcceptanceRoutes } from '@/app/legal/termsAcceptanceRoutes';
import { registerAutomationV3Routes } from '@/app/api/routes/automations/registerAutomationV3Routes';
import { HAPPIER_CLOUD_TERMS_VERSION } from '@happier-dev/protocol/auth/hostedTermsAcceptance';
import { admitAutomationRunTx } from '@/app/automations/automationRunAdmissionService';
import { auth } from '@/app/auth/auth';
import { db } from '@/storage/db';
import { inTx } from '@/storage/inTx';
import * as transactions from '@/storage/inTx';
import { restoreEnv, snapshotEnv } from '@/testkit/env';
import { createSessionMachineAccessKeyInTx } from '@/app/accessKeys/sessionMachineAccessKeyMutations';
import { createPresentUserSessionAccessAuthentication } from '@/app/session/access/sessionAccessAuthentication.testkit';
import { enqueuePendingMessage } from '@/app/session/pending/pendingMessageService';
import { createLightSqliteHarness, type LightSqliteHarness } from '@/testkit/lightSqliteHarness';
import { createHostedPresetSandboxProvisioner, startHostedPresetWorker, type HostedPresetSandboxProvisioner } from './hostedPresetWorker';
import { resolvePresenceTimeoutConfig } from '@/app/presence/timeout';
import { readManagedAdmissionState, ManagedMachineError, readStoredOpaquePresetLaunch } from '@/app/machines/managed/managedRows';
import { admitManagedControl } from '@/app/machines/managed/managedMutations';
import { isManagedHomeOwnedControlV1, redactManagedMachineCredentialReferences } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { projectManagedMachine } from '@/app/machines/managed/managedMachineProjection';
import { ManagedMachinePresetStoredContentV1Schema } from '@happier-dev/protocol/machines/managed/managedMachinePresetContentV1';
import { emitHostedPresetWake, subscribeHostedPresetWake } from '@/app/automations/automationScheduleWake';
import { SavedSecretResourceStoredContentV1Schema } from '@happier-dev/protocol/account/settings/savedSecretResourceContentV1';
import { encodeSensitiveContentForAtRestStorage } from '@/app/encryption/sensitiveContentAtRestStorage';
import { admitHostedPresetSandbox, issueHostedPresetControllerJobCapabilityInTx } from '@/app/machines/managed/hostedPresetController';
import { submitManagedAcquire } from '@/app/machines/managed/managedMutations';
import { answerPlatformProbe, createHostedPlainGuest, withPreparedImage } from './hostedPlainGuest.testkit';
import { observeSqliteRequests } from '@/testkit/observeSqliteRequests';
import { managedMachineActionEndpointPathV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';

const homeId = `srv_${'b'.repeat(32)}`;
const initialEnv = snapshotEnv();
const execFileAsync = promisify(execFile);
const workspaceRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
let harness: LightSqliteHarness | undefined;

function deferred(): Readonly<{ promise: Promise<void>; resolve: () => void }> {
    let resolve!: () => void;
    const promise = new Promise<void>(settle => { resolve = settle; });
    return { promise, resolve };
}

/** Simulates newly enrolled guest Machines coming online so ready-only placement binds. */
async function markEnrolledMachinesReady(): Promise<number> {
    const offline = await db.machine.findMany({ where: { active: false }, select: { id: true } });
    if (offline.length === 0) return 0;
    const now = new Date();
    await db.machine.updateMany({ where: { id: { in: offline.map(m => m.id) } }, data: { active: true, lastActiveAt: now } });
    for (const machine of offline) emitHostedPresetWake({ kind: 'machine', machineId: machine.id });
    return offline.length;
}

/** A Home that has been listening long enough to call a computer silent. */
function startWorkerAnHourAgo(options: Parameters<typeof startHostedPresetWorker>[0]) {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - 60 * 60_000 });
    try { return startHostedPresetWorker(options); } finally { vi.useRealTimers(); }
}

// A worker drains all queued Runs for its Home. Give each case its own SQLite database.
beforeEach(async () => {
    harness = await createLightSqliteHarness({ tempDirPrefix: 'hosted-preset-worker-', initAuth: true,
        initEncrypt: true, env: { HAPPIER_SERVER_IDENTITY_ID: homeId, HAPPIER_CANONICAL_SERVER_URL: 'https://home.example.test',
            HAPPIER_PUBLIC_SERVER_URL: 'https://home.example.test' } });
}, 120_000);
afterEach(async () => {
    try { await harness?.close(); } finally { restoreEnv(initialEnv); }
});

it('does no idle database reads with an acknowledged Redis subscription and drains on remote wake', async () => {
    const connection = Object.assign(new EventEmitter(), {
        status: 'ready', subscribe: vi.fn(async () => 1), disconnect: vi.fn(),
    });
    const redisClient = { publish: vi.fn(async () => 1), duplicate: () => connection } as unknown as
        NonNullable<NonNullable<Parameters<typeof subscribeHostedPresetWake>[1]>['redisClient']>;
    const reads = vi.spyOn(transactions, 'inReadSnapshot');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    const worker = startHostedPresetWorker({ serverRole: 'worker', redisEnabled: true, redisClient });
    try {
        await worker.settled();
        reads.mockClear();
        await vi.advanceTimersByTimeAsync(60_000);
        await worker.settled();
        expect(reads).toHaveBeenCalledTimes(0);
        connection.emit('message', 'happier:hosted-preset:wake', randomUUID());
        await worker.settled();
        expect(reads).toHaveBeenCalledTimes(2);
        reads.mockClear();
        connection.status = 'reconnecting';
        connection.emit('close');
        await vi.advanceTimersByTimeAsync(5_000);
        await worker.settled();
        expect(reads).toHaveBeenCalledTimes(3);
        connection.status = 'ready';
        connection.emit('ready');
        await Promise.resolve();
        await worker.settled();
        // Back in touch, it also reads once which sleeping computers got work it could not hear about.
        expect(reads).toHaveBeenCalledTimes(6);
        await vi.advanceTimersByTimeAsync(60_000);
        await worker.settled();
        expect(reads).toHaveBeenCalledTimes(6);
    } finally {
        await worker.stop();
        vi.useRealTimers();
        reads.mockRestore();
    }
});

it('wakes on committed Home-owned Run admission and binds one fresh sandbox', async () => {
    const account = await db.account.create({ data: { encryptionMode: 'plain' } });
    const presetId = randomUUID();
    const app = createAuthenticatedTestApp();
    machinesRoutes(app);
    await app.ready();
    try {
        const saved = await app.inject({ method: 'POST', url: '/v1/machines/presets/create',
            headers: { 'x-test-user-id': account.id }, payload: {
                homeId, id: presetId, owner: { kind: 'account', accountId: account.id },
                contentEncryptionMode: 'plain', retention: { kind: 'unused', afterMs: 60_000, effect: 'delete' },
                wakeOnAcceptedMessage: true, content: { t: 'plain', v: { v: 1, name: 'Hosted Sandbox',
                    hostedProviderSecretRef: { resourceId: randomUUID(), resourceRevision: 1 }, launch: { provider: { pluginId: 'happier.machine.hosted', localId: 'sandbox' },
                        schemaVersion: 1, name: 'Hosted Sandbox', choices: {} } } }, recipients: [],
            } });
        expect(saved.statusCode, saved.body).toBe(200);
    } finally { await app.close(); }
    const recipe = serializeAutomationStoredWorkflowDefinitionRecipeV2({
        v: 2, templateVersion: 2, triggerEvidence: null,
        workflow: { t: 'plain', v: { workspace: { directory: '/repo' }, executionTarget: { kind: 'session' },
            inlineDefinition: { version: 1, blocks: [{ kind: 'action', id: 'notice',
                actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Run' } } }] } } },
        presetTarget: { homeId, presetId },
    });
    if (recipe.kind !== 'available') throw new Error('Recipe serialization failed');
    const automation = await db.automation.create({ data: { accountId: account.id, name: 'Hosted Run',
        enabled: true, templateVersion: 2, templateCiphertext: recipe.serialized } });
    expect(await db.machine.count()).toBe(0);
    const requests: unknown[] = [];
    const sandboxKeys = tweetnacl.sign.keyPair();
    const provisionSandbox: HostedPresetSandboxProvisioner = async ({ job, managed }) => {
        requests.push({ homeId: job.homeId, presetId: job.presetId, requestId: job.requestId, managedId: managed.id });
        return { nativeResource: { vmId: randomUUID() }, installationPublicKey: sandboxKeys.publicKey };
    };
    const worker = startHostedPresetWorker({ redisEnabled: false, provisionSandbox });
    try {
        await worker.settled();
        const now = new Date();
        const admitted = await inTx(tx => admitAutomationRunTx({ tx, accountId: account.id,
            automationId: automation.id, cause: { kind: 'manual', invokedAt: now.getTime() },
            manualIdempotencyKey: randomUUID(), triggerEvidenceEnvelope: null, now,
            }));
        expect(admitted.kind).toBe('admitted');
        if (admitted.kind !== 'admitted') throw new Error('Run admission failed');
        await vi.waitFor(async () => {
            await markEnrolledMachinesReady();
            const run = await db.automationRun.findUniqueOrThrow({ where: { id: admitted.run.id },
                include: { assignments: true } });
            expect(run.managedCreationId).toBeTruthy();
            expect(run.assignments).toHaveLength(1);
            expect(await db.machine.count()).toBe(1);
        });
        worker.wake();
        worker.wake();
        await worker.settled();
        expect(requests).toHaveLength(1);
        expect(requests[0]).toMatchObject({ homeId, presetId, requestId: admitted.run.id });
        const enrolled = await db.machine.findFirstOrThrow({ where: { accountId: account.id } });
        const payload = { version: 1 as const, machineId: enrolled.id,
            installationId: enrolled.installationId!, accountId: account.id,
            nativeCredentialBindingRead: { requestBodyDigest: 'a'.repeat(43) } };
        const proof = signMachineInstallationProof({ payload, privateKey: sandboxKeys.secretKey });
        expect(verifyMachineInstallationProof({ payload, proof,
            publicKey: enrolled.installationPublicKey! })).toBe(true);
        const connection = Object.assign(new EventEmitter(), {
            status: 'ready', subscribe: vi.fn(async () => 1), disconnect: vi.fn(),
        });
        const redisClient = { publish: vi.fn(async () => 1), duplicate: () => connection } as unknown as
            NonNullable<NonNullable<Parameters<typeof subscribeHostedPresetWake>[1]>['redisClient']>;
        const fallbackWorker = startHostedPresetWorker({ serverRole: 'worker', redisEnabled: true,
            redisClient, fallbackPollMs: 25, provisionSandbox });
        try {
            await fallbackWorker.settled();
            connection.emit('close');
            const queued = await db.automationRun.create({ data: {
                accountId: account.id, linkedAccountId: account.id, automationId: automation.id, state: 'queued',
                causeKind: 'manual', causeOccurredAt: new Date(),
                scheduledAt: new Date(), dueAt: new Date(),
            } });
            await vi.waitFor(async () => {
                await markEnrolledMachinesReady();
                const run = await db.automationRun.findUniqueOrThrow({ where: { id: queued.id },
                    include: { assignments: true } });
                expect(run.assignments).toHaveLength(1);
                expect(await db.machine.count()).toBe(2);
            });
            expect(requests).toHaveLength(2);
        } finally { await fallbackWorker.stop(); }
        const unavailableRun = await db.automationRun.create({ data: {
            accountId: account.id, linkedAccountId: account.id, automationId: automation.id, state: 'queued',
            causeKind: 'manual', causeOccurredAt: new Date(),
            scheduledAt: new Date(), dueAt: new Date(),
        } });
        const onError = vi.fn();
        const unavailableWorker = startHostedPresetWorker({ redisEnabled: false,
            provisionSandbox: createHostedPresetSandboxProvisioner({ env: {} }), onError });
        try {
            await unavailableWorker.settled();
            expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'provider_unavailable' }));
            expect(await db.machine.count()).toBe(2);
            expect((await db.automationRun.findUniqueOrThrow({ where: { id: unavailableRun.id },
                include: { assignments: true } })).assignments).toHaveLength(0);
            expect(requests).toHaveLength(2);
        } finally { await unavailableWorker.stop(); }
        onError.mockClear();
        const bindFailureWorker = startHostedPresetWorker({ redisEnabled: false, onError,
            provisionSandbox: async ({ job }) => {
                await db.automationRun.update({ where: { id: job.requestId }, data: { state: 'cancelled' } });
                return { nativeResource: { vmId: 'orphaned-sandbox' },
                    installationPublicKey: sandboxKeys.publicKey };
            } });
        try {
            await bindFailureWorker.settled();
            expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'admission_unavailable' }));
            expect(await db.machine.count()).toBe(2);
        } finally { await bindFailureWorker.stop(); }
    } finally {
        await worker.stop();
    }
});

it('binds a later Account Run while another Account is waiting on its provider', async () => {
    const app = createAuthenticatedTestApp();
    machinesRoutes(app);
    await app.ready();
    const addRun = async (dueAt: Date) => {
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        const presetId = randomUUID();
        const saved = await app.inject({ method: 'POST', url: '/v1/machines/presets/create',
            headers: { 'x-test-user-id': account.id }, payload: {
                homeId, id: presetId, owner: { kind: 'account', accountId: account.id },
                contentEncryptionMode: 'plain', retention: { kind: 'unused', afterMs: 60_000, effect: 'delete' },
                wakeOnAcceptedMessage: true, content: { t: 'plain', v: { v: 1, name: 'Hosted Sandbox',
                    hostedProviderSecretRef: { resourceId: randomUUID(), resourceRevision: 1 }, launch: { provider: { pluginId: 'happier.machine.hosted', localId: 'sandbox' },
                        schemaVersion: 1, name: 'Hosted Sandbox', choices: {} } } }, recipients: [],
            } });
        expect(saved.statusCode, saved.body).toBe(200);
        const automation = await db.automation.create({ data: { accountId: account.id, name: 'Hosted Run',
            enabled: true, templateVersion: 2, templateCiphertext: '{}' } });
        return db.automationRun.create({ data: {
            accountId: account.id, linkedAccountId: account.id, automationId: automation.id, state: 'queued', causeKind: 'manual',
            admittedPresetPlacement: { kind: 'hosted', homeId, presetId },
            causeOccurredAt: dueAt, scheduledAt: dueAt, dueAt,
        } });
    };
    const first = await addRun(new Date(Date.now() - 1_000));
    const firstStarted = deferred();
    const releaseFirst = deferred();
    let firstCalls = 0;
    const worker = startHostedPresetWorker({ onError: () => undefined, provisionSandbox: async ({ job }) => {
        if (job.requestId === first.id) {
            firstCalls++;
            firstStarted.resolve();
            await releaseFirst.promise;
        }
        return { nativeResource: { vmId: job.requestId }, installationPublicKey: tweetnacl.sign.keyPair().publicKey };
    } });
    try {
        await firstStarted.promise;
        const second = await addRun(new Date());
        worker.wake();
        await vi.waitFor(async () => {
            await markEnrolledMachinesReady();
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: second.id }, include: { assignments: true } }))
                .toMatchObject({ assignments: [expect.objectContaining({ machineId: expect.any(String) })] });
        });
        expect(firstCalls).toBe(1);
    } finally {
        releaseFirst.resolve();
        await worker.stop();
        await app.close();
    }
});

it('fails closed without a configured provisioner', async () => {
    const provision = createHostedPresetSandboxProvisioner({ env: {} });
    await expect(provision({ job: { kind: 'hosted_runtime_controller_job', homeId,
        requesterAccountId: randomUUID(), requestId: randomUUID(), presetId: randomUUID() },
        managed: { id: randomUUID() } as Parameters<typeof provision>[0]['managed'],
        signal: new AbortController().signal })).rejects.toMatchObject({ code: 'provider_unavailable' } satisfies Partial<ManagedMachineError>);
});

it('drains past an older non-hosted window and a full page of failed hosted jobs', async () => {
    const account = await db.account.create({ data: { encryptionMode: 'plain' } });
    const presetId = randomUUID();
    const retiredPresetId = randomUUID();
    const app = createAuthenticatedTestApp();
    machinesRoutes(app);
    await app.ready();
    try {
        for (const id of [presetId, retiredPresetId]) {
            const saved = await app.inject({ method: 'POST', url: '/v1/machines/presets/create',
                headers: { 'x-test-user-id': account.id }, payload: {
                    homeId, id, owner: { kind: 'account', accountId: account.id },
                    contentEncryptionMode: 'plain', retention: { kind: 'unused', afterMs: 60_000, effect: 'delete' },
                    wakeOnAcceptedMessage: true, content: { t: 'plain', v: { v: 1, name: 'Hosted',
                        hostedProviderSecretRef: { resourceId: randomUUID(), resourceRevision: 1 }, launch: { provider: { pluginId: 'happier.machine.hosted', localId: 'sandbox' },
                            schemaVersion: 1, name: 'Hosted', choices: {} } } }, recipients: [],
                } });
            expect(saved.statusCode, saved.body).toBe(200);
        }
    } finally { await app.close(); }
    const recipe = (placement: { presetId: string; controllerMachineId?: string }) => {
        const encoded = serializeAutomationStoredWorkflowDefinitionRecipeV2({
            v: 2, templateVersion: 2, triggerEvidence: null, presetTarget: { homeId, ...placement },
            workflow: { t: 'plain', v: { workspace: { directory: '/repo' }, executionTarget: { kind: 'session' },
                inlineDefinition: { version: 1, blocks: [{ kind: 'action', id: 'notice',
                    actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Run' } } }] } } },
        });
        if (encoded.kind !== 'available') throw new Error('Recipe serialization failed');
        return encoded.serialized;
    };
    const controllerMachineId = randomUUID();
    const hosted = await db.automation.create({ data: { accountId: account.id, name: 'Hosted',
        enabled: true, templateVersion: 2, templateCiphertext: recipe({ presetId }) } });
    const failing = await db.automation.create({ data: { accountId: account.id, name: 'Failing hosted jobs',
        enabled: true, templateVersion: 2, templateCiphertext: recipe({ presetId }) } });
    const controller = await db.automation.create({ data: { accountId: account.id, name: 'Offline controller',
        enabled: true, templateVersion: 2, templateCiphertext: recipe({ presetId, controllerMachineId }) } });
    const due = new Date(Date.now() - 3_600_000);
    await db.automationRun.createMany({ data: Array.from({ length: 32 }, () => ({
        accountId: account.id, linkedAccountId: account.id, automationId: controller.id, state: 'queued', causeKind: 'manual',
        admittedPresetPlacement: { kind: 'controller', homeId, presetId, controllerMachineId, controllerInstallationId: randomUUID() },
        causeOccurredAt: due, scheduledAt: due, dueAt: due,
    })) });
    const eligible = await inTx(tx => admitAutomationRunTx({ tx, accountId: account.id, automationId: hosted.id,
        cause: { kind: 'manual', invokedAt: Date.now() }, manualIdempotencyKey: randomUUID(),
        triggerEvidenceEnvelope: null, now: new Date(), }));
    if (eligible.kind !== 'admitted') throw new Error(`Fixture not admitted: ${eligible.kind}`);
    const rejected = Array.from({ length: 32 }, () => randomUUID());
    await db.automationRun.createMany({ data: rejected.map(id => ({
        id, accountId: account.id, linkedAccountId: account.id, automationId: failing.id, state: 'queued', causeKind: 'manual',
        admittedPresetPlacement: { kind: 'hosted', homeId, presetId },
        causeOccurredAt: due, scheduledAt: due, dueAt: due,
    })) });
    await db.automation.update({ where: { id: hosted.id }, data: {
        templateCiphertext: recipe({ presetId: retiredPresetId }),
    } });
    const afterEdit = await inTx(tx => admitAutomationRunTx({ tx, accountId: account.id, automationId: hosted.id,
        cause: { kind: 'manual', invokedAt: Date.now() }, manualIdempotencyKey: randomUUID(),
        triggerEvidenceEnvelope: null, now: new Date(), }));
    if (afterEdit.kind !== 'admitted') throw new Error(`Fixture not admitted: ${afterEdit.kind}`);
    await db.managedMachinePreset.delete({ where: { id: retiredPresetId } });
    const requested: string[] = [];
    const worker = startHostedPresetWorker({ onError: () => undefined, provisionSandbox: async ({ job }) => {
        if (job.requesterAccountId !== account.id) throw new ManagedMachineError('provider_unavailable');
        requested.push(job.requestId);
        if (job.requestId !== eligible.run.id) throw new ManagedMachineNativeRefusal('credential_unavailable');
        expect(job.presetId).toBe(presetId);
        return { nativeResource: { vmId: 'drained' }, installationPublicKey: tweetnacl.sign.keyPair().publicKey };
    } });
    try {
        await worker.settled();
        await markEnrolledMachinesReady();
        await worker.settled();
        const run = await db.automationRun.findUniqueOrThrow({ where: { id: eligible.run.id },
            include: { assignments: true } });
        expect(run.assignments).toHaveLength(1);
        expect(new Set(requested)).toEqual(new Set([...rejected, eligible.run.id]));
        expect(requested).toHaveLength(33);
        const failed = await db.automationRun.count({ where: {
            id: { in: rejected }, state: 'failed', revision: 1, errorCode: 'credential_unavailable',
        } });
        expect(failed).toBe(rejected.length);
        const refused = await db.automationRun.findUniqueOrThrow({ where: { id: afterEdit.run.id } });
        expect(refused).toMatchObject({ state: 'failed', errorCode: 'preset_not_found' });
    } finally {
        await worker.stop();
        await db.automation.updateMany({ where: { id: { in: [controller.id, hosted.id, failing.id] } }, data: { enabled: false } });
    }
});

it.each([
    { lifetime: 'finite Run', retention: { kind: 'unused', afterMs: 60_000, effect: 'delete' }, stopWhenQuiet: undefined, autoStopInterval: 60 },
    { lifetime: 'persistent Machine', retention: { kind: 'until-delete' }, stopWhenQuiet: undefined, autoStopInterval: 0 },
    { lifetime: 'never quiet-stop Machine', retention: { kind: 'unused', afterMs: 60_000, effect: 'stop' }, stopWhenQuiet: false, autoStopInterval: 0 },
] as const)('Daytona lifetime: preserves the admitted $lifetime in the native create request', async ({ retention, stopWhenQuiet, autoStopInterval }) => {
    const account = await db.account.create({ data: { encryptionMode: 'plain' } });
    const resourceId = randomUUID();
    const presetId = randomUUID();
    const secret = 'daytona_hosted_worker_secret';
    await db.savedSecretResource.create({ data: {
        id: resourceId, ownerAccountId: account.id, displayName: 'Daytona', kind: 'token', revision: 1,
        encryptionMode: 'plain', storedContent: encodeSensitiveContentForAtRestStorage({
            contentMode: 'plain', keyPath: ['storage', 'saved_secret_resource', resourceId, 'v1'],
            contentSchema: SavedSecretResourceStoredContentV1Schema,
            content: { t: 'plain', v: { v: 1, name: 'Daytona', kind: 'token', value: secret,
                hostedWorkerConsents: [{ service: 'always_on', purpose: 'cloud_machine_wake' }] } },
        }),
    } });
    const app = createAuthenticatedTestApp();
    machinesRoutes(app);
    await app.ready();
    try {
        const saved = await app.inject({ method: 'POST', url: '/v1/machines/presets/create',
            headers: { 'x-test-user-id': account.id }, payload: {
                homeId, id: presetId, owner: { kind: 'account', accountId: account.id },
                contentEncryptionMode: 'plain', retention, wakeOnAcceptedMessage: true,
                ...(stopWhenQuiet === undefined ? {} : { stopWhenQuiet }),
                content: { t: 'plain', v: { v: 1, name: 'Daytona sandbox',
                    hostedProviderSecretRef: { resourceId, resourceRevision: 1 },
                    ...withPreparedImage({ provider: { pluginId: 'happier.machine.daytona', localId: 'daytona' },
                        schemaVersion: 1, name: 'Daytona sandbox', choices: { snapshot: 'daytona-small' } },
                        { snapshotId: 'snapshot-1', name: 'prepared', organizationId: 'org-owned' }),
                } }, recipients: [],
            } });
        expect(saved.statusCode, saved.body).toBe(200);
    } finally { await app.close(); }
    const recipe = serializeAutomationStoredWorkflowDefinitionRecipeV2({
        v: 2, templateVersion: 2, triggerEvidence: null,
        workflow: { t: 'plain', v: { workspace: { directory: '/repo' }, executionTarget: { kind: 'session' },
            inlineDefinition: { version: 1, blocks: [{ kind: 'action', id: 'notice',
                actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Run' } } }] } } },
        presetTarget: { homeId, presetId },
    });
    if (recipe.kind !== 'available') throw new Error('Recipe serialization failed');
    const automation = await db.automation.create({ data: { accountId: account.id, name: 'Daytona Run',
        enabled: true, templateVersion: 2, templateCiphertext: recipe.serialized } });
    const now = new Date();
    const admitted = await inTx(tx => admitAutomationRunTx({ tx, accountId: account.id,
        automationId: automation.id, cause: { kind: 'manual', invokedAt: now.getTime() },
        manualIdempotencyKey: randomUUID(), triggerEvidenceEnvelope: null, now,
    }));
    expect(admitted.kind).toBe('admitted');
    if (admitted.kind !== 'admitted') throw new Error('Run admission failed');
    const job = await transactions.inReadSnapshot(tx => issueHostedPresetControllerJobCapabilityInTx(tx, {
        homeId, requesterAccountId: account.id, requestId: admitted.run.id, presetId,
    }));
    const opened = await admitHostedPresetSandbox({ job });
    expect(opened.machine.retention).toEqual(autoStopInterval === 0 ? { kind: 'until-delete' } : retention);
    const guest = createHostedPlainGuest(homeId);
    const creates: unknown[] = [];
    // Only the third-party HTTP boundary is stubbed; admission, hosted dispatch,
    // credential materialization and the Daytona adapter all execute normally.
    const request = vi.fn<typeof fetch>(async (url, init) => {
        const location = new URL(String(url));
        expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${secret}`);
        if (location.origin === 'https://app.daytona.io' && location.pathname === '/api/sandbox' && init?.method === 'POST') {
            creates.push(JSON.parse(new TextDecoder().decode(init.body as Uint8Array)));
            return Response.json({ id: 'daytona-owned', name: `happier-${opened.machine.id}`, state: 'started',
                organizationId: 'org-owned', toolboxProxyUrl: 'https://proxy.app.daytona.io/toolbox',
                labels: { 'happier-managed-id': opened.machine.id }, autoDeleteInterval: -1 });
        }
        if (location.origin === 'https://proxy.app.daytona.io'
            && location.pathname === '/toolbox/daytona-owned/process/execute') {
            return Response.json({ exitCode: 0, result: JSON.stringify({ exitCode: 0,
                stdoutBase64: encodeBase64(new TextEncoder().encode(answerPlatformProbe(
                    JSON.parse(new TextDecoder().decode(init?.body as Uint8Array)).command) ?? JSON.stringify(guest.facts)), 'base64'),
                stderrBase64: '',
            }) });
        }
        throw new Error(`Unexpected Daytona request: ${location.href}`);
    });
    const provision = createHostedPresetSandboxProvisioner({ env: {}, fetch: request });
    await expect(provision({ job, managed: opened.machine,
        ...('presetContent' in opened ? { presetContent: opened.presetContent } : {}),
        signal: new AbortController().signal,
    })).resolves.toMatchObject({ nativeResource: { sandboxId: 'daytona-owned' }, hostedInstallation: guest.facts });
    expect(creates).toEqual([expect.objectContaining({
        autoStopInterval, autoPauseInterval: 0, autoDeleteInterval: -1,
    })]);
    expect(creates[0]).not.toHaveProperty('ttlMinutes');
});

it.each(['consented', 'quiet-stop', 'deleted-while-away', 'retention-delete', 'unreported', 'unresolved-transient', 'unresolved-late', 'unresolved-cancelled', 'stopped-before-create', 'orphaned-bootstrap', 'terms-required', 'terms-consented', 'account-erasure', 'provider-refused', 'edited-after-admission', 'interrupted', 'concurrent', 'unconsented', 'missing-ref', 'home-without-providers'] as const)(
    'uses the bundled E2B provider with a %s Saved Secret binding', async scenario => {
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        const resourceId = randomUUID();
        const presetId = randomUUID();
        const secret = 'e2b_hosted_worker_secret';
        await db.savedSecretResource.create({ data: {
            id: resourceId, ownerAccountId: account.id, displayName: 'E2B', kind: 'token', revision: 1,
            encryptionMode: 'plain', storedContent: encodeSensitiveContentForAtRestStorage({
                contentMode: 'plain', keyPath: ['storage', 'saved_secret_resource', resourceId, 'v1'],
                contentSchema: SavedSecretResourceStoredContentV1Schema,
                content: { t: 'plain', v: { v: 1, name: 'E2B', kind: 'token', value: secret,
                    ...(scenario === 'unconsented' ? {} : { hostedWorkerConsents: [
                        { service: 'always_on', purpose: 'cloud_machine_wake' },
                    ] }) } },
            }),
        } });
        const app = createAuthenticatedTestApp();
        machinesRoutes(app);
        await app.ready();
        try {
            const saved = await app.inject({ method: 'POST', url: '/v1/machines/presets/create',
                headers: { 'x-test-user-id': account.id }, payload: {
                    homeId, id: presetId, owner: { kind: 'account', accountId: account.id },
                    contentEncryptionMode: 'plain', retention: { kind: 'unused', afterMs: 60_000,
                        effect: scenario === 'quiet-stop' || scenario === 'deleted-while-away' ? 'stop' : 'delete' },
                    wakeOnAcceptedMessage: true, content: { t: 'plain', v: { v: 1, name: 'E2B sandbox',
                        ...(scenario === 'missing-ref' || scenario === 'home-without-providers'
                            ? {} : { hostedProviderSecretRef: { resourceId, resourceRevision: 1 } }),
                        ...(scenario === 'home-without-providers'
                            ? { funding: { kind: 'home', size: 'small' } } : {}),
                        ...withPreparedImage({ provider: { pluginId: 'happier.machine.e2b', localId: 'e2b' },
                            schemaVersion: 1, name: 'E2B sandbox', choices: { templateId: 'base', timeoutSeconds: 300 } },
                            { name: 'prepared', templateId: 'kept-image', buildId: 'build-1', launch: { templateId: 'kept-image', size: 'small' } }),
                        // Without a kept image, the first start waits for E2B to copy its base.
                        ...(scenario === 'stopped-before-create' ? { preparation: undefined, prepared: undefined } : {}),
                    } }, recipients: [],
                } });
            expect(saved.statusCode, saved.body).toBe(200);
        } finally { await app.close(); }
        if (scenario === 'terms-consented') {
            await db.accountLegalAcceptance.create({ data: {
                accountId: account.id,
                termsVersion: HAPPIER_CLOUD_TERMS_VERSION,
                context: 'provider_key_attachment',
                acceptedAt: new Date(),
            } });
        }
        const recipe = serializeAutomationStoredWorkflowDefinitionRecipeV2({
            v: 2, templateVersion: 2, triggerEvidence: null,
            workflow: { t: 'plain', v: { workspace: { directory: '/repo' }, executionTarget: { kind: 'session' },
                inlineDefinition: { version: 1, blocks: [{ kind: 'action', id: 'notice',
                    actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Run' } } }] } } },
            presetTarget: { homeId, presetId },
        });
        if (recipe.kind !== 'available') throw new Error('Recipe serialization failed');
        const automation = await db.automation.create({ data: { accountId: account.id, name: 'E2B Run',
            enabled: true, templateVersion: 2, templateCiphertext: recipe.serialized } });
        const now = new Date();
        const admitted = await inTx(tx => admitAutomationRunTx({ tx, accountId: account.id,
            automationId: automation.id, cause: { kind: 'manual', invokedAt: now.getTime() },
            manualIdempotencyKey: randomUUID(), triggerEvidenceEnvelope: null, now,
            }));
        expect(admitted.kind).toBe('admitted');
        if (admitted.kind !== 'admitted') throw new Error('Run admission failed');
        const checkHostedTerms = scenario === 'terms-required' || scenario === 'terms-consented';
        const termsEnv = { ...process.env, HAPPIER_CANONICAL_SERVER_URL: 'https://api.happier.dev' };
        if (checkHostedTerms) {
            const legal = createAuthenticatedTestApp();
            registerTermsAcceptanceRoutes(legal, termsEnv);
            try {
                const accepted = await legal.inject({ method: 'POST', url: '/v1/account/legal/terms-acceptance',
                    headers: { 'x-test-user-id': account.id }, payload: {
                        context: scenario === 'terms-consented' ? 'cloud_machine' : 'always_on',
                        termsAcceptance: { version: HAPPIER_CLOUD_TERMS_VERSION },
                    } });
                expect(accepted.statusCode, accepted.body).toBe(200);
            } finally { await legal.close(); }
        }
        const recoverSubmitted = scenario === 'unreported' || scenario === 'unresolved-transient'
            || scenario === 'unresolved-late' || scenario === 'unresolved-cancelled';
        if (recoverSubmitted) {
            const job = await transactions.inReadSnapshot(tx => issueHostedPresetControllerJobCapabilityInTx(tx, {
                homeId, requesterAccountId: account.id, requestId: admitted.run.id, presetId,
            }));
            const opened = await admitHostedPresetSandbox({ job });
            expect((await submitManagedAcquire({ homeId, requestId: job.requestId, managedId: opened.machine.id,
                expectedIntentRevision: opened.machine.intentRevision })).submitted).toBe(true);
        }
        const sandboxKeys = tweetnacl.sign.keyPair();
        const guestHome = scenario === 'interrupted'
            ? await mkdtemp(join(tmpdir(), 'hosted-preset-guest-')) : undefined;
        const guestEnvironment = {
            PATH: process.env.PATH,
            HOME: guestHome,
            HAPPIER_HOME_DIR: guestHome,
            TSX_TSCONFIG_PATH: join(workspaceRoot, 'apps/cli/tsconfig.json'),
        };
        const guestNodeArgs = ['--conditions=happier-source', '--import', './packages/cli-common/registerSourceRuntime.mjs'];
        const runGuestNode = (...args: string[]) => execFileAsync(process.execPath, [...guestNodeArgs, ...args], {
            cwd: workspaceRoot, env: guestEnvironment,
        });
        const readGuestIdentity = async () => JSON.parse((await runGuestNode('--input-type=module', '-e',
            "import { readOrCreateInstallationIdentity } from './apps/cli/src/daemon/identity/store.ts'; process.stdout.write(JSON.stringify(await readOrCreateInstallationIdentity()));",
        )).stdout);
        const guest = guestHome ? createHostedPlainGuest(homeId,
            tweetnacl.sign.keyPair.fromSecretKey(Buffer.from((await readGuestIdentity()).privateKey, 'base64url')),
            JSON.parse((await runGuestNode('./apps/cli/src/index.ts', 'machine', 'installation-public-key', '--format=installation')).stdout))
            : createHostedPlainGuest(homeId, sandboxKeys);
        const calls: string[] = [];
        let interruptBootstrap = scenario === 'interrupted' || scenario === 'concurrent';
        let allocationAtBootstrap: unknown;
        const releaseInterruptedBootstrap = deferred();
        const frame = (value: unknown, flags = 0) => {
            const bytes = Buffer.from(JSON.stringify(value));
            const header = Buffer.alloc(5);
            header[0] = flags;
            header.writeUInt32BE(bytes.length, 1);
            return Buffer.concat([header, bytes]);
        };
        let recoverReads = 0;
        let copyReady = scenario !== 'stopped-before-create';
        const copyAwaited = deferred();
        let acquireRequests = 0;
        const createKeys = new Set<string>();
        const recoveryEntered = deferred();
        const releaseRecovery = deferred();
        let recoverySignal: AbortSignal | undefined;
        let deleted = false;
        let sandboxState: 'running' | 'paused' = 'running';
        let createdForSeconds: number | undefined;
        const renewedForSeconds: number[] = [];
        let refuseResume = false;
        let refuseKey = false;
        let loseResumeAnswer = false;
        let duringPause: (() => Promise<void>) | undefined;
        let duringResume: ((signal?: AbortSignal | null) => Promise<void>) | undefined;
        let refuseDelete = scenario === 'account-erasure' || scenario === 'orphaned-bootstrap' || scenario === 'retention-delete';
        const fakeE2bFetch = vi.fn<typeof fetch>(async (url, init) => {
            const location = new URL(String(url));
            calls.push(location.href);
            if (refuseKey && location.origin === 'https://api.e2b.app') return location.pathname === '/v2/sandboxes'
                ? Response.json([]) : new Response(null, { status: 401 });
            if (deleted && location.origin === 'https://api.e2b.app' && location.pathname === '/v2/sandboxes'
                && init?.method === 'GET') return Response.json([]);
            if (recoverSubmitted && location.origin === 'https://api.e2b.app'
                && location.pathname === '/v2/sandboxes' && init?.method === 'GET') {
                recoverReads++;
                if (scenario === 'unresolved-cancelled' && recoverReads === 1) {
                    recoverySignal = init.signal ?? undefined;
                    recoveryEntered.resolve();
                    await releaseRecovery.promise;
                    return Response.json([]);
                }
                if (scenario === 'unresolved-late' && recoverReads <= 3
                    || scenario === 'unresolved-transient' && recoverReads === 1) return Response.json([]);
                const row = await db.managedMachine.findFirstOrThrow({ where: { presetId }, select: { id: true } });
                return Response.json([{ sandboxID: 'sandbox-1', metadata: { 'happier-managed-id': row.id } }]);
            }
            if (location.origin === 'https://api.e2b.app' && location.pathname === '/v2/sandboxes'
                && init?.method === 'POST') {
                acquireRequests++;
                expect(new Headers(init.headers).get('x-api-key')).toBe(secret);
                const create = JSON.parse(new TextDecoder().decode(init.body as Uint8Array));
                // The kept image, or the copy of E2B's base in the preset's size; never the base itself, which Happier does not fit in.
                expect(['kept-image', 'base-copy']).toContain(create.templateID);
                createdForSeconds = create.timeout;
                if (scenario === 'provider-refused') return new Response(null, { status: 403 });
                createKeys.add(new Headers(init.headers).get('idempotency-key')!);
                // E2B is still busy with the create that an earlier Home sent.
                if (scenario === 'unresolved-late') return Response.json({ error_code: 'idempotency_in_progress' }, { status: 409 });
                return Response.json({ sandboxID: 'sandbox-1' });
            }
            if (location.pathname === '/templates/aliases/happier-base-2cpu-4gb') return Response.json({ templateID: 'base-copy', public: false });
            if (location.pathname === '/templates/base-copy') {
                if (!copyReady) copyAwaited.resolve();
                return Response.json({ templateID: 'base-copy', buildID: 'copy-build', public: false,
                    names: ['team/happier-base-2cpu-4gb'], builds: [{ buildID: 'copy-build', status: copyReady ? 'ready' : 'building' }] });
            }
            if (scenario === 'stopped-before-create' && !acquireRequests && location.pathname === '/v2/sandboxes' && init?.method === 'GET') return Response.json([]);
            if (location.origin === 'https://api.e2b.app' && location.pathname === '/sandboxes/sandbox-1') {
                if (init?.method === 'DELETE') {
                    if (refuseDelete) return new Response(null, { status: 503 });
                    deleted = true;
                    return new Response(null, { status: 204 });
                }
                if (deleted) return new Response(null, { status: 404 });
                return Response.json({ sandboxID: 'sandbox-1', state: sandboxState, endAt: new Date(Date.now() + 3_600_000).toISOString(),
                    envdAccessToken: 'guest-token', metadata: { 'happier-managed-id': (await db.managedMachine.findFirstOrThrow({
                        where: { presetId }, select: { id: true },
                    })).id } });
            }
            if (location.pathname === '/sandboxes/sandbox-1/pause') {
                await duringPause?.();
                sandboxState = 'paused';
                return new Response(null, { status: 204 });
            }
            if (location.pathname === '/sandboxes/sandbox-1/timeout') {
                renewedForSeconds.push(JSON.parse(new TextDecoder().decode(init?.body as Uint8Array)).timeout);
                return new Response(null, { status: 204 });
            }
            if (location.pathname === '/v2/sandboxes/sandbox-1/connect') {
                if (deleted) return new Response(null, { status: 404 });
                if (refuseResume) return new Response(null, { status: 500 });
                await duringResume?.(init?.signal);
                if (deleted) return new Response(null, { status: 404 });
                sandboxState = 'running';
                if (loseResumeAnswer) return new Response(null, { status: 502 });
                return Response.json({ sandboxID: 'sandbox-1', envdAccessToken: 'guest-token' });
            }
            if (location.pathname === '/process.Process/Start') {
                const interrupted = interruptBootstrap;
                if (interrupted) {
                    const row = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
                    allocationAtBootstrap = readStoredOpaquePresetLaunch(row.launch).content;
                    if (scenario === 'concurrent') await releaseInterruptedBootstrap.promise;
                }
                const { process } = JSON.parse(new TextDecoder().decode((init?.body as Uint8Array).subarray(5)));
                let stdout: string;
                const command = process.args.join(' ');
                if (scenario === 'orphaned-bootstrap') stdout = answerPlatformProbe(command) ?? 'invalid-key';
                else if (guestHome && command.includes('installation-public-key')) {
                    stdout = (await runGuestNode('./apps/cli/src/index.ts', 'machine', 'installation-public-key', '--format=installation')).stdout.trim();
                } else stdout = interrupted ? '' : await guest.runE2b(process);
                return new Response(Buffer.concat([
                    frame({ event: { start: { pid: 1 } } }),
                    frame({ event: { data: { stdout: encodeBase64(new TextEncoder().encode(stdout), 'base64') } } }),
                    frame({ event: { end: { exited: true, exitCode: interrupted ? 19 : 0 } } }), frame({}, 2),
                ]), { status: 200 });
            }
            throw new Error(`Unexpected E2B request: ${location.href}`);
        });
        const onError = vi.fn();
        const provision = createHostedPresetSandboxProvisioner({ env: {}, fetch: fakeE2bFetch });

        const previousCanonicalUrl = process.env.HAPPIER_CANONICAL_SERVER_URL;
        if (checkHostedTerms) process.env.HAPPIER_CANONICAL_SERVER_URL = termsEnv.HAPPIER_CANONICAL_SERVER_URL;
        const worker = startHostedPresetWorker({ redisEnabled: false, fetch: fakeE2bFetch, onError, provisionSandbox: async input => {
            if (input.job.presetId === presetId && scenario === 'edited-after-admission') {
                const row = await db.managedMachinePreset.findFirstOrThrow({ where: { id: presetId } });
                const snapshot = readStoredOpaquePresetLaunch(row.launch);
                const content = ManagedMachinePresetStoredContentV1Schema.parse(snapshot.content);
                if (content.t !== 'plain' || !content.v.launch) throw new Error('Expected the saved E2B launch');
                await db.managedMachinePreset.updateMany({ where: { id: presetId }, data: {
                    revision: { increment: 1 },
                    launch: { ...snapshot, content: { t: 'plain', v: {
                        ...content.v, launch: { ...content.v.launch, choices: { templateId: 'edited', timeoutSeconds: 300 } },
                    } } },
                } });
            }
            return await provision(input);
        } });
        let competingWorker: ReturnType<typeof startHostedPresetWorker> | undefined;
        try {
            if (scenario === 'unresolved-cancelled') {
                await Promise.race([recoveryEntered.promise, worker.settled()]);
                expect(recoverySignal).toBeDefined();
                const api = createAuthenticatedTestApp();
                registerAutomationV3Routes(api);
                try {
                    const cancel = { method: 'POST' as const, url: `/v3/automations/runs/${admitted.run.id}/cancel` };
                    const other = await db.account.create({ data: { encryptionMode: 'plain' } });
                    const refused = await api.inject({ ...cancel, headers: { 'x-test-user-id': other.id } });
                    expect(refused.statusCode, refused.body).toBe(404);
                    expect(recoverySignal?.aborted).toBe(false);
                    const response = await api.inject({ ...cancel, headers: { 'x-test-user-id': account.id } });
                    expect(response.statusCode, response.body).toBe(200);
                    expect(response.json()).toMatchObject({ run: { state: 'cancelled' } });
                } finally { await api.close(); }
                expect(recoverySignal?.aborted).toBe(true);
                releaseRecovery.resolve();
                await worker.settled();
                expect(recoverReads).toBe(1);
                expect(await db.automationRunAssignment.count({ where: { runId: admitted.run.id } })).toBe(0);
                const machine = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
                expect(machine).toMatchObject({ allocation: 'may-exist', enrolledMachineId: null });
                await worker.stop();
                const restarted = startHostedPresetWorker({ redisEnabled: false, fetch: fakeE2bFetch, onError });
                try {
                    await restarted.settled();
                    expect(deleted).toBe(true);
                    expect(await db.managedMachine.findUniqueOrThrow({ where: { id: machine.id } }))
                        .toMatchObject({ allocation: 'confirmed-absent', creationState: 'canceled' });
                    expect(acquireRequests).toBe(0);
                } finally { await restarted.stop(); }
                return;
            }
            if (scenario === 'stopped-before-create') {
                await Promise.race([copyAwaited.promise, worker.settled()]);
                await worker.stop();
                expect(await db.managedMachine.findFirstOrThrow({ where: { presetId } })).toMatchObject({ allocation: 'may-exist' });
                expect(acquireRequests).toBe(0);
                copyReady = true;
                const restarted = startHostedPresetWorker({ redisEnabled: false, fetch: fakeE2bFetch, onError });
                try {
                    // This Home has no guest payload to install, so the new computer is removed again a moment later.
                    await vi.waitFor(() => expect(deleted).toBe(true), { timeout: 5_000 });
                    expect(acquireRequests).toBe(1);
                } finally { await restarted.stop(); }
                return;
            }
            if (scenario === 'concurrent') {
                await vi.waitFor(() => {
                    expect(allocationAtBootstrap).toMatchObject({ t: 'plain', v: { nativeResult: { kind: 'bound' } } });
                });
                interruptBootstrap = false;
                competingWorker = startHostedPresetWorker({ redisEnabled: false, onError, provisionSandbox: provision });
                await competingWorker.settled();
                await markEnrolledMachinesReady();
                await competingWorker.settled();
                const beforeFailure = await db.automationRunAssignment.findFirstOrThrow({ where: { runId: admitted.run.id } });
                const errorsBeforeFailure = onError.mock.calls.length;
                releaseInterruptedBootstrap.resolve();
                await worker.settled();
                expect(onError.mock.calls.slice(errorsBeforeFailure)).toContainEqual([expect.objectContaining({ code: 'remote_command_failed' })]);
                expect(await db.automationRunAssignment.findMany({ where: { runId: admitted.run.id } })).toEqual([beforeFailure]);
                expect(calls.filter(url => url === 'https://api.e2b.app/v2/sandboxes')).toHaveLength(1);
                // One interrupted first command, then the competing worker's first command, key read and bootstrap.
                expect(calls.filter(url => new URL(url).pathname === '/process.Process/Start')).toHaveLength(6);
                return;
            }
            await worker.settled();
            if (scenario !== 'consented' && scenario !== 'retention-delete' && scenario !== 'account-erasure' && await markEnrolledMachinesReady() > 0) {
                await worker.settled();
            }
            if (scenario === 'orphaned-bootstrap') {
                const run = await db.automationRun.findUniqueOrThrow({
                    where: { id: admitted.run.id }, include: { assignments: true },
                });
                const machine = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
                expect(run).toMatchObject({ state: 'failed', errorCode: 'provider_unavailable', assignments: [] });
                expect(machine.enrolledMachineId).toBeNull();
                expect(deleted).toBe(false);
                expect(machine.allocation).toBe('bound');
                await worker.stop();
                refuseDelete = false;
                const restarted = startHostedPresetWorker({ redisEnabled: false, fetch: fakeE2bFetch, onError });
                try {
                    await restarted.settled();
                    expect(deleted).toBe(true);
                    expect(await db.managedMachine.findUniqueOrThrow({ where: { id: machine.id } }))
                        .toMatchObject({ allocation: 'confirmed-absent' });
                } finally { await restarted.stop(); }
                return;
            }
            if (scenario === 'terms-required') {
                expect(await db.automationRun.findUniqueOrThrow({ where: { id: admitted.run.id } }))
                    .toMatchObject({ state: 'failed', errorCode: 'terms_acceptance_required' });
                expect(await db.managedMachine.count({ where: { presetId } })).toBe(0);
                expect(calls.filter(url => url === 'https://api.e2b.app/v2/sandboxes')).toHaveLength(0);
                return;
            }
            if (scenario === 'terms-consented') {
                expect(await db.automationRunAssignment.count({ where: { runId: admitted.run.id } })).toBe(1);
                expect(calls.filter(url => url === 'https://api.e2b.app/v2/sandboxes')).toHaveLength(1);
                return;
            }
            if (scenario === 'account-erasure') {
                const { deleteAccountForErasure, finishPendingAccountErasures } = await import('../plugins/data/accountDataErase');
                const machine = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
                expect(machine).toMatchObject({ allocation: 'bound', enrolledMachineId: expect.any(String) });
                const lease = await db.hostedSandboxLease.create({ data: {
                    accountId: account.id, managedMachineId: machine.id, provider: 'e2b',
                    providerResourceId: 'sandbox-1', resourceTier: 'standard_2vcpu_4gb', status: 'running',
                    reservedCredits: 1_000, includedReservedCredits: 1_000, startedAt: new Date(),
                    expiresAt: new Date(Date.now() + 300_000), fenceToken: randomUUID(),
                } });
                await worker.stop();
                vi.stubGlobal('fetch', fakeE2bFetch);
                try {
                    await expect(deleteAccountForErasure({ accountId: account.id })).resolves.toMatchObject({
                        status: 'disabled_pending_completion', unconfirmedMachines: [{ managedId: machine.id }],
                    });
                    expect(deleted).toBe(false);
                    expect(await db.hostedSandboxLease.findUniqueOrThrow({ where: { id: lease.id } }))
                        .toMatchObject({ status: 'running', endedAt: null });
                    refuseDelete = false;
                    await finishPendingAccountErasures();
                    expect(deleted).toBe(true);
                    await expect(db.managedMachine.findUnique({ where: { id: machine.id } })).resolves.toBeNull();
                    await expect(db.hostedSandboxLease.findUnique({ where: { id: lease.id } })).resolves.toBeNull();
                    const effects = [...calls];
                    await finishPendingAccountErasures();
                    expect(calls).toEqual(effects);
                } finally { vi.unstubAllGlobals(); }
                return;
            }
            if (scenario === 'provider-refused') {
                const where = { id: admitted.run.id };
                const refused = await db.automationRun.findUniqueOrThrow({ where });
                expect(refused).toMatchObject({
                    state: 'failed', errorCode: 'credential_unavailable', revision: admitted.run.revision + 1,
                });
                expect(refused.finishedAt).not.toBeNull();
                worker.wake();
                await worker.settled();
                expect(await db.automationRun.findUniqueOrThrow({ where })).toEqual(refused);
                expect(calls).toEqual(['https://api.e2b.app/v2/sandboxes']);
                expect(await db.automationRunAssignment.count({ where: { runId: admitted.run.id } })).toBe(0);
                return;
            }
            if (scenario === 'unresolved-transient' || scenario === 'unresolved-late') {
                // Nothing with this computer's mark: the create is sent again under the same key, so there is never a second one.
                expect({ recoverReads, acquireRequests }).toEqual(scenario === 'unresolved-late'
                    ? { recoverReads: 4, acquireRequests: 3 } : { recoverReads: 1, acquireRequests: 1 });
                expect([...createKeys]).toEqual([(await db.managedMachine.findFirstOrThrow({ where: { presetId } })).id]);
                expect(await db.automationRunAssignment.count({ where: { runId: admitted.run.id } })).toBe(1);
            }
            if (scenario === 'unreported') {
                expect(calls.filter(url => new URL(url).pathname === '/v2/sandboxes')).toHaveLength(1);
                expect(calls.filter(url => new URL(url).pathname === '/v2/sandboxes' &&
                    url === 'https://api.e2b.app/v2/sandboxes')).toHaveLength(0);
            }
            if (scenario === 'interrupted') {
                const row = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
                const qualifiedResult = { kind: 'bound', resource: {
                    contributionRef: { pluginId: 'happier.machine.e2b', localId: 'e2b' },
                    schemaVersion: 1, origin: 'created', value: { sandboxId: 'sandbox-1', managedId: row.id },
                } };
                expect(allocationAtBootstrap).toMatchObject({ t: 'plain', v: { nativeResult: qualifiedResult } });
                expect(row).toMatchObject({ allocation: 'bound', enrolledMachineId: null });
                expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'remote_command_failed' }));
                expect(await db.automationRunAssignment.count({ where: { runId: admitted.run.id } })).toBe(0);
                const { publicKey: originalKey } = await readGuestIdentity();
                interruptBootstrap = false;
                worker.wake();
                await worker.settled();
                await markEnrolledMachinesReady();
                await worker.settled();
                expect(await db.automationRunAssignment.count({ where: { runId: admitted.run.id } })).toBe(1);
                expect(calls.filter(url => url === 'https://api.e2b.app/v2/sandboxes')).toHaveLength(1);
                const enrolled = await db.machine.findFirstOrThrow({ where: { accountId: account.id } });
                const { publicKey: restartedKey } = await readGuestIdentity();
                expect({ cliReused: restartedKey === originalKey,
                    keysMatch: encodeBase64(enrolled.installationPublicKey!, 'base64url') === restartedKey,
                }).toEqual({ cliReused: true, keysMatch: true });
                return;
            }
            if (scenario === 'retention-delete') {
                const row = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
                expect(row.retention).toEqual({ kind: 'unused', afterMs: 60_000, effect: 'delete' });
                expect(row.enrolledMachineId).not.toBeNull();
                expect(deleted).toBe(false);
                // A Machine row starts with a server timestamp even if no daemon has connected.
                await db.machine.update({ where: { id: row.enrolledMachineId! }, data: {
                    lastActiveAt: new Date(Date.now() - resolvePresenceTimeoutConfig().machineTimeoutMs - 120_000),
                } });
                await db.managedMachine.update({ where: { id: row.id }, data: { createdAt: new Date(Date.now() - 60 * 60_000),
                    observation: { ...row.observation as object, observedAt: Date.now() - 60 * 60_000 } } });
                worker.wake();
                await worker.settled();
                // The Home only just started listening: the silence before that is its own.
                expect(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ desired: 'start' });
                await worker.stop();
                const listening = startWorkerAnHourAgo({ redisEnabled: false, fetch: fakeE2bFetch, onError });
                try { await listening.settled(); } finally { await listening.stop(); }
                expect(deleted).toBe(false);
                expect(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } }))
                    .toMatchObject({ allocation: 'bound', desired: 'delete', desiredWhen: 'now' });

                refuseDelete = false;
                const restarted = startHostedPresetWorker({ redisEnabled: false, fetch: fakeE2bFetch, onError });
                try {
                    await restarted.settled();
                    expect(deleted).toBe(true);
                    expect(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } }))
                        .toMatchObject({ allocation: 'confirmed-absent' });
                    // Its sign-in ends with the computer, and the Run it never took stops waiting.
                    expect(await db.accountSignIn.count({ where: { accountId: account.id } })).toBe(0);
                    expect(await db.automationRun.findUniqueOrThrow({ where: { id: admitted.run.id } })).toMatchObject({ state: 'cancelled' });
                } finally { await restarted.stop(); }
                return;
            }
            if (scenario !== 'consented' && scenario !== 'quiet-stop' && scenario !== 'deleted-while-away' && !recoverSubmitted
                && scenario !== 'edited-after-admission') {
                expect(onError).toHaveBeenCalledWith(expect.objectContaining({
                    code: scenario === 'home-without-providers' ? 'acquisition_disabled'
                        : scenario === 'missing-ref' ? 'cloud_runs_required'
                        : scenario === 'unconsented' ? 'automation_resource_consent_required' : 'provider_unavailable',
                }));
                expect(calls).toHaveLength(0);
                expect(await db.machine.count({ where: { accountId: account.id } })).toBe(0);
                if (scenario === 'home-without-providers' || scenario === 'missing-ref') expect(await db.managedMachine.count({ where: { presetId } })).toBe(0);
                return;
            }
            const run = await db.automationRun.findFirstOrThrow({ where: { automationId: automation.id },
                include: { assignments: true } });
            if (!recoverSubmitted)
                expect(calls).toContain('https://api.e2b.app/v2/sandboxes');
            if (scenario === 'consented') {
                expect(guest.commands).toEqual(['installation-public-key', 'installation-public-key', 'enroll-remote', 'daemon']);
                const machine = await db.machine.findFirstOrThrow({ where: { accountId: account.id } });
                expect(machine).toMatchObject({ active: true, accessClass: 'full', installationId: guest.facts.installationId });
                expect(run.assignments[0]?.machineId).toBe(machine.id);
                const credential = guest.registration();
                expect(await auth.verifyTokenForRoute(credential?.token ?? '')).toMatchObject({
                    userId: account.id, authTokenKind: 'terminal', signIn: { id: machine.signInId, machineId: machine.id },
                });
            }
            expect(run.assignments).toHaveLength(1);
            const enrolled = await db.machine.findFirstOrThrow({ where: { accountId: account.id } });
            const payload = { version: 1 as const, machineId: enrolled.id, installationId: enrolled.installationId!,
                accountId: account.id, nativeCredentialBindingRead: { requestBodyDigest: 'a'.repeat(43) } };
            const proof = signMachineInstallationProof({ payload, privateKey: sandboxKeys.secretKey });
            expect(verifyMachineInstallationProof({ payload, proof, publicKey: enrolled.installationPublicKey! })).toBe(true);
            const row = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
            expect(readStoredOpaquePresetLaunch(row.launch).content).toMatchObject({
                t: 'plain', v: { nativeResult: { kind: 'bound', resource: { value: { sandboxId: 'sandbox-1' } } } },
            });
            if (!recoverSubmitted)
                expect(calls).toContain('https://api.e2b.app/v2/sandboxes');
            if (scenario === 'deleted-while-away') {
                await db.automationRun.update({ where: { id: run.id }, data: { state: 'succeeded', workflowCustodyState: 'settled', finishedAt: new Date() } });
                await admitManagedControl({ actorAccountId: account.id, custodianAccountId: account.id, input: {
                    action: 'machines.managed.power.set', requestId: randomUUID(), input: { homeId, managedId: row.id,
                        intent: 'suspend', when: 'now', expectedRevision: row.intentRevision } } });
                worker.wake();
                await worker.settled();
                expect(sandboxState).toBe('paused');
                await db.machine.update({ where: { id: enrolled.id }, data: { active: false, lastActiveAt: new Date(Date.now() - 3_600_000) } });
                deleted = true;
                const requestId = randomUUID();
                const runId = randomUUID();
                const { revision } = await db.managedMachinePreset.findUniqueOrThrow({ where: { id: presetId } });
                const input = { selection: { kind: 'preset', homeId, id: presetId, revision }, reuse: true };
                const originalActionEnvelope = { v: 1 as const, requestId, input: { ...input, agentStart: {
                    workflowRun: { runId, source: { kind: 'saved', definitionId: 'nightly', revision: { headerVersion: 1, bodyVersion: 1 } } },
                } } };
                const requestFromApp = async (url: string, payload: object) => {
                    const app = createAuthenticatedTestApp();
                    machinesRoutes(app);
                    try {
                        return await app.inject({ method: 'POST', url, payload, headers: { 'x-test-user-id': account.id } });
                    } finally { await app.close(); }
                };
                const pressed = await requestFromApp('/v1/machines/managed/controller/admit', { input, requestId, continuationPresent: true,
                    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(originalActionEnvelope), originalActionEnvelope });
                expect(pressed.statusCode, pressed.body).toBe(200);
                expect(pressed.json()).toMatchObject({ machine: { id: row.id, homeCreation: { pending: true } } });
                worker.wake();
                await worker.settled();
                const reopened = await requestFromApp(managedMachineActionEndpointPathV1('machines.managed.get'), { homeId, managedId: row.id });
                expect(reopened.statusCode, reopened.body).toBe(200);
                expect(reopened.json()).toMatchObject({ machine: { allocation: 'confirmed-absent', homeCreation: { errorCode: 'resource_absent', run: { runId } } } });
            }
            if (scenario === 'quiet-stop') {
                // E2B pauses at its own end, also in the middle of work: setup gets an hour, and a computer at work gets more each time.
                expect(createdForSeconds).toBe(3600);
                await db.machine.update({ where: { id: enrolled.id }, data: { active: true, lastActiveAt: new Date(), managedActivityKind: 'busy' } });
                // A provider-only pause leaves Home's saved observation running and the App shows neither power transition.
                sandboxState = 'paused';
                const providerPaused = await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
                expect(providerPaused).toMatchObject({ desired: 'start', desiredWhen: 'now', observation: { power: 'running' } });
                expect(serializeManagedInputRuntime({ id: enrolled.id, managedResource: providerPaused })).toMatchObject({ state: null });
                renewedForSeconds.length = 0;
                const working = startHostedPresetWorker({ redisEnabled: false, fetch: fakeE2bFetch, onError });
                try { await working.settled(); } finally { await working.stop(); }
                expect(renewedForSeconds).toEqual([3600]);
                expect(sandboxState).toBe('running');
                let errorsBeforeStop = onError.mock.calls.length;
                await db.automationRun.update({ where: { id: run.id }, data: { state: 'succeeded', workflowCustodyState: 'settled', finishedAt: new Date() } });
                await db.managedMachine.update({ where: { id: row.id }, data: { createdAt: new Date(Date.now() - 10 * 60_000) } });
                // This provider pauses its computers, so the App asks to suspend and resume them.
                const setPower = async (intent: 'suspend' | 'resume') => {
                    const current = await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
                    const admitted = await admitManagedControl({ actorAccountId: account.id, custodianAccountId: account.id, input: {
                        action: 'machines.managed.power.set', requestId: randomUUID(),
                        input: { homeId, managedId: row.id, intent, when: 'now', expectedRevision: current.intentRevision } } });
                    expect(isManagedHomeOwnedControlV1(admitted.machine, 'machines.managed.power.set', { intent, when: 'now' })).toBe(true);
                    await worker.settled();
                    return await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
                };
                const goQuiet = async () => {
                    await db.machine.update({ where: { id: enrolled.id }, data: { active: true, lastActiveAt: new Date(), managedActivityKind: 'idle',
                        managedActivityIdleSince: new Date(Date.now() - 6 * 60_000) } });
                    const current = await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
                    await db.managedMachine.update({ where: { id: row.id }, data: { observation: { ...current.observation as object,
                        observedAt: Date.now() - 10 * 60_000 } } });
                    worker.wake();
                    await worker.settled();
                };
                // Stopped from the App before it was ever stopped before.
                expect(await setPower('suspend')).toMatchObject({ desired: 'stop', observation: { power: 'stopped', storage: 'retained' } });
                expect(sandboxState).toBe('paused');
                expect(await setPower('resume')).toMatchObject({ desired: 'start', observation: { power: 'running' } });
                await goQuiet();
                expect(sandboxState).toBe('paused');
                await db.machine.update({ where: { id: enrolled.id }, data: { active: false,
                    lastActiveAt: new Date(Date.now() - 24 * 60 * 60_000) } });
                process.env.HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY = 'optional';
                await db.machine.update({ where: { id: enrolled.id }, data: { operationProtocolCapabilitiesRevision: 1,
                    operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } } } });
                const addSession = async () => {
                    const session = await db.session.create({ data: { accountId: account.id, tag: randomUUID(), metadata: '{}',
                        encryptionMode: 'plain', active: false } });
                    expect(await inTx(tx => createSessionMachineAccessKeyInTx(tx, { accountId: account.id, sessionId: session.id,
                        machineId: enrolled.id, data: 'fixture-session-key' }))).toMatchObject({ ok: true });
                    return session;
                };
                const session = await addSession();
                const readMachine = () => db.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
                const readRuntime = async () => serializeManagedInputRuntime({ id: enrolled.id, managedResource: await readMachine() });
                const accept = async (targetSession = session) => {
                    const sent = await enqueuePendingMessage({ actorUserId: account.id, authentication: createPresentUserSessionAccessAuthentication(),
                        sessionId: targetSession.id, localId: randomUUID(), targetMachineId: enrolled.id, requestedAction: { v: 1, kind: 'send_now' },
                        content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Good morning' } } } });
                    expect(sent, JSON.stringify(sent)).toMatchObject({ ok: true });
                };
                const send = async () => {
                    await accept();
                    await worker.settled();
                };
                const admitLater = async () => {
                    const later = new Date();
                    const next = await inTx(tx => admitAutomationRunTx({ tx, accountId: account.id, automationId: automation.id,
                        cause: { kind: 'manual', invokedAt: later.getTime() }, manualIdempotencyKey: randomUUID(),
                        triggerEvidenceEnvelope: null, now: later }));
                    if (next.kind !== 'admitted') throw new Error('Later Run admission failed');
                    return next;
                };
                // A Run that ends before its computer could start doesn't keep the computer from the next one.
                refuseResume = true;
                const refused = await admitLater();
                worker.wake();
                await worker.settled();
                const pendingStart = await readMachine();
                expect(await db.automationRun.findUniqueOrThrow({ where: { id: refused.run.id } }))
                    .toMatchObject({ state: 'queued', claimedByMachineId: null });
                await db.machine.update({ where: { id: enrolled.id }, data: { lastActiveAt: new Date() } });
                await send();
                expect.soft(await readMachine(), 'a queued Run keeps the Start it claimed').toMatchObject({
                    intentRevision: pendingStart.intentRevision, admittedActionRequestId: refused.run.id, desired: 'start',
                    observation: { power: 'stopped' },
                });
                await db.automationRun.update({ where: { id: refused.run.id }, data: { state: 'cancelled', workflowCustodyState: 'settled', finishedAt: new Date() } });
                const abandonedStart = await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } });
                expect(abandonedStart).toMatchObject({ desired: 'start', desiredWhen: 'now', observation: { power: 'stopped' } });
                expect(serializeManagedInputRuntime({ id: enrolled.id, managedResource: abandonedStart })).toMatchObject({ state: 'asleep' });
                refuseResume = false;
                await send();
                expect.soft(await readMachine(), 'accepted work wakes the cancelled Run’s computer').toMatchObject({
                    desired: 'start', desiredWhen: 'now', intentRevision: abandonedStart.intentRevision + 1,
                    observation: { power: 'running' },
                });

                await setPower('suspend');
                const sleeping = await readMachine();
                const timed = await admitManagedControl({ actorAccountId: account.id, custodianAccountId: account.id, input: {
                    action: 'machines.managed.power.set', requestId: randomUUID(),
                    input: { homeId, managedId: row.id, intent: 'suspend', when: 'after-idle', afterMs: 60_000,
                        expectedRevision: sleeping.intentRevision } } });
                expect(timed.machine).toMatchObject({ desired: 'suspend', desiredWhen: 'after-idle' });
                await send();
                expect.soft(await readMachine(), 'accepted work supersedes a timed Suspend').toMatchObject({
                    desired: 'start', desiredWhen: 'now', desiredAfterMs: null, intentRevision: timed.machine.intentRevision + 1,
                    observation: { power: 'running' },
                });
                await setPower('suspend');
                await db.machine.update({ where: { id: enrolled.id }, data: { active: false, lastActiveAt: new Date(0) } });
                errorsBeforeStop = onError.mock.calls.length;
                const next = await admitLater();
                worker.wake();
                await worker.settled();
                expect(onError.mock.calls.slice(errorsBeforeStop)).toEqual([]);
                expect(sandboxState).toBe('running');
                expect(acquireRequests).toBe(1);
                // The resumed computer reconnects and takes the waiting Run.
                await db.machine.update({ where: { id: enrolled.id }, data: { active: true, lastActiveAt: new Date() } });
                worker.wake();
                await worker.settled();
                expect(await db.automationRunAssignment.findFirstOrThrow({ where: { runId: next.run.id } }))
                    .toMatchObject({ machineId: enrolled.id });
                expect(sandboxState).toBe('running');

                // A message to a Session there wakes the stopped computer, with no other device of the person on.
                await db.automationRun.update({ where: { id: next.run.id }, data: { state: 'succeeded', workflowCustodyState: 'settled', finishedAt: new Date() } });
                await goQuiet();
                expect(sandboxState).toBe('paused');
                const asleep = await readMachine();
                expect(asleep.desired).toBe('stop');
                expect(await readRuntime()).toMatchObject({ state: 'asleep' });
                // A provider can take time to answer. Read the App projection while it is still answering.
                let messageStart: Awaited<ReturnType<typeof readRuntime>> | undefined;
                let recordedStart: Awaited<ReturnType<typeof readMachine>> | undefined;
                duringResume = async () => {
                    recordedStart = await readMachine();
                    messageStart = await readRuntime();
                };
                await send();
                duringResume = undefined;
                expect.soft(recordedStart).toMatchObject({ desired: 'start', desiredWhen: 'now', intentRevision: asleep.intentRevision + 1,
                    observation: { power: 'stopped' } });
                expect.soft(messageStart).toMatchObject({ state: 'starting', nativeReady: false });
                expect(recordedStart && projectManagedMachine(recordedStart)).not.toHaveProperty('submittedNativeEffect');
                expect(sandboxState).toBe('running');
                expect(await readRuntime()).toMatchObject({ state: null, nativeReady: true });
                expect(await readMachine()).toMatchObject({ desired: 'start', observation: { power: 'running', storage: 'retained' } });
                expect(acquireRequests).toBe(1);

                // A start the provider refuses shows on the message; the next message tries again.
                await goQuiet();
                refuseResume = true;
                await send();
                expect(sandboxState).toBe('paused');
                expect(await db.session.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({ pendingActivationStatus: 'failed' });
                expect.soft(projectManagedMachine(await readMachine())).toMatchObject({ desired: 'stop', startRefusal: 'provider_unavailable' });
                expect(await readRuntime()).toMatchObject({ state: 'asleep' });
                const refusedCalls = calls.length;
                worker.wake();
                await worker.settled();
                expect(calls.length).toBe(refusedCalls);
                refuseResume = false;
                await send();
                expect(sandboxState).toBe('running');

                // A start whose answer got lost leaves no computer running that nobody knows of.
                await goQuiet();
                loseResumeAnswer = true;
                await send();
                expect(sandboxState).toBe('paused');
                loseResumeAnswer = false;
                await send();
                expect(sandboxState).toBe('running');

                // Accepted while the computer is being stopped: it comes back for the message.
                let pauses = 0;
                duringPause = async () => { pauses++; duringPause = undefined; await accept(); };
                await goQuiet();
                expect(pauses).toBe(1);
                expect(sandboxState).toBe('running');
                expect(readManagedAdmissionState((await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })).admittedInput).submittedEffect)
                    .toBeUndefined();

                // The person stops and starts it from the App; the Home does both, with every device off.
                expect(await setPower('suspend')).toMatchObject({ desired: 'stop', observation: { power: 'stopped', storage: 'retained' } });
                expect(sandboxState).toBe('paused');
                expect(await setPower('resume')).toMatchObject({ desired: 'start', observation: { power: 'running' } });
                expect(sandboxState).toBe('running');
                await setPower('suspend');
                loseResumeAnswer = true;
                expect(await setPower('resume')).toMatchObject({ desired: 'stop', observation: { power: 'stopped' } });
                expect(sandboxState).toBe('paused');
                // When the stop after a lost answer fails too, the next look at the computer stops it.
                duringPause = async () => { duringPause = undefined; throw new Error('provider unreachable'); };
                expect(await setPower('resume')).toMatchObject({ desired: 'stop', observation: { power: 'running' } });
                expect(sandboxState).toBe('running');
                worker.wake();
                await worker.settled();
                expect(sandboxState).toBe('paused');
                expect(projectManagedMachine(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })))
                    .toMatchObject({ desired: 'stop', startRefusal: 'provider_unavailable' });
                loseResumeAnswer = false;
                // The key no longer works: nothing was started, so nothing is asked again and again.
                refuseKey = true;
                const refusedByKey = await setPower('resume');
                expect(refusedByKey).toMatchObject({ desired: 'stop', observation: { power: 'stopped' } });
                // The page can say why, to whoever manages it; a plain code, whether or not the computer's own content is sealed.
                expect(projectManagedMachine(refusedByKey)).toMatchObject({ startRefusal: 'credential_unavailable' });
                expect(redactManagedMachineCredentialReferences(projectManagedMachine(refusedByKey))).not.toHaveProperty('startRefusal');
                const asked = calls.length;
                worker.wake();
                await worker.settled();
                expect(calls.length).toBe(asked);
                // The next Stop ends the reason, and so does the next Start.
                expect(projectManagedMachine(await setPower('suspend'))).not.toHaveProperty('startRefusal');
                expect(projectManagedMachine(await setPower('resume'))).toMatchObject({ startRefusal: 'credential_unavailable' });
                refuseKey = false;
                // A message wakes it without another press. That start ends the reason too: it isn't back when the computer goes off again.
                await send();
                await worker.settled();
                expect(sandboxState).toBe('running');
                const readShown = async () => projectManagedMachine(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } }));
                expect(await readShown()).not.toHaveProperty('startRefusal');
                await goQuiet();
                expect(sandboxState).toBe('paused');
                expect(await readShown()).toMatchObject({ desired: 'stop' });
                expect(await readShown()).not.toHaveProperty('startRefusal');
                expect(projectManagedMachine(await setPower('resume'))).not.toHaveProperty('startRefusal');
                expect(sandboxState).toBe('running');
                // Start pressed while it is being stopped, and Stop pressed while it is being started: the last one counts.
                duringPause = async () => { duringPause = undefined; void setPower('resume'); await vi.waitFor(async () =>
                    expect((await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })).desired).toBe('start')); };
                await setPower('suspend');
                expect(await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ desired: 'start', observation: { power: 'running' } });
                expect(sandboxState).toBe('running');
                await setPower('suspend');
                duringResume = async () => { duringResume = undefined; void setPower('suspend'); await vi.waitFor(async () =>
                    expect((await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })).desired).toBe('stop')); };
                await send();
                expect(sandboxState).toBe('paused');
                expect(await readMachine()).toMatchObject({ desired: 'stop', observation: { power: 'stopped' } });
                await setPower('resume');
                expect(sandboxState).toBe('running');

                // A late Yes to an open request wakes the sleeping computer. The next Yes joins it.
                await setPower('suspend');
                await db.machine.update({ where: { id: enrolled.id }, data: { active: false, lastActiveAt: new Date(0) } });
                expect(await readRuntime()).toMatchObject({ state: 'asleep' });
                const approval = async (actor: Pick<typeof account, 'id' | 'tokenEpoch'>) => {
                    const decision = { artifactId: randomUUID(), decision: 'approve' as const };
                    await db.artifact.create({ data: { id: decision.artifactId, kind: APPROVAL_ARTIFACT_KINDS_V1.builtIn,
                        accountId: actor.id, approvalState: 'open', header: Buffer.from('{}'), body: Buffer.from('{}'),
                        dataEncryptionKey: Buffer.alloc(0) } });
                    const target = { kind: 'machine' as const, machineId: enrolled.id };
                    const actionOrigin = await auth.mintExternalActionExecutionAuthorization({ accountId: actor.id,
                        authentication: { kind: 'account', tokenEpoch: actor.tokenEpoch }, serverIdentityId: homeId,
                        machineId: enrolled.id, actionId: APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, requestId: randomUUID(),
                        requestEnvelopeDigest: 'e'.repeat(43), target, approvalDecisionAdmission: decision,
                        machineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1(APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, decision, target) });
                    return prepareManagedFiniteActionWake({ io: new Server(), signal: new AbortController().signal, actionOrigin });
                };
                const approvalEntered = deferred();
                const releaseApproval = deferred();
                const joiningSession = await addSession();
                duringResume = async () => { approvalEntered.resolve(); await releaseApproval.promise; };
                try {
                    expect(await approval(account)).toMatchObject({ kind: 'ready' });
                    await approvalEntered.promise;
                    expect.soft(await readRuntime()).toMatchObject({ state: 'starting' });
                    const startRevision = (await readMachine()).intentRevision;
                    expect(await approval(account)).toMatchObject({ kind: 'ready' });
                    await accept(joiningSession);
                    expect(await db.session.findUniqueOrThrow({ where: { id: joiningSession.id } })).toMatchObject({
                        pendingActivationStatus: 'waiting', pendingActivationManagedTarget: { expectedIntentRevision: startRevision },
                    });
                    expect((await readMachine()).intentRevision).toBe(startRevision);
                    const stranger = await db.account.create({ data: { encryptionMode: 'plain' } });
                    expect(await approval(stranger)).toMatchObject({ kind: 'unavailable' });
                } finally { duringResume = undefined; releaseApproval.resolve(); }
                await worker.settled();
                expect(sandboxState).toBe('running');
                expect(await readRuntime()).toMatchObject({ state: null, nativeReady: true });

                // The Home shuts down after sending the accepted Start and before receiving its answer.
                await setPower('suspend');
                const interrupted = deferred();
                const releaseInterrupted = deferred();
                duringResume = async signal => {
                    sandboxState = 'running';
                    interrupted.resolve();
                    await releaseInterrupted.promise;
                    signal?.throwIfAborted();
                };
                try {
                    await accept();
                    await interrupted.promise;
                    expect.soft(await readRuntime()).toMatchObject({ state: 'starting' });
                    const stopping = worker.stop();
                    releaseInterrupted.resolve();
                    await stopping;
                } finally { duringResume = undefined; releaseInterrupted.resolve(); }
                expect.soft(await readMachine()).toMatchObject({ desired: 'start', observation: { power: 'stopped' } });
                const restarted = startHostedPresetWorker({ redisEnabled: false, fetch: fakeE2bFetch, onError });
                const startBeforeDelete = deferred();
                const releaseDelete = deferred();
                try {
                    await restarted.settled();
                    expect(sandboxState).toBe('running');
                    expect(await readRuntime()).toMatchObject({ state: null, nativeReady: true });

                    await setPower('suspend');
                    await restarted.settled();
                    duringResume = async () => { startBeforeDelete.resolve(); await releaseDelete.promise; };
                    await accept();
                    await startBeforeDelete.promise;
                    expect.soft(await readRuntime()).toMatchObject({ state: 'starting' });
                    const current = await readMachine();
                    const admitted = await admitManagedControl({ actorAccountId: account.id, custodianAccountId: account.id, input: {
                        action: 'machines.managed.delete', requestId: randomUUID(), input: { homeId, managedId: row.id,
                            intent: 'delete', when: 'now', expectedRevision: current.intentRevision, reviewedDependencies: true } } });
                    expect(isManagedHomeOwnedControlV1(admitted.machine, 'machines.managed.delete', {})).toBe(true);
                    expect(await readMachine()).toMatchObject({ desired: 'delete' });
                    releaseDelete.resolve();
                    await restarted.settled();
                    expect(deleted).toBe(true);
                    expect(await readMachine()).toMatchObject({ allocation: 'confirmed-absent' });
                } finally { duringResume = undefined; releaseDelete.resolve(); await restarted.stop(); }
            }
        } finally {
            releaseRecovery.resolve();
            releaseInterruptedBootstrap.resolve();
            await Promise.all([worker.stop(), competingWorker?.stop()]);
            if (guestHome) await rm(guestHome, { recursive: true, force: true });
            if (previousCanonicalUrl === undefined) delete process.env.HAPPIER_CANONICAL_SERVER_URL;
            else process.env.HAPPIER_CANONICAL_SERVER_URL = previousCanonicalUrl;

        }
    },
);

it.each(['complete', 'missing-project', 'silent'] as const)('provisions Vercel from the admitted %s account binding', async scenario => {
    const account = await db.account.create({ data: { encryptionMode: 'plain' } });
    const resourceId = randomUUID(), presetId = randomUUID();
    const token = 'vercel-hosted-token', teamId = `team-${scenario}`, projectId = 'project-admitted';
    const value = JSON.stringify({ token, teamId, ...(scenario !== 'missing-project' ? { projectId } : {}) });
    await db.savedSecretResource.create({ data: {
        id: resourceId, ownerAccountId: account.id, displayName: 'Vercel', kind: 'token', revision: 1,
        encryptionMode: 'plain', storedContent: encodeSensitiveContentForAtRestStorage({
            contentMode: 'plain', keyPath: ['storage', 'saved_secret_resource', resourceId, 'v1'],
            contentSchema: SavedSecretResourceStoredContentV1Schema,
            content: { t: 'plain', v: { v: 1, name: 'Vercel', kind: 'token', value,
                hostedWorkerConsents: [{ service: 'always_on', purpose: 'cloud_machine_wake' }] } },
        }),
    } });
    const app = createAuthenticatedTestApp();
    machinesRoutes(app);
    await app.ready();
    try {
        const saved = await app.inject({ method: 'POST', url: '/v1/machines/presets/create',
            headers: { 'x-test-user-id': account.id }, payload: {
                homeId, id: presetId, owner: { kind: 'account', accountId: account.id },
                contentEncryptionMode: 'plain', retention: { kind: 'unused', afterMs: 60_000, effect: 'stop' },
                wakeOnAcceptedMessage: true, content: { t: 'plain', v: { v: 1, name: 'Vercel sandbox',
                    hostedProviderSecretRef: { resourceId, resourceRevision: 1 },
                    ...withPreparedImage({ provider: { pluginId: 'happier.machine.vercel', localId: 'vercel' },
                        schemaVersion: 1, name: 'Vercel sandbox', choices: {
                            image: 'node:22', region: 'iad1', vcpus: 1, timeoutMs: 300_000, snapshotExpirationMs: 0,
                        } }, { snapshotId: 'snapshot-0', acquisition: { kind: 'acquire', name: 'prepared', managedId: 'preparation',
                        teamId, projectId } }),
                } }, recipients: [],
            } });
        expect(saved.statusCode, saved.body).toBe(200);
    } finally { await app.close(); }
    const recipe = serializeAutomationStoredWorkflowDefinitionRecipeV2({
        v: 2, templateVersion: 2, triggerEvidence: null,
        workflow: { t: 'plain', v: { workspace: { directory: '/repo' }, executionTarget: { kind: 'session' },
            inlineDefinition: { version: 1, blocks: [{ kind: 'action', id: 'notice',
                actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Run' } } }] } } },
        presetTarget: { homeId, presetId },
    });
    if (recipe.kind !== 'available') throw new Error('Recipe serialization failed');
    const automation = await db.automation.create({ data: { accountId: account.id, name: 'Vercel Run',
        enabled: true, templateVersion: 2, templateCiphertext: recipe.serialized } });
    const now = new Date();
    const admitted = await inTx(tx => admitAutomationRunTx({ tx, accountId: account.id,
        automationId: automation.id, cause: { kind: 'manual', invokedAt: now.getTime() },
        manualIdempotencyKey: randomUUID(), triggerEvidenceEnvelope: null, now,
        }));
    expect(admitted.kind).toBe('admitted');
    const keys = tweetnacl.sign.keyPair();
    const guest = createHostedPlainGuest(homeId, keys);
    let command: string[] = [], stdin = '';
    const calls: string[] = [];
    let sandboxStatus: 'running' | 'stopped' = 'running';
    const fakeVercelFetch = vi.fn<typeof fetch>(async (url, init) => {
        const location = new URL(String(url));
        calls.push(location.href);
        expect(location.origin).toBe('https://api.vercel.com');
        expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${token}`);
        expect(location.searchParams.get('teamId')).toBe(teamId);
        const managedId = (await db.managedMachine.findFirstOrThrow({ where: { presetId } })).id;
        const name = `happier-${managedId}`;
        const session = { id: 'session-1', sourceSandboxName: name, projectId, createdAt: 1 };
        const sandbox = { name, createdAt: 1, currentSessionId: session.id, persistent: true,
            status: sandboxStatus, currentSnapshotId: sandboxStatus === 'stopped' ? 'snapshot-1' : undefined,
            tags: { 'happier-managed-id': managedId } };
        if (location.pathname === `/v2/teams/${teamId}`) return Response.json({ id: teamId, billing: { plan: 'pro' } });
        if (location.pathname === `/v2/sandboxes/${name}` && init?.method === 'GET')
            return calls.filter(call => new URL(call).pathname === '/v4/sandboxes').length
                ? Response.json({ sandbox, session }) : new Response(null, { status: 404 });
        if (location.pathname === '/v4/sandboxes') {
            expect(JSON.parse(new TextDecoder().decode(init?.body as Uint8Array)).projectId).toBe(projectId);
            return Response.json({ sandbox, session });
        }
        if (location.pathname === `/v2/sandboxes/sessions/${session.id}/cmd`) {
            const body = JSON.parse(new TextDecoder().decode(init?.body as Uint8Array));
            command = [body.command, ...body.args];
            stdin = '';
        }
        if (location.pathname === `/v2/sandboxes/sessions/${session.id}/cmd/command-1/stdin`)
            stdin = Buffer.from(JSON.parse(new TextDecoder().decode(init?.body as Uint8Array)).data, 'base64').toString('utf8');
        if (location.pathname === `/v2/sandboxes/sessions/${session.id}/cmd` || location.pathname.endsWith('/stdin'))
            return Response.json({ command: { id: 'command-1', sessionId: session.id, exitCode: null } });
        if (location.pathname === `/v2/sandboxes/sessions/${session.id}/cmd/command-1`)
            return Response.json({ command: { id: 'command-1', sessionId: session.id, exitCode: 0 } });
        if (location.pathname === `/v2/sandboxes/sessions/${session.id}/stop` && init?.method === 'POST') {
            sandboxStatus = 'stopped';
            return Response.json({});
        }
        if (location.pathname === '/v2/sandboxes/snapshots/snapshot-1')
            return Response.json({ snapshot: { id: 'snapshot-1', status: 'created', sourceSessionId: session.id, createdAt: 1 } });
        if (location.pathname.endsWith('/cmd/command-1/logs'))
            return new Response(JSON.stringify({ stream: 'stdout', data: await guest.run(command.join(' '), stdin) }) + '\n');
        throw new Error(`Unexpected Vercel request: ${location.href}`);
    });
    const onError = vi.fn();
    const worker = startHostedPresetWorker({ redisEnabled: false, fetch: fakeVercelFetch, onError });
    try {
        await worker.settled();
        if (await markEnrolledMachinesReady() > 0) await worker.settled();
        const run = await db.automationRun.findFirstOrThrow({ where: { automationId: automation.id }, include: { assignments: true } });
        const vercelCalls = calls.filter(call => { const url = new URL(call); return url.origin === 'https://api.vercel.com'
            && url.searchParams.get('teamId') === teamId; });
        if (scenario === 'missing-project') {
            expect(onError).toHaveBeenCalled();
            expect(vercelCalls).toHaveLength(0);
            expect(await db.machine.count({ where: { accountId: account.id } })).toBe(0);
            expect(run.assignments).toHaveLength(0);
            return;
        }
        expect(vercelCalls).toEqual(expect.arrayContaining([`https://api.vercel.com/v4/sandboxes?teamId=${teamId}`]));
        expect(run.assignments).toHaveLength(1);
        const enrolled = await db.machine.findFirstOrThrow({ where: { accountId: account.id } });
        expect(run.assignments[0]?.machineId).toBe(enrolled.id);
        const payload = { version: 1 as const, machineId: enrolled.id, installationId: enrolled.installationId!,
            accountId: account.id, nativeCredentialBindingRead: { requestBodyDigest: 'a'.repeat(43) } };
        const proof = signMachineInstallationProof({ payload, privateKey: keys.secretKey });
        expect(verifyMachineInstallationProof({ payload, proof, publicKey: enrolled.installationPublicKey! })).toBe(true);
        const row = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
        expect(readStoredOpaquePresetLaunch(row.launch).content).toMatchObject({
            t: 'plain', v: { nativeResult: { kind: 'bound', resource: {
                value: { teamId, projectId, name: `happier-${row.id}` },
            } } },
        });
        const observedAt = new Date();
        const lastActiveAt = scenario === 'silent'
            ? new Date(observedAt.getTime() - resolvePresenceTimeoutConfig().machineTimeoutMs - 2 * 60_000)
            : observedAt;
        await db.managedMachine.update({ where: { id: row.id }, data: {
            createdAt: new Date(lastActiveAt.getTime() - 10 * 60_000),
            observation: { ...row.observation as object, observedAt: lastActiveAt.getTime() - 10 * 60_000 },
        } });
        await db.machine.update({ where: { id: enrolled.id }, data: { active: true, lastActiveAt,
            managedActivityKind: scenario === 'silent' ? 'busy' : 'idle',
            managedActivityIdleSince: scenario === 'silent' ? null : new Date(observedAt.getTime() - 6 * 60_000) } });
        worker.wake();
        await worker.settled();
        if (scenario === 'silent') {
            // The Home only just started listening: the silence before that is its own.
            expect(calls.some(url => new URL(url).pathname === '/v2/sandboxes/sessions/session-1/stop')).toBe(false);
            await worker.stop();
            // No Run waits for this computer any more, so nothing starts it again after the stop.
            await db.automationRun.update({ where: { id: run.id }, data: { state: 'succeeded', workflowCustodyState: 'settled', finishedAt: new Date() } });
            const listening = startWorkerAnHourAgo({ redisEnabled: false, fetch: fakeVercelFetch, onError });
            try { await listening.settled(); } finally { await listening.stop(); }
        }
        expect(onError.mock.calls.map(([error]) => error instanceof Error ? error.message : String(error))).toEqual([]);
        expect(calls.some(url => new URL(url).pathname === '/v2/sandboxes/sessions/session-1/stop')).toBe(true);
        expect((await db.managedMachine.findUniqueOrThrow({ where: { id: row.id } })).observation)
            .toMatchObject({ power: 'stopped' });
        expect((await db.homeAdministrationEvent.findMany({ where: { action: 'machine.infrastructure_action', targetId: row.id } }))
            .map(event => event.summary)).toEqual(expect.arrayContaining([{ operation: 'create' }, { operation: 'stop' }]));
    } finally { await worker.stop(); }
});

it('delivers remote Redis wakes once and ignores this process publisher', async () => {
    const connection = Object.assign(new EventEmitter(), {
        status: 'ready', subscribe: vi.fn(async () => 1), disconnect: vi.fn(),
    });
    const publish = vi.fn(async (_channel: string, _message: string) => 1);
    const redisClient = { publish, duplicate: () => connection } as unknown as
        NonNullable<NonNullable<Parameters<typeof subscribeHostedPresetWake>[1]>['redisClient']>;
    const wake = vi.fn();
    const unsubscribe = subscribeHostedPresetWake(wake, { redisEnabled: true, redisClient });
    try {
        await vi.waitFor(() => expect(wake).toHaveBeenCalledTimes(1));
        wake.mockClear();
        emitHostedPresetWake();
        expect(wake).toHaveBeenCalledTimes(1);
        const origin = publish.mock.calls[0]?.[1];
        if (!origin) throw new Error('Expected published origin');
        connection.emit('message', 'happier:hosted-preset:wake', origin);
        expect(wake).toHaveBeenCalledTimes(1);
        connection.emit('message', 'happier:hosted-preset:wake', randomUUID());
        expect(wake).toHaveBeenCalledTimes(2);
        const machineHint = { kind: 'machine' as const, machineId: randomUUID() };
        emitHostedPresetWake(machineHint);
        expect(wake).toHaveBeenLastCalledWith(machineHint);
        const hintedOrigin = publish.mock.calls.at(-1)?.[1];
        if (!hintedOrigin) throw new Error('Expected hinted publication');
        connection.emit('message', 'happier:hosted-preset:wake', hintedOrigin);
        expect(wake).toHaveBeenCalledTimes(3);
        connection.emit('message', 'happier:hosted-preset:wake', JSON.stringify({ publisherId: randomUUID(), hint: machineHint }));
        expect(wake).toHaveBeenCalledTimes(4);
        expect(wake).toHaveBeenLastCalledWith(machineHint);
        const stoppedHint = { kind: 'run-stopped', runId: randomUUID() } satisfies NonNullable<Parameters<typeof emitHostedPresetWake>[0]>;
        connection.emit('message', 'happier:hosted-preset:wake', JSON.stringify({ publisherId: randomUUID(), hint: stoppedHint }));
        expect(wake).toHaveBeenCalledTimes(5);
        expect(wake).toHaveBeenLastCalledWith(stoppedHint);
    } finally { unsubscribe(); }
    expect(connection.disconnect).toHaveBeenCalledTimes(1);
});

it('does not page the Home-wide lifecycle inventory for a changed Machine or unrelated Run wake', async () => {
    const scans: string[] = [];
    const errors: unknown[] = [];
    const worker = startHostedPresetWorker({ redisEnabled: false, onError: error => { errors.push(error); } });
    const stopObserving = observeSqliteRequests({ before: ({ model, action, args }) => {
        // An unhinted wake also asks once which pressed creations are still pending; that is work, not the inventory.
        if (model === 'ManagedMachine' && action === 'findMany' && !JSON.stringify(args).includes('homeCreation')) scans.push(JSON.stringify(args));
    } });
    try {
        await worker.settled();
        scans.length = 0;
        const changedMachineId = randomUUID();
        emitHostedPresetWake({ kind: 'machine', machineId: changedMachineId });
        await worker.settled();
        // Its lifecycle, and the usage limits its Sessions wait for.
        expect(scans).toHaveLength(2);
        expect(errors.filter(error => error instanceof TypeError)).toEqual([]);
        for (const scan of scans) expect(scan).toContain(changedMachineId);
        emitHostedPresetWake();
        await worker.settled();
        expect(scans).toHaveLength(2);
    } finally { stopObserving(); await worker.stop(); }
});

it('reaps a confirmed-absent may-exist orphan without acquiring again or looping', async () => {
    const account = await db.account.create({ data: { encryptionMode: 'plain' } });
    const resourceId = randomUUID();
    const presetId = randomUUID();
    await db.savedSecretResource.create({ data: {
        id: resourceId, ownerAccountId: account.id, displayName: 'Railway', kind: 'token', revision: 1,
        encryptionMode: 'plain', storedContent: encodeSensitiveContentForAtRestStorage({
            contentMode: 'plain', keyPath: ['storage', 'saved_secret_resource', resourceId, 'v1'],
            contentSchema: SavedSecretResourceStoredContentV1Schema,
            content: { t: 'plain', v: { v: 1, name: 'Railway', kind: 'token', value: 'railway_hosted_secret',
                hostedWorkerConsents: [{ service: 'always_on', purpose: 'cloud_machine_wake' }] } },
        }),
    } });
    const app = createAuthenticatedTestApp();
    machinesRoutes(app);
    await app.ready();
    try {
        const saved = await app.inject({ method: 'POST', url: '/v1/machines/presets/create',
            headers: { 'x-test-user-id': account.id }, payload: {
                homeId, id: presetId, owner: { kind: 'account', accountId: account.id },
                contentEncryptionMode: 'plain', retention: { kind: 'unused', afterMs: 60_000, effect: 'delete' },
                wakeOnAcceptedMessage: true, content: { t: 'plain', v: { v: 1, name: 'Railway sandbox',
                    hostedProviderSecretRef: { resourceId, resourceRevision: 1 },
                    launch: { provider: { pluginId: 'happier.machine.railway', localId: 'railway' },
                        schemaVersion: 1, name: 'Railway sandbox', choices: { environmentId: 'env-1' } },
                } }, recipients: [],
            } });
        expect(saved.statusCode, saved.body).toBe(200);
    } finally { await app.close(); }
    const recipe = serializeAutomationStoredWorkflowDefinitionRecipeV2({
        v: 2, templateVersion: 2, triggerEvidence: null,
        workflow: { t: 'plain', v: { workspace: { directory: '/repo' }, executionTarget: { kind: 'session' },
            inlineDefinition: { version: 1, blocks: [{ kind: 'action', id: 'notice',
                actionId: 'notifications.notify_me', input: { message: { kind: 'literal', value: 'Run' } } }] } } },
        presetTarget: { homeId, presetId },
    });
    if (recipe.kind !== 'available') throw new Error('Recipe serialization failed');
    const automation = await db.automation.create({ data: { accountId: account.id, name: 'Railway Run',
        enabled: true, templateVersion: 2, templateCiphertext: recipe.serialized } });
    const now = new Date();
    const admitted = await inTx(tx => admitAutomationRunTx({ tx, accountId: account.id,
        automationId: automation.id, cause: { kind: 'manual', invokedAt: now.getTime() },
        manualIdempotencyKey: randomUUID(), triggerEvidenceEnvelope: null, now,
        }));
    expect(admitted.kind).toBe('admitted');
    if (admitted.kind !== 'admitted') throw new Error('Run admission failed');
    const job = await transactions.inReadSnapshot(tx => issueHostedPresetControllerJobCapabilityInTx(tx, {
        homeId, requesterAccountId: account.id, requestId: admitted.run.id, presetId,
    }));
    const opened = await admitHostedPresetSandbox({ job });
    expect((await submitManagedAcquire({ homeId, requestId: job.requestId, managedId: opened.machine.id,
        expectedIntentRevision: opened.machine.intentRevision })).submitted).toBe(true);
    const storedRow = await db.managedMachine.findUniqueOrThrow({ where: { id: opened.machine.id } });
    const storedLaunch = readStoredOpaquePresetLaunch(storedRow.launch);
    const storedContent = ManagedMachinePresetStoredContentV1Schema.parse(storedLaunch.content);
    if (storedContent.t !== 'plain') throw new Error('Expected plain preset content');
    await db.managedMachine.update({ where: { id: storedRow.id }, data: {
        launch: { ...storedLaunch, content: { t: 'plain', v: { ...storedContent.v, nativeResult: {
            kind: 'pending', nativeOperationRef: {
                contributionRef: { pluginId: 'happier.machine.railway', localId: 'railway' },
                schemaVersion: 1, value: { kind: 'acquire', environmentId: 'env-1', sandboxId: 'sbx-absent', managedId: storedRow.id },
            },
        } } } },
    } });
    await db.automationRun.update({ where: { id: admitted.run.id }, data: {
        state: 'failed', errorCode: 'provider_unavailable', finishedAt: new Date(),
    } });
    let reconcileReads = 0;
    let createCalls = 0;
    const fakeRailwayFetch = vi.fn<typeof fetch>(async (url, init) => {
        expect(String(url)).toBe('https://backboard.railway.com/graphql/v2');
        const body = JSON.parse(new TextDecoder().decode(init?.body as Uint8Array)) as { query?: string };
        if (body.query?.includes('sandboxCreate')) {
            createCalls++;
            throw new Error('Unexpected sandboxCreate during orphan reconciliation');
        }
        expect(body.query).toContain('sandbox(');
        reconcileReads++;
        return Response.json({ data: { sandbox: null } });
    });
    const onError = vi.fn();
    const worker = startHostedPresetWorker({ redisEnabled: false, fetch: fakeRailwayFetch, onError });
    try {
        await worker.settled();
        expect(onError).not.toHaveBeenCalled();
        expect(createCalls).toBe(0);
        expect(reconcileReads).toBe(1);
        expect(await db.managedMachine.findUniqueOrThrow({ where: { id: storedRow.id } }))
            .toMatchObject({ allocation: 'confirmed-absent', creationState: 'canceled',
                desired: 'delete', desiredWhen: 'now' });
        worker.wake();
        await worker.settled();
        expect(reconcileReads).toBe(1);
    } finally { await worker.stop(); }
});

it('settles deterministic ManagedMachineError invalid_request refusals once without a recovery hot-loop', async () => {
    const account = await db.account.create({ data: { encryptionMode: 'plain' } });
    const presetId = randomUUID();
    const app = createAuthenticatedTestApp();
    machinesRoutes(app);
    await app.ready();
    try {
        const saved = await app.inject({ method: 'POST', url: '/v1/machines/presets/create',
            headers: { 'x-test-user-id': account.id }, payload: {
                homeId, id: presetId, owner: { kind: 'account', accountId: account.id },
                contentEncryptionMode: 'plain', retention: { kind: 'unused', afterMs: 60_000, effect: 'delete' },
                wakeOnAcceptedMessage: false, content: { t: 'plain', v: { v: 1, name: 'Hosted Sandbox',
                    hostedProviderSecretRef: { resourceId: randomUUID(), resourceRevision: 1 }, launch: { provider: { pluginId: 'happier.machine.hosted', localId: 'sandbox' },
                        schemaVersion: 1, name: 'Hosted Sandbox', choices: {} } } }, recipients: [],
            } });
        expect(saved.statusCode, saved.body).toBe(200);
    } finally { await app.close(); }
    const automation = await db.automation.create({ data: { accountId: account.id, name: 'Deterministic Refusal',
        enabled: true, templateVersion: 2, templateCiphertext: '{}' } });
    const dueAt = new Date();
    const run = await db.automationRun.create({ data: {
        accountId: account.id, linkedAccountId: account.id, automationId: automation.id, state: 'queued', causeKind: 'manual',
        admittedPresetPlacement: { kind: 'hosted', homeId, presetId },
        causeOccurredAt: dueAt, scheduledAt: dueAt, dueAt,
    } });
    let provisionCalls = 0;
    const onError = vi.fn();
    const worker = startHostedPresetWorker({
        serverRole: 'worker',
        redisEnabled: false,
        fallbackPollMs: 20,
        onError,
        provisionSandbox: async () => {
            provisionCalls++;
            throw new ManagedMachineError('invalid_request');
        },
    });
    try {
        await worker.settled();
        await new Promise(resolve => setTimeout(resolve, 100));
        await worker.settled();
        expect(provisionCalls).toBe(1);
        expect(onError).toHaveBeenCalledTimes(1);
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'invalid_request' }));
        const settledRun = await db.automationRun.findUniqueOrThrow({ where: { id: run.id }, include: { assignments: true } });
        expect(settledRun).toMatchObject({
            state: 'failed',
            errorCode: 'invalid_request',
            revision: 1,
            assignments: [],
        });
        expect(settledRun.finishedAt).not.toBeNull();
    } finally { await worker.stop(); }
});

it('admits and binds a hosted preset saved without wakeOnAcceptedMessage', async () => {
    const account = await db.account.create({ data: { encryptionMode: 'plain' } });
    const presetId = randomUUID();
    const app = createAuthenticatedTestApp();
    machinesRoutes(app);
    await app.ready();
    try {
        const saved = await app.inject({ method: 'POST', url: '/v1/machines/presets/create',
            headers: { 'x-test-user-id': account.id }, payload: {
                homeId, id: presetId, owner: { kind: 'account', accountId: account.id },
                contentEncryptionMode: 'plain', retention: { kind: 'unused', afterMs: 60_000, effect: 'delete' },
                content: { t: 'plain', v: { v: 1, name: 'Hosted Sandbox No Wake Flag',
                    hostedProviderSecretRef: { resourceId: randomUUID(), resourceRevision: 1 }, launch: { provider: { pluginId: 'happier.machine.hosted', localId: 'sandbox' },
                        schemaVersion: 1, name: 'Hosted Sandbox No Wake Flag', choices: {} } } }, recipients: [],
            } });
        expect(saved.statusCode, saved.body).toBe(200);
    } finally { await app.close(); }
    const automation = await db.automation.create({ data: { accountId: account.id, name: 'Hosted Run No Wake Flag',
        enabled: true, templateVersion: 2, templateCiphertext: '{}' } });
    const dueAt = new Date();
    const run = await db.automationRun.create({ data: {
        accountId: account.id, linkedAccountId: account.id, automationId: automation.id, state: 'queued', causeKind: 'manual',
        admittedPresetPlacement: { kind: 'hosted', homeId, presetId },
        causeOccurredAt: dueAt, scheduledAt: dueAt, dueAt,
    } });
    const onError = vi.fn();
    const worker = startHostedPresetWorker({
        redisEnabled: false,
        onError,
        provisionSandbox: async ({ job }) => ({
            nativeResource: { vmId: job.requestId },
            installationPublicKey: tweetnacl.sign.keyPair().publicKey,
        }),
    });
    try {
        await worker.settled();
        await markEnrolledMachinesReady();
        await worker.settled();
        expect(onError).not.toHaveBeenCalled();
        const boundRun = await db.automationRun.findUniqueOrThrow({ where: { id: run.id }, include: { assignments: true } });
        expect(boundRun.assignments).toHaveLength(1);
        const managed = await db.managedMachine.findUniqueOrThrow({ where: { homeId_admittedActionRequestId: { homeId, admittedActionRequestId: run.id } } });
        expect(managed.retention).toEqual({ kind: 'unused', afterMs: 60_000, effect: 'delete' });
        expect(managed.wakeOnAcceptedMessage).toBe(false);
    } finally { await worker.stop(); }
});
