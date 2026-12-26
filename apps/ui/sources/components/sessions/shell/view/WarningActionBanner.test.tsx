/** @vitest-environment jsdom */
import * as React from 'react';
import { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { pressTestInstanceAsync, renderScreen } from '@/dev/testkit';
import { darkTheme, lightTheme } from '@/theme';

const windowDimensionsState = vi.hoisted(() => ({
    width: 1200,
    height: 800,
}));

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({
        useWindowDimensions: () => ({ ...windowDimensionsState, scale: 1, fontScale: 1 }),
    });
});

vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});

vi.mock('@hugeicons/react-native', () => ({
    HugeiconsIcon: (props: Record<string, unknown>) => React.createElement('HugeiconsIcon', props),
}));

vi.mock('@/components/ui/text/Text', () => ({
    Text: (props: Record<string, unknown> & { children?: React.ReactNode }) =>
        React.createElement('Text', props, props.children),
}));

function flattenStyle(style: unknown): Record<string, unknown> {
    if (Array.isArray(style)) {
        return Object.assign({}, ...style.map((entry) => flattenStyle(entry)));
    }
    return typeof style === 'object' && style !== null ? style as Record<string, unknown> : {};
}

describe('WarningActionBanner', () => {
    beforeEach(() => {
        windowDimensionsState.width = 1200;
        windowDimensionsState.height = 800;
    });

    it('renders and invokes secondary actions from the shared warning surface', async () => {
        const onPrimary = vi.fn();
        const onSecondary = vi.fn();
        const { WarningActionBanner } = await import('./WarningActionBanner');

        const screen = await renderScreen(
            <WarningActionBanner
                testID="warning"
                actionTestID="warning-primary"
                title="Limit reached"
                body="Try again later."
                actionLabel="Continue later"
                actionAccessibilityLabel="Continue later"
                onActionPress={onPrimary}
                secondaryActions={[{
                    key: 'check',
                    testID: 'warning-check',
                    label: 'Check now',
                    accessibilityLabel: 'Check now',
                    onPress: onSecondary,
                }]}
            />,
        );

        await pressTestInstanceAsync(screen.findByTestId('warning-check'));

        expect(onPrimary).not.toHaveBeenCalled();
        expect(onSecondary).toHaveBeenCalledTimes(1);
    });

    it('uses the semantic warning surface in both themes without replacing normal copy tokens', async () => {
        const { WarningActionBanner, resolveWarningActionBannerToneTokens } = await import('./WarningActionBanner');

        expect(resolveWarningActionBannerToneTokens(lightTheme, 'warning')).toEqual({
            background: lightTheme.colors.state.warning.background,
            border: lightTheme.colors.state.warning.border,
            icon: lightTheme.colors.state.warning.foreground,
        });
        expect(resolveWarningActionBannerToneTokens(darkTheme, 'warning')).toEqual({
            background: darkTheme.colors.state.warning.background,
            border: darkTheme.colors.state.warning.border,
            icon: darkTheme.colors.state.warning.foreground,
        });

        const screen = await renderScreen(
            <WarningActionBanner
                testID="warning"
                title="Draft conflict"
                body="Choose which version to keep."
            />,
        );
        expect(flattenStyle(screen.findByTestId('warning')?.props.style)).toMatchObject({
            backgroundColor: lightTheme.colors.state.warning.background,
        });
        const textNodes = screen.root.findAllByType('Text' as React.ElementType);
        expect(flattenStyle(textNodes.find((node) => node.props.children === 'Draft conflict')?.props.style)).toMatchObject({
            color: lightTheme.colors.text.primary,
        });
        expect(flattenStyle(textNodes.find((node) => node.props.children === 'Choose which version to keep.')?.props.style)).toMatchObject({
            color: lightTheme.colors.text.secondary,
        });
    });

    it('floats over content on an opaque paper base with the floating rim, and in-flow banners stay flat', async () => {
        const { WarningActionBanner } = await import('./WarningActionBanner');

        const inFlow = await renderScreen(<WarningActionBanner testID="warning" title="Draft conflict" />);
        expect(inFlow.findByTestId('warning-floating')).toBeNull();
        const litByRim = (screen: typeof inFlow) => screen.findAll((node) => String(node.type) === 'View'
            && flattenStyle(node.props.style).boxShadow === lightTheme.colors.edge.floatingRim);
        expect(litByRim(inFlow)).toHaveLength(0);

        const floating = await renderScreen(<WarningActionBanner testID="warning" title="Couldn't load" floating />);
        const frame = floating.findByTestId('warning-floating');
        // The amber tint stays translucent on the banner; the paper under it is opaque and its own owner's.
        expect(flattenStyle(frame?.props.style)).toMatchObject({ backgroundColor: lightTheme.colors.edge.floatingFill });
        expect(flattenStyle(floating.findByTestId('warning')?.props.style)).toMatchObject({
            backgroundColor: lightTheme.colors.state.warning.background,
        });
        expect(litByRim(floating)).toHaveLength(1);
    });

    it('gives every banner action the shared interaction owner: keyboard focus ring and busy state', async () => {
        const { WarningActionBanner } = await import('./WarningActionBanner');
        const screen = await renderScreen(
            <WarningActionBanner
                testID="warning"
                title="This folder is missing"
                actionTestID="warning-primary"
                actionLabel="Continue"
                onActionPress={vi.fn()}
                actionBusy
                disabled
                secondaryActions={[{
                    key: 'not-now',
                    testID: 'warning-not-now',
                    label: 'Not now',
                    accessibilityLabel: 'Not now',
                    variant: 'quiet',
                    onPress: vi.fn(),
                }]}
            />,
        );

        const secondary = screen.findByTestId('warning-not-now')!;
        expect(flattenStyle(secondary.props.style({ pressed: false })).outlineStyle).not.toBe('solid');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        await act(async () => { secondary.props.onFocus({ target: { matches: (selector: string) => selector === ':focus-visible' } }); });
        expect(flattenStyle(screen.findByTestId('warning-not-now')!.props.style({ pressed: false })))
            .toMatchObject({ outlineStyle: 'solid', outlineWidth: 2 });

        expect(screen.findByTestId('warning-primary')?.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    });

    it('renders semantic details and keeps quiet actions visually tertiary', async () => {
        const { WarningActionBanner } = await import('./WarningActionBanner');
        const screen = await renderScreen(
            <WarningActionBanner
                testID="warning"
                title="Draft conflict"
                content={React.createElement('View', { testID: 'warning-details' })}
                secondaryActions={[{
                    key: 'copy',
                    testID: 'warning-copy',
                    label: 'Copy mine',
                    accessibilityLabel: 'Copy mine',
                    variant: 'quiet',
                    onPress: vi.fn(),
                }]}
            />,
        );

        expect(screen.findByTestId('warning-details')).toBeTruthy();
        expect(flattenStyle(screen.findByTestId('warning-copy')?.props.style({ pressed: false }))).toMatchObject({
            backgroundColor: lightTheme.colors.button.secondary.background,
        });
        const label = screen.findByTestId('warning-copy')?.findByType('Text' as React.ElementType);
        expect(flattenStyle(label?.props.style)).toMatchObject({ color: lightTheme.colors.text.secondary });
    });

    it('lets a large-text action grow instead of clipping it at the compact visual height', async () => {
        const { WarningActionBanner } = await import('./WarningActionBanner');

        const screen = await renderScreen(
            <WarningActionBanner
                testID="warning"
                actionTestID="warning-primary"
                title="Limit reached"
                actionLabel="Resume when the provider allows this session to continue"
                onActionPress={vi.fn()}
            />,
        );

        const actionStyle = flattenStyle(screen.findByTestId('warning-primary')?.props.style({ pressed: false }));
        expect(actionStyle.height).toBeUndefined();
        expect(actionStyle.minHeight).toBe(28);
        expect(actionStyle.paddingVertical).toBeGreaterThan(0);
    });

    it('keeps action buttons to the right of the warning copy on desktop', async () => {
        const { WarningActionBanner } = await import('./WarningActionBanner');

        const screen = await renderScreen(
            <WarningActionBanner
                testID="warning"
                actionTestID="warning-primary"
                title="Usage limit reached"
                body="This provider is asking the session to wait until 18.5.2026, 11:40:00 before continuing."
                actionLabel="Resume when limit resets"
                actionAccessibilityLabel="Resume when limit resets"
                onActionPress={vi.fn()}
                secondaryActions={[{
                    key: 'check',
                    testID: 'warning-check',
                    label: 'Check limit now',
                    accessibilityLabel: 'Check limit now',
                    onPress: vi.fn(),
                }]}
            />,
        );

        // The copy runs to two lines, so the glyph stands on the title's line (the actions stay centred beside it).
        expect(flattenStyle(screen.findByTestId('warning')?.props.style)).toMatchObject({
            flexDirection: 'row',
            alignItems: 'flex-start',
        });
        expect(screen.findByTestId('warning-title-row')?.findAllByProps({ testID: 'warning-primary' })).toHaveLength(0);
        expect(flattenStyle(screen.findByTestId('warning-actions-row')?.props.style)).toMatchObject({
            flexDirection: 'row',
            flexWrap: 'wrap',
            flexShrink: 1,
            justifyContent: 'flex-end',
        });
        expect(flattenStyle(screen.findByTestId('warning-primary')?.props.style({ pressed: false })).maxWidth).toBe('100%');
        expect(flattenStyle(screen.findByTestId('warning-check')?.props.style({ pressed: false })).maxWidth).toBe('100%');
    });

    it('can align composer-conflict actions with the title on desktop', async () => {
        const { WarningActionBanner } = await import('./WarningActionBanner');
        const screen = await renderScreen(
            <WarningActionBanner
                testID="warning"
                title="Draft conflict"
                body="This field changed on another device."
                actionsPlacement="title"
                actionTestID="warning-primary"
                actionLabel="Use synced"
                onActionPress={vi.fn()}
            />,
        );

        expect(screen.findByTestId('warning-title-row')?.findAll((node) => typeof node.type === 'string'
            && node.props.testID === 'warning-primary')).toHaveLength(1);
    });

    it('wraps a long action run into a right-aligned block beside the copy on desktop', async () => {
        const { WarningActionBanner } = await import('./WarningActionBanner');

        const screen = await renderScreen(
            <WarningActionBanner
                testID="warning"
                actionTestID="warning-primary"
                title="Usage limit reached"
                body="This provider is asking the session to wait until 18.5.2026, 11:40:00 before continuing."
                actionLabel="Stop waiting"
                actionAccessibilityLabel="Stop waiting"
                onActionPress={vi.fn()}
                secondaryActions={[{
                    key: 'apply',
                    testID: 'warning-apply',
                    label: 'Apply reset',
                    accessibilityLabel: 'Apply reset',
                    onPress: vi.fn(),
                }, {
                    key: 'check',
                    testID: 'warning-check',
                    label: 'Check limit now',
                    accessibilityLabel: 'Check limit now',
                    onPress: vi.fn(),
                }, {
                    key: 'remember',
                    testID: 'warning-remember',
                    label: 'Ask each time',
                    accessibilityLabel: 'Ask each time',
                    onPress: vi.fn(),
                }]}
            />,
        );

        // Four actions stay beside the copy on a wide banner, but the block is capped and
        // shrinkable so it wraps into a right-aligned grid instead of starving the message or
        // dropping below it and leaving the row half empty.
        // The copy runs to two lines, so the glyph stands on the title's line (the actions stay centred beside it).
        expect(flattenStyle(screen.findByTestId('warning')?.props.style)).toMatchObject({
            flexDirection: 'row',
            alignItems: 'flex-start',
        });
        expect(flattenStyle(screen.findByTestId('warning-actions-row')?.props.style)).toMatchObject({
            flexDirection: 'row',
            flexWrap: 'wrap',
            flexShrink: 1,
            maxWidth: 600,
            justifyContent: 'flex-end',
        });
        expect(flattenStyle(screen.findByTestId('warning-actions-row')?.props.style).width).toBeUndefined();
    });

    it('stacks the action run below the copy at full width on narrow screens', async () => {
        windowDimensionsState.width = 390;
        const { WarningActionBanner } = await import('./WarningActionBanner');

        const screen = await renderScreen(
            <WarningActionBanner
                testID="warning"
                actionTestID="warning-primary"
                title="Usage limit reached"
                body="This provider is asking the session to wait before continuing."
                actionLabel="Stop waiting"
                actionAccessibilityLabel="Stop waiting"
                onActionPress={vi.fn()}
                secondaryActions={[{
                    key: 'check',
                    testID: 'warning-check',
                    label: 'Check limit now',
                    accessibilityLabel: 'Check limit now',
                    onPress: vi.fn(),
                }, {
                    key: 'remember',
                    testID: 'warning-remember',
                    label: 'Ask each time',
                    accessibilityLabel: 'Ask each time',
                    onPress: vi.fn(),
                }]}
            />,
        );

        expect(screen.findByTestId('warning-title-row')?.findAllByProps({ testID: 'warning-primary' })).toHaveLength(0);
        expect(flattenStyle(screen.findByTestId('warning-actions-row')?.props.style)).toMatchObject({
            width: '100%',
            maxWidth: '100%',
            justifyContent: 'flex-end',
        });
    });

    it('wraps action buttons to a separate row on mobile', async () => {
        windowDimensionsState.width = 390;
        const { WarningActionBanner } = await import('./WarningActionBanner');

        const screen = await renderScreen(
            <WarningActionBanner
                testID="warning"
                actionTestID="warning-primary"
                title="Usage limit reached"
                body="This provider is asking the session to wait until 18.5.2026, 11:40:00 before continuing."
                actionLabel="Resume when limit resets"
                actionAccessibilityLabel="Resume when limit resets"
                onActionPress={vi.fn()}
                secondaryActions={[{
                    key: 'check',
                    testID: 'warning-check',
                    label: 'Check limit now',
                    accessibilityLabel: 'Check limit now',
                    onPress: vi.fn(),
                }, {
                    key: 'remember',
                    testID: 'warning-remember',
                    label: 'Always wait and resume',
                    accessibilityLabel: 'Always wait and resume',
                    onPress: vi.fn(),
                }]}
            />,
        );

        expect(screen.findByTestId('warning-title-row')?.findAllByProps({ testID: 'warning-primary' })).toHaveLength(0);
        expect(flattenStyle(screen.findByTestId('warning-actions-row')?.props.style)).toMatchObject({
            flexDirection: 'row',
            flexWrap: 'wrap',
            width: '100%',
        });
        expect(flattenStyle(screen.findByTestId('warning-primary')?.props.style({ pressed: false })).maxWidth).toBe('100%');
        expect(flattenStyle(screen.findByTestId('warning-remember')?.props.style({ pressed: false })).maxWidth).toBe('100%');
    });

    it('keeps the transcript retry action mounted when its narrow header measures in a wide window', async () => {
        const { OlderLoadRetryOverlay } = await import('../../transcript/OlderLoadRetryOverlay');
        const screen = await renderScreen(<OlderLoadRetryOverlay onRetry={vi.fn()} />);
        const retry = screen.findByTestId('transcript.olderLoad.failed.retry');
        expect(retry).not.toBeNull();
        await act(async () => {
            screen.findByTestId('transcript.olderLoad.failed')!.props.onLayout?.({
                nativeEvent: { layout: { width: 560 } },
            });
        });
        expect(screen.findByTestId('transcript.olderLoad.failed.retry') === retry).toBe(true);
    });

    it('uses the measured banner width when a constrained pane is narrower than the window', async () => {
        windowDimensionsState.width = 1200;
        const { WarningActionBanner } = await import('./WarningActionBanner');

        const screen = await renderScreen(
            <WarningActionBanner
                testID="warning"
                actionTestID="warning-primary"
                title="Usage limit reached"
                body="This provider is asking the session to wait until 18.5.2026, 11:40:00 before continuing."
                actionLabel="Resume when limit resets"
                actionAccessibilityLabel="Resume when limit resets"
                onActionPress={vi.fn()}
                secondaryActions={[{
                    key: 'check',
                    testID: 'warning-check',
                    label: 'Check limit now',
                    accessibilityLabel: 'Check limit now',
                    onPress: vi.fn(),
                }]}
            />,
        );
        const warning = screen.findByTestId('warning')!;

        await act(async () => {
            warning.props.onLayout?.({
                nativeEvent: {
                    layout: {
                        width: 360,
                        height: 72,
                        x: 0,
                        y: 0,
                    },
                },
            });
        });

        expect(screen.findByTestId('warning-title-row')?.findAllByProps({ testID: 'warning-primary' })).toHaveLength(0);
        expect(flattenStyle(screen.findByTestId('warning-actions-row')?.props.style)).toMatchObject({
            width: '100%',
        });
    });
});
