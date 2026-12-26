import * as React from 'react';
import { themeSurfaceDataSet } from '@happier-dev/plugin-ui';
import { HAPPIER_COLLECTION_LIST_METRICS, useHappierThemeSurfaceOverridesEnabled } from '@happier-dev/plugin-ui/presentation';
import { useDestinationPathname } from '@/components/appShell/workspace/DestinationInstanceHost';
import { Platform, useWindowDimensions } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { Item } from '@/components/ui/lists/Item';
import { WorkspaceDestinationRow } from '@/components/appShell/workspace/WorkspaceDestinationRow';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { Icon, type IconName } from '@/components/ui/icons/Icon';
import {
    BROWSE_EXISTING_SESSIONS_DESTINATION_ID,
    SEARCH_DESTINATION_ID,
    isCompactAppDestinationVisible,
    resolveCurrentAppDestination,
    selectAppDestinationsInPlacement,
    useActivateAppDestination,
    useCompactAppDestinations,
    type ActivateAppDestination,
    type CompactAppDestination,
    type PlaceableAppShellColumnId,
} from '@/components/appShell/destinations/compactAppDestinationCatalog';
import { CompactAppDestinationBadge } from '@/components/appShell/destinations/CompactAppDestinationBadge';
import type { UniversalSearchScopeSeed } from '@/components/appShell/search/UniversalSearchRuntimeContext';
import { ITEM_GROUP_HEADER_NO_TITLE_PADDING_TOP_PX } from '@/components/ui/lists/itemGroupSpacing';
import { TAB_TYPES } from '@/components/ui/navigation/tabTypes';
import {
    resolveSessionListDensityViewState,
    SESSION_LIST_ROW_SELECTION_RADIUS,
} from '@/components/sessions/shell/resolveSessionListDensityViewState';
import { sessionListStyles } from '@/components/sessions/shell/sessionListStyles';
import { useCollectionRowSelectedOnPlaneFill } from '@/components/ui/lists/collection/CollectionList';
import { useLocalSetting } from '@/sync/domains/state/storage';
import { resolveReasonCopy } from '@/sync/domains/surfaces/copy';
import { themeSurfaceStyles } from '@/theme/css/themeSurfaceStyles';
import { useIsTablet } from '@/utils/platform/responsive';

const stylesheet = StyleSheet.create(() => ({
    // Every column row group keeps a small gap above its first row, on the same plane the column paints
    // (`appShellColumnSurface`), so the column reads as one surface: the untitled group's header spacer is
    // cancelled and the column's header gap stands in its place (r2 item 3; lab A-30, the first row 8 under the strip).
    group: {
        marginTop: -(Platform.select(ITEM_GROUP_HEADER_NO_TITLE_PADDING_TOP_PX) ?? 0) + HAPPIER_COLLECTION_LIST_METRICS.headerGap,
    },
    column: {
        // The column's own rows are a group: the list's first group label after them keeps its air under the
        // header and gains this, so it stands the same group pause below them as every other group (owner 11-11).
        marginBottom: HAPPIER_COLLECTION_LIST_METRICS.groupLabelPaddingTop - HAPPIER_COLLECTION_LIST_METRICS.groupLabelFirstPaddingTop,
    },
}));

const ROW_FILL_SHAPE_STYLE = { borderRadius: SESSION_LIST_ROW_SELECTION_RADIUS } as const;
/** The phone's tab bar reaches these destinations itself, so its shortcuts menu does not repeat them. */
const PHONE_TAB_BAR_DESTINATION_IDS: ReadonlySet<string> = new Set(TAB_TYPES);

/** A phone has no rail, so a destination the desktop rail draws as its own control (Machines) is an ordinary More row. */
function selectPhoneLauncherDestinations(catalog: readonly CompactAppDestination[]): readonly CompactAppDestination[] {
    return catalog.filter((destination) => isCompactAppDestinationVisible(destination)
        && !PHONE_TAB_BAR_DESTINATION_IDS.has(destination.id));
}

const NO_LEADING_ROWS: readonly ColumnLeadingRow[] = Object.freeze([]);

/**
 * The destinations listed in one column (or, without `column`, the phone's shortcuts menu), the one
 * that is open, and the one way to open them. Every column draws these rows from here; a column only
 * chooses its row anatomy.
 */

