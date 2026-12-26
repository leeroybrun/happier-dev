import * as React from 'react';
import { HappierCollectionRestingRowsContext, useHappierThemeSurfaceOverridesEnabled } from '@happier-dev/plugin-ui/presentation';
import { themeSurfaceStyles } from '@/theme/css/themeSurfaceStyles';
import { resolveSelectionListPaint } from './selectionListPaint';
import { SelectionListThemeSurfaceContext } from './SelectionListThemeSurfaceContext';
import {
    Platform,
    type LayoutChangeEvent,
    TextInput as RNTextInput,
    View,
    useWindowDimensions,
    type StyleProp,
    type ViewStyle,
} from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { PoliteAccessibilityStatus } from '@/components/ui/accessibility/PoliteAccessibilityStatus';
import { resolveItemGroupColumnCountForWidth } from '@/components/ui/lists/itemGroupColumnLayout';
import { SlideTransitionSwitch } from '@/components/ui/motion/SlideTransitionSwitch';
import { useReducedMotionPreference } from '@/hooks/ui/useReducedMotionPreference';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import { t } from '@/text';
import { useDeviceType } from '@/utils/platform/responsive';

import { SelectionListAnimatedHeight } from './SelectionListAnimatedHeight';
import { SelectionListBody } from './SelectionListBody';
import { SelectionListFooter } from './SelectionListFooter';
import { SelectionListInputAttentionContext } from './SelectionListInputAttentionContext';
import { SelectionListPointerFocusContext } from './SelectionListPointerFocusContext';
import { SelectionListExplicitRowFocusContext, SelectionListHostsRowControlsContext, SelectionListLabelHighlightQueryContext } from './SelectionListOptionStateContext';
import { SelectionListRosterContext } from './SelectionListOptionPresentationContext';
import { SelectionListOptionTabBehaviorContext } from './SelectionListOptionTabBehaviorContext';
import { createSelectionListKeyPressHandler } from './SelectionListKeyboardInput';
import { SelectionListMeasureHost } from './SelectionListMeasureHost';
import { synthesizeSelectionListRenderPlan, type SectionRenderPlan } from './SelectionListRenderPlan';
import { useSelectionListSectionDisclosures } from './selectionListSectionDisclosure';
import { activateSelectionListRow } from './SelectionListRowActivation';
import { handleSelectionListRowControlKey, readSelectionListCellOptionId, resolveSelectionListRowControlCell, selectionListRowButtonDomId } from './selectionListRowControlKeys';
import { SelectionListSearchHeader } from './SelectionListSearchHeader';
import { resolveSelectionListA11yPattern } from './buildSelectionListOptionA11yProps';
import {
    resolveSelectionListListboxDomId,
    resolveSelectionListOptionDomId,
} from './resolveSelectionListOptionDomId';
import {
    buildSelectionListGridGeometry,
    resolveSelectionListGridArrowTarget,
    type SelectionListGridGeometry,
    type SelectionListSectionGrid,
} from './selectionListGridGeometry';
import { SELECTION_LIST_TILE_COLUMNS } from './_constants';
import { selectionListTestId } from './_shared';
import type {
    SelectionListDynamicSection,
    SelectionListFilter,
    SelectionListKeyboardHint,
    SelectionListOption,
    SelectionListProps,
    SelectionListSectionDescriptor,
    SelectionListStep,
} from './_types';
import { useSelectionListAutocomplete } from './useSelectionListAutocomplete';
import {
    useSelectionListDynamicSections,
    type DynamicSectionState,
} from './useSelectionListDynamicSections';
import {
    isCmdOrCtrl,
    useSelectionListKeyboardNav,
    useSelectionListRovingFocus,
    type SelectionListArrowKey,
} from './useSelectionListKeyboardNav';
import { useSelectionListMeasuredPopoverHeight } from './useSelectionListMeasuredPopoverHeight';
import { useSelectionListStepStack } from './useSelectionListStepStack';
import { useHardwareKeyboard } from './useHardwareKeyboard';
import { ListPresentationProvider } from '@/components/ui/lists/listPresentation';
import { HAPPIER_PAGE_METRICS, isHappierFocusVisible, isHappierPageRowNarrow } from '@happier-dev/plugin-ui/presentation';
import { usePageContentBackgroundColor } from '@/components/ui/lists/usePageContentBackgroundColor';
import { SelectionListFilterChips } from './SelectionListFilterChips';
import { SelectionListPageTextEdgeContext } from './SelectionListPageTextEdgeContext';
import { SelectionListDetailPaneContext } from './SelectionListDetailPaneContext';
import { renderSelectionListAccessory } from './renderSelectionListAccessory';
import { useContainingGlassSurfaceGroup } from '@/components/ui/glass/GlassSurface';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import type { CurrentUiContextCommandInvocation, CurrentUiContextLocalCommand } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';
import { SelectionListActivationCommandContext, SelectionListCommandHost, type SelectionListCommandInvoke } from './SelectionListCommandHost';
import { isJsonObject } from '@happier-dev/protocol/json/strictJsonValue';

const EMPTY_FILTERS: ReadonlyArray<SelectionListFilter> = Object.freeze([]);
const EMPTY_AUTOCOMPLETE_MAP: ReadonlyMap<string, string> = new Map();

const stylesheet = StyleSheet.create((theme) => ({
    // Filter chips, then the consumer's own trailing controls, inside the search field's suffix slot.
    inputSuffixWithFilters: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space.s8,
        // Measured at its natural width: the field gives way, and when it would drop under its
        // minimum the chips move to their own row instead of clipping the controls.
        flexShrink: 0,
    },
    // On a narrow field only the search's scope chip stays beside it, and gives way (ellipsizing) before the field does.
    inputSuffixWithScopeFilter: {
        flexShrink: 1,
        minWidth: 0,
    },
    // The band's line closes the whole search region (field, its chips, its scope bar) off from the results;
    // it never runs under the field itself, between the field and its own controls.
    searchFieldWithoutDivider: { borderBottomWidth: 0 },
    searchRegionDivider: {
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border.default,
    },
    container: {
        backgroundColor: theme.colors.surface.base,
        flexDirection: 'column',
        // A host that bounds the list (a card modal on a short viewport) gets the rows scrolling inside
        // the remaining height instead of clipped; an unbounded host never shrinks it.
        flexShrink: 1,
        minHeight: 0,
    },
    bareSurface: { backgroundColor: 'transparent' },
    /** `field`: the bordered field and the control beside it on the rows' edge, its accessory row beneath, above the rows. */
    fieldZone: {
        gap: theme.space.s8,
        paddingHorizontal: theme.space.s16,
        paddingBottom: theme.space.s8,
    },
    fieldRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space.s8 },
    /** Tiles stand on the list's own edge (no row inset), so the field over them does too. */
    fieldZoneOnTiles: { paddingHorizontal: 0 },
    fieldSearchField: { flex: 1, minWidth: 0, marginBottom: 0 },
    /** The search as a bordered field on the rows' edge (`inputPlacement: 'field'`), rather than a band across its top. */
    bodySearchField: {
        borderWidth: 1,
        borderColor: theme.colors.border.default,
        borderRadius: 12,
        paddingHorizontal: theme.space.s10,
        paddingVertical: theme.space.s6,
        marginBottom: theme.space.s8,
        backgroundColor: 'transparent',
    },
    contentWithDetail: { flexDirection: 'row', flex: 1, minHeight: 0 },
    contentBesideDetail: { flex: 1, minWidth: 0, minHeight: 0 },
    // The detail column reads as part of the same surface: a hairline, never a second card.
    detailPane: {
        flexShrink: 0,
        minHeight: 0,
        borderLeftWidth: StyleSheet.hairlineWidth,
        borderLeftColor: theme.colors.border.default,
    },
    containerFill: {
        flex: 1,
        minHeight: 0,
    },
    content: {
        // RUX-1 Issue 7: the content zone (body + cross-slide) MUST be the
        // flex grower of the column so the persistent footer below it stays
        // pinned to the bottom of the popover regardless of how tall the
        // body's contents grow. Without `flex: 1` and `minHeight: 0`, a
        // body that exceeds maxHeight pushes the footer off-screen and
        // forces the user to scroll to the very bottom of the list to see
        // the keyboard hints.
        flexDirection: 'column',
        flex: 1,
        minHeight: 0,
    },
    contentSized: {
        flexDirection: 'column',
        flexGrow: 0,
        flexShrink: 1,
        flexBasis: 'auto',
        minHeight: 0,
    },
    contentSizedAnimatedHeight: {
        flex: 0,
        flexGrow: 0,
        flexShrink: 1,
        flexBasis: 'auto',
    },
}));

/**
 * A body measurement together with the step it was taken for. The step tag is
 * what makes a single measurement safe to share: a height read for the step
 * being replaced says nothing about the step replacing it.
 */
type MeasuredStepBodyHeight = Readonly<{ stepId: string; height: number }>;
type SelectionListStatusAnnouncement = Readonly<{
    transitionKey: string;
    message: string;
}>;

const IS_WEB = Platform.OS === 'web';
const STABILIZED_HEIGHT_SHRINK_DELAY_MS = 180;
/** Section id for the synthetic, filter-bypassing `buildInputRow` row. */
const SELECTION_LIST_INPUT_ROW_SECTION_ID = 'selection-list:input-row';
/** The "No machines match" line a search shows above the sections it keeps whole (`whileSearching: 'keep'`). */
const SELECTION_LIST_NO_MATCH_SECTION_ID = 'selection-list:no-match';

function stepContainsExpandedContent(
    step: SelectionListStep,
    visited: Set<SelectionListStep> = new Set(),
): boolean {
    if (visited.has(step)) return false;
    visited.add(step);
    for (const section of step.sections) {
        if (section.kind !== 'static') continue;
        for (const option of section.options) {
            if (option.expandedContent !== undefined) return true;
            if (option.openStep && stepContainsExpandedContent(option.openStep, visited)) return true;
        }
    }
    return false;
}

function buildSelectionListStatusAnnouncement(
    sections: ReadonlyArray<SelectionListSectionDescriptor>,
    states: ReadonlyMap<string, DynamicSectionState>,
    renderPlan: ReadonlyArray<SectionRenderPlan>,
): SelectionListStatusAnnouncement | null {
    const signatures: string[] = [];
    const displayedSectionById = new Map(renderPlan.map((section) => [section.id, section]));
    let nextAnnouncement: string | null = null;
    let loadingAnnouncement: string | null = null;
    let statusHintAnnouncement: string | null = null;
    // A search that matched nothing is said first; a browse-only section the search left out says nothing.
    const noMatch = displayedSectionById.get(SELECTION_LIST_NO_MATCH_SECTION_ID)?.resultHint;
    if (noMatch) {
        signatures.push(`${SELECTION_LIST_NO_MATCH_SECTION_ID}\u0000static\u0000\u0000${noMatch}`);
        statusHintAnnouncement = noMatch;
    }

    for (const section of sections) {
        const displayedSection = displayedSectionById.get(section.id);
        if (section.kind === 'static') {
            if (!displayedSection && section.whileSearching === 'hide') continue;
            const resultHint = displayedSection?.resultHint ?? section.resultHint;
            if (!resultHint) continue;
            const title = section.title?.trim() ?? '';
            signatures.push(`${section.id}\u0000static\u0000${title}\u0000${resultHint}`);
            statusHintAnnouncement ??= title.length > 0 ? `${title} · ${resultHint}` : resultHint;
            continue;
        }
        const state = states.get(section.id);
        if (!state) continue;
        const displayedResultCount = displayedSection?.options.length ?? 0;
        const title = section.title?.trim() ?? '';
        signatures.push(`${section.id}\u0000${title}\u0000${state.seed ?? ''}\u0000${state.status}\u0000${displayedResultCount}\u0000${state.emptyHint ?? ''}\u0000${state.notFoundHint ?? ''}\u0000${state.resultHint ?? ''}`);
        if (displayedSection?.dynamicState === 'loading' || state.status === 'loading') {
            const hint = displayedSection?.hint ?? t('common.loading');
            loadingAnnouncement ??= title.length > 0 ? `${title} · ${hint}` : hint;
        } else if (state.status === 'success') {
            // A section without a name can't be told apart from the whole list, so its line counts every match.
            const matchCount = title.length > 0
                ? displayedResultCount
                : renderPlan.reduce((count, plan) => count + plan.options.length, 0);
            const resultStatus = title.length > 0
                ? matchCount === 0 ? `${title} · ${t('selectionList.emptyMatch')}` : `${matchCount} · ${title}`
                : matchCount === 0 ? t('selectionList.emptyMatch') : t('memoryContext.memory.resultCount', { count: matchCount });
            const emptyHint = displayedResultCount === 0
                ? state.emptyHint ?? state.notFoundHint
                : undefined;
            nextAnnouncement = emptyHint !== undefined
                ? title.length > 0 ? `${title} · ${emptyHint}` : emptyHint
                : state.resultHint
                    ? `${resultStatus} · ${state.resultHint}`
                    : resultStatus;
        }
        // Errors remain section-local. Their existing calm inline alert is
        // the one announcement source for that failure.
    }

    // Directory snapshots carry pending work as a static resultHint. Both
    // that hint and dynamic loading outrank a sibling's empty answer. Derive
    // the text and transition together so no committed frame retains old text.
    const message = loadingAnnouncement ?? statusHintAnnouncement ?? nextAnnouncement;
    return message === null ? null : { transitionKey: signatures.join('\u0001'), message };
}

