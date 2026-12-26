import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Platform, View } from 'react-native';

import {
  buildCollectionConditionValueItems,
  HappierCollectionConditionTimeValues,
  prepareCollectionConditionMenu,
  readCollectionConditionCheckedValues,
  resolveCollectionConditionMenuSelection,
  resolveCollectionConditionOperatorEdit,
  type CollectionConditionMenuItem,
  type CollectionConditionSource,
  type CollectionConditionToken,
  type HappierCollectionConditionEditorLabels,
  type HappierCollectionConditionTimeHost,
} from '../presentation/collection/CollectionConditionEditor.js';
import type { CollectionConditionField, CollectionConditionRow } from '../presentation/collection/conditionModel.js';
import { CollectionFoldedSearchContext, CollectionToolbarSearchContext } from '../presentation/collection/searchDisclosure.js';
import { HappierPressable } from '../presentation/interaction/Pressable.js';
import { happierFocusRingStyle } from '../presentation/interaction/focusVisible.js';
import { resolveHappierUiPalette, useOptionalHappierUiPalette } from '../environment/context.js';
import { HAPPIER_RADIUS_V1 } from '../environment/radius.js';
import { HAPPIER_MIDDLE_ELLIPSIS_STYLE, splitForWebMiddleEllipsis } from '../presentation/text/middleEllipsis.js';
import { HappierText } from '../presentation/text/Text.js';
import { Button } from './Button.js';
import { LocalDateTimeField } from './Form.js';
import { Icon } from './Icon.js';
import { Menu, Popover, SheetMenu, type MenuGroup, type MenuItem, type MenuRadioGroup } from './Overlay.js';
import { PopoverTriggerShortcutContext } from './overlayFieldTrigger.js';
import { usePluginTheme, usePluginTranslation, type PluginTranslate } from './PluginUiProvider.js';
import { FILTER_MENU_KEY, useCollectionShortcut } from './collectionShortcut.js';

/**
 * The saved views a list keeps, as the filter menu's last section (`useCollectionSavedViewsSelection` gives the rows and
 * the applied one). `onSave` ends the section ("Save current filters as a view…") and the token line ("Save as view").
 */
export type CollectionFilterViews = Readonly<{
  items: readonly MenuItem[];
  radioGroups: readonly MenuRadioGroup[];
  /** False for a row that is not a view. */
  selectItem: (id: string) => boolean;
  onSave?: () => void;
  /** The filters differ from the applied view: the token line ends in "Save as view". */
  modified?: boolean;
}>;

/** A list's whole filter: its conditions (one owner), its saved views, and the phone sheet's way back. */
export type CollectionFilter = CollectionConditionSource & Readonly<{
  views?: CollectionFilterViews;
  /** The phone sheet's one way back, saying what the list now shows ("Show 24 tasks"). */
  doneLabel?: string;
  testID?: string;
}>;

const SAVE_VIEW_ID = 'collection-filter-menu:save-view';
const VIEWS_GROUP_ID = 'collection-filter-menu:views';
const NO_ITEMS: readonly MenuItem[] = Object.freeze([]);
const NO_GROUPS: readonly MenuGroup[] = Object.freeze([]);
const NO_RADIO_GROUPS: readonly MenuRadioGroup[] = Object.freeze([]);

/** The filter's own words, the same in every collection, in the host's locale. */
export function buildCollectionConditionEditorLabels(translate: PluginTranslate): HappierCollectionConditionEditorLabels {
  const words = (key: string, fallback: string) => translate(`happier.plugin-ui.collection.filter.${key}`, fallback);
  const withField = (key: string, fallback: string) => (field: string) => words(key, fallback).replace('{field}', field);
  return {
    dateTime: {
      date: words('date', 'Date'), time: words('time', 'Time'), from: words('from', 'From'), to: words('to', 'To'),
      apply: words('apply', 'Apply'),
    },
    title: words('title', 'Filter'),
    add: words('add', 'Add filter…'),
    valueSearch: withField('valueSearch', '{field}…'),
    or: words('or', ','),
    operators: {
      is: words('is', 'is'),
      is_not: words('isNot', 'is not'),
      before: words('before', 'before'),
      after: words('after', 'after'),
      between: words('between', 'between'),
      unavailable: words('unavailable', 'unavailable'),
    },
    remove: withField('remove', 'Remove {field}'),
    noValues: withField('noValues', 'No {field} yet'),
    unknownValue: withField('unknownValue', 'Unknown {field}'),
    loadingValues: words('loadingValues', 'Loading…'),
    views: words('views', 'Views'),
    saveView: words('saveView', 'Save current filters as a view…'),
    saveAsView: words('saveAsView', 'Save as view'),
  };
}

