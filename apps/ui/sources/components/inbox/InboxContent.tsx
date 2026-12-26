import * as React from 'react';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { usePrimaryFocusReturn } from '@/keyboard/focusReturn';
import { useInboxEmptyFocusRequest } from '@/activity/source/pendingNavigationRuntime';
import { useLayoutPresentationActive } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import type { MachineVitalsNotificationV1 } from '@happier-dev/protocol/activity/webhookPayload';
import { happierPageTextMetrics, type HappierSceneId } from '@happier-dev/plugin-ui/presentation';
import { Platform, View } from 'react-native';
import { CollectionRowSelectionScope } from '@/components/ui/lists/collection/CollectionRowSelectionScope';
import { InboxRowSelectionScope, InboxSelectionBar, InboxSplitDetailFocusReturn, useInboxSelection } from './InboxSelection';
import { SelectionActionBarReserve } from '@/components/ui/selection/SelectionActionBar';
import { InboxDismissRowMenu } from './InboxRowMenu';
import { alertInboxNoticeDismissalFailure } from './noticeDismissalFailure';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { UsageNoticeInboxRow } from '@/components/inbox/cards/UsageNoticeInboxRow';
import { AccountNoticeRecoveryChoices } from '@/components/inbox/cards/AccountNoticeRecoveryChoices';
import type { AccountNoticeArtifact } from '@/sync/domains/artifacts/usageNoticeArtifacts';
import { MachineVitalsNoticeInboxRow, readMachineVitalsNotice } from '@/components/inbox/cards/MachineVitalsNoticeInboxRow';
import { InboxReadySessionRow } from '@/components/inbox/InboxReadySessionRow';
import { MachineSignInAction, MachineSignInFailureLine, useMachineSignInConfirmation } from '@/components/inbox/cards/MachineSignInConfirm';
import { ActivitySpinner } from '@/components/ui/feedback/ActivitySpinner';
import { EmptyState } from '@/components/ui/empty/EmptyState';
import { Icon } from '@/components/ui/icons/Icon';
import { Avatar } from '@/components/ui/avatar/Avatar';
import { FollowSessionMark } from '@/components/sessions/follow/FollowSessionMark';
import { useSessionListRowSelector } from '@/sync/store/hooks';
import { SESSION_LIST_ROW_IDENTITY_METRICS } from '@/components/sessions/shell/resolveSessionListDensityViewState';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { VirtualizedItemList } from '@/components/ui/lists/VirtualizedItemList';
import { VirtualizedList, type VirtualizedListRef } from '@/components/ui/lists/virtualized';
import { useSessionContentDemand } from '@/sync/domains/session/useSessionContentDemand';
import type { SessionAddress } from '@/sync/domains/session/sessionAddress';
import type { FloatingOverlayScrollProps } from '@/components/ui/overlays/FloatingOverlay';
import { PopoverScrollSourceProvider } from '@/components/ui/popover/PopoverScrollSource';
import { SectionActionButton } from '@/components/ui/lists/SectionActionButton';
import { SurfaceFreshnessLine, SurfaceFreshnessOnSheetProvider } from '@/components/ui/surfaces/SurfaceFreshnessLine';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { Text } from '@/components/ui/text/Text';
import { UserCard } from '@/components/ui/cards/UserCard';
import { Typography } from '@/constants/Typography';
import type { InboxModel } from '@/hooks/inbox/useInboxModel';
import { type InboxItemFocus } from './inboxItemFocus';
import { InboxPluginAvailability } from './InboxPluginAvailability';
import { Modal } from '@/modal';
import { t } from '@/text';
import { trackFriendsProfileView } from '@/track';
import { buildServerScopedSessionKey } from '@/sync/domains/session/navigation/sessionNavigationOrder';
import { useSessionListIdentityDisplay } from '@/components/sessions/shell/SessionListIdentity';
import type { Session } from '@/sync/domains/state/storageTypes';
import type { SessionListIdentityDisplay } from '@/components/sessions/shell/SessionListIdentity';

import { ActionOperationRows } from './actionOperations/ActionOperationLedger';
import { actionOperationPresentationCoordinator, openActionOperation } from './actionOperations/actionOperationPresentationRuntime';
import { InboxSection } from './InboxSection';
import { WorkStatusRowMark } from '@/components/work/status/WorkStatusRowMark';
import { countInboxUpdates, hasInboxNeedsYouRows } from './inboxCounts';
import { InboxWorkItemRow, presentInboxSessionStatus } from './workGroups/InboxWorkItemRow';
import { buildInboxSessionContextLine } from './workGroups/inboxSessionContextLine';
import { createInboxItemRoute, isFocusedInboxWorkItem, resolveInboxNoticeOwnPageRoute } from './inboxItemFocus';
import { INBOX_NEEDS_YOU_GROUPS, inboxNeedsYouGroupOf, selectInboxItemsForView, type InboxItem, type InboxItemType, type InboxItemView, type InboxNeedsYouGroup } from './inboxItems';
import { InboxWorkRow } from './InboxWorkRow';
import { InboxPluginSessionLines } from './InboxPluginSessionLines';
import type { InboxPluginSessionRow } from './inboxItemProjection';
import { InboxRelativeTime } from './InboxRelativeTime';
import type { InboxWorkItem } from '@/activity/presentation/buildInboxWorkGroups';
import type { IconName } from '@/components/ui/icons/Icon';
import { useIsTablet } from '@/utils/platform/responsive';
import { getSessionStatus } from '@/utils/sessions/sessionUtils';
import { type SessionPresentationRecord,
    type SessionListPresentationSource } from '@/sync/domains/session/listing/sessionListRenderableSessionProjection';
import { motionTokens } from '@/components/ui/motion/motionTokens';
import { HappierPressable } from '@happier-dev/plugin-ui/presentation';
import { Tooltip } from '@/components/ui/overlays/Tooltip';
import { machinePageHref } from '@/components/machines/page/machinePageHref';

export type InboxView = InboxItemView;

const ITEM_MARKS: Readonly<Record<InboxItemType, IconName>> = {
    approval: 'shield-check', decision: 'question', blocked: 'pause-circle', update: 'bell', mention: 'at',
};

/** A notice that needs you (a failing service, a Machine about to be removed) is an alert, not blocked work. */
const GROUP_MARKS: Readonly<Record<InboxItemType | InboxNeedsYouGroup, IconName>> = { ...ITEM_MARKS, alert: 'warning' };

/** Needs you reads by what is asked of the person (lab P4): approvals, then decisions, then what is blocked, then alerts. */
const NEEDS_YOU_TYPES = INBOX_NEEDS_YOU_GROUPS.map(type => ({ type, icon: GROUP_MARKS[type], attention: type === 'approval' || type === 'decision' }));

