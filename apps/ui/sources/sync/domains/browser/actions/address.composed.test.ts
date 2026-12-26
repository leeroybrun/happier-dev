import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BrowserViewTargetV1 } from '@happier-dev/protocol/browser/target/v1';
import type { LocalServiceLaunchTargetV1 } from '@happier-dev/protocol/local/services/launcher/v1';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { ACTION_OPERATION_RPC_METHODS_V2 } from '@happier-dev/protocol/actions/operations/v1';
import { createActionExecutorBoundaryFixture } from '@/dev/testkit/fixtures/actionExecutorBoundary';
import { createBrowserWorkspaceOpeningFixture } from '@/dev/testkit/fixtures/browserWorkspaceOpening';
import { createLocalServicesRuntimeActionExecutor } from '@/sync/domains/local/services/actions/runtimeActionExecutor';
import { fetchLocalServiceLauncherSnapshotViaMachineRpc } from '@/sync/domains/local/services/launch/machineRpc';
import { applyBrowserControlEvent, createBrowserControlState } from '../control';
import { buildBrowserAdapterCapabilities } from '../adapters/capabilities';
import { createBrowserRuntimeActionExecutor } from './runtimeActionExecutor';
import { clearBrowserRuntimeControlRegistryForTests } from './runtimeControlRegistry';
import { registerBrowserRuntimeControlAdapter } from './runtimeControlRegistry';
import { bindServicesOpenInBrowser, resolveBrowserViewTargetOpen } from '@/components/browser/surfaces/openBrowserTargetInWorkspace';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import type { RuntimeActionExecute } from '@happier-dev/protocol/actions/executor/types';
import type { FeatureDecision } from '@happier-dev/protocol/features/decision';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { answerExternalActionAccountForHome } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { resolveActionExecutionFailureMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { createUiAccountAction } from '@/sync/ops/actions/accountActionDeps';
import { createOpenBrowserTargetInWorkspace } from '@/components/browser/surfaces/openBrowserTargetInWorkspace';
import { registerBrowserRuntimeWorkspaceOpeningAdapter } from './runtimeControlRegistry';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import { storage } from '@/sync/domains/state/storageStore';
import { resolveAuthCredentialsScopeKey } from '@/auth/storage/resolveAuthCredentialsScopeKey';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { primeServerFeaturesSnapshot } from '@/sync/api/capabilities/serverFeaturesClient';

const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);
const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
let account: Awaited<ReturnType<typeof captureLazyActionAccountContext>>;
const previewInputs: unknown[] = [];

// The Machine RPC is the process/network boundary; registration, admission and control stay real.
const machineRpc = vi.hoisted(() => vi.fn());
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', () => ({ machineRpcWithServerScope: machineRpc }));
// The OS browser is outside the owning process, as in the workspace opening testkit.
vi.mock('@/utils/url/openExternalUrl', () => ({ openExternalUrl: vi.fn(async () => true) }));

let lifetime: ServerAccountScopeLifetime;
const previewTarget = { kind: 'localServicePreview', targetId: 'preview_address', machineId: 'machine_address',
    sessionId: 'session_address', display: { title: 'Web', addressLabel: 'localhost:5173' } } satisfies BrowserViewTargetV1;
const service = { id: 'inventory:web', source: 'inventory_entry', machineId: 'machine_address', sessionId: 'session_address',
    sourceClass: { kind: 'inventory_entry', inventoryEntryId: 'web' },
    title: 'Web', confidence: 'high', state: 'available', actions: ['open_preview'], endpointUrl: 'http://127.0.0.1:5173/',
    browserTarget: previewTarget } satisfies LocalServiceLaunchTargetV1;
const external = { kind: 'externalUrl', targetId: 'external_address', url: 'http://localhost:5173/' } satisfies BrowserViewTargetV1;
const declaredService = { id: 'managed:web', source: 'managed_service', machineId: service.machineId,
    sourceClass: { kind: 'managed_service', managedServiceId: 'project-web' },
    cwd: '/work/address', declaration: { workspaceRefId: 'project_address', selection: { kind: 'manifest', name: 'web' } },
    title: 'Project Web', confidence: 'high', state: 'available', serviceState: 'running',
    endpointUrl: 'http://127.0.0.1:5173/', actions: ['register_preview'] } satisfies LocalServiceLaunchTargetV1;
