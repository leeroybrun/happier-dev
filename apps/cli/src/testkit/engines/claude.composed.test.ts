import { describe, expect, it, vi } from 'vitest';
import { computeSessionConfigOptionControlsFromOverride, resolveSessionConfigOptionOverridesFromMetadata } from '@happier-dev/agents';
import { CLAUDE_CODE_STATIC_MODELS } from '../../../../../packages/plugins/claude/src/provider/catalog';
import { createReducer, reducer } from '@happier-dev/session-core/reducer';
import { openSession, startRun } from './host';
import { withClaudeEngine } from './claude';
import recording from './recordings/claude.json';
import { describeEngine } from './engineContract';

describeEngine('Claude', withClaudeEngine, recording);

const programNotice = 'A project hook could not load';
const programNoticeFrame = {
  type: 'system', subtype: 'informational', level: 'warning',
  session_id: '$conversation', uuid: '$id', content: programNotice,
} as const;

it('shows a program warning as a Session notice', () => withClaudeEngine(async engine => {
  const conversation = await openSession(engine, 'First message');
  try {
    await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
    await engine.vendor.say('The model reply');
    await engine.vendor.replay!([programNoticeFrame]);
    await engine.vendor.finishTurn();
    expect(await conversation.outcome()).toMatchObject({ status: 'completed' });
    expect(conversation.readTranscriptSources().rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'event', content: { type: 'message', message: programNotice } }),
    ]));
  } finally { await conversation.dispose(); }
}));

describe.each([
  { name: 'kept Run', bounded: false },
  { name: 'bounded Run', bounded: true },
])('$name program notices', ({ bounded }) => {
  it.each([
    { label: 'a reply followed by a warning', answer: 'The model reply' },
    { label: 'a warning on its own', answer: '' },
  ])('settles $label using only model output', ({ answer }) => withClaudeEngine(async engine => {
    const conversation = await startRun(engine, 'First message', { bounded });
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
      if (answer) await engine.vendor.say(answer);
      await engine.vendor.replay!([programNoticeFrame]);
      await engine.vendor.finishTurn();
      await conversation.outcome();
      expect(conversation.readRun()?.inputTurns?.last).toMatchObject({
        state: 'completed', result: { kind: 'text', value: answer },
      });
    } finally { await conversation.dispose(); }
  }));
});

it('shows the provider capacity preview for a Claude 529', () => withClaudeEngine(async engine => {
  const conversation = await openSession(engine, 'First message');
  try {
    await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
    const message = 'API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}';
    await engine.vendor.replay!([
      { type: 'assistant', error: 'server_error', is_api_error_message: true, api_error_status: 529,
        session_id: '$conversation', uuid: '$id', parent_tool_use_id: null,
        message: { id: '$id', role: 'assistant', type: 'message', model: '<synthetic>', content: [{ type: 'text', text: message }] } },
      { type: 'result', subtype: 'success', is_error: true, api_error_status: 529,
        session_id: '$conversation', uuid: '$id', result: message },
    ]);
    expect((await conversation.outcome()).status).toBe('failed');
    expect(conversation.shown()).toContain('The provider is at capacity. Try again shortly.');
  } finally { await conversation.dispose(); }
}));

it.each([
  ['Session', openSession, true],
  ['kept Run', startRun, true],
  ['one-off Run', (engine: Parameters<typeof startRun>[0], text: string) => startRun(engine, text, { bounded: true }), false],
] as const)('reports an upstream cancellation message as a failure in a %s', async (_surface, start, canContinue) => {
  await withClaudeEngine(async engine => {
    const { vendor } = engine;
    const conversation = await start(engine, 'First message');
    try {
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1));
      if (canContinue) {
        await conversation.stop();
        expect(await conversation.outcome()).toMatchObject({ status: 'cancelled' });
        await conversation.send('Trigger the upstream failure');
        await vi.waitFor(() => expect(vendor.prompts).toHaveLength(2));
      }
      const reason = 'API Error: 500 context canceled';
      await vendor.replay!([{
        session_id: '$conversation', uuid: '$id', type: 'result', subtype: 'success',
        is_error: true, num_turns: 1, result: reason, queued_turn_count: 0,
      }]);
      expect(await conversation.outcome()).toEqual({ status: 'failed', reason: expect.stringContaining(reason) });
      if (canContinue) {
        await conversation.send('Message after the failure');
        await vi.waitFor(() => expect(vendor.prompts.at(-1)?.text).toContain('Message after the failure'));
        await vendor.say('The next reply');
        await vendor.finishTurn();
        expect(await conversation.outcome()).toMatchObject({ status: 'completed' });
        expect(conversation.shown()).toContain('The next reply');
      }
    } finally {
      await conversation.dispose();
    }
  });
});

