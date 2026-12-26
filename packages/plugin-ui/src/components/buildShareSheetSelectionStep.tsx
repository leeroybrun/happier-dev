import * as React from 'react';
import { HappierShareHelp } from '../presentation/sharing/ShareSheet.js';
import { ShareGrantRow, ShareLevelControl, ShareRowAction } from './ShareGrantRow.js';
import { ShareConnectedPeoplePrompt } from './ShareConnectedPeoplePrompt.js';
import { buildDirectorySelectionSection } from './buildDirectorySelectionSection.js';
import { useShareSheetHost } from './useShareSheetHost.js';
import type { ShareSheetHost } from './shareSheetHost.js';
import type { SelectionListOption, SelectionListSectionDescriptor, SelectionListStep } from './shareSelectionListTypes.js';
import { SHARE_ACCESS_LEVEL_ORDER, type ShareCandidateRowModel, type ShareDirectoryKind, type ShareDirectorySectionModel,
    type ShareGrantRowModel, type SharePrincipalPresentation, type ShareSheetActions, type ShareSheetModel,
    type ShareSheetSectionContext } from './shareGrantModels.js';
import type { ShareSheetAdapter, ShareSheetPresentation } from './shareSheetModels.js';
export const SHARE_DIRECTORY_KINDS: readonly ShareDirectoryKind[] = ['account', 'group', 'team'];

function principalKindLabel(principal: SharePrincipalPresentation, host: ShareSheetHost): string {
    // A Team that says who is in it needs no "Team" word: its section and glyph already say so.
    return principal.ref.kind === 'account' || (principal.ref.kind === 'team' && principal.secondaryLabel) ? ''
        : principal.ref.kind === 'group' ? host.text('shareSheet.group') : host.text('shareSheet.team');
}

/**
 * The row's leading identity mark: the canonical `Avatar` for an Account and the themed kind glyph
 * for a Team or Group. Decorative on purpose: the row's own `accessibilityLabel` is the single
 * accessible name, and the visible kind stays in the subtitle.
 */
export function SharePrincipalVisual(props: Readonly<{ principal: SharePrincipalPresentation; testID: string; size?: number; host?: ShareSheetHost }>): React.ReactElement {
    const host = useShareSheetHost(props.host);
    return <host.PrincipalVisual principal={props.principal} testID={props.testID} size={props.size} />;
}

/** One help block: the level legend, then the domain rules and members-only link explanation. */
export function ShareHelp<TRow extends ShareGrantRowModel>(props: Readonly<{
    adapter: ShareSheetAdapter<TRow>; testID: string; host: ShareSheetHost;
    /** Inside the Details disclosure the row already carries the info mark; the note does not repeat it. */
    markNote?: boolean;
}>): React.ReactElement {
    const presentationHost = props.host.useSharePresentation();
    const levels: ShareSheetAdapter['levels'] = props.adapter.levels;
    const lines = SHARE_ACCESS_LEVEL_ORDER.flatMap(level => {
        const presentation = levels[level];
        return presentation?.help ? [{ label: presentation.label, text: presentation.help }] : [];
    });
    return <HappierShareHelp host={presentationHost} testID={props.testID} levels={lines}
        noteIcon={props.markNote === false ? undefined : <props.host.Icon name="info" />}
        note={[...(props.adapter.notes ?? []), ...(props.adapter.linkPath && !props.adapter.linkUrl ? [props.host.text('shareSheet.membersOnlyLink')] : [])].join(' ')} />;
}