const projectPreviewTarget = { kind: 'localServicePreview', targetId: previewTarget.targetId,
    machineId: service.machineId, display: previewTarget.display,
    serviceTarget: { kind: 'managed_service', managedServiceId: declaredService.sourceClass.managedServiceId,
        machineId: service.machineId, cwd: declaredService.cwd, declaration: declaredService.declaration } } satisfies BrowserViewTargetV1;
const actionContext = () => ({ serverId: lifetime.scope.serverId, runtimeAccountId: lifetime.scope.accountId,
    expectedAccountId: lifetime.scope.accountId, defaultSessionId: 'session_address', bypassApprovals: true,
    authority: 'account_automation' as const, actionCaller: { kind: 'host' as const },
    externalActionTarget: { kind: 'machine' as const, machineId: 'machine_address' } });
const browserFeatureDecision = { featureId: 'browser', state: 'enabled', blockedBy: null, blockerCode: 'none',
    diagnostics: [], evaluatedAt: 1_000, scope: { scopeKind: 'runtime' } } satisfies FeatureDecision;

async function services(cold = false, project = false) {
    const resource = { previewId: previewTarget.targetId, machineId: service.machineId,
        ...(project ? { serviceTarget: projectPreviewTarget.serviceTarget } : { sessionId: service.sessionId }),
        owner: project ? { kind: 'user', id: lifetime.scope.accountId } : { kind: 'session', id: service.sessionId },
        target: { scheme: 'http', host: '127.0.0.1', port: 5173 },
        initialPath: { pathname: '/', search: '' }, display: previewTarget.display, originMode: 'host',
        browserTarget: project ? projectPreviewTarget : previewTarget };
    const preview = { previewId: previewTarget.targetId, resource, accessUrl: 'https://address.preview.test/', expiresAt: 61_000, diagnostics: [] };
    const response = { protocolVersion: 1, status: 'existing', preview,
        snapshot: { v: 1, machineId: service.machineId, generatedAt: 1_000, refreshState: 'idle', resources: [resource], previews: [preview], diagnostics: [] } };
    await answerExternalActionAccountForHome(homes, account.serverId, { machineId: service.machineId,
        actionId: 'localServices.preview.openOrCreate', tokenEpoch: 0, requesterInvocation: 'credentials',
        execute: input => { previewInputs.push(input); return response; } });
    if (cold) machineRpc.mockResolvedValueOnce({ protocolVersion: 1,
        snapshot: { v: 1, machineId: service.machineId, ...(project ? {} : { sessionId: service.sessionId }),
            updatedAt: 1_000, targets: [project ? declaredService : service] } });
    return createLocalServicesRuntimeActionExecutor({ executeOnMachine: createUiAccountAction({ account }),
        catalogBinding: { lifetime, credentialKey: resolveAuthCredentialsScopeKey(account.credentials) },
        fetchLauncherSnapshot: fetchLocalServiceLauncherSnapshotViaMachineRpc });
}

beforeEach(async () => {
    await homes.reset();
    const serverId = await homes.addHome({ name: 'Address Home', serverUrl: 'https://address.example.test',
        accountId: 'address_account', serverIdentityId: 'srv_address_home', currentAccount: true });
    storage.setState({ profileScope: { serverId, accountId: 'address_account' }, settingsScope: { serverId, accountId: 'address_account' } });
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
    account = await captureLazyActionAccountContext(serverId);
    lifetime = account.accountLifetime;
    previewInputs.length = 0;
});
afterEach(async () => { account?.dispose(); machineRpc.mockReset(); clearBrowserRuntimeControlRegistryForTests(); await homes.reset(); });

