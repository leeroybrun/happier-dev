import { installationXWingFixture, installationXWingPublicKeyFixture } from '../../../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { Server } from 'socket.io';
import tweetnacl from 'tweetnacl';
import { decodeBase64 } from 'privacy-kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { MACHINE_ACCESS_CLASS_HTTP_HEADER_V1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { MACHINE_PLAIN_DATA_KEY_MARKER, encodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import { MachineReadBatchResponseV1Schema, type MachineReadBatchResponseV1 } from '@happier-dev/protocol/machines/machineReadBatchV1';
import { SessionCreationKeyV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationIdentityV1';
import { openSessionRequesterBootstrapRpcRequestV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { SOCKET_RPC_EVENTS, type SocketRpcRequestPayload } from '@happier-dev/protocol/socketRpc';
import { socketRpcCodec } from '@happier-dev/sync-client';
import { auth } from '@/app/auth/auth';
import { db } from '@/storage/db';
import { inTx } from '@/storage/inTx';
import { createLightSqliteHarness, type LightSqliteHarness } from '@/testkit/lightSqliteHarness';
import { setEligibleMachineAccessGrantInTx } from '@/testkit/machineAccessGrant.testkit';
import { createAuthenticatedTestApp } from '../../testkit/sqliteFastify';
import { registerAccountEncryptionRoutes } from '../account/registerAccountEncryptionRoutes';
import { registerAuthPingRoute } from '../auth/registerAuthPingRoute';
import { featuresRoutes } from '../features/featuresRoutes';
import { makeOtherComputerSignIn } from '@/testkit/otherComputerSignIn.testkit';
import { registerAccountSignInRoutes } from '@/app/api/routes/auth/registerAccountSignInRoutes';
import { machinesRoutes } from './machinesRoutes';
import { createActionExecutorBoundaryFixture } from '../../../../../../ui/sources/dev/testkit/fixtures/actionExecutorBoundary';
import { upsertServerProfile } from '../../../../../../ui/sources/sync/domains/server/serverProfiles';
import { executeSessionSpawnNewAction, dispatchSessionSpawnNewToMachine } from '../../../../../../ui/sources/sync/ops/actions/sessionSpawnNewAction';
import { resetScopedMachineTransportCacheForTests } from '../../../../../../ui/sources/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcPool';
import { serverScopedRpcSocketPool } from '../../../../../../ui/sources/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcSocketPool';

const stored = vi.hoisted(() => ({ token: '' }));
// Device credential persistence is the only substituted system boundary. The
// Account, grant writer, route projection, client admission and codecs stay real.
vi.mock('../../../../../../ui/sources/auth/storage/tokenStorage', async importOriginal => {
    const { createTokenStorageModuleMock } = await import('../../../../../../ui/sources/dev/testkit/mocks/tokenStorage');
    const actual = await importOriginal<typeof import('../../../../../../ui/sources/auth/storage/tokenStorage')>();
    return createTokenStorageModuleMock({ importOriginal, subscribeHomeCredentialMutations: actual.subscribeHomeCredentialMutations,
        tokenStorage: { getCredentialsForServerUrl: async () => ({ token: stored.token }) } });
});

describe('SQLite Machine access projection → UI requester Account delivery', () => {
    let harness: LightSqliteHarness;
    beforeAll(async () => {
        harness = await createLightSqliteHarness({ tempDirPrefix: 'happier-requester-custody-sqlite-', initAuth: true,
            env: { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', AUTH_REQUIRED_LOGIN_PROVIDERS: '' } });
        console.info('[requester-custody-sqlite] isolated database:', harness.dbPath);
    }, 180_000);
    afterAll(async () => {
        await harness?.close();
        if (harness) expect(existsSync(harness.baseDir)).toBe(false);
    });

    it.each(['full', 'restricted'] as const)('delivers only explicitly Full requester custody from the real %s Machine row', async accessClass => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain', name: 'Alice', firstName: 'Alice' } });
        const requester = await db.account.create({ data: { encryptionMode: 'plain', name: 'Bob', firstName: 'Bob' } });
        expect(requester.id).not.toBe(owner.id);
        const installation = tweetnacl.sign.keyPair();
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id, active: true,
            metadata: encodePlainMachineStoredContent({ host: 'alice-workstation', platform: 'linux', happyCliVersion: '0.3.0',
                homeDir: '/home/alice', happyHomeDir: '/home/alice/.happier' }),
            daemonState: encodePlainMachineStoredContent({ status: 'running' }),
            dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER), installationId: randomUUID(),
            installationPublicKey: installation.publicKey,
            installationXWingPublicKey: installationXWingPublicKeyFixture(installation.publicKey) } });
        await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId: machine.id,
            principal: { kind: 'account', accountId: requester.id }, level: 'view' }));
        // No Home offers Restricted as a choice yet; a stored Restricted share must hold all the same.
        await db.machineGrant.updateMany({ where: { machineId: machine.id, accountId: requester.id }, data: { accessClass } });
        stored.token = await auth.createToken(requester.id, undefined, { kind: 'account', authority: 'present_user', signIn: 'new' });

        const app = createAuthenticatedTestApp({ authentication: 'real' });
        registerAuthPingRoute(app);
        registerAccountEncryptionRoutes(app);
        featuresRoutes(app);
        machinesRoutes(app);
        registerAccountSignInRoutes(app);
        const projections: MachineReadBatchResponseV1[] = [];
        app.addHook('onSend', async (request, _reply, payload) => {
            if (request.url === '/v1/machines/read-batch' && typeof payload === 'string') {
                expect(request.headers[MACHINE_ACCESS_CLASS_HTTP_HEADER_V1]).toBe('1');
                projections.push(MachineReadBatchResponseV1Schema.parse(JSON.parse(payload)));
            }
            return payload;
        });
        // The receiving process is a Socket.IO boundary. Its production wire
        // decoder and requester installation seal/open remain in this journey.
        const relay = new Server(app.server, { path: '/v1/updates/' });
        const emitted: unknown[] = [];
        relay.on('connection', socket => socket.on(SOCKET_RPC_EVENTS.CALL,
            async (packet: SocketRpcRequestPayload, ack: (value: unknown) => void) => {
                const decoded = await socketRpcCodec.decodeRequestParams({ mode: 'plain' }, packet.params, packet.method);
                emitted.push(decoded.params);
                ack({ ok: true, result: await socketRpcCodec.encodeResponse({ mode: 'plain' },
                    { type: 'pending', retryWithSameCreationKey: true, outcome: 'accepted' }, decoded.callId) });
            }));
        const origin = await app.listen({ host: '127.0.0.1', port: 0 });
        const profile = await upsertServerProfile({ serverUrl: origin, name: `SQLite ${accessClass} requester custody` });
        const madeForMachine = await makeOtherComputerSignIn(app, stored.token, machine.id);
        try {
            const executor = createActionExecutor(createActionExecutorBoundaryFixture({ sessionSpawnNew: async ({ admittedInput, signal }) => {
                if (!admittedInput) throw new Error('Expected canonical admitted Session input');
                return dispatchSessionSpawnNewToMachine({ payload: admittedInput, signal, requesterBootstrap: {
                    v: 1, disposition: 'ordinary_requester', credentials: { token: madeForMachine },
                } });
            } }));
            const result = await executeSessionSpawnNewAction({ creationKey: SessionCreationKeyV1Schema.parse(randomUUID()),
                executionTarget: { serverId: profile.id, machineId: machine.id }, directory: { kind: 'managed' },
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } },
            { surface: 'ui', authority: 'present_user', serverId: profile.id, runtimeAccountId: requester.id }, executor);

            const published = projections.flatMap(body => body.results).find(row => row.machineId === machine.id);
            expect(published).toMatchObject({ status: 'found', machine: { accessClass,
                access: { custodian: { accountId: owner.id }, role: 'use', resourceMode: 'plain', accessState: 'ready' } } });
            if (!published || published.status !== 'found') throw new Error('Expected serialized Machine projection');
            expect(published.machine.access).not.toHaveProperty('effectiveAccessClass');
            if (accessClass === 'restricted') {
                expect(emitted).toEqual([]);
                expect(result).toMatchObject({ ok: false, errorCode: 'access_denied' });
            } else {
                expect(result).toEqual({ ok: true, result: { type: 'pending', retryWithSameCreationKey: true, outcome: 'accepted' } });
                expect(emitted).toHaveLength(1);
                expect(JSON.stringify(emitted)).not.toContain(madeForMachine);
                const opened = openSessionRequesterBootstrapRpcRequestV1({ request: emitted[0], machineId: machine.id,
                    installationId: machine.installationId!, installationXWing: installationXWingFixture(installation.secretKey) });
                expect(opened?.requesterBootstrap.credentials.token === madeForMachine).toBe(true);
            }
        } finally {
            await serverScopedRpcSocketPool.stopAll();
            serverScopedRpcSocketPool.resetForTests();
            resetScopedMachineTransportCacheForTests();
            await new Promise<void>(resolve => relay.close(() => resolve()));
            await app.close();
        }
    });
});
