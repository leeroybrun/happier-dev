import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as React from 'react';
import 'fake-indexeddb/auto';
import { act } from 'react-test-renderer';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';

import { createMachineFixture, renderScreen, standardCleanup } from '@/dev/testkit';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { configureConnectedServerSocketBoundary, installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { publishMachineInventoryForTest } from '@/dev/testkit/harness/machinePresence';
import { createProcessesAnswer } from '@/components/machines/processes/testkit/processesAnswerFixture';
import { CapacityBar } from '@happier-dev/plugin-ui/presentation';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { MachineResourcesPolicyV1Schema } from '@happier-dev/protocol/machines/resources/machineResourcesPolicyV1';
import { MachineVitalsHistoryGetInputV1Schema, MachineVitalsWatchInputV1Schema } from '@happier-dev/protocol/machines/vitals/machineVitalsRpcV1';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import type { machineRpcWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc';
import { MachineGuardPolicyV1Schema } from '@happier-dev/protocol/machines/guard/guardPolicyV1';
import type { MachineGuardEpisodeV1 } from '@happier-dev/protocol/machines/guard/guardStateV1';
import type { MachinePublishedResourceSummaryV1 } from '@happier-dev/protocol/machines/resources/machineResourceSummaryV1';
import { createActivityLog } from '../../../../../cli/src/daemon/guard/activityLog';
import { createGuardRuntime, type GuardRuntimeInput } from '../../../../../cli/src/daemon/guard/guardRuntime';
import { createGuardStatePublication } from '../../../../../cli/src/daemon/guard/guardStatePublication';
import { createManagedActivityInventory } from '../../../../../cli/src/daemon/lifecycle/managedActivity';
import { createProcessOwnershipReadFixture } from '../../../../../cli/src/daemon/processes/ownership/processOwnershipFixture.testkit';
import { resolveProcessOwnership } from '../../../../../cli/src/daemon/processes/ownership/resolveProcessOwnership';
import { createMachineResourceSummary } from '../../../../../cli/src/daemon/resources/machineResourceSummary';
import { createMachineVitalsSampler } from '../../../../../cli/src/daemon/vitals/createMachineVitalsSampler';
import { createMinuteHistoryStore } from '../../../../../cli/src/daemon/vitals/history/minuteHistoryStore';
import { createKeepAwake } from '../../../../../cli/src/integrations/keepAwake';

const boundary = vi.hoisted(() => ({ rpc: vi.fn(), push: vi.fn() }));
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({ router: { push: boundary.push } }).module);
vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());
vi.mock('react-native-unistyles', async () => (await import('@/dev/testkit/mocks/unistyles')).createUnistylesMock());
vi.mock('@/text', async () => (await import('@/dev/testkit/mocks/text')).createTextModuleMock());
// Only the network boundary is replaced; Actions, projections, hooks and render bodies stay real.
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', async () =>
    (await import('@/dev/testkit/mocks/serverScopedRpc')).createServerScopedMachineRpcBoundaryMock(boundary.rpc));
const vitalsMoreHomeUrl = 'https://vitals-more.test';
installDisconnectedServerSocketBoundary((socket, serverUrl) => {
    if (serverUrl !== vitalsMoreHomeUrl) return;
    socket.id = 'vitals-more-viewer';
    configureConnectedServerSocketBoundary(socket);
});
const home = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(home);
const { machineResourceStore } = await import('@/sync/domains/machines/resources/machineResourceStore');
const { machineStorageStore } = await import('@/sync/domains/machines/storage/machineStorageStore');
const { machineProcessesStore } = await import('@/sync/domains/machines/processes/machineProcessesStore');
await (await import('@/dev/testkit/harness/syncSingletonLoader')).loadSyncSingletonForTests();
const { MachineVitalsOverview } = await import('./MachineVitalsOverview');
const { MachineAlertsRow } = await import('./MachineAlertsRow');
const { MachineUsingTheMost } = await import('./MachineUsingTheMost');
const { DiskTile } = await import('./DiskTile');

