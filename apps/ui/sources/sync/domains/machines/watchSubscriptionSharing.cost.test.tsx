import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { UsageAnalyticsQueryBatchRequestSchema, type UsageAnalyticsQueryResponse } from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import { RPC_ERROR_CODES, RpcError } from '@happier-dev/protocol/rpcErrors';

import { createDeferred } from '@/dev/testkit';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createHydratedPlainMachineFixture, createMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createAccountTokenForTests, createHomeGovernanceHarness, installHomeGovernanceBoundaries, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { publishMachineInventoryForTest } from '@/dev/testkit/harness/machinePresence';
import { installDisconnectedServerSocketBoundary, installSocketIoClientFactoryBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createSocketIoBoundaryStub } from '@/dev/testkit/mocks/socketIo';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { createMachineGuardViewFixture } from './guard/guardViewFixtures';

// Mock only the authenticated machine RPC boundary; hooks, credential scopes, and shared stores stay real.
const network = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', async () => {
    const { createServerScopedMachineRpcBoundaryMock } = await import('@/dev/testkit/mocks/serverScopedRpc');
    return createServerScopedMachineRpcBoundaryMock(network.execute);
});

const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);
installDisconnectedServerSocketBoundary();

const { apiSocket } = await import('@/sync/api/session/apiSocket');
const { storage } = await import('@/sync/domains/state/storageStore');
const { syncPerformanceTelemetry } = await import('@/sync/runtime/syncPerformanceTelemetry');
const { getActiveServerSnapshot, setActiveServer } = await import('@/sync/domains/server/serverRuntime');
const { machineProcessesStore, scopedMachineProcessesStore } = await import('./processes/machineProcessesStore');
const { useMachineProcesses, useMachineSessionSummary, useScopedMachineProcesses } = await import('./processes/useMachineProcesses');
const { useMachinePresenceSummary } = await import('./reachability/useMachinePresenceSummary');
const { recordMachineRequestFailed, recordMachineRequestSucceeded } = await import('./reachability/machineReachability');
const { machineGuardStore } = await import('./guard/machineGuardStore');
const { useMachineGuardView } = await import('./guard/useMachineGuardView');

const beforeState = storage.getState();

beforeEach(async () => {
    await homes.reset();
    await loadSyncSingletonForTests();
});

afterEach(async () => {
    standardCleanup();
    machineProcessesStore.reset();
    scopedMachineProcessesStore.reset();
    machineGuardStore.reset();
    network.execute.mockReset();
    storage.setState(beforeState);
    await homes.reset();
});

it('shares one list and one parked daemon.processes.watch across sibling active and passive consumers without re-arming on presence ticks', async () => {
    const serverId = await homes.addHome({
        name: 'Processes Cost',
        serverUrl: 'https://processes-cost.test',
        serverIdentityId: 'srv_processes_cost',
        accountId: 'owner',
        currentAccount: true,
    });
    const machine = createMachineFixture({
        id: 'm1',
        active: true,
        activeAt: Date.now(),
        daemonStateVersion: 1,
    });
    storage.setState({ profileScope: { serverId, accountId: 'owner' } });
    await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [machine]);

    const calls: Array<{ method: string; payload: unknown }> = [];
    const watchSignals: AbortSignal[] = [];
    network.execute.mockImplementation(async (input: { method: string; payload?: unknown; signal?: AbortSignal }) => {
        calls.push({ method: input.method, payload: input.payload });
        if (input.method === RPC_METHODS.DAEMON_PROCESSES_WATCH) {
            if (input.signal) watchSignals.push(input.signal);
            return new Promise(resolve => input.signal?.addEventListener('abort', () => resolve({ changed: false }), { once: true }));
        }
        return {
            v: 1,
            machineId: 'm1',
            capturedAtMs: 1000,
            state: 'live',
            platform: 'linux',
            evidenceModel: 'fenced',
            owners: [],
            leftBehind: [],
            totals: { happier: { processCount: 0, memoryBytes: 0 }, leftBehind: { processCount: 0, memoryBytes: 0 } },
        };
    });

    function SiblingProcessesConsumers() {
        // Overview active consumer + sibling active consumer + Ask-style passive observer (active: false).
        useMachineProcesses({ serverId, machineId: 'm1', scope: 'happier', view: 'owners', online: true, enabled: true });
        useMachineProcesses({ serverId, machineId: 'm1', scope: 'happier', view: 'owners', online: true, enabled: true });
        useMachineProcesses({ serverId, machineId: 'm1', scope: 'happier', view: 'owners', active: false });
        return null;
    }

    const screen = await renderScreen(<SiblingProcessesConsumers />);
    try {
        await act(async () => {
            await vi.waitFor(() => expect(watchSignals).toHaveLength(1));
        });
        // Unrelated machine presence ticks must not tear down or re-issue the parked watch.
        await act(async () => {
            await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [
                { ...machine, activeAt: machine.activeAt + 1000, daemonStateVersion: 2 },
            ]);
        });
        expect(calls.filter(c => c.method === RPC_METHODS.MACHINES_PROCESSES_LIST)).toHaveLength(1);
        expect(calls.filter(c => c.method === RPC_METHODS.DAEMON_PROCESSES_WATCH)).toHaveLength(1);
        expect(watchSignals[0]?.aborted).toBe(false);
    } finally {
        await screen.unmount();
    }
});