it('shows the applied effort from a running Session until a later choice takes effect', async () => {
  await withClaudeEngine(async engine => {
    const model = 'claude-sonnet-5-5';
    const configOptions = CLAUDE_CODE_STATIC_MODELS.find(candidate => candidate.id === model)?.modelOptions ?? [];
    const conversation = await openSession({ ...engine, model, effort: 'high' }, 'First message');
    try {
      const readEffortControl = () => {
        const metadata = conversation.readMetadata();
        return computeSessionConfigOptionControlsFromOverride({ agentId: engine.agentId, configOptions, modelScope: { modelId: model, activeMetadata: metadata },
          overrides: resolveSessionConfigOptionOverridesFromMetadata({ metadata, configOptions }),
        })?.find(control => control.option.id === engine.effortOption);
      };
      await vi.waitFor(() => expect(engine.vendor.prompts[0]).toMatchObject({ model, effort: 'high' }));
      await engine.vendor.say('The model is running');
      await vi.waitFor(() => expect(conversation.readMetadata()?.sessionModelsV1?.availableModels
        .find(candidate => candidate.id === model)?.modelOptions?.find(option => option.id === engine.effortOption)?.currentValue).toBe('high'));
      expect(readEffortControl()).toMatchObject({ option: { currentValue: 'high' }, requestedValue: 'high', isPending: false });
      await conversation.chooseEffort('low');
      expect(readEffortControl()).toMatchObject({ option: { currentValue: 'high' }, requestedValue: 'low', isPending: true });
    } finally {
      await engine.vendor.finishTurn();
      await conversation.dispose();
    }
  });
});

it.each([['Session', openSession], ['background Run', startRun]] as const)('does not go on with an unread message after Stop, as a %s', async (_surface, start) => {
  await withClaudeEngine(async engine => {
    const { vendor } = engine;
    const conversation = await start(engine, 'First message');
    try {
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1));
      await vi.waitFor(() => expect(conversation.working).toBe(true));
      const followUp = conversation.sendWhileBusy('Also this', 'add to turn').catch(() => undefined);
      await vi.waitFor(() => expect(vendor.steers).toHaveLength(1));
      await conversation.stop();
      expect(await conversation.outcome()).toMatchObject({ status: 'cancelled' });
      await followUp;
      // The conversation stays usable, and its next turn is the one the person asks for.
      await conversation.send('Next message');
      await vi.waitFor(() => expect(vendor.prompts.at(-1)!.text).toContain('Next message'));
      expect(vendor.prompts.some(prompt => prompt.text.includes('Also this'))).toBe(false);
    } finally {
      await conversation.dispose();
    }
  });
});

