import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { HappierPressable } from '@happier-dev/plugin-ui/presentation';
import type { AuthoredExecutableParticipantSelectionV1, ExecutableParticipantSelectionV1 } from '@happier-dev/protocol/discussions/executableParticipants';
import type { WorkflowProjectTargetV1 } from '@happier-dev/protocol/workflows/workflowWorkspaceV1';
import { useExecutableParticipantSections, useExecutableParticipantDiscovery, useExecutableParticipantSectionsFromDiscovery,
    executableParticipantOptionId, resolveNewParticipantPlace, type ExecutableParticipantDiscovery } from '@/components/discussions/useExecutableParticipantSections';
import { useDiscussionWorkflowProject } from '@/components/discussions/useDiscussionWorkflowProject';
import { WorkflowProjectTargetControl } from '@/components/workflows/editor/WorkflowProjectTargetControl';
import { SelectionList, type SelectionListFilter, type SelectionListOption, type SelectionListSectionDescriptor, type SelectionListStep } from '@/components/ui/selectionList';
import { SelectionListFilterChips } from '@/components/ui/selectionList/SelectionListFilterChips';
import { SelectionListTileFactButton } from '@/components/ui/selectionList/SelectionListTile';
import { filterSelectionListSections } from '@/components/ui/selectionList/filterSelectionListSections';
import { SELECTION_LIST_TILE_COLUMNS } from '@/components/ui/selectionList/_constants';
import { FieldItem } from '@/components/ui/forms/FieldItem';
import { FieldTextInput } from '@/components/ui/forms/FieldTextInput';
import { Icon, ICON_SIZE } from '@/components/ui/icons/Icon';
import { AgentInputContentPopover } from '@/components/sessions/agentInput/components/AgentInputContentPopover';
import { renderDropdownItemTriggerRightElement } from '@/components/ui/forms/dropdown/renderDropdownItemTriggerRightElement';
import { resolveFieldBoxColors } from '@/components/ui/forms/fieldBox';
import { ContextualStartLabel } from './ContextualStartLabel';
import { useParticipantStartAsSections, useParticipantStartAsSources, type ParticipantStartAsInput } from './useParticipantStartAs';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { useMachineListForServer } from '@/sync/domains/state/storage';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { getPermissionModeLabelForAgentType } from '@/sync/domains/permissions/permissionModeOptions';
import { isPermissionMode } from '@/sync/domains/permissions/permissionTypes';
import { formatPathRelativeToHome } from '@/utils/sessions/formatPathRelativeToHome';
import { SessionAgentCatalogIdentityIcon } from '@/components/sessions/presentation/SessionAgentCatalogIdentityIcon';
import { useDetailsTabPresentationField } from '@/components/appShell/panes/details/workspace/detailsTabLifetime';
import { resolveExecutableModelParticipantDisplay, useExecutableParticipantLabels } from './useExecutableParticipantLabel';
import { t } from '@/text';
import { isWorkflowProjectTarget } from '@/sync/domains/workflows/workflowProjectTarget';
import { retainShallow } from '@/sync/domains/state/structuralSharing';
import { StatusPill } from '@/components/ui/status/StatusPill';
import { CollectionViewSwitch } from '@/components/ui/lists/collection/CollectionViewSwitch';
import { useParticipantPickerPresentation } from '@/components/ui/lists/collection/useCollectionDisplayOptions';

type WhoInput = Parameters<typeof useExecutableParticipantSections>[0];
export type ContextualStartComposerInput = Omit<WhoInput, 'onChoose'> & Readonly<{
    onChoose: (selection: AuthoredExecutableParticipantSelectionV1, facts?: Readonly<{ bot: boolean }>) => void;
    /** A host-owned search field and the Who list share this query. */
    onQueryChange?: (query: string) => void;
    excludeSessionId?: string;
    selected: readonly AuthoredExecutableParticipantSelectionV1[];
    /** Saved Roles and Presets the host takes, each its own kind. A host that owns one place for them supplies it. */
    startAs?: Pick<ParticipantStartAsInput, 'kinds' | 'answersOnly'> & Partial<ParticipantStartAsInput>;
    onReplace: (previous: ExecutableParticipantSelectionV1, next: ExecutableParticipantSelectionV1) => void;
    question: string;
    onQuestionChange: (question: string) => void;
    showWhere: boolean;
    onProject: (project: WorkflowProjectTargetV1 | null) => void;
    initialTarget?: WorkflowProjectTargetV1;
}>;

/** Discovery for the full participant flow. Run supplies its already-owned choices instead. */
export function useContextualStartParticipantSource(input: ContextualStartComposerInput) {
    const [readinessSessionId, setReadinessSessionId] = React.useState<string | null>(null);
    const discovery = useExecutableParticipantDiscovery({ ...input, readinessSessionId,
        onReadinessSessionChange: setReadinessSessionId });
    const { launchMachines } = discovery;
    const { accountLifetime, consumerSessionId, preferredMachineId } = input;
    const { scope } = accountLifetime;
    const placement = React.useCallback(() => {
        const place = resolveNewParticipantPlace({ scope, launchMachines, consumerSessionId, preferredMachineId });
        return place && { executionTarget: { serverId: scope.serverId, machineId: place.machineId }, directory: place.directory
            ? { kind: 'path' as const, path: place.directory } : { kind: 'managed' as const } };
    }, [consumerSessionId, launchMachines, preferredMachineId, scope]);
    const place = input.enabled ? resolveNewParticipantPlace({ scope, launchMachines, consumerSessionId, preferredMachineId }) : null;
    const sources = useParticipantStartAsSources(accountLifetime, place?.machineId ?? null,
        input.enabled && input.startAs !== undefined);
    return useContextualStartParticipantSourceFromDiscovery({ ...input,
        ...(input.startAs ? { startAs: { sources, placement: place && placement, canStart: place?.ready, ...input.startAs } } : {}) }, discovery);
}

