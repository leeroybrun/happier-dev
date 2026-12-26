import { randomUUID } from 'node:crypto';
import type { Socket } from 'socket.io';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveAccountRemoteAlertPolicyV1 } from '@happier-dev/protocol/account/settings/accountRemoteAlertPolicy';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { AutomationTriggerIdSchema } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { AutomationStoredWorkflowDefinitionRecipeV2Schema, serializeAutomationStoredWorkflowDefinitionRecipeV2 } from '@happier-dev/protocol/automations/automationWorkflowRecipeV2';
import { SavedSecretResourceStoredContentV1Schema } from '@happier-dev/protocol/account/settings/savedSecretResourceContentV1';
import { deleteQualifiedConnectedServiceCredential, mutateQualifiedConnectedServiceCredential, mutateQualifiedConnectedServiceCredentialHealth } from '@/app/api/routes/connect/qualifiedConnectedAccounts/credentialRepository';
import { updateSavedSecretResourceInTx } from '@/app/account/savedSecrets/savedSecretResourceService';
import { createSessionMachineAccessKeyInTx } from '@/app/accessKeys/sessionMachineAccessKeyMutations';
import { machinesRoutes } from '@/app/api/routes/machines/machinesRoutes';
import { observeMachineAliveFromSocket } from '@/app/api/socket/machineUpdateHandler';
import { qualifyCurrentAccountStoredContentSocket } from '@/app/api/testkit/accountStoredContentCompatibility';
import { createAuthenticatedFakeSocket } from '@/app/api/testkit/socketHarness';
import { createAuthenticatedTestApp } from '@/app/api/testkit/sqliteFastify';
import { listDaemonAssignments } from '@/app/automations/automationAssignmentService';
import { createAutomation, listAutomationDefinitionsPage } from '@/app/automations/automationCrudService';
import { loadAutomationEventStatusProjections } from '@/app/automations/automationEventStatusProjection';
import { admitAutomationRunTx } from '@/app/automations/automationRunAdmissionService';
import { readAutomationRunClaimExclusionsInTx } from '@/app/automations/automationRunClaimEligibility';
import { cancelAutomationRun } from '@/app/automations/automationRunService';
import { materializeWorkflowAcceptedSnapshotFixture } from '@/testkit/workflowAcceptedSnapshot';
import { sealWorkflowAcceptedSnapshotStoredEnvelopeV1, sealWorkflowCheckpointStoredEnvelopeV1, serializeWorkflowStoredContentEnvelopeV1 } from '@happier-dev/protocol/workflows';
import { automationAccountCurrentnessSelect, deriveAutomationAccountCurrentnessWitness } from '@/app/automations/automationAccountCurrentness';
import { eventRouter } from '@/app/events/eventRouter';
import { admitWorkflowRun, cancelWorkflowRun, settleStoppedWorkflowRunsOnMachineOffline, transitionWorkflowRun } from '@/app/workflows/workflowRunService';
import { emitHostedPresetWake } from '@/app/automations/automationScheduleWake';
import { runAutomationScheduleWorkerPass } from '@/app/automations/automationScheduleWorker';
import { encodeSensitiveContentForAtRestStorage } from '@/app/encryption/sensitiveContentAtRestStorage';
import { admitManagedControl } from '@/app/machines/managed/managedMutations';
import { projectManagedMachine } from '@/app/machines/managed/managedRows';
import { createPresentUserSessionAccessAuthentication } from '@/app/session/access/sessionAccessAuthentication.testkit';
import { publishSessionUsageLimitWaitInTx } from '@/app/session/metadata/sessionUsageLimitWait';
import { enqueuePendingMessage } from '@/app/session/pending/pendingMessageService';
import { db } from '@/storage/db';
import { inTx } from '@/storage/inTx';
import { createSignedAccountContentBinding } from '@/testkit/accountEncryption';
import { createAutomationWorkflowRecipeFixture } from '@/testkit/automationWorkflowRecipe';
import { restoreEnv, snapshotEnv } from '@/testkit/env';
import { createLightSqliteHarness, type LightSqliteHarness } from '@/testkit/lightSqliteHarness';
import { createHostedPlainGuest, withPreparedImage } from './hostedPlainGuest.testkit';
import { startHostedPresetWorker } from './hostedPresetWorker';

// Only the external push service is replaced.
const sendPush = vi.hoisted(() => vi.fn(async (messages: unknown[]) => messages.map(() => ({ status: 'ok' }))));
vi.mock('expo-server-sdk', () => ({ Expo: class {
    static isExpoPushToken() { return true; }
    chunkPushNotifications(messages: unknown[]) { return [messages]; }
    async sendPushNotificationsAsync(messages: unknown[]) { return await sendPush(messages); }
    async getPushNotificationReceiptsAsync() { return {}; }
} }));

const homeId = `srv_${'b'.repeat(32)}`;
const initialEnv = snapshotEnv();
let harness: LightSqliteHarness | undefined;

