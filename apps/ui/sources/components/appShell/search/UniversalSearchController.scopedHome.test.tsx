import { replacePersistentUiStateForTest } from '@/dev/testkit/harness/persistentUiState';
import { parseRecentWorkspaceFiles, recentWorkspaceFilesKey } from '@/sync/domains/workspaces/files/recentWorkspaceFiles';
import { recentWorkspaceFilesState } from '@/sync/domains/state/filePaneUiState';
import 'fake-indexeddb/auto';
import * as React from 'react';
import Fuse from 'fuse.js';
import { act } from 'react-test-renderer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginProjectionV2Schema} from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { SessionCurrentProjectionRecordV1Schema} from '@happier-dev/protocol/sessions/listing/response';
import { tryWriteServerEnabledBitInPlace } from '@happier-dev/protocol/features/serverEnabledBit';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { DEFAULT_MEMORY_SETTINGS } from '@happier-dev/protocol/memory/memorySettings';
import { MemorySearchQueryV1Schema } from '@happier-dev/protocol/memory/memorySearch';
import { MetadataSchema } from '@happier-dev/session-core/state';
import { SessionViewerProjectionV1Schema } from '@happier-dev/protocol/sessions/personal/viewer';
import { QUIET_SESSION_PERSONAL_ATTENTION_V1 } from '@happier-dev/protocol/sessions/personal/attention';
import { createDeferred, createMachineFixture, createSessionFixture, createRootLayoutFeaturesResponse, flushHookEffects, renderScreen as renderScreenWithTestkit, standardCleanup, withPopoverWebGlobals } from '@/dev/testkit';
import { installSessionOpsNetworkBoundary } from '@/dev/testkit/harness/sessionOpsNetworkBoundary';
import { createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { createHydratedPlainMachineFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createServedMachineActionRelay, servedMachineActionRelayInstallationPublicKey } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { FILESYSTEM_BROWSER_ACTION_IDS_V1 } from '@happier-dev/protocol/actions/filesystemActionFamily';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { createAccountTokenForTests, createHomeGovernanceHarness, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1, ProjectAccountRowReadRequestV1Schema } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { applyProjectAccountRowsFixture, createPlainProjectAccountRowListFixture } from '@/dev/testkit/fixtures/projectAccountRows';
import type { WorkspaceRefV1 } from '@/sync/domains/workspaces/workspaceRefModel';
import type { SelectionListProps } from '@/components/ui/selectionList';
import type { SelectionListSectionFailure } from '@/components/ui/selectionList/selectionListSectionFailure';
import type { SessionOrganizationProjection } from '@/sync/domains/session/organization/types';
import type { UniversalSearchControllerProps } from './UniversalSearchController';
import type { PluginUiProjectionModel } from '@/sync/domains/plugins/ui/projection';
import { t } from '@/text';
import type { WorkspaceFileEditorState } from '@/components/workspaces/files/details/workspaceFileDetails/useWorkspaceFileEditorState';
import { machineAdministrationTargetPreferencesFixture } from '@/dev/testkit/fixtures/machineAdministrationFixture';

const HOME_A = 'srv_fsp_controller_a';
const HOME_B = 'srv_fsp_controller_b';
/** The Home B Account token carries the present-user claims Actions on its Machine are admitted with. */
const homeBToken = () => createAccountTokenForTests('account-1', { currentAccount: true });
let localHomeB = '';
let controllerConnection: Awaited<ReturnType<typeof import('@/dev/testkit/harness/serverAccountConnectionHarness').restoreServerAccountForTest>> | undefined;
const harness = vi.hoisted(() => ({
    routerNavigate: vi.fn(), routerPush: vi.fn(), modalAlert: vi.fn(),
    pathname: '/', params: {} as Record<string, string>,
}));
// Packaged grammar asset acquisition is the platform boundary; the real Shiki core and grammars stay real.
vi.mock('@/components/ui/code/highlighting/shiki/loadShikiLanguages', async () =>
    (await import('@/dev/testkit/mocks/shikiPackagedGrammars')).createShikiPackagedGrammarsModuleMock());
vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({ Platform: { OS: 'web' } });
});
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});
vi.mock('@legendapp/list/react-native', async () => {
    const { createLegendListModuleMock } = await import('@/dev/testkit/mocks/legendList');
    return createLegendListModuleMock({ renderItems: true, memoizeItems: true });
});
vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock({ spies: { alert: harness.modalAlert } }).module;
});
vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock({ pathname: () => harness.pathname, params: () => harness.params,
        router: { push: harness.routerPush, navigate: harness.routerNavigate } }).module;
});

