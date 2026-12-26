import { createContext, useCallback, useMemo, useRef, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { I18nManager, Platform, Pressable, StyleSheet, View, useWindowDimensions, type ViewStyle } from 'react-native';

import { resolveHappierTypeScale, type HappierTypeEmphasis, type HappierTypeRole } from '../text/typeScale.js';

import { useOptionalHappierUiLocalization, useOptionalHappierUiPalette } from '../../environment/context.js';
import type { HappierUiTheme } from '../../environment/types.js';
import { useHappierCollectionDetailWidth } from '../collection/collectionLayout.js';
import { HappierItemGroup } from '../collection/ItemGroup.js';
import { HappierListItem } from '../collection/List.js';
import { HappierChevron } from '../collection/DisclosureChevron.js';
import { HappierPageSheet, useHappierPageSection, type HappierPageSheetProps } from '../layout/PageSection.js';
import type { HappierPageRowMetrics } from '../layout/pageRowMetrics.js';
import { HAPPIER_PAINT_FADE_DURATION_CSS, HAPPIER_PRESS_FEEDBACK_V1 } from '../interaction/pressFeedback.js';
import { HAPPIER_MOTION_V1 } from '../interaction/motion.js';
import { useHappierHitArea } from '../interaction/hitArea.js';
import type { HappierHitReach } from '../../environment/interactiveTarget.js';
import { HAPPIER_PAGE_METRICS, isHappierPageRowNarrow } from '../layout/pageMetrics.js';
import { resolveHappierTabKeySelection } from '../navigation/Tabs.js';
import { HAPPIER_FIELD_BOX_METRICS } from './FieldBox.js';
import { HAPPIER_SPACE_STEPS } from '../../environment/spacing.js';
import { HAPPIER_RADIO_MARK_METRICS, HappierRadioMarkShape, resolveHappierRadioMarkStyle } from './RadioMark.js';
import type { HappierStyleProp } from '../portableTypes.js';
import { HappierMaterialSurface, useContainingHappierMaterialRole, useHappierMaterialColorResolver, type HappierMaterialSurfaceRender } from '../layout/Surface.js';
import { splitForWebMiddleEllipsis, HAPPIER_MIDDLE_ELLIPSIS_STYLE } from '../text/middleEllipsis.js';
import { placementHeightAt, placementOffsetAt, useCellPlacement } from '../collection/pageCellPlacement.js';
import { usePageWindow } from '../collection/pageCollectionVirtualizer.js';
import { useOptionalPluginUiScrollActivityTracker, type PluginUiScrollActivityTracker } from '../../presentationHost/scrollActivity.js';

/**
 * The one tile owner for Happier core and plugin surfaces: text choice tiles
 * (`card`), visual pickers whose tiles are the option's preview (`visual`) and
 * tiles that each start an operation (`action`).
 *
 * This module owns everything that decides how a tile group behaves and is laid
 * out: single / multiple selection, radio and checkbox semantics, the roving
 * keyboard (the same rule as the segmented control, through
 * {@link resolveHappierTabKeySelection}), the disabled rule, the press dip, the
 * card column algorithm, the visual tile sizing and the selection ring.
 *
 * **Colours, typography and glyphs stay with their owners.** An adapter passes
 * resolved {@link HappierSelectionTilesColors}, renders each text slot through
 * {@link HappierSelectionTilesTextRenderer} (Happier core with its Unistyles
 * `Text`, which keeps the in-app font scale; a plugin with the shared text
 * owner) and draws each glyph through {@link HappierSelectionTilesGlyphRenderer}
 * from its own icon pack. Nothing here imports either side.
 */

export type HappierSelectionTileOption<T extends string, I extends string = string> = Readonly<{
  id: T;
  title: string;
  /** Short caption for a visual tile. The accessible name keeps the full title. */
  visualLabel?: string;
  subtitle?: string;
  icon?: I;
  /** Bare identity art in the icon slot; no synthetic glyph vocabulary. */
  mark?: ReactNode;
  disabled?: boolean;
  badge?: string;
  /** Visual tiles: a word on the preview's upper-start corner that names this picture's role ("Cover"). */
  previewBadge?: string;
  /**
   * Card tiles: a quiet fact about this option right now ("Showing now", "Unreachable"): one quiet line under its
   * description, never a pill beside the name; it is part of the tile's accessible name.
   */
  status?: string;
  /**
   * Card tiles: a quiet word at the end of the title line, before the selection mark ("Last used"): a fact about this
   * option for this person, never a pill; it is part of the tile's accessible name.
   */
  note?: string;
  /**
   * Card tiles: `middle` keeps the description on one line and gives up its middle (an address, a path or an id has
   * no word to wrap at, so it never breaks mid-word); the tile still announces all of it.
   */
  subtitleTruncation?: 'middle';
  /**
   * Card tiles: what this option's footer (`renderOptionFooter`) says, in words. The tile cannot read a rendered
   * footer, so its facts join the tile's accessible name only through this ("Runs on Cloudflare Pages, Free $0.00 a month").
   */
  footerLabel?: string;
  /**
   * A small rendering of what this option looks like (visual tiles or compact card rows). Pass the real component at
   * static props — not a drawn replica — so the preview cannot drift from the product.
   */
  preview?: ReactNode;
  /** Visual tiles: `dashed` draws the preview's edge dashed, for an empty slot that adds something (Your picture…). */
  previewEdge?: 'solid' | 'dashed';
  /** Overrides the `testIdPrefix:id` test id of this tile. */
  testID?: string;
  /**
   * Card tiles: `row` makes this option take the whole row (the choice a group leads with, such as a chosen or
   * recommended target); the other options keep the grid beneath it. Sheet cells ignore it.
   */
  span?: 'row';
  /**
   * A tile that does something rather than being chosen (Deploy → Where's "More platforms" opens Plugins): a button
   * among the choices, with no selection mark and a dashed edge. It is never selected, and the group's arrow keys and
   * Space pass it by; Enter and a press run it.
   */
  action?: () => void;
}>;

/** The resolved colours of a tile group. */
export type HappierSelectionTilesColors = Readonly<{
  /** The ground of a text (card) tile. */
  tileBackground: string;
  /** An unselected card tile, a preview frame, a badge and an action tile outline. */
  tileBorder: string;
  /** The chosen card tile's outline and glyph. */
  selection: string;
  /** An unselected card glyph and an action tile's icon. */
  glyph: string;
  /** The ring around the chosen visual tile. */
  ring: string;
  /** The ground behind a visual preview. */
  previewBackground: string;
  /** An action tile's paper. */
  actionBackground: string;
  /**
   * One ink step above `tileBorder`: an action or card tile's outline under a hovering pointer, and the empty ring an
   * unchosen single-choice card shows where the chosen card's filled check sits.
   */
  actionBorderHovered: string;
  /** The hairline between the cells of a `surface="sheet"` group; the tile outline colour when absent. */
  divider?: string;
}>;

export type HappierSelectionTileTextRole =
  | 'cardTitle'
  | 'cardSubtitle'
  | 'badge'
  | 'visualLabel'
  | 'visualSublabel'
  | 'actionTitle'
  | 'actionSubtitle';

/** A tile text slot as a reference into the canonical type-role table; it holds no numbers of its own. */
export type HappierSelectionTileTextStep = Readonly<{
  role: HappierTypeRole;
  /** Overrides the role's weight. */
  emphasis?: HappierTypeEmphasis;
  /** The chosen tile's emphasis (a visual tile's caption). */
  selectedEmphasis?: HappierTypeEmphasis;
  /** The role a `density="compact"` card group draws this slot with. */
  compactRole?: HappierTypeRole;
}>;

/**
 * The tiles' text slots, one owner for Happier core's tiles and the public plugin tiles. Each slot names
 * a role of `HAPPIER_TYPE_SCALE` (scale roles R1/R4), so a change to the roles reaches every picker; each
 * adapter adds its own face per weight through {@link resolveHappierSelectionTileText}.
 */
export const HAPPIER_SELECTION_TILE_TEXT: Readonly<Record<HappierSelectionTileTextRole, HappierSelectionTileTextStep>> = Object.freeze({
  cardTitle: { role: 'label', emphasis: 'medium' },
  cardSubtitle: { role: 'body', compactRole: 'meta' },
  badge: { role: 'meta' },
  visualLabel: { role: 'meta', selectedEmphasis: 'medium' },
  visualSublabel: { role: 'micro' },
  actionTitle: { role: 'body', emphasis: 'medium' },
  actionSubtitle: { role: 'meta' },
});

/** The role and emphasis a tile text slot draws with in its current state. */
export function resolveHappierSelectionTileText(
  slot: HappierSelectionTileTextRole,
  state: Readonly<{ selected?: boolean; compact?: boolean }> = {},
): Readonly<{ role: HappierTypeRole; emphasis?: HappierTypeEmphasis }> {
  const step = HAPPIER_SELECTION_TILE_TEXT[slot];
  const emphasis = state.selected === true && step.selectedEmphasis !== undefined ? step.selectedEmphasis : step.emphasis;
  const role = state.compact === true && step.compactRole !== undefined ? step.compactRole : step.role;
  return emphasis === undefined ? { role } : { role, emphasis };
}

export type HappierSelectionTilesTextRenderer = (input: Readonly<{
  role: HappierSelectionTileTextRole;
  text: string;
  /** The tile holds the current choice. */
  selected: boolean;
  /** The card group is `density="compact"`. */
  compact: boolean;
  numberOfLines: number;
  /** One line that gives up its middle where the platform draws a middle ellipsis (native); the web draws two runs. */
  ellipsizeMode?: 'middle';
}>) => ReactNode;

/**
 * A tile glyph: the option's own icon, or the check that marks a chosen card
 * tile without one. The unchosen mark (an empty ring) is drawn here, so it is
 * the same on every side; only the check comes from the adapter's icon pack.
 */
export type HappierSelectionTileGlyph<I extends string> =
  | Readonly<{ kind: 'icon'; name: I }>
  | Readonly<{ kind: 'check' }>;

export type HappierSelectionTilesGlyphRenderer<I extends string> = (input: Readonly<{
  glyph: HappierSelectionTileGlyph<I>;
  size: number;
  color: string;
}>) => ReactNode;

export type HappierSelectionTileFooterRenderer<T extends string, I extends string = string> = (params: Readonly<{
  option: HappierSelectionTileOption<T, I>;
  selected: boolean;
  disabled: boolean;
}>) => ReactNode;

type HappierSelectionTilesRendering<I extends string> = Readonly<{
  colors: HappierSelectionTilesColors;
  renderText: HappierSelectionTilesTextRenderer;
  renderGlyph: HappierSelectionTilesGlyphRenderer<I>;
  /**
   * Card variant: the adapter's Elements material for a card tile's frame (a plugin host supplies its own through the
   * presentation host). Over an atmosphere it is glass; anywhere else the tile keeps its exact solid paint.
   */
  renderMaterialSurface?: HappierMaterialSurfaceRender;
}>;

type HappierChoiceTilesBaseProps<T extends string, I extends string> = HappierSelectionTilesRendering<I> & Readonly<{
  options: readonly HappierSelectionTileOption<T, I>[];
  /**
   * `card` (default): text tiles with an icon, title and subtitle. `visual`: a picker for options that
   * change what you see — each tile is the option's preview with its label underneath.
   */
  variant?: 'card' | 'visual';
  /**
   * Visual variant only. `natural` (default) keeps each tile at its natural size, left-aligned under
   * the row label. `fill` shares the full width equally, for a picker that is the section's main
   * decision (theme mode).
   */
  tileSizing?: 'natural' | 'fill';
  /**
   * Visual `fill`: the preview's width ÷ height (default a small app window, 2.2). A picture or swatch
   * picker sets its own proportions. A regular card with `descriptionPlacement="below"` uses it for the
   * preview it leads with (default 1.6), and a compact card for the preview beside its text, with `previewWidth`.
   */
  previewAspectRatio?: number;
  /**
   * Compact card variant: the width of the preview beside the text (default a small app window, 112 × 70); its height
   * follows `previewAspectRatio`. A phone option row draws its miniature this way (Themes B3P: 96 square).
   */
  previewWidth?: number;
  /**
   * Visual variant only. `hidden` drops the caption under each preview for pickers whose previews
   * speak for themselves (picture thumbnails); every tile is still announced by its title.
   */
  labels?: 'shown' | 'hidden';
  /**
   * Visual variant only: how many lines a caption may take before it ellipsizes (default 2). A grid of
   * short names keeps one line so its rows stay one height; the tile is announced by its whole title.
   */
  labelLines?: number;
  /** The group's accessible name (the setting it chooses). */
  accessibilityLabel?: string;
  testIdPrefix?: string;
  /**
   * Card variant. `check` (default) marks the chosen card with a check beside its ink outline. `outline` marks it by the
   * outline alone, as a visual tile's ring does, for cards that are pictures of their option (theme slots and options).
   */
  selectionMark?: 'check' | 'outline';
  density?: 'regular' | 'compact';
  /** Card variant: at least this many columns when the width allows, even with fewer options (a lone tile keeps its column width). */
  minimumColumns?: number;
  maximumColumns?: number;
  /**
   * The narrowest a tile may be before the grid drops a column (a choice inside a narrow panel reads
   * as one per line rather than squeezed pairs). Card variant: absent, the width breakpoints alone
   * decide. Visual `fill`: the measured row keeps up to `maximumColumns` tiles of at least this width
   * (a listing's pictures in a narrow pane stay large).
   */
  minimumTileWidth?: number;
  /**
   * Card variant: how many lines a description may take before it ellipsizes (default 4). The tile
   * is always announced with its whole description.
   */
  subtitleLines?: number;
  /**
   * Card variant. `tiles` (default): each option is its own outlined tile, with a gap between them.
   * `sheet`: the options are cells of the one sheet they sit on (the caller's section sheet), divided
   * by hairlines between columns and rows, at the row inset, with no outline or gap of their own; the
   * chosen cell shows its filled radio. The same column algorithm decides how many share a row.
   */
  surface?: 'tiles' | 'sheet';
  /**
   * Card variant. `beside` (default): the description continues the title column beside the icon. `below`: only
   * the title (and its badge) sits beside the icon; the description is the card's body under that row at the card's
   * full width, and so is the footer (cards that carry a body: a target's facts, its Machine field).
   */
  descriptionPlacement?: 'beside' | 'below';
  /**
   * Compact card variant. `center`: the options are short values (an amount, a size), centred in tiles of one fixed
   * height with a description tucked under its value, so describing one tile never changes the group. The outline
   * alone marks the choice. Pair it with `minimumTileWidth` and `minimumColumns` for how many share a row.
   */
  contentAlign?: 'start' | 'center';
  renderOptionFooter?: HappierSelectionTileFooterRenderer<T, I>;
  /**
   * Card variant. `below` (default): the footer continues the text column under it. `trailing`: the footer stands at
   * the tile's end, centred on the row, outside the choice (a phone option row's own Try).
   */
  footerPlacement?: 'below' | 'trailing';
  /**
   * Visual variant. A tile's own quiet operations (its "…" menu), drawn over the preview's top-right corner as a
   * sibling of the choice, never inside it. `revealed` is true while the pointer is over the tile, focus is
   * inside it, or the tile is chosen; touch devices, which have no hover, see it on the chosen tile.
   */
  renderOptionAccessory?: (params: Readonly<{ option: HappierSelectionTileOption<T, I>; selected: boolean; revealed: boolean }>) => ReactNode;
  /**
   * Visual and card variants. `page`: the group scrolls with the page around it and its options scale with the person's
   * data (a theme library, an agent's theme candidates), so it draws only the lines of tiles near the page's window, by
   * the page Collection's one windowing rule. Absent, every tile is drawn. A card group windowed this way keeps every
   * option in its column (no `span`).
   */
  scroll?: 'page';
  /** Card variant: the space between tiles, by role. `regular` (default) or `tight` (phone option rows, Themes B3P). */
  tileGap?: 'regular' | 'tight';
}>;

export type HappierSingleSelectionTilesProps<T extends string, I extends string = string> =
  HappierChoiceTilesBaseProps<T, I> & Readonly<{
    selectionMode?: 'single';
    value: T | null;
    onChange: (next: T | null) => void;
  }>;

export type HappierMultipleSelectionTilesProps<T extends string, I extends string = string> =
  HappierChoiceTilesBaseProps<T, I> & Readonly<{
    selectionMode: 'multiple';
    value: readonly T[];
    onChange: (next: T[]) => void;
  }>;

type HappierChoiceSelectionTilesProps<T extends string, I extends string> =
  | HappierSingleSelectionTilesProps<T, I>
  | HappierMultipleSelectionTilesProps<T, I>;

/**
 * `action`: tiles that each start an operation (add a device, open a flow). They are buttons, not a
 * choice: no value, no selected state. Each tile shows its icon, title and a one-line description.
 */
export type HappierActionSelectionTilesProps<T extends string, I extends string = string> =
  HappierSelectionTilesRendering<I> & Readonly<{
    variant: 'action';
    options: readonly HappierSelectionTileOption<T, I>[];
    onPress: (id: T) => void;
    /** Action tiles hold no choice; declared so `selectionMode` keeps discriminating the choice variants. */
    selectionMode?: undefined;
    value?: undefined;
    onChange?: undefined;
    /** The group's accessible name. */
    accessibilityLabel?: string;
    testIdPrefix?: string;
    /** A core adapter supplies its list scope; plugin sections inherit the shared page-sheet scope. */
    listPresentation?: 'page' | 'grouped';
    /** The enclosing page column, before section insets. */
    columnWidthPx?: number;
    /** Core supplies these existing theme facts when no plugin environment is mounted. */
    theme?: HappierUiTheme;
    pageColors?: HappierPageSheetProps['colors'];
    /** Core injects its in-app scale; plugin text keeps the environment's resolved scale. */
    textScale?: number;
    pageRowMetrics?: HappierPageRowMetrics;
    /**
     * A tile whose operation depends on its own state (a provisioner that is ready, needs setup or
     * needs an account) carries that state and its operation in a footer instead of being one
     * button: the tile becomes a named group, the footer owns the controls, and `onPress` is unused
     * for it. Its badge names the option's kind beside the title.
     */
    renderOptionFooter?: HappierSelectionTileFooterRenderer<T, I>;
  }>;

export type HappierSelectionTilesProps<T extends string, I extends string = string> =
  | HappierChoiceSelectionTilesProps<T, I>
  | HappierActionSelectionTilesProps<T, I>;

function isSelected<T extends string, I extends string>(props: HappierChoiceSelectionTilesProps<T, I>, id: T): boolean {
  if (props.selectionMode === 'multiple') {
    return props.value.includes(id);
  }
  return props.value === id;
}

function handleToggle<T extends string, I extends string>(props: HappierChoiceSelectionTilesProps<T, I>, id: T) {
  if (props.selectionMode === 'multiple') {
    const next = props.value.includes(id)
      ? props.value.filter((value) => value !== id)
      : [...props.value, id];
    props.onChange(next);
    return;
  }

  props.onChange(id);
}

const DASHED_EDGE = { borderStyle: 'dashed' } as const;

function pressOpacity(disabled: boolean, pressed: boolean): number {
  return disabled ? 0.5 : (pressed ? HAPPIER_PRESS_FEEDBACK_V1.opacitySubtle : 1);
}

type TileFocusHandle = { focus?: () => void } | null;

/**
 * Keyboard for a choice group on web. A single-choice group is one radio group: one tab stop (the
 * selected tile, else the first enabled one), the arrow keys move the selection (skipping disabled
 * tiles, the same roving rule as the segmented control), Home/End jump, and Space selects. A
 * multiple-choice group keeps every checkbox tile in the tab order and Space toggles it. Enter is
 * handled by the pressable itself.
 */
function useChoiceTilesKeyboard<T extends string, I extends string>(props: HappierChoiceSelectionTilesProps<T, I>) {
  const tileRefs = useRef(new Map<T, TileFocusHandle>());
  const pendingFocus = useRef<T | null>(null);
  const pageWindowed = props.scroll === 'page';
  const localization = useOptionalHappierUiLocalization();
  const rtl = localization ? localization.direction === 'rtl' : I18nManager.isRTL;
  const single = props.selectionMode !== 'multiple';
  // An action tile is a button of its own, never one of the choices the arrows move between.
  const { options, selectionMode, value } = props;
  const choices = useMemo(() => options.map((option) =>
    option.action === undefined ? option : { ...option, disabled: true }), [options]);
  const focusableIndex = useMemo(() => {
    if (!single) return -1;
    const selected = choices.findIndex((option) => option.disabled !== true && option.id === value);
    return selected >= 0 ? selected : choices.findIndex((option) => option.disabled !== true);
  }, [choices, single, value]);
  const pinnedIndex = useMemo(() => {
    if (!pageWindowed) return -1;
    if (single && Platform.OS === 'web') return focusableIndex;
    return selectionMode === 'multiple'
      ? options.findIndex((option) => value.includes(option.id))
      : options.findIndex((option) => option.id === value);
  }, [focusableIndex, options, pageWindowed, selectionMode, single, value]);

  const tileKeyboardProps = (index: number, setFocusedKey?: TileFocusSetter<T>): Record<string, unknown> | null => {
    if (Platform.OS !== 'web') return null;
    const option = props.options[index];
    if (!option || option.action !== undefined) return null;
    return {
      ref: (node: TileFocusHandle) => {
        if (node) {
          tileRefs.current.set(option.id, node);
          // A distant choice binds when the page window draws its focused line.
          if (pendingFocus.current === option.id && node.focus) {
            pendingFocus.current = null;
            node.focus();
          }
        } else tileRefs.current.delete(option.id);
      },
      ...(setFocusedKey ? {
        onFocus: () => setFocusedKey(option.id),
        onBlur: () => setFocusedKey(current => current === option.id ? null : current),
      } : {}),
      tabIndex: single ? (index === focusableIndex ? 0 : -1) : undefined,
      onKeyDown: (event: { key?: string; nativeEvent?: { key?: string }; preventDefault?: () => void }) => {
        if (option.disabled === true) return;
        const key = event?.nativeEvent?.key ?? event?.key ?? '';
        if (key === ' ' || key === 'Spacebar') {
          event.preventDefault?.();
          handleToggle(props, option.id);
          return;
        }
        if (!single) return;
        const vertical = key === 'ArrowDown' || key === 'ArrowUp';
        const rovingKey = key === 'ArrowDown' ? 'ArrowRight' : key === 'ArrowUp' ? 'ArrowLeft' : key;
        if (rovingKey !== 'ArrowRight' && rovingKey !== 'ArrowLeft' && rovingKey !== 'Home' && rovingKey !== 'End') return;
        const nextIndex = resolveHappierTabKeySelection({
          tabs: choices,
          currentIndex: index,
          key: rovingKey,
          rtl: vertical ? false : rtl,
        });
        const next = nextIndex === null ? null : props.options[nextIndex];
        if (!next) return;
        event.preventDefault?.();
        pendingFocus.current = next.id;
        // A preview can leave the selected tab stop on its original tile until Keep.
        setFocusedKey?.(next.id);
        handleToggle(props, next.id);
        const target = tileRefs.current.get(next.id);
        if (target?.focus) {
          pendingFocus.current = null;
          target.focus();
        }
      },
    };
  };
  return { tileKeyboardProps, pinnedIndex };
}

/** A single-choice group is one radio group; a multiple-choice group is a set of checkboxes. */
function choiceGroupSemantics(props: Readonly<{ selectionMode?: 'single' | 'multiple'; accessibilityLabel?: string }>) {
  const radioGroup = props.selectionMode !== 'multiple';
  return {
    accessibilityRole: Platform.OS === 'web' ? undefined : (radioGroup ? 'radiogroup' as const : undefined),
    role: Platform.OS === 'web' && radioGroup ? 'radiogroup' as const : undefined,
    accessibilityLabel: props.accessibilityLabel,
    'aria-label': Platform.OS === 'web' ? props.accessibilityLabel : undefined,
  };
}

function useTileStyles(colors: HappierSelectionTilesColors) {
  const paintColor = useHappierMaterialColorResolver();
  return useMemo(() => createTileStyles({
    ...colors,
    // A choice tile is a card on its plane, never a field; on a floating plane the card frame drops this fill and the
    // tile selects by its outline alone (CardTileFrame). The filled check still reads this colour for its glyph.
    tileBackground: colors.tileBackground,
    previewBackground: paintColor(colors.previewBackground),
    actionBackground: paintColor(colors.actionBackground),
  }), [colors, paintColor]);
}

function VisualSelectionTiles<T extends string, I extends string>(props: HappierChoiceSelectionTilesProps<T, I>) {
  const styles = useTileStyles(props.colors);
  const { tileKeyboardProps, pinnedIndex } = useChoiceTilesKeyboard(props);
  const selectionAccessibilityRole = props.selectionMode === 'multiple' ? 'checkbox' : 'radio';
  const fill = props.tileSizing === 'fill';
  const [gridWidth, setGridWidth] = useState(0);
  const count = props.options.length;
  const requestedColumns = Math.min(count, Math.max(1, props.maximumColumns ?? count));
  // A filling grid with a minimum tile width drops columns once measured, before its tiles would fall under it.
  const maximumColumns = fill && props.minimumTileWidth !== undefined && gridWidth > 0
    ? Math.min(requestedColumns, Math.max(1, Math.floor((gridWidth + VISUAL_GRID_GAP_PX) / (props.minimumTileWidth + VISUAL_GRID_GAP_PX))))
    : requestedColumns;
  // A filling grid has the requested column count. A natural grid has as many natural-width
  // columns as the measured width fits, and never fewer than three, which a phone row shrinks to fit.
  const columns = fill || gridWidth === 0
    ? maximumColumns
    : Math.min(maximumColumns, Math.max(Math.min(3, count), Math.floor((gridWidth + VISUAL_GRID_GAP_PX) / (VISUAL_TILE_WIDTH_PX + VISUAL_GRID_GAP_PX))));
  // A row cannot fit columns + 1 percentage bases plus the positive shared gap. Flex growth then
  // distributes the remaining row width equally, keeping the same grid on web and native.
  // Once measured, a grid that wraps gives every row the same tile width, so a short last
  // row lines up under the full rows instead of stretching across them.
  const wraps = columns < count && (fill || gridWidth > 0);
  // The web reports the grid's width rounded to a whole pixel, up to half a pixel more than it has. Columns sized to
  // the rounded width would overrun the row and wrap the last one, so they share a width that is surely there.
  const measured = (gridWidth - 0.5 - VISUAL_GRID_GAP_PX * (columns - 1)) / columns;
  const columnWidth = fill ? measured : Math.min(VISUAL_TILE_WIDTH_PX, measured);
  const columnBasis: ViewStyle | undefined = !wraps ? undefined
    : gridWidth > 0
      ? { width: columnWidth, flexBasis: 'auto', flexGrow: 0, flexShrink: 0 }
      : { flexBasis: `${100 / (columns + 1)}%`, flexShrink: 0 };
  // A fill preview's height comes from its measured column. Before the first measure, `aspectRatio` with the
  // floor stands in; once measured, a definite height replaces it, because native layout widens a box whose
  // aspect-ratio height lost to its min height (a 102 pt phone tile drew a 154 pt preview over its neighbours and
  // past the screen edge, D9), where the web keeps the stretched width.
  const previewWidth = columnWidth - 2 * (VISUAL_RING_GAP_PX + VISUAL_RING_WIDTH_PX);
  const aspectRatio = props.previewAspectRatio ?? VISUAL_FILL_PREVIEW_ASPECT_RATIO;
  // Measured, the fill style (with its aspectRatio) is left out entirely: a later `aspectRatio: undefined` does not
  // clear it on native.
  const measuredPreview = fill && gridWidth > 0 && previewWidth > 0;
  const previewAspect: ViewStyle | null = !fill ? null
    : measuredPreview
      ? {
        minHeight: 0,
        height: props.previewAspectRatio ? previewWidth / aspectRatio : Math.max(VISUAL_PREVIEW_HEIGHT_PX, previewWidth / aspectRatio),
      }
      : props.previewAspectRatio ? { aspectRatio: props.previewAspectRatio, minHeight: 0 } : null;
  const showLabels = props.labels !== 'hidden';
  const renderTile = (option: HappierSelectionTileOption<T, I>, index: number, onHeight?: (key: string, height: number) => void, setFocusedKey?: TileFocusSetter<T>): ReactElement => {
        const action = option.action;
        const selected = action === undefined && isSelected(props, option.id);
        const disabled = option.disabled === true;
        const label = props.renderText({ role: 'visualLabel', text: option.visualLabel ?? option.title, selected, compact: false, numberOfLines: props.labelLines ?? 2 });
        const tileFrame = [styles.visualTile, fill ? styles.visualTileFill : null, columnBasis];
        const accessory = props.renderOptionAccessory;
        const tile = (
          <Pressable
            key={option.id}
            {...tileKeyboardProps(index, setFocusedKey)}
            {...(onHeight === undefined || accessory ? {} : { onLayout: (event: { nativeEvent: { layout: { height: number } } }) => onHeight(option.id, event.nativeEvent.layout.height) })}
            testID={option.testID ?? (props.testIdPrefix ? `${props.testIdPrefix}:${option.id}` : undefined)}
            accessibilityRole={action === undefined ? selectionAccessibilityRole : 'button'}
            accessibilityLabel={option.previewBadge ? `${option.title}, ${option.previewBadge}` : option.title}
            accessibilityState={action !== undefined ? { disabled }
              : props.selectionMode === 'multiple'
              ? { checked: selected, disabled }
              : { checked: selected, selected, disabled }}
            // React Native Web drops `accessibilityState`; the ARIA alias carries the
            // radio/checkbox state to the browser (an action tile has none).
            aria-checked={action === undefined ? selected : undefined}
            disabled={disabled}
            onPress={() => {
              if (disabled) return;
              if (action !== undefined) action();
              else handleToggle(props, option.id);
            }}
            style={({ pressed }) => [
              ...(accessory ? [styles.visualTileBody] : tileFrame),
              { opacity: pressOpacity(disabled, pressed) },
            ]}
          >
            {/* The ring sits on an outer frame with a gap so it reads as a selection, not a border. */}
            <View style={[styles.visualRing, selected ? styles.visualRingSelected : null]}>
              <View style={[styles.visualPreview, fill && !measuredPreview ? styles.visualPreviewFill : null, previewAspect, option.previewEdge === 'dashed' || option.action !== undefined ? styles.visualPreviewDashed : null]} pointerEvents="none">
                {option.preview ?? null}
                {option.previewBadge ? (
                  <View style={styles.visualPreviewBadge}>
                    {props.renderText({ role: 'badge', text: option.previewBadge, selected, compact: false, numberOfLines: 1 })}
                  </View>
                ) : null}
              </View>
            </View>
            {/* The caption is one block under the preview: its name and the sublabel stand line on line, each in its
                own line box, so a two-line caption always takes its height and never runs into the next line of tiles. */}
            {!showLabels ? null : (
              <View style={styles.visualCaption}>
                {option.badge ? (
                  <View style={styles.visualLabelRow}>
                    {label}
                    <View style={styles.badge}>
                      {props.renderText({ role: 'badge', text: option.badge, selected, compact: false, numberOfLines: 1 })}
                    </View>
                  </View>
                ) : label}
                {option.subtitle
                  ? props.renderText({ role: 'visualSublabel', text: option.subtitle, selected, compact: false, numberOfLines: 2 })
                  : null}
              </View>
            )}
          </Pressable>
        );
        if (!accessory) return tile;
        return (
          <VisualTileAccessoryFrame key={option.id} style={tileFrame} selected={selected}
            {...(onHeight === undefined ? {} : { onHeight: (height: number) => onHeight(option.id, height) })}
            renderAccessory={(revealed) => accessory({ option, selected, revealed })}>
            {tile}
          </VisualTileAccessoryFrame>
        );
  };
  const onGridLayout = (event: { nativeEvent: { layout: { width: number } } }) => setGridWidth(event.nativeEvent.layout.width);
  const pageTracker = useOptionalPluginUiScrollActivityTracker();
  if (props.scroll === 'page' && pageTracker !== null) {
    // Before a tile is measured, a line stands at its preview, ring and two caption lines.
    const estimate = (measuredPreview ? previewWidth / aspectRatio : VISUAL_PREVIEW_HEIGHT_PX)
      + 2 * (VISUAL_RING_GAP_PX + VISUAL_RING_WIDTH_PX) + VISUAL_CAPTION_ESTIMATE_PX;
    return (
      <PageWindowedTiles tracker={pageTracker} options={props.options} columns={columns} columnWidth={columnWidth}
        gap={VISUAL_GRID_GAP_PX} estimate={estimate} pinnedIndex={pinnedIndex} renderTile={renderTile} style={styles.visualGrid}
        onGridLayout={onGridLayout} semantics={choiceGroupSemantics(props)} />
    );
  }
  return (
    <View style={styles.visualGrid} onLayout={onGridLayout} {...choiceGroupSemantics(props)}>
      {props.options.map((option, index) => renderTile(option, index))}
    </View>
  );
}

type TileFocusSetter<T extends string> = (value: T | null | ((current: T | null) => T | null)) => void;

/**
 * A page-scrolled tile group's tiles (visual pickers and card groups), wrapped into its columns and drawn only where their lines are near the page's
 * window (`usePageWindow`, the page Collection's rule): each run of far lines stands as one full-width spacer of their
 * exact height, so the page keeps its length and scroll position. Every drawn tile stays a child of this one wrapped
 * row, so a re-flow never remounts it. The chosen tile's line (the group's tab stop) and the keyboard's focused
 * line stay drawn wherever they are.
 */
function PageWindowedTiles<T extends string, I extends string>(props: Readonly<{
  tracker: PluginUiScrollActivityTracker;
  options: readonly HappierSelectionTileOption<T, I>[];
  columns: number;
  /** A tile's measured height belongs to the column width it was drawn at. */
  columnWidth: number;
  /** The space between lines, the group's own gap. */
  gap: number;
  estimate: number;
  pinnedIndex: number;
  renderTile: (
    option: HappierSelectionTileOption<T, I>,
    index: number,
    onHeight: (key: string, height: number) => void,
    setFocusedKey: TileFocusSetter<T>,
  ) => ReactElement;
  style: ViewStyle | ViewStyle[];
  onGridLayout: (event: { nativeEvent: { layout: { width: number } } }) => void;
  semantics: ReturnType<typeof choiceGroupSemantics>;
}>): ReactElement {
  const { options, columns, columnWidth, estimate, gap, renderTile } = props;
  const [focusedKey, setFocusedKey] = useState<T | null>(null);
  const measurements = useMemo(() => ({ heights: new Map<string, number>(), tallest: 0 }), [columnWidth]);
  const [revision, advanceRevision] = useState(0);
  const perLine = Math.max(1, columns);
  const { lines, lineOfKey } = useMemo(() => {
    const lines: Array<Readonly<{ key: string; start: number; end: number }>> = [];
    const lineOfKey = new Map<string, number>();
    for (let start = 0; start < options.length; start += perLine) {
      const end = Math.min(options.length, start + perLine);
      for (let index = start; index < end; index += 1) lineOfKey.set(options[index]!.id, lines.length);
      lines.push({ key: options[start]!.id, start, end });
    }
    return { lines, lineOfKey };
  }, [options, perLine]);
  const readLineHeight = useCallback((line: typeof lines[number]) => {
    let tallest = 0;
    for (let index = line.start; index < line.end; index += 1) {
      const height = measurements.heights.get(options[index]!.id);
      if (height === undefined) return null;
      tallest = Math.max(tallest, height);
    }
    return tallest + gap;
  }, [gap, measurements, options]);
  // An incomplete line uses the shared tallest-tile estimate, so only complete lines need overrides.
  const lineHeights = useMemo(() => {
    const result = new Map<string, number>();
    if (measurements.heights.size > 0) {
      for (const line of lines) {
        const height = readLineHeight(line);
        if (height !== null) result.set(line.key, height);
      }
    }
    return result;
  }, [lines, measurements, readLineHeight]);
  const pending = useMemo(() => new Map<number, number>(), [lineHeights]);
  const fallback = measurements.tallest || estimate;
  const cells = useMemo(() => lines.map(line => ({
    key: line.key,
    declaredHeight: fallback + gap,
  })), [fallback, gap, lines]);
  const placement = useCellPlacement(cells, lineHeights, pending, revision);
  const onHeight = useCallback((key: string, height: number) => {
    const lineIndex = lineOfKey.get(key);
    if (height <= 0 || lineIndex === undefined) return;
    const previous = measurements.heights.get(key);
    if (height === previous) return;
    const oldFallback = measurements.tallest || estimate;
    measurements.heights.set(key, height);
    if (height >= measurements.tallest) {
      measurements.tallest = height;
    } else if (previous === measurements.tallest) {
      let tallest = height;
      for (const measured of measurements.heights.values()) tallest = Math.max(tallest, measured);
      measurements.tallest = tallest;
    }
    const line = lines[lineIndex]!;
    const previousAdvance = lineHeights.get(line.key) ?? oldFallback + gap;
    const lineHeight = readLineHeight(line);
    if (lineHeight !== null) lineHeights.set(line.key, lineHeight);
    const lineChanged = lineHeight !== null && lineHeight !== previousAdvance;
    if (lineChanged) pending.set(lineIndex, lineHeight);
    if (lineChanged || measurements.tallest !== oldFallback) {
      advanceRevision(current => current + 1);
    }
  }, [estimate, gap, lineHeights, lineOfKey, lines, measurements, pending, readLineHeight]);
  const pinnedLine = props.pinnedIndex < 0 ? -1 : Math.floor(props.pinnedIndex / perLine);
  const offsetAt = useCallback((line: number) => placementOffsetAt(placement, line), [placement]);
  const heightAt = useCallback((line: number) => placementHeightAt(placement, line) - gap, [placement, gap]);
  // Only a focus outside the current range changes which children the window prepares.
  const { root, measure, range: [firstNear, lastNear] } =
    usePageWindow(props.tracker, lines.length, offsetAt, heightAt);
  const focusedLine = focusedKey === null ? -1 : (lineOfKey.get(focusedKey) ?? -1);
  const selectionPin = pinnedLine >= 0 && (pinnedLine < firstNear || pinnedLine > lastNear) ? pinnedLine : -1;
  const focusPin = focusedLine >= 0 && focusedLine !== selectionPin
    && (focusedLine < firstNear || focusedLine > lastNear) ? focusedLine : -1;
  const content = useMemo(() => {
    const children: ReactNode[] = [];
    let next = 0;
    const spacer = (from: number, end: number) => {
      const last = end - 1;
      children.push(
        <View key={`gap:${lines[from]!.key}`} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{ width: '100%', height: offsetAt(last) + heightAt(last) - offsetAt(from) }} />,
      );
    };
    const drawRange = (first: number, last: number) => {
      if (first > next) spacer(next, first);
      for (let lineIndex = first; lineIndex <= last; lineIndex += 1) {
        const line = lines[lineIndex]!;
        for (let index = line.start; index < line.end; index += 1) {
          children.push(renderTile(options[index]!, index, onHeight, setFocusedKey));
        }
      }
      next = last + 1;
    };
    const pins = [selectionPin, focusPin].sort((left, right) => left - right);
    for (const line of pins) {
      if (line >= 0 && line < firstNear) drawRange(line, line);
    }
    if (firstNear <= lastNear) drawRange(firstNear, lastNear);
    for (const line of pins) {
      if (line >= 0 && line >= firstNear) drawRange(line, line);
    }
    if (next < lines.length) spacer(next, lines.length);
    return children;
  }, [firstNear, lastNear, selectionPin, focusPin, lines, options, offsetAt, heightAt, renderTile, onHeight]);
  return (
    <View ref={root} style={props.style} {...props.semantics}
      onLayout={(event) => { props.onGridLayout(event); void measure(); }}>
      {content}
    </View>
  );
}

