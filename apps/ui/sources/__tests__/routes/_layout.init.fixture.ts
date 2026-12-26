import React from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import 'fake-indexeddb/auto';
import type { RenderScreenResult } from '@/dev/testkit';
import type {
    DesktopWindowChromePolicy,
    DesktopWindowState,
} from '@/utils/platform/desktopWindowBridge';
import { installRouteRootCommonModuleMocks } from './routeRootTestHelpers';

// Avoid React "act(...) environment" warnings in non-JSDOM test environments.
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const loadAsyncMock = vi.fn();
const hideAsyncMock = vi.fn(async () => {});
const options = {
    mockedPlatformOS: 'web',
    mockedPathname: '/',
    selectedRouteLayout: null as React.ComponentType | null,
    shellRouteProbe: null as React.ComponentType | null,
    mockedConfigVariant: '',
    retainDomOnNative: false,
};
const routeSlotDepth = React.createContext(0);
const sentryInitMock = vi.fn();
const sentryMobileReplayIntegrationMock = vi.fn(() => ({ name: 'mobileReplayIntegration' }));
const sentryWrapMock = vi.fn((Component: any) => Component);
const routerPushMock = vi.fn();
const bootCredentialsState = vi.hoisted(() => ({ authenticated: false }));
const shellChromeState = vi.hoisted(() => ({
    isDesktopHost: false,
    isTablet: true,
}));
const desktopOverlayWindowState = vi.hoisted(() => ({
    value: false,
}));
const notificationNativeState = vi.hoisted(() => ({
    unavailable: false,
}));
const desktopSecureStorageState = vi.hoisted(() => ({
    boundary: null as null | ReturnType<typeof import('@/dev/testkit/mocks/desktopSecureStorage').createDesktopSecureStorageBoundary>,
}));
const desktopWindowBridgeState = vi.hoisted(() => ({
    getDesktopWindowChromePolicy: vi.fn<() => Promise<DesktopWindowChromePolicy>>(async () => ({ strategy: 'none' })),
    getDesktopWindowState: vi.fn<() => Promise<DesktopWindowState>>(async () => ({ isMaximized: false, isFullscreen: false })),
    listenDesktopWindowState: vi.fn<(handler: (state: DesktopWindowState) => void) => Promise<() => Promise<void>>>(async () => async () => {}),
    minimizeDesktopWindow: vi.fn(async () => {}),
    toggleDesktopWindowMaximize: vi.fn(async () => {}),
    closeDesktopWindow: vi.fn(async () => {}),
    startDesktopWindowDragging: vi.fn(async () => {}),
}));

const { fromModuleMock, trackingState, fontAwesomeFontMock, ioniconsFontMock } = vi.hoisted(() => ({
    fromModuleMock: vi.fn(),
    trackingState: {
        client: null as null | {
            identify?: ReturnType<typeof vi.fn>;
            group?: ReturnType<typeof vi.fn>;
            capture?: ReturnType<typeof vi.fn>;
        },
    },
    fontAwesomeFontMock: { FontAwesome: 101 },
    ioniconsFontMock: { Ionicons: 202 },
}));

vi.mock('socket.io-client', async importOriginal => (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));
vi.mock('expo-file-system', async () => (await import('@/dev/testkit/mocks/expoFileSystem')).createExpoFileSystemFileMock().module);

vi.mock('react-native-quick-base64', () => ({}));
// Metro owns route discovery; Node does not implement require.context.
vi.mock('expo-router/_ctx', () => ({
    ctx: Object.assign(() => { throw new Error('Unexpected Metro route load in root-layout fixture'); }, {
        keys: () => [],
    }),
}));
vi.mock('@react-native-masked-view/masked-view', () => ({
    __esModule: true,
    default: (props: any) => React.createElement('MaskedView', props, props.children),
    MaskedView: (props: any) => React.createElement('MaskedView', props, props.children),
}));
vi.mock('react-native-view-shot', () => ({
    __esModule: true,
    default: (props: any) => React.createElement('ViewShot', props, props.children),
    ViewShot: (props: any) => React.createElement('ViewShot', props, props.children),
    captureRef: vi.fn(async () => ''),
    releaseCapture: vi.fn(),
}));
vi.mock('expo-video', () => ({
    __esModule: true,
    Video: (props: any) => React.createElement('Video', props, props.children),
    VideoView: (props: any) => React.createElement('VideoView', props, props.children),
    useVideoPlayer: () => null,
}));
vi.mock('expo-blur', () => ({
    __esModule: true,
    BlurView: (props: any) => React.createElement('BlurView', props, props.children),
}));

