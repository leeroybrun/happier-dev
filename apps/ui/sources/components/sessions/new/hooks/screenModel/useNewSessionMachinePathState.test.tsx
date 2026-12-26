import { act } from 'react-test-renderer';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Placement imports reach the Socket SDK before the awaited transport installation.
vi.mock('socket.io-client', async importOriginal =>
    (await import('@/dev/testkit/harness/sessionOpsNetworkBoundary')).createSessionOpsSocketIoClientBoundary(importOriginal));

import { createMachineFixture, createMachineMetadataFixture, createSessionFixture, renderHook, waitForTestEvent } from '@/dev/testkit';
import { publishMachineActivityForTest } from '@/dev/testkit/harness/machinePresence';
import { installSessionOpsNetworkBoundary } from '@/dev/testkit/harness/sessionOpsNetworkBoundary';
import type { Machine, Session } from '@/sync/domains/state/storageTypes';
import type { ManagedSessionDefaultsContext } from '@happier-dev/protocol/teams/managedDefaults';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';

import { createManagedMachineSelectionDraft } from '@/sync/domains/state/newSessionManagedMachineDraft';
import { recordMachineRequestFailed, recordMachineRequestSucceeded } from '@/sync/domains/machines/reachability/machineReachability';
import { storage } from '@/sync/domains/state/storageStore';
import { useNewSessionPlacementSessions } from './useNewSessionPlacementSessions';
import { useNewSessionPlacementMachines } from './useNewSessionPlacementMachines';
import { getMachineDisplayName, getMachineSentenceName } from '@/utils/sessions/machineDisplayNames';

const network = await installSessionOpsNetworkBoundary();
beforeAll(async () => {
    await network.addHome('https://server-a', 'account-a');
    await network.addHome('https://server-b', 'account-b');
    await network.addHome('https://server-c', 'account-c');
});
beforeEach(() => network.resetRequests());
afterAll(() => network.dispose());
const { useNewSessionMachinePathState } = await import('./useNewSessionMachinePathState');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type MachineFixtureInput = {
    id: string;
    installationId?: string;
    isShared?: boolean;
    metadata?: Partial<NonNullable<Machine['metadata']>> | null;
    active?: boolean;
    activeAt?: number;
    revokedAt?: number | null;
} & Partial<Pick<Machine, 'managedMachineRef' | 'managedInputRuntime' | 'access'>>;

type HookState = ReturnType<typeof useNewSessionMachinePathState>;
type HookParams = Omit<Parameters<typeof useNewSessionMachinePathState>[0], 'serverId'> & { serverId?: string | null };

function makeMachine({ id, metadata, ...overrides }: MachineFixtureInput): Machine {
    const base = createMachineFixture({ id, presenceProtocolVersion: 1, ...overrides });
    // These tests intentionally model partially hydrated machine metadata.
    const mergedMetadata = metadata === undefined
        ? base.metadata
        : metadata === null
            ? null
            : {
                ...(base.metadata ?? {}),
                ...metadata,
            } as NonNullable<Machine['metadata']>;
    return {
        ...base,
        ...overrides,
        id,
        metadata: mergedMetadata,
    };
}

function toMachines(...machines: MachineFixtureInput[]): Machine[] {
    const rows = machines.map(makeMachine);
    publishMachineActivityForTest(rows);
    return rows;
}

function createSession(input: Readonly<{
    id: string;
    machineId: string;
    path: string;
    updatedAt?: number;
}>): Session {
    return {
        id: input.id,
        seq: 1,
        createdAt: 1,
        updatedAt: input.updatedAt ?? 1,
        active: true,
        activeAt: 1,
        metadata: {
            machineId: input.machineId,
            path: input.path,
            homeDir: '/Users/test',
            host: 'host.local',
            flavor: 'claude',
        },
        metadataVersion: 1,
        agentState: null,
        agentStateVersion: 1,
        thinking: false,
        thinkingAt: 0,
        presence: 'online',
    };
}

function getSelection(state: HookState): Readonly<{
    selectedMachineId: string | null;
    selectedPath: string;
}> {
    return {
        selectedMachineId: state.selectedMachineId,
        selectedPath: state.selectedPath,
    };
}

async function renderMachinePathState(initialProps: HookParams) {
    if (typeof initialProps.machines !== 'function') publishMachineActivityForTest(initialProps.machines);
    const hook = await renderHook((props: HookParams) => useNewSessionMachinePathState({ serverId: 'server-a', ...props }), {
        initialProps,
    });
    return { ...hook, rerender: async (props: HookParams) => {
        if (typeof props.machines !== 'function') publishMachineActivityForTest(props.machines);
        await hook.rerender(props);
    } };
}

// A retained projection does not itself carry an answered live Activity ingress.
function publishMachinePathSnapshot(snapshot: Partial<ReturnType<typeof storage.getState>>) {
    for (const machines of Object.values(snapshot.machineListByServerId ?? {})) {
        publishMachineActivityForTest(machines ?? []);
    }
    storage.setState(snapshot);
}