it('shares one baseline and one parked daemon.guard.watch across sibling consumers without re-arming on presence ticks', async () => {
    const serverId = await homes.addHome({
        name: 'Guard Cost',
        serverUrl: 'https://guard-cost.test',
        serverIdentityId: 'srv_guard_cost',
        accountId: 'owner',
        currentAccount: true,
    });
    homes.answer(serverId, '/v2/account/settings', { body: { content: { t: 'plain', v: {} }, version: 1 } });
    const machine = createMachineFixture({
        id: 'm1',
        active: true,
        activeAt: Date.now(),
        daemonStateVersion: 1,
        storageMode: 'plain',
        isShared: false,
        metadata: { host: 'Guard machine', platform: 'linux', happyCliVersion: '0.3.0', happyHomeDir: '/home/test/.happier', homeDir: '/home/test' },
        access: { role: 'manage', custodian: { accountId: 'owner', displayName: 'Owner' }, resourceMode: 'plain', accessState: 'ready' },
    });
    await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [machine]);

    const guardCalls: Array<{ since?: number }> = [];
    const parkedSignals: AbortSignal[] = [];
    network.execute.mockImplementation(async (input: { method: string; payload?: { since?: number }; signal?: AbortSignal }) => {
        if (input.method !== RPC_METHODS.DAEMON_GUARD_WATCH) throw new Error(`unexpected ${input.method}`);
        guardCalls.push({ since: input.payload?.since });
        if (input.payload?.since === undefined) {
            return { changed: true, since: 1, view: createMachineGuardViewFixture() };
        }
        if (input.signal) parkedSignals.push(input.signal);
        return new Promise(resolve => input.signal?.addEventListener('abort', () => resolve({ changed: false }), { once: true }));
    });

    function SiblingGuardConsumers() {
        useMachineGuardView({ serverId, machineId: 'm1' });
        useMachineGuardView({ serverId, machineId: 'm1' });
        return null;
    }

    const screen = await renderScreen(<SiblingGuardConsumers />);
    try {
        await act(async () => {
            await vi.waitFor(() => expect(parkedSignals).toHaveLength(1));
        });
        await act(async () => {
            await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [
                { ...machine, activeAt: machine.activeAt + 1000, daemonStateVersion: 2 },
            ]);
        });
        expect(guardCalls).toEqual([{ since: undefined }, { since: 1 }]);
        expect(parkedSignals[0]?.aborted).toBe(false);
    } finally {
        await screen.unmount();
    }
});


async function connectResourcesHome(serverId: string, serverUrl: string) {
    const socket = createSocketIoBoundaryStub({ autoConnect: false });
    const factory = installSocketIoClientFactoryBoundary(() => socket.socket);
    // The full Sync initializer binds this same publication when starting the app.
    const stopPublishingSocketStatus = apiSocket.onStatusChange(status => storage.getState().setSocketStatus(status));
    apiSocket.initialize({ endpoint: serverUrl, serverId, token: createAccountTokenForTests('owner'),
        request: async () => Response.json({ cursor: 0, changesFloor: 0 }),
    }, null);
    await vi.waitFor(() => expect(socket.socket.connect).toHaveBeenCalled());
    socket.trigger('connect');
    return { socket, disconnect() {
        apiSocket.disconnect();
        stopPublishingSocketStatus();
        factory.dispose();
    } };
}

