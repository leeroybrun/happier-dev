import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ExecutionRunGetResponseSchema, ExecutionRunStartResponseSchema, decodePlainMachineStoredContent } from '@happier-dev/protocol';
import { MachineUpdateMetadataRequestSchema, MachineUpdateMetadataResponseSchema } from '@happier-dev/protocol/machines/metadataUpdate';
import { Socket } from 'socket.io-client';
import { withSessionInputRequestV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { answersMessageSentDuringIdleStop, startIdleStopComputer } from './idleStopWaitingMessage.testkit';

vi.mock('node:fs/promises', async importOriginal => {
  const filesystem = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...filesystem,
    // An ordinary computer's daemon runs outside the test host's jobs slice.
    readFile: (...args: Parameters<typeof filesystem.readFile>) => args[0] === '/proc/self/cgroup'
      ? Promise.resolve('0::/\n') : filesystem.readFile(...args),
  };
});

let computer: Awaited<ReturnType<typeof startIdleStopComputer>>;
let cleanup: (() => Promise<void>) | undefined;
beforeAll(async () => {
  const send = Socket.prototype.emitWithAck;
  const release = Promise.withResolvers<void>();
  const published = Promise.withResolvers<unknown>();
  let heldStartupWrite = false;
  const wire = vi.spyOn(Socket.prototype, 'emitWithAck').mockImplementation(async function (this: Socket, event, ...args) {
    if (event === 'machine-update-metadata' && !heldStartupWrite) {
      const request = MachineUpdateMetadataRequestSchema.parse(args[0]);
      const metadata = decodePlainMachineStoredContent(request.metadata);
      if (metadata && typeof metadata === 'object' && 'agentInventory' in metadata) {
        heldStartupWrite = true;
        await release.promise;
        let reply: unknown;
        try {
          reply = await send.call(this, event, ...args);
          return reply;
        } finally {
          published.resolve(reply);
        }
      }
    }
    return await send.call(this, event, ...args);
  });
  try {
    computer = await startIdleStopComputer({
      registerCleanup: next => { cleanup = next; },
      async beforeSavePolicy(revision) {
        // Commit the delayed startup facts after the person reads the policy, before they save.
        release.resolve();
        const reply = MachineUpdateMetadataResponseSchema.parse(await published.promise);
        if (!('result' in reply) || reply.result !== 'success') throw new Error('Startup metadata write was refused');
        expect(reply.version).toBeGreaterThan(revision);
      },
    });
  } finally {
    release.resolve();
    wire.mockRestore();
  }
}, 120_000);
afterAll(async () => { await cleanup?.(); }, 120_000);

it('answers a message once when it arrives while the idle stop is ending the runner', async () => {
  await answersMessageSentDuringIdleStop(computer);
}, 300_000);

it('stays stopped when the person stops the Session while the idle stop is ending the runner', async () => {
  const { fixture, person, readNative, readSession, startSession, observeStops } = computer;
  const localId = randomUUID();
  let sessionId = '';
  const moments: string[] = [];
  let acted: Promise<readonly unknown[]> | undefined;
  const observed = observeStops((stopping, moment) => {
    if (stopping !== sessionId) return;
    moments.push(moment);
    if (acted || moment !== 'signal') return;
    acted = (async () => {
      const sent = await fetch(`${fixture.home.baseUrl}/v2/sessions/${sessionId}/pending`, { method: 'POST',
        headers: { authorization: `Bearer ${fixture.home.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ localId, messageRole: 'user', requestedAction: { v: 1, kind: 'enqueue' },
          content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'IDLE_STOP_HELD' },
            meta: withSessionInputRequestV1({}, { v: 1, producer: 'happierApp', caller: { kind: 'host' }, permission: {} }) } } }) });
      return [sent.status, await person('session.stop', { sessionId })];
    })();
  });
  try {
    sessionId = await startSession('IDLE_STOP_OWN_FIRST');
    await computer.waitForIdleStop(sessionId, () => acted !== undefined);
    const results = await acted;
    expect(results, JSON.stringify(results)).toMatchObject([200, { ok: true }]);
    // Longer than the answered case above needs to start and finish its turn.
    await new Promise(resolve => setTimeout(resolve, 20_000));
  } finally { observed.mockRestore(); }
  expect(moments, 'the person stopped it before the idle stop was done').toEqual(['signal', 'person_stop', 'exit']);
  expect(await readSession(sessionId)).toMatchObject({ turns: [{ status: 'completed' }], pending: [{ localId }] });
  expect((await readNative()).filter(row => row.inputIds.includes(localId))).toEqual([]);
}, 300_000);

it('keeps an idle Session running while a task it handed off still works, and that task gets its message', async () => {
  const { person, readNative, readSession, startSession } = computer;
  let sessionId = '';
  let stopped = false;
  const observed = computer.observeStops((stopping, moment) => { stopped ||= moment === 'signal' && stopping === sessionId; });
  try {
    sessionId = await startSession('IDLE_STOP_RUN_PARENT');
    await vi.waitFor(async () => expect((await readSession(sessionId)).turns).toMatchObject([{ status: 'completed' }]),
      { timeout: 60_000, interval: 250 });
    const started = await person('execution.run.start', { sessionId, intent: 'delegate',
      backendTarget: { kind: 'agent', identity: { pluginId: 'acme.project-launch', localId: 'agent' } },
      instructions: 'IDLE_STOP_HOLD', permissionMode: 'default', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'streaming' });
    if (!started.ok) throw new Error(JSON.stringify(started));
    const { runId } = ExecutionRunStartResponseSchema.parse(started.result);
    const readRun = async () => {
      const read = await person('execution.run.get', { sessionId, runId });
      if (!read.ok) throw new Error(JSON.stringify(read));
      return ExecutionRunGetResponseSchema.parse(read.result).run;
    };
    await vi.waitFor(async () => expect((await readNative()).filter(row => row.text.includes('IDLE_STOP_HOLD'))).toHaveLength(1),
      { timeout: 30_000, interval: 250 });
    // Past the idle minute in which an idle Session is stopped.
    await new Promise(resolve => setTimeout(resolve, 90_000));
    expect(stopped, 'the idle stop ended a working task').toBe(false);
    expect(await readRun()).toMatchObject({ status: 'running' });
    const localId = randomUUID();
    const accepted = await person('session.message.send', { sessionId, localId, message: 'IDLE_STOP_TO_RUN',
      recipient: { kind: 'execution_run', runId }, requestedAction: { v: 1, kind: 'enqueue' }, reply: 'none' });
    expect(accepted, JSON.stringify(accepted)).toMatchObject({ ok: true, result: { status: 'accepted', localId } });
    await computer.releaseHeldAgent();
    await vi.waitFor(async () => expect((await readNative()).filter(row => row.inputIds.includes(localId))).toHaveLength(1),
      { timeout: 30_000, interval: 250 });
    await vi.waitFor(async () => expect((await readRun()).status).not.toBe('running'), { timeout: 30_000, interval: 250 });
  } finally { observed.mockRestore(); }
}, 300_000);
