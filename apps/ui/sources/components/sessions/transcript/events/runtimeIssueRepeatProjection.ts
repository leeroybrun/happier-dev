import * as React from 'react';
import type { Message } from '@happier-dev/session-core/messages';
import type { TranscriptWorkflowRunStarts } from '@/sync/store/latestWorkerUpdates';
import { isWorkflowRunNoticeRepresentedByStart } from '../turnGrouping/workflowTranscriptTurns';

import {
  filterVisibleContextCompactionLifecycleMessageIds,
  readContextCompactionLifecycleId,
} from './contextCompactionLifecycleProjection';
import {
  isRuntimeIssueMessageMeta,
  readRuntimeIssueMessageMeta,
} from './runtimeIssueMessage';
import { createSpokenTurnRepeatReader } from './spokenTurnRepeat';
import { isEmbedWindowContext } from '@/embed/isEmbedWindowContext';
import { filterVisitorTranscriptMessageIds } from './visitorTranscriptRows';
import type { PendingMessage } from '@/sync/domains/state/storageTypes';
import { pendingDeliveryWaitsForOwnerInEmbed } from '@/components/sessions/pending/pendingMessageVisualState';

export type TranscriptRuntimeIssueRepeatCountByMessageId = Readonly<
  Record<string, number>
>;

const EMPTY_REPEAT_COUNTS: TranscriptRuntimeIssueRepeatCountByMessageId =
  Object.freeze({});

type CachedTranscriptVisibilityProjection = Readonly<{
  messageIdsOldestFirst: readonly string[];
  workflowRunStarts: TranscriptWorkflowRunStarts | undefined;
  pendingMessages: readonly PendingMessage[] | undefined;
  visible: string[];
  counts: TranscriptRuntimeIssueRepeatCountByMessageId;
}>;

const visibilityProjectionCacheByMessages = new WeakMap<
  Readonly<Record<string, Message>>,
  CachedTranscriptVisibilityProjection
>();

/** Two failure rows repeat each other when they say the same thing for the same typed cause. */
function readRuntimeIssueRepeatKey(
  message: Message | undefined,
): string | null {
  if (
    message?.kind !== 'agent-text' ||
    message.isThinking === true ||
    !isRuntimeIssueMessageMeta(message.meta)
  )
    return null;
  const issue = readRuntimeIssueMessageMeta(message.meta);
  return JSON.stringify([
    issue?.code ?? message.meta?.runtimeIssueCode ?? null,
    issue?.source ?? null,
    message.text,
  ]);
}

/**
 * A run of identical runtime failure rows with nothing visible between them (a Session that failed the
 * same way turn after turn) reads as one row: the latest, carrying the run's size. The persisted rows
 * are untouched; only which of them is drawn is decided here.
 */
function collectHiddenTranscriptRows(
  visibleMessageIdsOldestFirst: readonly string[],
  messagesById: Readonly<Record<string, Message>>,
  workflowRunStarts?: TranscriptWorkflowRunStarts,
): Readonly<{
  hidden: ReadonlySet<string>;
  counts: TranscriptRuntimeIssueRepeatCountByMessageId;
}> | null {
  let hidden: Set<string> | null = null;
  let counts: Record<string, number> | null = null;
  let previousKey: string | null = null;
  let previousId: string | null = null;
  let runLength = 0;
  const readSpokenTurnRepeat = createSpokenTurnRepeatReader();
  for (const messageId of visibleMessageIdsOldestFirst) {
    const message = messagesById[messageId];
    if (isWorkflowRunNoticeRepresentedByStart(message, workflowRunStarts, messagesById)) {
      (hidden ??= new Set()).add(messageId);
    }
    const spokenRepeat = readSpokenTurnRepeat(message);
    if (spokenRepeat !== null) (hidden ??= new Set()).add(spokenRepeat);
    const key = readRuntimeIssueRepeatKey(message);
    if (key !== null && key === previousKey && previousId !== null) {
      (hidden ??= new Set()).add(previousId);
      runLength += 1;
      counts ??= {};
      delete counts[previousId];
      counts[messageId] = runLength;
    } else {
      runLength = 1;
    }
    previousKey = key;
    previousId = messageId;
  }
  return hidden ? { hidden, counts: counts ?? EMPTY_REPEAT_COUNTS } : null;
}

