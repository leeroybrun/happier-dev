import type { Message, ToolCallMessage, UserTextMessage } from "@happier-dev/session-core/messages";
import { isThinkingTranscriptMessage } from '@/components/sessions/transcript/thinking/isThinkingTranscriptMessage';
import type { DiscardedPendingMessage, PendingMessage } from '@/sync/domains/state/storageTypes';
import { isToolCallMessageGroupableInTranscript } from '@/components/sessions/transcript/toolCalls/isToolCallMessageGroupableInTranscript';
import { filterVisibleTranscriptMessageIds } from '@/components/sessions/transcript/events/runtimeIssueRepeatProjection';
import type { TranscriptWorkflowRunStarts } from '@/sync/store/latestWorkerUpdates';
import {
    isTranscriptPlanWriteToolCall,
    resolveTranscriptPlanStepIdForSeq,
    type TranscriptPlanSteps,
} from '@/components/sessions/transcript/planSteps/transcriptPlanSteps';

/**
 * How a turn's tool calls are grouped (account setting `transcriptTurnToolCallsGroupStrategy`). `by_plan_step`
 * groups consecutive calls as `consecutive_tools` does, and additionally tags every row in a started plan step's
 * transcript span with that step; a turn without stamped steps renders exactly as the default.
 */
export type TranscriptTurnToolCallsGroupStrategy = 'consecutive_tools' | 'all_tools_in_turn' | 'by_plan_step';

/** The one reader of the stored setting: anything unknown is the default. */
export function normalizeTranscriptTurnToolCallsGroupStrategy(value: unknown): TranscriptTurnToolCallsGroupStrategy {
    return value === 'all_tools_in_turn' || value === 'by_plan_step' ? value : 'consecutive_tools';
}

export type TranscriptTurnContent =
    | {
        kind: 'message';
        messageId: string;
        /** The plan step whose transcript span holds the row (`by_plan_step` only). */
        stepId?: string;
    }
    | {
        kind: 'tool_calls';
        id: string;
        toolMessageIds: string[];
        stepId?: string;
    };

export type TranscriptTurn = {
    id: string;
    userMessageId: string | null;
    content: TranscriptTurnContent[];
};

export type TranscriptTurnsBuildCache = Readonly<{
    messageIdsOldestFirst: readonly string[];
    messageGroupingKeysOldestFirst: readonly string[];
    groupToolCalls: boolean;
    toolCallsGroupStrategy: TranscriptTurnToolCallsGroupStrategy;
    forkBoundarySignature?: string;
    turns: TranscriptTurn[];
    // Internal: incremental builder state for the current (last) turn.
    lastTurnState: TranscriptTurnsLastTurnState;
}>;

type TranscriptTurnsLastTurnState =
    | Readonly<{ kind: 'none' }>
    | Readonly<{ kind: 'consecutive_tools'; openActivityIndex: number | null }>
    | Readonly<{ kind: 'all_tools_in_turn'; activityIndex: number | null }>;

type TranscriptTurnsBuildCacheMeta = Readonly<{
    messagesBuf: (Message | undefined)[];
    length: number;
    planSteps: TranscriptPlanSteps | null | undefined;
}>;

// Tracks per-index message object references and planSteps alongside each cache instance so
// append-only streaming arrivals validate unchanged prefix rows in O(1) reference equality
// without recomputing grouping keys or allocating per-message { key, stepId } records.
const cacheMetaByCache = new WeakMap<TranscriptTurnsBuildCache, TranscriptTurnsBuildCacheMeta>();

function isUserMessage(m: Message): m is UserTextMessage {
    return m.kind === 'user-text';
}

function isToolMessage(m: Message): m is ToolCallMessage {
    return m.kind === 'tool-call';
}

const GROUPABLE_TOOL_KEY = 'tool:groupable';
const THINKING_KEY = 'message:thinking';