beforeEach(async () => {
    harness = await createLightSqliteHarness({ tempDirPrefix: 'hosted-machine-gone-', initAuth: true, initEncrypt: true,
        env: { HAPPIER_FEATURE_SESSIONS_FOLLOWING__ENABLED: 'true', HAPPIER_SERVER_IDENTITY_ID: homeId, HAPPIER_CANONICAL_SERVER_URL: 'https://home.example.test',
            HAPPIER_PUBLIC_SERVER_URL: 'https://home.example.test', HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional' } });
}, 120_000);
afterEach(async () => {
    try { await harness?.close(); } finally { restoreEnv(initialEnv); }
});

type Failure = 401 | 500 | 'unreachable';

/** E2B's web address. Every sandbox runs its own guest; deleting one here is what a person does in the provider's console. */
function createE2bWeb() {
    const sandboxes = new Map<string, { managedId: string; state: 'running' | 'paused'; guest: ReturnType<typeof createHostedPlainGuest> }>();
    const calls: string[] = [];
    const state: { failure?: Failure; acceptedKey?: string; seesNothing?: boolean; failsWhileDeleting: boolean; created: number;
        beforeDetail?: () => Promise<void>;
        /** A Delete is answered with an error; the sandbox itself can still be seen. */ refusesDelete?: boolean | (() => Promise<void>);
        /** Happier in the sandboxes has crashed: only a command brings it back. */ crashed?: 'starts again' | 'never answers';
        /** The plan's longest run ends then, until the sandbox starts again. */ planEndsAt?: number; onConnected?: () => Promise<void> } = { failsWhileDeleting: false, created: 0 };
    const frame = (value: unknown, flags = 0) => {
        const bytes = Buffer.from(JSON.stringify(value)), header = Buffer.alloc(5);
        header[0] = flags;
        header.writeUInt32BE(bytes.length, 1);
        return Buffer.concat([header, bytes]);
    };
    const request: typeof fetch = async (url, init) => {
        const { origin, pathname, hostname } = new URL(String(url));
        calls.push(`${init?.method ?? 'GET'} ${pathname}`);
        if (origin === 'https://api.e2b.app') {
            if (pathname === '/sandboxes/sandbox-1' && (init?.method ?? 'GET') === 'GET') await state.beforeDetail?.();
            if (state.failure === 'unreachable') throw new TypeError('fetch failed');
            if (state.failure) return new Response(null, { status: state.failure });
            if (state.acceptedKey && new Headers(init?.headers).get('x-api-key') !== state.acceptedKey) return new Response(null, { status: 401 });
            // Another team's key works, and that team has none of these computers.
            if (state.seesNothing) return pathname === '/v2/sandboxes' ? Response.json([]) : new Response(null, { status: 404 });
            if (state.failsWhileDeleting && await db.managedMachine.count({ where: { desired: 'delete' } })) return new Response(null, { status: 500 });
            if (pathname === '/v2/sandboxes' && init?.method === 'POST') {
                const sandboxID = `sandbox-${++state.created}`;
                const { metadata } = JSON.parse(new TextDecoder().decode(init.body as Uint8Array));
                sandboxes.set(sandboxID, { managedId: metadata['happier-managed-id'], state: 'running', guest: createHostedPlainGuest(homeId) });
                return Response.json({ sandboxID });
            }
            if (pathname === '/v2/sandboxes') return Response.json([...sandboxes].map(([sandboxID, { managedId }]) =>
                ({ sandboxID, metadata: { 'happier-managed-id': managedId } })));
            const [, id = '', action] = /^(?:\/v2)?\/sandboxes\/([^/]+)(?:\/(\w+))?$/.exec(pathname) ?? [];
            const sandbox = sandboxes.get(id);
            if (!sandbox) return new Response(null, { status: 404 });
            if (init?.method === 'DELETE' && state.refusesDelete) {
                if (typeof state.refusesDelete === 'function') await state.refusesDelete();
                return new Response(null, { status: 500 });
            }
            if (init?.method === 'DELETE') { sandboxes.delete(id); return new Response(null, { status: 204 }); }
            if (action === 'pause') { sandbox.state = 'paused'; return new Response(null, { status: 204 }); }
            if (action === 'timeout') return new Response(null, { status: 204 });
            if (action === 'connect') {
                // Its daemon goes on where it was paused.
                const machineId = sandbox.state === 'paused' ? sandbox.guest.registration()?.machineId : undefined;
                sandbox.state = 'running';
                state.planEndsAt = undefined;
                if (machineId && !state.crashed) {
                    await db.machine.update({ where: { id: machineId }, data: { active: true, lastActiveAt: new Date() } });
                    emitHostedPresetWake({ kind: 'machine', machineId });
                }
                await state.onConnected?.();
                return Response.json({ sandboxID: id, envdAccessToken: 'guest-token' });
            }
            return Response.json({ sandboxID: id, state: sandbox.state, endAt: new Date(state.planEndsAt ?? Date.now() + 3_600_000).toISOString(),
                envdAccessToken: 'guest-token', metadata: { 'happier-managed-id': sandbox.managedId } });
        }
        const sandbox = sandboxes.get(/sandbox-\d+/.exec(hostname)?.[0] ?? '');
        if (pathname !== '/process.Process/Start' || !sandbox) throw new Error(`Unexpected E2B request: ${String(url)}`);
        const { process: command } = JSON.parse(new TextDecoder().decode((init?.body as Uint8Array).subarray(5)));
        if (sandbox.state !== 'running') throw new Error('E2B runs nothing in a paused sandbox');
        const starts = sandbox.guest.registration() && /\bdaemon\b/.test(command.args.join(' '));
        if (starts && state.crashed === 'never answers') sandbox.guest.commands.push('daemon');
        const stdout = starts && state.crashed === 'never answers' ? JSON.stringify({ ok: true }) : await sandbox.guest.runE2b(command);
        if (starts && state.crashed === 'starts again') state.crashed = undefined;
        return new Response(Buffer.concat([frame({ event: { start: { pid: 1 } } }),
            frame({ event: { data: { stdout: encodeBase64(new TextEncoder().encode(stdout), 'base64') } } }),
            frame({ event: { end: { exited: true, exitCode: 0 } } }), frame({}, 2)]), { status: 200 });
    };
    return { request, sandboxes, calls, state };
}

const ref = { service: { pluginId: 'happier.machine.e2b', localId: 'e2b-account' }, accountId: 'my-e2b' };
/** Connecting the same account again, for example with another team's key. */
async function connectKey(accountId: string, token: string, expectedCredentialRevision: string | null) {
    const written = await mutateQualifiedConnectedServiceCredential({ accountId, ref,
        ...(expectedCredentialRevision ? { expectedCredentialRevision, expectedConfigurationRevision: null } : { expectedCredentialRevision: null }), authenticationModeId: 'api-key',
        content: { t: 'plain', v: { v: 1, values: { token } } }, metadata: { kind: 'token', scopes: [] } });
    if (written.status !== 'written') throw new Error(`Connecting failed: ${written.status}`);
    return written.credentialRevision;
}

/** The person puts a new key of the same provider account into the Saved Secret, which ends the old one, or only renames it. */
async function editSecret(change: 'new key' | 'new name' | 'withdrawn consent', used: Awaited<ReturnType<typeof createUsedComputer>>) {
    const { id: resourceId, revision } = await db.savedSecretResource.findFirstOrThrow({ where: { ownerAccountId: used.account.id } });
    const value = change === 'new name' ? 'provider-key' : 'next-key', name = change === 'new name' ? 'My E2B' : 'E2B';
    expect(await inTx(tx => updateSavedSecretResourceInTx(tx, { accountId: used.account.id, resourceId, expectedRevision: revision, displayName: name, kind: 'token',
        storedContent: { t: 'plain', v: { v: 1, value, name, kind: 'token',
            hostedWorkerConsents: change === 'withdrawn consent' ? [] : [{ service: 'always_on', purpose: 'cloud_machine_wake' }] } } })))
        .toMatchObject({ ok: true });
    used.e2b.state.acceptedKey = value;
}

/** The person disconnects the provider account, deletes its Saved Secret, or the Home can't read the key right now. */
async function loseKey(how: 'disconnected' | 'deleted' | 'unreadable', used: Awaited<ReturnType<typeof createUsedComputer>>) {
    if (how === 'deleted') await db.savedSecretResource.deleteMany({ where: { ownerAccountId: used.account.id } });
    else if (how === 'unreadable') await db.serviceAccountToken.updateMany({ where: { accountId: used.account.id }, data: { token: Buffer.from('unreadable') } });
    else {
        const { id: managedId, intentRevision: expectedIntentRevision } = await used.read();
        // They saw that this computer still exists.
        expect(await deleteQualifiedConnectedServiceCredential({ accountId: used.account.id, ref, expectedCredentialRevision: used.credentialRevision!,
            cleanupGroupReferences: true, managedResourceDispositions: [{ managedId, expectedIntentRevision, expectedAllocation: 'bound',
                responsibility: 'manual', opaquePreset: true }] })).toMatchObject({ status: 'deleted' });
    }
}

/** A preset that allows one computer at a time, and the computer its first Run made and left behind. */
async function createUsedComputer(connected = false) {
    const account = await db.account.create({ data: { encryptionMode: 'plain' } });
    const credentialRevision = connected ? await connectKey(account.id, 'provider-key', null) : null;
    await db.serviceAccountToken.updateMany({ where: { accountId: account.id }, data: { updatedAt: new Date(Date.now() - 2 * 60 * 60_000) } });
    const resourceId = randomUUID(), presetId = randomUUID();
    await db.savedSecretResource.create({ data: { id: resourceId, ownerAccountId: account.id, displayName: 'E2B', kind: 'token', revision: 1,
        encryptionMode: 'plain', storedContent: encodeSensitiveContentForAtRestStorage({ contentMode: 'plain',
            keyPath: ['storage', 'saved_secret_resource', resourceId, 'v1'], contentSchema: SavedSecretResourceStoredContentV1Schema,
            content: { t: 'plain', v: { ...(connected ? { v: 3, source: { kind: 'qualified-connected-account', ref } } : { v: 1, value: 'provider-key' }),
                name: 'E2B', kind: 'token', hostedWorkerConsents: [{ service: 'always_on', purpose: 'cloud_machine_wake' }] } } }) } });
    const presetContent = { v: 1, name: 'E2B sandbox', hostedProviderSecretRef: { resourceId, resourceRevision: 1 },
        ...withPreparedImage({ provider: { pluginId: 'happier.machine.e2b', localId: 'e2b' }, schemaVersion: 1, name: 'E2B sandbox',
            choices: { templateId: 'base', timeoutSeconds: 300 } }, { name: 'prepared', templateId: 'kept-image', buildId: 'build-1', launch: { templateId: 'kept-image', size: 'small' } }) };
    const app = createAuthenticatedTestApp();
    machinesRoutes(app);
    await app.ready();
    try {
        const saved = await app.inject({ method: 'POST', url: '/v1/machines/presets/create', headers: { 'x-test-user-id': account.id }, payload: {
            homeId, id: presetId, owner: { kind: 'account', accountId: account.id }, contentEncryptionMode: 'plain',
            retention: { kind: 'unused', afterMs: 60_000, effect: 'stop' }, wakeOnAcceptedMessage: true, simultaneousLimit: { maximum: 1 },
            content: { t: 'plain', v: presetContent }, recipients: [] } });
        expect(saved.statusCode, saved.body).toBe(200);
    } finally { await app.close(); }
    const definition = { v: 2, templateVersion: 2, triggerEvidence: null,
        workflow: { t: 'plain', v: { workspace: { directory: '/repo' }, executionTarget: { kind: 'session' },
            inlineDefinition: { version: 1, blocks: [{ kind: 'action', id: 'notice', actionId: 'notifications.notify_me',
                input: { message: { kind: 'literal', value: 'Run' } } }] } } }, presetTarget: { homeId, presetId } } as const;
    const recipe = serializeAutomationStoredWorkflowDefinitionRecipeV2(definition);
    if (recipe.kind !== 'available') throw new Error('Recipe serialization failed');
    const automation = await db.automation.create({ data: { accountId: account.id, name: 'E2B Run', enabled: true,
        templateVersion: 2, templateCiphertext: recipe.serialized } });
    const e2b = createE2bWeb();
    const onError = vi.fn();
    // A Home that has been listening for an hour may call a computer silent.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - 60 * 60_000 });
    let worker: ReturnType<typeof startHostedPresetWorker>;
    try { worker = startHostedPresetWorker({ redisEnabled: false, fetch: e2b.request, onError }); } finally { vi.useRealTimers(); }
    const look = async () => { worker.wake(); await worker.settled(); };
    const admitRun = async () => {
        const now = new Date();
        const admitted = await inTx(tx => admitAutomationRunTx({ tx, accountId: account.id, automationId: automation.id,
            cause: { kind: 'manual', invokedAt: now.getTime() }, manualIdempotencyKey: randomUUID(), triggerEvidenceEnvelope: null, now }));
        if (admitted.kind !== 'admitted') throw new Error('Run admission failed');
        return admitted.run.id;
    };
    const runId = await admitRun();
    await look();
    if (onError.mock.calls.length) throw onError.mock.calls[0]![0];
    const { machineId } = await db.automationRunAssignment.findFirstOrThrow({ where: { runId } });
    await db.automationRun.update({ where: { id: runId }, data: { state: 'succeeded', workflowCustodyState: 'settled', finishedAt: new Date() } });
    const { id: managedId } = await db.managedMachine.findFirstOrThrow({ where: { presetId } });
    await db.managedMachine.update({ where: { id: managedId }, data: { createdAt: new Date(Date.now() - 60 * 60_000) } });
    const read = () => db.managedMachine.findUniqueOrThrow({ where: { id: managedId } });
    const setPower = async (intent: 'suspend' | 'resume' | 'start') => {
        await admitManagedControl({ actorAccountId: account.id, custodianAccountId: account.id, input: { action: 'machines.managed.power.set',
            requestId: randomUUID(), input: { homeId, managedId, intent, when: 'now', expectedRevision: (await read()).intentRevision } } });
        await worker.settled();
    };
    return { account, credentialRevision, presetId, managedId, machineId, e2b, onError, worker, look, admitRun, read, setPower, definition,
        /** What the preset's page saves when the person turns "Allow cloud runs" off. */
        async turnCloudRunsOff() {
            const app = createAuthenticatedTestApp();
            machinesRoutes(app);
            await app.ready();
            try {
                const { revision } = await db.managedMachinePreset.findUniqueOrThrow({ where: { id: presetId } });
                const { hostedProviderSecretRef: _off, ...content } = presetContent;
                const saved = await app.inject({ method: 'POST', url: '/v1/machines/presets/update', headers: { 'x-test-user-id': account.id },
                    payload: { homeId, id: presetId, expectedRevision: revision, patch: { contentEncryptionMode: 'plain', content: { t: 'plain', v: content }, recipients: [] } } });
                expect(saved.statusCode, saved.body).toBe(200);
            } finally { await app.close(); }
        },
        async remove() {
            await admitManagedControl({ actorAccountId: account.id, custodianAccountId: account.id, input: { action: 'machines.managed.delete',
                requestId: randomUUID(), input: { homeId, managedId, intent: 'delete', when: 'now', expectedRevision: (await read()).intentRevision, reviewedDependencies: true } } });
            await look();
            expect(await read()).toMatchObject({ allocation: 'confirmed-absent' });
        },
        /** A Run that took the computer while it was on, and waits for it since it went off. */
        async admitWaitingRun() {
            await db.machine.update({ where: { id: machineId }, data: { active: true, lastActiveAt: new Date(), managedActivityKind: 'idle', managedActivityIdleSince: new Date() } });
            await look();
            await db.machine.update({ where: { id: machineId }, data: { active: false } });
            const runId = await admitRun();
            await db.managedMachine.update({ where: { id: managedId }, data: { admittedActionRequestId: runId, desired: 'start' } });
            return runId;
        },
        /** Its owner keeps it until they delete it, so silence never stops it. */
        async setKeep() { await db.managedMachine.update({ where: { id: managedId }, data: { retention: { kind: 'until-delete' } } }); },
        /** Off, as idle Stop leaves it. */
        async stop() {
            await setPower('suspend');
            await db.machine.update({ where: { id: machineId }, data: { active: false } });
            expect(await read()).toMatchObject({ desired: 'stop', allocation: 'bound', observation: { power: 'stopped' } });
        },
        async hearNothing() {
            await db.machine.update({ where: { id: machineId }, data: { active: false, lastActiveAt: new Date(Date.now() - 24 * 60 * 60_000) } });
            await db.managedMachine.update({ where: { id: managedId }, data: { observation: { ...(await read()).observation as object, observedAt: Date.now() - 60 * 60_000 } } });
            await look();
        },
        async sendMessage() {
            await db.machine.update({ where: { id: machineId }, data: { operationProtocolCapabilitiesRevision: 1,
                operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } } } });
            const session = await db.session.create({ data: { accountId: account.id, tag: randomUUID(), metadata: '{}', encryptionMode: 'plain', active: false } });
            expect(await inTx(tx => createSessionMachineAccessKeyInTx(tx, { accountId: account.id, sessionId: session.id, machineId, data: 'fixture-session-key' })))
                .toMatchObject({ ok: true });
            const sent = await enqueuePendingMessage({ actorUserId: account.id, authentication: createPresentUserSessionAccessAuthentication(),
                sessionId: session.id, localId: randomUUID(), targetMachineId: machineId, requestedAction: { v: 1, kind: 'send_now' },
                content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Good morning' } } } });
            expect(sent, JSON.stringify(sent)).toMatchObject({ ok: true });
            await worker.settled();
            return session.id;
        } };
}

it('gives a Run another computer when the provider no longer has the one it took', async () => {
    const used = await createUsedComputer();
    try {
        await used.stop();
        used.e2b.sandboxes.clear();
        const runId = await used.admitRun();
        await used.look();

        expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent', desired: 'delete' });
        expect(await db.machine.findUniqueOrThrow({ where: { id: used.machineId } })).toMatchObject({ active: false });
        // The preset allows one computer: the lost one no longer counts.
        const next = await db.managedMachine.findFirstOrThrow({ where: { presetId: used.presetId, allocation: 'bound' } });
        expect(next.id).not.toBe(used.managedId);
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId }, include: { assignments: true } }))
            .toMatchObject({ errorCode: null, assignments: [{ machineId: next.enrolledMachineId }] });
        expect([...used.e2b.sandboxes.keys()]).toEqual(['sandbox-2']);
    } finally { await used.worker.stop(); }
}, 120_000);