afterEach(() => {
    standardCleanup();
    machineResourceStore.reset();
    machineStorageStore.reset();
    machineProcessesStore.reset();
    boundary.rpc.mockReset();
    boundary.push.mockReset();
});

it('demands the inotify observation only while More from is open and keeps ordinary Overview live', async () => {
    const serverId = 'srv_vitals_more';
    await home.addHome({ name: 'Vitals More Home', serverUrl: vitalsMoreHomeUrl, serverIdentityId: serverId,
        accountId: 'owner', currentAccount: true });
    const machine = createMachineFixture({ id: 'machine-more', active: true, activeAt: Date.now(), storageMode: 'plain' });
    await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [machine]);
    const sample = {
        v: 1, sampledAt: Date.now(), intervalMs: 2_000, cpu: { reported: true, busyPct: 12 },
        memory: { reported: true, totalBytes: 100, availableBytes: 80, usedBytes: 20, pressure: { level: 'calm', source: 'psi' } },
        disk: { reported: false, reason: 'unavailable' }, network: { reported: true, rxBps: 12, txBps: 3 },
        limits: { files: { used: 20, max: 100 } },
    };
    const watches: { view: string; signal?: AbortSignal }[] = [];
    let sentEstimate = false;
    boundary.rpc.mockImplementation(async ({ method, payload, signal, onDispatched }: Parameters<typeof machineRpcWithServerScope>[0]) => {
        // Model a daemon that serves the finite watch but does not support the live relay.
        if (method === RPC_METHODS.DAEMON_MACHINE_LIVE_STREAM_SOURCE_ADMIT) {
            return { protocolVersion: 1, result: { ok: false, reasonCode: 'stream_unsupported' } };
        }
        if (method === RPC_METHODS.DAEMON_VITALS_WATCH) {
            const { view } = MachineVitalsWatchInputV1Schema.parse(payload);
            watches.push({ view, signal });
            onDispatched?.();
            if (view === 'overview_details' && !sentEstimate) {
                sentEstimate = true;
                return { changed: true, samples: [{ ...sample, sampledAt: sample.sampledAt + 2_000,
                    limits: { ...sample.limits, inotify: { used: 128, max: 128 } } }] };
            }
            return await new Promise(resolve => {
                const onAbort = () => resolve({ changed: false });
                if (signal?.aborted) onAbort();
                else signal?.addEventListener('abort', onAbort, { once: true });
            });
        }
        if (method === RPC_METHODS.MACHINES_VITALS_GET) return { state: 'reporting', sample,
            series5m: { cpu: [], memory: [], networkRx: [], networkTx: [] } };
        if (method === RPC_METHODS.MACHINES_VITALS_HISTORY_GET) return {
            range: MachineVitalsHistoryGetInputV1Schema.parse(payload).range,
            bucketMs: 60_000, points: [], today: { rxBytes: 0, txBytes: 0 },
        };
        if (method === RPC_METHODS.DAEMON_STORAGE_SUMMARY_GET) return {
            revision: 0, sizedAt: 0, volumes: [], categories: [],
            suggestionsTop: [], pile: { count: 0, freesBytes: 0, droppedSinceLastView: [] },
            trash: { count: 0, allocatedBytes: 0 }, wholeDisk: { enabled: false, scans: [] },
        };
        throw new Error(`Unexpected Vitals RPC ${method}`);
    });
    const key = { serverId, machineId: machine.id, expectedAccountId: 'owner', view: 'overview' as const };
    await machineResourceStore.read(key);
    expect(machineResourceStore.getState(key).status).toBe('ready');
    const screen = await renderScreen(<MachineVitalsOverview serverId={serverId} machine={machine} machineName="Vitals Machine" online />);
    try {
        await waitForHomeGovernance(() => expect(watches.at(-1)).toMatchObject({ view: 'overview', signal: { aborted: false } }));
        expect(watches.some(watch => watch.view === 'overview_details')).toBe(false);
        expect(screen.findByTestId('machine-vitals-more')).toBeNull();
        expect(screen.findByTestId('machine-vitals-more-toggle')).not.toBeNull();
        await waitForHomeGovernance(() => expect(boundary.rpc.mock.calls.filter(([rpc]) =>
            rpc.method === RPC_METHODS.DAEMON_STORAGE_SUMMARY_GET)).toHaveLength(1));
        await screen.pressByTestIdAsync('machine-vitals-more-toggle');
        await waitForHomeGovernance(() => expect(watches.at(-1)?.view).toBe('overview_details'));
        await waitForHomeGovernance(() => expect(screen.findByTestId('machine-vitals-limits')?.props.accessibilityLabel).toContain('≈128'));
        const detailWatch = watches.at(-1)!;
        expect(detailWatch.signal?.aborted).toBe(false);
        await screen.pressByTestIdAsync('machine-vitals-more-toggle');
        expect(detailWatch.signal?.aborted).toBe(true);
        await waitForHomeGovernance(() => expect(watches.at(-1)).toMatchObject({ view: 'overview', signal: { aborted: false } }));
        expect(screen.findByTestId('machine-vitals-more')).toBeNull();
        expect(screen.findByTestId('machine-vitals-sheet')).not.toBeNull();
        const storageCalls = boundary.rpc.mock.calls.map(([rpc]) => rpc.method).filter(method => method.startsWith('daemon.storage.'));
        expect(storageCalls).toEqual([RPC_METHODS.DAEMON_STORAGE_SUMMARY_GET]);
    } finally { await screen.unmount(); }
});

