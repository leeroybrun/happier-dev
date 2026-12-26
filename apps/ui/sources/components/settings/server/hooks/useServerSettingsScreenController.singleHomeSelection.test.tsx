import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { renderHook } from '@/dev/testkit/hooks/renderHook';

const routerReplace = vi.hoisted(() => vi.fn());
vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock();
});
vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock({ router: { replace: routerReplace }, params: {} }).module;
});
vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock().module;
});
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({ translate: (key) => key });
});

const harness = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(harness);
installDisconnectedServerSocketBoundary();
beforeAll(async () => {
    vi.stubEnv('EXPO_PUBLIC_SYSTEM_TASKS_RUNNER_MODE', 'unavailable');
    await loadSyncSingletonForTests();
});
beforeEach(async () => {
    routerReplace.mockClear();
    await harness.reset();
});
afterEach(standardCleanup);
afterAll(() => vi.unstubAllEnvs());

describe('useServerSettingsScreenController single-Home selection', () => {
    it('projects a stale legacy group target without writing Home selection when Settings opens', async () => {
        const home = await harness.addHome({ name: 'A', serverUrl: 'https://a.example.test', accountId: null });
        const { storage } = await import('@/sync/domains/state/storage');
        const { loadHomeViewState, getServerProfileById, subscribeHomeViewState } = await import('@/sync/domains/server/serverProfiles');
        const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
        const { useServerSettingsScreenController } = await import('./useServerSettingsScreenController');
        const profile = getServerProfileById(home);
        if (!profile) throw new Error('Expected the saved Home');
        expect(loadHomeViewState()).toBeNull();
        storage.getState().applySettingsLocal({
            serverSelectionActiveTargetKind: 'group',
            serverSelectionActiveTargetId: 'removed-group',
        });

        let writes = 0;
        const stop = subscribeHomeViewState(() => { writes += 1; });
        try {
            const hook = await renderHook(() => useServerSettingsScreenController(), {
                wrapper: ({ children }) => <InjectedAuthProvider credentials={null}>{children}</InjectedAuthProvider>,
            });
            expect(hook.getCurrent().activeGroupId).toBeNull();
            expect(hook.getCurrent().activeServerId).toBe(home);
            expect(writes).toBe(0);
            expect(loadHomeViewState()).toBeNull();
            await act(async () => { await hook.getCurrent().onSwitchServer(profile, 'device'); });
            expect(writes).toBe(1);
            expect(loadHomeViewState()).toMatchObject({ activeTargetKind: 'server', activeTargetId: home });
        } finally {
            stop();
        }
    });

    it.each([true, false])('selecting a Home leaves group mode through the canonical HomeView owner (signed in: %s)', async (signedIn) => {
        const accountId = signedIn ? 'owner' : null;
        const a = await harness.addHome({ name: 'A', serverUrl: 'https://a.example.test', accountId });
        const b = await harness.addHome({ name: 'B', serverUrl: 'https://b.example.test', accountId });
        const { updateEffectiveHomeViewState, loadEffectiveHomeViewState } = await import('@/sync/domains/server/selection/homeViewSelectionState');
        await updateEffectiveHomeViewState(() => ({
            version: 1,
            groups: [{ id: 'grp-ab', name: 'A+B', serverIds: [a, b], presentation: 'grouped' }],
            activeTargetKind: 'group', activeTargetId: 'grp-ab',
        }), { scope: 'device' });

        const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
        const { useServerSettingsScreenController } = await import('./useServerSettingsScreenController');
        const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
        const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
        const profile = getServerProfileById(a);
        if (!profile) throw new Error('Expected saved Home A');
        const hook = await renderHook(() => useServerSettingsScreenController(), {
            wrapper: ({ children }) => <InjectedAuthProvider credentials={null}>{children}</InjectedAuthProvider>,
        });

        await act(async () => { await hook.getCurrent().onSwitchServer(profile, 'device'); });

        expect(loadEffectiveHomeViewState()).toMatchObject({
            activeTargetKind: 'server', activeTargetId: a,
            groups: [{ id: 'grp-ab', serverIds: [a, b] }],
        });
        expect(getActiveServerSnapshot().serverId).toBe(a);
        expect(hook.getCurrent().activeGroupId).toBeNull();
        expect(hook.getCurrent().activeServerId).toBe(a);
        if (signedIn) {
            expect(routerReplace).not.toHaveBeenCalled();
        } else {
            expect(routerReplace).toHaveBeenCalledExactlyOnceWith('/');
        }
    });

    it('says why a Home that cannot be reached did not open and stays on the current one', async () => {
        const a = await harness.addHome({ name: 'A', serverUrl: 'https://a.example.test', accountId: 'owner' });
        const b = await harness.addHome({
            name: 'B', serverUrl: 'http://b.example.test', serverIdentityId: 'srv_b', accountId: 'owner', active: false,
        });
        harness.answer(b, '/v1/features', { select: () => { throw new TypeError('Failed to fetch'); } });
        const { Modal } = await import('@/modal');
        const alert = vi.mocked(Modal.alert);
        alert.mockClear();
        const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
        const { useServerSettingsScreenController } = await import('./useServerSettingsScreenController');
        const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
        const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
        const profile = getServerProfileById(b);
        if (!profile) throw new Error('Expected saved Home B');
        const hook = await renderHook(() => useServerSettingsScreenController(), {
            wrapper: ({ children }) => <InjectedAuthProvider credentials={null}>{children}</InjectedAuthProvider>,
        });

        await act(async () => { await hook.getCurrent().onSwitchServer(profile, 'device'); });

        expect(alert).toHaveBeenCalledExactlyOnceWith('common.error', 'pluginRuntime.homeUnreachableReason');
        expect(getActiveServerSnapshot().serverId).toBe(a);
        expect(routerReplace).not.toHaveBeenCalled();
    });
});