function resolveTranscriptVisibilityProjection(
  messageIdsOldestFirst: readonly string[],
  messagesById: Readonly<Record<string, Message>>,
  workflowRunStarts?: TranscriptWorkflowRunStarts,
  pendingMessages?: readonly PendingMessage[] | null,
): CachedTranscriptVisibilityProjection {
  const embed = isEmbedWindowContext();
  const visitorPending = embed && pendingMessages?.length ? pendingMessages : undefined;
  const cached = visibilityProjectionCacheByMessages.get(messagesById);
  if (
    cached
    && cached.messageIdsOldestFirst === messageIdsOldestFirst
    && cached.workflowRunStarts === workflowRunStarts
    && cached.pendingMessages === visitorPending
  ) {
    return cached;
  }
  // A visitor's frame starts from the rows a visitor may read.
  const readableIds = embed ? filterVisitorTranscriptMessageIds(messageIdsOldestFirst, messagesById) : messageIdsOldestFirst;
  let waitingDiagnosticLocalIds: Set<string> | undefined;
  for (const pending of visitorPending ?? []) {
    if (pending.localId && pending.pendingDeliveryStatus === 'blocked' && pendingDeliveryWaitsForOwnerInEmbed(pending)) {
      // The runtime failure projector persists input-rejected diagnostics under this input-local ID.
      (waitingDiagnosticLocalIds ??= new Set()).add(`${pending.localId}:runtime_issue`);
    }
  }
  const candidateIds = waitingDiagnosticLocalIds ? readableIds.filter(id => {
    const message = messagesById[id];
    return message?.kind !== 'agent-text' || !message.localId
      || !waitingDiagnosticLocalIds.has(message.localId)
      || readRuntimeIssueMessageMeta(message.meta)?.inputRejected !== true;
  }) : readableIds;

  let hasContextCompactionLifecycle = false;
  let hidden: Set<string> | null = null;
  let counts: Record<string, number> | null = null;
  let previousKey: string | null = null;
  let previousId: string | null = null;
  let runLength = 0;
  const readSpokenTurnRepeat = createSpokenTurnRepeatReader();

  for (let index = 0; index < candidateIds.length; index += 1) {
    const messageId = candidateIds[index]!;
    const message = messagesById[messageId];
    if (message && readContextCompactionLifecycleId(message) !== null) {
      hasContextCompactionLifecycle = true;
      break;
    }
    if (isWorkflowRunNoticeRepresentedByStart(message, workflowRunStarts, messagesById)) {
      (hidden ??= new Set()).add(messageId);
    }
    const spokenRepeat = readSpokenTurnRepeat(message);
    if (spokenRepeat !== null) (hidden ??= new Set()).add(spokenRepeat);
    const key = readRuntimeIssueRepeatKey(message);
    if (key !== null && key === previousKey && previousId !== null) {
      (hidden ??= new Set()).add(previousId);
      runLength += 1;
      counts ??= {};
      delete counts[previousId];
      counts[messageId] = runLength;
    } else {
      runLength = 1;
    }
    previousKey = key;
    previousId = messageId;
  }

  let visible: string[];
  let resolvedCounts: TranscriptRuntimeIssueRepeatCountByMessageId;
  if (hasContextCompactionLifecycle) {
    const compactionVisible = filterVisibleContextCompactionLifecycleMessageIds(
      candidateIds,
      messagesById,
    );
    const runs = collectHiddenTranscriptRows(compactionVisible, messagesById, workflowRunStarts);
    visible = runs
      ? compactionVisible.filter((messageId) => !runs.hidden.has(messageId))
      : compactionVisible;
    resolvedCounts = runs?.counts ?? EMPTY_REPEAT_COUNTS;
  } else {
    visible = hidden
      ? candidateIds.filter((messageId) => !hidden!.has(messageId))
      : candidateIds.slice();
    resolvedCounts = counts ?? EMPTY_REPEAT_COUNTS;
  }

  const projection: CachedTranscriptVisibilityProjection = {
    messageIdsOldestFirst,
    workflowRunStarts,
    pendingMessages: visitorPending,
    visible,
    counts: resolvedCounts,
  };
  visibilityProjectionCacheByMessages.set(messagesById, projection);
  return projection;
}

/** The transcript's one row-visibility decision for committed messages, shared by linear and turn grouping. */
export function filterVisibleTranscriptMessageIds(
  messageIdsOldestFirst: readonly string[],
  messagesById: Readonly<Record<string, Message>>,
  workflowRunStarts?: TranscriptWorkflowRunStarts,
  pendingMessages?: readonly PendingMessage[] | null,
): string[] {
  return resolveTranscriptVisibilityProjection(
    messageIdsOldestFirst,
    messagesById,
    workflowRunStarts,
    pendingMessages,
  ).visible;
}

/** How many identical failures the drawn row of each repeated run stands for (absent for a single failure). */
export function resolveTranscriptRuntimeIssueRepeatCountByMessageId(
  input: Readonly<{
    messageIdsOldestFirst: readonly string[];
    messagesById: Readonly<Record<string, Message>>;
    workflowRunStarts?: TranscriptWorkflowRunStarts;
    pendingMessages?: readonly PendingMessage[];
  }>,
): TranscriptRuntimeIssueRepeatCountByMessageId {
  return resolveTranscriptVisibilityProjection(
    input.messageIdsOldestFirst,
    input.messagesById,
    input.workflowRunStarts,
    input.pendingMessages,
  ).counts;
}

/** The transcript root's repeat counts, read only by failure rows. */
export const TranscriptRuntimeIssueRepeatCountsContext = React.createContext<TranscriptRuntimeIssueRepeatCountByMessageId>(EMPTY_REPEAT_COUNTS);

export function useTranscriptRuntimeIssueRepeatCount(messageId: string): number | null {
    const count = React.useContext(TranscriptRuntimeIssueRepeatCountsContext)[messageId];
    return typeof count === 'number' && count > 1 ? count : null;
}
