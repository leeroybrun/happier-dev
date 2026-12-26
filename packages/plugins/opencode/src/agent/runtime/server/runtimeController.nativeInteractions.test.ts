import { describe, expect, it, vi } from 'vitest';
import recordedNativeHistory from './opencode119.httpHistory.fixture.json';

import { createOpenCodeServerClient, type OpenCodeServerClient } from './openCodeServerClient.js';
import { buildOpenCodeV2ConnectedAuthConfigPart } from '../../auth/services/requestAuth/assets.js';
import { asRecord } from './openCodeParsing.js';
import type { OpenCodeRuntimeContext } from './runtimeContext.js';
import { createOpenCodeServerRuntime } from './runtime.js';
import { normalizeOpenCodeV2Event } from './openCodeV2EventAdapter.js';
import { normalizeOpenCodeV2Messages } from './openCodeV2Wire.js';
import type { OpenCodeRuntimeEvent } from './runtimeEvents.js';
import { createOpenCodeSessionRuntime } from './sessionRuntime.js';
import { AGENT_DEFINITION } from '../../definition.js';
import { createRuntimeTranscriptProjector } from '../../../../../../../apps/cli/src/agent/runtime/session/transcripts/projectRuntimeTranscriptEvent';

const readyMcpRegistration = Promise.resolve({
  requiredHappier: { status: 'ready' as const },
  registeredServers: [] as const,
});
const emptyMcpProjection = {
  registrations: [] as const,
  requiredHappierServerName: null,
  requiredHappierConfigurationPresent: false,
} as const;

function createClient(): OpenCodeServerClient {
  return {
    mcpAdd: vi.fn(async () => ({ status: 'connected' as const })),
    mcpRemove: vi.fn(async () => undefined),
    sessionCreate: vi.fn(async () => ({ id: 'provider-session-1' })),
    sessionUpdatePermissions: vi.fn(async () => undefined),
    sessionSetAgent: vi.fn(async () => undefined),
    sessionSetInstructions: vi.fn(async () => undefined),
    sessionReadSelection: vi.fn(async () => ({ agent: null, model: null })),
    agentsList: vi.fn(async () => []),
    sessionSetModel: vi.fn(async () => undefined),
    sessionFork: vi.fn(async () => ({ id: 'provider-session-child' })),
    sessionPromptAsync: vi.fn(async () => undefined),
    sessionAbort: vi.fn(async () => undefined),
    sessionSummarize: vi.fn(async () => undefined),
    sessionStatus: vi.fn(async () => ({ type: 'idle' })),
    sessionChildInventory: vi.fn(async () => []),
    sessionMessages: vi.fn(async () => []),
    sessionMessage: vi.fn(async () => undefined),
    sessionTodo: vi.fn(async () => []),
    permissionReply: vi.fn(async () => undefined),
    permissionList: vi.fn(async () => []),
    questionList: vi.fn(async () => []),
    questionReply: vi.fn(async () => undefined),
    questionReject: vi.fn(async () => undefined),
    appSkills: vi.fn(async () => []),
    subscribeGlobalEvents: vi.fn(async () => undefined),
    globalConfigGet: vi.fn(async () => ({})),
    providersList: vi.fn(async () => [{
      id: 'anthropic',
      models: { sonnet: { name: 'Sonnet' } },
    }]),
  };
}

function createContext(
  askQuestions: OpenCodeRuntimeContext['ui']['askQuestions'],
): OpenCodeRuntimeContext {
  const abortController = new AbortController();
  const sessionStorage = new Map<string, unknown>();
  return {
    exec: {
      systemTools: {
        resolve: vi.fn(async () => {
          throw new Error('executable resolution is outside this controller test');
        }),
      },
    },
    logger: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    },
    abort: {
      signal: abortController.signal,
      compose: (signals) => AbortSignal.any(signals),
    },
    config: { values: {} },
    env: { list: () => ({}) },
    managedServices: {
      dependencies: {} as OpenCodeRuntimeContext['managedServices']['dependencies'],
      supervise: vi.fn(async () => {
        throw new Error('managed server is outside this controller test');
      }),
    },
    ui: { askQuestions },
    mcp: { resolveForSession: vi.fn(async () => []) },
    sessions: {
      current: {
        subagents: { observe: vi.fn(async (request) => request) },
        permissions: {
          requestDecision: vi.fn(async () => ({ status: 'cancelled' as const })),
        },
      },
      writeStateField: vi.fn(async () => undefined),
    },
    storage: {
      daemonSession: {
        get: vi.fn(async (key: string) => sessionStorage.get(key)),
        set: vi.fn(async (key: string, value: unknown) => {
          sessionStorage.set(key, value);
        }),
      },
    },
    experimental: { telemetry: { emit: vi.fn() } },
  };
}

async function createRuntime(params: Readonly<{
  client: OpenCodeServerClient;
  askQuestions: OpenCodeRuntimeContext['ui']['askQuestions'];
  dialect?: 'v1' | 'v2';
}>) {
  const runtime = createOpenCodeServerRuntime({
    ctx: createContext(params.askQuestions),
    directory: '/repo',
    happierSessionId: 'happier-session-1',
    baseUrl: 'http://127.0.0.1:49196',
    client: params.client,
    ...(params.dialect ? { dialect: params.dialect } : {}),
    mcpRegistration: readyMcpRegistration,
    mcpProjection: emptyMcpProjection,
  });
  await runtime.openSession({ kind: 'create' });
  return runtime;
}

