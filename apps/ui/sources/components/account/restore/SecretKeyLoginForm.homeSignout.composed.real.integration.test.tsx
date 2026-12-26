import { decodeBase64 } from '@happier-dev/protocol/crypto/base64';
import {
    computeAccountPqEnrollmentPredecessorInstallationId, enrollAccountFromRecoverySecretV1,
} from '@happier-dev/protocol/crypto/accountPqEnrollment';
import React from 'react';
import { act } from 'react-test-renderer';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import nacl from 'tweetnacl';
import { FeaturesResponseSchema } from '@happier-dev/protocol/features/payload/featuresResponseSchema';
import { KeyChallengeV2IssueResponseSchema } from '@happier-dev/protocol/auth/keyChallenge';
import { installTokenStorageWebPlatformMocks } from '@/auth/storage/tokenStorage.testHelpers';
import { installLocalStorageMock } from '@/auth/storage/tokenStorage.web.testHelpers';
import { installRestoreRouteCommonModuleMocks } from '@/__tests__/routes/(app)/restore/restoreRouteTestHelpers';
import { createLightSqliteHarness, type LightSqliteHarness } from '../../../../../server/sources/testkit/lightSqliteHarness';
import { authRoutes } from '../../../../../server/sources/app/api/routes/auth/authRoutes';
import { featuresRoutes } from '../../../../../server/sources/app/api/routes/features/featuresRoutes';
import { accountRoutes } from '../../../../../server/sources/app/api/routes/account/accountRoutes';
import { artifactsRoutes } from '../../../../../server/sources/app/api/routes/artifacts/artifactsRoutes';
import { createAuthenticatedTestApp } from '../../../../../server/sources/app/api/testkit/sqliteFastify';
import type { Fastify as HomeApp } from '../../../../../server/sources/app/api/types';
import { auth as serverAuth } from '../../../../../server/sources/app/auth/auth';
import { db } from '../../../../../server/sources/storage/db';


const navigation = vi.hoisted(() => ({ dismissTo: vi.fn(), push: vi.fn(), params: {} as Record<string, string> }));
installTokenStorageWebPlatformMocks();
const modal = vi.hoisted(() => ({ confirm: vi.fn(async (..._args: unknown[]) => true) }));
installRestoreRouteCommonModuleMocks({
    modal: async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({ spies: modal }).module,
    router: async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({
        params: () => navigation.params, router: { dismissTo: navigation.dismissTo, push: navigation.push },
    }).module,
});
const { renderScreen } = await import('@/dev/testkit');
const { initializeAuthRouteRuntimeForTests } = await import('@/dev/testkit/harness/authRouteRuntimeHarness');
await initializeAuthRouteRuntimeForTests();
const { fetchAccountEncryptionCurrentness } = await import('@/sync/api/account/apiAccountEncryptionMode');
const { fetchAccountEncryptionMigrationArtifactInventory } = await import('@/sync/ops/account/fetchAccountEncryptionMigrationArtifactInventory');
const { createServerFetchAtEndpoint } = await import('@/sync/http/client');
const { AccountModeDowngradeUnverifiedError } = await import('@happier-dev/sync-client');
const { AuthProvider, getCurrentAuth } = await import('@/auth/context/AuthContext');
const { TokenStorage } = await import('@/auth/storage/tokenStorage');
const { adoptHomeProfile, setActiveServerId } = await import('@/sync/domains/server/serverProfiles');
const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
const { authGetTokenAtEndpoint } = await import('@/auth/flows/getToken');
const { encodeBase64 } = await import('@/encryption/base64');
const { Encryption } = await import('@/sync/encryption/encryption');
const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
const { disconnectActiveServerConnection } = await import('@/sync/runtime/orchestration/connectionManager');
const Screen = (await import('@/app/(app)/restore/manual')).default;
const { RestoreQrView } = await import('./RestoreQrView');

const homeUrl = 'https://signed-out-home-r36.test';
const stackUrl = 'https://stack-home-r36.test';
const homeIdentity = 'srv_signed_out_home_r36';
let database: LightSqliteHarness;
let app: HomeApp;
let storage: ReturnType<typeof installLocalStorageMock>;
let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
const requests: Array<{ origin: string; path: string; method: string; status: number }> = [];
// Match vitest.integration.config.ts rather than cutting off Sync's real arrival.
const integrationTimeout = 120_000;