function isGroupableKey(key: string | undefined): boolean {
    return key === GROUPABLE_TOOL_KEY || key?.startsWith(`${GROUPABLE_TOOL_KEY}|`) === true;
}

// The key is a pure function of the message, and the store keeps unchanged rows' identity,
// so each tool call is classified once rather than on every rebuild (every arrival) of a
// long transcript; classifying parses the tool's envelope metadata.
const toolGroupingKeys = new WeakMap<ToolCallMessage, string>();

function getMessageGroupingKey(message: Message | undefined): string {
    if (!message) return 'missing';
    if (isUserMessage(message)) return 'user';
    if (isToolMessage(message)) {
        let key = toolGroupingKeys.get(message);
        if (key === undefined) {
            key = isToolCallMessageGroupableInTranscript(message) ? GROUPABLE_TOOL_KEY : 'tool:standalone';
            toolGroupingKeys.set(message, key);
        }
        return key;
    }
    return isThinkingTranscriptMessage(message) ? THINKING_KEY : `message:${message.kind}`;
}

/** The plan's own write under `by_plan_step`: the steps show it, so it takes no place in its turn. */
const PLAN_WRITE_KEY = 'tool:plan-write';

/**
 * In `by_plan_step` a row's key carries its step, so a moved step boundary rebuilds exactly the rows it regroups;
 * the plan's own writes are keyed apart and absorbed into the steps.
 */
function getMessageGroupingKeyWithStep(
    message: Message | undefined,
    planSteps: TranscriptPlanSteps | null | undefined,
): Readonly<{ key: string; stepId: string | null }> {
    const key = getMessageGroupingKey(message);
    if (!planSteps || !message || isUserMessage(message)) return { key, stepId: null };
    if (isToolMessage(message) && isTranscriptPlanWriteToolCall(message)) return { key: PLAN_WRITE_KEY, stepId: null };
    const stepId = resolveTranscriptPlanStepIdForSeq(planSteps, message.seq);
    return stepId === null ? { key, stepId } : { key: `${key}|step:${stepId}`, stepId };
}

function getMessageGroupingKeyForStep(
    message: Message | undefined,
    planSteps: TranscriptPlanSteps | null | undefined,
): string {
    const key = getMessageGroupingKey(message);
    if (!planSteps || !message || isUserMessage(message)) return key;
    if (isToolMessage(message) && isTranscriptPlanWriteToolCall(message)) return PLAN_WRITE_KEY;
    const stepId = resolveTranscriptPlanStepIdForSeq(planSteps, message.seq);
    return stepId === null ? key : `${key}|step:${stepId}`;
}

function withStepId<T extends TranscriptTurnContent>(content: T, stepId: string | null): T {
    return stepId === null ? content : { ...content, stepId };
}

function createEmptyLastTurnState(opts: Readonly<{
    groupToolCalls: boolean;
    toolCallsGroupStrategy: TranscriptTurnToolCallsGroupStrategy;
}>): TranscriptTurnsLastTurnState {
    if (!opts.groupToolCalls) return { kind: 'none' };
    if (opts.toolCallsGroupStrategy === 'all_tools_in_turn') {
        return { kind: 'all_tools_in_turn', activityIndex: null };
    }
    return { kind: 'consecutive_tools', openActivityIndex: null };
}

function createTurn(params: Readonly<{ baseId: string; userMessageId: string | null }>): TranscriptTurn {
    return {
        id: `turn:${params.baseId}`,
        userMessageId: params.userMessageId,
        content: [],
    };
}

/**
 * Appends one non-user message to `turn`. When `turnOwned` is true, `turn.content` is already
 * freshly owned by the current build and mutated in place; when `toolGroupOwned` is also true,
 * the active `tool_calls` entry's `toolMessageIds` is mutated in place as well, eliminating O(K^2)
 * array copies across full rebuilds and multi-message incremental batches while preserving
 * immutability of any previously published cache snapshot.
 */
