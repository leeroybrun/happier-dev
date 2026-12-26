import { resolveSessionCockpitMobileCatalog } from './sessionCockpitMobileCatalog';
import { EMPTY_PLUGIN_UI_PROJECTION, type PluginUiProjectionModel } from '@/sync/domains/plugins/ui/projection';
import { selectPluginRightSidebarTabPlacements } from '@/sync/domains/plugins/ui/surfacePlacementSelectors';
import * as React from 'react';
import { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginMachineExecutionOriginV1 } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import { normalizePluginUiDestinationBindingV1 } from '@happier-dev/protocol/plugins/ui';

import { InjectedAuthProvider } from '@/auth/context/AuthContext';
import { invokeTestInstanceHandler, renderScreen as renderTestScreen, standardCleanup } from '@/dev/testkit';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import type { Message } from '@happier-dev/session-core/messages';
import type { SessionMobileSurface } from './sessionCockpitState';
import { useSessionRouteBack } from '@/components/sessions/shell/PhoneRetainedSessionViews';
import { useDestinationRouter } from '@/components/appShell/workspace/DestinationInstanceHost';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const CockpitNavigatorFocusContext = React.createContext(true);

function renderScreen(element: React.ReactElement) {
    // Retained scenes include the real Connections pane, which reads the shell's Auth context.
    return renderTestScreen(element, {
        wrapper: ({ children }) => <InjectedAuthProvider credentials={null}>{children}</InjectedAuthProvider>,
    });
}

const persistedStorage = vi.hoisted(() => new Map<string, string>());
const canonicalSessionPluginRuntime = vi.hoisted(() => ({ values: [] as object[] }));
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock().module);
const cockpitNavigatorState = vi.hoisted(() => ({
    activeSurface: 'chat',
    pathname: '/session/session-1',
    goBack: null as null | (() => void),
    unhandledActions: [] as string[],
    hardwareBackHandlers: [] as Array<() => boolean>,
    /** Hardware Back exists only on Android; React Native Web reports BackHandler as unsupported. */
    platformOS: 'web' as 'web' | 'android',
}));

vi.mock('react-native-mmkv', () => {
    class MMKV {
        getString(key: string) {
            return persistedStorage.get(key);
        }

        set(key: string, value: string) {
            persistedStorage.set(key, value);
        }

        delete(key: string) {
            persistedStorage.delete(key);
        }

        getAllKeys() {
            return [...persistedStorage.keys()];
        }

        clearAll() {
            persistedStorage.clear();
        }
    }

    return { MMKV };
});

const cockpitPluginProjectionState = vi.hoisted<{ value: {
    pluginUiProjection: PluginUiProjectionModel | null;
    machineId: string | null;
    serverId: string | null;
    interactionEnabled: boolean;
    platform: 'web' | 'ios';
    phase: 'establishing' | 'current' | 'retainedOffline' | 'unavailable';
} }>(() => ({
    value: {
        pluginUiProjection: null,
        machineId: null,
        serverId: null,
        interactionEnabled: false,
        platform: 'web',
        phase: 'establishing',
    },
}));
const cockpitDeviceType = vi.hoisted(() => ({ value: 'phone' as 'phone' | 'tablet' }));

vi.mock('react-native', async () => {
        const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
        return createReactNativeWebMock({
            Platform: { get OS() { return cockpitNavigatorState.platformOS; } },
            // Boundary stub for the RN list host: `any` mirrors the untyped mock-module shape.
            FlatList: ({ data, renderItem, keyExtractor, ...rest }: any) => React.createElement(
                'FlatList',
                rest,
                (data ?? []).map((item: any, index: number) => React.createElement(
                    React.Fragment,
                    { key: keyExtractor ? keyExtractor(item, index) : String(index) },
                    renderItem?.({ item, index }),
                )),
            ),
            BackHandler: {
                addEventListener: vi.fn((_event: string, handler: () => boolean) => {
                    cockpitNavigatorState.hardwareBackHandlers.push(handler);
                    return {
                        remove: () => {
                            const index = cockpitNavigatorState.hardwareBackHandlers.indexOf(handler);
                            if (index >= 0) cockpitNavigatorState.hardwareBackHandlers.splice(index, 1);
                        },
                    };
                }),
            },
        });
});

// Install only presentation/platform boundaries. The composed cockpit uses
// real storage and preference hooks, not the shared helper's navigation stub.
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({ translate: (key: string) => key });
});
vi.mock('@/components/ui/text/Text', () => ({
    Text: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement('Text', props, children),
}));

vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock({
        pathname: () => cockpitNavigatorState.pathname,
        navigation: { addListener: () => () => {} },
    }).module;
});

/** The Session destination's URL changes as a route write would: its pane readers select it from the route params. */
async function setPaneUrl(state: import('@/components/sessions/panes/url/sessionPaneUrlState').SessionPaneUrlState | null) {
    const { router } = await import('expo-router');
    const { serializeSessionPaneUrlState, SESSION_PANE_URL_PARAM_KEYS } = await import('@/components/sessions/panes/url/sessionPaneUrlState');
    await act(async () => {
        router.setParams({ ...Object.fromEntries(SESSION_PANE_URL_PARAM_KEYS.map(key => [key, undefined])),
            ...(state ? serializeSessionPaneUrlState(state) : {}) });
    });
}

vi.mock('@react-navigation/native', async () => {
    const { createReactNavigationNativeMock } = await import('@/dev/testkit/mocks/reactNavigation');
    return {
        ...createReactNavigationNativeMock(),
        useIsFocused: () => React.useContext(CockpitNavigatorFocusContext),
    };
});

// The cockpit's navigator is the library's tab navigator plus its hosted Chat scene; this harness drives the
// library fake below for both.
vi.mock('./sessionCockpitTabs', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./sessionCockpitTabs')>()),
    createSessionCockpitTabNavigator: (await import('@react-navigation/bottom-tabs')).createBottomTabNavigator,
}));

vi.mock('@react-navigation/bottom-tabs', async () => {
    const { TabRouter, CommonActions } = await vi.importActual<typeof import('@react-navigation/native')>('@react-navigation/native');
    return ({
    createBottomTabNavigator: () => ({
        Navigator: ({ children, initialRouteName, tabBar }: React.PropsWithChildren<Readonly<{
            initialRouteName?: string;
            tabBar?: (props: {
                state: import('@react-navigation/native').TabNavigationState<Record<string, undefined>>;
                navigation: { emit: () => { defaultPrevented: boolean }; navigate: (name: string) => void };
            }) => React.ReactNode;
        }>>) => {
            const screens = React.Children.toArray(children).filter(React.isValidElement);
            const routes = screens.map((screen) => {
                const name = String((screen.props as { name: string }).name);
                return { key: name, name };
            });
            const initial = initialRouteName && routes.some((route) => route.name === initialRouteName)
                ? initialRouteName
                : routes[0]?.name ?? 'chat';
            const [activeSurface, setActiveSurface] = React.useState(initial);
            const historyRef = React.useRef([initial]);
            const navigate = React.useCallback((name: string) => {
                if (!routes.some((route) => route.name === name)) return;
                setActiveSurface((current) => {
                    if (current === name) return current;
                    historyRef.current = [...historyRef.current, name];
                    return name;
                });
            }, [routes.map((route) => route.name).join('\u0000')]);
            const goBack = React.useCallback(() => {
                setActiveSurface((current) => {
                    if (historyRef.current.length <= 1) return current;
                    historyRef.current = historyRef.current.slice(0, -1);
                    return historyRef.current.at(-1) ?? current;
                });
            }, []);
            cockpitNavigatorState.activeSurface = activeSurface;
            cockpitNavigatorState.goBack = goBack;
            const navigation = {
                canGoBack: () => historyRef.current.length > 1,
                emit: () => ({ defaultPrevented: false }),
                goBack,
                navigate,
                reset: (state: Parameters<typeof CommonActions.reset>[0]) => {
                    // Run RESET through the actual navigation library, including its route admission.
                    const router = TabRouter({ backBehavior: 'history' });
                    const options = { routeNames: routes.map((route) => route.name), routeParamList: {}, routeGetIdList: {} };
                    const current = router.getInitialState(options);
                    const restored = router.getStateForAction(current, CommonActions.reset(state), options);
                    if (!restored) { cockpitNavigatorState.unhandledActions.push('RESET'); return; }
                    const rehydrated = router.getRehydratedState(restored, options);
                    historyRef.current = rehydrated.history.map((entry) => rehydrated.routes.find((route) => route.key === entry.key)!.name);
                    setActiveSurface(rehydrated.routes[rehydrated.index]!.name);
                },
            };
            const activeIndex = Math.max(0, routes.findIndex((route) => route.name === activeSurface));
            return React.createElement(React.Fragment, null, [
                ...screens.map((screen, index) => {
                    const render = (screen.props as { children?: (input: { navigation: typeof navigation }) => React.ReactNode }).children;
                    const route = routes[index];
                    return React.createElement(
                        CockpitNavigatorFocusContext.Provider,
                        { key: route?.key ?? String(index), value: route?.name === activeSurface },
                        render?.({ navigation }),
                    );
                }),
                React.createElement(React.Fragment, { key: 'tab-bar' }, tabBar?.({
                    state: { stale: false, type: 'tab', key: 'session-tabs', index: activeIndex, routes,
                        routeNames: routes.map((route) => route.name),
                        history: historyRef.current.map((name) => ({ type: 'route' as const, key: name })), preloadedRouteKeys: [] },
                    navigation,
                })),
            ]);
        },
        Screen: () => null,
    }),
});
});

vi.mock('react-native-safe-area-context', async () =>
    (await import('@/dev/testkit/mocks/safeAreaContext')).createSafeAreaContextMock());

