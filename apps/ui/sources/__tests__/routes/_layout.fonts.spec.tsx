import { describe, expect, it, vi } from 'vitest';
import { installRootLayoutFixture } from './_layout.init.fixture';

describe('app/_layout font startup', () => {
    const fixture = installRootLayoutFixture();
    const { options, loadAsyncMock, fromModuleMock, ioniconsFontMock } = fixture;

    it('continues boot when native font loading fails', async () => {
        options.mockedPlatformOS = 'ios';
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        loadAsyncMock.mockRejectedValueOnce(new Error('6000ms timeout exceeded'));

        const screen = await fixture.renderSettledRootLayout();

        expect(loadAsyncMock).toHaveBeenCalledTimes(1);
        expect(fixture.homes.requestsFor('/v1/account/profile')).toHaveLength(0);
        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);
        consoleErrorSpy.mockRestore();
    });

    it('preloads Ionicons without registering unused FontAwesome on native', async () => {
        options.mockedPlatformOS = 'ios';

        await fixture.renderSettledRootLayout();

        expect(loadAsyncMock).toHaveBeenCalledTimes(1);
        const fontMap = loadAsyncMock.mock.calls[0]?.[0];
        expect(fontMap).toEqual(expect.objectContaining({
            ...ioniconsFontMock,
        }));
        expect(fontMap).not.toHaveProperty('FontAwesome');
    });

    it('keeps web startup usable while every injected font family load settles in the background', async () => {
        options.mockedPlatformOS = 'web';
        fromModuleMock.mockImplementation(() => ({ uri: 'https://example.com/font.ttf' }));

        const appended: Node[] = [];
        const append = document.head.appendChild.bind(document.head);
        const appendChild = vi.spyOn(document.head, 'appendChild').mockImplementation(node => {
            appended.push(node);
            return append(node);
        });
        const fontLoadResolvers: Array<() => void> = [];
        const fontLoadMock = vi.fn(() => new Promise<FontFace[]>((resolve) => {
            fontLoadResolvers.push(() => resolve([]));
        }));

        Object.defineProperty(document, 'fonts', {
            value: { load: fontLoadMock },
            configurable: true,
        });

        const screen = await fixture.renderSettledRootLayout();
        const { flushHookEffects } = await import('@/dev/testkit');
        await flushHookEffects({ cycles: 1 });

        expect(loadAsyncMock).toHaveBeenCalledTimes(0);
        expect(fontLoadMock).toHaveBeenCalledTimes(10);
        expect(fontLoadMock).toHaveBeenCalledWith('1em "Inter-Regular"');
        expect(fontLoadMock).toHaveBeenCalledWith('1em "IBMPlexMono-Regular"');
        expect(fontLoadMock).toHaveBeenCalledWith('1em "Ionicons"');
        expect(fontLoadMock).not.toHaveBeenCalledWith('1em "FontAwesome"');
        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);

        for (const resolveFontLoad of fontLoadResolvers.slice(0, -1)) {
            resolveFontLoad();
        }
        await flushHookEffects({ cycles: 1 });
        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);

        fontLoadResolvers.at(-1)?.();
        await flushHookEffects();

        // We inject a <style> for @font-face rules and also add a <style> for UI font scaling overrides
        // (other head additions are not this contract).
        expect(appended.map((n) => (n as Element).id)).toEqual(expect.arrayContaining(['happier-web-font-faces', 'happier-ui-font-scale-overrides']));
        const texts = appended.map((n) => String(n?.textContent ?? ''));
        expect(texts.some((t) => t.includes('@font-face'))).toBe(true);
        expect(texts.some((t) => t.includes('Inter-Regular'))).toBe(true);
        expect(texts.some((t) => t.includes('Ionicons'))).toBe(true);
        expect(texts.some((t) => t.includes('FontAwesome'))).toBe(false);
        expect(texts.some((t) => t.includes('example.com/font.ttf'))).toBe(true);
        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);
    });

    it('continues web startup after injected font family loads fail', async () => {
        options.mockedPlatformOS = 'web';
        fromModuleMock.mockImplementation(() => ({ uri: 'https://example.com/font.ttf' }));
        const fontLoadMock = vi.fn(async () => {
            throw new Error('font unavailable');
        });

        Object.defineProperty(document, 'fonts', {
            value: { load: fontLoadMock },
            configurable: true,
        });

        const screen = await fixture.renderSettledRootLayout();

        expect(fontLoadMock).toHaveBeenCalledTimes(10);
        expect(fontLoadMock).not.toHaveBeenCalledWith('1em "FontAwesome"');
        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);
    });

    it('continues web startup when FontFaceSet is unavailable', async () => {
        options.mockedPlatformOS = 'web';
        fromModuleMock.mockImplementation(() => ({ uri: 'https://example.com/font.ttf' }));

        Object.defineProperty(document, 'fonts', {
            value: undefined,
            configurable: true,
        });

        const screen = await fixture.renderSettledRootLayout();

        expect(loadAsyncMock).not.toHaveBeenCalled();
        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);
    });

    it('continues web startup when the font-face stylesheet cannot be injected', async () => {
        options.mockedPlatformOS = 'web';
        fromModuleMock.mockImplementation(() => ({ uri: 'https://example.com/font.ttf' }));
        const fontLoadMock = vi.fn(async () => []);
        const append = document.head.appendChild.bind(document.head);
        const appendChild = vi.spyOn(document.head, 'appendChild').mockImplementation(node => {
            if (node instanceof HTMLElement && node.id === 'happier-web-font-faces') {
                throw new Error('stylesheet unavailable');
            }
            return append(node);
        });

        Object.defineProperty(document, 'fonts', {
            value: { load: fontLoadMock },
            configurable: true,
        });

        const screen = await fixture.renderSettledRootLayout();

        expect(appendChild).toHaveBeenCalledWith(expect.objectContaining({
            id: 'happier-web-font-faces',
        }));
        expect(fontLoadMock).not.toHaveBeenCalled();
        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);
    });

    it('does not surface font loading timeouts as errors in web automation contexts', async () => {
        // Playwright (and other automation) sets navigator.webdriver=true. In that context, expo-font's
        // web FontFaceObserver path can time out even when font files are reachable (headless quirks).
        // We should not show startup error overlays for that case.
        Object.defineProperties(navigator, {
            webdriver: { value: true, configurable: true },
            userAgent: { value: 'HeadlessChrome', configurable: true },
        });
        const addEventListenerSpy = vi.spyOn(window, 'addEventListener');

        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        loadAsyncMock.mockRejectedValueOnce(new Error('6000ms timeout exceeded'));

        const screen = await fixture.renderSettledRootLayout();

        // In automation contexts, skip expo-font on web entirely to avoid FontFaceObserver's
        // timeout behavior surfacing as dev overlays (uncaught errors / unhandled rejections).
        expect(loadAsyncMock).toHaveBeenCalledTimes(0);
        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);

        // Verify we install a suppression handler for FontFaceObserver's timeout behavior, since
        // other font loads (e.g. icon fonts) may still trigger it in automation.
        const unhandledRejectionListener = addEventListenerSpy.mock.calls.find(
            (call) => call[0] === 'unhandledrejection'
        )?.[1] as ((event: any) => void) | undefined;
        expect(typeof unhandledRejectionListener).toBe('function');
        const preventDefault = vi.fn();
        const stopImmediatePropagation = vi.fn();
        unhandledRejectionListener?.({
            reason: Object.assign(new Error('6000ms timeout exceeded'), { stack: '...fontfaceobserver...' }),
            preventDefault,
            stopImmediatePropagation,
        });
        expect(preventDefault).toHaveBeenCalledTimes(1);
        expect(stopImmediatePropagation).toHaveBeenCalledTimes(1);

        // Some environments surface FontFaceObserver timeouts without an informative stack string.
        unhandledRejectionListener?.({
            reason: Object.assign(new Error('6000ms timeout exceeded'), { stack: '' }),
            preventDefault,
            stopImmediatePropagation,
        });
        expect(preventDefault).toHaveBeenCalledTimes(2);
        expect(stopImmediatePropagation).toHaveBeenCalledTimes(2);

        // Some environments use a different casing in the stack string (e.g. "FontFaceObserver").
        unhandledRejectionListener?.({
            reason: Object.assign(new Error('6000ms timeout exceeded'), { stack: '...FontFaceObserver...' }),
            preventDefault,
            stopImmediatePropagation,
        });
        expect(preventDefault).toHaveBeenCalledTimes(3);
        expect(stopImmediatePropagation).toHaveBeenCalledTimes(3);

        // Some environments surface FontFaceObserver failures as uncaught errors (not unhandled rejections).
        const errorListener = addEventListenerSpy.mock.calls.find(
            (call) => call[0] === 'error'
        )?.[1] as ((event: any) => void) | undefined;
        expect(typeof errorListener).toBe('function');
        const preventDefaultError = vi.fn();
        const stopImmediatePropagationError = vi.fn();
        errorListener?.({
            message: '6000ms timeout exceeded',
            error: Object.assign(new Error('6000ms timeout exceeded'), { stack: '...fontfaceobserver...' }),
            preventDefault: preventDefaultError,
            stopImmediatePropagation: stopImmediatePropagationError,
        });
        expect(preventDefaultError).toHaveBeenCalledTimes(1);
        expect(stopImmediatePropagationError).toHaveBeenCalledTimes(1);
        errorListener?.({
            message: '6000ms timeout exceeded',
            error: Object.assign(new Error('6000ms timeout exceeded'), { stack: '' }),
            preventDefault: preventDefaultError,
            stopImmediatePropagation: stopImmediatePropagationError,
        });
        expect(preventDefaultError).toHaveBeenCalledTimes(2);
        expect(stopImmediatePropagationError).toHaveBeenCalledTimes(2);

        errorListener?.({
            message: '6000ms timeout exceeded',
            error: Object.assign(new Error('6000ms timeout exceeded'), { stack: '...FontFaceObserver...' }),
            preventDefault: preventDefaultError,
            stopImmediatePropagation: stopImmediatePropagationError,
        });
        expect(preventDefaultError).toHaveBeenCalledTimes(3);
        expect(stopImmediatePropagationError).toHaveBeenCalledTimes(3);

        const fontInitErrors = consoleErrorSpy.mock.calls.filter(
            (call) => call[0] === 'Failed to load fonts during init, continuing startup:'
        );
        expect(fontInitErrors).toHaveLength(0);
    });

    it('does not surface font loading timeouts as errors on web startup', async () => {
        const addEventListenerSpy = vi.spyOn(window, 'addEventListener');

        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        loadAsyncMock.mockRejectedValueOnce(new Error('6000ms timeout exceeded'));

        const screen = await fixture.renderSettledRootLayout();

        // On web we no longer invoke expo-font at all (it uses FontFaceObserver with a hard-coded
        // timeout and can surface uncaught errors / unhandled rejections). Web fonts are injected
        // via `@font-face` rules instead.
        expect(loadAsyncMock).toHaveBeenCalledTimes(0);
        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);
        // Non-automation web startup should not install global error suppression handlers.
        // Other web-only runtime helpers (viewport/safe-area) may still register resize listeners.
        const installedEvents = addEventListenerSpy.mock.calls.map((call) => call[0]);
        expect(installedEvents).not.toContain('error');
        expect(installedEvents).not.toContain('unhandledrejection');

        const fontInitErrors = consoleErrorSpy.mock.calls.filter(
            (call) => call[0] === 'Failed to load fonts during init, continuing startup:'
        );
        expect(fontInitErrors).toHaveLength(0);
    });

    it('does not install FontFaceObserver timeout suppression listeners on non-automation web startup', async () => {
        const addEventListenerSpy = vi.spyOn(window, 'addEventListener');

        const screen = await fixture.renderSettledRootLayout();

        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);
        const installedEvents = addEventListenerSpy.mock.calls.map((call) => call[0]);
        expect(installedEvents).not.toContain('error');
        expect(installedEvents).not.toContain('unhandledrejection');
    });

    it('does not surface synchronous expo-font errors as console errors on web startup', async () => {
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        loadAsyncMock.mockImplementationOnce(() => {
            throw new Error('6000ms timeout exceeded');
        });

        const screen = await fixture.renderSettledRootLayout();

        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);
        expect(loadAsyncMock).toHaveBeenCalledTimes(0);
        const fontInitErrors = consoleErrorSpy.mock.calls.filter(
            (call) => call[0] === 'Failed to load fonts during init, continuing startup:'
        );
        expect(fontInitErrors).toHaveLength(0);
    });

    it('treats DOM environments as web even when Platform.OS is misreported', async () => {
        // In some web builds/environments, Platform.OS can be surprising. If we're running with a DOM,
        // don't block startup on expo-font, since its FontFaceObserver path can time out.
        options.mockedPlatformOS = 'ios';
        options.retainDomOnNative = true;

        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        loadAsyncMock.mockRejectedValueOnce(new Error('6000ms timeout exceeded'));

        const screen = await fixture.renderSettledRootLayout();

        expect(loadAsyncMock).toHaveBeenCalledTimes(0);
        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);

        const fontInitErrors = consoleErrorSpy.mock.calls.filter(
            (call) => call[0] === 'Failed to load fonts during init, continuing startup:'
        );
        expect(fontInitErrors).toHaveLength(0);
    });
});