function appendNonUserToTurn(params: Readonly<{
    turn: TranscriptTurn;
    turnOwned: boolean;
    toolGroupOwned: boolean;
    lastTurnState: TranscriptTurnsLastTurnState;
    messageId: string;
    /** From the message's grouping key, decided once per build. */
    groupable: boolean;
    thinking: boolean;
    /** The plan step holding the row (`by_plan_step`), decided with its grouping key. */
    stepId: string | null;
    groupToolCalls: boolean;
    toolCallsGroupStrategy: TranscriptTurnToolCallsGroupStrategy;
}>): { turn: TranscriptTurn; toolGroupOwned: boolean; lastTurnState: TranscriptTurnsLastTurnState } {
    const turn = params.turnOwned ? params.turn : { ...params.turn, content: params.turn.content.slice() };
    const content = turn.content;
    const toolGroupOwned = params.turnOwned && params.toolGroupOwned;

    if (!params.groupToolCalls) {
        content.push({ kind: 'message', messageId: params.messageId });
        return { turn, toolGroupOwned: false, lastTurnState: { kind: 'none' } };
    }

    if (params.toolCallsGroupStrategy === 'all_tools_in_turn') {
        if (params.groupable) {
            const state =
                params.lastTurnState.kind === 'all_tools_in_turn'
                    ? params.lastTurnState
                    : ({ kind: 'all_tools_in_turn', activityIndex: null } as const);
            if (state.activityIndex == null) {
                const idx = content.length;
                content.push({
                    kind: 'tool_calls',
                    id: `toolCalls:${turn.id}:${params.messageId}`,
                    toolMessageIds: [params.messageId],
                });
                return { turn, toolGroupOwned: true, lastTurnState: { kind: 'all_tools_in_turn', activityIndex: idx } };
            }
            const prev = content[state.activityIndex];
            if (prev?.kind !== 'tool_calls') {
                // Defensive: if content shape is unexpected, fall back to inserting a new activity group.
                const idx = content.length;
                content.push({
                    kind: 'tool_calls',
                    id: `toolCalls:${turn.id}:${params.messageId}`,
                    toolMessageIds: [params.messageId],
                });
                return { turn, toolGroupOwned: true, lastTurnState: { kind: 'all_tools_in_turn', activityIndex: idx } };
            }
            if (toolGroupOwned) {
                prev.toolMessageIds.push(params.messageId);
            } else {
                const nextToolMessageIds = prev.toolMessageIds.slice();
                nextToolMessageIds.push(params.messageId);
                content[state.activityIndex] = { ...prev, toolMessageIds: nextToolMessageIds };
            }
            return { turn, toolGroupOwned: true, lastTurnState: state };
        }

        content.push({ kind: 'message', messageId: params.messageId });
        const nextState: TranscriptTurnsLastTurnState =
            params.lastTurnState.kind === 'all_tools_in_turn'
                ? params.lastTurnState
                : ({ kind: 'all_tools_in_turn', activityIndex: null } as const);
        return { turn, toolGroupOwned, lastTurnState: nextState };
    }

    // consecutive_tools, and by_plan_step: the same runs, which a step boundary also ends.
    const state =
        params.lastTurnState.kind === 'consecutive_tools'
            ? params.lastTurnState
            : ({ kind: 'consecutive_tools', openActivityIndex: null } as const);

    if (params.groupable) {
        if (state.openActivityIndex != null) {
            const prev = content[state.openActivityIndex];
            if (prev?.kind === 'tool_calls' && (prev.stepId ?? null) === params.stepId) {
                if (toolGroupOwned) {
                    prev.toolMessageIds.push(params.messageId);
                } else {
                    const nextToolMessageIds = prev.toolMessageIds.slice();
                    nextToolMessageIds.push(params.messageId);
                    content[state.openActivityIndex] = { ...prev, toolMessageIds: nextToolMessageIds };
                }
                return { turn, toolGroupOwned: true, lastTurnState: state };
            }
        }

        const idx = content.length;
        content.push(withStepId({
            kind: 'tool_calls',
            id: `toolCalls:${turn.id}:${params.messageId}`,
            toolMessageIds: [params.messageId],
        }, params.stepId));
        return { turn, toolGroupOwned: true, lastTurnState: { kind: 'consecutive_tools', openActivityIndex: idx } };
    }

    content.push(withStepId({ kind: 'message', messageId: params.messageId }, params.stepId));
    if (params.thinking && state.openActivityIndex !== null &&
        (content[state.openActivityIndex]?.stepId ?? null) === params.stepId) {
        return { turn, toolGroupOwned, lastTurnState: state };
    }
    return { turn, toolGroupOwned: false, lastTurnState: { kind: 'consecutive_tools', openActivityIndex: null } };
}

