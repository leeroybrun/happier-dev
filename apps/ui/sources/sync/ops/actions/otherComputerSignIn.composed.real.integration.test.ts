import { installationRecipientFixture, installationXWingFixture } from '../../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import tweetnacl from 'tweetnacl';
import { ACCOUNT_ERASURE_HTTP_PATH_V1 } from '@happier-dev/protocol/auth/accountErasure';
import { ACCOUNT_API_TOKENS_CREATE_HTTP_PATH_V1 } from '@happier-dev/protocol/auth/accountApiTokens';
import { ACCOUNT_REFRESH_BOOTSTRAP_HTTP_PATH_V1, ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1 } from '@happier-dev/protocol/auth/refreshCredential';
import { ACCOUNT_SIGN_INS_LOGOUT_HTTP_PATH_V1, ACCOUNT_SIGN_INS_REVOKE_HTTP_PATH_V1 } from '@happier-dev/protocol/auth/accountSignIns';
import { openSessionRequesterBootstrapRpcRequestV1, sealSessionRequesterBootstrapRpcRequestV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { createAccountTokenForTests, createLightSqliteHarness, type LightSqliteHarness } from '../../../../../server/sources/testkit/lightSqliteHarness';
import { preparePlainAccountApiTokenLabel } from '../../../../../server/sources/testkit/privateLabelFixture';
import { createAuthenticatedTestApp } from '../../../../../server/sources/app/api/testkit/sqliteFastify';
import { accountRoutes } from '../../../../../server/sources/app/api/routes/account/accountRoutes';
import { authRoutes } from '../../../../../server/sources/app/api/routes/auth/authRoutes';
import { featuresRoutes } from '../../../../../server/sources/app/api/routes/features/featuresRoutes';
import { machinesRoutes } from '../../../../../server/sources/app/api/routes/machines/machinesRoutes';
import { initializeServerIdentityCache } from '../../../../../server/sources/app/serverIdentity/serverIdentity';
import { db } from '../../../../../server/sources/storage/db';
import { serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { setRuntimeFetch } from '@/utils/system/runtimeFetch';
import { captureLazyActionAccountContext } from './actionAccountContext';
import { prepareRequesterSessionForSpawn } from './requesterSessionSpawnPreparation';

let database: LightSqliteHarness;
let app: ReturnType<typeof createAuthenticatedTestApp>;
let serverUrl: string;
let homeId: string;
beforeAll(async () => {
    database = await createLightSqliteHarness({ tempDirPrefix: 'happier-other-computer-sign-in-', initAuth: true, initEncrypt: true,
        env: { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', AUTH_REQUIRED_LOGIN_PROVIDERS: '' } });
    const identity = await initializeServerIdentityCache();
    if (!identity) throw new Error('Expected the Home identity');
    homeId = identity;
    app = createAuthenticatedTestApp({ authentication: 'real' });
    app.decorate('disconnectAccountSockets', () => undefined);
    featuresRoutes(app); accountRoutes(app); authRoutes(app); machinesRoutes(app);
    serverUrl = await app.listen({ host: '127.0.0.1', port: 0 });
}, 180_000);
afterAll(async () => { await app?.close(); await database?.close(); });

const call = async (token: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${serverUrl}${path}`, { method,
        headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => null) as Record<string, unknown> | null };
};

/** Two people on one Home: Ada starts work on Grace's computer. The App's own code prepares what that computer receives. */
async function withAdaOnGracesComputer(run: (fixture: Readonly<{
    accountId: string; ownMachineId: string; otherMachineId: string; appToken: string; otherDeviceSignInId: string;
    receive: (machineId: string) => Promise<string>;
}>) => Promise<void>) {
    const ada = await db.account.create({ data: { encryptionMode: 'plain', name: 'Ada' } });
    const grace = await db.account.create({ data: { encryptionMode: 'plain', name: 'Grace' } });
    const createMachine = async (accountId: string) => (await db.machine.create({
        data: { id: randomUUID(), accountId, installationId: randomUUID(), metadata: 'test' } })).id;
    const [ownMachineId, otherMachineId] = [await createMachine(ada.id), await createMachine(grace.id)];
    const appToken = await createAccountTokenForTests(ada.id, { kind: 'account', authority: 'present_user', signIn: 'new' });
    await createAccountTokenForTests(ada.id, { kind: 'account', authority: 'present_user', signIn: 'new' });
    const signIns = await db.accountSignIn.findMany({ where: { accountId: ada.id }, orderBy: { createdAt: 'asc' } });
    const homes = await serveActionHomes({ homes: [{ key: 'home', serverUrl, accountId: ada.id, serverIdentityId: homeId, credentials: { token: appToken } }],
        route: request => fetch(request.url, { method: request.method, headers: request.headers,
            ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) });
    try {
        setRuntimeFetch((input, init) => fetch(input, init));
        const receive = async (machineId: string) => {
            const account = await captureLazyActionAccountContext(homes.homes.home!.id);
            try {
                const installation = tweetnacl.sign.keyPair();
                const installationId = randomUUID();
                const sealed = sealSessionRequesterBootstrapRpcRequestV1({ request: { kind: 'requester_session_bootstrap_v1', scope: 'workflow_trigger',
                    input: { executionTarget: { serverId: homeId, machineId }, scopeId: 'nightly', operation: 'retain' },
                    requesterBootstrap: await prepareRequesterSessionForSpawn(account, machineId) },
                    installationId, ...installationRecipientFixture(installation, installationId), randomBytes: size => new Uint8Array(randomBytes(size)) });
                const opened = openSessionRequesterBootstrapRpcRequestV1({ request: sealed, machineId, installationId,
                    installationXWing: installationXWingFixture(installation.secretKey) });
                if (!opened || !('credentials' in opened.requesterBootstrap)) throw new Error('The computer could not open its request');
                return opened.requesterBootstrap.credentials.token;
            } finally { account.dispose(); }
        };
        await run({ accountId: ada.id, ownMachineId, otherMachineId, appToken, receive,
            otherDeviceSignInId: signIns.at(-1)!.id });
    } finally { await homes.dispose(); }
}

it('gives another person’s computer a sign-in that works there and leaves the Account itself to the person', async () => {
    await withAdaOnGracesComputer(async ({ accountId, ownMachineId, otherMachineId, appToken, otherDeviceSignInId, receive }) => {
        const received = await receive(otherMachineId);
        // The person's own work goes on there: it reads and writes as this Account.
        expect((await call(received, 'GET', '/v1/account/profile')).body).toMatchObject({ id: accountId });

        const label = await preparePlainAccountApiTokenLabel(accountId, 'Spare key');
        const administration = [
            { name: 'change computer access', method: 'PUT', path: `/v1/machines/${ownMachineId}/access`,
                body: { principal: { kind: 'account', accountId: (await db.account.create({ data: { encryptionMode: 'plain' } })).id }, level: 'view' } },
            { name: 'create a key', method: 'POST', path: ACCOUNT_API_TOKENS_CREATE_HTTP_PATH_V1, body: { tokenId: randomUUID(), label } },
            { name: 'end another sign-in', method: 'POST', path: ACCOUNT_SIGN_INS_REVOKE_HTTP_PATH_V1, body: { signInId: otherDeviceSignInId } },
            { name: 'approve a device', method: 'POST', path: '/v1/auth/account/response', body: { publicKey: randomBytes(32).toString('base64'),
                response: 'unused', pairId: randomUUID(), homeServerIdentityId: homeId, responseKind: 'tokenOnly' } },
            { name: 'delete the Account', method: 'POST', path: ACCOUNT_ERASURE_HTTP_PATH_V1, body: { confirmation: 'DELETE' } },
        ];
        const refuses = async (token: string, holder: string) => {
            for (const { name, method, path, body } of administration) {
                const answer = await call(token, method, path, body);
                expect.soft({ holder, name, status: answer.status, error: answer.body?.error })
                    .toEqual({ holder, name, status: 403, error: 'present_user_required' });
            }
        };
        await refuses(received, 'received');

        // Renewing the sign-in, twice, keeps what the Home signed into it.
        const renewable = await call(received, 'POST', ACCOUNT_REFRESH_BOOTSTRAP_HTTP_PATH_V1);
        const renewed = await call(received, 'POST', ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1, { refreshCredential: renewable.body?.refreshCredential });
        for (const answer of [renewable, renewed]) {
            expect.soft(answer.status).toBe(200);
            await refuses(String(answer.body?.token), 'renewed');
        }

        expect.soft(await db.account.count({ where: { id: accountId } })).toBe(1);
        expect.soft(await db.accountApiToken.count({ where: { accountId } })).toBe(0);
        expect.soft(await db.accountSignIn.count({ where: { id: otherDeviceSignInId } })).toBe(1);
        // The same requests are the person's own in the App.
        if (await db.account.count({ where: { id: accountId } })) {
            expect((await call(appToken, 'POST', ACCOUNT_SIGN_INS_REVOKE_HTTP_PATH_V1, { signInId: otherDeviceSignInId })).status).toBe(200);
        }
    });
}, 180_000);

it('ends on the other computer without ending the App, and starts again with a new sign-in', async () => {
    await withAdaOnGracesComputer(async ({ otherMachineId, appToken, receive }) => {
        const received = await receive(otherMachineId);
        expect(await call(received, 'POST', ACCOUNT_SIGN_INS_LOGOUT_HTTP_PATH_V1, {})).toMatchObject({ status: 200, body: { status: 'signed_out' } });
        expect((await call(received, 'GET', '/v1/account/profile')).status).toBe(401);
        expect((await call(appToken, 'GET', '/v1/account/profile')).status).toBe(200);
        expect((await call(await receive(otherMachineId), 'GET', '/v1/account/profile')).status).toBe(200);
    });
}, 180_000);