/**
 * A visual tile with its own quiet operations: the choice and its "…" are siblings in one frame (a button never
 * nests in the choice), and the frame tracks the pointer so the operations appear over the tile it is on. The frame
 * reads the pointer's enter and leave itself, like a list row's frame (`ListItemFrame`): React Native Web gives hover
 * only to the innermost hoverable, so a frame waiting for its own hover never hears it while the choice inside
 * claims it (QA-LIVE-3 c6: unselected tiles never revealed their operations).
 */
function VisualTileAccessoryFrame(props: Readonly<{
  style: ComponentProps<typeof View>['style'];
  selected: boolean;
  /** A page-windowed picker reads the drawn tile's height. */
  onHeight?: (height: number) => void;
  renderAccessory: (revealed: boolean) => ReactNode;
  children: ReactNode;
}>) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={props.style}
      {...{ onFocus: () => setFocused(true), onBlur: () => setFocused(false) }}
      {...(props.onHeight === undefined ? {} : { onLayout: (event: { nativeEvent: { layout: { height: number } } }) => props.onHeight!(event.nativeEvent.layout.height) })}
      {...{ onMouseEnter: () => setHovered(true), onMouseLeave: () => setHovered(false) }}>
      {props.children}
      <View style={visualAccessoryStyles.slot} pointerEvents="box-none">
        {props.renderAccessory(hovered || focused || props.selected)}
      </View>
    </View>
  );
}