function collectTurnMessageIds(turn: TranscriptTurn): string[] {
    const messageIds: string[] = [];
    if (turn.userMessageId) messageIds.push(turn.userMessageId);
    for (const content of turn.content) {
        if (content.kind === 'message') {
            messageIds.push(content.messageId);
            continue;
        }
        for (const toolMessageId of content.toolMessageIds) {
            messageIds.push(toolMessageId);
        }
    }
    return messageIds;
}

function withTurnId(turn: TranscriptTurn, id: string): TranscriptTurn {
    if (turn.id === id) return turn;
    return {
        id,
        userMessageId: turn.userMessageId,
        content: turn.content.map((content) => {
            if (content.kind !== 'tool_calls') return content;
            return { ...content, id: `toolCalls:${id}:${content.toolMessageIds[0] ?? ''}` };
        }),
    };
}

/**
 * Keeps previously-assigned turn ids sticky across full rebuilds within one build-cache lineage
 * (per mounted session). When an older-page prepend lands mid-turn, the previously-rendered
 * headless first turn is absorbed into the older turn; without remapping, the merged turn would
 * derive a NEW id from its new first message, re-keying the on-screen virtual row exactly at
 * the pagination anchor and breaking MVCP key-based offset correction (plan C3).
 *
 * Rule: a rebuilt turn that fully contains the messages of a previously-emitted turn keeps that
 * turn's id; embedded tool-group child ids follow. When several previous turns merge into one
 * rebuilt turn, the bottom-most previously-rendered id wins — that is the mounted key the renderer has on
 * screen. Fresh turns (no contained predecessor) keep `turn:<firstMessageId>` derivation.
 *
 * The same containment rule applies one level down to tool-group ids (plan N2c): group ids embed
 * the first tool message id, so a prepend that extends a consecutive tool run upward would
 * otherwise re-key the group (and every per-tool virtualization unit derived from it). A rebuilt
 * `tool_calls` content that fully contains a previously-emitted group's tools keeps that group's
 * id; merge collisions resolve to the bottom-most previously-rendered group id.
 */
