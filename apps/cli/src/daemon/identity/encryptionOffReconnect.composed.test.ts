import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io, type Socket } from 'socket.io-client';
import tweetnacl from 'tweetnacl';
import { afterEach, expect, it, vi } from 'vitest';
import { sealAccountEncryptionOffStatementV1 } from '@happier-dev/protocol/account/encryptionOffStatementV1';
import { admitAccountWritePolicy, deriveAccountMachineKeyFromRecoverySecret } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { deriveEd25519KeyPair } from '@happier-dev/protocol/crypto/ed25519';
import { UpdateContainerSchema } from '@happier-dev/protocol/updates';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import { withTempDir } from '@/testkit/fs/tempDir';
import { createAuthenticatedTestApp } from '../../../../server/sources/app/api/testkit/sqliteFastify';
import { registerAccountEncryptionRoutes } from '../../../../server/sources/app/api/routes/account/registerAccountEncryptionRoutes';
import { registerAccountEncryptionMigrateRoutes } from '../../../../server/sources/app/api/routes/account/registerAccountEncryptionMigrateRoutes';
import { registerAccountProfileRoute } from '../../../../server/sources/app/api/routes/account/registerAccountProfileRoute';
import { featuresRoutes } from '../../../../server/sources/app/api/routes/features/featuresRoutes';
import { auth } from '../../../../server/sources/app/auth/auth';
import { createAccountSignInInTx } from '../../../../server/sources/app/auth/accountSignIns';
import { deriveAccountEncryptionMigrationKeyFingerprints } from '../../../../server/sources/app/encryption/accountEncryptionTransition';
import { getOrCreateServerIdentityId } from '../../../../server/sources/app/serverIdentity/serverIdentity';
import { db } from '../../../../server/sources/storage/db';
import { inTx } from '../../../../server/sources/storage/inTx';
import { createSignedAccountContentBinding } from '../../../../server/sources/testkit/accountEncryption';
import { createLightSqliteHarness } from '../../../../server/sources/testkit/lightSqliteHarness';

const env = createEnvKeyScope(['HAPPIER_HOME_DIR', 'HAPPIER_SERVER_URL', 'HAPPIER_API_TOKEN', 'HAPPIER_SESSION_REQUESTER_CREDENTIAL_FILE']);
const empty = { action: 'assert_empty' as const };

afterEach(() => { env.restore(); vi.restoreAllMocks(); vi.resetModules(); });

async function connect(socket: Socket): Promise<void> {
    await new Promise<void>((resolve, reject) => {
        const connected = () => { socket.off('connect_error', failed); resolve(); };
        const failed = (error: Error) => { socket.off('connect', connected); reject(error); };
        socket.once('connect', connected);
        socket.once('connect_error', failed);
        socket.connect();
    });
}

