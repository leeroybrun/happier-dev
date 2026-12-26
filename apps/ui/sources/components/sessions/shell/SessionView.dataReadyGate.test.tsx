import * as React from 'react';
import { createReactNavigationNativeMock } from '@/dev/testkit/mocks/reactNavigation';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import 'fake-indexeddb/auto';
import type { ComposerAttachmentDraftV1 } from '@happier-dev/protocol/runtime/input/composerAttachmentV1';
import { PluginProjectedActionV2Schema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { DEFAULT_SESSION_CAPABILITIES } from '@happier-dev/protocol/features/payload/capabilities/sessionCapabilities';

import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { pressTestInstanceAsync, renderScreen as renderCanonicalScreen } from '@/dev/testkit/render/renderScreen';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { createPlainSessionByIdResponseFixture, createSessionFixture, createSessionAccessFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createReactNativeWebMock } from '@/dev/testkit/mocks/reactNative';
import { createExpoRouterMock } from '@/dev/testkit/mocks/router';
import { installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createTextModuleMock } from '@/dev/testkit/mocks/text';
import { createUnistylesMock } from '@/dev/testkit/mocks/unistyles';
import type {
    PluginContributedActionController,
    PluginContributedActionDescriptor,
    PluginContributedActionOpenOutcome,
} from '@/components/plugins/actions/pluginContributedActionController';
import type { ComposerScopePluginPresentation } from '@/components/sessions/presentation/useComposerScopePluginPresentation';
import { localSettingsDefaults, type LocalSettings } from '@/sync/domains/settings/localSettings';
import { settingsDefaults, type Settings } from '@/sync/domains/settings/settings';
import type { EndpointConnectivityStatus } from '@/sync/store/domains/realtime';
import { MINIMUM_CLI_PENDING_QUEUE_V2_VERSION } from '@/utils/system/versionUtils';

import { installSessionShellCommonModuleMocks } from './sessionShellTestHelpers';


(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const daemonMergedProjectionState = vi.hoisted(() => ({
    value: {
        inputs: null as unknown,
        phase: 'idle' as string,
    },
}));
const composerChipFactorySpy = vi.hoisted(() => vi.fn());
const currentSessionPresentationPropsSpy = vi.hoisted(() => vi.fn());
const pluginSurfaceHostPropsSpy = vi.hoisted(() => vi.fn());
const agentInputPropsSpy = vi.hoisted(() => vi.fn());
const machinePluginStructuredMessageActionExecuteMock = vi.hoisted(() => vi.fn());
const outboundPendingAck = vi.hoisted(() => vi.fn<(payload: unknown) => Promise<unknown>>());
const composerScopePluginPresentationSpy = vi.hoisted(() => vi.fn());
const composerScopePluginPresentationState = vi.hoisted(() => ({ value: null as ComposerScopePluginPresentation | null }));

// A bundler-only platform require that Node's loader cannot resolve in this run.
vi.mock('@/components/ui/code/editor/CodeEditor', () => ({ CodeEditor: () => null }));
vi.mock('@/agents/backendCatalog/getResolvedBackendCatalogEntries', () => ({
    getResolvedBackendCatalogEntries: () => [],
}));
vi.mock('@/agents/backendCatalog/useDaemonMergedProjectionInputs', () => ({
    // The fixtures below publish only the facts each test exercises; the projection shape's other maps are empty.
    useDaemonMergedProjectionInputs: () => {
        const state = daemonMergedProjectionState.value as { inputs: Record<string, unknown> | null; phase: string };
        return state.inputs
            ? { ...state, inputs: { mergedProviderProjectionById: {}, mergedBackendProjectionById: {}, connectedAccountProjection: null, ...state.inputs } }
            : state;
    },
    // Inert chrome reads the same fixture through the cache owner's summary.
    useDaemonMergedProjectionSummary: () => {
        const state = daemonMergedProjectionState.value as { inputs: Record<string, unknown> | null; phase: string };
        return state.inputs
            ? { inputs: { mergedProviderProjectionById: {}, mergedBackendProjectionById: {}, agentDeclarationsById: null, ...state.inputs }, current: state.phase === 'ready' }
            : { inputs: null, current: false };
    },
}));
vi.mock('@/components/plugins/actions/pluginContributedActionComposerChips', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/components/plugins/actions/pluginContributedActionComposerChips')>(),
    createPluginContributedActionComposerChips: (input: unknown) => {
        composerChipFactorySpy(input);
        return [];
    },
}));
vi.mock('@/components/sessions/presentation/CurrentSessionPresentationSurface', () => ({
    CurrentSessionPresentationSurface: (props: Record<string, unknown>) => {
        currentSessionPresentationPropsSpy(props);
        const renderComposerRegion = props.renderComposerRegion;
        const regions = Array.isArray(props.composerRegions)
            ? props.composerRegions.filter((region): region is Record<string, unknown> => (
                region !== null && typeof region === 'object'
            ))
            : [];
        const mountedRegions = typeof renderComposerRegion === 'function'
            ? regions
                .filter((region) => region.definition
                    && typeof region.definition === 'object'
                    && (region.definition as Record<string, unknown>).placement === props.placement)
                .map((region) => renderComposerRegion(region))
            : [];
        return React.createElement(
            React.Fragment,
            null,
            ...mountedRegions,
            React.createElement('CurrentSessionPresentationSurface', props),
        );
    },
}));
vi.mock('@/components/plugins/surfaces/PluginSurfaceHost', () => ({
    PluginSurfaceHost: (props: Record<string, unknown>) => {
        pluginSurfaceHostPropsSpy(props);
        return React.createElement('PluginSurfaceHost', props);
    },
}));
vi.mock('@/components/sessions/presentation/useComposerScopePluginPresentation', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/components/sessions/presentation/useComposerScopePluginPresentation')>();
    return {
        ...actual,
        useComposerScopePluginPresentation: (
            params: Parameters<typeof actual.useComposerScopePluginPresentation>[0],
        ) => {
            composerScopePluginPresentationSpy(params);
            return composerScopePluginPresentationState.value
                ?? actual.useComposerScopePluginPresentation(params);
        },
    };
});

// Some deps resolve `react-native-reanimated` into ESM entrypoints that use extensionless imports
// (not Node-safe). Stub both the package id and its resolved module entrypoint.
vi.mock('react-native-reanimated', async () => {
    const { createReanimatedModuleMock } = await import('@/dev/testkit/mocks/reanimated');
    return createReanimatedModuleMock();
});
vi.mock('react-native-reanimated/lib/module', async () => {
    const { createReanimatedModuleMock } = await import('@/dev/testkit/mocks/reanimated');
    return createReanimatedModuleMock();
});
vi.mock('react-native-reanimated/lib/module/index.js', async () => {
    const { createReanimatedModuleMock } = await import('@/dev/testkit/mocks/reanimated');
    return createReanimatedModuleMock();
});
vi.mock('react-native-reanimated/lib/module/index', async () => {
    const { createReanimatedModuleMock } = await import('@/dev/testkit/mocks/reanimated');
    return createReanimatedModuleMock();
});

const gestureHandlerState = vi.hoisted(() => ({
    gestures: [] as Array<{
        kind: string;
        config: Record<string, unknown>;
        handlers: {
            onEnd?: (event: { translationY: number; velocityY: number }) => void;
        };
    }>,
}));
const chatListPropsSpy = vi.hoisted(() => vi.fn());
const deviceTypeState = vi.hoisted(() => ({
    value: 'tablet' as 'phone' | 'tablet' | 'desktop',
}));
const safeAreaState = vi.hoisted(() => ({
    bottom: 0,
}));

vi.mock('react-native-gesture-handler', () => {
    function createGesture(kind: string) {
        const gesture = {
            kind,
            config: {} as Record<string, unknown>,
            handlers: {} as {
                onEnd?: (event: { translationY: number; velocityY: number }) => void;
            },
            minDistance(value: number) {
                gesture.config.minDistance = value;
                return gesture;
            },
            activeOffsetY(value: readonly [number, number]) {
                gesture.config.activeOffsetY = value;
                return gesture;
            },
            onEnd(handler: (event: { translationY: number; velocityY: number }) => void) {
                gesture.handlers.onEnd = handler;
                return gesture;
            },
        };
        gestureHandlerState.gestures.push(gesture);
        return gesture;
    }

    return {
        Gesture: {
            Pan: () => createGesture('pan'),
        },
        GestureDetector: (props: Record<string, unknown> & { children?: React.ReactNode }) =>
            React.createElement('GestureDetector', props, props.children),
    };
});

