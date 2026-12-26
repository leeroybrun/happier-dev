import * as React from 'react';
import { StyleSheet } from 'react-native';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeferred, createMachineFixture, createSessionFixture, renderScreen, standardCleanup } from '@/dev/testkit';
import { publishMachineActivityForTest, publishMachineInventoryForTest } from '@/dev/testkit/harness/machinePresence';
import { installRealActionExecutorModuleLoader, serveActionHomes, type ServedHomeRequest } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { createExternalActionAccountHttpBoundary, createServedTerminalActionRelay, servedMachineActionRelayInstallationPublicKey } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { applyProjectAccountRowsFixture, createPlainProjectAccountRowListFixture } from '@/dev/testkit/fixtures/projectAccountRows';
import { AppPaneProvider, useAppPaneContext } from '@/components/appShell/panes/AppPaneProvider';
import { storage } from '@/sync/domains/state/storage';
import { readCurrentProjectAccountRows } from '@/sync/store/domains/projectAccountRows';
import { readSessionTerminalWorkspaceForScope, registerSessionTerminalSplitMeasurements, setSessionTerminalPendingActionApproval } from '@/components/sessions/terminal/sessionTerminalWorkspaceRuntime';
import { invokeSessionTerminalAction } from '@/components/sessions/terminal/sessionTerminalActions';
import { buildProjectPaneScopeId } from '../projectPaneScope';
import { ProjectTerminalSurface } from './ProjectTerminalSurface';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { getServerFeaturesSnapshot } from '@/sync/api/capabilities/serverFeaturesClient';
import { publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import { createEmptyTerminalSurfaceState, readTerminalSurfaceState, replaceTerminalSurfaceState } from '@/components/sessions/terminal/terminalSurfaceStateCache';
import { buildProjectTerminalKey } from '../projectTerminalScope';
import { buildProjectAccountRowPhysicalKeyV1, PROJECT_ACCOUNT_ROWS_ROUTE_V1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { WorkspaceEmbeddedTerminalPane } from '@/components/projects/panes/details/views/WorkspaceEmbeddedTerminalPane';
import { EmbeddedTerminalPane } from '@/components/terminal/embedded/EmbeddedTerminalPane';
import { ProjectCommandOutputHost, useProjectCommandOutputOpener } from '@/components/inbox/actionOperations/projectCommandOutputHost';
import type { ActionOperationProjection } from '@/sync/domains/actionOperations/actionOperationSelectors';
import { renderHook } from '@/dev/testkit/hooks/renderHook';
import { readVisibleSessionTerminalTabsForScope } from '@/components/sessions/terminal/sessionTerminalWorkspaceRuntime';
import { ACTION_OPERATION_RPC_METHODS_V2, ActionOperationSnapshotV1Schema } from '@happier-dev/protocol/actions/operations/v1';
import { SessionCockpitBottomChromeHeightContext } from '@/components/workspaceCockpit/session/SessionCockpitChromeRegistry';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { isManagedWorkspaceRefV2, type WorkspaceAddressV1, type WorkspaceAddressV2, type WorkspaceRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { createHydratedPlainMachineFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture, createPlainSharedMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createEmptyAccountBootstrapHttpResponse } from '@/dev/testkit/fixtures/accountBootstrapHttpBoundary';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { SurfaceFreshnessLine } from '@/components/ui/surfaces/SurfaceFreshnessLine';
import { EMPTY_TERMINAL_WORKSPACE, reduceSessionTerminalWorkspace } from '@/components/sessions/terminal/sessionTerminalWorkspace';
import type { SessionTerminalWorkspaceV1 } from '@happier-dev/protocol/terminal/workspace';
import { SessionTerminalWorkspaceView } from '@/components/sessions/terminal/strip/SessionTerminalWorkspaceView';
import { SessionTerminalPage, SessionTerminalPageView } from '@/components/sessions/panes/terminal/SessionTerminalPage';
import { createSessionPaneScopeId } from '@/components/sessions/panes/sessionPaneScopeId';
import { useProjectRouteSurfaceSync } from '../useProjectRouteSurfaceSync';
import { Modal } from '@/modal';
import { t } from '@/text';
import { getMachineDisplayName } from '@/utils/sessions/machineDisplayNames';
import { useSessionEmbeddedTerminalPty } from '@/components/sessions/terminal/useSessionEmbeddedTerminalPty';
import { ManagedMachineV1Schema } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { ManagedControlAdmissionInputV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import { publishHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { useAppPaneScope } from '@/components/appShell/panes/hooks/useAppPaneScope';
import { qualifyPaneScopeId } from '@/components/appShell/panes/paneScopeIdentity';
import { DestinationInstanceContext } from '@/components/appShell/workspace/destinationInstanceContext';
import { resolveTerminalDetailsWorkspaceScopeId } from '@/components/terminal/terminalDetailsTabModel';
import { useProjectInitialResource } from '../useProjectInitialResource';

// Machine RPC is the external boundary; operation validation, Actions, pane admission and rendering stay real.
const outputRpc = vi.hoisted(() => vi.fn());
const viewport = vi.hoisted(() => ({ width: 1440 }));
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', () => ({ machineRpcWithServerScope: outputRpc }));
// The person's confirmation is an external boundary; close admission and the Action remain real.
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({
    spies: { confirm: async () => true },
}).module);

let disposeActionModuleLoader: (() => void) | undefined;
beforeEach(async () => {
    disposeActionModuleLoader = await installRealActionExecutorModuleLoader();
});
afterEach(() => {
    disposeActionModuleLoader?.();
    disposeActionModuleLoader = undefined;
    standardCleanup();
    vi.useRealTimers();
    outputRpc.mockReset();
    viewport.width = 1440;
});

async function invoke(input: Parameters<typeof invokeSessionTerminalAction>[0]) {
    const outcome: { result?: Awaited<ReturnType<typeof invokeSessionTerminalAction>> } = {};
    await act(async () => { outcome.result = await invokeSessionTerminalAction(input); });
    return outcome.result!;
}

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    const dimensions = () => ({ width: viewport.width, height: 900, scale: 1, fontScale: 1 });
    return createReactNativeWebMock({ Dimensions: { get: dimensions }, useWindowDimensions: dimensions });
});
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({
    pathname: () => '/projects/accepted/terminal',
}).module);
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles'); return createUnistylesMock();
});
// Xterm is the external renderer boundary. The real pane/controller remains mounted;
// no layout-ready event is emitted, so this presentation test does not request a PTY.
vi.mock('@/components/terminal/xterm/XtermTerminalView.web', () => ({
    XtermTerminalView: React.forwardRef((props: { onReady(cols: number, rows: number): void }, _ref) => React.createElement('XtermBoundary', { onReady: props.onReady })),
}));

function ActiveProjectPane(props: React.PropsWithChildren<{ scopeId: string }>) {
    const { dispatch } = useAppPaneContext();
    React.useEffect(() => { dispatch({ type: 'activateScope', scopeId: props.scopeId }); }, [dispatch, props.scopeId]);
    return <>{props.children}</>;
}

async function serveCensusHome(serverId: string, refs: readonly WorkspaceRefV1[], machine?: ReturnType<typeof createMachineFixture>, additionalMachines: readonly ReturnType<typeof createMachineFixture>[] = [], terminalApprovalWaived = false, route?: (request: ServedHomeRequest) => Response | undefined | Promise<Response | undefined>) {
    const serverUrl = `https://${serverId}.test`;
    const accountId = 'bob';
    const installationPublicKey = await servedMachineActionRelayInstallationPublicKey();
    const machineRows = [machine, ...additionalMachines].map(machine => ({
        ...(machine?.isShared && machine.access
            ? createPlainSharedMachineRowFixture({ id: machine.id, custodianAccountId: machine.access.custodian.accountId, role: machine.access.role, machine })
            : createPlainMachineRowFixture({ id: machine?.id ?? 'machine', accountId, machine })),
        installationPublicKey,
    }));
    let relay: Awaited<ReturnType<typeof createServedTerminalActionRelay>> | null = null;
    const home = await serveActionHomes({ homes: [{ key: 'project', serverUrl, accountId, serverIdentityId: serverId, currentAccount: true,
        settings: {
            featureToggles: { 'terminal.embeddedPty': true },
            actionsSettingsV1: { v: 1, actions: {}, approvalWaivedSurfaces: { 'session.terminals.open': ['ui'],
                ...(terminalApprovalWaived ? { 'machines.terminal.open': ['ui'], 'machines.terminal.restart': ['ui'] } : {}) } },
        } }],
        route: async request => {
            const response = await route?.(request);
            if (response) return response;
            const relayed = await relay?.handle(request);
            if (relayed) return relayed;
            if (request.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) {
                return Response.json(createPlainProjectAccountRowListFixture({ workspaceRefs: refs }));
            }
            if (request.path === '/v1/machines') return Response.json(machineRows);
            if (request.path === '/v1/machines/read-batch' && request.method === 'POST') {
                return createMachineReadBatchResponseFixture(request.body, id => machineRows.find(machine => machine.id === id) ?? null);
            }
            if (request.path === '/v1/features' || request.path === '/v1/features/authenticated') {
                return Response.json(createRootLayoutFeaturesResponse({ features: { terminal: {
                    embeddedPty: { enabled: true }, transport: { byteStream: { enabled: true } },
                } } }));
            }
            return createEmptyAccountBootstrapHttpResponse(request.path, { method: request.method }) ?? undefined;
        } });
    relay = await createServedTerminalActionRelay({
        homes: [{ serverId: home.homes.project!.id, serverUrl, serverIdentityId: serverId, accountId }],
        machineIds: machineRows.map(machine => machine.id),
        machineRpc: request => outputRpc(request),
    });
    await getServerFeaturesSnapshot({ serverId: home.homes.project!.id, force: true });
    return home;
}