const BoundReadyRow = React.memo(function BoundReadyRow(props: Readonly<{
    session: SessionPresentationRecord; presentationSource?: SessionListPresentationSource;
    serverId: string | null; identityDisplay: SessionListIdentityDisplay; title: string; subtitle?: string;
    route?: string; pending: boolean; readUnavailableReason?: string;
    timestamp: number; narrow: boolean;
    navigate: (route: string) => void; markRead: InboxModel['markRead'];
    pluginSessionRows?: readonly InboxPluginSessionRow[]; invokePluginSessionControl?: InboxModel['invokePluginSessionControl'];
    showDivider?: boolean;
}>) {
    const { route, navigate, markRead, serverId } = props;
    const sessionId = props.session.id;
    const open = React.useCallback(() => { if (route) navigate(route); }, [navigate, route]);
    const mark = React.useCallback(() => markRead([{ key: buildServerScopedSessionKey(sessionId, serverId), sessionId, serverId, readState: 'unread' }]), [markRead, serverId, sessionId]);
    const nowMs = React.useMemo(() => Date.now(), [props.session, props.presentationSource]);
    const status = presentInboxSessionStatus(props.session, nowMs, props.presentationSource);
    return <InboxReadySessionRow session={props.session} presentationSource={props.presentationSource} identityDisplay={props.identityDisplay}
        connected={getSessionStatus(props.session, nowMs, { presentationSource: props.presentationSource }).isConnected} sessionId={sessionId} serverId={serverId}
        timestamp={props.timestamp} narrow={props.narrow}
        title={props.title} subtitle={props.subtitle} statusWord={status.word} statusTone={status.tone} pending={props.pending}
        readUnavailableReason={props.readUnavailableReason} onOpen={open} href={route} onMarkRead={mark}
        pluginSessionRows={props.pluginSessionRows} invokePluginSessionControl={props.invokePluginSessionControl} showDivider={props.showDivider} />;
});

const readWholeSessionListRow = <T,>(row: T) => row;
/** The mark of the Agent that wrote a message, as the Session list knows it. */
const InboxProducerMark = React.memo(function InboxProducerMark({ session }: Readonly<{ session: SessionAddress }>) {
    const row = useSessionListRowSelector(session.serverId, session.sessionId, readWholeSessionListRow);
    return <FollowSessionMark session={row} serverId={session.serverId} rowGlyph />;
});

/**
 * A row for an item no work owner draws (a stored notice, a Discussion message): the same Work row
 * anatomy as every other Inbox row (lab P4: one row for everything), opening the item's own page.
 */
const NO_SESSION_ADDRESSES: readonly SessionAddress[] = Object.freeze([]);

const InboxItemRow = React.memo(function InboxItemRow(props: Readonly<{
    item: InboxItem; selected: boolean; narrow: boolean; showDivider?: boolean;
    navigate: (route: string) => void; onSelectItem?: (focus: InboxItemFocus) => void;
    markOpened: InboxModel['markItemOpened'];
    /** A stored notice's one quick action, the same Dismiss every Inbox notice row carries. */
    dismissNotice: (item: InboxItem) => Promise<void>;
    setNoticeReminder: InboxModel['setAccountNoticeReminder'];
    invokePluginSessionControl: InboxModel['invokePluginSessionControl'];
    /** A stored notice's own recovery choices (roll back, or keep and fix forward), when it offers any. */
    noticeEntry?: AccountNoticeArtifact;
    noticeRecovery?: InboxModel['noticeInvestigation'];
    /** A pending machine sign-in's answer; beneath the text on a phone's page, as the approval rows decide. */
    confirmMachineSignIn?: InboxModel['confirmMachineSignIn'];
    decideBelow?: boolean;
}>) {
    const { theme } = useUnistyles();
    const { item, navigate, onSelectItem, markOpened, dismissNotice } = props;
    const noticeEntry = props.noticeEntry;
    // The Session this row names its source from is demanded like a visible list row, only while the row shows.
    const sourceSession = item.source.session;
    const demandedSessions = React.useMemo(() => sourceSession ? [sourceSession] : NO_SESSION_ADDRESSES, [sourceSession]);
    useSessionContentDemand(demandedSessions, { tag: 'inbox.hydrateItemSource', hydrate: 'unsettled' });
    // Lab P4 row: where it comes from, the title, what it says, and who. The excerpt is the detail
    // when the item carries one; a Discussion row without it says what happened.
    const fact = item.excerpt
        ?? (item.source.kind === 'discussion'
            ? t(item.type === 'mention' ? 'inbox.work.rows.mentionedYou' : 'inbox.work.rows.newMessage')
            : item.context);
    const byline = item.author
        ? { text: item.author.isSelf ? t('session.collaboration.pane.you') : item.author.name }
        : null;
    const open = React.useCallback(async () => {
        if (onSelectItem) onSelectItem(item.focus);
        else {
            await markOpened(item);
            navigate(item.pageRoute);
        }
    }, [item, navigate, onSelectItem, markOpened]);
    const dismiss = React.useCallback(async () => {
        try { await dismissNotice(item); }
        catch (error) { alertInboxNoticeDismissalFailure(error); }
    }, [dismissNotice, item]);
    // Where it comes from leads the line, unless the title already says it.
    const source = item.sourceLabel ?? (item.source.displayName && item.source.displayName !== item.title ? item.source.displayName : null);
    const confirmation = useMachineSignInConfirmation(item.machineSignIn, props.confirmMachineSignIn);
    const signIn = item.machineSignIn && props.confirmMachineSignIn ? (
        <MachineSignInAction confirmation={confirmation} onOpen={() => { void open(); }} testID={`inbox.item.${item.key}.confirm`} />
    ) : undefined;
    // A refused confirmation settles on its row: one line with its cause, its codes behind the row's own toggle.
    const signInFailure = confirmation.failure ? (
        <MachineSignInFailureLine failure={confirmation.failure} testID={`inbox.item.${item.key}.failure`} />
    ) : undefined;
    return <InboxWorkRow testID={item.machineSignIn ? `inbox.machine-sign-in.${item.machineSignIn.managedId}`
        : item.focus.kind === 'execution_run' ? `inbox.run.${item.focus.id}`
        : item.focus.kind === 'managed_machine' ? `inbox.machine-deletion.${item.focus.id}` : `inbox.item.${item.key}`} title={item.title}
        facts={[source, item.expectedDuring ? t('inbox.actionOperations.expectedDuring', { operation: item.expectedDuring.kind }) : null,
            item.discussion && item.discussion.newMessageCount > 1 ? t('inbox.work.rows.newMessages', { count: item.discussion.newMessageCount }) : null, fact]}
        byline={byline}
        selected={props.selected} showDivider={props.showDivider} narrow={props.narrow}
        phase={item.phase ?? (item.view === 'needs_you' ? 'attention' : 'finished')} status={item.workStatus}
        time={item.createdAt > 0 ? <InboxRelativeTime timestamp={item.createdAt} /> : undefined}
        // Who wrote it leads a written item (lab P4-Mp: the author's face); otherwise the item's type glyph.
        mark={item.author?.avatar ? (
            <Avatar id={item.author.avatar.id} imageUrl={item.author.avatar.imageUrl} size={SESSION_LIST_ROW_IDENTITY_METRICS.compact.slotSize} />
        ) : item.producerSession ? <InboxProducerMark session={item.producerSession} />
        : item.workStatus?.tone === 'danger' ? (
            // A failing item says so by its rose mark alone (InboxWorkRow keeps the word in quiet ink).
            <WorkStatusRowMark status={item.workStatus} testIDSuffix={`inbox.item.${item.key}`} />
        ) : <Icon name={item.focus.kind === 'execution_run' ? item.type === 'approval' ? 'hand' : 'play-circle' : GROUP_MARKS[inboxNeedsYouGroupOf(item) ?? item.type]} size={18}
            color={item.view === 'needs_you' ? theme.colors.state.attention.foreground : theme.colors.text.secondary} />}
        trailingAccessory={item.producer === 'notice' ? (
            <InboxDismissRowMenu testID={`inbox.item.${item.key}.dismiss`} onDismiss={dismiss}
                reminder={noticeEntry ? { entry: noticeEntry,
                    onSetReminder: remindAt => props.setNoticeReminder(noticeEntry, remindAt) } : undefined} />
        ) : props.decideBelow ? undefined : signIn}
        belowAccessory={signInFailure || (props.decideBelow && signIn) ? <>{signInFailure}{props.decideBelow ? signIn : null}</>
            : item.pluginSessionRows?.length ? (
            <InboxPluginSessionLines rows={item.pluginSessionRows} invoke={props.invokePluginSessionControl}
                testID={`inbox.item.${item.key}.plugin_rows`} />
        ) : props.noticeEntry && props.noticeRecovery?.readRecoveryChoices(props.noticeEntry).length ? (
            <AccountNoticeRecoveryChoices entry={props.noticeEntry} recovery={props.noticeRecovery}
                testID={`inbox.item.${item.key}.recovery`} />
        ) : undefined}
        onPress={open} />;
});

