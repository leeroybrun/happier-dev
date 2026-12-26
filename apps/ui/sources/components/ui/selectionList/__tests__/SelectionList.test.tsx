import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderScreen } from '@/dev/testkit';
import { flattenTestStyle as flattenStyle } from '@/dev/testkit/harness/popoverHarness';
import { setReducedMotionPreferenceOverride } from '@/hooks/ui/useReducedMotionPreference';

import type { SelectionListProps, SelectionListStep } from '../_types';

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock();
});

function makeRootStep(overrides: Partial<SelectionListStep> = {}): SelectionListStep {
    return {
        id: 'root',
        title: 'Worktrees',
        inputPlaceholder: 'Search worktrees',
        sections: [
            {
                kind: 'static',
                id: 'favorites',
                title: 'FAVORITES',
                options: [
                    { id: 'fav-a', label: 'Favorite A' },
                    { id: 'fav-b', label: 'Favorite B', disabled: true },
                ],
            },
            {
                kind: 'static',
                id: 'recent',
                title: 'RECENT',
                options: [
                    { id: 'rec-a', label: 'Recent A', subtitle: 'main' },
                ],
            },
        ],
        footerHints: [
            { id: 'navigate', label: '↑↓', description: 'navigate' },
            { id: 'enter', label: '↵', description: 'select' },
        ],
        ...overrides,
    };
}

function defaultProps(overrides: Partial<SelectionListProps> = {}): SelectionListProps {
    return {
        rootStep: makeRootStep(),
        onSelect: vi.fn(),
        onRequestClose: vi.fn(),
        keyboardHintsEnabled: true,
        disableTransitions: true,
        testID: 'sl',
        ...overrides,
    };
}

function createInputNodeMock(focus: () => void) {
    return (element: { type: unknown }) => {
        if (element.type !== 'TextInput') return {};
        return {
            focus,
            addEventListener: () => {},
            removeEventListener: () => {},
        };
    };
}

function fireRootLayout(root: { props: Record<string, unknown> }, height: number): void {
    const onLayout = root.props.onLayout as ((event: unknown) => void) | undefined;
    if (typeof onLayout !== 'function') {
        throw new Error('expected SelectionList root onLayout');
    }
    onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height } } });
}

type TextNode = Readonly<{ children?: ReadonlyArray<unknown> }>;

function textOf(node: TextNode | null): string {
    if (node == null) return '';
    return (node.children ?? [])
        .map((child) => (typeof child === 'string' ? child : child && typeof child === 'object' ? textOf(child as TextNode) : ''))
        .join('');
}

function fireNodeLayout(node: { props: Record<string, unknown> }, height: number): void {
    const onLayout = node.props.onLayout as ((event: unknown) => void) | undefined;
    if (typeof onLayout !== 'function') {
        throw new Error('expected node onLayout');
    }
    onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height } } });
}

