import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PUSH_NOTIFICATION_ANDROID_CHANNEL_IDS } from '@happier-dev/protocol/push/pushNotificationActions';
import { installRootLayoutFixture } from './_layout.init.fixture';

describe('app/_layout boot and admission', () => {
    const fixture = installRootLayoutFixture();
    const { options, bootCredentialsState, notificationNativeState, routerPushMock, sentryInitMock, sentryMobileReplayIntegrationMock, sentryWrapMock, trackingState } = fixture;

    describe('embedded frame boot', () => {
        beforeEach(() => {
            options.mockedPathname = '/embed/new';
            fixture.browser?.reconfigureUrl('https://root.example.test/embed/new');
            // Realm captures must observe the embed DOM before route/credential imports.
            vi.resetModules();
        });

        it('boots the real embed route composition before credential admission without an auth-provider crash', async () => {
            expect((await import('@/embed/isEmbedWindowContext')).isEmbedWindowContext()).toBe(true);
            await fixture.prepareRootFixture();
            const EmbedLayout = (await import('@/app/embed/_layout')).default;
            const { useAuth } = await import('@/auth/context/AuthContext');
            // Exercise a real auth consumer before the nested layout: a provider
            // inside that layout cannot protect route-composition consumers.
            options.selectedRouteLayout = function AuthConsumingEmbedRoute() {
                useAuth();
                return React.createElement(EmbedLayout);
            };
            const RootLayout = (await fixture.importRootLayout()).default;
            const { renderScreen } = await import('@/dev/testkit');
            const { EmbedSessionViewport } = await import('@/embed/EmbedSessionViewport');
            const screen = await renderScreen(React.createElement(RootLayout));
            try {
                await vi.waitFor(() => expect(screen.root.findAllByType(EmbedSessionViewport)).toHaveLength(1));
            } finally {
                await screen.unmount();
            }
        });
    });

    it('wraps the root layout with Sentry.wrap', async () => {
        process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://examplePublicKey@o0.ingest.sentry.io/0';
        // The active Account's settings are known on this device and allow crash reports.
        (globalThis as { __HAPPIER_CRASH_REPORTS_OPTOUT__?: boolean }).__HAPPIER_CRASH_REPORTS_OPTOUT__ = false;
        await fixture.importRootLayout();
        await vi.waitFor(() => {
            expect(sentryWrapMock).toHaveBeenCalledTimes(1);
            expect(typeof sentryWrapMock.mock.calls[0]?.[0]).toBe('function');
        });
    });

    it('does not wrap the root layout with Sentry.wrap when EXPO_PUBLIC_SENTRY_DSN is unset', async () => {
        delete process.env.EXPO_PUBLIC_SENTRY_DSN;
        await fixture.importRootLayout();
        expect(sentryWrapMock).toHaveBeenCalledTimes(0);
    });

    it('does not fail root layout import when expo notifications are unavailable on Android', async () => {
        options.mockedPlatformOS = 'android';
        notificationNativeState.unavailable = true;

        await expect(fixture.importRootLayout()).resolves.toHaveProperty('default');
    });

    it('configures separate Android notification channels for permission/action request pushes', async () => {
        options.mockedPlatformOS = 'android';
        await fixture.importRootLayout();

        const Notifications = await import('expo-notifications');
        expect((Notifications as any).setNotificationChannelAsync).toHaveBeenCalledWith(
            PUSH_NOTIFICATION_ANDROID_CHANNEL_IDS.defaultV1,
            expect.objectContaining({
                importance: Notifications.AndroidImportance.MAX,
                showBadge: true,
            }),
        );
        expect((Notifications as any).setNotificationChannelAsync).toHaveBeenCalledWith(
            PUSH_NOTIFICATION_ANDROID_CHANNEL_IDS.permissionRequestsV1,
            expect.objectContaining({
                importance: Notifications.AndroidImportance.MAX,
                showBadge: true,
            }),
        );
        expect((Notifications as any).setNotificationChannelAsync).toHaveBeenCalledWith(
            PUSH_NOTIFICATION_ANDROID_CHANNEL_IDS.userActionRequestsV1,
            expect.objectContaining({
                importance: Notifications.AndroidImportance.HIGH,
                showBadge: true,
            }),
        );
        expect((Notifications as any).setNotificationChannelAsync).toHaveBeenCalledWith(
            PUSH_NOTIFICATION_ANDROID_CHANNEL_IDS.defaultSoftV1,
            expect.objectContaining({
                sound: 'happier_soft',
                importance: Notifications.AndroidImportance.MAX,
            }),
        );
        expect((Notifications as any).setNotificationChannelAsync).toHaveBeenCalledWith(
            PUSH_NOTIFICATION_ANDROID_CHANNEL_IDS.permissionRequestsUrgentV1,
            expect.objectContaining({
                sound: 'happier_urgent',
                importance: Notifications.AndroidImportance.MAX,
            }),
        );
    });

    it('uses app variant as the default Sentry environment when EXPO_PUBLIC_SENTRY_ENVIRONMENT is unset', async () => {
        process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://examplePublicKey@o0.ingest.sentry.io/0';
        options.mockedConfigVariant = 'preview';

        await fixture.renderRootLayout();

        expect(sentryInitMock).toHaveBeenCalledTimes(1);
        expect(sentryInitMock.mock.calls[0]?.[0]).toEqual(expect.objectContaining({
            environment: 'preview',
        }));
    });

    it('initializes Sentry when EXPO_PUBLIC_SENTRY_DSN is configured', async () => {
        process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://examplePublicKey@o0.ingest.sentry.io/0';
        process.env.EXPO_PUBLIC_SENTRY_ENABLE_LOGS = '1';
        process.env.EXPO_PUBLIC_SENTRY_ENABLE_REPLAY = '1';
        process.env.EXPO_PUBLIC_SENTRY_REPLAYS_SESSION_SAMPLE_RATE = '0.1';
        process.env.EXPO_PUBLIC_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE = '1';

        await fixture.renderRootLayout();

        expect(sentryMobileReplayIntegrationMock).toHaveBeenCalledTimes(1);
        expect(sentryInitMock).toHaveBeenCalledTimes(1);
        expect(sentryInitMock.mock.calls[0]?.[0]).toEqual(expect.objectContaining({
            dsn: 'https://examplePublicKey@o0.ingest.sentry.io/0',
            enableLogs: true,
            replaysSessionSampleRate: 0.1,
            replaysOnErrorSampleRate: 1,
        }));
    });

    it('shows the Loading mark on a native cold start while boot is still pending', async () => {
        options.mockedPlatformOS = 'ios';
        await fixture.prepareRootFixture();
        // A real keychain read is mandatory; optional font registration never holds boot.
        const secureStore = await import('expo-secure-store');
        const read = secureStore.getItemAsync;
        let release!: () => void;
        const pending = new Promise<void>(resolve => { release = resolve; });
        vi.spyOn(secureStore, 'getItemAsync').mockImplementation(async (...args) => {
            await pending;
            return read(...args);
        });
        try {
            const screen = await fixture.renderRootLayout();
            // The splash hands over to this mark as soon as it draws, so boot is never a frozen poster.
            expect(screen.findAllByTestId('app-boot-loading')).not.toHaveLength(0);
            expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(0);
            await React.act(async () => { release(); });
            await vi.waitFor(() => expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1));
            expect(screen.findAllByTestId('app-boot-loading')).toHaveLength(0);
        } finally {
            await React.act(async () => { release(); });
        }
    });

    it('mounts the settings analytics runtime inside PostHogProvider when tracking is enabled', async () => {
        options.mockedPlatformOS = 'ios';
        trackingState.client = {
            identify: vi.fn(),
            group: vi.fn(),
            capture: vi.fn(),
        };
        const screen = await fixture.renderSettledRootLayout();
        const provider = screen.findByTestId('posthog-provider');

        expect(provider).toBeTruthy();
        if (provider == null) {
            throw new Error('expected PostHogProvider to be present');
        }
        expect(provider.props.autocapture).toEqual({ captureScreens: false });
        expect(screen.findByType(fixture.components.SettingsAnalyticsRuntime)).toBeTruthy();
    });

    it('navigates to the bug report screen on boot when a restart bug report intent is present', async () => {
        options.mockedPlatformOS = 'ios';
        const { persistRestartBugReportIntent } = await import('@/utils/system/restartBugReportIntent');
        await persistRestartBugReportIntent({ v: 1, createdAtMs: Date.now(), reason: 'crash' });

        await fixture.renderSettledRootLayout();

        expect(routerPushMock.mock.calls[0]?.[0]).toBe('/settings/report-issue');
    });

    it.each(['/', '/settings'])('retains a crash report boot destination from %s through the nested Settings navigator mount', async initialPath => {
        options.mockedPlatformOS = 'web';
        options.mockedPathname = initialPath;
        bootCredentialsState.authenticated = true;
        fixture.browser?.reconfigureUrl(`https://root.example.test${initialPath}`);
        await fixture.prepareRootFixture();
        const { useOptionalWorkspaceNavigation } = await import('@/components/appShell/workspace/WorkspaceNavigationContext');
        const admission: Array<{ active: boolean; ownsRoute?: boolean }> = [];
        options.shellRouteProbe = function WorkspaceBootProbe() {
            const navigation = useOptionalWorkspaceNavigation();
            if (navigation) admission.push({ active: navigation.active, ownsRoute: navigation.ownsRoute });
            return React.createElement('WorkspaceBootProbe', {
                testID: 'workspace-boot-probe', navigation,
            });
        };
        // Expo is the URL-mirroring boundary. Its nested Settings navigator initially
        // presents the parent while mounting a requested child (also characterized
        // by WorkspaceProvider's exact-Team-arrival tests).
        routerPushMock.mockImplementation(() => {
            window.history.replaceState(window.history.state, '', '/settings');
        });
        const { persistRestartBugReportIntent } = await import('@/utils/system/restartBugReportIntent');
        await persistRestartBugReportIntent({ v: 1, createdAtMs: Date.now(), reason: 'crash' });
        const screen = await fixture.renderSettledRootLayout();
        await vi.waitFor(() => expect(screen.findByTestId('workspace-boot-probe')?.props.navigation?.active).toBe(true));
        await vi.waitFor(() => expect(window.location.pathname, JSON.stringify(admission)).toBe('/settings/report-issue'));
        expect(admission.length).toBeGreaterThan(0);
        expect(admission.some(facts => facts.active && facts.ownsRoute)).toBe(true);
        await React.act(async () => {
            window.history.replaceState(window.history.state, '', '/settings');
        });
        expect(window.location.pathname).toBe('/settings/report-issue');
    });
});