vi.mock('@/config', () => ({
    config: {
        get variant() {
            return options.mockedConfigVariant;
        },
        get postHogKey() {
            return trackingState.client ? 'root-layout-test-project' : '';
        },
    },
}));

vi.mock('@sentry/react-native', () => ({
    init: (...args: any[]) => (sentryInitMock as any).apply(undefined, args),
    mobileReplayIntegration: (...args: any[]) => (sentryMobileReplayIntegrationMock as any).apply(undefined, args),
    wrap: (...args: any[]) => (sentryWrapMock as any).apply(undefined, args),
}));

vi.mock('expo-splash-screen', () => ({
    setOptions: vi.fn(),
    preventAutoHideAsync: vi.fn(async () => {}),
    hideAsync: hideAsyncMock,
}));

vi.mock('expo-font', () => ({
    loadAsync: loadAsyncMock,
}));
// Applying the native root-view background is an Expo SDK effect.
vi.mock('expo-system-ui', () => ({ setBackgroundColorAsync: vi.fn(async () => {}) }));

vi.mock('expo-asset', () => ({
    Asset: {
        fromModule: (...args: any[]) => (fromModuleMock as any).apply(undefined, args),
    },
}));

vi.mock('expo-notifications', () => {
    if (notificationNativeState.unavailable) {
        throw new Error('expo-notifications native module unavailable');
    }
    return {
        setNotificationHandler: vi.fn(),
        setNotificationChannelAsync: vi.fn(async () => {}),
        setNotificationCategoryAsync: vi.fn(async () => {}),
        AndroidImportance: { HIGH: 4, MAX: 5 },
    };
});

vi.mock('@expo/vector-icons', async () => {

    const { createExpoVectorIconsMock } = await import('@/dev/testkit/mocks/icons');

    const icons = createExpoVectorIconsMock();
    const Icon = (props: Record<string, unknown>) => React.createElement('Icon', props);
    return { ...icons, FontAwesome: Object.assign(Icon, { font: fontAwesomeFontMock }),
        Ionicons: Object.assign((props: Record<string, unknown>) => React.createElement('Icon', props), { font: ioniconsFontMock }) };
});

async function createRootDesktopHostModule(importOriginal: <T>() => Promise<T>) {
    return (await import('@/dev/testkit/mocks/desktopHost')).createDesktopHostModuleMock({ importOriginal, overrides: {
    isDesktopHost: () => shellChromeState.isDesktopHost,
    desktopHostKind: () => shellChromeState.isDesktopHost ? 'tauri' : null,
    invokeDesktopHost: vi.fn(async (command: string, args?: Readonly<Record<string, unknown>>) => {
        if (!desktopSecureStorageState.boundary) throw new Error('Desktop secure-storage fixture is not installed');
        return await desktopSecureStorageState.boundary.invoke(command, args) ?? null;
    }),
    listenDesktopHostEvent: vi.fn(async () => () => {}),
    } });
}
vi.mock('@/utils/platform/desktopHost', createRootDesktopHostModule);

vi.mock('@/utils/platform/desktopWindowBridge', async importOriginal => ({
    ...await importOriginal<typeof import('@/utils/platform/desktopWindowBridge')>(),
    getDesktopWindowChromePolicy: () => desktopWindowBridgeState.getDesktopWindowChromePolicy(),
    getDesktopWindowState: () => desktopWindowBridgeState.getDesktopWindowState(),
    listenDesktopWindowState: (handler: (state: { isMaximized: boolean }) => void) =>
        desktopWindowBridgeState.listenDesktopWindowState(handler),
    minimizeDesktopWindow: () => desktopWindowBridgeState.minimizeDesktopWindow(),
    toggleDesktopWindowMaximize: () => desktopWindowBridgeState.toggleDesktopWindowMaximize(),
    closeDesktopWindow: () => desktopWindowBridgeState.closeDesktopWindow(),
    startDesktopWindowDragging: () => desktopWindowBridgeState.startDesktopWindowDragging(),
}));

