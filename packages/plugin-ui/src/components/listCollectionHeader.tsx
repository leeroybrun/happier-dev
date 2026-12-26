import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react';
import { CollectionConditionTokens } from './CollectionConditionTokens.js';
import type { CollectionFilter } from './CollectionConditionEditor.js';
import { Platform, View } from 'react-native';
import type { HappierTextSelection } from '../presentation/portableTypes.js';
import { HappierTextField } from '../presentation/form/Fields.js';
import { resolveHappierUiPalette, useOptionalHappierUiPalette } from '../environment/context.js';
import { HappierText } from '../presentation/text/Text.js';
import { useHappierPrecisePointer } from '../presentation/interaction/precisePointer.js';
import { useHappierMaterialColorResolver } from '../presentation/layout/Surface.js';
import { HappierTitleRowControlContext } from '../presentation/layout/shellTitleRow.js';
import { Button, IconButton } from './Button.js';
import { Icon, PluginUiIconGlyph } from './Icon.js';
import { Row, Stack } from './Layout.js';
import { usePluginUiFocusTarget, usePluginUiFocusTargetBindingInternal } from './Focus.js';
import { usePluginTheme, usePluginTranslation } from './PluginUiProvider.js';
import { useListHasAuthoredSelectionBar, useListMultiSelectionStoreSnapshot, type ListMultiSelectionStore } from './ListMultiSelection.js';
import { SEARCH_FOCUS_KEY, useCollectionShortcut } from './collectionShortcut.js';

/** Package-private chrome shared by List and every Collection presentation. Filtering stays with the data owner. */
export type ListCollectionSearch = Readonly<{
  label: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  onComposingValueChange?: (value: string | null) => void;
  placeholder?: string;
  /** The list's filter: its conditions are said as tokens on one line under the field, drawn only while any is on. */
  conditions?: CollectionFilter;
  testID?: string;
}>;

/**
 * The control that ends the search field: `CollectionToolbar` puts its filter funnel here, so the list's filters
 * open from the field they narrow. The Collection builds the field; the toolbar that places it fills its end.
 *
 * @internal Provided only by `CollectionToolbar`.
 */
export const ListCollectionSearchActionContext = createContext<ReactNode>(null);


/** The field with whatever the toolbar placing it puts at its end. */
function ListCollectionSearchField(props: ComponentProps<typeof HappierTextField>) {
  const action = useContext(ListCollectionSearchActionContext);
  return <HappierTextField {...props} {...(action == null ? {} : { action })} />;
}

/** The `/` key focuses the visible list's search field on web. */
export function useListCollectionSearch(
  search: ListCollectionSearch | undefined,
  rootRef: RefObject<unknown>,
  /** Escape also folds the field away (a search behind a magnifier, `useHappierSearchDisclosure`). */
  onEscape?: () => void,
  onFocusSearch?: () => void,
  /**
   * Escape in an empty field goes on to the enclosing Collection's own Escape (it closes the open item). A web text
   * input keeps its keys from reaching the document, so the field hands it on itself; true when it was handled.
   */
  onEscapeEmpty?: () => boolean,
) {
  const escapeEmptyRef = useRef(onEscapeEmpty);
  escapeEmptyRef.current = onEscapeEmpty;
  const [uncontrolledQuery, setUncontrolledQuery] = useState(search?.defaultValue ?? '');
  const query = search?.value ?? uncontrolledQuery;
  const [composingQuery, setComposingQuery] = useState<string | null>(null);
  const composingRef = useRef(composingQuery);
  composingRef.current = composingQuery;
  const [selection, setSelection] = useState<HappierTextSelection>({ start: query.length, end: query.length });
  const target = usePluginUiFocusTarget();
  const controlRef = usePluginUiFocusTargetBindingInternal(target);
  const theme = usePluginTheme();
  const displayed = composingQuery ?? query;
  const settle = (next: string) => {
    if (search?.value === undefined) setUncontrolledQuery(next);
    search?.onValueChange?.(next);
  };
  const change = (next: string) => {
    if (composingRef.current !== null) {
      composingRef.current = next;
      setComposingQuery(next);
      search?.onComposingValueChange?.(next);
    } else if (next !== query) settle(next);
  };
  const composition = (active: boolean) => {
    const next = active ? displayed : null;
    const settled = composingRef.current;
    composingRef.current = next;
    setComposingQuery(next);
    search?.onComposingValueChange?.(next);
    if (!active && settled !== null) settle(settled);
  };
  const clear = () => {
    if (displayed === '' && composingRef.current === null) return false;
    composingRef.current = null;
    setComposingQuery(null);
    search?.onComposingValueChange?.(null);
    if (displayed !== '' || query !== '') settle('');
    return true;
  };
  useEffect(() => {
    if (composingRef.current !== null) return;
    setSelection(current => {
      const start = Math.min(current.start, query.length);
      const end = Math.min(current.end, query.length);
      return start === current.start && end === current.end ? current : { start, end };
    });
  }, [query]);
  useCollectionShortcut(SEARCH_FOCUS_KEY, search !== undefined, () => rootRef.current, () => {
    if (!onFocusSearch) return target.focus();
    onFocusSearch();
    return true;
  });
  const control = search === undefined ? null : <ListCollectionSearchField
    appearance="search" label={search.label} placeholder={search.placeholder ?? search.label} value={displayed}
    onChangeText={change} onCompositionChange={composition} onEscape={onEscape === undefined ? () => clear() || (escapeEmptyRef.current?.() ?? false) : () => { onEscape(); return true; }}
    autoCapitalize="none" autoCorrect={false} selection={selection} onSelectionChange={setSelection}
    controlRef={controlRef} leading={<Icon name="search" size="small" tone="muted" />} theme={theme} testID={search.testID}
    // The shortcut is a hardware-keyboard fact; touch platforms have no `/` to press.
    {...(Platform.OS !== 'web' ? {} : {
      trailing: <SearchShortcut {...(search.testID === undefined ? {} : { testID: `${search.testID}:shortcut` })} />,
    })}
  />;
  const conditions = search?.conditions;
  const tokenLine = conditions === undefined ? null
    : <CollectionConditionTokens filter={conditions} testIDPrefix={search?.testID === undefined ? 'collection' : `${search.testID}:tokens`} />;
  return { query, composing: composingQuery !== null, control, tokenLine, clear, focus: () => target.focus() };
}

