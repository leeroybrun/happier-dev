import * as React from 'react';
import ReanimatedAnimated, {
    cancelAnimation,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
} from 'react-native-reanimated';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { SelectionListBackChip } from './SelectionListBackChip';
import { selectionListTestId } from './_shared';
import { Icon } from '@/components/ui/icons/Icon';

const SEARCH_ICON_SIZE = 16;
const LEADING_SWAP_DURATION_MS = 180;
const LEADING_WIDTH_SEARCH_PX = 24;
const LEADING_WIDTH_BACK_CHIP_PX = 96;
/** The chip without a parent name: its 14 px arrow between its 8 px sides. */
const LEADING_WIDTH_BACK_ARROW_PX = 30;

export const SELECTION_LIST_SEARCH_GLYPH_SLOT_INSET_PX = (LEADING_WIDTH_SEARCH_PX - SEARCH_ICON_SIZE) / 2;

const stylesheet = StyleSheet.create(() => ({
    leadingSlot: {
        marginRight: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    leadingSearchIcon: {
        width: SEARCH_ICON_SIZE,
        height: SEARCH_ICON_SIZE,
        alignItems: 'center',
        justifyContent: 'center',
    },
    leadingBackWrap: {
        flexShrink: 1,
    },
}));

export type SelectionListSearchHeaderLeadingSlotProps = Readonly<{
    canPop: boolean;
    backLabel?: string;
    onPopStep?: () => void;
    reducedMotion: boolean;
    rootTestID?: string;
}>;

export const SelectionListSearchHeaderLeadingSlot = React.memo(function SelectionListSearchHeaderLeadingSlot(
    props: SelectionListSearchHeaderLeadingSlotProps,
): React.ReactElement {
    const { theme } = useUnistyles();
    const styles = stylesheet;
    // Fades in whichever content the swap just mounted. Same driver as the width: a native
    // `Animated` opacity inside this resizing view stays stuck near its start on Android.
    const contentOpacity = useSharedValue(1);
    const lastCanPopRef = React.useRef<boolean>(props.canPop);
    const targetWidth = !props.canPop ? LEADING_WIDTH_SEARCH_PX
        : props.backLabel ? LEADING_WIDTH_BACK_CHIP_PX : LEADING_WIDTH_BACK_ARROW_PX;
    const leadingWidth = useSharedValue(targetWidth);

    React.useLayoutEffect(() => {
        if (leadingWidth.value === targetWidth) return;
        leadingWidth.value = props.reducedMotion ? targetWidth : withTiming(targetWidth, { duration: LEADING_SWAP_DURATION_MS });
    }, [props.reducedMotion, targetWidth, leadingWidth]);
    React.useEffect(() => () => cancelAnimation(leadingWidth), [leadingWidth]);

    React.useLayoutEffect(() => {
        if (lastCanPopRef.current === props.canPop) return;
        lastCanPopRef.current = props.canPop;
        if (props.reducedMotion) return;
        contentOpacity.value = 0;
        contentOpacity.value = withTiming(1, { duration: LEADING_SWAP_DURATION_MS });
    }, [props.canPop, props.reducedMotion, contentOpacity]);
    React.useEffect(() => () => cancelAnimation(contentOpacity), [contentOpacity]);

    const leadingAnimatedStyle = useAnimatedStyle(() => ({
        width: props.reducedMotion ? targetWidth : leadingWidth.value,
    }), [leadingWidth, props.reducedMotion, targetWidth]);

    const contentAnimatedStyle = useAnimatedStyle(() => ({
        opacity: props.reducedMotion ? 1 : contentOpacity.value,
    }), [contentOpacity, props.reducedMotion]);

    const handlePopStep = React.useCallback(() => {
        props.onPopStep?.();
    }, [props.onPopStep]);

    return (
        <ReanimatedAnimated.View
            testID={selectionListTestId(props.rootTestID, 'leading', 'animator')}
            style={[styles.leadingSlot, leadingAnimatedStyle]}
        >
            {!props.canPop ? (
                <ReanimatedAnimated.View
                    testID={selectionListTestId(props.rootTestID, 'leading', 'search-icon')}
                    style={[styles.leadingSearchIcon, contentAnimatedStyle]}
                >
                    <Icon name="magnifying-glass" size={SEARCH_ICON_SIZE} color={theme.colors.text.secondary} />
                </ReanimatedAnimated.View>
            ) : (
                <ReanimatedAnimated.View style={[styles.leadingBackWrap, contentAnimatedStyle]}>
                    <SelectionListBackChip
                        label={props.backLabel ?? ''}
                        onPress={handlePopStep}
                        testID={selectionListTestId(props.rootTestID, 'leading', 'back-chip')}
                    />
                </ReanimatedAnimated.View>
            )}
        </ReanimatedAnimated.View>
    );
});
