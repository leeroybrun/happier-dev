import { describe, expect, it, vi } from 'vitest';
import { buildSessionStopTranscriptEventV1 } from '@happier-dev/protocol/machines/guard/sessionGuardStateV1';
import type { Message, TranscriptAccountActor } from '@happier-dev/session-core/messages';
import { CURRENT_UI_CONTEXT_READ_ACTION_ID } from '@happier-dev/protocol/actions/actionIds';
import { SESSION_HOST_LOST_TURN_ISSUE_CODE } from '@happier-dev/protocol/sessions/turns/sessionTurnMutationV1';
import type { SessionTurnV1 } from '@happier-dev/protocol/sessions/turns/sessionTurnV1';

import type { TranscriptRowShellItem } from '@/components/sessions/transcript/measurement/transcriptRowShellSignature';
import { buildTranscriptTurnUnits } from '@/components/sessions/transcript/turnGrouping/buildTranscriptTurnUnits';
import { projectTranscriptPlanSteps } from '@/components/sessions/transcript/planSteps/transcriptPlanSteps';
import { buildTranscriptTurns } from '@/components/sessions/transcript/turnGrouping/buildTranscriptTurns';
import {
  insertTranscriptMarkers,
  projectTranscriptTurnEnds,
} from './transcriptMarkers';

const viewer = { v: 1, profile: null, serverId: 'home', accountId: 'viewer' } satisfies TranscriptAccountActor;
const user = (seq: number, accountActor?: TranscriptAccountActor): Message => ({
  kind: 'user-text',
  id: `m${seq}`,
  localId: null,
  seq,
  createdAt: seq,
  accountActor,
  text: `prompt ${seq}`,
});
const agent = (seq: number): Message => ({
  kind: 'agent-text',
  id: `m${seq}`,
  localId: null,
  seq,
  createdAt: seq,
  text: `reply ${seq}`,
});
const tool = (seq: number, name: string, input: unknown = {}): Message =>
  ({
    kind: 'tool-call',
    id: `m${seq}`,
    localId: null,
    seq,
    createdAt: seq,
    children: [],
    tool: {
      id: `t${seq}`,
      name,
      state: 'completed',
      createdAt: seq,
      startedAt: seq,
      completedAt: seq,
      description: null,
      input,
      result: null,
    },
  }) as Message;
const turnDiff = (seq: number, turnId: string) =>
  tool(seq, 'Diff', {
    _happier: {
      v: 2,
      protocol: 'claude',
      rawToolName: 'Diff',
      canonicalToolName: 'Diff',
      sessionChangeScope: 'turn',
      sessionId: 's1',
      turnId,
      provider: 'claude',
      source: 'scm_checkpoint',
      confidence: 'exact',
      turnStatus: 'completed',
      seqRange: { startSeqInclusive: 1, endSeqInclusive: seq },
    },
    files: [
      {
        file_path: 'a.ts',
        source: 'scm_checkpoint',
        unified_diff: '@@ -1 +1 @@\n-old\n+new\n',
      },
    ],
  });

/** The rows both layouts hand to the marker stage: real turn grouping, then real unit decomposition. */
function rowsFor(messages: readonly Message[], planSteps?: Parameters<typeof buildTranscriptTurns>[0]['planSteps']) {
  const byId = Object.fromEntries(
    messages.map((message) => [message.id, message]),
  );
  const turns = buildTranscriptTurns({
    messageIdsOldestFirst: messages.map((m) => m.id),
    messagesById: byId,
    groupToolCalls: true,
    toolCallsGroupStrategy: planSteps ? 'by_plan_step' : 'consecutive_tools',
    planSteps,
  });
  const rows = buildTranscriptTurnUnits({
    items: turns.map((turn) => ({ kind: 'turn' as const, id: turn.id, turn })),
    getMessageById: (id) => byId[id] ?? null,
    isGroupExpanded: () => false,
    collapsedPreviewCount: 0,
  });
  return { rows, getMessageById: (id: string) => byId[id] ?? null };
}
const shape = (rows: readonly { kind: string; id: string }[]) =>
  rows.map((row) =>
    row.kind === 'transcript-marker'
      ? row.id
      : row.kind === 'message'
        ? row.id.replace(/^msg:/, '')
        : row.kind,
  );

const screenRead = (seq: number, label: string, reference?: { artifactId: string }): Message => {
  const read = tool(seq, 'mcp__happier__action_execute', { actionId: CURRENT_UI_CONTEXT_READ_ACTION_ID, input: {} });
  if (read.kind !== 'tool-call') throw new Error('expected a tool call');
  return { ...read, tool: { ...read.tool, result: { ok: true, result: {
    navigation: { area: 'design', screen: 'editor', title: 'Studio' }, entity: { kind: 'document', label, ...(reference ? { reference } : {}) }, commands: [],
  } } } };
};

