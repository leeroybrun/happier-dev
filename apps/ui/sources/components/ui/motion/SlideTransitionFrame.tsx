/**
 * Low-level multi-layer renderer for the unified slide transition primitives.
 *
 * Stateless. Caller drives `progress: SharedValue<number>` in -1..1; adapters
 * (`SlideTransitionSwitch`, `StoryDeckSlideTransition`) own that signal and pass it
 * down. Renders up to three layers:
 *   - `current` (always)
 *   - `previous?` (when supplied)
 *   - `next?` (when supplied)
 *
 * Each layer is wrapped in an `Animated.View` whose style is computed via
 * `useAnimatedStyle` calling the worklet-safe `resolveSlideLayerStyle`. Optionally
 * overlaid with a per-layer `SlideTransitionBlurLayer` (web → CSS filter; native →
 * BlurView via animated intensity) when `blur === true`.
 *
 * Reduced motion: translation distance is zero and blur layers are not mounted,
 * so adapters produce a pure crossfade.
 */

import * as React from 'react';
import { StyleSheet, type StyleProp, type ViewStyle, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { resolveSlideLayerStyle, type SlideLayerRole } from './resolveSlideLayerStyle';
import { SlideTransitionBlurLayer } from './SlideTransitionBlurLayer';
import { slideTransitionTokens } from './slideTransitionTokens';
import type { SlideTransitionFrameProps } from './_types';

const stylesheet = StyleSheet.create({
    container: {
        minHeight: 0,
        position: 'relative',
        overflow: 'hidden',
    },
    layer: {
        minHeight: 0,
    },
    fill: {
        flex: 1,
    },
    contentSized: {
        flexBasis: 'auto',
        flexGrow: 1,
        flexShrink: 1,
    },
    overlayLayer: {
        ...StyleSheet.absoluteFill,
    },
});

export function SlideTransitionFrame(props: SlideTransitionFrameProps): React.ReactElement {
    const preset = props.preset ?? 'signature';
    const presetTokens = slideTransitionTokens[preset].spring;
    const distance = props.reducedMotion ? 0 : presetTokens.translatePx;
    const blurEnabled = props.blur !== false && !props.reducedMotion;
    const maxBlur = blurEnabled ? presetTokens.maxBlurPx : 0;

    const sizing = props.contentSized ? stylesheet.contentSized : stylesheet.fill;

    return (
        <View style={[stylesheet.container, sizing, props.style]} testID={props.testID}>
            {props.previous != null ? (
                <SlideTransitionLayer
                    key={props.previousKey ?? 'previous'}
                    role="previous"
                    progress={props.progress}
                    distance={distance}
                    maxBlurPx={maxBlur}
                    nativeBlurIntensityScale={presetTokens.nativeBlurIntensityScale}
                    overlay
                    testID={props.testID ? `${props.testID}-previous-layer` : undefined}
                    blurTestID={props.testID ? `${props.testID}-previous-blur` : undefined}
                    blurEnabled={blurEnabled}
                >
                    {props.previous}
                </SlideTransitionLayer>
            ) : null}
            <SlideTransitionLayer
                key={props.currentKey ?? 'current'}
                role="current"
                progress={props.progress}
                distance={distance}
                maxBlurPx={maxBlur}
                nativeBlurIntensityScale={presetTokens.nativeBlurIntensityScale}
                overlay={false}
                sizing={sizing}
                testID={props.testID ? `${props.testID}-current-layer` : undefined}
                blurTestID={props.testID ? `${props.testID}-current-blur` : undefined}
                blurEnabled={blurEnabled}
            >
                {props.current}
            </SlideTransitionLayer>
            {props.next != null ? (
                <SlideTransitionLayer
                    key={props.nextKey ?? 'next'}
                    role="next"
                    progress={props.progress}
                    distance={distance}
                    maxBlurPx={maxBlur}
                    nativeBlurIntensityScale={presetTokens.nativeBlurIntensityScale}
                    overlay
                    testID={props.testID ? `${props.testID}-next-layer` : undefined}
                    blurTestID={props.testID ? `${props.testID}-next-blur` : undefined}
                    blurEnabled={blurEnabled}
                >
                    {props.next}
                </SlideTransitionLayer>
            ) : null}
        </View>
    );
}

type SlideTransitionLayerProps = Readonly<{
    role: SlideLayerRole;
    progress: SharedValue<number>;
    distance: number;
    maxBlurPx: number;
    nativeBlurIntensityScale: number;
    children: React.ReactNode;
    overlay: boolean;
    sizing?: ViewStyle;
    blurEnabled: boolean;
    testID?: string;
    blurTestID?: string;
}>;

const SlideTransitionLayer = React.memo(function SlideTransitionLayer(props: SlideTransitionLayerProps): React.ReactElement {
    // React children may contain cyclic Context objects. Only motion inputs belong in the worklet.
    const { role, progress, distance, maxBlurPx } = props;
    const layerStyle = useAnimatedStyle(() => {
        const style = resolveSlideLayerStyle({
            role,
            progress: progress.value,
            distance,
            maxBlur: maxBlurPx,
        });
        return {
            transform: [{ translateX: style.translateX }],
            opacity: style.opacity,
        };
    }, [distance, maxBlurPx, progress, role]);

    const containerStyle: StyleProp<ViewStyle> = props.overlay
        ? stylesheet.overlayLayer
        : stylesheet.layer;
    const animatedViewStyle = React.useMemo(
        () => [containerStyle, props.sizing, layerStyle],
        [containerStyle, props.sizing, layerStyle],
    );

    return (
        <Animated.View
            pointerEvents={props.overlay ? 'none' : 'auto'}
            style={animatedViewStyle}
            testID={props.testID}
        >
            {props.children}
            {props.blurEnabled ? (
                <SlideTransitionBlurLayer
                    role={props.role}
                    progress={props.progress}
                    distance={props.distance}
                    maxBlurPx={props.maxBlurPx}
                    nativeBlurIntensityScale={props.nativeBlurIntensityScale}
                    testID={props.blurTestID}
                />
            ) : null}
        </Animated.View>
    );
});
