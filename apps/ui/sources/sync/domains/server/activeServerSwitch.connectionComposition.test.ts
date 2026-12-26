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