beforeAll(async () => {
    database = await createLightSqliteHarness({ tempDirPrefix: 'happier-r36-restore-', initAuth: true, initEncrypt: true, initFiles: true,
        env: { AUTH_REQUIRED_LOGIN_PROVIDERS: '',
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
            HAPPIER_PUBLIC_SERVER_URL: homeUrl, HAPPIER_SERVER_IDENTITY_ID: homeIdentity } });
    app = createAuthenticatedTestApp({ authentication: 'real' });
    authRoutes(app);
    featuresRoutes(app);
    // Arrival switches the real Sync runtime, which also reads Profile/Settings.
    accountRoutes(app);
    artifactsRoutes(app);
    await app.ready();
});

afterEach(async () => {
    await screen?.unmount();
    screen = undefined;
    await disconnectActiveServerConnection();
    setRuntimeFetch(async () => new Response('{}', { status: 404 }));
    vi.unstubAllGlobals();
    storage?.restore();
    navigation.params = {};
    navigation.dismissTo.mockClear();
    navigation.push.mockClear();
});
afterAll(async () => { await app?.close(); await database?.close(); });

async function openRestoreHome(mode: 'plain' | 'e2ee') {
    database.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: mode });
    storage = installLocalStorageMock();
    vi.stubGlobal('window', { location: { origin: 'https://borrowed-ui-r36.test', hostname: 'borrowed-ui-r36.test' },
        __HAPPIER_WEB_RUNTIME_CONFIG__: { serverContext: 'stack', serverUrl: stackUrl } });
    // React-test-renderer has no DOM. Support the shared spinner's CSS insertion
    // at the browser boundary without replacing any restore components.
    vi.stubGlobal('document', { getElementById: () => null,
        createElement: () => ({ id: '', textContent: '' }), head: { appendChild: () => {} } });
    requests.length = 0;
    // Only the HTTP/device/platform boundaries are adapted. Real app routes, strict
    // schemas, proof verification, SQLite, profile store, Auth and Sync remain wired.
    setRuntimeFetch(async (input, init) => {
        const url = new URL(String(input));
        const method = (init?.method ?? 'GET') as 'GET' | 'POST' | 'PATCH';
        if (url.origin !== homeUrl) {
            requests.push({ origin: url.origin, path: url.pathname, method, status: 503 });
            return Response.json({ error: 'unavailable' }, { status: 503 });
        }
        const headers = Object.fromEntries(new Headers(init?.headers));
        const result = await app.inject({ method,
            url: url.pathname + url.search, headers,
            ...(init?.body ? { payload: String(init.body) } : {}) });
        if (url.pathname === '/v1/features' && result.statusCode === 200) FeaturesResponseSchema.parse(result.json());
        if (url.pathname === '/v1/auth/challenge' && result.statusCode === 200) KeyChallengeV2IssueResponseSchema.parse(result.json());
        requests.push({ origin: url.origin, path: url.pathname, method, status: result.statusCode });
        return new Response(result.body, { status: result.statusCode, headers: { 'Content-Type': 'application/json' } });
    });
    const home = await adoptHomeProfile({ descriptor: { v: 1, homeServerIdentityId: homeIdentity,
        canonicalServerUrl: homeUrl, revision: 1, endpoints: [{ kind: 'https', url: homeUrl }] },
        source: 'manual', descriptorAuthority: 'current_connection_observation' });
    await setActiveServerId(home.id, { scope: 'device' });
    return home;
}

