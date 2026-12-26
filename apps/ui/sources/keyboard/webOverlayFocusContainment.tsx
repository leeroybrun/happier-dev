import * as React from 'react';
import { findLast } from '@/utils/findLast';
import { findFirstWebFocusableElement, isEligibleFocusTarget, listWebFocusableElements } from './webFocusableElements';

import {
    readDocumentFocusReturnTarget,
    restoreFocusToBestTarget,
    useFocusReturnFallbackRef,
    type FocusReturnMutableRef,
    type FocusReturnRef,
    type FocusReturnTarget,
} from './focusReturn';

const overlayTabHandlers = new WeakMap<HTMLElement, (event: KeyboardEvent) => void>();

function getContainingWebOverlay(target: Element | null): HTMLElement | null {
    for (let element = target; element; element = element.parentElement) {
        if (element instanceof HTMLElement && overlayTabHandlers.has(element)) return element;
    }
    return null;
}

/** Retained portal inputs can be DOM descendants of an overlay without sharing its React tree. */
export function forwardWebOverlayTab(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.key !== 'Tab' || event.isComposing) return;
    if (!(event.target instanceof HTMLElement)) return;

    const container = getContainingWebOverlay(event.target);
    if (container) overlayTabHandlers.get(container)?.(event);
}

export type WebOverlayFocusContainmentOptions = Readonly<{
    active: boolean;
    containerRef: Readonly<{ current: HTMLElement | null }>;
    fallbackRef?: FocusReturnRef;
    /** Makes focus-return authority explicit for each overlay owner. */
    focusReturn: WebOverlayFocusReturnStrategy;
}>;

/**
 * Retained pane overlays must use `pre-mutation` so their command owner
 * supplies focus from before the underlay becomes inert. Portal modals have no
 * retained inert underlay and explicitly retain their incumbent activation-time
 * capture behavior.
 */
export type WebOverlayFocusReturnStrategy =
    | Readonly<{
        kind: 'activation-time';
    }>
    | Readonly<{
        kind: 'provided';
        ref: FocusReturnRef;
        /** Geometry anchors may not be focusable; capture the opening control before containment. */
        fallback?: 'activation-time';
    }>
    | Readonly<{
        kind: 'pre-mutation';
        ref: FocusReturnMutableRef;
        /** Clears a capture that opened docked before it can become an overlay. */
        discardPendingCapture: boolean;
    }>;

/**
 * Web-only focus custody for in-layout overlays. Overlay/pane owners retain
 * their own rendering, motion, Escape, and close lifecycle; this hook only
 * keeps keyboard focus within an already-active DOM overlay and returns it on
 * release.
 */
