import * as React from 'react';
import { Platform, View, type LayoutChangeEvent } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { CollectionCellText, HostCollection as Collection, useHappierCollection, type CollectionAnatomy } from '@happier-dev/plugin-ui';

import type { ResolvedAgentCatalogEntry } from '@/agents/backendCatalog/agentCatalogProjection';
import { AgentCatalogIdentityIcon } from '@/agents/presentation/AgentCatalogIdentityIcon';
import {
    resolveExternalSessionBrowseCandidateIdentityPresentation,
} from '@/components/sessions/presentation/externalSessionIdentityPresentation';
import {
    resolveExternalSessionCandidateActivityPresentation,
    resolveExternalSessionStatusPillState,
} from '@/components/sessions/presentation/externalSessionRuntimePresentation';
import { announceAccessibilityMessage } from '@/components/ui/accessibility/announceAccessibilityMessage';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { EmptyState } from '@/components/ui/empty/EmptyState';
import { ActivitySpinner } from '@/components/ui/feedback/ActivitySpinner';
import type { ItemAction } from '@/components/ui/lists/itemActions';
import { ItemRowActions } from '@/components/ui/lists/ItemRowActions';
import { CollectionColumnsMenuButton, collectionColumnsMenuColumns, useCollectionColumnsFit } from '@/components/ui/lists/collection/CollectionColumnsMenu';
import { CoreCollectionScope } from '@/components/ui/lists/collection/CoreCollectionScope';
import { resolveBrowseProjectionFailureCopy } from './browseProjectionFailureCopy';
import { ConversationHitStatus, ConversationHitSummary, isConversationHitStatusInMeta, resolveConversationHitSnippet, resolveConversationHitStatusLabel } from './ConversationHitSummary';
import { ITEM_SUBTITLE_TEXT_METRICS } from '@/components/ui/lists/itemDensityMetrics';
import { useResolvedItemDensity } from '@/components/ui/lists/useResolvedItemDensity';
import {
    SelectionList,
    type SelectionListFilter,
    type SelectionListOption,
    type SelectionListPagination,
    type SelectionListStep,
    type SelectionListVirtualizedOptionSource,
    type SelectionListVirtualizedOptionSourceItem,
} from '@/components/ui/selectionList';
import { SelectionListPaginationFooter } from '@/components/ui/selectionList/SelectionListPaginationFooter';
import { SkeletonRows } from '@/components/ui/lists/SkeletonRows';
import { SELECTION_LIST_SKELETON_ROW_SHAPE } from '@/components/ui/selectionList/_constants';
import { renderSelectionListAccessory } from '@/components/ui/selectionList/renderSelectionListAccessory';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { HAPPIER_COLLECTION_LIST_METRICS, HappierPressable } from '@happier-dev/plugin-ui/presentation';
import {
    resolveStatusPillVariantForState,
    StatusPill,
} from '@/components/ui/status/StatusPill';
import { MiddleEllipsisText } from '@/components/ui/text/MiddleEllipsisText';
import { Text } from '@/components/ui/text/Text';
import { FindHighlightedText } from '@/components/ui/text/FindHighlightedText';
import { queryRanges } from '@/components/ui/text/queryRanges';
import { Typography } from '@/constants/Typography';
import type { Theme } from '@/theme';
import { t, usePreferredLanguage } from '@/text';
import type { DaemonProjectionHydrationDiagnostic, MachineContributionRegistryProjectionFailureReason } from '@/sync/ops/machineContributionRegistryProjection';
import { formatSessionPath } from '@/utils/sessions/formatPathRelativeToHome';
import { stripMarkdown } from '@/utils/sessions/messageUtils';
import { useDeviceType } from '@/utils/platform/responsive';
import { formatShortRelativeTime } from '@/utils/time/formatShortRelativeTime';

import {
    readExternalSessionBrowseCandidateKey,
    readExternalSessionBrowseCandidatePath,
    type ExternalSessionBrowseCandidate,
} from './useExternalSessionBrowseCandidates';
import type { MachineInventoryReadStatus } from '@/sync/domains/machines/machineInventorySnapshots';
import type { ExternalSessionsBrowseInteraction } from './ExternalSessionsBrowseScreen';
import { isExternalSessionBrowseCandidateOfflineInert } from './resolveExternalSessionBrowseCandidateOfflineInert';

type AppTheme = Theme;

const styles = StyleSheet.create((theme: AppTheme) => ({
    subtitle: { flexDirection: 'row', minWidth: 0, maxWidth: '100%' },
    subtitleTime: { flexShrink: 0 },
    root: {
        flex: 1,
        minHeight: 0,
    },
    loading: {
        flex: 1,
        paddingTop: theme.space.s8,
    },
    loadingProgressRegion: {
        width: '100%',
    },
    searchSuffix: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space.s8,
        flexShrink: 1,
    },
    searchProgress: {
        paddingHorizontal: theme.space.s4,
    },
    // Level with the filter chips' row above it and the field's edge.
    searchTargetRow: {
        paddingHorizontal: theme.space.s8,
        paddingBottom: theme.space.s8,
    },
    searchIncomplete: {
        color: theme.colors.text.secondary,
        paddingHorizontal: theme.space.s16,
        paddingVertical: theme.space.s8,
    },
    noMatchesClear: {
        ...Typography.variant('meta'),
        ...Typography.default('medium'),
        color: theme.colors.text.link,
        textDecorationLine: 'underline',
    },
}));

function useIosAccessibilityAnnouncement(message: string | null): void {
    const lastAnnouncementRef = React.useRef<string | null>(null);

    React.useEffect(() => {
        if (Platform.OS !== 'ios') return;
        if (!message) {
            lastAnnouncementRef.current = null;
            return;
        }
        if (lastAnnouncementRef.current === message) return;
        lastAnnouncementRef.current = message;
        announceAccessibilityMessage(message);
    }, [message]);
}

type BrowseCandidatePresentationContext = Readonly<{
    theme: AppTheme;
    density: ReturnType<typeof useResolvedItemDensity>;
    agentLabel?: string | null;
    machineLabel?: string | null;
    machineHomeDir?: string | null;
    /** Titles of the rows in this listing, for naming a thread's parent the Agent did not name. */
    titleByRemoteSessionId?: ReadonlyMap<string, string>;
}>;

type BrowseAgentIdentity = Readonly<{
    entry: ResolvedAgentCatalogEntry;
    machineId: string | null;
    serverId: string | null;
    current: boolean;
}>;

function resolveBrowseCandidateIdentity(
    context: BrowseCandidatePresentationContext,
    candidate: ExternalSessionBrowseCandidate,
    candidatePath: string | null,
) {
    const thread = candidate.thread;
    const parentTitle = thread?.parentTitle
        ?? (thread?.parentRemoteSessionId ? context.titleByRemoteSessionId?.get(thread.parentRemoteSessionId) : undefined);
    return resolveExternalSessionBrowseCandidateIdentityPresentation({
        remoteSessionId: candidate.remoteSessionId,
        title: candidate.title,
        path: candidatePath,
        homeDir: context.machineHomeDir,
        agentLabel: context.agentLabel,
        machineLabel: context.machineLabel,
        ...(thread ? { thread: parentTitle ? { ...thread, parentTitle } : thread } : {}),
    });
}

/**
 * What a row shows: the band's chips already name the Agent and the machine for every row, so the
 * visible line keeps only what tells rows apart (thread, project, id hint). Spoken alone, a row still
 * says whose and where (`resolveBrowseCandidateAccessibilityLabel`).
 */
function resolveBrowseCandidateRowIdentity(
    context: BrowseCandidatePresentationContext,
    candidate: ExternalSessionBrowseCandidate,
    candidatePath: string | null,
) {
    return resolveBrowseCandidateIdentity({ ...context, agentLabel: null, machineLabel: null }, candidate, candidatePath);
}

/** A hit's where under its project header: the header already names the path, so the line keeps the thread. */
function resolveConversationHitWhere(identity: ReturnType<typeof resolveBrowseCandidateRowIdentity>): string | null {
    return identity.pathLabel ? identity.threadLabel : identity.secondaryLabel;
}

/** The candidate's name without row context (search matching, the delete confirmation): the same owner. */
function resolveBrowseCandidateMatchingLabel(candidate: ExternalSessionBrowseCandidate): string {
    return resolveExternalSessionBrowseCandidateIdentityPresentation({
        remoteSessionId: candidate.remoteSessionId,
        title: candidate.title,
        path: null,
    }).title;
}

