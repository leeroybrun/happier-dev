import { describe, expect, it, vi } from 'vitest';
import { decodeExecutionRunProfileResult } from '@happier-dev/protocol/execution/runs/resultContract';

import type { ExecutionRunBackendController } from '@/agent/executionRuns/controllers/types';
import { failureSignal } from '@/agent/executionRuns/controllers/failureSignal';
import { createExactTurnUsageAccumulator } from '@/usage/exactTurnUsage';
import { createStreamedTranscriptWriter } from '@/api/session/streamedTranscriptWriter';
import type { ExecutionRunState } from '../executionRunTypes';
import { createExecutionRunControllerMessageHandler, createExecutionRunTranscriptProjection } from './sessionStateEmission';
import { buildAcpAgentMessageEnvelope } from '@/api/session/acpMessageEnvelope';
import { normalizeRawMessage } from '@happier-dev/session-core/raw';
import { createReducer, projectSidechainMessages, reducer } from '@happier-dev/session-core/reducer';
import type { CommittedTranscriptMessageOptions } from '@/api/session/transcriptPort';
import type { ACPMessageData } from '@/api/session/sessionMessageTypes';
import { DelegateProfile } from '@/agent/executionRuns/profiles/delegate/DelegateProfile';
import { ReviewProfile } from '@/agent/executionRuns/profiles/review/ReviewProfile';
import { projectWalkthroughStopExchanges } from '../../../../../../../ui/sources/components/sessions/files/walkthrough/walkthroughStopExchangesModel';

// One runtime, one lifetime: the signal must stay stable across calls so
// subscribers do not accumulate against a fresh controller each read.
const TEST_RUNTIME_LIFETIME_SIGNAL = new AbortController().signal;

function readPermissionDiagnostic(error: Error | null): unknown {
  return (error as (Error & { executionRunPermissionDiagnostic?: unknown }) | null)
    ?.executionRunPermissionDiagnostic;
}

function createController(opts: Readonly<{
  backend?: Partial<ExecutionRunBackendController['backend']>;
  withFailureSignal?: boolean;
}> = {}): ExecutionRunBackendController {
  let resolveTerminal!: () => void;
  const terminalPromise = new Promise<void>((resolve) => {
    resolveTerminal = resolve;
  });
  const signal = opts.withFailureSignal ? failureSignal() : null;
  void signal?.promise.catch(() => {});
  return {
    kind: 'backend',
    controllerOccurrenceId: 'controller-occurrence-1',
    backend: {
      async readResumeSupport() {
        return false;
      },
      async provisionRuntime() {
        return { runtimeId: 'child_session_1' };
      },
      async deliverInput() {
        return { status: 'admitted' as const };
      },
      getRuntimeLifetimeSignal() {
        return TEST_RUNTIME_LIFETIME_SIGNAL;
      },
      async cancel() {},
      subscribeMessages() {
        return () => {};
      },
      async dispose() {},
      ...opts.backend,
    },
    backendSupportsResume: true,
    runtimeId: 'child_session_1',
    buffer: '',
    sidechainStreamBuffer: '',
    sidechainStreamKey: '',
    streamWriter: null,
    cancelled: false,
    turnCount: 1,
    turnEpoch: 1,
    turnInFlight: true,
    turnCancelReason: null,
    turnCancelEpoch: null,
    admittedLiveInterventions: [],
    admittedLiveInterventionsSignal: null,
    lastMarkerWriteAtMs: 0,
    terminalPromise,
    resolveTerminal,
    ...(signal ? { failureSignal: signal } : {}),
  };
}

function createRunningRun(): ExecutionRunState {
  return {
    runId: 'run_1',
    callId: 'call_1',
    sidechainId: 'sidechain_1',
    sessionId: 'parent_session_1',
    depth: 1,
    intent: 'review',
    backendTarget: { kind: 'builtInAgent', agentId: 'codex' },
    backendId: 'codex',
    instructions: 'review',
    permissionMode: 'read_only',
    retentionPolicy: 'resumable',
    runClass: 'bounded',
    ioMode: 'request_response',
    status: 'running',
    startedAtMs: 1,
  };
}