describe('transcript markers', () => {
  it('marks a change of screen above the prompt that asked from it, and never between two people', () => {
    const teammate = { ...viewer, accountId: 'teammate' };
    const place = (messages: readonly Message[]) => {
      const { rows, getMessageById } = rowsFor(messages);
      return insertTranscriptMarkers({ items: rows, getMessageById, sessionId: 's1',
        turnEnds: [], viewerScope: viewer, newDividerAfterSeq: null });
    };
    const moved = place([
      user(1, viewer), screenRead(2, 'Launch carousel'), agent(3),
      user(4, viewer), screenRead(5, 'Launch carousel'), agent(6),
      user(7, viewer), screenRead(8, 'Launch announcement'), agent(9),
    ]);
    const marks = moved.filter(row => row.kind === 'transcript-marker');
    expect(marks).toMatchObject([{ marker: { type: 'screen-changed', from: 'Launch carousel', to: 'Launch announcement' } }]);
    expect(moved[moved.indexOf(marks[0]!) + 1]).toMatchObject({ kind: 'message', messageId: 'm7' });

    // Naming the open document is not a move; opening another document is.
    const untitled = { artifactId: 'doc-1' };
    const renamed = [user(1, viewer), screenRead(2, 'Untitled', untitled), user(4, viewer), screenRead(5, 'Launch', untitled)];
    expect(place(renamed).some(row => row.kind === 'transcript-marker')).toBe(false);
    expect(place([...renamed, user(7, viewer), screenRead(8, 'Roadmap', { artifactId: 'doc-2' })])
      .filter(row => row.kind === 'transcript-marker')).toMatchObject([{ marker: { from: 'Launch', to: 'Roadmap' } }]);

    // Another person's screen is not a move of yours.
    expect(place([
      user(1, viewer), screenRead(2, 'Launch carousel'), agent(3),
      user(4, teammate), screenRead(5, 'Launch announcement'), agent(6),
    ]).some(row => row.kind === 'transcript-marker')).toBe(false);

    const refused = { ...screenRead(5, 'Launch announcement') } as Extract<Message, { kind: 'tool-call' }>;
    expect(place([
      user(1, viewer), screenRead(2, 'Launch carousel'), user(4, viewer),
      { ...refused, tool: { ...refused.tool, result: { ok: false, errorCode: 'unavailable' } } },
    ]).some(row => row.kind === 'transcript-marker')).toBe(false);
  });
  it('keeps machine readiness above its committed first turn after the pending row disappears', () => {
    const first = { ...user(3), localId: 'creation-first-turn' };
    const { rows, getMessageById } = rowsFor([user(1), agent(2), first, agent(4)]);
    const ready = { operationId: 'spawn', firstTurnLocalId: 'creation-first-turn', machineName: 'Devbox', durationMs: 41000 };
    const projected = insertTranscriptMarkers({ items: rows, getMessageById, sessionId: 's1',
      turnEnds: [], viewerScope: viewer, newDividerAfterSeq: null, creationReady: ready });
    const index = projected.findIndex(row => row.kind === 'transcript-marker');
    expect(index).toBeGreaterThanOrEqual(0);
    expect(projected[index]).toMatchObject({ kind: 'transcript-marker', marker: { type: 'machine-ready', ...ready } });
    expect(projected[index + 1]).toMatchObject({ kind: 'message', messageId: first.id });
    expect(projected.filter(row => row.kind !== 'transcript-marker')).toEqual(rows);
    expect(projected.filter(row => row.kind !== 'transcript-marker').every((row, rowIndex) => row === rows[rowIndex])).toBe(true);
    expect(insertTranscriptMarkers({ items: rows, getMessageById, sessionId: 's1',
      turnEnds: [], viewerScope: viewer, newDividerAfterSeq: null, creationReady: { ...ready, firstTurnLocalId: 'absent' } })).toBe(rows);
    const withUnread = insertTranscriptMarkers({ items: rows, getMessageById, sessionId: 's1',
      turnEnds: [], viewerScope: viewer, newDividerAfterSeq: 2, creationReady: ready });
    const readyIndex = withUnread.findIndex(row => row.kind === 'transcript-marker' && row.marker.type === 'machine-ready');
    expect(withUnread[readyIndex + 1]).toMatchObject({ kind: 'message', messageId: first.id });
  });
  it('groups a promoted side question with the active plan step and preserves the Worked for anchor', () => {
    const messages = [user(1), agent(2), tool(3, 'Bash'), agent(5)];
    const promotion = tool(4, 'SubAgentRun', { runId: 'question-run', intent: 'side_question', promoted: true });
    const planSteps = projectTranscriptPlanSteps({
      v: 1, backendId: 'claude', updatedAt: 10,
      items: [{ id: 'todo:1', kind: 'todo', origin: 'vendor', status: 'active', title: 'Fix', updatedAt: 10, startedSeq: 2 }],
    });
    const busyRows = [messages[0]!, messages[1]!, messages[2]!, promotion];
    const turns = buildTranscriptTurns({
      messageIdsOldestFirst: busyRows.map(row => row.id),
      messagesById: Object.fromEntries(busyRows.map(row => [row.id, row])),
      groupToolCalls: true, toolCallsGroupStrategy: 'by_plan_step', planSteps,
    });
    expect(turns[0]?.content).toContainEqual(expect.objectContaining({
      kind: 'tool_calls', stepId: 'todo:1', toolMessageIds: ['m3', 'm4'],
    }));
    const turnEnds = projectTranscriptTurnEnds([{
      turnId: 'busy-turn', status: 'completed', startedAt: 0, updatedAt: 9000, terminalAt: 9000,
      transcriptAnchors: { startSeqInclusive: 1, endSeqInclusive: 5, finalAssistantMessageSeq: 5 },
    }]);
    for (const transcript of [messages, [...busyRows, messages[3]!]]) {
      const { rows, getMessageById } = rowsFor(transcript, planSteps);
      const projected = insertTranscriptMarkers({
        items: rows, getMessageById, sessionId: 's1', turnEnds, viewerScope: viewer, newDividerAfterSeq: null,
      });
      expect(projected.at(-1)).toMatchObject({ kind: 'transcript-marker' });
      expect(projected.at(-2)).toMatchObject({ kind: 'message', messageId: 'm5' });
    }
  });

  it('projects settled turn anchors with the next running turn boundary', () => {
    const facts = projectTranscriptTurnEnds([
      { turnId: 'running', status: 'in_progress', startedAt: 10_000, updatedAt: 10_000,
        transcriptAnchors: { startSeqInclusive: 7 } },
      { turnId: 'stopped', status: 'failed', startedAt: 5_000, updatedAt: 9_000, terminalAt: 9_000,
        transcriptAnchors: { startSeqInclusive: 4, finalAssistantMessageSeq: 6 } },
      { turnId: 'completed', status: 'completed', startedAt: 0, updatedAt: 3_000, terminalAt: 3_000,
        transcriptAnchors: { startSeqInclusive: 1, endSeqInclusive: 3 } },
    ]);

    expect(facts.map(({ turnId, startSeq, endSeq, nextTurnStartSeq, outcome, durationMs, endedAtMs }) =>
      ({ turnId, startSeq, endSeq, nextTurnStartSeq, outcome, durationMs, endedAtMs }))).toEqual([
      { turnId: 'completed', startSeq: 1, endSeq: 3, nextTurnStartSeq: 4,
        outcome: 'worked', durationMs: 3_000, endedAtMs: 3_000 },
      { turnId: 'stopped', startSeq: 4, endSeq: 6, nextTurnStartSeq: 7,
        outcome: 'stopped', durationMs: 4_000, endedAtMs: 9_000 },
    ]);
  });

  it('ends a stopped turn before the prompt that interrupted it, though its end was recorded after that prompt', () => {
    const { rows, getMessageById } = rowsFor([user(1), agent(3), user(4), agent(8)]);
    const turnEnds = projectTranscriptTurnEnds([
      { turnId: 'stopped', status: 'cancelled', startedAt: 0, updatedAt: 29_000, terminalAt: 29_000,
        transcriptAnchors: { startSeqInclusive: 1, endSeqInclusive: 5, finalAssistantMessageSeq: 3 } },
      { turnId: 'next', status: 'completed', startedAt: 30_000, updatedAt: 32_000, terminalAt: 32_000,
        transcriptAnchors: { startSeqInclusive: 4, endSeqInclusive: 8, finalAssistantMessageSeq: 8 } },
    ]);
    const result = insertTranscriptMarkers({ items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds });
    expect(shape(result)).toEqual(['m1', 'm3', 'transcript-marker:turn-end:stopped', 'm4', 'm8', 'transcript-marker:turn-end:next']);
  });

  it('ends a stopped turn before its unanchored replacement while retaining its accepted input and tools', () => {
    const { rows, getMessageById } = rowsFor([user(1), agent(2), user(3), tool(4, 'Read'), user(5), tool(6, 'Bash')]);
    const turnEnds = projectTranscriptTurnEnds([
      { turnId: 'stopped', status: 'cancelled', startedAt: 0, updatedAt: 29_000, terminalAt: 29_000,
        transcriptAnchors: { startSeqInclusive: 1, startUserMessageSeq: 1, userMessageSeqs: [1, 3], endSeqInclusive: 6 } },
      { turnId: 'replacement', status: 'in_progress', startedAt: 30_000, updatedAt: 30_000 },
    ]);
    const result = insertTranscriptMarkers({ items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds });
    const oldGroup = rows.find(row => row.kind === 'tool-group-header' && row.toolMessageIds.includes('m4'));
    const oldTool = result.findIndex(row => row.kind === 'tool-group-footer' && oldGroup?.kind === 'tool-group-header' && row.groupId === oldGroup.groupId);
    const marker = result.findIndex(row => row.id === 'transcript-marker:turn-end:stopped');
    const replacement = result.findIndex(row => row.kind === 'message' && row.messageId === 'm5');
    expect(oldTool).toBeGreaterThan(-1);
    expect(marker).toBe(oldTool + 1);
    expect(replacement).toBe(marker + 1);
  });

  it('says once that an answer was stopped, and keeps the older record where no line tells it', () => {
    const stopEvent = (seq: number, createdAt: number): Message => ({ kind: 'agent-event', id: `m${seq}`, localId: null, seq, createdAt,
      event: { type: 'task-lifecycle', event: 'turn_cancelled', cause: 'user' } });
    const at = (message: Message, createdAt: number): Message => ({ ...message, createdAt });
    const turnEnds = projectTranscriptTurnEnds([
      { turnId: 'interrupted', status: 'cancelled', startedAt: 20_000, updatedAt: 29_000, terminalAt: 29_000,
        transcriptAnchors: { startSeqInclusive: 3, endSeqInclusive: 6, finalAssistantMessageSeq: 4 } },
      { turnId: 'stopped-at-once', status: 'cancelled', startedAt: 29_100, updatedAt: 29_400, terminalAt: 29_400,
        transcriptAnchors: { startSeqInclusive: 5, endSeqInclusive: 7 } },
      { turnId: 'stopped-later', status: 'cancelled', startedAt: 40_000, updatedAt: 50_000, terminalAt: 50_000,
        transcriptAnchors: { startSeqInclusive: 8, endSeqInclusive: 10, finalAssistantMessageSeq: 9 } },
    ]);
    const messages = [
      // Stopped before the Home recorded turns.
      at(user(1), 1_000), stopEvent(2, 5_000),
      at(user(3), 20_000), at(agent(4), 21_000), at(user(5), 28_900), stopEvent(6, 29_050),
      stopEvent(7, 29_450),
      at(user(8), 39_900), at(agent(9), 41_000), stopEvent(10, 50_100),
    ];
    const place = (shown: readonly Message[], ends = turnEnds) => {
      const { rows, getMessageById } = rowsFor(shown);
      return shape(insertTranscriptMarkers({ items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds: ends }));
    };
    const expected = ['m1', 'm2', 'm3', 'm4', 'transcript-marker:turn-end:interrupted', 'm5', 'm7',
      'm8', 'm9', 'transcript-marker:turn-end:stopped-later'];
    expect(place(messages)).toEqual(expected);
    // The same page of a conversation the Home does not keep, whose rows have no number.
    expect(place(messages.map((message) => ({ ...message, seq: undefined })))).toEqual(expected);
    expect(place(messages, [])).toEqual(messages.map(({ id }) => id));
  });

  it.each([100, 1_000, 2_500])('looks up later starts with linear visits for %i settled turns', (turnCount) => {
    const turns: SessionTurnV1[] = Array.from({ length: turnCount }, (_, index) => ({
      turnId: String(index), status: 'completed', startedAt: index * 2_000,
      terminalAt: index * 2_000 + 1_500, updatedAt: index * 2_000 + 1_500,
      transcriptAnchors: { startSeqInclusive: index * 2 + 1, endSeqInclusive: index * 2 + 2 },
    }));
    const sort = Array.prototype.sort;
    let orderedSlotVisits = 0;
    // Observe reads from sorted lists outside the sort itself, without replacing the projection or its decisions.
    const spy = vi.spyOn(Array.prototype, 'sort').mockImplementation(function (this: unknown[], compare?: (a: unknown, b: unknown) => number) {
      return new Proxy(sort.call(this, compare), {
        get(target, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) orderedSlotVisits++;
          return Reflect.get(target, key, receiver);
        },
      });
    });
    let facts;
    try {
      facts = projectTranscriptTurnEnds(turns);
    } finally {
      spy.mockRestore();
    }
    expect(orderedSlotVisits).toBeLessThanOrEqual(2 * turnCount);
    expect(facts.map((fact) => fact.nextTurnStartSeq)).toEqual(turns.map((_, index) =>
      turns[index + 1]?.transcriptAnchors?.startSeqInclusive ?? null));
  });

  it('projects each row once on a reply arrival after 5,000 rows and 2,500 settled turns', () => {
    const turns: SessionTurnV1[] = Array.from({ length: 2_500 }, (_, index) => ({
      turnId: String(index),
      status: 'completed',
      startedAt: index * 10_000,
      terminalAt: index * 10_000 + 8_000,
      updatedAt: index * 10_000 + 8_000,
      transcriptAnchors: { startSeqInclusive: index * 2 + 1, endSeqInclusive: (index + 1) * 2 },
    }));
    turns.push({
      turnId: 'active', status: 'in_progress', startedAt: 25_000_000, updatedAt: 25_000_000,
      transcriptAnchors: { startSeqInclusive: 5_001 },
    });
    const messages = Array.from({ length: 5_002 }, (_, index) => index % 2 === 0
      ? user(index + 1, viewer)
      : agent(index + 1));
    const rows: TranscriptRowShellItem[] = messages.map((message) => ({
      kind: 'message', id: `msg:${message.id}`, messageId: message.id, seq: message.seq ?? null, createdAt: message.createdAt,
    }));
    const byId = new Map(messages.map((message) => [message.id, message]));
    const getMessageById = (id: string) => byId.get(id) ?? null;
    const shared = { sessionId: 's1', turnEnds: projectTranscriptTurnEnds(turns), newDividerAfterSeq: 4800, viewerScope: viewer };
    const before = insertTranscriptMarkers({ ...shared, items: rows.slice(0, -1), getMessageById });
    let rowVisits = 0;
    let messageLookups = 0;
    const countedRows = new Proxy(rows, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) rowVisits += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    const after = insertTranscriptMarkers({
      ...shared,
      items: countedRows,
      getMessageById: (id) => {
        messageLookups += 1;
        return getMessageById(id);
      },
    });
    expect(after).toEqual([...before, rows.at(-1)]);
    expect(after).toHaveLength(7_503);
    expect(messageLookups).toBe(rows.length);
    // One projection pass and at most one additional pass to materialize the marker rows.
    expect(rowVisits).toBeLessThanOrEqual(2 * rows.length);
  });

  it('puts a turn line above its own changes card, after a tool group, and New at the opened cursor', () => {
    const { rows, getMessageById } = rowsFor([
      user(1),
      tool(2, 'Bash'),
      tool(3, 'Read'),
      agent(4),
      turnDiff(5, 'turn-1'),
      user(6, viewer),
      agent(7),
    ]);
    const turnEnds = projectTranscriptTurnEnds([
      {
        turnId: 'turn-1',
        status: 'completed',
        startedAt: 0,
        updatedAt: 72_000,
        terminalAt: 72_000,
        transcriptAnchors: {
          startSeqInclusive: 1,
          endSeqInclusive: 5,
          finalAssistantMessageSeq: 4,
        },
      },
      {
        turnId: 'turn-2',
        status: 'failed',
        startedAt: 80_000,
        updatedAt: 120_000,
        terminalAt: 120_000,
        transcriptAnchors: { startSeqInclusive: 6, endSeqInclusive: 7 },
      },
      // Still running, and a sub-second turn: neither draws a line.
      {
        turnId: 'turn-3',
        status: 'in_progress',
        startedAt: 130_000,
        updatedAt: 130_000,
        transcriptAnchors: { startSeqInclusive: 8 },
      },
      {
        turnId: 'turn-4',
        status: 'completed',
        startedAt: 0,
        updatedAt: 400,
        terminalAt: 400,
        transcriptAnchors: { endSeqInclusive: 7 },
      },
    ]);
    expect(
      turnEnds.map((fact) => [fact.turnId, fact.outcome, fact.durationMs]),
    ).toEqual([
      ['turn-1', 'worked', 72_000],
      ['turn-2', 'stopped', 40_000],
      ['turn-4', 'worked', 400],
    ]);

    const marked = insertTranscriptMarkers({
      items: rows,
      sessionId: 's1',
      getMessageById,
      viewerScope: viewer,
      newDividerAfterSeq: 5,
      turnEnds,
    });
    expect(shape(marked)).toEqual([
      'm1',
      'tool-group-header',
      'tool-group-footer',
      'm4',
      'transcript-marker:turn-end:turn-1',
      'm5',
      'm6',
      'transcript-marker:new',
      'm7',
      'transcript-marker:turn-end:turn-2',
    ]);
  });

  it('keeps a collaborator prompt or a prompt of unknown authorship eligible for New', () => {
    const otherActors = [undefined, { ...viewer, accountId: 'collaborator' },
      { ...viewer, serverId: 'other-home' }];
    for (const otherActor of otherActors) {
      const { rows, getMessageById } = rowsFor([agent(5), user(6, viewer), user(7, otherActor), agent(8)]);
      const marked = insertTranscriptMarkers({
        items: rows, sessionId: 's1', getMessageById, viewerScope: viewer, newDividerAfterSeq: 5, turnEnds: [],
      });
      expect(shape(marked)).toEqual(['m5', 'm6', 'transcript-marker:new', 'm7', 'm8']);
    }
  });

  it('marks only rows inside the interval captured at the open as New, never a reply that arrived while reading', () => {
    const { rows, getMessageById } = rowsFor([agent(5), user(6, viewer), agent(7), agent(8)]);
    const place = (newDividerThroughSeq: number | null) => shape(insertTranscriptMarkers({
      items: rows, sessionId: 's1', getMessageById, viewerScope: viewer, newDividerAfterSeq: 5, newDividerThroughSeq, turnEnds: [],
    }));
    // At the open the Session's last row was 6, the viewer's own prompt from another device: nothing was unread, and the
    // replies 7 and 8 arrived while reading.
    expect(place(6)).toEqual(['m5', 'm6', 'm7', 'm8']);
    // Row 7 was already there at the open: New starts at it, and row 8 arrived later.
    expect(place(7)).toEqual(['m5', 'm6', 'transcript-marker:new', 'm7', 'm8']);
    // No recorded upper bound keeps the lower-bound behaviour.
    expect(place(null)).toEqual(['m5', 'm6', 'transcript-marker:new', 'm7', 'm8']);
  });

  it('waits for the closing anchor when a transcript page stops before it or has a gap at it', () => {
    const turnEnds = projectTranscriptTurnEnds([
      { turnId: 'turn-1', status: 'completed', startedAt: 0, updatedAt: 4_000, terminalAt: 4_000,
        transcriptAnchors: { startSeqInclusive: 1, endSeqInclusive: 100 } },
    ]);
    for (const messages of [[user(1), agent(2)], [user(1), agent(2), agent(101)]]) {
      const { rows, getMessageById } = rowsFor(messages);
      expect(insertTranscriptMarkers({ items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds })).toBe(rows);
    }
    const { rows, getMessageById } = rowsFor([user(1), agent(2), agent(100)]);
    expect(shape(insertTranscriptMarkers({ items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds })))
      .toEqual(['m1', 'm2', 'm100', 'transcript-marker:turn-end:turn-1']);
  });

  it('closes a completed turn at its exact final reply when its recorded end has no visible row', () => {
    const { rows, getMessageById } = rowsFor([user(1), agent(4)]);
    const turnEnds = projectTranscriptTurnEnds([
      { turnId: 'muse', status: 'completed', startedAt: 0, updatedAt: 9_454, terminalAt: 9_454,
        transcriptAnchors: { startUserMessageSeq: 1, startSeqInclusive: 1, endSeqInclusive: 6, finalAssistantMessageSeq: 4 } },
    ]);
    const inputs = { items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds };
    const result = insertTranscriptMarkers(inputs);
    expect(shape(result)).toEqual(['m1', 'm4', 'transcript-marker:turn-end:muse']);
    expect(result.at(-1)).toMatchObject({ marker: { type: 'turn-end', outcome: 'worked', durationMs: 9_454 } });
    expect(insertTranscriptMarkers({ ...inputs, isSeqRangeLoaded: (from, to) => from >= 1 && to <= 4 })).toBe(rows);
  });

  it('keeps the line of a stopped turn whose stop record has no visible row once later turns arrive', () => {
    const { rows, getMessageById } = rowsFor([user(5), agent(7), user(9), user(11), agent(12)]);
    const turnEnds = projectTranscriptTurnEnds([
      { turnId: 'stopped-mid-answer', status: 'cancelled', startedAt: 0, updatedAt: 16_000, terminalAt: 16_000,
        transcriptAnchors: { startUserMessageSeq: 5, userMessageSeqs: [5], startSeqInclusive: 5, endSeqInclusive: 8, finalAssistantMessageSeq: 7 } },
      { turnId: 'stopped-before-a-word', status: 'cancelled', startedAt: 20_000, updatedAt: 24_000, terminalAt: 24_000,
        transcriptAnchors: { startUserMessageSeq: 9, userMessageSeqs: [9], startSeqInclusive: 9, endSeqInclusive: 10, finalAssistantMessageSeq: null } },
      { turnId: 'next', status: 'completed', startedAt: 30_000, updatedAt: 32_000, terminalAt: 32_000,
        transcriptAnchors: { startUserMessageSeq: 11, startSeqInclusive: 11, endSeqInclusive: 12, finalAssistantMessageSeq: 12 } },
    ]);
    const result = insertTranscriptMarkers({ items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds });
    expect(shape(result)).toEqual([
      'm5', 'm7', 'transcript-marker:turn-end:stopped-mid-answer',
      'm9', 'transcript-marker:turn-end:stopped-before-a-word',
      'm11', 'm12', 'transcript-marker:turn-end:next',
    ]);
  });

  it('allows a loaded target-window end that was absorbed into a visible row', () => {
    const { rows, getMessageById } = rowsFor([user(1), agent(2)]);
    const turnEnds = projectTranscriptTurnEnds([
      { turnId: 'turn-1', status: 'completed', startedAt: 0, updatedAt: 4_000, terminalAt: 4_000,
        transcriptAnchors: { startSeqInclusive: 1, endSeqInclusive: 3 } },
    ]);
    expect(shape(insertTranscriptMarkers({
      items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds,
      isSeqRangeLoaded: (from, to) => from >= 1 && to <= 3,
    }))).toEqual(['m1', 'm2', 'transcript-marker:turn-end:turn-1']);
  });

  it('ends each turn by its time in a conversation the Home does not keep, whose rows have no number', () => {
    const outside = (message: Message, createdAt: number): Message => ({ ...message, seq: undefined, createdAt });
    const turnEnds = projectTranscriptTurnEnds([
      { turnId: 'finished', status: 'completed', startedAt: 10_000, updatedAt: 20_000, terminalAt: 20_000 },
      { turnId: 'stopped', status: 'cancelled', startedAt: 30_000, updatedAt: 48_000, terminalAt: 48_000 },
      { turnId: 'stopped-before-a-word', status: 'cancelled', startedAt: 60_000, updatedAt: 64_000, terminalAt: 64_000 },
      { turnId: 'answer-not-read-yet', status: 'completed', startedAt: 70_000, updatedAt: 75_000, terminalAt: 75_000 },
    ]);
    const place = (messages: Message[]) => {
      const { rows, getMessageById } = rowsFor(messages);
      return shape(insertTranscriptMarkers({ items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds }));
    };
    const stopped = [outside(user(3), 29_900), outside(tool(4, 'Bash'), 31_000), outside(tool(5, 'Read'), 32_000)];
    expect(place([outside(user(1), 9_900), outside(agent(2), 11_000), ...stopped, outside(user(6), 59_900)])).toEqual([
      'm1', 'm2', 'transcript-marker:turn-end:finished',
      'm3', 'tool-group-header', 'tool-group-footer', 'transcript-marker:turn-end:stopped',
      'm6', 'transcript-marker:turn-end:stopped-before-a-word',
    ]);
    // Older turns wait until their own rows are read.
    expect(place(stopped)).toEqual(['m3', 'tool-group-header', 'tool-group-footer', 'transcript-marker:turn-end:stopped']);
  });

  it('closes after the whole collapsed tool group when a member represents the closing anchor', () => {
    const turnEnds = projectTranscriptTurnEnds([
      { turnId: 'turn-1', status: 'completed', startedAt: 0, updatedAt: 4_000, terminalAt: 4_000,
        transcriptAnchors: { startSeqInclusive: 1, endSeqInclusive: 3 } },
    ]);
    const place = (messages: Message[]) => {
      const { rows, getMessageById } = rowsFor(messages);
      return shape(insertTranscriptMarkers({ items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds }));
    };
    expect(place([tool(2, 'Bash'), tool(3, 'Read'), tool(4, 'Bash'), user(5)]))
      .toEqual(['tool-group-header', 'tool-group-footer', 'transcript-marker:turn-end:turn-1', 'm5']);
    expect(place([tool(2, 'Bash'), tool(4, 'Bash'), user(5)]))
      .toEqual(['tool-group-header', 'tool-group-footer', 'm5']);
  });

  it('ends a turn above the later note that its idle Session was stopped', () => {
    const event = (seq: number, value: object) => ({ kind: 'agent-event', id: `m${seq}`, localId: null, seq, createdAt: seq,
      event: value } as Message);
    const { rows, getMessageById } = rowsFor([user(1), event(2, { type: 'message', message: 'The agent stopped with an error.' }),
      event(3, buildSessionStopTranscriptEventV1({ v: 1, status: 'requested', at: 900_000, rule: 'idle_sessions', idleMs: 900_000 })), user(4)]);
    const turnEnds = projectTranscriptTurnEnds([
      { turnId: 'turn-1', status: 'failed', startedAt: 0, updatedAt: 2_000, terminalAt: 2_000,
        transcriptAnchors: { startSeqInclusive: 1, endSeqInclusive: 1 } },
    ]);
    expect(shape(insertTranscriptMarkers({ items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds })))
      .toEqual(['m1', 'm2', 'transcript-marker:turn-end:turn-1', 'm3', 'm4']);
  });

  it('ends a turn after its own error and late tool rows, before the next prompt or turn, with closing spacing', () => {
    const error: Message = { kind: 'agent-event', id: 'm3', localId: null, seq: 3, createdAt: 3,
      event: { type: 'message', message: 'The agent stopped with an error.' } } as Message;
    const { rows, getMessageById } = rowsFor([user(1), agent(2), error, tool(4, 'Bash'), user(5), agent(6), agent(7)]);
    const turnEnds = projectTranscriptTurnEnds([
      // Failed: its end anchor is the reply; the error and a delegate tool row were recorded after it.
      { turnId: 'turn-1', status: 'failed', startedAt: 0, updatedAt: 6_000, terminalAt: 6_000,
        transcriptAnchors: { startSeqInclusive: 1, endSeqInclusive: 2 } },
      { turnId: 'turn-2', status: 'completed', startedAt: 10_000, updatedAt: 19_000, terminalAt: 19_000,
        transcriptAnchors: { startSeqInclusive: 5, endSeqInclusive: 6 } },
      // A context-only turn with no prompt row starts at seq 7: turn 2's line stays before it.
      { turnId: 'turn-3', status: 'in_progress', startedAt: 20_000, updatedAt: 20_000, transcriptAnchors: { startSeqInclusive: 7 } },
    ]);
    const marked = insertTranscriptMarkers({ items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds });
    expect(shape(marked)).toEqual(['m1', 'm2', 'm3', 'tool-group-header', 'tool-group-footer', 'transcript-marker:turn-end:turn-1',
      'm5', 'm6', 'transcript-marker:turn-end:turn-2', 'm7']);
    expect(marked.filter((row) => row.kind === 'transcript-marker').map((row) => row.kind === 'transcript-marker' ? row.marker : null))
      .toEqual([{ type: 'turn-end', outcome: 'stopped', durationMs: 6_000, joinsChanges: false },
        { type: 'turn-end', outcome: 'worked', durationMs: 9_000, joinsChanges: false }]);
  });

  it('says an answer was cut off after its last row, even without its prompt loaded, and never in the middle of it', () => {
    const lastRuntimeIssue = { v: 1, scope: 'primary_session', status: 'failed', code: SESSION_HOST_LOST_TURN_ISSUE_CODE,
      source: 'stream_error', occurredAt: 500 } as const;
    // The host died within a second and left no end; Home knows the prompt and the one added while it worked.
    const turnEnds = projectTranscriptTurnEnds([
      { turnId: 'turn-1', status: 'failed', startedAt: 0, updatedAt: 500, terminalAt: 500, lastRuntimeIssue,
        transcriptAnchors: { startUserMessageSeq: 1, userMessageSeqs: [1, 3] } },
      { turnId: 'turn-2', status: 'in_progress', startedAt: 10_000, updatedAt: 10_000, transcriptAnchors: { startSeqInclusive: 7 } },
    ]);
    const place = (messages: readonly Message[], loaded?: readonly [number, number]) => {
      const { rows, getMessageById } = rowsFor(messages);
      return shape(insertTranscriptMarkers({ items: rows, sessionId: 's1', getMessageById, viewerScope: null, newDividerAfterSeq: null, turnEnds,
        ...(loaded ? { isSeqRangeLoaded: (from: number, to: number) => from >= loaded[0] && to <= loaded[1] } : {}) }));
    };
    const cutOff = 'transcript-marker:turn-end:turn-1';
    expect(place([user(1), agent(2), user(3), agent(4), agent(5)])).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', cutOff]);
    // The next prompt can be in history before its turn starts.
    expect(place([user(1), agent(2), user(3), agent(4), user(6)])).toEqual(['m1', 'm2', 'm3', 'm4', cutOff, 'm6']);
    expect(place([agent(4), agent(5), user(7), agent(8)])).toEqual(['m4', 'm5', cutOff, 'm7', 'm8']);
    expect(place([user(7), agent(8)])).toEqual(['m7', 'm8']);
    // A page of older history ends mid-answer until the rows after it are loaded.
    expect(place([user(1), agent(2), user(3), agent(4)], [1, 4])).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(place([user(1), agent(2), user(3), agent(4), agent(9)], [1, 4])).toEqual(['m1', 'm2', 'm3', 'm4', 'm9']);
    expect(place([user(3), agent(4), agent(5), user(7)], [3, 7])).toEqual(['m3', 'm4', 'm5', cutOff, 'm7']);
  });

  it('draws no New when nothing read precedes it, and leaves rows untouched when nothing is placed', () => {
    const { rows, getMessageById } = rowsFor([user(1), agent(2)]);
    expect(
      shape(
        insertTranscriptMarkers({
          items: rows,
          sessionId: 's1',
          getMessageById,
          viewerScope: null,
          newDividerAfterSeq: 0,
          turnEnds: [],
        }),
      ),
    ).toEqual(['m1', 'm2']);
    expect(
      insertTranscriptMarkers({
        items: rows,
        sessionId: 's1',
        getMessageById,
        viewerScope: null,
        newDividerAfterSeq: 2,
        turnEnds: [],
      }),
    ).toBe(rows);
  });
});