function resolveBrowseCandidateAccessibilityLabel(
    context: BrowseCandidatePresentationContext,
    candidate: ExternalSessionBrowseCandidate,
    candidatePath: string | null,
): string {
    const identity = resolveBrowseCandidateIdentity(context, candidate, candidatePath);
    const updatedAtMs = candidate.updatedAtMs;
    const relativeTime = updatedAtMs > 0 ? formatShortRelativeTime(updatedAtMs) : '';
    const activity = candidate.activity;
    const activityPresentation = activity === undefined
        ? null
        : resolveExternalSessionCandidateActivityPresentation(activity);
    return Array.from(new Set([
        candidate.match ? stripMarkdown(identity.title) : identity.title,
        identity.secondaryLabel,
        relativeTime || null,
        activityPresentation ? t(activityPresentation.labelKey) : null,
        candidate.linkedSessionId ? t('externalSessions.browseLinked') : null,
        candidate.imported ? t('externalSessions.browseImported') : null,
        candidate.match?.snippet ? stripMarkdown(candidate.match.snippet) : null,
    ].filter((label): label is string => Boolean(label?.trim())))).join(', ');
}

function renderBrowseCandidateSubtitle(
    context: BrowseCandidatePresentationContext,
    candidate: ExternalSessionBrowseCandidate,
    candidatePath: string | null,
): React.ReactElement {
    const identity = resolveBrowseCandidateRowIdentity(context, candidate, candidatePath);
    const updatedAtMs = candidate.updatedAtMs;
    const relativeTime = updatedAtMs > 0 ? formatShortRelativeTime(updatedAtMs) : '';
    const subtitleMetrics = ITEM_SUBTITLE_TEXT_METRICS[context.density];
    const subtitleTextStyle = {
        ...Typography.default('regular'),
        ...subtitleMetrics,
    } as const;
    const secondaryColor = { color: context.theme.colors.text.secondary };
    if (!identity.secondaryLabel) return <Text style={[subtitleTextStyle, secondaryColor]} numberOfLines={1}>{relativeTime}</Text>;
    // Rows are told apart by the end of their folder, so a narrow line gives up the path's middle.
    return (
        <View style={styles.subtitle}>
            {relativeTime ? <Text style={[subtitleTextStyle, secondaryColor, styles.subtitleTime]} numberOfLines={1}>{`${relativeTime} ·\u00a0`}</Text> : null}
            <MiddleEllipsisText style={[subtitleTextStyle, { color: context.theme.colors.text.tertiary }]} value={identity.secondaryLabel} />
        </View>
    );
}

function renderBrowseCandidateRightAccessory(
    candidate: ExternalSessionBrowseCandidate,
    deleteAction?: Readonly<{
        candidateKey: string;
        candidateTitle: string;
        deleting: boolean;
        onDelete: (candidate: ExternalSessionBrowseCandidate) => void;
    }> | null,
    field?: 'activity' | 'library' | 'actions',
): React.ReactElement | null {
    const activity = candidate.activity;
    // A field-specific render draws only its own field, and nothing when that field is empty, so the
    // Collection can let an empty column stand aside instead of drawing it blank.
    const showsActivity = activity !== undefined && (field === undefined || field === 'activity');
    const showsLinked = Boolean(candidate.linkedSessionId) && (field === undefined || field === 'library');
    const showsImported = candidate.imported === true && (field === undefined || field === 'library');
    const showsActions = Boolean(deleteAction) && (field === undefined || field === 'actions');
    if (!showsActivity && !showsLinked && !showsImported && !showsActions) return null;
    const activityPresentation = activity === undefined
        ? null
        : resolveExternalSessionCandidateActivityPresentation(activity);
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                flexWrap: 'wrap',
                justifyContent: 'flex-end',
            }}
        >
            {activityPresentation && showsActivity ? (
                <StatusPill
                    variant={resolveStatusPillVariantForState(
                        resolveExternalSessionStatusPillState(activityPresentation),
                    )}
                    label={t(activityPresentation.labelKey)}
                    isPulsing={activityPresentation.indicator === 'working'}
                    testID={`external-session-candidate-status:${candidate.remoteSessionId}`}
                />
            ) : null}
            {showsLinked ? (
                <StatusPill
                    variant="neutral"
                    label={t('externalSessions.browseLinked')}
                    hideDot
                    testID={`external-session-candidate-linked:${candidate.remoteSessionId}`}
                />
            ) : null}
            {showsImported ? (
                <StatusPill
                    variant="info"
                    label={t('externalSessions.browseImported')}
                    hideDot
                    testID={`external-session-candidate-imported:${candidate.remoteSessionId}`}
                />
            ) : null}
            {deleteAction && showsActions ? (
                <ExternalSessionBrowseCandidateActions
                    candidate={candidate}
                    candidateKey={deleteAction.candidateKey}
                    candidateTitle={deleteAction.candidateTitle}
                    deleting={deleteAction.deleting}
                    onDelete={deleteAction.onDelete}
                />
            ) : null}
        </View>
    );
}

/**
 * The destructive Agent-side control for one listed candidate. It lives in an
 * always-present row overflow — never a hover-only affordance — so touch and
 * keyboard users reach it the same way, and it carries its own accessible name
 * because a bare ellipsis says nothing about which session it acts on.
 */
const EMPTY_COMPACT_ACTION_IDS: string[] = [];
const NOOP = () => undefined;

const ExternalSessionBrowseCandidateActions = React.memo(
    function ExternalSessionBrowseCandidateActions(props: Readonly<{
        candidate: ExternalSessionBrowseCandidate;
        candidateKey: string;
        candidateTitle: string;
        deleting: boolean;
        onDelete: (candidate: ExternalSessionBrowseCandidate) => void;
    }>) {
        const handleDelete = React.useCallback(
            () => props.onDelete(props.candidate),
            [props.candidate, props.onDelete],
        );
        const actions = React.useMemo((): ItemAction[] => [{
            id: 'delete_agent_session',
            title: t('common.delete'),
            icon: 'trash',
            destructive: true,
            disabled: props.deleting,
            onPress: handleDelete,
        }], [handleDelete, props.deleting]);
        return (
            <ItemRowActions
                title={props.candidateTitle}
                actions={actions}
                // One destructive control always behind the overflow: a compact
                // row must not surface a delete icon under the user's thumb.
                compactThreshold={Number.POSITIVE_INFINITY}
                compactActionIds={EMPTY_COMPACT_ACTION_IDS}
                overflowTriggerTestID={`external-session-candidate-actions:${props.candidateKey}`}
                overflowTriggerAccessibilityLabel={t(
                    'externalSessions.browseCandidateActionsAccessibilityLabel',
                    { title: props.candidateTitle },
                )}
            />
        );
    },
);

const UNKNOWN_PROJECT_KEY = '<unknown-project>';

type BrowseCandidateProjectGroup = {
    path: string;
    candidateIndexes: number[];
};

type ProjectedBrowseCandidate = SelectionListOption & Readonly<{
    renderLabel: () => string;
    renderAccessibilityLabel: () => string;
    /** The candidate's Agent mark; a host draws it at its own glyph size (the picker row's, else the table's). */
    icon?: (sizePx?: number) => React.ReactElement;
    subtitleContent: () => React.ReactElement;
    /** A conversation hit's matched words alone, for a table whose columns already carry its facts; null without them. */
    hitExcerpt: () => React.ReactElement | null;
    onSelect: () => void;
    candidate: ExternalSessionBrowseCandidate;
    folder: string | null;
    thread: () => string | null;
    accessoryField: (field: 'activity' | 'library' | 'actions') => React.ReactNode;
}>;

type BrowseCandidateProjection = Omit<SelectionListVirtualizedOptionSource, 'getOption'> & Readonly<{
    getOption: (index: number) => ProjectedBrowseCandidate;
}>;