/** A plugin trigger this computer looks after: it checks the repository itself, or a webhook is handed to it. */
async function addPluginTrigger(used: Awaited<ReturnType<typeof createUsedComputer>>, transport: 'checkpointedPull' | 'durablePush') {
    const source = { eventPluginId: 'acme.repository', eventLocalId: 'repository-event', sourceSelectorId: randomUUID() };
    const computer = { machineId: used.machineId, installationId: 'installation-1', materializationId: 'materialization-1' };
    const automation = await db.automation.create({ data: { accountId: used.account.id, name: 'On a push', enabled: true, templateVersion: 2,
        templateCiphertext: JSON.stringify({ kind: 'happier_automation_template_plain_v1', payload: { prompt: 'push' } }) } });
    const triggerId = `trg_${randomUUID()}`;
    if (transport === 'durablePush') {
        const route = await db.pluginWebhookRoute.create({ data: { opaqueRouteId: randomUUID(), verifierKind: 'github_hmac_sha256_v1', routingKind: 'accountEndpoint' } });
        await db.pluginWebhookEndpoint.create({ data: { id: triggerId, accountId: used.account.id, pluginId: source.eventPluginId,
            webhookContributionId: 'repository-events', handlerActionId: 'receive', sourceInstanceId: 'source', ensureIdempotencyKey: triggerId,
            ensureRequestFingerprint: 'a'.repeat(64), setupKind: 'accountEndpointV1', routeId: route.id, routingKind: 'accountEndpoint',
            targetMachineId: computer.machineId, targetMachineInstallationId: computer.installationId,
            targetMaterializationId: computer.materializationId, targetPluginVersion: '1.0.0' } });
    }
    await db.automationTrigger.create({ data: { id: triggerId, automationId: automation.id, kind: 'pluginEvent', enabled: true, revision: 1, ...source,
        sourceContractVersion: 1, observationTransport: transport, definitionEnvelope: JSON.stringify({ t: 'plain', v: {} }),
        ...(transport === 'durablePush' ? { webhookEndpointId: triggerId, observationStartsAt: new Date() } : { watcherMachineId: computer.machineId,
            watcherMachineInstallationId: computer.installationId, watcherPluginId: source.eventPluginId, watcherMaterializationId: computer.materializationId }) } });
    await db.automationEventSourceStatus.create({ data: { triggerId, ...source, triggerRevision: 1, reporterMachineId: computer.machineId,
        reporterMachineInstallationId: computer.installationId, reporterMaterializationId: computer.materializationId,
        reporterSourceCustody: { kind: 'development', registeredRootId: 'root' }, state: 'observing', lastObservedAt: new Date() } });
    return async () => {
        const { automations } = await listAutomationDefinitionsPage({ accountId: used.account.id, details: true });
        return (await loadAutomationEventStatusProjections({ automations })).get(triggerId)?.sourceStatus;
    };
}

it.each(['checkpointedPull', 'durablePush'] as const)('says a plugin trigger (%s) stopped once the computer that looks after it is deleted', async transport => {
    const used = await createUsedComputer();
    try {
        const readStatus = await addPluginTrigger(used, transport);
        await used.stop();
        // Asleep it is still there: it goes on once it is up again.
        expect(await readStatus()).toMatchObject({ state: 'observing', code: null });

        // Unused for as long as its preset keeps it.
        await db.managedMachine.update({ where: { id: used.managedId }, data: { retention: { kind: 'unused', afterMs: 60_000, effect: 'delete' } } });
        await db.machine.update({ where: { id: used.machineId }, data: { lastActiveAt: new Date(Date.now() - 60 * 60_000) } });
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent' });

        expect(await readStatus()).toMatchObject({ state: 'attention', code: 'machine_deleted', nextRetryAt: null });
    } finally { await used.worker.stop(); }
}, 120_000);

it('gives a Run another computer when deleting the lost one first fails', async () => {
    const used = await createUsedComputer();
    try {
        await used.stop();
        used.e2b.sandboxes.clear();
        used.e2b.state.failsWhileDeleting = true;
        const runId = await used.admitRun();
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'bound', desired: 'delete' });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ state: 'queued', errorCode: 'preset_limit_reached' });
        used.e2b.state.failsWhileDeleting = false;
        // The Home's next retry ends the deletion, the one after that makes the Run's new computer.
        await used.look();
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent' });
        const next = await db.managedMachine.findFirstOrThrow({ where: { presetId: used.presetId, allocation: 'bound' } });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId }, include: { assignments: true } }))
            .toMatchObject({ errorCode: null, assignments: [{ machineId: next.enrolledMachineId }] });
    } finally { await used.worker.stop(); }
}, 120_000);

it.each(['same', 'another'] as const)('with a connected account, a missing computer counts as deleted only under the key it was made with: %s key', async key => {
    const used = await createUsedComputer(true);
    try {
        await used.stop();
        if (key === 'another') await connectKey(used.account.id, 'key-of-another-team', used.credentialRevision);
        // Checking a working account, as ordinary use does, doesn't replace its key.
        else expect(await mutateQualifiedConnectedServiceCredentialHealth({ accountId: used.account.id, ref, expectedCredentialRevision: used.credentialRevision!,
            expectedConfigurationRevision: null, health: { v: 1, status: 'connected', reconnectRequired: false } })).toMatchObject({ status: 'written' });
        used.e2b.sandboxes.clear();
        const runId = await used.admitRun();
        await used.look();
        const run = await db.automationRun.findUniqueOrThrow({ where: { id: runId }, include: { assignments: true } });
        if (key === 'same') {
            expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent' });
            expect(run).toMatchObject({ errorCode: null, assignments: [{ machineId: expect.any(String) }] });
        } else {
            expect(await used.read()).toMatchObject({ allocation: 'bound', archivedAt: null });
            expect((await used.read()).desired).not.toBe('delete');
            expect(run).toMatchObject({ state: 'failed', errorCode: 'resource_absent_under_current_key', assignments: [] });
            expect(used.e2b.state.created).toBe(1);
            expect(used.e2b.calls.filter(call => call.startsWith('DELETE'))).toEqual([]);
        }
    } finally { await used.worker.stop(); }
}, 120_000);

it('gives a Run another computer when the one it waits for went silent because it is gone', async () => {
    const used = await createUsedComputer();
    try {
        const runId = await used.admitWaitingRun();
        // The Run took it while it was on; then somebody deleted it.
        used.e2b.sandboxes.clear();
        await used.hearNothing();
        await used.look();
        const next = await db.managedMachine.findFirstOrThrow({ where: { presetId: used.presetId, allocation: 'bound' } });
        expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent' });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId }, include: { assignments: true } }))
            .toMatchObject({ errorCode: null, assignments: [{ machineId: next.enrolledMachineId }] });
    } finally { await used.worker.stop(); }
}, 120_000);

it.each([
    ['the key may not be the one it was made with', 'resource_absent_under_current_key'],
    ['the provider refuses the key', 'credential_unavailable'],
    ['the provider has a passing fault', null],
] as const)('tells a Run that waits for a silent computer why it cannot go on: %s', async (_, errorCode) => {
    const used = await createUsedComputer(true);
    try {
        const runId = await used.admitWaitingRun();
        if (errorCode === 'resource_absent_under_current_key') {
            await connectKey(used.account.id, 'key-of-another-team', used.credentialRevision);
            used.e2b.sandboxes.clear();
        } else used.e2b.state.failure = errorCode ? 401 : 500;
        await used.hearNothing();
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId }, include: { assignments: true } }))
            .toMatchObject({ state: errorCode ? 'failed' : 'queued', errorCode, assignments: [] });
        expect(await used.read()).toMatchObject({ allocation: 'bound', archivedAt: null });
        expect(used.e2b.state.created).toBe(1);
    } finally { await used.worker.stop(); }
}, 120_000);

it.each(['Stop', 'Delete'] as const)('asks a provider that refuses the key less and less often about a %s, and at once when its owner presses again', async effect => {
    const used = await createUsedComputer(true);
    const start = Date.now();
    const press = async () => {
        if (effect === 'Stop') return await used.setPower('suspend');
        await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: { action: 'machines.managed.delete', requestId: randomUUID(),
            input: { homeId, managedId: used.managedId, intent: 'delete', when: 'now', expectedRevision: (await used.read()).intentRevision, reviewedDependencies: true } } });
        await used.worker.settled();
    };
    try {
        await db.managedMachine.update({ where: { id: used.managedId }, data: { retention: { kind: 'unused', afterMs: 3 * 24 * 60 * 60_000, effect: 'stop' } } });
        used.e2b.state.failure = 401;
        await press();
        const asks = async (afterMs: number) => {
            vi.setSystemTime(start + afterMs);
            const before = used.e2b.calls.length;
            await used.look();
            return used.e2b.calls.length > before;
        };
        vi.useFakeTimers({ toFake: ['Date'], now: start });
        const asked: number[] = [];
        for (let minute = 1; minute <= 4 * 60; minute++) if (await asks(minute * 60_000)) asked.push(minute);
        // Each time after as long as it has refused already, and never later than after an hour.
        expect(asked).toEqual([1, 2, 4, 8, 16, 32, 64, 124, 184]);
        const { startRefusal, cleanup } = projectManagedMachine(await used.read());
        expect(effect === 'Stop' ? startRefusal : cleanup?.reason).toBe('credential_unavailable');
        const before = used.e2b.calls.length;
        await press();
        expect(used.e2b.calls.length).toBeGreaterThan(before);
        // The account got a key that works.
        used.e2b.state.failure = undefined;
        await press();
        expect(await used.read()).toMatchObject(effect === 'Stop' ? { observation: { power: 'stopped' } } : { allocation: 'confirmed-absent' });
    } finally { vi.useRealTimers(); await used.worker.stop(); }
}, 120_000);

it.each([
    ['start', 'disconnected', 'credential_unavailable'],
    ['start', 'deleted', 'credential_unavailable'],
    ['start', 'unreadable', null],
    ['stop', 'disconnected', 'credential_unavailable'],
    ['stop', 'deleted', 'credential_unavailable'],
    ['stop', 'unreadable', null],
] as const)('ends a Run whose computer cannot %s because the key is %s only when there is no key any more', async (effect, how, errorCode) => {
    const used = await createUsedComputer(true);
    try {
        if (effect === 'start') await used.stop();
        const runId = effect === 'stop' ? await used.admitWaitingRun() : null;
        await loseKey(how, used);
        const id = runId ?? await used.admitRun();
        await (effect === 'stop' ? used.hearNothing() : used.look());
        expect(await db.automationRun.findUniqueOrThrow({ where: { id }, include: { assignments: true } }))
            .toMatchObject({ state: errorCode ? 'failed' : 'queued', errorCode, assignments: [] });
        // The computer is still there and still costs money.
        expect(await used.read()).toMatchObject({ allocation: 'bound', archivedAt: null });
        expect(used.e2b.sandboxes.size).toBe(1);
    } finally { await used.worker.stop(); }
}, 120_000);

it('makes no new computer for a Run after its account was removed, though the preset still names the permission', async () => {
    const used = await createUsedComputer(true);
    try {
        await used.remove();
        const made = used.e2b.calls.length;
        expect(await deleteQualifiedConnectedServiceCredential({ accountId: used.account.id, ref, expectedCredentialRevision: used.credentialRevision!,
            cleanupGroupReferences: true })).toMatchObject({ status: 'deleted' });
        // The link to the account is still there, with its permission.
        expect(await db.savedSecretResource.count({ where: { ownerAccountId: used.account.id } })).toBe(1);
        const id = await used.admitRun();
        await used.look();
        expect(await db.automationRun.findUniqueOrThrow({ where: { id }, include: { assignments: true } }))
            .toMatchObject({ state: 'failed', errorCode: 'credential_unavailable', assignments: [] });
        expect(used.e2b.sandboxes.size).toBe(0);
        expect(used.e2b.calls.length).toBe(made);
    } finally { await used.worker.stop(); }
}, 120_000);

it('keeps a computer it cannot delete without a key, and deletes it once the account is connected again', async () => {
    const used = await createUsedComputer(true);
    try {
        await loseKey('disconnected', used);
        await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: { action: 'machines.managed.delete',
            requestId: randomUUID(), input: { homeId, managedId: used.managedId, intent: 'delete', when: 'now',
                expectedRevision: (await used.read()).intentRevision, reviewedDependencies: true } } });
        await used.look();
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'bound', archivedAt: null, desired: 'delete',
            cleanup: { disposition: 'unavailable', reason: 'credential_unavailable' } });
        expect(used.e2b.sandboxes.size).toBe(1);
        await connectKey(used.account.id, 'provider-key', null);
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent' });
        expect(used.e2b.sandboxes.size).toBe(0);
    } finally { await used.worker.stop(); }
}, 120_000);

it('does not call a computer deleted that a key of another team cannot see, after the first key was refused', async () => {
    const used = await createUsedComputer(true);
    try {
        used.e2b.state.failure = 401;
        await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: { action: 'machines.managed.delete', requestId: randomUUID(),
            input: { homeId, managedId: used.managedId, intent: 'delete', when: 'now', expectedRevision: (await used.read()).intentRevision, reviewedDependencies: true } } });
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'bound', cleanup: { disposition: 'unavailable', reason: 'credential_unavailable' } });
        await connectKey(used.account.id, 'next-key', used.credentialRevision);
        used.e2b.state.failure = undefined;
        used.e2b.state.seesNothing = true;
        const before = used.e2b.calls.length;
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60 * 60_000 });
        await used.look();
        expect(used.e2b.calls.length).toBeGreaterThan(before);
        expect(used.e2b.calls.slice(before).filter(call => call.startsWith('DELETE'))).toEqual([]);
        expect(await used.read()).toMatchObject({ allocation: 'bound', desired: 'delete', archivedAt: null,
            cleanup: { disposition: 'unavailable', reason: 'resource_absent_under_current_key' } });
    } finally { vi.useRealTimers(); await used.worker.stop(); }
}, 120_000);