describe('SelectionList (orchestrator)', () => {
    it('publishes the single keyboard-highlighted option to its demand callback', async () => {
        const { act } = await import('react-test-renderer');
        const { SelectionList } = await import('../SelectionList');
        const highlighted: string[] = [];
        const screen = await renderScreen(<SelectionList {...defaultProps({ rootStep: makeRootStep({
            autoFocusFirstOption: false,
            sections: [{ kind: 'static', id: 'sessions', options: [
                { id: 'first', label: 'First', onHighlight: () => highlighted.push('first') },
                { id: 'second', label: 'Second', onHighlight: () => highlighted.push('second') },
            ] }],
        }) })} />);
        expect(highlighted).toEqual([]);
        const header = () => screen.findAllByTestId('sl:header').find(node => typeof node.props.onKeyPress === 'function')!;
        const key = { key: 'ArrowDown', nativeEvent: { key: 'ArrowDown' }, preventDefault() {}, stopPropagation() {} };
        await act(async () => header().props.onKeyPress(key));
        expect(highlighted).toEqual(['first']);
        await act(async () => header().props.onKeyPress(key));
        expect(highlighted).toEqual(['first', 'second']);
    });
    beforeEach(() => {
        // A hover-capable fine pointer. The reduced-motion preference is watched once per realm from the
        // first query, so a blanket `matches: true` would turn reduced motion on for every later case.
        vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia: (query: string) => ({ matches: query !== '(prefers-reduced-motion: reduce)' }) }));
        vi.stubGlobal('navigator', { maxTouchPoints: 0 });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('suppresses authored keyboard hints on touch even when the caller enables hints', async () => {
        vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }));
        vi.stubGlobal('navigator', { maxTouchPoints: 1 });
        const { SelectionList } = await import('../SelectionList');
        const onSelect = vi.fn();
        const screen = await renderScreen(<SelectionList {...defaultProps({ onSelect })} />);

        expect(screen.findByTestId('sl:footer')).toBeNull();
        await screen.pressByTestIdAsync('sl:root:option:fav-a');
        expect(onSelect).toHaveBeenCalledWith('fav-a', expect.objectContaining({ id: 'fav-a' }));
    });

    it('lets a step wait for keyboard navigation before highlighting or activating an action', async () => {
        const { act } = await import('react-test-renderer');
        const { SelectionList } = await import('../SelectionList');
        const onSelect = vi.fn();
        const screen = await renderScreen(<SelectionList {...defaultProps({
            rootStep: makeRootStep({ autoFocusFirstOption: false }),
            onSelect,
        })} />);
        const header = () => screen.findAllByTestId('sl:header')
            .find((node) => typeof node.props.onKeyPress === 'function')!;
        const key = (key: string) => ({ key, nativeEvent: { key }, preventDefault: () => {}, stopPropagation: () => {} });

        expect(header().props.activeDescendantId).toBeUndefined();
        await act(async () => { header().props.onKeyPress(key('Enter')); });
        expect(onSelect).not.toHaveBeenCalled();
        await act(async () => { header().props.onKeyPress(key('ArrowDown')); });
        expect(header().props.activeDescendantId).toBe('sl:root:option:fav-a');
        await act(async () => { header().props.onKeyPress(key('Enter')); });
        expect(onSelect).toHaveBeenCalledWith('fav-a', expect.objectContaining({ id: 'fav-a' }));
    });

    it('renders the persistent search header and footer when keyboardHintsEnabled is true', async () => {
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(<SelectionList {...defaultProps()} />);
        expect(screen.findByTestId('sl:header')).not.toBeNull();
        expect(screen.findByTestId('sl:footer')).not.toBeNull();
        expect(screen.findByTestId('sl:footer:hint:enter')).not.toBeNull();
        expect(screen.findByTestId('sl:footer:hint:navigate')).not.toBeNull();
    });

    it('pins the container height to maxHeight when fixedToMaxHeight behavior is requested', async () => {
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(
            <SelectionList
                {...defaultProps({
                    heightBehavior: 'fixedToMaxHeight',
                    maxHeight: 320,
                })}
            />,
        );
        const root = screen.findByTestId('sl') as unknown as { props: { style?: unknown } };
        const flat = flattenStyle(root.props.style);

        expect(flat.maxHeight).toBe(320);
        expect(flat.height).toBe(320);
    });

    it('keeps content-sized height by default even when maxHeight is provided', async () => {
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(
            <SelectionList
                {...defaultProps({
                    maxHeight: 320,
                })}
            />,
        );
        const root = screen.findByTestId('sl') as unknown as { props: { style?: unknown } };
        const flat = flattenStyle(root.props.style);

        expect(flat.maxHeight).toBe(320);
        expect(flat.height).toBeUndefined();

        const content = screen.findByTestId('sl:content') as unknown as { props: { style?: unknown } };
        const contentStyle = flattenStyle(content.props.style);
        expect(contentStyle.flex).toBeUndefined();
        expect(contentStyle.flexGrow).toBe(0);
        expect(contentStyle.flexShrink).toBe(1);
    });

    it('keeps the animated body content-sized when maxHeight is only a cap', async () => {
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(
            <SelectionList
                {...defaultProps({
                    disableTransitions: false,
                    maxHeight: 320,
                })}
            />,
        );

        const animatedHeight = screen.findByTestId('sl:animatedHeight') as unknown as { props: { style?: unknown } };
        const animatedStyle = flattenStyle(animatedHeight.props.style);
        expect(animatedStyle.flex).toBe(0);
        expect(animatedStyle.flexGrow).toBe(0);
        expect(animatedStyle.flexShrink).toBe(1);
        expect(animatedStyle.flexBasis).toBe('auto');
    });

    it('reveals measured native popover content at its capped content height', async () => {
        const { act } = await import('react-test-renderer');
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(
            <SelectionList
                {...defaultProps({
                    heightBehavior: 'measuredToMaxHeight',
                    maxHeight: 320,
                })}
            />,
        );

        const initialRoot = screen.findByTestId('sl') as unknown as { props: Record<string, unknown> };
        expect(flattenStyle(initialRoot.props.style).height).toBe(320);
        expect(flattenStyle(initialRoot.props.style).opacity).toBe(0);
        expect(initialRoot.props.pointerEvents).toBe('none');

        const headerFrame = screen.findByTestId('sl:headerFrame') as unknown as { props: Record<string, unknown> };
        const measureHost = screen.findByTestId('sl:measure') as unknown as { props: Record<string, unknown> };
        const footerFrame = screen.findByTestId('sl:footerFrame') as unknown as { props: Record<string, unknown> };

        await act(async () => {
            fireNodeLayout(headerFrame, 44);
            fireNodeLayout(measureHost, 120);
            fireNodeLayout(footerFrame, 32);
        });

        const measuredRoot = screen.findByTestId('sl') as unknown as { props: Record<string, unknown> };
        expect(flattenStyle(measuredRoot.props.style).height).toBe(196);
        expect(flattenStyle(measuredRoot.props.style).opacity).toBe(1);
        expect(measuredRoot.props.pointerEvents).toBeUndefined();
    });

    it('counts body header and footer slots in the measured native popover height', async () => {
        const { act } = await import('react-test-renderer');
        const { SelectionList } = await import('../SelectionList');
        const { View } = await import('react-native');
        const screen = await renderScreen(
            <SelectionList
                {...defaultProps({
                    heightBehavior: 'measuredToMaxHeight',
                    maxHeight: 320,
                    bodyHeader: <View testID="slot-header" />,
                    bodyFooter: <View testID="slot-footer" />,
                })}
            />,
        );

        await act(async () => {
            fireNodeLayout(screen.findByTestId('sl:headerFrame') as unknown as { props: Record<string, unknown> }, 44);
            fireNodeLayout(screen.findByTestId('sl:measure') as unknown as { props: Record<string, unknown> }, 120);
            fireNodeLayout(screen.findByTestId('sl:footerFrame') as unknown as { props: Record<string, unknown> }, 32);
            fireNodeLayout(screen.findByTestId('sl:bodyHeader') as unknown as { props: Record<string, unknown> }, 30);
            fireNodeLayout(screen.findByTestId('sl:bodyFooter') as unknown as { props: Record<string, unknown> }, 50);
        });

        // Slots scroll inside the body, so the body the popover sizes to is rows + slots.
        const measuredRoot = screen.findByTestId('sl') as unknown as { props: Record<string, unknown> };
        expect(flattenStyle(measuredRoot.props.style).height).toBe(276);
    });

    it('caps measured native popover content at maxHeight', async () => {
        const { act } = await import('react-test-renderer');
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(
            <SelectionList
                {...defaultProps({
                    heightBehavior: 'measuredToMaxHeight',
                    maxHeight: 320,
                })}
            />,
        );

        const headerFrame = screen.findByTestId('sl:headerFrame') as unknown as { props: Record<string, unknown> };
        const measureHost = screen.findByTestId('sl:measure') as unknown as { props: Record<string, unknown> };
        const footerFrame = screen.findByTestId('sl:footerFrame') as unknown as { props: Record<string, unknown> };

        await act(async () => {
            fireNodeLayout(headerFrame, 44);
            fireNodeLayout(measureHost, 900);
            fireNodeLayout(footerFrame, 32);
        });

        const measuredRoot = screen.findByTestId('sl') as unknown as { props: Record<string, unknown> };
        expect(flattenStyle(measuredRoot.props.style).height).toBe(320);
        expect(flattenStyle(measuredRoot.props.style).opacity).toBe(1);
    });

    it('debounces measured native popover shrink to avoid height jiggle', async () => {
        vi.useFakeTimers();
        try {
            const { act } = await import('react-test-renderer');
            const { SelectionList } = await import('../SelectionList');
            const screen = await renderScreen(
                <SelectionList
                    {...defaultProps({
                        heightBehavior: 'measuredToMaxHeight',
                        maxHeight: 320,
                    })}
                />,
            );

            const headerFrame = screen.findByTestId('sl:headerFrame') as unknown as { props: Record<string, unknown> };
            const measureHost = screen.findByTestId('sl:measure') as unknown as { props: Record<string, unknown> };
            const footerFrame = screen.findByTestId('sl:footerFrame') as unknown as { props: Record<string, unknown> };

            await act(async () => {
                fireNodeLayout(headerFrame, 40);
                fireNodeLayout(measureHost, 200);
                fireNodeLayout(footerFrame, 20);
            });
            expect(flattenStyle((screen.findByTestId('sl') as unknown as { props: { style?: unknown } }).props.style).height).toBe(260);

            await act(async () => {
                fireNodeLayout(measureHost, 80);
            });
            expect(flattenStyle((screen.findByTestId('sl') as unknown as { props: { style?: unknown } }).props.style).height).toBe(260);

            await act(async () => {
                vi.advanceTimersByTime(179);
            });
            expect(flattenStyle((screen.findByTestId('sl') as unknown as { props: { style?: unknown } }).props.style).height).toBe(260);

            await act(async () => {
                vi.advanceTimersByTime(1);
            });
            expect(flattenStyle((screen.findByTestId('sl') as unknown as { props: { style?: unknown } }).props.style).height).toBe(140);
        } finally {
            vi.useRealTimers();
        }
    });

    it('stabilizes content height by delaying shrink without pinning to maxHeight', async () => {
        vi.useFakeTimers();
        try {
            const { act } = await import('react-test-renderer');
            const { SelectionList } = await import('../SelectionList');
            const rootStep = makeRootStep();
            const shorterStep = makeRootStep({
                sections: [
                    {
                        kind: 'static',
                        id: 'single',
                        title: 'SINGLE',
                        options: [{ id: 'one', label: 'One' }],
                    },
                ],
            });
            const screen = await renderScreen(
                <SelectionList
                    {...defaultProps({
                        rootStep,
                        heightBehavior: 'stabilizedContentHeight',
                        maxHeight: 320,
                    })}
                />,
            );

            const firstRoot = screen.findByTestId('sl') as unknown as { props: Record<string, unknown> };
            act(() => {
                fireRootLayout(firstRoot, 240);
            });
            const grownRoot = screen.findByTestId('sl') as unknown as { props: { style?: unknown } };
            expect(flattenStyle(grownRoot.props.style).height).toBeUndefined();
            expect(flattenStyle(grownRoot.props.style).minHeight).toBe(240);

            await screen.update(
                <SelectionList
                    {...defaultProps({
                        rootStep: shorterStep,
                        heightBehavior: 'stabilizedContentHeight',
                        maxHeight: 320,
                    })}
                />,
            );
            const updatedRoot = screen.findByTestId('sl') as unknown as { props: Record<string, unknown> };
            act(() => {
                fireRootLayout(updatedRoot, 120);
            });
            const heldRoot = screen.findByTestId('sl') as unknown as { props: { style?: unknown } };
            expect(flattenStyle(heldRoot.props.style).minHeight).toBe(240);

            await act(async () => {
                vi.advanceTimersByTime(220);
            });
            const releasedRoot = screen.findByTestId('sl') as unknown as { props: { style?: unknown } };
            // The held floor is released back to the container's own shrinkable minimum.
            expect(flattenStyle(releasedRoot.props.style).minHeight).toBe(0);
            expect(flattenStyle(releasedRoot.props.style).height).toBeUndefined();
        } finally {
            vi.useRealTimers();
        }
    });

    it('lets the transition and its in-flow layer size to the results within a content-height cap', async () => {
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(
            <SelectionList {...defaultProps({
                disableTransitions: false,
                heightBehavior: 'stabilizedContentHeight',
                maxHeight: 320,
            })} />,
        );

        for (const id of ['sl:transition', 'sl:transition-current-layer']) {
            const frame = screen.findByTestId(id);
            expect(flattenStyle(frame.props.style)).toMatchObject({
                flexBasis: 'auto',
                flexShrink: 1,
            });
        }
    });

    it('does not render the footer when keyboardHintsEnabled is false', async () => {
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(
            <SelectionList {...defaultProps({ keyboardHintsEnabled: false })} />,
        );
        expect(screen.findByTestId('sl:footer:hint:enter')).toBeNull();
        expect(screen.findByTestId('sl:footer:hint:navigate')).toBeNull();
    });

    it('renders each non-virtualized section header under a stable testID with its own title and count', async () => {
        const base = makeRootStep();
        const rootStep = makeRootStep({
            sections: base.sections.map((section) => (
                section.kind === 'static' && section.id === 'favorites' ? { ...section, count: 2 } : section
            )),
        });
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(
            <SelectionList {...defaultProps({ rootStep, keyboardHintsEnabled: false })} />,
        );
        const favorites = textOf(screen.findByTestId('sl:section:favorites:header'));
        const recent = textOf(screen.findByTestId('sl:section:recent:header'));
        expect(favorites).toContain('FAVORITES');
        expect(favorites).toContain('2');
        expect(recent).toContain('RECENT');
        expect(recent).not.toContain('2');
    });

    it('does not invoke onSelect when a disabled option is pressed', async () => {
        const onSelect = vi.fn();
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(
            <SelectionList {...defaultProps({ onSelect })} />,
        );
        screen.pressByTestId('sl:root:option:fav-b');
        expect(onSelect).not.toHaveBeenCalled();
    });

    it('invokes onSelect when a non-disabled option is pressed', async () => {
        const onSelect = vi.fn();
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(
            <SelectionList {...defaultProps({ onSelect })} />,
        );
        screen.pressByTestId('sl:root:option:fav-a');
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0]?.[0]).toBe('fav-a');
    });

    it('filters static sections by the search input value (case-insensitive)', async () => {
        const { act } = await import('react-test-renderer');
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(<SelectionList {...defaultProps()} />);
        await act(async () => {
            screen.changeTextByTestId('sl:header:input', 'recent');
        });
        expect(screen.findByTestId('sl:root:option:rec-a')).not.toBeNull();
        expect(screen.findByTestId('sl:root:option:fav-a')).toBeNull();
    });

    it('shows the empty state when filter narrows to zero options', async () => {
        const { act } = await import('react-test-renderer');
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(<SelectionList {...defaultProps()} />);
        await act(async () => {
            screen.changeTextByTestId('sl:header:input', 'no-such-value-here');
        });
        expect(screen.findByTestId('sl:empty')).not.toBeNull();
    });

    it('does not move focus during step transitions (input remains the focusable element)', async () => {
        const detailStep: SelectionListStep = {
            id: 'detail',
            title: 'Detail',
            sections: [
                {
                    kind: 'static',
                    id: 's',
                    options: [{ id: 'x', label: 'X' }],
                },
            ],
        };
        const root = makeRootStep({
            sections: [
                {
                    kind: 'static',
                    id: 's',
                    options: [{ id: 'go', label: 'Go', openStep: detailStep }],
                },
            ],
        });
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(<SelectionList {...defaultProps({ rootStep: root })} />);
        const inputBefore = screen.findByTestId('sl:header:input');
        expect(inputBefore).not.toBeNull();
        await screen.pressByTestIdAsync('sl:root:option:go');
        expect(screen.findByTestId('sl:detail:option:x')).not.toBeNull();
        // Same test instance = same fiber: the canPop swap did not remount the input,
        // so DOM focus and the caret survive the step transition.
        expect(screen.findByTestId('sl:header:input')).toBe(inputBefore);
    });

    it('focuses the input on web when the caller opts into popover auto-focus', async () => {
        const focus = vi.fn();
        const { SelectionList } = await import('../SelectionList');
        await renderScreen(
            <SelectionList {...defaultProps({ autoFocusInputOnWeb: true })} />,
            { createNodeMock: createInputNodeMock(focus) },
        );
        expect(focus).toHaveBeenCalled();
    });

    it('re-focuses the input on web when the user drills into a sub-step', async () => {
        const focus = vi.fn();
        const detailStep: SelectionListStep = {
            id: 'detail',
            title: 'Detail',
            inputPlaceholder: 'Search branches',
            sections: [
                {
                    kind: 'static',
                    id: 'detail-section',
                    options: [{ id: 'detail-opt', label: 'Detail Option' }],
                },
            ],
        };
        const root = makeRootStep({
            sections: [
                {
                    kind: 'static',
                    id: 'root-section',
                    options: [{ id: 'go-detail', label: 'Open detail', openStep: detailStep }],
                },
            ],
        });
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(
            <SelectionList
                {...defaultProps({
                    rootStep: root,
                    autoFocusInputOnWeb: true,
                })}
            />,
            { createNodeMock: createInputNodeMock(focus) },
        );
        focus.mockClear();
        await screen.pressByTestIdAsync('sl:root:option:go-detail');
        expect(focus).toHaveBeenCalled();
    });

    it('renders the back chip on push and removes it after the user pops via the back chip', async () => {
        const detailStep: SelectionListStep = {
            id: 'detail',
            title: 'Detail',
            backLabel: 'Root',
            sections: [
                { kind: 'static', id: 's', options: [{ id: 'x', label: 'X' }] },
            ],
        };
        const root = makeRootStep({
            sections: [
                {
                    kind: 'static',
                    id: 's',
                    options: [{ id: 'go', label: 'Go', openStep: detailStep }],
                },
            ],
        });
        const { SelectionList } = await import('../SelectionList');
        const screen = await renderScreen(<SelectionList {...defaultProps({ rootStep: root })} />);
        await screen.pressByTestIdAsync('sl:root:option:go');
        expect(screen.findByTestId('sl:detail:option:x')).not.toBeNull();
        expect(screen.findByTestId('sl:header:leading:back-chip')).not.toBeNull();
        await screen.pressByTestIdAsync('sl:header:leading:back-chip');
        expect(screen.findByTestId('sl:header:leading:back-chip')).toBeNull();
        // Should now be back on root content
        expect(screen.findByTestId('sl:root:option:go')).not.toBeNull();
    });

    it('honors the reduced-motion preference by skipping the cross-slide and height animators', async () => {
        const { SelectionList } = await import('../SelectionList');
        const animated = await renderScreen(
            <SelectionList {...defaultProps({ disableTransitions: false })} />,
        );
        expect(animated.findByTestId('sl:transition')).not.toBeNull();
        expect(animated.findByTestId('sl:animatedHeight')).not.toBeNull();

        const { act } = await import('react-test-renderer');
        // The preference is a host-wide store: flip it inside act so mounted lists rerender in-band.
        await act(async () => { setReducedMotionPreferenceOverride(true); });
        try {
            const reduced = await renderScreen(
                <SelectionList {...defaultProps({ disableTransitions: false })} />,
            );
            expect(reduced.findByTestId('sl:body')).not.toBeNull();
            expect(reduced.findByTestId('sl:transition')).toBeNull();
            expect(reduced.findByTestId('sl:animatedHeight')).toBeNull();
        } finally {
            await act(async () => { setReducedMotionPreferenceOverride(null); });
        }
    });
});