function buildCandidateVirtualizedSource(params: Readonly<{
    candidates: readonly ExternalSessionBrowseCandidate[];
    getInteractionState: () => Readonly<{
        candidateActionsDisabled: boolean;
        linkingSessionId: string | null;
        deletingCandidateKey: string | null;
        candidateDeleteSupported: boolean;
        offline: boolean;
        interaction: ExternalSessionsBrowseInteraction;
        searchTarget: 'metadata' | 'content';
        searchQuery: string;
        hitStatusInMeta: boolean;
    }>;
    theme: AppTheme;
    density: ReturnType<typeof useResolvedItemDensity>;
    agentIdentity?: BrowseAgentIdentity | null;
    agentLabel?: string | null;
    machineLabel?: string | null;
    machineHomeDir?: string | null;
    selectionAuthorityGeneration: number;
    onSelectCandidate: (candidate: ExternalSessionBrowseCandidate, selectionAuthorityGeneration: number) => void;
    onDeleteCandidate: (candidate: ExternalSessionBrowseCandidate, selectionAuthorityGeneration: number) => void;
}>): BrowseCandidateProjection {
    let titleByRemoteSessionId: Map<string, string> | undefined;
    if (params.candidates.some((candidate) => candidate.thread?.parentRemoteSessionId)) {
        titleByRemoteSessionId = new Map();
        for (const candidate of params.candidates) {
            if (candidate.title) titleByRemoteSessionId.set(candidate.remoteSessionId, candidate.title);
        }
    }
    const presentationContext: BrowseCandidatePresentationContext = {
        theme: params.theme,
        density: params.density,
        agentLabel: params.agentLabel,
        machineLabel: params.machineLabel,
        machineHomeDir: params.machineHomeDir,
        titleByRemoteSessionId,
    };
    const groups: BrowseCandidateProjectGroup[] = [];
    const projectGroupIndexByPath = new Map<string, number>();
    const candidatePaths: Array<string | null> = new Array(params.candidates.length);
    for (let candidateIndex = 0; candidateIndex < params.candidates.length; candidateIndex += 1) {
        const candidate = params.candidates[candidateIndex]!;
        const path = readExternalSessionBrowseCandidatePath(candidate);
        candidatePaths[candidateIndex] = path;
        const groupKey = path ?? UNKNOWN_PROJECT_KEY;
        const existingGroupIndex = projectGroupIndexByPath.get(groupKey);
        if (existingGroupIndex !== undefined) {
            groups[existingGroupIndex]!.candidateIndexes.push(candidateIndex);
            continue;
        }
        projectGroupIndexByPath.set(groupKey, groups.length);
        groups.push({ path: groupKey, candidateIndexes: [candidateIndex] });
    }
    const items: SelectionListVirtualizedOptionSourceItem[] = [];
    const navigationOptionIndexes: number[] = [];
    const navigationIndexByOptionIndex: number[] = new Array(params.candidates.length).fill(-1);
    const itemIndexByOptionIndex: number[] = [];
    const optionIndexById = new Map<string, number>();
    let indexedNavigationCursor = 0;
    let positionInSet = 0;
    for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
        items.push({ kind: 'section-header', key: `project:${groups[groupIndex]!.path}::header`, sectionIndex: groupIndex });
        for (const candidateIndex of groups[groupIndex]!.candidateIndexes) {
            positionInSet += 1;
            navigationIndexByOptionIndex[candidateIndex] = navigationOptionIndexes.length;
            navigationOptionIndexes.push(candidateIndex);
            const candidate = params.candidates[candidateIndex]!;
            itemIndexByOptionIndex[candidateIndex] = items.length;
            items.push({
                kind: 'option',
                // Read lazily (only mounted rows are keyed by the window), but from this listing's
                // own candidate, so a row of a replaced listing still keys itself.
                get key() {
                    return readExternalSessionBrowseCandidateKey(candidate);
                },
                optionIndex: candidateIndex,
                positionInSet,
            });
        }
    }

    const getCandidate = (candidateIndex: number): ExternalSessionBrowseCandidate => {
        const candidate = params.candidates[candidateIndex];
        if (!candidate) throw new Error('External-session candidate source index is out of bounds');
        return candidate;
    };
    const getOptionId = (candidateIndex: number): string => (
        readExternalSessionBrowseCandidateKey(getCandidate(candidateIndex))
    );
    /**
     * Deletion is fenced by the same selection authority as activation: this
     * source is rebuilt whenever the browse scope changes, so a control still
     * reachable from the previous listing — a row overflow left open across the
     * switch — carries the generation it was rendered for.
     */
    const deleteCandidateAtSelectionAuthority = (candidate: ExternalSessionBrowseCandidate): void => {
        params.onDeleteCandidate(candidate, params.selectionAuthorityGeneration);
    };
    /**
     * Linking is single-flight at the screen owner: while one link is in flight it
     * drops every other candidate activation. A row that still looks pressable but
     * is silently ignored is a lie, so activation is withheld from the whole list —
     * not only the pending row — for as long as a link is outstanding. The pending
     * row keeps its own spinner, and closing the surface stays available.
     */
    const isFocusableOptionIndex = (candidateIndex: number): boolean => {
        const interaction = params.getInteractionState();
        return !interaction.candidateActionsDisabled
            && interaction.linkingSessionId === null
            && candidateIndex >= 0
            && candidateIndex < params.candidates.length
            && (interaction.searchTarget !== 'content' || getCandidate(candidateIndex).match !== undefined)
            && !isExternalSessionBrowseCandidateOfflineInert({
                offline: interaction.offline,
                interaction: interaction.interaction,
                linkedSessionId: params.candidates[candidateIndex]?.linkedSessionId,
            });
    };

    return {
        items,
        optionCount: params.candidates.length,
        findItemIndexByOptionIndex: candidateIndex => itemIndexByOptionIndex[candidateIndex] ?? -1,
        get stateKey(): string {
            const interaction = params.getInteractionState();
            return [
                interaction.candidateActionsDisabled ? 'disabled' : 'enabled',
                interaction.linkingSessionId ?? '',
                interaction.candidateDeleteSupported ? 'deletable' : 'undeletable',
                interaction.deletingCandidateKey ?? '',
                interaction.offline ? 'offline' : 'online',
                interaction.interaction,
                interaction.searchTarget,
                interaction.hitStatusInMeta ? 'status-in-meta' : 'status-beside-title',
            ].join('\u0000');
        },
        getOption: (candidateIndex: number): ProjectedBrowseCandidate => {
            const candidate = getCandidate(candidateIndex);
            const candidateKey = readExternalSessionBrowseCandidateKey(candidate);
            const candidatePath = candidatePaths[candidateIndex] ?? null;
            const interaction = params.getInteractionState();
            const isPending = candidateKey === interaction.linkingSessionId;
            const agentIdentity = params.agentIdentity;
            const deleteAction = interaction.candidateDeleteSupported ? {
                candidateKey,
                candidateTitle: resolveBrowseCandidateMatchingLabel(candidate),
                deleting: interaction.deletingCandidateKey !== null,
                onDelete: deleteCandidateAtSelectionAuthority,
            } : null;
            const resolveHitSnippet = () => resolveConversationHitSnippet({
                title: resolveBrowseCandidateIdentity(presentationContext, candidate, candidatePath).title,
                snippet: candidate.match?.snippet ?? t('externalSessions.browseContentNotSearchable'), query: interaction.searchQuery,
            });
            return {
                candidate,
                folder: candidatePath && formatSessionPath(candidatePath, params.machineHomeDir ?? undefined),
                thread: () => resolveBrowseCandidateRowIdentity(presentationContext, candidate, candidatePath).threadLabel,
                accessoryField: field => renderBrowseCandidateRightAccessory(candidate, deleteAction, field),
                id: candidateKey,
                testID: `direct-session-candidate:${candidateKey}`,
                // Browse owns server-side search, so this stays a cheap
                // synchronous matching fallback while the visible title is
                // resolved only by the mounted SelectionList row.
                label: resolveBrowseCandidateMatchingLabel(candidate),
                renderLabel: () => {
                    const title = resolveBrowseCandidateIdentity(presentationContext, candidate, candidatePath).title;
                    return interaction.searchTarget === 'content' ? stripMarkdown(title) : title;
                },
                renderAccessibilityLabel: () => resolveBrowseCandidateAccessibilityLabel(
                    presentationContext,
                    candidate,
                    candidatePath,
                ),
                icon: agentIdentity ? (sizePx = 20) => (
                    <AgentCatalogIdentityIcon
                        entry={agentIdentity.entry}
                        machineId={agentIdentity.machineId}
                        serverId={agentIdentity.serverId}
                        current={agentIdentity.current}
                        size={sizePx}
                        testID={`external-session-candidate-agent:${candidate.remoteSessionId}`}
                    />
                ) : undefined,
                subtitle: candidatePath ?? '',
                // A hit's mark and status belong to its title; the snippet and meta run beneath (lab H2).
                ...(interaction.searchTarget === 'content'
                    ? { contentAlign: 'start' as const, labelHighlightQuery: interaction.searchQuery.trim() || undefined } : {}),
                subtitleContent: () => interaction.searchTarget === 'content'
                    ? <ConversationHitSummary
                        snippet={resolveHitSnippet()}
                        query={interaction.searchQuery}
                        where={resolveConversationHitWhere(resolveBrowseCandidateRowIdentity(presentationContext, candidate, candidatePath))}
                        atMs={candidate.updatedAtMs} messageCount={candidate.messageCount}
                        status={interaction.hitStatusInMeta ? resolveConversationHitStatusLabel(candidate) : null} testID={`external-session-candidate-match:${candidate.remoteSessionId}`} />
                    : renderBrowseCandidateSubtitle(presentationContext, candidate, candidatePath),
                hitExcerpt: () => {
                    const snippet = interaction.searchTarget === 'content' ? resolveHitSnippet() : null;
                    return snippet === null ? null : <ConversationHitSummary snippet={snippet} query={interaction.searchQuery}
                        testID={`external-session-candidate-match:${candidate.remoteSessionId}`} />;
                },
                // A hit says once whether it is already in Happier (lab H2); Titles keeps its Linked/Imported marks.
                rightAccessory: () => interaction.searchTarget === 'content'
                    ? interaction.hitStatusInMeta ? null : <ConversationHitStatus candidate={candidate} testID={`external-session-candidate-status:${candidate.remoteSessionId}`} />
                    : renderBrowseCandidateRightAccessory(candidate, deleteAction),
                // The overflow control is interactive, so it must not live inside
                // the row's own activation target.
                rightAccessoryOutsidePressable: interaction.candidateDeleteSupported,
                onSelect: () => params.onSelectCandidate(candidate, params.selectionAuthorityGeneration),
                disabled: !isFocusableOptionIndex(candidateIndex),
                loading: isPending || interaction.deletingCandidateKey === candidateKey,
            };
        },
        getOptionId,
        findOptionIndexById: (optionId: string): number => {
            const cached = optionIndexById.get(optionId);
            if (cached !== undefined) return cached;
            // Incrementally index only as far as needed so a 10k-row virtualized mount
            // looking up row 0 never reads unmounted candidate keys, while every key is
            // read at most once across the lifetime of the listing (O(1) thereafter).
            while (indexedNavigationCursor < navigationOptionIndexes.length) {
                const candidateIndex = navigationOptionIndexes[indexedNavigationCursor]!;
                indexedNavigationCursor += 1;
                const key = getOptionId(candidateIndex);
                if (!optionIndexById.has(key)) {
                    optionIndexById.set(key, candidateIndex);
                }
                if (key === optionId) {
                    return optionIndexById.get(optionId) ?? candidateIndex;
                }
            }
            return -1;
        },
        getFirstFocusableOptionIndex: (): number => {
            for (const candidateIndex of navigationOptionIndexes) {
                if (isFocusableOptionIndex(candidateIndex)) return candidateIndex;
            }
            return -1;
        },
        getNextFocusableOptionIndex: (currentCandidateIndex: number, direction: -1 | 1): number => {
            if (navigationOptionIndexes.length === 0) return -1;
            const currentNavigationIndex = currentCandidateIndex >= 0 && currentCandidateIndex < navigationIndexByOptionIndex.length
                ? navigationIndexByOptionIndex[currentCandidateIndex]!
                : -1;
            let navigationIndex = currentNavigationIndex >= 0
                ? currentNavigationIndex
                : direction === 1 ? -1 : 0;
            for (let checked = 0; checked < navigationOptionIndexes.length; checked += 1) {
                navigationIndex = (navigationIndex + direction + navigationOptionIndexes.length)
                    % navigationOptionIndexes.length;
                const candidateIndex = navigationOptionIndexes[navigationIndex]!;
                if (isFocusableOptionIndex(candidateIndex)) return candidateIndex;
            }
            return -1;
        },
        isFocusableOptionIndex,
        getHeader: (groupIndex: number) => {
            const group = groups[groupIndex];
            if (!group) throw new Error('External-session candidate source section is out of bounds');
            return {
                id: `project:${group.path}`,
                title: group.path === UNKNOWN_PROJECT_KEY
                    ? t('externalSessions.browseCandidates')
                    : formatSessionPath(group.path, params.machineHomeDir ?? undefined),
                // A project folder is a path; the "Conversations" fallback is a word.
                monoTitle: group.path !== UNKNOWN_PROJECT_KEY,
                count: group.candidateIndexes.length,
                rightAccessory: params.getInteractionState().searchTarget === 'content'
                    && group.candidateIndexes.some(index => getCandidate(index).searchMode === 'indexed')
                    && group.candidateIndexes.some(index => getCandidate(index).searchMode === 'standard')
                    ? t('conversationSearch.mixedResults') : undefined,
            };
        },
    };
}

