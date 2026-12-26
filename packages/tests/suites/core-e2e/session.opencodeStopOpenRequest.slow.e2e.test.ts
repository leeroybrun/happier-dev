import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { installPersonFirstUseAnswerBoundary } from '@happier-tests/ui-action-client';
import {
  EXECUTION_RUN_GET_ACTION_ID_V1,
  EXECUTION_RUN_START_ACTION_ID_V1,
  SESSION_PERMISSION_RESPOND_ACTION_ID_V1,
  SESSION_SPAWN_NEW_ACTION_ID_V1,
  SESSION_STATUS_GET_ACTION_ID_V1,
  SESSION_STOP_ACTION_ID_V1,
  SESSION_TRANSCRIPT_GET_ACTION_ID_V1,
  SESSION_TURN_CANCEL_ACTION_ID_V1,
  SESSION_USER_ACTION_ANSWER_ACTION_ID_V1,
} from '@happier-dev/protocol/actions/actionIds';
import { ExecutionRunGetResponseSchema, ExecutionRunStartResponseSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { SessionStatusResultSchema } from '@happier-dev/protocol/sessions/control/contract';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';

import { startProjectDaemonFixture, type ProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { joinSessionStart } from '../../src/testkit/joinSessionStart';
import { writeOpenCodeResponsesBoundary } from '../../src/testkit/openCodeNativeBoundary';
import { fetchSessionV2 } from '../../src/testkit/sessions';
import { waitFor } from '../../src/testkit/timing';

const question = 'Which colour?';
const agentTarget = { kind: 'agent', identity: { pluginId: 'happier.agent.opencode', localId: 'opencode' } } as const;
const connectedServices = { v: 2, bindingsByServiceId: {} } as const;
const answerArguments = z.object({
  questions: z.tuple([z.object({ id: z.string(), options: z.array(z.object({ id: z.string(), label: z.string() })) })]),
});
const nativeRecord = z.object({ event: z.string(), port: z.number(), sessionId: z.string().optional(), text: z.string().optional() });
type NativeRecord = z.infer<typeof nativeRecord>;
type Person = Awaited<ReturnType<ProjectDaemonFixture['createAccount']>>;
type Machine = Awaited<ReturnType<ProjectDaemonFixture['enrollDaemon']>>;
let home: ProjectDaemonFixture | undefined;
let directory: string | undefined;
let bin: string;
let owner: Person;
let machine: Machine;
let uninstallFirstUse: (() => void) | undefined;

beforeAll(async () => {
  uninstallFirstUse = installPersonFirstUseAnswerBoundary();
  directory = await mkdtemp(join(tmpdir(), 'opencode-stop-request-'));
  bin = join(directory, 'bin');
  await mkdir(bin);
  await writeOpenCodeResponsesBoundary(bin, {
    echo: true,
    asks: { words: 'open question', question, options: ['Blue', 'Green'] },
    stopOpenRequest: true,
  });
  home = await startProjectDaemonFixture({ testDir: directory, dbProvider: 'sqlite' });
  owner = await home.createAccount('owner');
  machine = await home.enrollDaemon(owner, { env: {
    HAPPIER_OPENCODE_BACKEND_MODE: 'server',
    HAPPIER_OPENCODE_PATH: join(bin, process.platform === 'win32' ? 'opencode.cmd' : 'opencode'),
  } });
}, 420_000);

afterAll(async () => {
  try { await home?.stop(); }
  finally {
    uninstallFirstUse?.();
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}, 90_000);

async function nativeHistory(): Promise<NativeRecord[]> {
  const contents = await readFile(join(bin, 'native-opencode-stop.log'), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  });
  return contents.split('\n').filter(Boolean).map(line => nativeRecord.parse(JSON.parse(line)));
}

const cases = (['Session', 'Run'] as const).flatMap(surface => (['question', 'permission'] as const)
  .flatMap(kind => (['before', 'after'] as const).map(order => ({ surface, kind, order }))));

it.each(cases)('$surface refuses a late $kind answer when OpenCode withdraws the request $order acknowledging Stop', async ({ surface, kind, order }) => {
  const project = home!;
  const started = await joinSessionStart(owner, machine.target.serverId, await owner.executeAsPerson(SESSION_SPAWN_NEW_ACTION_ID_V1, {
    executionTarget: machine.target, directory: { kind: 'path', path: machine.workspaceDir },
    agentTarget, permissionMode: 'default', approvalProfileId: null, connectedServices, terminal: { mode: 'plain' },
  }));
  const session = started.ok ? SessionSpawnNewActionResultV1Schema.parse(started.result) : undefined;
  if (session?.type !== 'success') throw new Error(`Session start: ${JSON.stringify(started)}`);
  const { sessionId } = session;
  const readSession = () => fetchSessionV2(project.server.baseUrl, owner.auth.token, sessionId);
  const first = `open ${kind} ${randomUUID()}`;
  const next = `next reply ${randomUUID()}`;
  const late = `late choice ${randomUUID()}`;
  const until = (context: string, ready: () => boolean | Promise<boolean>) => waitFor(ready, { timeoutMs: 40_000, context });
  const runContext = { executionRunTargetMachineId: machine.target.machineId, defaultSessionId: sessionId };
  let runId: string | undefined;
  let native: NativeRecord | undefined;
  let answer: string | undefined;
  const control = async (gate: 'withdraw' | 'abort' | 'answer') => {
    const response = await fetch(`http://127.0.0.1:${native?.port}/fixture/${gate}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: native?.sessionId }),
    });
    expect(response.ok, gate).toBe(true);
  };
  try {
    await owner.withPersonActionClient(async (execute, compose, openSession) => {
      if (surface === 'Run') {
        const launchOrigin = { kind: 'session', sessionId, draftCorrelationId: randomUUID() } as const;
        const started = await execute(EXECUTION_RUN_START_ACTION_ID_V1, {
          sessionId, intent: 'delegate', backendTarget: agentTarget, connectedServices, permissionMode: 'default',
          retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming', launchOrigin,
        }, { ...runContext, executionRunLaunchOrigin: launchOrigin });
        if (!started.ok) throw new Error(`Run start: ${JSON.stringify(started)}`);
        runId = ExecutionRunStartResponseSchema.parse(started.result).runId;
      }
      const readRun = async () => {
        const result = await execute(EXECUTION_RUN_GET_ACTION_ID_V1, { sessionId, runId }, runContext);
        if (!result.ok) throw new Error(`Run status: ${JSON.stringify(result)}`);
        return ExecutionRunGetResponseSchema.parse(result.result).run;
      };
      const send = (text: string) => compose(sessionId, text, undefined, runId ? { kind: 'execution_run', runId } : undefined);
      const page = await openSession(sessionId);
      let stop: ReturnType<typeof execute> | undefined;
      try {
        const requestKind = kind === 'question' ? 'user_action' : 'permission';
        const requests = async () => {
          const result = await execute(SESSION_STATUS_GET_ACTION_ID_V1, { sessionId });
          if (!result.ok) throw new Error(`Session status: ${JSON.stringify(result)}`);
          return SessionStatusResultSchema.parse(result.result).pendingRequests ?? [];
        };
        expect(await send(first)).toMatchObject({ type: 'success', persistence: 'pending' });
        await until('an open request is presented', async () => (await requests()).some(item => item.kind === requestKind));
        const request = (await requests()).find(item => item.kind === requestKind)!;
        if (runId) await until('the Run has bound the open request to its input', async () => !!(await readRun()).inputTurns?.current);
        const runTurn = runId ? (await readRun()).inputTurns : undefined;
        native = (await nativeHistory()).find(entry => entry.event === 'prompt' && entry.text?.includes(first));
        expect(native?.sessionId).toBeTruthy();

        stop = runId ? execute('execution.run.cancel_turn', { sessionId, runId, occurrenceId: runTurn?.occurrenceId, turnId: runTurn?.current?.turnId }, runContext)
          : execute(SESSION_TURN_CANCEL_ACTION_ID_V1, { sessionId });
        void stop.catch(() => undefined);
        await until('the native abort request arrived', async () =>
          (await nativeHistory()).some(entry => entry.event === 'abort' && entry.sessionId === native?.sessionId));
        if (order === 'before') {
          await control('withdraw');
          await until('Home has withdrawn the request while native abort is unanswered', async () =>
            !(await requests()).some(item => item.requestId === request.requestId));
        }
        await control('abort');
        expect(await stop).toMatchObject({ ok: true });
        let terminal: string | undefined;
        await until('Home has settled the first input', async () => {
          terminal = runId ? (await readRun()).inputTurns?.last?.state : (await readSession()).latestTurnStatus ?? undefined;
          return terminal === 'cancelled' || terminal === 'failed' || terminal === 'completed';
        });
        expect.soft(terminal).toBe('cancelled');

        if (order === 'after') await control('withdraw');
        const sent = await send(next);
        expect(sent).toMatchObject({ type: 'success', persistence: 'pending' });
        await until('the queued second message reached the same native conversation', async () =>
          (await nativeHistory()).some(entry => entry.event === 'prompt' && entry.sessionId === native?.sessionId && entry.text?.includes(next)));
        const receivedResponses = async () => (await nativeHistory()).filter(entry =>
          entry.port === native?.port && entry.event === 'request response');
        const responsesBeforeLateAnswer = await receivedResponses();
        const lateAnswer = kind === 'question'
          ? await execute(SESSION_USER_ACTION_ANSWER_ACTION_ID_V1, {
            sessionId, requestId: request.requestId, turnId: request.turnId,
            answers: [{ question: answerArguments.parse(request.arguments).questions[0].id, values: [], freeText: late }],
          })
          : await execute(SESSION_PERMISSION_RESPOND_ACTION_ID_V1, {
            sessionId, requestId: request.requestId, turnId: request.turnId, decision: 'allow', reason: late,
          });
        expect.soft(lateAnswer).toMatchObject({ ok: false, errorCode: 'permission_request_not_found' });

        await control('answer');
        await until('the second turn is complete', async () => {
          if (!runId) return (await readSession()).latestTurnStatus === 'completed';
          const last = (await readRun()).inputTurns?.last;
          return !!sent.localId && last?.state === 'completed' && last.inputIds.includes(sent.localId);
        });
        answer = (await nativeHistory()).find(entry => entry.event === 'answer' && entry.sessionId === native?.sessionId)?.text;
        expect(answer).toContain(next);
        expect(await requests()).toEqual([]);
        expect(await receivedResponses()).toEqual(responsesBeforeLateAnswer);
      } finally {
        page.close();
      }
    }, { confirmation: 'direct' });

    await owner.withPersonActionClient(async (execute, _compose, openSession) => {
      const reopened = await openSession(sessionId);
      try {
        const transcript = await execute(SESSION_TRANSCRIPT_GET_ACTION_ID_V1, { sessionId, scope: 'all', includeEvents: true });
        expect(transcript).toMatchObject({ ok: true, result: { items: expect.arrayContaining([
          ...(surface === 'Session' ? [expect.objectContaining({ semanticRole: 'event', kind: 'turn_cancelled' })] : []),
          expect.objectContaining({ semanticRole: 'assistant', text: expect.stringContaining(answer!) }),
        ]) } });
        expect(JSON.stringify(transcript)).not.toContain(late);
        expect(reopened.text()).not.toContain(late);
        const status = await execute(SESSION_STATUS_GET_ACTION_ID_V1, { sessionId });
        expect(status.ok && (SessionStatusResultSchema.parse(status.result).pendingRequests ?? [])).toEqual([]);
      } finally { reopened.close(); }
    }, { confirmation: 'direct' });

    const records = (await nativeHistory()).filter(entry => entry.port === native?.port);
    expect(records.filter(entry => entry.event === 'prompt' && entry.sessionId === native?.sessionId).map(entry => entry.text)).toEqual([
      expect.stringContaining(first), expect.stringContaining(next),
    ]);
    expect(records.filter(entry => entry.sessionId === native?.sessionId && ['abort', 'abort acknowledged', `${kind} withdrawn`].includes(entry.event))
      .map(entry => entry.event)).toEqual(order === 'before'
      ? ['abort', `${kind} withdrawn`, 'abort acknowledged'] : ['abort', 'abort acknowledged', `${kind} withdrawn`]);
  } finally {
    try { if (runId) await owner.executeAsPerson('execution.run.stop', { sessionId, runId }, runContext); }
    finally { await owner.executeAsPerson(SESSION_STOP_ACTION_ID_V1, { sessionId }); }
  }
}, 230_000);
