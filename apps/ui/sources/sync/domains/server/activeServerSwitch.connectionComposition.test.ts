import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { installSessionOpsNetworkBoundary } from '@/dev/testkit/harness/sessionOpsNetworkBoundary';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { installBrowserRuntimeForTests } from '@/dev/testkit/harness/browserRuntimeHarness';
import { installTokenStorageWebPlatformMocks } from '@/auth/storage/tokenStorage.testHelpers';

installTokenStorageWebPlatformMocks();

const initialNetwork = await installSessionOpsNetworkBoundary();
await loadSyncSingletonForTests();
await initialNetwork.dispose();

describe('active focus transaction with the production connection manager and Sync', () => {
    let network: Awaited<ReturnType<typeof installSessionOpsNetworkBoundary>> | null = null;
    let browser: Awaited<ReturnType<typeof installBrowserRuntimeForTests>> | null = null;
    let runtimeLoaded = false;

    afterEach(async () => {
        const { disconnectActiveServerConnection } = await import('@/sync/runtime/orchestration/connectionManager');
        if (runtimeLoaded) await disconnectActiveServerConnection();
        runtimeLoaded = false;
        const { serverScopedRpcSocketPool } = await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcSocketPool');
        const { resetScopedMachineTransportCacheForTests } = await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcPool');
        serverScopedRpcSocketPool.resetForTests();
        resetScopedMachineTransportCacheForTests();
        await network?.dispose();
        network = null;
        browser?.restore();
        browser = null;
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it.each(['terminal Retry', 'Home switcher'] as const)('opens a recovered Home on the next try from %s', async (entryPoint) => {
        vi.resetModules();
        browser = await installBrowserRuntimeForTests({ url: 'http://app.example.test' });
        network = await installSessionOpsNetworkBoundary();
        const active = await network.addHome('https://active.example.test', 'active-account');
        const serverUrl = 'http://retry.example.test';
        const serverIdentityId = 'srv_retry_home';
        const { createAccountTokenForTests } = await import('@/dev/testkit/fixtures/accountToken');
        const { encodeBase64 } = await import('@/encryption/base64');
        const target = await network.addHome(serverUrl, 'retry-account', {
            serverIdentityId,
            credentials: { token: createAccountTokenForTests('retry-account'), secret: encodeBase64(new Uint8Array(32).fill(7)) },
            encryptionMode: 'e2ee',
        });
        let outage = false;
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        network.setHttpResponder(async (input) => {
            const url = new URL(String(input));
            if (url.origin !== serverUrl) return null;
            if (outage) throw new TypeError('Failed to fetch');
            if (url.pathname === '/v1/features' || url.pathname === '/v1/features/authenticated') {
                return Response.json(createRootLayoutFeaturesResponse({ capabilities: { serverIdentity: { serverIdentityId } } }));
            }
            return null;
        });

        const profiles = await import('./serverProfiles');
        await profiles.setActiveServerId(active.id, { scope: 'device' });
        await loadSyncSingletonForTests();
        runtimeLoaded = true;
        const connection = await import('@/sync/runtime/orchestration/connectionManager');
        await connection.restoreConnectionToActiveServer({ token: active.token });
        const { setActiveServerAndSwitch, selectClientHome } = await import('./activeServerSwitch');
        const { acquireServerReachabilitySupervisor, peekServerReachabilityState } = await import('@/sync/runtime/connectivity/serverReachabilitySupervisorPool');
        const { ServerScopedTransportUnavailableError } = await import('@/sync/runtime/homeCarrier');

        const targetSelection = { serverId: target.id, scope: 'tab' } as const;
        await expect(setActiveServerAndSwitch(targetSelection)).resolves.toBe('switched');
        await expect(selectClientHome({ serverId: active.id, scope: 'tab' })).resolves.toBe('switched');
        outage = true;
        // A background consumer can retain B's reachability while the app is focused on A.
        const background = await acquireServerReachabilitySupervisor({ serverUrl, token: target.token, runtimeOrigin: serverUrl });
        try {
            expect(peekServerReachabilityState(serverUrl, target.token)?.phase).toBe('offline');
            await expect(setActiveServerAndSwitch(targetSelection)).rejects.toBeInstanceOf(ServerScopedTransportUnavailableError);
            expect(connection.getAppliedActiveServerId()).toBe(active.id);
            const requestsBeforeRetry = network.httpRequests.length;
            outage = false;

            const retry = entryPoint === 'terminal Retry' ? setActiveServerAndSwitch : selectClientHome;
            const recovered = await retry(targetSelection).catch((error: unknown) => error);
            const targetPaths = network.httpRequests.slice(requestsBeforeRetry)
                .filter(({ url }) => new URL(url).origin === serverUrl)
                .map(({ url }) => new URL(url).pathname);
            expect(recovered, `Recovered Home requests: ${targetPaths.join(', ')}`).toBe('switched');
            expect(targetPaths).toContain('/v1/auth/ping');
            expect(targetPaths).toContain('/v1/account/encryption/currentness');
            expect(connection.getAppliedActiveServerId()).toBe(serverIdentityId);
            expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
        } finally {
            await background.release();
        }
    });

    it('opens a saved Home when its bearer is renewed while carrier readiness is on the wire', async () => {
        vi.resetModules();
        browser = await installBrowserRuntimeForTests({ url: 'http://app.example.test' });
        network = await installSessionOpsNetworkBoundary();
        const active = await network.addHome('https://active.example.test', 'active-account');
        const serverUrl = 'http://bearer.example.test';
        const serverIdentityId = 'srv_bearer_home';
        const accountId = 'bearer-account';
        const { createAccountTokenForTests } = await import('@/dev/testkit/fixtures/accountToken');
        const { encodeBase64 } = await import('@/encryption/base64');
        const credentials = {
            token: createAccountTokenForTests(accountId, { currentAccount: true, signInId: 'sign-in' }),
            secret: encodeBase64(new Uint8Array(32).fill(7)),
        };
        const successor = {
            token: createAccountTokenForTests(accountId, { currentAccount: true, signInId: 'sign-in', expiresAtSeconds: 4_102_444_801 }),
        };
        const target = await network.addHome(serverUrl, accountId, { serverIdentityId, credentials, encryptionMode: 'e2ee' });
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        const { keyChallengeV2Fixture } = await import('@/dev/testkit/fixtures/authChallengeFixtures');
        const { refreshStoredCredentialsForServer } = await import('@/auth/storage/refreshStoredCredentials');
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const pingIssued = createDeferred<void>();
        const releaseOldPing = createDeferred<void>();
        let renewing = false;
        let oldPingOnWire = false;
        let denyCurrent = false;
        const pingResults: Array<{ bearer: 'original' | 'renewed'; status: number }> = [];
        network.setHttpResponder(async (input, init) => {
            const url = new URL(String(input));
            if (url.origin !== serverUrl) return null;
            if (url.pathname === '/v1/features' || url.pathname === '/v1/features/authenticated') {
                return Response.json(createRootLayoutFeaturesResponse({
                    capabilities: { serverIdentity: { serverIdentityId }, auth: { keyChallenge: { v2: true } } },
                }));
            }
            if (url.pathname === '/v1/auth/challenge') {
                return Response.json(keyChallengeV2Fixture({ audience: { origin: serverUrl, serverIdentityId } }));
            }
            if (url.pathname === '/v1/auth') return Response.json(successor);
            if (url.pathname === '/v1/auth/ping') {
                const bearer = new Headers(init?.headers).get('authorization') === 'Bearer ' + successor.token ? 'renewed' : 'original';
                if (renewing && bearer === 'original' && !oldPingOnWire) {
                    oldPingOnWire = true;
                    pingIssued.resolve();
                    await releaseOldPing.promise;
                }
                const status = denyCurrent || (renewing && bearer === 'original') ? 401 : 200;
                if (renewing || denyCurrent) pingResults.push({ bearer, status });
                return Response.json(status === 401 ? { error: 'invalid_token' } : { ok: true }, { status });
            }
            return null;
        });

        const profiles = await import('./serverProfiles');
        await profiles.setActiveServerId(active.id, { scope: 'device' });
        await loadSyncSingletonForTests();
        runtimeLoaded = true;
        const connection = await import('@/sync/runtime/orchestration/connectionManager');
        await connection.restoreConnectionToActiveServer({ token: active.token });
        const { setActiveServerAndSwitch, selectClientHome } = await import('./activeServerSwitch');
        const targetSelection = { serverId: target.id, scope: 'tab' } as const;
        const activeSelection = { serverId: active.id, scope: 'tab' } as const;
        await expect(setActiveServerAndSwitch(targetSelection)).resolves.toBe('switched');
        await expect(selectClientHome(activeSelection)).resolves.toBe('switched');
        renewing = true;

        const opening = setActiveServerAndSwitch(targetSelection).then(result => ({ result }), error => ({ error }));
        try {
            await Promise.race([pingIssued.promise, opening.then(() => { throw new Error('The Home settled before its authenticated probe'); })]);
            const renewed = await refreshStoredCredentialsForServer({
                serverId: target.id, serverUrl, credentials, force: true,
            });
            expect(renewed?.token === successor.token).toBe(true);
            expect((await TokenStorage.getCredentialsForServerUrl(serverUrl, { serverId: target.id }))?.token === successor.token).toBe(true);
        } finally {
            releaseOldPing.resolve();
        }
        const switched = await opening;
        expect(pingResults).toContainEqual({ bearer: 'original', status: 401 });
        expect(switched).toEqual({ result: 'switched' });
        expect(pingResults).toContainEqual({ bearer: 'renewed', status: 200 });
        expect(connection.getAppliedActiveServerId()).toBe(serverIdentityId);

        await expect(selectClientHome(activeSelection)).resolves.toBe('switched');
        denyCurrent = true;
        await expect(setActiveServerAndSwitch(targetSelection)).rejects.toMatchObject({ code: 'auth-failed' });
        expect(pingResults).toContainEqual({ bearer: 'renewed', status: 401 });
        expect(connection.getAppliedActiveServerId()).toBe(active.id);
    });

    it('switches back to a healthy Home whose readiness stayed leased while another Home opened', async () => {
        vi.resetModules();
        browser = await installBrowserRuntimeForTests({ url: 'http://app.example.test' });
        network = await installSessionOpsNetworkBoundary();
        const active = await network.addHome('https://active.example.test', 'active-account');
        const serverUrl = 'http://warm.example.test';
        const serverIdentityId = 'srv_warm_home';
        const { createAccountTokenForTests } = await import('@/dev/testkit/fixtures/accountToken');
        const { encodeBase64 } = await import('@/encryption/base64');
        const target = await network.addHome(serverUrl, 'warm-account', {
            serverIdentityId,
            credentials: { token: createAccountTokenForTests('warm-account'), secret: encodeBase64(new Uint8Array(32).fill(7)) },
            encryptionMode: 'e2ee',
        });
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        network.setHttpResponder(async (input) => {
            const url = new URL(String(input));
            if (url.origin === serverUrl && (url.pathname === '/v1/features' || url.pathname === '/v1/features/authenticated')) {
                return Response.json(createRootLayoutFeaturesResponse({ capabilities: { serverIdentity: { serverIdentityId } } }));
            }
            return null;
        });
        const profiles = await import('./serverProfiles');
        await profiles.setActiveServerId(active.id, { scope: 'device' });
        await loadSyncSingletonForTests();
        runtimeLoaded = true;
        const connection = await import('@/sync/runtime/orchestration/connectionManager');
        await connection.restoreConnectionToActiveServer({ token: active.token });
        const { setActiveServerAndSwitch, selectClientHome } = await import('./activeServerSwitch');
        const { acquireServerReachabilitySupervisor, peekServerReachabilityState } = await import('@/sync/runtime/connectivity/serverReachabilitySupervisorPool');
        const targetSelection = { serverId: target.id, scope: 'tab' } as const;
        const activeSelection = { serverId: active.id, scope: 'tab' } as const;
        await expect(setActiveServerAndSwitch(targetSelection)).resolves.toBe('switched');
        const background = await acquireServerReachabilitySupervisor({ serverUrl, token: target.token, runtimeOrigin: serverUrl });
        try {
            expect(peekServerReachabilityState(serverUrl, target.token)?.phase).toBe('online');
            await expect(selectClientHome(activeSelection)).resolves.toBe('switched');
            await expect(setActiveServerAndSwitch(targetSelection)).resolves.toBe('switched');
            expect(connection.getAppliedActiveServerId()).toBe(serverIdentityId);
            await expect(selectClientHome(activeSelection)).resolves.toBe('switched');
            await expect(setActiveServerAndSwitch(targetSelection)).resolves.toBe('switched');
        } finally {
            await background.release();
        }
    });

    it('does not hand focused ownership to the next Home until full Sync applies the current Home', async () => {
        vi.resetModules();
        browser = await installBrowserRuntimeForTests({ url: 'https://app.happier.dev' });
        network = await installSessionOpsNetworkBoundary();
        const active = await network.addHome('https://active.example.test', 'active-account');
        const middle = await network.addHome('https://middle.example.test', 'middle-account');
        const final = await network.addHome('https://final.example.test', 'final-account');
        const firstSwitchStarted = createDeferred<void>();
        const releaseFirstSwitch = createDeferred<void>();
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const readCredential = vi.mocked(TokenStorage.getCredentialsForServerUrl).getMockImplementation()!;
        let holdMiddleRead = true;
        vi.mocked(TokenStorage.getCredentialsForServerUrl).mockImplementation(async (...args) => {
            if (args[0] === middle.serverUrl && holdMiddleRead) {
                firstSwitchStarted.resolve();
                await releaseFirstSwitch.promise;
            }
            return await readCredential(...args);
        });
        network.setHttpResponder(async (input) => {
            const url = new URL(String(input));
            if (url.pathname === '/v1/account/encryption/currentness') {
                return Response.json(createPlainAccountEncryptionCurrentnessFixture());
            }
            if (url.pathname === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 1 });
            if (url.pathname === '/v2/account/settings') return Response.json({ content: { t: 'plain', v: {} }, version: 1 });
            return null;
        });

        const profiles = await import('./serverProfiles');
        await profiles.setActiveServerId(active.id, { scope: 'device' });
        await loadSyncSingletonForTests();
        runtimeLoaded = true;
        const connection = await import('@/sync/runtime/orchestration/connectionManager');
        await connection.restoreConnectionToActiveServer({ token: active.token });
        const switches = await import('./activeServerSwitch');
        const first = switches.setActiveServerAndSwitch({ serverId: middle.id, scope: 'device' });
        await firstSwitchStarted.promise;
        const second = switches.setActiveServerAndSwitch({ serverId: final.id, scope: 'device' });

        await Promise.resolve();
        expect(profiles.getActiveServerId()).toBe(middle.id);
        expect(connection.getAppliedActiveServerId()).toBe(active.id);
        expect(network.httpRequests.some(({ url }) => new URL(url).origin === final.serverUrl)).toBe(false);

        holdMiddleRead = false;
        releaseFirstSwitch.resolve();
        await expect(Promise.all([first, second])).resolves.toEqual(['switched', 'switched']);

        expect(profiles.getActiveServerId()).toBe(final.id);
        expect(connection.getAppliedActiveServerId()).toBe(final.id);
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
    });
});
