import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { AgentSessionRuntime, AgentSessionRuntimeEvent, AgentSessionSendRequest } from '@happier-dev/plugin-sdk/agents/runtime';
import type { PluginServices } from '@happier-dev/plugin-sdk';
import { createReducer, reducer } from '@happier-dev/session-core/reducer';
import { describe, expect, it, vi } from 'vitest';

import { describeEngine } from './engineContract';
import { configuration, reloadConfiguration } from '@/configuration';
import { createProviderRuntimeStateStore } from '@/providers/runtimeState';
import { withTempDir } from '@/testkit/fs/tempDir';
import { SessionProviderBindingMetadataV1Schema } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import { ENGINE_MACHINE_ID, openSession, startRun } from './host';
import { withOpenCodeEngine } from './opencode';
import twoThoughts from './recordings/opencode-two-thoughts.json';
import type { SimulatedEngine } from './types';

describeEngine('OpenCode', withOpenCodeEngine);

it('shows recorded OpenCode V1 thoughts as paragraphs live and after reopening', () => withOpenCodeEngine(async engine => {
  const { vendor } = engine;
  const conversation = await openSession(engine, 'Reason twice and answer.');
  const live = createReducer();
  let consumed = 0;
  const readLive = () => {
    const { rows, agentState } = conversation.readTranscriptSources();
    reducer(live, rows.slice(consumed), agentState);
    consumed = rows.length;
    return readThoughts(live);
  };
  const readThoughts = (state: ReturnType<typeof createReducer>) =>
    [...state.messages.values()].flatMap(message => message.isThinking ? [message.text] : []);
  try {
    await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1));
    await vendor.replay!(twoThoughts.reasoning);
    await vi.waitFor(() => expect(readLive().join('')).toContain('First'));
    await vendor.replay!([...twoThoughts.answer, ...twoThoughts.idle]);
    expect(await conversation.outcome()).toEqual(COMPLETED);
    const liveThoughts = readLive();
    expect(liveThoughts).toEqual(['First thought.\n\nSecond thought.']);
    const { rows, agentState } = conversation.readTranscriptSources();
    const reopened = createReducer();
    reducer(reopened, rows, agentState, [], { mainHistoryStartLoaded: true });
    expect(readThoughts(reopened)).toEqual(liveThoughts);
    expect([...reopened.messages.values()].map(message => message.text)).toContain('Done.');
  } finally {
    await conversation.dispose();
  }
}));

it('carries the same recorded OpenCode V1 paragraphs through a Run', () => withOpenCodeEngine(async engine => {
  const thoughtDeltas: string[] = [];
  const run = await startRun(engine, 'Reason twice and answer.', {
    observeMessage(message) {
      if (message.type !== 'event' || message.name !== 'thinking') return;
      if (message.payload && typeof message.payload === 'object' && 'textDelta' in message.payload
        && typeof message.payload.textDelta === 'string') thoughtDeltas.push(message.payload.textDelta);
    },
  });
  try {
    await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
    await engine.vendor.replay!([...twoThoughts.reasoning, ...twoThoughts.answer, ...twoThoughts.idle]);
    expect(await run.outcome()).toEqual(COMPLETED);
    expect(thoughtDeltas.join('')).toBe('First thought.\n\nSecond thought.');
    expect(run.shown()).toContain('Done.');
  } finally {
    await run.dispose();
  }
}));

const COMPLETED = { status: 'completed', reason: '' };
const INPUT_REFUSAL = 'This message was not accepted: The attached file is not supported. Change it, then send again.';
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** The same engine, whose message `text` brings an uploaded picture: `send` of the conversation takes only text. */
async function withPicture(engine: SimulatedEngine, text: string, recordRejection: (reason: string | undefined) => void, resultOnly = false): Promise<SimulatedEngine> {
  const path = '.happier/uploads/messages/input/picture.png';
  await mkdir(dirname(join(engine.cwd, path)), { recursive: true });
  await writeFile(join(engine.cwd, path), PICTURE);
  const image = { id: 'picture', kind: 'localImage', path, mimeType: 'image/png', sizeBytes: PICTURE.byteLength,
    sha256: createHash('sha256').update(PICTURE).digest('hex'), provenance: { kind: 'sessionAttachmentUpload' } };
  const attach = <T extends AgentSessionSendRequest>(request: T): T => request.input.text.includes(text)
    ? { ...request, input: { ...request.input, structuredInput: { v: 1, imageInputs: [image] } } } : request;
  const sessions = engine.runtime.sessions!;
  const open = new Proxy(sessions.open, {
    async apply(target, _receiver, input) {
      const runtime = await Reflect.apply(target, sessions, input);
      if ('runId' in input[0]) return { ...runtime, send: (request: AgentSessionSendRequest, options: unknown) => runtime.send(attach(request), options) };
      return {
        ...runtime,
        send: (request: AgentSessionSendRequest, options: unknown) => runtime.send(attach(request), options),
        watch: (listener: Parameters<AgentSessionRuntime['watch']>[0]) => runtime.watch((event: AgentSessionRuntimeEvent) => {
          if (event.kind === 'input-rejected') {
            recordRejection(event.diagnostic?.message);
            if (resultOnly) return;
          }
          listener(event);
        }),
      };
    },
  });
  return { ...engine, runtime: { ...engine.runtime, sessions: { ...sessions, open } } };
}