it.each(['sessionDetails', 'workspaceDetails'] as const)('opens a managed page from the %s front door on its Machine', async scope => {
    await homes.setActionPolicy(account.serverId, ['browser.workspace.open', 'browser.view.open'], 'ui', 'allowed');
    const features = createRootLayoutFeaturesResponse({ features: { browser: { enabled: true,
        internal: { enabled: true }, viewTargets: { enabled: true }, sidecar: { enabled: true } } } });
    homes.answer(account.serverId, '/v1/features', { body: features });
    homes.answer(account.serverId, '/v1/features/authenticated', { body: features });
    primeServerFeaturesSnapshot({ serverId: account.serverId, snapshot: { status: 'ready', features } });
    const target = scope === 'sessionDetails' ? { ...external, url: 'https://example.com/docs' } : external;
    const terminalMachineId = scope === 'workspaceDetails' ? 'terminal_machine' : service.machineId;
    const sessionId = scope === 'sessionDetails' ? service.sessionId : undefined;
    const facts = { scope, platform: 'web' as const, browserFeatureDecision, localServiceTargets: [],
        localServiceAddressScope: { machineId: service.machineId, ...(sessionId ? { sessionId } : {}) } };
    const resolved = resolveBrowserViewTargetOpen({ ...facts, accountId: lifetime.scope.accountId }, target);
    const dispatches: unknown[] = [];
    machineRpc.mockImplementation(async ({ method, machineId, payload }) => {
        expect(machineId).toBe(terminalMachineId);
        if (method === RPC_METHODS.DAEMON_LOCAL_SERVICES_LAUNCHER_SNAPSHOT) {
            return { protocolVersion: 1, snapshot: { v: 1, machineId, updatedAt: 1_000, targets: [] } };
        }
        expect(method).toBe(RPC_METHODS.DAEMON_BROWSER_VIEW_LIST);
        const dispatch = dispatches.at(-1);
        expect(dispatch).toMatchObject({ browserSessionId: payload.browserSessionId, viewId: resolved.viewId });
        return { protocolVersion: 1, views: [{ browserSessionId: payload.browserSessionId,
            viewId: resolved.viewId, sourceId: 'browser_capture', target, platform: 'web', adapterKind: 'chromiumSidecar',
            events: [], captureSource: { v: 1, sourceKind: 'browser', sourceId: 'browser_capture',
                supportedCodecs: ['image.mjpeg'], inputMode: 'shared', health: { status: 'available' } },
        }] };
    });
    await answerExternalActionAccountForHome(homes, account.serverId, { machineId: terminalMachineId,
        actionId: 'browser.view.open', tokenEpoch: 0, requesterInvocation: 'none',
        execute: input => {
            dispatches.push(input);
            return { v: 1, commandId: (input as { commandId: string }).commandId,
                status: 'dispatched', adapterKind: 'chromiumSidecar', events: [] };
        } });
    const openDetailsTab = vi.fn();
    const executor = createDefaultActionExecutor();
    const open = createOpenBrowserTargetInWorkspace({ ...facts, scopeId: 'exact-workspace', accountLifetime: lifetime,
        openDetailsTab, actionExecute: (id, input, context) => executor.execute(id, input, context) });
    const dispose = registerBrowserRuntimeWorkspaceOpeningAdapter(open.runtimeAdapter);
    try {
        const result = await open(target, { platform: 'web', engineOverride: 'managed', ...(scope === 'workspaceDetails' ? { machineId: terminalMachineId } : {}) });
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { outcome: 'workspaceTab' } });
        const browserSessionId = sessionId ?? resolved.browserSessionId;
        expect(dispatches).toEqual([expect.objectContaining({ browserSessionId, engineOverride: 'managed', target })]);
        expect(machineRpc.mock.calls.map(([request]) => request.method)).toEqual([
            ...(scope === 'workspaceDetails' ? [RPC_METHODS.DAEMON_LOCAL_SERVICES_LAUNCHER_SNAPSHOT] : []),
            RPC_METHODS.DAEMON_BROWSER_VIEW_LIST,
        ]);
        expect(openDetailsTab.mock.calls[0]?.[0]).toMatchObject({ resource: { browserSessionId,
            target: { kind: 'streamedBrowser' } } });
    } finally { dispose(); }
});

