import axios from 'axios';
import { describe, expect, it, vi } from 'vitest';
import { SessionSubagentCustodyMutationRequestV1Schema } from '@happier-dev/protocol/sessions/subagents/durableCustodyV1';

import type { AgentMessage } from '@/agent/core/AgentMessage';


import { withCodexEngine } from './codex';
import childApprovalRecording from './recordings/codex-child-approval.json';
import recording from './recordings/codex.json';
import { describeEngine } from './engineContract';
import { createRunParentSession, openSession, startRun } from './host';
import { projectRuntimeIssueForServer, readNativeFailureReason } from '@/api/session/client/transport/mutations/projectRuntimeIssueForServer';
import { splitDurableSessionToolOutput } from '@/api/session/client/transport/outboundSessionMessagePayload';
import { readRetainedExecutionRunRecord } from '@/daemon/executionRunRegistry';

// Isolate only the OS-user startup lock of the Codex client.
vi.mock('node:os', async importOriginal => {
  const actual = await importOriginal<typeof import('node:os')>();
  return { ...actual, userInfo: () => ({ ...actual.userInfo(), homedir: process.env.TMPDIR || actual.userInfo().homedir }) };
});

describeEngine('Codex', withCodexEngine, recording);

it('keeps a native command open after the answer', async () => withCodexEngine(async engine => {
  const conversation = await openSession(engine, 'Start the development server');
  try {
    await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
    // Codex 0.177.3 emitted this item and ended the turn while the process served HTTP.
    await engine.vendor.replay!([{
      method: 'item/started',
      params: {
        threadId: '$conversation', turnId: '$turn',
        item: {
          type: 'commandExecution', id: 'dev-server', processId: 'native-process',
          command: "/bin/bash -lc 'python3 -u -m http.server 0 --bind 127.0.0.1'",
          source: 'unifiedExecStartup', status: 'inProgress', exitCode: null,
        },
      },
    }]);
    await engine.vendor.finishTurn();
    expect(await conversation.outcome()).toEqual({ status: 'completed', reason: '' });
    await vi.waitFor(() => expect(conversation.shown()).toContain('dev-server'));
    const displayed = (JSON.parse(conversation.shown()) as unknown[]).filter(Array.isArray);
    expect(displayed).not.toContainEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'tool-result', callId: 'dev-server' }),
    ]));
  } finally { await conversation.dispose(); }
}));

it.each([['Session', openSession], ['background Run', startRun]] as const)(
  'settles Stop for a %s when Codex has already finished without a terminal receipt', async (_surface, start) => {
    await withCodexEngine(async engine => {
      const conversation = await start(engine, 'First message');
      try {
        await vi.waitFor(() => expect(conversation.working).toBe(true));
        await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
        // Codex 0.177.3 returns -32600 for an idle thread.
        engine.vendor.finishWithoutTerminal();
        await conversation.stop();
        expect((await conversation.outcome()).status).toBe('completed');
        expect(engine.vendor.stops).toBe(1);
      } finally { await conversation.dispose(); }
    });
  },
);