it('keeps three changing process and storage publications at their leaves while vitals leave the Alerts row untouched', async () => {
    const serverId = 'srv_vitals_publications';
    await home.addHome({ name: 'Publication Home', serverUrl: 'https://vitals-publications.test',
        serverIdentityId: serverId, accountId: 'owner', currentAccount: true });
    const machine = createMachineFixture({ id: 'machine', active: true, activeAt: Date.now(), storageMode: 'plain' });
    await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [machine]);
    let at = Date.now();
    let cpuBusy = 12;
    let memoryBytes = 1_000_000;
    let storageBytes = 4_000_000_000;
    const owner = createProcessesAnswer().owners[0]!;
    boundary.rpc.mockImplementation(({ method }: { method: string }) => {
        if (method.includes('watch') || method.includes('history')) return new Promise(() => {});
        if (method === RPC_METHODS.MACHINES_PROCESSES_LIST) return Promise.resolve({
            v: 1, machineId: machine.id, capturedAtMs: at, state: 'live', platform: 'linux', evidenceModel: 'fenced',
            owners: [{ ...owner, totals: { ...owner.totals, memoryBytes } }], leftBehind: [],
            totals: { happier: { ...owner.totals, memoryBytes }, leftBehind: { processCount: 0, memoryBytes: 0 } },
        });
        if (method === RPC_METHODS.DAEMON_STORAGE_SUMMARY_GET) return Promise.resolve({
            revision: at, sizedAt: at, volumes: [{ volume: { volumeId: 'disk', mountPath: '/', label: 'Disk' },
                totalBytes: 100_000_000_000, freeBytes: 80_000_000_000, happierBytes: storageBytes, pileBytes: 0, trashBytes: 0 }],
            categories: [], suggestionsTop: [], pile: { count: 0, freesBytes: 0, droppedSinceLastView: [] },
            trash: { count: 0, allocatedBytes: 0 }, wholeDisk: { enabled: false, scans: [] },
        });
        if (method.includes('vitals') && !method.includes('summaries')) return Promise.resolve({ state: 'reporting', sample: {
            v: 1, sampledAt: at, intervalMs: 2_000, cpu: { reported: true, busyPct: cpuBusy },
            memory: { reported: true, totalBytes: 100, availableBytes: 80, usedBytes: 20, pressure: { level: 'calm', source: 'psi' } },
            disk: { reported: true, volumes: [{ id: 'disk', mount: '/', label: 'Disk', totalBytes: 100_000_000_000, availableBytes: 80_000_000_000 }] },
            network: { reported: true, rxBps: 12, txBps: 3 },
        }, series5m: { cpu: [], memory: [], networkRx: [], networkTx: [] }, attention: { level: 'calm', reasons: [] } });
        return new Promise(() => {});
    });
    const vitalsKey = { serverId, machineId: machine.id, expectedAccountId: 'owner', view: 'overview' as const };
    const storageKey = { serverId, machineId: machine.id, expectedAccountId: 'owner' };
    const processKey = { serverId, machineId: machine.id, accountId: 'owner', scope: 'happier' as const, view: 'owners' as const };
    await machineResourceStore.read(vitalsKey);
    await machineStorageStore.read(storageKey);
    await machineProcessesStore.read(processKey);
    expect(machineResourceStore.getState(vitalsKey).status).toBe('ready');
    expect(machineStorageStore.getState(storageKey).status).toBe('ready');
    expect(machineProcessesStore.getState(processKey).status).toBe('ready');

    // A subtree Profiler includes correctly-local descendant commits. Count the real memo bodies instead.
    const vitals = vi.spyOn(MachineVitalsOverview as unknown as { type: (props: React.ComponentProps<typeof MachineVitalsOverview>) => React.ReactNode }, 'type');
    const alerts = vi.spyOn(MachineAlertsRow as unknown as { type: (props: React.ComponentProps<typeof MachineAlertsRow>) => React.ReactNode }, 'type');
    const processes = vi.spyOn(MachineUsingTheMost as unknown as { type: (props: React.ComponentProps<typeof MachineUsingTheMost>) => React.ReactNode }, 'type');
    const disk = vi.spyOn(DiskTile as unknown as { type: (props: React.ComponentProps<typeof DiskTile>) => React.ReactNode }, 'type');
    onTestFinished(() => { vitals.mockRestore(); alerts.mockRestore(); processes.mockRestore(); disk.mockRestore(); });
    const screen = await renderScreen(<MachineVitalsOverview serverId={serverId} machine={machine}
        machineName="Publication Machine" online onOpenProcesses={() => {}} />);
    expect(screen.findByTestId('machine-vitals-sheet')).not.toBeNull();
    expect(vitals).toHaveBeenCalled();
    const counts: Record<string, Record<string, number>> = {};
    for (const family of ['vitals', 'processes', 'storage']) {
        vitals.mockClear(); alerts.mockClear(); processes.mockClear(); disk.mockClear();
        for (let index = 0; index < 3; index++) await act(async () => {
            at += 2_000;
            if (family === 'vitals') { cpuBusy += 1; await machineResourceStore.read(vitalsKey); }
            if (family === 'processes') { memoryBytes += 1_000_000; await machineProcessesStore.read(processKey); }
            if (family === 'storage') { storageBytes += 1_000_000_000; await machineStorageStore.read(storageKey); }
        });
        counts[family] = { vitals: vitals.mock.calls.length, alerts: alerts.mock.calls.length,
            processes: processes.mock.calls.length, disk: disk.mock.calls.length };
    }
    console.info('three changing publications per family', counts);
    expect(counts.vitals?.vitals).toBe(3);
    for (const row of Object.values(counts)) expect(row.alerts).toBe(0);
    expect(counts.processes).toEqual({ vitals: 0, alerts: 0, processes: 3, disk: 0 });
    expect(counts.storage).toEqual({ vitals: 0, alerts: 0, processes: 0, disk: 3 });
    await screen.unmount();
});