describe.each([['Session', openSession], ['background Run', startRun]] as const)('OpenCode as a %s', (surface, start) => {
  it('stops a silent OpenCode and answers the next message in the same conversation', () => withOpenCodeEngine(async engine => {
    const { vendor } = engine;
    const conversation = await start(engine, 'First message');
    const deadline = new AbortController();
    let restoreDeadline: (() => void) | undefined;
    let stop: Promise<void> | undefined;
    let release: (() => void) | undefined;
    try {
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1));
      // Reproduce the O5 follow-up: the existing prompt and every new HTTP request go silent.
      const frozen = vendor.freeze();
      release = frozen.release;
      const nativeTimeout = AbortSignal.timeout.bind(AbortSignal);
      const httpDeadline = vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => ms === 60_000 ? deadline.signal : nativeTimeout(ms));
      restoreDeadline = () => httpDeadline.mockRestore();
      let stopDone = false;
      stop = conversation.stop().then(() => { stopDone = true; });
      void stop.catch(() => undefined);
      await frozen.stopRequested;
      expect(conversation.working).toBe(true);
      expect(stopDone).toBe(false);
      expect(vendor.running).toBe(1);
      deadline.abort(new DOMException('The operation timed out', 'TimeoutError'));
      await vi.waitFor(() => expect(stopDone).toBe(true), { timeout: 1_000 });
      expect(httpDeadline).toHaveBeenCalled();
      httpDeadline.mockRestore();
      expect(await conversation.outcome()).toEqual({ ...COMPLETED, status: 'cancelled' });
      expect(conversation.working).toBe(false);
      expect(vendor.running).toBe(0);
      await conversation.send('Second message');
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(2));
      expect(vendor.prompts[1]).toMatchObject({ conversation: vendor.prompts[0]!.conversation, resumed: vendor.prompts[0]!.conversation });
      await vendor.say('Answer after Stop');
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual(COMPLETED);
      expect(conversation.shown()).toContain('Answer after Stop');
    } finally {
      restoreDeadline?.();
      release?.();
      await stop?.catch(() => undefined);
      await conversation.dispose();
    }
  }));

  it('keeps the next message running when the end of the stopped turn is reported late', () => withOpenCodeEngine(async engine => {
    const { vendor } = engine;
    const conversation = await start(engine, 'First message');
    try {
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
      await vendor.say('Half an answer');
      vendor.holdStopEvents();
      await conversation.stop();
      expect(await conversation.outcome()).toEqual({ ...COMPLETED, status: 'cancelled' });
      await conversation.send('Second message');
      await vi.waitFor(() => expect(vendor.prompts).toHaveLength(2));
      vendor.releaseStopEvents();
      await vendor.say('The second answer');
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual(COMPLETED);
      expect(conversation.shown()).toContain('The second answer');
      expect(vendor.stops).toBe(1);
    } finally {
      await conversation.dispose();
    }
  }));

  it('says that the sign-in failed when the provider refuses the key while the message is still being saved', () => withOpenCodeEngine(async engine => {
    engine.vendor.refuseKey();
    const { daemonSession } = engine.services.storage as PluginServices['storage'];
    const set: typeof daemonSession.set = async (...entry) => {
      await new Promise(resolve => setTimeout(resolve, 100));
      await daemonSession.set(...entry);
    };
    const conversation = await start({ ...engine, services: { ...engine.services, storage: { daemonSession: { ...daemonSession, set } } } }, 'First message');
    try {
      expect(await conversation.outcome()).toEqual({ status: 'failed', reason: expect.stringContaining('Authentication failed') });
      expect(conversation.shown()).toContain('"httpStatus":401');
      expect(conversation.shown()).not.toContain('opencode_input_custody_unknown');
    } finally {
      await conversation.dispose();
    }
  }));

  it('says that the sign-in failed when the provider refuses the key for a slash command', () => withOpenCodeEngine(async engine => {
    engine.vendor.refuseKey();
    const conversation = await start(engine, '/review the last change');
    try {
      expect(await conversation.outcome()).toEqual({ status: 'failed', reason: expect.stringContaining('Authentication failed') });
      expect(conversation.shown()).not.toContain('opencode_input_custody_unknown');
    } finally {
      await conversation.dispose();
    }
  }));

  it('gives the model provider\'s own reason, and says that its loaded list lacks the model', () => withOpenCodeEngine(engine => withTempDir('happier-engine-home-', async home => {
    const previousHome = process.env.HAPPIER_HOME_DIR;
    process.env.HAPPIER_HOME_DIR = home;
    reloadConfiguration();
    try {
      const connectionId = 'pc_router';
      await createProviderRuntimeStateStore({ happyHomeDir: configuration.happyHomeDir, machineId: ENGINE_MACHINE_ID }).update(state => ({ ...state, catalogs: [{
        key: { machineId: ENGINE_MACHINE_ID, connectionId, catalogFingerprint: 'catalog:v1:a', observationAuthorizationFingerprint: 'observation-authorization:v1:a' },
        state: { catalogObservationId: 'observation-a', snapshot: { models: [{ id: 'real/model', name: 'Real' }], observedAt: 10, stale: false }, staleProbeModels: [] },
        lastAccessedAt: 11 }] }));
      engine.vendor.rejectRequests('nope/nope-model is not a valid model ID');
      const conversation = await start({ ...engine, providerBinding: SessionProviderBindingMetadataV1Schema.parse({ v: 1, connectionId, contributionKey: null,
        connectionRevision: 1, model: { id: 'nope/nope-model', name: 'nope' }, protocol: 'openai-chat', materialization: 'spawnEnv',
        compatibilityFingerprint: 'compatibility', bindingSecurityFingerprint: 'binding',
        displaySnapshot: { providerName: 'Router', connectionName: 'My Router', connectionRole: 'named', connectionDisplayNameMode: 'custom' } }) }, 'First message');
      try {
        const { status, reason } = await conversation.outcome();
        expect(status).toBe('failed');
        expect(reason).toMatch(/nope\/nope-model is not a valid model ID\. The Provider "My Router" has no model "nope\/nope-model" in its model list\./u);
      } finally {
        await conversation.dispose();
      }
    } finally {
      if (previousHome === undefined) delete process.env.HAPPIER_HOME_DIR; else process.env.HAPPIER_HOME_DIR = previousHome;
      reloadConfiguration();
    }
  })));

  const refusalCases = [{ by: 'server' }, { by: 'model' },
    ...(surface === 'Session' ? [{ by: 'server' as const, resultOnly: true }] : [])] as const;
  for (const refusal of refusalCases) {
    const { by } = refusal;
    const resultOnly = 'resultOnly' in refusal;
    it(`takes plain messages after the ${by} refused one with a picture${resultOnly ? ' through its send result' : ''}`, () => withOpenCodeEngine(async engine => {
      const { vendor } = engine;
      const refusalReasons: Array<string | undefined> = [];
      const conversation = await start(await withPicture(engine, 'Look at this', reason => refusalReasons.push(reason), resultOnly), 'First message');
      try {
        await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
        await vendor.finishTurn();
        expect(await conversation.outcome()).toEqual(COMPLETED);
        vendor.refuseFiles(by);
        if (surface === 'background Run' && by === 'server') {
          await expect(conversation.send('Look at this')).rejects.toMatchObject({
            message: `opencode_input_rejected: ${INPUT_REFUSAL}`,
            cause: { nativeErrorReason: 'provider_rejected_before_acceptance' },
          });
        } else {
          await conversation.send('Look at this');
          const { status, reason } = await conversation.outcome();
          expect(status).toBe('failed');
          if (by === 'model') expect(reason).toContain('The attached file is not supported.');
        }
        if (surface === 'Session' && by === 'server') {
          expect(refusalReasons).toContainEqual(expect.stringContaining('The attached file is not supported.'));
          expect(conversation.shown()).toContain(`input rejected: ${INPUT_REFUSAL}`);
          expect(conversation.shown()).not.toContain('Provider session failed');
          expect(conversation.shown()).not.toContain('"type":"turn_failed"');
        }
        expect(vendor.refusedFiles).toBe(1);
        await conversation.send('Without a picture');
        await vi.waitFor(() => expect(vendor.prompts.at(-1)!.text).toContain('Without a picture'), { timeout: 5_000 });
        await vendor.say('Works again');
        await vendor.finishTurn();
        expect(await conversation.outcome()).toEqual(COMPLETED);
        expect(conversation.shown()).toContain('Works again');
        expect(vendor.prompts.at(-1)!.conversation).toBe(vendor.prompts[0]!.conversation);
      } finally {
        await conversation.dispose();
      }
    }));
  }
});

