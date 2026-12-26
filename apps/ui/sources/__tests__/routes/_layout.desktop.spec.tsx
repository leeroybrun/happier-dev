import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { installRootLayoutFixture } from './_layout.init.fixture';

describe('app/_layout desktop windows', () => {
    const fixture = installRootLayoutFixture();
    const { options, bootCredentialsState, desktopOverlayWindowState, desktopWindowBridgeState, shellChromeState } = fixture;

    it('skips sync restore inside the dedicated desktop activity overlay window', async () => {
        options.mockedPlatformOS = 'web';
        options.mockedPathname = '/desktop/activity-overlay';
        shellChromeState.isDesktopHost = true;
        desktopOverlayWindowState.value = true;
        await fixture.prepareRootFixture();
        await fixture.homes.switchAccount(fixture.homeId, 'root-layout-account');
        // Observe only boot: fixture credential seeding has already finished.
        const { invokeDesktopHost } = await import('@/utils/platform/desktopHost');
        vi.mocked(invokeDesktopHost).mockClear();
        const [connection, syncRuntime, credentials] = await Promise.all([
            import('@/sync/runtime/orchestration/connectionManager'),
            import('@/sync/sync'),
            import('@/boot/resolveBootCredentials'),
        ]);
        // Observe entry calls while preserving each real owner's implementation.
        const restoreConnection = vi.spyOn(connection, 'restoreConnectionToActiveServer');
        const restoreSync = vi.spyOn(syncRuntime, 'syncRestore');
        const resolveCredentials = vi.spyOn(credentials, 'resolveBootCredentials');

        const screen = await fixture.renderSettledRootLayout();

        expect(screen.findAllByType(fixture.components.RealtimeProvider)).toHaveLength(0);
        expect(screen.findAllByType(fixture.components.VoiceSessionRuntime)).toHaveLength(0);
        expect(screen.findAllByType(fixture.components.CurrentUiContextProvider)).toHaveLength(0);
        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(0);
        expect(screen.findAllByType(fixture.components.ClientActionReverseRuntime)).toHaveLength(0);
        expect(vi.mocked(invokeDesktopHost).mock.calls.filter(([command]) => command === 'desktop_secure_storage_read')).toHaveLength(0);
        expect(restoreConnection).not.toHaveBeenCalled();
        expect(restoreSync).not.toHaveBeenCalled();
        expect(resolveCredentials).not.toHaveBeenCalled();
        expect(fixture.homes.requestsFor('/v1/account/profile')).toHaveLength(0);
    });

    it('presents native pet state while keeping the pet overlay free of Home and realtime runtimes', async () => {
        options.mockedPlatformOS = 'web';
        options.mockedPathname = '/desktop/pet-overlay';
        shellChromeState.isDesktopHost = true;
        desktopOverlayWindowState.value = true;
        await fixture.prepareRootFixture();
        const { storage } = await import('@/sync/domains/state/storage');
        storage.getState().applySettingsLocal({ experiments: true,
            featureToggles: { ...storage.getState().settings.featureToggles, 'pets.companion': true } });
        storage.getState().applyLocalSettings({ petsEnabledOverride: 'enabled' });
        const windowState = {
            visible: true, inputLocked: false, monitorId: null,
            logicalPosition: { x: 0, y: 0 }, logicalSize: { width: 200, height: 200 },
            scaleFactor: 1, lastPlacementRecoveryCode: null,
            activity: { state: 'working', sessionId: null, trayItems: [] },
        } satisfies import('@/components/pets/desktop/bridge/desktopPetOverlayBridge').DesktopPetOverlayWindowStatePayload;
        const { invokeDesktopHost, listenDesktopHostEvent } = await import('@/utils/platform/desktopHost');
        const invoke = vi.mocked(invokeDesktopHost);
        const originalInvoke = invoke.getMockImplementation()!;
        invoke.mockImplementation(async (command, args) => {
            if (command === 'desktop_host_get_availability') return {
                activity: { kind: 'available' }, pet: { kind: 'available' }, windows: { kind: 'available' },
            };
            if (command === 'desktop_pet_overlay_read_window_state') return windowState;
            return originalInvoke(command, args);
        });
        const listeners = new Set<(payload: unknown) => void>();
        const originalListen = vi.mocked(listenDesktopHostEvent).getMockImplementation()!;
        vi.mocked(listenDesktopHostEvent).mockImplementation(async (event, handler) => {
            if (event === 'desktop_pet_overlay_window_state_changed') listeners.add(handler);
            return () => { listeners.delete(handler); };
        });
        // Tauri's native invoke/event SDK is the presenter state transport.
        const previousInternals = Object.getOwnPropertyDescriptor(globalThis, '__TAURI_INTERNALS__');
        const { createDesktopHostInternals } = await import('@/dev/testkit/harness/desktopHttpHost');
        const { internals } = createDesktopHostInternals(({ command, args }) => invoke(command, args));
        Object.defineProperty(window, '__TAURI_EVENT_PLUGIN_INTERNALS__', {
            configurable: true, value: { unregisterListener() {} },
        });
        Object.defineProperty(globalThis, '__TAURI_INTERNALS__', { configurable: true, value: internals });
        Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: internals });
        try {
            options.selectedRouteLayout = (await import('@/app/(app)/desktop/pet-overlay')).default;
            const screen = await fixture.renderSettledRootLayout();
            await vi.waitFor(() => expect(screen.findByTestId('pet-companion-state')?.props['data-pet-state']).toBe('running'));
            await React.act(async () => {
                const next = { ...windowState, activity: { ...windowState.activity, state: 'needsYou' } };
                for (const listener of listeners) listener(next);
            });
            await vi.waitFor(() => expect(screen.findByTestId('pet-companion-state')?.props['data-pet-state']).toBe('waiting'));
            expect(screen.findAllByType(fixture.components.RealtimeProvider)).toHaveLength(0);
            expect(screen.findAllByType(fixture.components.VoiceSessionRuntime)).toHaveLength(0);
            expect(screen.findAllByType(fixture.components.CurrentUiContextProvider)).toHaveLength(0);
            expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(0);
            expect(fixture.homes.requestsFor('/v1/account/profile')).toHaveLength(0);
        } finally {
            invoke.mockImplementation(originalInvoke);
            vi.mocked(listenDesktopHostEvent).mockImplementation(originalListen);
            if (previousInternals) Object.defineProperty(globalThis, '__TAURI_INTERNALS__', previousInternals);
            else Reflect.deleteProperty(globalThis, '__TAURI_INTERNALS__');
        }
    });

    it('does not mount desktop fallback shell chrome inside the dedicated desktop overlay window', async () => {
        options.mockedPlatformOS = 'web';
        options.mockedPathname = '/desktop/activity-overlay';
        bootCredentialsState.authenticated = true;
        shellChromeState.isDesktopHost = true;
        shellChromeState.isTablet = false;
        desktopOverlayWindowState.value = true;
        desktopWindowBridgeState.getDesktopWindowChromePolicy.mockResolvedValue({ strategy: 'native-macos-traffic-lights' });

        const screen = await fixture.renderSettledRootLayout();

        expect(screen.findAllByTestId('desktop-narrow-shell-chrome')).toHaveLength(0);
        expect(screen.findAllByTestId('desktop-focus-mode-shell-chrome')).toHaveLength(0);
        expect(screen.findAllByType(fixture.components.UpdatesEntry)).toHaveLength(0);
    });

    it('uses a transparent navigation background inside the dedicated desktop overlay window', async () => {
        options.mockedPlatformOS = 'web';
        options.mockedPathname = '/desktop/activity-overlay';
        bootCredentialsState.authenticated = true;
        shellChromeState.isDesktopHost = true;
        desktopOverlayWindowState.value = true;

        const screen = await fixture.renderSettledRootLayout();

        const { ThemeProvider } = await import('expo-router/build/react-navigation/native/index');
        const themeProvider = screen.findByType(ThemeProvider);
        expect(themeProvider?.props?.value?.colors?.background).toBe('transparent');
    });

    it('does not mount a root-shell Updates entry for unauthenticated desktop flows owned by the pre-auth host', async () => {
        options.mockedPathname = '/';
        shellChromeState.isDesktopHost = true;

        const screen = await fixture.renderSettledRootLayout();

        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);
        expect(screen.findAllByType(fixture.components.UpdatesEntry)).toHaveLength(0);
        expect(screen.findAllByTestId('desktop-focus-mode-shell-chrome')).toHaveLength(0);
        expect(screen.findAllByTestId('desktop-narrow-shell-chrome')).toHaveLength(0);
        const dragSurface = screen.findByType(fixture.components.DesktopMainContentDragSurface);
        expect(dragSurface?.props.enabled).toBe(true);
        expect(dragSurface?.props.leftOffsetPx).toBe(0);
    });

    it('preserves the navigation subtree when desktop chrome moves between wide and narrow hosts', async () => {
        bootCredentialsState.authenticated = true;
        shellChromeState.isDesktopHost = true;
        const screen = await fixture.renderSettledRootLayout();
        await vi.waitFor(() => expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1));
        const navigator = screen.tree.findByType(fixture.components.SidebarNavigator);
        const RootLayout = (await fixture.importRootLayout()).default;
        for (const isTablet of [false, true]) {
            shellChromeState.isTablet = isTablet;
            await screen.update(React.createElement(RootLayout));
            expect(screen.tree.findByType(fixture.components.SidebarNavigator) === navigator).toBe(true);
        }
    });

    it('keeps desktop shell chrome inside the sidebar host for authenticated wide desktop flows', async () => {
        options.mockedPathname = '/';
        bootCredentialsState.authenticated = true;
        shellChromeState.isDesktopHost = true;
        shellChromeState.isTablet = true;
        desktopWindowBridgeState.getDesktopWindowChromePolicy.mockResolvedValue({ strategy: 'native-macos-traffic-lights' });

        const screen = await fixture.renderSettledRootLayout();
        await vi.waitFor(() => expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1));

        expect(screen.findAllByTestId('desktop-focus-mode-shell-chrome')).toHaveLength(0);
        expect(screen.findAllByTestId('desktop-narrow-shell-chrome')).toHaveLength(0);
        expect(screen.findByType(fixture.components.DesktopMainContentDragSurface).props.enabled).toBe(false);
        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);
    });

    it('renders an explicit narrow-desktop fallback host instead of folding it into focus-mode fallback', async () => {
        options.mockedPathname = '/';
        bootCredentialsState.authenticated = true;
        shellChromeState.isDesktopHost = true;
        shellChromeState.isTablet = false;
        desktopWindowBridgeState.getDesktopWindowChromePolicy.mockResolvedValue({ strategy: 'native-macos-traffic-lights' });

        const screen = await fixture.renderSettledRootLayout();
        await vi.waitFor(() => expect(screen.findHostByTestId('desktop-narrow-shell-chrome')).toBeTruthy());

        expect(screen.findHostByTestId('desktop-narrow-shell-chrome')).toBeTruthy();
        expect(screen.findAllHostsByTestId('desktop-focus-mode-shell-chrome')).toHaveLength(0);
        expect(screen.findHostByTestId('desktop-window-controls-slot')).toBeTruthy();
        const dragSurface = screen.findByType(fixture.components.DesktopMainContentDragSurface);
        expect(dragSurface?.props.enabled).toBe(true);
        expect(dragSurface?.props.leftOffsetPx).toBe(0);
    });
});