// machine-surfaces-1204 b1: Alerts is one line in the vitals sheet's foot, not a card of its own after More from.
it('says the alert state in the vitals sheet foot and opens Alerts from its Edit', async () => {
    const { describeMachineAlertsFoot } = await import('./machineAlertsPresentation');
    const serverId = 'srv_vitals_alerts_foot';
    await home.addHome({ name: 'Foot Home', serverUrl: 'https://vitals-foot.test', serverIdentityId: serverId, accountId: 'owner', currentAccount: true });
    const policy = MachineResourcesPolicyV1Schema.parse({ v: 1, alerts: {
        memory: { enabled: true, level: 'critical', sustainMs: 300_000 },
        cpu: { enabled: false, abovePct: 90, sustainMs: 900_000 },
        disk: { enabled: false, threshold: { freeFraction: 0.1 } },
    } });
    const machine = createMachineFixture({ id: 'machine-foot', active: true, activeAt: Date.now(), storageMode: 'plain',
        metadata: { ...createMachineFixture().metadata!, resourcesPolicyV1: policy } });
    await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [machine]);
    const at = Date.now();
    boundary.rpc.mockImplementation(({ method }: { method: string }) => {
        if (method.includes('vitals') && !method.includes('summaries') && !method.includes('watch') && !method.includes('history')) return Promise.resolve({ state: 'reporting', sample: {
            v: 1, sampledAt: at, intervalMs: 2_000, cpu: { reported: true, busyPct: 12 },
            memory: { reported: true, totalBytes: 100, availableBytes: 80, usedBytes: 20, pressure: { level: 'calm', source: 'psi' } },
            disk: { reported: true, volumes: [{ id: 'disk', mount: '/', label: 'Disk', totalBytes: 100_000_000_000, availableBytes: 80_000_000_000 }] },
            network: { reported: true, rxBps: 12, txBps: 3 },
        }, series5m: { cpu: [], memory: [], networkRx: [], networkTx: [] }, attention: { level: 'calm', reasons: [] } });
        return new Promise(() => {});
    });
    await machineResourceStore.read({ serverId, machineId: machine.id, expectedAccountId: 'owner', view: 'overview' });
    const screen = await renderScreen(<MachineVitalsOverview serverId={serverId} machine={machine} machineName="Foot Machine" online />);
    const sheet = screen.findByTestId('machine-vitals-sheet')!;
    const foot = sheet.findAll((node) => node.props?.testID === 'machine-vitals-alerts-foot');
    expect(foot).toHaveLength(1);
    expect(screen.findByTestId('machine-vitals-alerts-row')).toBeNull();
    const line = describeMachineAlertsFoot({ machineName: 'Foot Machine', alerts: policy.alerts!, readOnlyReason: null });
    expect(foot[0]!.findAll((node) => node.props?.children === line).length).toBeGreaterThan(0);
    await screen.pressByTestIdAsync('machine-vitals-alerts-edit');
    expect(JSON.stringify(boundary.push.mock.lastCall?.[0])).toContain('alerts');
    await screen.unmount();
});

