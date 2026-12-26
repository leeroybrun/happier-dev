import { expect, it, vi } from 'vitest';

import { withClaudeEngine } from './claude';
import { withCodexEngine } from './codex';
import { startRun } from './host';

const codexFailure = {
  method: 'turn/completed',
  params: { threadId: '$conversation', turn: { id: '$turn', status: 'failed',
    error: { message: 'You have hit your usage limit.', codexErrorInfo: 'usageLimitExceeded' } } },
};
for (const [agent, withEngine] of [['Codex', withCodexEngine], ['Claude', withClaudeEngine]] as const) {
  it.each([['kept', {}], ['one-off', { bounded: true }]] as const)(
    `${agent} delivers Stop and send once after a failed answer in a detached %s Run`, (_shape, options) =>
    withEngine(async engine => {
      const { vendor } = engine;
      const run = await startRun(engine, 'Repair the build', options);
      try {
        await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1));
        await vi.waitFor(() => expect(run.readRun()?.inputTurns?.current?.turnId).toBeTruthy());
        const stoppedTurn = run.readRun()!.inputTurns!.current!.turnId;
        await vendor.say('I started the build.');
        if (agent === 'Codex') await vendor.replay([codexFailure], true);
        const replacement = run.sendWhileBusy('Skip the build', 'stop and send');
        if (agent === 'Claude') await vendor.hitUsageLimit();
        await replacement;
        await vi.waitFor(() => expect(vendor.prompts).toHaveLength(2));
        expect(run.readRun()?.inputTurns?.last).toMatchObject({
          turnId: stoppedTurn, state: 'failed', error: { code: agent === 'Codex' ? 'usage_limit' : 'claude_error_during_execution' },
        });
        expect(vendor.prompts[1]).toMatchObject({ conversation: vendor.prompts[0]!.conversation });
        expect(vendor.prompts[1]!.text).toContain('Skip the build');
        await vendor.say('I skipped the build.');
        await vendor.finishTurn();
        await vi.waitFor(() => expect(run.shown()).toContain('I skipped the build.'));
        expect(vendor.prompts).toHaveLength(2);
      } finally { await run.dispose(); }
    }), 60_000);
}