export function useWebOverlayFocusContainment(options: WebOverlayFocusContainmentOptions): void {
    const contextFallbackRef = useFocusReturnFallbackRef<FocusReturnTarget>();
    const returnTargetRef = React.useRef<FocusReturnTarget>(null);
    const fallbackRef = options.fallbackRef ?? contextFallbackRef;
    // Read at release: a modal's content can publish its chrome (and with it this fallback) after the
    // modal activated, and a policy change must not release and re-take focus from the open overlay.
    const activationTimeFallbackRef = React.useRef(false);
    activationTimeFallbackRef.current = options.focusReturn.kind === 'provided'
        && options.focusReturn.fallback === 'activation-time';
    const preMutationFocusReturnRef = options.focusReturn.kind === 'pre-mutation'
        ? options.focusReturn.ref
        : null;
    const discardPendingCapture = options.focusReturn.kind === 'pre-mutation'
        && options.focusReturn.discardPendingCapture;
    const discardPendingCaptureRef = React.useRef(discardPendingCapture);
    discardPendingCaptureRef.current = discardPendingCapture;

    React.useEffect(() => {
        if (!discardPendingCapture || !preMutationFocusReturnRef) return;
        preMutationFocusReturnRef.current = null;
    }, [discardPendingCapture, preMutationFocusReturnRef]);

    React.useLayoutEffect(() => {
        if (!options.active || typeof document === 'undefined') return;

        const container = options.containerRef.current;
        if (!container || isWithinInertSubtree(container)) return;

        const activationTarget = readDocumentFocusReturnTarget(document);
        const originFallback = options.focusReturn.kind === 'provided'
            ? options.focusReturn.ref?.fallback
            : undefined;
        returnTargetRef.current = options.focusReturn.kind === 'activation-time'
            ? readDocumentFocusReturnTarget(document)
            : options.focusReturn.kind === 'provided'
                ? options.focusReturn.ref?.current
                : takePreMutationFocusReturnTarget(preMutationFocusReturnRef);
        // A retained editor can become modal without opening new content. Keep its caret;
        // initial openings from outside the pane still establish focus in the modal shell.
        if (!container.contains(document.activeElement) && !focusElement(container)) {
            focusFirstElement(container);
        }

        return () => {
            const returnTarget = returnTargetRef.current;
            returnTargetRef.current = null;

            // An inert ancestor means a higher overlay owns this subtree. The shell's own
            // inert flag can instead be its ordinary close, with focus still needing release.
            if (isReleasedFocusSuppressed(container)) return;

            const restoreReleasedFocus = () => {
                // Becoming docked releases containment, not the still-open editor's focus.
                // A real close (or an inert hidden pane) still restores its opener/fallback.
                const focused = document.activeElement;
                if (discardPendingCaptureRef.current && isEligibleFocusTarget(focused)
                    && container.contains(focused)) return;
                const eligibleReturnTarget = isEligibleFocusTarget(returnTarget)
                    ? returnTarget
                    : null;
                const fallbackTarget = isEligibleFocusTarget(fallbackRef?.current)
                    ? fallbackRef.current
                    : null;
                const eligibleActivationTarget = activationTimeFallbackRef.current && isEligibleFocusTarget(activationTarget)
                    ? activationTarget
                    : null;
                if (restoreFocusToBestTarget(
                    { current: eligibleReturnTarget, fallback: originFallback },
                    { current: eligibleActivationTarget },
                )) return;
                restoreFocusToBestTarget({ current: fallbackTarget });
            };
            restoreReleasedFocus();
            // This release runs inside a React commit. When the shell stays in the document (a modal
            // animating out), React then re-focuses the element that held focus before the commit —
            // inside this shell — undoing the release. Re-assert once the commit is done, but only
            // while focus is still in this shell or nowhere, so an overlay that took focus meanwhile keeps it.
            queueMicrotask(() => {
                const focused = document.activeElement;
                if (focused && focused !== document.body && !container.contains(focused)) return;
                if (isReleasedFocusSuppressed(container)) return;
                restoreReleasedFocus();
            });
        };
    }, [
        fallbackRef,
        options.active,
        options.containerRef,
        options.focusReturn.kind,
        preMutationFocusReturnRef,
    ]);

    React.useLayoutEffect(() => {
        if (!options.active || typeof document === 'undefined') return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.key !== 'Tab') return;

            const container = options.containerRef.current;
            if (!container || isWithinInertSubtree(container)) return;

            const focusableElements = listWebFocusableElements(container);
            if (focusableElements.length === 0) {
                event.preventDefault();
                event.stopPropagation();
                focusElement(container);
                return;
            }

            const firstFocusableElement = focusableElements[0]!;
            const lastFocusableElement = focusableElements[focusableElements.length - 1]!;
            const activeElement = document.activeElement;
            const focusIsOutsideOverlay = activeElement == null || !container.contains(activeElement);
            const shouldWrapBackward = event.shiftKey
                && (focusIsOutsideOverlay || activeElement === container || activeElement === firstFocusableElement);
            const shouldWrapForward = !event.shiftKey
                && (focusIsOutsideOverlay || activeElement === container || activeElement === lastFocusableElement);
            if (!shouldWrapBackward && !shouldWrapForward) return;

            event.preventDefault();
            event.stopPropagation();
            // Match normal Tab navigation, including revealing a control in a scrollable modal body.
            focusElement(shouldWrapBackward ? lastFocusableElement : firstFocusableElement, false);
        };

        const container = options.containerRef.current;
        if (container) overlayTabHandlers.set(container, handleKeyDown);
        const stopWatchingFocusRemoval = container ? watchFocusedDescendantRemoval(container) : undefined;

        // Bubble phase: a control that uses Tab itself (a code editor indenting) handles it on its own element
        // first and prevents it; only a Tab nothing claimed moves focus, and only that one is contained.
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            stopWatchingFocusRemoval?.();
            if (container) overlayTabHandlers.delete(container);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [options.active, options.containerRef]);
}