export function HappierSelectionTiles<T extends string, I extends string = string>(props: HappierSelectionTilesProps<T, I>) {
  if (props.variant === 'action') {
    return <ActionSelectionTiles {...props} />;
  }
  if (props.variant === 'visual') {
    return <VisualSelectionTiles {...props} />;
  }
  return <CardSelectionTiles {...props} />;
}

function ActionSelectionTiles<T extends string, I extends string>(props: HappierActionSelectionTilesProps<T, I>) {
  const section = useHappierPageSection();
  const page = props.listPresentation === undefined ? section !== null : props.listPresentation === 'page';
  // A page's action tiles become its rows when narrow; cards with footers stay cards.
  return page && !props.renderOptionFooter ? <ResponsiveActionTiles {...props} /> : <ActionSelectionCards {...props} />;
}

/**
 * Action tiles in a page section: cards side by side when wide, the section's rows when narrow (the
 * page row anatomy, on one sheet). Each option is one control across the change, so focus, press and
 * hover state survive a resize; only its anatomy and the sheet's chrome change.
 */
function ResponsiveActionTiles<T extends string, I extends string>(props: HappierActionSelectionTilesProps<T, I>) {
  const styles = useTileStyles(props.colors);
  const localization = useOptionalHappierUiLocalization();
  const rtl = localization ? localization.direction === 'rtl' : I18nManager.isRTL;
  const palette = useOptionalHappierUiPalette(props.theme);
  const [width, setWidth] = useState(0);
  const detailWidthPx = useHappierCollectionDetailWidth();
  const { width: windowWidthPx } = useWindowDimensions();
  const columnWidthPx = props.columnWidthPx ?? detailWidthPx ?? windowWidthPx;
  // An already narrow column can only get narrower inside a section.
  const narrowColumn = isHappierPageRowNarrow(columnWidthPx);
  const onLayout = useCallback((event: Readonly<{ nativeEvent: Readonly<{ layout: Readonly<{ width: number }> }> }>) => {
    if (narrowColumn) return;
    const next = Math.floor(event.nativeEvent.layout.width);
    setWidth((current) => current === next ? current : next);
  }, [narrowColumn]);
  const narrow = narrowColumn || isHappierPageRowNarrow(width);
  const trackStyle = useActionTrackStyle(props.options.length, width);
  return (
    <View onLayout={onLayout}>
      <HappierItemGroup accessibilityLabel={props.accessibilityLabel}>
        {/* The containing section already owns the page inset; this sheet adds no second one. */}
        <HappierPageSheet
          colors={props.pageColors ?? palette ?? {
            sheet: props.colors.actionBackground,
            sheetBorder: props.colors.tileBorder,
            rowDivider: props.colors.divider ?? props.colors.tileBorder,
            groupDivider: props.colors.divider ?? props.colors.tileBorder,
          }}
          {...(narrow ? {} : { surface: 'none' as const, rowDividers: false, style: styles.actionGrid })}
        >
          {props.options.map((option) => (
            <ResponsiveActionOption key={option.id} tiles={props} option={option} narrow={narrow} rtl={rtl}
              trackStyle={trackStyle} styles={styles} />
          ))}
        </HappierPageSheet>
      </HappierItemGroup>
    </View>
  );
}

