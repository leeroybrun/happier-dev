import { createReducer, reducer } from '@happier-dev/session-core/reducer';
import { expect, it, vi } from 'vitest';

import { stopWorkflowPendingExecutionRunInput } from '@/daemon/workflows/stepExecution';

import { withClaudeEngine } from './claude';
import { withCodexEngine } from './codex';
import { createRunParentSession, startRun } from './host';
import { withOpenCodeEngine } from './opencode';
import type { WithSimulatedEngine } from './types';

const engines: readonly [string, WithSimulatedEngine][] = [
  ['OpenCode', withOpenCodeEngine],
  ['Codex', withCodexEngine],
  ['Claude', withClaudeEngine],
];

const held = () => {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
};

it.each(engines.flatMap(([name, withEngine]) => [
  ...(name === 'Claude' ? [] : [{ name, withEngine, scope: 'attached' }]),
  { name, withEngine, scope: 'detached' },
  ...(name === 'OpenCode' ? [{ name, withEngine, scope: 'workflow' }] : []),
]))('stops only the selected $scope Run while two $name Runs ask for approval', ({ withEngine, scope }) =>
  withEngine(first => withEngine(async second => {
    // The parent Session still has a write awaiting Home. This Run owns only its own request.
    const home = held();
    const attached = scope === 'attached' ? createRunParentSession(first, () => home.promise) : undefined;
    const stopped = await startRun(first, 'First command', {
      attached, ...(scope === 'workflow' ? { workflowRunId: 'workflow-run-1' } : {}),
    });
    const continuing = await startRun(second, 'Second command');
    const shell = { name: 'Bash', input: { command: 'printf RUNSTOPASK' } };
    try {
      await vi.waitFor(() => {
        expect(first.vendor.prompts).toHaveLength(1);
        expect(second.vendor.prompts).toHaveLength(1);
      }, { timeout: 5_000 });
      void first.vendor.askForTool(first.grantableTool ?? shell).catch(() => undefined);
      const answer = second.vendor.askForTool(second.grantableTool ?? shell);
      void answer.catch(() => undefined);
      await vi.waitFor(() => {
        expect(stopped.openAsks, stopped.shown()).toBe(1);
        expect(continuing.openAsks, continuing.shown()).toBe(1);
      }, { timeout: 5_000 });
      const [requestId] = Object.keys(stopped.pendingAsks);

      const transcript = createReducer();
      const before = stopped.readRunTranscriptSources();
      const beforeTranscript = reducer(transcript, before.rows, before.agentState);
      const readPermission = (view: ReturnType<typeof reducer>) =>
        view.messages.find(row => row.kind === 'tool-call' && row.tool.permission?.id === requestId);
      if (attached) expect(readPermission(beforeTranscript)).toMatchObject({ tool: { permission: { status: 'pending' } } });

      let result: unknown;
      const run = stopped.readRun();
      const stop = scope === 'workflow' ? stopWorkflowPendingExecutionRunInput({
        runId: run!.runId, localInputId: run!.inputTurns!.current!.inputIds[0]!,
        stop: async () => {
          const result = await stopped.stopRun();
          if (result.ok) return { ok: true };
          expect(result.errorCode).toBeDefined();
          return { ok: false, errorCode: result.errorCode! };
        },
        get: async () => ({ ok: true, result: await stopped.readRunResponse() }),
      }) : stopped.stopRun();
      void stop.then(value => { result = value; }, error => { result = error; });
      await vi.waitFor(() => expect(result, stopped.shown()).toMatchObject(scope === 'workflow'
        ? { kind: 'cancelled', code: 'execution_run_input_cancelled' }
        : { ok: true, status: 'cancelled' }), { timeout: 4_000 });
      expect(stopped.openAsks).toBe(0);
      expect(stopped.readRunAgentState().completedRequests?.[requestId!]).toMatchObject({ status: 'canceled', decision: 'abort' });
      if (attached) {
        const after = stopped.readRunTranscriptSources();
        const updated = reducer(transcript, after.rows.slice(before.rows.length), after.agentState);
        const reopened = reducer(createReducer(), after.rows, after.agentState, [], { mainHistoryStartLoaded: true });
        for (const view of [updated, reopened]) {
          expect(readPermission(view)).toMatchObject({ tool: { permission: { status: 'canceled' } } });
        }
      }
      expect(continuing.openAsks).toBe(1);
      await continuing.answer('approved');
      expect(await answer).toBe('allowed');
      await second.vendor.finishTurn();
      expect((await continuing.outcome()).status).toBe('completed');
    } finally {
      home.release();
      await Promise.all([stopped.dispose(), continuing.dispose()]);
    }
  })), 30_000);

it('retires an unanswered OpenCode question when Stop ends the Run', () =>
  withOpenCodeEngine(async ({ vendor, ...engine }) => {
    const run = await startRun({ ...engine, vendor }, 'Ask and finish');
    try {
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
      void vendor.askQuestions([{ header: 'Target', question: 'Where should it go?', options: [
        { label: 'Preview', description: 'For the team' },
        { label: 'Production', description: 'For everybody' },
      ] }]).catch(() => undefined);
      await vi.waitFor(() => expect(run.openAsks).toBe(1), { timeout: 5_000 });
      const [requestId] = Object.keys(run.pendingAsks);
      expect(await run.stopRun()).toMatchObject({ ok: true, status: 'cancelled' });
      expect(run.openAsks).toBe(0);
      expect(run.readRunAgentState().completedRequests?.[requestId!]).toMatchObject({ status: 'canceled' });
    } finally { await run.dispose(); }
  }), 20_000);

it('retires a Claude plan approval when Stop ends the Run', () =>
  withClaudeEngine(async engine => {
    const run = await startRun(engine, 'Make a plan');
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1), { timeout: 5_000 });
      void engine.vendor.askForTool({ name: 'ExitPlanMode', input: { plan: 'Write and verify sample.txt.' } })
        .catch(() => undefined);
      await vi.waitFor(() => expect(run.openAsks).toBe(1), { timeout: 5_000 });
      const [requestId] = Object.keys(run.pendingAsks);
      expect(run.pendingAsks[requestId!]?.tool).toBe('ExitPlanMode');
      expect(await run.stopRun()).toMatchObject({ ok: true, status: 'cancelled' });
      expect(run.openAsks).toBe(0);
      expect(run.readRunAgentState().completedRequests?.[requestId!]).toMatchObject({ status: 'canceled' });
    } finally { await run.dispose(); }
  }), 20_000);

it('retires an approval when the bounded Codex Run ends on its own', () =>
  withCodexEngine(async engine => {
    const run = await startRun(engine, 'Finish while an approval is open', { bounded: true });
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1), { timeout: 5_000 });
      void engine.vendor.askForTool(engine.grantableTool!)
        .catch(() => undefined);
      await vi.waitFor(() => expect(run.openAsks).toBe(1), { timeout: 5_000 });
      const [requestId] = Object.keys(run.pendingAsks);
      await engine.vendor.finishTurn();
      await run.waitForRunTerminal();
      expect(run.readRun()?.status).toBe('succeeded');
      expect(run.readRunAgentState().requests?.[requestId!]).toBeUndefined();
    } finally { await run.dispose(); }
  }), 20_000);