function applyStickyTurnIdsFromPreviousBuild(params: Readonly<{
    previousTurns: readonly TranscriptTurn[];
    turns: readonly TranscriptTurn[];
}>): TranscriptTurn[] {
    const turns = [...params.turns];
    if (params.previousTurns.length === 0 || turns.length === 0) return turns;

    const previousTurnIndexByMessageId = new Map<string, number>();
    const previousTurnMessageCounts: number[] = [];
    const previousGroupIndexByToolMessageId = new Map<string, number>();
    const previousGroupToolCounts: number[] = [];
    const previousGroupIds: string[] = [];
    params.previousTurns.forEach((previousTurn, previousIndex) => {
        const messageIds = collectTurnMessageIds(previousTurn);
        previousTurnMessageCounts.push(messageIds.length);
        for (const messageId of messageIds) {
            previousTurnIndexByMessageId.set(messageId, previousIndex);
        }
        for (const content of previousTurn.content) {
            if (content.kind !== 'tool_calls' || content.toolMessageIds.length === 0) continue;
            const groupIndex = previousGroupIds.length;
            previousGroupIds.push(content.id);
            previousGroupToolCounts.push(content.toolMessageIds.length);
            for (const toolMessageId of content.toolMessageIds) {
                previousGroupIndexByToolMessageId.set(toolMessageId, groupIndex);
            }
        }
    });

    const withStickyGroupIds = (turn: TranscriptTurn): TranscriptTurn => {
        if (previousGroupIds.length === 0) return turn;
        let didChange = false;
        const content = turn.content.map((entry) => {
            if (entry.kind !== 'tool_calls') return entry;
            const containedToolCountByGroupIndex = new Map<number, number>();
            for (const toolMessageId of entry.toolMessageIds) {
                const groupIndex = previousGroupIndexByToolMessageId.get(toolMessageId);
                if (groupIndex == null) continue;
                containedToolCountByGroupIndex.set(
                    groupIndex,
                    (containedToolCountByGroupIndex.get(groupIndex) ?? 0) + 1,
                );
            }
            let stickyGroupIndex: number | null = null;
            for (const [groupIndex, containedToolCount] of containedToolCountByGroupIndex) {
                if (containedToolCount !== previousGroupToolCounts[groupIndex]) continue;
                if (stickyGroupIndex == null || groupIndex > stickyGroupIndex) {
                    stickyGroupIndex = groupIndex;
                }
            }
            if (stickyGroupIndex == null) return entry;
            const stickyGroupId = previousGroupIds[stickyGroupIndex]!;
            if (entry.id === stickyGroupId) return entry;
            didChange = true;
            return { ...entry, id: stickyGroupId };
        });
        return didChange ? { ...turn, content } : turn;
    };

    return turns.map((turn) => {
        const containedMessageCountByPreviousIndex = new Map<number, number>();
        for (const messageId of collectTurnMessageIds(turn)) {
            const previousIndex = previousTurnIndexByMessageId.get(messageId);
            if (previousIndex == null) continue;
            containedMessageCountByPreviousIndex.set(
                previousIndex,
                (containedMessageCountByPreviousIndex.get(previousIndex) ?? 0) + 1,
            );
        }

        let stickyPreviousIndex: number | null = null;
        for (const [previousIndex, containedMessageCount] of containedMessageCountByPreviousIndex) {
            if (containedMessageCount !== previousTurnMessageCounts[previousIndex]) continue;
            if (stickyPreviousIndex == null || previousIndex > stickyPreviousIndex) {
                stickyPreviousIndex = previousIndex;
            }
        }
        const stickyTurn = stickyPreviousIndex == null
            ? turn
            : withTurnId(turn, params.previousTurns[stickyPreviousIndex]!.id);
        return withStickyGroupIds(stickyTurn);
    });
}

