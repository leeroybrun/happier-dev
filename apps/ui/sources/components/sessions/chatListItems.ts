import type { DiscardedPendingMessage, PendingMessage } from '@/sync/domains/state/storageTypes';
import type { Message } from "@happier-dev/session-core/messages";
import { isToolCallMessageGroupableInTranscript } from '@/components/sessions/transcript/toolCalls/isToolCallMessageGroupableInTranscript';
import { isThinkingTranscriptMessage } from '@/components/sessions/transcript/thinking/isThinkingTranscriptMessage';
import { resolveTranscriptMessageItemId } from '@/components/sessions/transcript/events/contextCompactionLifecycleProjection';
import { filterVisibleTranscriptMessageIds } from '@/components/sessions/transcript/events/runtimeIssueRepeatProjection';
import type { TranscriptWorkflowRunStarts } from '@/sync/store/latestWorkerUpdates';
import type { PendingPermissionRequest } from '@/utils/sessions/sessionUtils';
import { projectPendingTranscriptItems } from '@/components/sessions/transcript/items/projectPendingTranscriptItems';
import type { PendingMessagesPresentationByRecipient } from '@/components/sessions/pending/pendingMessageVisualState';
import type { SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import type {
    ExternalSessionOperationProgressV1,
    ExternalSessionOperationSharedPresentationV1,
} from '@happier-dev/protocol/sessions/external/operationV1';

export type ChatListRowType = string;

export function resolveChatListMessageRowType(message: Message | null): ChatListRowType {
    if (!message) return 'message:unknown';
    if (message.kind === 'tool-call') return 'message:tool';
    if (isThinkingTranscriptMessage(message)) return 'message:thinking';
    return `message:${message.kind}`;
}

export type TranscriptMarker =
    | Readonly<{ type: 'new' }>
    /** The person asked from another screen than before, read from the agent's own screen reads. */
    | Readonly<{ type: 'screen-changed'; from: string; to: string }>
    | Readonly<{ type: 'machine-ready'; operationId: string; firstTurnLocalId: string; machineName: string; durationMs: number }>
    /** `joinsChanges`: the line sits directly above its turn's changes card, as one turn-end block. */
    | Readonly<{ type: 'turn-end'; outcome: 'worked' | 'stopped'; durationMs: number; joinsChanges: boolean }>
    /** The turn's host died mid-answer and could write nothing itself. */
    | Readonly<{ type: 'turn-cut-off'; issue: SessionRuntimeIssueV1 }>;

export type ChatListItem =
    | {
        kind: 'message';
        id: string;
        messageId: string;
        toolStepsTurnId?: string;
        thinkingGroupMessageIds?: readonly string[];
        /** Sidechain rows read their content from one list snapshot instead of the session message store. */
        thinkingGroupMessageBodies?: readonly string[];
        /**
         * When rendering a forked transcript, committed messages can originate from ancestor sessions.
         * These rows should be treated as read-only context in the child session.
         */
        originSessionId?: string;
        isReadOnlyContext?: boolean;
        createdAt: number;
        seq: number | null;
    }
    | {
        kind: 'tool-calls-group';
        id: string;
        toolMessageIds: string[];
        originSessionId?: string;
        isReadOnlyContext?: boolean;
        createdAt: number;
    }
    | {
        kind: 'fork-divider';
        id: string;
        parentSessionId: string;
        childSessionId: string;
        parentCutoffSeqInclusive: number;
    }
    | {
        /**
         * Quiet transcript furniture between rows, placed by `insertTranscriptMarkers`: the "New" divider at
         * the read cursor captured when the Session was opened, a change of screen, a machine's ready line, or a settled turn's duration line. It has no
         * seq of its own and is never a navigation or jump target.
         */
        kind: 'transcript-marker';
        id: string;
        marker: TranscriptMarker;
        /** The covered turn end used to clip the line with its transcript window. */
        windowAnchorSeq?: number;
    }
    | {
        kind: 'pending-queue';
        id: string;
        pendingMessages: readonly PendingMessage[];
        /** Record-derived queue context shared by its anchored rows and measurement. */
        pendingQueueContexts?: PendingMessagesPresentationByRecipient;
        discardedMessages: readonly DiscardedPendingMessage[];
    }
    | {
        kind: 'pending-user-action';
        id: string;
        request: PendingPermissionRequest;
        createdAt: number;
    }
    | {
        kind: 'external-session-operation';
        id: string;
        presentation: ExternalSessionOperationSharedPresentationV1;
        progress: ExternalSessionOperationProgressV1 | null;
        createdAt: number;
    }
    | {
        /** Ephemeral Resource projection; intentionally excluded from the transcript seq axis. */
        kind: 'plugin-transcript-activity';
        id: string;
        identityKey: string;
        pluginId: string;
        contributionId: string;
        occurrenceId: string;
        sessionId: string;
        resourceId: string;
        localActivityId: string;
        phase: 'running' | 'succeeded' | 'failed' | 'cancelled';
        title: string;
        status: string | null;
        progress: Readonly<{ completed: number; total: number }> | null;
        checklist: readonly Readonly<{
            id: string;
            label: string;
            state: 'pending' | 'active' | 'complete' | 'failed';
        }>[];
        dismissible: boolean;
        actions: readonly Readonly<{ pluginId: string; localId: string; label: string | null }>[];
        freshness: 'current' | 'stale';
        /** Number of valid Resource rows omitted behind the bounded aggregate tail. */
        aggregateHiddenCount?: number;
        createdAt: number;
    };

type CommittedTranscriptItem = Extract<ChatListItem, { kind: 'message' | 'tool-calls-group' }>;

type ForkMessageMetadata = Readonly<{
    originSessionId: string;
    isReadOnlyContext: boolean;
}>;

export type ChatListItemsBuildCache = Readonly<{
    messageIdsOldestFirst: readonly string[];
    messageStructureKeysOldestFirst: readonly string[];
    messageRefsOldestFirst?: readonly (Message | undefined)[];
    visibleMessageIdsOldestFirst: readonly string[];
    groupConsecutiveToolCalls: boolean;
    forkBoundarySignature?: string;
    committedItems: readonly CommittedTranscriptItem[];
    openToolCallsGroupIndex: number | null;
    pendingMessagesRef: readonly PendingMessage[] | null | undefined;
    discardedMessagesRef: readonly DiscardedPendingMessage[] | null | undefined;
    pendingUserActionRequestsRef: readonly PendingPermissionRequest[] | null | undefined;
    computerUnreachable: boolean;
    items: ChatListItem[];
}>;

function normalizeSeq(seq: unknown): number | null {
    return typeof seq === 'number' && Number.isFinite(seq) ? Math.trunc(seq) : null;
}

function isPrefix(params: Readonly<{ prefix: readonly string[]; full: readonly string[] }>): boolean {
    if (params.prefix.length > params.full.length) return false;
    for (let i = 0; i < params.prefix.length; i += 1) {
        if (params.prefix[i] !== params.full[i]) return false;
    }
    return true;
}

function canGroupToolCallMessage(message: Message): boolean {
    return isToolCallMessageGroupableInTranscript(message);
}

function readForkMetadata(
    metadataByMessageId: Readonly<Record<string, ForkMessageMetadata>> | undefined,
    messageId: string,
): ForkMessageMetadata | null {
    return metadataByMessageId?.[messageId] ?? null;
}

function hasSameForkMetadata(
    item: Extract<ChatListItem, { kind: 'tool-calls-group' }>,
    metadata: ForkMessageMetadata | null,
): boolean {
    return (item.originSessionId ?? undefined) === (metadata?.originSessionId ?? undefined) &&
        (item.isReadOnlyContext ?? undefined) === (metadata?.isReadOnlyContext ?? undefined);
}

function areSameStringList(left: readonly string[], right: readonly string[]): boolean {
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
        if (left[i] !== right[i]) return false;
    }
    return true;
}