/** Bind one picker's authored choices to discovery shared by all steps of its start. */
export function useContextualStartParticipantSourceFromDiscovery(input: ContextualStartComposerInput,
    discovery: ExecutableParticipantDiscovery) {
    const [query, setQuery] = React.useState('');
    // A one-off agent starts where the host's saved Roles and Presets do.
    const named = typeof input.startAs?.placement === 'object' ? input.startAs.placement : null;
    const place = named && { machineId: named.executionTarget.machineId,
        ...(named.directory.kind === 'path' ? { directory: named.directory.path } : {}) };
    const who = useExecutableParticipantSectionsFromDiscovery({ ...input, place, query: input.query ?? query }, discovery);
    const where = useDiscussionWorkflowProject(input.accountLifetime, input.enabled && input.showWhere, input.initialTarget);
    const { onProject } = input;
    React.useEffect(() => {
        if (input.enabled && input.showWhere) onProject(where.project && isWorkflowProjectTarget(where.project) ? where.project : null);
    }, [input.enabled, input.showWhere, onProject, where.project]);
    const { startAs } = input;
    const startAsSections = useParticipantStartAsSections(startAs?.sources && startAs.placement
        ? { kinds: startAs.kinds, answersOnly: startAs.answersOnly, sources: startAs.sources, placement: startAs.placement, canStart: startAs.canStart,
            includePresetEngineFallback: startAs.includePresetEngineFallback } : undefined,
    input.query ?? query, input.selected, input.onChoose);
    const sections = React.useMemo(() => [...startAsSections, ...[...(who.peopleSection ? [who.peopleSection] : []), ...[...who.sections]
            .sort((a, b) => Number(a.id !== 'agents-models') - Number(b.id !== 'agents-models')).map(section => ({ ...section,
            // Each kind is its own section under its heading (`ContextualStartComposerBody`); a Bot's pill goes.
            options: section.options.filter(option => option.id !== `session:${input.excludeSessionId}`).map(option => ({
                ...option, titleAccessory: undefined,
                ...(option.id.startsWith('session:') ? { testID: `second-opinion.reviewer:${option.id.slice('session:'.length)}` } : {}),
            })),
        }))].map(section => ({ category: section.id === 'people' ? 'person' as const
            : section.id === 'agents-models' ? 'newAgent' as const
                : section.id === 'agents-bots' ? 'bot' as const : 'session' as const, section }))],
    [input.excludeSessionId, startAsSections, who.peopleSection, who.sections]);
    const selectedIds = React.useMemo(() => new Set([
        ...input.selected.flatMap(selection => {
            const id = executableParticipantOptionId(selection);
            return id ? [id] : [];
        }),
        ...(input.people?.chosen.map(principal => principal.key) ?? []),
    ]), [input.people?.chosen, input.selected]);
    return {
        enabled: input.enabled, busy: input.busy,
        sections,
        selectedIds,
        participants: { input, who },
        search: { value: input.query ?? query, onChange: input.onQueryChange ?? setQuery },
        question: { value: input.question, onChange: input.onQuestionChange },
        where: input.showWhere ? { accountLifetime: input.accountLifetime, ...where, testIDPrefix: 'second-opinion' } : null,
    } satisfies ContextualStartSource;
}

export type ContextualStartAdmissibleSet = Readonly<{
    /** `engine`: review engines a Reviews start offers beside agents (Reviews lab start-who). */
    who: readonly ('role' | 'preset' | 'newAgent' | 'session' | 'bot' | 'person' | 'engine')[];
    machine: 'select' | 'fixed';
    folder: 'select' | 'fixed';
}>;

export type ContextualStartSource = Readonly<{
    enabled: boolean;
    busy?: boolean;
    /** Some choices are still being read, so an empty list doesn't yet say there is nothing. */
    loading?: boolean;
    sections: readonly Readonly<{ category: ContextualStartAdmissibleSet['who'][number]; section: SelectionListSectionDescriptor }>[];
    selectedIds: ReadonlySet<string>;
    participants?: Readonly<{ input: ContextualStartComposerInput; who: ReturnType<typeof useExecutableParticipantSections> }>;
    search?: Readonly<{ value: string; onChange: (value: string) => void }>;
    question?: Readonly<{ value: string; onChange: (value: string) => void }>;
    where: (Pick<React.ComponentProps<typeof WorkflowProjectTargetControl>, 'accountLifetime' | 'target' | 'machineName' | 'machines' | 'machineHomeDir' | 'testIDPrefix'>
        & Readonly<{ choose?: React.ComponentProps<typeof WorkflowProjectTargetControl>['onChange'] }>) | null;
}>;

/** One admissibility decision and one presentation over the domain owner's supplied choices. */
export function useContextualStartComposer(source: ContextualStartSource, admissible: ContextualStartAdmissibleSet): {
    source: ContextualStartSource;
    admissible: ContextualStartAdmissibleSet;
    where: ContextualStartSource['where'];
    rootStep: SelectionListStep;
    selectedIds: ContextualStartSource['selectedIds'];
} {
    const rootStep = React.useMemo<SelectionListStep>(() => {
        const sections = source.sections.filter(entry => admissible.who.includes(entry.category)).map(entry => entry.section);
        return { id: 'contextual-start-who', sections,
            inputPlaceholder: sections.some(section => section.kind === 'dynamic')
                ? t('session.collaboration.discussion.manage.invitePlaceholder') : undefined,
            // Nothing typed is not a search: an empty list says there is no one to choose yet, and No matches is
            // kept for a search that found nothing.
            emptyStateLabel: t(source.loading ? 'common.loading' : 'session.collaboration.discussion.controls.whoEmpty'),
            emptyStateForQuery: () => ({ label: t(source.loading ? 'common.loading' : 'selectionList.emptyMatch') }),
        };
    }, [admissible.who, source.loading, source.sections]);
    const previousWhere = React.useRef(source.where);
    const where = source.where === null ? null : retainShallow(previousWhere.current ?? undefined, source.where);
    React.useLayoutEffect(() => { previousWhere.current = where; }, [where]);
    const retained = React.useRef({ rootStep, target: where?.target, machineName: where?.machineName });
    React.useLayoutEffect(() => {
        if (source.enabled) retained.current = { rootStep, target: where?.target, machineName: where?.machineName };
    }, [source.enabled, rootStep, where?.target, where?.machineName]);
    const displayRoot = React.useMemo(() => {
        const current = source.enabled ? rootStep : retained.current.rootStep;
        return source.enabled && !source.busy ? current : ({ ...current,
        sections: current.sections.map(section => section.kind === 'static'
            ? { ...section, options: section.options.map(option => ({ ...option, disabled: true })) }
            : { ...section, resolve: async () => ({ options: [] }) }),
        });
    }, [source.busy, source.enabled, rootStep]);
    const displayWhere = React.useMemo(() => where && (source.enabled ? where : { ...where,
        target: retained.current.target, machineName: retained.current.machineName ?? null }), [source.enabled, where]);
    return { source, admissible, where: displayWhere, rootStep: displayRoot, selectedIds: source.selectedIds };
}