export function useColumnDestinations(column: PlaceableAppShellColumnId | undefined): Readonly<{
    destinations: readonly CompactAppDestination[];
    currentId: string | null;
    activate: ActivateAppDestination;
}> {
    const activate = useActivateAppDestination();
    return { ...useColumnDestinationEntries(column), activate };
}

/**
 * The column's placed destinations and which one is current, without the activation owner: a memoized column body
 * reads these and takes `activate` from its route-reading parent, so route publications do not redraw its rows.
 */
export function useColumnDestinationEntries(column: PlaceableAppShellColumnId | undefined): Readonly<{
    destinations: readonly CompactAppDestination[];
    currentId: string | null;
}> {
    const pathname = useDestinationPathname();
    const catalog = useCompactAppDestinations();
    const destinations = React.useMemo(
        () => (column === undefined
            ? selectPhoneLauncherDestinations(catalog)
            : selectAppDestinationsInPlacement(catalog, { kind: 'column', column })),
        [catalog, column],
    );
    const currentId = React.useMemo(
        () => resolveCurrentAppDestination(catalog, pathname)?.id ?? null,
        [catalog, pathname],
    );
    return { destinations, currentId };
}

export function destinationRowTestId(destination: CompactAppDestination): string {
    // Stable selectors the end-to-end suites already use for these two built-ins.
    if (destination.id === SEARCH_DESTINATION_ID) return 'sessions-search-all-button';
    if (destination.id === BROWSE_EXISTING_SESSIONS_DESTINATION_ID) return 'external-sessions-browse-button';
    return `compact-app-destination:${destination.id}`;
}

/**
 * A row the column shows before its destinations with the same anatomy (a board pinned in the
 * Sessions column, INT §5.1). The column's owner supplies it; selection and press stay with it.
 */
export type ColumnLeadingRow = Readonly<{
    id: string;
    href?: string;
    testID: string;
    title: string;
    icon: IconName;
    /** A quiet live value at the row's end (a pinned board's needs-you count). */
    rightElement?: React.ReactNode;
    selected: boolean;
    onPress: () => void;
}>;

/** The column rows' one height: the Sessions list's narrow row, at the person's text size. */
export function useColumnRowHeight(): number {
    const uiFontScale = useLocalSetting('uiFontScale');
    const isTablet = useIsTablet();
    const { width: windowWidth } = useWindowDimensions();
    return resolveSessionListDensityViewState('narrow', {
        isTablet,
        platform: Platform.OS,
        windowWidth,
        uiFontScale,
    }).rowHeight;
}

/**
 * One navigation row in a column: a destination, a leading row or the navigation's own rows (`AppSidebarNavigation`).
 * The column's row anatomy (quiet title, 14 px glyph, the sessions' selection shape) has this one owner.
 */
export const ColumnRow = React.memo(function ColumnRow(props: Readonly<{
    testID: string;
    /** The destination the row opens (modifier-click, middle click, context menu), or none. */
    href: string | null;
    title: string;
    icon: IconName;
    subtitle?: string;
    /** A passive badge or count. The row is the only control. */
    rightElement?: React.ReactNode;
    selected: boolean;
    disabled?: boolean;
    onPress?: () => void;
    onLongPress?: () => void;
    /** From `useColumnRowHeight`, read once by the rows' owner; measured here when omitted. */
    rowHeight?: number;
}>) {
    const { theme } = useUnistyles();
    const measuredRowHeight = useColumnRowHeight();
    const rowHeight = props.rowHeight ?? measuredRowHeight;
    // The open row stands on the column's plane in the plane's selected fill, as every column row does; a hovered row
    // never reads more chosen than the open one.
    const selectedFill = useCollectionRowSelectedOnPlaneFill();
    const surfaceOverridesEnabled = useHappierThemeSurfaceOverridesEnabled();
    // The carried card, Open in menu and composer chip name the row as it reads (a pinned board's own name).
    return <WorkspaceDestinationRow
        href={props.href}
        entityTitle={props.title || undefined}
        dataSet={themeSurfaceDataSet('sidebar', 'row', 'default')}
        style={themeSurfaceStyles.surface(surfaceOverridesEnabled ? { surface: 'sidebar', part: 'row' } : undefined)}
    ><Item
        testID={props.testID}
        title={props.title}
        titleLines={1}
        quietTitle
        subtitle={props.subtitle}
        subtitleLines={1}
        // `icon`, not `leftElement`: only `icon` is resized to the density's glyph scale.
        icon={<Icon name={props.icon} color={theme.colors.text.secondary} />}
        rightElement={props.rightElement}
        rightElementPassive
        density="compact"
        showChevron={false}
        showDivider={false}
        // `style` lands last on the row CONTAINER, so it beats the density minimum and
        // the Pressable hugs it exactly; `pressableStyle` would leave dead space.
        style={props.subtitle ? { minHeight: rowHeight } : { height: rowHeight, minHeight: rowHeight }}
        pressableStyle={props.selected ? [ROW_FILL_SHAPE_STYLE, selectedFill] : ROW_FILL_SHAPE_STYLE}
        disabled={props.disabled}
        selected={props.selected}
        onPress={props.onPress}
        onLongPress={props.onLongPress}
    /></WorkspaceDestinationRow>;
});