it.each([['Delete', 500], ['Delete', 'unreachable'], ['Stop', 500]] as const)('deletes a computer whose owner pressed %s and then Delete while its provider answered %s', async (first, failure) => {
    const used = await createUsedComputer(true);
    const pressDelete = async () => {
        await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: { action: 'machines.managed.delete', requestId: randomUUID(),
            input: { homeId, managedId: used.managedId, intent: 'delete', when: 'now', expectedRevision: (await used.read()).intentRevision, reviewedDependencies: true } } });
        await used.worker.settled();
    };
    try {
        used.e2b.state.failure = failure;
        if (first === 'Stop') await used.setPower('suspend');
        else await pressDelete();
        await pressDelete();
        expect(await used.read()).toMatchObject({ allocation: 'bound', desired: 'delete' });
        expect(used.e2b.sandboxes.size).toBe(1);
        used.e2b.state.failure = undefined;
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60 * 60_000 });
        for (let look = 0; look < 3; look++) {
            await used.look();
            vi.setSystemTime(Date.now() + 60_000);
        }
        expect(used.e2b.sandboxes.size).toBe(0);
        expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent', cleanup: null });
        const before = used.e2b.calls.length;
        await used.look();
        expect(used.e2b.calls.length).toBe(before);
    } finally { vi.useRealTimers(); await used.worker.stop(); }
}, 120_000);

it.each(["another team's key since", "a new key of the same team since", 'a new key of the same team before, still there',
    'a new key of the same team before, gone', 'a new key of the same team before, gone after an outage'] as const)('after a Delete that failed at its provider, believes "not found" only from a key that saw the computer: %s', async key => {
    const used = await createUsedComputer(true);
    const start = Date.now();
    const lookLater = async (minutes: number) => { vi.setSystemTime(start + minutes * 60_000); await used.look(); };
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    try {
        const early = key.includes('before');
        if (early) { await connectKey(used.account.id, 'next-key', used.credentialRevision); vi.setSystemTime(start + 1_000); }
        // The computer can still be seen at the provider, or nothing can.
        if (early) used.e2b.state.refusesDelete = true;
        else used.e2b.state.failure = 500;
        await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: { action: 'machines.managed.delete', requestId: randomUUID(),
            input: { homeId, managedId: used.managedId, intent: 'delete', when: 'now', expectedRevision: (await used.read()).intentRevision, reviewedDependencies: true } } });
        await used.worker.settled();
        expect(await used.read()).toMatchObject({ allocation: 'bound', desired: 'delete' });
        used.e2b.state.failure = undefined;
        used.e2b.state.refusesDelete = false;
        if (early) {
            if (key.endsWith('after an outage')) {
                used.e2b.state.failure = 500;
                await lookLater(60);
                expect(await used.read()).toMatchObject({ allocation: 'bound' });
                used.e2b.state.failure = undefined;
            }
            if (key.includes('gone')) used.e2b.sandboxes.clear();
            await lookLater(180);
            expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent', cleanup: null });
            return;
        }
        vi.setSystemTime(start + 60_000);
        const nextRevision = await connectKey(used.account.id, 'next-key', used.credentialRevision);
        if (key === "another team's key since") used.e2b.state.seesNothing = true;
        const before = used.e2b.calls.length;
        await lookLater(120);
        if (key === 'a new key of the same team since') {
            expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent', cleanup: null });
            expect(used.e2b.sandboxes.size).toBe(0);
            return;
        }
        expect(used.e2b.calls.slice(before).filter(call => call.startsWith('DELETE'))).toEqual([]);
        expect(await used.read()).toMatchObject({ allocation: 'bound', desired: 'delete', archivedAt: null,
            cleanup: { disposition: 'unavailable', reason: 'resource_absent_under_current_key' } });
        // With the right team's key it goes.
        await connectKey(used.account.id, 'provider-key', nextRevision);
        used.e2b.state.seesNothing = false;
        await lookLater(240);
        expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent', cleanup: null });
        expect(used.e2b.sandboxes.size).toBe(0);
    } finally { vi.useRealTimers(); await used.worker.stop(); }
}, 120_000);

it.each([500, 'unreachable'] as const)('does not believe "not found" from another team\'s key because a Run used the computer after the key was changed (%s)', async failure => {
    const used = await createUsedComputer(true);
    const start = Date.now();
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    try {
        const nextRevision = await connectKey(used.account.id, 'next-key', used.credentialRevision);
        vi.setSystemTime(start + 60_000);
        // What a Run leaves that takes a computer that is on: its daemon was heard, nobody asked the provider.
        await db.managedMachine.update({ where: { id: used.managedId }, data: { observation: { observedAt: Date.now(), availability: 'present', power: 'running' } } });
        used.e2b.state.failure = failure;
        vi.setSystemTime(start + 120_000);
        await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: { action: 'machines.managed.delete', requestId: randomUUID(),
            input: { homeId, managedId: used.managedId, intent: 'delete', when: 'now', expectedRevision: (await used.read()).intentRevision, reviewedDependencies: true } } });
        await used.worker.settled();
        used.e2b.state.failure = undefined;
        used.e2b.state.seesNothing = true;
        vi.setSystemTime(start + 60 * 60_000);
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'bound', desired: 'delete', archivedAt: null,
            cleanup: { disposition: 'unavailable', reason: 'resource_absent_under_current_key' } });
        expect(used.e2b.sandboxes.size).toBe(1);
        await connectKey(used.account.id, 'provider-key', nextRevision);
        used.e2b.state.seesNothing = false;
        vi.setSystemTime(start + 3 * 60 * 60_000);
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent', cleanup: null });
        expect(used.e2b.sandboxes.size).toBe(0);
    } finally { vi.useRealTimers(); await used.worker.stop(); }
}, 120_000);

it.each(['after it failed', 'while it was still being tried'] as const)('counts the 30 days anew when its person took a failed Delete back %s and deletes the computer much later', async when => {
    const used = await createUsedComputer(true);
    const start = Date.now();
    const press = async (action: 'delete' | 'start') => {
        const common = { homeId, managedId: used.managedId, when: 'now' as const, expectedRevision: (await used.read()).intentRevision };
        await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: action === 'delete'
            ? { action: 'machines.managed.delete', requestId: randomUUID(), input: { ...common, intent: 'delete', reviewedDependencies: true } }
            : { action: 'machines.managed.power.set', requestId: randomUUID(), input: { ...common, intent: 'start' } } });
    };
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    try {
        if (when === 'after it failed') {
            used.e2b.state.failure = 401;
            await press('delete');
            await used.worker.settled();
            expect(await used.read()).toMatchObject({ allocation: 'bound', desired: 'delete' });
            used.e2b.state.failure = undefined;
            await press('start');
        } else {
            used.e2b.state.refusesDelete = async () => { used.e2b.state.refusesDelete = true; await press('start'); };
            await press('delete');
            await vi.waitFor(() => { expect(used.e2b.state.refusesDelete).toBe(true); });
        }
        await used.worker.settled();
        used.e2b.state.refusesDelete = false;
        expect(await used.read()).toMatchObject({ allocation: 'bound', desired: 'start' });
        vi.setSystemTime(start + 40 * 24 * 60 * 60_000);
        used.e2b.state.failure = 500;
        await press('delete');
        await used.worker.settled();
        expect(await used.read()).toMatchObject({ allocation: 'bound', desired: 'delete', archivedAt: null, cleanup: { reason: 'native_effect_unknown' } });
        used.e2b.state.failure = undefined;
        vi.setSystemTime(start + 41 * 24 * 60 * 60_000);
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent', cleanup: null });
    } finally { vi.useRealTimers(); await used.worker.stop(); }
}, 120_000);

it.each([500, 'cannot see it'] as const)('never takes an old computer off the list because its Delete failed (%s), and gives up after 30 days of trying', async failure => {
    const used = await createUsedComputer(true);
    const day = 24 * 60 * 60_000, start = Date.now();
    const pressDelete = async () => {
        await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: { action: 'machines.managed.delete', requestId: randomUUID(),
            input: { homeId, managedId: used.managedId, intent: 'delete', when: 'now', expectedRevision: (await used.read()).intentRevision, reviewedDependencies: true } } });
        await used.worker.settled();
    };
    const lookOn = async (at: number) => {
        vi.setSystemTime(at);
        const before = used.e2b.calls.length;
        await used.look();
        return used.e2b.calls.length > before;
    };
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    try {
        await db.managedMachine.update({ where: { id: used.managedId }, data: { createdAt: new Date(start - 40 * day) } });
        if (failure === 500) used.e2b.state.failure = 500;
        else { await connectKey(used.account.id, 'next-key', used.credentialRevision); used.e2b.state.seesNothing = true; }
        await pressDelete();
        const kept = { allocation: 'bound', desired: 'delete', archivedAt: null };
        expect(await used.read()).toMatchObject(kept);
        expect(await lookOn(start + 29 * day)).toBe(true);
        expect(await used.read()).toMatchObject(kept);
        expect(await lookOn(start + 30 * day + 60_000)).toBe(true);
        expect(await used.read()).toMatchObject({ ...kept, cleanup: { disposition: 'unavailable', reason: 'manual_responsibility' } });
        expect(await lookOn(start + 31 * day)).toBe(false);
        expect(await used.read()).toMatchObject(kept);
        // Its person may still ask once more.
        used.e2b.state.failure = undefined;
        used.e2b.state.seesNothing = false;
        await pressDelete();
        expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent', cleanup: null });
        expect(used.e2b.sandboxes.size).toBe(0);
    } finally { vi.useRealTimers(); await used.worker.stop(); }
}, 120_000);

it('asks soon again about a computer that was used since its provider last refused to stop it', async () => {
    const used = await createUsedComputer(true);
    const start = Date.now();
    const asks = async (look: () => Promise<unknown>) => {
        const before = used.e2b.calls.length;
        await look();
        return used.e2b.calls.length > before;
    };
    try {
        used.e2b.state.failure = 401;
        expect(await asks(used.hearNothing)).toBe(true);
        vi.useFakeTimers({ toFake: ['Date'], now: start + 60_000 });
        await db.machine.update({ where: { id: used.machineId }, data: { active: true, lastActiveAt: new Date(), managedActivityKind: 'busy', managedActivityIdleSince: null } });
        await used.look();
        vi.setSystemTime(start + 5 * 60 * 60_000);
        expect(await asks(used.hearNothing)).toBe(true);
        vi.setSystemTime(start + 5 * 60 * 60_000 + 60_000);
        expect(await asks(used.look)).toBe(true);
        expect((await used.read()).observation).toMatchObject({ power: 'running' });
    } finally { vi.useRealTimers(); await used.worker.stop(); }
}, 120_000);