export type ContextualStartComposerModel = ReturnType<typeof useContextualStartComposer>;

/** The same placement presentation and admissibility for a combined composer or Review's stepped body. */
export function ContextualStartWhere({ model, presentation = 'inline', part }: Readonly<{
    model: Pick<ContextualStartComposerModel, 'where' | 'admissible'> & Readonly<{ source: Pick<ContextualStartSource, 'enabled' | 'busy'> }>;
    /** `chip`: bordered chips on one line, for a sheet footer's Machine (lab `start-sheet`). */
    presentation?: 'inline' | 'chip';
    /** One half of a place the person chooses, for a sheet that keeps the Machine in its footer and the folder in its body. */
    part?: 'machine' | 'folder' }>) {
    const { source, where } = model;
    const busy = !source.enabled || source.busy === true;
    return where ? <WorkflowProjectTargetControl presentation={presentation} part={part} accountLifetime={where.accountLifetime}
        target={where.target} machineName={where.machineName} machineHomeDir={where.machineHomeDir}
        machines={busy || model.admissible.machine === 'fixed' ? undefined : where.machines}
        directoryEditable={!busy && model.admissible.folder === 'select'}
        onChange={busy || model.admissible.folder === 'fixed' ? undefined : where.choose} testIDPrefix={where.testIDPrefix} /> : null;
}

/**
 * The folded Who list (lab flows `ask`): one ready pick of each kind, about four in all, so the question and what they
 * can read stay in reach without scrolling. Presentation only; the owner's ranking decides which ones.
 */
const WHO_PREVIEW = { picks: 4, whole: 6 } as const;

/**
 * What a kind's owner already knows about its choice: `pick: false` says it isn't ready, or that this start can't tell
 * it is one for the job. It then waits in Show all instead of standing among the folded picks.
 */
export type WhoChoiceFacts = Readonly<{ pick?: boolean }>;
const isReadyPick = (option: SelectionListOption & WhoChoiceFacts) => option.pick !== false;

/** One row's kind in words, where the short list mixes kinds without their headings (lab T3-A). */
const WHO_KIND_LABEL_KEYS = {
    role: 'artifacts.teamReferences.kinds.role', preset: 'artifacts.teamReferences.kinds.preset',
    session: 'session.collaboration.discussion.participants.session', bot: 'sessionsList.conditionBot',
} as const;

/** From here on a list is long enough for its own search and kind chips in the short form. */
const WHO_SHORT_TOOLS_FROM = 10;

/**
 * The first choice a start may suggest by itself: the first ready one, in the list's own order. `null` while a kind that
 * comes earlier is still being read, and for a person, who is only ever chosen by hand.
 */
export function firstReadyWhoOption(source: Pick<ContextualStartSource, 'sections'>): SelectionListOption | null {
    for (const kind of WHO_SECTION_ORDER) {
        for (const { category, section } of source.sections) {
            if (category !== kind || kind === 'person' || section.kind !== 'static') continue;
            const found = section.options.find(option => !isWhoListRow(option) && isReadyPick(option) && !option.disabled && option.onSelect);
            if (found) return found;
            if (section.status?.kind === 'loading' || section.options.some(option => option.id === 'sessions:loading')) return null;
        }
    }
    return null;
}

/**
 * Under All the list is sectioned by kind, each under its owner's heading, in this order and only when it has choices
 * (owner ruling F17 2026-12-20: Roles, Presets, Sessions, Bots, People, Engines). A kind's chip shows it without one.
 */
const WHO_SECTION_ORDER = ['role', 'preset', 'newAgent', 'session', 'bot', 'person', 'engine'] as const;

/**
 * The list's own rows: Show all, Add an agent, and a Session list's state line ("Loading sessions…", More). They stay
 * rows under the tiles, in one section of their own; a choice that only opens its fix stays a tile.
 */
const isWhoCommand = (option: SelectionListOption) => option.id.startsWith('who:');
const isWhoState = (option: SelectionListOption) => option.id.startsWith('sessions:');
const isWhoListRow = (option: SelectionListOption) => isWhoCommand(option) || isWhoState(option);

/** A section's own state rows (More, Loading sessions…) stay right under its tiles; Show all and Add an agent end the list. */
function splitWhoCommands(sections: readonly SelectionListSectionDescriptor[]): SelectionListSectionDescriptor[] {
    const commands: SelectionListOption[] = [];
    const tiles = sections.flatMap((section): SelectionListSectionDescriptor[] => {
        if (section.kind !== 'static') return [section];
        const own = section.options.filter(option => !isWhoListRow(option));
        const state = section.options.filter(isWhoState).map(option => ({ ...option, command: true }));
        commands.push(...section.options.filter(isWhoCommand));
        return [
            ...(own.length > 0 || section.options.length === 0 ? [{ ...section, options: own }] : []),
            ...(state.length > 0 ? [{ kind: 'static' as const, id: `${section.id}:state`, options: state }] : []),
        ];
    });
    return commands.length > 0 ? [...tiles, { kind: 'static', id: 'who:commands', options: commands }] : tiles;
}

/**
 * The Who tiles for a host that draws them inside its own list under its one search (a share sheet): each agent
 * section's choices as tiles, and the list's own rows (Add an agent, a Session list's state) as rows after them.
 */