describe('OpenCode native interactions', () => {
  it('keeps a paragraph break between adjacent root thoughts before a tool', async () => {
    const client = createClient();
    const runtime = await createRuntime({ client, dialect: 'v2', askQuestions: vi.fn() });
    const sessionId = 'provider-session-1';
    const events: OpenCodeRuntimeEvent[] = [];
    const unsubscribe = runtime.subscribeRuntimeEvents(event => events.push(event));
    const emitThought = async (ordinal: number, ...deltas: string[]) => {
      const part = { sessionID: sessionId, assistantMessageID: 'assistant', ordinal };
      for (const delta of deltas) {
        await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.reasoning.delta', { ...part, delta }));
      }
      await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.reasoning.ended', { ...part, text: deltas.join('') }));
    };
    const thinking = (slice: readonly OpenCodeRuntimeEvent[]) => slice.flatMap(event =>
      event.kind === 'message-delta' && event.channel === 'reasoning' ? [event.text] : []).join('');
    try {
      runtime.beginTurnLifecycle('reasoning-turn');
      await emitThought(0, 'First ', 'thought.');
      await emitThought(1, 'Second thought.\n\n');
      await emitThought(2, 'Third thought.');
      await emitThought(3, '\n\nFourth thought.');
      await runtime.handleProviderEvent({ type: 'message.part.created', properties: { part: {
        id: 'tool-part', type: 'tool', sessionID: sessionId, messageID: 'assistant',
        callID: 'shell-call', tool: 'bash', state: { status: 'running', input: { command: 'pwd' } },
      } } });
      await emitThought(4, 'After tool.');
      const answerIndex = events.length;
      await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.text.delta', {
        sessionID: sessionId, assistantMessageID: 'assistant', ordinal: 5, delta: 'An answer.',
      }));
      expect(events.slice(answerIndex)).toContainEqual(expect.objectContaining({ kind: 'message-delta', channel: 'assistant', text: 'An answer.' }));
      await emitThought(6, 'After answer.');
      const tool = events.findIndex(event => event.kind === 'tool-call' && event.toolCallId === 'shell-call');
      expect(tool).toBeGreaterThanOrEqual(0);
      expect(thinking(events.slice(tool + 1, answerIndex))).toBe('After tool.');
      expect(thinking(events.slice(answerIndex))).toBe('After answer.');
      expect(thinking(events.slice(0, tool))).toBe('First thought.\n\nSecond thought.\n\nThird thought.\n\nFourth thought.');
    } finally {
      unsubscribe();
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('publishes the chosen-turn fork identity to the first watcher after early native output', async () => {
    const client = createClient();
    const providerSessionId = 'provider-session-child';
    const cwd = '/repo';
    const sessionId = 'happier-fork-child';
    const providerCheckpoint = { kind: 'opencode_incoming_message_id', messageId: 'native-user-selected' };
    vi.mocked(client.sessionMessages).mockResolvedValue([
      { info: { id: 'native-user-selected', role: 'user' }, parts: [] },
      { info: { id: 'native-answer-retained', role: 'assistant' }, parts: [] },
      { info: { id: 'native-user-excluded', role: 'user' }, parts: [] },
    ]);
    const operations = createOpenCodeServerRuntime({
      ctx: createContext(vi.fn()),
      directory: cwd,
      happierSessionId: sessionId,
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });
    const source = {
      sessionId: 'happier-fork-parent',
      providerSessionId: 'provider-session-parent',
      cwd,
      target: { turnId: 'selected-turn', providerCheckpoint },
    };
    await expect(operations.openSession({
      kind: 'fork',
      source: { providerSessionId: source.providerSessionId, providerCheckpoint },
    })).resolves.toBe(providerSessionId);
    expect(client.sessionFork).toHaveBeenCalledWith({
      sessionId: source.providerSessionId,
      messageId: 'native-user-excluded',
    });
    const runtime = createOpenCodeSessionRuntime({
      operations,
      request: { kind: 'fork', sessionId, cwd, source },
      disposeOperations: () => operations.resetOrDisposeRuntime(),
      runtimeCapabilities: {
        sessionCapabilities: AGENT_DEFINITION.core.sessionCapabilities,
        tools: { delivery: 'native_mcp', support: 'supported' },
      },
    });
    try {
      await operations.handleProviderEvent({
        type: 'message.part.delta',
        properties: { sessionID: providerSessionId, messageID: 'native-child-part-message',
          partID: 'native-child-part', partType: 'text', delta: 'Early output' },
      });
      const observedIds: string[] = [];
      const watcher = runtime.watch(event => {
        if (event.kind === 'provider-session-id') observedIds.push(event.providerSessionId);
      });
      try {
        expect(observedIds).toEqual([providerSessionId]);
      } finally {
        watcher.dispose();
      }
    } finally {
      await runtime.dispose();
    }
  });

  it('binds recorded V2 OpenRouter terminal accounting read from the native inventory to its admitted turn', async () => {
    const client = createClient();
    const sessionId = 'provider-session-1';
    // reload161: native session_message seq5 user, seq6 assistant, seq13 idle.
    // Identifiers and text are sanitized; accounting/time/model retain the recorded values.
    const history = normalizeOpenCodeV2Messages([
      { id: 'router-user', type: 'user', time: { created: 1794542190466 }, text: 'hello' },
      { id: 'router-answer', type: 'assistant', finish: 'stop',
        time: { created: 1794542190495, streamed: 1794542191680, completed: 1794542191683 },
        model: { id: 'openai/gpt-4.1-mini', providerID: 'happier-openrouter', variant: 'default' },
        cost: 0.0006932, tokens: { input: 1713, output: 5, reasoning: 0, cache: { read: 0, write: 0 } },
        content: [{ type: 'text', text: 'OK' }] },
    ], sessionId);
    vi.mocked(client.sessionPromptAsync).mockResolvedValue({ id: 'router-user' });
    vi.mocked(client.providersList).mockResolvedValue([
      { id: 'default-provider', models: { 'openai/gpt-4.1-mini': { name: 'Default', limit: { context: 400_000 } } } },
      { id: 'happier-openrouter', models: { 'openai/gpt-4.1-mini': { name: 'Router', limit: { context: 128_000 } } } },
    ]);
    const runtime = await createRuntime({ client, dialect: 'v2', askQuestions: vi.fn() });
    const native = createOpenCodeSessionRuntime({ operations: runtime,
      request: { kind: 'create', sessionId: 'happier-session-1', cwd: '/repo' },
      disposeOperations: () => runtime.resetOrDisposeRuntime(),
      runtimeCapabilities: { sessionCapabilities: AGENT_DEFINITION.core.sessionCapabilities,
        tools: { delivery: 'native_mcp', support: 'supported' } },
    });
    const events: Array<{ kind: string; turnId?: string }> = [];
    const watcher = native.watch(event => events.push(event));
    try {
      runtime.beginTurnLifecycle('router-turn');
      await runtime.sendTurnPrompt('hello');
      vi.mocked(client.sessionMessages).mockResolvedValue(history);
      // A late attachment can see the terminal event without having seen the step start.
      await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.step.ended', {
        sessionID: sessionId, assistantMessageID: 'router-answer',
      }));
      await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.execution.succeeded', { sessionID: sessionId }));
      expect(events.filter(event => event.kind === 'usage-observed')).toMatchObject([{
        turnId: 'router-turn',
        emittedAtMs: 1794542191683,
        modelId: 'openai/gpt-4.1-mini',
        context: { modelId: 'happier-openrouter/openai/gpt-4.1-mini', usedTokens: 1718, windowTokens: 128_000 },
      }]);
      expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId: 'router-turn' }));
    } finally { watcher.dispose(); await native.dispose(); }
  });

  it.each(['recovered', 'unrecovered'] as const)('settles V2 history after a %s provider stream interruption', async (outcome) => {
    const client = createClient();
    const sessionId = 'provider-session-1';
    const userId = 'retry-user';
    vi.mocked(client.sessionPromptAsync).mockResolvedValue({ id: userId });
    const runtime = await createRuntime({ client, dialect: 'v2', askQuestions: vi.fn() });
    const events: OpenCodeRuntimeEvent[] = [];
    const unsubscribe = runtime.subscribeRuntimeEvents(event => events.push(event));
    try {
      runtime.beginTurnLifecycle('retry-turn');
      await runtime.sendTurnPrompt('hello');
      const earlyTime = { created: 1_100, completed: 1_200 };
      const lateTime = { created: 1_300, completed: 1_400 };
      const failed = {
        id: 'retry-failed', type: 'assistant', finish: 'error',
        error: { type: 'provider.transport', message: 'Provider stream disconnected' },
        content: [{ type: 'text', text: 'Partial response' }],
      };
      const completed = {
        id: 'retry-completed', type: 'assistant', finish: 'stop',
        content: [{ type: 'text', text: 'Final response' }],
      };
      const attempts = outcome === 'recovered'
        ? [{ ...failed, time: earlyTime }, { ...completed, time: lateTime }]
        : [{ ...completed, time: earlyTime }, { ...failed, time: lateTime }];
      vi.mocked(client.sessionMessages).mockResolvedValue(normalizeOpenCodeV2Messages([
        { id: userId, type: 'user', text: 'hello', time: { created: 1_000 } },
        ...attempts,
        { id: 'retry-idle', type: 'idle', outcome: outcome === 'recovered' ? 'succeeded' : 'failed' },
      ], sessionId));
      if (outcome === 'recovered') {
        await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.execution.succeeded', { sessionID: sessionId }));
      } else {
        await runtime.waitForTurnCompletion();
      }
      expect(events.filter(event => event.kind === 'turn-complete' || event.kind === 'turn-failed')).toEqual([
        expect.objectContaining({ kind: outcome === 'recovered' ? 'turn-complete' : 'turn-failed', turnId: 'retry-turn' }),
      ]);
      if (outcome === 'recovered') {
        expect(events.filter(event => event.kind === 'transcript-agent-message-committed'
          && event.localId === `opencode:${sessionId}:retry-completed`)).toEqual([
          expect.objectContaining({ body: { type: 'message', message: 'Final response' } }),
        ]);
      }
    } finally {
      unsubscribe();
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('ignores settled accounting events from unrelated sessions on the same V2 server', async () => {
    const client = createClient();
    const runtime = await createRuntime({ client, dialect: 'v2', askQuestions: vi.fn() });
    const foreignSessionId = 'unrelated-native-session';
    vi.mocked(client.sessionMessages).mockResolvedValue(normalizeOpenCodeV2Messages([{
      id: 'unrelated-assistant', type: 'assistant', finish: 'stop', time: { created: 1, completed: 2 },
      model: { id: 'sonnet', providerID: 'anthropic' }, tokens: { input: 20, output: 5 }, content: [],
    }], foreignSessionId));
    const events: Array<{ kind: string }> = [];
    const unsubscribe = runtime.subscribeRuntimeEvents(event => events.push(event));
    try {
      await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.step.ended', {
        sessionID: foreignSessionId, assistantMessageID: 'unrelated-assistant',
      }));
      expect(events.filter(event => event.kind === 'usage-observed')).toEqual([]);
      expect(client.sessionMessages).not.toHaveBeenCalledWith({ sessionId: foreignSessionId });
    } finally {
      unsubscribe();
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('binds recorded live paid inferences to their admitted turn without assigning late accounting to a newer turn', async () => {
    const client = createClient();
    const history = recordedNativeHistory.history.body;
    const user = history[0]!.info;
    const assistant = history[1]!.info;
    vi.mocked(client.sessionCreate).mockResolvedValue({ id: user.sessionID });
    vi.mocked(client.sessionPromptAsync).mockResolvedValue({ id: user.id });
    const runtime = await createRuntime({ client, askQuestions: vi.fn() });
    const native = createOpenCodeSessionRuntime({
      operations: runtime,
      request: { kind: 'create', sessionId: 'happier-session-1', cwd: '/repo' },
      disposeOperations: () => runtime.resetOrDisposeRuntime(),
      runtimeCapabilities: {
        sessionCapabilities: AGENT_DEFINITION.core.sessionCapabilities,
        tools: { delivery: 'native_mcp', support: 'supported' },
      },
    });
    const events: Array<{ kind: string; turnId?: string }> = [];
    const watcher = native.watch(event => events.push(event));
    const publish = async (info: unknown) => runtime.handleProviderEvent({
      type: 'message.updated', properties: { info },
    });
    const usage = () => events.filter(event => event.kind === 'usage-observed');
    try {
      runtime.beginTurnLifecycle('paid-turn');
      await runtime.sendTurnPrompt('hello');
      await publish(assistant);
      expect(usage()).toMatchObject([{ turnId: 'paid-turn' }]);
      // Unchanged native deliveries do not multiply accounting observations.
      await publish(assistant);
      expect(usage()).toHaveLength(1);
      vi.mocked(client.sessionMessages).mockResolvedValue(history);
      await runtime.handleProviderEvent({ type: 'session.idle', properties: { sessionID: user.sessionID } });
      expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId: 'paid-turn' }));
      // A revision of an already-correlated inference retains that proven owner.
      await publish({ ...assistant, cost: (assistant.cost ?? 0) + 1 });
      expect(usage().at(-1)).toMatchObject({ turnId: 'paid-turn' });
      vi.mocked(client.sessionMessages).mockResolvedValue([]);
      vi.mocked(client.sessionPromptAsync).mockResolvedValue({ id: 'next-native-user' });
      runtime.beginTurnLifecycle('next-turn');
      await runtime.sendTurnPrompt('next');
      await publish({ ...assistant, cost: (assistant.cost ?? 0) + 2 });
      expect(usage().at(-1)).toMatchObject({ turnId: 'paid-turn' });
      await publish({ ...assistant, id: 'uncorrelated-old-answer', cost: (assistant.cost ?? 0) + 3 });
      expect(usage().at(-1)).not.toHaveProperty('turnId');
      await publish({ ...assistant, id: 'summary-answer', summary: true, parentID: 'next-native-user', cost: (assistant.cost ?? 0) + 4 });
      expect(usage().at(-1)).not.toHaveProperty('turnId');
    } finally {
      watcher.dispose();
      await native.dispose();
    }
  });

  it.each(['success', 'failed'] as const)('publishes foreground V2 MCP calls and their %s result once across live and history delivery', async (outcome) => {
    const runtime = await createRuntime({ client: createClient(), dialect: 'v2', askQuestions: vi.fn() });
    const events: unknown[] = [];
    const dispose = runtime.subscribeRuntimeEvents(event => events.push(event));
    const native = createOpenCodeSessionRuntime({
      operations: runtime,
      request: { kind: 'create', sessionId: 'happier-session-1', cwd: '/repo' },
      disposeOperations: () => runtime.resetOrDisposeRuntime(),
      runtimeCapabilities: {
        sessionCapabilities: AGENT_DEFINITION.core.sessionCapabilities,
        tools: { delivery: 'native_mcp', support: 'supported' },
      },
    });
    const commits: unknown[] = [];
    const projections: Promise<unknown>[] = [];
    const project = createRuntimeTranscriptProjector();
    const watcher = native.watch(event => {
      if (event.kind !== 'tool-call' && event.kind !== 'tool-result') return;
      projections.push(project({ event, provider: 'opencode', session: {
        sessionId: 'happier-session-1',
        // The durable transcript port is the persistence boundary; mapping/projection stay real.
        enqueueAgentMessageCommitted: async (_provider, body) => {
          commits.push(body);
          return { persisted: true, delivered: true };
        },
      } }));
    });
    try {
      runtime.beginTurnLifecycle('usage-turn');
      // r159 OpenCode 2.2.7 persisted this code-mode tool shape (sanitized inputs/results).
      // V2 session.tool.* frames carry the name on input.started.
      const identity = { sessionID: 'provider-session-1', assistantMessageID: 'usage-message', id: 'usage-call' };
      const input = { code: 'await tools.happier_action_execute({ actionId: "usage.query" })' };
      const result = JSON.stringify({ accounting: { totals: { eventCount: 2235 } } });
      const expectedOutput = outcome === 'success' ? { output: result } : { error: 'fixture refusal' };
      for (const [type, data] of [
        ['session.tool.input.started', { ...identity, name: 'execute' }],
        ['session.tool.called', { ...identity, input, executed: true }],
        [`session.tool.${outcome}`, { ...identity, content: [{ type: 'text', text: result }], error: 'fixture refusal', executed: true }],
      ] as const) {
        const normalized = normalizeOpenCodeV2Event(type, data);
        await runtime.handleProviderEvent({ payload: normalized });
      }
      expect(events).toHaveLength(3);
      // A durable snapshot of the same native call must not duplicate publication.
      await runtime.handleProviderEvent({ type: 'message.part.updated', properties: { part: {
        type: 'tool', sessionID: identity.sessionID, messageID: identity.assistantMessageID,
        callID: identity.id, tool: 'execute',
        state: { status: outcome === 'success' ? 'completed' : 'error', input, output: result },
      } } });
      expect(events).toMatchObject([
        { kind: 'turn-start', turnId: 'usage-turn' },
        { kind: 'tool-call', turnId: 'usage-turn', toolCallId: 'usage-call', toolName: 'execute', toolInput: input },
        { kind: 'tool-result', turnId: 'usage-turn', toolCallId: 'usage-call',
          output: expectedOutput,
          ...(outcome === 'failed' ? { isError: true } : {}) },
      ]);
      await Promise.all(projections);
      expect(commits).toMatchObject([
        { type: 'tool-call', name: 'execute', input },
        { type: 'tool-result', output: expectedOutput,
          ...(outcome === 'failed' ? { isError: true } : {}) },
      ]);
    } finally {
      watcher.dispose();
      dispose();
      await native.dispose();
    }
  });

  it('omits current context when paid counters have no native total while retaining a measured zero total', async () => {
    const client = createClient();
    vi.mocked(client.sessionPromptAsync).mockResolvedValue({ id: 'native-paid-user' });
    const runtime = await createRuntime({ client, askQuestions: vi.fn() });
    const events: unknown[] = [];
    const dispose = runtime.subscribeRuntimeEvents(event => events.push(event));
    try {
      runtime.beginTurnLifecycle('partial-paid-turn');
      await runtime.sendTurnPrompt('hello');
      for (const total of [null, 0]) await runtime.handleProviderEvent({ type: 'message.updated', properties: { info: {
        id: `paid-${total}`, sessionID: 'provider-session-1', parentID: 'native-paid-user',
        role: 'assistant', modelID: 'sonnet', time: { created: 100, completed: 200 }, tokens: { input: 12, output: 0, total },
      } } });
      const observations = events.filter(value => value && typeof value === 'object' && Reflect.get(value, 'kind') === 'usage-observed');
      expect(observations).toMatchObject([{ tokens: { input: 12, total: null } }, { tokens: { total: 0 }, context: { usedTokens: 0 } }]);
      expect(observations[0]).not.toHaveProperty('context');
    } finally { dispose(); await runtime.resetOrDisposeRuntime(); }
  });
  it.each(['v1', 'v2'] as const)('withdraws unproven ChatGPT catalog rows without preventing an explicit native selection (%s)', async dialect => {
    const config = buildOpenCodeV2ConnectedAuthConfigPart({ configHome: '/opencode', requestAuthProviders: ['openai'], directApiKeys: {} });
    const nativeProviders = dialect === 'v1' ? asRecord(config.provider) : asRecord(config.providers);
    const settings = asRecord(asRecord(nativeProviders?.openai)?.[dialect === 'v1' ? 'options' : 'settings']);
    const openai = { id: 'gpt-5.4-mini', name: 'GPT-5.4 mini' };
    const sonnet = { id: 'sonnet', name: 'Sonnet' };
    let otherProviderAvailable = true;
    let chatGptRoute = true;
    // The HTTP transport is the process boundary; decoding and catalog ownership stay real.
    const nativeClient = createOpenCodeServerClient({ dialect, transport: {
      fetch: vi.fn(async () => new Response()),
      request: async request => {
        const path = new URL(request.url, 'http://opencode.invalid').pathname;
        const routeSettings = chatGptRoute ? settings : { baseURL: 'https://api.openai.com/v1' };
        const value = dialect === 'v1'
          ? { all: [{ id: 'openai', options: routeSettings, models: { [openai.id]: openai } }, ...(otherProviderAvailable ? [{ id: 'anthropic', models: { sonnet } }] : [])], connected: ['openai', 'anthropic'] }
          : { data: path === '/api/model'
            ? [{ ...openai, providerID: 'openai' }, ...(otherProviderAvailable ? [{ ...sonnet, providerID: 'anthropic' }] : [])]
            : [{ id: 'openai', settings: routeSettings }, ...(otherProviderAvailable ? [{ id: 'anthropic' }] : [])] };
        const response = new Response(JSON.stringify(value));
        return { ok: true, status: 200, headers: {}, text: () => response.text(), json: () => response.json(), arrayBuffer: () => response.arrayBuffer() };
      },
    } });
    const client = { ...createClient(), providersList: () => nativeClient.providersList() };
    const runtime = await createRuntime({ client, dialect, askQuestions: vi.fn() });
    expect(runtime.readModelCatalog().models).toMatchObject([{ id: 'anthropic/sonnet', name: 'Sonnet' }]);
    await expect(runtime.updateSessionRuntimeConfig({ modelId: 'openai/gpt-5.4-mini' })).resolves.toBeDefined();
    otherProviderAvailable = false;
    await runtime.handleProviderEvent({ type: 'provider.updated', properties: {} });
    expect(runtime.readModelCatalog().models).toBeNull();
    chatGptRoute = false;
    await runtime.handleProviderEvent({ type: 'provider.updated', properties: {} });
    expect(runtime.readModelCatalog().models).toMatchObject([{ id: 'openai/gpt-5.4-mini' }]);
    await runtime.resetOrDisposeRuntime();
  });

  it.each(['v1', 'v2'] as const)('preserves idle origin without foreground work for %s summarize', async (dialect) => {
    const client = createClient();
    const runtime = await createRuntime({ client, dialect, askQuestions: vi.fn() });
    await runtime.updateSessionRuntimeConfig({ modelId: 'anthropic/sonnet' });
    const historyRead = vi.spyOn(client, 'sessionMessages').mockClear();
    const events: Array<{ kind: string; phase?: string; trigger?: string; turnId?: string }> = [];
    runtime.subscribeRuntimeEvents((event) => events.push(event));
    vi.mocked(client.sessionSummarize).mockImplementationOnce(async () => {
      await runtime.handleProviderEvent({ type: 'session.status', properties: { sessionID: 'provider-session-1', status: { type: 'busy' } } });
      if (dialect === 'v1') {
        await runtime.handleProviderEvent({ type: 'message.updated', properties: { info: {
          id: 'summary-idle', sessionID: 'provider-session-1', role: 'assistant', summary: true,
        } } });
      }
    });
    await runtime.compactContext({ compactionId: 'idle-compact', trigger: 'idle' });
    if (dialect === 'v2') {
      expect(events.filter((event) => event.kind === 'context-compaction')).toMatchObject([
        { phase: 'started', trigger: 'idle' },
      ]);
      await runtime.handleProviderEvent({ type: 'session.next.compaction.ended', properties: { sessionID: 'provider-session-1' } });
    }
    expect(events.filter((event) => event.kind === 'context-compaction')).toMatchObject([
      { phase: 'started', trigger: 'idle' }, { phase: 'completed', trigger: 'idle' },
    ]);
    expect(events.some((event) => event.kind === 'turn-start' || event.kind === 'turn-complete')).toBe(false);
    expect(events.every((event) => event.turnId === undefined)).toBe(true);
    expect(client.sessionSummarize).toHaveBeenCalledTimes(1);
    // V2 already reads terminal accounting; V1's summarize response settles directly.
    expect(historyRead).toHaveBeenCalledTimes(dialect === 'v2' ? 1 : 0);
    await runtime.resetOrDisposeRuntime();
  });
  it.each(['v1', 'v2'] as const)('stops a running %s compaction with the native abort and reports it as cancelled', async (dialect) => {
    const client = createClient();
    const runtime = await createRuntime({ client, dialect, askQuestions: vi.fn() });
    await runtime.updateSessionRuntimeConfig({ modelId: 'anthropic/sonnet' });
    const events: Array<{ kind: string; phase?: string }> = [];
    runtime.subscribeRuntimeEvents((event) => events.push(event));
    const stop = new AbortController();
    const abort = vi.spyOn(client, 'sessionAbort').mockClear();
    vi.mocked(client.sessionSummarize).mockImplementationOnce(async () => { stop.abort(); });
    await runtime.compactContext({ compactionId: 'stopped', trigger: 'manual' }, stop.signal);
    if (dialect === 'v2') {
      await runtime.handleProviderEvent({ type: 'session.next.compaction.ended', properties: { sessionID: 'provider-session-1' } });
    }
    expect(abort).toHaveBeenCalledWith({ sessionId: 'provider-session-1' });
    expect(events.filter((event) => event.kind === 'context-compaction')).toMatchObject([{ phase: 'started' }, { phase: 'cancelled' }]);
    await runtime.resetOrDisposeRuntime();
  });
  it('settles admitted V2 idle compaction once when disposed', async () => {
    const runtime = await createRuntime({ client: createClient(), dialect: 'v2', askQuestions: vi.fn() });
    await runtime.updateSessionRuntimeConfig({ modelId: 'anthropic/sonnet' });
    const events: Array<{ kind: string; phase?: string; trigger?: string }> = [];
    runtime.subscribeRuntimeEvents((event) => events.push(event));
    await runtime.compactContext({ compactionId: 'idle-dispose', trigger: 'idle' });
    await runtime.resetOrDisposeRuntime();
    expect(events.filter((event) => event.kind === 'context-compaction')).toMatchObject([
      { phase: 'started', trigger: 'idle' }, { phase: 'cancelled', trigger: 'idle' },
    ]);
  });
  it('keeps V1 idle origin when native busy and summary arrive after the HTTP response', async () => {
    const client = createClient();
    const runtime = await createRuntime({ client, dialect: 'v1', askQuestions: vi.fn() });
    await runtime.updateSessionRuntimeConfig({ modelId: 'anthropic/sonnet' });
    const historyRead = vi.spyOn(client, 'sessionMessages').mockClear();
    const events: Array<{ kind: string; phase?: string; trigger?: string }> = [];
    runtime.subscribeRuntimeEvents(event => events.push(event));
    await runtime.compactContext({ compactionId: 'late-idle', trigger: 'idle' });
    await runtime.handleProviderEvent({ type: 'session.status', properties: {
      sessionID: 'provider-session-1', status: { type: 'busy' },
    } });
    await runtime.handleProviderEvent({ type: 'message.updated', properties: { info: {
      id: 'late-idle-summary', sessionID: 'provider-session-1', role: 'assistant', summary: true,
    } } });
    await runtime.handleProviderEvent({ type: 'session.idle', properties: { sessionID: 'provider-session-1' } });
    expect(events.filter(event => event.kind === 'context-compaction')).toMatchObject([
      { phase: 'started', trigger: 'idle' }, { phase: 'completed', trigger: 'idle' },
    ]);
    expect(events.some(event => event.kind === 'turn-start' || event.kind === 'turn-complete')).toBe(false);
    expect(historyRead).not.toHaveBeenCalled();
    await runtime.compactContext({ compactionId: 'manual-after-idle', trigger: 'manual' });
    expect(client.sessionSummarize).toHaveBeenCalledTimes(2);
    expect(events.filter(event => event.kind === 'context-compaction')).toMatchObject([
      { phase: 'started', trigger: 'idle' }, { phase: 'completed', trigger: 'idle' },
      { phase: 'started', trigger: 'manual' }, { phase: 'completed', trigger: 'manual' },
    ]);
    runtime.beginTurnLifecycle('foreground-after-idle');
    expect(events.filter(event => event.kind === 'turn-start')).toMatchObject([{ turnId: 'foreground-after-idle' }]);
    await runtime.resetOrDisposeRuntime();
  });
  it('captures settled V2 compaction accounting from native history before the lifecycle early return', async () => {
    const client = createClient();
    const runtime = await createRuntime({ client, dialect: 'v2', askQuestions: vi.fn(async () => ({ status: 'cancelled' as const })) });
    const events: unknown[] = [];
    const dispose = runtime.subscribeRuntimeEvents((event) => events.push(event));
    vi.mocked(client.sessionMessages).mockResolvedValue(normalizeOpenCodeV2Messages([{ id: 'v2-paid', type: 'compaction',
      status: 'completed', model: { providerID: 'anthropic', id: 'sonnet' }, time: { created: 100, completed: 200 },
      cost: 0.2, tokens: { input: 10, output: 5, reasoning: 2, cache: { read: 3, write: 4 } } }], 'provider-session-1'));
    await runtime.handleProviderEvent({ type: 'session.next.compaction.ended', properties: { sessionID: 'provider-session-1', messageID: 'v2-paid' } });
    expect(events.filter((value) => value && typeof value === 'object' && Reflect.get(value, 'kind') === 'usage-observed'))
      .toMatchObject([{ accounting: { nativeSessionId: 'provider-session-1', inferenceId: 'v2-paid', outputIncludesReasoning: false, historyComplete: false },
        tokens: { total: null, output: 5, reasoning: 2 }, cost: { estimatedUsd: 0.2 } }]);
    dispose(); await runtime.resetOrDisposeRuntime();
  });
  it('publishes paid compaction accounting before transcript suppression without step duplication', async () => {
    const runtime = await createRuntime({ client: createClient(), askQuestions: vi.fn(async () => ({ status: 'cancelled' as const })) });
    const events: unknown[] = [];
    const dispose = runtime.subscribeRuntimeEvents((event) => events.push(event));
    const event = { type: 'message.updated', properties: { info: { id: 'paid-compaction', sessionID: 'provider-session-1',
      role: 'assistant', summary: true, modelID: 'sonnet', cost: 0.2, time: { created: 100, completed: 200 },
      tokens: { input: 10, output: 5, reasoning: 2, cache: { read: 3, write: 4 } } } } };
    await runtime.handleProviderEvent(event);
    await runtime.handleProviderEvent(event);
    expect(events.filter((value) => value && typeof value === 'object' && Reflect.get(value, 'kind') === 'usage-observed'))
      .toMatchObject([{ accounting: { nativeSessionId: 'provider-session-1', inferenceId: 'paid-compaction', historyComplete: false }, tokens: { total: null }, cost: { estimatedUsd: 0.2 } }]);
    dispose(); await runtime.resetOrDisposeRuntime();
  });
  it('translates a provider question through the host owner and replies exactly once', async () => {
    const client = createClient();
    const askQuestions = vi.fn(async (request) => ({
      requestId: 'questions-1',
      kind: 'questions' as const,
      status: 'answered' as const,
      answers: {
        [request.questions[0].id]: {
          kind: 'singleChoice' as const,
          answer: { kind: 'choice' as const, choiceId: request.questions[0].choices![1].id },
        },
      },
    }));
    const runtime = await createRuntime({ client, askQuestions });

    await runtime.handleProviderEvent({
      type: 'question.asked',
      properties: {
        id: 'question-1',
        sessionID: 'provider-session-1',
        questions: [{
          header: 'Deploy',
          question: 'Choose the target',
          options: [{ label: 'Preview' }, { label: 'Production' }],
        }],
      },
    });

    expect(askQuestions).toHaveBeenCalledTimes(1);
    expect(askQuestions.mock.calls[0]?.[0]).not.toHaveProperty('title');
    expect(client.questionReply).toHaveBeenCalledTimes(1);
    expect(client.questionReply).toHaveBeenCalledWith({
      sessionId: 'provider-session-1',
      requestId: 'question-1',
      answers: [['Production']],
    });
    expect(client.questionReject).not.toHaveBeenCalled();
  });

  it('distinguishes an unavailable Question presenter from an explicit dismissal', async () => {
    const client = createClient();
    const askQuestions: OpenCodeRuntimeContext['ui']['askQuestions'] = vi.fn(async () => ({
      requestId: 'host-question',
      kind: 'questions' as const,
      status: 'unavailable' as const,
    }));
    const runtime = await createRuntime({ client, askQuestions });
    const events: OpenCodeRuntimeEvent[] = [];
    const stop = runtime.subscribeRuntimeEvents(event => events.push(event));
    try {
      runtime.beginTurnLifecycle('question-turn');
      // Reconstruct the native request from the Plain replay's persisted two-choice tool part.
      await runtime.handleProviderEvent({
        type: 'question.asked',
        properties: {
          id: 'que_f2',
          sessionID: 'provider-session-1',
          questions: [{ header: 'Label', question: 'Choose a label', options: [
            { label: 'Amber' }, { label: 'Azure' },
          ] }],
        },
      });

      expect(client.questionReject).not.toHaveBeenCalled();
      expect(client.questionReply).not.toHaveBeenCalled();
      expect(client.sessionAbort).toHaveBeenCalledWith({ sessionId: 'provider-session-1' });
      expect(events).toContainEqual(expect.objectContaining({
        kind: 'turn-failed', turnId: 'question-turn', issue: expect.objectContaining({ code: 'opencode_question_unavailable' }),
      }));
    } finally {
      stop();
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('sends a native rejection when the person dismisses the Question', async () => {
    const client = createClient();
    const runtime = await createRuntime({ client, askQuestions: async () => ({
      requestId: 'host-question', kind: 'questions', status: 'userCancelled',
    }) });
    try {
      runtime.beginTurnLifecycle('dismissed-question-turn');
      await runtime.handleProviderEvent({ type: 'question.asked', properties: {
        id: 'dismissed-question', sessionID: 'provider-session-1',
        questions: [{ header: 'Label', question: 'Choose a label', options: [{ label: 'Amber' }, { label: 'Azure' }] }],
      } });
      expect(client.questionReject).toHaveBeenCalledExactlyOnceWith({
        sessionId: 'provider-session-1', requestId: 'dismissed-question',
      });
      expect(client.sessionAbort).not.toHaveBeenCalled();
    } finally {
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('settles an unavailable root Question recovered from inventory outside a Happier turn', async () => {
    const client = createClient();
    const askQuestions: OpenCodeRuntimeContext['ui']['askQuestions'] = vi.fn(async () => ({
      requestId: 'host-question', kind: 'questions' as const, status: 'unavailable' as const,
    }));
    const runtime = await createRuntime({ client, askQuestions });
    const events: OpenCodeRuntimeEvent[] = [];
    const stop = runtime.subscribeRuntimeEvents(event => events.push(event));
    try {
      vi.mocked(client.questionList).mockResolvedValueOnce([{
        id: 'recovered-question', sessionID: 'provider-session-1',
        questions: [{ header: 'Label', question: 'Choose a label', options: [{ label: 'Amber' }, { label: 'Azure' }] }],
      }]);
      await runtime.handleProviderEvent({ type: 'server.connected', properties: {} });

      expect(askQuestions).toHaveBeenCalledTimes(1);
      expect(client.sessionAbort).toHaveBeenCalledExactlyOnceWith({ sessionId: 'provider-session-1' });
      expect(client.questionReject).not.toHaveBeenCalled();
      expect(events.some(event => event.kind === 'turn-failed')).toBe(false);
    } finally {
      stop();
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('settles an unavailable child Question on the child without failing the parent turn', async () => {
    const client = createClient();
    const runtime = await createRuntime({ client, askQuestions: async () => ({
      requestId: 'host-question', kind: 'questions', status: 'unavailable',
    }) });
    const events: OpenCodeRuntimeEvent[] = [];
    const stop = runtime.subscribeRuntimeEvents(event => events.push(event));
    try {
      runtime.beginTurnLifecycle('parent-turn');
      await runtime.handleProviderEvent({ type: 'session.created', properties: {
        info: { id: 'native-child', parentID: 'provider-session-1' },
      } });
      await runtime.handleProviderEvent({ type: 'question.asked', properties: {
        id: 'child-question', sessionID: 'native-child',
        questions: [{ header: 'Label', question: 'Choose a label', options: [{ label: 'Amber' }, { label: 'Azure' }] }],
      } });

      expect(client.sessionAbort).toHaveBeenCalledExactlyOnceWith({ sessionId: 'native-child' });
      expect(client.questionReject).not.toHaveBeenCalled();
      expect(events.some(event => event.kind === 'turn-failed')).toBe(false);
    } finally {
      stop();
      await runtime.resetOrDisposeRuntime();
    }
  });

  it.each(['delta-first', 'snapshot-first'] as const)('publishes the text of one finished native part once (%s)', async (order) => {
    const client = createClient();
    const runtime = await createRuntime({ client, askQuestions: vi.fn() });
    const native = createOpenCodeSessionRuntime({
      operations: runtime,
      request: { kind: 'create', sessionId: 'happier-session-1', cwd: '/repo' },
      disposeOperations: () => runtime.resetOrDisposeRuntime(),
      runtimeCapabilities: {
        sessionCapabilities: AGENT_DEFINITION.core.sessionCapabilities,
        tools: { delivery: 'native_mcp', support: 'supported' },
      },
    });
    const deltas: string[] = [];
    const watcher = native.watch(event => {
      if (event.kind === 'message-delta' && event.channel === 'assistant') deltas.push(event.text);
    });
    try {
      runtime.beginTurnLifecycle('text-turn');
      const sessionId = 'provider-session-1';
      const messageId = 'msg_27dee0112001cAF4Y1sGcpnvbD';
      const partId = 'prt_27dee0569001p1nNopgAPAd0xe';
      const text = 'PC1214-F2-PLAIN-REPLY1';
      await runtime.handleProviderEvent({ type: 'message.updated', properties: {
        info: { id: messageId, sessionID: sessionId, role: 'assistant' },
      } });
      // The persisted text part supplies the final content. Exercise both frame orders
      // because the original SSE arrival order was unavailable.
      const snapshot = { type: 'message.part.updated', properties: { part: {
        id: partId, messageID: messageId, sessionID: sessionId, type: 'text', text,
        time: { start: 100, end: 200 },
      } } };
      const delta = { type: 'message.part.delta', properties: {
        partID: partId, messageID: messageId, sessionID: sessionId, field: 'text', delta: text.slice(0, 7),
      } };
      await runtime.handleProviderEvent({ type: 'message.part.updated', properties: { part: {
        ...snapshot.properties.part, text: '', time: { start: 100 },
      } } });
      for (const event of order === 'delta-first' ? [delta, snapshot] : [snapshot, delta]) {
        await runtime.handleProviderEvent(event);
      }

      expect(deltas.join('')).toBe(text);
      expect(deltas).toEqual(order === 'delta-first' ? [text.slice(0, 7), text.slice(7)] : [text]);
    } finally {
      watcher.dispose();
      await native.dispose();
    }
  });

  it.each(['answered', 'unavailable'] as const)('discards a late Question result after turn cancellation (%s)', async (status) => {
    const client = createClient();
    let resolveQuestion!: (value: Awaited<ReturnType<OpenCodeRuntimeContext['ui']['askQuestions']>>) => void;
    const askQuestions: OpenCodeRuntimeContext['ui']['askQuestions'] = vi.fn(() => new Promise((resolve) => {
      resolveQuestion = resolve;
    }));
    const runtime = await createRuntime({ client, askQuestions });
    runtime.beginTurnLifecycle('test-turn');
    const providerQuestion = runtime.handleProviderEvent({
      type: 'question.asked',
      properties: {
        id: 'question-late',
        sessionID: 'provider-session-1',
        questions: [{ header: 'Name', question: 'Name?', options: [] }],
      },
    });
    await Promise.resolve();

    await runtime.cancelTurn();
    const question = { requestId: 'questions-late', kind: 'questions' as const };
    resolveQuestion(status === 'answered'
      ? { ...question, status, answers: { 'question-late:0': { kind: 'text', value: 'late' } } }
      : { ...question, status });
    await providerQuestion;

    expect(client.questionReply).not.toHaveBeenCalled();
    expect(client.questionReject).not.toHaveBeenCalled();
    expect(client.sessionAbort).toHaveBeenCalledExactlyOnceWith({ sessionId: 'provider-session-1' });
    await runtime.resetOrDisposeRuntime();
  });

  it('preserves the active turn and publishes no cancellation when provider abort fails', async () => {
    const client = createClient();
    const runtime = await createRuntime({ client, askQuestions: vi.fn() });
    const events: Array<{ kind: string }> = [];
    runtime.subscribeRuntimeEvents((event) => events.push(event));
    runtime.beginTurnLifecycle('turn-cancel-retry');
    vi.mocked(client.sessionAbort).mockRejectedValueOnce(new Error('abort unavailable'));

    await expect(runtime.cancelTurn()).rejects.toThrow('abort unavailable');
    expect(events.filter((event) => event.kind === 'turn-cancelled')).toHaveLength(0);

    await expect(runtime.cancelTurn()).resolves.toBeUndefined();
    expect(client.sessionAbort).toHaveBeenCalledTimes(2);
    expect(events.filter((event) => event.kind === 'turn-cancelled')).toHaveLength(1);
  });

  it('publishes strict manual compaction start and completion around provider summarize', async () => {
    const client = createClient();
    const runtime = await createRuntime({
      client,
      askQuestions: vi.fn(),
    });
    await runtime.updateSessionRuntimeConfig({ modelId: 'anthropic/sonnet' });
    const events: Array<{ kind: string; phase?: string }> = [];
    const unsubscribe = runtime.subscribeRuntimeEvents((event) => events.push(event));

    await runtime.compactContext({ compactionId: 'compact-1', trigger: 'manual' });

    expect(client.sessionSummarize).toHaveBeenCalledWith({
      sessionId: 'provider-session-1',
      model: { providerID: 'anthropic', modelID: 'sonnet' },
      auto: false,
    });
    expect(events.filter((event) => event.kind === 'context-compaction')).toEqual([
      expect.objectContaining({ phase: 'started' }),
      expect.objectContaining({ phase: 'completed' }),
    ]);
    unsubscribe();
  });

  it('keeps released V2 compaction open until the provider terminal event', async () => {
    const client = createClient();
    const runtime = await createRuntime({ client, askQuestions: vi.fn(), dialect: 'v2' });
    await runtime.updateSessionRuntimeConfig({ modelId: 'anthropic/sonnet' });
    const events: Array<{ kind: string; phase?: string; compactionId?: string }> = [];
    runtime.subscribeRuntimeEvents((event) => events.push(event));

    await runtime.compactContext({ compactionId: 'compact-v2', trigger: 'manual' });
    expect(events.filter((event) => event.kind === 'context-compaction')).toEqual([
      expect.objectContaining({ phase: 'started', compactionId: 'compact-v2' }),
    ]);

    await runtime.handleProviderEvent({
      type: 'session.next.compaction.ended',
      properties: { sessionID: 'provider-session-1' },
    });
    expect(events.filter((event) => event.kind === 'context-compaction')).toEqual([
      expect.objectContaining({ phase: 'started', compactionId: 'compact-v2' }),
      expect.objectContaining({ phase: 'completed', compactionId: 'compact-v2' }),
    ]);
  });

  it('uses the provider-configured default model for compaction in a default-model session', async () => {
    const client = createClient();
    vi.mocked(client.globalConfigGet).mockResolvedValueOnce({
      model: 'anthropic/sonnet',
    });
    const runtime = await createRuntime({
      client,
      askQuestions: vi.fn(),
    });

    await expect(runtime.compactContext({
      compactionId: 'compact-default-model', trigger: 'manual',
    })).resolves.toBeUndefined();

    expect(client.sessionSummarize).toHaveBeenCalledWith({
      sessionId: 'provider-session-1',
      model: { providerID: 'anthropic', modelID: 'sonnet' },
      auto: false,
    });
  });

  it('compacts with the model a default-model Session runs when the server names no default', async () => {
    const client = createClient();
    // A V2 server has no route for its configured default.
    vi.mocked(client.globalConfigGet).mockRejectedValue(new Error('unsupported'));
    const runtime = await createRuntime({ client, askQuestions: vi.fn(), dialect: 'v2' });
    await runtime.handleProviderEvent({ type: 'message.updated', properties: { info: {
      id: 'assistant-1', role: 'assistant', sessionID: 'provider-session-1', providerID: 'anthropic', modelID: 'haiku',
    } } });

    await runtime.compactContext({ compactionId: 'compact-running-model', trigger: 'manual' });

    expect(client.sessionSummarize).toHaveBeenCalledWith({
      sessionId: 'provider-session-1',
      model: { providerID: 'anthropic', modelID: 'haiku' },
      auto: false,
    });
  });

  it('projects provider summary evidence as one automatic compaction lifecycle', async () => {
    const client = createClient();
    const runtime = await createRuntime({
      client,
      askQuestions: vi.fn(),
    });
    const events: Array<{ kind: string; phase?: string; trigger?: string }> = [];
    runtime.subscribeRuntimeEvents((event) => events.push(event));
    const providerEvent = {
      type: 'message.updated',
      properties: {
        info: {
          id: 'provider-summary-1',
          sessionID: 'provider-session-1',
          role: 'assistant',
          summary: true,
        },
      },
    };

    await runtime.handleProviderEvent(providerEvent);
    await runtime.handleProviderEvent(providerEvent);

    expect(events.filter((event) => event.kind === 'context-compaction')).toEqual([
      expect.objectContaining({ phase: 'started', trigger: 'automatic' }),
      expect.objectContaining({ phase: 'completed', trigger: 'automatic' }),
    ]);
  });

  it('projects V2 automatic compaction lifecycle with the provider messageID', async () => {
    const client = createClient();
    const runtime = await createRuntime({ client, askQuestions: vi.fn() });
    const events: Array<{ kind: string; phase?: string; compactionId?: string; trigger?: string }> = [];
    runtime.subscribeRuntimeEvents((event) => events.push(event));

    await runtime.handleProviderEvent({
      type: 'session.next.compaction.started',
      properties: {
        sessionID: 'provider-session-1',
        messageID: 'msg_compaction_v2',
        reason: 'auto',
      },
    });
    await runtime.handleProviderEvent({
      type: 'session.next.compaction.ended',
      properties: {
        sessionID: 'provider-session-1',
        messageID: 'msg_compaction_v2',
        reason: 'auto',
        text: '',
        recent: '',
      },
    });

    expect(events.filter((event) => event.kind === 'context-compaction')).toEqual([
      expect.objectContaining({ phase: 'started', trigger: 'automatic', compactionId: 'msg_compaction_v2' }),
      expect.objectContaining({ phase: 'completed', trigger: 'automatic', compactionId: 'msg_compaction_v2' }),
    ]);
  });
});