describe.each([['Session', openSession], ['background Run', startRun]] as const)('says why in a %s', (_surface, start) => {
  const SECRET = 'fake-vendor-secret-token';

  it('when the model provider turned the request down', () => withClaudeEngine(async engine => {
    const conversation = await start(engine, 'First message');
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1), { timeout: 5_000 });
      const said = `API Error: 400 This model does not support images. Bearer ${SECRET}`;
      const refusal = { api_error_status: 400, api_error_type: 'invalid_request_error', session_id: '$conversation', uuid: '$id' };
      // Claude Code writes its own row for the refusal and then ends the turn with the same words.
      await engine.vendor.replay!([
        { ...refusal, type: 'assistant', error: 'invalid_request', is_api_error_message: true, parent_tool_use_id: null,
          message: { id: '$id', role: 'assistant', type: 'message', model: '<synthetic>', content: [{ type: 'text', text: said }] } },
        { ...refusal, type: 'result', subtype: 'success', is_error: true, result: said },
      ]);
      const { status, reason } = await conversation.outcome();
      expect(status).toBe('failed');
      expect(reason).toContain('This model does not support images.');
      expect(conversation.shown()).not.toContain(SECRET);
    } finally { await conversation.dispose(); }
  }));

  it('when Claude gives up without a refusal from the provider', () => withClaudeEngine(async engine => {
    const conversation = await start(engine, 'First message');
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1), { timeout: 5_000 });
      await engine.vendor.replay!([{ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: '$conversation', uuid: '$id',
        errors: [`The last tool call could not be repeated. Bearer ${SECRET}`] }]);
      const { status, reason } = await conversation.outcome();
      expect(status).toBe('failed');
      expect(reason).toContain('The last tool call could not be repeated.');
      expect(reason).not.toContain('error_during_execution');
      expect(conversation.shown()).toContain('claude_error_during_execution');
      expect(conversation.shown()).not.toContain(SECRET);
    } finally { await conversation.dispose(); }
  }));

  it('when Claude ends on a later message', () => withClaudeEngine(async engine => {
    const conversation = await start(engine, 'First message');
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1), { timeout: 5_000 });
      await engine.vendor.finishTurn();
      await conversation.outcome();
      engine.vendor.refuseStart(`(node:1) Warning: an old setting is ignored\nRequests for this workspace are under review. Bearer ${SECRET}`);
      await conversation.send('Second message').catch(() => undefined);
      const { status, reason } = await conversation.outcome();
      expect(status).toBe('failed');
      expect(reason).toContain('Requests for this workspace are under review.');
      expect(conversation.shown()).not.toContain(SECRET);
    } finally { await conversation.dispose(); }
  }));
});

it('shows a question as one row with its answer, live and after reopening', () => withClaudeEngine(async engine => {
  const { vendor } = engine;
  const conversation = await openSession(engine, 'First message');
  const live = createReducer();
  let read = 0;
  /** The question's rows as the open App has them, and as one that opens this Session now. */
  const questionRows = () => {
    const { rows, agentState } = conversation.readTranscriptSources();
    reducer(live, rows.slice(read), agentState);
    read = rows.length;
    const reopened = createReducer();
    reducer(reopened, rows, agentState, [], { mainHistoryStartLoaded: true });
    return [live, reopened].map(({ messages }) => [...messages.values()].flatMap(({ tool }) => tool ? [tool] : []));
  };
  try {
    await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
    const told = vendor.askQuestions([{ header: 'Target', question: 'Where should it go?', multiSelect: false, options: [
      { label: 'Preview', description: 'For the team' }, { label: 'Production', description: 'For everybody' }] }]);
    await vi.waitFor(() => expect(conversation.openAsks).toBe(1), { timeout: 5_000 });
    for (const tools of questionRows()) {
      expect(tools).toMatchObject([{ name: 'AskUserQuestion', state: 'running', permission: { status: 'pending' },
        input: { questions: [{ question: 'Where should it go?', options: [{ label: 'Preview' }, { label: 'Production' }] }] } }]);
    }
    await conversation.answerQuestions(['Production']);
    expect(await told).toEqual({ 'Where should it go?': 'Production' });
    await vendor.say('On its way');
    await vendor.finishTurn();
    expect(await conversation.outcome()).toMatchObject({ status: 'completed' });
    for (const tools of questionRows()) {
      expect(tools).toMatchObject([{ name: 'AskUserQuestion', state: 'completed', permission: { status: 'approved' } }]);
      expect(JSON.stringify(tools[0]!.result)).toContain('Production');
    }
  } finally {
    await conversation.dispose();
  }
}));
