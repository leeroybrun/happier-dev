import { createContext, Fragment, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType, type ReactElement, type ReactNode, type RefObject } from 'react';
import { CollectionFoldedSearchContext, useHappierSearchDisclosure, type HappierSearchDisclosure, type HappierSearchDisclosureToggle } from './searchDisclosure.js';
import {
  HappierColumnLeadContext,
  HappierColumnScrollHeadContext,
  useClaimHappierColumnOffer,
  useHappierColumnHeadOffer,
  type HappierColumnOffer,
  type HappierColumnScrollHeadParts,
} from './columnScrollHead.js';
import { useHappierColumnSearchFieldFocus, useHappierColumnSearchFocus, type HappierColumnSearchFocus } from './columnSearchFocus.js';
import { Platform, View, type ViewStyle } from 'react-native';

import { happierPageRowDividerWidth, useHappierPageSection } from '../layout/PageSection.js';
import { HAPPIER_PAGE_METRICS } from '../layout/pageMetrics.js';
import { HAPPIER_SHELL_RAIL_STEP_PX, HAPPIER_SHELL_TITLE_ROW_CONTROL_PX, HAPPIER_SHELL_TITLE_ROW_GLYPH_PX, resolveHappierTitleRowInsetPx } from '../layout/shellTitleRow.js';
import { HAPPIER_MENU_ROW_METRICS } from '../interaction/Menu.js';
import { HappierPressable } from '../interaction/Pressable.js';
import { useHappierPrecisePointer } from '../interaction/precisePointer.js';
import { HappierDisclosureChevron } from './DisclosureChevron.js';
import { CollectionTitleNaturalWidthContext, resolveHappierCollectionTitleAccessoryFits } from './collectionTitleRoom.js';
import { HAPPIER_POINTER_MINIMUM_INTERACTIVE_TARGET_SIZE } from '../../environment/interactiveTarget.js';
import { HAPPIER_RADIUS_V1 } from '../../environment/radius.js';
import type { HappierPageTextStep } from '../layout/pageText.js';
import { resolveHappierTypeScale, type HappierTypeEmphasis, type HappierTypeRole } from '../text/typeScale.js';
import type { HappierPortableStyle, HappierStyleProp } from '../portableTypes.js';
import type { HappierRovingCollectionItem } from './semantics.js';
import {
  resolveHappierCollectionDraftTitle,
  type HappierCollectionDraftTitleStore,
} from './collectionModel.js';

/**
 * The Collection's `list` presentation (COLLECTION.md §3): the rail of a list + detail Collection
 * (Agents, Providers, Machines, …) and, later, PRs & Issues in split and on phones.
 *
 * It owns the anatomy — the header slot (title with a quiet count, the add control, search once the
 * list needs it, filters only while they have something to filter), the draft row first, labelled
 * groups, one quiet empty line and the end spacing — and its geometry. The host supplies its own
 * text, scroller, search field and theme-bound styles through {@link HappierCollectionListHost}, the
 * way core rows keep their Unistyles entries; nothing here reads a theme.
 */
export type HappierCollectionListTextRole = 'title' | 'count' | 'subtitle' | 'groupTitle' | 'subgroupTitle' | 'groupHeading' | 'groupCount';

export type HappierCollectionRowRole = 'catalogRow' | 'item' | 'menu';

/** Collection bindings decide once from their declared content; preferences keep Item's default. */
export function resolveHappierCollectionRowRole(input: Readonly<{
  rowRole?: HappierCollectionRowRole;
  hasDescription: boolean;
}>): HappierCollectionRowRole {
  return input.rowRole ?? (input.hasDescription ? 'catalogRow' : 'item');
}

export type HappierCollectionListHost = Readonly<{
  /** One line of text in an anatomy role. */
  Text: ComponentType<Readonly<{
    role: HappierCollectionListTextRole;
    numberOfLines?: number;
    accessibilityRole?: 'header';
    testID?: string;
    children: ReactNode;
  }>>;
  /** Scrolls the rows (the host's grouped list surface). */
  Scroller: ComponentType<Readonly<{ style: HappierStyleProp; children: ReactNode }>>;
  /**
   * Set for a navigation column (the app shell's): on the web its head scrolls with its rows in the one scroller, the
   * title row sticking at the top, with a rule under it only once rows pass beneath (owner, 2026-12-10). `surface` is
   * the ground that covers those rows: it arrives with the rule, so at rest the head paints nothing over the column's
   * plane, whatever material the plane is. Lists whose rows own their scrolling (`scrollContent`) keep the head above them.
   */
  scrollHead?: Readonly<{ useStyle: () => Readonly<{ surface: HappierStyleProp; ruleColor: string }> }>;
  /** The host's search field. */
  SearchField: ComponentType<Readonly<{
    value: string;
    onChangeText: (text: string) => void;
    placeholder: string;
    testID?: string;
    /** A control inside the field's well, after the input (the list's filter button). */
    trailing?: ReactNode;
    /** Resolves to the field's drawn frame, the anchor of what opens under it (the filter editor). */
    anchorRef?: RefObject<unknown>;
    /** Focus on mount: only a field the person just opened from its magnifier. */
    autoFocus?: boolean;
    /** Resolves to the input itself: a column moves focus to the field that takes the place of a focused one (web). */
    inputRef?: RefObject<unknown>;
    /** A field standing in the title row (opened from its magnifier): Escape folds it away. */
    onKeyPress?: (event: Readonly<{ nativeEvent?: Readonly<{ key?: string }> }>) => void;
    onBlur?: (event: unknown) => void;
    /** A field standing in the title row draws its close inside the well, after `trailing`. */
    onClose?: () => void;
    style: HappierStyleProp;
  }>>;
  /**
   * The host's magnifier for a collapsible search (the Sessions header's Search icon). A host without
   * one always shows the field.
   */
  SearchToggle?: ComponentType<Readonly<{
    open: boolean;
    onPress: () => void;
    accessibilityLabel: string;
    testID?: string;
    /** Receives the magnifier, so closing the field hands focus back to it. */
    controlRef?: (instance: HappierSearchDisclosureToggle | null) => void;
  }>>;
  /** The list's own ground (theme-bound). */
  surfaceStyle: HappierStyleProp;
  /**
   * The list's ground read while rendering, for a host whose theme can change under a mounted list (a runtime
   * light/dark switch): a style resolved once at module scope keeps the theme it was first read under on native.
   * A host that provides it provides it on every variant it may switch between, so the hook order holds.
   */
  useSurfaceStyle?: () => HappierStyleProp;
  /**
   * The quiet ink of a group label's own glyphs (its disclosure chevron), read while rendering so it
   * follows the host's theme. A host without one draws no chevron and keeps the label's press.
   */
  useGroupGlyphColor?: () => string;
  /**
   * The line the host's `Text` draws the `groupTitle` role on, when it draws that role in another step than the
   * column's (a phone's section labels: `HAPPIER_COLLECTION_LIST_TEXT.groupTitleTouch`). The label keeps its one
   * height (`groupLabelHeight`) with its line on the block's floor, whatever that line's height.
   */
  groupTitleLineHeight?: number;
}>;

export type HappierCollectionListSearch = Readonly<{
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  testID?: string;
  /** The list's filter button, inside the field's well where the list has a search field (lab `sfcols:mcpFilter`). */
  trailing?: ReactNode;
  /** The field's frame, for the filter editor to open under the field's left edge. */
  anchorRef?: RefObject<unknown>;
  /**
   * A titled column keeps its field behind a magnifier in the title row until it is opened (the Sessions
   * header), so the header is one row. A query keeps it open; closing it clears the query.
   */
  collapsible?: boolean;
  /** Reuse the controller of the toolbar that can also open or close this field. */
  disclosure?: HappierSearchDisclosure;
  /**
   * A collapsible field stays open while what it carries is in use: its funnel's menu, opened from elsewhere (View
   * options' Filter…), stands on the field it ends.
   */
  held?: boolean;
}>;

export type HappierCollectionListFilters = Readonly<{
  /** How many items the filters act on. Filters with nothing to act on are not shown. */
  targetCount: number;
  content: ReactNode;
}>;