export type ShareSheetStepInput<TRow extends ShareGrantRowModel> = Readonly<{
    host: ShareSheetHost;
    model: ShareSheetModel<TRow>;
    actions: ShareSheetActions<TRow['level']['value']>;
    adapter: ShareSheetAdapter<TRow>;
    presentation: ShareSheetPresentation;
    onExpand(key: string | null): void;
    /** Someone is being given access from the search or a suggestion. */
    onAdd?(key: string): void;
    /** The open row (a grant, the public link or Details), so a disclosure row can close again. */
    expandedKey?: string | null;
    /** Set when a directory kind is browsed on its own pushed step. */
    directoryKind?: ShareDirectoryKind;
    /** Prefix for every rendered testID; empty for the default host. */
    idPrefix: string;
    /**
     * Whether the root lists directory suggestions. They appear once someone starts adding (the search
     * field focused or a query typed); until then the root is the roster and the Browse entries.
     */
    revealSuggestions?: boolean;
    copyLink?: Readonly<{ copied: boolean; onCopy(): void }>;
    /**
     * A People tab (`publicLink.placement: 'tab'`): the add field is the way in, so the roster needs no heading, the
     * viewer is marked "you" beside their name and the directories are browsed through the field's suggestions.
     */
    tabbed?: boolean;
    /**
     * The presenting card's head holds Copy link and opens the level meanings (`ShareSheetProps.publishHeaderActions`):
     * neither is a row at rest, and the meanings appear only once opened from there.
     */
    headerHosted?: boolean;
}>;

/** What a grant's row usually says, then why its last change failed in the error tone, as one line of text. */
function ShareRowFailure(props: Readonly<{ host: ShareSheetHost; described: string; message: string }>) {
    const { Text } = props.host.useSharePresentation();
    return <Text tone="secondary">{props.described ? `${props.described} · ` : ''}<Text tone="destructive">{props.message}</Text></Text>;
}

export function shareSheetStepId(namespace: string, directoryKind?: ShareDirectoryKind): string {
    return directoryKind ? `${namespace}-directory:${directoryKind}` : namespace;
}

/**
 * The one share sheet's list: "Who has access" with each grant's level, the people still to add
 * by kind, the adapter's own sections, the level meanings and sharing rules, then Copy link and
 * Send a copy instead.
 */