installRouteRootCommonModuleMocks({
    reactNative: async () => {
        const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
        return createReactNativeWebMock(
            {
                Platform: {
                    get OS() {
                        return options.mockedPlatformOS;
                    },
                    set OS(value: string) {
                        options.mockedPlatformOS = value;
                    },
                    select: (platforms: Record<string, unknown>) =>
                        platforms?.[options.mockedPlatformOS] ?? platforms?.default ?? platforms?.ios ?? platforms?.android,
                },
                useWindowDimensions: () => ({ width: shellChromeState.isTablet ? 1280 : 480,
                    height: 900, scale: 1, fontScale: 1 }),
            },
        );
    },
    router: async () => {
        const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
        const expoRouterMock = createExpoRouterMock({
            pathname: () => options.mockedPathname,
            router: { push: routerPushMock, back: vi.fn() },
        });
        return {
            ...expoRouterMock.module,
            // Router owns placing the selected route below the real shell.
            Stack: Object.assign(function StackBoundary(props: React.PropsWithChildren) {
                return React.createElement(expoRouterMock.module.Stack, props,
                    props.children, options.shellRouteProbe ? React.createElement(options.shellRouteProbe) : null);
            }, { Screen: expoRouterMock.module.Stack.Screen }),
            // Metro/Router owns route discovery; render the real nested layout below this boundary.
            Slot: function SlotBoundary() {
                const depth = React.useContext(routeSlotDepth);
                if (depth !== 0 || !options.selectedRouteLayout) return null;
                return React.createElement(routeSlotDepth.Provider, { value: depth + 1 },
                    React.createElement(options.selectedRouteLayout));
            },
        };
    },
});

vi.mock('expo-router/build/react-navigation/native/index', async () => (await import('@/dev/testkit/mocks/reactNavigation')).createReactNavigationNativeMock());

vi.mock('react-native-keyboard-controller', () => {
    const React = require('react');
    return {
        KeyboardProvider: ({ children }: { children: React.ReactNode }) => React.createElement('KeyboardProvider', null, children),
    };
});

vi.mock('react-native-gesture-handler', async () => {
    const React = require('react');
    return {
        ...(await import('@/dev/testkit/mocks/gestureHandler')).createGestureHandlerMock(),
        GestureHandlerRootView: ({ children }: { children: React.ReactNode }) => React.createElement('GestureHandlerRootView', null, children),
    };
});

vi.mock('posthog-react-native', () => {
    const React = require('react');
    return {
        default: class PostHog {
            identify = trackingState.client?.identify ?? vi.fn();
            group = trackingState.client?.group ?? vi.fn();
            capture = trackingState.client?.capture ?? vi.fn();
            optIn = vi.fn(async () => {});
            optOut = vi.fn(async () => {});
            flush = vi.fn(async () => {});
            getAnonymousId = vi.fn(() => 'root-layout-anonymous');
            register = vi.fn();
            screen = vi.fn();
            reset = vi.fn();
        },
        PostHogProvider: ({ children, ...props }: { children: React.ReactNode } & Record<string, unknown>) =>
            React.createElement('PostHogProvider', { testID: 'posthog-provider', ...props }, children),
    };
});