it.each(['serverId', 'runtimeAccountId'] as const)('refuses a sessionless workspace open from another %s before Machine dispatch', async key => {
    const executeOnMachine = vi.fn<RuntimeActionExecute>();
    const openDetailsTab = vi.fn();
    const fixture = createBrowserWorkspaceOpeningFixture({ scope: 'workspaceDetails', platform: 'web', openDetailsTab,
        accountLifetime: lifetime, localServiceTargets: [], localServiceAddressScope: { machineId: service.machineId } }, {
        runtimeActionExecute: createBrowserRuntimeActionExecutor({ executeOnMachine }),
    });
    try {
        const result = await fixture.executor.execute('browser.workspace.open', { scopeId: 'workspace_1', commandId: 'wrong-scope',
            target: external, engineOverride: 'managed' }, { ...actionContext(), surface: 'ui', defaultSessionId: undefined,
            [key]: 'other-scope' });
        expect(result).toMatchObject({ ok: false, errorCode: 'runtime_action_disabled',
            error: 'runtime_action_disabled:browser:browser_view_unavailable' });
        expect(executeOnMachine).not.toHaveBeenCalled();
        expect(machineRpc).not.toHaveBeenCalled();
        expect(openDetailsTab).not.toHaveBeenCalled();
    } finally { fixture.dispose(); }
});

it('opens an unregistered Project Service identically from Services Open and a workspace address', async () => {
    const openDetailsTab = vi.fn();
    const fixture = createBrowserWorkspaceOpeningFixture({ scope: 'workspaceDetails', platform: 'web', openDetailsTab,
        accountLifetime: lifetime, localServiceTargets: [declaredService] }, {
        runtimeActionExecute: createBrowserRuntimeActionExecutor({ fallback: await services(false, true) }),
    });
    const openService = bindServicesOpenInBrowser({ onOpenTarget: fixture.open, platform: 'web', accountLifetime: lifetime,
        actionExecute: (id, input, caller) => fixture.executor.execute(id, input, { ...caller, ...actionContext(), defaultSessionId: undefined }) });
    try {
        expect(await openService(declaredService)).toMatchObject({ status: 'succeeded' });
        const openedServiceTarget = openDetailsTab.mock.calls.at(-1)?.[0].resource.target;
        expect(await fixture.executor.execute('browser.workspace.open', {
            scopeId: 'workspace_1', commandId: 'project-address', target: external,
        }, { ...actionContext(), defaultSessionId: undefined, surface: 'ui' })).toMatchObject({ ok: true });
        expect(openDetailsTab.mock.calls.at(-1)?.[0].resource.target).toEqual(openedServiceTarget);
        expect(openedServiceTarget).toEqual(projectPreviewTarget);
        expect(previewInputs).toHaveLength(2);
        for (const request of previewInputs) expect(request).toMatchObject({
            machineId: service.machineId, serviceTarget: { kind: 'managed_service', managedServiceId: 'project-web',
                cwd: '/work/address', declaration: declaredService.declaration },
        });
    } finally { fixture.dispose(); }
});

it('carries an initial embedded choice through the workspace resource and its renderer seed', async () => {
    const openDetailsTab = vi.fn();
    const facts = { scope: 'sessionDetails' as const, platform: 'ios' as const, browserFeatureDecision,
        localServiceAddressScope: { machineId: service.machineId, sessionId: service.sessionId } };
    const fixture = createBrowserWorkspaceOpeningFixture({ ...facts, openDetailsTab, accountLifetime: lifetime });
    const target = { ...external, url: 'https://example.com/docs' };
    try {
        expect(await fixture.open(target, { engineOverride: 'embedded' })).toMatchObject({ ok: true });
        const resource = openDetailsTab.mock.calls[0]?.[0].resource;
        expect(resource).toMatchObject({ target, engineOverride: 'embedded' });
        const seeded = resolveBrowserViewTargetOpen({ ...facts, accountId: lifetime.scope.accountId }, resource.target, { engineOverride: resource.engineOverride });
        expect(seeded.seededState.viewsById[resource.viewId]).toMatchObject({ target, engineKind: 'nativeWebView' });
    } finally { fixture.dispose(); }
});