vi.mock('@/components/sessions/shell/SessionView', async () => {
    const { useAppPaneScope } = await import('@/components/appShell/panes/hooks/useAppPaneScope');
    return {
    SessionView: (props: Record<string, unknown> & { contentOverride?: React.ReactNode }) => {
        const [composerDraft, setComposerDraft] = React.useState('');
        const pane = useAppPaneScope(typeof props.scopeId === 'string' ? props.scopeId : 'session:session-1');
        const onBackPress = useSessionRouteBack(useDestinationRouter());
        return React.createElement(
            'SessionView',
            { ...props, composerDraft, setComposerDraft, pane, onBackPress },
            props.contentOverride ?? null,
        );
    },
    };
});
vi.mock('@/components/sessions/companion/SessionCompanionScreen', () => ({
    SessionCompanionScreen: (props: Record<string, unknown>) => React.createElement('SessionCompanionScreen', props),
}));
vi.mock('@/components/sessions/board/SessionBoardPane', async () => {
    const { useSessionCompanionRevealPort } = await import(
        '@/components/sessions/companion/presentation/SessionCompanionRevealPort'
    );
    const { useSessionBoardContinuity } = await import(
        '@/components/sessions/board/SessionBoardContinuity'
    );
    const { usePluginSurfaceDestinationNavigationBinding } = await import(
        '@/components/plugins/surfaces/pluginSurfaceDestinationNavigation'
    );
    return {
        SessionBoardPane: (props: Record<string, unknown>) => {
            const serverId = typeof props.serverId === 'string' ? props.serverId : null;
            const sessionId = typeof props.sessionId === 'string' ? props.sessionId : '';
            const companionRevealPort = useSessionCompanionRevealPort(
                serverId && sessionId ? { serverId, sessionId } : null,
            );
            const continuity = useSessionBoardContinuity(
                serverId && sessionId ? { serverId, sessionId } : null,
            );
            // The binding a Board card's hosted widget reaches through context.
            const navigation = usePluginSurfaceDestinationNavigationBinding();
            return React.createElement('SessionBoardPane', { ...props, companionRevealPort, continuity, navigation });
        },
    };
});
vi.mock('@/components/sessions/board/SessionBoardControllerProvider', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/components/sessions/board/SessionBoardControllerProvider')>();
    const { SessionBoardContinuityProvider } = await import(
        '@/components/sessions/board/SessionBoardContinuity'
    );
    return {
        // The presented-surface target reads the real mounted-controller hook; this
        // stand-in provider mounts no controller, so the real hook answers null.
        ...actual,
        SessionBoardControllerProvider: ({ children, sessionId, serverId }: React.PropsWithChildren<Readonly<{
            sessionId: string;
            serverId?: string | null;
        }>>) => React.createElement(
            SessionBoardContinuityProvider,
            { key: JSON.stringify([serverId ?? null, sessionId]), sessionId, serverId },
            children,
        ),
    };
});
// Sibling cockpit surfaces are irrelevant here and pull very large module graphs.
vi.mock('@/components/sessions/panes/SessionDetailsPanel', () => ({
    SessionDetailsPanel: (props: Record<string, unknown>) => React.createElement('SessionDetailsPanel', props),
}));
vi.mock('@/components/sessions/panes/surfaces/SessionBrowseFilesSurface', () => ({
    SessionBrowseFilesSurface: (props: Record<string, unknown>) => React.createElement('SessionBrowseFilesSurface', props),
}));
vi.mock('@/components/sessions/panes/surfaces/SessionGitSurface', () => ({
    SessionGitSurface: (props: Record<string, unknown>) => React.createElement('SessionGitSurface', props),
}));
vi.mock('@/components/sessions/panes/surfaces/SessionTerminalSurface', () => ({
    SessionTerminalSurface: (props: Record<string, unknown>) => React.createElement('SessionTerminalSurface', props),
}));
vi.mock('@/components/browser/surfaces/BrowserMobileSurfaceScreen', () => ({
    BrowserMobileSurfaceScreen: (props: Record<string, unknown>) => React.createElement('BrowserMobileSurfaceScreen', props),
}));
// A bundler-only platform require that Node's loader cannot resolve in this run.
vi.mock('@/components/ui/code/editor/CodeEditor', () => ({ CodeEditor: () => null }));
vi.mock('@/components/sessions/collaboration/SessionCollaborationSurface', () => ({
    SessionCollaborationSurface: (props: Record<string, unknown>) => React.createElement('SessionCollaborationSurface', props),
}));
vi.mock('./SessionServicesSurfaceScreen', () => ({
    SessionServicesSurfaceScreen: (props: Record<string, unknown>) => React.createElement('SessionServicesSurfaceScreen', props),
}));
vi.mock('@/components/plugins/surfaces', () => ({
    PluginSurfacePlacementHost: (props: Record<string, unknown>) => React.createElement('PluginSurfacePlacementHost', props),
}));
vi.mock('@/components/plugins/projection/useScopedPluginUiProjection', () => ({
    useScopedPluginUiProjection: () => cockpitPluginProjectionState.value,
}));
vi.mock('@/utils/platform/responsive', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/utils/platform/responsive')>()),
    useDeviceType: () => cockpitDeviceType.value,
}));
vi.mock('socket.io-client', async (importOriginal) => {
    const { createSocketIoClientBoundary } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
    return createSocketIoClientBoundary(importOriginal);
});
vi.mock('@/components/sessions/localServices/useServicesOpenInBrowser', () => ({
    useServicesOpenInBrowser: () => () => {},
}));
vi.mock('@/components/sessions/model/useSessionMachineTarget', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/components/sessions/model/useSessionMachineTarget')>()),
    useSessionMachineDisplayIdentity: () => ({ machineId: 'machine-1', basePath: '/repo' }),
    // The Tab navigator reads the Session Resources target; no case here exercises Resources.
    useSessionMachineControlTargetState: () => ({ status: 'unavailable' as const }),
    useSessionWorkspaceNotShared: () => false,
    useSessionMachineTarget: () => ({ machineId: 'machine-1', basePath: '/repo' }),
}));
vi.mock('@/components/sessions/plugins/useSessionPluginRuntime', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/components/sessions/plugins/useSessionPluginRuntime')>()),
    useSessionPluginRuntime: ({ address }: { address: { serverId: string; sessionId: string } | null }) => {
        const runtime = Object.freeze({
            ...cockpitPluginProjectionState.value,
            machineId: address ? 'machine-1' : null,
            serverId: address?.serverId ?? null,
        });
        if (address?.serverId === 'server-1' && address.sessionId === 'session-1') {
            canonicalSessionPluginRuntime.values.push(runtime);
        }
        return runtime;
    },
}));
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/usePreferredServerIdForSession', () => ({
    usePreferredServerIdForSession: () => 'server-1',
}));
vi.mock('@/components/appShell/panes/hooks/useDetailsTabCount', () => ({
    useDetailsTabCount: () => 0,
}));
vi.mock('@expo/vector-icons', async () => (await import('@/dev/testkit/mocks/icons')).createExpoVectorIconsMock());
vi.mock('@/hooks/session/useUserMessageHistory', () => ({
    useUserMessageHistoryRemoteEntries: () => ({
        rows: [],
        hasMore: false,
        nextBeforeSeq: null,
        pagesLoaded: 0,
        pendingEncryption: false,
        requestNextPage: () => {},
    }),
}));

// Load the cold runtime graph after the hoisted transport boundaries, before
// per-test setup. Each test still restores the canonical Sync require bridge.
await loadSyncSingletonForTests();
beforeEach(loadSyncSingletonForTests);

const SCREEN_TEST_ID = 'session-transcript-navigation-screen';
const ENTRY_TEST_ID = 'session-transcript-navigation-entry:session-1:user-turn:3';

function userMessage(id: string, seq: number, text: string): Message {
    return {
        id,
        localId: null,
        seq,
        createdAt: seq * 1000,
        kind: 'user-text',
        text,
        displayText: text,
    } as unknown as Message;
}

async function seedTranscript() {
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { createReducer } = await import('@happier-dev/session-core/reducer');
    const { localSettingsParse } = await import('@/sync/domains/settings/localSettings');
    const messages = [userMessage('m3', 3, 'Run the tests')];
    const messagesById = Object.fromEntries(messages.map((message) => [message.id, message]));
    storage.setState({ localSettings: localSettingsParse({}), sessionMessages: { 'session-1': {
        messageIdsOldestFirst: messages.map((message) => message.id), messagesById, messagesMap: messagesById,
        reducerState: createReducer(), latestThinkingMessageId: null, latestThinkingMessageActivityAtMs: null,
        messagesVersion: 1, isLoaded: true,
    } } });
}

/**
 * Mirrors the cockpit tab navigator: it owns the visible surface, so a switch really does
 * unmount the navigation surface the way it does on the phone.
 *
 * Built lazily: the module mocks above are only installed once this file's body has run,
 * so the cockpit tree must not be imported from the static import list.
 */
const REVIEW_PLUGIN_ID = 'acme.review';
const REVIEW_PLUGIN_SURFACE = `plugin:${REVIEW_PLUGIN_ID}:review-panel` as SessionMobileSurface;

function createCockpitPluginProjection(input: Readonly<{
    includePhoneRejectedRightPane?: boolean;
}> = {}) {
    const binding = normalizePluginUiDestinationBindingV1({
        pluginId: REVIEW_PLUGIN_ID,
        destinationId: 'review-panel',
        rendererId: 'review-panel',
        container: 'rightSidebarTab',
        target: { kind: 'session', sessionIdPath: '/session/id' },
    });
    if (!binding) throw new Error('cockpit plugin fixture must be admitted');
    const placement = {
        id: `surfacePlacement:${REVIEW_PLUGIN_ID}:review-panel`,
        pluginId: REVIEW_PLUGIN_ID,
        contributionKind: 'surfacePlacement' as const,
        descriptorId: 'review-panel',
        occurrenceId: 'review-install-occurrence',
        binding,
        target: binding.target,
        renderer: { kind: 'reactNative' as const, contributionId: 'review-panel' },
        display: { developerFallback: 'Review' },
        headerActions: [],
        availability: { state: 'available' as const, reason: 'available', diagnostics: [] },
        hostOrigin: {
            machineId: 'machine-1',
            serverId: 'server-1',
            interactionEnabled: true,
            // The canonical union producer stamps projection phase; currentness
            // is never inferred from the model or the interaction boolean.
            phase: 'current' as const,
            executionOrigin: {
                serverIdentityId: 'srv_account_one',
                materializationRef: {
                    pluginId: REVIEW_PLUGIN_ID,
                    machineId: 'machine-1',
                    materializationId: 'review-install-a',
                },
            } satisfies PluginMachineExecutionOriginV1,
        },
    };
    const rejectedPaneBinding = input.includePhoneRejectedRightPane
        ? normalizePluginUiDestinationBindingV1({
            pluginId: REVIEW_PLUGIN_ID,
            destinationId: 'review-pane',
            rendererId: 'review-pane',
            container: 'rightPane',
            target: { kind: 'session', sessionIdPath: '/session/id' },
            instancePolicy: 'multiple',
        })
        : null;
    if (input.includePhoneRejectedRightPane && !rejectedPaneBinding) {
        throw new Error('cockpit rejected-pane fixture must be admitted before runtime form-factor filtering');
    }
    const rejectedPanePlacement = rejectedPaneBinding
        ? {
            ...placement,
            id: `surfacePlacement:${REVIEW_PLUGIN_ID}:review-pane`,
            descriptorId: 'review-pane',
            binding: rejectedPaneBinding,
            target: rejectedPaneBinding.target,
            renderer: { kind: 'reactNative' as const, contributionId: 'review-pane' },
        }
        : null;
    return Object.freeze({
        ...EMPTY_PLUGIN_UI_PROJECTION,
        generation: 4,
        translationsByPluginId: Object.freeze({}),
        sessionHeaderActionsById: Object.freeze({}),
        hostedWebById: Object.freeze({}),
        reactNativeBundlesById: Object.freeze({}),
        surfacePlacementsById: Object.freeze({
            [placement.id]: placement,
            ...(rejectedPanePlacement ? { [rejectedPanePlacement.id]: rejectedPanePlacement } : {}),
        }),
        unknownEntriesById: Object.freeze({}),
    } satisfies PluginUiProjectionModel);
}