export function presentWhoSectionsAsTiles(sections: readonly SelectionListSectionDescriptor[]): SelectionListSectionDescriptor[] {
    return splitWhoCommands(sections).map(section => section.kind === 'static' && section.options.some(option => option.command !== true)
        ? { ...section, optionPresentation: 'tile' as const } : section);
}

/**
 * The Who list's filter chips (lab presets-crews-final pcWho: All · Roles · Presets · Sessions · Bots · People ·
 * Engines, each only where the host offers it). A one-off agent has no chip: it is made with Add an agent, not found.
 */
type WhoFilter = 'all' | 'role' | 'preset' | 'session' | 'bot' | 'person' | 'engine';
const WHO_FILTER_KINDS = ['role', 'preset', 'session', 'bot', 'person', 'engine'] as const;
const WHO_FILTER_LABEL_KEYS = {
    all: 'session.collaboration.discussion.controls.whoFilterAll',
    role: 'newSession.startAs.rolesTitle',
    preset: 'newSession.startAs.presetsTitle',
    session: 'session.collaboration.discussion.controls.whoFilterSessions',
    bot: 'session.collaboration.discussion.controls.whoFilterBots',
    person: 'session.collaboration.discussion.controls.whoFilterPeople',
    engine: 'session.collaboration.discussion.controls.whoFilterEngines',
} as const;

type ModelSelection = Extract<ExecutableParticipantSelectionV1, { kind: 'model' }>;

/** Which tile's options are open: read by its fact line alone, so opening one never rebuilds the list. */
const WhoOpenOptionsContext = React.createContext<string | null>(null);

function WhoFactButton(props: Omit<React.ComponentProps<typeof SelectionListTileFactButton>, 'expanded'> & Readonly<{ optionId: string }>) {
    const { optionId, ...button } = props;
    return <SelectionListTileFactButton {...button} expanded={React.useContext(WhoOpenOptionsContext) === optionId} />;
}

/**
 * Shared fields only; the host retains its existing admission controller and typed result adapter.
 * Lab dpRev: one Who list of what exists (Sessions, Bots, People, each naming its type); agents the
 * person adds lead it, checked, their recipe as the row's line with Change. "Add an agent" is the last
 * row and "+ Add agent" sits at the label's end (owner ruling: both stay); both open the same composer chips
 * under the list.
 * Change opens that recipe there too and sets the question aside until it closes.
 */