it.each(['https://example.com/docs', 'http://localhost:42514/'])('opens the initial managed workspace page through its exact Machine and discovered stream source (%s)', async url => {
    const openDetailsTab = vi.fn();
    const target = { ...external, url };
    const facts = { scope: 'sessionDetails' as const, platform: 'web' as const, browserFeatureDecision, localServiceTargets: [],
        localServiceAddressScope: { machineId: service.machineId, sessionId: service.sessionId } };
    const resolved = resolveBrowserViewTargetOpen({ ...facts, accountId: lifetime.scope.accountId }, target);
    const daemonView = { browserSessionId: service.sessionId, viewId: resolved.viewId, sourceId: 'browser_capture',
        target, platform: 'web', adapterKind: 'chromiumSidecar', events: [], captureSource: {
            v: 1, sourceKind: 'browser', sourceId: 'browser_capture', supportedCodecs: ['image.mjpeg'],
            inputMode: 'shared', health: { status: 'available' },
        } };
    machineRpc.mockResolvedValue({ protocolVersion: 1, views: [daemonView] });
    const executeOnMachine = vi.fn<RuntimeActionExecute>(async args => ({ v: 1,
        commandId: typeof args.input === 'object' && args.input !== null && 'commandId' in args.input ? args.input.commandId : 'managed',
        status: 'dispatched', adapterKind: 'chromiumSidecar', events: [] }));
    const fixture = createBrowserWorkspaceOpeningFixture({ ...facts, openDetailsTab, accountLifetime: lifetime }, {
        runtimeActionExecute: createBrowserRuntimeActionExecutor({ executeOnMachine }),
    });
    try {
        expect(await fixture.open(target, { engineOverride: 'managed' })).toMatchObject({ ok: true, result: { outcome: 'workspaceTab' } });
        expect(executeOnMachine.mock.calls[0]?.[0]).toMatchObject({ actionId: 'browser.view.open',
            input: { target, browserSessionId: service.sessionId, engineOverride: 'managed' },
            context: { defaultSessionId: service.sessionId, externalActionTarget: { kind: 'machine', machineId: service.machineId } } });
        expect(machineRpc.mock.calls[0]?.[0]).toMatchObject({ method: RPC_METHODS.DAEMON_BROWSER_VIEW_LIST,
            machineId: service.machineId, payload: { browserSessionId: service.sessionId } });
        const opened = openDetailsTab.mock.calls[0]?.[0];
        expect(opened).toMatchObject({ key: resolved.tab.key, resource: { engineOverride: 'managed',
            browserSessionId: service.sessionId, viewId: resolved.viewId, target: { kind: 'streamedBrowser',
                streamId: daemonView.sourceId, daemonView: { browserSessionId: service.sessionId, viewId: resolved.viewId } } } });
    } finally { fixture.dispose(); }
});