/** A worker row names its lead and its latest update from the Inbox item the model already projected. */
function readInboxItemWorker(item: InboxItem) {
    return item.reportsTo ? { leadTitle: item.reportsTo.title, headline: item.workerUpdateHeadline } : undefined;
}

type WorkRowSource = Readonly<{ item: InboxWorkItem; automationServerId: string | null }>;

/**
 * A freshness line or state above the rows. On the page it sits in the same content column as the header,
 * tabs and sections (a sheetless section); in a popover or pane it keeps the flat inset.
 */
function FreshnessSlot(props: Readonly<{ page: boolean; children: React.ReactNode }>) {
    return props.page ? (
        // A quiet line under the page header, not a band: the rows it qualifies stay the page's weight.
        <ItemGroup surface="none" header="none" style={styles.freshnessPage}>
            <SurfaceFreshnessOnSheetProvider>{props.children}</SurfaceFreshnessOnSheetProvider>
        </ItemGroup>
    ) : (
        <View style={styles.freshnessFlat}>{props.children}</View>
    );
}

type InboxContentProps = Readonly<{
    model: InboxModel;
    onBeforeNavigate?: () => void;
    /** Popover only: opens the full Inbox from its Updates line. */
    onOpenInbox?: () => void;
    presentation?: 'screen' | 'popover';
    view?: InboxView;
    /** The item the person came to see (`/inbox?item=`): its row is drawn selected. */
    focusedItem?: InboxItemFocus | null;
    /**
     * Beside the Inbox's detail pane a row selects its item there instead of leaving the Inbox;
     * without it (phones, the popover) a row opens its item's own page.
     */
    onSelectItem?: (focus: InboxItemFocus) => void;
}>;

