import { describe, expect, it, vi } from 'vitest';

import { withClaudeEngine } from './claude';
import { withCodexEngine } from './codex';
import { openSession } from './host';
import { withOpenCodeEngine } from './opencode';

it('returns an approved-tool follow-up for the next turn if OpenCode finishes before dispatch', () =>
  withOpenCodeEngine(async engine => {
    const followup = 'Review the approved output';
    const session = await openSession(engine, 'Run the approved tool');
    const catalogRequested = Promise.withResolvers<void>();
    const releaseCatalog = Promise.withResolvers<void>();
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1), { timeout: 5_000 });
      const permission = engine.vendor.askForTool({ name: 'Bash', input: { command: 'echo approved' } });
      await vi.waitFor(() => expect(session.openAsks).toBe(1), { timeout: 5_000 });
      await session.answer('approved');
      expect(await permission).toBe('allowed');
      expect(session.working).toBe(true);

      engine.vendor.holdNextCommandCatalog(async () => {
        catalogRequested.resolve();
        await releaseCatalog.promise;
      });
      const submit = session.sendWhileBusy(`/review ${followup}`, 'add to turn');
      void submit.catch(() => undefined);
      await catalogRequested.promise;
      expect(session.working).toBe(true);
      await engine.vendor.finishTurnAndDrainEvents();
      releaseCatalog.resolve();

      await vi.waitFor(() => expect(session.readRefusals()).toEqual(['conditional_steer_unavailable']), { timeout: 5_000 });
      expect(engine.vendor.steers).toEqual([]);
      expect(engine.vendor.prompts).toHaveLength(1);
      expect(await session.outcome()).toMatchObject({ status: 'completed' });
    } finally {
      releaseCatalog.resolve();
      await session.dispose();
    }
  }));

describe.each([
  ['OpenCode', withOpenCodeEngine],
  ['Codex', withCodexEngine],
  ['Claude', withClaudeEngine],
] as const)('%s Session', (_agent, withEngine) => {
  it.each(['at Allow', 'while the tool runs', 'after the turn ends'] as const)(
    'delivers the follow-up once %s after a tool approval with a healthy connection',
    phase => withEngine(async engine => {
      const first = 'Run the approved tool';
      const followup = 'Reply to this follow-up';
      const vendor = engine.vendor;
      const session = await openSession(engine, first);
      const toolStarted = Promise.withResolvers<void>();
      const finishTool = Promise.withResolvers<void>();
      try {
        await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
        const permission = vendor.askForTool({ name: 'Bash', input: { command: 'echo approved' } }, async () => {
          toolStarted.resolve();
          await finishTool.promise;
        });
        await vi.waitFor(() => expect(session.openAsks).toBe(1), { timeout: 5_000 });

        const allow = session.answer('approved');
        if (phase === 'while the tool runs') {
          await allow;
          await toolStarted.promise;
        }
        if (phase === 'after the turn ends') {
          finishTool.resolve();
          await allow;
          expect(await permission).toBe('allowed');
          await vendor.finishTurn();
          expect(await session.outcome()).toMatchObject({ status: 'completed' });
        }

        const sent = session.sendWhileBusy(followup, 'add to turn');
        void sent.catch(() => undefined);
        await allow;
        const arrivals = () => [...vendor.prompts.map(prompt => prompt.text), ...vendor.steers]
          .filter(text => text.includes(followup));
        await vi.waitFor(() => expect(arrivals()).toHaveLength(1), { timeout: 5_000 });
        finishTool.resolve();
        expect(await permission).toBe('allowed');
        await sent;
        await vendor.finishTurn();
        expect(await session.outcome()).toMatchObject({ status: 'completed' });
        expect(session.readRefusals()).toEqual([]);
        expect(arrivals()).toHaveLength(1);
      } finally {
        finishTool.resolve();
        await session.dispose();
      }
    }),
  );
});