export type HappierCollectionListProps = Readonly<{
  host: HappierCollectionListHost;
  testID?: string;
  /**
   * The list's heading. A list that is the body of a titled surface (a dialog's chooser pane) omits
   * it: the surface already names it, and its search starts at the header's place.
   */
  title?: string;
  /**
   * The title as a control (a saved-space list's "My work ⌄", which opens its spaces and filter). It takes
   * the title's place on the same row and edge; `title` then only names the list for assistive tech.
   */
  titleControl?: ReactNode;
  /** Quiet, tabular count beside the title; omitted while unknown. */
  count?: number | null;
  /**
   * A compact control in the title row, before the header action (a view switch: Definitions | Runs).
   * The title keeps its floor ({@link HAPPIER_COLLECTION_LIST_METRICS.titleFloor}): where the row is
   * too narrow for both, the control yields to the band under the title.
   */
  titleAccessory?: ReactNode;
  /**
   * The title row's other controls (the one view-options popover): they give the row to an open search, which
   * fills it up to the New control.
   */
  headerAction?: ReactNode;
  /**
   * The column's New (owner 2026-12-10): the last control of the title row, kept beside an open search field.
   * Omitted when the list has nothing to create.
   */
  createAction?: ReactNode;
  /**
   * One quiet line under the title saying whose list this is and who sees it (a Home's Discussions:
   * "Acme · Only people you invite"), led by an optional 14px glyph.
   */
  subtitle?: Readonly<{ text: string; leading?: ReactNode; testID?: string }> | null;
  /**
   * The band under the header: a saved-space list's spaces strip, a view switch. Every list that has spaces puts them
   * here, between the title and search. Never the filter tokens: they are {@link conditions}.
   */
  strip?: ReactNode;
  /**
   * Further lines of the band, under the strip's slot and still above the search (a second row of spaces under a view
   * switch, a live listening line), so the strip stands in the same place whatever a view carries.
   */
  stripLines?: ReactNode;
  /**
   * The list's filter tokens (DESIGN.md "One filter pattern"), only while something is on: one quiet line of their
   * own directly under the search field, or where the band would stand when the list shows no field.
   */
  conditions?: ReactNode;
  /** Present only when the list is long enough to need it. */
  search?: HappierCollectionListSearch | null;
  filters?: HappierCollectionListFilters | null;
  /**
   * Where the search field and the filters start, from the list's edge. A column keeps its tools' edge
   * ({@link HAPPIER_COLLECTION_LIST_METRICS.toolsInset}); a page that lists under its own title sets the page's
   * gutter, so its tools stand on the same edge as the cards above them (lab `sf-ph390 .top`).
   */
  toolsInsetPx?: number;
  children?: ReactNode;
  /**
   * Rows that own their scrolling (a virtualized list, the host's virtualizer adapter). Replaces the
   * host scroller and `children`, so the list pane has exactly one scroll container.
   */
  scrollContent?: ReactNode;
  /**
   * A row pinned under the scrolling rows (a column's way out to the settings of what it lists). It
   * stays put while the rows scroll, above a hairline.
   */
  footer?: ReactNode;
}>;

/**
 * The phone's list column geometry: the platform that reads the iOS column of `HAPPIER_TYPE_SCALE` (an iPhone
 * or iPad app; a browser on a phone keeps the web column, as the type scale does). Static, because every
 * column style reads it at module scope.
 */
const PHONE_COLUMN = Platform.OS === 'ios';

/**
 * A column header's title row (title, count, the header's title-row controls): it centres the controls on the line the
 * rail's first icon and the page title share (owner 2026-11-16, r2 item 2).
 */
const COLUMN_TITLE_ROW_HEIGHT_PX = 36;
/** A navigation row's floor and a group label's row (see `rowMinHeight`, `groupLabelHeight`). */
// The sidebar's one row pitch: 30, the row and its gaps together (owner, 2026-12-10: 32 read loose).
const COLUMN_ROW_MIN_HEIGHT_PX = 30;
const COLUMN_GROUP_LABEL_HEIGHT_PX = 28;
/** A column row's fill gutter (see `rowInset`). */
const COLUMN_ROW_INSET_PX = 8;
/**
 * The column's header rhythm: the rail's step, centre to centre (owner 2026-11-16, r2 item 3). The title row to the
 * first row and the title row to a group label directly under it are each one step. A row to the next section's label
 * is the section pause instead (`groupLabelPaddingTop`, owner 2026-12-10): half a row, 12, then half a label.
 */
const COLUMN_HEADER_GAP_PX = HAPPIER_SHELL_RAIL_STEP_PX - COLUMN_TITLE_ROW_HEIGHT_PX / 2 - COLUMN_ROW_MIN_HEIGHT_PX / 2;

/**
 * Where a band under a column's title row stands (a spaces strip, a view or grouping switch): one more rail step, centre
 * to centre, like a row (SHELL-ACCEPT-1116). Its centre stands one step under the title row's and the first row's one
 * step under its own, whatever the band's height: the slot runs from the title row's foot to the first row's top, less
 * the gap the content after it keeps itself (`followingGapPx`), and centres the band one step down. A band taller than
 * the slot grows it.
 */
export function resolveHappierColumnBandSlotStyle(followingGapPx = 0): Readonly<{
  minHeight: number;
  justifyContent: 'center';
  paddingTop: number;
  paddingBottom: number;
}> {
  const slotPx = 2 * HAPPIER_SHELL_RAIL_STEP_PX - COLUMN_TITLE_ROW_HEIGHT_PX / 2 - COLUMN_ROW_MIN_HEIGHT_PX / 2 - followingGapPx;
  const centreFromTopPx = HAPPIER_SHELL_RAIL_STEP_PX - COLUMN_TITLE_ROW_HEIGHT_PX / 2;
  const offsetPx = 2 * centreFromTopPx - slotPx;
  return { minHeight: slotPx, justifyContent: 'center', paddingTop: Math.max(0, offsetPx), paddingBottom: Math.max(0, -offsetPx) };
}

/**
 * Geometry of the list anatomy, at normal text scale: the one rhythm owner for every navigation
 * column (the Sessions, Plugins and Settings columns, a list + detail rail, a plugin's
 * `NavigationList`). A column reads its header, group labels and row insets from here, so switching
 * destinations never moves the title, a label or a row's glyph.
 */
export const HAPPIER_COLLECTION_LIST_METRICS = Object.freeze({
  /**
   * The gutter: a row's sheet or pressable (its hover fill and selected chip) sits this far in from the list's
   * edges, with the row's own padding (12, lab `.z-S1`) between it and `contentInset`: fill 8, text 20 on every
   * platform (owner, 2026-12-01: one text edge).
   */
  rowInset: COLUMN_ROW_INSET_PX,
  /**
   * The list's tools (its search field and filters), from its outer edge. In a column they keep the rows' gutter;
   * on the phone a field is a box and stands on the page's box edge, with every sheet and card (phone-system lab:
   * boxes 16, text 20), not on the rows' hover gutter.
   */
  toolsInset: PHONE_COLUMN ? HAPPIER_PAGE_METRICS.sheetInsetPx : COLUMN_ROW_INSET_PX,
  /**
   * The list's text edge, from its outer edge: the title, every group label and each row's leading
   * glyph start here, so a row's own horizontal padding is `contentInset - rowInset`. It is the page's
   * `pageTextInsetPx` on every platform, so a column, its banners and the page beside it start their text the
   * same distance from their edges (owner, 2026-12-01: one text edge).
   */
  contentInset: HAPPIER_PAGE_METRICS.pageTextInsetPx,
  /** A row: the `md` step of the one radius base. */
  rowRadius: HAPPIER_RADIUS_V1.md,
  /**
   * A navigation row: one line on the compact list step, its glyph in a fixed leading column so
   * titles align whatever the glyph's shape. These are core's compact `Item` values (32 tall on pointer
   * platforms, the lab's dense pointer row (`clflat`, P4 §4.5); glyph box 20 on the web, 18 on iOS; 10 to
   * the title), which core navigation rows draw with. Touch platforms keep their own floor.
   */
  rowMinHeight: COLUMN_ROW_MIN_HEIGHT_PX,
  /**
   * A described row in a column (a Settings rail, a phone's collection page): the navigation row with its
   * description under the title, on the same glyph column, so every row of the column shares one icon axis
   * and one title edge. Its height (title 18 + description 16, 7 above and below, on the 4 px grid; lab `sfcols:*`
   * drew 46) is also the floor of a title-only peer, so a described column keeps one row pitch (owner, 2026-10-30).
   */
  describedRowMinHeight: 48,
  /**
   * Described catalog records on a page (Store, Add, Installed, a page directory). In a column the same
   * row keeps its content (mark, name, one description line) on the column's geometry instead
   * ({@link describedRowMinHeight}); see {@link useHappierCollectionListRow}.
   */
  catalogRow: Object.freeze({
    minHeight: 60,
    /**
     * The mark's column. On the phone it is the page row's (22 + 14), so a catalog record's title starts on
     * the same edge as every other row of a sheet (68) instead of 76–80 (PHONE-GEOMETRY-1110).
     */
    markBox: PHONE_COLUMN ? HAPPIER_PAGE_METRICS.rowLeadingColumnPx : 32,
    markGap: PHONE_COLUMN ? HAPPIER_PAGE_METRICS.rowLeadingGapPx : 12,
    /**
     * An identity mark drawn in that column (a Team's logo, a person's avatar, a Store item): inside the box
     * on a pointer platform, and overhanging the phone's 22 column evenly, on the glyph axis.
     */
    identityMarkPx: PHONE_COLUMN ? HAPPIER_PAGE_METRICS.rowIdentityMarkPx : 28,
    rowGap: 2,
    /** Air above and below the text block: a two-line row (title 20 + 2 + description 18) lands on the floor. */
    paddingVertical: 10,
    /** The row's hover/selected fill. */
    radius: HAPPIER_RADIUS_V1.md,
    /** A page directory's column: narrower than this, the directory returns to one column. */
    directoryColumnMinWidth: 320,
    /** Air between a page directory's two columns. */
    directoryColumnGap: 40,
  }),
  /**
   * A column row's glyph: one 14 px glyph beside the 13 px row text (owner, 2026-12-10), the same
   * size for every row's mark. The phone keeps its page row's mark.
   */
  rowGlyph: PHONE_COLUMN ? 16 : 14,
  /**
   * The glyph column. On a pointer platform it is the glyph itself, so a row's glyph ink starts on the text edge where
   * the title and every group label start: one icon column and one text edge (owner, 2026-12-10). On the phone it is
   * the page row's (22 + 14), so a list glyph and a sheet glyph match.
   */
  rowGlyphBox: PHONE_COLUMN ? HAPPIER_PAGE_METRICS.rowLeadingColumnPx : 14,
  /**
   * Glyph box → title: the glyph stands 8 px from its label (owner, 2026-12-01: the 13 px icon→label gap read loose),
   * for rows, group labels and folder headers alike.
   */
  rowGlyphGap: PHONE_COLUMN ? HAPPIER_PAGE_METRICS.rowLeadingGapPx : 8,
  /**
   * One tree level's indent in a column (a folder's rows, a Settings child page, a report under its lead): a short step
   * that only signals the level, well short of the parent's label, to save the column's width (owner, 2026-12-01, as
   * Linear indents and a little less).
   */
  treeChildIndent: 12,
  /** The header's title row (title, count, the header action's 30px icon buttons). */
  titleRowHeight: COLUMN_TITLE_ROW_HEIGHT_PX,
  /** Between the title row's trailing icon buttons (Search, then "+" or "⋯"): one cluster at the row's end. */
  headerActionGap: 2,
  /** The narrowest a column's title gets before a control beside it yields: "My work" and its chevron. */
  titleFloor: 88,
  /**
   * From the column's top edge to the title row: it centres the row on the shell's one title row, level with
   * the rail's first icon and the page title, so the title's top margin matches its left one (`contentInset`).
   */
  headerPaddingTop: resolveHappierTitleRowInsetPx(COLUMN_TITLE_ROW_HEIGHT_PX),
  /**
   * Header → search field, and the field → the first row: the first row then centres one rail step under the title
   * row, on the rail's second icon.
   */
  headerGap: COLUMN_HEADER_GAP_PX,
  /**
   * Groups part by space alone (lab `clspace`, s24): each group reads as one paragraph, its label tight to
   * its first row. The label's own row is the space it needs above its rows.
   */
  groupGap: 24,
  /** A group label's row: its glyph, title, count, disclosure and hover actions on one line (lab `.ls-h`). */
  groupLabelHeight: COLUMN_GROUP_LABEL_HEIGHT_PX,
  /** The space between controls in a group label's trailing action slot. */
  groupLabelActionGap: 2,
  /**
   * A section label (Needs you, Sessions, a named section) stands this far below the row before it and this far above
   * its own first row, so a section reads as one block by proximity (owner, 2026-12-01; no rules between rows). The
   * pause above is the group edge's 12, not a heading's 16 (owner, 2026-12-10: a following section sat ~1.4 rows away).
   */
  groupLabelPaddingTop: HAPPIER_PAGE_METRICS.groupSeparatorGapPx,
  /** The label's text sits on its block's floor, this close above its first row (owner, 2026-12-10: 2–4 px). */
  groupLabelPaddingBottom: 3,
  /**
   * A folder's label (`level: 'subgroup'`: a Project group, a subfolder) is one block with its rows: nothing between
   * it and its first row, and this much before it when it follows another folder's rows. Directly under its section's
   * label (`first`) it adds nothing (owner, 2026-12-01). The pause is a group edge's (owner, 2026-12-02: 8 → 12 with
   * the 32 sidebar row).
   */
  subgroupLabelPaddingTop: HAPPIER_PAGE_METRICS.groupSeparatorGapPx,
  /** Air after the last row, in both static and virtualized navigation columns. */
  endSpacing: 16,
  /** A label directly under the header (after its `headerGap`): one rail step under the title row's centre. */
  groupLabelFirstPaddingTop: HAPPIER_SHELL_RAIL_STEP_PX - COLUMN_TITLE_ROW_HEIGHT_PX / 2 - COLUMN_GROUP_LABEL_HEIGHT_PX / 2
    - COLUMN_HEADER_GAP_PX,
  /**
   * A group label's mark glyph: the rows' own mark size (a column row's glyph; a phone's touch row mark,
   * `HAPPIER_COLLECTION_ROW_METRICS.identity.touchCompact.markSize`), so the mark reads as big as theirs on their icon
   * column (owner, 2026-11-11: My work's Needs you, desktop and phone).
   */
  groupLabelMarkGlyph: PHONE_COLUMN ? 16 : 14,
  /** The box an identity mark sits in, so names align whatever the mark's shape. */
  markSize: 28,
  troubleDotSize: 6,
  dimmedOpacity: 0.55,
});

