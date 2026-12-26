import * as React from 'react';
import { useUnistyles } from 'react-native-unistyles';

import type { CurrentUiContextRecordRef } from '@/components/appShell/currentUiContext/currentUiContextModel';
import { useOpenAppSection } from '@/components/appShell/workspace/DestinationInstanceHost';
import { BOTS_ROSTER_WIDTH_PX } from '@/components/sessions/bots/BotsPopoverContent';
import { SessionBotFace } from '@/components/sessions/bots/face/SessionBotFace';
import { readSessionBotFaceFacts } from '@/components/sessions/bots/face/sessionBotFaceFacts';
import { SessionAgentCatalogIdentityIcon } from '@/components/sessions/presentation/SessionAgentCatalogIdentityIcon';
import { projectSessionSelectionRows } from '@/components/sessions/selection/projectSessionSelectionRows';
import { createOpenSessionPageReader } from '@/components/sessions/selection/readSessionSelectionPage';
import { isReadableSessionSelectionCandidate } from '@/components/sessions/selection/sessionSelectionCandidates';
import { usePagedSessionSelectionRows } from '@/components/sessions/selection/usePagedSessionSelectionRows';
import { TextLinkButton } from '@/components/ui/buttons/TextLinkButton';
import { useSessionListRowViewModelInput } from '@/components/sessions/shell/row/useSessionListRowViewModelInput';
import { DropdownMenu, type DropdownMenuItem } from '@/components/ui/forms/dropdown/DropdownMenu';
import { ActivitySpinner } from '@/components/ui/feedback/ActivitySpinner';
import { Icon } from '@/components/ui/icons/Icon';
import { ActionListSection } from '@/components/ui/lists/ActionListSection';
import type { SelectableMenuItem } from '@/components/ui/forms/dropdown/selectableMenuTypes';
import { useLayoutPresentationSignal } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { StatusDot } from '@/components/ui/status/StatusDot';
import { Text } from '@/components/ui/text/Text';
import { workStatusUnreadInk } from '@/components/work/status/workStatusTreatment';
import { useKeyboardShortcutLabel } from '@/keyboard/shortcutLabels';
import { hasSessionListUnreadAttention } from '@/sync/domains/session/listing/sessionListBackgroundWorkAttention';
import { useSessionRecordingVisibility } from '@/hooks/session/useSessionListRecordingPrivacy';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { useSessionDisplayNameProjections } from '@/sync/domains/state/storage';
import { readSessionRowPresentationAgentId } from '@/sync/domains/session/presentation/readSessionPresentationAgentId';
import { sessionAddressKey } from '@/sync/domains/session/sessionAddress';
import { t } from '@/text';
import { getSessionName, readUnreadSessionName } from '@/utils/sessions/sessionUtils';
import type { SideChatTarget } from './SideChatProvider';
import { presentSideChatOpenResult } from './openSideChatFromUi';
import type { SideChatOpenResult } from './sideChatPresentation';
import { SIDE_CHAT_SHEET_LARGE } from './sideChatSheetDetent';
import { useSideChatRecordHistory } from './useSideChatRecordHistory';
import { projectSwitcherMenuEntries } from './switcherMenuEntries';

export type SideChatSwitcherProps = Readonly<{
    anchorRef: React.RefObject<unknown>;
    onClose: () => void;
    active: readonly SideChatTarget[];
    recents: readonly SideChatTarget[];
    serverId: string;
    onNew?: (recordRef?: CurrentUiContextRecordRef) => void;
    open: (target: SideChatTarget, recordRef?: CurrentUiContextRecordRef) => Promise<SideChatOpenResult>;
    recordRef?: CurrentUiContextRecordRef | null;
    recordScope?: ServerAccountScope | null;
}>;