// Source transformation is collection setup, not part of a boot assertion's
// deadline. Retire this graph before cases: font state and Sentry's static
// environment/platform captures must still be evaluated afresh in every case.
{
    const browser = await (await import('@/dev/testkit/harness/browserRuntimeHarness')).installBrowserRuntimeForTests({
        url: 'https://root.example.test/',
    });
    let homes: ReturnType<typeof import('@/dev/testkit/harness/homeGovernanceHarness').createHomeGovernanceHarness> | undefined;
    let bridge: Awaited<ReturnType<typeof import('@/dev/testkit/harness/syncSingletonLoader').loadSyncSingletonForTests>> | undefined;
    try {
        const { createHomeGovernanceHarness, installHomeGovernanceBoundaries } = await import('@/dev/testkit/harness/homeGovernanceHarness');
        homes = createHomeGovernanceHarness();
        installHomeGovernanceBoundaries(homes);
        (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).installDisconnectedServerSocketBoundary();
        desktopSecureStorageState.boundary = (await import('@/dev/testkit/mocks/desktopSecureStorage')).createDesktopSecureStorageBoundary();
        bridge = await (await import('@/dev/testkit/harness/syncSingletonLoader')).loadSyncSingletonForTests();
        await import('@/app/_layout');
    } finally {
        try {
            if (bridge) await (await import('@/sync/runtime/orchestration/connectionManager')).disconnectActiveServerConnection();
        } finally {
            try { await homes?.reset(); }
            finally {
                bridge?.dispose();
                browser.restore();
                delete (globalThis as Record<string, unknown>).__HAPPIER_SENTRY_INIT__;
                vi.resetModules();
                vi.clearAllMocks();
            }
        }
    }
}