describe('Codex provider failure previews', () => {
  const threadId = '$conversation';
  const turnId = '$turn';
  const failed = (error: object) => ({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'failed', error } } });
  const unauthorized = 'unexpected status 401 Unauthorized: Missing bearer or basic authentication in header';

  it('uses the 401 from the retry when Codex gives up with Other', () => withCodexEngine(async engine => {
    const conversation = await startRun(engine, 'First message');
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
      // provider-bridge-protocol Codex auth-failure recording, with ids and URL removed.
      await engine.vendor.replay!([
        { method: 'error', params: { threadId, turnId, willRetry: true, error: { message: unauthorized,
          codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: 401 } }, additionalDetails: null } } },
        { method: 'error', params: { threadId, turnId, willRetry: false, error: { message: unauthorized,
          codexErrorInfo: 'other', additionalDetails: null } } },
        failed({ message: unauthorized, codexErrorInfo: 'other', additionalDetails: null }),
      ]);
      expect((await conversation.outcome()).status).toBe('failed');
      const issue = conversation.readRun()?.error?.runtimeIssueV1;
      expect(issue).toMatchObject({ code: 'provider_endpoint_auth_required', source: 'auth_error', failureCause: { httpStatus: 401 } });
      expect(projectRuntimeIssueForServer(issue!).sanitizedPreview).toMatch(/sign in to Codex/i);
      expect(conversation.shown()).not.toContain(unauthorized);
    } finally { await conversation.dispose(); }
  }));

  it('names the model the ChatGPT account cannot use', () => withCodexEngine(async engine => {
    const conversation = await startRun(engine, 'First message');
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
      await engine.vendor.replay!([failed({ codexErrorInfo: 'badRequest', additionalDetails: null,
        message: JSON.stringify({ type: 'error', status: 400, error: { type: 'invalid_request_error',
          message: "The 'gpt-5.6-sol' model is not supported when using Codex with a ChatGPT account." } }),
      })]);
      expect((await conversation.outcome()).status).toBe('failed');
      const issue = conversation.readRun()?.error?.runtimeIssueV1;
      expect(issue?.failureCause?.failureReason).toBe('model_selection_required');
      const published = projectRuntimeIssueForServer(issue!);
      expect(readNativeFailureReason(issue!, published)?.line).toContain('gpt-5.6-sol');
      expect(published.sanitizedPreview).not.toMatch(/plan|payment/i);
    } finally { await conversation.dispose(); }
  }));

  it.each([{ responseTooManyFailedAttempts: { httpStatusCode: 503 } }, 'serverOverloaded'])(
    'shows one capacity preview for %j', codexErrorInfo => withCodexEngine(async engine => {
      const conversation = await openSession(engine, 'First message');
      try {
        await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
        await engine.vendor.replay!([failed({ message: 'The model is at capacity.', codexErrorInfo, additionalDetails: null })]);
        expect((await conversation.outcome()).status).toBe('failed');
        expect(conversation.shown()).toContain('The provider is at capacity. Try again shortly.');
      } finally { await conversation.dispose(); }
    }));
});

it('shows a refused /clear and answers the next message after startup recovers', async () => {
  await withCodexEngine(async engine => {
    const { vendor } = engine;
    const conversation = await openSession(engine, 'First message');
    try {
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1));
      await vendor.say('The first reply');
      await vendor.finishTurn();
      expect(await conversation.outcome()).toMatchObject({ status: 'completed' });

      vendor.refuseStart('Your access token could not be refreshed because your refresh token was already used. Please log out and sign in again.');
      await conversation.send('/clear');
      await vi.waitFor(() => expect(conversation.shown()).toContain('sign in again'), { timeout: 5_000 });
      expect(vendor.prompts).toHaveLength(1);

      vendor.refuseStart('');
      await conversation.send('Message after signing back in');
      await vi.waitFor(() => expect(vendor.prompts.at(-1)?.text).toContain('Message after signing back in'), { timeout: 5_000 });
      await vendor.say('The recovered reply');
      await vendor.finishTurn();
      expect(await conversation.outcome()).toMatchObject({ status: 'completed' });
      expect(conversation.shown()).toContain('The recovered reply');
    } finally {
      await conversation.dispose();
    }
  });
});