/** A list text step from the type scale: the role's metrics on this platform, at its emphasis. */
function collectionTextStep(role: HappierTypeRole, emphasis?: HappierTypeEmphasis): HappierPageTextStep {
  const step = resolveHappierTypeScale(role, Platform.OS, emphasis);
  return {
    weight: step.weight,
    fontSize: step.fontSize,
    lineHeight: step.lineHeight,
    ...(step.letterSpacing === 0 ? {} : { letterSpacing: step.letterSpacing }),
  };
}

/**
 * The list anatomy's type steps (sizes, line heights, weights). Core binds them to its own families
 * and plugin columns take the host's faces for the same weights, so the two draw one type rhythm.
 */
export const HAPPIER_COLLECTION_LIST_TEXT: Readonly<Record<HappierCollectionListTextRole | 'groupTitleTouch' | 'subgroupTitleTouch' | 'rowTitle' | 'rowTitleSelected' | 'listRowTitle', HappierPageTextStep>> = Object.freeze({
  title: collectionTextStep('heading'),
  count: collectionTextStep('body'),
  // The line under the title (whose list, who sees it): the quiet body step.
  subtitle: collectionTextStep('body'),
  // A navigation column's group label is a quiet title on the meta step in a muted ink (owner, 2026-12-10),
  // a step under its 13 px rows, so the rows lead and the labels part them.
  groupTitle: collectionTextStep('meta', 'medium'),
  // On a phone a list is the whole screen, so its group labels are section labels (phone-system lab D4): the
  // heading role, as a Settings section title. Hosts select it with the touch-compact row decision.
  groupTitleTouch: collectionTextStep('heading'),
  // A group inside a group (a Project under "Sessions"): a column draws it as its groups; on a phone it is the
  // label role at regular weight, a step under its section label (phone-system lab D2).
  subgroupTitle: collectionTextStep('meta', 'medium'),
  subgroupTitleTouch: collectionTextStep('label', 'regular'),
  // A group label inside a page section's sheet is a sub-heading between the section title and its
  // rows (the event a set of triggers answers): a step above the rows' description, in the text tone,
  // so it reads as a heading rather than a quiet column label.
  groupHeading: collectionTextStep('body', 'semiBold'),
  groupCount: collectionTextStep('meta'),
  // A navigation row's title: the compact list step, heavier while it is the open row.
  rowTitle: collectionTextStep('body'),
  rowTitleSelected: collectionTextStep('body', 'semiBold'),
  // A Collection's two-line list row title: the row label, a weight up, because it is the row's one anchor over
  // its quiet facts line (lab `.br .x`). The table's single-line title keeps the plain label among its columns.
  listRowTitle: collectionTextStep('label', 'semiBold'),
});

/** Readable rail floor: both insets, an identity mark, a sixteen-character title and a trailing glyph. */
export const COLLECTION_RAIL_MIN_WIDTH_PX = Math.ceil(
  2 * HAPPIER_COLLECTION_LIST_METRICS.contentInset + Math.max(
    HAPPIER_COLLECTION_LIST_METRICS.titleRowHeight + HAPPIER_COLLECTION_LIST_METRICS.headerGap
      + 16 * HAPPIER_COLLECTION_LIST_TEXT.title.fontSize * 0.5,
    Math.max(HAPPIER_COLLECTION_LIST_METRICS.markSize, HAPPIER_COLLECTION_LIST_METRICS.rowGlyphBox)
      + HAPPIER_COLLECTION_LIST_METRICS.rowGlyphGap
      + 16 * HAPPIER_COLLECTION_LIST_TEXT.rowTitle.fontSize * 0.5
      + HAPPIER_COLLECTION_LIST_METRICS.rowGlyphBox,
  ),
);

/**
 * How far a disclosed child row is indented per level: the column's one tree step (`treeChildIndent`). The parent
 * shows its disclosure in place of its mark on hover or focus, so no caret column is reserved (owner 10-31).
 */
export function resolveHappierCollectionTreeChildIndentPx(): number {
  return HAPPIER_COLLECTION_LIST_METRICS.treeChildIndent;
}

/**
 * A catalog row standing on a page section without a sheet (a page directory: Store Discover, kind pages, Installed) stands
 * on its section's edges (owner A9): its mark starts on the section title's edge and its trailing end on the section
 * action's ("All ›") edge. Its fill keeps the page row's inset around that content, so the fill reaches past those text
 * edges (`fillInsetPx` from the rows' box edge, negative) rather than pinching the content inward. `sectionTextInsetPx`
 * is where the section title stands from that same box edge. Every such row, Collection or core `Item`, takes this one rule.
 */
export function resolveHappierCatalogDirectoryRowEdges(sectionTextInsetPx: number): Readonly<{ fillInsetPx: number; contentInsetPx: number }> {
  const contentInsetPx = HAPPIER_PAGE_METRICS.rowPaddingHorizontalPx;
  return { fillInsetPx: sectionTextInsetPx - contentInsetPx, contentInsetPx };
}

/** A row's content inset (its own horizontal padding inside the gutter), plus a disclosure indent. */
export function resolveHappierCollectionListRowPadding(indentPx = 0): Readonly<{ paddingLeft: number; paddingRight: number }> {
  const inset = HAPPIER_COLLECTION_LIST_METRICS.contentInset - HAPPIER_COLLECTION_LIST_METRICS.rowInset;
  return { paddingLeft: inset + indentPx, paddingRight: inset };
}

/**
 * Present inside a {@link HappierCollectionList}: rows drawn by the shared row owner
 * (`HappierListItem`) take the navigation row anatomy — flat on the gutter, the content inset, the
 * plane's selected chip — instead of a sheet row's.
 */
const HappierCollectionListRowContext = createContext(false);

export function useHappierCollectionListRow(): boolean {
  return useContext(HappierCollectionListRowContext);
}