async function exerciseScopedResourcesConnection(errorCode?: typeof RPC_ERROR_CODES.FORBIDDEN
    | typeof RPC_ERROR_CODES.MACHINE_REACH_DENIED | typeof RPC_ERROR_CODES.TEAM_AUTHENTICATION_REQUIRED) {
    const serverUrl = 'https://session-resources.test';
    const serverId = await homes.addHome({
        name: 'Session Resources', serverUrl,
        serverIdentityId: 'srv_session_resources', accountId: 'owner', currentAccount: true,
    });
    await setActiveServer({ serverId, scope: 'tab' });
    const machine = createMachineFixture({ id: 'm1', active: true, activeAt: Date.now() });
    storage.setState({ profileScope: { serverId, accountId: 'owner' } });
    await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [machine]);

    const { socket, disconnect } = await connectResourcesHome(serverId, serverUrl);

    const second = createDeferred<unknown>();
    const parks: Array<ReturnType<typeof createDeferred<unknown>>> = [];
    const snapshot = (observedAtMs: number) => ({
        changed: true, cursor: `sample-${observedAtMs}`,
        answer: { kind: 'detail', sessionId: 's1', state: 'live', platform: 'linux', evidenceModel: 'fenced',
            observedAtMs, total: { state: 'empty' }, associatedOwners: [] },
    });
    let reads = 0;
    network.execute.mockImplementation(async (input: { method: string; payload?: { cursor?: string }; signal?: AbortSignal }) => {
        expect(input.method).toBe(RPC_METHODS.DAEMON_PROCESSES_WATCH_SCOPED_V1);
        if (!input.payload?.cursor) {
            reads += 1;
            return reads === 2 ? second.promise : snapshot(Math.min(reads, 4) * 1000);
        }
        const park = createDeferred<unknown>();
        parks.push(park);
        input.signal?.addEventListener('abort', () => park.resolve({ changed: false }), { once: true });
        return park.promise;
    });
    const selector = { kind: 'detail', sessionId: 's1' } as const;
    const drillIn = { ...selector, process: { ref: 'a' } };
    const viewed: { value?: ReturnType<typeof useScopedMachineProcesses>; summaryHeld?: boolean } = {};
    function Detail({ selected }: { selected?: boolean }) {
        viewed.value = useScopedMachineProcesses({ machineId: machine.id, serverId, selector: selected ? drillIn : selector });
        viewed.summaryHeld = useMachineSessionSummary({ machineId: machine.id, serverId, sessionId: 's1', active: false }).held;
        return null;
    }
    const previousTelemetry = syncPerformanceTelemetry.isEnabled();
    syncPerformanceTelemetry.configure({ enabled: true });
    const socketSelectorRuns = () => syncPerformanceTelemetry.snapshot().events
        .find(event => event.name === 'sync.store.storage.selector.selectSessionResourcesHomeSocketStatus')?.count ?? 0;
    const screen = await renderScreen(<Detail />);
    try {
        await vi.waitFor(() => expect(parks).toHaveLength(1));
        expect(viewed.value?.answer).toMatchObject({ observedAtMs: 1000 });
        expect.soft(viewed.value).toMatchObject({ connection: 'live' });

        if (errorCode) {
            await act(async () => parks[0].reject(new RpcError('Access withdrawn', errorCode)));
            await vi.waitFor(() => expect(viewed.value).toMatchObject({ connection: 'refused', answer: null, failure: { errorCode } }));
            return;
        }

        await screen.update(<Detail selected />);
        await vi.waitFor(() => expect(reads).toBe(2));
        expect.soft(viewed.value).toMatchObject({ connection: 'live' });
        await act(async () => second.resolve(snapshot(2000)));
        await vi.waitFor(() => expect(parks).toHaveLength(2));
        await screen.update(<Detail />);
        await vi.waitFor(() => expect(parks).toHaveLength(3));
        expect.soft(viewed.value).toMatchObject({ connection: 'live', answer: { observedAtMs: 3000 } });

        const beforeUnrelatedWrite = socketSelectorRuns();
        expect(beforeUnrelatedWrite).toBeGreaterThan(0);
        await act(async () => storage.setState(state => ({ isDataReady: !state.isDataReady })));
        expect.soft(socketSelectorRuns() - beforeUnrelatedWrite).toBe(0);
        const beforeDisconnect = socketSelectorRuns();
        await act(async () => socket.trigger('disconnect', 'transport close'));
        expect(socketSelectorRuns()).toBeGreaterThan(beforeDisconnect);
        expect(viewed.summaryHeld).toBe(true);
        expect.soft(viewed.value).toMatchObject({ connection: 'reconnecting', answer: { observedAtMs: 3000 } });
        await act(async () => recordMachineRequestFailed({ serverId, accountId: 'owner', machineId: machine.id }));
        expect.soft(viewed.value).toMatchObject({ connection: 'reconnecting', answer: { observedAtMs: 3000 } });
        await act(async () => socket.trigger('connect'));
        await vi.waitFor(() => expect(viewed.value?.answer).toMatchObject({ observedAtMs: 4000 }));
        expect.soft(viewed.value).toMatchObject({ connection: 'live' });
    } finally {
        second.resolve(snapshot(2000));
        await screen.unmount();
        disconnect();
        syncPerformanceTelemetry.configure({ enabled: previousTelemetry });
        syncPerformanceTelemetry.reset();
    }
}