it.each(['succeeded', 'failed'] as const)('joins a first-use Browser open that settles as %s', async state => {
    const target = { ...external, url: 'https://example.com/first-use' };
    const openDetailsTab = vi.fn();
    const facts = { scope: 'sessionDetails' as const, platform: 'web' as const, browserFeatureDecision,
        localServiceAddressScope: { machineId: service.machineId, sessionId: service.sessionId } };
    const { viewId } = resolveBrowserViewTargetOpen({ ...facts, accountId: lifetime.scope.accountId }, target);
    const operationId = `first-use-${state}`;
    const failure = { errorCode: 'managed_package_missing', error: 'Chromium setup failed' };
    let commandId = '';
    machineRpc.mockImplementation(async ({ method }) => {
        if (method === ACTION_OPERATION_RPC_METHODS_V2.get) {
            return { kind: 'found', operation: { version: 1, operationId, revision: 2, actionId: 'browser.view.open',
                state, scope: { accountId: lifetime.scope.accountId, machineId: service.machineId }, title: 'Open Browser',
                createdAt: 1_000, startedAt: 1_000, settledAt: 1_001, cancellation: 'unsupported', ...(state === 'failed'
                    ? { error: failure } : { result: { v: 1, commandId, status: 'dispatched', adapterKind: 'chromiumSidecar', events: [] } }) } };
        }
        expect(method).toBe(RPC_METHODS.DAEMON_BROWSER_VIEW_LIST);
        return { protocolVersion: 1, views: [{ browserSessionId: service.sessionId, viewId, sourceId: 'first-use-capture',
            target, platform: 'web', adapterKind: 'chromiumSidecar', events: [], captureSource: {
                v: 1, sourceKind: 'browser', sourceId: 'first-use-capture', supportedCodecs: ['image.mjpeg'],
                inputMode: 'shared', health: { status: 'available' },
            } }] };
    });
    const executeOnMachine: RuntimeActionExecute = async ({ input }) => {
        ({ commandId } = input as { commandId: string });
        return { v: 1, status: 'in_progress', phase: 'browser_runtime_provisioning',
            commandId, browserSessionId: service.sessionId, viewId, operationId };
    };
    const fixture = createBrowserWorkspaceOpeningFixture({ ...facts, openDetailsTab, accountLifetime: lifetime }, {
        runtimeActionExecute: createBrowserRuntimeActionExecutor({ executeOnMachine }),
    });
    try {
        const result = await fixture.open(target, { engineOverride: 'managed' });
        if (state === 'failed') {
            expect(result).toMatchObject({ ok: false, errorCode: failure.errorCode });
            expect(openDetailsTab).not.toHaveBeenCalled();
        } else {
            expect(result).toMatchObject({ ok: true, result: { outcome: 'workspaceTab' } });
            expect(openDetailsTab).toHaveBeenCalledWith(expect.objectContaining({
                resource: expect.objectContaining({ target: expect.objectContaining({ streamId: 'first-use-capture' }) }),
            }), expect.anything());
        }
    } finally { fixture.dispose(); }
});

it('preserves the typed Machine refusal when a managed workspace view cannot be discovered', async () => {
    const openDetailsTab = vi.fn();
    machineRpc.mockResolvedValue({ error: 'Open a Browser view to download Chromium.', errorCode: 'managed_package_missing' });
    const executeOnMachine: RuntimeActionExecute = async ({ input }) => ({ v: 1,
        commandId: (input as { commandId: string }).commandId, status: 'dispatched', adapterKind: 'chromiumSidecar', events: [] });
    const fixture = createBrowserWorkspaceOpeningFixture({
        scope: 'sessionDetails', platform: 'web', browserFeatureDecision, openDetailsTab, accountLifetime: lifetime,
        localServiceAddressScope: { machineId: service.machineId, sessionId: service.sessionId },
    }, { runtimeActionExecute: createBrowserRuntimeActionExecutor({ executeOnMachine }) });
    try {
        const result = await fixture.open({ ...external, url: 'https://example.com/docs' }, { engineOverride: 'managed' });
        expect(result).toMatchObject({ ok: false, errorCode: 'managed_package_missing' });
        expect(resolveActionExecutionFailureMessage(result, 'Request failed.')).toContain('Chromium');
        expect(openDetailsTab).not.toHaveBeenCalled();
    } finally { fixture.dispose(); }
});

it('switches an already open managed view to embedded even when its URL has not changed', async () => {
    const target = { ...external, url: 'https://example.com/docs' };
    const facts = { scope: 'sessionDetails' as const, platform: 'ios' as const, browserFeatureDecision,
        localServiceAddressScope: { machineId: service.machineId, sessionId: service.sessionId } };
    const seeded = resolveBrowserViewTargetOpen({ ...facts, accountId: lifetime.scope.accountId }, target);
    let state = applyBrowserControlEvent(seeded.seededState, { kind: 'viewOpened', eventId: 'managed',
        browserSessionId: seeded.browserSessionId, viewId: seeded.viewId, target, platform: 'ios',
        currentUrl: target.url, adapterKind: 'chromiumSidecar', engineKind: 'streamedSurface', occurredAt: 1,
        adapterCapabilities: buildBrowserAdapterCapabilities({ adapterKind: 'chromiumSidecar',
            supportedTargetKinds: ['externalUrl'], supportedRenderEngines: ['streamedSurface'] }) });
    const unregister = registerBrowserRuntimeControlAdapter({ browserSessionId: seeded.browserSessionId,
        control: { accountLifetime: lifetime, readState: () => state, applyDispatchResult: result => { state = result.state; } } });
    const fixture = createBrowserWorkspaceOpeningFixture({ ...facts, openDetailsTab: vi.fn(), accountLifetime: lifetime });
    try {
        expect(await fixture.open(target, { engineOverride: 'embedded' })).toMatchObject({ ok: true });
        expect(state.viewsById[seeded.viewId]).toMatchObject({ target, engineKind: 'nativeWebView' });
    } finally { fixture.dispose(); unregister(); }
});