vi.mock('react-native-worklets', () => ({
    scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));

const themeColors = {
    text: '#000',
    textSecondary: '#666',
    textLink: '#00f',
    surface: '#fff',
    surfaceHigh: '#f5f5f5',
    surfaceSelected: '#eef4ff',
    divider: '#ddd',
    border: '#ddd',
    indigo: '#5856D6',
    radio: { active: '#007AFF' },
    accent: {
        blue: '#007AFF',
        green: '#34C759',
        orange: '#FF9500',
        yellow: '#FFCC00',
        red: '#FF3B30',
        indigo: '#5856D6',
        purple: '#AF52DE',
    },
    modal: { border: '#ddd' },
    input: { background: '#f5f5f5' },
    header: { tint: '#000' },
    status: { error: '#f00' },
    shadow: { color: '#000', opacity: 0.2 },
} as const;

const routerPushSpy = vi.fn();
let endpointConnectivityStatus: EndpointConnectivityStatus = 'online';
let isDataReadyState = false;
let isSessionDraftsReadyState = true;
let syncErrorState: {
    message: string;
    retryable: boolean;
    kind: 'auth' | 'config' | 'network' | 'server' | 'unknown';
    at: number;
    serverId?: string;
} | null = null;
let sessionState: any = {
    id: 's1',
    seq: 1,
    presence: 'online',
    active: true,
    accessLevel: 'edit',
    // The composer target reads write access from the canonical effective-access capabilities, not
    // from `accessLevel`; a fixture without them renders a read-only composer.
    access: createSessionAccessFixture('edit'),
    metadata: { machineId: 'm1', flavor: 'codex', version: '0.0.0', path: '/tmp', homeDir: '/tmp' },
    agentState: {},
};
const profileState = {
    id: 'prof_1',
    timestamp: 0,
    firstName: null,
    lastName: null,
    username: null,
    avatar: null,
    linkedProviders: [],
    connectedServices: [],
    connectedServicesV2: [],
    connectedServiceCredentialRevisionsV1: [],
};

installSessionShellCommonModuleMocks({
    reactNative: async () =>
        createReactNativeWebMock({
            View: 'View',
            Text: 'Text',
            Pressable: 'Pressable',
            ActivityIndicator: 'ActivityIndicator',
            Platform: {
                OS: 'web',
                select: (spec: Record<string, unknown>) =>
                    spec && Object.prototype.hasOwnProperty.call(spec, 'web')
                        ? (spec as any).web
                        : (spec as any).default,
            },
            useWindowDimensions: () => ({ width: 1200, height: 800 }),
        }),
    unistyles: async () =>
        createUnistylesMock({
            theme: themeColors,
            runtime: {
                hairlineWidth: 1,
            },
        }),
    text: async () =>
        createTextModuleMock({
            translate: (key: string) => key,
        }),
    router: async () =>
        createExpoRouterMock({
            pathname: '/session/s1',
            router: {
                push: routerPushSpy,
                back: vi.fn(),
                replace: vi.fn(),
                setParams: vi.fn(),
            },
        }).module,
    storage: async importOriginal => importOriginal(),
});

vi.mock('react-native-safe-area-context', async () => ({
    ...(await (await import('@/dev/testkit/mocks/safeAreaContext')).createSafeAreaContextMock()),
    // Native startup metrics may be unavailable; React Navigation still imports this SDK export.
    initialWindowMetrics: null,
    useSafeAreaInsets: () => ({ top: 0, bottom: safeAreaState.bottom, left: 0, right: 0 }),
}));
vi.mock('expo-router/build/react-navigation/native/index', () => ({
    ...createReactNavigationNativeMock(),
    useFocusEffect: () => {},
    useIsFocused: () => true,
}));

vi.mock('@/components/sessions/shell/view/SessionPaneHeader', () => ({
    SessionPaneHeader: (props: any) => React.createElement(
        React.Fragment,
        null,
        React.createElement('Text', { testID: 'session-header-title' }, props.title ?? ''),
        props.rightElement ?? null,
    ),
}));
vi.mock('@/components/sessions/transcript/AgentContentView', () => ({
    AgentContentView: (props: any) => React.createElement('AgentContentView', props, props.input ?? null),
}));
vi.mock('@/components/appShell/panes/AppPaneScopeHost', () => ({
    AppPaneScopeHost: (props: any) => React.createElement('AppPaneScopeHost', props, props.main ?? null),
}));
vi.mock('@/components/sessions/agentInput', () => ({
    AgentInput: (props: Record<string, unknown>) => {
        agentInputPropsSpy(props);
        return React.createElement('View', { testID: 'session-composer-input' });
    },
}));
vi.mock('@/components/sessions/actions/SessionHeaderActionMenu', () => ({
    SessionHeaderActionMenu: () => React.createElement('View', { testID: 'session-header-action-menu-trigger' }),
}));
vi.mock('@/components/sessions/transcript/ChatList', () => ({
    ChatList: (props: any) => {
        chatListPropsSpy(props);
        return React.createElement('ChatList', props);
    },
}));
vi.mock('@/components/sessions/pending/PendingMessagesDragReorderList', () => ({
    PendingMessagesDragReorderList: () => null,
}));
vi.mock('@/components/ui/empty/EmptyMessages', () => ({
    EmptyMessages: () => null,
}));
vi.mock('@/components/ui/forms/Deferred', () => ({
    Deferred: (props: any) => React.createElement(React.Fragment, null, props.children),
}));

vi.mock('@/components/sessions/attachments/AttachmentFilePicker', () => ({
    AttachmentFilePicker: () => null,
}));

vi.mock('@/utils/platform/responsive', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/utils/platform/responsive')>(),
    getDeviceType: () => 'tablet',
    useDeviceType: () => deviceTypeState.value,
    useHeaderHeight: () => 0,
    useIsLandscape: () => false,
    useIsTablet: () => true,
}));
vi.mock('@/components/sessions/model/resolveSessionMachineReachability', () => ({
    resolveSessionMachineReachability: () => true,
}));
vi.mock(
    '@/components/sessions/model/useSessionMachineReachability',
    async (importOriginal) => {
        const {
            createReachableSessionMachineReachability,
            createSessionMachineReachabilityModuleMock,
        } = await import('@/dev/testkit/mocks/sessionMachineReachability');
        return createSessionMachineReachabilityModuleMock({
            importOriginal,
            overrides: {
                useSessionMachineReachability: createReachableSessionMachineReachability,
                useSessionReachableMachineTarget: () => ({ machineId: 'm1', basePath: '/tmp' }),
            },
        });
    },
);

vi.mock('@/components/sessions/panes/url/useSessionPaneUrlSync', () => ({
    useSessionPaneUrlSync: () => {},
}));



// Draft custody and Agent delivery policy remain real beneath the external transport.
vi.doUnmock('@/sync/domains/state/storage');
vi.doUnmock('@/hooks/session/useDraft');
vi.doUnmock('@/agents/registry/registryUiBehavior');
installDisconnectedServerSocketBoundary(socket => {
    vi.mocked(socket.connect).mockImplementation(() => {
        socket.connected = true;
        for (const listener of socket.listeners('connect')) listener();
        return socket;
    });
    vi.spyOn(socket, 'emitWithAck').mockImplementation(async () => {
        return { v: 1, ok: true, admittedSessionIds: [] };
    });
});
const { resetSessionDraftValueCachesForTests, writeSessionDraftValue } = await import('@/dev/testkit/sessionDraftRepositoryTestkit');
const { applyComposerPresentationTransaction, createComposerPresentationHostHandlers, readComposerPresentationSnapshot } = await import('@/components/sessions/presentation/sessionComposerPresentationTargets');
const { storage: canonicalStorage } = await import('@/sync/domains/state/storage');
const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
let account: Awaited<ReturnType<typeof restoreServerAccountForTest>>;
let previousStorage: ReturnType<typeof canonicalStorage.getState>;
let foregroundDraftRead: ReturnType<typeof createDeferred<void>> | null = null;
let foregroundDraftReadStarted = false;
let accountDraftListRead: ReturnType<typeof createDeferred<void>>;

/** Daemon projection inputs as the canonical adapter publishes them (selection facts, UI projection). */
async function publishedDaemonInputs(raw: Readonly<{ pluginProjectionV2: unknown; composerSurfaceCatalog?: readonly unknown[] }>) {
    const { publishDaemonMergedProjectionInputs } = await import('@/agents/backendCatalog/daemonContributionRegistryProjectionAdapters');
    return { ...publishDaemonMergedProjectionInputs({
        projection: raw.pluginProjectionV2 as Parameters<typeof publishDaemonMergedProjectionInputs>[0]['projection'],
        composerSurfaceCatalog: raw.composerSurfaceCatalog as Parameters<typeof publishDaemonMergedProjectionInputs>[0]['composerSurfaceCatalog'],
    }) };
}

async function renderScreen(...args: Parameters<typeof renderCanonicalScreen>) {
    if (isSessionDraftsReadyState) accountDraftListRead.resolve();
    // Route acceptance and every narrow reader observe the SAME canonical store.
    if (sessionState) {
        canonicalStorage.getState().applySessions([createSessionFixture({
            ...sessionState,
            serverId: sessionState.serverId ?? account.home.id,
        })]);
    } else {
        canonicalStorage.setState({ sessions: {}, sessionListRowsByServerId: {}, sessionListIndexByServerId: {}, concurrentSessionListCacheByServerId: {} });
    }
    canonicalStorage.setState({ isDataReady: isDataReadyState, isSessionDraftsReady: isSessionDraftsReadyState });
    canonicalStorage.getState().applySettingsLocal({ sessionMessageSendMode: 'agent_queue' });
    canonicalStorage.getState().setEndpointConnectivity({
        status: endpointConnectivityStatus, reason: null, attempt: 0, nextRetryAt: null,
        lastConnectedAt: null, lastDisconnectedAt: null, lastErrorMessage: null,
    });
    const screen = await renderCanonicalScreen(<InjectedAuthProvider credentials={account.credentials}>{args[0]}</InjectedAuthProvider>, args[1]);
    // This fixture represents a new failure after mount, rather than one that
    // the successful Account bootstrap is legitimately about to supersede.
    if (syncErrorState) await act(async () => { canonicalStorage.getState().setSyncError(syncErrorState); });
    return screen;
}

let sendTargetSession: ReturnType<typeof createSessionFixture> | null = null;
beforeEach(async () => {
    foregroundDraftRead = null;
    sendTargetSession = null;
    foregroundDraftReadStarted = false;
    accountDraftListRead = createDeferred<void>();
    previousStorage = canonicalStorage.getState();
    await loadSyncSingletonForTests();
    account = await restoreServerAccountForTest({ serverUrl: 'https://server-a', accountId: 'account-1', request: async (url, init) => {
        const path = new URL(String(url)).pathname;
        if (path === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 1 });
        if (path === '/v1/account/encryption/currentness') return Response.json(createPlainAccountEncryptionCurrentnessFixture());
        if (path === '/v1/features' || path === '/v1/features/authenticated') return Response.json(createRootLayoutFeaturesResponse({
            features: { sessions: { drafts: { enabled: true } } },
            capabilities: { session: { ...DEFAULT_SESSION_CAPABILITIES, pendingInput: { protocolVersion: 4 } } },
        }));
        if (path === '/v2/account/settings') return Response.json({ content: { t: 'plain', v: {} }, version: 1 });
        if (path === '/v2/account/session-drafts/list') {
            await accountDraftListRead.promise;
            return Response.json({ items: [] });
        }
        if (path === '/v2/account/session-drafts/read') {
            foregroundDraftReadStarted = true;
            await foregroundDraftRead?.promise;
            return Response.json({ status: 'absent' });
        }
        if (path === '/v2/sessions/s1/pending') {
            if (init?.method === 'POST') return Response.json(await outboundPendingAck(JSON.parse(String(init.body))));
            return Response.json({ pending: [] });
        }
        if (path === '/v2/sessions/read-batch' && sendTargetSession) {
            // A Send first asks this Home where the Session runs.
            return Response.json({ results: [{ sessionId: 's1',
                detail: { status: 200, body: createPlainSessionByIdResponseFixture(sendTargetSession) } }] });
        }
        if (path === '/v1/sessions/s1/messages') return Response.json({ messages: [], hasMore: false, nextBeforeSeq: null });
        return new Response('{}', { status: 404 });
    } });
    // Establish the initial Settings response before tests make local edits.
    await vi.waitFor(() => expect(canonicalStorage.getState().settingsVersion).toBe(1));
});
afterEach(async () => {
    accountDraftListRead.resolve();
    await standardCleanup();
    const { scmStatusSync } = await import('@/scm/scmStatusSync');
    scmStatusSync.stop('s1', account.home.id);
    await account.dispose();
    canonicalStorage.setState(previousStorage, true);
});

