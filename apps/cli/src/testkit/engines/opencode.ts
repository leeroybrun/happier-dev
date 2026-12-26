import { createOpenCodeAgentRuntime } from '../../../../../packages/plugins/opencode/src/agent/runtime/nativeRuntime';
import { createContextFixture, managedServiceHandle, unsetAccountSettings } from '../../../../../packages/plugins/opencode/src/agent/runtime/server/assembly.managedServices.testkit';
import type { AgentExternalSessionsManagedEndpointRead } from '@happier-dev/plugin-sdk/sessions/external';
import type { ManagedServiceHandle, ManagedServiceRequest } from '@happier-dev/plugin-sdk/managed-services';
import { withTempDir } from '@/testkit/fs/tempDir';
import { fillRecording } from './recordings/fill';
import { createUnreadEventReport } from './recordings/unreadEvents';
import type { SimulatedEngine, SimulatedVendor, VendorPrompt } from './types';

type Row = Record<string, unknown>;
type Message = { info: Row & { id: string }; parts: Row[] };
type PromptBody = Readonly<{ model?: { providerID: string; modelID: string }; variant?: string; parts: readonly (Row & { type: string; text?: string })[] }>;
type Server = { emit(type: string, properties: Row): void; created: Set<string>; stop(): void; stopped: Promise<never> };
type Turn = { server: Server; sessionID: string; user: Message; assistant: Message; model: Row; waiting: ((message: Message) => void)[]; steered: Message[] };

const MODEL = { providerID: 'anthropic', modelID: 'claude-opus-5-5' };
const CATALOG = { all: [{ id: MODEL.providerID, models: Object.fromEntries(['claude-sonnet-5-5', MODEL.modelID].map(id => [id, { id, name: id,
  capabilities: { reasoning: true, input: { text: true, image: true } },
  variants: Object.fromEntries(['low', 'medium', 'high'].map(effort => [effort, { reasoningEffort: effort }])) }])) }], connected: [MODEL.providerID] };
const LIMIT = { type: 'retry', attempt: 1, message: '5 hour usage limit reached. It will reset in 2 hours.', action: { reason: 'account_rate_limit' } };

const answer = (value: unknown, status = 200) => ({ ok: status < 400, status, statusText: '', headers: { 'content-type': 'application/json' }, body: new Response(JSON.stringify(value)).body });
const apiError = (message: string, statusCode: number) => ({ name: 'APIError', data: { message, statusCode, isRetryable: false, responseBody: JSON.stringify({ error: { message } }) } });

export type OpenCodeVendor = SimulatedVendor & {
  /** Hold back what the event stream still reports about a stopped turn; it is a connection of its own. */
  holdStopEvents(): void;
  holdNextCommandCatalog(until: () => Promise<void>): void;
  finishTurnAndDrainEvents(): Promise<void>;
  readHistory: AgentExternalSessionsManagedEndpointRead;
  dropNextPromptResponse(): void;
  failNextPromptWithServerError(): void;
  freeze(): { stopRequested: Promise<void>; release(): void };
  /** The model provider refuses the key; OpenCode answers the message before its event stream tells of the end. */
  refuseKey(): void;
  /** The model provider turns every request down as wrong, for example for a model it doesn't have. */
  rejectRequests(reason: string): void;
  releaseStopEvents(): void;
  /** Refuse every message that brings a file: the server itself, or the model after the server has taken it. */
  refuseFiles(by: 'server' | 'model'): void;
  readonly refusedFiles: number;
  /** The model asks the person; resolves with the labels OpenCode was given, or null for a dismissal. */
  askQuestions(questions: readonly OpenCodeQuestion[]): Promise<readonly (readonly string[])[] | null>;
};
export type OpenCodeQuestion = Readonly<{ header: string; question: string; multiple?: boolean; options: readonly Readonly<{ label: string; description: string }>[] }>;