/** Everything one Inbox view draws, as the chrome above its rows, the row sheets, and the chrome below. */
function useInboxContentParts(props: InboxContentProps, segmentSize: number) {
    const router = useRouter();
    const { theme } = useUnistyles();
    const { model } = props;
    const presentation = props.presentation ?? 'screen';
    const page = presentation === 'screen';
    const wide = useIsTablet();
    const view: InboxView = page ? (props.view ?? 'needs_you') : 'needs_you';
    // A phone's Inbox is a browse list: its page sections lie flat on the page, still ruled.
    const sectionSurface = page ? (wide ? 'page' : 'pageFlat') : 'flat';
    const identityDisplay = useSessionListIdentityDisplay();

    const navigate = React.useCallback((route: string | InboxModel['automationAttentionItems'][number]['route']) => {
        props.onBeforeNavigate?.();
        router.push(route as never);
    }, [props.onBeforeNavigate, router]);
    const operationsByProjection = React.useMemo(() => {
        type OperationEntry = InboxModel['actionOperationEntries'][number];
        const entryByProjection = new Map<OperationEntry['operation'], OperationEntry>();
        for (const entry of model.actionOperationEntries) entryByProjection.set(entry.operation, entry);
        return entryByProjection;
    }, [model.actionOperationEntries]);
    const operationAttempts = React.useMemo(() => new Map<InboxModel['actionOperationEntries'][number]['operation'], NonNullable<InboxModel['actionOperationEntries'][number]['attempts']>>(model.actionOperationEntries.flatMap(entry =>
        entry.attempts && entry.attempts.length > 1 ? [[entry.operation, entry.attempts] as const] : [])),
    [model.actionOperationEntries]);
    // A folded row opens its latest attempt, whose detail lists every attempt; the person has seen them all.
    const openOperation = React.useCallback((operation: InboxModel['actionOperationEntries'][number]['operation']) => {
        props.onBeforeNavigate?.();
        openActionOperation(operation);
        for (const attempt of operationAttempts.get(operation) ?? []) {
            if (attempt !== operation) actionOperationPresentationCoordinator.acknowledgePresented(attempt);
        }
    }, [operationAttempts, props.onBeforeNavigate]);
    const operations = React.useMemo(
        () => model.actionOperationEntries.map((entry) => entry.operation),
        [model.actionOperationEntries],
    );
    const resolveOperation = React.useCallback((operation: InboxModel['actionOperationEntries'][number]['operation']) => {
        const entry = operationsByProjection.get(operation);
        if (entry) model.resolveActionOperation(entry);
    }, [model.resolveActionOperation, operationsByProjection]);
    const openUsage = React.useCallback((entry: InboxModel['openUsageNotices'][number]) => {
        const route = resolveInboxNoticeOwnPageRoute(entry.header);
        if (route !== null) navigate(route);
    }, [navigate]);
    const notices = React.useMemo(() => {
        const usage: InboxModel['openUsageNotices'][number][] = [];
        const machines: { entry: InboxModel['openUsageNotices'][number]; notice: MachineVitalsNotificationV1 }[] = [];
        for (const entry of model.openUsageNotices) {
            const notice = readMachineVitalsNotice(entry);
            if (notice) machines.push({ entry, notice });
            else usage.push(entry);
        }
        return { usage, machines };
    }, [model.openUsageNotices]);

    // The work owners still draw their own rows; the item model only decides where each one sits.
    const workRows = React.useMemo(() => {
        const rows = new Map<string, WorkRowSource>();
        for (const group of model.workGroups) for (const item of group.items) {
            rows.set(item.key, { item, automationServerId: group.root.kind === 'automation' ? group.root.serverId : model.automationAttention.serverId });
        }
        return rows;
    }, [model.workGroups, model.automationAttention.serverId]);
    const readyRows = React.useMemo(() => new Map(model.sessionPresentation.readySessions.flatMap((candidate) => {
        const serverId = candidate.address?.serverId ?? candidate.serverId;
        return serverId ? [[`session:${serverId}:${candidate.sessionId}` as string, candidate] as const] : [];
    })), [model.sessionPresentation.readySessions]);
    const viewItems = React.useMemo(() => selectInboxItemsForView(model.items, view), [model.items, view]);
    const selection = useInboxSelection(model.items, viewItems, view);
    const pluginGroupHeads = React.useMemo(() => {
        const heads = new Map<string, string>();
        for (const item of viewItems) {
            if (!item.source.pluginId) continue;
            const sourceKey = JSON.stringify([item.source.serverId, item.source.pluginId]);
            if (!heads.has(sourceKey)) heads.set(sourceKey, item.key);
        }
        return new Set(heads.values());
    }, [viewItems]);
    const focusedRouteKey = props.focusedItem ? createInboxItemRoute(props.focusedItem).params.item : null;
    const { accountNotices, dismissAccountNotice } = model;
    const accountNoticesById = React.useMemo(() => new Map(accountNotices.map(notice => [notice.artifact.id, notice])),
        [accountNotices]);
    const dismissNotice = React.useCallback(async (item: InboxItem) => {
        const entry = accountNoticesById.get(item.source.id);
        if (entry) await dismissAccountNotice(entry);
    }, [accountNoticesById, dismissAccountNotice]);

    const renderRow = React.useCallback((item: InboxItem, index: number, count: number) => {
        const showDivider = index < count - 1;
        const work = workRows.get(item.key);
        if (work) {
            return (
                <InboxWorkItemRow
                    key={item.key}
                    item={work.item}
                    spansHomes={model.spansHomes}
                    workflowServerId={model.workflowAttention.serverId}
                    automationServerId={work.automationServerId}
                    automationItem={work.item.kind === 'automation_run' ? item : undefined}
                    markItemOpened={work.item.kind === 'automation_run' ? model.markItemOpened : undefined}
                    settle={model.settle}
                    setReminder={model.setReminder}
                    identityDisplay={identityDisplay}
                    presentation={presentation}
                    navigate={navigate}
                    onBeforeNavigate={props.onBeforeNavigate}
                    focused={isFocusedInboxWorkItem(work.item, props.focusedItem ?? null, model.workflowAttention.serverId, model.automationAttention.serverId)}
                    onSelectItem={props.onSelectItem}
                    showDivider={showDivider}
                    pluginSessionRows={item.pluginSessionRows}
                    invokePluginSessionControl={model.invokePluginSessionControl}
                    reportsToTitle={item.reportsTo ? item.reportsTo.title : undefined}
                    workerUpdateHeadline={item.workerUpdateHeadline}
                />
            );
        }
        const narrow = !(page && wide);
        const ready = readyRows.get(item.key);
        if (ready) {
            const serverId = ready.address?.serverId ?? ready.serverId ?? null;
            const target = model.targetBySessionAddress.get(buildServerScopedSessionKey(ready.sessionId, serverId));
            if (!target) return null;
            return (
                <BoundReadyRow
                    key={item.key}
                    session={ready.session}
                    presentationSource={ready.presentationSource}
                    identityDisplay={identityDisplay}
                    serverId={serverId}
                    title={ready.title}
                    timestamp={item.createdAt}
                    narrow={narrow}
                    subtitle={buildInboxSessionContextLine(ready, { showHome: model.spansHomes, showNeed: narrow, worker: readInboxItemWorker(item) })}
                    pending={model.pendingReadKeys.has(target.key)}
                    readUnavailableReason={model.readUnavailableReasonBySessionAddress.get(target.key)}
                    route={ready.route}
                    navigate={navigate}
                    markRead={model.markRead}
                    pluginSessionRows={item.pluginSessionRows}
                    invokePluginSessionControl={model.invokePluginSessionControl}
                    showDivider={showDivider}
                />
            );
        }
        return (
            <InboxItemRow key={item.key} item={item} narrow={narrow} showDivider={showDivider}
                selected={focusedRouteKey !== null && createInboxItemRoute(item.focus).params.item === focusedRouteKey}
                navigate={navigate} onSelectItem={props.onSelectItem} markOpened={model.markItemOpened} dismissNotice={dismissNotice}
                setNoticeReminder={model.setAccountNoticeReminder}
                invokePluginSessionControl={model.invokePluginSessionControl}
                noticeEntry={item.producer === 'notice' ? accountNoticesById.get(item.source.id) : undefined}
                noticeRecovery={model.noticeInvestigation}
                confirmMachineSignIn={item.machineSignIn ? model.confirmMachineSignIn : undefined} decideBelow={page && !wide} />
        );
    }, [
        accountNoticesById,
        dismissNotice,
        focusedRouteKey,
        identityDisplay,
        model.automationAttention.serverId,
        model.confirmMachineSignIn,
        model.invokePluginSessionControl,
        model.markItemOpened,
        model.markRead,
        model.noticeInvestigation,
        model.pendingReadKeys,
        model.readUnavailableReasonBySessionAddress,
        model.setAccountNoticeReminder,
        model.setReminder,
        model.settle,
        model.spansHomes,
        model.targetBySessionAddress,
        model.workflowAttention.serverId,
        navigate,
        page,
        presentation,
        props.focusedItem,
        props.onBeforeNavigate,
        props.onSelectItem,
        readyRows,
        wide,
        workRows,
    ]);

    const needsYouSections = React.useMemo(() => NEEDS_YOU_TYPES
        .map((entry) => ({ ...entry, items: viewItems.filter((item) => inboxNeedsYouGroupOf(item) === entry.type) }))
        .filter((entry) => entry.items.length > 0), [viewItems]);
    // Updates and Mentions read newest first under the day they arrived (lab P4 "Today").
    const daySections = React.useMemo(() => {
        if (view === 'needs_you') return [];
        const startOfToday = new Date().setHours(0, 0, 0, 0);
        const today = viewItems.filter((item) => item.createdAt >= startOfToday);
        const earlier = viewItems.filter((item) => item.createdAt < startOfToday);
        return [
            { key: 'today', title: t('inbox.work.days.today'), items: today },
            { key: 'earlier', title: t('inbox.work.days.earlier'), items: earlier },
        ].filter((entry) => entry.items.length > 0);
    }, [view, viewItems]);

    // What this view itself shows. A partial or failed source is told against this, never against another
    // view's rows: an empty Mentions tab beside a full Needs you is still a tab with nothing retained.
    const viewHasRows = view === 'needs_you'
        ? needsYouSections.length > 0 || model.actionOperationEntries.length > 0
        : daySections.length > 0
            || (view === 'updates' && (model.friendRequests.length > 0 || model.openUsageNotices.length > 0));
    const needsYouEmpty = !hasInboxNeedsYouRows(model);
    const updatesCount = countInboxUpdates(model);
    const workflowUnavailable = model.workflowAttention.available
        && (model.workflowAttention.phase === 'failed' || model.workflowAttention.refreshFailed);
    const workflowStale = workflowUnavailable && model.workflowAttention.phase === 'loaded'
        && model.workflowAttention.runIds.length > 0;
    const automationUnavailable = model.automationAttention.available
        && (model.automationAttention.phase === 'failed' || model.automationAttention.refreshFailed);
    const automationStale = automationUnavailable && model.automationAttention.phase === 'loaded'
        && model.automationAttention.runIds.length > 0;

    // Keep the view incomplete while a source still needs a successful read.
    const artifactsIncomplete = model.artifactSource.phase === 'failed' || model.artifactSource.phase === 'partial';
    const retrySignInNotices = view === 'updates' ? model.accountSignIns?.retryNoticeClassification : undefined;
    const retryArtifacts = model.artifactSource.retry;
    const retryRuns = model.executionRunAttention.retry;
    const runsFailed = model.executionRunAttention.failed;
    const sourcesIncomplete = artifactsIncomplete || runsFailed || Boolean(retrySignInNotices || model.retrySessionList);
    const sourcesRetry = sourcesIncomplete ? { label: t('common.retry'), testID: 'inbox.artifacts_retry', onPress: () => {
        if (artifactsIncomplete) retryArtifacts();
        if (runsFailed) retryRuns();
        fireAndForget(model.retrySessionList?.(), { tag: 'Inbox.retrySessionList' });
        void retrySignInNotices?.();
    } } : undefined;
    const sourcesComplete = model.artifactSource.phase === 'current' && !sourcesIncomplete && !model.discussionAttention.hasMore;

    // A notice or another update is read by its own source; Sessions are read together.
    const otherUnread = React.useMemo(() => view === 'updates' ? viewItems.filter(item => !item.read && item.source.kind !== 'session') : [], [view, viewItems]);
    const markAllReadReason = otherUnread.length === 0 ? model.markAllReadUnavailableReason : null;
    const markAllReadDisabled = model.markAllPending || Boolean(markAllReadReason);
    const markAllRead = React.useCallback(() => {
        if (markAllReadDisabled) return;
        if (model.sessionPresentation.markAllReadTargets.length > 0) void model.markRead(model.sessionPresentation.markAllReadTargets);
        for (const item of otherUnread) void model.markItemOpened(item);
        // Every Session was left out, though the other rows are marked.
        if (model.markAllReadUnavailableReason) Modal.alert(t('inbox.markAllRead'), model.markAllReadUnavailableReason);
    }, [markAllReadDisabled, model.markAllReadUnavailableReason, model.markRead, model.markItemOpened, model.sessionPresentation.markAllReadTargets, otherUnread]);
    const markAllReadAction = React.useMemo(() => {
        const markAllReadControl = page ? (
            <SectionActionButton
                testID="inbox.ready.mark_all_read"
                title={t('inbox.markAllRead')}
                icon="checks"
                disabled={markAllReadDisabled}
                accessibilityHint={markAllReadReason ?? undefined}
                onPress={markAllRead}
            />
        ) : (
            <HappierPressable
                testID="inbox.ready.mark_all_read"
                accessibilityRole="button"
                accessibilityLabel={t('inbox.markAllRead')}
                disabled={markAllReadDisabled}
                accessibilityHint={markAllReadReason ?? undefined}
                onPress={markAllRead}
                style={({ pressed }) => [
                    styles.sectionAction,
                    pressed ? styles.sectionActionPressed : null,
                    markAllReadDisabled ? styles.sectionActionDisabled : null,
                ]}
            >
                <Text style={styles.sectionActionLabel}>{t('inbox.markAllRead')}</Text>
            </HappierPressable>
        );
        return (
            <Tooltip label={markAllReadReason ?? t('inbox.markAllRead')}>
                {markAllReadControl}
            </Tooltip>
        );
    }, [markAllRead, markAllReadDisabled, markAllReadReason, page]);

    const renderEmpty = (title: string, subtitle: string, scene: HappierSceneId) => (page ? (
        // A sheetless page section, so the state sits in the page's content column.
        <ItemGroup surface="none">
            <InboxEmptyFocus title={title}><EmptyState testID="inbox.empty" layout="page" scene={scene} title={title} subtitle={subtitle} /></InboxEmptyFocus>
        </ItemGroup>
    ) : (
        <View style={styles.emptyContainer}>
            <InboxEmptyFocus title={title}><EmptyState testID="inbox.empty" scene={scene} title={title} subtitle={subtitle} /></InboxEmptyFocus>
        </View>
    ));

    const loading = model.isLoading && !viewHasRows;

    const segments = React.useMemo(() => buildInboxRowSegments(view === 'needs_you'
        ? needsYouSections.map((section) => ({ key: `type:${section.type}`, items: section.items }))
        : daySections.map((section) => ({ key: `day:${section.key}`, items: section.items })), segmentSize),
    [daySections, needsYouSections, segmentSize, view]);
    const markAllReadTargetCount = model.sessionPresentation.markAllReadTargets.length + otherUnread.length;
    const renderSegment = React.useCallback((segment: InboxRowSegment) => {
        const sectionIndex = segment.sectionIndex;
        const virtualizedSegment = segment.first && segment.last ? undefined : { first: segment.first, last: segment.last };
        const rows = segment.items.map((item, index) => {
            const row = <InboxRowSelectionScope key={item.key} store={selection} item={item}>{renderRow(item, segment.start + index, segment.total)}</InboxRowSelectionScope>;
            return item.source.pluginId && pluginGroupHeads.has(item.key)
                ? <InboxPluginAvailability key={item.key} serverId={item.source.serverId} pluginId={item.source.pluginId}
                    displayName={item.source.displayName}>{row}</InboxPluginAvailability>
                : row;
        });
        if (view === 'needs_you') {
            const section = needsYouSections[sectionIndex]!;
            return (
                <InboxSection
                    key={segment.key}
                    testID={segment.first ? `inbox.type.${section.type}` : `inbox.type.${section.type}:${segment.start}`}
                    title={segment.first ? t(`inbox.work.types.${section.type}`) : undefined}
                    surface={sectionSurface}
                    spacingBefore={segment.first && sectionIndex > 0 ? 'separated' : undefined}
                    leading={page && segment.first ? (
                        <Icon name={section.icon} size={16}
                            color={section.attention ? theme.colors.state.attention.foreground : theme.colors.text.secondary} />
                    ) : undefined}
                    meta={page && segment.first ? <Text style={styles.count}>{section.items.length}</Text> : undefined}
                    virtualizedSegment={virtualizedSegment}
                >
                    {rows}
                </InboxSection>
            );
        }
        const section = daySections[sectionIndex]!;
        return (
            <InboxSection
                key={segment.key}
                testID={segment.first ? `inbox.day.${section.key}` : `inbox.day.${section.key}:${segment.start}`}
                title={segment.first ? section.title : undefined}
                surface={sectionSurface}
                spacingBefore={segment.first && sectionIndex > 0 ? 'separated' : undefined}
                rightAccessory={segment.first && sectionIndex === 0 && view === 'updates' && markAllReadTargetCount > 0
                    ? markAllReadAction : undefined}
                virtualizedSegment={virtualizedSegment}
            >
                {rows}
            </InboxSection>
        );
    }, [
        daySections,
        markAllReadAction,
        markAllReadTargetCount,
        needsYouSections,
        page,
        pluginGroupHeads,
        renderRow,
        sectionSurface,
        selection,
        theme.colors.state.attention.foreground,
        theme.colors.text.secondary,
        view,
    ]);

    const before = (
        <>
            {sourcesIncomplete ? (
                viewHasRows ? (
                    <FreshnessSlot page={page}>
                        {/* The cause's own mark: a refresh arrow beside the Retry link read as a second Retry. */}
                        <SurfaceFreshnessLine testID="inbox.artifacts_stale" reason={t('inbox.work.stale.sources')}
                            glyph="warning" action={sourcesRetry} />
                    </FreshnessSlot>
                ) : page ? (
                    // Nothing retained here: the page's own state block in its column, never a lone strip over blank space.
                    <ItemGroup surface="none" header="none">
                        <EmptyState testID="inbox.artifacts_unavailable" layout="page" scene="homeOffline"
                            title={t('inbox.work.stale.sourcesTitle')} subtitle={t('inbox.work.stale.sources')}
                            primaryAction={sourcesRetry} />
                    </ItemGroup>
                ) : (
                    <FreshnessSlot page={page}>
                        <SurfaceStateCard testID="inbox.artifacts_unavailable" kind="unavailable" size="line"
                            title={t('inbox.work.stale.sourcesTitle')} reason={t('inbox.work.stale.sources')}
                            action={sourcesRetry} />
                    </FreshnessSlot>
                )
            ) : loading || !model.isLoading ? null : (
                // Rows already read stay put while the rest arrives; one quiet line says the list is not whole yet.
                <FreshnessSlot page={page}>
                    <SurfaceFreshnessLine testID="inbox.loading_rest" busy reason={t('inbox.work.loadingRest')} />
                </FreshnessSlot>
            )}
            {view === 'needs_you' ? (
                <>
                    {workflowStale ? (
                        <FreshnessSlot page={page}>
                            <SurfaceFreshnessLine
                                testID="inbox.workflow_stale"
                                asOf={model.workflowAttention.knownAt}
                                reason={t('inbox.work.stale.reason')}
                                action={{ label: t('inbox.work.stale.retry'), onPress: model.workflowAttention.retry }}
                            />
                        </FreshnessSlot>
                    ) : workflowUnavailable ? (
                        <FreshnessSlot page={page}>
                            <SurfaceStateCard
                                testID="inbox.workflow_unavailable"
                                kind="unavailable"
                                size="line"
                                title={t('workflows.destination.history.loadFailedTitle')}
                                reason={t('inbox.work.stale.reason')}
                                action={{ label: t('inbox.work.stale.retry'), onPress: model.workflowAttention.retry, testID: 'inbox.workflow_retry' }}
                            />
                        </FreshnessSlot>
                    ) : null}

                    {automationStale ? (
                        <FreshnessSlot page={page}>
                            <SurfaceFreshnessLine testID="inbox.automation_stale"
                                asOf={model.automationAttention.knownAt} reason={t('inbox.work.stale.reason')}
                                action={{ label: t('common.retry'), onPress: model.automationAttention.retry }} />
                        </FreshnessSlot>
                    ) : automationUnavailable ? (
                        <FreshnessSlot page={page}>
                            <SurfaceStateCard testID="inbox.automation_unavailable" kind="unavailable" size="line"
                                title={t('automations.session.failedToLoad')} reason={t('inbox.work.stale.reason')}
                                action={{ label: t('common.retry'), onPress: model.automationAttention.retry, testID: 'inbox.automation_retry' }} />
                        </FreshnessSlot>
                    ) : null}

                </>
            ) : null}
        </>
    );
    const after = (
        <>
            {view === 'needs_you' ? (
                <>
                    {operations.length > 0 ? (
                        <InboxSection testID="inbox.section.operations" title={t('inbox.actionOperations.sections.needsAttention')}
                            surface={sectionSurface} spacingBefore={needsYouSections.length > 0 ? 'separated' : undefined}>
                            <ActionOperationRows
                                operations={operations}
                                attempts={operationAttempts}
                                presentation="inbox"
                                narrow={!wide}
                                onOpenOperation={openOperation}
                                onDismissOperation={resolveOperation}
                            />
                        </InboxSection>
                    ) : null}

                    {model.automationAttention.hasMore ? (
                        <SectionActionButton testID="inbox.automation_more" icon="caret-down"
                            title={model.automationAttention.loadMoreFailed ? t('common.retry') : t('automations.detail.loadMoreRuns')}
                            disabled={model.automationAttention.loadingMore} onPress={model.automationAttention.loadMore} />
                    ) : null}

                    {!page && updatesCount > 0 ? (
                        <View style={needsYouSections.length > 0 ? styles.moreLines : undefined}>
                            <HappierPressable
                                testID="inbox.popover.updates"
                                accessibilityRole="button"
                                onPress={() => props.onOpenInbox?.()}
                                style={({ pressed }) => [styles.moreLine, pressed ? styles.sectionActionPressed : null]}
                            >
                                <Text style={styles.moreLabel}>{t('inbox.work.popover.updates', { count: updatesCount })}</Text>
                                <Icon name="caret-right" size={14} color={theme.colors.text.tertiary} />
                            </HappierPressable>
                        </View>
                    ) : null}

                    {model.showCaughtUp && !automationUnavailable && needsYouEmpty && page
                        // Nothing anywhere: the page's calm caught-up state.
                        ? renderEmpty(t('inbox.emptyTitle'), t('inbox.emptyDescription'), 'inboxZero')
                        : sourcesComplete && !model.isLoading && !workflowUnavailable && !automationUnavailable && needsYouEmpty && (page || updatesCount === 0)
                            ? renderEmpty(t('inbox.work.empty.title'), t('inbox.work.empty.description'), 'inboxZero')
                            : null}
                </>
            ) : (
                <>

                    {view === 'updates' && (notices.machines.length > 0 || model.machineReachabilityEntries.length > 0) ? (
                        <InboxSection testID="inbox.section.machines" title={t('settings.machines')}
                            surface={sectionSurface} spacingBefore={daySections.length > 0 ? 'separated' : undefined}>
                            {notices.machines.map(({ entry, notice }) => (
                                <MachineVitalsNoticeInboxRow key={entry.artifact.id} entry={entry} notice={notice}
                                    navigate={navigate} narrow={!wide}
                                    onDismiss={model.dismissUsageNotice} />
                            ))}
                            {model.machineReachabilityEntries.map((entry, index) => (
                                <InboxWorkRow key={entry.key} testID={`inbox.machine.${entry.machineId}`}
                                    title={entry.name ?? t('common.machine')} phase="finished" narrow={!wide}
                                    facts={[entry.reachability === 'reachable' ? t('settingsOverview.machineOnline')
                                        : entry.reachability === 'unreachable' ? t('settingsOverview.machineUnreachableFromHome') : t('common.unknown'),
                                        ...(entry.expectedDuring === 'reboot' ? [t('machineDetailPage.security.restartingReason')] : [])]}
                                    mark={<Icon name="desktop" size={18} color={theme.colors.text.secondary} />}
                                    showDivider={index < model.machineReachabilityEntries.length - 1}
                                    onPress={() => navigate(machinePageHref({ door: 'rail',
                                        target: { machineId: entry.machineId, serverId: entry.serverId } }))} />
                            ))}
                        </InboxSection>
                    ) : null}

                    {view === 'updates' && notices.usage.length > 0 ? (
                        <InboxSection testID="inbox.section.usage" title={t('settings.usage')}
                            surface={sectionSurface} spacingBefore={daySections.length > 0 || notices.machines.length > 0 || model.machineReachabilityEntries.length > 0 ? 'separated' : undefined}>
                            {notices.usage.map((entry) => (
                                <UsageNoticeInboxRow key={entry.artifact.id} entry={entry}
                                    onOpen={openUsage} narrow={!wide}
                                    onDismiss={model.dismissUsageNotice} />
                            ))}
                        </InboxSection>
                    ) : null}

                    {view === 'updates' && model.friendRequests.length > 0 ? (
                        <InboxSection
                            testID="inbox.section.friends"
                            title={t('inbox.friendRequests')}
                            spacingBefore={daySections.length > 0 || model.openUsageNotices.length > 0 || model.machineReachabilityEntries.length > 0 ? 'separated' : undefined}
                            surface={sectionSurface}
                        >
                            {model.friendRequests.map((friend) => (
                                <UserCard
                                    key={friend.id}
                                    user={friend}
                                    density="compact"
                                    onPress={() => {
                                        trackFriendsProfileView();
                                        navigate(`/user/${friend.id}`);
                                    }}
                                />
                            ))}
                        </InboxSection>
                    ) : null}

                    {sourcesComplete && !loading && view === 'updates' && daySections.length === 0 && model.friendRequests.length === 0 && model.openUsageNotices.length === 0 && model.machineReachabilityEntries.length === 0
                        ? renderEmpty(t('inbox.work.updatesEmpty.title'), t('inbox.work.updatesEmpty.description'), 'agentFinished')
                        : null}
                    {sourcesComplete && !loading && view === 'mentions' && daySections.length === 0
                        ? renderEmpty(t('inbox.work.mentionsEmpty.title'), t('inbox.work.mentionsEmpty.description'), 'inboxZero')
                        : null}
                </>
            )}
            {model.discussionAttention.hasMore ? (
                <SectionActionButton testID="inbox.discussion_more" icon="caret-down"
                    title={model.discussionAttention.errorCode ? t('common.retry') : t('common.loadMore')}
                    disabled={model.discussionAttention.loading} onPress={model.discussionAttention.loadMore} />
            ) : null}
            {loading ? (
                <View style={styles.loadingContainer}>
                    <ActivitySpinner size="large" color={theme.colors.text.secondary} />
                </View>
            ) : null}
        </>
    );
    // The page pins its bar over the list's bottom (nothing moves when a row is picked); a host that owns the scroll
    // (the popover) keeps it above the rows.
    const selectionBar = (placement: 'inline' | 'pinned') => <InboxSelectionBar store={selection} model={model} placement={placement} />;
    return { before, after, segments, renderSegment, focusedRouteKey, selection, selectionBar, viewItems };
}