/** The field's focus key, said the way the list footer says its keys. */
function SearchShortcut(props: Readonly<{ testID?: string }>) {
  return <CollectionKeyCap label={SEARCH_FOCUS_KEY} {...(props.testID === undefined ? {} : { testID: props.testID })} />;
}

/**
 * One key, as a bordered control face (lab `.kbd`): the outline and field of the host's controls, painted through
 * the material it stands on (the search field's glass), never an opaque chip of its own.
 */
export function CollectionKeyCap(props: Readonly<{ label: string; testID?: string }>) {
  const theme = usePluginTheme();
  const palette = useOptionalHappierUiPalette(theme) ?? resolveHappierUiPalette(theme);
  const paintColor = useHappierMaterialColorResolver();
  return (
    <View testID={props.testID} style={[keyCapStyle, {
      // A caption-line square, plus its two border edges, keeps a single key legible.
      minWidth: theme.typography.caption.lineHeight + 2,
      paddingHorizontal: theme.spacing.xsmall,
      borderRadius: theme.radii.small,
      borderColor: palette.controlBorder,
      backgroundColor: paintColor(palette.fieldBackground),
    }]}>
      <HappierText variant="meta" tone="muted">{props.label}</HappierText>
    </View>
  );
}

const keyCapStyle = { borderWidth: 1, alignItems: 'center' } as const;

/**
 * The control that enters and leaves multi-selection: a touch-sized plain button ("Select" / "Done"). It ends a
 * phone's search row, using an icon in a column title row. An authored bar with a nonempty selection owns the exit;
 * otherwise "Done" takes "Select"'s slot, including selection mode before any row is chosen.
 * Every row's own menu and Space also enter selection; this is the visible way in on touch. On a hover-capable
 * pointer, modifier-click, Space and the row menu already select, and the selection bar's dismiss and Escape
 * leave: the list draws no control there at all, since one appearing as a selection starts would move the rows
 * under the pointer (a grid's "Done" took a row of its own). `null` when the list cannot select.
 */
export function useListSelectionModeControl(store: ListMultiSelectionStore | null, selectable: boolean): ReactNode {
  const snapshot = useListMultiSelectionStoreSnapshot(store);
  const precisePointer = useHappierPrecisePointer();
  const hasAuthoredBar = useListHasAuthoredSelectionBar(store);
  if (store === null || !selectable || precisePointer) return null;
  if (hasAuthoredBar && snapshot.isSelectionMode && snapshot.count > 0) return null;
  return <ListSelectionModeButton store={store} active={snapshot.isSelectionMode} />;
}

function ListSelectionModeButton({ store, active }: Readonly<{ store: ListMultiSelectionStore; active: boolean }>) {
  const translate = usePluginTranslation();
  const titleControl = useContext(HappierTitleRowControlContext);
  const label = active
    ? translate('happier.plugin-ui.list.finishSelection', 'Done')
    : translate('happier.plugin-ui.list.selectItems', 'Select');
  const onPress = () => { if (active) store.exit(); else store.enter(); };
  return titleControl === null
    ? <Button title={label} variant="plain" testID="happier-list-selection-mode" onPress={onPress} />
    : <IconButton accessibilityLabel={label} testID="happier-list-selection-mode" selected={active} onPress={onPress}
      icon={<PluginUiIconGlyph name="check" size={titleControl.glyphPx} tone="secondary" />} />;
}

export function ListCollectionHeader(props: Readonly<{
  search: ReactNode;
  /** The selection-mode control (`useListSelectionModeControl`), or `null` when the page's own row places it. */
  selectionMode: ReactNode;
  children?: ReactNode;
  /** Space above the controls when they open a page's content under its page header (a page-sized list). */
  leadingGapPx?: number;
  /** Space below the controls when a sheet follows them, so the field never sits on the sheet's edge. */
  trailingGapPx?: number;
}>) {
  const mode = props.selectionMode;
  if (!props.search && !mode && !props.children) return null;
  // One row: the field takes the width, the selection control ends it. Never a row of its own for one button.
  // Without a search, the control still ends the row, where it does beside a field, instead of a lone button
  // centred above the list (DESIGN-ACCEPT-OWNED-1202 §1 e: a stray centred "Select" over What runs).
  const lead = props.search && mode
    ? <Row gap="small" align="center"><View style={searchFillStyle}>{props.search}</View>{mode}</Row>
    : props.search ?? (mode ? <Row justify="flex-end">{mode}</Row> : null);
  const controls = props.children ? <Stack gap="small">{lead}{props.children}</Stack> : lead;
  return props.leadingGapPx === undefined && props.trailingGapPx === undefined ? controls
    : <View style={{ paddingTop: props.leadingGapPx ?? 0, paddingBottom: props.trailingGapPx ?? 0 }}>{controls}</View>;
}

const searchFillStyle = { flex: 1, minWidth: 0 } as const;
