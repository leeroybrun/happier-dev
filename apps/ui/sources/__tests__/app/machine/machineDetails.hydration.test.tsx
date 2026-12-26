import React from 'react';
import { act } from 'react-test-renderer';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createDeferred, createMachineFixture, flushHookEffects, standardCleanup } from '@/dev/testkit';
import { publishMachineInventoryForTest } from '@/dev/testkit/harness/machinePresence';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { installTerminalRouteCommonModuleMocks } from '@/__tests__/routes/(app)/terminal/terminalRouteTestHelpers';
import { arrangeMachineDetailsHomeForTests, initializeMachineDetailsRuntimeForTests } from './machineDetailsRuntimeHarness';
import { createSessionFixture, createSessionListRenderableSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { installRealActionExecutorModuleLoader } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { DaemonExecutionRunEntrySchema } from '@happier-dev/protocol/daemon/executionRuns';
import { MachineReadBatchRequestV1Schema } from '@happier-dev/protocol/machines/machineReadBatchV1';
import { RPC_ERROR_CODES, RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import { socketRpcCodec } from '@happier-dev/sync-client';
import { resolveSessionAutoResumeAdmissionV1 } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';

const stopDialogs = vi.hoisted(() => ({ alert: vi.fn(), confirm: vi.fn(async () => true),
    alertAsync: vi.fn<typeof import('@/modal').Modal.alertAsync>() }));
const routeParams = vi.hoisted(() => ({ current: { id: 'machine-missing' } as Record<string, string> }));
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({
    spies: stopDialogs,
}).module);

installTerminalRouteCommonModuleMocks({
    router: async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({ params: () => routeParams.current }).module,
});
const network = await initializeMachineDetailsRuntimeForTests();
const disposeActionExecutorLoader = await installRealActionExecutorModuleLoader();
afterAll(disposeActionExecutorLoader);
const MachineDetailScreen = (await import('@/components/machines/page/MachinePageScreen')).MachinePageScreen;
// Runs live on the Runs and workflows page (lab machine-surfaces-1204), which asks only once presence answers.
const MachineRunsPage = (await import('@/components/machines/page/MachineSubPageScreen')).MachineSubPageScreen;
stopDialogs.alertAsync.mockImplementation(async (title, message, buttons) => {
    stopDialogs.alert(title, message, buttons);
    buttons?.find(button => button.text === 'runs.stop.stopSession')?.onPress?.();
});

let home: Awaited<ReturnType<typeof arrangeMachineDetailsHomeForTests>> | undefined;
let deferred: ReturnType<typeof createDeferred<readonly Machine[]>> | undefined;
afterEach(async () => {
    deferred?.resolve([]);
    deferred = undefined;
    await standardCleanup();
    await home?.dispose();
    home = undefined;
    stopDialogs.alert.mockClear();
    stopDialogs.confirm.mockClear();
    routeParams.current = { id: 'machine-missing' };
});

describe('MachineDetailScreen canonical Stop fallback', () => {
    it('invokes eligible Voice run Stop through the actual scoped executor', async () => {
        const machine = createMachineFixture({ id: 'voice-stop-machine', activeAt: Date.now() });
        const session = createSessionFixture({ id: 'voice-stop-session', active: true,
            metadata: { ...createSessionFixture().metadata!, machineId: machine.id } });
        home = await arrangeMachineDetailsHomeForTests(network, {
            serverUrl: 'https://machine-voice-stop.example.test', machines: [machine], sessions: [session],
            settings: { experiments: true, featureToggles: { voice: true, 'execution.runs': true },
                actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1,
                    approvalWaivedSurfaces: { 'execution.run.stop': ['voice'] } }) },
        });
        home.storage.setState({ sessions: { [session.id]: { ...session, serverId: home.home.id } } });
        network.setRpcResponder(async request => {
            const decoded = await socketRpcCodec.decodeRequestParams({ mode: 'plain' }, request.payload,
                `${request.targetId}:${request.method}`);
            return await socketRpcCodec.encodeResponse({ mode: 'plain' }, { ok: true }, decoded.callId);
        });
        const { getActionSpec } = await import('@happier-dev/protocol/actions/actionSpecs');
        const { createVoiceToolHandlers } = await import('@/voice/tools/handlers');
        const name = getActionSpec('execution.run.stop').bindings?.voiceClientToolName;
        expect(name).toBeTruthy();
        const handlers = createVoiceToolHandlers({ resolveSessionId: () => session.id });
        const result = JSON.parse(await handlers[name!]!({ sessionId: session.id, runId: 'voice-run' },
            { serverId: home.home.id }));
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
        expect(network.requests.filter(request => request.method === SESSION_RPC_METHODS.EXECUTION_RUN_STOP)
            .map(request => ({ serverUrl: request.serverUrl, targetId: request.targetId })))
            .toEqual([{ serverUrl: home.home.serverUrl, targetId: session.id }]);
    });

    it.each(['abort', 'account-retirement'] as const)(
        'does not issue cold Session Stop after %s during the exact-Home snapshot read', async interruption => {
            const machine = createMachineFixture({ id: 'cold-stop-machine', activeAt: Date.now() });
            const session = createSessionFixture({ id: 'cold-stop-session', active: true,
                metadata: { ...createSessionFixture().metadata!, machineId: machine.id } });
            home = await arrangeMachineDetailsHomeForTests(network, {
                serverUrl: `https://machine-stop-cold-${interruption}.example.test`, machines: [machine], sessions: [session],
                settings: { actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1,
                    approvalWaivedSurfaces: { 'session.stop': ['ui'] } }) },
            });
            home.storage.setState({ sessions: {}, sessionListRowsByServerId: {} });
            const controller = new AbortController();
            const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
            const account = await captureLazyActionAccountContext(home.home.id, controller.signal);
            let boundaryEntered = false;
            const released = createDeferred<void>();
            home.state.beforeSessionRead = async () => { boundaryEntered = true; await released.promise; };
            network.setRpcResponder(async request => {
                const decoded = await socketRpcCodec.decodeRequestParams({ mode: 'plain' }, request.payload,
                    `${request.targetId}:${request.method}`);
                return await socketRpcCodec.encodeResponse({ mode: 'plain' }, { status: 'stopped' }, decoded.callId);
            });
            const { stopSessionUsingCanonicalStrategy } = await import('@/sync/ops/sessionStopStrategy');
            // The caller supplies its real admitted lifetime, not a newly resolved Home Account.
            const invocation = { sessionId: session.id, serverId: home.home.id, stopIntent: 'lifecycle_control' as const,
                scope: account.accountLifetime.scope, isCurrent: account.accountLifetime.isCurrent, signal: controller.signal };
            const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
            const stopped = interruption === 'abort'
                ? createDefaultActionExecutor().execute('session.stop', { sessionId: session.id },
                    { surface: 'ui', serverId: home.home.id, signal: controller.signal })
                : stopSessionUsingCanonicalStrategy(invocation);
            try {
                await vi.waitFor(() => expect(boundaryEntered).toBe(true));
                if (interruption === 'abort') controller.abort();
                else {
                    const { TokenStorage } = await import('@/auth/storage/tokenStorage');
                    const { createAccountTokenForTests } = await import('@/dev/testkit/harness/homeGovernanceHarness');
                    expect(await TokenStorage.setCredentialsForServerUrl(home.home.serverUrl,
                        { serverId: home.home.id }, { token: createAccountTokenForTests('replacement-account') })).toBe(true);
                    await network.setAccount(home.home.serverUrl, 'replacement-account');
                }
                expect(account.accountLifetime.isCurrent()).toBe(false);
                released.resolve();
                if (interruption === 'abort') expect(await stopped).toMatchObject({
                    ok: false, errorCode: 'cancelled',
                });
                else expect(await stopped).toMatchObject({ success: false, reason: 'failed', errorCode: 'action_account_scope_changed' });
                expect(network.httpRequests.filter(request => request.method === 'PATCH'
                    && request.url.includes(`/sessions/${session.id}`))).toEqual([]);
                expect(network.requests.filter(request => request.method === RPC_METHODS.STOP_SESSION
                    || request.method === 'killSession')).toEqual([]);
            } finally {
                released.resolve();
                account.dispose();
            }
        },
    );

    it.each(['disabled', 'refused', 'requested', 'unavailable', 'route-home'] as const)(
        'preserves %s session.stop settlement after an issued run Stop fails', async settlement => {
            const machine = createMachineFixture({ id: 'machine-missing', activeAt: Date.now() });
            const session = createSessionFixture({ id: 'stop-session', active: true,
                metadata: { ...createSessionFixture().metadata!, machineId: machine.id } });
            const actionsSettingsV1 = ActionsSettingsV1Schema.parse({ v: 1,
                approvalWaivedSurfaces: { 'execution.run.stop': ['ui'], 'session.stop': ['ui'] },
                ...(settlement === 'disabled' ? { actions: { 'session.stop': { disabledSurfaces: ['ui'] } } } : {}),
            });
            home = await arrangeMachineDetailsHomeForTests(network, {
                serverUrl: `https://machine-stop-${settlement}.example.test`, machines: [machine], sessions: [session],
                settings: { actionsSettingsV1 },
            });
            routeParams.current = { id: machine.id, page: 'runs' };
            if (settlement === 'route-home') {
                routeParams.current = { id: machine.id, serverId: home.home.id, page: 'runs' };
                const focused = await network.addHome('https://machine-stop-focused-elsewhere.example.test', 'focused-account');
                const { setActiveServerId, getActiveServerId } = await import('@/sync/domains/server/serverProfiles');
                const { resolveRoutineServerSelectionScope } = await import('@/sync/domains/server/selection/serverSelectionScope');
                const { Platform } = await import('react-native');
                const { isDesktopHost } = await import('@/utils/platform/desktopHost');
                const { restoreConnectionToActiveServer } = await import('@/sync/runtime/orchestration/connectionManager');
                await setActiveServerId(focused.id, { scope: resolveRoutineServerSelectionScope(Platform.OS, isDesktopHost()) });
                await restoreConnectionToActiveServer({ token: focused.token });
                await home.sync.awaitBootstrapForegroundAcquisition();
                expect(getActiveServerId()).toBe(focused.id);
                home.storage.setState({ machineListByServerId: { ...home.storage.getState().machineListByServerId,
                    [home.home.id]: [machine] } });
            }
            home.storage.setState({ sessions: { [session.id]: { ...session, serverId: home.home.id } } });
            const run = DaemonExecutionRunEntrySchema.parse({
                happyHomeDir: '/test/happier', pid: 123, happySessionId: session.id,
                runId: 'stop-run', callId: 'call', sidechainId: 'side', intent: 'review',
                backendTarget: { kind: 'backend', backendId: 'codex' },
                runClass: 'bounded', ioMode: 'request_response', retentionPolicy: 'ephemeral',
                status: 'running', startedAtMs: 1, updatedAtMs: 1,
            });
            network.setRpcResponder(async request => {
                const decoded = await socketRpcCodec.decodeRequestParams({ mode: 'plain' }, request.payload,
                    `${request.targetId}:${request.method}`);
                const response = request.method === RPC_METHODS.DAEMON_EXECUTION_RUNS_LIST ? { runs: [run] }
                    : request.method === SESSION_RPC_METHODS.EXECUTION_RUN_STOP
                        ? { ok: false, error: 'Run control failed', errorCode: 'execution_run_failed' }
                    : request.method === RPC_METHODS.STOP_SESSION
                        ? settlement === 'unavailable' ? { error: 'RPC method not available', errorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE }
                            : settlement === 'refused' ? { status: 'incomplete', reason: 'destroy_failed' } : { status: 'requested' }
                    : request.method === 'killSession'
                        ? { success: false, message: 'RPC method not available', errorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE }
                    : {};
                return await socketRpcCodec.encodeResponse({ mode: 'plain' }, response, decoded.callId);
            });
            const fallbackConfirmation = createDeferred<void>();
            stopDialogs.alertAsync.mockImplementationOnce(async (title, message, buttons) => {
                stopDialogs.alert(title, message, buttons);
                await fallbackConfirmation.promise;
                buttons?.find(button => button.text === 'runs.stop.stopSession')?.onPress?.();
            });
            // Republish the Machine as Sync hydrated it: a bare fixture row has no content mode, so its Machine RPC is refused.
            await publishMachineInventoryForTest({ serverId: home.home.id, accountId: home.home.accountId },
                [home.storage.getState().machines[machine.id] ?? machine]);
            const screen = await home.render(MachineRunsPage);
            await vi.waitFor(() => expect(screen.findAllByProps({ accessibilityLabel: 'runs.stop.stopRunA11y' }).length).toBeGreaterThan(0));
            if (settlement === 'route-home') {
                // Open the Session in the now-focused Home after the earlier Account's cache is retired.
                await act(async () => {
                    expect(await home!.sync.ensureSessionVisibleForMessageRoute(session.id, {
                        serverId: home!.home.id, hydrateMessages: false, includeTurnsProjection: false,
                    })).toMatchObject({ kind: 'available' });
                });
                expect(home.storage.getState().sessions[session.id]).toMatchObject({ serverId: home.home.id, active: true });
            }
            const stop = screen.findAllByProps({ accessibilityLabel: 'runs.stop.stopRunA11y' })[0]!.props.onPress;
            let stopping: Promise<void> | undefined;
            try {
                await act(async () => {
                    stopping = stop();
                    await flushHookEffects({ cycles: 2, turns: 2 });
                });
                await vi.waitFor(() => expect(stopDialogs.alert).toHaveBeenCalledWith(
                    'runs.stop.stopRunFailedTitle', 'runs.stop.stopRunFailedBody',
                    expect.arrayContaining([expect.objectContaining({ text: 'runs.stop.stopSession', onPress: expect.any(Function) })]),
                ));
                expect(network.requests.filter(request => request.method === RPC_METHODS.STOP_SESSION)).toEqual([]);
            } finally {
                await act(async () => {
                    fallbackConfirmation.resolve();
                    await stopping;
                    await flushHookEffects({ cycles: 2, turns: 2 });
                });
            }
            // A genuine issued run failure, not a pre-issuance policy/setup refusal, offers fallback.
            expect(network.requests.some(request => request.method === SESSION_RPC_METHODS.EXECUTION_RUN_STOP)).toBe(true);
            expect(network.requests.filter(request => request.method === SESSION_RPC_METHODS.EXECUTION_RUN_STOP
                || request.method === RPC_METHODS.DAEMON_EXECUTION_RUNS_LIST).every(request => request.serverUrl === home!.home.serverUrl)).toBe(true);
            expect(stopDialogs.confirm).not.toHaveBeenCalled();
            const stopEffects = network.requests.filter(request => request.method === RPC_METHODS.STOP_SESSION);
            if (settlement === 'disabled') {
                expect(stopEffects).toEqual([]);
                expect(stopDialogs.alert).toHaveBeenCalledWith('common.error', 'actionConfirmations.turnedOffUnnamedMessage');
            } else {
                expect(stopEffects.map(request => ({ serverUrl: request.serverUrl, machineId: request.targetId })), JSON.stringify({
                    alerts: stopDialogs.alert.mock.calls,
                    sessionReads: network.httpRequests.map(request => request.url).filter(url => url.includes(`/sessions/${session.id}`)),
                }))
                    .toEqual([{ serverUrl: home.home.serverUrl, machineId: machine.id }]);
                if (settlement === 'refused') expect(stopDialogs.alert).toHaveBeenCalledWith('common.error',
                    'Session stop incomplete: destroy_failed');
                else if (settlement === 'unavailable') expect(stopDialogs.alert).toHaveBeenCalledWith('errors.daemonUnavailableTitle',
                    expect.any(String), expect.arrayContaining([expect.objectContaining({ text: 'common.retry', onPress: expect.any(Function) })]));
                else expect(stopDialogs.alert.mock.calls.filter(([title]) => title !== 'runs.stop.stopRunFailedTitle')).toEqual([]);
                const state = home.storage.getState();
                if (settlement === 'route-home') {
                    // The Machine page intentionally focuses the Home named by its route.
                    // The separate explicit-Home strategy test covers ambient same-id data.
                    expect(state.profileScope).toMatchObject({ serverId: home.home.id, accountId: 'machine-viewer' });
                    expect(state.settingsScope).toMatchObject({ serverId: home.home.id, accountId: 'machine-viewer' });
                }
                // A request receipt leaves the Session in its Home until the lifecycle update arrives.
                expect(state.sessions[session.id]).toMatchObject({ serverId: home.home.id, active: true });
                // The fallback uses lifecycle_control and leaves ordinary-message wake eligible.
                expect(readSessionOwnerMetadataView(state.sessions[session.id])?.sessionExplicitStopV1).toBeUndefined();
                expect(resolveSessionAutoResumeAdmissionV1({ metadata: readSessionOwnerMetadataView(state.sessions[session.id]),
                    archivedAt: null, authorityAvailable: true, machineAvailable: true })).toBe('eligible');
            }
            expect(screen.findAllByProps({ accessibilityLabel: 'runs.stop.stopRunA11y' })[0]!.props.disabled).toBe(false);
        },
    );

    it('resolves the canonical Stop strategy machine from its explicit Home despite an ambient same-id Session', async () => {
        const machine = createMachineFixture({ id: 'machine-exact', activeAt: Date.now() });
        home = await arrangeMachineDetailsHomeForTests(network, {
            serverUrl: 'https://machine-stop-exact-home.example.test', machines: [machine],
        });
        const ambient = await network.addHome('https://machine-stop-ambient.example.test', 'other-account');
        const session = createSessionFixture({ id: 'same-session', serverId: ambient.id, active: true,
            metadata: { ...createSessionFixture().metadata!, machineId: 'machine-ambient' } });
        home.storage.setState({
            sessions: { [session.id]: session },
            machines: { 'machine-ambient': createMachineFixture({ id: 'machine-ambient', activeAt: Date.now() }) },
            sessionListRowsByServerId: { [home.home.id]: { [session.id]: createSessionListRenderableSessionFixture({
                id: session.id, active: true, metadata: { path: '/exact/project', machineId: machine.id },
            }) } },
            machineListByServerId: { [home.home.id]: [machine] },
        });
        network.setRpcResponder(async request => {
            const decoded = await socketRpcCodec.decodeRequestParams({ mode: 'plain' }, request.payload,
                `${request.targetId}:${request.method}`);
            return await socketRpcCodec.encodeResponse({ mode: 'plain' }, { status: 'stopped' }, decoded.callId);
        });
        const { stopSessionUsingCanonicalStrategy } = await import('@/sync/ops/sessionStopStrategy');
        expect(await stopSessionUsingCanonicalStrategy({ sessionId: session.id, serverId: home.home.id, stopIntent: 'lifecycle_control' }))
            .toEqual({ success: true, effect: 'process_stopped', method: 'daemon_machine_rpc' });
        expect(network.requests.filter(request => request.method === RPC_METHODS.STOP_SESSION)
            .map(request => ({ serverUrl: request.serverUrl, machineId: request.targetId })))
            .toEqual([{ serverUrl: home.home.serverUrl, machineId: machine.id }]);
    });
});