it.each([
    ['e2ee', 'standalone', 'signed-out'], ['plain', 'standalone', 'signed-out'],
    ['e2ee', 'qr', 'signed-out'], ['plain', 'qr', 'signed-out'],
    ['plain', 'standalone', 'active pin'],
    ['plain', 'standalone', 'data-key active pin'],
] as const)
    ('restores the same %s Account through %s with %s custody', async (mode, ingress, prior) => {
    const home = await openRestoreHome(mode);
    const secret = nacl.randomBytes(32);
    const restoredKey = encodeBase64(secret, 'base64url');
    const issued = await authGetTokenAtEndpoint({ endpointUrl: homeUrl, serverId: home.id,
        serverIdentityId: homeIdentity, secret });
    const originalAccount = await serverAuth.verifyToken(issued.token);
    expect(originalAccount).not.toBeNull();
    const encryption = await Encryption.create(secret);
    // A data-key sign-in can open this Account, but cannot enroll its recovery key in the
    // background while the test signs out. The restore form is the first holder of that key.
    const credentials = prior === 'data-key active pin' || (mode === 'e2ee' && prior === 'signed-out')
        ? { token: issued.token, encryption: { machineKey: encodeBase64(encryption.getContentPrivateKey()),
            publicKey: encodeBase64(encryption.contentDataKey) } }
        : mode === 'plain' && prior === 'signed-out' ? issued : { token: issued.token, secret: restoredKey };
    await TokenStorage.setCredentialsForServerUrl(homeUrl, { serverId: home.id }, credentials);
    screen = await renderScreen(<AuthProvider initialCredentials={prior === 'signed-out' ? credentials : null}><Screen /></AuthProvider>);
    if (prior === 'signed-out') {
        await act(async () => { expect(await getCurrentAuth()!.logout({ scope: 'focused-home' })).toEqual({ kind: 'completed' }); });
        expect(await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: home.id })).toBeNull();
    }
    expect(getActiveServerSnapshot().serverId).toBe(homeIdentity);
    if (ingress === 'qr') {
        const other = await adoptHomeProfile({ descriptor: { v: 1, homeServerIdentityId: 'srv_other_home_r36',
            canonicalServerUrl: stackUrl, revision: 1, endpoints: [{ kind: 'https', url: stackUrl }] },
            source: 'manual', descriptorAuthority: 'current_connection_observation' });
        await setActiveServerId(other.id, { scope: 'device' });
        await screen.unmount();
        screen = await renderScreen(<AuthProvider initialCredentials={null}>
            <RestoreQrView embedded entryIntent="enter_home" targetProfileId={homeIdentity} />
        </AuthProvider>);
        await screen.pressByTestIdAsync('restore-open-manual');
        expect(navigation.push).toHaveBeenCalledWith({ pathname: '/restore/manual', params: {
            targetServerId: homeIdentity, targetServerUrl: homeUrl,
        } });
        navigation.params = navigation.push.mock.calls[0][0].params;
        await screen.unmount();
        screen = await renderScreen(<AuthProvider initialCredentials={null}><Screen /></AuthProvider>);
    }
    requests.length = 0;
    await act(async () => { screen!.changeTextByTestId('restore-manual-secret-input', restoredKey); });
    modal.confirm.mockClear().mockResolvedValue(prior === 'signed-out');
    await screen.pressByTestIdAsync('restore-manual-submit');
    if (prior !== 'signed-out') {
        // Re-entering a genuine key cannot let a Home's Plain report retire this
        // device's existing E2EE pin when the person does not expect it.
        await vi.waitFor(() => expect(modal.confirm).toHaveBeenCalledOnce(), { timeout: integrationTimeout });
        await vi.dynamicImportSettled();
        const pinned = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: home.id });
        expect(pinned).toEqual(credentials);
        const request = createServerFetchAtEndpoint({ endpointUrl: homeUrl, serverId: home.id, credentials: pinned! });
        await expect(fetchAccountEncryptionCurrentness(pinned!, { request }))
            .rejects.toBeInstanceOf(AccountModeDowngradeUnverifiedError);
        expect(navigation.dismissTo).not.toHaveBeenCalled();
        expect(requests.filter(row => row.path === '/v1/account/encryption/migrate')).toEqual([]);
        return;
    }
    await vi.waitFor(async () => {
        await act(async () => {});
        expect(screen!.findByTestId('restore-manual-secret-error')?.props.children ?? null).toBeNull();
        expect(navigation.dismissTo, JSON.stringify({ requests: requests.slice(-25),
            selected: getActiveServerSnapshot(), authenticated: getCurrentAuth()?.isAuthenticated })).toHaveBeenCalledWith('/');
    }, { timeout: integrationTimeout });
    const retained = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: home.id });
    expect(retained).not.toBeNull();
    expect(await serverAuth.verifyToken(retained!.token)).toMatchObject({ userId: originalAccount!.userId });
    const enrollmentWrites = () => requests.filter(row => row.path === '/v1/account/encryption' && row.method === 'PATCH');
    if (mode === 'e2ee') {
        await vi.waitFor(() => expect(enrollmentWrites().map(request => request.status)).toEqual([200, 200]), { timeout: 5000 });
        const currentness = await app.inject({ method: 'GET', url: '/v1/account/encryption/currentness',
            headers: { authorization: `Bearer ${retained!.token}` } });
        expect(currentness.json()).toMatchObject({ mode: 'e2ee', pqEnrollmentAvailable: true });
    } else {
        await vi.dynamicImportSettled();
        expect(enrollmentWrites()).toEqual([]);
    }
    if (mode === 'plain') {
        // A reload must read the restored material from the same scoped store,
        // rather than inheriting a key held only by the restore form.
        await screen.unmount();
        const reloaded = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: home.id });
        expect(reloaded).not.toBeNull();
        screen = await renderScreen(<AuthProvider initialCredentials={reloaded}><Screen /></AuthProvider>);
        const active = getCurrentAuth()!.credentials!;
        const request = createServerFetchAtEndpoint({ endpointUrl: homeUrl, serverId: home.id, credentials: active });
        const scope = {
            scope: { accountId: originalAccount!.userId, serverId: home.id },
            isCurrent: () => getActiveServerSnapshot().serverId === homeIdentity && getCurrentAuth()?.credentials?.token === active.token,
        };
        // The real initial sign-in and the restored sign-in both publish Notices after their transactions.
        await vi.waitFor(async () => {
            const rows = await fetchAccountEncryptionMigrationArtifactInventory({
                credentials: active, request, scope, encryptionMode: 'plain',
            });
            expect(rows).toHaveLength(2);
        });
        const currentness = await fetchAccountEncryptionCurrentness(active, { request });
        expect(currentness.mode).toBe('plain');
    }
    expect(retained).toEqual({ token: retained!.token, secret: restoredKey,
        ...(mode === 'plain' ? { custody: 'historical' } : { encryptionOffAtMs: expect.any(Number) }) });
    expect(getCurrentAuth()?.credentials).toEqual(retained);
    expect(getActiveServerSnapshot().serverId).toBe(homeIdentity);
    expect(requests.filter(request => request.path === '/v1/auth/challenge' || request.path === '/v1/auth'))
        .toEqual([
            { origin: homeUrl, path: '/v1/auth/challenge', method: 'POST', status: 200 },
            { origin: homeUrl, path: '/v1/auth', method: 'POST', status: 401 },
            { origin: homeUrl, path: '/v1/auth/challenge', method: 'POST', status: 200 },
            { origin: homeUrl, path: '/v1/auth', method: 'POST', status: 200 },
        ]);
    expect(await TokenStorage.getCredentialsForServerUrl(stackUrl)).toBeNull();

    // The exact target names an existing Account. Two proof refusals can mean it enrolled
    // between attempts, so the final stronger proof is intentional. A wrong key fails all three.
    await act(async () => { expect(await getCurrentAuth()!.logout({ scope: 'focused-home' })).toEqual({ kind: 'completed' }); });
    navigation.params = { targetServerId: homeIdentity, targetServerUrl: homeUrl, expectedAccountId: originalAccount!.userId };
    navigation.dismissTo.mockClear();
    requests.length = 0;
    await screen.unmount();
    screen = await renderScreen(<AuthProvider initialCredentials={null}><Screen /></AuthProvider>);
    await act(async () => { screen!.changeTextByTestId('restore-manual-secret-input', encodeBase64(nacl.randomBytes(32), 'base64url')); });
    await screen.pressByTestIdAsync('restore-manual-submit');
    await vi.waitFor(async () => {
        await act(async () => {});
        expect(screen!.findByTestId('restore-manual-secret-error'),
            JSON.stringify({ requests, pending: screen!.findByTestId('restore-manual-submit')?.props.loading })).not.toBeNull();
    }, { timeout: integrationTimeout });
    expect(screen.findByTestId('restore-manual-secret-error')?.props.children).toBe('errors.authenticationFailed');
    expect(requests.filter(request => request.path === '/v1/auth')).toEqual([
        { origin: homeUrl, path: '/v1/auth', method: 'POST', status: 401 },
        { origin: homeUrl, path: '/v1/auth', method: 'POST', status: 401 },
        { origin: homeUrl, path: '/v1/auth', method: 'POST', status: 401 },
    ]);
    expect(requests.filter(request => request.path === '/v1/account/encryption' && request.method === 'PATCH')).toEqual([]);
    expect(await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: homeIdentity })).toBeNull();
    expect(getCurrentAuth()?.isAuthenticated).toBe(false);
    expect(navigation.dismissTo).not.toHaveBeenCalled();
});