function ResponsiveActionOption<T extends string, I extends string>(props: Readonly<{
  tiles: HappierActionSelectionTilesProps<T, I>;
  option: HappierActionSelectionTilesProps<T, I>['options'][number];
  narrow: boolean;
  rtl: boolean;
  trackStyle: ViewStyle | null;
  styles: ReturnType<typeof useTileStyles>;
  /** Set by the sheet on its rows. */
  showDivider?: boolean;
}>) {
  const { tiles, option, styles } = props;
  const disabled = option.disabled === true;
  return (
    <Pressable
      testID={option.testID ?? (tiles.testIdPrefix ? `${tiles.testIdPrefix}:${option.id}` : undefined)}
      accessibilityRole="button"
      accessibilityLabel={option.subtitle ? `${option.title}, ${option.subtitle}` : option.title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        if (disabled) return;
        tiles.onPress(option.id);
      }}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => props.narrow
        ? { opacity: pressOpacity(disabled, pressed) }
        : [styles.actionTile, props.trackStyle, hovered && !disabled ? styles.actionTileHovered : null, { opacity: pressOpacity(disabled, pressed) }]}
    >
      {props.narrow ? (
        // The page row's anatomy; the option's one control above owns press, focus and its name.
        <HappierListItem
          theme={tiles.theme}
          textScale={tiles.textScale}
          pageRowMetrics={tiles.pageRowMetrics}
          title={option.title}
          subtitle={option.subtitle}
          icon={option.mark ?? (option.icon ? tiles.renderGlyph({
            glyph: { kind: 'icon', name: option.icon }, size: tiles.pageRowMetrics?.iconGlyphPx ?? HAPPIER_PAGE_METRICS.rowIconGlyphPx, color: tiles.colors.glyph,
          }) : undefined)}
          disabled={option.disabled}
          showDivider={props.showDivider}
          // The button above is the item; this anatomy is not a list item outside a list.
          suppressListItemRole
          accessory={<HappierChevron direction={props.rtl ? 'left' : 'right'} color={tiles.colors.glyph} />}
        />
      ) : <ActionCardBody tiles={tiles} option={option} styles={styles} />}
    </Pressable>
  );
}