it('offers Review processes and then enables Memory Guard through the open Vitals policy', async () => {
    const serverId = 'srv_vitals_guard_policy';
    const profileId = await home.addHome({ name: 'Guard policy Home', serverUrl: 'https://vitals-guard-policy.test',
        serverIdentityId: serverId, accountId: 'owner', currentAccount: true });
    home.answer(profileId, '/v2/account/settings', { body: { content: { t: 'plain', v: {} }, version: 1 } });
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
    const policy = MachineResourcesPolicyV1Schema.parse({ v: 1, guard: { memoryGuard: { enabled: false } } });
    const enabled = MachineResourcesPolicyV1Schema.parse({ ...policy, guard: { ...policy.guard,
        memoryGuard: { ...policy.guard.memoryGuard, enabled: true } } });
    const at = Date.now();
    const attention = { level: 'needs_you' as const, reasons: [{ key: 'memory', level: 'needs_you' as const, since: at - 60_000,
        metric: 'memory' as const, kind: 'memory_pressure' as const, pressure: 'critical' as const, swapping: false }] };
    const machine = createMachineFixture({ id: 'memory-pressure', active: true, activeAt: at, storageMode: 'plain', isShared: false,
        access: { role: 'manage', custodian: { accountId: 'owner', displayName: 'Owner' }, resourceMode: 'plain', accessState: 'ready' },
        metadata: { ...createMachineFixture().metadata!, resourcesPolicyV1: policy },
        daemonState: { resources: { v: 1, vitals: { state: 'reporting' },
            host: { logicalCores: 4, memoryTotalBytes: 100, bootedAt: at - 1_000_000 }, attention } } });
    await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [machine]);
    boundary.rpc.mockImplementation(async ({ method }: { method: string }) => {
        if (method === RPC_METHODS.MACHINES_RESOURCES_POLICY_SET) return { status: 'applied', policy: enabled, revision: machine.metadataVersion + 1 };
        if (method.includes('vitals') && !method.includes('summaries') && !method.includes('watch') && !method.includes('history')) return {
            state: 'reporting', sample: { v: 1, sampledAt: at, intervalMs: 2_000, cpu: { reported: true, busyPct: 12 },
                memory: { reported: true, totalBytes: 100, availableBytes: 10, usedBytes: 90, pressure: { level: 'critical', source: 'psi' } },
                disk: { reported: false, reason: 'unavailable' }, network: { reported: false, reason: 'unavailable' } },
            series5m: { cpu: [], memory: [], networkRx: [], networkTx: [] }, attention,
        };
        return new Promise(() => {});
    });
    const key = { serverId, machineId: machine.id, expectedAccountId: 'owner', view: 'overview' as const };
    await machineResourceStore.read(key);
    expect(machineResourceStore.getState(key).status).toBe('ready');
    const screen = await renderScreen(<MachineVitalsOverview serverId={serverId} machine={machine} machineName="Pressured Machine" online />);
    try {
        expect(screen.findByTestId('machine-vitals-sheet')).not.toBeNull();
        await waitForHomeGovernance(() => expect(screen.findByTestId('machine-vitals-step-turn_on_guard')).not.toBeNull());
        await screen.pressByTestIdAsync('machine-vitals-step-review_processes');
        expect(boundary.push.mock.lastCall?.[0]).toContain('sort=memory');
        await screen.pressByTestIdAsync('machine-vitals-step-turn_on_guard');
        await waitForHomeGovernance(() => expect(boundary.rpc).toHaveBeenCalledWith(expect.objectContaining({
            method: RPC_METHODS.MACHINES_RESOURCES_POLICY_SET, serverId, machineId: machine.id,
            payload: expect.objectContaining({ patch: { guard: { memoryGuard: { enabled: true } } } }),
        })));
        await waitForHomeGovernance(() => expect(screen.findByTestId('machine-vitals-step-turn_on_guard')).toBeNull());
        expect(screen.findByTestId('machine-vitals-step-review_processes')).not.toBeNull();
    } finally { await screen.unmount(); }
});