const BROWSE_COLLECTION_ID = 'happier.externalSessions';
type BrowseCollectionRow = Readonly<{
    index: number;
    id: string;
    read: () => ProjectedBrowseCandidate;
}>;
const collectionRowKey = (row: BrowseCollectionRow) => row.id;
const collectionRowTitle = (row: BrowseCollectionRow) => row.read().renderLabel();
function useProjectedCollectionRow(row: BrowseCollectionRow): BrowseCollectionRow {
    const option = row.read();
    return { ...row, read: () => option };
}
function useBrowseRowActions(row: BrowseCollectionRow) {
    const option = row.read();
    return { busy: option.loading, accessory: option.accessoryField('actions') };
}

/** The Browse table's columns, read by the table and by the band's View menu that shows, hides and orders them. */
function browseCollectionFields(): NonNullable<CollectionAnatomy<BrowseCollectionRow>['fields']> {
    return [
        // A path tells rows apart by its end (the project), so it gets the room a long path needs, in the mono face.
        { key: 'folder', title: t('newSession.wizardSection.folder'), minWidth: 176, maxWidth: 360, priority: 3, render: row => {
            const folder = row.read().folder;
            return folder ? <CollectionCellText identifier>{folder}</CollectionCellText> : null;
        } },
        { key: 'activity', title: t('sessionInfo.activity'), minWidth: 95, priority: 4, render: row => row.read().accessoryField('activity') },
        { key: 'messages', title: t('universalSearch.sections.messages'), minWidth: 78, priority: 2, align: 'end', render: row => row.read().candidate.messageCount },
        { key: 'library', title: t('externalSessions.browseContentInHappier'), minWidth: 115, priority: 5, render: row => row.read().accessoryField('library') },
        { key: 'updated', title: t('sessionsList.library.updated'), minWidth: 90, priority: 4, align: 'end', render: row => {
            const time = row.read().candidate.updatedAtMs;
            return time > 0 ? formatShortRelativeTime(time) : null;
        } },
        { key: 'created', title: t('sessionsList.library.created'), minWidth: 90, priority: 1, defaultHidden: true, align: 'end', render: row => {
            const time = row.read().candidate.sourceDates?.createdAtMs;
            return time ? formatShortRelativeTime(time) : null;
        } },
        { key: 'thread', title: t('externalSessions.browseCollectionThread'), minWidth: 110, priority: 1, defaultHidden: true, render: row => row.read().thread() },
    ];
}