export function ContextualStartComposerBody({ model, whoLabel, whoHint, question, whoContent, whoAccessory, details, presentationKey, whoCommandScope, choice = 'multiple', form = 'full' }: Readonly<{
    model: ContextualStartComposerModel;
    /**
     * `short` (lab T3-A): a few mixed rows, each naming its kind, as a list until the person sets tiles; the search,
     * the kind chips and the list or tiles switch come with Show all, and only where there is enough to search. For a
     * start that is one quick wish beside other work.
     */
    form?: 'full' | 'short';
    /**
     * `single`: the host keeps one choice (`selectedIds` holds at most one) and replaces it from each tile's
     * `onSelect`. Tiles draw no box; the chosen tile stays marked in the list (lab presets-crews-final pcWho).
     */
    choice?: 'multiple' | 'single';
    /** The host's stable step identity within its Details tab, when responsive presenters remount. */
    presentationKey?: string;
    whoCommandScope?: string;
    /** The host's word for the list ("Who reviews" on a Reviews start); "Who answers" otherwise. */
    whoLabel?: string;
    /** A quiet note at the Who label's trailing edge ("Pick two or more to run Fresh opinions"). */
    whoHint?: string | null;
    /** A host's rich draft editor occupies the same question position as the plain text field. */
    question?: React.ReactNode;
    whoContent?: React.ReactNode;
    whoAccessory?: Readonly<{ label: string; render: (close: () => void) => React.ReactNode }>;
    details?: ReadonlyMap<string, () => React.ReactNode>;
}>) {
    const { theme } = useUnistyles();
    const { source } = model;
    const { participants } = source;
    const busy = !source.enabled || source.busy === true;
    const [detailId, setDetailId] = React.useState<string | null>(null);
    // A tile's fact line opens its options in the shared anchored popover (owner ruling F17), hanging from that line.
    const factAnchors = React.useRef(new Map<string, View | null>());
    const optionsAnchorRef = React.useRef<View | null>(null);
    const [optionsId, setOptionsId] = React.useState<string | null>(null);
    const openOptions = React.useCallback((id: string) => {
        optionsAnchorRef.current = factAnchors.current.get(id) ?? null;
        setOptionsId(id);
    }, []);
    const short = form === 'short';
    const [presentation, setPresentation] = useParticipantPickerPresentation(short ? 'table' : 'grid');
    const grid = presentation === 'grid';
    const [accessoryOpen, setAccessoryOpen] = React.useState(false);
    const accessoryAnchorRef = React.useRef<View | null>(null);
    const closeAccessory = React.useCallback(() => setAccessoryOpen(false), []);
    const single = choice === 'single';
    const keepsPlace = single || short;
    const [showingAll, setShowingAll] = React.useState(false);
    const [localWhoFilter, setLocalWhoFilter] = React.useState<WhoFilter>('all');
    const tabFilter = useDetailsTabPresentationField(presentationKey ? `contextual-start:${presentationKey}:who-filter` : null);
    const whoFilter = tabFilter ? WHO_FILTER_KINDS.find(kind => kind === tabFilter.value) ?? 'all' : localWhoFilter;
    const setWhoFilter = tabFilter?.setValue ?? setLocalWhoFilter;
    const whoQuery = source.search?.value ?? '';
    // The tiles only ask which agents have a setup to open; a host that rebuilds its map each edit keeps them.
    const detailIdsKey = details ? [...details.keys()].join('\n') : '';
    const detailIds = React.useMemo(() => new Set(detailIdsKey === '' ? [] : detailIdsKey.split('\n')), [detailIdsKey]);
    // A pane that left (its setup finished) closes for good, so its row doesn't reopen by itself.
    React.useEffect(() => { setDetailId(current => current !== null && !detailIds.has(current) ? null : current); }, [detailIds]);
    // Whether the open recipe adds an agent or changes a chosen one. Presentation only: the recipe
    // and its value stay with the participant owner.
    const [recipe, setRecipe] = React.useState<'add' | 'change' | null>(null);
    const editor = participants?.who.recipeEditor ?? null;
    const openRecipe = editor ? recipe : null;
    const onChoose = participants?.input.onChoose;
    const onReplace = participants?.input.onReplace;
    const editModel = participants?.who.editModel;
    const addAgent = model.admissible.who.includes('newAgent') ? participants?.who.addAgent ?? null : null;
    const startAdd = React.useCallback(() => { setRecipe('add'); addAgent?.(); }, [addAgent]);

    // Agents the person added are rows of the list (lab dpRev `two`): their name and Machine list are read here,
    // once, so the list's own rows can carry them.
    const addedSelections = React.useMemo(() => (participants?.input.selected ?? [])
        .filter((selection): selection is ModelSelection => selection.kind === 'model'), [participants?.input.selected]);
    const addedServerId = addedSelections[0]?.launch.executionTarget.serverId ?? null;
    const addedLabels = useExecutableParticipantLabels(addedSelections, addedServerId, addedSelections.length > 0);
    const addedMachines = useMachineListForServer(addedServerId ?? '', addedSelections.length > 0);
    const display = React.useMemo(() => {
        const categoryOf = new Map(source.sections.map(entry => [entry.section.id, entry.category] as const));
        const agentSections = model.rootStep.sections.filter(section => categoryOf.get(section.id) !== 'person');
        const peopleSections = model.rootStep.sections.filter(section => categoryOf.get(section.id) === 'person');
        // Agents the person added lead the list, checked, their recipe as the row's line and Change at its end.
        const added = addedSelections;
        const addedOptions: SelectionListOption[] = added.map((selection, index) => {
            const { launch } = selection;
            const shown = resolveExecutableModelParticipantDisplay(launch, addedMachines ?? []);
            return {
                id: `who:added:${index}`, testID: 'second-opinion.selected-model-row',
                icon: <SessionAgentCatalogIdentityIcon agentId={shown.agentId ?? launch.agentTarget.identity.localId}
                    machineId={launch.executionTarget.machineId} serverId={launch.executionTarget.serverId} size={ICON_SIZE.md} />,
                label: addedLabels[index] ?? t('session.collaboration.discussion.heldParticipant'),
                // A list row says its recipe once, in the line that opens it.
                subtitle: grid ? formatRecipeSummary(launch, addedMachines ?? []) : undefined,
                disabled: busy, onSelect: () => onChoose?.(selection),
                // The tile's fact line is its recipe, and opens it (lab qa-1216: the line opens the setup).
                rightAccessoryOutsidePressable: true,
                rightAccessory: <View collapsable={false} ref={node => { factAnchors.current.set(`who:added:${index}`, node); }}>
                    <WhoFactButton optionId={`who:added:${index}`} testID="second-opinion.change-model"
                        label={formatRecipeSummary(launch, addedMachines ?? []) || t('common.change')}
                        accessibilityLabel={t('common.change')}
                        disabled={busy || openRecipe !== null}
                        onPress={() => { openOptions(`who:added:${index}`); setRecipe('change');
                            editModel?.(selection, next => onReplace?.(selection, next)); }} /></View>,
            };
        });
        const addRow: SelectionListOption | null = addAgent ? {
            id: 'who:add-agent', testID: 'contextual-start-add-agent', command: true,
            icon: <Icon name="plus" size={ICON_SIZE.md} color={theme.colors.text.secondary} />,
            label: t('session.collaboration.discussion.secondOpinion.addAgent'),
            subtitle: short ? undefined : t('session.collaboration.discussion.controls.addAgentLine'),
            disabled: busy || openRecipe !== null, onSelect: startAdd,
        } : null;
        const addSection: SelectionListSectionDescriptor[] = addRow ? [{ kind: 'static', id: 'who:add', options: [addRow] }] : [];
        // The section heading names the kind, so a tile's line is its own fact. A list row keeps its mark inline, its
        // name and that one fact line at its end.
        const decorate = (option: SelectionListOption): SelectionListOption => {
            const fact = option.subtitle;
            if (!detailIds.has(option.id)) return grid || short || option.command || !fact ? option : { ...option, subtitle: undefined,
                rightAccessory: <Text style={styles.rowFact} numberOfLines={1}>{fact}</Text> };
            const toggle = () => { openOptions(option.id); setDetailId(current => current === option.id ? null : option.id); };
            // A choice that cannot run yet (an Agent not ready on the Machine) is fixed from its line, in amber; the
            // tile itself opens the same fix. Otherwise the line opens its options (owner ruling F17).
            const fixes = !option.onSelect && !option.openStep;
            const decoration = { ...(grid || short ? {} : { subtitle: undefined }), rightAccessoryOutsidePressable: true,
                rightAccessory: <View collapsable={false} ref={node => { factAnchors.current.set(option.id, node); }}>
                    <WhoFactButton optionId={option.id} testID={`contextual-start-change:${option.id}`}
                        label={fact || t('common.change')} accessibilityLabel={t('common.change')}
                        tone={fixes ? 'attention' : undefined}
                        disabled={busy || (option.disabled && !fixes)} onPress={toggle} /></View> };
            return option.onSelect || option.openStep ? { ...option, ...decoration }
                : { ...option, ...decoration, command: true, onSelect: toggle };
        };
        // Under All each kind keeps its owner's heading; under its own chip the kind goes without saying.
        const decorateSection = (section: SelectionListSectionDescriptor, headed: boolean): SelectionListSectionDescriptor => section.kind === 'static'
            ? { ...section, title: headed ? section.title : undefined, rightAccessory: undefined, count: undefined,
                options: section.options.map(decorate) }
            : headed ? section : { ...section, title: undefined };
        const rank = (id: string) => WHO_SECTION_ORDER.indexOf(categoryOf.get(id) ?? 'session');
        const byKind = (sections: readonly SelectionListSectionDescriptor[]) => [...sections].sort((a, b) => rank(a.id) - rank(b.id));
        // Whoever is chosen stands first, before the kinds (lab `review-pane`): the agents the person added, then the
        // chosen rows. A host with one choice keeps its tiles in place and marks the one taken.
        const chosenFirst = (options: readonly SelectionListOption[]): SelectionListSectionDescriptor[] =>
            addedOptions.length + options.length === 0 ? []
                : [{ kind: 'static', id: 'who:chosen', options: [...addedOptions, ...options.map(decorate)] }];
        const selectedIds = new Set([...model.selectedIds, ...addedOptions.map(option => option.id)]);
        const isState = (option: SelectionListOption) => option.id.startsWith('sessions:');
        const candidates = agentSections.flatMap(section => section.kind === 'static'
            ? section.options.filter(option => !isState(option)).map(option => ({ option, sectionId: section.id,
                category: categoryOf.get(section.id) ?? 'session' }))
            : []);
        const peopleChosen = (participants?.input.people?.chosen.length ?? 0) > 0;
        // A kind's chip narrows the list to that kind, whole: people, or one kind of agent row.
        if (whoFilter !== 'all') {
            const sections = whoFilter === 'person' ? peopleSections.map(section => decorateSection(section, false)) : [...agentSections
                .filter(section => categoryOf.get(section.id) === whoFilter)
                .map(section => decorateSection(section, false)), ...addSection];
            return { step: { ...model.rootStep, sections: splitWhoCommands(sections) }, selectedIds };
        }
        // A short list shows whole, people after it; only a longer one folds (people then wait inside Show all).
        // A search reaches every row, so it never searches only the folded picks.
        const foldable = (short || candidates.length > WHO_PREVIEW.whole) && whoQuery.trim() === '';
        if (showingAll || !foldable || (short && peopleChosen)) {
            // A long open list keeps whoever is chosen at its top too, in sight wherever the choice was made.
            const leads = (option: SelectionListOption) => foldable && !keepsPlace && selectedIds.has(option.id);
            const kinds = byKind([...agentSections, ...peopleSections]).flatMap(section => {
                const rest = section.kind === 'static' && section.options.some(leads)
                    ? { ...section, options: section.options.filter(option => !leads(option)) } : section;
                return rest !== section && rest.kind === 'static' && rest.options.length === 0 ? [] : [decorateSection(rest, true)];
            });
            return { step: { ...model.rootStep, sections: [
                ...chosenFirst(candidates.map(candidate => candidate.option).filter(leads)),
                ...splitWhoCommands([...kinds, ...addSection])] }, selectedIds };
        }
        // Lab flows `ask`: a short mixed list of top picks. Whatever is chosen leads, then one ready choice of each
        // kind, in the order the owner already ranks them.
        const shown = new Set<string>();
        const top: Array<Readonly<{ option: SelectionListOption; sectionId: string }>> = [];
        const pinnedOf = new Map<string, number>();
        const lead: SelectionListOption[] = [];
        for (const { option, category, sectionId } of candidates) {
            if (!selectedIds.has(option.id)) continue;
            shown.add(option.id);
            if (keepsPlace) top.push({ option, sectionId }); else lead.push(option);
            pinnedOf.set(category, (pinnedOf.get(category) ?? 0) + 1);
        }
        // A chosen row counts toward its kind, so the picks stay mixed (lab: chosen model, model, Session, Bot).
        const offers = candidates.filter(({ option }) => !shown.has(option.id));
        const ready = offers.filter(({ option }) => isReadyPick(option));
        // Nothing ready: the first ones still lead to what they need. A short list fills up with each kind's next choice.
        const queues = WHO_SECTION_ORDER.map(kind => ({ kind,
            waiting: (ready.length > 0 || shown.size > 0 ? ready : offers).filter(entry => entry.category === kind) }));
        for (let round = 1; queues.some(queue => queue.waiting.length > 0) && (round === 1 || shown.size < WHO_PREVIEW.picks); round += 1) {
            for (const { kind, waiting } of queues) {
                if ((pinnedOf.get(kind) ?? 0) >= round || (round > 1 && shown.size >= WHO_PREVIEW.picks)) continue;
                const next = waiting.shift();
                if (next) { shown.add(next.option.id); top.push(next); }
            }
        }
        const stateRows = agentSections.flatMap(section => section.kind === 'static'
            ? section.options.filter(option => isState(option) && option.id !== 'sessions:more') : []);
        const showAll: SelectionListOption = {
            id: 'who:show-all', testID: 'second-opinion.reviewers-more', command: true,
            icon: <Icon name="caret-down" size={ICON_SIZE.md} color={theme.colors.text.secondary} />,
            label: t('session.collaboration.discussion.secondOpinion.showAllReviewers', { count: candidates.length }),
            disabled: busy, onSelect: () => setShowingAll(true),
        };
        if (short) {
            const labelKeys: Partial<Record<typeof candidates[number]['category'], typeof WHO_KIND_LABEL_KEYS[keyof typeof WHO_KIND_LABEL_KEYS]>> = WHO_KIND_LABEL_KEYS;
            const picks = byKind(agentSections).flatMap(section => candidates
                .filter(entry => entry.sectionId === section.id && shown.has(entry.option.id)).map(({ option, category }) => {
                    const key = labelKeys[category];
                    return { ...decorate(option), ...(key ? { titleAccessory: <StatusPill variant="neutral" hideDot labelVariant="phrase" label={t(key)} /> } : {}) };
                }));
            // Everything else, people included, waits behind one row; with nothing else to list it names the people.
            const more = candidates.length > shown.size ? showAll : peopleSections.length === 0 ? null
                : { ...showAll, label: t(WHO_FILTER_LABEL_KEYS.person) };
            return { step: { ...model.rootStep, inputPlaceholder: undefined, sections: [
                { kind: 'static' as const, id: 'who:picks', options: [...addedOptions, ...picks] },
                ...agentSections.filter(section => section.kind === 'static' && section.status?.kind === 'failed').map(section => decorateSection(section, true)),
                { kind: 'static' as const, id: 'who:commands', options: [...stateRows, ...(more ? [more] : []), ...(addRow ? [addRow] : [])] },
            ] }, selectedIds };
        }
        // The picks keep their kinds' sections and headings, in the owner's order within each.
        const topSections = byKind(agentSections).flatMap((section): SelectionListSectionDescriptor[] => {
            const picks = top.filter(entry => entry.sectionId === section.id).map(entry => entry.option);
            if (picks.length > 0) return [decorateSection({ kind: 'static', id: section.id, title: section.title, options: picks }, true)];
            // A kind that failed to load says so with its Retry, folded or not.
            return section.kind === 'static' && section.status?.kind === 'failed' ? [decorateSection(section, true)] : [];
        });
        const commandSection: SelectionListSectionDescriptor = { kind: 'static', id: 'who:commands',
            options: [...stateRows, showAll, ...(addRow ? [addRow] : [])] };
        // People live inside Show all; ones already chosen stay in sight, as tiles under the picks.
        return { step: { ...model.rootStep, inputPlaceholder: peopleChosen ? model.rootStep.inputPlaceholder : undefined,
            sections: [...chosenFirst(lead),
                ...byKind([...topSections, ...(peopleChosen ? peopleSections.map(section => decorateSection(section, true)) : [])]),
                commandSection] }, selectedIds };
    }, [addAgent, addedLabels, addedMachines, addedSelections, busy, detailIds, editModel, grid, onChoose, onReplace, openOptions, participants?.input.people?.chosen, model.rootStep, model.selectedIds, openRecipe, showingAll, short, keepsPlace, single, source.sections, startAdd, theme.colors.text.secondary, whoFilter, whoQuery]);
    const listSelection = React.useMemo(() => single
        ? { kind: 'single' as const, selectedId: [...display.selectedIds][0] ?? null }
        : { kind: 'multiple' as const, selectedIds: display.selectedIds }, [display.selectedIds, single]);
    // Lab dpRev: the Who list always offers its search and, when it mixes kinds, one chip per kind beneath it.
    const presentKinds = React.useMemo(() => {
        const present = new Set(source.sections.filter(entry => model.admissible.who.includes(entry.category)
            && (entry.section.kind !== 'static' || entry.section.options.length > 0)).map(entry => entry.category));
        return WHO_FILTER_KINDS.filter(kind => present.has(kind));
    }, [model.admissible.who, source.sections]);
    // A search empties a kind without withdrawing it: its chip stays, at 0, so a chosen filter can always be left.
    const [offeredKinds, setOfferedKinds] = React.useState(presentKinds);
    React.useEffect(() => { if (whoQuery.trim() === '') setOfferedKinds(presentKinds); }, [presentKinds, whoQuery]);
    const whoKinds = React.useMemo(() => whoQuery.trim() === '' ? presentKinds
        : WHO_FILTER_KINDS.filter(kind => presentKinds.includes(kind) || offeredKinds.includes(kind)), [offeredKinds, presentKinds, whoQuery]);
    const listedCount = React.useMemo(() => source.sections.reduce((count, { section }) => count
        + (section.kind === 'static' ? section.options.filter(option => !isWhoListRow(option)).length : 0), 0), [source.sections]);
    const searching = source.search !== undefined && (!short || whoQuery.trim() !== '' || whoFilter !== 'all'
        || ((showingAll || (participants?.input.people?.chosen.length ?? 0) > 0) && (listedCount > WHO_SHORT_TOOLS_FROM || whoKinds.includes('person'))));
    const choosingStep = React.useMemo<SelectionListStep>(() => searching ? { ...display.step,
        inputPlaceholder: t(!whoKinds.includes('person') ? 'common.search'
            : whoKinds.includes('role') || whoKinds.includes('preset') ? 'session.collaboration.discussion.controls.whoSearchWithSaved' : whoKinds.includes('engine') ? 'session.collaboration.discussion.controls.whoSearchWithEngines'
            : 'session.collaboration.discussion.controls.whoSearch') } : display.step, [display.step, searching, whoKinds]);
    // While a search is typed, each agent kind's chip says how many it found (lab qa-1216 start-search).
    const whoMatchCounts = React.useMemo(() => {
        if (whoQuery.trim() === '' || source.loading) return null;
        const counts = new Map<string, number>();
        for (const entry of source.sections) {
            if (!model.admissible.who.includes(entry.category)) continue;
            // The list narrows these rows by the same filter, so a chip counts what the list shows.
            const [section] = filterSelectionListSections([entry.section], whoQuery);
            const found = section?.kind === 'static' ? section.options.filter(option => !isWhoListRow(option)).length : 0;
            counts.set(entry.category, (counts.get(entry.category) ?? 0) + found);
            counts.set('all', (counts.get('all') ?? 0) + found);
        }
        return counts;
    }, [model.admissible.who, source.loading, source.sections, whoQuery]);
    const whoFilters = React.useMemo<readonly SelectionListFilter[]>(() => whoKinds.length < 2 ? []
        : (['all', ...whoKinds] as const).map(kind => ({ id: `who:${kind}`, testID: `contextual-start-who-filter:${kind}`,
            label: t(WHO_FILTER_LABEL_KEYS[kind]), selected: whoFilter === kind, disabled: busy,
            ...(whoMatchCounts && kind !== 'person' ? { count: String(whoMatchCounts.get(kind) ?? 0), reserveCount: true } : {}),
            onToggle: () => setWhoFilter(kind === 'all' || whoFilter === kind ? 'all' : kind) })),
    [busy, whoFilter, whoKinds, setWhoFilter, whoMatchCounts]);
    // The popover is named for the participant whose options it holds.
    const optionsLabel = React.useMemo(() => {
        if (optionsId?.startsWith('who:added:')) return addedLabels[Number(optionsId.slice('who:added:'.length))] ?? t('common.change');
        for (const entry of source.sections) {
            const found = entry.section.kind === 'static' ? entry.section.options.find(option => option.id === optionsId) : undefined;
            if (found) return found.label;
        }
        return t('common.change');
    }, [addedLabels, optionsId, source.sections]);
    const closeOptions = React.useCallback(() => {
        setDetailId(null);
        if (openRecipe === 'change') participants?.who.closeRecipe();
    }, [openRecipe, participants?.who]);
    const detailOpen = detailId !== null && details?.has(detailId) === true;
    const optionsOpen = detailOpen || (openRecipe === 'change' && editor !== null);
    // The recipe closes itself when it resolves; the mode follows it.
    React.useEffect(() => { if (editor === null) setRecipe(null); }, [editor]);

    return <View testID="contextual-start-composer" style={styles.root}>
        <View>
            {/* The label's own actions slot keeps Change and the accessory together at its end, on its line. Add an agent
                is the list's own last row (lab presets-crews-final pcWho), so the label never offers it twice. */}
            <ContextualStartLabel title={whoLabel ?? t('agentStart.chips.engineTitle')}
                actions={<View style={styles.groupActions}>
                    {whoHint ? <Text style={styles.groupNote} numberOfLines={1}>{whoHint}</Text> : null}
                    {/* The role is a value picked from a menu: the bordered field select (U8 R2 E2). */}
                    {whoAccessory ? <View ref={accessoryAnchorRef} collapsable={false}><HappierPressable
                        testID="contextual-start-who-accessory" accessibilityRole="button"
                        accessibilityLabel={whoAccessory.label} expanded={accessoryOpen} hasPopup="menu"
                        disabled={busy} onPress={() => setAccessoryOpen(value => !value)} style={styles.fieldTrigger}>
                        {renderDropdownItemTriggerRightElement({ detail: whoAccessory.label, open: accessoryOpen,
                            detailColor: theme.colors.text.secondary, chevronColor: theme.colors.text.secondary,
                            field: resolveFieldBoxColors(theme, 'idle'), fieldSpan: 'intrinsic' })}
                    </HappierPressable></View> : null}
                    {/* List or grid, one Account setting for the picker everywhere (owner ruling F17). */}
                    {short && !searching ? null : <CollectionViewSwitch presentation={presentation} onChange={setPresentation} testIDPrefix="contextual-start-who-view" />}
                </View>} />
            {/* Tiles stand on the form's edge, with the search over them (lab qa-1216). */}
            <View>
                <WhoOpenOptionsContext.Provider value={optionsOpen ? optionsId : null}>
                <SelectionList testID="contextual-start-who" rootStep={choosingStep}
                    currentUiContextCommandScope={busy ? undefined : whoCommandScope}
                    inputValue={searching ? source.search?.value : undefined}
                    onChangeInputValue={searching ? source.search?.onChange : undefined}
                    inputAccessoryRow={searching && whoFilters.length > 0
                        ? <SelectionListFilterChips filters={whoFilters} placement="row" edge="flush" testID="contextual-start-who-filters" /> : undefined}
                    selection={listSelection}
                    onSelect={() => undefined}
                    listAccessibilityLabel={whoLabel ?? t('agentStart.chips.engineTitle')}
                    optionsHostInlineControls selectionMark={single ? 'none' : 'trailingCheckbox'} surface="none" disableTransitions
                    optionPresentation={grid ? 'tile' : 'row'} columns={grid ? SELECTION_LIST_TILE_COLUMNS : undefined} inputPlacement="field"
                />
                </WhoOpenOptionsContext.Provider>
            </View>
            {/* Add an agent opens its recipe here, under the list. */}
            {openRecipe === 'change' ? null : editor}
            {/* A tile's options (its setup, its fix, a chosen agent's recipe) hang from its fact line. */}
            <AgentInputContentPopover open={optionsOpen} anchorRef={optionsAnchorRef}
                testID="contextual-start-options.popover" onRequestClose={closeOptions}
                header={{ title: optionsLabel, placement: 'label' }} keyboardShouldPersistTaps="handled"
                content={() => openRecipe === 'change' ? editor : detailId ? details?.get(detailId)?.() : null} />
            {/* Its menu stands on the shared anchored popover's own surface, hanging from the field. */}
            {whoAccessory ? <AgentInputContentPopover open={accessoryOpen} anchorRef={accessoryAnchorRef} anchor="field"
                testID="contextual-start-who-accessory.popover" onRequestClose={closeAccessory}
                header={{ title: whoAccessory.label, placement: 'label' }} keyboardShouldPersistTaps="handled"
                content={() => whoAccessory.render(closeAccessory)} /> : null}
            {whoContent}
        </View>
        {question ?? (source.question ? <FieldItem label={<ContextualStartLabel title={t('session.collaboration.discussion.secondOpinion.question')} />}>
            <FieldTextInput testID="second-opinion.question" value={source.question.value} onChangeText={source.question.onChange}
                editable={!busy}
                accessibilityLabel={t('session.collaboration.discussion.secondOpinion.question')} />
        </FieldItem> : null)}
        <ContextualStartWhere model={model} />
    </View>;
}