/**
 * FR4-2: option-bearing sections contribute focusable rows. Sections in
 * stale-while-revalidate state (`dynamicState: 'loading' | 'error'` with
 * `options.length > 0`) surface prior successful options as real interactive
 * rows in the body (see `SelectionListBody` loading/error branches). They MUST
 * therefore be reachable via Arrow / Enter and via `aria-activedescendant` —
 * otherwise keyboard + screen-reader users lose access to rows that pointer
 * users can still tap. Pure non-interactive sections (skeleton-only loading,
 * error without stale, `empty`, `notFound`) stay excluded.
 *
 * Module-level so the nav array, the option lookup, and the grid geometry all
 * read ONE definition of "focusable" — a disagreement between them would
 * silently misalign nav indexes with layout cells.
 */
function isFocusableSectionPlan(sectionPlan: SectionRenderPlan): boolean {
    if (sectionPlan.dynamicState === undefined) return true;
    if (sectionPlan.dynamicState === 'loading' || sectionPlan.dynamicState === 'error') {
        return sectionPlan.options.length > 0;
    }
    return false;
}

/**
 * Whether a section's OPTIONS reach the screen at all. Distinct from
 * `isFocusableSectionPlan`: `empty` / `notFound` sections render a hint row in
 * place of their options, so they contribute no grid cells.
 */
function sectionPlanRendersOptions(sectionPlan: SectionRenderPlan): boolean {
    return sectionPlan.dynamicState === undefined
        || sectionPlan.dynamicState === 'loading'
        || sectionPlan.dynamicState === 'error';
}

function SelectionListCustomContent({ children }: Readonly<{ children: React.ReactNode }>) {
    const phone = useDeviceType() === 'phone';
    const restingRows = React.useContext(HappierCollectionRestingRowsContext);
    return (
        <HappierCollectionRestingRowsContext.Provider value={phone && restingRows === 'air' ? 'air-page' : restingRows}>
            {children}
        </HappierCollectionRestingRowsContext.Provider>
    );
}

/**
 * SelectionList — top-level orchestrator with three-zone composition:
 *  - Zone 1: persistent `SelectionListSearchHeader` (outside the cross-slide)
 *  - Zone 2: step body wrapped in `SlideTransitionSwitch` (Lane L's discrete adapter)
 *  - Zone 3: persistent `SelectionListFooter` (outside the cross-slide)
 *
 * Owns:
 *  - the step stack (`useSelectionListStepStack`)
 *  - the input value
 *  - the keyboard nav (`useSelectionListKeyboardNav`) and Escape routing
 *  - keyboard-hints visibility (`useHasHardwareKeyboard` default)
 *
 * Does NOT own:
 *  - animation choreography (delegated to `SlideTransitionSwitch`)
 *  - the leading-slot search↔back swap (owned by `SelectionListSearchHeader`)
 *  - per-row press behaviour (owned by `Item`)
 *  - render-plan synthesis (`synthesizeSelectionListRenderPlan` in
 *    `SelectionListRenderPlan.ts`)
 *  - body rendering (`SelectionListBody` in `SelectionListBody.tsx`)
 *  - per-row activation (`activateSelectionListRow` in
 *    `SelectionListRowActivation.ts`)
 *  - per-event key dispatch (`createSelectionListKeyPressHandler` in
 *    `SelectionListKeyboardInput.ts`)
 *
 * R14 split this orchestrator from a 1042-line monolith into ~300 lines of
 * pure composition. The body, the render-plan synthesizer, the row-activation
 * contract, and the key-press dispatch all live in adjacent modules with their
 * own unit tests.
 */