it('skips socket selectors on unrelated writes and holds Session readings across a Home outage', () => exerciseScopedResourcesConnection());

it.each([
    RPC_ERROR_CODES.FORBIDDEN,
    RPC_ERROR_CODES.MACHINE_REACH_DENIED,
    RPC_ERROR_CODES.TEAM_AUTHENTICATION_REQUIRED,
])('clears a previously disclosed reading on %s', errorCode => exerciseScopedResourcesConnection(errorCode));


it.each(['paused', 'offline'] as const)('clears a previously disclosed reading when the Machine leaves the inventory while %s', async mode => {
    const serverId = await homes.addHome({
        name: 'Resources Inventory', serverUrl: 'https://resources-inventory.test',
        serverIdentityId: 'srv_resources_inventory', accountId: 'owner', currentAccount: true,
    });
    await setActiveServer({ serverId, scope: 'tab' });
    const scope = { serverId, accountId: 'owner' };
    const machine = createHydratedPlainMachineFixture({ id: 'm1', accountId: scope.accountId,
        machine: { active: true, activeAt: Date.now(), presenceProtocolVersion: 1 } });
    await publishMachineInventoryForTest(scope, [machine]);
    const parks: AbortSignal[] = [];
    network.execute.mockImplementation(async (input: { payload?: { cursor?: string }; signal: AbortSignal }) => {
        if (input.payload?.cursor) {
            parks.push(input.signal);
            return new Promise(resolve => input.signal.addEventListener('abort', () => resolve({ changed: false }), { once: true }));
        }
        return { changed: true, cursor: 'inventory-sample', answer: {
            kind: 'detail', sessionId: 's1', state: 'live', platform: 'linux', evidenceModel: 'fenced',
            observedAtMs: 1000, total: { state: 'empty' }, associatedOwners: [],
        } };
    });
    const selector = { kind: 'detail', sessionId: 's1' } as const;
    const viewed: { value?: ReturnType<typeof useScopedMachineProcesses>; presence?: boolean | null } = {};
    function Detail({ active = true }: { active?: boolean }) {
        viewed.presence = useMachinePresenceSummary(serverId, machine.id).presenceOnline;
        viewed.value = useScopedMachineProcesses({ machineId: machine.id, serverId, selector, active });
        return null;
    }
    const screen = await renderScreen(<Detail />);
    try {
        await vi.waitFor(() => expect(parks).toHaveLength(1));
        expect(viewed.value?.answer).toMatchObject({ observedAtMs: 1000 });
        if (mode === 'paused') await screen.update(<Detail active={false} />);
        else {
            expect(viewed.presence).toBe(true);
            await act(async () => storage.getState().applyMachineActivityUpdates(
                [{ id: machine.id, active: false, activeAt: machine.activeAt }],
                { sourceServerId: scope.serverId, sourceAccountId: scope.accountId },
            ));
            expect(viewed.presence).toBe(false);
        }
        expect.soft(viewed.value).toMatchObject({ connection: mode, answer: { observedAtMs: 1000 } });
        expect(parks[0]?.aborted).toBe(true);
        await act(async () => publishMachineInventoryForTest(scope, []));
        expect.soft(viewed.value).toMatchObject({ connection: 'refused', answer: null });
        expect(network.execute).toHaveBeenCalledTimes(2);
    } finally { await screen.unmount(); }
});