function RoutedProjectTerminal(props: Readonly<{ scopeId: string; workspace: WorkspaceAddressV2; workspaceRef: WorkspaceRefV1; phone: boolean;
    restoredWorkspace?: SessionTerminalWorkspaceV1; widePane?: 'right' | 'bottom' }>) {
    const { dispatch } = useAppPaneContext();
    useProjectRouteSurfaceSync({ scopeId: props.scopeId, workspaceRef: props.workspaceRef, activeRootPath: props.workspace.rootPath,
        isFocused: true, surface: props.phone ? 'terminal' : 'overview' });
    React.useLayoutEffect(() => {
        if (!props.phone) dispatch({ type: props.widePane === 'bottom' ? 'openBottom' : 'openRight', scopeId: props.scopeId, tabId: 'terminal' });
        if (props.restoredWorkspace) dispatch({ type: 'setBottomTabState', scopeId: props.scopeId, tabId: 'terminal', nextState: props.restoredWorkspace });
    }, [dispatch, props.phone, props.restoredWorkspace, props.scopeId, props.widePane]);
    return <ProjectTerminalSurface scopeId={props.scopeId} workspaceRefId={props.workspaceRef.id} workspace={props.workspace}
        machineId={isManagedWorkspaceRefV2(props.workspace) ? props.workspace.controller.machineId : props.workspace.machineId}
        serverId={props.workspace.serverId} rootPath={props.workspace.rootPath}
        presentation={props.phone ? 'page' : props.widePane ?? 'right'} />;
}

function RoutedSessionTerminal({ sessionId, scopeId }: Readonly<{ sessionId: string; scopeId: string }>) {
    const { dispatch } = useAppPaneContext();
    React.useLayoutEffect(() => {
        dispatch({ type: 'openRight', scopeId, tabId: 'terminal' });
        dispatch({ type: 'setBottomTabState', scopeId, tabId: 'terminal', nextState: EMPTY_TERMINAL_WORKSPACE });
    }, [dispatch, scopeId]);
    return <SessionTerminalPage scopeId={scopeId} sessionId={sessionId} testIdPrefix="session-terminal" />;
}