it('ends the whole background Run when its OpenCode process is silent', () => withOpenCodeEngine(async engine => {
  const { vendor } = engine;
  const run = await startRun(engine, 'First message');
  let release: (() => void) | undefined;
  try {
    await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1));
    release = vendor.freeze().release;
    expect(await run.stopRun()).toMatchObject({ ok: true, status: 'cancelled' });
    await run.waitForRunTerminal();
    expect(run.working).toBe(false);
  } finally {
    release?.();
    await run.dispose();
  }
}));

it.each([
  ['a command', { name: 'Bash', input: { command: 'touch notes.txt' } }, { command: 'touch notes.txt' }],
  ['a new file', { name: 'Write', input: { filePath: 'notes.txt', content: 'Buy milk' } }, { file_path: 'notes.txt', content: 'Buy milk' }],
] as const)('shows %s as one row that says what it is, whether the person is asked or a Session answer covers it', (_what, call, named) => withOpenCodeEngine(async engine => {
  const { vendor } = engine;
  const conversation = await openSession(engine, 'First message');
  /** Without the row that sums up the files a turn changed. */
  const callRows = () => {
    const { rows, agentState } = conversation.readTranscriptSources();
    const opened = createReducer();
    reducer(opened, rows, agentState, [], { mainHistoryStartLoaded: true });
    return [...opened.messages.values()].flatMap(({ tool }) => tool && tool.name !== 'Diff' ? [tool] : []);
  };
  try {
    await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
    const asked = vendor.askForTool(call);
    await vi.waitFor(() => expect(conversation.openAsks).toBe(1), { timeout: 5_000 });
    expect(callRows()).toMatchObject([{ input: named, state: 'running', permission: { status: 'pending' } }]);
    await conversation.answer('approved_for_session');
    expect(await asked).toBe('allowed');
    expect(await vendor.askForTool(call)).toBe('allowed');
    await vendor.finishTurn();
    expect(await conversation.outcome()).toEqual(COMPLETED);
    expect(callRows()).toMatchObject([
      { name: call.name.toLowerCase(), input: call.input, state: 'completed', permission: { status: 'approved' } },
      { name: call.name.toLowerCase(), input: call.input, state: 'completed', permission: { status: 'approved' } },
    ]);
  } finally {
    await conversation.dispose();
  }
}));