function areSameSourceList<T>(
    left: readonly T[] | null | undefined,
    right: readonly T[] | null | undefined,
): boolean {
    if (left === right) return true;
    return (left?.length ?? 0) === 0 && (right?.length ?? 0) === 0;
}

function buildMessageStructureKey(messageId: string, message: Message | undefined, groupConsecutiveToolCalls: boolean): string {
    if (!message) return `${messageId}:missing`;
    const seq = normalizeSeq((message as { seq?: unknown }).seq);
    const localId = 'localId' in message ? (message.localId ?? '') : '';
    const groupKey =
        groupConsecutiveToolCalls && canGroupToolCallMessage(message)
            ? 'groupable'
            : 'standalone';
    const thinkingKey = groupConsecutiveToolCalls && isThinkingTranscriptMessage(message) ? ':thinking' : '';
    return `${message.id}:${message.kind}:${message.createdAt}:${seq ?? ''}:${localId}:${groupKey}${thinkingKey}`;
}

function buildMessageStructureKeys(
    messageIdsOldestFirst: readonly string[],
    messagesById: Readonly<Record<string, Message>>,
    groupConsecutiveToolCalls: boolean,
): string[] {
    return messageIdsOldestFirst.map((messageId) =>
        buildMessageStructureKey(messageId, messagesById[messageId], groupConsecutiveToolCalls)
    );
}