/**
 * A navigation column whose list is not a {@link HappierCollectionList} (the app shell's Sessions column): what stands
 * in it takes the same column anatomy, so a state line starts on the column rows' edge rather than a loose page's.
 */
export function HappierCollectionListRowScope(props: Readonly<{ children: ReactNode }>): ReactElement {
  return <HappierCollectionListRowContext.Provider value>{props.children}</HappierCollectionListRowContext.Provider>;
}

/**
 * Present around a Collection's table or list row: the row draws the dense collection anatomy — full
 * bleed with a hairline under it, the pointer's hover fill and the open row's fill with its leading
 * edge across the whole row (accessory included), so selection never reads as a floating chip and
 * stays distinct from the keyboard focus ring. None of it takes layout: the row keeps the exact
 * height the Collection planned. A resting list (a phone, a narrow page) separates its rows by air instead
 * (`hairline: false`); the fills and edge stay.
 */
export type HappierCollectionTableRowFacts = Readonly<{
  /** The row's trailing value and overflow share this edge. */
  trailingInsetPx?: number;
  ruleStartPx?: number;
  /** Where the row's hairline ends, from the row's end edge (0 when omitted). */
  ruleEndPx?: number;
  hairline: boolean;
  /**
   * A catalog row in the list beside a detail (lab m:mcp): no hairline; its hover and selection fill sits
   * rowInset in from the list's edges with the catalog row radius, so rows part by air.
   */
  insetFill?: boolean;
  /**
   * That fill's distance from the list's edges when it is not `rowInset`: a page directory's fill reaches past its
   * section's text edges (negative) so the row's content can stand on them.
   */
  fillInsetPx?: number;
  /** The row ends its group and the next group's band follows: the band parts them, so the row draws no hairline. */
  beforeBand?: boolean;
  /**
   * A list row: never a full-bleed line. The row's frame draws the one list-row rule between these edges (measured from
   * the row's own, so it runs on under a `⋯` cell), or none (`null`) when space alone parts it from the next row.
   */
  listRule?: Readonly<{ startPx: number; endPx: number }> | null;
  /**
   * A table row uses the table's focus and accessory geometry.
   */
  table?: boolean;
  /**
   * A table row that holds its `⋯` at rest (`CollectionProps.rowActionsAtRest`): the row reports its end cell's laid-out
   * width and holds the table's widest one, so the header keeps that slot and every title stays over its figures. A page list
   * with columns gives it too while its `⋯` stands in the row (always under a finger).
   */
  restingEndCell?: Readonly<{ slotPx: number; report: (width: number) => void }>;
}>;
export const HappierCollectionTableRowContext = createContext<HappierCollectionTableRowFacts | null>(null);

/**
 * How a Collection's resting list (no detail beside it) parts its rows. `air` (default): the page's own edges,
 * rows apart by space, for a phone or a page. `ruled`: the table's own insets and the row hairline, as the list
 * beside an open detail, for a host whose list fills a dialog and keeps one rhythm at rest and beside the detail.
 * `air-page`: rows apart by space with their ends on the page gutter, for that dialog as a phone's full-screen
 * page whose list fills it edge to edge (lab `mp:mcpList`). Host-provided; an author's Collection takes whatever
 * its host presents.
 */
export type HappierCollectionRestingRows = 'air' | 'air-page' | 'ruled';
export const HappierCollectionRestingRowsContext = createContext<HappierCollectionRestingRows>('air');

/**
 * Set by a Collection whose rows show their `⋯` at rest (`CollectionProps.rowActionsAtRest`): each row's actions stand in
 * the row's own trailing cell on every pointer, drawn without hover and never overlaying the row's end.
 */
export const HappierCollectionRowActionsAtRestContext = createContext(false);

export function useHappierCollectionTableRow(): HappierCollectionTableRowFacts | null {
  return useContext(HappierCollectionTableRowContext);
}

/** A nested Collection table row's treegrid facts (`aria-level`, its open state, its place among siblings). */
export type HappierCollectionTreeRowFacts = Readonly<{
  level: number;
  /** Omitted for a row without children. */
  expanded?: boolean;
  posInSet: number;
  setSize: number;
}>;

export const HappierCollectionTreeRowContext = createContext<HappierCollectionTreeRowFacts | null>(null);

/**
 * Whether this List row is the one whose detail is open, provided by the List row owner. With a
 * multi-selection store mounted a row's `selected` means "in the bulk set", so the open row needs its own
 * fact to keep its mark (`HappierCollectionTableRowContext`'s edge).
 */
export const HappierListRowOpenContext = createContext(false);

/**
 * The List row right after this one is selected or open, provided by the List row owner (it knows the order and
 * the selection). A selected row's fill parts it from its neighbours, so the hairline between them is not drawn.
 */
export const HappierListRowPrecedesSelectedContext = createContext(false);

/**
 * Whether another row of the same section follows this one, provided by the owner that knows the order (the public
 * List, a column's rows, the Sessions list). `null`: no owner says, so the row draws no rule.
 */
export const HappierListRowFollowedContext = createContext<boolean | null>(null);

/**
 * The one rule between list and column rows, at every width (owner 2026-11-15): an inset hairline under a row of two or
 * more lines that another row of its section follows, so none sits above a section title or after a section's last
 * row. One-line rows part by spacing alone: a line under each one only adds weight (owner ~20:40Z). A selected row's fill
 * parts it from its neighbours, so neither the line under it nor the one above it is drawn, and a hovered row hides its own.
 */

export function resolveHappierListRowRuleShown(input: Readonly<{
  followed: boolean | null;
  /** The row's anatomy draws a second line under its title (a description, facts, a preview). */
  multiline: boolean;
  selected: boolean;
  precedesSelected: boolean;
  hovered?: boolean;
}>): boolean {
  return input.followed === true && input.multiline && !input.selected && !input.precedesSelected && input.hovered !== true;
}

/** Where a column row's text starts from the row's leading edge: the content inset, a tree indent, the glyph column. */
export function resolveHappierCollectionRowTextStartPx(input: Readonly<{ indentPx?: number; glyph: boolean }>): number {
  return HAPPIER_COLLECTION_LIST_METRICS.contentInset + (input.indentPx ?? 0)
    + (input.glyph ? HAPPIER_COLLECTION_LIST_METRICS.rowGlyphBox + HAPPIER_COLLECTION_LIST_METRICS.rowGlyphGap : 0);
}

/**
 * The rule itself: an overlay at the row's foot from its text column to its trailing edge, in the row divider ink.
 * It takes no layout, so a row keeps the height its list plans with.
 */
export function HappierListRowRule(props: Readonly<{ startPx: number; color: string; endPx?: number }>): ReactElement {
  return (
    <View
      pointerEvents="none"
      testID="happier-list-row-rule"
      style={{ position: 'absolute', start: props.startPx, end: props.endPx ?? 0, bottom: 0, height: happierPageRowDividerWidth(), backgroundColor: props.color }}
    />
  );
}

/**
 * Set by a card that draws its own selection ring around the row (a Collection grid card). The row then
 * keeps its selection semantics but paints no inset fill: the same fact drawn twice reads as a box in a box.
 */
export const HappierCardSelectionRingContext = createContext(false);

/**
 * Set by a grid card (CollectionCards): the row fills its grid cell. On the web each wrapped grid line stretches
 * its cards to the tallest one, so the row's layers take the cell's height; native cards stay content-sized
 * (Yoga's wrapped-row erratum), so the row reads this only on the web.
 */
export const HappierCardFillsCellContext = createContext(false);

/**
 * Where a Collection grid card's row actions sit: the end of its title line (`top` from the card's edge,
 * `end` from its trailing edge, `height` the size of the square to keep clear of the title). Without it the actions take a cell beside the
 * card's body and centre on it, which puts them between the body's lines. Under a precise pointer the
 * actions show while the card is hovered, focused or its menu is open; on touch they always show.
 */
export const HappierCardActionsCornerContext = createContext<Readonly<{ top: number; end: number; height: number }> | null>(null);