describe('MachineDetailScreen hydration', () => {
    it('keeps its header and loading state until the actual machine refresh supplies the missing row', async () => {
        home = await arrangeMachineDetailsHomeForTests(network, { serverUrl: 'https://machine-hydration-pending.example.test' });
        deferred = createDeferred<readonly Machine[]>();
        home.state.readMachines = () => deferred!.promise;
        const beforeRequests = home.state.machineReadBatchRequests;
        const screen = await home.render(MachineDetailScreen);
        // The page asks for its missing row by id (a532f4a1e0), not through the fleet list.
        await vi.waitFor(() => expect(home!.state.machineReadBatchRequests).toBeGreaterThan(beforeRequests));
        expect(screen.getTextContent()).toContain('common.loading');
        expect(screen.getTextContent()).not.toContain('machine.notFound');
        expect(screen.findAllByProps({ testID: 'machine-detail-header' }).length).toBeGreaterThan(0);
        await act(async () => {
            deferred!.resolve([createMachineFixture({
                id: 'machine-missing', activeAt: Date.now(),
                metadata: { ...createMachineFixture().metadata!, displayName: 'Recovered Machine', host: 'host', platform: 'darwin' },
            })]);
            await flushHookEffects({ cycles: 2, turns: 2 });
        });
        await vi.waitFor(() => expect(home!.storage.getState().machines['machine-missing']?.metadata?.displayName,
            JSON.stringify({ machines: home!.storage.getState().machines, scope: home!.storage.getState().profileScope,
                lists: home!.storage.getState().machineListByServerId })).toBe('Recovered Machine'));
        await vi.waitFor(() => expect(screen.getTextContent()).not.toContain('common.loading'));
        expect(screen.getTextContent()).not.toContain('machine.notFound');
        expect(home.storage.getState().machines['machine-missing']?.metadata?.displayName).toBe('Recovered Machine');
    });

    // A cold page can hold a Machine's row before its details open (a presence update arrived first). Its name is not
    // known yet, so the header holds the name's and the facts' places, draws no actions, and the tabs and sections wait:
    // everything lands once, under the name the page keeps (UI refinements ruling 2026-11-26, Machine header at 390).
    it('holds the identity places and lands tabs, actions and sections once the Machine name opens', async () => {
        routeParams.current = { id: 'machine-name-opening' };
        home = await arrangeMachineDetailsHomeForTests(network, { serverUrl: 'https://machine-name-opening.example.test' });
        deferred = createDeferred<readonly Machine[]>();
        home.state.readMachines = () => deferred!.promise;
        const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
        const named = createMachineFixture({ id: 'machine-name-opening', active: true, activeAt: Date.now(),
            metadata: { ...createMachineFixture().metadata!, displayName: 'Opened Machine', host: 'opened-host', platform: 'darwin' } });
        // What a presence update leaves before the Machine's details open: no metadata and no availability verdict yet.
        const opening: Machine = { ...named, metadata: null, daemonState: null, daemonStateVersion: 0, availability: undefined };
        home.storage.getState().applyMachines([opening], false, { sourceServerId: getActiveServerSnapshot().serverId });
        const screen = await home.render(MachineDetailScreen);
        await vi.waitFor(() => expect(screen.findByTestId('page-header-title-pending'), screen.getTextContent()).not.toBeNull());
        expect(screen.getTextContent()).not.toContain('Opened Machine');
        expect(screen.findByTestId('machine-detail-loading')).not.toBeNull();
        for (const later of ['machine-detail-start-session', 'machine-detail-menu', 'machine-page-tabs', 'machine-overview']) {
            expect(screen.findByTestId(later), later).toBeNull();
        }
        await act(async () => {
            deferred!.resolve([named]);
            home!.storage.getState().applyMachines([named], false, { sourceServerId: getActiveServerSnapshot().serverId });
            await flushHookEffects({ cycles: 2, turns: 2 });
        });
        await vi.waitFor(() => expect(screen.findByTestId('page-header-title-pending')).toBeNull());
        expect(screen.getTextContent()).toContain('Opened Machine');
        expect(screen.findByTestId('machine-detail-loading')).toBeNull();
        expect(screen.findByTestId('machine-detail-menu')).not.toBeNull();
    });

    it('says the Machine is not found, with a way back, after a real successful empty refresh', async () => {
        home = await arrangeMachineDetailsHomeForTests(network, { serverUrl: 'https://machine-hydration-empty.example.test' });
        const screen = await home.render(MachineDetailScreen);
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('machine.notFound'));
        // The whole page says so (6ab69f5623d): nothing of the Machine's own header is true any more.
        expect(screen.findByTestId('machine-detail-header')).toBeNull();
        expect(screen.findByTestId('machine-detail-not-found-back')).not.toBeNull();
    });

    it('retries an unavailable machine without using the pull-to-refresh spinner', async () => {
        const offline = createMachineFixture({
            id: 'machine-missing', active: false, activeAt: Date.now() - 86_400_000,
            metadata: { ...createMachineFixture().metadata!, displayName: 'Offline Machine', host: 'host', platform: 'darwin' },
        });
        home = await arrangeMachineDetailsHomeForTests(network, {
            serverUrl: 'https://machine-hydration-offline.example.test', machines: [offline],
        });
        expect(home.storage.getState().machines['machine-missing']?.metadata?.displayName,
            JSON.stringify({ machines: home.storage.getState().machines, scope: home.storage.getState().profileScope,
                lists: home.storage.getState().machineListByServerId })).toBe('Offline Machine');
        const screen = await home.render(MachineDetailScreen);
        await vi.waitFor(() => expect(screen.findByTestId('machine-vitals-offline')).not.toBeNull());
        const reply = createDeferred<void>();
        const retryReads: string[][] = [];
        const homeOrigin = new URL(home.home.serverUrl).origin;
        home.state.beforeRequest = async (url, init) => {
            if (url.origin !== homeOrigin || url.pathname !== '/v1/machines/read-batch' || init?.method !== 'POST') return;
            retryReads.push(MachineReadBatchRequestV1Schema.parse(JSON.parse(String(init.body))).machineIds);
            await reply.promise;
        };
        const fleetReadsBeforeRetry = home.state.machineListRequests;
        const action = () => screen.findAllByProps({ testID: 'machine-vitals-offline' })
            .find(node => node.props.action?.testID === 'machine-vitals-offline-retry')!.props.action;
        const refreshing = () => screen.tree.root.findAll(node => Boolean(node.props.refreshControl))[0]!.props.refreshControl.props.refreshing;
        try {
            expect(action().loading).toBeFalsy();
            await act(async () => { action().onPress(); await flushHookEffects({ cycles: 1, turns: 1 }); });
            await vi.waitFor(() => expect(retryReads).toEqual([[offline.id]]));
            expect(action().loading).toBe(true);
            expect(refreshing()).toBe(false);
        } finally {
            await act(async () => { reply.resolve(); await flushHookEffects({ cycles: 2, turns: 2 }); });
        }
        await vi.waitFor(() => expect(action().loading).toBe(false));
        expect(refreshing()).toBe(false);
        expect(retryReads).toEqual([[offline.id]]);
        expect(home.state.machineListRequests).toBe(fleetReadsBeforeRetry);
    });
});