/**
 * The column rows' group: the column's own plane and its sheet edge, where the session sheets start, its first row
 * one header gap under whatever stands above it (the title strip for the navigation rows).
 */
export function ColumnRowGroup(props: Readonly<{ children: React.ReactNode; style?: React.ComponentProps<typeof ItemGroup>['style'] }>) {
    return (
        <ItemGroup
            style={[stylesheet.group, props.style]}
            // Columns keep their own plane.
            surface="none"
            constrainToContentWidth={false}
            // The column's sheet edge (the shared column frame), where the session sheets start.
            containerStyle={sessionListStyles.groupSheetInset}
        >
            {props.children}
        </ItemGroup>
    );
}

/**
 * The destinations a column lists under its header (user ruling U1: "Browse external sessions" in the
 * Sessions column, a plugin page placed in any column). Rows, selection and activation come from the one
 * catalog; the column decides only where they stand. The phone reaches the same catalog through its
 * shortcuts menu (`PhoneDestinationsMenu`).
 */
export const ColumnDestinationRows = React.memo(function ColumnDestinationRows(props: Readonly<{
    /** The column whose entries these are. */
    column: PlaceableAppShellColumnId;
    universalSearchScope?: UniversalSearchScopeSeed;
    leadingRows?: readonly ColumnLeadingRow[];
}>) {
    const styles = stylesheet;
    const rowHeight = useColumnRowHeight();
    const { destinations, currentId, activate } = useColumnDestinations(props.column);
    const leadingRows = props.leadingRows ?? NO_LEADING_ROWS;
    if (destinations.length === 0 && leadingRows.length === 0) return null;

    return (
        <ColumnRowGroup style={styles.column}>
            {leadingRows.map((row) => (
                <ColumnRow
                    key={row.id}
                    href={row.href ?? null}
                    testID={row.testID}
                    title={row.title}
                    icon={row.icon}
                    rightElement={row.rightElement}
                    rowHeight={rowHeight}
                    selected={row.selected}
                    onPress={row.onPress}
                />
            ))}
            {destinations.map((destination) => {
                const subtitle = destination.kind === 'plugin' && destination.availability === 'unavailable'
                    ? resolveReasonCopy({
                        reasonCode: destination.unavailableReason,
                        kind: 'pluginRuntime',
                    }).message
                    : undefined;
                return <ColumnRow
                    key={destination.id}
                    href={destination.activation === 'navigate' && destination.availability === 'available' ? destination.routePath : null}
                    testID={destinationRowTestId(destination)}
                    title={destination.title}
                    icon={destination.icon}
                    subtitle={subtitle}
                    rightElement={destination.kind === 'plugin' && destination.badge ? (
                        <CompactAppDestinationBadge destination={destination} />
                    ) : undefined}
                    rowHeight={rowHeight}
                    disabled={destination.availability !== 'available'}
                    selected={destination.id === currentId}
                    onPress={destination.availability === 'available'
                        ? () => activate(destination, { searchScope: props.universalSearchScope })
                        : undefined}
                />;
            })}
        </ColumnRowGroup>
    );
});