const railStyle: ViewStyle = { flex: 1, minHeight: 0 };
const M = HAPPIER_COLLECTION_LIST_METRICS;
const headerStyle: ViewStyle = {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
  minHeight: M.titleRowHeight,
  marginTop: M.headerPaddingTop,
  paddingLeft: M.contentInset,
  // The last header control's glyph ends on the rows' trailing text edge, as the first title-strip control's glyph
  // starts on the leading one: ink on the text lines, boxes (a search field, a segmented band) on the gutter
  // (owner, 2026-12-01: one set of sidebar lines). Header controls are the title row's controls.
  paddingRight: M.contentInset - (HAPPIER_SHELL_TITLE_ROW_CONTROL_PX - HAPPIER_SHELL_TITLE_ROW_GLYPH_PX) / 2,
  marginBottom: M.headerGap,
};
// Several actions (a filter and a "+") sit together at the row's end; the header's space-between would spread them.
const headerActionStyle: ViewStyle = { flexDirection: 'row', alignItems: 'center' };
// The search toggle and the header action are one trailing cluster, so the magnifier never floats mid-row.
const headerTrailingStyle: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: M.headerActionGap, flexShrink: 0 };
// The open search in the title row: it takes the title's place and the row's free width, up to New.
const titleRowSearchSlotStyle: ViewStyle = { flexGrow: 1, flexBasis: 0, minWidth: 0 };
const titleRowSearchBeforeNewStyle: ViewStyle = { marginRight: 8 };
// A field is a box: it stands on the gutter, as the field under a title does, while the title's text stood on the text edge.
const titleRowSearchStyle: HappierPortableStyle = { flexGrow: 1, marginLeft: -(M.contentInset - M.rowInset) };
const HEADING_GAP = 8;
const headingStyle: ViewStyle = { flexDirection: 'row', alignItems: 'baseline', gap: HEADING_GAP, flexShrink: 1 };
// With a control beside it the heading takes the row's free width, so its measured width is the title's room.
const headingWithAccessoryStyle: ViewStyle = { flexGrow: 1, flexBasis: 0, minWidth: 0 };
const titleAccessoryStyle: ViewStyle = { marginLeft: 8 };
const TITLE_ACCESSORY_GAP = 8;
// The subtitle shares the title's text edge and closes the header's own gap, so search and the first group
// keep their distance from the header block, not from the title row.
const headerWithSubtitleStyle: ViewStyle = { marginBottom: 0 };
// A band directly under the title row takes its own slot on the rail grid, from the title row's foot.
const headerWithBandStyle: ViewStyle = { marginBottom: 0 };
const subtitleStyle: ViewStyle = {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 6,
  paddingLeft: M.contentInset,
  paddingRight: M.rowInset,
  marginBottom: M.headerGap,
};
const searchStyle: HappierPortableStyle = { marginHorizontal: M.toolsInset, marginBottom: M.headerGap };
const untitledSearchStyle: HappierPortableStyle = { ...searchStyle, marginTop: M.headerPaddingTop };
const filtersStyle: ViewStyle = { marginHorizontal: M.toolsInset, marginBottom: M.headerGap };
// Leading an untitled list (a page under its own header), the view switch keeps the search field's air above it
// rather than touching the header (D12).
const untitledFiltersStyle: ViewStyle = { ...filtersStyle, marginTop: M.headerPaddingTop };
/** The tools' margins: the column's shared constants, or a page's own gutter (stable while it holds). */
function useToolsStyles(insetPx: number | undefined) {
  return useMemo(() => insetPx === undefined
    ? { search: searchStyle, untitledSearch: untitledSearchStyle, filters: filtersStyle, untitledFilters: untitledFiltersStyle }
    : {
      search: { ...searchStyle, marginHorizontal: insetPx },
      untitledSearch: { ...untitledSearchStyle, marginHorizontal: insetPx },
      filters: { ...filtersStyle, marginHorizontal: insetPx },
      untitledFilters: { ...untitledFiltersStyle, marginHorizontal: insetPx },
    }, [insetPx]);
}
// Outside the title grid, the band keeps its existing content edge.
const stripStyle: ViewStyle = { paddingLeft: M.contentInset, paddingRight: M.rowInset, marginBottom: M.headerGap };
// Directly under the title row the band (its strip row and the conditions line under it) is one slot on the rail grid.
const bandSlotStyle: ViewStyle = { paddingLeft: M.contentInset, paddingRight: M.rowInset, ...resolveHappierColumnBandSlotStyle() };
// A titled strip supplies its own tab inset; accessory-only bands keep the grid's content edge.
const titledStripBandSlotStyle: ViewStyle = { ...bandSlotStyle, paddingLeft: M.rowInset };
const bandLinesStyle: ViewStyle = { paddingLeft: M.contentInset, paddingRight: M.rowInset };
const stripWithAccessoryStyle: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: TITLE_ACCESSORY_GAP };
// A yielded control follows the strip, never pushed to the far edge.
const stripLeadStyle: ViewStyle = { flexShrink: 1, minWidth: 0 };
const scrollerStyle: HappierPortableStyle = { paddingTop: 0 };
const footerStyle: ViewStyle = { height: HAPPIER_COLLECTION_LIST_METRICS.endSpacing };
const groupLabelRowStyle: ViewStyle = {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
};
const GROUP_LABEL_LINE_PX = HAPPIER_COLLECTION_LIST_TEXT.groupTitle.lineHeight;
/** The air above a group label's title line of this height, so the label stays one height with its line on the floor. */
const groupLabelPaddingTopPx = (linePx: number) => Math.max(0, M.groupLabelHeight - linePx - M.groupLabelPaddingBottom);
const groupLabelStyle: ViewStyle = {
  ...groupLabelRowStyle,
  // One block of the label's height, its line on the block's floor so the label sits close over its first row.
  minHeight: M.groupLabelHeight,
  marginTop: M.groupLabelPaddingTop,
  paddingLeft: M.contentInset,
  // Hover actions end on the gutter, so their glyphs sit on the rows' trailing text edge.
  paddingRight: M.rowInset,
  paddingTop: groupLabelPaddingTopPx(GROUP_LABEL_LINE_PX),
  paddingBottom: M.groupLabelPaddingBottom,
};
const groupLabelFirstStyle: ViewStyle = { marginTop: M.groupLabelFirstPaddingTop };
const subgroupLabelStyle: ViewStyle = { marginTop: M.subgroupLabelPaddingTop, paddingTop: 0, paddingBottom: 0, minHeight: M.groupLabelHeight };
const subgroupLabelFirstStyle: ViewStyle = { marginTop: 0, paddingTop: 0, paddingBottom: 0, minHeight: M.groupLabelHeight };
const groupLabelMenuStyle: ViewStyle = {
  ...groupLabelRowStyle,
  paddingHorizontal: HAPPIER_MENU_ROW_METRICS.paddingHorizontalPx,
  paddingTop: HAPPIER_MENU_ROW_METRICS.paddingVerticalPx + HAPPIER_MENU_ROW_METRICS.sectionPaddingVerticalPx,
  paddingBottom: HAPPIER_MENU_ROW_METRICS.sectionPaddingVerticalPx,
};
const groupLabelLeadStyle: HappierPortableStyle = { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 };
/**
 * A group label's mark (a project's folder) and its gap to the label's text: the rows' glyph column on every
 * platform, so the label's text starts on the rows' title edge (PHONE-GEOMETRY-1110 on the phone; owner, 2026-12-01
 * on the desktop). The lead's own `gap` is the first part of that gap; the mark's margin takes the rest (negative
 * when the rows' gap is the smaller).
 */
const GROUP_LABEL_MARK_PX = M.rowGlyphBox;
const GROUP_LABEL_MARK_GAP_PX = M.rowGlyphGap;
const groupLabelMarkStyle: ViewStyle = {
  // Minimums: a mark that grows with a larger title widens its box instead of reaching into the title.
  minWidth: GROUP_LABEL_MARK_PX,
  minHeight: 16,
  marginRight: GROUP_LABEL_MARK_GAP_PX - 8,
  alignItems: 'center',
  justifyContent: 'center',
};
// The disclosure's lead: glyph, title, count and chevron are one press target that hugs its content.
const groupLabelDisclosureStyle: HappierPortableStyle = { ...groupLabelLeadStyle, gap: 4, alignSelf: 'stretch' };
// The detail gives up its whole width before the title loses any: shrink is shared by weight × width, and an
// ellipsis appears on any sub-pixel overflow, so a weight of 100 still cut "Chats" to "Ch…" beside a host name.
const groupLabelDetailStyle: ViewStyle = { flexShrink: 100000, minWidth: 0 };
const groupLabelDetailEndStyle: ViewStyle = { flexShrink: 0 };
const groupLabelDisclosureMarkStyle: ViewStyle = { ...groupLabelMarkStyle, marginRight: GROUP_LABEL_MARK_GAP_PX - 4 };
// The free space after the fold control: what its hit area may take on that side.
const GROUP_LABEL_SPACER_MIN_PX = 8;
const groupLabelSpacerStyle: ViewStyle = { flex: 1, minWidth: GROUP_LABEL_SPACER_MIN_PX };
const groupLabelEndCountStyle: ViewStyle = { marginRight: M.contentInset - M.rowInset };
// The hover actions keep the label's line: taller action targets overhang it rather than grow the block.
const groupLabelActionsStyle: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: M.groupLabelActionGap, height: GROUP_LABEL_LINE_PX };
const groupLabelActionsHiddenStyle: ViewStyle = { opacity: 0 };
// A count or chevron waiting for the label's hover or focus keeps its place, so revealing it moves nothing.
const groupLabelRevealHiddenStyle: ViewStyle = { opacity: 0 };
const groupLabelChevronStyle: HappierPortableStyle = { width: 16, height: 16, alignItems: 'center', justifyContent: 'center' };
const markStyle: ViewStyle = {
  width: HAPPIER_COLLECTION_LIST_METRICS.markSize,
  height: HAPPIER_COLLECTION_LIST_METRICS.markSize,
  alignItems: 'center',
  justifyContent: 'center',
};
// In a column a mark takes its own size on the column's glyph box: a glyph drawn at the box lands on the
// column's one axis, and an identity mark larger than it (an avatar) widens its row's leading column from the
// text edge instead of overhanging it.
const columnMarkStyle: ViewStyle = {
  minWidth: HAPPIER_COLLECTION_LIST_METRICS.rowGlyphBox,
  minHeight: HAPPIER_COLLECTION_LIST_METRICS.rowGlyphBox,
  alignItems: 'center',
  justifyContent: 'center',
};
const dimmedStyle: ViewStyle = { opacity: HAPPIER_COLLECTION_LIST_METRICS.dimmedOpacity };

/** A row pressable's gutter and soft rounded selection, for the host row's `pressableStyle`. */
export const HAPPIER_COLLECTION_LIST_ROW_STYLE: HappierPortableStyle = Object.freeze({
  marginHorizontal: HAPPIER_COLLECTION_LIST_METRICS.rowInset,
  borderRadius: HAPPIER_COLLECTION_LIST_METRICS.rowRadius,
});

