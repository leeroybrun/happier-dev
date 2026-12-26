import { computeContextPercentUsed } from '@happier-dev/protocol/usage/contextUsage';
import { createReducer, reducer } from '@happier-dev/session-core/reducer';

import { withCustomAcpEngine, withDroidEngine, withGeminiEngine, withKiloEngine } from './acp';
import { expect, it, vi } from 'vitest';
import { describeEngine } from './engineContract';
import { openSession, startRun } from './host';

describeEngine('Gemini', withGeminiEngine);
describeEngine('Kilo', withKiloEngine);

it('shows the same Droid context occupancy and capacity after reopening a Session', () => withDroidEngine(async engine => {
  const { vendor } = engine;
  const conversation = await openSession(engine, 'First message');
  const live = createReducer();
  const readContext = ({ latestUsage }: typeof live) => {
    const snapshot = latestUsage?.contextSnapshot;
    return snapshot ? { used: snapshot.usedTokens, size: snapshot.windowTokens, percent: computeContextPercentUsed(snapshot) } : null;
  };
  try {
    await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
    // Droid's two usage_update frames in recordings/droid-approval.conversation.json.
    vendor.acp!.notify('session/update', { sessionUpdate: 'usage_update', used: 12_775, size: 250_000 });
    await vendor.say('Done');
    vendor.acp!.notify('session/update', { sessionUpdate: 'usage_update', used: 12_814, size: 250_000 });
    await vendor.finishTurn();
    expect(await conversation.outcome()).toMatchObject({ status: 'completed' });

    let read = 0;
    await vi.waitFor(() => {
      const { rows, agentState } = conversation.readTranscriptSources();
      reducer(live, rows.slice(read), agentState);
      read = rows.length;
      expect(readContext(live)).toEqual({ used: 12_814, size: 250_000, percent: 5.1256 });
    });

    const { rows, agentState } = conversation.readTranscriptSources();
    const reopened = createReducer();
    reducer(reopened, rows, agentState, [], { mainHistoryStartLoaded: true });
    expect(readContext(reopened)).toEqual(readContext(live));
  } finally {
    await conversation.dispose();
  }
}));

it.each([
  { surface: 'Session', open: openSession, oldestReply: 'before the next message' },
  { surface: 'kept Run', open: startRun, oldestReply: 'before the next message' },
  { surface: 'Session', open: openSession, oldestReply: 'after the next answer' },
  { surface: 'kept Run', open: startRun, oldestReply: 'after the next answer' },
])('shows the next ACP answer in a $surface when the oldest Stop reply arrives $oldestReply', async ({ open, oldestReply }) => {
  const cancelledReplies: Array<() => Promise<void>> = [];
  await withCustomAcpEngine(async engine => {
    const { vendor } = engine;
    const conversation = await open(engine, 'First message');
    const stop = async (count: number) => {
      await vi.waitFor(() => {
        expect(vendor.prompts).toHaveLength(count);
        expect(conversation.working).toBe(true);
      }, { timeout: 5_000 });
      await vendor.say(`Partial answer ${count}`);
      await conversation.stop();
      expect((await conversation.outcome()).status).toBe('cancelled');
      await vi.waitFor(() => expect(cancelledReplies).toHaveLength(count));
    };
    try {
      await stop(1);
      await conversation.send('Second message');
      await stop(2);
      await cancelledReplies[1]!();
      if (oldestReply === 'before the next message') await cancelledReplies[0]!();

      await conversation.send('Third message');
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(3), { timeout: 5_000 });
      await vendor.say('The third answer');
      await vendor.finishTurn();
      expect((await conversation.outcome()).status).toBe('completed');
      expect(conversation.shown()).toContain('The third answer');

      if (oldestReply === 'after the next answer') {
        await cancelledReplies[0]!();
        await conversation.send('Fourth message');
        await vi.waitFor(() => expect(vendor.prompts).toHaveLength(4), { timeout: 5_000 });
        await vendor.say('The fourth answer');
        await vendor.finishTurn();
        expect((await conversation.outcome()).status).toBe('completed');
        expect(conversation.shown()).toContain('The fourth answer');
      }
      expect(new Set(vendor.prompts.map(prompt => prompt.conversation)).size).toBe(1);
    } finally {
      await conversation.dispose();
    }
  }, reply => cancelledReplies.push(reply));
});