function filterCommittedItemsForEventLifecycle(
    items: readonly CommittedTranscriptItem[],
    visibleMessageIds: ReadonlySet<string>,
): CommittedTranscriptItem[] {
    return items.filter((item) => {
        if (item.kind === 'message') return visibleMessageIds.has(item.messageId);
        return item.toolMessageIds.some((messageId) => visibleMessageIds.has(messageId));
    });
}

type AppendToolGroupCursor = {
    openToolCallsGroupIndex: number | null;
    /** Index of a tool-calls-group created or already cloned in the current build pass (safe for O(1) push). */
    ownedToolCallsGroupIndex: number | null;
};

/** Append both cold and incremental rows with the same consecutive-group boundaries. */
function appendCommittedTranscriptMessage(
    items: ChatListItem[],
    cursor: AppendToolGroupCursor,
    message: Message,
    messageId: string,
    opts: Readonly<{
        groupConsecutiveToolCalls?: boolean;
        forkBoundaryBeforeMessageIds?: ReadonlySet<string>;
        forkMetadataByMessageId?: Readonly<Record<string, ForkMessageMetadata>>;
    }>,
): void {
    const forkMetadata = readForkMetadata(opts.forkMetadataByMessageId, message.id);
    if (opts.forkBoundaryBeforeMessageIds?.has(messageId)) {
        cursor.openToolCallsGroupIndex = null;
        cursor.ownedToolCallsGroupIndex = null;
    }

    if (opts.groupConsecutiveToolCalls === true && canGroupToolCallMessage(message)) {
        if (cursor.openToolCallsGroupIndex !== null) {
            const group = items[cursor.openToolCallsGroupIndex];
            if (group?.kind === 'tool-calls-group' && hasSameForkMetadata(group, forkMetadata)) {
                if (cursor.ownedToolCallsGroupIndex === cursor.openToolCallsGroupIndex) {
                    group.toolMessageIds.push(message.id);
                } else {
                    items[cursor.openToolCallsGroupIndex] = { ...group, toolMessageIds: [...group.toolMessageIds, message.id] };
                    cursor.ownedToolCallsGroupIndex = cursor.openToolCallsGroupIndex;
                }
                return;
            }
        }
        const groupIndex = items.length;
        items.push({
            kind: 'tool-calls-group',
            id: `toolCalls:linear:${message.id}`,
            toolMessageIds: [message.id],
            ...(forkMetadata ? { originSessionId: forkMetadata.originSessionId, isReadOnlyContext: forkMetadata.isReadOnlyContext } : {}),
            createdAt: message.createdAt,
        });
        cursor.openToolCallsGroupIndex = groupIndex;
        cursor.ownedToolCallsGroupIndex = groupIndex;
        return;
    }

    items.push({
        kind: 'message',
        id: resolveTranscriptMessageItemId(message),
        messageId: message.id,
        ...(forkMetadata ? { originSessionId: forkMetadata.originSessionId, isReadOnlyContext: forkMetadata.isReadOnlyContext } : {}),
        createdAt: message.createdAt,
        seq: normalizeSeq(message.seq),
    });
    if (cursor.openToolCallsGroupIndex !== null && !isThinkingTranscriptMessage(message)) {
        cursor.openToolCallsGroupIndex = null;
        cursor.ownedToolCallsGroupIndex = null;
    }
}