function ActionCardBody<T extends string, I extends string>(props: Readonly<{
  tiles: HappierActionSelectionTilesProps<T, I>;
  option: HappierActionSelectionTilesProps<T, I>['options'][number];
  styles: ReturnType<typeof useTileStyles>;
}>) {
  const { tiles, option } = props;
  return (
    <>
      {option.mark ?? (option.icon
        ? tiles.renderGlyph({ glyph: { kind: 'icon', name: option.icon }, size: 20, color: tiles.colors.glyph })
        : null)}
      <View style={props.styles.actionText}>
        {tiles.renderText({ role: 'actionTitle', text: option.title, selected: false, compact: false, numberOfLines: 2 })}
        {option.subtitle
          ? tiles.renderText({ role: 'actionSubtitle', text: option.subtitle, selected: false, compact: false, numberOfLines: 2 })
          : null}
      </View>
    </>
  );
}

/**
 * Every tile takes the same track, so a wrapped last row keeps the width of the rows above it
 * (a lone tile never stretches across the grid). Before the first measure the grid reserves the
 * columns a page row fits (up to three, the visual grid's basis trick): a wrapped tile is held to
 * one column instead of spanning the row, so the first layout does not move it.
 */
function useActionTrackStyle(count: number, width: number): ViewStyle | null {
  return useMemo((): ViewStyle | null => {
    if (width <= 0) {
      const columns = Math.max(1, Math.min(count, ACTION_PREMEASURE_COLUMNS));
      return { flexBasis: `${100 / (columns + 1)}%`, maxWidth: `${100 / columns}%` };
    }
    const columns = Math.max(1, Math.min(count, Math.floor((width + ACTION_GRID_GAP_PX) / (ACTION_TILE_MIN_WIDTH_PX + ACTION_GRID_GAP_PX))));
    return { width: Math.floor((width - ACTION_GRID_GAP_PX * (columns - 1)) / columns), flexGrow: 0, flexShrink: 0, flexBasis: 'auto' };
  }, [count, width]);
}

function ActionSelectionCards<T extends string, I extends string>(props: HappierActionSelectionTilesProps<T, I>) {
  const styles = useTileStyles(props.colors);
  const [width, setWidth] = useState(0);
  const onLayout = useCallback((event: Readonly<{ nativeEvent: Readonly<{ layout: Readonly<{ width: number }> }> }>) => {
    const next = Math.floor(event.nativeEvent.layout.width);
    setWidth((current) => current === next ? current : next);
  }, []);
  const trackStyle = useActionTrackStyle(props.options.length, width);
  return (
    <View
      onLayout={onLayout}
      style={styles.actionGrid}
      accessibilityLabel={props.accessibilityLabel}
      aria-label={Platform.OS === 'web' ? props.accessibilityLabel : undefined}
    >
      {props.options.map((option) => {
        const disabled = option.disabled === true;
        const footer = props.renderOptionFooter?.({ option, selected: false, disabled });
        if (footer != null && footer !== false) {
          return (
            <View
              key={option.id}
              testID={option.testID ?? (props.testIdPrefix ? `${props.testIdPrefix}:${option.id}` : undefined)}
              role="group"
              accessibilityLabel={option.title}
              aria-label={Platform.OS === 'web' ? option.title : undefined}
              style={[styles.actionTile, styles.actionTileWithFooter, trackStyle]}
            >
              <View style={styles.actionHead}>
                {option.mark ?? (option.icon
                  ? props.renderGlyph({ glyph: { kind: 'icon', name: option.icon }, size: 20, color: props.colors.glyph })
                  : null)}
                <View style={styles.actionHeadTitle}>
                  {/* A provider's name tells it apart ("Crabbox coordinator" beside its kind): it wraps, never truncates. */}
                  {props.renderText({ role: 'actionTitle', text: option.title, selected: false, compact: false, numberOfLines: 2 })}
                </View>
                {option.badge
                  ? props.renderText({ role: 'badge', text: option.badge, selected: false, compact: false, numberOfLines: 1 })
                  : null}
              </View>
              {/* The description is what the card offers: it is read whole, never clipped; the row's cards share its height. */}
              {option.subtitle
                ? props.renderText({ role: 'actionSubtitle', text: option.subtitle, selected: false, compact: false, numberOfLines: 0 })
                : null}
              <View style={styles.actionFooter}>{footer}</View>
            </View>
          );
        }
        return (
          <Pressable
            key={option.id}
            testID={option.testID ?? (props.testIdPrefix ? `${props.testIdPrefix}:${option.id}` : undefined)}
            accessibilityRole="button"
            accessibilityLabel={option.subtitle ? `${option.title}, ${option.subtitle}` : option.title}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={() => {
              if (disabled) return;
              props.onPress(option.id);
            }}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.actionTile,
              trackStyle,
              hovered && !disabled ? styles.actionTileHovered : null,
              { opacity: pressOpacity(disabled, pressed) },
            ]}
          >
            <ActionCardBody tiles={props} option={option} styles={styles} />
          </Pressable>
        );
      })}
    </View>
  );
}

const CARD_GAP_PX = 10;
/** `tileGap="tight"`: phone option rows (Themes B3P). */
const CARD_GAP_TIGHT_PX = 8;
/** A card line not measured yet (the page window's estimate only): a regular and a compact card's minimum height. */
const CARD_LINE_ESTIMATE_PX = { regular: 92, compact: 48 } as const;
const FILL_TILE_FRAME: ViewStyle = { width: '100%', maxWidth: '100%', minWidth: 0 };

/** A card's outline and its mark settle on the colour step of the motion scale; nothing in the card moves. */
const CARD_PAINT_TRANSITION = Platform.OS === 'web' ? {
  transitionProperty: 'border-color, background-color',
  transitionDuration: HAPPIER_PAINT_FADE_DURATION_CSS,
  transitionTimingFunction: HAPPIER_MOTION_V1.standardEasingCss,
} as ViewStyle : null;

type CardTileHoverHandlers = Readonly<{ onHoverIn?: () => void; onHoverOut?: () => void }>;

/** A card tile on a floating plane shows the plane through it: the outline alone draws it (lab dt12, owner 12-01). */
const FLOATING_PLANE_TILE_PAINT: ViewStyle = Object.freeze({ backgroundColor: 'transparent' });

/**
 * A card tile's frame. Its outline darkens one ink step while a pointer hovers the card's choice (colour only; a
 * finger has no hover, and React Native reports hover for fine pointers alone). The frame holds its own hover so a
 * pointer crossing a large group repaints one card, not the group.
 */
function CardTileFrame(props: Readonly<{
  style: ComponentProps<typeof View>['style'];
  hoverBorderColor: string | null;
  onLayout?: (event: { nativeEvent: { layout: { height: number } } }) => void;
  /**
   * The frame is an Element on its page (a separate tile, not a sheet's cell): it stands on the Elements material,
   * glass over an atmosphere and its exact solid paint elsewhere. On a floating plane (a dialog, a sheet) it is drawn
   * on the plane itself: no fill of its own, only its flat ink edge, so it never stacks a second surface on the dialog's
   * (lab deploy-target-step-1129 dt10/dt12, owner 12-01).
   */
  material: boolean;
  renderMaterialSurface?: HappierMaterialSurfaceRender;
  children: (hover: CardTileHoverHandlers) => ReactNode;
}>): ReactElement {
  const [hovered, setHovered] = useState(false);
  const hover = useMemo<CardTileHoverHandlers>(() => ({
    onHoverIn: () => setHovered(true),
    onHoverOut: () => setHovered(false),
  }), []);
  const onFloatingPlane = useContainingHappierMaterialRole() === 'floating';
  const style = [props.style, CARD_PAINT_TRANSITION, props.material && onFloatingPlane ? FLOATING_PLANE_TILE_PAINT : null,
    hovered && props.hoverBorderColor ? { borderColor: props.hoverBorderColor } : null];
  if (props.material && !onFloatingPlane) {
    return (
      <HappierMaterialSurface materialRole="card" gradient={null} renderMaterialSurface={props.renderMaterialSurface}
        // The frame's RN styles cross into the portable surface at this boundary, as the other shared frames do.
        {...(props.onLayout ? { onLayout: props.onLayout } : {})} style={style as HappierStyleProp}>
        {props.children(hover)}
      </HappierMaterialSurface>
    );
  }
  return (
    <View
      {...(props.onLayout ? { onLayout: props.onLayout } : {})}
      style={style}
    >
      {props.children(hover)}
    </View>
  );
}

/** The chosen single-choice card's filled check and an unchosen card's empty ring: one diameter, so nothing shifts. */
function CardChoiceMark<I extends string>(props: Readonly<{
  selected: boolean;
  colors: HappierSelectionTilesColors;
  renderGlyph: HappierSelectionTilesGlyphRenderer<I>;
}>): ReactElement {
  const { size } = HAPPIER_RADIO_MARK_METRICS;
  const palette = useOptionalHappierUiPalette();
  return (
    <View style={[
      resolveHappierRadioMarkStyle({ selected: false, ink: props.colors.selection, quiet: props.colors.actionBorderHovered }),
      CARD_PAINT_TRANSITION,
      props.selected ? { borderColor: props.colors.selection, backgroundColor: props.colors.selection } : null,
      { alignItems: 'center', justifyContent: 'center' },
    ]}>
      {props.selected ? props.renderGlyph({ glyph: { kind: 'check' }, size, color: palette?.switchThumb ?? props.colors.tileBackground }) : null}
    </View>
  );
}

