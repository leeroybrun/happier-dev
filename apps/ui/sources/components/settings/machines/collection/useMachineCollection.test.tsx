import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';

import { createMachineFixture, createRenderCommitCounter, renderScreen, standardCleanup, useRenderCommitCounter } from '@/dev/testkit';
import { installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { renderHook } from '@/dev/testkit/hooks/renderHook';
import { preloadTranslationsForSettings, setPreferredLanguageFromSettings, getPreferredLanguage, t } from '@/text';
import { ManagedMachineV1Schema } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import type { ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import type { ActiveSelectionMachineGroup } from '../hooks/useActiveSelectionMachineGroups';
import type { MachineCollection, MachineCollectionRow } from './machineCollectionModel';

installDisconnectedServerSocketBoundary();
const { machineCollectionRowKey } = await import('./machineCollectionModel');
const { storage } = await import('@/sync/domains/state/storageStore');
const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
const { actionOperationSelectors } = await import('@/sync/domains/actionOperations/actionOperationSelectors');
const { useMachineCollection, useMachineCollectionRowPresence, useMachineCollectionPresenceRows, useMachineFleetPresence } = await import('./useMachineCollection');
const { useMachineListByServerId } = await import('@/sync/domains/state/storage');
const { useMachinePresenceSummary } = await import('@/sync/domains/machines/reachability/useMachinePresenceSummary');
const { flushMachineActivityUpdates } = await import('@/sync/engine/socket/socket');
const reachability = await import('@/sync/domains/machines/reachability/machineReachability');
const { readMachineOnlineGraceMsFromEnv } = await import('@/utils/sessions/machineUtils');
const { sessionListRuntimeClock } = await import('@/hooks/session/sessionListRuntimeClock');

it('clears the update notice when the computer reports a 0.3 preview', async () => {
    const machine = createMachineFixture({ id: 'legacy-computer' });
    let group: ActiveSelectionMachineGroup = {
        serverId: 'home', serverName: 'Home', status: 'idle',
        accountScope: { serverId: 'home', accountId: 'owner' },
        machines: [{ ...machine, metadata: { ...machine.metadata!, happyCliVersion: '0.2.28' } }],
    };
    const hook = await renderHook(() => useMachineCollection({ groups: [group], groupedByHome: false }));
    const currentRow = () => hook.getCurrent().sections[0]!.rows[0]!;
    try {
        expect(currentRow().reason).toBe(t('sessionPages.info.cliNoticeTitle', { machine: currentRow().title }));
        group = { ...group, machines: [{ ...machine, metadata: { ...machine.metadata!, happyCliVersion: '0.3.0-preview.1' } }] };
        await hook.rerender();
        expect(currentRow().reason).toBeNull();
    } finally { await hook.unmount(); }
});

it('renews retained native presence words when the ready locale changes with the same inventory', async () => {
    const previousLanguage = getPreferredLanguage();
    await preloadTranslationsForSettings('en');
    setPreferredLanguageFromSettings('en');
    const machine = createMachineFixture({ id: 'locale-machine', active: false, activeAt: 1, presenceProtocolVersion: 1,
        managedInputRuntime: { nativeReady: false, wakeState: null, state: 'asleep' } });
    const input = { groups: [{ serverId: 'locale-home', serverName: 'Home', accountScope: { serverId: 'locale-home', accountId: 'owner' },
        status: 'idle' as const, machines: [machine] }], groupedByHome: false };
    const hook = await renderHook(() => useMachineCollection(input));
    try {
        const english = hook.getCurrent().sections[0]!.rows[0]!.presence;
        expect(english).toBe(t('managedPower.asleep'));
        await act(async () => { await preloadTranslationsForSettings('es'); setPreferredLanguageFromSettings('es'); });
        expect(t('managedPower.asleep')).not.toBe(english);
        expect(hook.getCurrent().sections[0]!.rows[0]!.presence).toBe(t('managedPower.asleep'));
    } finally { await hook.unmount(); setPreferredLanguageFromSettings(previousLanguage); }
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOME = 'srv_collection-identity';
const SCOPE = { serverId: HOME, accountId: 'account-a' };
const EMPTY_MACHINES: readonly ReturnType<typeof createMachineFixture>[] = [];
const counters = new Map<string, ReturnType<typeof createRenderCommitCounter>>();
let collection: MachineCollection;
let fleetRenders = 0;

const Row = React.memo(function Row({ row: source }: Readonly<{ row: MachineCollectionRow }>) {
    const row = useMachineCollectionRowPresence(source);
    const key = machineCollectionRowKey(row);
    let counter = counters.get(key);
    if (!counter) { counter = createRenderCommitCounter(); counters.set(key, counter); }
    useRenderCommitCounter(counter);
    return React.createElement(row.hydrating ? 'skeleton' : 'row', { title: row.title, rowKey: key, online: row.online });
});

function Fleet() {
    fleetRenders++;
    const readMachines = React.useCallback(() => storage.getState().machineListByServerId[HOME] ?? EMPTY_MACHINES, []);
    const machines = React.useSyncExternalStore(storage.subscribe, readMachines, readMachines);
    const groups = React.useMemo((): readonly ActiveSelectionMachineGroup[] => [{
        serverId: HOME, serverName: 'Home', accountScope: SCOPE, status: 'idle', machines,
    }], [machines]);
    collection = useMachineCollection({ groups, groupedByHome: false });
    return collection.sections.flatMap(section => section.rows.map(row => <Row key={machineCollectionRowKey(row)} row={row} />));
}

afterEach(() => { standardCleanup(); counters.clear(); actionOperationStore.reset(); });

function managedOperationCollection(allocation: 'bound' | 'may-exist') {
    const managed = ManagedMachineV1Schema.parse({ id: 'operation-machine', homeId: HOME, custodianAccountId: SCOPE.accountId,
        enrolledMachineId: allocation === 'bound' ? 'joined-machine' : undefined,
        launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Build box', choices: {} },
        controller: { machineId: 'controller', installationId: 'installation' }, allocation, creationState: 'active',
        ...(allocation === 'bound' ? { resource: { contributionRef: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, value: {} } } : {}),
        desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false });
    const groups: readonly ActiveSelectionMachineGroup[] = [{ serverId: HOME, serverName: 'Home', accountScope: SCOPE, status: 'idle', machines: [] }];
    const input = { groups, groupedByHome: false, managedByServerId: { [HOME]: [managed] } };
    const snapshot: ActionOperationSnapshotV1 = { version: 1, operationId: 'managed-operation', revision: 1,
        actionId: allocation === 'may-exist' ? 'machines.managed.acquire' : 'machines.managed.power.set', state: 'running',
        scope: { accountId: SCOPE.accountId, machineId: 'controller' }, title: 'Manage machine', createdAt: 1, startedAt: 2, cancellation: 'supported',
        domainRef: { kind: 'managedMachine', id: managed.id,
            ...(allocation === 'bound' ? { controller: managed.controller, resource: managed.resource } : {}) } };
    return { input, managed, snapshot };
}

it('gives rail and index collection consumers the same qualified acquire without waking for unrelated operations', async () => {
    const { input, snapshot } = managedOperationCollection('may-exist');
    const managedFleet = Array.from({ length: 100 }, (_, index) => ({
        ...input.managedByServerId[HOME]![0]!, id: index === 0 ? 'operation-machine' : `machine-${index}`,
    }));
    const fleetInput = { ...input, managedByServerId: { [HOME]: managedFleet } };
    const retainedHistory = Array.from({ length: 100 }, (_, index): ActionOperationSnapshotV1 => ({
        ...snapshot, operationId: `retained-${index}`, domainRef: undefined,
    }));
    actionOperationStore.mergeSnapshots({ serverId: HOME, snapshots: retainedHistory });
    let renders = 0;
    const hook = await renderHook(() => {
        renders++;
        return { rail: useMachineCollection(fleetInput), index: useMachineCollection(fleetInput) };
    });
    const railRows = () => hook.getCurrent().rail.sections.flatMap(section => section.rows);
    const target = (value: MachineCollection) => value.sections.flatMap(section => section.rows)
        .find(row => machineCollectionRowKey(row).includes('operation-machine'))!;
    const rows = () => [target(hook.getCurrent().rail), target(hook.getCurrent().index)];
    let historyVisits = 0;
    const receiptReads = vi.spyOn(actionOperationSelectors, 'selectForManagedMachine');
    const getSnapshot = actionOperationStore.getSnapshot;
    const capture = vi.spyOn(actionOperationStore, 'getSnapshot').mockImplementation(() => {
        const state = getSnapshot();
        const operationsByKey = new Proxy(state.operationsByKey, {
            get(target, key) {
                if (key === Symbol.iterator) return function* () {
                    for (const entry of target) {
                        historyVisits++;
                        yield entry;
                    }
                };
                const value: unknown = Reflect.get(target, key, target);
                return typeof value === 'function' ? value.bind(target) : value;
            },
        });
        return { ...state, operationsByKey };
    });
    try {
        expect(rows().map(row => row.presenceWord)).toEqual(Array(2).fill(t('managedMachines.creation.mayExistShort')));
        await act(async () => actionOperationStore.mergeSnapshots({ serverId: HOME, snapshots: [snapshot] }));
        expect(rows().map(row => row.presenceWord)).toEqual(Array(2).fill(t('managedMachines.creation.creatingShort')));
        const before = renders;
        const retained = hook.getCurrent();
        const previousRows = railRows();
        historyVisits = 0;
        receiptReads.mockClear();
        await act(async () => {
            actionOperationStore.mergeSnapshots({ serverId: 'other-home', snapshots: [{ ...snapshot, operationId: 'wrong-home', createdAt: 20 }] });
            actionOperationStore.mergeSnapshots({ serverId: HOME, snapshots: [
                { ...snapshot, operationId: 'wrong-account', createdAt: 30, scope: { ...snapshot.scope, accountId: 'other-account' } },
                { ...snapshot, operationId: 'wrong-controller', createdAt: 40, scope: { ...snapshot.scope, machineId: 'other-controller' } },
                { ...snapshot, operationId: 'wrong-resource', createdAt: 50, domainRef: { kind: 'managedMachine', id: 'other-resource' } },
            ] });
        });
        expect(renders - before).toBe(0);
        expect(hook.getCurrent()).toBe(retained);
        expect(historyVisits).toBe(0);
        expect(receiptReads).toHaveBeenCalledTimes(0);
        await act(async () => actionOperationStore.mergeSnapshots({ serverId: HOME, snapshots: [{ ...snapshot, revision: 2,
            state: 'failed', settledAt: 3, error: { error: 'Purchase failed', errorCode: 'provider_unavailable' } }] }));
        expect(rows().map(row => row.presenceWord)).toEqual(Array(2).fill(t('managedMachines.creation.mayExistShort')));
        const afterRows = railRows();
        expect(afterRows).toHaveLength(100);
        const previousByKey = new Map(previousRows.map(row => [machineCollectionRowKey(row), row]));
        expect(afterRows.filter(row => row !== previousByKey.get(machineCollectionRowKey(row)))).toEqual([rows()[0]]);
        expect(historyVisits).toBe(0);
        expect(receiptReads).toHaveBeenCalledTimes(2);
    } finally { capture.mockRestore(); receiptReads.mockRestore(); await hook.unmount(); }
});

it('updates collection status for phase-only changes and retains terminal setup diagnostics on the enrolled target', async () => {
    const { input, managed, snapshot } = managedOperationCollection('bound');
    const hook = await renderHook(() => useMachineCollection(input));
    const row = () => hook.getCurrent().sections.flatMap(section => section.rows)[0]!;
    const initialPresence = row().presence;
    try {
        const busy = { ...snapshot, progress: { kind: 'phase' as const, phase: 'managed.intent.busy', label: 'Busy' } };
        await act(async () => actionOperationStore.mergeSnapshots({ serverId: HOME, snapshots: [busy] }));
        expect(row().presence).toBe(t('managedRetention.busy'));
        await act(async () => actionOperationStore.mergeSnapshots({ serverId: HOME, snapshots: [{ ...busy, revision: 2,
            progress: { kind: 'phase', phase: 'managed.intent.draining', label: 'Draining' } }] }));
        expect(row().presence).toBe(t('managedRetention.draining'));
        const setup: ActionOperationSnapshotV1 = { ...snapshot, operationId: 'setup', actionId: 'machines.setup.apply', createdAt: 10,
            scope: { accountId: SCOPE.accountId, machineId: managed.enrolledMachineId! },
            domainRef: { kind: 'machineSetup', serverId: managed.homeId, machineId: managed.enrolledMachineId!, managedId: managed.id } };
        await act(async () => actionOperationStore.mergeSnapshots({ serverId: HOME, snapshots: [
            { ...setup, operationId: 'setup-tie-loser' }, setup,
        ] }));
        expect(row().presence).toBe(initialPresence);
        await act(async () => actionOperationStore.mergeSnapshots({ serverId: HOME, snapshots: [{ ...setup, revision: 2,
            state: 'failed', settledAt: 11, error: { error: 'Credential unavailable', errorCode: 'credential_unavailable' } }] }));
        expect(row().presence).toBe(t('managedMachines.credential.refused'));
        const diagnosed = row();
        await act(async () => {
            expect(actionOperationStore.dismissOperation({ serverId: HOME, operationId: setup.operationId })).toBe(true);
        });
        expect(row()).toBe(diagnosed);
    } finally { await hook.unmount(); }
});

it('keeps the sidebar and header on one presence fact after Create and a facts-equal inventory refresh', async () => {
    const connection = await restoreServerAccountForTest({ serverUrl: 'https://collection-identity.test', serverIdentityId: HOME });
    const base = Date.now();
    const controller = createMachineFixture({ id: 'create-controller', active: true, activeAt: base, presenceProtocolVersion: 1 });
    const created = createMachineFixture({ id: 'created-machine', active: false, activeAt: base, presenceProtocolVersion: 1 });
    const ended = createMachineFixture({ id: 'ended-machine', active: false, activeAt: base, presenceProtocolVersion: 1 });
    const retired = ManagedMachineV1Schema.parse({
        ...managedOperationCollection('bound').managed,
        enrolledMachineId: ended.id, allocation: 'confirmed-absent', desired: 'delete',
        observation: { observedAt: base, availability: 'absent' },
    });
    const managedByServerId = { [HOME]: [retired] };
    const options = { sourceServerId: HOME };
    storage.getState().applyMachines([controller, ended], true, options);
    const read = await renderHook(() => {
        const lists = useMachineListByServerId();
        const groups = React.useMemo((): readonly ActiveSelectionMachineGroup[] => [{
            serverId: HOME, serverName: 'Home', accountScope: SCOPE, status: 'idle', machines: lists[HOME] ?? EMPTY_MACHINES,
        }], [lists]);
        const inventory = useMachineCollection({ groups, groupedByHome: false, managedByServerId });
        const rows = React.useMemo(() => inventory.sections.flatMap(section => section.rows), [inventory]);
        return { inventory, counts: useMachineFleetPresence(groups, managedByServerId), rows: useMachineCollectionPresenceRows(rows),
            header: useMachinePresenceSummary(HOME, created.id) };
    });
    try {
        await act(async () => storage.getState().applyMachines([created], false, options));
        const retained = read.getCurrent().inventory;
        expect(read.getCurrent().rows.find(row => row.machineId === controller.id)?.online).toBe(true);
        expect(read.getCurrent().header.presenceOnline).toBe(false);
        expect(read.getCurrent().counts).toEqual({ online: 1, offline: 1, unknown: 0 });
        // A reconnect census or daemon-state publication can replace content
        // while the canonical presentation owner retains every displayed fact.
        await act(async () => storage.getState().applyMachines([controller, created, ended].map(machine => ({
            ...machine, daemonStateVersion: machine.daemonStateVersion + 1,
        })), true, options));
        expect(read.getCurrent().inventory).toBe(retained);
        await act(async () => flushMachineActivityUpdates({ sourceServerId: HOME, updates: new Map([
            [created.id, { id: created.id, active: true, activeAt: base + 1 }],
        ]) }));
        expect(read.getCurrent().header.presenceOnline).toBe(true);
        expect(read.getCurrent().header.reachability).toBe('reachable');
        expect(read.getCurrent().rows.find(row => row.machineId === created.id)?.online).toBe(true);
        expect(read.getCurrent().rows.find(row => row.machineId === controller.id)?.online).toBe(true);
        await act(async () => flushMachineActivityUpdates({ sourceServerId: HOME, updates: new Map([
            [created.id, { id: created.id, active: false, activeAt: base + 1 }],
        ]) }));
        expect(read.getCurrent().header.presenceOnline).toBe(false);
        expect(read.getCurrent().header.reachability).toBe('unreachable');
        expect(read.getCurrent().rows.find(row => row.machineId === created.id)?.online).toBe(false);
        expect(read.getCurrent().rows.find(row => row.machineId === controller.id)?.online).toBe(true);
    } finally { await read.unmount(); await connection.dispose(); }
});

it('projects only changed roster keys and counts on Machine activity and expiry', async () => {
    const connection = await restoreServerAccountForTest({ serverUrl: 'https://collection-identity.test', serverIdentityId: HOME });
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const base = Date.now();
    const machines = Array.from({ length: 100 }, (_, index) => createMachineFixture({
        id: `presence-cost-${index}`, active: index < 70, activeAt: base,
        ...(index === 0 ? {} : { presenceProtocolVersion: 1 }),
    }));
    storage.getState().applyMachines(machines, true, { sourceServerId: HOME });
    const groups: readonly ActiveSelectionMachineGroup[] = [{ serverId: HOME, serverName: 'Home', accountScope: SCOPE,
        status: 'idle', machines: storage.getState().machineListByServerId[HOME]! }];
    const hook = await renderHook(() => {
        const inventory = useMachineCollection({ groups, groupedByHome: false });
        const rows = React.useMemo(() => inventory.sections.flatMap(section => section.rows), [inventory]);
        return { rows: useMachineCollectionPresenceRows(rows, true), counts: useMachineFleetPresence(groups) };
    });
    const classify = vi.spyOn(reachability, 'resolveMachineFleetPresence');
    const requestWake = vi.spyOn(sessionListRuntimeClock, 'requestWake');
    const classifiedKeys = () => classify.mock.calls.map(([, machine]) => machine.id);
    const pulse = (machine: (typeof machines)[number], active: boolean) => storage.getState().applyMachineActivityUpdates([
        { id: machine.id, active, activeAt: Date.now() },
    ], { sourceServerId: HOME });
    try {
        const before = hook.getCurrent();
        expect(before.counts).toEqual({ online: 70, offline: 30, unknown: 0 });
        await act(async () => { vi.advanceTimersByTime(1); pulse(machines[1]!, true); });
        console.info('MACH_10_EQUAL_HEARTBEAT', { fleet: machines.length, classifications: classify.mock.calls.length });
        expect(new Set(classifiedKeys())).toEqual(new Set([machines[1]!.id]));
        expect(classify.mock.calls.length).toBeLessThanOrEqual(2);
        expect(hook.getCurrent().counts).toBe(before.counts);
        expect(hook.getCurrent().rows).toBe(before.rows);

        classify.mockClear();
        await act(async () => pulse(machines[0]!, true));
        console.info('MACH_10_EQUAL_RENEWAL', { clockWakeRequests: requestWake.mock.calls.length });
        expect(requestWake).not.toHaveBeenCalled();
        expect(hook.getCurrent().rows).toBe(before.rows);

        classify.mockClear();
        await act(async () => pulse(machines[1]!, false));
        const crossed = hook.getCurrent();
        expect(new Set(classifiedKeys())).toEqual(new Set([machines[1]!.id]));
        expect(classify.mock.calls.length).toBeLessThanOrEqual(2);
        expect(crossed.counts).toEqual({ online: 69, offline: 31, unknown: 0 });
        expect(crossed.rows.filter((row, index) => row !== before.rows[index]).map(row => row.machineId)).toEqual([machines[1]!.id]);

        await act(async () => { vi.advanceTimersByTime(1); pulse(machines[1]!, false); });
        const lastSeenChanged = hook.getCurrent();
        expect(lastSeenChanged.counts).toBe(crossed.counts);
        expect(lastSeenChanged.rows.filter((row, index) => row !== crossed.rows[index])).toMatchObject([
            { machineId: machines[1]!.id, lastSeenAt: Date.now() },
        ]);

        classify.mockClear();
        await act(async () => { vi.advanceTimersByTime(base + readMachineOnlineGraceMsFromEnv() + 1 - Date.now()); });
        expect(classify).not.toHaveBeenCalled();
        expect(hook.getCurrent().counts).toBe(crossed.counts);
        await act(async () => { vi.advanceTimersByTime(1); });
        expect(new Set(classifiedKeys())).toEqual(new Set([machines[0]!.id]));
        expect(hook.getCurrent().counts).toEqual({ online: 68, offline: 32, unknown: 0 });
        expect(hook.getCurrent().rows.filter((row, index) => row !== lastSeenChanged.rows[index]).map(row => row.machineId)).toEqual([machines[0]!.id]);
    } finally { classify.mockRestore(); requestWake.mockRestore(); await hook.unmount(); vi.useRealTimers(); await connection.dispose(); }
});

it('keeps the collection parent quiet when one Machine goes offline', async () => {
    const connection = await restoreServerAccountForTest({ serverUrl: 'https://collection-identity.test', serverIdentityId: HOME });
    const machines = Array.from({ length: 128 }, (_, index) => createMachineFixture({ id: `presence-${index}`, active: true, activeAt: Date.now(), presenceProtocolVersion: 1 }));
    storage.getState().applyMachines(machines, true, { sourceServerId: HOME });
    try {
        const screen = await renderScreen(<Fleet />);
        for (const counter of counters.values()) counter.reset();
        const before = fleetRenders;
        const previous = collection;
        await act(async () => storage.getState().applyMachineActivityUpdates([
            { id: 'presence-0', active: false, activeAt: Date.now() },
        ], { sourceServerId: HOME }));
        expect(fleetRenders - before).toBe(0);
        expect(collection).toBe(previous);
        expect(counters.get(`machine:${HOME}:presence-0`)!.read().renders).toBe(1);
        expect([...counters.entries()].filter(([key]) => key !== `machine:${HOME}:presence-0`)
            .reduce((total, [, counter]) => total + counter.read().renders, 0)).toBe(0);
        expect(screen.findByProps({ rowKey: `machine:${HOME}:presence-0` }).props.online).toBe(false);
    } finally { await connection.dispose(); }
});

it('keeps a retained collection row subscribed after an unrelated Machine content publication', async () => {
    const connection = await restoreServerAccountForTest({ serverUrl: 'https://collection-identity.test', serverIdentityId: HOME });
    const base = Date.now();
    const machines = Array.from({ length: 128 }, (_, index) => createMachineFixture({
        id: `retained-${index}`, active: true, activeAt: base, updatedAt: base, presenceProtocolVersion: 1,
    }));
    storage.getState().applyMachines(machines, true, { sourceServerId: HOME });
    try {
        const screen = await renderScreen(<Fleet />);
        const original = collection.sections.flatMap(section => section.rows).find(row => row.machineId === 'retained-0');
        const changed = { ...machines[0]!, updatedAt: base + 1, metadataVersion: machines[0]!.metadataVersion + 1,
            metadata: { ...machines[0]!.metadata!, happyCliVersion: '0.3.1' } };
        await act(async () => storage.getState().applyMachines([changed], false, { sourceServerId: HOME }));
        expect(storage.getState().machineListByServerId[HOME]!.find(machine => machine.id === changed.id)).not.toBe(machines[0]);
        expect(collection.sections.flatMap(section => section.rows).find(row => row.machineId === changed.id)).toBe(original);
        for (const counter of counters.values()) counter.reset();
        const before = fleetRenders;
        await act(async () => storage.getState().applyMachineActivityUpdates([
            { id: changed.id, active: false, activeAt: base + 60_000 },
        ], { sourceServerId: HOME }));
        expect(fleetRenders - before).toBe(0);
        expect(counters.get(`machine:${HOME}:retained-0`)!.read().renders).toBe(1);
        expect([...counters.entries()].filter(([key]) => key !== `machine:${HOME}:retained-0`)
            .reduce((total, [, counter]) => total + counter.read().renders, 0)).toBe(0);
        expect(screen.findByProps({ rowKey: `machine:${HOME}:retained-0` }).props.online).toBe(false);
    } finally { await connection.dispose(); }
});

it('keeps 113 hydrated rows with zero skeleton re-entries when one unread Machine arrives', async () => {
    const connection = await restoreServerAccountForTest({ serverUrl: 'https://collection-identity.test', serverIdentityId: HOME });
    // UI-ACCEPT R7 observed a real Account grow from 113 to 114 Machines.
    const machines = Array.from({ length: 113 }, (_, index) => createMachineFixture({ id: `ready-${index}` }));
    storage.getState().applyMachines(machines, true, { sourceServerId: HOME });
    try {
        const screen = await renderScreen(<Fleet />);
        expect(collection!.firstAnswerPending).toBe(false);
        for (const counter of counters.values()) counter.reset();
        const arriving = createMachineFixture({ id: 'arriving', metadata: null, availability: undefined });
        await act(async () => { storage.getState().applyMachines([arriving], false, { sourceServerId: HOME }); });
        expect(collection!.firstAnswerPending).toBe(false);
        expect(screen.tree.findAll(node => String(node.type) === 'row')).toHaveLength(113);
        expect(screen.tree.findAll(node => String(node.type) === 'skeleton')).toHaveLength(1);
        expect([...counters.entries()].filter(([key]) => key !== `machine:${HOME}:arriving`)
            .reduce((sum, [, counter]) => sum + counter.read().renders, 0)).toBe(0);
        const ready = createMachineFixture({ id: 'arriving', metadataVersion: arriving.metadataVersion + 1 });
        await act(async () => { storage.getState().applyMachines([ready], false, { sourceServerId: HOME }); });
        expect(screen.tree.findAll(node => String(node.type) === 'row')).toHaveLength(114);
        expect(screen.tree.findAll(node => String(node.type) === 'skeleton')).toHaveLength(0);
    } finally { await connection.dispose(); }
});

it('replaces only the changed row across a 128-machine store publication, reorder and equal refresh', async () => {
    const connection = await restoreServerAccountForTest({ serverUrl: 'https://collection-identity.test', serverIdentityId: HOME });
    const machines = Array.from({ length: 128 }, (_, index) => createMachineFixture({
        id: `machine-${index}`, active: true, activeAt: 0,
        metadata: { ...createMachineFixture().metadata!, displayName: `Machine ${String(index).padStart(3, '0')}` },
    }));
    storage.getState().applyMachines(machines, true, { sourceServerId: HOME });
    try {
        await renderScreen(<Fleet />);
        expect(counters.size).toBe(128);
        for (const counter of counters.values()) counter.reset();
        const initialRows = new Map(collection!.sections.flatMap(section => section.rows.map(row => [machineCollectionRowKey(row), row] as const)));
        const changed = { ...machines[0]!, metadataVersion: machines[0]!.metadataVersion + 1,
            metadata: { ...machines[0]!.metadata!, displayName: 'Zebra' } };
        await act(async () => { storage.getState().applyMachines([changed], false, { sourceServerId: HOME }); });
        expect([...counters.entries()].filter(([, counter]) => counter.read().renders > 0).map(([key]) => key))
            .toEqual([`machine:${HOME}:machine-0`]);
        expect([...counters.values()].reduce((sum, counter) => sum + counter.read().renders, 0)).toBe(1);
        for (const row of collection!.sections.flatMap(section => section.rows)) {
            if (row.machineId !== changed.id) expect(row).toBe(initialRows.get(machineCollectionRowKey(row)));
        }
        expect(collection!.sections[0]!.rows.at(-1)?.title).toBe('Zebra');

        const settled = collection!;
        for (const counter of counters.values()) counter.reset();
        await act(async () => {
            storage.getState().applyMachines([...machines.slice(1).reverse(), changed], true, { sourceServerId: HOME });
        });
        expect(collection!).toBe(settled);
        expect([...counters.values()].reduce((sum, counter) => sum + counter.read().renders, 0)).toBe(0);
    } finally { await connection.dispose(); }
});