it.each(['Session Resources', 'Machine Processes'] as const)('%s asks again on Retry after Home could not reach an online Machine', async surface => {
    const serverId = await homes.addHome({ name: 'Unanswered', serverUrl: 'https://unanswered.test',
        serverIdentityId: 'srv_unanswered', accountId: 'owner', currentAccount: true });
    await setActiveServer({ serverId, scope: 'tab' });
    const machine = createHydratedPlainMachineFixture({ id: 'm1', accountId: 'owner',
        machine: { active: true, activeAt: Date.now(), presenceProtocolVersion: 1 } });
    await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [machine]);
    storage.setState({ profileScope: { serverId, accountId: 'owner' } });
    storage.getState().setSocketStatus('connected');
    const request = { serverId, accountId: 'owner', machineId: machine.id };
    recordMachineRequestFailed(request);
    let answers = false;
    // The mocked carrier publishes the same request verdict as the real one.
    network.execute.mockImplementation(async (input: { method: string; payload?: { cursor?: string; since?: number }; signal?: AbortSignal }) => {
        const parked = surface === 'Session Resources' ? input.payload?.cursor !== undefined : input.method === RPC_METHODS.DAEMON_PROCESSES_WATCH;
        if (parked) {
            return new Promise(resolve => input.signal?.addEventListener('abort', () => resolve({ changed: false }), { once: true }));
        }
        if (!answers) {
            recordMachineRequestFailed(request);
            throw new RpcError('Machine unavailable', RPC_ERROR_CODES.METHOD_NOT_AVAILABLE);
        }
        recordMachineRequestSucceeded(request);
        return surface === 'Session Resources' ? { changed: true, cursor: 'answered', answer: { kind: 'detail', sessionId: 's1',
            state: 'live', platform: 'linux', evidenceModel: 'fenced', observedAtMs: 1000, total: { state: 'empty' }, associatedOwners: [] } }
            : { v: 1, machineId: machine.id, capturedAtMs: 1000, state: 'live', platform: 'linux', evidenceModel: 'fenced', owners: [], leftBehind: [],
                totals: { happier: { processCount: 0, memoryBytes: 0 }, leftBehind: { processCount: 0, memoryBytes: 0 } } };
    });
    const selector = { kind: 'detail', sessionId: 's1' } as const;
    const viewed: { online?: boolean | null; answered?: boolean; cause?: string; active?: boolean; retry?: () => void } = {};
    function SessionReader() {
        const value = useScopedMachineProcesses({ machineId: machine.id, serverId, selector });
        viewed.online = useMachinePresenceSummary(serverId, machine.id).presenceOnline;
        Object.assign(viewed, { answered: value.answer !== null, cause: value.connection, active: value.active, retry: value.retry });
        return null;
    }
    function MachineReader() {
        const value = useMachineProcesses({ machineId: machine.id, serverId, scope: 'happier', view: 'owners' });
        viewed.online = useMachinePresenceSummary(serverId, machine.id).presenceOnline;
        Object.assign(viewed, { answered: value.answer !== null, cause: value.status, active: value.active, retry: value.retry });
        return null;
    }
    const screen = await renderScreen(surface === 'Session Resources' ? <SessionReader /> : <MachineReader />);
    const press = () => act(async () => { viewed.retry!(); });
    try {
        // Presence says online, and no automatic read runs against the failed request.
        expect(viewed).toMatchObject({ online: true, answered: false, active: false, cause: surface === 'Session Resources' ? 'stale' : 'unavailable' });
        expect(network.execute).not.toHaveBeenCalled();
        await press();
        await vi.waitFor(() => expect(network.execute).toHaveBeenCalled());
        await vi.waitFor(() => expect(viewed).toMatchObject({ answered: false, cause: surface === 'Session Resources' ? 'stale' : 'error' }));
        const asked = network.execute.mock.calls.length;
        answers = true;
        await press();
        await vi.waitFor(() => expect(viewed).toMatchObject({ answered: true, active: true, cause: surface === 'Session Resources' ? 'live' : 'ready' }));
        expect(network.execute.mock.calls.length).toBeGreaterThan(asked);
    } finally { await screen.unmount(); }
});

it('keeps the last reading when a Retry fails', async () => {
    const serverId = await homes.addHome({ name: 'Retry Held', serverUrl: 'https://retry-held.test',
        serverIdentityId: 'srv_retry_held', accountId: 'owner', currentAccount: true });
    await setActiveServer({ serverId, scope: 'tab' });
    const machine = createHydratedPlainMachineFixture({ id: 'm1', accountId: 'owner',
        machine: { active: true, activeAt: Date.now(), presenceProtocolVersion: 1 } });
    await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [machine]);
    storage.getState().setSocketStatus('connected');
    let reads = 0;
    network.execute.mockImplementation(async (input: { payload?: { cursor?: string }; signal: AbortSignal }) => {
        if (input.payload?.cursor) {
            return new Promise(resolve => input.signal.addEventListener('abort', () => resolve({ changed: false }), { once: true }));
        }
        reads += 1;
        if (reads > 1) throw new RpcError('Machine unavailable', RPC_ERROR_CODES.METHOD_NOT_AVAILABLE);
        return { changed: true, cursor: 'held', answer: { kind: 'detail', sessionId: 's1', state: 'live', platform: 'linux',
            evidenceModel: 'fenced', observedAtMs: 1000, total: { state: 'empty' }, associatedOwners: [] } };
    });
    const selector = { kind: 'detail', sessionId: 's1' } as const;
    const viewed: { value?: ReturnType<typeof useScopedMachineProcesses> } = {};
    function Detail() { viewed.value = useScopedMachineProcesses({ machineId: machine.id, serverId, selector }); return null; }
    const screen = await renderScreen(<Detail />);
    try {
        await vi.waitFor(() => expect(viewed.value).toMatchObject({ connection: 'live', answer: { observedAtMs: 1000 } }));
        await act(async () => recordMachineRequestFailed({ serverId, accountId: 'owner', machineId: machine.id }));
        expect(viewed.value).toMatchObject({ connection: 'stale', answer: { observedAtMs: 1000 } });
        await act(async () => viewed.value!.retry());
        await vi.waitFor(() => expect(viewed.value?.failure).toBeDefined());
        expect(reads).toBe(2);
        expect(viewed.value).toMatchObject({ connection: 'stale', answer: { observedAtMs: 1000 } });
    } finally { await screen.unmount(); }
});