function HappierCollectionListImpl(props: HappierCollectionListProps): ReactElement {
  const { host } = props;
  const { Text, Scroller, SearchField } = host;
  // Web only: a native column keeps its head above its rows (no sticky positioning there).
  const scrollHeadHost = Platform.OS === 'web' ? host.scrollHead ?? null : null;
  const offersHead = scrollHeadHost !== null && props.scrollContent !== undefined;
  const showFilters = props.filters != null && props.filters.targetCount > 0;
  const tools = useToolsStyles(props.toolsInsetPx);
  const showHeader = props.title !== undefined || props.titleControl != null || props.count != null || props.headerAction != null
    || props.createAction != null;
  const hasAccessory = props.titleAccessory != null;
  // The title keeps its floor; the control beside it yields to the band below when the row cannot hold both.
  const [accessoryFits, setAccessoryFits] = useState(true);
  const accessoryWidthRef = useRef<number | null>(null);
  // A title control (a Space name) reports its one-line width, and the count beside it adds its own: below that the
  // name would wrap, and a word wider than its room breaks inside itself, so the control yields first.
  const headingWidthRef = useRef<number | null>(null);
  const titleNaturalWidthRef = useRef(0);
  const countWidthRef = useRef(0);
  const decideAccessory = useCallback(() => {
    const countNeeds = countWidthRef.current > 0 ? countWidthRef.current + HEADING_GAP : 0;
    setAccessoryFits((shown) => resolveHappierCollectionTitleAccessoryFits({
      shown, titleWidth: headingWidthRef.current, accessoryWidth: accessoryWidthRef.current, titleFloor: M.titleFloor,
      ...(titleNaturalWidthRef.current > 0 ? { titleNaturalWidth: titleNaturalWidthRef.current + countNeeds } : {}),
      gap: TITLE_ACCESSORY_GAP,
    }));
  }, []);
  const onHeadingLayout = useCallback((event: Readonly<{ nativeEvent: Readonly<{ layout: Readonly<{ width: number }> }> }>) => {
    headingWidthRef.current = event.nativeEvent.layout.width;
    decideAccessory();
  }, [decideAccessory]);
  const onTitleNaturalWidth = useCallback((widthPx: number) => {
    titleNaturalWidthRef.current = widthPx;
    decideAccessory();
  }, [decideAccessory]);
  const onCountLayout = useCallback((event: Readonly<{ nativeEvent: Readonly<{ layout: Readonly<{ width: number }> }> }>) => {
    countWidthRef.current = event.nativeEvent.layout.width;
    decideAccessory();
  }, [decideAccessory]);
  const onAccessoryLayout = useCallback((event: Readonly<{ nativeEvent: Readonly<{ layout: Readonly<{ width: number }> }> }>) => {
    accessoryWidthRef.current = event.nativeEvent.layout.width;
  }, []);
  const accessoryInRow = hasAccessory && showHeader && accessoryFits;
  const accessoryYielded = hasAccessory && !accessoryInRow;
  const band = props.strip != null || accessoryYielded || props.stripLines != null;
  // The band stands on the rail grid when it follows the title row directly; under a subtitle it keeps the header gap.
  const bandOnGrid = band && showHeader && !props.subtitle;
  const search = props.search ?? null;
  const searchCollapses = search !== null && search.collapsible === true && showHeader && host.SearchToggle !== undefined;
  const onSearchChange = search?.onChangeText;
  const clearSearch = useCallback(() => onSearchChange?.(''), [onSearchChange]);
  // The one search-behind-a-magnifier rule, shared with every main screen's head.
  const searchHeld = search?.held === true;
  const ownsSearchDisclosure = search?.disclosure === undefined;
  const localSearchDisclosure = useHappierSearchDisclosure(
    ownsSearchDisclosure ? search?.value ?? '' : '',
    ownsSearchDisclosure && searchCollapses ? clearSearch : undefined,
    ownsSearchDisclosure && searchHeld,
  );
  const searchDisclosure = search?.disclosure ?? localSearchDisclosure;
  const searchOpen = !searchCollapses || searchDisclosure.open || searchHeld;
  const listRef = useRef<View>(null);
  const revealSearch = searchDisclosure.reveal;
  // An owner that holds the field open with its menu needs no reveal: F opens the menu, and closing it folds the field.
  const holdsSearch = search?.held !== undefined;
  const foldedSearch = useMemo(() => (holdsSearch ? { listRef } : { listRef, reveal: revealSearch }), [holdsSearch, revealSearch]);
  // Keep the search action registered while the web search is folded, so F opens it from there.
  const retainSearchAction = Platform.OS === 'web' && searchCollapses && search?.trailing != null;
  // Something stands above the tools (a header, the open field, a band), so they keep its gap rather than leading.
  const toolsLed = showHeader || (search !== null && searchOpen) || props.strip != null || props.stripLines != null;
  const SearchToggle = host.SearchToggle;
  const surfaceStyle = host.useSurfaceStyle ? host.useSurfaceStyle() : host.surfaceStyle;
  // A collapsible search opens in the title row in place of the title (owner 2026-12-10): the field
  // fills the row up to New, with its close in the well; Escape, the close, or leaving it empty gives the title back.
  // The row keeps its height, so nothing under it moves.
  const searchInTitleRow = searchCollapses && searchOpen;
  const headerRef = useRef<View>(null);
  const searchDisclosureBlur = searchDisclosure.onBlur;
  const onSearchBlur = useCallback((event: unknown) => searchDisclosureBlur(event, headerRef.current), [searchDisclosureBlur]);
  const searchFocus = useHappierColumnSearchFocus(search !== null && searchOpen);
  const searchField = search === null || (!searchOpen && !retainSearchAction) ? null : (
    <HeadSearchField
      SearchField={SearchField}
      focus={searchFocus}
      keepsFocus={offersHead && searchOpen}
      value={search.value}
      onChangeText={search.onChangeText}
      placeholder={search.placeholder}
      style={searchInTitleRow ? titleRowSearchStyle : showHeader ? tools.search : tools.untitledSearch}
      {...(search.trailing == null ? {} : { trailing: search.trailing })}
      {...(search.anchorRef === undefined ? {} : { anchorRef: search.anchorRef })}
      {...(search.testID === undefined ? {} : { testID: search.testID })}
      {...(searchCollapses && searchDisclosure.focusOnOpen ? { autoFocus: true } : {})}
      {...(searchInTitleRow ? { onKeyPress: searchDisclosure.onKeyPress, onBlur: onSearchBlur, onClose: searchDisclosure.close } : {})}
    />
  );
  const titleRow = (<>
      {showHeader ? (
        <View ref={headerRef} style={props.subtitle ? [headerStyle, headerWithSubtitleStyle] : bandOnGrid ? [headerStyle, headerWithBandStyle] : headerStyle}>
          {/* Keep the funnel mounted in the same slot when F reveals the field and opens its menu. */}
          {searchInTitleRow || retainSearchAction ? (
            <CollectionFoldedSearchContext.Provider value={searchOpen ? null : foldedSearch}>
              <View style={!searchInTitleRow ? { display: 'none' } : props.createAction != null
                ? [titleRowSearchSlotStyle, titleRowSearchBeforeNewStyle] : titleRowSearchSlotStyle}>{searchField}</View>
            </CollectionFoldedSearchContext.Provider>
          ) : null}
          {searchInTitleRow ? (
            props.createAction != null ? <View style={headerTrailingStyle}>{props.createAction}</View> : null
          ) : (<>
          <View style={hasAccessory ? [headingStyle, headingWithAccessoryStyle] : headingStyle}
            {...(hasAccessory ? { onLayout: onHeadingLayout } : {})}>
            {props.titleControl != null ? (hasAccessory
              ? <CollectionTitleNaturalWidthContext.Provider value={onTitleNaturalWidth}>{props.titleControl}</CollectionTitleNaturalWidthContext.Provider>
              : props.titleControl)
              : props.title !== undefined ? <Text role="title" accessibilityRole="header">{props.title}</Text> : null}
            {props.count !== undefined && props.count !== null ? (hasAccessory
              ? <View onLayout={onCountLayout}><Text role="count">{props.count}</Text></View>
              : <Text role="count">{props.count}</Text>) : null}
          </View>
          {accessoryInRow ? <View style={titleAccessoryStyle} onLayout={onAccessoryLayout}>{props.titleAccessory}</View> : null}
          {(searchCollapses && SearchToggle && search) || props.headerAction != null || props.createAction != null ? (
            <View style={headerTrailingStyle}>
              {searchCollapses && SearchToggle && search ? (
                <SearchToggle open={searchOpen} onPress={searchDisclosure.toggle} accessibilityLabel={search.placeholder}
                  controlRef={searchDisclosure.toggleRef}
                  {...(search.testID === undefined ? {} : { testID: `${search.testID}:toggle` })} />
              ) : null}
              {props.headerAction != null ? <View style={headerActionStyle}>{props.headerAction}</View> : null}
              {props.createAction ?? null}
            </View>
          ) : null}
          </>)}
        </View>
      ) : null}
  </>);
  const belowTitle = (<>
      {showHeader && props.subtitle ? (
        <View style={subtitleStyle} {...(props.subtitle.testID === undefined ? {} : { testID: props.subtitle.testID })}>
          {props.subtitle.leading ?? null}
          <Text role="subtitle" numberOfLines={1}>{props.subtitle.text}</Text>
        </View>
      ) : null}
      {/* A control that yielded the title row ends the strip's row, or takes a row of its own without one; the
          band's further lines take the lines under it. */}
      {band ? (
        <View style={bandOnGrid ? (props.strip != null ? titledStripBandSlotStyle : bandSlotStyle) : stripStyle}>
          {accessoryYielded ? (
            <View style={stripWithAccessoryStyle}>
              {props.strip != null ? <View style={stripLeadStyle}>{props.strip}</View> : null}
              <View onLayout={onAccessoryLayout}>{props.titleAccessory}</View>
            </View>
          ) : props.strip}
          {bandOnGrid && props.strip != null ? null : props.stripLines}
        </View>
      ) : null}
      {/* On the rail grid the strip row holds its one slot whatever follows it, so switching to a view that carries
          further lines never moves the strip: they take the lines under the slot. */}
      {band && bandOnGrid && props.strip != null && props.stripLines != null ? (
        <View style={bandLinesStyle}>{props.stripLines}</View>
      ) : null}
      {searchCollapses ? null : searchField}
      {/* What is on, said once under the toolbar it narrows, on the field's edges (DESIGN.md "One filter pattern"). */}
      {props.conditions != null ? <View style={toolsLed ? tools.filters : tools.untitledFilters}>{props.conditions}</View> : null}
      {showFilters ? <View style={toolsLed || props.conditions != null ? tools.filters : tools.untitledFilters}>{props.filters!.content}</View> : null}
  </>);
  // One scroll per navigation column (owner 2026-12-10): what stands above the title (the shell's destination rows in
  // the `sidebarTop` placement) scrolls away, the title row sticks, and everything under it scrolls with the rows. A
  // list scrolling its own rows draws its head in the host scroller; one whose rows own their scrolling offers the head
  // to that virtualizer, and draws it above the rows itself only while nothing claims it (`useHappierColumnHeadOffer`).
  const leadOffer = useContext(HappierColumnLeadContext);
  const lead = useClaimHappierColumnOffer(leadOffer, scrollHeadHost !== null);
  const sentinelRef = useRef<View>(null);
  const headOfferState = useHappierColumnHeadOffer(offersHead);
  const leadBlock = scrollHeadHost === null ? null : (<>{lead}<View ref={sentinelRef} style={stickyHeadSentinelStyle} /></>);
  const renderHead = (pinned: boolean) => scrollHeadHost === null ? null : (
    <HappierColumnStickyHead useStyle={scrollHeadHost.useStyle} sentinelRef={sentinelRef} pinned={pinned}>
      <Fragment key={headOfferState.handoffKey}>{titleRow}</Fragment>
    </HappierColumnStickyHead>
  );
  const headOffer: HappierColumnOffer<HappierColumnScrollHeadParts> | null = offersHead
    ? { value: { lead: leadBlock, renderHead, below: <Fragment key={headOfferState.handoffKey}>{belowTitle}</Fragment> }, claim: headOfferState.claim } : null;
  const body = scrollHeadHost !== null && !offersHead ? (
    <Scroller style={[scrollerStyle, surfaceStyle]}>
      {leadBlock}
      {renderHead(true)}
      {belowTitle}
      {props.children}
      <View style={footerStyle} />
    </Scroller>
  ) : (<>
    {offersHead && !headOfferState.drawsOwn ? null : (<>{lead}{titleRow}{belowTitle}</>)}
    {offersHead ? (
      <HappierColumnScrollHeadContext.Provider value={headOffer}>{props.scrollContent}</HappierColumnScrollHeadContext.Provider>
    ) : props.scrollContent !== undefined ? props.scrollContent : (
      <Scroller style={[scrollerStyle, surfaceStyle]}>
        {props.children}
        <View style={footerStyle} />
      </Scroller>
    )}
  </>);
  return (
    <HappierCollectionListRowContext.Provider value>
    <View ref={listRef} testID={props.testID} style={[railStyle, surfaceStyle]}>
      {/* The lead is this list's to draw: a list nested in its rows never draws it again. */}
      {scrollHeadHost !== null ? <HappierColumnLeadContext.Provider value={null}>{body}</HappierColumnLeadContext.Provider> : body}
      {props.footer ?? null}
    </View>
    </HappierCollectionListRowContext.Provider>
  );
}