/** OpenCode's own server: requests over HTTP, and one event stream for everything that happens. */
export const withOpenCodeEngine = (run: (engine: SimulatedEngine & { vendor: OpenCodeVendor }) => Promise<void>) => withTempDir('happier-engine-opencode-', async cwd => {
  const prompts: VendorPrompt[] = [];
  const steers: string[] = [];
  const conversations = new Map<string, Message[]>();
  const answers = new Map<string, (reply: string, message?: string) => void>();
  const questionAnswers = new Map<string, (labels: string[][] | null) => void>();
  let turn: Turn | null = null;
  let status: Row = { type: 'idle' };
  let stops = 0;
  let running = 0;
  let ids = 0;
  let refusal: string | null = null;
  let answerLost = false;
  let holdCommandCatalog: (() => Promise<void>) | undefined;
  let onTodoRead: (() => void) | undefined;
  let dropPromptResponse = false;
  let failPromptWithServerError = false;
  let keyRefused = false;
  let rejection: string | null = null;
  let filesRefusedBy: 'server' | 'model' | null = null;
  let refusedFiles = 0;
  let heldEvents: (() => void)[] | null = null;
  let recordedApproval: Promise<string> | undefined;
  let recordedStop: (() => void) | undefined;
  let frozen: { server: Server; onStopRequested(): void } | undefined;
  const nextId = (kind: string) => `${kind}_${String(++ids).padStart(6, '0')}`;
  const readTurn = () => { if (!turn) throw new Error('OpenCode has no running turn'); return turn; };

  const setStatus = ({ server, sessionID }: Turn, next: Row) => {
    status = next;
    server.emit('session.status', { sessionID, status });
    if (status.type === 'idle') server.emit('session.idle', { sessionID });
  };
  const store = (server: Server, sessionID: string, info: Row, parts: readonly Row[]): Message => {
    const id = nextId('msg');
    const message = { info: { id, sessionID, time: { created: Date.now() }, ...info }, parts: parts.map(part => ({ id: nextId('prt'), sessionID, messageID: id, ...part })) };
    conversations.get(sessionID)!.push(message);
    server.emit('message.updated', { info: message.info });
    for (const part of message.parts) server.emit('message.part.updated', { part });
    return message;
  };
  const beginAnswer = (server: Server, sessionID: string, user: Message, model: Row) => store(server, sessionID, { role: 'assistant', parentID: user.info.id, mode: 'build', ...model }, []);
  const putPart = ({ server, sessionID, assistant }: Turn, part: Row) => {
    const known = assistant.parts.find(({ id }) => id === part.id);
    const next = known ? Object.assign(known, part) : { id: nextId('prt'), sessionID, messageID: assistant.info.id, ...part };
    if (!known) assistant.parts.push(next);
    server.emit('message.part.updated', { part: next });
    return next;
  };
  const say = async (text: string, use?: { input: number; output: number }) => {
    const running = readTurn();
    if (use) {
      if (running.assistant.info.tokens) {
        closeAnswer(running, { finish: 'stop' });
        running.assistant = beginAnswer(running.server, running.sessionID, running.user, running.model);
      }
      running.assistant.info.tokens = { input: use.input, output: use.output, reasoning: 0,
        cache: { read: 0, write: 0 }, total: use.input + use.output };
    }
    const part = running.assistant.parts.find(({ type }) => type === 'text') ?? putPart(running, { type: 'text', text: '' });
    part.text = `${part.text}${text}`;
    running.server.emit('message.part.delta', { sessionID: running.sessionID, messageID: running.assistant.info.id, partID: part.id, field: 'text', delta: text });
  };
  const closeAnswer = ({ server, assistant }: Pick<Turn, 'server' | 'assistant'>, end: Row) => {
    Object.assign(assistant.info, end, { time: { ...assistant.info.time as Row, completed: Date.now() } });
    server.emit('message.updated', { info: assistant.info });
  };
  /** Every message that waits in this turn gets the turn's last answer. */
  const endTurn = (end: Row) => {
    const running = readTurn();
    turn = null;
    closeAnswer(running, end);
    if (end.error) running.server.emit('session.error', { sessionID: running.sessionID, error: end.error });
    setStatus(running, { type: 'idle' });
    for (const settle of running.waiting) settle(running.assistant);
  };

  const prompt = async (server: Server, sessionID: string, body: PromptBody) => {
    if (dropPromptResponse) {
      dropPromptResponse = false;
      throw new Error('The prompt connection was closed');
    }
    if (failPromptWithServerError) {
      failPromptWithServerError = false;
      return answer({ name: 'InternalServerError', data: { message: 'OpenCode failed to complete the request.' } }, 500);
    }
    const text = body.parts.map(part => part.text ?? '').join('');
    const fileRefusedBy = body.parts.some(({ type }) => type === 'file') ? filesRefusedBy : null;
    if (fileRefusedBy) refusedFiles += 1;
    if (fileRefusedBy === 'server') return answer({ name: 'BadRequest', data: { message: 'The attached file is not supported.' } }, 400);
    const choice = body.model ?? MODEL;
    const model = { ...choice, ...(body.variant ? { variant: body.variant } : {}) };
    if (keyRefused) {
      const late: (() => void)[] = [];
      const behind: Server = { ...server, emit: (type, properties) => { late.push(() => server.emit(type, properties)); } };
      const user = store(behind, sessionID, { role: 'user', agent: 'build', model }, body.parts);
      const assistant = beginAnswer(behind, sessionID, user, model);
      const error = apiError('Incorrect API key provided.', 401);
      closeAnswer({ server: behind, assistant }, { error });
      behind.emit('session.error', { sessionID, error });
      for (const type of ['session.status', 'session.idle']) behind.emit(type, { sessionID, status: { type: 'idle' } });
      setTimeout(() => { for (const emit of late) emit(); }, 10);
      return answer(assistant);
    }
    const user = store(server, sessionID, { role: 'user', agent: 'build', model }, body.parts);
    const settled = new Promise<Message>(resolve => {
      if (turn) {
        turn.waiting.push(resolve);
        turn.steered.push(user);
        steers.push(text);
        return;
      }
      if (!answerLost) {
        turn = { server, sessionID, user, assistant: beginAnswer(server, sessionID, user, model), model, waiting: [resolve], steered: [] };
        setStatus(turn, { type: 'busy' });
      }
      prompts.push({ text, model: `${choice.providerID}/${choice.modelID}`, effort: body.variant ?? null, conversation: sessionID, resumed: server.created.has(sessionID) ? null : sessionID });
    });
    if (answerLost) { answerLost = false; server.stop(); }
    if (refusal !== null) endTurn({ error: apiError(refusal, 403) });
    else if (fileRefusedBy) endTurn({ error: apiError('The attached file is not supported.', 400) });
    else if (rejection !== null) endTurn({ error: apiError(rejection, 400) });
    return answer(await Promise.race([settled, server.stopped]));
  };
  const abort = () => {
    stops += 1;
    const stopped = turn;
    if (!stopped) return answer(true);
    if (recordedStop) {
      const emit = recordedStop;
      recordedStop = undefined;
      emit();
      return answer(true);
    }
    turn = null;
    status = { type: 'idle' };
    const report = () => {
      const error = { name: 'MessageAbortedError', data: { message: 'The operation was aborted.' } };
      closeAnswer(stopped, { error });
      stopped.server.emit('session.error', { sessionID: stopped.sessionID, error });
      for (const type of ['session.status', 'session.idle']) stopped.server.emit(type, { sessionID: stopped.sessionID, status: { type: 'idle' } });
      for (const settle of stopped.waiting) settle(stopped.assistant);
    };
    if (heldEvents) heldEvents.push(report);
    else report();
    return answer(true);
  };

  const supervise = async (): Promise<ManagedServiceHandle> => {
    const streams = new Set<ReadableStreamDefaultController<Uint8Array>>();
    let alive = true;
    let explicitlyStopped = false;
    running += 1;
    let reject: (reason: Error) => void;
    const stopped = new Promise<never>((_, fail) => { reject = fail; });
    void stopped.catch(() => undefined);
    const write = (stream: ReadableStreamDefaultController<Uint8Array>, event: Row) => stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
    const server: Server = { created: new Set(), stopped,
      emit(type, properties) { for (const stream of streams) write(stream, { type, properties }); },
      stop() {
        if (!alive) return;
        alive = false;
        running -= 1;
        if (turn?.server === server) { turn = null; status = { type: 'idle' }; }
        reject(new Error('The connection was closed'));
        for (const stream of streams) stream.close();
        streams.clear();
      } };
    const request = async ({ pathAndQuery, method = 'GET', body, signal }: ManagedServiceRequest) => {
      if (!alive) throw new Error('The connection was refused');
      const path = pathAndQuery.split('?')[0]!;
      const read = <T>() => JSON.parse(new TextDecoder().decode(body)) as T;
      const [, area, id, action] = path.split('/');
      if (frozen?.server === server) {
        if (area === 'session' && action === 'abort') frozen.onStopRequested();
        if (!signal) return await stopped;
        signal.throwIfAborted();
        let onAbort: () => void;
        const aborted = new Promise<never>((_, reject) => {
          onAbort = () => reject(signal.reason);
          signal.addEventListener('abort', onAbort, { once: true });
        });
        try {
          return await Promise.race([stopped, aborted]);
        } finally {
          signal.removeEventListener('abort', onAbort!);
        }
      }
      if (path === '/event') {
        return { ...answer(null), headers: { 'content-type': 'text/event-stream' }, body: new ReadableStream<Uint8Array>({ start(stream) {
          streams.add(stream);
          signal?.addEventListener('abort', () => { if (streams.delete(stream)) stream.close(); }, { once: true });
          write(stream, { type: 'server.connected', properties: {} });
        } }) };
      }
      if (path === '/session' && method === 'POST') {
        const sessionID = nextId('ses');
        conversations.set(sessionID, []);
        server.created.add(sessionID);
        return answer({ id: sessionID, directory: cwd });
      }
      if (path === '/session/status') return answer(turn && status.type !== 'idle' ? { [turn.sessionID]: status } : {});
      if (area === 'session' && action === 'message') return method === 'POST' ? prompt(server, id!, read<PromptBody>()) : answer(conversations.get(id!));
      if (path === '/command') {
        const hold = holdCommandCatalog;
        holdCommandCatalog = undefined;
        await hold?.();
        return answer([{ name: 'review', description: 'Review changes' }]);
      }
      if (area === 'session' && action === 'command') return prompt(server, id!, { parts: [{ type: 'text', text: read<{ arguments: string }>().arguments }] });
      if (area === 'session' && action === 'abort') return abort();
      if (area === 'session' && action === 'todo') {
        onTodoRead?.();
        return answer([]);
      }
      if (area === 'session' && !action) return answer({ id, directory: cwd });
      if (area === 'permission' && action === 'reply') {
        const { reply, message } = read<{ reply: string; message?: string }>();
        answers.get(id!)?.(reply, message);
        return answer(true);
      }
      if (area === 'question' && action) {
        questionAnswers.get(id!)?.(action === 'reply' ? read<{ answers: string[][] }>().answers : null);
        return answer(true);
      }
      if (path === '/provider') return answer(CATALOG);
      if (path === '/agent') return answer([{ name: 'build', mode: 'primary' }]);
      if (path === '/global/config') return answer({});
      return answer([]);
    };
    const handle = managedServiceHandle({ baseUrl: 'http://127.0.0.1:4096', state: () => alive ? 'healthy' : explicitlyStopped ? 'stopped' : 'failed', onDispose: () => server.stop(), request });
    return { ...handle, async stop() { explicitlyStopped = true; server.stop(); return { status: 'stopped' }; } };
  };

  const unreadEvents = createUnreadEventReport('OpenCode');
  const { exec, logger: fixtureLogger, storage } = createContextFixture({ managedServerBaseUrl: 'http://127.0.0.1:4096' });
  const logger = { ...fixtureLogger, debug(message: string, fields?: Readonly<Record<string, unknown>>) {
    if (message === 'Unread OpenCode server event') unreadEvents.observe(fields?.type);
  } };
  const connectedAccounts = { getBinding: async () => null, watch(_purpose: string, listener: (event: Row) => void) {
    listener({ kind: 'resync', authorityChanged: false });
    return { dispose: () => undefined };
  } };
  await run({ agentId: 'opencode', cwd, runtime: await createOpenCodeAgentRuntime({ plugin: { id: 'happier.agent.opencode', version: '0.0.0' },
    agent: { id: 'opencode' }, signal: new AbortController().signal }), services: { exec, logger, settings: unsetAccountSettings, storage, connectedAccounts, managedServices: { supervise } },
    model: `${MODEL.providerID}/${MODEL.modelID}`, effort: 'high', effortOption: 'reasoning_effort', vendor: {
      prompts, steers, get stops() { return stops; }, get running() { return running; },
      freeze() {
        const { server } = readTurn();
        let onStopRequested!: () => void;
        const stopRequested = new Promise<void>(resolve => { onStopRequested = resolve; });
        frozen = { server, onStopRequested };
        return { stopRequested, release: () => server.stop() };
      },
      say,
      reportUnreadEvents: unreadEvents.report,
      async replay(frames, onStop) {
        unreadEvents.start();
        if (recordedApproval) {
          const reply = await recordedApproval;
          recordedApproval = undefined;
          if (reply !== 'once') throw new Error(`OpenCode replied to the recorded permission with ${reply}`);
        }
        const running = readTurn();
        const recorded = fillRecording<{ type: string; properties: Row }>(frames, {
          conversation: running.sessionID, workspace: cwd, user: running.user.info.id, assistant: running.assistant.info.id,
        });
        const emit = () => {
          for (const { type, properties } of recorded) {
            if (type === 'permission.asked') {
              recordedApproval = new Promise(resolve => answers.set(properties.id as string, resolve));
            } else if (type === 'message.updated') {
              const info = properties.info as Message['info'];
              const sessionID = info.sessionID as string;
              const messages = conversations.get(sessionID) ?? [];
              conversations.set(sessionID, messages);
              let message = messages.find(item => item.info.id === info.id);
              if (message) message.info = info;
              else {
                message = { info, parts: [] };
                messages.push(message);
              }
              if (sessionID === running.sessionID && info.role === 'assistant') running.assistant = message;
            } else if (type === 'message.part.updated') {
              const part = properties.part as Row;
              const message = conversations.get(part.sessionID as string)?.find(item => item.info.id === part.messageID);
              if (message) {
                const index = message.parts.findIndex(item => item.id === part.id);
                if (index < 0) message.parts.push(part);
                else message.parts[index] = part;
              }
            } else if (properties.sessionID === running.sessionID) {
              if (type === 'session.error') running.assistant.info.error = properties.error;
              if (type === 'session.status') status = properties.status as Row;
              if (type === 'session.idle') {
                status = { type: 'idle' };
                turn = null;
                for (const settle of running.waiting) settle(running.assistant);
              }
            }
            running.server.emit(type, properties);
          }
        };
        if (onStop) recordedStop = emit;
        else emit();
      },
      async readHistory({ pathAndQuery }) {
        const path = new URL(pathAndQuery, 'http://127.0.0.1:4096').pathname;
        if (path === '/api/info') return answer(null, 404);
        if (path === '/global/health') return answer({ healthy: true, version: '1.2.20' });
        if (path === '/experimental/session' || path === '/session') {
          return answer([...conversations].map(([id, messages]) => ({ id, directory: cwd,
            time: { created: 1, updated: Math.max(1, ...messages.map(message => Number((message.info.time as Row).completed ?? 1))) } })));
        }
        const [, area, id, action] = path.split('/');
        return area === 'session' && action === 'message' ? answer(conversations.get(id!)) : answer([]);
      },
      async finishTurn() {
        const running = readTurn();
        // A steered message is read after the current answer and gets one of its own.
        for (const user of running.steered.splice(0)) {
          if (!running.assistant.parts.length) await say('Done');
          closeAnswer(running, { finish: 'stop' });
          running.assistant = beginAnswer(running.server, running.sessionID, user, running.model);
        }
        if (!running.assistant.parts.length) await say('Done');
        endTurn({ finish: 'stop' });
      },
      async finishTurnAndDrainEvents() {
        const { server, sessionID } = readTurn();
        await this.finishTurn();
        // The Event stream handles the idle frames before it fetches these todos.
        const read = new Promise<void>(resolve => { onTodoRead = resolve; });
        server.emit('todo.updated', { sessionID });
        await read;
        onTodoRead = undefined;
      },
      async askForTool({ name, input }, runAllowedTool) {
        const running = readTurn();
        const tool = name.toLowerCase();
        // OpenCode asks for every tool that changes files under one name.
        const permission = ['write', 'patch'].includes(tool) ? 'edit' : tool;
        const id = nextId('per');
        const callID = nextId('call');
        const part = putPart(running, { type: 'tool', callID, tool, state: { status: 'running', input } });
        const [reply, message] = await new Promise<[string, string?]>(resolve => {
          answers.set(id, (...given) => resolve(given));
          running.server.emit('permission.asked', { id, sessionID: running.sessionID, permission, patterns: permission === 'edit' && 'filePath' in input ? [input.filePath] : Object.values(input), metadata: {}, always: ['*'],
            tool: { messageID: running.assistant.info.id, callID } });
        });
        const allowed = reply !== 'reject';
        if (allowed) await runAllowedTool?.();
        putPart(running, { id: part.id, state: { input, ...(allowed ? { status: 'completed', output: 'ok' } : { status: 'error', error: message ?? 'The user rejected permission to use this specific tool call.' }) } });
        // A plain refusal ends the turn; one with a reason lets the model go on.
        if (!allowed && message === undefined) endTurn({ finish: 'tool-calls' });
        else {
          closeAnswer(running, { finish: 'tool-calls' });
          running.assistant = beginAnswer(running.server, running.sessionID, running.user, running.model);
        }
        return reply === 'always' ? 'allowed from now on' : allowed ? 'allowed' : 'refused';
      },
      async askQuestions(questions) {
        const running = readTurn();
        const id = nextId('que');
        const callID = nextId('call');
        // The call is there before its arguments are.
        const part = putPart(running, { type: 'tool', callID, tool: 'question', state: { status: 'pending', input: {}, raw: '' } });
        putPart(running, { id: part.id, state: { status: 'running', input: { questions } } });
        const labels = await new Promise<string[][] | null>(resolve => {
          questionAnswers.set(id, resolve);
          running.server.emit('question.asked', { id, sessionID: running.sessionID, questions, tool: { messageID: running.assistant.info.id, callID } });
        });
        putPart(running, { id: part.id, state: { input: { questions }, ...(labels
          ? { status: 'completed', title: `Asked ${questions.length} question`, metadata: { answers: labels },
            output: `User has answered your questions: ${questions.map(({ question }, index) => `"${question}"="${labels[index]!.join(', ')}"`).join(', ')}.` }
          : { status: 'error', error: 'The user dismissed this question' }) } });
        closeAnswer(running, { finish: 'tool-calls' });
        running.assistant = beginAnswer(running.server, running.sessionID, running.user, running.model);
        return labels;
      },
      refuseStart(reason) { refusal = reason; },
      holdNextCommandCatalog(until) { holdCommandCatalog = until; },
      loseNextAnswer() { answerLost = true; },
      dropNextPromptResponse() { dropPromptResponse = true; },
      failNextPromptWithServerError() { failPromptWithServerError = true; },
      refuseKey() { keyRefused = true; },
      rejectRequests(reason) { rejection = reason; },
      // OpenCode keeps such a turn open and tries again once the limit has passed.
      async hitUsageLimit() { setStatus(readTurn(), { ...LIMIT, next: Date.now() + 7_200_000 }); },
      holdStopEvents() { heldEvents = []; },
      releaseStopEvents() {
        for (const report of heldEvents?.splice(0) ?? []) report();
        heldEvents = null;
      },
      refuseFiles(by) { filesRefusedBy = by; }, get refusedFiles() { return refusedFiles; },
    } });
});