type InboxRowSegment = Readonly<{
    key: string;
    sectionIndex: number;
    items: readonly InboxItem[];
    /** The first row's index in its section, and the section's row count (dividers, selection). */
    start: number;
    total: number;
    first: boolean;
    last: boolean;
}>;

/**
 * A long section's sheet cut into runs, so a windowed host mounts only the runs near its viewport
 * (`ItemGroup virtualizedSegment`). A host that draws everything passes no limit: one run per section.
 */
function buildInboxRowSegments(sections: ReadonlyArray<Readonly<{ key: string; items: readonly InboxItem[] }>>, segmentSize: number): readonly InboxRowSegment[] {
    return sections.flatMap((section, sectionIndex) => {
        const segments: InboxRowSegment[] = [];
        for (let start = 0; start < section.items.length; start += segmentSize) {
            segments.push({ key: `${section.key}:${start}`, sectionIndex, items: section.items.slice(start, start + segmentSize),
                start, total: section.items.length, first: start === 0, last: start + segmentSize >= section.items.length });
        }
        return segments;
    });
}

/** The row whose item is open beside the list, by its route key; `null` when none is open. */
function readFocusedSegmentIndex(segments: readonly InboxRowSegment[], focusedRouteKey: string | null): number {
    if (focusedRouteKey === null) return -1;
    return segments.findIndex((segment) => segment.items.some((item) => createInboxItemRoute(item.focus).params.item === focusedRouteKey));
}