function CardSelectionTiles<T extends string, I extends string>(props: HappierChoiceSelectionTilesProps<T, I>) {
  const styles = useTileStyles(props.colors);
  const [width, setWidth] = useState<number>(0);
  const { width: windowWidth } = useWindowDimensions();
  const webViewportWidth =
    Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.innerWidth === 'number'
      ? window.innerWidth
      : null;
  const fallbackViewportWidth = webViewportWidth ?? windowWidth;
  const selectionAccessibilityRole = props.selectionMode === 'multiple' ? 'checkbox' : 'radio';
  const { tileKeyboardProps, pinnedIndex } = useChoiceTilesKeyboard(props);
  const sheet = props.surface === 'sheet';
  const gap = sheet ? 0 : props.tileGap === 'tight' ? CARD_GAP_TIGHT_PX : CARD_GAP_PX;
  const density = props.density ?? 'regular';
  const compact = density === 'compact';
  // The asked minimum holds even with fewer options: a lone tile keeps its column's width, so groups stacked in one
  // flow (Deploy an app's sections) share one tile width instead of a short group stretching across the row.
  const minimumColumns = Math.max(1, props.minimumColumns ?? 1);
  // A caller that says how narrow its tiles may be decides how many fit; the density's own width is the default.
  const requestedTileWidth = props.minimumTileWidth;
  const valueTiles = compact && !sheet && props.contentAlign === 'center';

  const columns = useMemo(() => {
    const ensureMinimumColumns = (computed: number, availableWidth: number): number => {
      if (minimumColumns <= 1) {
        return computed;
      }
      if (requestedTileWidth !== undefined) {
        return Math.max(computed, Math.min(minimumColumns, Math.floor((availableWidth + gap) / (requestedTileWidth + gap))));
      }
      const enforcedColumns = minimumColumns;
      const minimumTileWidth = compact ? 108 : 144;
      const minimumRequiredWidth =
        enforcedColumns * minimumTileWidth + gap * Math.max(0, enforcedColumns - 1);
      if (availableWidth < minimumRequiredWidth) {
        return computed;
      }
      return Math.max(computed, enforcedColumns);
    };

    if (width <= 0) {
      if (fallbackViewportWidth >= 1100) {
        const computed = props.options.length === 3
          ? Math.min(3, props.options.length)
          : Math.min(2, props.options.length);
        return ensureMinimumColumns(computed, fallbackViewportWidth);
      }
      if (fallbackViewportWidth >= 720) {
        return ensureMinimumColumns(Math.min(2, props.options.length), fallbackViewportWidth);
      }
      return 1;
    }
    if (props.options.length === 3) {
      if (width >= 520) return ensureMinimumColumns(3, width);
      return width >= 260 ? ensureMinimumColumns(2, width) : 1;
    }
    if (width >= 520) return ensureMinimumColumns(Math.min(3, props.options.length), width);
    if (width >= 260) return ensureMinimumColumns(Math.min(2, props.options.length), width);
    return ensureMinimumColumns(1, width);
  }, [compact, fallbackViewportWidth, gap, minimumColumns, props.options.length, requestedTileWidth, width]);

  const minimumTileWidth = requestedTileWidth;
  const fittedColumns = useMemo(() => {
    let next = Math.min(columns, Math.max(1, props.maximumColumns ?? columns));
    if (!minimumTileWidth || width <= 0) return next;
    while (next > 1 && (width - gap * (next - 1)) / next < minimumTileWidth) next -= 1;
    return next;
  }, [columns, gap, minimumTileWidth, props.maximumColumns, width]);
  const tileWidth = useMemo(() => {
    if (width <= 0) return undefined;
    const totalGap = gap * (fittedColumns - 1);
    return Math.floor((width - totalGap) / fittedColumns);
  }, [fittedColumns, gap, width]);
  const fallbackTileWidthStyle = useMemo((): ViewStyle | null => {
    if (width > 0 || fittedColumns <= 1) return null;
    // Sheet cells have no gap to leave room for, so the shares are exact.
    if (sheet) return { width: `${100 / fittedColumns}%`, maxWidth: `${100 / fittedColumns}%`, flexGrow: 0, flexShrink: 0 };
    if (fittedColumns === 2) return { width: '48%', maxWidth: '48%', flexGrow: 0, flexShrink: 0 };
    return { width: '31%', maxWidth: '31%', flexGrow: 0, flexShrink: 0 };
  }, [fittedColumns, sheet, width]);
  const dividerColor = props.colors.divider ?? props.colors.tileBorder;
  // When some tiles describe themselves, a tile without a description keeps that line empty, so every tile reads
  // the same shape and choosing one never changes the group's layout.
  const trailingBelow = isHappierPageRowNarrow(width || fallbackViewportWidth);
  const anySubtitle = useMemo(() => props.options.some((option) =>
    typeof option.subtitle === 'string' && option.subtitle.trim().length > 0), [props.options]);

  const renderTile = (option: HappierSelectionTileOption<T, I>, index: number, onHeight?: (key: string, height: number) => void, setFocusedKey?: TileFocusSetter<T>): ReactElement => {
        const action = option.action;
        const selected = action === undefined && isSelected(props, option.id);
        const disabled = option.disabled === true;
        const glyph: HappierSelectionTileGlyph<I> | null = option.icon
          ? { kind: 'icon', name: option.icon }
          : null;
        const borderColor = selected ? props.colors.selection : props.colors.tileBorder;
        const glyphColor = props.colors.glyph;
        // A card whose body sits below draws its glyph at the title's size, beside the title alone.
        const below = props.descriptionPlacement === 'below' && !sheet;
        const glyphSize = compact || below ? 16 : CARD_MARK_GLYPH_PX;
        const hasSubtitle = typeof option.subtitle === 'string' && option.subtitle.trim().length > 0;
        // A reserved description line lays the tile out like its described siblings.
        const subtitleLine = hasSubtitle || anySubtitle;
        const hasPreview = compact && option.preview != null;
        // A regular card whose body sits below leads with its preview at the card's width (an option you try on).
        const leadingPreview = !compact && below && option.preview != null;
        const footer = props.renderOptionFooter?.({ option, selected, disabled });
        // Full rows follow the container even while the most recent layout measurement is stale.
        const fillsRow = fittedColumns <= 1 || (option.span === 'row' && !sheet);
        const ownWidthStyle = fillsRow ? FILL_TILE_FRAME : tileWidth ? { width: tileWidth } : fallbackTileWidthStyle;
        const tileTestID = option.testID ?? (props.testIdPrefix ? `${props.testIdPrefix}:${option.id}` : undefined);
        // A trailing footer shares the tile's line with the choice, which takes the room the footer leaves.
        const trailing = props.footerPlacement === 'trailing' && !trailingBelow && !sheet && footer != null && footer !== false;
        // A choice's mark keeps the tile's top end beside a trailing footer (option F): the footer stands under it, so
        // an operation ("…") never pushes the check off the corner.
        const markBeside = trailing && props.selectionMark !== 'outline';
        const selectionMark = action !== undefined ? null : sheet && !(selected && props.selectionMode === 'multiple')
          ? <HappierRadioMarkShape selected={selected} ink={props.colors.selection} quiet={props.colors.glyph} />
          : props.selectionMark === 'outline' ? null
          // A single choice shows every card's mark: an empty ring that becomes the filled check (option F),
          // one size, so choosing changes only the outline and the mark.
          : props.selectionMode !== 'multiple' ? <CardChoiceMark selected={selected} colors={props.colors} renderGlyph={props.renderGlyph} />
          : selected ? props.renderGlyph({ glyph: { kind: 'check' }, size: 16, color: props.colors.selection }) : null;
        const subtitleText = (role: 'cardSubtitle') => option.subtitleTruncation === 'middle'
          ? renderMiddleTruncatedTileText(props.renderText, { role, text: option.subtitle!, selected, compact })
          : props.renderText({ role, text: option.subtitle!, selected, compact, numberOfLines: props.subtitleLines ?? 4 });
        const previewSize = hasPreview && props.previewWidth !== undefined
          ? { width: props.previewWidth, height: props.previewWidth / (props.previewAspectRatio ?? props.previewWidth / VISUAL_PREVIEW_HEIGHT_PX) }
          : null;

        const centeredHeader = sheet || compact && (!subtitleLine || hasPreview);
        const selectionAccessory = selectionMark !== null || option.note && !sheet ? (
          <View style={[styles.selectionAccessory, centeredHeader ? null
            // The mark (and a title note) sit centred on the title's first line, however tall the mark column
            // or the wrapped name runs (lab deploy-target-step-1129 dt11/dt12).
            : { minHeight: resolveHappierTypeScale(resolveHappierSelectionTileText('cardTitle', { compact }).role, Platform.OS).lineHeight }]}
            pointerEvents="none" aria-hidden>
            {option.note && !sheet ? props.renderText({ role: 'badge', text: option.note, selected, compact, numberOfLines: 1 }) : null}
            {/* A tile marks only the chosen card, with a check beside its ink outline (lab f1src), or by the outline
                alone (`selectionMark="outline"`); a sheet's cells keep the one single-choice mark (`RadioMark`)
                that a table's or a list's radio draws. */}
            {selectionMark}
          </View>
        ) : null;
        // A title only reserves room when its selection mark or note is present.
        const accessoryOnTitleLine = selectionAccessory !== null && !markBeside && !centeredHeader;

        const titleLine = (
          <View style={[styles.titleLine, accessoryOnTitleLine ? styles.titleLineBesideAccessory : null]}>
            <View style={styles.titleText}>
              {props.renderText({ role: 'cardTitle', text: option.title, selected, compact, numberOfLines: 0 })}
            </View>
            {option.badge ? (
              <View style={styles.badgeInline}>
                {props.renderText({ role: 'badge', text: option.badge, selected, compact, numberOfLines: 1 })}
              </View>
            ) : null}
          </View>
        );

        return (
          <CardTileFrame
            key={option.id}
            onLayout={onHeight === undefined ? undefined : (event) => onHeight(option.id, event.nativeEvent.layout.height)}
            // A sheet's cells have no outline of their own; a chosen card keeps its selection ink under the pointer.
            hoverBorderColor={sheet || selected || disabled ? null : props.colors.actionBorderHovered}
            material={!sheet}
            renderMaterialSurface={props.renderMaterialSurface}
            style={sheet ? [
              styles.sheetCell,
              ownWidthStyle,
              // Hairlines only between cells: before every cell but a row's first, above every row but the first.
              index % fittedColumns !== 0 ? { borderLeftWidth: StyleSheet.hairlineWidth, borderColor: dividerColor } : null,
              index >= fittedColumns ? { borderTopWidth: StyleSheet.hairlineWidth, borderColor: dividerColor } : null,
            ] : [
              styles.tile,
              compact ? styles.tileFrameCompact : null,
              ownWidthStyle,
              { borderColor },
              // An action among the choices draws a dashed edge, the add slot's (lab jdF-where).
              action !== undefined ? DASHED_EDGE : null,
              trailing ? styles.tileTrailing : null,
              markBeside ? styles.tileMarkBeside : null,
            ]}
          >
            {(hover) => (<>
            {compact && selected && !sheet ? <View
              testID={tileTestID ? `${tileTestID}:selection-ring` : undefined}
              pointerEvents="none" aria-hidden
              style={[styles.selectionRing, { borderColor }]} /> : null}
            <SelectionTilePressable
              {...tileKeyboardProps(index, setFocusedKey)}
              {...hover}
              // Sheet cells meet edge to edge; separate tiles reach half the gap between them.
              hitReach={sheet ? 0 : gap / 2}
              testID={tileTestID}
              accessibilityRole={action === undefined ? selectionAccessibilityRole : 'button'}
              // The badge is visible text that qualifies the choice ("Recommended"), so it is part of the name too.
              accessibilityLabel={[option.title, option.badge ?? null, option.note ?? null, hasSubtitle ? option.subtitle : null, option.status ?? null, option.footerLabel ?? null].filter(Boolean).join(', ')}
              accessibilityState={action !== undefined ? { disabled }
                : props.selectionMode === 'multiple'
                ? { checked: selected, disabled }
                : { checked: selected, selected, disabled }}
              aria-checked={action === undefined ? selected : undefined}
              disabled={disabled}
              onPress={() => {
                if (disabled) {
                  return;
                }
                if (action !== undefined) action();
                else handleToggle(props, option.id);
              }}
              style={({ pressed }) => [
                styles.tilePressable,
                compact ? styles.tileCompact : null,
                compact && subtitleLine ? styles.tileCompactDescribed : null,
                // One tile per line has no row to keep even: each takes its own content's height.
                fittedColumns === 1 && !sheet ? styles.tileSingleColumn : null,
                compact && !subtitleLine ? styles.tileCompactWithoutSubtitle : null,
                below ? styles.tilePressableBelow : null,
                below && compact ? styles.tilePressableBelowCompact : null,
                sheet ? styles.sheetCellPressable : null,
                valueTiles ? styles.valueTile : null,
                // The frame above owns the column's share before measurement; the press target fills it
                // (a second percentage here would take a share of the share).
                trailing ? styles.tilePressableTrailing : fillsRow || !tileWidth ? FILL_TILE_FRAME : { width: tileWidth },
                { opacity: pressOpacity(disabled, pressed) },
              ]}
            >
              {valueTiles ? <>
                {props.renderText({ role: 'cardTitle', text: option.title, selected, compact, numberOfLines: 1 })}
                {hasSubtitle ? props.renderText({ role: 'cardSubtitle', text: option.subtitle!, selected, compact, numberOfLines: 1 }) : null}
              </> : <>
              {leadingPreview ? (
                <View style={[styles.cardLeadingPreview, { aspectRatio: props.previewAspectRatio ?? CARD_LEADING_PREVIEW_ASPECT_RATIO }]}
                  pointerEvents="none" aria-hidden>{option.preview}</View>
              ) : null}
              <View style={[styles.headerRow, sheet || compact && (!subtitleLine || hasPreview) ? styles.headerRowCentered : null]}>
                {hasPreview ? <View style={[styles.cardPreview, previewSize]} pointerEvents="none" aria-hidden>{option.preview}</View> : null}
                <View style={[styles.titleRow, sheet ? styles.titleRowCentered : null, compact ? styles.titleRowCompact : null]}>
                  {option.mark || glyph ? <View style={[styles.iconSlot, compact ? styles.iconSlotCompact : below ? styles.iconSlotBelow : null]}>
                    {option.mark ? (
                      <HappierSelectionTileMarkSizeContext.Provider value={compact ? CARD_ICON_BOX_PX.compact : below ? CARD_ICON_BOX_PX.below : CARD_MARK_GLYPH_PX}>
                        {option.mark}
                      </HappierSelectionTileMarkSizeContext.Provider>
                    ) : glyph ? props.renderGlyph({ glyph, size: glyphSize, color: glyphColor }) : null}
                  </View> : null}
                  <View style={[styles.textContainer, compact && !subtitleLine ? styles.textContainerCentered : null]}>
                    {/* The name wraps in full (a long service name is never cut) and its badge follows it,
                        dropping to its own line only when the name leaves no room. */}
                    {/* The selection mark ends the title's line, so the description and the footer below run the whole
                        text column, under the mark too (lab deploy-target-step-1129 dt12 B). */}
                    {accessoryOnTitleLine ? <View style={styles.titleWithAccessory}>{titleLine}{selectionAccessory}</View> : titleLine}
                    {below ? null : hasSubtitle
                      ? <View style={styles.subtitleBeside}>{subtitleText('cardSubtitle')}</View>
                      : anySubtitle ? (
                        // An empty line of the description's height: no text, so the tile's name stays its own.
                        <View pointerEvents="none" aria-hidden style={{ minHeight: resolveHappierTypeScale(
                          resolveHappierSelectionTileText('cardSubtitle', { compact }).role, Platform.OS,
                        ).lineHeight }} />
                      ) : null}
                    {/* A status is one more quiet line of the text block (lab themes A1 "Showing now"), so the
                        name, its description and the status centre together beside the preview. */}
                    {below || !option.status ? null : (
                      <View aria-hidden>{props.renderText({ role: 'badge', text: option.status, selected, compact, numberOfLines: 1 })}</View>
                    )}
                  </View>
                </View>
                {markBeside || accessoryOnTitleLine ? null : selectionAccessory}
              </View>
              {below && (hasSubtitle || option.status) ? (
                <View testID={tileTestID ? `${tileTestID}:description` : undefined} style={[styles.bodyBelow, compact ? styles.bodyBelowCompact : null]}>
                  {hasSubtitle ? subtitleText('cardSubtitle') : null}
                  {option.status ? <View aria-hidden style={compact ? styles.stateBelowCompact : null}>{props.renderText({ role: 'badge', text: option.status, selected, compact, numberOfLines: 1 })}</View> : null}
                </View>
              ) : null}
              </>}
            </SelectionTilePressable>
            {markBeside ? (
              <View style={[styles.markColumn, compact ? styles.markColumnCompact : null]}>
                {/* The mark is part of the choice: pressing it chooses, as the rest of the card does; the card's own
                    press target carries its name, state and keyboard. */}
                <Pressable {...hover} accessible={false} focusable={false} tabIndex={-1} aria-hidden disabled={disabled}
                  onPress={() => { if (disabled) return; if (action !== undefined) action(); else handleToggle(props, option.id); }} style={{ opacity: pressOpacity(disabled, false) }}>
                  {selectionMark}
                </Pressable>
                {footer}
              </View>
            ) : footer != null && footer !== false ? (
              <View style={trailing ? [styles.footerTrailing, compact ? styles.footerTrailingCompact : null] : [styles.footer, compact ? styles.footerCompact : null, compact && subtitleLine ? styles.footerCompactDescribed : null,
                below ? (compact ? (subtitleLine ? { paddingLeft: CARD_COMPACT_DESCRIBED_PADDING_PX } : styles.footerBelowCompact) : styles.footerBelow) : null,
                // Beside a preview the text column starts after it: the footer action takes the name's edge.
                !below && hasPreview ? { paddingLeft: 10 + (props.previewWidth ?? VISUAL_TILE_WIDTH_PX) + 12 } : null,
                !below && !hasPreview && !option.mark && !glyph ? { paddingLeft: compact ? (subtitleLine ? CARD_COMPACT_DESCRIBED_PADDING_PX : 10) : 12 } : null]}>
                {footer}
              </View>
            ) : null}
            </>)}
          </CardTileFrame>
        );
  };
  const gridStyle: ViewStyle[] = [styles.grid, { flexDirection: 'row', flexWrap: 'wrap', gap }];
  const onGridLayout = (event: { nativeEvent: { layout: { width: number } } }) => setWidth(event.nativeEvent.layout.width);
  const pageTracker = useOptionalPluginUiScrollActivityTracker();
  if (props.scroll === 'page' && pageTracker !== null) {
    return (
      <PageWindowedTiles tracker={pageTracker} options={props.options} columns={fittedColumns} columnWidth={tileWidth ?? 0}
        gap={gap} estimate={CARD_LINE_ESTIMATE_PX[density]} pinnedIndex={pinnedIndex}
        renderTile={renderTile} style={gridStyle} onGridLayout={onGridLayout} semantics={choiceGroupSemantics(props)} />
    );
  }
  return (
    <View onLayout={onGridLayout} style={gridStyle} {...choiceGroupSemantics(props)}>
      {props.options.map((option, index) => renderTile(option, index))}
    </View>
  );
}