const sessionViewModulePromise = import('./SessionView');
// Fixture collection owns cold module loading, not the behavior test's execution budget.
await sessionViewModulePromise;

async function waitForCurrentComposerAccount() {
    return vi.waitFor(() => {
        const presentation = composerScopePluginPresentationSpy.mock.lastCall?.[0] as
            Parameters<typeof import('@/components/sessions/presentation/useComposerScopePluginPresentation').useComposerScopePluginPresentation>[0] | undefined;
        expect(presentation?.accountLifetime?.isCurrent()).toBe(true);
        if (!presentation?.accountLifetime) throw new Error('Expected the current composer Account');
        return presentation.accountLifetime;
    });
}

function flattenStyle(style: unknown): Record<string, unknown> {
    if (Array.isArray(style)) {
        return Object.assign({}, ...style.map((entry) => flattenStyle(entry)));
    }
    if (style && typeof style === 'object') {
        return style as Record<string, unknown>;
    }
    return {};
}

const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');

describe('SessionView (data ready gating)', () => {
    beforeEach(async () => {
        isSessionDraftsReadyState = true;
        // The module and its dispatcher import each other, so replacing the whole module would leave the dispatcher the real call.
        vi.spyOn(await import('@/sync/ops/machineContributionRegistryProjection'), 'machinePluginStructuredMessageActionExecute')
            .mockImplementation(machinePluginStructuredMessageActionExecuteMock);
        const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
        await prepareSessionDraftPersistenceStorage();
    });

    it('keeps unrelated New Session settings local and refreshes resume eligibility for owner metadata and Account policy', async () => {
        const agents = await import('@happier-dev/agents');
        // Observe the real policy: repeating this work was the sampled render-path parse.
        const eligibility = vi.spyOn(agents, 'evaluateVendorResumeEligibility');
        const { resolveBackendTargetKeyV2 } = await import('@/agents/backendCatalog/backendTargetKeyV2');
        const { SessionView } = await sessionViewModulePromise;
        isDataReadyState = true;
        sessionState = createSessionFixture({
            id: 's1', serverId: account.home.id, active: false,
            metadata: { machineId: 'm1', path: '/tmp', host: 'localhost', homeDir: '/tmp', flavor: 'claude', claudeSessionId: 'resume-1' },
        });
        try {
            const screen = await renderScreen(<AppPaneProvider><SessionView id="s1" routeServerId={account.home.id} /></AppPaneProvider>);
            expect(screen.findAllHostsByTestId('session-composer-input')).toHaveLength(1);
            expect(canonicalStorage.getState().sessions.s1.active).toBe(false);
            const ownerMetadata = canonicalStorage.getState().sessions.s1.metadata;
            const ownerReads = () => eligibility.mock.calls.filter(([input]) => input.metadata === ownerMetadata).length;
            const initialReads = ownerReads();
            expect(initialReads).toBeGreaterThan(0);

            const lifetime = await waitForCurrentComposerAccount();
            // The initial pending read can still publish after credential binding.
            // Finish that real owner operation before measuring settings locality.
            await act(async () => {
                const { sync } = await import('@/sync/sync');
                await sync.fetchPendingMessages('s1', lifetime.scope);
            });
            const initialComposerRenders = agentInputPropsSpy.mock.calls.length;
            const { rememberLastNewSessionAgentPickerView, rememberLastUsedBackendSelection } = await import('@/sync/domains/state/newSessionTargetUiState');
            await act(async () => {
                rememberLastNewSessionAgentPickerView(lifetime.scope, { kind: 'favoriteModels' });
            });
            expect(agentInputPropsSpy.mock.calls.length).toBe(initialComposerRenders);
            await act(async () => {
                rememberLastUsedBackendSelection(lifetime.scope, { lastUsedBackendTarget: { kind: 'backend', backendId: 'codex' } });
            });
            expect(agentInputPropsSpy.mock.calls.length).toBe(initialComposerRenders);

            await screen.update(<InjectedAuthProvider credentials={account.credentials}><AppPaneProvider>
                <SessionView id="s1" routeServerId={account.home.id} chatBottomSpacing="none" />
            </AppPaneProvider></InjectedAuthProvider>);
            expect(screen.findByType(SessionView).props.chatBottomSpacing).toBe('none');
            expect(ownerReads()).toBe(initialReads);

            const targetKey = resolveBackendTargetKeyV2({ kind: 'backend', backendId: 'claude' });
            await act(async () => {
                canonicalStorage.getState().applySettingsLocal({ backendEnabledByTargetKey: { [targetKey]: false } });
            });
            expect(ownerReads()).toBeGreaterThan(initialReads);
            expect(canonicalStorage.getState().settings.backendEnabledByTargetKey).toEqual({ [targetKey]: false });
            const lastOwnerRead = eligibility.mock.calls.reduce((last, [input], index) => input.metadata === ownerMetadata ? index : last, -1);
            expect(eligibility.mock.results[lastOwnerRead].value).toMatchObject({ eligible: false });
            expect(screen.findAllHostsByTestId('session-composer-input')).toHaveLength(0);

            await act(async () => {
                canonicalStorage.getState().applySettingsLocal({ backendEnabledByTargetKey: {} });
            });
            expect(screen.findAllHostsByTestId('session-composer-input')).toHaveLength(1);

            await act(async () => {
                const current = canonicalStorage.getState().sessions.s1;
                canonicalStorage.getState().applySessions([{
                    ...current,
                    metadata: { ...current.metadata!, claudeSessionId: 'resume-2' },
                    metadataVersion: current.metadataVersion + 1,
                }]);
            });
            const changedMetadata = canonicalStorage.getState().sessions.s1.metadata;
            expect(changedMetadata?.claudeSessionId).toBe('resume-2');
            expect(eligibility.mock.calls.some(([input]) => input.metadata === changedMetadata)).toBe(true);
            expect(screen.findAllHostsByTestId('session-composer-input')).toHaveLength(1);
        } finally {
            eligibility.mockRestore();
        }
    });

    it('updates the mounted header when history supplies the first prompt title without a metadata change', async () => {
        isDataReadyState = true;
        sessionState = createSessionFixture({ id: 's1', serverId: account.home.id,
            metadata: { path: '/tmp', homeDir: '/home/test', host: 'devbox', machineId: 'm1', version: '1' },
        });
        const { SessionView } = await sessionViewModulePromise;
        const screen = await renderScreen(<AppPaneProvider><SessionView id="s1" routeServerId={account.home.id} /></AppPaneProvider>);
        expect(screen.findByTestId('session-header-title')?.props.children).toBe('tmp');
        const sessionBeforeHistory = canonicalStorage.getState().sessions.s1;
        await act(async () => { canonicalStorage.getState().applyMessages('s1', [{
            id: 'first-prompt', role: 'user', localId: null, createdAt: 1, isSidechain: false,
            content: { type: 'text', text: 'Plan the release' },
        }]); });
        expect(canonicalStorage.getState().sessions.s1).toBe(sessionBeforeHistory);
        expect(screen.findByTestId('session-header-title')?.props.children).toBe('Plan the release');
    });

    it.each([
        'encrypted_access_pending',
        'recipient_encryption_setup_required',
        'encrypted_access_needs_repair',
        'encrypted_content_unavailable',
    ] as const)('settles %s without exposing the composer or transcript', async (availability) => {
        sessionState = {
            ...sessionState,
            encryptionMode: 'e2ee',
            encryptedContentAvailability: availability,
        };
        const { SessionView } = await sessionViewModulePromise;
        const screen = await renderScreen(
            <AppPaneProvider>
                {/* The mobile cockpit reaches every Session surface through this same override
                    slot, so a blocked Session must settle ahead of it rather than beside it. */}
                <SessionView routeServerId={account.home.id}
                    id="s1"
                    contentOverride={React.createElement('View', { testID: 'session-sensitive-override' })}
                />
            </AppPaneProvider>,
        );

        expect(screen.findAllByTestId('session-composer-input')).toHaveLength(0);
        expect(screen.findAllHostsByTestId('session-content-unavailable')).toHaveLength(1);
        expect(screen.findAllByTestId('session-header-action-menu-trigger')).toHaveLength(0);
        expect(screen.findAllByTestId('session-encrypted-locked-restore')).toHaveLength(0);
        expect(screen.findAllByTestId('session-sensitive-override')).toHaveLength(0);
        expect(chatListPropsSpy).not.toHaveBeenCalled();
    });

    it.each([true, false])('does not let a cached Session override explicit access denial (cached: %s)', async (cached) => {
        sessionState = cached ? sessionState : null;
        const { SessionView } = await sessionViewModulePromise;
        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id}
                    id="s1"
                    routeHydrationState={{ kind: 'missing', sessionId: 's1', cause: 'forbidden' }}
                    contentOverride={React.createElement('View', { testID: 'session-sensitive-override' })}
                />
            </AppPaneProvider>,
        );

        expect(screen.findAllHostsByTestId('session-access-denied')).toHaveLength(1);
        expect(screen.findAllByTestId('session-sensitive-override')).toHaveLength(0);
        expect(screen.findAllByTestId('session-header-action-menu-trigger')).toHaveLength(0);
        expect(screen.findAllByTestId('session-content-unavailable')).toHaveLength(0);
        expect(screen.getTextContent()).not.toContain('errors.sessionDeleted');
    });

    afterEach(async () => {
        await standardCleanup();
        routerPushSpy.mockClear();
        endpointConnectivityStatus = 'online';
        syncErrorState = null;
        isDataReadyState = false;
        daemonMergedProjectionState.value = { inputs: null, phase: 'idle' };
        sessionState = {
            id: 's1',
            seq: 1,
            presence: 'online',
            active: true,
            accessLevel: 'edit',
            access: createSessionAccessFixture('edit'),
            metadata: { machineId: 'm1', flavor: 'codex', version: '0.0.0', path: '/tmp', homeDir: '/tmp' },
            agentState: {},
        };
        gestureHandlerState.gestures = [];
        deviceTypeState.value = 'tablet';
        safeAreaState.bottom = 0;
        resetSessionDraftValueCachesForTests();
        chatListPropsSpy.mockReset();
        composerChipFactorySpy.mockReset();
        currentSessionPresentationPropsSpy.mockReset();
        pluginSurfaceHostPropsSpy.mockReset();
        agentInputPropsSpy.mockReset();
        machinePluginStructuredMessageActionExecuteMock.mockReset();
        outboundPendingAck.mockReset();
        composerScopePluginPresentationSpy.mockReset();
        composerScopePluginPresentationState.value = null;
    });

    it('renders the session shell when the session exists even if global data readiness is false', async () => {
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" />
            </AppPaneProvider>,
        );

        expect(screen.findAllByTestId('session-composer-input')).toHaveLength(1);
        expect(screen.findAllByTestId('session-header-action-menu-trigger')).toHaveLength(1);
    });

    it('admits composer custody after its exact draft read while Account draft readiness stays pending', async () => {
        const { SessionView } = await sessionViewModulePromise;
        isDataReadyState = true;
        isSessionDraftsReadyState = false;
        const readHeld = createDeferred<void>();
        foregroundDraftRead = readHeld;
        try {
            const screen = await renderScreen(<AppPaneProvider><SessionView routeServerId={account.home.id} id="s1" /></AppPaneProvider>);
            await vi.waitFor(() => expect(foregroundDraftReadStarted).toBe(true));
            // Only the editor waits for its draft: the Session's header and transcript show at once.
            expect(screen.findAllByTestId('session-header-action-menu-trigger')).toHaveLength(1);
            expect(screen.findAllByTestId('session-composer-input')).toHaveLength(0);
            const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
            const { sync } = await import('@/sync/sync');
            const lifetime = captureActiveServerAccountScopeLifetime();
            expect(lifetime?.isCurrent()).toBe(true);
            await act(async () => {
                readHeld.resolve();
                await sync.prepareSessionDraftSurface(lifetime!, [{ kind: 'session', sessionId: 's1' }]);
            });
            await vi.waitFor(() => expect(screen.findAllByTestId('session-composer-input')).toHaveLength(1));
            expect(canonicalStorage.getState().isSessionDraftsReady).toBe(false);
        } finally {
            readHeld.resolve();
        }
    });

    it('projects decorations and edit locks through the mounted session AgentInput', async () => {
        const { SessionView } = await sessionViewModulePromise;

        await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" />
            </AppPaneProvider>,
        );

        const ref = { kind: 'session' as const, sessionId: 's1' };
        await waitForCurrentComposerAccount();
        const snapshot = readComposerPresentationSnapshot(ref);
        expect(snapshot).not.toBeNull();
        if (!snapshot) throw new Error('expected mounted session composer target');
        const handlers = createComposerPresentationHostHandlers({
            owner: {
                identity: { pluginId: 'acme.fixture', localId: 'composer-tools' },
                occurrenceId: 'generation-1',
                surfaceInstanceKey: 'mounted-1',
            },
        });
        const request = (method: 'setComposerDecorations' | 'acquireComposerInputLock', payload: unknown) => ({
            version: 1,
            requestId: `request:${method}`,
            surface: {
                pluginId: 'acme.fixture',
                contributionId: 'composer-tools',
                surfaceId: 'composer-tools:mounted',
                placement: 'composerSurface',
                platform: 'web',
                channel: 'internal',
                resourceScope: [],
                diagnostics: [],
            },
            method,
            payload,
        }) as never;

        await act(async () => {
            expect(handlers.setComposerDecorations!(request('setComposerDecorations', {
                ref,
                key: 'analysis',
                decorations: {
                    revision: snapshot.revision,
                    ranges: [{ range: { start: 0, end: 0 }, treatment: 'highlight' }],
                },
            }))).toEqual({ status: 'set' });
        });
        let agentInputProps = agentInputPropsSpy.mock.lastCall?.[0] as Readonly<{
            composerDecorations?: readonly Readonly<{ key: string }>[];
            composerInputLock?: unknown;
            disabled?: boolean;
            isSendDisabled?: boolean;
        }>;
        await vi.waitFor(() => {
            agentInputProps = agentInputPropsSpy.mock.lastCall?.[0] as typeof agentInputProps;
            expect(agentInputProps.composerDecorations).toEqual([
                expect.objectContaining({ key: 'analysis' }),
            ]);
        });

        await act(async () => {
            expect(handlers.acquireComposerInputLock!(request('acquireComposerInputLock', {
                subscriptionId: 'lock-1',
                ref,
                request: { reason: 'Review required', mode: 'editAndSubmit' },
            }))).toBeNull();
        });
        await vi.waitFor(() => {
            agentInputProps = agentInputPropsSpy.mock.lastCall?.[0] as typeof agentInputProps;
            expect(agentInputProps.composerInputLock).toEqual({
                mode: 'editAndSubmit',
                reasons: ['Review required'],
            });
        });
        expect(agentInputProps.disabled).toBe(true);
        expect(agentInputProps.isSendDisabled).toBe(true);
        expect(readComposerPresentationSnapshot(ref)?.state).toMatchObject({
            editable: false,
            submittable: false,
            inputLock: { mode: 'editAndSubmit', reasons: ['Review required'] },
        });

        await act(async () => {
            handlers.dispose();
        });
        agentInputProps = agentInputPropsSpy.mock.lastCall?.[0] as typeof agentInputProps;
        expect(agentInputProps.composerDecorations).toEqual([]);
        expect(agentInputProps.composerInputLock).toBeNull();
    });

    it('projects the mounted action-bar layout through the Session Composer snapshot', async () => {
        const { SessionView } = await sessionViewModulePromise;

        await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" />
            </AppPaneProvider>,
        );

        const composerRef = { kind: 'session' as const, sessionId: 's1' };
        const inputProps = agentInputPropsSpy.mock.lastCall?.[0] as Readonly<{
            onComposerActionBarLayoutChange?: (layout: 'wrap' | 'scroll' | 'collapsed') => void;
        }>;
        expect(readComposerPresentationSnapshot(composerRef)?.layout).toBe('wrap');
        expect(inputProps.onComposerActionBarLayoutChange).toEqual(expect.any(Function));

        inputProps.onComposerActionBarLayoutChange?.('scroll');
        expect(readComposerPresentationSnapshot(composerRef)?.layout).toBe('scroll');

        inputProps.onComposerActionBarLayoutChange?.('collapsed');
        expect(readComposerPresentationSnapshot(composerRef)?.layout).toBe('collapsed');
    });

    it('consumes the shared Composer presentation for existing-Session controls and regions', async () => {
        const sharedChip: ComposerScopePluginPresentation['extraActionChips'][number] = {
            key: 'shared-composer-control',
            render: () => null,
        };
        const sharedRegions: ComposerScopePluginPresentation['composerRegions'] = [{
            id: 'acme.compose/before',
            pluginId: 'acme.compose',
            identity: { pluginId: 'acme.compose', localId: 'before' },
            occurrenceId: 'compose-generation-a',
            definition: {
                id: 'before',
                placement: 'beforeComposer',
                renderer: { renderer: 'compose-region' },
            },
        }, {
            id: 'acme.compose/after',
            pluginId: 'acme.compose',
            identity: { pluginId: 'acme.compose', localId: 'after' },
            occurrenceId: 'compose-generation-a',
            definition: {
                id: 'after',
                placement: 'afterComposer',
                renderer: { renderer: 'compose-region' },
            },
        }];
        const sharedPresentation: ComposerScopePluginPresentation = {
            attachmentEntriesById: null,
            localizePluginText: () => '',
            actionController: {
                list: () => [],
                listSlashCommands: () => [],
                open: async () => ({ kind: 'stale', reason: 'host_retired' }),
                isReferenceAvailable: () => false,
                isSessionReferenceAvailable: () => false,
                invokeReference: async () => ({ kind: 'stale', reason: 'host_retired' }),
                openSessionReference: async () => ({ kind: 'stale', reason: 'host_retired' }),
            },
            composerRegions: sharedRegions,
            getCurrentActionSnapshot: () => null,
            scopeSignal: new AbortController().signal,
            renderComposerRegion: (region) => React.createElement('SharedComposerRegion', {
                testID: `shared-composer-region:${region.id}`,
            }),
            extraActionChips: [sharedChip],
            beforeComposer: null,
            afterComposer: null,
            statusRegions: [],
            renderAttachmentSurface: () => undefined,
            resolveAttachmentInteraction: () => undefined,
        };
        composerScopePluginPresentationState.value = sharedPresentation;
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" />
            </AppPaneProvider>,
        );

        expect(composerScopePluginPresentationSpy).toHaveBeenCalledWith(expect.objectContaining({
            composer: { kind: 'session', sessionId: 's1' },
            physicalTarget: { kind: 'session', sessionId: 's1' },
            resourceContext: { kind: 'session', sessionId: 's1' },
            attachmentsEnabled: true,
            includeSessionActions: true,
            isScopeCurrent: expect.any(Function),
        }));
        expect(agentInputPropsSpy).toHaveBeenCalledWith(expect.objectContaining({
            extraActionChips: expect.arrayContaining([sharedChip]),
        }));
        expect(screen.findByTestId('shared-composer-region:acme.compose/before')).toBeTruthy();
        expect(screen.findByTestId('shared-composer-region:acme.compose/after')).toBeTruthy();
    });

    it('projects admitted composer controls and before/after regions from the one current daemon snapshot', async () => {
        daemonMergedProjectionState.value = {
            phase: 'ready',
            inputs: await publishedDaemonInputs({
                pluginProjectionV2: {
                    v: 2,
                    generation: 7,
                    installedPackagesById: {},
                    agentsById: {},
                    actionsById: {},
                    resourcesById: {},
                    settingsById: {},
                    familiesById: {
                        composerControls: {
                            family: 'composerControls',
                            entriesById: {
                                'acme.compose/launch': {
                                    id: 'acme.compose/launch',
                                    pluginId: 'acme.compose',
                                    identity: { pluginId: 'acme.compose', localId: 'launch' },
                                    occurrenceId: 'compose-generation-a',
                                    definition: {
                                        id: 'launch',
                                        label: 'Launch compose helper',
                                        icon: 'sparkles',
                                        interaction: {
                                            kind: 'action',
                                            action: 'launch-action',
                                        },
                                    },
                                },
                            },
                        },
                        composerRegions: {
                            family: 'composerRegions',
                            entriesById: {
                                'acme.compose/before': {
                                    id: 'acme.compose/before',
                                    pluginId: 'acme.compose',
                                    identity: { pluginId: 'acme.compose', localId: 'before' },
                                    occurrenceId: 'compose-generation-a',
                                    definition: {
                                        id: 'before',
                                        placement: 'beforeComposer',
                                        renderer: [{ pluginId: 'acme.compose', localId: 'before-renderer' }],
                                    },
                                },
                                'acme.compose/after': {
                                    id: 'acme.compose/after',
                                    pluginId: 'acme.compose',
                                    identity: { pluginId: 'acme.compose', localId: 'after' },
                                    occurrenceId: 'compose-generation-a',
                                    definition: {
                                        id: 'after',
                                        placement: 'afterComposer',
                                        renderer: [{ pluginId: 'acme.compose', localId: 'after-renderer' }],
                                    },
                                },
                            },
                        },
                    },
                    diagnostics: [],
                },
                composerSurfaceCatalog: [],
            }),
        };
        const { SessionView } = await sessionViewModulePromise;

        await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" />
            </AppPaneProvider>,
        );

        expect(composerChipFactorySpy).toHaveBeenCalledWith(expect.objectContaining({
            composerControls: [expect.objectContaining({ id: 'acme.compose/launch' })],
            composerControlHost: expect.objectContaining({
                scope: 'session',
                isCurrent: expect.any(Function),
            }),
        }));
        expect(currentSessionPresentationPropsSpy).toHaveBeenCalledWith(expect.objectContaining({
            placement: 'beforeComposer',
            // SessionView forwards the single normalized region projection;
            // CurrentSessionPresentationSurface remains the physical-slot owner.
            composerRegions: expect.arrayContaining([
                expect.objectContaining({ id: 'acme.compose/before' }),
                expect.objectContaining({ id: 'acme.compose/after' }),
            ]),
            renderComposerRegion: expect.any(Function),
        }));
        expect(currentSessionPresentationPropsSpy).toHaveBeenCalledWith(expect.objectContaining({
            placement: 'afterComposer',
            composerRegions: expect.arrayContaining([
                expect.objectContaining({ id: 'acme.compose/before' }),
                expect.objectContaining({ id: 'acme.compose/after' }),
            ]),
            renderComposerRegion: expect.any(Function),
        }));
        expect(agentInputPropsSpy).toHaveBeenCalled();
        expect(pluginSurfaceHostPropsSpy).not.toHaveBeenCalled();
    });

    it('reads the current Composer presentation snapshot at semantic Action click time', async () => {
        const projectedAction = PluginProjectedActionV2Schema.parse({
            id: 'refresh-context', pluginId: 'acme.compose', occurrenceId: 'compose-generation-7',
            title: 'Refresh context', scopes: ['session'], surfaces: ['ui'],
            execution: { target: 'daemon' }, placementBindings: ['composer.primary'],
            inputHints: { fields: [] }, priority: 0, dangerLevel: 'safe', available: true,
        });
        daemonMergedProjectionState.value = {
            phase: 'ready',
            inputs: {
                pluginProjectionById: {
                    'acme.compose': {
                        pluginId: 'acme.compose',
                        title: 'Compose',
                        description: null,
                        version: '1.0.0',
                        enabled: true,
                        generation: 7,
                        generationLabel: '7',
                        status: null,
                        provenance: null,
                        diagnostics: [],
                        resources: [],
                        editableSettingsGroups: [],
                        actions: [{
                            id: 'refresh-context',
                            occurrenceId: projectedAction.occurrenceId,
                            title: 'Refresh context',
                            description: null,
                            icon: null,
                            scopes: ['session'],
                            surfaces: ['ui'],
                            placementBindings: ['composer.primary'],
                            inputSchema: null,
                            inputHints: { fields: [] },
                            slash: null,
                            priority: null,
                            dangerLevel: 'safe',
                            confirmation: null,
                            available: true,
                        }],
                    },
                },
                pluginProjectionV2: {
                    v: 2,
                    generation: 7,
                    installedPackagesById: {},
                    agentsById: {},
                    actionsById: { 'acme.compose/refresh-context': projectedAction },
                    resourcesById: {},
                    settingsById: {},
                    familiesById: {},
                    diagnostics: [],
                },
                composerSurfaceCatalog: [],
            },
        };
        machinePluginStructuredMessageActionExecuteMock.mockResolvedValue({
            supported: true,
            result: { ok: true, result: { refreshed: true } },
        });
        const { SessionView } = await sessionViewModulePromise;

        await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" />
            </AppPaneProvider>,
        );

        await waitForCurrentComposerAccount();
        const controller = composerChipFactorySpy.mock.calls
            .map(([input]) => (input as { controller?: PluginContributedActionController }).controller)
            .reverse()
            .find((candidate): candidate is PluginContributedActionController => candidate !== undefined);
        if (!controller) throw new Error('expected the Composer Action controller');
        const [action] = controller.list({ placement: 'composer.primary', scope: 'session' });
        if (!action) throw new Error('expected the semantic Composer Action');

        const composerRef = { kind: 'session' as const, sessionId: 's1' };
        const initial = readComposerPresentationSnapshot(composerRef);
        if (!initial) throw new Error('expected the mounted Composer snapshot');
        expect(applyComposerPresentationTransaction({
            ref: composerRef,
            transaction: {
                expectedRevision: initial.revision,
                operations: [{ kind: 'text.set', text: 'updated before action click' }],
            },
        })).toEqual({ status: 'applied', revision: initial.revision + 1 });

        const outcome = await controller.open(action);
        expect(outcome).toMatchObject({ kind: 'direct', outcome: { ok: true } });

        expect(machinePluginStructuredMessageActionExecuteMock).toHaveBeenCalledWith('m1', expect.objectContaining({
            qualifiedActionId: 'acme.compose/refresh-context',
            invocation: {
                kind: 'hostPresentedComposer',
                currentComposerIntent: {
                    composer: composerRef,
                    revision: initial.revision + 1,
                },
            },
        }));
    });

    it('serializes direct contributed Actions and sends through the Session composer reservation', async () => {
        const { Modal } = await import('@/modal');
        const projectedAction = PluginProjectedActionV2Schema.parse({
            id: 'refresh-context', pluginId: 'acme.compose', occurrenceId: 'compose-generation-7',
            title: 'Refresh context', scopes: ['session'], surfaces: ['ui'],
            execution: { target: 'daemon' }, placementBindings: ['composer.primary'],
            inputHints: { fields: [] }, priority: 0, dangerLevel: 'safe', available: true,
        });
        sessionState = {
            ...sessionState,
            pendingVersion: 2,
            agentStateVersion: 1,
            encryptionMode: 'plain',
            metadata: { ...sessionState.metadata, version: MINIMUM_CLI_PENDING_QUEUE_V2_VERSION },
        };
        sendTargetSession = createSessionFixture({ ...sessionState, serverId: account.home.id });
        daemonMergedProjectionState.value = {
            phase: 'ready',
            inputs: {
                pluginProjectionById: {
                    'acme.compose': {
                        pluginId: 'acme.compose',
                        title: 'Compose',
                        description: null,
                        version: '1.0.0',
                        enabled: true,
                        generation: 7,
                        generationLabel: '7',
                        status: null,
                        provenance: null,
                        diagnostics: [],
                        resources: [],
                        editableSettingsGroups: [],
                        actions: [{
                            id: 'refresh-context',
                            occurrenceId: projectedAction.occurrenceId,
                            title: 'Refresh context',
                            description: null,
                            icon: null,
                            scopes: ['session'],
                            surfaces: ['ui'],
                            placementBindings: ['composer.primary'],
                            inputSchema: null,
                            inputHints: { fields: [] },
                            slash: null,
                            priority: null,
                            dangerLevel: 'safe',
                            confirmation: null,
                            available: true,
                        }],
                    },
                },
                pluginProjectionV2: {
                    v: 2,
                    generation: 7,
                    installedPackagesById: {},
                    agentsById: {},
                    actionsById: { 'acme.compose/refresh-context': projectedAction },
                    resourcesById: {},
                    settingsById: {},
                    familiesById: {},
                    diagnostics: [],
                },
                composerSurfaceCatalog: [],
            },
        };
        const firstActionDispatch = createDeferred<{
            supported: true;
            result: { ok: true; result: { refreshed: boolean } };
        }>();
        const secondActionDispatch = createDeferred<{
            supported: true;
            result: { ok: true; result: { refreshed: boolean } };
        }>();
        const secondSend = createDeferred<void>();
        const successfulActionDispatch = {
            supported: true as const,
            result: { ok: true as const, result: { refreshed: true } },
        };
        machinePluginStructuredMessageActionExecuteMock
            .mockImplementationOnce(() => firstActionDispatch.promise)
            .mockImplementationOnce(() => secondActionDispatch.promise);
        let outboundDispatchCount = 0;
        const dispatchOutboundMessage = async (payload: unknown) => {
            outboundDispatchCount += 1;
            const message = payload as { localId: string };
            if (outboundDispatchCount === 2) await secondSend.promise;
            return {
                pending: { localId: message.localId },
                requestedAction: { v: 1, kind: 'enqueue' },
                didWrite: true,
            };
        };
        outboundPendingAck.mockImplementation(dispatchOutboundMessage);

        const { SessionView } = await sessionViewModulePromise;
        await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" />
            </AppPaneProvider>,
        );

        await waitForCurrentComposerAccount();
        const controller = composerChipFactorySpy.mock.calls
            .map(([input]) => (input as { controller?: PluginContributedActionController }).controller)
            .reverse()
            .find((candidate): candidate is PluginContributedActionController => candidate !== undefined);
        if (!controller) throw new Error('expected the Composer Action controller');
        const [action] = controller.list({ placement: 'composer.primary', scope: 'session' });
        if (!action || action.kind !== 'direct') throw new Error('expected a direct Composer Action');

        const agentInputProps = agentInputPropsSpy.mock.lastCall?.[0] as Readonly<{
            onContributedActionSuggestionSelect?: (
                action: PluginContributedActionDescriptor,
            ) => Promise<PluginContributedActionOpenOutcome> | PluginContributedActionOpenOutcome;
            onChangeText?: (text: string) => void;
            onSend?: () => void;
            isSending?: boolean;
        }>;
        if (!agentInputProps.onContributedActionSuggestionSelect || !agentInputProps.onChangeText || !agentInputProps.onSend) {
            throw new Error('expected Session composer dispatch callbacks');
        }

        const editAndSend = async (text: string) => {
            // A real text event commits before the later Send press. Read the
            // mounted callback after that commit rather than sending through
            // the callback captured with the previous empty composer.
            await act(async () => { agentInputProps.onChangeText?.(text); });
            await act(async () => {
                const current = agentInputPropsSpy.mock.lastCall?.[0] as typeof agentInputProps;
                current.onSend?.();
            });
        };

        let openingWhileSendIsReserved: Promise<PluginContributedActionOpenOutcome> | null = null;
        try {
            const actionOpening = Promise.resolve(agentInputProps.onContributedActionSuggestionSelect(action));
            await vi.waitFor(() => {
                expect(machinePluginStructuredMessageActionExecuteMock).toHaveBeenCalledOnce();
            });

            await editAndSend('send while Action dispatch is pending');
            expect(outboundDispatchCount).toBe(0);

            firstActionDispatch.resolve(successfulActionDispatch);
            await expect(actionOpening).resolves.toMatchObject({ kind: 'direct', outcome: { ok: true } });

            await editAndSend('retry after Action dispatch settles');
            await vi.waitFor(() => {
                expect(Modal.alert).not.toHaveBeenCalled();
                expect(outboundDispatchCount).toBe(1);
            });

            await editAndSend('send before Action dispatch');
            await vi.waitFor(() => {
                expect(outboundDispatchCount).toBe(2);
            });
            expect((agentInputPropsSpy.mock.lastCall?.[0] as typeof agentInputProps).isSending).toBe(true);

            openingWhileSendIsReserved = Promise.resolve(
                agentInputProps.onContributedActionSuggestionSelect(action),
            );
            await expect(openingWhileSendIsReserved).resolves.toEqual({
                kind: 'unavailable',
                reason: 'submission_in_flight',
            });
            expect(machinePluginStructuredMessageActionExecuteMock).toHaveBeenCalledOnce();

            secondSend.resolve();
            await vi.waitFor(() => {
                expect((agentInputPropsSpy.mock.lastCall?.[0] as typeof agentInputProps).isSending).toBe(false);
            });

            const actionRetry = Promise.resolve(agentInputProps.onContributedActionSuggestionSelect(action));
            await vi.waitFor(() => {
                expect(machinePluginStructuredMessageActionExecuteMock).toHaveBeenCalledTimes(2);
            });
            secondActionDispatch.resolve(successfulActionDispatch);
            await expect(actionRetry).resolves.toMatchObject({ kind: 'direct', outcome: { ok: true } });
        } finally {
            firstActionDispatch.resolve(successfulActionDispatch);
            secondSend.resolve();
            secondActionDispatch.resolve(successfulActionDispatch);
            if (openingWhileSendIsReserved) {
                await openingWhileSendIsReserved.catch(() => {});
            }
        }
    });

    it('mounts an exact admitted control and both Composer regions through the one physical surface host', async () => {
        const control = {
            id: 'acme.compose/inline',
            pluginId: 'acme.compose',
            identity: { pluginId: 'acme.compose', localId: 'inline' },
            occurrenceId: 'compose-generation-a',
            definition: {
                id: 'inline',
                label: 'Inline compose helper',
                icon: 'sparkles',
                interaction: {
                    kind: 'surface',
                    renderer: [{ pluginId: 'acme.compose', localId: 'inline-renderer' }],
                    presentation: 'popover',
                    layout: 'content',
                },
            },
        };
        const beforeRegion = {
            id: 'acme.compose/before',
            pluginId: 'acme.compose',
            identity: { pluginId: 'acme.compose', localId: 'before' },
            occurrenceId: 'compose-generation-a',
            definition: {
                id: 'before',
                placement: 'beforeComposer',
                renderer: [{ pluginId: 'acme.compose', localId: 'before-renderer' }],
            },
        };
        const afterRegion = {
            id: 'acme.compose/after',
            pluginId: 'acme.compose',
            identity: { pluginId: 'acme.compose', localId: 'after' },
            occurrenceId: 'compose-generation-a',
            definition: {
                id: 'after',
                placement: 'afterComposer',
                renderer: [{ pluginId: 'acme.compose', localId: 'after-renderer' }],
            },
        };
        const catalogEntry = (contribution: Readonly<{ pluginId: string; localId: string }>, role: string, rendererId: string) => ({
            contribution,
            occurrenceId: 'compose-generation-a',
            projectionGeneration: 7,
            role,
            rendererChain: [{ pluginId: contribution.pluginId, localId: rendererId }],
            selectedRenderer: {
                identity: { pluginId: contribution.pluginId, localId: rendererId },
                renderer: {
                    kind: 'declarative',
                    contributionId: rendererId,
                    model: { visible: true },
                },
                availability: { state: 'available', reason: 'available', diagnostics: [] },
            },
            executionOrigin: {
                serverIdentityId: 'srv_acme',
                materializationRef: {
                    machineId: 'machine-compose',
                    materializationId: 'compose-materialization-a',
                    pluginId: contribution.pluginId,
                },
            },
            resourceCapability: { readable: true, dynamic: true },
            contributorTargetedContributions: {
                target: {
                    pluginId: contribution.pluginId,
                    occurrenceId: 'compose-generation-a',
                },
                points: [],
            },
        });
        daemonMergedProjectionState.value = {
            phase: 'ready',
            inputs: await publishedDaemonInputs({
                pluginProjectionV2: {
                    v: 2,
                    generation: 7,
                    installedPackagesById: {},
                    agentsById: {},
                    actionsById: {},
                    resourcesById: {},
                    settingsById: {},
                    familiesById: {
                        composerControls: {
                            family: 'composerControls',
                            entriesById: { [control.id]: control },
                        },
                        composerRegions: {
                            family: 'composerRegions',
                            entriesById: {
                                [beforeRegion.id]: beforeRegion,
                                [afterRegion.id]: afterRegion,
                            },
                        },
                    },
                    diagnostics: [],
                },
                composerSurfaceCatalog: [
                    catalogEntry(control.identity, 'controlCompact', 'inline-renderer'),
                    catalogEntry(beforeRegion.identity, 'region', 'before-renderer'),
                    catalogEntry(afterRegion.identity, 'region', 'after-renderer'),
                ],
            }),
        };
        const { SessionView } = await sessionViewModulePromise;

        await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" />
            </AppPaneProvider>,
        );

        const composerControlHost = composerChipFactorySpy.mock.calls
            .map(([input]) => input as { composerControlHost?: { renderSurfaceContent?: (input: unknown) => React.ReactNode } })
            .reverse()
            .find((input) => input.composerControlHost !== undefined)
            ?.composerControlHost;
        const beforeProps = currentSessionPresentationPropsSpy.mock.calls
            .map(([props]) => props as { placement?: unknown; renderComposerRegion?: (region: unknown) => React.ReactNode })
            .reverse()
            .find((props) => props.placement === 'beforeComposer');
        const afterProps = currentSessionPresentationPropsSpy.mock.calls
            .map(([props]) => props as { placement?: unknown; renderComposerRegion?: (region: unknown) => React.ReactNode })
            .reverse()
            .find((props) => props.placement === 'afterComposer');
        if (!composerControlHost?.renderSurfaceContent || !beforeProps?.renderComposerRegion || !afterProps?.renderComposerRegion) {
            throw new Error('expected SessionView to expose the admitted Composer physical-mount callbacks');
        }

        pluginSurfaceHostPropsSpy.mockClear();
        const physicalMountScreen = await renderScreen(
            <>
                {composerControlHost.renderSurfaceContent({
                    kind: 'control',
                    role: 'compact',
                    control,
                    state: {},
                })}
                {beforeProps.renderComposerRegion(beforeRegion)}
                {afterProps.renderComposerRegion(afterRegion)}
            </>,
        );

        // The SessionView renderer remains mounted while this isolated physical
        // slot tree is checked, so the module-level prop spy may also observe a
        // re-render of the original region hosts. Count the physical nodes in
        // this tree instead of treating component render calls as mount count.
        expect(physicalMountScreen.findAllByType('PluginSurfaceHost')).toHaveLength(3);

        const mounts = pluginSurfaceHostPropsSpy.mock.calls.map(([props]) => {
            const composerMount = (props as { composerMount?: { mount?: { mount?: {
                role?: unknown;
                input?: unknown;
                contribution?: unknown;
            }; catalogEntry?: unknown }; physicalTarget?: unknown;
                binding?: Pick<import('@/components/plugins/surfaces/boundPluginSurfaceController').BoundPluginSurfaceBinding, 'createMountedHostApiHandlers'> } }).composerMount;
            return composerMount;
        });
        const controlBinding = mounts.find(mount => mount?.mount?.mount?.role === 'controlCompact')?.binding;
        expect(controlBinding?.createMountedHostApiHandlers?.({ isCurrent: () => true }).handlers).toMatchObject({
            readComposer: expect.any(Function),
            applyComposer: expect.any(Function),
        });
        expect(mounts).toEqual(expect.arrayContaining([
            expect.objectContaining({
                mount: expect.objectContaining({
                    mount: expect.objectContaining({
                        role: 'controlCompact',
                        contribution: control.identity,
                        input: expect.objectContaining({ role: 'controlCompact', controlLocalId: 'inline' }),
                    }),
                    catalogEntry: expect.objectContaining({ role: 'controlCompact' }),
                }),
                physicalTarget: { kind: 'session', sessionId: 's1' },
            }),
            expect.objectContaining({
                mount: expect.objectContaining({
                    mount: expect.objectContaining({
                        role: 'region',
                        contribution: beforeRegion.identity,
                        input: expect.objectContaining({ role: 'region', regionLocalId: 'before' }),
                    }),
                    catalogEntry: expect.objectContaining({ role: 'region' }),
                }),
                physicalTarget: { kind: 'session', sessionId: 's1' },
            }),
            expect.objectContaining({
                mount: expect.objectContaining({
                    mount: expect.objectContaining({
                        role: 'region',
                        contribution: afterRegion.identity,
                        input: expect.objectContaining({ role: 'region', regionLocalId: 'after' }),
                    }),
                    catalogEntry: expect.objectContaining({ role: 'region' }),
                }),
                physicalTarget: { kind: 'session', sessionId: 's1' },
            }),
        ]));
    });

    it('mounts exact admitted attachment display and preview surfaces through the one physical host', async () => {
        const attachment: ComposerAttachmentDraftV1 = {
            v: 1 as const,
            instanceId: 'issue-42',
            attachment: { pluginId: 'acme.issues', localId: 'issue' },
            key: '42',
            value: { issueId: 42 },
            presentation: { label: 'Issue #42', typeLabel: 'Issue', icon: 'file' },
        };
        writeSessionDraftValue({ serverId: account.home.id, accountId: 'account-1' }, 's1', 'structuredInput.composerAttachments', [attachment]);
        const attachmentEntry = {
            id: 'acme.issues/issue',
            pluginId: attachment.attachment.pluginId,
            identity: attachment.attachment,
            occurrenceId: 'issues-generation-a',
            definition: {
                id: attachment.attachment.localId,
                title: 'Issue',
                icon: 'file',
                cardinality: 'many',
                valueSchema: { type: 'object' },
                display: {
                    kind: 'surface',
                    renderer: { renderer: 'issue-display' },
                    sizing: 'content',
                },
                preview: {
                    kind: 'surface',
                    renderer: { renderer: 'issue-preview' },
                    presentation: 'popover',
                },
            },
        };
        daemonMergedProjectionState.value = {
            phase: 'ready',
            inputs: await publishedDaemonInputs({
                pluginProjectionV2: {
                    v: 2,
                    generation: 7,
                    installedPackagesById: {},
                    agentsById: {},
                    actionsById: {},
                    resourcesById: {},
                    settingsById: {},
                    familiesById: {
                        composerAttachments: {
                            family: 'composerAttachments',
                            entriesById: { [attachmentEntry.id]: attachmentEntry },
                        },
                    },
                    diagnostics: [],
                },
                composerSurfaceCatalog: [{
                    contribution: attachment.attachment,
                    occurrenceId: attachmentEntry.occurrenceId,
                    projectionGeneration: 7,
                    role: 'attachmentDisplay',
                    rendererChain: [{ pluginId: attachment.attachment.pluginId, localId: 'issue-display' }],
                    selectedRenderer: {
                        identity: { pluginId: attachment.attachment.pluginId, localId: 'issue-display' },
                        renderer: {
                            kind: 'declarative',
                            contributionId: 'issue-display',
                            model: { visible: true },
                        },
                        availability: { state: 'available', reason: 'available', diagnostics: [] },
                    },
                    executionOrigin: {
                        serverIdentityId: 'srv_acme',
                        materializationRef: {
                            machineId: 'm1',
                            materializationId: 'issues-materialization-a',
                            pluginId: attachment.attachment.pluginId,
                        },
                    },
                    resourceCapability: { readable: true, dynamic: true },
                    contributorTargetedContributions: {
                        target: {
                            pluginId: attachment.attachment.pluginId,
                            occurrenceId: attachmentEntry.occurrenceId,
                        },
                        points: [],
                    },
                }, {
                    contribution: attachment.attachment,
                    occurrenceId: attachmentEntry.occurrenceId,
                    projectionGeneration: 7,
                    role: 'attachmentPreview',
                    rendererChain: [{ pluginId: attachment.attachment.pluginId, localId: 'issue-preview' }],
                    selectedRenderer: {
                        identity: { pluginId: attachment.attachment.pluginId, localId: 'issue-preview' },
                        renderer: {
                            kind: 'declarative',
                            contributionId: 'issue-preview',
                            model: { visible: true },
                        },
                        availability: { state: 'available', reason: 'available', diagnostics: [] },
                    },
                    executionOrigin: {
                        serverIdentityId: 'srv_acme',
                        materializationRef: {
                            machineId: 'm1',
                            materializationId: 'issues-materialization-a',
                            pluginId: attachment.attachment.pluginId,
                        },
                    },
                    resourceCapability: { readable: true, dynamic: true },
                    contributorTargetedContributions: {
                        target: {
                            pluginId: attachment.attachment.pluginId,
                            occurrenceId: attachmentEntry.occurrenceId,
                        },
                        points: [],
                    },
                }],
            }),
        };
        const { SessionView } = await sessionViewModulePromise;

        await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" />
            </AppPaneProvider>,
        );

        const attachmentSurface = agentInputPropsSpy.mock.calls
            .flatMap(([props]) => (
                (props as { attachmentRowItems?: readonly unknown[] }).attachmentRowItems ?? []
            ))
            .find((item): item is Readonly<{
                kind: 'surface';
                key: string;
                sizing: string;
                renderedContent: React.ReactNode;
                renderPreviewPopover?: (ctx: Readonly<{
                    open: boolean;
                    anchorRef: React.RefObject<any>;
                    onRequestClose: () => void;
                }>) => React.ReactNode;
            }> => (
                typeof item === 'object'
                && item !== null
                && (item as { kind?: unknown }).kind === 'surface'
                && (item as { key?: unknown }).key === 'composer-attachment:issue-42'
            ));
        if (!attachmentSurface) throw new Error('expected the current attachment display surface row');
        expect(attachmentSurface.sizing).toBe('content');

        pluginSurfaceHostPropsSpy.mockClear();
        await renderScreen(<>{attachmentSurface.renderedContent}</>);

        expect(pluginSurfaceHostPropsSpy).toHaveBeenCalledWith(expect.objectContaining({
            machineId: 'm1',
            composerMount: expect.objectContaining({
                physicalTarget: { kind: 'session', sessionId: 's1' },
                mount: expect.objectContaining({
                    kind: 'composer',
                    mount: expect.objectContaining({
                        role: 'attachmentDisplay',
                        contribution: attachment.attachment,
                        input: expect.objectContaining({
                            role: 'attachmentDisplay',
                            attachmentLocalId: 'issue',
                            instance: expect.objectContaining({ instanceId: 'issue-42' }),
                        }),
                    }),
                    catalogEntry: expect.objectContaining({ role: 'attachmentDisplay' }),
                }),
            }),
        }));

        if (!attachmentSurface.renderPreviewPopover) {
            throw new Error('expected the exact current attachment preview presentation');
        }
        const previewPopover = attachmentSurface.renderPreviewPopover({
            open: true,
            anchorRef: React.createRef(),
            onRequestClose: vi.fn(),
        });
        if (!React.isValidElement(previewPopover)) {
            throw new Error('expected the attachment preview to reuse the incumbent popover shell');
        }
        const previewContent = (previewPopover.props as { content?: unknown }).content;
        if (typeof previewContent !== 'function') {
            throw new Error('expected the popover to defer the physical preview mount until it opens');
        }

        pluginSurfaceHostPropsSpy.mockClear();
        await renderScreen(<>{previewContent()}</>);

        expect(pluginSurfaceHostPropsSpy).toHaveBeenCalledWith(expect.objectContaining({
            machineId: 'm1',
            composerMount: expect.objectContaining({
                physicalTarget: { kind: 'session', sessionId: 's1' },
                mount: expect.objectContaining({
                    kind: 'composer',
                    mount: expect.objectContaining({
                        role: 'attachmentPreview',
                        contribution: attachment.attachment,
                        input: expect.objectContaining({
                            role: 'attachmentPreview',
                            attachmentLocalId: 'issue',
                            instance: expect.objectContaining({ instanceId: 'issue-42' }),
                        }),
                    }),
                    catalogEntry: expect.objectContaining({ role: 'attachmentPreview' }),
                }),
            }),
        }));
    });

    it('does not pass route hydration blocking state into an already loaded same-server session', async () => {
        isDataReadyState = true;
        sessionState = {
            ...sessionState,
            serverId: 'server-target',
        };
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView
                    id="s1"
                    routeServerId="server-target"
                    routeHydrationState={{ kind: 'loading', sessionId: 's1', serverId: 'server-target', reason: 'store-miss' }}
                />
            </AppPaneProvider>,
        );

        expect(screen.findAllByTestId('session-route-loading')).toHaveLength(0);
        expect(screen.findAllByTestId('session-composer-input')).toHaveLength(1);
        const latestChatListProps = chatListPropsSpy.mock.calls
            .map((call) => call[0])
            .find((props) => props?.session?.id === 's1');
        expect(latestChatListProps?.routeHydrationPending).not.toBe(true);
    });

    it('can render chat content without the legacy web bottom spacer when cockpit owns bottom chrome', async () => {
        safeAreaState.bottom = 34;
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" chatBottomSpacing="none" />
            </AppPaneProvider>,
        );

        const chatContentContainers = screen.tree.findAllByType('View' as never).filter((node) => {
            const style = flattenStyle(node.props.style);
            return style.flexBasis === 0 && style.flexGrow === 1;
        });
        expect(chatContentContainers).toHaveLength(1);
        expect(Number(flattenStyle(chatContentContainers[0]?.props.style).paddingBottom ?? 0)).toBe(0);

        const agentContentView = screen.tree.findByType('AgentContentView' as never);
        expect(agentContentView.props.safeAreaBottom).toBeUndefined();
    });

    it('does not expose a gesture handle that can unintentionally open cockpit mode from the composer', async () => {
        deviceTypeState.value = 'phone';
        canonicalStorage.getState().applySettingsLocal({ mobileWorkspaceExperienceV1: 'classic' });
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" />
            </AppPaneProvider>,
        );

        expect(screen.findAllByTestId('session-cockpit-open-swipe-handle')).toHaveLength(0);
        const gesture = gestureHandlerState.gestures.find((candidate) => candidate.kind === 'pan');
        expect(gesture).toBeUndefined();
        expect(canonicalStorage.getState().settings.mobileWorkspaceExperienceV1).toBe('classic');
    });

    it('says an Account sign-out on the composer status line, with Sign in, instead of a banner and a chip', async () => {
        syncErrorState = {
            message: 'Authentication required',
            retryable: false,
            kind: 'auth',
            at: 123,
        };
        const { SessionView } = await sessionViewModulePromise;
        const { DestinationInstanceHost } = await import('@/components/appShell/workspace/DestinationInstanceHost');

        const screen = await renderScreen(
            <AppPaneProvider>
                <DestinationInstanceHost tabId="session-test" ref={{ kind: 'session', params: { id: 's1', serverId: account.home.id } }}
                    pathname="/session/s1" focused visible navigation={{ push: routerPushSpy, replace: vi.fn(), back: vi.fn() }}>
                <SessionView routeServerId={account.home.id} id="s1" />
                </DestinationInstanceHost>
            </AppPaneProvider>,
        );

        // One message: the composer's status line says it; no composer banner, no collapsed chip, no raw error.
        const composer = agentInputPropsSpy.mock.calls.at(-1)?.[0] as {
            connectionStatus?: { text: string; action?: { label: string; onPress: () => void } };
            statusBadges?: ReadonlyArray<{ key: string }>;
        };
        expect(composer.connectionStatus?.text).toBe('session.accountSignedOut.status');
        expect(composer.connectionStatus?.action?.label).toBe('session.accountSignedOut.action');
        expect(composer.statusBadges?.map((badge) => badge.key) ?? []).not.toContain('session-auth-recovery');
        expect(screen.findByTestId('session-auth-sync-error')).toBeNull();
        expect(screen.getTextContent()).not.toContain('Authentication required');

        await act(async () => composer.connectionStatus?.action?.onPress());

        expect(routerPushSpy).toHaveBeenCalledWith('/restore');
    });

    describe('while its Home cannot be used', () => {
        async function renderComposer(routeServerId: string, endpointReason: string | null) {
            const { getAppliedActiveServerSnapshot, isAppliedActiveServerRuntimeAvailable, publishAppliedActiveServerRuntimeAvailability,
                publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
            const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
            const previous = { applied: getAppliedActiveServerSnapshot(), available: isAppliedActiveServerRuntimeAvailable(), state: canonicalStorage.getState() };
            onTestFinished(() => {
                publishAppliedActiveServerSnapshot(previous.applied);
                publishAppliedActiveServerRuntimeAvailability(previous.available);
                canonicalStorage.setState({ endpointStatus: previous.state.endpointStatus, endpointReason: previous.state.endpointReason,
                    socketStatus: previous.state.socketStatus, machineListStatusByServerId: previous.state.machineListStatusByServerId });
            });
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            publishAppliedActiveServerRuntimeAvailability(true);
            const { SessionView } = await sessionViewModulePromise;
            const screen = await renderScreen(<AppPaneProvider><SessionView routeServerId={routeServerId} id="s1" /></AppPaneProvider>);
            await act(async () => { canonicalStorage.setState({ endpointStatus: 'offline', endpointReason, socketStatus: 'disconnected' }); });
            const readLine = () => (agentInputPropsSpy.mock.calls.at(-1)?.[0] as {
                connectionStatus?: { text: string; detail?: string; action?: { label: string } };
            }).connectionStatus;
            return { screen, readLine };
        }

        it("says what the Home's own notice says about the certificate instead of Ready, until it answers again", async () => {
            const { screen, readLine } = await renderComposer(account.home.id, 'client_certificate_expired');

            expect(readLine()).toMatchObject({ text: 'homesJourneys.certificate.expiredTitle',
                detail: 'homesJourneys.certificate.installBody', action: { label: 'common.retry' } });
            // The line is the one place: no second notice.
            expect(screen.findByTestId('home-unreachable')).toBeNull();

            await act(async () => { canonicalStorage.setState({ endpointStatus: 'online', endpointReason: null, socketStatus: 'connected' }); });
            expect(readLine()?.text).not.toBe('homesJourneys.certificate.expiredTitle');
        });

        it('says that the Home cannot be reached, with Retry', async () => {
            const { readLine } = await renderComposer(account.home.id, null);
            expect(readLine()).toMatchObject({ text: 'sidebarFooter.homeUnreachableLine', action: { label: 'common.retry' } });
        });

        it("keeps the Session's own status when the Home answers and only its list of computers failed", async () => {
            const { readLine } = await renderComposer(account.home.id, null);
            await act(async () => { canonicalStorage.setState({ endpointStatus: 'online', socketStatus: 'connected',
                machineListStatusByServerId: { [account.home.id]: 'error' } }); });
            expect(readLine()?.text).not.toBe('sidebarFooter.homeUnreachableLine');
        });

        it("keeps the Session's own status when another Home is the one out of reach", async () => {
            sessionState = { ...sessionState, serverId: 'server-b' };
            const { readLine } = await renderComposer('server-b', null);
            expect(readLine()?.text).not.toBe('sidebarFooter.homeUnreachableLine');
        });
    });

    it('ignores auth sync errors that belong to a different scoped server', async () => {
        syncErrorState = {
            message: 'Authentication required',
            retryable: false,
            kind: 'auth',
            at: 123,
            serverId: 'server-b',
        };
        sessionState = { ...sessionState, serverId: 'server-a' };
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView id="s1" routeServerId="server-a" />
            </AppPaneProvider>,
        );

        expect(screen.findAllByTestId('session-composer-input')).toHaveLength(1);
        expect(screen.findByTestId('session-auth-sync-error')).toBeNull();
    });

    it('says an endpoint auth_failed on the composer status line even when syncError is clear', async () => {
        endpointConnectivityStatus = 'auth_failed';
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" />
            </AppPaneProvider>,
        );

        expect(screen.findByTestId('session-composer-input')).toBeTruthy();
        expect(screen.findByTestId('session-auth-sync-error')).toBeNull();
        const composer = agentInputPropsSpy.mock.calls.at(-1)?.[0] as { connectionStatus?: { text: string; action?: unknown } };
        expect(composer.connectionStatus?.text).toBe('session.accountSignedOut.status');
        expect(composer.connectionStatus?.action).toBeTruthy();
    });

    it('shows the auth recovery surface instead of the deleted shell when auth fails and the session is missing', async () => {
        endpointConnectivityStatus = 'auth_failed';
        sessionState = null;
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id} id="s1" />
            </AppPaneProvider>,
        );

        expect(screen.findByTestId('session-auth-required-fallback')).toBeTruthy();
        expect(screen.findByTestId('session-auth-sync-error-restore')).toBeTruthy();
        expect(screen.getTextContent()).not.toContain('errors.sessionDeleted');
    });

    it('keeps the loading shell while route hydration is pending after global data is ready', async () => {
        isDataReadyState = true;
        sessionState = null;
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView
                    id="s1"
                    routeServerId="server-a"
                    routeHydrationState={{ kind: 'loading', sessionId: 's1', reason: 'store-miss' }}
                />
            </AppPaneProvider>,
        );

        expect(screen.getTextContent()).not.toContain('errors.sessionDeleted');
        expect(screen.findAllHostsByTestId('session-route-loading')).toHaveLength(1);
        expect(screen.findByTestId('session-auth-required-fallback')).toBeNull();
    });

    it('shows route loading while an unsettled encrypted shell is in the store', async () => {
        isDataReadyState = true;
        sessionState = { ...sessionState, encryptionMode: 'e2ee', metadata: null, encryptedContentAvailability: null };
        const { SessionView } = await sessionViewModulePromise;
        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView id="s1" routeServerId={account.home.id}
                    routeHydrationState={{ kind: 'loading', sessionId: 's1', reason: 'cold' }} />
            </AppPaneProvider>,
        );

        expect(screen.findAllHostsByTestId('session-route-loading')).toHaveLength(1);
        expect(screen.findAllHostsByTestId('session-content-unavailable')).toHaveLength(0);
        expect(screen.findAllByTestId('session-composer-input')).toHaveLength(0);
    });

    it('marks the route-visible surface before route hydration accepts the full session', async () => {
        isDataReadyState = true;
        sessionState = null;
        const {
            getSessionSurfaceVisibilitySnapshot,
            resetSessionSurfaceVisibilityForTests,
        } = await import('@/sync/domains/session/sessionSurfaceVisibility');
        resetSessionSurfaceVisibilityForTests();
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView routeServerId={account.home.id}
                    id="s1"
                    routeHydrationState={{ kind: 'loading', sessionId: 's1', reason: 'store-miss' }}
                    routeAnchorOverride
                />
            </AppPaneProvider>,
        );

        expect(getSessionSurfaceVisibilitySnapshot()).toEqual({
            focusedSessionId: 's1',
            routeAnchorSessionId: 's1',
            visibleSessionIds: ['s1'],
        });

        await screen.unmount();
        expect(getSessionSurfaceVisibilitySnapshot()).toEqual({
            focusedSessionId: null,
            routeAnchorSessionId: null,
            visibleSessionIds: [],
        });
    });

    it('renders retrying route hydration separately from cold loading', async () => {
        isDataReadyState = true;
        sessionState = null;
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView
                    id="s1"
                    routeServerId="server-a"
                    routeHydrationState={{ kind: 'retrying', sessionId: 's1', cause: 'server_unavailable' }}
                />
            </AppPaneProvider>,
        );

        expect(screen.findAllByTestId('session-route-loading')).toHaveLength(0);
        expect(screen.findAllHostsByTestId('session-route-retrying')).toHaveLength(1);
        expect(screen.getTextContent()).toContain('newSession.notConnectedToServer');
        expect(screen.getTextContent()).not.toContain('errors.sessionDeleted');
    });

    it('shows the deleted shell only after route hydration returns terminal missing', async () => {
        isDataReadyState = true;
        sessionState = null;
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView
                    id="s1"
                    routeHydrationState={{ kind: 'missing', sessionId: 's1', cause: 'not_found' }}
                    routeServerId={account.home.id}
                />
            </AppPaneProvider>,
        );

        expect(screen.getTextContent()).toContain('errors.sessionDeleted');
        // The page is not a dead end.
        expect(screen.findByTestId('session-invalid-link.back')).not.toBeNull();
    });

    it('keeps the header neutral while route hydration is pending', async () => {
        isDataReadyState = true;
        sessionState = null;
        const { SessionView } = await sessionViewModulePromise;

        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionView
                    id="s1"
                    routeHydrationState={{ kind: 'retrying', sessionId: 's1', cause: 'network' }}
                    routeServerId={account.home.id}
                />
            </AppPaneProvider>,
        );

        expect(screen.findByTestId('session-header-title')?.props.children).toBe('');
        expect(screen.getTextContent()).not.toContain('errors.sessionDeleted');
    });
});