describe('an unused computer the Home cannot end because its account was disconnected', () => {
    const refusal = async (used: Awaited<ReturnType<typeof createUsedComputer>>) => projectManagedMachine(await used.read()).startRefusal;

    it.each(['the account is connected again', 'somebody uses it again', 'its owner deletes it'] as const)('says that it is still on until %s', async end => {
        const used = await createUsedComputer(true);
        try {
            await loseKey('disconnected', used);
            const { intentRevision } = await used.read();
            await used.hearNothing();
            const told = await used.read();
            expect(told).toMatchObject({ desired: 'start', intentRevision, observation: { power: 'running' } });
            expect(await refusal(used)).toBe('credential_unavailable');
            await used.look();
            expect({ ...await used.read(), updatedAt: null }).toEqual({ ...told, updatedAt: null });

            if (end === 'the account is connected again') {
                await connectKey(used.account.id, 'provider-key', null);
                await used.look();
                // It is off now, and nothing refused a Start.
                expect(await used.read()).toMatchObject({ desired: 'stop', observation: { power: 'stopped' } });
            } else if (end === 'somebody uses it again') {
                await db.machine.update({ where: { id: used.machineId }, data: { active: true, lastActiveAt: new Date(), managedActivityKind: 'busy', managedActivityIdleSince: null } });
                await used.look();
                expect(await used.read()).toMatchObject({ desired: 'start', intentRevision });
            } else {
                await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: { action: 'machines.managed.delete',
                    requestId: randomUUID(), input: { homeId, managedId: used.managedId, intent: 'delete', when: 'now', expectedRevision: intentRevision, reviewedDependencies: true } } });
                await used.look();
                expect(await used.read()).toMatchObject({ desired: 'delete', cleanup: { reason: 'credential_unavailable' } });
            }
            expect(await refusal(used)).toBeUndefined();
        } finally { await used.worker.stop(); }
    }, 120_000);

    it('goes on saying so after its owner pressed Stop, until it is off', async () => {
        const used = await createUsedComputer(true);
        try {
            await loseKey('disconnected', used);
            await used.hearNothing();
            await used.setPower('suspend');
            await used.look();
            const told = await used.read();
            expect(told).toMatchObject({ desired: 'stop', observation: { power: 'running' } });
            expect(await refusal(used)).toBe('credential_unavailable');
            await used.look();
            expect({ ...await used.read(), updatedAt: null }).toEqual({ ...told, updatedAt: null });
            await connectKey(used.account.id, 'provider-key', null);
            await used.look();
            expect(await used.read()).toMatchObject({ desired: 'stop', observation: { power: 'stopped' } });
            expect(await refusal(used)).toBeUndefined();
        } finally { await used.worker.stop(); }
    }, 120_000);

    it('says that it could not be deleted, once', async () => {
        const used = await createUsedComputer(true);
        try {
            await loseKey('disconnected', used);
            await db.managedMachine.update({ where: { id: used.managedId }, data: { retention: { kind: 'unused', afterMs: 60_000, effect: 'delete' } } });
            await used.hearNothing();
            const told = await used.read();
            expect(told).toMatchObject({ allocation: 'bound', desired: 'delete', cleanup: { disposition: 'unavailable', reason: 'credential_unavailable' } });
            await used.look();
            expect({ ...await used.read(), updatedAt: null }).toEqual({ ...told, updatedAt: null });
        } finally { await used.worker.stop(); }
    }, 120_000);
});

describe.each(['new key', 'new name'] as const)('after its Saved Secret got a %s', change => {
    it.each(['Start', 'Stop', 'Delete', 'waiting Run'] as const)('a computer still follows a %s', async effect => {
        const used = await createUsedComputer();
        try {
            if (effect === 'Start') await used.stop();
            const runId = effect === 'waiting Run' ? await used.admitWaitingRun() : null;
            await editSecret(change, used);
            if (effect === 'Start') await used.setPower('resume');
            else if (effect === 'Stop') await used.setPower('suspend');
            else if (effect === 'waiting Run') {
                // Its Happier is asked to start first, and doesn't answer either.
                used.e2b.state.crashed = 'never answers';
                await used.hearNothing();
                await db.managedMachine.update({ where: { id: used.managedId }, data: { observation: { ...(await used.read()).observation as object, observedAt: Date.now() - 60 * 60_000 } } });
            }
            else await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: { action: 'machines.managed.delete',
                requestId: randomUUID(), input: { homeId, managedId: used.managedId, intent: 'delete', when: 'now',
                    expectedRevision: (await used.read()).intentRevision, reviewedDependencies: true } } });
            await used.look();
            expect([...used.e2b.sandboxes.values()].map(sandbox => sandbox.state))
                .toEqual(effect === 'Delete' ? [] : [effect === 'Start' ? 'running' : 'paused']);
            if (effect === 'Delete') expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent' });
            // The Home could stop the computer that went silent, so the Run ends as it does for any such computer.
            if (runId) expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ state: 'failed', errorCode: 'daemon_not_running' });
        } finally { await used.worker.stop(); }
    }, 120_000);

    it('a new Run gets a computer', async () => {
        const used = await createUsedComputer();
        try {
            await used.stop();
            await editSecret(change, used);
            const runId = await used.admitRun();
            await used.look();
            expect(await db.automationRunAssignment.count({ where: { runId } })).toBe(1);
        } finally { await used.worker.stop(); }
    }, 120_000);
});

/** A schedule on the preset itself, as the person sets it up, and its next time coming. */
async function runDueSchedule(used: Awaited<ReturnType<typeof createUsedComputer>>) {
    const { id: automationId } = await createAutomation({ accountId: used.account.id, input: { automationId: randomUUID(), name: 'Daily', enabled: true,
        executionRecipe: AutomationStoredWorkflowDefinitionRecipeV2Schema.parse({ ...used.definition, templateVersion: 1 }), assignments: [],
        triggers: [{ triggerId: AutomationTriggerIdSchema.parse(randomUUID()), trigger: { kind: 'schedule', enabled: true,
            schedule: { kind: 'interval', scheduleExpr: null, everyMs: 24 * 60 * 60_000, timezone: null } } }] } });
    const { nextRunAt } = await db.automationTrigger.findFirstOrThrow({ where: { automationId } });
    await runAutomationScheduleWorkerPass({ now: nextRunAt! });
    await used.look();
    return await db.automationRun.findFirstOrThrow({ where: { automationId }, include: { assignments: true } });
}

it.each(['outage', 'briefly missing', 'key swapped', 'run stopped'] as const)('gives a scheduled Run a full preset slot only after the retained computer is gone (%s)', async failure => {
    const used = await createUsedComputer(failure === 'key swapped');
    const app = createAuthenticatedTestApp();
    machinesRoutes(app);
    try {
        await used.stop();
        const { revision } = await db.managedMachinePreset.findUniqueOrThrow({ where: { id: used.presetId } });
        const updated = await app.inject({ method: 'POST', url: '/v1/machines/presets/update', headers: { 'x-test-user-id': used.account.id },
            payload: { homeId, id: used.presetId, expectedRevision: revision, patch: { retention: { kind: 'until-delete' } } } });
        expect(updated.statusCode, updated.body).toBe(200);
        // The earlier revision's computer still occupies the place and a new Run cannot reuse it.
        const start = Date.now();
        vi.useFakeTimers({ toFake: ['Date'], now: start });
        const before = used.e2b.calls.length;
        if (failure === 'outage') used.e2b.state.failure = 500;
        else used.e2b.state.seesNothing = true;
        const run = await runDueSchedule(used);
        const firstLook = used.e2b.calls.slice(before);
        expect(firstLook).toContain('GET /sandboxes/sandbox-1');
        expect(firstLook).not.toContain('DELETE /sandboxes/sandbox-1');
        expect(run).toMatchObject({ state: 'queued', errorCode: 'preset_limit_reached', assignments: [] });
        expect(await used.read()).toMatchObject({ allocation: 'bound' });
        expect(used.e2b.state.created).toBe(1);

        if (failure === 'key swapped' || failure === 'run stopped') {
            if (failure === 'key swapped') {
                vi.setSystemTime(start + 1_000);
                await connectKey(used.account.id, 'next-key', used.credentialRevision);
                used.e2b.state.acceptedKey = 'next-key';
            } else {
                used.e2b.sandboxes.clear();
                used.e2b.state.beforeDetail = async () => {
                    used.e2b.state.beforeDetail = undefined;
                    await cancelAutomationRun({ accountId: used.account.id, runId: run.id });
                };
            }
            const beforeSecondLook = used.e2b.calls.length;
            vi.setSystemTime(start + 5_000);
            await used.look();
            expect(used.e2b.calls.slice(beforeSecondLook)).toContain('GET /sandboxes/sandbox-1');
            const currentRun = await db.automationRun.findUniqueOrThrow({ where: { id: run.id }, include: { assignments: true } });
            expect(currentRun).toMatchObject({ state: failure === 'key swapped' ? 'queued' : 'cancelled', assignments: [] });
            expect(await used.read()).toMatchObject({ allocation: 'bound' });
            expect(used.e2b.calls.slice(before)).not.toContain('DELETE /sandboxes/sandbox-1');
            expect(used.e2b.state.created).toBe(1);
            return;
        }

        if (failure === 'outage') {
            const asks = () => used.e2b.calls.slice(before).filter(call => call === 'GET /sandboxes/sandbox-1').length;
            expect(asks()).toBe(1);
            for (let seconds = 5; seconds < 60; seconds += 5) {
                vi.setSystemTime(start + seconds * 1_000);
                await used.look();
            }
            expect(asks()).toBe(5);
        }
        let otherRunId: string | undefined;
        if (failure === 'briefly missing') {
            used.e2b.state.seesNothing = false;
            vi.setSystemTime(start + 5_000);
            await used.look();
            expect(await used.read()).toMatchObject({ allocation: 'bound' });
            otherRunId = await used.admitRun();
        }
        used.e2b.state.failure = undefined;
        used.e2b.sandboxes.clear();
        vi.setSystemTime(start + 80_000);
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'bound' });
        expect(used.e2b.calls.slice(before)).not.toContain('DELETE /sandboxes/sandbox-1');
        let sawDeleteRead = false;
        used.e2b.state.beforeDetail = async () => {
            if ((await used.read()).desired === 'delete') sawDeleteRead = true;
        };
        vi.setSystemTime(start + 85_000);
        await used.look();

        expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent' });
        // The provider's destroy action checks for the sandbox before sending a DELETE.
        expect(sawDeleteRead).toBe(true);
        expect(used.e2b.calls.slice(before)).not.toContain('DELETE /sandboxes/sandbox-1');
        expect([...used.e2b.sandboxes.keys()]).toEqual(['sandbox-2']);
        const next = await db.managedMachine.findFirstOrThrow({ where: { presetId: used.presetId, allocation: 'bound' } });
        const runs = await db.automationRun.findMany({ where: { id: { in: otherRunId ? [run.id, otherRunId] : [run.id] } }, include: { assignments: true } });
        expect(runs.filter(candidate => candidate.assignments.length)).toMatchObject([
            { state: 'queued', errorCode: null, assignments: [{ machineId: next.enrolledMachineId }] },
        ]);
        if (otherRunId) expect(runs.filter(candidate => !candidate.assignments.length)).toMatchObject([
            { state: 'queued', errorCode: 'preset_limit_reached' },
        ]);
    } finally { vi.useRealTimers(); await used.worker.stop(); await app.close(); }
}, 120_000);

describe.each(['is as it was', 'got a new name', 'got a new key'] as const)('with "Allow cloud runs" off and a key that %s', key => {
    it.each(['an off computer', 'no computer'] as const)('a due schedule makes nothing, says why and comes again: %s', async has => {
        const used = await createUsedComputer();
        try {
            await used.stop();
            if (has === 'no computer') await used.remove();
            if (key !== 'is as it was') await editSecret(key === 'got a new name' ? 'new name' : 'new key', used);
            await used.turnCloudRunsOff();
            const before = used.e2b.calls.length;
            const computers = await db.managedMachine.count();
            const run = await runDueSchedule(used);
            expect(run).toMatchObject({ state: 'failed', errorCode: 'cloud_runs_required', assignments: [] });
            // No empty computer stays behind.
            expect(await db.managedMachine.count()).toBe(computers);
            expect((await db.automationTrigger.findFirstOrThrow({ where: { automationId: run.automationId! } })).nextRunAt!.getTime())
                .toBe(run.causeScheduledFor!.getTime() + 24 * 60 * 60_000);
            // Nothing reached the provider, so nothing costs money.
            expect(used.e2b.calls.slice(before)).toEqual([]);
        } finally { await used.worker.stop(); }
    }, 120_000);
});

it.each([
    ['was deleted', 'credential_unavailable'],
    ['now holds another provider\'s key', 'credential_unavailable'],
] as const)('a due schedule makes nothing and says why when its key %s', async (how, errorCode) => {
    const used = await createUsedComputer();
    try {
        await used.stop();
        await used.remove();
        if (how === 'was deleted') await loseKey('deleted', used);
        else {
            await editSecret('new key', used);
            used.e2b.state.acceptedKey = 'provider-key';
        }
        expect(await runDueSchedule(used)).toMatchObject({ state: 'failed', errorCode, assignments: [] });
        expect(used.e2b.state.created).toBe(1);
    } finally { await used.worker.stop(); }
}, 120_000);