describe.each(['Session', 'Run'] as const)('Codex children in a %s', surface => {
  const parent = { threadId: '$conversation', turnId: '$turn' };

  it('shows an activity-only child and sends the person’s approval back to Codex', async () => {
    await withCodexEngine(async engine => {
      const { vendor } = engine;
      const events: AgentMessage[] = [];
      const conversation = surface === 'Session' ? await openSession(engine, 'First message')
        : await startRun(engine, 'First message', { observeMessage: event => { events.push(event); } });
      const custody = surface === 'Session' ? installChildCustodyHttpBoundary() : undefined;
      try {
        await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
        // Codex 0.156.1, subagent_v2_approval recording, with local identifiers and paths.
        const child = { threadId: 'child-thread', turnId: 'child-turn' };
        const shell = ['/bin/bash', '-lc', "printf 'subagent approval fixture' > subagent-approval.txt"];
        const request = { ...child, kind: 'command', itemId: 'child-command', environmentId: 'local',
          command: `${shell[0]} ${shell[1]} "${shell[2]}"`, cwd: engine.cwd,
          availableDecisions: ['accept', { acceptWithExecpolicyAmendment: { execpolicy_amendment: shell } }, 'cancel'] };
        expect(await vendor.requestCommandApproval({ ...request, itemId: 'foreign-command', threadId: 'foreign-thread' })).toBe('decline');
        expect(conversation.asked).toBe(0);

        const activity = { id: 'child-activity', type: 'subAgentActivity', kind: 'started',
          agentThreadId: child.threadId, agentPath: '/root/fixture_writer' };
        const command = { id: request.itemId, type: 'commandExecution', command: request.command, cwd: request.cwd, source: 'agent' };
        await vendor.replay!([
          { method: 'item/started', params: { ...parent, item: activity } },
          { method: 'item/completed', params: { ...parent, item: activity } },
          { method: 'turn/started', params: { threadId: child.threadId, turn: { id: child.turnId, status: 'inProgress' } } },
          { method: 'item/started', params: { ...child, item: { ...command, status: 'inProgress' } } },
        ]);
        const reply = vendor.requestCommandApproval(request);
        await expect(Promise.race([
          reply,
          vi.waitFor(() => expect(conversation.openAsks).toBe(1), { timeout: 5_000 }).then(() => 'asked'),
        ])).resolves.toBe('asked');
        await conversation.answer('approved');
        expect(await reply).toBe('accept');
        await vendor.replay!([
          { method: 'item/completed', params: { ...child, item: { ...command, status: 'completed', exitCode: 0 } } },
          { method: 'item/agentMessage/delta', params: { ...child, itemId: 'child-message', delta: 'Written.' } },
          { method: 'item/completed', params: { ...child, item: { type: 'agentMessage', id: 'child-message', text: 'Written.', phase: 'final_answer' } } },
          { method: 'turn/completed', params: { threadId: child.threadId, turn: { id: child.turnId, status: 'completed' } } },
        ]);
        await vendor.say('The parent answer');
        await vendor.finishTurn();
        expect(await conversation.outcome()).toEqual({ status: 'completed', reason: '' });
        expect(conversation.asked).toBe(1);
        if (surface === 'Session') {
          expect(custody?.writes.at(-1)).toMatchObject({ status: 'completed',
            content: { t: 'plain', v: { nativeChild: { vendorSessionId: child.threadId, sidechainId: child.threadId } } } });
          expect(conversation.shown()).toContain('"name":"SubAgent"');
          expect(conversation.shown()).toContain('"sidechainId":"child-thread"');
          expect(conversation.shown()).toContain('Written.');
        } else {
          expect(events).toContainEqual(expect.objectContaining({ type: 'tool-call', toolName: 'SubAgent',
            args: expect.objectContaining({ sidechainId: child.threadId }) }));
          expect(events).toContainEqual(expect.objectContaining({ type: 'native-subagent-chunk',
            launchToolCallId: child.threadId, text: 'Written.' }));
        }
      } finally {
        custody?.restore();
        await conversation.dispose();
      }
    });
  });
});

it('finishes a Session-attached Codex Run when durable child publication is unavailable', async () => {
  await withCodexEngine(async engine => {
    const run = await startRun(engine, 'Start one child and wait for it', { attached: createRunParentSession(engine) });
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
      await engine.vendor.replay!(childApprovalRecording.beforeAnswer);
      const failedTurn = await vi.waitFor(() => {
        const last = run.readRun()?.inputTurns?.last;
        if (last?.state === 'failed') return last;
        expect(run.openAsks).toBe(1);
        return null;
      }, { timeout: 5_000 });
      expect(failedTurn).toBeNull();
      await run.answer('approved');
      await engine.vendor.replay!(childApprovalRecording.afterAnswer);
      expect(await run.outcome()).toEqual({ status: 'completed', reason: '' });
      expect(run.shown()).toContain('FINISHED');
    } finally {
      await run.dispose();
    }
  });
});

