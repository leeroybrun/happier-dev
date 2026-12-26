import { createElement, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAccountEncryptionCurrentnessFixtureForCredentials, createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createDesktopSecureStorageBoundary } from '@/dev/testkit/mocks/desktopSecureStorage';
import { installBrowserRuntimeForTests } from '@/dev/testkit/harness/browserRuntimeHarness';
import { flushHookEffects } from '@/dev/testkit/hooks/flushHookEffects';
import { seedPersistedHomeProfilesForTests } from '@/dev/testkit/fixtures/persistedHomeProfiles';
import tweetnacl from 'tweetnacl';
import { sealAccountEncryptionOffStatementV1 } from '@happier-dev/protocol/account/encryptionOffStatementV1';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { admitAccountWritePolicy, createAccountScopedCryptoMaterialSnapshotV1 } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1, ProjectAccountRowListResponseV1Schema } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { encodeBase64 } from '@/encryption/base64';
import { readStorageScopeFromEnv, scopedStorageId } from '@/utils/system/storageScope';
import { ArtifactReadBatchInputV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1 } from '@happier-dev/protocol/auth/refreshCredential';
import { ACCOUNT_TOKEN_FOR_TESTS_EXPIRES_AT_SECONDS, createAccountTokenForTests } from '@/dev/testkit/fixtures/accountToken';

vi.mock('react-native', async () =>
    (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());

vi.mock('socket.io-client', async (importOriginal) =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));

// Observe cold startup before loading Sync or a Home harness. Prepare the real
// graph during collection, like static imports, so transform cost is not part
// of a connection-lifecycle test's setup hook.
async function observeColdStartup() {
    const connection = await import('./connectionManager');
    const { installWebLockManagerMock } = await import('@/auth/storage/tokenStorage.web.testHelpers');
    const locks = installWebLockManagerMock();
    const { upsertServerProfile, setActiveServerId, removeServerProfile } = await import('@/sync/domains/server/serverProfiles');
    const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
    const home = await upsertServerProfile({ name: 'Restored Home', serverUrl: 'https://restored.example.test' });
    try {
        await setActiveServerId(home.id);
        const selected = getActiveServerSnapshot();
        return {
            appliedId: connection.getAppliedActiveServerId(),
            applied: connection.getAppliedActiveServerSnapshot(),
            expected: { serverId: home.id, serverUrl: home.serverUrl, generation: selected.generation },
        };
    } finally {
        await removeServerProfile(home.id);
        locks.restore();
    }
}
const startup = await observeColdStartup();
const { installDisconnectedServerSocketBoundary, configureConnectedServerSocketBoundary } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
installDisconnectedServerSocketBoundary();
await loadSyncSingletonForTests();
const { createHomeGovernanceHarness, waitForHomeGovernance } = await import('@/dev/testkit/harness/homeGovernanceHarness');
const homes = createHomeGovernanceHarness();
const connection = await import('./connectionManager');
const runtime = await import('@/sync/domains/server/serverRuntime');
const scope = await import('@/sync/domains/scope/activeServerAccountScope');

describe('applied active Home snapshot', () => {
    it('resolves the applied Home when it is first read, not when the module is imported', () => {
        expect(startup.appliedId).toBe(startup.expected.serverId);
        expect(startup.applied).toEqual(startup.expected);
    });
});