async function loadCockpitHarness(): Promise<React.ComponentType<Readonly<{
    events: string[];
    initialSurface?: SessionMobileSurface;
    routeServerId?: string;
    presentPanes?: boolean;
    enclosingBinding?: import('@/components/plugins/surfaces/pluginSurfaceDestinationNavigation').PluginSurfaceDestinationNavigationBinding;
}>>> {
    const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
    const { PresentedDetailNavigationProvider } = await import('@/components/appShell/rightSidebar/usePresentedDetailNavigation');
    const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
    const { SessionCockpitSurfaceNavigationProvider } = await import('./SessionCockpitSurfaceNavigation');
    const { SessionCockpitPanePresentationBoundary } = await import('./SessionCockpitTabNavigator');
    const { SessionCockpitSurfaceScreen } = await import('./SessionCockpitSurfaceScreen');
    const { PluginSurfacePaneLaunchScope, PluginSurfaceDestinationNavigationBindingProvider } = await import('@/components/plugins/surfaces/pluginSurfaceDestinationNavigation');
    const { SessionBoardContinuityProvider } = await import('@/components/sessions/board/SessionBoardContinuity');

    return function CockpitHarness(props: Readonly<{
        events: string[];
        initialSurface?: SessionMobileSurface;
        routeServerId?: string;
        presentPanes?: boolean;
        enclosingBinding?: import('@/components/plugins/surfaces/pluginSurfaceDestinationNavigation').PluginSurfaceDestinationNavigationBinding;
    }>) {
        const [surface, setSurface] = React.useState<SessionMobileSurface>(props.initialSurface ?? 'navigation');
        const switchSurface = React.useCallback((next: SessionMobileSurface) => {
            props.events.push(`surface:${next}`);
            setSurface(next);
        }, [props.events]);
        const content = (
            <SessionBoardContinuityProvider sessionId="session-1" serverId={props.routeServerId ?? "server-1"}>
                <SessionCockpitSurfaceScreen
                    catalog={resolveSessionCockpitMobileCatalog({ terminalTabAvailable: false,
                        pluginPlacements: cockpitPluginProjectionState.value.pluginUiProjection
                            ? selectPluginRightSidebarTabPlacements(cockpitPluginProjectionState.value.pluginUiProjection, 'session') : [],
                        runtimeAdmission: { platform: cockpitPluginProjectionState.value.platform, formFactor: cockpitDeviceType.value === 'phone' ? 'phone' : 'tablet' },
                    })}
                    sessionId="session-1"
                    routeHydrationState={{ kind: 'available', sessionId: 'session-1', serverId: props.routeServerId ?? 'server-1' }}
                    scopeId="session:session-1"
                    surface={surface}
                    terminalTabAvailable={false}
                />
            </SessionBoardContinuityProvider>
        );

        return (
            <PresentedDetailNavigationProvider><AppPaneProvider>
                <PluginSurfaceDestinationNavigationBindingProvider binding={props.enclosingBinding}>
                <SessionCockpitChromeRegistryProvider>
                    <SessionCockpitSurfaceNavigationProvider value={{ switchSurface, returnToPreviousSurface: () => switchSurface('chat') }}>
                        <PluginSurfacePaneLaunchScope>
                            {props.presentPanes ? (
                                <SessionCockpitPanePresentationBoundary cockpit scopeId="session:session-1"
                                    sessionId="session-1" serverId={props.routeServerId ?? 'server-1'} catalog={[]}
                                    navigate={switchSurface} commitSurface={() => {}}>
                                    {content}
                                </SessionCockpitPanePresentationBoundary>
                            ) : content}
                        </PluginSurfacePaneLaunchScope>
                    </SessionCockpitSurfaceNavigationProvider>
                </SessionCockpitChromeRegistryProvider>
                </PluginSurfaceDestinationNavigationBindingProvider>
            </AppPaneProvider></PresentedDetailNavigationProvider>
        );
    };
}

/**
 * Publishes the exact Home's `sessions.board` answer through the canonical
 * feature owner. Board and Companion are one Lane 08 destination family, so the
 * same bit decides both; nothing here mocks the decision hook.
 */
async function primeSessionBoardFeature(enabled: boolean, serverId = 'server-1'): Promise<void> {
    const { primeServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
    const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
    const { tryWriteServerEnabledBitInPlace} = await import('@happier-dev/protocol/features/serverEnabledBit');
    const features = createRootLayoutFeaturesResponse();
    if (!tryWriteServerEnabledBitInPlace(features, 'sessions.board', enabled)) {
        throw new Error('The sessions.board bit could not be written by its own writer');
    }
    primeServerFeaturesSnapshot({ serverId, snapshot: { status: 'ready', features } });
}

async function restoreCockpitAccount() {
    const { restoreServerAccountForTest } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
    const { createEmptyAccountBootstrapHttpResponse } = await import('@/dev/testkit/fixtures/accountBootstrapHttpBoundary');
    const { createPlainAccountEncryptionCurrentnessFixture } = await import('@/dev/testkit/fixtures/accountEncryptionCurrentness');
    const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
    const { AccountProfileSchema } = await import('@happier-dev/protocol/account/profile');
    return restoreServerAccountForTest({ serverUrl: 'https://cockpit-keys.test', serverIdentityId: 'srv_cockpit_keys',
        request: async (url, init) => {
            const path = new URL(String(url)).pathname;
            if (path === '/v1/features' || path === '/v1/features/authenticated') {
                const features = createRootLayoutFeaturesResponse();
                return Response.json({ ...features, capabilities: { ...features.capabilities, serverIdentity: { serverIdentityId: 'srv_cockpit_keys' } } });
            }
            if (path === '/v1/account/profile') return Response.json(AccountProfileSchema.parse({ id: 'account-a' }));
            if (path === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 1 });
            if (path === '/v1/account/encryption/currentness') return Response.json(createPlainAccountEncryptionCurrentnessFixture());
            if (path === '/v2/account/settings') return Response.json({ content: { t: 'plain', v: {} }, version: 0 });
            return createEmptyAccountBootstrapHttpResponse(path, init);
        } });
}