export function buildTranscriptTurnsCached(opts: {
    cache: TranscriptTurnsBuildCache | null;
    messageIdsOldestFirst: readonly string[];
    messagesById: Readonly<Record<string, Message>>;
    pendingMessages?: readonly PendingMessage[] | null;
    discardedMessages?: readonly DiscardedPendingMessage[] | null;
    groupToolCalls: boolean;
    toolCallsGroupStrategy: TranscriptTurnToolCallsGroupStrategy;
    forkBoundaryBeforeMessageIds?: ReadonlySet<string>;
    forkBoundarySignature?: string;
    forkMetadataByMessageId?: Readonly<Record<string, unknown>>;
    workflowRunStarts?: TranscriptWorkflowRunStarts;
    /** The Session's started plan steps; read only by `by_plan_step`. */
    planSteps?: TranscriptPlanSteps | null;
}): TranscriptTurnsBuildCache {
    // Keep user anchors as turn boundaries even when Pending owns their presentation.
    // projectPendingTranscriptItems replaces their visible row after grouping.
    const visibleMessageIdsOldestFirst = filterVisibleTranscriptMessageIds(opts.messageIdsOldestFirst, opts.messagesById, opts.workflowRunStarts, opts.pendingMessages);
    let forkBoundaryBeforeMessageIds = opts.forkBoundaryBeforeMessageIds;
    if (forkBoundaryBeforeMessageIds?.size && visibleMessageIdsOldestFirst.length < opts.messageIdsOldestFirst.length) {
        // A filtered first child event still separates its origin from the parent.
        // Carry that existing boundary to the next visible row using the canonical
        // filters' result before grouping.
        const visibleIds = new Set(visibleMessageIdsOldestFirst);
        const visibleBoundaries = new Set<string>();
        let boundaryPending = false;
        for (const id of opts.messageIdsOldestFirst) {
            boundaryPending ||= forkBoundaryBeforeMessageIds.has(id);
            if (!visibleIds.has(id)) continue;
            if (boundaryPending) visibleBoundaries.add(id);
            boundaryPending = false;
        }
        forkBoundaryBeforeMessageIds = visibleBoundaries;
    }
    const planSteps = opts.groupToolCalls && opts.toolCallsGroupStrategy === 'by_plan_step' ? opts.planSteps : null;
    const prev = opts.cache;
    const nextLen = visibleMessageIdsOldestFirst.length;

    // Fast append-only prefix check: validate unchanged prefix entries via reference equality
    // before computing keys for the appended suffix only.
    if (
        prev != null &&
        prev.groupToolCalls === opts.groupToolCalls &&
        prev.toolCallsGroupStrategy === opts.toolCallsGroupStrategy &&
        prev.forkBoundarySignature === opts.forkBoundarySignature &&
        prev.messageIdsOldestFirst.length <= nextLen
    ) {
        const prevIds = prev.messageIdsOldestFirst;
        const prevKeys = prev.messageGroupingKeysOldestFirst;
        const prevLen = prevIds.length;
        const prevMeta = cacheMetaByCache.get(prev);
        const prevMessages = prevMeta?.messagesBuf;
        const samePlanSteps = prevMeta !== undefined && prevMeta.planSteps === planSteps;
        let canReuse = true;
        let changedPrefixIndices: number[] | null = null;

        for (let i = 0; i < prevLen; i += 1) {
            const id = visibleMessageIdsOldestFirst[i]!;
            if (id !== prevIds[i]) {
                canReuse = false;
                break;
            }
            const msg = opts.messagesById[id];
            if (samePlanSteps && prevMessages && msg === prevMessages[i]) {
                continue;
            }
            const key = getMessageGroupingKeyForStep(msg, planSteps);
            if (key !== prevKeys[i]) {
                canReuse = false;
                break;
            }
            if (prevMessages && msg !== prevMessages[i]) {
                (changedPrefixIndices ??= []).push(i);
            }
        }

        if (canReuse) {
            if (prevLen === nextLen) {
                if (prevMeta && samePlanSteps && changedPrefixIndices) {
                    for (const idx of changedPrefixIndices) {
                        prevMeta.messagesBuf[idx] = opts.messagesById[visibleMessageIdsOldestFirst[idx]!];
                    }
                }
                return prev;
            }

            const nextMessageGroupingKeysOldestFirst = prevKeys.slice();
            let nextMessagesBuf: (Message | undefined)[];
            if (prevMeta && prevMessages && prevMessages.length === prevLen && changedPrefixIndices === null) {
                // Linear streaming fast path: append directly to the private persistent-tail buffer.
                nextMessagesBuf = prevMessages;
            } else if (prevMessages) {
                nextMessagesBuf = prevMessages.slice(0, prevLen);
                if (changedPrefixIndices) {
                    for (const idx of changedPrefixIndices) {
                        nextMessagesBuf[idx] = opts.messagesById[visibleMessageIdsOldestFirst[idx]!];
                    }
                }
            } else {
                nextMessagesBuf = new Array<Message | undefined>(prevLen);
                for (let i = 0; i < prevLen; i += 1) {
                    nextMessagesBuf[i] = opts.messagesById[visibleMessageIdsOldestFirst[i]!];
                }
            }

            let nextTurns = prev.turns;
            let didCopyTurns = false;
            let lastTurnOwned = false;
            let lastToolGroupOwned = false;
            let lastTurnState = prev.lastTurnState;

            const ensureCopiedTurns = () => {
                if (!didCopyTurns) {
                    nextTurns = prev.turns.slice();
                    didCopyTurns = true;
                }
            };

            const pushNewTurn = (turn: TranscriptTurn, state: TranscriptTurnsLastTurnState) => {
                ensureCopiedTurns();
                nextTurns.push(turn);
                lastTurnOwned = true;
                lastToolGroupOwned = false;
                lastTurnState = state;
            };

            for (let i = prevLen; i < nextLen; i += 1) {
                const id = visibleMessageIdsOldestFirst[i]!;
                const message = opts.messagesById[id];
                nextMessagesBuf.push(message);
                let key: string;
                let stepId: string | null = null;
                if (planSteps) {
                    const resolved = getMessageGroupingKeyWithStep(message, planSteps);
                    key = resolved.key;
                    stepId = resolved.stepId;
                } else {
                    key = getMessageGroupingKey(message);
                }
                nextMessageGroupingKeysOldestFirst.push(key);

                if (!message) continue;

                if (isUserMessage(message)) {
                    pushNewTurn(createTurn({ baseId: message.id, userMessageId: message.id }), createEmptyLastTurnState(opts));
                    continue;
                }
                if (key === PLAN_WRITE_KEY) continue;

                if (nextTurns.length === 0 || forkBoundaryBeforeMessageIds?.has(id) === true) {
                    pushNewTurn(createTurn({ baseId: message.id, userMessageId: null }), createEmptyLastTurnState(opts));
                }

                const last = nextTurns[nextTurns.length - 1]!;
                const updated = appendNonUserToTurn({
                    turn: last,
                    turnOwned: lastTurnOwned,
                    toolGroupOwned: lastToolGroupOwned,
                    lastTurnState,
                    messageId: message.id,
                    groupable: isGroupableKey(key),
                    thinking: key === THINKING_KEY || key.startsWith(`${THINKING_KEY}|`),
                    stepId,
                    groupToolCalls: opts.groupToolCalls,
                    toolCallsGroupStrategy: opts.toolCallsGroupStrategy,
                });
                ensureCopiedTurns();
                nextTurns[nextTurns.length - 1] = updated.turn;
                lastTurnOwned = true;
                lastToolGroupOwned = updated.toolGroupOwned;
                lastTurnState = updated.lastTurnState;
            }

            const result: TranscriptTurnsBuildCache = {
                messageIdsOldestFirst: visibleMessageIdsOldestFirst,
                messageGroupingKeysOldestFirst: nextMessageGroupingKeysOldestFirst,
                groupToolCalls: opts.groupToolCalls,
                toolCallsGroupStrategy: opts.toolCallsGroupStrategy,
                forkBoundarySignature: opts.forkBoundarySignature,
                turns: nextTurns,
                lastTurnState,
            };
            cacheMetaByCache.set(result, { messagesBuf: nextMessagesBuf, length: nextLen, planSteps });
            return result;
        }
    }

    // Full rebuild: all turns and tool groups created here are freshly owned, so append in place (O(N)).
    const nextMessageGroupingKeysOldestFirst = new Array<string>(nextLen);
    const nextMessagesOldestFirst = new Array<Message | undefined>(nextLen);
    const turns: TranscriptTurn[] = [];
    let lastTurnState = createEmptyLastTurnState(opts);

    for (let index = 0; index < nextLen; index += 1) {
        const id = visibleMessageIdsOldestFirst[index]!;
        const message = opts.messagesById[id];
        nextMessagesOldestFirst[index] = message;
        let key: string;
        let stepId: string | null = null;
        if (planSteps) {
            const resolved = getMessageGroupingKeyWithStep(message, planSteps);
            key = resolved.key;
            stepId = resolved.stepId;
        } else {
            key = getMessageGroupingKey(message);
        }
        nextMessageGroupingKeysOldestFirst[index] = key;

        if (!message) continue;

        if (isUserMessage(message)) {
            turns.push(createTurn({ baseId: message.id, userMessageId: message.id }));
            lastTurnState = createEmptyLastTurnState(opts);
            continue;
        }
        if (key === PLAN_WRITE_KEY) continue;

        if (turns.length === 0 || forkBoundaryBeforeMessageIds?.has(id) === true) {
            turns.push(createTurn({ baseId: message.id, userMessageId: null }));
            lastTurnState = createEmptyLastTurnState(opts);
        }

        const last = turns[turns.length - 1]!;
        const updated = appendNonUserToTurn({
            turn: last,
            turnOwned: true,
            toolGroupOwned: true,
            lastTurnState,
            messageId: message.id,
            groupable: isGroupableKey(key),
            thinking: key === THINKING_KEY || key.startsWith(`${THINKING_KEY}|`),
            stepId,
            groupToolCalls: opts.groupToolCalls,
            toolCallsGroupStrategy: opts.toolCallsGroupStrategy,
        });
        turns[turns.length - 1] = updated.turn;
        lastTurnState = updated.lastTurnState;
    }

    const stickyTurns = prev
        ? applyStickyTurnIdsFromPreviousBuild({ previousTurns: prev.turns, turns })
        : turns;

    const result: TranscriptTurnsBuildCache = {
        messageIdsOldestFirst: visibleMessageIdsOldestFirst,
        messageGroupingKeysOldestFirst: nextMessageGroupingKeysOldestFirst,
        groupToolCalls: opts.groupToolCalls,
        toolCallsGroupStrategy: opts.toolCallsGroupStrategy,
        forkBoundarySignature: opts.forkBoundarySignature,
        turns: stickyTurns,
        lastTurnState,
    };
    cacheMetaByCache.set(result, { messagesBuf: nextMessagesOldestFirst, length: nextLen, planSteps });
    return result;
}