function watchFocusedDescendantRemoval(container: HTMLElement): () => void {
    let target: Element | null = null;
    const focusPath = new Set<Node>();
    const observer = new MutationObserver((mutations) => {
        if (!target || target.isConnected) return;
        observer.disconnect();
        target = null;
        const removal = mutations.find(({ target: parent, removedNodes }) =>
            container.contains(parent) && Array.from(removedNodes).some(node => focusPath.has(node)),
        );
        focusPath.clear();
        // The browser falls back to the document when a focused row vanishes. Keep a
        // focus move by the person or a newer overlay, and let closing overlays return focus.
        const focused = document.activeElement;
        if (!container.isConnected || isWithinInertSubtree(container)
            || (focused && focused !== document.body && focused !== document.documentElement)) return;
        const focusable = listWebFocusableElements(container);
        // Prefer a surviving control in the next row, then the closest earlier control.
        // The removed branch's siblings locate those controls without scanning on each focus move.
        const nextSibling = removal?.nextSibling;
        const previousSibling = removal?.previousSibling;
        const next = nextSibling && container.contains(nextSibling) ? nextSibling : null;
        const previous = previousSibling && container.contains(previousSibling) ? previousSibling : null;
        const neighbor = (next && focusable.find(element => next.contains(element)))
            ?? (previous && findLast(focusable, element => previous.contains(element)
                || (previous.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING) !== 0))
            ?? (next && focusable.find(element =>
                (next.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0));
        if (!focusElement(neighbor ?? focusable[0])) focusElement(container);
    });
    const watchFocus = () => {
        observer.disconnect();
        focusPath.clear();
        const focused = document.activeElement;
        target = focused !== container && getContainingWebOverlay(focused) === container ? focused : null;
        // Only changes along the focused control's ancestor chain can detach it.
        for (let node = target; node && node !== container && node.parentElement; node = node.parentElement) {
            focusPath.add(node);
            observer.observe(node.parentElement, { childList: true });
        }
    };
    document.addEventListener('focusin', watchFocus);
    watchFocus();
    return () => {
        document.removeEventListener('focusin', watchFocus);
        observer.disconnect();
    };
}

function takePreMutationFocusReturnTarget(ref: FocusReturnMutableRef | null): FocusReturnTarget {
    if (!ref) return null;
    const target = ref.current;
    ref.current = null;
    return target;
}

/**
 * Moves keyboard focus into a control that just replaced the one that had it (a "+ Set" that becomes
 * the value's editor), so focus never falls to the page body. A text entry wins over the controls
 * around it, since that is what the person came to fill in.
 */
export function focusFirstEntryWithin(container: HTMLElement): boolean {
    const focusable = listWebFocusableElements(container);
    const entry = focusable.find((element) => element.matches('textarea, input, [contenteditable="true"]'));
    return focusElement(entry ?? focusable[0] ?? null);
}

function focusFirstElement(container: HTMLElement): boolean {
    const firstFocusableElement = findFirstWebFocusableElement(container);
    return firstFocusableElement ? focusElement(firstFocusableElement) : false;
}

function isWithinInertSubtree(element: HTMLElement): boolean {
    return element.closest('[inert]') != null;
}

function isReleasedFocusSuppressed(container: HTMLElement): boolean {
    if (container.parentElement?.closest('[inert]')) return true;
    if (!container.hasAttribute('inert')) return false;
    // A self-hidden shell must not reclaim focus another overlay already took.
    const focused = document.activeElement;
    return focused != null && focused !== document.body && focused !== document.documentElement
        && !container.contains(focused);
}

function canFocus(target: FocusReturnTarget): target is HTMLElement {
    if (!target || typeof target !== 'object') return false;
    return typeof target.focus === 'function' && target.isConnected !== false;
}

function focusElement(target: FocusReturnTarget, preventScroll = true): boolean {
    if (!canFocus(target)) return false;
    try {
        target.focus({ preventScroll });
        return true;
    } catch {
        try {
            target.focus();
            return true;
        } catch {
            return false;
        }
    }
}