export function buildShareSheetSelectionStep<TRow extends ShareGrantRowModel>(input: ShareSheetStepInput<TRow>):
    SelectionListStep & Readonly<{ helpInFooter: boolean }> {
    const { model, actions, adapter, idPrefix, host } = input;
    const levels: ShareSheetAdapter['levels'] = adapter.levels;
    const ns = adapter.namespace;
    // Collapsed, the Browse entries share one group instead of trailing three empty headings.
    const suggestionsShown = input.directoryKind !== undefined || input.revealSuggestions !== false;
    const context: ShareSheetSectionContext = { idPrefix, editable: model.editable, onExpand: input.onExpand, revealSuggestions: suggestionsShown,
        ...(input.directoryKind ? { directoryKind: input.directoryKind } : {}) };
    const adapterSections = input.directoryKind && !adapter.showLeadingOnDirectorySteps ? {} : adapter.sections?.(context) ?? {};
    // Where the level meanings and sharing rules go. Only an inline sheet in a host's form shows them open in its footer,
    // and only when nothing leads it: a sheet that leads with its own callout (a Machine's trust fact, D24) keeps them
    // behind the one Details row, as popovers and full sheets do, so they never trail the people as a second callout.
    const helpInFooter = input.presentation === 'inline' && !adapterSections.leading?.length;
    // On a People tab the viewer's "you" sits beside their name, so the line under it says who they are (their handle).
    const markViewer = (principal: SharePrincipalPresentation) => input.tabbed === true && principal.viewer === true;
    const subtitle = (principal: SharePrincipalPresentation, row?: TRow, extra?: readonly (string | undefined)[]) =>
        [principalKindLabel(principal, host), markViewer(principal) ? principal.handle : principal.secondaryLabel,
            ...(adapter.principalTags?.(principal, row) ?? []), ...(extra ?? [])].filter(Boolean).join(' · ');
    const viewerMark = (principal: SharePrincipalPresentation) => markViewer(principal) ? { titleQualifier: host.text('homeGovernance.person.you') } : {};
    const accessiblePrincipal = (principal: SharePrincipalPresentation, row?: TRow) =>
        [principal.accessibilityLabel, ...(adapter.principalTags?.(principal, row) ?? []),
            row?.operation.kind === 'error' ? row.operation.error.message : undefined].filter(Boolean).join(', ');
    const visual = (principal: SharePrincipalPresentation) => () => <SharePrincipalVisual host={host} principal={principal}
        testID={`${idPrefix}${ns}-principal-visual:${principal.key}`} />;
    const excluded = new Set(model.grants.map((row) => row.principal.key));
    if (model.owner) excluded.add(model.owner.principal.key);

    // A sheet with one level for everyone (every level reads the same) says it once, in its description;
    // there a removable row's one control is Remove, visible at rest rather than behind opening the row.
    const singleLevel = new Set(Object.values(levels).flatMap(level => level ? [level.label] : [])).size <= 1;
    const current: SelectionListOption[] = [];
    if (model.owner) current.push({ id: model.owner.principal.key, label: model.owner.principal.displayName,
        ...viewerMark(model.owner.principal), subtitle: subtitle(model.owner.principal), accessibilityLabel: accessiblePrincipal(model.owner.principal),
        icon: visual(model.owner.principal), rightAccessory: () => <host.SecondaryText>{host.text('shareSheet.owner')}</host.SecondaryText> });
    for (const row of model.grants) {
    const removeOnRow = singleLevel && model.editable && row.removal.kind === 'allowed' && !adapter.renderGrantDetails;
    const removeLabel = adapter.removalLabels?.(row)?.request ?? host.text('shareSheet.remove');
    const failure = row.operation.kind === 'error' ? row.operation.error : undefined;
    // A change that failed is not a held level: at rest the row offers its way back where the level would be.
    const retryOnRow = model.editable && failure?.retryable === true;
    const retryLabel = host.text('common.retry');
    const described = subtitle(row.principal, row);
    current.push({
        id: row.principal.key, testID: `${idPrefix}${ns}-grant-${row.principal.key}`,
        label: row.principal.displayName, ...viewerMark(row.principal),
        subtitle: subtitle(row.principal, row, [failure?.message]),
        ...(failure ? { subtitleContent: () => <ShareRowFailure host={host} described={described} message={failure.message} /> } : {}),
        // A domain tag or failure on a grant is the reason it behaves differently; it wraps rather than truncates on a phone.
        subtitleLines: 2,
        accessibilityLabel: accessiblePrincipal(row.principal, row),
        icon: visual(row.principal),
        loading: row.operation.kind === 'saving' || row.operation.kind === 'removing',
        onSelect: () => input.onExpand(row.principal.key),
        rightAccessoryOutsidePressable: true,
        rightAccessory: retryOnRow
            ? () => <ShareRowAction useHost={host.useGrantRowPresentation} label={retryLabel} endsRow
                testID={`${idPrefix}${ns}-retry:${row.principal.key}`}
                accessibilityLabel={`${row.principal.accessibilityLabel}, ${retryLabel}`}
                onPress={() => actions.retryMutation(row.grant)} />
            : removeOnRow
            ? () => <ShareRowAction useHost={host.useGrantRowPresentation} label={removeLabel} tone="destructive" endsRow
                testID={`${idPrefix}${ns}-remove:${row.principal.key}`}
                accessibilityLabel={`${row.principal.accessibilityLabel}, ${removeLabel}`}
                disabled={row.operation.kind === 'saving' || row.operation.kind === 'removing'}
                // Open the row so a removal that asks for confirmation shows it in place.
                onPress={() => { input.onExpand(row.principal.key); actions.requestRemove(row.grant); }} />
            : () => <ShareLevelControl useHost={host.useGrantRowPresentation} row={row} adapter={adapter} actions={actions} editable={model.editable}
                onExpand={() => input.onExpand(row.principal.key)} testID={`${idPrefix}${ns}-level:${row.principal.key}`} />,
        expandedContentInset: 'text',
        ...(removeOnRow ? {} : { expandedContent: () => <ShareGrantRow useHost={host.useGrantRowPresentation} row={row} adapter={adapter} actions={actions} context={context}
            retryAtRest={retryOnRow} /> }),
    });
    }

    const candidateOptions = (rows: readonly ShareCandidateRowModel[]): SelectionListOption[] => {
        const seen = new Set(excluded);
        return rows.flatMap((row) => {
            if (seen.has(row.principal.key)) return [];
            seen.add(row.principal.key);
            const reason = row.addition.kind === 'blocked' ? row.addition.reason : undefined;
            // A refusal with its own way forward (the sign-in a Team needs) is said in full beneath the name
            // and offers that step where Add was: adding again could only be refused again. The Home can say it
            // before any Add (the row's own addition) or answer an Add with it (the row's operation).
            const failure = row.operation.kind === 'error' ? row.operation.error : undefined;
            const resolution = failure ? failure.action : reason?.action;
            const details = failure ? adapter.renderCandidateDetails?.(row, context) : null;
            // A candidate the Home refuses reads as unavailable: a short state instead of Add, and pressing the row
            // explains it in full. The reason itself is not repeated on every row; a refusal shared by the whole
            // sheet (an archived context Team) is said once by the adapter, and a row's own reason is one press away.
            const add = () => { input.onAdd?.(row.principal.key); actions.addPrincipal(row.principal.ref); };
            return [{ id: row.principal.key, testID: `${idPrefix}${ns}-candidate-${row.principal.key}`,
                label: row.principal.displayName,
                subtitle: subtitle(row.principal, undefined, [
                    reason?.action ? reason.message : reason ? host.text('shareSheet.cantAdd') : undefined,
                    failure?.message]),
                accessibilityLabel: reason ? `${row.principal.accessibilityLabel}, ${reason.message}` : row.principal.accessibilityLabel,
                icon: visual(row.principal),
                loading: row.operation.kind === 'saving',
                disabled: row.operation.kind === 'saving',
                ...(details != null ? { expandedContent: details, expandedContentInset: 'text' as const,
                    expandedContentVisibility: 'always' as const } : {}),
                ...(failure || resolution ? { subtitleLines: 0 } : {}),
                onSelect: () => resolution ? resolution.onPress() : reason ? actions.explain(reason) : add(),
                ...(resolution ? { rightAccessoryOutsidePressable: true,
                    rightAccessory: () => <ShareRowAction useHost={host.useGrantRowPresentation} label={resolution.label}
                        testID={`${idPrefix}${ns}-candidate-action:${row.principal.key}`} onPress={resolution.onPress} /> }
                : reason ? {} : { rightAccessoryOutsidePressable: true,
                    rightAccessory: () => <ShareRowAction useHost={host.useGrantRowPresentation} label={host.text('common.add')}
                        testID={`${idPrefix}${ns}-add:${row.principal.key}`}
                        disabled={row.operation.kind === 'saving'}
                        onPress={add}
                        trailing={<host.Icon name="plus" />} /> }),
            }];
        });
    };
    // A directory says it is loading once: on its Browse row when it has one, otherwise in its own section.
    const sourceSection = (source: ShareDirectorySectionModel, browseSaysLoading: boolean): SelectionListSectionDescriptor => buildDirectorySelectionSection({
        ...(browseSaysLoading ? {} : { loadingLabel: host.text('common.loading') }),
        incompleteLabel: host.text('shareSheet.searchIncomplete'),
        source, id: `directory:${source.kind}`, title: input.directoryKind
            ? source.title : host.suggestions(source.title),
        resolverKey: JSON.stringify([source.resolverKey ?? source.kind, [...excluded], source.resolveCandidates ? undefined : model.revision]),
        // A directory step is the section, so its first load shows a skeleton row. On the root, suggestions
        // whose existence is unknown stay out until they resolve: a heading that appears and then empties
        // moved everything below it twice on every open (RUX-11.2).
        showSkeletonsOnFirstLoad: input.directoryKind !== undefined,
        options: (rows, query, incomplete) => {
            const options = candidateOptions(rows);
            // Only friends and teammates can be found, so a people search that finds no one says so and leads to
            // connecting first (the people directory's own empty prompt), instead of a bare "No matches". A person or
            // Team who already has access is shown under Who has access, not as a reason to connect.
            const typed = query.trim();
            const onSheet = [model.owner, ...model.grants].some((row) =>
                row?.principal.displayName.toLocaleLowerCase().includes(typed.toLocaleLowerCase()));
            const noOne = !incomplete && source.kind === 'account' && source.resolveCandidates !== undefined && typed !== '' && rows.length === 0 && !onSheet;
            return noOne ? [{ id: 'search-empty', label: host.noMatchingPeople(typed), disabled: true,
                content: <ShareConnectedPeoplePrompt host={host} query={typed} testID={`${idPrefix}${ns}-search-empty`} /> }] : options;
        },
    });

    const sections: SelectionListSectionDescriptor[] = [];
    sections.push(...adapterSections.leading ?? []);
    // While a query is typed the results are what the person is looking at: they lead, and who already has
    // access follows them instead of pushing them below the fold.
    const searching = !input.directoryKind && model.directory.query.trim().length > 0;
    const roster: SelectionListSectionDescriptor[] = [];
    if (!input.directoryKind) {
        // Last-good rows stay while the owner cannot be reached, but must not read as the current answer.
        // Last-good rows keep their heading on a People tab too: it is the only word saying they may be out of date.
        roster.push({ kind: 'static', id: 'current', ...(model.stale ? { title: host.text('shareSheet.whoHasAccessStale') }
            : input.tabbed ? {} : { title: host.text('shareSheet.whoHasAccess') }), options: current });
        roster.push(...adapterSections.afterAccess ?? []);
        const publicLink = adapter.publicLink;
        if (publicLink) roster.push({ kind: 'static', id: 'public-link', options: [{
            id: 'public-link', testID: `${idPrefix}${ns}-public-link`, label: publicLink.label ?? host.text('session.sharing.publicLink'),
            icon: () => <host.Icon name="link" />,
            accessibilityLabel: `${publicLink.label ?? host.text('session.sharing.publicLink')}, ${publicLink.stateLabel}`,
            rightAccessory: () => <host.PublicLinkState stateLabel={publicLink.stateLabel} opens={Boolean(publicLink.onOpen)} />,
            // A link edited in place is a disclosure like its siblings (the turning caret, and pressing again closes it);
            // only one that opens its own page ends in a chevron.
            ...(publicLink.onOpen ? { onSelect: publicLink.onOpen } : {
                disclosure: true, onSelect: () => input.onExpand(input.expandedKey === 'public-link' ? null : 'public-link') }),
            ...(publicLink.renderContent ? { expandedContentInset: 'text', expandedContent: () => publicLink.renderContent!(context) } : {}),
        }] });
    }
    if (!searching) sections.push(...roster);
    const collapsedControls: SelectionListOption[] = [];
    const suggestionSections: SelectionListSectionDescriptor[] = [];
    // Directories that failed for one cause (Groups are found through the Teams) say it once, with the last
    // directory that carries it: the Teams, whose read it was.
    const failureOwner = new Map<string, ShareDirectoryKind>();
    const retryAllFailedLike = (message: string) => {
        for (const section of model.directory.sections) {
            if (section.status === 'error' && section.error?.message === message) actions.retryDirectory(section.kind);
        }
    };
    for (const kind of SHARE_DIRECTORY_KINDS) {
        const failed = model.directory.sections.find((section) => section.kind === kind);
        if (failed?.status === 'error' && failed.error) failureOwner.set(failed.error.message, kind);
    }
    if (model.editable) for (const kind of SHARE_DIRECTORY_KINDS) {
        if (input.directoryKind && input.directoryKind !== kind) continue;
        const source = model.directory.sections.find((section) => section.kind === kind);
        if (!source) continue;
        // Idle describes activity, not whether a lazy directory has answered. Keep its intent entry
        // reachable until the owner resolves it; a resolver alone does not prove an empty directory.
        if (!input.directoryKind && kind !== 'account' && (source.resolved ?? !source.resolveCandidates)
            && source.status === 'idle' && source.candidates.length === 0 && !source.hasMore) continue;
        // A settled refusal (the Home answered and asking again cannot change it) says why in place of the
        // directory: no Retry, no suggestions and no Browse into a list that cannot answer.
        const refusal = source.status === 'error' && source.error && !source.error.retryable ? source.error : undefined;
        // A searchable directory (a resolver) is always one Browse away: a query's page says nothing about everyone
        // else. A fixed people list already shown as suggestions needs Browse only for its next page.
        const browsable = !refusal && (source.resolveCandidates !== undefined || source.hasMore
            || (source.candidates.length > 0 && !(kind === 'account' && suggestionsShown)));
        const teamSearchCanContinue = searching && kind === 'team' && source.hasMore;
        const browseRow = !input.directoryKind && (!input.tabbed || teamSearchCanContinue) && browsable;
        if (suggestionsShown && !refusal) suggestionSections.push(sourceSection(source, browseRow));
        const controls: SelectionListOption[] = [];
        const failure = source.status === 'error' && source.error
            && (input.directoryKind !== undefined || failureOwner.get(source.error.message) === kind) ? source.error : undefined;
        const resolution = refusal?.action;
        // A settled refusal with its own way forward (signing in again) offers that one step beside it.
        const failureRow: SelectionListOption | undefined = !failure ? undefined : refusal ? {
            id: `refusal:${kind}`, label: refusal.message, labelLines: 0, testID: `${idPrefix}${ns}-directory-refusal:${kind}`,
            ...(resolution ? { onSelect: resolution.onPress, rightAccessoryOutsidePressable: true,
                rightAccessory: () => <ShareRowAction useHost={host.useGrantRowPresentation} label={resolution.label}
                    testID={`${idPrefix}${ns}-directory-refusal-action:${kind}`} onPress={resolution.onPress} /> } : { disabled: true }),
        } : { id: `retry:${kind}`, label: failure.message, labelLines: 0,
            rightAccessoryOutsidePressable: true, rightAccessory: () => <ShareRowAction useHost={host.useGrantRowPresentation} label={host.text('common.retry')}
                testID={`${idPrefix}${ns}-directory-retry:${kind}`} onPress={() => retryAllFailedLike(failure.message)} /> };
        if (browseRow) controls.push({ id: `browse:${kind}`,
            label: host.text(kind === 'account' ? 'shareSheet.browsePeople' : kind === 'team' ? 'shareSheet.browseTeams' : 'shareSheet.browseGroups'),
            icon: () => <host.Icon name="users" />,
            ...(source.status === 'loading' || source.status === 'refreshing' ? { subtitle: host.text('common.loading') } : {}),
            testID: `${idPrefix}${ns}-browse:${kind}`,
            openStep: buildShareSheetSelectionStep({ ...input, directoryKind: kind }) });
        // What failed sits with the directory it belongs to, under its Browse row.
        if (failureRow) controls.push(failureRow);
        if (!suggestionsShown) { if (!adapter.browseOnlyWhileAdding) collapsedControls.push(...controls); }
        else if (controls.length) sections.push({ kind: 'static', id: `directory-controls:${kind}`, options: controls });
    }
    if (collapsedControls.length) sections.push({ kind: 'static', id: 'directory-controls', options: collapsedControls });
    // Browse stays above results that arrive asynchronously, so its rows never move on arrival.
    sections.push(...suggestionSections);
    if (input.directoryKind) {
        // A settled people directory with no one to add says who appears there and where to connect with someone.
        const directory = model.directory.sections.find(section => section.kind === input.directoryKind);
        if (directory && input.directoryKind === 'account' && model.directory.query.trim() === '' && directory.status === 'idle'
            && !directory.hasMore && candidateOptions(directory.candidates).length === 0) sections.push({ kind: 'static',
            id: 'directory-empty', options: [{ id: 'directory-empty', label: host.text('shareSheet.noConnectedPeople'), disabled: true,
                content: <ShareConnectedPeoplePrompt host={host} testID={`${idPrefix}${ns}-directory-empty`} /> }] });
        return { id: shareSheetStepId(ns, input.directoryKind), inputPlaceholder: host.text('shareSheet.addPlaceholder'),
            disableInputFilter: true, emptyStateLabel: host.text('common.noMatches'), sections, helpInFooter: false };
    }
    sections.push(...adapterSections.trailing ?? []);
    if (searching) sections.push(...roster);

    // Unless the footer holds them, the level meanings and sharing rules sit behind one row, so they never trail the
    // list as an orphan legend.
    // A head that hosts them opens the meanings from its ⋯; the row then shows until it is closed again.
    if (!helpInFooter && (Object.values(levels).some(level => level.help) || adapter.notes?.length)
        && (!input.headerHosted || input.expandedKey === 'access-help')) {
        // A disclosure row, not a heading: it carries its mark so it reads as something to open.
        sections.push({ kind: 'static', id: 'help', options: [{ id: 'access-help', testID: `${idPrefix}${ns}-help`, label: adapter.helpLabel ?? host.text('common.details'),
            icon: () => <host.Icon name="info" />, disclosure: true,
            onSelect: () => input.onExpand(input.expandedKey === 'access-help' ? null : 'access-help'), expandedContentInset: 'none',
            expandedContent: () => <ShareHelp host={host} adapter={adapter} markNote={false} testID={`${idPrefix}${ns}-help-content`} /> }] });
    }

    if (adapter.headerMenu?.length && !input.headerHosted) {
        sections.push({ kind: 'static', id: 'header-menu', options: adapter.headerMenu.map(item => ({ id: item.id, testID: item.testID,
            label: item.title, icon: () => <host.Icon name="info" />, onSelect: item.onSelect })) });
    }

    const handoffs: SelectionListOption[] = [];
    if (input.presentation !== 'full' && !input.headerHosted && input.copyLink) {
        const copyLink = input.copyLink;
        handoffs.push({ id: 'copy-link', testID: `${idPrefix}${ns}-copy-link`, label: host.text('shareSheet.copyLink'),
            ...(copyLink.copied ? { subtitle: host.text('shareSheet.linkCopied') } : {}),
            icon: () => <host.Icon name="link" />, onSelect: copyLink.onCopy });
    }
    if (input.presentation !== 'full' && adapter.sendCopy) handoffs.push({ id: 'send-copy', testID: `${idPrefix}${ns}-send-copy`, label: host.text('shareSheet.sendCopy'),
        icon: () => <host.Icon name="copy" />, onSelect: adapter.sendCopy });
    if (input.presentation !== 'full' && adapter.publishToStore) handoffs.push({ id: 'publish-to-store',
        testID: `${idPrefix}${ns}-publish-to-store`, label: adapter.publishToStore.label, onSelect: adapter.publishToStore.onOpen });
    if (handoffs.length) sections.push({ kind: 'static', id: 'handoffs', options: handoffs });

    return { id: shareSheetStepId(ns), ...(model.editable ? { inputPlaceholder: adapter.searchPlaceholder ?? host.text('shareSheet.addPlaceholder') } : {}),
        autoFocusFirstOption: false, disableInputFilter: true, emptyStateLabel: host.text('common.noMatches'), sections, helpInFooter };
}