describe('createExecutionRunControllerMessageHandler', () => {
  it('publishes a child answer on its own sidechain in the attached Session transcript', async () => {
    const ctrl = createController();
    const stored: ACPMessageData[] = [];
    const handler = createExecutionRunControllerMessageHandler({
      ctrl, runId: 'run_1', sidechainId: 'sidechain_1', computeSidechainStreamText: () => null,
      sendAcp: async (_provider, body) => { stored.push(body); },
      parentProvider: 'codex', runs: new Map([['run_1', createRunningRun()]]),
      backendSupportsResume: true, writeActivityMarker: async () => {}, getNowMs: () => 123,
    });
    handler({ type: 'native-subagent-chunk', launchToolCallId: 'child_1', channel: 'assistant', text: 'Child answer' });
    await ctrl.pendingHostBarrier;
    expect(stored).toEqual([{ type: 'message', sidechainId: 'child_1', message: 'Child answer' }]);
    expect(ctrl.buffer).toBe('');
  });

  it.each(['native', 'acp'] as const)('publishes child tools with the opened %s source instead of the parent routing identity', async (protocol) => {
    const source = { protocol, agent: { pluginId: 'acme.child', localId: 'reviewer' } };
    const ctrl = createController({ backend: { toolNormalizationSource: source } });
    const published: Array<{ body: ACPMessageData; source: unknown }> = [];
    const handler = createExecutionRunControllerMessageHandler({
      ctrl, runId: 'run_1', sidechainId: 'sidechain_1',
      computeSidechainStreamText: () => null,
      sendAcp: async (_provider, body, opts) => {
        published.push({ body, source: opts?.toolNormalizationSource });
      },
      parentProvider: 'different-parent', runs: new Map([['run_1', createRunningRun()]]),
      backendSupportsResume: true, writeActivityMarker: async () => {}, getNowMs: () => 123,
    });
    handler({ type: 'tool-call', toolName: 'read', args: { file: 'README.md' }, callId: 'tool_1' });
    handler({ type: 'tool-result', toolName: 'read', result: 'ok', callId: 'tool_1' });
    await ctrl.pendingHostBarrier;
    expect(published).toEqual([
      { body: expect.objectContaining({ type: 'tool-call', callId: 'sc:sidechain_1:tool_1' }), source },
      { body: expect.objectContaining({ type: 'tool-result', callId: 'sc:sidechain_1:tool_1' }), source },
    ]);
  });

  it('grows a running command in its own row without storing the output or notifying the Run per piece', async () => {
    vi.useFakeTimers();
    try {
      let accept!: (value: 'accepted') => void;
      const ctrl = createController();
      ctrl.pendingInputAcceptance = new Promise(resolve => { accept = resolve; });
      const stored: ACPMessageData[] = [];
      const shown: Array<{ body: ACPMessageData; localId: string }> = [];
      const onPublicStateUpdated = vi.fn();
      const handler = createExecutionRunControllerMessageHandler({
        ctrl, runId: 'run_1', sidechainId: 'sidechain_1', computeSidechainStreamText: () => null,
        sendAcp: async (_provider, body) => { stored.push(body); },
        liveTranscript: { sendAgentMessageEphemeral: (_provider, body, opts) => {
          shown.push({ body, localId: opts.localId });
          return { accepted: true, epoch: 1 };
        } },
        parentProvider: 'codex', runs: new Map([['run_1', createRunningRun()]]), onPublicStateUpdated,
        backendSupportsResume: true, writeActivityMarker: async () => {}, getNowMs: () => Date.now(),
      });
      const print = (text: string) => handler({ type: 'tool-progress', callId: 'tool_1',
        progress: { toolName: 'Bash', rawInput: { command: 'build' }, content: [{ type: 'text', text }] } });
      handler({ type: 'tool-call', toolName: 'Bash', args: { command: 'build' }, callId: 'tool_1' });
      accept('accepted');
      await vi.advanceTimersByTimeAsync(0);
      const notified = onPublicStateUpdated.mock.calls.length;
      for (let ms = 0; ms < 1_000; ms += 1) { print(`line ${ms}`); await vi.advanceTimersByTimeAsync(1); }
      print('last line');
      await vi.advanceTimersByTimeAsync(100);

      const call = stored[0];
      if (call?.type !== 'tool-call') throw new Error('expected the stored call');
      expect(shown.length).toBeGreaterThan(5);
      expect(shown.length).toBeLessThanOrEqual(12);
      expect(new Set(shown.map(({ localId }) => localId))).toEqual(new Set([call.id]));
      expect(shown.at(-1)?.body).toMatchObject({ type: 'tool-call', callId: call.callId, name: 'Bash', sidechainId: 'sidechain_1',
        input: { command: 'build', _acp: { content: [{ type: 'text', text: 'last line' }] } } });
      expect(onPublicStateUpdated).toHaveBeenCalledTimes(notified);

      const sent = shown.length;
      print('one'); print('two');
      handler({ type: 'tool-result', toolName: 'Bash', result: 'all of it', callId: 'tool_1' });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(shown.length - sent).toBeLessThanOrEqual(1);
      expect(stored.map(body => body.type)).toEqual(['tool-call', 'tool-result']);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['stopped', 'error'] as const)('ends a call without a result when its turn ends (%s), and still shows a result that comes later', async (status) => {
    const ctrl = createController();
    const state = createReducer();
    let row = 0;
    const handler = createExecutionRunControllerMessageHandler({
      ctrl, runId: 'run_1', sidechainId: 'sidechain_1', computeSidechainStreamText: () => null,
      sendAcp: async (_provider, body, opts) => {
        row += 1;
        const message = normalizeRawMessage(`row-${row}`, opts?.localId ?? null, row,
          buildAcpAgentMessageEnvelope({ provider: 'opencode', body, ...(opts?.meta ? { meta: opts.meta } : {}) }));
        if (message) reducer(state, [message], null);
      },
      parentProvider: 'opencode', runs: new Map([['run_1', createRunningRun()]]),
      backendSupportsResume: true, writeActivityMarker: async () => {}, getNowMs: () => 123,
    });
    const readTools = async () => {
      await ctrl.pendingHostBarrier;
      return projectSidechainMessages(state, 'sidechain_1').flatMap(message => message.kind === 'tool-call'
        ? [{ name: message.tool.name, state: message.tool.state, result: message.tool.result }] : []);
    };
    handler({ type: 'tool-call', toolName: 'Read', args: {}, callId: 'done' });
    handler({ type: 'tool-result', toolName: 'Read', result: 'text', callId: 'done' });
    handler({ type: 'tool-call', toolName: 'Bash', args: { command: 'sleep 60' }, callId: 'open' });
    expect((await readTools()).map(tool => tool.state)).toEqual(['completed', 'running']);

    handler({ type: 'status', status });
    expect(await readTools()).toEqual([
      expect.objectContaining({ name: 'Read', state: 'completed', result: 'text' }),
      expect.objectContaining({ name: 'Bash', state: 'error',
        result: expect.objectContaining({ status: status === 'stopped' ? 'cancelled' : 'failed' }) }),
    ]);

    handler({ type: 'tool-result', toolName: 'Bash', result: 'late output', callId: 'open' });
    expect((await readTools())[1]).toMatchObject({ state: 'completed' });
    expect(JSON.stringify((await readTools())[1]?.result)).toContain('late output');
  });

  it('joins a streamed walkthrough answer to its admitted stop question after the controller advances', async () => {
    // Captured QA shape: Session seq 25 is participant_message.v1 with a stop stamp;
    // seq 26 is an ACP sidechain message with happierStreamSegmentV1 (2026-10-25).
    const ctrl = createController();
    ctrl.currentInputTurn = { turnId: 'question-turn', inputIds: ['stop-question'], state: 'active' };
    const commits: { body: ACPMessageData; options: CommittedTranscriptMessageOptions }[] = [];
    ctrl.streamWriter = createStreamedTranscriptWriter({
      provider: 'codex',
      durableCommitsRequireExplicitEnable: true,
      session: { async enqueueAgentMessageCommitted(_provider, body, options) {
        commits.push({ body, options });
        return { persisted: true, delivered: true };
      } },
    });
    const handler = createExecutionRunControllerMessageHandler({
      ctrl, runId: 'run_1', sidechainId: 'sidechain_1',
      computeSidechainStreamText: text => text, sendAcp: async () => {}, parentProvider: 'codex',
      runs: new Map([['run_1', createRunningRun()]]), backendSupportsResume: true,
      writeActivityMarker: async () => {}, getNowMs: () => 1792950807023,
    });
    try {
      handler({ type: 'model-output', textDelta: 'The shortcuts tab currently shows the shared settings values.' });
      // A delayed durable flush must retain the turn of the text, not read new custody.
      ctrl.currentInputTurn = { turnId: 'later-turn', inputIds: ['later-question'], state: 'active' };
      await ctrl.streamWriter.flushAll({ reason: 'turn-end' });
      expect(commits).toHaveLength(1);
      const row = commits[0]!;
      const answer = normalizeRawMessage('answer-row', row.options.localId, 1792950807023,
        buildAcpAgentMessageEnvelope({ provider: 'codex', body: row.body, meta: row.options.meta }));
      const question = normalizeRawMessage('question-row', 'stop-question', 1792950799668, {
        role: 'user', content: { type: 'text', text: '<evidence> Stop question' },
        meta: { displayText: 'Should the shortcuts tab display shortcut-specific content?',
          scmWalkthroughQuestionV1: { resultId: 'saved-reading', revision: 1, stopIds: ['settings-ui'] },
          happier: { kind: 'participant_message.v1', payload: { recipient: { kind: 'execution_run', runId: 'run_1' } } } },
      });
      expect(question?.role).toBe('user');
      expect(answer?.role).toBe('agent');
      const state = createReducer();
      const messages = reducer(state, [...(question ? [question] : []), ...(answer ? [answer] : [])], null).messages;
      const projected = projectWalkthroughStopExchanges({ runId: 'run_1', resultId: 'saved-reading',
        stopIds: new Set(['settings-ui']), messages, runMessages: projectSidechainMessages(state, 'sidechain_1') });
      expect(projected.get('settings-ui')?.[0]?.answer).toBe('The shortcuts tab currently shows the shared settings values.');
      expect(answer?.meta?.happierExecutionRunInputTurnV1).toMatchObject({ turnId: 'question-turn', inputIds: ['stop-question'] });
    } finally { ctrl.streamWriter.discard(); }
  });

  it.each(['request_response', 'streaming'] as const)('commits an anonymous streamed message once while retaining repeated text in distinct messages (%s)', async ioMode => {
    const ctrl = createController();
    const rows = new Map<string, string>();
    let rowOrdinal = 0;
    if (ioMode === 'streaming') ctrl.streamWriter = createStreamedTranscriptWriter({
      provider: 'claude', makeLocalId: () => `row-${++rowOrdinal}`,
      session: { async enqueueAgentMessageCommitted(_provider, body, options) {
        if (body.type === 'message') rows.set(options.localId, body.message);
        return { persisted: true, delivered: false };
      } },
    });
    const handler = createExecutionRunControllerMessageHandler({
      ctrl, runId: 'run_1', sidechainId: 'sidechain_1', ioMode,
      computeSidechainStreamText: text => text, sendAcp: async () => {}, parentProvider: 'claude',
      runs: new Map([['run_1', createRunningRun()]]), backendSupportsResume: true,
      writeActivityMarker: async () => {}, getNowMs: () => 123,
    });
    handler({ type: 'model-output', textDelta: 'First draft' });
    handler({ type: 'model-output', messageId: 'first', fullText: 'Same answer.' });
    expect(ctrl.buffer).toBe('Same answer.');
    handler({ type: 'tool-call', toolName: 'Read', callId: 'read', args: {} });
    handler({ type: 'model-output', textDelta: 'Same ' });
    handler({ type: 'model-output', textDelta: 'answer.' });
    handler({ type: 'model-output', messageId: 'second', fullText: 'Same answer.' });
    expect(ctrl.buffer).toBe('Same answer.\n\nSame answer.');
    await ctrl.streamWriter?.flushAll({ reason: 'turn-end' });
    if (ioMode === 'streaming') expect([...rows.values()]).toEqual(['Same answer.', 'Same answer.']);
    ctrl.turnEpoch += 1;
    ctrl.buffer = '';
    handler({ type: 'model-output', textDelta: 'Next draft' });
    handler({ type: 'model-output', messageId: 'third', fullText: 'Next answer.' });
    expect(ctrl.buffer).toBe('Next answer.');
    ctrl.streamWriter?.discard();
  });

  it('replaces a draft in its own streamed row and retains earlier message artifacts in the run buffer', async () => {
    const ctrl = createController();
    const rows = new Map<string, string>();
    let rowOrdinal = 0;
    ctrl.streamWriter = createStreamedTranscriptWriter({
      provider: 'codex',
      makeLocalId: () => `row-${++rowOrdinal}`,
      session: {
        async enqueueAgentMessageCommitted(_provider, body, options) {
          if (body.type === 'message') rows.set(options.localId, body.message);
          return { persisted: true, delivered: false };
        },
      },
    });
    const handler = createExecutionRunControllerMessageHandler({
      ctrl, runId: 'run_1', sidechainId: 'sidechain_1',
      computeSidechainStreamText: (text) => text, sendAcp: async () => {}, parentProvider: 'codex',
      runs: new Map([['run_1', createRunningRun()]]), backendSupportsResume: true,
      writeActivityMarker: async () => {}, getNowMs: () => 123,
    });
    const earlier = { type: 'model-output', messageId: 'message-1', textDelta: 'Retained artifact. ' } as const;
    handler(earlier);
    handler({ type: 'tool-call', toolName: 'Read', callId: 'tool-1', args: {} });
    await ctrl.streamWriter.flushAll({ reason: 'tool-call-boundary' });
    const draft = { type: 'model-output', messageId: 'message-2', textDelta: 'Draft' } as const;
    const corrected = { type: 'model-output', messageId: 'message-2', fullText: 'Corrected' } as const;
    handler(draft);
    handler(corrected);
    const acknowledgment = { type: 'model-output', messageId: 'message-3', fullText: ' Artifact delivered.' } as const;
    handler(acknowledgment);
    const removedDraft = { type: 'model-output', messageId: 'message-4', textDelta: 'Removed draft' } as const;
    const emptyFinal = { type: 'model-output', messageId: 'message-4', fullText: '' } as const;
    handler(removedDraft);
    handler(emptyFinal);
    await ctrl.streamWriter.flushAll({ reason: 'turn-end' });
    expect(ctrl.buffer).toBe('Retained artifact. \n\nCorrected\n\n Artifact delivered.');
    expect([...rows.values()]).toEqual(['Retained artifact. ', 'Corrected', ' Artifact delivered.', '']);
    ctrl.turnEpoch += 1;
    ctrl.buffer = '';
    const nextTurn = { type: 'model-output', messageId: 'message-1', fullText: 'Next turn' } as const;
    handler(nextTurn);
    expect(ctrl.buffer).toBe('Next turn');
    ctrl.streamWriter.discard();
  });

  it('separates the messages of one result by a blank line, never the pieces of one message, and keeps each row as the Agent wrote it', async () => {
    const ctrl = createController();
    const rows = new Map<string, string>();
    ctrl.streamWriter = createStreamedTranscriptWriter({
      provider: 'codex', makeLocalId: () => `row-${rows.size + 1}`,
      session: { async enqueueAgentMessageCommitted(_provider, body, options) {
        if (body.type === 'message') rows.set(options.localId, body.message);
        return { persisted: true, delivered: false };
      } },
    });
    const handler = createExecutionRunControllerMessageHandler({
      ctrl, runId: 'run_1', sidechainId: 'sidechain_1', computeSidechainStreamText: text => text, sendAcp: async () => {},
      parentProvider: 'codex', runs: new Map([['run_1', createRunningRun()]]), backendSupportsResume: true,
      writeActivityMarker: async () => {}, getNowMs: () => 123,
    });
    handler({ type: 'model-output', messageId: 'first', textDelta: 'I read ' });
    handler({ type: 'model-output', messageId: 'first', textDelta: 'the notes.' });
    handler({ type: 'model-output', messageId: 'first', fullText: 'I read the notes.' });
    handler({ type: 'tool-call', toolName: 'Read', callId: 'read', args: {} });
    handler({ type: 'model-output', messageId: 'second', textDelta: 'They are' });
    await ctrl.streamWriter.flushAll({ reason: 'tool-call-boundary' });
    handler({ type: 'model-output', messageId: 'second', textDelta: ' fine.' });
    expect(ctrl.buffer).toBe('I read the notes.\n\nThey are fine.');
    // The host compares what it streamed with the whole answer before it writes that answer again.
    expect(ctrl.sidechainStreamBuffer).toBe(ctrl.buffer);
    handler({ type: 'model-output', messageId: 'second', fullText: 'They are fine.' });
    await ctrl.streamWriter.flushAll({ reason: 'turn-end' });
    expect(ctrl.buffer).toBe('I read the notes.\n\nThey are fine.');
    expect(rows.get('row-1')).toBe('I read the notes.');
    for (const text of rows.values()) expect(text).not.toMatch(/^\n/);
    ctrl.streamWriter.discard();
  });

  it.each([
    { profile: ReviewProfile, result: { reviewOutcome: 'complete', summary: 'One finding.', overviewMarkdown: 'Read it all.', questions: [], assumptions: [],
      findings: [{ id: 'f1', title: 'Wrong order', severity: 'high', category: 'correctness', summary: 'Runs before it is stored.', filePath: 'a.ts', startLine: 3 }] } },
    { profile: DelegateProfile, result: { summary: 'Tidied.', deliverables: [{ id: 'd1', title: 'Notes' }] } },
  ])('reads the same structured $profile.intent result after an earlier message', ({ profile, result }) => {
    const start = { sessionId: 'parent_session_1', runId: 'run_1', callId: 'call_1', sidechainId: 'sidechain_1', intent: profile.intent, backendId: 'codex',
      backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, instructions: 'Go', permissionMode: 'read_only', retentionPolicy: 'ephemeral',
      runClass: 'bounded', ioMode: 'request_response', startedAtMs: 1 } as const;
    const read = (messages: readonly string[]) => {
      const ctrl = createController();
      const handler = createExecutionRunControllerMessageHandler({
        ctrl, runId: 'run_1', sidechainId: 'sidechain_1', computeSidechainStreamText: text => text, sendAcp: async () => {},
        parentProvider: 'codex', runs: new Map([['run_1', createRunningRun()]]), backendSupportsResume: true,
        writeActivityMarker: async () => {}, getNowMs: () => 123,
      });
      messages.forEach((fullText, index) => handler({ type: 'model-output', messageId: `message-${index}`, fullText }));
      const { status, summary, toolResultOutput, structuredMeta } = profile.onBoundedComplete({ start, rawText: ctrl.buffer, finishedAtMs: 2 });
      return { status, summary, toolResultOutput, structuredMeta };
    };
    const alone = read([JSON.stringify(result)]);
    expect(alone).toMatchObject({ status: 'succeeded', summary: result.summary });
    expect(read(['I will look at the changes.', JSON.stringify(result)])).toEqual(alone);
  });

  it.each(['request_response', 'streaming'] as const)('decodes only the final JSON message after commentary (%s)', async ioMode => {
    const ctrl = createController();
    const contract = { kind: 'json', schema: { type: 'object' } } as const;
    ctrl.turnResultContract = contract;
    const rows = new Map<string, string>();
    let ordinal = 0;
    if (ioMode === 'streaming') ctrl.streamWriter = createStreamedTranscriptWriter({
      provider: 'codex', makeLocalId: () => `result-${++ordinal}`,
      session: { async enqueueAgentMessageCommitted(_provider, body, options) {
        if (body.type === 'message') rows.set(options.localId, body.message);
        return { persisted: true, delivered: false };
      } },
    });
    const handler = createExecutionRunControllerMessageHandler({
      ctrl, runId: 'run_1', sidechainId: 'sidechain_1', ioMode,
      computeSidechainStreamText: text => text, sendAcp: async () => {}, parentProvider: 'codex',
      runs: new Map([['run_1', createRunningRun()]]), backendSupportsResume: true,
      writeActivityMarker: async () => {}, getNowMs: () => 123,
    });
    const commentary = 'I will inspect the changes and report.';
    const final = '{"summary":"Reviewed","deliverables":[]}';
    handler({ type: 'model-output', messageId: 'commentary', fullText: commentary });
    if (ioMode === 'streaming') {
      handler({ type: 'model-output', messageId: 'final', textDelta: '{"summary":' });
    }
    handler({ type: 'model-output', messageId: 'final', fullText: final });
    // The final message can arrive from history before the outstanding text stream event.
    handler({ type: 'model-output', messageId: 'final', textDelta: ioMode === 'streaming' ? '"Reviewed","deliverables":[]}' : final });
    expect(decodeExecutionRunProfileResult(ctrl.buffer, {
      kind: 'json', schema: { type: 'object', required: ['summary', 'deliverables'], properties: {
        summary: { type: 'string' }, deliverables: { type: 'array', items: { type: 'string' } },
      }, additionalProperties: false },
    })).toEqual({ ok: true, value: { summary: 'Reviewed', deliverables: [] } });
    await ctrl.streamWriter?.flushAll({ reason: 'turn-end' });
    if (ioMode === 'streaming') expect([...rows.values()]).toEqual([commentary, final]);
    ctrl.turnEpoch += 1;
    ctrl.turnResultContract = { kind: 'text' };
    ctrl.buffer = '';
    handler({ type: 'model-output', messageId: 'commentary', fullText: 'Earlier artifact. ' });
    handler({ type: 'model-output', messageId: 'final', fullText: 'Final answer.' });
    expect(decodeExecutionRunProfileResult(ctrl.buffer, { kind: 'text' })).toEqual({
      ok: true, value: 'Earlier artifact. \n\nFinal answer.',
    });
    ctrl.streamWriter?.discard();
  });

  it('binds native durable facts to the exact sidechain and accepted anchor, then refuses retired custody', async () => {
    let accept!: (value: 'accepted') => void;
    const ctrl = createController();
    ctrl.pendingInputAcceptance = new Promise<'accepted'>((resolve) => { accept = resolve; });
    let current = true;
    const written: unknown[] = [];
    const projection = createExecutionRunTranscriptProjection({
      controller: ctrl, sidechainId: 'sidechain-exact', isCurrent: () => current,
      session: {
        sessionId: 'parent-exact',
        async enqueueAgentMessageCommitted(provider, body, options) {
          written.push({ sessionId: this.sessionId, provider, body, options });
          return { persisted: true, delivered: false };
        },
      },
    });
    const options = { localId: 'native-fact', provenance: { kind: 'non_dependent' as const, source: 'external' as const } };
    const reservation = projection.enqueueAgentMessageCommitted!('codex', {
      type: 'output', data: { type: 'progress', marker: 'source_fact_consumed', reason: 'host_prompt_echo' },
    }, { ...options, localId: 'native-echo-reservation' });
    await Promise.resolve();
    expect(written).toMatchObject([{ body: { type: 'output', sidechainId: 'sidechain-exact' } }]);
    await expect(reservation).resolves.toEqual({ persisted: true, delivered: false });
    written.length = 0;
    const publication = projection.enqueueAgentMessageCommitted!('codex', {
      type: 'message', message: 'Run fact', sidechainId: 'untrusted-sidechain',
    }, options);
    await Promise.resolve();
    expect(written).toEqual([]);
    accept('accepted');
    await expect(publication).resolves.toEqual({ persisted: true, delivered: false });
    expect(written).toMatchObject([{ sessionId: 'parent-exact', body: { sidechainId: 'sidechain-exact' }, options: { localId: 'native-fact' } }]);
    current = false;
    await expect(projection.enqueueAgentMessageCommitted!('codex', { type: 'message', message: 'stale' }, options))
      .rejects.toMatchObject({ code: 'execution_run_transcript_custody_unavailable' });
    await expect(projection.enqueueAgentMessageCommitted!('codex', {
      type: 'output', data: { type: 'progress', marker: 'source_fact_consumed', reason: 'host_prompt_echo' },
    }, options)).rejects.toMatchObject({ code: 'execution_run_transcript_custody_unavailable' });
    expect(written).toHaveLength(1);
  });

  it('holds synchronous Run output until its exact admitted user anchor commits', async () => {
    let accept!: (value: 'accepted') => void;
    const ctrl = Object.assign(createController(), {
      pendingInputAcceptance: new Promise<'accepted'>((resolve) => { accept = resolve; }),
    });
    const published: unknown[] = [];
    const handler = createExecutionRunControllerMessageHandler({
      ctrl, runId: 'run_1', sidechainId: 'sidechain_1',
      computeSidechainStreamText: (text) => text,
      sendAcp: async (_provider, message) => { published.push(message); },
      parentProvider: 'codex', runs: new Map([['run_1', createRunningRun()]]),
      backendSupportsResume: true, writeActivityMarker: async () => {}, getNowMs: () => 123,
    });
    handler({ type: 'model-output', textDelta: 'answer' });
    handler({ type: 'tool-call', callId: 'tool-1', toolName: 'Read', args: {} });
    await Promise.resolve();
    expect(ctrl.buffer).toBe('');
    expect(published).toEqual([]);
    accept('accepted');
    await vi.waitFor(() => expect(ctrl.buffer).toBe('answer'));
    await vi.waitFor(() => expect(published).not.toEqual([]));
  });

  it.each(['task', 'agent'] as const)('keeps a very long %s answer and lets the Agent go on', (intent) => {
    const cancel = vi.fn(async () => {});
    const ctrl = createController({ backend: { cancel }, withFailureSignal: true });
    const handler = createExecutionRunControllerMessageHandler({
      ctrl,
      runId: 'run_1',
      sidechainId: 'sidechain_1',
      computeSidechainStreamText: () => null,
      sendAcp: async () => {},
      parentProvider: 'codex',
      runs: new Map([['run_1', { ...createRunningRun(), intent }]]),
      backendSupportsResume: true,
      writeActivityMarker: async () => {},
      getNowMs: () => 123,
    });
    const answer = 'x'.repeat(600 * 1_024);

    handler({ type: 'model-output', fullText: answer });
    handler({ type: 'model-output', textDelta: 'end' });

    expect(ctrl.buffer === `${answer}end`).toBe(true);
    expect(cancel).not.toHaveBeenCalled();
    expect(ctrl.failureSignal?.readError()).toBeNull();
  });

  it('writes activity markers for meaningful runtime activity but not vendor session bookkeeping', async () => {
    const ctrl = createController();
    const runs = new Map([['run_1', createRunningRun()]]);
    const writeActivityMarker = vi.fn(async () => {});
    const handler = createExecutionRunControllerMessageHandler({
      ctrl,
      runId: 'run_1',
      sidechainId: 'sidechain_1',
      computeSidechainStreamText: () => null,
      sendAcp: async () => {},
      parentProvider: 'codex',
      runs,
      backendSupportsResume: true,
      writeActivityMarker,
      getNowMs: () => 123,
    });

    handler({ type: 'event', name: 'provider_session_id', payload: { sessionId: 'vendor_1' } });
    expect(writeActivityMarker).not.toHaveBeenCalled();

    handler({ type: 'tool-call', toolName: 'read', args: { file: 'README.md' }, callId: 'tool_1' });
    handler({ type: 'tool-result', toolName: 'read', result: 'ok', callId: 'tool_1' });
    handler({ type: 'status', status: 'running' });
    handler({ type: 'event', name: 'thinking', payload: { text: 'checking' } });
    handler({ type: 'terminal-output', data: 'running tests' } as never);
    await Promise.resolve();
    expect(writeActivityMarker).toHaveBeenCalledTimes(5);
    expect(writeActivityMarker).toHaveBeenCalledWith('run_1', 123);
  });

  it.each([false, true])('preserves the provisioned control address while recording a provider resume handle (retained: %s)', (retained) => {
    const ctrl = createController({ backend: retained ? {
      interaction: { kind: 'retained_agent_session.v1', capabilities: {
        open: ['create', 'resume'], delivery: ['newTurn'], cancel: true,
      } },
    } : {} });
    const runs = new Map([['run_1', createRunningRun()]]);
    const handler = createExecutionRunControllerMessageHandler({
      ctrl,
      runId: 'run_1',
      sidechainId: 'sidechain_1',
      computeSidechainStreamText: () => null,
      sendAcp: async () => {},
      parentProvider: 'codex',
      runs,
      backendSupportsResume: true,
      writeActivityMarker: async () => {},
      getNowMs: () => 123,
    });

    handler({ type: 'event', name: 'vendor_session_id', payload: { sessionId: 'legacy-provider-session' } });

    expect(ctrl.runtimeId).toBe('child_session_1');
    expect(runs.get('run_1')?.resumeHandle).toMatchObject({
      kind: 'provider_session.v1',
      providerSessionId: 'legacy-provider-session',
    });
  });

  it('preserves the first provider resume identity bytes and ignores later or blank-only events', () => {
    const ctrl = createController();
    const runs = new Map([['run_1', createRunningRun()]]);
    const onPublicStateUpdated = vi.fn();
    const handler = createExecutionRunControllerMessageHandler({
      ctrl,
      runId: 'run_1',
      sidechainId: 'sidechain_1',
      computeSidechainStreamText: () => null,
      sendAcp: async () => {},
      parentProvider: 'codex',
      runs,
      backendSupportsResume: true,
      writeActivityMarker: async () => {},
      getNowMs: () => 123,
      onPublicStateUpdated,
    });
    const opaqueProviderSessionId = '  provider\nses/AB+cd==  ';

    handler({
      type: 'event',
      name: 'provider_session_id',
      payload: { sessionId: opaqueProviderSessionId },
    });
    expect(runs.get('run_1')?.resumeHandle).toMatchObject({
      kind: 'provider_session.v1',
      providerSessionId: opaqueProviderSessionId,
    });

    const strippedSibling = opaqueProviderSessionId.trim();
    handler({ type: 'event', name: 'provider_session_id', payload: { sessionId: strippedSibling } });
    expect(runs.get('run_1')?.resumeHandle).toMatchObject({
      kind: 'provider_session.v1',
      providerSessionId: opaqueProviderSessionId,
    });
    expect(strippedSibling).not.toBe(opaqueProviderSessionId);

    handler({ type: 'event', name: 'provider_session_id', payload: { sessionId: ' \n\t ' } });
    expect(runs.get('run_1')?.resumeHandle).toMatchObject({ providerSessionId: opaqueProviderSessionId });
    expect(onPublicStateUpdated).toHaveBeenCalledTimes(1);
  });

  it('awaits the exact Workflow invocation sink before admitting the first provider resume identity as durable', async () => {
    let release!: () => void;
    let committed = false;
    const commit = vi.fn(async () => {
      await new Promise<void>((resolve) => { release = resolve; });
      committed = true;
    });
    const ctrl = createController();
    ctrl.workflowObservation = {
      localInputId: 'workflow-input-1',
      sink: { commit },
      usage: createExactTurnUsageAccumulator(),
    };
    const runs = new Map([['run_1', {
      ...createRunningRun(),
      // Provisioning may expose a host child address before the provider emits
      // its authoritative resumable identity.
      resumeHandle: {
        kind: 'provider_session.v1' as const,
        backendTarget: { kind: 'backend' as const, backendId: 'codex', sourceKind: 'built_in' as const },
        providerSessionId: 'child_session_1',
      },
    }]]);
    const handler = createExecutionRunControllerMessageHandler({
      ctrl,
      runId: 'run_1',
      sidechainId: 'sidechain_1',
      computeSidechainStreamText: () => null,
      sendAcp: async () => {},
      parentProvider: 'codex',
      runs,
      backendSupportsResume: true,
      writeActivityMarker: async () => {},
      getNowMs: () => 123,
    });

    handler({ type: 'event', name: 'provider_session_id', payload: { sessionId: 'provider-session-1' } });
    await Promise.resolve();
    expect(commit).toHaveBeenCalledWith({
      kind: 'provider_resume_identity',
      runId: 'run_1',
      localInputId: 'workflow-input-1',
      providerResumeIdentity: expect.objectContaining({
        kind: 'provider_session.v1',
        providerSessionId: 'provider-session-1',
      }),
    });
    expect(committed).toBe(false);
    handler({ type: 'event', name: 'provider_session_id', payload: { sessionId: 'late-sibling' } });
    expect(commit).toHaveBeenCalledTimes(1);

    release();
    await expect(ctrl.pendingHostBarrier).resolves.toBeUndefined();
    expect(committed).toBe(true);
  });

  it('terminalizes static permission requests with a typed diagnostic instead of recording delivery', () => {
    const cancel = vi.fn(async () => {});
    const ctrl = createController({
      backend: { cancel },
      withFailureSignal: true,
    });
    const runs = new Map([['run_1', createRunningRun()]]);
    const handler = createExecutionRunControllerMessageHandler({
      ctrl,
      runId: 'run_1',
      sidechainId: 'sidechain_1',
      computeSidechainStreamText: () => null,
      sendAcp: async () => {},
      parentProvider: 'codex',
      runs,
      backendSupportsResume: true,
      writeActivityMarker: async () => {},
      getNowMs: () => 123,
    });

    expect(() => handler({
      type: 'permission-request',
      id: 'provider-request-static',
      reason: 'write',
      payload: { toolName: 'write' },
    })).toThrow('Execution-run permission request cannot be surfaced or denied');

    expect(cancel).toHaveBeenCalledWith('child_session_1');
    expect(ctrl.pendingHostBarrier).toBeUndefined();
    expect(readPermissionDiagnostic(ctrl.failureSignal?.readError() ?? null)).toEqual({
      runId: 'run_1',
      reason: 'static',
      capability: 'static',
    });
  });

  it('terminalizes inline permission requests that reach the out-of-band host path', () => {
    const ctrl = createController({ withFailureSignal: true });
    const runs = new Map([['run_1', createRunningRun()]]);
    const handler = createExecutionRunControllerMessageHandler({
      ctrl,
      runId: 'run_1',
      sidechainId: 'sidechain_1',
      computeSidechainStreamText: () => null,
      sendAcp: async () => {},
      parentProvider: 'codex',
      runs,
      backendSupportsResume: true,
      writeActivityMarker: async () => {},
      getNowMs: () => 123,
    });

    handler({
      type: 'event',
      name: 'runtime.capabilities',
      payload: { permissions: { capability: 'inline' } },
    });

    expect(() => handler({
      type: 'permission-request',
      id: 'provider-request-inline',
      reason: 'write',
      payload: { toolName: 'write' },
    })).toThrow('Execution-run permission request cannot be surfaced or denied');

    expect(ctrl.pendingHostBarrier).toBeUndefined();
    expect(readPermissionDiagnostic(ctrl.failureSignal?.readError() ?? null)).toEqual({
      runId: 'run_1',
      reason: 'inline_no_pending_request',
      capability: 'inline',
    });
  });

  it('terminalizes permission responses that resolve as not delivered', async () => {
    const respondToPermission = vi.fn(async () => ({
      delivered: false as const,
      reason: 'unknown_request' as const,
    }));
    const ctrl = createController({
      backend: { respondToPermission },
      withFailureSignal: true,
    });
    const runs = new Map([['run_1', createRunningRun()]]);
    const handler = createExecutionRunControllerMessageHandler({
      ctrl,
      runId: 'run_1',
      sidechainId: 'sidechain_1',
      computeSidechainStreamText: () => null,
      sendAcp: async () => {},
      parentProvider: 'codex',
      runs,
      backendSupportsResume: true,
      writeActivityMarker: async () => {},
      getNowMs: () => 123,
    });

    handler({
      type: 'event',
      name: 'runtime.capabilities',
      payload: { permissions: { capability: 'responds' } },
    });
    handler({
      type: 'permission-request',
      id: 'provider-request-missing',
      reason: 'write',
      payload: { toolName: 'write' },
    });

    await expect(ctrl.pendingHostBarrier).resolves.toBeUndefined();

    expect(respondToPermission).toHaveBeenCalledWith('provider-request-missing', false);
    expect(readPermissionDiagnostic(ctrl.failureSignal?.readError() ?? null)).toEqual({
      runId: 'run_1',
      reason: 'unknown_request',
      capability: 'responds',
    });
  });

  it.each(['delegate', 'review'] as const)('routes %s requests from the host-owned backend identity without interpreting the runtime descriptor', (intent) => {
    const respondToPermission = vi.fn(async () => ({ delivered: true as const }));
    const ctrl = createController({
      backend: {
        permissionCapability: 'responds',
        respondToPermission,
      },
    });
    const run: ExecutionRunState = {
      ...createRunningRun(),
      intent,
      permissionMode: intent === 'review' ? 'read-only' : 'default',
      runClass: 'long_lived',
      ioMode: 'streaming',
    };
    const runs = new Map([['run_1', run]]);
    const publishRequest = vi.fn();
    const handler = createExecutionRunControllerMessageHandler({
      ctrl,
      runId: 'run_1',
      sidechainId: 'sidechain_1',
      computeSidechainStreamText: () => null,
      sendAcp: async () => {},
      parentProvider: 'codex',
      runs,
      backendSupportsResume: true,
      writeActivityMarker: async () => {},
      getNowMs: () => 123,
      getPermissionRequestStore: () => ({
        publishRequest,
        registerResponseTargetHandler: vi.fn(() => vi.fn()),
      }),
    });

    handler({
      type: 'event',
      name: 'runtime.descriptor',
      payload: {
        v: 1,
        agentId: 'codex',
        agent: { backendMode: 'provider-private-mode' },
      },
    });
    handler({
      type: 'event',
      name: 'runtime.capabilities',
      payload: { permissions: { capability: 'responds' } },
    });
    handler({
      type: 'permission-request',
      id: 'provider-request-parent',
      reason: 'write',
      payload: intent === 'review'
        ? { toolName: 'AskUserQuestion', input: { questions: [{ question: 'Which branch?' }] } }
        : { toolName: 'write', input: { path: '/tmp/parent-prompt.txt' } },
    });

    expect(publishRequest).toHaveBeenCalledWith(expect.objectContaining({
      requestId: 'execution-run:run_1:controller-occurrence-1:provider-request-parent',
      responseTarget: expect.objectContaining({
        runtimeKind: run.backendId,
        providerRequestId: 'provider-request-parent',
        controllerOccurrenceId: 'controller-occurrence-1',
      }),
    }));
    expect(respondToPermission).not.toHaveBeenCalled();
  });
});