it('shows a question as one row with its answer, live and after reopening', () => withOpenCodeEngine(async engine => {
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
    const told = vendor.askQuestions([{ header: 'Target', question: 'Where should it go?', options: [
      { label: 'Preview', description: 'For the team' }, { label: 'Production', description: 'For everybody' }] }]);
    await vi.waitFor(() => expect(conversation.openAsks).toBe(1), { timeout: 5_000 });
    for (const tools of questionRows()) {
      expect(tools).toMatchObject([{ name: 'AskUserQuestion', state: 'running', permission: { status: 'pending' },
        input: { questions: [{ question: 'Where should it go?', options: [{ label: 'Preview' }, { label: 'Production' }] }] } }]);
    }
    await conversation.answerQuestions(['Production']);
    expect(await told).toEqual([['Production']]);
    await vendor.say('On its way');
    await vendor.finishTurn();
    expect(await conversation.outcome()).toEqual(COMPLETED);
    for (const tools of questionRows()) {
      expect(tools).toMatchObject([{ name: 'AskUserQuestion', state: 'completed', permission: { status: 'approved' } }]);
      const { id } = (tools[0]!.input as { questions: { id: string }[] }).questions[0]!;
      expect(tools[0]!.result).toMatchObject({ answers: { [id]: ['Production'] } });
    }
  } finally {
    await conversation.dispose();
  }
}));

it.each([
  ['the connection closes without a response', 'dropNextPromptResponse'],
  ['the server responds with HTTP 500', 'failNextPromptWithServerError'],
] as const)('reports uncertain delivery and takes the next message in the same Session when %s', (_failure, simulateFailure) => withOpenCodeEngine(async engine => {
  const { vendor } = engine;
  const conversation = await openSession(engine, 'First message');
  try {
    await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1), { timeout: 5_000 });
    await vendor.finishTurn();
    expect(await conversation.outcome()).toEqual(COMPLETED);

    vendor[simulateFailure]();
    await conversation.send('An uncertain message');
    expect(await conversation.outcome()).toEqual({
      status: 'failed',
      reason: 'It is unknown whether the message arrived',
    });

    await conversation.send('The next message');
    await vi.waitFor(() => expect(vendor.prompts.at(-1)?.text).toContain('The next message'), { timeout: 5_000 });
    expect(vendor.prompts.at(-1)?.conversation).toBe(vendor.prompts[0]?.conversation);
    await vendor.finishTurn();
    expect(await conversation.outcome()).toEqual(COMPLETED);
  } finally {
    await conversation.dispose();
  }
}));