it('holds the last reading after a return until the new subscription answers', async () => {
    const serverId = await homes.addHome({ name: 'Resources Return', serverUrl: 'https://resources-return.test',
        serverIdentityId: 'srv_resources_return', accountId: 'owner', currentAccount: true });
    await setActiveServer({ serverId, scope: 'tab' });
    const machine = createHydratedPlainMachineFixture({ id: 'm1', accountId: 'owner',
        machine: { active: true, activeAt: Date.now(), presenceProtocolVersion: 1 } });
    await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [machine]);
    storage.getState().setSocketStatus('connected');
    const returned = createDeferred<unknown>();
    const reply = (observedAtMs: number) => ({ changed: true, cursor: `return-${observedAtMs}`, answer: {
        kind: 'detail', sessionId: 's1', state: 'live', platform: 'linux', evidenceModel: 'fenced',
        observedAtMs, total: { state: 'empty' }, associatedOwners: [] } });
    let reads = 0;
    network.execute.mockImplementation(async (input: { payload?: { cursor?: string }; signal: AbortSignal }) => {
        if (input.payload?.cursor) {
            return new Promise(resolve => input.signal.addEventListener('abort', () => resolve({ changed: false }), { once: true }));
        }
        reads += 1;
        return reads === 1 ? reply(1000) : returned.promise;
    });
    const selector = { kind: 'detail', sessionId: 's1' } as const;
    const viewed: { value?: ReturnType<typeof useScopedMachineProcesses> } = {};
    function Detail({ active = true }: { active?: boolean }) {
        viewed.value = useScopedMachineProcesses({ machineId: machine.id, serverId, selector, active });
        return null;
    }
    const screen = await renderScreen(<Detail />);
    try {
        await vi.waitFor(() => expect(viewed.value).toMatchObject({ connection: 'live', answer: { observedAtMs: 1000 } }));
        await screen.update(<Detail active={false} />);
        await screen.update(<Detail />);
        await vi.waitFor(() => expect(reads).toBe(2));
        expect(viewed.value).toMatchObject({ connection: 'paused', answer: { observedAtMs: 1000 } });
        await act(async () => returned.resolve(reply(2000)));
        await vi.waitFor(() => expect(viewed.value).toMatchObject({ connection: 'live', answer: { observedAtMs: 2000 } }));
    } finally { returned.resolve(reply(2000)); await screen.unmount(); }
});