it.each(['ui', 'agent', 'mcp'] as const)('resolves a workspace address through the running Service owner from %s', async surface => {
    const openDetailsTab = vi.fn();
    const fixture = createBrowserWorkspaceOpeningFixture({ scope: 'sessionDetails', platform: 'web', openDetailsTab,
        accountLifetime: lifetime, localServiceTargets: [service] }, {
        runtimeActionExecute: createBrowserRuntimeActionExecutor({ fallback: await services() }),
    });
    try {
        const result = await fixture.executor.execute('browser.workspace.open', { scopeId: 'workspace_1', commandId: 'address', target: external },
            { ...actionContext(), surface });
        expect(result).toMatchObject({ ok: true, result: { status: 'dispatched', outcome: 'workspaceTab' } });
        expect(openDetailsTab.mock.calls[0]?.[0].resource.target).toEqual(previewTarget);
        expect(previewInputs).toHaveLength(1);
    } finally { fixture.dispose(); }
});

it.each([false, true])('resolves a cold workspace address from its owning Machine and root without a mounted launcher (Project: %s)', async project => {
    const openDetailsTab = vi.fn();
    const fixture = createBrowserWorkspaceOpeningFixture({ scope: 'workspaceDetails', platform: 'web', openDetailsTab,
        accountLifetime: lifetime, localServiceAddressScope: { machineId: service.machineId, scope: 'workspace', workspaceRoot: '/work/address' } }, {
        runtimeActionExecute: createBrowserRuntimeActionExecutor({ fallback: await services(true, project) }),
    });
    try {
        expect(await fixture.executor.execute('browser.workspace.open', { scopeId: 'workspace_1', commandId: 'cold', target: external },
            { ...actionContext(), surface: 'agent', defaultSessionId: undefined })).toMatchObject({ ok: true, result: { status: 'dispatched' } });
        expect(openDetailsTab.mock.calls[0]?.[0].resource.target).toEqual(project ? projectPreviewTarget : previewTarget);
        expect(machineRpc.mock.calls[0]?.[0]).toMatchObject({ machineId: service.machineId, serverId: lifetime.scope.serverId,
            payload: { machineId: service.machineId, scope: 'workspace', workspaceRoot: '/work/address' } });
        expect(machineRpc).toHaveBeenCalledTimes(1);
        expect(previewInputs).toHaveLength(1);
    } finally { fixture.dispose(); }
});

it('leaves a non-Service address on its normal route without reading the launcher', async () => {
    const openDetailsTab = vi.fn();
    const fixture = createBrowserWorkspaceOpeningFixture({ scope: 'workspaceDetails', platform: 'ios', browserFeatureDecision, openDetailsTab,
        accountLifetime: lifetime, localServiceAddressScope: { machineId: service.machineId, scope: 'workspace', workspaceRoot: '/work/address' } }, {
        runtimeActionExecute: createBrowserRuntimeActionExecutor({ fallback: await services() }),
    });
    const publicTarget = { ...external, url: 'https://example.com/docs' };
    try {
        expect(await fixture.executor.execute('browser.workspace.open', { scopeId: 'workspace_1', commandId: 'public', target: publicTarget },
            { ...actionContext(), surface: 'agent' })).toMatchObject({ ok: true, result: { status: 'dispatched' } });
        expect(openDetailsTab.mock.calls[0]?.[0].resource.target).toEqual(publicTarget);
        expect(machineRpc).not.toHaveBeenCalled();
    } finally { fixture.dispose(); }
});