const SwitcherRow = React.memo(function SwitcherRow({ address, here, action, render }: Readonly<{
    address: SideChatTarget;
    /** A chat about this record that is already open on this screen. */
    here: boolean;
    action: SelectableMenuItem;
    render: (action: SelectableMenuItem) => React.ReactNode;
}>) {
    const { theme } = useUnistyles();
    const gate = useLayoutPresentationSignal();
    const { session } = useSessionListRowViewModelInput(
        React.useMemo(() => ({ type: 'session' as const, serverId: address.serverId, sessionId: address.sessionId }), [address.serverId, address.sessionId]), gate);
    if (session && !isReadableSessionSelectionCandidate(session)) return null;
    const row = session ? projectSessionSelectionRows([{ ...session, serverId: address.serverId }])[0] : undefined;
    const botFace = session ? readSessionBotFaceFacts(session, address.serverId) : null;
    const speaks = row !== undefined && (row.working || row.statusTone !== 'neutral');
    const unread = session !== null && hasSessionListUnreadAttention({
        hasUnreadMessages: session.hasUnreadMessages === true, personalAttentionReason: session.viewer?.attention.primary,
    });
    // One slot, one fact: work in progress, else unread news, else where it is open, else its age. The age moves to
    // the meta line whenever the slot says something else.
    const slot = !row ? null : row.working ? 'working' : unread ? 'unread' : here ? 'here' : 'age';
    const status = !row ? '' : speaks ? row.statusText : slot === 'age' ? '' : row.activityLabel;
    return render({
        ...action,
        title: session ? getSessionName(session, address.serverId, { snapshotOnly: true }) : readUnreadSessionName(),
        subtitle: row ? [row.place, status].filter(Boolean).join(' · ') : undefined,
        left: botFace ? <SessionBotFace facts={botFace} size={20} testID={`${action.testID}-face`}
            mood={row?.working ? 'working' : row?.statusTone === 'attention' ? 'needsYou' : undefined} /> : session ? <SessionAgentCatalogIdentityIcon
            agentId={readSessionRowPresentationAgentId(session) ?? ''}
            machineId={session.metadata?.machineId ?? null}
            serverId={address.serverId}
            size={18}
            color={theme.colors.text.secondary}
        /> : <Icon name="chat-circle" size={18} color={theme.colors.text.secondary} />,
        right: slot === 'working' ? <ActivitySpinner size={12} color={theme.colors.text.secondary} />
            : slot === 'unread' ? <StatusDot size={6} color={workStatusUnreadInk(theme.colors)} testID={`${action.testID}-unread`} />
            : slot === 'here' || (slot === 'age' && row?.activityLabel) ? <Text variant="meta" numberOfLines={1}
                style={{ color: theme.colors.text.secondary }} testID={`${action.testID}-${slot}`}>
                {slot === 'here' ? t('sideChat.here') : row?.activityLabel}
            </Text> : undefined,
    });
});

/**
 * The shell and each chat header anchor the same switcher (lab `switcher-popover`): this record's chats, the active
 * side chats, then recent Sessions and Bots from the ordinary Session pages, with New and All Sessions below.
 */
export function SideChatSwitcher(props: SideChatSwitcherProps) {
    const { recordRef, recordScope } = props;
    if (!recordRef || !recordScope || recordRef.kind === 'artifact-draft') return <SideChatSwitcherContent {...props} />;
    return <SideChatSwitcherWithHistory {...props} scope={recordScope} record={recordRef}
        key={JSON.stringify([recordScope.serverId, recordScope.accountId, recordRef.kind, recordRef.id])} />;
}

function SideChatSwitcherWithHistory({ scope, record, ...props }: SideChatSwitcherProps & Readonly<{
    scope: ServerAccountScope;
    record: CurrentUiContextRecordRef;
}>) {
    const history = useSideChatRecordHistory(scope, record);
    return <SideChatSwitcherContent {...props} history={history} />;
}