describe('useNewSessionMachinePathState', () => {
    it.each(['home', 'team', 'group'] as const)('retains a %s Machine default absent from inventory for the destination owner to explain', async layer => {
        const props: HookParams = {
            machines: toMachines({ id: 'member-machine' }), recentMachinePaths: [],
            machineIdParam: undefined, pathParam: undefined,
            managedDefaults: ((): HookParams['managedDefaults'] => {
                const defaults = { placement: { kind: 'machine' as const, target: { serverId: 'server-a', machineId: 'admin-only-machine' } } };
                return layer === 'home' ? { homeDefaults: defaults }
                    : layer === 'team' ? { teamDefaults: { team: defaults, groups: {} } }
                        : { teamDefaults: { team: {}, groups: { 'group-a': defaults } }, groupIds: ['group-a'] };
            })(),
        };
        const hook = await renderMachinePathState(props);
        try {
            expect(hook.getCurrent().selectedMachineId).toBe('admin-only-machine');
            expect(hook.getCurrent().executionTarget).toEqual({ kind: 'machine',
                target: { serverId: 'server-a', machineId: 'admin-only-machine' } });
            expect(hook.getCurrent().managedPlacementPreset).toBeNull();
        } finally { await hook.unmount(); }
    });

    it.each(['asleep', 'starting'] as const)('defers separated-folder preflight for an admitted %s Machine until it is online', async wakeState => {
        const home = await network.addHome('https://server-a', 'account-a', { serverIdentityId: `wake-folder-${wakeState}` });
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const serverId = resolveServerProfileScopeId(home);
        const machine = createMachineFixture({ id: `wake-folder-${wakeState}`, active: false, activeAt: 0, presenceProtocolVersion: 1,
            isShared: true, access: { custodian: { accountId: 'owner', displayName: 'Owner' }, role: 'use', resourceMode: 'plain', accessState: 'ready' },
            metadata: createMachineMetadataFixture({ platform: 'linux', homeDir: '/owner', agentIsolation: { enabled: true, memberProvisioning: 'linuxUsersV1' } }),
            managedInputRuntime: { nativeReady: false, wakeState, newSessionWake: { kind: 'available' } } });
        network.respond('machines.agentIsolation.status', { protection: 'member_separated', status: { kind: 'effective', platform: 'linux' } });
        network.respond('daemon.sessionCreation.directoryPreflight.v1', { ok: false, code: 'invalid_directory' });
        const props = { serverId, machines: [machine], recentMachinePaths: [], sessions: [], machineIdParam: machine.id, pathParam: '/chosen' };
        const hook = await renderMachinePathState(props);
        try {
            expect(hook.getCurrent().selectedPath).toBe('/chosen');
            expect(hook.getCurrent().directoryPreflight).toEqual({ ready: true, code: null });
            expect(network.requests.filter(request => request.method === 'daemon.sessionCreation.directoryPreflight.v1')).toHaveLength(0);
            await hook.rerender({ ...props, machines: [{ ...machine, active: true, activeAt: Date.now() }] });
            await waitForTestEvent(hook.subscribe, () => hook.getCurrent().directoryPreflight, value => value.code === 'invalid_directory');
            expect(hook.getCurrent().directoryPreflight.ready).toBe(false);
        } finally { await hook.unmount(); }
    });
    it('keeps the exact authored directory from the route through preflight', async () => {
        const directory = '/tmp/selected ';
        const hook = await renderMachinePathState({ machines: toMachines({ id: 'machine-1' }), recentMachinePaths: [],
            machineIdParam: 'machine-1', pathParam: directory });
        try {
            expect(hook.getCurrent().getRequestedPath()).toBe(directory);
            expect(hook.getCurrent().directoryIntent).toEqual({ kind: 'path', path: directory });
        } finally { await hook.unmount(); }
    });

    it.each(['new draft', 'reopened draft'] as const)('uses the active Home scope for placement when a %s names its profile', async draft => {
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const { useNewSessionProjectFilesPlacement } = await import('./useNewSessionProjectFilesPlacement');
        const home = await network.addHome('https://authoring-home.example.test', 'authoring-account', {
            serverIdentityId: 'srv_authoring_home',
        });
        const serverId = resolveServerProfileScopeId(home);
        expect(home.id).not.toBe(serverId);
        const machineId = 'plugin-machine';
        const directory = '/requested/plugin';
        const persistedExecutionTarget = { kind: 'machine' as const, target: { serverId: home.id, machineId } };
        const projectFiles = draft === 'reopened draft' ? { kind: 'none' } as const : undefined;
        const machines = toMachines({ id: machineId });
        const hook = await renderHook(() => {
            const state = useNewSessionMachinePathState({
                serverId, machines, recentMachinePaths: [], machineIdParam: undefined, pathParam: undefined,
                persistedExecutionTarget, persistedPlacementExplicit: true, persistedPath: directory,
            });
            const { sessionPlacement } = useNewSessionProjectFilesPlacement({
                draftKey: 'plugin-authoring', selectedPath: state.selectedPath,
                executionTarget: state.executionTarget, managedMachineSelection: null, projectFilesSource: state.projectFilesSource,
                hydratedPlacement: projectFiles ? { ...persistedExecutionTarget, projectFiles } : undefined,
            });
            return { state, sessionPlacement };
        });
        try {
            const { state, sessionPlacement } = hook.getCurrent();
            expect(state.directoryIntent).toEqual({ kind: 'path', path: directory });
            expect(sessionPlacement).toMatchObject({ kind: 'machine', target: { serverId, machineId } });
            expect(sessionPlacement?.projectFiles).toEqual(projectFiles);
        } finally { await hook.unmount(); }
    });

    it('persists authored placement rather than copying a managed default across reopen', async () => {
        const props: HookParams = { machines: toMachines({ id: 'automatic' }, { id: 'team-a' }, { id: 'team-b' }, { id: 'chosen' }),
            recentMachinePaths: [{ machineId: 'team-a', path: '/team-a-project' }, { machineId: 'team-b', path: '/team-b-project' }],
            machineIdParam: undefined, pathParam: undefined };
        const defaults = (machineId: string): ManagedSessionDefaultsContext => ({ teamDefaults: {
            team: { placement: { kind: 'machine', target: { serverId: 'server-a', machineId } } }, groups: {},
        } });
        const hook = await renderMachinePathState({ ...props, managedDefaults: defaults('team-a') });
        try {
            const passive = hook.getCurrent().placementForPersistence;
            expect(passive).toEqual({ executionTarget: undefined, selectedMachineId: null, managedMachineSelection: null, selectedPath: '' });
            const reopened = await renderMachinePathState({ ...props, managedDefaults: defaults('team-b'),
                persistedExecutionTarget: passive.executionTarget, persistedMachineId: passive.selectedMachineId,
                persistedManagedMachineSelection: passive.managedMachineSelection, persistedPath: passive.selectedPath });
            try {
                expect(reopened.getCurrent().selectedMachineId).toBe('team-b');
                expect(reopened.getCurrent().selectedPath).toBe('/team-b-project');
            } finally { await reopened.unmount(); }
            await act(async () => hook.getCurrent().setSelectedMachineId('chosen'));
            await hook.rerender({ ...props, managedDefaults: { policyDefaults: { locked: true, organization: 'Example',
                values: { placement: { kind: 'machine', target: { serverId: 'server-a', machineId: 'team-a' } } } } } });
            const authored = hook.getCurrent().placementForPersistence;
            expect(authored.executionTarget).toEqual({ kind: 'machine', target: { serverId: 'server-a', machineId: 'chosen' } });
            const explicitReopened = await renderMachinePathState({ ...props, managedDefaults: defaults('team-b'),
                persistedPlacementExplicit: authored.placementExplicit,
                persistedExecutionTarget: authored.executionTarget, persistedMachineId: authored.selectedMachineId,
                persistedManagedMachineSelection: authored.managedMachineSelection, persistedPath: authored.selectedPath });
            // A choice in this draft stays explicit after restore; legacy remembered targets remain below defaults.
            try {
                expect(explicitReopened.getCurrent().selectedMachineId).toBe('chosen');
            }
            finally { await explicitReopened.unmount(); }
        } finally { await hook.unmount(); }
    });

    it.each(['legacy', 'qualified'] as const)('preselects the Team preset over a %s remembered draft machine, while fresh choices win', async shape => {
        const preset = { kind: 'preset', homeId: 'home-a', presetId: 'preset-a' } as const;
        const props: HookParams = { machines: toMachines({ id: 'remembered' }, { id: 'chosen' }), recentMachinePaths: [],
            machineIdParam: undefined, pathParam: undefined, persistedMachineId: 'remembered',
            ...(shape === 'qualified' ? { persistedExecutionTarget: { kind: 'machine', target: { serverId: 'server-a', machineId: 'remembered' } } as const } : {}),
        };
        const managedDefaults: ManagedSessionDefaultsContext = { teamDefaults: { team: { placement: preset }, groups: {} } };
        const hook = await renderMachinePathState(props);
        try {
            expect(hook.getCurrent().selectedMachineId).toBe('remembered');
            await hook.rerender({ ...props, managedDefaults });
            expect(hook.getCurrent().managedPlacementPreset).toEqual(preset);
            expect(hook.getCurrent().executionTarget).toBeNull();
            await act(async () => hook.getCurrent().setSelectedMachineId('chosen'));
            expect(hook.getCurrent().selectedMachineId).toBe('chosen');
            expect(hook.getCurrent().managedPlacementPreset).toBeNull();
        } finally { await hook.unmount(); }
        const linked = await renderMachinePathState({ ...props, managedDefaults, machineIdParam: 'chosen' });
        try { expect(linked.getCurrent().selectedMachineId).toBe('chosen'); }
        finally { await linked.unmount(); }
    });

    it.each(['committed', 'draft', 'noFolder'] as const)('keeps the effective managed machine when its directory intent becomes explicit: %s', async source => {
        const props: HookParams = { machines: toMachines({ id: 'automatic' }, { id: 'team-a' }, { id: 'team-b' }),
            recentMachinePaths: [], machineIdParam: undefined, pathParam: undefined };
        const defaults = (machineId: string): ManagedSessionDefaultsContext => ({ teamDefaults: {
            team: { placement: { kind: 'machine', target: { serverId: 'server-a', machineId } } }, groups: {},
        } });
        const hook = await renderMachinePathState(props);
        try {
            await hook.rerender({ ...props, managedDefaults: defaults('team-a') });
            await act(async () => source === 'committed' ? hook.getCurrent().setSelectedPath('/authored')
                : source === 'draft' ? hook.getCurrent().setDraftSelectedPath('/authored')
                    : hook.getCurrent().setDirectoryIntent({ kind: 'managed' }));
            expect(hook.getCurrent().placementForPersistence.executionTarget).toEqual({
                kind: 'machine', target: { serverId: 'server-a', machineId: 'team-a' },
            });
            await hook.rerender({ ...props, managedDefaults: defaults('team-b') });
            expect(hook.getCurrent().selectedMachineId).toBe('team-a');
            expect(hook.getCurrent().getRequestedPath()).toBe(source === 'noFolder' ? '' : '/authored');
            if (source === 'noFolder') expect(hook.getCurrent().directoryIntent).toEqual({ kind: 'managed' });
        } finally { await hook.unmount(); }
    });

    describe('a Preset that names a Machine and a folder', () => {
        const machines = () => toMachines(
            { id: 'laptop', active: true, metadata: { homeDir: '/Users/me' } },
            { id: 'devbox', active: true, metadata: { homeDir: '/home/me' } },
        );
        const presetPlace = { target: { serverId: 'server-a', machineId: 'devbox' }, directory: '/srv/release' };
        const params = (overrides: Partial<HookParams> = {}): HookParams => ({
            serverId: 'server-a', machines: machines(), recentMachinePaths: [{ machineId: 'laptop', path: '/Users/me/notes' }],
            sessions: [], machineIdParam: null, pathParam: null, ...overrides,
        });

        it('starts there instead of on the preferred Machine, and leaves that Machine\'s default behind when it is deselected', async () => {
            const hook = await renderHook((next: HookParams) => useNewSessionMachinePathState({ serverId: 'server-a', ...next }), { initialProps: params() });
            expect(hook.getCurrent()).toMatchObject({ selectedMachineId: 'laptop', selectedPath: '/Users/me/notes' });
            await hook.rerender(params({ presetPlacement: presetPlace }));
            expect(hook.getCurrent()).toMatchObject({ selectedMachineId: 'devbox', selectedPath: '/srv/release' });
            // It is the Preset's place, not something this person chose for the start.
            expect(hook.getCurrent().placementForPersistence.placementExplicit).toBeUndefined();
            await hook.rerender(params({ presetPlacement: null }));
            expect(hook.getCurrent()).toMatchObject({ selectedMachineId: 'laptop', selectedPath: '/Users/me/notes' });
        });

        it('gives way to the Machine or folder the person picks for this start', async () => {
            const hook = await renderHook(() => useNewSessionMachinePathState({ serverId: 'server-a', ...params({ presetPlacement: presetPlace }) }));
            await act(async () => { hook.getCurrent().setSelectedPath('/srv/hotfix'); });
            expect(hook.getCurrent()).toMatchObject({ selectedMachineId: 'devbox', selectedPath: '/srv/hotfix' });
            await act(async () => { hook.getCurrent().setSelectedMachineId('laptop'); });
            expect(hook.getCurrent()).toMatchObject({ selectedMachineId: 'laptop', selectedPath: '/Users/me/notes' });
            expect(hook.getCurrent().placementForPersistence).toMatchObject({ placementExplicit: true, selectedMachineId: 'laptop' });
        });

        it('stays on a Machine that is gone, so the composer says so instead of moving the start elsewhere', async () => {
            const hook = await renderHook(() => useNewSessionMachinePathState({ serverId: 'server-a', ...params({
                presetPlacement: { ...presetPlace, target: { serverId: 'server-a', machineId: 'removed' } } }) }));
            expect(hook.getCurrent()).toMatchObject({ selectedMachineId: 'removed', selectedMachine: null, selectedPath: '/srv/release' });
        });
    });

    it('keeps an untouched folder with the effective locked machine and restores the picked target on unlock', async () => {
        const props: HookParams = { machines: toMachines({ id: 'chosen' }, { id: 'locked' }),
            recentMachinePaths: [{ machineId: 'chosen', path: '/chosen-project' }, { machineId: 'locked', path: '/locked-project' }],
            machineIdParam: undefined, pathParam: undefined };
        const locked: HookParams = { ...props, managedDefaults: { policyDefaults: {
            values: { placement: { kind: 'machine', target: { serverId: 'server-a', machineId: 'locked' } } },
            locked: true, organization: 'Example',
        } } };
        const hook = await renderMachinePathState(locked);
        try {
            expect(hook.getCurrent().selectedPath).toBe('/locked-project');
            await act(async () => hook.getCurrent().setSelectedMachineId('chosen'));
            expect(hook.getCurrent().selectedMachineId).toBe('locked');
            expect(hook.getCurrent().selectedPath).toBe('/locked-project');
            await hook.rerender(props);
            expect(hook.getCurrent().selectedMachineId).toBe('chosen');
            expect(hook.getCurrent().selectedPath).toBe('/chosen-project');
        } finally { await hook.unmount(); }
    });

    it('keeps a managed machine qualified while another Home has the same machine id', async () => {
        const managedDefaults: ManagedSessionDefaultsContext = { teamDefaults: {
            team: { placement: { kind: 'machine', target: { serverId: 'server-b', machineId: 'same-id' } } }, groups: {},
        } };
        const props: HookParams = { machines: toMachines({ id: 'same-id', metadata: { homeDir: '/wrong-home' } }),
            recentMachinePaths: [{ machineId: 'same-id', path: '/wrong-project' }],
            machineIdParam: undefined, pathParam: undefined, managedDefaults };
        const hook = await renderMachinePathState(props);
        try {
            expect(hook.getCurrent().executionTarget).toEqual({ kind: 'machine', target: { serverId: 'server-b', machineId: 'same-id' } });
            expect(hook.getCurrent().selectedMachine).toBeNull();
            expect(hook.getCurrent().selectedMachineDisplay).toBeNull();
            expect(hook.getCurrent().selectedMachineSentenceName).toBeNull();
            expect(hook.getCurrent().agentCatalogMachineId).toBeNull();
            expect(hook.getCurrent().selectedPath).toBe('');
            expect(hook.getCurrent().machineHomeDir).toBe('');
            expect(hook.getCurrent().getRequestedPath()).toBe('');
            expect(hook.getCurrent().directoryIntent).toBeNull();
            expect(hook.getCurrent().directoryPreflight).toEqual({ ready: false, code: 'unavailable' });
            await hook.rerender({ ...props, serverId: 'server-b', machines: toMachines({ id: 'same-id', metadata: { homeDir: '/right-home' } }),
                recentMachinePaths: [{ machineId: 'same-id', path: '/right-project' }] });
            expect(hook.getCurrent().selectedMachine?.metadata?.homeDir).toBe('/right-home');
            expect(hook.getCurrent().selectedPath).toBe('/right-project');
            expect(hook.getCurrent().directoryPreflight).toEqual({ ready: true, code: null });
        } finally { await hook.unmount(); }
    });

    it('follows hydrated Team placement until a person selects a target, while policy locks still win', async () => {
        const machines = toMachines({ id: 'automatic' }, { id: 'team-a' }, { id: 'team-b' }, { id: 'chosen' }, { id: 'locked' });
        const props: HookParams = { machines, recentMachinePaths: [
            { machineId: 'automatic', path: '/automatic-project' }, { machineId: 'team-a', path: '/team-a-project' },
            { machineId: 'team-b', path: '/team-b-project' },
        ], machineIdParam: undefined, pathParam: undefined };
        const teamDefaults = (machineId: string): ManagedSessionDefaultsContext => ({
            teamDefaults: { team: { placement: { kind: 'machine', target: { serverId: 'server-a', machineId } } }, groups: {} },
        });
        const hook = await renderMachinePathState(props);
        try {
            await hook.rerender({ ...props, managedDefaults: teamDefaults('team-a') });
            expect(hook.getCurrent().selectedMachineId).toBe('team-a');
            expect(hook.getCurrent().selectedPath).toBe('/team-a-project');
            await hook.rerender({ ...props, managedDefaults: teamDefaults('team-b') });
            expect(hook.getCurrent().selectedMachineId).toBe('team-b');
            expect(hook.getCurrent().selectedPath).toBe('/team-b-project');
            await hook.rerender(props);
            expect(hook.getCurrent().selectedMachineId).toBe('automatic');
            expect(hook.getCurrent().selectedPath).toBe('/automatic-project');
            await hook.rerender({ ...props, managedDefaults: teamDefaults('team-b') });
            await act(async () => hook.getCurrent().setSelectedMachineId('chosen'));
            await hook.rerender({ ...props, managedDefaults: teamDefaults('team-a') });
            expect(hook.getCurrent().selectedMachineId).toBe('chosen');
            await hook.rerender({ ...props, managedDefaults: { ...teamDefaults('team-a'), policyDefaults: {
                values: { placement: { kind: 'machine', target: { serverId: 'server-a', machineId: 'locked' } } },
                locked: true, organization: 'Example',
            } } });
            expect(hook.getCurrent().selectedMachineId).toBe('locked');
            await act(async () => hook.getCurrent().setSelectedMachineId('team-b'));
            expect(hook.getCurrent().selectedMachineId).toBe('locked');
            await hook.rerender({ ...props, managedDefaults: teamDefaults('team-a') });
            expect(hook.getCurrent().selectedMachineId).toBe('team-b');
            await act(async () => hook.getCurrent().setTemporaryComputerTarget({ serverId: 'server-a',
                artifactTarget: 'linux-x64', workspace: { kind: 'choose_on_endpoint' } }));
            await hook.rerender({ ...props, managedDefaults: teamDefaults('team-b') });
            expect(hook.getCurrent().executionTarget?.kind).toBe('temporary_computer');
        } finally { await hook.unmount(); }
    });

    it('keeps a default preset selected for the canonical configurator rather than falling back to a machine', async () => {
        const hook = await renderMachinePathState({ machines: toMachines({ id: 'automatic' }), recentMachinePaths: [],
            machineIdParam: undefined, pathParam: undefined, managedDefaults: {
                teamDefaults: { team: { placement: { kind: 'preset', homeId: 'home-a', presetId: 'preset-a' } }, groups: {} },
            } });
        try {
            expect(hook.getCurrent().executionTarget).toBeNull();
            expect(hook.getCurrent().managedMachineSelection).toBeNull();
            expect(hook.getCurrent().managedPlacementPreset).toEqual({ kind: 'preset', homeId: 'home-a', presetId: 'preset-a' });
        } finally { await hook.unmount(); }
    });

    it('retains the chosen Project files source before preset selection clears the execution target', async () => {
        const draft = createManagedMachineSelectionDraft({
            selection: { kind: 'preset', homeId: 'home-a', id: 'preset-a', revision: 1 },
            receipt: { launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
                controller: { machineId: 'other-controller', installationId: 'installation' }, optionStatus: 'current', prerequisites: [],
                billing: { location: 'local', stoppedBilling: 'not-billed' }, retentionCapabilities: { supportedIntents: ['delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
        });
        const hook = await renderMachinePathState({ machines: toMachines({ id: 'host' }, { id: 'enrolled' }), recentMachinePaths: [],
            machineIdParam: 'host', pathParam: '/source/with-edits' });
        try {
            await act(async () => hook.getCurrent().setDraftSelectedPath('/source/typed-before-preset'));
            await act(async () => hook.getCurrent().setManagedMachineTarget(draft));
            expect(hook.getCurrent().executionTarget).toBeNull();
            const projectFilesSource = { target: { serverId: 'server-a', machineId: 'host' }, directory: '/source/typed-before-preset' };
            expect(hook.getCurrent()).toMatchObject({ projectFilesSource });
            await act(async () => hook.getCurrent().adoptManagedMachineTarget('enrolled'));
            expect(hook.getCurrent()).toMatchObject({ projectFilesSource });
            await act(async () => hook.getCurrent().cancelManagedMachineTarget());
            expect(hook.getCurrent()).toMatchObject({ managedMachineSelection: draft, executionTarget: null, projectFilesSource });
        } finally { await hook.unmount(); }
    });
    it('brings no folder to a cloud machine when the person chose none', async () => {
        const draft = createManagedMachineSelectionDraft({
            selection: { kind: 'preset', homeId: 'home-a', id: 'preset-a', revision: 1 },
            receipt: { launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
                optionStatus: 'current', prerequisites: [],
                billing: { location: 'cloud', stoppedBilling: 'unknown' }, retentionCapabilities: { supportedIntents: ['delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
        });
        for (const recentMachinePaths of [[], [{ machineId: 'host', path: '/source/last-used' }]]) {
            const hook = await renderMachinePathState({ machines: toMachines({ id: 'host' }), recentMachinePaths,
                machineIdParam: 'host', pathParam: undefined });
            try {
                const before = hook.getCurrent().selectedPath;
                expect(before).not.toBe('');
                await act(async () => hook.getCurrent().setManagedMachineTarget(draft));
                expect(hook.getCurrent()).toMatchObject({ projectFilesSource: undefined, directoryKind: 'managed', selectedPath: '' });
                await act(async () => hook.getCurrent().setSelectedMachineId('host'));
                expect(hook.getCurrent()).toMatchObject({ directoryKind: 'path', selectedPath: before });
            } finally { await hook.unmount(); }
        }
        // A reopened draft names its folder as chosen, or it wasn't.
        const target = { serverId: 'server-a', machineId: 'host' };
        const lastUsed = { target, directory: '/source/last-used' };
        const project = { kind: 'managed' as const, workspace: { v: 2 as const, kind: 'managed' as const, serverId: 'server-a', workspaceId: 'guest-ref',
            managedId: 'guest-id', controller: { machineId: 'host', installationId: 'installation' }, rootPath: '/project' } };
        for (const [persistedProjectFilesSource, persistedPath, projectFilesSource] of [
            [lastUsed, '', undefined], [lastUsed, lastUsed.directory, lastUsed], [project, '', project],
            [{ target, directory: '/home/host' }, '/home/host', undefined],
        ] as const) {
            const hook = await renderMachinePathState({ machines: toMachines({ id: 'host', metadata: { homeDir: '/home/host' } }), recentMachinePaths: [{ machineId: 'host', path: '/source/last-used' }],
                machineIdParam: undefined, pathParam: undefined, persistedPath, persistedProjectFilesSource, requestedManagedMachineSelection: draft });
            try {
                expect(hook.getCurrent().projectFilesSource).toEqual(projectFilesSource);
                expect(hook.getCurrent().directoryKind).toBe(projectFilesSource ? 'path' : 'managed');
            } finally { await hook.unmount(); }
        }
    });
    it('never saves another Machine\'s default folder as the one the route named', async () => {
        const hook = await renderMachinePathState({ machines: toMachines({ id: 'host' }, { id: 'other' }),
            recentMachinePaths: [{ machineId: 'other', path: '/other/last-used' }], machineIdParam: 'host', pathParam: '/route' });
        try {
            expect(hook.getCurrent().placementForPersistence.selectedPath).toBe('/route');
            await act(async () => hook.getCurrent().setSelectedMachineId('other'));
            expect(hook.getCurrent().selectedPath).toBe('/other/last-used');
            expect(hook.getCurrent().placementForPersistence.selectedPath).toBe('');
        } finally { await hook.unmount(); }
    });
    it('uses the reviewed locked preset through enrollment without discarding its creation receipt', async () => {
        const draft = createManagedMachineSelectionDraft({
            selection: { kind: 'preset', homeId: 'home-a', id: 'preset-a', revision: 1 },
            receipt: { launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
                controller: { machineId: 'host', installationId: 'installation' }, optionStatus: 'current', prerequisites: [],
                billing: { location: 'local', stoppedBilling: 'not-billed' }, retentionCapabilities: { supportedIntents: ['delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
        });
        const hook = await renderMachinePathState({ machines: toMachines({ id: 'host' }, { id: 'enrolled' }), recentMachinePaths: [],
            machineIdParam: undefined, pathParam: undefined, managedDefaults: { policyDefaults: {
                values: { placement: { kind: 'preset', homeId: 'home-a', presetId: 'preset-a' } }, locked: true, organization: 'Example',
            } } });
        try {
            await act(async () => hook.getCurrent().setManagedMachineTarget(draft));
            expect(hook.getCurrent().managedPlacementPreset).toBeNull();
            expect(hook.getCurrent().managedMachineSelection).toEqual(draft);
            await act(async () => hook.getCurrent().adoptManagedMachineTarget('enrolled'));
            expect(hook.getCurrent().selectedMachineId).toBe('enrolled');
            expect(hook.getCurrent().managedMachineSelection).toEqual(draft);
        } finally { await hook.unmount(); }
    });

    it.each(['route', 'picker'] as const)('keeps an explicit %s target ahead of unlocked Team placement', async (source) => {
        const machines = toMachines({ id: 'authored' }, { id: 'team' });
        const props: HookParams = { machines, recentMachinePaths: [], machineIdParam: source === 'route' ? 'authored' : undefined,
            persistedExecutionTarget: source === 'picker' ? { kind: 'machine', target: { serverId: 'server-a', machineId: 'authored' } } : undefined,
            executionTargetRequestKey: source === 'picker' ? 'fresh-picker-handoff' : undefined,
            pathParam: undefined };
        const hook = await renderMachinePathState(props);
        try {
            await hook.rerender({ ...props, managedDefaults: {
                teamDefaults: { team: { placement: { kind: 'machine', target: { serverId: 'server-a', machineId: 'team' } } }, groups: {} },
            } });
            expect(hook.getCurrent().selectedMachineId).toBe('authored');
        } finally { await hook.unmount(); }
    });

    it.each([
        { protection: 'setup_pending', status: { kind: 'applying', phase: 'workspace' } },
        { protection: 'unavailable', status: { kind: 'unavailable', code: 'workspace_not_ready' } },
        { protection: 'member_separated', status: { kind: 'effective', platform: 'linux' } },
        { protection: 'trusted_administrator', status: { kind: 'effective', platform: 'linux', agentUser: 'happier-agent' } },
    ] as const)('settles missing separated directories as a retryable failure ($protection), then resolves the member workspace', async (status) => {
        const home = await network.addHome('https://server-a', 'account-a', { serverIdentityId: 'folder-retry-home' });
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const serverId = resolveServerProfileScopeId(home);
        const machine = makeMachine({ id: 'folder-retry', isShared: true, metadata: { platform: 'linux',
            homeDir: '/custodian/private', agentIsolation: { enabled: true, memberProvisioning: 'linuxUsersV1' } } });
        network.respond('machines.agentIsolation.status', status);
        network.respond('daemon.sessionCreation.directoryPreflight.v1', { ok: true, directory: '/member/workspace',
            directoryKind: 'path', directoryCreationRequired: false, checkout: null });
        const hook = await renderMachinePathState({ serverId, machines: [machine], recentMachinePaths: [], machineIdParam: machine.id, pathParam: undefined });
        try {
            await waitForTestEvent(hook.subscribe, () => hook.getCurrent().ownIsolation,
                value => value.status !== null || value.failed);
            expect(hook.getCurrent().ownIsolation).toMatchObject({ loading: false, failed: true });
            expect(hook.getCurrent().selectedPath).toBe('');
            expect(hook.getCurrent().machineHomeDir).toBe('');
            expect(network.requests.filter(request => request.method === 'machines.agentIsolation.status')).toHaveLength(1);
            network.respond('machines.agentIsolation.status', { protection: 'member_separated',
                status: { kind: 'effective', platform: 'linux' }, directories: { home: '/member/home', workspace: '/member/workspace' } });
            await act(async () => hook.getCurrent().ownIsolation.retry());
            await waitForTestEvent(hook.subscribe, () => hook.getCurrent().selectedPath, value => value === '/member/workspace');
            expect(hook.getCurrent().ownIsolation).toMatchObject({ loading: false, failed: false });
            expect(hook.getCurrent().machineHomeDir).toBe('/member/home');
            expect(network.requests.filter(request => request.method === 'machines.agentIsolation.status')).toHaveLength(2);
        } finally { await hook.unmount(); }
    });

    it('keeps an explicit inaccessible owner folder and blocks Send with the targets typed directory reason', async () => {
        const home = await network.addHome('https://server-a', 'account-a', { serverIdentityId: 'owner-folder-home' });
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const serverId = resolveServerProfileScopeId(home);
        const machine = makeMachine({ id: 'owned-separated', isShared: false, metadata: { platform: 'linux',
            homeDir: '/custodian/private', agentIsolation: { enabled: true, memberProvisioning: 'linuxUsersV1' } } });
        network.respond('machines.agentIsolation.status', { protection: 'member_separated',
            status: { kind: 'effective', platform: 'linux' }, directories: { home: '/member/home', workspace: '/member/workspace' } });
        network.respond('daemon.sessionCreation.directoryPreflight.v1', { ok: false, code: 'invalid_directory' });
        const hook = await renderMachinePathState({ serverId, machines: [machine], recentMachinePaths: [],
            machineIdParam: machine.id, pathParam: '/custodian/private' });
        try {
            await act(async () => {});
            expect(hook.getCurrent()).toHaveProperty('directoryPreflight');
            await waitForTestEvent(hook.subscribe, () => hook.getCurrent().directoryPreflight,
                value => value.code !== null);
            expect(hook.getCurrent().selectedPath).toBe('/custodian/private');
            expect(hook.getCurrent().directoryPreflight).toMatchObject({ ready: false, code: 'invalid_directory' });
            expect(network.requests.filter(request => request.method === 'daemon.sessionCreation.directoryPreflight.v1')).toHaveLength(1);
            network.respond('daemon.sessionCreation.directoryPreflight.v1', { ok: true, directory: '/member/workspace',
                directoryKind: 'path', directoryCreationRequired: false, checkout: null });
            await act(async () => hook.getCurrent().setSelectedPath('/member/workspace'));
            await waitForTestEvent(hook.subscribe, () => hook.getCurrent().directoryPreflight, value => value.ready);
            expect(hook.getCurrent().directoryPreflight).toMatchObject({ ready: true, code: null });
        } finally { await hook.unmount(); }
    });
    it('settles a non-isolated shared Mac folder even when isolation is unsupported', async () => {
        const home = await network.addHome('https://server-a', 'account-a', { serverIdentityId: 'shared-mac-home' });
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const serverId = resolveServerProfileScopeId(home);
        const machine = makeMachine({ id: 'shared-mac', isShared: true,
            metadata: { platform: 'darwin', homeDir: '/Users/lume', agentIsolation: { enabled: false } } });
        network.respond('machines.agentIsolation.status', { protection: 'unavailable',
            status: { kind: 'unavailable', code: 'unsupported_platform' } });
        const hook = await renderMachinePathState({ serverId, machines: [machine], recentMachinePaths: [], machineIdParam: machine.id, pathParam: undefined });
        try {
            await waitForTestEvent(hook.subscribe, () => hook.getCurrent().ownIsolation,
                value => value.status !== null || value.failed);
            await act(async () => {});
            expect(hook.getCurrent().selectedPath).toBe('~');
            expect(hook.getCurrent().machineHomeDir).toBe('/Users/lume');
            expect(network.requests.filter(request => request.method === 'machines.agentIsolation.status')).toHaveLength(1);
            await act(async () => hook.getCurrent().setSelectedPath('/Users/Shared/project'));
            await hook.rerender({ serverId, machines: [machine], recentMachinePaths: [], machineIdParam: machine.id, pathParam: undefined });
            expect(hook.getCurrent().selectedPath).toBe('/Users/Shared/project');
        } finally { await hook.unmount(); }
    });

    it.each([true, false])('defaults every separated requester (shared=%s) to its projected workspace, reads once, and preserves an explicit draft', async (isShared) => {
        const home = await network.addHome('https://server-a', 'account-a', { serverIdentityId: 'member-home' });
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const serverId = resolveServerProfileScopeId(home);
        const machine = makeMachine({ id: 'member-target', isShared, metadata: { platform: 'linux', homeDir: '/custodian/private',
            agentIsolation: { enabled: true, memberProvisioning: 'linuxUsersV1' } } });
        network.respond('machines.agentIsolation.status', { protection: 'member_separated',
            status: { kind: 'effective', platform: 'linux' },
            directories: { home: '/member/home', workspace: '/member/workspace' } });
        const props: HookParams = { serverId, machines: [machine], recentMachinePaths: [{ machineId: machine.id, path: '/custodian/private' }],
            machineIdParam: machine.id, pathParam: undefined };
        const hook = await renderMachinePathState(props);
        try {
            await waitForTestEvent(hook.subscribe, () => hook.getCurrent().ownIsolation,
                value => value.status !== null || value.failed);
            expect(hook.getCurrent().ownIsolation).toMatchObject({ failed: false });
            await act(async () => {});
            expect(hook.getCurrent().selectedPath).toBe('/member/workspace');
            expect(hook.getCurrent().machineHomeDir).toBe('/member/home');
            await hook.rerender({ ...props, recentMachinePaths: [] });
            expect(network.requests.filter(request => request.method === 'machines.agentIsolation.status')).toHaveLength(1);
            await act(async () => hook.getCurrent().setSelectedPath('/custodian/explicit'));
            await hook.rerender(props);
            expect(hook.getCurrent().selectedPath).toBe('/custodian/explicit');
        } finally { await hook.unmount(); }
        const draft = await renderMachinePathState({ ...props, persistedMachineId: machine.id, persistedPath: '/custodian/saved-choice' });
        try {
            await waitForTestEvent(draft.subscribe, () => draft.getCurrent().ownIsolation,
                value => value.status !== null || value.failed);
            expect(draft.getCurrent().ownIsolation).toMatchObject({ failed: false });
            await act(async () => {});
            expect(draft.getCurrent().selectedPath).toBe('/custodian/saved-choice');
        }
        finally { await draft.unmount(); }
    });
    it('keeps live placement local while exact hydration and automatic candidate arrivals remain current', async () => {
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const serverId = resolveServerProfileScopeId(home);
        const previous = storage.getState();
        const selected = makeMachine({ id: 'live-selected', metadata: null });
        const other = makeMachine({ id: 'live-other' });
        publishMachinePathSnapshot({ machines: { [selected.id]: selected, [other.id]: other },
            machineListByServerId: { [serverId]: [selected, other] }, machineListStatusByServerId: { [serverId]: 'idle' } });
        let renders = 0;
        const hook = await renderHook(() => {
            renders += 1;
            const machines = useNewSessionPlacementMachines({ serverId, activeServerId: serverId });
            return useNewSessionMachinePathState({ serverId, machines, recentMachinePaths: [],
                machineIdParam: selected.id, pathParam: null });
        });
        try {
            const mounted = renders;
            for (let index = 0; index < 5; index += 1) {
                const changed = { ...other, metadata: { ...other.metadata!, displayName: `Other ${index}` } };
                await act(async () => publishMachinePathSnapshot({ machines: { [selected.id]: selected, [other.id]: changed },
                    machineListByServerId: { [serverId]: [selected, changed], foreign: [makeMachine({ id: `foreign-${index}` })] } }));
            }
            expect(renders - mounted).toBe(0);
            expect(hook.getCurrent().selectedPath).toBe('');
            const hydrated = makeMachine({ id: selected.id, metadata: { homeDir: '/hydrated' } });
            await act(async () => publishMachinePathSnapshot({ machines: { [selected.id]: hydrated }, machineListByServerId: { [serverId]: [hydrated] } }));
            expect(hook.getCurrent().selectedPath).toBe('~');
            expect(hook.getCurrent().selectedMachine).toBe(hydrated);
            const plainName = hook.getCurrent().selectedMachineSentenceName;
            const duplicate = { ...hydrated, id: 'duplicate' };
            await act(async () => publishMachinePathSnapshot({ machines: { [selected.id]: hydrated, duplicate },
                machineListByServerId: { [serverId]: [hydrated, duplicate] } }));
            const disambiguated = getMachineSentenceName(hydrated, getMachineDisplayName(hydrated, [hydrated, duplicate]));
            expect(disambiguated).not.toBe(plainName);
            expect(hook.getCurrent().selectedMachineSentenceName).toBe(disambiguated);
            await act(async () => hook.getCurrent().setSelectedPath('/authored'));
            await act(async () => publishMachinePathSnapshot({ machines: {}, machineListByServerId: { [serverId]: [] } }));
            expect(hook.getCurrent().selectedMachineId).toBe(selected.id);
            expect(hook.getCurrent().selectedPath).toBe('/authored');
        } finally {
            await hook.unmount();
            publishMachinePathSnapshot({ machines: previous.machines, machineListByServerId: previous.machineListByServerId,
                machineListStatusByServerId: previous.machineListStatusByServerId });
        }
        publishMachinePathSnapshot({ machines: {}, machineListByServerId: { [serverId]: [] }, machineListStatusByServerId: { [serverId]: 'idle' } });
        const automatic = await renderHook(() => {
            const machines = useNewSessionPlacementMachines({ serverId, activeServerId: serverId });
            return useNewSessionMachinePathState({ serverId, machines, recentMachinePaths: [], machineIdParam: null, pathParam: null });
        });
        try {
            expect(automatic.getCurrent().selectedMachineId).toBeNull();
            const arrived = makeMachine({ id: 'arrived', active: true, activeAt: Date.now(), metadata: { homeDir: '/arrived' } });
            await act(async () => publishMachinePathSnapshot({ machines: { arrived }, machineListByServerId: { [serverId]: [arrived] } }));
            expect(automatic.getCurrent().selectedMachineId).toBe('arrived');
            expect(automatic.getCurrent().selectedPath).toBe('~');
        } finally {
            await automatic.unmount();
            publishMachinePathSnapshot({ machines: previous.machines, machineListByServerId: previous.machineListByServerId,
                machineListStatusByServerId: previous.machineListStatusByServerId });
        }
    });

    it('resolves the first history arrival and reads later paths at intent without changing an authored folder', async () => {
        const previous = storage.getState();
        const machines = toMachines({ id: 'history-machine', metadata: null });
        publishMachinePathSnapshot({ sessions: {}, machines: { 'history-machine': machines[0]! }, isDataReady: true });
        let renders = 0;
        const hook = await renderHook(() => {
            renders += 1;
            const sessions = useNewSessionPlacementSessions();
            return useNewSessionMachinePathState({ serverId: 'server-a', machines, recentMachinePaths: [],
                sessions, machineIdParam: 'history-machine', pathParam: null });
        });
        try {
            expect(hook.getCurrent().selectedPath).toBe('');
            const first = createSessionFixture({ id: 'history-session', metadata: {
                machineId: 'history-machine', host: 'history', path: '/arrived', homeDir: '/home/history',
            } });
            await act(async () => publishMachinePathSnapshot({ sessions: { 'history-session': first } }));
            expect(hook.getCurrent().selectedPath).toBe('/arrived');
            await act(async () => hook.getCurrent().setSelectedPath('/authored'));
            const authoredRenders = renders;
            await act(async () => publishMachinePathSnapshot({ sessions: {
                'history-session': { ...first, metadata: { ...first.metadata!, path: '/moved' } },
            } }));
            expect(renders).toBe(authoredRenders);
            expect(hook.getCurrent().selectedPath).toBe('/authored');
            expect(hook.getCurrent().getBestPathForMachine('history-machine')).toBe('/moved');
        } finally {
            await hook.unmount();
            publishMachinePathSnapshot({ sessions: previous.sessions, machines: previous.machines, isDataReady: previous.isDataReady });
        }
    });

    it('observes automatic placement changes rather than unrelated fleet reachability revisions', async () => {
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const serverId = resolveServerProfileScopeId(home);
        let renders = 0;
        const machines = toMachines(
            { id: 'automatic-a', active: true, activeAt: Date.now(), metadata: { homeDir: '/home/a' } },
            { id: 'automatic-b', active: true, activeAt: Date.now(), metadata: { homeDir: '/home/b' } },
        );
        const hook = await renderHook(() => {
            renders += 1;
            return useNewSessionMachinePathState({ serverId, machines, recentMachinePaths: [],
                machineIdParam: null, pathParam: null });
        });
        expect(hook.getCurrent().selectedMachineId).toBe('automatic-a');
        const mountedRenders = renders;
        for (let index = 0; index < 5; index += 1) {
            await act(async () => recordMachineRequestSucceeded({
                serverId: 'https://server-b', accountId: 'account-b', machineId: `automatic-unrelated-${index}`,
            }));
        }
        expect(renders - mountedRenders).toBe(0);
        await act(async () => recordMachineRequestFailed({
            serverId, accountId: home.accountId, machineId: 'automatic-a',
        }));
        expect(getSelection(hook.getCurrent())).toEqual({ selectedMachineId: 'automatic-b', selectedPath: '~' });
        await hook.unmount();
    });

    it('keeps an exact authored target quiet for unrelated machine reachability publications', async () => {
        let renders = 0;
        const machines = toMachines({ id: 'machine-a', metadata: { homeDir: '/home/alice' } });
        const hook = await renderHook(() => {
            renders += 1;
            return useNewSessionMachinePathState({
                serverId: 'server-a', machines, recentMachinePaths: [],
                machineIdParam: 'machine-a', pathParam: '/authored',
            });
        });
        const mountedRenders = renders;
        for (let index = 0; index < 5; index += 1) {
            await act(async () => recordMachineRequestSucceeded({
                serverId: 'https://server-b', accountId: 'account-b', machineId: `unrelated-${index}`,
            }));
        }
        expect(renders - mountedRenders).toBe(0);
        expect(getSelection(hook.getCurrent())).toEqual({ selectedMachineId: 'machine-a', selectedPath: '/authored' });
        await hook.unmount();
    });

    it('keeps the committed folder for submission when an uncommitted picker edit is blank', async () => {
        const hook = await renderMachinePathState({
            machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/home/alice' } }),
            recentMachinePaths: [], machineIdParam: 'machine-a', pathParam: '/',
        });
        await act(async () => hook.getCurrent().setDraftSelectedPath('  '));
        expect(hook.getCurrent().directoryIntent).toEqual({ kind: 'path', path: '/' });
        expect(hook.getCurrent().getRequestedPath()).toBe('/');
        await act(async () => hook.getCurrent().setDraftSelectedPath('/authored/repo'));
        expect(hook.getCurrent().getRequestedPath()).toBe('/authored/repo');
        await hook.unmount();
    });

    it('defaults Bot drafts to the selected machine home while ordinary drafts keep their recent folder', async () => {
        const initial = { machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/home/alice' } },
            { id: 'machine-b', metadata: { homeDir: 'C:\\Users\\bob\\' } }),
            recentMachinePaths: [{ machineId: 'machine-a', path: '/home/alice/repo' },
                { machineId: 'machine-b', path: 'C:\\Users\\bob\\repo' }],
            machineIdParam: 'machine-a', pathParam: null };
        const ordinary = await renderMachinePathState(initial);
        expect(ordinary.getCurrent().selectedPath).toBe('/home/alice/repo');
        await ordinary.unmount();
        const bot = await renderMachinePathState({ ...initial, isBot: true });
        expect(bot.getCurrent().directoryIntent).toEqual({ kind: 'path', path: '~' });
        await act(async () => bot.getCurrent().setSelectedMachineId('machine-b'));
        expect(bot.getCurrent().selectedPath).toBe('~');
        await act(async () => bot.getCurrent().setSelectedPath('C:\\work\\chosen'));
        await bot.rerender({ ...initial, isBot: true });
        expect(bot.getCurrent().getRequestedPath()).toBe('C:\\work\\chosen');
        await bot.unmount();
    });

    it('resolves a Bot default after machine hydration and keeps explicit draft folders', async () => {
        const initial = { machines: toMachines({ id: 'machine-a', metadata: null }),
            recentMachinePaths: [{ machineId: 'machine-a', path: '/home/alice/repo' }],
            machineIdParam: 'machine-a', pathParam: null, isBot: true };
        const bot = await renderMachinePathState(initial);
        expect(bot.getCurrent().selectedPath).toBe('');
        await bot.rerender({ ...initial, machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/home/alice' } }) });
        expect(bot.getCurrent().getRequestedPath()).toBe('~');
        await bot.unmount();
        const restored = await renderMachinePathState({ ...initial, persistedMachineId: 'machine-a', persistedPath: '/chosen' });
        expect(restored.getCurrent().selectedPath).toBe('/chosen');
        await restored.unmount();
    });

    it('adopts the enrolled dedicated Bot machine home without replacing an explicitly chosen folder', async () => {
        const initial = { machines: toMachines({ id: 'host', metadata: { homeDir: '/home/host' } }),
            recentMachinePaths: [], machineIdParam: null, pathParam: null, isBot: true };
        const bot = await renderMachinePathState(initial);
        // Ordinary auto-persistence echoes the default; it is not a folder choice.
        await bot.rerender({ ...initial, persistedPath: '/home/host' });
        await act(async () => bot.getCurrent().adoptManagedMachineTarget('enrolled'));
        await bot.rerender({ ...initial, machines: toMachines({ id: 'host', metadata: { homeDir: '/home/host' } },
            { id: 'enrolled', metadata: { homeDir: '/home/guest' } }) });
        expect(bot.getCurrent().directoryIntent).toEqual({ kind: 'path', path: '~' });
        await act(async () => bot.getCurrent().setSelectedPath('/explicit'));
        await act(async () => bot.getCurrent().adoptManagedMachineTarget('second'));
        await bot.rerender({ ...initial, machines: toMachines({ id: 'second', metadata: { homeDir: '/home/second' } }) });
        expect(bot.getCurrent().getRequestedPath()).toBe('/explicit');
        await bot.unmount();
    });

    it('reopens an unallocated dedicated Bot without mistaking its persisted home default for an authored folder', async () => {
        const draft = createManagedMachineSelectionDraft({
            selection: { kind: 'preset', homeId: 'server-a', id: 'guest', revision: 1 },
            receipt: { launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
                controller: { machineId: 'host', installationId: 'installation' }, optionStatus: 'current', prerequisites: [],
                billing: { location: 'local', stoppedBilling: 'not-billed' }, retentionCapabilities: { supportedIntents: ['delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
        });
        const initial = { machines: toMachines({ id: 'host', metadata: { homeDir: '/home/host' } },
            { id: 'guest', metadata: { homeDir: '/home/guest' } }), recentMachinePaths: [],
            machineIdParam: null, pathParam: null, isBot: true, persistedExecutionTarget: null,
            persistedManagedMachineSelection: draft, persistedPath: '/home/host' };
        const bot = await renderMachinePathState(initial);
        await act(async () => bot.getCurrent().adoptManagedMachineTarget('guest'));
        expect(bot.getCurrent().getRequestedPath()).toBe('~');
        await bot.unmount();
        const explicit = await renderMachinePathState({ ...initial, persistedPath: '/chosen' });
        await act(async () => explicit.getCurrent().adoptManagedMachineTarget('guest'));
        expect(explicit.getCurrent().getRequestedPath()).toBe('/chosen');
        await explicit.unmount();
    });

    it('retains a deferred preset and its Keep choice before private receipt admission', async () => {
        // The draft keeps sealed content opaque until the private receipt is admitted; any stored encrypted blob stands in.
        const sealed = { content: { t: 'encrypted' as const, c: encodeBase64(new Uint8Array(48).fill(72)) } };
        const draft = createManagedMachineSelectionDraft({ deferredAuthorPreset: true,
            selection: { kind: 'preset', homeId: 'server-a', id: 'guest', revision: 1 },
            presetOrigin: { id: 'guest', homeId: 'server-a', revision: 1, name: 'Guest',
                controller: { machineId: 'host', installationId: 'installation' } },
            presetContentOverride: { content: sealed.content },
        });
        const hook = await renderMachinePathState({ machines: [], recentMachinePaths: [], machineIdParam: null,
            pathParam: null, requestedManagedMachineSelection: draft });
        try {
            expect(hook.getCurrent().managedMachineSelection).toEqual(draft);
        } finally { await hook.unmount(); }
    });

    // The archive choice is reviewed with the machine's settings (Keep it, owner ruling 2026-12-05); the draft keeps it.
    it('retains the reviewed archive choice for an admitted shared controller and an offline owned controller', async () => {
        const draft = createManagedMachineSelectionDraft({
            selection: { kind: 'preset', homeId: 'srv-home-a', id: 'preset-a', revision: 3 },
            receipt: { launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
                controller: { machineId: 'host', installationId: 'installation' }, optionStatus: 'current', prerequisites: [],
                billing: { location: 'local', stoppedBilling: 'not-billed' }, retentionCapabilities: { supportedIntents: ['stop', 'delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
            archiveEffect: 'stop',
        });
        const shared = createMachineFixture({ id: 'host', installationId: 'installation', isShared: true, access: {
            custodian: { accountId: 'alice', displayName: 'Alice' }, role: 'manage', resourceMode: 'plain', accessState: 'ready',
        } });
        const hook = await renderMachinePathState({ machines: [shared], recentMachinePaths: [], machineIdParam: null,
            pathParam: null, requestedManagedMachineSelection: draft });
        expect(hook.getCurrent().managedMachineSelection?.archiveEffect).toBe('stop');
        await hook.unmount();
        const owned = await renderMachinePathState({ machines: [createMachineFixture({ id: 'host', installationId: 'installation', active: false, activeAt: 0 })],
            recentMachinePaths: [], machineIdParam: null, pathParam: null, requestedManagedMachineSelection: draft });
        expect(owned.getCurrent().managedMachineSelection?.archiveEffect).toBe('stop');
        await owned.unmount();
    });

    it('consumes a fresh reviewed managed picker request once without restoring a previous paid target or replacing the authored path', async () => {
        const draft = createManagedMachineSelectionDraft({
            selection: { kind: 'preset', homeId: 'srv-home-a', id: 'new-recipe', revision: 3 },
            receipt: { launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
                controller: { machineId: 'host', installationId: 'installation' }, optionStatus: 'current', prerequisites: [],
                billing: { location: 'local', stoppedBilling: 'not-billed' }, retentionCapabilities: { supportedIntents: ['delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
        });
        const initial = { machines: toMachines({ id: 'host' }, { id: 'previous-paid' }), recentMachinePaths: [], machineIdParam: null, pathParam: null };
        const hook = await renderMachinePathState(initial);
        await act(async () => hook.getCurrent().setSelectedMachineId('previous-paid'));
        await act(async () => hook.getCurrent().setSelectedPath('/authored'));
        expect(hook.getCurrent().selectedPath).toBe('/authored');
        await hook.rerender({ ...initial, requestedManagedMachineSelection: draft, executionTargetRequestKey: 'managed-picker-use', persistedExecutionTarget: null });
        expect(hook.getCurrent()).toMatchObject({ managedMachineSelection: draft, executionTarget: null, selectedMachineId: null, selectedPath: '/authored' });
        await act(async () => hook.getCurrent().setSelectedMachineId('previous-paid'));
        await hook.rerender({ ...initial, requestedManagedMachineSelection: draft, executionTargetRequestKey: 'managed-picker-use', persistedExecutionTarget: null });
        expect(hook.getCurrent().managedMachineSelection).toBeNull();
        await hook.unmount();
        const reopened = await renderMachinePathState({ ...initial, requestedManagedMachineSelection: draft,
            executionTargetRequestKey: 'reopened-managed-use', persistedExecutionTarget: null, persistedPath: '/authored' });
        expect(reopened.getCurrent()).toMatchObject({ managedMachineSelection: draft, selectedMachineId: null, selectedPath: '/authored' });
        await reopened.unmount();
    });

    it('keeps a reviewed managed recipe unallocated, preserves authored input on enrollment, and clears it on a replacement target', async () => {
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const draft = createManagedMachineSelectionDraft({
            selection: { kind: 'preset', homeId: 'srv-home-a', id: 'preset-a', revision: 3 },
            receipt: {
                launch: { provider: { pluginId: 'happier.machine.lima', localId: 'lima' }, schemaVersion: 1,
                    name: 'Guest', choices: { cores: 2 } },
                controller: { machineId: 'host', installationId: 'installation' }, optionStatus: 'current',
                prerequisites: [], billing: { location: 'local', stoppedBilling: 'not-billed' },
                retentionCapabilities: { supportedIntents: ['start', 'stop', 'delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
                preset: { id: 'preset-a', revision: 3, name: 'Guest' },
            },
        });
        const hook = await renderMachinePathState({ serverId: resolveServerProfileScopeId(home),
            machines: toMachines({ id: 'host', installationId: 'installation', activeAt: Date.now() }),
            recentMachinePaths: [], machineIdParam: null, pathParam: null });
        await act(async () => {
            hook.getCurrent().setSelectedPath('/authored');
            hook.getCurrent().setManagedMachineTarget(draft);
        });
        expect(hook.getCurrent().managedMachineSelection).toEqual(draft);
        expect(hook.getCurrent().executionTarget).toBeNull();
        expect(hook.getCurrent().selectedMachineId).toBeNull();
        expect(hook.getCurrent().agentCatalogMachineId).toBe('host');
        expect(hook.getCurrent().selectedPath).toBe('/authored');
        await act(async () => hook.getCurrent().adoptManagedMachineTarget('enrolled'));
        expect(hook.getCurrent().selectedMachineId).toBe('enrolled');
        expect(hook.getCurrent().managedMachineSelection).toEqual(draft);
        expect(hook.getCurrent().selectedPath).toBe('/authored');
        await act(async () => hook.getCurrent().cancelManagedMachineTarget());
        // Letting go of the computer keeps the chosen recipe, so the next Send brings the same folder.
        expect(hook.getCurrent().managedMachineSelection).toEqual(draft);
        expect(hook.getCurrent().selectedMachineId).toBeNull();
        expect(hook.getCurrent().selectedPath).toBe('/authored');
        await act(async () => hook.getCurrent().setManagedMachineTarget(draft));
        await act(async () => hook.getCurrent().setTemporaryComputerTarget({
            serverId: 'server-a', artifactTarget: 'linux-x64', workspace: { kind: 'choose_on_endpoint' },
        }));
        expect(hook.getCurrent().managedMachineSelection).toBeNull();
        await act(async () => hook.getCurrent().setManagedMachineTarget(draft));
        await hook.rerender({ machines: toMachines({ id: 'host' }), recentMachinePaths: [],
            machineIdParam: null, pathParam: null, serverId: 'server-b' });
        expect(hook.getCurrent().managedMachineSelection).toBeNull();
        // A deliberate cross-Home Use carries the local profile separately from stable Home identity.
        await act(async () => hook.getCurrent().setManagedMachineTarget(draft, 'server-c'));
        await hook.rerender({ machines: toMachines({ id: 'host' }), recentMachinePaths: [],
            machineIdParam: null, pathParam: null, serverId: 'server-c' });
        expect(hook.getCurrent().managedMachineSelection).toEqual(draft);
        await hook.unmount();
    });

    it('commits a Temporary computer target without pairing it with a machine', async () => {
        const hook = await renderHook(() => useNewSessionMachinePathState({
            serverId: 'server-a',
            machines: [makeMachine({ id: 'machine-a' })],
            recentMachinePaths: [],
            machineIdParam: null,
            pathParam: null,
        }));

        await act(async () => {
            hook.getCurrent().setTemporaryComputerTarget({
                serverId: 'server-a',
                artifactTarget: 'linux-x64',
                workspace: { kind: 'choose_on_endpoint' },
            });
        });

        expect(hook.getCurrent().executionTarget).toEqual({
            kind: 'temporary_computer',
            serverId: 'server-a',
            artifactTarget: 'linux-x64',
            workspace: { kind: 'choose_on_endpoint' },
        });
        expect(hook.getCurrent().selectedMachineId).toBeNull();
        await hook.unmount();
    });

    it('applies a fresh rich picker target after an earlier explicit Machine selection', async () => {
        const initial = {
            machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/a' } }),
            recentMachinePaths: [],
            machineIdParam: 'machine-a',
            pathParam: '/a/repo',
            executionTargetRequestKey: 'seed-before-picker',
            persistedExecutionTarget: {
                kind: 'machine' as const,
                target: { serverId: 'server-a', machineId: 'machine-a' },
            },
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);
        await act(async () => hook.getCurrent().setSelectedMachineId('machine-a'));

        const temporaryTarget = {
            kind: 'temporary_computer' as const,
            serverId: 'server-a',
            artifactTarget: 'linux-x64' as const,
            workspace: { kind: 'choose_on_endpoint' as const },
        };
        await hook.rerender({
            ...initial,
            machineIdParam: null,
            pathParam: null,
            executionTargetRequestKey: 'picker-return',
            persistedExecutionTarget: temporaryTarget,
        });

        expect(hook.getCurrent()).toMatchObject({
            executionTarget: temporaryTarget,
            selectedMachineId: null,
            selectedPath: '',
        });
        await hook.unmount();
    });

    it('clears a prior Pool origin when the user explicitly selects the same Machine', async () => {
        const poolId = '3a948f0c-bc30-491c-b764-37f0e6744d1f';
        const initial = {
            machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/a' } }),
            recentMachinePaths: [],
            machineIdParam: 'machine-a',
            pathParam: null,
            routeSelectionOrigin: { kind: 'machine_pool' as const, poolId },
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);
        expect(hook.getCurrent().executionTarget).toMatchObject({
            kind: 'machine',
            selectionOrigin: { kind: 'machine_pool', poolId },
        });

        await act(async () => hook.getCurrent().setSelectedMachineId('machine-a'));
        await hook.rerender({ ...initial, routeSelectionOrigin: undefined });

        expect(hook.getCurrent().executionTarget).toEqual({
            kind: 'machine',
            target: { serverId: 'server-a', machineId: 'machine-a' },
        });
        await hook.unmount();
    });

    it('applies a newly resolved Pool origin when the exact Machine is unchanged', async () => {
        const poolId = '3a948f0c-bc30-491c-b764-37f0e6744d1f';
        const initial = {
            machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/a' } }),
            recentMachinePaths: [],
            machineIdParam: 'machine-a',
            pathParam: null,
            routeSelectionOrigin: undefined,
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);
        expect(hook.getCurrent().executionTarget).toEqual({
            kind: 'machine',
            target: { serverId: 'server-a', machineId: 'machine-a' },
        });

        await hook.rerender({
            ...initial,
            routeSelectionOrigin: { kind: 'machine_pool' as const, poolId },
        });

        expect(hook.getCurrent().executionTarget).toMatchObject({
            kind: 'machine',
            target: { serverId: 'server-a', machineId: 'machine-a' },
            selectionOrigin: { kind: 'machine_pool', poolId },
        });
        await hook.unmount();
    });

    it('keeps the authored working directory through a redundant or provenance-only reselection', async () => {
        const poolId = '3a948f0c-bc30-491c-b764-37f0e6744d1f';
        const initial = {
            machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/home/a' } }),
            recentMachinePaths: [],
            machineIdParam: 'machine-a',
            pathParam: null,
            routeSelectionOrigin: undefined,
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);

        await act(async () => hook.getCurrent().setSelectedPath('/home/a/uncommitted-project'));
        expect(hook.getCurrent().selectedPath).toBe('/home/a/uncommitted-project');

        // Re-selecting the Machine already authored is not a target change.
        await act(async () => hook.getCurrent().setSelectedMachineTarget({
            machineId: 'machine-a',
            selectionOrigin: null,
        }));
        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-a',
            selectedPath: '/home/a/uncommitted-project',
        });

        // Resolving the same Machine through a Pool only adds provenance.
        await act(async () => hook.getCurrent().setSelectedMachineTarget({
            machineId: 'machine-a',
            selectionOrigin: { kind: 'machine_pool', poolId },
        }));
        expect(hook.getCurrent().executionTarget).toMatchObject({
            kind: 'machine',
            selectionOrigin: { kind: 'machine_pool', poolId },
        });
        expect(hook.getCurrent().selectedPath).toBe('/home/a/uncommitted-project');

        // Returning through the route with that Pool origin is the same answer.
        await hook.rerender({
            ...initial,
            routeSelectionOrigin: { kind: 'machine_pool' as const, poolId },
        });
        expect(hook.getCurrent().selectedPath).toBe('/home/a/uncommitted-project');

        // Control: a genuinely different Machine still reconciles the folder.
        await act(async () => hook.getCurrent().setSelectedMachineTarget({
            machineId: 'machine-b',
            selectionOrigin: null,
        }));
        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-b',
            selectedPath: '',
        });
        await hook.unmount();
    });

    it('keeps the authored working directory when a Pool resolves the same Machine before its row hydrates', async () => {
        const poolId = '3a948f0c-bc30-491c-b764-37f0e6744d1f';
        const initial = {
            // The exact target is committed, but its local Machine row is absent/partial.
            machines: toMachines({ id: 'machine-other', metadata: { homeDir: '/home/other' } }),
            recentMachinePaths: [],
            machineIdParam: 'machine-a',
            pathParam: null,
            routeSelectionOrigin: undefined,
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);
        expect(hook.getCurrent().selectedMachineId).toBe('machine-a');

        await act(async () => hook.getCurrent().setSelectedPath('/work/authored-project'));

        // The route picker resolves a Pool to the same Home+Machine: provenance only.
        await hook.rerender({
            ...initial,
            routeSelectionOrigin: { kind: 'machine_pool' as const, poolId },
        });
        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-a',
            selectedPath: '/work/authored-project',
        });
        expect(hook.getCurrent().executionTarget).toMatchObject({
            kind: 'machine',
            target: { serverId: 'server-a', machineId: 'machine-a' },
            selectionOrigin: { kind: 'machine_pool', poolId },
        });

        // Control: a different unhydrated Machine from the route is a real target change.
        await hook.rerender({
            ...initial,
            machineIdParam: 'machine-b',
            routeSelectionOrigin: { kind: 'machine_pool' as const, poolId },
        });
        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-b',
            selectedPath: '',
        });
        await hook.unmount();
    });

    it('can attach a resolved Pool origin without waiting for route parameter hydration', async () => {
        const poolId = '3a948f0c-bc30-491c-b764-37f0e6744d1f';
        const hook = await renderMachinePathState({
            machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/a' } }),
            recentMachinePaths: [],
            machineIdParam: null,
            pathParam: null,
        });

        await act(async () => hook.getCurrent().setSelectedMachineTarget({
            machineId: 'machine-a',
            selectionOrigin: { kind: 'machine_pool', poolId },
        }));

        expect(hook.getCurrent().executionTarget).toMatchObject({
            kind: 'machine',
            target: { serverId: 'server-a', machineId: 'machine-a' },
            selectionOrigin: { kind: 'machine_pool', poolId },
        });
        await hook.unmount();
    });

    it('commits an explicit Machine and its Machine-scoped path through one target transition', async () => {
        const hook = await renderMachinePathState({
            machines: toMachines(
                { id: 'machine-a', metadata: { homeDir: '/a' } },
                { id: 'machine-b', metadata: { homeDir: '/b' } },
            ),
            recentMachinePaths: [],
            machineIdParam: 'machine-a',
            pathParam: '/a/repo',
        });

        await act(async () => hook.getCurrent().setSelectedMachineTarget({
            machineId: 'machine-b',
            path: '/b/repo',
        }));

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-b',
            selectedPath: '/b/repo',
        });
        await hook.unmount();
    });

    it('retains a Temporary computer target and its independent directory until an explicit Machine replacement', async () => {
        const executionTarget = {
            kind: 'temporary_computer',
            serverId: 'server-a',
            artifactTarget: 'darwin-arm64',
            workspace: { kind: 'choose_on_endpoint' },
        } as const;
        const initial = {
            serverId: 'server-a',
            machines: toMachines({ id: 'available', metadata: { homeDir: '/available' } }),
            recentMachinePaths: [],
            machineIdParam: null,
            pathParam: null,
            persistedExecutionTarget: executionTarget,
            persistedPath: '/retained-machine-directory',
        };
        const hook = await renderMachinePathState(initial);
        expect(hook.getCurrent()).toMatchObject({
            executionTarget,
            selectedMachineId: null,
            selectedPath: '/retained-machine-directory',
        });
        await hook.rerender({ ...initial, machines: [] });
        await hook.rerender(initial);
        expect(hook.getCurrent()).toMatchObject({ executionTarget, selectedMachineId: null });

        await act(async () => hook.getCurrent().setSelectedMachineId('available'));
        await hook.rerender(initial);
        expect(hook.getCurrent()).toMatchObject({
            executionTarget: { kind: 'machine', target: { serverId: 'server-a', machineId: 'available' } },
            selectedMachineId: 'available',
        });
    });

    it('accepts a fresh exact route replacement before its Machine snapshot arrives', async () => {
        const initial = {
            machines: toMachines({ id: 'original', metadata: { homeDir: '/original' } }),
            recentMachinePaths: [],
            machineIdParam: 'original',
            pathParam: '/original/repo',
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);
        await act(async () => hook.getCurrent().setSelectedMachineId('original'));
        await hook.rerender({ ...initial, machineIdParam: 'replacement', pathParam: '/replacement/repo' });
        expect(getSelection(hook.getCurrent())).toEqual({ selectedMachineId: 'replacement', selectedPath: '/replacement/repo' });
        await hook.unmount();
    });

    it('does not transfer an edited implicit Machine path to an exact picker target that has not hydrated', async () => {
        const initial = {
            machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/a' } }),
            recentMachinePaths: [],
            machineIdParam: null,
            pathParam: null,
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);
        await act(async () => hook.getCurrent().setSelectedPath('/a/authored-repo'));

        await hook.rerender({ ...initial, machineIdParam: 'machine-b' });
        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-b',
            selectedPath: '',
        });

        await hook.rerender({
            ...initial,
            machines: toMachines(
                { id: 'machine-a', metadata: { homeDir: '/a' } },
                { id: 'machine-b', metadata: { homeDir: '/b' } },
            ),
            machineIdParam: 'machine-b',
        });
        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-b',
            selectedPath: '~',
        });
        await hook.unmount();
    });

    it('does not restore an absent route target after the user replaces it and it reconnects', async () => {
        const initial = {
            machines: toMachines({ id: 'replacement', metadata: { homeDir: '/replacement' } }),
            recentMachinePaths: [],
            machineIdParam: 'original',
            pathParam: '/original/repo',
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);
        await act(async () => {
            hook.getCurrent().setSelectedMachineId('replacement');
            hook.getCurrent().setSelectedPath('/replacement/repo');
        });
        await hook.rerender({
            ...initial,
            machines: toMachines(
                { id: 'original', metadata: { homeDir: '/original' } },
                { id: 'replacement', metadata: { homeDir: '/replacement' } },
            ),
        });
        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'replacement',
            selectedPath: '/replacement/repo',
        });
        await hook.unmount();
    });

    it('pins the implicit target once its directory is edited, including uncommitted typing', async () => {
        const initial = {
            machines: toMachines({ id: 'original', metadata: { homeDir: '/original' } }),
            recentMachinePaths: [],
            machineIdParam: null,
            pathParam: null,
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);
        await act(async () => hook.getCurrent().setDraftSelectedPath('/original/typing'));
        await hook.rerender({
            ...initial,
            machines: toMachines({ id: 'replacement', metadata: { homeDir: '/replacement' } }),
        });
        expect(hook.getCurrent().selectedMachineId).toBe('original');
        expect(hook.getCurrent().getRequestedPath()).toBe('/original/typing');
        await hook.unmount();
    });

    it('applies a deliberate route Home change even when both Homes use the same Machine id', async () => {
        const initial = {
            machines: toMachines({ id: 'shared-id', metadata: { homeDir: '/home-a' } }),
            recentMachinePaths: [],
            machineIdParam: 'shared-id',
            pathParam: null,
            cacheScopeKey: 'home-a',
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);
        await hook.rerender({
            ...initial,
            machines: toMachines({ id: 'shared-id', metadata: { homeDir: '/home-b' } }),
            cacheScopeKey: 'home-b',
        });
        expect(getSelection(hook.getCurrent())).toEqual({ selectedMachineId: 'shared-id', selectedPath: '~' });
        await hook.unmount();
    });

    it('does not restore the prior Home path from a draft echo after an exact Home change', async () => {
        const initial = {
            machines: toMachines({ id: 'shared-id', metadata: { homeDir: '/home-a' } }),
            recentMachinePaths: [],
            machineIdParam: 'shared-id',
            pathParam: null,
            cacheScopeKey: 'home-a',
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);
        const changed = {
            ...initial,
            machines: toMachines({ id: 'shared-id', metadata: { homeDir: '/home-b' } }),
            cacheScopeKey: 'home-b',
        };
        await hook.rerender(changed);
        expect(hook.getCurrent().selectedPath).toBe('~');
        await hook.rerender({ ...changed, persistedMachineId: 'shared-id', persistedPath: '/home-a' });
        expect(hook.getCurrent().selectedPath).toBe('~');
        await hook.unmount();
    });

    it('seeds the selected path from previous sessions when no stored recent path exists', async () => {
        const initialProps = {
            machines: toMachines({ id: 'machine-1', metadata: { homeDir: '/Users/test' } }),
            recentMachinePaths: [],
            machineIdParam: null,
            pathParam: null,
            sessions: [
                createSession({
                    id: 'session-1',
                    machineId: 'machine-1',
                    path: '/Users/test/Development/atlas',
                    updatedAt: 25,
                }),
            ],
        };

        const hook = await renderMachinePathState(initialProps);

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-1',
            selectedPath: '/Users/test/Development/atlas',
        });

        await hook.unmount();
    });

    it('applies the route path param immediately even before the route machine snapshot hydrates', async () => {
        const now = Date.now();

        const initialMachines = toMachines(
            { id: 'machine-other', metadata: { homeDir: '/other' }, activeAt: now - 10_000 },
        );
        const hydratedMachines = toMachines(
            { id: 'machine-other', metadata: { homeDir: '/other' }, activeAt: now - 10_000 },
            { id: 'machine-target', metadata: { homeDir: '/target' }, activeAt: now - 10_000 },
        );

        const hook = await renderMachinePathState({
            machines: initialMachines,
            recentMachinePaths: [],
            machineIdParam: 'machine-target',
            pathParam: '/repo/desired',
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-target',
            selectedPath: '/repo/desired',
        });

        await hook.rerender({
            machines: hydratedMachines,
            recentMachinePaths: [],
            machineIdParam: 'machine-target',
            pathParam: '/repo/desired',
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-target',
            selectedPath: '/repo/desired',
        });

        await hook.unmount();
    });

    it('applies a route machineId once it becomes available after machines hydrate', async () => {
        const now = Date.now();
        const initialMachines = toMachines(
            { id: 'machine-other', metadata: { homeDir: '/other' }, activeAt: now - 10_000 },
        );
        const hydratedMachines = toMachines(
            { id: 'machine-other', metadata: { homeDir: '/other' }, activeAt: now - 10_000 },
            { id: 'machine-target', metadata: { homeDir: '/target' }, activeAt: now - 10_000 },
        );

        const hook = await renderMachinePathState({
            machines: initialMachines,
            recentMachinePaths: [],
            machineIdParam: 'machine-target',
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-target',
            selectedPath: '',
        });

        await hook.rerender({
            machines: hydratedMachines,
            recentMachinePaths: [],
            machineIdParam: 'machine-target',
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-target',
            selectedPath: '~',
        });

        await hook.unmount();
    });

    it('never pairs an exact seeded directory with a persisted machine from another target', async () => {
        const hook = await renderMachinePathState({
            machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/a' } }),
            recentMachinePaths: [],
            machineIdParam: 'machine-b',
            pathParam: '/b/repo',
            persistedMachineId: 'machine-a',
            persistedPath: '/a/repo',
        } as HookParams & { persistedMachineId: string; persistedPath: string });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-b',
            selectedPath: '/b/repo',
        });

        await hook.unmount();
    });

    it('retains an offline persisted machine and its authored directory', async () => {
        const now = Date.now();
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');

        const hook = await renderMachinePathState({
            serverId: resolveServerProfileScopeId(home),
            machines: toMachines(
                { id: 'machine-online', metadata: { homeDir: '/online' }, active: true, activeAt: now - 10_000 },
                { id: 'machine-offline', metadata: { homeDir: '/offline' }, active: false, activeAt: now - 10 * 60_000 },
            ),
            recentMachinePaths: [],
            machineIdParam: null,
            pathParam: null,
            persistedMachineId: 'machine-offline',
            persistedPath: '/repo/stale',
        } as HookParams & {
            persistedMachineId: string;
            persistedPath: string;
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-offline',
            selectedPath: '/repo/stale',
        });

        await hook.unmount();
    });

    it('does not let initial machine preselection race persisted preference during hydration', async () => {
        const initial = {
            machines: [],
            recentMachinePaths: [],
            machineIdParam: null,
            pathParam: null,
            persistedMachineId: 'machine-preferred',
            persistedPath: '/repo/preferred',
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);

        await hook.rerender({
            ...initial,
            machines: toMachines(
                { id: 'machine-default', metadata: { homeDir: '/default' }, activeAt: Date.now() - 10_000 },
                { id: 'machine-preferred', metadata: { homeDir: '/preferred' }, activeAt: Date.now() - 10_000 },
            ),
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-preferred',
            selectedPath: '/repo/preferred',
        });
        await hook.unmount();
    });

    // A `currentTarget` seed persists a folder with no Machine: it names the folder on
    // whichever target New Session resolves, so the resolved Machine's recent folder
    // must not replace it, whether Machines are already hydrated or arrive later.
    it.each([
        ['hydrated', true],
        ['hydrating later', false],
    ] as const)('keeps a seeded current-target folder on the resolved Machine (%s)', async (_label, hydrated) => {
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const machines = toMachines({ id: 'machine-1', metadata: { homeDir: '/home/one' }, activeAt: Date.now() - 10_000 });
        const initial = {
            serverId: resolveServerProfileScopeId(home),
            machines: hydrated ? machines : [],
            recentMachinePaths: [{ machineId: 'machine-1', path: '/tmp/previous-draft-folder' }],
            machineIdParam: null,
            pathParam: null,
            persistedMachineId: null,
            persistedPath: '/tmp',
        } satisfies HookParams;
        const hook = await renderMachinePathState(initial);
        if (!hydrated) await hook.rerender({ ...initial, machines });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-1',
            selectedPath: '/tmp',
        });
        await hook.unmount();
    });

    it('tracks a typed draft path separately from the committed selectedPath until the path is committed', async () => {
        const now = Date.now();

        const hook = await renderMachinePathState({
            machines: toMachines(
                { id: 'machine-online', metadata: { homeDir: '/home/online' }, active: true, activeAt: now - 10_000 },
            ),
            recentMachinePaths: [{ machineId: 'machine-online', path: '/repo/current' }],
            machineIdParam: null,
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-online',
            selectedPath: '/repo/current',
        });
        expect((hook.getCurrent() as HookState & {
            getRequestedPath: () => string;
        }).getRequestedPath()).toBe('/repo/current');

        await act(async () => {
            (hook.getCurrent() as HookState & {
                setDraftSelectedPath: (path: string) => void;
            }).setDraftSelectedPath('/repo/draft');
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-online',
            selectedPath: '/repo/current',
        });
        expect((hook.getCurrent() as HookState & {
            getRequestedPath: () => string;
        }).getRequestedPath()).toBe('/repo/draft');

        await act(async () => {
            hook.getCurrent().setSelectedPath('/repo/committed');
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-online',
            selectedPath: '/repo/committed',
        });
        expect((hook.getCurrent() as HookState & {
            getRequestedPath: () => string;
        }).getRequestedPath()).toBe('/repo/committed');

        await hook.unmount();
    });

    it('uses published activity rather than inferring presence from a timestamp', async () => {
        const now = Date.now();
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');

        const hook = await renderMachinePathState({
            serverId: resolveServerProfileScopeId(home),
            machines: toMachines(
                { id: 'machine-stale-active', metadata: { homeDir: '/stale' }, active: true, activeAt: now - 3 * 60_000 },
                // A recent observation cannot override an explicit inactive fact.
                { id: 'machine-online', metadata: { homeDir: '/online' }, active: false, activeAt: now - 10_000 },
            ),
            recentMachinePaths: [
                { machineId: 'machine-stale-active', path: '/repo/stale' },
                { machineId: 'machine-online', path: '/repo/online' },
            ],
            machineIdParam: null,
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-stale-active',
            selectedPath: '/repo/stale',
        });

        await hook.unmount();
    });

    it.each([
        { used: ['theirs', 'mine'], selected: 'theirs' },
        { used: ['mine', 'theirs'], selected: 'mine' },
        { used: [], selected: 'mine' },
    ])('starts on another person\'s shared computer only while it is the last one used: $used', async ({ used, selected }) => {
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const hook = await renderMachinePathState({
            serverId: resolveServerProfileScopeId(home),
            machines: toMachines(
                { id: 'theirs', isShared: true, metadata: { homeDir: '/home/theirs' } },
                { id: 'mine', metadata: { homeDir: '/home/mine' } },
            ),
            recentMachinePaths: used.map(machineId => ({ machineId, path: `/work/${machineId}` })),
            machineIdParam: null,
            pathParam: null,
        });
        expect(hook.getCurrent().selectedMachineId).toBe(selected);
        await hook.unmount();
    });

    const cloud = (id: string, state: 'on' | 'asleep' | 'ended' = 'on'): MachineFixtureInput => ({
        id, managedMachineRef: { homeId: 'home', managedId: id }, metadata: { homeDir: `/home/${id}` },
        ...(state === 'on' ? {} : { active: false, activeAt: Date.now() - 3 * 60_000 }),
        ...(state === 'asleep' ? { managedInputRuntime: { nativeReady: false, wakeState: 'asleep', newSessionWake: { kind: 'available' } } } : {}),
    });
    const offlineComputer: MachineFixtureInput = { id: 'mine', active: false, activeAt: Date.now() - 3 * 60_000 };
    it.each([
        { name: 'the last used one', machines: [cloud('a'), cloud('b')], used: ['b', 'a'], selected: 'b' },
        { name: 'a sleeping one, which Send wakes', machines: [cloud('a'), cloud('b', 'asleep')], used: ['b'], selected: 'b' },
        { name: 'none that was never used', machines: [cloud('a')], used: [], selected: null },
        { name: 'none that was deleted', machines: [cloud('a')], used: ['deleted'], selected: null },
        { name: 'none that ended', machines: [cloud('a', 'ended')], used: ['a'], selected: null },
        { name: 'none that serves only its Run', used: ['a'], selected: null,
            machines: [{ ...cloud('a'), access: { ...createMachineFixture({ id: 'a' }).access!, sessionStart: 'run_only' as const } }] },
        { name: 'none that somebody else owns', machines: [{ ...cloud('a'), isShared: true }], used: ['a'], selected: null },
        { name: 'the own computer first', machines: [cloud('a'), { id: 'mine' }], used: ['a'], selected: 'mine' },
        { name: 'the own computer first, also while it is offline', machines: [cloud('a'), offlineComputer], used: ['a'], selected: 'mine' },
    ])('starts on a cloud computer the person used before when they have no own computer: $name', async ({ machines, used, selected }) => {
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const hook = await renderMachinePathState({
            serverId: resolveServerProfileScopeId(home), machines: toMachines(...machines),
            recentMachinePaths: used.map(machineId => ({ machineId, path: `/work/${machineId}` })), machineIdParam: null, pathParam: null,
        });
        expect(hook.getCurrent().selectedMachineId).toBe(selected);
        await hook.unmount();
    });

    it.each([
        { name: 'the one of the newest Session, which loads later', started: [{ on: 'a', at: 1 }, { on: 'b', at: 2 }], folders: ['deleted'], selected: 'b' },
        { name: 'the one of the newest Session before that of an older folder', loaded: true, started: [{ on: 'b', at: 2 }], folders: ['a'], selected: 'b' },
        { name: 'the one of the last folder when the newest Session\'s is gone', loaded: true, started: [{ on: 'deleted', at: 3 }], folders: ['a'], selected: 'a' },
        { name: 'none for a Session somebody else started there', started: [{ on: 'b', at: 2, by: 'other' }], folders: [], selected: null },
    ])('starts on a cloud computer the person used without a folder: $name', async ({ loaded, started, folders, selected }) => {
        const previous = storage.getState();
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const machines = toMachines(cloud('a'), cloud('b', 'asleep'));
        publishMachineActivityForTest(machines);
        const sessions = Object.fromEntries(started.map(({ on, at, ...row }) => [`on-${on}`, createSessionFixture({
            id: `on-${on}`, createdAt: at, ...('by' in row ? { accessLevel: 'view' as const } : {}), metadata: {
                machineId: on, host: on, path: `/home/${on}/private`, homeDir: `/home/${on}`, sessionDirectoryV1: { v: 1, kind: 'managed' },
            } })]));
        publishMachinePathSnapshot({ sessions: loaded ? sessions : {}, isDataReady: true,
            machines: Object.fromEntries(machines.map(machine => [machine.id, machine])) });
        const recentMachinePaths = folders.map(machineId => ({ machineId, path: `/work/${machineId}` }));
        const hook = await renderHook(() => useNewSessionMachinePathState({ serverId: resolveServerProfileScopeId(home), machines, recentMachinePaths,
            sessions: useNewSessionPlacementSessions(), machineIdParam: null, pathParam: null }));
        try {
            await act(async () => publishMachinePathSnapshot({ sessions }));
            expect(hook.getCurrent().selectedMachineId).toBe(selected);
            // The Session's own folder is Happier's, so it is never offered as the folder.
            expect(hook.getCurrent().selectedPath).not.toContain('private');
        } finally {
            await hook.unmount();
            publishMachinePathSnapshot({ sessions: previous.sessions, machines: previous.machines, isDataReady: previous.isDataReady });
        }
    });

    it('gives a preselected cloud computer up for the own computer that loads after it', async () => {
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const props = { serverId: resolveServerProfileScopeId(home), machines: toMachines(cloud('a')),
            recentMachinePaths: [{ machineId: 'a', path: '/work/a' }], machineIdParam: null, pathParam: null };
        const hook = await renderMachinePathState(props);
        expect(hook.getCurrent().selectedMachineId).toBe('a');
        await hook.rerender({ ...props, machines: toMachines(cloud('a'), { id: 'mine' }) });
        expect(hook.getCurrent().selectedMachineId).toBe('mine');
        await hook.unmount();
    });

    it('prefers an online machine from recent paths over an offline one', async () => {
        const now = Date.now();
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');

        const hook = await renderMachinePathState({
            serverId: resolveServerProfileScopeId(home),
            machines: toMachines(
                { id: 'machine-offline', metadata: { homeDir: '/offline' }, active: false, activeAt: now - 3 * 60_000 },
                { id: 'machine-online', metadata: { homeDir: '/online' }, activeAt: now - 10_000 },
            ),
            recentMachinePaths: [
                { machineId: 'machine-offline', path: '/repo/offline' },
                { machineId: 'machine-online', path: '/repo/online' },
            ],
            machineIdParam: null,
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-online',
            selectedPath: '/repo/online',
        });

        await hook.unmount();
    });

    it('upgrades an implicitly selected offline machine to an online replacement once machines hydrate', async () => {
        const now = Date.now();
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const serverId = resolveServerProfileScopeId(home);

        const hook = await renderMachinePathState({
            serverId,
            machines: toMachines(
                { id: 'machine-old', metadata: { homeDir: '/old' }, active: false, activeAt: now - 3 * 60_000 },
            ),
            recentMachinePaths: [{ machineId: 'machine-old', path: '/repo/old' }],
            machineIdParam: null,
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-old',
            selectedPath: '/repo/old',
        });

        await hook.rerender({
            serverId,
            machines: toMachines(
                { id: 'machine-old', metadata: { homeDir: '/old' }, active: false, activeAt: now - 3 * 60_000 },
                { id: 'machine-new', metadata: { homeDir: '/new' }, activeAt: now - 10_000 },
            ),
            recentMachinePaths: [{ machineId: 'machine-old', path: '/repo/old' }],
            machineIdParam: null,
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-new',
            selectedPath: '~',
        });

        await hook.unmount();
    });

    it('preserves the requested route machine when it is offline but still available', async () => {
        const now = Date.now();

        const hook = await renderMachinePathState({
            machines: toMachines(
                { id: 'machine-offline', metadata: { homeDir: '/offline' }, activeAt: now - 3 * 60_000 },
                { id: 'machine-online', metadata: { homeDir: '/online' }, activeAt: now - 10_000 },
            ),
            recentMachinePaths: [],
            machineIdParam: 'machine-offline',
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-offline',
            selectedPath: '~',
        });

        await hook.unmount();
    });

    it('reselects a valid machine when the currently selected machine disappears', async () => {
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const serverId = resolveServerProfileScopeId(home);
        const initialMachines: MachineFixtureInput[] = [
            { id: 'machine-old', metadata: { homeDir: '/Users/leeroy' } },
        ];
        const replacementMachines: MachineFixtureInput[] = [
            { id: 'machine-new', metadata: { homeDir: '/Users/leeroy/new-home' } },
        ];

        const hook = await renderMachinePathState({
            serverId,
            machines: toMachines(...initialMachines),
            recentMachinePaths: [{ machineId: 'machine-old', path: '/repo/old' }],
            machineIdParam: null,
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-old',
            selectedPath: '/repo/old',
        });

        await hook.rerender({
            serverId,
            machines: toMachines(...replacementMachines),
            recentMachinePaths: [{ machineId: 'machine-new', path: '/repo/new' }],
            machineIdParam: null,
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-new',
            selectedPath: '/repo/new',
        });

        await hook.unmount();
    });

    it('keeps an explicitly selected exact machine and path when that machine disappears', async () => {
        const hook = await renderMachinePathState({
            machines: toMachines(
                { id: 'machine-a', metadata: { homeDir: '/a' } },
                { id: 'machine-b', metadata: { homeDir: '/b' } },
            ),
            recentMachinePaths: [],
            machineIdParam: null,
            pathParam: null,
        });

        await act(async () => {
            hook.getCurrent().setSelectedMachineId('machine-a');
            hook.getCurrent().setSelectedPath('/a/repo');
        });

        await hook.rerender({
            machines: toMachines({ id: 'machine-b', metadata: { homeDir: '/b' } }),
            recentMachinePaths: [{ machineId: 'machine-b', path: '/b/repo' }],
            machineIdParam: null,
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-a',
            selectedPath: '/a/repo',
        });

        await hook.unmount();
    });

    it('retains an absent persisted machine and its authored directory', async () => {
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const hook = await renderMachinePathState({
            serverId: resolveServerProfileScopeId(home),
            machines: toMachines({ id: 'machine-b', metadata: { homeDir: '/b' }, active: true, activeAt: Date.now() }),
            recentMachinePaths: [{ machineId: 'machine-b', path: '/b/repo' }],
            machineIdParam: null,
            pathParam: null,
            persistedMachineId: 'machine-a',
            persistedPath: '/a/repo',
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-a',
            selectedPath: '/a/repo',
        });

        await hook.unmount();
    });

    it.each(['default', 'machine', 'directory'] as const)('reconciles an offline selection without replacing explicit authoring: %s', async (choice) => {
        const now = Date.now();
        const home = await network.addHome('https://server-a', 'account-a');
        const { resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
        const serverId = resolveServerProfileScopeId(home);
        const initialMachines = toMachines(
            { id: 'machine-old', metadata: { homeDir: '/Users/leeroy' }, activeAt: now - 5_000 },
            { id: 'machine-new', metadata: { homeDir: '/Users/leeroy/new-home' }, activeAt: now - 10_000 },
        );
        const updatedMachines = toMachines(
            { id: 'machine-old', metadata: { homeDir: '/Users/leeroy' }, active: false, activeAt: now - 5 * 60_000 },
            { id: 'machine-new', metadata: { homeDir: '/Users/leeroy/new-home' }, activeAt: now - 10_000 },
        );

        const hook = await renderMachinePathState({
            serverId,
            machines: initialMachines,
            recentMachinePaths: [{ machineId: 'machine-old', path: '/repo/old' }],
            machineIdParam: null,
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-old',
            selectedPath: '/repo/old',
        });

        if (choice === 'machine') await act(async () => hook.getCurrent().setSelectedMachineId('machine-old'));
        if (choice === 'directory') await act(async () => hook.getCurrent().setSelectedPath('/repo/authored'));

        await hook.rerender({
            serverId,
            machines: updatedMachines,
            recentMachinePaths: [
                { machineId: 'machine-old', path: '/repo/old' },
                { machineId: 'machine-new', path: '/repo/new' },
            ],
            machineIdParam: null,
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: choice === 'default' ? 'machine-new' : 'machine-old',
            selectedPath: choice === 'default' ? '/repo/new' : choice === 'directory' ? '/repo/authored' : '/repo/old',
        });

        await hook.unmount();
    });

    it('does not reapply a stale route path after the user switches to another linked worktree path', async () => {
        const hook = await renderMachinePathState({
            machines: toMachines({ id: 'machine-1', metadata: { homeDir: '/Users/leeroy' } }),
            recentMachinePaths: [{ machineId: 'machine-1', path: '/repo/custom' }],
            machineIdParam: 'machine-1',
            pathParam: '/repo/custom',
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-1',
            selectedPath: '/repo/custom',
        });
        expect(typeof hook.getCurrent().setSelectedPath).toBe('function');

        await act(async () => {
            hook.getCurrent().setSelectedPath('/repo/release');
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-1',
            selectedPath: '/repo/release',
        });

        await hook.rerender({
            machines: toMachines({ id: 'machine-1', metadata: { homeDir: '/Users/leeroy' } }),
            recentMachinePaths: [{ machineId: 'machine-1', path: '/repo/custom' }],
            machineIdParam: 'machine-1',
            pathParam: '/repo/custom',
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-1',
            selectedPath: '/repo/release',
        });

        await hook.rerender({
            machines: toMachines({ id: 'machine-1', metadata: { homeDir: '/Users/leeroy' } }),
            recentMachinePaths: [{ machineId: 'machine-1', path: '/repo/custom' }],
            machineIdParam: 'machine-1',
            pathParam: '/repo/hotfix',
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-1',
            selectedPath: '/repo/hotfix',
        });

        await hook.unmount();
    });

    it('accepts string-array machine and path route params from expo-router search state', async () => {
        const hook = await renderMachinePathState({
            machines: toMachines({ id: 'machine-1', metadata: { homeDir: '/Users/leeroy' } }),
            recentMachinePaths: [{ machineId: 'machine-1', path: '/repo/recent' }],
            machineIdParam: ['machine-1'],
            pathParam: ['/repo/custom'],
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-1',
            selectedPath: '/repo/custom',
        });

        await hook.unmount();
    });

    it('does not reapply an unchanged machine param after the user selects another available machine', async () => {
        const now = Date.now();

        const hook = await renderMachinePathState({
            machines: toMachines(
                { id: 'machine-offline', metadata: { homeDir: '/offline' }, activeAt: now - 3 * 60_000 },
                { id: 'machine-online', metadata: { homeDir: '/online' }, activeAt: now - 10_000 },
            ),
            recentMachinePaths: [],
            machineIdParam: 'machine-offline',
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-offline',
            selectedPath: '~',
        });

        await act(async () => {
            hook.getCurrent().setSelectedMachineId('machine-online');
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-online',
            selectedPath: '~',
        });

        await hook.rerender({
            machines: toMachines(
                { id: 'machine-offline', metadata: { homeDir: '/offline' }, activeAt: now - 3 * 60_000 },
                { id: 'machine-online', metadata: { homeDir: '/online' }, activeAt: now - 10_000 },
            ),
            recentMachinePaths: [],
            machineIdParam: 'machine-offline',
            pathParam: null,
        });

        // The unchanged route machine is not reapplied, so neither is its folder:
        // pairing the machine the user chose with the other machine's home
        // directory would launch the Agent in a directory of a different Machine.
        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-online',
            selectedPath: '~',
        });

        await hook.unmount();
    });

    it('backfills an empty seeded path once the selected machine home directory becomes available', async () => {
        const hook = await renderMachinePathState({
            machines: toMachines({ id: 'machine-1', metadata: { homeDir: undefined } }),
            recentMachinePaths: [],
            machineIdParam: 'machine-1',
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-1',
            selectedPath: '',
        });

        await hook.rerender({
            machines: toMachines({ id: 'machine-1', metadata: { homeDir: '/Users/leeroy' } }),
            recentMachinePaths: [],
            machineIdParam: 'machine-1',
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-1',
            selectedPath: '~',
        });

        await hook.unmount();
    });

    it('does not clobber an explicit user-cleared path when machine metadata refreshes', async () => {
        const hook = await renderMachinePathState({
            machines: toMachines({ id: 'machine-1', metadata: { homeDir: '/Users/leeroy' } }),
            recentMachinePaths: [],
            machineIdParam: 'machine-1',
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-1',
            selectedPath: '~',
        });

        await act(async () => {
            hook.getCurrent().setSelectedPath('');
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-1',
            selectedPath: '',
        });

        await hook.rerender({
            machines: toMachines({ id: 'machine-1', metadata: { homeDir: '/Users/leeroy/updated' } }),
            recentMachinePaths: [],
            machineIdParam: 'machine-1',
            pathParam: null,
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-1',
            selectedPath: '',
        });

        await hook.unmount();
    });

    it('reapplies the route directory after the requested machine hydrates later', async () => {
        const hook = await renderMachinePathState({
            machines: toMachines(),
            recentMachinePaths: [],
            machineIdParam: 'machine-a',
            pathParam: '/repo',
        });

        await hook.rerender({
            machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/Users/leeroy' } }),
            recentMachinePaths: [],
            machineIdParam: 'machine-a',
            pathParam: '/repo',
        });

        expect(getSelection(hook.getCurrent())).toEqual({
            selectedMachineId: 'machine-a',
            selectedPath: '/repo',
        });

        await hook.unmount();
    });

    describe('directory intent', () => {
        it('applies pushed picker intent changes even when choosing the same remembered folder', async () => {
            const initial = {
                machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/a' } }),
                recentMachinePaths: [], machineIdParam: 'machine-a', pathParam: '/a/repo',
                directoryKindParam: 'path' as const,
            };
            const hook = await renderMachinePathState(initial);
            await hook.rerender({ ...initial, directoryKindParam: 'managed' });
            expect(hook.getCurrent().directoryIntent).toEqual({ kind: 'managed' });
            expect(hook.getCurrent().rememberedPath).toBe('/a/repo');
            await hook.rerender(initial);
            expect(hook.getCurrent().directoryIntent).toEqual({ kind: 'path', path: '/a/repo' });
            await hook.unmount();
        });
        it('removes the folder without forgetting it, and choosing it again restores it', async () => {
            const hook = await renderMachinePathState({
                machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/a' } }),
                recentMachinePaths: [],
                machineIdParam: 'machine-a',
                pathParam: '/a/repo',
            });
            expect(hook.getCurrent().directoryIntent).toEqual({ kind: 'path', path: '/a/repo' });

            await act(async () => hook.getCurrent().setDirectoryIntent({ kind: 'managed' }));
            expect(hook.getCurrent().directoryIntent).toEqual({ kind: 'managed' });
            // Folder-scoped features see no folder; the draft still remembers it.
            expect(hook.getCurrent().selectedPath).toBe('');
            expect(hook.getCurrent().getRequestedPath()).toBe('');
            expect(hook.getCurrent().rememberedPath).toBe('/a/repo');

            // Changing machine keeps the no-folder choice.
            await act(async () => hook.getCurrent().setSelectedMachineTarget({ machineId: 'machine-a', path: '/a/other' }));
            expect(hook.getCurrent().directoryKind).toBe('managed');

            await act(async () => hook.getCurrent().setDirectoryIntent({ kind: 'path', path: '/a/repo' }));
            expect(hook.getCurrent().directoryIntent).toEqual({ kind: 'path', path: '/a/repo' });
            expect(hook.getCurrent().selectedPath).toBe('/a/repo');
            await hook.unmount();
        });

        it('treats choosing a folder in the picker as choosing to have one', async () => {
            const hook = await renderMachinePathState({
                machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/a' } }),
                recentMachinePaths: [],
                machineIdParam: undefined,
                pathParam: undefined,
                persistedMachineId: 'machine-a',
                persistedPath: '/a/repo',
                initialDirectoryKind: 'managed',
            });
            expect(hook.getCurrent().directoryIntent).toEqual({ kind: 'managed' });

            await act(async () => hook.getCurrent().setSelectedPath('/a/notes'));
            expect(hook.getCurrent().directoryIntent).toEqual({ kind: 'path', path: '/a/notes' });
            await hook.unmount();
        });

        it('reopens a no-folder draft without a folder', async () => {
            const hook = await renderMachinePathState({
                machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/a' } }),
                recentMachinePaths: [],
                machineIdParam: undefined,
                pathParam: undefined,
                persistedMachineId: 'machine-a',
                persistedPath: '/a/repo',
                initialDirectoryKind: 'managed',
            });
            expect(hook.getCurrent().directoryIntent).toEqual({ kind: 'managed' });
            expect(hook.getCurrent().rememberedPath).toBe('/a/repo');
            await hook.unmount();
        });

        it('holds a fixed intent: no default folder is resolved and no writer can change it', async () => {
            const hook = await renderMachinePathState({
                machines: toMachines({ id: 'machine-a', metadata: { homeDir: '/a' } }),
                recentMachinePaths: [{ machineId: 'machine-a', path: '/a/recent' }],
                machineIdParam: 'machine-a',
                pathParam: undefined,
                fixedDirectoryIntent: { kind: 'managed' },
            });
            const current = hook.getCurrent();
            expect(current.directoryIntent).toEqual({ kind: 'managed' });
            expect(current.directoryIntentFixed).toBe(true);
            expect(current.selectedPath).toBe('');

            await act(async () => hook.getCurrent().setDirectoryIntent({ kind: 'path', path: '/a/recent' }));
            expect(hook.getCurrent().directoryIntent).toEqual({ kind: 'managed' });
            expect(hook.getCurrent().selectedPath).toBe('');
            await hook.unmount();
        });
    });
});