export function buildTranscriptTurns(opts: {
    messageIdsOldestFirst: readonly string[];
    messagesById: Readonly<Record<string, Message>>;
    pendingMessages?: readonly PendingMessage[] | null;
    discardedMessages?: readonly DiscardedPendingMessage[] | null;
    groupToolCalls: boolean;
    toolCallsGroupStrategy: TranscriptTurnToolCallsGroupStrategy;
    forkBoundaryBeforeMessageIds?: ReadonlySet<string>;
    forkBoundarySignature?: string;
    forkMetadataByMessageId?: Readonly<Record<string, unknown>>;
    planSteps?: TranscriptPlanSteps | null;
}): TranscriptTurn[] {
    return buildTranscriptTurnsCached({
        cache: null,
        messageIdsOldestFirst: opts.messageIdsOldestFirst,
        messagesById: opts.messagesById,
        pendingMessages: opts.pendingMessages,
        discardedMessages: opts.discardedMessages,
        groupToolCalls: opts.groupToolCalls,
        toolCallsGroupStrategy: opts.toolCallsGroupStrategy,
        forkBoundaryBeforeMessageIds: opts.forkBoundaryBeforeMessageIds,
        forkBoundarySignature: opts.forkBoundarySignature,
        forkMetadataByMessageId: opts.forkMetadataByMessageId,
        planSteps: opts.planSteps,
    }).turns;
}