export function SelectionList(props: SelectionListProps): React.ReactElement {
    const selection = props.selection ?? {
        kind: 'single' as const,
        selectedId: props.selectedOptionId ?? null,
    };
    const hostsRowControls = selection.kind === 'multiple' && props.optionsHostInlineControls === true;
    // An invalid configuration fails before any hook runs, so the contract error is the one reported. Rows that are
    // toggled may open content of their own only in the grid a list declares for it.
    if (
        selection.kind === 'multiple' && !hostsRowControls
        && (
            stepContainsExpandedContent(props.rootStep)
            || (props.syncActiveStep != null && stepContainsExpandedContent(props.syncActiveStep))
        )
    ) {
        throw new Error('SelectionList multiple selection cannot be combined with expandedContent');
    }
    const onSelect = useEventCallback(props.onSelect);
    const themeSurfaceEnabled = useHappierThemeSurfaceOverridesEnabled();
    const containingSurface = useContainingGlassSurfaceGroup();
    const surface = props.surface ?? (containingSurface === 'floating' ? 'none' : 'base');
    // A list on a page takes the page's material (glass when glass is on), from the same owner as `ItemList`.
    const { theme } = useUnistyles();
    const pageBackground = usePageContentBackgroundColor(theme.colors.surface.base);
    const surfaceBackground = surface === 'none' ? null : { backgroundColor: resolveSelectionListPaint(theme, 'root', 'default', pageBackground).background.color };
    const selectedOptionId = selection.kind === 'single' ? selection.selectedId : null;
    const multipleSelectedIds = selection.kind === 'multiple' ? selection.selectedIds : null;
    const selectedOptionIds = React.useMemo<ReadonlySet<string>>(
        () => multipleSelectedIds ?? (selectedOptionId == null ? new Set() : new Set([selectedOptionId])),
        [multipleSelectedIds, selectedOptionId],
    );
    const styles = stylesheet;

    const stack = useSelectionListStepStack(props.rootStep);

    // Phase 1A — rootStep prop-change resync. The step stack reducer initializes
    // from the FIRST `rootStep` and never re-reads the prop, so a parent that
    // swaps `rootStep` after mount would see the orchestrator stuck on the old
    // root. Hand every new root to the stack, which decides whether it is a
    // refresh of the open step tree (same root id) or a different destination
    // (drain the stack).
    //
    // Dispatched DURING RENDER, not from an effect. React discards this render
    // pass and re-runs the component with the new stack before committing, so
    // the body never paints the outgoing root. From an effect it did: a
    // consumer that rebuilds `rootStep` from its own selection (the model
    // picker rebuilds every option when the selected model changes) passes the
    // new `selectedOptionId` in the SAME render, so the list committed one
    // frame applying the new selection to the previous root's options — the
    // selected row's `expandedContent` belonged to a row that was no longer
    // selected, so the inline controls rendered nowhere and the whole list
    // collapsed by the panel's height and sprang back on the next commit.
    // That was the visible "jiggle" on every model change.
    const lastRootStepRef = React.useRef<SelectionListStep>(props.rootStep);
    if (lastRootStepRef.current !== props.rootStep) {
        lastRootStepRef.current = props.rootStep;
        stack.adoptRootStep(props.rootStep);
    }
    // Phase 1A — consumer-owned active-step mirror. A route-sized consumer that
    // keeps its own notion of the active step (e.g. an Event choice feeding a
    // pushed destination step) republishes that step's latest content here:
    // a mounted same-id entry is refreshed in place exactly like an adopted
    // root, `null` pops back to the root, and an unmounted id pushes. This is
    // how hydration and pagination keep flowing into an imperatively pushed
    // step. Declarative children refresh with their root. Dispatched during render for
    // the same reason as `adoptRootStep` above. `undefined` means the prop is
    // absent and the list stays fully uncontrolled.
    const lastSyncedActiveStepRef = React.useRef<SelectionListStep | null | undefined>(undefined);
    if (
        props.syncActiveStep !== undefined
        && lastSyncedActiveStepRef.current !== props.syncActiveStep
    ) {
        lastSyncedActiveStepRef.current = props.syncActiveStep;
        stack.syncActiveStep(props.syncActiveStep);
    }
    const detectedKeyboard = useHardwareKeyboard();
    const detectedReducedMotion = useReducedMotionPreference();
    const keyboardHintsEnabled = props.keyboardHintsEnabled !== false && detectedKeyboard;
    // ↵ is a key: without a hardware keyboard a command row shows no mark at all.
    const rowSelectionMark = props.selectionMark === 'enter' && !keyboardHintsEnabled ? 'none' : props.selectionMark;

    const isInputControlled = props.inputValue !== undefined;
    const commandScope = props.currentUiContextCommandScope;
    const commandInvokeRef = React.useRef<SelectionListCommandInvoke | null>(null);
    const [uncontrolledInputValue, setUncontrolledInputValue] = React.useState<string>(props.initialInputValue ?? '');
    const inputValue = isInputControlled ? (props.inputValue ?? '') : uncontrolledInputValue;
    const setInputValue = React.useCallback(
        (next: string) => {
            if (!isInputControlled) setUncontrolledInputValue(next);
            props.onChangeInputValue?.(next);
        },
        [isInputControlled, props.onChangeInputValue],
    );
    // A person's own press, keystroke, Back or close goes through the list's mounted command so agents and UI
    // share one path, but never waits on whether that command is reachable: with no composition, or another
    // overlay in front (a picker pushed inside an open + menu), the list handles it itself.
    const runUiCommand = React.useCallback((key: string, input: Parameters<SelectionListCommandInvoke>[1], local: () => void) => {
        const invoke = commandInvokeRef.current;
        if (!invoke) { local(); return; }
        void invoke(key, input).then(carried => { if (!carried) local(); });
    }, []);
    const setUiInputValue = React.useCallback((next: string) => {
        if (commandScope) { runUiCommand('search', { value: next }, () => setInputValue(next)); return; }
        setInputValue(next);
    }, [commandScope, runUiCommand, setInputValue]);
    const popUiStep = React.useCallback(() => {
        if (commandScope) { runUiCommand('back', undefined, stack.popStep); return; }
        stack.popStep();
    }, [commandScope, runUiCommand, stack.popStep]);
    const closeUiList = React.useCallback(() => {
        const close = props.onRequestClose;
        if (!close) return;
        if (commandScope) { runUiCommand('close', undefined, () => close()); return; }
        close();
    }, [commandScope, props.onRequestClose, runUiCommand]);

    const currentStep = stack.currentStep;
    // A consumer that mirrors its active step passes pagination for that step. Its mirror (and the
    // pagination with it) follows an internal pop one commit later, through `onActiveStepChange`, so
    // until then the list must not hand that step's cursor to the root: the body latches the
    // virtualized renderer for its step's whole lifetime and would keep a fixed viewport (R88).
    const paginationStepId = props.syncActiveStep === undefined ? undefined : (props.syncActiveStep ?? props.rootStep).id;
    const pagination = paginationStepId === undefined || paginationStepId === currentStep.id ? props.pagination : undefined;
    // Consumer awareness of which step is active. Fired when the mounted step
    // ID changes (mount, push, pop, drain, root adoption to a new id) — never
    // for same-id content refreshes, which are not navigation. The step object
    // is read through a ref so a content refresh that lands between renders is
    // reported with the latest bytes.
    const activeStepRef = React.useRef(currentStep);
    activeStepRef.current = currentStep;
    const onActiveStepChangeRef = React.useRef(props.onActiveStepChange);
    onActiveStepChangeRef.current = props.onActiveStepChange;
    const activeStepId = currentStep.id;
    React.useEffect(() => {
        onActiveStepChangeRef.current?.(activeStepRef.current);
    }, [activeStepId]);
    const virtualizedOptionSource = currentStep.virtualizedOptionSource;
    const virtualizedOptionSourceStateKey = virtualizedOptionSource?.stateKey;
    // Per-step input mode: a pushed step may declare its own `inputMode`
    // (e.g. the worktree "name your worktree" value step) while sibling steps
    // stay in the SelectionList-level mode. Falls back to the prop, then 'search'.
    const inputMode = currentStep.inputMode ?? props.inputMode ?? 'search';
    const inputBehavior = props.inputBehavior;
    const searchInputRef = React.useRef<RNTextInput | null>(null);

    // Input-attention signal: a `requiresInputValue` row (e.g. the worktree
    // "type a name" row while empty) asks to focus + shake the input rather than
    // commit. The nonce drives the header's shake; the focus call summons the
    // cursor so the user can start typing immediately.
    const [inputAttentionNonce, setInputAttentionNonce] = React.useState(0);
    const requestInputAttention = React.useCallback(() => {
        setInputAttentionNonce((current) => current + 1);
        searchInputRef.current?.focus?.();
    }, []);

    // Reset the input when the visible step changes — the placeholder + filter
    // domain are step-specific, so persisting the value across pushes/pops
    // would surface stale text. Skip when controlled (parent owns the value).
    const lastStepIdRef = React.useRef<string>(currentStep.id);
    React.useEffect(() => {
        if (lastStepIdRef.current === currentStep.id) return;
        lastStepIdRef.current = currentStep.id;
        if (!isInputControlled) setUncontrolledInputValue('');
    }, [currentStep.id, isInputControlled]);

    // Filter query is the raw input by default; behavior adapters can map it
    // (e.g. paths surface only the trailing leaf for filtering).
    const filterQuery = React.useMemo(() => {
        if (inputBehavior?.getFilterQueryFromInput) {
            return inputBehavior.getFilterQueryFromInput(inputValue);
        }
        return inputValue;
    }, [inputBehavior, inputValue]);

    // Resolve dynamic sections via the Phase 2.2 hook.
    const dynamicSections = React.useMemo<ReadonlyArray<SelectionListDynamicSection>>(() => {
        const out: SelectionListDynamicSection[] = [];
        for (const section of currentStep.sections) {
            if (section.kind === 'dynamic') {
                const { kind: _kind, ...rest } = section;
                out.push(rest);
            }
        }
        return out;
    }, [currentStep.sections]);

    const dynamicSectionStates = useSelectionListDynamicSections({
        dynamicSections,
        inputValue,
        inputBehavior,
        ...(props.dynamicSectionCache ? { cache: props.dynamicSectionCache } : {}),
    });
    // Resolve sections to render via the pure synthesizer (R14 extraction).
    const buildInputRow = currentStep.buildInputRow;
    // Which collapsible sections are open (`SelectionListSection.collapsible`): owned here, per list.
    const sectionDisclosures = useSelectionListSectionDisclosures();
    const renderPlan = React.useMemo(
        () => {
            const stepQuery = currentStep.disableInputFilter === true ? '' : filterQuery;
            const synthesized = synthesizeSelectionListRenderPlan({
                sections: currentStep.sections,
                inputValue,
                // A value step can opt out of input filtering (`disableInputFilter`)
                // so its fixed rows (e.g. the "Use suggested name" row) stay
                // visible while the user types a custom value rather than being
                // narrowed away as a search query.
                filterQuery: stepQuery,
                dynamicSectionStates,
                searchAcrossSections: currentStep.searchAcrossSections,
                sectionDisclosures,
            });
            // A search that matched nothing still says so above the sections it keeps whole (an actions group), never
            // a list of actions alone that reads as if they were the results.
            const query = stepQuery.trim();
            let keptIds: Set<string> | null = null;
            if (query) {
                for (const section of currentStep.sections) {
                    if (section.kind === 'static' && section.whileSearching === 'keep') {
                        if (!keptIds) keptIds = new Set();
                        keptIds.add(section.id);
                    }
                }
            }
            const base = keptIds && keptIds.size > 0 && synthesized.some(entry => keptIds.has(entry.id))
                && synthesized.every(entry => keptIds.has(entry.id) || (entry.options.length === 0 && entry.dynamicState === undefined))
                ? [{ id: SELECTION_LIST_NO_MATCH_SECTION_ID, options: [],
                    resultHint: currentStep.emptyStateForQuery?.(query).label ?? currentStep.emptyStateLabel ?? t('selectionList.emptyMatch') },
                ...synthesized] satisfies SectionRenderPlan[]
                : synthesized;
            // Combobox-create: a step can synthesize an "act on current input"
            // row (e.g. "Create worktree '<typed>'"). Prepend it as a
            // filter-bypassing section so it always reflects the live input and
            // is the default-focused row; `null` omits it.
            const inputRow = buildInputRow?.(inputValue) ?? null;
            if (!inputRow) return base;
            const inputRowSection: SectionRenderPlan = {
                id: SELECTION_LIST_INPUT_ROW_SECTION_ID,
                options: [inputRow],
            };
            return [inputRowSection, ...base];
        },
        [currentStep.sections, currentStep.disableInputFilter, currentStep.searchAcrossSections, currentStep.emptyStateForQuery, currentStep.emptyStateLabel, buildInputRow, dynamicSectionStates, inputValue, filterQuery, sectionDisclosures],
    );
    if (
        selection.kind === 'multiple' && !hostsRowControls
        && renderPlan.some((section) => section.options.some((option) => option.expandedContent !== undefined))
    ) {
        throw new Error('SelectionList multiple selection cannot be combined with expandedContent');
    }
    const statusAnnouncement = React.useMemo(
        () => buildSelectionListStatusAnnouncement(
            currentStep.sections,
            dynamicSectionStates,
            renderPlan,
        ),
        [currentStep.sections, dynamicSectionStates, renderPlan],
    );

    // FR4-2 — see `isFocusableSectionPlan` above for why stale option-bearing
    // sections still contribute focusable rows. Build the visible id list and
    // O(1) lookup tables in one pass so focus, hover, and activation never
    // re-scan every section on each keystroke or arrow move.
    const optionIndex = React.useMemo(() => {
        const ids: string[] = [];
        const visibleIndexById = new Map<string, number>();
        const optionById = new Map<string, SelectionListOption>();
        const sectionIdByOptionId = new Map<string, string>();
        if (!virtualizedOptionSource) {
            for (const sectionPlan of renderPlan) {
                if (!isFocusableSectionPlan(sectionPlan)) continue;
                for (const option of sectionPlan.options) {
                    if (!optionById.has(option.id)) {
                        optionById.set(option.id, option);
                        sectionIdByOptionId.set(option.id, sectionPlan.id);
                    }
                    if (option.disabled === true) continue;
                    if (!visibleIndexById.has(option.id)) visibleIndexById.set(option.id, ids.length);
                    ids.push(option.id);
                }
            }
        }
        return { ids, visibleIndexById, optionById, sectionIdByOptionId };
    }, [renderPlan, virtualizedOptionSource]);
    const flatVisibleOptionIds = optionIndex.ids;

    const findOptionById = React.useCallback(
        (optionId: string): SelectionListOption | undefined => {
            if (virtualizedOptionSource) {
                const optionIndexValue = virtualizedOptionSource.findOptionIndexById(optionId);
                return optionIndexValue >= 0
                    ? virtualizedOptionSource.getOption(optionIndexValue)
                    : undefined;
            }
            return optionIndex.optionById.get(optionId);
        },
        [optionIndex, virtualizedOptionSource],
    );

    const handleActivate = React.useCallback(
        (optionId: string, context?: ActionExecutorContext, invocation?: CurrentUiContextCommandInvocation) => {
            const option = findOptionById(optionId);
            if (!option) return false;
            return activateSelectionListRow({
                context,
                invocation,
                option,
                onSelect,
                onPushStep: stack.pushStep,
                onRequiresInput: requestInputAttention,
            });
        },
        [findOptionById, stack.pushStep, onSelect, requestInputAttention],
    );
    const handleUiActivate = React.useCallback((optionId: string) => {
        if (commandScope) { runUiCommand('activate', { id: optionId }, () => { handleActivate(optionId); }); return; }
        handleActivate(optionId);
    }, [commandScope, handleActivate, runUiCommand]);

    const onCommandSelect = props.onCommandSelect;
    const handleCommandActivate = React.useMemo(() => (onCommandSelect ? (optionId: string) => {
        const option = findOptionById(optionId);
        if (!option) return;
        activateSelectionListRow({
            option,
            onSelect: onCommandSelect,
            onPushStep: stack.pushStep,
            onRequiresInput: requestInputAttention,
        });
    } : undefined), [findOptionById, onCommandSelect, requestInputAttention, stack.pushStep]);

    const onAlternateSelect = props.onAlternateSelect;
    const handleAlternateActivate = React.useMemo(() => (onAlternateSelect ? (optionId: string) => {
        const option = findOptionById(optionId);
        if (!option) return;
        activateSelectionListRow({
            option,
            onSelect: onAlternateSelect,
            onPushStep: stack.pushStep,
            onRequiresInput: requestInputAttention,
        });
    } : undefined), [findOptionById, onAlternateSelect, requestInputAttention, stack.pushStep]);

    const handleClearInput = React.useCallback(() => {
        setUiInputValue('');
    }, [setUiInputValue]);

    // Default keyboard focus. A step can compute it from the live input
    // (`resolveDefaultFocusedOptionId`) — e.g. the worktree name step focuses the
    // "Use suggested name" row while empty, then the live "Create …" row once the
    // user types — falling back to the selected option (the first selected row of a multiple selection),
    // then the first row. Starting anywhere else would tint a second row beside the selected one.
    const preferredFocusedOptionId = React.useMemo(() => {
        const fromStep = currentStep.resolveDefaultFocusedOptionId?.(inputValue);
        if (fromStep !== undefined && fromStep !== null) return fromStep;
        if (multipleSelectedIds === null) return selectedOptionId;
        return flatVisibleOptionIds.find((optionId) => multipleSelectedIds.has(optionId)) ?? null;
    }, [currentStep, flatVisibleOptionIds, inputValue, multipleSelectedIds, selectedOptionId]);

    // RV-1 (routing-2): the search header is omitted entirely when the
    // consumer's `rootStep` declares no `inputPlaceholder` (the documented
    // "omit to disable input" contract per `_types.ts`) AND no `inputBehavior`
    // adapter (path / value-mode adapters own backspace/walk-up semantics on
    // the input row) AND `inputMode !== 'value'` (the input IS the candidate
    // value, e.g. the path picker's value-mode where Enter commits the raw
    // input). When omitted the SelectionList degrades to a plain section list
    // — used by simple-mode pickers (session mode, transcript storage,
    // recipient, delivery, Windows launch mode, etc.).
    //
    // Gate on `rootStep.inputPlaceholder` (consumer-level intent) rather than
    // `currentStep.inputPlaceholder` so the header stays stable across step
    // pushes — a sub-step that omits the placeholder must NOT cause the
    // header to vanish mid-flow.
    const showSearchHeader =
        props.rootStep.inputPlaceholder !== undefined
        || inputBehavior !== undefined
        || inputMode === 'value';

    // With an empty search, focus is seeded only on a row the open step starts on: the preferred one when the step lists
    // it, else the first row. If that row cannot be used, seeding the next usable one would let Enter pick a row far below
    // the fold (the Machine picker's presets). A list without a search field keeps its seed: that row is its only Tab stop.
    const opensOnUsableRow = React.useMemo(() => {
        if (virtualizedOptionSource) {
            const preferredIndex = preferredFocusedOptionId === null ? -1 : virtualizedOptionSource.findOptionIndexById(preferredFocusedOptionId);
            return preferredIndex < 0
                ? virtualizedOptionSource.getFirstFocusableOptionIndex() === 0
                : virtualizedOptionSource.isFocusableOptionIndex(preferredIndex);
        }
        const optionId = preferredFocusedOptionId !== null && optionIndex.optionById.has(preferredFocusedOptionId)
            ? preferredFocusedOptionId : optionIndex.optionById.keys().next().value;
        return optionId !== undefined && optionIndex.visibleIndexById.has(optionId);
    }, [optionIndex, preferredFocusedOptionId, virtualizedOptionSource, virtualizedOptionSourceStateKey]);

    // Roving row focus, owned ONCE (see `useSelectionListRovingFocus`). It is
    // resolved HERE — before autocomplete — because the ghost suffix is a
    // function of the focused row, while the key dispatcher that consumes the
    // ghost only reads it at event time. Mirroring the focused id back through
    // an effect (the previous shape) cost two extra commits per focus change
    // and published one stale frame before settling.
    const focus = useSelectionListRovingFocus({
        flatVisibleOptionIds,
        ...(virtualizedOptionSource === undefined ? {} : { virtualizedOptionSource }),
        preferredFocusedOptionId,
        autoFocusFirstOption: showSearchHeader && inputValue === '' && !opensOnUsableRow ? false : currentStep.autoFocusFirstOption,
        togglesInPlace: selection.kind === 'multiple',
        inputValue,
        inputMode,
    });
    const focusedOptionId = focus.focusedOptionId;
    const highlightedOptionRef = React.useRef<SelectionListOption | undefined>(undefined);
    highlightedOptionRef.current = focusedOptionId === null ? undefined : findOptionById(focusedOptionId);
    React.useEffect(() => {
        if (focus.hasExplicitRowFocus) highlightedOptionRef.current?.onHighlight?.();
    }, [currentStep.id, focus.hasExplicitRowFocus, focusedOptionId]);

    // One highlighted row: the row under the pointer takes the roving focus, so the list never paints a
    // hover row beside a keyboard row. Only a real pointer movement does it: rows sliding under a resting
    // pointer (the list scrolling to the keyboard's row) fire hover-in too, and must not steal the focus
    // back, so a hover-in waits for the next mouse move. The list does not scroll to a pointer-focused row
    // (it would slide away from under the pointer); the next key press scrolls to the keyboard's row again.
    const pointerFocusedOptionIdRef = React.useRef<string | null>(null);
    const scrollFollowOptionIdRef = React.useRef<string | null>(null);
    const pointerMovedRef = React.useRef(false);
    const pointerHoveredOptionIdRef = React.useRef<string | null>(null);
    // Typing aims the visible cursor at the search result without granting the separate
    // Arrow-only row intent that lets Tab activate it.
    const [searchCursorStepId, setSearchCursorStepId] = React.useState<string | null>(null);
    const handleSearchInputChange = React.useCallback((next: string) => {
        pointerFocusedOptionIdRef.current = null;
        pointerMovedRef.current = false;
        if (inputMode === 'search') setSearchCursorStepId(currentStep.id);
        setUiInputValue(next);
    }, [currentStep.id, inputMode, setUiInputValue]);
    // Pointer events consume the current list; they do not publish a new context value per key/focus.
    const pointerFocusInputsRef = React.useRef({ focus, visibleIndexById: optionIndex.visibleIndexById, virtualizedOptionSource });
    pointerFocusInputsRef.current = { focus, visibleIndexById: optionIndex.visibleIndexById, virtualizedOptionSource };
    // The one place an option id becomes a focus index, for a static plan and a direct virtualized source alike.
    const findFocusableOptionIndex = React.useCallback((optionId: string): number => {
        const { visibleIndexById, virtualizedOptionSource } = pointerFocusInputsRef.current;
        return virtualizedOptionSource
            ? virtualizedOptionSource.findOptionIndexById(optionId)
            : (visibleIndexById.get(optionId) ?? -1);
    }, []);
    const applyPointerFocus = React.useCallback((optionId: string) => {
        const { focus } = pointerFocusInputsRef.current;
        if (optionId === focus.focusedOptionId) return;
        const index = findFocusableOptionIndex(optionId);
        if (index < 0) return;
        pointerFocusedOptionIdRef.current = optionId;
        focus.setFocusedIndex(index);
    }, [findFocusableOptionIndex]);
    const focusOptionFromPointer = React.useCallback((optionId: string | null) => {
        pointerHoveredOptionIdRef.current = optionId;
        if (optionId !== null && pointerMovedRef.current) applyPointerFocus(optionId);
        // A cursor the pointer put there leaves with the pointer, like a hover; the keyboard resumes from its row.
        if (optionId === null) {
            setSearchCursorStepId(null);
            const { focus } = pointerFocusInputsRef.current;
            if (focus.hasExplicitRowFocus && focus.focusedOptionId === pointerFocusedOptionIdRef.current) focus.clearExplicitRowFocus();
        }
    }, [applyPointerFocus]);
    const handlePointerMove = React.useCallback(() => {
        pointerMovedRef.current = true;
        const hovered = pointerHoveredOptionIdRef.current;
        if (hovered !== null) applyPointerFocus(hovered);
    }, [applyPointerFocus]);
    if (focusedOptionId === null || focusedOptionId !== pointerFocusedOptionIdRef.current) {
        scrollFollowOptionIdRef.current = focusedOptionId;
    }
    const bodyScrollTargetOptionId = props.activeScrollOptionId
        ?? scrollFollowOptionIdRef.current
        ?? selectedOptionId;

    // Phase 2.3 autocomplete + Phase 2.5 advanced keyboard nav.
    const dynamicSectionIds = React.useMemo(() => new Set(dynamicSections.map((s) => s.id)), [dynamicSections]);

    const focusedOption = React.useMemo(
        () => {
            if (virtualizedOptionSource) {
                return virtualizedOptionSource.isFocusableOptionIndex(focus.focusedIndex)
                    ? virtualizedOptionSource.getOption(focus.focusedIndex)
                    : null;
            }
            return focusedOptionId ? findOptionById(focusedOptionId) ?? null : null;
        },
        [
            virtualizedOptionSource,
            virtualizedOptionSourceStateKey,
            focus.focusedIndex,
            focusedOptionId,
            findOptionById,
        ],
    );
    const focusedOptionSectionId = virtualizedOptionSource || !focusedOptionId
        ? null
        : (optionIndex.sectionIdByOptionId.get(focusedOptionId) ?? null);
    const isFocusedOptionInDynamicSection = focusedOptionSectionId
        ? dynamicSectionIds.has(focusedOptionSectionId)
        : false;

    const [caretAtEnd, setCaretAtEnd] = React.useState<boolean>(true);
    const [isComposing, setIsComposing] = React.useState<boolean>(false);

    const autocomplete = useSelectionListAutocomplete({
        inputValue,
        focusedOption,
        isFocusedOptionInDynamicSection,
        shouldSuppress: inputBehavior?.shouldSuppressAutocomplete,
        isComposing,
    });

    const autocompleteValueByOptionId = React.useMemo<ReadonlyMap<string, string>>(() => {
        if (dynamicSectionIds.size === 0) return EMPTY_AUTOCOMPLETE_MAP;
        const values = new Map<string, string>();
        for (const sectionPlan of renderPlan) {
            if (!isFocusableSectionPlan(sectionPlan)) continue;
            if (!dynamicSectionIds.has(sectionPlan.id)) continue;
            for (const option of sectionPlan.options) {
                if (option.disabled === true) continue;
                if (option.autocompleteValue !== undefined) {
                    values.set(option.id, option.autocompleteValue);
                }
            }
        }
        return values;
    }, [renderPlan, dynamicSectionIds]);

    const handleAcceptAutocomplete = React.useCallback(() => {
        if (autocomplete.ghostSuffix.length > 0) {
            setUiInputValue(autocomplete.nextInputValue);
        }
    }, [autocomplete.ghostSuffix, autocomplete.nextInputValue, setUiInputValue]);

    const handleAcceptFocusedAutocomplete = React.useCallback((optionId: string): boolean => {
        const nextValue = autocompleteValueByOptionId.get(optionId);
        if (nextValue === undefined) return false;
        setUiInputValue(nextValue);
        return true;
    }, [autocompleteValueByOptionId, setUiInputValue]);

    // Prefer the active step's commit handler (a pushed value step carries its
    // own closure — e.g. the base ref it was opened for); fall back to the
    // SelectionList-level prop for single-instance value-mode consumers.
    const stepCommitInputValue = currentStep.onCommitInputValue;
    const handleCommitInputValue = React.useCallback(() => {
        if (stepCommitInputValue) {
            // A per-step value commit (e.g. the worktree "name" step) is a
            // terminal selection like activating a row, so close the popover.
            // Without this the popover stays open, the consumer rebuilds
            // `rootStep`, and the step stack resets back to the root step.
            // Prop-level value-mode consumers (e.g. the path picker) keep their
            // own close semantics and are unaffected.
            stepCommitInputValue(inputValue);
            props.onRequestClose?.();
            return;
        }
        props.onCommitInputValue?.(inputValue);
    }, [inputValue, stepCommitInputValue, props.onCommitInputValue, props.onRequestClose]);

    const handleWalkUp = React.useCallback((): boolean => {
        if (!inputBehavior?.onBackspaceAtEnd) return false;
        const next = inputBehavior.onBackspaceAtEnd(inputValue);
        if (next === null) return false;
        setInputValue(next);
        return true;
    }, [inputBehavior, inputValue, setInputValue]);

    // RUX-13: Shift+Tab "back/up" — when the step stack cannot be popped, the
    // hook delegates here. The path adapter walks the input up regardless of
    // trailing separator (more aggressive than `onBackspaceAtEnd`). Returns
    // false when there is genuinely no back action available so the keyboard
    // hook can fall through to native focus traversal.
    const handleBackUp = React.useCallback((): boolean => {
        if (!inputBehavior?.onBackUp) return false;
        const next = inputBehavior.onBackUp(inputValue);
        if (next === null) return false;
        setInputValue(next);
        return true;
    }, [inputBehavior, inputValue, setInputValue]);

    // Lane G — the `columns` variant. Column count comes from the list's OWN
    // measured width (see `handleContainerLayout` below), never from
    // `useWindowDimensions`: this list is routinely a `flex: 1` pane beside a
    // fixed rail inside a capped popover, where the window width is unrelated
    // to the room a row actually gets. Before the first layout the width is
    // `undefined` and the resolver falls to one column.
    // Sections that draw tiles in a list of rows (`SelectionListSection.optionPresentation`) give the list the
    // tile columns; its other sections stay rows, in one column. One decision for layout, geometry and rows.
    const tileSectionKey = renderPlan.filter((section) => section.optionPresentation === 'tile').map((section) => section.id).join('\n');
    const sectionGrid = React.useMemo<SelectionListSectionGrid>(() => ({
        listTiles: props.optionPresentation === 'tile',
        listColumns: props.columns !== undefined,
        tileSectionIds: new Set(tileSectionKey === '' ? [] : tileSectionKey.split('\n')),
    }), [props.columns, props.optionPresentation, tileSectionKey]);
    const columns = props.columns ?? (sectionGrid.tileSectionIds.size > 0 ? SELECTION_LIST_TILE_COLUMNS : undefined);
    // The COUNT is the state, not the width. A ResizeObserver reports a fresh
    // width for every sub-pixel change a browser makes, and storing the raw
    // number re-rendered the entire list each time even though the layout was
    // identical. The width is kept in a ref because it is only ever an input to
    // this resolver — nothing renders it — so a change that does not cross a
    // breakpoint now sets no state at all.
    const measuredContainerWidthRef = React.useRef<number | undefined>(undefined);
    const [columnCount, setColumnCount] = React.useState(1);
    const resolveColumnCountForWidth = React.useCallback((widthPx: number | undefined): number => {
        if (!columns || widthPx === undefined) return 1;
        return resolveItemGroupColumnCountForWidth({
            availableWidthPx: widthPx,
            requestedColumns: columns.max,
            minColumnWidthPx: columns.minColumnWidthPx,
            columnGapPx: columns.columnGapPx,
        });
    }, [columns]);
    // Holding the count rather than the width means the resolver's OWN inputs
    // (a caller widening `minColumnWidthPx`, or withdrawing `columns`) would
    // otherwise leave a stale count behind. Re-resolve from the remembered
    // width when they move; no-ops on mount, where both sides are already 1.
    React.useEffect(() => {
        const next = resolveColumnCountForWidth(measuredContainerWidthRef.current);
        setColumnCount((current) => (current === next ? current : next));
    }, [resolveColumnCountForWidth]);

    // Layout position for every RENDERED option — disabled rows included.
    // Building this from `flatVisibleOptionIds` would drop them from the grid
    // entirely, since that array exists to describe navigation, not painting.
    const gridGeometry = React.useMemo(() => {
        if (virtualizedOptionSource) return null;
        if (columnCount <= 1) return null;
        const groups: Array<{ id: string; options: Array<{ id: string; focusable: boolean; command: boolean }> }> = [];
        for (const sectionPlan of renderPlan) {
            if (!sectionPlanRendersOptions(sectionPlan)) continue;
            if (sectionPlan.options.length === 0) continue;
            const sectionFocusable = isFocusableSectionPlan(sectionPlan);
            groups.push({
                id: sectionPlan.id,
                options: sectionPlan.options.map((option) => ({
                    id: option.id,
                    focusable: sectionFocusable && option.disabled !== true,
                    command: option.command === true,
                })),
            });
        }
        return buildSelectionListGridGeometry({ groups, columnCount, sections: sectionGrid });
    }, [renderPlan, columnCount, virtualizedOptionSource, sectionGrid]);

    // Desired-column memory. A grid remembers the column the user is aiming at
    // so passing DOWN through a row whose matching cell is disabled does not
    // permanently move the roving column one over. Kept here, in the closure
    // that owns the geometry, rather than widened into the keyboard hook's
    // seam: the hook navigates a flat index space and has no business knowing
    // that columns exist. Scoped to one geometry and one nav index, so any
    // focus change the grid did not cause (typing, filtering, a new plan)
    // invalidates the aim instead of applying it to a different cell.
    const desiredGridColumnRef = React.useRef<{
        geometry: SelectionListGridGeometry;
        navIndex: number;
        column: number;
    } | null>(null);
    const resolveArrowTarget = React.useMemo(() => {
        if (gridGeometry === null) return undefined;
        return (index: number, key: SelectionListArrowKey): number | null => {
            const remembered = desiredGridColumnRef.current;
            const desiredColumn = remembered !== null
                && remembered.geometry === gridGeometry
                && remembered.navIndex === index
                ? remembered.column
                : null;
            const target = resolveSelectionListGridArrowTarget(
                gridGeometry,
                index,
                key,
                desiredColumn,
            );
            if (target === null) return null;
            desiredGridColumnRef.current = {
                geometry: gridGeometry,
                navIndex: target.navIndex,
                column: target.desiredColumn,
            };
            return target.navIndex;
        };
    }, [gridGeometry]);

    const keyboard = useSelectionListKeyboardNav({
        flatVisibleOptionIds,
        ...(virtualizedOptionSource === undefined ? {} : { virtualizedOptionSource }),
        focus,
        onActivate: handleUiActivate,
        ...(handleCommandActivate ? { onCommandActivate: handleCommandActivate } : {}),
        ...(handleAlternateActivate ? { onAlternateActivate: handleAlternateActivate } : {}),
        canPopStep: stack.canPop,
        onPopStep: popUiStep,
        inputValue,
        onClearInput: handleClearInput,
        // R14: thread the prop-level quick-action shortcuts through to the
        // hook. Previously the prop was declared on `SelectionListProps` but
        // never forwarded — making `Cmd+N` from a parent dead. The hook
        // already covers this code path under
        // `useSelectionListKeyboardNav.advanced.test.ts`.
        quickActionShortcuts: props.quickActionShortcuts,
        inputCaretAtEnd: caretAtEnd,
        ghostSuffixPresent: autocomplete.ghostSuffix.length > 0,
        isComposing,
        onAcceptAutocomplete: handleAcceptAutocomplete,
        onAcceptFocusedAutocomplete: handleAcceptFocusedAutocomplete,
        onCommitInputValue: handleCommitInputValue,
        onWalkUp: handleWalkUp,
        onBackUp: handleBackUp,
        inputMode,
        resolveArrowTarget,
    });

    const handleKeyPress = React.useMemo(() => {
        const onKeyPress = createSelectionListKeyPressHandler({
            keyboard,
            isComposing,
            focusedOptionId,
            onActivate: handleUiActivate,
            onCommandActivate: handleCommandActivate,
            onAlternateActivate: handleAlternateActivate,
            onFocusContent: props.onFocusContent,
            canPopStep: stack.canPop,
            inputValue,
            onRequestClose: closeUiList,
        });
        return (event: Parameters<typeof onKeyPress>[0]) => {
            pointerFocusedOptionIdRef.current = null;
            pointerMovedRef.current = false;
            onKeyPress(event);
        };
    }, [keyboard, isComposing, focusedOptionId, handleUiActivate, handleCommandActivate, handleAlternateActivate, props.onFocusContent, stack.canPop, inputValue, closeUiList]);

    const handlePushStep = stack.pushStep;

    // RUX-13: synthesize the "⇧⇥ back" footer hint when there's a real back
    // action available. The hint is shown when EITHER:
    //   - the step stack can pop (sub-step is active), OR
    //   - path-mode `inputBehavior.onBackUp(inputValue)` returns a non-null
    //     replacement (i.e. there's a parent path to walk up to)
    // Otherwise the hint is omitted so the footer doesn't advertise a dead
    // shortcut. Authored step `footerHints` are preserved verbatim and the
    // back hint is appended at the end of the array (the visual order chosen
    // to keep authored hints stable; the back chip is the "extra" cue).
    const backHintAvailable = React.useMemo<boolean>(() => {
        if (stack.canPop) return true;
        if (inputBehavior?.onBackUp) {
            const next = inputBehavior.onBackUp(inputValue);
            if (next !== null) return true;
        }
        return false;
    }, [stack.canPop, inputBehavior, inputValue]);

    const footerHints = React.useMemo<ReadonlyArray<SelectionListKeyboardHint>>(() => {
        const authored = currentStep.footerHints ?? [];
        if (!backHintAvailable) return authored;
        const backHint: SelectionListKeyboardHint = {
            id: 'back',
            label: '⇧⇥',
            description: t('selectionList.backShortcut'),
        };
        return [...authored, backHint];
    }, [currentStep.footerHints, backHintAvailable]);

    const resolvedTestId = props.testID ?? 'selection-list';

    const localCommands = React.useMemo<readonly CurrentUiContextLocalCommand[]>(() => {
        if (!commandScope) return [];
        const visibleOptions = renderPlan.filter(isFocusableSectionPlan).flatMap(section => section.options);
        const presentationOptionIds = props.currentUiContextPresentationOptionIds;
        const activationCommands: readonly CurrentUiContextLocalCommand[] = presentationOptionIds
            ? visibleOptions.filter(option => !option.disabled && presentationOptionIds.has(option.id)).map(option => ({
                key: `option:${option.id}`, title: option.label,
                description: `${commandScope}.option:${option.id}`,
                invoke: (_input, context, invocation) => handleActivate(option.id, context, invocation),
            }))
            : [{ key: 'activate', title: currentStep.title ?? props.listAccessibilityLabel ?? t('common.choose'),
                description: `${commandScope}.activate ${JSON.stringify(visibleOptions.map(option => ({
                    id: option.id, label: option.label, ...(option.subtitle ? { subtitle: option.subtitle } : {}),
                    ...(option.disabled ? { disabled: true } : {}),
                })))}; input: {id}`, invoke: (input, context, invocation) => {
                    if (!isJsonObject(input) || typeof input.id !== 'string') return false;
                    return handleActivate(input.id, context, invocation);
                } }];
        return [
            ...activationCommands,
            ...(showSearchHeader && !currentStep.inputReadOnly ? [{ key: 'search', title: currentStep.inputPlaceholder ?? props.rootStep.inputPlaceholder ?? t('common.search'),
                description: `${commandScope}.search; input: {value}`, invoke: (input: Parameters<CurrentUiContextLocalCommand['invoke']>[0]) => {
                    if (!isJsonObject(input) || typeof input.value !== 'string') return false;
                    setInputValue(input.value);
                } }] : []),
            ...(stack.canPop ? [{ key: 'back', title: currentStep.backLabel ?? props.rootStep.title ?? t('common.back'),
                description: `${commandScope}.back`, invoke: stack.popStep }] : []),
            ...(props.onRequestClose ? [{ key: 'close', title: t('common.close'), description: `${commandScope}.close`,
                invoke: (_input, context) => { props.onRequestClose?.(context); } } satisfies CurrentUiContextLocalCommand] : []),
        ];
    }, [commandScope, currentStep, handleActivate, props.currentUiContextPresentationOptionIds, props.listAccessibilityLabel, props.onRequestClose, props.rootStep.title, props.rootStep.inputPlaceholder, renderPlan, setInputValue, showSearchHeader, stack.canPop, stack.popStep]);

    // `heldContentHeight` holds the tallest frame for the whole step (a narrowing search or filter changes the content,
    // not the frame); `stabilizedContentHeight` lets it shrink once the content settles.
    const holdHeight = props.heightBehavior === 'heldContentHeight';
    const stabilizeHeight = props.heightBehavior === 'stabilizedContentHeight' || holdHeight;
    const stabilizedHeightReleaseTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastStabilizedHeightRef = React.useRef<number>(0);
    const [stabilizedMinHeight, setStabilizedMinHeight] = React.useState<number | undefined>(undefined);
    const clearStabilizedHeightTimer = React.useCallback(() => {
        if (stabilizedHeightReleaseTimerRef.current === null) return;
        clearTimeout(stabilizedHeightReleaseTimerRef.current);
        stabilizedHeightReleaseTimerRef.current = null;
    }, []);
    const releaseStabilizedHeight = React.useCallback(() => {
        stabilizedHeightReleaseTimerRef.current = null;
        lastStabilizedHeightRef.current = 0;
        setStabilizedMinHeight(undefined);
    }, []);
    const scheduleStabilizedHeightRelease = React.useCallback(() => {
        clearStabilizedHeightTimer();
        stabilizedHeightReleaseTimerRef.current = setTimeout(
            releaseStabilizedHeight,
            STABILIZED_HEIGHT_SHRINK_DELAY_MS,
        );
    }, [clearStabilizedHeightTimer, releaseStabilizedHeight]);
    // The container is the only element that knows how much room the list
    // actually got. It owns narrow filters, columns (width), and stabilized
    // height; the latter two only update while their consumer is active.
    // Filters sit beside the field until the list is too narrow for both (the page row owner's stack
    // width); then they take a row of their own beneath it. Measure from mount, including before
    // filters arrive: React Native Web only starts observing a host's layout at mount.
    // They also move beneath when the chips plus the consumer's band controls would leave the field
    // under its inline minimum. That width is measured while the chips are inline and kept while they
    // sit beneath, so a wider list brings them back without oscillating.
    const hasFilters = (props.filters?.length ?? 0) > 0;
    const [filtersNarrow, setFiltersNarrow] = React.useState(false);
    // A filter that scopes the search (Machine, Home) stays beside the field when the others move beneath it.
    const filtersBesideNarrowField = React.useMemo(
        () => props.filters?.filter((filter) => filter.pairsWithSearch === true) ?? EMPTY_FILTERS,
        [props.filters],
    );
    const filtersBeneathNarrowField = React.useMemo(
        () => props.filters?.filter((filter) => filter.pairsWithSearch !== true) ?? EMPTY_FILTERS,
        [props.filters],
    );
    const [detailPaneFits, setDetailPaneFits] = React.useState(false);
    const detailPaneMinWidth = props.detailPane?.minListWidthPx;
    const containerWidthRef = React.useRef<number | null>(null);
    const inlineControlsWidthRef = React.useRef<number | null>(null);
    // On a narrow field the scope chip stays beside it only while the field keeps its readable width with it and the
    // band's own controls; a wide scope (a Machine's name) leads the chip row beneath instead (DG-12). Measured while
    // the chip is beside the field and kept while it sits beneath, so the row does not oscillate.
    const scopeControlsWidthRef = React.useRef<number | null>(null);
    const [scopeBeneathNarrowField, setScopeBeneathNarrowField] = React.useState(false);
    const updateFiltersNarrow = React.useCallback(() => {
        const width = containerWidthRef.current;
        const leavesFieldUnderMinimum = (controls: number | null) => typeof width === 'number' && width > 0
            && typeof controls === 'number' && controls > 0
            && width - controls - 2 * HAPPIER_PAGE_METRICS.rowPaddingHorizontalPx - HAPPIER_PAGE_METRICS.rowLeadingGapPx
                < HAPPIER_PAGE_METRICS.fieldInlineMinWidthPx;
        const narrow = isHappierPageRowNarrow(width) || leavesFieldUnderMinimum(inlineControlsWidthRef.current);
        setFiltersNarrow((current) => (current === narrow ? current : narrow));
        const scopeBeneath = narrow && leavesFieldUnderMinimum(scopeControlsWidthRef.current);
        setScopeBeneathNarrowField((current) => (current === scopeBeneath ? current : scopeBeneath));
    }, []);
    const handleInlineControlsLayout = React.useCallback((event: LayoutChangeEvent) => {
        const width = event.nativeEvent.layout.width;
        if (!Number.isFinite(width) || width <= 0) return;
        inlineControlsWidthRef.current = width;
        updateFiltersNarrow();
    }, [updateFiltersNarrow]);
    const handleScopeControlsLayout = React.useCallback((event: LayoutChangeEvent) => {
        const width = event.nativeEvent.layout.width;
        if (!Number.isFinite(width) || width <= 0) return;
        scopeControlsWidthRef.current = width;
        updateFiltersNarrow();
    }, [updateFiltersNarrow]);
    const filtersInNarrowRow = React.useMemo(
        () => scopeBeneathNarrowField ? [...filtersBesideNarrowField, ...filtersBeneathNarrowField] : filtersBeneathNarrowField,
        [filtersBesideNarrowField, filtersBeneathNarrowField, scopeBeneathNarrowField],
    );
    const handleContainerLayout = React.useCallback((event: LayoutChangeEvent) => {
        containerWidthRef.current = event.nativeEvent.layout.width;
        updateFiltersNarrow();
        if (detailPaneMinWidth !== undefined) {
            const fits = event.nativeEvent.layout.width >= detailPaneMinWidth;
            setDetailPaneFits((current) => (current === fits ? current : fits));
        }
        // The width is remembered even before columns apply: a tile section that arrives later (a Session list
        // loading after the sheet opened) resolves its columns from it, since the frame's size need not change again.
        const measuredWidth = event.nativeEvent.layout.width;
        if (Number.isFinite(measuredWidth) && measuredWidth > 0) {
            measuredContainerWidthRef.current = measuredWidth;
            if (columns !== undefined) {
                const nextColumnCount = resolveColumnCountForWidth(measuredWidth);
                setColumnCount((current) => (current === nextColumnCount ? current : nextColumnCount));
            }
        }
        if (!stabilizeHeight) return;
        const measured = event.nativeEvent.layout.height;
        if (!Number.isFinite(measured) || measured <= 0) return;
        const capped = typeof props.maxHeight === 'number' && Number.isFinite(props.maxHeight)
            ? Math.min(measured, props.maxHeight)
            : measured;
        const previous = lastStabilizedHeightRef.current;
        if (previous <= 0 || capped > previous) {
            clearStabilizedHeightTimer();
            lastStabilizedHeightRef.current = capped;
            setStabilizedMinHeight(capped);
            return;
        }
        if (capped < previous && !holdHeight) {
            scheduleStabilizedHeightRelease();
        }
    }, [
        holdHeight,
        clearStabilizedHeightTimer,
        columns,
        detailPaneMinWidth,
        updateFiltersNarrow,
        props.maxHeight,
        resolveColumnCountForWidth,
        scheduleStabilizedHeightRelease,
        stabilizeHeight,
    ]);
    const heightStabilityKey = React.useMemo(() => (
        virtualizedOptionSource
            ? `source:${virtualizedOptionSource.items.length}:${virtualizedOptionSource.optionCount}`
            : renderPlan
                .map((sectionPlan) => [
                    sectionPlan.id,
                    sectionPlan.dynamicState ?? 'static',
                    sectionPlan.options.length,
                ].join(':'))
                .join('|')
    ), [renderPlan, virtualizedOptionSource]);
    // A height held from a taller window would push the last rows out of a card that got lower.
    const windowHeight = useWindowDimensions().height;
    React.useEffect(() => {
        if (!stabilizeHeight) {
            clearStabilizedHeightTimer();
            releaseStabilizedHeight();
            return;
        }
        if (lastStabilizedHeightRef.current > 0 && !holdHeight) {
            scheduleStabilizedHeightRelease();
        }
    }, [
        holdHeight,
        heightStabilityKey,
        inputValue,
        windowHeight,
        clearStabilizedHeightTimer,
        releaseStabilizedHeight,
        scheduleStabilizedHeightRelease,
        stabilizeHeight,
    ]);
    // A held frame fits each new step's content.
    const heldStepId = holdHeight ? currentStep.id : null;
    React.useEffect(() => {
        if (heldStepId === null) return;
        return () => {
            clearStabilizedHeightTimer();
            releaseStabilizedHeight();
        };
    }, [heldStepId, clearStabilizedHeightTimer, releaseStabilizedHeight]);
    React.useEffect(() => () => {
        clearStabilizedHeightTimer();
    }, [clearStabilizedHeightTimer]);
    const measureNativeHeight = props.heightBehavior === 'measuredToMaxHeight';
    // The body slots render only in the live body, so their heights are added to the measured one.
    const [bodySlotHeights, setBodySlotHeights] = React.useState({ header: 0, footer: 0 });
    const handleBodySlotLayout = React.useCallback((slot: 'header' | 'footer', height: number) => {
        if (!Number.isFinite(height) || height < 0) return;
        setBodySlotHeights((current) => (
            Math.abs(current[slot] - height) <= 1 ? current : { ...current, [slot]: height }
        ));
    }, []);
    const seatInputInBody = props.inputPlacement === 'body';
    const hasScrollingSearch = seatInputInBody && showSearchHeader;
    const bodySlotsHeight = (props.bodyHeader != null || hasScrollingSearch ? bodySlotHeights.header : 0)
        + (props.bodyFooter != null ? bodySlotHeights.footer : 0);
    const measuredPopoverHeight = useSelectionListMeasuredPopoverHeight({
        enabled: measureNativeHeight,
        maxHeight: props.maxHeight,
        bodyExtraHeight: bodySlotsHeight,
        headerExpected: showSearchHeader && !seatInputInBody,
        footerExpected: keyboardHintsEnabled || props.footerAction != null || props.pinnedRow != null,
        shrinkDelayMs: STABILIZED_HEIGHT_SHRINK_DELAY_MS,
    });
    /**
     * R1 — SelectionList is the SINGLE owner of the offscreen body
     * measurement. Two consumers ask the same question about the same
     * subtree: `useSelectionListMeasuredPopoverHeight` (the container's
     * concrete native height) and `SelectionListAnimatedHeight` (the
     * step-transition target). They used to answer it with a hidden mirror
     * each, so the native popover path mounted every row THREE times per
     * open — the visible body plus two invisible copies, all of it on the
     * critical path because the container stays `opacity: 0` until the first
     * measurement lands. One host now measures, and republishes.
     *
     * The two consumers' clamps still differ, and both survive: this host is
     * capped at the popover's `maxHeight` (a constant prop, so no feedback
     * loop into the height it is used to compute), and the animator applies
     * its own upper bound — the wrapper's last natural height — to the value
     * it receives. `min` composes, so the animator's target is unchanged.
     */
    const [measuredBody, setMeasuredBody] = React.useState<MeasuredStepBodyHeight | null>(null);
    const measuredPopoverBodyLayout = measuredPopoverHeight.onBodyLayout;
    const measuredStepId = currentStep.id;
    const handleBodyMeasureLayout = React.useCallback((event: LayoutChangeEvent) => {
        if (measureNativeHeight) {
            measuredPopoverBodyLayout(event);
        }
        const measured = event.nativeEvent.layout.height;
        if (!Number.isFinite(measured) || measured <= 0) return;
        const next = Math.ceil(measured);
        setMeasuredBody((current) => (
            current !== null
                && current.stepId === measuredStepId
                && Math.abs(current.height - next) <= 1
                ? current
                : { stepId: measuredStepId, height: next }
        ));
    }, [measureNativeHeight, measuredPopoverBodyLayout, measuredStepId]);
    /**
     * The measurement is tagged with the step it was taken for, and only
     * republished to the animator once it matches the step on screen. Without
     * the tag the animator would receive the OUTGOING step's height at the
     * instant it pins — a value that is stale by construction — and animate
     * toward it before the real one arrived.
     */
    const measuredCurrentStepBodyHeight = measuredBody !== null && measuredBody.stepId === currentStep.id
        ? measuredBody.height + bodySlotsHeight
        : undefined;
    const fixedMaxHeight = props.heightBehavior === 'fixedToMaxHeight'
        && typeof props.maxHeight === 'number'
        && Number.isFinite(props.maxHeight)
        && props.maxHeight > 0
        ? props.maxHeight
        : undefined;
    const fixedHeight = fixedMaxHeight ?? measuredPopoverHeight.height;
    const useContentSizedFrame = fixedHeight === undefined && props.fillAvailableSpace !== true;
    // A declared cap is a virtualized body's viewport: past the virtualization threshold the
    // content always exceeds it, so "content height capped by maxHeight" is the cap itself.
    const virtualizedViewportHeight = typeof props.maxHeight === 'number'
        && Number.isFinite(props.maxHeight)
        && props.maxHeight > 0
        ? props.maxHeight
        : undefined;
    const containerStyle: StyleProp<ViewStyle> = [
        styles.container,
        surface === 'none' ? styles.bareSurface : surfaceBackground,
        props.fillAvailableSpace === true ? styles.containerFill : null,
        props.maxHeight !== undefined ? { maxHeight: props.maxHeight } : null,
        fixedHeight !== undefined ? { height: fixedHeight } : null,
        measuredPopoverHeight.hidden ? { opacity: 0 } : null,
        measureNativeHeight && !measuredPopoverHeight.hidden ? { opacity: 1 } : null,
        // A held height never outgrows the cap: when the room shrinks (a phone keyboard), the cap wins.
        fixedHeight === undefined && stabilizedMinHeight !== undefined
            ? { minHeight: typeof props.maxHeight === 'number' ? Math.min(stabilizedMinHeight, props.maxHeight) : stabilizedMinHeight }
            : null,
    ];

    // Pick a direction that maps step-stack changes to SlideTransitionSwitch.
    // The stack reducer emits 'forward' on push, 'backward' on pop, 'replace' on
    // adoptRootStep. We forward as-is.
    const direction = stack.state.direction;

    const listboxId = React.useMemo(
        () => resolveSelectionListListboxDomId(resolvedTestId),
        [resolvedTestId],
    );
    // The popup's ARIA pattern. Resolved ONCE, here, from the caller's declared
    // capabilities — never from the plan, the selection, or the measured column
    // count, all of which move while the popup is open (see
    // `resolveSelectionListA11yPattern` for the two shipped defects that
    // proves). The combobox input advertises it through `aria-haspopup` and the
    // body publishes the same value to every row path, so the container, row
    // and cell roles cannot disagree.
    const popupA11yPattern = React.useMemo(
        () => resolveSelectionListA11yPattern({
            declaresColumns: props.columns !== undefined,
            declaresInlineRowControls: props.optionsHostInlineControls === true,
        }),
        [props.columns, props.optionsHostInlineControls],
    );
    const activeDescendantId = focusedOption
        ? resolveSelectionListOptionDomId({
            option: focusedOption,
            rootTestID: resolvedTestId,
            stepId: currentStep.id,
        })
        : undefined;

    // A step can take the focused row away with it. Read that before the commit removes the row, so the effect
    // below seats focus on the new step's active row instead of leaving it on the page.
    const focusedStepIdRef = React.useRef(currentStep.id);
    const stepReplacesFocusRef = React.useRef(false);
    if (focusedStepIdRef.current !== currentStep.id) {
        focusedStepIdRef.current = currentStep.id;
        stepReplacesFocusRef.current = IS_WEB && typeof document !== 'undefined'
            && document.getElementById(listboxId)?.contains(document.activeElement) === true;
    }
    React.useLayoutEffect(() => {
        if (!IS_WEB || typeof document === 'undefined') return;
        const focusLeftWithStep = stepReplacesFocusRef.current && document.activeElement === document.body;
        stepReplacesFocusRef.current = false;
        if (showSearchHeader || !activeDescendantId || (pointerFocusedOptionIdRef.current !== null && !focusLeftWithStep)) return;
        const listbox = document.getElementById(listboxId);
        // Input-owned lists announce their active descendant from the combobox. A
        // headerless list instead moves its existing DOM focus with the roving row.
        if (!focusLeftWithStep && !listbox?.contains(document.activeElement)) return;
        const row = document.getElementById(activeDescendantId);
        // Focus already stands in this row (its control took it): the row became active because of it.
        if (row?.contains(document.activeElement)) return;
        const target = row && (row.tabIndex >= 0 ? row : row.querySelector<HTMLElement>('[tabindex="0"]'));
        target?.focus({ preventScroll: true });
    }, [activeDescendantId, listboxId, showSearchHeader]);


    const disableTransitions = props.disableTransitions === true || detectedReducedMotion;
    const animateBodyHeight = measureNativeHeight || useContentSizedFrame;
    /**
     * Mount the measure mirror only when a consumer actually reads it: the
     * measured-native container height, or the step-transition animator.
     * A fixed-height or fill-available-space frame still slides between steps,
     * but its height does not follow the rows and needs no measurement mirror.
     */
    const renderMeasureHost = measureNativeHeight || (!disableTransitions && animateBodyHeight);

    // FR3-1 / FR3-8 — identity-free measure mirror. Only construct the element
    // tree when the host will actually mount it (fillAvailableSpace / Cmd+K skips it).
    const measureBody = renderMeasureHost ? (
        <SelectionListBody
            mode="measure"
            step={currentStep}
            emptyQuery={filterQuery}
            rootTestID={resolvedTestId}
            selectedOptionIds={selectedOptionIds}
            multiselectable={selection.kind === 'multiple'}
            plan={renderPlan}
            virtualizedOptionSource={virtualizedOptionSource}
            focusedOptionId={focusedOptionId}
            focusedOptionIndex={virtualizedOptionSource === undefined ? undefined : focus.focusedIndex}
            listboxId={listboxId}
            accessibilityLabel={props.listAccessibilityLabel}
            onSelect={onSelect}
            onPushStep={handlePushStep}
            showsVerticalScrollIndicator={props.showsVerticalScrollIndicator === true}
            pagination={pagination}
            virtualizedViewportHeight={virtualizedViewportHeight}
            columnCount={columnCount}
            columnGapPx={columns?.columnGapPx}
            declaresColumns={columns !== undefined}
            sectionGrid={sectionGrid}
            optionPresentation={props.optionPresentation}
            selectionMark={rowSelectionMark}
            a11yPattern={popupA11yPattern}
        />
    ) : null;

    const autoFocusInput = IS_WEB
        ? props.autoFocusInputOnWeb === true
        : props.autoFocusInputOnNative === true;
    const hasQuickActions = Boolean(props.quickActionShortcuts?.length);
    // An action menu that opens with the keyboard in its search shows the row ↵ acts on from the start, as the
    // command palette does (lab workflow-canvas-v2-1205 canvas-palette). A list with a current choice stays at rest
    // until the keyboard moves: its check marks the choice, and a second lit row would read as a second selection.
    const hasCurrentChoice = React.useMemo(() => {
        if (selectedOptionIds.size > 0) return true;
        for (const option of optionIndex.optionById.values()) if (option.selected === true) return true;
        return false;
    }, [optionIndex, selectedOptionIds]);
    const cursorShownAtRest = autoFocusInput && showSearchHeader && inputMode === 'search' && !hasCurrentChoice;
    React.useEffect(() => {
        if (!autoFocusInput) return;
        if (showSearchHeader) {
            searchInputRef.current?.focus?.();
        } else if (IS_WEB && hasQuickActions && typeof document !== 'undefined') {
            document.getElementById(listboxId)?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
        }
    }, [autoFocusInput, currentStep.id, hasQuickActions, listboxId, showSearchHeader]);

    const onQuickActionModifierHeldChange = props.onQuickActionModifierHeldChange;
    React.useEffect(() => {
        if (!IS_WEB || !hasQuickActions || !onQuickActionModifierHeldChange || typeof window === 'undefined') return;
        let held = false;
        const publish = (next: boolean) => {
            if (next === held) return;
            held = next;
            onQuickActionModifierHeldChange(held);
        };
        const onKey = (event: KeyboardEvent) => publish(isCmdOrCtrl(event));
        const onBlur = () => publish(false);
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('keyup', onKey, true);
        window.addEventListener('blur', onBlur);
        return () => {
            window.removeEventListener('keydown', onKey, true);
            window.removeEventListener('keyup', onKey, true);
            window.removeEventListener('blur', onBlur);
            onBlur();
        };
    }, [hasQuickActions, onQuickActionModifierHeldChange]);

    // FR3-4: headerless keyboard host. When the search header is omitted
    // (inputless list chips: session-mode, transcript-storage, recipient,
    // delivery, Windows launch mode, etc.), the container View becomes the
    // sole key-event surface so Arrow / Enter / Escape / Shift+Tab still work.
    // The handler is identical to the one the header's TextInput would receive;
    // we attach via `onKeyDown` (web) so it sits on the actual DOM container
    // without competing with `onKeyPress` from a TextInput-shaped event.
    //
    // Native (iOS/Android) does not need this — there is no hardware keyboard
    // hierarchy to bind to and the visual surface relies on row taps. The
    // prop is silently ignored by the native View renderer.
    // Rows that are toggled and host controls: the keys between the list and a row's control (`selectionListRowControlKeys`).
    const rowControlKeys = IS_WEB && hostsRowControls;
    const handleListKeyPress: typeof handleKeyPress = !rowControlKeys ? handleKeyPress : (event) => {
        // Only a row the keyboard is on takes Space and Tab: one under a resting pointer leaves both to the field.
        const onKeyboardRow = !isComposing && activeDescendantId !== undefined && focusedOptionId !== null
            && focus.hasExplicitRowFocus && pointerFocusedOptionIdRef.current !== focusedOptionId;
        if (onKeyboardRow && handleSelectionListRowControlKey(event, {
            optionDomId: activeDescendantId,
            arrowEntersControl: columns === undefined,
            ...(showSearchHeader ? { onSpace: () => handleUiActivate(focusedOptionId) } : {}),
        })) return;
        handleKeyPress(event);
    };
    const rowControlHandlers: Record<string, unknown> | null = rowControlKeys ? {
        onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
            if (event.defaultPrevented || event.nativeEvent?.isComposing) return;
            // React also delivers the keys of a menu opened from a row's control; those belong to the menu.
            if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
            const cell = resolveSelectionListRowControlCell(event.currentTarget, event.target);
            // Without a search field the active row holds the list's focus. A heading's own controls keep their keys.
            if (cell === null && !showSearchHeader && event.target instanceof Element
                && (event.target === event.currentTarget || event.target.closest('[role="gridcell"]') !== null)) {
                handleListKeyPress(event);
                return;
            }
            if (cell !== null && event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                pointerFocusedOptionIdRef.current = null;
                if (showSearchHeader) searchInputRef.current?.focus?.();
                else document.getElementById(selectionListRowButtonDomId(cell.id))?.focus();
                return;
            }
            keyboard.handleQuickAction(event);
        },
        // The row whose control takes focus, by Tab or by a press, is the list's active row.
        onFocus: (event: React.FocusEvent<HTMLElement>) => {
            const cell = resolveSelectionListRowControlCell(event.currentTarget, event.target);
            const optionId = cell === null ? undefined : readSelectionListCellOptionId(cell);
            if (optionId === undefined) return;
            const index = findFocusableOptionIndex(optionId);
            if (index < 0) return;
            // A press leaves Space and Tab to the search field, as a hover does; the keyboard brings its row along.
            pointerFocusedOptionIdRef.current = isHappierFocusVisible(event.target) ? null : optionId;
            focus.setFocusedIndex(index);
        },
    } : null;
    const listKeyHandler: Record<string, unknown> = rowControlHandlers !== null ? rowControlHandlers : !showSearchHeader
        ? { onKeyDown: handleKeyPress }
        : IS_WEB && hasQuickActions ? {
            // The input consumes its handled events. An event bubbling from a focused row
            // can activate a list shortcut without taking over that control's navigation.
            onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
                if (event.defaultPrevented || event.nativeEvent?.isComposing) return;
                keyboard.handleQuickAction(event);
            },
        } : {};

    const seatInputAsField = props.inputPlacement === 'field';
    // One canonical input node, positioned by `inputPlacement`. Every placement
    // renders the SAME element — same query state, ref, key handler, listbox id
    // and active-descendant wiring — so a keyboard-seated surface cannot drift
    // into a second input or a second query owner.
    // Docked at the bottom, nothing results-side follows the region: no line.
    const searchRegionDivided = !seatInputAsField && props.inputPlacement !== 'bottom';
    const searchHeaderZone = showSearchHeader ? (
        <View
            testID={selectionListTestId(resolvedTestId, 'headerFrame')}
            collapsable={false}
            onLayout={measureNativeHeight && !seatInputInBody ? measuredPopoverHeight.onHeaderLayout : undefined}
            style={searchRegionDivided ? styles.searchRegionDivider : seatInputAsField
                ? [styles.fieldZone, sectionGrid.listTiles && styles.fieldZoneOnTiles] : undefined}
        >
            <View style={seatInputAsField ? styles.fieldRow : undefined}>
            <SelectionListSearchHeader
                style={[
                    surface === 'none' ? styles.bareSurface : surfaceBackground,
                    seatInputAsField ? [styles.bodySearchField, styles.fieldSearchField] : styles.searchFieldWithoutDivider,
                ]}
                leadingSearchIcon={!seatInputAsField}
                testID={selectionListTestId(resolvedTestId, 'header')}
                inputTestID={props.inputTestID}
                value={inputValue}
                onChangeText={handleSearchInputChange}
                placeholder={currentStep.inputPlaceholder ?? ''}
                inputReadOnly={currentStep.inputReadOnly}
                inputAccessibilityLabel={currentStep.inputReadOnly ? currentStep.title ?? t('tools.names.search') : undefined}
                canPop={stack.canPop}
                backLabel={currentStep.backLabel ?? props.rootStep.title}
                onPopStep={popUiStep}
                onKeyPress={handleListKeyPress}
                // Native soft-keyboard return commits the value when this
                // step is in value mode (web commits via the keydown
                // listener instead; the header guards against double-fire).
                onSubmitEditing={inputMode === 'value' ? handleCommitInputValue : undefined}
                ghostSuffix={autocomplete.ghostSuffix}
                inputValueEllipsizeMode={props.inputValueEllipsizeMode}
                inputPrefix={props.inputPrefix}
                onInputFocus={props.onInputFocus}
                inputSuffix={hasFilters && !filtersNarrow ? (
                    <View
                        style={styles.inputSuffixWithFilters}
                        testID={selectionListTestId(resolvedTestId, 'inline-controls')}
                        onLayout={handleInlineControlsLayout}
                    >
                        <SelectionListFilterChips filters={props.filters!} placement="inline" />
                        {props.inputSuffix ?? null}
                    </View>
                ) : filtersBesideNarrowField.length > 0 && !scopeBeneathNarrowField ? (
                    // The scope chip and the band's controls are measured (DG-12); the other chips stay beneath until the list widens.
                    <View
                        style={[styles.inputSuffixWithFilters, styles.inputSuffixWithScopeFilter]}
                        testID={selectionListTestId(resolvedTestId, 'inline-controls')}
                        onLayout={handleScopeControlsLayout}
                    >
                        <SelectionListFilterChips filters={filtersBesideNarrowField} placement="inline" />
                        {props.inputSuffix ?? null}
                    </View>
                ) : props.inputSuffix}
                inputRef={searchInputRef}
                onCaretAtEndChange={setCaretAtEnd}
                onIsComposingChange={setIsComposing}
                listboxId={listboxId}
                popupRole={popupA11yPattern}
                activeDescendantId={activeDescendantId}
                attentionNonce={inputAttentionNonce}
            />
            {filtersNarrow && filtersInNarrowRow.length > 0 ? (
                <SelectionListFilterChips
                    filters={filtersInNarrowRow}
                    placement="row"
                    edge={seatInputInBody ? 'text' : undefined}
                    testID={selectionListTestId(resolvedTestId, 'filters-row')}
                />
            ) : null}
            {seatInputAsField ? props.inputAside ?? null : null}
            </View>
            {props.inputAccessoryRow ?? null}
        </View>
    ) : null;

    const listBody = (
        <SelectionListBody
            key={currentStep.id}
            surface={surface}
            step={currentStep}
            emptyQuery={filterQuery}
            onClearInput={handleClearInput}
            rootTestID={resolvedTestId}
            selectedOptionIds={selectedOptionIds}
            multiselectable={selection.kind === 'multiple'}
            plan={renderPlan}
            virtualizedOptionSource={virtualizedOptionSource}
            focusedOptionId={focusedOptionId}
            focusedOptionIndex={virtualizedOptionSource === undefined ? undefined : focus.focusedIndex}
            scrollTargetOptionId={bodyScrollTargetOptionId}
            listboxId={listboxId}
            accessibilityLabel={props.listAccessibilityLabel}
            onSelect={onSelect}
            onPushStep={handlePushStep}
            showsVerticalScrollIndicator={props.showsVerticalScrollIndicator === true}
            pagination={pagination}
            virtualizedViewportHeight={virtualizedViewportHeight}
            columnCount={columnCount}
            columnGapPx={columns?.columnGapPx}
            declaresColumns={columns !== undefined}
            sectionGrid={sectionGrid}
            optionPresentation={props.optionPresentation}
            selectionMark={rowSelectionMark}
            a11yPattern={popupA11yPattern}
            bodyHeader={hasScrollingSearch ? <>{props.bodyHeader}{searchHeaderZone}</> : props.bodyHeader}
            bodyFooter={props.bodyFooter}
            pageColumn={seatInputInBody}
            onBodySlotLayout={handleBodySlotLayout}
        />
    );
    const body = props.contentState !== undefined ? (
        <SelectionListCustomContent><View style={styles.content}>{props.contentState}</View></SelectionListCustomContent>
    ) : listBody;
    const transitioningBody = (
        <SlideTransitionSwitch
            contentKey={currentStep.id}
            direction={direction}
            blur={false}
            preset="routine"
            contentSized={useContentSizedFrame}
            testID={selectionListTestId(resolvedTestId, 'transition')}
        >
            {body}
        </SlideTransitionSwitch>
    );

    const contentZone = (
            <View
                testID={selectionListTestId(resolvedTestId, 'content')}
                style={useContentSizedFrame ? styles.contentSized : styles.content}
            >
                {disableTransitions ? (
                    body
                ) : (
                    // RUX-14: wrap the SlideTransitionSwitch in
                    // SelectionListAnimatedHeight so the OUTER container
                    // shrinks/grows in lockstep with the inner slide rather
                    // than snapping abruptly when the spring settles. The
                    // animator pins height to the previous step's measured
                    // natural height, animates to the new step's natural
                    // height (published from the single offscreen measure
                    // host above), and releases back to `auto` on
                    // completion. Reduced motion: snaps without animation.
                    <SelectionListAnimatedHeight
                        enabled={animateBodyHeight}
                        stepKey={currentStep.id}
                        measuredContentHeight={measuredCurrentStepBodyHeight}
                        style={useContentSizedFrame ? styles.contentSizedAnimatedHeight : undefined}
                        testID={selectionListTestId(resolvedTestId, 'animatedHeight')}
                    >
                        {transitioningBody}
                    </SelectionListAnimatedHeight>
                )}
            </View>
    );

    const footerZone = keyboardHintsEnabled || props.footerAction != null || props.pinnedRow != null ? (
        <View
            testID={selectionListTestId(resolvedTestId, 'footerFrame')}
            collapsable={false}
            onLayout={measureNativeHeight ? measuredPopoverHeight.onFooterLayout : undefined}
        >
            {props.pinnedRow}
            <SelectionListFooter
                testID={selectionListTestId(resolvedTestId, 'footer')}
                hints={footerHints}
                hardwareKeyboardAvailable={keyboardHintsEnabled}
                action={props.footerAction}
            />
        </View>
    ) : null;

    // Bottom placement seats the input last so it stays directly above the
    // software keyboard; the results region above it remains the single scroll
    // owner in both placements.
    const seatInputAtBottom = props.inputPlacement === 'bottom';
    // The column exists only while the active row has a detail to show: never an empty half-card.
    const detailPaneActive = props.detailPane !== undefined && detailPaneFits && focusedOption?.detailContent !== undefined;

    return (
        // A picker keeps its own look wherever it is placed: inline under a page list it resets to the
        // grouped anatomy exactly as `FloatingOverlay` does for popovers (I1).
        <SelectionListDetailPaneContext.Provider value={detailPaneActive}>
        <SelectionListThemeSurfaceContext.Provider value={props.themeSurface}>
        <SelectionListActivationCommandContext.Provider value={commandScope ? handleUiActivate : null}>
        {commandScope ? <SelectionListCommandHost commands={localCommands} contextKey={`${commandScope}:${currentStep.id}`}
            foregroundOverlay={props.currentUiContextForegroundOverlay} invokeRef={commandInvokeRef} /> : null}
        <ListPresentationProvider value="grouped">
        <SelectionListRosterContext.Provider value={props.roster === true}>
        <SelectionListPageTextEdgeContext.Provider value={seatInputInBody}>
        <SelectionListInputAttentionContext.Provider value={requestInputAttention}>
        <SelectionListPointerFocusContext.Provider value={focusOptionFromPointer}>
        <SelectionListExplicitRowFocusContext.Provider value={focus.hasExplicitRowFocus || searchCursorStepId === currentStep.id || cursorShownAtRest}>
        <SelectionListHostsRowControlsContext.Provider value={rowControlKeys}>
        <SelectionListLabelHighlightQueryContext.Provider value={
            props.highlightLabelQueryMatches === true && currentStep.disableInputFilter !== true
                ? (filterQuery.trim() || undefined)
                : undefined
        }>
        <SelectionListOptionTabBehaviorContext.Provider value={showSearchHeader ? 'input-owned' : 'roving'}>
        <View
            ref={props.rootRef}
            testID={resolvedTestId}
            {...(props.themeSurface ? { dataSet: { ...props.themeSurface.root, state: props.themeSurface.root.state ?? 'default' } } : {})}
            style={[containerStyle, themeSurfaceStyles.surface(themeSurfaceEnabled ? props.themeSurface?.root : undefined)]}
            pointerEvents={measuredPopoverHeight.hidden ? 'none' : undefined}
            onLayout={handleContainerLayout}
            {...listKeyHandler}
            {...(IS_WEB ? ({ onMouseMove: handlePointerMove } as Record<string, unknown>) : {})}
        >
            {renderMeasureHost ? (
                <SelectionListMeasureHost
                    rootTestID={resolvedTestId}
                    onMeasureLayout={handleBodyMeasureLayout}
                    measureMaxHeight={props.maxHeight}
                >
                    {measureBody}
                </SelectionListMeasureHost>
            ) : null}
            <PoliteAccessibilityStatus
                announcement={statusAnnouncement?.message ?? ''}
                transitionKey={statusAnnouncement?.transitionKey ?? 'idle'}
                statusTestID={selectionListTestId(resolvedTestId, 'status')}
            />
            {seatInputAtBottom || seatInputInBody ? null : searchHeaderZone}
            {detailPaneActive ? (
                <View style={styles.contentWithDetail}>
                    <View style={styles.contentBesideDetail}>{contentZone}</View>
                    <View
                        testID={selectionListTestId(resolvedTestId, 'detail')}
                        style={[styles.detailPane, { width: props.detailPane!.widthPx }]}
                    >
                        {renderSelectionListAccessory(focusedOption?.detailContent) ?? null}
                    </View>
                </View>
            ) : contentZone}
            {footerZone}
            {seatInputAtBottom ? searchHeaderZone : null}
        </View>
        </SelectionListOptionTabBehaviorContext.Provider>
        </SelectionListLabelHighlightQueryContext.Provider>
        </SelectionListHostsRowControlsContext.Provider>
        </SelectionListExplicitRowFocusContext.Provider>
        </SelectionListPointerFocusContext.Provider>
        </SelectionListInputAttentionContext.Provider>
        </SelectionListPageTextEdgeContext.Provider>
        </SelectionListRosterContext.Provider>
        </ListPresentationProvider>
        </SelectionListActivationCommandContext.Provider>
        </SelectionListThemeSurfaceContext.Provider>
        </SelectionListDetailPaneContext.Provider>
    );
}