describe('Project terminal through the incumbent pane workspace', () => {
    it('keeps a managed shell on the accepted guest checkout when the controller shell is unavailable', async () => {
        const serverId = 'srv_project_terminal_managed';
        const controller = { machineId: 'machine', installationId: 'installation' };
        const ref = { v: 2, kind: 'managed', id: 'accepted', serverId, managedId: 'guest', controller,
            rootPath: '/guest/project', projectKey: 'project', createdAtMs: 1 } as const;
        const workspace = { v: 2, kind: 'managed', serverId, workspaceId: ref.id, managedId: ref.managedId,
            controller, rootPath: ref.rootPath } as const;
        const home = await serveCensusHome(serverId, [ref]);
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({ status: 'ready', workspaceRefs: [ref] }));
            const scopeId = buildProjectPaneScopeId(ref.id, serverId);
            outputRpc.mockResolvedValue({ ok: true, terminals: [], machineShell: { ok: false, errorCode: 'terminal_forbidden', error: 'terminal_forbidden' } });
            screen = await renderScreen(<AppPaneProvider><RoutedProjectTerminal scopeId={scopeId} workspace={workspace}
                workspaceRef={ref} phone={false} /></AppPaneProvider>);
            await vi.waitFor(() => expect(screen!.findAllByType(SessionTerminalWorkspaceView)).toHaveLength(1));
            const launch = { kind: 'package_script', runTargetId: 'project-script' };
            expect(await invoke({ actionId: 'session.terminals.open', input: { scopeId,
                target: { kind: 'workspace_shell', workspace, launch },
            } })).toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
            expect(await invoke({ actionId: 'session.terminals.open', input: { scopeId,
                target: { kind: 'workspace_shell', launch },
            } })).toMatchObject({ ok: false, errorCode: 'terminal_target_unavailable' });
            expect(readSessionTerminalWorkspaceForScope(scopeId, EMPTY_TERMINAL_WORKSPACE)?.tabs).toEqual([]);
            await act(async () => screen!.findAllByType(SessionTerminalWorkspaceView)[0]!.props.onNewShell());
            await vi.waitFor(() => expect(readSessionTerminalWorkspaceForScope(scopeId, EMPTY_TERMINAL_WORKSPACE)?.tabs[0]?.terminals[0]?.target)
                .toEqual({ kind: 'workspace_shell', workspace }));
            await vi.waitFor(() => expect(screen!.findAllByType(WorkspaceEmbeddedTerminalPane)[0]?.props)
                .toMatchObject({ workspace, machineId: controller.machineId, rootPath: workspace.rootPath }));
            expect(outputRpc.mock.calls.some(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_LIST
                && request.payload.workspace?.managedId === workspace.managedId)).toBe(true);
            expect(outputRpc.mock.calls.some(([request]) => request.payload.machineShell === true)).toBe(false);
        } finally { await screen?.unmount(); await home.dispose(); }
    });

    it('discloses the Machine placement before opening a Project Shell and the terminal rights after it', async () => {
        const serverId = 'srv_project_terminal_trust';
        const workspace = { serverId, workspaceId: 'accepted', machineId: 'machine', rootPath: '/accepted' };
        const ref = { id: workspace.workspaceId, serverId, machineId: workspace.machineId, rootPath: workspace.rootPath, createdAtMs: 1 };
        const home = await serveCensusHome(serverId, [ref], undefined, [], true);
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({ status: 'ready', workspaceRefs: [ref] }));
            const scopeId = buildProjectPaneScopeId(workspace.workspaceId, serverId);
            const terminalId = 'opened-project-shell';
            outputRpc.mockImplementation(async ({ method }) => {
                if (method === RPC_METHODS.DAEMON_TERMINAL_ENSURE) return { ok: true, terminalId, reused: false, personShell: { placement: 'member' } };
                if (method === RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES) return {
                    ok: true, terminalId, frames: [], nextByteOffset: 0, availableByteOffset: 0, droppedBeforeByteOffset: 0, done: true,
                };
                return { ok: true, terminals: [], machineShell: { ok: true, cwd: workspace.rootPath } };
            });
            screen = await renderScreen(<AppPaneProvider><RoutedProjectTerminal scopeId={scopeId} workspace={workspace} workspaceRef={ref} phone={false} /></AppPaneProvider>);
            await vi.waitFor(() => expect(screen!.findAllByType(SessionTerminalWorkspaceView)).toHaveLength(1));
            const base = storage.getState().machineListByServerId[serverId]?.find(machine => machine.id === workspace.machineId);
            expect(base).toBeDefined();
            for (const [agentIsolation, detailKey] of [
                [{ enabled: false }, 'machines.sharing.fallback.lead'],
                [{ enabled: true }, 'machines.sharing.trustedOsDetail'],
                [{ enabled: true, memberProvisioning: 'linuxUsersV1' }, 'machines.sharing.memberUsersDetail'],
            ] as const) {
                await act(async () => storage.getState().applyMachines([
                    { ...base!, isShared: true, metadata: { ...base!.metadata!, platform: 'linux', agentIsolation } },
                ], true, { sourceServerId: serverId }));
                const notice = screen.findAllByType(SessionTerminalWorkspaceView)[0]!.props.notice;
                expect.soft(notice.detail).toContain(t(detailKey, { machine: getMachineDisplayName(base!) ?? workspace.machineId }));
            }
            // On the person's own Machine there is no other owner to trust.
            await act(async () => storage.getState().applyMachines([
                { ...base!, isShared: false, metadata: { ...base!.metadata!, platform: 'linux', agentIsolation: { enabled: false } } },
            ], true, { sourceServerId: serverId }));
            expect(screen.findAllByType(SessionTerminalWorkspaceView)[0]!.props.notice).toBeUndefined();
            const shell = () => screen!.findAllByType(SessionTerminalWorkspaceView)[0]!.props;
            await act(async () => shell().onNewShell());
            await vi.waitFor(() => expect(screen!.findAllByType('XtermBoundary')).toHaveLength(1));
            await act(async () => screen!.findByType('XtermBoundary').props.onReady(80, 24));
            await vi.waitFor(() => expect(shell().notice?.lead).toBe(t('machines.terminals.authority.member')));
            await act(async () => storage.getState().applyMachines([
                { ...base!, isShared: true, metadata: { ...base!.metadata!, platform: 'linux', agentIsolation: { enabled: true, memberProvisioning: 'linuxUsersV1' } } },
            ], true, { sourceServerId: serverId }));
            await vi.waitFor(() => expect(shell().notice?.detail).toContain(t('machines.sharing.memberUsersDetail', { machine: getMachineDisplayName(base!) ?? workspace.machineId })));
            expect(shell().notice?.lead).toBe(t('machines.terminals.authority.member'));
            // The next terminal is opened from the same "+", beside the open one.
            await screen.pressByTestIdAsync('project-terminal-workspace-strip-new');
            await vi.waitFor(() => expect(readSessionTerminalWorkspaceForScope(scopeId)?.tabs).toHaveLength(2));
        } finally { await screen?.unmount(); await home.dispose(); }
    });
    it.each(['bottom', 'phone'] as const)('shows access ended in the Project terminal on %s after its shared Machine leaves the inventory', async layout => {
        const serverId = `srv_project_terminal_withdrawn_${layout}`;
        const workspace = { serverId, workspaceId: 'accepted', machineId: 'machine', rootPath: '/accepted' };
        const ref = { id: workspace.workspaceId, serverId, machineId: workspace.machineId, rootPath: workspace.rootPath, projectKey: 'project', createdAtMs: 1 };
        const machine = createHydratedPlainMachineFixture({ id: workspace.machineId, accountId: 'bob', machine: {
            activeAt: Date.now(), isShared: true,
            access: { custodian: { accountId: 'owner', displayName: 'Owner' }, role: 'use', resourceMode: 'plain', accessState: 'ready' },
        } });
        const terminalActions = await Promise.all(([
            ['machines.terminal.list', RPC_METHODS.DAEMON_TERMINAL_LIST],
            ['machines.terminal.open', RPC_METHODS.DAEMON_TERMINAL_ENSURE],
            ['machines.terminal.read', RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES],
        ] as const).map(([actionId, method]) => createExternalActionAccountHttpBoundary({
            serverUrl: `https://${serverId}.test`, serverIdentityId: serverId, accountId: 'bob',
            custodian: { accountId: 'owner', displayName: 'Owner' }, sharedMachineRole: 'use',
            machineId: machine.id, installationId: 'test-installation', actionId, tokenEpoch: 0,
            execute: input => outputRpc({ method, payload: input }),
        })));
        const home = await serveCensusHome(serverId, [ref], machine, [], true, async request => {
            if (!request.path.startsWith('/v1/actions/')) return undefined;
            for (const boundary of terminalActions) {
                const response = await boundary.handle(request.url, {
                    method: request.method, headers: request.headers, body: JSON.stringify(request.body),
                });
                if (response) return response;
            }
            return undefined;
        });
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        const heldRead = createDeferred<unknown>();
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            const scope = { serverId, accountId: 'bob' };
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState()))
                .toMatchObject({ status: 'ready', workspaceRefs: [ref] }));
            await vi.waitFor(() => expect(storage.getState().machineListByServerId[serverId]).toEqual([
                expect.objectContaining({ id: machine.id, isShared: true, access: expect.objectContaining({ role: 'use' }) }),
            ]));
            const terminalId = 'shared-project-shell';
            let reads = 0;
            outputRpc.mockImplementation(async ({ method }) => {
                if (method === RPC_METHODS.DAEMON_TERMINAL_ENSURE) return { ok: true, terminalId, reused: false };
                if (method === RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES) {
                    if (++reads > 1) return heldRead.promise;
                    return { ok: true, terminalId, frames: [], nextByteOffset: 0, availableByteOffset: 0,
                        droppedBeforeByteOffset: 0, done: false, holdForOutput: true };
                }
                return { ok: true, terminals: [], machineShell: { ok: true, cwd: workspace.rootPath } };
            });
            const phone = layout === 'phone';
            viewport.width = phone ? 390 : 1440;
            const scopeId = buildProjectPaneScopeId(workspace.workspaceId, serverId);
            screen = await renderScreen(<AppPaneProvider><RoutedProjectTerminal scopeId={scopeId} workspace={workspace}
                workspaceRef={ref} phone={phone} widePane="bottom" /></AppPaneProvider>);
            const view = phone ? SessionTerminalPageView : SessionTerminalWorkspaceView;
            await vi.waitFor(() => expect(screen!.findAllByType(view), screen!.getTextContent()).toHaveLength(1));
            expect(await invoke({ actionId: 'session.terminals.open', input: { scopeId, target: { kind: 'workspace_shell' } } }))
                .toMatchObject({ ok: true });
            await vi.waitFor(() => expect(screen!.findAllByType('XtermBoundary'), screen!.getTextContent()).toHaveLength(1));
            await act(async () => screen!.findByType('XtermBoundary').props.onReady(80, 24));
            await vi.waitFor(() => expect(screen!.findByType(EmbeddedTerminalPane).props.controller, screen!.getTextContent())
                .toMatchObject({ status: 'connected', terminalId, error: null }));

            const terminalKey = screen.findByType(EmbeddedTerminalPane).props.nativeSurfaceKey;
            await vi.waitFor(() => expect(reads).toBeGreaterThan(1));
            await act(async () => heldRead.resolve({ ok: false, code: 'terminal_access_denied', message: 'terminal_access_denied' }));
            await vi.waitFor(() => expect(screen!.findByType(EmbeddedTerminalPane).props.controller)
                .toMatchObject({ status: 'error', error: 'terminal_access_denied' }));
            await act(async () => publishMachineInventoryForTest(scope, []));

            expect(screen.findByType(EmbeddedTerminalPane).props.nativeSurfaceKey).toBe(terminalKey);
            expect(screen.findByType(EmbeddedTerminalPane).props.controller, screen.getTextContent())
                .toMatchObject({ status: 'error', error: 'terminal_access_denied' });
            expect(screen.getTextContent()).toContain(t('machines.terminals.denied'));
            expect(screen.findAllByType(SurfaceStateCard).some(card => card.props.action?.label === t('common.open'))).toBe(false);
        } finally {
            await screen?.unmount();
            heldRead.resolve({ ok: false, code: 'terminal_access_denied', message: 'terminal_access_denied' });
            await home.dispose();
        }
    });

    it('keeps a Project Shell readable when reattaching after returning from the phone layout fails', async () => {
        const serverId = 'srv_project_retained_shell';
        const workspace = { serverId, workspaceId: 'accepted', machineId: 'machine', rootPath: '/accepted' };
        const ref = { id: workspace.workspaceId, serverId, machineId: workspace.machineId, rootPath: workspace.rootPath, createdAtMs: 1 };
        const home = await serveCensusHome(serverId, [ref], undefined, [], true);
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({ status: 'ready', workspaceRefs: [ref] }));
            const scopeId = buildProjectPaneScopeId(workspace.workspaceId, serverId);
            const terminalId = 'project-pty';
            const line = 'project marker\r\n';
            const bytes = Buffer.from(line);
            const nextRead = createDeferred<unknown>();
            let terminalKey: string | undefined;
            let reconnectFails = false;
            outputRpc.mockImplementation(async ({ method, payload }) => {
                switch (method) {
                    case RPC_METHODS.DAEMON_TERMINAL_LIST:
                        if (reconnectFails && payload.workspace) return { ok: false, errorCode: 'server_unreachable', error: 'server_unreachable' };
                        return { ok: true, terminals: terminalKey ? [{ terminalId, terminalKey, cwd: workspace.rootPath, ended: false, exit: null }] : [],
                            machineShell: { ok: true, cwd: workspace.rootPath } };
                    case RPC_METHODS.DAEMON_TERMINAL_ENSURE:
                        terminalKey = payload.terminalKey;
                        return { ok: true, terminalId, reused: false };
                    case RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES:
                        return payload.byteOffset === 0 ? {
                            ok: true, terminalId, frames: [{ t: 'bytes', terminalId, seq: 0, byteOffset: 0, byteLength: bytes.length,
                                encoding: 'base64', data: bytes.toString('base64') }],
                            nextByteOffset: bytes.length, availableByteOffset: bytes.length, droppedBeforeByteOffset: 0, done: false, holdForOutput: true,
                        } : nextRead.promise;
                    case RPC_METHODS.DAEMON_TERMINAL_STREAM_ACK:
                        return { ok: true };
                    default:
                        throw new Error(`Unexpected RPC ${method}`);
                }
            });
            const tree = (phone: boolean) => <AppPaneProvider><RoutedProjectTerminal scopeId={scopeId} workspace={workspace} workspaceRef={ref} phone={phone} /></AppPaneProvider>;
            screen = await renderScreen(tree(false));
            await vi.waitFor(() => expect(screen!.findAllByType(SessionTerminalWorkspaceView)).toHaveLength(1));
            await act(async () => screen!.findAllByType(SessionTerminalWorkspaceView)[0]!.props.onNewShell());
            await vi.waitFor(() => expect(screen!.findAllByType('XtermBoundary')).toHaveLength(1));
            await act(async () => screen!.findByType('XtermBoundary').props.onReady(80, 24));
            await vi.waitFor(() => expect(terminalKey && readTerminalSurfaceState(terminalKey)?.output).toBe(line));

            viewport.width = 390;
            await screen.update(tree(true));
            await vi.waitFor(() => expect(screen!.findAllByType(SessionTerminalPageView)[0]?.props.renderTerminals).toBe(true));
            reconnectFails = true;
            viewport.width = 1440;
            await screen.update(tree(false));
            await vi.waitFor(() => expect(screen!.findAllByType('XtermBoundary')).toHaveLength(1));
            await act(async () => screen!.findByType('XtermBoundary').props.onReady(80, 24));
            await vi.waitFor(() => expect(screen!.findByType(EmbeddedTerminalPane).props.controller)
                .toMatchObject({ status: 'error', error: 'server_unreachable' }));
            expect(readTerminalSurfaceState(terminalKey!)?.output).toBe(line);
            expect(screen.findByTestId('workspace-embedded-terminal-overlay')).toBeNull();
        } finally { await screen?.unmount(); await home.dispose(); }
    });

    it.each(['running', 'missing'])('keeps desktop-created Shell Close, phone renderer and each New intent usable when the native Shell is %s', async nativeState => {
        vi.mocked(Modal.confirm).mockClear();
        const serverId = `srv_polish_controls_${nativeState}`;
        const workspace = { serverId, workspaceId: 'accepted', machineId: 'machine', rootPath: '/accepted' };
        const ref = { id: workspace.workspaceId, serverId, machineId: workspace.machineId, rootPath: workspace.rootPath, createdAtMs: 1 };
        const home = await serveCensusHome(serverId, [ref]);
        const native = new Map<string, string>();
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({ status: 'ready', workspaceRefs: [ref] }));
            const scopeId = buildProjectPaneScopeId(workspace.workspaceId, serverId);
            outputRpc.mockImplementation(async (request: { method: string; payload: { terminalId?: string } }) => {
                if (request.method === RPC_METHODS.DAEMON_TERMINAL_LIST) return { ok: true, terminals: [...native]
                    .map(([memberId, terminalId]) => ({ terminalId, terminalKey: buildProjectTerminalKey({ serverId, accountId: 'bob' }, workspace, memberId),
                        cwd: workspace.rootPath, ended: false, exit: null })), machineShell: { ok: true, cwd: workspace.rootPath } };
                if (request.method === RPC_METHODS.DAEMON_TERMINAL_CLOSE) {
                    for (const [id, terminalId] of native) if (terminalId === request.payload.terminalId) native.delete(id);
                    return { ok: true };
                }
                throw new Error(`Unexpected RPC ${request.method}`);
            });
            const tree = (phone: boolean) => <AppPaneProvider><RoutedProjectTerminal scopeId={scopeId} workspace={workspace} workspaceRef={ref} phone={phone} /></AppPaneProvider>;
            const screen = await renderScreen(tree(false));
            await vi.waitFor(() => expect(screen.findAllByType(SessionTerminalWorkspaceView)).toHaveLength(1));
            await act(async () => screen.findAllByType(SessionTerminalWorkspaceView)[0]!.props.onNewShell());
            await vi.waitFor(() => expect(readSessionTerminalWorkspaceForScope(scopeId)?.tabs).toHaveLength(1));
            const desktopId = readSessionTerminalWorkspaceForScope(scopeId)!.tabs[0]!.terminals[0]!.id;
            if (nativeState === 'running') native.set(desktopId, 'native-desktop-created');
            viewport.width = 390;
            await screen.update(tree(true));
            await vi.waitFor(() => expect(screen.findAllByType(SessionTerminalPageView)[0]?.props.renderTerminals).toBe(true));
            await vi.waitFor(() => expect(screen.findAllByType(WorkspaceEmbeddedTerminalPane).some(node => node.props.terminalInstanceId === desktopId)).toBe(true));
            await act(async () => screen.findAllByType(SessionTerminalPageView)[0]!.props.onAction('session.terminals.open', { target: { kind: 'workspace_shell' } }));
            await vi.waitFor(() => expect(readSessionTerminalWorkspaceForScope(scopeId)?.tabs).toHaveLength(2));
            const phoneId = readSessionTerminalWorkspaceForScope(scopeId)!.activeTabId!;
            expect(phoneId).not.toBe(desktopId);
            await act(async () => screen.findAllByType(SessionTerminalPageView)[0]!.props.onAction('session.terminals.close_tab', { tabId: desktopId }));
            await vi.waitFor(() => expect(readSessionTerminalWorkspaceForScope(scopeId)?.tabs.map(tab => tab.id)).toEqual([phoneId]));
            expect(outputRpc.mock.calls.filter(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_CLOSE)
                .map(([request]) => request.payload)).toEqual(nativeState === 'running' ? [{ terminalId: 'native-desktop-created' }] : []);
            expect(Modal.confirm).toHaveBeenCalledTimes(nativeState === 'running' ? 1 : 0);
            viewport.width = 1440;
            await screen.update(tree(false));
            await act(async () => screen.findAllByType(SessionTerminalWorkspaceView)[0]!.props.onCloseTab(phoneId));
            await vi.waitFor(() => expect(readSessionTerminalWorkspaceForScope(scopeId)?.tabs).toHaveLength(0));
            expect(outputRpc.mock.calls.every(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_LIST
                || request.method === RPC_METHODS.DAEMON_TERMINAL_CLOSE)).toBe(true);
            await screen.unmount();
        } finally { await home.dispose(); }
    });

    it.each(['new destination', 'reloaded destination'])('presents the explicitly addressed Project shell in a %s', async entry => {
        const serverId = 'srv_pf56_detached';
        const workspace = { serverId, workspaceId: 'accepted', machineId: 'machine', rootPath: '/accepted' };
        const ref = { id: workspace.workspaceId, serverId, machineId: workspace.machineId, rootPath: workspace.rootPath,
            projectKey: 'project', createdAtMs: 1 };
        const home = await serveCensusHome(serverId, [ref]);
        const previous = storage.getState();
        const resourceScope = buildProjectPaneScopeId(workspace.workspaceId, serverId);
        const source = qualifyPaneScopeId(resourceScope, 'source');
        const destination = qualifyPaneScopeId(resourceScope, 'destination');
        const terminalKey = (member: string) => buildProjectTerminalKey({ serverId, accountId: 'bob' }, workspace, member);
        function DetachedProject() {
            const pane = useAppPaneScope(destination);
            useProjectInitialResource(pane, ref);
            const resource = pane.scopeState?.details.tabs[0]?.resource;
            const sourceScope = entry === 'new destination' ? (resource ? resolveTerminalDetailsWorkspaceScopeId(destination, resource) : null) : source;
            return sourceScope ? <ProjectTerminalSurface scopeId={sourceScope} workspaceRefId={ref.id} machineId={ref.machineId}
                rootPath={ref.rootPath} serverId={serverId} workspace={workspace} terminalInstanceId="original" /> : null;
        }
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({ status: 'ready' }));
            const machine = createMachineFixture({ id: workspace.machineId, activeAt: Date.now() });
            storage.setState({ machines: { [machine.id]: machine }, machineListByServerId: { [serverId]: [machine] } });
            outputRpc.mockImplementation(async (request: { method: string }) => {
                if (request.method !== RPC_METHODS.DAEMON_TERMINAL_LIST) throw new Error(`Unexpected RPC ${request.method}`);
                return { ok: true, terminals: ['other', 'original'].map(id => ({
                    terminalId: `native-${id}`, terminalKey: terminalKey(id), cwd: ref.rootPath, ended: false, exit: null,
                })), machineShell: { ok: true, cwd: ref.rootPath } };
            });
            const pathname = '/projects/accepted/overview';
            const screen = await renderScreen(<AppPaneProvider><ActiveProjectPane scopeId={destination}>
                <DestinationInstanceContext.Provider value={{ tabId: 'destination', pathname, focused: true, visible: true,
                    isFocused: () => true, navigation: { push: () => {}, back: () => {}, replace: () => {}, setParams: () => {} },
                    ref: { kind: 'project', params: { workspaceRefId: ref.id, serverId,
                        details: 'terminal', terminalInstanceId: 'original', terminalPaneInstanceKey: 'source' } } }}>
                    <DetachedProject />
                </DestinationInstanceContext.Provider>
            </ActiveProjectPane></AppPaneProvider>);
            try {
                await vi.waitFor(() => expect(screen.findAllByType(WorkspaceEmbeddedTerminalPane)
                    .map(pane => [pane.props.terminalInstanceId, pane.props.terminalKey, pane.props.scopeId]))
                    .toEqual([['original', terminalKey('original'), source]]));
            } finally { await screen.unmount(); }
        } finally {
            storage.setState(previous);
            await home.dispose();
        }
    });

    it.each(['selecting a running Shell', 'creating a new Shell', 'closing a recovered tab'])('lists this Project\'s running Shells on the Machine and preserves their original members when %s', async intent => {
        const serverId = 'srv_pf56_recover';
        const workspace = { serverId, workspaceId: 'accepted', machineId: 'machine', rootPath: '/accepted' };
        const sibling = { ...workspace, workspaceId: 'same-project-checkout', rootPath: '/accepted-sibling' };
        const otherProject = { ...workspace, workspaceId: 'other-project', rootPath: '/other-project' };
        const refs = [workspace, sibling, otherProject].map((address, index) => ({ id: address.workspaceId, serverId,
            machineId: address.machineId, rootPath: address.rootPath, projectKey: index === 2 ? 'other' : 'project', createdAtMs: 1 }));
        const home = await serveCensusHome(serverId, refs);
        const previous = storage.getState();
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({ status: 'ready', workspaceRefs: refs }));
            const machine = createMachineFixture({ id: workspace.machineId, activeAt: Date.now() });
            storage.setState({ machines: { [machine.id]: machine }, machineListByServerId: { [serverId]: [machine] } });
            const key = (accountId: string, memberId: string, checkout = workspace) => buildProjectTerminalKey({ serverId, accountId }, checkout, memberId);
            outputRpc.mockImplementation(async (request: { method: string; payload: { workspace?: { rootPath: string } } }) => {
                if (intent === 'closing a recovered tab' && request.method === RPC_METHODS.DAEMON_TERMINAL_CLOSE) return { ok: true };
                if (request.method !== RPC_METHODS.DAEMON_TERMINAL_LIST) throw new Error(`Unexpected RPC ${request.method}`);
                const terminals = [
                    { terminalId: 'native-desktop', terminalKey: key('bob', 'old-desktop'), cwd: workspace.rootPath, ended: false, exit: null },
                    { terminalId: 'native-ended', terminalKey: key('bob', 'ended'), cwd: workspace.rootPath, ended: true, exit: null },
                    { terminalId: 'native-other-account', terminalKey: key('alice', 'private'), cwd: workspace.rootPath, ended: false, exit: null },
                    { terminalId: 'native-sibling', terminalKey: key('bob', 'sibling-shell', sibling), cwd: sibling.rootPath, ended: false, exit: null },
                    { terminalId: 'native-other-project', terminalKey: key('bob', 'unrelated', otherProject), cwd: otherProject.rootPath, ended: false, exit: null },
                ];
                return { ok: true, terminals: request.payload.workspace
                    ? terminals.filter(terminal => terminal.cwd === request.payload.workspace?.rootPath) : terminals,
                    machineShell: { ok: true, cwd: workspace.rootPath } };
            });
            const scopeId = buildProjectPaneScopeId(workspace.workspaceId, serverId);
            const screen = await renderScreen(<AppPaneProvider><ActiveProjectPane scopeId={scopeId}><ProjectTerminalSurface
                scopeId={scopeId} workspaceRefId={workspace.workspaceId} machineId={workspace.machineId}
                rootPath={workspace.rootPath} serverId={serverId} workspace={workspace} /></ActiveProjectPane></AppPaneProvider>);
            await vi.waitFor(() => expect(screen.findByTestId('project-terminal-workspace-list-row-old-desktop'), JSON.stringify({
                rpc: outputRpc.mock.calls.map(([request]) => request.method), text: screen.getTextContent(),
                rows: readCurrentProjectAccountRows(storage.getState())?.status,
            })).not.toBeNull());
            expect(screen.findByTestId('project-terminal-workspace-list-row-sibling-shell')).not.toBeNull();
            expect(screen.findByTestId('project-terminal-workspace-list-row-ended')).toBeNull();
            expect(screen.findByTestId('project-terminal-workspace-list-row-private')).toBeNull();
            expect(screen.findByTestId('project-terminal-workspace-list-row-unrelated')).toBeNull();
            expect(readSessionTerminalWorkspaceForScope(scopeId, EMPTY_TERMINAL_WORKSPACE)?.tabs ?? []).toEqual([]);
            if (intent === 'closing a recovered tab') {
                await act(async () => screen.findAllByType(SessionTerminalWorkspaceView)[0]!.props.onCloseTab('sibling-shell'));
                await vi.waitFor(() => expect(readSessionTerminalWorkspaceForScope(scopeId, EMPTY_TERMINAL_WORKSPACE)?.tabs
                    .flatMap(tab => tab.terminals.map(member => member.id))).toEqual(['old-desktop']));
                expect(readSessionTerminalWorkspaceForScope(scopeId)?.activeTabId).toBe('old-desktop');
                expect(outputRpc.mock.calls.filter(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_CLOSE)
                    .map(([request]) => request.payload)).toEqual([{ terminalId: 'native-sibling' }]);
            } else if (intent === 'creating a new Shell') {
                await act(async () => screen.findAllByType(SessionTerminalWorkspaceView)[0]!.props.onNewShell());
                await vi.waitFor(() => expect(readSessionTerminalWorkspaceForScope(scopeId)?.tabs
                    .some(tab => tab.terminals.some(member => !['old-desktop', 'sibling-shell'].includes(member.id)))).toBe(true));
            } else {
                await act(async () => screen.findByTestId('project-terminal-workspace-list-row-sibling-shell')!.props.onPress());
            }
            const recovered = readSessionTerminalWorkspaceForScope(scopeId);
            const members = recovered?.tabs.flatMap(tab => tab.terminals);
            expect(members).toEqual(intent === 'closing a recovered tab' ? [
                expect.objectContaining({ id: 'old-desktop', target: { kind: 'workspace_shell', workspace } }),
            ] : expect.arrayContaining([
                expect.objectContaining({ id: 'old-desktop', target: { kind: 'workspace_shell', workspace } }),
                expect.objectContaining({ id: 'sibling-shell', target: { kind: 'workspace_shell', workspace: sibling } }),
            ]));
            expect(members).toHaveLength(intent === 'creating a new Shell' ? 3 : intent === 'closing a recovered tab' ? 1 : 2);
            const active = recovered?.tabs.find(tab => tab.id === recovered.activeTabId);
            if (intent === 'creating a new Shell') {
                expect(active?.terminals[0]).toMatchObject({ target: { kind: 'workspace_shell', workspace } });
                expect(['old-desktop', 'sibling-shell']).not.toContain(active?.focusedTerminalId);
                expect(active?.focusedTerminalId).toBe(active?.terminals[0]?.id);
            } else if (intent !== 'closing a recovered tab') {
                expect(recovered?.activeTabId).toBe('sibling-shell');
                expect(active?.focusedTerminalId).toBe('sibling-shell');
            }
            expect(outputRpc.mock.calls.every(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_LIST
                || intent === 'closing a recovered tab' && request.method === RPC_METHODS.DAEMON_TERMINAL_CLOSE)).toBe(true);
            await screen.unmount();
        } finally { storage.setState(previous); await home.dispose(); }
    });

    it.each([
        ['refused', { ok: false, errorCode: 'terminal_forbidden', error: 'terminal_forbidden' }],
        ['malformed', { ok: true, terminals: [{ terminalId: 'invalid-without-key' }] }],
    ])('shows unavailable instead of ordinary empty after a %s running-Shell census', async (kind, response) => {
        const serverId = `srv_census_${kind}`;
        const workspace = { serverId, workspaceId: 'accepted', machineId: 'machine', rootPath: '/accepted' };
        const refs = [{ id: workspace.workspaceId, serverId, machineId: workspace.machineId, rootPath: workspace.rootPath, createdAtMs: 1 }];
        const home = await serveCensusHome(serverId, refs);
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({ status: 'ready', workspaceRefs: refs }));
            const machine = createMachineFixture({ id: workspace.machineId, activeAt: Date.now() });
            storage.setState({ machines: { [machine.id]: machine }, machineListByServerId: { [serverId]: [machine] } });
            outputRpc.mockResolvedValue(response);
            const scopeId = buildProjectPaneScopeId(workspace.workspaceId, serverId);
            const screen = await renderScreen(<AppPaneProvider><ActiveProjectPane scopeId={scopeId}><ProjectTerminalSurface
                scopeId={scopeId} workspaceRefId={workspace.workspaceId} machineId={workspace.machineId}
                rootPath={workspace.rootPath} serverId={serverId} workspace={workspace} /></ActiveProjectPane></AppPaneProvider>);
            await vi.waitFor(() => expect(outputRpc.mock.calls.some(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_LIST)).toBe(true));
            await vi.waitFor(() => expect(screen.findAllByType(SurfaceStateCard).some(node => node.props.kind === 'unavailable')).toBe(true));
            expect(readSessionTerminalWorkspaceForScope(scopeId, EMPTY_TERMINAL_WORKSPACE)?.tabs ?? []).toEqual([]);
            await screen.unmount();
        } finally { await home.dispose(); }
    });

    it.each(['pending', 'refused'])('does not offer New terminal while running-Shell discovery is %s', async kind => {
        const serverId = `srv_census_new_${kind}`;
        const workspace = { serverId, workspaceId: 'accepted', machineId: 'machine', rootPath: '/accepted' };
        const refs = [{ id: workspace.workspaceId, serverId, machineId: workspace.machineId, rootPath: workspace.rootPath, createdAtMs: 1 }];
        const home = await serveCensusHome(serverId, refs);
        const census = createDeferred<{ ok: true; terminals: [] }>();
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({ status: 'ready', workspaceRefs: refs }));
            const machine = createMachineFixture({ id: workspace.machineId, activeAt: Date.now() });
            storage.setState({ machines: { [machine.id]: machine }, machineListByServerId: { [serverId]: [machine] } });
            outputRpc.mockImplementation(async () => kind === 'pending' ? census.promise
                : { ok: false, errorCode: 'terminal_forbidden', error: 'terminal_forbidden' });
            const scopeId = buildProjectPaneScopeId(workspace.workspaceId, serverId);
            const screen = await renderScreen(<AppPaneProvider><ActiveProjectPane scopeId={scopeId}><ProjectTerminalSurface
                scopeId={scopeId} workspaceRefId={workspace.workspaceId} machineId={workspace.machineId}
                rootPath={workspace.rootPath} serverId={serverId} workspace={workspace} /></ActiveProjectPane></AppPaneProvider>);
            await vi.waitFor(() => expect(outputRpc.mock.calls.some(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_LIST)).toBe(true));
            const expectedKind = kind === 'pending' ? 'loading' : 'unavailable';
            await vi.waitFor(() => expect(screen.findAllByType(SurfaceStateCard).some(node => node.props.kind === expectedKind)).toBe(true));
            const card = screen.findAllByType(SurfaceStateCard).find(node => node.props.kind === expectedKind)!;
            expect(card.props.action).toBeUndefined();
            expect(outputRpc.mock.calls.every(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_LIST)).toBe(true);
            await screen.unmount();
        } finally { census.resolve({ ok: true, terminals: [] }); await home.dispose(); }
    });

    it.each([
        { kind: 'offline', active: false, response: { ok: false, errorCode: 'terminal_unavailable', error: 'offline' } },
        { kind: 'unsupported', active: true, response: { ok: true, terminals: [] } },
        { kind: 'refused', active: true, response: { ok: false, errorCode: 'terminal_forbidden', error: 'terminal_forbidden' } },
        { kind: 'cwd-denied', active: true, response: { ok: true, terminals: [], machineShell: { ok: false, errorCode: 'terminal_cwd_denied', error: 'terminal_cwd_denied' } } },
        { kind: 'online', active: true, response: { ok: true, terminals: [], machineShell: { ok: true, cwd: '/accepted' } } },
        // The Machine's own shell needs Manage; a guest's shell in their own Project's folder doesn't.
        { kind: 'guest', active: true, response: { ok: true, terminals: [], machineShell: { ok: false, errorCode: 'machine_manage_required', error: 'machine_manage_required' } } },
    ] as const)('uses typed Shell availability for an empty Project pane: $kind', async ({ kind, active, response }) => {
        const serverId = `srv_shell_state_${kind}`;
        const workspace = { serverId, workspaceId: 'accepted', machineId: 'machine', rootPath: '/accepted' };
        const refs = [{ id: workspace.workspaceId, serverId, machineId: workspace.machineId, rootPath: workspace.rootPath, createdAtMs: 1 }];
        const machine = createMachineFixture({ id: workspace.machineId, active, activeAt: active ? Date.now() : 1 });
        const home = await serveCensusHome(serverId, refs, machine);
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({ status: 'ready', workspaceRefs: refs }));
            storage.setState({ machines: { [machine.id]: machine }, machineListByServerId: { [serverId]: [machine] } });
            publishMachineActivityForTest([machine]);
            outputRpc.mockResolvedValue(response);
            const scopeId = buildProjectPaneScopeId(workspace.workspaceId, serverId);
            const screen = await renderScreen(<AppPaneProvider><ActiveProjectPane scopeId={scopeId}><ProjectTerminalSurface
                scopeId={scopeId} workspaceRefId={workspace.workspaceId} machineId={workspace.machineId}
                rootPath={workspace.rootPath} serverId={serverId} workspace={workspace} /></ActiveProjectPane></AppPaneProvider>);
            await vi.waitFor(() => expect(outputRpc.mock.calls.some(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_LIST)).toBe(true));
            if (kind === 'online' || kind === 'guest') {
                await vi.waitFor(() => expect(screen.findAllByType(SessionTerminalWorkspaceView)).toHaveLength(1));
                expect(screen.findAllByType(SessionTerminalWorkspaceView)[0]!.props.emptyAction).toBeTypeOf('function');
            } else if (kind === 'offline') {
                await vi.waitFor(() => expect(screen.findByTestId('project-terminal-unreachable-text')).toBeTruthy());
                const cause = t('projects.checkouts.outOfReach', { machine: getMachineDisplayName(machine) ?? workspace.machineId });
                expect(screen.findByTestId('project-terminal-unreachable-text')!.props.children).toContain(cause);
                expect(screen.findByTestId('project-terminal-unreachable-text')!.props.children).toContain(t('terminalWorkspace.states.offlineEmpty'));
                expect(screen.findByTestId('project-terminal-unreachable-action')!.props.accessibilityLabel).toBe(t('common.retry'));
            } else {
                await vi.waitFor(() => expect(screen.findAllByType(SurfaceStateCard).some(node => node.props.kind === 'unavailable')).toBe(true));
                const card = screen.findAllByType(SurfaceStateCard).find(node => node.props.kind === 'unavailable')!;
                expect(card.props.title).toBe(kind === 'refused' ? t('machines.terminals.denied')
                    : kind === 'cwd-denied' ? t('terminalEmbedded.errors.cwdDenied')
                    : t('machines.terminals.unavailable'));
                if (kind === 'refused' || kind === 'cwd-denied') {
                    expect(card.props.diagnosticCode).toBe(kind === 'refused' ? 'terminal_forbidden' : 'terminal_cwd_denied');
                }
                expect(card.props.action).toBeUndefined();
            }
            await screen.unmount();
        } finally { await home.dispose(); }
    });

    it.each(['Open', 'embedded Open', 'new tab', 'split', 'Restart', 'shared', 'Session new tab'] as const)(
        'starts a sleeping computer only on its owner’s terminal press (%s)', async (gesture) => {
        const isShared = gesture === 'shared';
        const isSession = gesture === 'Session new tab';
        const serverId = `srv_asleep_${gesture.toLowerCase().replaceAll(' ', '_')}`;
        const workspace = { serverId, workspaceId: 'accepted', machineId: 'machine', rootPath: '/accepted' };
        const refs = [{ id: workspace.workspaceId, serverId, machineId: workspace.machineId, rootPath: workspace.rootPath, createdAtMs: 1 }];
        const managedId = 'managed-guest';
        const machine = createMachineFixture({ id: workspace.machineId, active: false, activeAt: 1, isShared, presenceProtocolVersion: 1,
            managedMachineRef: { homeId: serverId, managedId },
            managedInputRuntime: { nativeReady: false, wakeState: 'asleep', state: 'asleep', asleepWake: 'onSend', newSessionWake: { kind: 'available' } } });
        let managed = ManagedMachineV1Schema.parse({ id: managedId, homeId: serverId, custodianAccountId: 'bob',
            enrolledMachineId: machine.id, allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 4,
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            resource: { contributionRef: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, value: {} },
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false, homePower: true,
            observation: { availability: 'present', power: 'stopped', storage: 'retained', observedAt: 1 },
        });
        const starts: unknown[] = [];
        const home = await serveCensusHome(serverId, refs, machine, [], true, request => {
            if (request.path === '/v1/machines/managed/actions/get') {
                return Response.json(request.body && typeof request.body === 'object' && 'managedIds' in request.body
                    ? { items: [{ managedId, read: managed }] } : managed);
            }
            if (request.path === '/v1/machines/managed/actions/list') return Response.json({ machines: [managed] });
            if (!request.path.endsWith('/admit-control')) return;
            const admission = ManagedControlAdmissionInputV1Schema.parse(request.body);
            starts.push(admission.input);
            managed = { ...managed, intentRevision: 5 };
            return Response.json({ machine: managed, replayed: false });
        });
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({ status: 'ready', workspaceRefs: refs }));
            storage.setState({ machines: { [machine.id]: machine }, machineListByServerId: { [serverId]: [machine] } });
            publishMachineActivityForTest([machine]);
            const terminalId = 'woken-shell';
            const processRequests = () => outputRpc.mock.calls.filter(([request]) =>
                request.method === RPC_METHODS.DAEMON_TERMINAL_ENSURE || request.method === RPC_METHODS.DAEMON_TERMINAL_RESTART);
            outputRpc.mockImplementation(async ({ method }) => {
                if (method === RPC_METHODS.DAEMON_TERMINAL_LIST) throw Object.assign(new Error('target_unavailable'), { rpcErrorCode: 'target_unavailable' });
                if (method === RPC_METHODS.DAEMON_TERMINAL_ENSURE || method === RPC_METHODS.DAEMON_TERMINAL_RESTART) {
                    return { ok: true, terminalId, reused: false };
                }
                return { ok: true, terminalId, frames: [], nextByteOffset: 0, availableByteOffset: 0, droppedBeforeByteOffset: 0, done: true };
            });
            const sessionId = 'asleep-session';
            const scopeId = isSession ? createSessionPaneScopeId(sessionId, serverId) : buildProjectPaneScopeId(workspace.workspaceId, serverId);
            if (isSession) storage.getState().applySessions([createSessionFixture({
                id: sessionId, serverId, metadata: { machineId: machine.id, path: workspace.rootPath, host: machine.metadata?.host ?? 'guest' },
            })]);
            const tree = (restoredWorkspace?: SessionTerminalWorkspaceV1) => <AppPaneProvider>
                {isSession ? <RoutedSessionTerminal sessionId={sessionId} scopeId={scopeId} />
                    : <RoutedProjectTerminal scopeId={scopeId} workspace={workspace} workspaceRef={refs[0]!}
                        phone={false} restoredWorkspace={restoredWorkspace} />}
            </AppPaneProvider>;
            const savedShell = gesture !== 'Open' && !isShared && !isSession ? reduceSessionTerminalWorkspace({
                ...EMPTY_TERMINAL_WORKSPACE, ownerScope: { serverId, accountId: 'bob' },
            },
                { type: 'open', terminal: { id: 'saved-shell', target: { kind: 'workspace_shell', workspace } } }) : undefined;
            screen = await renderScreen(tree(savedShell));
            if (isShared) {
                await vi.waitFor(() => expect(screen!.findByTestId('project-terminal-unreachable-text')?.props.children)
                    .toContain(t('terminalWorkspace.states.offlineEmpty')));
                expect(screen.findAllByType(SurfaceStateCard)).toHaveLength(0);
                return;
            }
            const activePane = () => screen!.findAllByType(EmbeddedTerminalPane).find(node => node.props.focused);
            const ready = async () => {
                await vi.waitFor(() => expect(activePane()).toBeDefined());
                await act(async () => activePane()!.findByType('XtermBoundary').props.onReady(80, 24));
            };
            const requireIdle = async () => {
                await ready();
                await vi.waitFor(() => expect(activePane()!.props.controller.status).toBe('not-open'));
            };
            if (savedShell) await requireIdle();
            expect(starts).toHaveLength(0);
            if (gesture === 'Open') {
                await vi.waitFor(() => expect(screen!.findByType(SurfaceStateCard).props).toMatchObject({
                    kind: 'empty', title: t('terminalWorkspace.states.notOpen'), action: { label: t('common.open') },
                }));
                await act(async () => screen!.findByType(SurfaceStateCard).props.action.onPress());
            } else if (gesture === 'embedded Open') {
                await screen.pressByTestIdAsync('workspace-embedded-terminal-retry');
            } else if (isSession) {
                await screen.pressByTestIdAsync('session-terminal-empty-new-shell');
            } else if (gesture === 'new tab' || gesture === 'split') {
                const retire = gesture === 'split' ? registerSessionTerminalSplitMeasurements(scopeId,
                    () => ({ availableWidthPx: 1000, minimumTerminalWidthPx: 320 })) : undefined;
                try {
                    await screen.pressByTestIdAsync(`project-terminal-workspace-strip-${gesture === 'split' ? 'split' : 'new'}`);
                    await vi.waitFor(() => expect(readSessionTerminalWorkspaceForScope(scopeId)?.tabs
                        .flatMap(tab => tab.terminals)).toHaveLength(2));
                } finally { retire?.(); }
            } else {
                const workspaceView = screen.findByType(SessionTerminalWorkspaceView);
                expect(workspaceView.props.tabMenuItems('saved-shell')).toContainEqual(
                    expect.objectContaining({ id: 'restart', disabled: false }));
                await act(async () => workspaceView.props.onTabMenuSelect('saved-shell', 'restart'));
            }
            await ready();
            await vi.waitFor(() => expect(starts).toEqual([expect.objectContaining({ managedId, intent: 'start' })]));
            expect(processRequests()).toHaveLength(0);
            await vi.waitFor(() => {
                const machineName = activePane()!.props.machineName ?? t('common.machine');
                expect(activePane()!.findAllByType(SurfaceFreshnessLine).map(node => node.props.reason))
                    .toContain(t('managedWake.starting', { machine: machineName }));
            });
            await act(async () => {
                managed = { ...managed, intentRevision: 5, observation: { availability: 'present', power: 'running', storage: 'retained', observedAt: 2 } };
                const awake = { ...machine, active: true, activeAt: Date.now(), managedInputRuntime: undefined };
                await publishMachineInventoryForTest({ serverId, accountId: 'bob' }, [awake]);
                publishHomeAccountChange(serverId, [managedId], { source: 'socket', machineResourcesAffect: true });
            });
            await vi.waitFor(() => {
                expect(processRequests()).toHaveLength(1);
                expect(processRequests()[0]?.[0].method).toBe(gesture === 'Restart'
                    ? RPC_METHODS.DAEMON_TERMINAL_RESTART : RPC_METHODS.DAEMON_TERMINAL_ENSURE);
                expect(activePane()!.props.controller.status).toBe('connected');
            });
            if (gesture !== 'Open') return;
            const restored = JSON.parse(JSON.stringify(readSessionTerminalWorkspaceForScope(scopeId))) as SessionTerminalWorkspaceV1;
            await screen.unmount();
            await act(async () => {
                managed = { ...managed, observation: { availability: 'present', power: 'stopped', storage: 'retained', observedAt: 3 } };
                const asleep = { ...machine, activeAt: Date.now() + 1 };
                await publishMachineInventoryForTest({ serverId, accountId: 'bob' }, [asleep]);
                publishHomeAccountChange(serverId, [managedId], { source: 'socket', machineResourcesAffect: true });
                publishMachineActivityForTest([asleep]);
            });
            screen = await renderScreen(tree(restored));
            await ready();
            await vi.waitFor(() => expect(activePane()!.props.controller).toMatchObject({
                machineAsleep: true, error: 'terminal_machine_unreachable',
            }));
            expect(processRequests()).toHaveLength(1);
            expect(starts).toHaveLength(1);
        } finally { await screen?.unmount(); await home.dispose(); }
    });

    it('docks actual worker output from a subdirectory and retains its checkout across hide/reopen', async () => {
        const serverId = 'srv_output_checkout';
        const source = { id: 'source-ref', serverId, machineId: 'source-machine', rootPath: '/source', projectKey: 'project', createdAtMs: 1 };
        const worker = { ...source, id: 'worker-ref', machineId: 'worker-machine', rootPath: '/worker' };
        const unrelated = { ...worker, id: 'other-project', projectKey: 'other', rootPath: '/other' };
        const home = await serveCensusHome(serverId, [source, worker, unrelated],
            createMachineFixture({ id: source.machineId }), [createMachineFixture({ id: worker.machineId })]);
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({
                status: 'ready', workspaceRefs: [source, worker, unrelated],
            }));
            const scopeId = buildProjectPaneScopeId(source.id, serverId);
            const workspace = { serverId, workspaceId: source.id, machineId: source.machineId, rootPath: source.rootPath };
            const screen = await renderScreen(<AppPaneProvider><ActiveProjectPane scopeId={scopeId}><ProjectTerminalSurface scopeId={scopeId}
                workspaceRefId={source.id} machineId={source.machineId} rootPath={source.rootPath} serverId={serverId} workspace={workspace} /></ActiveProjectPane></AppPaneProvider>);
            const opener = await renderHook(useProjectCommandOutputOpener, { wrapper: ({ children }) =>
                <ProjectCommandOutputHost scopeId={scopeId}>{children}</ProjectCommandOutputHost> });
            const operation: ActionOperationProjection = { serverId, observation: 'available', isUnavailableProjection: false,
                snapshot: ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: 'worker-run', revision: 1, actionId: 'projects.script.run', state: 'running',
                    scope: { accountId: 'bob', machineId: worker.machineId }, title: 'Check', createdAt: 1, startedAt: 1, cancellation: 'supported',
                    domainRef: { kind: 'projectCommand', purpose: 'script', serverId, machineId: worker.machineId,
                        workspaceRefId: worker.id, cwd: '/worker/packages/check', terminalId: 'worker-pty' } }) };
            let current = operation.snapshot;
            outputRpc.mockImplementation(async (request: { method: string; payload: unknown }) => {
                if (request.method === RPC_METHODS.DAEMON_TERMINAL_LIST) return { ok: true, terminals: [], machineShell: { ok: true, cwd: source.rootPath } };
                expect(request.method).toBe(ACTION_OPERATION_RPC_METHODS_V2.get);
                expect(request.payload).toEqual({ operationId: operation.snapshot.operationId });
                return { kind: 'found', operation: current };
            });
            const staleOperation = { ...operation, snapshot: { ...operation.snapshot,
                domainRef: { kind: 'projectCommand' as const, purpose: 'setup' as const, serverId, machineId: source.machineId,
                    workspaceRefId: source.id, cwd: source.rootPath, terminalId: 'source-pty' } } };
            let opened = false;
            await act(async () => { opened = await opener.getCurrent().open(staleOperation, { title: 'Check', fallbackToDetail: false }); });
            expect(opened, JSON.stringify({ opensInTerminal: opener.getCurrent().opensInTerminal,
                rpc: outputRpc.mock.calls.map(([request]) => ({ method: request.method, machineId: request.machineId })),
                profileScope: storage.getState().profileScope,
                rowsStatus: storage.getState().projectAccountRows?.status,
                paths: home.requests.map(request => request.path),
            })).toBe(true);
            const output = screen.findAllByType(WorkspaceEmbeddedTerminalPane).find(node => node.props.attachedTerminalId === 'worker-pty');
            expect(output?.props).toMatchObject({ machineId: worker.machineId, workspaceRefId: worker.id,
                rootPath: '/worker/packages/check', workspace: { serverId, workspaceId: worker.id, machineId: worker.machineId, rootPath: worker.rootPath } });
            const tabs = readVisibleSessionTerminalTabsForScope(scopeId);
            expect(tabs).toHaveLength(1);
            const outputMember = tabs[0]!.terminals[0]!;
            expect(await invoke({ actionId: 'session.terminals.open_in_details', input: { scopeId, terminalId: outputMember.id } })).toMatchObject({ ok: true });
            expect(readVisibleSessionTerminalTabsForScope(scopeId)).toEqual([]);
            await act(async () => { opened = await opener.getCurrent().open(operation, { title: 'Check', fallbackToDetail: false }); });
            expect(opened).toBe(true);
            expect(readVisibleSessionTerminalTabsForScope(scopeId)[0]?.terminals[0]?.id).toBe(outputMember.id);
            const wrongProject = { ...operation, snapshot: { ...operation.snapshot,
                domainRef: { kind: 'projectCommand' as const, purpose: 'script' as const,
                    serverId, machineId: worker.machineId, workspaceRefId: unrelated.id, cwd: unrelated.rootPath, terminalId: 'unrelated-pty' } } };
            current = wrongProject.snapshot;
            await act(async () => { opened = await opener.getCurrent().open(wrongProject, { title: 'Other', fallbackToDetail: false }); });
            expect(opened).toBe(false);
            expect(readSessionTerminalWorkspaceForScope(scopeId)?.tabs).toHaveLength(1);
            await opener.unmount();
            await screen.unmount();
        } finally { await home.dispose(); }
    });
    it('keeps its rows, key rail and seated Find bar above a floating tab bar by the bar\'s measured height', async () => {
        const serverId = 'srv_project_terminal_clearance';
        const workspace = { serverId, workspaceId: 'accepted', machineId: 'machine', rootPath: '/accepted' };
        const workspaceRefs = [{ id: workspace.workspaceId, serverId, machineId: workspace.machineId,
            rootPath: workspace.rootPath, projectKey: 'project', createdAtMs: 1 }];
        const home = await serveCensusHome(serverId, workspaceRefs);
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({ status: 'ready', workspaceRefs }));
            outputRpc.mockResolvedValue({ ok: true, terminals: [], machineShell: { ok: true, cwd: workspace.rootPath } });
            const scopeId = buildProjectPaneScopeId(workspace.workspaceId, serverId);
            // The bottom space the surface reserves under its terminal workspace: every ancestor's bottom padding.
            const reservedBelowTerminal = async (chromeHeight: number) => {
                await vi.waitFor(() => expect(home.requests.some(request => request.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`)).toBe(true));
                const screen = await renderScreen(<SessionCockpitBottomChromeHeightContext.Provider value={chromeHeight}>
                    <AppPaneProvider><ProjectTerminalSurface scopeId={scopeId} workspaceRefId={workspace.workspaceId}
                        machineId={workspace.machineId} rootPath={workspace.rootPath} serverId={serverId} workspace={workspace} /></AppPaneProvider>
                </SessionCockpitBottomChromeHeightContext.Provider>);
                await vi.waitFor(() => expect(screen.findByTestId('project-terminal-workspace-root'), screen.getTextContent()).not.toBeNull());
                let node = screen.findByTestId('project-terminal-workspace-root')?.parent ?? null;
                let reserved = 0;
                for (; node; node = node.parent) {
                    if (typeof node.type === 'string') reserved += Number(StyleSheet.flatten(node.props.style)?.paddingBottom ?? 0);
                }
                await screen.unmount();
                return reserved;
            };
            expect(await reservedBelowTerminal(84)).toBe(84);
            expect(await reservedBelowTerminal(0)).toBe(0);
        } finally { await home.dispose(); }
    });

    it('uses pushed Machine presence and keeps its admitted terminal identity across disconnect/reconnect', async () => {
        const serverId = 'srv_project_terminal_expiry';
        const workspace = { serverId, workspaceId: 'accepted', machineId: 'machine', rootPath: '/accepted' };
        const machine = createMachineFixture({ id: workspace.machineId, activeAt: Date.now(), presenceProtocolVersion: 1 });
        const home = await serveCensusHome(serverId, [{ ...workspace, id: workspace.workspaceId, projectKey: 'project', createdAtMs: 1 }], machine);
        const previous = storage.getState();
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            applyProjectAccountRowsFixture(storage, { workspaceRefs: [{ ...workspace, id: workspace.workspaceId, createdAtMs: 1 }] });
            await publishMachineInventoryForTest({ serverId, accountId: 'bob' }, [machine]);
            vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
            const screen = await renderScreen(<AppPaneProvider><WorkspaceEmbeddedTerminalPane scopeId="expiry-terminal"
                machineId={machine.id} serverId={serverId} rootPath={workspace.rootPath} workspace={workspace}
                attachedTerminalId={null} terminalKey="expiry-terminal" /></AppPaneProvider>);
            expect(screen.findByType(EmbeddedTerminalPane).props.controller.status).toBe('connecting');
            await act(async () => { vi.advanceTimersByTime(60_001); });
            expect(screen.findByType(EmbeddedTerminalPane).props.controller.status).toBe('connecting');
            await act(async () => { storage.getState().applyMachines([
                { ...machine, active: false, activeAt: Date.now() },
            ], false, { sourceServerId: serverId, sourceAccountId: 'bob' }); });
            expect(screen.findByType(EmbeddedTerminalPane).props.controller).toMatchObject({ status: 'error', error: 'terminal_machine_unreachable' });
            expect(screen.findByType(EmbeddedTerminalPane).props.nativeSurfaceKey).toBe('expiry-terminal');
            await act(async () => { storage.getState().applyMachines([
                { ...machine, active: true, activeAt: Date.now() + 1 },
            ], false, { sourceServerId: serverId, sourceAccountId: 'bob' }); });
            expect(screen.findByType(EmbeddedTerminalPane).props.controller.status).toBe('connecting');
            await screen.unmount();
        } finally { vi.useRealTimers(); storage.setState(previous); await home.dispose(); }
    });

    it('sends Ctrl-C only to an interactive service attachment and hides both attachment modes without closing the process', async () => {
        const serverId = 'srv_project_service_input';
        const ref = { id: 'accepted', serverId, machineId: 'machine', rootPath: '/accepted', projectKey: 'project', createdAtMs: 1 };
        const home = await serveCensusHome(serverId, [ref]);
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({ status: 'ready', workspaceRefs: [ref] }));
            const workspace = { serverId, workspaceId: ref.id, machineId: ref.machineId, rootPath: ref.rootPath };
            const scopeId = buildProjectPaneScopeId(ref.id, serverId);
            const heldRead = createDeferred<unknown>();
            outputRpc.mockImplementation(async request => {
                if (request.method === RPC_METHODS.DAEMON_TERMINAL_LIST) return { ok: true, terminals: [], machineShell: { ok: true, cwd: ref.rootPath } };
                if (request.method === RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES) return heldRead.promise;
                if (request.method === RPC_METHODS.DAEMON_TERMINAL_STREAM_INPUT) return { ok: true };
                throw new Error(`Unexpected attachment RPC ${request.method}`);
            });
            const screen = await renderScreen(<AppPaneProvider><ProjectTerminalSurface scopeId={scopeId}
                workspaceRefId={ref.id} machineId={ref.machineId} rootPath={ref.rootPath} serverId={serverId} workspace={workspace} /></AppPaneProvider>);
            await vi.waitFor(() => expect(screen.findByTestId('project-terminal-workspace-root')).not.toBeNull());
            // Captured terminalView shape: TS-WAVE-AGENT-B/composed-b-snapshot-resume1708.json.
            // Only identities/paths are substituted for this served Home; interactive is supervisor-produced.
            const target = { kind: 'terminal_view' as const, machineId: ref.machineId, terminalId: 'service-pty',
                terminalKey: 'project-service:9fded4d7dbc39da35b54b3936971b46be90628dec0acc8eecaee5d96b064b4bb',
                cwd: ref.rootPath, workspace, interactive: true as const };
            for (const interactive of [true, false]) {
                const { interactive: _interactive, ...outputTarget } = target;
                expect(await invoke({ actionId: 'session.terminals.open', input: { scopeId,
                    target: interactive ? target : { ...outputTarget, terminalId: 'log-pty' }, title: interactive ? 'Web' : 'Logs' } })).toMatchObject({ ok: true });
                const pane = () => screen.findByType(EmbeddedTerminalPane).props.controller;
                await vi.waitFor(() => expect(pane().status).toBe('connected'));
                expect(pane().readOnly).toBe(!interactive);
                outputRpc.mockClear();
                await act(async () => { pane().onInput('\u0003'); });
                if (interactive) {
                    await vi.waitFor(() => expect(outputRpc.mock.calls.filter(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_STREAM_INPUT)
                        .map(([request]) => request.payload)).toContainEqual(expect.objectContaining({ terminalId: 'service-pty', event: { t: 'text', text: '\u0003' } })));
                } else {
                    expect(await pane().onPaste('ignored')).toMatchObject({ kind: 'ignore', reason: 'read_only' });
                }
                const member = readSessionTerminalWorkspaceForScope(scopeId)!.tabs[0]!.terminals[0]!;
                expect(await invoke({ actionId: 'session.terminals.close', input: { scopeId, terminalId: member.id } })).toMatchObject({ ok: true });
                expect(outputRpc.mock.calls.every(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_STREAM_INPUT
                    || request.method === RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES || request.method === RPC_METHODS.DAEMON_TERMINAL_LIST)).toBe(true);
                if (!interactive) expect(outputRpc.mock.calls.some(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_STREAM_INPUT)).toBe(false);
            }
            const terminalRef = { current: null };
            const sessionAttachment = await renderHook(() => useSessionEmbeddedTerminalPty({ sessionId: 'service-session', serverId,
                terminalMode: 'workspace_shell', terminalTarget: target, terminalKey: 'service-session-input', terminalRef }));
            await vi.waitFor(() => expect(sessionAttachment.getCurrent().status).toBe('connected'));
            expect(sessionAttachment.getCurrent().readOnly).toBe(false);
            outputRpc.mockClear();
            act(() => { sessionAttachment.getCurrent().onInput('\u0003'); });
            await vi.waitFor(() => expect(outputRpc.mock.calls.some(([request]) => request.method === RPC_METHODS.DAEMON_TERMINAL_STREAM_INPUT)).toBe(true));
            await sessionAttachment.unmount();
            await screen.unmount();
        } finally { await home.dispose(); }
    });

    it('opens an admitted shell without a Session, then preserves labels, split identity and borrowed-view close', async () => {
        const serverIdentityId = 'srv_project_terminal_pane';
        const ref = { id: 'accepted', serverId: serverIdentityId, machineId: 'machine', rootPath: '/accepted', projectKey: 'project', createdAtMs: 1 };
        const checkout = { ...ref, id: 'selected-checkout', rootPath: '/accepted-worktree' };
        const home = await serveCensusHome(serverIdentityId, [ref, checkout]);
        let retireMeasurements: (() => void) | undefined;
        try {
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            const serverId = home.homes.project!.id;
            expect(serverId).toBe(serverIdentityId);
            const workspace = { serverId, workspaceId: checkout.id, machineId: checkout.machineId, rootPath: checkout.rootPath };
            await vi.waitFor(() => expect(readCurrentProjectAccountRows(storage.getState())).toMatchObject({
                status: 'ready', workspaceRefs: [ref, checkout],
            }));
            outputRpc.mockResolvedValue({ ok: true, terminals: [], machineShell: { ok: true, cwd: workspace.rootPath } });
            const scopeId = buildProjectPaneScopeId(ref.id, serverId);
            const sessions = storage.getState().sessions;
            const screen = await renderScreen(<AppPaneProvider><ProjectTerminalSurface scopeId={scopeId}
                workspaceRefId={ref.id} machineId={ref.machineId} rootPath={ref.rootPath} serverId={serverId} /></AppPaneProvider>);
            // Even registered base-root props cannot replace a missing accepted checkout address.
            expect(screen.findByTestId('project-terminal-workspace-root')).toBeNull();
            expect(readSessionTerminalWorkspaceForScope(scopeId)?.tabs ?? []).toEqual([]);
            await screen.update(<AppPaneProvider><ProjectTerminalSurface scopeId={scopeId}
                workspaceRefId={ref.id} machineId={ref.machineId} rootPath={ref.rootPath} serverId={serverId}
                workspace={workspace} /></AppPaneProvider>);
            await vi.waitFor(() => expect(screen.findByTestId('project-terminal-workspace-root'), JSON.stringify({
                content: screen.getTextContent(), profileScope: storage.getState().profileScope,
                rows: storage.getState().projectAccountRows,
                testIds: screen.tree.findAll(node => typeof node.type === 'string' && typeof node.props.testID === 'string').map(node => node.props.testID),
            })).not.toBeNull());
            await screen.pressByTestIdAsync('project-terminal-workspace-strip-new');
            await vi.waitFor(() => expect(readSessionTerminalWorkspaceForScope(scopeId)?.tabs).toHaveLength(1));
            // The genuine UI intent remains lazy until the renderer is ready;
            // it must not be mistaken for an external caller needing admission now.
            expect(home.requests.filter(request => request.path === '/v1/artifacts' && request.method === 'POST')).toEqual([]);
            const original = readSessionTerminalWorkspaceForScope(scopeId)!.tabs[0].terminals[0];
            expect(original.target).toMatchObject({ kind: 'workspace_shell', workspace });
            expect(storage.getState().sessions).toBe(sessions);
            const pendingActionApproval = { scope: { serverId, accountId: 'bob' }, artifactId: 'approval-own-open', actionId: 'machines.terminal.open' as const };
            act(() => { expect(setSessionTerminalPendingActionApproval(scopeId, original.id, pendingActionApproval)).toBe(true); });
            expect(await invoke({ actionId: 'session.terminals.rename', input: { scopeId, terminalId: original.id, title: 'Build shell' } })).toMatchObject({ ok: true });
            retireMeasurements = registerSessionTerminalSplitMeasurements(scopeId, () => ({ availableWidthPx: 1000, minimumTerminalWidthPx: 320 }));
            const split = await invoke({ actionId: 'session.terminals.split', input: { scopeId,
                target: { kind: 'terminal_view', machineId: ref.machineId, terminalId: 'task-pty', terminalKey: 'task-output', cwd: ref.rootPath } } });
            expect(split).toMatchObject({ ok: true });
            if (!('terminalId' in split) || !split.terminalId) throw new Error('Expected borrowed view');
            expect(await invoke({ actionId: 'session.terminals.detach', input: { scopeId, terminalId: original.id } })).toMatchObject({ ok: true });
            expect(readSessionTerminalWorkspaceForScope(scopeId)?.tabs.flatMap(tab => tab.terminals).find(member => member.id === original.id))
                .toMatchObject({ title: 'Build shell', target: { workspace }, pendingActionApproval });
            act(() => { expect(setSessionTerminalPendingActionApproval(scopeId, original.id, null)).toBe(true); });
            expect(await invoke({ actionId: 'session.terminals.close', input: { scopeId, terminalId: split.terminalId } })).toMatchObject({ ok: true });
            expect(readSessionTerminalWorkspaceForScope(scopeId)?.tabs.flatMap(tab => tab.terminals).map(member => member.id)).toEqual([original.id]);
            expect(home.requests.filter(request => request.path.includes('/rpc'))).toEqual([]);
            const key = buildProjectTerminalKey({ serverId, accountId: 'bob' }, workspace, original.id);
            replaceTerminalSurfaceState(key, { ...createEmptyTerminalSurfaceState(), terminalId: 'private-pty', output: 'private output' });
            act(() => { applyProjectAccountRowsFixture(storage, { workspaceRefs: [], revisionsByPhysicalKey: {
                [buildProjectAccountRowPhysicalKeyV1({ kind: 'workspace-ref', serverId, id: checkout.id })]: 1,
                [buildProjectAccountRowPhysicalKeyV1({ kind: 'workspace-ref', serverId, id: ref.id })]: 1,
            } }); });
            await vi.waitFor(() => expect(screen.findByTestId('project-terminal-workspace-root')).toBeNull());
            expect(readTerminalSurfaceState(key)?.output).toBe('');
            await screen.unmount();
        } finally { retireMeasurements?.(); await home.dispose(); }
    });
});