export function buildChatListItems(opts: {
    messageIdsOldestFirst: readonly string[];
    messagesById: Record<string, Message>;
    pendingMessages: readonly PendingMessage[];
    discardedMessages?: readonly DiscardedPendingMessage[] | null;
    pendingUserActionRequests?: readonly PendingPermissionRequest[] | null;
    computerUnreachable?: boolean;
    includeCommittedMessages?: boolean;
    groupConsecutiveToolCalls?: boolean;
    workflowRunStarts?: TranscriptWorkflowRunStarts;
}): ChatListItem[] {
    const items: ChatListItem[] = [];
    const visibleMessageIdsList = filterVisibleTranscriptMessageIds(opts.messageIdsOldestFirst, opts.messagesById, opts.workflowRunStarts, opts.pendingMessages);
    const allMessagesVisible = visibleMessageIdsList.length === opts.messageIdsOldestFirst.length;
    const visibleMessageIds = allMessagesVisible ? null : new Set(visibleMessageIdsList);

    const includeCommittedMessages = opts.includeCommittedMessages !== false;
    if (includeCommittedMessages) {
        const cursor: AppendToolGroupCursor = { openToolCallsGroupIndex: null, ownedToolCallsGroupIndex: null };
        for (let i = 0; i < opts.messageIdsOldestFirst.length; i += 1) {
            const messageId = opts.messageIdsOldestFirst[i]!;
            const message = opts.messagesById[messageId];
            if (!message || (visibleMessageIds !== null && !visibleMessageIds.has(messageId))) continue;
            appendCommittedTranscriptMessage(items, cursor, message, messageId, opts);
        }
    }

    return projectPendingTranscriptItems({ ...opts, items });
}

function buildMessageRefs(
    messageIdsOldestFirst: readonly string[],
    messagesById: Readonly<Record<string, Message>>,
): (Message | undefined)[] {
    const refs = new Array<Message | undefined>(messageIdsOldestFirst.length);
    for (let i = 0; i < messageIdsOldestFirst.length; i += 1) {
        refs[i] = messagesById[messageIdsOldestFirst[i]!];
    }
    return refs;
}