/** A chosen recipe in one quiet line: model, Machine, folder and what it may do. */
function formatRecipeSummary(launch: ModelSelection['launch'], machines: readonly Machine[]): string {
    const display = resolveExecutableModelParticipantDisplay(launch, machines);
    const machine = machines.find(entry => entry.id === launch.executionTarget.machineId);
    const folder = launch.directory.kind === 'path'
        ? formatPathRelativeToHome(launch.directory.path, machine?.metadata?.homeDir) : null;
    const permission = launch.permissionMode && isPermissionMode(launch.permissionMode) && display.agentId
        ? getPermissionModeLabelForAgentType(display.agentId, launch.permissionMode) : null;
    return [display.modelLabel, display.machineLabel, folder, permission].filter(Boolean).join(' · ');
}

const styles = StyleSheet.create((theme) => ({
    root: { gap: theme.space.s12 },
    groupActions: { flexDirection: 'row', alignItems: 'center', gap: theme.space.s12, flexShrink: 1, minWidth: 0 },
    groupNote: { ...Typography.variant('meta'), color: theme.colors.text.tertiary, flexShrink: 1 },
    fieldTrigger: { justifyContent: 'center' },
    rowFact: { ...Typography.variant('meta'), color: theme.colors.text.secondary, flexShrink: 1, maxWidth: '50%' },
}));