// Keep independent boot suites on their own workers while sharing the real root fixture.
export function installRootLayoutFixture() {
    let homes: ReturnType<typeof import('@/dev/testkit/harness/homeGovernanceHarness').createHomeGovernanceHarness>;
    let syncBridge: Awaited<ReturnType<typeof import('@/dev/testkit/harness/syncSingletonLoader').loadSyncSingletonForTests>> | undefined;
    let hasHomeFixture = false;
    let components: Awaited<ReturnType<typeof loadRootComponents>>;
    let homeId: string;
    let fixtureReady = false;
    let browser: Awaited<ReturnType<typeof import('@/dev/testkit/harness/browserRuntimeHarness').installBrowserRuntimeForTests>> | undefined;

    beforeEach(async () => {
        // Module resets retire the real availability owner as well as its native boundary.
        vi.doMock('@/utils/platform/desktopHost', createRootDesktopHostModule);
        options.shellRouteProbe = null;
        browser = await (await import('@/dev/testkit/harness/browserRuntimeHarness')).installBrowserRuntimeForTests({
            url: 'https://root.example.test/',
        });
        // DOM portals are a renderer SDK boundary; retain their real children in this renderer.
        (await import('@/dev/testkit/mocks/reactDom')).installReactDomPortalBoundaryForTests();
        options.retainDomOnNative = false;
        loadAsyncMock.mockReset().mockResolvedValue(undefined);
        fromModuleMock.mockReset();
        fixtureReady = false;
        desktopSecureStorageState.boundary = (await import('@/dev/testkit/mocks/desktopSecureStorage')).createDesktopSecureStorageBoundary();
    });

    async function prepareRootFixture() {
        if (fixtureReady) return;
        // Native boot cases intentionally have no DOM. The one misreported
        // Platform case below explicitly retains its real browser environment.
        if (options.mockedPlatformOS !== 'web' && !options.retainDomOnNative) {
            browser?.restore();
            browser = undefined;
        }
        const { createHomeGovernanceHarness, installHomeGovernanceBoundaries } = await import('@/dev/testkit/harness/homeGovernanceHarness');
        const { installDisconnectedServerSocketBoundary } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
        homes = createHomeGovernanceHarness();
        hasHomeFixture = true;
        installHomeGovernanceBoundaries(homes);
        installDisconnectedServerSocketBoundary();
        syncBridge = await (await import('@/dev/testkit/harness/syncSingletonLoader')).loadSyncSingletonForTests();
        homeId = await homes.addHome({ name: 'Root fixture Home', serverUrl: 'https://root.example.test',
            serverIdentityId: 'srv_root_layout', accountId: null });
        homes.answer(homeId, '/v1/kv/bulk', { body: { values: [] } });
        fixtureReady = true;
    }

    async function disposeRootFixture() {
        try {
            if (syncBridge) {
                await (await import('@/sync/runtime/orchestration/connectionManager')).disconnectActiveServerConnection();
            }
        } finally {
            try {
                // addHome may fail before fixtureReady; its installed ports still need disposal.
                if (hasHomeFixture) await homes.reset();
            } finally {
                syncBridge?.dispose();
                syncBridge = undefined;
                hasHomeFixture = false;
                fixtureReady = false;
            }
        }
    }

    const previousSentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
    const previousSentryLogs = process.env.EXPO_PUBLIC_SENTRY_ENABLE_LOGS;
    const previousSentryReplay = process.env.EXPO_PUBLIC_SENTRY_ENABLE_REPLAY;
    const previousSentryReplaySessionRate = process.env.EXPO_PUBLIC_SENTRY_REPLAYS_SESSION_SAMPLE_RATE;
    const previousSentryReplayOnErrorRate = process.env.EXPO_PUBLIC_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE;

    afterEach(async () => {
        try {
            const { standardCleanup } = await import('@/dev/testkit');
            standardCleanup();
        } finally {
            await disposeRootFixture();
        }
        browser?.restore();
        browser = undefined;
        // Ensure no test leaks fake timers into subsequent tests.
        vi.useRealTimers();
        options.mockedPlatformOS = 'web';
        options.mockedPathname = '/';
        options.selectedRouteLayout = null;
        options.mockedConfigVariant = '';
        bootCredentialsState.authenticated = false;
        shellChromeState.isDesktopHost = false;
        shellChromeState.isTablet = true;
        desktopOverlayWindowState.value = false;
        notificationNativeState.unavailable = false;
        desktopWindowBridgeState.getDesktopWindowChromePolicy.mockReset();
        desktopWindowBridgeState.getDesktopWindowState.mockReset();
        desktopWindowBridgeState.listenDesktopWindowState.mockReset();
        desktopWindowBridgeState.minimizeDesktopWindow.mockReset();
        desktopWindowBridgeState.toggleDesktopWindowMaximize.mockReset();
        desktopWindowBridgeState.closeDesktopWindow.mockReset();
        desktopWindowBridgeState.startDesktopWindowDragging.mockReset();
        desktopWindowBridgeState.getDesktopWindowChromePolicy.mockResolvedValue({ strategy: 'none' });
        desktopWindowBridgeState.getDesktopWindowState.mockResolvedValue({ isMaximized: false, isFullscreen: false });
        desktopWindowBridgeState.listenDesktopWindowState.mockResolvedValue(async () => {});
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete (globalThis as any).__HAPPIER_SENTRY_INIT__;
        // Clean up any navigator overrides from tests.
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete (globalThis as any).navigator;
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete (globalThis as any).document;
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete (globalThis as any).window;
        sentryInitMock.mockClear();
        sentryMobileReplayIntegrationMock.mockClear();
        sentryWrapMock.mockClear();
        routerPushMock.mockClear();
        if (previousSentryDsn === undefined) delete process.env.EXPO_PUBLIC_SENTRY_DSN;
        else process.env.EXPO_PUBLIC_SENTRY_DSN = previousSentryDsn;
        if (previousSentryLogs === undefined) delete process.env.EXPO_PUBLIC_SENTRY_ENABLE_LOGS;
        else process.env.EXPO_PUBLIC_SENTRY_ENABLE_LOGS = previousSentryLogs;
        if (previousSentryReplay === undefined) delete process.env.EXPO_PUBLIC_SENTRY_ENABLE_REPLAY;
        else process.env.EXPO_PUBLIC_SENTRY_ENABLE_REPLAY = previousSentryReplay;
        if (previousSentryReplaySessionRate === undefined) delete process.env.EXPO_PUBLIC_SENTRY_REPLAYS_SESSION_SAMPLE_RATE;
        else process.env.EXPO_PUBLIC_SENTRY_REPLAYS_SESSION_SAMPLE_RATE = previousSentryReplaySessionRate;
        if (previousSentryReplayOnErrorRate === undefined) delete process.env.EXPO_PUBLIC_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE;
        else process.env.EXPO_PUBLIC_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE = previousSentryReplayOnErrorRate;
        trackingState.client = null;
        vi.restoreAllMocks();
        vi.resetModules();
        vi.clearAllMocks();
    });

    async function loadRootComponents() {
        const [crash, currentUi, actions, realtime, voice, voiceHost, sidebar, favicon, updates, summary, analytics, drag] = await Promise.all([
            import('@/components/appShell/AppCrashRecoveryBoundary'),
            import('@/components/appShell/currentUiContext/CurrentUiContextProvider'),
            import('@/components/appShell/runtime/ClientActionReverseRuntime'),
            import('@/realtime/RealtimeProvider'),
            import('@/voice/session/VoiceSessionRuntime'),
            import('@/voice/session/VoiceSessionRuntimeHost'),
            import('@/components/navigation/shell/SidebarNavigator'),
            import('@/components/web/FaviconPermissionIndicator'),
            import('@/components/updates/UpdatesPopoverButton'),
            import('@/updates/useUpdatesSummary'),
            import('@/track/settingsAnalytics/SettingsAnalyticsRuntime'),
            import('@/components/navigation/desktopWindowChrome/DesktopMainContentDragSurface'),
        ]);
        return {
            AppCrashRecoveryBoundary: crash.AppCrashRecoveryBoundary,
            CurrentUiContextProvider: currentUi.CurrentUiContextProvider,
            ClientActionReverseRuntime: actions.ClientActionReverseRuntime,
            RealtimeProvider: realtime.RealtimeProvider,
            VoiceSessionRuntime: Reflect.get(voice.VoiceSessionRuntime, 'type'),
            VoiceSessionRuntimeHost: voiceHost.VoiceSessionRuntimeHost,
            UpdatesSummaryProvider: summary.UpdatesSummaryProvider,
            SettingsAnalyticsRuntime: analytics.SettingsAnalyticsRuntime,
            // React's host renderer exposes the inner type of simple memo components.
            SidebarNavigator: Reflect.get(sidebar.SidebarNavigator, 'type'),
            FaviconPermissionIndicator: Reflect.get(favicon.FaviconPermissionIndicator, 'type'),
            UpdatesEntry: Reflect.get(updates.UpdatesEntry, 'type'),
            DesktopMainContentDragSurface: Reflect.get(drag.DesktopMainContentDragSurface, 'type'),
        };
    }

    async function importRootLayout() {
        await prepareRootFixture();
        return import('@/app/_layout');
    }

    async function renderRootLayout(): Promise<RenderScreenResult> {
        await prepareRootFixture();
        if (bootCredentialsState.authenticated) await homes.switchAccount(homeId, 'root-layout-account');
        if (desktopOverlayWindowState.value) {
            browser?.reconfigureUrl(`https://root.example.test${options.mockedPathname}`);
        }
        const RootLayout = (await importRootLayout()).default;
        components = await loadRootComponents();
        const { renderScreen } = await import('@/dev/testkit');
        const screen = await renderScreen(React.createElement(RootLayout), { flushOptions: { cycles: 0 } });
        return screen;
    }

    async function renderSettledRootLayout(): Promise<RenderScreenResult> {
        const screen = await renderRootLayout();
        const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
        await React.act(async () => { await prepareSessionDraftPersistenceStorage(); });
        const { flushHookEffects } = await import('@/dev/testkit');
        await flushHookEffects();
        return screen;
    }

    return {
        options,
        bootCredentialsState,
        desktopOverlayWindowState,
        desktopWindowBridgeState,
        loadAsyncMock,
        fromModuleMock,
        fontAwesomeFontMock,
        ioniconsFontMock,
        notificationNativeState,
        routerPushMock,
        sentryInitMock,
        sentryMobileReplayIntegrationMock,
        sentryWrapMock,
        shellChromeState,
        trackingState,
        get browser() { return browser; },
        get components() { return components; },
        get homeId() { return homeId; },
        get homes() { return homes; },
        importRootLayout,
        prepareRootFixture,
        renderRootLayout,
        renderSettledRootLayout,
    };
}