const VISUAL_TILE_WIDTH_PX = 112;
const VISUAL_TILE_MIN_WIDTH_PX = 84;
const VISUAL_PREVIEW_HEIGHT_PX = 70;
const VISUAL_PREVIEW_RADIUS_PX = 10;
const VISUAL_RING_GAP_PX = 2;
const VISUAL_RING_WIDTH_PX = 1.5;
const VISUAL_GRID_GAP_PX = 10;
/** A visual tile's caption and sublabel lines, for a line of tiles not measured yet (the page window's estimate only). */
const VISUAL_CAPTION_ESTIMATE_PX = 40;
/** A filling tile keeps the proportions of a small app window rather than a fixed height. */
const VISUAL_FILL_PREVIEW_ASPECT_RATIO = 2.2;
/** A regular card's leading preview (`descriptionPlacement="below"`): a small app window. */
const CARD_LEADING_PREVIEW_ASPECT_RATIO = 1.6;

const visualAccessoryStyles = StyleSheet.create({
  // Inside the ring's gap, at the preview's top-right corner.
  slot: {
    position: 'absolute',
    top: VISUAL_RING_WIDTH_PX + VISUAL_RING_GAP_PX + 4,
    right: VISUAL_RING_WIDTH_PX + VISUAL_RING_GAP_PX + 4,
  },
});

const ACTION_TILE_MIN_WIDTH_PX = 180;
const ACTION_GRID_GAP_PX = 10;
/** Columns a wide page row fits before its width is known (a phone recomposes these cards as rows). */
const ACTION_PREMEASURE_COLUMNS = 3;

/**
 * A choice tile's press target. Under a finger its hit area reaches past the drawn tile into the gap around
 * it (half the gap, so neighbours never overlap); the tile itself never grows (DESIGN.md → touch targets are
 * hit areas, not drawn sizes).
 */
function SelectionTilePressable({ hitReach, style, children, ...rest }: Omit<ComponentProps<typeof Pressable>, 'children'> & Readonly<{
  hitReach: HappierHitReach;
  children: ReactNode;
}>) {
  const restingState = { pressed: false, hovered: false };
  const hitArea = useHappierHitArea({
    restingStyle: () => (typeof style === 'function' ? style(restingState) : style),
    hitReach,
  });
  return (
    <Pressable {...rest} hitSlop={hitArea.hitSlop} onLayout={hitArea.onLayout} style={style}>
      {hitArea.frame}
      {children}
    </Pressable>
  );
}

/** A centred value's press target inside its one-pixel outline: a 40 tile (lab plans-system-1203 `supporter-web`). */
const VALUE_TILE_HEIGHT_PX = 38;
/** A described compact card's inset on every side (owner-approved machine-pick o-1). */
const CARD_COMPACT_DESCRIBED_PADDING_PX = HAPPIER_SPACE_STEPS.s12;

/**
 * One line that gives up its middle in the tiles' own text renderer. The web draws only a tail ellipsis, so it is two
 * runs there (the head shrinks, the tail stays); native asks the platform for its middle ellipsis.
 */
function renderMiddleTruncatedTileText(
  renderText: HappierSelectionTilesTextRenderer,
  input: Readonly<{ role: HappierSelectionTileTextRole; text: string; selected: boolean; compact: boolean }>,
): ReactNode {
  const split = Platform.OS === 'web' ? splitForWebMiddleEllipsis(input.text) : null;
  if (split === null) return renderText({ ...input, numberOfLines: 1, ellipsizeMode: 'middle' });
  return (
    <View style={HAPPIER_MIDDLE_ELLIPSIS_STYLE.row as ViewStyle}>
      <View style={{ flexShrink: split.headStyle.flexShrink, minWidth: 0 }}>{renderText({ ...input, text: split.head, numberOfLines: 1 })}</View>
      <View style={{ flexShrink: split.tailStyle.flexShrink, minWidth: 0 }}>{renderText({ ...input, text: split.tail, numberOfLines: 1 })}</View>
    </View>
  );
}

/** Compact cards use o-1's title-sized mark; regular described cards retain their row-sized slot. */
const CARD_ICON_BOX_PX = {
  comfortable: 32,
  compact: HAPPIER_SPACE_STEPS.s16,
  below: Platform.OS === 'ios' ? 18 : 20,
} as const;
/** A comfortable card's glyph or identity mark inside its 32 box (lab deploy-target-step-1129 dt12, the mark column). */
const CARD_MARK_GLYPH_PX = 28;

/**
 * Host-only: the size an identity mark draws at in a tile's title-sized mark slot (a compact card, or a card whose body
 * sits below), so a host mark fills the slot on the card's text edge instead of overhanging it. Null elsewhere: the
 * comfortable slot holds a row mark as it is.
 */
export const HappierSelectionTileMarkSizeContext = createContext<number | null>(null);