describe('switchConnectionToActiveServer', () => {
    const releases = new Set<() => void>();
    const subscriptions = new Set<() => void>();
    let browser: Awaited<ReturnType<typeof installBrowserRuntimeForTests>> | undefined;

    beforeEach(async () => {
        // Desktop secure custody is asynchronous even for already-cached
        // credentials; hold its real storage port to exercise the read race.
        vi.stubGlobal('__TAURI_INTERNALS__', createDesktopSecureStorageBoundary());
        await homes.reset();
    });

    afterEach(async () => {
        for (const release of releases) release();
        releases.clear();
        for (const unsubscribe of subscriptions) unsubscribe();
        subscriptions.clear();
        await connection.disconnectActiveServerConnection();
        const { resetServerReachabilitySupervisors } = await import('@/sync/runtime/connectivity/serverReachabilitySupervisorPool');
        await resetServerReachabilitySupervisors();
        await homes.reset();
        browser?.restore();
        browser = undefined;
        vi.restoreAllMocks();
    });

    async function addHome(name: string, accountId: string | null = `account-${name}`) {
        const serverUrl = `https://${name}.example.test`;
        const serverId = await homes.addHome({ name, serverUrl, accountId, active: false });
        const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
        return { serverId, serverUrl, accountId, credentials: accountId ? { token: createAccountTokenForTests(accountId) } : null };
    }

    async function selectHome(home: Awaited<ReturnType<typeof addHome>>) {
        await runtime.setActiveServer({ serverId: home.serverId });
        return runtime.getActiveServerSnapshot();
    }

    async function restoreHome(home: Omit<Awaited<ReturnType<typeof addHome>>, 'credentials'> & {
        credentials: import('@/auth/storage/authCredentials').AuthCredentials | null;
    }) {
        if (!home.credentials) throw new Error('A restored Home needs a signed-in Account');
        await selectHome(home);
        await connection.restoreConnectionToActiveServer(home.credentials);
    }

    it('settles without Account authority or Home requests before Home setup and after removing a signed-out Home', async () => {
        await seedPersistedHomeProfilesForTests({ profiles: [], activeServerId: '' });
        expect(runtime.getActiveServerSnapshot()).toMatchObject({ serverId: '', serverUrl: '' });
        expect(await connection.switchConnectionToActiveServer()).toBeNull();
        expect(scope.getActiveServerAccountScope()).toBeNull();
        expect(homes.requests).toHaveLength(0);

        const signedOut = await addHome('signed-out-first-run', null);
        await selectHome(signedOut);
        expect(await connection.switchConnectionToActiveServer()).toBeNull();
        expect(connection.getAppliedActiveServerId()).toBe(signedOut.serverId);
        expect(scope.getActiveServerAccountScope()).toBeNull();
        expect(homes.requests).toHaveLength(0);

        const { removeServerProfile } = await import('@/sync/domains/server/serverProfiles');
        await removeServerProfile(signedOut.serverId);
        expect(runtime.getActiveServerSnapshot()).toMatchObject({ serverId: '', serverUrl: '' });
        expect(await connection.switchConnectionToActiveServer()).toBeNull();
        expect(connection.getAppliedActiveServerId()).toBe('');
        expect(scope.getActiveServerAccountScope()).toBeNull();
        expect(homes.requests).toHaveLength(0);
    });

    async function holdDeviceRead(matches: (key: string) => boolean) {
        const deviceStorage = await import('@/auth/storage/deviceLocalStorage');
        const read = deviceStorage.readDeviceLocalStorageString;
        const started = createDeferred<void>();
        const released = createDeferred<void>();
        let held = false;
        // Device-local storage is an external persistence port. The credential,
        // settings-key, Account and Sync owners above it all remain real.
        vi.spyOn(deviceStorage, 'readDeviceLocalStorageString').mockImplementation(async (key) => {
            if (matches(key)) {
                if (!held) {
                    held = true;
                    started.resolve();
                }
                // A bootstrap read can reach the same port first. Keep every
                // matching read held so it cannot let the operation under test
                // bypass the boundary before selection changes.
                await released.promise;
            }
            return await read(key);
        });
        const release = () => released.resolve();
        releases.add(release);
        return { started: started.promise, release };
    }

    it('reads legacy URL-scoped credentials when the serving Home has no saved profile', async () => {
        vi.stubGlobal('__TAURI_INTERNALS__', undefined);
        browser = await installBrowserRuntimeForTests({ url: 'https://legacy-url-vault.example.test' });
        await seedPersistedHomeProfilesForTests({ profiles: [], activeServerId: '', browserStorage: browser.storage });
        const snapshot = runtime.getActiveServerSnapshot();
        expect(snapshot).toMatchObject({ serverId: '', serverUrl: 'https://legacy-url-vault.example.test' });
        const credentials = { token: createAccountTokenForTests('legacy-same-origin-account') };
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        expect(await TokenStorage.setCredentialsForServerUrl(snapshot.serverUrl, {}, credentials)).toBe(true);
        expect(await connection.resolveCredentialsForActiveServer(snapshot)).toEqual(credentials);
        expect(homes.requests).toHaveLength(0);
    });

    it('uses server-scoped credentials for the active server when switching sync server', async () => {
        const previous = await selectHome(await addHome('previous-signed-out-home', null));
        await connection.switchConnectionToActiveServer();
        await seedPersistedHomeProfilesForTests({ profiles: [], activeServerId: '' });
        expect(runtime.getActiveServerSnapshot().generation).toBe(previous.generation);

        const homeA = await addHome('a');
        await addHome('b');
        const selected = await selectHome(homeA);
        const result = await connection.switchConnectionToActiveServer();
        expect(result).toEqual(homeA.credentials);
        expect(scope.getActiveServerAccountScope()).toEqual({ serverId: homeA.serverId, accountId: homeA.accountId });
        expect(connection.getAppliedActiveServerSnapshot()).toEqual(expect.objectContaining({
            serverId: homeA.serverId, serverUrl: homeA.serverUrl, generation: selected.generation,
        }));
        homes.answer(homeA.serverId, '/v1/scoped-probe', { body: { ok: true } });
        const { serverFetch } = await import('@/sync/http/client');
        await serverFetch('/v1/scoped-probe', undefined, { retry: 'none' });
        expect(homes.requestsFor('/v1/scoped-probe')).toEqual([
            expect.objectContaining({ serverId: homeA.serverId, token: homeA.credentials?.token }),
        ]);
    });

    async function addHomeWithFailedAdmission(name: string) {
        const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
        const serverUrl = `https://${name}.example.test`;
        const accountId = `account-${name}`;
        const credentials = { token: createAccountTokenForTests(accountId), secret: encodeBase64(new Uint8Array(32).fill(7)) };
        const serverId = await homes.addHome({ name, serverUrl, accountId, credentials, active: false });
        homes.answer(serverId, '/v1/account/encryption/currentness', { dispatchThenFail: true });
        homes.answer(serverId, '/v1/auth/ping', { dispatchThenFail: true });
        return { serverId, serverUrl, accountId, credentials };
    }

    /** What an earlier visit saved on this device: the Account view shown before the Home answers. */
    async function saveAccountView(home: Readonly<{ serverId: string; accountId: string }>) {
        const { saveAccountProfile } = await import('@/sync/domains/state/accountProfilePersistence');
        const { saveAccountSettings } = await import('@/sync/domains/state/accountSettingsPersistence');
        const { profileDefaults } = await import('@/sync/domains/profiles/profile');
        const { settingsParse } = await import('@/sync/domains/settings/settings');
        saveAccountProfile(home, { ...profileDefaults, id: home.accountId });
        saveAccountSettings(home, settingsParse({}), 1);
    }

    it('reaches Account currentness on cold restore with a stored data-key refresh credential', async () => {
        const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
        const accountId = 'refreshable-account';
        const serverUrl = 'https://refreshable-material.example.test';
        const credentials = {
            token: createAccountTokenForTests(accountId),
            refreshCredential: 'hpr1.sign-in.test-secret',
            encryption: { publicKey: 'public', machineKey: 'machine' },
            custody: 'historical' as const,
        };
        const serverId = await homes.addHome({ name: 'Refreshable Home', serverUrl, accountId, credentials, active: false });
        await restoreHome({ serverId, serverUrl, accountId, credentials });
        expect(homes.requestsFor('/v1/account/encryption/currentness')).toContainEqual(
            expect.objectContaining({ serverId }),
        );
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
    });

    it.each([
        { detail: 'a renewed bearer', changesBearer: true },
        { detail: 'the same bearer and rotated refresh credential', changesBearer: false },
    ])('retains $detail when a warm Home switch renews during Account admission', async ({ changesBearer }) => {
        await restoreHome(await addHome('renewal-previous-home'));
        const accountId = 'warm-refresh-account';
        const serverUrl = 'https://warm-refresh.example.test';
        const tokenOptions = { currentAccount: true, signInId: 'warm-sign-in' } as const;
        const credentials = {
            token: createAccountTokenForTests(accountId, tokenOptions),
            refreshCredential: 'hpr1.warm-sign-in.' + 'A'.repeat(43),
            encryption: { publicKey: 'public', machineKey: 'machine' },
            custody: 'historical' as const,
        };
        const successor = {
            token: changesBearer ? createAccountTokenForTests(accountId, {
                ...tokenOptions, expiresAtSeconds: ACCOUNT_TOKEN_FOR_TESTS_EXPIRES_AT_SECONDS + 60,
            }) : credentials.token,
            refreshCredential: 'hpr1.warm-sign-in.' + 'B'.repeat(43),
        };
        const serverId = await homes.addHome({ name: 'Warm refresh Home', serverUrl, accountId, credentials, active: false });
        const { refreshStoredCredentialsForServer } = await import('@/auth/storage/refreshStoredCredentials');
        homes.answer(serverId, ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1, { body: successor });
        let renewedWhileApplying = false;
        homes.answer(serverId, '/v1/account/encryption/currentness', {
            select: async () => {
                if (!renewedWhileApplying) {
                    renewedWhileApplying = true;
                    expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(false);
                    const renewed = await refreshStoredCredentialsForServer({ serverUrl, serverId, credentials, force: true });
                    expect(renewed?.token === successor.token).toBe(true);
                    expect(renewed?.refreshCredential === successor.refreshCredential).toBe(true);
                }
                return { body: createPlainAccountEncryptionCurrentnessFixture() };
            },
        });
        await selectHome({ serverId, serverUrl, accountId, credentials });
        const installed = await connection.switchConnectionToActiveServer();
        expect(installed?.token === successor.token).toBe(true);
        expect(installed?.refreshCredential === successor.refreshCredential).toBe(true);
        expect(connection.getAppliedActiveServerSnapshot().serverId).toBe(serverId);
        const { apiSocket } = await import('@/sync/api/session/apiSocket');
        const preceding = homes.requestsFor('/v2/cursor').length;
        await expect(apiSocket.request('/v2/cursor', { cache: 'no-store' }, { retry: 'none' })).resolves.toMatchObject({ status: 200 });
        const newCursorReads = homes.requestsFor('/v2/cursor').slice(preceding);
        expect(newCursorReads.length).toBeGreaterThan(0);
        expect(newCursorReads.every(request => request.serverId === serverId && request.token === successor.token)).toBe(true);
        expect(homes.requestsFor(ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1).filter(request => request.serverId === serverId)).toHaveLength(1);
    });

    it.each([
        { transition: 'sign-out wins before the refresh response commits', writer: 'local', vault: 'signed-out' },
        { transition: 'a same-sign-in renewal wins before the old refresh is refused', writer: 'local', vault: 'renewed' },
        { transition: 'a sibling tab renews before the old refresh is refused', writer: 'sibling', vault: 'renewed' },
        { transition: 'a sibling tab signs out before the old refresh is refused', writer: 'sibling', vault: 'signed-out' },
        { transition: 'a sibling tab replaces the sign-in before the old refresh is refused', writer: 'sibling', vault: 'replacement' },
        { transition: 'refresh is refused with the original vault credential unchanged', writer: 'none', vault: 'unchanged' },
    ] as const)('uses the vault outcome on warm Home switch when $transition', async ({ writer, vault }) => {
        let siblingStorage: Storage | undefined;
        if (writer === 'sibling') {
            vi.stubGlobal('__TAURI_INTERNALS__', undefined);
            browser = await installBrowserRuntimeForTests({ url: 'https://warm-refresh-race-app.test' });
            siblingStorage = browser.storage;
        }

        await restoreHome(await addHome('warm-refresh-incumbent'));
        const accountId = 'warm-refresh-race-account';
        const serverUrl = `https://warm-refresh-race-${writer}-${vault}.example.test`;
        const signedOut = vault === 'signed-out';
        const signInId = 'warm-refresh-race-sign-in';
        const tokenOptions = { currentAccount: true, signInId } as const;
        const original = {
            token: createAccountTokenForTests(accountId, {
                ...tokenOptions, expiresAtSeconds: Math.floor(Date.now() / 1000) + 60,
            }),
            refreshCredential: 'hpr1.' + signInId + '.' + 'A'.repeat(43),
            encryption: { publicKey: 'public', machineKey: 'machine' },
            custody: 'historical' as const,
        };
        const successorSignInId = vault === 'replacement' ? 'warm-refresh-replacement-sign-in' : signInId;
        const successor = {
            ...original,
            token: createAccountTokenForTests(accountId, { ...tokenOptions, signInId: successorSignInId }),
            refreshCredential: 'hpr1.' + successorSignInId + '.' + 'B'.repeat(43),
        };
        const serverId = await homes.addHome({ name: 'Warm refresh race Home', serverUrl, accountId, credentials: original, active: false });
        const home = { serverId, serverUrl, accountId, credentials: original };
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const enteredRefresh = createDeferred<void>();
        const releaseRefresh = createDeferred<void>();
        homes.answer(serverId, ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1, {
            select: async input => {
                expect(input).toEqual({ refreshCredential: original.refreshCredential });
                enteredRefresh.resolve();
                await releaseRefresh.promise;
                return signedOut && writer === 'local'
                    ? { body: { token: successor.token, refreshCredential: successor.refreshCredential } }
                    : { status: 401, body: { error: 'invalid_refresh_credential' } };
            },
        });
        const currentnessPath = '/v1/account/encryption/currentness';
        homes.answer(serverId, currentnessPath, vault === 'unchanged'
            ? { status: 403, body: { error: 'forbidden' } }
            : { body: createPlainAccountEncryptionCurrentnessFixture() });

        await selectHome(home);
        const switching = connection.switchConnectionToActiveServer();
        try {
            await Promise.race([
                enteredRefresh.promise,
                switching.then(() => { throw new Error('Home switch completed before credential refresh was requested'); }),
            ]);
            if (siblingStorage) {
                const { readBoundServerCredentials, resolveServerCredentialAccountScope } = await import('@/sync/domains/scope/serverCredentialAccountScope');
                const priorScope = await resolveServerCredentialAccountScope(serverId);
                if (priorScope.kind !== 'bound') throw new Error('The saved Home did not bind');
                const storage = siblingStorage;
                const keys = Object.keys(storage).filter(key => key.startsWith('auth_credentials')
                    && storage.getItem(key)?.includes(original.token));
                expect(keys).toHaveLength(1);
                // Only the sibling's vault changes. The incumbent projection still observes A.
                if (signedOut) storage.removeItem(keys[0]!);
                else storage.setItem(keys[0]!, JSON.stringify(successor));
                expect(readBoundServerCredentials(priorScope)?.token === original.token).toBe(true);
            } else if (writer === 'local') {
                if (signedOut) {
                    expect(await TokenStorage.removeCredentialsForServerUrl(serverUrl, { serverId })).toBe(true);
                } else {
                    expect(await TokenStorage.setCredentialsForServerUrl(serverUrl, {
                        serverId, expectedCredentials: original,
                    }, successor)).toBe(true);
                }
            }

            releaseRefresh.resolve();
            const currentnessRequests = () => homes.requestsFor(currentnessPath).filter(request => request.serverUrl === serverUrl);
            if (vault === 'unchanged') {
                // Refusing a refresh does not replace the retained Home's own Account verdict.
                await expect(switching).rejects.toMatchObject({ status: 403, code: 'forbidden' });
                expect(currentnessRequests()[0]?.token === original.token).toBe(true);
                return;
            }

            const applied = await switching;
            const currentness = currentnessRequests();
            expect.soft(signedOut ? applied === null : applied?.token === successor.token).toBe(true);
            expect.soft(signedOut ? currentness.length === 0 : currentness[0]?.token === successor.token).toBe(true);
            expect(homes.requests.some(request => request.serverUrl === serverUrl && request.token === original.token)).toBe(false);

            if (signedOut) {
                expect(scope.getActiveServerAccountScope()).toBeNull();
                const newSignIn = { ...original, token: createAccountTokenForTests(accountId, {
                    currentAccount: true, signInId: 'warm-refresh-next-sign-in',
                }), refreshCredential: 'hpr1.warm-refresh-next-sign-in.' + 'C'.repeat(43) };
                expect(await TokenStorage.setCredentialsForServerUrl(serverUrl, { serverId }, newSignIn)).toBe(true);
                expect((await connection.switchConnectionToActiveServer())?.token === newSignIn.token).toBe(true);
                expect(currentnessRequests()[0]?.token === newSignIn.token).toBe(true);
            }
        } finally {
            releaseRefresh.resolve();
            await switching.catch(() => undefined);
        }
    });

    // Each row opens its own Home so the App's observed credential state stays local to the row.
    it.each([
        { transport: 'HTTP', detail: 'a same-sign-in renewal', sameSignIn: true, released: false },
        { transport: 'HTTP', detail: 'a replacement sign-in for the same Account', sameSignIn: false, released: false },
        { transport: 'HTTP', detail: 'a fresh sign-in replacing a released Plain bearer', sameSignIn: false, released: true },
        { transport: 'socket', detail: 'a same-sign-in renewal', sameSignIn: true, released: false },
        { transport: 'socket', detail: 'a fresh sign-in replacing a released Plain bearer', sameSignIn: false, released: true },
    ].map((scenario, index) => ({
        ...scenario,
        serverUrl: `https://cross-tab-home-${index}.example.test`,
    })))('checks App $transport continuity when another browser tab stores $detail', async ({ transport, sameSignIn, released, serverUrl }) => {
        vi.stubGlobal('__TAURI_INTERNALS__', undefined);
        const installedBrowser = await installBrowserRuntimeForTests({ url: 'https://other-tab-storage.test' });
        browser = installedBrowser;
        const accountId = 'cross-tab-account';
        const credentials = released ? { token: createAccountTokenForTests(accountId) } : {
            token: createAccountTokenForTests(accountId, { currentAccount: true, signInId: 'original-sign-in' }),
            refreshCredential: 'hpr1.original-sign-in.' + 'A'.repeat(43),
        };
        const signInId = sameSignIn ? 'original-sign-in' : 'replacement-sign-in';
        const successor = {
            token: createAccountTokenForTests(accountId, {
                currentAccount: true, signInId, expiresAtSeconds: ACCOUNT_TOKEN_FOR_TESTS_EXPIRES_AT_SECONDS + 60,
            }),
            ...(!released ? { refreshCredential: 'hpr1.' + signInId + '.' + 'B'.repeat(43) } : {}),
        };
        const initialDial = createDeferred<string>();
        const reconnectDial = createDeferred<string>();
        let reconnecting = false;
        const summarizeBearer = (token: unknown) =>
            token === credentials.token ? 'original' : token === successor.token ? 'stored successor' : 'unexpected';
        installDisconnectedServerSocketBoundary((socket, socketUrl) => {
            if (socketUrl !== serverUrl) return;
            configureConnectedServerSocketBoundary(socket);
            const connect = socket.connect;
            socket.connect = () => {
                const bearer = summarizeBearer(typeof socket.auth === 'object' ? socket.auth?.token : undefined);
                (reconnecting ? reconnectDial : initialDial).resolve(bearer);
                return connect();
            };
        });
        releases.add(() => { installDisconnectedServerSocketBoundary(); });
        const serverId = await homes.addHome({ name: 'Cross-tab Home', serverUrl, accountId, credentials, active: false });
        await restoreHome({ serverId, serverUrl, accountId, credentials });
        await expect(initialDial.promise).resolves.toBe('original');
        const { apiSocket } = await import('@/sync/api/session/apiSocket');
        // Finish the incumbent dial and withdraw it before the other tab writes.
        // The HTTP case has exactly one source of renewal; the socket case explicitly reconnects.
        apiSocket.disconnect({ preserveHttpRequests: true });
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const { storage: browserStorage } = installedBrowser;
        const credentialKeys = Object.keys(browserStorage).filter(key => key.startsWith('auth_credentials')
            && browserStorage.getItem(key)?.includes(credentials.token));
        expect(credentialKeys).toHaveLength(1);
        // Model the other realm's committed storage write without the local TokenStorage event.
        browserStorage.setItem(credentialKeys[0]!, JSON.stringify(successor));
        expect((await TokenStorage.getCredentialsForServerUrl(serverUrl, { serverId }))?.token === successor.token).toBe(true);

        if (transport === 'socket') {
            reconnecting = true;
            subscriptions.add(apiSocket.onError(error => { if (error) reconnectDial.resolve('refused'); }));
            apiSocket.connect();
            await expect(reconnectDial.promise).resolves.toBe(sameSignIn ? 'stored successor' : 'refused');
            if (!sameSignIn) return;
        }

        const path = '/v2/cursor?cross-tab-renewal=1';
        homes.answer(serverId, path, {
            select: (_input, request) => new Headers(request.init?.headers).get('authorization') === 'Bearer ' + successor.token
                ? { body: { cursor: 'renewed' } }
                : { status: 401, body: { error: 'invalid_token' } },
        });
        const read = () => apiSocket.request(path, { cache: 'no-store' }, { retry: 'none' });
        if (sameSignIn) {
            await expect.soft(read()).resolves.toMatchObject({ status: 200 });
            await expect.soft(read()).resolves.toMatchObject({ status: 200 });
        } else {
            await expect.soft(read()).rejects.toMatchObject({ name: 'StaleServerGenerationError' });
        }
        const bearers = homes.requestsFor(path).map(({ token }) => summarizeBearer(token));
        const expected = sameSignIn ? ['stored successor', 'stored successor'] : [];
        if (transport === 'HTTP') expected.unshift('original');
        expect(bearers).toEqual(expected);
        expect(homes.requestsFor(ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1)).toHaveLength(0);
    });

    async function seedColdBootHomeVault(
        home: Omit<Awaited<ReturnType<typeof addHome>>, 'credentials'> & { credentials: import('@/auth/storage/authCredentials').AuthCredentials },
        vault: Storage,
    ) {
        // An earlier App persisted the Home. The current realm opens the existing vault row.
        const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
        const vaultServerId = getServerProfileById(home.serverId)?.serverIdentityId ?? home.serverId;
        const key = scopedStorageId(`auth_credentials__srv_${vaultServerId}`, readStorageScopeFromEnv());
        vault.setItem(key, JSON.stringify(home.credentials));
        await selectHome(home);
        return key;
    }

    async function readColdBootHomeFromVault(home: Parameters<typeof seedColdBootHomeVault>[0], vault: Storage) {
        const key = await seedColdBootHomeVault(home, vault);
        const { resolveBootCredentials } = await import('@/boot/resolveBootCredentials');
        const credentials = await resolveBootCredentials('web');
        expect(credentials).toEqual(home.credentials);
        if (!credentials) throw new Error('Cold boot did not restore the vault credential');
        return { key, credentials };
    }

    it.each([
        { entry: 'projection', renewal: 'a vault-observed renewal and its next local rotation' },
        { entry: 'retry', renewal: 'the Retry refresh of an unobserved rotation' },
        { entry: 'cold-retry', renewal: 'the Retry refresh of an unobserved rotation after cold boot' },
    ] as const)('keeps the connected App through $renewal', async ({ entry }) => {
        vi.stubGlobal('__TAURI_INTERNALS__', undefined);
        const installedBrowser = await installBrowserRuntimeForTests({ url: 'https://vault-renewal-app.test' });
        browser = installedBrowser;
        const accountId = 'vault-renewal-account';
        const serverUrl = `https://vault-renewal-home-${entry}.example.test`;
        const signInId = 'vault-renewal-sign-in';
        const credential = (expiresAtSeconds: number, salt: string) => ({
            token: createAccountTokenForTests(accountId, {
                currentAccount: true, signInId, expiresAtSeconds,
            }),
            refreshCredential: 'hpr1.' + signInId + '.' + salt.repeat(43),
        });
        const original = credential(ACCOUNT_TOKEN_FOR_TESTS_EXPIRES_AT_SECONDS, 'A');
        const vaultSuccessor = credential(Math.floor(Date.now() / 1000) + 60, 'B');
        const localSuccessor = credential(ACCOUNT_TOKEN_FOR_TESTS_EXPIRES_AT_SECONDS + 120, 'C');
        const originalDial = createDeferred<unknown>();
        installDisconnectedServerSocketBoundary((socket, socketUrl) => {
            if (socketUrl !== serverUrl) return;
            configureConnectedServerSocketBoundary(socket);
            const connect = socket.connect;
            socket.connect = () => {
                if (typeof socket.auth === 'object') originalDial.resolve(socket.auth?.token);
                return connect();
            };
        });
        releases.add(() => installDisconnectedServerSocketBoundary());
        const cold = entry === 'cold-retry';
        const serverId = await homes.addHome({
            name: 'Vault renewal Home', serverUrl, accountId, credentials: original, active: false,
            persistCredentials: !cold,
        });
        const { apiSocket } = await import('@/sync/api/session/apiSocket');
        const { refreshStoredCredentialsForServer } = await import('@/auth/storage/refreshStoredCredentials');
        const { readBoundServerCredentials, resolveServerCredentialAccountScope } = await import('@/sync/domains/scope/serverCredentialAccountScope');
        const statuses: string[] = [];
        subscriptions.add(apiSocket.onStatusChange(status => statuses.push(status)));
        const home = { serverId, serverUrl, accountId, credentials: original };
        if (cold) {
            const boot = await readColdBootHomeFromVault(home, installedBrowser.storage);
            await connection.restoreConnectionToActiveServer(boot.credentials);
        } else {
            await restoreHome(home);
        }
        await expect(originalDial.promise).resolves.toBe(original.token);
        await vi.waitFor(() => expect(statuses.at(-1)).toBe('connected'));
        const statusCount = statuses.length;
        const credentialKey = Object.keys(installedBrowser.storage).find(key => key.startsWith('auth_credentials')
            && installedBrowser.storage.getItem(key)?.includes(original.token));
        if (!credentialKey) throw new Error('The active Home credential was not persisted');
        // Another browser realm commits the issued refresh result without notifying this App's credential listeners.
        installedBrowser.storage.setItem(credentialKey, JSON.stringify(vaultSuccessor));
        homes.answer(serverId, ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1, {
            select: input => {
                expect(input).toEqual({ refreshCredential: vaultSuccessor.refreshCredential });
                return { body: localSuccessor };
            },
        });
        if (entry === 'projection') {
            const projection = await resolveServerCredentialAccountScope(serverId);
            if (projection.kind !== 'bound') throw new Error('The Home credential did not bind after the vault observation');
            expect(readBoundServerCredentials(projection)?.token).toBe(vaultSuccessor.token);
            await expect(refreshStoredCredentialsForServer({ serverUrl, serverId, credentials: vaultSuccessor, force: true }))
                .resolves.toEqual(localSuccessor);
        } else {
            // Retry resolves and refreshes the vault credential before its deliberate socket restart.
            await expect(connection.resolveCredentialsForActiveServer(runtime.getActiveServerSnapshot())).resolves.toEqual(localSuccessor);
        }
        expect.soft(statuses.slice(statusCount)).toEqual([]);
        expect.soft(statuses.at(-1)).toBe('connected');

        const path = '/v2/cursor?vault-renewal=1';
        homes.answer(serverId, path, { select: (_input, request) =>
            new Headers(request.init?.headers).get('authorization') === 'Bearer ' + localSuccessor.token
                ? { body: { cursor: 'retained' } }
                : { status: 401, body: { error: 'invalid_token' } } });
        await expect(apiSocket.request(path, { cache: 'no-store' }, { retry: 'none' })).resolves.toMatchObject({ status: 200 });
        expect(homes.requestsFor(path).map(request => request.token)).toEqual([localSuccessor.token]);
        expect(homes.requestsFor(ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1)).toHaveLength(1);
    });

    it.each([
        { transition: 'an observed renewal after the boot read', credentialChange: 'renewed' },
        { transition: 'an observed sign-out after the boot read', credentialChange: 'signed-out' },
        { transition: 'an observed sign-out after restore and before first paint', credentialChange: 'late-sign-out' },
        { transition: 'an observed same-sign-in renewal after restore and before first paint', credentialChange: 'late-renewal' },
        { transition: 'focus moves before the addressed credential reaches boot', credentialChange: 'focus-moved' },
        { transition: 'a newer vault bearer read by boot', credentialChange: 'newer-vault-read' },
    ] as const)('settles cold Home restore after $transition without reusing a retired bearer', async ({ credentialChange }) => {
        vi.stubGlobal('__TAURI_INTERNALS__', undefined);
        const installedBrowser = await installBrowserRuntimeForTests({ url: 'https://cold-restore-prepared-app.test' });
        browser = installedBrowser;
        const accountId = 'cold-restore-prepared-account';
        const serverUrl = `https://cold-restore-prepared-${credentialChange}.example.test`;
        const signInId = 'cold-restore-prepared-sign-in';
        const tokenOptions = { currentAccount: true, signInId } as const;
        const original = {
            token: createAccountTokenForTests(accountId, tokenOptions),
            refreshCredential: 'hpr1.' + signInId + '.' + 'A'.repeat(43),
            encryption: { publicKey: 'public', machineKey: 'machine' },
            custody: 'historical' as const,
        };
        const renewed = {
            ...original,
            token: createAccountTokenForTests(accountId, {
                ...tokenOptions, expiresAtSeconds: ACCOUNT_TOKEN_FOR_TESTS_EXPIRES_AT_SECONDS + 60,
            }),
            refreshCredential: 'hpr1.' + signInId + '.' + 'B'.repeat(43),
        };
        const serverId = await homes.addHome({
            name: 'Cold restore prepared Home', serverUrl, accountId, credentials: original,
            active: false, persistCredentials: false,
        });
        const key = await seedColdBootHomeVault({ serverId, serverUrl, accountId, credentials: original }, installedBrowser.storage);
        const { readBoundServerCredentials, resolveServerCredentialAccountScope } = await import('@/sync/domains/scope/serverCredentialAccountScope');
        const priorScope = await resolveServerCredentialAccountScope(serverId);
        if (priorScope.kind !== 'bound') throw new Error('The saved Home did not bind');
        expect(readBoundServerCredentials(priorScope)?.token === original.token).toBe(true);

        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const { resolveBootCredentials } = await import('@/boot/resolveBootCredentials');
        const { runAppBootSequence } = await import('@/boot/runAppBootSequence');
        const { refreshStoredCredentialsForServer } = await import('@/auth/storage/refreshStoredCredentials');
        const currentnessPath = '/v1/account/encryption/currentness';
        homes.answer(serverId, currentnessPath, { body: createPlainAccountEncryptionCurrentnessFixture() });

        if (credentialChange === 'newer-vault-read') {
            // A sibling changed the vault without notifying this realm. Its previous observation
            // still says A when boot starts its actual read of B.
            installedBrowser.storage.setItem(key, JSON.stringify(renewed));
            expect(readBoundServerCredentials(priorScope)?.token === original.token).toBe(true);
        }

        const nextHome = credentialChange === 'focus-moved'
            ? await addHome('cold-restore-next-focus', null)
            : null;
        const resolvedCredential = createDeferred<Awaited<ReturnType<typeof resolveBootCredentials>>>();
        const releaseWarmCache = createDeferred<void>();
        const releaseTranslations = createDeferred<void>();
        const restoreAttempts: Promise<void>[] = [];
        const readyStates: import('@/boot/runAppBootSequence').AppBootReadyState[] = [];
        const boot = runAppBootSequence({
            loadFonts: async () => {},
            sodiumReady: Promise.resolve(),
            resolveCredentials: async receivePrepared => {
                const credentials = await resolveBootCredentials('web', undefined, receivePrepared);
                if (nextHome) await selectHome(nextHome);
                resolvedCredential.resolve(credentials);
                return credentials;
            },
            prepareWarmCache: () => releaseWarmCache.promise,
            waitForWarmCache: true,
            prepareSessionDrafts: async () => {},
            prepareTranslations: () => releaseTranslations.promise,
            restoreSync: (...args) => {
                const attempt = connection.restoreConnectionToActiveServer(...args);
                restoreAttempts.push(attempt);
                return attempt;
            },
            onReady: state => { readyStates.push(state); },
        });
        try {
            const credential = await Promise.race([
                resolvedCredential.promise,
                boot.then(() => { throw new Error('Boot completed without reading the Home credential'); }),
            ]);
            expect(credential?.token === (credentialChange === 'newer-vault-read' ? renewed.token : original.token)).toBe(true);
            expect(restoreAttempts).toHaveLength(0);

            const renew = async () => {
                homes.answer(serverId, ACCOUNT_REFRESH_CREDENTIAL_HTTP_PATH_V1, {
                    body: { token: renewed.token, refreshCredential: renewed.refreshCredential },
                });
                const committed = await refreshStoredCredentialsForServer({
                    serverId, serverUrl, credentials: original, force: true,
                });
                expect(committed?.token === renewed.token).toBe(true);
                expect(readBoundServerCredentials(priorScope)?.token === renewed.token).toBe(true);
            };
            if (credentialChange === 'late-sign-out' || credentialChange === 'late-renewal') {
                releaseWarmCache.resolve();
                await waitForHomeGovernance(() => expect(restoreAttempts).toHaveLength(1));
                await restoreAttempts[0];
                const liveScope = { serverId, accountId };
                expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
                expect(scope.getActiveServerAccountScope()).toEqual(liveScope);
                expect(homes.requestsFor(currentnessPath)[0]?.token === original.token).toBe(true);
                expect(readyStates).toHaveLength(0);

                const signsOut = credentialChange === 'late-sign-out';
                if (signsOut) {
                    expect(await TokenStorage.removeCredentialsForServerUrl(serverUrl, { serverId })).toBe(true);
                } else {
                    await renew();
                }
                expect.soft(connection.isAppliedActiveServerRuntimeAvailable()).toBe(!signsOut);
                expect.soft(scope.getActiveServerAccountScope()).toEqual(signsOut ? null : liveScope);

                const requestsBeforeReady = homes.requests.length;
                releaseTranslations.resolve();
                await boot;
                expect(readyStates).toEqual([{ credentials: signsOut ? null : renewed }]);
                expect(homes.requests.slice(requestsBeforeReady).some(request => request.token === original.token)).toBe(false);
                return;
            }

            if (credentialChange === 'renewed') {
                await renew();
            } else if (credentialChange === 'signed-out') {
                expect(await TokenStorage.removeCredentialsForServerUrl(serverUrl, { serverId })).toBe(true);
                expect(readBoundServerCredentials(priorScope)).toBeUndefined();
            }

            releaseWarmCache.resolve();
            releaseTranslations.resolve();
            await boot;
            const outcomes = await Promise.allSettled(restoreAttempts);
            expect(readyStates).toHaveLength(1);
            if (credentialChange === 'signed-out' || credentialChange === 'focus-moved') {
                expect.soft(readyStates[0]?.credentials).toBeNull();
                expect.soft(scope.getActiveServerAccountScope()).toBeNull();
                expect.soft(homes.requestsFor(currentnessPath).length).toBe(0);
            } else {
                expect.soft(readyStates[0]?.credentials?.token === renewed.token).toBe(true);
                expect(outcomes.map(outcome => outcome.status)).toEqual(['fulfilled']);
                expect.soft(homes.requestsFor(currentnessPath)[0]?.token === renewed.token).toBe(true);
                expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
            }
            expect(homes.requests.some(request => request.serverUrl === serverUrl && request.token === original.token)).toBe(false);
        } finally {
            releaseWarmCache.resolve();
            releaseTranslations.resolve();
            await boot.catch(() => undefined);
            await Promise.allSettled(restoreAttempts);
        }
    });

    it('uses the mounted renewal before the first socket during cold Home restore', async () => {
        vi.stubGlobal('__TAURI_INTERNALS__', undefined);
        const installedBrowser = await installBrowserRuntimeForTests({ url: 'https://cold-restore-app.test' });
        browser = installedBrowser;
        const accountId = 'cold-restore-account';
        const serverUrl = 'https://cold-restore-renewal-home.example.test';
        const serverIdentityId = 'srv_cold_restore_renewal';
        const signInId = 'cold-restore-sign-in';
        const tokenOptions = { currentAccount: true, signInId } as const;
        const original = {
            token: createAccountTokenForTests(accountId, tokenOptions),
            refreshCredential: 'hpr1.' + signInId + '.' + 'A'.repeat(43),
            encryption: { publicKey: 'public', machineKey: 'machine' },
            custody: 'historical' as const,
        };
        const renewed = {
            ...original,
            token: createAccountTokenForTests(accountId, {
                ...tokenOptions, expiresAtSeconds: ACCOUNT_TOKEN_FOR_TESTS_EXPIRES_AT_SECONDS + 60,
            }),
            refreshCredential: 'hpr1.' + signInId + '.' + 'B'.repeat(43),
        };
        const dials: unknown[] = [];
        installDisconnectedServerSocketBoundary((socket, socketUrl) => {
            if (socketUrl !== serverUrl) return;
            configureConnectedServerSocketBoundary(socket);
            const connect = socket.connect;
            socket.connect = () => {
                if (typeof socket.auth === 'object') dials.push(socket.auth?.token);
                return connect();
            };
        });
        releases.add(() => installDisconnectedServerSocketBoundary());
        const serverId = await homes.addHome({
            name: 'Cold restore renewal Home', serverUrl, accountId, credentials: original,
            serverIdentityId, active: false, persistCredentials: false,
        });
        const boot = await readColdBootHomeFromVault({ serverId, serverUrl, accountId, credentials: original }, installedBrowser.storage);
        // A saved identity without a descriptor must finish authenticated discovery
        // before opening Account encryption. Keep the existing HTTPS address in the answer.
        const enteredDiscovery = createDeferred<void>();
        const releaseDiscovery = createDeferred<void>();
        const features = createRootLayoutFeaturesResponse({ capabilities: { serverIdentity: { serverIdentityId } } });
        homes.answer(serverId, '/v1/features/authenticated', {
            select: async () => {
                enteredDiscovery.resolve();
                await releaseDiscovery.promise;
                return { body: features };
            },
        });
        const currentnessPath = '/v1/account/encryption/currentness';
        const currentnessRequests: Array<{ beforeDial: boolean; usesRenewedBearer: boolean }> = [];
        homes.answer(serverId, currentnessPath, {
            select: (_input, request) => {
                currentnessRequests.push({
                    beforeDial: dials.length === 0,
                    usesRenewedBearer: new Headers(request.init?.headers).get('authorization') === 'Bearer ' + renewed.token,
                });
                return { body: createPlainAccountEncryptionCurrentnessFixture() };
            },
        });
        const { AuthProvider, setCurrentAuth } = await import('@/auth/context/AuthContext');
        const { useServerCredentialAccountScopeBinding } = await import('@/sync/domains/scope/useServerCredentialAccountScopes');
        const { renderScreen } = await import('@/dev/testkit');
        const { apiSocket } = await import('@/sync/api/session/apiSocket');
        let binding: ReturnType<typeof useServerCredentialAccountScopeBinding>['binding'] = null;
        function MountedHome() {
            binding = useServerCredentialAccountScopeBinding(serverId).binding;
            return null;
        }
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        const restore = connection.restoreConnectionToActiveServer(boot.credentials);
        try {
            await Promise.race([
                enteredDiscovery.promise,
                restore.then(() => { throw new Error('Home restore completed before authenticated discovery was requested'); }),
            ]);
            // Another tab renews while the App shell mounts and resolves this Home's credential.
            installedBrowser.storage.setItem(boot.key, JSON.stringify(renewed));
            screen = await renderScreen(createElement(AuthProvider, {
                initialCredentials: boot.credentials, children: createElement(MountedHome),
            }));
            await waitForHomeGovernance(() => {
                expect(binding?.isCurrent()).toBe(true);
                expect(binding?.scope.accountId).toBe(accountId);
            });
            expect(dials.length).toBe(0);
            expect(homes.requestsFor(currentnessPath).length).toBe(0);
            releaseDiscovery.resolve();
            await restore;
            expect(currentnessRequests[0]).toEqual({ beforeDial: true, usesRenewedBearer: true });
            await vi.waitFor(() => expect(dials.length).toBeGreaterThan(0));
            expect(dials[0] === renewed.token).toBe(true);
            const path = '/v2/cursor?cold-restore-renewal=1';
            homes.answer(serverId, path, { select: (_input, request) =>
                new Headers(request.init?.headers).get('authorization') === 'Bearer ' + renewed.token
                    ? { body: { cursor: 'renewed' } }
                    : { status: 401, body: { error: 'invalid_token' } } });
            await expect(apiSocket.request(path, { cache: 'no-store' }, { retry: 'none' })).resolves.toMatchObject({ status: 200 });
            expect(homes.requestsFor(path).map(request => request.token === renewed.token)).toEqual([true]);
        } finally {
            releaseDiscovery.resolve();
            await restore.catch(() => undefined);
            await screen?.unmount();
            setCurrentAuth(null);
        }
    });

    it.each([
        { entry: 'read', successor: 'same-sign-in' },
        { entry: 'read', successor: 'fresh-sign-in' },
        { entry: 'currentness', successor: 'fresh-sign-in' },
        { entry: 'prepared', successor: 'fresh-sign-in' },
        { entry: 'admission', successor: 'fresh-sign-in' },
        { entry: 'preflight', successor: 'fresh-sign-in' },
        { entry: 'read', successor: 'verified-exchange' },
        { entry: 'read', successor: 'local-fresh-sign-in' },
        { entry: 'currentness', successor: 'same-sign-in' },
        { entry: 'settings-write', successor: 'same-sign-in' },
        { entry: 'settings-write', successor: 'fresh-sign-in' },
        { entry: 'prepared-currentness', successor: 'same-sign-in' },
    ] as const)('checks Action $entry continuity for $successor', async ({ entry, successor }) => {
        vi.stubGlobal('__TAURI_INTERNALS__', undefined);
        const installedBrowser = await installBrowserRuntimeForTests({ url: 'https://action-storage.test' });
        browser = installedBrowser;
        const accountId = 'action-continuity-account';
        const serverUrl = `https://action-${entry}-${successor}.example.test`;
        const serverIdentityId = 'srv_action_continuity_' + entry + '_' + successor;
        const options = successor === 'same-sign-in' ? { currentAccount: true, signInId: 'original' }
            : successor === 'verified-exchange' ? { currentAccount: true }
            : entry === 'preflight' ? { expiresAtSeconds: Math.floor(Date.now() / 1000) + 60 } : undefined;
        const credentials = {
            token: createAccountTokenForTests(accountId, options),
            ...(successor === 'verified-exchange' ? {
                secret: encodeBase64(new Uint8Array(32).fill(17)),
            } : {}),
        };
        const renewed = {
            ...credentials,
            token: createAccountTokenForTests(accountId, { currentAccount: true,
                signInId: successor === 'same-sign-in' ? 'original' : 'successor',
                expiresAtSeconds: ACCOUNT_TOKEN_FOR_TESTS_EXPIRES_AT_SECONDS + 60 }),
        };
        const serverId = await homes.addHome({
            name: 'Action continuity Home', serverUrl, serverIdentityId, accountId, credentials, active: false,
            accountEncryptionMode: successor === 'verified-exchange' ? 'e2ee' : 'plain',
        });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const action = await captureLazyActionAccountContext(serverId);
        subscriptions.add(action.dispose);

        if (successor === 'verified-exchange') {
            homes.answer(serverId, '/v1/account/encryption/currentness', {
                body: createAccountEncryptionCurrentnessFixtureForCredentials(credentials),
            });
            const { keyChallengeV2Fixture } = await import('@/dev/testkit/fixtures/authChallengeFixtures');
            homes.answer(serverId, '/v1/features', { body: createRootLayoutFeaturesResponse({
                capabilities: { serverIdentity: { serverIdentityId }, auth: { keyChallenge: { v2: true } } },
            }) });
            homes.answer(serverId, 'POST /v1/auth/challenge', {
                body: keyChallengeV2Fixture({ audience: { origin: serverUrl, serverIdentityId } }),
            });
            homes.answer(serverId, 'POST /v1/auth', { body: { token: renewed.token } });
        } else if (successor === 'local-fresh-sign-in') {
            const { TokenStorage } = await import('@/auth/storage/tokenStorage');
            expect(await TokenStorage.setCredentialsForServerUrl(serverUrl, { serverId }, renewed)).toBe(true);
        } else {
            if (entry === 'prepared' || entry === 'prepared-currentness') action.dispose();
            const { storage: browserStorage } = installedBrowser;
            const credentialKeys = Object.keys(browserStorage).filter(key => key.startsWith('auth_credentials')
                && browserStorage.getItem(key)?.includes(credentials.token));
            expect(credentialKeys).toHaveLength(1);
            browserStorage.setItem(credentialKeys[0]!, JSON.stringify(renewed));
            const { TokenStorage } = await import('@/auth/storage/tokenStorage');
            expect((await TokenStorage.getCredentialsForServerUrl(serverUrl, { serverId }))?.token === renewed.token).toBe(true);
        }

        const settingsWrite = entry === 'settings-write';
        const readsCurrentness = entry === 'currentness' || entry === 'prepared-currentness' || settingsWrite;
        const path = readsCurrentness ? '/v1/account/encryption/currentness' : '/v2/cursor?action-continuity=1';
        homes.answer(serverId, path, {
            select: (_input, request) => new Headers(request.init?.headers).get('authorization') === 'Bearer ' + renewed.token
                ? { body: readsCurrentness ? createPlainAccountEncryptionCurrentnessFixture() : { cursor: 'renewed' } }
                : { status: 401, body: { error: 'invalid_token' } },
        });
        const request = () => action.request(path,
            { method: entry === 'preflight' ? 'POST' : 'GET', cache: 'no-store' }, { retry: 'none' });
        if (settingsWrite) {
            const settingsPath = '/v2/account/settings';
            let committed: unknown;
            homes.answer(serverId, 'GET ' + settingsPath, {
                select: (_input, request) => new Headers(request.init?.headers).get('authorization') === 'Bearer ' + renewed.token
                    ? { body: { content: { t: 'plain', v: {} }, version: 7 } }
                    : { status: 401, body: { error: 'invalid_token' } },
            });
            homes.answer(serverId, 'POST ' + settingsPath, {
                select: (input, request) => {
                    if (new Headers(request.init?.headers).get('authorization') !== 'Bearer ' + renewed.token) {
                        return { status: 401, body: { error: 'invalid_token' } };
                    }
                    committed = input;
                    return { body: { success: true, version: 8 } };
                },
            });
            const write = action.mutateRawSettings(raw => ({ ...raw, analyticsOptOut: true }));
            if (successor === 'same-sign-in') {
                await expect.soft(write).resolves.toMatchObject({ status: 'applied', settingsVersion: 8 });
                expect.soft(committed).toMatchObject({ content: { t: 'plain', v: { analyticsOptOut: true } }, expectedVersion: 7 });
            } else {
                await expect.soft(write).rejects.toMatchObject({ code: 'action_account_scope_changed' });
                expect.soft(committed).toBeUndefined();
            }
            expect.soft(homes.requestsFor(settingsPath).filter(({ method }) => method === 'POST')
                .map(({ token }) => token === renewed.token)).toEqual(successor === 'same-sign-in' ? [true] : []);
        } else if (entry === 'admission') {
            const nextAction = await captureLazyActionAccountContext(serverId);
            subscriptions.add(nextAction.dispose);
            expect.soft(action.accountLifetime.isCurrent()).toBe(false);
            await expect.soft(request()).rejects.toMatchObject({ code: 'action_account_scope_changed' });
            await expect.soft(nextAction.request(path, { cache: 'no-store' }, { retry: 'none' }))
                .resolves.toMatchObject({ status: 200 });
        } else if (successor === 'fresh-sign-in' || successor === 'local-fresh-sign-in') {
            const operation = entry === 'prepared' ? action.runPrepared(request)
                : entry === 'currentness' ? action.resolveAccountMode() : request();
            await expect.soft(operation).rejects.toMatchObject({ code: 'action_account_scope_changed' });
        } else if (entry === 'currentness') {
            const settingsPath = '/v2/account/settings';
            homes.answer(serverId, settingsPath, {
                select: (_input, request) => new Headers(request.init?.headers).get('authorization') === 'Bearer ' + renewed.token
                    ? { body: { content: { t: 'plain', v: {} }, version: 7 } }
                    : { status: 401, body: { error: 'invalid_token' } },
            });
            await expect.soft(action.readRawSettingsSnapshot()).resolves.toEqual({ raw: {}, version: 7 });
            expect.soft(homes.requestsFor(settingsPath).map(({ token }) => token === renewed.token)).toEqual([true]);
        } else if (entry === 'prepared-currentness') {
            await expect.soft(action.runPrepared(() => action.resolveAccountMode())).resolves.toBe('plain');
        } else {
            await expect.soft(request()).resolves.toMatchObject({ status: 200 });
            await expect.soft(request()).resolves.toMatchObject({ status: 200 });
        }
        const observed = homes.requestsFor(path).map(({ token }) =>
            token === credentials.token ? 'original' : token === renewed.token ? 'successor' : 'unexpected');
        // The one-shot write resolves currentness on admission and again before sealing the changed settings.
        const expected = entry === 'admission' || entry === 'prepared-currentness' ? ['successor']
            : successor === 'local-fresh-sign-in' || entry === 'prepared' || entry === 'preflight' ? []
                : successor === 'fresh-sign-in' ? ['original']
                    : readsCurrentness && !settingsWrite ? ['original', 'successor'] : ['original', 'successor', 'successor'];
        expect(observed).toEqual(expected);
        const exchanges = homes.requestsFor('/v1/auth').filter(request => request.serverId === serverId);
        expect(exchanges).toHaveLength(successor === 'verified-exchange' ? 1 : 0);
        expect(exchanges.every(request => request.token === credentials.token)).toBe(true);
    });

    async function prepareFocusedActionExchange(label: string, options: {
        keyChallenge?: boolean;
        redeemAfter?: Promise<void>;
        teamsEnabled?: true;
    } = {}) {
        vi.stubGlobal('__TAURI_INTERNALS__', undefined);
        browser = await installBrowserRuntimeForTests({ url: 'https://mounted-action-exchange.test' });
        const { keyChallengeV2Fixture } = await import('@/dev/testkit/fixtures/authChallengeFixtures');
        const { KeyChallengeV2AuthRequestSchema } = await import('@happier-dev/protocol/auth/keyChallenge');
        const accountId = 'mounted-action-' + label;
        const serverUrl = 'https://mounted-action-' + label + '.example.test';
        const serverIdentityId = 'srv_mounted_action_' + label.replaceAll('-', '_');
        const credentials = {
            token: createAccountTokenForTests(accountId),
            secret: encodeBase64(new Uint8Array(32).fill(17)),
        };
        const successor = createAccountTokenForTests(accountId, { currentAccount: true, signInId: 'exchanged' });
        const { addSealingAccountHomeForTests } = await import('@/dev/testkit/harness/accountResourceRecipient');
        const { serverId } = await addSealingAccountHomeForTests(homes, {
            name: 'Mounted legacy Home', serverUrl, serverIdentityId, accountId, credentials, active: false,
        });
        homes.answer(serverId, '/v1/features', { body: createRootLayoutFeaturesResponse({
            capabilities: { serverIdentity: { serverIdentityId }, auth: { keyChallenge: { v2: options.keyChallenge !== false } } },
            ...(options.teamsEnabled ? { features: { teams: { enabled: true } } } : {}),
        }) });
        const challenge = keyChallengeV2Fixture({ audience: { origin: serverUrl, serverIdentityId } });
        homes.answer(serverId, 'POST /v1/auth/challenge', { body: challenge });
        homes.answer(serverId, 'POST /v1/auth', { select: (input, request) => {
            const proof = KeyChallengeV2AuthRequestSchema.safeParse(input);
            if (!proof.success || proof.data.challengeId !== challenge.challengeId
                || proof.data.expectedAccountId !== accountId || !proof.data.requireExistingAccount
                || new Headers(request.init?.headers).get('authorization') !== 'Bearer ' + credentials.token) {
                return { status: 401, body: { error: 'invalid_key_challenge' } };
            }
            return { body: { token: successor }, respondAfter: options.redeemAfter };
        } });
        await selectHome({ serverId, serverUrl, accountId, credentials });
        return { serverId, serverUrl, accountId, credentials, successor };
    }

    it('continues captured Action transport through the focused pre-marker key exchange', async () => {
        const { AuthProvider, getCurrentAuth, setCurrentAuth } = await import('@/auth/context/AuthContext');
        const { renderScreen } = await import('@/dev/testkit/render/renderScreen');
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const exchange = createDeferred<void>();
        const { serverId, serverUrl, credentials, successor } = await prepareFocusedActionExchange('transport', {
            redeemAfter: exchange.promise,
        });
        const action = await captureLazyActionAccountContext(serverId);
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            expect(await action.resolveAccountMode()).toBe('e2ee');
            screen = await renderScreen(createElement(AuthProvider, { initialCredentials: credentials, children: null }));
            await waitForHomeGovernance(() => expect(homes.requestsFor('/v1/auth')).toHaveLength(1));
            expect(connection.isAppliedActiveServerCredentialAdmitted(serverId, credentials)).toBe(true);
            expect(getCurrentAuth()?.credentials?.token === credentials.token).toBe(true);
            const availability: boolean[] = [];
            subscriptions.add(connection.subscribeAppliedActiveServerRuntimeAvailability(available => availability.push(available)));

            exchange.resolve();
            await waitForHomeGovernance(() => expect(
                connection.isAppliedActiveServerCredentialAdmitted(serverId, { ...credentials, token: successor }),
            ).toBe(true));
            const stored = await TokenStorage.getCredentialsForServerUrl(serverUrl, { serverId });
            expect(stored?.token === successor).toBe(true);
            await waitForHomeGovernance(() => {
                expect(getCurrentAuth()?.credentials?.token === successor).toBe(true);
            });
            expect.soft(action.accountLifetime.isCurrent()).toBe(true);

            const path = '/v1/account/encryption?action-continuation=1';
            const unrelated = 'unrelated-explicit-proof';
            homes.answer(serverId, path, { select: (_input, request) =>
                new Headers(request.init?.headers).get('authorization') === 'Bearer ' + unrelated
                    ? { status: 401, body: { error: 'invalid_token' } }
                    : { body: { mode: 'e2ee' } },
            });
            const inherited = { headers: { Authorization: 'Bearer ' + credentials.token } };
            const options = { includeAuth: false, retry: 'none' } as const;
            await expect.soft(action.request(path, undefined, { retry: 'none' })).resolves.toMatchObject({ status: 200 });
            await expect.soft(action.request(path, inherited, options)).resolves.toMatchObject({ status: 200 });
            await expect.soft(action.requestHomeAction(path, inherited, options, async response => response.status)).resolves.toBe(200);
            await expect.soft(action.request(path, { headers: { Authorization: 'Bearer ' + unrelated } }, options))
                .resolves.toMatchObject({ status: 401 });
            expect(homes.requestsFor(path).map(({ token }) => token === credentials.token ? 'original'
                : token === successor ? 'successor' : token === unrelated ? 'unrelated' : 'unexpected'))
                .toEqual(['successor', 'successor', 'original', 'unrelated']);
            expect(homes.requestsFor('/v1/auth/challenge')).toHaveLength(1);
            expect(homes.requestsFor('/v1/auth')).toHaveLength(1);
            expect(availability).toEqual([]);
        } finally {
            exchange.resolve();
            await screen?.unmount();
            setCurrentAuth(null);
            action.dispose();
        }
    });

    it.each([
        'verified exchange', 'projection retry after exchange', 'sign-out after projection retry',
        'fresh sign-in', 'replacement key', 'different author Home', 'different captured Home', 'caller abort', 'author unmount',
    ] as const)('settles an in-flight mounted Artifact Action across %s', async (transition) => {
        const { AuthProvider, getCurrentAuth, setCurrentAuth } = await import('@/auth/context/AuthContext');
        const { invalidateAccountEncryptionModeCache } = await import('@/sync/api/account/apiAccountEncryptionMode');
        const { useServerCredentialAccountScopeBinding } = await import('@/sync/domains/scope/useServerCredentialAccountScopes');
        const { useMountedActionExecution } = await import('@/components/approvals/useMountedActionExecution');
        const { resolveServerProfileScopeIdForIdentifier } = await import('@/sync/domains/server/serverProfiles');
        const { TokenStorage, subscribeHomeCredentialMutations } = await import('@/auth/storage/tokenStorage');
        const { retryServerCredentialAccountScope } = await import('@/sync/domains/scope/serverCredentialAccountScope');
        const { act, renderScreen } = await import('@/dev/testkit');
        const retriesProjection = transition === 'projection retry after exchange' || transition === 'sign-out after projection retry';
        const isExchange = transition === 'verified exchange' || retriesProjection;
        const keepsInvocation = isExchange && transition !== 'sign-out after projection retry';
        const exchange = createDeferred<void>();
        const { serverId, serverUrl, accountId, credentials, successor } = await prepareFocusedActionExchange(
            transition.toLowerCase().replaceAll(' ', '-'),
            { keyChallenge: isExchange, redeemAfter: exchange.promise },
        );
        const authorScope = { serverId: resolveServerProfileScopeIdForIdentifier(serverId), accountId };
        const capturesBinding = transition === 'different captured Home';
        const nextHome = transition === 'different author Home' || capturesBinding ? await addHome('different-mounted-author-home') : null;
        const nextAuthorScope = nextHome?.accountId ? {
            serverId: resolveServerProfileScopeIdForIdentifier(nextHome.serverId), accountId: nextHome.accountId,
        } : null;
        let mounted: ReturnType<typeof useMountedActionExecution> | undefined;
        let captured: ReturnType<typeof useServerCredentialAccountScopeBinding>['binding'] = null;
        let navigateAuthor: ((scope: typeof authorScope | null) => void) | undefined;
        function Author({ scope }: { scope: typeof authorScope }) {
            captured = useServerCredentialAccountScopeBinding(capturesBinding ? scope.serverId : null).binding;
            mounted = useMountedActionExecution(capturesBinding ? null : scope);
            return null;
        }
        function AuthorHost() {
            const [scope, setScope] = useState<typeof authorScope | null>(authorScope);
            navigateAuthor = setScope;
            return scope ? createElement(Author, { scope }) : null;
        }
        const screen = await renderScreen(createElement(AuthProvider, {
            initialCredentials: credentials, children: createElement(AuthorHost),
        }));
        const releaseCurrentness = createDeferred<void>();
        const caller = new AbortController();
        let restoreStorage: (() => void) | undefined;
        let pending: ReturnType<ReturnType<typeof useMountedActionExecution>['executeForPresentation']> | undefined;
        try {
            const original = await waitForHomeGovernance(() => {
                const binding = capturesBinding ? captured : mounted?.binding;
                if (!mounted || !binding?.isCurrent()) throw new Error('Action scope is not ready');
                expect(homes.requestsFor('/v1/auth')).toHaveLength(isExchange ? 1 : 0);
                expect(getCurrentAuth()?.credentials?.token === credentials.token).toBe(true);
                expect(binding.scope).toEqual(authorScope);
                return { mounted, binding };
            });

            const currentnessPath = '/v1/account/encryption/currentness';
            let currentness = createAccountEncryptionCurrentnessFixtureForCredentials(credentials);
            let holdOriginalCurrentness = true;
            let heldOriginalCurrentness = false;
            homes.answer(serverId, currentnessPath, { select: (_input, request) => {
                if (!holdOriginalCurrentness
                    || new Headers(request.init?.headers).get('authorization') !== 'Bearer ' + credentials.token) {
                    return { body: currentness };
                }
                heldOriginalCurrentness = true;
                return { body: currentness, respondAfter: releaseCurrentness.promise };
            } });
            const artifactId = 'absent-mounted-action-artifact';
            const artifactPath = '/v1/artifacts/read';
            const artifactReads = () => homes.requestsFor(artifactPath).filter(({ input }) => {
                const demand = ArtifactReadBatchInputV1Schema.safeParse(input);
                return demand.success && demand.data.artifactIds.includes(artifactId);
            });
            const operation = { signal: caller.signal };
            const originalReader = isExchange ? original.mounted.getSignal() : undefined;
            // Home boot may already have admitted a witness. Withdraw it so the mounted Action
            // has a real currentness read to hold before it reaches the Artifact endpoint.
            invalidateAccountEncryptionModeCache({ serverId });
            pending = capturesBinding ? original.mounted.executeCaptured(original.binding, 'artifact.get', { artifactId }, operation)
                : keepsInvocation ? original.mounted.executeForPresentation('artifact.get', { artifactId }, operation)
                    : original.mounted.execute('artifact.get', { artifactId }, operation);
            let earlySettlement: { result: unknown } | { error: unknown } | undefined;
            void pending.then(
                result => { earlySettlement = { result }; },
                error => { earlySettlement = { error }; },
            );
            await waitForHomeGovernance(() => expect(heldOriginalCurrentness || earlySettlement !== undefined).toBe(true));
            expect(earlySettlement).toBeUndefined();
            expect(heldOriginalCurrentness).toBe(true);
            expect(artifactReads()).toHaveLength(0);

            expect(original.binding.isCurrent()).toBe(true);
            switch (transition) {
                case 'projection retry after exchange':
                case 'sign-out after projection retry': {
                    if (!browser) throw new Error('Browser storage is not installed');
                    const storage = browser.storage;
                    const credentialKey = Array.from({ length: storage.length }, (_, index) => storage.key(index))
                        .find(key => key !== null && storage.getItem(key)?.includes(credentials.token));
                    if (!credentialKey) throw new Error('The original sign-in was not persisted');
                    let unavailable = false;
                    const unsubscribe = subscribeHomeCredentialMutations(event => {
                        if (event.kind === 'credentials_set' && event.credentials?.token === successor) unavailable = true;
                    });
                    const prototype: Storage = Object.getPrototypeOf(storage);
                    const originalGetItem = prototype.getItem;
                    const getItem = vi.spyOn(prototype, 'getItem').mockImplementation(function (this: Storage, key) {
                        if (unavailable && key === credentialKey) throw new Error('Browser credential storage unavailable');
                        return originalGetItem.call(this, key);
                    });
                    restoreStorage = () => { unsubscribe(); getItem.mockRestore(); };
                    exchange.resolve();
                    await waitForHomeGovernance(() => {
                        expect(mounted?.resolution.kind).toBe('unavailable');
                        expect(originalReader?.aborted).toBe(true);
                    });
                    restoreStorage();
                    restoreStorage = undefined;
                    await act(async () => retryServerCredentialAccountScope(serverId));
                    await waitForHomeGovernance(() => expect(mounted?.ready).toBe(true));
                    if (transition === 'sign-out after projection retry') {
                        await act(async () => { await TokenStorage.removeCredentialsForServerUrl(serverUrl, { serverId }); });
                        await waitForHomeGovernance(() => expect(mounted?.resolution.kind).toBe('signed_out'));
                    }
                    break;
                }
                case 'verified exchange':
                    exchange.resolve();
                    break;
                case 'fresh sign-in':
                    await expect(getCurrentAuth()?.loginWithCredentials({ ...credentials, token: successor }))
                        .resolves.toMatchObject({ kind: 'completed' });
                    break;
                case 'replacement key': {
                    const replacement = { ...credentials, secret: encodeBase64(new Uint8Array(32).fill(19)) };
                    currentness = createAccountEncryptionCurrentnessFixtureForCredentials(replacement);
                    holdOriginalCurrentness = false;
                    expect(await TokenStorage.setCredentialsForServerUrl(serverUrl, { serverId }, replacement)).toBe(true);
                    break;
                }
                case 'different author Home':
                case 'different captured Home':
                    if (!nextAuthorScope) throw new Error('Second Home did not bind an Account');
                    await act(async () => navigateAuthor?.(nextAuthorScope));
                    await waitForHomeGovernance(() => {
                        const binding = capturesBinding ? captured : mounted?.binding;
                        expect(binding?.isCurrent()).toBe(true);
                        expect(binding?.scope).toEqual(nextAuthorScope);
                    });
                    break;
                case 'caller abort':
                    caller.abort();
                    break;
                case 'author unmount':
                    await act(async () => navigateAuthor?.(null));
                    break;
            }
            if (transition === 'verified exchange' || transition === 'fresh sign-in') {
                await waitForHomeGovernance(() => {
                    expect(getCurrentAuth()?.credentials?.token === successor).toBe(true);
                });
            }

            if (keepsInvocation) {
                await waitForHomeGovernance(() => {
                    expect(mounted?.ready).toBe(true);
                    expect(mounted?.binding?.credentialKey !== original.binding.credentialKey).toBe(true);
                });
                expect(original.mounted.isCurrent()).toBe(false);
                expect(originalReader?.aborted).toBe(true);
            }
            releaseCurrentness.resolve();
            if (keepsInvocation) {
                await expect.soft(pending).resolves.toMatchObject({ ok: true, result: { artifact: null } });
                expect(artifactReads().map(({ token }) => token === successor)).toEqual([true]);
            } else {
                await expect.soft(pending).resolves.toMatchObject({ ok: false, errorCode: 'action_account_scope_changed' });
                expect.soft(original.binding.isCurrent()).toBe(transition === 'caller abort');
                expect(artifactReads()).toHaveLength(0);
            }
        } finally {
            restoreStorage?.();
            releaseCurrentness.resolve();
            await screen.unmount();
            exchange.resolve();
            await pending?.catch(() => undefined);
            setCurrentAuth(null);
        }
    });

    it.each(['while pending', 'before acknowledgement'] as const)(
        'keeps the mounted approval author across exchange %s', async (when) => {
        const { AuthProvider, getCurrentAuth, setCurrentAuth } = await import('@/auth/context/AuthContext');
        const { useMountedActionExecution } = await import('@/components/approvals/useMountedActionExecution');
        const { resolveServerProfileScopeIdForIdentifier } = await import('@/sync/domains/server/serverProfiles');
        const { decideApprovalAsInbox } = await import('@/dev/testkit/harness/approvalInbox');
        const { ActionsSettingsV1Schema } = await import('@happier-dev/protocol/actions/actionSettings');
        const { TEAM_UPDATE_ACTION_ID_V1 } = await import('@happier-dev/protocol/teams/actionIdsV1');
        const { Encryption } = await import('@/sync/encryption/encryption');
        const { decodeBase64 } = await import('@/encryption/base64');
        const { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
        const { act, renderScreen } = await import('@/dev/testkit');
        const exchange = createDeferred<void>();
        const { serverId, accountId, credentials, successor } = await prepareFocusedActionExchange(
            when === 'while pending' ? 'approval-open' : 'approval-acknowledgement',
            { redeemAfter: exchange.promise, teamsEnabled: true },
        );
        const authorScope = { serverId: resolveServerProfileScopeIdForIdentifier(serverId), accountId };
        const material = await Encryption.create(decodeBase64(credentials.secret, 'base64'));
        const actionsSettingsV1 = ActionsSettingsV1Schema.parse({
            v: 1, actions: { [TEAM_UPDATE_ACTION_ID_V1]: { approvalRequiredSurfaces: ['ui'] } },
        });
        homes.answer(serverId, 'GET /v2/account/settings', { body: { version: 1, content: {
            t: 'encrypted', c: sealAccountScopedBlobCiphertext({
                kind: 'account_settings', payload: { actionsSettingsV1 },
                writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
                material: { type: 'dataKey', machineKey: material.getContentPrivateKey() },
                randomBytes: length => new Uint8Array(length).fill(17),
            }),
        } } });

        const acknowledge = createDeferred<void>();
        if (when === 'before acknowledgement') homes.artifacts(serverId).afterNextCreate(() => acknowledge.promise);
        const onApprovalPending = vi.fn();
        let mounted: ReturnType<typeof useMountedActionExecution> | undefined;
        function Author() {
            mounted = useMountedActionExecution(authorScope, { onApprovalPending });
            return null;
        }
        const screen = await renderScreen(createElement(AuthProvider, {
            initialCredentials: credentials, children: createElement(Author),
        }));
        let pending: ReturnType<ReturnType<typeof useMountedActionExecution>['executeForCaller']> | undefined;
        try {
            const original = await waitForHomeGovernance(() => {
                if (!mounted?.ready || !mounted.binding) throw new Error('Approval author is not ready');
                expect(homes.requestsFor('/v1/auth')).toHaveLength(1);
                return { execute: mounted.executeForCaller, binding: mounted.binding };
            });
            pending = original.execute(TEAM_UPDATE_ACTION_ID_V1, { v: 1, teamId: 'team-1', name: 'Pending rename' }, {
                surface: 'ui', authority: 'account_automation', actionCaller: { kind: 'host' },
                actionRequestId: 'mounted-approval-exchange',
            });
            let earlySettlement: string | undefined;
            void pending.then(
                result => { earlySettlement = result.ok ? 'completed' : result.errorCode ?? 'failed'; },
                () => { earlySettlement = 'threw'; },
            );
            const creation = await waitForHomeGovernance(() => {
                if (earlySettlement) return { earlySettlement };
                const rows = homes.artifacts(serverId).list();
                expect(rows).toHaveLength(1);
                return { artifactId: rows[0]!.id };
            });
            if (creation.earlySettlement !== undefined) throw new Error('Approval settled before creation: ' + creation.earlySettlement);
            const { artifactId } = creation;
            if (when === 'while pending') {
                await waitForHomeGovernance(() => expect(mounted?.approval.approvalStatus).toBe('open'));
            } else {
                expect(onApprovalPending).not.toHaveBeenCalled();
            }
            exchange.resolve();
            await waitForHomeGovernance(() => {
                expect(getCurrentAuth()?.credentials?.token === successor).toBe(true);
                expect(mounted?.ready).toBe(true);
                expect(original.binding.isCurrent()).toBe(false);
            });
            acknowledge.resolve();
            await waitForHomeGovernance(() => {
                expect(onApprovalPending).toHaveBeenCalledTimes(1);
                expect(mounted?.approval.approvalId).toBe(artifactId);
                expect(mounted?.approval.approvalStatus).toBe('open');
            });

            if (when === 'while pending') {
                const replacement = { ...credentials, token: createAccountTokenForTests(accountId, {
                    currentAccount: true, signInId: 'replacement-approval-sign-in',
                }) };
                await act(async () => {
                    await expect(getCurrentAuth()?.loginWithCredentials(replacement)).resolves.toMatchObject({ kind: 'completed' });
                });
                await expect(pending).resolves.toMatchObject({ ok: false, errorCode: 'action_account_scope_changed' });
            } else {
                await expect(decideApprovalAsInbox(authorScope.serverId, artifactId, 'reject'))
                    .resolves.toMatchObject({ ok: true, result: { status: 'rejected' } });
                await expect(pending).resolves.toMatchObject({ ok: false, errorCode: 'approval_rejected' });
            }
            await waitForHomeGovernance(() => expect(mounted?.approval.approvalId).toBeNull());
            expect(homes.requestsFor('/v1/teams/update')).toHaveLength(0);
        } finally {
            acknowledge.resolve();
            exchange.resolve();
            await screen.unmount();
            await pending?.catch(() => undefined);
            setCurrentAuth(null);
        }
    });

    it('keeps one warm Home admission when a signed pre-SID bearer is renewed during currentness', async () => {
        await restoreHome(await addHome('legacy-renewal-previous-home'));
        const accountId = 'warm-legacy-account';
        const serverUrl = 'https://warm-legacy-exchange.example.test';
        const serverIdentityId = 'srv_warm_legacy';
        const credentials = {
            token: createAccountTokenForTests(accountId, { currentAccount: true }),
            secret: encodeBase64(new Uint8Array(32).fill(7)),
        };
        const successor = {
            ...credentials,
            token: createAccountTokenForTests(accountId, { currentAccount: true, signInId: 'exchanged-sign-in' }),
        };
        const serverId = await homes.addHome({
            name: 'Warm legacy Home', serverUrl, serverIdentityId, accountId, credentials, active: false, accountEncryptionMode: 'e2ee',
        });
        const { keyChallengeV2Fixture } = await import('@/dev/testkit/fixtures/authChallengeFixtures');
        const { refreshStoredCredentialsForServer } = await import('@/auth/storage/refreshStoredCredentials');
        homes.answer(serverId, '/v1/features', { body: createRootLayoutFeaturesResponse({
            capabilities: { serverIdentity: { serverIdentityId }, auth: { keyChallenge: { v2: true } } },
        }) });
        homes.answer(serverId, 'POST /v1/auth/challenge', {
            body: keyChallengeV2Fixture({ audience: { origin: serverUrl, serverIdentityId } }),
        });
        homes.answer(serverId, 'POST /v1/auth', { body: { token: successor.token } });
        let exchanged = false;
        const currentness = createAccountEncryptionCurrentnessFixtureForCredentials(credentials);
        homes.answer(serverId, '/v1/account/encryption/currentness', {
            select: async () => {
                if (!exchanged) {
                    exchanged = true;
                    expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(false);
                    const renewed = await refreshStoredCredentialsForServer({ serverUrl, serverId, credentials, force: true });
                    expect(renewed?.token === successor.token).toBe(true);
                }
                return { body: currentness };
            },
        });

        await selectHome({ serverId, serverUrl, accountId, credentials });
        const applying: string[] = [];
        subscriptions.add(connection.subscribeApplyingActiveServer(id => applying.push(id)));
        const switchToHome = connection.switchConnectionToActiveServer();
        await expect(switchToHome.then(applied => applied?.token === successor.token)).resolves.toBe(true);
        expect(connection.isAppliedActiveServerCredentialAdmitted(serverId, successor)).toBe(true);
        expect.soft(applying).toEqual([serverIdentityId]);
        expect(homes.requestsFor('/v1/auth/challenge').filter(request => request.serverId === serverId)).toHaveLength(1);
        expect(homes.requestsFor('/v1/auth').filter(request => request.serverId === serverId
            && request.token === credentials.token)).toHaveLength(1);

        const { apiSocket } = await import('@/sync/api/session/apiSocket');
        const path = '/v2/cursor?warm-legacy-exchange=1';
        homes.answer(serverId, path, { body: { cursor: 'renewed' } });
        await expect(apiSocket.request(path, { cache: 'no-store' }, { retry: 'none' })).resolves.toMatchObject({ status: 200 });
        const issued = homes.requestsFor(path);
        expect(issued).toHaveLength(1);
        expect(issued[0]?.token === successor.token).toBe(true);
    });

    it('admits a data-key Home and its Retry while optional bootstrap is pending, then keeps the renewed connection', async () => {
        const { TokenStorage, subscribeHomeCredentialMutations } = await import('@/auth/storage/tokenStorage');
        const accountId = 'bootstrap-account';
        const serverUrl = 'https://pending-refresh.example.test';
        const token = (jti: string, sub = accountId) => `e30.${Buffer.from(JSON.stringify({
            sub, sid: 'bootstrap-sign-in', jti, tokenEpoch: 0,
            exp: Math.floor(Date.now() / 1000) + 3600,
            provenance: { v: 1, kind: 'account', authority: 'present_user' },
        })).toString('base64url')}.signature`;
        const credentials = {
            token: token('original'),
            encryption: { publicKey: 'public', machineKey: 'machine' },
            custody: 'historical' as const,
        };
        const renewed = { token: token('rotated'), refreshCredential: 'hpr1.sign-in.test-secret' };
        const serverId = await homes.addHome({
            name: 'Pending refresh', serverUrl, accountId, credentials, active: false,
        });
        await selectHome({ serverId, serverUrl, accountId, credentials });
        const bootstrapStarted = createDeferred<void>();
        const releaseBootstrap = createDeferred<void>();
        const rotation = createDeferred<boolean>();
        const replacement = { ...credentials, token: token('replacement', 'replacement-account') };
        const accountDeparture = createDeferred<boolean>();
        subscriptions.add(subscribeHomeCredentialMutations(event => {
            if (event.serverId !== serverId || event.kind !== 'credentials_set') return;
            if (event.credentials?.token === renewed.token) {
                rotation.resolve(connection.retireAppliedActiveServerCredentialAuthorityIfChanged(event));
            }
            if (event.credentials?.token === replacement.token) {
                accountDeparture.resolve(connection.retireAppliedActiveServerCredentialAuthorityIfChanged(event));
            }
        }));
        releases.add(() => releaseBootstrap.resolve());
        homes.answer(serverId, '/v1/auth/refresh/bootstrap', {
            select: async () => {
                bootstrapStarted.resolve();
                await releaseBootstrap.promise;
                return { body: renewed };
            },
        });

        const available = createDeferred<void>();
        subscriptions.add(connection.subscribeAppliedActiveServerRuntimeAvailability(isAvailable => {
            if (isAvailable) available.resolve();
        }));
        const applied = connection.switchConnectionToActiveServer();
        const outcome = await Promise.race([
            available.promise.then(() => 'applied'),
            bootstrapStarted.promise.then(() => 'waiting for bootstrap'),
            applied.then(() => 'settled without admission'),
        ]);
        expect(outcome).toBe('applied');
        await bootstrapStarted.promise;
        await expect(applied).resolves.toEqual(credentials);
        await expect(connection.retryActiveServerConnection()).resolves.toBeUndefined();
        releaseBootstrap.resolve();
        await expect(rotation.promise).resolves.toBe(false);
        expect(await TokenStorage.getCredentialsForServerUrl(serverUrl, { serverId })).toMatchObject(renewed);
        expect(homes.requestsFor('/v1/auth/refresh/bootstrap').filter(request => request.serverId === serverId)).toHaveLength(1);
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);

        expect(await TokenStorage.setCredentialsForServerUrl(serverUrl, { serverId }, replacement)).toBe(true);
        await expect(accountDeparture.promise).resolves.toBe(true);
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(false);
    });

    it('shares one Home bootstrap when equal cold restores and the mounted Account reader overlap', async () => {
        const home = await addHome('concurrent-personal-home');
        if (!home.credentials) throw new Error('The Home needs a signed-in Account');
        const readStarted = createDeferred<void>();
        const releaseRead = createDeferred<void>();
        releases.add(() => releaseRead.resolve());
        const currentnessPath = '/v1/account/encryption/currentness';
        homes.answer(home.serverId, currentnessPath, {
            select: async () => {
                readStarted.resolve();
                await releaseRead.promise;
                return { body: createPlainAccountEncryptionCurrentnessFixture() };
            },
        });
        homes.answer(home.serverId, '/v1/machines', { body: [] });

        await selectHome(home);
        const first = connection.restoreConnectionToActiveServer(home.credentials);
        await readStarted.promise;
        const second = connection.restoreConnectionToActiveServer({ ...home.credentials });
        const mounted = connection.switchConnectionToActiveServer();
        const outcomes = Promise.allSettled([first, second, mounted]);
        await flushHookEffects();
        // Concurrent readers share the one read that is in flight.
        expect(homes.requestsFor(currentnessPath)).toHaveLength(1);
        releaseRead.resolve();

        const endpoints = [
            currentnessPath, '/v1/features/authenticated', '/v2/cursor',
            '/v1/account/profile?includeDeploymentArrival=1&includeRepairCandidates=1',
            '/v2/account/settings', '/v1/machines?includeRevoked=true&revokedProjection=compact&daemonStateScope=active',
        ];
        await outcomes;
        await vi.waitFor(() => {
            const paths = homes.requests
                .filter(request => request.serverId === home.serverId && request.method === 'GET')
                .map(request => request.path);
            const counts = endpoints.map(endpoint => paths.filter(path => path === endpoint).length);
            // Later consumers reuse the mode the bootstrap admitted, so every step reads once.
            expect(counts, paths.join(', ')).toEqual([1, 1, 1, 1, 1, 1]);
        });
        expect((await outcomes).map(outcome => outcome.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
    });

    // Disconnected socket: the cold-read discovery wait applies, so nothing is read until discovery resolves; then each read
    // is made once, and later consumers reuse the admitted mode.
    // Connected socket: the Home was admitted on that socket, so the discovery wait does not apply and step 0 makes one currentness
    // read. COLD-HOME's identity check gates signed requests before a carrier exists; it does not apply to a connected socket.
    it.each([
        ['revision update', 'disconnected', [0, 0, 0, 0], [1, 1, 1, 1]],
        ['first adoption', 'disconnected', [0, 0, 0, 0], [1, 1, 1, 1]],
        ['revision update', 'connected', [1, 1, 1, 1], [1, 1, 1, 1]],
        ['first adoption', 'connected', [1, 1, 1, 1], [1, 1, 1, 1]],
    ] as const)(
        'defers cold Account reads until authenticated feature discovery resolves a descriptor %s (%s socket)',
        async (scenario, socket, beforeDiscovery, afterBootstrap) => {
            const home = await addHome(scenario === 'first adoption' ? 'cold-first-descriptor' : 'cold-descriptor-home');
            let socketWitnessDelivered = false;
            installDisconnectedServerSocketBoundary(socket === 'connected' ? (client, serverUrl) => {
                configureConnectedServerSocketBoundary(client);
                if (serverUrl === home.serverUrl) client.once('update', () => { socketWitnessDelivered = true; });
            } : undefined);
            releases.add(() => { installDisconnectedServerSocketBoundary(); });
            if (!home.credentials) throw new Error('The Home needs a signed-in Account');
            const { adoptHomeProfile, getServerProfileById, setServerProfileIdentityForUrl } = await import('@/sync/domains/server/serverProfiles');
            const descriptor = {
                v: 1 as const, homeServerIdentityId: scenario === 'first adoption' ? 'srv_cold_first_descriptor' : 'srv_cold_descriptor_home',
                canonicalServerUrl: home.serverUrl, revision: 1,
                endpoints: [{ kind: 'https' as const, url: home.serverUrl }],
            };
            if (scenario === 'revision update') {
                await adoptHomeProfile({ source: 'manual', descriptorAuthority: 'current_connection_observation', descriptor });
            } else {
                const identified = await setServerProfileIdentityForUrl(home.serverUrl, descriptor.homeServerIdentityId);
                expect(identified?.serverIdentityId).toBe(descriptor.homeServerIdentityId);
                expect(identified?.homeConnectionDescriptor).toBeUndefined();
            }
            const features = createRootLayoutFeaturesResponse({
                capabilities: { serverIdentity: { serverIdentityId: descriptor.homeServerIdentityId } },
            });
            homes.answer(home.serverId, '/v1/features', { body: features });
            let discoveryEntered = false;
            const releaseFeatures = createDeferred<void>();
            releases.add(() => releaseFeatures.resolve());
            homes.answer(home.serverId, '/v1/features/authenticated', {
                select: async () => {
                    discoveryEntered = true;
                    await releaseFeatures.promise;
                    return { body: { ...features, homeConnectionDescriptor: { ...descriptor, revision: scenario === 'first adoption' ? 1 : 2 } } };
                },
            });
            const { sync } = await import('@/sync/sync');
            const credentials = home.credentials;
            const currentnessStages: Array<{ socketWitnessDelivered: boolean; socketFactPresent: boolean; discoveryEntered: boolean }> = [];
            homes.answer(home.serverId, '/v1/account/encryption/currentness', {
                body: createPlainAccountEncryptionCurrentnessFixture(),
                select: () => { currentnessStages.push({ socketWitnessDelivered,
                    socketFactPresent: Boolean(sync.getAccountEncryptionObservationBinding(credentials)?.peek()), discoveryEntered }); },
            });
            homes.answer(home.serverId, '/v1/machines', { body: [] });

            await selectHome(home);
            const restore = connection.restoreConnectionToActiveServer(home.credentials);
            const outcome = restore.then(() => 'restored', () => 'failed');
            try {
                const bootPaths = ['/v1/account/encryption/currentness', '/v2/cursor',
                    '/v1/account/profile?includeDeploymentArrival=1&includeRepairCandidates=1', '/v2/account/settings'];
                const counts = () => bootPaths.map(path => homes.requests.filter(request => request.path === path).length);
                await vi.waitFor(() => expect(discoveryEntered || counts().some(Boolean)).toBe(true));
                await flushHookEffects();
                expect(counts(), JSON.stringify(currentnessStages)).toEqual(beforeDiscovery);
                releaseFeatures.resolve();
                await expect(outcome).resolves.toBe('restored');
                if (socket === 'disconnected') {
                    expect(getServerProfileById(home.serverId)?.homeConnectionDescriptor?.revision).toBe(scenario === 'first adoption' ? 1 : 2);
                }
                await expect(connection.switchConnectionToActiveServer()).resolves.toEqual(home.credentials);
                await vi.waitFor(() => expect(counts()).toEqual(afterBootstrap));
                await flushHookEffects();
                expect(counts()).toEqual(afterBootstrap);
            } finally {
                releaseFeatures.resolve();
                await outcome;
            }
        },
    );

    it('settles both concurrent cold restores when the only currentness request fails', async () => {
        const home = await addHomeWithFailedAdmission('concurrent-failed-personal-home');
        const readStarted = createDeferred<void>();
        const releaseRead = createDeferred<void>();
        releases.add(() => releaseRead.resolve());
        const currentnessPath = '/v1/account/encryption/currentness';
        homes.answer(home.serverId, currentnessPath, {
            select: async () => {
                readStarted.resolve();
                await releaseRead.promise;
                return { dispatchThenFail: true };
            },
        });

        await selectHome(home);
        const first = connection.restoreConnectionToActiveServer(home.credentials);
        await readStarted.promise;
        const second = connection.restoreConnectionToActiveServer({ ...home.credentials });
        const outcomes = Promise.allSettled([first, second]);
        await flushHookEffects();
        releaseRead.resolve();

        expect({
            requests: homes.requestsFor(currentnessPath).length,
            rejected: (await outcomes).filter(outcome => outcome.status === 'rejected').length,
            applied: connection.isAppliedActiveServerRuntimeAvailable(),
        }).toEqual({ requests: 1, rejected: 2, applied: false });
    });

    it('keeps failed cold-restore recovery credentials with their own Home after a switch', async () => {
        const homeA = await addHomeWithFailedAdmission('cold-restore-original');
        const homeB = await addHomeWithFailedAdmission('cold-restore-selected');
        const readStarted = createDeferred<void>();
        const finishRead = createDeferred<void>();
        releases.add(() => finishRead.resolve());
        homes.answer(homeA.serverId, '/v1/account/encryption/currentness', {
            select: async () => {
                readStarted.resolve();
                await finishRead.promise;
                return { dispatchThenFail: true };
            },
        });

        await selectHome(homeA);
        const restore = connection.restoreConnectionToActiveServer(homeA.credentials);
        await readStarted.promise;
        await selectHome(homeB);
        const apply = connection.switchConnectionToActiveServer();
        finishRead.resolve();
        await Promise.all([expect(restore).rejects.toThrow(), expect(apply).rejects.toThrow('Failed to fetch')]);

        // B's own failed apply still starts recovery with B's credentials.
        await vi.waitFor(() => expect(homes.requestsFor('/v1/auth/ping')).toContainEqual(
            expect.objectContaining({ serverUrl: homeB.serverUrl, token: homeB.credentials.token }),
        ));
        expect(homes.requests.filter(request => request.serverUrl === homeB.serverUrl
            && request.token === homeA.credentials.token)).toEqual([]);
    });

    it('retires the original restore even when the same Home and credential are selected again', async () => {
        const homeA = await addHomeWithFailedAdmission('cold-generation-original');
        const homeB = await addHomeWithFailedAdmission('cold-generation-intervening');
        const readStarted = createDeferred<void>();
        const finishRead = createDeferred<void>();
        releases.add(() => finishRead.resolve());
        homes.answer(homeA.serverId, '/v1/account/encryption/currentness', {
            select: async () => {
                readStarted.resolve();
                await finishRead.promise;
                return { dispatchThenFail: true };
            },
        });

        const original = await selectHome(homeA);
        const restore = connection.restoreConnectionToActiveServer(homeA.credentials);
        await readStarted.promise;
        const joined = connection.restoreConnectionToActiveServer({ ...homeA.credentials });
        const cancelled = Promise.allSettled([restore, joined]);
        await selectHome(homeB);
        const fresh = await selectHome(homeA);
        expect(fresh.generation).not.toBe(original.generation);
        finishRead.resolve();
        expect((await cancelled).map(outcome => outcome.status)).toEqual(['rejected', 'rejected']);
        expect(homes.requestsFor('/v1/account/encryption/currentness')).toHaveLength(1);
        await flushHookEffects();
        const { invalidateAllServerReachabilitySupervisors, peekServerReachabilityState } = await import(
            '@/sync/runtime/connectivity/serverReachabilitySupervisorPool'
        );
        await invalidateAllServerReachabilitySupervisors();

        expect(homes.requestsFor('/v1/auth/ping')).toEqual([]);
        expect(peekServerReachabilityState(homeA.serverUrl, homeA.credentials.token)).toBeNull();

        const { readHomeAdmission } = await import('@/sync/runtime/connectivity/homeAdmissionReadiness');
        expect(readHomeAdmission(fresh)).toBeNull();
        const freshReadStarted = createDeferred<void>();
        const releaseFreshRead = createDeferred<void>();
        releases.add(() => releaseFreshRead.resolve());
        homes.answer(homeA.serverId, '/v1/account/encryption/currentness', {
            select: async () => {
                freshReadStarted.resolve();
                await releaseFreshRead.promise;
                return { dispatchThenFail: true };
            },
        });
        const freshRestore = connection.switchConnectionToActiveServer();
        const freshRejected = expect(freshRestore).rejects.toThrow('Failed to fetch');
        await freshReadStarted.promise;
        expect(readHomeAdmission(fresh)?.verdict.kind).toBe('connecting');
        expect(homes.requestsFor('/v1/auth/ping')).toEqual([]);
        releaseFreshRead.resolve();
        await freshRejected;
        expect(readHomeAdmission(fresh)?.verdict).toEqual({
            kind: 'offline', code: 'server_unreachable', retryable: true,
        });
    });

    it('starts recovery once for the same Home when cold restore fails without a switch', async () => {
        const home = await addHomeWithFailedAdmission('cold-restore-current');

        await expect(restoreHome(home)).rejects.toThrow('Failed to fetch');

        await vi.waitFor(() => expect(homes.requestsFor('/v1/auth/ping')).toEqual([
            expect.objectContaining({ serverUrl: home.serverUrl, token: home.credentials.token }),
        ]));
    });

    it('unlocks the saved Account view when Retry opens a Home whose cold restore failed', async () => {
        const home = await addHomeWithFailedAdmission('saved-view-retry');
        await saveAccountView(home);
        await expect(restoreHome(home)).rejects.toThrow('Failed to fetch');
        // The saved view is what the person sees, with its input held, until the Account is admitted.
        expect(scope.readLocalAccountPresentation()?.profile.id).toBe(home.accountId);

        homes.answer(home.serverId, '/v1/account/encryption/currentness', {
            body: createAccountEncryptionCurrentnessFixtureForCredentials(home.credentials),
        });
        homes.answer(home.serverId, '/v1/auth/ping', { body: { ok: true } });
        await connection.retryActiveServerConnection();

        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
        expect(scope.readLocalAccountPresentation()).toBeNull();
    });

    it.each(['cold restore', 'authenticated Retry'] as const)(
        'presents the material refusal during %s when a reachable Home names an Account key the device cannot open',
        async attempt => {
            const home = await addHomeWithFailedAdmission('changed-account-key');
            if (attempt === 'authenticated Retry') {
                await expect(restoreHome(home)).rejects.toThrow('Failed to fetch');
            }
            // The key was replaced on another device, so the Home names a key this device does not hold.
            homes.answer(home.serverId, '/v1/account/encryption/currentness', {
                body: createAccountEncryptionCurrentnessFixtureForCredentials({
                    token: home.credentials.token, secret: encodeBase64(new Uint8Array(32).fill(8)),
                }),
            });
            const opened = attempt === 'authenticated Retry'
                ? connection.retryActiveServerConnection()
                : restoreHome(home);
            await expect(opened).rejects.toMatchObject({ code: 'encryption-material-unavailable' });

            expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(false);
            const { readHomeAdmission } = await import('@/sync/runtime/connectivity/homeAdmissionReadiness');
            const { resolveHomeAdmissionConnectionSummary } = await import('@/components/navigation/connectionStatus/resolveHomeConnectionSummary');
            const verdict = readHomeAdmission(runtime.getActiveServerSnapshot())?.verdict;
            expect(verdict).toEqual({ kind: 'refused', code: 'encryption-material-unavailable', retryable: false });
            expect(verdict && resolveHomeAdmissionConnectionSummary(verdict)?.action).toBe('none');
        },
    );

    it('keeps the Home’s own refusal on screen when the cold restore then throws', async () => {
        const home = await addHomeWithFailedAdmission('refusal-then-throw');
        homes.answer(home.serverId, '/v1/account/encryption/currentness', { status: 400, body: { error: 'migration-required',
            recipientEnvelopeReadiness: { status: 'unavailable', reason: 'encryption_setup_required' } } });
        await expect(restoreHome(home)).rejects.toThrow();

        const { readHomeAdmission } = await import('@/sync/runtime/connectivity/homeAdmissionReadiness');
        // The generic error never replaces a verdict the Home gave.
        expect(readHomeAdmission(runtime.getActiveServerSnapshot())?.verdict).toMatchObject({
            kind: 'refused', code: 'encryption_setup_required', retryable: false,
        });
    });

    it.each([['an Account from 0.2', null], ['a new Account', 1]] as const)('follows encryption turned off and on again on another device, and never the Home’s word alone (%s)', async (_account, accountScopedWriteV2At) => {
        const name = `followed-choice-${accountScopedWriteV2At ?? 'older'}`;
        const homeId = `srv_${name}`;
        const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
        const accountId = `account-${name}`;
        const secret = new Uint8Array(32).fill(7);
        const credentials = { token: createAccountTokenForTests(accountId), secret: encodeBase64(secret) };
        const serverUrl = `https://${name}.example.test`;
        const serverId = await homes.addHome({ name, serverUrl, serverIdentityId: homeId, accountId, credentials, active: false });
        homes.answer(serverId, '/v1/auth/ping', { body: { ok: true } });
        const { TokenStorage, readAccountE2eeCustody } = await import('@/auth/storage/tokenStorage');
        const { readHomeAdmission } = await import('@/sync/runtime/connectivity/homeAdmissionReadiness');
        const stored = async () => (await TokenStorage.getCredentialsForServerUrl(serverUrl, { serverId }))!;
        const statement = (offAtMs: number, foreign: Partial<{ accountId: string; homeId: string }> = {}) => sealAccountEncryptionOffStatementV1({
            accountId: foreign.accountId ?? accountId, homeId: foreign.homeId ?? homeId, offAtMs, material: { type: 'legacy', secret, contentRoot: deriveAccountContentRootV2(secret) },
            writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At }), randomBytes: length => tweetnacl.randomBytes(length) });
        const reportPlain = (encryptionOffStatement?: string) => homes.answer(serverId, '/v1/account/encryption/currentness', {
            body: { ...createPlainAccountEncryptionCurrentnessFixture(), ...(encryptionOffStatement ? { encryptionOffStatement } : {}) } });

        // What the open App does when its Home says the Account changed.
        const afterHomeChange = async () => {
            const { invalidateAccountEncryptionModeCache } = await import('@/sync/api/account/apiAccountEncryptionMode');
            const { resolveScopedAccountEncryption } = await import('@/sync/encryption/scopedAccountEncryption');
            invalidateAccountEncryptionModeCache({ serverId });
            await resolveScopedAccountEncryption({ serverId, serverUrl, credentials: await stored() });
        };

        for (const refused of [undefined, statement(10, { accountId: 'another-account' }), statement(10, { homeId: 'srv_another' })]) {
            reportPlain(refused);
            await Promise.allSettled([refused ? connection.retryActiveServerConnection() : restoreHome({ serverId, serverUrl, accountId, credentials })]);
            await flushHookEffects();
            expect(readAccountE2eeCustody(await stored())).toBe('active');
            expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(false);
            expect(readHomeAdmission(runtime.getActiveServerSnapshot())?.verdict).toMatchObject({ code: 'account_mode_downgrade_unverified' });
        }

        reportPlain(statement(10));
        await Promise.allSettled([connection.retryActiveServerConnection()]);
        await vi.waitFor(() => expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true));
        expect(await stored()).toMatchObject({ custody: 'historical', encryptionOffAtMs: 10, secret: credentials.secret });

        // It missed an on and a second off: the newer time is saved, and the open Home goes on as it is.
        reportPlain(statement(20));
        await afterHomeChange();
        await vi.waitFor(async () => expect(await stored()).toMatchObject({ custody: 'historical', encryptionOffAtMs: 20 }));
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);

        // Encryption is on again: the keys this device kept count again.
        homes.answer(serverId, '/v1/account/encryption/currentness', { body: createAccountEncryptionCurrentnessFixtureForCredentials(credentials) });
        await afterHomeChange();
        await vi.waitFor(async () => expect(readAccountE2eeCustody(await stored())).toBe('active'));

        // A statement it already saw never counts again.
        reportPlain(statement(20));
        const before = homes.requestsFor('/v1/account/encryption/currentness').length;
        await expect(afterHomeChange()).rejects.toMatchObject({ code: 'account_mode_downgrade_unverified' });
        await flushHookEffects();
        expect(homes.requestsFor('/v1/account/encryption/currentness').length).toBeGreaterThan(before);
        expect(readAccountE2eeCustody(await stored())).toBe('active');
    });

    it.each([1, 2])('opens the Home with an answer saved while the refused attempt is ending (its read %i after the refusal)', async readAfterRefusal => {
        const home = await addHomeWithFailedAdmission(`answered-while-ending-${readAfterRefusal}`);
        // The Account isn't encrypted, but this device still holds its keys as active: the person is asked.
        homes.answer(home.serverId, '/v1/account/encryption/currentness', { body: createPlainAccountEncryptionCurrentnessFixture() });
        homes.answer(home.serverId, '/v1/auth/ping', { body: { ok: true } });
        await selectHome(home);
        const { readHomeAdmission } = await import('@/sync/runtime/connectivity/homeAdmissionReadiness');
        const { TokenStorage, withAccountE2eeCustody } = await import('@/auth/storage/tokenStorage');
        const asked = () => readHomeAdmission(runtime.getActiveServerSnapshot())?.verdict;
        await expect(restoreHome(home)).rejects.toThrow();
        expect(asked()).toMatchObject({ code: 'account_mode_downgrade_unverified' });

        // Launch asks once more with the same sign-in. The device's credential store is the boundary that names the moment.
        const read = TokenStorage.getCredentialsForServerUrl.bind(TokenStorage);
        let refusalsRead = 0;
        let dispatched = false;
        let answered: Promise<unknown> | undefined;
        homes.answer(home.serverId, '/v1/account/encryption/currentness', { select: () => {
            dispatched = true;
            return { body: createPlainAccountEncryptionCurrentnessFixture() };
        } });
        const vault = vi.spyOn(TokenStorage, 'getCredentialsForServerUrl').mockImplementation(async (...args) => {
            if (dispatched && !answered && ++refusalsRead === readAfterRefusal) {
                answered = TokenStorage.setCredentialsForServerUrl(home.serverUrl, { serverId: home.serverId },
                    withAccountE2eeCustody(home.credentials, 'historical')).then(() => connection.switchConnectionToActiveServer());
                answered.catch(() => undefined);
                await new Promise(resolve => setTimeout(resolve, 50));
            }
            return await read(...args);
        });
        try {
            const again = Promise.allSettled([connection.switchConnectionToActiveServer()]);
            await vi.waitFor(() => expect(answered).toBeDefined());
            await Promise.allSettled([again, answered]);
            expect(connection.isAppliedActiveServerRuntimeAvailable(), JSON.stringify(asked() ?? null)).toBe(true);
            expect(asked()).toBeUndefined();
        } finally { vault.mockRestore(); }
    });

    it('never shows one Account’s saved view while another Account’s Home is running', async () => {
        const homeA = await addHomeWithFailedAdmission('saved-view-a');
        const homeB = await addHomeWithFailedAdmission('running-b');
        await saveAccountView(homeA);
        await expect(restoreHome(homeA)).rejects.toThrow('Failed to fetch');
        expect(scope.readLocalAccountPresentation()?.profile.id).toBe(homeA.accountId);

        homes.answer(homeB.serverId, '/v1/account/encryption/currentness', {
            body: createAccountEncryptionCurrentnessFixtureForCredentials(homeB.credentials),
        });
        homes.answer(homeB.serverId, '/v1/auth/ping', { body: { ok: true } });
        await selectHome(homeB);
        expect(scope.readLocalAccountPresentation()).toBeNull();
        await connection.switchConnectionToActiveServer();

        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
        expect(runtime.getActiveServerSnapshot().serverId).toBe(homeB.serverId);
        expect(scope.readLocalAccountPresentation()).toBeNull();
    });

    it('ends the held admission read when Retry is pressed again and starts a fresh one', async () => {
        const home = await addHomeWithFailedAdmission('retry-asked-again');
        await expect(restoreHome(home)).rejects.toThrow('Failed to fetch');
        const reads = [createDeferred<AbortSignal | null>(), createDeferred<AbortSignal | null>()];
        let issued = 0;
        const release = createDeferred<void>();
        releases.add(() => release.resolve());
        homes.answer(home.serverId, '/v1/account/encryption/currentness', {
            select: async (_input, request) => {
                reads[issued++]?.resolve(request.signal ?? null);
                await release.promise;
                return { dispatchThenFail: true };
            },
        });

        const first = Promise.allSettled([connection.retryActiveServerConnection()]);
        const held = await reads[0]!.promise;
        const second = Promise.allSettled([connection.retryActiveServerConnection()]);
        // Asking again ends the earlier attempt's own read at once.
        expect(held?.aborted).toBe(true);
        const fresh = await reads[1]!.promise;
        expect(fresh?.aborted).toBe(false);
        release.resolve();
        await Promise.all([first, second]);
    });

    it('sends no recovery bearer after a fail-closed carrier and leaves the visible Retry to re-admit once', async () => {
        const home = await addHome('failed-apply-signal');
        const { adoptHomeProfile } = await import('@/sync/domains/server/serverProfiles');
        await adoptHomeProfile({ source: 'manual', descriptorAuthority: 'current_connection_observation',
            descriptor: { v: 1, homeServerIdentityId: 'srv_failed_apply',
                canonicalServerUrl: home.serverUrl, revision: 1,
                endpoints: [{ kind: 'iroh', endpointId: 'a'.repeat(64) }, { kind: 'https', url: home.serverUrl }] } });
        await selectHome(home);
        let carrierProbes = 0;
        homes.answer(home.serverId, '/v1/features', { select: () => {
            carrierProbes += 1;
            return { body: createRootLayoutFeaturesResponse({ capabilities: { serverIdentity: {
                serverIdentityId: 'srv_wrong_home',
            } } }) };
        } });
        await expect(connection.switchConnectionToActiveServer()).rejects.toThrow('identity-mismatch');

        // The carrier policy selected no address, so recovery signals reach no
        // authenticated probe and admit nothing on their own.
        const reachability = await import('@/sync/runtime/connectivity/serverReachabilitySupervisorPool');
        await reachability.invalidateAllServerReachabilitySupervisors();
        await flushHookEffects();
        expect(homes.requestsFor('/v1/auth/ping')).toEqual([]);
        expect(carrierProbes).toBe(1);

        await expect(connection.retryActiveServerConnection()).rejects.toThrow('identity-mismatch');
        await reachability.invalidateAllServerReachabilitySupervisors();
        await flushHookEffects();
        expect(carrierProbes).toBe(2);
        expect(homes.requestsFor('/v1/auth/ping')).toEqual([]);
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(false);
    });

    it.each(['cold launch', 'Home switch', 'reconnect'].flatMap(entry => ['its declared address', 'the address the person kept']
        .flatMap(address => ['the Home', 'another Home', 'nothing readable'].map(answer => ({ entry, address, answer })))))(
    'signs nothing on $entry to an Iroh Home at $address until it answers as that Home ($answer answers)', async ({ entry, address, answer }) => {
        const name = `proof-${entry}-${address === 'the address the person kept' ? 'kept' : 'declared'}-${answer}`.toLowerCase().replaceAll(/[^a-z]+/g, '-');
        const identity = `srv_${name}`;
        if (entry === 'Home switch') await restoreHome(await addHome(`${name}-previous`));
        const home = await addHome(name);
        if (!home.credentials) throw new Error('The Home needs a signed-in Account');
        const origin = address === 'the address the person kept' ? 'http://192.0.2.10:3005' : home.serverUrl;
        const { adoptHomeProfile } = await import('@/sync/domains/server/serverProfiles');
        await adoptHomeProfile({ source: 'manual', descriptorAuthority: 'current_connection_observation',
            descriptor: { v: 1, homeServerIdentityId: identity, canonicalServerUrl: home.serverUrl, revision: 1,
                endpoints: [{ kind: 'iroh', endpointId: 'a'.repeat(64) }, { kind: 'https', url: home.serverUrl }] },
            ...(origin === home.serverUrl ? {} : { addressSelection: { serverIdentityId: identity, enteredUrl: origin,
                canonicalServerUrl: home.serverUrl, useCanonical: false } }) });
        const featuresOf = (serverIdentityId: string) => createRootLayoutFeaturesResponse({
            capabilities: { serverIdentity: { serverIdentityId } } });
        homes.answer(home.serverId, '/v1/features/authenticated', { body: featuresOf(identity) });
        homes.answer(home.serverId, '/v2/cursor', { body: { cursor: 0, changesFloor: 0 } });

        // The network: every request to this Home's addresses, and whether it was signed.
        const signed: string[] = [];
        let unreadable = false;
        let proof: { entered: ReturnType<typeof createDeferred<void>>; release: ReturnType<typeof createDeferred<void>> } | null = null;
        const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
        setRuntimeFetch(async (input, init) => {
            const url = new URL(String(input));
            if (url.origin !== origin && url.origin !== home.serverUrl) return await homes.request(input, init);
            if (new Headers(init?.headers).has('Authorization')) signed.push(`${url.origin}${url.pathname}`);
            if (proof && url.pathname === '/v1/features') {
                proof.entered.resolve();
                await proof.release.promise;
                if (answer === 'nothing readable') return new Response(null, { status: 503 });
            }
            if (unreadable) return new Response(null, { status: 503 });
            if (url.pathname === '/v1/features') {
                return Response.json(featuresOf(proof && answer === 'another Home' ? 'srv_another_home' : identity));
            }
            return await homes.request(`${home.serverUrl}${url.pathname}${url.search}`, init);
        });

        const features = await import('@/sync/api/capabilities/serverFeaturesClient');
        const { fetchAccountEncryptionCurrentness } = await import('@/sync/api/account/apiAccountEncryptionMode');
        const { sync } = await import('@/sync/sync');
        const credentials = home.credentials;
        const readEarly = async () => {
            const cancelCursor = sync.prefetchInitialChangesCursor(credentials);
            await Promise.all([features.getServerFeaturesSnapshot({ force: true }),
                fetchAccountEncryptionCurrentness(credentials).catch(() => null)]);
            await flushHookEffects();
            cancelCursor();
        };
        const connect = async () => {
            if (entry === 'cold launch') return await restoreHome(home);
            if (entry === 'reconnect') return await connection.retryActiveServerConnection();
            await selectHome(home);
            await connection.switchConnectionToActiveServer();
        };
        if (entry === 'reconnect') {
            // The first launch reached nothing that proved the Home.
            unreadable = true;
            await expect(restoreHome(home)).rejects.toThrow();
            expect(signed).toEqual([]);
            unreadable = false;
        }
        proof = { entered: createDeferred<void>(), release: createDeferred<void>() };
        releases.add(() => proof?.release.resolve());

        const connected = connect().then(() => 'connected', () => 'refused');
        await proof.entered.promise;
        await readEarly();
        expect(signed).toEqual([]);
        proof.release.resolve();

        if (answer !== 'the Home') {
            expect(await connected).toBe('refused');
            await readEarly();
            expect(signed).toEqual([]);
            return;
        }
        expect(await connected).toBe('connected');
        await readEarly();
        expect(signed).toEqual(expect.arrayContaining(['/v1/features/authenticated', '/v1/account/encryption/currentness',
            '/v2/cursor'].map(path => `${origin}${path}`)));
        expect(signed.filter(url => !url.startsWith(`${origin}/`))).toEqual([]);
        expect(scope.getActiveServerAccountScope()).toEqual({ serverId: runtime.getActiveServerSnapshot().serverId, accountId: home.accountId });
    });

    it('keeps the proven address of a connected Iroh Home through an outage, so its connection recovers by itself', async () => {
        const home = await addHome('outage-address');
        const identity = 'srv_outage_address';
        const { adoptHomeProfile } = await import('@/sync/domains/server/serverProfiles');
        await adoptHomeProfile({ source: 'manual', descriptorAuthority: 'current_connection_observation',
            descriptor: { v: 1, homeServerIdentityId: identity, canonicalServerUrl: home.serverUrl, revision: 1,
                endpoints: [{ kind: 'iroh', endpointId: 'a'.repeat(64) }, { kind: 'https', url: home.serverUrl }] } });
        let down = false;
        for (const path of ['/v1/features', '/v1/features/authenticated']) {
            homes.answer(home.serverId, path, { select: () => down ? { status: 503, body: {} }
                : { body: createRootLayoutFeaturesResponse({ capabilities: { serverIdentity: { serverIdentityId: identity } } }) } });
        }
        await restoreHome(home);

        down = true;
        await expect(connection.retryActiveServerConnection()).rejects.toThrow();
        expect(runtime.getActiveServerSnapshot().runtimeOrigin).toBe(home.serverUrl);

        down = false;
        const pings = () => homes.requests.filter(request => request.serverUrl === home.serverUrl
            && request.path === '/v1/auth/ping' && request.token !== null).length;
        const before = pings();
        const { invalidateAllServerReachabilitySupervisors } = await import('@/sync/runtime/connectivity/serverReachabilitySupervisorPool');
        await invalidateAllServerReachabilitySupervisors();
        await vi.waitFor(() => expect(pings()).toBeGreaterThan(before));
    });

    it.each(['an open features read', 'a features read of the Home it leaves', 'a cursor prefetch', 'a currentness read'] as const)(
    'never lends the connection of a newly selected Home to a sign-in of the Home it leaves (%s)', async (pending) => {
        browser = await installBrowserRuntimeForTests({ url: 'https://connection-switch.test' });
        const left = await addHome('left');
        const entered = await addHome('entered');
        if (!left.credentials || !entered.credentials) throw new Error('Both Homes need a signed-in Account');
        const featuresOf = (serverIdentityId: string) => createRootLayoutFeaturesResponse({
            capabilities: { serverIdentity: { serverIdentityId } } });
        homes.answer(left.serverId, '/v1/features/authenticated', { body: featuresOf('srv_left') });
        homes.answer(left.serverId, '/v2/cursor', { body: { cursor: 0, changesFloor: 0 } });
        await selectHome(left);

        // The entered Home is reached through its own carrier, which moves any request it is handed.
        const carried: Array<readonly [string, string | null]> = [];
        const homeCarrier: import('@/sync/runtime/homeCarrier').HomeCarrier = {
            endpointId: 'b'.repeat(64), readObservedPath: () => 'relay',
            request: async (url, init) => {
                carried.push([new URL(url).pathname, new Headers(init.headers).get('Authorization')]);
                return Response.json(featuresOf('srv_entered'));
            },
            createWebSocket: () => { throw new Error('This test opens no socket'); },
        };
        const features = await import('@/sync/api/capabilities/serverFeaturesClient');
        const { fetchAccountEncryptionCurrentness } = await import('@/sync/api/account/apiAccountEncryptionMode');
        const { sync } = await import('@/sync/sync');
        const credentials = left.credentials;
        const readsFeatures = pending.includes('features');
        const gate = readsFeatures ? await holdDeviceRead(key => key.startsWith('auth_credentials')) : null;
        const read: Promise<unknown> = pending === 'an open features read' ? features.getServerFeaturesSnapshot({ force: true })
            : pending === 'a features read of the Home it leaves' ? features.getServerFeaturesSnapshot({ serverId: left.serverId, force: true })
                : pending === 'a currentness read' ? fetchAccountEncryptionCurrentness(credentials).catch(() => null)
                    : Promise.resolve(sync.prefetchInitialChangesCursor(credentials));
        await gate?.started;

        // A real tab selection does not wait for the device-wide mutation lock.
        const selected = runtime.setActiveServer({ serverId: entered.serverId, scope: 'tab' });
        expect(runtime.publishActiveServerRuntimeOrigin({ target: runtime.captureActiveServerRuntimeTarget(),
            leaseId: 'entered-carrier', homeCarrier, carrier: 'iroh' })).toBe(true);
        expect(runtime.getActiveServerSnapshot().serverId).toBe(entered.serverId);
        gate?.release();
        await selected;
        const settled = await read;
        await flushHookEffects();

        expect(carried.filter(([, bearer]) => bearer === `Bearer ${credentials.token}`)).toEqual([]);
        expect(homes.requests.filter(request => request.token !== null && request.token !== credentials.token)).toEqual([]);
        if (!readsFeatures) return;
        expect(homes.requestsFor('/v1/features/authenticated')).toEqual([]);
        expect(features.getCachedServerFeaturesSnapshot({ serverId: left.serverId })).toBeNull();
        // Only the open read follows the focus. Either way the entered Home gets its own signed answer.
        expect(settled).toMatchObject(pending === 'an open features read'
            ? { status: 'ready', serverIdentityId: 'srv_entered' } : { status: 'error', reason: 'network' });
        expect(await features.getServerFeaturesSnapshot()).toMatchObject({ status: 'ready', serverIdentityId: 'srv_entered' });
        expect(carried).toEqual([['/v1/features/authenticated', `Bearer ${entered.credentials.token}`]]);
    });

    it('sends a features read over the prepared address it was given, not over the focused connection', async () => {
        const home = await addHome('prepared');
        if (!home.credentials) throw new Error('The Home needs a signed-in Account');
        homes.answer(home.serverId, '/v1/features/authenticated', { body: createRootLayoutFeaturesResponse() });
        await selectHome(home);
        const carried: string[] = [];
        expect(runtime.publishActiveServerRuntimeOrigin({ target: runtime.captureActiveServerRuntimeTarget(), leaseId: 'focused-carrier',
            carrier: 'iroh', homeCarrier: {
                endpointId: 'b'.repeat(64), readObservedPath: () => 'relay',
                request: async (url) => { carried.push(url); return Response.json(createRootLayoutFeaturesResponse()); },
                createWebSocket: () => { throw new Error('This test opens no socket'); },
            } })).toBe(true);
        const { refreshAuthenticatedServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        expect(await refreshAuthenticatedServerFeaturesSnapshot({ credentials: home.credentials, serverId: home.serverId, force: true,
            scopedTransport: { canonicalServerUrl: home.serverUrl, runtimeOrigin: home.serverUrl, carrier: 'https', release: async () => {} },
        })).toMatchObject({ status: 'ready' });
        expect(carried).toEqual([]);
        expect(homes.requestsFor('/v1/features/authenticated')).toHaveLength(1);
    });

    it('signs nothing more once a connected Iroh Home\'s address answers a reconnect as another Home, even after foregrounding', async () => {
        const home = await addHome('reassigned-address');
        if (!home.credentials) throw new Error('The Home needs a signed-in Account');
        const identity = 'srv_reassigned_address';
        const { adoptHomeProfile } = await import('@/sync/domains/server/serverProfiles');
        await adoptHomeProfile({ source: 'manual', descriptorAuthority: 'current_connection_observation',
            descriptor: { v: 1, homeServerIdentityId: identity, canonicalServerUrl: home.serverUrl, revision: 1,
                endpoints: [{ kind: 'iroh', endpointId: 'a'.repeat(64) }, { kind: 'https', url: home.serverUrl }] } });
        let answeringIdentity = identity;
        for (const path of ['/v1/features', '/v1/features/authenticated']) {
            homes.answer(home.serverId, path, { select: () => ({ body: createRootLayoutFeaturesResponse({
                capabilities: { serverIdentity: { serverIdentityId: answeringIdentity } } }) }) });
        }
        await restoreHome(home);
        expect(runtime.getActiveServerSnapshot().runtimeOrigin).toBe(home.serverUrl);
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);

        const { reactNativeWebAppState } = await import('@/dev/testkit/mocks/reactNative');
        const foreground = () => {
            reactNativeWebAppState.emit('background');
            reactNativeWebAppState.emit('active');
        };
        const { apiSocket } = await import('@/sync/api/session/apiSocket');
        const { StaleServerGenerationError } = await import('@/sync/http/client');
        homes.answer(home.serverId, '/v2/cursor', { body: { cursor: 0, changesFloor: 0 } });
        const readCursor = () => apiSocket.request('/v2/cursor', { cache: 'no-store' }, { retry: 'none' });
        foreground();
        await expect(readCursor()).resolves.toMatchObject({ status: 200 });
        await flushHookEffects();

        answeringIdentity = 'srv_another_home';
        await expect(connection.retryActiveServerConnection()).rejects.toThrow('identity-mismatch');
        expect.soft(connection.isAppliedActiveServerRuntimeAvailable()).toBe(false);
        const firstAfterRefusal = homes.requests.length;
        const stages: Array<{ step: string; signedPings: number }> = [];
        const record = (step: string) => {
            stages.push({ step, signedPings: homes.requests.slice(firstAfterRefusal)
                .filter(row => row.serverUrl === home.serverUrl && row.token !== null && row.path === '/v1/auth/ping').length });
        };
        const readiness = await import('@/sync/runtime/connectivity/serverReachabilitySupervisorPool');
        const phaseAfterRefusal = readiness.peekServerReachabilityState(home.serverUrl, home.credentials.token)?.phase;
        const { getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const { fetchAccountEncryptionCurrentness } = await import('@/sync/api/account/apiAccountEncryptionMode');
        const { sync } = await import('@/sync/sync');
        const { invalidateAllServerReachabilitySupervisors } = await import('@/sync/runtime/connectivity/serverReachabilitySupervisorPool');
        foreground();
        const configuredRead = await readCursor().catch((error: unknown) => error);
        expect.soft(configuredRead).toBeInstanceOf(StaleServerGenerationError);
        record('foreground configured read settled');
        const cancelCursor = sync.prefetchInitialChangesCursor(home.credentials);
        releases.add(cancelCursor);
        record('cursor requested');
        await getServerFeaturesSnapshot({ force: true });
        record('features settled');
        await expect(fetchAccountEncryptionCurrentness(home.credentials)).rejects.toThrow();
        record('currentness refused');
        await invalidateAllServerReachabilitySupervisors();
        record('readiness invalidated');
        await flushHookEffects();
        record('effects drained');
        const signedAfterRefusal = homes.requests.slice(firstAfterRefusal)
            .filter(request => request.serverUrl === home.serverUrl && request.token !== null)
            .map(request => request.path);
        expect(signedAfterRefusal, JSON.stringify({ phaseAfterRefusal, stages })).toEqual([]);

        answeringIdentity = identity;
        await expect(connection.retryActiveServerConnection()).resolves.toBeUndefined();
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
        await expect(readCursor()).resolves.toMatchObject({ status: 200 });
    });

    it('aborts in-flight server fetches before switching sync server', async () => {
        const homeA = await addHome('a');
        const homeB = await addHome('b');
        await restoreHome(homeA);
        const entered = createDeferred<void>();
        const released = createDeferred<void>();
        releases.add(() => released.resolve());
        let requestSignal: AbortSignal | null | undefined;
        homes.answer(homeA.serverId, '/v1/held-request', {
            select: (_input, request) => {
                requestSignal = request.signal;
                entered.resolve();
                return { body: {}, respondAfter: released.promise };
            },
        });
        const { serverFetch, StaleServerGenerationError } = await import('@/sync/http/client');
        const result = serverFetch('/v1/held-request', undefined, { includeAuth: false, retry: 'none' }).catch(error => error);
        await entered.promise;
        let abortedBeforeSyncApplication = false;
        subscriptions.add(connection.subscribeApplyingActiveServer(serverId => {
            if (serverId === homeB.serverId) abortedBeforeSyncApplication = requestSignal?.aborted === true;
        }));
        await selectHome(homeB);
        await connection.switchConnectionToActiveServer();
        expect(abortedBeforeSyncApplication).toBe(true);
        expect(await result).toBeInstanceOf(StaleServerGenerationError);
        expect(scope.getActiveServerAccountScope()).toEqual({ serverId: homeB.serverId, accountId: homeB.accountId });
    });

    it('applies latest server generation after a switch happens during an in-flight switch', async () => {
        const homeA = await addHome('a');
        const homeB = await addHome('b');
        const originalHome = await addHome('original');
        await restoreHome(originalHome);
        await selectHome(homeA);
        const gate = await holdDeviceRead(key => key.startsWith('device-local-settings-secret-key:v1:'));
        const first = connection.switchConnectionToActiveServer();
        await gate.started;
        const latest = await selectHome(homeB);
        const second = connection.switchConnectionToActiveServer();
        gate.release();
        await expect(first).resolves.toEqual(homeB.credentials);
        await expect(second).resolves.toEqual(homeB.credentials);
        expect(connection.getAppliedActiveServerSnapshot()).toEqual(expect.objectContaining({
            serverId: homeB.serverId, generation: latest.generation,
        }));
        expect(scope.getActiveServerAccountScope()).toEqual({ serverId: homeB.serverId, accountId: homeB.accountId });
    });

    it('does not return stale credentials when a newer Home is requested during the already-applied credential read', async () => {
        browser = await installBrowserRuntimeForTests({ url: 'https://connection-switch.test' });
        const homeA = await addHome('a');
        const homeB = await addHome('b');
        await restoreHome(homeA);
        const applied = connection.getAppliedActiveServerSnapshot();
        expect(connection.getAppliedActiveServerSnapshot()).toEqual(applied);
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
        const gate = await holdDeviceRead(key => key.startsWith('auth_credentials'));
        const alreadyAppliedRead = connection.switchConnectionToActiveServer();
        await Promise.race([gate.started, alreadyAppliedRead.then(() => {
            throw new Error('Credential lookup returned before reaching its platform boundary');
        })]);
        // A real tab selection does not wait for the device-wide mutation lock.
        await runtime.setActiveServer({ serverId: homeB.serverId, scope: 'tab' });
        const latest = runtime.getActiveServerSnapshot();
        expect(latest.serverId).toBe(homeB.serverId);
        const newerRequest = connection.switchConnectionToActiveServer();
        gate.release();
        await expect(alreadyAppliedRead).resolves.toEqual(homeB.credentials);
        await expect(newerRequest).resolves.toEqual(homeB.credentials);
        expect(connection.getAppliedActiveServerSnapshot()).toEqual(expect.objectContaining({
            serverId: homeB.serverId, serverUrl: homeB.serverUrl, generation: latest.generation,
        }));
    });

    it('keeps the bootstrapped connection when explicitly selecting the same Home again', async () => {
        const home = await addHome('a');
        await restoreHome(home);
        const original = connection.getAppliedActiveServerSnapshot();
        const availability: boolean[] = [];
        subscriptions.add(connection.subscribeAppliedActiveServerRuntimeAvailability(available => availability.push(available)));
        const latest = await selectHome(home);
        await connection.switchConnectionToActiveServer();
        expect(availability).toEqual([]);
        expect(connection.getAppliedActiveServerSnapshot()).toEqual(original);
        expect(latest.generation).toBe(original.generation);
    });

    it('republishes the same Home when its singleton transport becomes available again', async () => {
        const home = await addHome('a');
        await restoreHome(home);
        const applied: string[] = [];
        const availability: boolean[] = [];
        subscriptions.add(connection.subscribeAppliedActiveServer(serverId => applied.push(serverId)));
        subscriptions.add(connection.subscribeAppliedActiveServerRuntimeAvailability(available => availability.push(available)));
        await connection.restoreConnectionToActiveServer(home.credentials!);
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
        expect(scope.getActiveServerAccountScope()).toEqual({ serverId: home.serverId, accountId: home.accountId });
        expect(applied).toEqual([]);
        expect(availability).toEqual([false, true]);
    });

    it('keeps the retained Home unavailable after its singleton transport is disconnected', async () => {
        const home = await addHome('a');
        await restoreHome(home);
        const applied = connection.getAppliedActiveServerSnapshot();
        const lifetime = scope.captureActiveServerAccountScopeLifetime();
        expect(lifetime?.isCurrent()).toBe(true);
        await connection.disconnectActiveServerConnection();
        expect(connection.getAppliedActiveServerSnapshot()).toEqual(applied);
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(false);
        expect(scope.getActiveServerAccountScope()).toBeNull();
        expect(lifetime?.isCurrent()).toBe(false);
    });

    it('restores a disconnected Home at the same generation before reusing its applied shortcut', async () => {
        const home = await addHome('a');
        await restoreHome(home);
        const applied = connection.getAppliedActiveServerSnapshot();
        const retired = scope.captureActiveServerAccountScopeLifetime();
        await connection.disconnectActiveServerConnection();
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(false);
        await connection.retryActiveServerConnection();
        expect(connection.getAppliedActiveServerSnapshot()).toEqual(applied);
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
        expect(scope.getActiveServerAccountScope()).toEqual({ serverId: home.serverId, accountId: home.accountId });
        expect(scope.captureActiveServerAccountScopeLifetime()).not.toBe(retired);
        expect(retired?.isCurrent()).toBe(false);
    });

    it('starts Sync with the new credential when the same Home is signed into after a signed-out apply', async () => {
        const home = await addHome('a', null);
        const selected = await selectHome(home);
        await expect(connection.switchConnectionToActiveServer()).resolves.toBeNull();
        expect(scope.getActiveServerAccountScope()).toBeNull();
        await homes.switchAccount(home.serverId, 'account-a');
        const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
        const credentials = { token: createAccountTokenForTests('account-a') };
        await expect(connection.switchConnectionToActiveServer()).resolves.toEqual(credentials);
        expect(runtime.getActiveServerSnapshot().generation).toBe(selected.generation);
        expect(scope.getActiveServerAccountScope()).toEqual({ serverId: home.serverId, accountId: 'account-a' });
        const lifetime = scope.captureActiveServerAccountScopeLifetime();
        await expect(connection.switchConnectionToActiveServer()).resolves.toEqual(credentials);
        expect(scope.captureActiveServerAccountScopeLifetime()).toBe(lifetime);
        expect(lifetime?.isCurrent()).toBe(true);
    });

    it('retires Sync when the same Home signs out, and restarts it for the next credential', async () => {
        const home = await addHome('a');
        await restoreHome(home);
        const generation = runtime.getActiveServerSnapshot().generation;
        const retired = scope.captureActiveServerAccountScopeLifetime();
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        expect(await TokenStorage.removeCredentialsForServerUrl(home.serverUrl, { serverId: home.serverId })).toBe(true);
        await expect(connection.switchConnectionToActiveServer()).resolves.toBeNull();
        expect(scope.getActiveServerAccountScope()).toBeNull();
        expect(retired?.isCurrent()).toBe(false);
        await homes.switchAccount(home.serverId, 'account-a2');
        const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
        await expect(connection.switchConnectionToActiveServer()).resolves.toEqual({ token: createAccountTokenForTests('account-a2') });
        expect(runtime.getActiveServerSnapshot().generation).toBe(generation);
        expect(scope.getActiveServerAccountScope()).toEqual({ serverId: home.serverId, accountId: 'account-a2' });
    });

    it('publishes only the focused Home whose full Sync application has completed', async () => {
        const homeA = await addHome('a');
        const homeB = await addHome('b');
        const originalHome = await addHome('original');
        await restoreHome(originalHome);
        const retained = connection.getAppliedActiveServerSnapshot();
        await selectHome(homeA);
        const gate = await holdDeviceRead(key => key.startsWith('device-local-settings-secret-key:v1:'));
        const applied: string[] = [];
        const applying: string[] = [];
        subscriptions.add(connection.subscribeAppliedActiveServer(serverId => applied.push(serverId)));
        subscriptions.add(connection.subscribeApplyingActiveServer(serverId => applying.push(serverId)));
        const first = connection.switchConnectionToActiveServer();
        await gate.started;
        const latest = await selectHome(homeB);
        const second = connection.switchConnectionToActiveServer();
        expect(connection.getAppliedActiveServerSnapshot()).toEqual(retained);
        expect(applied).toEqual([]);
        expect(applying).toEqual([homeA.serverId]);
        gate.release();
        await Promise.all([first, second]);
        expect(connection.getAppliedActiveServerSnapshot()).toEqual(expect.objectContaining({ serverId: homeB.serverId, generation: latest.generation }));
        expect(applied).toEqual([homeB.serverId]);
        expect(applying).toEqual([homeA.serverId, homeB.serverId]);
    });

    it('withdraws the singleton transport before the former applied Home is reset for a new target', async () => {
        const homeA = await addHome('a');
        const homeB = await addHome('b');
        await restoreHome(homeA);
        const retained = connection.getAppliedActiveServerSnapshot();
        await selectHome(homeB);
        const gate = await holdDeviceRead(key => key.startsWith('device-local-settings-secret-key:v1:'));
        const pendingSwitch = connection.switchConnectionToActiveServer();
        await gate.started;
        expect(connection.getAppliedActiveServerSnapshot()).toEqual(retained);
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(false);
        const queryRuntime = await import('@/sync/domains/session/listing/sessionListQueryRuntime');
        expect(queryRuntime.isSyncOwnedOrdinarySessionListHome(homeA.serverId)).toBe(false);
        expect(queryRuntime.isSyncOwnedOrdinarySessionListHome(homeB.serverId)).toBe(false);
        const targetSessionRequests = () => homes.requests.filter(request => request.serverId === homeB.serverId
            && request.path.startsWith('/v2/sessions'));
        expect(targetSessionRequests()).toEqual([]);
        // A staged/applying Home is withdrawn from concurrent ownership too;
        // the real query owner reports unavailability rather than borrowing Sync.
        await expect(queryRuntime.fetchSessionListQueryPageForHome(homeB.serverId, {
            source: { kind: 'ordinary', path: '/v2/sessions', allowV1Fallback: false },
            membership: 'ordinary', signal: new AbortController().signal,
        })).rejects.toMatchObject({ code: 'home_unavailable' });
        expect(targetSessionRequests()).toEqual([]);
        gate.release();
        await pendingSwitch;
        expect(connection.getAppliedActiveServerSnapshot()).toEqual(expect.objectContaining({ serverId: homeB.serverId }));
        expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
    });

    it('reapplies valid E2EE material when the same Account bearer changes its content key', async () => {
        const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
        const token = createAccountTokenForTests('account-a');
        const credentialsFor = (seed: number) => {
            const pair = tweetnacl.box.keyPair.fromSecretKey(new Uint8Array(32).fill(seed));
            const material = createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
                material: { type: 'dataKey', machineKey: pair.secretKey }, dataKeyPublicKey: pair.publicKey });
            return { credentials: { token, encryption: { publicKey: encodeBase64(pair.publicKey), machineKey: encodeBase64(pair.secretKey) } },
                fingerprint: convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(material.contentPublicKeyFingerprint) };
        };
        const original = credentialsFor(7);
        const refreshed = credentialsFor(8);
        let binding = original;
        const mode = createDeferred<void>();
        let holdMode = false;
        const serverId = await homes.addHome({ name: 'material', serverUrl: 'https://material.example.test',
            accountId: 'account-a', credentials: original.credentials, accountEncryptionMode: 'e2ee' });
        homes.answer(serverId, '/v1/account/encryption', { body: { mode: 'e2ee', updatedAt: 1 },
            select: () => holdMode ? { body: { mode: 'e2ee', updatedAt: 1 }, respondAfter: mode.promise } : undefined });
        homes.answer(serverId, '/v1/account/encryption/currentness', { select: () => ({ body: { mode: 'e2ee', version: 1,
            signingKeyFingerprint: null, contentKeyFingerprint: binding.fingerprint, updatedAt: 1,
            recipientEnvelopeReadiness: { status: 'available' } } }) });
        homes.answer(serverId, `POST ${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: ProjectAccountRowListResponseV1Schema.parse({
            status: 'listed', coverage: 'complete', rows: [],
        }) });
        await runtime.setActiveServer({ serverId });
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const home = (await import('@/sync/domains/server/serverProfiles')).getServerProfileById(serverId)!;
        expect(await TokenStorage.setCredentialsForServerUrl(home.serverUrl, { serverId }, original.credentials)).toBe(true);
        await connection.switchConnectionToActiveServer();
        const { storage } = await import('@/sync/domains/state/storage');
        const { resolveServerProfileScopeIdForIdentifier } = await import('@/sync/domains/server/serverProfiles');
        storage.getState().activateProfileScope({ serverId: resolveServerProfileScopeIdForIdentifier(serverId), accountId: 'account-a' });
        const lifetime = scope.captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected current E2EE Account owner');
        binding = refreshed;
        expect(await TokenStorage.setCredentialsForServerUrl(home.serverUrl, { serverId }, refreshed.credentials)).toBe(true);
        holdMode = true;
        const switching = connection.switchConnectionToActiveServer();
        try {
            await flushHookEffects({ cycles: 30 });
            expect(lifetime.isCurrent()).toBe(false);
            mode.resolve();
            expect(await switching).toEqual(refreshed.credentials);
            expect(connection.isAppliedActiveServerRuntimeAvailable()).toBe(true);
        } finally {
            mode.resolve();
            await switching;
        }
    });
});