export const HappierCollectionList = memo(HappierCollectionListImpl);

/** The host's field, keeping its focus and caret when the list that draws the column's head changes under it. */
function HeadSearchField({ SearchField, focus, keepsFocus, ...field }: ComponentProps<HappierCollectionListHost['SearchField']> & Readonly<{
  SearchField: HappierCollectionListHost['SearchField'];
  focus: RefObject<HappierColumnSearchFocus>;
  keepsFocus: boolean;
}>): ReactElement {
  const inputRef = useHappierColumnSearchFieldFocus(focus, keepsFocus);
  return <SearchField {...field} {...(keepsFocus ? { inputRef } : {})} />;
}

/** The scrolled distance over which the sticky head's ground and rule fade in. */
const STICKY_HEAD_FADE_PX = 12;
const stickyHeadSentinelStyle: ViewStyle = { height: 0 };
// React Native's types know no 'sticky'; react-native-web passes it to the DOM, and only the web draws this head.
const stickyHeadStyle = { position: 'sticky', top: 0, zIndex: 1 } as unknown as ViewStyle;
const stickyHeadGroundStyle: ViewStyle = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: 0 };
const stickyHeadRuleStyle: ViewStyle = { position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 };

/**
 * A column's title row at the top of the column's one scroller (web): stuck there by CSS when the list scrolls its own
 * rows (`pinned`), or pinned by the virtualizer that claimed it. Its ground and rule follow the distance the content has
 * scrolled past the head's resting place (the sentinel at the end of the lead), written straight to the ground's style by
 * a passive scroll listener: no React render per frame, and nothing at rest.
 */
function HappierColumnStickyHead(props: Readonly<{
  useStyle: () => Readonly<{ surface: HappierStyleProp; ruleColor: string }>;
  sentinelRef: RefObject<View | null>;
  pinned: boolean;
  children: ReactNode;
}>): ReactElement {
  const { useStyle, sentinelRef } = props;
  const { surface, ruleColor } = useStyle();
  const groundRef = useRef<View>(null);
  useEffect(() => {
    const ground = groundRef.current as unknown as HTMLElement | null;
    if (!ground || typeof getComputedStyle !== 'function') return;
    let scroller = ground.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    if (!scroller) return;
    const target = scroller;
    const update = () => {
      const sentinel = sentinelRef.current as unknown as HTMLElement | null;
      const passed = sentinel ? target.getBoundingClientRect().top - sentinel.getBoundingClientRect().top : target.scrollTop;
      ground.style.opacity = String(Math.min(1, Math.max(0, passed / STICKY_HEAD_FADE_PX)));
    };
    update();
    target.addEventListener('scroll', update, { passive: true });
    return () => target.removeEventListener('scroll', update);
  }, [sentinelRef]);
  return (
    <View testID="collection-list-sticky-head" style={props.pinned ? stickyHeadStyle : undefined}>
      <View ref={groundRef} testID="collection-list-sticky-head:ground" pointerEvents="none"
        style={[surface as ViewStyle, stickyHeadGroundStyle]}>
        <View testID="collection-list-sticky-head:rule" style={[stickyHeadRuleStyle, { backgroundColor: ruleColor }]} />
      </View>
      {props.children}
    </View>
  );
}