it.each(['ui', 'agent', 'mcp'] as const)('resolves mounted navigation before Machine forwarding from %s and keeps explicit targets direct', async surface => {
    let state = applyBrowserControlEvent(createBrowserControlState(), { kind: 'viewOpened', eventId: 'open',
        browserSessionId: 'browser_address', viewId: 'view_address', target: external, platform: 'web',
        currentUrl: external.url, adapterKind: 'chromiumSidecar', engineKind: 'streamedSurface', occurredAt: 1,
        adapterCapabilities: buildBrowserAdapterCapabilities({ adapterKind: 'chromiumSidecar',
            supportedTargetKinds: ['externalUrl'], supportedRenderEngines: ['streamedSurface'] }) });
    const forwarded: unknown[] = [];
    const executor = createActionExecutor(createActionExecutorBoundaryFixture({ runtimeActionExecute: createBrowserRuntimeActionExecutor({
        control: { accountLifetime: lifetime, readState: () => state, readAddressFacts: () => ({ localServiceTargets: [service] }),
            applyDispatchResult: result => { state = result.state; } },
        fallback: await services(), executeOnMachine: async args => { forwarded.push(args.input); return { v: 1,
            commandId: 'direct', status: 'dispatched', adapterKind: 'chromiumSidecar', events: [] }; },
    }) }));
    const input = { kind: 'navigate' as const, commandId: 'address', browserSessionId: 'browser_address', viewId: 'view_address', url: external.url };
    expect(await executor.execute('browser.navigate', input, { ...actionContext(), surface })).toMatchObject({ ok: true, result: { status: 'dispatched' } });
    // The existing page is daemon-owned, but private previews use the client adapter.
    expect(state.viewsById.view_address).toMatchObject({ target: previewTarget, currentUrl: 'https://address.preview.test/' });
    expect(forwarded).toEqual([]);
    expect(previewInputs).toHaveLength(1);
    await executor.execute('browser.navigate', { ...input, commandId: 'direct', navigationIntent: 'target' }, { ...actionContext(), surface });
    expect(previewInputs).toHaveLength(1);
});

it.each(['openView', 'setTarget'] as const)('selects a private preview replacement for a daemon view through %s', async kind => {
    let state = applyBrowserControlEvent(createBrowserControlState(), { kind: 'viewOpened', eventId: 'open',
        browserSessionId: 'browser_address', viewId: 'view_address', target: external, platform: 'web',
        currentUrl: external.url, adapterKind: 'chromiumSidecar', engineKind: 'streamedSurface', occurredAt: 1,
        adapterCapabilities: buildBrowserAdapterCapabilities({ adapterKind: 'chromiumSidecar',
            supportedTargetKinds: ['externalUrl'], supportedRenderEngines: ['streamedSurface'] }) });
    const forwarded: unknown[] = [];
    const executor = createActionExecutor(createActionExecutorBoundaryFixture({ runtimeActionExecute: createBrowserRuntimeActionExecutor({
        control: { accountLifetime: lifetime, readState: () => state,
            applyDispatchResult: result => { state = result.state; } },
        executeOnMachine: async args => { forwarded.push(args.input); return { v: 1,
            commandId: 'direct', status: 'dispatched', adapterKind: 'chromiumSidecar', events: [] }; },
    }) }));
    const input = { kind, commandId: 'replace', browserSessionId: 'browser_address', viewId: 'view_address',
        target: previewTarget, currentUrl: 'https://address.preview.test/', ...(kind === 'openView' ? { platform: 'web' } : {}) };
    expect(await executor.execute(kind === 'openView' ? 'browser.view.open' : 'browser.target.set', input,
        { ...actionContext(), surface: 'ui' })).toMatchObject({ ok: true, result: { status: 'dispatched' } });
    expect(state.viewsById.view_address).toMatchObject({ target: previewTarget, adapterKind: 'localPreview' });
    expect(forwarded).toEqual([]);
});
