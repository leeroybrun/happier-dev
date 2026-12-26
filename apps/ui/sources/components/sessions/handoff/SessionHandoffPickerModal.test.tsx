import { createWritableScmSnapshot } from '@/scm/operations/scmOperationsTestHelpers';
import { projectManager } from '@/sync/runtime/orchestration/projectManager';
import { createWorkspaceSyncRelationshipsListFixture } from '@/dev/testkit/harness/workspaceSyncHarness';
import * as React from 'react';
import { act, ReactTestRenderer } from 'react-test-renderer';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeWorkspaceSyncPolicyDigest} from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol/machines/machineStoredContent';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { createModalModuleMock } from '@/dev/testkit/mocks/modal';
import { createInlinePopoverModuleMock } from '@/dev/testkit/mocks/popover';
import { createAccountTokenForTests, createHomeGovernanceHarness, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { installSessionActionFixture, installSessionActionRpcBoundary } from '@/dev/testkit/harness/sessionActionRpcBoundary';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createHydratedPlainMachineFixture, createMachineFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createSessionFixture, createSessionListRenderableSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { applyProjectAccountRowsFixture } from '@/dev/testkit/fixtures/projectAccountRows';
import { publishMachineActivity } from '@/sync/domains/machines/machineActivity';
import { createManagedMachineSelectionDraft } from '@/sync/domains/state/newSessionManagedMachineDraft';
import type { Machine } from '@/sync/domains/state/storageTypes';
import type { FetchedMachineRow } from '@/sync/engine/machines/syncMachines';
import { installSessionHandoffCommonModuleMocks } from './sessionHandoffTestHelpers';
import type { CustomModalChromeConfig } from '@/modal';
import type { SessionHandoffPickerModalProps } from './SessionHandoffPickerModal';

const pathBrowserModuleLoadedMock = vi.fn();
// This renderer has no DOM; the real modal host uses the shared platform boundary.
vi.mock('@/utils/web/radixCjs', async () => (await import('@/dev/testkit/mocks/radixCjs')).createRadixCjsModuleMock());
vi.mock('@/components/ui/popover', async (importOriginal) => createInlinePopoverModuleMock(importOriginal));
// The native recycler is a platform boundary; the picker and its rows remain real.
vi.mock('@legendapp/list/react-native', async () => (await import('@/dev/testkit/mocks/legendList')).createLegendListModuleMock({ renderItems: true }));
const handoffCapabilityRpc = vi.fn();
let activeServerIdState = '';


(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const settingsState: Record<string, any> = {};
let machineListByServerIdState: Record<string, any> = {};
let allMachinesState: any[] = [];
let sessionsState: any[] = [];
let sessionsByIdState: Record<string, any> = {};
let resetWorkspaceSyncStatusStoreForTests: typeof import('@/sync/domains/sessionHandoff/workspaceSyncStatusStore')['resetWorkspaceSyncStatusStoreForTests'];
let setWorkspaceSyncStatus: typeof import('@/sync/domains/sessionHandoff/workspaceSyncStatusStore')['setWorkspaceSyncStatus'];

type CardChrome = Extract<CustomModalChromeConfig, { kind: 'card' }>;

function requireCardChrome(chrome: CustomModalChromeConfig | null): CardChrome {
    if (chrome?.kind !== 'card') {
        throw new Error('expected card chrome to be set');
    }
    return chrome;
}

function findElementByTestId(node: React.ReactNode, testID: string): React.ReactElement | null {
    if (!node) return null;
    if (Array.isArray(node)) {
        for (const child of node) {
            const found = findElementByTestId(child, testID);
            if (found) return found;
        }
        return null;
    }

    if (!React.isValidElement(node)) {
        return null;
    }

    const props = node.props as Record<string, unknown> & { children?: React.ReactNode; testID?: string };
    if (props.testID === testID) return node;
    return findElementByTestId(props.children, testID);
}

installSessionHandoffCommonModuleMocks({
    storage: async importOriginal => importOriginal(),
    modal: () => ({ ...modalMock.module,
        useVisibleModalKind: () => actualUseVisibleModalKind() }),
});
vi.doUnmock('@/components/ui/text/Text');
const modalMock = createModalModuleMock({ confirmResult: true });
const home = createHomeGovernanceHarness();
installSessionActionRpcBoundary((request) => {
    const separator = request.method.indexOf(':');
    if (separator < 1) throw new Error(`Expected a Machine-addressed RPC: ${request.method}`);
    const method = request.method.slice(separator + 1);
    if (method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIPS_LIST) return createWorkspaceSyncRelationshipsListFixture([]);
    if (method === RPC_METHODS.DAEMON_FILESYSTEM_LIST_DIRECTORY) {
        const input = request.params as { path: string };
        return { ok: true, path: input.path, entries: [], truncated: false };
    }
    return handoffCapabilityRpc({ machineId: request.method.slice(0, separator), method, payload: request.params });
});
await loadSyncSingletonForTests();
// Resolve outside the modal factory: the provider itself imports the modal module.
const { useVisibleModalKind: actualUseVisibleModalKind } = await import('@/modal/ModalProvider');
const { sync } = await import('@/sync/sync');
const { storage } = await import('@/sync/domains/state/storage');
const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
const { setActiveServerId } = await import('@/sync/domains/server/serverProfiles');
const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
const { MachineSelector } = await import('@/components/sessions/new/components/MachineSelector');
const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
const { ItemList } = await import('@/components/ui/lists/ItemList');
const { renderScreen: renderScreenBase, invokeTestInstanceHandler, standardCleanup } = await import('@/dev/testkit');
const homeA = { id: await home.addHome({ name: 'Handoff A', serverUrl: 'https://handoff-a.example.test', accountId: 'account-a' }) };
const homeB = { id: await home.addHome({ name: 'Handoff B', serverUrl: 'https://handoff-b.example.test', accountId: 'account-b' }) };
home.answer(homeA.id, '/v1/account/encryption/currentness', { body: createPlainAccountEncryptionCurrentnessFixture() });
answerHomeMachines(homeA.id);
const refreshMachinesThrottledMock = vi.spyOn(sync, 'refreshMachinesThrottled');
const workspaceOps = await import('@/sync/ops/workspaceSync');
const listWorkspaceSyncStatusesMock = vi.spyOn(workspaceOps, 'listWorkspaceSyncStatuses');
let connection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | undefined;
const initialStorage = storage.getState();

function answerHomeMachines(serverId: string) {
    home.answer(serverId, '/v1/machines', { select: () => {
        const inventory = serverId === activeServerIdState
            ? allMachinesState
            : machineListByServerIdState[serverId] ?? [];
        return { body: inventory.map((machine: Partial<Machine>) => {
            const fixture = createMachineFixture({
                ...machine, metadata: { ...createMachineFixture().metadata!, ...machine.metadata },
            });
            return {
                ...createPlainMachineRowFixture({ id: fixture.id, accountId: serverId === homeA.id ? 'account-a' : 'account-b' }),
                id: fixture.id, seq: fixture.seq, createdAt: fixture.createdAt, updatedAt: fixture.updatedAt,
                active: fixture.active, activeAt: fixture.activeAt,
                metadata: encodePlainMachineStoredContent(fixture.metadata), metadataVersion: fixture.metadataVersion,
                daemonState: fixture.daemonState === null ? null : encodePlainMachineStoredContent(fixture.daemonState),
                daemonStateVersion: fixture.daemonStateVersion, dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
            } satisfies FetchedMachineRow;
        }) };
    } });
}

async function applyFixtureState() {
    if (getActiveServerSnapshot().serverId !== activeServerIdState) {
        await setActiveServerId(activeServerIdState);
    }
    const admittedMachine = (serverId: string, candidate: Partial<Machine>) => {
        const machine = createHydratedPlainMachineFixture({
            id: candidate.id ?? createMachineFixture().id,
            accountId: serverId === homeA.id ? 'account-a' : 'account-b',
            machine: { ...candidate, metadata: { ...createMachineFixture().metadata!, ...candidate.metadata } },
        });
        publishMachineActivity(machine, machine, []);
        return machine;
    };
    const machines = allMachinesState.map(machine => admittedMachine(activeServerIdState, machine));
    const scoped = Object.fromEntries(Object.entries(machineListByServerIdState).map(([id, values]) =>
        [id, values.map((machine: Partial<Machine>) => admittedMachine(id, machine))]));
    storage.setState({ isDataReady: true, machineListByServerId: scoped, machines: Object.fromEntries(machines.map(machine => [machine.id, machine])) });
    for (const [serverId, inventory] of Object.entries(scoped)) {
        for (const machine of inventory) home.answer(serverId, `/v1/machines/${machine.id}`, {
            body: { machine: { ...createPlainMachineRowFixture({ id: machine.id,
                accountId: serverId === homeA.id ? 'account-a' : 'account-b' }),
                active: machine.active, activeAt: machine.activeAt,
                metadata: encodePlainMachineStoredContent(machine.metadata),
            } },
        });
    }
    storage.getState().applySessions(Object.values(sessionsByIdState).map(session => installSessionActionFixture({
        homes: home, storage, serverId: homeA.id, session: createSessionFixture({
            ...session, serverId: homeA.id, metadata: session.metadata,
        }),
    })));
    storage.setState({ sessionListRowsByServerId: { [homeA.id]: Object.fromEntries(sessionsState.map(session => [session.id,
        createSessionListRenderableSessionFixture({ ...session, metadata: session.metadata }),
    ])) } });
    const { recentMachinePaths, workspaceRefsV1, workspaceSyncRelationshipsV1, ...settings } = settingsState;
    storage.getState().applySettingsLocal(settings);
    applyProjectAccountRowsFixture(storage, { workspaceRefs: workspaceRefsV1 ?? [], relationships: workspaceSyncRelationshipsV1 ?? [] });
    if (recentMachinePaths !== undefined) storage.getState().applyAuthoringMemory({ recentMachinePaths });
}

async function renderScreen(element: React.ReactElement) {
    await applyFixtureState();
    return await renderScreenBase(element);
}

// This loader observation retains the real browser implementation and deferred
// selection; only the modal presentation/user-response boundary is replaced.
vi.mock('@/components/ui/pathBrowser/MachinePathBrowserModal', async importOriginal => {
    pathBrowserModuleLoadedMock();
    return await importOriginal();
});

afterEach(async () => {
    standardCleanup();
    await connection?.dispose();
    connection = undefined;
    projectManager.clear();
    storage.setState(initialStorage, true);
});
afterAll(() => { refreshMachinesThrottledMock.mockRestore(); listWorkspaceSyncStatusesMock.mockRestore(); });

describe('SessionHandoffPickerModal', () => {
    beforeEach(async () => {
        handoffCapabilityRpc.mockReset();
        handoffCapabilityRpc.mockResolvedValue({ protocolVersion: 3, atomicTargetResume: true, targetCleanup: true, existingState: true });
        storage.setState(initialStorage, true);
        activeServerIdState = '';
        machineListByServerIdState = {};
        allMachinesState = [];
        // The package harness clears persisted profiles before every test.
        homeA.id = await home.addHome({ name: 'Handoff A', serverUrl: 'https://handoff-a.example.test', accountId: 'account-a', currentAccount: true });
        homeB.id = await home.addHome({ name: 'Handoff B', serverUrl: 'https://handoff-b.example.test', accountId: 'account-b', active: false, currentAccount: true });
        home.answer(homeA.id, '/v1/account/encryption/currentness', { body: createPlainAccountEncryptionCurrentnessFixture() });
        answerHomeMachines(homeA.id);
        answerHomeMachines(homeB.id);
        connection = await restoreServerAccountForTest({ serverUrl: 'https://handoff-a.example.test', accountId: 'account-a', request: home.request,
            additionalRequestOrigins: ['https://handoff-b.example.test'],
            credentials: { token: createAccountTokenForTests('account-a', { currentAccount: true }) } });
        // Finish the real Account's memory bootstrap before seeding its projection.
        await sync.applyAuthoringMemoryDelta({});
        await waitForHomeGovernance(() => expect(storage.getState().projectAccountRows?.status).toBe('ready'));
        ({ resetWorkspaceSyncStatusStoreForTests, setWorkspaceSyncStatus } = await import(
            '@/sync/domains/sessionHandoff/workspaceSyncStatusStore'
        ));
        refreshMachinesThrottledMock.mockClear();
        listWorkspaceSyncStatusesMock.mockClear();
        const readinessStore = await import('@/sync/domains/sessionHandoff/workspaceSyncEngineReadinessStore');
        readinessStore.resetWorkspaceSyncEngineReadinessStoreForTests();
        const existingStateAvailability = await import('@/sync/domains/sessionHandoff/useSessionHandoffExistingStateAvailability');
        existingStateAvailability.resetSessionHandoffExistingStateAvailabilityCacheForTests();
        for (const machineId of ['machine_source', 'machine_target']) {
            readinessStore.applyWorkspaceSyncEngineReadinessEvent({ serverId: homeA.id, machineId }, {
                engine: { state: 'ready' },
                carrier: { state: 'ready' },
            });
        }
        resetWorkspaceSyncStatusStoreForTests();
        activeServerIdState = homeA.id;
        machineListByServerIdState = {
            [homeA.id]: [
                {
                    id: 'machine_target',
                    active: true,
                    activeAt: Date.now(),
                    metadata: { displayName: 'Target machine', host: 'target.local' },
                },
            ],
        };
        allMachinesState = [
            {
                id: 'machine_target',
                active: true,
                activeAt: Date.now(),
                metadata: { displayName: 'Target machine', host: 'target.local' },
            },
        ];
        const source = createMachineFixture({ id: 'machine_source', active: true, activeAt: Date.now(), metadata: {
            ...createMachineFixture().metadata!, displayName: 'Source machine', host: 'source.local', homeDir: '/Users/tester',
        } });
        allMachinesState.push(source);
        machineListByServerIdState[homeA.id].push(source);
        sessionsByIdState = {
            sess_1: {
                id: 'sess_1',
                metadata: {
                    flavor: 'claude',
                    machineId: 'machine_source',
                    path: '~/projects/happier',
                    homeDir: '/Users/tester',
                    externalSessionV1: {
                        v: 1,
                        agentId: 'claude',
                        machineId: 'machine_source',
                        remoteSessionId: 'claude_session_1',
                        source: { kind: 'claudeConfig', configDir: '/Users/tester/.claude' },
                    },
                },
            },
        };
        sessionsState = [
            {
                id: 'sess_1',
                metadata: {
                    flavor: 'claude',
                    machineId: 'machine_source',
                    // Session list view may format the path relative to home; the picker must use the canonical
                    // session record path for safety decisions (not the display string).
                    path: '~',
                    homeDir: '/Users/tester',
                    externalSessionV1: {
                        v: 1,
                        agentId: 'claude',
                        machineId: 'machine_source',
                        remoteSessionId: 'claude_session_1',
                        source: { kind: 'claudeConfig', configDir: '/Users/tester/.claude' },
                    },
                },
            },
        ];
        settingsState.favoriteMachines = [];
        settingsState.favoriteDirectories = [];
        storage.getState().resetAuthoringMemory();
        settingsState.workspaceRefsV1 = [];
        settingsState.workspaceSyncRelationshipsV1 = [];
        settingsState.sessionHandoffDefaultsV1 = {
            v: 1,
            workspaceSyncMode: 'copy_once',
            workspaceSyncRelationshipId: null,
            includeIgnoredMode: 'include_selected',
            ignoredIncludeGlobs: ['dist/**'],
            directTargetMode: 'convert_to_persisted',
        };
    });

    it('does not load the target path browser until the user asks to choose a directory', async () => {
        await import('./SessionHandoffPickerModal');

        expect(pathBrowserModuleLoadedMock).not.toHaveBeenCalled();
    });

    it('sends the starred Machine id to the settings owner', async () => {
        const writers = await import('@/sync/store/settingsWriters');
        const useMachineFavorites = writers.useMachineFavorites;
        const onToggle = vi.fn<(machineId: string) => void>();
        const owner = vi.spyOn(writers, 'useMachineFavorites').mockImplementation((position) => {
            const [ids, toggle] = useMachineFavorites(position);
            return [ids, (machineId) => { onToggle(machineId); toggle(machineId); }];
        });
        try {
            const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
            const screen = await renderScreen(<SessionHandoffPickerModal
                onClose={vi.fn()} onResolve={vi.fn()} sessionId="sess_1" serverId={homeA.id}
            />);
            const machine = allMachinesState[0];
            await act(async () => {
                invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onToggleFavorite', machine);
            });
            expect(onToggle).toHaveBeenCalledExactlyOnceWith(machine.id);
        } finally {
            owner.mockRestore();
        }
    });

    it('defaults to transferring session data and submits existing-state only after turning it off', async () => {
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal onClose={vi.fn()} setChrome={(next) => { chrome = next; }} onResolve={onResolve} sessionId="sess_1" serverId={homeA.id} />);
        await act(async () => { invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', allMachinesState[0]); });
        const transferSwitch = () => screen.tree.findByProps({ testID: 'session-handoff-transfer-session-data' });
        await vi.waitFor(() => expect(transferSwitch().props.disabled).toBe(false));
        await act(async () => { screen.changeTextByTestId('path-selection-list:header:input', '/home/target/happier'); });
        expect(transferSwitch().props.value).toBe(true);
        const start = () => findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start') as React.ReactElement<{ onPress: () => void }>;
        await act(async () => { start().props.onPress(); });
        expect(onResolve).toHaveBeenLastCalledWith(expect.objectContaining({ stateTransfer: 'transfer' }));
        await act(async () => { invokeTestInstanceHandler(transferSwitch(), 'onValueChange', false); });
        await act(async () => { start().props.onPress(); });
        expect(onResolve).toHaveBeenLastCalledWith(expect.objectContaining({ stateTransfer: 'existing', workspaceAction: { kind: 'none' } }));
        expect(screen.tree.findByProps({ testID: 'session-handoff-workspace-sync-mode-trigger' }).props.disabled).toBe(true);
        expect(screen.tree.findAllByType(DropdownMenu).find((node) => node.props.itemTrigger?.title === 'settingsSession.handoff.workspaceMode.title')?.props.selectedId).toBe('none');
    });

    it.each(['machine_source', 'machine_target'])('keeps transfer on and disabled when %s lacks existing-state support', async (unsupportedMachine) => {
        handoffCapabilityRpc.mockImplementation(async ({ machineId }: { machineId: string }) => ({ protocolVersion: 3, atomicTargetResume: true, targetCleanup: true, ...(machineId === unsupportedMachine ? {} : { existingState: true }) }));
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal onClose={vi.fn()} setChrome={vi.fn()} onResolve={vi.fn()} sessionId="sess_1" serverId={homeA.id} />);
        await act(async () => { invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', allMachinesState[0]); });
        const control = screen.tree.findByProps({ testID: 'session-handoff-transfer-session-data' });
        expect(control.props.value).toBe(true);
        expect(control.props.disabled).toBe(true);
        expect(control.props.accessibilityHint).toBe('sessionHandoff.transferSessionData.updateRequired');
    });

    it('shows the native-state recovery inline and hides the transfer choice for same-machine moves', async () => {
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal onClose={vi.fn()} setChrome={vi.fn()} onResolve={vi.fn()} sessionId="sess_1" serverId={homeA.id} inlineErrorCode="existing_session_state_unavailable" />);
        await act(async () => { invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', allMachinesState[0]); });
        expect(screen.tree.findByProps({ testID: 'session-handoff-session-data-error' }).props.children).toBe('sessionHandoff.transferSessionData.sessionMissing');
        await act(async () => { invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', allMachinesState[1]); });
        expect(screen.tree.findAll((node) => node.props.testID === 'session-handoff-transfer-session-data')).toHaveLength(0);
    });

    it('resets a new destination to visible transfer-on and blocks no-copy while its capability is pending or absent', async () => {
        settingsState.sessionHandoffDefaultsV1.workspaceSyncMode = 'none';
        const otherTarget = createMachineFixture({ id: 'machine_old', active: true, activeAt: Date.now() });
        allMachinesState.push(otherTarget);
        machineListByServerIdState[homeA.id].push(otherTarget);
        let resolveOldCapability!: (value: unknown) => void;
        handoffCapabilityRpc.mockImplementation(async ({ machineId }: { machineId: string }) => machineId === 'machine_old'
            ? await new Promise((resolve) => { resolveOldCapability = resolve; })
            : { protocolVersion: 3, atomicTargetResume: true, targetCleanup: true, existingState: true });
        let chrome: CustomModalChromeConfig | null = null;
        const onResolve = vi.fn();
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal onClose={vi.fn()} setChrome={(next) => { chrome = next; }} onResolve={onResolve} sessionId="sess_1" serverId={homeA.id} />);
        await act(async () => { invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', allMachinesState[0]); });
        const control = () => screen.tree.findByProps({ testID: 'session-handoff-transfer-session-data' });
        await vi.waitFor(() => expect(control().props.disabled).toBe(false));
        await act(async () => { invokeTestInstanceHandler(control(), 'onValueChange', false); });
        await act(async () => { invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', otherTarget); });
        expect(control().props.value).toBe(true);
        expect(control().props.disabled).toBe(true);
        await act(async () => { invokeTestInstanceHandler(control(), 'onValueChange', false); });
        expect(control().props.value).toBe(true);
        await act(async () => { resolveOldCapability({ protocolVersion: 3, atomicTargetResume: true, targetCleanup: true, existingState: false }); });
        await vi.waitFor(() => expect(control().props.accessibilityHint).toBe('sessionHandoff.transferSessionData.updateRequired'));
        const start = () => findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start') as React.ReactElement<{ onPress: () => void; disabled: boolean }>;
        await act(async () => { start().props.onPress(); });
        expect(onResolve).toHaveBeenLastCalledWith(expect.objectContaining({ stateTransfer: 'transfer' }));
        expect(control().props.value).toBe(true);
        expect(control().props.disabled).toBe(true);
        expect(handoffCapabilityRpc.mock.calls.flatMap(([call]) => call.method === RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET
            ? [call.machineId] : []).sort()).toEqual(['machine_old', 'machine_source', 'machine_target']);
    });

    it('retains the real picker flow after native-state rejection and retries only the corrected choice', async () => {
        await applyFixtureState();
        storage.setState({ machines: Object.fromEntries(Object.values(storage.getState().machines).map(machine => [
            machine.id, createHydratedPlainMachineFixture({ id: machine.id, accountId: 'account-a', machine }),
        ])) });
        modalMock.spies.show.mockClear();
        modalMock.spies.hide.mockClear();
        modalMock.spies.update.mockClear();
        handoffCapabilityRpc.mockImplementation(async ({ method }: { method: string }) => method === RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3
            ? { ok: false, errorCode: 'existing_session_state_unavailable', error: 'Native session is unavailable' }
            : { protocolVersion: 3, atomicTargetResume: true, targetCleanup: true, existingState: true });
        const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
        const executor = createDefaultActionExecutor();
        const { runSessionHandoffPickerFlow } = await import('@/sync/domains/sessionHandoff/runSessionHandoffPickerFlow');
        const flow = runSessionHandoffPickerFlow({ execute: executor.execute, sessionId: 'sess_1', sourceMachineId: 'machine_source', serverId: homeA.id, placement: 'session_info' });
        await vi.waitFor(() => expect(modalMock.spies.show).toHaveBeenCalled());
        // The modal presentation boundary exposes the real picker's submitted values.
        const config = modalMock.spies.show.mock.calls[0]?.[0] as { props: Omit<SessionHandoffPickerModalProps, 'onClose' | 'setChrome'> };
        config.props.onResolve({ targetMachineId: 'machine_target', stateTransfer: 'existing', workspaceAction: { kind: 'none' } });
        await expect(flow).resolves.toMatchObject({ ok: false, errorCode: 'existing_session_state_unavailable' });
        expect(handoffCapabilityRpc).toHaveBeenCalledWith(expect.objectContaining({ method: RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3, payload: expect.objectContaining({ stateTransfer: 'existing' }) }));
        expect(modalMock.spies.update).toHaveBeenCalledWith('modal-id', { inlineErrorCode: 'existing_session_state_unavailable' });
        expect(modalMock.spies.hide).not.toHaveBeenCalled();
        config.props.onResolve({ targetMachineId: 'machine_target', stateTransfer: 'transfer', workspaceAction: { kind: 'none' } });
        await vi.waitFor(() => expect(handoffCapabilityRpc).toHaveBeenCalledWith(expect.objectContaining({ method: RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3, payload: expect.objectContaining({ stateTransfer: 'transfer' }) })));
        expect(modalMock.spies.update).toHaveBeenCalledWith('modal-id', { inlineErrorCode: null });
        config.props.onResolve(null);
    });

    it('retains the Account credential while its socket is offline and withdraws it when the runtime retires', async () => {
        const { apiSocket } = await import('@/sync/api/session/apiSocket');
        apiSocket.disconnect();
        expect(sync.getCredentials()).toEqual(connection!.credentials);
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const credentials = connection!.credentials;
        expect(await TokenStorage.setCredentialsForServerUrl(connection!.home.serverUrl,
            { serverId: connection!.home.id }, credentials)).toBe(true);
        await connection!.dispose();
        connection = undefined;
        expect(sync.getCredentials()).toBeNull();
        expect(await TokenStorage.getCredentialsForServerUrl('https://handoff-a.example.test',
            { serverId: homeA.id })).toEqual(credentials);
        home.answer(homeB.id, '/v1/account/encryption/currentness', { body: createPlainAccountEncryptionCurrentnessFixture() });
        connection = await restoreServerAccountForTest({ serverUrl: 'https://handoff-b.example.test',
            accountId: 'account-b', request: home.request });
        expect(sync.getCredentials()).toEqual(connection.credentials);
        expect(storage.getState().profileScope).toMatchObject({ serverId: homeB.id, accountId: 'account-b' });
    });

    it.each([
        { sourcePath: '~/projects/happier', homeDir: '/Users/tester', equivalentPath: '/Users/tester//projects/happier/', destinationPath: '/Users/tester/projects/happier/child' },
        { sourcePath: '~\\projects/happier', homeDir: 'C:\\Users\\tester\\', equivalentPath: 'c:/users/TESTER/projects\\happier/', destinationPath: 'C:\\Users\\tester2\\projects\\happier' },
    ])('requires a distinct explicit directory for same-machine handoff ($homeDir)', async ({ sourcePath, homeDir, equivalentPath, destinationPath }) => {
        const sourceMachine = createMachineFixture({ id: 'machine_source', active: true, activeAt: Date.now(), metadata: { ...createMachineFixture().metadata!, displayName: 'Source machine', host: 'source.local', homeDir } });
        machineListByServerIdState[homeA.id].push(sourceMachine);
        allMachinesState.push(sourceMachine);
        sessionsByIdState.sess_1.metadata.path = sourcePath;
        sessionsByIdState.sess_1.metadata.homeDir = homeDir;
        const { applyWorkspaceSyncEngineReadinessEvent } = await import('@/sync/domains/sessionHandoff/workspaceSyncEngineReadinessStore');
        applyWorkspaceSyncEngineReadinessEvent({ serverId: homeA.id, machineId: 'machine_source' }, {
            engine: { state: 'ready' }, carrier: { state: 'unavailable', errorCode: 'machine_carrier_unavailable' },
        });
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={onResolve}
            sessionId="sess_1"
            sourceMachineId="machine_target"
            serverId={homeA.id}
        />);
        const selector = screen.tree.findByType(MachineSelector);
        expect(selector.props.machines).toContainEqual(expect.objectContaining({ id: 'machine_source' }));
        expect(selector.props.recentMachines).toContainEqual(expect.objectContaining({ id: 'machine_source' }));
        await act(async () => { invokeTestInstanceHandler(selector, 'onSelect', sourceMachine); });
        const start = () => findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start') as React.ReactElement<{ disabled: boolean; onPress: () => void; accessibilityHint?: string }>;
        expect(start().props.disabled).toBe(true);
        expect(start().props.accessibilityHint).toBe('workspaceSync.start.blocked.destinationFolder');
        await act(async () => { start().props.onPress(); });
        expect(onResolve).not.toHaveBeenCalled();
        await act(async () => { screen.changeTextByTestId('path-selection-list:header:input', equivalentPath); });
        expect(start().props.disabled).toBe(true);
        await act(async () => { start().props.onPress(); });
        expect(onResolve).not.toHaveBeenCalled();
        await act(async () => { screen.changeTextByTestId('path-selection-list:header:input', destinationPath); });
        expect(start().props.disabled).toBe(false);
        const modeMenu = () => screen.tree.findAllByType(DropdownMenu)
            .find((node) => node.props?.itemTrigger?.title === 'settingsSession.handoff.workspaceMode.title')!;
        expect(modeMenu().props.selectedId).toBe('none');
        await act(async () => { start().props.onPress(); });
        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ targetMachineId: 'machine_source', targetPath: destinationPath, workspaceAction: { kind: 'none' } }));
        onResolve.mockClear();
        await act(async () => { invokeTestInstanceHandler(modeMenu(), 'onSelect', 'copy_once'); });
        await act(async () => { screen.changeTextByTestId('path-selection-list:header:input', destinationPath + '/other'); });
        expect(modeMenu().props.selectedId).toBe('copy_once');
        expect(start().props.disabled).toBe(false);
        await act(async () => { start().props.onPress(); });
        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ workspaceAction: expect.objectContaining({ kind: 'copy_once' }) }));
    });

    it('preserves daemon-owned private-directory allocation for a same-machine managed session', async () => {
        const sourceMachine = createMachineFixture({ id: 'machine_source', active: true, activeAt: Date.now() });
        machineListByServerIdState[homeA.id].push(sourceMachine);
        allMachinesState.push(sourceMachine);
        sessionsByIdState.sess_1.metadata.sessionDirectoryV1 = { v: 1, kind: 'managed' };
        delete sessionsByIdState.sess_1.metadata.externalSessionV1;
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal onClose={vi.fn()} setChrome={(next) => { chrome = next; }} onResolve={onResolve} sessionId="sess_1" serverId={homeA.id} />);
        await act(async () => { invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', sourceMachine); });
        expect(screen.tree.findAll((node) => node.props.testID === 'path-selection-list:header:input')).toHaveLength(0);
        const start = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start') as React.ReactElement<{ disabled: boolean; onPress: () => void }>;
        expect(start.props.disabled).toBe(false);
        await act(async () => { start.props.onPress(); });
        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({
            targetMachineId: 'machine_source',
            targetSessionStorageMode: 'persisted',
            workspaceAction: expect.objectContaining({ kind: 'copy_once', contentPolicy: expect.objectContaining({ selection: 'all_files' }) }),
        }));
        expect(onResolve.mock.calls[0]?.[0]).not.toHaveProperty('targetPath');
    });

    it('keeps the advanced text fields reachable when the software keyboard is open', async () => {
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={vi.fn()}
            onResolve={vi.fn()}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);

        expect(screen.findByType(ItemList).props.keyboardAware).toBe(true);
    });

    it('keeps comma-separated include patterns editable until the handoff choice is committed', async () => {
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={onResolve}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);

        await act(async () => {
            invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', {
                id: 'machine_target', active: true,
                metadata: { displayName: 'Target machine', homeDir: '/home/target' },
            });
            screen.changeTextByTestId('path-selection-list:header:input', '/home/target/repo');
            invokeTestInstanceHandler(
                screen.tree.find((node: any) => node.props?.testID === 'session-handoff-advanced'),
                'onExpandedChange', true,
            );
        });
        const field = () => screen.tree.find((node: any) =>
            node.type === 'TextInput'
            && node.props?.accessibilityLabel === 'settingsSession.handoff.includeIgnoredMode.globsTitle');
        for (const draft of ['dist/**,', 'dist/**, ', 'dist/**, .env.local']) {
            await act(async () => invokeTestInstanceHandler(field(), 'onChangeText', draft));
            expect(field().props.value).toBe(draft);
        }

        const startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        await act(async () => { await (startButton!.props as { onPress: () => unknown }).onPress(); });
        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({
            workspaceAction: expect.objectContaining({
                contentPolicy: expect.objectContaining({ extraIncludePatterns: ['dist/**', '.env.local'] }),
            }),
        }));
    });

    it('holds the selected draft and exposes pending admission while Start is unavailable', async () => {
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const renderPicker = (awaitingAdmission: boolean) => <SessionHandoffPickerModal
            onClose={vi.fn()} setChrome={(next) => { chrome = next; }} onResolve={onResolve}
            sessionId="sess_1" sourceMachineId="machine_source" serverId={homeA.id}
            awaitingAdmission={awaitingAdmission}
        />;
        const screen = await renderScreen(renderPicker(false));
        await act(async () => {
            invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', { id: 'machine_target', metadata: { displayName: 'Target machine' } });
            screen.changeTextByTestId('path-selection-list:header:input', '/home/target/repo');
        });
        await screen.update(renderPicker(true));
        const pendingStart = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((pendingStart!.props as { disabled?: boolean }).disabled).toBe(true);
        expect(findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-awaiting-admission')).toBeTruthy();
        const pendingFooter = requireCardChrome(chrome).footer as React.ReactElement<{ children?: React.ReactNode }>;
        expect(React.Children.toArray(pendingFooter.props.children).some((child) =>
            React.isValidElement(child) && (child.props as { title?: string; disabled?: boolean }).title === 'common.close'
            && (child.props as { disabled?: boolean }).disabled !== true)).toBe(true);
        expect((findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-awaiting-admission')!.props as { accessibilityLiveRegion?: string }).accessibilityLiveRegion).toBe('polite');
        const pendingMenus = screen.tree.findAllByType(DropdownMenu);
        expect(pendingMenus.find((node: any) => node.props?.itemTrigger?.title === 'settingsSession.handoff.workspaceMode.title')?.props.itemTrigger.itemProps.disabled).toBe(true);
        expect(pendingMenus.find((node: any) => node.props?.itemTrigger?.title === 'settingsSession.handoff.directTargetMode.title')?.props.itemTrigger.itemProps.disabled).toBe(true);
        invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', { id: 'another-machine' });
        await screen.update(renderPicker(false));
        const readyStart = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((readyStart!.props as { disabled?: boolean }).disabled).toBe(false);
        await act(async () => (readyStart!.props as { onPress: () => void }).onPress());
        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ targetMachineId: 'machine_target', targetPath: '/home/target/repo' }));
    });

    it('does not hydrate machines after the Account runtime retires', async () => {
        machineListByServerIdState = { [homeA.id]: [] };
        allMachinesState = [];
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        await applyFixtureState();
        await connection!.dispose();
        connection = undefined;
        expect(sync.getCredentials()).toBeNull();

        const screen = await renderScreenBase(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={vi.fn()}
            onResolve={vi.fn()}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);
        await act(async () => {});

        expect(refreshMachinesThrottledMock).not.toHaveBeenCalled();
        expect(screen.tree.findByType(MachineSelector).props.machines).toEqual([]);
        screen.unmount();
    });

    it('keeps a settled empty Machine inventory without a second HTTP census', async () => {
        machineListByServerIdState = { [homeA.id]: [] };
        allMachinesState = [];
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        await applyFixtureState();
        await sync.refreshMachinesThrottled({ force: true });
        const requestStart = home.requests.length;

        const screen = await renderScreenBase(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={vi.fn()}
            onResolve={vi.fn()}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);
        await act(async () => {});
        expect(home.requests.slice(requestStart).filter(request => request.path.startsWith('/v1/machines?'))).toHaveLength(0);

        expect(screen.tree.findByType(MachineSelector).props.machines).toEqual([]);
        screen.unmount();
    });

    it('opens against an aged Machine inventory without a second HTTP census', async () => {
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        await applyFixtureState();
        await sync.refreshMachinesThrottled({ force: true });
        const realNow = Date.now.bind(Date);
        const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 60_000);
        try {
            // The census aged while machines continued to report fresh activity.
            allMachinesState = allMachinesState.map(machine => ({ ...machine, activeAt: Date.now() }));
            machineListByServerIdState = { [homeA.id]: allMachinesState };
            await applyFixtureState();
            const start = home.requests.length;
            const screen = await renderScreenBase(<SessionHandoffPickerModal
                onClose={vi.fn()} setChrome={vi.fn()} onResolve={vi.fn()}
                sessionId="sess_1" sourceMachineId="machine_source" serverId={homeA.id}
            />);
            try {
                await vi.waitFor(() => expect(screen.tree.findByType(MachineSelector).props.machines).toHaveLength(2));
                expect(home.requests.slice(start).filter(request => request.path.split('?')[0] === '/v1/machines')).toHaveLength(0);
            } finally {
                await screen.unmount();
            }
        } finally {
            clock.mockRestore();
        }
    });

    it('returns the selected machine and default handoff options', async () => {
        const onResolve = vi.fn();
        const onClose = vi.fn();
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        let chrome: CustomModalChromeConfig | null = null;
        const setChrome = vi.fn((next: CustomModalChromeConfig | null) => {
            chrome = next;
        });

        let tree!: ReactTestRenderer;
        tree = (await renderScreen(<SessionHandoffPickerModal
                    onClose={onClose}
                    setChrome={setChrome}
                    onResolve={onResolve}
                    sessionId="sess_1"
                    sourceMachineId="machine_source"
                    serverId={homeA.id}
                />)).tree;

        await act(async () => {});

        const machineSelector = tree.findByType(MachineSelector);
        expect(machineSelector.props.testIdPrefix).toBe('session-handoff-machine');
        expect(machineSelector.props.presentation).toBe('dropdown');
        expect(machineSelector.props.showSearch).toBe(true);
        expect(machineSelector.props.dropdownTestID).toBe('session-handoff-machine-dropdown-trigger');
        await act(async () => {
            invokeTestInstanceHandler(machineSelector, 'onSelect', { id: 'machine_target', metadata: { displayName: 'Target machine' } });
            const pathInput = tree.find((node: any) => node.props?.testID === 'path-selection-list:header:input');
            invokeTestInstanceHandler(pathInput, 'onChangeText', '/home/target/happier');
        });

        const modeMenu = tree.findAllByType(DropdownMenu)
            .find((node: any) => node.props?.itemTrigger?.title === 'settingsSession.handoff.workspaceMode.title');
        expect(modeMenu?.props.items.map((item: any) => item.id)).toEqual(['keep_synced', 'copy_once', 'none']);
        expect(tree.findAllByType(DropdownMenu)
            .some((node: any) => node.props?.itemTrigger?.title === 'settingsSession.handoff.targetBootstrap.title')).toBe(false);
        const advanced = tree.find((node: any) => node.props?.testID === 'session-handoff-advanced');
        expect(advanced.props.expanded).toBe(false);

        const footer = requireCardChrome(chrome).footer;
        const startButton = findElementByTestId(footer, 'session-handoff-start');
        expect(startButton).toBeTruthy();
        await act(async () => {
            const onPress = (startButton!.props as { onPress?: () => unknown }).onPress;
            if (typeof onPress !== 'function') {
                throw new Error('expected start button to have an onPress handler');
            }
            await onPress();
        });

        expect(onResolve).toHaveBeenCalledWith({
            targetMachineId: 'machine_target',
            targetMachineLabel: 'Target machine',
            // The names the sheet shows, for the progress dialog's route line. A Session's name is the held row's
            // Home-qualified title (this fixture's row is deliberately the home-relative '~'), not its path basename.
            sessionLabel: '~',
            sourceMachineLabel: 'Source machine',
            targetPath: '/home/target/happier',
            stateTransfer: 'transfer',
            sourceRootPath: '~/projects/happier',
            targetSessionStorageMode: 'persisted',
            workspaceAction: {
                kind: 'copy_once',
                contentPolicy: {
                    v: 1,
                    selection: 'git_worktree',
                    extraIgnorePatterns: [],
                    extraIncludePatterns: ['dist/**'],
                    policyDigest: expect.any(String),
                },
            },
        });
        expect(onClose).not.toHaveBeenCalled();
    });

    it('submits all-files outcome intent from Advanced without bootstrap mechanics', async () => {
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={onResolve}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);

        await act(async () => {
            invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', {
                id: 'machine_target',
                metadata: { displayName: 'Target machine' },
            });
            screen.changeTextByTestId('path-selection-list:header:input', '/home/target/existing');
            invokeTestInstanceHandler(
                screen.tree.find((node: any) => node.props?.testID === 'session-handoff-advanced'),
                'onExpandedChange',
                true,
            );
        });

        const contentSelectionMenu = screen.tree.findAllByType(DropdownMenu)
            .find((node: any) => node.props?.itemTrigger?.title === 'settingsSession.handoff.contentSelection.title');
        await act(async () => {
            invokeTestInstanceHandler(contentSelectionMenu!, 'onSelect', 'all_files');
        });

        const startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        await act(async () => {
            await (startButton!.props as { onPress: () => unknown }).onPress();
        });

        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({
            targetPath: '/home/target/existing',
            workspaceAction: expect.objectContaining({
                kind: 'copy_once',
                contentPolicy: expect.objectContaining({ selection: 'all_files' }),
            }),
        }));
    });

    it.each([
        { isRepo: true, selection: 'git_worktree' },
        { isRepo: false, selection: 'all_files' },
    ])('starts with $selection when the source folder is a Git repository: $isRepo', async ({ isRepo, selection }) => {
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const snapshot = createWritableScmSnapshot();
        await applyFixtureState();
        storage.getState().updateSessionProjectScmSnapshot('sess_1', { ...snapshot, repo: { ...snapshot.repo, isRepo } }, homeA.id);
        const screen = await renderScreenBase(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={onResolve}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);
        await act(async () => {
            invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', {
                id: 'machine_target',
                metadata: { displayName: 'Target machine' },
            });
            screen.changeTextByTestId('path-selection-list:header:input', '/home/target/existing');
        });

        const startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        await act(async () => {
            await (startButton!.props as { onPress: () => unknown }).onPress();
        });

        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({
            workspaceAction: expect.objectContaining({ contentPolicy: expect.objectContaining({ selection }) }),
        }));
    });

    it('copies a private folder once to an enrolled machine even when the default is an ongoing relationship', async () => {
        sessionsByIdState.sess_1.metadata.sessionDirectoryV1 = { v: 1, kind: 'managed' };
        delete sessionsByIdState.sess_1.metadata.externalSessionV1;
        settingsState.sessionHandoffDefaultsV1.workspaceSyncMode = 'keep_synced';
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={onResolve}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);

        await act(async () => {
            invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', {
                id: 'machine_target',
                active: true,
                metadata: { displayName: 'Target machine', homeDir: '/home/target' },
            });
        });

        const startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((startButton?.props as { disabled?: boolean } | undefined)?.disabled).toBe(false);
        await act(async () => {
            await (startButton!.props as { onPress: () => unknown }).onPress();
        });

        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({
            targetMachineId: 'machine_target',
            stateTransfer: 'transfer',
            workspaceAction: expect.objectContaining({
                kind: 'copy_once',
                contentPolicy: expect.objectContaining({ selection: 'all_files', extraIncludePatterns: [] }),
            }),
        }));
        expect(onResolve.mock.calls[0]?.[0]).not.toHaveProperty('targetPath');
        expect(screen.findByTestId('session-handoff-workspace-sync-mode-trigger')).toBeNull();
        expect(screen.findByTestId('session-handoff-transfer-session-data')).toBeNull();
    });

    it('offers creation of the first persistent relationship without seeded settings state', async () => {
        settingsState.sessionHandoffDefaultsV1 = {
            v: 1,
            workspaceSyncMode: 'keep_synced',
            workspaceSyncRelationshipId: null,
            includeIgnoredMode: 'exclude',
            ignoredIncludeGlobs: [],
            directTargetMode: 'convert_to_persisted',
        };
        settingsState.workspaceSyncRelationshipsV1 = [];
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={onResolve}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);

        await act(async () => {
            invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', {
                id: 'machine_target',
                active: true,
                metadata: { displayName: 'Target machine', homeDir: '/home/target' },
            });
            screen.changeTextByTestId('path-selection-list:header:input', '/home/target/happier');
        });

        const startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((startButton?.props as { disabled?: boolean } | undefined)?.disabled).toBe(false);
        await act(async () => {
            await (startButton!.props as { onPress: () => unknown }).onPress();
        });

        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({
            targetMachineId: 'machine_target',
            targetPath: '/home/target/happier',
            workspaceAction: expect.objectContaining({
                kind: 'create_relationship',
                mode: 'keep_synced',
                flushBeforeCommit: true,
            }),
        }));
    });

    it('selects a matching relationship by endpoint names, keeps its mode immutable, and emits its daemon action', async () => {
        settingsState.workspaceRefsV1 = [
            {
                id: 'workspace-source',
                serverId: homeA.id,
                machineId: 'machine_source',
                rootPath: '/Users/tester/projects/happier',
                label: 'Source project',
                createdAtMs: 1,
            },
            {
                id: 'workspace-target',
                serverId: homeA.id,
                machineId: 'machine_target',
                rootPath: '/home/target/happier',
                label: 'Destination project',
                createdAtMs: 1,
            },
            {
                id: 'workspace-other-target',
                serverId: homeA.id,
                machineId: 'machine_target',
                rootPath: '/home/target/other',
                label: 'Other project',
                createdAtMs: 1,
            },
        ];
        const contentPolicyFields = {
            v: 1 as const,
            selection: 'git_worktree' as const,
            extraIgnorePatterns: [],
            extraIncludePatterns: [],
        };
        const contentPolicy = {
            ...contentPolicyFields,
            policyDigest: computeWorkspaceSyncPolicyDigest(contentPolicyFields),
        };
        settingsState.workspaceSyncRelationshipsV1 = [
            {
                v: 1,
                relationshipId: 'relationship-secret',
                controllerMachineId: 'machine_source',
                alphaWorkspaceRefId: 'workspace-source',
                betaWorkspaceRefId: 'workspace-target',
                mode: 'keep_synced',
                contentPolicy,
                enabled: true,
                createdAtMs: 1,
                updatedAtMs: 2,
            },
            {
                v: 1,
                relationshipId: 'relationship-wrong-target',
                controllerMachineId: 'machine_source',
                alphaWorkspaceRefId: 'workspace-source',
                betaWorkspaceRefId: 'workspace-other-target',
                mode: 'mirror_exactly',
                contentPolicy,
                enabled: true,
                createdAtMs: 1,
                updatedAtMs: 2,
            },
        ];
        setWorkspaceSyncStatus({
            serverId: homeA.id,
            controllerMachineId: 'machine_source',
            relationshipId: 'relationship-secret',
        }, {
            relationshipId: 'relationship-secret',
            controllerMachineId: 'machine_source',
            state: 'watching',
            alphaPath: '/Users/tester/projects/happier',
            betaPath: '/home/target/happier',
            mode: 'keep_synced',
            endpointStates: { alpha: { connected: true, scanned: true, scanProblemCount: 0, transitionProblemCount: 0 }, beta: { connected: true, scanned: true, scanProblemCount: 0, transitionProblemCount: 0 } },
            conflictCount: 0,
            lastCycleObservedAtMs: 1,
        });
        setWorkspaceSyncStatus({
            serverId: homeA.id,
            controllerMachineId: 'machine_source',
            relationshipId: 'relationship-wrong-target',
        }, {
            relationshipId: 'relationship-wrong-target',
            controllerMachineId: 'machine_source',
            state: 'watching',
            alphaPath: '/Users/tester/projects/happier',
            betaPath: '/home/target/other',
            mode: 'mirror_exactly',
            endpointStates: { alpha: { connected: true, scanned: true, scanProblemCount: 0, transitionProblemCount: 0 }, beta: { connected: true, scanned: true, scanProblemCount: 0, transitionProblemCount: 0 } },
            conflictCount: 0,
            lastCycleObservedAtMs: 1,
        });

        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={onResolve}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);

        await act(async () => {
            invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', {
                id: 'machine_target',
                active: true,
                metadata: { displayName: 'Target machine', homeDir: '/home/target' },
            });
            screen.changeTextByTestId('path-selection-list:header:input', '/home/target/happier');
        });

        let modeMenu = screen.tree.findAllByType(DropdownMenu)
            .find((node: any) => node.props?.itemTrigger?.title === 'settingsSession.handoff.workspaceMode.title');
        const existingChoice = modeMenu?.props.items.find((item: any) => item.title === 'Source project → Destination project');
        expect(existingChoice).toMatchObject({
            title: 'Source project → Destination project',
            subtitle: 'workspaceSync.mode.keepSynced',
        });
        expect(modeMenu?.props.items.map((item: any) => item.title)).not.toContain('Other project');
        expect(JSON.stringify({ title: existingChoice?.title, subtitle: existingChoice?.subtitle })).not.toContain('relationship-secret');

        await act(async () => {
            invokeTestInstanceHandler(modeMenu!, 'onSelect', existingChoice.id);
        });

        modeMenu = screen.tree.findAllByType(DropdownMenu)
            .find((node: any) => node.props?.selectedId === existingChoice.id);
        expect(modeMenu?.props.itemTrigger).toMatchObject({
            title: 'Source project → Destination project',
            subtitle: 'workspaceSync.mode.keepSynced',
        });
        expect(screen.tree.findAll((node: any) => node.props?.testID === 'session-handoff-advanced')).toHaveLength(0);
        expect(screen.tree.findAllByType(DropdownMenu)
            .some((node: any) => node.props?.itemTrigger?.title === 'settingsSession.handoff.targetBootstrap.title')).toBe(false);

        const startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        await act(async () => {
            await (startButton!.props as { onPress: () => unknown }).onPress();
        });

        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({
            targetMachineId: 'machine_target',
            targetPath: '/home/target/happier',
            workspaceAction: {
                kind: 'relationship',
                relationshipId: 'relationship-secret',
                flushBeforeCommit: true,
            },
        }));
    });

    it('offers the existing linked destination through its hub without exposing route refs in the Action', async () => {
        const policyFields = { v: 1 as const, selection: 'all_files' as const, extraIgnorePatterns: [], extraIncludePatterns: [] };
        const policy = { ...policyFields, policyDigest: computeWorkspaceSyncPolicyDigest(policyFields) };
        settingsState.workspaceRefsV1 = [
            { id: 'source-c', serverId: homeA.id, machineId: 'machine_source', rootPath: '/Users/tester/projects/happier', label: 'Source project', createdAtMs: 1 },
            { id: 'hub-a', serverId: homeA.id, machineId: 'machine_hub', rootPath: '/Users/hub/projects/happier', label: 'Hub project', createdAtMs: 1 },
            { id: 'target-b', serverId: homeA.id, machineId: 'machine_target', rootPath: '/home/target/happier', label: 'Destination project', createdAtMs: 1 },
        ];
        settingsState.workspaceSyncRelationshipsV1 = [
            { v: 1, relationshipId: 'c-a', controllerMachineId: 'machine_hub', alphaWorkspaceRefId: 'hub-a', betaWorkspaceRefId: 'source-c', mode: 'keep_both_in_sync', contentPolicy: policy, enabled: true, createdAtMs: 1, updatedAtMs: 1 },
            { v: 1, relationshipId: 'a-b', controllerMachineId: 'machine_hub', alphaWorkspaceRefId: 'hub-a', betaWorkspaceRefId: 'target-b', mode: 'keep_synced', contentPolicy: policy, enabled: true, createdAtMs: 1, updatedAtMs: 1 },
        ];
        machineListByServerIdState[homeA.id].push({ id: 'machine_hub', active: true, metadata: { displayName: 'Mac Studio' } });
        allMachinesState.push({ id: 'machine_hub', active: true, metadata: { displayName: 'Mac Studio' } });
        const readinessStore = await import('@/sync/domains/sessionHandoff/workspaceSyncEngineReadinessStore');
        readinessStore.applyWorkspaceSyncEngineReadinessEvent({ serverId: homeA.id, machineId: 'machine_hub' }, {
            engine: { state: 'ready' }, carrier: { state: 'ready' },
        });
        const watchStatuses = vi.spyOn(workspaceOps, 'watchWorkspaceSyncStatuses');
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={onResolve}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);
        await act(async () => {
            invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', {
                id: 'machine_target', active: true, metadata: { displayName: 'Target machine', homeDir: '/home/target' },
            });
            screen.changeTextByTestId('path-selection-list:header:input', '/home/target/happier');
        });
        expect(watchStatuses).toHaveBeenCalledTimes(0);
        watchStatuses.mockRestore();
        const menu = screen.tree.findAllByType(DropdownMenu)
            .find((node: any) => node.props?.itemTrigger?.itemProps?.testID === 'session-handoff-workspace-sync-mode-trigger');
        const linkedChoice = menu?.props.items.find((item: any) => item.id === 'linked_workspace');
        expect(linkedChoice).toMatchObject({
            title: 'settingsSession.handoff.workspaceMode.linkedTitle',
            subtitle: 'Source project → Hub project → Destination project',
        });
        await act(async () => invokeTestInstanceHandler(menu!, 'onSelect', 'linked_workspace'));
        expect(screen.tree.findAll((node: any) => node.props?.testID === 'session-handoff-advanced')).toHaveLength(0);
        const start = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((start?.props as { disabled?: boolean } | undefined)?.disabled).toBe(false);
        await act(async () => { await (start!.props as { onPress: () => unknown }).onPress(); });
        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({
            targetMachineId: 'machine_target',
            targetPath: '/home/target/happier',
            workspaceAction: { kind: 'linked_workspace' },
        }));
    });

    it('moves back to the first folder of a one-way link without files, says why, and takes them to another folder', async () => {
        const policyFields = { v: 1 as const, selection: 'all_files' as const, extraIgnorePatterns: [], extraIncludePatterns: [] };
        const policy = { ...policyFields, policyDigest: computeWorkspaceSyncPolicyDigest(policyFields) };
        settingsState.workspaceRefsV1 = [
            { id: 'here', serverId: homeA.id, machineId: 'machine_source', rootPath: '/Users/tester/projects/happier', label: 'Here', createdAtMs: 1 },
            { id: 'first', serverId: homeA.id, machineId: 'machine_target', rootPath: '/home/target/happier', label: 'First', createdAtMs: 1 },
        ];
        settingsState.workspaceSyncRelationshipsV1 = [
            { v: 1, relationshipId: 'first-here', controllerMachineId: 'machine_target', alphaWorkspaceRefId: 'first', betaWorkspaceRefId: 'here', mode: 'keep_synced', contentPolicy: policy, enabled: true, createdAtMs: 1, updatedAtMs: 1 },
        ];
        settingsState.sessionHandoffDefaultsV1 = { v: 1, workspaceSyncMode: 'copy_once', workspaceSyncRelationshipId: null,
            includeIgnoredMode: 'exclude', ignoredIncludeGlobs: [], directTargetMode: 'convert_to_persisted' };
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={onResolve}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);
        const choose = async (path: string) => {
            await act(async () => {
                invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', {
                    id: 'machine_target', active: true, metadata: { displayName: 'Target machine', homeDir: '/home/target' },
                });
                screen.changeTextByTestId('path-selection-list:header:input', path);
            });
            return screen.tree.findAllByType(DropdownMenu)
                .find((node: any) => node.props?.itemTrigger?.itemProps?.testID === 'session-handoff-workspace-sync-mode-trigger')!;
        };
        const start = async () => {
            const button = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start')!;
            expect((button.props as { disabled?: boolean }).disabled).toBe(false);
            await act(async () => { await (button.props as { onPress: () => unknown }).onPress(); });
        };

        const back = await choose('/home/target/happier');
        expect(back.props.selectedId).toBe('none');
        expect(back.props.itemTrigger).toMatchObject({ subtitle: 'settingsSession.handoff.workspaceMode.linkedOtherDirection', itemProps: { disabled: true } });
        expect(screen.tree.findAll((node: any) => node.props?.testID === 'session-handoff-advanced')).toHaveLength(0);
        await start();
        expect(onResolve).toHaveBeenLastCalledWith(expect.objectContaining({ targetPath: '/home/target/happier',
            stateTransfer: 'transfer', workspaceAction: { kind: 'none' } }));

        const elsewhere = await choose('/home/target/other');
        expect(elsewhere.props.selectedId).toBe('copy_once');
        await start();
        expect(onResolve).toHaveBeenLastCalledWith(expect.objectContaining({ targetPath: '/home/target/other',
            workspaceAction: expect.objectContaining({ kind: 'copy_once' }) }));
    });

    it('keeps persistent policy controls enabled and blocks an invalid target path before resolving', async () => {
        settingsState.sessionHandoffDefaultsV1 = {
            v: 1,
            workspaceSyncMode: 'mirror_exactly',
            workspaceSyncRelationshipId: null,
            includeIgnoredMode: 'exclude',
            ignoredIncludeGlobs: [],
            directTargetMode: 'convert_to_persisted',
        };
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={onResolve}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);

        await act(async () => {
            invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', {
                id: 'machine_target',
                active: true,
                metadata: { displayName: 'Target machine', homeDir: '/home/target' },
            });
            screen.changeTextByTestId('path-selection-list:header:input', '/');
        });

        const policyMenu = screen.tree.findAllByType(DropdownMenu)
            .find((node: any) => node.props?.itemTrigger?.title === 'settingsSession.handoff.includeIgnoredMode.title');
        expect(policyMenu?.props.itemTrigger.itemProps.disabled).toBe(false);

        let startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((startButton?.props as { disabled?: boolean } | undefined)?.disabled).toBe(true);
        await act(async () => {
            await (startButton!.props as { onPress: () => unknown }).onPress();
        });
        expect(onResolve).not.toHaveBeenCalled();

        await act(async () => {
            screen.changeTextByTestId('path-selection-list:header:input', '/home/target/repo');
        });
        startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((startButton?.props as { disabled?: boolean } | undefined)?.disabled).toBe(false);
    });

    it('reuses the editable recent-path picker and opens its browser only on Browse', async () => {
        const onResolve = vi.fn();
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        let chrome: CustomModalChromeConfig | null = null;
        const setChrome = vi.fn((next: CustomModalChromeConfig | null) => {
            chrome = next;
        });

        machineListByServerIdState[homeA.id][0]!.metadata.homeDir = '/home/target';
        allMachinesState[0]!.metadata.homeDir = '/home/target';
        storage.getState().applyAuthoringMemory({ recentMachinePaths: [{
            machineId: 'machine_target',
            path: '/home/target/recent-project',
        }] });

        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={setChrome}
            onResolve={onResolve}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);

        await act(async () => {
            invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', {
                id: 'machine_target',
                active: true,
                activeAt: Date.now(),
                metadata: {
                    displayName: 'Target machine',
                    host: 'target.local',
                    homeDir: '/home/target',
                },
            });
        });

        expect(screen.findByTestId('path-selection-list:header:input')).not.toBeNull();
        expect(screen.findByTestId('path-selection-list:path-root:option:recent:/home/target/recent-project')).not.toBeNull();
        await act(async () => {
            screen.changeTextByTestId('path-selection-list:header:input', '/home/target/pasted-project');
        });
        modalMock.spies.show.mockImplementationOnce(config => {
            (config.props as { onResolve: (path: string) => void }).onResolve('/home/target/browser-project');
            return 'browser-modal';
        });
        await screen.pressByTestIdAsync('path-selection-list:open-tree-browser');
        await act(async () => {
            await vi.waitFor(() => expect(modalMock.spies.show).toHaveBeenCalledWith(expect.objectContaining({ props: expect.objectContaining({
                machineId: 'machine_target',
                serverId: homeA.id,
                initialPath: '/home/target/pasted-project',
            }) })));
        });

        const startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        await act(async () => {
            await (startButton!.props as { onPress: () => unknown }).onPress();
        });
        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({
            targetMachineId: 'machine_target',
            targetPath: '/home/target/browser-project',
        }));
    });

    it('offers direct target handling for released directSessionV1 metadata', async () => {
        const releasedDirectSessionV1 = {
            v: 1,
            providerId: 'claude',
            machineId: 'machine_source',
            remoteSessionId: 'claude_session_1',
            source: { kind: 'claudeConfig', configDir: '/Users/tester/.claude' },
        };
        sessionsByIdState = {
            sess_1: {
                id: 'sess_1',
                metadata: {
                    flavor: 'claude',
                    machineId: 'machine_source',
                    path: '~/projects/happier',
                    homeDir: '/Users/tester',
                    directSessionV1: releasedDirectSessionV1,
                },
            },
        };
        sessionsState = [{
            id: 'sess_1',
            metadata: {
                flavor: 'claude',
                machineId: 'machine_source',
                path: '~/projects/happier',
                homeDir: '/Users/tester',
                directSessionV1: releasedDirectSessionV1,
            },
        }];

        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const rendered = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            onResolve={vi.fn()}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);

        const directModeMenu = rendered.tree
            .findAllByType(DropdownMenu)
            .find((node: any) => node.props?.itemTrigger?.title === 'settingsSession.handoff.directTargetMode.title');
        expect(directModeMenu).toBeTruthy();
    });

    it('selects the canonical none action without exposing copy policy controls', async () => {
        const onResolve = vi.fn();
        const onClose = vi.fn();
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        let chrome: CustomModalChromeConfig | null = null;
        const setChrome = vi.fn((next: CustomModalChromeConfig | null) => {
            chrome = next;
        });

        let tree!: ReactTestRenderer;
        tree = (await renderScreen(<SessionHandoffPickerModal
                    onClose={onClose}
                    setChrome={setChrome}
                    onResolve={onResolve}
                    sessionId="sess_1"
                    sourceMachineId="machine_source"
                    serverId={homeA.id}
                />)).tree;

        await act(async () => {});

        const machineSelector = tree.findByType(MachineSelector);
        await act(async () => {
            invokeTestInstanceHandler(machineSelector, 'onSelect', { id: 'machine_target', metadata: { displayName: 'Target machine' } });
        });

        const modeMenu = tree.findAllByType(DropdownMenu)
            .find((node: any) => node.props?.itemTrigger?.title === 'settingsSession.handoff.workspaceMode.title');
        expect(modeMenu?.props.selectedId).toBe('copy_once');

        await act(async () => {
            invokeTestInstanceHandler(modeMenu!, 'onSelect', 'none');
        });

        const advanced = tree.find((node: any) => node.props?.testID === 'session-handoff-advanced');
        expect(advanced.props.expanded).toBe(false);
        const targetBootstrapMenu = tree.findAllByType(DropdownMenu)
            .find((node: any) => node.props?.itemTrigger?.title === 'settingsSession.handoff.targetBootstrap.title');
        expect(targetBootstrapMenu).toBeUndefined();

        const footer = requireCardChrome(chrome).footer;
        const startButton = findElementByTestId(footer, 'session-handoff-start');
        await act(async () => {
            const onPress = (startButton!.props as { onPress?: () => unknown }).onPress;
            if (typeof onPress !== 'function') {
                throw new Error('expected start button to have an onPress handler');
            }
            await onPress();
        });

        expect(onResolve).toHaveBeenCalledWith({
            targetMachineId: 'machine_target',
            targetMachineLabel: 'Target machine',
            // The names the sheet shows, for the progress dialog's route line. A Session's name is the held row's
            // Home-qualified title (this fixture's row is deliberately the home-relative '~'), not its path basename.
            sessionLabel: '~',
            sourceMachineLabel: 'Source machine',
            sourceRootPath: '~/projects/happier',
            targetSessionStorageMode: 'persisted',
            stateTransfer: 'transfer',
            workspaceAction: { kind: 'none' },
        });
        expect(onClose).not.toHaveBeenCalled();
    });

    it('blocks a canonical workspace operation at the machine home while keeping none available', async () => {
        sessionsByIdState = {
            sess_1: {
                id: 'sess_1',
                metadata: {
                    flavor: 'claude',
                    machineId: 'machine_source',
                    path: '/Users/tester',
                    homeDir: '/Users/tester',
                    externalSessionV1: {
                        v: 1,
                        agentId: 'claude',
                        machineId: 'machine_source',
                        remoteSessionId: 'claude_session_1',
                        source: { kind: 'claudeConfig', configDir: '/Users/tester/.claude' },
                    },
                },
            },
        };
        sessionsState = [
            {
                id: 'sess_1',
                metadata: {
                    flavor: 'claude',
                    machineId: 'machine_source',
                    path: '/Users/tester',
                    homeDir: '/Users/tester',
                    externalSessionV1: {
                        v: 1,
                        agentId: 'claude',
                        machineId: 'machine_source',
                        remoteSessionId: 'claude_session_1',
                        source: { kind: 'claudeConfig', configDir: '/Users/tester/.claude' },
                    },
                },
            },
        ];
        const onResolve = vi.fn();
        const onClose = vi.fn();
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        let chrome: CustomModalChromeConfig | null = null;
        const setChrome = vi.fn((next: CustomModalChromeConfig | null) => {
            chrome = next;
        });

        let tree!: ReactTestRenderer;
        tree = (await renderScreen(<SessionHandoffPickerModal
                    onClose={onClose}
                    setChrome={setChrome}
                    onResolve={onResolve}
                    sessionId="sess_1"
                    sourceMachineId="machine_source"
                    serverId={homeA.id}
                />)).tree;

        const machineSelector = tree.findByType(MachineSelector);
        await act(async () => {
            invokeTestInstanceHandler(machineSelector, 'onSelect', { id: 'machine_target', metadata: { displayName: 'Target machine' } });
        });

        let startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((startButton?.props as { disabled?: boolean } | undefined)?.disabled).toBe(true);

        const modeMenu = tree.findAllByType(DropdownMenu)
            .find((node: any) => node.props?.itemTrigger?.title === 'settingsSession.handoff.workspaceMode.title');
        expect(modeMenu?.props.selectedId).toBe('copy_once');
        await act(async () => {
            invokeTestInstanceHandler(modeMenu!, 'onSelect', 'none');
        });
        startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((startButton?.props as { disabled?: boolean } | undefined)?.disabled).toBe(false);

        await act(async () => {
            await (startButton!.props as { onPress: () => unknown }).onPress();
        });
        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({
            workspaceAction: { kind: 'none' },
        }));
    });

    it('falls back to current session machineId when sourceMachineId prop is missing', async () => {
        sessionsByIdState = {
            sess_1: {
                id: 'sess_1',
                metadata: {
                    flavor: 'claude',
                    machineId: 'machine_source',
                    path: '/Users/tester',
                },
            },
        };
        sessionsState = [
            {
                id: 'sess_1',
                metadata: {
                    flavor: 'claude',
                    machineId: 'machine_source',
                    path: '/Users/tester',
                },
            },
        ];
        machineListByServerIdState = {
            [homeA.id]: [
                { id: 'machine_source', active: true, activeAt: Date.now(), metadata: { displayName: 'Source machine', host: 'source.local', homeDir: '/Users/tester' } },
                { id: 'machine_target', metadata: { displayName: 'Target machine', host: 'target.local' } },
            ],
        };
        allMachinesState = [
            { id: 'machine_source', active: true, activeAt: Date.now(), metadata: { displayName: 'Source machine', host: 'source.local', homeDir: '/Users/tester' } },
            { id: 'machine_target', metadata: { displayName: 'Target machine', host: 'target.local' } },
        ];

        const onResolve = vi.fn();
        const onClose = vi.fn();
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');

        let tree!: ReactTestRenderer;
        tree = (await renderScreen(<SessionHandoffPickerModal
                    onClose={onClose}
                    onResolve={onResolve}
                    sessionId="sess_1"
                    serverId={homeA.id}
                />)).tree;

        const machineSelector = tree.findByType(MachineSelector);
        expect(machineSelector.props.machines).toMatchObject([
            { id: 'machine_source', metadata: { displayName: 'Source machine', host: 'source.local' } },
            { id: 'machine_target', metadata: { displayName: 'Target machine', host: 'target.local' } },
        ]);
    });

    it('keeps both machines selectable when the sourceMachineId prop differs from the current session', async () => {
        sessionsByIdState = {
            sess_1: {
                id: 'sess_1',
                metadata: {
                    flavor: 'claude',
                    machineId: 'machine_source',
                    path: '/Users/tester/repo',
                },
            },
        };
        sessionsState = [
            {
                id: 'sess_1',
                metadata: {
                    flavor: 'claude',
                    machineId: 'machine_source',
                    path: '/Users/tester/repo',
                },
            },
        ];
        machineListByServerIdState = {
            [homeA.id]: [
                { id: 'machine_source', active: true, activeAt: Date.now(), metadata: { displayName: 'Source machine', host: 'source.local', homeDir: '/Users/tester' } },
                { id: 'machine_target', metadata: { displayName: 'Target machine', host: 'target.local' } },
            ],
        };
        allMachinesState = [
            { id: 'machine_source', active: true, activeAt: Date.now(), metadata: { displayName: 'Source machine', host: 'source.local', homeDir: '/Users/tester' } },
            { id: 'machine_target', metadata: { displayName: 'Target machine', host: 'target.local' } },
        ];

        const onResolve = vi.fn();
        const onClose = vi.fn();
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');

        const tree = (await renderScreen(<SessionHandoffPickerModal
                    onClose={onClose}
                    onResolve={onResolve}
                    sessionId="sess_1"
                    sourceMachineId="machine_target"
                    serverId={homeA.id}
                />)).tree;

        const machineSelector = tree.findByType(MachineSelector);
        expect(machineSelector.props.machines).toMatchObject([
            { id: 'machine_source', metadata: { displayName: 'Source machine', host: 'source.local' } },
            { id: 'machine_target', metadata: { displayName: 'Target machine', host: 'target.local' } },
        ]);
    });

    it('uses only the session Home machine inventory when another Home is focused', async () => {
        settingsState.sessionHandoffDefaultsV1.workspaceSyncMode = 'none';
        activeServerIdState = homeB.id;
        machineListByServerIdState = {
            [homeA.id]: [
                createMachineFixture({ id: 'machine_source', active: true, activeAt: Date.now(), metadata: { ...createMachineFixture().metadata!, displayName: 'A source', homeDir: '/Users/tester' } }),
                createMachineFixture({ id: 'machine_shared', activeAt: Date.now(), metadata: { ...createMachineFixture().metadata!, displayName: 'A target' } }),
            ],
            [homeB.id]: [
                createMachineFixture({ id: 'machine_shared', activeAt: Date.now(), metadata: { ...createMachineFixture().metadata!, displayName: 'B collision' } }),
                createMachineFixture({ id: 'machine_b_only', activeAt: Date.now(), metadata: { ...createMachineFixture().metadata!, displayName: 'B only' } }),
            ],
        };
        allMachinesState = machineListByServerIdState[homeB.id];
        const { recordMachineRequestFailed, recordMachineRequestSucceeded } = await import('@/sync/domains/machines/reachability/machineReachability');
        recordMachineRequestFailed({ serverId: homeB.id, accountId: 'account-b', machineId: 'machine_shared' });
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;

        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            onResolve={onResolve}
            setChrome={next => { chrome = next; }}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);

        expect(screen.tree.findByType(MachineSelector).props.machines).toMatchObject([
            { id: 'machine_source', metadata: { displayName: 'A source' } },
            { id: 'machine_shared', metadata: { displayName: 'A target' } },
        ]);
        await screen.pressByTestIdAsync('session-handoff-machine-dropdown-trigger');
        await vi.waitFor(() => expect(screen.findByTestId('new-session-machine-list')).not.toBeNull());
        expect(screen.findByTestId('session-handoff-machine-option:machine_b_only')).toBeNull();
        await screen.pressByTestIdAsync('session-handoff-machine-option:machine_shared');
        await act(async () => { screen.changeTextByTestId('path-selection-list:header:input', '/target/happier'); });
        const start = () => findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start') as React.ReactElement<{ disabled: boolean; onPress: () => void }>;
        await vi.waitFor(() => expect(start().props.disabled).toBe(false));
        await act(async () => { recordMachineRequestFailed({ serverId: homeA.id, accountId: 'account-b', machineId: 'machine_shared' }); });
        expect(start().props.disabled).toBe(false);
        await act(async () => { recordMachineRequestFailed({ serverId: homeA.id, accountId: 'account-a', machineId: 'machine_shared' }); });
        expect(start().props.disabled).toBe(true);
        await act(async () => { start().props.onPress(); });
        expect(onResolve).not.toHaveBeenCalled();
        await act(async () => { recordMachineRequestSucceeded({ serverId: homeA.id, accountId: 'account-a', machineId: 'machine_shared' }); });
        expect(start().props.disabled).toBe(false);
        await act(async () => { recordMachineRequestFailed({ serverId: homeA.id, accountId: 'account-a', machineId: 'machine_source' }); });
        // The unreachable source replaces the form with its one message; the choices made so far are kept.
        expect(findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start')).toBeNull();
        expect(screen.tree.findAllByProps({ testID: 'session-handoff-retained-history' }).length).toBeGreaterThan(0);
        await act(async () => { recordMachineRequestSucceeded({ serverId: homeA.id, accountId: 'account-a', machineId: 'machine_source' }); });
        expect(start().props.disabled).toBe(false);
        await act(async () => { start().props.onPress(); });
        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ targetMachineId: 'machine_shared' }));
    });

    it('rejects a previously enabled submission after its exact Home credential retires', async () => {
        settingsState.sessionHandoffDefaultsV1.workspaceSyncMode = 'none';
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal onClose={vi.fn()}
            setChrome={next => { chrome = next; }} onResolve={onResolve} sessionId="sess_1" serverId={homeA.id} />);
        await act(async () => { invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', allMachinesState[0]); });
        await act(async () => { screen.changeTextByTestId('path-selection-list:header:input', '/target/happier'); });
        const start = () => findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start') as React.ReactElement<{ disabled: boolean; onPress: () => void }>;
        await vi.waitFor(() => expect(start().props.disabled).toBe(false));
        const admittedSubmit = start().props.onPress;
        await act(async () => { await home.switchAccount(homeA.id, 'replacement-account'); });
        await act(async () => { admittedSubmit(); });
        expect(onResolve).not.toHaveBeenCalled();
    });

    it('does not start when the selected machine is structurally offline', async () => {
        machineListByServerIdState = {
            [homeA.id]: [
                {
                    id: 'machine_target',
                    active: false,
                    activeAt: 0,
                    metadata: { displayName: 'Target machine', host: 'target.local' },
                },
            ],
        };
        allMachinesState = machineListByServerIdState[homeA.id];
        const onResolve = vi.fn();
        const onClose = vi.fn();
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        let chrome: CustomModalChromeConfig | null = null;
        const setChrome = vi.fn((next: CustomModalChromeConfig | null) => {
            chrome = next;
        });

        const tree = (await renderScreen(<SessionHandoffPickerModal
                    onClose={onClose}
                    setChrome={setChrome}
                    onResolve={onResolve}
                    sessionId="sess_1"
                    sourceMachineId="machine_source"
                    serverId={homeA.id}
                />)).tree;

        const machineSelector = tree.findByType(MachineSelector);
        await act(async () => {
            invokeTestInstanceHandler(machineSelector, 'onSelect', { id: 'machine_target', metadata: { displayName: 'Target machine' } });
        });

        const footer = requireCardChrome(chrome).footer;
        const startButton = findElementByTestId(footer, 'session-handoff-start');
        const startButtonProps = startButton?.props as { disabled?: boolean; onPress?: () => unknown } | undefined;
        expect(startButtonProps?.disabled).toBe(true);

        await act(async () => {
            const onPress = startButtonProps?.onPress;
            if (typeof onPress !== 'function') {
                throw new Error('expected start button to have an onPress handler');
            }
            await onPress();
        });

        expect(onResolve).not.toHaveBeenCalled();
    });

    it('falls back to the active machine record when the server-scoped list lags behind', async () => {
        machineListByServerIdState = {
            [homeA.id]: [
                { id: 'machine_source', active: true, activeAt: Date.now(), metadata: { displayName: 'Source machine', host: 'source.local' } },
            ],
        };
        allMachinesState = [
            { id: 'machine_source', active: true, activeAt: Date.now(), metadata: { displayName: 'Source machine', host: 'source.local' } },
            { id: 'machine_target', metadata: { displayName: 'Target machine', host: 'target.local' } },
        ];

        const onResolve = vi.fn();
        const onClose = vi.fn();
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');

        await applyFixtureState();
        storage.setState(state => ({ machineListStatusByServerId: {
            ...state.machineListStatusByServerId, [homeA.id]: 'loading',
        } }));
        let tree!: ReactTestRenderer;
        tree = (await renderScreenBase(<SessionHandoffPickerModal
                    onClose={onClose}
                    onResolve={onResolve}
                    sessionId="sess_1"
                    sourceMachineId="machine_source"
                    serverId={homeA.id}
                />)).tree;

        const machineSelector = tree.findByType(MachineSelector);
        expect(machineSelector.props.machines).toMatchObject([
            { id: 'machine_source', metadata: { displayName: 'Source machine', host: 'source.local' } },
            { id: 'machine_target', metadata: { displayName: 'Target machine', host: 'target.local' } },
        ]);
    });

    it('keeps cached machine rows without another refresh when device credentials hydrate after mount', async () => {
        const onResolve = vi.fn();
        const onClose = vi.fn();
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');

        const picker = <SessionHandoffPickerModal
            onClose={onClose}
            onResolve={onResolve}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />;
        const screen = await renderScreen(<InjectedAuthProvider credentials={null}>{picker}</InjectedAuthProvider>);

        await act(async () => {});
        expect(refreshMachinesThrottledMock).not.toHaveBeenCalled();
        expect(screen.tree.findByType(MachineSelector).props.machines).toMatchObject([{ id: 'machine_target' }, { id: 'machine_source' }]);

        // Auth context hydration does not disconnect/reinitialize the Account's Sync owner.
        // switchAccount exercises that separate lifecycle and legitimately clears its machine cache.
        const credentials = sync.getCredentials();
        expect(credentials).not.toBeNull();
        await screen.update(<InjectedAuthProvider credentials={credentials}>{picker}</InjectedAuthProvider>);

        expect(refreshMachinesThrottledMock).not.toHaveBeenCalled();
        expect(screen.tree.findByType(MachineSelector).props.machines).toMatchObject([{ id: 'machine_target' }, { id: 'machine_source' }]);
    });

    it('renders a second online machine from the authoritative machine storage update', async () => {
        machineListByServerIdState = {
            [homeA.id]: [
                { id: 'machine_source', active: true, activeAt: Date.now(), metadata: { displayName: 'Source machine', host: 'source.local' } },
            ],
        };
        allMachinesState = [
            { id: 'machine_source', active: true, activeAt: Date.now(), metadata: { displayName: 'Source machine', host: 'source.local' } },
        ];

        const onResolve = vi.fn();
        const onClose = vi.fn();
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const renderModal = () => (
            <SessionHandoffPickerModal
                onClose={onClose}
                onResolve={onResolve}
                sessionId="sess_1"
                sourceMachineId="machine_source"
                serverId={homeA.id}
            />
        );

        let tree!: ReactTestRenderer;
        tree = (await renderScreen(renderModal())).tree;

        await act(async () => {});

        machineListByServerIdState = {
            [homeA.id]: [
                { id: 'machine_source', active: true, activeAt: Date.now(), metadata: { displayName: 'Source machine', host: 'source.local' } },
                { id: 'machine_target', metadata: { displayName: 'Target machine', host: 'target.local' } },
            ],
        };
        allMachinesState = machineListByServerIdState[homeA.id];
        await act(async () => {
            await applyFixtureState();
        });
        await act(async () => {});

        const machineSelector = tree.findByType(MachineSelector);
        expect(machineSelector.props.machines.map((machine: any) => machine.id)).toEqual(['machine_source', 'machine_target']);
    });

    it('explains the disabled start state with the exact next step instead of an inert button', async () => {
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={vi.fn()}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);
        await act(async () => {});

        const startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((startButton!.props as { disabled?: boolean }).disabled).toBe(true);
        expect((startButton!.props as { accessibilityHint?: string }).accessibilityHint)
            .toBe('workspaceSync.start.blocked.targetMachine');
        const reason = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start-blocked-reason');
        expect((reason!.props as { children?: unknown }).children).toBe('workspaceSync.start.blocked.targetMachine');
        expect((reason!.props as { accessibilityLiveRegion?: string }).accessibilityLiveRegion).toBe('polite');
        screen.unmount();
    });

    it('uses daemon-state readiness and reports the exact projected engine failure', async () => {
        const { applyWorkspaceSyncEngineReadinessEvent, resetWorkspaceSyncEngineReadinessStoreForTests } = await import(
            '@/sync/domains/sessionHandoff/workspaceSyncEngineReadinessStore'
        );
        resetWorkspaceSyncEngineReadinessStoreForTests();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={vi.fn()}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);

        await act(async () => {
            invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', {
                id: 'machine_target',
                metadata: { displayName: 'Target machine' },
            });
        });
        await act(async () => {
            const pathInput = screen.tree.find((node: any) => node.props?.testID === 'path-selection-list:header:input');
            invokeTestInstanceHandler(pathInput, 'onChangeText', '/home/target/happier');
        });
        await act(async () => {});

        expect(listWorkspaceSyncStatusesMock).not.toHaveBeenCalled();
        let startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((startButton!.props as { disabled?: boolean }).disabled).toBe(true);
        expect((startButton!.props as { accessibilityHint?: string }).accessibilityHint)
            .toBe('workspaceSync.engine.checking');

        await act(async () => {
            applyWorkspaceSyncEngineReadinessEvent({ serverId: homeA.id, machineId: 'machine_source' }, {
                engine: { state: 'ready' },
                carrier: { state: 'ready' },
            });
            applyWorkspaceSyncEngineReadinessEvent({ serverId: homeA.id, machineId: 'machine_target' }, {
                engine: { state: 'unavailable', errorCode: 'engine_unavailable' },
                carrier: { state: 'ready' },
            });
        });

        startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((startButton!.props as { disabled?: boolean }).disabled).toBe(true);
        expect((startButton!.props as { accessibilityHint?: string }).accessibilityHint)
            .toBe('workspaceSync.error.componentUnavailable');
        screen.unmount();
    });

    it('keeps an unavailable source from moving: one message and the step that works, never a form that cannot succeed', async () => {
        settingsState.sessionHandoffDefaultsV1 = { v: 1, workspaceSyncMode: 'none', includeIgnoredMode: 'exclude', ignoredIncludeGlobs: [], directTargetMode: 'keep_direct' };
        // The source is listed but offline (it went away after the menu let the sheet open).
        allMachinesState = allMachinesState.map(machine => machine.id === 'machine_source'
            ? createMachineFixture({ ...machine, active: false, activeAt: 0 }) : machine);
        machineListByServerIdState[homeA.id] = allMachinesState;
        let chrome: CustomModalChromeConfig | null = null;
        const onResolve = vi.fn();
        const onClose = vi.fn();
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={onClose} setChrome={next => { chrome = next; }} onResolve={onResolve}
            sessionId="sess_1" sourceMachineId="machine_source" serverId={homeA.id}
        />);
        expect(screen.findByTestId('session-handoff-retained-history')).toBeTruthy();
        expect(screen.getTextContent()).toContain('machineRequester.resumeElsewhere');
        // No machine row to pick, no Hand off to press, and the footer doesn't repeat the message.
        expect(screen.tree.findAllByType(MachineSelector)).toHaveLength(0);
        const footer = requireCardChrome(chrome).footer;
        expect(findElementByTestId(footer, 'session-handoff-start')).toBeNull();
        expect(findElementByTestId(footer, 'session-handoff-start-blocked-reason')).toBeNull();
        // Continuing from the retained history on another machine leaves the sheet without a handoff.
        await screen.pressByTestIdAsync('session-handoff-retained-history:continue');
        await vi.waitFor(() => expect(onResolve).toHaveBeenCalledWith(null));
        expect(onClose).toHaveBeenCalled();
        await screen.unmount();
    });

    describe('with another person\u2019s computer', () => {
        const access = { role: 'manage' as const, resourceMode: 'plain' as const, accessState: 'ready' as const, custodian: { accountId: 'account-b', displayName: 'Ben' } };
        const shareMachine = (id: string, change: Partial<Machine> = {}) => {
            allMachinesState = allMachinesState.map(machine => createMachineFixture({ ...machine, ...(machine.id === id ? { access, ...change } : {}) }));
            machineListByServerIdState[homeA.id] = allMachinesState;
        };
        const open = async () => {
            let chrome: CustomModalChromeConfig | null = null;
            const onResolve = vi.fn();
            const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
            const screen = await renderScreen(<SessionHandoffPickerModal onClose={vi.fn()} setChrome={next => { chrome = next; }} onResolve={onResolve}
                sessionId="sess_1" serverId={homeA.id} />);
            const choose = async (id: string) => {
                await act(async () => { invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', allMachinesState.find(machine => machine.id === id)); });
                await act(async () => { screen.changeTextByTestId('path-selection-list:header:input', '/home/there/happier'); });
            };
            const start = async () => {
                const button = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start') as React.ReactElement<{ onPress: () => void }>;
                await act(async () => { button.props.onPress(); });
            };
            return { screen, onResolve, choose, start };
        };
        beforeEach(() => {
            const metadata = { flavor: 'claude', machineId: 'machine_source', path: '~/projects/happier', homeDir: '/Users/tester' };
            sessionsByIdState = { sess_1: { id: 'sess_1', encryptionMode: 'e2ee', metadata } };
            sessionsState = [{ id: 'sess_1', encryptionMode: 'e2ee', metadata }];
        });

        it('says before the move that the Agent goes on from a recap, and offers only what this move does', async () => {
            shareMachine('machine_target');
            const { screen, onResolve, choose, start } = await open();
            expect(screen.findByTestId('session-handoff-goes-on-from-recap')).toBeNull();
            await choose('machine_target');
            expect(screen.findByTestId('session-handoff-goes-on-from-recap')).toBeTruthy();
            expect(screen.findByTestId('session-handoff-transfer-session-data')).toBeNull();
            expect(screen.findByTestId('session-handoff-workspace-sync-mode-trigger')).toBeNull();
            await start();
            expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ targetMachineId: 'machine_target', targetPath: '/home/there/happier',
                stateTransfer: 'transfer', workspaceAction: { kind: 'none' } }));
            await screen.unmount();
        });

        it('says the same on the way back, also while the other computer is away', async () => {
            shareMachine('machine_source', { active: false, activeAt: 0 });
            const { screen, onResolve, choose, start } = await open();
            expect(screen.findByTestId('session-handoff-retained-history')).toBeNull();
            await choose('machine_target');
            expect(screen.findByTestId('session-handoff-goes-on-from-recap')).toBeTruthy();
            await start();
            expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({ targetMachineId: 'machine_target', workspaceAction: { kind: 'none' } }));
            await screen.unmount();
        });

        it('keeps the usual choices for a Session that is not encrypted', async () => {
            shareMachine('machine_target');
            sessionsByIdState.sess_1.encryptionMode = 'plain';
            sessionsState[0].encryptionMode = 'plain';
            const { screen, choose } = await open();
            await choose('machine_target');
            expect(screen.findByTestId('session-handoff-goes-on-from-recap')).toBeNull();
            expect(screen.findByTestId('session-handoff-transfer-session-data')).toBeTruthy();
            await screen.unmount();
        });
    });

    it('never probes the engine when the chosen workspace action does not need it', async () => {
        settingsState.sessionHandoffDefaultsV1 = {
            v: 1,
            workspaceSyncMode: 'none',
            includeIgnoredMode: 'exclude',
            ignoredIncludeGlobs: [],
            directTargetMode: 'keep_direct',
        };
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal
            onClose={vi.fn()}
            setChrome={(next) => { chrome = next; }}
            onResolve={vi.fn()}
            sessionId="sess_1"
            sourceMachineId="machine_source"
            serverId={homeA.id}
        />);

        await act(async () => {
            invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', {
                id: 'machine_target',
                metadata: { displayName: 'Target machine' },
            });
        });
        await act(async () => {});

        expect(listWorkspaceSyncStatusesMock).not.toHaveBeenCalled();
        const startButton = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start');
        expect((startButton!.props as { disabled?: boolean }).disabled).toBe(false);
        expect(findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start-blocked-reason')).toBeNull();
        screen.unmount();
    });

    // After the lazy-load checks: opening the machine list loads the managed offers' modules.
    it('sends the same private-folder copy policy when creating the receiving machine', async () => {
        sessionsByIdState.sess_1.metadata.sessionDirectoryV1 = { v: 1, kind: 'managed' };
        delete sessionsByIdState.sess_1.metadata.externalSessionV1;
        const controller = { machineId: 'machine_source', installationId: 'installation' };
        const launch = { provider: { pluginId: 'custom.compute', localId: 'native' }, schemaVersion: 1, name: 'New guest', choices: {} };
        const retention = { kind: 'until-delete' as const };
        const draft = createManagedMachineSelectionDraft({
            selection: { kind: 'one-off', homeId: homeA.id, launch, controller, retention, wakeOnAcceptedMessage: false },
            receipt: {
                launch, controller, retention, wakeOnAcceptedMessage: false, optionStatus: 'current', prerequisites: [],
                billing: { location: 'local', stoppedBilling: 'not-billed' }, retentionCapabilities: { supportedIntents: ['delete'] },
            },
        });
        const onResolve = vi.fn();
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const { NewSessionMachineSelectionContent } = await import('@/components/sessions/new/components/NewSessionMachineSelectionContent');
        const screen = await renderScreen(<SessionHandoffPickerModal onClose={vi.fn()} setChrome={next => { chrome = next; }}
            onResolve={onResolve} sessionId="sess_1" sourceMachineId="machine_source" serverId={homeA.id} />);
        await screen.pressByTestIdAsync('session-handoff-machine-dropdown-trigger');
        await vi.waitFor(() => expect(screen.findByTestId('new-session-machine-list')).not.toBeNull());
        await act(async () => { invokeTestInstanceHandler(screen.findByType(NewSessionMachineSelectionContent), 'onSelectManagedMachine', draft); });
        const start = findElementByTestId(requireCardChrome(chrome).footer, 'session-handoff-start') as React.ReactElement<{ disabled: boolean; onPress: () => void }>;
        expect(start.props.disabled).toBe(false);
        await act(async () => { start.props.onPress(); });
        expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({
            managedTarget: expect.objectContaining({ draft }),
            stateTransfer: 'transfer',
            workspaceAction: expect.objectContaining({
                kind: 'copy_once',
                contentPolicy: expect.objectContaining({ selection: 'all_files' }),
            }),
        }));
        expect(onResolve.mock.calls[0]?.[0]).not.toHaveProperty('targetPath');
        expect(screen.findByTestId('session-handoff-workspace-sync-mode-trigger')).toBeNull();
    });

    it('presents a preset\'s "New machine" review in the sheet\'s own place, not as a second dialog, and comes back on Back', async () => {
        let chrome: CustomModalChromeConfig | null = null;
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const { NewSessionMachineSelectionContent } = await import('@/components/sessions/new/components/NewSessionMachineSelectionContent');
        const screen = await renderScreen(<SessionHandoffPickerModal onClose={vi.fn()} setChrome={next => { chrome = next; }}
            onResolve={vi.fn()} sessionId="sess_1" sourceMachineId="machine_source" serverId={homeA.id} />);
        await screen.pressByTestIdAsync('session-handoff-machine-dropdown-trigger');
        await vi.waitFor(() => expect(screen.findByTestId('new-session-machine-list')).not.toBeNull());
        const list = screen.tree.findByType(NewSessionMachineSelectionContent);
        const shownBefore = modalMock.spies.show.mock.calls.length;
        // A preset row's press reaches the shared list's configurator, which asks the host to present the review.
        await act(async () => {
            invokeTestInstanceHandler(list, 'presentManagedMachineConfiguration', {
                serverId: homeA.id, preset: null, accountId: 'account-a', startsSession: false,
                onUse: list.props.onSelectManagedMachine,
            });
        });
        expect(modalMock.spies.show.mock.calls.length).toBe(shownBefore);
        expect(requireCardChrome(chrome).title).toBe('managedMachines.picker.newMachine');
        expect(screen.tree.findAllByType(MachineSelector)).toHaveLength(0);
        const back = findElementByTestId(requireCardChrome(chrome).leading, 'session-handoff-configuration-back') as React.ReactElement<{ onPress: () => void }>;
        await act(async () => { back.props.onPress(); });
        expect(requireCardChrome(chrome).title).not.toBe('managedMachines.picker.newMachine');
        expect(screen.tree.findAllByType(MachineSelector)).toHaveLength(1);
        await screen.unmount();
    });

    // Last: opening the machine list loads the managed offers' modules, which later lazy-load checks must not see.
    it.each([
        ['handoff_target_requires_sandbox_preset', 'session-handoff-sandbox-preset-required'],
        ['handoff_target_agent_version_unsupported', 'session-handoff-agent-version'],
    ])('keeps the receiving Machine\'s refusal %s beside the machine row until another machine is chosen', async (code, testID) => {
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        const screen = await renderScreen(<SessionHandoffPickerModal onClose={vi.fn()} setChrome={vi.fn()} onResolve={vi.fn()} sessionId="sess_1" serverId={homeA.id} inlineErrorCode={code} />);
        expect(screen.findByTestId(testID)).not.toBeNull();
        // Its one next step opens the same machine list, where the other targets are.
        await screen.pressByTestIdAsync(`${testID}:choose`);
        await vi.waitFor(() => expect(screen.findByTestId('new-session-machine-list')).not.toBeNull());
        await act(async () => { invokeTestInstanceHandler(screen.tree.findByType(MachineSelector), 'onSelect', allMachinesState[1]); });
        expect(screen.findByTestId(testID)).toBeNull();
        await screen.unmount();
    });
    it('publishes picker commands through its real modal opener', async () => {
        await applyFixtureState();
        const { Modal } = await import('@/modal/ModalManager');
        modalMock.spies.show.mockImplementationOnce(Modal.show);
        modalMock.spies.hide.mockImplementationOnce(Modal.hide);
        const { renderMountedCurrentUiContext } = await import('@/dev/testkit/harness/mountedCurrentUiContext');
        const { useOptionalCurrentUiContextReader } = await import('@/components/appShell/currentUiContext/CurrentUiContextProvider');
        const { useCurrentUiContextCommandBridge } = await import('@/components/appShell/currentUiContext/CurrentUiContextCommands');
        const { openSessionHandoffPicker } = await import('./openSessionHandoffPicker');
        let reader: ReturnType<typeof useOptionalCurrentUiContextReader> = null;
        let open: (() => ReturnType<typeof openSessionHandoffPicker>) | undefined;
        function Opener() {
            reader = useOptionalCurrentUiContextReader();
            const commandBridge = useCurrentUiContextCommandBridge();
            open = () => openSessionHandoffPicker({ sessionId: 'sess_1', serverId: homeA.id, commandBridge });
            return null;
        }
        await renderMountedCurrentUiContext(<Opener />, { withModalProvider: true });
        let pending: ReturnType<typeof openSessionHandoffPicker> | undefined;
        await act(async () => { pending = open!(); });
        const current = reader!;
        expect(current.readCurrentUiContext()!.commands.map(command => command.title).sort()).toEqual([
            'common.cancel', 'common.close', 'newSession.selectMachineTitle',
        ]);
        const address = current.readCurrentUiContext()!.commands.find(command => command.title === 'common.cancel')!.id;
        const resolved = current.resolveCurrentUiCommand(address)!;
        const resolvedLocalCommand = resolved.command;
        if (resolvedLocalCommand.kind !== 'hostLocal') throw new Error('Expected local command');
        await act(async () => { await resolvedLocalCommand.invoke({ signal: resolved.retirementSignal, context: { surface: 'agent' } }); });
        expect(await pending).toBeNull();
        expect(current.resolveCurrentUiCommand(address)).toBeNull();
    });

    it('publishes the complete picker inventory without starting a handoff', async () => {
        await applyFixtureState();
        const { renderMountedCurrentUiContext } = await import('@/dev/testkit/harness/mountedCurrentUiContext');
        const { useOptionalCurrentUiContextReader } = await import('@/components/appShell/currentUiContext/CurrentUiContextProvider');
        const { SessionHandoffPickerModal } = await import('./SessionHandoffPickerModal');
        let reader: ReturnType<typeof useOptionalCurrentUiContextReader> = null;
        function Observe() { reader = useOptionalCurrentUiContextReader(); return null; }
        const onResolve = vi.fn();
        const { createCommittedFiberRenderCounter, readTestRendererRoot } = await import('@/dev/testkit/performance/committedFiberCounts');
        const { PlanOptionRow } = await import('@/components/ui/selectionList/SelectionListOptionRow');
        const counter = createCommittedFiberRenderCounter();
        let readRoot: ReturnType<typeof readTestRendererRoot> | undefined;
        const picker = <SessionHandoffPickerModal sessionId="sess_1" serverId={homeA.id}
            onClose={vi.fn()} setChrome={vi.fn()} onResolve={onResolve} />;
        const tree = (unrelated: string) => <React.Profiler id="handoff-picker" onRender={() => {
            if (!readRoot || unrelated !== 'unrelated') return;
            counter.onCommitRoot(readRoot());
            // Count the sibling update's commit. The async update helper also drains pending inventory work.
            counter.stop();
        }}>
            <Observe /><span>{unrelated}</span>{picker}</React.Profiler>;
        const baseline = await renderScreenBase(tree('before'));
        await baseline.pressByTestIdAsync('session-handoff-machine-dropdown-trigger');
        await vi.waitFor(() => expect(baseline.findAllByType(PlanOptionRow).length).toBeGreaterThan(0));
        readRoot = readTestRendererRoot(baseline.tree.root);
        counter.start();
        await baseline.update(tree('unrelated'));
        const baselineWork = counter.read();
        expect(baselineWork.commits).toBe(1);
        await baseline.unmount();
        readRoot = undefined;
        const screen = await renderMountedCurrentUiContext(tree('before'));
        await screen.pressByTestIdAsync('session-handoff-machine-dropdown-trigger');
        await vi.waitFor(() => expect(screen.findAllByType(PlanOptionRow).length).toBeGreaterThan(0));
        readRoot = readTestRendererRoot(screen.tree.root);
        counter.start();
        await screen.update(tree('unrelated'));
        const publishedWork = counter.read();
        expect(publishedWork.commits).toBe(1);
        expect(publishedWork.rendersFor(PlanOptionRow)).toBeLessThanOrEqual(baselineWork.rendersFor(PlanOptionRow));
        const targetCommands = reader!.readCurrentUiContext()!.commands;
        expect(targetCommands.map(command => command.title)).toEqual([
            'common.cancel', 'newSession.selectMachineTitle', 'Source machine',
            'Target machine', 'newSession.machinePicker.searchPlaceholder', 'common.close',
        ]);
        const targetAddress = targetCommands[3]!.id;
        const closeTarget = reader!.resolveCurrentUiCommand(targetCommands[5]!.id)!;
        const closeTargetLocalCommand = closeTarget.command;
        if (closeTargetLocalCommand.kind !== 'hostLocal') throw new Error('Expected picker close');
        await act(async () => { await closeTargetLocalCommand.invoke({ signal: closeTarget.retirementSignal, context: { surface: 'agent' } }); });
        await vi.waitFor(() => expect(screen.findByTestId('new-session-machine-list')).toBeNull());
        const current = reader!;
        expect(current.readCurrentUiContext()!.commands.map(command => command.title)).toEqual([
            'common.cancel', 'newSession.selectMachineTitle',
        ]);
        const address = current.readCurrentUiContext()!.commands[0]!.id;
        const command = current.resolveCurrentUiCommand(address)!;
        const commandLocalCommand = command.command;
        if (commandLocalCommand.kind !== 'hostLocal') throw new Error('Expected local command');
        await act(async () => { await commandLocalCommand.invoke({ signal: command.retirementSignal, context: { surface: 'agent' } }); });
        expect(onResolve).toHaveBeenCalledWith(null);
        await act(async () => { screen.findAllByType(MachineSelector)[0]!.props.onSelect(allMachinesState[0]); });
        await vi.waitFor(() => expect(current.readCurrentUiContext()!.commands.map(command => command.title)).toEqual([
            'common.cancel', 'newSession.selectMachineTitle', 'sessionHandoff.transferSessionData.title',
        ]));
        const transferAddress = current.readCurrentUiContext()!.commands[2]!.id;
        const transfer = current.resolveCurrentUiCommand(transferAddress)!;
        const transferLocalCommand = transfer.command;
        if (transferLocalCommand.kind !== 'hostLocal') throw new Error('Expected local draft command');
        await act(async () => { await transferLocalCommand.invoke({ signal: transfer.retirementSignal, context: { surface: 'agent' } }); });
        expect(screen.findByTestId('session-handoff-transfer-session-data')!.props.value).toBe(false);
        await screen.pressByTestIdAsync('session-handoff-machine-dropdown-trigger');
        await vi.waitFor(() => expect(screen.findByTestId('new-session-machine-list')).not.toBeNull());
        const { NewSessionMachineSelectionContent } = await import('@/components/sessions/new/components/NewSessionMachineSelectionContent');
        await vi.waitFor(() => expect(current.readCurrentUiContext()!.commands.some(command => command.description === 'session.handoff.target.option:machine_target')).toBe(true));
        const targetCommand = current.resolveCurrentUiCommand(current.readCurrentUiContext()!.commands.find(command => command.description === 'session.handoff.target.option:machine_target')!.id)!
        const targetCommandLocalCommand = targetCommand.command;
        if (targetCommandLocalCommand.kind !== 'hostLocal') throw new Error('Expected target draft');
        await act(async () => { await targetCommandLocalCommand.invoke({ signal: targetCommand.retirementSignal, context: { surface: 'agent' } }); });
        expect(screen.findAllByType(MachineSelector)[0]!.props.selectedMachine.id).toBe('machine_target');
        expect(current.resolveCurrentUiCommand(targetAddress)).toBeNull();
        await screen.pressByTestIdAsync('session-handoff-machine-dropdown-trigger');
        await vi.waitFor(() => expect(screen.findByTestId('new-session-machine-list')).not.toBeNull());
        const machineList = screen.tree.findByType(NewSessionMachineSelectionContent);
        await act(async () => {
            invokeTestInstanceHandler(machineList, 'presentManagedMachineConfiguration', {
                serverId: homeA.id, preset: null, accountId: 'account-a', startsSession: false,
                onUse: machineList.props.onSelectManagedMachine,
            });
        });
        expect(current.readCurrentUiContext()!.commands.map(command => command.title)).toEqual(['common.back']);
        const backAddress = current.readCurrentUiContext()!.commands[0]!.id;
        const back = current.resolveCurrentUiCommand(backAddress)!;
        const backLocalCommand = back.command;
        if (backLocalCommand.kind !== 'hostLocal') throw new Error('Expected local navigation command');
        await act(async () => { await backLocalCommand.invoke({ signal: back.retirementSignal, context: { surface: 'agent' } }); });
        expect(screen.tree.findAllByType(MachineSelector)).toHaveLength(1);
        expect(current.resolveCurrentUiCommand(backAddress)).toBeNull();
        await screen.update(<><Observe /><SessionHandoffPickerModal sessionId="sess_1" serverId={homeA.id}
            onClose={vi.fn()} setChrome={vi.fn()} onResolve={onResolve} awaitingAdmission /></>);
        expect(current.readCurrentUiContext()!.commands.map(command => command.title)).toEqual(['common.close']);
        expect(current.resolveCurrentUiCommand(transferAddress)).toBeNull();
        await screen.update(<Observe />);
        expect(current.readCurrentUiContext()!.commands).toEqual([]);
        expect(current.resolveCurrentUiCommand(address)).toBeNull();
    });


});