it('shows the next ACP answer in a one-off Run after two replacements', async () => {
  const cancelledReplies: Array<() => Promise<void>> = [];
  await withCustomAcpEngine(async engine => {
    const { vendor } = engine;
    const run = await startRun(engine, 'First message', { bounded: true });
    try {
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
      await run.sendWhileBusy('Second message', 'stop and send');
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(2), { timeout: 5_000 });
      await run.sendWhileBusy('Third message', 'stop and send');
      await vi.waitFor(() => {
        expect(cancelledReplies).toHaveLength(2);
        expect(vendor.prompts).toHaveLength(3);
      }, { timeout: 5_000 });
      expect(vendor.prompts[2]).toMatchObject({ text: expect.stringContaining('Third message') });
      await cancelledReplies[1]!();
      await cancelledReplies[0]!();
      await vendor.say('The third answer');
      await vendor.finishTurn();
      await vi.waitFor(() => expect(run.readRun()?.status).toBe('succeeded'), { timeout: 5_000 });
      expect(run.shown()).toContain('The third answer');
      expect(new Set(vendor.prompts.map(prompt => prompt.conversation)).size).toBe(1);
    } finally {
      await run.dispose();
    }
  }, reply => cancelledReplies.push(reply));
});

it('keeps the ACP sign-in refusal reason and code in a failed background Run', async () => {
  await withGeminiEngine(async engine => {
    const reason = 'Use the company account selected in your browser.';
    const secret = 'fake-acp-auth-secret-token';
    engine.vendor.refuseStart(`${reason} Bearer ${secret}`, -32000);
    const run = await startRun(engine, 'First message');
    try {
      expect((await run.outcome()).status).toBe('failed');
      expect(run.readRun()?.error).toMatchObject({
        message: expect.stringContaining(reason),
        runtimeIssueV1: { source: 'auth_error', failureCause: {
          failureReason: 'authentication_required', providerErrorCode: -32000,
          providerErrorMessage: expect.stringContaining(reason),
        } },
      });
      expect(run.shown()).not.toContain(secret);
      expect(engine.vendor.prompts).toEqual([]);
    } finally {
      await run.dispose();
    }
  });
});

it('settles a Droid Run when the recorded sign-in refusal prevents opening its conversation', async () => {
  await withDroidEngine(async engine => {
    // Droid 1.40.0, session/new after initialize with FACTORY_API_KEY=invalid.
    engine.vendor.refuseStart(
      'Authentication required: Authentication failed. Please log in using /login or set a valid FACTORY_API_KEY environment variable.',
      -32000,
    );
    const run = await startRun(engine, 'First message');
    try {
      expect((await run.outcome()).status).toBe('failed');
      expect(run.readRun()?.error?.runtimeIssueV1).toMatchObject({
        source: 'auth_error', code: 'provider_endpoint_auth_required',
        failureCause: { phase: 'authentication', failureReason: 'authentication_required', providerErrorCode: -32000 },
      });
      expect(engine.vendor.prompts).toEqual([]);
    } finally {
      await run.dispose();
    }
  });
});

it('leaves no turn running when the Agent refuses a message it already holds, and takes the next one', async () => {
  await withGeminiEngine(async engine => {
    const { vendor } = engine;
    const conversation = await openSession(engine, 'First message');
    try {
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
      await vendor.finishTurn();
      await conversation.outcome();
      vendor.refuseNextMessage!('This image format is not supported.');
      await conversation.send('Refused message');
      await vi.waitFor(() => expect(conversation.shown()).toContain('acp_input_rejected_before_effect'), { timeout: 5_000 });
      await vi.waitFor(() => expect(conversation.working).toBe(false));
      await conversation.outcome();
      await conversation.send('Next message');
      await vi.waitFor(() => expect(vendor.prompts.map(prompt => prompt.text)).toEqual(
        ['First message', 'Next message'].map(text => expect.stringContaining(text))), { timeout: 5_000 });
      await vi.waitFor(() => expect(conversation.working).toBe(true));
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual({ status: 'completed', reason: '' });
    } finally {
      await conversation.dispose();
    }
  });
});