async function observeGuardMemoryReturn() {
    const directory = await mkdtemp(join(tmpdir(), 'happier-overview-guard-'));
    const at = Math.floor(Date.now() / 60_000) * 60_000 - 120_000;
    const lifetime = new AbortController();
    let acceptStop!: () => void;
    const nativeStop = new Promise<void>(resolve => { acceptStop = resolve; });
    let browserPresent = true;
    let availableBytes = 10;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(at);
    try {
        const monitoring = MachineResourcesPolicyV1Schema.parse({ v: 1, monitoring: { mode: 'always', intervalMs: 60_000 } });
        const policy = MachineGuardPolicyV1Schema.parse({ memoryGuard: { enabled: true, sustainMs: 60_000 }, idleSessions: { enabled: false } });
        const sampler = createMachineVitalsSampler({
            nowMs: Date.now, monotonicMs: Date.now, readPolicy: () => monitoring,
            historyStore: await createMinuteHistoryStore({ directory, nowMs: Date.now }),
            // Native memory counters only. The sampler owns minute formation and the Guard owns the episode.
            readers: { read: async input => ({ state: 'reporting', host: { logicalCores: 4, memoryTotalBytes: 100, bootedAt: at - 1_000_000 },
                sample: { v: 1, sampledAt: input.sampledAt, intervalMs: input.intervalMs,
                    cpu: { reported: true, busyPct: 12 }, memory: { reported: true, totalBytes: 100, availableBytes,
                        usedBytes: 100 - availableBytes, pressure: { level: availableBytes === 10 ? 'critical' : 'calm', source: 'events' } },
                    disk: { reported: false, reason: 'unavailable' }, network: { reported: false, reason: 'unavailable' },
                }, minuteCounters: { monotonicMs: input.monotonicMs, cpu: null, network: null },
            }) },
        });
        const summary = createMachineResourceSummary({ sampler, readNearlyFull: () => null, onError(error) { throw error; } });
        const activity = await createActivityLog({ activeServerDir: directory, resourceSummary: summary, nowMs: Date.now });
        const root = { owner: { kind: 'browser_sidecar' }, pid: 10, start: { startTimeMs: at },
            ownerCreatedAtMs: at, live: true, stop: async () => {} } as const;
        const inventory = createManagedActivityInventory({ now: Date.now, producers: [{
            // The native browser observation feeds the same inventory used by the running Guard.
            read: () => ({ coverage: 'complete', items: browserPresent ? [{ category: 'service',
                ownerRef: root, attribution: { kind: 'unknown' }, state: 'settled', settledAt: at }] : [] }),
            subscribe: () => () => {},
        }] });
        const principal = { kind: 'uid', value: '1' } as const;
        const readFacts: GuardRuntimeInput['readFacts'] = async () => {
            const roots = browserPresent ? [root] : [];
            const snapshot = { status: 'ok', capturedAtMs: Date.now(), logicalCpus: 4,
                rows: browserPresent ? [{ pid: root.pid, ppid: null, start: root.start, principal, name: 'browser',
                    memory: { bytes: 25, kind: 'rss' as const }, cpuTimeUs: 0 }] : [],
            } as const;
            const rows = resolveProcessOwnership({ snapshot, roots, daemonScopeKey: '123456789abc', platform: 'darwin', daemonPrincipal: principal });
            return { ownership: createProcessOwnershipReadFixture({ snapshot, roots, rows }, { platform: 'darwin', bootTimeMs: undefined }),
                inventory: await inventory.read(), targets: browserPresent ? [{ kind: 'browser', root, ownerRef: root,
                    label: 'Browser', idle: true, settledAt: at,
                    wayBack: [{ label: 'reopen', actionId: 'browser.view.open', input: { machineId: 'memory-return' } }],
                }] : [],
            };
        };
        const runtime = createGuardRuntime({ vitals: sampler, readPolicy: () => policy, subscribePolicy: () => () => {},
            subscribe: listener => inventory.subscribe(listener), readFacts, activity,
            stop: async () => { await nativeStop; browserPresent = false; return { status: 'stopped' }; },
            notice: async () => true, notifyEpisode: async () => {}, onError(error) { throw error; },
        });
        const keepAwake = createKeepAwake({ platform: 'linux', exists: () => false });
        const publication = createGuardStatePublication({ sampler, summary, keepAwake, episodeOwner: runtime,
            ceilingCapability: { status: 'unavailable', reason: 'no_user_manager' } });
        const drain = async () => {
            // Minute storage uses real filesystem I/O. Join it before running due timers.
            for (let turn = 0; turn < 4; turn++) {
                await activity.list({ range: 'today' });
                await sampler.start();
                await vi.advanceTimersByTimeAsync(0);
            }
        };
        const capture = (state: MachineGuardEpisodeV1['state'] | undefined) => {
            const resources = summary.getSummary();
            expect(resources?.guard, 'real Guard publication').toBeDefined();
            expect(resources?.guard?.episode?.state, 'real published Guard state').toBe(state);
            if (!resources) throw new Error('The sampler did not publish resources');
            return resources;
        };
        let running: Promise<void> | undefined;
        try {
            await sampler.start();
            running = runtime.run(lifetime.signal);
            await drain();
            await vi.advanceTimersByTimeAsync(policy.memoryGuard.sustainMs);
            await drain();
            const acting = capture('acting');
            const sample = sampler.latest();
            if (!sample) throw new Error('Expected the recorded memory sample');
            acceptStop();
            await drain();
            const verifying = capture('verifying');
            availableBytes = 35;
            await vi.advanceTimersByTimeAsync(policy.memoryGuard.cooldownMs + monitoring.monitoring.intervalMs);
            await drain();
            const cleared = capture(undefined);
            return { acting, verifying, cleared, sample };
        } finally {
            lifetime.abort();
            acceptStop();
            await running;
            publication.stop();
            summary.stop();
            inventory.dispose();
            await sampler.stop();
        }
    } finally {
        vi.useRealTimers();
        await rm(directory, { recursive: true, force: true });
    }
}