function ExternalSessionBrowseCollection(props: Readonly<{
    projection: BrowseCandidateProjection;
    contentSearch: boolean;
    pagination: SelectionListPagination | undefined;
    focusRequest: Readonly<{ key: string }> | undefined;
    /** The shown columns the table's width admits and those no row fills, for the band's View menu. */
    onColumnsFit: (ids: readonly string[] | null, emptyIds: readonly string[]) => void;
}>) {
    const { projection, contentSearch, pagination, focusRequest } = props;
    const label = t('externalSessions.browseHeaderTitle');
    const phone = useDeviceType() === 'phone';
    const rows = React.useMemo(() => Array.from({ length: projection.optionCount }, (_, index): BrowseCollectionRow => ({
        index, id: projection.getOptionId(index), read: () => projection.getOption(index),
    })), [projection]);
    const open = React.useCallback((id: string | null) => {
        if (id === null) return;
        const index = projection.findOptionIndexById(id);
        if (index >= 0) projection.getOption(index).onSelect();
    }, [projection]);
    const continuation = pagination?.hasMore && !pagination.error && !contentSearch ? pagination : undefined;
    const footer = continuation ? undefined : pagination;
    const window = React.useMemo(() => continuation ? {
        kind: 'partial' as const,
        continuations: [{ key: continuation.requestKey ?? 'browse', label: continuation.moreLabel, load: continuation.onEndReached,
            busy: continuation.loadingMore, whenVisible: true }],
    } : undefined, [continuation]);
    const model = useHappierCollection({ items: rows, keyOf: collectionRowKey, window, openKey: null, onOpenChange: open });
    // A changed admission/search state invalidates Collection navigation and its mounted rows, while the key inventory stays stable.
    const stateKey = projection.stateKey;
    const selection = React.useMemo(() => ({
        isItemActivatable: (row: BrowseCollectionRow) => projection.isFocusableOptionIndex(row.index),
        focusRequest,
    }), [focusRequest, projection, stateKey]);
    const language = usePreferredLanguage();
    const anatomy = React.useMemo((): CollectionAnatomy<BrowseCollectionRow> => ({
        title: collectionRowTitle,
        accessibilityLabel: row => row.read().renderAccessibilityLabel(),
        testID: row => `direct-session-candidate:${row.id}`,
        glyph: row => row.read().icon?.(HAPPIER_COLLECTION_LIST_METRICS.rowGlyph) ?? null,
        columnTitles: { title: t('sessionsList.library.session') },
        // The table's Updated and Messages columns carry the hit's facts, so only its matched words sit under the title.
        titleCell: contentSearch ? { render: row => {
            const option = row.read();
            const title = collectionRowTitle(row);
            return <View>
                <Text numberOfLines={2}><FindHighlightedText text={title} ranges={queryRanges(title, option.labelHighlightQuery ?? '')} /></Text>
                {option.hitExcerpt()}
            </View>;
        } } : undefined,
        byline: row => row.read().subtitleContent(),
        listFact: row => contentSearch ? renderSelectionListAccessory(row.read().rightAccessory) ?? null : row.read().accessoryField('library'),
        fields: browseCollectionFields(),
    }), [contentSearch, language, stateKey]);
    return <CoreCollectionScope>
        <Collection model={model} anatomy={anatomy} selection={selection} useRowItem={useProjectedCollectionRow} useRowActions={useBrowseRowActions}
            accessibilityLabel={label} testID="external-session-browse-collection" presentation={phone ? 'list' : 'table'} detail="none"
            minListWidth={320} minDetailWidth={320} preferredListRatio={1} columns={{ collectionId: BROWSE_COLLECTION_ID }}
            onColumnsFit={props.onColumnsFit}
            afterRows={footer ? <SelectionListPaginationFooter pagination={footer} a11yPattern="grid"
                rootTestID="direct-session-candidates" onRetry={footer.onRetry ?? NOOP} /> : undefined} />
    </CoreCollectionScope>;
}

/**
 * Before anything arrives the list shows skeleton rows in place of the results (no "Loading…" text).
 */
function BrowseLoadingState(): React.ReactElement {
    return (
        <View style={styles.loading}>
            <View
                testID="direct-session-candidates:loading"
                style={styles.loadingProgressRegion}
                accessibilityRole="text"
                accessibilityLabel={t('common.loading')}
                accessibilityLiveRegion="polite"
                {...({ role: 'status', 'aria-live': 'polite' } as Record<string, unknown>)}
            >
                <SkeletonRows rows={7} {...SELECTION_LIST_SKELETON_ROW_SHAPE} rowTestID={(index) => `direct-session-candidates:loading:row-${index}`} />
            </View>
        </View>
    );
}

/**
 * The machine scope the browser is looking at, owned by the screen. It decides which state speaks
 * first: a missing machine or an absent choice outranks anything the (unreachable) machine's agents
 * could report.
 */
export type ExternalSessionBrowseScope =
    | Readonly<{ kind: 'ready' }>
    | Readonly<{ kind: 'unselected'; onChooseMachine?: () => void }>
    | Readonly<{ kind: 'gone'; homeName: string | null; onChooseMachine?: () => void }>
    /** The inventory read's own status, without inferring whether its Home is reachable. */
    | Readonly<{ kind: 'inventory'; status: Exclude<MachineInventoryReadStatus, 'idle'>; onChooseMachine?: () => void }>
    | Readonly<{ kind: 'offline'; onChooseMachine?: () => void }>
    | Readonly<{ kind: 'locked'; onChooseMachine?: () => void }>;

const READY_SCOPE: ExternalSessionBrowseScope = { kind: 'ready' };