/** The shared words, built once per locale for the list that renders them. */
export function useCollectionConditionEditorLabels(): HappierCollectionConditionEditorLabels {
  const translate = usePluginTranslation();
  return useMemo(() => buildCollectionConditionEditorLabels(translate), [translate]);
}

function TimeText(props: Readonly<{ role: 'field' | 'operator'; children: ReactNode }>): ReactElement {
  return <HappierText variant="meta" tone={props.role === 'field' ? 'secondary' : 'muted'}>{props.children}</HappierText>;
}
function TimeButton(props: Readonly<{ label: string; tone: 'primary'; disabled?: boolean; onPress: () => void; testID?: string }>): ReactElement {
  return <Button title={props.label} variant="primary" size="small" onPress={props.onPress}
    {...(props.disabled === undefined ? {} : { disabled: props.disabled })} {...(props.testID === undefined ? {} : { testID: props.testID })} />;
}
const TIME_HOST: HappierCollectionConditionTimeHost = Object.freeze({ DateTimeField: LocalDateTimeField, Text: TimeText, Button: TimeButton });

function useTimeValuesRenderer(filter: CollectionFilter) {
  const { labels, onChange } = filter;
  return useCallback((field: CollectionConditionField, row: CollectionConditionRow | null, close: () => void) => (
    <HappierCollectionConditionTimeValues field={field} row={row} host={TIME_HOST} labels={labels} onChange={onChange} close={close} />
  ), [labels, onChange]);
}

/** The owner's rows are the shared menu's: the same vocabulary, nested submenus included. */
const asMenuItems = (items: readonly CollectionConditionMenuItem[]): readonly MenuItem[] => items as readonly MenuItem[];

/**
 * The one filter menu (polish lab `filters:menu`): "Add filter…" search, the properties with their glyphs, each opening
 * its values beside it (pushed into the same sheet on a phone), a check applying at once; the saved Views end it. It is
 * opened by the funnel that ends the search field, by the + that ends the token line, or by F (`open`). Closed, it
 * holds nothing: no rows are built and no values are asked for.
 */