/** A group heading inside the list: what the rows share, and how many there are. */
export function HappierCollectionListGroupLabel(props: Readonly<{
  host: HappierCollectionListHost;
  title: string;
  /** A number, or the words a search answers with ("2 of 7"). */
  count?: number | string;
  /** The first group sits closer to the header (a subgroup: closer to its section's label). */
  first?: boolean;
  /**
   * `subgroup`: a group inside a group, a folder (a Project under "Sessions", a subfolder). Its title is a step quieter
   * than its section's label (owner 2026-11-11, phone 1250 #03), and it is one block with its rows: tight to its first
   * row, `subgroupLabelPaddingTop` after another folder's rows, flush under its section's label (owner, 2026-12-01).
   */
  level?: 'subgroup';
  /** An identity mark before the title (the brand the rows share). */
  mark?: ReactNode;
  /** One short state at the label's end, spoken once for every row it concerns. */
  trailing?: ReactNode;
  /**
   * `menu`: the label heads menu-role rows in a popover or sheet, so it starts on their text edge with the
   * menu's row rhythm above it (the same edge `Menu` group labels use), not on the column's content inset.
   * `section`: an already-inset heading on a scrolling page. Its count and fold cue stay visible while the person scrolls.
   */
  presentation?: 'list' | 'menu' | 'section';
  /**
   * A disclosure (lab `clgroups`): the label folds its rows. Its glyph, title and count are one press target
   * and the chevron after them turns with the state. Collapsed groups keep the same gap below them.
   */
  disclosure?: Readonly<{
    expanded: boolean;
    onToggle: () => void;
    /** Keeps the fold glyph visible at rest for a row that represents a folder. */
    alwaysShowChevron?: boolean;
    roving?: HappierRovingCollectionItem;
    /**
     * Opens what the group stands for (Needs you → the Inbox) instead of folding it; the chevron becomes the
     * group's own fold control beside it, a separate target with its own name.
     */
    onOpen?: () => void;
    openAccessibilityLabel?: string;
    toggleAccessibilityLabel?: string;
    reducedMotion?: boolean;
    /** Assistive operations on the group itself (move it up or down), from the domain that owns them. */
    accessibilityActions?: readonly Readonly<{ name: string; label?: string }>[];
    onAccessibilityAction?: (event: Readonly<{ nativeEvent: Readonly<{ actionName: string }> }>) => void;
    disabled?: boolean;
  }>;
  /** A nested group's indent, added to the content inset. */
  indentPx?: number;
  /** What the folded rows hold (their strongest state, how many need the person): shown only while collapsed. */
  rollup?: ReactNode;
  /**
   * The group's own operations (New session here, ⋯, a section's "+"). They end on the gutter, where the header's "+"
   * ends, so their glyphs share its edge. On a disclosure they show while the pointer rests on it (always on touch);
   * on a plain label they always show.
   */
  actions?: ReactNode;
  /** Keeps the actions showing after the pointer leaves (one of their menus is open). */
  actionsHeld?: boolean;
  /** A quiet fact after the title on the label's line (the machine a group's rows run on). */
  detail?: string;
  /**
   * The end of that fact that tells same-named groups apart (a Machine's short id, "Offline"): it stays whole
   * while a narrow label shortens `detail` first, and follows it after a separator.
   */
  detailEnd?: string;
  countTestID?: string;
  testID?: string;
}>): ReactElement {
  const { Text } = props.host;
  const section = props.presentation === 'section';
  const titleRole = section ? 'groupHeading' : props.level === 'subgroup' ? 'subgroupTitle' : 'groupTitle';
  // Inside a page section's sheet the label heads a group of the sheet's rows
  // (`HappierPageSheetGroup`): the sub-heading step, on the rows' inset.
  const pageSection = useHappierPageSection();
  const glyphColor = props.host.useGroupGlyphColor?.();
  const precisePointer = useHappierPrecisePointer();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  // One section-header anatomy (owner, 2026-12-10): under a precise pointer the count and the fold chevron wait for the
  // label's hover or keyboard focus; on touch nothing hovers, so they stay. Hidden, they keep their place and their
  // words stay with assistive tech.
  const revealed = !precisePointer || hovered || focused || props.actionsHeld === true;
  const revealStyle = section || revealed ? null : groupLabelRevealHiddenStyle;
  // Beside a fold glyph that always shows, a hidden count would leave a hole. It speaks for the rows the group hides, as a
  // disclosed row's count does: shown while folded, absent while its rows are listed.
  const folder = props.disclosure?.alwaysShowChevron === true;
  const count = props.count !== undefined && !(folder && props.disclosure?.expanded) ? (
    <View style={folder ? null : revealStyle}>
      <Text role="groupCount" {...(props.countTestID === undefined ? {} : { testID: props.countTestID })}>{props.count}</Text>
    </View>
  ) : null;
  const containerStyle = pageSection
    ? [groupLabelRowStyle, {
        paddingLeft: pageSection.rowInsetPx,
        paddingRight: pageSection.rowInsetPx,
        paddingTop: 0,
        paddingBottom: HAPPIER_PAGE_METRICS.groupHeadingGapPx,
      }]
    : props.presentation === 'menu'
      ? groupLabelMenuStyle
      : section ? groupLabelRowStyle : [groupLabelStyle,
          props.host.groupTitleLineHeight === undefined ? null : { paddingTop: groupLabelPaddingTopPx(props.host.groupTitleLineHeight) },
          props.level === 'subgroup' ? (props.first ? subgroupLabelFirstStyle : subgroupLabelStyle) : props.first ? groupLabelFirstStyle : null,
          props.indentPx ? { paddingLeft: M.contentInset + props.indentPx } : null];
  // The title is the group's name: a long detail (a Machine, "offline") yields its width first.
  const detail = <>
    {props.detail ? <View style={groupLabelDetailStyle}><Text role="groupCount" numberOfLines={1}>{props.detail}</Text></View> : null}
    {props.detailEnd ? <View style={groupLabelDetailEndStyle}><Text role="groupCount" numberOfLines={1}>{props.detail ? `· ${props.detailEnd}` : props.detailEnd}</Text></View> : null}
  </>;
  const disclosure = pageSection || props.presentation === 'menu' ? undefined : props.disclosure;
  if (disclosure) {
    const chevron = glyphColor === undefined ? null : (
      <View style={disclosure.alwaysShowChevron ? undefined : revealStyle}
        {...(props.testID === undefined ? {} : { testID: `${props.testID}:chevron` })}>
        <HappierDisclosureChevron expanded={disclosure.expanded} color={glyphColor} size={12}
          {...(disclosure.reducedMotion === undefined ? {} : { reducedMotion: disclosure.reducedMotion })} />
      </View>
    );
    const opens = disclosure.onOpen !== undefined;
    const toggleLabel = disclosure.toggleAccessibilityLabel
      ?? (section && props.count !== undefined ? `${props.title}, ${props.count}` : props.title);
    // Under a precise pointer the actions come with it; on touch nothing hovers, so they stay.
    const actionsShown = revealed;
    // Siblings, never nested: the lead, the fold control and each action are their own targets.
    return (
      <View
        style={containerStyle}
        accessibilityRole="header"
        // A group label heads its rows one level below the page (or column) title, never beside it as a level 1.
        aria-level={2}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        {...(props.testID === undefined ? {} : { testID: props.testID })}
      >
        <HappierPressable
          accessibilityRole="button"
          accessibilityLabel={opens ? disclosure.openAccessibilityLabel ?? props.title : toggleLabel}
          {...(opens ? {} : { expanded: disclosure.expanded })}
          onPress={opens ? disclosure.onOpen! : disclosure.onToggle}
          {...(disclosure.roving === undefined ? {} : {
            tabIndex: disclosure.roving.isTabStop ? 0 : -1,
            controlRef: disclosure.roving.register,
            onKeyDown: disclosure.roving.onKeyDown,
          })}
          onFocusChange={(next: boolean) => {
            setFocused(next);
            if (next) disclosure.roving?.onFocus?.();
          }}
          {...(disclosure.accessibilityActions ? { accessibilityActions: disclosure.accessibilityActions } : {})}
          {...(disclosure.onAccessibilityAction ? { onAccessibilityAction: disclosure.onAccessibilityAction } : {})}
          {...(disclosure.disabled ? { disabled: true } : {})}
          style={groupLabelDisclosureStyle}
          {...(props.testID === undefined ? {} : { testID: `${props.testID}:open` })}
        >
          {props.mark !== undefined ? <View style={groupLabelDisclosureMarkStyle}>{props.mark}</View> : null}
          <Text role={titleRole} numberOfLines={1}>{props.title}</Text>
          {detail}
          {count}
          {opens ? null : chevron}
        </HappierPressable>
        {opens && chevron ? (
          <HappierPressable
            accessibilityRole="button"
            accessibilityLabel={toggleLabel}
            expanded={disclosure.expanded}
            onPress={disclosure.onToggle}
            hitTarget={HAPPIER_POINTER_MINIMUM_INTERACTIVE_TARGET_SIZE}
            // It abuts the lead (no gap between the two targets): its hit area never reaches back into the lead,
            // and takes the share it cannot use there from the spacer after it (8 + the 16 drawn = the 24 floor).
            hitReach={{ left: 0, right: GROUP_LABEL_SPACER_MIN_PX }}
            style={groupLabelChevronStyle}
            {...(props.testID === undefined ? {} : { testID: `${props.testID}:fold` })}
          >
            {chevron}
          </HappierPressable>
        ) : null}
        <View style={groupLabelSpacerStyle} />
        {disclosure.expanded ? null : props.rollup ?? null}
        {props.actions ? <View style={[groupLabelActionsStyle, actionsShown ? null : groupLabelActionsHiddenStyle]}>{props.actions}</View> : null}
        {props.trailing != null ? <View style={groupLabelEndCountStyle}>{props.trailing}</View> : null}
      </View>
    );
  }
  return (
    <View
      style={containerStyle}
      accessibilityRole="header"
      aria-level={2}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      {...(props.testID === undefined ? {} : { testID: props.testID })}
    >
      <View style={groupLabelLeadStyle}>
        {props.mark !== undefined ? <View style={groupLabelMarkStyle}>{props.mark}</View> : null}
        <Text role={pageSection ? 'groupHeading' : titleRole} numberOfLines={1}>{props.title}</Text>
        {detail}
        {/* One group-label anatomy (owner 2026-11-17): the count sits beside its title ("Your machines 4"), as a
            disclosure's does with its chevron ("Needs you 17 ⌄"); a page section's sheet and a menu keep it at rest. */}
        {pageSection || props.presentation === 'menu' ? (props.count !== undefined ? <Text role="groupCount" {...(props.countTestID === undefined ? {} : { testID: props.countTestID })}>{props.count}</Text> : null) : count}
      </View>
      {/* A trailing state ends on the rows' trailing text edge too, so it shares their one end column. */}
      {props.trailing != null ? <View style={pageSection || props.presentation === 'menu' ? null : groupLabelEndCountStyle}>{props.trailing}</View> : null}
      {props.actions ? <View style={groupLabelActionsStyle}>{props.actions}</View> : null}
    </View>
  );
}

/** The box a row's identity mark sits in, so names align whatever the mark's shape. */
export function HappierCollectionListMark(props: Readonly<{ children: ReactNode; dimmed?: boolean; rowRole?: HappierCollectionRowRole }>): ReactElement {
  // A page's catalog row draws its mark in the catalog box; in a column every mark sits on the column's box.
  const inColumn = useContext(HappierCollectionListRowContext);
  return <View style={[inColumn ? columnMarkStyle : markStyle, !inColumn && props.rowRole === 'catalogRow'
    ? { width: M.catalogRow.markBox, height: M.catalogRow.markBox } : null, props.dimmed ? dimmedStyle : null]}>{props.children}</View>;
}

/**
 * The draft row's title as typed, or its placeholder until then. It subscribes to the draft store
 * itself, so a keystroke re-renders the draft row and nothing else.
 */
export function useHappierCollectionDraftRowTitle(
  titles: HappierCollectionDraftTitleStore,
  placeholder: string,
): Readonly<{ title: string; untitled: boolean }> {
  return resolveHappierCollectionDraftTitle(titles.useTitle(), placeholder);
}