export const ExternalSessionBrowseCandidatesList = React.memo(function ExternalSessionBrowseCandidatesList(props: Readonly<{
    candidates: readonly ExternalSessionBrowseCandidate[];
    loading: boolean;
    error: string | null;
    offline?: boolean;
    nextCursor: string | null;
    paginationRequestKey: string | null;
    loadingMore: boolean;
    searchAugmenting: boolean;
    searchIncomplete: boolean;
    annotationsIncomplete: boolean;
    cancelled?: boolean;
    linkingSessionId: string | null;
    deletingCandidateKey?: string | null;
    candidateDeleteSupported?: boolean;
    candidateActionsDisabled?: boolean;
    interaction?: ExternalSessionsBrowseInteraction;
    searchQuery: string;
    searchTarget?: 'metadata' | 'content';
    contentSearchSupported?: boolean;
    contentSearchExplicitlyUnsupported?: boolean;
    contentSearchSubmitted?: boolean;
    contentCoverage?: 'complete' | 'partial' | 'unsupported' | null;
    contentCoverageLabel?: string;
    contentScanAvailable?: boolean;
    /** Set when Search on demand is off on the machine, so Return cannot scan; opens Settings › Search. */
    onOpenContentSearchSettings?: () => void;
    onSearchSubmit?: (query: string) => void;
    onSearchQueryChange: (query: string) => void;
    selectionAuthorityGeneration: number;
    onSelectCandidate: (candidate: ExternalSessionBrowseCandidate, selectionAuthorityGeneration: number) => void;
    onDeleteCandidate?: (
        candidate: ExternalSessionBrowseCandidate,
        selectionAuthorityGeneration: number,
    ) => void;
    onLoadMore: () => void;
    onRetry?: () => void;
    /** Stops a running Conversations (content) search. */
    onStopContentSearch?: () => void;
    onRequestClose?: () => void;
    agentIdentity?: BrowseAgentIdentity | null;
    agentLabel?: string | null;
    machineLabel?: string | null;
    machineShared?: boolean;
    machineHomeDir?: string | null;
    sourceLabel?: string | null;
    projectionPhase?: 'loading' | 'ready' | 'unsupported' | 'error';
    /** Why the projection read failed, with `projectionPhase: 'error'`. */
    projectionFailureReason?: MachineContributionRegistryProjectionFailureReason;
    projectionDiagnostic?: DaemonProjectionHydrationDiagnostic;
    browseCapabilityAvailable?: boolean;
    /** The machine scope; see {@link ExternalSessionBrowseScope}. Absent means ready. */
    scope?: ExternalSessionBrowseScope;
    /** The browser's scope (machine, Agent, source) as SelectionList filters beside the search band. */
    filters?: ReadonlyArray<SelectionListFilter>;
    /** Controls that trail the search band after the filters (the ⋯ menu, close). */
    bandTrailing?: React.ReactNode;
    /** What the field searches (Titles | Conversations), on a row beneath it where the band has no room for it. */
    searchTargetRow?: React.ReactNode;
    /** The search band's placeholder ("Search Claude sessions…"). */
    searchPlaceholder?: string;
    /** Another agent on this machine that can share sessions, offered when this one has none. */
    alternativeAgent?: Readonly<{ label: string; onSelect: () => void }> | null;
}>) {
    const { theme } = useUnistyles() as { theme: AppTheme };
    const itemDensity = useResolvedItemDensity(undefined);
    const onSelectCandidateRef = React.useRef(props.onSelectCandidate);
    onSelectCandidateRef.current = props.onSelectCandidate;
    const handleSelectCandidate = React.useCallback(
        (candidate: ExternalSessionBrowseCandidate, selectionAuthorityGeneration: number) => {
            onSelectCandidateRef.current(candidate, selectionAuthorityGeneration);
        },
        [],
    );
    const onDeleteCandidateRef = React.useRef(props.onDeleteCandidate);
    onDeleteCandidateRef.current = props.onDeleteCandidate;
    const handleDeleteCandidate = React.useCallback((
        candidate: ExternalSessionBrowseCandidate,
        selectionAuthorityGeneration: number,
    ) => {
        onDeleteCandidateRef.current?.(candidate, selectionAuthorityGeneration);
    }, []);
    const candidateActionsDisabled = props.candidateActionsDisabled === true;
    // The affordance needs both the listing's advertisement and a consumer that
    // can actually perform it; either one missing keeps the row read-only.
    const candidateDeleteSupported = props.candidateDeleteSupported === true
        && props.onDeleteCandidate !== undefined;
    const offline = props.offline === true;
    const interaction: ExternalSessionsBrowseInteraction = props.interaction ?? 'openSession';
    const opensSession = interaction === 'openSession';
    const searchTarget = props.searchTarget ?? 'metadata';
    const isContentSearch = searchTarget === 'content';
    // The list's own width, not the window's: Browse is often a pane or a sheet. Only the boolean is state.
    const [hitStatusInMeta, setHitStatusInMeta] = React.useState(false);
    const handleRootLayout = React.useCallback((event: LayoutChangeEvent) => {
        const next = isConversationHitStatusInMeta(event.nativeEvent.layout.width);
        setHitStatusInMeta((current) => (current === next ? current : next));
    }, []);
    const interactionStateRef = React.useRef({
        candidateActionsDisabled,
        linkingSessionId: props.linkingSessionId,
        deletingCandidateKey: props.deletingCandidateKey ?? null,
        candidateDeleteSupported,
        offline,
        interaction,
        searchTarget,
        searchQuery: props.searchQuery,
        hitStatusInMeta,
    });
    interactionStateRef.current = {
        candidateActionsDisabled,
        linkingSessionId: props.linkingSessionId,
        deletingCandidateKey: props.deletingCandidateKey ?? null,
        candidateDeleteSupported,
        offline,
        interaction,
        searchTarget,
        searchQuery: props.searchQuery,
        hitStatusInMeta,
    };
    const getInteractionState = React.useCallback(() => interactionStateRef.current, []);
    const virtualizedOptionSource = React.useMemo(
        () => props.candidates.length === 0 ? null : buildCandidateVirtualizedSource({
            candidates: props.candidates,
            getInteractionState,
            theme,
            density: itemDensity,
            agentIdentity: props.agentIdentity,
            agentLabel: props.agentLabel,
            machineLabel: props.machineLabel,
            machineHomeDir: props.machineHomeDir,
            selectionAuthorityGeneration: props.selectionAuthorityGeneration,
            onSelectCandidate: handleSelectCandidate,
            onDeleteCandidate: handleDeleteCandidate,
        }),
        [
            getInteractionState,
            handleDeleteCandidate,
            handleSelectCandidate,
            itemDensity,
            props.agentIdentity,
            props.agentLabel,
            props.candidates,
            props.machineHomeDir,
            props.machineLabel,
            props.selectionAuthorityGeneration,
            theme,
        ],
    );
    const hasSearchQuery = props.searchQuery.trim().length > 0;
    const browseCollection = opensSession ? virtualizedOptionSource : null;
    const [focusRequest, setFocusRequest] = React.useState<Readonly<{ key: string }> | undefined>(undefined);
    const onFocusContent = React.useCallback((direction: 1 | -1) => {
        if (!browseCollection) return false;
        const index = browseCollection.getNextFocusableOptionIndex(-1, direction);
        if (index < 0) return false;
        setFocusRequest({ key: browseCollection.getOptionId(index) });
        return true;
    }, [browseCollection]);
    const rootStep = React.useMemo<SelectionListStep>(() => ({
        id: 'external-session-candidates',
        inputPlaceholder: props.searchPlaceholder ?? t('externalSessions.browseSearchPlaceholder'),
        disableInputFilter: true,
        // The same keys as Search / ⌘K, shown only with a hardware keyboard.
        footerHints: [
            { id: 'move', label: '↑↓', description: t('commandPalette.hints.move') },
            { id: 'open', label: '↵', description: t('commandPalette.hints.open') },
            { id: 'close', label: 'esc', description: t('commandPalette.hints.close') },
        ],
        // Only reached while a cursor page is still continuing; a settled empty listing and a
        // search without matches are content states below.
        emptyStateLabel: isContentSearch ? '' : t(hasSearchQuery
            ? 'externalSessions.browseNoSearchResults'
            : 'externalSessions.browseNoCandidates'),
        sections: [],
        ...(virtualizedOptionSource === null || browseCollection ? {} : { virtualizedOptionSource }),
    }), [browseCollection, hasSearchQuery, isContentSearch, props.searchPlaceholder, virtualizedOptionSource]);
    const handleSelect = NOOP;
    const searchIncompleteAnnouncement = !isContentSearch && props.searchIncomplete && props.candidates.length > 0
        ? t('externalSessions.browseSearchIncomplete', {
            count: props.candidates.length,
        })
        : null;
    // A listing that could not confirm some statuses says so.
    const showAnnotationsIncomplete = props.annotationsIncomplete && props.candidates.length > 0;
    const annotationsIncompleteAnnouncement = showAnnotationsIncomplete
        ? t('externalSessions.browseAnnotationsIncomplete')
        : null;
    // One message per state: with rows on screen, "Search more conversations" or the footer's failure
    // already says the search is unfinished, so the coverage line speaks only when nothing else does.
    const showContentCoverage = isContentSearch && props.contentCoverage !== 'complete'
        && (props.candidates.length > 0
            ? props.nextCursor === null && !props.error
            : props.contentCoverage === 'partial' && props.nextCursor !== null && !props.error);
    // With rows on screen the coverage closes the list (lab H2 "Searched …"); with none and more to search it
    // says what is true, that nothing has matched yet, rather than blaming coverage.
    const contentCoverageLine = showContentCoverage
        ? t(props.candidates.length > 0 ? 'externalSessions.browseContentPartial' : 'externalSessions.browseContentNothingYet')
        : null;
    // History's words when the search says which machine was not covered (one coverage voice on both surfaces).
    const contentCoverageText = props.contentCoverageLabel || contentCoverageLine;
    const contentCoverageAnnouncement = isContentSearch ? contentCoverageText || null : contentCoverageLine;
    const incompleteAnnouncement = [searchIncompleteAnnouncement, contentCoverageAnnouncement, annotationsIncompleteAnnouncement]
        .filter((announcement): announcement is string => announcement !== null)
        .join(' ') || null;
    useIosAccessibilityAnnouncement(incompleteAnnouncement);

    const hasLoadedRows = props.candidates.length > 0;
    // The table's View menu stands in the band beside the page's own menu (the Sessions page's View), never as a bare
    // "⋯" over the table; a phone's list draws no columns, so it never reports a fit and keeps no View.
    const columnsFit = useCollectionColumnsFit();
    const fittedColumns = columnsFit.fit?.fittedIds ?? null;
    const columnsLanguage = usePreferredLanguage();
    const menuColumns = React.useMemo(() => collectionColumnsMenuColumns(
        { id: 'title', title: t('sessionsList.library.session') }, browseCollectionFields(),
    ), [columnsLanguage]);
    const columnsMenu = browseCollection && hasLoadedRows && fittedColumns !== null ? (
        <CollectionColumnsMenuButton testID="external-session-browse-collection:columns" trigger="labelled"
            label={t('workflows.destination.columns.view')} collectionId={BROWSE_COLLECTION_ID} columns={menuColumns} fittedIds={fittedColumns}
            emptyIds={columnsFit.fit?.emptyIds} />
    ) : null;
    // "Search more conversations" that adds no row changes nothing on screen, so the list says what happened.
    // The row count at the press is the reference; a page that failed is the error line's to report.
    const [askedAtRows, setAskedAtRows] = React.useState<number | null>(null);
    const searchMoreConversations = React.useCallback(() => {
        setAskedAtRows(props.candidates.length);
        props.onLoadMore();
    }, [props.candidates.length, props.onLoadMore]);
    const nothingNewFromMore = isContentSearch && hasLoadedRows && askedAtRows !== null && !props.loading && !props.loadingMore
        && !props.error && !props.cancelled && props.candidates.length <= askedAtRows;
    const projectionPhase = props.projectionPhase ?? 'ready';
    const scope = props.scope ?? READY_SCOPE;
    const projectionFailureCopy = projectionPhase === 'unsupported' || projectionPhase === 'error'
        ? resolveBrowseProjectionFailureCopy({
            phase: projectionPhase,
            failureReason: props.projectionFailureReason,
            diagnostic: props.projectionDiagnostic,
            machineName: props.machineLabel?.trim() || null,
            machineShared: props.machineShared,
        })
        : null;
    // Retained rows stay usable; the footer line names what failed beside Retry.
    const projectionFailureMessage = projectionFailureCopy?.title ?? null;
    // The visible loading state is a live region on web/Android; iOS mirrors it.
    const loadingAnnouncement = !hasLoadedRows && (projectionPhase === 'loading' || props.loading || props.loadingMore
            || (scope.kind === 'inventory' && scope.status === 'loading'))
        ? t('common.loading')
        : null;
    useIosAccessibilityAnnouncement(loadingAnnouncement);
    const presentationError = props.offline
        ? t('externalSessions.browseMachineOfflineBody')
        : props.error;
    const retainedRowsLoading = hasLoadedRows
        && (props.loading || projectionPhase === 'loading');
    const machineName = props.machineLabel?.trim() || null;
    const machineInSentence = machineName ?? t('externalSessions.browseThisMachine');
    const trimmedQuery = props.searchQuery.trim();
    const onChooseMachine = scope.kind === 'ready' ? undefined : scope.onChooseMachine;
    const chooseAnother = onChooseMachine
        ? { label: t('externalSessions.browseChooseAnotherMachine'), onPress: onChooseMachine }
        : undefined;
    const retry = props.onRetry ? { label: t('common.retry'), onPress: props.onRetry } : undefined;
    const offlineTitle = machineName
        ? t('externalSessions.browseMachineOfflineTitle', { machine: machineName })
        : t('externalSessions.browseThisMachineOfflineTitle');
    /**
     * One state speaks at a time, in order of what the user must fix first: the machine choice, a
     * machine that is gone or away, the machine's Happier service, whether any agent there can share,
     * then the listing itself. A missing machine therefore never reads as "no agent can browse".
     * The toolbar above stays on screen in every state, since it holds the control that recovers it.
     */
    const contentState = hasLoadedRows ? undefined : scope.kind === 'unselected' ? (
        <SurfaceStateCard
            testID="direct-session-candidates:no-machine"
            kind="empty"
            iconName="desktop"
            title={t('externalSessions.browseChooseMachineTitle')}
            reason={t('externalSessions.browseChooseMachineBody')}
            action={onChooseMachine
                ? { label: t('externalSessions.browseChooseMachineTitle'), onPress: onChooseMachine }
                : undefined}
        />
    ) : scope.kind === 'gone' ? (
        <SurfaceStateCard
            testID="direct-session-candidates:machine-gone"
            kind="unavailable"
            iconName="desktop"
            accessibilitySemantics="status"
            title={scope.homeName
                ? t('settingsPlugins.targetSelection.missingInHome', { home: scope.homeName })
                : t('settingsPlugins.targetSelection.missingInThisHome')}
            reason={t('externalSessions.browseMachineGoneBody')}
            action={onChooseMachine
                ? { label: t('settingsPlugins.targetSelection.chooseAnother'), onPress: onChooseMachine }
                : undefined}
        />
    ) : scope.kind === 'inventory' && scope.status === 'loading' ? (
        <BrowseLoadingState />
    ) : scope.kind === 'inventory' ? (
        <SurfaceStateCard
            testID="direct-session-candidates:inventory-unavailable"
            kind={scope.status === 'error' ? 'error' : 'unavailable'}
            iconName="desktop"
            accessibilitySemantics="status"
            title={scope.status === 'signedOut' ? t('server.signedOut') : t('common.unavailable')}
            action={onChooseMachine
                ? { label: t('settingsPlugins.targetSelection.chooseAnother'), onPress: onChooseMachine }
                : undefined}
        />
    ) : scope.kind === 'locked' ? (
        <SurfaceStateCard
            testID="direct-session-candidates:machine-locked"
            kind="unavailable"
            iconName="lock"
            accessibilitySemantics="status"
            title={t('settingsPlugins.targetSelection.locked')}
            action={chooseAnother}
        />
    ) : scope.kind === 'offline' || (props.offline && props.error && props.nextCursor === null) ? (
        <SurfaceStateCard
            testID="direct-session-candidates:offline"
            kind="unavailable"
            iconName="cloud-slash"
            accessibilitySemantics="alert"
            title={offlineTitle}
            reason={t('externalSessions.browseMachineOfflineBody')}
            action={scope.kind === 'offline' ? chooseAnother : retry}
        />
    ) : projectionPhase === 'loading' ? (
        <BrowseLoadingState />
    ) : projectionPhase === 'unsupported' || projectionPhase === 'error' ? (
        <SurfaceStateCard
            testID={projectionPhase === 'unsupported'
                ? 'direct-session-candidates:unavailable'
                : 'direct-session-candidates:projection-error'}
            kind={projectionPhase === 'unsupported' ? 'unavailable' : 'error'}
            iconName="link-break"
            accessibilitySemantics="alert"
            title={projectionFailureCopy?.title ?? ''}
            reason={projectionFailureCopy?.reason}
            diagnosticCode={projectionFailureCopy?.diagnosticCode}
            diagnosticDetail={projectionFailureCopy?.diagnosticDetail}
            action={retry}
        />
    ) : props.browseCapabilityAvailable === false ? (
        <SurfaceStateCard
            testID="direct-session-candidates:no-agents"
            kind="unavailable"
            iconName="cpu"
            title={t('externalSessions.browseNothingToBrowseTitle', { machine: machineInSentence })}
            reason={t('externalSessions.browseNothingToBrowseBody')}
        />
    ) : isContentSearch && props.contentSearchSupported !== true ? (
        <SurfaceStateCard
            testID="direct-session-candidates:content-unsupported"
            kind="unavailable"
            iconName="magnifying-glass"
            title={props.contentSearchExplicitlyUnsupported
                ? t('externalSessions.browseContentNotSearchable')
                : t('externalSessions.browseContentUpdateRequired', { machine: machineInSentence })}
        />
    ) : isContentSearch && props.contentSearchSubmitted !== true && props.onOpenContentSearchSettings ? (
        // A prompt to press Return would invite an action that cannot succeed: say why and lead to the setting.
        <EmptyState
            layout="line"
            testID="direct-session-candidates:content-scan-off"
            title={t('externalSessions.browseContentScanOff', { machine: machineInSentence })}
            primaryAction={{ label: t('externalSessions.browseContentScanOffSettings'), onPress: props.onOpenContentSearchSettings,
                testID: 'direct-session-candidates:content-scan-off:settings' }}
        />
    ) : isContentSearch && props.contentSearchSubmitted !== true ? (
        <EmptyState
            layout="line"
            testID="direct-session-candidates:content-unsearched"
            // With a phrase in the field the next step is running it, not typing one.
            title={trimmedQuery
                ? t('externalSessions.browseContentSearchReady', { query: trimmedQuery })
                : t('externalSessions.browseContentSearchPrompt')}
        />
    ) : props.loading || props.loadingMore ? (
        <BrowseLoadingState />
    ) : props.cancelled ? (
        <SurfaceStateCard
            testID="direct-session-candidates:cancelled"
            kind="unavailable"
            // A stopped search is incomplete history, not a missing thing: the shared history glyph, never the bare stop square.
            iconName="clock-counter-clockwise"
            accessibilitySemantics="status"
            title={t('externalSessions.browseContentStopped')}
            action={retry}
        />
    ) : props.error && props.nextCursor === null ? (
        <SurfaceStateCard
            testID="direct-session-candidates:error"
            kind="error"
            accessibilitySemantics="alert"
            title={isContentSearch
                ? t('externalSessions.browseContentErrorTitle', { machine: machineInSentence })
                : t('externalSessions.browseErrorTitle')}
            reason={props.error}
            action={retry}
        />
    ) : isContentSearch && props.contentCoverage !== 'complete' && props.nextCursor === null ? (
        <EmptyState
            layout="line"
            testID="direct-session-candidates:content-partial-empty"
            // Nothing matched in what could be searched: say the query, then why it may be incomplete (one line).
            title={trimmedQuery ? t('externalSessions.browseContentPartialNoMatches', { query: trimmedQuery })
                : t('externalSessions.browseContentPartial')}
        />
    ) : props.nextCursor !== null ? undefined : trimmedQuery ? (
        <EmptyState
            layout="line"
            testID="direct-session-candidates:no-matches"
            title={t('externalSessions.browseNoMatches', { query: trimmedQuery })}
            action={(
                <HappierPressable
                    testID="direct-session-candidates:no-matches:clear"
                    accessibilityRole="button"
                    accessibilityLabel={t('common.clearSearch')}
                    onPress={() => props.onSearchQueryChange('')}
                >
                    <Text style={styles.noMatchesClear}>{t('common.clearSearch')}</Text>
                </HappierPressable>
            )}
        />
    ) : (
        <SurfaceStateCard
            testID="direct-session-candidates:empty"
            kind="empty"
            iconName="clock-counter-clockwise"
            title={t('externalSessions.browseEmptyTitle', {
                agent: props.agentLabel?.trim() || t('externalSessions.browseAgents'),
                machine: machineInSentence,
            })}
            reason={t('externalSessions.browseEmptyBody')}
            secondaryAction={props.alternativeAgent
                ? {
                    label: t('externalSessions.browseTryAgent', { agent: props.alternativeAgent.label }),
                    onPress: props.alternativeAgent.onSelect,
                }
                : undefined}
        />
    );

    /**
     * The listing's status lines (index progress, incomplete search or statuses) sit under the search
     * band, above the rows, so the band stays the top of the card as in Search / ⌘K.
     */
    // Stop belongs to a search the user started; the quiet lookup behind a typed phrase still offers Search.
    const contentSearchRunning = props.contentSearchSubmitted === true && (props.loading || props.loadingMore === true);
    const hasStatusRows = (showContentCoverage && props.candidates.length === 0)
        || (!isContentSearch && props.candidates.length > 0 && props.searchIncomplete === true)
        || showAnnotationsIncomplete;
    const statusRows = hasStatusRows ? (
        <View testID="direct-session-candidates-status">
            {showContentCoverage && props.candidates.length === 0 ? (
                <Text
                    testID="direct-session-candidates-content-partial"
                    style={styles.searchIncomplete}
                    accessibilityLiveRegion="polite"
                >
                    {contentCoverageLine}
                </Text>
            ) : null}
            {!isContentSearch && props.searchIncomplete && props.candidates.length > 0 ? (
                <Text
                    testID="direct-session-candidates-search-incomplete"
                    style={styles.searchIncomplete}
                    accessibilityLiveRegion="polite"
                    {...({ role: 'status', 'aria-live': 'polite' } as Record<string, unknown>)}
                >
                    {t('externalSessions.browseSearchIncomplete', {
                        count: props.candidates.length,
                    })}
                </Text>
            ) : null}
            {showAnnotationsIncomplete ? (
                <Text
                    testID="direct-session-candidates-annotations-incomplete"
                    style={styles.searchIncomplete}
                    accessibilityLiveRegion="polite"
                    {...({ role: 'status', 'aria-live': 'polite' } as Record<string, unknown>)}
                >
                    {t('externalSessions.browseAnnotationsIncomplete')}
                </Text>
            ) : null}
        </View>
    ) : undefined;

    const pagination = React.useMemo(() => (
        hasLoadedRows || props.nextCursor !== null
            ? {
                hasMore: props.nextCursor !== null,
                loadingMore: props.loadingMore || retainedRowsLoading,
                requestKey: props.paginationRequestKey,
                // Retained rows outlive the connection. Keep its failure visible beside them.
                error: presentationError ?? projectionFailureMessage,
                onEndReached: isContentSearch ? searchMoreConversations : props.onLoadMore,
                moreNotice: nothingNewFromMore && props.nextCursor !== null ? t('conversationSearch.moreNothingNew') : null,
                onRetry: props.onRetry,
                loadingLabel: t('common.loading'),
                moreLabel: t(isContentSearch ? 'externalSessions.browseContentMore' : 'common.more'),
                retryLabel: t('common.retry'),
                // A conversation search closes with what it could not cover, on the rows' edge like History's line, or with nothing.
                ...(isContentSearch ? {
                    endReachedLabel: [nothingNewFromMore ? t('conversationSearch.moreExhausted') : '', showContentCoverage ? contentCoverageText ?? '' : ''].filter(Boolean).join(' '),
                    endReachedPlacement: 'edge' as const,
                } : {}),
            }
            : undefined
    ), [
        contentCoverageText,
        hasLoadedRows,
        isContentSearch,
        nothingNewFromMore,
        presentationError,
        projectionFailureMessage,
        props.loadingMore,
        props.nextCursor,
        props.onLoadMore,
        props.onRetry,
        props.paginationRequestKey,
        retainedRowsLoading,
        searchMoreConversations,
        showContentCoverage,
    ]);

    return (
        <View testID="direct-session-candidates-root" style={styles.root} onLayout={handleRootLayout}>
            <SelectionList
                rootStep={rootStep}
                inputMode={isContentSearch ? 'value' : 'search'}
                onCommitInputValue={isContentSearch ? props.onSearchSubmit : undefined}
                inputValue={props.searchQuery}
                inputTestID="direct-session-candidates-search-input"
                onChangeInputValue={props.onSearchQueryChange}
                selectionMark="enter"
                keyboardHintsEnabled={opensSession ? false : undefined}
                filters={props.filters}
                inputAccessoryRow={props.searchTargetRow || statusRows ? (
                    <>
                        {props.searchTargetRow ? <View style={styles.searchTargetRow}>{props.searchTargetRow}</View> : null}
                        {statusRows}
                    </>
                ) : undefined}
                inputSuffix={isContentSearch || props.searchAugmenting || columnsMenu || props.bandTrailing ? (
                    <View style={styles.searchSuffix}>
                        {/* In Conversations the field's Search becomes Stop in place; the progress band does not repeat it. */}
                        {isContentSearch && (props.contentScanAvailable !== false || props.loading || props.loadingMore) ? (
                            <RoundButton
                                testID="direct-session-candidates-content-submit"
                                size="small"
                                // A quiet control beside the field: Return runs the search too.
                                display="secondary"
                                title={t(contentSearchRunning ? 'externalSessions.browseIndexingStop' : 'externalSessions.browseContentSubmit')}
                                disabled={props.contentSearchSupported !== true
                                    || (contentSearchRunning ? !props.onStopContentSearch : !props.onSearchSubmit || !props.searchQuery.trim())}
                                onPress={() => {
                                    if (contentSearchRunning) props.onStopContentSearch?.();
                                    else props.onSearchSubmit?.(props.searchQuery);
                                }}
                            />
                        ) : null}
                        {props.searchAugmenting ? (
                            <View
                                testID="direct-session-candidates-search-augmenting"
                                style={styles.searchProgress}
                            >
                                <ActivitySpinner
                                    size="small"
                                    accessibilityLabel={t('common.loading')}
                                />
                            </View>
                        ) : null}
                        {columnsMenu}
                        {props.bandTrailing ?? null}
                    </View>
                ) : undefined}
                onSelect={handleSelect}
                onRequestClose={props.onRequestClose ?? NOOP}
                // Opening browse lands on the search field, not on the band's ⋯.
                autoFocusInputOnWeb
                disableTransitions
                testID="direct-session-candidates"
                fillAvailableSpace
                showsVerticalScrollIndicator
                contentState={browseCollection && hasLoadedRows ? <ExternalSessionBrowseCollection projection={browseCollection}
                    pagination={pagination} contentSearch={isContentSearch} focusRequest={focusRequest} onColumnsFit={columnsFit.onColumnsFit} /> : contentState}
                onFocusContent={browseCollection ? onFocusContent : undefined}
                pagination={browseCollection && hasLoadedRows ? undefined : pagination}
            />
        </View>
    );
});