/** Extend the Session test Home with the HTTP routes used to store its native child. */
function installChildCustodyHttpBoundary() {
  const get = vi.mocked(axios.get);
  const post = vi.mocked(axios.post);
  const originalGet = get.getMockImplementation()!;
  const originalPost = post.getMockImplementation()!;
  const writes: ReturnType<typeof SessionSubagentCustodyMutationRequestV1Schema.parse>[] = [];
  get.mockImplementation(async (url, config) => {
    if (url.endsWith('/sessions/engine-session/subagents/custody/capability')) {
      return { status: 200, data: { capability: 'session.subagents.durable-custody.v1', summaryPageSize: 256,
        receiptRetentionMs: 86_400_000 } };
    }
    if (url.endsWith('/sessions/engine-session')) {
      return { status: 200, data: { session: { id: 'engine-session', seq: 1, createdAt: 10, updatedAt: 20,
        active: true, activeAt: 20, archivedAt: null, encryptionMode: 'plain', metadata: '{}',
        metadataVersion: 1, agentState: null, agentStateVersion: 1, dataEncryptionKey: null } } };
    }
    return originalGet(url, config);
  });
  post.mockImplementation(async (url, body, config) => {
    if (!url.endsWith('/sessions/engine-session/subagents/custody/mutations')) return originalPost(url, body, config);
    const input = SessionSubagentCustodyMutationRequestV1Schema.parse(body);
    writes.push(input);
    const { subagentId, groupId, status, expectedRevision } = input;
    return { status: 200, data: { record: { subagentId, groupId, status, revision: (expectedRevision ?? -1) + 1,
      updatedAt: 300 }, replayed: false } };
  });
  return { writes, restore() { get.mockImplementation(originalGet); post.mockImplementation(originalPost); } };
}