describe('SessionCockpitSurfaceScreen navigation surface', () => {
    it('opens phone-only detail destinations through assigned keyboard commands', async () => {
        const { KeyboardShortcutProvider, useKeyboardCommand } = await import('@/keyboard/KeyboardShortcutProvider');
        let command: ReturnType<typeof useKeyboardCommand>;
        function Commands() { command = useKeyboardCommand(); return null; }
        const Harness = await loadCockpitHarness();
        const account = await restoreCockpitAccount();
        await primeSessionBoardFeature(true);
        vi.stubGlobal('window', new EventTarget());
        const events: string[] = [];
        const screen = await renderScreen(<KeyboardShortcutProvider handlers={{}}><Commands /><Harness events={events} routeServerId="srv_cockpit_keys" /></KeyboardShortcutProvider>);
        try {
            for (const [tab, surface] of [['tabs', 'tabs'], ['companion', 'companion'], ['files', 'browse'], ['chat', 'chat']] as const) {
                await act(async () => { expect(command(`session.panel.${tab}.open`)).toBe(true); });
                await vi.waitFor(() => expect(events.at(-1)).toBe(`surface:${surface}`));
            }
            expect(command('session.panel.discussionDetails.open')).toBe(false);
        } finally { await screen.unmount(); await account.dispose(); vi.unstubAllGlobals(); }
    });

    it('opens the Session phone customizer from its selected main column Action', async () => {
        const Harness = await loadCockpitHarness();
        const screen = await renderScreen(<Harness events={[]} />);
        try {
            const { readShellColumnActionOwner } = await import('@/sync/ops/actions/scopeActionFamily');
            const { Modal } = await import('@/modal');
            await act(async () => { await readShellColumnActionOwner('main')?.openNavigationCustomizer?.(); });
            const config = vi.mocked(Modal.show).mock.calls.at(-1)?.[0];
            expect(config?.props).toMatchObject({ pageKind: 'session', device: 'phone', testID: 'session-navigation-customizer' });
            const props = config?.props as import('@/components/ui/navigation/NavigationPlacementCustomizer').DetailNavigationCustomizerProps;
            expect(props.phone[0]?.fixedItems).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'chat' })]));
        } finally { await screen.unmount(); }
    });
    beforeEach(async () => {
        await loadSyncSingletonForTests();
        standardCleanup();
        persistedStorage.clear();
        await seedTranscript();
        await primeSessionBoardFeature(true);
        cockpitPluginProjectionState.value = {
            pluginUiProjection: null,
            machineId: null,
            serverId: null,
            interactionEnabled: false,
            platform: 'web',
            phase: 'establishing',
        };
        cockpitDeviceType.value = 'phone';
        canonicalSessionPluginRuntime.values = [];
        cockpitNavigatorState.activeSurface = 'chat';
        cockpitNavigatorState.pathname = '/session/session-1';
        cockpitNavigatorState.goBack = null;
        cockpitNavigatorState.unhandledActions = [];
        cockpitNavigatorState.hardwareBackHandlers = [];
        cockpitNavigatorState.platformOS = 'web';
        await setPaneUrl(null);
        const { transcriptNavigationPaneStore } = await import('@/components/sessions/transcript/navigation/transcriptNavigationPaneStore');
        transcriptNavigationPaneStore.set('session-1', null);
    });


    it('presents pane opens and repeated Details reveals through the retained phone navigator', async () => {
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('./SessionCockpitShell');
        const { createSessionScmReviewDetailsTab } = await import('@/components/sessions/panes/details/sessionDetailsTabBuilders');
        const screen = await renderScreen(
            <AppPaneProvider><SessionCockpitChromeRegistryProvider>
                <SessionCockpitShell surface="chat" routeServerId="server-1" scopeId="session:session-1" sessionId="session-1" terminalTabAvailable={false} />
            </SessionCockpitChromeRegistryProvider></AppPaneProvider>,
        );
        const chat = () => screen.tree.findAllByType('SessionView' as never)[0]!;
        const pane = () => chat().props.pane as import('@/components/appShell/panes/hooks/useAppPaneScope').AppPaneScopeApi;
        await act(async () => chat().props.setComposerDraft('keep my draft'));
        await act(async () => pane().openRight({ tabId: 'git' }));
        expect(cockpitNavigatorState.activeSurface).toBe('git');
        await act(async () => pane().openDetailsTab(createSessionScmReviewDetailsTab()));
        expect(cockpitNavigatorState.activeSurface).toBe('tabs');
        await act(async () => cockpitNavigatorState.goBack?.());
        expect(cockpitNavigatorState.activeSurface).toBe('git');
        await act(async () => pane().openDetailsTab(createSessionScmReviewDetailsTab()));
        expect(cockpitNavigatorState.activeSurface).toBe('tabs');
        await act(async () => pane().setRightTab('services'));
        await act(async () => {
            pane().setRightTab('git');
            pane().openRight();
        });
        expect(cockpitNavigatorState.activeSurface).toBe('git');
        expect(chat().props.composerDraft).toBe('keep my draft');
    });

    // Reproduced live at 390: on Git, Companion, Terminal and Chat all landed back on Git. The right tab only
    // followed the surface after a render, so the URL sync wrote `right=git` back and the navigator obeyed it.
    it('moves the right tab with a tab press, so nothing can send the person back to where they just left', async () => {
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider, useSessionCockpitChromeRegistration } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('./SessionCockpitShell');
        const { useAppPaneContext } = await import('@/components/appShell/panes/AppPaneContext');
        let chrome: ReturnType<typeof useSessionCockpitChromeRegistration> = null;
        let readPaneState: () => Readonly<{ scopes: Record<string, { right: { isOpen: boolean } } | undefined> }> = () => ({ scopes: {} });
        const ReadChrome = () => {
            chrome = useSessionCockpitChromeRegistration();
            readPaneState = useAppPaneContext((value) => value.getReadState) as typeof readPaneState;
            return null;
        };
        const screen = await renderScreen(
            <AppPaneProvider><SessionCockpitChromeRegistryProvider>
                <ReadChrome />
                <SessionCockpitShell surface="chat" routeServerId="server-1" scopeId="session:session-1" sessionId="session-1" terminalTabAvailable />
            </SessionCockpitChromeRegistryProvider></AppPaneProvider>,
        );
        const pane = () => screen.tree.findAllByType('SessionView' as never)[0]!.props.pane as import('@/components/appShell/panes/hooks/useAppPaneScope').AppPaneScopeApi;
        await act(async () => pane().openRight({ tabId: 'git' }));
        expect(cockpitNavigatorState.activeSurface).toBe('git');

        // Read in the same tick as the press: this is what the URL sync sees before anything re-renders.
        let rightDuringPress: boolean | undefined;
        await act(async () => {
            (chrome as NonNullable<typeof chrome>).switchSurface('companion');
            rightDuringPress = readPaneState().scopes['session:session-1']?.right.isOpen;
        });
        expect(rightDuringPress).toBe(false);
        expect(cockpitNavigatorState.activeSurface).toBe('companion');

        await act(async () => { await (chrome as NonNullable<typeof chrome>).switchSurface('terminal'); });
        expect(pane().scopeState?.right?.activeTabId).toBe('terminal');
        expect(cockpitNavigatorState.activeSurface).toBe('terminal');
    });

    // The other half of the same live bug: every openRight presents its tab, so a scene re-asserting its own tab
    // whenever the pane moved pulled the person back to it, while the URL sync was closing it behind them.
    it('mirrors the right tab when a scene takes focus, not whenever the pane moves', async () => {
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('./SessionCockpitShell');
        const screen = await renderScreen(
            <AppPaneProvider><SessionCockpitChromeRegistryProvider>
                <SessionCockpitShell surface="git" routeServerId="server-1" scopeId="session:session-1" sessionId="session-1" terminalTabAvailable />
            </SessionCockpitChromeRegistryProvider></AppPaneProvider>,
        );
        const pane = () => screen.tree.findAllByType('SessionView' as never)[0]!.props.pane as import('@/components/appShell/panes/hooks/useAppPaneScope').AppPaneScopeApi;
        expect(pane().scopeState?.right?.activeTabId).toBe('git');
        await act(async () => pane().closeRight());
        expect(pane().scopeState?.right?.isOpen).toBe(false);
    });

    it('keeps the bare Details destination selected over retained Work URL state', async () => {
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('./SessionCockpitShell');
        cockpitNavigatorState.pathname = '/session/session-1/details';
        const render = () => (
            <AppPaneProvider><SessionCockpitChromeRegistryProvider>
                <SessionCockpitShell surface="tabs" routeServerId="server-1" scopeId="session:session-1" sessionId="session-1"
                    terminalTabAvailable={false} />
            </SessionCockpitChromeRegistryProvider></AppPaneProvider>
        );
        await setPaneUrl({ rightTabId: 'agents' });
        const screen = await renderScreen(render());
        expect(cockpitNavigatorState.activeSurface).toBe('tabs');
        const pane = screen.tree.findAllByType('SessionView' as never)[0]!.props.pane as import('@/components/appShell/panes/hooks/useAppPaneScope').AppPaneScopeApi;
        await act(async () => pane.setRightTab('agents'));
        expect(cockpitNavigatorState.activeSurface).toBe('agents');
        await setPaneUrl(null);
        expect(cockpitNavigatorState.activeSurface, 'A retained-sidebar echo must not undo the explicit return to Work').toBe('agents');
    });

    it('retains the desktop companion through a wide phone wide round trip', async () => {
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('./SessionCockpitShell');
        const render = (experience: 'cockpit' | 'classic') => (
            <AppPaneProvider><SessionCockpitChromeRegistryProvider>
                <SessionCockpitShell experience={experience} surface="chat" routeServerId="server-1"
                    scopeId="session:session-1" sessionId="session-1" terminalTabAvailable={false} />
            </SessionCockpitChromeRegistryProvider></AppPaneProvider>
        );
        cockpitDeviceType.value = 'tablet';
        const screen = await renderScreen(render('classic'));
        const pane = () => screen.tree.findAllByType('SessionView' as never)[0]!.props.pane as import('@/components/appShell/panes/hooks/useAppPaneScope').AppPaneScopeApi;
        await act(async () => pane().openRight({ tabId: 'agents' }));
        expect(pane().scopeState?.right).toMatchObject({ isOpen: true, activeTabId: 'agents' });
        cockpitDeviceType.value = 'phone';
        await screen.update(render('cockpit'));
        expect(pane().scopeState?.right).toMatchObject({ isOpen: true, activeTabId: 'agents' });
        cockpitDeviceType.value = 'tablet';
        await screen.update(render('classic'));
        expect(pane().scopeState?.right).toMatchObject({ isOpen: true, activeTabId: 'agents' });
        await screen.unmount();
    });

    it('retains contributed Details through a phone wide phone viewport round trip', async () => {
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('./SessionCockpitShell');
        const render = (experience: 'cockpit' | 'classic') => (
            <AppPaneProvider><SessionCockpitChromeRegistryProvider>
                <SessionCockpitShell experience={experience} surface="chat" routeServerId="server-1"
                    scopeId="session:session-1" sessionId="session-1" terminalTabAvailable={false} />
            </SessionCockpitChromeRegistryProvider></AppPaneProvider>
        );
        const screen = await renderScreen(render('cockpit'));
        const pane = () => screen.tree.findAllByType('SessionView' as never)[0]!.props.pane as import('@/components/appShell/panes/hooks/useAppPaneScope').AppPaneScopeApi;
        await act(async () => pane().openDetailsTab({ key: 'plugin-example:details', kind: 'plugin', title: 'Example details',
            resource: { kind: 'plugin', pluginId: 'example.plugin', surfaceId: 'details' } }));
        expect(cockpitNavigatorState.activeSurface).toBe('tabs');
        expect(pane().scopeState?.details.isOpen).toBe(true);
        await screen.update(render('classic'));
        expect(pane().scopeState?.details.isOpen).toBe(true);
        await screen.update(render('cockpit'));
        expect(cockpitNavigatorState.activeSurface).toBe('tabs');
        expect(pane().scopeState?.details.isOpen).toBe(true);
        expect(pane().scopeState?.details.activeTabKey).toBe('plugin-example:details');
        // A subsequent explicit return to Chat still retires its pane presentation.
        await act(async () => cockpitNavigatorState.goBack?.());
        expect(cockpitNavigatorState.activeSurface).toBe('chat');
        expect(pane().scopeState?.details.isOpen).toBe(false);
        await screen.unmount();
    });

    it.each([true, false])('restores phone Details without an unhandled RESET when the admitted catalog changes while wide (Board initially %s)', async (initialBoard) => {
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('./SessionCockpitShell');
        const render = (experience: 'cockpit' | 'classic') => (
            <AppPaneProvider><SessionCockpitChromeRegistryProvider>
                <SessionCockpitShell experience={experience} surface="tabs" routeServerId="server-1"
                    scopeId="session:session-1" sessionId="session-1" terminalTabAvailable={false} />
            </SessionCockpitChromeRegistryProvider></AppPaneProvider>
        );
        await primeSessionBoardFeature(initialBoard);
        const screen = await renderScreen(render('cockpit'));
        await screen.update(render('classic'));
        await act(async () => primeSessionBoardFeature(!initialBoard));
        await screen.update(render('cockpit'));
        expect(cockpitNavigatorState.unhandledActions).toEqual([]);
        expect(cockpitNavigatorState.activeSurface).toBe('tabs');
        await screen.unmount();
    });

    it('presents a changed pane URL even when the persisted initial surface is Chat, without trapping phone Back', async () => {
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('./SessionCockpitShell');
        const { parseSessionPaneUrlState } = await import('@/components/sessions/panes/url/sessionPaneUrlState');
        await renderScreen(<AppPaneProvider><SessionCockpitChromeRegistryProvider>
            <SessionCockpitShell surface="chat" routeServerId="server-1" scopeId="session:session-1" sessionId="session-1"
                terminalTabAvailable={false} />
        </SessionCockpitChromeRegistryProvider></AppPaneProvider>);
        await setPaneUrl(parseSessionPaneUrlState({ details: 'scmReview', view: 'walkthrough' }));
        expect(cockpitNavigatorState.activeSurface).toBe('tabs');
        await act(async () => cockpitNavigatorState.goBack?.());
        expect(cockpitNavigatorState.activeSurface).toBe('chat');
    });

    it('presents an App panel beside the Session on phone with that Session\'s exact machine default', async () => {
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { AppShellPluginUiProjectionValueProvider } = await import('@/components/appShell/plugins/AppShellPluginUiProjection');
        const { SessionCockpitChromeRegistryProvider } = await import('@/components/workspaceCockpit/session/SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('@/components/workspaceCockpit/session/SessionCockpitShell');
        const { EMPTY_PLUGIN_UI_PROJECTION } = await import('@/sync/domains/plugins/ui/projection');
        const original = createCockpitPluginProjection();
        const source = Object.values(original.surfacePlacementsById)[0]!;
        const binding = normalizePluginUiDestinationBindingV1({ pluginId: REVIEW_PLUGIN_ID, destinationId: 'review-panel',
            rendererId: 'review-panel', container: 'rightSidebarTab', target: { kind: 'app' } });
        if (!binding) throw new Error('App panel fixture must be admitted');
        const placement = { ...source, binding, target: binding.target, headerActions: [] };
        const projection = { ...EMPTY_PLUGIN_UI_PROJECTION, ...original, surfacePlacementsById: { [placement.id]: placement } };
        const screen = await renderScreen(
            <AppShellPluginUiProjectionValueProvider value={{ pluginUiProjection: projection, pluginBrowserProjection: null,
                phase: 'current', interactionEnabled: true, machineId: null, serverId: null, platform: 'web', accountLifetime: null,
                reloadConnectedAccountProjection() {}, clientExecutableActivation: { status: 'ready' }, reloadClientExecutables() {} }}>
                <AppPaneProvider><SessionCockpitChromeRegistryProvider>
                    <SessionCockpitShell surface="chat" routeServerId="server-1" scopeId="session:session-1" sessionId="session-1" terminalTabAvailable={false} />
                </SessionCockpitChromeRegistryProvider></AppPaneProvider>
            </AppShellPluginUiProjectionValueProvider>,
        );
        const chat = screen.tree.findAllByType('SessionView' as never)[0]!;
        await act(async () => chat.props.pane.selectRightDestination({ kind: 'plugin', destination: binding.destination }));
        expect(cockpitNavigatorState.activeSurface).toBe(REVIEW_PLUGIN_SURFACE);
        const host = screen.tree.findByType('PluginSurfacePlacementHost' as never);
        expect(host.props.placement.binding.targetKind).toBe('app');
        expect(host.props.contextualExecutionTarget).toEqual({ serverIdentityId: 'server-1', machineId: 'machine-1' });
        await screen.unmount();
    });

    it('closes the full Companion with Escape and returns to Chat', async () => {
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('./SessionCockpitShell');
        const { dispatchEscapeToLayerStack } = await import('@/keyboard/escape');
        await renderScreen(
            <AppPaneProvider>
                <SessionCockpitChromeRegistryProvider>
                    <SessionCockpitShell surface="companion" routeServerId="server-1" scopeId="session:session-1"
                        sessionId="session-1" terminalTabAvailable={false} />
                </SessionCockpitChromeRegistryProvider>
            </AppPaneProvider>,
        );
        expect(cockpitNavigatorState.activeSurface).toBe('companion');
        await act(async () => { dispatchEscapeToLayerStack({ key: 'Escape' }); });
        expect(cockpitNavigatorState.activeSurface).toBe('chat');
    });

    it('routes repeated Companion work reveals to the separate Chat scene without losing its draft', async () => {
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('./SessionCockpitShell');
        const renderNavigator = (serverId: string, sessionId: string) => (
            <AppPaneProvider>
                <SessionCockpitChromeRegistryProvider>
                    <SessionCockpitShell
                        surface="companion"
                        routeServerId={serverId}
                        scopeId={`session:${sessionId}`}
                        sessionId={sessionId}
                        terminalTabAvailable={false}
                    />
                </SessionCockpitChromeRegistryProvider>
            </AppPaneProvider>
        );
        const screen = await renderScreen(renderNavigator('server-1', 'session-1'));
        const companion = screen.tree.findByType('SessionCompanionScreen' as never);
        const destinations = companion.props.summaryDestinations as Readonly<{ work: () => void }>;
        const chatScene = screen.findByTestId('session-cockpit-scene:chat');
        if (!chatScene) throw new Error('The production navigator did not mount Chat');
        const readChat = () => chatScene.findByType('SessionView' as never);
        expect(readChat().props.openWorkStateRequestKey).toBeNull();

        await act(async () => destinations.work());

        expect(cockpitNavigatorState.activeSurface).toBe('chat');
        expect(readChat().props.openWorkStateRequestKey).toBe(1);

        await act(async () => readChat().props.setComposerDraft('keep my draft'));
        await act(async () => cockpitNavigatorState.goBack?.());
        expect(cockpitNavigatorState.activeSurface).toBe('companion');
        await act(async () => destinations.work());

        expect(cockpitNavigatorState.activeSurface).toBe('chat');
        expect(readChat().props.openWorkStateRequestKey).toBe(2);
        expect(readChat().props.composerDraft).toBe('keep my draft');

        await screen.update(renderNavigator(' server-1 ', 'session-1'));
        expect(readChat().props.composerDraft).toBe('keep my draft');
        expect(readChat().props.openWorkStateRequestKey).toBe(2);

        await screen.update(renderNavigator('server-2', 'session-1'));
        expect(screen.findByTestId('session-cockpit-scene:chat')?.findByType('SessionView' as never).props.openWorkStateRequestKey).toBeNull();
        await act(async () => screen.tree.findByType('SessionCompanionScreen' as never).props.summaryDestinations.work());
        await screen.update(renderNavigator('server-2', 'session-2'));
        expect(screen.findByTestId('session-cockpit-scene:chat')?.findByType('SessionView' as never).props.openWorkStateRequestKey).toBeNull();
    });

    it('mounts Board and Companion through the resolved exact Home when the route has no server hint', async () => {
        const CockpitHarness = await loadCockpitHarness();
        const boardScreen = await renderScreen(
            <CockpitHarness events={[]} initialSurface={'board' as SessionMobileSurface} />,
        );
        const board = boardScreen.tree.findByType('SessionBoardPane' as never);

        expect(board.props.serverId).toBe('server-1');
        expect(board.props.pluginRuntime).toBeUndefined();
        expect(board.props.callerHostedHtmlRuntime).toBeUndefined();
        expect(canonicalSessionPluginRuntime.values)
            .toContain(boardScreen.tree.findByType('SessionView' as never).props.sessionPluginRuntime);

        standardCleanup();
        const companionScreen = await renderScreen(
            <CockpitHarness events={[]} initialSurface={'companion' as SessionMobileSurface} />,
        );
        expect(companionScreen.tree.findByType('SessionCompanionScreen' as never).props.address)
            .toEqual({ serverId: 'server-1', sessionId: 'session-1' });
    });

    it('serves a retained Companion destination on a Home without Board', async () => {
        // Companion has no feature bit of its own and its first-party Session
        // Summary is composed from Session facts alone, so a Home whose
        // `sessions.board` answer is missing, malformed or false still opens the
        // destination. Only the Board content it can present follows that answer.
        await primeSessionBoardFeature(false);
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(
            <CockpitHarness events={[]} initialSurface={'companion' as SessionMobileSurface} />,
        );

        expect(screen.findByTestId('session-companion-screen')).toBeTruthy();
        expect(screen.findByTestId('session-board-screen')).toBeNull();
    });

    it('keeps the Companion route mounted across a live Board decision change', async () => {
        // The canonical feature owner publishes a new answer for this exact Home
        // while the Companion destination is the current route. Companion stays
        // in place on every answer; the Board destination is the one that follows.
        const CockpitHarness = await loadCockpitHarness();
        await primeSessionBoardFeature(false);
        const screen = await renderScreen(
            <CockpitHarness events={[]} initialSurface={'companion' as SessionMobileSurface} />,
        );
        expect(screen.findByTestId('session-companion-screen')).toBeTruthy();

        await act(async () => { await primeSessionBoardFeature(true); });
        expect(screen.findByTestId('session-companion-screen')).toBeTruthy();

        await act(async () => { await primeSessionBoardFeature(false); });
        expect(screen.findByTestId('session-companion-screen')).toBeTruthy();
    });

    it('publishes the exact mobile Companion reveal destination to the Board host', async () => {
        const events: string[] = [];
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(
            <CockpitHarness events={events} initialSurface={'board' as SessionMobileSurface} />,
        );
        const board = screen.tree.findByType('SessionBoardPane' as never);
        const port = board.props.companionRevealPort;

        expect(port?.address).toEqual({ serverId: 'server-1', sessionId: 'session-1' });
        await act(async () => port?.revealAfterMutation({
            previous: {
                v: 1,
                visible: false,
                collapsed: false,
                edge: 'trailing',
                density: 'comfortable',
                items: [],
            },
            applied: {
                v: 1,
                visible: true,
                collapsed: false,
                edge: 'trailing',
                density: 'comfortable',
                items: [{ kind: 'widget', widgetId: 'item-1' }],
            },
        }));

        expect(events).toContain('surface:companion');
        expect(screen.tree.findByType('SessionCompanionScreen' as never).props.address)
            .toEqual({ serverId: 'server-1', sessionId: 'session-1' });
    });

    it('keeps an expanded Board item in the mobile Board surface and returns to the same Board', async () => {
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(
            <CockpitHarness events={[]} initialSurface={'board' as SessionMobileSurface} />,
        );
        let board = screen.tree.findByType('SessionBoardPane' as never);

        await act(async () => board.props.onReadFullItem('item-1'));
        board = screen.tree.findByType('SessionBoardPane' as never);
        expect(board.props.focusedItemId).toBe('item-1');

        await act(async () => board.props.onLeaveFocusedItem());
        board = screen.tree.findByType('SessionBoardPane' as never);
        expect(board.props.focusedItemId).toBeNull();
        expect(screen.findByTestId('session-board-screen')).toBeTruthy();
    });

    it.each([
        ['the full-screen Board', 'board', 'session-board-screen'],
        ['a Details page', 'tabs', 'session-details-screen'],
    ] as const)('reveals Chat with the Explore draft staged from %s', async (_name, initialSurface, screenTestID) => {
        const { createComposerPresentationHostHandlers, createComposerPresentationTransactionApplier, readSessionDraftComposerSnapshot } =
            await import('@/components/sessions/presentation/sessionComposerPresentationTargets');
        const { getActiveServerAccountScope } = await import('@/sync/domains/scope/activeServerAccountScope');
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { createSessionFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const { PluginUiReadComposerResultV1Schema, PluginUiApplyComposerResultV1Schema, PluginUiFocusComposerResultV1Schema } =
            await import('@happier-dev/protocol/plugins/ui/client');
        const { createDesignExploreComposer } = await import('../../../../../../packages/plugins/design/src/ui/designExploreComposer');
        const { DESIGN_MIX_ATTACHMENT_ID } = await import('../../../../../../packages/plugins/design/src/actions/designAttachmentIds');
        const { DESIGN_PLUGIN_ID } = await import('@happier-dev/plugins-design/action-ids');
        const { DesignExploreAttachmentValueSchema } = await import('../../../../../../packages/plugins/design/src/artifacts/designExplore');
        const account = await restoreCockpitAccount();
        const scope = getActiveServerAccountScope();
        if (!scope) throw new Error('Expected the signed-in Cockpit fixture');
        const { prepareLocalSessionDraftScope } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        await prepareLocalSessionDraftScope(scope);
        const session = createSessionFixture();
        storage.setState({ sessions: { [session.id]: session } });
        await primeSessionBoardFeature(true, scope.serverId);
        const ref = { kind: 'session' as const, sessionId: session.id };
        const events: string[] = [];
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(<CockpitHarness events={events} initialSurface={initialSurface} routeServerId={scope.serverId} />);
        const attachment = { pluginId: DESIGN_PLUGIN_ID, localId: DESIGN_MIX_ATTACHMENT_ID };
        const attachmentKey = `${attachment.pluginId}/${attachment.localId}`;
        const handlers = createComposerPresentationHostHandlers({
            scope,
            owner: { identity: { pluginId: DESIGN_PLUGIN_ID, localId: 'design-page' }, occurrenceId: 'design-installed', surfaceInstanceKey: 'card-1' },
            transactionApplier: createComposerPresentationTransactionApplier({ composerAttachmentsById: {
                [attachmentKey]: {
                    id: attachmentKey, pluginId: DESIGN_PLUGIN_ID, identity: attachment, occurrenceId: 'design-installed',
                    definition: { id: attachment.localId, title: 'Design selection', icon: 'file', cardinality: 'one', valueSchema: { type: 'object' } },
                    valueValidator: value => DesignExploreAttachmentValueSchema.safeParse(value).success,
                },
            } }),
        });
        function request(
            method: import('@happier-dev/protocol/plugins/ui').PluginUiHostApiRequestEnvelopeV1['method'],
            payload: import('@happier-dev/protocol/plugins/ui').PluginUiJsonValueV1,
        ): import('@happier-dev/protocol/plugins/ui').PluginUiHostApiRequestEnvelopeV1 {
            return { version: 1, requestId: `request:${method}`, method, payload,
                surface: { pluginId: DESIGN_PLUGIN_ID, contributionId: 'design-page', surfaceId: 'card:mounted', placement: 'sessionPane',
                    platform: 'web', channel: 'internal', resourceScope: [], diagnostics: [] } };
        }
        const focusResults: Array<ReturnType<typeof PluginUiFocusComposerResultV1Schema.parse>> = [];
        const explore = createDesignExploreComposer({
            async readComposer(requested) {
                return PluginUiReadComposerResultV1Schema.parse(await handlers.readComposer!(request('readComposer', { ref: requested })));
            },
            async applyComposer(requested, transaction) {
                return PluginUiApplyComposerResultV1Schema.parse(await handlers.applyComposer!(request('applyComposer', { ref: requested, transaction })));
            },
            async focusComposer(requested) {
                const result = PluginUiFocusComposerResultV1Schema.parse(await handlers.focusComposer!(request('focusComposer', { ref: requested })));
                focusResults.push(result);
                return result;
            },
        }, session.id, { signal: new AbortController().signal });
        const draft = { intent: 'explore' as const, mode: 'approaches' as const, parts: [],
            previous: { runId: 'c0dd63be-eb6b-47b6-9c75-4f1439f529ab', round: 1 } };
        try {
            await vi.waitFor(() => expect(screen.findByTestId(screenTestID)).toBeTruthy());
            await act(async () => { await explore.write(draft, { note: 'Try a different layout' }); });
            expect(readSessionDraftComposerSnapshot(ref, scope)).toMatchObject({
                text: 'Try a different layout', attachments: [{ attachment, value: draft }],
            });
            expect(events).toEqual(['surface:chat']);
            expect(screen.findByTestId(screenTestID)).toBeNull();
            expect(focusResults).toEqual([{ status: 'focused' }]);
        } finally { handlers.dispose(); await screen.unmount(); await account.dispose(); }
    });

    it('reveals the exact Companion item when switching to the mobile Board', async () => {
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(
            <CockpitHarness events={[]} initialSurface={'companion' as SessionMobileSurface} />,
        );
        const companion = screen.tree.findByType('SessionCompanionScreen' as never);

        await act(async () => companion.props.onRevealBoardItem('item-1'));

        const board = screen.tree.findByType('SessionBoardPane' as never);
        expect(board.props.focusedItemId).toBe('item-1');
        expect(screen.findByTestId('session-board-screen')).toBeTruthy();
    });

    it('shares focused-item continuity across the production multi-scene navigator and clears it before Board Back', async () => {
        cockpitNavigatorState.platformOS = 'android';
        const { primeServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        const { tryWriteServerEnabledBitInPlace} = await import('@happier-dev/protocol/features/serverEnabledBit');
        const features = createRootLayoutFeaturesResponse();
        if (!tryWriteServerEnabledBitInPlace(features, 'sessions.board', true)) {
            throw new Error('The sessions.board bit could not be written by its own writer');
        }
        primeServerFeaturesSnapshot({ serverId: 'server-1', snapshot: { status: 'ready', features } });
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitTabNavigator } = await import('./SessionCockpitTabNavigator');
        const renderNavigator = (serverId: string, sessionId: string) => (
            <AppPaneProvider>
                <SessionCockpitChromeRegistryProvider>
                    <SessionCockpitTabNavigator
                        initialSurface="chat"
                        routeServerId={serverId}
                        scopeId={`session:${sessionId}`}
                        sessionId={sessionId}
                        terminalTabAvailable={false}
                    />
                </SessionCockpitChromeRegistryProvider>
            </AppPaneProvider>
        );
        const screen = await renderScreen(renderNavigator('server-1', 'session-1'));
        let board = screen.tree.findByType('SessionBoardPane' as never);
        const companion = screen.tree.findByType('SessionCompanionScreen' as never);
        const chatScene = screen.findByTestId('session-cockpit-scene:chat');
        if (!chatScene) throw new Error('The production navigator did not mount the retained Chat scene');
        const continuity = board.props.continuity;
        const removalFocusRequest = { removedViewId: 'view-removed', requestId: 7 };

        await act(async () => {
            continuity.viewSelection.request('view-2');
            continuity.controller.viewRemovalFocusRequest[1](removalFocusRequest);
            continuity.editorDrafts.write('note:item-1', 'draft body');
            continuity.presentationPositions.write('mobileCockpit:view-2', {
                anchorItemId: 'item-1',
                offsetWithinItem: 12,
                absoluteOffset: 180,
            });
            chatScene.findByType('SessionView' as never).props.setComposerDraft('composer draft');
        });

        await act(async () => companion.props.onRevealBoardItem('item-1'));

        board = screen.tree.findByType('SessionBoardPane' as never);
        expect(cockpitNavigatorState.activeSurface).toBe('board');
        expect(board.props.focusedItemId).toBe('item-1');
        expect(board.props.continuity.viewSelection.read()).toBe('view-2');
        expect(board.props.continuity.controller.viewRemovalFocusRequest[0]).toEqual(removalFocusRequest);
        expect(board.props.continuity.editorDrafts.read('note:item-1')).toBe('draft body');
        expect(board.props.continuity.presentationPositions.read('mobileCockpit:view-2')).toEqual({
            anchorItemId: 'item-1',
            offsetWithinItem: 12,
            absoluteOffset: 180,
        });
        expect(chatScene.findByType('SessionView' as never).props.composerDraft).toBe('composer draft');

        await act(async () => {
            expect(cockpitNavigatorState.hardwareBackHandlers.at(-1)?.()).toBe(true);
        });
        board = screen.tree.findByType('SessionBoardPane' as never);
        expect(board.props.focusedItemId).toBeNull();
        expect(cockpitNavigatorState.activeSurface).toBe('board');

        await act(async () => cockpitNavigatorState.goBack?.());
        expect(cockpitNavigatorState.activeSurface).toBe('chat');
        expect(chatScene.findByType('SessionView' as never).props.composerDraft).toBe('composer draft');

        act(() => {
            primeServerFeaturesSnapshot({ serverId: 'server-2', snapshot: { status: 'ready', features } });
        });
        await screen.update(renderNavigator('server-2', 'session-1'));
        board = screen.tree.findByType('SessionBoardPane' as never);
        expect(board.props.focusedItemId).toBeNull();
        expect(board.props.continuity.address).toEqual({ serverId: 'server-2', sessionId: 'session-1' });
        expect(board.props.continuity.viewSelection.read()).toBeNull();
        expect(board.props.continuity.editorDrafts.read('note:item-1')).toBeNull();
        expect(board.props.continuity.presentationPositions.read('mobileCockpit:view-2')).toBeNull();

        await act(async () => {
            screen.tree.findByType('SessionCompanionScreen' as never).props.onRevealBoardItem('item-2');
        });
        expect(screen.tree.findByType('SessionBoardPane' as never).props.focusedItemId).toBe('item-2');

        await screen.update(renderNavigator('server-2', 'session-2'));
        board = screen.tree.findByType('SessionBoardPane' as never);
        expect(board.props.focusedItemId).toBeNull();
        expect(board.props.continuity.address).toEqual({ serverId: 'server-2', sessionId: 'session-2' });
    });

    it('keeps a restoring plugin cockpit destination loading only while projection establishment is active', async () => {
        const CockpitHarness = await loadCockpitHarness();
        const establishing = await renderScreen(
            <CockpitHarness events={[]} initialSurface={REVIEW_PLUGIN_SURFACE} />,
        );

        expect(establishing.findByTestId('plugin-rn-ui-unavailable')).toBeNull();

        standardCleanup();
        cockpitPluginProjectionState.value = {
            ...cockpitPluginProjectionState.value,
            phase: 'unavailable',
        };
        const settled = await renderScreen(
            <CockpitHarness events={[]} initialSurface={REVIEW_PLUGIN_SURFACE} />,
        );

        expect(settled.findByTestId('plugin-rn-ui-unavailable')).toBeTruthy();

        standardCleanup();
        cockpitPluginProjectionState.value = {
            ...cockpitPluginProjectionState.value,
            phase: 'retainedOffline',
        };
        const retainedWithoutDestination = await renderScreen(
            <CockpitHarness events={[]} initialSurface={REVIEW_PLUGIN_SURFACE} />,
        );
        expect(retainedWithoutDestination.findByTestId('plugin-rn-ui-unavailable')).toBeTruthy();
    });

    it('keeps an exact retained-offline plugin destination mounted but interaction-disabled', async () => {
        cockpitPluginProjectionState.value = {
            pluginUiProjection: createCockpitPluginProjection(),
            machineId: 'machine-1',
            serverId: 'server-1',
            interactionEnabled: false,
            platform: 'web',
            phase: 'retainedOffline',
        };
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(
            <CockpitHarness events={[]} initialSurface={REVIEW_PLUGIN_SURFACE} />,
        );

        expect(screen.tree.findByType('PluginSurfacePlacementHost' as never).props)
            .toMatchObject({ projectionInteractionEnabled: false });
        expect(screen.findByTestId('plugin-rn-ui-unavailable')).toBeNull();
    });

    it('renders the session timeline with no transcript host mounted for the session', async () => {
        const { transcriptNavigationPaneStore } = await import('@/components/sessions/transcript/navigation/transcriptNavigationPaneStore');
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(<CockpitHarness events={[]} />);

        expect(screen.findByTestId(SCREEN_TEST_ID)).toBeTruthy();
        expect(screen.findByTestId(ENTRY_TEST_ID)).toBeTruthy();
        expect(screen.getTextContent()).toContain('Run the tests');
        // The surface replaces the transcript subtree, so nothing registered a jump handler.
        expect(transcriptNavigationPaneStore.get('session-1').onEntryPress).toBeNull();
    });

    it('reveals the chat surface before the transcript jump runs', async () => {
        const { transcriptNavigationPaneStore } = await import('@/components/sessions/transcript/navigation/transcriptNavigationPaneStore');
        const events: string[] = [];
        const jumped: Array<{ id: string; seq: number | null }> = [];
        const onEntryPress = vi.fn((entry: { id: string; seq: number | null }) => {
            events.push('jump');
            jumped.push(entry);
            return { status: 'scrolled' as const };
        });

        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(<CockpitHarness events={events} />);
        expect(screen.findByTestId(SCREEN_TEST_ID)).toBeTruthy();

        await screen.pressByTestIdAsync(ENTRY_TEST_ID);

        // The surface really switched, so the navigation screen is gone and the transcript
        // scene is the visible one before anything scrolls it.
        expect(events).toEqual(['surface:chat']);
        expect(screen.findByTestId(SCREEN_TEST_ID)).toBeNull();
        expect(onEntryPress).not.toHaveBeenCalled();

        // The revealed (un-frozen) transcript host republishes its jump handler.
        await act(async () => {
            transcriptNavigationPaneStore.set('session-1', { onEntryPress });
        });
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(onEntryPress).toHaveBeenCalledTimes(1);
        expect(jumped[0]).toMatchObject({ id: 'session-1:user-turn:3', seq: 3 });
        expect(events).toEqual(['surface:chat', 'jump']);
    });

    it('wears the phone pane header as its only header, with no nested close of its own', async () => {
        const events: string[] = [];
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(<CockpitHarness events={events} />);

        // B21 + lab Np: the large title is the surface header; leaving is the navigation bar's back
        // (or Escape, below), never a second close inside the body.
        expect(screen.findByTestId(`${SCREEN_TEST_ID}:header`)).not.toBeNull();
        expect(screen.findByTestId('session-transcript-navigation-close')).toBeNull();
        expect(events).toEqual([]);
    });

    it('exits the navigation surface on Escape from the timeline', async () => {
        const events: string[] = [];
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(<CockpitHarness events={events} />);

        await act(async () => {
            invokeTestInstanceHandler(
                screen.findByTestId('session-transcript-navigation-entry-list'),
                'onKeyDown',
                { nativeEvent: { key: 'Escape' }, preventDefault: () => {} },
            );
        });

        expect(events).toEqual(['surface:chat']);
        expect(screen.findByTestId(SCREEN_TEST_ID)).toBeNull();
    });

    it('hands a Session plugin Browse request to the enclosing App page owner', async () => {
        const projection = createCockpitPluginProjection();
        cockpitPluginProjectionState.value = { pluginUiProjection: projection, machineId: 'machine-1', serverId: 'server-1',
            interactionEnabled: true, platform: 'web', phase: 'current' };
        const { createPluginSurfaceDestinationNavigationBinding } = await import('@/components/plugins/surfaces/pluginSurfaceDestinationNavigation');
        const source = Object.values(projection.surfacePlacementsById)[0]!;
        const binding = normalizePluginUiDestinationBindingV1({ pluginId: REVIEW_PLUGIN_ID, destinationId: 'inventory', rendererId: 'inventory',
            container: 'appPage', target: { kind: 'app' } });
        if (!binding) throw new Error('App page fixture must be admitted');
        const page = { ...source, id: `surfacePlacement:${REVIEW_PLUGIN_ID}:inventory`, descriptorId: 'inventory', binding, target: binding.target,
            hostOrigin: { machineId: 'machine-1', serverId: 'server-1', phase: 'current' as const, interactionEnabled: true } };
        const enclosing = createPluginSurfaceDestinationNavigationBinding({ placements: [page], targetKind: 'app' });
        let presentedPage: string | null = null;
        enclosing.registerOwner({ container: 'appPage', handler: (resolution) => {
            presentedPage = resolution.placement.binding.destination.localId;
            return { ok: true };
        } });
        const Harness = await loadCockpitHarness();
        const screen = await renderScreen(<Harness events={[]} initialSurface={REVIEW_PLUGIN_SURFACE} enclosingBinding={enclosing} />);
        const host = screen.tree.findByType('PluginSurfacePlacementHost' as never);
        await act(async () => {
            await expect(host.props.binding.openSurface({ destination: { pluginId: REVIEW_PLUGIN_ID, localId: 'inventory' } })).resolves.toEqual({ ok: true });
        });
        expect(presentedPage).toBe('inventory');
    });

    it('routes a mounted cockpit plugin tab through the shared qualified resolver', async () => {
        const { restoreServerAccountForTest } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
        const connection = await restoreServerAccountForTest({ serverUrl: 'https://cockpit.example.test', serverIdentityId: 'srv_cockpit' });
        const projection = createCockpitPluginProjection();
        for (const placement of Object.values(projection.surfacePlacementsById)) {
            placement.hostOrigin.serverId = 'srv_cockpit';
            placement.hostOrigin.executionOrigin.serverIdentityId = 'srv_cockpit';
        }
        cockpitPluginProjectionState.value = {
            pluginUiProjection: projection,
            machineId: 'machine-1',
            serverId: 'server-1',
            interactionEnabled: true,
            platform: 'web',
            phase: 'current',
        };
        const events: string[] = [];
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(
            <CockpitHarness events={events} initialSurface={REVIEW_PLUGIN_SURFACE} routeServerId="srv_cockpit" />,
        );
        const host = screen.tree.findByType('PluginSurfacePlacementHost' as never);
        const openSurface = host.props.binding?.openSurface as undefined | ((request: Readonly<{
            destination: { pluginId: string; localId: string };
            input?: unknown;
        }>) => Promise<unknown> | unknown);

        expect(openSurface).toBeTypeOf('function');
        if (!openSurface) throw new Error('cockpit mount did not receive an openSurface handler');
        await act(async () => {
            await expect(openSurface({
                destination: { pluginId: REVIEW_PLUGIN_ID, localId: 'review-panel' },
                input: { issueId: '42' },
            })).resolves.toEqual({ ok: true });
        });

        expect(events).toEqual([`surface:${REVIEW_PLUGIN_SURFACE}`]);
        expect(screen.tree.findByType('PluginSurfacePlacementHost' as never).props.launchInput)
            .toEqual({ issueId: '42' });
        await screen.unmount();
        await connection.dispose();
    });

    it('opens a plugin Details tab from the phone rail and returns through Session Back with its selection kept', async () => {
        const { restoreServerAccountForTest } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
        const connection = await restoreServerAccountForTest({ serverUrl: 'https://cockpit-details.example.test', serverIdentityId: 'srv_cockpit' });
        const source = createCockpitPluginProjection();
        const rail = Object.values(source.surfacePlacementsById)[0]!;
        rail.hostOrigin.serverId = 'srv_cockpit';
        rail.hostOrigin.executionOrigin.serverIdentityId = 'srv_cockpit';
        const binding = normalizePluginUiDestinationBindingV1({ pluginId: REVIEW_PLUGIN_ID, destinationId: 'review-details',
            rendererId: 'review-details', container: 'detailsTab', target: { kind: 'session', sessionIdPath: '/session/id' } });
        if (!binding) throw new Error('Details fixture must be admitted');
        const details = { ...rail, id: `surfacePlacement:${REVIEW_PLUGIN_ID}:review-details`, descriptorId: 'review-details', binding, target: binding.target };
        cockpitPluginProjectionState.value = { pluginUiProjection: { ...source, surfacePlacementsById: {
            ...source.surfacePlacementsById, [details.id]: details,
        } }, machineId: 'machine-1', serverId: 'srv_cockpit', interactionEnabled: true, platform: 'web', phase: 'current' };
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('./SessionCockpitShell');
        const screen = await renderScreen(<AppPaneProvider><SessionCockpitChromeRegistryProvider>
            <SessionCockpitShell surface={REVIEW_PLUGIN_SURFACE} routeServerId="srv_cockpit"
                scopeId="session:session-1" sessionId="session-1" terminalTabAvailable={false} />
        </SessionCockpitChromeRegistryProvider></AppPaneProvider>);
        const host = screen.tree.findByType('PluginSurfacePlacementHost' as never);
        await act(async () => {
            await expect(host.props.binding.openSurface({ destination: binding.destination, input: { statementId: '42' } })).resolves.toEqual({ ok: true });
        });
        expect(cockpitNavigatorState.activeSurface).toBe('tabs');
        expect(screen.tree.findAllByType('SessionDetailsPanel' as never)).toHaveLength(1);
        const currentHeader = () => screen.findByTestId(`session-cockpit-scene:${cockpitNavigatorState.activeSurface}`)!.findByType('SessionView' as never);
        const pane = currentHeader().props.pane as import('@/components/appShell/panes/hooks/useAppPaneScope').AppPaneScopeApi;
        const selection = pane.scopeState?.details.activeTabKey;
        expect(selection).toBeTruthy();
        await act(async () => currentHeader().props.onBackPress());
        expect(cockpitNavigatorState.activeSurface).toBe(REVIEW_PLUGIN_SURFACE);
        expect(pane.scopeState?.details.activeTabKey).toBe(selection);
        await act(async () => currentHeader().props.onBackPress());
        expect(cockpitNavigatorState.activeSurface).toBe('chat');
        await screen.unmount();
        await connection.dispose();
    });

    it('opens a Session Details destination from a phone Board card through the Session resolver, not the App one', async () => {
        const { restoreServerAccountForTest } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
        const connection = await restoreServerAccountForTest({ serverUrl: 'https://cockpit-board.example.test', serverIdentityId: 'srv_cockpit' });
        await primeSessionBoardFeature(true, 'srv_cockpit');
        const source = createCockpitPluginProjection();
        const rail = Object.values(source.surfacePlacementsById)[0]!;
        rail.hostOrigin.serverId = 'srv_cockpit';
        rail.hostOrigin.executionOrigin.serverIdentityId = 'srv_cockpit';
        const binding = normalizePluginUiDestinationBindingV1({ pluginId: REVIEW_PLUGIN_ID, destinationId: 'review-details',
            rendererId: 'review-details', container: 'detailsTab', target: { kind: 'session', sessionIdPath: '/session/id' } });
        if (!binding) throw new Error('Details fixture must be admitted');
        const details = { ...rail, id: `surfacePlacement:${REVIEW_PLUGIN_ID}:review-details`, descriptorId: 'review-details', binding, target: binding.target };
        cockpitPluginProjectionState.value = { pluginUiProjection: { ...source, surfacePlacementsById: {
            ...source.surfacePlacementsById, [details.id]: details,
        } }, machineId: 'machine-1', serverId: 'srv_cockpit', interactionEnabled: true, platform: 'web', phase: 'current' };
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitShell } = await import('./SessionCockpitShell');
        const { createPluginSurfaceDestinationNavigationBinding, PluginSurfaceDestinationNavigationBindingProvider } = await import('@/components/plugins/surfaces/pluginSurfaceDestinationNavigation');
        // The App shell's binding encloses the phone Session, as it does live; it has no Session destinations.
        const app = createPluginSurfaceDestinationNavigationBinding({ placements: [], targetKind: 'app' });
        const screen = await renderScreen(<AppPaneProvider><PluginSurfaceDestinationNavigationBindingProvider binding={app}>
            <SessionCockpitChromeRegistryProvider>
                <SessionCockpitShell surface={'board' as SessionMobileSurface} routeServerId="srv_cockpit"
                    scopeId="session:session-1" sessionId="session-1" terminalTabAvailable={false} />
            </SessionCockpitChromeRegistryProvider>
        </PluginSurfaceDestinationNavigationBindingProvider></AppPaneProvider>);
        const board = screen.tree.findByType('SessionBoardPane' as never);
        await act(async () => {
            await expect(board.props.navigation.openSurface({ destination: binding.destination, input: { statementId: '42' } }))
                .resolves.toEqual({ ok: true });
        });
        expect(screen.tree.findAllByType('SessionDetailsPanel' as never)).toHaveLength(1);
        await screen.unmount();
        await connection.dispose();
    });

    it('rejects a desktop/tablet Session pane before a phone cockpit delegates to an unavailable owner', async () => {
        cockpitPluginProjectionState.value = {
            pluginUiProjection: createCockpitPluginProjection({ includePhoneRejectedRightPane: true }),
            machineId: 'machine-1',
            serverId: 'server-1',
            interactionEnabled: true,
            platform: 'ios',
            phase: 'current',
        };
        const events: string[] = [];
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(
            <CockpitHarness events={events} initialSurface={REVIEW_PLUGIN_SURFACE} />,
        );
        const host = screen.tree.findByType('PluginSurfacePlacementHost' as never);
        const openSurface = host.props.binding?.openSurface as undefined | ((request: Readonly<{
            destination: { pluginId: string; localId: string };
            instanceKey?: string;
        }>) => Promise<unknown> | unknown);

        expect(openSurface).toBeTypeOf('function');
        if (!openSurface) throw new Error('cockpit mount did not receive an openSurface handler');
        await expect(openSurface({
            destination: { pluginId: REVIEW_PLUGIN_ID, localId: 'review-pane' },
            instanceKey: 'issue-42',
        })).resolves.toEqual({
            ok: false,
            code: 'unavailable',
            reason: 'plugin_surface_open_destination_platform_unavailable',
        });
        expect(events).toEqual([]);
    });

});

