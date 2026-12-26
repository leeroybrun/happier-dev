import { describe, expect, it, vi } from 'vitest';

import { readRetainedExecutionRunRecord } from '@/daemon/executionRunRegistry.testkit';

import { withCustomAcpEngine } from './acp';
import { openSession, startRun } from './host';

describe.each([['Session', openSession], ['kept Run', startRun]] as const)('ACP stop reasons in a %s', (surface, start) => {
  it('explains a provider refusal', () => withCustomAcpEngine(async engine => {
    const conversation = await start(engine, 'First message');
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
      await engine.vendor.replay!([{ id: '$prompt', result: { stopReason: 'refusal' } }]);
      expect(await conversation.outcome()).toMatchObject({ status: 'failed', reason: expect.stringMatching(/refused/i) });
      expect(engine.vendor.prompts).toHaveLength(1);
    } finally { await conversation.dispose(); }
  }));

  it('explains an empty end_turn while keeping the turn completed', () => withCustomAcpEngine(async engine => {
    const conversation = await start(engine, 'First message');
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
      await engine.vendor.replay!([{ id: '$prompt', result: { stopReason: 'end_turn' } }]);
      expect(await conversation.outcome()).toMatchObject({ status: 'completed' });
      const notice = 'finished without returning an answer';
      if (surface === 'Session') await vi.waitFor(() => expect(conversation.shown()).toContain(notice));
      // A Run's text is its result; whoever reads it must not take our sentence for the Agent's answer.
      else expect(conversation.shown()).not.toContain(notice);
      expect(engine.vendor.prompts).toHaveLength(1);
    } finally { await conversation.dispose(); }
  }));
});

it('explains when the ACP Agent ends the Session turn itself', () => withCustomAcpEngine(async engine => {
  const conversation = await openSession(engine, 'First message');
  try {
    await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
    await engine.vendor.replay!([{ id: '$prompt', result: { stopReason: 'cancelled' } }]);
    expect(await conversation.outcome()).toMatchObject({
      status: 'failed', reason: expect.stringMatching(/ended the turn itself/i),
    });
  } finally { await conversation.dispose(); }
}));

it('explains an ACP cancellation with the redacted Agent error', () => withCustomAcpEngine(async engine => {
  const conversation = await openSession(engine, 'First message');
  try {
    await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
    const errorLine = 'AsyncFiberError: An asynchronous Effect was executed with Effect.runSync';
    const fakeKey = 'test-secret-never-show';
    await engine.vendor.replay!([{ stderr: `${errorLine} api_key=${fakeKey}` },
      { id: '$prompt', result: { stopReason: 'cancelled' } }]);
    const outcome = await conversation.outcome();
    expect(outcome).toMatchObject({ status: 'failed', reason: expect.stringContaining(errorLine) });
    expect(outcome.reason).not.toContain(fakeKey);
  } finally { await conversation.dispose(); }
}));

it('keeps a requested Stop as a cancellation', () => withCustomAcpEngine(async engine => {
  const conversation = await openSession(engine, 'First message');
  try {
    await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
    await conversation.stop();
    expect(await conversation.outcome()).toMatchObject({ status: 'cancelled', reason: '' });
    expect(conversation.shown()).not.toContain('ended the turn itself');
  } finally { await conversation.dispose(); }
}));

// The audit's F/own cases 03–06 replay ACP v1 PromptResponse stop reasons.
describe.each([
  ['max_tokens', 'output limit'],
  ['max_turn_requests', 'request limit'],
] as const)('ACP %s', (stopReason, detail) => {
  it.each([['Session', openSession], ['finite Run', (engine: Parameters<typeof startRun>[0], text: string) =>
    startRun(engine, text, { bounded: true })]] as const)('explains the limit in a %s', (surface, start) => withCustomAcpEngine(async engine => {
    const conversation = await start(engine, 'First message');
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
      await engine.vendor.say('Half an answer');
      await engine.vendor.replay!([{ id: '$prompt', result: { stopReason } }]);
      expect(await conversation.outcome()).toMatchObject({ status: 'failed', reason: expect.stringContaining(detail) });
      if (surface === 'Session') expect(conversation.shown()).toContain('Half an answer');
      expect(engine.vendor.prompts).toHaveLength(1);
    } finally { await conversation.dispose(); }
  }));

  it('commits the partial answer once and delivers the waiting message in the same kept Run', () => withCustomAcpEngine(async engine => {
    const conversation = await startRun(engine, 'First message');
    try {
      await vi.waitFor(() => {
        expect(engine.vendor.prompts).toHaveLength(1);
        expect(conversation.working).toBe(true);
      });
      await engine.vendor.say('Half an ');
      await engine.vendor.say('answer');
      const waiting = conversation.sendWhileBusy('Next message', 'wait for turn');
      void waiting.catch(() => undefined);
      await engine.vendor.replay!([{ id: '$prompt', result: { stopReason } }]);
      await waiting;
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(2));
      const partialTurn = { state: 'completed', result: { kind: 'text', value: 'Half an answer' } };
      const run = conversation.readRun()!;
      expect(run).toMatchObject({ status: 'running', inputTurns: { last: partialTurn } });
      await vi.waitFor(async () => {
        expect((await readRetainedExecutionRunRecord(run.runId))?.state.inputTurns?.last).toMatchObject(partialTurn);
      });
      expect(engine.vendor.prompts[1]).toMatchObject({ conversation: engine.vendor.prompts[0]!.conversation,
        text: expect.stringContaining('Next message') });
      await engine.vendor.say('The second answer');
      await engine.vendor.finishTurn();
      expect(await conversation.outcome()).toMatchObject({ status: 'completed' });
      expect(conversation.readRun()).toMatchObject({ status: 'running', inputTurns: {
        last: { state: 'completed', result: { kind: 'text', value: 'The second answer' } },
      } });
    } finally { await conversation.dispose(); }
  }));
});