// Moving the selection by keyboard keeps its row in view; `nearest` leaves the list where it is when
// the row is already visible, and an instant move is right for a repeated key press.
function scrollFocusedRowIntoView(root: ParentNode | null | undefined): boolean {
    const row = root?.querySelector?.('[aria-current="page"]') as { scrollIntoView?: (options: { block: 'nearest' }) => void } | null | undefined;
    if (!row?.scrollIntoView) return false;
    row.scrollIntoView({ block: 'nearest' });
    return true;
}

/**
 * The non-scrolling Inbox body for a host that already owns its scroll container.
 * Each host owns exactly one scroll container and supplies a callback that closes transient chrome
 * before any navigation begins.
 *
 * It draws the canonical item model (`model.items`, F4) in three views (lab P4): Needs you grouped by
 * type, Updates newest first by day, and Mentions. Rows keep their owners: a session's request keeps
 * its answer card, a run its Review, an approval its card; items no work owner draws (stored notices,
 * Discussion messages) take the same Work row. The popover shows Needs you and one line to Updates.
 */
export const InboxContent = React.memo(function InboxContent(props: InboxContentProps) {
    const parts = useInboxContentParts(props, Number.POSITIVE_INFINITY);
    const contentRef = React.useRef<View>(null);
    React.useEffect(() => {
        if (Platform.OS !== 'web' || parts.focusedRouteKey === null) return;
        scrollFocusedRowIntoView(contentRef.current as unknown as ParentNode | null);
    }, [parts.focusedRouteKey]);
    return (
        <CollectionRowSelectionScope store={parts.selection}><View ref={contentRef} testID="inbox.content" style={styles.container}>
            {parts.selectionBar('inline')}
            {parts.before}
            {parts.segments.map(parts.renderSegment)}
            {parts.after}
        </View></CollectionRowSelectionScope>
    );
});