function SideChatSwitcherContent({ active, anchorRef, onClose, onNew, open, recents, recordRef, history, serverId }: SideChatSwitcherProps & Readonly<{
    history?: ReturnType<typeof useSideChatRecordHistory>;
}>) {
    const { theme } = useUnistyles();
    const color = theme.colors.text.secondary;
    const isRecordingVisible = useSessionRecordingVisibility();
    const openSection = useOpenAppSection();
    const shortcut = useKeyboardShortcutLabel('sideChat.switcher.open');
    const activeKeys = React.useMemo(() => new Set(active.map(sessionAddressKey)), [active]);
    const readPage = React.useMemo(() => createOpenSessionPageReader(serverId), [serverId]);
    const sessionPages = usePagedSessionSelectionRows(readPage);
    const pagedRecents = React.useMemo(() => sessionPages.rows.map(row => row.address), [sessionPages.rows]);
    const recordRows = history?.rows;
    const { forRecord, activeChats, recentChats } = React.useMemo(() => {
        const shown = new Set<string>();
        const admit = (rows: readonly SideChatTarget[]) => rows.filter(address => {
            if (address.serverId !== serverId || !isRecordingVisible(address)) return false;
            const key = sessionAddressKey(address);
            if (shown.has(key)) return false;
            shown.add(key);
            return true;
        });
        return {
            forRecord: recordRef && recordRows ? admit(recordRows) : [],
            activeChats: admit(active),
            // Recent side chats lead; the ordinary Session pages (Bots included) follow, each row once.
            recentChats: admit([...recents, ...pagedRecents]),
        };
    }, [active, isRecordingVisible, pagedRecents, recents, recordRef, recordRows, serverId]);
    const choose = React.useCallback(async (target: SideChatTarget, record?: CurrentUiContextRecordRef) => {
        if (presentSideChatOpenResult(await (record ? open(target, record) : open(target)))) onClose();
    }, [onClose, open]);
    const actions = React.useMemo<readonly DropdownMenuItem[]>(() => onNew && (recordRef?.kind === 'artifact' || recordRef?.kind === 'artifact-draft') ? [{
        id: 'new-for-record',
        testID: 'side-chat-switcher-new-for-record',
        title: t('sideChat.new'),
        subtitle: t('sideChat.forThisRecord'),
        icon: <Icon name="plus" size={16} color={color} />,
        keepMenuOpen: true,
    }] : [], [color, onNew, recordRef]);
    const handleOpenChange = React.useCallback((next: boolean) => {
        if (!next) onClose();
    }, [onClose]);
    const titleAddresses = React.useMemo(() => [...forRecord, ...activeChats, ...recentChats], [forRecord, activeChats, recentChats]);
    const titles = useSessionDisplayNameProjections(titleAddresses, React.useCallback((session: Parameters<typeof getSessionName>[0] | null) =>
        session ? getSessionName(session, session.serverId, { snapshotOnly: true }) : readUnreadSessionName(), []));
    const committedEntries = React.useRef<ReturnType<typeof projectSwitcherMenuEntries> | undefined>(undefined);
    const recordCategory = t('sideChat.forThisRecord');
    const activeCategory = t('sideChat.active');
    const recentCategory = t('sideChat.recent');
    const entries = React.useMemo(() => {
        const endOfActive = forRecord.length + activeChats.length;
        return projectSwitcherMenuEntries([
            { name: 'record', category: recordCategory, addresses: forRecord, titles: titles.slice(0, forRecord.length), record: recordRef ?? undefined },
            { name: 'active', category: activeCategory, addresses: activeChats, titles: titles.slice(forRecord.length, endOfActive) },
            { name: 'recent', category: recentCategory, addresses: recentChats, titles: titles.slice(endOfActive) },
        ], committedEntries.current);
    }, [activeCategory, activeChats, forRecord, recentCategory, recentChats, recordCategory, recordRef, titles]);
    React.useLayoutEffect(() => { committedEntries.current = entries; }, [entries]);
    const rows = React.useMemo(() => {
        const items: DropdownMenuItem[] = [...entries.values()];
        if (history?.failed || history?.nextCursor) items.splice(forRecord.length, 0, {
            id: 'record-more', category: recordCategory, keepWhileSearching: true,
            title: t(history.failed ? 'common.retry' : 'common.more'),
            testID: 'side-chat-switcher-record-more', disabled: history.loading,
        });
        // Search narrows the rows already read; the next page stays one press away while searching, so every
        // Session and Bot remains in reach.
        if (sessionPages.status === 'failed' || sessionPages.nextCursor !== null) items.push({
            id: 'recent-more', category: recentCategory, keepWhileSearching: true,
            title: t(sessionPages.status === 'failed' ? 'common.retry' : 'common.more'),
            testID: 'side-chat-switcher-recent-more', disabled: sessionPages.status === 'loading',
        });
        return [...items, ...actions];
    }, [actions, entries, forRecord.length, history?.failed, history?.loading, history?.nextCursor, recentCategory,
        recordCategory, sessionPages.nextCursor, sessionPages.status]);
    const renderItem = React.useCallback((item: SelectableMenuItem, render: (item: SelectableMenuItem) => React.ReactNode) => {
        const target = entries.get(item.id);
        return target ? <SwitcherRow address={target.address}
            here={target.record !== undefined && activeKeys.has(sessionAddressKey(target.address))} action={item} render={render} /> : render(item);
    }, [activeKeys, entries]);
    const handleSelect = React.useCallback((id: string) => {
        const target = entries.get(id);
        if (target) { void choose(target.address, target.record); return; }
        if (id === 'record-more') { if (history?.failed) history.retry(); else history?.loadNext(); return; }
        if (id === 'recent-more') { sessionPages.readMore(); return; }
        if (id === 'new-for-record' && recordRef) onNew?.(recordRef);
    }, [choose, entries, history, onNew, recordRef, sessionPages]);
    const openAllSessions = React.useCallback(() => {
        onClose();
        openSection('/sessions');
    }, [onClose, openSection]);
    const footer = React.useMemo(() => {
        const allSessions = <TextLinkButton testID="side-chat-switcher-all-sessions" label={t('sideChat.allSessions')}
            size="row" onPress={openAllSessions} />;
        return <ActionListSection separatorAbove actions={[onNew ? {
            id: 'new', testID: 'side-chat-switcher-new', label: t('sideChat.newOnThisScreen'),
            icon: <Icon name="plus" size={16} color={color} />, onPress: () => onNew?.(),
            right: allSessions, rightElementOutsidePressable: true,
        } : { id: 'all-sessions', testID: 'side-chat-switcher-all-sessions', label: t('sideChat.allSessions'), onPress: openAllSessions }]} />;
    }, [color, onNew, openAllSessions]);
    const historyCount = recordRef && history && !history.failed && !history.nextCursor && forRecord.length > 0
        ? forRecord.length : null;
    const categoryDecorations = React.useMemo(() => historyCount === null ? undefined
        : { [t('sideChat.forThisRecord')]: { note: t('sideChat.agentHistory', { count: historyCount }) } }, [historyCount]);
    return <DropdownMenu
        testID="side-chat-switcher"
        open
        popoverAnchorRef={anchorRef}
        popoverAccessibilityLabel={t('sideChat.title')}
        popoverPhonePresentation="sheet"
        popoverSheetHeightFraction={SIDE_CHAT_SHEET_LARGE}
        search
        searchPlaceholder={t('sideChat.findSessionOrBot')}
        searchShortcut={shortcut}
        matchTriggerWidth={false}
        maxWidthCap={BOTS_ROSTER_WIDTH_PX}
        placement="bottom"
        items={rows}
        renderItem={renderItem}
        closeOnSelect={false}
        showCategoryTitles
        separateCategories
        categoryDecorations={categoryDecorations}
        footer={footer}
        onOpenChange={handleOpenChange}
        onSelect={handleSelect}
    />;
}