describe('a Run this Home ends before a computer began it', () => {
    /** The person's phone, and what this Home was told of their alert choice. */
    async function addPhone(accountId: string, settings?: unknown) {
        sendPush.mockClear();
        const token = `ExponentPushToken[${randomUUID()}]`;
        await db.accountPushToken.create({ data: { accountId, token, clientServerUrl: 'https://home.example.test' } });
        if (settings) await db.account.update({ where: { id: accountId }, data: { remoteAlertPolicy: { settingsVersion: 1, policy: deriveAccountRemoteAlertPolicyV1(settings) } } });
        return token;
    }
    const pushes = () => sendPush.mock.calls.flatMap(([batch]) => batch as Array<Record<string, unknown>>);

    it.each(['plain', 'e2ee'] as const)('tells every device of its own %s Account once, without sound, when no alert choice is known', async mode => {
        const used = await createUsedComputer();
        try {
            const other = await db.account.create({ data: { encryptionMode: 'plain' } });
            await addPhone(other.id);
            const token = await addPhone(used.account.id);
            const runId = await used.admitWaitingRun();
            await editSecret('withdrawn consent', used);
            if (mode === 'e2ee') await db.account.update({ where: { id: used.account.id }, data: { encryptionMode: mode, ...createSignedAccountContentBinding() } });
            await used.hearNothing();
            await used.look();
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ state: 'failed' });
            await vi.waitFor(() => expect(sendPush).toHaveBeenCalled());
            expect(pushes()).toEqual([expect.objectContaining({ to: token, title: 'Workflow failed', body: 'Open it to see what went wrong.', priority: 'normal',
                data: { topic: 'workflow_run_update', runId, updateKind: 'failed', accountId: used.account.id, serverUrl: 'https://home.example.test' } })]);
            expect(pushes()[0]).not.toHaveProperty('sound');
        } finally { await used.worker.stop(); }
    }, 120_000);

    it('follows the alert choice this Home was told', async () => {
        const used = await createUsedComputer();
        try {
            await used.stop();
            await used.turnCloudRunsOff();
            await addPhone(used.account.id, { attentionDeliveryPolicyV1: { channels: { expo_push: { enabled: false } } } });
            expect(await runDueSchedule(used)).toMatchObject({ state: 'failed' });
            // The Home reads the choice after the Run ended, and then hands the push service nobody to tell.
            await vi.waitFor(() => expect(sendPush.mock.calls).toEqual([[[]]]));
            await db.account.update({ where: { id: used.account.id }, data: { remoteAlertPolicy: { settingsVersion: 2,
                policy: deriveAccountRemoteAlertPolicyV1({ sessionRemoteAlertsEnabled: true }) } } });
            const run = await runDueSchedule(used);
            await vi.waitFor(() => expect(sendPush).toHaveBeenCalledTimes(2));
            // Nothing for the first one, a sound for the second.
            expect(pushes()).toEqual([expect.objectContaining({ priority: 'high', sound: expect.anything(), data: expect.objectContaining({ runId: run.id }) })]);
        } finally { await used.worker.stop(); }
    }, 120_000);

    it('says nothing about a Run the person stopped, and tells them about one they follow', async () => {
        const used = await createUsedComputer();
        try {
            await used.stop();
            await used.turnCloudRunsOff();
            await addPhone(used.account.id);
            const stopped = await used.admitRun();
            await cancelAutomationRun({ accountId: used.account.id, runId: stopped });
            await used.look();
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: stopped } })).toMatchObject({ state: 'cancelled' });
            const followed = await used.admitRun();
            await db.accountSessionFollow.create({ data: { accountId: used.account.id, sourceKey: `workflow_run:${followed}`, sourceWorkflowRunId: followed } });
            await used.look();
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: followed } })).toMatchObject({ state: 'failed' });
            await vi.waitFor(() => expect(sendPush).toHaveBeenCalled());
            // The follow report comes from a computer, and this person has none that is on.
            expect(pushes().map(push => push.data)).toEqual([expect.objectContaining({ runId: followed })]);
        } finally { await used.worker.stop(); }
    }, 120_000);
});

describe.each([
    ['its owner no longer allows the Home to use it', 'automation_resource_consent_required'],
    ['it is no longer shared with the person', 'credential_unavailable'],
] as const)('refuses an edited Saved Secret when %s', (_, errorCode) => {
    it.each(['a new Run', 'a Run that waits for a silent computer'] as const)('and tells %s', async kind => {
        const used = await createUsedComputer();
        try {
            const waiting = kind === 'a new Run' ? null : await used.admitWaitingRun();
            if (!waiting) await used.stop();
            await editSecret(errorCode === 'credential_unavailable' ? 'new key' : 'withdrawn consent', used);
            if (errorCode === 'credential_unavailable') {
                const other = await db.account.create({ data: { encryptionMode: 'plain' } });
                await db.savedSecretResource.updateMany({ where: { ownerAccountId: used.account.id }, data: { ownerAccountId: other.id } });
            }
            const before = used.e2b.calls.length;
            const runId = waiting ?? await used.admitRun();
            await (waiting ? used.hearNothing() : used.look());
            expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ state: 'failed', errorCode });
            expect(used.e2b.calls.slice(before)).toEqual([]);
            expect(await used.read()).toMatchObject({ allocation: 'bound', archivedAt: null });
        } finally { await used.worker.stop(); }
    }, 120_000);
});

it.each(['Saved Secret', 'connected account'] as const)('does not record a deletion that the key now in the %s cannot confirm', async kind => {
    const used = await createUsedComputer(kind === 'connected account');
    const control = (input: Parameters<typeof admitManagedControl>[0]['input']) =>
        admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input });
    try {
        if (kind === 'Saved Secret') await editSecret('new key', used);
        else await connectKey(used.account.id, 'next-key', used.credentialRevision);
        used.e2b.state.seesNothing = true;
        await control({ action: 'machines.managed.delete', requestId: randomUUID(), input: { homeId, managedId: used.managedId,
            intent: 'delete', when: 'now', expectedRevision: (await used.read()).intentRevision, reviewedDependencies: true } });
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'bound', desired: 'delete', archivedAt: null,
            cleanup: { disposition: 'unavailable', reason: 'resource_absent_under_current_key' } });
        expect(used.e2b.calls.filter(call => call.startsWith('DELETE'))).toEqual([]);
        if (kind === 'Saved Secret') {
            // With a key of the right team it goes.
            used.e2b.state.seesNothing = false;
            vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 });
            try { await used.look(); } finally { vi.useRealTimers(); }
            expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent', cleanup: null });
            expect(used.e2b.sandboxes.size).toBe(0);
        } else {
            // The person looked at the provider and takes it off the list.
            await control({ action: 'machines.managed.retire', requestId: randomUUID(), input: { homeId, managedId: used.managedId,
                expectedIntentRevision: (await used.read()).intentRevision, manualResponsibility: true } });
            expect((await used.read()).archivedAt).not.toBeNull();
        }
    } finally { await used.worker.stop(); }
}, 120_000);

it('gives a Run another computer when a lost one was made after its Saved Secret was edited', async () => {
    const used = await createUsedComputer();
    try {
        await used.setPower('suspend');
        await editSecret('new name', used);
        await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: { action: 'machines.managed.delete', requestId: randomUUID(),
            input: { homeId, managedId: used.managedId, intent: 'delete', when: 'now', expectedRevision: (await used.read()).intentRevision, reviewedDependencies: true } } });
        await used.look();
        const machineOf = async (runId: string) => (await db.automationRunAssignment.findFirstOrThrow({ where: { runId } })).machineId;
        const first = await used.admitRun();
        await used.look();
        const lost = await machineOf(first);
        await db.automationRun.update({ where: { id: first }, data: { state: 'succeeded', workflowCustodyState: 'settled', finishedAt: new Date() } });
        const made = await db.managedMachine.findFirstOrThrow({ where: { enrolledMachineId: lost } });
        await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: { action: 'machines.managed.power.set', requestId: randomUUID(),
            input: { homeId, managedId: made.id, intent: 'suspend', when: 'now', expectedRevision: made.intentRevision } } });
        await used.look();
        await db.machine.update({ where: { id: lost }, data: { active: false } });
        used.e2b.sandboxes.clear();
        const next = await used.admitRun();
        await used.look();
        await used.look();
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: next } })).toMatchObject({ errorCode: null });
        expect(await machineOf(next)).not.toBe(lost);
        expect(await db.managedMachine.findFirstOrThrow({ where: { enrolledMachineId: lost } })).toMatchObject({ allocation: 'confirmed-absent' });
    } finally { await used.worker.stop(); }
}, 120_000);

it('does not take a computer for deleted when an edited Saved Secret no longer finds it', async () => {
    const used = await createUsedComputer();
    try {
        await used.stop();
        await editSecret('new key', used);
        used.e2b.sandboxes.clear();
        const runId = await used.admitRun();
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'bound', archivedAt: null });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject({ state: 'failed', errorCode: 'resource_absent_under_current_key' });
        expect(used.e2b.state.created).toBe(1);
    } finally { await used.worker.stop(); }
}, 120_000);

it.each(['start', 'stop', 'silence', 'message', 'renewal'] as const)('records a computer the provider no longer has as deleted at the next %s, and asks no more', async occasion => {
    const used = await createUsedComputer();
    try {
        if (occasion === 'start' || occasion === 'message') await used.stop();
        used.e2b.sandboxes.clear();
        let sessionId: string | undefined;
        if (occasion === 'start') await used.setPower('resume');
        else if (occasion === 'stop') await used.setPower('suspend');
        else if (occasion === 'silence') await used.hearNothing();
        else if (occasion === 'message') sessionId = await used.sendMessage();
        else {
            // A Home that has just started renews every computer that is on.
            await used.worker.stop();
            const restarted = startHostedPresetWorker({ redisEnabled: false, fetch: used.e2b.request, onError: used.onError });
            try { await restarted.settled(); } finally { await restarted.stop(); }
        }
        expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent', desired: 'delete' });
        expect(await db.machine.findUniqueOrThrow({ where: { id: used.machineId } })).toMatchObject({ active: false });
        // The message says that its computer did not start.
        if (sessionId) expect(await db.session.findUniqueOrThrow({ where: { id: sessionId } })).toMatchObject({ pendingActivationStatus: 'failed' });
        const asked = used.e2b.calls.length;
        if (occasion !== 'renewal') await used.look();
        expect(used.e2b.calls).toHaveLength(asked);
        expect(used.e2b.state.created).toBe(1);
    } finally { await used.worker.stop(); }
}, 120_000);

it.each(['idle', 'busy'] as const)('puts an unused computer to sleep on time although its renewal lost the connection in between, and leaves one at work on: %s', async kind => {
    const used = await createUsedComputer();
    try {
        await used.worker.stop();
        const { installationId } = await db.machine.findUniqueOrThrow({ where: { id: used.machineId } });
        const socket = createAuthenticatedFakeSocket({ data: { clientType: 'machine-scoped', machineId: used.machineId, verifiedMachineInstallationId: installationId } });
        qualifyCurrentAccountStoredContentSocket(socket);
        // The preset puts it to sleep after a minute without work; 55 seconds of it are over.
        const since = Date.now() - 55_000;
        const managedActivity = kind === 'idle' ? { kind, since } : { kind };
        const connect = () => observeMachineAliveFromSocket({ userId: used.account.id, socket: socket as unknown as Socket,
            machineId: used.machineId, timestamp: Date.now(), continuingBeat: false, managedActivity });
        await connect();
        await db.managedMachine.update({ where: { id: used.managedId }, data: { observation: { ...(await used.read()).observation as object, observedAt: Date.now() - 60 * 60_000 } } });

        used.e2b.state.planEndsAt = Date.now() + 60_000;
        let reconnectedAt = 0;
        used.e2b.state.onConnected = async () => {
            // Its daemon connects again and says the same as before.
            await connect();
            reconnectedAt = Date.now();
        };
        const restarted = startHostedPresetWorker({ serverRole: 'all', redisEnabled: false, fetch: used.e2b.request, onError: used.onError });
        try {
            await vi.waitFor(() => expect(reconnectedAt).toBeGreaterThan(0), { timeout: 4_000 });
            await restarted.settled();
            const states = () => [...used.e2b.sandboxes.values()].map(sandbox => sandbox.state);
            expect(states()).toEqual(['running']);
            expect(await db.machine.findUniqueOrThrow({ where: { id: used.machineId } })).toMatchObject({ active: true, managedActivityKind: kind });
            if (kind === 'busy') {
                await new Promise(resolve => setTimeout(resolve, since + 63_000 - Date.now()));
                expect(await used.read()).toMatchObject({ desired: 'start' });
                expect(states()).toEqual(['running']);
            } else {
                await vi.waitFor(async () => {
                    expect(await used.read()).toMatchObject({ desired: 'stop', observation: { power: 'stopped' } });
                    expect(states()).toEqual(['paused']);
                }, { timeout: 20_000, interval: 50 });
                expect(Date.now() - since).toBeGreaterThanOrEqual(60_000);
                expect(Date.now() - since).toBeLessThan(65_000);
            }
            expect(used.onError.mock.calls).toEqual([]);
        } finally { await restarted.stop(); }
    } finally { await used.worker.stop(); }
}, 120_000);