export type CollectionFilterMenuProps = Readonly<{
  filter: CollectionFilter;
  /** `funnel`: the glyph at the search field's end. `add`: the + ending the token line. `well`: a round counted button. */
  trigger: 'funnel' | 'add' | 'well';
  activeCount?: number;
  /** Controlled opening (the F key); uncontrolled otherwise. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  testID?: string;
}>;

export function CollectionFilterMenu(props: CollectionFilterMenuProps): ReactElement {
  const { filter } = props;
  const [ownOpen, setOwnOpen] = useState(false);
  const open = props.open ?? ownOpen;
  const [query, setQuery] = useState('');
  const checkedAtOpen = useRef<ReturnType<typeof readCollectionConditionCheckedValues> | null>(null);
  const onValuePickerChange = filter.onValuePickerChange;
  const setOpen = useCallback((next: boolean) => {
    if (next) checkedAtOpen.current = readCollectionConditionCheckedValues(filter.model);
    else {
      setQuery('');
      checkedAtOpen.current = null;
      onValuePickerChange?.(null);
    }
    setOwnOpen(next);
    props.onOpenChange?.(next);
  }, [filter.model, onValuePickerChange, props.onOpenChange]);
  // Opened from outside (F), the pinned order starts from the conditions on at that moment.
  if (open && checkedAtOpen.current === null) checkedAtOpen.current = readCollectionConditionCheckedValues(filter.model);
  const renderTimeValues = useTimeValuesRenderer(filter);
  const views = filter.views;
  const { labels } = filter;
  const menu = useMemo(() => {
    if (!open) return null;
    const built = prepareCollectionConditionMenu(filter, {
      renderTimeValues, ...(checkedAtOpen.current === null ? {} : { checkedAtOpen: checkedAtOpen.current }),
    });
    const groups: MenuGroup[] = built.groups.map((group) => ({ id: group.id, accessibilityLabel: group.title, items: asMenuItems(group.items) }));
    if (views !== undefined) {
      groups.push({ id: VIEWS_GROUP_ID, accessibilityLabel: labels.views, items: [
        ...views.items,
        ...(views.onSave === undefined ? [] : [{ id: SAVE_VIEW_ID, label: labels.saveView, icon: 'book' as const }]),
      ] });
    }
    return { search: built.search, groups };
  }, [filter, labels, open, renderTimeValues, views]);
  const items = useMemo(() => menu === null ? NO_ITEMS : asMenuItems(menu.search(query)), [menu, query]);
  const onSelect = useCallback((id: string) => {
    if (id === SAVE_VIEW_ID) { setOpen(false); views?.onSave?.(); return; }
    if (views?.selectItem(id)) { setOpen(false); return; }
    const edit = resolveCollectionConditionMenuSelection(filter, id);
    if (edit !== null) filter.onChange(edit);
  }, [filter, setOpen, views]);
  // The funnel (or the round button standing in for it) answers F; the token line's + is the same menu, not a second F.
  const anchor = useRef<View | null>(null);
  const foldedSearch = useContext(CollectionFoldedSearchContext);
  const toolbarSearch = useContext(CollectionToolbarSearchContext);
  const shortcutEnabled = props.trigger !== 'add' && (!toolbarSearch?.columnFolded || toolbarSearch.shown);
  useCollectionShortcut(FILTER_MENU_KEY, shortcutEnabled, () => foldedSearch?.listRef.current ?? anchor.current, () => {
    foldedSearch?.reveal?.();
    setOpen(true);
    return true;
  });
  const named = props.activeCount ? `${labels.title}: ${props.activeCount}` : labels.title;
  const done = filter.doneLabel === undefined ? undefined
    : <Button title={filter.doneLabel} variant="primary" onPress={() => setOpen(false)} testID={`${filter.testID ?? 'collection-filter'}-done`} />;
  return (
    <View ref={anchor} collapsable={false}>
    <PopoverTriggerShortcutContext.Provider value={shortcutEnabled ? FILTER_MENU_KEY : null}>
    <SheetMenu
      open={open}
      onOpenChange={setOpen}
      trigger={props.trigger === 'add' ? labels.add : labels.title}
      triggerIcon={props.trigger === 'add' ? 'add' : 'filter'}
      triggerTextTone="secondary"
      {...(props.trigger === 'well' ? { triggerAppearance: 'well' as const, triggerCount: props.activeCount } : {})}
      {...(props.trigger === 'add' ? { triggerSize: 'small' as const } : {})}
      triggerAccessibilityLabel={props.trigger === 'add' ? labels.add : named}
      placement="bottom"
      sheet={{ title: labels.title, ...(done === undefined ? {} : { footer: done }) }}
      items={items}
      groups={menu?.groups ?? NO_GROUPS}
      radioGroups={views?.radioGroups ?? NO_RADIO_GROUPS}
      showGroupLabels
      search={{ value: query, onValueChange: setQuery, when: 'always', placeholder: labels.add }}
      onSelect={onSelect}
      {...(props.testID === undefined ? {} : { testID: props.testID })}
    />
    </PopoverTriggerShortcutContext.Provider>
    </View>
  );
}

const TokenFilterContext = createContext<CollectionFilter | null>(null);
/** A token line of conditions the shared model cannot hold: its tokens are said and removed, never edited in place. */
const TokenRemoveContext = createContext<Readonly<{ onRemove: (rowId: string) => void; removeLabel: (field: string) => string }> | null>(null);

export function CollectionConditionTokenRemoveProvider(props: Readonly<{
  onRemove: (rowId: string) => void; removeLabel: (field: string) => string; children: ReactNode;
}>): ReactElement {
  const { onRemove, removeLabel } = props;
  const value = useMemo(() => ({ onRemove, removeLabel }), [onRemove, removeLabel]);
  return <TokenRemoveContext.Provider value={value}>{props.children}</TokenRemoveContext.Provider>;
}

/** Condition values keep their distinguishing end; the shared splitter owns where the middle gives way. */
function ConditionWords(props: Readonly<{ words: string; tone: 'secondary' | 'muted' | 'neutral'; middle: boolean }>): ReactElement {
  const split = props.middle && Platform.OS === 'web' ? splitForWebMiddleEllipsis(props.words) : null;
  return <HappierText accessible={false} variant="meta" tone={props.tone} numberOfLines={split ? undefined : 1}
    ellipsizeMode={props.middle ? 'middle' : 'tail'} style={[staticWordsStyle, split ? HAPPIER_MIDDLE_ELLIPSIS_STYLE.row : null]}>
    {split ? <><HappierText variant="meta" tone={props.tone} numberOfLines={1} style={split.headStyle}>{split.head}</HappierText>
      <HappierText variant="meta" tone={props.tone} numberOfLines={1} style={split.tailStyle}>{split.tail}</HappierText></> : props.words}
  </HappierText>;
}

/** A segment's words with nothing to open (a token of the static line). */
function StaticSegment(props: Readonly<{ words: string; tone: 'secondary' | 'muted' | 'neutral'; icon?: CollectionConditionToken['icon']; middle?: boolean }>): ReactElement {
  const theme = usePluginTheme();
  return (
    <View style={[segmentStyle, staticSegmentStyle, { paddingHorizontal: theme.spacing.small }]}>
      {props.icon === undefined ? null : <Icon name={props.icon} size="small" tone={props.tone} />}
      <ConditionWords words={props.words} tone={props.tone} middle={props.middle === true} />
    </View>
  );
}

/** The filter the token line around a segment edits. */
export function CollectionConditionTokenFilterProvider(props: Readonly<{ filter: CollectionFilter; children: ReactNode }>): ReactElement {
  return <TokenFilterContext.Provider value={props.filter}>{props.children}</TokenFilterContext.Provider>;
}

function useTokenFilter(): CollectionFilter {
  const filter = useContext(TokenFilterContext);
  if (filter === null) throw new Error('A condition token renders inside CollectionConditionTokens.');
  return filter;
}

/** The + after the last token: the same filter menu, opened from the line. */
export function CollectionConditionTokenAdd(props: Readonly<{ testID: string }>): ReactElement {
  return <CollectionFilterMenu filter={useTokenFilter()} trigger="add" testID={props.testID} />;
}

/** A token's value (or property) segment: the same values its property opens in the menu, in place. */
function TokenValues(props: Readonly<{ token: CollectionConditionToken; words: string; tone: 'secondary' | 'neutral'; withGlyph: boolean; middle?: boolean; testID: string }>): ReactElement {
  const filter = useTokenFilter();
  const { token } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const pinned = useRef<ReadonlySet<string> | undefined>(undefined);
  const field = filter.model.rows.find((row) => row.id === token.rowId)?.field ?? null;
  const renderTimeValues = useTimeValuesRenderer(filter);
  const onValuePickerChange = filter.onValuePickerChange;
  const change = (next: boolean) => {
    if (next && field !== null) {
      pinned.current = readCollectionConditionCheckedValues(filter.model).get(field.id);
      onValuePickerChange?.({ fieldId: field.id, options: field.valueOptions.map(({ value, values }) => values ? { value, values } : { value }) });
    } else if (!next) {
      setQuery('');
      onValuePickerChange?.(null);
    }
    setOpen(next);
  };
  const glyph = props.withGlyph && token.icon !== undefined ? { triggerIcon: token.icon } : {};
  const picker = field === null ? null : filter.renderValuePicker;
  const row = filter.model.rows.find((candidate) => candidate.id === token.rowId) ?? null;
  if (field !== null && (field.kind === 'time' || (picker != null && row !== null && picker({
    field, row, operator: row.operator === 'unavailable' ? field.operators[0]! : row.operator,
    values: row.values, onChange: () => undefined, close: () => undefined,
  }) != null))) {
    return (
      <Popover open={open} onOpenChange={change} trigger={props.words} triggerContent={props.middle ? <ConditionWords words={props.words} tone={props.tone} middle /> : undefined} triggerAppearance="segment" triggerTextTone={props.tone}
        {...glyph} triggerAccessibilityLabel={`${token.field}: ${token.value}`} placement="bottom" testID={props.testID}>
        {/* Closed, the token holds nothing: its values are drawn only while presented. */}
        {!open ? null : field.kind === 'time' ? renderTimeValues(field, row, () => change(false))
          : picker?.({ field, row, operator: row!.operator === 'unavailable' ? field.operators[0]! : row!.operator,
            values: row!.values, close: () => change(false), onChange: (values) => {
              if (row === null || row.operator === 'unavailable') return;
              filter.onChange(values.length === 0 ? { type: 'remove', rowId: row.id }
                : { type: 'change', rowId: row.id, condition: { fieldId: field.id, operator: row.operator, values: [...values] } });
            } })}
      </Popover>
    );
  }
  const items = open && field !== null ? asMenuItems(buildCollectionConditionValueItems(filter, field, {
    rowId: token.rowId, ...(pinned.current === undefined ? {} : { checkedAtOpen: pinned.current }),
  })) : NO_ITEMS;
  return (
    <Menu open={open} onOpenChange={change} trigger={props.words} triggerContent={props.middle ? <ConditionWords words={props.words} tone={props.tone} middle /> : undefined} triggerAppearance="segment" triggerTextTone={props.tone}
      {...glyph} triggerAccessibilityLabel={`${token.field}: ${token.value}`} placement="bottom" testID={props.testID}
      items={items} search={{ value: query, onValueChange: setQuery, when: 'always', placeholder: filter.labels.valueSearch(token.field) }}
      onSelect={(id) => {
        const edit = resolveCollectionConditionMenuSelection(filter, id);
        if (edit !== null) filter.onChange(edit);
      }} />
  );
}

function TokenOperator(props: Readonly<{ token: CollectionConditionToken; testID: string }>): ReactElement {
  const filter = useTokenFilter();
  const { token } = props;
  const [open, setOpen] = useState(false);
  const theme = usePluginTheme();
  // A time condition's operator is part of its form (before / after / between): said here, chosen there.
  if (token.operatorChoices.length === 0) {
    return <View style={[segmentStyle, { paddingHorizontal: theme.spacing.xsmall }]}><HappierText variant="meta" tone="muted">{token.operator}</HappierText></View>;
  }
  const { labels } = filter;
  const row = filter.model.rows.find((candidate) => candidate.id === token.rowId);
  return (
    <Menu open={open} onOpenChange={setOpen} trigger={token.operator} triggerAppearance="segment" triggerTextTone="muted"
      triggerAccessibilityLabel={`${token.field} ${token.operator}`} placement="bottom" testID={props.testID}
      items={open ? token.operatorChoices.map(({ operator, available }) => ({
        id: operator, label: labels.operators[operator], kind: 'radio' as const, radioGroupId: 'operator',
        ...(available ? {} : { disabled: true }),
      })) : NO_ITEMS}
      radioGroups={[{ id: 'operator', accessibilityLabel: token.field, selectedId: row?.operator ?? null }]}
      onSelect={(id) => {
        if (id !== 'is' && id !== 'is_not') return;
        const edit = resolveCollectionConditionOperatorEdit(filter.model, token.rowId, id);
        if (edit !== null) filter.onChange(edit);
      }} />
  );
}

/** One condition: a quiet bordered token whose segments are each a trigger; the hover fill marks them, no ▾. */
export function CollectionConditionTokenView(props: Readonly<{ token: CollectionConditionToken; testID: string }>): ReactElement {
  const statics = useContext(TokenRemoveContext);
  return statics === null ? <EditableToken {...props} /> : <StaticToken {...props} statics={statics} />;
}

function StaticToken(props: Readonly<{ token: CollectionConditionToken; testID: string;
  statics: Readonly<{ onRemove: (rowId: string) => void; removeLabel: (field: string) => string }> }>): ReactElement {
  const theme = usePluginTheme();
  const palette = useOptionalHappierUiPalette(theme) ?? resolveHappierUiPalette(theme);
  const { token, testID, statics } = props;
  const divider = { borderLeftWidth: 1, borderLeftColor: palette.controlBorder };
  return (
    <View testID={testID} style={[tokenStyle, { borderColor: palette.controlBorder, backgroundColor: palette.fieldBackground }]}>
      <StaticSegment words={token.field} tone="secondary" {...(token.icon === undefined ? {} : { icon: token.icon })} />
      {token.operator === '' ? null : <View style={divider}><StaticSegment words={token.operator} tone="muted" /></View>}
      {token.value === '' ? null : <View style={[divider, valueSegmentStyle]}><StaticSegment words={token.value} tone="neutral" middle /></View>}
      {token.removable ? (
        <View style={[divider, keepSizeStyle]}>
          <RemoveSegment testID={`${testID}:remove`} label={statics.removeLabel(token.field)} onPress={() => statics.onRemove(token.rowId)} />
        </View>
      ) : null}
    </View>
  );
}

function RemoveSegment(props: Readonly<{ testID: string; label: string; onPress: () => void }>): ReactElement {
  const theme = usePluginTheme();
  return (
    <HappierPressable testID={props.testID} accessibilityRole="button" accessibilityLabel={props.label} onPress={props.onPress}
      style={(state) => [segmentStyle, removeStyle, state.hovered || state.pressed ? { backgroundColor: theme.colors.control } : null,
        happierFocusRingStyle({ visible: state.focused, color: theme.colors.focus, placement: 'inset' })]}>
      <Icon name="close" size="small" tone="muted" />
    </HappierPressable>
  );
}

function EditableToken(props: Readonly<{ token: CollectionConditionToken; testID: string }>): ReactElement {
  const filter = useTokenFilter();
  const theme = usePluginTheme();
  const palette = useOptionalHappierUiPalette(theme) ?? resolveHappierUiPalette(theme);
  const { token, testID } = props;
  const divider = { borderLeftWidth: 1, borderLeftColor: palette.controlBorder };
  return (
    <View testID={testID} style={[tokenStyle, { borderColor: palette.controlBorder, backgroundColor: palette.fieldBackground }]}>
      {token.whole ? null : <View style={keepSizeStyle}>
        <TokenValues token={token} words={token.field} tone="secondary" withGlyph testID={`${testID}:field`} />
      </View>}
      {token.whole ? null : <View style={[divider, keepSizeStyle]}><TokenOperator token={token} testID={`${testID}:operator`} /></View>}
      <View style={token.whole ? valueSegmentStyle : [divider, valueSegmentStyle]}>
        <TokenValues token={token} words={token.whole ? token.field : token.value} tone="neutral" middle withGlyph={token.whole} testID={`${testID}:value`} />
      </View>
      {token.removable ? (
        <View style={[divider, keepSizeStyle]}>
          <RemoveSegment testID={`${testID}:remove`} label={filter.labels.remove(token.field)}
            onPress={() => filter.onChange({ type: 'remove', rowId: token.rowId })} />
        </View>
      ) : null}
    </View>
  );
}

const segmentStyle = { minHeight: 26, justifyContent: 'center' } as const;
const removeStyle = { paddingHorizontal: 6, alignItems: 'center' } as const;
const staticSegmentStyle = { flexDirection: 'row', alignItems: 'center', gap: 4 } as const;
// A token narrower than its words gives way in its value alone: the property, operator and × keep their size, so
// every token stays whole with its × inside it (delta 29: a long Machine name pushed the × past the rail's edge).
const tokenStyle = {
  flexDirection: 'row', alignItems: 'stretch', overflow: 'hidden', borderWidth: 1, borderRadius: HAPPIER_RADIUS_V1.sm, maxWidth: '100%',
  flexShrink: 1, minWidth: 0,
} as const;
const valueSegmentStyle = { flexShrink: 1, minWidth: 0 } as const;
const keepSizeStyle = { flexShrink: 0 } as const;
const staticWordsStyle = { flexShrink: 1, minWidth: 0 } as const;
