import { isNextTurnHostInput, isNextTurnReturnedAnswer } from '@/sync/domains/session/input/hostAuthoredInput';
import { PENDING_MESSAGE_COLLAPSED_LINES, PENDING_QUEUE_MAX_HEIGHT_PX } from './pendingQueueContentClipping';
import { isSessionRuntimeRunning } from '@/sync/domains/session/attention/runtimePresentation';
import { isHostSentLocalId } from '@happier-dev/protocol/sessions/pending/pendingLocalId';
import { isSessionReactionWakeLocalIdV1, readSessionReactionWakeMetaV1 } from '@happier-dev/protocol/sessions/messages/sessionReactionWakeV1';
import { executeSessionMessageReactionAction } from '@/components/sessions/transcript/reactions/executeSessionMessageReactionAction';
import { reportMessageReactionMutationOutcome } from '@/components/sessions/transcript/reactions/MessageReactions';
import * as React from 'react';
import { themeSurfaceDataSet } from '@happier-dev/plugin-ui';
import { themeSurfaceStyles } from '@/theme/css/themeSurfaceStyles';
import { resolveTranscriptPaint } from '@/components/sessions/transcript/transcriptPaint';
import { useManagerNoticeText } from '@/components/sessions/transcript/useManagerNoticeText';
import { prepareUserTextMessageBody } from '@/components/sessions/transcript/messageDisplayText';
import { pendingMessageAsUserText, readPendingMessageMeta } from './pendingMessageUserText';
import { PendingMessageMarkdown } from './PendingMessageMarkdown';
import { ReturnedAnswerQuote } from '@/components/sessions/transcript/returnedAnswer/ReturnedAnswerQuote';
import { scanInlineReferenceTokensV1 } from '@happier-dev/protocol/runtime/input/inlineReferenceTokenV1';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { PendingMessageMedia, pendingMessageHasMedia } from './PendingMessageMedia';
import { isPendingMessageForRecipient } from '@/sync/domains/pending/pendingMessageRecipient';
import { Platform, Pressable, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { Typography } from '@/constants/Typography';
import type { DiscardedPendingMessage, PendingMessage } from '@/sync/domains/state/storageTypes';
import { storage, useSession, useSetting } from '@/sync/domains/state/storage';
import { useSessionMachineAccessRemoved } from '@/components/sessions/access/sessionMachineAccessRemoved';
import { sync } from '@/sync/sync';
import { canSteerUserMessageNow, supportsInFlightSteerUserMessage } from '@/sync/domains/session/control/submitMode';
import { emitSessionResumeRequest } from '@/components/sessions/model/sessionResumeRequests';
import { useSessionMachineReachability } from '@/components/sessions/model/useSessionMachineReachability';
import { derivePendingMessagesRuntimePresentation, getPendingMaterializingKey, getPendingMessageSendPresentation, sendPendingMessageWithIntent } from './pendingMessageSendActions';
import { createDefaultActionExecutor } from '@/sync/ops/actions/defaultActionExecutor';
import { resendNewSessionFirstTurn } from './resendNewSessionFirstTurn';
import { Modal } from '@/modal';
import { isPrimaryModifierWebMouseEvent } from '@/keyboard/runtime';
import { MarkdownView } from '@/components/markdown/MarkdownView';
import { useLayoutMaxWidthStyle } from '@/components/ui/layout/layout';
import { Text } from '@/components/ui/text/Text';
import { t } from '@/text';
import { resolvePendingDeliveryFailureMessage } from '@/sync/ops/actions/sessionSpawnFailurePresentation';
import { DropdownMenu, type DropdownMenuItem } from '@/components/ui/forms/dropdown/DropdownMenu';
import type { PopoverAnchor } from '@/components/ui/popover';
import { resolvePressTriggerAnchor } from '@/components/ui/popover/resolvePointerMenuAnchor';
import { useHappierTouchPrimaryPointer } from '@happier-dev/plugin-ui/environment';
import { useDeviceType } from '@/utils/platform/responsive';
import { ScrollEdgeFades } from '@/components/ui/scroll/ScrollEdgeFades';
import { ScrollEdgeIndicators } from '@/components/ui/scroll/ScrollEdgeIndicators';
import { useScrollEdgeFades } from '@/components/ui/scroll/useScrollEdgeFades';
import { settingsDefaults } from '@/sync/domains/settings/settings';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { useTranscriptMarkdownTextStyle } from '@/components/sessions/transcript/transcriptMarkdownTypography';
import { PendingMessagesDragReorderList } from './PendingMessagesDragReorderList';
import { RowActionRevealSlot } from '@/components/ui/lists/RowActionRevealSlot';
import { ActivitySpinner, iconMatchedSpinnerSize } from '@/components/ui/feedback/ActivitySpinner';
import { ManagedRunTranscriptSurface, SessionManagedRunContext } from './ManagedRunTranscriptSurface';
import {
    getPendingMessageVisualState,
    getSessionInputFailureLabelKey,
    isAcceptedLocalPendingProjection,
    isLaunchOwnedPendingMessage,
    isAnotherAccountsUnsentMessage,
    resolvePendingMessageEditMode,
    isReadablePendingMessage,
    isRetryableNewSessionFirstTurn,
    canUseDirectPendingDeliveryActions,
    canDeliverHeldInputByResume,
    isPendingMessageProviderDeliveryInFlight,
    paintsPendingMessageActionRow,
    resolvePendingMessagesPresentation,
    resolvePendingMessageContentPresentation,
    sessionDeliversHeldInputByResume,
    type PendingMessagePresentation,
    type PendingMessagesPresentationByRecipient,
} from './pendingMessageVisualState';
import {
    clampsPendingMessageLines,
    PENDING_QUEUE_TOP_INSET_PX,
    PENDING_QUEUE_SCROLL_PADDING_TOP_PX,
    PENDING_QUEUE_MESSAGE_GAP_PX,
    estimatePendingFollowNoticeBodyHeightPx,
    estimatePendingFollowNoticeHeightPx,
    resolvePendingFollowNoticePullUpPx,
    resolvePendingMessageGapPx,
    resolvePendingQueueMessagePresentation,
    resolvePendingQueueScrollMaxHeightPx,
    resolvePendingMessageActionBandPx,
} from './pendingQueueContentClipping';
import { readTerminalComposerDraftAvailability, useTerminalComposerClearAction } from '@/components/sessions/terminalComposer/useTerminalComposerClearAction';
import { usePendingInputInterruptAndRunAction } from './usePendingInputInterruptAndRunAction';
import {
    resolvePendingDeliveryLabelKeyForSession,
    resolvePendingDeliveryTransientActionForSession,
} from '@/agents/registry/registryUiBehavior';
import { useServerFeaturesSnapshotForServerId } from '@/sync/domains/features/featureDecisionRuntime';
import { resolvePendingInputServerWireMode } from '@/sync/engine/pending/pendingInputServerWireContract';
import { resolvePreferredServerIdForSessionId } from '@/sync/runtime/orchestration/serverScopedRpc/resolvePreferredServerIdForSessionId';
import { normalizeSessionAddress } from '@/sync/domains/session/sessionAddress';
import { canStartSession } from '@/sync/domains/session/control/sessionStartAccess';
import { Icon, type IconName } from '@/components/ui/icons/Icon';
import { TranscriptSeparatorRow } from '@/components/sessions/transcript/separators/TranscriptSeparatorRow';
import { IconButton } from '@/components/ui/buttons/IconButton';
import { useHappierCopyFeedback } from '@happier-dev/plugin-ui/presentation';
import { useClipboardWrite } from '@/hooks/ui/useClipboardWrite';
import { MessageProvenanceAttribution } from '@/components/sessions/transcript/MessageView';
import { SessionMessageAccountByline } from '@/components/sessions/transcript/SessionMessageAccountByline';
import { EVENT_ICON_CONTAINER_SIZE, TranscriptEventRow, TranscriptFollowSourceAction, TranscriptFollowSourceNotice } from '@/components/sessions/transcript/events/TranscriptEventRow';
import { useTranscriptRowLayoutMutation } from '@/components/sessions/transcript/measurement/TranscriptRowLayoutMutationContext';
import { useSessionMessageAuthorshipScope } from '@/components/sessions/transcript/useSessionMessageAuthorshipScope';
import { motionTokens } from '@/components/ui/motion/motionTokens';
import { UserMessageBubble, userMessageBubbleAlignerStyle, userMessageBubbleContentPadding } from '@/components/sessions/transcript/UserMessageBubble';
import type { PendingMessageWithdrawRecoveryResult } from '@/components/sessions/composer/pendingMessageComposerDocumentOwner';
import { isActionApprovalDeclinedErrorCode } from '@happier-dev/protocol/actions/actionExecutionResult';
import { SessionPendingWithdrawResultV1Schema } from '@happier-dev/protocol/sessions/control/pendingWithdrawV1';
import { HappierPressable } from '@happier-dev/plugin-ui/presentation';
import { doesUsageLimitWaitHoldMessagesV1, isPendingUsageLimitRecoveryStatus, readSessionUsageLimitWaitFromMetadata } from '@happier-dev/protocol/sessions/state/valueSchemas/usageLimitRecovery';
import { formatMoment } from '@/utils/datetime/formatMoment';

const PENDING_AFFORDANCE_ICON_SIZE_PX = 12;
const QUEUE_GUTTER_PX = 16;
/**
 * A queued row's action band: its actions sit this far apart, this far under the bubble, over the row's bottom inset.
 * With the half-gap reach below, each drawn 18 px action gets a 24 px target on both axes (the WCAG 2.5.8 floor)
 * without growing the glyph, and the band paints at the committed row's 22 px.
 */
const MESSAGE_ACTION_SIZE_PX = 18;
const MESSAGE_ACTION_GLYPH_PX = 14;
const MESSAGE_ACTION_GAP_PX = 6;
const MESSAGE_ACTION_ROW_MARGIN_TOP_PX = 4;
const MESSAGE_ROW_PADDING_BOTTOM_PX = 8;
/**
 * Each action's hit area takes half of every real gap: to its neighbours, to the bubble's own press target
 * above, and to the next row below. A tap on one action never lands on the one beside it (Remove included).
 */
const MESSAGE_ACTION_HIT_REACH = Object.freeze({
    left: MESSAGE_ACTION_GAP_PX / 2,
    right: MESSAGE_ACTION_GAP_PX / 2,
    top: MESSAGE_ACTION_ROW_MARGIN_TOP_PX / 2,
    bottom: MESSAGE_ROW_PADDING_BOTTOM_PX / 2,
});

/** Words Happier sent, as the quiet line their committed row will be. */
function PendingHostInputRow(props: Readonly<{ localId: string | null; text: string }> & Omit<React.ComponentProps<typeof TranscriptEventRow>, 'event'>) {
    const { localId, text, ...row } = props;
    const message = useManagerNoticeText(localId, row.serverId) ?? text;
    return <TranscriptEventRow {...row} event={{ type: 'message', message }} />;
}

function getPendingText(message: PendingMessage | DiscardedPendingMessage, viewerScope: ServerAccountScope | null): string {
    return prepareUserTextMessageBody(pendingMessageAsUserText(message), { accountActorViewerScope: viewerScope }).text ?? '';
}

/** The words with their reference tokens, which only the chip renderer reads; null when they place none. */
function getPendingReferenceSource(message: PendingMessage): string | null {
    const source = prepareUserTextMessageBody(pendingMessageAsUserText(message), { preserveInlineReferences: true }).text?.trim();
    return source && scanInlineReferenceTokensV1(source).length > 0 ? source : null;
}

/** The opening words of a pending message, enough to name it (one line, cut at a word). */
function excerptPendingText(message: PendingMessage, viewerScope: ServerAccountScope | null): string {
    const text = getPendingText(message, viewerScope).replace(/\s+/g, ' ').trim();
    if (text.length <= 48) return text;
    const cut = text.slice(0, 48);
    const atWord = cut.lastIndexOf(' ');
    return `${(atWord > 24 ? cut.slice(0, atWord) : cut).trimEnd()}…`;
}

async function copyPendingMessageText(message: PendingMessage | DiscardedPendingMessage, writeClipboard: (text: string) => Promise<boolean>, viewerScope: ServerAccountScope | null): Promise<boolean> {
    const text = getPendingText(message, viewerScope).trim();
    if (!text) return false;
    try {
        const copied = await writeClipboard(text);
        if (!copied) {
            Modal.alert(t('common.error'), t('items.failedToCopyToClipboard'));
            return false;
        }
        return true;
    } catch {
        Modal.alert(t('common.error'), t('items.failedToCopyToClipboard'));
        return false;
    }
}

type PendingMessageMenuPressAnchor = Extract<PopoverAnchor, { kind: 'rect' | 'view' }>;

/**
 * Where a message's menu hangs. Under a mouse it opens at the press point, beside the words clicked. On a phone or
 * a touch screen the finger covers that point and the menu would cover the message it acts on, so it hangs from
 * the pressed bubble's edge and the menu's auto-vertical placement puts it above or below the bubble.
 */
function resolvePendingMessageMenuPressAnchor(event: unknown, hangFromBubble: boolean): PendingMessageMenuPressAnchor | null {
    const bubble = hangFromBubble ? resolvePressTriggerAnchor(event) : undefined;
    if (bubble?.kind === 'view') return bubble;
    if (!event || typeof event !== 'object') return null;
    const nativeEvent = (event as { nativeEvent?: unknown }).nativeEvent;
    if (!nativeEvent || typeof nativeEvent !== 'object') return null;
    const { pageX, pageY } = nativeEvent as { pageX?: unknown; pageY?: unknown };
    if (typeof pageX !== 'number' || !Number.isFinite(pageX)) return null;
    if (typeof pageY !== 'number' || !Number.isFinite(pageY)) return null;
    return {
        kind: 'rect',
        rect: { left: pageX, top: pageY, height: 1 },
    };
}

/** A retained message that failed to reach the Agent, as opposed to one the person discarded. */
function isRetainedSendFailure(message: DiscardedPendingMessage): boolean {
    return Boolean(message.pendingFailure) || getSessionInputFailureLabelKey({ code: message.discardedReason }) !== null;
}

function isSessionRuntimeWorking(
    session: ReturnType<typeof useSession>,
    pendingMessages: ReadonlyArray<PendingMessage> = [],
): boolean {
    return derivePendingMessagesRuntimePresentation(session, pendingMessages).working;
}

export type PendingMessageEditRequest = Readonly<{
    id: string;
    text: string;
    displayText?: string;
    message: PendingMessage;
    /** Ordinary editing retains queue custody; withdrawal requires confirmed owner removal. */
    mode?: 'edit' | 'withdraw';
    /** Host-only receipt from the direct UI confirmation, never an Action input. */
    withdrawalConfirmed?: true;
}>;

export type PendingMessageEditHandler = (request: PendingMessageEditRequest) => void | Promise<void | PendingMessageWithdrawRecoveryResult>;

export function PendingMessagesTranscriptBlock(props: Readonly<{
    sessionId: string;
    /**
     * The exact Home this queue belongs to, carried by the mounted transcript
     * host. Raw Session IDs repeat across Homes, so authorship bylines and the
     * pending wire-mode decision must be resolved against this Home rather than
     * whichever one happens to be active. Omitted only by a host that has no
     * qualified target yet, which keeps the historical active-Home behavior.
     */
    serverId?: string | null;
    recipient?: PendingMessage['recipient'];
    pendingMessages: readonly PendingMessage[];
    /** Complete queue context when this block paints only one committed transcript slot. */
    pendingQueueContexts?: PendingMessagesPresentationByRecipient;
    discardedMessages: readonly DiscardedPendingMessage[];
    onEditPendingMessage?: PendingMessageEditHandler;
    /**
     * The painted height of one queued utterance's message bubble, reported on every layout of the
     * HEAD's bubble. The transcript carries it to the committed row that replaces this one so the
     * crossover frame is placed from a measurement instead of a wrap heuristic — see
     * `TranscriptMeasurementReconciler.recordPaintedUtteranceBubbleHeight`.
     */
    onPaintedUtteranceBubbleMeasured?: (measurement: Readonly<{ localId: string; bubbleHeightPx: number }>) => void;
    /** Transcript interaction capabilities, as the committed row receives them. Absent = fail closed. */
    canOpenFiles?: boolean;
    canPreviewMedia?: boolean;
    /** The Session workspace attachment paths open against, as the committed row resolves them. */
    workspacePath?: string | null;
}>) {
    const canOpenFiles = props.canOpenFiles === true;
    const canPreviewMedia = props.canPreviewMedia === true;
    // One exact-Home authorship owner, shared with the committed transcript rows,
    // so a queued utterance and the committed message it becomes cannot disagree
    // about who authored it or whether this Session has another named collaborator.
    const authorship = useSessionMessageAuthorshipScope(props.sessionId, props.serverId);
    const accountActorViewerScope = authorship.viewerScope;
    const writeClipboard = useClipboardWrite(accountActorViewerScope);
    const pendingRecoveryExecutor = React.useMemo(() => createDefaultActionExecutor(), []);
    const queueContext = React.useMemo(() => {
        const context = props.pendingQueueContexts?.get(props.recipient?.runId);
        const messages = context?.messages ?? props.pendingMessages.filter((message) => isPendingMessageForRecipient(message, props.recipient));
        const readable = messages.filter((message) => isReadablePendingMessage(message, messages, accountActorViewerScope));
        return context && readable.length === messages.length ? context : resolvePendingMessagesPresentation(readable);
    }, [accountActorViewerScope, props.pendingQueueContexts, props.pendingMessages, props.recipient]);
    const pendingMessages = queueContext.messages;
    const visiblePendingMessageIds = React.useMemo(() => new Set(props.pendingMessages
        .filter((message) => isReadablePendingMessage(message, props.pendingMessages, accountActorViewerScope))
        .map((message) => message.id)), [accountActorViewerScope, props.pendingMessages]);
    const discardedMessages = React.useMemo(() => props.discardedMessages.filter((message) =>
        isPendingMessageForRecipient(message, props.recipient)
    ), [props.discardedMessages, props.recipient]);
    const { theme } = useUnistyles();
    const session = useSession(props.sessionId);
    const exactSessionAddress = React.useMemo(
        () => normalizeSessionAddress(props.serverId, props.sessionId),
        [props.serverId, props.sessionId],
    );
    const exactPendingQueueOwner = React.useMemo(
        () => exactSessionAddress ? { serverId: exactSessionAddress.serverId } : undefined,
        [exactSessionAddress],
    );
    const terminalComposerClear = useTerminalComposerClearAction(props.sessionId, exactSessionAddress?.serverId);
    const pendingInputInterruptAndRun = usePendingInputInterruptAndRunAction(props.sessionId, exactSessionAddress?.serverId);
    const pendingInputServerId = props.serverId?.trim()
        || session?.serverId
        || resolvePreferredServerIdForSessionId(props.sessionId);
    const machineAccessRemoved = useSessionMachineAccessRemoved(session, pendingInputServerId);
    const serverFeaturesSnapshot = useServerFeaturesSnapshotForServerId(pendingInputServerId ?? null, {
        enabled: Boolean(pendingInputServerId),
    });
    const pendingInputServerWireMode = resolvePendingInputServerWireMode(serverFeaturesSnapshot);

    const runtimePresentation = derivePendingMessagesRuntimePresentation(session, pendingMessages, queueContext);
    const runtimeWorking = runtimePresentation.working;
    const canSteerNow = canSteerUserMessageNow({ session });
    const supportsInFlightSteer = supportsInFlightSteerUserMessage({ session });
    const capabilities = session?.agentState?.capabilities;
    const pendingCount = pendingMessages.length;
    const discardedCount = discardedMessages.length;
    const hasProviderDeliveryInFlight = queueContext.hasProviderDeliveryInFlight;
    const terminalComposerDraft = readTerminalComposerDraftAvailability(session);
    const steerBlockedByTerminalDraft = terminalComposerDraft !== 'no_draft';
    const ownsQueueNotice = visiblePendingMessageIds.has(pendingMessages[0]?.id ?? '');
    const showTerminalComposerClearAction = ownsQueueNotice && terminalComposerDraft === 'clear_available';
    const showNonSteerableNotice = Boolean(
        ownsQueueNotice
        && (
            (
                runtimeWorking
                && supportsInFlightSteer
                && !canSteerNow
            )
            || steerBlockedByTerminalDraft
        )
    );

    const maxHeightPx = PENDING_QUEUE_MAX_HEIGHT_PX;
    const expandedMaxHeightPx = 520;
    const collapseThresholdChars = 160;
    const collapsedLines = PENDING_MESSAGE_COLLAPSED_LINES;
    const reorderEstimatedRowHeightPx = 72;

    const pendingQueueDeliveryTimingSetting = useSetting('sessionPendingQueueDeliveryTiming');
    const pendingQueueDeliveryTiming =
        pendingQueueDeliveryTimingSetting === 'after_runtime_idle'
        || pendingQueueDeliveryTimingSetting === 'after_foreground_ready'
            ? pendingQueueDeliveryTimingSetting
            : settingsDefaults.sessionPendingQueueDeliveryTiming;
    const pendingQueueRuntimeReachable = session ? isSessionRuntimeRunning(session) : false;
    const computerUnreachable = useSessionMachineReachability(props.sessionId, props.serverId).machineReachability === 'unreachable';
    const { sendNowActionLabel } = getPendingMessageSendPresentation(session);
    const deliversByResume = sessionDeliversHeldInputByResume(session);
    const canDeliverByResume = canDeliverHeldInputByResume(session);
    const resumesForRequeued = canDeliverByResume || (session != null && session.active !== true && canStartSession(session));
    const pendingQueueForegroundState = runtimeWorking
        ? (canSteerNow ? 'active_steerable' : 'active_unsteerable')
        : 'ready';
    const pendingQueueRuntimeActivity =
        session?.runtimeActivityState === 'active'
        || session?.runtimeActivityState === 'idle'
        || session?.runtimeActivityState === 'unknown'
            ? session.runtimeActivityState
            : 'unknown';

    const [expandedMessageIds, setExpandedMessageIds] = React.useState<Record<string, true>>({});
    const [isPendingQueueExpanded, setIsPendingQueueExpanded] = React.useState(false);
    React.useEffect(() => {
        // An emptied queue starts compact again when the next message arrives.
        if (pendingCount <= 0) setIsPendingQueueExpanded(false);
    }, [pendingCount]);
    const [openMenuKey, setOpenMenuKey] = React.useState<string | null>(null);
    const [menuPressAnchor, setMenuPressAnchor] = React.useState<Readonly<{
        menuKey: string;
        anchor: PendingMessageMenuPressAnchor;
    }> | null>(null);
    const [scrollContentHeightPx, setScrollContentHeightPx] = React.useState<number | null>(null);
    const isWeb = Platform.OS === 'web';
    const touchPrimaryPointer = useHappierTouchPrimaryPointer(Platform.OS);
    const transcriptTextStyle = useTranscriptMarkdownTextStyle();
    const phone = useDeviceType() === 'phone';
    // The Session's machine run stands above the queued message it waits for, in the block that holds that message.
    const sessionManagedRun = React.useContext(SessionManagedRunContext);
    const menuHangsFromBubble = touchPrimaryPointer || phone;
    const [hoveredMessageId, setHoveredMessageId] = React.useState<string | null>(null);
    const [materializingLocalIdMap, setMaterializingLocalIdMap] = React.useState<Record<string, true>>({});
    const deliveryActionInFlightRef = React.useRef<Record<string, true>>({});
    const materializingLocalIds = React.useMemo(
        () => new Set(Object.keys(materializingLocalIdMap)),
        [materializingLocalIdMap],
    );
    // The first row the queue is stuck on, read from that row's own state: rows after it say they
    // wait behind it and name it, instead of a bare "Queued" (C3 U2 held Discussion carriers).
    // Several queued updates from one source read as one notice. Presentation only: every row stays in the
    // queue, in order, with its own delivery; a folded row just paints nothing of its own.
    const pendingActivationActiveAt = session?.activeAt;
    const sessionActive = session?.active;
    const sessionLastRuntimeIssue = session?.lastRuntimeIssue;
    const pendingActivationAuthorization = session?.pendingActivationAuthorization;
    const pendingActivationFailureDetails = session?.pendingActivationFailureDetails;
    const pendingPresentation = React.useMemo(() => resolvePendingMessagesPresentation(pendingMessages, { materializingLocalIds, machineAccessRemoved, visibleMessageIds: visiblePendingMessageIds, queueContext,
        // The failed start's issue lets a row the start-failure banner states keep only its state (one voice).
        session: pendingActivationActiveAt === undefined ? null : { activeAt: pendingActivationActiveAt,
            pendingActivationAuthorization, pendingActivationFailureDetails, active: sessionActive, lastRuntimeIssue: sessionLastRuntimeIssue } }),
        [materializingLocalIds, pendingMessages, pendingActivationActiveAt, pendingActivationAuthorization, pendingActivationFailureDetails, sessionActive, sessionLastRuntimeIssue, machineAccessRemoved, visiblePendingMessageIds, queueContext]);
    // The Session's wait for a usage limit holds its own queue, never an execution run's.
    const sessionMetadata = session?.metadata;
    const usageLimitWait = React.useMemo(() => {
        const wait = props.recipient ? null : readSessionUsageLimitWaitFromMetadata(sessionMetadata);
        return wait && doesUsageLimitWaitHoldMessagesV1({ armed: isPendingUsageLimitRecoveryStatus(wait.status), dueAtMs: wait.nextCheckAtMs }) ? wait : null;
    }, [props.recipient, sessionMetadata]);
    const blockedPendingExcerpt = pendingPresentation.blockedMessage ? excerptPendingText(pendingPresentation.blockedMessage, accountActorViewerScope) : '';
    const lastShownPendingIndex = pendingPresentation.shownRows.at(-1)?.index ?? -1;
    const notifyLayoutMutation = useTranscriptRowLayoutMutation();
    // Local materialization can unfold notices, and a stated reason can wrap, without a new queue item/signature.
    // Reuse the row shell's content-change owner to release its reservation before the new natural layout lands.
    const localFoldKey = JSON.stringify([pendingPresentation.foldKey,
        pendingPresentation.shownRows.filter(row => row.statesBlockedReason).map(row => row.message.id)]);
    const previousLocalFoldKey = React.useRef(localFoldKey);
    React.useLayoutEffect(() => {
        if (previousLocalFoldKey.current === localFoldKey) return;
        previousLocalFoldKey.current = localFoldKey;
        notifyLayoutMutation({ reason: 'content-change', sourceId: 'pending-queue' });
    }, [localFoldKey, notifyLayoutMutation]);

    const toggleMessageExpanded = React.useCallback((id: string) => {
        setExpandedMessageIds((prev) => {
            const next = { ...prev };
            if (next[id]) {
                delete next[id];
            } else {
                next[id] = true;
            }
            return next;
        });
    }, []);

    const handleEdit = React.useCallback(async (message: PendingMessage) => {
        const mode = resolvePendingMessageEditMode(message, accountActorViewerScope);
        if (!mode) return;
        const taken = await props.onEditPendingMessage?.({
            id: message.id,
            text: message.text,
            displayText: message.displayText,
            message,
            ...(mode === 'withdraw' ? { mode } : {}),
        });
        if (taken?.status === 'not_removed') Modal.alert(t('common.error'), t('session.pendingMessages.errors.updateFailed'));
    }, [accountActorViewerScope, props.onEditPendingMessage]);

    const setPendingMaterializing = React.useCallback((message: PendingMessage, isMaterializing: boolean) => {
        const key = getPendingMaterializingKey(message);
        setMaterializingLocalIdMap((prev) => {
            if (isMaterializing) {
                if (prev[key]) return prev;
                return { ...prev, [key]: true };
            }
            if (!prev[key]) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
        });
    }, []);

    const runPendingDeliveryAction = React.useCallback(async (
        message: PendingMessage,
        action: () => Promise<void>,
    ) => {
        const key = getPendingMaterializingKey(message);
        if (deliveryActionInFlightRef.current[key]) return;
        deliveryActionInFlightRef.current = { ...deliveryActionInFlightRef.current, [key]: true };
        setPendingMaterializing(message, true);
        try {
            await action();
        } finally {
            const next = { ...deliveryActionInFlightRef.current };
            delete next[key];
            deliveryActionInFlightRef.current = next;
            setPendingMaterializing(message, false);
        }
    }, [setPendingMaterializing]);

    const executePendingRecovery = React.useCallback(async (
        actionId: 'session.pending.retry' | 'session.pending.markHandled' | 'session.pending.dismiss' | 'session.pending.sendAsNew' | 'session.pending.withdraw' | 'session.pending.requeue' | 'session.pending.action.set',
        message: Pick<PendingMessage, 'id' | 'localId' | 'recipient'>,
        fields: Readonly<Record<string, unknown>> = {},
    ) => {
        if (!accountActorViewerScope) throw new Error('action_account_scope_changed');
        const { serverId, accountId } = accountActorViewerScope;
        const input = { sessionId: props.sessionId, localId: message.localId ?? message.id };
        const result = await pendingRecoveryExecutor.execute(actionId, actionId === 'session.pending.retry' ? input : {
            ...input, ...fields, serverId,
            ...(message.recipient ? { targetExecutionRunId: message.recipient.runId } : {}),
        }, { surface: 'ui', authority: 'present_user', defaultSessionId: props.sessionId, serverId, expectedAccountId: accountId });
        if (!result.ok && !isActionApprovalDeclinedErrorCode(result.errorCode)) throw new Error(result.error);
        return result.ok ? result.result : null;
    }, [accountActorViewerScope, pendingRecoveryExecutor, props.sessionId]);

    const handleRemove = React.useCallback(async (message: Pick<PendingMessage, 'id' | 'localId' | 'recipient'>, primaryModifier = false) => {
        // Holding Ctrl or Cmd is the answer.
        const confirmed = primaryModifier
            || await Modal.confirm(t('session.pendingMessages.removeConfirm.title'),
                t('session.pendingMessages.removeConfirm.body'), { confirmText: t('common.remove'), destructive: true });
        if (!confirmed) return;
        try {
            const result = await executePendingRecovery('session.pending.withdraw', message);
            const settled = SessionPendingWithdrawResultV1Schema.safeParse(result);
            if (settled.success && settled.data.outcome !== 'removed') {
                Modal.alert(t('common.error'), t('session.pendingMessages.errors.deleteFailed'));
            }
        } catch (e) {
            Modal.alert(t('common.error'), e instanceof Error ? e.message : t('session.pendingMessages.errors.deleteFailed'));
        }
    }, [executePendingRecovery]);

    // The same public Action agents use (`session.draft.open`): the saved draft keeps the text and attachments.
    const handleOpenLaunchDraft = React.useCallback((draftId: string) => {
        if (!accountActorViewerScope) return;
        const { serverId, accountId } = accountActorViewerScope;
        fireAndForget(pendingRecoveryExecutor.execute('session.draft.open', { draftId },
            { surface: 'ui', authority: 'present_user', serverId, expectedAccountId: accountId }), { tag: 'PendingMessages.openLaunchDraft' });
    }, [accountActorViewerScope, pendingRecoveryExecutor]);

    const handleDismissDelivery = React.useCallback(async (message: PendingMessage) => {
        await runPendingDeliveryAction(message, async () => {
            try {
                await executePendingRecovery('session.pending.dismiss', message);
            } catch (e) {
                Modal.alert(t('common.error'), e instanceof Error ? e.message : t('session.pendingMessages.errors.discardFailed'));
            }
        });
    }, [executePendingRecovery, runPendingDeliveryAction]);

    const handleSendAsNew = React.useCallback(async (message: PendingMessage) => {
        await runPendingDeliveryAction(message, async () => {
            try {
                await executePendingRecovery('session.pending.sendAsNew', message);
            } catch (e) {
                Modal.alert(t('common.error'), e instanceof Error ? e.message : t('session.pendingMessages.errors.sendFailed'));
            }
        });
    }, [executePendingRecovery, runPendingDeliveryAction]);

    const handleRetrySend = React.useCallback(async (message: PendingMessage) => {
        await runPendingDeliveryAction(message, async () => {
            try {
                if (isRetryableNewSessionFirstTurn(message)) {
                    const scope = accountActorViewerScope;
                    if (!scope || isAnotherAccountsUnsentMessage(message, scope)) return;
                    await resendNewSessionFirstTurn({ sessionId: props.sessionId, scope, message, executor: pendingRecoveryExecutor });
                    return;
                }
                await executePendingRecovery('session.pending.retry', message);
            } catch (e) {
                Modal.alert(t('common.error'), e instanceof Error ? e.message : t('session.pendingMessages.errors.sendFailed'));
            }
        });
    }, [accountActorViewerScope, executePendingRecovery, pendingRecoveryExecutor, props.sessionId, runPendingDeliveryAction]);

    const handleRemoveDelivery = React.useCallback(async (message: PendingMessage, primaryModifier = false) => {
        // Only this notice goes away: nothing is queued at the Home, and the Session's draft keeps the text.
        if (isRetryableNewSessionFirstTurn(message)) {
            if (!isAnotherAccountsUnsentMessage(message, accountActorViewerScope)) storage.getState().removePendingMessage(props.sessionId, message.id);
            return;
        }
        await runPendingDeliveryAction(message, () => handleRemove(message, primaryModifier));
    }, [accountActorViewerScope, handleRemove, props.sessionId, runPendingDeliveryAction]);

    const handleMarkDeliveryHandled = React.useCallback(async (message: PendingMessage) => {
        await runPendingDeliveryAction(message, async () => {
            try {
                await executePendingRecovery('session.pending.markHandled', message);
            } catch (e) {
                Modal.alert(t('common.error'), e instanceof Error ? e.message : t('session.pendingMessages.errors.markHandledFailed'));
            }
        });
    }, [executePendingRecovery, runPendingDeliveryAction]);

    const handleInterruptAndRun = React.useCallback(async (
        message: PendingMessage,
        action: Readonly<{ localId: string; stateAtMs?: number }>,
    ) => {
        await runPendingDeliveryAction(message, async () => {
            await pendingInputInterruptAndRun.interruptAndRun({
                localId: action.localId,
                ...(typeof action.stateAtMs === 'number'
                    ? { expectedStateAtMs: action.stateAtMs }
                    : {}),
            });
        });
    }, [pendingInputInterruptAndRun, runPendingDeliveryAction]);

    const handlePendingSend = React.useCallback(async (message: PendingMessage, deliveryIntent: 'steer_now' | 'interrupt_and_send') => {
        if (!accountActorViewerScope) return;
        await runPendingDeliveryAction(message, () => sendPendingMessageWithIntent({
            sessionId: props.sessionId, serverId: exactPendingQueueOwner?.serverId, session, message, deliveryIntent,
            executor: pendingRecoveryExecutor, expectedAccountId: accountActorViewerScope.accountId,
        }));
    }, [props.sessionId, exactPendingQueueOwner, session, runPendingDeliveryAction, pendingRecoveryExecutor, accountActorViewerScope]);
    const handleSteerNow = React.useCallback((message: PendingMessage) => handlePendingSend(message, 'steer_now'), [handlePendingSend]);
    const resumeForMessage = React.useCallback(async (message: Pick<PendingMessage, 'id' | 'localId'>) => {
        try {
            await emitSessionResumeRequest(props.sessionId, exactSessionAddress?.serverId, undefined,
                { heldOriginalLocalId: getPendingMaterializingKey(message) });
        } catch {
            // No mounted composer can resume this Session here: say so instead of a silent press.
            Modal.alert(t('common.error'), t('session.resumeFailed'));
        }
    }, [exactSessionAddress?.serverId, props.sessionId]);
    const handleDeliverAndResume = React.useCallback(async (message: PendingMessage) => {
        await runPendingDeliveryAction(message, async () => {
            // Resuming alone leaves a blocked message blocked. This press starts the Session, so none is asked for beside it.
            if (getPendingMessageVisualState(message).kind === 'blocked' && !message.recipient) {
                try {
                    if (!await executePendingRecovery('session.pending.action.set', message,
                        { requestedAction: { v: 1, kind: 'send_now' }, resumeWhenAvailable: false })) return;
                } catch (e) {
                    Modal.alert(t('common.error'), e instanceof Error ? e.message : t('session.pendingMessages.errors.sendFailed'));
                    return;
                }
            }
            await resumeForMessage(message);
        });
    }, [executePendingRecovery, resumeForMessage, runPendingDeliveryAction]);
    const handleSendNow = React.useCallback((message: PendingMessage) => handlePendingSend(message, 'interrupt_and_send'), [handlePendingSend]);

    const handleRequeueDiscarded = React.useCallback(async (pendingId: string) => {
        const message = discardedMessages.find(row => row.id === pendingId);
        if (!message) return;
        try {
            if (!await executePendingRecovery('session.pending.requeue', message)) return;
        } catch (e) {
            Modal.alert(t('common.error'), e instanceof Error ? e.message : t('session.pendingMessages.errors.restoreFailed'));
            return;
        }
        // Putting it back asks for it to be sent. A stopped Session takes nothing until it is resumed.
        if (resumesForRequeued && !message.recipient) await resumeForMessage(message);
    }, [discardedMessages, executePendingRecovery, resumeForMessage, resumesForRequeued]);

    const handleRemoveDiscarded = React.useCallback(async (pendingId: string, primaryModifier = false) => {
        const message = discardedMessages.find(row => row.id === pendingId);
        if (message) await handleRemove(message, primaryModifier);
    }, [discardedMessages, handleRemove]);

    const renderMessage = React.useCallback((args: {
        message: PendingMessage;
        index: number;
        renderDragHandle: (args: Readonly<{ children: React.ReactNode; testID?: string; accessibilityLabel?: string }>) => React.ReactNode;
    }) => {
        const { message, index, renderDragHandle } = args;
        if (!visiblePendingMessageIds.has(message.id)) return null;
        const presentation = pendingPresentation.rowsById.get(message.id)!;
        if (presentation.folded) return null;
        const text = getPendingText(message, accountActorViewerScope).trim();
        const { quotedAnswer } = presentation;
        // The head is the next message to be processed: it keeps the shape it will cross over in.
        const messagePresentation = resolvePendingQueueMessagePresentation(index);
        // A quoted answer brings its own fold.
        const isCollapsible = !presentation.isHostInput && !quotedAnswer && clampsPendingMessageLines(messagePresentation)
            && collapseThresholdChars > 0
            && text.length >= collapseThresholdChars;
        // No trailing gap under the last row in the scroll content: that 8px is separation from the
        // row BELOW, and carrying it made the crossover a DOWNWARD step (see the owner module).
        const messageGapPx = resolvePendingMessageGapPx({
            isLastInScrollContent: index === lastShownPendingIndex && discardedCount === 0,
        });
	        const isExpanded = expandedMessageIds[message.id] === true || !isCollapsible;
        const referenceSource = isExpanded && !presentation.isHostInput ? getPendingReferenceSource(message) : null;

	        const menuKey = `active:${message.id}`;
	        const menuOpen = openMenuKey === menuKey;
	        const menuAnchor = menuPressAnchor?.menuKey === menuKey ? menuPressAnchor.anchor : undefined;
        // Its Session reader hasn't opened it yet: the bubble holds a placeholder, not the message, so
        // nothing that reads or delivers the content is offered until the real text arrives.
        const isContentLoading = message.pendingDecryption?.kind === 'loading';
        const isHostFollowInput = presentation.isHostInput;
        const hostStatusInline = hostStatusReadsInline(presentation, phone);
        // A new Bot's first-run seed is the host's line: the person never copies, edits or resends it as their words,
        // and a delivery that cannot run is the Session's failure, said once by its delivery presenter.
        const isHostOnboarding = presentation.hostOnboarding;
        const followInput = presentation.followInput;
        const visualState = getPendingMessageVisualState(message, {
            session,
            machineAccessRemoved,
            materializingLocalIds,
            hasEarlierRow: presentation.hasEarlierRow,
            hasBlockedEarlierRow: presentation.hasBlockedEarlierRow,
            hasProviderDeliveryInFlight,
            runtimeReachable: pendingQueueRuntimeReachable,
            computerUnreachable,
            foregroundState: pendingQueueForegroundState,
            deliveryTiming: pendingQueueDeliveryTiming,
            runtimeActivity: pendingQueueRuntimeActivity,
            waitsForUsageLimit: usageLimitWait !== null,
        });
        const deliveryActionBusy = materializingLocalIds.has(getPendingMaterializingKey(message));
        const hasEffectPossibleDelivery = visualState.deliveryMutationPolicy === 'effect_possible';
        // Height-bearing, so the size estimate reads this same predicate rather than restating it.
        const paintsMessageActionRow = paintsPendingMessageActionRow({
            platformIsWeb: isWeb,
            canReorderPendingMessages: pendingMessages.length > 1 && presentation.canReorder,
        });
        const isUncertainDelivery = hasEffectPossibleDelivery && visualState.kind === 'blocked';
        const isServerDeliveryInProgress = isPendingMessageProviderDeliveryInFlight(message)
            && (visualState.kind === 'delivering' || visualState.kind === 'queued');
        const usesDeliveryResolutionActions =
            !hasEffectPossibleDelivery
            && (visualState.kind === 'blocked' || visualState.kind === 'delivering');
        const isCancellationState = visualState.kind === 'cancelling' || visualState.kind === 'cancel_failed';
        const hasDurableOutboxOperation = message.pendingOutboxOperation === 'enqueue' || message.pendingOutboxOperation === 'cancel';
        // The launch of a new Session owns its first message until it settles: no second writer.
        const launchFailedDraftId = message.pendingLaunch?.state === 'failed' ? message.pendingLaunch.draftId : null;
        const canUsePendingQueueActions =
            !hasEffectPossibleDelivery
            && !hasDurableOutboxOperation
            && !isLaunchOwnedPendingMessage(message)
            && !isAcceptedLocalPendingProjection(message);
        const deliveryBlockedPresentation = visualState.deliveryBlockedPresentation ?? null;
        const retryableFirstTurn = isRetryableNewSessionFirstTurn(message);
        const providerDeliveryLabelKey = session && visualState.kind === 'delivering'
            ? resolvePendingDeliveryLabelKeyForSession({
                session,
                localId: message.localId ?? null,
                detail: message.pendingDeliveryDetail,
            })
            : null;
        const transientAction =
            session
            && visualState.kind === 'delivering'
            && typeof message.localId === 'string'
            && message.localId.length > 0
                ? resolvePendingDeliveryTransientActionForSession({
                    session,
                    localId: message.localId,
                    wireMode: pendingInputServerWireMode,
                })
                : null;
        const deliveryStateLabel = deliveryBlockedPresentation?.waitsForOwner
            ? null
            : visualState.kind === 'starting'
                ? t('newSession.startingSession')
            : visualState.kind === 'launch_failed'
                ? t('session.pendingMessages.deliveryStatus.notStarted')
            : visualState.kind === 'launch_unresolved' || (visualState.kind === 'send_unconfirmed' && hasEffectPossibleDelivery)
                ? t('session.pendingMessages.deliveryBlockedReasons.deliveryOutcomeUncertain')
            : visualState.kind === 'delivering' && followInput
                && (!providerDeliveryLabelKey || providerDeliveryLabelKey === 'session.pendingMessages.deliveryStatus.nextTurn')
                ? t('session.pendingMessages.badgeLabel', { count: 0 })
                : visualState.kind === 'delivering'
                ? t(providerDeliveryLabelKey ?? (isNextTurnHostInput(message)
                    ? 'session.pendingMessages.deliveryStatus.nextTurn' : 'session.pendingMessages.deliveryStatus.delivering'))
                : visualState.kind === 'held' || visualState.deliveryBlockedPresentation?.heldByWithdrawal
                    ? t('session.pendingMessages.deliveryStatus.held')
                // A message the failed start never took is still queued: one word with the banner's step and the footer.
                : visualState.kind === 'blocked' && visualState.deliveryBlockedPresentation?.statedByStartFailure
                    ? t('session.pendingMessages.badgeLabel', { count: 0 })
                : visualState.kind === 'blocked'
                    ? t('session.pendingMessages.deliveryStatus.blocked')
                    : visualState.kind === 'send_failed'
                        ? t((retryableFirstTurn ? deliveryBlockedPresentation?.labelKey : null)
                            ?? 'session.pendingMessages.errors.sendFailed')
                    : visualState.kind === 'cancelling'
                        ? t('common.remove')
                    : visualState.kind === 'cancel_failed'
                        ? t('common.error')
                    // An answer returned as information starts no turn: it goes along with the next one.
                    : visualState.kind === 'queued' && isNextTurnReturnedAnswer(message)
                        ? t('session.pendingMessages.deliveryStatus.nextTurn')
                    // A delivery action that needs review is this message's own problem and says so.
                    : visualState.queuedReason === 'unsupported_action'
                        ? t('session.pendingMessages.queuedReasons.unsupportedAction')
                    // A message that asked to join the turn but has to wait says so on its own row.
                    : visualState.queuedReason === 'steer_unavailable_waiting_for_turn'
                        ? t('session.pendingMessages.queuedReasons.steerUnavailableWaitingForTurn')
                    // The Session's limit, in the words and with the reset its card has.
                    : visualState.queuedReason === 'waiting_for_quota_reset'
                        ? [t('session.usageLimitRecovery.banner.waitingTitle'), usageLimitWait?.resetAtMs == null ? null
                            : t('usage.board.plans.capacityResets', { time: formatMoment(usageLimitWait.resetAtMs, Date.now()) })]
                            .filter(Boolean).join(' · ')
                    // Held behind a blocked row is this queue's own fact, not the Session's: say it here.
                    : visualState.queuedReason === 'waiting_for_blocked_predecessor'
                        ? t('session.pendingMessages.queuedReasons.waitingForBlockedPredecessor')
                    // A message waiting its turn wears one quiet "Queued" mark; why the queue waits
                    // is the Session's cause, said once on the composer's status line.
                    : visualState.queuedReason
                        ? t('session.pendingMessages.badgeLabel', { count: 0 })
                    : visualState.queuedRequestedAction === 'steer_now'
                        ? t('session.pendingMessages.actions.steerNow')
                    : visualState.queuedRequestedAction === 'send_now'
                        ? t('session.pendingMessages.actions.sendNow')
                    : t('session.pendingMessages.badgeLabel', { count: 0 });
        // Assistive tech still hears the row's own reason, which the line may not name (an earlier
        // message, the current turn).
        const queuedReasonLabel = visualState.queuedReason === 'waiting_for_foreground_turn'
            ? t('session.pendingMessages.queuedReasons.waitingForForegroundTurn')
            : visualState.queuedReason === 'steer_unavailable_waiting_for_turn'
                ? t('session.pendingMessages.queuedReasons.steerUnavailableWaitingForTurn')
            : visualState.queuedReason === 'waiting_for_runtime_activity'
                ? t('session.pendingMessages.queuedReasons.waitingForRuntimeActivity')
                : visualState.queuedReason === 'runtime_activity_unknown'
                    ? t('session.pendingMessages.queuedReasons.runtimeActivityUnknown')
                    : visualState.queuedReason === 'waiting_for_predecessor'
                        ? t('session.pendingMessages.queuedReasons.waitingForPredecessor')
                    : visualState.queuedReason === 'waiting_for_blocked_predecessor'
                        ? t('session.pendingMessages.queuedReasons.waitingForNamedMessage', {
                            excerpt: blockedPendingExcerpt,
                        })
                        : visualState.queuedReason === 'waiting_for_runtime'
                            ? t('session.pendingMessages.queuedReasons.waitingForRuntime')
                            : null;
        // The row's own blocked reason reads on its status line, after the state (the owner decides whether
        // the row states one). It needs the person, so it reads whole and wraps where the row is narrow.
        const blockedDeliveryLabel = presentation.statesBlockedReason && deliveryBlockedPresentation
            ? deliveryBlockedPresentation.message ?? t(deliveryBlockedPresentation.labelKey)
            : null;
        const blockedDeliveryTestID = deliveryBlockedPresentation?.isUnknown
            ? `pendingMessages.unknownDeliveryStatus:${message.id}` : `pendingMessages.blockedDeliveryReason:${message.id}`;
        // A block the start-failure banner states keeps "Queued" on the line; assistive tech still hears that cause here.
        const startFailureCauseLabel = deliveryBlockedPresentation?.statedByStartFailure ? deliveryBlockedPresentation.message : null;
        const deliveryStateAccessibilityLabel = [deliveryStateLabel, blockedDeliveryLabel ?? startFailureCauseLabel, queuedReasonLabel]
            .filter((part): part is string => Boolean(part)).join('. ');
        const canUseDirectDeliveryActions = canUseDirectPendingDeliveryActions(message, visualState, session);
        const canSendAsNew = message.pendingRecovery?.canSendAsNew === true;
        const reactionWake = presentation.reactionWake && message.source === 'server_pending'
            && message.localId !== null && isSessionReactionWakeLocalIdV1(message.localId);
        const reactionTarget = reactionWake ? readSessionReactionWakeMetaV1(message.rawRecord?.meta)?.target : undefined;
        const reactionUndo = reactionTarget && visualState.kind === 'queued' && accountActorViewerScope
            && message.accountActor?.serverId === accountActorViewerScope.serverId
            && message.accountActor.accountId === accountActorViewerScope.accountId
            ? { target: reactionTarget, scope: accountActorViewerScope } : null;

	        // One ordered list feeds the menu and the row's inline actions, so both read alike: the way forward after Copy,
	        // Remove last.
	        const rowActions = ((): PendingRowAction[] => {
	            const items: PendingRowAction[] = [];
                if (!presentation.canMutate) return items;
                if (reactionWake) return reactionUndo ? [{ id: 'undoReaction', title: t('common.undo'),
                    icon: 'arrow-counter-clockwise', disabled: deliveryActionBusy,
                    testID: `pendingMessages.undoReaction:${message.id}` }] : items;
                if (text && !isContentLoading && !isHostOnboarding) {
                    items.push({
                        id: 'copy',
                        testID: `pendingMessages.menu.copy:${message.id}`,
                        title: t('common.copy'),
                        icon: 'copy',
                    });
                }
                if (transientAction?.id === 'interrupt_and_run') {
                    items.push({
                        id: 'interruptAndRun',
                        testID: `pendingMessages.interruptAndRun:${message.id}`,
                        title: t('session.pendingMessages.actions.interruptAndRunNow'),
                        icon: 'stop-circle',
                        disabled: deliveryActionBusy || pendingInputInterruptAndRun.busy,
                    });
                }
                const editMode = isContentLoading || isHostOnboarding || presentation.returnedAnswer
                    ? null : resolvePendingMessageEditMode(message, accountActorViewerScope);
                // The way forward (Steer, Deliver and resume, Send now) leads, right after Copy; Remove stays last.
                const forwardAt = items.length;
	            if (launchFailedDraftId) {
	                items.push({ id: 'openDraft', testID: `pendingMessages.menu.openDraft:${message.id}`, title: t('session.pendingMessages.actions.openDraft'), icon: 'pencil' });
	            } else if (isCancellationState) {
	                items.push({ id: 'remove', title: t('common.remove'), icon: 'trash', disabled: deliveryActionBusy });
	            } else if (visualState.kind === 'send_failed') {
	                items.push({ id: 'retrySend', title: t(retryableFirstTurn ? 'session.pendingMessages.actions.sendAgain'
                        : 'session.pendingMessages.actions.retryDelivery'), icon: 'arrow-clockwise',
                        disabled: deliveryActionBusy || (retryableFirstTurn && !accountActorViewerScope),
                        ...(retryableFirstTurn ? { menuOnly: true } : {}) });
	                items.push({ id: 'remove', title: t('common.remove'), icon: 'trash', disabled: deliveryActionBusy });
	            } else if (hasDurableOutboxOperation) {
	                items.push({ id: 'remove', title: t('common.remove'), icon: 'trash', disabled: deliveryActionBusy });
	            } else if (isServerDeliveryInProgress) {
	                if (canSendAsNew && !isHostOnboarding) items.push({ id: 'sendAsNew', testID: `pendingMessages.sendAsNew:${message.id}`, title: t('session.pendingMessages.actions.sendAsNew'), icon: 'paper-plane', disabled: deliveryActionBusy });
	            } else if (isUncertainDelivery) {
	                items.push({ id: 'continueWaiting', testID: `pendingMessages.continueWaiting:${message.id}`, title: t('session.pendingMessages.actions.continueWaiting'), icon: 'clock', menuOnly: true });
	                items.push({ id: 'markDeliveryHandled', testID: `pendingMessages.markDeliveryHandled:${message.id}`, title: t('session.pendingMessages.actions.markHandled'), icon: 'checks', disabled: deliveryActionBusy });
	                items.push({ id: 'dismissDelivery', testID: `pendingMessages.dismissDelivery:${message.id}`, title: t('session.pendingMessages.actions.dismiss'), icon: 'archive', disabled: deliveryActionBusy });
	                if (canSendAsNew && !isHostOnboarding) items.push({ id: 'sendAsNew', testID: `pendingMessages.sendAsNew:${message.id}`, title: t('session.pendingMessages.actions.sendAsNew'), icon: 'paper-plane', disabled: deliveryActionBusy });
	            } else if (usesDeliveryResolutionActions) {
	                if (editMode === 'withdraw') items.push({ id: 'edit', title: t('session.pendingMessages.actions.edit'), icon: 'pencil' });
	                items.push({ id: 'markDeliveryHandled', title: t('session.pendingMessages.actions.markHandled'), icon: 'checks', disabled: deliveryActionBusy });
	                items.push({ id: 'remove', title: t('common.remove'), icon: 'trash', disabled: deliveryActionBusy });
                } else if (canUsePendingQueueActions) {
		                if (editMode) items.push({ id: 'edit', title: t('session.pendingMessages.actions.edit'), icon: 'pencil' });
		                items.push({ id: 'remove', title: t('common.remove'), icon: 'trash' });
                }
	            const forward: PendingRowAction[] = [];
	            if (canSteerNow && canUseDirectDeliveryActions) {
	                forward.push({ id: 'steerNow', title: t('session.pendingMessages.actions.steerNow'), icon: 'navigation-arrow' });
	            }
	            if (canUseDirectDeliveryActions && canDeliverByResume) {
	                forward.push({
	                    id: 'deliverAndResume',
	                    testID: `pendingMessages.menu.deliverAndResume:${message.id}`,
	                    title: t('session.pendingMessages.actions.deliverAndResume'),
	                    icon: 'paper-plane',
	                    disabled: deliveryActionBusy,
	                });
	            } else if (canUseDirectDeliveryActions && !deliversByResume) {
	                forward.push({
	                    id: 'sendNow',
	                    title: sendNowActionLabel,
	                    icon: 'paper-plane',
	                });
	            }
	            items.splice(forwardAt, 0, ...forward);
	            // Only its delivery can change: the approval's own "Send again" is the way to repeat it.
	            return presentation.approvalResult
	                ? items.filter(item => item.id !== 'edit' && item.id !== 'remove' && item.id !== 'sendAsNew') : items;
	        })();
	        const menuItems = toPendingRowMenuItems(rowActions, theme.colors.text.secondary);
	        const runRowAction = async (itemId: string, primaryModifier?: boolean) => {
            if (!presentation.canMutate) return;
            setOpenMenuKey(null);
            if (itemId === 'undoReaction' && reactionUndo) {
                const { target: { messageId, equalityToken }, scope: { serverId, accountId } } = reactionUndo;
                await runPendingDeliveryAction(message, async () => {
                    const outcome = await executeSessionMessageReactionAction({ serverId, accountId, sessionId: props.sessionId,
                        messageId, change: { operation: 'remove', equalityToken } });
                    reportMessageReactionMutationOutcome(messageId, outcome);
                });
                return;
            }
            if (itemId === 'copy') await copyPendingMessageText(message, writeClipboard, accountActorViewerScope);
            if (itemId === 'openDraft' && launchFailedDraftId) handleOpenLaunchDraft(launchFailedDraftId);
            if (itemId === 'edit') await handleEdit(message);
            if (itemId === 'remove') {
                if (usesDeliveryResolutionActions || retryableFirstTurn) {
                    await handleRemoveDelivery(message, primaryModifier);
        } else {
                    await handleRemove(message, primaryModifier);
        }
            }
            if (itemId === 'dismissDelivery') await handleDismissDelivery(message);
            if (itemId === 'sendAsNew') await handleSendAsNew(message);
            if (itemId === 'retrySend') await handleRetrySend(message);
            if (itemId === 'markDeliveryHandled') await handleMarkDeliveryHandled(message);
            if (itemId === 'interruptAndRun' && transientAction?.id === 'interrupt_and_run') {
                await handleInterruptAndRun(message, transientAction);
            }
            if (itemId === 'steerNow') await handleSteerNow(message);
            if (itemId === 'sendNow') await handleSendNow(message);
            if (itemId === 'deliverAndResume') await handleDeliverAndResume(message);
        };

        return (
            <DropdownMenu
                key={message.id}
                open={menuOpen}
                onOpenChange={(next) => {
                    setOpenMenuKey(next ? menuKey : null);
                    if (!next) {
                        setMenuPressAnchor((current) => current?.menuKey === menuKey ? null : current);
                    }
                }}
                items={menuItems}
                onSelect={(id, selection) => runRowAction(id, selection?.primaryModifier)}
                popoverAnchor={menuAnchor}
                placement="auto-vertical"
                gap={6}
                matchTriggerWidth={menuAnchor ? false : undefined}
                trigger={({ openMenu, closeMenu }) => (
                    <View
                        testID={`pendingMessages.row:${message.id}`}
                        style={[
                            styles.userMessageWrapper,
                            isHostFollowInput ? styles.hostInputContainer : quotedAnswer ? styles.quotedAnswerContainer : null,
                            hostStatusInline ? styles.hostInlineRow : null,
                            { paddingBottom: messageGapPx },
                            isWeb && (hoveredMessageId === message.id || menuOpen) ? styles.userMessageWrapperHovered : null,
                        ]}
                        {...(!isWeb ? { pointerEvents: 'box-none' as const } : null)}
                        {...(isWeb
                            ? {
                                onPointerEnter: () => setHoveredMessageId(message.id),
                                onPointerLeave: () => setHoveredMessageId((prev) => (prev === message.id ? null : prev)),
                            }
                            : null)}
                    >
                        {!quotedAnswer && (!isHostFollowInput || isHostOnboarding || isHostSentLocalId(message.localId)) && <SessionMessageAccountByline
                            messageId={message.id}
                            actor={message.accountActor}
                            viewerScope={accountActorViewerScope}
                            hasOtherNamedCollaborator={authorship.hasOtherNamedCollaborator && !isHostSentLocalId(message.localId)}
                            sentByAgent={presentation.sentByAgent}
                        />}
                        {presentation.returnedAnswer ? null : <MessageProvenanceAttribution message={pendingMessageAsUserText(message)} serverId={props.serverId} />}
                        {/* The bubble is the committed prompt's own surface (`UserMessageBubble`), not a
                            button: its message opens the menu and its "View more" toggles the clamp, side by
                            side, so the web never nests one <button> inside another. Full opacity, like the
                            committed bubble it becomes: a queued utterance that paints dimmer BRIGHTENS one
                            step at the crossover. The delivery state is carried by the status mark, not the ink. */}
                        {followInput || isHostFollowInput ? null : (
                            <PendingMessageMedia
                                part="pictures"
                                message={message}
                                sessionId={props.sessionId}
                                serverId={props.serverId}
                                workspacePath={props.workspacePath}
                                canOpenFiles={canOpenFiles}
                                canPreviewMedia={canPreviewMedia}
                            />
                        )}
                        <PendingUtteranceSurface
                            testID={`pendingMessages.bubble:${message.id}`}
                            isHostFollowInput={isHostFollowInput}
                            quote={quotedAnswer ? { message: pendingMessageAsUserText(message), answer: quotedAnswer,
                                sessionId: props.sessionId, serverId: props.serverId } : null}
                            hostStatusInline={hostStatusInline}
                            onLayout={messagePresentation === 'head' ? (event) => {
                                // The painted height of THIS utterance's bubble surface (padding included),
                                // carried to the committed row that replaces it
                                // (`recordPaintedUtteranceBubbleHeight`). HEAD only, and the head is never
                                // clamped: a backlog row is line-clamped (not the height its twin will have)
                                // and paints a "View more" toggle the committed row never has.
                                const bubbleHeightPx = event?.nativeEvent?.layout?.height;
                                const localId = typeof message.localId === 'string' ? message.localId : null;
                                if (localId === null || typeof bubbleHeightPx !== 'number' || !Number.isFinite(bubbleHeightPx)) return;
                                props.onPaintedUtteranceBubbleMeasured?.({ localId, bubbleHeightPx });
                            } : undefined}
                        >
                            <Pressable
                                disabled={!presentation.canMutate}
                                onPress={(event) => {
                                    if (menuOpen) {
                                        closeMenu();
                                        return;
                                    }
                                    const anchor = resolvePendingMessageMenuPressAnchor(event, menuHangsFromBubble);
                                    setMenuPressAnchor(anchor ? { menuKey, anchor } : null);
                                    openMenu();
                                }}
                                testID={`pendingMessages.message:${message.id}`}
                                accessibilityRole={presentation.canMutate ? 'button' : undefined}
                                accessibilityLabel={followInput ? t('session.pendingMessages.title') : text || t('session.pendingMessages.title')}
                                style={({ pressed }) => ([
                                    !isHostFollowInput && !quotedAnswer ? styles.userMessageBubbleBody : null,
                                    isCollapsible || !followInput && !isHostFollowInput && pendingMessageHasMedia(message) ? styles.userMessageBubbleBodyAboveToggle : null,
                                    { opacity: pressed ? motionTokens.press.opacitySubtle : 1 },
                                ])}
                            >
                                {followInput ? (
                                    <TranscriptFollowSourceNotice followInput={followInput}
                                        count={presentation.aggregate ? presentation.count : undefined}
                                        messageId={message.id} sessionId={props.sessionId} serverId={props.serverId} createdAt={message.createdAt} />
                                ) : isHostFollowInput ? (
                                    <PendingHostInputRow localId={message.localId} text={text}
                                        messageId={message.id} sessionId={props.sessionId} serverId={props.serverId} createdAt={message.createdAt} />
                                ) : referenceSource !== null ? (
                                    <PendingMessageMarkdown text={referenceSource} meta={readPendingMessageMeta(message)}
                                        sessionId={props.sessionId} serverId={props.serverId} textStyle={transcriptTextStyle} />
                                ) : isExpanded ? (
                                    <MarkdownView markdown={text} profile="user" textStyle={transcriptTextStyle} />
                                ) : (
                                    <Text
                                        numberOfLines={collapsedLines}
                                        {...{ dataSet: themeSurfaceDataSet('user-bubble', 'text', 'default') }}
                                        style={[styles.collapsedPlainText, transcriptTextStyle, { color: resolveTranscriptPaint(theme, 'user-bubble', 'text').foreground.color }, themeSurfaceStyles.surface({ surface: 'user-bubble', part: 'text', state: 'default' })]}
                                    >
                                        {text}
                                    </Text>
                                )}
                            </Pressable>
                            {isCollapsible ? (
                                <HappierPressable
                                    onPress={() => {
                                        toggleMessageExpanded(message.id);
                                    }}
                                    accessibilityRole="button"
                                    expanded={isExpanded}
                                    testID={`pendingMessages.viewMore:${message.id}`}
                                    style={({ pressed }) => ([
                                        styles.userMessageBubbleToggle,
                                        !followInput && !isHostFollowInput && pendingMessageHasMedia(message) ? styles.userMessageBubbleToggleAboveFiles : null,
                                        { opacity: pressed ? motionTokens.press.opacitySubtle : 1 },
                                    ])}
                                >
                                    <Text style={{ color: theme.colors.text.link, ...Typography.variant('meta', 'semiBold'),  }}>
                                        {isExpanded ? t('session.pendingMessages.actions.viewLess') : t('session.pendingMessages.actions.viewMore')}
                                    </Text>
                                </HappierPressable>
                            ) : null}
                            {followInput || isHostFollowInput ? null : (
                                <PendingMessageMedia
                                    part="files"
                                    message={message}
                                    sessionId={props.sessionId}
                                    serverId={props.serverId}
                                    workspacePath={props.workspacePath}
                                    canOpenFiles={canOpenFiles}
                                    canPreviewMedia={canPreviewMedia}
                                />
                            )}
                        </PendingUtteranceSurface>

                        <View style={[styles.pendingStatusRow, hostStatusInline ? styles.hostInlineStatusRow
                            : isHostFollowInput ? styles.hostStatusRow : null,
                            blockedDeliveryLabel ? styles.reasonRow : null]}>
                            {followInput ? <TranscriptFollowSourceAction followInput={followInput} serverId={props.serverId}
                                testID={`pendingMessages.followSourceOpen:${message.id}`} style={styles.hostSourceAction} /> : null}
                            {isWeb && presentation.canMutate ? (
                                // The committed message's reveal owner: a queued row's actions keep their
                                // band and fade in on hover or focus, like every transcript row; a delivery
                                // that needs the person keeps its recovery in view.
                                <RowActionRevealSlot
                                    testID={`pendingMessages.actionsOverlay:${message.id}`}
                                    revealed={hoveredMessageId === message.id || menuOpen || (!isHostOnboarding && (visualState.kind === 'send_failed' || launchFailedDraftId !== null || usesDeliveryResolutionActions || isUncertainDelivery))}
                                    style={styles.messageActionContainer}
                                >
                                    <PendingRowActionStrip
                                        actions={rowActions}
                                        message={message}
                                        writeClipboard={writeClipboard}
                                        viewerScope={accountActorViewerScope}
                                        onAction={runRowAction}
                                        afterCopy={paintsMessageActionRow && pendingMessages.length > 1 && !hasEffectPossibleDelivery && !isLaunchOwnedPendingMessage(message) ? (
                                            renderDragHandle({
                                                children: null,
                                                testID: `pendingMessages.reorder:${message.id}`,
                                                accessibilityLabel: t('common.reorder'),
                                            })
                                        ) : null}
                                    />
    	                            </RowActionRevealSlot>
                            ) : !isWeb && paintsMessageActionRow && presentation.canReorder ? (
                                <View style={styles.messageActionContainer}>
                                    {renderDragHandle({
                                        children: null,
                                        testID: `pendingMessages.reorder:${message.id}`,
                                        accessibilityLabel: t('common.reorder'),
                                    })}
                                </View>
                            ) : null}
                            {retryableFirstTurn && presentation.canMutate && accountActorViewerScope ? (
                                <HappierPressable
                                    testID={`pendingMessages.retrySend:${message.id}`}
                                    accessibilityRole="button"
                                    disabled={deliveryActionBusy}
                                    onPress={() => void runRowAction('retrySend')}
                                >
                                    <Text style={{ color: theme.colors.text.link, ...Typography.variant('meta', 'semiBold') }}>
                                        {t('session.pendingMessages.actions.sendAgain')}
                                    </Text>
                                </HappierPressable>
                            ) : null}
                            {/* The status reads at the row's edge; actions reveal to its left (owner 11-15). */}
                            {isHostOnboarding ? null : <View
                                testID={`pendingMessages.pendingAffordance:${message.id}`}
                                accessible
                                accessibilityLabel={deliveryStateAccessibilityLabel}
                                {...(!isWeb ? { pointerEvents: 'none' as const } : null)}
                                style={[
                                    styles.pendingAffordanceChip,
                                    blockedDeliveryLabel ? styles.reasonChip : null,
                                    isWeb ? { pointerEvents: 'none' as const } : null,
                                ]}
                            >
                                <View style={styles.pendingAffordanceMark}>
                                    {visualState.showSpinner ? (
                                        <ActivitySpinner
                                            testID={`pendingMessages.${visualState.kind}Indicator:${message.id}`}
                                            // The spinner takes the status icon's place at the icon's size, so a
                                            // working state keeps the label's height instead of growing over the bubble.
                                            size={iconMatchedSpinnerSize(PENDING_AFFORDANCE_ICON_SIZE_PX)}
                                            color={theme.colors.text.secondary}
                                        />
                                    ) : (
                                        <Icon name={visualState.iconName} size={PENDING_AFFORDANCE_ICON_SIZE_PX} color={theme.colors.text.secondary} />
                                    )}
                                </View>
                                {/* One text, so the reason follows its state and wraps with it. */}
                                <Text style={[styles.pendingAffordanceText, { color: theme.colors.text.secondary }]}>
                                    {deliveryStateLabel && <Text testID={`pendingMessages.pendingAffordanceLabel:${message.id}`}>{deliveryStateLabel}</Text>}
                                    {blockedDeliveryLabel ? <>
                                        {deliveryStateLabel ? ' · ' : null}
                                        <Text testID={blockedDeliveryTestID}>{blockedDeliveryLabel}</Text>
                                    </> : null}
                                </Text>
                            </View>}
                        </View>
                    </View>
                )}
            />
        );
    }, [
        accountActorViewerScope,
        writeClipboard,
        authorship.hasOtherNamedCollaborator,
        canOpenFiles,
        canPreviewMedia,
        props.workspacePath,
        canSteerNow,
        discardedCount,
        pendingPresentation,
        lastShownPendingIndex,
        props.onPaintedUtteranceBubbleMeasured,
        hoveredMessageId,
        collapseThresholdChars,
        collapsedLines,
        expandedMessageIds,
        handleEdit,
        handleInterruptAndRun,
        handleMarkDeliveryHandled,
        handleRemove,
        handleRemoveDelivery,
        handleRetrySend,
        handleDismissDelivery,
        handleSendAsNew,
        handleSendNow,
        handleSteerNow,
        handleDeliverAndResume,
        canDeliverByResume,
        deliversByResume,
        hasProviderDeliveryInFlight,
        blockedPendingExcerpt,
        isWeb,
        materializingLocalIds,
        machineAccessRemoved,
        menuPressAnchor,
        menuHangsFromBubble,
        openMenuKey,
        pendingQueueDeliveryTiming,
        phone,
        pendingQueueForegroundState,
        pendingQueueRuntimeActivity,
        pendingQueueRuntimeReachable,
        pendingInputInterruptAndRun.busy,
        pendingInputServerWireMode,
        pendingMessages.length,
        visiblePendingMessageIds,
        sendNowActionLabel,
        session,
        props.sessionId,
        runPendingDeliveryAction,
        theme.colors.border.default,
        theme.colors.surface.base,
        theme.colors.text.link,
        theme.colors.text.secondary,
        theme.colors.message.user.foreground,
        toggleMessageExpanded,
    ]);

    const renderDiscardedMessage = React.useCallback((message: DiscardedPendingMessage, index: number, all: readonly DiscardedPendingMessage[]) => {
        const isLastDiscarded = index === all.length - 1;
        const admissionFailure = getSessionInputFailureLabelKey({ code: message.discardedReason });
        const outcomeLabel = message.pendingFailure
            ? resolvePendingDeliveryFailureMessage(message.pendingFailure)
            : t(admissionFailure ?? 'session.pendingMessages.discarded.label');
        const text = getPendingText(message, accountActorViewerScope).trim();
        const { isHostInput: isHostFollowInput, followInput, returnedAnswer, quotedAnswer, sentByAgent } = resolvePendingMessageContentPresentation(message);
        const menuKey = `discarded:${message.id}`;
        const menuOpen = openMenuKey === menuKey;
        const menuAnchor = menuPressAnchor?.menuKey === menuKey ? menuPressAnchor.anchor : undefined;
        const isArchivedUncertainty = message.discardedReason === 'dismissed_uncertain'
            || message.discardedReason === 'resent_as_new';
        const canEdit = !isArchivedUncertainty && !isHostFollowInput && !followInput && !returnedAnswer
            && message.pendingDecryption?.kind !== 'loading' && !message.pendingDecryptFailure
            && resolvePendingMessageEditMode(message, accountActorViewerScope) !== null;
        // Under a "Not sent" title, a cause the Session's transcript already says is not repeated on the row.
        const causeSaidBySession = all.every(isRetainedSendFailure)
            && admissionFailure !== null && session?.lastRuntimeIssue?.code === message.discardedReason;

        const menuItems: DropdownMenuItem[] = [
            ...(text ? [{
                id: 'copy',
                testID: `pendingMessages.discarded.menu.copy:${message.id}`,
                title: t('common.copy'),
                icon: <Icon name="copy" size={16} color={theme.colors.text.secondary} />,
            } as const] : []),
            ...(!isArchivedUncertainty ? [
                { id: 'requeue', title: t('session.pendingMessages.actions.requeue'), icon: <Icon name="arrow-elbow-up-left" size={16} color={theme.colors.text.secondary} /> },
                ...(canEdit ? [{ id: 'edit', title: t('session.pendingMessages.actions.edit'), icon: <Icon name="pencil" size={16} color={theme.colors.text.secondary} /> }] : []),
                // Remove stays last, as on a queued row.
                { id: 'remove', title: t('common.remove'), icon: <Icon name="trash" size={16} color={theme.colors.text.secondary} /> },
            ] : []),
        ];

        return (
            <DropdownMenu
                key={`discarded-${message.id}`}
                open={menuOpen}
                onOpenChange={(next) => {
                    setOpenMenuKey(next ? menuKey : null);
                    if (!next) {
                        setMenuPressAnchor((current) => current?.menuKey === menuKey ? null : current);
                    }
                }}
                items={menuItems}
                onSelect={async (itemId, selection) => {
                    setOpenMenuKey(null);
                    if (itemId === 'copy') await copyPendingMessageText(message, writeClipboard, accountActorViewerScope);
                    if (itemId === 'requeue') await handleRequeueDiscarded(message.id);
                    if (itemId === 'edit') await handleEdit(message);
                    if (itemId === 'remove') await handleRemoveDiscarded(message.id, selection?.primaryModifier);
                }}
                popoverAnchor={menuAnchor}
                placement="auto-vertical"
                gap={6}
                matchTriggerWidth={menuAnchor ? false : undefined}
                trigger={({ openMenu, closeMenu }) => (
                    <View
                        testID={`pendingMessages.discarded.row:${message.id}`}
                        style={[
                            styles.userMessageWrapper,
                            isHostFollowInput ? styles.hostInputContainer : quotedAnswer ? styles.quotedAnswerContainer : null,
                            // Same rule the estimate models: no trailing gap under the last row.
                            { paddingBottom: resolvePendingMessageGapPx({ isLastInScrollContent: isLastDiscarded }) },
                            // A discarded prompt dims through its bubble (`UserMessageBubble discarded`); a notice or a quoted answer has no bubble.
                            isHostFollowInput || quotedAnswer ? { opacity: 0.85 } : null,
                        ]}
                        {...(!isWeb ? { pointerEvents: 'box-none' as const } : null)}
                        {...(isWeb
                            ? {
                                onPointerEnter: () => setHoveredMessageId(message.id),
                                onPointerLeave: () => setHoveredMessageId((prev) => (prev === message.id ? null : prev)),
                            }
                            : null)}
                    >
                        {!quotedAnswer && (!isHostFollowInput || isHostSentLocalId(message.localId)) && <SessionMessageAccountByline
                            messageId={message.id}
                            actor={message.accountActor}
                            viewerScope={accountActorViewerScope}
                            hasOtherNamedCollaborator={authorship.hasOtherNamedCollaborator && !isHostSentLocalId(message.localId)}
                            sentByAgent={sentByAgent}
                        />}
                        {returnedAnswer ? null : <MessageProvenanceAttribution message={pendingMessageAsUserText(message)} serverId={props.serverId} />}
                        {followInput || isHostFollowInput ? null : (
                            <PendingMessageMedia
                                part="pictures"
                                message={message}
                                sessionId={props.sessionId}
                                serverId={props.serverId}
                                workspacePath={props.workspacePath}
                                canOpenFiles={canOpenFiles}
                                canPreviewMedia={canPreviewMedia}
                            />
                        )}
                        <PendingUtteranceSurface isHostFollowInput={isHostFollowInput} discarded
                            quote={quotedAnswer ? { message: pendingMessageAsUserText(message), answer: quotedAnswer,
                                sessionId: props.sessionId, serverId: props.serverId } : null}>
                        <Pressable
                            onPress={(event) => {
                                if (menuOpen) {
                                    closeMenu();
                                    return;
                                }
                                const anchor = resolvePendingMessageMenuPressAnchor(event, menuHangsFromBubble);
                                setMenuPressAnchor(anchor ? { menuKey, anchor } : null);
                                openMenu();
                            }}
                            testID={`pendingMessages.discarded.message:${message.id}`}
                            accessibilityRole="button"
                            accessibilityLabel={followInput ? outcomeLabel : [text, outcomeLabel].filter(Boolean).join(' ')}
                            style={({ pressed }) => ([
                                !isHostFollowInput && !quotedAnswer ? styles.userMessageBubbleBody : null,
                                !followInput && !isHostFollowInput && pendingMessageHasMedia(message) ? styles.userMessageBubbleBodyAboveToggle : null,
                                { opacity: pressed ? motionTokens.press.opacity : 1 },
                            ])}
                        >
                            {followInput ? <TranscriptFollowSourceNotice followInput={followInput}
                                messageId={message.id} sessionId={props.sessionId} serverId={props.serverId} createdAt={message.createdAt} />
                                : isHostFollowInput ? <PendingHostInputRow localId={message.localId} text={text}
                                messageId={message.id} sessionId={props.sessionId} serverId={props.serverId} createdAt={message.createdAt} /> : <Text numberOfLines={collapsedLines} style={{ color: theme.colors.text.primary, ...Typography.default() }}>
                                {text}
                            </Text>}
                            {!causeSaidBySession ? <Text style={[
                                { marginTop: theme.space.s6, color: theme.colors.text.secondary, ...Typography.variant('meta', 'semiBold') },
                                isHostFollowInput ? styles.hostDiscardedLabel : null,
                            ]}>
                                {outcomeLabel}
                            </Text> : null}
                        </Pressable>
                        {followInput || isHostFollowInput ? null : (
                            <PendingMessageMedia
                                part="files"
                                message={message}
                                sessionId={props.sessionId}
                                serverId={props.serverId}
                                workspacePath={props.workspacePath}
                                canOpenFiles={canOpenFiles}
                                canPreviewMedia={canPreviewMedia}
                            />
                        )}
                        </PendingUtteranceSurface>

                        {isWeb && (!isArchivedUncertainty || Boolean(text)) ? (
                            <View
                                testID={`pendingMessages.discarded.actionsOverlay:${message.id}`}
                                pointerEvents="auto"
                                style={styles.messageActionContainer}
                            >
                                {text ? (
                                    <PendingMessageCopyAction
                                        writeClipboard={writeClipboard}
                                        viewerScope={accountActorViewerScope}
                                        testID={`pendingMessages.discarded.copy:${message.id}`}
                                        message={message}
                                    />
                                ) : null}
                                {!isArchivedUncertainty ? (
                                    <>
                                        <IconAction
                                            testID={`pendingMessages.discarded.requeue:${message.id}`}
                                            accessibilityLabel={t('session.pendingMessages.actions.requeue')}
                                            icon="arrow-elbow-up-left"
                                            onPress={() => handleRequeueDiscarded(message.id)}
                                        />
                                        {canEdit ? (
                                            <IconAction
                                                testID={`pendingMessages.discarded.edit:${message.id}`}
                                                accessibilityLabel={t('session.pendingMessages.actions.edit')}
                                                icon="pencil"
                                                onPress={() => handleEdit(message)}
                                            />
                                        ) : null}
                                        <IconAction
                                            testID={`pendingMessages.discarded.remove:${message.id}`}
                                            accessibilityLabel={t('common.remove')}
                                            icon="trash"
                                            onPress={(event) => handleRemoveDiscarded(message.id, isPrimaryModifierWebMouseEvent(event))}
                                        />
                                    </>
                                ) : null}
                            </View>
                        ) : null}
                    </View>
                )}
            />
        );
    }, [
        accountActorViewerScope,
        writeClipboard,
        authorship.hasOtherNamedCollaborator,
        canOpenFiles,
        canPreviewMedia,
        props.workspacePath,
        collapsedLines,
        hoveredMessageId,
        handleEdit,
        handleRequeueDiscarded,
        handleRemoveDiscarded,
        isWeb,
        menuPressAnchor,
        menuHangsFromBubble,
        openMenuKey,
        session?.lastRuntimeIssue?.code,
        theme.colors.input.background,
        theme.colors.text.primary,
        theme.colors.text.secondary,
    ]);

    const displayedDiscarded = React.useMemo(() => {
        return discardedMessages.slice().sort((a, b) => a.discardedAt - b.discardedAt);
    }, [discardedMessages]);

    const scrollEdge = useScrollEdgeFades({
        enabledEdges: { top: true, bottom: true },
        overflowThreshold: 2,
        edgeThreshold: 2,
    });

    // Read at render time: the module-scope stylesheet below evaluates once, so a
    // baked-in `layout.maxWidth` would freeze the user's content-width preference.
    const contentMaxWidthStyle = useLayoutMaxWidthStyle();
    const messageContentStyle = React.useMemo(
        () => [styles.messageContent, contentMaxWidthStyle],
        [contentMaxWidthStyle],
    );
    const constrainedRowStyle = React.useMemo(
        () => [styles.constrainedRow, contentMaxWidthStyle],
        [contentMaxWidthStyle],
    );

    if (pendingCount <= 0 && discardedCount <= 0) return null;

    const measuredScrollContentHeightPx =
        typeof scrollContentHeightPx === 'number' && Number.isFinite(scrollContentHeightPx) && scrollContentHeightPx > 0
            ? Math.trunc(scrollContentHeightPx)
            : 0;
    // A host line is sized from its own anatomy, never from a message bubble's floor: the floor left an empty band
    // under a lone approval result (about 84 px from the line to the composer's status line).
    const estimatedPendingContentHeightPx = pendingPresentation.shownRows.some(row => row.isHostInput)
        ? PENDING_QUEUE_SCROLL_PADDING_TOP_PX + pendingPresentation.shownRows.reduce((height, row) => height
            + (row.isHostInput ? (hostStatusReadsInline(row, phone) ? estimatePendingFollowNoticeBodyHeightPx(row.needsYou)
                : estimatePendingFollowNoticeHeightPx(row, isWeb, pendingCount > 1))
                + resolvePendingMessageGapPx({ isLastInScrollContent: row.index === lastShownPendingIndex && discardedCount === 0 })
                : reorderEstimatedRowHeightPx), 0)
        : pendingPresentation.shownRows.length * reorderEstimatedRowHeightPx;
    const effectiveScrollContentHeightPx = Math.max(
        measuredScrollContentHeightPx,
        estimatedPendingContentHeightPx,
    );
    // The block's painted bound for this presentation. One owner, shared with the size estimate.
    // The queue scrolls inside its compact bound under the edge fades; its titled header (0.2's
    // separation, owner 11-10) expands a queue that overflows that bound and collapses it back.
    const collapsedMaxHeight = resolvePendingQueueScrollMaxHeightPx({
        pendingCount: pendingPresentation.shownRows.length,
        discardedCount,
        queueMaxHeightPx: maxHeightPx,
        lineHeightPx: transcriptTextStyle.lineHeight,
        headActionBandPx: pendingPresentation.shownRows[0]
            ? resolvePendingMessageActionBandPx(pendingPresentation.shownRows[0], isWeb, pendingMessages.length) : 0,
    });
    const canExpandPendingQueue = pendingCount > 0 && effectiveScrollContentHeightPx > collapsedMaxHeight;
    const isQueueExpanded = canExpandPendingQueue && isPendingQueueExpanded;
    const maxHeight = isQueueExpanded ? Math.max(expandedMaxHeightPx, collapsedMaxHeight) : collapsedMaxHeight;
    // The section counts what it holds: the queue may continue in another section further down.
    const retainedFailureOnly = displayedDiscarded.length > 0 && displayedDiscarded.every(isRetainedSendFailure);
    const retainedTitle = retainedFailureOnly ? t('session.pendingMessages.discarded.failedTitle') : t('session.pendingMessages.discarded.title');
    const headerLabel = visiblePendingMessageIds.size > 0
        ? `${t('session.pendingMessages.title')} (${visiblePendingMessageIds.size})`
        : retainedTitle;
    // A lone queued row right under the head already says it is queued: the counted head would say it twice
    // (design ruling 2026-11-25). The inset keeps its height, so the block and its size estimate do not change.
    const headStatedByRow = visiblePendingMessageIds.size === 1 && discardedCount === 0
        && !canExpandPendingQueue && !showNonSteerableNotice;
    const clampedViewportHeightPx = effectiveScrollContentHeightPx > 0
        ? Math.max(1, Math.min(effectiveScrollContentHeightPx, maxHeight))
        : undefined;

    return (
        <View testID="pendingMessages.block" style={styles.messageContainer} renderToHardwareTextureAndroid={true}>
            <View style={messageContentStyle}>
                <View style={styles.userMessageContainer}>
                    <View style={constrainedRowStyle}>
                        {/* The header sits in the queue's top inset, so the send crossover keeps its geometry. */}
                        <View style={styles.queueTopInset}>
                            {headStatedByRow ? null : <TranscriptSeparatorRow
                                iconName="clock"
                                title={headerLabel}
                                titleTestID="pendingMessages.headerLabel"
                                chipTestID={canExpandPendingQueue ? 'pendingMessages.headerToggle' : undefined}
                                onPress={canExpandPendingQueue ? () => setIsPendingQueueExpanded(value => !value) : undefined}
                                accessibilityLabel={canExpandPendingQueue
                                    ? `${headerLabel}, ${isQueueExpanded ? t('session.pendingMessages.actions.viewLess') : t('session.pendingMessages.actions.viewMore')}`
                                    : headerLabel}
                                rightAccessory={canExpandPendingQueue ? (
                                    <Icon name={isQueueExpanded ? 'caret-down' : 'caret-up'} size={14} color={theme.colors.text.secondary} />
                                ) : null}
                                padding="none"
                                chipChrome="minimal"
                            />}
                        </View>

                        {showNonSteerableNotice ? (
                            <View
                                testID="pendingMessages.nonSteerableNotice"
                                style={[
                                    styles.nonSteerableNotice,
                                    {
                                        backgroundColor: theme.colors.surface.base,
                                        borderColor: theme.colors.border.default,
                                    },
                                ]}
                            >
                                <Icon name="pause-circle" size={14} color={theme.colors.text.secondary} />
                                <Text
                                    testID={steerBlockedByTerminalDraft ? 'pendingMessages.steerBlockedTerminalDraftNotice' : undefined}
                                    style={[styles.nonSteerableNoticeText, { color: theme.colors.text.secondary }]}
                                >
                                    {steerBlockedByTerminalDraft
                                        ? t('session.pendingMessages.steerBlockedTerminalDraftNotice')
                                        : t('session.pendingMessages.nonSteerableNotice')}
                                </Text>
                                {showTerminalComposerClearAction ? (
                                    <Pressable
                                        testID="pendingMessages.clearTerminalComposer"
                                        accessibilityRole="button"
                                        accessibilityLabel={t('session.pendingMessages.clearComposer.action')}
                                        disabled={terminalComposerClear.busy}
                                        onPress={() => {
                                            void terminalComposerClear.clearTerminalComposer({
                                                expectedStateAtMs: capabilities?.inFlightSteerStateAt,
                                            });
                                        }}
                                        style={({ pressed }) => ([
                                            styles.clearComposerButton,
                                            {
                                                backgroundColor: pressed ? theme.colors.surface.pressedOverlay : theme.colors.surface.base,
                                                borderColor: theme.colors.border.default,
                                                opacity: terminalComposerClear.busy ? 0.6 : 1,
                                            },
                                        ])}
                                    >
                                        {terminalComposerClear.busy ? (
                                            <ActivitySpinner
                                                testID="pendingMessages.clearTerminalComposer.busy"
                                                size="small"
                                                color={theme.colors.text.secondary}
                                            />
                                        ) : (
                                            <Icon name="x-circle" size={14} color={theme.colors.state.danger.foreground} />
                                        )}
                                        <Text style={[styles.clearComposerButtonText, { color: theme.colors.state.danger.textForeground }]}>
                                            {terminalComposerClear.busy
                                                ? t('session.pendingMessages.clearComposer.clearing')
                                                : t('session.pendingMessages.clearComposer.action')}
                                        </Text>
                                    </Pressable>
                                ) : null}
                            </View>
                        ) : null}

                        {sessionManagedRun && visiblePendingMessageIds.has(sessionManagedRun.rowId) ? (
                            <View style={styles.managedRunSlot}>
                                <ManagedRunTranscriptSurface presentation={sessionManagedRun} phone={phone} />
                            </View>
                        ) : null}

                        <View style={{ position: 'relative' }}>
                            <PendingMessagesDragReorderList
                                scope={accountActorViewerScope}
                                sessionId={props.sessionId}
                                recipient={props.recipient ?? null}
                                messages={pendingMessages}
                                presentation={pendingPresentation}
                                scroll={{
                                    style: { height: clampedViewportHeightPx, maxHeight, marginTop: 0 },
                                    // The last row's action targets can reach under the bound without creating more queue.
                                    showsVerticalScrollIndicator: effectiveScrollContentHeightPx > maxHeight,
                                    contentContainerStyle: { paddingTop: theme.space.s6, paddingBottom: 0 },
                                    estimatedItemSize: reorderEstimatedRowHeightPx,
                                    drawDistance: maxHeight,
                                    onLayout: scrollEdge.onViewportLayout,
                                    onScroll: scrollEdge.onScroll,
                                    onContentSizeChange: (w, h) => {
                                        setScrollContentHeightPx(h);
                                        scrollEdge.onContentSizeChange(w, h);
                                    },
                                }}
                                renderItem={renderMessage}
                                footer={displayedDiscarded.length > 0 ? (
                                    <View style={{ marginTop: theme.space.s4 }}>
                                        {/* With no queued row above, the header already says it: the title is said once. */}
                                        {headerLabel !== retainedTitle ? <Text style={[styles.discardedTitle, { color: theme.colors.text.secondary }]}>
                                            {retainedTitle}
                                        </Text> : null}
                                        {!retainedFailureOnly && <Text style={[styles.discardedSubtitle, { color: theme.colors.text.secondary }]}>
                                            {t('session.pendingMessages.discarded.subtitle')}
                                        </Text>}
                                        <View style={{ marginTop: theme.space.s10 }}>
                                            {displayedDiscarded.map(renderDiscardedMessage)}
                                        </View>
                                    </View>
                                ) : undefined}
                            />

                            <ScrollEdgeFades
                                color={theme.colors.surface.base}
                                edges={{ top: scrollEdge.visibility.top, bottom: scrollEdge.visibility.bottom }}
                            />
                            <ScrollEdgeIndicators
                                color={theme.colors.text.secondary}
                                edges={{ top: scrollEdge.visibility.top, bottom: scrollEdge.visibility.bottom }}
                            />
                        </View>
                    </View>
                </View>
            </View>
        </View>
    );
}

const PendingMessageCopyAction = React.memo(function PendingMessageCopyAction(props: {
    message: PendingMessage | DiscardedPendingMessage;
    writeClipboard: (text: string) => Promise<boolean>;
    viewerScope: ServerAccountScope | null;
    testID: string;
}) {
    const { markCopied, isCopied } = useHappierCopyFeedback();
    const copied = isCopied();
    const handlePress = React.useCallback(async () => {
        if (await copyPendingMessageText(props.message, props.writeClipboard, props.viewerScope)) {
            markCopied();
        }
    }, [markCopied, props.message, props.viewerScope, props.writeClipboard]);

    return (
        <IconAction
            testID={props.testID}
            accessibilityLabel={t('common.copy')}
            icon={copied ? 'check' : 'copy'}
            onPress={handlePress}
        />
    );
});

/** One action a queued row offers, in the order its menu and its inline actions both read. */
type PendingRowAction = Readonly<{
    id: string;
    title: string;
    icon: IconName;
    /** The menu entry's own test id, where it has one. */
    testID?: string;
    disabled?: boolean;
    /** A menu answer that only closes the menu (Continue waiting) has nothing to do as an inline action. */
    menuOnly?: true;
}>;

function toPendingRowMenuItems(actions: readonly PendingRowAction[], iconColor: string): DropdownMenuItem[] {
    return actions.map((action) => ({
        id: action.id,
        ...(action.testID ? { testID: action.testID } : null),
        title: action.title,
        icon: <Icon name={action.icon} size={16} color={iconColor} />,
        ...(action.disabled !== undefined ? { disabled: action.disabled } : null),
    }));
}

/** A queued row's inline actions: its menu's actions in the menu's order, every glyph in ink at rest. */
function PendingRowActionStrip(props: Readonly<{
    actions: readonly PendingRowAction[];
    message: PendingMessage;
    writeClipboard: (text: string) => Promise<boolean>;
    viewerScope: ServerAccountScope | null;
    onAction: (id: string, primaryModifier?: boolean) => void | Promise<void>;
    /** Drawn right after Copy (the reorder handle), or first when there is no Copy. */
    afterCopy?: React.ReactNode;
}>) {
    const copyFirst = props.actions[0]?.id === 'copy';
    return (
        <>
            {copyFirst ? (
                <PendingMessageCopyAction
                    writeClipboard={props.writeClipboard}
                    viewerScope={props.viewerScope}
                    testID={`pendingMessages.copy:${props.message.id}`}
                    message={props.message}
                />
            ) : null}
            {props.afterCopy}
            {(copyFirst ? props.actions.slice(1) : props.actions).filter((action) => !action.menuOnly).map((action) => (
                <IconAction
                    key={action.id}
                    testID={`pendingMessages.${action.id}:${props.message.id}`}
                    accessibilityLabel={action.title}
                    icon={action.icon}
                    onPress={(event) => void props.onAction(action.id, isPrimaryModifierWebMouseEvent(event))}
                    disabled={action.disabled}
                />
            ))}
        </>
    );
}

/**
 * A queued row's icon action: the shared icon-only button at the band's drawn 18 px, quiet like the committed
 * row's actions. Its hit area takes half of each real gap (MESSAGE_ACTION_HIT_REACH), which with the band's
 * gap and margin reaches the 24 px pointer floor on both axes, and further under a finger only into free space.
 */
function IconAction(props: {
    icon: IconName;
    onPress: (event?: unknown) => void;
    accessibilityLabel: string;
    testID?: string;
    disabled?: boolean;
}) {
    const { theme } = useUnistyles();
    // Every glyph reads in ink at rest, Remove included: the row's order, not its colour, keeps it last.
    const tint = theme.colors.text.secondary;
    return (
        <IconButton
            testID={props.testID}
            onPress={props.onPress}
            disabled={props.disabled === true}
            accessibilityLabel={props.accessibilityLabel}
            tooltip={props.accessibilityLabel}
            variant="plain"
            size={MESSAGE_ACTION_SIZE_PX}
            iconSize={MESSAGE_ACTION_GLYPH_PX}
            interactiveTargetEdgesPx={{
                leading: MESSAGE_ACTION_HIT_REACH.left,
                trailing: MESSAGE_ACTION_HIT_REACH.right,
                top: MESSAGE_ACTION_HIT_REACH.top,
                bottom: MESSAGE_ACTION_HIT_REACH.bottom,
            }}
            icon={<Icon name={props.icon} size={MESSAGE_ACTION_GLYPH_PX} color={tint} />}
        />
    );
}

/**
 * A queued or discarded prompt's surface: the committed prompt's own bubble (paint, padding, radius, rim and
 * discarded state), so queue→commit changes nothing but the status. Its parts own the padding so the message's
 * press target fills the bubble. A host notice has no bubble and stays a plain event row.
 */
/**
 * A host line without a source to open says its delivery state at its own end, on the line it describes. A phone has
 * no room beside the line: there the status reads under it, at the queue's edge, as a notice's does. So does a
 * blocked reason, which may wrap.
 */
function hostStatusReadsInline(
    row: Pick<PendingMessagePresentation, 'isHostInput' | 'followInput' | 'hostOnboarding' | 'statesBlockedReason'>,
    phone: boolean,
): boolean {
    return row.isHostInput && !row.followInput && !row.hostOnboarding && !row.statesBlockedReason && !phone;
}

function PendingUtteranceSurface(props: Readonly<{
    isHostFollowInput: boolean;
    /** Another Session's answer, in the committed quote it becomes instead of the person's bubble. */
    quote?: Omit<React.ComponentProps<typeof ReturnedAnswerQuote>, 'children'> | null;
    /** A host line whose status reads at its end: the line takes the row's width up to it. */
    hostStatusInline?: boolean;
    discarded?: boolean;
    onLayout?: React.ComponentProps<typeof UserMessageBubble>['onLayout'];
    testID?: string;
    children: React.ReactNode;
}>) {
    if (props.quote) return <ReturnedAnswerQuote {...props.quote}>{props.children}</ReturnedAnswerQuote>;
    if (props.isHostFollowInput) return (
        <View onLayout={props.onLayout} testID={props.testID} style={props.hostStatusInline ? styles.hostInlineLine : null}>{props.children}</View>
    );
    // The bubble hugs its own words: a status line under it that runs longer (a blocked reason) widens the
    // row's aligner, not the bubble.
    return (
        <View style={styles.pendingBubbleHug}>
            <UserMessageBubble padding="parts" discarded={props.discarded} onLayout={props.onLayout} testID={props.testID}>
                {props.children}
            </UserMessageBubble>
        </View>
    );
}

const styles = StyleSheet.create((theme) => ({
    pendingBubbleHug: {
        alignSelf: 'flex-end',
        maxWidth: '100%',
    },
    messageContainer: {
        flexDirection: 'row',
        justifyContent: 'center',
    },
    messageContent: {
        flexDirection: 'column',
        flexGrow: 1,
        flexBasis: 0,
    },
    constrainedRow: {
        width: '100%',
    },
    userMessageContainer: {
        maxWidth: '100%',
        flexDirection: 'column',
        alignItems: 'flex-end',
        justifyContent: 'flex-end',
        paddingHorizontal: QUEUE_GUTTER_PX,
    },
    queueTopInset: {
        height: PENDING_QUEUE_TOP_INSET_PX,
        justifyContent: 'center',
    },
    // The run takes the scroll box's top padding above it and leaves the row gap to the message it waits for
    // (machine-pick-1204 group G: previous reply → run 22, run → message 8).
    managedRunSlot: {
        marginTop: PENDING_QUEUE_SCROLL_PADDING_TOP_PX,
        marginBottom: PENDING_QUEUE_MESSAGE_GAP_PX - PENDING_QUEUE_SCROLL_PADDING_TOP_PX,
    },
    pendingAffordanceRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    // On the first line's middle, also when the reason under it wraps.
    pendingAffordanceMark: {
        height: Typography.variant('meta').lineHeight,
        justifyContent: 'center',
    },
    pendingAffordanceText: {
        ...Typography.variant('meta'),
        flexShrink: 1,
        minWidth: 0,
    },
    // The delivery status reads under the bubble, on the band the committed row keeps for its actions (lab
    // B1): the status first, the revealed actions after it. A state is one line, so a state swap
    // (icon, spinner, label) never moves the row; only a blocked reason may take more.
    pendingStatusRow: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-end',
        maxWidth: '100%',
        gap: theme.space.s8,
    },
    // Where the row is narrow the reason wraps, and the actions drop below it when both don't fit.
    reasonRow: { flexWrap: 'wrap-reverse', justifyContent: 'flex-end' },
    reasonChip: { alignItems: 'flex-start', maxWidth: '100%' },
    // A notice carries the transcript's row rhythm as space below it; its delivery mark reads as that row's
    // own caption, not as the heading of the next one.
    // It starts under the notice's own words (past its glyph column); its status reads at the queue's edge.
    hostStatusRow: {
        marginTop: -resolvePendingFollowNoticePullUpPx(theme.space),
        alignSelf: 'stretch',
        justifyContent: 'flex-end',
        marginLeft: EVENT_ICON_CONTAINER_SIZE + theme.space.s10,
    },
    // A host line with no source to open carries its status at its own end, on the line it describes (a quiet
    // "Approved · List machines … Queued"), its words wrapping before it.
    hostInlineRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    hostInlineLine: {
        flex: 1,
        minWidth: 0,
    },
    hostInlineStatusRow: {
        alignSelf: 'flex-start',
        flexShrink: 0,
        height: Typography.variant('label').lineHeight,
        marginLeft: theme.space.s8,
    },
    // The action is a text button: its label, not its box, starts on the notice's words, so it takes the
    // button's own inset back; the status takes the remaining width at the row's edge.
    hostSourceAction: {
        marginLeft: -theme.space.s10,
        marginRight: 'auto',
    },
    pendingAffordanceChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space.s4,
        flexShrink: 1,
        minWidth: 0,
    },
    nonSteerableNotice: {
        marginTop: 8,
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: 8,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    nonSteerableNoticeText: {
        flexShrink: 1,
        ...Typography.variant('meta'),
    },
    clearComposerButton: {
        marginLeft: 'auto',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    clearComposerButtonText: {
        ...Typography.variant('meta', 'semiBold'),
    },
    // The queued prompt's aligner: the committed row's silhouette (`userMessageBubbleAlignerStyle`), resolved
    // against the same reading column, so the crossover keeps its width. A notice stretches (hostInputContainer).
    userMessageWrapper: {
        ...userMessageBubbleAlignerStyle,
        position: 'relative',
        paddingBottom: MESSAGE_ROW_PADDING_BOTTOM_PX,
    },
    userMessageWrapperHovered: {
        zIndex: 60,
    },
    // A host notice reads on the transcript column's own edge, like the committed notice it becomes; only
    // the person's bubbles sit inside the queue's gutter.
    hostInputContainer: {
        alignSelf: 'stretch',
        maxWidth: '100%',
        marginLeft: -QUEUE_GUTTER_PX,
    },
    // A quoted answer fills the row like its committed twin, inside the gutter: the scrolling queue clips past it.
    quotedAnswerContainer: {
        alignSelf: 'stretch',
        maxWidth: '100%',
    },
    // The notice row reaches back over the queue's gutter (it carries the column's own margin), so its
    // plain label would start at the clip edge of the scrolling queue; it takes the gutter back.
    hostDiscardedLabel: {
        marginLeft: QUEUE_GUTTER_PX,
    },
    // The message is a web <button> that fills the bubble: it carries the bubble's content padding, and its
    // text reads from the bubble's leading edge, like the committed prompt.
    userMessageBubbleBody: {
        ...userMessageBubbleContentPadding(theme),
        textAlign: 'left',
    },
    userMessageBubbleBodyAboveToggle: {
        paddingBottom: 0,
    },
    userMessageBubbleToggle: {
        alignSelf: 'flex-start',
        paddingHorizontal: userMessageBubbleContentPadding(theme).paddingHorizontal,
        paddingTop: theme.space.s6,
        paddingBottom: userMessageBubbleContentPadding(theme).paddingVertical,
    },
    userMessageBubbleToggleAboveFiles: {
        paddingBottom: 0,
    },
    collapsedPlainText: {
        ...Typography.default(),
        marginTop: 0,
        marginBottom: 0,
    },
    messageActionContainer: {
        flexDirection: 'row',
        alignSelf: 'flex-end',
        justifyContent: 'flex-end',
        marginTop: MESSAGE_ACTION_ROW_MARGIN_TOP_PX,
        gap: MESSAGE_ACTION_GAP_PX,
    },
    discardedTitle: {
        marginTop: 6,
        ...Typography.variant('meta', 'semiBold'),
    },
    discardedSubtitle: {
        marginTop: 4,
        ...Typography.variant('meta'),
    },
}));