it.each([
    ['restores access when the retained enrollment was signed on the serving Home', homeIdentity],
    ['directs the person to the Home operator when the retained enrollment was signed on a different Home', 'srv_original_home_r36'],
] as const)('%s', async (_title, issuingHomeId) => {
    const home = await openRestoreHome('e2ee');
    const secret = nacl.randomBytes(32);
    const issued = await authGetTokenAtEndpoint({ endpointUrl: homeUrl, serverId: home.id,
        serverIdentityId: homeIdentity, secret });
    const account = await serverAuth.verifyToken(issued.token);
    if (!account) throw new Error('Expected the existing Account');
    const predecessorInstallations = Array.from({ length: 299 }, (_, index) =>
        computeAccountPqEnrollmentPredecessorInstallationId(`machine-${index}`, nacl.randomBytes(32))).sort();
    const facts = {
        homeId: issuingHomeId, accountId: account.userId,
        ed25519Pk: encodeBase64(nacl.sign.keyPair.fromSeed(secret).publicKey, 'base64url'),
        predecessorInstallations,
    };
    // The test process serves one Home. Both cases seed the same row shape
    // through the real enrollment signer, varying which Home signs the binding.
    await enrollAccountFromRecoverySecretV1({
        homeId: issuingHomeId, accountId: account.userId, recoverySecret: secret,
        randomBytes: nacl.randomBytes, credentialIsCurrent: async () => true,
        mutate: async (request) => {
            if (request.operation === 'prepare_pq_enrollment') return { status: 'ready', ...facts };
            const { mlDsa65Pk, xWingDraft11Pk, incumbentSignature, possessionSignature } = request;
            await db.account.update({ where: { id: account.userId }, data: {
                pqSigningPublicKey: decodeBase64(mlDsa65Pk, 'base64url'),
                xWingContentPublicKey: decodeBase64(xWingDraft11Pk, 'base64url'),
                pqEnrollmentIncumbentSignature: decodeBase64(incumbentSignature, 'base64url'),
                pqEnrollmentPossessionSignature: decodeBase64(possessionSignature, 'base64url'),
                pqEnrollmentPredecessorInstallations: predecessorInstallations,
            } });
            return { status: 'enrolled', enrollment: {
                binding: { v: 1, ...facts, mlDsa65Pk, xWingDraft11Pk }, incumbentSignature, possessionSignature,
            } };
        },
    });

    navigation.params = { targetServerId: homeIdentity, targetServerUrl: homeUrl, expectedAccountId: account.userId };
    requests.length = 0;
    screen = await renderScreen(<AuthProvider initialCredentials={null}><Screen /></AuthProvider>);
    await act(async () => { screen!.changeTextByTestId('restore-manual-secret-input', encodeBase64(secret, 'base64url')); });
    await act(async () => { await screen!.pressByTestIdAsync('restore-manual-submit'); });
    if (issuingHomeId === homeIdentity) {
        await vi.waitFor(async () => {
            await act(async () => {});
            expect(screen!.findByTestId('restore-manual-secret-error')?.props.children ?? null).toBeNull();
            expect(navigation.dismissTo).toHaveBeenCalledWith('/');
        }, { timeout: integrationTimeout });
        const credentials = await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: home.id });
        if (!credentials) throw new Error('Expected restored credentials');
        expect(await serverAuth.verifyToken(credentials.token)).toMatchObject({ userId: account.userId });
        expect(getCurrentAuth()?.isAuthenticated).toBe(true);
        return;
    }

    await vi.waitFor(async () => {
        await act(async () => {});
        expect(screen!.findByTestId('restore-manual-secret-error')).not.toBeNull();
    }, { timeout: integrationTimeout });

    expect(requests.filter(row => row.path === '/v1/account/encryption' && row.method === 'PATCH')).toEqual([
        { origin: homeUrl, path: '/v1/account/encryption', method: 'PATCH', status: 409 },
    ]);
    expect(await TokenStorage.getCredentialsForServerUrl(homeUrl, { serverId: home.id })).toBeNull();
    expect(getCurrentAuth()?.isAuthenticated).toBe(false);
    expect(navigation.dismissTo).not.toHaveBeenCalled();
    expect(screen.findByTestId('restore-manual-secret-error')?.props.children).toBe('connect.recoveryKeyContactHomeOperator');
});
