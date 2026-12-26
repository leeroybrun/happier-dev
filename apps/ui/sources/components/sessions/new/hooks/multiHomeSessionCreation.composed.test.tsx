import { buildBackendTargetKeyV2 } from '@happier-dev/protocol';
import { sessionModelSelectionKey } from '@/components/sessions/modelPicker/sessionModelSelectionKey';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import type { AgentInputExtraActionChip } from '@/components/sessions/agentInput/agentInputContracts';
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act } from 'react-test-renderer';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import * as React from 'react';
import { View } from 'react-native';
import 'fake-indexeddb/auto';

import { createTextModuleMock } from '@/dev/testkit/mocks/text';
import { createAuthoringMemoryHttpBoundary } from '@/dev/testkit/mocks/authoringMemoryHttp';
import { createDeferred, flushHookEffects, renderHook, renderScreen } from '@/dev/testkit';
import { createArtifactStoreBoundary } from '@/dev/testkit/harness/artifactStoreBoundary';
import { createExternalActionAccountHttpBoundary } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { createMachineReadBatchResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createExistingSessionDirectoryPreflightResult } from '@/dev/testkit/fixtures/sessionFixtures';
import { createEmptyAccountBootstrapHttpResponse, createEmptyAccountMigrationCensusHttpResponse } from '@/dev/testkit/fixtures/accountBootstrapHttpBoundary';
import { createUnservedHttpReadLedger } from '@/dev/testkit/harness/unservedHttpReads';
import { installRealActionExecutorModuleLoader } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { installTokenStorageWebPlatformMocks } from '@/auth/storage/tokenStorage.testHelpers';
import { installLocalStorageMock, type LocalStorageMockHandle } from '@/auth/storage/tokenStorage.web.testHelpers';
import type { SessionSpawnNewResultV1} from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import type { SessionAuthoringCheckoutCreationDraftV1 } from '@happier-dev/protocol/sessions/authoring/index';
import { buildDeferredDaemonProjectionSections, DaemonContributionRegistryProjectionDescribeResponseSchema,
    DaemonContributionRegistryProjectionDescribeRequestSchema, PluginProjectionV2Schema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { ManagedMachineActionOutputSchemasV1, managedMachineActionEndpointPathV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { BUNDLED_AGENT_CONTRIBUTION_IDENTITIES } from '@happier-dev/agents/agent-ids';
import type { HomeViewStateV1, ServerProfile } from '@/sync/domains/server/serverProfiles';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { RPC_METHODS, DaemonProviderModelProjectionRequestV1Schema } from '@happier-dev/protocol/rpc';
import { readOrdinaryNewSessionDraftId, rememberOrdinaryNewSessionDraftId } from '@/sync/domains/state/newSessionTargetUiState';

installTokenStorageWebPlatformMocks();

// A Bot draft's face paints through Skia on native; the platform boundary is the web canvas view here, as in the
// face picker suite, so the composed Bot draft keeps its real face owner.
vi.mock('@/components/sessions/bots/face/BotFaceRasterView', async () => import('@/components/sessions/bots/face/BotFaceRasterView.web'));
// Match the nearest real screen-model fixture's native SDK boundary. This
// hook-only journey never renders Markdown; do not fabricate reveal/parser
// behavior if a new consumer starts using the patched SDK during the test.
vi.mock('react-native-enriched-markdown/lib/module/web/streamingReveal.js', () => ({
    splitStreamingRevealTextParts: () => { throw new Error('Markdown streaming rendering is outside this hook-only journey'); },
}));

const socketBoundary = vi.hoisted(() => ({
    connects: vi.fn(),
    emits: vi.fn(),
    fetches: vi.fn(),
    result: null as SessionSpawnNewResultV1 | null,
    providerProjection: null as import('@happier-dev/protocol/rpc').DaemonProviderModelProjectionResponseV1 | null,
    exactTeamProjection: null as ReturnType<typeof buildDeferredDaemonProjectionSections> | null,
    cliInventory: null as (() => Promise<void>) | null,
    machineRpcCipher: null as import('@/sync/encryption/machineEncryption').MachineEncryption | null,
    nativeSignInStatus: 'signedIn' as 'signedIn' | 'signedOut',
    uninstalledAgentId: null as string | null,
    runReadinessProbeCount: 0,
    controls: new Map<string, Readonly<{ disconnect: () => void; reconnect: () => void }>>(),
}));
const modalBoundary = vi.hoisted(() => ({
    alert: vi.fn((..._args: unknown[]) => { modalBoundary.alertStacks.push(new Error('Alert boundary').stack); }),
    alertStacks: [] as Array<string | undefined>,
    confirm: vi.fn(async (..._args: unknown[]) => false),
    show: vi.fn((params: unknown) => {
        // The person's Create press answers the Action review the receiving Home carries back for a new Project source.
        const props = (params as { props?: { actionId?: string; onAnswer?: (confirmed: boolean) => void } }).props;
        if (props?.actionId === 'session.spawn_new') queueMicrotask(() => props.onAnswer?.(true));
        return 'composed-modal';
    }),
}));
async function readDraftDeletionReview() {
    await vi.waitFor(() => expect(modalBoundary.show).toHaveBeenCalledTimes(1));
    const review = modalBoundary.show.mock.calls[0]![0] as import('@/modal/types').CustomModalConfig;
    const props = review.props as { irreversible: boolean; onAnswer(confirmed: boolean): void };
    expect(props.irreversible).toBe(true);
    expect(props.onAnswer).toBeTypeOf('function');
    return props;
}

const observabilityBoundary = vi.hoisted(() => ({ capture: vi.fn() }));
// Native screen focus (React Navigation) is a platform boundary; tests that cover a Home screen move it.
const screenFocusBoundary = vi.hoisted(() => ({ focused: true }));
const routeBoundary = vi.hoisted(() => ({
    params: {} as Record<string, string | undefined>,
    push: vi.fn(),
    replace: vi.fn(),
    setOptions: vi.fn(),
}));

vi.mock('@/text', async () => createTextModuleMock({ translate: (key, params) => key === 'errors.errorWithCode'
    ? `${key}:${String(params?.code ?? '')}:${String(params?.message ?? '')}` : key }));
vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock({ spies: {
        alert: (...args) => modalBoundary.alert(...args),
        confirm: (...args) => modalBoundary.confirm(...args),
        show: (params) => modalBoundary.show(params),
    } }).module;
});
vi.mock('expo-router', async () => {
    const React = await import('react');
    const { NavigationContext } = await import('expo-router/build/react-navigation/native/index');
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    const router = createExpoRouterMock({
        params: () => routeBoundary.params,
        pathname: '/new',
        navigation: { dispatch: vi.fn(), getState: () => undefined },
        router: { push: routeBoundary.push, replace: routeBoundary.replace, setParams: (params) => { routeBoundary.params = { ...routeBoundary.params, ...params }; } },
    });
    return {
        ...router.module,
        // Expo's Screen SDK boundary applies options in a layout effect. The real
        // React Navigation descriptor below owns option cleanup on route unmount.
        Stack: Object.assign(router.module.Stack, { Screen: function Screen({ options }: { options: Record<string, unknown> }) {
            const navigation = React.useContext(NavigationContext);
            const isFocused = navigation?.isFocused();
            React.useLayoutEffect(() => {
                if (!navigation) return;
                routeBoundary.setOptions(options);
                navigation.setOptions(options);
            }, [navigation, isFocused, options]);
            return null;
        } }),
        useNavigation: () => React.useContext(NavigationContext) ?? router.module.useNavigation(),
        // Each case owns a fresh route; prior picker overrides must not survive it.
        useLocalSearchParams: () => routeBoundary.params,
    };
});
vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({
        InteractionManager: {
            runAfterInteractions: (callback: () => void) => {
                callback();
                return { cancel: () => {} };
            },
        },
        useWindowDimensions: () => ({ width: 900, height: 800 }),
    });
});
// The test renderer has no measured recycler viewport. Render the real picker
// rows through the canonical platform-boundary substitute.
vi.mock('@legendapp/list/react-native', async () =>
    (await import('@/dev/testkit/mocks/legendList')).createLegendListModuleMock({ renderItems: true }));
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});
vi.mock('expo-router/build/react-navigation/native/index', async (importOriginal) => {
    const React = await import('react');
    return {
        ...await importOriginal<typeof import('expo-router/build/react-navigation/native/index')>(),
        useFocusEffect: (effect: () => void | (() => void)) => React.useEffect(effect, [effect]),
        useIsFocused: () => screenFocusBoundary.focused,
    };
});
vi.mock('@/utils/system/sentry', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/utils/system/sentry')>(),
    captureExceptionIfEnabled: (error: unknown, context?: unknown) => observabilityBoundary.capture(error, context),
}));
vi.mock('socket.io-client', async () => {
    const { createSocketIoManagerBoundaryStub } = await import('@/dev/testkit/mocks/socketIo');
    return { io: (serverUrl: string, options: { auth?: { token?: string } }) => {
        const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
        const publish = (event: string, ...args: unknown[]) => {
            for (const listener of listeners.get(event) ?? []) listener(...args);
        };
        const socket = {
            io: createSocketIoManagerBoundaryStub(),
            connected: false,
            id: 'composed-socket',
            connect() {
                socket.connected = true;
                socketBoundary.connects(serverUrl, options.auth?.token);
                publish('connect');
            },
            disconnect() {
                socket.connected = false;
                publish('disconnect', 'io client disconnect');
            },
            on(event: string, listener: (...args: unknown[]) => void) {
                const registered = listeners.get(event) ?? new Set();
                registered.add(listener);
                listeners.set(event, registered);
            },
            off(event: string, listener: (...args: unknown[]) => void) {
                listeners.get(event)?.delete(listener);
            },
            async emitWithAck(event: string, payload: unknown) {
                socketBoundary.emits({
                    serverUrl,
                    token: options.auth?.token,
                    event,
                    payload,
                });
                if (typeof payload === 'object' && payload !== null
                    && 'method' in payload && typeof payload.method === 'string'
                    && 'params' in payload) {
                    const cipher = typeof payload.params === 'string' ? socketBoundary.machineRpcCipher : null;
                    const { socketRpcCodec } = await import('@happier-dev/sync-client/rpc/socketRpcCodec');
                    const content = cipher ? { mode: 'e2ee' as const, cipher } : { mode: 'plain' as const };
                    const request = await socketRpcCodec.decodeRequestParams(content, payload.params, payload.method);
                    const reply = async (result: unknown) => ({
                        ok: true, result: await socketRpcCodec.encodeResponse(content, result, request.callId),
                    });
                    if (payload.method.endsWith(`:${RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT}`)) {
                        return reply(createExistingSessionDirectoryPreflightResult(request.params));
                    }
                    if (payload.method.endsWith(`:${RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION}`) && socketBoundary.providerProjection) {
                        const projectionRequest = DaemonProviderModelProjectionRequestV1Schema.parse(request.params);
                        return reply(socketBoundary.providerProjection.status === 'success' && projectionRequest.teamCredentialResources
                            ? { ...socketBoundary.providerProjection, teamCredentialResources: projectionRequest.teamCredentialResources }
                            : socketBoundary.providerProjection);
                    }
                    if (payload.method.includes('contributionRegistryProjection.describe')) {
                        const exact = socketBoundary.exactTeamProjection;
                        if (exact) {
                            const { sectionRead } = DaemonContributionRegistryProjectionDescribeRequestSchema.parse(request.params);
                            if (!sectionRead) return reply(exact.manifest);
                            if ([sectionRead.digest, ...sectionRead.includeDigests ?? []].includes(exact.manifest.sections.settingsById!)) {
                                return { ok: false, error: 'Machine settings section unavailable' };
                            }
                            return reply(exact.read(sectionRead.digest, sectionRead.offset, sectionRead.includeDigests));
                        }
                        const { BUNDLED_CANONICAL_AGENT_DECLARATIONS } = await import('@/agents/registry/generatedBundledPluginEntries');
                        return reply({ protocolVersion: 1, projection: PluginProjectionV2Schema.parse({
                            v: 2, generation: 1, installedPackagesById: {},
                            agentsById: Object.fromEntries(Object.entries(BUNDLED_AGENT_CONTRIBUTION_IDENTITIES).map(([id, identity]) => [id, {
                                id, identity, title: id,
                                // The real daemon projects the Agent's binding requirements.
                                // Omitting them makes Team readiness unknown even after consent.
                                cli: socketBoundary.cliInventory ? BUNDLED_CANONICAL_AGENT_DECLARATIONS[id as keyof typeof BUNDLED_CANONICAL_AGENT_DECLARATIONS]?.cli ?? undefined : undefined,
                                providerRequirements: BUNDLED_CANONICAL_AGENT_DECLARATIONS[id as keyof typeof BUNDLED_CANONICAL_AGENT_DECLARATIONS]?.providerRequirements ?? undefined,
                                // Match projection/v2.ts: manifest-local services become qualified on the wire.
                                connectedAccounts: (BUNDLED_CANONICAL_AGENT_DECLARATIONS[id as keyof typeof BUNDLED_CANONICAL_AGENT_DECLARATIONS]?.connectedAccounts ?? [])
                                    .map(declaration => ({ ...declaration, service: typeof declaration.service === 'string'
                                        ? { pluginId: identity.pluginId, localId: declaration.service } : declaration.service })),
                                capabilities: { surfaces: [], sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
                            }])),
                            actionsById: {}, familiesById: {}, resourcesById: {}, settingsById: {}, diagnostics: [],
                        }) });
                    }
                    if (payload.method.endsWith(`:${RPC_METHODS.CAPABILITIES_DETECT}`)) {
                        await socketBoundary.cliInventory?.();
                        if (socketBoundary.uninstalledAgentId) socketBoundary.runReadinessProbeCount++;
                        return reply({ protocolVersion: 1,
                            results: Object.fromEntries(Object.keys(BUNDLED_AGENT_CONTRIBUTION_IDENTITIES).map(agentId => [`cli.${agentId}`, {
                                ok: true, checkedAt: Date.now(), data: { agentId, title: agentId, installed: agentId !== socketBoundary.uninstalledAgentId,
                                    version: '1', latestVersion: null, update: { supported: false, command: null },
                                    signIn: { status: socketBoundary.nativeSignInStatus, loginSupport: 'status_only' }, platform: { supported: true },
                                    install: { available: false, mode: 'manual', sizeBytes: null, guideUrl: null }, dependencies: [] },
                            }])),
                        });
                    }
                    if (payload.method.includes('agentInstallJobs.list')) return reply({ jobs: [] });
                }
                return {
                    ok: true,
                    result: socketBoundary.result ?? { type: 'error', code: 'spawn_failed', retryable: false },
                };
            },
            timeout() {
                return socket;
            },
            emit: vi.fn(),
        };
        socketBoundary.controls.set(serverUrl, {
            disconnect: () => {
                socket.connected = false;
                publish('disconnect', 'transport close');
            },
            reconnect: () => socket.connect(),
        });
        return socket;
    } };
});

/** The composer hands AgentInput its live prompt store; the test reads the text it currently holds. */
function composerText(composer: Readonly<{ props: { value: unknown } }>): string {
    const value = composer.props.value;
    return typeof value === 'string' ? value : (value as { getPrompt: () => string }).getPrompt();
}

/** Mount the popover's live subscription before using the selection content it produces. */
async function selectMountedComposerMachine(content: React.ReactNode, token: string, machine: Machine, serverId: string) {
    const { NewSessionMachineSelectionContent } = await import('../components/NewSessionMachineSelectionContent');
    const picker = await renderScreen(<InjectedAuthProvider credentials={{ token }}>{content}</InjectedAuthProvider>);
    try {
        await act(async () => picker.root.findByType(NewSessionMachineSelectionContent).props.onSelectScopedMachine({
            ...machine, serverId, serverName: '',
        }));
    } finally { await picker.unmount(); }
}

function tokenFor(accountId: string): string {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${encode({ alg: 'none' })}.${encode({ sub: accountId, sid: `sign-in-${accountId}`, tokenEpoch: 1,
        provenance: { v: 1, kind: 'account', authority: 'present_user' } })}.signature`;
}

function sessionSpawnCalls() {
    return sessionCreationEffects;
}

// Collect the real cold module graph after installing its platform boundaries.
// Imports are setup work, not part of the timed Home/creation behavior.
const localStorageHandle: LocalStorageMockHandle = installLocalStorageMock();
const navigatorLocksDescriptor = Object.getOwnPropertyDescriptor(globalThis.navigator, 'locks');
let pendingSpawnCustodyLock: Readonly<{ wait: Promise<void>; requested(): void }> | null = null;
const previousScope = process.env.EXPO_PUBLIC_HAPPY_STORAGE_SCOPE;
Object.defineProperty(globalThis.navigator, 'locks', {
    configurable: true,
    value: {
        // Web Locks admits both `request(name, callback)` and `request(name, options, callback)`.
        request: async function request<T>(
            name: string,
            optionsOrCallback: LockOptions | (() => T | Promise<T>),
            maybeCallback?: () => T | Promise<T>,
        ): Promise<T> {
            const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
            if (!callback) throw new Error('navigator.locks.request stub requires a callback');
            if (pendingSpawnCustodyLock && name.startsWith('happier:session-spawn-attempts-v2:')) {
                pendingSpawnCustodyLock.requested();
                await pendingSpawnCustodyLock.wait;
            }
            return await callback();
        },
    },
});
process.env.EXPO_PUBLIC_HAPPY_STORAGE_SCOPE = `multi_home_create_${Date.now()}_${Math.random()}`;
routeBoundary.params = {
    machineId: 'machine-b',
    directory: '/workspace/project',
    spawnServerId: 'srv_home_b',
};
await loadSyncSingletonForTests();
const { sync } = await import('@/sync/syncEngine');
const profiles = await import('@/sync/domains/server/serverProfiles');
const { TokenStorage } = await import('@/auth/storage/tokenStorage');
const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
await prepareSessionDraftPersistenceStorage();
const { useNewSessionScreenModel } = await import('./useNewSessionScreenModel');
const { useTemporaryComputerLaunch } = await import('./useTemporaryComputerLaunch');
const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
const restoreExecutorModuleLoader = await installRealActionExecutorModuleLoader();
const [{ createPrepareSessionSpawnInput }, { listSpawnConnectedServicesForActions }, { createSessionCreationActionHttpBoundary }] = await Promise.all([
    import('../../../../../../cli/src/session/creation/prepareSessionSpawnInput'),
    import('@/sync/ops/actions/agentInventoryActionDeps'),
    import('@/dev/testkit/harness/sessionCreationActionHttpBoundary'),
]);
/** Machine rows a Project-file copy reads its source from, keyed by Machine id. */
const workspaceSyncSources = new Map<string, ReturnType<typeof createPlainMachineRowFixture>>();
const sessionCreationHttpBoundaries = new Map<string, Awaited<ReturnType<typeof createSessionCreationActionHttpBoundary>>>();
// Observe the actual native effect after the receiving Action executor admits it.
const sessionCreationEffects: Array<Readonly<{ serverUrl: string; token: string; input: unknown; requestHeaders: Headers }>> = [];
// HTTP is the system boundary; draft reopening, Send, hydration and tuple publication stay real.
let sessionHttpBoundary: ((url: string, init?: RequestInit) => Response | null | Promise<Response | null>) | null = null;
let accountHttpSettings: Record<string, unknown> | null = null;
let artifactHttpBoundary: ((url: string, init?: RequestInit) => Promise<Response> | null) | null = null;
// The HTTP snapshot fixture is independent of the client projection under test.
const machineHttpSnapshots = new Map<string, readonly Machine[]>();

/**
 * An ordinary New Session entry opened now, then the sidebar Space changes: the entry keeps the Space it opened in,
 * and the first authored edit stores it with the draft (as the authoring autosave does).
 */
async function captureOrdinaryEntrySpaceDraft(scope: Readonly<{ serverId: string; accountId: string }>, afterEntry: () => Promise<unknown>): Promise<string> {
    const { useNewSessionOrganizationPlacement } = await import('../organization/useNewSessionOrganizationPlacement');
    const { seedNewSessionDraftV1 } = await import('../newSessionDraftSeed');
    const entry = await renderHook(() => useNewSessionOrganizationPlacement({
        serverId: scope.serverId, executionTarget: null, directory: '', startInActiveSpace: true,
    }));
    try {
        await act(async () => { await afterEntry(); });
        const spaceMembership = entry.getCurrent().spaceMembership;
        if (!spaceMembership) throw new Error('Expected the ordinary entry to start in the active Space');
        const draftId = seedNewSessionDraftV1({ scope, seed: { spaceMembership } });
        if (!draftId) throw new Error('Expected the authored ordinary draft');
        return draftId;
    } finally { await entry.unmount(); }
}

async function selectHomeView(state: HomeViewStateV1): Promise<void> {
    await profiles.saveHomeViewState(state);
    const { updateEffectiveHomeViewState } = await import('@/sync/domains/server/selection/homeViewSelectionState');
    await updateEffectiveHomeViewState(() => state, { scope: 'tab' });
}


/** The draft's Instructions menu, as its composer chip opens it (owner 2026-10-30: Instructions are a setup-rail chip). */
function renderInstructionsMenu(props: Readonly<{ agentInputExtraActionChips?: ReadonlyArray<AgentInputExtraActionChip> }>) {
    const chip = props.agentInputExtraActionChips?.find(candidate => candidate.key === 'new-session-instructions');
    const content = chip?.collapsedContentPopover?.renderContent;
    if (typeof content !== 'function') throw new Error('The draft has no Instructions chip');
    return content({ requestClose: () => {} } as never);
}

const unservedReads = createUnservedHttpReadLedger();

describe('multi-Home Session creation composition', () => {

    afterEach(() => {
        // This file owns the real Sync singleton, including background bootstrap.
        // Retire the previous Account before the next case replaces Home HTTP.
        sync?.disconnectServer();
    });

    beforeEach(async () => {
        unservedReads.reset();
        unservedReads.reportOnFailure();
        pendingSpawnCustodyLock = null;
        modalBoundary.alert.mockClear();
        observabilityBoundary.capture.mockClear();
        modalBoundary.alertStacks = [];
        socketBoundary.fetches.mockClear();
        sessionHttpBoundary = null;
        accountHttpSettings = null;
        artifactHttpBoundary = null;
        machineHttpSnapshots.clear();
        sessionCreationHttpBoundaries.clear();
        workspaceSyncSources.clear();
        sessionCreationEffects.length = 0;
        socketBoundary.result = null;
        socketBoundary.providerProjection = null;
        socketBoundary.exactTeamProjection = null;
        socketBoundary.cliInventory = null;
        socketBoundary.machineRpcCipher = null;
        modalBoundary.confirm.mockClear();
        socketBoundary.nativeSignInStatus = 'signedIn';
        socketBoundary.uninstalledAgentId = null;
        socketBoundary.runReadinessProbeCount = 0;
        routeBoundary.replace.mockClear();
        routeBoundary.push.mockClear();
        routeBoundary.params = { machineId: 'machine-b', directory: '/workspace/project', spawnServerId: 'srv_home_b' };
        const { resetServerFeaturesClientForTests } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const { resetServerReachabilitySupervisors } = await import('@/sync/runtime/connectivity/serverReachabilitySupervisorPool');
        const { resetMachinePoolSyncRuntimeForTests } = await import('@/sync/engine/machines/machinePoolSyncRuntime');
        resetServerFeaturesClientForTests();
        resetMachinePoolSyncRuntimeForTests();
        await resetServerReachabilitySupervisors();
        const [{ CURRENT_ACCOUNT_STORED_CONTENT_PROTOCOL_VERSION}, { MACHINE_PLAIN_DATA_KEY_MARKER, encodePlainMachineStoredContent}] = await Promise.all([import('@happier-dev/protocol/clientCompatibility/accountStoredContentCompatibilityV1'), import('@happier-dev/protocol/machines/machineStoredContent')]);
        const { buildServerFeaturesResponse } = await import('@/hooks/server/serverFeaturesTestUtils');
        const { MachineAccessGrantsListResponseV1Schema } = await import('@happier-dev/protocol/machines/machineAccessV1');
        const { AccountProfileSchema } = await import('@happier-dev/protocol/account/profile');
        const { profileDefaults } = await import('@/sync/domains/profiles/profile');
        const { parseToken } = await import('@/utils/auth/parseToken');
        const features = buildServerFeaturesResponse();
        const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
        const authoringMemoryHttp = createAuthoringMemoryHttpBoundary();
        setRuntimeFetch(createSessionReadBatchFetchBoundary(async (input, init) => {
            const authoringResponse = await authoringMemoryHttp.handle(input, init);
            if (authoringResponse) return authoringResponse;
            const url = String(input);
            socketBoundary.fetches(url, init?.method ?? 'GET');
            const artifactResponse = artifactHttpBoundary?.(url, init);
            if (artifactResponse) return await artifactResponse;
            const sessionResponse = await sessionHttpBoundary?.(url, init);
            if (sessionResponse) return sessionResponse;
            if (new URL(url).pathname.startsWith('/v1/actions/session.spawn_new')) {
                const actionResponse = await sessionCreationHttpBoundaries.get(new URL(url).origin)?.handle(new URL(url), init);
                if (actionResponse) return actionResponse;
            }
            const { origin, pathname } = new URL(url);
            if (pathname === '/v1/features' || pathname === '/v1/features/authenticated') {
                const profile = profiles.resolveUniqueServerProfileByUrl(origin, { includeCanonicalServerUrl: true });
                return Response.json({
                    ...features,
                    capabilities: {
                        ...features.capabilities,
                        serverIdentity: { serverIdentityId: profile?.serverIdentityId ?? null },
                        accountStoredContentCompatibility: {
                            v: 1,
                            minimumProtocolVersion: CURRENT_ACCOUNT_STORED_CONTENT_PROTOCOL_VERSION,
                            currentProtocolVersion: CURRENT_ACCOUNT_STORED_CONTENT_PROTOCOL_VERSION,
                            declarationTransport: 'http-header-and-socket-auth-v1',
                        },
                    },
                });
            }
            if (url.endsWith('/v1/machines/machine-b/access')) {
                const token = new Headers(init?.headers).get('authorization')?.replace(/^Bearer /, '') ?? '';
                const custodian = { accountId: parseToken(token), displayName: 'Machine owner' };
                return Response.json(MachineAccessGrantsListResponseV1Schema.parse({
                    machineId: 'machine-b', custodian,
                    access: { custodian, role: 'manage', resourceMode: 'plain', accessState: 'ready' },
                    canManage: true, grants: [], ownDirectGrant: false, ownAccessSources: [],
                }));
            }
            if (url.endsWith('/v1/machines/read-batch') && init?.method === 'POST') {
                const token = new Headers(init.headers).get('authorization')?.replace(/^Bearer /, '') ?? '';
                return createMachineReadBatchResponseFixture(init.body,
                    id => id === 'machine-b' ? createPlainMachineRowFixture({ id, accountId: parseToken(token),
                        machine: machineHttpSnapshots.get(new URL(url).origin)?.find(machine => machine.id === id) }) : null);
            }
            if (url.endsWith('/v1/machines/machine-b')) {
                return Response.json({
                    machine: { id: 'machine-b', dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER },
                });
            }
            if (url.endsWith('/v1/machines/pools/list')) return Response.json({ pools: [] });
            if (new URL(url).pathname === managedMachineActionEndpointPathV1('machines.managed.list')) {
                return Response.json(ManagedMachineActionOutputSchemasV1['machines.managed.list'].parse({ machines: [] }));
            }
            if (new URL(url).pathname === '/v1/machines') return Response.json((machineHttpSnapshots.get(new URL(url).origin) ?? []).map((machine) => ({
                ...machine, dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
                metadata: encodePlainMachineStoredContent(machine.metadata),
                daemonState: machine.daemonState ? encodePlainMachineStoredContent(machine.daemonState) : null,
            })));
            if (url.endsWith('/v1/account/encryption')) return Response.json({ mode: 'plain', updatedAt: 1 });
            if (url.endsWith('/v1/account/encryption/currentness')) return Response.json({ mode: 'plain', version: 1,
                signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 });
            if (new URL(url).pathname === '/v1/account/profile') {
                const token = new Headers(init?.headers).get('authorization')?.replace(/^Bearer /, '') ?? '';
                return Response.json(AccountProfileSchema.parse({ ...profileDefaults, id: parseToken(token) }));
            }
            if (url.endsWith('/v1/account/entity-rows/connected-accounts/purposes')) {
                const { ConnectedAccountCatalogRowReadResponseV1Schema, emptyConnectedAccountCatalogRecordV1 } = await import('@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1');
                return Response.json(ConnectedAccountCatalogRowReadResponseV1Schema.parse({ status: 'present', revision: 1,
                    content: { t: 'plain', v: emptyConnectedAccountCatalogRecordV1('purposes') } }));
            }
            if (url.endsWith('/v2/account/settings') && (!init?.method || init.method === 'GET')) return Response.json({
                content: accountHttpSettings ? { t: 'plain', v: accountHttpSettings } : null, version: accountHttpSettings ? 2 : 1 });
            if (url.endsWith('/v1/auth/ping') || url.endsWith('/health')) return Response.json({ ok: true });
            const bootstrapResponse = createEmptyAccountMigrationCensusHttpResponse(new URL(url).pathname, init)
                ?? createEmptyAccountBootstrapHttpResponse(new URL(url).pathname, init);
            if (bootstrapResponse) return bootstrapResponse;
            return unservedReads.refuse(init?.method ?? 'GET', url);
        }));
    });

    afterAll(async () => {
        restoreExecutorModuleLoader();
        const { resetRuntimeFetch } = await import('@/utils/system/runtimeFetch');
        resetRuntimeFetch();
        sync?.disconnectServer();
        localStorageHandle?.restore();
        if (navigatorLocksDescriptor) Object.defineProperty(globalThis.navigator, 'locks', navigatorLocksDescriptor);
        else Reflect.deleteProperty(globalThis.navigator, 'locks');
        if (previousScope === undefined) delete process.env.EXPO_PUBLIC_HAPPY_STORAGE_SCOPE;
        else process.env.EXPO_PUBLIC_HAPPY_STORAGE_SCOPE = previousScope;
        socketBoundary.controls.clear();
    });

    async function arrangeFocusedHomeA(fixtureSuffix = '', options: Readonly<{
        applyConnectionManager?: boolean;
        recoverySecret?: string;
        beforeActivateHome?: (home: Awaited<ReturnType<typeof profiles.adoptHomeProfile>>) => Promise<void>;
    }> = {}) {
        const normalizedSuffix = fixtureSuffix ? `_${fixtureSuffix.replace(/-/g, '_')}` : '';
        const urlSuffix = fixtureSuffix ? `-${fixtureSuffix}` : '';
        const homeA = await profiles.adoptHomeProfile({
            descriptor: {
                v: 1,
                homeServerIdentityId: `srv_home_a${normalizedSuffix}`,
                canonicalServerUrl: `https://home-a${urlSuffix}.example.test`,
                revision: 1,
                endpoints: [{ kind: 'https', url: `https://home-a${urlSuffix}.example.test` }],
            },
            source: 'manual',
            preserveUserLabel: true,
        });
        await options.beforeActivateHome?.(homeA);
        const homeAScopeId = profiles.resolveServerProfileScopeId(homeA);
        const homeAToken = tokenFor('account-a');
        const credentials = options.recoverySecret ? { token: homeAToken, secret: options.recoverySecret } : { token: homeAToken };
        await expect(TokenStorage.setCredentialsForServerUrl(
            homeA.serverUrl,
            { serverId: homeAScopeId },
            credentials,
        )).resolves.toBe(true);
        await profiles.setActiveServerId(homeAScopeId, { scope: 'device' });
        await profiles.setActiveServerId(homeAScopeId, { scope: 'tab' });
        await selectHomeView({
            version: 1,
            activeTargetKind: 'server',
            activeTargetId: homeAScopeId,
            groups: [{ id: `home-a-group${urlSuffix}`, name: 'Home A', serverIds: [homeAScopeId] }],
        });
        if (options.applyConnectionManager) {
            // Descriptor-backed foreground HTTP needs the transport publication
            // the real connection owner establishes before Sync bootstrap.
            const { syncSwitchServer } = await import('@/sync/sync');
            const { restoreConnectionToActiveServer } = await import('@/sync/runtime/orchestration/connectionManager');
            await syncSwitchServer(null);
            await restoreConnectionToActiveServer(credentials);
        } else {
            await sync!.switchServer({ token: homeAToken });
            // Hook-only creation journeys drive the applied-scope producer;
            // foreground admission journeys also require its HTTP transport.
            const { publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
            publishAppliedActiveServerSnapshot(profiles.getActiveServerSnapshot());
        }
        return { profiles, homeA, homeAScopeId, homeAToken, credentials };
    }

    async function createDraftSurfaceCoreHttpBoundary() {
        const { profileDefaults } = await import('@/sync/domains/profiles/profile');
        const { createPlainProjectAccountRowListFixture } = await import('@/dev/testkit/fixtures/projectAccountRows');
        return (path: string): Response | null => {
            if (path === '/v1/account/profile') return Response.json({ ...profileDefaults, id: 'account-a' });
            if (path === '/v1/account/project-rows/list') return Response.json(createPlainProjectAccountRowListFixture());
            if (path === '/v2/cursor') return Response.json({ cursor: 0 });
            if (path === '/v2/changes') return Response.json({ changes: [], nextCursor: 0 });
            if (path === '/v2/sessions' || path === '/v2/sessions/active') return Response.json({ sessions: [], nextCursor: null, hasNext: false });
            if (path === '/v1/artifacts') return Response.json([]);
            if (path === '/v1/friends') return Response.json({ friends: [] });
            if (path === '/v1/kv') return Response.json({ items: [] });
            return null;
        };
    }

    /** Save as a foreground editor does: it prepares the Account's draft storage, which a starting connection can postpone. */
    async function saveForegroundDraft(scope: Readonly<{ serverId: string; accountId: string }>, address: Readonly<{ kind: 'newSession'; draftId: string }>) {
        const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        const { flushSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        await vi.waitFor(async () => {
            const lifetime = captureActiveServerAccountScopeLifetime();
            if (!lifetime) throw new Error('Expected the active Account');
            await sync!.prepareSessionDraftSurface(lifetime, [address]);
            expect(await flushSessionDraft({ scope, address })).toMatchObject({ status: 'clean' });
        });
    }

    async function renderProductionCreateCaller(params: Readonly<{
        activeServerId: string;
        accountId?: string;
        targetServerId?: string;
        draftId?: string;
        mountTemporaryController?: boolean;
        authoringOriginAtBirth?: boolean;
        projectContext?: NonNullable<Parameters<typeof useNewSessionScreenModel>[0]>['projectContext'];
        managedInputRuntime?: import('@/sync/domains/state/storageTypes').Machine['managedInputRuntime'];
    }>) {
        const { createHydratedPlainMachineFixture, createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const { storage } = await import('@/sync/domains/state/storageStore');
        storage.getState().activateProfileScope({ serverId: params.activeServerId, accountId: params.accountId ?? 'account-a' });
        await storage.getState().activateSettingsScope({ serverId: params.activeServerId, accountId: params.accountId ?? 'account-a' });
        storage.getState().applySettings(storage.getState().settings, 1);
        if (params.targetServerId) {
            const machine = createMachineFixture({
                id: 'machine-b',
                ...(params.managedInputRuntime ? { managedInputRuntime: params.managedInputRuntime } : {}),
                ...(params.authoringOriginAtBirth ? { operationProtocolCapabilities: {
                    sessionSpawnAuthoringOrigin: { protocolVersions: [1] },
                }, operationProtocolCapabilitiesRevision: 1 } : {}),
                activeAt: Date.now(),
                metadata: {
                    host: 'home-b-machine',
                    platform: 'linux',
                    happyCliVersion: '0.0.0-test',
                    happyHomeDir: '/workspace/.happy',
                    homeDir: '/workspace',
                },
            });
            const targetProfile = profiles.getServerProfileById(params.targetServerId);
            if (!targetProfile) throw new Error('Creation fixture has no target Home profile');
            const targetCredentials = await TokenStorage.getCredentialsForServerUrl(targetProfile.serverUrl, { serverId: params.targetServerId });
            if (!targetCredentials) throw new Error('Creation fixture has no target Home credentials');
            const { parseToken } = await import('@/utils/auth/parseToken');
            const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
            const account = await captureLazyActionAccountContext(params.targetServerId);
            onTestFinished(account.dispose);
            const { accountMode } = await account.resolveAccountEncryption();
            const boundary = await createSessionCreationActionHttpBoundary({
                account, machineId: machine.id, machine, tokenEpoch: 1,
                readWorkspaceSyncSource: sourceId => workspaceSyncSources.get(sourceId),
                custodian: { accountId: account.accountId, displayName: 'Machine owner' },
                prepareSessionSpawnNewInput: createPrepareSessionSpawnInput({ token: account.credentials.token, sessionId: '', mode: accountMode, ctx: null },
                    { serverId: targetProfile.serverIdentityId!, serverHttpBaseUrl: targetProfile.serverUrl }, {
                        spawnConnectedServicesList: (input, context) => listSpawnConnectedServicesForActions({ ...input, signal: context?.signal }),
                    }),
                sessionSpawnNew: async ({ admittedInput, context }) => {
                    if (!admittedInput) throw new Error('Expected admitted Session creation input');
                    const received = boundary.requests.find(request => request.remote.requestId === context?.actionRequestId);
                    if (!received) throw new Error('Expected the actual receiving HTTP request');
                    const requestHeaders = received.remote.requestHeaders;
                    sessionCreationEffects.push({ serverUrl: targetProfile.serverUrl,
                        token: requestHeaders.get('authorization')?.replace(/^Bearer /, '') ?? '', input: admittedInput, requestHeaders });
                    return socketBoundary.result ?? { type: 'error', code: 'spawn_failed', retryable: false };
                },
            });
            sessionCreationHttpBoundaries.set(new URL(targetProfile.serverUrl).origin, boundary);
            const machines = [createHydratedPlainMachineFixture({ id: machine.id, accountId: parseToken(targetCredentials.token),
                machine: boundary.machineProjection })];
            machineHttpSnapshots.set(new URL(targetProfile.serverUrl).origin, machines);
            storage.getState().applyMachines(machines, true, { sourceServerId: params.targetServerId });
        }
        const draftId = params.draftId ?? crypto.randomUUID();
        const activeProfile = profiles.getServerProfileById(params.activeServerId);
        if (!activeProfile) throw new Error('Creation fixture has no active Home profile');
        const credentials = await TokenStorage.getCredentialsForServerUrl(activeProfile.serverUrl, { serverId: params.activeServerId });
        if (!credentials) throw new Error('Creation fixture has no active Home credentials');
        return await renderHook(() => {
            const model = useNewSessionScreenModel({ draftId: params.draftId ?? draftId, projectContext: params.projectContext });
            // Mount the same controller and imperative handoff as the launch
            // surface; this fixture omits presentation, not preparation logic.
            if (params.mountTemporaryController) {
                if (!model.temporaryComputerLaunch) throw new Error('Missing production temporary launch input');
                const controller = useTemporaryComputerLaunch(model.temporaryComputerLaunch.input);
                React.useImperativeHandle(model.temporaryComputerLaunch.controlRef, () => controller, [controller]);
            }
            return model;
        }, {
            wrapper: ({ children }) => React.createElement(InjectedAuthProvider, { credentials, children }),
        });
    }

    function readProductionCreateAction(model: ReturnType<Awaited<ReturnType<typeof renderProductionCreateCaller>>['getCurrent']>) {
        return model.variant === 'simple'
            ? model.simpleProps.handleCreateSession
            : model.wizardProps.footer.handleCreateSession;
    }

    /** Why a start failed is said on the line above the composer that still holds the text, not in a dialog. */
    function readStartFailure(model: ReturnType<Awaited<ReturnType<typeof renderProductionCreateCaller>>['getCurrent']>) {
        const line = (model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer).connectionStatus;
        const details = [line?.action, line?.secondaryAction].find(action => action?.label === 'approvals.technicalDetails');
        return details ? line : null;
    }

    let homeA!: ServerProfile;
    let homeB!: ServerProfile;
    let homeAScopeId = '';
    let homeBScopeId = '';
    let homeAToken = '';
    let homeBToken = '';

    async function arrangeHomeB() {
        const { adoptHomeProfileWithCredentials } = await import('@/sync/domains/server/adoptHomeProfile');
        homeBToken = tokenFor('account-b');

        homeB = await adoptHomeProfileWithCredentials({
                descriptor: {
                    v: 1,
                    homeServerIdentityId: 'srv_home_b',
                    canonicalServerUrl: 'https://home-b.example.test',
                    revision: 1,
                    endpoints: [{ kind: 'https', url: 'https://home-b.example.test' }],
                },
                source: 'account-directory',
                preserveUserLabel: true,
                credentials: { token: homeBToken },
        });
        homeBScopeId = profiles.resolveServerProfileScopeId(homeB);
    }

    it('reveals the cold /new loading rows when its exact draft read is pending and Home becomes unavailable', async () => {
        const draftId = '00000000-0000-4000-8000-000000000920';
        const heldRead = createDeferred<void>();
        const heldList = createDeferred<void>();
        const requestedDraft = createDeferred<unknown>();
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        const features = createRootLayoutFeaturesResponse({ features: { sessions: { drafts: { enabled: true } } } });
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v1/features' || path === '/v1/features/authenticated') return Response.json({ ...features,
                capabilities: { ...features.capabilities,
                    serverIdentity: { serverIdentityId: profiles.getActiveServerSnapshot().serverId } } });
            if (path === '/v2/account/session-drafts/list') { await heldList.promise; return Response.json({ items: [] }); }
            if (path === '/v2/account/session-drafts/read') {
                requestedDraft.resolve(JSON.parse(String(init?.body)).address);
                await heldRead.promise;
                return Response.json({ status: 'absent' });
            }
            return coreHttp(path);
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('cold-new-session', { applyConnectionManager: true }));
        routeBoundary.params = { draftId };
        const { default: NewSessionRoute } = await import('@/app/(app)/new/index');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const { finishLaunchCurtain, holdLaunchCurtain, useLaunchCurtainState } = await import('@/boot/launchCurtain');
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { readHomeShownUnavailable } = await import('@/components/navigation/connectionStatus/HomeReachabilityGate');
        const { publishAppliedActiveServerRuntimeAvailability } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
        publishAppliedActiveServerRuntimeAvailability(true);
        storage.setState({ endpointStatus: 'online', endpointReason: null, socketStatus: 'connected', syncError: null });

        // The HTML poster initializes the real curtain in this otherwise DOM-free fixture.
        const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
        vi.stubGlobal('document', { documentElement: { classList: { contains: (name: string) => name === 'launch-planet' } } });
        const releaseShell = holdLaunchCurtain();
        if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
        else Reflect.deleteProperty(globalThis, 'document');

        function CurtainProbe() {
            return React.createElement('CurtainProbe', { state: useLaunchCurtainState() });
        }
        const screen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}>
            <NewSessionRoute />
            <CurtainProbe />
        </InjectedAuthProvider>);
        const curtain = () => screen.root.findByType('CurtainProbe').props.state;
        try {
            expect(curtain()).toBe('up');
            await expect(requestedDraft.promise).resolves.toEqual({ kind: 'newSession', draftId });
            expect(readHomeShownUnavailable(homeAScopeId)).toBe(false);
            expect(screen.findHostByTestId('workspace-destination-body-loading')).not.toBeNull();
            expect(screen.root.findAllByType(AgentInput)).toHaveLength(0);
            releaseShell();
            await flushHookEffects({ frames: 2, cycles: 1 });
            expect(curtain()).toBe('up');

            await act(async () => {
                storage.setState({ endpointStatus: 'offline', endpointReason: null, socketStatus: 'disconnected' });
            });
            expect(readHomeShownUnavailable(homeAScopeId)).toBe(true);
            await flushHookEffects({ frames: 2, cycles: 1 });
            expect(curtain()).toBe('leaving');
            await act(async () => { finishLaunchCurtain(); });
            expect(curtain()).toBe('gone');
            expect(screen.findHostByTestId('workspace-destination-body-loading')).not.toBeNull();
            expect(screen.root.findAllByType(AgentInput)).toHaveLength(0);

            await act(async () => {
                storage.setState({ endpointStatus: 'online', endpointReason: null, socketStatus: 'connected', syncError: null });
                heldRead.resolve();
            });
            await vi.waitFor(() => expect(screen.root.findAllByType(AgentInput)).toHaveLength(1));
            expect(screen.findHostByTestId('workspace-destination-body-loading')).toBeNull();
            expect(curtain()).toBe('gone');
        } finally {
            releaseShell();
            heldRead.resolve();
            heldList.resolve();
            await screen.unmount();
            finishLaunchCurtain();
        }
    });

    it('opens an answering-client authoring seed on its exact target instead of a remembered directory', async () => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = url => coreHttp(new URL(url).pathname);
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('answering-client-authoring'));
        const { storage } = await import('@/sync/domains/state/storage');
        const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { openSessionAuthoringDraft } = await import('@/sync/ops/actions/sessionAuthoringOpenAction');
        const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const machines = ['remembered-machine', 'machine-b'].map(id => createMachineFixture({ id }));
        machineHttpSnapshots.set(new URL(homeA.serverUrl).origin, machines);
        storage.getState().applyMachines(machines, true, { sourceServerId: homeAScopeId });
        storage.getState().applySettingsLocal({ recentMachinePaths: [{ machineId: 'remembered-machine', path: '/retained/other-project' }] });
        const opened = await openSessionAuthoringDraft({ input: { seed: { prompt: 'Inspect this checkout',
            placement: { kind: 'exactTarget', serverId: homeAScopeId, machineId: 'machine-b', directory: '/requested/checkout' },
        } }, context: { surface: 'cli', serverId: homeAScopeId, runtimeAccountId: 'account-a' } });
        expect(opened.kind).toBe('opened');
        if (opened.kind !== 'opened') throw new Error('Authoring did not open');
        const route = routeBoundary.push.mock.calls.at(-1)?.[0] as { params: Record<string, string> };
        expect(route.params.draftId).toBe(opened.draftId);
        routeBoundary.params = route.params;
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId: route.params.draftId });
        try {
            const model = hook.getCurrent();
            const machine = model.variant === 'wizard' ? model.wizardProps.machine : model.simpleProps;
            expect(machine).toMatchObject({ selectedMachineId: 'machine-b', selectedPath: '/requested/checkout' });
            expect(readNewSessionDraftFromRepository({ scope: { serverId: homeAScopeId, accountId: 'account-a' }, draftId: opened.draftId }))
                .toMatchObject({ selectedMachineId: 'machine-b', selectedPath: '/requested/checkout', input: 'Inspect this checkout' });
            expect(sessionSpawnCalls()).toEqual([]);
        } finally { await hook.unmount(); }
    });

    it('offers a controller copy for an attached SSH Project through Where', async () => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = url => coreHttp(new URL(url).pathname);
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('managed-project-controller-copy'));
        const { storage } = await import('@/sync/domains/state/storage');
        const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const { seedNewSessionDraftV1 } = await import('../newSessionDraftSeed');
        const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const controller = createMachineFixture({ id: 'controller', activeAt: Date.now() });
        const target = { serverId: homeAScopeId, machineId: controller.id };
        const workspace = {
            v: 2 as const, kind: 'managed' as const, serverId: homeAScopeId,
            workspaceId: 'ssh-project-checkout', managedId: 'ssh-guest', rootPath: '/guest/project',
            controller: { machineId: controller.id, installationId: 'controller-installation' },
        };
        machineHttpSnapshots.set(new URL(homeA.serverUrl).origin, [controller]);
        storage.getState().applyMachines([controller], true, { sourceServerId: homeAScopeId });
        storage.getState().applySettingsLocal({ useEnhancedSessionWizard: false });
        const draftId = seedNewSessionDraftV1({ scope, seed: {
            placement: { kind: 'exactTarget', ...target, directory: workspace.rootPath },
            origin: { kind: 'project', purpose: 'session', accountId: scope.accountId, workspace, page: 'overview' },
        } });
        routeBoundary.params = { draftId };
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId });
        try {
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected the simple composer');
            const renderPicker = model.simpleProps.machinePopover?.renderContent;
            if (typeof renderPicker !== 'function') throw new Error('Expected the production Where picker');
            const requestClose = vi.fn();
            const screen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}>
                {renderPicker({ requestClose, maxHeight: 420 })}
            </InjectedAuthProvider>);
            try {
                await screen.pressByTestIdAsync('new-session-machine-managed-project-copy');
                expect(requestClose).toHaveBeenCalled();
                await vi.waitFor(() => expect(readNewSessionDraftFromRepository({ scope, draftId })?.sessionPlacement).toEqual({
                    kind: 'machine', target, projectFilesSource: { kind: 'managed', workspace },
                    projectFiles: { kind: 'copy_once' },
                }));
            } finally {
                await screen.unmount();
            }
        } finally {
            await hook.unmount();
        }
    });

    it.each(['offline', 'absent'] as const)('reopens a seeded authoring draft on its persisted exact placement when the Machine is %s', async (availability) => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = url => coreHttp(new URL(url).pathname);
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA(`reopened-authoring-${availability}`));
        const { storage } = await import('@/sync/domains/state/storage');
        const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { resetSessionDraftRepositoryForTests } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { openSessionAuthoringDraft } = await import('@/sync/ops/actions/sessionAuthoringOpenAction');
        const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const remembered = createMachineFixture({ id: 'remembered-machine', activeAt: Date.now(), metadata: { homeDir: '/other/home' } });
        const target = createMachineFixture({ id: 'd4ac', activeAt: Date.now(), metadata: { homeDir: '/home/happier' } });
        const publishMachines = (machines: Machine[]) => {
            machineHttpSnapshots.set(new URL(homeA.serverUrl).origin, machines);
            storage.getState().applyMachines(machines, true, { sourceServerId: homeAScopeId });
        };
        publishMachines([remembered, target]);
        storage.getState().applySettingsLocal({ recentMachinePaths: [{ machineId: remembered.id, path: '/other/checkout' }] });
        const opened = await openSessionAuthoringDraft({ input: { seed: {
            prompt: 'Help me set up this checkout for Happier.',
            placement: { kind: 'exactTarget', serverId: homeAScopeId, machineId: target.id, directory: '/home/happier/d-dd-ky' },
        } }, context: { surface: 'cli', serverId: homeAScopeId, runtimeAccountId: scope.accountId } });
        if (opened.kind !== 'opened') throw new Error('Authoring did not open');
        const route = routeBoundary.push.mock.calls.at(-1)?.[0] as { params: Record<string, string> };
        expect(route.params.draftId).toBe(opened.draftId);
        routeBoundary.params = route.params;
        const initial = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId: opened.draftId });
        try {
            const model = initial.getCurrent();
            expect(model.variant === 'wizard' ? model.wizardProps.machine : model.simpleProps)
                .toMatchObject({ selectedMachineId: target.id, selectedPath: '/home/happier/d-dd-ky' });
        } finally { await initial.unmount(); }
        publishMachines(availability === 'absent' ? [remembered]
            : [remembered, { ...target, active: false, activeAt: Date.now() - 10 * 60_000 }]);
        if (availability === 'offline') {
            const { recordMachineRequestFailed } = await import('@/sync/domains/machines/reachability/machineReachability');
            recordMachineRequestFailed({ ...scope, machineId: target.id });
        }
        resetSessionDraftRepositoryForTests();
        // A saved /new?draftId= entrance has no one-shot placement or temp-data carrier.
        routeBoundary.params = { draftId: opened.draftId };
        const reopened = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId: opened.draftId });
        try {
            const model = reopened.getCurrent();
            expect(model.variant === 'wizard' ? model.wizardProps.machine : model.simpleProps)
                .toMatchObject({ selectedMachineId: target.id, selectedPath: '/home/happier/d-dd-ky' });
            expect(readNewSessionDraftFromRepository({ scope, draftId: opened.draftId }))
                .toMatchObject({ selectedMachineId: target.id, selectedPath: '/home/happier/d-dd-ky',
                    executionTarget: { kind: 'machine', target: { serverId: homeAScopeId, machineId: target.id } } });
            await act(async () => {
                const { recordMachineRequestSucceeded } = await import('@/sync/domains/machines/reachability/machineReachability');
                recordMachineRequestSucceeded({ ...scope, machineId: target.id });
                publishMachines([remembered, target]);
            });
            const reconnected = reopened.getCurrent();
            expect(reconnected.variant === 'wizard' ? reconnected.wizardProps.machine : reconnected.simpleProps)
                .toMatchObject({ selectedMachineId: target.id, selectedPath: '/home/happier/d-dd-ky' });
            expect(sessionSpawnCalls()).toEqual([]);
        } finally { await reopened.unmount(); }
    });

    it.each(['send', 'route-send', 'manual-send', 'use', 'cancel', 'cancel-start', 'start-refused', 'start-refused-then-unreachable', 'start-refused-then-stopped', 'start-refused-then-sleeping', 'prewarm-send', 'prewarm-response-lost', 'home-handed-back'] as const)('continues a managed Machine receipt through the real composer (%s)', async intent => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('FIX30-COMPOSER-START', { applyConnectionManager: true }));
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { createMachineFixture, flushHookEffects } = await import('@/dev/testkit');
        const { createManagedMachineSelectionDraft } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
        const { ManagedMachineReadSnapshotV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachineV1');
        const { createDefaultCollectionSpaceV1 } = await import('@happier-dev/protocol/collections/spaces/collectionSpacesV1');
        const { SessionOrganizationSnapshotResponseSchema } = await import('@happier-dev/protocol/sessions/organization/snapshot');
        const { seedNewSessionDraftV1 } = await import('../newSessionDraftSeed');
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const spaceMembership = { spaceId: 'managed-captured-space', spaceSettingsTarget: scope };
        const catalog = { v: 1 as const, spaces: [{ ...createDefaultCollectionSpaceV1('sessionWork'),
            id: spaceMembership.spaceId, membership: { mode: 'manual_only' as const, tags: [{ ...scope, tagId: 'managed-space-tag' }] } }] };
        accountHttpSettings = { collectionSpacesV1: catalog };
        storage.getState().applySettingsLocal({ collectionSpacesV1: catalog });
        const draftId = seedNewSessionDraftV1({ scope, seed: { spaceMembership } });
        if (!draftId) throw new Error('Expected captured managed draft');
        const seeded = readNewSessionDraftFromRepository({ scope, draftId });
        if (!seeded) throw new Error('Expected retained managed draft');
        writeNewSessionDraftToRepository({ scope, draftId,
            draft: { ...seeded, organizationPlacement: { folderId: null, tagIds: ['ordinary-managed-label'] },
                ...(intent === 'home-handed-back' ? { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.opencode', localId: 'opencode' } } } : {}) } });
        const organization = SessionOrganizationSnapshotResponseSchema.parse({ snapshot: {
            schemaVersion: 1, version: 1, pins: [], folders: [], folderAssignments: [], orderEntries: [], labels: [], tagAssignments: [],
            tags: [{ tagId: 'managed-space-tag', tagKey: 'managed-space-tag', sortKey: null,
                display: { t: 'plain', v: { kind: 'space_membership', ...spaceMembership } }, archivedAt: null, createdAt: 1, updatedAt: 1 },
            { tagId: 'ordinary-managed-label', tagKey: 'ordinary-managed-label', sortKey: null,
                display: { t: 'plain', v: { label: 'Ordinary label' } }, archivedAt: null, createdAt: 1, updatedAt: 1 }],
        } });
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        const joined = createDeferred<void>();
        const acquisitions: unknown[] = [];
        const losesPrewarmResponse = intent === 'prewarm-response-lost';
        const prewarms = intent === 'prewarm-send' || losesPrewarmResponse;
        let acquireRequestId: string | undefined;
        const recoveryRequestIds: string[] = [];
        const controller = { machineId: 'machine-b', installationId: 'test-installation' };
        const acquireHttp = await createExternalActionAccountHttpBoundary({
            serverUrl: homeA.serverUrl, serverIdentityId: homeA.serverIdentityId!, accountId: 'account-a',
            machineId: controller.machineId, actionId: 'machines.managed.acquire', tokenEpoch: 1,
            execute: (input, context) => {
                acquisitions.push(input);
                acquireRequestId = context.requestId;
                return { managedId: 'FIX30-paid' };
            },
        });
        const selection = createManagedMachineSelectionDraft({
            enrollmentIdentity: { kind: 'dedicatedDaemonUser', username: 'happier', serviceMode: 'user', role: 'server', adminAccessAtCreation: 'none' },
            selection: { kind: 'one-off', homeId: homeA.serverIdentityId!, controller,
                launch: { provider: { pluginId: 'custom.compute', localId: 'native' }, schemaVersion: 1, name: 'FIX30 guest', choices: {} },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
            receipt: { controller, launch: { provider: { pluginId: 'custom.compute', localId: 'native' }, schemaVersion: 1, name: 'FIX30 guest', choices: {} },
                optionStatus: 'current', prerequisites: [], billing: { location: 'cloud', stoppedBilling: 'billed' },
                retentionCapabilities: { supportedIntents: ['delete'] }, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
            archiveEffect: 'keep',
        });
        const guest = createMachineFixture({ id: 'FIX30-guest', activeAt: Date.now(), metadata: {
            ...createMachineFixture().metadata!, homeDir: '/guest', host: 'FIX30-guest',
        } });
        const spawned: unknown[] = [];
        const spawnHttp = await createExternalActionAccountHttpBoundary({
            serverUrl: homeA.serverUrl, serverIdentityId: homeA.serverIdentityId!, accountId: 'account-a',
            machineId: guest.id, installationId: 'FIX30-guest-installation', actionId: 'session.spawn_new', tokenEpoch: 1,
            requesterInvocation: 'optional',
            execute: input => {
                spawned.push(input);
                if (intent.startsWith('start-refused') && spawned.length <= 2) return { type: 'error', code: 'target_unavailable', retryable: false };
                return { type: 'success', disposition: 'created', sessionId: 'FIX30-session',
                    executionTarget: { serverId: homeA.serverIdentityId, machineId: guest.id },
                    organizationPlacement: { sectionId: null, tagIds: [] }, initialInput: { status: 'accepted', localId: 'FIX30-input' } };
            },
        });
        const guestRow = { ...createPlainMachineRowFixture({ id: guest.id, accountId: 'account-a', machine: guest }),
            installationId: spawnHttp.machine.installationId, installationPublicKey: spawnHttp.machine.installationPublicKey };
        // The Home made this one, and the computer handed its Start back: this app sends it.
        const handedBack = intent === 'home-handed-back';
        let managed = ManagedMachineReadSnapshotV1Schema.parse({ id: 'FIX30-paid', homeId: homeA.serverIdentityId, controller,
            ...(handedBack ? { homeCreation: { errorCode: 'target_unavailable' } } : {}),
            custodianAccountId: 'account-a', launch: selection.receipt.launch, allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: {} },
            creationState: 'active', enrolledMachineId: guest.id, desired: 'start', desiredWhen: 'now', intentRevision: 1,
            observation: { observedAt: Date.now(), availability: 'present', power: 'running', storage: 'retained' },
            retention: selection.receipt.retention, wakeOnAcceptedMessage: false });
        sessionHttpBoundary = async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v2/session-organization') return Response.json(organization);
            if (path === '/v2/sessions/lookup-by-tags') return Response.json({ sessions: [] });
            if (path.startsWith('/v1/actions/machines.managed.acquire')) {
                const response = await acquireHttp.handle(new URL(url), init);
                if (losesPrewarmResponse && path === '/v1/actions/machines.managed.acquire' && acquisitions.length === 1) {
                    return new Response(null, { status: 502 });
                }
                return response;
            }
            if (path.startsWith('/v1/actions/session.spawn_new')) {
                return await spawnHttp.handle(new URL(url), init);
            }
            if (path === managedMachineActionEndpointPathV1('machines.managed.get')) {
                const target = JSON.parse(String(init?.body));
                if (typeof target.creationRequestId === 'string') {
                    recoveryRequestIds.push(target.creationRequestId);
                    expect(target.creationRequestId).toBe(acquireRequestId);
                }
                await joined.promise;
                return Response.json(managed);
            }
            if (path === managedMachineActionEndpointPathV1('machines.managed.list')) {
                return Response.json(ManagedMachineActionOutputSchemasV1['machines.managed.list'].parse({ machines: [managed] }));
            }
            if (path === '/v1/machines') return Response.json((machineHttpSnapshots.get(new URL(url).origin) ?? [])
                .map(machine => machine.id === controller.machineId ? acquireHttp.machine
                    : machine.id === guest.id ? guestRow : createPlainMachineRowFixture({ id: machine.id, accountId: 'account-a', machine })));
            if (path === `/v1/machines/${guest.id}`) return Response.json({ machine: guestRow });
            if (path === '/v1/machines/read-batch' && init?.method === 'POST') {
                return createMachineReadBatchResponseFixture(init.body, id => {
                    if (id === controller.machineId) return acquireHttp.machine;
                    const machine = machineHttpSnapshots.get(new URL(url).origin)?.find(row => row.id === id);
                    if (machine?.id === guest.id) return guestRow;
                    return machine ? createPlainMachineRowFixture({ id, accountId: 'account-a', machine }) : null;
                });
            }
            if (path === `/v1/machines/${guest.id}/access`) {
                const custodian = { accountId: 'account-a', displayName: 'Account A' };
                return Response.json({ machineId: guest.id, custodian, canManage: true, grants: [], ownDirectGrant: false, ownAccessSources: [],
                    access: { custodian, role: 'manage', resourceMode: 'plain', accessState: 'ready' } });
            }
            return coreHttp(path) ?? createEmptyAccountBootstrapHttpResponse(path, init);
        };
        await storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applySettingsLocal({ useEnhancedSessionWizard: false });
        routeBoundary.params = { spawnServerId: homeAScopeId, ...(handedBack ? {} : { directory: '/workspace/project' }) };
        let hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeAScopeId, draftId });
        const refusesStart = intent.startsWith('start-refused');
        try {
            await act(async () => {
                const origin = new URL(homeA.serverUrl).origin;
                // This person has no computer of their own, so none has described its folders or Agents yet.
                const machines = handedBack ? [] : (machineHttpSnapshots.get(origin) ?? []).map(machine => ({ ...machine, installationId: controller.installationId }));
                machineHttpSnapshots.set(origin, machines);
                storage.getState().applyMachines(machines, true, { sourceServerId: homeAScopeId });
            });
            const { getConnectedAccountCatalogValue } = await import('@/sync/store/settings/connectedAccountCatalogSnapshot');
            await vi.waitFor(() => expect(getConnectedAccountCatalogValue({ serverId: homeAScopeId, accountId: 'account-a' }, 'purposes')).toMatchObject({ status: 'ready', stale: false }));
            await flushHookEffects();
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected the real simple composer');
            const renderPicker = model.simpleProps.machinePopover?.renderContent;
            if (typeof renderPicker !== 'function') throw new Error('Expected the production Machine picker');
            const { NewSessionMachineSelectionContent } = await import('../components/NewSessionMachineSelectionContent');
            const pickerScreen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}>
                {renderPicker({ requestClose() {}, maxHeight: 420 })}
            </InjectedAuthProvider>);
            try {
                const picker = () => pickerScreen.root.findByType(NewSessionMachineSelectionContent);
                // The receipt starts the session only while the composer holds a drafted prompt (58d receipt, Q2).
                expect(picker().props.managedMachineStartsSession?.()).toBe(false);
                await act(async () => { model.simpleProps.setSessionPrompt('FIX30 drafted work'); });
                expect(picker().props.managedMachineStartsSession?.()).toBe(true);
                socketBoundary.emits.mockClear();
                socketBoundary.fetches.mockClear();
                await act(async () => {
                    if (intent === 'route-send') {
                        const { setNewSessionPickerReturnParams } = await import('../navigation/setNewSessionPickerReturnParams');
                        setNewSessionPickerReturnParams({
                            navigation: { getState: () => ({ index: 1, routes: [
                                { key: 'composer', name: '(app)/new/index' }, { key: 'picker', name: '(app)/new/pick/machine' },
                            ] }), dispatch: event => { routeBoundary.params = { ...routeBoundary.params, ...event.payload.params }; } },
                            router: { replace: routeBoundary.replace }, currentParams: routeBoundary.params,
                            routeParams: { machineId: undefined, spawnServerId: homeAScopeId },
                            managedMachineSelection: selection, managedMachineUseOptions: { send: true },
                        });
                    } else {
                        picker().props.onSelectManagedMachine?.(selection, prewarms ? { prewarmAccountId: 'account-a' }
                            : intent === 'send' || intent === 'cancel-start' || refusesStart ? { send: true } : undefined);
                        if (intent === 'cancel') hook.getCurrent().managedMachineDraft?.cancel?.();
                    }
                });
            } finally { await pickerScreen.unmount(); }
            if (intent === 'route-send') await hook.rerender();
            await flushHookEffects();
            if (intent === 'manual-send' || handedBack) await act(async () => { void readProductionCreateAction(hook.getCurrent())(); });
            if (intent === 'use' || intent === 'cancel') {
                expect(acquisitions).toEqual([]);
                expect(spawned).toEqual([]);
                expect(model.simpleProps.promptStore.getPrompt()).toBe('FIX30 drafted work');
                expect(hook.getCurrent().managedMachineDraft?.selection).toEqual(selection);
                const selectedComposer = hook.getCurrent();
                if (selectedComposer.variant !== 'simple') throw new Error('Expected the real simple composer');
                if (intent === 'use') expect(selectedComposer.simpleProps.machineName).toBe('FIX30 guest');
                return;
            }
            await vi.waitFor(() => {
                const current = hook.getCurrent();
                expect(acquisitions.length, JSON.stringify({
                    progress: current.managedMachineDraft?.progress,
                    composer: current.variant === 'simple' ? current.simpleProps.connectionStatus : null,
                    alerts: modalBoundary.alert.mock.calls, exceptions: observabilityBoundary.capture.mock.calls.map(([error]) => error instanceof Error ? error.stack : error),
                    requests: socketBoundary.fetches.mock.calls,
                })).toBe(1);
            });
            if (prewarms) {
                expect(acquisitions[0]).not.toHaveProperty('agentStart');
                expect(hook.getCurrent().managedMachineDraft?.acquisition ?? null).toBeNull();
                if (losesPrewarmResponse) await vi.waitFor(() => {
                    expect(hook.getCurrent().managedMachineDraft?.progress).toMatchObject({ kind: 'failed', code: 'outcome_unknown' });
                });
                await act(async () => { void readProductionCreateAction(hook.getCurrent())(); });
            } else {
                expect(acquisitions[0]).toMatchObject({ agentStart: { initialInput: { text: 'FIX30 drafted work' },
                    organizationPlacement: { folderId: null, tagIds: ['ordinary-managed-label', 'managed-space-tag'] } } });
            }
            expect(hook.getCurrent().managedMachineDraft?.selection).toEqual(selection);
            expect(spawned).toEqual([]);
            expect(model.simpleProps.promptStore.getPrompt()).toBe('FIX30 drafted work');
            if (intent === 'cancel-start') {
                await act(async () => { hook.getCurrent().managedMachineDraft?.cancel?.(); joined.resolve(); });
                await flushHookEffects();
                expect(spawned).toEqual([]);
                expect(model.simpleProps.promptStore.getPrompt()).toBe('FIX30 drafted work');
                return;
            }
            const listGuest = () => act(async () => {
                machineHttpSnapshots.set(new URL(homeA.serverUrl).origin, [guest]);
                await sync.refreshMachinesThrottled({ staleMs: 0 });
            });
            // A computer that was just made has no Agent yet; its Start installs it.
            if (handedBack) socketBoundary.uninstalledAgentId = 'opencode';
            await listGuest();
            await act(async () => { joined.resolve(); });
            await vi.waitFor(() => expect(spawned, JSON.stringify({
                progress: hook.getCurrent().managedMachineDraft?.progress,
                rpcMethods: socketBoundary.emits.mock.calls.map(([request]) => request.payload?.method),
                capabilityInvocations: socketBoundary.emits.mock.calls.filter(([request]) => request.payload?.method?.endsWith(':capabilities.invoke'))
                    .map(([request]) => request.payload.params),
                alerts: modalBoundary.alert.mock.calls, exceptions: observabilityBoundary.capture.mock.calls.map(([error]) => error instanceof Error ? error.stack : error),
                requests: socketBoundary.fetches.mock.calls,
            })).toHaveLength(1));
            expect(spawned[0]).toMatchObject({
                executionTarget: { serverId: homeA.serverIdentityId, machineId: guest.id }, initialInput: { text: 'FIX30 drafted work' },
                managedCreation: { homeId: homeA.serverIdentityId, managedId: managed.id },
                organizationPlacement: { sectionId: null, tagIds: ['ordinary-managed-label', 'managed-space-tag'] },
            });
            await flushHookEffects();
            if (refusesStart) {
                await vi.waitFor(() => expect(readStartFailure(hook.getCurrent())).not.toBeNull());
                if (intent !== 'start-refused') {
                    // Stopped or asleep through Happier, the Home knows it. Stopped at its Provider, it still believes that the
                    // computer runs, and only a start makes it look.
                    if (intent === 'start-refused-then-stopped') managed = { ...managed, desired: 'stop', observation: { ...managed.observation!, power: 'stopped' } };
                    if (intent === 'start-refused-then-sleeping') managed = { ...managed, desired: 'suspend', observation: { ...managed.observation!, power: 'suspended' } };
                    await hook.unmount();
                    guestRow.active = false;
                    guestRow.activeAt = 1;
                    hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeAScopeId, draftId });
                    machineHttpSnapshots.set(new URL(homeA.serverUrl).origin, [{ ...guest, active: false, activeAt: 1 }]);
                    await act(async () => { await sync.refreshMachinesThrottled({ staleMs: 0 }); });
                    // Its Agents can't be read, so the person agrees to the install once more.
                    modalBoundary.confirm.mockResolvedValueOnce(true);
                    await act(async () => { void readProductionCreateAction(hook.getCurrent())(); });
                    await vi.waitFor(() => expect(spawned).toHaveLength(2), { timeout: 5000 });
                    expect(spawned[1]).toMatchObject({ executionTarget: { machineId: guest.id } });
                    // The computer's own state is why it did not start, so that line leads.
                    await vi.waitFor(() => {
                        const model = hook.getCurrent();
                        expect((model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer).connectionStatus)
                            .toMatchObject({ recovery: 'machine' });
                    });
                    expect(modalBoundary.alert).not.toHaveBeenCalled();
                    expect(hook.getCurrent().managedMachineDraft?.progress).not.toMatchObject({ kind: 'ready' });
                    expect(acquisitions).toHaveLength(1);
                    return;
                }
                // Pressed again on the same page: the computer is already chosen and read.
                await act(async () => { void readProductionCreateAction(hook.getCurrent())(); });
                await vi.waitFor(() => expect(spawned).toHaveLength(2), { timeout: 5000 });
                await vi.waitFor(() => expect(readStartFailure(hook.getCurrent())).not.toBeNull());
                // The draft names its computer until a Session starts there or the person deletes it.
                expect(readNewSessionDraftFromRepository({ scope, draftId })?.managedMachineAcquisition).toMatchObject({ managedId: managed.id });
                await hook.unmount();
                const { resetSessionDraftRepositoryForTests } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
                resetSessionDraftRepositoryForTests();
                hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeAScopeId, draftId });
                await listGuest();
                act(() => { void readProductionCreateAction(hook.getCurrent())(); });
                // At once, before anything is asked: the card no longer speaks of the last start.
                expect(hook.getCurrent().managedMachineDraft?.progress).toMatchObject({ kind: 'acquiring', managedId: managed.id });
                await vi.waitFor(() => expect(spawned).toHaveLength(3), { timeout: 5000 });
                expect(spawned[2]).toMatchObject({ executionTarget: { machineId: guest.id } });
                expect(acquisitions).toHaveLength(1);
                return;
            }
            expect(acquisitions).toHaveLength(1);
            if (losesPrewarmResponse) {
                expect(acquireRequestId).toBeTruthy();
                expect(recoveryRequestIds).toEqual([acquireRequestId]);
            }
            expect(spawned).toHaveLength(1);
        } finally { joined.resolve(); await hook.unmount(); }
    });

    it('keeps the mounted embedded composer quiet across unrelated Machine and Session arrivals', async () => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = url => coreHttp(new URL(url).pathname);
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('composer-publication-locality', { applyConnectionManager: true }));
        const { storage } = await import('@/sync/domains/state/storage');
        const { createMachineFixture, createSessionFixture, flushHookEffects } = await import('@/dev/testkit');
        await storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applySettingsLocal({ useEnhancedSessionWizard: false, newSessionDraftEntryMode: 'alwaysFresh' });
        const machineMetadata = createMachineFixture().metadata!;
        const selected = createMachineFixture({ id: 'composer-selected', activeAt: Date.now(),
            metadata: { ...machineMetadata, displayName: 'Selected', homeDir: '/selected' } });
        let others = Array.from({ length: 127 }, (_, index) => createMachineFixture({ id: `composer-other-${index}`,
            metadata: { ...machineMetadata, displayName: `Other ${index}` } }));
        const publishMachines = () => {
            machineHttpSnapshots.set(new URL(homeA.serverUrl).origin, [selected, ...others]);
            storage.getState().applyMachines([selected, ...others], true, { sourceServerId: homeAScopeId });
        };
        publishMachines();
        const sessions = Array.from({ length: 1000 }, (_, index) => createSessionFixture({ id: `composer-session-${index}`,
            serverId: homeAScopeId, metadata: { machineId: others[0]!.id, path: `/other/${index}`, host: 'other' } }));
        storage.getState().applySessions(sessions);
        routeBoundary.params = { machineId: selected.id, directory: '/authored' };
        const { NewSessionScreen } = await import('../NewSessionScreen');
        const { NewSessionLaunchSurface } = await import('../components/NewSessionLaunchSurface');
        const { NewSessionComposerCard } = await import('../components/NewSessionComposerCard');
        const { SessionAuthoringComposer } = await import('@/components/sessions/authoring/SessionAuthoringComposer');
        const { NewSessionEmbeddedHostProvider } = await import('../navigation/newSessionHost');
        const { useNewSessionEmbeddedHostState } = await import('../navigation/useNewSessionEmbeddedHostState');
        const initialParams = { machineId: selected.id, directory: '/authored', spawnServerId: homeAScopeId };
        function EmbeddedComposerFixture() {
            const { host } = useNewSessionEmbeddedHostState(initialParams);
            return <NewSessionEmbeddedHostProvider host={host}><NewSessionScreen presentation="embedded" /></NewSessionEmbeddedHostProvider>;
        }
        const screen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}>
            <EmbeddedComposerFixture />
        </InjectedAuthProvider>);
        try {
            // Join the focus effect's existing refresh, so its selected-row
            // hydration is not confused with the unrelated-arrival window.
            await act(async () => { await sync.refreshMachinesThrottled({ staleMs: 15_000 }); });
            await flushHookEffects();
            expect(storage.getState().machineListByServerId[homeAScopeId]?.find(machine => machine.id === selected.id))
                .toMatchObject({ metadata: { displayName: 'Selected', homeDir: '/selected' }, availability: { kind: 'available' } });
            expect(screen.root.findByType(NewSessionComposerCard).props.panelProps.machineName).toBe('Selected');
            const readOutputs = () => [screen.root.findByType(NewSessionLaunchSurface).props,
                screen.root.findByType(NewSessionComposerCard).props,
                screen.root.findByType(SessionAuthoringComposer).props];
            // These are the actual output boundaries of Inner, EmbeddedCard and
            // ComposerCard, respectively; each execution publishes fresh JSX props.
            let previous = readOutputs();
            const renders = [0, 0, 0];
            const stop = screen.subscribe(() => {
                const next = readOutputs();
                next.forEach((props, index) => { if (props !== previous[index]) renders[index]! += 1; });
                previous = next;
            });
            try {
                for (let index = 0; index < 5; index += 1) {
                    others = others.map((machine, position) => position === index ? { ...machine, metadataVersion: machine.metadataVersion + 1,
                        metadata: { ...machine.metadata!, displayName: `Changed other ${index}` } } : machine);
                    const incumbent = storage.getState().machineListByServerId[homeAScopeId]?.find(machine => machine.id === selected.id);
                    await act(async () => { storage.getState().applyMachines([others[index]!], false, { sourceServerId: homeAScopeId }); });
                    expect(storage.getState().machineListByServerId[homeAScopeId]?.find(machine => machine.id === selected.id)).toBe(incumbent);
                    await act(async () => { storage.getState().applySessions([{ ...sessions[index]!, metadataVersion: 2,
                        metadata: { ...sessions[index]!.metadata!, name: `Unrelated ${index}` } }]); });
                }
                expect(renders).toEqual([0, 0, 0]);
                const incumbent = storage.getState().machineListByServerId[homeAScopeId]?.find(machine => machine.id === selected.id);
                if (!incumbent) throw new Error('Missing selected Machine');
                await act(async () => { storage.getState().applyMachines([{ ...incumbent, metadataVersion: incumbent.metadataVersion + 1,
                    metadata: { ...incumbent.metadata!, displayName: 'Selected renamed' } }], false, { sourceServerId: homeAScopeId }); });
                expect(storage.getState().machineListByServerId[homeAScopeId]?.find(machine => machine.id === selected.id))
                    .toMatchObject({ metadata: { displayName: 'Selected renamed' }, availability: { kind: 'available' } });
                expect(renders.every(count => count > 0)).toBe(true);
                expect(screen.root.findByType(NewSessionComposerCard).props.panelProps.machineName).toBe('Selected renamed');
                expect(screen.root.findByType(NewSessionComposerCard).props.panelProps.selectedPath).toBe('/authored');
            } finally { stop(); }
        } finally { await screen.unmount(); }
    });

    it.each([false, true])('admits a fresh New Session without Account-wide draft readiness and retains its generated route identity (seeded=%s)', async (seeded) => {
        const heldList = createDeferred<void>();
        let listRequested = false;
        const readAddresses: unknown[] = [];
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        const features = createRootLayoutFeaturesResponse({ features: { sessions: { drafts: { enabled: true } } } });
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v1/features' || path === '/v1/features/authenticated') return Response.json({ ...features,
                capabilities: { ...features.capabilities,
                    serverIdentity: { serverIdentityId: profiles.getActiveServerSnapshot().serverId } } });
            if (path === '/v2/account/session-drafts/list') { listRequested = true; await heldList.promise; return Response.json({ items: [] }); }
            if (path === '/v2/account/session-drafts/read') {
                readAddresses.push(JSON.parse(String(init?.body)).address);
                return Response.json({ status: 'absent' });
            }
            return coreHttp(path);
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA(`surface-ready-${seeded}`, { applyConnectionManager: true }));
        const { storeTempData, peekTempData } = await import('@/utils/sessions/tempDataStore');
        const dataId = seeded ? storeTempData({ prompt: 'seeded input' }) : undefined;
        routeBoundary.params = dataId ? { dataId } : {};
        const { storage } = await import('@/sync/domains/state/storage');
        await storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applySettingsLocal({ newSessionDraftEntryMode: 'alwaysFresh', collectionSpacesEnabled: true, sessionSpacesEnabled: true });
        const { NewSessionScreen } = await import('../NewSessionScreen');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const { getSessionDraftSnapshot } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const draftScope = { serverId: homeAScopeId, accountId: 'account-a' };
        // Draft census is demand-driven; hold the real owner pending explicitly.
        const draftOwner = sync as unknown as {
            prepareSessionDraftRepositoryRuntime(): Promise<void>;
            refreshSessionDraftRepositoryForSync(): Promise<void>;
        };
        // A connection that is still starting retires the first Account read.
        await vi.waitFor(() => draftOwner.prepareSessionDraftRepositoryRuntime());
        const hydration = draftOwner.refreshSessionDraftRepositoryForSync();
        const element = () => React.createElement(InjectedAuthProvider, { credentials: { token: homeAToken },
            children: React.createElement(NewSessionScreen, { presentation: 'embedded' }) });
        const screen = await renderScreen(element());
        try {
            await vi.waitFor(() => expect(routeBoundary.params.draftId).toEqual(expect.any(String)));
            await vi.waitFor(() => expect(listRequested).toBe(true));
            expect(storage.getState().isSessionDraftsReady).toBe(false);
            expect(readAddresses).toEqual([]);
            const draftId = routeBoundary.params.draftId;
            // Opening the ordinary entry in a Space stores nothing until the person writes.
            if (!seeded) expect(getSessionDraftSnapshot(draftScope, { kind: 'newSession', draftId })).toBeNull();
            const composer = screen.root.findByType(AgentInput);
            expect(composerText(composer)).toBe(seeded ? 'seeded input' : '');
            if (dataId) expect(peekTempData(dataId)).toBeNull();
            await act(async () => { composer.props.onChangeText('newer local input'); });
            await screen.update(element());
            expect(routeBoundary.params.draftId).toBe(draftId);
            expect(screen.root.findByType(AgentInput)).toBe(composer);
            expect(composerText(screen.root.findByType(AgentInput))).toBe('newer local input');
            // Settle the same background repository owner that bootstrap uses;
            // unrelated core projection queues do not own this continuity check.
            await act(async () => { heldList.resolve(); await hydration; });
            expect(storage.getState().isSessionDraftsReady).toBe(true);
            expect(screen.root.findByType(AgentInput)).toBe(composer);
            expect(composerText(screen.root.findByType(AgentInput))).toBe('newer local input');
            // The default Space is every list's starting view, not a choice: the authored draft names no Space.
            await vi.waitFor(() => expect(readNewSessionDraftFromRepository({ scope: draftScope, draftId })?.input).toBe('newer local input'));
            expect(readNewSessionDraftFromRepository({ scope: draftScope, draftId })?.spaceMembership ?? null).toBeNull();
        } finally { heldList.resolve(); await screen.unmount(); }
    });

    it('opens "New session here" in its Section as entry context: no stored draft until typing, then the draft keeps the Section', async () => {
        const draftId = '00000000-0000-4000-8000-000000000931';
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        const features = createRootLayoutFeaturesResponse({ features: { sessions: { drafts: { enabled: true } } } });
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        const draftWrites: unknown[] = [];
        sessionHttpBoundary = async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v1/features' || path === '/v1/features/authenticated') return Response.json({ ...features,
                capabilities: { ...features.capabilities,
                    serverIdentity: { serverIdentityId: profiles.getActiveServerSnapshot().serverId } } });
            if (path === '/v2/account/session-drafts/list') return Response.json({ items: [] });
            if (path === '/v2/account/session-drafts/read') return Response.json({ status: 'absent' });
            if (path.startsWith('/v2/account/session-drafts/')) draftWrites.push(path);
            return coreHttp(path);
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('section-entry', { applyConnectionManager: true }));
        routeBoundary.params = { draftId, sectionId: 'section-here', spawnServerId: homeAScopeId };
        const { storage } = await import('@/sync/domains/state/storage');
        await storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        const { NewSessionScreen } = await import('../NewSessionScreen');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const { getSessionDraftSnapshot } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const draftScope = { serverId: homeAScopeId, accountId: 'account-a' };
        const element = () => React.createElement(InjectedAuthProvider, { credentials: { token: homeAToken },
            children: React.createElement(NewSessionScreen, { presentation: 'embedded' }) });
        const screen = await renderScreen(element());
        try {
            const composer = await vi.waitFor(() => screen.root.findByType(AgentInput));
            expect(getSessionDraftSnapshot(draftScope, { kind: 'newSession', draftId })).toBeNull();
            expect(draftWrites).toEqual([]);
            await act(async () => { composer.props.onChangeText('typed here'); });
            await vi.waitFor(() => expect(readNewSessionDraftFromRepository({ scope: draftScope, draftId })?.organizationPlacement)
                .toEqual({ folderId: 'section-here', tagIds: [] }));
        } finally { await screen.unmount(); }
    });

    it.each(['explicit', 'resumePrevious', 'resumeAbsent'] as const)('hydrates only the %s New Session before assigning or mounting its composer', async (entry) => {
        const draftId = '00000000-0000-4000-8000-000000000921';
        const secondId = '00000000-0000-4000-8000-000000000922';
        const heldRead = createDeferred<void>();
        const heldList = createDeferred<void>();
        const addresses: unknown[] = [];
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        const features = createRootLayoutFeaturesResponse({ features: { sessions: { drafts: { enabled: true } } } });
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        const { NewSessionDraftDocumentV2Schema } = await import('@happier-dev/protocol/drafts/sessionDraftsV2');
        const fieldId = '00000000-0000-4000-8000-000000000923';
        const document = NewSessionDraftDocumentV2Schema.parse({ v: 2, target: { kind: 'newSession', authoring: {} },
            composer: { text: { mutationId: fieldId, value: 'remembered remote input' },
                mentions: { mutationId: fieldId, value: [] }, attachments: { mutationId: fieldId, value: [] } }, extensions: {} });
        sessionHttpBoundary = async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v1/features' || path === '/v1/features/authenticated') return Response.json({ ...features,
                capabilities: { ...features.capabilities,
                    serverIdentity: { serverIdentityId: profiles.getActiveServerSnapshot().serverId } } });
            if (path === '/v2/account/session-drafts/list') { await heldList.promise; return Response.json({ items: [] }); }
            if (path === '/v2/account/session-drafts/read') {
                const { address } = JSON.parse(String(init?.body));
                addresses.push(address);
                await heldRead.promise;
                return Response.json(address.draftId === draftId && entry !== 'resumeAbsent' ? { status: 'present', record: { address, revision: 1,
                    createdAt: 1, updatedAt: 1, content: { t: 'plain', v: { v: 2, address, document } } } } : { status: 'absent' });
            }
            return coreHttp(path);
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA(`surface-${entry}`, { applyConnectionManager: true }));
        const { storage } = await import('@/sync/domains/state/storage');
        await storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applySettingsLocal({ newSessionDraftEntryMode: entry === 'explicit' ? 'alwaysFresh' : 'resumePrevious' });
        rememberOrdinaryNewSessionDraftId({ serverId: homeAScopeId, accountId: 'account-a' }, draftId);
        routeBoundary.params = entry === 'explicit' ? { draftId } : {};
        const { NewSessionScreen } = await import('../NewSessionScreen');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const element = () => React.createElement(InjectedAuthProvider, { credentials: { token: homeAToken },
            children: React.createElement(NewSessionScreen, { presentation: 'embedded' }) });
        const screen = await renderScreen(element());
        try {
            await vi.waitFor(() => expect(addresses).toEqual([{ kind: 'newSession', draftId }]));
            expect(screen.root.findAllByType(AgentInput)).toHaveLength(0);
            expect(routeBoundary.params.draftId).toBe(entry === 'explicit' ? draftId : undefined);
            await act(async () => { heldRead.resolve(); });
            await vi.waitFor(() => expect(screen.root.findAllByType(AgentInput)).toHaveLength(1));
            if (entry === 'resumeAbsent') {
                expect(routeBoundary.params.draftId).toEqual(expect.any(String));
                expect(routeBoundary.params.draftId).not.toBe(draftId);
            } else expect(routeBoundary.params.draftId).toBe(draftId);
            const composer = screen.root.findByType(AgentInput);
            expect(composerText(composer)).toBe(entry === 'resumeAbsent' ? '' : 'remembered remote input');
            await act(async () => { composer.props.onChangeText('newer local input'); });
            await screen.update(element());
            expect(screen.root.findByType(AgentInput)).toBe(composer);
            expect(composerText(screen.root.findByType(AgentInput))).toBe('newer local input');
            routeBoundary.params = { draftId: secondId };
            await screen.update(element());
            await vi.waitFor(() => expect(addresses).toContainEqual({ kind: 'newSession', draftId: secondId }));
            expect(routeBoundary.params.draftId).toBe(secondId);
            await act(async () => { sync!.disconnectServer(); });
            expect(screen.root.findAllByType(AgentInput)).toHaveLength(0);
        } finally { heldRead.resolve(); heldList.resolve(); await screen.unmount(); }
    });

    it('keeps one New Session composer for a Home draft through image paste and deletion', async () => {
        const { SessionDraftMutateRequestV2Schema, SessionDraftMutateResponseV2Schema } = await import('@happier-dev/protocol/drafts/sessionDraftsV2');
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        const features = createRootLayoutFeaturesResponse({ features: { sessions: { drafts: { enabled: true } } } });
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        const records = new Map<string, Extract<import('@happier-dev/protocol/drafts/sessionDraftsV2').SessionDraftMutateResponseV2, { status: 'updated' }>['record']>();
        sessionHttpBoundary = async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v1/features' || path === '/v1/features/authenticated') return Response.json({ ...features,
                capabilities: { ...features.capabilities, serverIdentity: { serverIdentityId: profiles.getActiveServerSnapshot().serverId } } });
            if (path === '/v2/account/session-drafts/list') return Response.json({ items: [] });
            if (path === '/v2/account/session-drafts/read') {
                const { address } = JSON.parse(String(init?.body));
                const record = records.get(address.draftId);
                return Response.json(record ? { status: record.content === null ? 'deleted' : 'present', record } : { status: 'absent' });
            }
            if (path === '/v1/account/session-drafts/mutate' || path === '/v2/account/session-drafts/mutate') {
                const input = SessionDraftMutateRequestV2Schema.parse(JSON.parse(String(init?.body)));
                if (input.address.kind !== 'newSession') throw new Error('Expected a New Session draft');
                const current = records.get(input.address.draftId);
                if ((current?.revision ?? 'absent') !== input.expectedRevision) return Response.json({ status: 'conflict', current: current ?? { status: 'absent' } });
                const result = SessionDraftMutateResponseV2Schema.parse({ status: 'updated', record: {
                    address: input.address, revision: (current?.revision ?? 0) + 1, createdAt: 1, updatedAt: Date.now(), content: input.content,
                } });
                if (result.status !== 'updated') throw new Error('Expected updated draft');
                records.set(input.address.draftId, result.record);
                return Response.json(result);
            }
            return coreHttp(path);
        };
        accountHttpSettings = { experiments: true, featureToggles: { 'attachments.uploads': true } };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('composer-image-delete', { applyConnectionManager: true }));
        const { storage } = await import('@/sync/domains/state/storage');
        await storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applySettingsLocal({ experiments: true, featureToggles: { 'attachments.uploads': true } });
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = '00000000-0000-4000-8000-000000000941';
        const address = { kind: 'newSession' as const, draftId };
        const { getSessionDraftSnapshot, writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        writeNewSessionDraft({ scope, draftId, materializationIntent: 'userEdit', patch: { text: 'Describe this picture' } });
        await saveForegroundDraft(scope, address);
        storage.getState().applySettingsLocal({ newSessionDraftEntryMode: 'resumePrevious' });
        rememberOrdinaryNewSessionDraftId(scope, draftId);
        routeBoundary.params = { draftId, draftOrigin: 'ordinary' };
        const { HubComposerSection } = await import('@/components/hub/composer/HubComposerSection');
        const { DestinationInstanceContext } = await import('@/components/appShell/workspace/destinationInstanceContext');
        const { NewSessionScreen } = await import('../NewSessionScreen');
        const { NewSessionDraftComposerActions } = await import('@/components/sessions/drafts/NewSessionDraftComposerActions');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const { MultiTextInput } = await import('@/components/ui/forms/MultiTextInput');
        const navigation = { push: routeBoundary.push, replace: routeBoundary.replace, back: () => {} };
        let currentHomeFocus = true;
        const element = (routeOpen: boolean, homeFocused = !routeOpen) => {
            currentHomeFocus = homeFocused && !routeOpen;
            return <InjectedAuthProvider credentials={{ token: homeAToken }}>
                <DestinationInstanceContext.Provider value={{ tabId: 'home', ref: { kind: 'home', params: {} }, pathname: '/', focused: homeFocused, isFocused: () => currentHomeFocus, visible: !routeOpen, navigation }}>
                    <HubComposerSection suggestions="tiles" />
                </DestinationInstanceContext.Provider>
                {routeOpen ? <NewSessionScreen presentation="screen" /> : null}
            </InjectedAuthProvider>;
        };
        const screen = await renderScreen(element(false));
        modalBoundary.show.mockClear();
        try {
            expect(screen.findByTestId('hub-composer.open')?.props.accessibilityValue?.text).toBeTruthy();
            await act(async () => { screen.findByTestId('hub-composer.open')!.props.onFocus(); });
            await vi.waitFor(() => expect(screen.root.findAllByType(AgentInput)).toHaveLength(1));
            const homeComposer = screen.root.findByType(AgentInput);
            expect(composerText(homeComposer)).toBe('Describe this picture');
            await screen.update(element(false, false));
            expect(screen.root.findByType(AgentInput)).toBe(homeComposer);
            await screen.update(element(true));
            await vi.waitFor(() => expect(screen.root.findAllByType(AgentInput)).toHaveLength(1));
            await vi.waitFor(() => expect(screen.root.findByType(MultiTextInput).props.onFilesPasted).toBeTypeOf('function'));
            const input = screen.root.findByType(MultiTextInput);
            // Clipboard delivery is the browser boundary; New Session intake,
            // draft persistence, tray projection and reference insertion stay real.
            await act(async () => {
                await input.props.onFilesPasted([new File([new Uint8Array([1])], 'diagram.png', { type: 'image/png' })]);
            });
            expect(screen.root.findByType(AgentInput).props.attachmentRowItems).toMatchObject([{ attachmentId: expect.any(String), status: 'pending' }]);
            expect(screen.root.findByType(MultiTextInput).props.references).toMatchObject([{ readableMarker: '[Image #1]', state: 'ready' }]);
            expect(getSessionDraftSnapshot(scope, address)?.conflict).toBeNull();
            let deletion!: Promise<void>;
            await act(async () => { deletion = screen.findByType(NewSessionDraftComposerActions).props.onDelete(); });
            const review = await readDraftDeletionReview();
            expect(records.get(draftId)?.content).not.toBeNull();
            // Present-user confirmation now goes through the Action review host.
            await act(async () => { review.onAnswer(true); await deletion; });
            expect(getSessionDraftSnapshot(scope, address)).toBeNull();
            expect(records.get(draftId)?.content).toBeNull();
            await screen.update(element(false));
            await act(async () => { screen.findByTestId('hub-composer.open')!.props.onFocus(); });
            await vi.waitFor(() => expect(screen.root.findAllByType(AgentInput)).toHaveLength(1));
            expect(composerText(screen.root.findByType(AgentInput))).toBe('');
            expect(screen.root.findByType(AgentInput).props.attachmentRowItems).toEqual([]);
            expect(getSessionDraftSnapshot(scope, address)).toBeNull();
        } finally { await screen.unmount(); }
    });

    it('accepts immediate Home typing and keeps every character when the editor opens', async () => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = async url => coreHttp(new URL(url).pathname);
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('home-composer-first-keys', { applyConnectionManager: true }));
        const { HubComposerSection } = await import('@/components/hub/composer/HubComposerSection');
        const { AtmosphereBandBoundary } = await import('@/components/atmosphere/atmosphereBandBoundary');
        const { DestinationInstanceContext } = await import('@/components/appShell/workspace/destinationInstanceContext');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const navigation = { push: routeBoundary.push, replace: routeBoundary.replace, back: () => {} };
        // Home's hero is placed by this box, so it is always the composer on screen.
        const boundary = { ref: React.createRef<View>(), onLayout: () => {}, onFocusChange: () => {} };
        const screen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}>
            <DestinationInstanceContext.Provider value={{ tabId: 'home', ref: { kind: 'home', params: {} }, pathname: '/', focused: true, isFocused: () => true, visible: true, navigation }}>
                <AtmosphereBandBoundary.Provider value={boundary}><HubComposerSection suggestions="none" /></AtmosphereBandBoundary.Provider>
            </DestinationInstanceContext.Provider>
        </InjectedAuthProvider>, { createNodeMock: ({ props }) => props.testID === 'new-session-composer-band' ? {} : null });
        try {
            const input = screen.findByTestId('hub-composer.open')!;
            expect(screen.root.findAllByType(AgentInput)).toHaveLength(0);
            expect(input.props.onChangeText).toBeTypeOf('function');
            expect(input.props.editable).toBe(true);
            await act(async () => {
                input.props.onFocus();
                input.props.onChangeText('R');
                input.props.onChangeText('Review the patch');
            });
            await vi.waitFor(() => expect(composerText(screen.root.findByType(AgentInput))).toBe('Review the patch'));
            await vi.waitFor(() => expect(screen.findByTestId('hub-composer.open')).toBeNull());
            expect(boundary.ref.current).not.toBeNull();
        } finally { await screen.unmount(); }
    });

    it.each(['plain', 'e2ee'] as const)('starts twice from fresh %s Home with Claude installed on the newly paired Machine', async mode => {
        const { ASSET_PACK_ARTIFACT_KIND_V1 } = await import('@happier-dev/protocol/artifacts/artifactKindV1');
        const { packAssetKey } = await import('@/components/store/catalog/resolveAssetPackPickerData');
        const { createLegacyAccountEncryptionCurrentnessFixture } = await import('@/dev/testkit/fixtures/accountEncryptionCurrentness');
        const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const { storage } = await import('@/sync/domains/state/storage');
        const { HubComposerSection } = await import('@/components/hub/composer/HubComposerSection');
        const { AtmosphereBandBoundary } = await import('@/components/atmosphere/atmosphereBandBoundary');
        const { DestinationInstanceContext } = await import('@/components/appShell/workspace/destinationInstanceContext');
        const { AgentInput } = await import('@/components/sessions/agentInput');

        routeBoundary.params = {};
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        const secret = mode === 'e2ee' ? new Uint8Array(32).fill(17) : null;
        const recoverySecret = secret ? Buffer.from(secret).toString('base64url') : undefined;
        const { createConnectedPurposeCatalogHttpBoundary } = await import('@/dev/testkit/harness/connectedAccountCatalogBoundary');
        const purposes = createConnectedPurposeCatalogHttpBoundary({
            mode, material: secret ? { type: 'legacy', secret } : null,
        });
        const { Encryption } = await import('@/sync/encryption/encryption');
        const fixtureEncryption = secret ? await Encryption.create(secret) : null;
        if (fixtureEncryption) {
            const { MachineEncryption } = await import('@/sync/encryption/machineEncryption');
            const { EncryptionCache } = await import('@/sync/encryption/encryptionCache');
            socketBoundary.machineRpcCipher = new MachineEncryption('machine-b', await fixtureEncryption.openEncryption(null), new EncryptionCache());
        }
        const { createPlainSessionCurrentProjectionRecordFixture, createSessionDataKeyFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const { sealSessionOwnerMetadataEnvelopeV1 } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1');
        const { PREDECESSOR_ACCOUNT_WRITE_POLICY_FIXTURE } = await import('@/dev/testkit/fixtures/accountEncryptionCurrentness');
        const { encodeBase64 } = await import('@/encryption/base64');
        const sessions = new Map<string, ReturnType<typeof createPlainSessionCurrentProjectionRecordFixture>>();
        let paired: Awaited<ReturnType<typeof createSessionCreationActionHttpBoundary>> | undefined;
        sessionHttpBoundary = async (url, init) => {
            const path = new URL(url).pathname;
            if (path === purposes.path) return purposes.handle(url, init);
            if (path.startsWith('/v2/sessions/alpha-start-')) {
                const session = sessions.get(path.slice('/v2/sessions/'.length));
                if (session) return Response.json({ session });
            }
            const transcriptSessionId = /^\/v1\/sessions\/(alpha-start-\d+)\/messages$/.exec(path)?.[1];
            if (transcriptSessionId && sessions.has(transcriptSessionId)) {
                return Response.json({ messages: [], hasMore: false, nextBeforeSeq: null, nextAfterSeq: null });
            }
            if (path === '/v1/account/encryption') return Response.json({ mode, updatedAt: 1 });
            if (path === '/v1/account/encryption/currentness' && secret) {
                return Response.json(createLegacyAccountEncryptionCurrentnessFixture({ secret }));
            }
            if (path === '/v1/account/project-rows/list' && secret) {
                return Response.json({ status: 'listed', coverage: 'complete', rows: [] });
            }
            if (path === '/v1/machines') return Response.json(paired ? [paired.projectMachineRow(init)] : []);
            if (path === '/v1/machines/read-batch') {
                return createMachineReadBatchResponseFixture(init?.body, id => paired && id === paired.machine.id
                    ? paired.projectMachineRow(init) : null);
            }
            if (paired && path === '/v1/machines/machine-b') return paired.handle(new URL(url), init);
            return coreHttp(path);
        };
        const arranged = await arrangeFocusedHomeA(`alpha-first-start-${mode}`, { applyConnectionManager: true, recoverySecret });
        const { homeAScopeId, homeA, credentials } = arranged;
        const account = await captureLazyActionAccountContext(homeAScopeId);
        onTestFinished(account.dispose);
        const machine = createMachineFixture({ id: 'machine-b', activeAt: Date.now(),
            metadata: { host: 'newly-paired', platform: 'linux', happyCliVersion: '0.0.0-test',
                happyHomeDir: '/workspace/.happy', homeDir: '/workspace' },
        });
        const born: unknown[] = [];
        paired = await createSessionCreationActionHttpBoundary({
            account, machineId: machine.id, machine, tokenEpoch: 1,
            prepareSessionSpawnNewInput: createPrepareSessionSpawnInput({ token: credentials.token, sessionId: '', mode, ctx: null },
                { serverId: homeA.serverIdentityId!, serverHttpBaseUrl: homeA.serverUrl }, {
                    spawnConnectedServicesList: (input, context) => listSpawnConnectedServicesForActions({ ...input, signal: context?.signal }),
                }),
            sessionSpawnNew: async ({ admittedInput }) => {
                const sessionId = `alpha-start-${born.length + 1}`;
                const row = createPlainSessionCurrentProjectionRecordFixture({
                    id: sessionId, active: true, activeAt: Date.now(),
                    metadata: { path: '/workspace', host: 'newly-paired', machineId: machine.id, flavor: 'claude' },
                });
                if (fixtureEncryption && secret && row.ownerMetadata?.t === 'plain') {
                    const key = createSessionDataKeyFixture(born.length + 7);
                    await fixtureEncryption.initializeSessions(new Map([[sessionId, key]]));
                    const cipher = fixtureEncryption.getSessionEncryption(sessionId);
                    if (!cipher) throw new Error('Expected the new Session cipher');
                    sessions.set(sessionId, {
                        ...row, encryptionMode: 'e2ee',
                        dataEncryptionKey: encodeBase64(await fixtureEncryption.encryptEncryptionKey(key, { suite: 'legacy', purpose: 'session' }), 'base64'),
                        metadata: await cipher.encryptRaw(JSON.parse(row.metadata)),
                        ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({
                            material: { type: 'legacy', secret }, ownerMetadata: row.ownerMetadata.v,
                            writePolicy: PREDECESSOR_ACCOUNT_WRITE_POLICY_FIXTURE,
                            randomBytes: length => new Uint8Array(length).fill(17),
                        }),
                    });
                } else {
                    sessions.set(sessionId, row);
                }
                born.push(admittedInput);
                return { type: 'success', disposition: 'created', sessionId,
                    executionTarget: { serverId: homeAScopeId, machineId: machine.id },
                    organizationPlacement: { folderId: null, tagIds: [] },
                    initialInput: { status: 'accepted', localId: `input-${born.length}` } };
            },
        });
        sessionCreationHttpBoundaries.set(new URL(homeA.serverUrl).origin, paired);
        const inventory = createDeferred<void>();
        socketBoundary.cliInventory = () => inventory.promise;
        // The account had no Machine until its just-paired row arrived through Sync.
        await sync!.refreshMachinesThrottled({ force: true });
        await vi.waitFor(() => expect(storage.getState().machines[machine.id]?.metadata?.host).toBe('newly-paired'));
        const navigation = { push: routeBoundary.push, replace: routeBoundary.replace, back: () => {} };
        const band = { ref: React.createRef<View>(), onLayout: () => {}, onFocusChange: () => {} };
        const mountHome = () => renderScreen(<InjectedAuthProvider credentials={credentials}>
            <DestinationInstanceContext.Provider value={{ tabId: 'home', ref: { kind: 'home', params: {} },
                pathname: '/', focused: true, isFocused: () => true, visible: true, navigation }}>
                <AtmosphereBandBoundary.Provider value={band}>
                    <HubComposerSection suggestions="none" />
                </AtmosphereBandBoundary.Provider>
            </DestinationInstanceContext.Provider>
        </InjectedAuthProvider>, { createNodeMock: ({ props }) => props.testID === 'new-session-composer-band' ? {} : null });
        const expression = { kind: 'pack_asset' as const, packId: 'launch-crew', assetId: 'launch-stamp', version: '2', label: 'launchstamp' };
        storage.getState().applyArtifacts([{
            id: expression.packId, title: 'Launch Crew', isDecrypted: true,
            rawHeader: { kind: ASSET_PACK_ARTIFACT_KIND_V1, title: 'Launch Crew' },
            body: JSON.stringify({ kind: 'asset', version: expression.version, itemType: 'emoji', items: [{
                id: expression.assetId, label: expression.label, mediaType: 'image/png', contentBase64: 'Z2lm',
            }] }),
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        }]);
        for (const [index, prompt] of ['First prompt from Home', 'Second prompt after the first Session'].entries()) {
            const screen = await mountHome();
            try {
                const input = screen.findByTestId('hub-composer.open')!;
                await act(async () => { input.props.onFocus(); input.props.onChangeText(prompt); });
                const composer = () => screen.root.findByType(AgentInput);
                const start = () => screen.findHostByTestId('new-session-composer-send');
                await vi.waitFor(() => {
                    expect(composerText(composer())).toBe(prompt);
                    expect(composer().props.agentType).toBe('claude');
                    expect(start()?.props.accessibilityState?.disabled, composer().props.connectionStatus?.text).toBe(false);
                }, { timeout: 5000 });
                if (index === 0) {
                    const text = `${prompt} :${expression.label.slice(0, -1)}`;
                    const editor = screen.findAllByTestId('new-session-composer-input').find(node =>
                        typeof node.props.onStateChange === 'function' && typeof node.props.onChangeText === 'function');
                    if (!editor) throw new Error('Expected the mounted New Session editor');
                    await act(async () => {
                        editor.props.onFocus?.();
                        editor.props.onChangeText(text);
                        editor.props.onStateChange({ text, selection: { start: text.length, end: text.length } });
                    });
                    const row = `agent-input-command-menu:list:command-menu-root:option:expression:pack:${packAssetKey(expression)}`;
                    await vi.waitFor(() => expect(screen.findByTestId(row)).not.toBeNull());
                    await screen.pressByTestIdAsync(row);
                }
                screen.pressByTestId('new-session-composer-send');
                if (index === 0) {
                    // Which Agent this computer can run is still open: the Send is held until it answered.
                    await act(async () => { await Promise.resolve(); });
                    expect(born).toHaveLength(0);
                    inventory.resolve();
                }
                await vi.waitFor(() => {
                    expect(born.length + modalBoundary.confirm.mock.calls.length, composer().props.connectionStatus?.text).toBeGreaterThan(index);
                }, { timeout: 5000 });
                expect(modalBoundary.confirm, 'An unanswered inventory check must not ask to install the Agent').not.toHaveBeenCalled();
                expect(born).toHaveLength(index + 1);
                if (index === 0) {
                    expect(born.at(-1)).toMatchObject({ initialInput: {
                        text: expect.stringMatching(/^First prompt from Home\s*$/u),
                        structuredInput: { composerAttachments: [expect.objectContaining({ value: expression })] },
                    } });
                } else {
                    expect(born.at(-1)).toMatchObject({ initialInput: { text: prompt } });
                }
                // Embedded Home pushes the Session so the Home composer remains in navigation history.
                await vi.waitFor(() => expect(routeBoundary.push.mock.calls.at(-1)?.[0]).toEqual(
                    expect.stringContaining(`alpha-start-${index + 1}`)), { timeout: 5000 });
                inventory.resolve();
            } finally {
                inventory.resolve();
                await screen.unmount();
            }
        }
    });

    it('selects Cursor Cloud in Where and opens the vendor model picker as the requester', async () => {
        const { BUNDLED_CANONICAL_AGENT_DECLARATIONS } = await import('@/agents/registry/generatedBundledPluginEntries');
        const { AgentModelsProbeObservationSchema } = await import('@happier-dev/protocol/capabilities');
        const { buildQualifiedPluginContributionKey } = await import('@happier-dev/protocol/plugins/contribution-identity');
        const { parseToken } = await import('@/utils/auth/parseToken');
        const { storage } = await import('@/sync/domains/state/storageStore');
        const declaration = BUNDLED_CANONICAL_AGENT_DECLARATIONS.cursor;
        if (!declaration) throw new Error('Expected the bundled Cursor contribution');
        const { identity, capabilities, cloudSession } = declaration;
        const agentId = identity.localId;
        const qualifiedId = buildQualifiedPluginContributionKey(identity);
        const agentTarget = { kind: 'agent' as const, identity };
        const targetKey = buildBackendTargetKeyV2(agentTarget);
        socketBoundary.exactTeamProjection = buildDeferredDaemonProjectionSections(
            DaemonContributionRegistryProjectionDescribeResponseSchema.parse({ protocolVersion: 1,
                projection: { v: 2, generation: 1, familiesById: {}, agentsById: {
                    [agentId]: { id: agentId, identity, title: 'Cursor', isBuiltIn: true, capabilities, cloudSession },
                } }, projectionDigest: 'a'.repeat(64),
            }),
        );

        accountHttpSettings = { useEnhancedSessionWizard: true, backendEnabledByTargetKey: { [targetKey]: true } };
        const machineId = 'machine-b';
        const requests: unknown[] = [];
        const availableModels = [{ id: 'vendor-cloud-model', name: 'Cursor hosted fixture model', searchRank: 0 }];
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        const { homeAScopeId, credentials } = await arrangeFocusedHomeA('cursor-cloud-catalog', {
            applyConnectionManager: true,
            beforeActivateHome: async (home) => {
                const http = await createExternalActionAccountHttpBoundary({
                    serverUrl: home.serverUrl, serverIdentityId: home.serverIdentityId!, accountId: 'account-a',
                    machineId, actionId: 'agents.models.list', tokenEpoch: 1, requesterInvocation: 'required',
                    custodian: { accountId: 'installed-custodian', displayName: 'Shared controller' }, sharedMachineRole: 'use',
                    execute(input, context) {
                        expect(parseToken(context.requesterAccountContext.token)).toBe('account-a');
                        requests.push(input);
                        return { source: 'dynamic', items: [{ id: 'vendor-cloud-model', label: 'Cursor hosted fixture model', searchRank: 0 }],
                            probeObservation: AgentModelsProbeObservationSchema.parse({ agentId: qualifiedId, source: 'dynamic', availableModels,
                                supportsFreeform: false, runtimeDescriptorV1Accepted: true }) };
                    },
                });
                sessionHttpBoundary = async (url, init) => await http.handle(new URL(url), init) ?? coreHttp(new URL(url).pathname);
            },
        });
        await vi.waitFor(() => {
            expect(storage.getState().settings.useEnhancedSessionWizard).toBe(true);
            expect(storage.getState().machines[machineId]?.id).toBe(machineId);
        });
        routeBoundary.params = { machineId, spawnServerId: homeAScopeId, backendTarget: JSON.stringify(agentTarget), backendTargetKey: targetKey };
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        storage.getState().activateProfileScope(scope);
        await storage.getState().activateSettingsScope(scope);
        storage.getState().applySettings(storage.getState().settings, 1);
        const draftId = crypto.randomUUID();
        const { Pressable } = await import('react-native');
        const { NewSessionModelSelectionContent } = await import('../components/NewSessionModelSelectionContent');
        const { createPersonalSessionModelSelection } = await import('@happier-dev/protocol/providers/selection/v2');

        function ComposerInputPickers() {
            const model = useNewSessionScreenModel({ draftId });
            const [open, setOpen] = React.useState<'where' | 'model' | null>(null);
            const where = model.variant === 'wizard' ? model.wizardProps.footer.machinePopover : model.simpleProps.machinePopover;
            const agent = model.variant === 'wizard' ? model.wizardProps.agent : null;
            const selectedAgent = agent?.agentPickerSelectedOptionId;
            const close = React.useCallback(() => setOpen(null), []);
            return <>
                <Pressable testID="c11-open-where" accessibilityLabel={selectedAgent} onPress={() => { where?.onRequestOpen?.(); setOpen('where'); }} />
                <Pressable testID="c11-open-model" onPress={() => setOpen('model')} />
                {agent ? <View testID="c11-picked-model"
                    accessibilityLabel={agent.modelSelection?.ref.modelId ?? agent.modelMode} /> : null}
                {open === 'where' && (typeof where?.renderContent === 'function'
                    ? where.renderContent({ requestClose: close, maxHeight: 420, inline: true }) : where?.renderContent)}
                {open === 'model' && agent ? <NewSessionModelSelectionContent
                    onOpenChange={agent.onModelPickerOpenChange}
                    modelOptionsProbe={agent.modelOptionsProbe}
                    presentation="expanded"
                    modelOptions={agent.modelOptions}
                    selectedModelId={agent.modelMode}
                    selectedModelSelection={agent.modelSelection}
                    selectedIndicatorColor="black"
                    selectedBackendEntry={agent.selectedBackendEntry}
                    declarationContext={agent.declarationContext}
                    providerProjectionAuthoritative={false}
                    onSelectModel={agent.setModelMode}
                    onSelectSelection={(ref, binding) => {
                        const selection = ref ? createPersonalSessionModelSelection(ref, Date.now()) : null;
                        if (binding) agent.setModelSelection?.(selection, binding);
                        else agent.setModelSelection?.(selection);
                    }}
                /> : null}
            </>;
        }

        const screen = await renderScreen(<InjectedAuthProvider credentials={credentials}><ComposerInputPickers /></InjectedAuthProvider>);
        try {
            expect(screen.findByTestId('c11-open-where')?.props.accessibilityLabel).toBe(targetKey);
            await screen.pressByTestIdAsync('c11-open-where');
            await flushHookEffects({ frames: 2, cycles: 2 });
            expect(screen.findByTestId('new-session-where-agent-cloud'), 'Cursor Cloud can be selected in Where').not.toBeNull();
            await screen.pressByTestIdAsync('new-session-where-agent-cloud');
            expect(screen.findByTestId('new-session-where-cloud-step')).not.toBeNull();
            expect(requests).toEqual([]);

            await screen.pressByTestIdAsync('c11-open-model');
            const modelKey = sessionModelSelectionKey({ agentTargetKey: targetKey, providerConnectionId: null, modelId: 'vendor-cloud-model' });
            await vi.waitFor(() => expect(requests).toEqual([expect.objectContaining({
                probe: expect.objectContaining({ runtimeDescriptorV1: {
                    v: 1, agentId: qualifiedId, agent: { source: 'cloud' },
                } }),
            })]));
            await vi.waitFor(() => expect(screen.findByTestId(`model-picker-overlay-option:${modelKey}`)).not.toBeNull());
            await screen.pressByTestIdAsync(`model-picker-overlay-option:${modelKey}`);
            await vi.waitFor(() => expect(screen.findByTestId('c11-picked-model')?.props.accessibilityLabel).toBe('vendor-cloud-model'));
        } finally { await screen.unmount(); }
    });

    it('opens a stored draft after reload with its text in the first editor and appends a typed key once', async () => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = async url => coreHttp(new URL(url).pathname);
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('reload-stored-draft', { applyConnectionManager: true }));
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = '00000000-0000-4000-8000-000000000951';
        const address = { kind: 'newSession' as const, draftId };
        const drafts = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { getSessionDraftDocumentField } = await import('@/sync/ops/sessionDrafts/sessionDraftDocumentFields');
        const storedText = () => getSessionDraftDocumentField(drafts.getSessionDraftSnapshot(scope, address)?.document ?? null,
            { kind: 'composer', field: 'text' })?.value;
        drafts.writeNewSessionDraft({ scope, draftId, materializationIntent: 'userEdit', patch: { text: 'zxv' } });
        await drafts.flushSessionDraftLocally({ scope });
        // A page reload: the repository starts from what local storage holds.
        drafts.resetSessionDraftRepositoryForTests();
        expect(storedText()).toBe('zxv');
        // The docked entry names the draft and its Account (`NewSessionShellHostProvider.open`).
        routeBoundary.params = { draftId, draftOrigin: 'ordinary', draftServerId: homeAScopeId, draftAccountId: 'account-a' };
        const { NewSessionScreen } = await import('../NewSessionScreen');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const { MultiTextInput } = await import('@/components/ui/forms/MultiTextInput');
        const { storage } = await import('@/sync/domains/state/storageStore');
        // The dock keeps New Session's modules loaded once the page has painted; a reload
        // mounts that loaded surface against a fresh repository and fresh scope resolution.
        let setOpen!: (open: boolean) => void;
        function Dock() {
            const [open, setOpenState] = React.useState(true);
            setOpen = setOpenState;
            return open ? <NewSessionScreen presentation="embedded" /> : null;
        }
        const shown: string[] = [];
        // Every commit, not every test tick: a transient empty editor lasts only until scope resolution settles.
        let sample = () => {};
        const screen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}>
            <React.Profiler id="dock" onRender={() => sample()}><Dock /></React.Profiler>
        </InjectedAuthProvider>);
        sample = () => { for (const composer of screen.root.findAllByType(AgentInput)) shown.push(composerText(composer)); };
        const settle = async () => {
            for (let turn = 0; turn < 40 && shown.at(-1) !== 'zxv'; turn += 1) {
                await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
                sample();
            }
        };
        try {
            await settle();
            expect(shown.at(-1)).toBe('zxv');
            await act(async () => { setOpen(false); });
            drafts.resetSessionDraftRepositoryForTests();
            shown.length = 0;
            // By the time a person opens New Session after a reload, Sync has hydrated the draft collection.
            act(() => {
                storage.setState({ isSessionDraftsReady: true });
                setOpen(true);
            });
            await settle();
            // Every editor the person could type into shows the stored draft, never an empty stand-in.
            expect(shown.filter(text => text !== 'zxv'), `stored 'zxv', editor showed ${JSON.stringify(shown)}`).toEqual([]);
            expect(shown.at(-1)).toBe('zxv');
            await act(async () => { screen.root.findByType(MultiTextInput).props.onChangeText('zxvz'); });
            await flushHookEffects({ frames: 2, cycles: 2 });
            expect(composerText(screen.root.findByType(AgentInput))).toBe('zxvz');
            expect(storedText()).toBe('zxvz');
        } finally { await screen.unmount(); }
    });

    it('does no New Session model work during closed Home Machine hydration and opens the editor inline', async () => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = async url => coreHttp(new URL(url).pathname);
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('home-composer-demand', { applyConnectionManager: true }));
        const { storage } = await import('@/sync/domains/state/storage');
        const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const { HubComposerSection } = await import('@/components/hub/composer/HubComposerSection');
        const { DestinationInstanceContext } = await import('@/components/appShell/workspace/destinationInstanceContext');
        const { NewSessionLaunchSurface } = await import('../components/NewSessionLaunchSurface');
        const navigation = { push: routeBoundary.push, replace: routeBoundary.replace, back: () => {} };
        const screen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}>
            <DestinationInstanceContext.Provider value={{ tabId: 'home', ref: { kind: 'home', params: {} }, pathname: '/', focused: true, isFocused: () => true, visible: true, navigation }}>
                <HubComposerSection suggestions="none" />
            </DestinationInstanceContext.Provider>
        </InjectedAuthProvider>);
        try {
            await flushHookEffects();
            const launchProps = () => screen.root.findAllByType(NewSessionLaunchSurface)[0]?.props;
            let previous = launchProps();
            const initialModels = Number(previous !== undefined);
            let publicationModels = 0;
            const stop = screen.subscribe(() => {
                const next = launchProps();
                if (next && next !== previous) publicationModels += 1;
                previous = next;
            });
            const machines = Array.from({ length: 492 }, (_, index) => createMachineFixture({ id: `cold-home-machine-${index}` }));
            try {
                for (let start = 0; start < machines.length; start += 100) {
                    await act(async () => storage.getState().applyMachines(machines.slice(start, start + 100), false, { sourceServerId: homeAScopeId }));
                }
            } finally { stop(); }
            expect(storage.getState().machineListByServerId[homeAScopeId]).toHaveLength(492);
            expect({ initialModels, publicationModels }).toEqual({ initialModels: 0, publicationModels: 0 });
            await act(async () => { screen.findByTestId('hub-composer.open')!.props.onFocus(); });
            await vi.waitFor(() => expect(screen.root.findAllByType(NewSessionLaunchSurface)).toHaveLength(1));
            expect(screen.findByTestId('hub-composer.open')).toBeNull();
            expect(routeBoundary.push).not.toHaveBeenCalled();
        } finally { await screen.unmount(); }
    });

    it.each(['unknown', 'prewarming', 'installing', 'setting up'] as const)('shows on Home the computer a draft left %s on reload', async state => {
        const { ManagedMachineReadSnapshotV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachineV1');
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        let inventoryReads = 0;
        let pendingMachine: ReturnType<typeof ManagedMachineReadSnapshotV1Schema.parse> | undefined;
        const launch = { provider: { pluginId: 'custom.compute', localId: 'native' }, schemaVersion: 1, name: 'Box', choices: {} };
        const content = { t: 'plain' as const, v: { v: 1 as const, name: launch.name, launch } };
        sessionHttpBoundary = async url => {
            const path = new URL(url).pathname;
            if (pendingMachine && state !== 'unknown' && path === managedMachineActionEndpointPathV1('machines.managed.list')) {
                inventoryReads += 1;
                return Response.json(ManagedMachineActionOutputSchemasV1['machines.managed.list'].parse({
                    machines: [{ machine: pendingMachine, presetContent: { content, recipientEnvelope: null } }],
                }));
            }
            return coreHttp(path);
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('home-unfinished-start', { applyConnectionManager: true }));
        const { storage } = await import('@/sync/domains/state/storage');
        await storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applySettingsLocal({ newSessionDraftEntryMode: 'resumePrevious' });
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = '00000000-0000-4000-8000-000000000942';
        const { captureSessionDraftLaunchCurrentness, flushSessionDraftLocally, writeNewSessionDraft, writeSessionDraftLocalSupplement } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const selection = { kind: 'preset' as const, homeId: homeA.serverIdentityId!, id: 'preset-a', revision: 1 };
        const { createManagedMachineSelectionDraft } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
        pendingMachine = ManagedMachineReadSnapshotV1Schema.parse({
            id: 'half-installed', homeId: selection.homeId, custodianAccountId: 'account-a',
            preset: { id: selection.id, revision: selection.revision, contentEncryptionMode: 'plain' },
            allocation: 'unsubmitted', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
            creationRequestId: 'earlier-send', homeCreation: { pending: true },
            ...(state === 'setting up' ? { enrolledMachineId: 'joining' } : {}),
        });
        const address = { kind: 'newSession', draftId } as const;
        writeNewSessionDraft({ scope, draftId, materializationIntent: 'userEdit', patch: { text: 'Fix the build' } });
        writeSessionDraftLocalSupplement({ scope, address, patch: { newSessionLocalState: {
            targetServerId: homeAScopeId, managedMachineAcquisition: { requestId: 'earlier-send', selection, ...(state === 'unknown' ? { managedId: 'half-installed' } : {}) },
            managedMachineSelection: createManagedMachineSelectionDraft({ selection, archiveEffect: 'keep',
                presetOrigin: { id: selection.id, homeId: selection.homeId, revision: selection.revision, homeCreates: true },
                presetContentOverride: { content }, receipt: {
                launch,
                optionStatus: 'current', prerequisites: [],
                billing: { location: 'local', stoppedBilling: 'not-billed' }, retentionCapabilities: { supportedIntents: ['start', 'stop', 'delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false } }),
        } } });
        const sent = state === 'installing' || state === 'setting up';
        if (sent) captureSessionDraftLaunchCurrentness({ scope, address, userAttemptId: 'earlier-send' });
        await flushSessionDraftLocally({ scope, address });
        rememberOrdinaryNewSessionDraftId(scope, draftId);
        const { HubComposerSection } = await import('@/components/hub/composer/HubComposerSection');
        const { DestinationInstanceContext } = await import('@/components/appShell/workspace/destinationInstanceContext');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const navigation = { push: routeBoundary.push, replace: routeBoundary.replace, back: () => {} };
        const screen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}>
            <DestinationInstanceContext.Provider value={{ tabId: 'home', ref: { kind: 'home', params: {} }, pathname: '/', focused: true, isFocused: () => true, visible: true, navigation }}>
                <HubComposerSection suggestions="none" />
            </DestinationInstanceContext.Provider>
        </InjectedAuthProvider>);
        try {
            // Nobody touched the composer.
            await vi.waitFor(() => expect(screen.findByTestId('hub-composer.open')).toBeNull());
            expect(composerText(screen.root.findByType(AgentInput))).toBe('Fix the build');
            if (state !== 'unknown') {
                await vi.waitFor(() => {
                    expect(inventoryReads).toBeGreaterThan(0);
                    expect(screen.findByTestId('new-session-managed-run')).toBeTruthy();
                });
                expect(screen.root.findByType(AgentInput).props.isSending).toBe(sent);
            }
        } finally { await screen.unmount(); }
    });

    it.each([
        { home: 'has its message', session: true, arrived: true },
        { home: 'has its message and the person wrote on', session: true, arrived: true, later: 'Written after Send' },
        { home: 'has its message and My Work is open without the composer', session: true, arrived: true, myWork: true },
        { home: 'has its message and My Work is open after a later edit', session: true, arrived: true, later: 'Written after Send', myWork: true },
        { home: 'adds the message while My Work is open', session: true, arrived: false, myWork: true, lateMessage: true },
        { home: 'has its Session without the message', session: true, arrived: false },
        { home: 'has no Session of it', session: false, arrived: false },
    ])('settles on Home after a reload what was sent to an existing computer, when the Home $home', async ({ session, arrived, later = '', myWork = false, lateMessage = false }) => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        const { createSessionMetadataHttpBoundary } = await import('@/dev/testkit/harness/sessionMetadataHttpBoundary');
        const { createSessionFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const row = createSessionMetadataHttpBoundary(() => ({ sent: createSessionFixture({ id: 'sent' }) }));
        const asked: string[] = [];
        let messageArrived = arrived;
        sessionHttpBoundary = async (url, init) => {
            const { pathname } = new URL(url);
            if (pathname === '/v2/sessions/lookup-by-tags') {
                asked.push(pathname);
                return Response.json({ sessions: session ? [(await (await row.handle(new URL('/v2/sessions/sent', url).href))!.json() as { session: unknown }).session] : [] });
            }
            if (pathname === '/v2/sessions/sent/pending') return Response.json({ pending: [] });
            const localId = /^\/v2\/sessions\/sent\/messages\/by-local-id\/([^/]+)$/.exec(pathname)?.[1];
            if (localId) {
                asked.push('message');
                return messageArrived ? Response.json({ message: { id: 'first', seq: 1, localId: decodeURIComponent(localId), messageRole: 'user', createdAt: 1, updatedAt: 1,
                    content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Fix the build' } } } } })
                    : Response.json({ error: 'Message not found' }, { status: 404 });
            }
            return coreHttp(pathname) ?? await row.handle(url, init) ?? null;
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA(`home-sent-${session}-${arrived}`, { applyConnectionManager: true }));
        const { storage } = await import('@/sync/domains/state/storage');
        await storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applySettingsLocal({ newSessionDraftEntryMode: 'resumePrevious' });
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = '00000000-0000-4000-8000-000000000943';
        const { flushSessionDraftLocally, getSessionComposerDraftSnapshot, getSessionDraftSnapshot, writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { captureNewSessionDraftLaunchCurrentness } = await import('../modules/newSessionDraftLifecycle');
        writeNewSessionDraft({ scope, draftId, materializationIntent: 'userEdit', patch: { text: 'Fix the build' } });
        captureNewSessionDraftLaunchCurrentness({ scope, draftId, launchUserAttemptId: 'sent-before-reload' });
        if (later) writeNewSessionDraft({ scope, draftId, materializationIntent: 'userEdit', patch: { text: later } });
        const address = { kind: 'newSession' as const, draftId };
        await flushSessionDraftLocally({ scope, address });
        rememberOrdinaryNewSessionDraftId(scope, draftId);
        const { HubComposerSection } = await import('@/components/hub/composer/HubComposerSection');
        const { NewSessionDraftsSection } = await import('@/components/sessions/shell/NewSessionDraftsSection');
        const { NewSessionShellHostProvider } = await import('@/components/sessions/new/navigation/newSessionEntry');
        const { DestinationInstanceContext } = await import('@/components/appShell/workspace/destinationInstanceContext');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const navigation = { push: routeBoundary.push, replace: routeBoundary.replace, back: () => {} };
        const screen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}>
            <DestinationInstanceContext.Provider value={{ tabId: 'home', ref: { kind: 'home', params: {} }, pathname: '/', focused: true, isFocused: () => true, visible: true, navigation }}>
                <NewSessionShellHostProvider>
                    {myWork ? <NewSessionDraftsSection /> : <HubComposerSection suggestions="none" />}
                </NewSessionShellHostProvider>
            </DestinationInstanceContext.Provider>
        </InjectedAuthProvider>);
        const opened = () => [...routeBoundary.replace.mock.calls, ...routeBoundary.push.mock.calls].filter(([path]) => String(path).includes('/session/'));
        const text = () => getSessionComposerDraftSnapshot(scope, address)?.composer.text.value ?? '';
        try {
            // Nobody touched the composer.
            await vi.waitFor(() => expect(asked).toContain(session ? 'message' : '/v2/sessions/lookup-by-tags'));
            if (lateMessage) {
                expect(text()).toBe('Fix the build');
                const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
                messageArrived = true;
                await act(async () => publishHomeAccountChange(homeAScopeId, ['sent'], { changeKinds: ['session'] }));
            }
            if (messageArrived) {
                await vi.waitFor(() => expect(text()).toBe(later));
                await vi.waitFor(() => expect(getSessionDraftSnapshot(scope, address)?.localSupplement.launchUserAttemptId).toBeFalsy());
                if (myWork) expect(Boolean(screen.findByTestId(`session-draft-row:new-session:${draftId}`))).toBe(Boolean(later));
                if (!myWork && !later) await vi.waitFor(() => expect(opened()).toHaveLength(1));
                else expect(opened()).toEqual([]);
            } else {
                await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)); });
                expect(text()).toBe('Fix the build');
                expect(composerText(screen.root.findByType(AgentInput))).toBe('Fix the build');
                expect(opened()).toEqual([]);
            }
            expect(sessionSpawnCalls()).toHaveLength(0);
        } finally { await screen.unmount(); }
    });

    it('keeps the Home composer mounted while a page covers its screen and back again', async () => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = async url => coreHttp(new URL(url).pathname);
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('covered-composer', { applyConnectionManager: true }));
        const { HubComposerSection } = await import('@/components/hub/composer/HubComposerSection');
        const { DestinationInstanceContext } = await import('@/components/appShell/workspace/destinationInstanceContext');
        const { NavigationContext } = await import('expo-router/build/react-navigation/native/index');
        const { NewSessionComposerCard } = await import('../components/NewSessionComposerCard');
        const navigation = { push: routeBoundary.push, replace: routeBoundary.replace, back: () => {} };
        // A covering page changes only native screen focus; the Home destination stays visible beneath it.
        const element = (screenFocused: boolean) => {
            screenFocusBoundary.focused = screenFocused;
            const screenNavigation = { isFocused: () => screenFocusBoundary.focused } as unknown as React.ContextType<typeof NavigationContext>;
            return <InjectedAuthProvider credentials={{ token: homeAToken }}>
                <NavigationContext.Provider value={screenNavigation}>
                    <DestinationInstanceContext.Provider value={{ tabId: 'home', ref: { kind: 'home', params: {} }, pathname: '/', focused: true, isFocused: () => true, visible: true, navigation }}>
                        <HubComposerSection suggestions="tiles" />
                    </DestinationInstanceContext.Provider>
                </NavigationContext.Provider>
            </InjectedAuthProvider>;
        };
        const screen = await renderScreen(element(true));
        try {
            await act(async () => { screen.findByTestId('hub-composer.open')!.props.onFocus(); });
            await vi.waitFor(() => expect(screen.root.findAllByType(NewSessionComposerCard)).toHaveLength(1));
            const composer = screen.root.findByType(NewSessionComposerCard);
            let rebuilt = 0;
            for (let index = 0; index < 3; index += 1) {
                await screen.update(element(false));
                await screen.update(element(true));
                await flushHookEffects();
                const shown = screen.root.findAllByType(NewSessionComposerCard);
                expect(shown).toHaveLength(1);
                if (shown[0] !== composer) rebuilt += 1;
            }
            expect(rebuilt).toBe(0);
        } finally {
            screenFocusBoundary.focused = true;
            await screen.unmount();
        }
    });

    it('reads no Machine census when the Home composer regains focus; Machine changes arrive by push', async () => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        let censusReads = 0;
        sessionHttpBoundary = async url => {
            const path = new URL(url).pathname;
            if (path === '/v1/machines') { censusReads += 1; return null; }
            return coreHttp(path);
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('census-focus', { applyConnectionManager: true }));
        const { HubComposerSection } = await import('@/components/hub/composer/HubComposerSection');
        const { DestinationInstanceContext } = await import('@/components/appShell/workspace/destinationInstanceContext');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const navigation = { push: routeBoundary.push, replace: routeBoundary.replace, back: () => {} };
        // Native screen focus is the navigation boundary this file doubles: a return to Home is modelled by
        // the composer leaving and standing again, which runs its focus effects as a real return does.
        const element = (shown: boolean) => <InjectedAuthProvider credentials={{ token: homeAToken }}>
            <DestinationInstanceContext.Provider value={{ tabId: 'home', ref: { kind: 'home', params: {} }, pathname: '/', focused: true, isFocused: () => true, visible: true, navigation }}>
                {shown ? <HubComposerSection suggestions="tiles" /> : null}
            </DestinationInstanceContext.Provider>
        </InjectedAuthProvider>;
        // Each return comes well after any staleness window: the clock is the only boundary moved.
        const realNow = Date.now.bind(Date);
        let offsetMs = 0;
        const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offsetMs);
        const screen = await renderScreen(element(true));
        try {
            await act(async () => { screen.findByTestId('hub-composer.open')!.props.onFocus(); });
            await vi.waitFor(() => expect(screen.root.findAllByType(AgentInput)).toHaveLength(1));
            await flushHookEffects();
            const settled = censusReads;
            for (let index = 0; index < 3; index += 1) {
                offsetMs += 60_000;
                await screen.update(element(false));
                await screen.update(element(true));
                await act(async () => { screen.findByTestId('hub-composer.open')!.props.onFocus(); });
                await vi.waitFor(() => expect(screen.root.findAllByType(AgentInput)).toHaveLength(1));
                await flushHookEffects();
                await act(async () => { await new Promise<void>(resolve => setImmediate(resolve)); });
            }
            expect(censusReads - settled).toBe(0);
        } finally {
            clock.mockRestore();
            await screen.unmount();
        }
    });

    it.each(['disabled', 'waived', 'defaultApproved', 'defaultRejected', 'retargeted', 'pointerChanged'] as const)('routes the composer delete through the %s Action policy', async policy => {
        const { normalizeActionsSettingsV1} = await import('@happier-dev/protocol/actions/actionSettings');
        const { SessionDraftMutateRequestV2Schema, SessionDraftMutateResponseV2Schema } = await import('@happier-dev/protocol/drafts/sessionDraftsV2');
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        const features = createRootLayoutFeaturesResponse({ features: { sessions: { drafts: { enabled: true } } } });
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        const draftId = '00000000-0000-4000-8000-000000000931';
        const address = { kind: 'newSession' as const, draftId };
        const replacementDraftId = '00000000-0000-4000-8000-000000000932';
        const heldDelete = createDeferred<void>();
        const holdDeletion = policy === 'retargeted' || policy === 'pointerChanged';
        const mutations: unknown[] = [];
        const records = new Map<string, import('@happier-dev/protocol/drafts/sessionDraftsV2').SessionDraftRecordV2>();
        sessionHttpBoundary = async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v1/features' || path === '/v1/features/authenticated') return Response.json({ ...features,
                capabilities: { ...features.capabilities,
                    serverIdentity: { serverIdentityId: profiles.getActiveServerSnapshot().serverId } } });
            if (path === '/v2/account/session-drafts/list') return Response.json({ items: [] });
            if (path === '/v2/account/session-drafts/read') {
                const { address: requestedAddress } = JSON.parse(String(init?.body));
                const record = records.get(requestedAddress.draftId);
                return Response.json(record ? { status: record.content === null ? 'deleted' : 'present', record } : { status: 'absent' });
            }
            if (path === '/v1/account/session-drafts/mutate' || path === '/v2/account/session-drafts/mutate') {
                const input = SessionDraftMutateRequestV2Schema.parse(JSON.parse(String(init?.body)));
                // A draft autosave and its later tombstone share this endpoint.
                // Preserve normal saves and hold only the deletion this case owns.
                if (input.content === null) {
                    mutations.push(input);
                    if (holdDeletion) await heldDelete.promise;
                }
                const result = SessionDraftMutateResponseV2Schema.parse({ status: 'updated', record: {
                    address: input.address, revision: input.expectedRevision === 'absent' ? 1 : input.expectedRevision + 1,
                    createdAt: 1, updatedAt: 2, content: input.content,
                } });
                if (result.status === 'updated' && result.record.address.kind === 'newSession') {
                    records.set(result.record.address.draftId, result.record);
                }
                return Response.json(result);
            }
            return coreHttp(path);
        };
        accountHttpSettings = { actionsSettingsV1: normalizeActionsSettingsV1(policy === 'disabled'
            ? { v: 1, actions: { 'session.draft.delete': { enabled: false } } }
            : policy === 'waived' || holdDeletion ? { v: 1, approvalWaivedSurfaces: { 'session.draft.delete': ['ui'] } }
                : { v: 1 }) };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA(`composer-delete-${policy}`, { applyConnectionManager: true }));
        const { storage } = await import('@/sync/domains/state/storage');
        await storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        routeBoundary.params = { draftId, draftOrigin: 'ordinary' };
        const { NewSessionScreen } = await import('../NewSessionScreen');
        const { NewSessionDraftComposerActions } = await import('@/components/sessions/drafts/NewSessionDraftComposerActions');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const { getSessionDraftSnapshot, writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const element = () => React.createElement(InjectedAuthProvider, { credentials: { token: homeAToken },
            children: React.createElement(NewSessionScreen, { presentation: 'embedded' }) });
        const screen = await renderScreen(element());
        modalBoundary.show.mockClear();
        try {
            await vi.waitFor(() => expect(screen.root.findAllByType(AgentInput)).toHaveLength(1));
            const scope = { serverId: homeAScopeId, accountId: 'account-a' };
            let interactionSettingsPublications = 0;
            const stopSettingsCount = storage.subscribe((current, previous) => {
                if (current.settings !== previous.settings) {
                    interactionSettingsPublications++;
                }
            });
            await act(async () => { writeNewSessionDraft({ scope, draftId, materializationIntent: 'userEdit', patch: { text: 'Keep exact composer scope' } }); });
            await vi.waitFor(() => expect(screen.findAllByType(NewSessionDraftComposerActions)).toHaveLength(1));
            stopSettingsCount();
            expect(interactionSettingsPublications).toBe(0);
            // The deletion transport contract requires a remote record. Local-only
            // drafts can disappear without a tombstone; a Settings echo is not a flush.
            await act(async () => { await saveForegroundDraft(scope, address); });
            expect(records.has(draftId)).toBe(true);
            if (holdDeletion) {
                let deletion!: Promise<void>;
                await act(async () => { deletion = screen.findByType(NewSessionDraftComposerActions).props.onDelete(); });
                await vi.waitFor(() => expect(mutations).toMatchObject([{ address, content: null }]));
                await act(async () => {
                    rememberOrdinaryNewSessionDraftId(scope, replacementDraftId);
                    if (policy === 'retargeted') {
                        writeNewSessionDraft({ scope, draftId: replacementDraftId, materializationIntent: 'userEdit', patch: { text: 'Replacement composer' } });
                        routeBoundary.params = { draftId: replacementDraftId, draftOrigin: 'ordinary' };
                    }
                });
                if (policy === 'retargeted') {
                    await screen.update(element());
                    await vi.waitFor(() => expect(composerText(screen.root.findByType(AgentInput))).toBe('Replacement composer'));
                }
                await act(async () => { heldDelete.resolve(); await deletion; });
                expect(records.get(draftId)?.content).toBeNull();
                expect(readOrdinaryNewSessionDraftId(scope)).toBe(replacementDraftId);
                if (policy === 'retargeted') {
                    expect(routeBoundary.replace).not.toHaveBeenCalled();
                    expect(composerText(screen.root.findByType(AgentInput))).toBe('Replacement composer');
                } else expect(routeBoundary.replace).toHaveBeenCalledTimes(1);
                expect(getSessionDraftSnapshot(scope, address)).toBeNull();
                return;
            }
            if (policy === 'defaultApproved' || policy === 'defaultRejected') {
                let deletion!: Promise<void>;
                await act(async () => { deletion = screen.findByType(NewSessionDraftComposerActions).props.onDelete(); });
                const review = await readDraftDeletionReview();
                expect(mutations).toEqual([]);
                await act(async () => { review.onAnswer(policy === 'defaultApproved'); await deletion; });
            } else {
                await act(async () => { await screen.findByType(NewSessionDraftComposerActions).props.onDelete(); });
                expect(modalBoundary.show).not.toHaveBeenCalled();
            }
            if (policy === 'disabled' || policy === 'defaultRejected') {
                expect(getSessionDraftSnapshot(scope, address)).not.toBeNull();
                expect(mutations).toEqual([]);
                expect(routeBoundary.replace).not.toHaveBeenCalled();
            } else {
                expect(getSessionDraftSnapshot(scope, address)).toBeNull();
                expect(mutations).toMatchObject([{ address, content: null }]);
                expect(routeBoundary.replace).toHaveBeenCalledTimes(1);
            }
        } finally { heldDelete.resolve(); await screen.unmount(); }
    });

    async function primeMachinePoolsFeature(serverIds: readonly string[], enabled: boolean) {
        const { buildServerFeaturesResponse } = await import('@/hooks/server/serverFeaturesTestUtils');
        const { primeServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const features = buildServerFeaturesResponse();
        const featuresWithPools = {
            ...features,
            features: {
                ...features.features,
                machines: { ...features.features.machines, pools: { enabled } },
            },
        };
        for (const serverId of serverIds) {
            primeServerFeaturesSnapshot({
                serverId,
                snapshot: { status: 'ready', features: featuresWithPools },
            });
        }
    }

    it('restores and persists an exact Gemini Provider model through the New Session screen', async () => {
        const { ASSET_PACK_ARTIFACT_KIND_V1 } = await import('@happier-dev/protocol/artifacts/artifactKindV1');
        const { packAssetKey } = await import('@/components/store/catalog/resolveAssetPackPickerData');
        const { storage } = await import('@/sync/domains/state/storage');
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = url => {
            const path = new URL(url).pathname;
            return path === '/v1/machines' ? Response.json([]) : coreHttp(path);
        };
        accountHttpSettings = { useEnhancedSessionWizard: true };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('gemini-provider-restore', { applyConnectionManager: true }));
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        await act(async () => { await sync!.fetchArtifactsList(); });
        const { SessionModelSelectionV1Schema } = await import('@happier-dev/protocol/providers/selection/v1');
        const selection = SessionModelSelectionV1Schema.parse({ v: 1, updatedAt: 123, ref: {
            agentTargetKey: 'agent:happier.agent.gemini/gemini',
            providerConnectionId: 'pc_01J00000000000000000000000', modelId: 'gateway/only',
        } });
        const expression = { kind: 'pack_asset' as const, packId: 'wizard-pack', assetId: 'wizard-stamp', version: '1', label: 'wizardstamp' };
        storage.getState().applyArtifacts([{
            id: expression.packId, title: 'Wizard Pack', isDecrypted: true,
            rawHeader: { kind: ASSET_PACK_ARTIFACT_KIND_V1, title: 'Wizard Pack' },
            body: JSON.stringify({ kind: 'asset', version: expression.version, itemType: 'emoji', items: [{
                id: expression.assetId, label: expression.label, mediaType: 'image/png', contentBase64: 'cG5n',
            }] }),
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        }]);
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { flushSessionDraft, resetSessionDraftRepositoryForTests } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: 'Use this gateway model', selectedMachineId: null, selectedPath: null,
            selectedProfileId: null, selectedSecretId: null, agentType: 'gemini',
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.gemini', localId: 'gemini' } },
            modelSelection: selection, permissionMode: 'default', acpSessionModeId: null, updatedAt: 123,
        } });
        const { NewSessionScreen } = await import('../NewSessionScreen');
        const { NewSessionWizard } = await import('../components/NewSessionWizard');
        routeBoundary.params = { draftId };
        const element = () => React.createElement(InjectedAuthProvider, { credentials: { token: homeAToken },
            children: React.createElement(NewSessionScreen, { presentation: 'screen' }) });
        const screen = await renderScreen(element());
        try {
            await vi.waitFor(() => expect(screen.findByType(NewSessionWizard).props.agent.modelSelection).toEqual(selection));
            expect(screen.findByType(NewSessionWizard).props.agent.modelMode).toBe('gateway/only');
            const text = 'Use this gateway model :wizardstam';
            const editor = screen.findAllByTestId('new-session-composer-input').find(node =>
                typeof node.props.onStateChange === 'function' && typeof node.props.onChangeText === 'function');
            if (!editor) throw new Error('Expected the mounted Wizard editor');
            await act(async () => {
                editor.props.onFocus?.();
                editor.props.onChangeText(text);
                editor.props.onStateChange({ text, selection: { start: text.length, end: text.length } });
            });
            const row = `agent-input-command-menu:list:command-menu-root:option:expression:pack:${packAssetKey(expression)}`;
            await flushHookEffects();
            expect(screen.findByTestId(row)).not.toBeNull();
            await screen.pressByTestIdAsync(row);
            await flushHookEffects();
            expect(screen.findByType(NewSessionWizard).props.footer.composerDocument?.attachments).toEqual([
                expect.objectContaining({ value: expression }),
            ]);
            await act(async () => { screen.findByType(NewSessionWizard).props.profiles.openProfileEdit({ profileId: 'profile-edit' }); });
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.modelSelection).toEqual(selection);
            await flushSessionDraft({ scope, address: { kind: 'newSession', draftId } });
        } finally { await screen.unmount(); }
        resetSessionDraftRepositoryForTests();
        const reopened = await renderScreen(element());
        try {
            await vi.waitFor(() => expect(reopened.findByType(NewSessionWizard).props.agent.modelSelection).toEqual(selection));
            expect(reopened.findByType(NewSessionWizard).props.agent.modelMode).toBe('gateway/only');
            expect(reopened.findByType(NewSessionWizard).props.footer.composerDocument?.attachments).toEqual([
                expect.objectContaining({ value: expression }),
            ]);
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.modelSelection).toEqual(selection);
        } finally { await reopened.unmount(); }
    });

    it('reopens an exact Side Chat draft with the rich expression staged by its mounted composer', async () => {
        const { ASSET_PACK_ARTIFACT_KIND_V1 } = await import('@happier-dev/protocol/artifacts/artifactKindV1');
        const { packAssetKey } = await import('@/components/store/catalog/resolveAssetPackPickerData');
        const { storage } = await import('@/sync/domains/state/storage');
        const { flushSessionDraft, resetSessionDraftRepositoryForTests } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { SideChatDraft } = await import('../../sideChat/SideChatDraft');
        const { NewSessionComposerCard } = await import('../components/NewSessionComposerCard');
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = url => {
            const path = new URL(url).pathname;
            return path === '/v1/machines' ? Response.json([]) : coreHttp(path);
        };
        const arranged = await arrangeFocusedHomeA('side-chat-expression-reopen', { applyConnectionManager: true });
        await act(async () => { await sync!.fetchArtifactsList(); });
        const scope = { serverId: arranged.homeAScopeId, accountId: 'account-a' };
        const draftId = '00000000-0000-4000-8000-000000000959';
        const expression = { kind: 'pack_asset' as const, packId: 'side-chat-pack', assetId: 'side-chat-stamp', version: '1', label: 'sidechatstamp' };
        storage.getState().applyArtifacts([{
            id: expression.packId, title: 'Side Chat Pack', isDecrypted: true,
            rawHeader: { kind: ASSET_PACK_ARTIFACT_KIND_V1, title: 'Side Chat Pack' },
            body: JSON.stringify({ kind: 'asset', version: expression.version, itemType: 'emoji', items: [{
                id: expression.assetId, label: expression.label, mediaType: 'image/png', contentBase64: 'cG5n',
            }] }),
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        }]);
        const element = () => <InjectedAuthProvider credentials={arranged.credentials}>
            <SideChatDraft scope={scope} route={{ rendererId: null }} params={{ draftId }}
                onCreated={() => {}} onComposerAgentChange={() => {}} withdrawn={false} />
        </InjectedAuthProvider>;
        const screen = await renderScreen(element());
        try {
            await vi.waitFor(() => expect(screen.root.findAllByType(NewSessionComposerCard)).toHaveLength(1));
            const text = 'Ask from Side Chat :sidechatstam';
            const editor = screen.findAllByTestId('new-session-composer-input').find(node =>
                typeof node.props.onStateChange === 'function' && typeof node.props.onChangeText === 'function');
            if (!editor) throw new Error('Expected the mounted Side Chat editor');
            await act(async () => {
                editor.props.onFocus?.();
                editor.props.onChangeText(text);
                editor.props.onStateChange({ text, selection: { start: text.length, end: text.length } });
            });
            const row = `agent-input-command-menu:list:command-menu-root:option:expression:pack:${packAssetKey(expression)}`;
            await flushHookEffects();
            expect(screen.findByTestId(row)).not.toBeNull();
            await screen.pressByTestIdAsync(row);
            await flushHookEffects();
            expect(screen.findByType(NewSessionComposerCard).props.panelProps.composerDocument?.attachments).toEqual([
                expect.objectContaining({ value: expression }),
            ]);
            await flushSessionDraft({ scope, address: { kind: 'newSession', draftId } });
        } finally { await screen.unmount(); }
        resetSessionDraftRepositoryForTests();
        const reopened = await renderScreen(element());
        try {
            await vi.waitFor(() => expect(reopened.findByType(NewSessionComposerCard).props.panelProps.composerDocument?.attachments).toEqual([
                expect.objectContaining({ value: expression }),
            ]));
        } finally { await reopened.unmount(); }
    });

    it('changes the authoring model when an existing surface reopens a different Bot draft', async () => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = url => {
            const path = new URL(url).pathname;
            return path === '/v1/machines' ? Response.json([]) : coreHttp(path);
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('reopen-bot-identity', { applyConnectionManager: true }));
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const firstId = '00000000-0000-4000-8000-000000000931';
        const botId = '00000000-0000-4000-8000-000000000932';
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const baseDraft = { selectedMachineId: null, selectedPath: null, selectedProfileId: null, selectedSecretId: null,
            agentType: 'codex' as const, permissionMode: 'default' as const, acpSessionModeId: null, updatedAt: 1 };
        writeNewSessionDraftToRepository({ scope, draftId: firstId, materializationIntent: 'seeded', draft: { ...baseDraft, input: 'An ordinary question' } });
        writeNewSessionDraftToRepository({ scope, draftId: botId, materializationIntent: 'seeded', draft: { ...baseDraft,
            input: 'Look after releases', sessionName: 'Release captain', initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true } } });
        const { NewSessionScreen } = await import('../NewSessionScreen');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const { NewBotDraftHeader } = await import('@/components/sessions/bots/NewBotDraftHeader');
        routeBoundary.params = { draftId: firstId };
        const element = () => React.createElement(InjectedAuthProvider, { credentials: { token: homeAToken },
            children: React.createElement(NewSessionScreen, { presentation: 'screen' }) });
        const screen = await renderScreen(element());
        try {
            await vi.waitFor(() => expect(screen.root.findAllByType(AgentInput)).toHaveLength(1));
            expect(composerText(screen.root.findByType(AgentInput))).toBe('An ordinary question');
            expect(screen.findAllByType(NewBotDraftHeader)).toHaveLength(0);
            routeBoundary.params = { draftId: botId };
            await screen.update(element());
            await vi.waitFor(() => expect(composerText(screen.root.findByType(AgentInput))).toBe('Look after releases'));
            expect(screen.root.findAllByType(AgentInput)).toHaveLength(1);
            expect(screen.findByType(NewBotDraftHeader).props.botCreation.nameStore.getPrompt()).toBe('Release captain');
            await act(async () => { screen.root.findByType(AgentInput).props.onChangeText('Keep the release notes current'); });
            expect(readNewSessionDraftFromRepository({ scope, draftId: botId })?.input).toBe('Keep the release notes current');
            expect(readNewSessionDraftFromRepository({ scope, draftId: firstId })?.input).toBe('An ordinary question');
        } finally { await screen.unmount(); }
    });

    it('shows a Bot draft opened in the embedded composer under its own name, face and picker', async () => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = url => {
            const path = new URL(url).pathname;
            return path === '/v1/machines' ? Response.json([]) : coreHttp(path);
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('embedded-bot-identity', { applyConnectionManager: true }));
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const botId = '00000000-0000-4000-8000-000000000933';
        const { writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        writeNewSessionDraftToRepository({ scope, draftId: botId, materializationIntent: 'seeded', draft: { selectedMachineId: null, selectedPath: null,
            selectedProfileId: null, selectedSecretId: null, agentType: 'codex' as const, permissionMode: 'default' as const, acpSessionModeId: null, updatedAt: 1,
            input: 'Look after releases', sessionName: 'Release captain',
            initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true, botFace: { seed: 'embedded-bot-seed' } } } });
        const { NewSessionScreen } = await import('../NewSessionScreen');
        const { AgentInput } = await import('@/components/sessions/agentInput');
        const { NewBotDraftHeader } = await import('@/components/sessions/bots/NewBotDraftHeader');
        const { NewSessionEmbeddedHostProvider } = await import('../navigation/newSessionHost');
        const { useNewSessionEmbeddedHostState } = await import('../navigation/useNewSessionEmbeddedHostState');
        // The docked composer is the real New bot entry (Bots → New bot): it opens the Bot draft in its embedded host.
        function EmbeddedBotDraft() {
            const { host, replaceParams } = useNewSessionEmbeddedHostState();
            React.useEffect(() => { replaceParams({ draftId: botId }); }, [replaceParams]);
            return <NewSessionEmbeddedHostProvider host={host}><NewSessionScreen presentation="embedded" /></NewSessionEmbeddedHostProvider>;
        }
        const screen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}><EmbeddedBotDraft /></InjectedAuthProvider>);
        try {
            await vi.waitFor(() => expect(screen.root.findAllByType(AgentInput)).toHaveLength(1));
            await vi.waitFor(() => expect(screen.findAllByType(NewBotDraftHeader)).toHaveLength(1));
            expect(screen.findByType(NewBotDraftHeader).props.botCreation.nameStore.getPrompt()).toBe('Release captain');
            expect(screen.findByType(NewBotDraftHeader).props.botCreation.face?.seed).toBe('embedded-bot-seed');
        } finally { await screen.unmount(); }
    });

    it('exposes a leaf-local Bot name editor that persists edits and reopens an automatic empty title', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        routeBoundary.params = {};
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { resetSessionDraftRepositoryForTests } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: '', sessionName: 'First title', initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true },
            selectedMachineId: null, selectedPath: null, selectedProfileId: null, selectedSecretId: null,
            agentType: 'codex', permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
        } });
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId });
        try {
            const editor = hook.getCurrent().botCreation;
            expect(editor?.nameStore.getPrompt()).toBe('First title');
            if (!editor) throw new Error('Expected Bot creation editor model');
            socketBoundary.emits.mockClear();
            await act(async () => { editor.onSessionNameChange('Second title'); });
            expect(editor.nameStore.getPrompt()).toBe('Second title');
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.sessionName).toBe('Second title');
            await act(async () => { editor.onSessionNameChange(''); });
            expect(editor.nameStore.getPrompt()).toBe('');
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.sessionName).toBe('');
            expect(socketBoundary.emits).not.toHaveBeenCalled();
        } finally { await hook.unmount(); }
        resetSessionDraftRepositoryForTests();
        const reopened = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId });
        try {
            expect(reopened.getCurrent().botCreation?.nameStore.getPrompt()).toBe('');
            expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({
                sessionName: '', initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true },
            });
        } finally { await reopened.unmount(); }
    });

    it('offers Instructions creation before the first Bot input and opens its selected document in the existing editor', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        routeBoundary.params = {};
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: '', sessionName: 'Caretaker', initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true },
            selectedMachineId: null, selectedPath: null, selectedProfileId: null, selectedSecretId: null,
            agentType: 'codex', permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
        } });
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => scope.accountId, encryptionMode: 'plain' });
        artifactHttpBoundary = (url, init) => {
            const requestUrl = new URL(url);
            return requestUrl.origin === new URL(homeA.serverUrl).origin
                ? artifacts.handle(`${requestUrl.pathname}${requestUrl.search}`, init) : null;
        };
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId });
        const model = hook.getCurrent();
        if (model.variant !== 'simple') throw new Error('Bot creation must use the ordinary composer');
        const screen = await renderScreen(<View>{renderInstructionsMenu(model.simpleProps)}</View>);
        try {
            expect(artifacts.list()).toHaveLength(0);
            expect(screen.findByTestId('new-session-instructions-attach')).not.toBeNull();
            const create = screen.findByTestId('new-session-instructions-create');
            expect(create).not.toBeNull();
            await act(async () => { await create!.props.onPress(); });
            expect(artifacts.list()).toHaveLength(1);
            const stored = readNewSessionDraftFromRepository({ scope, draftId });
            const entry = stored?.promptStack?.find(candidate => candidate.id === 'session.instructions');
            expect(entry).toMatchObject({ enabled: true, required: true, ref: { kind: 'doc', serverId: homeAScopeId } });
            const { promptCollectionItemHref } = await import('@/components/settings/prompts/collection/promptCollectionModel');
            expect(routeBoundary.push).toHaveBeenCalledWith(promptCollectionItemHref('doc', entry!.ref.artifactId, { serverId: homeAScopeId }));
            expect(stored?.input).toBe('');
            expect(stored?.instructionsDraft).toBeNull();
        } finally { await screen.unmount(); await hook.unmount(); }
    });

    it('keeps Instructions editing local and reopens the authored draft without creating an Artifact', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        routeBoundary.params = {};
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { resetSessionDraftRepositoryForTests } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: '', sessionName: 'Caretaker', initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true },
            selectedMachineId: null, selectedPath: null, selectedProfileId: null, selectedSecretId: null,
            agentType: 'codex', permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
        } });
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId });
        const draft = { title: 'Caretaker instructions', markdown: 'Preserve the remit.' };
        try {
            const editor = hook.getCurrent().instructionsCreation;
            expect(editor?.getDraft()).toBeNull();
            if (!editor) throw new Error('Expected lazy Instructions editor model');
            const artifactReads = () => socketBoundary.fetches.mock.calls.filter(([url]) => String(url).includes('/artifacts'));
            const beforeArtifacts = artifactReads().length;
            socketBoundary.emits.mockClear();
            await act(async () => { editor.onDraftChange(draft); });
            expect(editor.titleStore.getPrompt()).toBe(draft.title);
            expect(editor.markdownStore.getPrompt()).toBe(draft.markdown);
            expect(editor.getDraft()).toEqual(draft);
            expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({ instructionsDraft: draft });
            expect(readNewSessionDraftFromRepository({ scope, draftId })).not.toHaveProperty('promptStack');
            expect(artifactReads()).toHaveLength(beforeArtifacts);
            expect(socketBoundary.emits).not.toHaveBeenCalled();
        } finally { await hook.unmount(); }
        resetSessionDraftRepositoryForTests();
        const reopened = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId });
        try { expect(reopened.getCurrent().instructionsCreation?.getDraft()).toEqual(draft); }
        finally { await reopened.unmount(); }
    });

    it.each(['approve', 'reject'] as const)('settles Instructions Create through its native approval review (%s)', async decision => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        routeBoundary.params = {};
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: '', sessionName: 'Reviewed caretaker', initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true },
            selectedMachineId: null, selectedPath: null, selectedProfileId: null, selectedSecretId: null,
            agentType: 'codex', permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
        } });
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => scope.accountId, encryptionMode: 'plain' });
        artifactHttpBoundary = (url, init) => {
            const requestUrl = new URL(url);
            return requestUrl.origin === new URL(homeA.serverUrl).origin
                ? artifacts.handle(`${requestUrl.pathname}${requestUrl.search}`, init) : null;
        };
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId });
        const { storage } = await import('@/sync/domains/state/storage');
        const { settingsParse } = await import('@/sync/domains/settings/settings');
        const originalSettings = storage.getState().settings;
        const approvalSettings = settingsParse({
            ...storage.getState().settings,
            actionsSettingsV1: { v: 1, actions: { 'prompt_doc.create': { approvalRequiredSurfaces: ['ui'] } } },
        });
        accountHttpSettings = approvalSettings;
        await act(async () => { storage.getState().applySettingsForScope(scope, approvalSettings, 2); });
        const model = hook.getCurrent();
        if (model.variant !== 'simple') throw new Error('Expected ordinary Bot composer');
        const screen = await renderScreen(<View>{renderInstructionsMenu(model.simpleProps)}</View>);
        const { decodePlainArtifactStoredContent } = await import('@happier-dev/protocol/storage/artifactStoredContent');
        const rowsOfKind = (kind: string) => artifacts.list().filter(row => {
            const header = decodePlainArtifactStoredContent(row.header);
            return header && typeof header === 'object' && 'kind' in header && header.kind === kind;
        });
        modalBoundary.show.mockClear();
        let answer: ((confirmed: boolean) => void) | undefined;
        let creating: Promise<unknown> | undefined;
        try {
            act(() => { creating = screen.findByTestId('new-session-instructions-create')!.props.onPress(); });
            await vi.waitFor(() => expect(modalBoundary.show).toHaveBeenCalledTimes(1));
            const review = modalBoundary.show.mock.calls[0]![0] as import('@/modal/types').CustomModalConfig;
            const reviewProps = review.props as { actionId: string; serverId: string; onAnswer(confirmed: boolean): void };
            expect(reviewProps).toMatchObject({ actionId: 'prompt_doc.create', serverId: homeAScopeId });
            expect(reviewProps.onAnswer).toBeTypeOf('function');
            answer = reviewProps.onAnswer;
            expect(rowsOfKind('approval_request.v1')).toHaveLength(0);
            expect(rowsOfKind('prompt_doc.v2')).toHaveLength(0);
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.instructionsDraft).toEqual({ title: 'Reviewed caretaker', markdown: '' });
            expect(routeBoundary.push).not.toHaveBeenCalled();
            expect(screen.findByTestId('new-session-instructions-create')?.props.disabled).toBe(true);
            await act(async () => { answer!(decision === 'approve'); await creating; });
            if (decision === 'approve') {
                await vi.waitFor(() => expect(readNewSessionDraftFromRepository({ scope, draftId })?.promptStack)
                    .toMatchObject([{ id: 'session.instructions', ref: { artifactId: rowsOfKind('prompt_doc.v2')[0]!.id, serverId: homeAScopeId } }]));
                expect(rowsOfKind('prompt_doc.v2')).toHaveLength(1);
                expect(readNewSessionDraftFromRepository({ scope, draftId })?.instructionsDraft).toBeNull();
                expect(routeBoundary.push).toHaveBeenCalledTimes(1);
                expect(screen.findByTestId('new-session-instructions-detach')).not.toBeNull();
            } else {
                expect(rowsOfKind('prompt_doc.v2')).toHaveLength(0);
                expect(readNewSessionDraftFromRepository({ scope, draftId })?.instructionsDraft).toEqual({ title: 'Reviewed caretaker', markdown: '' });
                expect(routeBoundary.push).not.toHaveBeenCalled();
                expect(screen.findByTestId('new-session-instructions.failed')).not.toBeNull();
                expect(screen.findByTestId('new-session-instructions-create')?.props.disabled).toBe(false);
            }
        } finally {
            answer?.(false);
            await screen.unmount(); await hook.unmount(); await creating;
            storage.getState().applySettingsForScope(scope, originalSettings, 3);
        }
    });

    it.each(['attach', 'detach', 'neighbor-only', 'newer-authoring'] as const)('keeps newer Instructions %s and neighboring context when Create acknowledges late', async intent => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        routeBoundary.params = {};
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository, writeNewSessionInstructionsToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: '', sessionName: 'Caretaker', initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true },
            selectedMachineId: null, selectedPath: null, selectedProfileId: null, selectedSecretId: null,
            agentType: 'codex', permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
        } });
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => scope.accountId, encryptionMode: 'plain' });
        artifactHttpBoundary = (url, init) => {
            const requestUrl = new URL(url);
            return requestUrl.origin === new URL(homeA.serverUrl).origin
                ? artifacts.handle(`${requestUrl.pathname}${requestUrl.search}`, init) : null;
        };
        const acknowledgement = createDeferred<void>();
        artifacts.afterNextCreate(() => acknowledgement.promise);
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId });
        const model = hook.getCurrent();
        if (model.variant !== 'simple') throw new Error('Expected Bot composer');
        const screen = await renderScreen(<View>{renderInstructionsMenu(model.simpleProps)}</View>);
        let creating: Promise<unknown> | undefined;
        try {
            act(() => { creating = screen.findByTestId('new-session-instructions-create')!.props.onPress(); });
            await vi.waitFor(() => expect(artifacts.list()).toHaveLength(1));
            const sibling = { id: 'neighbor', ref: { kind: 'doc', serverId: homeAScopeId, artifactId: 'neighbor-doc' }, enabled: true, placement: 'system_append' } as const;
            const laterAuthoring = { title: 'Newer remit', markdown: 'Continue editing this draft' };
            await act(async () => {
                writeNewSessionInstructionsToRepository({ scope, draftId,
                    instructionsDraft: hook.getCurrent().instructionsCreation!.getDraft(), promptStack: [sibling] });
                if (intent === 'newer-authoring') hook.getCurrent().instructionsCreation!.onDraftChange(laterAuthoring);
                else if (intent !== 'neighbor-only') hook.getCurrent().instructionsCreation!.selectReference(intent === 'attach'
                    ? { kind: 'doc', serverId: homeAScopeId, artifactId: 'newer-selected-doc' } : null);
            });
            const currentStack = readNewSessionDraftFromRepository({ scope, draftId })!.promptStack;
            await act(async () => { acknowledgement.resolve(); await creating; });
            if (intent === 'neighbor-only' || intent === 'newer-authoring') {
                expect(readNewSessionDraftFromRepository({ scope, draftId })?.promptStack).toMatchObject([
                    ...currentStack!, { id: 'session.instructions', ref: { artifactId: artifacts.list()[0]!.id } },
                ]);
                if (intent === 'neighbor-only') expect(routeBoundary.push).toHaveBeenCalledTimes(1);
                else expect(routeBoundary.push).not.toHaveBeenCalled();
            } else {
                expect(readNewSessionDraftFromRepository({ scope, draftId })?.promptStack).toEqual(currentStack);
                expect(routeBoundary.push).not.toHaveBeenCalled();
            }
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.instructionsDraft).toEqual(intent === 'newer-authoring' ? laterAuthoring : null);
            expect(artifacts.list()).toHaveLength(1);
            expect(screen.findByTestId('new-session-instructions.failed')).toBeNull();
        } finally { acknowledgement.resolve(); await creating; await screen.unmount(); await hook.unmount(); }
    });

    it.each([false, true])('keeps a late Instructions Save in its captured draft and preserves newer authoring (replaceDraft=%s)', async replaceDraft => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        routeBoundary.params = {};
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const firstId = crypto.randomUUID();
        const secondId = crypto.randomUUID();
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const blank = { input: '', selectedMachineId: null, selectedPath: null, selectedProfileId: null, selectedSecretId: null,
            agentType: 'codex', permissionMode: 'default', acpSessionModeId: null, updatedAt: 1 } as const;
        for (const draftId of [firstId, secondId]) writeNewSessionDraftToRepository({ scope, draftId,
            materializationIntent: 'seeded', draft: blank });
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => scope.accountId, encryptionMode: 'plain' });
        artifactHttpBoundary = (url, init) => {
            const requestUrl = new URL(url);
            return requestUrl.origin === new URL(homeA.serverUrl).origin
                ? artifacts.handle(`${requestUrl.pathname}${requestUrl.search}`, init) : null;
        };
        const acknowledgement = createDeferred<void>();
        artifacts.afterNextCreate(() => acknowledgement.promise);
        let hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId: firstId });
        socketBoundary.emits.mockClear();
        let save: ReturnType<NonNullable<ReturnType<typeof hook.getCurrent>['instructionsCreation']>['saveDraft']> | undefined;
        try {
            await act(async () => {
                const editor = hook.getCurrent().instructionsCreation;
                if (!editor) throw new Error('Expected Instructions editor');
                editor.onDraftChange({ title: 'First remit', markdown: 'First document' });
                save = editor.saveDraft();
                await vi.waitFor(() => expect(artifacts.list()).toHaveLength(1));
            });
            if (replaceDraft) {
                // New Session owns a stable draft id for its mounted lifetime;
                // replacing the route opens a new model, not new props on it.
                await hook.unmount();
                hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId: secondId });
            }
            const secondDraft = { title: 'Second remit', markdown: 'Keep this unsaved draft' };
            await act(async () => { hook.getCurrent().instructionsCreation?.onDraftChange(secondDraft); });
            await act(async () => { acknowledgement.resolve(); await save; });
            expect(hook.getCurrent().instructionsCreation?.getDraft()).toEqual(secondDraft);
            const activeDraftId = replaceDraft ? secondId : firstId;
            expect(readNewSessionDraftFromRepository({ scope, draftId: activeDraftId })).toMatchObject({ instructionsDraft: secondDraft });
            if (replaceDraft) expect(readNewSessionDraftFromRepository({ scope, draftId: secondId })).not.toHaveProperty('promptStack');
            expect(readNewSessionDraftFromRepository({ scope, draftId: firstId })).toMatchObject({ instructionsDraft: replaceDraft ? null : secondDraft,
                promptStack: [{ id: 'session.instructions', ref: { kind: 'doc', serverId: homeAScopeId, artifactId: artifacts.list()[0]!.id } }] });
            expect(socketBoundary.emits).not.toHaveBeenCalled();
        } finally { acknowledgement.resolve(); await save; await hook.unmount(); }
    });

    it('refuses a captured Instructions Save after another Account signs into the same Home', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        routeBoundary.params = {};
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const authored = { title: 'Private A remit', markdown: 'Only Account A may create this document.' };
        const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'account-b', encryptionMode: 'plain' });
        artifactHttpBoundary = (url, init) => {
            const requestUrl = new URL(url);
            return requestUrl.origin === new URL(homeA.serverUrl).origin
                ? artifacts.handle(`${requestUrl.pathname}${requestUrl.search}`, init) : null;
        };
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId });
        try {
            await act(async () => { hook.getCurrent().instructionsCreation?.onDraftChange(authored); });
            const capturedSave = hook.getCurrent().instructionsCreation?.saveDraft;
            if (!capturedSave) throw new Error('Expected captured Instructions Save');
            const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
            const lifetimeA = captureActiveServerAccountScopeLifetime();
            if (!lifetimeA) throw new Error('Expected Account A lifetime');
            let result: Awaited<ReturnType<typeof capturedSave>> = null;
            await act(async () => {
                const token = tokenFor('account-b');
                expect(await TokenStorage.setCredentialsForServerUrl(homeA.serverUrl, { serverId: homeAScopeId }, { token })).toBe(true);
                await sync!.switchServer({ token });
                (await import('@/sync/runtime/orchestration/appliedActiveServerRuntime')).publishAppliedActiveServerSnapshot(profiles.getActiveServerSnapshot());
                expect(lifetimeA.isCurrent()).toBe(false);
                expect(captureActiveServerAccountScopeLifetime()?.scope).toEqual({ serverId: homeAScopeId, accountId: 'account-b' });
                // Connection restoration precedes React's next committed leaf.
                // An event on that captured editor must not borrow B's Account.
                result = await capturedSave();
            });
            expect(result, JSON.stringify(result)).toMatchObject({ createdRef: null,
                result: { ok: false, errorCode: 'action_account_scope_changed' } });
            expect(artifacts.list()).toHaveLength(0);
            expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({ instructionsDraft: authored });
        } finally { await hook.unmount(); }
    });

    it('refuses captured Bot Instructions Send after the Account changes during ordinary launch custody', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        routeBoundary.params = { machineId: 'machine-b', directory: '/workspace/project', spawnServerId: homeAScopeId };
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const { writeNewSessionDraftToRepository, readNewSessionDraftFromRepository } =
            await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: '', sessionName: 'Private A helper', initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true },
            promptStack: [{ id: 'session.instructions', ref: { kind: 'doc', serverId: homeAScopeId, artifactId: 'account-a-remit' },
                enabled: true, required: true, placement: 'system_append' }], instructionsDraft: null,
            selectedMachineId: 'machine-b', selectedPath: '/workspace/project', targetServerId: homeAScopeId,
            selectedProfileId: null, selectedSecretId: null, agentType: 'codex', backendTarget: { kind: 'backend', backendId: 'codex' },
            permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
        } });
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeAScopeId, draftId });
        const releaseCustody = createDeferred<void>();
        let custodyReached = false;
        pendingSpawnCustodyLock = { wait: releaseCustody.promise, requested: () => { custodyReached = true; } };
        let send: Promise<void> | undefined;
        try {
            socketBoundary.emits.mockClear();
            await act(async () => { send = Promise.resolve(readProductionCreateAction(hook.getCurrent())({ initialMessage: 'skip' })); });
            await vi.waitFor(() => expect(custodyReached, JSON.stringify(modalBoundary.alert.mock.calls)).toBe(true));
            expect(sessionSpawnCalls()).toEqual([]);
            await act(async () => {
                const token = tokenFor('account-b');
                expect(await TokenStorage.setCredentialsForServerUrl(homeA.serverUrl, { serverId: homeAScopeId }, { token })).toBe(true);
                await sync!.switchServer({ token });
                (await import('@/sync/runtime/orchestration/appliedActiveServerRuntime')).publishAppliedActiveServerSnapshot(profiles.getActiveServerSnapshot());
            });
            await act(async () => { releaseCustody.resolve(); await send; });
            const spawns = sessionSpawnCalls();
            expect(spawns).toEqual([]);
            expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({
                sessionName: 'Private A helper', promptStack: [{ ref: { artifactId: 'account-a-remit' } }],
            });
        } finally {
            releaseCustody.resolve(); await send; pendingSpawnCustodyLock = null; await hook.unmount();
        }
    });

    it.each(['signed_out', 'other_home_focused'] as const)('admits the routed source Account rather than ambient focus when %s', async (sourceState) => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({ version: 1, activeTargetKind: 'server', activeTargetId: homeBScopeId, groups: [] });
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const { writeNewSessionDraftToRepository, readNewSessionDraftFromRepository } =
            await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: '', sessionName: 'Routed source helper', initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true },
            ...(sourceState === 'signed_out' ? { promptStack: [{ id: 'session.instructions',
                ref: { kind: 'doc', serverId: homeAScopeId, artifactId: 'source-a-remit' },
                enabled: true, required: true, placement: 'system_append' }] as const } : {}), instructionsDraft: null,
            selectedMachineId: 'machine-b', selectedPath: '/workspace/project', targetServerId: homeBScopeId,
            executionTarget: { kind: 'machine', target: { serverId: homeBScopeId, machineId: 'machine-b' } },
            selectedProfileId: null, selectedSecretId: null, agentType: 'codex', backendTarget: { kind: 'backend', backendId: 'codex' },
            permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
        } });
        routeBoundary.params = { draftServerId: homeAScopeId, draftAccountId: scope.accountId,
            machineId: 'machine-b', directory: '/workspace/project', spawnServerId: homeBScopeId };
        const { publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
        if (sourceState === 'other_home_focused') {
            await act(async () => {
                await profiles.setActiveServerId(homeBScopeId, { scope: 'device' });
                await profiles.setActiveServerId(homeBScopeId, { scope: 'tab' });
                await sync!.switchServer({ token: homeBToken });
                publishAppliedActiveServerSnapshot(profiles.getActiveServerSnapshot());
            });
        }
        const hook = await renderProductionCreateCaller({
            activeServerId: sourceState === 'other_home_focused' ? homeBScopeId : homeAScopeId,
            accountId: sourceState === 'other_home_focused' ? 'account-b' : scope.accountId,
            targetServerId: homeBScopeId, draftId,
        });
        try {
            await vi.waitFor(() => expect(hook.getCurrent().botCreation?.nameStore.getPrompt()).toBe('Routed source helper'));
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                expect(model.variant === 'simple' ? model.simpleProps.targetServerId : model.wizardProps.machine.serverId).toBe(homeBScopeId);
                expect(model.variant === 'simple' ? model.simpleProps.selectedMachineId : model.wizardProps.machine.selectedMachine?.id).toBe('machine-b');
            });
            const capturedSend = readProductionCreateAction(hook.getCurrent());
            socketBoundary.result = { type: 'pending', outcome: 'unknown', retryWithSameCreationKey: true };
            socketBoundary.emits.mockClear();
            await act(async () => {
                if (sourceState === 'signed_out') {
                    expect(await TokenStorage.removeCredentialsForServerUrl(homeA.serverUrl, { serverId: homeAScopeId })).toBe(true);
                    sync!.disconnectServer();
                    expect((await import('@/sync/domains/scope/activeServerAccountScope')).captureActiveServerAccountScopeLifetime()).toBeNull();
                }
                // The mounted source handler was captured before this React commit.
                await capturedSend({ initialMessage: 'skip' });
            });
            const spawns = sessionSpawnCalls();
            if (sourceState === 'signed_out') {
                expect(spawns).toEqual([]);
                // The page belongs to nobody by then: no dialog is left over it, and the draft below keeps everything.
                expect(modalBoundary.alert).not.toHaveBeenCalled();
            } else {
                expect(spawns).toHaveLength(1);
                expect(spawns[0]).toMatchObject({ serverUrl: homeB.serverUrl, token: homeBToken,
                    input: { title: 'Routed source helper', executionTarget: { serverId: homeBScopeId, machineId: 'machine-b' } } });
            }
            expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({ sessionName: 'Routed source helper',
                ...(sourceState === 'signed_out' ? { promptStack: [{ ref: { artifactId: 'source-a-remit' } }] } : {}) });
        } finally { await hook.unmount(); }
    });

    it('does not resurrect an authored temporary handoff after explicitly selecting Instructions', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        const { storeTempData } = await import('@/utils/sessions/tempDataStore');
        routeBoundary.params = { dataId: storeTempData({ instructionsDraft: { title: 'Old draft', markdown: 'Old unsaved body' } }) };
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const { writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: '', instructionsDraft: null, promptStack: [{ id: 'session.instructions',
                ref: { kind: 'doc', serverId: homeAScopeId, artifactId: 'saved-instructions' },
                enabled: true, required: true, placement: 'system_append' }],
            selectedMachineId: null, selectedPath: null, selectedProfileId: null, selectedSecretId: null,
            agentType: 'codex', permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
        } });
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId });
        try {
            expect(hook.getCurrent().instructionsCreation?.getDraft()).toBeNull();
            expect(hook.getCurrent().instructionsCreation?.markdownStore.getPrompt()).toBe('');
        } finally { await hook.unmount(); }
    });

    /** A one-byte package signed by a throwaway key that only this build trusts. */
    function signSourceRunner() {
        const archive = new Uint8Array([7]);
        const sha256 = createHash('sha256').update(archive).digest('hex');
        const name = 'happier-runner-v0.3.0-linux-x64.zip';
        const checksumsText = `${sha256}  ${name}\n# happier-artifact-v1 ${JSON.stringify({ name, sizeBytes: archive.byteLength,
            entries: [{ path: 'happier-runner', kind: 'file', sizeBytes: 1, mode: 0o755 }] })}\n`;
        const { privateKey, publicKey } = generateKeyPairSync('ed25519');
        const keyId = Buffer.alloc(8, 7);
        const signature = sign(null, Buffer.from(checksumsText), privateKey);
        const comment = 'fixture';
        const file = (label: string, ...parts: Uint8Array[]) => `untrusted comment: ${label}\n${Buffer.concat(parts).toString('base64')}`;
        return { archive, sha256, checksumsText,
            signatureFile: `${file(comment, Buffer.from('Ed'), keyId, signature)}\ntrusted comment: ${comment}\n${
                sign(null, Buffer.concat([signature, Buffer.from(comment)]), privateKey).toString('base64')}`,
            publicKeyFile: file(comment, Buffer.from('Ed'), keyId, publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)) };
    }

    async function runTemporaryTeamModelJourney(journey: 'acquisition' | 'create-activation' | 'replace-closed-launch' | 'switch-agent' | 'remembered-control' | 'launch' | 'reopen' | 'resume' | 'refresh-selection' | 'run-refresh-selection' | 'empty-team-models' | 'incompatible-team-models' | 'managed-preset' | 'managed-preset-empty' | 'exact-projected-model' | 'retained-incompatible-direct' | 'run-agent-readiness') {
        const replaceClosedLaunch = journey === 'replace-closed-launch';
        const incompatibleDirect = journey === 'retained-incompatible-direct';
        const runReadinessCase = journey === 'run-agent-readiness';
        const exactProjectionCase = journey === 'exact-projected-model' || runReadinessCase;
        const managedPresetCase = journey === 'managed-preset' || journey === 'managed-preset-empty';
        const noSelectableTeamModels = journey === 'empty-team-models' || journey === 'incompatible-team-models' || journey === 'managed-preset-empty';
        const createsActivation = journey === 'create-activation';
        const sourceCase = journey !== 'acquisition' && !createsActivation && !replaceClosedLaunch;
        const launchCase = journey === 'launch' || journey === 'reopen' || noSelectableTeamModels || incompatibleDirect;
        const retainedTeamSelection = journey === 'reopen' || incompatibleDirect || !sourceCase || managedPresetCase || noSelectableTeamModels;
        const resourceRevision = journey === 'resume' ? 0 : 7;
        if (launchCase || journey === 'resume' || runReadinessCase) socketBoundary.nativeSignInStatus = 'signedOut';
        if (runReadinessCase) socketBoundary.uninstalledAgentId = 'claude';
        // The first genuine Home baseline owns this preference. Re-publishing
        // changed bytes at the same Settings revision would correctly be ignored.
        const useEnhancedSessionWizard = !replaceClosedLaunch;
        accountHttpSettings = { useEnhancedSessionWizard };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA(
            managedPresetCase || replaceClosedLaunch ? journey : launchCase ? 'team-launch-signed-out' : 'temporary-account-capture',
            { applyConnectionManager: true }));
        // Account replacement during first-use acquisition is independent of
        // cross-Home selection. Keep this journey on its initiating Home; the
        // borrowed-Home material preparation contract is covered separately.
        homeB = homeA;
        homeBScopeId = homeAScopeId;
        homeBToken = homeAToken;
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { buildServerFeaturesResponse } = await import('@/hooks/server/serverFeaturesTestUtils');
        await vi.waitFor(() => expect(storage.getState().settings.useEnhancedSessionWizard).toBe(useEnhancedSessionWizard));
        const [{ tryWriteServerEnabledBitInPlace}, { CURRENT_ACCOUNT_STORED_CONTENT_PROTOCOL_VERSION}] = await Promise.all([import('@happier-dev/protocol/features/serverEnabledBit'), import('@happier-dev/protocol/clientCompatibility/accountStoredContentCompatibilityV1')]);
        const { bindHomeDomainActionHttpRequestV1 } = await import('@happier-dev/protocol/actions/homeDomainActionFamily');
        const { CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1, ConnectedAccountCatalogRowReadResponseV1Schema }
            = await import('@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1');
        const { PROVIDER_CONNECTIONS_ROWS_ROUTE_V1, ProviderConnectionsRowReadResponseV1Schema, splitProviderSettingsV1 }
            = await import('@happier-dev/protocol/providers/connections/connectionRowsV1');
        const { DEFAULT_PROVIDER_SETTINGS_V1 } = await import('@happier-dev/protocol/providers/settings/v1');
        const { projectProviderModelSourceStateV1 } = await import('@happier-dev/protocol/providers/binding-compatibility');
        const { teamCredentialDisplayNameFixture } = await import('@/dev/testkit/fixtures/teamFixtures');
        const { TeamsPageV1Schema, TeamCredentialResourceEntitledPageV1Schema, TeamCredentialResourceDiscoveryPageV1Schema,
            TeamCredentialResourceDiscoverInputV1Schema,
            TEAM_CREDENTIAL_RESOURCE_DISCOVERY_PATH_V1, TEAM_DIRECTORY_PAGE_LIMIT_DEFAULT_V1,
            NO_TEAM_CAPABILITIES_V1, resolveTeamAdmissionProjectionV1 } = await import('@happier-dev/protocol/teams');
        const { RunnerArtifactAvailabilityProjectionV1Schema } = await import('@happier-dev/protocol/ephemeralRunner/runnerArtifact');
        const { EPHEMERAL_RUNNER_ARTIFACTS_PATH_V1, EPHEMERAL_RUNNER_ACTIVATIONS_PATH_V1, EPHEMERAL_RUNNER_CREATOR_RECIPIENT_PATH_V1 } = await import('@happier-dev/protocol/ephemeralRunner/routes');
        const { writeNewSessionDraft, writeSessionDraftLocalSupplement } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { ACP_CATALOG_ROWS_ROUTE_V1 } = await import('@happier-dev/protocol/acp/catalog/catalogRowsV1');
        const scope = { serverId: homeBScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const activationId = replaceClosedLaunch ? crypto.randomUUID() : null;
        routeBoundary.params = { spawnServerId: homeBScopeId, draftServerId: homeBScopeId, draftAccountId: scope.accountId,
            backendTargetKey: 'agent:happier.agent.codex/codex',
            ...(exactProjectionCase ? { machineId: 'machine-b' } : {}) };
        writeNewSessionDraft({ scope, draftId, materializationIntent: 'userEdit', patch: {
            ...(launchCase ? { selectedPath: '/workspace/project' } : {}),
            text: 'Prepare on the original target Account', authoring: { agentTarget: { kind: 'agent',
                identity: { pluginId: 'happier.agent.codex', localId: 'codex' } }, profileId: null,
                ...(managedPresetCase ? { modelSelection: { v: 2, updatedAt: 1, ref: {
                    source: 'team_resource', agentTargetKey: 'agent:happier.agent.codex/codex', modelId: 'gpt-5',
                    teamId: 'runner-team', resourceId: 'runner-resource', expectedResourceRevision: resourceRevision, deliveryMode: 'brokered',
                } } } : retainedTeamSelection ? { modelSelection: { v: 1, updatedAt: 1, ref: {
                    agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId: 'gpt-5',
                } } } : {}),
                ...(activationId ? { temporaryComputerActivationRef: { v: 1, activationId, createdOnDeviceLabel: 'Creating device' } } : {}),
                executionTarget: sourceCase
                    ? { kind: 'machine', target: { serverId: homeBScopeId, machineId: 'machine-b' } }
                    : { kind: 'temporary_computer', serverId: homeBScopeId,
                        artifactTarget: 'linux-x64', workspace: { kind: 'choose_on_endpoint' } } },
        } });
        if (retainedTeamSelection) writeSessionDraftLocalSupplement({ scope, address: { kind: 'newSession', draftId },
            patch: { newSessionLocalState: { teamCredentialBindings: [{ v: 1, slot: { kind: 'provider_model' },
                teamId: 'runner-team', resourceId: 'runner-resource', expectedResourceRevision: 7, deliveryMode: incompatibleDirect ? 'direct' : 'brokered' }] } } });
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        if (noSelectableTeamModels) {
            const persisted = readNewSessionDraftFromRepository({ scope, draftId });
            if (!persisted) throw new Error('Expected the Team-bound authoring draft');
            const { buildNewSessionAuthoringDraftFromPersistedDraft, buildNewSessionTempDataFromAuthoringDraft } =
                await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
            const connectedServices = { v: 2 as const, bindingsByServiceId: {
                'happier.agent.codex/openai-codex': { source: 'team_resource' as const,
                    resourceId: 'runner-resource', deliveryMode: 'brokered' as const },
            } };
            const temp = buildNewSessionTempDataFromAuthoringDraft({ machineId: 'machine-b', draft: {
                ...buildNewSessionAuthoringDraftFromPersistedDraft(persisted), connectedServices,
            } });
            writeNewSessionDraftToRepository({ scope, draftId, draft: { ...persisted,
                backendNewSessionOptionStateByTargetKey: temp.backendNewSessionOptionStateByTargetKey,
            } });
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.backendNewSessionOptionStateByTargetKey)
                .toEqual(temp.backendNewSessionOptionStateByTargetKey);
        }
        if (retainedTeamSelection) expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({
            modelSelection: { ref: { modelId: 'gpt-5' } },
            teamCredentialBindings: [{ teamId: 'runner-team', resourceId: 'runner-resource', expectedResourceRevision: 7 }],
        });
        const features = buildServerFeaturesResponse();
        for (const id of ['sessions.ephemeralRunner', 'sharing.session', 'teams', 'teams.credentialResources'] as const) {
            expect(tryWriteServerEnabledBitInPlace(features, id, true)).toBe(true);
        }
        if (sourceCase) expect(tryWriteServerEnabledBitInPlace(features, 'providers', true)).toBe(true);
        const teams = TeamsPageV1Schema.parse({ items: [{ id: 'runner-team', name: 'Runner team', description: null,
            logo: null, archivedAt: null, recovery: null, viewerRole: 'member', counts: null,
            capabilities: { ...NO_TEAM_CAPABILITIES_V1, viewTeam: true }, admission: resolveTeamAdmissionProjectionV1(),
            policy: { v: 1, sessionCreationPolicy: 'private_default', externalSharingPolicy: 'allowed',
                defaultSessionHistoryAccess: 'from_membership', admissionMode: 'invite_only', authenticationPolicy: null } }], nextCursor: null });
        const entitled = TeamCredentialResourceEntitledPageV1Schema.parse({ resources: [{ id: 'runner-resource', teamId: 'runner-team',
            displayName: teamCredentialDisplayNameFixture('Runner model'), resourceRevision, readiness: { kind: 'available' }, recoveryAction: null,
            mayBroker: true, mayReceiveDirect: false, directMaterialState: 'never_delivered',
            sessionUsePolicy: journey === 'launch' || journey === 'run-refresh-selection' ? 'team_visibility_required' : 'personal_allowed',
            providerModels: [{ selection: { kind: 'team_credential_provider_model', resourceId: 'runner-resource', teamId: 'runner-team',
                expectedResourceRevision: resourceRevision, agentTargetKey: 'agent:happier.agent.codex/codex', modelId: 'gpt-5', deliveryMode: 'brokered' },
                descriptor: { id: 'gpt-5', name: 'GPT-5', ...(sourceCase ? { modelOptions: [{ id: 'reasoning_effort', name: 'Thinking',
                    type: 'select', currentValue: 'high', options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }] }] } : {}) },
                application: { agentTargetKey: 'agent:happier.agent.codex/codex',
                    implementationIdentity: { pluginId: 'happier.provider.openai', localId: 'openai' }, endpointTemplateId: 'responses', protocol: 'openai_responses' },
                compatibility: projectProviderModelSourceStateV1({ endpoint: { id: 'responses', protocol: 'openai-responses',
                    capabilities: { streaming: 'unknown', toolRoundTrips: 'unknown', statefulResponses: 'unknown', reasoningControls: 'unknown' } } },
                    { id: 'gpt-5', name: 'GPT-5' }),
                sourceRevision: 'runner-source-7', availability: 'available' }], sourcePresentation: { kind: 'provider',
                provider: { identity: { pluginId: 'happier.provider.openai', localId: 'openai' }, definitionRevision: 1 } } }] });
        if (incompatibleDirect) {
            const resource = entitled.resources[0]!;
            resource.mayReceiveDirect = true;
            resource.directMaterialState = 'current';
            const row = resource.providerModels[0]!;
            row.selection.deliveryMode = 'direct';
            row.availability = 'policy_denied';
            row.deliveryUnavailableReason = 'provider_incompatible_with_agent';
        }
        if (noSelectableTeamModels) {
            if (journey === 'empty-team-models' || journey === 'managed-preset-empty') entitled.resources[0]!.providerModels = [];
            else {
                const row = entitled.resources[0]!.providerModels[0]!;
                row.availability = 'policy_denied';
                row.deliveryUnavailableReason = 'provider_incompatible_with_agent';
                row.compatibility = { ...row.compatibility!, result: {
                    status: 'incompatible', reasons: ['credential_transport_unavailable'],
                } };
            }
            entitled.resources[0]!.connectedServiceSelections = [{ source: 'team_resource',
                resourceId: 'runner-resource', deliveryMode: 'brokered' }];
        }
        if (sourceCase) {
            const { createProviderModelProjectionFixture } = await import('@/dev/testkit/harness/providerSettingsHarness');
            socketBoundary.providerProjection = createProviderModelProjectionFixture({
                agentTargetKey: 'agent:happier.agent.codex/codex', groups: [],
            });
        }
        if (exactProjectionCase) {
            const { BUNDLED_ACCOUNT_PROVIDER_DECLARATIONS, BUNDLED_CANONICAL_AGENT_DECLARATIONS } =
                await import('@/agents/registry/generatedBundledPluginEntries');
            const { resolveMachineAgentTeamCredentialDemandV1 } = await import('@happier-dev/protocol/teams');
            const provider = Object.values(BUNDLED_ACCOUNT_PROVIDER_DECLARATIONS).find(
                row => row.contributionKey === 'happier.provider.cliproxyapi/cliproxyapi',
            )!;
            const agent = BUNDLED_CANONICAL_AGENT_DECLARATIONS.codex;
            const inventoryCapabilities = { surfaces: [], sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } };
            const projection = PluginProjectionV2Schema.parse({
                v: 2, generation: 1,
                agentsById: {
                    codex: { id: 'codex', identity: agent.identity, providerRequirements: agent.providerRequirements,
                        ...(runReadinessCase ? { cli: agent.cli ?? undefined, capabilities: inventoryCapabilities } : {}) },
                    ...(runReadinessCase ? { claude: {
                        id: 'claude', identity: BUNDLED_CANONICAL_AGENT_DECLARATIONS.claude.identity,
                        cli: BUNDLED_CANONICAL_AGENT_DECLARATIONS.claude.cli ?? undefined, capabilities: inventoryCapabilities,
                    } } : {}),
                },
                settingsById: { 'settings-fixture': { id: 'settings-fixture', pluginId: 'example.settings', version: 1,
                    title: 'Machine settings fixture', scope: { kind: 'account' },
                    presentation: { sections: [], subagentSections: [] }, target: { kind: 'plugin' }, fields: [] } },
                familiesById: { providers: { family: 'providers', entriesById: { [provider.contributionKey]: {
                    id: provider.contributionKey, pluginId: 'happier.provider.cliproxyapi',
                    provenance: provider.provenance, sourceKind: 'path', definition: provider.definition,
                } } } },
            });
            socketBoundary.exactTeamProjection = buildDeferredDaemonProjectionSections(
                DaemonContributionRegistryProjectionDescribeResponseSchema.parse({ protocolVersion: 1,
                    projection, projectionDigest: 'c'.repeat(64) }),
            );
            expect(socketBoundary.exactTeamProjection.manifest.sections.settingsById).toBeDefined();
            const row = entitled.resources[0]!.providerModels[0]!;
            const demand = resolveMachineAgentTeamCredentialDemandV1(projection, row.selection.agentTargetKey);
            expect(demand.applications).toHaveLength(1);
            row.application = demand.applications[0]!;
            row.selection = { ...row.selection, modelId: 'muse-spark-1.3-contributor' };
            row.descriptor = { ...row.descriptor, id: row.selection.modelId, name: 'Muse Spark 1.3 Contributor' };
        }
        // D23: a Team choice never needs either member's experimental consent.
        const providerCatalog = splitProviderSettingsV1(DEFAULT_PROVIDER_SETTINGS_V1).catalog;
        const signedRunner = createsActivation ? signSourceRunner() : null;
        if (signedRunner) {
            vi.stubEnv('EXPO_PUBLIC_HAPPIER_SOURCE_RUNNER_PUBLIC_KEY', signedRunner.publicKeyFile);
            // The browser's private file system is the only place a download may land.
            Object.defineProperty(globalThis.navigator, 'storage', { configurable: true, value: { getDirectory: async () => ({
                getFileHandle: async () => ({ createWritable: async () => ({ write: async () => {}, close: async () => {} }),
                    getFile: async () => new File([signedRunner.archive], 'happier-runner.zip') }),
                removeEntry: async () => {},
            }) } });
            onTestFinished(() => { vi.unstubAllEnvs(); Reflect.deleteProperty(globalThis.navigator, 'storage'); });
        }
        const publication = RunnerArtifactAvailabilityProjectionV1Schema.parse({ status: 'available', artifacts: [{
            identity: { product: 'happier-runner', version: '0.3.0', target: 'linux-x64', sha256: signedRunner?.sha256 ?? 'a'.repeat(64) }, channel: 'stable',
            url: 'https://runner-publication.test/happier-runner-v0.3.0-linux-x64.zip',
            checksumsUrl: 'https://runner-publication.test/checksums.txt', checksumsSignatureUrl: 'https://runner-publication.test/checksums.txt.minisig',
            sizeBytes: 1, entries: [{ path: 'happier-runner', kind: 'file', sizeBytes: 1, mode: 0o755 }] }] });
        const closed = activationId ? await (async () => {
            const [{ RunnerActivationProjectionV1Schema }, { default: tweetnacl }, { encodeBase64 }] = await Promise.all([
                import('@happier-dev/protocol/ephemeralRunner/projection'), import('tweetnacl'), import('@/encryption/base64'),
            ]);
            return RunnerActivationProjectionV1Schema.parse({
                activationId, draftId, homeServerIdentityId: homeA.serverIdentityId, creatorAccountId: 'account-a', creatorTokenEpoch: 0,
                activationExpiresAt: null, workspace: { kind: 'choose_on_endpoint' }, sessionId: 'closed-session', machineId: 'closed-machine',
                activationSigningPublicKey: encodeBase64(tweetnacl.sign.keyPair().publicKey, 'base64url'), authoringCommitment: 'A'.repeat(43),
                artifact: publication.artifacts[0]!.identity,
                endpointFactsRecipient: { mode: 'plain', creatorAccountId: 'account-a' },
                state: 'closed', closeReason: 'revoked', claim: null, endpointFacts: null,
            });
        })() : null;
        const teamPath = bindHomeDomainActionHttpRequestV1('teams.list', {
            v: 1, scope: 'member', archived: 'active', limit: TEAM_DIRECTORY_PAGE_LIMIT_DEFAULT_V1,
        }).path;
        const resourcesPath = bindHomeDomainActionHttpRequestV1('teams.credentials.entitled.list', { teamId: 'runner-team' }).path;
        const initiatingAccountReads: string[] = [];
        const activationEffects: string[] = [];
        const observedHomePaths = new Set<string>();
        let catalogRefreshGate: Promise<void> | null = null;
        let catalogReads = 0;
        let genericDiscoveryReads = 0;
        let releaseSelectionGates: (() => void) | null = null;
        sessionHttpBoundary = (url, init) => {
            const parsed = new URL(url);
            observedHomePaths.add(`${parsed.pathname}${parsed.search}`);
            // resumeSync's snapshot owner reads the active page and then the
            // ordinary page; use the canonical empty wire for those GETs.
            if ((init?.method ?? 'GET') === 'GET' && ['/v2/sessions', '/v2/sessions/active', '/v2/session-organization'].includes(parsed.pathname)) {
                return createEmptyAccountBootstrapHttpResponse(parsed.pathname, init);
            }
            if (parsed.pathname === '/v1/features' || parsed.pathname === '/v1/features/authenticated') return Response.json({ ...features,
                capabilities: { ...features.capabilities, serverIdentity: { serverIdentityId: homeBScopeId }, accountStoredContentCompatibility: { v: 1,
                    minimumProtocolVersion: CURRENT_ACCOUNT_STORED_CONTENT_PROTOCOL_VERSION,
                    currentProtocolVersion: CURRENT_ACCOUNT_STORED_CONTENT_PROTOCOL_VERSION,
                    declarationTransport: 'http-header-and-socket-auth-v1' } } });
            if (`${parsed.pathname}${parsed.search}` === teamPath) return Response.json(teams);
            if (parsed.pathname === '/v1/teams/get') return Response.json(teams.items[0]);
            if ([resourcesPath, TEAM_CREDENTIAL_RESOURCE_DISCOVERY_PATH_V1].includes(`${parsed.pathname}${parsed.search}`)) {
                catalogReads++;
                const discovery = parsed.pathname === TEAM_CREDENTIAL_RESOURCE_DISCOVERY_PATH_V1;
                const query = discovery ? TeamCredentialResourceDiscoverInputV1Schema.parse(
                    typeof init?.body === 'string' ? JSON.parse(init.body) : {},
                ) : null;
                const applications = query?.applications ?? (query?.application ? [query.application] : []);
                if (discovery && applications.length === 0) genericDiscoveryReads++;
                if (exactProjectionCase) {
                    if (applications.length === 0) return Response.json({ resources: [], nextCursor: null, failures: [] });
                    expect(query).toMatchObject({ executionMachineId: 'machine-b' });
                    expect(applications).toContainEqual(entitled.resources[0]!.providerModels[0]!.application);
                }
                const catalogResponse = () => Response.json(discovery
                    ? TeamCredentialResourceDiscoveryPageV1Schema.parse({ resources: entitled.resources, nextCursor: null, failures: [],
                        ...(query?.applications ? { applicationPages: query.applications.map(() => ({ resources: entitled.resources, nextCursor: null })) } : {}) })
                    : entitled);
                return catalogRefreshGate
                    ? catalogRefreshGate.then(catalogResponse) : catalogResponse();
            }
            if (parsed.pathname === PROVIDER_CONNECTIONS_ROWS_ROUTE_V1 && (!init?.method || init.method === 'GET')) {
                return Response.json(ProviderConnectionsRowReadResponseV1Schema.parse({ status: 'present', revision: 1,
                    content: { t: 'plain', v: providerCatalog } }));
            }
            if (parsed.pathname === `${CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1}/purposes`) {
                return Response.json(ConnectedAccountCatalogRowReadResponseV1Schema.parse({ status: 'present', revision: 1,
                    content: { t: 'plain', v: { key: 'purposes', value: { v: 1, bindings: [] } } } }));
            }
            if (parsed.pathname === '/v2/account/settings' && (!init?.method || init.method === 'GET')) {
                // Background Settings refresh uses this same Home boundary;
                // it must retain the wizard preference selected for this flow.
                return Response.json({ content: { t: 'plain', v: { useEnhancedSessionWizard } }, version: 1 });
            }
            if (closed && (init?.method ?? 'GET') === 'GET'
                && parsed.pathname.startsWith(EPHEMERAL_RUNNER_ACTIVATIONS_PATH_V1)) return Response.json(closed);
            if (runReadinessCase && parsed.pathname === ACP_CATALOG_ROWS_ROUTE_V1) return Response.json({ status: 'absent' });
            if (parsed.pathname === EPHEMERAL_RUNNER_ARTIFACTS_PATH_V1) return Response.json(publication);
            if (parsed.pathname === EPHEMERAL_RUNNER_CREATOR_RECIPIENT_PATH_V1) return Response.json({ mode: 'plain', creatorAccountId: 'account-a' });
            if (parsed.pathname === EPHEMERAL_RUNNER_ACTIVATIONS_PATH_V1) {
                if (init?.method === 'POST') activationEffects.push(typeof init.body === 'string' ? init.body : url);
                return Response.json({ error: 'not_found' }, { status: 404 });
            }
            // The Account encryption read is the currentness route since ecd312bfdae.
            if (parsed.pathname.startsWith('/v1/account/encryption') && parsed.origin === new URL(homeB.serverUrl).origin) {
                initiatingAccountReads.push(new Headers(init?.headers).get('authorization') ?? '');
            }
            return null;
        };
        // The Home's earlier public descriptor is persisted as well as cached.
        // Read this case's new HTTP response through the canonical refresh owner.
        const { resetServerFeaturesClientForTests, getServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        resetServerFeaturesClientForTests();
        expect(await getServerFeaturesSnapshot({ serverId: homeBScopeId, force: true })).toMatchObject({
            status: 'ready', features: { features: { teams: { enabled: true } } },
        });
        if (replaceClosedLaunch) {
            const { NewSessionComposerCard } = await import('../components/NewSessionComposerCard');
            const send = vi.fn();
            const mounted: { launch?: ReturnType<typeof useTemporaryComputerLaunch>; props?: {
                canCreate: boolean; connectionStatus?: { text?: string } | null;
            } } = {};
            function SimpleComposer() {
                const model = useNewSessionScreenModel({ draftId });
                if (model.variant !== 'simple' || !model.temporaryComputerLaunch) throw new Error('Expected the simple composer with its launch input');
                mounted.props = model.simpleProps;
                mounted.launch = useTemporaryComputerLaunch(model.temporaryComputerLaunch.input);
                return <NewSessionComposerCard layout="embedded" panelProps={{ ...model.simpleProps, handleCreateSession: send }} />;
            }
            const screen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}><SimpleComposer /></InjectedAuthProvider>);
            try {
                await vi.waitFor(() => expect({ state: mounted.launch?.projection?.state, status: mounted.launch?.status })
                    .toEqual({ state: 'closed', status: 'failed' }));
                await vi.waitFor(() => expect(mounted.props?.canCreate, mounted.props?.connectionStatus?.text).toBe(true));
                expect(send).not.toHaveBeenCalled();
                await act(async () => { await mounted.launch?.replaceTerminal(); });
                await vi.waitFor(() => expect(send, 'replacement invokes the card Send').toHaveBeenCalled());
                await flushHookEffects();
                expect(send).toHaveBeenCalledTimes(1);
            } finally { await screen.unmount(); }
            return;
        }
        const checksums = createDeferred<Response>();
        let checksumRequested = false;
        const publicationFetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
            const url = String(input);
            if (signedRunner) return new Response(url === publication.artifacts[0]!.checksumsUrl ? signedRunner.checksumsText
                : url === publication.artifacts[0]!.checksumsSignatureUrl ? signedRunner.signatureFile : signedRunner.archive);
            if (url === publication.artifacts[0]!.checksumsUrl) { checksumRequested = true; return checksums.promise; }
            // Both authenticated-publication reads must remain pending until
            // credential replacement. A failed signature response would settle
            // Promise.all before this test exercised the acquisition lifetime.
            if (url === publication.artifacts[0]!.checksumsSignatureUrl) return checksums.promise;
            return new Response('Unavailable publication', { status: 503 });
        });
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeBScopeId,
            draftId, mountTemporaryController: !sourceCase });
        let hookMounted = true;
        let sending: Promise<void> | undefined;
        const useLimaPreset = async () => {
            const { createManagedMachineSelectionDraft } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
            const { storeTempData } = await import('@/utils/sessions/tempDataStore');
            const machine = machineHttpSnapshots.get(new URL(homeA.serverUrl).origin)?.[0];
            if (!machine?.installationId || !homeA.serverIdentityId) throw new Error('Expected preset Home and controller installation');
            const selection = createManagedMachineSelectionDraft({
                selection: { kind: 'preset', homeId: homeA.serverIdentityId, id: 'lima-preset', revision: 1 },
                receipt: {
                    launch: { provider: { pluginId: 'happier.machine.lima', localId: 'lima' }, schemaVersion: 1, name: 'Lima', choices: {} },
                    controller: { machineId: machine.id, installationId: machine.installationId },
                    optionStatus: 'current', prerequisites: [], billing: { location: 'local', stoppedBilling: 'not-billed' },
                    retentionCapabilities: { supportedIntents: ['stop', 'delete'] },
                    retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
                },
            });
            routeBoundary.params = { ...routeBoundary.params, dataId: storeTempData({ managedMachineSelection: selection }) };
            await hook.rerender();
            await vi.waitFor(() => expect(hook.getCurrent().managedMachineDraft?.selection).toEqual(selection));
        };
        try {
            if (runReadinessCase) {
                await hook.unmount();
                hookMounted = false;
                const { createSessionFixture } = await import('@/dev/testkit');
                const { getActionSpec } = await import('@happier-dev/protocol/actions/actionSpecs');
                const { useInputFieldOptions } = await import('@/components/sessions/actions/useInputFieldOptions');
                const action = getActionSpec('subagents.delegate.start');
                const agentField = action.inputHints?.fields.find(field => field.path === 'backendTargetKeys');
                const teamField = action.inputHints?.fields.find(field => field.path === 'teamCredentialModel');
                if (!agentField || !teamField) throw new Error('Expected Run Agent and Team model field hints');
                const sessionId = 'run-parent';
                await act(async () => { storage.getState().applySessions([createSessionFixture({
                    id: sessionId, serverId: homeBScopeId, metadata: { path: '/workspace', host: 'home-b-machine', machineId: 'machine-b' },
                })]); });
                const optionFields = await renderHook(({ selected }: { selected?: string }) => {
                    const fields = useInputFieldOptions({ enabled: true, serverId: homeBScopeId, machineId: 'machine-b', sessionId,
                        requests: [
                            { actionId: action.id, field: agentField },
                            ...(selected ? [{ actionId: action.id, field: teamField, draftInput: { backendTargetKeys: [selected] } }] : []),
                        ] });
                    return { agent: fields.state(agentField), team: fields.state(teamField) };
                }, { initialProps: {}, wrapper: ({ children }) => <InjectedAuthProvider credentials={{ token: homeBToken }}>{children}</InjectedAuthProvider> });
                try {
                    const codexKey = 'agent:happier.agent.codex/codex';
                    const claudeKey = 'agent:happier.agent.claude/claude';
                    await vi.waitFor(() => expect(optionFields.getCurrent().agent).toMatchObject({
                        status: 'ready', options: expect.arrayContaining([expect.objectContaining({ value: codexKey }),
                            expect.objectContaining({ value: claudeKey })]),
                    }));
                    const agents = optionFields.getCurrent().agent.options;
                    expect(agents.find(choice => choice.value === claudeKey),
                        `Expected Claude disabled after native probes: ${socketBoundary.runReadinessProbeCount}`).toMatchObject({
                        disabled: true, description: 'machineAgents.notInstalled',
                    });
                    const codex = agents.find(choice => choice.value === codexKey);
                    expect(codex).toMatchObject({ description: 'machineAgents.needsSignIn' });
                    if (!codex || typeof codex.value !== 'string' || codex.disabled) {
                        throw new Error('Expected the signed-out Codex to allow a Team credential');
                    }
                    await optionFields.rerender({ selected: codex.value });
                    await vi.waitFor(() => expect(optionFields.getCurrent().team).toMatchObject({
                        status: 'ready', options: expect.arrayContaining([expect.objectContaining({
                            label: expect.stringContaining('Muse Spark 1.3 Contributor'),
                        })]),
                    }));
                } finally { await optionFields.unmount(); }
                return;
            }
            if (exactProjectionCase) {
                await vi.waitFor(() => {
                    const model = hook.getCurrent();
                    if (model.variant !== 'wizard') throw new Error('Expected the production composer');
                    expect(model.wizardProps.agent.teamCredentialResources?.flatMap(row => row.providerModels))
                        .toMatchObject([{ selection: { modelId: 'muse-spark-1.3-contributor', deliveryMode: 'brokered' } }]);
                });
                return;
            }
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                expect(model.variant).toBe('wizard');
                if (model.variant === 'wizard') expect(model.wizardProps.agent.teamCredentialResources, JSON.stringify({
                    observedHomePaths: [...observedHomePaths], teamPath, resourcesPath,
                })).toHaveLength(1);
            });
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                if (model.variant !== 'wizard') throw new Error('Expected the production Agent selector');
                expect(model.wizardProps.agent.agentPickerSelectedOptionId).toBe('agent:happier.agent.codex/codex');
            });
            if (incompatibleDirect) {
                await vi.waitFor(() => {
                    const model = hook.getCurrent();
                    if (model.variant !== 'wizard') throw new Error('Expected composer');
                    expect(model.wizardProps.footer.canCreate).toBe(false);
                    expect(model.wizardProps.footer.connectionStatus?.text).toContain('session.providerBinding.modelIncompatibleWithAgent');
                    expect(model.wizardProps.footer.connectionStatus?.action?.label).toBe('session.providerBinding.chooseModelAction');
                });
                const model = hook.getCurrent();
                if (model.variant !== 'wizard') throw new Error('Expected composer');
                await act(async () => { model.wizardProps.footer.connectionStatus?.action?.onPress(); });
                const recovered = hook.getCurrent();
                if (recovered.variant !== 'wizard') throw new Error('Expected composer');
                expect(recovered.wizardProps.footer.composerPickerRequest?.kind).toBe('model');
                expect(sessionSpawnCalls()).toHaveLength(0);
                return;
            }
            if (noSelectableTeamModels) {
                if (managedPresetCase) await useLimaPreset();
                await vi.waitFor(() => {
                    const model = hook.getCurrent();
                    if (model.variant !== 'wizard') throw new Error('Expected the production composer');
                    expect(model.wizardProps.agent.teamCredentialResourceStatusByKey?.get('runner-team:runner-resource')?.kind).toBe('current');
                    expect(model.wizardProps.agent.selectedTeamCredentialModel).toBeNull();
                    expect(model.wizardProps.footer.canCreate).toBe(false);
                    if (managedPresetCase) {
                        expect(model.wizardProps.agent.teamCredentialResources?.[0]?.providerModels).toEqual([]);
                        expect(model.wizardProps.footer.connectionStatus?.text).toBeTruthy();
                    } else if (journey === 'incompatible-team-models') {
                        expect(model.wizardProps.footer.connectionStatus?.text).toContain('session.providerBinding.modelIncompatibleWithAgent');
                        expect(model.wizardProps.footer.connectionStatus?.action?.label).toBe('session.providerBinding.chooseModelAction');
                    } else {
                        expect(model.wizardProps.footer.connectionStatus?.text)
                            .toContain('session.startFailure.cause.team_credential_model_selection_required');
                    }
                });
                expect(sessionSpawnCalls()).toHaveLength(0);
                return;
            }
            if (journey === 'resume') {
                for (const reason of ['manual', 'server-reachable', 'server-reachable'] as const) {
                    await act(async () => { await sync.resumeSync(reason); });
                    await vi.waitFor(() => {
                        const model = hook.getCurrent();
                        if (model.variant !== 'wizard') throw new Error('Expected the production model selector');
                        expect((model.wizardProps.agent.teamCredentialResourceStatusByKey?.get('runner-team:runner-resource')?.kind === 'current')).toBe(true);
                    });
                }
            }
            // First-use acquisition has no worker to confirm a new Team
            // choice. Reopen its retained choice through the ordinary draft
            // reader; worker-backed source selection is covered below.
            if (journey === 'refresh-selection' || journey === 'run-refresh-selection') {
                const catalog = createDeferred<void>();
                releaseSelectionGates = () => { catalogRefreshGate = null; catalog.resolve(); };
                const model = hook.getCurrent();
                if (model.variant !== 'wizard') throw new Error('Expected the production model selector');
                expect((model.wizardProps.agent.teamCredentialResourceStatusByKey?.get('runner-team:runner-resource')?.kind === 'current')).toBe(true);
                const { useExecutionRunTeamCredentialModel } = await import('@/components/sessions/runs/launcher/useExecutionRunTeamCredentialModel');
                const run = journey === 'run-refresh-selection' ? await renderHook(() => {
                    const [actionInput, setActionInput] = React.useState<Record<string, unknown>>({});
                    return { actionInput, ...useExecutionRunTeamCredentialModel({ sessionId: 'session-run', serverId: homeBScopeId, machineId: 'machine-b',
                        hasBackendChoices: true, selectedBackendChoice: {
                            backendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
                            targetKey: 'agent:happier.agent.codex/codex', backendId: 'codex', agentId: 'codex', title: 'Codex', disabled: false,
                        }, actionInput, setActionInput }) };
                }) : null;
                try {
                    if (run) await vi.waitFor(() => expect((run.getCurrent().pickerProps.teamCredentialResourceStatusByKey?.get('runner-team:runner-resource')?.kind === 'current')).toBe(true));
                    let selecting!: Promise<void>;
                    await act(async () => {
                        selecting = Promise.resolve((run?.getCurrent().pickerProps.onSelectTeamCredentialModel
                            ?? model.wizardProps.agent.onSelectTeamCredentialModel)(entitled.resources[0]!.providerModels[0]!.selection));
                    });
                    await act(async () => { await selecting; });
                    if (run) {
                        // The choice alone brings the Home's required consent for this Session.
                        expect(run.getCurrent().actionInput.teamCredentialSessionBindingConsent).toEqual({ v: 1, sessionId: 'session-run',
                            teamId: 'runner-team', resourceId: 'runner-resource', expectedResourceRevision: 7 });
                        expect(modalBoundary.confirm).not.toHaveBeenCalled();
                    }
                    catalogRefreshGate = catalog.promise;
                    if (run) {
                        const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
                        await act(async () => { publishHomeAccountChange(homeBScopeId); });
                    } else {
                        const detail = model.wizardProps.agent.agentPickerOptions
                            .find(option => option.id === 'agent:happier.agent.codex/codex')
                            ?.renderDetailContent?.({ onRequestClose: () => {} });
                        type EngineDetailProps = React.ComponentProps<typeof import('@/components/sessions/new/components/NewSessionEngineOptionDetail').NewSessionEngineOptionDetail>;
                        if (!React.isValidElement<EngineDetailProps>(detail)) throw new Error('Expected production engine detail');
                        const readsBeforeRefresh = catalogReads;
                        entitled.resources[0]!.displayName = teamCredentialDisplayNameFixture('Refreshed Runner model');
                        await act(async () => { detail.props.refreshProbe?.onRefresh?.(); });
                        await vi.waitFor(() => expect(catalogReads).toBeGreaterThan(readsBeforeRefresh));
                    }
                    const refreshing = hook.getCurrent();
                    if (refreshing.variant !== 'wizard') throw new Error('Expected the production model selector');
                    expect((refreshing.wizardProps.agent.teamCredentialResourceStatusByKey?.get('runner-team:runner-resource')?.kind === 'current')).toBe(true);
                    const selected = hook.getCurrent();
                    if (selected.variant !== 'wizard') throw new Error('Expected the production model selector');
                    expect(run ? run.getCurrent().selected : selected.wizardProps.agent.selectedTeamCredentialModel)
                        .toEqual(entitled.resources[0]!.providerModels[0]!.selection);
                    if (run) expect(run.getCurrent().available).toBe(false); // Selection is retained; launch still needs a current catalog.
                    catalogRefreshGate = null;
                    await act(async () => { catalog.resolve(); });
                    await vi.waitFor(() => {
                        if (run) expect(run.getCurrent().available).toBe(true);
                        const refreshed = hook.getCurrent();
                        if (refreshed.variant !== 'wizard') throw new Error('Expected the production model selector');
                        expect((refreshed.wizardProps.agent.teamCredentialResourceStatusByKey?.get('runner-team:runner-resource')?.kind === 'current')).toBe(true);
                        if (!run) expect(refreshed.wizardProps.agent.teamCredentialResources?.[0]?.displayName)
                            .toEqual(teamCredentialDisplayNameFixture('Refreshed Runner model'));
                    });
                } finally { await run?.unmount(); }
                if (!run) {
                    await hook.unmount();
                    hookMounted = false;
                    const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
                    expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({
                        modelSelection: { ref: { modelId: 'gpt-5' } },
                        teamCredentialBindings: [{ teamId: 'runner-team', resourceId: 'runner-resource', expectedResourceRevision: 7 }],
                    });
                }
                return;
            }
            if (!retainedTeamSelection) await act(async () => {
                const model = hook.getCurrent();
                if (model.variant !== 'wizard') throw new Error('Expected the production model selector');
                await model.wizardProps.agent.onSelectTeamCredentialModel(entitled.resources[0]!.providerModels[0]!.selection);
            });
            // Finish public selection and its background projections before
            // observing the distinct Send → preparation HTTP phase.
            await hook.rerender();
            if (sourceCase) {
                await vi.waitFor(() => {
                    const selected = hook.getCurrent();
                    if (selected.variant !== 'wizard') throw new Error('Expected the production Agent selector');
                    const retained = readNewSessionDraftFromRepository({ scope, draftId });
                    expect(selected.wizardProps.agent.selectedTeamCredentialModel, JSON.stringify({
                        modelSelection: retained?.modelSelection, teamCredentialBindings: retained?.teamCredentialBindings,
                        status: selected.wizardProps.agent.teamCredentialResourceStatusByKey?.get('runner-team:runner-resource'),
                        connectionStatus: selected.wizardProps.footer.connectionStatus,
                    })).toEqual(entitled.resources[0]!.providerModels[0]!.selection);
                });
                const selected = hook.getCurrent();
                if (selected.variant !== 'wizard') throw new Error('Expected the production Agent selector');
                if (managedPresetCase) {
                    expect(genericDiscoveryReads).toBe(1);
                    await useLimaPreset();
                    await vi.waitFor(() => {
                        const presetModel = hook.getCurrent();
                        if (presetModel.variant !== 'wizard') throw new Error('Expected the production Agent selector');
                        expect(presetModel.wizardProps.agent.selectedTeamCredentialModel).toEqual(entitled.resources[0]!.providerModels[0]!.selection);
                        expect(presetModel.wizardProps.agent.teamCredentialResources?.flatMap(resource => resource.providerModels.map(row => row.selection)))
                            .toContainEqual(entitled.resources[0]!.providerModels[0]!.selection);
                    });
                    expect(genericDiscoveryReads).toBe(1);
                    expect(sessionSpawnCalls()).toHaveLength(0);
                    return;
                }
                if (journey === 'resume') return;
                if (launchCase) {
                    const { machineAgentInventoryStore } = await import('@/agents/machineAgents/machineAgentInventoryStore');
                    const { serverAccountScopedResourceKey } = await import('@/sync/domains/scope/serverAccountScope');
                    await vi.waitFor(() => {
                        const model = hook.getCurrent();
                        if (model.variant !== 'wizard') throw new Error('Expected the production composer');
                        const nativeAgent = machineAgentInventoryStore.read(serverAccountScopedResourceKey(scope, 'machine-agents', 'machine-b'))
                            .agents.find(agent => agent.agentId === 'codex');
                        expect(nativeAgent?.signIn.native?.status).toBe('signedOut');
                        expect(model.wizardProps.footer.canCreate, JSON.stringify(model.wizardProps.footer.connectionStatus)).toBe(true);
                    });
                    socketBoundary.result = { type: 'pending', outcome: 'unknown', retryWithSameCreationKey: true };
                    socketBoundary.emits.mockClear();
                    await act(async () => { await readProductionCreateAction(hook.getCurrent())({ initialMessage: 'skip' }); });
                    expect(sessionSpawnCalls()).toHaveLength(1);
                    expect(sessionSpawnCalls()[0]).toMatchObject({ input: {
                        teamCredentialBindings: [{ resourceId: 'runner-resource', deliveryMode: 'brokered',
                            teamId: 'runner-team', expectedResourceRevision: 7, slot: { kind: 'provider_model' } }],
                        ...(journey === 'launch' ? { primaryTeamId: 'runner-team', initialAccess: { grants: [{
                            subject: { kind: 'team', teamId: 'runner-team' }, accessLevel: 'view', canApprovePermissions: false }] } } : {}),
                    } });
                    expect(modalBoundary.confirm).not.toHaveBeenCalled();
                    return;
                }
                if (journey === 'remembered-control') {
                    const detail = selected.wizardProps.agent.agentPickerOptions
                        .find(option => option.id === 'agent:happier.agent.codex/codex')?.renderDetailContent;
                    if (!detail) throw new Error('Expected the production engine detail renderer');
                    const screen = await renderScreen(React.createElement(InjectedAuthProvider, { credentials: { token: homeAToken },
                        children: detail({ onRequestClose: () => {} }) }));
                    try {
                        const low = screen.root.findAllByProps({ testID: 'model-picker-overlay-selected-option-control-option:reasoning_effort:low' })
                            .find(node => typeof node.props.onPress === 'function');
                        if (!low) throw new Error('Expected the real selected Team reasoning control');
                        await act(async () => { low.props.onPress(); });
                        const updated = hook.getCurrent();
                        if (updated.variant !== 'wizard') throw new Error('Expected the production Agent selector');
                        expect(updated.wizardProps.agent.acpConfigOptionOverrides?.overrides.reasoning_effort?.value).toBe('low');
                        expect(updated.wizardProps.agent.selectedTeamCredentialModel).toEqual(entitled.resources[0]!.providerModels[0]!.selection);
                    } finally { await screen.unmount(); }
                    // Unmount flushes the real remembered-selection debounce while
                    // the initiating Account remains current; no fake timer or owner stub.
                    await hook.unmount();
                    hookMounted = false;
                    expect(Object.values(storage.getState().authoringMemory.currentRememberedEngineSelectionsByScopeV1 ?? {})
                        .some(selection => selection.modelSelection?.ref.modelId === 'gpt-5')).toBe(false);
                    return;
                }
                await act(async () => { selected.wizardProps.agent.setAgentType('claude'); });
                await vi.waitFor(() => {
                    const changed = hook.getCurrent();
                    if (changed.variant !== 'wizard') throw new Error('Expected the production Agent selector');
                    expect(changed.wizardProps.agent.agentType).toBe('claude');
                    expect(changed.wizardProps.agent.selectedTeamCredentialModel).toBeNull();
                });
                const changed = hook.getCurrent();
                if (changed.variant !== 'wizard') throw new Error('Expected the production Agent selector');
                await act(async () => { changed.wizardProps.agent.setAgentType('codex'); });
                await vi.waitFor(() => {
                    const returned = hook.getCurrent();
                    if (returned.variant !== 'wizard') throw new Error('Expected the production Agent selector');
                    expect(returned.wizardProps.agent.agentType).toBe('codex');
                    expect(returned.wizardProps.agent.selectedTeamCredentialModel).toBeNull();
                    expect(returned.wizardProps.agent.modelSelection?.ref.modelId).not.toBe('gpt-5');
                });
                return;
            }
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                const composer = model.variant === 'wizard' ? model.wizardProps.footer : model.simpleProps;
                expect(composer.canCreate, JSON.stringify({ connectionStatus: composer.connectionStatus,
                    statusBadges: composer.statusBadges })).toBe(true);
            });
            initiatingAccountReads.length = 0;
            await act(async () => { sending = Promise.resolve(readProductionCreateAction(hook.getCurrent())({ initialMessage: 'send',
                afterCreated: async () => undefined, temporaryComputerSubmission: {
                    composer: { revision: 1, ref: { kind: 'newSession', instanceId: draftId }, text: 'Prepare on the original target Account',
                        references: [], attachments: [], layout: 'wrap', capabilities: { text: true, references: true, attachments: true, submit: true },
                        state: { focused: false, editable: true, submittable: true, submitting: false, running: false } },
                    reviewComments: null, attachmentDrafts: [], attachmentDestination: { uploadLocation: 'workspace',
                        workspaceRelativeDir: '.happier/attachments', vcsIgnoreStrategy: 'none', vcsIgnoreWritesEnabled: false }, maxFileBytes: 1_000_000,
                } })); });
            if (createsActivation) {
                // The Home's refusal ends this slice; what matters is that the person's launch reached it.
                await vi.waitFor(() => expect(activationEffects, JSON.stringify(modalBoundary.alert.mock.calls)).toHaveLength(1));
                await sending;
                expect(JSON.parse(activationEffects[0]!)).toMatchObject({ draftId, workspace: { kind: 'choose_on_endpoint' } });
                return;
            }
            await vi.waitFor(() => expect(checksumRequested, JSON.stringify(modalBoundary.alert.mock.calls)).toBe(true));
            const capturedBeforeAcquisition = [...initiatingAccountReads];
            await TokenStorage.setCredentialsForServerUrl(homeB.serverUrl, { serverId: homeBScopeId }, { token: `${homeBToken}-replacement` });
            checksums.resolve(new Response('Unavailable publication', { status: 503 }));
            await sending;
            expect(capturedBeforeAcquisition).toContain(`Bearer ${homeBToken}`);
            expect(activationEffects).toEqual([]);
        } catch (error) {
            const { getCachedServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
            const { readServerEnabledBit } = await import('@happier-dev/protocol/features/serverEnabledBit');
            const observed = getCachedServerFeaturesSnapshot({ serverId: homeBScopeId });
            const controller = hook.getCurrent().temporaryComputerLaunch?.controlRef.current;
            console.error('Temporary first-use fixture admission', {
                targetHome: homeBScopeId,
                launchStatus: controller?.status,
                launchError: controller?.error instanceof Error
                    ? { name: controller.error.name, message: controller.error.message }
                    : controller?.error,
                alertStacks: modalBoundary.alertStacks,
                featureSnapshot: observed?.status === 'ready' ? {
                    status: observed.status,
                    teams: readServerEnabledBit(observed.features, 'teams'),
                    credentialResources: readServerEnabledBit(observed.features, 'teams.credentialResources'),
                    runner: readServerEnabledBit(observed.features, 'sessions.ephemeralRunner'),
                } : observed,
                requests: socketBoundary.fetches.mock.calls.map(([url, method]) => ({ url, method }))
                    .filter(request => /\/features|\/teams|\/entity-rows|\/encryption|\/ephemeral-runners/.test(request.url)),
            });
            throw error;
        } finally {
            releaseSelectionGates?.();
            checksums.resolve(new Response('Unavailable publication', { status: 503 }));
            await sending?.catch(() => undefined);
            if (hookMounted) await hook.unmount();
            publicationFetch.mockRestore();
        }
    }

    it('carries App Run Agent readiness and Team options from the selected Session Machine', async () => {
        await runTemporaryTeamModelJourney('run-agent-readiness');
    });

    it('explains a hydrated incompatible Direct model and offers Choose model', async () => {
        await runTemporaryTeamModelJourney('retained-incompatible-direct');
    });

    it('asks the Home for a temporary computer although no folder is known yet', async () => {
        await runTemporaryTeamModelJourney('create-activation');
    });

    it('captures the initiating target Account before temporary artifact acquisition can outlive its credential', async () => {
        await runTemporaryTeamModelJourney('acquisition');
    });

    it('offers the exact Machine Team model when independent composer settings cannot load', async () => {
        await runTemporaryTeamModelJourney('exact-projected-model');
    });

    it('retires a selected Team model when changing Agent without restoring its tuple as native on return', async () => {
        await runTemporaryTeamModelJourney('switch-agent');
    });

    it('does not remember selected Team reasoning as a native Account model tuple', async () => {
        await runTemporaryTeamModelJourney('remembered-control');
    });

    it('submits a worker-confirmed Team model from New Session without native Agent sign-in', async () => {
        await runTemporaryTeamModelJourney('launch');
    });

    it('keeps the selected Team brokered model when the picker returns a pre-allocation Lima preset', async () => {
        await runTemporaryTeamModelJourney('managed-preset');
    });

    it('keeps Send disabled for a Lima preset when the Team offers no eligible model', async () => {
        await runTemporaryTeamModelJourney('managed-preset-empty');
    });

    it('disables Send with a reason when the selected Team credential has no selectable models', async () => {
        await runTemporaryTeamModelJourney('empty-team-models');
    });

    it('disables Send when every Team model is incompatible with the execution Machine', async () => {
        await runTemporaryTeamModelJourney('incompatible-team-models');
    });

    it('keeps the Team catalog selectable after repeated same-Home resume refreshes', async () => {
        await runTemporaryTeamModelJourney('resume');
    });

    it('keeps a reopened Team source in the New Session submit instead of its native backing model', async () => {
        await runTemporaryTeamModelJourney('reopen');
    });

    it('applies a current Team row when a Home catalog refresh overlaps worker confirmation', async () => {
        await runTemporaryTeamModelJourney('refresh-selection');
    });

    it('retains a Run Team model selected during catalog revalidation without admitting launch early', async () => {
        await runTemporaryTeamModelJourney('run-refresh-selection');
    });

    it.each(['ordinary', 'temporary', 'referenced'] as const)(
        'observes runner activations only for a Temporary computer launch on New Session entry (%s)',
        async (draftKind) => {
            const draftId = crypto.randomUUID();
            const activationId = crypto.randomUUID();
            const requests: string[] = [];
            const activationPath = '/v1/ephemeral-runners/activations';
            const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
            const features = createRootLayoutFeaturesResponse({
                features: { sessions: { ephemeralRunner: { enabled: draftKind === 'ordinary' } } },
            });
            sessionHttpBoundary = async (url) => {
                const { pathname, search } = new URL(url);
                if (pathname === '/v1/features' || pathname === '/v1/features/authenticated') {
                    return Response.json(features);
                }
                if (pathname === activationPath || pathname.startsWith(activationPath + '/')) {
                    requests.push(pathname + search);
                    return Response.json({ error: 'not_found' }, { status: 404 });
                }
                return null;
            };
            ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA(`entry-activation-${draftKind}`));
            routeBoundary.params = { spawnServerId: homeAScopeId };
            const { writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
            const writeTemporaryDraft = () => {
                writeNewSessionDraft({
                    scope: { serverId: homeAScopeId, accountId: 'account-a' },
                    draftId,
                    patch: {
                        text: 'Recover a waiting request',
                        authoring: {
                            executionTarget: {
                                kind: 'temporary_computer',
                                serverId: homeAScopeId,
                                artifactTarget: 'darwin-arm64',
                                workspace: { kind: 'choose_on_endpoint' },
                            },
                            ...(draftKind === 'referenced' ? {
                                temporaryComputerActivationRef: { v: 1, activationId, createdOnDeviceLabel: 'Creating device' },
                            } : {}),
                        },
                    },
                    materializationIntent: 'userEdit',
                });
            };
            if (draftKind === 'referenced') writeTemporaryDraft();

            const hook = await renderProductionCreateCaller({
                activeServerId: homeAScopeId, targetServerId: homeAScopeId, draftId, mountTemporaryController: true,
            });
            try {
                await flushHookEffects();
                if (draftKind === 'temporary') {
                    expect(requests).toEqual([]);
                    await act(async () => { writeTemporaryDraft(); });
                    await vi.waitFor(() => expect(requests).toContain(`${activationPath}?draftId=${draftId}`));
                }
                const expected = draftKind === 'ordinary' ? [] : draftKind === 'temporary'
                    ? [`${activationPath}?draftId=${draftId}`]
                    : [`${activationPath}/${activationId}`];
                expect(requests).toEqual(expected);
            } finally {
                await hook.unmount();
            }
        },
    );

    it('runs the simple composer Send once when a closed Temporary computer launch is replaced', async () => {
        await runTemporaryTeamModelJourney('replace-closed-launch');
    });

    it('reopens a Temporary computer draft without selecting or dispatching to an available Machine', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        routeBoundary.params = {};
        const draftId = crypto.randomUUID();
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const executionTarget = {
            kind: 'temporary_computer',
            serverId: homeAScopeId,
            artifactTarget: 'darwin-arm64',
            workspace: { kind: 'choose_on_endpoint' },
        } as const;
        const temporaryComputerActivationRef = {
            v: 1,
            activationId: '1d79cf10-cabc-4132-a8b8-bafaa7d60b2e',
            createdOnDeviceLabel: 'Creating device',
        } as const;
        const { writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        writeNewSessionDraft({
            scope,
            draftId,
            patch: {
                text: 'Preserve this waiting request',
                authoring: { executionTarget, temporaryComputerActivationRef, directory: '/retained-directory' },
            },
            materializationIntent: 'userEdit',
        });
        const hook = await renderProductionCreateCaller({
            activeServerId: homeAScopeId,
            targetServerId: homeAScopeId,
            draftId,
        });
        try {
            const model = hook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected simple creator fixture');
            expect(model.simpleProps.canCreate).toBe(false);
            expect(model.simpleProps.selectedPath).toBe('/retained-directory');
            socketBoundary.emits.mockClear();
            await act(async () => { await readProductionCreateAction(hook.getCurrent())({ initialMessage: 'skip' }); });
            expect(socketBoundary.emits).not.toHaveBeenCalled();
            expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({
                executionTarget,
                temporaryComputerActivationRef,
                selectedMachineId: null,
                selectedPath: '/retained-directory',
            });
        } finally {
            await hook.unmount();
        }
    });

    it('does not observe an active-Home activation reference through a different target Home', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await act(async () => { await arrangeHomeB(); });
        routeBoundary.params = {};
        const draftId = crypto.randomUUID();
        const sourceScope = { serverId: homeAScopeId, accountId: 'account-a' };
        const { writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        writeNewSessionDraft({
            scope: sourceScope,
            draftId,
            patch: {
                text: 'Move this request before activation',
                authoring: {
                    executionTarget: {
                        kind: 'temporary_computer',
                        serverId: homeBScopeId,
                        artifactTarget: 'darwin-arm64',
                        workspace: { kind: 'choose_on_endpoint' },
                    },
                    temporaryComputerActivationRef: {
                        v: 1,
                        activationId: '2d79cf10-cabc-4132-a8b8-bafaa7d60b2e',
                        createdOnDeviceLabel: 'Wrong Home',
                    },
                },
            },
            materializationIntent: 'userEdit',
        });

        const hook = await renderProductionCreateCaller({
            activeServerId: homeAScopeId,
            targetServerId: homeBScopeId,
            draftId,
        });
        try {
            // The model renders for target Home B. (Its former launchOverlay check only ever saw the retired
            // access screen; whether B's launch should see Home A's activation reference is the multi-Home owner's.)
            expect(hook.getCurrent().variant).toBe('simple');
        } finally {
            await hook.unmount();
        }
    });

    it('adopts two Homes and keeps explicit B creation scoped across A to B to A focus and reconnect', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        const focusBefore = profiles.getActiveServerSnapshot();
        const groupsBefore = profiles.loadHomeViewState()?.groups;
        await act(async () => { await arrangeHomeB(); });
        expect(profiles.getActiveServerSnapshot()).toMatchObject({
            serverId: focusBefore.serverId,
            serverUrl: focusBefore.serverUrl,
        });
        expect(profiles.loadHomeViewState()?.groups).toEqual(groupsBefore);
        await selectHomeView({
            version: 1,
            activeTargetKind: 'server',
            activeTargetId: homeBScopeId,
            groups: groupsBefore ?? [],
        });
        const createHook = await renderProductionCreateCaller({
            activeServerId: homeAScopeId,
            targetServerId: homeBScopeId,
        });
        const initialModel = createHook.getCurrent();
        expect(initialModel.variant === 'simple'
            ? initialModel.simpleProps.targetServerId
            : initialModel.wizardProps.machine.serverId).toBe(homeBScopeId);

        try {
            await act(async () => await profiles.setActiveServerId(homeB.id, { scope: 'device' }));
            expect(profiles.getActiveServerSnapshot().serverId).toBe(homeBScopeId);
            await act(async () => await profiles.setActiveServerId(homeA.id, { scope: 'device' }));
            expect(profiles.getActiveServerSnapshot().serverId).toBe(homeAScopeId);

            // The realtime client records the Home's URL in its normalized (trailing-slash) form.
            const homeBSocketUrl = new URL(homeB.serverUrl).href;
            const homeBSocket = socketBoundary.controls.get(homeBSocketUrl);
            expect(homeBSocket).toBeDefined();
            const homeBConnectsBeforeOutage = socketBoundary.connects.mock.calls
                .filter(([url]) => url === homeBSocketUrl).length;
            await act(async () => {
                homeBSocket?.disconnect();
                homeBSocket?.reconnect();
            });
            expect(socketBoundary.connects.mock.calls.filter(([url]) => url === homeBSocketUrl)).toHaveLength(
                homeBConnectsBeforeOutage + 1,
            );
            expect(profiles.getActiveServerSnapshot().serverId).toBe(homeAScopeId);

            const { storage } = await import('@/sync/domains/state/storageStore');
            const originalPaths = storage.getState().authoringMemory.recentMachinePaths;
            socketBoundary.fetches.mockClear();
            socketBoundary.emits.mockClear();
            await act(async () => {
                await readProductionCreateAction(createHook.getCurrent())({ initialMessage: 'skip' });
            });
            // Account authoring refreshes may still read focused Home A. Only
            // target-Machine admission and the spawn must stay on exact Home B.
            expect(socketBoundary.fetches.mock.calls
                .filter(([url]) => new URL(String(url)).pathname.startsWith('/v1/machines/machine-b')
                    || new URL(String(url)).pathname === '/v1/machines/read-batch')
                .every(([url]) => new URL(String(url)).origin === new URL(homeB.serverUrl).origin)).toBe(true);
            expect(sessionSpawnCalls()).toHaveLength(1);
            expect(sessionSpawnCalls()[0]).toMatchObject({
                serverUrl: homeB.serverUrl,
                token: homeBToken,
                input: { executionTarget: { serverId: homeBScopeId, machineId: 'machine-b' } },
            });
            expect(readStartFailure(createHook.getCurrent())).not.toBeNull();
            expect(routeBoundary.replace).not.toHaveBeenCalled();
            expect(observabilityBoundary.capture).not.toHaveBeenCalled();
            expect(storage.getState().authoringMemory.recentMachinePaths).toEqual(originalPaths);
        } finally {
            await createHook.unmount().catch(() => undefined);
        }
    });

    it.each([false, true])('retains exact-Home pending launch custody with checkout selection %s', async (withCheckout) => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({ version: 1, activeTargetKind: 'server', activeTargetId: homeBScopeId, groups: [] });
        routeBoundary.params = { machineId: 'machine-b', directory: '/workspace/project/packages/app', spawnServerId: homeBScopeId };
        const createHook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeBScopeId });
        const checkoutDraft: SessionAuthoringCheckoutCreationDraftV1 | null = withCheckout
            ? { kind: 'git_worktree', displayName: 'feature-session', baseRef: 'main', branchMode: 'new' }
            : null;
        try {
            const model = createHook.getCurrent();
            if (model.variant !== 'simple') throw new Error('Expected simple creator fixture');
            await act(async () => { model.simpleProps.setCheckoutCreationDraft(checkoutDraft); });
            socketBoundary.result = { type: 'pending', outcome: 'unknown', retryWithSameCreationKey: true };
            socketBoundary.emits.mockClear();
            await act(async () => { await readProductionCreateAction(createHook.getCurrent())({ initialMessage: 'skip' }); });
            const { SessionSpawnNewInputV2Schema} = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2');
            const first = SessionSpawnNewInputV2Schema.parse(sessionSpawnCalls()[0]?.input);
            expect(first).toMatchObject({
                executionTarget: { serverId: homeBScopeId, machineId: 'machine-b' },
                directory: { kind: 'path', path: '/workspace/project/packages/app' },
                checkoutCreationDraft: checkoutDraft,
            });
            expect(first.creationKey).toBeTruthy();
            const pendingModel = createHook.getCurrent();
            const pendingProps = pendingModel.variant === 'simple' ? pendingModel.simpleProps : pendingModel.wizardProps.footer;
            expect(pendingProps.pendingLaunchAttempt?.status).toBe('failed_retryable');
            await act(async () => { await readProductionCreateAction(createHook.getCurrent())({ initialMessage: 'skip' }); });
            expect(sessionSpawnCalls()).toHaveLength(2);
            const retry = SessionSpawnNewInputV2Schema.parse(sessionSpawnCalls()[1]?.input);
            expect(retry.creationKey).toBe(first.creationKey);
            expect(retry.checkoutCreationDraft).toEqual(checkoutDraft);
            expect(retry.executionTarget).toEqual(first.executionTarget);
        } finally {
            await createHook.unmount();
        }
    });

    it('mounts the durable source-context configuration without a recipe-only handoff replacing its folder', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({ version: 1, activeTargetKind: 'server', activeTargetId: homeBScopeId, groups: [] });
        const { storage } = await import('@/sync/domains/state/storageStore');
        storage.getState().activateProfileScope({ serverId: homeAScopeId, accountId: 'account-a' });
        const { createSessionFixture } = await import('@/dev/testkit');
        const { openNewSessionSourceContextNavigation } = await import('../navigation/newSessionSourceContextNavigation');
        const { useServerCredentialAccountScopeBindings } = await import('@/sync/domains/scope/useServerCredentialAccountScopes');
        const bindingHook = await renderHook(() => useServerCredentialAccountScopeBindings([homeBScopeId]));
        await vi.waitFor(() => expect(bindingHook.getCurrent().get(homeBScopeId)?.scope)
            .toEqual({ serverId: homeBScopeId, accountId: 'account-b' }));
        const source = createSessionFixture({ id: 'replay-source', serverId: homeBScopeId, metadata: {
            path: '/source/replay', host: 'home-b-machine', machineId: 'machine-b', flavor: 'codex',
        } });
        const { createPlainSessionByIdResponseFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        sessionHttpBoundary = (rawUrl) => {
            const url = new URL(rawUrl);
            return url.origin === 'https://home-b.example.test' && url.pathname === '/v2/sessions/replay-source'
                ? Response.json(createPlainSessionByIdResponseFixture(source)) : null;
        };
        const outcome = await openNewSessionSourceContextNavigation({
            sourceSessionId: 'replay-source', forkPoint: { type: 'latest' }, serverId: homeBScopeId,
            accountLifetime: bindingHook.getCurrent().get(homeBScopeId),
            restoredDraftText: 'Continue this edited message',
            navigateToNewSession: route => { routeBoundary.params = { ...route.params }; },
        });
        if (outcome.kind !== 'opened') throw new Error(JSON.stringify(outcome));
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeBScopeId, draftId: outcome.draftId });
        try {
            await vi.waitFor(() => {
                const model = hook.getCurrent();
                if (model.variant !== 'simple') throw new Error('Expected simple creator fixture');
                expect(model.simpleProps.selectedPath).toBe('/source/replay');
                expect(model.simpleProps.promptStore.getPrompt()).toBe('Continue this edited message');
            });
        } finally { await hook.unmount(); await bindingHook.unmount(); }
    });

    it.each([
        { source: 'ran on another account than the saved default', bound: 'studio', sent: 'studio' },
        { source: 'names no account', bound: null, sent: 'mine' },
        { source: 'is read only at a second try', bound: 'studio', sent: 'studio', unreadableAtFirst: true },
    ] as const)('starts a continued draft opened on another device with the account it shows when the earlier Session $source', async ({ bound, sent, ...first }) => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({ version: 1, activeTargetKind: 'server', activeTargetId: homeBScopeId, groups: [] });
        const { storage } = await import('@/sync/domains/state/storageStore');
        storage.getState().activateProfileScope({ serverId: homeAScopeId, accountId: 'account-a' });
        const { createSessionFixture } = await import('@/dev/testkit');
        const { createPlainSessionByIdResponseFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const { createConnectedPurposeCatalogHttpBoundary } = await import('@/dev/testkit/harness/connectedAccountCatalogBoundary');
        const { getBundledAgentDeclaration } = await import('@/agents/catalog/catalog');
        const { qualifyPluginContributionReferenceV1, buildQualifiedPluginContributionKey } = await import('@happier-dev/protocol/plugins/contributionIdentity');
        const { SessionSpawnNewInputV2Schema } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2');
        const { getConnectedAccountCatalogValue } = await import('@/sync/store/settings/connectedAccountCatalogSnapshot');
        const { writeSessionDraftLocalSupplement } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { openNewSessionSourceContextNavigation } = await import('../navigation/newSessionSourceContextNavigation');
        const { useServerCredentialAccountScopeBindings } = await import('@/sync/domains/scope/useServerCredentialAccountScopes');
        const agent = getBundledAgentDeclaration('codex')!;
        const declared = agent.connectedAccounts![0]!;
        const service = qualifyPluginContributionReferenceV1(declared.service, agent.identity.pluginId);
        const serviceKey = buildQualifiedPluginContributionKey(service);
        const purposes = createConnectedPurposeCatalogHttpBoundary({ initialValue: { v: 1, bindings: [{
            purpose: { consumer: agent.identity, purpose: declared.purpose },
            target: { kind: 'account', account: { service, accountId: 'mine' } } }] } });
        const source = createSessionFixture({ id: 'earlier', serverId: homeBScopeId, metadata: {
            path: '/source/replay', host: 'home-b-machine', machineId: 'machine-b', flavor: 'codex',
            ...(bound ? { connectedServices: { v: 2, bindingsByServiceId: { [serviceKey]: { source: 'connected', selection: 'profile', profileId: bound } } } } : {}),
        } });
        let readable = true;
        sessionHttpBoundary = async (rawUrl, init) => {
            const url = new URL(rawUrl);
            if (url.origin !== 'https://home-b.example.test') return null;
            if (url.pathname === purposes.path) return purposes.handle(rawUrl, init);
            if (url.pathname !== '/v2/sessions/earlier') return null;
            return readable ? Response.json(createPlainSessionByIdResponseFixture(source))
                : Response.json({ error: 'Session not found' }, { status: 404 });
        };
        const scope = { serverId: homeBScopeId, accountId: 'account-b' };
        const bindingHook = await renderHook(() => useServerCredentialAccountScopeBindings([homeBScopeId]));
        await vi.waitFor(() => expect(bindingHook.getCurrent().get(homeBScopeId)?.scope).toEqual(scope));
        const opened = await openNewSessionSourceContextNavigation({
            sourceSessionId: 'earlier', forkPoint: { type: 'latest' }, serverId: homeBScopeId,
            accountLifetime: bindingHook.getCurrent().get(homeBScopeId), restoredDraftText: 'Go on here',
            navigateToNewSession: route => { routeBoundary.params = { ...route.params }; },
        });
        await bindingHook.unmount();
        if (opened.kind !== 'opened') throw new Error(JSON.stringify(opened));
        const { draftId } = opened;
        // The account chosen for a draft stays on the device where it was chosen.
        writeSessionDraftLocalSupplement({ scope, address: { kind: 'newSession', draftId }, patch: { newSessionLocalState: null } });
        readable = !('unreadableAtFirst' in first);
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeBScopeId, draftId });
        try {
            await vi.waitFor(() => expect(getConnectedAccountCatalogValue(scope, 'purposes')).toMatchObject({ status: 'ready', stale: false }));
            await flushHookEffects({ cycles: 8, turns: 4 });
            if (!readable) {
                const model = hook.getCurrent();
                const { canCreate, connectionStatus } = model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
                expect(canCreate).toBe(false);
                expect(connectionStatus?.action?.label).toBe('common.retry');
                readable = true;
                await act(async () => { connectionStatus!.action!.onPress(); });
                await flushHookEffects({ cycles: 8, turns: 4 });
            }
            await act(async () => { await readProductionCreateAction(hook.getCurrent())(); });
            expect(SessionSpawnNewInputV2Schema.parse(sessionSpawnCalls()[0]?.input)).toMatchObject({ sourceContext: { sourceSessionId: 'earlier' },
                connectedServices: { bindingsByServiceId: { [serviceKey]: { source: 'connected', selection: 'profile', profileId: sent } } } });
        } finally { await hook.unmount(); }
    });

    it.each([
        { sourceAvailable: true, sourceMessageRole: undefined, expectedCutoff: undefined },
        { sourceAvailable: false, sourceMessageRole: undefined, expectedCutoff: undefined },
        { sourceAvailable: true, sourceMessageRole: 'user' as const, expectedCutoff: 6 },
        { sourceAvailable: true, sourceMessageRole: 'agent' as const, expectedCutoff: 7 },
    ])('configures the authorized foreign-Home fork (access $sourceAvailable, selected role $sourceMessageRole)', async ({ sourceAvailable, sourceMessageRole, expectedCutoff }) => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { createSessionFixture } = await import('@/dev/testkit');
        const { openSessionForkStrategyFlow } = await import('@/components/sessions/fork/openSessionForkStrategyFlow');
        const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { SessionCurrentProjectionRecordV1Schema } = await import('@happier-dev/protocol/sessions/listing/response');
        const { readPresentationNotice, retirePresentationNotice } = await import('@/components/sessions/presentation/presentationNotices');
        retirePresentationNotice();
        const source = createSessionFixture({ id: 'same-session', serverId: homeBScopeId, metadata: {
            path: '/source/home-b', host: 'home-b-machine', machineId: 'machine-b', flavor: 'codex',
        } });
        if (!source.access) throw new Error('Source fixture requires canonical Session access');
        storage.getState().applySessions([createSessionFixture({ id: source.id, serverId: homeAScopeId,
            metadata: { path: '/focused/home-a', host: 'home-a-machine', machineId: 'machine-a', flavor: 'codex' } })]);
        const sourceResponse = SessionCurrentProjectionRecordV1Schema.parse({
            id: source.id, seq: source.seq, createdAt: source.createdAt, updatedAt: source.updatedAt,
            active: source.active, activeAt: source.activeAt, encryptionMode: 'plain', dataEncryptionKey: null,
            metadata: JSON.stringify(source.metadata), metadataVersion: source.metadataVersion, metadataLayoutVersion: 0,
            agentState: null, agentStateVersion: source.agentStateVersion, pendingVersion: source.pendingVersion,
            responsibleAccountId: null, responsibleAccount: null, share: null,
            effectiveAccess: { v: 1, level: 'owner', sources: [{ kind: 'owner' }], audienceContext: null,
                capabilities: source.access.capabilities },
        });
        const sourceReads: Array<Readonly<{ home: string; authorization: string | null }>> = [];
        sessionHttpBoundary = (rawUrl, init) => {
            const url = new URL(rawUrl);
            if (url.pathname !== `/v2/sessions/${source.id}`) return null;
            sourceReads.push({ home: url.origin, authorization: new Headers(init?.headers).get('authorization') });
            if (url.origin !== 'https://home-b.example.test') return Response.json({ error: 'Session not found' }, { status: 404 });
            if (!sourceAvailable) return Response.json({ error: 'Access denied' }, { status: 403 });
            return Response.json({ session: sourceResponse });
        };
        modalBoundary.show.mockClear();
        openSessionForkStrategyFlow({
            sessionId: source.id, forkSupportSource: source,
            serverId: homeBScopeId, machineId: 'machine-b',
            forkPoint: sourceMessageRole ? { type: 'seq', upToSeqInclusive: 7 } : { type: 'latest' },
            sourceMessageRole,
            ...(sourceMessageRole === 'user' ? { firstUserSequence: 3, restoredDraftText: 'Editable source prompt' } : {}),
            settings: null, replayEnabled: true, executionRunsEnabled: false, agentSwitchingEnabled: true,
            navigation: { push: routeBoundary.push }, navigateToSession: vi.fn(),
            navigateToNewSession: route => { routeBoundary.params = { ...route.params }; },
        });
        const modal = modalBoundary.show.mock.calls[0]?.[0];
        if (!modal || typeof modal !== 'object' || !('props' in modal)
            || !modal.props || typeof modal.props !== 'object' || !('onConfigureNewSession' in modal.props)
            || typeof modal.props.onConfigureNewSession !== 'function') throw new Error('Missing Configure action');
        const configureNewSession = modal.props.onConfigureNewSession;
        await act(async () => { configureNewSession(); });
        if (!sourceAvailable) {
            await vi.waitFor(() => expect(readPresentationNotice()).toMatchObject({
                key: 'session-authoring-open', severity: 'error', message: 'errors.operationFailed',
            }));
            expect(routeBoundary.params.draftId).toBeUndefined();
            expect(sourceReads).toContainEqual({ home: 'https://home-b.example.test', authorization: `Bearer ${homeBToken}` });
            expect(sourceReads.every(read => read.home === 'https://home-b.example.test' && read.authorization === `Bearer ${homeBToken}`)).toBe(true);
            retirePresentationNotice();
            return;
        }
        await vi.waitFor(() => expect(routeBoundary.params.draftId).toEqual(expect.any(String)));
        const draftId = routeBoundary.params.draftId;
        if (!draftId) throw new Error('Configure did not open a durable draft');
        expect(readNewSessionDraftFromRepository({ scope: { serverId: homeBScopeId, accountId: 'account-b' }, draftId }))
            .toMatchObject({ selectedPath: '/source/home-b', selectedMachineId: 'machine-b' });
        expect(readNewSessionDraftFromRepository({ scope: { serverId: homeBScopeId, accountId: 'account-b' }, draftId })?.continuedSession)
            .toEqual({ sourceContext: { v: 1, kind: 'session_replay', sourceSessionId: source.id,
                forkPoint: expectedCutoff === undefined ? { type: 'latest' } : { type: 'seq', upToSeqInclusive: expectedCutoff } } });
        if (sourceMessageRole === 'user') {
            expect(readNewSessionDraftFromRepository({ scope: { serverId: homeBScopeId, accountId: 'account-b' }, draftId }))
                .toMatchObject({ input: 'Editable source prompt' });
        }
        expect(readNewSessionDraftFromRepository({ scope: { serverId: homeAScopeId, accountId: 'account-a' }, draftId })).toBeNull();
        expect(sourceReads).toContainEqual({ home: 'https://home-b.example.test', authorization: `Bearer ${homeBToken}` });
        expect(sourceReads.every(read => read.home === 'https://home-b.example.test' && read.authorization === `Bearer ${homeBToken}`)).toBe(true);
    });

    it('pairs external authoring Action ingress with editable reopen and exactly one explicit Send', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({ version: 1, activeTargetKind: 'server', activeTargetId: homeBScopeId, groups: [] });
        const { storage } = await import('@/sync/domains/state/storageStore');
        storage.getState().activateProfileScope({ serverId: homeAScopeId, accountId: 'account-a' });
        await storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
        const { SessionAuthoringOpenResultV1Schema } = await import('@happier-dev/protocol/plugins/ui');
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { resetSessionDraftRepositoryForTests } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { SessionSpawnNewInputV2Schema} = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2');
        socketBoundary.emits.mockClear();
        const opened = await createDefaultActionExecutor().execute('session.authoring.open', {
            seed: { prompt: 'Help me update this review integration.' },
        }, { surface: 'ui', authority: 'present_user', serverId: homeAScopeId, expectedAccountId: 'account-a' });
        expect(opened.ok).toBe(true);
        if (!opened.ok) throw new Error(opened.errorCode);
        const acknowledgement = SessionAuthoringOpenResultV1Schema.parse(opened.result);
        if (acknowledgement.kind !== 'opened') throw new Error(JSON.stringify(acknowledgement));
        expect(routeBoundary.push).toHaveBeenCalledWith({ pathname: '/new', params: {
            draftId: acknowledgement.draftId, draftServerId: homeAScopeId, draftAccountId: 'account-a',
        } });
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draft = readNewSessionDraftFromRepository({ scope, draftId: acknowledgement.draftId });
        if (!draft) throw new Error('Expected the Action-owned draft');
        writeNewSessionDraftToRepository({ scope, draftId: acknowledgement.draftId, draft: { ...draft,
            input: 'My edited external integration request', selectedPath: '/external/review', selectedMachineId: 'machine-b',
            targetServerId: homeBScopeId, executionTarget: { kind: 'machine', target: { serverId: homeBScopeId, machineId: 'machine-b' } },
        } });
        resetSessionDraftRepositoryForTests();
        routeBoundary.params = {};
        const { createSessionAccessFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const { SessionCurrentProjectionRecordV1Schema} = await import('@happier-dev/protocol/sessions/listing/response');
        const { createSessionOwnerMetadataV1, createPlainSessionOwnerMetadataEnvelopeV1, projectSessionSharedMetadataV1 } =
            await import('@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1');
        const metadata = { path: '/external/review', host: 'home-b-machine', machineId: 'machine-b', flavor: 'codex' };
        const admitted = createSessionOwnerMetadataV1({ metadata });
        if (!admitted.ok) throw new Error('Expected admitted created Session metadata');
        const record = SessionCurrentProjectionRecordV1Schema.parse({
            id: 'external-authoring-created', createdAt: 1, updatedAt: 1, seq: 0, active: false, activeAt: 0,
            encryptionMode: 'plain', dataEncryptionKey: null, metadataLayoutVersion: 1, metadataVersion: 1,
            metadata: JSON.stringify(projectSessionSharedMetadataV1({ metadata })),
            ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1(admitted.ownerMetadata),
            agentStateVersion: 0, agentState: null, share: null,
            effectiveAccess: { v: 1, level: 'owner', sources: [{ kind: 'owner' }], capabilities: createSessionAccessFixture().capabilities },
            responsibleAccountId: null, responsibleAccount: null,
        });
        sessionHttpBoundary = url => new URL(url).pathname === `/v2/sessions/${record.id}`
            ? Response.json({ session: record }) : null;
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeBScopeId, draftId: acknowledgement.draftId });
        try {
            expect(readNewSessionDraftFromRepository({ scope, draftId: acknowledgement.draftId })?.input).toBe('My edited external integration request');
            expect(sessionSpawnCalls()).toHaveLength(0);
            const { getConnectedAccountCatalogValue } = await import('@/sync/store/settings/connectedAccountCatalogSnapshot');
            await vi.waitFor(() => expect(getConnectedAccountCatalogValue({ serverId: homeBScopeId, accountId: 'account-b' }, 'purposes')).toMatchObject({ status: 'ready', stale: false }));
            socketBoundary.result = { type: 'success', disposition: 'created', sessionId: 'external-authoring-created',
                executionTarget: { serverId: homeBScopeId, machineId: 'machine-b' }, organizationPlacement: { folderId: null, tagIds: [] },
                initialInput: { status: 'accepted', localId: 'external-first-turn' } };
            await act(async () => { await readProductionCreateAction(hook.getCurrent())(); });
            const spawns = sessionSpawnCalls();
            expect(spawns, JSON.stringify({ alerts: modalBoundary.alert.mock.calls,
                exceptions: observabilityBoundary.capture.mock.calls.map(([error]) => error instanceof Error ? error.stack : error),
                requests: socketBoundary.fetches.mock.calls,
                rpcMethods: socketBoundary.emits.mock.calls.map(([request]) => request.payload?.method),
            })).toHaveLength(1);
            expect(SessionSpawnNewInputV2Schema.parse(spawns[0]?.input)).toMatchObject({
                directory: { kind: 'path', path: '/external/review' }, initialInput: { text: 'My edited external integration request' },
            });
            const destination = new URL(String(routeBoundary.replace.mock.calls[0]?.[0]), 'https://happier.invalid');
            expect(destination.pathname).toBe('/session/external-authoring-created');
            expect(destination.searchParams.get('serverId')).toBe(homeBScopeId);
            expect(modalBoundary.alert).not.toHaveBeenCalled();
            expect(observabilityBoundary.capture).not.toHaveBeenCalled();
        } finally { await hook.unmount(); }
    });

    it.each([
        { edit: 'replace', launchHome: 'origin', birth: false, retireSource: false },
        { edit: 'clear-then-type', launchHome: 'origin', birth: false, retireSource: false },
        { edit: 'replace', launchHome: 'other', birth: false, retireSource: false },
        { edit: 'replace', launchHome: 'origin', birth: true, retireSource: false },
        { edit: 'replace', launchHome: 'other', birth: true, retireSource: false },
        { edit: 'replace', launchHome: 'other', birth: true, retireSource: true },
    ] as const)('explicit Send retains the seeded Project setup origin after $edit prompt editing and $launchHome launch Home selections (birth=$birth, retireSource=$retireSource)', async ({ edit, launchHome, birth, retireSource }) => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('', { applyConnectionManager: true }));
        await arrangeHomeB();
        const launchServerId = launchHome === 'origin' ? homeAScopeId : homeBScopeId;
        const launchProfile = launchHome === 'origin' ? homeA : homeB;
        const launchAccountId = launchHome === 'origin' ? 'account-a' : 'account-b';
        const launchToken = launchHome === 'origin' ? homeAToken : homeBToken;
        await selectHomeView({ version: 1, activeTargetKind: 'server', activeTargetId: launchServerId, groups: [] });
        const { writeNewSessionDraftToRepository, readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { resetSessionDraftRepositoryForTests } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { createSessionAccessFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const [{ SessionCurrentProjectionRecordV1Schema}, { SessionSpawnNewInputV2Schema}] = await Promise.all([import('@happier-dev/protocol/sessions/listing/response'), import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2')]);
        const { projectSessionDisplayV1, sealSessionSharedDisplayEnvelopeV1, sealSessionOwnerDisplayEnvelopeV1} =
            await import('@happier-dev/protocol/sessions');
        const { ConnectedAccountCatalogRowReadResponseV1Schema, emptyConnectedAccountCatalogRecordV1 } =
            await import('@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1');
        const { getConnectedAccountCatalogValue } = await import('@/sync/store/settings/connectedAccountCatalogSnapshot');
        const { createSessionOwnerMetadataV1, createPlainSessionOwnerMetadataEnvelopeV1, projectSessionSharedMetadataV1,
            SessionMetadataTuplePatchV1Schema, SessionMetadataTuplePatchSuccessV1Schema } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1');
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const origin = { kind: 'project', accountId: scope.accountId, page: 'scripts', comparisonId: 'original-comparison',
            layoutId: 'release-dashboard', surface: 'tabs', companion: 'files', resource: { kind: 'file', path: 'src/original.ts' },
            workspace: { serverId: homeAScopeId, workspaceId: 'original-workspace', machineId: 'original-machine', rootPath: '/original/project' } } as const;
        const setupPrompt = 'Review the original changes';
        // The edited draft still copies the original Project's files, so the receiving Home admits that source Machine.
        const originalMachine = (await import('@/dev/testkit')).createMachineFixture({ id: origin.workspace.machineId, activeAt: Date.now() });
        workspaceSyncSources.set(origin.workspace.machineId, { ...createPlainMachineRowFixture({
            id: origin.workspace.machineId, accountId: 'account-a', machine: originalMachine }), installationId: 'original-installation' });
        const { seedAndOpenNewSession } = await import('@/components/sessions/new/newSessionSeedComposer');
        const { admitProjectAuthoringOrigin } = await import('@/components/projects/detail/projectRouteState');
        const { createProjectAccountRowsFixture } = await import('@/dev/testkit/fixtures/projectAccountRows');
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
        storage.getState().activateProfileScope(scope);
        storage.getState().activateProjectAccountRowsScope(scope);
        storage.getState().applyProjectAccountRowsForScope(scope, createProjectAccountRowsFixture(scope, { workspaceRefs: [{
            id: origin.workspace.workspaceId, serverId: homeAScopeId, machineId: origin.workspace.machineId,
            rootPath: origin.workspace.rootPath, createdAtMs: 1,
        }] }));
        const lifetime = captureActiveServerAccountScopeLifetime();
        expect(seedAndOpenNewSession({ scope, createDraftId: () => draftId, isCurrent: () => lifetime?.isCurrent() === true,
            admitOrigin: origin => admitProjectAuthoringOrigin(origin, scope),
            seed: { origin, sessionName: 'Set up the checkout', prompt: setupPrompt,
                placement: { kind: 'exactTarget', serverId: homeAScopeId,
                    machineId: 'original-machine', directory: '/original/project' } },
            navigateToNewSession: () => { routeBoundary.params = { draftId }; },
        })).toMatchObject({ kind: 'opened', draftId });
        // Real setup opens the still-mounted repository; keep that warm path
        // alongside the existing serialized reopen cases.
        const reopenRepository = edit === 'clear-then-type' || launchHome === 'other';
        if (reopenRepository) resetSessionDraftRepositoryForTests();
        const reopened = readNewSessionDraftFromRepository({ scope, draftId });
        if (!reopened) throw new Error('Expected the persisted authoring draft');
        writeNewSessionDraftToRepository({ scope, draftId, draft: { ...reopened, targetServerId: launchServerId,
            selectedMachineId: 'machine-b', selectedPath: '/edited/project',
            executionTarget: { kind: 'machine', target: { serverId: launchServerId, machineId: 'machine-b' } } } });
        if (reopenRepository) resetSessionDraftRepositoryForTests();
        routeBoundary.params = {};
        const metadata = { path: '/edited/project', host: 'home-b-machine', machineId: 'machine-b', flavor: 'codex',
            work: { memoryEnabled: false, viewPreferences: { toolCalls: 'shown' } } };
        const admitted = createSessionOwnerMetadataV1({ metadata });
        if (!admitted.ok) throw new Error('Expected admitted created Session metadata');
        const sessionId = `created-origin-send-${edit}-${launchHome}-${birth}-${retireSource}`;
        let record = SessionCurrentProjectionRecordV1Schema.parse({
            id: sessionId, createdAt: 1, updatedAt: 1, seq: 0, active: false, activeAt: 0,
            encryptionMode: 'plain', dataEncryptionKey: null, metadataLayoutVersion: 1, metadataVersion: 1,
            metadata: JSON.stringify(projectSessionSharedMetadataV1({ metadata })),
            ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1(admitted.ownerMetadata),
            agentStateVersion: 0, agentState: null, share: null,
            effectiveAccess: { v: 1, level: 'owner', sources: [{ kind: 'owner' }], capabilities: createSessionAccessFixture().capabilities },
            responsibleAccountId: null, responsibleAccount: null,
        });
        const writes: Array<{ url: string; patch: ReturnType<typeof SessionMetadataTuplePatchV1Schema.parse> }> = [];
        const originWrites: typeof writes = [];
        const relationships: unknown[] = [];
        sessionHttpBoundary = (url, init) => {
            if (new URL(url).pathname === '/v1/account/project-rows/authoring-session') {
                expect(new URL(url).origin).toBe(new URL(homeA.serverUrl).origin);
                expect(record.ownerMetadata).toMatchObject({ t: 'plain', v: { work: { authoringOriginV1: origin } } });
                relationships.push(JSON.parse(String(init?.body)));
                return Response.json({ status: 'absent' });
            }
            if (new URL(url).pathname === '/v1/account/entity-rows/connected-accounts/purposes') {
                expect(new URL(url).origin).toBe(new URL(launchProfile.serverUrl).origin);
                expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${launchToken}`);
                return Response.json(ConnectedAccountCatalogRowReadResponseV1Schema.parse({
                    status: 'present', revision: 1,
                    content: { t: 'plain', v: emptyConnectedAccountCatalogRecordV1('purposes') },
                }));
            }
            if (new URL(url).pathname !== `/v2/sessions/${sessionId}`) return null;
            expect(new URL(url).origin).toBe(new URL(launchProfile.serverUrl).origin);
            expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${launchToken}`);
            if (init?.method === 'PATCH') {
                const patch = SessionMetadataTuplePatchV1Schema.parse(JSON.parse(String(init.body)));
                if (patch.mode !== 'owner') throw new Error('Expected the owner-private tuple writer');
                writes.push({ url, patch });
                const previousOrigin = record.ownerMetadata?.t === 'plain' ? record.ownerMetadata.v.work?.authoringOriginV1 : undefined;
                const nextOrigin = patch.ownerMetadata.t === 'plain' ? patch.ownerMetadata.v.work?.authoringOriginV1 : undefined;
                // Runtime/model publications also PATCH this tuple. Count the
                // observed origin transition, not those independent mutations.
                if (JSON.stringify(previousOrigin) !== JSON.stringify(nextOrigin)) originWrites.push({ url, patch });
                record = SessionCurrentProjectionRecordV1Schema.parse({ ...record,
                    metadata: patch.sharedMetadata.ciphertext, ownerMetadata: patch.ownerMetadata,
                    metadataVersion: record.metadataVersion + 1, agentState: patch.agentState.ciphertext,
                    agentStateVersion: (record.agentStateVersion ?? 0) + 1 });
                return Response.json(SessionMetadataTuplePatchSuccessV1Schema.parse({ success: true, metadataLayoutVersion: 1,
                    sharedMetadata: { version: record.metadataVersion }, agentState: { version: record.agentStateVersion } }));
            }
            return Response.json({ session: record });
        };
        socketBoundary.emits.mockClear();
        const createHook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: launchServerId, draftId,
            authoringOriginAtBirth: birth });
        try {
            // Send inherits the selected launch Account's defaults.
            // Let the real scoped reader admit its HTTP row before pressing the production action.
            await vi.waitFor(() => expect(getConnectedAccountCatalogValue({
                serverId: launchServerId, accountId: launchAccountId,
            }, 'purposes')).toMatchObject({ status: 'ready', stale: false }));
            const model = createHook.getCurrent();
            const composer = model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
            if (edit === 'clear-then-type') {
                await act(async () => { composer.setSessionPrompt(''); });
                expect(readNewSessionDraftFromRepository({ scope, draftId })?.input).toBe('');
            }
            const editedPrompt = 'Please inspect the project setup after my edits.';
            await act(async () => { composer.setSessionPrompt(editedPrompt); });
            const readAgentControls = () => {
                const current = createHook.getCurrent();
                return current.variant === 'simple' ? current.simpleProps : current.wizardProps.agent;
            };
            const codex = readAgentControls().agentPickerOptions?.find(option => option.id.includes('codex'));
            if (!codex) throw new Error('Expected the available Codex picker option');
            const selectAgent = readAgentControls().onAgentPickerSelect;
            if (!selectAgent) throw new Error('Missing Agent picker selection action');
            await act(async () => { selectAgent(codex.id); });
            const selectModel = readAgentControls().setModelMode;
            if (!selectModel) throw new Error('Missing model selection action');
            await act(async () => { selectModel('gpt-6-luna'); });
            const poolId = '00000000-0000-4000-8000-000000001013';
            // Pool selection resolves to an exact Machine and hands these route
            // operands to New Session. Exercise that production route consumer.
            routeBoundary.params = { ...routeBoundary.params,
                machineId: 'machine-b', spawnServerId: launchServerId, machinePoolId: poolId };
            await createHook.rerender();
            const { resolveNewSessionDraftAutoPersistDelayMs } = await import('./useNewSessionDraftAutoPersist');
            // Exercise the real delayed authoring write as well as the immediate
            // Composer write; sending before autosave would miss lost local custody.
            await act(async () => {
                await new Promise(resolve => setTimeout(resolve, resolveNewSessionDraftAutoPersistDelayMs({
                    platformOS: 'web', draftTextLength: editedPrompt.length,
                }) + 1));
            });
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.input).toBe(editedPrompt);
            expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({
                agentType: 'codex', modelSelection: { ref: { modelId: 'gpt-6-luna' } },
                executionTarget: { kind: 'machine', target: { serverId: launchServerId, machineId: 'machine-b' },
                    selectionOrigin: { kind: 'machine_pool', poolId } },
            });
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.authoringOrigin).toEqual(origin);
            expect(writes).toHaveLength(0);
            expect(sessionSpawnCalls()).toHaveLength(0);
            socketBoundary.result = { type: 'success', disposition: 'created', sessionId: record.id,
                executionTarget: { serverId: launchServerId, machineId: 'machine-b' },
                organizationPlacement: { folderId: null, tagIds: [] }, initialInput: { status: 'accepted', localId: 'origin-first-turn' } };
            if (birth) {
                const born = createSessionOwnerMetadataV1({ metadata: { ...metadata,
                    work: { ...metadata.work, authoringOriginV1: origin } } });
                if (!born.ok) throw new Error('Expected admitted daemon birth owner fixture');
                record = SessionCurrentProjectionRecordV1Schema.parse({ ...record,
                    ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1(born.ownerMetadata), metadataVersion: 13 });
                const display = projectSessionDisplayV1({ sharedMetadata: projectSessionSharedMetadataV1({ metadata }),
                    ownerMetadata: born.ownerMetadata });
                if (!display.owner) throw new Error('Expected daemon birth owner display');
                const shared = await sealSessionSharedDisplayEnvelopeV1({ sessionMode: 'plain', display: display.shared });
                const owner = sealSessionOwnerDisplayEnvelopeV1({ writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }), accountMode: 'plain', display: display.owner });
                if (!shared.ok || !owner.ok) throw new Error('Expected daemon birth display envelopes');
                record = SessionCurrentProjectionRecordV1Schema.parse({ ...record, displayProjectionV1: {
                    v: 1, sourceMetadataVersion: record.metadataVersion, metadataLayoutVersion: 1,
                    shared: shared.envelope, owner: owner.envelope,
                } });
            }
            socketBoundary.emits.mockClear();
            await act(async () => { await readProductionCreateAction(createHook.getCurrent())(); });
            const spawn = sessionSpawnCalls()[0];
            expect(spawn, JSON.stringify({ alerts: modalBoundary.alert.mock.calls,
                alertStacks: modalBoundary.alertStacks,
                errors: observabilityBoundary.capture.mock.calls.map(([error]) => error instanceof Error ? error.stack : error),
                requests: socketBoundary.fetches.mock.calls })).toBeDefined();
            expect(SessionSpawnNewInputV2Schema.parse(spawn?.input)).toMatchObject({
                executionTarget: { serverId: launchServerId, machineId: 'machine-b' },
                directory: { kind: 'path', path: '/edited/project' },
                initialInput: { text: editedPrompt },
                ...(birth ? { authoringOrigin: origin } : {}),
            });
            if (!birth) expect(spawn?.input).not.toHaveProperty('authoringOrigin');
            expect(record.ownerMetadata).toMatchObject({ t: 'plain', v: { work: {
                memoryEnabled: false, viewPreferences: { toolCalls: 'shown' }, authoringOriginV1: origin,
            } } });
            if (birth) expect(originWrites).toHaveLength(0);
            else expect(writes.some(({ patch }) => patch.mode === 'owner' && patch.ownerMetadata.t === 'plain'
                && patch.ownerMetadata.v.work?.authoringOriginV1?.comparisonId === origin.comparisonId)).toBe(true);
            expect(relationships).toEqual([{ key: { kind: 'workspace-ref', serverId: homeAScopeId, id: origin.workspace.workspaceId },
                session: { serverId: launchServerId, sessionId: record.id } }]);
            expect(record.metadata).not.toContain('original-comparison');
            expect(record.metadata).not.toContain('/original/project');
            expect(record.metadata).not.toContain('release-dashboard');
            const { resolveProjectAuthoringReturn } = await import('@/components/projects/detail/projectRouteState');
            const destination = resolveProjectAuthoringReturn(origin, { scope, workspaceRefs: [{
                id: origin.workspace.workspaceId, serverId: origin.workspace.serverId, machineId: origin.workspace.machineId,
                rootPath: origin.workspace.rootPath, createdAtMs: 1,
            }] });
            expect(destination.kind).toBe('ready');
            if (destination.kind !== 'ready') throw new Error('Expected admitted original return');
            expect(Object.fromEntries(new URL(destination.href, 'https://happier.test').searchParams)).toMatchObject({
                serverId: homeAScopeId, layoutId: 'release-dashboard', right: 'files', mobileSurface: 'tabs', initialFile: 'src/original.ts',
            });
            expect(routeBoundary.replace, JSON.stringify({ alerts: modalBoundary.alert.mock.calls,
                errors: observabilityBoundary.capture.mock.calls.map(([error]) => error instanceof Error ? error.stack : error),
                draft: readNewSessionDraftFromRepository({ scope, draftId }), route: routeBoundary.params,
                settingsScope: storage.getState().settingsScope,
            })).toHaveBeenCalled();
            if (edit === 'replace') {
                await createHook.unmount();
                const recoveredDraftId = crypto.randomUUID();
                const recoveredAttemptId = crypto.randomUUID();
                writeNewSessionDraftToRepository({ scope, draftId: recoveredDraftId,
                    draft: { ...reopened, targetServerId: launchServerId,
                        executionTarget: { kind: 'machine', target: { serverId: launchServerId, machineId: 'machine-b' } },
                        launchUserAttemptId: recoveredAttemptId } });
                const { captureNewSessionDraftLaunchCurrentness } = await import('../modules/newSessionDraftLifecycle');
                captureNewSessionDraftLaunchCurrentness({ scope, draftId: recoveredDraftId, launchUserAttemptId: recoveredAttemptId });
                const { acquireSpawnAttemptCustody, markSpawnAttemptSubmitted } = await import('@/sync/domains/session/spawn/spawnAttemptNonceStore');
                const recoveredAttempt = { scope: { serverId: launchServerId, accountId: launchAccountId },
                    machineId: 'machine-b', targetFingerprint: `recovered:${recoveredAttemptId}`,
                    userAttemptId: recoveredAttemptId, seedNonce: `nonce:${recoveredAttemptId}` };
                await acquireSpawnAttemptCustody({ ...recoveredAttempt,
                    authoringOriginPersistence: birth ? 'daemon-birth' : 'legacy-checkpoint' });
                await markSpawnAttemptSubmitted({ ...recoveredAttempt, nonce: recoveredAttempt.seedNonce });
                if (!birth) record = SessionCurrentProjectionRecordV1Schema.parse({ ...record,
                    ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1(admitted.ownerMetadata),
                    metadataVersion: record.metadataVersion + 1 });
                const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
                const { ActionOperationSnapshotV1Schema } = await import('@happier-dev/protocol/actions/operations/v1');
                const { projectSessionSpawnNewActionResultV1, SessionSpawnNewResultV1Schema } =
                    await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1');
                actionOperationStore.mergeSnapshots({ serverId: launchServerId, snapshots: [ActionOperationSnapshotV1Schema.parse({
                    version: 1, operationId: `operation:${recoveredAttemptId}`, revision: 2,
                    actionId: 'session.spawn_new', state: 'succeeded', scope: { accountId: launchAccountId, machineId: 'machine-b' },
                    title: 'Create session', requestId: recoveredAttemptId, createdAt: 1, startedAt: 1, settledAt: 2,
                    cancellation: 'supported', result: projectSessionSpawnNewActionResultV1(SessionSpawnNewResultV1Schema.parse(socketBoundary.result)),
                })] });
                const { useNewSessionActionOperationReconciliation } = await import('./screenModel/useNewSessionActionOperationReconciliation');
                const disableDraftPersistence = vi.fn();
                const resetLaunchRequestId = vi.fn();
                const router = { replace: routeBoundary.replace };
                const originWritesBeforeRecovery = originWrites.length;
                const spawnCount = sessionSpawnCalls().length;
                if (retireSource) {
                    const boundaryBeforeRetirement = sessionHttpBoundary;
                    let armed = true;
                    sessionHttpBoundary = async (url, init) => {
                        if (armed && new URL(url).pathname === `/v2/sessions/${record.id}` && (!init?.method || init.method === 'GET')) {
                            armed = false;
                            await TokenStorage.setCredentialsForServerUrl(homeA.serverUrl, { serverId: homeAScopeId }, {
                                token: tokenFor('replacement-source-account'),
                            });
                        }
                        return await boundaryBeforeRetirement?.(url, init) ?? null;
                    };
                }
                const recovery = await renderHook(() => useNewSessionActionOperationReconciliation({
                    draftId: recoveredDraftId, requestId: recoveredAttemptId, draftScope: scope,
                    localCreationInFlight: false, disableDraftPersistence, resetLaunchRequestId, router,
                }));
                try {
                    if (retireSource) {
                        await vi.waitFor(() => expect(observabilityBoundary.capture.mock.calls.some(([error]) =>
                            typeof error === 'object' && error !== null && 'phase' in error && error.phase === 'authoring_origin')).toBe(true));
                        expect(relationships).toHaveLength(1);
                        expect(originWrites).toHaveLength(originWritesBeforeRecovery);
                        expect(disableDraftPersistence).not.toHaveBeenCalled();
                        expect(readNewSessionDraftFromRepository({ scope, draftId: recoveredDraftId })).not.toBeNull();
                        return;
                    }
                    await vi.waitFor(() => expect(relationships).toHaveLength(2));
                    await vi.waitFor(() => expect(disableDraftPersistence).toHaveBeenCalledOnce());
                    expect(originWrites.length - originWritesBeforeRecovery).toBe(birth ? 0 : 1);
                    expect(sessionSpawnCalls()).toHaveLength(spawnCount);
                    expect(record.ownerMetadata).toMatchObject({ t: 'plain', v: { work: { authoringOriginV1: origin } } });
                } finally { await recovery.unmount(); }
            }
        } finally {
            await createHook.unmount();
        }
    });

    it('publishes the persisted origin during cold Session-shell Temporary computer recovery before retiring creator custody', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({ version: 1, activeTargetKind: 'server', activeTargetId: homeBScopeId, groups: [] });
        const { writeNewSessionDraftToRepository, readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { resetSessionDraftRepositoryForTests } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { createMaterializedRunnerProjectionFixture } = await import('@/dev/testkit/fixtures/runnerMaterializationFixtures');
        const { acceptRunnerCreatorActivationBinding, writePreparedRunnerCreatorLaunchCustody, readAcceptedRunnerCreatorActivationBinding } = await import('@/sync/domains/ephemeralRunner/runnerCreatorLaunchCustody');
        const { recoverMaterializedTemporaryComputerSessionForSession, settlePersistedMaterializedTemporaryComputerSession } = await import('@/components/sessions/new/navigation/settleMaterializedTemporaryComputerSession');
        const { createRunnerActivationClient } = await import('@/sync/api/ephemeralRunner/runnerActivationClient');
        const { ephemeralRunnerActivationPathV1 } = await import('@happier-dev/protocol/ephemeralRunner/routes');
        const { createServerFetchAtEndpoint } = await import('@/sync/http/client');
        const { createServerRequestForServerAccountScope } = await import('@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope');
        const { storage } = await import('@/sync/domains/state/storageStore');
        storage.getState().activateProfileScope({ serverId: homeAScopeId, accountId: 'account-a' });
        await storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        const { createSessionAccessFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const { RunnerPreparedAuthoringV1Schema } = await import('@happier-dev/protocol/ephemeralRunner/launchManifest');
        const { SessionCurrentProjectionRecordV1Schema} = await import('@happier-dev/protocol/sessions/listing/response');
        const { createSessionOwnerMetadataV1, createPlainSessionOwnerMetadataEnvelopeV1, projectSessionSharedMetadataV1,
            SessionMetadataTuplePatchV1Schema, SessionMetadataTuplePatchSuccessV1Schema } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1');
        const scope = { serverId: homeBScopeId, accountId: 'account-b' };
        const draftId = crypto.randomUUID();
        const activationId = '00000000-0000-4000-8000-000000000095';
        const origin = { kind: 'project', accountId: 'account-a', page: 'scripts',
            workspace: { serverId: homeAScopeId, workspaceId: 'original-scripts', machineId: 'original-machine', rootPath: '/original/scripts' } } as const;
        const executionTarget = { kind: 'temporary_computer', serverId: homeBScopeId,
            artifactTarget: 'linux-x64', workspace: { kind: 'choose_on_endpoint' } } as const;
        writeNewSessionDraftToRepository({ scope, draftId, draft: {
            input: '', selectedMachineId: null, selectedPath: null, targetServerId: homeBScopeId,
            selectedProfileId: null, selectedSecretId: null, agentType: 'codex', permissionMode: 'default',
            acpSessionModeId: null, updatedAt: 1, authoringOrigin: origin, executionTarget,
            temporaryComputerActivationRef: { v: 1, activationId, createdOnDeviceLabel: 'Creating device' },
        } });
        const preparedAuthoring = RunnerPreparedAuthoringV1Schema.parse({
            v: 1, actionsSettings: { v: 1, actions: {} }, mcpMaterial: null, agentPluginDistribution: null,
            authoring: { targetType: 'new_session', executionTarget,
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.codex', localId: 'codex' } },
                permissionMode: 'default', modelSelection: null, transcriptStorage: 'persisted', profileId: null,
                environmentVariables: null, capabilitySelection: { mcp: { v: 1, managedServersEnabled: true, forceIncludeServerIds: [], forceExcludeServerIds: [] } },
                connectedServices: null, checkoutCreationDraft: null, resumeSessionId: null, terminal: null,
                windowsRemoteSessionLaunchMode: null, windowsRemoteSessionConsole: null, windowsTerminalWindowName: null,
                acpSessionModeId: null, sessionConfigOptionOverrides: null, access: null, primaryTeamId: null,
                organizationPlacement: { folderId: null, tagIds: [] } },
            composer: { text: '', references: [], attachments: [] }, files: [],
            attachmentDestination: { uploadLocation: 'workspace', workspaceRelativeDir: '.happier/uploads',
                vcsIgnoreStrategy: 'git_info_exclude', vcsIgnoreWritesEnabled: true },
        });
        const projection = createMaterializedRunnerProjectionFixture({ scope, activationId, draftId,
            sessionId: 'cold-origin-created', machineId: 'machine-b', preparedAuthoring });
        await writePreparedRunnerCreatorLaunchCustody({ scope, activationId, preparedAuthoring,
            attachmentUpload: { attachmentMessageLocalId: 'cold-attachments', firstTurnLocalId: 'cold-first-turn', maxFileBytes: 1024, files: [] } });
        await acceptRunnerCreatorActivationBinding(scope, projection);
        resetSessionDraftRepositoryForTests();
        const metadata = { path: '/temporary/edited', host: 'home-b-machine', machineId: 'machine-b', flavor: 'codex',
            work: { memoryEnabled: false } };
        const admitted = createSessionOwnerMetadataV1({ metadata });
        if (!admitted.ok) throw new Error('Expected admitted materialized Session');
        let record = SessionCurrentProjectionRecordV1Schema.parse({
            id: projection.sessionId, createdAt: 1, updatedAt: 1, seq: 0, active: false, activeAt: 0,
            encryptionMode: 'plain', dataEncryptionKey: null, metadataLayoutVersion: 1, metadataVersion: 1,
            metadata: JSON.stringify(projectSessionSharedMetadataV1({ metadata })),
            ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1(admitted.ownerMetadata),
            agentStateVersion: 0, agentState: null, share: null,
            effectiveAccess: { v: 1, level: 'owner', sources: [{ kind: 'owner' }], capabilities: createSessionAccessFixture().capabilities },
            responsibleAccountId: null, responsibleAccount: null,
        });
        let refusePublication = true;
        let publicationAttempts = 0;
        sessionHttpBoundary = (url, init) => {
            if (new URL(url).pathname === ephemeralRunnerActivationPathV1(activationId)) return Response.json(projection);
            if (new URL(url).pathname !== `/v2/sessions/${record.id}`) return null;
            expect(new URL(url).origin).toBe(new URL(homeB.serverUrl).origin);
            if (init?.method === 'PATCH') {
                publicationAttempts += 1;
                if (refusePublication) return Response.json({ error: 'Forbidden' }, { status: 403 });
                const patch = SessionMetadataTuplePatchV1Schema.parse(JSON.parse(String(init.body)));
                if (patch.mode !== 'owner') throw new Error('Expected the owner tuple writer');
                record = SessionCurrentProjectionRecordV1Schema.parse({ ...record, metadata: patch.sharedMetadata.ciphertext,
                    ownerMetadata: patch.ownerMetadata, metadataVersion: record.metadataVersion + 1,
                    agentState: patch.agentState.ciphertext, agentStateVersion: (record.agentStateVersion ?? 0) + 1 });
                return Response.json(SessionMetadataTuplePatchSuccessV1Schema.parse({ success: true, metadataLayoutVersion: 1,
                    sharedMetadata: { version: record.metadataVersion }, agentState: { version: record.agentStateVersion } }));
            }
            return Response.json({ session: record });
        };
        const activationClient = createRunnerActivationClient(createServerRequestForServerAccountScope({ scope,
            activeRequest: createServerFetchAtEndpoint({ endpointUrl: homeB.serverUrl, serverId: homeBScopeId }),
        }));
        const recover = () => recoverMaterializedTemporaryComputerSessionForSession({ scope, sessionId: record.id,
            candidates: [{ draftId, activationId, launchUserAttemptId: null }], readActivation: activationClient.read,
        });
        // Session-shell recovery already owns presentation; the real cold
        // recovery admits its retained draft through HTTP and canonical custody.
        await expect(recover()).rejects.toMatchObject({ code: 'forbidden' });
        expect(publicationAttempts).toBeGreaterThan(0);
        expect(readNewSessionDraftFromRepository({ scope, draftId })?.authoringOrigin).toEqual(origin);
        await expect(readAcceptedRunnerCreatorActivationBinding(scope, activationId)).resolves.toMatchObject({ sessionId: record.id });
        refusePublication = false;
        await expect(recover()).resolves.toBe('settled');
        expect(record.ownerMetadata).toMatchObject({ t: 'plain', v: { work: {
            memoryEnabled: false, authoringOriginV1: origin,
        } } });
        await expect(readAcceptedRunnerCreatorActivationBinding(scope, activationId)).rejects.toBeDefined();
        expect(record.metadata).not.toContain('/original/scripts');
        expect(readNewSessionDraftFromRepository({ scope, draftId })?.temporaryComputerActivationRef ?? null).toBeNull();

        // A live Send supplies its own completion. Canonical recovery must
        // not add a second provenance writer after that caller's checkpoint.
        const hotDraftId = `${draftId}-hot`;
        const hotActivationId = '00000000-0000-4000-8000-000000000096';
        writeNewSessionDraftToRepository({ scope, draftId: hotDraftId, draft: {
            input: '', selectedMachineId: null, selectedPath: null, selectedProfileId: null,
            selectedSecretId: null, agentType: 'codex', permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
            authoringOrigin: origin, executionTarget, targetServerId: homeBScopeId } });
        const hotProjection = createMaterializedRunnerProjectionFixture({ scope, activationId: hotActivationId,
            draftId: hotDraftId, sessionId: 'hot-origin-created', machineId: 'machine-b', preparedAuthoring });
        await writePreparedRunnerCreatorLaunchCustody({ scope, activationId: hotActivationId, preparedAuthoring,
            attachmentUpload: { attachmentMessageLocalId: 'hot-attachments', firstTurnLocalId: 'hot-first-turn', maxFileBytes: 1024, files: [] } });
        await acceptRunnerCreatorActivationBinding(scope, hotProjection);
        record = SessionCurrentProjectionRecordV1Schema.parse({ ...record, id: hotProjection.sessionId,
            metadataVersion: 1, ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1(admitted.ownerMetadata) });
        await settlePersistedMaterializedTemporaryComputerSession({ scope, draftId: hotDraftId,
            activationId: hotActivationId, sessionId: record.id, launchUserAttemptId: null, projection: hotProjection,
            complete: async () => sync!.patchSessionMetadataWithRetry(record.id,
                (value) => ({ ...value, work: { memoryEnabled: true } }), { serverId: scope.serverId }),
        });
        expect(record.ownerMetadata).toMatchObject({ t: 'plain', v: { work: { memoryEnabled: true } } });
        if (record.ownerMetadata?.t !== 'plain') throw new Error('Expected plain owner metadata');
        expect(record.ownerMetadata.v.work?.authoringOriginV1).toBeUndefined();
    });

    it.each([true, false])('reads Project defaults once per qualified Project for the composer and working-folder hint (same: %s)', async (sameProject) => {
        // Project defaults are an Account read, so the Home needs its connection.
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA(`project-defaults-${sameProject}`, { applyConnectionManager: true }));
        const { createSessionFixture } = await import('@/dev/testkit');
        const { applyProjectAccountRowsFixture, createPlainProjectAccountRowListFixture } = await import('@/dev/testkit/fixtures/projectAccountRows');
        const { PROJECT_ACCOUNT_ROWS_ROUTE_V1, ProjectAccountRowReadRequestV1Schema } = await import('@happier-dev/protocol/projects/projectAccountRowsV1');
        const { storage } = await import('@/sync/domains/state/storageStore');
        const directory = '/workspace/project';
        const composerProject = { serverId: homeAScopeId, projectKey: 'composer-project' };
        const hintProjectKey = sameProject ? composerProject.projectKey : 'working-folder-project';
        const workspaceRefs = [{ id: 'working-folder', serverId: homeAScopeId, machineId: 'machine-b',
            rootPath: directory, projectKey: hintProjectKey, createdAtMs: 1 }];
        const projectReads: string[] = [];
        sessionHttpBoundary = async (url, init) => {
            const parsed = new URL(url);
            if (parsed.origin === new URL(homeA.serverUrl).origin) {
                if (parsed.pathname === PROJECT_ACCOUNT_ROWS_ROUTE_V1) {
                    return Response.json(createPlainProjectAccountRowListFixture({ workspaceRefs }));
                }
                if (parsed.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`) {
                    const { key } = ProjectAccountRowReadRequestV1Schema.parse(JSON.parse(String(init?.body)));
                    if (key.kind !== 'project-session-defaults') return Response.json({ status: 'absent' });
                    projectReads.push(key.projectKey);
                    const value = { preferredLocalCheckout: key.projectKey === composerProject.projectKey ? 'same_folder' : 'own_worktree' };
                    return Response.json({ status: 'present', row: { key, revision: 1, content: { t: 'plain', v: { key, value } } } });
                }
            }
            return coreHttp(parsed.pathname);
        };
        routeBoundary.params = { machineId: 'machine-b', directory, spawnServerId: homeAScopeId };
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeAScopeId,
            projectContext: { projectRef: composerProject } });
        try {
            const now = Date.now();
            const working = createSessionFixture({ id: 'working-folder-session', serverId: homeAScopeId,
                active: true, thinking: true, activeAt: now, updatedAt: now, thinkingAt: now,
                metadata: { path: directory, host: 'home-b-machine', machineId: 'machine-b' } as never });
            await act(async () => {
                applyProjectAccountRowsFixture(storage, { workspaceRefs });
                storage.setState({ sessions: { [working.id]: working }, isDataReady: true });
            });
            function MountedComposerBottom() {
                const model = React.useSyncExternalStore(hook.subscribe, hook.getCurrent);
                return <>{(model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer).composerBottomContent}</>;
            }
            const bottom = await renderScreen(<MountedComposerBottom />);
            try {
                await vi.waitFor(() => expect(hook.getCurrent().managedDefaults?.projectRead.data?.personalDefaultsRow).toMatchObject({
                    defaults: { preferredLocalCheckout: 'same_folder' },
                }));
                await flushHookEffects();
                if (!sameProject) await vi.waitFor(() => expect(projectReads).toContain(hintProjectKey));
                expect(projectReads.filter(projectKey => projectKey === composerProject.projectKey)).toHaveLength(1);
                expect(projectReads).toHaveLength(sameProject ? 1 : 2);
            } finally { await bottom.unmount(); }
        } finally { await hook.unmount(); }
    });

    it('files an in-session composer automation in the single Session birth', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({ version: 1, activeTargetKind: 'server', activeTargetId: homeBScopeId, groups: [] });
        const { NEW_SESSION_TRIGGERS_CHIP_KEY } = await import('../newSessionActionChipPlacements');
        const { SessionSpawnNewInputV2Schema } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2');
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeBScopeId });
        try {
            const readProps = () => {
                const model = hook.getCurrent();
                return model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
            };
            await act(async () => readProps().setSessionPrompt('Read the release notes.'));
            await vi.waitFor(() => expect(readProps().agentInputExtraActionChips?.some(
                chip => chip.key === NEW_SESSION_TRIGGERS_CHIP_KEY)).toBe(true));
            const renderAutomation = readProps().agentInputExtraActionChips?.find(
                chip => chip.key === NEW_SESSION_TRIGGERS_CHIP_KEY)?.renderCollapsedPopover;
            if (!renderAutomation) throw new Error('Expected the mounted composer Automations chip');
            const automation = await renderScreen(<>{renderAutomation({ anchorRef: React.createRef(), onRequestClose: () => {} })}</>);
            try {
                await automation.pressByTestIdAsync('new-session-automation-in');
                await vi.waitFor(() => expect(automation.findHostByTestId('new-session-automation-in:here')).not.toBeNull());
                await automation.pressByTestIdAsync('new-session-automation-in:here');
                await vi.waitFor(() => expect(automation.findHostByTestId('new-session-automation-then')).not.toBeNull());
                await act(async () => automation.changeTextByTestId('new-session-automation-then', 'Summarize what changed.'));
                await automation.pressByTestIdAsync('new-session-automation-add');
            } finally {
                await automation.unmount();
            }

            expect(readProps().automationSubmit).toBeUndefined();
            expect(sessionSpawnCalls()).toHaveLength(0);
            socketBoundary.result = {
                type: 'success', disposition: 'created', sessionId: 'created-with-automation',
                executionTarget: { serverId: homeBScopeId, machineId: 'machine-b' },
                organizationPlacement: { folderId: null, tagIds: [] },
                initialInput: { status: 'accepted', localId: 'original-composer-input' },
            };
            await act(async () => { await readProductionCreateAction(hook.getCurrent())(); });

            expect(sessionSpawnCalls()).toHaveLength(1);
            expect(SessionSpawnNewInputV2Schema.parse(sessionSpawnCalls()[0]?.input)).toMatchObject({
                initialInput: { text: 'Read the release notes.' },
                initialTriggers: [{
                    trigger: { kind: 'sessionLifecycle', events: ['parentTurnCompleted', 'parentTurnFailed', 'parentTurnCancelled'] },
                    target: { kind: 'inline', definition: { blocks: [{ document: { text: 'Summarize what changed.' } }] } },
                }],
            });
            expect(socketBoundary.fetches.mock.calls.filter(([url, method]) => method === 'POST'
                && /\/(?:automations|runs)(?:\/|$)/u.test(new URL(url).pathname))).toEqual([]);
        } finally {
            await hook.unmount();
        }
    });

    it('opens a pre-sentence schedule from the mounted composer in the Workflow editor', async () => {
        const { writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { readNewSessionAutomationHandoffSeed } = await import('@/sync/domains/workflows/newSessionAutomationHandoffSeed');
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = (url) => coreHttp(new URL(url).pathname);
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('legacy-automation', { applyConnectionManager: true }));
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const clientId = crypto.randomUUID();
        const trigger = { clientId, definition: { kind: 'schedule', enabled: true,
            schedule: { kind: 'cron', scheduleExpr: '0 9 * * 1-5', everyMs: null, timezone: 'Europe/Zurich' } } } as const;
        routeBoundary.params = {
            machineId: 'machine-b', directory: '/workspace/project', spawnServerId: scope.serverId,
            draftServerId: scope.serverId, draftAccountId: scope.accountId,
            backendTargetKey: 'agent:happier.agent.codex/codex',
        };
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: 'Keep my old schedule', selectedMachineId: 'machine-b', selectedPath: '/workspace/project',
            selectedProfileId: null, selectedSecretId: null, agentType: 'codex', permissionMode: 'default',
            targetServerId: scope.serverId, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
            executionTarget: { kind: 'machine', target: { serverId: scope.serverId, machineId: 'machine-b' } },
            acpSessionModeId: null, updatedAt: 1, entryIntent: 'session',
            automationDraft: { enabled: true, name: 'Old schedule', description: '', triggers: [trigger] },
        } });
        routeBoundary.push.mockClear();
        const hook = await renderProductionCreateCaller({ activeServerId: scope.serverId, targetServerId: scope.serverId, draftId });
        try {
            const model = hook.getCurrent();
            const props = model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
            expect(props.automationSubmit).toBeUndefined();
            await vi.waitFor(() => expect(routeBoundary.push).toHaveBeenCalledWith(expect.objectContaining({
                pathname: '/workflows/new',
                params: expect.objectContaining({ newSessionDraftSeedId: expect.any(String), serverId: scope.serverId }),
            })));
            const route = routeBoundary.push.mock.lastCall?.[0] as { params: { newSessionDraftSeedId: string } };
            expect(readNewSessionAutomationHandoffSeed(route.params.newSessionDraftSeedId, scope)).toMatchObject({
                kind: 'ready', name: 'Old schedule', triggers: [trigger],
                project: { machineId: 'machine-b', directory: '/workspace/project' },
            });
            expect(routeBoundary.push).toHaveBeenCalledOnce();
            expect(sessionSpawnCalls()).toHaveLength(0);
        } finally { await hook.unmount(); }
    });

    it.each([false, true])('creates an automation without a folder when the chosen Preset starts without one (on a machine only the person can start: %s)', async startedByPerson => {
        const { createWorkflowAutomationHttpBoundary } = await import('@/dev/testkit/harness/workflowAutomationHttpBoundary');
        const { writeNewSessionDraftToRepository, readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'account-a', encryptionMode: 'plain' });
        const automations = createWorkflowAutomationHttpBoundary();
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = async (url, init) => {
            const parsed = new URL(url);
            if (parsed.origin === 'https://home-a-preset-folder.example.test') {
                if (parsed.pathname.startsWith('/v1/artifacts')) return artifacts.handle(`${parsed.pathname}${parsed.search}`, init);
                const response = await automations.handle(parsed, init);
                if (response) return response;
            }
            return coreHttp(parsed.pathname);
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('preset-folder', { applyConnectionManager: true }));
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const clientId = crypto.randomUUID();
        routeBoundary.params = { machineId: 'machine-b', spawnServerId: scope.serverId,
            draftServerId: scope.serverId, draftAccountId: scope.accountId };
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: 'Read the release notes.', selectedMachineId: 'machine-b', selectedPath: null,
            // The built-in Work Preset starts without a folder; the composer still remembers the machine's own.
            selectedProfileId: 'builtin:work', selectedSecretId: null, agentType: 'codex', permissionMode: 'default',
            targetServerId: scope.serverId, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
            executionTarget: { kind: 'machine', target: { serverId: scope.serverId, machineId: 'machine-b' } },
            acpSessionModeId: null, updatedAt: 1, entryIntent: 'session',
            automationDraft: { enabled: true, name: '', description: '', creationMode: 'composer', pendingAutomationId: clientId,
                triggers: [{ clientId, definition: { kind: 'schedule', enabled: true,
                    schedule: { kind: 'cron', scheduleExpr: '0 9 * * 1-5', everyMs: null, timezone: 'Europe/Zurich' } } }] },
        } });
        const hook = await renderProductionCreateCaller({ activeServerId: scope.serverId, targetServerId: scope.serverId, draftId,
            ...(startedByPerson ? { managedInputRuntime: { nativeReady: true, wakeState: null,
                newSessionWake: { kind: 'unavailable', reason: 'no_controller' } } } : {}) });
        const readProps = () => {
            const model = hook.getCurrent();
            return model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
        };
        try {
            await vi.waitFor(() => expect(readProps().folderChipState).toEqual({ kind: 'none' }));
            expect(hook.getCurrent()).toMatchObject({ simpleProps: { selectedPath: '' } });
            await vi.waitFor(() => expect(readProps().automationSubmit?.disabled).toBe(false));
            // Said before Create, which stays the person's decision.
            expect(readProps().automationStatus?.status).toEqual(startedByPerson ? { kind: 'startsFromYourDevices' } : undefined);
            await act(async () => { await readProps().automationSubmit?.submit(); });
            await vi.waitFor(() => expect(readProps().automationStatus?.status).toMatchObject({ kind: 'created' }));
            // The Run still names its computer; the definition says it starts there without a folder.
            expect(automations.creates).toMatchObject([{ assignments: [{ machineId: 'machine-b' }],
                executionRecipe: { workflow: { v: { workspace: { directory: '~' } } } } }]);
            const [definition] = artifacts.list();
            expect(JSON.parse(artifacts.readPlainBody(definition!.id)!)).toMatchObject({
                definition: { defaults: { conversation: { kind: 'fresh', directory: { kind: 'managed' } } } } });
            // The Preset's "no folder" isn't saved as the person's own choice.
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.directoryKind).toBeUndefined();
        } finally { await hook.unmount(); }
    });

    describe('the worktree of a new Session', () => {
        const directory = '/workspace/project';
        const otherWorktree = '/workspace/project/.dev/worktree/other';
        async function openWorktreeComposer(options: Readonly<{ git: boolean | 'unknown' | 'no commit'; presetCheckout?: 'create_worktree' | 'reuse_workspace';
            accountDefault?: boolean; checkoutCreationDraft?: null; listUnread?: true }>) {
            const { writeNewSessionDraftToRepository, readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
            const { LaunchProfileV2Schema, SESSION_PRESET_BODY_VERSION } = await import('@happier-dev/protocol/profiles/v2/schema');
            const { SessionSpawnNewInputV2Schema } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2');
            const { scmRepositoryService } = await import('@/scm/scmRepositoryService');
            const { storage } = await import('@/sync/domains/state/storageStore');
            const coreHttp = await createDraftSurfaceCoreHttpBoundary();
            const { PROFILE_ROWS_ROUTE_V1, PROFILE_RECORD_READ_ROUTE_V1, ProfileRowsListResponseV1Schema } = await import('@happier-dev/protocol/profiles/profileRecordV1');
            const { createProfileCatalogHttpResponse } = await import('./newSessionScreenModelTestHelpers');
            const { refreshProfileCatalog } = await import('@/sync/engine/settings/profileCatalogEngine');
            const preset = options.presetCheckout && LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: options.listUnread ? 'unread-preset' : 'own-preset', name: 'Own Preset',
                createdAt: 1, updatedAt: 1, checkout: options.presetCheckout });
            const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'account-a', encryptionMode: 'plain' });
            sessionHttpBoundary = async (url, init) => {
                const parsed = new URL(url);
                if (!preset || parsed.origin !== 'https://home-a-worktree-choice.example.test') return coreHttp(parsed.pathname);
                if (parsed.pathname.startsWith('/v1/artifacts')) return artifacts.handle(`${parsed.pathname}${parsed.search}`, init);
                const rows = (path: string) => createProfileCatalogHttpResponse(path, { profiles: [preset], profileEnabledById: {} });
                if (options.listUnread && parsed.pathname === PROFILE_ROWS_ROUTE_V1) return Response.json({ error: 'unavailable' }, { status: 503 });
                if (parsed.pathname !== PROFILE_RECORD_READ_ROUTE_V1) return rows(parsed.pathname) ?? coreHttp(parsed.pathname);
                const listed = ProfileRowsListResponseV1Schema.parse(await rows(PROFILE_ROWS_ROUTE_V1)!.json());
                return Response.json({ row: { status: 'present', revision: 1, content: listed.rows[0]!.content }, transferControl: listed.transferControl });
            };
            ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('worktree-choice', { applyConnectionManager: true }));
            // The Machine's own answer about the folder.
            const snapshot = options.git === 'unknown' ? null : { projectKey: 'p', fetchedAt: 1,
                repo: { isRepo: Boolean(options.git), rootPath: options.git ? directory : null, backendId: options.git ? 'git' : null, mode: options.git ? '.git' : null, worktrees: options.git ? [{ path: directory, branch: 'main', isCurrent: true, isMain: true }, { path: otherWorktree, branch: 'other', isCurrent: false }] : [] },
                branch: { head: options.git ? 'main' : null, ...(options.git === true ? { headOid: 'a'.repeat(40) } : {}), upstream: null, ahead: 0, behind: 0, detached: false } } as never;
            const read = vi.spyOn(scmRepositoryService, 'fetchSnapshotForMachinePath').mockResolvedValue(snapshot);
            onTestFinished(() => read.mockRestore());
            const scope = { serverId: homeAScopeId, accountId: 'account-a' };
            const draftId = crypto.randomUUID();
            routeBoundary.params = { machineId: 'machine-b', directory, spawnServerId: scope.serverId, draftServerId: scope.serverId, draftAccountId: scope.accountId };
            writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
                input: 'Work on it.', selectedMachineId: 'machine-b', selectedPath: directory, targetServerId: scope.serverId,
                selectedProfileId: preset ? preset.id : null, selectedSecretId: null, agentType: 'codex', permissionMode: 'default',
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
                ...(options.checkoutCreationDraft === null ? { checkoutCreationDraft: null } : {}),
                acpSessionModeId: null, updatedAt: 1, entryIntent: 'session',
            } });
            const open = () => renderProductionCreateCaller({ activeServerId: scope.serverId, targetServerId: scope.serverId, draftId });
            const settings = { ...storage.getState().settings,
                newSessionDefaultCheckoutModeV1: options.accountDefault ? 'git_worktree' : 'current_path' };
            storage.getState().applySettings(settings as never, 1);
            const hook = await open();
            await act(async () => storage.getState().applySettings(settings as never, 2));
            await flushHookEffects();
            if (options.git !== 'unknown') await vi.waitFor(() => expect(read).toHaveBeenCalled());
            if (preset && !options.listUnread) await act(async () => refreshProfileCatalog(scope));
            await flushHookEffects();
            const start = async (from: typeof hook) => {
                socketBoundary.result = { type: 'success', disposition: 'created', sessionId: 'created-in-worktree',
                    executionTarget: { serverId: scope.serverId, machineId: 'machine-b' }, organizationPlacement: { folderId: null, tagIds: [] },
                    initialInput: { status: 'accepted', localId: 'original-composer-input' } };
                await act(async () => { await readProductionCreateAction(from.getCurrent())(); });
                await vi.waitFor(() => expect(sessionSpawnCalls()).toHaveLength(1));
                return SessionSpawnNewInputV2Schema.parse(sessionSpawnCalls()[0]?.input).checkoutCreationDraft ?? null;
            };
            return { hook, open, start, readDraft: () => readNewSessionDraftFromRepository({ scope, draftId }) };
        }

        it.each([
            ['a Preset that says New worktree', { git: true, presetCheckout: 'create_worktree' }, 'new'],
            ['a Preset sent before the App has read it', { git: true, presetCheckout: 'create_worktree', listUnread: true }, 'automatic'],
            ['the Account default', { git: true, accountDefault: true }, 'new'],
            ['a Preset that keeps the folder, over the Account default', { git: true, accountDefault: true, presetCheckout: 'reuse_workspace' }, 'folder'],
            ['the same folder chosen for this start, over the Account default', { git: true, accountDefault: true, checkoutCreationDraft: null }, 'folder'],
            ['nothing saved', { git: true }, 'folder'],
            ['a folder without Git', { git: false, accountDefault: true, presetCheckout: 'create_worktree' }, 'folder'],
            ['a Git folder without a commit, which a worktree could not start from', { git: 'no commit', accountDefault: true, presetCheckout: 'create_worktree' }, 'folder'],
            ['a folder nobody could read yet', { git: 'unknown', accountDefault: true }, 'automatic'],
        ] as const)('follows %s', async (_label, options, expected) => {
            const composer = await openWorktreeComposer(options);
            try {
                const draft = await composer.start(composer.hook);
                if (expected === 'folder') expect(draft).toBeNull();
                else expect(draft).toMatchObject({ kind: 'git_worktree', baseRef: null, branchMode: 'new' });
                expect(draft?.automatic).toBe(expected === 'automatic' ? true : undefined);
            } finally { await composer.hook.unmount(); }
        });

        it.each([
            ['an existing worktree', ['other'], otherWorktree],
            ['the folder itself again', ['other', 'main'], directory],
        ] as const)('starts in %s picked over a Preset that says New worktree', async (_label, picks, expected) => {
            const { findCheckoutChip, findCheckoutChipOptionFromChip } = await import('./__tests__/checkoutChipSelectors');
            const composer = await openWorktreeComposer({ git: true, presetCheckout: 'create_worktree' });
            try {
                await vi.waitFor(() => expect(composer.hook.getCurrent()).toMatchObject({ simpleProps: { checkoutCreationDraft: { kind: 'git_worktree' } } }));
                for (const pick of picks) {
                    const chip = findCheckoutChip(composer.hook.getCurrent());
                    const option = pick === 'main' ? findCheckoutChipOptionFromChip(chip, 'worktree:quick-actions', 'current_path')
                        : findCheckoutChipOptionFromChip(chip, 'worktree:existing', `checkout:${otherWorktree}`);
                    await act(async () => { await option!.onSelect!(); });
                    await flushHookEffects();
                }
                await vi.waitFor(() => expect(composer.readDraft()?.selectedPath).toBe(expected));
                expect(await composer.start(composer.hook)).toBeNull();
            } finally { await composer.hook.unmount(); }
        });

        it('keeps the choice made for one start when its draft is opened again, and never saves the default as one', async () => {
            const composer = await openWorktreeComposer({ git: true, accountDefault: true });
            let reopened: typeof composer.hook | undefined;
            try {
                await vi.waitFor(() => expect(composer.hook.getCurrent()).toMatchObject({ simpleProps: { checkoutCreationDraft: { kind: 'git_worktree' } } }));
                expect(composer.readDraft()?.checkoutCreationDraft).toBeUndefined();
                await act(async () => { const model = composer.hook.getCurrent(); if (model.variant === 'simple') model.simpleProps.setCheckoutCreationDraft(null); });
                await flushHookEffects();
                await composer.hook.unmount();
                expect(composer.readDraft()?.checkoutCreationDraft).toBeNull();
                reopened = await composer.open();
                await flushHookEffects();
                expect(await composer.start(reopened)).toBeNull();
            } finally { await reopened?.unmount(); }
        });
    });

    it.each(['allowed', 'not allowed'] as const)('schedules on a cloud preset for an account without a machine (cloud runs %s)', async cloudRuns => {
        const { createWorkflowAutomationHttpBoundary } = await import('@/dev/testkit/harness/workflowAutomationHttpBoundary');
        const { writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { createPlainManagedMachinePresetFixture } = await import('@/dev/testkit/fixtures/machineProvisionerFixtures');
        const { managedMachinePresetOrigin } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'account-a', encryptionMode: 'plain' });
        const automations = createWorkflowAutomationHttpBoundary();
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        const launch = { provider: { pluginId: 'happier.machine.e2b', localId: 'e2b' }, schemaVersion: 1, name: 'Box', choices: {} };
        const preset = createPlainManagedMachinePresetFixture({ id: 'box', homeId: 'srv_home_a_cloud_schedule', revision: 2, name: 'Box', launch,
            owner: { kind: 'account', accountId: 'account-a' },
            ...(cloudRuns === 'allowed' ? { hostedProviderSecretRef: { resourceId: 'key', resourceRevision: 1 } } : {}) });
        sessionHttpBoundary = async (url, init) => {
            const parsed = new URL(url);
            if (parsed.origin === 'https://home-a-cloud-schedule.example.test') {
                if (parsed.pathname === '/v1/machines/presets/get') return Response.json({ kind: 'found', preset });
                if (parsed.pathname.startsWith('/v1/artifacts')) return artifacts.handle(`${parsed.pathname}${parsed.search}`, init);
                const response = await automations.handle(parsed, init);
                if (response) return response;
            }
            return coreHttp(parsed.pathname);
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('cloud-schedule', { applyConnectionManager: true }));
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const clientId = crypto.randomUUID();
        routeBoundary.params = { spawnServerId: scope.serverId, draftServerId: scope.serverId, draftAccountId: scope.accountId };
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: 'Read the release notes.', selectedMachineId: null, selectedPath: '',
            selectedProfileId: null, selectedSecretId: null, agentType: 'codex', permissionMode: 'default',
            targetServerId: scope.serverId, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
            // Chosen through a machine pool: the schedule keeps the preset the pool led to.
            managedMachineSelection: { deferredAuthorPreset: true, archiveEffect: 'keep',
                selection: { kind: 'preset', homeId: preset.homeId, id: preset.id, revision: 2, poolId: 'cloud-pool' },
                presetContentOverride: { content: { t: 'plain', v: { v: 1, name: 'Box', launch } } },
                presetOrigin: { ...managedMachinePresetOrigin(preset.opened), name: 'Box' } },
            acpSessionModeId: null, updatedAt: 1, entryIntent: 'session',
            automationDraft: { enabled: true, name: '', description: '', creationMode: 'composer', pendingAutomationId: clientId,
                triggers: [{ clientId, definition: { kind: 'schedule', enabled: true,
                    schedule: { kind: 'cron', scheduleExpr: '0 9 * * 1-5', everyMs: null, timezone: 'Europe/Zurich' } } }] },
        } });
        const hook = await renderProductionCreateCaller({ activeServerId: scope.serverId, draftId });
        const readProps = () => {
            const model = hook.getCurrent();
            return model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
        };
        try {
            await vi.waitFor(() => expect(hook.getCurrent().managedMachineDraft?.selection?.selection).toMatchObject({ id: 'box' }));
            if (cloudRuns === 'not allowed') {
                // Only a computer of the person could make this one, so the line leads to the preset that decides it.
                await vi.waitFor(() => expect(readProps().automationStatus?.status).toEqual({ kind: 'needs', missing: 'cloud_runs_required' }));
                expect(readProps().automationSubmit?.disabled).toBe(true);
                await act(async () => readProps().automationStatus?.onOpenPreset?.());
                expect(JSON.stringify(routeBoundary.push.mock.lastCall?.[0])).toContain('box');
                return;
            }
            await vi.waitFor(() => expect({ disabled: readProps().automationSubmit?.disabled, status: readProps().automationStatus?.status })
                .toEqual({ disabled: false, status: undefined }));
            await act(async () => { await readProps().automationSubmit?.submit(); });
            await vi.waitFor(() => expect(readProps().automationStatus?.status, JSON.stringify(readProps().automationStatus?.status)).toMatchObject({ kind: 'created' }));
            expect(automations.creates).toMatchObject([{ enabled: true, triggers: [{ trigger: { kind: 'schedule', enabled: true } }],
                executionRecipe: { workflow: { v: { workspace: { directory: '~',
                    sessionPlacement: { kind: 'preset', homeId: preset.homeId, presetId: 'box' } } } } } }]);
            // No computer of the person is named anywhere in the saved schedule.
            expect(automations.creates[0]?.assignments ?? []).toEqual([]);
            expect(JSON.stringify(automations.creates)).not.toContain('machineId');
            const [definition] = artifacts.list();
            expect(JSON.parse(artifacts.readPlainBody(definition!.id)!)).toMatchObject({ definition: { defaults: {
                agentTarget: { identity: { localId: 'codex' } }, conversation: { kind: 'fresh' } } } });
            expect(sessionSpawnCalls()).toHaveLength(0);
        } finally { await hook.unmount(); }
    });

    it.each([false, true])('exposes and retains the separate follow-up after Create automation (remove: %s)', async (removeFollowUp) => {
        const { NEW_SESSION_TRIGGERS_CHIP_KEY } = await import('../newSessionActionChipPlacements');
        const { SessionSpawnNewInputV2Schema } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2');
        const { createWorkflowAutomationHttpBoundary } = await import('@/dev/testkit/harness/workflowAutomationHttpBoundary');
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'account-a', encryptionMode: 'plain' });
        const automations = createWorkflowAutomationHttpBoundary();
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        sessionHttpBoundary = async (url, init) => {
            const parsed = new URL(url);
            if (parsed.origin === 'https://home-a-f18-mixed.example.test') {
                if (parsed.pathname.startsWith('/v1/artifacts')) return artifacts.handle(`${parsed.pathname}${parsed.search}`, init);
                const response = await automations.handle(parsed, init);
                if (response) return response;
            }
            return coreHttp(parsed.pathname);
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('f18-mixed', { applyConnectionManager: true }));
        const { writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        routeBoundary.params = {
            machineId: 'machine-b', directory: '/workspace/project', spawnServerId: scope.serverId,
            draftServerId: scope.serverId, draftAccountId: scope.accountId,
            backendTargetKey: 'agent:happier.agent.codex/codex',
        };
        writeNewSessionDraft({ scope, draftId, materializationIntent: 'userEdit', patch: {
            text: 'Read the release notes.', selectedPath: '/workspace/project',
            authoring: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
                profileId: null, executionTarget: { kind: 'machine', target: { serverId: scope.serverId, machineId: 'machine-b' } } },
        } });
        const hook = await renderProductionCreateCaller({ activeServerId: scope.serverId, targetServerId: scope.serverId, draftId });
        const readProps = () => {
            const model = hook.getCurrent();
            return model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
        };
        const openAutomation = async () => {
            const open = readProps().agentInputExtraActionChips?.find(
                chip => chip.key === NEW_SESSION_TRIGGERS_CHIP_KEY)?.renderCollapsedPopover;
            if (!open) throw new Error('Expected the mounted composer Automations chip');
            return renderScreen(<>{open({ anchorRef: React.createRef(), onRequestClose: () => {} })}</>);
        };
        try {
            const prompt = 'Read the release notes.';
            await act(async () => readProps().setSessionPrompt(prompt));
            expect(readProps().composerDocument?.readCurrentDocumentSnapshot()?.text).toBe(prompt);
            const followUp = await openAutomation();
            try {
                await followUp.pressByTestIdAsync('new-session-automation-in');
                await vi.waitFor(() => expect(followUp.findHostByTestId('new-session-automation-in:here')).not.toBeNull());
                await followUp.pressByTestIdAsync('new-session-automation-in:here');
                await vi.waitFor(() => expect(followUp.findHostByTestId('new-session-automation-then')).not.toBeNull());
                await act(async () => followUp.changeTextByTestId('new-session-automation-then', 'Summarize what changed.'));
                await followUp.pressByTestIdAsync('new-session-automation-add');
            } finally { await followUp.unmount(); }
            const composeSchedule = async (action: 'editor' | 'add') => {
                const schedule = await openAutomation();
                try {
                    await schedule.pressByTestIdAsync('new-session-triggers-add');
                    expect(schedule.findHostByTestId('new-session-automation-add')).not.toBeNull();
                    await schedule.pressByTestIdAsync('new-session-automation-in');
                    await vi.waitFor(() => expect(schedule.findHostByTestId('new-session-automation-in:new')).not.toBeNull());
                    await schedule.pressByTestIdAsync('new-session-automation-in:new');
                    expect(schedule.findHostByTestId('new-session-automation-then')).toBeNull();
                    expect(schedule.findHostByTestId('new-session-automation-add')?.props.disabled).not.toBe(true);
                    if (!removeFollowUp) {
                        await schedule.pressByTestIdAsync('new-session-automation-when');
                        await vi.waitFor(() => expect(schedule.findHostByTestId('new-session-automation-when:weekly')).not.toBeNull());
                        await schedule.pressByTestIdAsync('new-session-automation-when:weekly');
                        await vi.waitFor(() => expect(schedule.findHostByTestId('new-session-automation-weekday')).not.toBeNull());
                        await schedule.pressByTestIdAsync('new-session-automation-weekday');
                        await vi.waitFor(() => expect(schedule.findHostByTestId('new-session-automation-weekday:4')).not.toBeNull());
                        await schedule.pressByTestIdAsync('new-session-automation-weekday:4');
                        await act(async () => schedule.changeTextByTestId('new-session-automation-time', '14:17'));
                    }
                    await schedule.pressByTestIdAsync(`new-session-automation-${action}`);
                } finally { await schedule.unmount(); }
            };
            const expectedSchedule = { kind: 'schedule', enabled: true, schedule: removeFollowUp
                ? { kind: 'cron' } : { kind: 'cron', scheduleExpr: '17 14 * * 4' } };
            if (!removeFollowUp) {
                const { readNewSessionAutomationHandoffSeed } = await import('@/sync/domains/workflows/newSessionAutomationHandoffSeed');
                await composeSchedule('editor');
                const route = routeBoundary.push.mock.lastCall?.[0] as { pathname: string; params: { newSessionDraftSeedId: string } };
                expect(route).toMatchObject({ pathname: '/workflows/new', params: { newSessionDraftSeedId: expect.any(String) } });
                const seed = readNewSessionAutomationHandoffSeed(route.params.newSessionDraftSeedId,
                    { serverId: homeAScopeId, accountId: 'account-a' });
                expect(seed?.triggers).toMatchObject([{ definition: expectedSchedule }]);
                expect(automations.creates).toHaveLength(0);
            }
            await composeSchedule('add');

            expect({ disabled: readProps().automationSubmit?.disabled,
                status: readProps().automationStatus?.status }).toEqual({ disabled: false, status: undefined });
            const mixed = await openAutomation();
            try {
                expect(mixed.findHostByTestId('new-session-trigger-draft:0')).not.toBeNull();
                expect(mixed.getTextContent()).toContain('Summarize what changed.');
            } finally { await mixed.unmount(); }

            await act(async () => { await readProps().automationSubmit?.submit(); });
            await vi.waitFor(() => expect(readProps().automationStatus?.status).toMatchObject({ kind: 'created' }));
            expect([...automations.rows.values()]).toMatchObject([{ workflowDefinitionId: expect.any(String),
                enabled: true, lastRunAt: null, triggers: [expectedSchedule] }]);
            expect(socketBoundary.fetches.mock.calls.filter(([url, method]) => method === 'POST'
                && /\/runs(?:\/|$)/u.test(new URL(url).pathname))).toEqual([]);
            expect(automations.creates).toHaveLength(1);
            expect(sessionSpawnCalls()).toHaveLength(0);
            expect(readProps().automationSubmit).toBeUndefined();
            const retained = await openAutomation();
            try {
                expect(retained.getTextContent()).toContain('Summarize what changed.');
                if (removeFollowUp) {
                    await retained.pressByTestIdAsync('new-session-trigger-draft:0-more');
                    await vi.waitFor(() => expect(retained.findHostByTestId('new-session-trigger-draft:0-remove')).not.toBeNull());
                    await retained.pressByTestIdAsync('new-session-trigger-draft:0-remove');
                }
            } finally { await retained.unmount(); }

            await act(async () => readProps().setSessionPrompt('Start a separate session.'));
            socketBoundary.result = {
                type: 'success', disposition: 'created', sessionId: 'created-after-automation',
                executionTarget: { serverId: homeAScopeId, machineId: 'machine-b' },
                organizationPlacement: { folderId: null, tagIds: [] },
                initialInput: { status: 'accepted', localId: 'separate-session-input' },
            };
            await act(async () => { void readProductionCreateAction(hook.getCurrent())(); });
            await vi.waitFor(() => expect(sessionSpawnCalls()).toHaveLength(1));
            const birth = SessionSpawnNewInputV2Schema.parse(sessionSpawnCalls()[0]?.input);
            expect(birth.initialInput?.text).toBe('Start a separate session.');
            expect(birth.initialTriggers ?? []).toMatchObject(removeFollowUp ? [] : [{
                trigger: { kind: 'sessionLifecycle', events: ['parentTurnCompleted', 'parentTurnFailed', 'parentTurnCancelled'] },
                target: { kind: 'inline', definition: { blocks: [{ document: { text: 'Summarize what changed.' } }] } },
            }]);
            expect(birth.initialTriggers ?? []).toHaveLength(removeFollowUp ? 0 : 1);
            expect(automations.creates).toHaveLength(1);
        } finally { await hook.unmount(); }
    });

    it('preserves the creator after an accepted spawn when attachment follow-up fails', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({ version: 1, activeTargetKind: 'server', activeTargetId: homeBScopeId, groups: [] });
        const createHook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeBScopeId });
        try {
            socketBoundary.result = {
                type: 'success', disposition: 'created', sessionId: 'created-with-follow-up',
                executionTarget: { serverId: homeBScopeId, machineId: 'machine-b' },
                organizationPlacement: { folderId: null, tagIds: [] },
                initialInput: { status: 'notRequested' },
            };
            const afterCreated = vi.fn(async () => { throw new Error('Attachment follow-up failed'); });
            socketBoundary.emits.mockClear();
            modalBoundary.alert.mockClear();
            await act(async () => {
                await readProductionCreateAction(createHook.getCurrent())({ initialMessage: 'skip', afterCreated });
            });
            expect(sessionSpawnCalls()).toHaveLength(1);
            expect(afterCreated).toHaveBeenCalledOnce();
            expect(routeBoundary.replace).not.toHaveBeenCalled();
            const model = createHook.getCurrent();
            const props = model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
            expect(props.pendingLaunchAttempt?.createdSessionId).toBe('created-with-follow-up');
            // The launch dialogs (bb1d0686417) forward the optional buttons argument, undefined here.
            expect(modalBoundary.alert).toHaveBeenCalledWith('common.error', 'Attachment follow-up failed', undefined);
        } finally {
            await createHook.unmount();
        }
    });

    it.each([false, true])('presents a typed pool refusal from Machine RPC through the production composer recovery owner (launcher retired=%s)', async (retired) => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({ version: 1, activeTargetKind: 'group', activeTargetId: 'pool-homes',
            groups: [{ id: 'pool-homes', name: 'Pool Homes', serverIds: [homeAScopeId, homeBScopeId] }] });
        const { updateEffectiveHomeViewState } = await import('@/sync/domains/server/selection/homeViewSelectionState');
        await updateEffectiveHomeViewState(() => profiles.loadHomeViewState()!, { scope: 'tab' });
        const { ConnectedAccountCatalogRowReadResponseV1Schema } = await import('@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1');
        const targetHome = profiles.getServerProfileById(homeBScopeId)!;
        sessionHttpBoundary = (url) => new URL(url).origin === new URL(targetHome.serverUrl).origin
            && new URL(url).pathname === '/v1/account/entity-rows/connected-accounts/purposes'
            ? Response.json(ConnectedAccountCatalogRowReadResponseV1Schema.parse({ status: 'present', revision: 1,
                content: { t: 'plain', v: { key: 'purposes', value: { v: 1, bindings: [{
                    purpose: { consumer: { pluginId: 'happier.agent.codex', localId: 'codex' }, purpose: 'primary' },
                    target: { kind: 'group', service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, groupId: 'pool' },
                }] } } },
            })) : null;
        let recoveryDraftId = crypto.randomUUID();
        let createHook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeBScopeId, draftId: recoveryDraftId });
        try {
            const model = createHook.getCurrent();
            const props = model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
            await act(async () => { props.promptStore.setPrompt('Continue with another connected account'); });
            // A draft that inherits its Agent keeps no Agent target for the Connected account choice to hang from
            // when the retained draft is read back, so this recovery journey selects its Agent explicitly.
            const agentControls = () => { const current = createHook.getCurrent(); return current.variant === 'simple' ? current.simpleProps : current.wizardProps.agent; };
            const codexOption = agentControls().agentPickerOptions?.find(option => option.id.includes('codex'));
            if (!codexOption || !agentControls().onAgentPickerSelect) throw new Error('Expected the available Codex picker option');
            await act(async () => { agentControls().onAgentPickerSelect?.(codexOption.id); });
            const { getConnectedAccountCatalogValue } = await import('@/sync/store/settings/connectedAccountCatalogSnapshot');
            await vi.waitFor(() => expect(getConnectedAccountCatalogValue({ serverId: homeBScopeId, accountId: 'account-b' }, 'purposes'))
                .toMatchObject({ status: 'ready', stale: false, value: { bindings: [expect.objectContaining({ target: { kind: 'group',
                    service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, groupId: 'pool' } })] } }));
            await flushHookEffects();
            const { SessionSpawnNewResultV1Schema } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1');
            socketBoundary.result = SessionSpawnNewResultV1Schema.parse({
                type: 'error', code: 'spawn_failed', retryable: false,
                launchError: { kind: 'launch_error', code: 'no_eligible_member', message: 'No eligible pool member',
                    connectedAccountPool: { serviceId: 'happier.agent.codex/openai-codex', excluded: [
                        { profileId: 'needs-sign-in', reason: 'auth_invalid' }, { profileId: 'empty', reason: 'quota_exhausted' },
                    ] } },
            });
            socketBoundary.emits.mockClear();
            modalBoundary.alert.mockClear();
            await act(async () => { await readProductionCreateAction(createHook.getCurrent())({ initialMessage: 'skip' }); });
            const alert = modalBoundary.alert.mock.calls.at(-1);
            expect(alert?.[1], JSON.stringify({ alerts: modalBoundary.alert.mock.calls,
                stack: modalBoundary.alertStacks.at(-1), methods: socketBoundary.emits.mock.calls.map(([request]) => request.payload?.method),
            })).toContain('connectedServicesPool.startUnavailable');
            expect(alert?.[2]).toEqual(expect.arrayContaining([
                expect.objectContaining({ text: 'connectionStatus.summary.signInAgain', onPress: expect.any(Function) }),
                expect.objectContaining({ text: 'connectedServicesPool.useAnotherAccount', onPress: expect.any(Function) }),
            ]));
            expect(sessionSpawnCalls()).toHaveLength(1);
            const { SessionSpawnNewInputV2Schema } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2');
            // The Account default belongs to the start on the computer; only the person's own pick travels with the request.
            const inherited = SessionSpawnNewInputV2Schema.parse(sessionSpawnCalls()[0]?.input);
            expect(inherited).toMatchObject({ executionTarget: { serverId: homeBScopeId, machineId: 'machine-b' } });
            expect(inherited.connectedServices).toBeUndefined();
            const recoveryButtons = alert?.[2] as Array<{ text: string; onPress?: () => void }>;
            await act(async () => {
                recoveryButtons.find(button => button.text === 'connectedServicesPool.useAnotherAccount')?.onPress?.();
                await vi.waitFor(() => expect(modalBoundary.show).toHaveBeenCalled());
            });
            const sheet = modalBoundary.show.mock.calls.at(-1)?.[0] as import('@/modal/types').CustomModalConfig;
            const sheetProps = sheet.props as import('@/components/settings/connectedServices/setup/ConnectedServiceSetupModal').ConnectSheetContentProps;
            if (retired) await createHook.unmount();
            await act(async () => { sheetProps.onResult({ kind: 'selected', account: {
                service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, accountId: 'another-account',
            } }); });
            await flushHookEffects();
            if (retired) {
                const destination = routeBoundary.push.mock.calls.at(-1)?.[0] as { pathname: string; params: { draftId: string } } | undefined;
                expect(destination).toMatchObject({ pathname: '/new', params: { draftId: expect.any(String) } });
                const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
                const { buildNewSessionAuthoringDraftFromPersistedDraft } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
                const retained = readNewSessionDraftFromRepository({ scope: { serverId: homeAScopeId, accountId: 'account-a' }, draftId: destination!.params.draftId });
                expect(retained).toBeTruthy();
                expect(buildNewSessionAuthoringDraftFromPersistedDraft(retained!).connectedServices?.bindingsByServiceId['happier.agent.codex/openai-codex'])
                    .toMatchObject({ source: 'connected', profileId: 'another-account' });
                recoveryDraftId = destination!.params.draftId;
                createHook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeBScopeId, draftId: recoveryDraftId });
                await flushHookEffects();
            }
            await act(async () => { await readProductionCreateAction(createHook.getCurrent())({ initialMessage: 'skip' }); });
            expect(SessionSpawnNewInputV2Schema.parse(sessionSpawnCalls().at(-1)?.input)).toMatchObject({
                connectedServices: { v: 2, bindingsByServiceId: {
                    'happier.agent.codex/openai-codex': { source: 'connected', selection: 'profile', profileId: 'another-account' },
                } },
            });
            await createHook.unmount();
            const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
            const { buildNewSessionAuthoringDraftFromPersistedDraft, buildNewSessionTempDataFromAuthoringDraft } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
            const { buildNewSessionConfigurationDraft } = await import('@/components/sessions/authoring/draft/sessionConfigurationSeed');
            const scope = { serverId: homeAScopeId, accountId: 'account-a' };
            const selected = readNewSessionDraftFromRepository({ scope, draftId: recoveryDraftId });
            expect(selected).toBeTruthy();
            const authoring = buildNewSessionAuthoringDraftFromPersistedDraft(selected!);
            expect(authoring.connectedServices?.bindingsByServiceId['happier.agent.codex/openai-codex'])
                .toMatchObject({ source: 'connected', profileId: 'another-account' });
            writeNewSessionDraftToRepository({ scope, draftId: recoveryDraftId,
                draft: buildNewSessionConfigurationDraft(buildNewSessionTempDataFromAuthoringDraft({
                    draft: { ...authoring, connectedServices: null }, machineId: 'machine-b',
                })) });
            createHook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeBScopeId, draftId: recoveryDraftId });
            await flushHookEffects();
            await act(async () => { await readProductionCreateAction(createHook.getCurrent())({ initialMessage: 'skip' }); });
            expect(sessionSpawnCalls().at(-1)?.input).not.toHaveProperty('connectedServices');
        } finally { await createHook.unmount(); }
    });

    it('keeps typed Provider refusal and retry scoped to the selected Home', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({
            version: 1, activeTargetKind: 'group', activeTargetId: 'provider-homes',
            groups: [{ id: 'provider-homes', name: 'Provider Homes', serverIds: [homeAScopeId, homeBScopeId] }],
        });
        const { updateEffectiveHomeViewState } = await import('@/sync/domains/server/selection/homeViewSelectionState');
        await updateEffectiveHomeViewState(() => profiles.loadHomeViewState()!, { scope: 'tab' });
        const createHook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeBScopeId });
        try {
            const [{ createProviderErrorV1}, { SessionSpawnNewResultV1Schema}] = await Promise.all([import('@happier-dev/protocol/providers/errors'), import('@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1')]);
            const providerError = createProviderErrorV1('provider_not_enabled_on_machine', {
                connectionId: 'pc_provider', machineId: 'machine-b',
            });
            socketBoundary.result = SessionSpawnNewResultV1Schema.parse({
                type: 'error', code: 'spawn_failed', retryable: providerError.retryable, providerError,
            });
            expect(socketBoundary.result).toHaveProperty('providerError', providerError);
            socketBoundary.emits.mockClear();
            const readSpawnRequests = sessionSpawnCalls;
            modalBoundary.alert.mockClear();
            await act(async () => { await readProductionCreateAction(createHook.getCurrent())({ initialMessage: 'skip' }); });
            const refused = createHook.getCurrent();
            const refusedProps = refused.variant === 'simple' ? refused.simpleProps : refused.wizardProps.footer;
            expect(refusedProps.providerLaunchError).toEqual(providerError);
            expect(modalBoundary.alert).not.toHaveBeenCalled();
            await act(async () => {
                refusedProps.retryProviderLaunch?.();
                await vi.waitFor(() => expect(readSpawnRequests()).toHaveLength(2));
            });
            const { storage } = await import('@/sync/domains/state/storageStore');
            const { createMachineFixture } = await import('@/dev/testkit');
            const homeAMachine = createMachineFixture({ id: 'machine-b' });
            await act(async () => { storage.getState().applyMachines([homeAMachine], true, { sourceServerId: homeAScopeId }); });
            const current = createHook.getCurrent();
            const currentProps = current.variant === 'simple' ? current.simpleProps : current.wizardProps.footer;
            const renderPicker = currentProps.machinePopover?.renderContent;
            if (typeof renderPicker !== 'function') throw new Error('Missing Machine picker renderer');
            const picker = renderPicker({ maxHeight: 560, requestClose: () => {} });
            await selectMountedComposerMachine(picker, homeAToken, homeAMachine, homeAScopeId);
            const retargeted = createHook.getCurrent();
            const retargetedProps = retargeted.variant === 'simple' ? retargeted.simpleProps : retargeted.wizardProps.footer;
            expect(retargetedProps.providerLaunchError).toBeNull();
            await act(async () => { refusedProps.retryProviderLaunch?.(); });
            expect(readSpawnRequests()).toHaveLength(2);
        } finally {
            await createHook.unmount();
        }
    });

    it.each(['add', 'clear', 'deleted', 'cross-home'] as const)('prepares captured Space membership at the chosen Home before Session birth (%s)', async mode => {
        const { resetScopedMachineTransportCacheForTests } = await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcPool');
        resetScopedMachineTransportCacheForTests();
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA(`space-birth-${mode}`, { applyConnectionManager: true }));
        await arrangeHomeB();
        const catalogScope = { serverId: homeAScopeId, accountId: 'account-a' };
        const destination = mode === 'cross-home' ? { serverId: homeBScopeId, accountId: 'account-b' } : catalogScope;
        const ordinaryTags = ['ordinary-label'];
        const spaceMembership = { spaceId: 'space-a', spaceSettingsTarget: catalogScope };
        const { CollectionSpacesV1Schema, createDefaultCollectionSpaceV1 } = await import('@happier-dev/protocol/collections/spaces/collectionSpacesV1');
        const catalog = CollectionSpacesV1Schema.parse({ v: 1, spaces: [{ ...createDefaultCollectionSpaceV1('sessionWork'),
            id: 'space-a', name: 'Captured Space', membership: { mode: 'filter_or_manual' as const,
                tags: [{ ...destination, tagId: 'space-tag-b' }] } },
            { ...createDefaultCollectionSpaceV1('sessionWork'), id: 'space-b', name: 'Later sidebar selection' }] });
        accountHttpSettings = { collectionSpacesV1: catalog };
        const { storage } = await import('@/sync/domains/state/storageStore');
        // The Account's own read brings the Spaces, so no late first read can replace them.
        await sync!.refreshAccountSettingsFromServer(2, catalogScope);
        expect(storage.getState().settings.collectionSpacesV1.spaces.map(space => space.id)).toEqual(['space-a', 'space-b']);
        const { createPlainSessionCurrentProjectionRecordFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const createdSession = createPlainSessionCurrentProjectionRecordFixture({ id: `space-birth-${mode}`,
            metadata: { path: '/workspace/project', machineId: 'machine-b', host: 'home-b-machine' } });
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        const { profileDefaults } = await import('@/sync/domains/profiles/profile');
        sessionHttpBoundary = async (url, init) => {
            const path = new URL(url).pathname;
            if (path === `/v2/sessions/${createdSession.id}`) return Response.json({ session: createdSession });
            if (path === '/v1/account/profile') return Response.json({ ...profileDefaults,
                id: new URL(url).origin === new URL(homeB.serverUrl).origin ? 'account-b' : 'account-a' });
            // The existing transport fixture owns the exact-Home Machine rows and their encryption material.
            if (path.startsWith('/v1/machines')) return null;
            if (path !== '/v2/session-organization') return coreHttp(path) ?? createEmptyAccountBootstrapHttpResponse(path, init);
            return Response.json({ snapshot: { schemaVersion: 1, version: 1, pins: [], folders: [], folderAssignments: [],
                orderEntries: [], labels: [], tagAssignments: [], tags: [{ tagId: 'space-tag-b', tagKey: 'space-tag-b',
                    sortKey: null, display: { t: 'plain', v: { kind: 'space_membership', ...spaceMembership } },
                    archivedAt: null, createdAt: 1, updatedAt: 1 }, ...ordinaryTags.map(tagId => ({ tagId, tagKey: tagId,
                    sortKey: null, display: { t: 'plain', v: { label: 'Ordinary label' } },
                    archivedAt: null, createdAt: 1, updatedAt: 1 }))] } });
        };
        const { selectCollectionSpace } = await import('@/sync/domains/session/listing/sessionListSpaces');
        expect(await selectCollectionSpace(catalogScope, 'sessionWork', 'space-a')).toBeUndefined();
        const draftId = await captureOrdinaryEntrySpaceDraft(catalogScope, () => selectCollectionSpace(catalogScope, 'sessionWork', 'space-b'));
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const seeded = readNewSessionDraftFromRepository({ scope: catalogScope, draftId: draftId! });
        if (!seeded) throw new Error('Expected the seeded draft');
        writeNewSessionDraftToRepository({ scope: catalogScope, draftId: draftId!,
            draft: { ...seeded, selectedMachineId: 'machine-b', selectedPath: '/workspace/project',
                organizationPlacement: { folderId: null, tagIds: mode === 'cross-home' ? [] : ordinaryTags } } });
        if (mode === 'deleted') {
            accountHttpSettings = { collectionSpacesV1: { v: 1, spaces: [] } };
            storage.getState().applySettingsLocal({ collectionSpacesV1: { v: 1, spaces: [] } });
        }
        if (mode === 'cross-home') await selectHomeView({
            version: 1, activeTargetKind: 'server', activeTargetId: homeBScopeId, groups: [],
        });
        const { fetchAndApplySessionOrganizationSnapshot } = await import('@/sync/ops/sessionOrganization');
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const createHook = await renderProductionCreateCaller({ activeServerId: homeAScopeId,
            targetServerId: destination.serverId, draftId: draftId! });
        try {
            // A Home that is not in focus is read through its own Account's connection.
            const destinationAccount = await captureLazyActionAccountContext(destination.serverId);
            try {
                await fetchAndApplySessionOrganizationSnapshot({ credentials: destinationAccount.credentials,
                    serverId: destinationAccount.serverId, requestAtEndpoint: destinationAccount.request, request: { includeTags: true } });
            } finally { destinationAccount.dispose(); }
            if (destination.serverId === homeAScopeId) {
                // Publish the real HTTP Machine key before a cleared Space skips membership preparation.
                await act(async () => { await sync!.refreshMachinesThrottled({ staleMs: 0 }); });
            }
            const { getConnectedAccountCatalogValue } = await import('@/sync/store/settings/connectedAccountCatalogSnapshot');
            await vi.waitFor(() => expect(getConnectedAccountCatalogValue(destination, 'purposes')).toMatchObject({ status: 'ready', stale: false }));
            await flushHookEffects();
            expect(createHook.getCurrent()).toMatchObject({ spaceMembership });
            if (mode === 'clear') await act(async () => { createHook.getCurrent().setSpaceMembership!(null); });
            await act(async () => {
                const model = createHook.getCurrent();
                if (model.variant !== 'simple') throw new Error('Expected the real simple composer');
                model.simpleProps.setSessionPrompt('Work captured in Space A');
            });
            if (mode === 'cross-home') {
                // Ordinary tags are chosen on the destination Home; the captured Space remains owned by A.
                const readOrdinaryTag = () => {
                    const model = createHook.getCurrent();
                    const props = model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
                    const chip = props.agentInputExtraActionChips?.find(candidate => candidate.key === 'organization-tags');
                    return chip?.collapsedOptionsPopover?.rootStep?.sections.flatMap(section => section.kind === 'static' ? section.options : [])
                        .find(option => option.id === 'ordinary-label');
                };
                await vi.waitFor(() => expect(readOrdinaryTag()).toBeDefined());
                await act(async () => { readOrdinaryTag()?.onSelect?.(); });
            }
            socketBoundary.result = { type: 'success', disposition: 'created', sessionId: createdSession.id,
                executionTarget: { serverId: destination.serverId, machineId: 'machine-b' },
                organizationPlacement: { folderId: null, tagIds: mode === 'clear' ? ordinaryTags : [...ordinaryTags, 'space-tag-b'] },
                initialInput: { status: 'notRequested' } };
            socketBoundary.emits.mockClear();
            await act(async () => { await readProductionCreateAction(createHook.getCurrent())({ initialMessage: 'skip' }); });
            if (mode === 'deleted') {
                expect(sessionSpawnCalls()).toHaveLength(0);
                expect(readNewSessionDraftFromRepository({ scope: catalogScope, draftId: draftId! })?.spaceMembership).toEqual(spaceMembership);
                return;
            }
            expect(sessionSpawnCalls(), JSON.stringify({
                alerts: modalBoundary.alert.mock.calls,
                exceptions: observabilityBoundary.capture.mock.calls.map(([error]) => error instanceof Error ? error.stack : error),
                requests: socketBoundary.fetches.mock.calls,
            })).toHaveLength(1);
            expect(sessionSpawnCalls()[0]).toMatchObject({ serverUrl: mode === 'cross-home' ? homeB.serverUrl : homeA.serverUrl,
                input: { organizationPlacement: { folderId: null,
                    tagIds: mode === 'clear' ? ordinaryTags : [...ordinaryTags, 'space-tag-b'] } } });
            const createdRoute = new URL(String(routeBoundary.replace.mock.calls[0]?.[0]), 'https://happier.invalid');
            expect(createdRoute.pathname).toBe(`/session/${createdSession.id}`);
            expect(createdRoute.searchParams.get('serverId')).toBe(destination.serverId);
        } finally { await createHook.unmount(); }
    });

    it('prepares captured Space membership from the real temporary launch input before artifact acquisition', async () => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        const { CollectionSpacesV1Schema, createDefaultCollectionSpaceV1 } = await import('@happier-dev/protocol/collections/spaces/collectionSpacesV1');
        // The Home already holds the Spaces when its settings are first read.
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('temporary-space-capture', { applyConnectionManager: true,
            beforeActivateHome: async home => {
                accountHttpSettings = { collectionSpacesV1: CollectionSpacesV1Schema.parse({ v: 1, spaces: [
                    { ...createDefaultCollectionSpaceV1('sessionWork'), id: 'temporary-captured-space', membership: { mode: 'manual_only',
                        tags: [{ serverId: profiles.resolveServerProfileScopeId(home), accountId: 'account-a', tagId: 'temporary-space-tag' }],
                    } },
                    { ...createDefaultCollectionSpaceV1('sessionWork'), id: 'temporary-later-space' },
                ] }) };
            } }));
        routeBoundary.params = {};
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const spaceMembership = { spaceId: 'temporary-captured-space', spaceSettingsTarget: scope };
        const { storage } = await import('@/sync/domains/state/storageStore');
        await vi.waitFor(() => expect(storage.getState().settings.collectionSpacesV1.spaces).toHaveLength(2));
        const { SessionOrganizationSnapshotResponseSchema } = await import('@happier-dev/protocol/sessions/organization/snapshot');
        const organization = SessionOrganizationSnapshotResponseSchema.parse({ snapshot: {
            schemaVersion: 1, version: 1, pins: [], folders: [], folderAssignments: [], orderEntries: [], labels: [], tagAssignments: [],
            tags: [{ tagId: 'temporary-space-tag', tagKey: 'temporary-space-tag', sortKey: null,
                display: { t: 'plain', v: { kind: 'space_membership', ...spaceMembership } }, archivedAt: null, createdAt: 1, updatedAt: 1 }],
        } });
        sessionHttpBoundary = url => {
            const path = new URL(url).pathname;
            return path === '/v2/session-organization' ? Response.json(organization) : coreHttp(path);
        };
        const { selectCollectionSpace } = await import('@/sync/domains/session/listing/sessionListSpaces');
        const selectSpace = (spaceId: string) => selectCollectionSpace(scope, 'sessionWork', spaceId);
        expect(await selectSpace(spaceMembership.spaceId)).toBeUndefined();
        const draftId = await captureOrdinaryEntrySpaceDraft(scope, async () => {
            expect(await selectSpace('temporary-later-space')).toBeUndefined();
        });
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const captured = readNewSessionDraftFromRepository({ scope, draftId });
        if (!captured) throw new Error('Expected the captured temporary draft');
        expect(captured.spaceMembership).toEqual(spaceMembership);
        const executionTarget = { kind: 'temporary_computer', serverId: scope.serverId,
            artifactTarget: 'linux-x64', workspace: { kind: 'choose_on_endpoint' } } as const;
        writeNewSessionDraftToRepository({ scope, draftId, draft: { ...captured, executionTarget,
            selectedMachineId: null, selectedPath: null, organizationPlacement: { folderId: null, tagIds: ['temporary-ordinary-label'] } } });
        const hook = await renderProductionCreateCaller({ activeServerId: scope.serverId, draftId });
        try {
            await vi.waitFor(() => expect(hook.getCurrent().temporaryComputerLaunch?.scope).toEqual(scope));
            const model = hook.getCurrent();
            const launch = model.temporaryComputerLaunch;
            if (!launch?.scope) throw new Error('Expected the real temporary launch input');
            expect(launch.committedTarget).toEqual(executionTarget);
            expect(launch.input).toMatchObject({ serverId: scope.serverId, draftId });
            expect(model.spaceMembership).toEqual(spaceMembership);
            const retained = readNewSessionDraftFromRepository({ scope, draftId });
            if (!retained?.organizationPlacement) throw new Error('Expected ordinary temporary placement');
            const { prepareNewSessionSpaceMembership } = await import('../organization/prepareNewSessionSpaceMembership');
            await expect(prepareNewSessionSpaceMembership({ spaceMembership: model.spaceMembership,
                organizationPlacement: retained.organizationPlacement, scope: launch.scope })).resolves.toEqual({
                folderId: null, tagIds: ['temporary-ordinary-label', 'temporary-space-tag'],
            });
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.spaceMembership).toEqual(spaceMembership);
        } finally { await hook.unmount(); }
    });

    it('remembers a path when creation targets the hydrated settings Home', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({ version: 1, activeTargetKind: 'server', activeTargetId: homeBScopeId, groups: [] });
        await profiles.setActiveServerId(homeBScopeId, { scope: 'device' });
        await profiles.setActiveServerId(homeBScopeId, { scope: 'tab' });
        // Remembered folders are an Account row, so this Home needs its connection.
        const { syncSwitchServer } = await import('@/sync/sync');
        const { restoreConnectionToActiveServer } = await import('@/sync/runtime/orchestration/connectionManager');
        await syncSwitchServer(null);
        await restoreConnectionToActiveServer({ token: homeBToken });
        routeBoundary.params = { machineId: 'machine-b', directory: '/same-home/project', spawnServerId: homeBScopeId };
        const createHook = await renderProductionCreateCaller({ activeServerId: homeBScopeId, accountId: 'account-b', targetServerId: homeBScopeId });
        try {
            const { storage } = await import('@/sync/domains/state/storageStore');
            await act(async () => {
                await storage.getState().activateSettingsScope({ serverId: homeBScopeId, accountId: 'account-b' });
                storage.getState().applySettings(storage.getState().settings, 1);
            });
            socketBoundary.emits.mockClear();
            await act(async () => { await readProductionCreateAction(createHook.getCurrent())({ initialMessage: 'skip' }); });
            expect(sessionSpawnCalls()).toHaveLength(1);
            await vi.waitFor(() => expect(storage.getState().authoringMemory.recentMachinePaths[0]).toEqual({ machineId: 'machine-b', path: '/same-home/project' }));
        } finally {
            await createHook.unmount();
        }
    });

    it('keeps a pending screen attachment through Machine picker autosave and ordinary removal', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('pending-screen-picker'));
        const { seedAndOpenNewSession } = await import('../newSessionSeedComposer');
        const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const { storage } = await import('@/sync/domains/state/storageStore');
        const scope = { serverId: homeAScopeId, accountId: 'account-a' };
        const draftId = crypto.randomUUID();
        const currentUiContext = { navigation: { area: 'sessions', screen: 'tab.sessions', title: 'Sessions' }, commands: [] };
        expect(seedAndOpenNewSession({ scope, seed: { currentUiContext }, createDraftId: () => draftId,
            isCurrent: () => true, navigateToNewSession: () => {},
        }).kind).toBe('opened');
        const seeds = readNewSessionDraftFromRepository({ scope, draftId })?.composerAttachmentSeeds;
        expect(seeds).toHaveLength(1);
        const machines = ['first-machine', 'other-machine'].map(id => createMachineFixture({ id,
            metadata: { host: id, platform: 'linux', homeDir: '/workspace' } }));
        machineHttpSnapshots.set(new URL(homeA.serverUrl).origin, machines);
        storage.getState().applyMachines(machines, true, { sourceServerId: homeAScopeId });
        routeBoundary.params = { draftId, spawnServerId: homeAScopeId, machineId: 'first-machine' };
        const hook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, draftId });
        const readProps = () => {
            const model = hook.getCurrent();
            return model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
        };
        const readComposer = () => {
            const composer = readProps().composerDocument;
            if (!composer) throw new Error('Missing mounted Composer');
            return composer;
        };
        const selectMachine = async (machine: Machine) => {
            const renderPicker = readProps().machinePopover?.renderContent;
            if (!renderPicker) throw new Error('Missing Machine picker');
            const picker = renderPicker({ maxHeight: 560, requestClose: () => {} });
            await selectMountedComposerMachine(picker, homeAToken, machine, homeAScopeId);
            await hook.rerender();
            await vi.waitFor(() => expect(readNewSessionDraftFromRepository({ scope, draftId })?.selectedMachineId).toBe(machine.id));
        };
        try {
            expect(readComposer().attachmentRowItems).toMatchObject([{ kind: 'badge', label: 'Sessions' }]);
            expect(readComposer().readCurrentDocumentSnapshot()?.attachments).toMatchObject([{ availability: { status: 'unavailable' } }]);
            const otherMachine = machines[1];
            if (!otherMachine) throw new Error('Missing other Machine');
            // Observe the actual debounced write before checking pending custody.
            await selectMachine(otherMachine);
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.composerAttachmentSeeds).toEqual(seeds);
            expect(readComposer().attachmentRowItems).toMatchObject([{ kind: 'badge', label: 'Sessions' }]);
            await act(async () => readComposer().attachmentRowItems[0]?.onRemove?.());
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.composerAttachmentSeeds).toBeUndefined();
            expect(readComposer().attachmentRowItems).toEqual([]);
            const firstMachine = machines[0];
            if (!firstMachine) throw new Error('Missing first Machine');
            await selectMachine(firstMachine);
            expect(readNewSessionDraftFromRepository({ scope, draftId })?.composerAttachmentSeeds).toBeUndefined();
            expect(readComposer().attachmentRowItems).toEqual([]);
        } finally { await hook.unmount(); }
    });

    it('applies an embedded host suggestion to its own draft and writes placement back to the host', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({ version: 1, activeTargetKind: 'server', activeTargetId: homeBScopeId, groups: [] });
        // Home embeds the surface: the route it sits on carries no New Session params at all.
        routeBoundary.params = {};
        const { NewSessionEmbeddedHostProvider, mergeNewSessionHostParams } = await import('../navigation/newSessionHost');
        const hostWrites: Array<Readonly<Record<string, unknown>>> = [];
        let fillSuggestion: ((text: string) => void) | undefined;
        function EmbeddedHost(props: Readonly<{ children?: React.ReactNode }>) {
            const [params, setParamsState] = React.useState<Record<string, string | string[] | undefined>>({
                machineId: 'machine-b',
                directory: '/embedded/project',
                spawnServerId: homeBScopeId,
            });
            const host = React.useMemo(() => ({
                params,
                setParams: (patch: Readonly<Record<string, unknown>>) => {
                    hostWrites.push(patch);
                    setParamsState((current) => ({ ...mergeNewSessionHostParams(current, patch) }));
                },
                openDraft: () => undefined,
                onHandedOff: () => undefined,
                demanded: true,
            }), [params]);
            fillSuggestion = (text) => host.setParams({ suggestedPrompt: text });
            return <NewSessionEmbeddedHostProvider host={host}>{props.children}</NewSessionEmbeddedHostProvider>;
        }
        const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const { storage } = await import('@/sync/domains/state/storageStore');
        storage.getState().activateProfileScope({ serverId: homeAScopeId, accountId: 'account-a' });
        await storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applySettings(storage.getState().settings, 1);
        storage.getState().applyMachines([
            createMachineFixture({
                id: 'machine-b',
                metadata: { host: 'home-b-machine', platform: 'linux', happyCliVersion: '0.0.0-test', happyHomeDir: '/workspace/.happy', homeDir: '/workspace' },
            }),
        ], true, { sourceServerId: homeBScopeId });
        const draftId = crypto.randomUUID();
        const createHook = await renderHook(
            () => useNewSessionScreenModel({ draftId }),
            { wrapper: EmbeddedHost },
        );
        try {
            // The surface is placed from the host's params: Home B, its machine and the host's folder.
            const placed = createHook.getCurrent();
            expect(placed.variant).toBe('simple');
            if (placed.variant !== 'simple') throw new Error('Embedded surface must be the composer');
            expect(placed.simpleProps.targetServerId).toBe(homeBScopeId);
            expect(placed.simpleProps.selectedMachineId).toBe('machine-b');
            expect(placed.simpleProps.selectedPath).toBe('/embedded/project');
            const suggestion = 'Find Happier storage I can safely review';
            await act(async () => fillSuggestion?.(suggestion));
            expect(placed.simpleProps.promptStore.getPrompt()).toBe(suggestion);
            await act(async () => placed.simpleProps.setSessionPrompt('Review local caches only'));
            await createHook.rerender();
            expect(placed.simpleProps.promptStore.getPrompt()).toBe('Review local caches only');
            await act(async () => fillSuggestion?.(suggestion));
            expect(placed.simpleProps.promptStore.getPrompt()).toBe(suggestion);

            // Choosing a Machine is a placement write: it lands in the host, and the route stays untouched.
            const model = createHook.getCurrent();
            const props = model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
            const renderPicker = props.machinePopover?.renderContent;
            if (typeof renderPicker !== 'function') throw new Error('Missing Machine picker renderer');
            const picker = renderPicker({ maxHeight: 560, requestClose: () => {} });
            const machine = storage.getState().machineListByServerId[homeBScopeId]?.find((candidate) => candidate.id === 'machine-b');
            if (!machine) throw new Error('Missing Home B fixture');
            await selectMountedComposerMachine(picker, homeAToken, machine, homeBScopeId);
            expect(hostWrites).toContainEqual(expect.objectContaining({ machineId: 'machine-b', spawnServerId: homeBScopeId }));
            expect(routeBoundary.params).toEqual({});
        } finally {
            await createHook.unmount();
            routeBoundary.params = { machineId: 'machine-b', directory: '/workspace/project', spawnServerId: homeBScopeId };
        }
    });

    it.each(['settings', 'sessions'] as const)('keeps the scoped picker Home when another Home has the same Machine id and hydrated %s', async (historySource) => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({
            version: 1,
            activeTargetKind: 'group',
            activeTargetId: 'both',
            groups: [{ id: 'both', name: 'Both', serverIds: [homeAScopeId, homeBScopeId] }],
        });
        const { updateEffectiveHomeViewState } = await import('@/sync/domains/server/selection/homeViewSelectionState');
        await updateEffectiveHomeViewState(() => profiles.loadHomeViewState()!, { scope: 'tab' });
        expect(profiles.loadHomeViewState()).toMatchObject({ activeTargetKind: 'group', activeTargetId: 'both', groups: [{ serverIds: [homeAScopeId, homeBScopeId] }] });
        routeBoundary.params = { machineId: 'machine-b', spawnServerId: homeAScopeId };
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { createMachineFixture } = await import('@/dev/testkit');
        storage.getState().activateProfileScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applyMachines([createMachineFixture({
            id: 'machine-b',
            metadata: { host: 'home-a-machine', platform: 'linux', homeDir: '/home-a', happyHomeDir: '/home-a/.happy', happyCliVersion: 'test' },
        })], true, { sourceServerId: homeAScopeId });
        const createHook = await renderProductionCreateCaller({ activeServerId: homeAScopeId, targetServerId: homeBScopeId });
        try {
            await act(async () => {
                if (historySource === 'settings') {
                    storage.getState().applyAuthoringMemory({
                        recentMachinePaths: [{ machineId: 'machine-b', path: '/home-a/recent' }],
                    });
                } else {
                    const { createSessionFixture } = await import('@/dev/testkit');
                    const session = createSessionFixture({
                        id: 'home-a-session',
                        metadata: { path: '/home-a/session-path', host: 'home-a-machine', machineId: 'machine-b' },
                    });
                    storage.setState({ sessions: { [session.id]: session }, isDataReady: true });
                }
            });
            expect(storage.getState().settingsScope?.serverId).toBe(homeAScopeId);
            if (historySource === 'settings') {
                expect(storage.getState().authoringMemory.recentMachinePaths).toEqual([{ machineId: 'machine-b', path: '/home-a/recent' }]);
            } else {
                expect(storage.getState().profileScope?.serverId).toBe(homeAScopeId);
                expect(storage.getState().sessions['home-a-session']?.metadata?.path).toBe('/home-a/session-path');
            }
            // Focus may change before the new Home's Account settings hydrate.
            await act(async () => { await profiles.setActiveServerId(homeBScopeId); });
            const model = createHook.getCurrent();
            const props = model.variant === 'simple' ? model.simpleProps : model.wizardProps.footer;
            await act(async () => { props.promptStore.setPrompt('Keep this newer draft'); });
            const renderPicker = props.machinePopover?.renderContent;
            if (typeof renderPicker !== 'function') throw new Error('Missing Machine picker renderer');
            const picker = renderPicker({ maxHeight: 560, requestClose: () => {} });
            type PickerProps = React.ComponentProps<typeof import('../components/NewSessionMachineSelectionContent').NewSessionMachineSelectionContent>;
            if (!React.isValidElement<PickerProps>(picker)) throw new Error('Missing Machine picker');
            const { loadEffectiveHomeViewState } = await import('@/sync/domains/server/selection/homeViewSelectionState');
            expect(loadEffectiveHomeViewState()).toMatchObject({ activeTargetKind: 'group', activeTargetId: 'both' });
            const { NewSessionMachineSelectionContent } = await import('../components/NewSessionMachineSelectionContent');
            const pickerScreen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}>{picker}</InjectedAuthProvider>);
            try {
                const content = () => pickerScreen.root.findByType(NewSessionMachineSelectionContent);
                await vi.waitFor(() => expect(content().props.groups.map((group: { serverId: string }) => group.serverId)).toContain(homeBScopeId));
                const machine = storage.getState().machineListByServerId[homeBScopeId]?.find((candidate) => candidate.id === 'machine-b');
                if (!machine) throw new Error('Missing Home B fixture');
                await act(async () => content().props.onSelectScopedMachine({ ...machine, serverId: homeBScopeId, serverName: 'Home B' }));
            } finally { await pickerScreen.unmount(); }
            await createHook.rerender();
            const selected = createHook.getCurrent();
            expect(selected.variant === 'simple' ? selected.simpleProps.targetServerId : selected.wizardProps.machine.serverId)
                .toBe(homeBScopeId);
            expect(selected.variant === 'simple' ? selected.simpleProps.selectedPath : selected.wizardProps.machine.selectedPath)
                .toBe('~');
            expect(props.promptStore.getPrompt()).toBe('Keep this newer draft');
        } finally {
            await createHook.unmount();
            routeBoundary.params = { machineId: 'machine-b', directory: '/workspace/project', spawnServerId: homeBScopeId };
        }
    });

    it('does not borrow an active-Home Machine when the exact target Home has no snapshot', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await selectHomeView({
            version: 1,
            activeTargetKind: 'server',
            activeTargetId: homeBScopeId,
            groups: [],
        });
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { createMachineFixture } = await import('@/dev/testkit');
        storage.getState().activateProfileScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applyMachines([createMachineFixture({
            id: 'machine-b',
            metadata: { displayName: 'Wrong Home Machine', host: 'wrong-home-machine', platform: 'linux', homeDir: '/wrong-home', happyHomeDir: '/wrong-home/.happy', happyCliVersion: 'test' },
        })], true, { sourceServerId: homeAScopeId });
        const { updateEffectiveHomeViewState } = await import('@/sync/domains/server/selection/homeViewSelectionState');
        await updateEffectiveHomeViewState(() => profiles.loadHomeViewState()!, { scope: 'tab' });
        storage.setState({ machineListByServerId: {} });
        routeBoundary.params = { machineId: 'machine-b', directory: '/workspace/project', spawnServerId: homeBScopeId };
        const createHook = await renderProductionCreateCaller({ activeServerId: homeAScopeId });
        try {
            const model = createHook.getCurrent();
            expect(model.variant === 'simple' ? model.simpleProps.machineName : model.wizardProps.machine.selectedMachine?.metadata?.displayName)
                .not.toBe('Wrong Home Machine');
            expect(model.variant === 'simple' ? model.simpleProps.targetServerId : model.wizardProps.machine.serverId).toBe(homeBScopeId);
            expect(model.variant === 'simple' ? model.simpleProps.canCreate : model.wizardProps.footer.canCreate).toBe(false);
            expect(model.variant === 'simple' ? model.simpleProps.selectedPath : model.wizardProps.machine.selectedPath)
                .toBe('/workspace/project');
            socketBoundary.emits.mockClear();
            await act(async () => { await readProductionCreateAction(model)({ initialMessage: 'skip' }); });
            expect(socketBoundary.emits).not.toHaveBeenCalled();
        } finally {
            await createHook.unmount();
        }
    });

    it('leaves a cold Machine picker for a Project without remounting it in an options loop', async () => {
        const { installBrowserRuntimeForTests } = await import('@/dev/testkit/harness/browserRuntimeHarness');
        const browser = await installBrowserRuntimeForTests({ url: 'https://happier.test/new/pick/machine' });
        try {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        routeBoundary.params = { serverId: homeAScopeId };
        const { default: MachinePickerScreen } = await import('@/app/(app)/new/pick/machine');
        const { createRootStackRouteOptions } = await import('@/components/navigation/root/rootStackRouteOptions');
        const { ExpoRoot } = await import('expo-router/build/ExpoRoot');
        const { getMockContext } = await import('expo-router/build/testing-library/mock-config');
        const { createNavigatorFactory, useNavigationBuilder } = await import('expo-router/build/react-navigation/native/index');
        const { StackRouter } = await import('expo-router/build/react-navigation/routers/index');
        const { splitWebRouteModalState } = await import('@/components/navigation/root/routeModal/routeModalPresentation');
        const options = createRootStackRouteOptions('auto');
        let leavePicker: (() => void) | undefined;
        function Navigator(props: Parameters<typeof useNavigationBuilder>[1]) {
            const { state, descriptors, navigation, NavigationContent } = useNavigationBuilder(StackRouter, props);
            leavePicker = () => navigation.navigate('project');
            // These are the web root stack's actual partitions. Crossing partitions
            // unmounts SceneView, which clears dynamically installed options.
            const { pageRoutes: cards, modalRoutes: overlays } = splitWebRouteModalState(state, route => descriptors[route.key]!.options);
            return <NavigationContent>
                <View key="cards">{cards.map(route => <React.Fragment key={route.key}>{descriptors[route.key]!.render()}</React.Fragment>)}</View>
                <View key="overlays">{overlays.map(route => <React.Fragment key={route.key}>{descriptors[route.key]!.render()}</React.Fragment>)}</View>
            </NavigationContent>;
        }
        const Stack = createNavigatorFactory(Navigator)();
        routeBoundary.setOptions.mockClear();
        function RootLayout() {
            return <Stack.Navigator initialRouteName="new/pick/machine">
                <Stack.Screen name="new/pick/machine" component={MachinePickerScreen} options={options['new/pick/machine']} />
                <Stack.Screen name="project">{() => <View testID="project-destination" />}</Stack.Screen>
            </Stack.Navigator>;
        }
        const context = getMockContext({ _layout: RootLayout, 'new/pick/machine': MachinePickerScreen,
            project: () => <View testID="project-destination" /> });
        const screen = await renderScreen(<InjectedAuthProvider credentials={{ token: homeAToken }}>
            <ExpoRoot context={context} location={new URL('https://happier.test/new/pick/machine')} />
        </InjectedAuthProvider>);
        try {
            const callsBeforeNavigation = routeBoundary.setOptions.mock.calls.length;
            expect(callsBeforeNavigation).toBeGreaterThan(0);
            await act(async () => { leavePicker!(); });
            expect(screen.findByTestId('project-destination')).toBeTruthy();
            // One real focus change may update chrome; it cannot remount a picker
            // repeatedly after its modal has left the visible stack.
            expect(routeBoundary.setOptions.mock.calls.length - callsBeforeNavigation).toBeLessThanOrEqual(1);
        } finally { await screen.unmount(); }
        } finally { browser.restore(); }
    });

    it('reopens the Machine picker from Sync inventory without a new HTTP census', async () => {
        const coreHttp = await createDraftSurfaceCoreHttpBoundary();
        let censusReads = 0;
        sessionHttpBoundary = async (url) => {
            const path = new URL(url).pathname;
            if (path === '/v1/machines') {
                censusReads += 1;
                return null;
            }
            return coreHttp(path);
        };
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('picker-census', { applyConnectionManager: true }));
        await primeMachinePoolsFeature([homeAScopeId], false);
        const { createMachineFixture } = await import('@/dev/testkit');
        const now = Date.now();
        const machines = ['machine-a', 'machine-b'].map(id => createMachineFixture({ id, active: true, activeAt: now, updatedAt: now }));
        machineHttpSnapshots.set(new URL(homeA.serverUrl).origin, machines);
        await sync!.refreshMachinesThrottled({ force: true });
        expect(censusReads).toBeGreaterThan(0);
        const settled = censusReads;
        routeBoundary.params = { serverId: homeAScopeId };
        const { useMachinePickerScreenModel } = await import('./machines/useMachinePickerScreenModel');

        for (let open = 0; open < 2; open += 1) {
            const picker = await renderHook(() => useMachinePickerScreenModel());
            try {
                await flushHookEffects();
                const groups: import('../components/NewSessionMachineSelectionContent').NewSessionMachineSelectionContentProps['groups'] =
                    picker.getCurrent().content.props.groups;
                expect(groups.flatMap(group => group.machines.map(machine => machine.id))).toEqual(['machine-a', 'machine-b']);
            } finally {
                await picker.unmount();
            }
        }

        expect(censusReads - settled).toBe(0);
    });

    it('reopens the server-start recipe without describing an unchanged Machine projection', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA('recipe-projection', { applyConnectionManager: true }));
        const { createMachineFixture } = await import('@/dev/testkit');
        const now = Date.now();
        const machine = createMachineFixture({ id: 'recipe-machine', active: true, activeAt: now, updatedAt: now });
        machineHttpSnapshots.set(new URL(homeA.serverUrl).origin, [machine]);
        await sync!.refreshMachinesThrottled({ force: true });
        const { useSessionServerStartDraftRecipe } = await import('../useSessionServerStartDraftRecipe');
        const props = { target: { machineId: machine.id, serverId: homeAScopeId }, seed: { directory: '/workspace/project' } };
        const describeCount = () => socketBoundary.emits.mock.calls.filter(([request]) =>
            request.payload?.method?.includes('contributionRegistryProjection.describe')).length;
        const beforeOpen = describeCount();
        const first = await renderHook(() => useSessionServerStartDraftRecipe(props));
        try {
            await vi.waitFor(() => expect(first.getCurrent().agentTargets.length).toBeGreaterThan(0));
            expect(describeCount() - beforeOpen).toBeGreaterThan(0);
        } finally {
            await first.unmount();
        }
        const settled = describeCount();

        const reopened = await renderHook(() => useSessionServerStartDraftRecipe(props));
        try {
            await vi.waitFor(() => expect(reopened.getCurrent().agentTargets.length).toBeGreaterThan(0));
            await flushHookEffects();
            expect(describeCount() - settled).toBe(0);
        } finally {
            await reopened.unmount();
        }
    });

    it('normalizes a rejected route Home without accepting its Machine from another exact Home', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { createMachineFixture } = await import('@/dev/testkit');
        storage.getState().activateProfileScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applyMachines([createMachineFixture({ id: 'machine-b' })], true, { sourceServerId: homeAScopeId });
        routeBoundary.params = { selectedId: 'machine-b', spawnServerId: homeBScopeId };
        const { useMachinePickerScreenModel } = await import('./machines/useMachinePickerScreenModel');
        const picker = await renderHook(() => useMachinePickerScreenModel());
        try {
            expect(picker.getCurrent().content.props.selectedServerId).toBe(homeAScopeId);
            expect(picker.getCurrent().content.props.selectedMachine).toBeNull();
        } finally {
            await picker.unmount();
        }
    });

    it.each([
        { otherLabel: 'selectable', otherActiveAt: Date.now() },
        { otherLabel: 'offline', otherActiveAt: 1 },
    ])('does not auto-select one Home Machine while another Home has a rendered $otherLabel Machine', async ({ otherActiveAt }) => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await primeMachinePoolsFeature([homeAScopeId, homeBScopeId], false);
        await selectHomeView({
            version: 1,
            activeTargetKind: 'group',
            activeTargetId: 'both',
            groups: [{ id: 'both', name: 'Both', serverIds: [homeAScopeId, homeBScopeId] }],
        });
        const { updateEffectiveHomeViewState } = await import('@/sync/domains/server/selection/homeViewSelectionState');
        await updateEffectiveHomeViewState(() => profiles.loadHomeViewState()!, { scope: 'tab' });
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { createMachineFixture } = await import('@/dev/testkit');
        const now = Date.now();
        machineHttpSnapshots.set(new URL(homeA.serverUrl).origin, [createMachineFixture({ id: 'machine-a', activeAt: now, updatedAt: now })]);
        machineHttpSnapshots.set(new URL(homeB.serverUrl).origin, [createMachineFixture({ id: 'machine-b', activeAt: otherActiveAt, updatedAt: otherActiveAt })]);
        storage.getState().activateProfileScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applyMachines([createMachineFixture({ id: 'machine-a', activeAt: now, updatedAt: now })], true, { sourceServerId: homeAScopeId });
        storage.setState({
            machineListByServerId: {
                [homeBScopeId]: [createMachineFixture({ id: 'machine-b', activeAt: otherActiveAt, updatedAt: otherActiveAt })],
            },
            machineListStatusByServerId: { [homeAScopeId]: 'idle', [homeBScopeId]: 'idle' },
        });
        routeBoundary.params = { draftId: crypto.randomUUID() };
        routeBoundary.replace.mockClear();

        const { useMachinePickerScreenModel } = await import('./machines/useMachinePickerScreenModel');
        const picker = await renderHook(() => useMachinePickerScreenModel());
        try {
            await vi.waitFor(() => {
                expect(picker.getCurrent().content.props.groups).toHaveLength(2);
                expect(
                    picker.getCurrent().content.props.poolGroups.every((group: { projectionReady: boolean }) => group.projectionReady),
                    JSON.stringify({
                        groups: picker.getCurrent().content.props.groups,
                        poolGroups: picker.getCurrent().content.props.poolGroups,
                    }),
                ).toBe(true);
            });
            expect(routeBoundary.replace).not.toHaveBeenCalled();
        } finally {
            await picker.unmount();
        }
    });

    it.each([
        { label: 'waits for a cold Pool projection before selecting a Machine', cachedPools: undefined },
        { label: 'retains a hydrated empty Pool projection while refreshing Machine choices', cachedPools: [] },
    ])('$label', async ({ cachedPools }) => {
        // Pools are choices only beside a Machine list this Home could read, so it needs its connection.
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA(cachedPools ? 'cached-pools' : 'cold-pools', { applyConnectionManager: true }));
        const { updateEffectiveHomeViewState } = await import('@/sync/domains/server/selection/homeViewSelectionState');
        await updateEffectiveHomeViewState(() => profiles.loadHomeViewState()!, { scope: 'tab' });
        const { buildServerFeaturesResponse } = await import('@/hooks/server/serverFeaturesTestUtils');
        const { resetServerFeaturesClientForTests } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const { resetServerReachabilitySupervisors } = await import('@/sync/runtime/connectivity/serverReachabilitySupervisorPool');
        const { resetMachinePoolSyncRuntimeForTests } = await import('@/sync/engine/machines/machinePoolSyncRuntime');
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { createMachineFixture } = await import('@/dev/testkit');
        const { MachinePoolListOutputV1Schema } = await import('@happier-dev/protocol/machines/pools/v1');
        const features = buildServerFeaturesResponse();
        const featuresWithPools = {
            ...features,
            features: {
                ...features.features,
                machines: { ...features.features.machines, pools: { enabled: true } },
            },
        };
        let releasePoolList!: () => void;
        const poolListGate = new Promise<void>((resolve) => { releasePoolList = resolve; });
        let poolListRequestCount = 0;

        resetMachinePoolSyncRuntimeForTests();
        resetServerFeaturesClientForTests();
        await resetServerReachabilitySupervisors();
        await primeMachinePoolsFeature([homeAScopeId], true);
        sessionHttpBoundary = async (url) => {
            if (url.endsWith('/v1/features')) {
                return Response.json(featuresWithPools);
            }
            if (url.endsWith('/v1/machines/pools/list')) {
                poolListRequestCount += 1;
                await poolListGate;
                return Response.json(MachinePoolListOutputV1Schema.parse({
                    pools: [{
                        pool: {
                            id: '00000000-0000-4000-8000-000000000001',
                            name: { kind: 'available', label: { content: { t: 'plain', v: 'Existing pool' }, recipientEnvelope: null } },
                            description: null,
                            revision: 1,
                            createdAt: 1,
                            updatedAt: 1,
                            members: [],
                        },
                        availability: { state: 'known', connectedCount: 0, enabledCount: 0 },
                    }],
                }));
            }
            return null;
        };
        storage.getState().activateProfileScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().activateSettingsScope({ serverId: homeAScopeId, accountId: 'account-a' });
        storage.getState().applySettings(storage.getState().settings, 1);
        const machines = [createMachineFixture({
            id: 'only-machine',
            activeAt: Date.now(),
            updatedAt: Date.now(),
            metadata: {
                displayName: 'Only Machine',
                host: 'only-machine',
                platform: 'linux',
                happyCliVersion: '0.0.0-test',
                happyHomeDir: '/workspace/.happy',
                homeDir: '/workspace',
            },
        })];
        machineHttpSnapshots.set(new URL(homeA.serverUrl).origin, machines);
        storage.getState().applyMachines(machines, true, { sourceServerId: homeAScopeId });
        storage.setState({
            machinePoolListByServerId: cachedPools === undefined ? {} : { [homeAScopeId]: cachedPools },
            machinePoolListStatusByServerId: { [homeAScopeId]: 'idle' },
            machinePoolAccountIdByServerId: cachedPools === undefined ? {} : { [homeAScopeId]: 'account-a' },
        });
        routeBoundary.params = { draftId: crypto.randomUUID() };
        routeBoundary.replace.mockClear();
        const { invalidateMachinePoolProjection } = await import('@/sync/engine/machines/machinePoolProjection');
        const refresh = invalidateMachinePoolProjection(homeAScopeId);
        await vi.waitFor(() => expect(poolListRequestCount).toBeGreaterThan(0));
        const { useMachinePickerScreenModel } = await import('./machines/useMachinePickerScreenModel');
        const picker = await renderHook(() => useMachinePickerScreenModel());
        try {
            const readProjectionReady = () => picker.getCurrent().content.props.poolGroups[0]?.projectionReady;
            // The Pool refresh is still held: known Pools only wait for the connection's first Machine list.
            if (cachedPools) await vi.waitFor(() => expect(readProjectionReady()).toBe(true));
            else expect(readProjectionReady()).toBe(false);
            const machineIdWhilePending = routeBoundary.params.machineId;
            const replacementsWhilePending = routeBoundary.replace.mock.calls.length;

            await act(async () => {
                releasePoolList();
                await refresh;
            });
            await vi.waitFor(() => {
                expect(picker.getCurrent().content.props.poolGroups[0]?.pools).toHaveLength(1);
            });
            expect(machineIdWhilePending).toBeUndefined();
            expect(replacementsWhilePending).toBe(0);
            expect(routeBoundary.params.machineId).toBeUndefined();
            expect(routeBoundary.replace).not.toHaveBeenCalled();
        } finally {
            await picker.unmount();
        }
    });

    it('keeps Home removal and push cleanup scoped, then fails the retired explicit B target closed', async () => {
        ({ homeA, homeAScopeId, homeAToken } = await arrangeFocusedHomeA());
        await arrangeHomeB();
        await expect(TokenStorage.setCredentialsForServerUrl(
            homeB.serverUrl,
            { serverId: homeBScopeId },
            { token: homeBToken },
        )).resolves.toBe(true);
        const createHook = await renderProductionCreateCaller({
            activeServerId: homeAScopeId,
            targetServerId: homeBScopeId,
        });
        try {
            const { saveLastRegisteredExpoPushToken } = await import('@/sync/domains/state/pushTokenRegistration');
            saveLastRegisteredExpoPushToken('ExponentPushToken[multi-home]');
            socketBoundary.fetches.mockClear();
            const { removeServerProfileUiAction } = await import('@/components/serverProfiles/removeServerProfileUiAction');
            await act(async () => {
                await expect(removeServerProfileUiAction({
                    profileId: homeB.id,
                    serverUrl: homeB.serverUrl,
                })).resolves.toEqual({ kind: 'completed' });
            });
            await expect(TokenStorage.getCredentialsForServerUrl(homeB.serverUrl, { serverId: homeBScopeId }))
                .resolves.toBeNull();
            await expect(TokenStorage.getCredentialsForServerUrl(homeA.serverUrl, { serverId: homeAScopeId }))
                .resolves.toEqual({ token: homeAToken });
            await vi.waitFor(() => {
                expect(socketBoundary.fetches.mock.calls.some(([url, method]) => method === 'DELETE'
                    && String(url) === `${homeB.serverUrl}/v1/push-tokens/ExponentPushToken%5Bmulti-home%5D`)).toBe(true);
            });
            expect(socketBoundary.fetches.mock.calls.some(([url, method]) => method === 'DELETE'
                && String(url).startsWith(`${homeA.serverUrl}/v1/push-tokens`)),
                JSON.stringify(socketBoundary.fetches.mock.calls))
                .toBe(false);

            expect(profiles.getActiveServerSnapshot().serverId).toBe(homeAScopeId);
            expect(profiles.listServerProfiles().filter((profile) => profile.serverIdentityId === 'srv_home_b')).toHaveLength(0);
            await createHook.rerender();
            const retiredHomeModel = createHook.getCurrent();
            expect(retiredHomeModel.variant === 'simple'
                ? retiredHomeModel.simpleProps.targetServerId
                : retiredHomeModel.wizardProps.machine.serverId).toBe(homeAScopeId);
            socketBoundary.fetches.mockClear();
            socketBoundary.emits.mockClear();
            await act(async () => {
                await readProductionCreateAction(createHook.getCurrent())({ initialMessage: 'skip' });
            });
            expect(socketBoundary.emits).not.toHaveBeenCalled();
            expect(modalBoundary.alert).toHaveBeenCalledWith('common.error', 'newSession.noMachineSelected');
            expect(observabilityBoundary.capture).not.toHaveBeenCalled();
        } finally {
            await createHook.unmount().catch(() => undefined);
        }
    });
});