it('keeps the keys for history and signals daemon handover when the installed Account reconnects after Home converted to Plain', async () => {
    const database = await createLightSqliteHarness({
        tempDirPrefix: 'encryption-off-reconnect-', initAuth: true, initEncrypt: true,
        env: { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_ENCRYPTION__ALLOW_ACCOUNT_OPTOUT: '1' },
    });
    const app = createAuthenticatedTestApp({ authentication: 'real' });
    let closeSocket: (() => Promise<void>) | undefined;
    try {
        const { startSocket } = await import('../../../../server/sources/app/api/socket');
        closeSocket = startSocket(app);
        const homeSocket = app.machineDaemonPresence;
        if (!(homeSocket instanceof Server)) throw new Error('The Home Socket.IO server is unavailable');
        featuresRoutes(app);
        registerAccountEncryptionRoutes(app);
        registerAccountEncryptionMigrateRoutes(app);
        registerAccountProfileRoute(app);
        await app.listen({ host: '127.0.0.1', port: 0 });
        const serverUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
        const homeId = await getOrCreateServerIdentityId();
        const secret = new Uint8Array(randomBytes(32));
        const machineKey = deriveAccountMachineKeyFromRecoverySecret(secret);
        const { publicKey } = tweetnacl.box.keyPair.fromSecretKey(machineKey);
        const account = await db.account.create({ data: {
            ...createSignedAccountContentBinding(publicKey, deriveEd25519KeyPair(secret)), encryptionMode: 'e2ee',
        } });
        const { token, appToken } = await inTx(async tx => {
            const terminalSignIn = await createAccountSignInInTx(tx, { accountId: account.id, kind: 'terminal' });
            const appSignIn = await createAccountSignInInTx(tx, { accountId: account.id, kind: 'account' });
            return {
                token: await auth.createTokenInTx(tx, account.id, { session: `computer-${account.id}` },
                    { signIn: { existing: terminalSignIn }, kind: 'terminal', authority: 'account_automation' }),
                appToken: await auth.createTokenInTx(tx, account.id, undefined,
                    { signIn: { existing: appSignIn }, kind: 'account', authority: 'present_user' }),
            };
        });

        await withTempDir('encryption-off-reconnect-home-', async home => {
            env.patch({ HAPPIER_HOME_DIR: home, HAPPIER_SERVER_URL: serverUrl,
                HAPPIER_API_TOKEN: undefined, HAPPIER_SESSION_REQUESTER_CREDENTIAL_FILE: undefined });
            vi.resetModules();
            const { configuration } = await import('@/configuration');
            const persistence = await import('@/persistence');
            const connections = await import('@/api/session/sockets');
            const { ApiMachineClient } = await import('@/api/apiMachine');
            const { peekObservedAccountEncryptionCurrentness } = await import('@/api/client/accountEncryptionCurrentnessObservation');
            const serverId = configuration.activeServerId;
            await persistence.writeCredentialsLegacy({ token, secret });
            await persistence.saveHttpHomeIdentityId({ serverId, serverUrl, homeServerIdentityId: homeId });
            const started = (await persistence.readStoredCredentialsForServerId(serverId))!;
            const custody = async () => persistence.readAccountE2eeCustody((await persistence.readStoredCredentialsForServerId(serverId))!);
            const homeConnection = connections.createUserScopedSocketConnection;
            const installedSockets: Socket[] = [];
            vi.spyOn(connections, 'createUserScopedSocketConnection').mockImplementation(options => {
                const connection = homeConnection(options);
                installedSockets.push(connection.socket);
                return connection;
            });
            const handover = vi.fn();
            const machine = { id: 'reconnecting-computer', encryptionMode: 'e2ee' as const, metadataVersion: 0, daemonState: null, daemonStateVersion: 0,
                metadata: { host: 'fixture', platform: 'linux', happyCliVersion: '0.3.0', homeDir: home, happyHomeDir: home, happyLibDir: home },
                encryptionKey: machineKey, encryptionVariant: 'dataKey' as const };
            const daemon = new ApiMachineClient(token, machine, undefined, { installedCredentials: started, onAccountKeyReceived: handover });
            const appSocket = io(serverUrl, { path: '/v1/updates', transports: ['websocket'], autoConnect: false, reconnection: false,
                auth: { token: appToken, clientType: 'user-scoped' } });
            try {
                await expect(daemon.resolveAuthenticatedAccountId()).resolves.toBe(account.id);
                expect(peekObservedAccountEncryptionCurrentness({ token, serverBaseUrl: serverUrl })).toMatchObject({ mode: 'e2ee' });
                expect(installedSockets).toHaveLength(1);
                const installedSocket = installedSockets[0]!;
                const homePeer = homeSocket.sockets.sockets.get(installedSocket.id!);
                if (!homePeer) throw new Error('The installed Account socket did not connect to Home');
                const disconnected = new Promise<void>(resolve => homePeer.once('disconnecting', () => resolve()));
                installedSocket.disconnect();
                await disconnected;
                expect(homeSocket.sockets.sockets.has(homePeer.id)).toBe(false);
                expect(peekObservedAccountEncryptionCurrentness({ token, serverBaseUrl: serverUrl })).toBeNull();

                await connect(appSocket);
                const published = vi.fn();
                appSocket.on('update', (frame: unknown) => {
                    const update = UpdateContainerSchema.parse(frame).body;
                    if (update.t === 'update-account' && update.encryptionCurrentness?.mode === 'plain') published(update);
                });
                const encrypted = await db.account.findUniqueOrThrow({ where: { id: account.id } });
                const keys = deriveAccountEncryptionMigrationKeyFingerprints(encrypted);
                const statement = sealAccountEncryptionOffStatementV1({ accountId: account.id, homeId, offAtMs: Date.now() + 1_000,
                    material: { type: 'legacy', secret }, randomBytes: length => new Uint8Array(randomBytes(length)),
                    writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }) });
                const response = await fetch(`${serverUrl}/v1/account/encryption/migrate`, {
                    method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${appToken}` },
                    body: JSON.stringify({
                        toMode: 'plain', expectedAccountVersion: encrypted.seq, expectedSettingsVersion: encrypted.settingsVersion,
                        expectedSigningKeyFingerprint: keys.signingKeyFingerprint, expectedContentKeyFingerprint: keys.contentKeyFingerprint,
                        settingsContent: null, connectedServices: empty, automations: empty, machines: empty, todos: empty,
                        artifacts: empty, sessions: empty, reviewComments: empty, sessionOrganization: empty, pets: empty,
                        encryptionOffStatement: statement,
                    }),
                });
                expect(response.status, await response.text()).toBe(200);
                const plain = await db.account.findUniqueOrThrow({ where: { id: account.id }, select: { encryptionMode: true, seq: true } });
                expect(plain.encryptionMode).toBe('plain');
                await vi.waitFor(() => expect(published).toHaveBeenCalledWith(expect.objectContaining({ id: account.id,
                    encryptionCurrentness: expect.objectContaining({ mode: 'plain', version: plain.seq }),
                })));
                expect(await custody()).toBe('active');
                expect(handover).not.toHaveBeenCalled();

                await connect(installedSocket);
                await vi.waitFor(() => expect(handover).toHaveBeenCalledOnce());
                expect(await custody()).toBe('historical');
                expect(persistence.sameStartedSignIn(started, (await persistence.readStoredCredentialsForServerId(serverId))!)).toBe(true);
            } finally {
                appSocket.disconnect();
                await daemon.shutdown();
            }
        });
    } finally {
        try { await closeSocket?.(); }
        finally { try { await app.close(); } finally { await database.close(); } }
    }
}, 120_000);