it.each([401, 500, 'unreachable'] as const)('keeps a computer when the provider answers %s', async failure => {
    const used = await createUsedComputer();
    try {
        await used.stop();
        used.e2b.state.failure = failure;
        const runId = await used.admitRun();
        await used.look();
        await db.automationRun.update({ where: { id: runId }, data: { state: 'cancelled', workflowCustodyState: 'settled', finishedAt: new Date() } });
        await used.look();
        await used.setPower('resume');
        await used.look();
        expect(await used.read()).toMatchObject({ allocation: 'bound', archivedAt: null });
        expect((await used.read()).desired).not.toBe('delete');
        expect(used.e2b.state.created).toBe(1);

        used.e2b.state.failure = undefined;
        await used.look();
        await used.setPower('resume');
        expect(await used.read()).toMatchObject({ allocation: 'bound', desired: 'start', observation: { power: 'running' } });
        expect([...used.e2b.sandboxes.values()]).toMatchObject([{ state: 'running' }]);
    } finally { await used.worker.stop(); }
}, 120_000);

it('wakes a computer whose owner suspends and resumes it while its Run is at work there', async () => {
    const used = await createUsedComputer();
    const connects = () => used.e2b.calls.filter(call => call.includes('/connect')).length;
    try {
        await used.stop();
        // Their earlier Start is the last thing the person asked for when the Run takes the computer.
        await used.setPower('resume');
        await used.stop();
        const before = connects();
        const runId = await used.admitRun();
        await used.look();
        // The Run alone starts it, once.
        expect(connects() - before).toBe(1);
        expect(await db.automationRunAssignment.count({ where: { runId, machineId: used.machineId } })).toBe(1);
        const leaseExpiresAt = new Date(Date.now() + 60_000);
        await db.automationRun.update({ where: { id: runId }, data: { state: 'running', claimedByMachineId: used.machineId, attempt: 1, leaseExpiresAt } });

        await used.stop();
        // The Run stays with this computer.
        const suspended = { state: 'running', claimedByMachineId: used.machineId, errorCode: null };
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject(suspended);
        await used.setPower('resume');
        await used.look();
        expect([...used.e2b.sandboxes.values()].map(sandbox => sandbox.state)).toEqual(['running']);
        expect(await used.read()).toMatchObject({ desired: 'start', observation: { power: 'running' } });
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: runId } })).toMatchObject(suspended);
        expect(used.onError.mock.calls).toEqual([]);
    } finally { await used.worker.stop(); }
}, 120_000);

it('lets a computer sleep until the schedule that names it is due, and wakes it then', async () => {
    const used = await createUsedComputer();
    try {
        const workflow = createAutomationWorkflowRecipeFixture({ templateVersion: 1, directory: '/repo', prompt: 'Scheduled work' });
        const everyMs = 24 * 60 * 60_000;
        const { id: automationId } = await createAutomation({ accountId: used.account.id, input: { automationId: randomUUID(), name: 'Daily', enabled: true,
            executionRecipe: workflow, assignments: [{ machineId: used.machineId }],
            triggers: [{ triggerId: AutomationTriggerIdSchema.parse(randomUUID()), trigger: { kind: 'schedule', enabled: true,
                schedule: { kind: 'interval', scheduleExpr: null, everyMs, timezone: null } } }] } });
        const keepsInUse = async (machineId: string) => (await listDaemonAssignments({ accountId: used.account.id, machineId, automationId,
            includeAssignmentResidency: true })).map(assignment => assignment.keepsMachineInUse);
        expect.soft(await keepsInUse(used.machineId)).toEqual([false]);

        await used.stop();
        const { nextRunAt } = await db.automationTrigger.findFirstOrThrow({ where: { automationId } });
        await runAutomationScheduleWorkerPass({ now: new Date(nextRunAt!.getTime() - 1) });
        await used.look();
        expect([...used.e2b.sandboxes.values()].map(sandbox => sandbox.state)).toEqual(['paused']);
        await runAutomationScheduleWorkerPass({ now: nextRunAt! });
        await used.worker.settled();
        expect([...used.e2b.sandboxes.values()].map(sandbox => sandbox.state)).toEqual(['running']);
        expect(await db.automationRun.findFirstOrThrow({ where: { automationId }, include: { assignments: true } }))
            .toMatchObject({ state: 'queued', errorCode: null, assignments: [{ machineId: used.machineId }] });

        // Nobody would wake it for the schedule, so it stays on.
        await db.managedMachine.update({ where: { id: used.managedId }, data: { wakeOnAcceptedMessage: false } });
        expect(await keepsInUse(used.machineId)).toEqual([true]);
        expect(used.onError.mock.calls).toEqual([]);
    } finally { await used.worker.stop(); }
}, 120_000);

it('wakes a sleeping computer when the usage limit one of its Sessions waits for resets', async () => {
    const used = await createUsedComputer();
    const states = () => [...used.e2b.sandboxes.values()].map(sandbox => sandbox.state);
    const connects = () => used.e2b.calls.filter(call => call.includes('/connect')).length;
    let restarted: ReturnType<typeof startHostedPresetWorker> | undefined;
    try {
        await used.worker.stop();
        const session = await db.session.create({ data: { accountId: used.account.id, tag: randomUUID(), metadata: '{}', encryptionMode: 'plain', active: false } });
        const { installationId } = await db.machine.findUniqueOrThrow({ where: { id: used.machineId } });
        await db.session.update({ where: { id: session.id }, data: {
            runtimeMachineTarget: { homeId, accountId: used.account.id, sessionId: session.id, machineId: used.machineId, installationId } } });
        expect(await inTx(tx => createSessionMachineAccessKeyInTx(tx, { accountId: used.account.id, sessionId: session.id, machineId: used.machineId, data: 'fixture-session-key' })))
            .toMatchObject({ ok: true });
        const waitUntil = (dueAtMs: number) => inTx(tx => publishSessionUsageLimitWaitInTx(tx, { sessionId: session.id, accountId: used.account.id,
            archived: false, intentRevision: 1, wait: { status: 'armed', dueAtMs } }));
        restarted = startHostedPresetWorker({ serverRole: 'all', redisEnabled: false, fetch: used.e2b.request, onError: used.onError });
        await restarted.settled();
        const dueAtMs = Date.now() + 5_000;
        await waitUntil(dueAtMs);
        await admitManagedControl({ actorAccountId: used.account.id, custodianAccountId: used.account.id, input: { action: 'machines.managed.power.set',
            requestId: randomUUID(), input: { homeId, managedId: used.managedId, intent: 'suspend', when: 'now', expectedRevision: (await used.read()).intentRevision } } });
        await restarted.settled();
        await db.machine.update({ where: { id: used.machineId }, data: { active: false } });
        expect(Date.now()).toBeLessThan(dueAtMs);
        expect(states()).toEqual(['paused']);
        const before = connects();
        await vi.waitFor(() => expect(states()).toEqual(['running']), { timeout: 15_000, interval: 50 });
        expect(Date.now()).toBeGreaterThanOrEqual(dueAtMs);
        await restarted.settled();
        expect(connects() - before).toBe(1);

        // It had its chance: a wait the computer left as it was doesn't start it again after the next sleep.
        await db.managedMachine.update({ where: { id: used.managedId }, data: { desired: 'stop', desiredWhen: 'now' } });
        await db.machine.update({ where: { id: used.machineId }, data: { active: false } });
        restarted.wake();
        await restarted.settled();
        restarted.wake();
        await restarted.settled();
        expect(states()).toEqual(['paused']);

        // One that can't be started is tried once.
        expect(used.onError.mock.calls).toEqual([]);
        await waitUntil(Date.now() + 50);
        restarted.wake();
        used.e2b.state.failure = 'unreachable';
        await vi.waitFor(() => expect(used.onError).toHaveBeenCalled(), { timeout: 10_000, interval: 20 });
        await restarted.settled();
        used.e2b.state.failure = undefined;
        restarted.wake();
        await restarted.settled();
        restarted.wake();
        await restarted.settled();
        expect(states()).toEqual(['paused']);
    } finally { await restarted?.stop(); await used.worker.stop(); }
}, 120_000);