it('projects Guard memory return from its real published stop and verification', async () => {
    const { acting, verifying, cleared, sample } = await observeGuardMemoryReturn();
    const serverId = 'srv_vitals_guard_return';
    const accountId = 'owner';
    await home.addHome({ name: 'Guard Return Home', serverUrl: 'https://vitals-guard-return.test', serverIdentityId: serverId, accountId, currentAccount: true });
    const machine = createMachineFixture({ id: 'memory-return', active: true, activeAt: Date.now(), storageMode: 'plain' });
    let daemonStateVersion = 0;
    const publishEpisode = async (resources: MachinePublishedResourceSummaryV1) => {
        await publishMachineInventoryForTest({ serverId, accountId }, [{ ...machine, daemonStateVersion: ++daemonStateVersion,
            daemonState: { resources },
        }]);
    };
    await publishEpisode(acting);
    boundary.rpc.mockImplementation(async ({ method }: { method: string }) => {
        if (method === RPC_METHODS.MACHINES_VITALS_GET) return {
            state: 'reporting', sample,
            series5m: { cpu: [], memory: [], networkRx: [], networkTx: [] }, attention: acting.attention,
        };
        return new Promise(() => {});
    });
    const key = { serverId, machineId: machine.id, expectedAccountId: accountId, view: 'overview' as const };
    await machineResourceStore.read(key);
    expect(machineResourceStore.getState(key).status).toBe('ready');
    const overview = (online: boolean) => <MachineVitalsOverview serverId={serverId} machine={machine} machineName="Pressured Machine" online={online} />;
    const screen = await renderScreen(overview(true));
    try {
        const memoryMeters = () => screen.findByTestId('machine-vitals-memory')!.findAllByType(CapacityBar);
        expect(memoryMeters().map(meter => meter.props)).toEqual([
            expect.objectContaining({ value: 90, capacity: 100, projection: 'remaining', projected: 65 }),
        ]);
        await act(async () => screen.update(overview(false)));
        expect(memoryMeters()).toHaveLength(0);
        await act(async () => publishEpisode(verifying));
        await act(async () => screen.update(overview(true)));
        expect(memoryMeters().map(meter => meter.props.projected)).toEqual([65]);
        await act(async () => publishEpisode(cleared));
        expect(memoryMeters()).toHaveLength(0);
    } finally { await screen.unmount(); }
});