describe.each(['Session', 'Run'] as const)('Codex in a %s', surface => {
  const parent = { threadId: '$conversation', turnId: '$turn' };
  it.each(['', 'as a message', 'in a raw snapshot with tags'])('shows the complete proposed plan once through reopening (repeated: %s)', async (repeated) => {
    await withCodexEngine(async engine => {
      const { vendor } = engine;
      let liveRunText = '';
      const conversation = surface === 'Run' ? await startRun(engine, 'First message', {
        observeMessage(message) {
          if (message.type === 'model-output') liveRunText += message.textDelta ?? '';
        },
      }) : await openSession(engine, 'First message');
      let reopened: Awaited<ReturnType<typeof conversation.reopen>> | undefined;
      try {
        await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
        // Frame shapes from the Codex 0.156.1 proposed_plan recording and agentMessage schema.
        const first = '1. Read the migration.\n';
        const second = '2. Run the tests.';
        const plan = first + second;
        const item = { id: 'proposed-plan', type: 'plan' };
        const planRows = (shown: string) => {
          const rows: unknown[] = JSON.parse(shown);
          return new Set(rows.flatMap((row, index) => {
            if (!Array.isArray(row) || row[1]?.type !== 'message' || typeof row[1].message !== 'string'
              || !row[1].message.includes(first.trim())) return [];
            // Session checkpoints and finals write the same logical row by local ID.
            return [row[2]?.localId ?? index];
          }));
        };
        await vendor.replay!([
          { method: 'item/started', params: { ...parent, item: { ...item, text: '' } } },
          { method: 'item/plan/delta', params: { ...parent, itemId: item.id, delta: first } },
          { method: 'item/plan/delta', params: { ...parent, itemId: item.id, delta: second } },
          { method: 'item/completed', params: { ...parent, item: { ...item, text: plan } } },
        ]);
        await vi.waitFor(() => {
          if (surface === 'Run') expect(liveRunText).toBe(plan);
          else expect(conversation.shown()).toContain(JSON.stringify(plan));
        }, { timeout: 5_000 });
        expect(conversation.working).toBe(true);
        if (repeated === 'as a message') await vendor.say(plan);
        // Codex 0.177.3 sends this after the plan item when raw items are on, as they are here.
        if (repeated === 'in a raw snapshot with tags') await vendor.replay!([{ method: 'rawResponseItem/completed', params: { ...parent, item: {
          type: 'message', id: 'raw-plan', role: 'assistant', phase: 'final_answer',
          content: [{ type: 'output_text', text: `<proposed_plan>\n${plan}\n</proposed_plan>` }],
        } } }]);
        await vendor.finishTurn();
        expect(await conversation.outcome()).toEqual({ status: 'completed', reason: '' });
        expect(conversation.asked).toBe(0);
        if ('readRun' in conversation) {
          const { runId } = conversation.readRun()!;
          await vi.waitFor(async () => expect((await readRetainedExecutionRunRecord(runId))?.state.latestToolResult).toBe(plan));
          expect(liveRunText).toBe(plan);
        } else {
          expect(planRows(conversation.shown()).size).toBe(1);
        }

        reopened = await conversation.reopen('Continue');
        await vi.waitFor(() => expect(vendor.prompts).toHaveLength(2), { timeout: 5_000 });
        expect(vendor.prompts[1]?.resumed).toBe(vendor.prompts[0]?.conversation);
        await vendor.say('The tests are ready.');
        await vendor.finishTurn();
        expect(await reopened.outcome()).toEqual({ status: 'completed', reason: '' });
        if (surface === 'Run') expect(liveRunText).toBe(plan + 'The tests are ready.');
        else {
          expect(planRows(conversation.shown()).size).toBe(1);
          expect(planRows(reopened.shown()).size).toBe(0);
        }
      } finally {
        if (reopened) await reopened.dispose();
        else await conversation.dispose();
      }
    });
  });
});

it('keeps the typed start refusal on the failed background Run, which the App reads instead of the text', async () => {
  await withCodexEngine(async engine => {
    engine.vendor.refuseStart('Your plan does not include this model. Bearer fake-vendor-secret-token');
    const conversation = await startRun(engine, 'First message');
    try {
      expect((await conversation.outcome()).status).toBe('failed');
      const { error } = JSON.parse(conversation.shown())[1];
      expect(error.runtimeIssueV1).toMatchObject({ failureCause: { phase: 'thread_open',
        providerErrorMessage: expect.stringContaining('Your plan does not include this model.') } });
      expect(error.runtimeIssueV1).not.toHaveProperty('inputRejected');
      expect(conversation.shown()).not.toContain('fake-vendor-secret-token');
    } finally { await conversation.dispose(); }
  });
});