function createTileStyles(colors: HappierSelectionTilesColors) {
  return StyleSheet.create({
    // Tiles share the row equally; below two minimum widths they wrap to one per line (phones).
    actionGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: ACTION_GRID_GAP_PX,
    },
    actionTile: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: ACTION_TILE_MIN_WIDTH_PX,
      minWidth: 0,
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 13,
      borderRadius: 12,
      // The same paper as a page sheet, so a tile reads as a small sheet of its own.
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.tileBorder,
      backgroundColor: colors.actionBackground,
    },
    actionTileHovered: {
      borderColor: colors.actionBorderHovered,
    },
    actionText: {
      gap: 2,
    },
    actionTileWithFooter: {
      gap: 6,
    },
    actionHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    actionHeadTitle: {
      flex: 1,
      minWidth: 0,
    },
    // The footer sits on the tile's floor, so a row of tiles keeps its status lines aligned.
    actionFooter: {
      marginTop: 'auto',
      paddingTop: 6,
    },
    visualGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: VISUAL_GRID_GAP_PX,
    },
    // Tiles share the row up to their natural width, so three always fit a phone row and a desktop
    // row keeps them at their natural size instead of stretching them across the sheet.
    visualTile: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: VISUAL_TILE_MIN_WIDTH_PX,
      maxWidth: VISUAL_TILE_WIDTH_PX,
      alignItems: 'stretch',
      gap: 7,
    },
    // The choice inside a frame that also holds the tile's operations: the frame owns the column.
    visualTileBody: {
      alignItems: 'stretch',
      gap: 7,
    },
    visualTileFill: {
      flexBasis: 0,
      minWidth: 0,
      maxWidth: '100%',
    },
    visualCaption: {
      alignItems: 'stretch',
    },
    visualLabelRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      // The name and its badge centre like the name of a tile with no badge and like the sublabel under them.
      justifyContent: 'center',
      gap: 6,
    },
    visualRing: {
      // Concentric: ring radius = preview radius + gap + ring width.
      borderRadius: VISUAL_PREVIEW_RADIUS_PX + VISUAL_RING_GAP_PX + VISUAL_RING_WIDTH_PX,
      borderWidth: VISUAL_RING_WIDTH_PX,
      borderColor: 'transparent',
      padding: VISUAL_RING_GAP_PX,
    },
    visualRingSelected: {
      borderColor: colors.ring,
    },
    // A picture's role on its corner: the badge pill on the preview's own ground, so it reads over any picture.
    visualPreviewBadge: {
      position: 'absolute',
      top: 6,
      left: 6,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.tileBorder,
      backgroundColor: colors.previewBackground,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    visualPreview: {
      height: VISUAL_PREVIEW_HEIGHT_PX,
      borderRadius: VISUAL_PREVIEW_RADIUS_PX,
      overflow: 'hidden',
      backgroundColor: colors.previewBackground,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.tileBorder,
    },
    // An empty slot: no ground of its own, an ink edge in dashes (the lab's "Your picture…").
    visualPreviewDashed: {
      backgroundColor: 'transparent',
      borderStyle: 'dashed',
      borderWidth: 1,
      borderColor: colors.actionBorderHovered,
    },
    visualPreviewFill: {
      height: 'auto',
      minHeight: VISUAL_PREVIEW_HEIGHT_PX,
      aspectRatio: VISUAL_FILL_PREVIEW_ASPECT_RATIO,
    },
    // Inside the card's padding, its corners concentric with the tile's.
    cardLeadingPreview: {
      width: '100%',
      marginBottom: 10,
      borderRadius: 6,
      overflow: 'hidden',
      backgroundColor: colors.previewBackground,
    },
    cardPreview: {
      width: VISUAL_TILE_WIDTH_PX,
      height: VISUAL_PREVIEW_HEIGHT_PX,
      flexShrink: 0,
      borderRadius: VISUAL_PREVIEW_RADIUS_PX,
      overflow: 'hidden',
      backgroundColor: colors.previewBackground,
    },
    grid: {
      ...FILL_TILE_FRAME,
      alignSelf: 'stretch',
    },
    tile: {
      backgroundColor: colors.tileBackground,
      borderRadius: 12,
      borderWidth: 1,
      // Never clipping: a compact tile is shorter than its press target's hit area, which reaches past
      // the frame into the gap (its preview clips itself).
    },
    // A cell of the sheet it sits on: the sheet owns the ground, the edge and the corners.
    sheetCell: {
      borderWidth: 0,
      borderRadius: 0,
    },
    // At the sheet's row inset and row height, so the cells line up with the rows of the page.
    sheetCellPressable: {
      paddingHorizontal: HAPPIER_PAGE_METRICS.rowPaddingHorizontalPx,
      paddingVertical: HAPPIER_PAGE_METRICS.compactRowPaddingVerticalPx,
      minHeight: HAPPIER_PAGE_METRICS.rowMinHeightPx,
      justifyContent: 'center',
    },
    // Compact cards share the field box's shape (radius, one-pixel outline), so a dense grid reads
    // like the controls around it; the chosen tile keeps the selection colour on that outline.
    tileFrameCompact: {
      borderRadius: HAPPIER_FIELD_BOX_METRICS.radiusPx,
      borderWidth: HAPPIER_FIELD_BOX_METRICS.borderWidthPx,
    },
    selectionRing: {
      ...StyleSheet.absoluteFill,
      borderRadius: HAPPIER_FIELD_BOX_METRICS.radiusPx - HAPPIER_FIELD_BOX_METRICS.borderWidthPx,
      borderWidth: HAPPIER_FIELD_BOX_METRICS.borderWidthPx,
    },
    // Tiles of one row share its height; the press target takes the slack so a footer (readiness) sits
    // on the same line in every tile of the row however long the descriptions above it run.
    // One 12 inset on every side (lab deploy-target-step-1129 dt11/dt12); no height floor: a card is as tall as what it
    // says, and the cards of one row still share the row's height.
    tilePressable: {
      flexGrow: 1,
      paddingHorizontal: 12,
      paddingVertical: 12,
    },
    tileCompact: {
      paddingHorizontal: 10,
      paddingVertical: 8,
      minHeight: 48,
    },
    // A compact card that describes itself (option F's choices) breathes like the lab's cards: its text clear of the
    // outline on every side rather than packed to a dense grid's field box.
    tileCompactDescribed: {
      paddingHorizontal: CARD_COMPACT_DESCRIBED_PADDING_PX,
      paddingVertical: CARD_COMPACT_DESCRIBED_PADDING_PX,
    },
    tileSingleColumn: {
      minHeight: 0,
    },
    // A one-line compact card is a bordered choice in a dense grid (a popover's scope tiles): the
    // field box's height under every pointer, its title centred. A finger reaches it through the tile's
    // hit area, never a taller tile.
    tileCompactWithoutSubtitle: {
      minHeight: HAPPIER_FIELD_BOX_METRICS.minHeightPx,
      paddingTop: 6,
      paddingBottom: 6,
      justifyContent: 'center',
    },
    // A short value and, inside the same height, the word that qualifies it ("Suggested").
    valueTile: {
      height: VALUE_TILE_HEIGHT_PX,
      minHeight: VALUE_TILE_HEIGHT_PX,
      flexGrow: 0,
      paddingVertical: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 12,
    },
    selectionAccessory: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    subtitleBeside: {
      marginTop: HAPPIER_SPACE_STEPS.s4,
    },
    headerRowCentered: {
      alignItems: 'center',
    },
    // The footer continues the tile's text column (inside its padding, under the title), never
    // flush against the outline.
    footer: {
      marginTop: -4,
      paddingLeft: 12 + CARD_ICON_BOX_PX.comfortable + 10,
      paddingRight: 12,
      paddingBottom: 12,
      gap: 8,
    },
    footerCompact: {
      marginTop: -2,
      paddingLeft: 10 + CARD_ICON_BOX_PX.compact + HAPPIER_SPACE_STEPS.s8,
      paddingRight: 10,
      paddingBottom: 8,
      gap: 6,
    },
    // `descriptionPlacement="below"`: the body (description, then the footer) takes the card's full width from its
    // own padding, under the title row.
    bodyBelow: {
      maxWidth: '100%',
      minWidth: 0,
      marginTop: 6,
    },
    bodyBelowCompact: {
      marginTop: HAPPIER_SPACE_STEPS.s4,
      flexGrow: 1,
    },
    stateBelowCompact: {
      marginTop: 'auto',
      paddingTop: HAPPIER_SPACE_STEPS.s4,
    },
    // Its height is its content: the body and footer follow the title row instead of a card's reserved height, and a
    // shorter card in a row keeps its body at the top, the row's slack under it (journey-deploy stWhere).
    tilePressableBelow: {
      minHeight: 0,
      flexGrow: 0,
    },
    tilePressableBelowCompact: {
      flexGrow: 1,
    },
    footerCompactDescribed: {
      paddingBottom: CARD_COMPACT_DESCRIBED_PADDING_PX,
      paddingLeft: CARD_COMPACT_DESCRIBED_PADDING_PX + CARD_ICON_BOX_PX.compact + HAPPIER_SPACE_STEPS.s8,
      paddingRight: CARD_COMPACT_DESCRIBED_PADDING_PX,
    },
    footerBelow: {
      paddingLeft: 12,
    },
    footerBelowCompact: {
      paddingLeft: 10,
    },
    // `footerPlacement="trailing"`: the choice and its operation share one line, the operation centred at the end.
    tileTrailing: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
    },
    tilePressableTrailing: {
      flexGrow: 1,
      flexShrink: 0,
      flexBasis: 'auto',
      minWidth: 0,
      maxWidth: '100%',
    },
    // The mark stands at the card's top end and the trailing operation under it, at the card's foot.
    tileMarkBeside: {
      alignItems: 'stretch',
    },
    markColumn: {
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      gap: 6,
      paddingTop: 12,
      paddingRight: 12,
      paddingBottom: 8,
    },
    markColumnCompact: {
      paddingTop: CARD_COMPACT_DESCRIBED_PADDING_PX,
      paddingRight: CARD_COMPACT_DESCRIBED_PADDING_PX,
    },
    footerTrailing: {
      paddingRight: 12,
    },
    footerTrailingCompact: {
      paddingRight: 10,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      flex: 1,
      minWidth: 0,
      gap: 10,
    },
    titleRowCompact: {
      gap: HAPPIER_SPACE_STEPS.s8,
      alignItems: 'flex-start',
    },
    titleRowCentered: {
      alignItems: 'center',
    },
    // The mark column: a 32 box top-aligned with the title (lab dt12 B).
    iconSlot: {
      width: CARD_ICON_BOX_PX.comfortable,
      height: CARD_ICON_BOX_PX.comfortable,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconSlotCompact: {
      width: CARD_ICON_BOX_PX.compact,
      height: CARD_ICON_BOX_PX.compact,
      marginTop: (resolveHappierTypeScale(HAPPIER_SELECTION_TILE_TEXT.cardTitle.role, Platform.OS).lineHeight - CARD_ICON_BOX_PX.compact) / 2,
    },
    iconSlotBelow: {
      width: CARD_ICON_BOX_PX.below,
      height: CARD_ICON_BOX_PX.below,
      marginTop: 0,
    },
    textContainer: {
      flex: 1,
      maxWidth: '100%',
      minWidth: 0,
      gap: 0,
    },
    textContainerCentered: {
      justifyContent: 'center',
    },
    badge: {
      alignSelf: 'flex-start',
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.tileBorder,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    // A card tile's name and badge share one wrapping line; the badge keeps its whole word.
    titleLine: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: 8,
      rowGap: 2,
    },
    titleText: {
      flexShrink: 1,
      minWidth: 0,
    },
    titleWithAccessory: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
    },
    titleLineBesideAccessory: {
      flex: 1,
      minWidth: 0,
    },
    badgeInline: {
      flexShrink: 0,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.tileBorder,
      paddingHorizontal: 8,
      paddingVertical: 0,
    },
  });
}