const network = await installSessionOpsNetworkBoundary();
// Machine Actions (`daemon.filesystem.listFiles`) travel through the Home to the Machine's daemon; both need the installation key the Home publishes.
const installationPublicKey = await servedMachineActionRelayInstallationPublicKey();
let machineActionRelay: Awaited<ReturnType<typeof createServedMachineActionRelay>> | null = null;
const selectedHomes = createHomeGovernanceHarness();
let concurrentFixtureStarted = false;
const { loadSyncSingletonForTests } = await import('@/dev/testkit/harness/syncSingletonLoader');
await loadSyncSingletonForTests();
const { storage } = await import('@/sync/domains/state/storage');
const { setScreenSharingPrivacyActive } = await import('@/desktop/capture/useNativeRecordingActive');
const { createSessionListRenderableSessionFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
const { TokenStorage } = await import('@/auth/storage/tokenStorage');
const { setServerProfileIdentityForUrl, upsertServerProfile, removeServerProfile, listServerProfiles } = await import('@/sync/domains/server/serverProfiles');
const { upsertAndActivateServer, getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
const { publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
const { primeServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
const { captureActiveServerAccountScopeLifetime, retireActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
const { useServerCredentialAccountScopes } = await import('@/sync/domains/scope/useServerCredentialAccountScopes');
const { clearDaemonMergedProjectionCacheForTests } = await import('@/agents/backendCatalog/loadDaemonMergedProjectionInputs');
const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
const { parseToken } = await import('@/utils/auth/parseToken');
const { AppShellPluginUiProjectionValueProvider, useAppShellPluginUiProjection } = await import('@/components/appShell/plugins/AppShellPluginUiProjection');
const { normalizePluginUiProjection } = await import('@/sync/domains/plugins/ui/projection');
const { readCurrentAppShellPluginUiProjection } = await import('@/components/appShell/plugins/committedPluginUiProjection');
const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
const { useAppPaneScope } = await import('@/components/appShell/panes/hooks/useAppPaneScope');
const { createWorkspaceFileDetailsTab } = await import('@/components/appShell/panes/details/fileDetailsTab');
const { useDetailsTabUnsavedKeys } = await import('@/components/appShell/panes/details/workspace/detailsTabChrome');
const { buildProjectPaneScopeId } = await import('@/components/projects/detail/projectPaneScope');
const { useWorkspaceFileEditorState } = await import('@/components/workspaces/files/details/workspaceFileDetails/useWorkspaceFileEditorState');
const { readWorkspaceFileEditorDraft } = await import('@/components/workspaces/files/details/workspaceFileDetails/workspaceFileEditorDraft');
const { ChatFindSeedHost } = await import('@/components/appShell/panes/fileFindSeedHost');
const { useBooleanSignal } = await import('@/components/ui/presentation/PluginSurfaceFocusEligibility');
const { createTranscriptFindModel } = await import('@/components/sessions/transcript/find/useTranscriptFind');
const { WorkspaceProvider } = await import('@/components/appShell/workspace/WorkspaceProvider');
const { DestinationInstanceHost } = await import('@/components/appShell/workspace/DestinationInstanceHost');
const { createWorkspaceState } = await import('@/components/appShell/workspace/workspaceState');
const { serializeWorkspaceLayout, workspaceLayoutScopeKey } = await import('@/components/appShell/workspace/workspacePersistence');
const { resolveCompactAppDestinations } = await import('@/components/appShell/destinations/compactAppDestinationCatalog');
const { useRegisterSessionPaneDriver } = await import('@/components/sessions/panes/useRegisterSessionPaneDriver');
const { installBrowserRuntimeForTests } = await import('@/dev/testkit/harness/browserRuntimeHarness');
let browserRuntime: Awaited<ReturnType<typeof installBrowserRuntimeForTests>> | undefined;

const fixture = {
    homeSearch: vi.fn<(request: Record<string, unknown>) => Promise<unknown>>(),
    daemonRpc: vi.fn(async (_request: { method: string; payload: unknown; serverId: string; accountId: string | null; machineId: string }) => DEFAULT_MEMORY_SETTINGS as unknown),
    featureEnabled: { search: true, 'memory.search': false } as Record<string, boolean>,
    memoryMachine: null as null | { serverId: string; machine: { id: string; active?: boolean; activeAt?: number; displayName?: string } },
    workspaceRefs: [] as WorkspaceRefV1[],
    homeBProjectRows: [] as WorkspaceRefV1[],
    homeBProjectList: vi.fn<(_signal: AbortSignal | null | undefined) => Promise<void>>(),
    sessionListRows: [] as Array<{ serverId: string | null; serverName: string | null; session: { id: string; updatedAt: number; archivedAt?: number | null; metadata: { name: string; path?: string; machineId?: string } } }>,
    sessionOrganizationProjection: null as SessionOrganizationProjection | null,
    portableIdentity: false, singleHome: false,
    scopedPluginProjections: new Map<string, ReturnType<typeof PluginProjectionV2Schema.parse>>(),
    observedAmbientProjection: null as PluginUiProjectionModel | null,
    inventoryFailure: false,
    inventoryHold: null as Promise<void> | null,
    inventorySignals: [] as AbortSignal[],
    /** Session ids read one by one (the single-read route), in arrival order. */
    sessionReads: [] as string[],
    deletedSessionId: null as string | null,
};
let mountedSearch: Awaited<ReturnType<typeof renderScreenWithTestkit>> | undefined;
let SelectionList: typeof import('@/components/ui/selectionList')['SelectionList'];
// ReactTestInstance erases the props type; this node is the actual typed SelectionList.
const selectionListProps = (): SelectionListProps | null => (mountedSearch?.findByType(SelectionList).props as SelectionListProps | undefined) ?? null;
const inventoryRequests = () => network.httpRequests.filter(request => new URL(request.url).pathname === '/v2/sessions');
const homeUrl = (id: string) => id === HOME_A ? 'https://home-a.example.test' : 'https://home-b.example.test';
function wireSession(id: string, metadata: Readonly<{ name: string; path?: string; machineId?: string }> = { name: 'Scoped Session', path: '/repo/b' }, archivedAt: number | null = null, updatedAt = 1) {
    const admittedMetadata = MetadataSchema.parse(metadata);
    const session = createSessionFixture({ id, metadata: admittedMetadata, seq: 100, updatedAt, active: archivedAt === null, archivedAt, activeAt: Date.now() });
    return SessionCurrentProjectionRecordV1Schema.parse({ ...session,
        metadata: JSON.stringify(admittedMetadata), metadataLayoutVersion: 0, agentState: null, dataEncryptionKey: null,
        share: null, effectiveAccess: { v: 1, level: session.access!.level, sources: [{ kind: 'owner' }], capabilities: session.access!.capabilities },
        responsibleAccountId: null, responsibleAccount: null, pendingCount: 0, pendingVersion: 0,
        viewer: SessionViewerProjectionV1Schema.parse({
            latestFailureSeq: null,
            readState: { state: 'not_started' }, relevance: { relevant: true, reasons: ['owned_by_me'] },
            follow: { follows: false, notificationLevel: null }, notification: { level: 'important', source: 'owner' },
            attention: QUIET_SESSION_PERSONAL_ATTENTION_V1,
        }),
    });
}
async function mutateHomeBCredentials() {
    await network.setAccount(homeUrl(HOME_B), 'account-1');
    expect(await TokenStorage.setCredentialsForServerUrl(homeUrl(HOME_B), { serverId: HOME_B }, { token: createAccountTokenForTests('account-1') })).toBe(true);
}
async function prepareControllerFixture() {
    const { clearMachineRequestReachabilityForTest } = await import('@/sync/domains/machines/reachability/machineReachability');
    clearMachineRequestReachabilityForTest();
    for (const profile of listServerProfiles()) {
        if (profile.serverUrl === homeUrl(HOME_A) || profile.serverUrl === homeUrl(HOME_B)) await removeServerProfile(profile.id);
    }
    const profiles = [];
    for (const [serverId, accountId, name] of [[HOME_A, 'account-a', 'Home A'], [HOME_B, 'account-1', 'Home B']] as const) {
        await upsertServerProfile({ serverUrl: homeUrl(serverId), name });
        const home = await network.addHome(homeUrl(serverId), accountId);
        await upsertServerProfile({ serverUrl: home.serverUrl, name });
        if (serverId === HOME_B) localHomeB = home.id;
        await setServerProfileIdentityForUrl(home.serverUrl, serverId);
        expect(await TokenStorage.setCredentialsForServerUrl(home.serverUrl, { serverId }, { token: home.token })).toBe(true);
        profiles.push(home);
        const features = createRootLayoutFeaturesResponse({ capabilities: { serverIdentity: { serverIdentityId: serverId }, homeSearch: { enabled: true } } });
        tryWriteServerEnabledBitInPlace(features, 'search', fixture.featureEnabled.search);
        if (fixture.scopedPluginProjections.size) {
            tryWriteServerEnabledBitInPlace(features, 'plugins', true);
            tryWriteServerEnabledBitInPlace(features, 'plugins.ui', true);
        }
        primeServerFeaturesSnapshot({ serverId, snapshot: { status: 'ready', features } });
        primeServerFeaturesSnapshot({ serverId: home.id, snapshot: { status: 'ready', features } });
    }
    await upsertAndActivateServer({ serverUrl: homeUrl(fixture.singleHome ? HOME_B : HOME_A), name: fixture.singleHome ? 'Home B' : 'Home A' });
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
    if (fixture.singleHome) await removeServerProfile(profiles[0]!.id);
    const machine = fixture.memoryMachine || fixture.scopedPluginProjections.size
        ? createHydratedPlainMachineFixture({ id: fixture.memoryMachine?.machine.id ?? 'machine-b', accountId: 'account-1',
            machine: {
                active: fixture.memoryMachine?.machine.active ?? true,
                activeAt: fixture.memoryMachine?.machine.activeAt ?? Date.now(),
                metadata: fixture.memoryMachine?.machine.displayName
                    ? { ...createMachineFixture().metadata!, displayName: fixture.memoryMachine.machine.displayName }
                    : createMachineFixture().metadata,
            } }) : null;
    const httpResponse: Parameters<typeof network.setHttpResponder>[0] = async (input, init) => {
        const url = new URL(String(input));
        const serverId = url.origin === homeUrl(HOME_A) ? HOME_A : HOME_B;
        if (url.pathname === '/v1/features' || url.pathname === '/v1/features/authenticated') {
            const features = createRootLayoutFeaturesResponse({ capabilities: { serverIdentity: { serverIdentityId: serverId }, homeSearch: { enabled: true } } });
            tryWriteServerEnabledBitInPlace(features, 'search', fixture.featureEnabled.search);
            tryWriteServerEnabledBitInPlace(features, 'plugins', fixture.scopedPluginProjections.size > 0);
            tryWriteServerEnabledBitInPlace(features, 'plugins.ui', fixture.scopedPluginProjections.size > 0);
            return Response.json(features);
        }
        if (url.pathname === '/v2/account/settings') return Response.json({ content: { t: 'plain', v: {
            experiments: true, featureToggles: { 'memory.search': fixture.featureEnabled['memory.search'] },
        } }, version: 1 });
        if (url.pathname.startsWith(`${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/`)) {
            const census = createPlainProjectAccountRowListFixture({ workspaceRefs: serverId === HOME_B ? fixture.homeBProjectRows : fixture.workspaceRefs });
            if (url.pathname.endsWith('/list')) {
                if (serverId === HOME_B) await fixture.homeBProjectList(init?.signal);
                return Response.json(census);
            }
            const { key } = ProjectAccountRowReadRequestV1Schema.parse(JSON.parse(String(init?.body)));
            const row = census.rows.find(row => row.key.kind === 'workspace-ref' && key.kind === 'workspace-ref'
                && row.key.serverId === key.serverId && row.key.id === key.id);
            return Response.json(row ? { status: 'present', row } : { status: 'absent' });
        }
        if (url.pathname === '/v1/home/search') {
            const authorization = new Headers(init?.headers).get('Authorization');
            const accountId = authorization?.startsWith('Bearer ') ? parseToken(authorization.slice('Bearer '.length)) : null;
            return Response.json(await fixture.homeSearch({ ...JSON.parse(String(init?.body)), serverId, accountId }));
        }
        if (url.pathname === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 0 });
        if (url.pathname === '/v1/account/encryption/currentness') return Response.json({ mode: 'plain', version: 0, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 0 });
        if (url.pathname === '/v1/machines') return Response.json(machine ? [{ ...createPlainMachineRowFixture({
            id: serverId === HOME_A ? 'machine-a' : machine.id,
            accountId: serverId === HOME_A ? 'account-a' : 'account-1',
            ...(serverId === HOME_B ? { machine } : {}),
        }),
            active: machine.active, activeAt: machine.activeAt, installationPublicKey,
        }] : []);
        if (url.pathname.startsWith('/v1/actions/') && machineActionRelay) {
            return machineActionRelay.handle({ url, method: init?.method ?? 'GET', headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : null });
        }
        if (url.pathname.startsWith('/v1/machines/')) {
            const rowFor = (id: string) => ({ ...createPlainMachineRowFixture({ id, accountId: serverId === HOME_A ? 'account-a' : 'account-1',
                ...(serverId === HOME_B && machine?.id === id ? { machine } : {}),
            }),
                ...(machine ? { installationPublicKey } : {}) });
            if (url.pathname === '/v1/machines/read-batch' && init?.method === 'POST') return createMachineReadBatchResponseFixture(init.body, rowFor);
            const exact = /^\/v1\/machines\/([^/]+)$/.exec(url.pathname);
            if (exact && (init?.method ?? 'GET') === 'GET') return Response.json({ machine: rowFor(decodeURIComponent(exact[1]!)) });
            return null;
        }
        if (url.pathname.startsWith('/v2/sessions/')) {
            if (url.pathname === '/v2/sessions/active') return Response.json({ sessions: [], hasNext: false, nextCursor: null });
            if (url.pathname === '/v2/sessions/archived') return Response.json({ sessions: fixture.sessionListRows.filter(row => row.serverId === serverId && row.session.archivedAt).map(row => wireSession(row.session.id, row.session.metadata, row.session.archivedAt, row.session.updatedAt)), hasNext: false, nextCursor: null });
            // A single read returns the same Session the listing did, not a generic stand-in.
            const id = decodeURIComponent(url.pathname.slice('/v2/sessions/'.length));
            fixture.sessionReads.push(id);
            if (serverId === HOME_B && id === fixture.deletedSessionId) {
                return Response.json({ error: 'Session not found' }, { status: 404 });
            }
            const row = fixture.sessionListRows.find(candidate => candidate.serverId === serverId && candidate.session.id === id)?.session;
            return Response.json({ session: row ? wireSession(id, row.metadata, row.archivedAt ?? null, row.updatedAt) : wireSession(id) });
        }
        if (url.pathname === '/v2/sessions') {
            if (init?.signal) fixture.inventorySignals.push(init.signal);
            if (fixture.inventoryHold) await fixture.inventoryHold;
            if (fixture.inventoryFailure) return Response.json({ error: 'unavailable' }, { status: 503 });
            return Response.json({ sessions: fixture.sessionListRows.filter(row => row.serverId === serverId && !row.session.archivedAt).map(row => wireSession(row.session.id, row.session.metadata, null, row.session.updatedAt)), hasNext: false, nextCursor: null });
        }
        return null;
    };
    machineActionRelay = machine ? await createServedMachineActionRelay({
        homes: [{ serverId: HOME_A, serverUrl: homeUrl(HOME_A), serverIdentityId: HOME_A, accountId: 'account-a' },
            { serverId: HOME_B, serverUrl: homeUrl(HOME_B), serverIdentityId: HOME_B, accountId: 'account-1' }],
        machineIds: ['machine-a', machine.id], actionIds: [FILESYSTEM_BROWSER_ACTION_IDS_V1.listFiles],
        execute: (actionId, input, target) => fixture.daemonRpc({ method: getActionSpec(actionId).bindings!.rpcMethod!,
            payload: input, serverId: target.serverId, accountId: target.accountId, machineId: target.machineId }),
    }) : null;
    const sessionReadResponse = createSessionReadBatchFetchBoundary(httpResponse);
    network.setHttpResponder(sessionReadResponse);
    network.setRpcAckResponder(async call => {
        const serverId = call.serverUrl === homeUrl(HOME_A) ? HOME_A : HOME_B;
        try {
            const result = call.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE
                ? { protocolVersion: 1, projection: fixture.scopedPluginProjections.get(`${serverId}:${call.targetId}`) ?? PluginProjectionV2Schema.parse({ v: 2, generation: 0 }) }
                : await fixture.daemonRpc({ method: call.method, payload: call.payload, serverId,
                    accountId: call.token ? parseToken(call.token) : null, machineId: call.targetId });
            return { ok: true, result };
        } catch (error) {
            if (error instanceof Error && 'rpcErrorCode' in error && typeof error.rpcErrorCode === 'string') {
                return { ok: false, error: error.message, errorCode: error.rpcErrorCode };
            }
            throw error;
        }
    });
    // A Home's Machine rows are trusted only while its Account runtime proves them: binding a
    // Home without one withdraws its inventory (prepareSessionListAccountScope). So Machine
    // fixtures come from the real runtimes reading the HTTP boundary, never a store write.
    if (machine) {
        const { restoreServerAccountForTest } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
        controllerConnection = await restoreServerAccountForTest({ serverUrl: homeUrl(fixture.singleHome ? HOME_B : HOME_A),
            serverIdentityId: fixture.singleHome ? HOME_B : HOME_A, accountId: fixture.singleHome ? 'account-1' : 'account-a',
            additionalRequestOrigins: [homeUrl(HOME_B)], request: sessionReadResponse,
            ...(fixture.singleHome ? { credentials: { token: homeBToken() } } : {}) });
        await waitForHomeGovernance(() => {
            if (!storage.getState().isDataReady) throw new Error('Controller fixture Sync bootstrap is not ready');
        });
        if (fixture.singleHome) {
            await selectedHomes.selectHomes([HOME_B]);
            await waitForHomeGovernance(() => {
                expect(storage.getState().profileScope).toEqual({ serverId: HOME_B, accountId: 'account-1' });
                expect(storage.getState().isDataReady).toBe(true);
                expect(storage.getState().endpointStatus).toBe('online');
                expect(storage.getState().machines[machine.id]).toBeDefined();
            });
        } else {
            // Only foreign Homes have a secondary Account runtime; the active Home
            // is deliberately excluded by concurrentSessionCache.
            await selectedHomes.selectHomes([HOME_A, HOME_B]);
            const { startConcurrentSessionCacheSync, isConcurrentSessionListQueryHomeOnline } = await import('@/sync/runtime/orchestration/concurrentSessionCache');
            startConcurrentSessionCacheSync();
            concurrentFixtureStarted = true;
            await waitForHomeGovernance(() => {
                if (!isConcurrentSessionListQueryHomeOnline(HOME_B)) throw new Error('Home B Account runtime is not established');
                expect(storage.getState().machineListByServerId[HOME_B]?.some(row => row.id === machine.id)).toBe(true);
            });
        }
    }
    storage.setState({
        isDataReady: true,
        profileScope: { serverId: fixture.singleHome ? HOME_B : HOME_A, accountId: fixture.singleHome ? 'account-1' : 'account-a' }, endpointStatus: 'online',
        settingsScope: { serverId: fixture.singleHome ? HOME_B : HOME_A, accountId: fixture.singleHome ? 'account-1' : 'account-a' }, settingsVersion: 1,
        settings: { ...storage.getState().settings, experiments: true, featureToggles: { 'memory.search': fixture.featureEnabled['memory.search'] },
            ...machineAdministrationTargetPreferencesFixture(machine ? { 'memory.settings': { serverIdentityId: HOME_B, machineId: machine.id } } : {},
                fixture.singleHome ? { serverId: HOME_B, accountId: 'account-1' } : { serverId: HOME_A, accountId: 'account-a' })},
        machines: machine ? storage.getState().machines : {},
        machineListByServerId: machine ? storage.getState().machineListByServerId : {},
        machineListStatusByServerId: { [HOME_A]: 'idle', [HOME_B]: 'idle' },
        sessionListRowsByServerId: {},
    });
    applyProjectAccountRowsFixture(storage, { workspaceRefs: fixture.workspaceRefs });
    if (fixture.sessionOrganizationProjection) {
        for (const tag of Object.values(fixture.sessionOrganizationProjection.tagsById)) {
            storage.getState().upsertSessionOrganizationTagOptimistic(HOME_B, tag);
        }
        for (const [sessionId, tagIds] of Object.entries(fixture.sessionOrganizationProjection.tagAssignmentsBySessionId)) {
            storage.getState().setSessionTagAssignmentsOptimistic(HOME_B, sessionId, tagIds);
        }
    }
}
function AmbientPluginProjectionProbe() {
    fixture.observedAmbientProjection = useAppShellPluginUiProjection(value => value.pluginUiProjection);
    return null;
}
function SearchCredentialBindingProbe(props: Readonly<{ observe(current: boolean): void }>) {
    const bindings = useServerCredentialAccountScopes([HOME_B]);
    props.observe(bindings.get(HOME_B)?.isCurrent() === true);
    return null;
}
function DismissibleSearch(props: Readonly<{ element: React.ReactElement<UniversalSearchControllerProps> }>) {
    const [open, setOpen] = React.useState(true);
    return open ? React.cloneElement(props.element, { onRequestClose: () => {
        setOpen(false);
        props.element.props.onRequestClose();
    } }) : null;
}
function DirtyReplaceEditor(props: Readonly<{ observe(editor: WorkspaceFileEditorState, unsaved: boolean): void }>) {
    const pane = useAppPaneScope(buildProjectPaneScopeId('ws-replace', HOME_B, 'dirty-editor-instance'));
    const tab = React.useMemo(() => createWorkspaceFileDetailsTab('/repo/src/dirty.ts'), []);
    React.useEffect(() => { pane.openDetailsTab(tab, { intent: 'pinned' }); }, [pane.openDetailsTab, tab]);
    const { chromeFor, unsavedKeys } = useDetailsTabUnsavedKeys(pane.pinDetailsTab);
    const chrome = chromeFor(tab.key);
    const persistDraft = React.useCallback((draft: Parameters<typeof useWorkspaceFileEditorState>[0]['persistedDraft']) => {
        pane.patchDetailsTabState(tab.key, draft ?? { accountId: null, isEditingFile: false,
            editorOriginalHash: undefined, editorText: undefined });
    }, [pane.patchDetailsTabState, tab.key]);
    const editor = useWorkspaceFileEditorState({
        scope: { serverId: HOME_B, machineId: 'machine-b', rootPath: '/repo' }, accountId: 'account-1',
        filePath: 'src/dirty.ts', displayMode: 'file', fileText: 'routeKey()', fileHash: 'a'.repeat(64),
        fileWriteSupported: true, setFileWriteSupported: () => {}, fileEditorFeatureEnabled: true,
        filesEditorWebMonacoEnabled: true, filesEditorNativeCodeMirrorEnabled: true,
        filesEditorAutoSave: false, filesEditorChangeDebounceMs: 0, mountedRef: { current: true }, refreshAll: async () => {},
        persistedDraft: readWorkspaceFileEditorDraft(pane.scopeState?.details.tabState[tab.key], 'account-1'), persistDraft,
    });
    React.useEffect(() => chrome.setUnsaved(editor.editorDirty), [chrome, editor.editorDirty]);
    props.observe(editor, unsavedKeys.has(tab.key));
    return null;
}
async function renderScreen(element: React.ReactElement<UniversalSearchControllerProps>, destination?: React.ReactNode,
    wrap?: (content: React.ReactNode) => React.ReactNode | Promise<React.ReactNode>) {
    await prepareControllerFixture();
    // A local profile seed is resolved only after its real Home profile exists.
    if (fixture.portableIdentity) {
        if (!element.props.initialScope) throw new Error('Portable profile fixture requires an explicit scope');
        element = React.cloneElement(element, { initialScope: { ...element.props.initialScope, serverId: localHomeB } });
    }
    const ambientWire = fixture.scopedPluginProjections.get(`${HOME_A}:machine-a`);
    let content: React.ReactNode = wrap ? <DismissibleSearch element={element} /> : element;
    if (ambientWire) {
        const accountLifetime = captureActiveServerAccountScopeLifetime();
        if (!accountLifetime?.isCurrent()) throw new Error('Ambient plugin fixture requires the real active Account lifetime');
        content = <AppShellPluginUiProjectionValueProvider value={{
            pluginUiProjection: normalizePluginUiProjection(ambientWire), pluginBrowserProjection: null,
            phase: 'current', interactionEnabled: true, machineId: 'machine-a', serverId: HOME_A,
            platform: 'web', accountLifetime, clientExecutableActivation: { status: 'ready' },
            reloadConnectedAccountProjection: vi.fn(), reloadClientExecutables: vi.fn(),
        }}><AmbientPluginProjectionProbe />{element}</AppShellPluginUiProjectionValueProvider>;
    }
    if (destination) content = <AppPaneProvider>{wrap ? await wrap(<>{content}{destination}</>) : <>{content}{destination}</>}</AppPaneProvider>;
    mountedSearch = await renderScreenWithTestkit(<InjectedAuthProvider credentials={{ token: createAccountTokenForTests('account-a') }}>{content}</InjectedAuthProvider>);
    await flushHookEffects({ cycles: 4, turns: 2 });
    return mountedSearch;
}
beforeEach(() => {
    network.resetRequests();
    retireActiveServerAccountScopeLifetime();
    clearDaemonMergedProjectionCacheForTests();
    storage.setState(storage.getInitialState(), true);
    fixture.homeSearch.mockReset().mockResolvedValue({ v: 1, ok: true, hits: [] });
    fixture.daemonRpc.mockReset().mockResolvedValue(DEFAULT_MEMORY_SETTINGS);
    fixture.featureEnabled = { search: true, 'memory.search': false };
    fixture.memoryMachine = null; fixture.workspaceRefs = []; fixture.sessionListRows = [];
    fixture.homeBProjectRows = []; fixture.homeBProjectList.mockReset().mockResolvedValue(undefined);
    fixture.sessionOrganizationProjection = null; fixture.portableIdentity = false; fixture.singleHome = false;
    fixture.scopedPluginProjections.clear(); fixture.inventoryFailure = false; fixture.inventoryHold = null; fixture.inventorySignals = []; fixture.sessionReads = [];
    fixture.observedAmbientProjection = null;
    fixture.deletedSessionId = null;
    harness.pathname = '/'; harness.params = {};
    vi.clearAllMocks();
});
afterEach(async () => {
    standardCleanup(); mountedSearch = undefined;
    setScreenSharingPrivacyActive(false);
    if (concurrentFixtureStarted) (await import('@/sync/runtime/orchestration/concurrentSessionCache')).stopConcurrentSessionCacheSync();
    concurrentFixtureStarted = false;
    if (controllerConnection) await controllerConnection.dispose();
    else await (await import('@/sync/runtime/orchestration/connectionManager')).disconnectActiveServerConnection();
    controllerConnection = undefined;
    retireActiveServerAccountScopeLifetime();
    browserRuntime?.restore(); browserRuntime = undefined;
});
afterAll(() => network.dispose());
beforeAll(async () => {
    ({ SelectionList } = await import('@/components/ui/selectionList'));
    await import('./UniversalSearchController');
}, 300_000);

function pluginSearchProjection(input: Readonly<{ pluginId: string; title: string; generation: number }>) {
    const providerId = `searchProvider:${input.pluginId}:entries`;
    return PluginProjectionV2Schema.parse({
        v: 2, generation: input.generation,
        familiesById: { pluginUi: { family: 'pluginUi', entriesById: {
            [providerId]: { id: providerId, pluginId: input.pluginId, occurrenceId: `occurrence-${input.pluginId}`, contributionKind: 'searchProvider', descriptorId: 'entries',
                identity: { pluginId: input.pluginId, localId: 'entries' }, action: { pluginId: input.pluginId, localId: 'search' } },
        } } },
        actionsById: { [`${input.pluginId}/search`]: { id: 'search', pluginId: input.pluginId, occurrenceId: `occurrence-${input.pluginId}`, title: input.title, icon: 'action',
            scopes: ['global'], surfaces: ['ui'], execution: { target: 'daemon' }, dangerLevel: 'safe', available: true } },
    });
}

describe('UniversalSearchController exact Home scope', () => {
    function projectSection() {
        const section = selectionListProps()?.rootStep.sections.find(item => item.id === 'projects');
        return section?.kind === 'static' ? section : undefined;
    }

    it.each(['chosen Home', 'all Homes'] as const)('finds and opens the addressed Project in %s', async (mode) => {
        const { UniversalSearchController } = await import('./UniversalSearchController');
        const allHomes = mode === 'all Homes';
        const projectId = allHomes ? 'same-project' : 'cobalt-project';
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b' } };
        const closeSearch = vi.fn();
        fixture.workspaceRefs = [{ id: 'same-project', serverId: HOME_A, machineId: 'machine-a', rootPath: '/repo/amber', label: 'Orchard Amber', createdAtMs: 1 }];
        fixture.homeBProjectRows = [{ id: projectId, serverId: HOME_B, machineId: 'machine-b', rootPath: '/repo/cobalt', label: 'Orchard Cobalt', createdAtMs: 1 }];
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="Orchard"
            sessionDiscoveryScope={allHomes ? 'allHomes' : undefined}
            initialScope={{ accountId: allHomes ? 'account-a' : 'account-1', serverId: allHomes ? HOME_A : HOME_B, sessionId: null, machineId: null, rootPath: null }}
            presentation="modal" onRequestClose={closeSearch} />, null, content => content);
        const projectLabels = () => projectSection()?.options.map(option => option.label).sort();
        await vi.waitFor(() => {
            expect(projectLabels()).toEqual(allHomes ? ['Orchard Amber', 'Orchard Cobalt'] : ['Orchard Cobalt']);
        });
        expect(new Set(projectSection()?.options.map(option => option.id)).size).toBe(allHomes ? 2 : 1);
        await act(async () => { selectionListProps()?.onChangeInputValue?.('Orchard Cobalt'); });
        expect(fixture.homeBProjectList).toHaveBeenCalledTimes(1);

        const option = projectSection()?.options.find(option => option.label === 'Orchard Cobalt');
        if (!option) throw new Error('Missing Home B Project');
        await act(async () => {
            option.onSelect?.();
            selectionListProps()?.onSelect?.(option.id, option);
            await vi.waitFor(() => expect(harness.routerPush).toHaveBeenCalled());
        });
        const href = new URL(String(harness.routerPush.mock.lastCall?.[0]), homeUrl(HOME_A));
        expect(href.searchParams.get('serverId')).toBe(HOME_B);
        expect(href.pathname).toBe(`/projects/${projectId}/overview`);
        expect(closeSearch).toHaveBeenCalledOnce();
        expect(harness.modalAlert).not.toHaveBeenCalled();
    });

    it('withdraws the Project list read when the chosen Home signs out during Search', async () => {
        const { UniversalSearchController } = await import('./UniversalSearchController');
        const pending = createDeferred<void>();
        fixture.homeBProjectList.mockImplementation(() => pending.promise);
        fixture.homeBProjectRows = [{ id: 'late-project', serverId: HOME_B, machineId: 'machine-b', rootPath: '/repo/late', label: 'Late Orchard', createdAtMs: 1 }];
        try {
            await renderScreen(<UniversalSearchController commands={[]} initialQuery="Late Orchard"
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                presentation="modal" onRequestClose={vi.fn()} />);
            await vi.waitFor(() => expect(projectSection()?.resultHint).toBe(t('universalSearch.searchingGroup')));
            const signal = fixture.homeBProjectList.mock.lastCall?.[0];
            expect(signal?.aborted).toBe(false);
            await act(async () => {
                expect(await TokenStorage.removeCredentialsForServerUrl(homeUrl(HOME_B))).toBe(true);
                pending.resolve();
            });
            await vi.waitFor(() => {
                expect(signal?.aborted).toBe(true);
                expect(projectSection()?.options).toEqual([]);
                expect(projectSection()?.resultHint).toBe(t('universalSearch.groupFailed', { group: t('universalSearch.sections.projects') }));
            });
        } finally {
            pending.resolve();
        }
    });

    it('preserves selected-Home display demand and admits extra Homes only while discovering matches', async () => {
        const { getVisibleSessionListSurfaces, subscribeSessionSurfaceVisibility } = await import('@/sync/domains/session/sessionSurfaceVisibility');
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery=""
            sessionDiscoveryScope="allHomes"
            initialScope={{ accountId: 'account-a', serverId: HOME_A, sessionId: null, machineId: null, rootPath: null }}
            presentation="modal" onRequestClose={vi.fn()} />);
        const pendingInventory = createDeferred<void>();
        fixture.inventoryHold = pendingInventory.promise;
        const demandPublications: Array<{
            display: ReturnType<typeof getVisibleSessionListSurfaces>;
            sessions: ReturnType<typeof getVisibleSessionListSurfaces>;
        }> = [];
        const unsubscribe = subscribeSessionSurfaceVisibility(() => demandPublications.push({
            display: getVisibleSessionListSurfaces(), sessions: getVisibleSessionListSurfaces('session'),
        }));
        try {
            const recentIds = Array.from({ length: 5 }, (_, index) => `recent-${index}`);
            await act(async () => {
                for (const serverId of [HOME_A, HOME_B]) storage.getState().applyServerScopedSessionListRows(serverId, [
                    createSessionListRenderableSessionFixture({ id: 'unsettled', serverId,
                        updatedAt: 1, encryptionMode: 'e2ee', encryptedContentAvailability: null, metadata: null }),
                    ...(serverId === HOME_A ? recentIds.map((id, index) => createSessionListRenderableSessionFixture({
                        id, serverId, updatedAt: index + 2, encryptionMode: 'e2ee',
                        encryptedContentAvailability: null, metadata: null,
                    })) : []),
                ], { source: 'rowOnly', mode: 'append' });
            });
            await flushHookEffects();
            expect(demandPublications.find(publication => publication.display.length >= recentIds.length)).toEqual({
                display: recentIds.map(sessionId => ({ serverId: HOME_A, sessionId })),
                sessions: [],
            });
            expect(demandPublications.filter(publication => publication.display.length > recentIds.length)).toEqual([]);
            expect(demandPublications.every(publication => publication.display.every(address => address.serverId === HOME_A))).toBe(true);
            expect(network.httpRequests.filter(request => new URL(request.url).pathname === '/v2/sessions/read-batch'
                && new URL(request.url).origin === homeUrl(HOME_B))).toEqual([]);
            await act(async () => { selectionListProps()?.onChangeInputValue?.('Needle'); });
            await flushHookEffects();
            // Acquisition can settle during the act; observe its real demand publication rather than its duration.
            expect(demandPublications.some(publication => publication.display.some(address =>
                address.serverId === HOME_B && address.sessionId === 'unsettled'))).toBe(true);
            expect(demandPublications.some(publication => publication.display.some(address =>
                address.serverId === HOME_A && address.sessionId === 'unsettled'))).toBe(true);
            expect(demandPublications.every(publication => publication.sessions.length === 0)).toBe(true);
            await act(async () => { selectionListProps()?.onChangeInputValue?.(''); });
            await flushHookEffects();
            expect(getVisibleSessionListSurfaces().every(address => address.serverId === HOME_A)).toBe(true);
        } finally { unsubscribe(); pendingInventory.resolve(); }
    });

    it('discovers palette Sessions across credential-bound Homes and Machines without refetching on refinement', async () => {
        fixture.sessionListRows = [
            { serverId: HOME_A, serverName: 'Home A', session: { id: 'same-id', updatedAt: 2,
                metadata: { name: 'Needle local', machineId: 'machine-a', path: '/repo/a' } } },
            { serverId: HOME_B, serverName: 'Home B', session: { id: 'same-id', updatedAt: 3,
                metadata: { name: 'Needle remote', machineId: 'machine-b', path: '/repo/b' } } },
        ];
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="Needle"
            sessionDiscoveryScope="allHomes"
            initialScope={{ accountId: 'account-a', serverId: HOME_A, sessionId: null, machineId: 'machine-a', rootPath: '/repo/a' }}
            presentation="modal" onRequestClose={vi.fn()} />);
        const sessionOptions = () => selectionListProps()?.rootStep.sections.flatMap(section =>
            section.id === 'sessions' && section.kind === 'static' ? section.options : []) ?? [];
        await vi.waitFor(() => expect(sessionOptions().map(option => option.label)).toEqual(['Needle remote', 'Needle local']));
        expect(new Set(sessionOptions().map(option => option.id)).size).toBe(2);
        expect(inventoryRequests().map(request => new URL(request.url).origin).sort()).toEqual([homeUrl(HOME_A), homeUrl(HOME_B)]);
        await act(async () => { selectionListProps()?.onChangeInputValue?.('Needle remote'); });
        await flushHookEffects();
        expect(inventoryRequests()).toHaveLength(2);
        const scopeFilter = selectionListProps()?.filters?.find(filter => filter.id === 'scope');
        const homeB = scopeFilter?.options?.find(option => option.label === 'Home B');
        expect(homeB).toBeDefined();
        await act(async () => { scopeFilter?.onChange?.(homeB!.id); });
        await vi.waitFor(() => expect(sessionOptions().map(option => option.label)).toEqual(['Needle remote']));
        await act(async () => {
            fixture.sessionListRows = fixture.sessionListRows.filter(row => row.serverId !== HOME_B);
            await network.setAccount(homeUrl(HOME_B), 'replacement-account');
            await TokenStorage.setCredentialsForServerUrl(homeUrl(HOME_B), { serverId: HOME_B }, { token: createAccountTokenForTests('replacement-account') });
        });
        await vi.waitFor(() => expect(sessionOptions().map(option => option.label)).not.toContain('Needle remote'));
    });

    it('ranks Needs-you Session matches before newer matches using the shared work-status owner', async () => {
        fixture.sessionListRows = [
            { serverId: HOME_A, serverName: 'Home A', session: { id: 'recent', updatedAt: 30, metadata: { name: 'Needle recent' } } },
            { serverId: HOME_A, serverName: 'Home A', session: { id: 'needs-you', updatedAt: 1, metadata: { name: 'Older Needle decision' } } },
        ];
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="Needle"
            initialScope={{ accountId: 'account-a', serverId: HOME_A, sessionId: null, machineId: null, rootPath: null }}
            presentation="modal" onRequestClose={vi.fn()} />);
        await vi.waitFor(() => expect(storage.getState().sessionListRowsByServerId[HOME_A]?.['needs-you']).toBeDefined());
        await act(async () => storage.getState().applyServerScopedSessionListRowPatches(HOME_A, [{
            sessionId: 'needs-you', patch: row => ({ viewer: { ...row.viewer!, attention: {
                needsAttention: true, primary: 'pending_blocked', reasons: ['pending_blocked'], presentation: 'full',
            } } }),
        }]));
        const { filterSelectionListSections } = await import('@/components/ui/selectionList/filterSelectionListSections');
        const filtered = filterSelectionListSections(selectionListProps()!.rootStep.sections, 'Needle');
        expect(filtered.flatMap(section => section.id === 'sessions' && section.kind === 'static'
            ? section.options.map(option => option.label) : [])).toEqual(['Older Needle decision', 'Needle recent']);
    });

    it('keeps the opening query behind a nested command step and returns the person to it', async () => {
        const { UniversalSearchController } = await import('./UniversalSearchController');
        // Like the real Change theme command, neither suggested for an empty query nor in a context category.
        const screen = await renderScreen(<UniversalSearchController
            commands={[{ id: 'change-theme', title: 'Change theme', action: async () => {},
                loadCommands: async () => [{ id: 'warm-paper', title: 'Warm Paper', action: async () => {} }] }]}
            initialQuery="Change theme" presentation="modal" onRequestClose={vi.fn()} />);

        expect(selectionListProps()?.inputValue).toBe('Change theme');
        await screen.pressByTestIdAsync('command-palette:option:change-theme');
        await flushHookEffects();

        // The nested step starts its own search; the parent row it came from stays in the root.
        expect(selectionListProps()?.inputValue).toBe('');
        await vi.waitFor(async () => {
            await flushHookEffects();
            expect(screen.findByTestId('command-palette:option:warm-paper')).not.toBeNull();
        });
        await act(async () => { selectionListProps()?.onChangeInputValue?.('Paper'); });
        expect(selectionListProps()?.inputValue).toBe('Paper');
        await screen.pressByTestIdAsync('selection-list:header:leading:back-chip');
        expect(selectionListProps()?.inputValue).toBe('Change theme');
        expect(screen.findByTestId('command-palette:option:change-theme')).not.toBeNull();
    });

    it.each(['', 'Needle'])('hides tagged cached Session recents/matches for query %j before the recent limit, preserving other Homes', async (query) => {
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery={query}
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
            presentation="modal" onRequestClose={vi.fn()} />);
        const rows = Array.from({ length: 7 }, (_, index) => createSessionListRenderableSessionFixture({
            id: `cached-${index}`, updatedAt: index, metadata: { name: `Needle ${index}`, path: '/repo', host: 'host' },
        }));
        await act(async () => {
            storage.setState({ settings: { ...storage.getState().settings, sessionListHiddenTagIdsWhileRecording: { [HOME_B]: ['private'] } },
                sessionListRowsByServerId: { [HOME_B]: Object.fromEntries(rows.map(row => [row.id, row])) } });
            storage.getState().setSessionTagAssignmentsOptimistic(HOME_B, 'cached-6', ['private']);
            storage.getState().setSessionTagAssignmentsOptimistic(HOME_A, 'cached-5', ['private']);
            setScreenSharingPrivacyActive(true);
        });
        const labels = () => {
            const section = selectionListProps()?.rootStep.sections.find(item => item.id === 'sessions');
            return section?.kind === 'static' ? section.options.map(option => option.label) : [];
        };
        expect(labels()).toEqual(query ? ['Needle 5', 'Needle 4', 'Needle 3', 'Needle 2', 'Needle 1', 'Needle 0'] : ['Needle 5', 'Needle 4', 'Needle 3', 'Needle 2', 'Needle 1']);
        await act(async () => { setScreenSharingPrivacyActive(false); });
        expect(labels()[0]).toBe('Needle 6');
    });

    it('filters initial and progress message hits with fresh privacy state while a resolver is retained', async () => {
        fixture.featureEnabled['memory.search'] = true;
        fixture.homeSearch.mockResolvedValue({ v: 1, ok: true, hits: [
            { sessionId: 'private-message', seqFrom: 7, seqTo: 7, createdAtFromMs: 1, createdAtToMs: 1, summary: 'private snippet', score: 0.5 },
            { sessionId: 'public-message', seqFrom: 8, seqTo: 8, createdAtFromMs: 1, createdAtToMs: 1, summary: 'public snippet', score: 0.5 },
        ] });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="needle"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
            presentation="modal" onRequestClose={vi.fn()} />);
        const section = selectionListProps()?.rootStep.sections.find(item => item.id === 'transcript');
        if (!section || section.kind !== 'dynamic') throw new Error('Messages section missing');
        await vi.waitFor(async () => {
            await flushHookEffects();
            expect(JSON.stringify(mountedSearch?.tree.toJSON())).toContain('private snippet');
        });
        await act(async () => {
            storage.setState({ settings: { ...storage.getState().settings, sessionListHiddenTagIdsWhileRecording: { [HOME_B]: ['private'] } } });
            storage.getState().setSessionTagAssignmentsOptimistic(HOME_B, 'private-message', ['private']);
            setScreenSharingPrivacyActive(true);
        });
        expect(JSON.stringify(mountedSearch?.tree.toJSON())).not.toContain('private snippet');
        const pages: string[] = [];
        const hidden = await section.resolve('needle', new AbortController().signal, page => { pages.push(JSON.stringify(page.options)); });
        expect(JSON.stringify(hidden.options)).toContain('public snippet');
        expect(JSON.stringify(hidden.options)).not.toContain('private snippet');
        expect(pages.length).toBeGreaterThan(0);
        expect(pages.join('')).not.toContain('private snippet');
        await act(async () => { setScreenSharingPrivacyActive(false); });
        const restored = await section.resolve('needle', new AbortController().signal);
        expect(JSON.stringify(restored.options)).toContain('private snippet');
        await vi.waitFor(async () => {
            await flushHookEffects();
            expect(JSON.stringify(mountedSearch?.tree.toJSON())).toContain('private snippet');
        });
    });

    it.each([
        { query: '', source: undefined },
        { query: 'needle', source: 'files' as const },
        { query: 'needle', source: 'fileContent' as const },
        { query: 'needle', source: 'symbols' as const },
    ])('makes no conversation acquisitions without conversation demand (%j)', async ({ query, source }) => {
        fixture.singleHome = true;
        fixture.scopedPluginProjections.set(`${HOME_B}:machine-b`, PluginProjectionV2Schema.parse({ v: 2, generation: 1 }));
        fixture.featureEnabled['memory.search'] = true;
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b' } };
        fixture.daemonRpc.mockImplementation(async call => {
            if (call.method === RPC_METHODS.DAEMON_MEMORY_SETTINGS_GET) return { ...DEFAULT_MEMORY_SETTINGS, enabled: true };
            throw Object.assign(new Error('Availability transport unavailable'), { rpcErrorCode: 'RPC_REQUEST_TIMEOUT' });
        });
        let credentialsCurrent = false;
        let requestsBeforeOpen = 0;
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery={query} initialSource={source}
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-b', rootPath: null }}
            presentation="modal" onRequestClose={vi.fn()} />,
        <SearchCredentialBindingProbe observe={current => { credentialsCurrent = current; }} />, content => {
            requestsBeforeOpen = network.requests.length;
            fixture.daemonRpc.mockClear();
            return content;
        });
        await waitForHomeGovernance(() => expect(credentialsCurrent).toBe(true));
        await act(async () => { await flushHookEffects({ cycles: 4, turns: 2 }); });
        const acquisitionCount = network.requests.slice(requestsBeforeOpen).filter(request => [
            RPC_METHODS.DAEMON_MEMORY_SETTINGS_GET,
            RPC_METHODS.DAEMON_MEMORY_STATUS,
            ...(query ? [] : [RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE]),
        ].some(method => method === request.method || request.method.endsWith(`:${method}`))).length;
        expect(acquisitionCount).toBe(0);
        if (!query) expect(fixture.daemonRpc).not.toHaveBeenCalled();
        expect(fixture.homeSearch).not.toHaveBeenCalled();
    });
    it('renders a known indexed reply before document admission finishes, then adds admitted documents', async () => {
        fixture.featureEnabled = { search: false, 'memory.search': true };
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b' } };
        const documents = createDeferred<void>();
        let documentsReleased = false;
        fixture.daemonRpc.mockImplementation(async call => {
            if (call.method === RPC_METHODS.DAEMON_MEMORY_SETTINGS_GET) return { ...DEFAULT_MEMORY_SETTINGS, enabled: true };
            if (call.method === RPC_METHODS.DAEMON_MEMORY_STATUS) return {
                v: 1, enabled: true, indexMode: 'deep', hintsIndexReady: false, deepIndexReady: true,
                activeIndexReady: true, activeIndexSearchable: true, embeddingsEnabled: false,
                embeddingsMode: 'disabled', embeddingsPresetId: null, embeddingsProviderKind: null,
                embeddingsModelId: null, embeddingsRuntimeState: 'unavailable', embeddingsUsingFallback: false,
                tier1DbPath: null, deepDbPath: '/memory/deep.sqlite', tier1DbBytes: null, deepDbBytes: 1,
                documentSearchSupported: true,
            };
            const query = MemorySearchQueryV1Schema.parse(call.payload);
            if (query.corpora?.includes('documents')) {
                await documents.promise;
                return { v: 1, ok: true, documents: { state: 'ready' }, hits: [{ type: 'artifact',
                    ref: { kind: 'doc', serverId: HOME_B, artifactId: 'orchard-memory' },
                    revision: { headerVersion: 1, bodyVersion: 1 }, location: 'facts',
                    summary: 'amber orchard document', score: 0.5 }] };
            }
            return { v: 1, ok: true, hits: [{ sessionId: 'session-b', seqFrom: 7, seqTo: 7,
                createdAtFromMs: 1, createdAtToMs: 1, summary: 'amber orchard, silver meadow', score: 0.5 }] };
        });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        try {
            const screen = await renderScreen(<UniversalSearchController commands={[]} initialQuery="amber orchard"
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                presentation="modal" onRequestClose={vi.fn()} />);
            await act(async () => {
                await vi.waitFor(() => expect(JSON.stringify(screen.tree.toJSON())).toContain('silver meadow'));
            });
            expect(documentsReleased).toBe(false);
            expect(JSON.stringify(screen.tree.toJSON())).not.toContain('amber orchard document');
            documentsReleased = true;
            await act(async () => { documents.resolve(); await flushHookEffects({ cycles: 4, turns: 2 }); });
            await vi.waitFor(() => expect(JSON.stringify(screen.tree.toJSON())).toContain('amber orchard document'));
            expect(JSON.stringify(screen.tree.toJSON())).toContain('silver meadow');
        } finally { documents.resolve(); }
    });
    it('reports unavailable daemon status once without issuing a fallback search', async () => {
        fixture.featureEnabled = { search: false, 'memory.search': true };
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b' } };
        fixture.daemonRpc.mockImplementation(async (call) => {
            if (call.method === 'daemon.memory.settings.get') return DEFAULT_MEMORY_SETTINGS;
            if (call.method === 'daemon.memory.status') throw Object.assign(new Error('Older daemon'), {
                rpcErrorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE,
            });
            return { v: 1, ok: true, hits: [{ sessionId: 'session-b', seqFrom: 9, seqTo: 9,
                createdAtFromMs: 1, createdAtToMs: 1, summary: 'Old transcript match', score: 0.5 }] };
        });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="recovery"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
            presentation="modal" onRequestClose={vi.fn()} />);
        const section = selectionListProps()?.rootStep.sections.find((item) => item.id === 'transcript');
        if (!section || section.kind !== 'dynamic') throw new Error('Memory search section missing');
        const resolved = await section.resolve('recovery', new AbortController().signal);
        expect(resolved.options).toHaveLength(0);
        // One cause per line: the outdated machine explains the missing document search too.
        expect(resolved.resultHint).toBe('Needs an update: tester.local');
        expect(fixture.daemonRpc.mock.calls.filter(([call]) => call.method === RPC_METHODS.DAEMON_MEMORY_SEARCH)).toEqual([]);
    });

    it('names the offline Machine in the selected Home inside the empty Messages section', async () => {
        fixture.featureEnabled = { search: false, 'memory.search': true };
        fixture.memoryMachine = { serverId: HOME_B, machine: {
            id: 'machine-b', active: false, activeAt: 0, displayName: 'Cedar Workshop',
        } };
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="slack water"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
            presentation="modal" onRequestClose={vi.fn()} />);
        const section = selectionListProps()?.rootStep.sections.find((item) => item.id === 'transcript');
        if (!section || section.kind !== 'dynamic') throw new Error('Memory search section missing');
        const resolved = await section.resolve('slack water', new AbortController().signal);
        expect(resolved.options).toHaveLength(0);
        // A bare coverage line under Messages says neither the query nor that nothing matched (accept-r333 S3).
        expect(resolved.emptyHint).toBe('No messages match “slack water” · Offline: Cedar Workshop');
        expect(resolved.resultHint).toBe('Offline: Cedar Workshop');
    });

    it('updates Messages after the Machine in a search address becomes known and reachable', async () => {
        fixture.featureEnabled = { search: false, 'memory.search': true };
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'already-loaded' } };
        fixture.daemonRpc.mockImplementation(async call => {
            if (call.method === RPC_METHODS.DAEMON_MEMORY_SETTINGS_GET) return DEFAULT_MEMORY_SETTINGS;
            throw new Error(`Unexpected Memory RPC: ${call.method}`);
        });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        const { resolveUniversalSearchRouteInitialScope } = await import('./universalSearchScope');
        const screen = await renderScreen(<UniversalSearchController commands={[]} initialQuery="slack water"
            initialScope={resolveUniversalSearchRouteInitialScope({ serverId: HOME_B, machineId: 'workshop' })}
            presentation="modal" onRequestClose={vi.fn()} />);
        const rendered = () => JSON.stringify(screen.tree.toJSON());
        await vi.waitFor(async () => {
            await act(async () => { await flushHookEffects({ cycles: 4, turns: 2 }); });
            expect(rendered()).toContain('Offline: This machine');
        });
        await act(async () => {
            storage.getState().applyMachines([createMachineFixture({
                id: 'workshop', active: true, activeAt: Date.now(),
            })], false, { sourceServerId: HOME_B });
        });
        await vi.waitFor(async () => {
            await act(async () => { await flushHookEffects({ cycles: 4, turns: 2 }); });
            expect(rendered()).toContain('No messages match');
            expect(rendered()).not.toContain('Offline:');
        });
    });

    it('keeps mixed memory hits and opens their named topic through the qualified document route', async () => {
        fixture.featureEnabled['memory.search'] = true;
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b' } };
        // A daemon Session hit is returned only for a Session the Home lets this Account read.
        fixture.sessionListRows = [{ serverId: HOME_B, serverName: 'Home B',
            session: { id: 'session-b', updatedAt: 1, metadata: { name: 'Past release', path: '/repo/b', machineId: 'machine-b' } } }];
        fixture.homeSearch.mockResolvedValue({ v: 1, ok: true, hits: [{ sessionId: 'session-b',
            seqFrom: 7, seqTo: 7, createdAtFromMs: 1, createdAtToMs: 1,
            summary: 'Past release discussion', score: 0.5 }] });
        const statusFixture = {
            v: 1, enabled: true, indexMode: 'deep', hintsIndexReady: false,
            deepIndexReady: true, activeIndexReady: true, activeIndexSearchable: true, embeddingsEnabled: false,
            embeddingsMode: 'disabled', embeddingsPresetId: null, embeddingsProviderKind: null,
            embeddingsModelId: null, embeddingsRuntimeState: 'unavailable', embeddingsUsingFallback: false,
            tier1DbPath: null, deepDbPath: '/memory/deep.sqlite', tier1DbBytes: null, deepDbBytes: 1,
            documentSearchSupported: true,
        };
        const resultFixture = {
            v: 1, ok: true, documents: { state: 'ready' }, hits: [
                { type: 'artifact', ref: { kind: 'doc', serverId: HOME_B, artifactId: 'memory/b' },
                    revision: { headerVersion: 1, bodyVersion: 2 },
                    location: { type: 'topic', title: 'Release & recovery' }, factId: 'fact/b',
                    summary: 'Keep release recovery steps', score: 0.8 },
                { type: 'artifact', ref: { kind: 'doc', serverId: HOME_B, artifactId: 'memory/b' },
                    revision: { headerVersion: 1, bodyVersion: 2 },
                    location: { type: 'topic', title: 'facts' }, factId: 'same-fact',
                    summary: 'Named facts topic', score: 0.7 },
                { type: 'artifact', ref: { kind: 'doc', serverId: HOME_B, artifactId: 'memory/b' },
                    revision: { headerVersion: 1, bodyVersion: 2 }, location: 'facts', factId: 'same-fact',
                    summary: 'Key facts section', score: 0.6 },
                { sessionId: 'session-b', seqFrom: 7, seqTo: 7,
                    createdAtFromMs: 1, createdAtToMs: 1, summary: 'Past release discussion', score: 0.5 },
            ],
        };
        fixture.daemonRpc.mockImplementation(async call => call.method === 'daemon.memory.settings.get' ? DEFAULT_MEMORY_SETTINGS
            : call.method === 'daemon.memory.status' ? statusFixture : resultFixture);
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="recovery"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
            presentation="modal" onRequestClose={vi.fn()} />);
        const section = selectionListProps()?.rootStep.sections.find((item) => item.id === 'transcript');
        if (!section || section.kind !== 'dynamic') throw new Error('Memory search section missing');
        const resolved = await section.resolve('recovery', new AbortController().signal);
        expect(resolved.options.map((option) => option.label))
            .toContain('Keep release recovery steps');
        expect(fixture.homeSearch).toHaveBeenCalledWith(expect.objectContaining({ serverId: HOME_B, accountId: 'account-1' }));
        const query = fixture.daemonRpc.mock.calls.find(([call]) => call.method === 'daemon.memory.search')?.[0];
        expect(query).toMatchObject({ serverId: HOME_B, accountId: 'account-1', machineId: 'machine-b',
            payload: { corpora: ['documents'] } });
        expect(resolved.options).toHaveLength(4);
        expect(new Set(resolved.options.map((option) => option.id)).size).toBe(4);
        const memoryOption = resolved.options.find((option) => option.label === 'Keep release recovery steps');
        if (!memoryOption) throw new Error('Remembered fact missing');
        await act(async () => {
            memoryOption.onSelect?.();
            selectionListProps()?.onSelect?.(memoryOption.id, memoryOption);
            await vi.waitFor(() => expect(harness.routerPush).toHaveBeenCalledWith(
                '/settings/prompts/memory/memory%2Fb?serverId=srv_fsp_controller_b&topic=Release%20%26%20recovery&fact=fact%2Fb',
            ));
        });
        const sessionOption = resolved.options.find((option) => option.subtitle === 'Past release discussion');
        if (!sessionOption) throw new Error('Past Session missing');
        await act(async () => {
            sessionOption.onSelect?.();
            selectionListProps()?.onSelect?.(sessionOption.id, sessionOption);
            await vi.waitFor(() => expect(harness.routerNavigate).toHaveBeenCalledWith('/session/session-b?serverId=srv_fsp_controller_b&jumpSeq=7', expect.objectContaining({ dangerouslySingular: expect.any(Function) })));
        });
    });

    it('keeps a typed Messages section with a truthful hint when transcript search is disabled', async () => {
        fixture.featureEnabled = { search: false, 'memory.search': false };
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="needle"
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        const rootStep = selectionListProps()?.rootStep;
        const transcript = rootStep?.sections.find((section) => section.id === 'transcript');
        expect(transcript?.kind).toBe('dynamic');
        if (!transcript || transcript.kind !== 'dynamic') throw new Error('Messages availability section missing');
        const resolved = await transcript.resolve('needle', new AbortController().signal);
        expect(resolved.options).toEqual([]);
        expect(resolved.emptyHint).toBe('Enable memory search in Features to configure local indexing.');
        expect(rootStep?.emptyStateLabel).toBe('No matches');

        await act(async () => {
            selectionListProps()?.onSelect?.('missing-result', { id: 'missing-result', label: 'Missing' });
        });
        await vi.waitFor(() => expect(harness.modalAlert).toHaveBeenCalledWith(
            'Error',
            'Search failed. Please try again.',
        ));
    });

    it('keeps an explicit empty scope closed instead of widening to ambient or cross-Home entities', async () => {
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="needle"
                initialScope={{ accountId: null, serverId: null, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId="ambient-session-a"
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        const ids = selectionListProps()?.rootStep.sections.map((section) => section.id) ?? [];
        expect(ids).not.toContain('transcript');
        expect(ids).not.toContain('sessions');
        expect(fixture.homeSearch).not.toHaveBeenCalled();
    });

    it('uses the canonical Session organization projection when matching Session tags', async () => {
        fixture.sessionListRows = [{
            serverId: HOME_B,
            serverName: 'Home B',
            session: {
                id: 'session-b',
                updatedAt: 1,
                metadata: { name: 'Home B session', path: '/repo/b' },
            },
        }];
        fixture.sessionOrganizationProjection = {
            schemaVersion: 1,
            version: 1,
            orderedPinSessionIds: [],
            pinnedSessionIds: [],
            railPinnedSessionIds: [],
            pinsBySessionId: {},
            foldersById: {},
            folderAssignmentsBySessionId: {},
            tagsById: {
                urgent: {
                    tagId: 'urgent',
                    tagKey: 'tag/urgent',
                    sortKey: 'a',
                    display: { t: 'plain', v: { label: 'Urgent' } },
                    displayState: { status: 'available', value: { label: 'Urgent' } },
                    archivedAt: null,
                    createdAt: 1,
                    updatedAt: 1,
                },
            },
            tagAssignmentsBySessionId: { 'session-b': ['urgent'] },
            attentionStandingsBySessionId: {},
            appearancesBySessionId: {},
            sessionAppearancesBySessionId: {},
            sessionAppearancesSupported: false,
            orderEntriesByScopeKey: {},
            labelsByLabelKey: {},
        };
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="Urgent"
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        await vi.waitFor(() => {
            const sessionSection = selectionListProps()?.rootStep.sections.find((section) => section.id === 'sessions');
            if (!sessionSection || sessionSection.kind !== 'static') throw new Error('Sessions section missing');
            expect(sessionSection.options[0]?.searchText).toContain('Urgent');
        });
    });

    it('projects Session search metadata only when the selected Home inventory changes', async () => {
        const machine = createMachineFixture({
            id: 'search-session-machine',
            metadata: { ...createMachineFixture().metadata!, displayName: 'Build desk' },
        });
        fixture.sessionListRows = Array.from({ length: 1_000 }, (_, index) => ({
            serverId: HOME_A,
            serverName: 'Home A',
            session: { id: `search-session-${index}`, updatedAt: index + 1,
                metadata: { name: `Needle Session ${index}`, path: `/repo/${index}`, machineId: machine.id } },
        }));
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="needle"
            initialScope={{ accountId: 'account-a', serverId: HOME_A, sessionId: null, machineId: null, rootPath: null }}
            presentation="modal" onRequestClose={vi.fn()} />);
        const sessionOptions = () => {
            const section = selectionListProps()?.rootStep.sections.find(item => item.id === 'sessions');
            if (!section || section.kind !== 'static') throw new Error('Sessions section missing');
            return section.options;
        };
        await vi.waitFor(() => expect(sessionOptions()[0]?.label).toBe('Needle Session 999'));
        await act(async () => storage.getState().applyMachines([machine], true, { sourceServerId: HOME_A }));
        expect(sessionOptions()[0]?.subtitle).toContain('Build desk');
        const rows = storage.getState().sessionListRowsByServerId[HOME_A]!;
        expect(Object.keys(rows)).toHaveLength(1_000);
        let metadataReads = 0;
        for (const row of Object.values(rows)) {
            const metadata = row.metadata;
            // Observe reads of the real admitted row; internal title/search logic remains real.
            Object.defineProperty(row, 'metadata', { configurable: true, enumerable: true,
                get: () => { metadataReads += 1; return metadata; } });
        }
        for (const query of ['needle s', 'needle se', 'needle session']) {
            await act(async () => { selectionListProps()?.onChangeInputValue?.(query); });
        }
        expect(metadataReads, 'typing must only match the already-projected search rows').toBe(0);

        for (let tick = 1; tick <= 3; tick += 1) {
            await act(async () => storage.getState().applyMachines([{
                ...machine, activeAt: machine.activeAt + tick, updatedAt: machine.updatedAt + tick,
            }], false, { sourceServerId: HOME_A }));
        }
        expect(metadataReads, 'three Machine heartbeats must not re-project 1,000 Session rows').toBe(0);
        await act(async () => storage.getState().markMachineListSettled(HOME_A));
        await act(async () => storage.getState().markMachineListUnavailable(HOME_A));
        expect(metadataReads, 'Machine list settlement and recovery must keep 1,000 unchanged Session projections').toBe(0);
        await act(async () => storage.getState().applyMachines([{
            ...machine, updatedAt: machine.updatedAt + 4, metadataVersion: machine.metadataVersion + 1,
            metadata: { ...machine.metadata!, displayName: 'Build desktop' },
        }], false, { sourceServerId: HOME_A }));
        expect(sessionOptions()[0]?.subtitle).toContain('Build desktop');
        metadataReads = 0;

        const { buildSessionListRenderableFromSession } = await import('@/sync/domains/session/listing/sessionListRenderable');
        const foreignRow = buildSessionListRenderableFromSession(createSessionFixture({
            id: 'search-session-999', serverId: HOME_B,
            metadata: MetadataSchema.parse({ name: 'Foreign Session', path: '/foreign' }),
        }));
        await act(async () => {
            storage.getState().applyServerScopedSessionListRows(HOME_B, [foreignRow], { source: 'rowOnly', mode: 'append' });
        });
        expect(storage.getState().sessionListRowsByServerId[HOME_B]?.[foreignRow.id]?.metadata?.name).toBe('Foreign Session');
        expect(metadataReads, 'foreign Home inventory must not re-project selected Home metadata').toBe(0);
        expect(sessionOptions()[0]?.label).toBe('Needle Session 999');

        await act(async () => {
            storage.getState().applyServerScopedSessionListRowPatches(HOME_A, [{
                sessionId: 'search-session-0',
                patch: row => ({ updatedAt: 2_000, metadata: { ...row.metadata!, name: 'Needle Session renamed' } }),
            }]);
        });
        expect(metadataReads, 'genuine selected Home metadata replacement must reach search').toBeGreaterThan(0);
        expect(sessionOptions()[0]?.label).toBe('Needle Session renamed');
        const beforeQuery = metadataReads;
        await act(async () => { selectionListProps()?.onChangeInputValue?.('renamed'); });
        expect(metadataReads).toBe(beforeQuery);
        expect(sessionOptions()).toHaveLength(1_000);
        expect(sessionOptions()[0]).toMatchObject({ label: 'Needle Session renamed', searchText: expect.stringContaining('renamed') });
        const searchInput = mountedSearch?.findByTestId('selection-list:header:input');
        if (!searchInput) throw new Error('Search input missing');
        expect(searchInput.props['aria-activedescendant'])
            .toContain('search-session-0');
    });

    it('re-projects only the Session rows a list publish changed', async () => {
        fixture.sessionListRows = Array.from({ length: 1_000 }, (_, index) => ({
            serverId: HOME_A,
            serverName: 'Home A',
            session: { id: `row-session-${index}`, updatedAt: index + 1,
                metadata: { name: `Needle Session ${index}`, path: `/repo/${index}` } },
        }));
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="needle"
            initialScope={{ accountId: 'account-a', serverId: HOME_A, sessionId: null, machineId: null, rootPath: null }}
            presentation="modal" onRequestClose={vi.fn()} />);
        const sessionOptions = () => {
            const section = selectionListProps()?.rootStep.sections.find(item => item.id === 'sessions');
            if (!section || section.kind !== 'static') throw new Error('Sessions section missing');
            return section.options;
        };
        await vi.waitFor(() => expect(sessionOptions()[0]?.label).toBe('Needle Session 999'));
        let metadataReads = 0;
        // Observe every row except the one that changes (the store reads that one to replace it).
        for (const row of Object.values(storage.getState().sessionListRowsByServerId[HOME_A]!)) {
            if (row.id === 'row-session-500') continue;
            const metadata = row.metadata;
            // Observe reads of the real admitted row; internal title/search logic remains real.
            Object.defineProperty(row, 'metadata', { configurable: true, enumerable: true,
                get: () => { metadataReads += 1; return metadata; } });
        }

        // One Session changes three times: only its row is replaced; every other row keeps its identity.
        for (let tick = 1; tick <= 3; tick += 1) {
            await act(async () => {
                storage.getState().applyServerScopedSessionListRowPatches(HOME_A, [{
                    sessionId: 'row-session-500',
                    patch: () => ({ updatedAt: 5_000 + tick, metadata: { name: `Needle Session 500 v${tick}`, path: '/repo/500' } }),
                }]);
            });
        }
        expect(sessionOptions()[0]?.label).toBe('Needle Session 500 v3');
        expect(sessionOptions()).toHaveLength(1_000);
        expect(metadataReads, 'unchanged rows keep their projection').toBe(0);
    });

    it('ensures complete inventory once for the scope lifetime without exposing or restarting a result section', async () => {
                fixture.sessionListRows = [
            {
                serverId: HOME_A,
                serverName: 'Home A',
                session: {
                    id: 'unloaded-active',
                    updatedAt: 3,
                    archivedAt: null,
                    metadata: { name: 'Unloaded active needle', path: '/repo/active' },
                },
            },
            {
                serverId: HOME_A,
                serverName: 'Home A',
                session: {
                    id: 'unloaded-archived',
                    updatedAt: 2,
                    archivedAt: 1,
                    metadata: { name: 'Archived needle', path: '/repo/archived' },
                },
            },
        ];
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="needle"
                initialScope={{ accountId: 'account-a', serverId: HOME_A, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        await vi.waitFor(() => expect(inventoryRequests()).toHaveLength(1));
        expect(selectionListProps()?.rootStep.sections.some((section) => section.id === 'session-inventory')).toBe(false);
        await act(async () => {
            selectionListProps()?.onChangeInputValue?.('needle again');
        });
        await act(async () => undefined);
        expect(inventoryRequests()).toHaveLength(1);
        expect(inventoryRequests()[0]).toMatchObject({ url: expect.stringContaining(homeUrl(HOME_A)) });
        await vi.waitFor(() => {
            const sessions = selectionListProps()?.rootStep?.sections.find((section) => section.id === 'sessions');
            expect(sessions?.kind).toBe('static');
            if (!sessions || sessions.kind !== 'static') throw new Error('Sessions section not ready');
            expect(sessions.options.map((option) => option.label)).toEqual([
                'Unloaded active needle',
                'Archived needle',
            ]);
        });
    });

    it('reuses already-hydrated Home session rows for matching command queries without refetching full inventory, then fetches archived sessions on unmatched queries', async () => {
        fixture.sessionListRows = [
            {
                serverId: HOME_A,
                serverName: 'Home A',
                session: {
                    id: 'unloaded-archived',
                    updatedAt: 2,
                    archivedAt: 1,
                    metadata: { name: 'Archived needle', path: '/repo/archived' },
                },
            },
        ];
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[{
                    id: 'open-settings',
                    title: 'Open Settings',
                    category: 'Navigation',
                    action: vi.fn(),
                }]}
                initialQuery=""
                initialScope={{ accountId: 'account-a', serverId: HOME_A, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        await act(async () => {
            storage.getState().applyServerScopedSessionListRows(HOME_A, [
                createSessionListRenderableSessionFixture({
                    id: 'hydrated-active',
                    serverId: HOME_A,
                    metadata: { name: 'Hydrated Active Session', path: '/repo/active' },
                }),
            ], { source: 'rowOnly', mode: 'append' });
        });
        await flushHookEffects();
        expect(inventoryRequests()).toHaveLength(0);

        await act(async () => {
            selectionListProps()?.onChangeInputValue?.('Settings');
        });
        await flushHookEffects();
        expect(inventoryRequests()).toHaveLength(0);

        await act(async () => {
            selectionListProps()?.onChangeInputValue?.('Archived needle');
        });
        await vi.waitFor(() => expect(inventoryRequests()).toHaveLength(1));
        await vi.waitFor(() => {
            const sessions = selectionListProps()?.rootStep?.sections.find((section) => section.id === 'sessions');
            expect(sessions?.kind).toBe('static');
            if (!sessions || sessions.kind !== 'static') throw new Error('Sessions section not ready');
            expect(sessions.options.map((option) => option.label)).toContain('Archived needle');
        });
    });

    it('defers saved workflow demand on empty and locally-matched queries like Settings, then demands on unmatched or workflow queries', async () => {
        const onDemandSavedWorkflows = vi.fn();
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[{
                    id: 'open-settings',
                    title: 'Open Settings',
                    category: 'Navigation',
                    action: vi.fn(),
                }]}
                initialQuery=""
                initialScope={{ accountId: 'account-a', serverId: HOME_A, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onDemandSavedWorkflows={onDemandSavedWorkflows}
                onRequestClose={vi.fn()}
            />,
        );
        await flushHookEffects();
        expect(onDemandSavedWorkflows).toHaveBeenCalledTimes(0);

        await act(async () => {
            selectionListProps()?.onChangeInputValue?.('Settings');
        });
        await flushHookEffects();
        expect(onDemandSavedWorkflows).toHaveBeenCalledTimes(0);

        await act(async () => {
            selectionListProps()?.onChangeInputValue?.('Deploy staging');
        });
        await vi.waitFor(() => expect(onDemandSavedWorkflows).toHaveBeenCalledTimes(1));

        // Resetting to empty and typing an explicit workflow query demands once more.
        await act(async () => {
            selectionListProps()?.onChangeInputValue?.('');
        });
        await flushHookEffects();
        await act(async () => {
            selectionListProps()?.onChangeInputValue?.('workflow');
        });
        await vi.waitFor(() => expect(onDemandSavedWorkflows).toHaveBeenCalledTimes(2));
    });

    it('surfaces Session inventory failures section-locally while silencing cancellation', async () => {
        fixture.inventoryFailure = true;
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="needle"
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        await vi.waitFor(() => expect(inventoryRequests()).toHaveLength(1));
        expect(selectionListProps()?.rootStep.sections.some((section) => section.id === 'session-inventory')).toBe(false);
        await vi.waitFor(() => {
            const sessions = selectionListProps()?.rootStep.sections.find((section) => section.id === 'sessions');
            expect(sessions?.kind).toBe('static');
            expect(sessions && 'resultHint' in sessions ? sessions.resultHint : undefined).toEqual(expect.any(String));
        });
    });

    it('pages Session metadata for an explicitly selected inactive Home without borrowing the active Sync scope', async () => {
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="archived needle"
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        await vi.waitFor(() => expect(inventoryRequests()).toHaveLength(1));
        expect(inventoryRequests()[0]).toMatchObject({ url: expect.stringContaining(homeUrl(HOME_B)), token: expect.stringContaining(createAccountTokenForTests('account-1')) });
        expect(inventoryRequests().every(request => new URL(request.url).origin === homeUrl(HOME_B))).toBe(true);
    });

    it('aborts inactive-Home Session metadata paging when that exact credential lifetime retires', async () => {
        const held = createDeferred<void>();
        fixture.inventoryHold = held.promise;
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="needle"
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );
        await vi.waitFor(() => expect(inventoryRequests()).toHaveLength(1));
        const firstSignal = fixture.inventorySignals[0]!;
        expect(firstSignal.aborted).toBe(false);

        await act(async () => {
            await mutateHomeBCredentials();
        });

        await vi.waitFor(() => expect(firstSignal.aborted).toBe(true));
        held.resolve();
        await flushHookEffects();
        expect(storage.getState().sessionListRowsByServerId[HOME_B]?.['session-b']).toBeUndefined();
    });

    it('dismisses Search before Alt+Enter chooses a catalog command target, preserving Enter execution', async () => {
        const events: string[] = [];
        const action = vi.fn(async () => { events.push('run'); });
        const chooseTarget = vi.fn(async () => { events.push('choose'); });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController
            commands={[{ id: 'action:session.readState.set', title: 'Target command', action, chooseTarget, emptyQuerySuggested: true }]}
            initialQuery="Target command" activeSessionId={null} presentation="modal" onRequestClose={() => { events.push('close'); }} />);
        const option = selectionListProps()?.rootStep.sections.flatMap(section => section.kind === 'static' ? section.options : [])
            .find(row => row.id === 'command:action:session.readState.set');
        expect(option).toBeDefined();
        await act(async () => { selectionListProps()?.onSelect(option!.id, option!); });
        await vi.waitFor(() => expect(events).toEqual(['close', 'run']));
        events.length = 0;
        action.mockClear();
        await act(async () => { selectionListProps()?.onAlternateSelect?.(option!.id, option!); });
        await vi.waitFor(() => expect(events).toEqual(['close', 'choose']));
        expect(action).not.toHaveBeenCalled();
    });

    it('keeps Search open when a previously rendered command has left the current catalog', async () => {
        const dismiss = vi.fn();
        const action = vi.fn(async () => {});
        const command = {
            id: 'retired-command',
            title: 'Retired command',
            action,
            // This test exercises pre-dismiss currentness, not the separately
            // covered empty-query suggestion projection.
            emptyQuerySuggested: true,
        };
        const { UniversalSearchController } = await import('./UniversalSearchController');
        const renderController = (commands: typeof command[]) => (
            <UniversalSearchController
                commands={commands}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={dismiss}
            />
        );
        const screen = await renderScreen(renderController([command]));
        const staleOption = selectionListProps()?.rootStep.sections
            .flatMap((section) => section.kind === 'static' ? section.options : [])
            .find((option) => option.id === 'command:retired-command');
        expect(staleOption).toBeDefined();

        await act(async () => { screen.tree.update(<InjectedAuthProvider credentials={{ token: createAccountTokenForTests('account-a') }}>{renderController([])}</InjectedAuthProvider>); });
        await act(async () => {
            selectionListProps()?.onSelect?.(staleOption!.id, staleOption!);
        });

        expect(dismiss).not.toHaveBeenCalled();
        expect(action).not.toHaveBeenCalled();
    });

    it('canonicalizes a local profile id to portable Home identity for credentials, filtering, query, and result activation', async () => {
        fixture.portableIdentity = true;
        fixture.homeSearch.mockResolvedValue({
            v: 1,
            ok: true,
            hits: [{
                sessionId: 'session-b',
                seqFrom: 5,
                seqTo: 5,
                createdAtFromMs: 1,
                createdAtToMs: 1,
                summary: 'Portable identity result',
                score: 1,
            }],
        });
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="needle"
                initialScope={{ accountId: 'account-1', serverId: localHomeB, sessionId: 'session-b', machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        const transcript = selectionListProps()?.rootStep?.sections.find((section) => section.id === 'transcript');
        expect(transcript?.kind).toBe('dynamic');
        if (!transcript || transcript.kind !== 'dynamic') throw new Error('Transcript section not ready');
        expect(localHomeB).not.toBe(HOME_B);
        const resolved = await transcript.resolve('needle', new AbortController().signal);
        const option = resolved.options[0];
        expect(fixture.homeSearch).toHaveBeenCalledWith(expect.objectContaining({
            serverId: HOME_B,
            accountId: 'account-1',
        }));
        await act(async () => {
            option?.onSelect?.();
            selectionListProps()?.onSelect?.(option!.id, option!);
            await vi.waitFor(() => expect(harness.routerNavigate).toHaveBeenCalledWith('/session/session-b?serverId=srv_fsp_controller_b&jumpSeq=5', expect.objectContaining({ dangerouslySingular: expect.any(Function) })));
        });
    });

    it('shows the deleted Session link message when a Home B message hit outlives its Session', async () => {
        fixture.homeSearch.mockResolvedValue({
            v: 1, ok: true, hits: [{
                sessionId: 'session-b', seqFrom: 7, seqTo: 7, createdAtFromMs: 1, createdAtToMs: 1,
                summary: 'SU PART TWO AZALEA', score: 1,
            }],
        });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        const dismiss = vi.fn();
        await renderScreen(<UniversalSearchController commands={[]}
            initialQuery="SU PART TWO AZALEA"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
            activeSessionId={null} presentation="modal" onRequestClose={dismiss} />);

        const transcript = selectionListProps()?.rootStep.sections.find(section => section.id === 'transcript');
        if (transcript?.kind !== 'dynamic') throw new Error('Transcript section not ready');
        const { options } = await transcript.resolve('SU PART TWO AZALEA', new AbortController().signal);
        const hit = options[0];
        expect(hit?.accessibilityLabel).toContain('SU PART TWO AZALEA');
        fixture.deletedSessionId = 'session-b';

        await act(async () => {
            hit!.onSelect?.();
            selectionListProps()?.onSelect(hit!.id, hit!);
        });

        await vi.waitFor(() => expect(harness.modalAlert).toHaveBeenCalledWith(
            t('errors.sessionDeleted'), t('errors.sessionDeletedDescription'),
        ));
        expect(dismiss).not.toHaveBeenCalled();
        expect(harness.routerNavigate).not.toHaveBeenCalled();
    });

    it.each([false, true])('keeps a contextual Home B seed through query, result identity, and canonical scoped activation (workspace: %s)', async (hosted) => {
        fixture.singleHome = hosted;
        // The open Session tab's own row is in the list, as it is for any Session a person has open. (A row landing
        // mid-test would remount this fixture's hosted Session destination, which holds the Search under test.)
        if (hosted) fixture.sessionListRows = [{ serverId: HOME_B, serverName: 'Home B',
            session: { id: 'session-b', updatedAt: 1, metadata: { name: 'Past release', path: '/repo/b', machineId: 'machine-b' } } }];
        if (hosted) {
            browserRuntime = await installBrowserRuntimeForTests({ url: `https://home-b.example.test/session/session-b?serverId=${HOME_B}&bottom=terminal` });
            browserRuntime.window.sessionStorage.setItem('happier.workspace.windowIdV1', 'main');
        }
        let navigation: import('@/components/appShell/workspace/WorkspaceNavigationContext').WorkspaceNavigationContextValue | undefined;
        const model = createTranscriptFindModel({
            readCorpus: () => ({ messages: [{ kind: 'user-text', id: 'matched-message', localId: null,
                seq: 7, createdAt: 1, text: 'Needle in Home B' }],
                history: { isLoaded: true, hasOlder: false, isLoadingOlder: false } }),
            loadPage: null,
            jumpToTarget: async target => ({ status: 'scrolled', target }),
            reveal: async () => {},
        });
        function Destination() {
            // A reused Session keeps the browser profile qualifier, whereas
            // Search addresses the same Home by its portable identity.
            const eligible = useBooleanSignal(true);
            return <ChatFindSeedHost sessionId="session-b" serverId={localHomeB} eligible={eligible}>{input =>
                <ApplySeed {...input} />}</ChatFindSeedHost>;
        }
        function ApplySeed(input: import('@/components/appShell/panes/fileFindSeedHost').ChatFindSeedHostInput) {
            React.useEffect(() => {
                if (input.findSeed) void model.applySeed(input.findSeed).then(input.consumeFindSeed);
            }, [input.findSeed, input.consumeFindSeed]);
            return null;
        }
        function Driver(props: React.PropsWithChildren) {
            const scopeId = useRegisterSessionPaneDriver('session-b', localHomeB);
            return <>{props.children}<ScopeProbe scopeId={scopeId} /></>;
        }
        function ScopeProbe(_props: Readonly<{ scopeId: string }>) { return null; }
        const wrap = hosted ? async (content: React.ReactNode) => {
            harness.pathname = '/session/session-b';
            harness.params = { serverId: localHomeB, bottom: 'terminal' };
            browserRuntime!.reconfigureUrl(`https://home-b.example.test/session/session-b?serverId=${localHomeB}&bottom=terminal`);
            const initial = createWorkspaceState({ id: 'retained-session', target: { kind: 'session',
                params: { id: 'session-b', serverId: localHomeB, bottom: 'terminal' } }, pinned: false, preview: false });
            const key = workspaceLayoutScopeKey({ serverId: HOME_B, accountId: 'account-1', windowId: 'main' });
            const { workspaceLayoutsState } = await import('@/sync/domains/state/filePaneUiState');
            workspaceLayoutsState.set(key, serializeWorkspaceLayout(initial));
            const catalog = resolveCompactAppDestinations({ builtins: { externalSessions: false, inbox: true, workflows: false, friends: false }, pages: [] });
            return <WorkspaceProvider enabled catalog={catalog}>{current => {
                navigation = current;
                const tab = current.state.tabs['retained-session'];
                if (!tab) throw new Error('Retained Session missing');
                return <DestinationInstanceHost tabId={tab.id} ref={tab.target} pathname="/session/session-b" focused visible
                    navigation={current.navigationForTab(tab.id)}><Driver>{content}</Driver></DestinationInstanceHost>;
            }}</WorkspaceProvider>;
        } : undefined;
        fixture.homeSearch.mockResolvedValue({
            v: 1,
            ok: true,
            hits: [{
                sessionId: 'session-b',
                seqFrom: 7,
                seqTo: 7,
                createdAtFromMs: 1,
                createdAtToMs: 1,
                summary: 'Needle in Home B',
                score: 1,
            }],
        });
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="needle"
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: 'session-b', machineId: null, rootPath: null }}
                activeSessionId="ambient-session-a"
                presentation="modal"
                onRequestClose={vi.fn()}
            />, <Destination />, wrap,
        );

        const rootStep = selectionListProps()?.rootStep;
        const transcript = rootStep?.sections.find((section) => section.id === 'transcript');
        expect(transcript?.kind).toBe('dynamic');
        if (!transcript || transcript.kind !== 'dynamic') throw new Error('Transcript section not ready');
        const resolved = await transcript.resolve('needle', new AbortController().signal);
        const option = resolved.options[0];
        expect(fixture.homeSearch).toHaveBeenCalledWith(expect.objectContaining({
            serverId: HOME_B,
            accountId: 'account-1',
            query: 'needle',
        }));
        expect(option?.id).toContain(HOME_B);
        // Search reads are scoped before activation starts the real connection's cleanup/hydration.
        expect(inventoryRequests().every(request => new URL(request.url).origin === homeUrl(HOME_B))).toBe(true);

        await act(async () => {
            option?.onSelect?.();
            selectionListProps()?.onSelect?.(option!.id, option!);
        });
        await vi.waitFor(() => {
            if (hosted) expect(navigation?.state.tabs['retained-session'].target.params.jumpSeq).toBe('7');
            else expect(harness.routerNavigate).toHaveBeenCalledWith('/session/session-b?serverId=srv_fsp_controller_b&jumpSeq=7', expect.objectContaining({ dangerouslySingular: expect.any(Function) }));
        });
        await flushHookEffects();
        await model.settled();
        expect(model.getSnapshot()).toMatchObject({ open: true, query: 'needle',
            status: { kind: 'results', current: 1, total: 1 } });
        if (hosted) {
            expect(Object.keys(navigation!.state.tabs)).toEqual(['retained-session']);
        }
        model.dispose();
    });

    it('uses Home B plugin providers from the selected scope while Home A is focused', async () => {
        fixture.scopedPluginProjections.set(`${HOME_A}:machine-a`, pluginSearchProjection({ pluginId: 'acme.home-a', title: 'Home A entities', generation: 11 }));
        fixture.scopedPluginProjections.set(
            `${HOME_B}:machine-b`,
            pluginSearchProjection({
                pluginId: 'acme.home-b',
                title: 'Home B entities',
                generation: 22,
            }),
        );
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="needle"
                initialScope={{
                    accountId: 'account-1',
                    serverId: HOME_B,
                    sessionId: null,
                    machineId: 'machine-b',
                    rootPath: null,
                }}
                activeSessionId="ambient-session-a"
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        await vi.waitFor(() => expect(network.requests).toContainEqual(expect.objectContaining({ targetId: 'machine-b', serverUrl: homeUrl(HOME_B) })));
        expect(fixture.observedAmbientProjection?.searchProvidersById)
            .toHaveProperty(['searchProvider:acme.home-a:entries']);
        expect(readCurrentAppShellPluginUiProjection()).toBe(fixture.observedAmbientProjection);
        const sectionIds = selectionListProps()?.rootStep.sections.map((section) => section.id) ?? [];
        expect(sectionIds).toContain('plugin-search:acme.home-b:entries');
        expect(sectionIds).not.toContain('plugin-search:acme.home-a:entries');
    });

    it('titles a transcript hit for a Session outside the cached list with its real title, reading only the Sessions hit', async () => {
        const { getVisibleSessionListSurfaces, subscribeSessionSurfaceVisibility } = await import('@/sync/domains/session/sessionSurfaceVisibility');
        const hits = ['newly-hydrated', 'also-hit'].map((sessionId, index) => ({
            sessionId, seqFrom: index + 1, seqTo: index + 1, createdAtFromMs: 1, createdAtToMs: 1,
            summary: `Matching transcript excerpt ${index}`, score: 1,
        }));
        fixture.homeSearch.mockResolvedValue({ v: 1, ok: true, hits });
        const demanded = new Set<string>();
        const unsubscribe = subscribeSessionSurfaceVisibility(() => {
            for (const address of getVisibleSessionListSurfaces()) demanded.add(address.sessionId);
        });
        try {
            const { UniversalSearchController } = await import('./UniversalSearchController');
            await renderScreen(
                <UniversalSearchController
                    commands={[]}
                    initialQuery="needle"
                    initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                    activeSessionId={null}
                    presentation="modal"
                    onRequestClose={vi.fn()}
                />,
            );
            const transcript = selectionListProps()?.rootStep.sections.find((section) => section.id === 'transcript');
            if (!transcript || transcript.kind !== 'dynamic') throw new Error('Transcript section missing');
            const result = await transcript.resolve('needle', new AbortController().signal);

            expect(result.options.map(option => option.label)).toEqual(['Scoped Session', 'Scoped Session']);
            expect(result.options[0]?.subtitle).toBe('Matching transcript excerpt 0');
            // The Home lists no Session here: exactly the Sessions that were hit are demanded, and each is read once
            // across Search's own resolve and this one.
            expect([...demanded].sort()).toEqual(['also-hit', 'newly-hydrated']);
            expect([...fixture.sessionReads].sort()).toEqual(['also-hit', 'newly-hydrated']);
        } finally { unsubscribe(); }
    });

    it('searches the Settings catalog once per changed query, never for unrelated result renders', async () => {
        // Pass-through observation of the real catalog's two Fuse pools; no domain logic is mocked.
        // The catalog consults them only to recover a typo when no literal match exists, so the queries are near-miss titles.
        const searches = vi.spyOn(Fuse.prototype, 'search');
        const { UniversalSearchController } = await import('./UniversalSearchController');
        try {
            await renderScreen(<UniversalSearchController commands={[]}
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                presentation="modal" onRequestClose={vi.fn()} />);
            await act(async () => { await flushHookEffects({ cycles: 4, turns: 2 }); });
            const count = (query: string) => searches.mock.calls.filter(([value]) => value === query).length;
            searches.mockClear();
            await act(async () => {
                selectionListProps()?.onChangeInputValue?.('appearence');
                await flushHookEffects({ cycles: 4, turns: 2 });
            });
            expect(count('appearence')).toBe(2);
            for (let batch = 0; batch < 3; batch += 1) {
                await act(async () => {
                    storage.setState({ machineListStatusByServerId: {
                        ...storage.getState().machineListStatusByServerId,
                        [HOME_A]: batch % 2 === 0 ? 'loading' : 'idle',
                    } });
                    await flushHookEffects({ cycles: 2, turns: 2 });
                });
            }
            expect(count('appearence')).toBe(2);
            await act(async () => {
                selectionListProps()?.onChangeInputValue?.('securty');
                await flushHookEffects({ cycles: 4, turns: 2 });
            });
            expect(count('securty')).toBe(2);
            expect(mountedSearch?.getTextContent()).toContain('Sign-in & security');
        } finally { searches.mockRestore(); }
    });

    it('lists settings results as one group, pages first, each row with the path the settings rail shows', async () => {
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="theme"
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        const sections = selectionListProps()?.rootStep.sections ?? [];
        const settingsSections = sections.filter((section) => section.id === 'settings');
        expect(settingsSections).toHaveLength(1);
        const settings = settingsSections[0];
        if (!settings || settings.kind !== 'dynamic') throw new Error('Settings section missing');
        const resolved = await settings.resolve('theme', new AbortController().signal);
        const pageIndex = resolved.options.findIndex(option => option.label === 'Appearance');
        const fieldIndex = resolved.options.findIndex(option => option.label === 'Theme');
        expect(pageIndex).toBeGreaterThanOrEqual(0);
        expect(fieldIndex).toBeGreaterThan(pageIndex);
        expect(resolved.options[fieldIndex]?.subtitle).toBe('Appearance');
        // The shipped catalog has a nested Account → Security page; retain
        // the nested-page path contract formerly exercised with a fake Terminal page.
        await act(async () => { selectionListProps()?.onChangeInputValue?.('security'); });
        const nested = selectionListProps()?.rootStep.sections.find(section => section.id === 'settings');
        if (!nested || nested.kind !== 'dynamic') throw new Error('Nested Settings search missing');
        const nestedResults = await nested.resolve('security', new AbortController().signal);
        expect(nestedResults.options.find(option => option.label === 'Sign-in & security')?.subtitle)
            .toBe('Profile & account › Account');
    });

    it('offers the all-machines choice even when there is only one Home', async () => {
        fixture.singleHome = true;
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        expect(selectionListProps()).not.toBeNull();
        expect(selectionListProps()?.filters ?? []).toHaveLength(1);
        expect(selectionListProps()?.filters?.[0].options).toHaveLength(2);
    });

    it('names the scope chip by the Home display name when there are several Homes', async () => {
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        const scopeFilter = selectionListProps()?.filters?.find((filter) => filter.id === 'scope');
        if (!scopeFilter) throw new Error('Scope filter missing from Search');
        expect(scopeFilter.valueLabel).toBe('Home B');
    });

    it('joins Session targets only for an opened scope picker, keeping current exact choices after closed arrivals', async () => {
        const restorePopoverGlobals = withPopoverWebGlobals();
        fixture.workspaceRefs = Array.from({ length: 20 }, (_, index) => ({
            id: `scope-workspace-${index}`, serverId: HOME_A, machineId: 'machine-a',
            rootPath: `/repo/${index}`, label: `Project ${index}`, createdAtMs: index + 1,
        }));
        const scopeModule = await import('./universalSearchScope');
        const originalBuild = scopeModule.buildUniversalSearchScopeChoices;
        let targetReads = 0;
        // Pass-through instrumentation counts actual joins; all admission and scope logic stays real.
        const build = vi.spyOn(scopeModule, 'buildUniversalSearchScopeChoices').mockImplementation(input => originalBuild({
            ...input, readMachineTarget: target => { targetReads += 1; return input.readMachineTarget(target); },
        }));
        try {
            const { UniversalSearchController } = await import('./UniversalSearchController');
            await renderScreen(<UniversalSearchController commands={[]} initialQuery="initial"
                initialScope={{ accountId: 'account-a', serverId: HOME_A, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
            const sessions = Object.fromEntries(Array.from({ length: 1_000 }, (_, index) => {
                const session = createSessionFixture({ id: `scope-session-${index}`, serverId: HOME_A,
                    updatedAt: index + 1, metadata: MetadataSchema.parse({ name: `Session ${index}`, machineId: 'machine-a', path: `/repo/${index % 20}` }) });
                return [session.id, session];
            }));
            let inventoryEnumerations = 0;
            let sortFieldReads = 0;
            const observedSessions = new Proxy(sessions, {
                ownKeys: target => { inventoryEnumerations += 1; return Reflect.ownKeys(target); },
            });
            for (const session of Object.values(sessions)) {
                const updatedAt = session.updatedAt;
                Object.defineProperty(session, 'updatedAt', { enumerable: true, configurable: true,
                    get: () => { sortFieldReads += 1; return updatedAt; } });
            }
            targetReads = 0;
            await act(async () => { storage.setState({ sessions: observedSessions }); });
            expect(inventoryEnumerations).toBeGreaterThan(0);
            expect(sortFieldReads).toBeGreaterThan(0);
            inventoryEnumerations = 0;
            sortFieldReads = 0;
            for (const query of ['typed', 'typed query', 'typed query again']) {
                await act(async () => { selectionListProps()?.onChangeInputValue?.(query); });
            }
            expect(inventoryEnumerations, 'typing must not enumerate the hydrated Session inventory').toBe(0);
            expect(sortFieldReads, 'typing must not re-sort the hydrated Session inventory').toBe(0);
            for (let batch = 0; batch < 3; batch += 1) {
                await act(async () => {
                    const current = storage.getState().sessions['scope-session-999']!;
                    storage.setState({ sessions: { ...storage.getState().sessions,
                        [current.id]: { ...current, seq: current.seq + 1, metadata: { ...current.metadata!, name: `Arriving result ${batch}` } },
                    } });
                    selectionListProps()?.onChangeInputValue?.(`result batch ${batch}`);
                });
            }
            expect(targetReads).toBe(0);
            await act(async () => { selectionListProps()?.filters?.find(filter => filter.id === 'scope')?.onOpenChange?.(true); });
            expect(targetReads).toBeGreaterThan(0);
            const filter = selectionListProps()?.filters?.find(item => item.id === 'scope');
            expect(filter?.options?.slice(-20).map(option => option.label)).toEqual(fixture.workspaceRefs.map(workspace => workspace.label));
            const project = filter?.options?.find(option => option.label === 'Project 19');
            expect(project).toBeDefined();
            await act(async () => { filter?.onChange?.(project!.id); });
            expect(selectionListProps()?.filters?.find(item => item.id === 'scope')).toMatchObject({
                valueLabel: 'Project 19', selectedId: project!.id,
            });
            expect(project!.id).toContain('scope-session-999');
            targetReads = 0;
            const addedWorkspace = { id: 'scope-added', serverId: HOME_A, machineId: 'machine-a',
                rootPath: '/repo/new', label: 'Added while open', createdAtMs: 21 };
            await act(async () => { applyProjectAccountRowsFixture(storage, { workspaceRefs: [...fixture.workspaceRefs, addedWorkspace] }); });
            expect(targetReads).toBeGreaterThan(0);
            expect(selectionListProps()?.filters?.find(item => item.id === 'scope')?.options?.at(-1)?.label).toBe('Added while open');
            await act(async () => { selectionListProps()?.filters?.find(item => item.id === 'scope')?.onOpenChange?.(false); });
            expect(selectionListProps()?.filters?.find(item => item.id === 'scope')?.valueLabel).toBe('Project 19');
            await act(async () => {
                const next = storage.getState().sessions['scope-session-979']!;
                storage.setState({ sessions: { ...storage.getState().sessions, [next.id]: { ...next, updatedAt: 2_000 } } });
            });
            // Preserve the existing full-key fallback when the selected Session is no
            // longer the first matching Session, rather than silently relabeling it.
            expect(selectionListProps()?.filters?.find(item => item.id === 'scope')?.valueLabel).toBe('Home A');
            await act(async () => { selectionListProps()?.filters?.find(item => item.id === 'scope')?.onOpenChange?.(true); });
            expect(selectionListProps()?.filters?.find(item => item.id === 'scope')?.options
                ?.find(option => option.label === 'Project 19')?.id).toContain('scope-session-979');
        } finally {
            standardCleanup(); mountedSearch = undefined;
            build.mockRestore();
            restorePopoverGlobals();
        }
    });

    it('keeps its row activation handlers referentially stable when unrelated Account state changes', async () => {
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="initial"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
            activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        const before = selectionListProps()!;
        // Every row receives `onSelect`; a new identity here re-renders each visible row on any controller render.
        await act(async () => { applyProjectAccountRowsFixture(storage, { workspaceRefs: [{
            id: 'unrelated-added', serverId: HOME_B, machineId: 'machine-b', rootPath: '/repo/unrelated', label: 'Unrelated', createdAtMs: 1 }] }); });
        await act(async () => { storage.setState({ machineListStatusByServerId: { [HOME_A]: 'idle', [HOME_B]: 'loading' } }); });
        const after = selectionListProps()!;
        expect(after.onSelect).toBe(before.onSelect);
        expect(after.onCommandSelect).toBe(before.onCommandSelect);
        expect(after.onChangeInputValue).toBe(before.onChangeInputValue);
        expect(after.onRequestClose).toBe(before.onRequestClose);
    });

    it('does not re-render the open palette when a Session streams without changing what Search shows of it', async () => {
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="initial"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
            activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        const session = createSessionFixture({ id: 'streaming', serverId: HOME_B, updatedAt: 5,
            metadata: MetadataSchema.parse({ name: 'Streaming', machineId: 'machine-b', path: '/repo/stream' }) });
        await act(async () => { storage.setState({ sessions: { streaming: session } }); });
        const before = selectionListProps();
        for (let seq = 1; seq <= 3; seq += 1) {
            await act(async () => { storage.setState({ sessions: { streaming: { ...session, seq: session.seq + seq, thinking: seq % 2 === 1 } } }); });
        }
        // `findByType(...).props` is the element the controller last rendered: the same object means no controller render.
        expect(selectionListProps()).toBe(before);
    });

    // Find lab G1s: "Text in files" is a removable scope token (× returns to everything), not a
    // two-option dropdown; without it Search shows no source chip at all (G1).
    it('offers the folder you last worked in first when no folder is in scope, counting its sessions as use', async () => {
        fixture.homeBProjectRows = [
            { id: 'ws-other', serverId: HOME_B, machineId: 'machine-b', rootPath: '/tmp/other-lane', label: 'other-lane', createdAtMs: 1, lastOpenedAtMs: 2_000 },
            { id: 'ws-harbour', serverId: HOME_B, machineId: 'machine-b', rootPath: '/home/u/harbour-tides', label: 'harbour-tides', createdAtMs: 1, lastOpenedAtMs: 1_000 },
        ];
        fixture.sessionListRows = [{ serverId: HOME_B, serverName: 'Home B', session: { id: 'session-harbour', updatedAt: 5_000,
            metadata: { name: 'Explain the harbour card', path: '/home/u/harbour-tides', machineId: 'machine-b' } } }];
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="tide"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
            activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        await vi.waitFor(async () => {
            const section = selectionListProps()?.rootStep.sections.find((item) => item.id === 'fileContent');
            if (!section || section.kind !== 'dynamic') throw new Error('Text in files folders missing');
            const resolved = await section.resolve('tide', new AbortController().signal);
            expect(resolved.options.map((option) => option.id)).toEqual(['fileContent:folder:ws-harbour', 'fileContent:folder:ws-other']);
        });
    });

    // Same-named projects on same-named Machines read apart, with the suffix the session list header uses.
    it('tells same-named projects apart by the Machine name that the session list header uses', async () => {
        fixture.singleHome = true;
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b' } };
        fixture.workspaceRefs = [
            { id: 'ws-one', serverId: HOME_B, machineId: 'machine-aaaa1111', rootPath: '/srv/happier', label: 'happier', createdAtMs: 1 },
            { id: 'ws-two', serverId: HOME_B, machineId: 'machine-bbbb2222', rootPath: '/srv/happier', label: 'happier', createdAtMs: 1 },
        ];
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]}
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
            activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        const named = (id: string) => createMachineFixture({ id, active: true, activeAt: Date.now(),
            metadata: { ...createMachineFixture().metadata!, displayName: 'Build box', host: 'build-box' } });
        await act(async () => { storage.setState({
            machines: { 'machine-aaaa1111': named('machine-aaaa1111'), 'machine-bbbb2222': named('machine-bbbb2222') },
            machineListByServerId: { [HOME_B]: [named('machine-aaaa1111'), named('machine-bbbb2222')] },
        }); });
        await vi.waitFor(() => {
            const section = selectionListProps()?.rootStep.sections.find((item) => item.id === 'projects');
            if (!section || section.kind !== 'static') throw new Error('Projects section missing');
            const subtitles = section.options.map((option) => String(option.subtitle ?? ''));
            expect(subtitles).toHaveLength(2);
            expect(subtitles.every((subtitle) => subtitle.includes('Build box · '))).toBe(true);
            expect(new Set(subtitles).size).toBe(2);
        });
        // A Machine still hydrating is left out of the line; the placeholder never reads as its name.
        const hydrating = createMachineFixture({ id: 'machine-aaaa1111', metadata: null, availability: undefined });
        await act(async () => { storage.setState({
            machines: { 'machine-aaaa1111': hydrating, 'machine-bbbb2222': named('machine-bbbb2222') },
            machineListByServerId: { [HOME_B]: [hydrating, named('machine-bbbb2222')] },
        }); });
        await vi.waitFor(() => {
            const section = selectionListProps()?.rootStep.sections.find((item) => item.id === 'projects');
            if (!section || section.kind !== 'static') throw new Error('Projects section missing');
            expect(section.options.map((option) => String(option.subtitle ?? '')).some((subtitle) => subtitle.includes(t('common.loading')))).toBe(false);
        });
    });

    // Find lab ST "No folder in scope": opened from the app home or Settings, the Text in files scope
    // offers the recent folders instead of a false Machine-connection error; choosing one searches it.
    it.each(['machine', 'managed'] as const)('offers recent %s folders in Text in files and searches the chosen filesystem', async (kind) => {
        fixture.singleHome = true;
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b' } };
        const project = { id: 'ws-tide', serverId: HOME_B, rootPath: '/home/leeroy/tidepool', label: 'tidepool', createdAtMs: 1 };
        const controller = { machineId: 'machine-b', installationId: 'installation-b' };
        fixture.workspaceRefs = [kind === 'managed' ? { ...project, v: 2, kind, managedId: 'guest-b', controller }
            : { ...project, machineId: 'machine-b' }];
        fixture.daemonRpc.mockImplementation(async ({ method }) => method === RPC_METHODS.DAEMON_WORKSPACE_FILES_LIST
            ? { ok: true, paths: [], truncated: false } : { ok: true, files: [], hasMore: false, coverage: 'complete' });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="highWater" initialSource="fileContent"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
            activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        const textSection = () => {
            const section = selectionListProps()?.rootStep.sections.find(item => item.id === 'fileContent');
            if (!section) throw new Error('Missing Text in files section');
            return section;
        };
        // The folders are local rows, offered before anything is typed too; the typed query never filters them.
        const folders = textSection();
        if (folders.kind !== 'static') throw new Error('Recent folders should be local rows');
        expect(selectionListProps()?.rootStep.disableInputFilter).toBe(true);
        expect(folders.options.map(option => option.id)).toEqual(['fileContent:folder:ws-tide']);
        expect(folders.options[0]!.label).toBe(t('universalSearch.content.searchInFolder', { name: 'tidepool' }));
        const searches = () => fixture.daemonRpc.mock.calls.filter(([call]) => call.method === RPC_METHODS.DAEMON_WORKSPACE_FILES_SEARCH);
        expect(searches()).toHaveLength(0);

        await act(async () => { folders.options[0]!.onSelect?.(); });

        expect(selectionListProps()?.inputValue).toBe('highWater');
        expect(selectionListProps()?.filters?.find(filter => filter.id === 'source')?.valueLabel).toContain('tidepool');
        const scopedSection = textSection();
        if (scopedSection.kind !== 'dynamic') throw new Error('The chosen folder should be searched');
        const scoped = await scopedSection.resolve('highWater', new AbortController().signal);
        expect(searches().map(([call]) => call.payload)).toEqual([
            expect.objectContaining({ query: 'highWater', rootPath: project.rootPath, ...(kind === 'managed'
                ? { workspace: { v: 2, serverId: HOME_B, kind, workspaceId: project.id, managedId: 'guest-b', controller, rootPath: project.rootPath } } : {}) }),
        ]);
        expect(scoped.emptyHint).toBe(t('universalSearch.content.noTextMatches', { scope: 'tidepool', query: 'highWater' }));
    });

    // Replace (Alt+Shift+H) opens the same scope; with no folder its review waits for one instead of a false error.
    it('says how to get a folder when Text in files or Replace has no folder in scope and none is recent', async () => {
        fixture.singleHome = true;
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b' } };
        fixture.workspaceRefs = [];
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="highWater" initialSource="fileContent" initialReplace
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
            activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        const rootStep = selectionListProps()?.rootStep;
        expect(rootStep?.sections.some(item => item.id === 'fileContent' || item.id.startsWith('replace:'))).toBe(false);
        expect(rootStep?.emptyStateLabel).toBe(t('universalSearch.content.noFolder'));
        expect(fixture.daemonRpc.mock.calls.some(([call]) => call.method === RPC_METHODS.DAEMON_WORKSPACE_FILES_SEARCH)).toBe(false);
    });

    it('shows Text in files as a removable token only while that scope is on', async () => {
        const { UniversalSearchController } = await import('./UniversalSearchController');
        const workspaceScope = { accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-b', rootPath: '/home/leeroy/code/happier' };

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="routeKey"
                initialSource="fileContent"
                initialScope={workspaceScope}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        const token = selectionListProps()?.filters?.find((filter) => filter.id === 'source');
        if (!token) throw new Error('Text in files token missing');
        expect(token.options).toBeUndefined();
        // The token says where the scope searches (lab G1s: "Text in happier · MacBook Pro"), not just what.
        expect(token.valueLabel).toContain('happier');
        expect(token.valueLabel).toContain('machine-b');
        // The phone's chip row names the folder alone (lab G1sp "Text in happier").
        expect(token.rowValueLabel).toContain('happier');
        expect(token.rowValueLabel).not.toContain('machine-b');
        expect(token.onClear).toBeTypeOf('function');
        await act(async () => { token.onClear?.(); });

        expect(selectionListProps()?.filters?.some((filter) => filter.id === 'source')).toBe(false);
        expect(selectionListProps()?.inputValue).toBe('routeKey');
    });

    it('previews deletion only after the user arms Replace, allowing an empty replacement', async () => {
        fixture.singleHome = true;
        fixture.workspaceRefs = [{ id: 'ws-replace', serverId: HOME_B, machineId: 'machine-b', rootPath: '/repo', label: 'Replace project', createdAtMs: 1 }];
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b', active: true } };
        fixture.daemonRpc.mockImplementation(async call => call.method === RPC_METHODS.DAEMON_WORKSPACE_FILES_REPLACE_PREVIEW
            ? { ok: true, files: [], skipped: { notText: 0 }, hasMore: false, coverage: 'complete' }
            : { ok: true, files: [], hasMore: false, coverage: 'complete' });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        const screen = await renderScreen(<UniversalSearchController commands={[]} initialQuery="routeKey" initialSource="fileContent"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-b', rootPath: '/repo' }}
            presentation="modal" onRequestClose={vi.fn()} />);
        const previews = () => fixture.daemonRpc.mock.calls.filter(([call]) => call.method === RPC_METHODS.DAEMON_WORKSPACE_FILES_REPLACE_PREVIEW);
        expect(previews()).toHaveLength(0);
        await screen.pressByTestIdAsync('universal-search:replace-toggle');
        await vi.waitFor(() => expect(previews().map(([call]) => call.payload), screen.getTextContent()).toEqual([
            expect.objectContaining({ query: 'routeKey', replacement: '' }),
        ]));
        await screen.pressByTestIdAsync('universal-search:replace-hide');
        await act(async () => { selectionListProps()?.onChangeInputValue?.('other'); });
        expect(previews()).toHaveLength(1);
    });

    it('keeps an unchanged replace preview through a presence refresh without reissuing its read', async () => {
        fixture.singleHome = true;
        fixture.workspaceRefs = [{ id: 'ws-replace', serverId: HOME_B, machineId: 'machine-b', rootPath: '/repo', label: 'Replace project', createdAtMs: 1 }];
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b', active: true } };
        fixture.daemonRpc.mockResolvedValue({ ok: true, files: [], skipped: { notText: 0 }, hasMore: false, coverage: 'complete' });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="routeKey" initialSource="fileContent" initialReplace
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-b', rootPath: '/repo' }}
            presentation="modal" onRequestClose={vi.fn()} />);
        const previews = () => fixture.daemonRpc.mock.calls.filter(([call]) => call.method === RPC_METHODS.DAEMON_WORKSPACE_FILES_REPLACE_PREVIEW);
        await vi.waitFor(() => expect(previews()).toHaveLength(1));
        const firstPreview = previews()[0];
        const { recordMachineRequestFailed, recordMachineRequestSucceeded, isMachineReachable } = await import('@/sync/domains/machines/reachability/machineReachability');
        const target = { serverId: HOME_B, accountId: 'account-1', machineId: 'machine-b' };
        await act(async () => { recordMachineRequestFailed(target); });
        expect(isMachineReachable(target, storage.getState().machines['machine-b']!)).toBe(false);
        await act(async () => { recordMachineRequestSucceeded(target); });
        expect(isMachineReachable(target, storage.getState().machines['machine-b']!)).toBe(true);
        await flushHookEffects({ cycles: 4, turns: 2 });
        expect(previews()).toEqual([firstPreview]);
    });

    it.each(['before', 'after'] as const)('excludes an actual dirty editor %s its Replace preview, including retained destination instances', async when => {
        fixture.singleHome = true;
        fixture.workspaceRefs = [{ id: 'ws-replace', serverId: HOME_B, machineId: 'machine-b', rootPath: '/repo', label: 'Replace project', createdAtMs: 1 }];
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b', active: true } };
        fixture.daemonRpc.mockResolvedValue({ ok: true, files: ['src/dirty.ts', 'src/clean.ts'].map(path => ({ path,
            hash: 'a'.repeat(64), matchCount: 1, matches: [{ line: 1, column16: 1, length16: 8,
                text: 'routeKey()', replacedText: 'nextKey()', before: [], after: [] }] })),
            skipped: { notText: 0 }, hasMore: false, coverage: 'complete' });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        let editor: WorkspaceFileEditorState | undefined;
        let unsaved = false;
        const screen = await renderScreen(<UniversalSearchController commands={[]} initialQuery="routeKey" initialSource="fileContent"
            initialReplace={when === 'after'}
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-b', rootPath: '/repo' }}
            presentation="modal" onRequestClose={vi.fn()} />,
        <DirtyReplaceEditor observe={(current, dirty) => { editor = current; unsaved = dirty; }} />);
        if (when === 'after') await vi.waitFor(() => expect(screen.findByTestId('replace-apply')?.props.disabled).toBe(false));
        await act(async () => { editor!.startEditingFile(); editor!.onEditorChange('routeKey()\nunsaved draft'); });
        await vi.waitFor(() => expect(unsaved).toBe(true));
        if (when === 'before') await screen.pressByTestIdAsync('universal-search:replace-toggle');
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(t('universalSearch.replace.unsavedSection')));
        const sections = selectionListProps()?.rootStep.sections ?? [];
        expect(sections.find(section => section.id === 'replace:unsaved')).toMatchObject({ options: [
            expect.objectContaining({ id: 'replace:unsaved:src/dirty.ts', label: 'src/dirty.ts' }),
        ] });
        expect(sections.find(section => section.id === 'replace:review')).toMatchObject({ options: expect.arrayContaining([
            expect.objectContaining({ label: 'src/clean.ts' }),
        ]) });
    });

    it('keeps the reviewed matcher while an invalid regex loads, then shows its error', async () => {
        fixture.singleHome = true;
        fixture.workspaceRefs = [{ id: 'ws-replace', serverId: HOME_B, machineId: 'machine-b', rootPath: '/repo', label: 'Replace project', createdAtMs: 1 }];
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b', active: true } };
        const invalid = createDeferred<unknown>();
        fixture.daemonRpc.mockImplementation(async call => {
            if (call.method !== RPC_METHODS.DAEMON_WORKSPACE_FILES_REPLACE_PREVIEW)
                return { ok: true, files: [], hasMore: false, coverage: 'complete' };
            const payload = call.payload as { query: string };
            if (payload.query === '(') return invalid.promise;
            return { ok: true, files: [{ path: 'src/a.ts', hash: 'a'.repeat(64), matchCount: 1,
                matches: [{ line: 1, column16: 1, length16: 8, text: 'routeKey()', replacedText: 'nextKey()', before: [], after: [] }] }],
                skipped: { notText: 0 }, hasMore: false, coverage: 'complete' };
        });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        const screen = await renderScreen(<UniversalSearchController commands={[]} initialQuery="routeKey" initialSource="fileContent" initialReplace
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-b', rootPath: '/repo' }}
            presentation="modal" onRequestClose={vi.fn()} />);
        await act(async () => { screen.changeTextByTestId('universal-search:replace-input', 'nextKey'); });
        await screen.pressByTestIdAsync('universal-search:regex');
        await vi.waitFor(() => expect(screen.findByTestId('replace-apply')?.props.disabled, screen.getTextContent()).toBe(false));
        try {
            await act(async () => { selectionListProps()?.onChangeInputValue?.('('); });
            expect(screen.findByTestId('replace-apply')?.props.disabled).toBe(true);
            expect(screen.getTextContent()).toContain('nextKey');
            await act(async () => { invalid.resolve({ ok: false, code: 'invalid_pattern' }); await flushHookEffects(); });
            expect(screen.getTextContent()).toContain(t('universalSearch.replace.invalidPattern'));
        } finally { invalid.resolve({ ok: false, code: 'invalid_pattern' }); }
    });

    it('switches a project find between Files and Text without leaving the project or the query', async () => {
        fixture.singleHome = true;
        fixture.workspaceRefs = [{ id: 'ws-files', serverId: HOME_B, machineId: 'machine-b', rootPath: '/repo/happier', label: 'happier', createdAtMs: 1 }];
        const { UniversalSearchController } = await import('./UniversalSearchController');
        const screen = await renderScreen(<UniversalSearchController commands={[]} initialSource="files"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-b', rootPath: '/repo/happier' }}
            presentation="modal" onRequestClose={vi.fn()} />);
        await act(async () => { selectionListProps()?.onChangeInputValue?.('hello'); });
        const sections = () => selectionListProps()?.rootStep.sections.map(section => section.id);
        const sourceLabel = () => selectionListProps()?.filters?.find(filter => filter.id === 'source')?.valueLabel;
        expect(sections()).toEqual(['files']);

        await screen.pressByTestIdAsync('universal-search:find-mode:fileContent');
        expect(sections()).toEqual(['fileContent']);
        expect(sourceLabel()).toContain('happier');
        expect(selectionListProps()?.inputValue).toBe('hello');

        await screen.pressByTestIdAsync('universal-search:find-mode:files');
        expect(sections()).toEqual(['files']);
        expect(sourceLabel()).toContain('happier');
        expect(selectionListProps()?.inputValue).toBe('hello');
    });

    it('opens the Files scope and reserves @ for Symbols, with Backspace returning through Files to everything', async () => {
        fixture.singleHome = true;
        fixture.workspaceRefs = [{ id: 'ws-files', serverId: HOME_B, machineId: 'machine-b', rootPath: '/repo/happier', label: 'happier', createdAtMs: 1 }];
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialSource="files"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-b', rootPath: '/repo/happier' }}
            presentation="modal" onRequestClose={vi.fn()} />);
        expect(selectionListProps()?.filters?.find(filter => filter.id === 'source')?.valueLabel).toContain('happier');
        await act(async () => { selectionListProps()?.onChangeInputValue?.('hello'); });
        expect(selectionListProps()?.rootStep.sections.map(section => section.id)).toEqual(['files']);
        await act(async () => { selectionListProps()?.onChangeInputValue?.('@hello'); });
        expect(selectionListProps()?.inputValue).toBe('hello');
        expect(selectionListProps()?.rootStep.sections.map(section => section.id)).toEqual(['symbols']);
        await act(async () => { selectionListProps()?.onChangeInputValue?.(''); });
        await act(async () => { selectionListProps()?.inputBehavior?.onBackspaceAtEnd?.(''); });
        expect(selectionListProps()?.filters?.find(filter => filter.id === 'source')?.valueLabel).toContain('happier');
        await act(async () => { selectionListProps()?.inputBehavior?.onBackspaceAtEnd?.(''); });
        expect(selectionListProps()?.filters?.some(filter => filter.id === 'source')).toBe(false);
    });

    it.each(['current', 'project-symbol', 'workspace', 'account', 'retired', 'retired-after-query'] as const)('consumes a supplied unsaved symbol holder only for its current scope and Account (%s)', async (state) => {
        fixture.singleHome = true;
        const scope = { accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-offline', rootPath: '/symbol-holder' };
        fixture.workspaceRefs = [{ id: 'ws-symbol-holder', ...scope, label: 'Symbols project', createdAtMs: 1 }];
        let text = 'class SavedSymbol {}';
        let reads = 0;
        let accountCurrent = state !== 'retired';
        const accountId = state === 'account' ? 'old-account' : scope.accountId;
        const symbols = {
            target: { kind: 'workspaceFile' as const, scope: { ...scope, rootPath: state === 'workspace' ? '/another-project' : scope.rootPath },
                path: 'src/a.ts', accountId, serverId: scope.serverId, workspaceRefId: 'ws-symbol-holder', sessionId: null },
            resolverKey: 'active-symbol-holder', language: 'typescript', isDark: false, unavailableHint: t('common.unavailable'),
            accountLifetime: { scope: { serverId: scope.serverId, accountId }, isCurrent: () => accountCurrent, onRetire: () => ({ dispose() {} }) },
            isCurrent: () => true,
            getText: () => { reads += 1; return text; },
            flushPendingChange: () => { text = '// unsaved\nclass LiveSymbol {}'; },
            ...(state === 'project-symbol' ? { getWorkspaceSymbols: async () => ({ status: 'ok' as const, kind: 'workspaceSymbol' as const,
                hasMore: false, symbols: [{ serverId: 'ts', path: 'src/other.ts', name: 'LiveSymbol', kind: 5,
                    range: { start: { line: 11, character: 6 }, end: { line: 11, character: 16 } } }] }) } : {}),
        };
        const { UniversalSearchModal } = await import('./UniversalSearchModal');
        const openWorkspaceFile = vi.fn(async () => true);
        const screen = await renderScreen(<UniversalSearchModal commands={[]} symbols={symbols} initialSource="files" initialQuery="@LiveSymbol"
            initialScope={scope} openWorkspaceFile={openWorkspaceFile} onClose={vi.fn()} />);
        const section = selectionListProps()?.rootStep.sections.find(item => item.id === 'symbols');
        if (!section || section.kind !== 'dynamic') throw new Error('Missing Symbols section');
        if (state === 'current' || state === 'project-symbol' || state === 'retired-after-query') {
            // Let the mounted list finish its query before resolving the section
            // directly: the real symbol owner supersedes overlapping requests.
            await vi.waitFor(() => expect(screen.getTextContent()).toContain('LiveSymbol'));
        }
        let page!: Awaited<ReturnType<typeof section.resolve>>;
        await act(async () => { page = await section.resolve('LiveSymbol', new AbortController().signal); });
        if (state !== 'current' && state !== 'project-symbol' && state !== 'retired-after-query') {
            expect(page.options).toEqual([]);
            expect(reads).toBe(0);
            return;
        }
        expect(page.options.map(option => option.label)).toEqual(['LiveSymbol']);
        if (state !== 'project-symbol') expect(selectionListProps()?.filters?.find(filter => filter.id === 'source')?.valueLabel).toContain('a.ts');
        const option = page.options[0]!;
        if (state === 'retired-after-query') accountCurrent = false;
        await act(async () => {
            option.onSelect?.();
            selectionListProps()?.onCommandSelect?.(option.id, option);
        });
        if (state === 'retired-after-query') {
            await vi.waitFor(() => expect(harness.modalAlert).toHaveBeenCalled());
            expect(openWorkspaceFile).not.toHaveBeenCalled();
            return;
        }
        await vi.waitFor(() => expect(openWorkspaceFile).toHaveBeenCalledWith({ kind: 'project', workspaceRefId: 'ws-symbol-holder',
            serverId: scope.serverId, machineId: scope.machineId, rootPath: scope.rootPath, path: state === 'project-symbol' ? 'src/other.ts' : 'src/a.ts' },
            { intent: 'beside', anchor: { kind: 'fileLine', startLine: state === 'project-symbol' ? 12 : 2 } }));
    });

    it.each(['preview', 'beside'] as const)('keeps offline Recent and Changed searchable and opens a remembered file with %s intent without requesting files', async (intent) => {
        fixture.singleHome = true;
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-offline', active: false, activeAt: 0 } };
        const scope = { accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-offline', rootPath: '/offline-quick-open' };
        fixture.workspaceRefs = [{ id: 'ws-offline-quick-open', ...scope, label: 'Offline project', createdAtMs: 1 }];
        const { buildWorkspaceCacheKey } = await import('@/sync/domains/workspaces/workspaceScope');
        const { UniversalSearchController } = await import('./UniversalSearchController');
        const openWorkspaceFile = vi.fn(async () => true);
        await renderScreen(<UniversalSearchController commands={[]} initialSource="files" initialScope={scope}
            openWorkspaceFile={openWorkspaceFile} activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        await act(async () => {
            (replacePersistentUiStateForTest(recentWorkspaceFilesState, parseRecentWorkspaceFiles({
                [recentWorkspaceFilesKey(scope, buildWorkspaceCacheKey(scope))]: ['src/settingsRecent.ts', 'settings/unrelated.ts'],
            })), storage.getState().applyLocalSettings({ }));
            storage.getState().updateWorkspaceScmSnapshot(scope, {
                projectKey: buildWorkspaceCacheKey(scope), fetchedAt: 1,
                repo: { isRepo: true, rootPath: scope.rootPath },
                branch: { head: 'main', upstream: null, ahead: 0, behind: 0, detached: false },
                hasConflicts: false,
                entries: [{ path: 'src/settingsChanged.ts', previousPath: null, kind: 'modified',
                    includeStatus: '', pendingStatus: 'M', hasIncludedDelta: false, hasPendingDelta: true,
                    stats: { includedAdded: 0, includedRemoved: 0, pendingAdded: 1, pendingRemoved: 0, isBinary: false } }],
                totals: { includedFiles: 0, pendingFiles: 1, untrackedFiles: 0,
                    includedAdded: 0, includedRemoved: 0, pendingAdded: 1, pendingRemoved: 0 },
            });
        });
        const rootStep = selectionListProps()?.rootStep;
        const emptySource = rootStep?.virtualizedOptionSource;
        if (!emptySource) throw new Error('Missing offline quick-open source');
        expect(rootStep?.sections).toEqual([]);
        expect([emptySource.getHeader(0).id, emptySource.getHeader(1).id]).toEqual(['files:recent', 'files:changed']);
        expect(emptySource.getHeader(0).resultHint).toBeDefined();
        expect(emptySource.items.filter(item => item.kind === 'result-hint')).toHaveLength(1);
        await act(async () => { selectionListProps()?.onChangeInputValue?.('settings'); });
        const files = selectionListProps()?.rootStep.sections.find(section => section.id === 'files');
        if (!files || files.kind !== 'dynamic') throw new Error('Missing offline Files source');
        const reply = await files.resolve('settings', new AbortController().signal);
        expect(reply.options.map(option => option.label)).toEqual(['settingsRecent.ts', 'settingsChanged.ts', 'unrelated.ts']);
        expect(reply.resultHint).toBeDefined();
        expect(fixture.daemonRpc.mock.calls.some(([request]) => request.method === RPC_METHODS.DAEMON_WORKSPACE_FILES_LIST)).toBe(false);
        await act(async () => { selectionListProps()?.onChangeInputValue?.(''); });
        expect(selectionListProps()?.rootStep.virtualizedOptionSource).toBe(emptySource);
        await act(async () => { selectionListProps()?.onChangeInputValue?.('settings'); });
        const option = reply.options[0]!;
        await act(async () => {
            option.onSelect?.();
            const select = intent === 'beside' ? selectionListProps()?.onCommandSelect : selectionListProps()?.onSelect;
            if (!select) throw new Error('Missing Files activation callback');
            select(option.id, option);
        });
        await vi.waitFor(() => expect(openWorkspaceFile).toHaveBeenCalledWith({ kind: 'project',
            workspaceRefId: 'ws-offline-quick-open', serverId: HOME_B, machineId: scope.machineId,
            rootPath: scope.rootPath, path: 'src/settingsRecent.ts' }, { intent }));
    });

    it('keeps positioned file matches selectable and prefers a literal colon filename in the Files scope', async () => {
        fixture.singleHome = true;
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-offline', active: false, activeAt: 0 } };
        const scope = { accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-offline', rootPath: '/quick-open-grammar' };
        fixture.workspaceRefs = [{ id: 'ws-quick-open-grammar', ...scope, label: 'Grammar project', createdAtMs: 1 }];
        const { buildWorkspaceCacheKey } = await import('@/sync/domains/workspaces/workspaceScope');
        const { UniversalSearchController } = await import('./UniversalSearchController');
        const openWorkspaceFile = vi.fn(async () => true);
        await renderScreen(<UniversalSearchController commands={[]} initialSource="files" initialScope={scope}
            openWorkspaceFile={openWorkspaceFile} activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        await act(async () => {
            (replacePersistentUiStateForTest(recentWorkspaceFilesState, parseRecentWorkspaceFiles({
                [recentWorkspaceFilesKey(scope, buildWorkspaceCacheKey(scope))]: ['src/settings.ts', 'src/settings.ts:23', 'src/SettingsModal.tsx'],
            })), storage.getState().applyLocalSettings({ }));
            selectionListProps()?.onChangeInputValue?.('src/settings.ts:23');
        });
        const files = selectionListProps()?.rootStep.sections.find(section => section.id === 'files');
        if (!files || files.kind !== 'dynamic') throw new Error('Missing Files source');
        const literal = await files.resolve('src/settings.ts:23', new AbortController().signal);
        expect(literal.options[0]?.label).toBe('settings.ts:23');
        await act(async () => { selectionListProps()?.onChangeInputValue?.('settingsmodal:23'); });
        const positionedFiles = selectionListProps()?.rootStep.sections.find(section => section.id === 'files');
        if (!positionedFiles || positionedFiles.kind !== 'dynamic') throw new Error('Missing positioned Files source');
        const positioned = await positionedFiles.resolve('settingsmodal:23', new AbortController().signal);
        const option = positioned.options[0];
        if (!option) throw new Error('Positioned filename match is not selectable');
        await act(async () => {
            option.onSelect?.();
            selectionListProps()?.onSelect?.(option.id, option);
        });
        await vi.waitFor(() => expect(openWorkspaceFile).toHaveBeenCalledWith({ kind: 'project',
            workspaceRefId: 'ws-quick-open-grammar', serverId: scope.serverId, machineId: scope.machineId,
            rootPath: scope.rootPath, path: 'src/SettingsModal.tsx' }, { intent: 'preview', anchor: { kind: 'fileLine', startLine: 23 } }));
    });

    it.each(['C:\\main.ts', '\\\\host\\share\\x.ts:2'])('treats an absolute path outside the selected root as no file match: %s', async query => {
        fixture.singleHome = true;
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b' } };
        const scope = { accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-b', rootPath: '/coastal' };
        fixture.workspaceRefs = [{ id: 'ws-coastal', ...scope, label: 'Coastal', createdAtMs: 1 }];
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery={query} initialSource="files"
            initialScope={scope} activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        const files = selectionListProps()?.rootStep.sections.find(section => section.id === 'files');
        if (!files || files.kind !== 'dynamic') throw new Error('Missing Files source');
        const requestsBefore = fixture.daemonRpc.mock.calls.length;
        const reply = await files.resolve(query, new AbortController().signal);
        expect(reply.emptyHint).toBeUndefined();
        expect(reply.options[0]?.testID).toBe('universal-search:files-no-match');
        expect(fixture.daemonRpc.mock.calls.length).toBe(requestsBefore);
    });

    it('preserves a missing folder outcome in both file search sections', async () => {
        fixture.singleHome = true;
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b' } };
        fixture.workspaceRefs = [{ id: 'ws-missing', serverId: HOME_B, machineId: 'machine-b', rootPath: '/missing', label: 'Missing', createdAtMs: 1 }];
        fixture.daemonRpc.mockImplementation(async ({ method }) => method === RPC_METHODS.DAEMON_WORKSPACE_FILES_LIST
            ? { ok: false, errorCode: 'root_not_found' } : { ok: false, code: 'root_not_found' });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="needle"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-b', rootPath: '/missing' }}
            activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        const causes = new Set<string | undefined>();
        for (const id of ['files', 'fileContent']) {
            const section = selectionListProps()?.rootStep.sections.find(item => item.id === id);
            if (!section || section.kind !== 'dynamic') throw new Error(`Missing section ${id}`);
            const failure = await section.resolve('needle', new AbortController().signal).then(() => null, (error: unknown) => error as SelectionListSectionFailure);
            if (!failure) throw new Error(`Section ${id} did not name the missing folder`);
            expect(failure).toMatchObject({ name: 'SelectionListSectionFailure' });
            expect(failure.hint).toContain('folder');
            expect(failure.hint).not.toContain('connection');
            expect(failure.retryable).toBe(false);
            causes.add(failure.causeKey);
        }
        // Both groups name one cause, so the palette says it once.
        expect(causes.size).toBe(1);
        expect(causes.has(undefined)).toBe(false);
    });

    it('says an empty bounded Files reply searched only part of the folder, never that more results exist', async () => {
        fixture.singleHome = true;
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b' } };
        fixture.workspaceRefs = [{ id: 'ws-big', serverId: HOME_B, machineId: 'machine-b', rootPath: '/big', label: 'Big', createdAtMs: 1 }];
        fixture.daemonRpc.mockImplementation(async ({ method }) => method === RPC_METHODS.DAEMON_WORKSPACE_FILES_LIST
            ? { ok: true, paths: ['src/unrelated.ts'], truncated: true } : { ok: false, code: 'root_not_found' });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="needle"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-b', rootPath: '/big' }}
            activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        const section = selectionListProps()?.rootStep.sections.find(item => item.id === 'files');
        if (!section || section.kind !== 'dynamic') throw new Error('Missing Files section');
        const reply = await section.resolve('needle', new AbortController().signal);
        expect(reply.options).toHaveLength(0);
        expect(reply.emptyHint).toBe(t('universalSearch.noMatchesInSearchedResults'));
        expect(reply.resultHint).toBeUndefined();
    });

    // Find lab ST "No text matches": the line lives inside the group and names the query and the folder.
    it('says a partial search with no text matches inside its group, naming the query and the folder', async () => {
        fixture.singleHome = true;
        fixture.memoryMachine = { serverId: HOME_B, machine: { id: 'machine-b' } };
        fixture.workspaceRefs = [{ id: 'ws-tide', serverId: HOME_B, machineId: 'machine-b', rootPath: '/home/leeroy/tidepool', label: 'tidepool', createdAtMs: 1 }];
        fixture.daemonRpc.mockImplementation(async ({ method }) => method === RPC_METHODS.DAEMON_WORKSPACE_FILES_LIST
            ? { ok: true, paths: [], truncated: false } : { ok: true, files: [], hasMore: false, coverage: 'partial' });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="highWater" initialSource="fileContent"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-b', rootPath: '/home/leeroy/tidepool' }}
            activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        const section = selectionListProps()?.rootStep.sections.find(item => item.id === 'fileContent');
        if (!section || section.kind !== 'dynamic') throw new Error('Missing Text in files section');
        const reply = await section.resolve('highWater', new AbortController().signal);
        expect(reply.options).toHaveLength(0);
        expect(reply.emptyHint).toBe(t('universalSearch.content.noTextMatchesPartial', { scope: 'tidepool', query: 'highWater' }));
    });

    it.each(['unknown', 'unreachable', 'reachable'] as const)('presents Text in files from canonical %s machine presence', async (reachability) => {
        fixture.singleHome = true;
        fixture.workspaceRefs = [{ id: 'ws-presence', serverId: HOME_B, machineId: 'machine-presence', rootPath: '/repo', label: 'Presence project', createdAtMs: 1 }];
        fixture.daemonRpc.mockImplementation(async ({ method }) => method === RPC_METHODS.DAEMON_WORKSPACE_FILES_LIST
            ? { ok: true, paths: [], truncated: false } : { ok: true, files: [], hasMore: false, coverage: 'complete' });
        const { UniversalSearchController } = await import('./UniversalSearchController');
        await renderScreen(<UniversalSearchController commands={[]} initialQuery="needle" initialSource="fileContent"
            initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-presence', rootPath: '/repo' }}
            activeSessionId={null} presentation="modal" onRequestClose={vi.fn()} />);
        if (reachability !== 'unknown') {
            const machine = createMachineFixture({ id: 'machine-presence', active: reachability === 'reachable',
                activeAt: reachability === 'reachable' ? Date.now() : 0,
                presenceProtocolVersion: 1,
                metadata: { ...createMachineFixture().metadata!, displayName: 'Build box' } });
            const { publishMachineActivity } = await import('@/sync/domains/machines/machineActivity');
            publishMachineActivity(machine, { active: machine.active, activeAt: machine.activeAt }, []);
            await act(async () => { storage.setState({ machines: { [machine.id]: machine }, machineListByServerId: { [HOME_B]: [machine] } }); });
        }
        const section = selectionListProps()?.rootStep.sections.find(item => item.id === 'fileContent');
        if (!section || section.kind !== 'dynamic') throw new Error('Missing Text in files section');
        const reply = await section.resolve('needle', new AbortController().signal);
        expect(reply.options).toHaveLength(0);
        expect(reply.emptyHint).toBe(reachability === 'unknown' ? t('universalSearch.content.unavailable')
            : reachability === 'unreachable' ? t('externalSessions.browseMachineOfflineTitle', { machine: 'Build box' })
                : t('universalSearch.content.noTextMatches', { scope: 'Presence project', query: 'needle' }));
        const searches = fixture.daemonRpc.mock.calls.filter(([call]) => call.method === RPC_METHODS.DAEMON_WORKSPACE_FILES_SEARCH);
        if (reachability === 'reachable') expect(searches.length).toBeGreaterThan(0);
        else expect(searches).toHaveLength(0);
    });

    // Find lab ST "Machine offline": one line, under Text in files, not the same sentence in every group.
    it('says once that the folder\'s machine is offline', async () => {
        const { UniversalSearchController } = await import('./UniversalSearchController');
        const workspaceScope = { accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: 'machine-offline', rootPath: '/home/leeroy/code/happier' };
        fixture.homeBProjectRows = [{ id: 'ws-happier', serverId: HOME_B, machineId: 'machine-offline', rootPath: '/home/leeroy/code/happier', label: 'happier', createdAtMs: 1 }];

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="routeKey"
                initialScope={workspaceScope}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        await vi.waitFor(() => {
            const sectionIds = selectionListProps()?.rootStep.sections.map((section) => section.id) ?? [];
            expect(sectionIds).toContain('fileContent');
            expect(sectionIds).not.toContain('files');
            expect(sectionIds).not.toContain('commits');
        });
    });

    it('keeps the result query when the scope filter changes the Home', async () => {
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="needle"
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        expect(selectionListProps()?.rootStep.sections.some((section) => section.id === 'scope')).toBe(false);
        // The scope is a filter chip: choosing another Home changes the scope, not the query.
        const scopeFilter = selectionListProps()?.filters?.find((filter) => filter.id === 'scope');
        if (!scopeFilter) throw new Error('Scope filter missing from Search');
        expect(scopeFilter.testID).toBe('universal-search:scope');
        const nextScope = scopeFilter.options?.find((option) => option.id.includes(HOME_A));
        expect(nextScope).toBeDefined();
        await act(async () => {
            scopeFilter.onChange?.(nextScope!.id);
        });

        expect(selectionListProps()?.inputValue).toBe('needle');
        expect(selectionListProps()?.filters?.find((filter) => filter.id === 'scope')?.selectedId)
            .toBe(nextScope!.id);
    });

    it('invalidates the Home transcript resolver identity when that Home credential mutates', async () => {
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="needle"
                initialScope={{ accountId: 'account-1', serverId: HOME_B, sessionId: null, machineId: null, rootPath: null }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        const before = selectionListProps()?.rootStep?.sections.find((section) => section.id === 'transcript');
        if (!before || before.kind !== 'dynamic') throw new Error('Transcript section not ready');
        const retiredCache = selectionListProps()?.dynamicSectionCache;
        if (!retiredCache) throw new Error('Credential-scoped cache not installed');
        retiredCache.set('transcript::old-credential::needle', [{ id: 'sensitive-old-row', label: 'Sensitive old row' }]);

        await act(async () => {
            await mutateHomeBCredentials();
        });

        const after = selectionListProps()?.rootStep?.sections.find((section) => section.id === 'transcript');
        if (!after || after.kind !== 'dynamic') throw new Error('Transcript section not ready after credential mutation');
        const activeCache = selectionListProps()?.dynamicSectionCache;
        if (!activeCache) throw new Error('Replacement credential-scoped cache not installed');
        expect(after.resolverKey).not.toBe(before.resolverKey);
        expect(activeCache).not.toBe(retiredCache);
        expect(retiredCache.size()).toBe(0);

        // Completion from work admitted under the old credential can only touch its retired
        // cache instance; it cannot publish into the replacement credential lifetime.
        retiredCache.set('transcript::old-credential::needle', [{ id: 'late-old-row', label: 'Late old row' }]);
        expect(activeCache.get('transcript::old-credential::needle')).toBeUndefined();
    });

    it('normalizes a provider hit session id once for authorization, identity, and activation', async () => {
        fixture.homeSearch.mockResolvedValue({
            v: 1,
            ok: true,
            hits: [{
                sessionId: '  session-b  ',
                seqFrom: 9,
                seqTo: 9,
                createdAtFromMs: 1,
                createdAtToMs: 1,
                summary: 'Whitespace-bearing provider hit',
                score: 1,
            }],
        });
        const { UniversalSearchController } = await import('./UniversalSearchController');

        await renderScreen(
            <UniversalSearchController
                commands={[]}
                initialQuery="needle"
                initialScope={{
                    accountId: 'account-1',
                    serverId: HOME_B,
                    sessionId: 'session-b',
                    machineId: null,
                    rootPath: null,
                }}
                activeSessionId={null}
                presentation="modal"
                onRequestClose={vi.fn()}
            />,
        );

        const transcript = selectionListProps()?.rootStep?.sections.find((section) => section.id === 'transcript');
        if (!transcript || transcript.kind !== 'dynamic') throw new Error('Transcript section not ready');
        const resolved = await transcript.resolve('needle', new AbortController().signal);
        const option = resolved.options[0];

        expect(option).toBeTruthy();
        await act(async () => {
            option?.onSelect?.();
            selectionListProps()?.onSelect?.(option!.id, option!);
            await vi.waitFor(() => {
                expect(harness.routerNavigate).toHaveBeenCalledWith('/session/session-b?serverId=srv_fsp_controller_b&jumpSeq=9', expect.objectContaining({ dangerouslySingular: expect.any(Function) }));
            });
        });
    });
});