/** Rows per windowed run: a few rows' height, so a run mounts with the viewport, not with the section. */
const INBOX_SEGMENT_ROWS = 8;

/**
 * The shared windowed Inbox: page chrome uses VirtualizedItemList; a popover keeps its floating
 * presentation and supplies its existing scroll geometry and edge-cue handlers to VirtualizedList.
 * Headers and footers stay in that one scroll viewport; only nearby runs of rows mount.
 */
export const InboxContentList = React.memo(function InboxContentList(props: InboxContentProps & Readonly<{
    testID: string;
    header: React.ReactNode;
    pageColumn?: React.ComponentProps<typeof VirtualizedItemList>['pageColumn'];
    scrollProps?: FloatingOverlayScrollProps;
}>) {
    const parts = useInboxContentParts(props, INBOX_SEGMENT_ROWS);
    const listRef = React.useRef<VirtualizedListRef | null>(null);
    const { segments, focusedRouteKey } = parts;
    const revealSelectionRow = React.useCallback((key: string) => {
        const index = segments.findIndex(segment => segment.items.some(item => item.key === key));
        if (index >= 0) void listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
    }, [segments]);
    const scrollSourceRef = React.useRef({
        getScrollableNode: () => listRef.current?.getScrollableNode?.(),
    });
    const onPopoverLoad = React.useCallback(() => {
        // Legend's web viewport reports content geometry on scroll, not onContentSizeChange.
        // Seed the floating surface's existing edge cues when its first window has laid out.
        if (Platform.OS !== 'web') return;
        const node = listRef.current?.getScrollableNode?.();
        if (node && typeof node === 'object' && 'scrollWidth' in node && 'scrollHeight' in node
            && typeof node.scrollWidth === 'number' && typeof node.scrollHeight === 'number') {
            props.scrollProps?.onContentSizeChange?.(node.scrollWidth, node.scrollHeight);
        }
    }, [props.scrollProps]);
    React.useEffect(() => {
        if (Platform.OS !== 'web' || focusedRouteKey === null) return;
        const list = listRef.current;
        if (scrollFocusedRowIntoView(list?.getScrollableNode?.() as ParentNode | null | undefined)) return;
        // The row is outside the mounted window: bring its run in first.
        const index = readFocusedSegmentIndex(segments, focusedRouteKey);
        if (index >= 0) void list?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
    }, [focusedRouteKey, segments]);
    const renderItem = React.useCallback(({ item }: Readonly<{ item: InboxRowSegment }>) => parts.renderSegment(item),
        // Rows read the whole Inbox model; a mounted run redraws when this host does, as the full page did.
        [parts.renderSegment]);
    const listProps = {
        testID: props.testID,
        data: segments,
        keyExtractor: segmentKey,
        renderItem,
        extraData: parts.renderSegment,
        ListHeaderComponent: <>{props.header}{props.presentation === 'popover' ? parts.selectionBar('inline') : null}{parts.before}</>,
        ListFooterComponent: <View style={styles.listFooter}>{parts.after}{props.presentation === 'popover' ? null : <SelectionActionBarReserve store={parts.selection} />}</View>,
        estimatedItemSize: INBOX_SEGMENT_ROWS * 64,
        recycleItems: true,
    };
    if (props.presentation === 'popover') {
        return <CollectionRowSelectionScope store={parts.selection} onReveal={revealSelectionRow}><PopoverScrollSourceProvider scrollSourceRef={scrollSourceRef}>
            <VirtualizedList<InboxRowSegment> {...listProps} {...props.scrollProps} ref={listRef} onLoad={onPopoverLoad} />
        </PopoverScrollSourceProvider></CollectionRowSelectionScope>;
    }
    return <CollectionRowSelectionScope store={parts.selection} onReveal={revealSelectionRow}><View style={styles.page}>
        {props.onSelectItem ? <InboxSplitDetailFocusReturn focus={props.focusedItem ?? null} items={parts.viewItems} /> : null}
        <VirtualizedItemList<InboxRowSegment> {...listProps} ref={listRef} pageColumn={props.pageColumn} />
        {parts.selectionBar('pinned')}
    </View></CollectionRowSelectionScope>;
});