it('reads expanded About before the Machine roster and refreshes until access ends', async ({ onTestFailed }) => {
    const serverUrl = 'https://resources-about.test';
    const homeId = 'srv_resources_about';
    const serverId = await homes.addHome({
        name: 'Resources About', serverUrl,
        serverIdentityId: homeId, accountId: 'owner', currentAccount: true,
    });
    await setActiveServer({ serverId, scope: 'tab' });
    // The Session route still uses the local profile ID after Home identity is established.
    expect(serverId).not.toBe(homeId);
    expect(getActiveServerSnapshot().serverId).toBe(homeId);
    const value: UsageAnalyticsQueryResponse = { v: 1, totals: { eventCount: 1,
        tokens: { input: 312, output: 5, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 317 },
        cost: { reportedUsd: 1, estimatedUsd: 0, currency: 'USD' } } };
    const accountingFilters: (readonly string[] | undefined)[] = [];
    const releaseAccounting = createDeferred<void>();
    homes.answer(serverId, 'POST /v2/usage/query-batch', { select: async input => {
        const { queries } = UsageAnalyticsQueryBatchRequestSchema.parse(input);
        accountingFilters.push(...queries.map(query => query.filters?.sessionIds));
        await releaseAccounting.promise;
        return { body: { v: 1, results: queries.map(query => ({ query, value })) } };
    } });
    const scope = { serverId, accountId: 'owner' };
    const machine = createHydratedPlainMachineFixture({ id: 'm1', accountId: scope.accountId,
        machine: { active: true, activeAt: Date.now(), presenceProtocolVersion: 1 } });
    const session = createSessionFixture({ id: 's-about', serverId, active: true,
        metadata: { machineId: machine.id, path: '/repo', host: 'build-box' } });
    storage.getState().applySessions([session]);
    const parks: AbortSignal[] = [];
    const snapshots: string[][] = [];
    network.execute.mockImplementation(async (input: { method: string;
        payload: { cursor?: string; sessionIds: string[] }; signal: AbortSignal }) => {
        expect(input.method).toBe(RPC_METHODS.DAEMON_PROCESSES_WATCH_SCOPED_V1);
        if (input.payload.cursor) {
            parks.push(input.signal);
            return new Promise(resolve => input.signal.addEventListener('abort', () => resolve({ changed: false }), { once: true }));
        }
        snapshots.push(input.payload.sessionIds);
        return { changed: true, cursor: `about-${snapshots.length}`, answer: {
            kind: 'summary', sessions: input.payload.sessionIds.map(sessionId => ({ sessionId, result: {
                state: 'live', observedAtMs: snapshots.length * 1000, total: { state: 'measured', processCount: 1,
                    cpuPercent: { state: 'known', value: snapshots.length === 1 ? 0 : 64, missingCount: 0, warmingCount: 0 },
                    memoryBytes: { state: 'known', value: 420_000_000, missingCount: 0 } },
            } })),
        } };
    });
    const { SessionInfoAboutSection } = await import('@/components/sessions/info/SessionInfoAboutSection');
    const { PluginSurfaceFocusEligibilityProvider } = await import('@/components/ui/presentation/PluginSurfaceFocusEligibility');
    const tree = (presented: boolean) => <PluginSurfaceFocusEligibilityProvider active={presented}>
        <SessionInfoAboutSection session={session} metadata={session.metadata!}
            serverId={serverId} agentId={null} agentTitle={null} providerDisplayName="Agent" isConnected
            isCliOutdated={false} vendorResumeId={null} vendorResumeLabel={null}
            executionMachineId={machine.id} executionMachineLabel="build-box" showUsage />
    </PluginSurfaceFocusEligibilityProvider>;
    // G5 exercises connection loss through Socket.IO. This case starts from
    // the connected Home publication without starting a second Sync lifecycle.
    storage.getState().setSocketStatus('connected');
    let step = 'mount collapsed About';
    onTestFailed(() => {
        console.error('About stopped at', step, { snapshots, parks: parks.length, accountingFilters,
            homeRequests: homes.requests.map(({ method, path }) => [method, path]) });
    });
    const screen = await renderScreen(tree(true));
    try {
        expect(snapshots).toHaveLength(0);
        expect(accountingFilters).toHaveLength(0);
        step = 'expand and receive scoped Resources before inventory';
        await screen.pressByTestIdAsync('session-info-about-more');
        await waitForHomeGovernance(() => expect(parks, 'Resources must park before Machine inventory arrives').toHaveLength(1));
        expect(snapshots).toEqual([[session.id]]);
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('0%'));
        step = 'receive Session accounting';
        await waitForHomeGovernance(() => expect(accountingFilters).toEqual([[session.id]]));
        await act(async () => releaseAccounting.resolve());
        await vi.waitFor(() => expect(screen.getTextContent()).toMatch(/317.*tokens/i));
        step = 'hydrate inventory and cover or reopen About';
        await act(async () => publishMachineInventoryForTest(scope, [machine]));
        expect(parks[0]?.aborted).toBe(false);
        await screen.update(tree(false));
        expect(parks[0]?.aborted).toBe(true);
        await screen.update(tree(true));
        await vi.waitFor(() => expect(parks).toHaveLength(2));
        expect(screen.getTextContent()).toContain('64%');
        await screen.pressByTestIdAsync('session-info-about-more');
        expect(parks[1]?.aborted).toBe(true);
        await screen.pressByTestIdAsync('session-info-about-more');
        await vi.waitFor(() => expect(parks).toHaveLength(3));
        expect(snapshots).toEqual([[session.id], [session.id], [session.id]]);
        step = 'take the Machine offline and withdraw access';
        await act(async () => storage.getState().applyMachineActivityUpdates(
            [{ id: machine.id, active: false, activeAt: machine.activeAt }],
            { sourceServerId: scope.serverId, sourceAccountId: scope.accountId },
        ));
        expect(parks[2]?.aborted).toBe(true);
        expect(screen.getTextContent()).not.toContain('64%');
        expect(screen.getTextContent()).toContain('401 MiB');
        await act(async () => publishMachineInventoryForTest(scope, []));
        expect(screen.getTextContent()).not.toContain('401 MiB');
        expect(snapshots).toHaveLength(3);
    } finally {
        releaseAccounting.resolve();
        await screen.unmount();
    }
});