describe('a computer that is on while its Happier has crashed', () => {
    /** How often the Home asked Happier in the computer to start; the start that made the computer counts as the first. */
    const asked = (used: Awaited<ReturnType<typeof createUsedComputer>>) => [...used.e2b.sandboxes.values()][0]!.guest.commands
        .filter(command => command.includes('daemon'));
    const connects = (used: Awaited<ReturnType<typeof createUsedComputer>>) => used.e2b.calls.filter(call => call.includes('/connect')).length;
    /** A Run at work there, whose computer has stopped renewing it. */
    async function crashDuringRun(used: Awaited<ReturnType<typeof createUsedComputer>>) {
        await used.stop();
        const runId = await used.admitRun();
        await used.look();
        await db.automationRun.update({ where: { id: runId }, data: { state: 'running', claimedByMachineId: used.machineId, attempt: 1,
            leaseExpiresAt: new Date(Date.now() - 60 * 60_000) } });
        used.e2b.state.crashed = 'starts again';
        return runId;
    }
    /** The computer has been on for an hour and said nothing since. */
    const passTime = async (used: Awaited<ReturnType<typeof createUsedComputer>>) => {
        const { lastActiveAt } = await db.machine.findUniqueOrThrow({ where: { id: used.machineId } });
        if (lastActiveAt.getTime() > Date.now() - 60 * 60_000) await db.machine.update({ where: { id: used.machineId }, data: { active: false, lastActiveAt: new Date(Date.now() - 2 * 60 * 60_000) } });
        await db.managedMachine.update({ where: { id: used.managedId }, data: { observation: { ...(await used.read()).observation as object, observedAt: Date.now() - 60 * 60_000 } } });
    };
    const readRun = (id: string) => db.automationRun.findUniqueOrThrow({ where: { id }, include: { assignments: true } });

    it('starts Happier again without touching the Run it was working on, and the next Run follows', async () => {
        const used = await createUsedComputer();
        try {
            const first = await crashDuringRun(used);
            const [before, connected] = [asked(used).length, connects(used)];
            const second = await used.admitRun();
            await passTime(used);
            await used.look();
            await used.look();
            expect(asked(used).slice(before)).toEqual(['daemon']);
            // It never went off, and the Run stays with the computer, which takes it up again itself.
            expect(connects(used)).toBe(connected);
            expect(used.e2b.calls.filter(call => call.endsWith('/pause'))).toHaveLength(1);
            expect(await readRun(first)).toMatchObject({ state: 'running', claimedByMachineId: used.machineId, attempt: 1, errorCode: null });
            expect(await readRun(second)).toMatchObject({ state: 'queued', assignments: [] });

            await db.automationRun.update({ where: { id: first }, data: { state: 'succeeded', workflowCustodyState: 'settled', finishedAt: new Date() } });
            await db.machine.update({ where: { id: used.machineId }, data: { managedActivityKind: 'idle', managedActivityIdleSince: new Date() } });
            await used.look();
            expect(await readRun(second)).toMatchObject({ errorCode: null, assignments: [{ machineId: used.machineId }] });
            expect(used.e2b.state.created).toBe(1);
            // The next Run only waited for its turn.
            expect(used.onError.mock.calls.filter(([error]) => (error as { code?: string }).code !== 'preset_limit_reached')).toEqual([]);
        } finally { await used.worker.stop(); }
    }, 120_000);

    it.each(['schedule', 'person'] as const)('wakes it for a %s with one power-on, gives Happier time to report, and then starts it', async who => {
        const used = await createUsedComputer();
        try {
            await used.stop();
            used.e2b.state.crashed = 'starts again';
            const [before, connected] = [asked(used).length, connects(used)];
            const runId = who === 'schedule' ? await used.admitRun() : null;
            if (runId) await used.look(); else await used.setPower('resume');
            await used.look();
            // A frozen Happier goes on by itself within seconds; nobody asks it anything meanwhile.
            expect(asked(used)).toHaveLength(before);
            await passTime(used);
            await used.look();
            expect(asked(used).slice(before)).toEqual(['daemon']);
            expect(connects(used) - connected).toBe(1);
            expect(await db.machine.findUniqueOrThrow({ where: { id: used.machineId } })).toMatchObject({ active: true });
            if (runId) expect(await readRun(runId)).toMatchObject({ state: 'queued', errorCode: null, assignments: [{ machineId: used.machineId }] });
            expect(used.onError.mock.calls).toEqual([]);
        } finally { await used.worker.stop(); }
    }, 120_000);

    it('starts Happier again when its owner presses Restart, once for each press', async () => {
        const used = await createUsedComputer();
        try {
            await used.setKeep();
            used.e2b.state.crashed = 'never answers';
            await passTime(used);
            await used.look();
            await used.look();
            const before = asked(used).length;
            used.e2b.state.crashed = 'starts again';
            await used.look();
            expect(asked(used)).toHaveLength(before);
            await passTime(used);
            await used.look();
            expect(asked(used)).toHaveLength(before);
            // What Restart in the App sends for a computer the Home runs.
            await used.setPower('start');
            await used.look();
            expect(asked(used).slice(before)).toEqual(['daemon']);
            expect(used.e2b.calls.filter(call => call.endsWith('/pause') || call.endsWith('/connect'))).toEqual([]);
            expect(await db.machine.findUniqueOrThrow({ where: { id: used.machineId } })).toMatchObject({ active: true });
        } finally { await used.worker.stop(); }
    }, 120_000);

    it('records a computer that is kept until deleted as deleted when it is gone, and the next Run gets another', async () => {
        const used = await createUsedComputer();
        try {
            await used.setKeep();
            used.e2b.sandboxes.clear();
            await passTime(used);
            await used.look();
            expect(await used.read()).toMatchObject({ allocation: 'confirmed-absent', desired: 'delete' });
            const runId = await used.admitRun();
            await used.look();
            const next = await db.managedMachine.findFirstOrThrow({ where: { presetId: used.presetId, allocation: 'bound' } });
            expect(await readRun(runId)).toMatchObject({ errorCode: null, assignments: [{ machineId: next.enrolledMachineId }] });
        } finally { await used.worker.stop(); }
    }, 120_000);

    it.each([401, 500, 'unreachable'] as const)('keeps a silent computer when the provider answers %s', async failure => {
        const used = await createUsedComputer();
        try {
            await used.setKeep();
            used.e2b.state.failure = failure;
            await passTime(used);
            await used.look();
            expect(await used.read()).toMatchObject({ allocation: 'bound', desired: 'start' });
        } finally { await used.worker.stop(); }
    }, 120_000);

    it('says that Happier did not answer when it stays silent, and turns the computer off', async () => {
        const used = await createUsedComputer();
        try {
            await used.stop();
            used.e2b.state.crashed = 'never answers';
            const runId = await used.admitRun();
            await used.look();
            await passTime(used);
            await used.look();
            expect(await readRun(runId)).toMatchObject({ state: 'queued', errorCode: null });
            await passTime(used);
            await used.look();
            expect(await readRun(runId)).toMatchObject({ state: 'failed', errorCode: 'daemon_not_running' });
            expect(await used.read()).toMatchObject({ desired: 'stop', observation: { power: 'stopped' } });
        } finally { await used.worker.stop(); }
    }, 120_000);

    describe('when the person stopped the Run it was working on', () => {
        /** Its lease is still running, as it is seconds after a crash, and one of its steps is under way. */
        async function leaveStepRunning(used: Awaited<ReturnType<typeof createUsedComputer>>, runId: string) {
            const root = await db.workflowRunInvocation.create({ data: { runId, sequence: 1n, memberOrdinal: 0n, lifecycle: 'running', contentEnvelope: '{}' } });
            const checkpointEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowCheckpointStoredEnvelopeV1({ mode: 'plain',
                binding: { v: 1, purpose: 'checkpoint', accountId: used.account.id, runId },
                checkpoint: { kind: 'happier.workflow-checkpoint.v1', rootRecordId: root.id, nextSequence: '2', frontier: { nextBlockOrdinal: 2, paused: false } } }));
            await db.automationRun.update({ where: { id: runId }, data: { workflowCustodyState: 'pending', leaseExpiresAt: new Date(Date.now() + 30_000),
                workflowCheckpointEnvelope: checkpointEnvelope } });
            return {
                stopRun: async () => { await cancelWorkflowRun({ accountId: used.account.id, runId, expectedRevision: 0 }); },
                /** What its computer reports once it is back and has ended the step. */
                settle: async () => {
                    const { revision } = await db.automationRun.findUniqueOrThrow({ where: { id: runId } });
                    const accountCurrentness = deriveAutomationAccountCurrentnessWitness(await db.account.findUniqueOrThrow({
                        where: { id: used.account.id }, select: automationAccountCurrentnessSelect }))!;
                    await db.workflowRunInvocation.update({ where: { id: root.id }, data: { lifecycle: 'cancelled' } });
                    await transitionWorkflowRun({ accountId: used.account.id, runId, machineId: used.machineId, parentAttempt: 1, expectedRevision: revision,
                        accountCurrentness, state: 'cancelled', checkpointEnvelope, custodyState: 'settled' });
                },
            };
        }
        const hearNoMore = async (used: Awaited<ReturnType<typeof createUsedComputer>>) => {
            await db.machine.update({ where: { id: used.machineId }, data: { active: false } });
            await settleStoppedWorkflowRunsOnMachineOffline(used.machineId);
        };
        const waiting = async (used: Awaited<ReturnType<typeof createUsedComputer>>) => (await inTx(tx => readAutomationRunClaimExclusionsInTx(tx, { accountId: used.account.id }))).waitingRunIds;

        it.each(['after', 'before'] as const)('%s the Home noticed the crash, the next Run wakes the suspended computer and begins when the old one is settled there', async when => {
            const used = await createUsedComputer();
            try {
                const first = await crashDuringRun(used);
                const { stopRun, settle } = await leaveStepRunning(used, first);
                if (when === 'after') { await hearNoMore(used); await stopRun(); } else { await stopRun(); await hearNoMore(used); }
                expect(await readRun(first)).toMatchObject({ state: 'cancelled', errorCode: null, workflowCustodyState: 'pending' });
                await used.stop();
                const connected = connects(used);
                const second = await used.admitRun();
                await used.look();
                await passTime(used);
                await used.look();
                expect(connects(used) - connected).toBe(1);
                expect(used.e2b.state.created).toBe(1);
                // The App reads this code as "Waits for a free place".
                expect(await readRun(second)).toMatchObject({ state: 'queued', errorCode: 'preset_limit_reached', assignments: [{ machineId: used.machineId }] });
                // What the old Run left in the folder may still be at work until that computer has ended it.
                expect(await waiting(used)).toEqual([second]);
                const told = vi.spyOn(eventRouter, 'emitUpdate');
                await settle();
                expect(await waiting(used)).toEqual([]);
                // Its computer hears now that it may begin.
                expect(told.mock.calls.map(([{ payload }]) => payload.body)).toContainEqual(expect.objectContaining({
                    t: 'automation-run-updated', runId: second, state: 'queued', targetMachineId: used.machineId }));
                told.mockRestore();
            } finally { await used.worker.stop(); }
        }, 120_000);

        it('a Run started by hand on that computer waits for the same end', async () => {
            const used = await createUsedComputer();
            try {
                const first = await crashDuringRun(used);
                const { stopRun, settle } = await leaveStepRunning(used, first);
                await hearNoMore(used);
                await stopRun();
                // The press starts the computer, which reports before the Run is made there.
                await used.stop();
                await used.setPower('resume');
                await db.machine.update({ where: { id: used.machineId }, data: { active: true, lastActiveAt: new Date() } });
                const runId = randomUUID();
                const accountCurrentness = deriveAutomationAccountCurrentnessWitness(await db.account.findUniqueOrThrow({
                    where: { id: used.account.id }, select: automationAccountCurrentnessSelect }))!;
                const acceptedSnapshot = await materializeWorkflowAcceptedSnapshotFixture({
                    definition: { version: 1, inputs: [], defaults: {}, blocks: [{ kind: 'wait', id: 'review',
                        document: { text: 'Review', references: [], attachments: [] }, result: { kind: 'text' } }] },
                    context: { source: { kind: 'inline' }, inputs: {}, machineId: used.machineId, executionTarget: { kind: 'session' },
                        workspaceTarget: { project: { machineId: used.machineId, directory: '/repo', checkoutRootPath: '/repo' } },
                        origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' } } } });
                const { run } = await admitWorkflowRun({ accountId: used.account.id, machineId: used.machineId, runId, accountCurrentness, origin: { kind: 'direct' },
                    acceptedEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
                        binding: { v: 1, purpose: 'accepted_snapshot', accountId: used.account.id, runId }, acceptedSnapshot })) });
                expect(run).toMatchObject({ state: 'queued', errorCode: 'preset_limit_reached' });
                expect(await waiting(used)).toEqual([runId]);
                const told = vi.spyOn(eventRouter, 'emitUpdate');
                await settle();
                expect(await waiting(used)).toEqual([]);
                expect(told.mock.calls.map(([{ payload }]) => payload.body)).toContainEqual(expect.objectContaining({
                    t: 'automation-run-updated', runId, state: 'queued', targetMachineId: used.machineId }));
                told.mockRestore();
            } finally { await used.worker.stop(); }
        }, 120_000);

        it("on a person's own computer the Stop waits for that computer", async () => {
            const used = await createUsedComputer();
            try {
                const first = await crashDuringRun(used);
                const { stopRun } = await leaveStepRunning(used, first);
                await db.automationRun.update({ where: { id: first }, data: { managedCreationId: null } });
                await db.machine.update({ where: { id: used.machineId }, data: { active: false } });
                await stopRun();
                await settleStoppedWorkflowRunsOnMachineOffline(used.machineId);
                expect(await readRun(first)).toMatchObject({ state: 'running', workflowCustodyState: 'pending' });
                expect(await db.workflowRunInvocation.findFirstOrThrow({ where: { runId: first, parentRecordId: null } })).toMatchObject({ lifecycle: 'cancel_requested' });
            } finally { await used.worker.stop(); }
        }, 120_000);

        it('a computer that never answers again holds no place', async () => {
            const used = await createUsedComputer();
            try {
                const first = await crashDuringRun(used);
                const { stopRun } = await leaveStepRunning(used, first);
                await hearNoMore(used);
                await stopRun();
                await used.setKeep();
                used.e2b.sandboxes.clear();
                await passTime(used);
                await used.look();
                const second = await used.admitRun();
                await used.look();
                const next = await db.managedMachine.findFirstOrThrow({ where: { presetId: used.presetId, allocation: 'bound' } });
                expect(await readRun(second)).toMatchObject({ errorCode: null, assignments: [{ machineId: next.enrolledMachineId }] });
            } finally { await used.worker.stop(); }
        }, 120_000);
    });

    it('leaves a computer its owner put to sleep alone while a Run there waits for an answer', async () => {
        const used = await createUsedComputer();
        try {
            const runId = await crashDuringRun(used);
            await used.stop();
            const [before, connected] = [asked(used).length, connects(used)];
            await db.machine.update({ where: { id: used.machineId }, data: { lastActiveAt: new Date(Date.now() - 2 * 60 * 60_000) } });
            await used.look();
            await used.look();
            expect(asked(used)).toHaveLength(before);
            expect(connects(used)).toBe(connected);
            expect([...used.e2b.sandboxes.values()].map(sandbox => sandbox.state)).toEqual(['paused']);
            expect(await readRun(runId)).toMatchObject({ state: 'running', claimedByMachineId: used.machineId, errorCode: null });
        } finally { await used.worker.stop(); }
    }, 120_000);
});