/** Codex can let its own reviewer decide. Shapes and order from Codex CLI 0.177.3; its reviewer decides without the host. */
describe('Codex automatic review in a Session', () => {
  const command = { type: 'commandExecution', id: 'command-1', command: 'rm -rf build', cwd: '/work', processId: null, source: 'agent',
    status: 'inProgress', commandActions: [], aggregatedOutput: null, exitCode: null, durationMs: null };
  const turn = { threadId: '$conversation', turnId: '$turn' };
  const frames = (status: string, targetItemId: string | null, itemStatus: string) => [
    { method: 'item/started', params: { ...turn, item: command, startedAtMs: 1 } },
    { method: 'item/autoApprovalReview/completed', params: { ...turn, startedAtMs: 1, completedAtMs: 2, reviewId: 'review-1', targetItemId,
      decisionSource: 'agent', review: { status, riskLevel: 'high', userAuthorization: 'low', rationale: 'It deletes files.' },
      action: targetItemId ? { type: 'command', source: 'shell', command: command.command, cwd: command.cwd }
        : { type: 'networkAccess', target: 'https://example.com:443', host: 'example.com', protocol: 'https', port: 443 } } },
    { method: 'item/completed', params: { ...turn, item: { ...command, status: itemStatus, ...(itemStatus === 'completed' ? { exitCode: 0 } : {}) }, completedAtMs: 2 } },
  ];
  const REFUSAL = "Codex's automatic review refused this (high risk): It deletes files.";

  it.each([
    ['a refused command', 'denied', 'command-1', 'declined', 'command-1'],
    ['a refusal without an item', 'denied', null, 'completed', 'review-1'],
    ['an approval', 'approved', 'command-1', 'completed', null],
    ['an unknown status', 'some-later-status', 'command-1', 'completed', null],
  ] as const)('shows %s as the person should read it, and leaves it so after reopening', async (_name, status, target, itemStatus, refusedRow) => {
    await withCodexEngine(async engine => {
      const { vendor } = engine;
      const conversation = await openSession(engine, 'First message');
      let reopened: Awaited<ReturnType<typeof conversation.reopen>> | undefined;
      try {
        await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
        await vendor.replay!(frames(status, target, itemStatus));
        await vendor.finishTurn();
        expect(await conversation.outcome()).toEqual({ status: 'completed', reason: '' });
        expect(conversation.asked).toBe(0);
        const shown = conversation.shown();
        expect(shown).toContain('command-1');
        if (refusedRow) {
          // A command's output is stored apart and can expire; the reason stays in the row the App opens with.
          const rows = (JSON.parse(shown) as unknown[]).filter((row): row is [string, { type?: string; callId?: string }] => Array.isArray(row));
          const stored = rows.filter(([, data]) => data?.type === 'tool-result' && data.callId === refusedRow).map(([agentId, data]) => {
            const content = { role: 'agent', content: { type: 'acp', agentId, data } };
            return JSON.stringify(splitDurableSessionToolOutput({ mode: 'plain' } as never, { content, sessionId: 'session', localId: 'row' })?.shell ?? content);
          });
          expect(stored).toEqual([expect.stringContaining(REFUSAL)]);
          expect(shown).toContain(refusedRow);
        } else expect(shown).not.toContain('automatic review');
        reopened = await conversation.reopen('Second message');
        await vi.waitFor(() => expect(vendor.prompts).toHaveLength(2), { timeout: 5_000 });
        await vendor.finishTurn();
        await reopened.outcome();
        // The stored row stays as written: opening again writes no other version of it.
        expect(conversation.shown()).toBe(shown);
        expect(reopened.shown()).not.toContain('command-1');
      } finally {
        await (reopened ?? conversation).dispose();
      }
    });
  });
});

it('continues the same Session after Stop releases an uncertain delivery', async () => {
  await withCodexEngine(async engine => {
    const { vendor } = engine;
    const conversation = await openSession(engine, 'First message');
    try {
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1));
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual({ status: 'completed', reason: '' });

      vendor.loseNextAnswer('before-refusal');
      await conversation.send('Send this once');
      await vi.waitFor(() => expect(conversation.readOutcomes()).toContainEqual({
        status: 'failed', reason: 'It is unknown whether the message arrived',
      }));
      expect(vendor.running).toBe(1);

      await conversation.send('Next message');
      await conversation.stop();
      await vi.waitFor(() => expect(vendor.prompts.map(({ text }) => text)).toEqual([
        expect.stringContaining('First message'), expect.stringContaining('Send this once'), expect.stringContaining('Next message'),
      ]));
      expect(new Set(vendor.prompts.map(prompt => prompt.conversation)).size).toBe(1);
      expect(vendor.stops).toBe(0);

      await vendor.finishTurn();
      await vi.waitFor(() => expect(conversation.readOutcomes().at(-1)).toEqual({ status: 'completed', reason: '' }));
      expect(conversation.readOutcomes().filter(({ reason }) => reason === 'It is unknown whether the message arrived')).toHaveLength(1);
    } finally {
      await conversation.dispose();
    }
  });
});