it('shows About Resources without a reason when a Machine this person cannot see refuses the read', async () => {
    const serverId = await homes.addHome({ name: 'Hidden About', serverUrl: 'https://hidden-about.test',
        serverIdentityId: 'srv_hidden_about', accountId: 'member', currentAccount: true });
    await setActiveServer({ serverId, scope: 'tab' });
    // No inventory row: the Session names a Machine the person can't see, so the read is refused at admission.
    const session = createSessionFixture({ id: 's-hidden', serverId, active: true,
        metadata: { machineId: 'm-hidden', path: '/repo', host: 'build-box' } });
    storage.getState().applySessions([session]);
    storage.getState().setSocketStatus('connected');
    const refused = createDeferred<void>();
    network.execute.mockImplementation(async (input: { method: string }) => {
        expect(input.method).toBe(RPC_METHODS.DAEMON_PROCESSES_WATCH_SCOPED_V1);
        refused.resolve();
        throw new RpcError('Not this Machine', RPC_ERROR_CODES.MACHINE_REACH_DENIED);
    });
    const { SessionInfoAboutSection } = await import('@/components/sessions/info/SessionInfoAboutSection');
    const screen = await renderScreen(<SessionInfoAboutSection session={session} metadata={session.metadata!}
        serverId={serverId} agentId={null} agentTitle={null} providerDisplayName="Agent" isConnected
        isCliOutdated={false} vendorResumeId={null} vendorResumeLabel={null}
        executionMachineId="m-hidden" executionMachineLabel="build-box" showUsage={false} />);
    try {
        await screen.pressByTestIdAsync('session-info-about-more');
        await act(async () => { await refused.promise; });
        // Let the refusal settle in the store and reach the row.
        for (let turn = 0; turn < 3; turn += 1) await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
        expect(network.execute).toHaveBeenCalled();
        expect(screen.getTextContent()).toContain('Resources');
        expect(screen.getTextContent()).not.toMatch(/Couldn.t be measured/u);
    } finally { await screen.unmount(); }
});


it('shows a non-actionable About Resources value for a hostless Session', async () => {
    const serverId = await homes.addHome({ name: 'Cloud About', serverUrl: 'https://cloud-about.test',
        serverIdentityId: 'srv_cloud_about', accountId: 'owner', currentAccount: true });
    await setActiveServer({ serverId, scope: 'tab' });
    await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, []);
    const session = createSessionFixture({ id: 's-cloud', serverId, metadata: { path: '/repo', host: 'cloud' } });
    storage.getState().applySessions([session]);
    const { SessionInfoAboutSection } = await import('@/components/sessions/info/SessionInfoAboutSection');
    const screen = await renderScreen(<SessionInfoAboutSection session={session} metadata={session.metadata!}
        serverId={serverId} agentId={null} agentTitle={null} providerDisplayName="Agent" isConnected
        isCliOutdated={false} vendorResumeId={null} vendorResumeLabel={null}
        executionMachineId={null} executionMachineLabel={null} showUsage={false} />);
    try {
        await screen.pressByTestIdAsync('session-info-about-more');
        expect(screen.getTextContent()).toContain('Not applicable');
        expect(() => screen.pressByTestId('session-info-resources')).toThrow('does not expose onPress/onClick');
        expect(network.execute).not.toHaveBeenCalled();
    } finally { await screen.unmount(); }
});

it('names an offline Machine in About as its encrypted details become readable', async () => {
    const serverId = await homes.addHome({ name: 'Offline About', serverUrl: 'https://offline-about.test',
        serverIdentityId: 'srv_offline_about', accountId: 'owner', currentAccount: true });
    await setActiveServer({ serverId, scope: 'tab' });
    const scope = { serverId, accountId: 'owner' };
    const machine = createHydratedPlainMachineFixture({ id: 'm1', accountId: scope.accountId,
        machine: { active: false, activeAt: Date.now(), presenceProtocolVersion: 1, metadata: { ...createMachineFixture().metadata!, host: 'build-box', displayName: 'Build box' } } });
    const session = createSessionFixture({ id: 's-offline', serverId, metadata: { machineId: machine.id, host: 'build-box', path: '/repo' } });
    storage.getState().applySessions([session]);
    await publishMachineInventoryForTest(scope, [{ ...machine, metadata: null, availability: undefined }]);
    const { SessionAboutResources } = await import('@/components/sessions/info/SessionAboutResources');
    const screen = await renderScreen(<SessionAboutResources serverId={serverId} sessionId={session.id} />);
    try {
        expect(screen.getTextContent()).toContain('This machine is offline.');
        await act(async () => publishMachineInventoryForTest(scope, [machine]));
        expect(screen.getTextContent()).toContain('Build box is offline.');
    } finally { await screen.unmount(); }
});