function InboxEmptyFocus({ title, children }: React.PropsWithChildren<{ title: string }>) {
    const ref = usePrimaryFocusReturn(useInboxEmptyFocusRequest(), useLayoutPresentationActive());
    return <View ref={ref} tabIndex={-1} accessible accessibilityRole="header" accessibilityLabel={title}>{children}</View>;
}

const segmentKey = (segment: InboxRowSegment) => segment.key;

const styles = StyleSheet.create((theme) => ({
    container: {
        width: '100%',
        flexGrow: 1,
        paddingBottom: theme.space.s16,
    },
    listFooter: {
        paddingBottom: theme.space.s16,
    },
    page: {
        flex: 1,
    },
    emptyContainer: {
        flexGrow: 1,
        minHeight: 240,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: theme.space.s16,
        paddingVertical: theme.space.s40,
    },
    loadingContainer: {
        flexGrow: 1,
        minHeight: 240,
        alignItems: 'center',
        justifyContent: 'center',
    },
    freshnessPage: {
        paddingTop: theme.space.s8,
    },
    freshnessFlat: {
        paddingHorizontal: theme.space.s12,
        paddingTop: theme.space.s6,
    },
    moreLines: {
        marginTop: theme.space.s6,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: theme.colors.border.surface,
    },
    // A line that opens the Inbox: its words, then the chevron every other opener here carries.
    moreLine: {
        minHeight: 40,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: theme.space.s8,
        paddingLeft: theme.space.s16,
        paddingRight: theme.space.s12,
    },
    moreLabel: {
        ...Typography.default('regular'),
        ...happierPageTextMetrics('sectionDescription'),
        color: theme.colors.text.secondary,
    },
    sectionAction: {
        height: 14,
        justifyContent: 'center',
        paddingLeft: theme.space.s10,
    },
    sectionActionPressed: {
        opacity: motionTokens.press.opacity,
    },
    sectionActionDisabled: {
        opacity: 0.42,
    },
    sectionActionLabel: {
        ...Typography.variant('micro', 'semiBold'),
        color: theme.colors.text.secondary,
    },
    count: {
        ...Typography.variant('meta'),
        color: theme.colors.text.tertiary,
        fontVariant: ['tabular-nums'],
    },
}));