describe('SessionCockpitSurfaceScreen collaboration surface', () => {
    beforeEach(async () => {
        standardCleanup();
        persistedStorage.clear();
        await seedTranscript();
        cockpitPluginProjectionState.value = {
            pluginUiProjection: null,
            machineId: null,
            serverId: null,
            interactionEnabled: false,
            platform: 'web',
            phase: 'establishing',
        };
        cockpitDeviceType.value = 'phone';
    });

    /** Publishes what this Home serves through the canonical feature owner. */
    async function primeSessionSharing(enabled: boolean, publicLinkEnabled: boolean = enabled) {
        const { primeServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
        const { tryWriteServerEnabledBitInPlace} = await import('@happier-dev/protocol/features/serverEnabledBit');
        const features = createRootLayoutFeaturesResponse();
        for (const feature of ['sharing.session'] as const) {
            if (!tryWriteServerEnabledBitInPlace(features, feature, enabled)) {
                throw new Error(`The ${feature} bit could not be written by its own writer`);
            }
        }
        if (!tryWriteServerEnabledBitInPlace(features, 'sharing.public', publicLinkEnabled)) {
            throw new Error('The sharing.public bit could not be written by its own writer');
        }
        primeServerFeaturesSnapshot({ serverId: 'server-1', snapshot: { status: 'ready', features } });
    }

    it('mounts the canonical Collaboration surface for a Home that serves it', async () => {
        await primeSessionSharing(true);
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(<CockpitHarness events={[]} initialSurface={'collaboration' as SessionMobileSurface} />);

        expect(screen.findByTestId('session-collaboration-screen')).toBeTruthy();
    });

    it('retains a deep-linked Collaboration surface when admission settles refused', async () => {
        await primeSessionSharing(false);
        const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');
        const { SessionCockpitChromeRegistryProvider } = await import('./SessionCockpitChromeRegistry');
        const { SessionCockpitTabNavigator } = await import('./SessionCockpitTabNavigator');
        const screen = await renderScreen(
            <AppPaneProvider>
                <SessionCockpitChromeRegistryProvider>
                    <SessionCockpitTabNavigator
                        initialSurface="collaboration"
                        routeServerId="server-1"
                        scopeId="session:session-1"
                        sessionId="session-1"
                        terminalTabAvailable={false}
                    />
                </SessionCockpitChromeRegistryProvider>
            </AppPaneProvider>,
        );

        // Discovery fails closed, but an already-open destination owns its own
        // loading/refusal presentation and must not be replaced by another surface.
        expect(screen.findByTestId('session-collaboration-screen')).toBeTruthy();
        expect(cockpitNavigatorState.activeSurface).toBe('collaboration');
    });

    it('keeps the destination for a Home that serves publication but not named access', async () => {
        // Publication is separately shippable and has no other entry point, so
        // named access being off cannot retire the whole destination.
        await primeSessionSharing(false, true);
        const CockpitHarness = await loadCockpitHarness();
        const screen = await renderScreen(<CockpitHarness events={[]} initialSurface={'collaboration' as SessionMobileSurface} />);

        expect(screen.findByTestId('session-collaboration-screen')).toBeTruthy();
    });
});
