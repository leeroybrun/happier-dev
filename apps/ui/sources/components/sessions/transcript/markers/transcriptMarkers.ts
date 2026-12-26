import type { Message, TranscriptAccountActor } from '@happier-dev/session-core/messages';
import { readTurnChangeToolMetadataFromToolCall } from '@happier-dev/protocol/sessions/messages/canonicalTurnDiffTool';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import type { SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { readSessionStopTranscriptRecordV1 } from '@happier-dev/protocol/machines/guard/sessionGuardStateV1';
import { SESSION_HOST_LOST_TURN_ISSUE_CODE } from '@happier-dev/protocol/sessions/turns/sessionTurnMutationV1';
import type { SessionTurnV1 } from '@happier-dev/protocol/sessions/turns/sessionTurnV1';

import type { TranscriptMarker } from '@/components/sessions/chatListItems';
import type { TranscriptRowShellItem } from '@/components/sessions/transcript/measurement/transcriptRowShellSignature';
import { areServerAccountScopesEqual, type ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { findLast } from '@/utils/findLast';
import { isScreenReadCall, readTranscriptScreen, type TranscriptScreenRead } from './transcriptScreenReads';

/**
 * A settled turn's end, placed by its recorded transcript anchors: how long it ran from its recorded start to its
 * recorded end, and whether it finished or was stopped. A settled turn can be known before its closing
 * row is available.
 */
export type TranscriptTurnEndFact = Readonly<{
  turnId: string;
  startSeq: number | null;
  endSeq: number | null;
  /** The final reply, or a stopped turn's last prompt when it never answered: stands for a range end on an omitted row. */
  lastOwnRowSeq?: number;
  promptSeqs: readonly number[];
  lastAcceptedPromptSeq?: number;
  /** Where the next turn starts; rows between this turn's end anchor and it (its error, late tool rows) are still this turn's. */
  nextTurnStartSeq: number | null;
  outcome: 'worked' | 'stopped';
  /** The turn's host died mid-answer; `endSeq` is then its last prompt, the latest row known to be its own. */
  cutOff?: SessionRuntimeIssueV1;
  durationMs: number;
  endedAtMs: number;
}>;

/** What the transcript needs to place its markers; facts come from their owners, resolved by the root. */
export type TranscriptMarkerInputs = Readonly<{
  /** The creation operation's settled result, anchored to its exact first prompt. */
  creationReady?: Omit<Extract<TranscriptMarker, { type: 'machine-ready' }>, 'type'> | null;
  /** The Session's read cursor as captured when this surface was opened; null draws no divider. */
  newDividerAfterSeq: number | null;
  /** The Session's last row when this surface was opened, so "unread at the open" is the rows in between. */
  newDividerThroughSeq?: number | null;
  viewerScope: ServerAccountScope | null;
  /** Settled turns; only cut-off ones while "Show turn duration" is off. */
  turnEnds: readonly TranscriptTurnEndFact[];
  /** An exact applied record that the reducer omitted from the rows. */
  latestNonRenderableSeq?: number | null;
}>;

const EMPTY_TURN_ENDS: readonly TranscriptTurnEndFact[] = Object.freeze([]);
/** The shared formatter shows nothing below a second, so a sub-second turn draws no line. */
const SHORTEST_SHOWN_TURN_MS = 1_000;

function readSeq(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : null;
}

function readStartSeq(turn: SessionTurnV1): number | null {
  return readSeq(turn.transcriptAnchors?.startSeqInclusive) ?? readSeq(turn.transcriptAnchors?.startUserMessageSeq);
}

/** The Session's settled turns as turn-end facts, oldest end first. */
export function projectTranscriptTurnEnds(
  turns: readonly SessionTurnV1[] | null | undefined,
): readonly TranscriptTurnEndFact[] {
  if (!turns || turns.length === 0) return EMPTY_TURN_ENDS;
  type TurnEnd = Omit<TranscriptTurnEndFact, 'nextTurnStartSeq' | 'endSeq'> & { nextTurnStartSeq: number | null; endSeq: number | null };
  const orderedAnchors: { seq: number; start?: { fact: TurnEnd; replySeq: number | null }; end?: TurnEnd }[] = [];
  const facts: TurnEnd[] = [];
  for (const turn of turns) {
    // A running turn can also mark the boundary of a settled turn's rows.
    const startSeq = readStartSeq(turn);
    const startAnchor: (typeof orderedAnchors)[number] | null = startSeq === null ? null : { seq: startSeq };
    if (startAnchor) orderedAnchors.push(startAnchor);
    const outcome =
      turn.status === 'completed'
        ? 'worked'
        : turn.status === 'cancelled' || turn.status === 'failed'
          ? 'stopped'
          : null;
    if (!outcome || typeof turn.terminalAt !== 'number') continue;
    const durationMs = turn.terminalAt - turn.startedAt;
    if (!Number.isFinite(durationMs) || durationMs < 0) continue;
    const anchors = turn.transcriptAnchors;
    const finalAssistantSeq = readSeq(anchors?.finalAssistantMessageSeq);
    const cutOff = turn.lastRuntimeIssue?.code === SESSION_HOST_LOST_TURN_ISSUE_CODE ? turn.lastRuntimeIssue : null;
    const endSeq = readSeq(anchors?.endSeqInclusive) ?? finalAssistantSeq
      ?? (cutOff ? readSeq(anchors?.userMessageSeqs?.at(-1)) ?? startSeq : null);
    const firstPromptSeq = anchors?.startUserMessageSeq;
    const otherPromptSeqs = anchors?.userMessageSeqs ?? [];
    const promptSeqs = firstPromptSeq !== undefined ? [firstPromptSeq, ...otherPromptSeqs]
      : otherPromptSeqs.length > 0 ? otherPromptSeqs
      : startSeq !== null ? [startSeq] : [];
    const lastAcceptedPromptSeq = turn.status === 'cancelled' ? readSeq(anchors?.userMessageSeqs?.at(-1)) : null;
    const lastOwnRowSeq = finalAssistantSeq ?? (outcome === 'stopped' ? readSeq(promptSeqs.at(-1)) : null);
    const fact: TurnEnd = {
      turnId: turn.turnId,
      startSeq,
      endSeq,
      ...(lastOwnRowSeq !== null && lastOwnRowSeq !== endSeq ? { lastOwnRowSeq } : {}),
      promptSeqs,
      ...(lastAcceptedPromptSeq !== null ? { lastAcceptedPromptSeq } : {}),
      nextTurnStartSeq: null,
      outcome,
      ...(cutOff ? { cutOff } : {}),
      durationMs,
      endedAtMs: turn.terminalAt,
    };
    facts.push(fact);
    if (startAnchor) startAnchor.start = { fact, replySeq: finalAssistantSeq };
    if (endSeq !== null) orderedAnchors.push({ seq: Math.max(startSeq ?? endSeq, endSeq), end: fact });
  }
  if (facts.length === 0) return EMPTY_TURN_ENDS;
  // Walk newest to oldest. Process an end before starts at the same seq so only a strictly later start counts.
  let nextStart: number | null = null;
  for (const anchor of orderedAnchors.sort((left, right) =>
    right.seq - left.seq || Number(right.end !== undefined) - Number(left.end !== undefined))) {
    if (anchor.end) {
      anchor.end.nextTurnStartSeq = nextStart;
      continue;
    }
    // A prompt that interrupts a turn is recorded before that turn's end; the turn still ends above it.
    if (anchor.start && nextStart !== null && nextStart > anchor.seq) {
      const { fact, replySeq } = anchor.start;
      if (fact.endSeq !== null && nextStart <= fact.endSeq) {
        fact.endSeq = replySeq !== null && replySeq < nextStart ? replySeq : nextStart - 1;
        fact.nextTurnStartSeq = nextStart;
      }
    }
    nextStart = anchor.seq;
  }
  return facts.sort((left, right) => (left.endSeq ?? Infinity) - (right.endSeq ?? Infinity));
}

function hasClosingLine(fact: TranscriptTurnEndFact): fact is TranscriptTurnEndFact & { endSeq: number } {
  return fact.endSeq !== null && fact.durationMs >= SHORTEST_SHOWN_TURN_MS;
}

type SeqBlock = {
  first: number;
  last: number;
  minSeq: number;
  maxSeq: number;
  prompt: boolean;
  viewerPrompt: boolean;
  /** The note that the whole Session was stopped: it follows the turn, it is not one of its rows. */
  sessionStop?: boolean;
  memberSeqs?: readonly number[];
};

function markerItem(
  id: string,
  marker: TranscriptMarker,
  windowAnchorSeq?: number,
): Extract<TranscriptRowShellItem, { kind: 'transcript-marker' }> {
  return { kind: 'transcript-marker', id, marker, windowAnchorSeq };
}

function blockRepresentsSeq(block: SeqBlock, seq: number): boolean {
  return block.minSeq === seq || block.memberSeqs?.includes(seq) === true;
}

/** Index of the last block starting at or before `seq`, including a group spanning it. */
function lastBlockStartingAtOrBefore(blocks: readonly SeqBlock[], seq: number): number {
  let low = 0;
  let high = blocks.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (blocks[middle]!.minSeq <= seq) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/**
 * A conversation the Home doesn't keep has no row numbers. Its Agent and the host that records the turns run on one
 * computer, so the last row written during a turn closes it; a turn stopped before a word closes at its own prompt.
 * A message that interrupts a turn is written before the turn ends, so a stopped turn closes above it.
 */
function lastRowsOfTurnsByTime(
  items: readonly TranscriptRowShellItem[],
  turnEnds: readonly TranscriptTurnEndFact[],
  getMessageById: (messageId: string) => Message | null,
): readonly { index: number; fact: TranscriptTurnEndFact }[] {
  const rows: { index: number; at: number; prompt: boolean }[] = [];
  let groupAt: number | null = null;
  items.forEach((item, index) => {
    if (item.kind === 'message') {
      const message = getMessageById(item.messageId);
      if (message && !isStopRecord(message)) rows.push({ index, at: message.createdAt, prompt: message.kind === 'user-text' });
    } else if (item.kind === 'tool-group-header') {
      groupAt = item.toolMessageIds.reduce<number | null>((at, id) => getMessageById(id)?.createdAt ?? at, null);
    } else if (item.kind === 'tool-group-footer' && groupAt !== null) {
      rows.push({ index, at: groupAt, prompt: false });
    }
  });
  const closed: { index: number; fact: TranscriptTurnEndFact }[] = [];
  let previousEndedAtMs = 0;
  for (const fact of [...turnEnds].sort((left, right) => left.endedAtMs - right.endedAtMs)) {
    const after = previousEndedAtMs;
    const ofTurn = (row: (typeof rows)[number] | undefined) => row !== undefined
      && (row.at >= fact.endedAtMs - fact.durationMs || (row.prompt && row.at > after));
    let row = findLast(rows, ({ at }) => at <= fact.endedAtMs);
    if (fact.outcome === 'stopped') {
      while (row?.prompt && ofTurn(rows[rows.indexOf(row) - 1])) row = rows[rows.indexOf(row) - 1];
    }
    if (row && ofTurn(row)) closed.push({ index: row.index, fact });
    previousEndedAtMs = fact.endedAtMs;
  }
  return closed;
}

const isStopRecord = (message: Message) => message.kind === 'agent-event' && message.event.type === 'task-lifecycle';

/** The stop records whose turn `lines` already ends with "Stopped after". Both lists are in time order. */
function stopRecordsToldByLine(
  records: readonly { index: number; at: number }[],
  turnEnds: readonly TranscriptTurnEndFact[],
  lines: ReadonlySet<string>,
): ReadonlySet<number> {
  const told = new Set<number>();
  const stopped = turnEnds.filter((fact) => fact.outcome === 'stopped').sort((left, right) => left.endedAtMs - right.endedAtMs);
  let nearest = 0;
  for (const { index, at } of records) {
    while (stopped[nearest + 1] && Math.abs(stopped[nearest + 1]!.endedAtMs - at) <= Math.abs(stopped[nearest]!.endedAtMs - at)) nearest += 1;
    const turn = stopped[nearest];
    // A record from before the turn began belongs to a turn the Home never recorded.
    if (turn && at >= turn.endedAtMs - turn.durationMs && lines.has(turn.turnId)) told.add(index);
  }
  return told;
}

/** Rows that hold no screen read and never will. A row keeps its identity while its turn is unchanged. */
const rowsWithoutScreenRead = new WeakSet<TranscriptRowShellItem>();

function holdsScreenRead(item: TranscriptRowShellItem, getMessageById: (messageId: string) => Message | null): boolean {
  if (item.kind !== 'message' && item.kind !== 'tool-group-header') return false;
  if (rowsWithoutScreenRead.has(item)) return false;
  let settled = true;
  for (const messageId of item.kind === 'message' ? [item.messageId] : item.toolMessageIds) {
    const message = getMessageById(messageId);
    if (message?.kind === 'tool-call' && isScreenReadCall(message.tool)) return true;
    // A row still loading, or a call whose input is still arriving, is read again next time.
    if (!message || (message.kind === 'tool-call' && message.tool.state === 'running')) settled = false;
  }
  if (settled) rowsWithoutScreenRead.add(item);
  return false;
}

/**
 * Places the transcript's quiet markers between its rows (one pass over the rows, linear and turns layouts
 * alike since both arrive here as rows):
 *
 * - "New" before the first row beyond the opened read cursor, and not past the last row at the open (a reply
 *   arriving while the person reads is not New), that was not authored by the viewer as a
 *   prompt, only when some read row precedes it (a divider needs read history above it).
 * - Each settled turn's duration line after the turn's last row, or directly above the turn's own
 *   changes card when that card is in the transcript, so the line and the card read as one turn end. A
 *   turn's last row is the last one before the next prompt, the Session's own stop or the next turn's start: its error row and any
 *   tool rows recorded after its end anchor still belong to it. The end anchor must be represented
 *   by a row, a group member, or loaded coverage for an absorbed row. Rows without a number are matched by time.
 *   A stopped turn's own stop record is left out where its line stands: a message that interrupted the turn is stored
 *   before that record, which would then read as if the message had been stopped.
 * - A turn whose host died says so after its last row, in place of the duration line. Its end was never recorded,
 *   so in a page of older history it waits until the row after the turn is loaded too.
 * - "Screen changed" where the agent's reads of one person's screen name another screen than the read before:
 *   above the prompt that asked from there, or above the read itself when the screen moved mid-turn.
 *
 * Rows carry their message `seq`; rows from a fork's ancestor context count from another Session's origin
 * and are skipped. Returns `items` itself when nothing is placed.
 */
export function insertTranscriptMarkers(params: TranscriptMarkerInputs & Readonly<{
  items: readonly TranscriptRowShellItem[];
  sessionId: string;
  getMessageById: (messageId: string) => Message | null;
  isSeqRangeLoaded?: (fromInclusive: number, toInclusive: number) => boolean;
}>): readonly TranscriptRowShellItem[] {
  const { items, sessionId, getMessageById, newDividerAfterSeq, newDividerThroughSeq, viewerScope, turnEnds, latestNonRenderableSeq, isSeqRangeLoaded, creationReady } = params;
  if (items.length === 0) return items;
  // Most lists have nothing to mark. Then only rows not seen before are read.
  if (newDividerAfterSeq === null && turnEnds.length === 0 && !creationReady
    && !items.some((item) => holdsScreenRead(item, getMessageById))) return items;

  const blocks: SeqBlock[] = [];
  const promptBlocks: SeqBlock[] = [];
  const changesRowByTurnId = new Map<string, { index: number; seq: number }>();
  let creationRow: { index: number; seq: number | null } | null = null;
  const stopRecords: { index: number; at: number }[] = [];
  let openGroup: { groupId: string; first: number; minSeq: number; maxSeq: number; memberSeqs: number[] } | null = null;
  const screenMoves: { index: number; seq: number; messageId: string; from: string; to: string }[] = [];
  let prompt: { index: number; seq: number; actor: TranscriptAccountActor | null } | null = null;
  let lastScreen: { index: number; screen: TranscriptScreenRead; actor: TranscriptAccountActor | null } | null = null;
  const followScreen = (message: Message | null, index: number, seq: number) => {
    const screen = message?.kind === 'tool-call' && message.tool ? readTranscriptScreen(message.tool) : null;
    if (!message || screen === null) return;
    const actor = prompt?.actor ?? null;
    const samePerson = lastScreen !== null && (lastScreen.actor === actor || areServerAccountScopesEqual(lastScreen.actor, actor));
    const last = lastScreen?.screen;
    // One record under a new name is a rename, not a move.
    const renamed = last?.reference !== undefined && screen.reference !== undefined && sameStrictJsonValue(last.reference, screen.reference);
    if (lastScreen && last && samePerson && last.label !== screen.label && !renamed) {
      const anchor = prompt && prompt.index > lastScreen.index ? prompt : { index, seq };
      screenMoves.push({ index: anchor.index, seq: anchor.seq, messageId: message.id, from: last.label, to: screen.label });
    }
    lastScreen = { index, screen, actor };
  };
  const isForeign = (item: { originSessionId?: string; isReadOnlyContext?: boolean }) =>
    item.isReadOnlyContext === true || (item.originSessionId !== undefined && item.originSessionId !== sessionId);

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    if (item.kind === 'message') {
      if (isForeign(item)) continue;
      const message = getMessageById(item.messageId);
      if (creationReady && creationRow === null && message?.kind === 'user-text' && message.localId === creationReady.firstTurnLocalId) {
        creationRow = { index, seq: item.seq };
      }
      if (message && isStopRecord(message)) stopRecords.push({ index, at: message.createdAt });
      if (item.seq === null) continue;
      if (turnEnds.length > 0 && message?.kind === 'tool-call' && message.tool?.name === 'Diff') {
        const changes = readTurnChangeToolMetadataFromToolCall(message.tool);
        if (changes) changesRowByTurnId.set(changes.turnId, { index, seq: item.seq });
      }
      const isPrompt = message?.kind === 'user-text';
      if (isPrompt) prompt = { index, seq: item.seq, actor: message.accountActor ?? null };
      else followScreen(message, index, item.seq);
      const block = {
        first: index, last: index, minSeq: item.seq, maxSeq: item.seq, prompt: isPrompt,
        viewerPrompt: newDividerAfterSeq !== null && isPrompt && areServerAccountScopesEqual(message.accountActor, viewerScope),
        sessionStop: message?.kind === 'agent-event' && readSessionStopTranscriptRecordV1(message.event) !== null,
      };
      blocks.push(block);
      if (isPrompt && turnEnds.length > 0) promptBlocks.push(block);
      continue;
    }
    if (item.kind === 'tool-group-header') {
      openGroup = null;
      if (isForeign(item)) continue;
      let minSeq = Number.POSITIVE_INFINITY;
      let maxSeq = Number.NEGATIVE_INFINITY;
      const memberSeqs: number[] = [];
      for (const toolMessageId of item.toolMessageIds) {
        const member = getMessageById(toolMessageId);
        const seq = readSeq(member?.seq);
        if (seq === null) continue;
        followScreen(member, index, seq);
        memberSeqs.push(seq);
        if (seq < minSeq) minSeq = seq;
        if (seq > maxSeq) maxSeq = seq;
      }
      if (minSeq <= maxSeq) {
        openGroup = { groupId: item.groupId, first: index, minSeq, maxSeq, memberSeqs };
      }
      continue;
    }
    if (item.kind === 'tool-group-footer' && openGroup?.groupId === item.groupId) {
      blocks.push({
        first: openGroup.first, last: index, minSeq: openGroup.minSeq, maxSeq: openGroup.maxSeq,
        prompt: false, viewerPrompt: false, memberSeqs: openGroup.memberSeqs,
      });
      openGroup = null;
    }
  }
  const closedByTime = blocks.length === 0 && turnEnds.length > 0 ? lastRowsOfTurnsByTime(items, turnEnds, getMessageById) : [];
  if (blocks.length === 0 && creationRow === null && closedByTime.length === 0) return items;

  const before = new Map<number, TranscriptRowShellItem[]>();
  const after = new Map<number, TranscriptRowShellItem[]>();
  const place = (target: Map<number, TranscriptRowShellItem[]>, index: number, item: TranscriptRowShellItem) => {
    const list = target.get(index);
    if (list) list.push(item);
    else target.set(index, [item]);
  };

  if (newDividerAfterSeq !== null && blocks.length > 0 && blocks[0]!.maxSeq <= newDividerAfterSeq) {
    const firstUnread = blocks.findIndex((block) => block.maxSeq > newDividerAfterSeq
      && (newDividerThroughSeq == null || block.minSeq <= newDividerThroughSeq) && !block.viewerPrompt);
    if (firstUnread > 0) place(before, blocks[firstUnread]!.first, markerItem('transcript-marker:new', { type: 'new' }));
  }

  const turnLines = new Set<string>();
  for (const { index, fact } of closedByTime) {
    if (!fact.cutOff && fact.durationMs < SHORTEST_SHOWN_TURN_MS) continue;
    if (!fact.cutOff) turnLines.add(fact.turnId);
    place(after, index, markerItem(`transcript-marker:turn-end:${fact.turnId}`, fact.cutOff
      ? { type: 'turn-cut-off', issue: fact.cutOff }
      : { type: 'turn-end', outcome: fact.outcome, durationMs: fact.durationMs, joinsChanges: false }));
  }
  for (const fact of closedByTime.length > 0 ? EMPTY_TURN_ENDS : turnEnds) {
    let until = fact.nextTurnStartSeq ?? Number.POSITIVE_INFINITY;
    if (fact.cutOff && fact.endSeq !== null) {
      let last = lastBlockStartingAtOrBefore(blocks, fact.endSeq);
      while (blocks[last + 1] && !blocks[last + 1]!.prompt && !blocks[last + 1]!.sessionStop && blocks[last + 1]!.minSeq < until) last += 1;
      const row = blocks[last];
      const following = blocks[last + 1];
      if (!row || row.maxSeq < fact.endSeq) continue;
      if (isSeqRangeLoaded?.(row.minSeq, row.minSeq) && !(following && isSeqRangeLoaded(row.minSeq, following.minSeq))) continue;
      place(after, row.last, markerItem(`transcript-marker:turn-end:${fact.turnId}`, { type: 'turn-cut-off', issue: fact.cutOff }, row.minSeq));
      continue;
    }
    if (!hasClosingLine(fact)) continue;
    // A replacement may already be visible while the next running turn has yet to publish its anchors.
    if (fact.lastAcceptedPromptSeq !== undefined) {
      const replacement = promptBlocks[lastBlockStartingAtOrBefore(promptBlocks, fact.lastAcceptedPromptSeq) + 1];
      if (replacement) until = Math.min(until, replacement.minSeq);
    }
    let closingSeq = Math.min(fact.endSeq, until - 1);
    let blockIndex = lastBlockStartingAtOrBefore(blocks, closingSeq);
    const endBlock = blocks[blockIndex];
    if (
      !endBlock
      || (!blockRepresentsSeq(endBlock, closingSeq)
        && closingSeq !== latestNonRenderableSeq
        && !isSeqRangeLoaded?.(Math.min(endBlock.maxSeq, closingSeq), closingSeq))
    ) {
      // On the tail, the turn's exact last row can stand for a range end on an omitted record.
      // A historical window still waits for its loaded range to reach the recorded end.
      if (fact.lastOwnRowSeq === undefined || isSeqRangeLoaded?.(fact.lastOwnRowSeq, fact.lastOwnRowSeq)) continue;
      closingSeq = fact.lastOwnRowSeq;
      blockIndex = lastBlockStartingAtOrBefore(blocks, closingSeq);
      const replyBlock = blocks[blockIndex];
      if (!replyBlock || !blockRepresentsSeq(replyBlock, closingSeq)) continue;
    }
    const anchoredBlock = blocks[blockIndex]!;
    if (fact.startSeq !== null && anchoredBlock.maxSeq < fact.startSeq) continue;

    // A retained tail row can still be in the source after a jump. When closing in
    // the historical window, place the line among the blocks that window can show.
    const closesInWindow = isSeqRangeLoaded?.(closingSeq, closingSeq) === true;
    const fitsWindow = (seq: number) => !closesInWindow || isSeqRangeLoaded?.(seq, seq) === true;
    if (!fitsWindow(anchoredBlock.minSeq)) continue;
    const id = `transcript-marker:turn-end:${fact.turnId}`;
    turnLines.add(fact.turnId);
    const changesRow = changesRowByTurnId.get(fact.turnId);
    if (changesRow && changesRow.seq < until && fitsWindow(changesRow.seq)) {
      place(before, changesRow.index, markerItem(id, {
        type: 'turn-end', outcome: fact.outcome, durationMs: fact.durationMs, joinsChanges: true,
      }, closingSeq));
      continue;
    }
    for (let next = blocks[blockIndex + 1]; next; next = blocks[blockIndex + 1]) {
      if (next.prompt || next.sessionStop || next.minSeq >= until || !fitsWindow(next.minSeq)) break;
      blockIndex += 1;
    }
    place(after, blocks[blockIndex]!.last, markerItem(id, {
      type: 'turn-end', outcome: fact.outcome, durationMs: fact.durationMs, joinsChanges: false,
    }, closingSeq));
  }
  for (const move of screenMoves) {
    place(before, move.index, markerItem(`transcript-marker:screen:${move.messageId}`, {
      type: 'screen-changed', from: move.from, to: move.to,
    }, move.seq));
  }
  if (creationReady && creationRow !== null) {
    place(before, creationRow.index, markerItem(`transcript-marker:machine-ready:${creationReady.operationId}`, {
      type: 'machine-ready', ...creationReady,
    }, creationRow.seq ?? undefined));
  }
  if (before.size === 0 && after.size === 0) return items;

  const told = stopRecords.length > 0 ? stopRecordsToldByLine(stopRecords, turnEnds, turnLines) : null;
  const output: TranscriptRowShellItem[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const ahead = before.get(index);
    if (ahead) output.push(...ahead);
    if (!told?.has(index)) output.push(items[index]!);
    const behind = after.get(index);
    if (behind) output.push(...behind);
  }
  return output;
}
