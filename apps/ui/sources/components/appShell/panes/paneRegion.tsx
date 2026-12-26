import * as React from 'react';
import { Platform } from 'react-native';

import { useDestinationFocusSignal } from '@/components/appShell/workspace/destinationInstanceContext';
import { readPressFocusReturnTarget, restoreFocusToBestTarget, type FocusReturnTarget } from '@/keyboard/focusReturn';
import { findFirstWebFocusableElement } from '@/keyboard/webFocusableElements';
import { allSignals, useLayoutPresentationSignal } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { paneRegionFocus, type PaneKeyboardRegion } from './paneRegionFocus';
export { focusPaneRegion } from './paneRegionFocus';

export { PaneRegionProvider, usePaneRegion, type PaneRegion } from './paneRegionContext';

let lastFocusedRegion: PaneKeyboardRegion | null = null;

function findFirstPaneControl(root: unknown) {
    // React Native also defines HTMLElement, without a document or DOM queries.
    return Platform.OS === 'web' && typeof HTMLElement !== 'undefined' && root instanceof HTMLElement
        ? findFirstWebFocusableElement(root) : null;
}

/** Attach to the existing labelled region View; no wrapper or additional focus listener is needed. */
export function usePaneRegionFocusBoundary(
    region: PaneKeyboardRegion,
    visible: boolean,
    additionalRootRef?: React.RefObject<unknown>,
    entry: 'control' | 'region' = 'control',
    fallback = false,
) {
    const destinationFocusedSignal = useDestinationFocusSignal();
    // A region registers only while its surface is presented and its destination focused. Both are followed by
    // subscription, so a retained tab's hide or show registers and withdraws the region without rendering its owner.
    const presentation = useLayoutPresentationSignal();
    const registrationSignal = React.useMemo(() => allSignals(destinationFocusedSignal, presentation), [destinationFocusedSignal, presentation]);
    const node = React.useRef<FocusReturnTarget>(null);
    const lastTarget = React.useRef<FocusReturnTarget>(null);
    const currentVisible = React.useRef(visible);
    currentVisible.current = visible;
    const ref = React.useCallback((value: unknown) => {
        // React Native host refs and DOM elements meet the shared focus-return boundary here.
        node.current = typeof value === 'object' && value !== null ? value as FocusReturnTarget : null;
    }, []);
    const onFocusCapture = React.useCallback((event: unknown) => {
        lastFocusedRegion = region;
        const focusEvent = typeof event === 'object' && event !== null
            ? event as Readonly<{ target?: unknown; nativeEvent?: unknown }> : null;
        const target = readPressFocusReturnTarget({ currentTarget: focusEvent?.target, nativeEvent: focusEvent?.nativeEvent });
        if (entry === 'region' || target !== node.current) lastTarget.current = target;
    }, [entry, region]);
    React.useEffect(() => {
        // Focus only starts and stops this registration: a subscription, so a tab switch renders nothing here.
        const start = (destinationFocused: boolean): (() => void) | void => {
            if (!destinationFocused || !visible) return;
            return paneRegionFocus.register(region, () => {
                const root = node.current;
                const additionalRoot = additionalRootRef?.current;
                return {
                    visible: currentVisible.current,
                    containsFocus: Platform.OS === 'web' && typeof HTMLElement !== 'undefined'
                        ? (root instanceof HTMLElement && root.contains(document.activeElement))
                            || (additionalRoot instanceof HTMLElement && additionalRoot.contains(document.activeElement))
                        : lastFocusedRegion === region,
                    focus: (requestedEntry) => {
                        // Keyboard cycling enters a semantic zone through its root. A return to
                        // the first control skips previously focused rows and uses the same zone.
                        const first = requestedEntry === 'first';
                        const entryTarget = entry === 'region' && !first ? root
                            : findFirstPaneControl(root) ?? findFirstPaneControl(additionalRoot) ?? root;
                        const restored = restoreFocusToBestTarget(first ? null : lastTarget, { current: entryTarget });
                        if (restored) lastFocusedRegion = region;
                        return restored;
                    },
                };
            }, fallback);
        };
        let current = registrationSignal.get();
        let stop = start(current);
        const unsubscribe = registrationSignal.subscribe(() => {
            if (registrationSignal.get() === current) return;
            current = registrationSignal.get();
            stop?.();
            stop = start(current);
        });
        return () => { unsubscribe(); stop?.(); };
    }, [additionalRootRef, entry, region, visible, registrationSignal, fallback]);
    return { ref, onFocusCapture, onFocus: onFocusCapture };
}