export function buildChatListItemsCached(opts: {
    cache: ChatListItemsBuildCache | null;
    messageIdsOldestFirst: readonly string[];
    messagesById: Record<string, Message>;
    pendingMessages: readonly PendingMessage[];
    discardedMessages?: readonly DiscardedPendingMessage[] | null;
    pendingUserActionRequests?: readonly PendingPermissionRequest[] | null;
    computerUnreachable?: boolean;
    groupConsecutiveToolCalls?: boolean;
    forkBoundaryBeforeMessageIds?: ReadonlySet<string>;
    forkBoundarySignature?: string;
    forkMetadataByMessageId?: Readonly<Record<string, ForkMessageMetadata>>;
    workflowRunStarts?: TranscriptWorkflowRunStarts;
}): { cache: ChatListItemsBuildCache; items: ChatListItem[] } {
    const groupConsecutiveToolCalls = opts.groupConsecutiveToolCalls === true;
    const forkBoundarySignature = opts.forkBoundarySignature;
    const nextIds = opts.messageIdsOldestFirst;
    const nextLen = nextIds.length;
    const cache = opts.cache;

    let canReuse = false;
    let messageStructureKeysOldestFirst: readonly string[];
    let messageRefsOldestFirst: readonly (Message | undefined)[];

    const compatibleCache =
        cache != null &&
        cache.groupConsecutiveToolCalls === groupConsecutiveToolCalls &&
        cache.forkBoundarySignature === forkBoundarySignature &&
        cache.messageIdsOldestFirst.length <= nextLen
            ? cache
            : null;

    if (
        compatibleCache != null &&
        isPrefix({ prefix: compatibleCache.messageIdsOldestFirst, full: nextIds })
    ) {
        const prevLen = compatibleCache.messageIdsOldestFirst.length;
        const prevKeys = compatibleCache.messageStructureKeysOldestFirst;
        const prevRefs = compatibleCache.messageRefsOldestFirst;
        let prefixKeysMatch = true;
        let nextKeys: string[] | null = null;
        let nextRefs: (Message | undefined)[] | null = null;

        for (let i = 0; i < prevLen; i += 1) {
            const messageId = nextIds[i]!;
            const message = opts.messagesById[messageId];
            if (prevRefs != null && prevRefs[i] === message) {
                continue;
            }
            const key = buildMessageStructureKey(messageId, message, groupConsecutiveToolCalls);
            if (key !== prevKeys[i]) {
                prefixKeysMatch = false;
                if (nextKeys === null) nextKeys = prevKeys.slice();
                nextKeys[i] = key;
            }
            if (prevRefs != null) {
                if (nextRefs === null) nextRefs = prevRefs.slice();
                nextRefs[i] = message;
            }
        }

        canReuse = prefixKeysMatch;
        if (nextLen === prevLen) {
            messageStructureKeysOldestFirst = nextKeys ?? prevKeys;
            messageRefsOldestFirst = prevRefs != null
                ? (nextRefs ?? prevRefs)
                : buildMessageRefs(nextIds, opts.messagesById);
        } else {
            const keys = nextKeys ?? prevKeys.slice();
            const refs = prevRefs != null
                ? (nextRefs ?? prevRefs.slice())
                : buildMessageRefs(nextIds.slice(0, prevLen), opts.messagesById);
            for (let i = prevLen; i < nextLen; i += 1) {
                const messageId = nextIds[i]!;
                const message = opts.messagesById[messageId];
                keys.push(buildMessageStructureKey(messageId, message, groupConsecutiveToolCalls));
                refs.push(message);
            }
            messageStructureKeysOldestFirst = keys;
            messageRefsOldestFirst = refs;
        }
    } else {
        messageStructureKeysOldestFirst = buildMessageStructureKeys(
            nextIds,
            opts.messagesById,
            groupConsecutiveToolCalls,
        );
        messageRefsOldestFirst = buildMessageRefs(nextIds, opts.messagesById);
    }

    const reusableCache = canReuse ? cache : null;
    let committedItems: readonly CommittedTranscriptItem[];
    let openToolCallsGroupIndex = reusableCache?.openToolCallsGroupIndex ?? null;

    if (reusableCache != null && reusableCache.messageIdsOldestFirst.length === nextLen) {
        committedItems = reusableCache.committedItems;
    } else {
        const nextCommitted: CommittedTranscriptItem[] = reusableCache != null
            ? reusableCache.committedItems.slice()
            : [];
        const cursor: AppendToolGroupCursor = {
            openToolCallsGroupIndex,
            ownedToolCallsGroupIndex: null,
        };
        for (let i = reusableCache?.messageIdsOldestFirst.length ?? 0; i < nextLen; i += 1) {
            const messageId = nextIds[i]!;
            const message = opts.messagesById[messageId];
            if (!message) continue;
            appendCommittedTranscriptMessage(nextCommitted, cursor, message, messageId, opts);
        }
        committedItems = nextCommitted;
        openToolCallsGroupIndex = cursor.openToolCallsGroupIndex;
    }

    const visibleMessageIdsOldestFirst = filterVisibleTranscriptMessageIds(nextIds, opts.messagesById, opts.workflowRunStarts, opts.pendingMessages);
    if (
        canReuse &&
        cache != null &&
        areSameStringList(cache.visibleMessageIdsOldestFirst, visibleMessageIdsOldestFirst) &&
        areSameSourceList(cache.pendingMessagesRef, opts.pendingMessages) &&
        areSameSourceList(cache.discardedMessagesRef, opts.discardedMessages) &&
        areSameSourceList(cache.pendingUserActionRequestsRef, opts.pendingUserActionRequests) &&
        cache.computerUnreachable === (opts.computerUnreachable === true)
    ) {
        const unchangedCache =
            cache.messageIdsOldestFirst === nextIds &&
            cache.messageRefsOldestFirst === messageRefsOldestFirst;
        return {
            cache: unchangedCache
                ? cache
                : {
                    ...cache,
                    committedItems,
                    openToolCallsGroupIndex,
                    messageIdsOldestFirst: nextIds,
                    messageStructureKeysOldestFirst,
                    messageRefsOldestFirst,
                },
            items: cache.items,
        };
    }

    const visibleCommittedItems = visibleMessageIdsOldestFirst.length === nextLen
        ? committedItems
        : filterCommittedItemsForEventLifecycle(committedItems, new Set(visibleMessageIdsOldestFirst));
    const items: ChatListItem[] = projectPendingTranscriptItems({
        ...opts,
        items: visibleCommittedItems,
    });

    return {
        cache: {
            messageIdsOldestFirst: nextIds,
            messageStructureKeysOldestFirst,
            messageRefsOldestFirst,
            visibleMessageIdsOldestFirst,
            groupConsecutiveToolCalls,
            forkBoundarySignature,
            committedItems,
            openToolCallsGroupIndex,
            pendingMessagesRef: opts.pendingMessages,
            discardedMessagesRef: opts.discardedMessages,
            pendingUserActionRequestsRef: opts.pendingUserActionRequests,
            computerUnreachable: opts.computerUnreachable === true,
            items,
        },
        items,
    };
}
