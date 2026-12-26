import * as React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderScreen } from '@/dev/testkit';

// Android's platform renderer is the system boundary.
vi.mock('react-native', async () => {
    const { createReactNativeNativeMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeNativeMock({ platformOS: 'android' });
});

const { focusPaneRegion, usePaneRegionFocusBoundary } = await import('./paneRegion');
const { focusNamedPaneRegion, isNamedPaneRegionVisible } = await import('./paneRegionFocus');

/** React Native defines HTMLElement for its own host nodes, without a document or DOM queries. */
class NativeHostElement {
    focus = vi.fn();
}

afterEach(() => { vi.unstubAllGlobals(); });

it('answers and focuses a region on a phone, where host nodes are HTMLElements without a document', async () => {
    vi.stubGlobal('HTMLElement', NativeHostElement);
    vi.stubGlobal('document', undefined);
    const host = new NativeHostElement();
    function Region() {
        const { ref } = usePaneRegionFocusBoundary('sessionList', true);
        React.useLayoutEffect(() => { ref(host); return () => ref(null); }, [ref]);
        return null;
    }
    const screen = await renderScreen(<Region />);
    expect(isNamedPaneRegionVisible('sessionList')).toBe(true);
    expect(focusNamedPaneRegion('sessionList')).toBe(true);
    expect(host.focus).toHaveBeenCalled();
    expect(() => focusPaneRegion('next')).not.toThrow();
    await screen.unmount();
    expect(isNamedPaneRegionVisible('sessionList')).toBe(false);
});
