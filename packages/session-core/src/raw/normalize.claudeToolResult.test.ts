import { describe, expect, it } from 'vitest';
import { normalizeRawMessage } from './normalize.js';
import { createReducer, reducer } from '../reducer/reducer.js';
import { normalizeToolCallForRendering } from '../tools/normalization/core/normalizeToolCallForRendering.js';

import { deriveSubAgentSidechainSubagents } from '../transcript/agentActivity/deriveSubAgentSidechainSubagents.js';
import { createSubagentToolPresenter } from '../tools/subagentToolPresentation.js';

it('recovers a native child title from the completed call when reopening its transcript', () => {
  const raw = (id: string, seq: number, data: object) => {
    const row = normalizeRawMessage(id, null, seq, { role: 'agent',
      content: { type: 'acp', agentId: 'opencode', data } }, { seq });
    if (!row) throw new Error('Expected a valid transcript row');
    return row;
  };
  const launch = raw('launch', 1, { type: 'tool-call', id: 'launch', callId: 'native-task', name: 'SubAgent', input: {} });
  const result = raw('result', 2, { type: 'tool-result', id: 'result', callId: 'native-task',
    output: { title: 'Cedar Helper', output: 'The child completed.' } });
  const { messages } = reducer(createReducer(), [launch, result]);
  expect(deriveSubAgentSidechainSubagents({ messages })).toMatchObject([{ display: { title: 'Cedar Helper' } }]);
});

describe('Claude canonical tool-result bodies', () => {
  it.each([false, true])('shows the observed child model live and cold, with background launch %s', (background) => {
    const launchId = 'toolu_child_probe';
    const model = 'claude-haiku-4-5-20251001';
    const raw = (id: string, seq: number, data: object, meta?: object) => {
      const row = normalizeRawMessage(id, null, seq, { role: 'agent', meta,
        content: { type: 'acp', agentId: 'claude', data } }, { seq });
      if (!row) throw new Error('Expected a valid transcript row');
      return row;
    };
    const call = raw('launch', 1, { type: 'tool-call', id: 'launch', callId: launchId, name: 'Agent',
      input: { subagent_type: 'general-purpose', model: 'haiku' } });
    const start = raw('ack', 2, { type: 'tool-result', id: 'ack', callId: launchId,
      output: { status: 'async_launched', resolvedModel: 'claude-haiku-5-5' } });
    const evidence = raw('child-tool-row', 3, { type: 'message', message: '', sidechainId: launchId },
      { sidechainAssistantModelId: model });
    const end = raw('end', 4, { type: 'tool-result', id: 'end', callId: launchId, output: 'Child result.' });
    const present = createSubagentToolPresenter({
      getAgentCore: () => null, resolveSessionAgentId: () => 'claude', formatAgentLikeIdForDisplay: id => id,
      resolveExecutionRunBackendLabel: () => null, resolveExecutionRunTitle: () => '',
      describeEffectiveModelMode: () => ({ appliedModelId: 'claude-sonnet-4-6' }), resolveSessionModelLabel: () => null,
      t: (key, values) => String(values?.label ?? key),
    });
    const assertLabels = (messages: ReturnType<typeof reducer>['messages'], status: string, expectedModel?: string) => {
      const card = messages.find(message => message.kind === 'tool-call');
      if (!card || card.kind !== 'tool-call') throw new Error('Expected an Agent tool card');
      const title = present({ tool: card.tool, metadata: null }).title;
      expect(title).not.toContain('claude-sonnet-4-6');
      expect(title).not.toMatch(/\bhaiku\b(?!-)/);
      if (expectedModel) expect(title).toContain(expectedModel);
      expect(card.children).toEqual([]);
      const [child] = deriveSubAgentSidechainSubagents({ messages });
      expect(child?.status).toBe(status);
      expect(child?.display.subtitle).toBe(expectedModel);
    };
    const launch = background ? [call, start] : [call];
    const state = createReducer();
    assertLabels(reducer(state, launch).messages, 'running');
    assertLabels(reducer(state, [evidence]).messages, 'running', model);
    assertLabels(reducer(state, [end]).messages, 'succeeded', model);
    assertLabels(reducer(createReducer(), [...launch, evidence, end]).messages, 'succeeded', model);
  });

  it.each([
    { name: 'Bash', body: 'command output\n', native: { stdout: 'command output\n', stderr: '', exitCode: 0, backgroundTaskId: 'job-1' } },
    { name: 'Agent', body: 'Task report', native: { content: [{ type: 'text', text: 'Task report' }], status: 'completed', agentId: 'child-1', totalTokens: 42 } },
  ])('keeps the same $name result for canonical output and historical native metadata', ({ name, body, native }) => {
    const results = [
      { role: 'agent' as const, content: { type: 'acp' as const, agentId: 'claude',
        data: { type: 'tool-result' as const, id: 'result-row', callId: 'call', output: native } } },
      { role: 'agent' as const, content: { type: 'output' as const, data: {
        type: 'user' as const, uuid: 'historical', toolUseResult: native,
        message: { role: 'user' as const, content: [{ type: 'tool_result' as const, tool_use_id: 'call', content: body }] },
      } } },
    ].map(raw => {
      const state = createReducer();
      const call = normalizeRawMessage('call-row', null, 1, { role: 'agent', content: { type: 'acp', agentId: 'claude',
        data: { type: 'tool-call', id: 'call-row', callId: 'call', name, input: {} } } });
      const result = normalizeRawMessage('result-row', null, 2, raw);
      if (!call || !result) throw new Error('Expected readable Claude tool rows');
      reducer(state, [call, result]);
      const id = state.toolIdToMessageId.get('call');
      const tool = id ? state.messages.get(id)?.tool : null;
      return tool ? normalizeToolCallForRendering(tool).result : null;
    });
    expect(results).toEqual([native, native]);
  });
});
