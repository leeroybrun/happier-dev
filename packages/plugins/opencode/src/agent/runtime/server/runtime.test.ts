import { inspect } from 'node:util';
import { openFiniteConversationFixture } from '../../../../../../plugin-sdk/src/testing/finiteConversationFixture.js';
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';

import {
  createAgentSessionRuntimeHarness,
  type AgentSessionRuntimeHarness,
} from '@happier-dev/plugin-sdk/testing';
import type { AgentRuntimeContext, AgentSessionModelsSource } from '@happier-dev/plugin-sdk/agents/runtime';
import { AgentSessionRuntimeEventSchema, type AgentSessionRuntimeEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import { AgentExecutionRunEventSchema, type AgentExecutionRunConversationEventV1, type AgentExecutionRunEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import type { ManagedServiceSnapshot } from '@happier-dev/plugin-sdk/managed-services';
import type { ConnectedAccountBindingSummary, ConnectedAccountsService } from '@happier-dev/plugin-sdk/connected-accounts';
import { PluginError } from '@happier-dev/plugin-sdk';
import { isAsyncSubAgentLaunchToolResult } from '@happier-dev/protocol/tools/v2/subAgentFamilies';
import { CLAUDE_SUBSCRIPTION_MATERIALIZATION_CONTRACT_V1 } from '@happier-dev/plugin-sdk/connected-accounts';
import { prepareOpenCodeQualifiedConnectedAccounts } from '../../auth/services/qualifiedPurposeLaunch.js';
import { buildOpenCodeRequestAuthMarker } from '../../auth/services/requestAuth/source.js';

import type { OpenCodeRuntimeTurnOperations } from './operations.js';
import type { OpenCodeRuntimeEvent } from './runtimeEvents.js';
import { createOpenCodeSessionRuntime } from './sessionRuntime.js';
import { createOpenCodeExecutionRunConversation } from './executionRunRuntime.js';
import { createOpenCodeServerRuntime } from './runtime.js';
import { createOpenCodeServerClient, type OpenCodeServerClient } from './openCodeServerClient.js';
import recordedNativeHistory from './opencode119.httpHistory.fixture.json';
import { normalizeOpenCodeV2Event } from './openCodeV2EventAdapter.js';
import { normalizeOpenCodeV2Messages } from './openCodeV2Wire.js';
import { OpenCodeSseHttpError } from './openCodeSse.js';
import { asRecord } from './openCodeParsing.js';
import { OpenCodeServerHttpError } from './openCodeServerClient.js';
import { OpenCodeServerUnsupportedOperationError } from './openCodeServerClient.js';
import { createOpenCodeRuntimeContext, type OpenCodeRuntimeContext } from './runtimeContext.js';
import { ProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/handler';
import { ServerBoundPermissionRpcHandlerManager } from '@/agent/permissions/testkit/serverBoundPermissionRpcHandlerManager';
import { createMutableApiSessionClientFixture } from '@/testkit/backends/sessionFixtures';
import type { ApiSessionClient } from '@/api/session/sessionClient';
import { createNativeAgentSessionServices } from '@/agent/runtime/registry/engineRegistry/nativeAgentSessionInteractions';
import { createSessionTurnLifecycle } from '@/agent/runtime/session/turn/lifecycle';
import { createRuntimeFailureTranscriptProjector } from '@/agent/runtime/session/transcripts/runtimeFailureTranscript';
import { projectRuntimeIssueForServer } from '@/api/session/client/transport/mutations/projectRuntimeIssueForServer';
import { SessionTurnMutationV1Schema } from '@happier-dev/protocol/sessions/turns/sessionTurnMutationV1';
import { SessionRuntimeIssueV1Schema, type SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { readAssistantTurnFailure, resultFromAssistantTurnOutcome } from '@happier-dev/session-core/transcript';
import { formatPermissionRequestSummary } from '@happier-dev/protocol/activity/agentRequestSummary';
import type { InteractionTransientApprovalAuthorRequestV1 } from '@happier-dev/plugin-sdk/interactions';

const readyMcpRegistration = Promise.resolve({
  requiredHappier: { status: 'ready' as const },
  registeredServers: [] as const,
});
const emptyMcpProjection = {
  registrations: [] as const,
  requiredHappierServerName: null,
  requiredHappierConfigurationPresent: false,
} as const;

function managedServiceSnapshot(
  overrides: Partial<ManagedServiceSnapshot> = {},
): ManagedServiceSnapshot {
  return {
    id: 'opencode-server',
    state: 'healthy',
    mode: 'spawn',
    baseUrl: 'http://127.0.0.1:49196',
    startedAtMs: 1000,
    lastHealthyAtMs: 1200,
    diagnostics: [],
    diagnosticsTruncated: false,
    ...overrides,
  };
}

type RuntimeWithProviderEvents = ReturnType<typeof createOpenCodeServerRuntime> & Readonly<{
  handleProviderEvent(event: unknown): Promise<void>;
}>;

type TestOpenCodeClient = OpenCodeServerClient & Readonly<{
  sessionPromptImplementation: Mock<OpenCodeServerClient['sessionPromptAsync']>;
  sessionChildInventory: Mock<OpenCodeServerClient['sessionChildInventory']>;
  suppressNextNativePromptPersistence(): void;
  emitProviderEvent(event: unknown, delivery?: Readonly<{ provenance: string; connectionGeneration: number }>): void;
  setMessages(messages: readonly unknown[]): void;
  globalConfigGet(): Promise<Readonly<Record<string, unknown>>>;
  permissionReply(input: Readonly<{
    requestId: string;
    reply: 'once' | 'reject';
    message?: string | null;
  }>): Promise<void>;
  subscribeGlobalEvents(input: Readonly<{
    signal: AbortSignal;
    onEvent: (event: unknown) => void;
  }>): Promise<void>;
}>;

const activeHarnesses: AgentSessionRuntimeHarness[] = [];
const runtimeEventsByHarness = new WeakMap<AgentSessionRuntimeHarness, OpenCodeRuntimeEvent[]>();

afterEach(() => {
  for (const harness of activeHarnesses) {
    harness.dispose();
  }
  activeHarnesses.length = 0;
  vi.useRealTimers();
});

function createContextFixture(options?: Readonly<{
  onPermissionDecision?: (
    request: unknown,
  ) => Promise<Readonly<{ decision: string; rationale?: string }>>;
  onSessionStateFieldWrite?: (request: unknown) => Promise<void>;
  onSubagentObservation?: (request: unknown) => Promise<unknown>;
}>) {
  const harness = createAgentSessionRuntimeHarness();
  activeHarnesses.push(harness);
  const runtimeEvents: OpenCodeRuntimeEvent[] = [];
  runtimeEventsByHarness.set(harness, runtimeEvents);
  const metadataWrites: unknown[] = [];
  const stateFieldWrites: unknown[] = [];
  const transcriptAppends: unknown[] = [];
  const logs: Array<Readonly<{
    level: 'debug' | 'info' | 'warn' | 'error';
    message: string;
    fields?: Readonly<Record<string, unknown>>;
  }>> = [];
  const sessionStorage = new Map<string, unknown>();
  const abortController = new AbortController();
  const recordLog = (
    level: 'debug' | 'info' | 'warn' | 'error',
    message: string,
    fields?: Readonly<Record<string, unknown>>,
  ) => {
    logs.push({ level, message, ...(fields ? { fields } : {}) });
  };
  const ctx: OpenCodeRuntimeContext = {
    exec: {
      systemTools: {
        resolve: async () => ({ executablePath: '/usr/local/bin/opencode' }),
      },
    },
    logger: {
      debug: (message, fields) => recordLog('debug', message, fields),
      info: (message, fields) => recordLog('info', message, fields),
      warn: (message, fields) => recordLog('warn', message, fields),
      error: (message, fields) => recordLog('error', message, fields),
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
        throw new Error('managed server is outside the OpenCode runtime fixture');
      }),
    },
    ui: {
      askQuestions: vi.fn(async () => ({
        requestId: 'question-cancelled',
        kind: 'questions' as const,
        status: 'userCancelled' as const,
      })),
    },
    sessions: {
      current: {
        subagents: {
          observe: vi.fn(async (request) => (
            await options?.onSubagentObservation?.(request) ?? request
          )),
        },
        permissions: {
          requestDecision: async (request) => {
            const result = await options?.onPermissionDecision?.(request)
              ?? { decision: 'approved' as const };
            if (result.decision === 'approved') {
              return { status: 'approved' as const, persistence: 'once' as const };
            }
            if (result.decision === 'userCancelled') return { status: 'userCancelled' as const };
            return {
              status: 'declined' as const,
              ...(result.rationale ? { rationale: result.rationale } : {}),
            };
          },
        },
      },
      async writeStateField(request) {
        stateFieldWrites.push(request);
        await options?.onSessionStateFieldWrite?.(request);
      },
    },
    storage: {
      daemonSession: {
        get: async (key) => sessionStorage.get(key),
        set: async (key, value) => {
          sessionStorage.set(key, value);
        },
      },
    },
    experimental: { telemetry: { emit: vi.fn() } },
  };

  return {
    ctx,
    harness,
    runtimeEvents,
    metadataWrites,
    stateFieldWrites,
    logs,
    transcriptAppends,
  };
}

function createClientFixture(): TestOpenCodeClient {
  let messages: readonly unknown[] = [];
  let providerEventHandler: ((
    event: unknown,
    delivery?: Readonly<{ provenance: string; connectionGeneration: number }>,
  ) => void) | null = null;
  let nativePromptSequence = 0;
  let suppressNextNativePromptPersistence = false;
  const sessionPromptImplementation = vi.fn<OpenCodeServerClient['sessionPromptAsync']>(
    async () => undefined,
  );
  return {
    sessionPromptImplementation,
    sessionCommand: vi.fn<OpenCodeServerClient['sessionCommand']>(async () => undefined),
    appCommands: vi.fn<OpenCodeServerClient['appCommands']>(async () => []),
    suppressNextNativePromptPersistence() {
      suppressNextNativePromptPersistence = true;
    },
    emitProviderEvent(event, delivery = { provenance: 'accepted-live', connectionGeneration: 1 }) {
      providerEventHandler?.(event, delivery);
    },
    setMessages(nextMessages) {
      messages = nextMessages;
    },
    sessionCreate: vi.fn(async () => ({ id: 'ses-1' })),
    sessionUpdatePermissions: vi.fn(async () => undefined),
    sessionSetAgent: vi.fn(async () => undefined),
    sessionSetInstructions: vi.fn(async () => undefined),
    sessionReadSelection: vi.fn(async () => ({ agent: null, model: null })),
    agentsList: vi.fn(async () => []),
    sessionSetModel: vi.fn(async () => undefined),
    sessionFork: vi.fn(async () => ({ id: 'ses-forked' })),
    sessionPromptAsync: vi.fn(async (input) => {
      nativePromptSequence += 1;
      const messageId = `msg_${nativePromptSequence.toString(16).padStart(12, '0')}00000000000000`;
      const response = await sessionPromptImplementation({
        ...input,
        messageId,
      });
      if (suppressNextNativePromptPersistence) {
        suppressNextNativePromptPersistence = false;
        return response;
      }
      const alreadyPersisted = messages.some((message) => {
        if (!message || typeof message !== 'object' || Array.isArray(message)) return false;
        const info = 'info' in message ? message.info : null;
        return Boolean(
          info
          && typeof info === 'object'
          && !Array.isArray(info)
          && 'id' in info
          && info.id === messageId,
        );
      });
      if (!alreadyPersisted) {
        messages = [
          ...messages,
          {
            info: {
              id: messageId,
              role: 'user',
              sessionID: input.sessionId,
              time: { created: Date.now() },
            },
            parts: input.parts ?? [{
              id: `part-native-user-${nativePromptSequence}`,
              type: 'text',
              text: input.text,
            }],
          },
        ];
      }
      return response;
    }),
    sessionAbort: vi.fn(async () => undefined),
    sessionSummarize: vi.fn(async () => undefined),
    sessionStatus: vi.fn(async () => ({ type: 'idle' })),
    sessionChildInventory: vi.fn(async () => null),
    sessionMessages: vi.fn(async () => messages),
    sessionMessage: vi.fn(async ({ messageId }: { messageId: string }) =>
      messages.find(message => asRecord(asRecord(message)?.info)?.id === messageId)),
    sessionTodo: vi.fn(async () => [
      { id: 'todo-1', content: 'Ship OpenCode runtime', status: 'in_progress', priority: 'high' },
    ]),
    permissionList: vi.fn(async () => []),
    questionList: vi.fn(async () => []),
    permissionReply: vi.fn(async () => undefined),
    questionReply: vi.fn(async () => undefined),
    questionReject: vi.fn(async () => undefined),
    appSkills: vi.fn(async () => []),
    globalConfigGet: vi.fn(async () => ({})),
    subscribeGlobalEvents: vi.fn(async ({ onEvent }) => {
      providerEventHandler = onEvent;
    }),
    providersList: vi.fn(async () => []),
  } satisfies TestOpenCodeClient;
}

async function createStartedRuntime(params?: Readonly<{
  client?: TestOpenCodeClient;
  ctx?: OpenCodeRuntimeContext;
  env?: Readonly<Record<string, string>>;
  harness?: AgentSessionRuntimeHarness;
  executionRunId?: string;
  permissionMode?: 'safe-yolo' | 'read-only';
  dialect?: 'v1' | 'v2';
  toolPolicy?: Parameters<typeof createOpenCodeServerRuntime>[0]['toolPolicy'];
  readManagedServiceSnapshot?: () => ManagedServiceSnapshot | null;
  mcpRegistration?: Promise<Readonly<{
    requiredHappier: Readonly<
      | { status: 'ready' }
      | { status: 'failed'; error: unknown }
      | { status: 'unsupported'; reason: string }
    >;
    registeredServers: readonly Readonly<{ directory: string; name: string }>[];
  }>>;
}>): Promise<RuntimeWithProviderEvents> {
  const runtimeParams = {
    ctx: params?.ctx ?? createContextFixture().ctx,
    directory: '/repo',
    ...(params?.executionRunId ? { executionRunId: params.executionRunId } : { happierSessionId: 'happy-session-1' }),
    ...(params?.dialect ? { dialect: params.dialect } : {}),
    ...(params?.toolPolicy ? { toolPolicy: params.toolPolicy } : {}),
    baseUrl: 'http://127.0.0.1:49196',
    client: params?.client ?? createClientFixture(),
    env: params?.env,
    permissionMode: params?.permissionMode,
    readManagedServiceSnapshot: params?.readManagedServiceSnapshot,
    mcpRegistration: params?.mcpRegistration ?? readyMcpRegistration,
    mcpProjection: emptyMcpProjection,
  };
  const runtime = createOpenCodeServerRuntime(runtimeParams) as RuntimeWithProviderEvents;
  const runtimeEvents = params?.harness
    ? runtimeEventsByHarness.get(params.harness)
    : undefined;
  if (runtimeEvents) {
    runtime.subscribeRuntimeEvents((event) => {
      runtimeEvents.push(event);
    });
  }
  await runtime.openSession({ kind: 'create' });
  return runtime;
}

function createNativeSessionRuntimeForTest(operations: OpenCodeRuntimeTurnOperations) {
  return createOpenCodeSessionRuntime({
    operations,
    request: {
      kind: 'create',
      sessionId: 'happy-session-1',
      cwd: '/repo',
    },
    disposeOperations: async () => {
      await operations.resetOrDisposeRuntime();
    },
  });
}

it.each([['session', 'cancel'], ['executionRun', 'cancel'], ['session', 'configure'], ['session', 'compact']] as const)(
  'retains typed native %s %s control failures', async (kind, operation) => {
    const failureCause = { code: 'provider_endpoint_unavailable', phase: 'turn_start',
      failureReason: 'permission_denied', httpStatus: 503 } as const;
    const failure = Object.assign(new Error('Native control refused'), { failureCause: {
      ...failureCause, providerErrorMessage: 'PRIVATE_CONTROL_CAUSE',
    } });
    const client = createClientFixture();
    client.globalConfigGet = async () => ({ model: 'anthropic/sonnet' });
    client.providersList = async () => [{ id: 'anthropic', models: { sonnet: {
      id: 'sonnet', status: 'active', capabilities: { input: ['text'], tools: true },
    } } }];
    const operations = await createStartedRuntime({ client,
      ...(kind === 'executionRun' ? { executionRunId: 'control-cause-run' } : {}) });
    const session = kind === 'session' ? createNativeSessionRuntimeForTest(operations) : null;
    const runtime = session ?? createOpenCodeExecutionRunConversation({ operations, executionRunId: 'control-cause-run',
      disposeOperations: () => operations.resetOrDisposeRuntime() });
    const originalAbort = client.sessionAbort;
    const events: unknown[] = [];
    const subscription = runtime.watch(event => events.push(event));
    try {
      let result: unknown;
      if (operation === 'cancel') {
        await runtime.send({ inputIds: ['control-input'], input: { text: 'hello' },
          delivery: { kind: 'newTurn', turnId: 'control-turn' } });
        client.sessionAbort = async () => { throw failure; };
        result = await runtime.cancel?.({ turnId: 'control-turn', reason: 'user' });
      } else if (operation === 'configure') {
        client.sessionSetModel = async () => { throw failure; };
        result = await session?.updateConfiguration?.({ mode: { value: null, updatedAtMs: 1 },
          model: { value: 'anthropic/sonnet', updatedAtMs: 1 }, permissionIntent: { value: null, updatedAtMs: 1 }, options: {} });
      } else {
        client.sessionSummarize = async () => { throw failure; };
        result = await session?.compact?.({ compactionId: 'control-compact', trigger: 'manual' });
      }
      if (operation === 'compact') expect(events).toContainEqual(expect.objectContaining({
        kind: 'context-compaction', phase: 'failed', diagnostic: expect.objectContaining({
          details: expect.objectContaining({ failureCause }),
        }),
      }));
      expect(result).toMatchObject({ status: operation === 'configure' ? 'rejected' : 'unavailable',
        diagnostic: { details: { failureCause } } });
      expect(JSON.stringify(result)).not.toContain('PRIVATE_CONTROL_CAUSE');
    } finally { subscription.dispose(); client.sessionAbort = originalAbort; await runtime.dispose(); }
  },
);

it.each([['session', 'session'], ['executionRun', 'session'], ['session', 'raw'], ['executionRun', 'raw']] as const)('retains typed native prompt failures through the %s adapter (%s cause)', async (kind, causeKind) => {
  const rawActionCause = { phase: 'agent.turn', errorClass: 'TypeError', errorCode: 'ECONNRESET', httpStatus: null } as const;
  const failureCause = causeKind === 'raw'
    ? { phase: 'turn_start', failureReason: 'unknown', providerErrorCode: 'ECONNRESET', actionCause: rawActionCause } as const
    : { code: 'provider_endpoint_unavailable', phase: 'turn_start', failureReason: 'permission_denied', httpStatus: 503 } as const;
  const client = createClientFixture();
  client.sessionPromptImplementation.mockRejectedValueOnce(causeKind === 'raw' ? new TypeError('Native prompt refused', { cause: Object.assign(new Error('Native peer reset'), { code: 'ECONNRESET' }) }) : Object.assign(new Error('Native prompt refused'), { failureCause: { ...failureCause, providerErrorMessage: 'PRIVATE_CAUSE_SENTINEL' } }));
  const operations = await createStartedRuntime({ client, ...(kind === 'executionRun' ? { executionRunId: 'typed-cause-run' } : {}) });
  const runtime = kind === 'session' ? createNativeSessionRuntimeForTest(operations)
    : createOpenCodeExecutionRunConversation({ operations, executionRunId: 'typed-cause-run', disposeOperations: () => operations.resetOrDisposeRuntime() });
  const events: unknown[] = [];
  const subscription = runtime.watch(event => events.push(event));
  try {
    await expect(runtime.send({ inputIds: ['typed-cause-input'], input: { text: 'hello' }, delivery: { kind: 'newTurn', turnId: 'typed-cause-turn' } })).resolves.toMatchObject(kind === 'session'
      ? { status: 'admitted' }
      : { status: 'rejected', diagnostic: { details: { failureCause } } });
    // The Run host fails the Run on this same event, so both keep the cause.
    expect(events).toContainEqual(expect.objectContaining({ kind: 'input-custody-unknown',
      issue: expect.objectContaining({ details: expect.objectContaining({ failureCause }) }) }));
    expect(JSON.stringify(events)).not.toContain('PRIVATE_CAUSE_SENTINEL');
  } finally { subscription.dispose(); await runtime.dispose(); }
});

it.each([
  ['OpenCode refuses', new OpenCodeServerHttpError({ message: 'Attachment exceeds the limit', operation: 'server_request', status: 400 }), false],
  ['is too large to leave this computer', new PluginError({ code: 'plugin_managed_service_request_too_large', message: 'too large' }), false],
  ['meets a server that is not ready', new OpenCodeServerHttpError({ message: 'Too many requests', operation: 'server_request', status: 429 }), true],
] as const)('sends the next message after one that %s', async (_case, failure, retryable) => {
  const client = createClientFixture();
  client.sessionPromptImplementation.mockRejectedValueOnce(failure);
  const runtime = createNativeSessionRuntimeForTest(await createStartedRuntime({ client }));
  const events: unknown[] = [];
  const subscription = runtime.watch(event => events.push(event));
  const send = (id: string) => runtime.send({ inputIds: [id], input: { text: id }, delivery: { kind: 'newTurn', turnId: `turn-${id}` } });
  try {
    await expect(send('refused')).resolves.toMatchObject({ status: 'rejected', retryable });
    expect(events).toContainEqual(expect.objectContaining({ kind: 'input-rejected', retryable }));
    expect(events).not.toContainEqual(expect.objectContaining({ kind: 'input-custody-unknown' }));
    await expect(send('next')).resolves.toMatchObject({ status: 'admitted' });
  } finally { subscription.dispose(); await runtime.dispose(); }
});

let testHostTurnSequence = 0;

function beginTestHostTurn(runtime: OpenCodeRuntimeTurnOperations): void {
  testHostTurnSequence += 1;
  runtime.beginTurnLifecycle(`test-host-turn-${testHostTurnSequence}`);
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function observePromisePending(promise: Promise<unknown>): Readonly<{ isPending(): boolean }> {
  let pending = true;
  void promise.then(
    () => {
      pending = false;
    },
    () => {
      pending = false;
    },
  );
  return {
    isPending: () => pending,
  };
}


describe('OpenCode catalog observation', () => {
  it.each([
    { providerId: 'example', modelId: 'image', model: { id: 'image', status: 'active', capabilities: { input: ['image'] } } },
    { providerId: 'anthropic', modelId: 'claude-2.0', model: { id: 'claude-2.0', status: 'active', capabilities: { input: ['text'] } } },
  ])('uses the same catalog eligibility when selecting $modelId at runtime', async ({ providerId, modelId, model }) => {
    const client = createClientFixture();
    client.providersList = async () => [{ id: providerId, models: { [modelId]: model } }];
    const operations = await createStartedRuntime({ client });
    try {
      await expect(operations.updateSessionRuntimeConfig({ modelId: `${providerId}/${modelId}` })).rejects.toThrow(/not selectable/i);
    } finally { await operations.resetOrDisposeRuntime(); }
  });

  it('publishes observed inventory separately from native assistant model readback', async () => {
    const client = createClientFixture();
    client.providersList = async () => [{ id: 'example', models: { text: { id: 'text', name: 'Text', capabilities: { input: ['text'], tools: false } } } }];
    const operations = await createStartedRuntime({ client });
    await operations.updateSessionRuntimeConfig({ modelId: 'example/text' });
    let source: AgentSessionModelsSource | null = null;
    const runtime = createOpenCodeSessionRuntime({
      operations,
      request: { kind: 'create', sessionId: 'model-facts', cwd: '/repo' },
      models: { bind(value) { source = value; return { dispose() {} }; } },
      disposeOperations: async () => { await operations.resetOrDisposeRuntime(); },
    });
    try {
      expect(source?.read()).toMatchObject({ models: [{ id: 'example/text', name: 'Text' }], currentModelId: null });
      expect(source?.read().observedAt).toBeGreaterThan(0);
      await runtime.send({ inputIds: ['facts'], input: { text: 'hello' }, delivery: { kind: 'newTurn', turnId: 'facts-turn' } });
      expect(source?.read().currentModelId).toBeNull();
      const providerUserMessage = (await client.sessionMessages({ sessionId: 'ses-1' }))[0];
      const parentID = (providerUserMessage as { info: { id: string } }).info.id;
      await operations.handleProviderEvent({ type: 'message.updated', properties: { info: {
        id: 'model-readback-answer', role: 'assistant', sessionID: 'ses-1', parentID,
        providerID: 'example', modelID: 'text', time: { created: Date.now() },
      } } });
      expect(source?.read()).toMatchObject({ currentModelId: 'example/text', models: [{ id: 'example/text', name: 'Text' }] });
    } finally { await runtime.dispose(); }
  });
});

describe('createOpenCodeServerRuntime', () => {
  it('retains typed native compaction event failures', async () => {
    const failureCause = { code: 'provider_endpoint_unavailable', phase: 'turn_start',
      failureReason: 'permission_denied', httpStatus: 503 } as const;
    const operations = createOpenCodeServerRuntime({ ctx: createContextFixture().ctx,
      directory: '/repo', happierSessionId: 'happy-session-1', client: createClientFixture(),
      dialect: 'v2', providerModelId: 'anthropic/sonnet',
      mcpRegistration: readyMcpRegistration, mcpProjection: emptyMcpProjection });
    await operations.openSession({ kind: 'create' });
    const runtime = createNativeSessionRuntimeForTest(operations);
    const events: AgentSessionRuntimeEvent[] = [];
    const subscription = runtime.watch(event => events.push(AgentSessionRuntimeEventSchema.parse(event)));
    try {
      expect(await runtime.compact({ compactionId: 'event-cause', trigger: 'idle' })).toEqual({ status: 'admitted' });
      await operations.handleProviderEvent({ type: 'session.next.compaction.ended', properties: {
        sessionID: 'ses-1', error: { message: 'Compaction refused', failureCause: {
          ...failureCause, providerErrorMessage: 'PRIVATE_COMPACTION_EVENT',
        } },
      } });
      expect(events).toContainEqual(expect.objectContaining({ kind: 'context-compaction', phase: 'failed',
        diagnostic: expect.objectContaining({ details: expect.objectContaining({ failureCause }) }) }));
      expect(JSON.stringify(events)).not.toContain('PRIVATE_COMPACTION_EVENT');
    } finally { subscription.dispose(); await runtime.dispose(); }
  });

  it('delivers pending V2 compaction cancellation to the public watcher before disposal', async () => {
    const client = createClientFixture();
    const operations = createOpenCodeServerRuntime({
      ctx: createContextFixture().ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-1',
      client,
      dialect: 'v2',
      providerModelId: 'anthropic/sonnet',
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });
    await operations.openSession({ kind: 'create' });
    const runtime = createNativeSessionRuntimeForTest(operations);
    const events: AgentSessionRuntimeEvent[] = [];
    runtime.watch(event => events.push(AgentSessionRuntimeEventSchema.parse(event)));
    try {
      expect(await runtime.compact({ compactionId: 'idle-dispose', trigger: 'idle' })).toEqual({ status: 'admitted' });
      expect(client.sessionSummarize).toHaveBeenCalledOnce();
      expect(events.filter(event => event.kind === 'context-compaction').map(event => event.phase)).toEqual(['started']);
      await runtime.dispose();
      expect(events.filter(event => event.kind === 'context-compaction')).toMatchObject([
        { compactionId: 'idle-dispose', trigger: 'idle', phase: 'started' },
        { compactionId: 'idle-dispose', trigger: 'idle', phase: 'cancelled' },
      ]);
      const settledCount = events.length;
      await runtime.dispose();
      expect(events).toHaveLength(settledCount);
    } finally { await runtime.dispose(); }
  });

  it.each([
    { dialect: 'v1', hasTool: false, complete: true },
    { dialect: 'v1', hasTool: true, complete: true },
    { dialect: 'v2', hasTool: false, complete: true },
    { dialect: 'v1', hasTool: false, complete: false },
  ] as const)('publishes only live exact-parent cache clocks without adding history reads ($dialect, tool: $hasTool, complete: $complete)', async ({ dialect, hasTool, complete }) => {
    const client = createClientFixture();
    const operations = await createStartedRuntime({ client, dialect });
    const runtime = createOpenCodeSessionRuntime({
      operations,
      request: { kind: 'create', sessionId: 'clock-session', cwd: '/repo' },
      disposeOperations: () => operations.resetOrDisposeRuntime(),
    });
    const events: AgentSessionRuntimeEvent[] = [];
    runtime.watch(event => events.push(AgentSessionRuntimeEventSchema.parse(event)));
    try {
      operations.beginTurnLifecycle('clock-turn');
      await operations.sendTurnPrompt('hello');
      const user = (await client.sessionMessages({ sessionId: 'ses-1' }))[0] as { info: { id: string } };
      const assistant = (id: string, parentID: string, created: number, completed?: number) => ({
        type: 'message.updated', properties: { info: {
          id, role: 'assistant', sessionID: 'ses-1', parentID, modelID: 'sonnet',
          time: { created, ...(completed === undefined ? {} : { completed }) },
          tokens: { input: 100, output: 10, ...(complete ? { reasoning: 4 } : {}), cache: { read: 50, write: 5 } },
        } },
      });
      await operations.handleProviderEvent(assistant('clock-answer-1', user.info.id, 100));
      // The first live assistant completes the existing prompt-acceptance read.
      const historyRead = vi.spyOn(client, 'sessionMessages');
      // spyOn reuses the fixture's mock, so count only the reads after this point.
      historyRead.mockClear();
      if (hasTool) {
        await operations.handleProviderEvent({ type: 'message.part.updated', properties: { part: {
          type: 'tool', sessionID: 'ses-1', messageID: 'clock-answer-1', callID: 'clock-tool', tool: 'read',
          state: { status: 'completed', input: {}, output: '', time: { start: 150, end: 200 } },
        } } });
      }
      await operations.handleProviderEvent(assistant('old-answer', 'historical-user', 1, 2));
      await operations.handleProviderEvent(assistant('clock-final', user.info.id, hasTool ? 300 : 100, 400));
      const observations = events.filter(event => event.kind === 'usage-observed');
      expect(observations.find(event => event.accounting?.inferenceId === 'old-answer')).not.toHaveProperty('promptCache');
      expect(observations.find(event => event.accounting?.inferenceId === 'old-answer')).not.toHaveProperty('context');
      const final = observations.find(event => event.accounting?.inferenceId === 'clock-final');
      expect(final).toMatchObject({
        promptCache: { lastUseAtMs: hasTool ? 200 : 100 },
        tokens: { total: null },
      });
      // Context is the latest complete assistant aggregate. Paid totals remain
      // unknown; V1 includes reasoning in output while V2 reports it separately.
      if (complete) expect(final).toMatchObject({ context: {
        usedTokens: dialect === 'v1' ? 165 : 169, windowTokens: null, source: 'provider_live',
      } });
      else expect(final).not.toHaveProperty('context');
      expect(observations.find(event => event.accounting?.inferenceId === 'clock-final')?.promptCache).not.toHaveProperty('ttlMs');
      expect(historyRead).not.toHaveBeenCalled();
    } finally { await runtime.dispose(); }
  });
  it('refuses a kept OpenCode input whose admitted policy differs from the native launch rules', async () => {
    const client = createClientFixture();
    let userMessageId = '';
    client.sessionPromptImplementation.mockImplementation(async input => { userMessageId = input.messageId ?? ''; });
    const operations = await createStartedRuntime({ client, executionRunId: 'native-permission-run', permissionMode: 'safe-yolo' });
    const conversation = createOpenCodeExecutionRunConversation({ operations, executionRunId: 'native-permission-run',
      disposeOperations: () => operations.resetOrDisposeRuntime() });
    const events: AgentExecutionRunConversationEventV1[] = [];
    const subscription = conversation.watch(event => events.push(event));
    try {
      await expect(conversation.send({ inputIds: ['first'], input: { text: 'First native input' },
        delivery: { kind: 'newTurn', turnId: 'first-turn' } }, { permissionIntent: 'safe-yolo' }))
        .resolves.toMatchObject({ status: 'admitted' });
      expect(userMessageId).not.toBe('');
      const createdAt = Date.now();
      client.setMessages([
        { info: { id: userMessageId, role: 'user', sessionID: 'ses-1', time: { created: createdAt } },
          parts: [{ type: 'text', text: 'First native input' }] },
        { info: { id: 'first-answer', role: 'assistant', sessionID: 'ses-1', parentID: userMessageId, finish: 'stop',
          time: { created: createdAt + 1, completed: createdAt + 2 } }, parts: [{ type: 'text', text: 'First answer' }] },
      ]);
      await operations.handleProviderEvent({ type: 'session.idle', properties: { sessionID: 'ses-1' } });
      await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId: 'first-turn' })));

      const result = await conversation.send({ inputIds: ['narrowed'], input: { text: 'Narrowed native input' },
        delivery: { kind: 'newTurn', turnId: 'narrowed-turn' } }, { permissionIntent: 'read-only' });
      expect(client.sessionPromptImplementation).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({ status: 'unsupported',
        diagnostic: { code: 'opencode_permission_intent_update_requires_provider_restart' } });
    } finally { subscription.dispose(); await conversation.dispose(); }
  });

  it.each([
    { finite: true, finish: 'length', output: 'native partial output', terminal: 'run-failed' },
    { finite: true, finish: 'length', output: '', terminal: 'run-failed' },
    { finite: true, finish: 'stop', output: 'native partial output', terminal: 'run-complete' },
    { finite: false, finish: 'length', output: 'native partial output', terminal: 'turn-complete' },
    { finite: false, finish: 'length', output: '', terminal: 'turn-failed' },
  ] as const)('settles native output limits according to the finite contract ($finite, $finish, $output)', async ({ finite, finish, output, terminal }) => {
    const client = createClientFixture();
    let parentID = '';
    client.sessionPromptImplementation.mockImplementation(async input => { parentID = input.messageId ?? ''; });
    const operations = await createStartedRuntime({ client, executionRunId: 'output-limit-run' });
    const conversation = createOpenCodeExecutionRunConversation({
      operations, executionRunId: 'output-limit-run', disposeOperations: () => operations.resetOrDisposeRuntime(),
    });
    const events: Array<AgentExecutionRunEvent | AgentExecutionRunConversationEventV1> = [];
    const runtime = finite ? await openFiniteConversationFixture({
      request: { kind: 'create', runId: 'output-limit-run', cwd: '/repo',
        profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' }, input: { text: 'hello' } },
      open: async () => conversation,
    }) : conversation;
    runtime.watch((event: AgentExecutionRunEvent | AgentExecutionRunConversationEventV1) => events.push(event));
    try {
      if (!finite) await conversation.send({ inputIds: ['limit-input'], input: { text: 'hello' }, delivery: { kind: 'newTurn', turnId: 'limit-turn' } });
      await vi.waitFor(() => expect(parentID).not.toBe(''));
      client.setMessages([
        { info: { id: parentID, role: 'user', sessionID: 'ses-1', time: { created: Date.now() } }, parts: [{ type: 'text', text: 'hello' }] },
        { info: { id: 'limit-answer', role: 'assistant', sessionID: 'ses-1', parentID, finish,
          time: { created: Date.now() + 1, completed: Date.now() + 2 } }, parts: output ? [{ type: 'text', text: output }] : [] },
      ]);
      await operations.handleProviderEvent({ type: 'session.idle', properties: { sessionID: 'ses-1' } });
      await vi.waitFor(() => expect(events.some(event => event.kind === terminal), JSON.stringify(events)).toBe(true));
      if (output) {
        expect(events).toContainEqual(expect.objectContaining({
          kind: finite ? 'output-message-committed' : 'transcript-message-committed', text: output,
        }));
      }
      if (terminal === 'run-failed') {
        expect(events).toContainEqual(expect.objectContaining({ kind: 'run-failed', diagnostic: expect.objectContaining({
          code: output ? 'opencode_provider_session_error' : 'opencode_empty_provider_response',
        }) }));
        expect(events.some(event => event.kind === 'run-complete')).toBe(false);
      } else if (terminal === 'turn-failed') {
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'turn-failed', diagnostic: expect.objectContaining({ code: 'opencode_empty_provider_response' }),
        }));
      }
      if (!finite && terminal === 'turn-complete') {
        const previousParent = parentID;
        await expect(conversation.send({ inputIds: ['follow-up-input'], input: { text: 'follow-up' },
          delivery: { kind: 'newTurn', turnId: 'follow-up-turn' },
        })).resolves.toMatchObject({ status: 'admitted' });
        await vi.waitFor(() => expect(parentID).not.toBe(previousParent));
        client.setMessages([
          { info: { id: parentID, role: 'user', sessionID: 'ses-1', time: { created: Date.now() } }, parts: [{ type: 'text', text: 'follow-up' }] },
          { info: { id: 'follow-up-answer', role: 'assistant', sessionID: 'ses-1', parentID, finish: 'stop',
            time: { created: Date.now() + 1, completed: Date.now() + 2 } }, parts: [{ type: 'text', text: 'native follow-up output' }] },
        ]);
        await operations.handleProviderEvent({ type: 'session.idle', properties: { sessionID: 'ses-1' } });
        expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId: 'follow-up-turn' }));
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'transcript-message-committed', turnId: 'follow-up-turn', text: 'native follow-up output',
        }));
      }
    } finally { await runtime.dispose(); }
  });

  it('reports what a finite Run used before it ends', async () => {
    const client = createClientFixture();
    let parentID = '';
    client.sessionPromptImplementation.mockImplementation(async input => { parentID = input.messageId ?? ''; });
    const operations = await createStartedRuntime({ client, executionRunId: 'paid-run' });
    const conversation = createOpenCodeExecutionRunConversation({
      operations, executionRunId: 'paid-run', disposeOperations: () => operations.resetOrDisposeRuntime(),
    });
    const events: AgentExecutionRunEvent[] = [];
    const runtime = await openFiniteConversationFixture({
      request: { kind: 'create', runId: 'paid-run', cwd: '/repo',
        profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' }, input: { text: 'hello' } },
      open: async () => conversation,
    });
    runtime.watch((event: AgentExecutionRunEvent) => events.push(event));
    try {
      await vi.waitFor(() => expect(parentID).not.toBe(''));
      client.setMessages([
        { info: { id: parentID, role: 'user', sessionID: 'ses-1', time: { created: Date.now() } }, parts: [{ type: 'text', text: 'hello' }] },
        { info: { id: 'paid-answer', role: 'assistant', sessionID: 'ses-1', parentID, finish: 'stop',
          time: { created: Date.now() + 1, completed: Date.now() + 2 },
          tokens: { input: 100, output: 10, reasoning: 4, cache: { read: 50, write: 5 } } }, parts: [{ type: 'text', text: 'done' }] },
      ]);
      await operations.handleProviderEvent({ type: 'session.idle', properties: { sessionID: 'ses-1' } });
      await vi.waitFor(() => expect(events.some(event => event.kind === 'run-complete'), JSON.stringify(events)).toBe(true));
      const usage = events.findIndex(event => event.kind === 'usage-observed');
      expect(events[usage]).toMatchObject({ runId: 'paid-run', scope: 'turn_delta', tokens: { input: 100, output: 10 } });
      expect(usage).toBeLessThan(events.findIndex(event => event.kind === 'run-complete'));
    } finally { await runtime.dispose(); }
  });

  it('preserves a finite output-limit failure across a busy provider response and later idle', async () => {
    const client = createClientFixture();
    const operations = await createStartedRuntime({ client, executionRunId: 'delayed-output-limit' });
    client.sessionPromptImplementation.mockImplementationOnce(async input => {
      await operations.handleProviderEvent({ type: 'session.status', properties: { sessionID: 'ses-1', status: { type: 'busy' } } });
      return { info: { id: 'output-limit-reply', role: 'assistant', sessionID: 'ses-1', parentID: input.messageId,
        finish: 'length', time: { created: Date.now(), completed: Date.now() } },
        parts: [{ type: 'text', text: 'partial response' }] };
    });
    const runtime = await openFiniteConversationFixture({
      request: { kind: 'create', runId: 'delayed-output-limit', cwd: '/repo',
        profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' }, input: { text: 'hello' } },
      open: () => createOpenCodeExecutionRunConversation({ operations, executionRunId: 'delayed-output-limit',
        disposeOperations: () => operations.resetOrDisposeRuntime() }),
    });
    const events: AgentExecutionRunEvent[] = [];
    runtime.watch(event => events.push(event));
    try {
      await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({
        kind: 'output-message-committed', text: 'partial response',
      })));
      expect(events.some(event => event.kind === 'run-complete' || event.kind === 'run-failed')).toBe(false);
      await operations.handleProviderEvent({ type: 'session.idle', properties: { sessionID: 'ses-1' } });
      await vi.waitFor(() => expect(events.at(-1)).toMatchObject({
        kind: 'run-failed', diagnostic: { code: 'opencode_provider_session_error' },
      }));
    } finally { await runtime.dispose(); }
  });

  it.each([2, 20])('keeps only Run identity for a later watch after %i live commits', async count => {
    const executionRunId = 'watch-run';
    const operations = await createStartedRuntime({ executionRunId });
    const conversation = createOpenCodeExecutionRunConversation({
      operations, executionRunId, disposeOperations: () => operations.resetOrDisposeRuntime(),
    });
    try {
      const first: AgentExecutionRunConversationEventV1[] = [];
      conversation.watch(event => first.push(event));
      await expect(conversation.send({ inputIds: ['watch-input'], input: { text: 'hello' },
        delivery: { kind: 'newTurn', turnId: 'watch-turn' } })).resolves.toEqual({ status: 'admitted' });
      await operations.handleProviderEvent(normalizeOpenCodeV2Event('session.created', {
        sessionID: 'watch-child', parentID: 'ses-1',
      }));
      const childOutput = (index: number) => operations.handleProviderEvent(normalizeOpenCodeV2Event('session.text.ended', {
        sessionID: 'watch-child', assistantMessageID: `watch-message-${index}`, ordinal: 0, text: `watch-output-${index}`,
      }));
      for (let index = 0; index < count; index++) await childOutput(index);
      expect(first.filter(event => event.kind === 'transcript-message-committed')).toHaveLength(count);

      const later: AgentExecutionRunConversationEventV1[] = [];
      conversation.watch(event => later.push(event));
      expect(later).toEqual([expect.objectContaining({ kind: 'provider-session-id', providerSessionId: 'ses-1' })]);
      await childOutput(count);
      expect(later.slice(1)).toEqual([
        expect.objectContaining({ kind: 'transcript-message-committed', text: `watch-output-${count}` }),
      ]);
    } finally { await conversation.dispose(); }
  });

  it('preserves proven foreground commits and child scope through the detached Run adapter', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    let providerUserMessageId = '';
    client.sessionPromptImplementation.mockImplementationOnce(async input => {
      providerUserMessageId = input.messageId ?? '';
    });
    const operations = await createStartedRuntime({ ctx, client, harness, executionRunId: 'scope-run' });
    const conversation = createOpenCodeExecutionRunConversation({
      operations, executionRunId: 'scope-run', disposeOperations: () => operations.resetOrDisposeRuntime(),
    });
    const conversationEvents: AgentExecutionRunConversationEventV1[] = [];
    conversation.watch(event => conversationEvents.push(event));
    const run = await openFiniteConversationFixture({
      request: { kind: 'create', runId: 'scope-run', cwd: '/repo',
        profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' }, input: { text: 'hello' } },
      open: async () => conversation,
    });
    const events: AgentExecutionRunEvent[] = [];
    run.watch(event => events.push(AgentExecutionRunEventSchema.parse(event)));
    try {
      await vi.waitFor(() => expect(providerUserMessageId).not.toBe(''));
      const child = normalizeOpenCodeV2Event('session.created', { sessionID: 'scope-child', parentID: 'ses-1' });
      await operations.handleProviderEvent({ payload: { type: child.type, properties: child.properties } });
      const childText = normalizeOpenCodeV2Event('session.text.ended', {
        sessionID: 'scope-child', assistantMessageID: 'child-message', ordinal: 0, text: 'child-only-output',
      });
      await operations.handleProviderEvent({ payload: { type: childText.type, properties: childText.properties } });
      expect(events.filter(event => event.kind === 'output-delta' || event.kind === 'output-message-committed')).toEqual([]);
      expect(conversationEvents).toContainEqual(expect.objectContaining({
        kind: 'transcript-message-committed', text: 'child-only-output', sidechainId: 'scope-child',
      }));
      expect(conversationEvents.find(event => event.kind === 'transcript-message-committed' && event.text === 'child-only-output')).not.toHaveProperty('turnId');

      await operations.handleProviderEvent({ payload: { type: 'message.updated', properties: {
        info: { id: 'old-assistant', role: 'assistant', sessionID: 'ses-1', parentID: 'old-user', time: { completed: 2 } },
      } } });
      client.setMessages([
        { info: { id: 'old-assistant', role: 'assistant', sessionID: 'ses-1', parentID: 'old-user',
            time: { created: 1, completed: 2 } }, parts: [{ type: 'text', text: 'historical-output' }] },
        { info: { id: providerUserMessageId, role: 'user', sessionID: 'ses-1', time: { created: Date.now() } },
          parts: [{ type: 'text', text: 'hello' }] },
        { info: { id: 'foreground-assistant', role: 'assistant', sessionID: 'ses-1', parentID: providerUserMessageId,
            time: { created: Date.now() + 1, completed: Date.now() + 2 } },
          parts: [{ type: 'text', text: 'foreground-output' }] },
      ]);
      await operations.handleProviderEvent({ payload: { type: 'session.idle', properties: { sessionID: 'ses-1' } } });
      expect(events.filter(event => event.kind === 'output-delta' || event.kind === 'output-message-committed')).toEqual([
        expect.objectContaining({ kind: 'output-message-committed', messageId: 'opencode:ses-1:foreground-assistant', text: 'foreground-output' }),
      ]);
      expect(conversationEvents).toContainEqual(expect.objectContaining({
        kind: 'transcript-message-committed', turnId: 'scope-run-turn-1',
        messageId: 'opencode:ses-1:foreground-assistant', text: 'foreground-output',
      }));
    } finally { await run.dispose(); }
  });

  it('shows the live text and the commands of a Run and its child', async () => {
    const client = createClientFixture();
    const operations = await createStartedRuntime({ client, executionRunId: 'live-run' });
    const run = createOpenCodeExecutionRunConversation({ operations, executionRunId: 'live-run',
      disposeOperations: () => operations.resetOrDisposeRuntime() });
    const events: AgentExecutionRunConversationEventV1[] = [];
    run.watch(event => events.push(event));
    const emit = (type: string, properties: Record<string, unknown>) => operations.handleProviderEvent({ payload: { type, properties } });
    const part = (sessionID: string, value: Record<string, unknown>) => emit('message.part.updated', { part: { sessionID, ...value } });
    const command = (sessionID: string, callID: string) => {
      const tool = { id: `part-${callID}`, messageID: `message-${sessionID}`, type: 'tool', tool: 'bash', callID };
      return [
        () => part(sessionID, { ...tool, state: { status: 'running', input: { command: 'pwd' }, time: { start: 1 } } }),
        () => part(sessionID, { ...tool, state: { status: 'completed', input: { command: 'pwd' }, output: '/repo', title: 'pwd', metadata: {}, time: { start: 1, end: 2 } } }),
      ] as const;
    };
    try {
      await run.send({ inputIds: ['input'], input: { text: 'work' }, delivery: { kind: 'newTurn', turnId: 'run-turn' } });
      await emit('session.status', { sessionID: 'ses-1', status: { type: 'busy' } });
      const messages = await client.sessionMessages({ sessionId: 'ses-1' });
      const user = messages.at(-1) as Readonly<{ info: Readonly<{ id: string }> }>;
      await emit('message.updated', { info: { id: 'message-ses-1', sessionID: 'ses-1', role: 'assistant', parentID: user.info.id, time: { created: Date.now() } } });
      for (const step of command('ses-1', 'own-command')) await step();
      await emit('session.created', { info: { id: 'live-child', parentID: 'ses-1' } });
      await emit('message.updated', { info: { id: 'message-live-child', sessionID: 'live-child', role: 'assistant', time: { created: Date.now() } } });
      for (const step of command('live-child', 'child-command')) await step();
      await part('ses-1', { id: 'text', messageID: 'message-ses-1', type: 'text', text: 'All' });
      expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', turnId: 'run-turn', channel: 'assistant',
        messageId: 'opencode:ses-1:message-ses-1', text: 'All' }));
      const tools = events.filter(event => event.kind === 'tool-call' || event.kind === 'tool-result');
      const own = tools.filter(event => event.toolCallId === 'own-command');
      expect(own.map(event => event.kind)).toEqual(['tool-call', 'tool-result']);
      expect(own.every(event => event.turnId === 'run-turn' && event.sidechainId === undefined)).toBe(true);
      const child = tools.filter(event => event.sidechainId === 'live-child');
      expect(child.map(event => event.kind)).toEqual(['tool-call', 'tool-result']);

      client.setMessages([...messages, { info: { id: 'message-ses-1', role: 'assistant', sessionID: 'ses-1', parentID: user.info.id,
        finish: 'stop', time: { created: Date.now(), completed: Date.now() } }, parts: [{ id: 'text', type: 'text', text: 'All done' }] }]);
      await emit('session.idle', { sessionID: 'ses-1' });
      // The finished text carries the id of the live text, so a reader replaces it instead of showing it twice.
      expect(events.filter(event => event.kind === 'transcript-message-committed' && event.sidechainId === undefined)).toEqual([
        expect.objectContaining({ turnId: 'run-turn', messageId: 'opencode:ses-1:message-ses-1', text: 'All done' }),
      ]);
      expect(events.at(-1)).toMatchObject({ kind: 'turn-complete', turnId: 'run-turn' });
      expect(events.every(event => !('executionRunId' in event) && !('sessionId' in event))).toBe(true);
    } finally { await run.dispose(); }
  });

  it.each(['history', 'provider-error'] as const)('does not grant a replacement turn authority to a cancelled turn %s read', async observation => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    let oldUserMessageId = '';
    client.sessionPromptImplementation.mockImplementationOnce(async input => { oldUserMessageId = input.messageId ?? ''; });
    const operations = await createStartedRuntime({ ctx, client, harness, executionRunId: 'history-run' });
    const conversation = createOpenCodeExecutionRunConversation({
      operations, executionRunId: 'history-run', disposeOperations: () => operations.resetOrDisposeRuntime(),
    });
    const events: AgentExecutionRunConversationEventV1[] = [];
    conversation.watch(event => events.push(event));
    try {
      const input = (turnId: string) => ({ inputIds: [turnId], input: { text: turnId },
        delivery: { kind: 'newTurn' as const, turnId } });
      await conversation.send(input('old-turn'));
      const oldUserId = (await client.sessionMessages({ sessionId: 'ses-1' }))[0];
      expect(oldUserMessageId).not.toBe('');
      let releaseHistory!: (messages: readonly unknown[]) => void;
      let enteredHistory!: () => void;
      const historyEntered = new Promise<void>(resolve => { enteredHistory = resolve; });
      vi.mocked(client.sessionMessages).mockImplementationOnce(async () => {
        enteredHistory();
        return await new Promise<readonly unknown[]>(resolve => { releaseHistory = resolve; });
      });
      const oldObservation = observation === 'history'
        ? operations.waitForTurnCompletion()
        : operations.handleProviderEvent({ payload: { type: 'session.status', properties: {
            sessionID: 'ses-1', status: { type: 'error', error: { message: 'Old provider failure' } },
          } } });
      await historyEntered;
      await conversation.cancel!({ turnId: 'old-turn', reason: 'user' });
      await conversation.send(input('new-turn'));
      releaseHistory([oldUserId, {
        info: { id: 'late-old-assistant', role: 'assistant', sessionID: 'ses-1', parentID: oldUserMessageId,
          time: { created: Date.now(), completed: Date.now() + 1 } },
        parts: [{ type: 'text', text: 'late-old-output' }],
      }]);
      await oldObservation;
      expect(events.filter(event => event.kind === 'transcript-message-committed' && event.turnId === 'new-turn')).toEqual([]);
      expect(events.filter(event => event.kind === 'turn-complete' && event.turnId === 'new-turn')).toEqual([]);
      expect(events.filter(event => event.kind === 'turn-failed' && event.turnId === 'new-turn')).toEqual([]);
    } finally { await conversation.dispose(); }
  });

  it.each(['resolved', 'rejected', 'identity-history-rejected'] as const)('keeps the replacement turn cancellable when an older prompt response is %s', async settlement => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    let releasePrompt!: () => void;
    let enteredPrompt!: () => void;
    const promptEntered = new Promise<void>(resolve => { enteredPrompt = resolve; });
    const awaitOldResponse = async () => {
      enteredPrompt();
      await new Promise<void>(resolve => { releasePrompt = resolve; });
      if (settlement !== 'resolved') throw new Error('Old provider request rejected');
    };
    if (settlement === 'identity-history-rejected') {
      vi.mocked(client.sessionMessages).mockImplementationOnce(async () => {
        await awaitOldResponse();
        return [];
      });
    } else {
      client.sessionPromptImplementation.mockImplementationOnce(awaitOldResponse);
    }
    const operations = await createStartedRuntime({ ctx, client, harness, executionRunId: 'response-run' });
    const conversation = createOpenCodeExecutionRunConversation({
      operations, executionRunId: 'response-run', disposeOperations: () => operations.resetOrDisposeRuntime(),
    });
    try {
      const input = (turnId: string) => ({ inputIds: [turnId], input: { text: turnId },
        delivery: { kind: 'newTurn' as const, turnId } });
      const oldSend = conversation.send(input('old-turn'));
      await promptEntered;
      await conversation.cancel!({ turnId: 'old-turn', reason: 'user' });
      await expect(conversation.send(input('new-turn'))).resolves.toMatchObject({ status: 'admitted' });
      releasePrompt();
      await expect(oldSend).resolves.toMatchObject({ status: 'unavailable', retryable: false });
      await expect(conversation.cancel!({ turnId: 'new-turn', reason: 'user' })).resolves.toMatchObject({ status: 'requested' });
    } finally { await conversation.dispose(); }
  });

  it('publishes commands activated by a real V2 prompt after the cold inventory was empty', async () => {
    const client = createClientFixture();
    const operations = await createStartedRuntime({ client });
    const runtime = createNativeSessionRuntimeForTest(operations);
    const events: AgentSessionRuntimeEvent[] = [];
    runtime.watch((event) => events.push(AgentSessionRuntimeEventSchema.parse(event)));
    expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'available-commands', commands: [] })]));
    client.sessionPromptImplementation.mockImplementationOnce(async () => {
      vi.mocked(client.appCommands).mockResolvedValue([{ name: 'review' }]);
    });
    try {
      await expect(runtime.send({ inputIds: ['warm'], input: { text: 'hello' },
        delivery: { kind: 'newTurn', turnId: 'warm-turn' } })).resolves.toMatchObject({ status: 'admitted' });
      await vi.waitFor(() => expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'available-commands', commands: [{ name: 'review' }] })])));
      await operations.cancelTurn();
    } finally { await runtime.dispose(); }
  });

  it('dispatches advertised native commands and completes callbacks without inventing a provider prompt identity', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.appCommands).mockResolvedValue([{ name: 'review', description: 'Review changes' }]);
    const runtime = await createStartedRuntime({ ctx, harness, client });
    const sessionRuntime = createNativeSessionRuntimeForTest(runtime);
    const publicEvents: AgentSessionRuntimeEvent[] = [];
    sessionRuntime.watch((event) => publicEvents.push(AgentSessionRuntimeEventSchema.parse(event)));
    expect(publicEvents).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'available-commands', commands: [{ name: 'review', description: 'Review changes' }] })]));
    beginTestHostTurn(runtime);
    await expect(runtime.sendTurnPrompt('/review  src/a.ts\nkeep spacing  ')).resolves.toEqual({ providerUserMessageId: null });
    expect(client.sessionCommand).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'ses-1', command: 'review', arguments: ' src/a.ts\nkeep spacing  ', parts: [],
    }));
    expect(client.sessionPromptAsync).not.toHaveBeenCalled();
    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'available-commands', commands: [{ name: 'review', description: 'Review changes' }] }),
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));
    await expect(runtime.waitForTurnCompletion()).resolves.toBeUndefined();
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('/unknown remains literal');
    expect(client.sessionPromptAsync).toHaveBeenCalledWith(expect.objectContaining({ text: '/unknown remains literal' }));
    await runtime.cancelTurn();
    await runtime.resetOrDisposeRuntime();
  });

  it('fails a V2 native command when its execution fails before the callback returns', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.appCommands).mockResolvedValue([{ name: 'review' }]);
    const runtime = await createStartedRuntime({ ctx, harness, client, dialect: 'v2' });
    let acceptCommand!: () => void;
    vi.mocked(client.sessionCommand).mockImplementationOnce(() => new Promise<void>(resolve => { acceptCommand = resolve; }));
    const error = { type: 'output-limit', message: 'Native command exceeded the output limit' };
    beginTestHostTurn(runtime);
    const send = runtime.sendTurnPrompt('/review').catch((cause: unknown) => cause);
    try {
      await vi.waitFor(() => expect(client.sessionCommand).toHaveBeenCalledTimes(1));
      await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.execution.started', { sessionID: 'ses-1' }));
      client.setMessages(normalizeOpenCodeV2Messages([
        { id: 'command-idle', type: 'idle', time: { created: Date.now() }, outcome: 'failed', error },
      ], 'ses-1'));
      await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.execution.failed', { sessionID: 'ses-1', error }));
      // OpenCode ran the command, so its message arrived although the callback is still open.
      await expect(send).resolves.toEqual({ providerUserMessageId: null });
      acceptCommand?.();
      expect(runtimeEvents.filter(event => event.kind === 'turn-complete' || event.kind === 'turn-failed')).toEqual([
        expect.objectContaining({ kind: 'turn-failed', issue: expect.objectContaining({
          sanitizedPreview: expect.stringContaining(error.message),
        }) }),
      ]);
    } finally {
      acceptCommand?.();
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('streams parent inference witnessed after a native callback and keeps provider controls active', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.appCommands).mockResolvedValue([{ name: 'review' }]);
    const operations = await createStartedRuntime({ ctx, harness, client });
    const runtime = createNativeSessionRuntimeForTest(operations);
    const events: AgentSessionRuntimeEvent[] = [];
    runtime.watch((event) => events.push(AgentSessionRuntimeEventSchema.parse(event)));
    beginTestHostTurn(operations);
    await operations.sendTurnPrompt('/review');
    expect(runtime.isTurnInFlight()).toBe(false);
    await operations.handleProviderEvent({ type: 'session.status', properties: { sessionID: 'ses-1', status: { type: 'busy' } } });
    await operations.handleProviderEvent({ type: 'session.next.text.started', properties: { sessionID: 'ses-1', assistantMessageID: 'native-answer', partID: 'native-text' } });
    await operations.handleProviderEvent({ type: 'message.part.delta', properties: { sessionID: 'ses-1', messageID: 'native-answer', partID: 'native-text', partType: 'text', field: 'text', delta: 'Review in progress' } });
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-start', startedBy: 'provider' }),
      expect.objectContaining({ kind: 'message-delta', messageId: 'opencode:ses-1:native-answer', text: 'Review in progress' }),
    ]));
    expect(runtime.isTurnInFlight()).toBe(true);
    await operations.handleProviderEvent({ type: 'message.updated', properties: { info: {
      id: 'v1-native-answer', sessionID: 'ses-1', role: 'assistant', time: { created: Date.now() },
    } } });
    await operations.handleProviderEvent({ type: 'message.part.updated', properties: { part: {
      id: 'v1-native-text', sessionID: 'ses-1', messageID: 'v1-native-answer', type: 'text', text: 'V1 streamed output',
    } } });
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'message-delta', messageId: 'opencode:ses-1:v1-native-answer', text: 'V1 streamed output' }),
    ]));
    await operations.handleProviderEvent({ type: 'message.part.updated', properties: { part: {
      id: 'v1-native-text-second', sessionID: 'ses-1', messageID: 'v1-native-answer', type: 'text', text: 'Second',
    } } });
    await operations.handleProviderEvent({ type: 'message.part.delta', properties: {
      sessionID: 'ses-1', messageID: 'v1-native-answer', partID: 'v1-native-text-second', field: 'text', delta: ' reply',
    } });
    expect(events.flatMap((event) =>
      event.kind === 'message-delta' && event.messageId === 'opencode:ses-1:v1-native-answer' ? [event.text] : [],
    ).join('')).toBe('V1 streamed output\n\nSecond reply');
    await operations.handleProviderEvent({ type: 'message.updated', properties: { info: {
      id: 'native-internal', sessionID: 'ses-1', role: 'assistant', summary: true,
    } } });
    await operations.handleProviderEvent({ type: 'session.next.text.started', properties: { sessionID: 'ses-1', assistantMessageID: 'native-internal' } });
    await operations.handleProviderEvent({ type: 'message.part.delta', properties: { sessionID: 'ses-1', messageID: 'native-internal', partID: 'internal-text', partType: 'text', delta: 'INTERNAL_SUMMARY' } });
    expect(events.some((event) => event.kind === 'message-delta' && event.text.includes('INTERNAL_SUMMARY'))).toBe(false);
    await operations.steerInFlightTurn?.('/review follow up');
    expect(client.sessionCommand).toHaveBeenLastCalledWith(expect.objectContaining({ delivery: 'steer', arguments: 'follow up' }));
    await operations.cancelTurn();
    expect(client.sessionAbort).toHaveBeenCalled();
    expect(runtime.isTurnInFlight()).toBe(false);
    await operations.resetOrDisposeRuntime();
  });

  it('retires a pending native callback on cancellation before its HTTP response arrives', async () => {
    const client = createClientFixture();
    vi.mocked(client.appCommands).mockResolvedValue([{ name: 'review' }]);
    let resolveCallback!: () => void;
    vi.mocked(client.sessionCommand).mockImplementationOnce(() => new Promise<void>((resolve) => { resolveCallback = resolve; }));
    const operations = await createStartedRuntime({ client });
    const runtime = createNativeSessionRuntimeForTest(operations);
    const submitted = runtime.send({ inputIds: ['command-input'], input: { text: '/review' },
      delivery: { kind: 'newTurn', turnId: 'command-turn' } });
    await vi.waitFor(() => expect(client.sessionCommand).toHaveBeenCalled());
    await operations.cancelTurn();
    try {
      await expect(submitted).resolves.toMatchObject({ status: 'unavailable', retryable: false,
        diagnostic: { code: 'opencode_input_custody_unknown' } });
    } finally {
      resolveCallback();
      await submitted;
      await runtime.dispose();
    }
  });

  it.each(['newTurn', 'steer'] as const)('rejects a native attachment contract failure before provider input custody (%s)', async (delivery) => {
    const client = createClientFixture();
    vi.mocked(client.appCommands).mockResolvedValue([{ name: 'review' }]);
    vi.mocked(client.sessionCommand).mockRejectedValueOnce(new OpenCodeServerUnsupportedOperationError({
      operation: 'session_command_attachments', dialect: 'v1', message: 'Native commands accept only file attachments',
    }));
    const operations = await createStartedRuntime({ client });
    const runtime = createNativeSessionRuntimeForTest(operations);
    const events: AgentSessionRuntimeEvent[] = [];
    runtime.watch((event) => events.push(AgentSessionRuntimeEventSchema.parse(event)));
    try {
      if (delivery === 'steer') await operations.handleProviderEvent({ type: 'session.status', properties: { sessionID: 'ses-1', status: { type: 'busy' } } });
      await expect(runtime.send({ inputIds: ['native-invalid'], input: { text: '/review' },
        delivery: { kind: delivery, turnId: 'native-invalid-turn' } })).resolves.toMatchObject({ status: 'rejected' });
      expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'input-rejected' })]));
      expect(events.some((event) => event.kind === 'input-custody-unknown')).toBe(false);
      expect(runtime.isTurnInFlight()).toBe(delivery === 'steer');
    } finally { await runtime.dispose(); }
  });

  it('exposes the final runtime event subscription operation name', async () => {
    const runtime = await createStartedRuntime();

    expect(typeof runtime.subscribeRuntimeEvents).toBe('function');
    expect('subscribeRuntimeMessages' in runtime).toBe(false);
  });

  it('keeps the active turn running after an ambiguous steer write', async () => {
    const client = createClientFixture();
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const operations = await createStartedRuntime({ ctx, harness, client });
    const runtime = createNativeSessionRuntimeForTest(operations);
    await runtime.send({ inputIds: ['original'], input: { text: 'Start working' },
      delivery: { kind: 'newTurn', turnId: 'original-turn' } });
    const responseLost = new Error('test vendor response lost');
    vi.mocked(client.sessionPromptAsync).mockRejectedValueOnce(responseLost);

    try {
      await expect(runtime.send({ inputIds: ['steer'], input: { text: 'Change direction' },
        delivery: { kind: 'steer', turnId: 'original-turn' } })).resolves.toMatchObject({ status: 'unavailable' });
      expect(runtime.isTurnInFlight()).toBe(true);
      expect(runtimeEvents.some(event => event.kind === 'turn-failed' || event.kind === 'turn-cancelled')).toBe(false);
    } finally { await runtime.dispose(); }
  });

  it('accepts a committed steer when its provider response arrives during transcript indexing', async () => {
    const client = createClientFixture();
    const { ctx } = createContextFixture();
    const indexing = Promise.withResolvers<void>();
    const finishIndexing = Promise.withResolvers<void>();
    const nativeResponse = Promise.withResolvers<unknown>();
    const nativeUser = Promise.withResolvers<void>();
    const steerMessageId = 'msg-steer-committed';
    const storage = ctx.storage.daemonSession;
    const operations = await createStartedRuntime({
      client,
      ctx: {
        ...ctx,
        storage: {
          ...ctx.storage,
          daemonSession: {
            ...storage,
            async set(key, value) {
              if (value && typeof value === 'object' && 'ids' in value
                && Array.isArray(value.ids) && value.ids.includes(steerMessageId)) {
                indexing.resolve();
                await finishIndexing.promise;
              }
              await storage.set(key, value);
            },
          },
        },
      },
    });
    const runtime = createNativeSessionRuntimeForTest(operations);
    const events: AgentSessionRuntimeEvent[] = [];
    runtime.watch(event => events.push(event));
    try {
      await runtime.send({ inputIds: ['original'], input: { text: 'Start working' },
        delivery: { kind: 'newTurn', turnId: 'original-turn' } });
      const history = await client.sessionMessages({ sessionId: 'ses-1' });
      const info = {
        id: steerMessageId, role: 'user', sessionID: 'ses-1', time: { created: 0 },
      };
      vi.mocked(client.sessionPromptAsync).mockImplementationOnce(async input => {
        info.time.created = Date.now();
        client.setMessages([...history, { info, parts: [{ type: 'text', text: input.text }] }]);
        nativeUser.resolve();
        return nativeResponse.promise;
      });

      const sent = runtime.send({ inputIds: ['steer'], input: { text: 'Change direction' },
        delivery: { kind: 'steer', turnId: 'original-turn' } });
      await nativeUser.promise;
      const observed = operations.handleProviderEvent({
        type: 'message.updated',
        properties: { info },
      });
      try {
        await indexing.promise;
        nativeResponse.resolve({ info: { role: 'assistant', sessionID: 'ses-1', parentID: steerMessageId }, parts: [] });
        await expect(sent).resolves.toEqual({ status: 'admitted' });
        expect(events).toContainEqual(expect.objectContaining({ kind: 'input-accepted', inputIds: ['steer'] }));
        expect(events.some(event => event.kind === 'input-custody-unknown')).toBe(false);
      } finally {
        finishIndexing.resolve();
        await observed;
      }
    } finally { await runtime.dispose(); }
  });

  it('refuses prompt submission before provider work when the host has not begun a turn lifecycle', async () => {
    const client = createClientFixture();
    const runtime = createOpenCodeServerRuntime({
      ctx: createContextFixture().ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-without-turn',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.sendTurnPrompt('must not reach OpenCode')).rejects.toThrow(
      'OpenCode prompt submission requires an active host turn lifecycle',
    );

    expect(client.sessionCreate).not.toHaveBeenCalled();
    expect(client.sessionPromptAsync).not.toHaveBeenCalled();
  });

  it('opens a provider-native fork as a distinct child session at the exact checkpoint', async () => {
    const client = createClientFixture();
    const runtime = createOpenCodeServerRuntime({
      ctx: createContextFixture().ctx,
      directory: '/repo',
      happierSessionId: 'happy-child',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.openSession({
      kind: 'fork',
      source: {
        providerSessionId: 'ses-parent',
        providerCheckpoint: {
          kind: 'opencode_exclusive_message_id',
          messageId: 'msg-checkpoint',
        },
      },
    })).resolves.toBe('ses-forked');

    expect(client.sessionFork).toHaveBeenCalledWith({
      sessionId: 'ses-parent',
      messageId: 'msg-checkpoint',
    });
    expect(runtime.readSessionIdentity()).toEqual({ sessionId: 'ses-forked' });
    expect(client.sessionCreate).not.toHaveBeenCalled();
  });

  it('forks through the selected turn when the checkpoint identifies its incoming user message', async () => {
    const client = createClientFixture();
    client.setMessages([
      { info: { id: 'msg-user-selected', role: 'user' }, parts: [] },
      { info: { id: 'msg-answer-kept', role: 'assistant' }, parts: [] },
      { info: { id: 'msg-user-excluded', role: 'user' }, parts: [] },
    ]);
    const runtime = createOpenCodeServerRuntime({
      ctx: createContextFixture().ctx,
      directory: '/repo',
      happierSessionId: 'happy-child',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.openSession({
      kind: 'fork',
      source: {
        providerSessionId: 'ses-parent',
        providerCheckpoint: {
          kind: 'opencode_incoming_message_id',
          messageId: 'msg-user-selected',
        },
      },
    })).resolves.toBe('ses-forked');

    expect(client.sessionFork).toHaveBeenCalledWith({
      sessionId: 'ses-parent',
      messageId: 'msg-user-excluded',
    });
  });

  it('forks the whole conversation when the selected turn is its last one', async () => {
    const client = createClientFixture();
    client.setMessages([
      { info: { id: 'msg-user-selected', role: 'user' }, parts: [] },
      { info: { id: 'msg-answer-kept', role: 'assistant' }, parts: [] },
    ]);
    const runtime = createOpenCodeServerRuntime({
      ctx: createContextFixture().ctx,
      directory: '/repo',
      happierSessionId: 'happy-child',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.openSession({
      kind: 'fork',
      source: {
        providerSessionId: 'ses-parent',
        providerCheckpoint: {
          kind: 'opencode_incoming_message_id',
          messageId: 'msg-user-selected',
        },
      },
    })).resolves.toBe('ses-forked');

    expect(client.sessionFork).toHaveBeenCalledWith({ sessionId: 'ses-parent' });
  });

  it('refuses a historical fork whose selected turn is no longer in the conversation', async () => {
    const client = createClientFixture();
    client.setMessages([
      { info: { id: 'msg-user-other', role: 'user' }, parts: [] },
      { info: { id: 'msg-answer-kept', role: 'assistant' }, parts: [] },
    ]);
    const runtime = createOpenCodeServerRuntime({
      ctx: createContextFixture().ctx,
      directory: '/repo',
      happierSessionId: 'happy-child',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.openSession({
      kind: 'fork',
      source: {
        providerSessionId: 'ses-parent',
        providerCheckpoint: {
          kind: 'opencode_incoming_message_id',
          messageId: 'msg-user-selected',
        },
      },
    })).rejects.toMatchObject({ code: 'agent_session_fork_unavailable', data: { effectAttempted: false } });

    expect(client.sessionFork).not.toHaveBeenCalled();
  });

  it.each([
    { missingId: 'ses-saved', status: 404, code: 'codex_continuation_unreachable' },
    { missingId: 'ses-other', status: 404, code: 'opencode_server_request_failed' },
    { missingId: null, status: 404, code: 'opencode_server_request_failed' },
    { missingId: null, status: 503, code: 'opencode_server_request_failed' },
  ])('keeps the native resume outcome for HTTP $status with missing id $missingId', async ({ missingId, status, code }) => {
    const body = missingId ? { name: 'NotFoundError', data: { message: 'Session not found: ' + missingId } } : null;
    const client = createOpenCodeServerClient({
      dialect: 'v1',
      transport: {
        fetch: async () => { throw new Error('SSE is outside this failed resume'); },
        request: async () => ({
          ok: false,
          status,
          headers: {},
          text: async () => body ? JSON.stringify(body) : 'Not found',
          json: async () => body,
          arrayBuffer: async () => new ArrayBuffer(0),
        }),
      },
    });
    const runtime = createOpenCodeServerRuntime({
      ctx: createContextFixture().ctx,
      directory: '/repo',
      happierSessionId: 'happy-session',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });
    await expect(runtime.openSession({ kind: 'resume', providerSessionId: 'ses-saved' }))
      .rejects.toMatchObject({ code });
  });

  it.each([
    { status: 404, code: 'agent_session_fork_unavailable' },
    { status: 503, code: 'opencode_server_request_failed' },
  ])('preserves the historical source lookup outcome before a fork effect (HTTP $status)', async ({ status, code }) => {
    const request = vi.fn(async () => ({
      ok: false,
      status,
      headers: {},
      text: async () => '',
      json: async () => null,
      arrayBuffer: async () => new ArrayBuffer(0),
    }));
    const client = createOpenCodeServerClient({
      dialect: 'v2',
      transport: {
        fetch: async () => { throw new Error('SSE is outside the fork operation'); },
        request,
      },
    });
    const runtime = createOpenCodeServerRuntime({
      ctx: createContextFixture().ctx,
      directory: '/repo',
      happierSessionId: 'happy-child',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.openSession({
      kind: 'fork',
      source: {
        providerSessionId: 'ses-parent',
        providerCheckpoint: {
          kind: 'opencode_incoming_message_id',
          messageId: 'msg-user-selected',
        },
      },
    })).rejects.toMatchObject({ code, ...(status === 404 ? { data: { effectAttempted: false } } : {}) });

    expect(request.mock.calls).toEqual([[expect.objectContaining({
      method: 'GET',
      url: '/api/session/ses-parent/message?order=asc',
    })]]);
    expect(runtime.readSessionIdentity()).toEqual({ sessionId: null });
  });

  it('resumes the exact provider session without creating or forking another identity', async () => {
    const client = createClientFixture();
    const runtime = createOpenCodeServerRuntime({
      ctx: createContextFixture().ctx,
      directory: '/repo',
      happierSessionId: 'happy-resume',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      permissionMode: 'plan',
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.openSession({
      kind: 'resume',
      providerSessionId: 'ses-existing',
    })).resolves.toBe('ses-existing');

    expect(runtime.readSessionIdentity()).toEqual({ sessionId: 'ses-existing' });
    expect(client.sessionCreate).not.toHaveBeenCalled();
    expect(client.sessionFork).not.toHaveBeenCalled();
    expect(client.sessionUpdatePermissions).toHaveBeenCalledWith({
      sessionId: 'ses-existing',
      permissions: expect.any(Array),
    });
  });

  it.each([
    { status: 404, body: { _tag: 'SessionNotFoundError', sessionID: 'ses-saved' }, missing: true },
    { status: 404, body: { _tag: 'SessionNotFoundError', sessionID: 'ses-other' }, missing: false },
    { status: 404, body: { _tag: 'MessageNotFoundError', sessionID: 'ses-saved', messageID: 'msg-saved' }, missing: false },
    { status: 404, body: null, missing: false },
    { status: 503, body: { _tag: 'SessionNotFoundError', sessionID: 'ses-saved' }, missing: false },
  ])('classifies a V2 resume refusal for HTTP $status with body $body', async ({ status, body, missing }) => {
    const request = vi.fn(async () => ({
      ok: false,
      status,
      headers: {},
      text: async () => body ? JSON.stringify(body) : 'Not found',
      json: async () => body,
      arrayBuffer: async () => new ArrayBuffer(0),
    }));
    const client = createOpenCodeServerClient({
      dialect: 'v2',
      transport: {
        fetch: async () => { throw new Error('SSE is outside this failed resume'); },
        request,
      },
    });
    const runtime = createOpenCodeServerRuntime({
      ctx: createContextFixture().ctx,
      directory: '/repo',
      happierSessionId: 'happy-session',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.openSession({ kind: 'resume', providerSessionId: 'ses-saved' })).rejects.toMatchObject(
      missing ? { code: 'codex_continuation_unreachable', data: { effectAttempted: false } }
        : { code: 'opencode_server_request_failed' },
    );
    expect(request.mock.calls).toEqual([[expect.objectContaining({ method: 'PATCH', url: '/api/session/ses-saved' })]]);
  });

  it('observes only provider-native child sessions of the current OpenCode session', async () => {
    const observations: unknown[] = [];
    const { ctx } = createContextFixture({
      onSubagentObservation: async (observation) => {
        observations.push(observation);
        return observation;
      },
    });
    const runtime = await createStartedRuntime({ ctx });

    await runtime.handleProviderEvent({
      payload: {
        type: 'session.created',
        properties: {
          sessionID: 'child / Session-01',
          info: {
            id: 'child / Session-01',
            parentID: 'ses-1',
            title: 'Inspect the runtime',
            agent: 'explore',
          },
        },
      },
    });
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.created',
        properties: {
          sessionID: 'top-level-session',
          info: { id: 'top-level-session', title: 'Top level' },
        },
      },
    });
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.created',
        properties: {
          sessionID: 'other-child',
          info: { id: 'other-child', parentID: 'some-other-parent', title: 'Unrelated' },
        },
      },
    });

    expect(observations).toEqual([{
      observationId: 'child / Session-01',
      status: 'running',
      nativeChild: {
        agentKind: 'explore',
        vendorSessionId: 'child / Session-01',
        label: 'Inspect the runtime',
        sidechainId: 'child / Session-01',
      },
      detail: { parentProviderSessionId: 'ses-1' },
    }]);
  });

  it('reconciles current OpenCode V2 child sessions when the provider connection is established', async () => {
    const observations: unknown[] = [];
    const { ctx } = createContextFixture({
      onSubagentObservation: async (observation) => {
        observations.push(observation);
        return observation;
      },
    });
    const client = createClientFixture();
    client.sessionChildInventory.mockResolvedValue([
      {
        info: { id: 'child-running', parentID: 'ses-1', title: 'Running child' },
        status: 'running',
      },
      {
        info: { id: 'child-completed', parentID: 'ses-1', title: 'Completed child' },
        status: 'completed',
      },
      {
        info: { id: 'top-level', title: 'Top level' },
        status: 'completed',
      },
      {
        info: { id: 'unrelated-child', parentID: 'other-parent', title: 'Unrelated' },
        status: 'running',
      },
    ]);
    const runtime = await createStartedRuntime({ ctx, client });

    await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

    expect(client.sessionChildInventory).toHaveBeenCalledWith({ parentSessionId: 'ses-1' });
    expect(observations).toEqual([
      expect.objectContaining({ observationId: 'child-running', status: 'running' }),
      expect.objectContaining({ observationId: 'child-completed', status: 'completed' }),
    ]);
  });

  it('reconciles a provider-native child from task metadata without parsing task prose', async () => {
    const observations: unknown[] = [];
    const { ctx } = createContextFixture({
      onSubagentObservation: async (observation) => {
        observations.push(observation);
        return observation;
      },
    });
    const client = createClientFixture();
    client.sessionChildInventory.mockResolvedValue([
      {
        info: { id: 'child-exact', parentID: 'ses-1', title: 'Exact child' },
        status: 'completed',
      },
      {
        info: { id: 'child-sibling', parentID: 'ses-1', title: 'Sibling' },
        status: 'running',
      },
    ]);
    const runtime = await createStartedRuntime({ ctx, client });

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-parent',
            callID: 'call-task',
            tool: 'task',
            state: {
              status: 'completed',
              output: 'arbitrary prose that carries no lifecycle authority',
              metadata: { sessionId: 'child-exact' },
            },
          },
        },
      },
    });

    expect(observations).toEqual([
      expect.objectContaining({ observationId: 'child-exact', status: 'completed' }),
    ]);
  });

  it('keeps an asynchronously launched background child running when its parent tool call completes', async () => {
    const observations: unknown[] = [];
    const { ctx } = createContextFixture({
      onSubagentObservation: async (observation) => {
        observations.push(observation);
        return observation;
      },
    });
    const client = createClientFixture();
    client.sessionChildInventory.mockResolvedValue([{
      info: { id: 'background-child', parentID: 'ses-1', title: 'Background child' },
      status: null,
    }]);
    const runtime = await createStartedRuntime({ ctx, client });

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-parent',
            callID: 'call-background-task',
            tool: 'task',
            state: {
              status: 'completed',
              output: 'launch acknowledged',
              metadata: { sessionId: 'background-child', background: true },
            },
          },
        },
      },
    });

    expect(observations).toEqual([
      expect.objectContaining({ observationId: 'background-child', status: 'running' }),
    ]);
  });

  it.each(['metadata-first', 'part-first'] as const)('keeps child native internals out of assistant output with %s delivery', async (order) => {
    const { ctx, harness } = createContextFixture({ onSubagentObservation: async value => value });
    const runtime = await createStartedRuntime({ ctx, harness });
    const nativeRuntime = createNativeSessionRuntimeForTest(runtime);
    const events: AgentSessionRuntimeEvent[] = [];
    nativeRuntime.watch(event => events.push(AgentSessionRuntimeEventSchema.parse(event)));
    await runtime.handleProviderEvent({ type: 'session.created', properties: {
      sessionID: 'internal-child', info: { id: 'internal-child', parentID: 'ses-1' },
    } });
    // Synthetic native-schema variants: the ordinary HTTP capture does not contain
    // child compaction, system, or hidden records. Keep the provider classifier real.
    const messages = [
      { id: 'summary', role: 'assistant', summary: true },
      { id: 'system', role: 'system' },
      { id: 'hidden', role: 'assistant', hidden: true },
      { id: 'visible', role: 'assistant' },
    ];
    for (const info of messages) {
      const metadata = { type: 'message.updated', properties: { info: { ...info, sessionID: 'internal-child' } } };
      const part = { type: 'message.part.updated', properties: { part: {
        id: `part-${info.id}`, messageID: info.id, sessionID: 'internal-child', type: 'text', text: info.id,
      } } };
      for (const event of order === 'metadata-first' ? [metadata, part] : [part, metadata]) {
        await runtime.handleProviderEvent(event);
      }
    }
    await runtime.handleProviderEvent({ type: 'message.part.updated', properties: { part: {
      id: 'reasoning-part', messageID: 'visible', sessionID: 'internal-child', type: 'reasoning', text: 'private reasoning',
    } } });
    await runtime.handleProviderEvent({ type: 'message.part.updated', properties: { part: {
      id: 'hidden-part', messageID: 'visible', sessionID: 'internal-child', type: 'text', text: 'hidden part', synthetic: true,
    } } });
    await runtime.handleProviderEvent({ type: 'message.part.delta', properties: {
      partID: 'hidden-part', messageID: 'visible', sessionID: 'internal-child', partType: 'text', delta: 'hidden delta',
    } });
    await runtime.handleProviderEvent({ type: 'session.idle', properties: { sessionID: 'internal-child', executionOutcome: 'succeeded' } });
    expect(events.filter(event => event.kind === 'transcript-message-committed')).toEqual([
      expect.objectContaining({ role: 'assistant', text: 'visible', sidechainId: 'internal-child' }),
      expect.objectContaining({ role: 'reasoning', text: 'private reasoning', sidechainId: 'internal-child' }),
    ]);
  });

  it.each(['v1', 'v2'] as const)('groups consecutive %s child reasoning and closes the group at a child tool', async (version) => {
    const { ctx, harness } = createContextFixture({ onSubagentObservation: async value => value });
    const runtime = await createStartedRuntime({ ctx, harness });
    const nativeRuntime = createNativeSessionRuntimeForTest(runtime);
    const events: AgentSessionRuntimeEvent[] = [];
    nativeRuntime.watch(event => events.push(AgentSessionRuntimeEventSchema.parse(event)));
    const childId = 'thinking-child';
    await runtime.handleProviderEvent({ type: 'session.created', properties: {
      sessionID: childId, info: { id: childId, parentID: 'ses-1' },
    } });
    const emitThought = async (id: string, text: string) => {
      if (version === 'v2') {
        const part = { sessionID: childId, assistantMessageID: id, ordinal: 0 };
        await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.reasoning.delta', { ...part, delta: text }));
        await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.reasoning.ended', { ...part, text }));
      } else {
        await runtime.handleProviderEvent({ type: 'message.part.delta', properties: {
          sessionID: childId, messageID: id, partID: id + '-thought', partType: 'reasoning', delta: text,
        } });
      }
    };
    await emitThought('first', 'First\n\n');
    await emitThought('second', 'Second');
    await runtime.handleProviderEvent({ type: 'message.part.created', properties: { part: {
      id: 'child-tool', type: 'tool', sessionID: childId, messageID: 'second', callID: 'call',
      tool: 'bash', state: { status: 'running', input: { command: 'pwd' } },
    } } });
    if (version === 'v2') {
      expect(events.filter(event => event.kind === 'transcript-message-committed' || event.kind === 'tool-call')).toEqual([
        expect.objectContaining({ kind: 'transcript-message-committed', role: 'reasoning', text: 'First\n\nSecond' }),
        expect.objectContaining({ kind: 'tool-call', toolCallId: 'call' }),
      ]);
    }
    // The classification for the second thought arrives after the tool.
    await runtime.handleProviderEvent({ type: 'message.updated', properties: {
      info: { id: 'second', sessionID: childId, role: 'assistant' },
    } });
    await emitThought('third', 'Third');
    await runtime.handleProviderEvent({ type: 'session.idle', properties: { sessionID: childId, executionOutcome: 'succeeded' } });

    expect(events.filter(event => event.kind === 'transcript-message-committed' && event.role === 'reasoning')).toEqual([
      expect.objectContaining({ text: 'First\n\nSecond', sidechainId: childId }),
      expect.objectContaining({ text: 'Third', sidechainId: childId }),
    ]);
  });

  it.each(['succeeded', 'failed', 'interrupted'] as const)('routes late child output and attention and terminal %s without opening the parent turn', async (outcome) => {
    const observations: unknown[] = [];
    const { ctx, runtimeEvents, harness } = createContextFixture({ onSubagentObservation: async (value) => { observations.push(value); return value; } });
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness, dialect: 'v2' });
    const nativeEvents: AgentSessionRuntimeEvent[] = [];
    const nativeRuntime = createNativeSessionRuntimeForTest(runtime);
    nativeRuntime.watch((event) => nativeEvents.push(AgentSessionRuntimeEventSchema.parse(event)));
    const created = normalizeOpenCodeV2Event('session.created', { sessionID: 'late-child', parentID: 'ses-1', title: 'Late child' });
    await runtime.handleProviderEvent({ payload: { type: created.type, properties: created.properties } });
    client.sessionChildInventory.mockResolvedValue([{ info: { id: 'late-child', parentID: 'ses-1' }, status: 'running' }]);
    runtime.beginTurnLifecycle('parent-launch-turn');
    const launch = { sessionID: 'ses-1', assistantMessageID: 'parent-tool-message', id: 'native-launch' };
    for (const [type, data] of [
      ['session.tool.input.started', { ...launch, name: 'subagent' }],
      ['session.tool.called', { ...launch, input: { agent: 'explore', prompt: 'Work', background: true }, executed: true }],
      ['session.tool.progress', { ...launch, metadata: { sessionID: 'late-child', status: 'running' } }],
    ] as const) {
      const normalized = normalizeOpenCodeV2Event(type, data);
      await runtime.handleProviderEvent({ payload: { type: normalized.type, properties: normalized.properties } });
    }
    expect(nativeEvents).toContainEqual(expect.objectContaining({ kind: 'tool-call', toolCallId: 'native-launch', toolName: 'subagent', input: { agent: 'explore', prompt: 'Work', background: true } }));
    expect(nativeEvents.find((event) => event.kind === 'tool-call' && event.toolCallId === 'native-launch')).not.toHaveProperty('turnId');
    await runtime.cancelTurn();
    const parentTurnEvents = runtimeEvents.filter((value) => value.kind.startsWith('turn-'));
    const launchAck = normalizeOpenCodeV2Event('session.tool.success', { ...launch,
      content: [{ type: 'text', text: 'launch acknowledged' }], metadata: { sessionID: 'late-child', status: 'running' }, executed: true });
    await runtime.handleProviderEvent({ payload: { type: launchAck.type, properties: launchAck.properties } });
    expect(nativeEvents).toContainEqual(expect.objectContaining({ kind: 'tool-result', toolCallId: 'native-launch' }));
    expect(nativeEvents.find((event) => event.kind === 'tool-result' && event.toolCallId === 'native-launch')).not.toHaveProperty('turnId');
    await runtime.handleProviderEvent({ payload: { type: 'message.part.updated', properties: { part: {
      id: 'late-part', type: 'text', sessionID: 'late-child', messageID: 'legacy-child-message', text: 'Legacy child output',
    } } } });
    await runtime.handleProviderEvent({ payload: { type: 'question.asked', properties: {
      id: 'child-question', sessionID: 'late-child', questions: [{ question: 'Continue?', options: [] }],
    } } });
    expect(client.questionReject).toHaveBeenCalledWith({ sessionId: 'late-child', requestId: 'child-question' });
    await runtime.handleProviderEvent({ payload: { type: 'permission.asked', properties: {
      id: 'child-permission', sessionID: 'late-child', permission: 'bash', patterns: ['echo child'],
    } } });
    expect(client.permissionReply).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'late-child', requestId: 'child-permission', reply: 'once' }));
    const textEnded = normalizeOpenCodeV2Event('session.text.ended', {
      sessionID: 'late-child', assistantMessageID: 'late-message', ordinal: 0, text: 'Late child output',
    });
    await runtime.handleProviderEvent({ payload: { type: textEnded.type, properties: textEnded.properties } });
    expect(nativeEvents).toContainEqual(expect.objectContaining({ kind: 'transcript-message-committed', text: 'Late child output', sidechainId: 'late-child' }));
    const childTool = { sessionID: 'late-child', assistantMessageID: 'child-tool-message', id: 'child-native-tool' };
    for (const [type, data] of [
      ['session.tool.input.started', { ...childTool, name: 'bash' }],
      ['session.tool.called', { ...childTool, input: { command: 'echo child' }, executed: true }],
      ['session.tool.success', { ...childTool, content: [{ type: 'text', text: 'child tool output' }], executed: true }],
    ] as const) {
      const normalized = normalizeOpenCodeV2Event(type, data);
      await runtime.handleProviderEvent({ payload: { type: normalized.type, properties: normalized.properties } });
    }
    expect(runtimeEvents).toContainEqual(expect.objectContaining({ kind: 'transcript-agent-message-committed',
      body: expect.objectContaining({ type: 'tool-result', callId: 'child-native-tool', output: 'child tool output', sidechainId: 'late-child' }) }));
    for (const delta of [' Partial ', 'child', ' child ']) {
      const normalized = normalizeOpenCodeV2Event('session.text.delta', {
        sessionID: 'late-child', assistantMessageID: 'unfinished-child-message', ordinal: 0, delta,
      });
      await runtime.handleProviderEvent({ payload: { type: normalized.type, properties: normalized.properties } });
    }
    if (outcome === 'failed') {
      const truncated = {
        id: 'child-truncated', role: 'assistant', sessionID: 'late-child', finish: 'length',
        time: { created: 1_010, completed: 1_020 },
      };
      await runtime.handleProviderEvent({ payload: { type: 'message.updated', properties: { info: truncated } } });
      expect(observations.at(-1)).toEqual(expect.objectContaining({ observationId: 'late-child', status: 'running' }));
      client.sessionMessages.mockResolvedValue([{ info: truncated }]);
      await runtime.handleProviderEvent({ payload: { type: 'session.idle', properties: { sessionID: 'late-child' } } });
      expect(observations.at(-1)).toEqual(expect.objectContaining({ observationId: 'late-child', status: 'running' }));
    }
    client.sessionMessages.mockResolvedValue(normalizeOpenCodeV2Messages([
      { id: 'late-user', type: 'user', text: 'Work' },
      { id: 'late-message', type: 'assistant', finish: 'stop', content: [{ type: 'text', text: 'Late child output' }], time: { created: 1, completed: 2 } },
      { id: 'late-idle', type: 'idle', outcome, ...(outcome === 'failed' ? { error: { type: 'provider.no-route', message: 'Child failed' } } : {}) },
    ], 'late-child'));
    const terminal = normalizeOpenCodeV2Event(`session.execution.${outcome}`, { sessionID: 'late-child', reason: 'user', error: { message: 'Child failed' } });
    await runtime.handleProviderEvent({ payload: { type: terminal.type, properties: terminal.properties } });
    expect(observations.at(-1)).toEqual(expect.objectContaining({ observationId: 'late-child',
      status: outcome === 'succeeded' ? 'completed' : outcome === 'failed' ? 'failed' : 'aborted' }));
    expect(runtimeEvents).toContainEqual(expect.objectContaining({ kind: 'transcript-agent-message-committed',
      body: expect.objectContaining({ message: 'Late child output', sidechainId: 'late-child' }) }));
    expect(nativeEvents).toContainEqual(expect.objectContaining({ kind: 'transcript-message-committed',
      text: ' Partial child child ', sidechainId: 'late-child' }));
    expect(nativeEvents).toContainEqual(expect.objectContaining({ kind: 'tool-result', toolCallId: 'child-native-tool',
      output: 'child tool output', sidechainId: 'late-child' }));
    expect(runtimeEvents.filter((value) => value.kind.startsWith('turn-'))).toEqual(parentTurnEvents);
    // Replayed launch ACK cannot revive a child with a later authoritative terminal event.
    client.sessionChildInventory.mockResolvedValue([{ info: { id: 'late-child', parentID: 'ses-1' }, status: 'completed' }]);
    await runtime.handleProviderEvent({ payload: { type: 'message.part.updated', properties: { part: {
      type: 'tool', sessionID: 'ses-1', messageID: 'parent-tool-message', callID: 'native-launch', tool: 'subagent',
      state: { status: 'completed', metadata: { sessionID: 'late-child', status: 'running' } },
    } } } });
    expect(observations.at(-1)).toEqual(expect.objectContaining({ status: outcome === 'succeeded' ? 'completed' : outcome === 'failed' ? 'failed' : 'aborted' }));
    expect(nativeEvents.filter((event) => event.kind === 'tool-call' && event.toolCallId === 'native-launch')).toHaveLength(1);
    // The launch acknowledgement is not the child's outcome; its one real result follows and says why it failed.
    const launchResults = nativeEvents.flatMap((event) => event.kind === 'tool-result' && event.toolCallId === 'native-launch' ? [event] : []);
    expect(launchResults).toHaveLength(2);
    expect(isAsyncSubAgentLaunchToolResult(launchResults[0]?.output)).toBe(true);
    expect(isAsyncSubAgentLaunchToolResult(launchResults[1]?.output)).toBe(false);
    expect(launchResults[1]).toEqual(expect.objectContaining(outcome === 'succeeded'
      ? { output: expect.objectContaining({ output: 'Late child output', status: 'completed' }) }
      : { isError: true, output: expect.objectContaining(outcome === 'failed'
        ? { error: { type: 'provider.no-route', message: 'Child failed' }, status: 'failed' } : { status: 'aborted' }) }));
    await runtime.handleProviderEvent({ payload: { type: 'session.idle', properties: { sessionID: 'unrelated-child', executionOutcome: 'succeeded' } } });
    expect(observations.some((value) => (value as { observationId: string }).observationId === 'unrelated-child')).toBe(false);
  });

  it.each([
    ['a second message goes to the running child', ['first-launch', 'second-launch'], false],
    ['the child ends before its launch is confirmed', ['first-launch'], true],
  ] as const)('ends every launch card of a background child when %s', async (_label, launches, endsFirst) => {
    const { ctx, harness } = createContextFixture({ onSubagentObservation: async value => value });
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness, dialect: 'v2' });
    const events: AgentSessionRuntimeEvent[] = [];
    createNativeSessionRuntimeForTest(runtime).watch(event => events.push(AgentSessionRuntimeEventSchema.parse(event)));
    const send = async (type: string, data: Record<string, unknown>) => {
      const event = normalizeOpenCodeV2Event(type, data);
      await runtime.handleProviderEvent({ payload: { type: event.type, properties: event.properties } });
    };
    const info = { id: 'shared-child', parentID: 'ses-1' };
    const metadata = { sessionID: 'shared-child', status: 'running' };
    await send('session.created', { sessionID: 'shared-child', parentID: 'ses-1' });
    client.sessionChildInventory.mockResolvedValue([{ info, status: 'running' }]);
    client.sessionMessages.mockResolvedValue(normalizeOpenCodeV2Messages([
      { id: 'child-answer', type: 'assistant', finish: 'stop', content: [{ type: 'text', text: 'Child answer' }], time: { created: 1, completed: 2 } },
      { id: 'child-idle', type: 'idle', outcome: 'succeeded' },
    ], 'shared-child'));
    runtime.beginTurnLifecycle('parent-turn');
    const end = async () => {
      client.sessionChildInventory.mockResolvedValue([{ info, status: 'completed' }]);
      await send('session.execution.succeeded', { sessionID: 'shared-child' });
    };
    for (const id of launches) {
      const launch = { sessionID: 'ses-1', assistantMessageID: `message-${id}`, id };
      await send('session.tool.input.started', { ...launch, name: 'subagent' });
      await send('session.tool.called', { ...launch, input: { agent: 'explore', prompt: 'Work' }, executed: true });
      await send('session.tool.progress', { ...launch, metadata });
      if (endsFirst) await end();
      await send('session.tool.success', { ...launch, content: [{ type: 'text', text: 'launched' }], metadata, executed: true });
    }
    if (!endsFirst) await end();
    for (const id of launches) {
      const results = events.flatMap(event => event.kind === 'tool-result' && event.toolCallId === id ? [event.output] : []);
      expect(results.filter(output => !isAsyncSubAgentLaunchToolResult(output))).toEqual([
        expect.objectContaining({ output: 'Child answer', status: 'completed' }),
      ]);
    }
  });

  it.each([
    { dialect: 'v2', missed: 'its end', outcome: null, status: 'aborted' },
    { dialect: 'v1', missed: 'its end', outcome: null, status: 'aborted' },
    { dialect: 'v1', missed: 'its end', outcome: 'stop', status: 'completed' },
    { dialect: 'v1', missed: 'nothing, it still runs', outcome: null, status: 'running' },
    { dialect: 'v1', missed: 'nothing, it goes idle without a result', outcome: null, status: 'aborted' },
  ] as const)('shows a $dialect background child as $status after a reconnect missed $missed', async ({ dialect, missed, outcome, status }) => {
    const observations: unknown[] = [];
    const { ctx, harness } = createContextFixture({ onSubagentObservation: async (value) => { observations.push(value); return value; } });
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness, dialect });
    const events: AgentSessionRuntimeEvent[] = [];
    createNativeSessionRuntimeForTest(runtime).watch(event => events.push(AgentSessionRuntimeEventSchema.parse(event)));
    const info = { id: 'quiet-child', parentID: 'ses-1' };
    client.sessionChildInventory.mockResolvedValue(dialect === 'v2' ? [{ info, status: 'running' }] : null);
    await runtime.handleProviderEvent({ payload: { type: 'session.created', properties: { sessionID: info.id, info } } });
    runtime.beginTurnLifecycle('parent-turn');
    await runtime.handleProviderEvent({ payload: { type: 'message.part.updated', properties: { part: {
      type: 'tool', sessionID: 'ses-1', messageID: 'launch-message', callID: 'quiet-launch', tool: 'task',
      state: { status: 'completed', input: { prompt: 'Work' }, output: 'launched',
        metadata: { sessionId: info.id, background: true, status: 'running' } },
    } } } });
    if (dialect === 'v2') client.sessionChildInventory.mockResolvedValue([{ info, status: null }]);
    vi.mocked(client.sessionStatus).mockImplementation(async input => (
      { type: input.sessionId === info.id && missed.includes('still runs') ? 'busy' : 'idle' }
    ));
    client.sessionMessages.mockImplementation(async input => input.sessionId !== info.id ? [] : [{
      info: { id: 'child-answer', sessionID: info.id, role: 'assistant', time: outcome ? { created: 1, completed: 2 } : { created: 1 }, ...(outcome ? { finish: outcome } : {}) },
      parts: [{ id: 'child-text', sessionID: info.id, messageID: 'child-answer', type: 'text', text: 'Child words' }],
    }]);
    await runtime.handleProviderEvent({ payload: missed.includes('goes idle')
      ? { type: 'session.idle', properties: { sessionID: info.id } }
      : { type: 'server.connected', properties: {} } });

    expect(observations.at(-1)).toEqual(expect.objectContaining({ observationId: info.id, status }));
    const results = events.flatMap(event => event.kind === 'tool-result' && event.toolCallId === 'quiet-launch'
      && !isAsyncSubAgentLaunchToolResult(event.output) ? [event.output] : []);
    expect(results).toEqual(status === 'running' ? [] : [expect.objectContaining({ status,
      output: status === 'completed' ? 'Child words' : expect.stringMatching(/recorded no result[\s\S]*Child words/) })]);
  });

  it.each([
    { dialect: 'v1', launch: 'background', child: 'ended', status: 'completed' },
    { dialect: 'v2', launch: 'background', child: 'ended', status: 'completed' },
    { dialect: 'v1', launch: 'background', child: 'left no result', status: 'aborted' },
    { dialect: 'v2', launch: 'background', child: 'left no result', status: 'aborted' },
    { dialect: 'v1', launch: 'foreground', child: 'left no result', status: 'aborted' },
    { dialect: 'v1', launch: 'background', child: 'still runs', status: null },
  ] as const)('answers a $dialect $launch launch of an earlier Session process whose child $child', async ({ dialect, launch, child, status }) => {
    const observations: unknown[] = [];
    const { ctx } = createContextFixture({ onSubagentObservation: async (value) => { observations.push(value); return value; } });
    const client = createClientFixture();
    let running = child === 'still runs';
    let ended = child === 'ended';
    const info = { id: 'earlier-child', parentID: 'ses-1' };
    client.sessionStatus.mockImplementation(async () => ({ type: running ? 'busy' : 'idle' }));
    if (dialect === 'v2') client.sessionChildInventory.mockResolvedValue([{ info, status: ended ? 'completed' : null }]);
    client.sessionMessages.mockImplementation(async input => input.sessionId === info.id ? [{
      info: { id: 'child-answer', sessionID: info.id, role: 'assistant', time: ended ? { created: 1, completed: 2 } : { created: 1 }, ...(ended ? { finish: 'stop' } : {}) },
      parts: [{ id: 'child-text', sessionID: info.id, messageID: 'child-answer', type: 'text', text: 'Child words' }],
    }] : [
      { info: { id: 'parent-user', sessionID: 'ses-1', role: 'user', time: { created: 1 } }, parts: [{ id: 'p', type: 'text', text: 'Go' }] },
      { info: { id: 'parent-answer', sessionID: 'ses-1', role: 'assistant', time: { created: 1 } }, parts: [{
        type: 'tool', id: 'launch-part', sessionID: 'ses-1', messageID: 'parent-answer', callID: 'earlier-launch', tool: 'task',
        state: launch === 'background'
          ? { status: 'completed', input: { prompt: 'Work' }, output: 'launched', metadata: { sessionId: info.id, background: true, status: 'running' } }
          : { status: 'running', input: { prompt: 'Work' }, metadata: { sessionId: info.id } },
      }] },
      // The message that resumed the Session, and what its own turn has already launched.
      { info: { id: 'new-user', sessionID: 'ses-1', role: 'user', time: { created: Date.now() } }, parts: [{ id: 'n', type: 'text', text: 'Go on' }] },
      { info: { id: 'new-answer', sessionID: 'ses-1', role: 'assistant', time: { created: Date.now() } }, parts: [{
        type: 'tool', id: 'new-launch-part', sessionID: 'ses-1', messageID: 'new-answer', callID: 'new-launch', tool: 'task',
        state: { status: 'running', input: { prompt: 'Work' }, metadata: { sessionId: 'new-child' } },
      }] },
    ]);
    const runtime = createOpenCodeServerRuntime({
      ctx, directory: '/repo', happierSessionId: 'happy-session-1', baseUrl: 'http://127.0.0.1:49196', client, dialect,
      mcpRegistration: readyMcpRegistration, mcpProjection: emptyMcpProjection,
    }) as RuntimeWithProviderEvents;
    const events: OpenCodeRuntimeEvent[] = [];
    runtime.subscribeRuntimeEvents(event => { events.push(event); });
    await runtime.openSession({ kind: 'resume', providerSessionId: 'ses-1' });
    const connect = () => runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
    const launchEvents = () => events.filter(event => (event.kind === 'tool-call' || event.kind === 'tool-result') && event.toolCallId === 'earlier-launch');
    await connect();
    await connect();
    expect(observations.at(-1)).toEqual(expect.objectContaining({ observationId: info.id, status: status ?? 'running' }));
    expect(observations).not.toContainEqual(expect.objectContaining({ observationId: 'new-child' }));
    if (status === null) {
      expect(launchEvents()).toEqual([]);
      running = false;
      ended = true;
      await runtime.handleProviderEvent({ payload: { type: 'session.idle', properties: { sessionID: info.id } } });
    }
    expect(launchEvents()).toEqual([expect.objectContaining({ kind: 'tool-result', output: expect.objectContaining({
      status: status ?? 'completed',
      output: status === 'aborted' ? expect.stringMatching(/recorded no result[\s\S]*Child words/) : 'Child words',
    }) })]);
  });

  it.each(['completed', 'error'] as const)('recovers only the exact pending native launch from passive history (%s)', async (status) => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });
    const identity = { sessionID: 'ses-1', assistantMessageID: 'pending-launch-message', id: 'pending-launch' };
    const metadata = { sessionID: 'native-child', status: 'running' };
    for (const [type, data] of [
      ['session.tool.input.started', { ...identity, name: 'subagent' }],
      ['session.tool.called', { ...identity, input: { prompt: 'Work' }, executed: true }],
      ['session.tool.progress', { ...identity, metadata }],
    ] as const) {
      const normalized = normalizeOpenCodeV2Event(type, data);
      await runtime.handleProviderEvent({ payload: { type: normalized.type, properties: normalized.properties } });
    }
    expect(runtimeEvents).toContainEqual(expect.objectContaining({ kind: 'tool-call', toolCallId: identity.id }));
    const part = { type: 'tool', id: identity.id, name: 'subagent', state: { status, metadata, input: { prompt: 'Work' },
      ...(status === 'completed' ? { content: [{ type: 'text', text: 'Child started' }] } : {
        error: { type: 'tool.execution', message: 'Launch failed' },
      }) } };
    client.setMessages(normalizeOpenCodeV2Messages([
      { type: 'assistant', id: 'previous-message', content: [
        { ...part, state: { status: 'error', error: 'Stale launch' } },
      ] },
      { type: 'assistant', id: identity.assistantMessageID, content: [
        { ...part, id: 'unobserved-launch' }, part,
      ] },
    ], identity.sessionID));
    await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
    await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
    expect(runtimeEvents.filter((event) => event.kind === 'tool-result')).toEqual([
      expect.objectContaining({ kind: 'tool-result', toolCallId: identity.id, output: expect.objectContaining(
        status === 'completed' ? { output: 'Child started' } : { error: { type: 'tool.execution', message: 'Launch failed' } },
      ), ...(status === 'error' ? { isError: true } : {}) }),
    ]);
    expect(runtimeEvents.filter((event) => event.kind === 'tool-call')).toHaveLength(1);
    expect(runtimeEvents.filter((event) => event.kind.startsWith('turn-'))).toEqual([]);
  });

  it.each([
    { source: 'idle history', change: 'restart' },
    { source: 'launch inventory', change: 'restart' },
    { source: 'idle history', change: 'follow-up launch' },
    { source: 'launch inventory', change: 'follow-up launch' },
  ] as const)('ignores stale $source after a native child receives a $change', async ({ source, change }) => {
    const observations: unknown[] = [];
    const { ctx, harness } = createContextFixture({
      onSubagentObservation: async (value) => { observations.push(value); return value; },
    });
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });
    const childSessionId = 'resumed-child';
    const emitNative = async (type: string, data: Record<string, unknown>) => {
      const normalized = normalizeOpenCodeV2Event(type, { sessionID: childSessionId, ...data });
      await runtime.handleProviderEvent({ payload: { type: normalized.type, properties: normalized.properties } });
    };
    await emitNative('session.created', { parentID: 'ses-1', title: 'Child' });
    const childInfo = { id: childSessionId, parentID: 'ses-1', title: 'Child' };
    const readStarted = Promise.withResolvers<void>();
    const oldHistory = Promise.withResolvers<Awaited<ReturnType<typeof client.sessionMessages>>>();
    const oldInventory = Promise.withResolvers<Awaited<ReturnType<typeof client.sessionChildInventory>>>();
    if (source === 'idle history') {
      client.sessionMessages.mockImplementationOnce(async () => {
        readStarted.resolve();
        return oldHistory.promise;
      });
    } else {
      client.sessionChildInventory.mockImplementationOnce(async () => {
        readStarted.resolve();
        return oldInventory.promise;
      });
    }
    const oldObservation = source === 'idle history'
      ? runtime.handleProviderEvent({ payload: { type: 'session.idle', properties: { sessionID: childSessionId } } })
      : runtime.handleProviderEvent({ payload: { type: 'message.part.updated', properties: { part: {
        type: 'tool', sessionID: 'ses-1', messageID: 'msg-parent', callID: 'call-task', tool: 'subagent',
        state: { status: 'completed', metadata: { sessionID: childSessionId, status: 'running' } },
      } } } });
    await readStarted.promise;
    if (change === 'restart') {
      await emitNative('session.execution.succeeded', {});
      await emitNative('session.execution.started', {});
    } else {
      client.sessionChildInventory.mockResolvedValue([{ info: childInfo, status: 'running' }]);
      await runtime.handleProviderEvent({ payload: { type: 'message.part.updated', properties: { part: {
        type: 'tool', sessionID: 'ses-1', messageID: 'msg-followup', callID: 'call-followup', tool: 'subagent',
        state: { status: 'completed', metadata: { sessionID: childSessionId, status: 'running' } },
      } } } });
    }
    oldHistory.resolve([{ info: { role: 'idle', outcome: 'succeeded' } }]);
    oldInventory.resolve([{ info: childInfo, status: 'completed' }]);
    await oldObservation;
    await emitNative('session.execution.failed', { error: { message: 'New execution failed' } });

    expect(observations.filter((value) => (value as { status: string }).status !== 'running')).toEqual([
      ...(change === 'restart' ? [expect.objectContaining({ status: 'completed' })] : []),
      expect.objectContaining({ status: 'failed' }),
    ]);
  });

  it.each(['parent-cancel', 'child-terminal'] as const)('keeps a pending child question scoped to its own lifetime (%s)', async (boundary) => {
    const { ctx } = createContextFixture();
    let answer!: (value: Awaited<ReturnType<typeof ctx.ui.askQuestions>>) => void;
    let questionLifetime: 'turn' | 'occurrence' | undefined;
    let questionSignal: AbortSignal | undefined;
    vi.mocked(ctx.ui.askQuestions).mockImplementation((_request, options) => {
      questionLifetime = options?.lifetime;
      questionSignal = options?.signal;
      return new Promise((resolve) => { answer = resolve; });
    });
    let approve!: (value: Awaited<ReturnType<AgentRuntimeContext['services']['interactions']['requestApproval']>>) => void;
    let approvalLifetime: 'turn' | 'occurrence' | undefined;
    let approvalSignal: AbortSignal | undefined;
    let approvalOrigin: unknown;
    const requestApproval: AgentRuntimeContext['services']['interactions']['requestApproval'] = (request, options) => {
      approvalOrigin = request.nativeChoices?.origin;
      approvalLifetime = options?.lifetime;
      approvalSignal = options?.signal;
      return new Promise((resolve) => { approve = resolve; });
    };
    // The host SDK is a process boundary; keep the real provider context and approval cancellation adapter beneath it.
    const hostContext = { signal: ctx.abort.signal, services: {
      exec: ctx.exec, logger: ctx.logger, managedServices: ctx.managedServices, storage: ctx.storage,
      interactions: { askQuestions: ctx.ui.askQuestions, requestApproval },
    } } as unknown as AgentRuntimeContext;
    const providerContext = createOpenCodeRuntimeContext({ kind: 'create', sessionId: 'happy-session-1', cwd: '/repo' }, hostContext);
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx: { ...ctx, ui: providerContext.ui, sessions: {
      ...ctx.sessions, current: { ...ctx.sessions.current, permissions: providerContext.sessions.current.permissions },
    } }, client });
    runtime.beginTurnLifecycle('parent-turn');
    await runtime.handleProviderEvent({ payload: { type: 'session.created', properties: { info: { id: 'waiting-child', parentID: 'ses-1', title: 'Fixture Helper' } } } });
    const questionWork = runtime.handleProviderEvent({ payload: { type: 'question.asked', properties: {
      id: 'waiting-question', sessionID: 'waiting-child', questions: [{ question: 'Continue?', options: [] }],
    } } });
    const permissionWork = runtime.handleProviderEvent({ payload: { type: 'permission.asked', properties: {
      id: 'waiting-permission', sessionID: 'waiting-child', permission: 'bash', patterns: ['echo child'],
    } } });
    await flushMicrotasks();
    if (boundary === 'parent-cancel') await runtime.cancelTurn();
    else {
      const terminal = normalizeOpenCodeV2Event('session.execution.succeeded', { sessionID: 'waiting-child' });
      await runtime.handleProviderEvent({ payload: { type: terminal.type, properties: terminal.properties } });
      const resume = normalizeOpenCodeV2Event('session.execution.started', { sessionID: 'waiting-child' });
      await runtime.handleProviderEvent({ payload: { type: resume.type, properties: resume.properties } });
    }
    answer({ requestId: 'waiting-question', kind: 'questions', status: 'answered',
      answers: { 'waiting-question:0': { kind: 'text', value: 'Continue' } } });
    approve({ requestId: 'waiting-permission', kind: 'approval', status: 'approved', persistence: 'once' });
    await Promise.all([questionWork, permissionWork]);
    expect(approvalOrigin).toEqual({ sessionId: 'waiting-child', subagentLabel: 'Fixture Helper' });
    expect(approvalLifetime).toBe('occurrence');
    expect(approvalSignal?.aborted).toBe(boundary === 'child-terminal');
    expect(questionLifetime).toBe('occurrence');
    expect(questionSignal?.aborted).toBe(boundary === 'child-terminal');
    if (boundary === 'parent-cancel') {
      expect(client.questionReply).toHaveBeenCalledWith({ sessionId: 'waiting-child', requestId: 'waiting-question', answers: [['Continue']] });
      expect(client.sessionAbort).toHaveBeenCalledWith({ sessionId: 'ses-1' });
      expect(client.permissionReply).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'waiting-child', requestId: 'waiting-permission', reply: 'once' }));
    } else {
      expect(client.permissionReply).not.toHaveBeenCalled();
      expect(client.questionReply).not.toHaveBeenCalled();
      expect(client.questionReject).not.toHaveBeenCalled();
      expect(client.sessionAbort).not.toHaveBeenCalled();
      await runtime.cancelTurn();
    }
  });

  it('publishes native todo updates through the registered runtime work-state field', async () => {
    const { ctx, metadataWrites, stateFieldWrites } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client });

    expect(typeof runtime.handleProviderEvent).toBe('function');
    await runtime.handleProviderEvent({
      payload: {
        type: 'todo.updated',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(client.sessionTodo).toHaveBeenCalledWith({ sessionId: 'ses-1' });
    expect(metadataWrites).toHaveLength(0);
    const workStateWrites = stateFieldWrites.filter((write) => (
      write as Readonly<{ fieldId?: unknown }>
    ).fieldId === 'runtime.workState');
    expect(workStateWrites).toHaveLength(1);
    expect(workStateWrites[0]).toMatchObject({
      fieldId: 'runtime.workState',
      value: {
        v: 1,
        backendId: 'opencode',
        agentId: 'opencode',
        primaryItemId: 'todo:opencode:todo-1',
        items: [
          expect.objectContaining({
            id: 'todo:opencode:todo-1',
            status: 'active',
            title: 'Ship OpenCode runtime',
          }),
        ],
      },
    });
    expect((workStateWrites[0] as { value?: unknown }).value).toMatchObject({
      backendId: 'opencode',
      agentId: 'opencode',
      primaryItemId: 'todo:opencode:todo-1',
      items: [
        expect.objectContaining({
          id: 'todo:opencode:todo-1',
          status: 'active',
          title: 'Ship OpenCode runtime',
        }),
      ],
    });
  });

  it('publishes provider session identity through the registered session-state field when starting a session', async () => {
    const { ctx, metadataWrites, stateFieldWrites } = createContextFixture();
    const client = createClientFixture();

    await createStartedRuntime({ ctx, client });

    expect(metadataWrites).toHaveLength(0);
    expect(stateFieldWrites).toEqual(expect.arrayContaining([
      expect.objectContaining({
        fieldId: 'identity.providerSessionId',
        value: {
          metadataKey: 'opencodeSessionId',
          value: 'ses-1',
        },
      }),
    ]));
  });

  it('passes runtime model and singular configOption updates as OpenCode prompt fields', async () => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.providersList).mockResolvedValue([{
      id: 'opencode',
      models: {
        'big-pickle': {
          id: 'big-pickle',
          status: 'active',
          capabilities: { input: { text: true } },
        },
      },
    }]);
    const runtime = await createStartedRuntime({ ctx, client, harness });

    await runtime.updateSessionRuntimeConfig({
      modelId: 'opencode/big-pickle',
    });
    await runtime.updateSessionRuntimeConfig({
      configOption: { id: 'reasoning_effort', value: ' high ' },
    });
    await runtime.updateSessionRuntimeConfig({
      configOption: { id: 'temperature', value: 0.2 },
    });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('Use deeper reasoning.');

    expect(client.sessionPromptAsync).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'ses-1',
      text: 'Use deeper reasoning.',
      model: {
        providerID: 'opencode',
        modelID: 'big-pickle',
      },
      variant: 'high',
      config: {
        temperature: 0.2,
      },
    }));
    expect(transcriptAppends).toHaveLength(0);
    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-user-text',
      }),
    ]));
  });

  it.each([
    { label: 'plain text', prompt: 'Current prompt' },
    { label: 'a final newline', prompt: 'Current prompt\n' },
    { label: 'outer whitespace', prompt: '  Current prompt\n ' },
    {
      label: 'an adopted plan',
      prompt: '@happier/plan.adopt\n' + JSON.stringify({
        kind: 'plan_output.v1',
        runRef: { runId: 'plan-run' },
        summary: 'Apply the plan.',
        sections: [{ title: 'Steps', items: ['Review the change.'] }],
        risks: [],
        milestones: [],
      }),
    },
  ])('recovers the server-owned prompt identity with $label and ignores stale prompt-response assistants until the exact parent completes', async ({ prompt }) => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const priorUser = {
      info: {
        id: 'msg_00000000100100000000000000',
        role: 'user',
        sessionID: 'ses-1',
        time: { created: 900 },
      },
      parts: [{ id: 'part-prior-user', type: 'text', text: 'Earlier prompt' }],
    };
    const priorTerminalAssistant = {
      info: {
        id: 'msg_00000000100200000000000000',
        parentID: priorUser.info.id,
        role: 'assistant',
        sessionID: 'ses-1',
        time: { created: 910, completed: 920 },
        finish: 'stop',
      },
      parts: [{ id: 'part-prior-assistant', type: 'text', text: 'STALE_PRIOR_RESPONSE' }],
    };
    const nativeCurrentUser = {
      info: {
        id: 'msg_00000000200100000000000000',
        role: 'user',
        sessionID: 'ses-1',
        time: { created: 1_001 },
      },
      parts: [{ id: 'part-current-user', type: 'text', text: prompt }],
    };
    client.setMessages([priorUser, priorTerminalAssistant]);
    client.suppressNextNativePromptPersistence();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async () => {
      client.setMessages([priorUser, priorTerminalAssistant, nativeCurrentUser]);
      return priorTerminalAssistant;
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await expect(runtime.sendTurnPrompt(prompt)).resolves.toEqual({
      providerUserMessageId: nativeCurrentUser.info.id,
    });
    await flushMicrotasks();

    const promptCall = vi.mocked(client.sessionPromptAsync).mock.calls[0]?.[0];
    expect(promptCall).toMatchObject({
      sessionId: 'ses-1',
      text: prompt,
    });
    expect(promptCall).not.toHaveProperty('messageId');
    expect(runtimeEvents).not.toContainEqual(expect.objectContaining({
      kind: 'transcript-agent-message-committed',
      localId: `opencode:ses-1:${priorTerminalAssistant.info.id}`,
    }));
    expect(runtimeEvents).not.toContainEqual(expect.objectContaining({ kind: 'turn-complete' }));

    const exactParentAssistant = {
      info: {
        id: 'msg_00000000200200000000000000',
        parentID: nativeCurrentUser.info.id,
        role: 'assistant',
        sessionID: 'ses-1',
        time: { created: 1_010, completed: 1_020 },
        finish: 'stop',
      },
      parts: [{ id: 'part-current-assistant', type: 'text', text: 'EXACT_CURRENT_RESPONSE' }],
    };
    client.setMessages([
      priorUser,
      priorTerminalAssistant,
      nativeCurrentUser,
      exactParentAssistant,
    ]);
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents.filter((event) => (
      event.kind === 'transcript-agent-message-committed'
      && event.localId === `opencode:ses-1:${exactParentAssistant.info.id}`
    ))).toEqual([
      expect.objectContaining({
        body: { type: 'message', message: 'EXACT_CURRENT_RESPONSE' },
      }),
    ]);
    expect(runtimeEvents.filter((event) => event.kind === 'turn-complete')).toHaveLength(1);
    expect(JSON.stringify(runtimeEvents)).not.toContain('STALE_PRIOR_RESPONSE');
  });

  it.each([
    {
      label: 'missing',
      messages: [],
      inventoryError: undefined,
    },
    {
      label: 'ambiguous',
      messages: [
        {
          info: {
            id: 'msg_00000000200100000000000000',
            role: 'user',
            sessionID: 'ses-1',
            time: { created: 1_001 },
          },
          parts: [{ id: 'part-current-user-a', type: 'text', text: 'Current prompt' }],
        },
        {
          info: {
            id: 'msg_00000000200200000000000000',
            role: 'user',
            sessionID: 'ses-1',
            time: { created: 1_002 },
          },
          parts: [{ id: 'part-current-user-b', type: 'text', text: 'Current prompt' }],
        },
      ],
      inventoryError: undefined,
    },
    {
      label: 'foreign native session',
      messages: [{ info: { id: 'msg_foreign', role: 'user', sessionID: 'ses-foreign', time: { created: 1_001 } },
        parts: [{ type: 'text', text: 'Current prompt' }] }],
      inventoryError: undefined,
    },
    {
      label: 'missing native session',
      messages: [{ info: { id: 'msg_unbound', role: 'user', time: { created: 1_001 } },
        parts: [{ type: 'text', text: 'Current prompt' }] }],
      inventoryError: undefined,
    },
    {
      label: 'inventory read failure',
      messages: [],
      inventoryError: Object.assign(new Error('authoritative inventory unavailable'), { failureCause: { code: 'provider_endpoint_unavailable', phase: 'turn_start', failureReason: 'permission_denied', httpStatus: 503 } as const }),
    },
  ])('reports unknown custody when an accepted prompt has no unique server-owned user identity: $label', async ({
    inventoryError,
    messages,
  }) => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    client.suppressNextNativePromptPersistence();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async () => {
      client.setMessages(messages);
      if (inventoryError) {
        vi.mocked(client.sessionMessages).mockRejectedValueOnce(inventoryError);
      }
    });
    const operations = await createStartedRuntime({ ctx, client, harness });
    const runtime = createNativeSessionRuntimeForTest(operations);
    const nativeEvents: Array<{
      kind: string;
      inputIds?: readonly string[];
    }> = [];
    runtime.watch((event) => nativeEvents.push(event));

    await expect(runtime.send({
      inputIds: ['input-identity-unresolved'],
      input: { text: 'Current prompt' },
      delivery: { kind: 'newTurn', turnId: 'turn-identity-unresolved' },
    })).resolves.toMatchObject({
      status: 'unavailable',
      retryable: false,
      diagnostic: { code: 'opencode_input_custody_unknown', ...(inventoryError ? { details: { failureCause: inventoryError.failureCause } } : {}) },
    });

    expect(nativeEvents.filter((event) => event.kind === 'input-custody-unknown')).toEqual([
      expect.objectContaining({
        inputIds: ['input-identity-unresolved'],
        ...(inventoryError ? { issue: expect.objectContaining({ details: { failureCause: inventoryError.failureCause } }) } : {}),
      }),
    ]);
    expect(nativeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'input-accepted' }),
      expect.objectContaining({ kind: 'input-rejected' }),
      expect.objectContaining({ kind: 'turn-rollback-boundary' }),
    ]));
    await runtime.dispose?.();
  });

  it('accepts the committed native user while its message HTTP operation is still pending', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let releaseResponse!: () => void;
    const response = new Promise<void>(resolve => { releaseResponse = resolve; });
    client.suppressNextNativePromptPersistence();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async () => response);
    const runtime = await createStartedRuntime({ ctx, client, harness });
    beginTestHostTurn(runtime);
    const dispatch = runtime.sendTurnPrompt('Committed original prompt');
    await expect.poll(() => vi.mocked(client.sessionPromptAsync).mock.calls.length).toBe(1);
    const user = { info: { id: 'msg_committed_original', role: 'user', sessionID: 'ses-1',
      time: { created: Date.now() } }, parts: [{ id: 'part-original', type: 'text', text: 'Committed original prompt' }] };
    client.setMessages([user]);
    await runtime.handleProviderEvent({ type: 'message.updated', properties: { info: user.info } });
    const observed = observePromisePending(dispatch);
    await flushMicrotasks();
    try {
      await expect.poll(() => observed.isPending()).toBe(false);
      await expect(dispatch).resolves.toEqual({ providerUserMessageId: user.info.id });
      expect(runtimeEvents.some(event => event.kind === 'turn-complete')).toBe(false);
    } finally {
      releaseResponse();
      await dispatch.catch(() => undefined);
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('does not claim a first message may have been sent when the runtime stops while OpenCode is starting', async () => {
    const client = createClientFixture();
    let snapshot = managedServiceSnapshot({ state: 'starting' });
    const operations = await createStartedRuntime({ client, readManagedServiceSnapshot: () => snapshot });
    const runtime = createOpenCodeSessionRuntime({ operations,
      request: { kind: 'create', sessionId: 'happy-session-1', cwd: '/repo' },
      disposeOperations: async () => {
        // OpenCode becomes ready while the runtime is already stopping.
        snapshot = managedServiceSnapshot({ state: 'healthy' });
        await operations.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
        await operations.observeManagedServiceSnapshot({ snapshot });
        await flushMicrotasks();
        await operations.resetOrDisposeRuntime();
      } });
    const events: Array<{ kind: string }> = [];
    runtime.watch((event) => events.push(event));
    const sending = runtime.send({ inputIds: ['input-starting'], input: { text: 'First message' },
      delivery: { kind: 'newTurn', turnId: 'turn-starting' } });
    await flushMicrotasks();
    await runtime.dispose();

    await expect(sending).resolves.toMatchObject({ status: 'rejected', retryable: true });
    expect(client.sessionPromptAsync).not.toHaveBeenCalled();
    expect(events.filter((event) => event.kind.startsWith('input-'))).toEqual([
      expect.objectContaining({ kind: 'input-rejected', inputIds: ['input-starting'], retryable: true }),
    ]);
  });

  it('accepts after the exact OpenCode message request succeeds when no earlier commit evidence arrives', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    let settlePromptRequest: (() => void) | null = null;
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      await new Promise<void>((resolve) => {
        settlePromptRequest = resolve;
      });
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    const dispatch = runtime.sendTurnPrompt('Keep the provider request open.');
    const result = await Promise.race([
      dispatch.then(() => 'resolved' as const),
      new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 25)),
    ]);

    expect(result).toBe('pending');
    expect(client.sessionPromptAsync).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'ses-1',
      text: 'Keep the provider request open.',
    }));

    settlePromptRequest?.();
    await expect(dispatch).resolves.toMatchObject({
      providerUserMessageId: expect.any(String),
    });
  });

  it('waits for the managed OpenCode server.connected startup event before dispatching the first prompt', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({
      ctx,
      client,
      harness,
      readManagedServiceSnapshot: () => managedServiceSnapshot(),
    });

    beginTestHostTurn(runtime);
    const dispatch = runtime.sendTurnPrompt('first prompt before startup readiness');
    const pending = observePromisePending(dispatch);
    await flushMicrotasks();

    expect(client.sessionPromptAsync).not.toHaveBeenCalled();
    expect(pending.isPending()).toBe(true);

    await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
    await expect.poll(() => vi.mocked(client.sessionPromptAsync).mock.calls.length).toBe(1);

    await expect(dispatch).resolves.toMatchObject({
      providerUserMessageId: expect.any(String),
    });
  });

  it.each(['healthy', 'stopped'] as const)('settles pending first input when the managed server becomes %s', async (state) => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    let snapshot = managedServiceSnapshot({ state: 'starting' });
    const runtime = await createStartedRuntime({ ctx, client, harness, readManagedServiceSnapshot: () => snapshot });
    beginTestHostTurn(runtime);
    const dispatch = runtime.sendTurnPrompt('first prompt during managed service startup');
    const pending = observePromisePending(dispatch);
    try {
      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
      await flushMicrotasks();
      expect(pending.isPending()).toBe(true);
      expect(client.sessionPromptAsync).not.toHaveBeenCalled();
      snapshot = managedServiceSnapshot({ state });
      await runtime.observeManagedServiceSnapshot({ snapshot });
      await expect.poll(pending.isPending).toBe(false);
      if (state === 'healthy') {
        await expect(dispatch).resolves.toMatchObject({ providerUserMessageId: expect.any(String) });
        expect(client.sessionPromptAsync).toHaveBeenCalledOnce();
      } else {
        await expect(dispatch).rejects.toThrow('OpenCode server became unavailable before prompt submission');
        expect(client.sessionPromptAsync).not.toHaveBeenCalled();
      }
    } finally {
      if (pending.isPending()) await runtime.cancelTurn();
    }
  });

  it('waits for required Happier MCP registration before dispatching the first prompt', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    let resolveRequiredHappier!: (result: Readonly<{
      requiredHappier: Readonly<{ status: 'ready' }>;
    }>) => void;
    const mcpRegistration = new Promise<Readonly<{
      requiredHappier: Readonly<{ status: 'ready' }>;
    }>>((resolve) => {
      resolveRequiredHappier = resolve;
    });
    const runtime = await createStartedRuntime({
      ctx,
      client,
      harness,
      mcpRegistration,
    });

    beginTestHostTurn(runtime);
    const dispatch = runtime.sendTurnPrompt('first prompt requiring Happier tools');
    const pending = observePromisePending(dispatch);
    await flushMicrotasks();

    expect(pending.isPending()).toBe(true);
    expect(client.sessionPromptAsync).not.toHaveBeenCalled();

    resolveRequiredHappier({ requiredHappier: { status: 'ready' } });

    await expect.poll(() => vi.mocked(client.sessionPromptAsync).mock.calls.length).toBe(1);
    await expect(dispatch).resolves.toMatchObject({
      providerUserMessageId: expect.any(String),
    });
  });

  it('does not dispatch a prompt after its turn is cancelled while Happier MCP registration is pending', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let resolveRequiredHappier!: (result: Readonly<{
      requiredHappier: Readonly<{ status: 'ready' }>;
    }>) => void;
    const mcpRegistration = new Promise<Readonly<{
      requiredHappier: Readonly<{ status: 'ready' }>;
    }>>((resolve) => {
      resolveRequiredHappier = resolve;
    });
    const runtime = await createStartedRuntime({
      ctx,
      client,
      harness,
      mcpRegistration,
    });

    beginTestHostTurn(runtime);
    const dispatch = runtime.sendTurnPrompt('prompt cancelled before Happier MCP readiness');
    const pending = observePromisePending(dispatch);
    await flushMicrotasks();

    expect(pending.isPending()).toBe(true);
    expect(client.sessionPromptAsync).not.toHaveBeenCalled();

    await runtime.cancelTurn();
    beginTestHostTurn(runtime);
    resolveRequiredHappier({ requiredHappier: { status: 'ready' } });

    await expect(dispatch).rejects.toThrow(/cancelled before prompt submission/iu);
    expect(client.sessionPromptAsync).not.toHaveBeenCalled();
    expect(runtimeEvents.filter((event) => event.kind === 'turn-cancelled')).toHaveLength(1);
    expect(runtimeEvents.filter((event) => event.kind === 'turn-failed')).toHaveLength(0);

    await expect(runtime.sendTurnPrompt('replacement turn prompt')).resolves.toMatchObject({
      providerUserMessageId: expect.any(String),
    });
    expect(client.sessionPromptAsync).toHaveBeenCalledTimes(1);
  });

  it('fails before provider acceptance when required Happier MCP registration fails', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({
      ctx,
      client,
      harness,
      mcpRegistration: Promise.resolve({
        requiredHappier: {
          status: 'failed',
          error: new Error('required bridge add failed'),
        },
        registeredServers: [],
      }),
    });

    beginTestHostTurn(runtime);

    await expect(runtime.sendTurnPrompt('first prompt without Happier tools')).rejects.toThrow(
      /required Happier MCP registration failed.*required bridge add failed/iu,
    );
    expect(client.sessionPromptAsync).not.toHaveBeenCalled();
    expect(runtimeEvents).toContainEqual(expect.objectContaining({
      kind: 'turn-failed',
      issue: expect.objectContaining({ code: 'opencode_prompt_rejected' }),
    }));
  });

  it('still admits a prompt when the server has no dynamic MCP registration route at all', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({
      ctx,
      client,
      harness,
      mcpRegistration: Promise.resolve({
        requiredHappier: {
          status: 'unsupported',
          reason: 'OpenCode V2 servers expose no dynamic MCP registration route',
        },
        registeredServers: [],
      }),
    });

    beginTestHostTurn(runtime);

    // Absent capability is not a refused registration. Blanketing every V2
    // prompt on a route the server never had would make core prompting unusable
    // for a limitation that only costs Happier's own MCP-backed tools.
    await expect(runtime.sendTurnPrompt('ordinary prompt on a server without dynamic MCP'))
      .resolves.toMatchObject({ providerUserMessageId: expect.any(String) });
    expect(client.sessionPromptAsync).toHaveBeenCalledTimes(1);
  });

  it('does not treat mutable snapshot endpoint metadata as request-currentness authority', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    let snapshot = managedServiceSnapshot();
    const runtime = await createStartedRuntime({
      ctx,
      client,
      harness,
      readManagedServiceSnapshot: () => snapshot,
    });
    await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

    snapshot = {
      ...snapshot,
      baseUrl: 'http://127.0.0.1:49197',
      startedAtMs: 2000,
      lastHealthyAtMs: 2200,
    };
    beginTestHostTurn(runtime);
    const dispatch = runtime.sendTurnPrompt('first prompt after managed-service endpoint drift');
    await expect(dispatch).resolves.toMatchObject({
      providerUserMessageId: expect.any(String),
    });
    expect(client.sessionPromptAsync).toHaveBeenCalledOnce();
  });

  it('falls back to managed-server health readiness when the provider event subscription fails before server.connected', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.subscribeGlobalEvents).mockRejectedValueOnce(new Error('SSE unavailable'));
    const runtime = await createStartedRuntime({
      ctx,
      client,
      harness,
      readManagedServiceSnapshot: () => managedServiceSnapshot(),
    });

    beginTestHostTurn(runtime);
    const dispatch = runtime.sendTurnPrompt('first prompt after event stream failure');

    await expect.poll(() => vi.mocked(client.sessionPromptAsync).mock.calls.length).toBe(1);
    await expect(dispatch).resolves.toMatchObject({
      providerUserMessageId: expect.any(String),
    });
  });

  it('releases first input after managed health recovers from an unavailable event subscription', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    let snapshot = managedServiceSnapshot();
    let reportUnavailable: (() => void) | undefined;
    vi.mocked(client.subscribeGlobalEvents).mockImplementation(async ({ onUnavailable, signal }) => {
      reportUnavailable = () => onUnavailable?.(new Error('SSE transport unavailable'));
      if (signal.aborted) return;
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    });
    const runtime = await createStartedRuntime({ ctx, client, harness, readManagedServiceSnapshot: () => snapshot });
    beginTestHostTurn(runtime);
    const dispatch = runtime.sendTurnPrompt('first prompt after the managed service reports healthy');
    const pending = observePromisePending(dispatch);
    try {
      snapshot = managedServiceSnapshot({ state: 'unhealthy' });
      await runtime.observeManagedServiceSnapshot({ snapshot });
      expect(reportUnavailable).toBeTypeOf('function');
      reportUnavailable?.();
      await flushMicrotasks();
      expect(pending.isPending()).toBe(true);
      expect(client.sessionPromptAsync).not.toHaveBeenCalled();

      snapshot = managedServiceSnapshot();
      await runtime.observeManagedServiceSnapshot({ snapshot });

      await expect.poll(pending.isPending).toBe(false);
      await expect(dispatch).resolves.toMatchObject({ providerUserMessageId: expect.any(String) });
      expect(client.sessionPromptAsync).toHaveBeenCalledOnce();
    } finally {
      if (pending.isPending()) await runtime.cancelTurn();
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('keeps retrying the provider event subscription after an authentication rejection', async () => {
    vi.useFakeTimers();
    const { ctx } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.subscribeGlobalEvents)
      .mockRejectedValueOnce(new OpenCodeSseHttpError(401, 'Unauthorized'))
      .mockImplementationOnce(async () => await new Promise<void>(() => undefined));

    await createStartedRuntime({ ctx, client });
    await vi.advanceTimersByTimeAsync(100);

    expect(client.subscribeGlobalEvents).toHaveBeenCalledTimes(2);
  });

  it('unblocks a prompt waiting for managed-server readiness when the turn is cancelled', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({
      ctx,
      client,
      harness,
      readManagedServiceSnapshot: () => managedServiceSnapshot(),
    });

    beginTestHostTurn(runtime);
    const dispatch = runtime.sendTurnPrompt('prompt cancelled before startup readiness');
    const pending = observePromisePending(dispatch);
    await flushMicrotasks();

    expect(client.sessionPromptAsync).not.toHaveBeenCalled();
    expect(pending.isPending()).toBe(true);

    await runtime.cancelTurn();

    await expect(dispatch).rejects.toThrow('OpenCode server became unavailable before prompt submission');
    expect(client.sessionPromptAsync).not.toHaveBeenCalled();
  });

  it('resolves bare runtime model ids through a unique connected OpenCode provider before prompting', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.providersList).mockResolvedValue([
      {
        id: 'openai',
        models: {
          'gpt-5.4-mini': {
            id: 'gpt-5.4-mini',
            status: 'active',
            capabilities: { input: { text: true } },
          },
        },
      },
    ]);
    const runtime = await createStartedRuntime({ ctx, client, harness });

    await runtime.updateSessionRuntimeConfig({
      modelId: 'gpt-5.4-mini',
    });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('Use the selected model.');

    expect(client.sessionPromptAsync).toHaveBeenCalledWith(expect.objectContaining({
      model: {
        providerID: 'openai',
        modelID: 'gpt-5.4-mini',
      },
    }));
  });

  it('rejects a qualified per-prompt model absent from an authoritative provider inventory before prompting', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.providersList).mockResolvedValue([{
      id: 'openai',
      models: {
        'gpt-5.6-luna': {
          id: 'gpt-5.6-luna',
          status: 'active',
          capabilities: { input: { text: true } },
        },
      },
    }]);
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await expect(runtime.sendTurnPrompt('Use the unavailable model.', {
      modelId: 'openai-codex/gpt-5.6-luna',
    })).rejects.toThrow(/not selectable/iu);

    expect(client.sessionPromptAsync).not.toHaveBeenCalled();
    expect(runtimeEvents).toContainEqual(expect.objectContaining({
      kind: 'turn-failed',
      issue: expect.objectContaining({
        code: 'opencode_prompt_rejected',
        source: 'agent_session_error',
      }),
    }));
  });

  it('fails open for a qualified runtime model when provider inventory is unavailable', async () => {
    const { ctx, harness, logs } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.providersList).mockRejectedValue(new Error('provider inventory unavailable'));
    const runtime = await createStartedRuntime({ ctx, client, harness });

    await runtime.updateSessionRuntimeConfig({
      modelId: 'custom-provider/custom-model',
      configOption: { id: 'variant', value: ' low ' },
    });
    expect(logs).toContainEqual(expect.objectContaining({ level: 'warn' }));
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('Use the selected custom model.');

    expect(client.sessionPromptAsync).toHaveBeenCalledWith(expect.objectContaining({
      model: {
        providerID: 'custom-provider',
        modelID: 'custom-model',
      },
      variant: 'low',
    }));
  });

  it('uses per-prompt model overrides without replacing the selected runtime model', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.globalConfigGet).mockResolvedValue({ model: 'openai/default-large' });
    vi.mocked(client.providersList).mockResolvedValue([
      {
        id: 'openai',
        models: {
          'gpt-5.2': {
            id: 'gpt-5.2',
            status: 'active',
            capabilities: { input: { text: true } },
          },
          'gpt-5.4-mini': {
            id: 'gpt-5.4-mini',
            status: 'active',
            capabilities: { input: { text: true } },
          },
        },
      },
    ]);
    const runtime = await createStartedRuntime({ ctx, client, harness });

    await runtime.updateSessionRuntimeConfig({
      modelId: 'openai/gpt-5.2',
    });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('Use the one-shot model.', { modelId: 'gpt-5.4-mini' });
    await runtime.sendTurnPrompt('Use the selected runtime model.');

    expect(client.sessionPromptAsync).toHaveBeenNthCalledWith(1, expect.objectContaining({
      model: {
        providerID: 'openai',
        modelID: 'gpt-5.4-mini',
      },
    }));
    expect(client.sessionPromptAsync).toHaveBeenNthCalledWith(2, expect.objectContaining({
      model: {
        providerID: 'openai',
        modelID: 'gpt-5.2',
      },
    }));
  });

  it('resolves bare runtime model ids through the active default provider before unique fallback', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.globalConfigGet).mockResolvedValueOnce({ model: 'active-provider/default-large' });
    vi.mocked(client.providersList).mockResolvedValue([
      {
        id: 'fallback-provider',
        models: {
          'shared-mini': {
            id: 'shared-mini',
            status: 'active',
            capabilities: { input: { text: true } },
          },
        },
      },
      {
        id: 'active-provider',
        models: {
          'default-large': {
            id: 'default-large',
            status: 'active',
            capabilities: { input: { text: true } },
          },
          'shared-mini': {
            id: 'shared-mini',
            status: 'active',
            capabilities: { input: { text: true } },
          },
        },
      },
    ]);
    const runtime = await createStartedRuntime({ ctx, client, harness });

    await runtime.updateSessionRuntimeConfig({
      modelId: 'shared-mini',
    });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('Use the selected default-provider model.');

    expect(client.sessionPromptAsync).toHaveBeenCalledWith(expect.objectContaining({
      model: {
        providerID: 'active-provider',
        modelID: 'shared-mini',
      },
    }));
  });

  it('ignores legacy plural runtime configOptions updates', async () => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });

    await runtime.updateSessionRuntimeConfig({
      configOptions: {
        variant: ' high ',
        temperature: 0.2,
      },
    });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('Use default reasoning.');

    expect(client.sessionPromptAsync).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'ses-1',
      text: 'Use default reasoning.',
    }));
  });

  it('publishes a canonical failed turn when OpenCode rejects prompt submission', async () => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    const promptError = new Error('OpenCode server request failed: 401 Unauthorized Authorization: Bearer sk-live-secret');
    vi.mocked(client.sessionPromptImplementation).mockRejectedValueOnce(promptError);
    const runtime = await createStartedRuntime({ ctx, client, harness });

    runtime.beginTurnLifecycle('test-turn');
    await expect(runtime.sendTurnPrompt('Please answer briefly.')).rejects.toBe(promptError);

    await vi.waitFor(() => {
      expect(runtimeEvents).toEqual(expect.arrayContaining([
        expect.objectContaining({
          kind: 'turn-failed',
          issue: expect.objectContaining({
            agentId: 'opencode',
            code: 'opencode_prompt_submission_failed',
            source: 'auth_error',
            failureCause: { phase: 'authentication', failureReason: 'authentication_required' },
            sanitizedPreview: expect.stringContaining('Unauthorized'),
          }),
        }),
      ]));
    });

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'turn-failed',
        issue: expect.objectContaining({
          agentId: 'opencode',
          code: 'opencode_prompt_submission_failed',
          source: 'auth_error',
            failureCause: { phase: 'authentication', failureReason: 'authentication_required' },
          sanitizedPreview: expect.stringContaining('Unauthorized'),
        }),
      }),
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        body: expect.objectContaining({
          type: 'turn_failed',
        }),
      }),
    ]));
    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-user-text',
      }),
    ]));
    expect(JSON.stringify(runtimeEvents)).not.toContain('sk-live-secret');
    expect(transcriptAppends).toHaveLength(0);
  });

  it('dispatches exactly once without live SSE provenance while ambiguous replay stays observation-only', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');

    await expect(runtime.sendTurnPrompt(
      'reach OpenCode through the authenticated prompt endpoint',
    )).resolves.toMatchObject({
      providerUserMessageId: expect.any(String),
    });

    client.emitProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });
    client.emitProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'part-replayed-tool',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-replayed-tool',
            callID: 'call-replayed-tool',
            tool: 'task',
            state: { status: 'completed', input: {}, output: 'done' },
          },
        },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });
    await flushMicrotasks();

    expect(client.sessionPromptAsync).toHaveBeenCalledTimes(1);
    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-start' }),
    ]));
    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-complete' }),
      expect.objectContaining({ kind: 'turn-failed' }),
      expect.objectContaining({ kind: 'tool-call' }),
      expect.objectContaining({ kind: 'tool-result' }),
    ]));
  });

  it('reconciles one exact-parent terminal assistant from authoritative inventory when SSE is observation-only', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(100);
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let status: unknown = { type: 'busy' };
    let providerUserMessageId = '';
    vi.mocked(client.sessionStatus).mockImplementation(async () => status);
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      providerUserMessageId = input.messageId ?? '';
      const terminalAssistant = {
        info: {
          id: 'msg-exact-parent-terminal',
          parentID: providerUserMessageId,
          role: 'assistant',
          sessionID: 'ses-1',
          time: { created: 1_010, completed: 1_020 },
          finish: 'stop',
        },
        parts: [{ id: 'part-exact-parent-terminal', type: 'text', text: 'EXACT_PARENT_FINAL' }],
      };
      client.setMessages([
        {
          info: {
            id: providerUserMessageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: 1_005 },
          },
          parts: [{ id: 'part-current-user', type: 'text', text: 'hello' }],
        },
        terminalAssistant,
        terminalAssistant,
      ]);
    });
    const operations = await createStartedRuntime({ ctx, client, harness });
    const runtime = createNativeSessionRuntimeForTest(operations);
    const nativeEvents: Array<{ kind: string; inputIds?: readonly string[] }> = [];
    runtime.watch((event) => nativeEvents.push(event));

    await runtime.send({
      inputIds: ['pending-exact-parent'],
      input: { text: 'hello' },
      delivery: { kind: 'newTurn', turnId: 'turn-exact-parent' },
    });
    expect(providerUserMessageId).not.toBe('');

    client.emitProviderEvent({
      payload: {
        type: 'message.updated',
        properties: {
          info: {
            id: 'msg-exact-parent-terminal',
            parentID: providerUserMessageId,
            role: 'assistant',
            sessionID: 'ses-1',
            time: { completed: 1_020 },
            finish: 'stop',
          },
        },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });
    client.emitProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });
    await flushMicrotasks();

    expect(nativeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'input-accepted',
        inputIds: ['pending-exact-parent'],
      }),
    ]));
    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'transcript-agent-message-committed' }),
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));

    status = { type: 'idle' };
    await operations.waitForTurnCompletion();

    expect(nativeEvents.filter((event) => event.kind === 'input-accepted')).toHaveLength(1);
    expect(runtimeEvents.filter((event) => (
      event.kind === 'transcript-agent-message-committed'
      && event.localId === 'opencode:ses-1:msg-exact-parent-terminal'
    ))).toEqual([
      expect.objectContaining({
        body: { type: 'message', message: 'EXACT_PARENT_FINAL' },
      }),
    ]);
    expect(runtimeEvents.filter((event) => event.kind === 'turn-complete')).toHaveLength(1);
    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);
    await runtime.dispose?.();
  });

  it.each([
    {
      label: 'a stale terminal assistant',
      assistants: (providerUserMessageId: string) => [{
        info: {
          id: 'msg-stale-terminal',
          parentID: 'msg-old-user',
          role: 'assistant',
          sessionID: 'ses-1',
          time: { created: 10, completed: 20 },
          finish: 'stop',
        },
        parts: [{ type: 'text', text: `STALE_${providerUserMessageId}` }],
      }],
    },
    {
      label: 'a wrong-parent terminal assistant',
      assistants: () => [{
        info: {
          id: 'msg-wrong-parent-terminal',
          parentID: 'msg-unrelated-user',
          role: 'assistant',
          sessionID: 'ses-1',
          time: { created: 110, completed: 120 },
          finish: 'stop',
        },
        parts: [{ type: 'text', text: 'WRONG_PARENT' }],
      }],
    },
    {
      label: 'ambiguous exact-parent terminal assistants',
      assistants: (providerUserMessageId: string) => ['a', 'b'].map((suffix) => ({
        info: {
          id: `msg-ambiguous-${suffix}`,
          parentID: providerUserMessageId,
          role: 'assistant',
          sessionID: 'ses-1',
          time: { created: 110, completed: 120 },
          finish: 'stop',
        },
        parts: [{ type: 'text', text: `AMBIGUOUS_${suffix}` }],
      })),
    },
    {
      label: 'a malformed terminal assistant without a parent',
      assistants: () => [{
        info: {
          id: 'msg-missing-parent-terminal',
          role: 'assistant',
          sessionID: 'ses-1',
          time: { created: 110, completed: 120 },
          finish: 'stop',
        },
        parts: [{ type: 'text', text: 'MISSING_PARENT' }],
      }],
    },
    {
      label: 'a whitespace-wrapped parent that is not byte-exact',
      assistants: (providerUserMessageId: string) => [{
        info: {
          id: 'msg-whitespace-parent-terminal',
          parentID: ` ${providerUserMessageId} `,
          role: 'assistant',
          sessionID: 'ses-1',
          time: { created: 110, completed: 120 },
          finish: 'stop',
        },
        parts: [{ type: 'text', text: 'WHITESPACE_PARENT' }],
      }],
    },
  ])('fails closed for $label in authoritative inventory', async ({ assistants }) => {
    vi.useFakeTimers();
    vi.setSystemTime(100);
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      providerUserMessageId = input.messageId ?? '';
      client.setMessages([
        {
          info: {
            id: providerUserMessageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: 100 },
          },
          parts: [{ type: 'text', text: 'hello' }],
        },
        ...assistants(providerUserMessageId),
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    await runtime.waitForTurnCompletion();

    expect(providerUserMessageId).not.toBe('');
    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'transcript-agent-message-committed' }),
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));
  });

  it('does not settle from an exact-parent assistant message id already projected by an older turn', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(100);
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    client.setMessages([
      {
        info: { id: 'msg-older-external-user', role: 'user', sessionID: 'ses-1', time: { created: 10 } },
        parts: [{ type: 'text', text: 'older external prompt' }],
      },
      {
        info: {
          id: 'msg-reused-assistant',
          parentID: 'msg-older-external-user',
          role: 'assistant',
          sessionID: 'ses-1',
          time: { created: 20, completed: 30 },
          finish: 'stop',
        },
        parts: [{ type: 'text', text: 'OLDER_ALREADY_PROJECTED' }],
      },
    ]);
    const runtime = await createStartedRuntime({ ctx, client, harness });
    await runtime.handleProviderEvent({
      payload: { type: 'session.idle', properties: { sessionID: 'ses-1' } },
    });
    expect(runtimeEvents.filter((event) => (
      event.kind === 'transcript-agent-message-committed'
      && event.localId === 'opencode:ses-1:msg-reused-assistant'
    ))).toHaveLength(1);

    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: { id: input.messageId, role: 'user', sessionID: 'ses-1', time: { created: 100 } },
          parts: [{ type: 'text', text: 'current prompt' }],
        },
        {
          info: {
            id: 'msg-reused-assistant',
            parentID: input.messageId,
            role: 'assistant',
            sessionID: 'ses-1',
            time: { created: 110, completed: 120 },
            finish: 'stop',
          },
          parts: [{ type: 'text', text: 'MUST_NOT_SETTLE_AS_NEW' }],
        },
      ]);
    });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('current prompt');
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents.filter((event) => event.kind === 'turn-complete')).toHaveLength(0);
    expect(JSON.stringify(runtimeEvents)).not.toContain('MUST_NOT_SETTLE_AS_NEW');
  });

  it('does not let terminal evidence for an earlier steer satisfy the exact current input', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(100);
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let firstProviderUserMessageId = '';
    let secondProviderUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation)
      .mockImplementationOnce(async (input) => {
        firstProviderUserMessageId = input.messageId ?? '';
        return {
          info: {
            id: 'msg-first-steer-terminal',
            parentID: firstProviderUserMessageId,
            role: 'assistant',
            sessionID: 'ses-1',
            time: { created: 100, completed: 110 },
            finish: 'stop',
          },
          parts: [{ type: 'text', text: 'FIRST_STEER_TERMINAL' }],
        };
      })
      .mockImplementationOnce(async (input) => {
        secondProviderUserMessageId = input.messageId ?? '';
        client.setMessages([{
          info: {
            id: 'msg-first-steer-terminal',
            parentID: firstProviderUserMessageId,
            role: 'assistant',
            sessionID: 'ses-1',
            time: { created: 100, completed: 110 },
            finish: 'stop',
          },
          parts: [{ type: 'text', text: 'FIRST_STEER_TERMINAL' }],
        }]);
      });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');
    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'part-running-between-steers',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-first-steer-terminal',
            callID: 'call-running-between-steers',
            tool: 'bash',
            state: { status: 'running', input: { command: 'pwd' } },
          },
        },
      },
    });
    await runtime.sendTurnPrompt('first input');
    await flushMicrotasks();
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);

    expect(runtime.steerInFlightTurn).toBeTypeOf('function');
    await runtime.steerInFlightTurn?.('second input');
    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'part-running-between-steers',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-first-steer-terminal',
            callID: 'call-running-between-steers',
            tool: 'bash',
            state: { status: 'completed', input: { command: 'pwd' }, output: '/repo' },
          },
        },
      },
    });
    await runtime.waitForTurnCompletion();

    expect(firstProviderUserMessageId).not.toBe(secondProviderUserMessageId);
    expect(runtimeEvents.filter((event) => event.kind === 'turn-complete')).toHaveLength(0);
  });

  it('does not publish execution-run status envelopes on the session runtime event stream', async () => {
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ client });
    const rawEvents: unknown[] = [];
    runtime.subscribeRuntimeEvents((event) => {
      rawEvents.push(event);
    });

    runtime.beginTurnLifecycle('test-turn');
    await runtime.waitForTurnCompletion();

    expect(rawEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'status' }),
    ]));
  });

  it('keeps todo update events non-fatal when work-state publication fails', async () => {
    const client = createClientFixture();
    const publishError = new Error('session-state unavailable');
    const { ctx, logs } = createContextFixture({
      onSessionStateFieldWrite: async (request) => {
        if ((request as Readonly<{ fieldId?: unknown }>).fieldId !== 'runtime.workState') return;
        throw publishError;
      },
    });
    const runtime = await createStartedRuntime({ ctx, client });

    await expect(runtime.handleProviderEvent({
      payload: {
        type: 'todo.updated',
        properties: { sessionID: 'ses-1' },
      },
    })).resolves.toBeUndefined();

    expect(client.sessionTodo).toHaveBeenCalledWith({ sessionId: 'ses-1' });
    expect(logs).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'debug',
        message: expect.stringContaining('todo'),
        fields: expect.objectContaining({ error: publishError }),
      }),
    ]));
  });

  it.each([
    ['allow', 'once'], ['allow_session', 'once'], ['deny', 'reject'], ['stop', 'reject'], ['mcp_always_allow', 'once'],
  ] as const)('applies the stored OpenCode %s offer through authenticated permission ingress to the native %s reply', async (choiceId, reply) => {
    const rpc = new ServerBoundPermissionRpcHandlerManager('opencode-offered-session');
    const session = createMutableApiSessionClientFixture({ sessionId: 'opencode-offered-session', overrides: {
      rpcHandlerManager: rpc as unknown as ApiSessionClient['rpcHandlerManager'],
    } });
    const handler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[OpenCode offered permission]', getWorkspaceWrites: () => 'allow', getMcpToolContext: () => ({
        mcpServerIdentities: { a: { serverId: 'catalog-docs', serverTitle: 'Docs' } },
        catalog: { status: 'ready', authority: 'active', revision: 1, diagnostics: [], catalog: { v: 1, bindings: [], servers: [{
          id: 'catalog-docs', name: 'docs', transport: 'stdio', stdio: { command: 'docs-mcp', args: [] },
          env: {}, createdAt: 1, updatedAt: 1, tools: { default: 'ask', overrides: {} },
        }] } },
      }) });
    const lifetime = new AbortController();
    const services = createNativeAgentSessionServices({ permissionHandler: handler,
      pluginId: 'happier.agent.opencode', contributionId: 'opencode', runtimeId: 'opencode/runtime',
      sessionId: session.sessionId, occurrenceId: 'opencode-offered-occurrence', signal: lifetime.signal, isCurrent: () => true });
    const { ctx } = createContextFixture();
    ctx.sessions.current.permissions.requestDecision = services.interactions.requestApproval;
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client });
    try {
      const pending = runtime.handleProviderEvent({ payload: { type: 'permission.asked', properties: {
        sessionID: 'ses-1', id: 'native-permission/opaque', permission: choiceId === 'mcp_always_allow' ? 'mcp__a__echo' : 'bash', patterns: ['git status'],
      } } });
      await vi.waitFor(() => expect(Object.keys(session.__getAgentState().requests ?? {})).toHaveLength(1));
      const [id, request] = Object.entries(session.__getAgentState().requests ?? {})[0]!;
      expect(request.nativeChoices).toMatchObject({ requirementId: 'native-permission/opaque', source: 'opencode' });
      if (choiceId === 'mcp_always_allow') expect(request.nativeChoices?.choices.find(choice => choice.id === choiceId)).toMatchObject({
        scope: 'localPersistent', followUp: { actionId: 'mcp.servers.tools.set', input: { serverId: 'catalog-docs', tools: { echo: 'allow' } } },
      });
      const respond = rpc.handlers.get('session.permission.respond');
      if (!respond) throw new Error('Authenticated permission response unavailable');
      expect(await respond({ id, nativeChoice: { requirementId: 'native-permission/opaque', choiceId } })).toBeUndefined();
      await pending;
      expect(client.permissionReply).toHaveBeenCalledExactlyOnceWith({ sessionId: 'ses-1', requestId: 'native-permission/opaque', reply,
        // Only a Deny carries a message: OpenCode then goes on. A Stop has none and ends the turn.
        ...(choiceId === 'deny' ? { message: expect.any(String) } : {}) });
    } finally {
      lifetime.abort();
      await handler.abortPendingRequestsAndFlush('test cleanup');
      await runtime.resetOrDisposeRuntime();
      await session.close();
    }
  });

  // OpenCode 1.18.25 `packages/schema/src/v1/{permission,question}.ts` and 2.0.15 `packages/schema/src/{permission,form}.ts`:
  // the vendor tells every client who settled a request. A late answer gets 404, for a settled form 409.
  const askedCommand = ['permission.asked', { id: 'req-1', permission: 'bash', patterns: ['npm test'] }] as const;
  const askedQuestion = ['question.asked', { id: 'req-1', questions: [{ question: 'Continue?', options: [{ label: 'Yes' }] }] }] as const;
  const askedV2Command = ['permission.asked', { id: 'req-1', action: 'shell', resources: ['npm test'] }] as const;
  const askedForm = ['form.created', { form: { id: 'req-1', sessionID: 'ses-1',
    fields: [{ key: 'ship', type: 'string', title: 'Ship', description: 'Ship it?', options: [{ label: 'Yes', value: 'yes' }] }] } }] as const;
  const startAnswerElsewhereFixture = async (dialect: 'v1' | 'v2') => {
    const rpc = new ServerBoundPermissionRpcHandlerManager('opencode-answered-elsewhere');
    const session = createMutableApiSessionClientFixture({ sessionId: 'opencode-answered-elsewhere', overrides: {
      rpcHandlerManager: rpc as unknown as ApiSessionClient['rpcHandlerManager'],
    } });
    const handler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[OpenCode answered elsewhere]', getWorkspaceWrites: () => 'allow' });
    const lifetime = new AbortController();
    const services = createNativeAgentSessionServices({ permissionHandler: handler,
      pluginId: 'happier.agent.opencode', contributionId: 'opencode', runtimeId: 'opencode/runtime',
      sessionId: session.sessionId, occurrenceId: 'opencode-answered-elsewhere', signal: lifetime.signal, isCurrent: () => true });
    const { ctx, harness, runtimeEvents } = createContextFixture();
    ctx.sessions.current.permissions.requestDecision = services.interactions.requestApproval;
    ctx.ui.askQuestions = services.interactions.askQuestions;
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness, dialect });
    const openCards = () => Object.keys(session.__getAgentState().requests ?? {});
    const emit = async (type: string, data: Record<string, unknown>) => {
      const properties = { sessionID: 'ses-1', ...data };
      const event = dialect === 'v2' ? normalizeOpenCodeV2Event(type, properties) : { type, properties };
      await runtime.handleProviderEvent({ payload: { type: event.type, properties: event.properties } });
    };
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    return { client, runtime, runtimeEvents, openCards, emit,
      withdrawForegroundRequests: () => handler.reset({ scope: 'foreground' }),
      async ask([type, data]: readonly [string, Record<string, unknown>]) {
        const work = emit(type, data);
        await vi.waitFor(() => expect(openCards()).toHaveLength(1));
        return { work, id: openCards()[0]! };
      },
      respond: async (id: string) => await rpc.handlers.get('session.permission.respond')!({ id, nativeChoice: { requirementId: 'req-1', choiceId: 'allow' } }),
      answer: async (id: string) => await rpc.handlers.get('session.user_action.answer')!({ id, approved: true, answers: { 'req-1:0': ['req-1:0:choice:0'] } }),
      async finishTurn() {
        const messages = await client.sessionMessages({ sessionId: 'ses-1' });
        const user = messages.at(-1) as Readonly<{ info: Readonly<{ id: string }> }>;
        client.setMessages([...messages, { info: { id: 'msg-final', role: 'assistant', sessionID: 'ses-1', parentID: user.info.id,
          finish: 'stop', time: { created: Date.now(), completed: Date.now() } }, parts: [{ id: 'final', type: 'text', text: 'All done' }] }]);
        await runtime.handleProviderEvent({ payload: { type: 'session.idle', properties: { sessionID: 'ses-1' } } });
      },
      async dispose() {
        lifetime.abort();
        await handler.abortPendingRequestsAndFlush('test cleanup');
        await runtime.resetOrDisposeRuntime();
        await session.close();
      },
    };
  };
  const readTurnEnds = (events: readonly OpenCodeRuntimeEvent[]) => events
    .filter(event => event.kind === 'turn-complete' || event.kind === 'turn-failed' || event.kind === 'turn-cancelled').map(event => event.kind);

  it.each([
    ['an approval on 1.x', 'v1', askedCommand, 'permission.replied', { requestID: 'req-1', reply: 'once' }],
    ['a question on 1.x', 'v1', askedQuestion, 'question.replied', { requestID: 'req-1', answers: [['Yes']] }],
    ['a dismissed question on 1.x', 'v1', askedQuestion, 'question.rejected', { requestID: 'req-1' }],
    ['an approval on 2.x', 'v2', askedV2Command, 'permission.replied', { requestID: 'req-1', reply: 'once' }],
    ['a form on 2.x', 'v2', askedForm, 'form.replied', { id: 'req-1', answer: { ship: 'yes' } }],
    ['a cancelled form on 2.x', 'v2', askedForm, 'form.cancelled', { id: 'req-1' }],
  ] as const)("closes the card of %s answered in OpenCode's own terminal and lets the turn go on", async (_case, dialect, asked, settledType, settled) => {
    const f = await startAnswerElsewhereFixture(dialect);
    try {
      const { work } = await f.ask(asked);
      await f.emit(settledType, { ...settled, sessionID: 'ses-1', ...('requestID' in settled ? { requestID: 'another' } : { id: 'another' }) });
      expect(f.openCards()).toHaveLength(1);
      await f.emit(settledType, settled);
      await vi.waitFor(() => expect(f.openCards()).toHaveLength(0));
      await work;
      expect(f.client.permissionReply).not.toHaveBeenCalled();
      expect(f.client.questionReply).not.toHaveBeenCalled();
      expect(f.client.questionReject).not.toHaveBeenCalled();
      expect(readTurnEnds(f.runtimeEvents)).toEqual([]);
      await f.finishTurn();
      expect(readTurnEnds(f.runtimeEvents)).toEqual(['turn-complete']);
      expect(f.client.sessionAbort).not.toHaveBeenCalled();
    } finally { await f.dispose(); }
  });

  it.each([
    ['approval', 'v1', askedCommand, 404],
    ['approval', 'v2', askedV2Command, 404],
    ['question', 'v1', askedQuestion, 404],
    ['question', 'v2', askedForm, 409],
  ] as const)('goes on when a pressed %s was already settled in OpenCode %s', async (kind, dialect, asked, status) => {
    const f = await startAnswerElsewhereFixture(dialect);
    const gone = new OpenCodeServerHttpError({ message: 'Request not found: req-1', operation: 'server_request', status });
    vi.mocked(f.client.permissionReply).mockRejectedValue(gone);
    vi.mocked(f.client.questionReply).mockRejectedValue(gone);
    try {
      const { work, id } = await f.ask(asked);
      if (kind === 'approval') await f.respond(id);
      else await f.answer(id);
      await work;
      expect(kind === 'approval' ? f.client.permissionReply : f.client.questionReply).toHaveBeenCalledOnce();
      expect(f.openCards()).toHaveLength(0);
      expect(f.client.sessionAbort).not.toHaveBeenCalled();
      expect(readTurnEnds(f.runtimeEvents)).toEqual([]);
      await f.finishTurn();
      expect(readTurnEnds(f.runtimeEvents)).toEqual(['turn-complete']);
    } finally { await f.dispose(); }
  });

  it("closes a question's card when its turn is stopped", async () => {
    const f = await startAnswerElsewhereFixture('v1');
    try {
      const { work } = await f.ask(askedQuestion);
      await f.runtime.cancelTurn();
      await vi.waitFor(() => expect(f.openCards()).toHaveLength(0));
      await work;
      expect(readTurnEnds(f.runtimeEvents)).toEqual(['turn-cancelled']);
    } finally { await f.dispose(); }
  });

  it('settles Stop as cancelled when the host withdraws a question before native abort finishes', async () => {
    const f = await startAnswerElsewhereFixture('v1');
    let acknowledgeAbort = () => {};
    const abort = new Promise<void>(resolve => { acknowledgeAbort = resolve; });
    vi.mocked(f.client.sessionAbort).mockImplementationOnce(() => abort);
    let stop: Promise<void> | undefined;
    try {
      const { work } = await f.ask(askedQuestion);
      const withdrawal = f.withdrawForegroundRequests();
      stop = f.runtime.cancelTurn();
      await withdrawal;
      await work;
      expect(f.openCards()).toEqual([]);
      acknowledgeAbort();
      await stop;
      expect(readTurnEnds(f.runtimeEvents)).toEqual(['turn-cancelled']);
    } finally {
      acknowledgeAbort();
      await stop?.catch(() => undefined);
      await f.dispose();
    }
  });

  it('ends the turn as stopped when the approval was refused elsewhere and OpenCode stops', async () => {
    const f = await startAnswerElsewhereFixture('v1');
    try {
      const { work } = await f.ask(askedCommand);
      await f.emit('permission.replied', { requestID: 'req-1', reply: 'reject' });
      await work;
      await f.emit('session.idle', {});
      expect(f.runtimeEvents).toContainEqual(expect.objectContaining({ kind: 'turn-cancelled', reason: 'user' }));
      expect(readTurnEnds(f.runtimeEvents)).toEqual(['turn-cancelled']);
    } finally { await f.dispose(); }
  });

  it("closes a child's card when it was answered elsewhere", async () => {
    const f = await startAnswerElsewhereFixture('v1');
    try {
      await f.emit('session.created', { info: { id: 'child', parentID: 'ses-1' } });
      const { work } = await f.ask([askedCommand[0], { ...askedCommand[1], sessionID: 'child' }]);
      await f.emit('permission.replied', { sessionID: 'child', requestID: 'req-1', reply: 'once' });
      await vi.waitFor(() => expect(f.openCards()).toHaveLength(0));
      await work;
      expect(f.client.permissionReply).not.toHaveBeenCalled();
      expect(readTurnEnds(f.runtimeEvents)).toEqual([]);
    } finally { await f.dispose(); }
  });

  it('ends a Run whose end was missed while the event connection was down', async () => {
    const client = createClientFixture();
    vi.mocked(client.sessionStatus).mockResolvedValue({ type: 'busy' });
    const operations = await createStartedRuntime({ client, dialect: 'v2', executionRunId: 'missed-idle-run' });
    const run = createOpenCodeExecutionRunConversation({ operations, executionRunId: 'missed-idle-run',
      disposeOperations: () => operations.resetOrDisposeRuntime() });
    const events: AgentExecutionRunConversationEventV1[] = [];
    run.watch(event => events.push(event));
    const reconnect = () => operations.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
    const ends = () => events.filter(event => event.kind === 'turn-complete' || event.kind === 'turn-failed');
    try {
      await expect(run.send({ inputIds: ['input'], input: { text: 'work' }, delivery: { kind: 'newTurn', turnId: 'run-turn' } }))
        .resolves.toMatchObject({ status: 'admitted' });
      await operations.handleProviderEvent({ payload: { type: 'session.status', properties: { sessionID: 'ses-1', status: { type: 'busy' } } } });
      await reconnect();
      expect(ends()).toEqual([]);

      const messages = await client.sessionMessages({ sessionId: 'ses-1' });
      const user = messages.at(-1) as Readonly<{ info: Readonly<{ id: string }> }>;
      client.setMessages([...messages, { info: { id: 'msg-final', role: 'assistant', sessionID: 'ses-1', parentID: user.info.id,
        finish: 'stop', time: { created: Date.now(), completed: Date.now() } }, parts: [{ id: 'final', type: 'text', text: 'All done' }] }]);
      vi.mocked(client.sessionStatus).mockResolvedValue({ type: 'idle' });
      await reconnect();
      await reconnect();
      expect(events).toContainEqual(expect.objectContaining({ kind: 'transcript-message-committed', text: 'All done' }));
      expect(ends()).toEqual([expect.objectContaining({ kind: 'turn-complete', turnId: 'run-turn' })]);
    } finally { await run.dispose(); }
  });

  it('answers what OpenCode would repeat from the Session answer, and asks again in Plan', async () => {
    const rpc = new ServerBoundPermissionRpcHandlerManager('opencode-session-answer');
    const session = createMutableApiSessionClientFixture({ sessionId: 'opencode-session-answer', overrides: {
      rpcHandlerManager: rpc as unknown as ApiSessionClient['rpcHandlerManager'],
    } });
    const handler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[OpenCode Session answer]', getWorkspaceWrites: () => 'allow' });
    const lifetime = new AbortController();
    const services = createNativeAgentSessionServices({ permissionHandler: handler,
      pluginId: 'happier.agent.opencode', contributionId: 'opencode', runtimeId: 'opencode/runtime',
      sessionId: session.sessionId, occurrenceId: 'opencode-session-answer', signal: lifetime.signal, isCurrent: () => true });
    const { ctx } = createContextFixture();
    ctx.sessions.current.permissions.requestDecision = services.interactions.requestApproval;
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client });
    // OpenCode 2.x: `save` is what its own "always" would keep for the whole project; 1.x calls it `always`.
    const ask = async (id: string, request: Record<string, unknown>, choiceId?: string) => {
      const event = normalizeOpenCodeV2Event('permission.asked', { id, sessionID: 'ses-1', ...request });
      const pending = runtime.handleProviderEvent({ payload: { type: event.type, properties: event.properties } });
      if (choiceId) {
        await vi.waitFor(() => expect(Object.keys(session.__getAgentState().requests ?? {})).toHaveLength(1));
        const [requestId] = Object.keys(session.__getAgentState().requests ?? {});
        await rpc.handlers.get('session.permission.respond')!({ id: requestId, nativeChoice: { requirementId: id, choiceId } });
      }
      await pending;
      expect(client.permissionReply).toHaveBeenLastCalledWith(expect.objectContaining({
        requestId: id, reply: choiceId === 'deny' ? 'reject' : 'once',
      }));
    };
    const build = { action: 'shell', resources: ['npm run build'], save: ['npm run *'] };
    const directory = { action: 'external_directory', resources: ['/srv/shared/*'], save: ['/srv/shared/*'] };
    try {
      await ask('build', build, 'allow_session');
      await ask('test', { ...build, resources: ['npm run test'] });
      await ask('publish', { action: 'shell', resources: ['npm run build', 'npm publish'], save: ['npm run *', 'npm publish *'] }, 'deny');
      await ask('directory', directory, 'allow_session');
      await ask('directory-again', directory);
      await ask('other-directory', { ...directory, resources: ['/etc/*'], save: ['/etc/*'] }, 'deny');
      handler.setPermissionMode('plan');
      await ask('plan', build, 'deny');
    } finally {
      lifetime.abort();
      await handler.abortPendingRequestsAndFlush('test cleanup');
      await runtime.resetOrDisposeRuntime();
      await session.close();
    }
  });

  // OpenCode 2.x names one permission for several tools, and asks for a directory outside the working folder on its own.
  it.each([
    ['a listed Write', ['Write'], ['write', { path: 'a.ts', content: 'x' }], ['edit', 'a.ts'], 'asks'],
    ['a listed Edit for another file tool', ['Edit'], ['write', { path: 'a.ts', content: 'x' }], ['edit', 'a.ts'], 'asks'],
    ['a listed Task', ['Task'], ['subagent', { prompt: 'look' }], ['subagent', 'explore'], 'asks'],
    ['a listed read of another directory', ['Read'], ['read', { path: '/srv/shared/a.md' }], ['external_directory', '/srv/shared/*'], 'asks'],
    ['a listed command in another directory', ['Bash(git:*)'], ['shell', { command: 'git -C /srv/shared status' }], ['external_directory', '/srv/shared/*'], 'asks'],
    ['a file change without a listed file tool', ['Read', 'Task'], ['write', { path: 'a.ts', content: 'x' }], ['edit', 'a.ts'], 'refuses'],
    ['a directory for an unlisted command', ['Bash(git:*)'], ['shell', { command: 'ls /srv/shared' }], ['external_directory', '/srv/shared/*'], 'refuses'],
    ['a directory without a known call', ['Read'], null, ['external_directory', '/srv/shared/*'], 'refuses'],
    ['a listed Write under a Role that keeps files unchanged', ['Write'], ['write', { path: 'a.ts', content: 'x' }], ['edit', 'a.ts'], 'refuses', 'deny'],
  ] as const)('with a chosen tool list, answers %s', async (_case, allowedTools, call, [action, resource], outcome, workspaceWrites: 'allow' | 'deny' = 'allow') => {
    const rpc = new ServerBoundPermissionRpcHandlerManager('opencode-tool-list');
    const session = createMutableApiSessionClientFixture({ sessionId: 'opencode-tool-list', overrides: {
      rpcHandlerManager: rpc as unknown as ApiSessionClient['rpcHandlerManager'],
      getMetadataSnapshot: () => ({ allowedTools: [...allowedTools], unlistedTools: 'deny' }) as unknown as ReturnType<ApiSessionClient['getMetadataSnapshot']>,
    } });
    const handler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[OpenCode tool list]', getWorkspaceWrites: () => workspaceWrites });
    const lifetime = new AbortController();
    const services = createNativeAgentSessionServices({ permissionHandler: handler,
      pluginId: 'happier.agent.opencode', contributionId: 'opencode', runtimeId: 'opencode/runtime',
      sessionId: session.sessionId, occurrenceId: 'opencode-tool-list', signal: lifetime.signal, isCurrent: () => true });
    const { ctx } = createContextFixture();
    ctx.sessions.current.permissions.requestDecision = services.interactions.requestApproval;
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, dialect: 'v2',
      toolPolicy: { allowedTools: [...allowedTools], unlistedTools: 'deny', workspaceWrites } });
    const send = (type: string, data: Record<string, unknown>) => {
      const event = normalizeOpenCodeV2Event(type, { sessionID: 'ses-1', ...data });
      return runtime.handleProviderEvent({ payload: { type: event.type, properties: event.properties } });
    };
    try {
      if (call) {
        await send('session.tool.input.started', { assistantMessageID: 'msg-1', id: 'call-1', name: call[0] });
        await send('session.tool.called', { assistantMessageID: 'msg-1', id: 'call-1', input: call[1], executed: false });
      }
      const pending = send('permission.asked', { id: 'per-1', action, resources: [resource], save: [resource],
        source: { type: 'tool', messageID: 'msg-1', id: 'call-1' } });
      if (outcome === 'asks') {
        await vi.waitFor(() => expect(Object.keys(session.__getAgentState().requests ?? {})).toHaveLength(1));
        const [requestId, request] = Object.entries(session.__getAgentState().requests ?? {})[0]!;
        // The person sees the call, and the directory it needs.
        expect(request.arguments).toMatchObject({ ...call?.[1], ...(action === 'external_directory' ? { patterns: [resource] } : {}) });
        await rpc.handlers.get('session.permission.respond')!({ id: requestId, nativeChoice: { requirementId: 'per-1', choiceId: 'allow' } });
      }
      await pending;
      expect(session.__getAgentState().requests ?? {}).toEqual({});
      expect(client.permissionReply).toHaveBeenLastCalledWith(expect.objectContaining({ requestId: 'per-1', reply: outcome === 'asks' ? 'once' : 'reject' }));
    } finally {
      lifetime.abort();
      await handler.abortPendingRequestsAndFlush('test cleanup');
      await runtime.resetOrDisposeRuntime();
      await session.close();
    }
  });

  it.each([undefined, { reason: 'dynamic' }])('asks to approve the exact shell command of a live V2 request (metadata %s)', async (metadata) => {
    const permissionRequests: InteractionTransientApprovalAuthorRequestV1[] = [];
    const { ctx } = createContextFixture();
    ctx.sessions.current.permissions.requestDecision = async (request) => {
      permissionRequests.push(request);
      return { requestId: 'approval-denied', kind: 'approval', status: 'declined' };
    };
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client });
    const command = 'git status && rm -rf build > out.log';
    const call = { sessionID: 'ses-1', assistantMessageID: 'msg-shell', id: 'call-shell' };
    // OpenCode 2.5.1: the shell tool's input carries the command; its permission request names that call as its
    // source and lists the parsed subcommands as resources, with no metadata unless the scanner gave up.
    for (const [type, data] of [
      ['session.tool.input.started', { ...call, name: 'shell' }],
      ['session.tool.called', { ...call, input: { command, description: 'Check and clean' }, executed: false }],
      ['permission.asked', { id: 'per_shell', sessionID: 'ses-1', action: 'shell', resources: ['git status', 'rm -rf build'],
        source: { type: 'tool', messageID: call.assistantMessageID, id: call.id }, ...(metadata ? { metadata } : {}) }],
    ] as const) {
      const normalized = normalizeOpenCodeV2Event(type, data);
      await runtime.handleProviderEvent({ payload: { type: normalized.type, properties: normalized.properties } });
    }
    const subject = permissionRequests[0]?.subject;
    if (subject?.kind !== 'tool') throw new Error('Expected one tool approval');
    expect(subject.input).toEqual({ command, description: 'Check and clean' });
    expect(formatPermissionRequestSummary({ toolName: subject.name, toolInput: subject.input })).toBe(`Run: ${command}`);
    expect(client.permissionReply).toHaveBeenCalledExactlyOnceWith({ sessionId: 'ses-1', requestId: 'per_shell', reply: 'reject', message: expect.any(String) });

    // The same call's directory access is a different permission: it keeps the directories it asks for.
    const directory = normalizeOpenCodeV2Event('permission.asked', { id: 'per_dir', sessionID: 'ses-1', action: 'external_directory',
      resources: ['/srv/shared/*'], source: { type: 'tool', messageID: call.assistantMessageID, id: call.id } });
    await runtime.handleProviderEvent({ payload: { type: directory.type, properties: directory.properties } });
    expect(permissionRequests[1]?.subject).toEqual({ kind: 'tool', name: 'external_directory', input: { patterns: ['/srv/shared/*'] } });
  });

  it('bridges OpenCode permission asks through the session permission service and replies once', async () => {
    const permissionRequests: unknown[] = [];
    const { ctx } = createContextFixture();
    ctx.sessions.current.permissions.requestDecision = async (request) => {
      permissionRequests.push(request);
      return { requestId: 'approval-denied', kind: 'approval', status: 'declined' };
    };
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client });

    await runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_123',
          permission: 'bash',
          patterns: ['echo "WAVE90_CLI_SURFACE_OK"'],
        },
      },
    });
    await runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_123',
          permission: 'bash',
          patterns: ['echo "WAVE90_CLI_SURFACE_OK"'],
        },
      },
    });

    expect(permissionRequests).toEqual([
      expect.objectContaining({
        subject: expect.objectContaining({
          kind: 'tool',
          name: 'bash',
          input: expect.objectContaining({
            patterns: ['echo "WAVE90_CLI_SURFACE_OK"'],
          }),
        }),
      }),
    ]);
    expect(client.permissionReply).toHaveBeenCalledTimes(1);
    expect(client.permissionReply).toHaveBeenCalledWith({
      sessionId: 'ses-1',
      requestId: 'per_123',
      reply: 'reject',
      message: expect.any(String),
    });
  });

  it('sends the host refusal code to OpenCode on an ordinary denial', async () => {
    const { ctx } = createContextFixture();
    ctx.sessions.current.permissions.requestDecision = async () => ({
      requestId: 'approval-denied', kind: 'approval', status: 'declined',
      reasonCode: 'causal_permission_authority_invalid',
    });
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client });

    await runtime.handleProviderEvent({ payload: { type: 'permission.asked', properties: {
      sessionID: 'ses-1', id: 'per_denied', permission: 'bash', patterns: ['git status'],
    } } });

    expect(client.permissionReply).toHaveBeenCalledWith({
      sessionId: 'ses-1', requestId: 'per_denied', reply: 'reject', message: 'Happier can’t tell whose request this turn answers, so it didn’t run this. Ask the person to send a message, then try again.',
    });
  });

  it('reattaches provider event subscription after a stream drop before later permission asks', async () => {
    const permissionRequests: unknown[] = [];
    const { ctx } = createContextFixture({
      onPermissionDecision: async (request) => {
        permissionRequests.push(request);
        return { decision: 'approved' };
      },
    });
    const client = createClientFixture();
    const subscriptionHandlers: Array<(
      event: unknown,
      delivery: Readonly<{ provenance: 'accepted-live'; connectionGeneration: number }>,
    ) => void> = [];
    let rejectFirstSubscription!: (reason?: unknown) => void;
    vi.mocked(client.subscribeGlobalEvents).mockImplementation(({ onEvent }) => {
      subscriptionHandlers.push(onEvent);
      if (subscriptionHandlers.length === 1) {
        return new Promise<void>((_resolve, reject) => {
          rejectFirstSubscription = reject;
        });
      }
      return new Promise<void>(() => undefined);
    });

    await createStartedRuntime({ ctx, client });

    expect(client.subscribeGlobalEvents).toHaveBeenCalledTimes(1);
    expect(client.subscribeGlobalEvents).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'ses-1',
    }));
    rejectFirstSubscription(new Error('stream dropped'));
    await expect.poll(() => vi.mocked(client.subscribeGlobalEvents).mock.calls.length).toBe(2);

    subscriptionHandlers[1]?.({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_after_reconnect',
          permission: 'bash',
          patterns: ['pwd'],
        },
      },
    }, { provenance: 'accepted-live', connectionGeneration: 2 });

    await expect.poll(() => vi.mocked(client.permissionReply).mock.calls.length).toBe(1);
    expect(permissionRequests).toEqual([
      expect.objectContaining({
        subject: expect.objectContaining({
          kind: 'tool',
          name: 'bash',
        }),
      }),
    ]);
    expect(client.permissionReply).toHaveBeenCalledWith({
      sessionId: 'ses-1',
      requestId: 'per_after_reconnect',
      reply: 'once',
    });
  });

  it('fails OpenCode permission asks closed when the session permission service errors', async () => {
    const permissionError = new Error('permission surface unavailable');
    const { ctx, logs } = createContextFixture({
      onPermissionDecision: async () => {
        throw permissionError;
      },
    });
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client });

    await runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_fail_closed',
          permission: 'bash',
          patterns: ['pwd'],
        },
      },
    });

    expect(client.permissionReply).toHaveBeenCalledWith({
      sessionId: 'ses-1',
      requestId: 'per_fail_closed',
      reply: 'reject',
      message: expect.stringContaining('failed closed'),
    });
    expect(logs).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'debug',
        message: expect.stringContaining('permission'),
        fields: expect.objectContaining({ error: permissionError }),
      }),
    ]));
  });

  it('rejects malformed OpenCode permission asks without presenting an approvable generic tool', async () => {
    const onPermissionDecision = vi.fn(async () => ({ decision: 'approved' as const }));
    const { ctx } = createContextFixture({ onPermissionDecision });
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client });

    await runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_malformed',
          patterns: ['pwd'],
        },
      },
    });
    await runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_ambiguous',
          permission: 'bash',
          action: { permission: 'edit' },
          patterns: ['pwd'],
        },
      },
    });

    expect(onPermissionDecision).not.toHaveBeenCalled();
    expect(client.permissionReply).toHaveBeenCalledTimes(2);
    expect(client.permissionReply).toHaveBeenNthCalledWith(1, {
      sessionId: 'ses-1',
      requestId: 'per_malformed',
      reply: 'reject',
      message: 'OpenCode permission request was malformed or ambiguous.',
    });
    expect(client.permissionReply).toHaveBeenNthCalledWith(2, {
      sessionId: 'ses-1',
      requestId: 'per_ambiguous',
      reply: 'reject',
      message: 'OpenCode permission request was malformed or ambiguous.',
    });
  });

  it('replies to turnless OpenCode permission asks even if a Happier turn starts before the decision', async () => {
    let resolvePermissionDecision: ((value: { decision: 'approved' }) => void) | null = null;
    const pendingPermissionDecision = new Promise<{ decision: 'approved' }>((resolve) => {
      resolvePermissionDecision = resolve;
    });
    const { ctx, harness } = createContextFixture({
      onPermissionDecision: async () => await pendingPermissionDecision,
    });
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });

    const permissionAsk = runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_turnless',
          permission: 'bash',
          patterns: ['pwd'],
        },
      },
    });
    void permissionAsk.catch(() => undefined);
    await Promise.resolve();

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    resolvePermissionDecision?.({ decision: 'approved' });
    await permissionAsk;

    expect(client.permissionReply).toHaveBeenCalledWith({
      sessionId: 'ses-1',
      requestId: 'per_turnless',
      reply: 'once',
    });
  });

  it('drops a turnless OpenCode permission decision when its runtime generation retires', async () => {
    let resolvePermissionDecision: ((value: { decision: 'approved' }) => void) | null = null;
    const pendingPermissionDecision = new Promise<{ decision: 'approved' }>((resolve) => {
      resolvePermissionDecision = resolve;
    });
    const generationAbort = new AbortController();
    const { ctx, harness } = createContextFixture({
      onPermissionDecision: async () => await pendingPermissionDecision,
    });
    const generationScopedContext: OpenCodeRuntimeContext = {
      ...ctx,
      abort: {
        signal: generationAbort.signal,
        compose: (signals) => AbortSignal.any(signals),
      },
    };
    const client = createClientFixture();
    const runtime = await createStartedRuntime({
      ctx: generationScopedContext,
      client,
      harness,
    });

    const permissionAsk = runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_retired_turnless',
          permission: 'bash',
          patterns: ['pwd'],
        },
      },
    });
    void permissionAsk.catch(() => undefined);
    await Promise.resolve();

    generationAbort.abort(new Error('runtime generation retired'));
    resolvePermissionDecision?.({ decision: 'approved' });
    await permissionAsk;

    expect(client.permissionReply).not.toHaveBeenCalled();
  });

  it('keeps turns open for live provider tool work until reconnect history supplies terminal evidence', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            type: 'tool',
            sessionID: 'ses-1',
            callID: 'call-1',
            tool: 'bash',
            state: { status: 'running' },
          },
        },
      },
    });

    await runtime.waitForTurnCompletion();
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);

    client.setMessages([
      {
        parts: [
          {
            type: 'tool',
            sessionID: 'ses-1',
            callID: 'call-1',
            tool: 'bash',
            state: { status: 'completed' },
          },
        ],
      },
    ]);
    await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
  });

  it('publishes live OpenCode tool parts as canonical runtime tool events', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');

    const turnStart = runtimeEvents.find((event) => event.kind === 'turn-start');
    const turnId = (turnStart as { turnId?: string } | undefined)?.turnId;
    expect(turnId).toBeTruthy();

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'part-tool-1',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-tool-1',
            callID: 'call-tool-1',
            tool: 'bash',
            state: {
              status: 'running',
              input: { command: 'pwd' },
            },
          },
        },
      },
    });

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'part-tool-1',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-tool-1',
            callID: 'call-tool-1',
            tool: 'bash',
            state: {
              status: 'completed',
              input: { command: 'pwd' },
              output: 'repo\n',
              title: 'repo/probe.txt',
              metadata: { preview: 'repo' },
            },
          },
        },
      },
    });

    expect(runtimeEvents).toContainEqual(expect.objectContaining({
      kind: 'tool-call',
      sessionId: 'happy-session-1',
      turnId,
      toolCallId: 'call-tool-1',
      toolName: 'bash',
      toolInput: { command: 'pwd' },
    }));
    expect(runtimeEvents).toContainEqual(expect.objectContaining({
      kind: 'tool-result',
      sessionId: 'happy-session-1',
      turnId,
      toolCallId: 'call-tool-1',
      output: {
        output: 'repo\n',
        title: 'repo/probe.txt',
        metadata: { preview: 'repo' },
      },
    }));
  });

  it.each([false, true])('backfills current-turn OpenCode tool events from completed history before assistant commit (live overlap=%s)', async (liveOverlap) => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    // Real OpenCode 1.19.0 HTTP history from the authorized r1112u capture.
    // Only identities change to bind the recording to this host admission.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(recordedNativeHistory.history.body[0]!.info.time.created - 1);
    let history: unknown[] = [];
    const recordedUserId = recordedNativeHistory.history.body[0]!.info.id;
    const nativeClient = createOpenCodeServerClient({ dialect: 'v1', transport: {
      fetch: async () => { throw new Error('SSE is outside this recorded-history keeper'); },
      request: async request => {
        expect(new URL(request.url, 'http://recorded-opencode').pathname).toBe('/session/ses-1/message');
        return { ok: true, status: 200, headers: {},
          text: async () => JSON.stringify(history), json: async () => history,
          arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(history)).buffer };
      },
    } });
    Object.assign(client, { sessionMessages: nativeClient.sessionMessages });
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async input => {
      history = JSON.parse(JSON.stringify(recordedNativeHistory.history.body)
        .replaceAll(recordedNativeHistory.provenance.nativeSessionId, 'ses-1')
        .replaceAll(recordedUserId, input.messageId!));
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    const native = createNativeSessionRuntimeForTest(runtime);
    const nativeEvents: AgentSessionRuntimeEvent[] = [];
    const subscription = native.watch(event => nativeEvents.push(AgentSessionRuntimeEventSchema.parse(event)));

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('Call the shell tool once to run printf QA_OPENCODE_FRAME_CAPTURE. Then reply QA_CAPTURED. Do not read or modify any files.');
    if (liveOverlap) {
      const toolPart = recordedNativeHistory.history.body[1]!.parts.find(part => part.type === 'tool');
      expect(toolPart).toBeDefined();
      await runtime.handleProviderEvent({ payload: {
        type: 'message.part.updated',
        properties: { part: { ...toolPart, sessionID: 'ses-1' } },
      } });
    }
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    const turnStart = runtimeEvents.find((event) => event.kind === 'turn-start');
    const turnId = (turnStart as { turnId?: string } | undefined)?.turnId;
    expect(turnId).toBeTruthy();

    const toolCallIndex = runtimeEvents.findIndex((event) => event.kind === 'tool-call');
    const toolResultIndex = runtimeEvents.findIndex((event) => event.kind === 'tool-result');
    const assistantCommitIndex = runtimeEvents.findIndex((event) => event.kind === 'transcript-agent-message-committed');
    const turnCompleteIndex = runtimeEvents.findIndex((event) => event.kind === 'turn-complete');

    expect(toolCallIndex).toBeGreaterThan(-1);
    expect(toolResultIndex).toBeGreaterThan(toolCallIndex);
    expect(assistantCommitIndex).toBeGreaterThan(toolResultIndex);
    expect(turnCompleteIndex).toBeGreaterThan(assistantCommitIndex);
    expect(runtimeEvents[toolCallIndex]).toEqual(expect.objectContaining({
      kind: 'tool-call',
      sessionId: 'happy-session-1',
      turnId,
      toolCallId: 'call_01a1d1e45a6d75ae91388c40c499f813',
      toolName: 'bash',
      toolInput: { command: 'printf QA_OPENCODE_FRAME_CAPTURE' },
    }));
    expect(runtimeEvents[toolResultIndex]).toEqual(expect.objectContaining({
      kind: 'tool-result',
      sessionId: 'happy-session-1',
      turnId,
      toolCallId: 'call_01a1d1e45a6d75ae91388c40c499f813',
      output: expect.objectContaining({ output: 'QA_OPENCODE_FRAME_CAPTURE' }),
    }));
    expect(runtimeEvents[assistantCommitIndex]).toEqual(expect.objectContaining({
      kind: 'transcript-agent-message-committed',
      turnId,
      localId: 'opencode:ses-1:msg_1d1e43635001g86sUN85uXUTeR',
      body: {
        type: 'message',
        message: 'Calling shell capture as requested.',
      },
    }));
    expect(nativeEvents).toContainEqual(expect.objectContaining({
      kind: 'transcript-message-committed', turnId,
      messageId: 'opencode:ses-1:msg_1d1e43635001g86sUN85uXUTeR', text: 'Calling shell capture as requested.',
    }));
    expect(runtimeEvents.filter(event => event.kind === 'tool-call')).toHaveLength(1);
    expect(runtimeEvents.filter(event => event.kind === 'tool-result')).toHaveLength(1);
    expect(runtimeEvents.filter(event => event.kind === 'transcript-agent-message-committed')
      .map(event => event.body)).toEqual([
      { type: 'message', message: 'Calling shell capture as requested.' },
      { type: 'message', message: 'QA_CAPTURED' },
    ]);
    subscription.dispose();
    await native.dispose();
  });

  it('does not duplicate OpenCode tool events when history repeats live-published parts', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'part-tool-live',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-live-tool-assistant',
            callID: 'call-live-tool',
            tool: 'bash',
            state: {
              status: 'running',
              input: { command: 'pwd' },
            },
          },
        },
      },
    });
    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'part-tool-live',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-live-tool-assistant',
            callID: 'call-live-tool',
            tool: 'bash',
            state: {
              status: 'completed',
              input: { command: 'pwd' },
              output: 'repo\n',
            },
          },
        },
      },
    });

    client.setMessages([
      {
        info: {
          id: 'msg-live-tool-assistant',
          role: 'assistant',
          sessionID: 'ses-1',
          time: { completed: Date.now() },
        },
        parts: [
          {
            id: 'part-tool-live',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-live-tool-assistant',
            callID: 'call-live-tool',
            tool: 'bash',
            state: {
              status: 'completed',
              input: { command: 'pwd' },
              output: 'repo\n',
            },
          },
          { id: 'part-live-text', type: 'text', text: 'The repo path is /repo.' },
        ],
      },
    ]);
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents.filter((event) => event.kind === 'tool-call')).toHaveLength(1);
    expect(runtimeEvents.filter((event) => event.kind === 'tool-result')).toHaveLength(1);
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
  });

  it('keeps polling turns open while refreshed OpenCode history still has running provider work', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    client.setMessages([
      {
        info: { id: 'msg-running-tool', role: 'assistant', sessionID: 'ses-1' },
        parts: [
          {
            id: 'part-running-tool',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-running-tool',
            callID: 'call-running-tool',
            tool: 'bash',
            state: { status: 'running' },
          },
        ],
      },
    ]);
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.updated',
        properties: {
          info: { id: 'msg-running-tool', role: 'assistant', sessionID: 'ses-1' },
        },
      },
    });
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
  });

  it('commits observed assistant transcript text from OpenCode history before completing the turn', async () => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: 'msg-assistant-1',
            parentID: input.messageId,
            role: 'assistant',
            sessionID: 'ses-1',
            time: { created: 100, completed: 200 },
            finish: 'stop',
          },
          parts: [
            { id: 'part-text-1', type: 'text', text: 'OPENCODE_LIVE_OK' },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.updated',
        properties: {
          info: { id: 'msg-assistant-1', role: 'assistant', sessionID: 'ses-1' },
        },
      },
    });
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        localId: 'opencode:ses-1:msg-assistant-1',
        body: {
          type: 'message',
          message: 'OPENCODE_LIVE_OK',
        },
      }),
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));
    expect(transcriptAppends).toHaveLength(0);

    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    const committedAssistantEvents = runtimeEvents.filter((event) => (
      event.kind === 'transcript-agent-message-committed'
      && event.agentId === 'opencode'
      && event.body
      && typeof event.body === 'object'
      && !Array.isArray(event.body)
      && (event.body as Readonly<{ message?: unknown }>).message === 'OPENCODE_LIVE_OK'
    ));
    expect(committedAssistantEvents).toHaveLength(1);
  });

  it('commits assistant transcript text that follows the current provider user message in history', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
          },
          parts: [
            { id: 'part-user-1', type: 'text', text: 'hello' },
          ],
        },
        {
          info: {
            id: 'msg-assistant-after-user',
            parentID: input.messageId,
            role: 'assistant',
            sessionID: 'ses-1',
            time: { created: 100, completed: 200 },
            finish: 'stop',
          },
          parts: [
            { id: 'part-text-1', type: 'text', text: 'Assistant after user id' },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    runtime.beginTurnLifecycle('test-turn');
    await runtime.sendTurnPrompt('hello');
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        localId: 'opencode:ses-1:msg-assistant-after-user',
        body: {
          type: 'message',
          message: 'Assistant after user id',
        },
      }),
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));
    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'transcript-user-text' }),
    ]));
  });

  it('does not passively mirror provider user rows that came from a completed Happier turn', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
          },
          parts: [
            { id: 'part-user-1', type: 'text', text: 'internal system guidance\n\nUSER_MARKER' },
          ],
        },
        {
          info: {
            id: 'msg-happier-provider-assistant',
            role: 'assistant',
            sessionID: 'ses-1',
            parentID: input.messageId,
            finish: 'stop',
            time: { completed: Date.now() + 1 },
          },
          parts: [
            { id: 'part-assistant-1', type: 'text', text: 'USER_MARKER_OK' },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    runtime.beginTurnLifecycle('test-turn');
    await runtime.sendTurnPrompt('internal system guidance\n\nUSER_MARKER');
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));

    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-user-text',
        text: expect.stringContaining('internal system guidance'),
      }),
    ]));
  });

  it('does not passively mirror completed Happier turn user rows when OpenCode reports nested created time in seconds', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.useFakeTimers();
    vi.setSystemTime(1_782_215_218_000);
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: 1_782_215_218 },
          },
          parts: [
            { id: 'part-user-seconds', type: 'text', text: 'seconds timestamp guidance\n\nUSER_MARKER_SECONDS' },
          ],
        },
        {
          info: {
            id: 'msg-happier-provider-assistant-seconds',
            role: 'assistant',
            sessionID: 'ses-1',
            parentID: input.messageId,
            finish: 'stop',
            time: { completed: 1_782_215_219_000 },
          },
          parts: [
            { id: 'part-assistant-seconds', type: 'text', text: 'USER_MARKER_SECONDS_OK' },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('seconds timestamp guidance\n\nUSER_MARKER_SECONDS');
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));

    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-user-text',
        text: expect.stringContaining('seconds timestamp guidance'),
      }),
    ]));
  });

  it('does not passively mirror completed Happier turn user rows after runtime recreation', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
          },
          parts: [
            { id: 'part-user-1', type: 'text', text: 'internal restart guidance\n\nUSER_MARKER' },
          ],
        },
        {
          info: {
            id: 'msg-happier-provider-assistant-before-restart',
            role: 'assistant',
            sessionID: 'ses-1',
            parentID: input.messageId,
            finish: 'stop',
            time: { completed: Date.now() + 1 },
          },
          parts: [
            { id: 'part-assistant-1', type: 'text', text: 'USER_MARKER_RESTART_OK' },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('internal restart guidance\n\nUSER_MARKER');
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });
    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));

    await runtime.resetOrDisposeRuntime();
    const restartedRuntime = await createStartedRuntime({ ctx, client, harness });
    await restartedRuntime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-user-text',
        text: expect.stringContaining('internal restart guidance'),
      }),
    ]));
  });

  it('does not passively mirror provider user rows after an accepted Happier turn fails before history finality', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      providerUserMessageId = input.messageId ?? '';
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
          },
          parts: [
            { id: 'part-user-1', type: 'text', text: 'internal error-path guidance\n\nUSER_MARKER' },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    runtime.beginTurnLifecycle('test-turn');
    await runtime.sendTurnPrompt('internal error-path guidance\n\nUSER_MARKER');
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.error',
        properties: {
          sessionID: 'ses-1',
          error: { message: 'provider failed after accepting prompt' },
        },
      },
    });
    client.setMessages([
      {
        info: {
          id: providerUserMessageId,
          role: 'user',
          sessionID: 'ses-1',
          time: { created: Date.now() },
        },
        parts: [
          { id: 'part-user-1', type: 'text', text: 'internal error-path guidance\n\nUSER_MARKER' },
        ],
      },
      {
        info: {
          id: 'msg-provider-error',
          role: 'assistant',
          sessionID: 'ses-1',
          parentID: providerUserMessageId,
          time: { created: Date.now(), completed: Date.now() + 1 },
          error: { message: 'provider failed after accepting prompt' },
        },
        parts: [],
      },
    ]);
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-failed' }),
    ]));

    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-user-text',
        text: expect.stringContaining('internal error-path guidance'),
      }),
    ]));
  });

  it('preserves committed native input custody after the HTTP response fails without declaring native finality', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: 'msg-happier-provider-user-before-submit-reject',
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
          },
          parts: [
            { id: 'part-user-1', type: 'text', text: 'internal submit-reject guidance\n\nUSER_MARKER' },
          ],
        },
      ]);
      throw new Error('provider rejected after writing the user row');
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await expect(
      runtime.sendTurnPrompt('internal submit-reject guidance\n\nUSER_MARKER'),
    ).resolves.toEqual({ providerUserMessageId: 'msg-happier-provider-user-before-submit-reject' });
    expect(runtime.isHappierAuthoredProviderUserMessageId(
      'msg-happier-provider-user-before-submit-reject',
    )).toBe(true);
    expect(runtimeEvents.some(event => event.kind === 'turn-failed' || event.kind === 'turn-complete')).toBe(false);

    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-user-text',
        text: expect.stringContaining('internal submit-reject guidance'),
      }),
    ]));
  });

  it('commits assistant transcript text after OpenCode preserves the exact provider user message id', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
          },
          parts: [
            { id: 'part-user-1', type: 'text', text: '[opencode prompt stack]\nhello' },
          ],
        },
        {
          info: {
            id: 'msg-assistant-after-generated-user',
            parentID: input.messageId,
            role: 'assistant',
            sessionID: 'ses-1',
            time: { created: 100, completed: 200 },
            finish: 'stop',
          },
          parts: [
            { id: 'part-text-1', type: 'text', text: 'Assistant after generated user id' },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        localId: 'opencode:ses-1:msg-assistant-after-generated-user',
        body: {
          type: 'message',
          message: 'Assistant after generated user id',
        },
      }),
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));
  });

  it('completes a user turn from terminal assistant history while OpenCode status is unknown', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionStatus).mockResolvedValue({});
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
          },
          parts: [
            { id: 'part-user-1', type: 'text', text: '[opencode prompt stack]\nhello' },
          ],
        },
        {
          info: {
            id: 'msg-assistant-before-idle',
            parentID: input.messageId,
            role: 'assistant',
            sessionID: 'ses-1',
            time: { created: 100, completed: 200 },
            finish: 'stop',
          },
          parts: [
            { id: 'part-text-1', type: 'text', text: 'Assistant before explicit idle' },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        localId: 'opencode:ses-1:msg-assistant-before-idle',
        body: {
          type: 'message',
          message: 'Assistant before explicit idle',
        },
      }),
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));
    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);
  });

  it('keeps the turn open when OpenCode reports idle before producing assistant history', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      providerUserMessageId = input.messageId ?? '';
      client.setMessages([
        {
          info: {
            id: providerUserMessageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
            model: {
              providerID: 'opencode',
              modelID: 'big-pickle',
            },
          },
          parts: [
            {
              id: 'part-user-1',
              type: 'text',
              text: '[analyze-mode]\nhello',
            },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);

    client.setMessages([
      {
        info: {
          id: providerUserMessageId,
          role: 'user',
          sessionID: 'ses-1',
          time: { created: Date.now() },
        },
        parts: [
          { id: 'part-user-1', type: 'text', text: '[analyze-mode]\nhello' },
        ],
      },
      {
        info: {
          id: 'msg-assistant-after-delayed-idle',
          parentID: providerUserMessageId,
          role: 'assistant',
          sessionID: 'ses-1',
          modelID: 'big-pickle',
          providerID: 'opencode',
          time: { created: 100, completed: 200 },
          finish: 'stop',
        },
        parts: [
          { id: 'part-step-1', type: 'step-start' },
          { id: 'part-reasoning-1', type: 'reasoning', text: 'internal thinking' },
          { id: 'part-text-1', type: 'text', text: 'Assistant after delayed idle' },
        ],
      },
    ]);
    await runtime.handleProviderEvent({
      payload: { type: 'session.idle', properties: { sessionID: 'ses-1' } },
    });

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        localId: 'opencode:ses-1:msg-assistant-after-delayed-idle',
        body: {
          type: 'message',
          message: 'Assistant after delayed idle',
        },
      }),
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));
    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-failed' }),
    ]));
  });

  it('fails accepted prompts when idle history never produces assistant evidence', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
            model: {
              providerID: 'opencode',
              modelID: 'big-pickle',
            },
          },
          parts: [
            {
              id: 'part-user-1',
              type: 'text',
              text: '[analyze-mode]\nhello',
            },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);

    vi.setSystemTime(61_001);
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'turn-failed',
        issue: expect.objectContaining({
          agentId: 'opencode',
          code: 'opencode_empty_provider_response',
          source: 'agent_session_error',
          sanitizedPreview: expect.stringContaining('did not publish assistant'),
        }),
      }),
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        body: expect.objectContaining({
          type: 'turn_failed',
        }),
      }),
    ]));
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    expect(client.sessionMessages).toHaveBeenCalledTimes(3);
  });

  it('keeps accepted prompts open when OpenCode remains busy without assistant, tool, or error evidence', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const permissionRequests: unknown[] = [];
    const { ctx, harness, runtimeEvents } = createContextFixture({
      onPermissionDecision: async (request) => {
        permissionRequests.push(request);
        return { decision: 'approved' };
      },
    });
    const client = createClientFixture();
    vi.mocked(client.sessionStatus).mockResolvedValue({ type: 'busy' });
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
            model: {
              providerID: 'opencode',
              modelID: 'big-pickle',
            },
          },
          parts: [
            {
              id: 'part-user-1',
              type: 'text',
              text: '[analyze-mode]\nhello',
            },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    expect(client.sessionMessages).toHaveBeenCalledTimes(1);

    vi.setSystemTime(61_001);
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    expect(client.sessionMessages).toHaveBeenCalledTimes(1);

    await runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_late_busy',
          permission: 'bash',
          patterns: ['ls /tmp/happier-opencode-late-permission/'],
        },
      },
    });

    expect(permissionRequests).toEqual([
      expect.objectContaining({
        subject: expect.objectContaining({
          kind: 'tool',
          name: 'bash',
        }),
      }),
    ]);
    expect(client.permissionReply).toHaveBeenCalledWith({
      sessionId: 'ses-1',
      requestId: 'per_late_busy',
      reply: 'once',
    });
    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
  });

  it('keeps the turn open while an OpenCode permission request waits for a decision', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const permissionRequests: unknown[] = [];
    let resolvePermissionDecision: ((value: { decision: 'approved' }) => void) | null = null;
    const pendingPermissionDecision = new Promise<{ decision: 'approved' }>((resolve) => {
      resolvePermissionDecision = resolve;
    });
    const { ctx, harness, runtimeEvents } = createContextFixture({
      onPermissionDecision: async (request) => {
        permissionRequests.push(request);
        return await pendingPermissionDecision;
      },
    });
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
            model: {
              providerID: 'opencode',
              modelID: 'big-pickle',
            },
          },
          parts: [
            {
              id: 'part-user-1',
              type: 'text',
              text: '[analyze-mode]\nhello',
            },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');

    const permissionAsk = runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_waiting',
          permission: 'bash',
          patterns: ['pwd'],
        },
      },
    });
    void permissionAsk.catch(() => undefined);
    await Promise.resolve();

    expect(permissionRequests).toEqual([
      expect.objectContaining({
        subject: expect.objectContaining({
          kind: 'tool',
          name: 'bash',
        }),
      }),
    ]);

    vi.setSystemTime(61_001);
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    expect(client.permissionReply).not.toHaveBeenCalled();

    resolvePermissionDecision?.({ decision: 'approved' });
    await permissionAsk;
  });

  it('cancels pending turn-scoped OpenCode permission decisions when provider errors fail the turn', async () => {
    type PermissionDecision = Awaited<
      ReturnType<OpenCodeRuntimeContext['sessions']['current']['permissions']['requestDecision']>
    >;
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let capturedSignal: AbortSignal | null = null;
    let resolvePermissionDecision: ((value: PermissionDecision) => void) | null = null;
    let rejectPermissionDecision: ((reason: unknown) => void) | null = null;
    let permissionSettled = false;
    const pendingPermissionDecision = new Promise<PermissionDecision>((resolve, reject) => {
      resolvePermissionDecision = resolve;
      rejectPermissionDecision = reject;
    }).finally(() => {
      permissionSettled = true;
    });
    const ctxWithPermissionSignal: OpenCodeRuntimeContext = {
      ...ctx,
      sessions: {
        ...ctx.sessions,
        current: {
          ...ctx.sessions.current,
          permissions: {
            ...ctx.sessions.current.permissions,
            requestDecision: vi.fn((_request, options) => {
              capturedSignal = options?.signal ?? null;
              if (capturedSignal) {
                capturedSignal.addEventListener('abort', () => {
                  rejectPermissionDecision?.(
                    capturedSignal?.reason ?? new Error('permission aborted'),
                  );
                }, { once: true });
              }
              return pendingPermissionDecision;
            }),
          },
        },
      },
    };
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      providerUserMessageId = input.messageId ?? '';
    });
    const runtime = await createStartedRuntime({ ctx: ctxWithPermissionSignal, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    const permissionAsk = runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_provider_error_abort',
          permission: 'bash',
          patterns: ['pwd'],
        },
      },
    });
    void permissionAsk.catch(() => undefined);
    await Promise.resolve();

    try {
      expect(capturedSignal).toBeInstanceOf(AbortSignal);

      await runtime.handleProviderEvent({
        payload: {
          type: 'session.error',
          properties: {
            sessionID: 'ses-1',
            error: { message: 'provider failed while permission was pending' },
          },
        },
      });

      expect(capturedSignal?.aborted).toBe(false);
      client.setMessages([
        {
          info: { id: providerUserMessageId, role: 'user', sessionID: 'ses-1', time: { created: 10 } },
          parts: [{ id: 'part-current-user', type: 'text', text: 'hello' }],
        },
        {
          info: {
            id: 'msg-provider-error',
            role: 'assistant',
            sessionID: 'ses-1',
            parentID: providerUserMessageId,
            time: { created: 11, completed: 12 },
            error: { message: 'provider failed while permission was pending' },
          },
          parts: [],
        },
      ]);
      await runtime.handleProviderEvent({
        payload: {
          type: 'session.idle',
          properties: { sessionID: 'ses-1' },
        },
      });

      expect(capturedSignal?.aborted).toBe(true);
      await permissionAsk;
      expect(client.permissionReply).not.toHaveBeenCalled();
      expect(runtimeEvents).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: 'turn-failed' }),
      ]));
      expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    } finally {
      if (!permissionSettled) {
        resolvePermissionDecision?.({ decision: 'denied' });
        await permissionAsk.catch(() => undefined);
      }
    }
  });

  it('uses the V2 admitted prompt id without requiring immediate message projection', async () => {
    const client = createClientFixture();
    client.suppressNextNativePromptPersistence();
    vi.mocked(client.sessionPromptImplementation).mockResolvedValueOnce({
      id: 'msg_v2_admitted',
      sessionID: 'ses-1',
      admittedSeq: 12,
      delivery: 'steer',
    });
    const runtime = await createStartedRuntime({ client });

    beginTestHostTurn(runtime);
    await expect(runtime.sendTurnPrompt('accepted before projection')).resolves.toEqual({
      providerUserMessageId: 'msg_v2_admitted',
    });

    expect(client.sessionMessages).not.toHaveBeenCalled();
  });

  it('cancels the turn after a tool denial when the provider goes idle', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { ctx, harness, runtimeEvents } = createContextFixture({
      onPermissionDecision: async () => ({ decision: 'denied', rationale: 'QA denied shell access' }),
    });
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockResolvedValueOnce(undefined);
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    const { providerUserMessageId } = await runtime.sendTurnPrompt('hello');
    await runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_denied',
          permission: 'bash',
          patterns: ['pwd'],
        },
      },
    });

    client.setMessages([
      {
        info: {
          id: providerUserMessageId,
          role: 'user',
          sessionID: 'ses-1',
          time: { created: 1_000 },
        },
        parts: [
          { id: 'part-user-1', type: 'text', text: '[opencode prompt stack]\nhello' },
        ],
      },
      {
        info: {
          id: 'msg-denied-assistant',
          parentID: providerUserMessageId,
          role: 'assistant',
          sessionID: 'ses-1',
          time: { created: 1_010, completed: 1_020 },
        },
        parts: [
          {
            id: 'part-denied-tool',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-denied-assistant',
            callID: 'call-denied-tool',
            tool: 'bash',
            state: {
              status: 'error',
              input: { command: 'pwd' },
              output: 'Permission denied by user',
            },
          },
        ],
      },
    ]);

    await runtime.waitForTurnCompletion();

    expect(client.permissionReply).toHaveBeenCalledWith({
      sessionId: 'ses-1',
      requestId: 'per_denied',
      reply: 'reject',
      message: expect.any(String),
    });
    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'tool-result',
        toolCallId: 'call-denied-tool',
        isError: true,
      }),
      expect.objectContaining({ kind: 'turn-cancelled', reason: 'user' }),
    ]));
    expect(runtimeEvents.some((event) => event.kind === 'turn-failed' || event.kind === 'turn-complete')).toBe(false);
  });

  it.each([{ decision: 'denied', rationale: 'QA denied shell access' }, { decision: 'userCancelled' }] as const)(
    'cancels the turn when OpenCode aborts the assistant message after a tool request was $decision', async (result) => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { ctx, harness, runtimeEvents } = createContextFixture({
      onPermissionDecision: async () => result,
    });
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockResolvedValueOnce(undefined);
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    const { providerUserMessageId } = await runtime.sendTurnPrompt('hello');
    await runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: { sessionID: 'ses-1', id: 'per_denied_aborted', permission: 'bash', patterns: ['pwd'] },
      },
    });

    // OpenCode 2.6 ends a rejected permission by aborting the assistant message.
    client.setMessages([
      {
        info: { id: providerUserMessageId, role: 'user', sessionID: 'ses-1', time: { created: 1_000 } },
        parts: [{ id: 'part-user-1', type: 'text', text: '[opencode prompt stack]\nhello' }],
      },
      {
        info: {
          id: 'msg-denied-aborted',
          parentID: providerUserMessageId,
          role: 'assistant',
          sessionID: 'ses-1',
          time: { created: 1_010, completed: 1_020 },
          error: { name: 'MessageAbortedError', data: { message: 'The operation was aborted.' } },
        },
        parts: [{
          id: 'part-denied-aborted-tool',
          type: 'tool',
          sessionID: 'ses-1',
          messageID: 'msg-denied-aborted',
          callID: 'call-denied-aborted-tool',
          tool: 'bash',
          state: { status: 'error', input: { command: 'pwd' }, error: 'The user rejected permission to use this specific tool call.' },
        }],
      },
    ]);

    await runtime.waitForTurnCompletion();

    expect(runtimeEvents.filter((event) =>
      event.kind === 'turn-cancelled' || event.kind === 'turn-failed' || event.kind === 'turn-complete',
    )).toEqual([expect.objectContaining({ kind: 'turn-cancelled', reason: 'user' })]);
  });

  it('cancels after a tool denial when no assistant history is recorded', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { ctx, harness, runtimeEvents } = createContextFixture({
      onPermissionDecision: async () => ({ decision: 'denied', rationale: 'QA denied shell access' }),
    });
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockResolvedValueOnce(undefined);
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    const { providerUserMessageId } = await runtime.sendTurnPrompt('hello');
    await runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_denied_no_history',
          permission: 'bash',
          patterns: ['pwd'],
        },
      },
    });

    client.setMessages([
      {
        info: {
          id: providerUserMessageId,
          role: 'user',
          sessionID: 'ses-1',
          time: { created: 1_000 },
        },
        parts: [
          { id: 'part-user-1', type: 'text', text: '[opencode prompt stack]\nhello' },
        ],
      },
    ]);

    vi.setSystemTime(61_001);
    await runtime.waitForTurnCompletion();

    expect(client.permissionReply).toHaveBeenCalledWith({
      sessionId: 'ses-1',
      requestId: 'per_denied_no_history',
      reply: 'reject',
      message: expect.any(String),
    });
    expect(runtimeEvents.filter((event) =>
      event.kind === 'turn-cancelled' || event.kind === 'turn-failed' || event.kind === 'turn-complete',
    )).toEqual([expect.objectContaining({ kind: 'turn-cancelled', reason: 'user' })]);
  });

  it('keeps the turn open after a delayed permission reply resets the idle assistant grace', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    let resolvePermissionDecision: ((value: { decision: 'approved' }) => void) | null = null;
    let permissionResolved = false;
    const pendingPermissionDecision = new Promise<{ decision: 'approved' }>((resolve) => {
      resolvePermissionDecision = (value) => {
        permissionResolved = true;
        resolve(value);
      };
    });
    const { ctx, harness, runtimeEvents } = createContextFixture({
      onPermissionDecision: async () => await pendingPermissionDecision,
    });
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
            model: {
              providerID: 'opencode',
              modelID: 'big-pickle',
            },
          },
          parts: [
            {
              id: 'part-user-1',
              type: 'text',
              text: '[analyze-mode]\nhello',
            },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    const permissionAsk = runtime.handleProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          sessionID: 'ses-1',
          id: 'per_delayed',
          permission: 'bash',
          patterns: ['pwd'],
        },
      },
    });
    void permissionAsk.catch(() => undefined);
    await Promise.resolve();

    try {
      vi.setSystemTime(61_001);
      resolvePermissionDecision?.({ decision: 'approved' });
      await permissionAsk;
      expect(client.permissionReply).toHaveBeenCalledWith({
        sessionId: 'ses-1',
      requestId: 'per_delayed',
        reply: 'once',
      });

      await runtime.waitForTurnCompletion();

      expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);
      expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    } finally {
      if (!permissionResolved) {
        resolvePermissionDecision?.({ decision: 'approved' });
        await permissionAsk;
      }
    }
  });

  it('starts a fresh turn lifecycle for follow-up prompts after completing a previous turn', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementation(async (input) => {
      if (input.text === 'first') {
        client.setMessages([
          {
            info: { id: input.messageId, role: 'user', sessionID: 'ses-1', time: { created: Date.now() } },
            parts: [
              { id: 'part-user-first', type: 'text', text: '[opencode prompt stack]\nfirst' },
            ],
          },
          {
            info: {
              id: 'msg-assistant-first',
              parentID: input.messageId,
              role: 'assistant',
              sessionID: 'ses-1',
              time: { created: Date.now() + 1, completed: Date.now() + 2 },
            },
            parts: [
              { id: 'part-text-first', type: 'text', text: 'first done' },
            ],
          },
        ]);
        return;
      }
      client.setMessages([
        {
          info: { id: input.messageId, role: 'user', sessionID: 'ses-1', time: { created: Date.now() } },
          parts: [
            { id: 'part-user-second', type: 'text', text: '[opencode prompt stack]\nsecond' },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('first');
    await runtime.waitForTurnCompletion();
    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-complete' }),
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        localId: 'opencode:ses-1:msg-assistant-first',
      }),
    ]));

    vi.setSystemTime(2_000);
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('second');

    expect(runtimeEvents.filter((event) => event.kind === 'turn-start')).toHaveLength(2);

    vi.setSystemTime(63_000);
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'turn-failed',
        issue: expect.objectContaining({
          agentId: 'opencode',
          code: 'opencode_empty_provider_response',
        }),
      }),
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        body: expect.objectContaining({
          type: 'turn_failed',
        }),
      }),
    ]));
  });

  it('fails active user turns when OpenCode completes with an empty assistant message', async () => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
          },
          parts: [
            { id: 'part-user-1', type: 'text', text: '[opencode prompt stack]\nhello' },
          ],
        },
        {
          info: {
            id: 'msg-empty-assistant',
            parentID: input.messageId,
            role: 'assistant',
            sessionID: 'ses-1',
            time: { created: Date.now() + 1, completed: Date.now() + 2 },
          },
          parts: [],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'turn-failed',
        issue: expect.objectContaining({
          agentId: 'opencode',
          code: 'opencode_empty_provider_response',
          source: 'agent_session_error',
        }),
      }),
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        body: expect.objectContaining({
          type: 'turn_failed',
        }),
      }),
    ]));
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    expect(transcriptAppends).toHaveLength(0);
    expect(client.sessionMessages).toHaveBeenCalledTimes(2);
  });

  it('backs off full history refreshes while waiting for idle assistant history', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    const operations = await createStartedRuntime({ ctx, client, harness });
    const runtime = createNativeSessionRuntimeForTest(operations);

    await runtime.send({
      inputIds: ['input-history-backoff'],
      input: { text: 'hello' },
      delivery: { kind: 'newTurn', turnId: 'turn-history-backoff' },
    });
    await flushMicrotasks();

    for (let i = 0; i < 20; i += 1) {
      await vi.advanceTimersByTimeAsync(250);
      await flushMicrotasks();
    }

    expect(client.sessionStatus).toHaveBeenCalledTimes(3);
    expect(client.sessionMessages.mock.calls.length).toBeLessThanOrEqual(7);
    expect(runtime.isTurnInFlight()).toBe(true);
  });

  it('fails active user turns with the provider error recorded on the terminal assistant history message', async () => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
          },
          parts: [
            { id: 'part-user-1', type: 'text', text: '[opencode prompt stack]\nhello' },
          ],
        },
        {
          info: {
            id: 'msg-error-assistant',
            parentID: input.messageId,
            role: 'assistant',
            sessionID: 'ses-1',
            time: { created: 100, completed: 200 },
            error: {
              name: 'UnknownError',
              data: {
                message: 'Token refresh failed: 401 Authorization: Bearer sk-live-secret',
              },
            },
          },
          parts: [],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'turn-failed',
        issue: expect.objectContaining({
          agentId: 'opencode',
          code: 'opencode_provider_session_error',
          source: 'auth_error',
          sanitizedPreview: expect.stringContaining('Token refresh failed: 401'),
        }),
      }),
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        body: expect.objectContaining({
          type: 'turn_failed',
        }),
      }),
    ]));
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    expect(JSON.stringify(runtimeEvents)).not.toContain('sk-live-secret');
    expect(transcriptAppends).toHaveLength(0);
    expect(client.sessionMessages).toHaveBeenCalledTimes(2);
  });

  // The shared projector keeps the decoded turn diagnostic beside the vendor facts.
  const immediateErrorActionCause = { phase: 'agent.turn', errorClass: 'UnknownThrownValue', errorCode: null, httpStatus: null } as const;
  it.each([
    {
      label: 'Gemini HTTP 400 invalid key',
      error: { name: 'APIError', data: { statusCode: 400, message: 'API key not valid', responseBody: JSON.stringify({ error: { code: 400, message: 'Do not echo private provider prose', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }] } }) } },
      failureCause: { phase: 'authentication', failureReason: 'authentication_required', actionCause: immediateErrorActionCause, providerErrorCode: 'API_KEY_INVALID', httpStatus: 400 },
    },
    {
      label: 'credential refresh refusal',
      error: { name: 'ProviderAuthError', data: { message: 'Token refresh failed: 401 Authorization: Bearer sk-live-secret' } },
      failureCause: { phase: 'authentication', failureReason: 'authentication_required' },
    },
    {
      label: 'loaded Muse authentication failure without response evidence',
      error: { name: 'ProviderAuthError', data: { providerID: 'meta', message: 'Authentication failed' } },
      failureCause: { phase: 'authentication', failureReason: 'authentication_required' },
    },
    {
      label: 'explicit attestation refusal',
      error: { name: 'APIError', data: { statusCode: 403, message: 'Authentication failed', responseBody: JSON.stringify({ error: { code: 'client_attestation_denied', message: 'Authorization: Bearer sk-live-secret' } }) } },
      failureCause: { phase: 'turn', code: 'client_attestation_denied', failureReason: 'permission_denied', actionCause: immediateErrorActionCause, providerErrorCode: 'client_attestation_denied', httpStatus: 403 },
    },
    {
      label: 'forbidden response without attestation evidence',
      error: { name: 'APIError', data: { statusCode: 403, message: 'Authentication failed', responseBody: JSON.stringify({ error: { code: 'permission_error' } }) } },
      failureCause: { phase: 'authentication', failureReason: 'authentication_required', actionCause: immediateErrorActionCause, providerErrorCode: 'permission_error', httpStatus: 403 },
    },
    {
      label: 'invalid credential without attestation evidence',
      error: { name: 'APIError', data: { statusCode: 401, message: 'Authentication failed', responseBody: JSON.stringify({ error: { code: 'invalid_api_key' } }) } },
      failureCause: { phase: 'authentication', failureReason: 'authentication_required', actionCause: immediateErrorActionCause, httpStatus: 401, providerErrorCode: 'invalid_api_key' },
    },
  ])('fails and confirms provider acceptance from an immediate assistant error prompt response: $label', async ({ error, failureCause }) => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    const immediateAssistantError = {
      info: {
        id: 'msg-immediate-error',
        role: 'assistant',
        sessionID: 'ses-1',
        time: { created: Date.now() },
        error,
      },
      parts: [],
    };
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => ({
      ...immediateAssistantError,
      info: {
        ...immediateAssistantError.info,
        parentID: input.messageId,
      },
    }));
    const operations = await createStartedRuntime({ ctx, client, harness });
    const runtime = createNativeSessionRuntimeForTest(operations);
    const nativeEvents: AgentSessionRuntimeEvent[] = [];
    runtime.watch((event) => nativeEvents.push(event));

    await expect(runtime.send({
      inputIds: ['input-immediate-error'],
      input: { text: 'hello' },
      delivery: { kind: 'newTurn', turnId: 'turn-immediate-error' },
    })).resolves.toMatchObject({ status: 'admitted' });

    await vi.waitFor(() => {
      expect(runtimeEvents).toEqual(expect.arrayContaining([
        expect.objectContaining({
          kind: 'turn-failed',
          issue: expect.objectContaining({
            agentId: 'opencode',
            code: 'opencode_provider_session_error',
            source: 'auth_error',
            failureCause,
          }),
        }),
      ]));
    });

    expect(nativeEvents.filter((event) => event.kind === 'input-accepted')).toHaveLength(1);
    expect(nativeEvents).toContainEqual(expect.objectContaining({ kind: 'turn-failed', diagnostic: expect.objectContaining({ details: expect.objectContaining({ failureCause }) }) }));
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    expect(JSON.stringify(runtimeEvents)).not.toContain('sk-live-secret');
    expect(transcriptAppends).toHaveLength(0);
    await runtime.dispose?.();
  });

  it('does not attribute stale assistant errors from an older identical prompt to the active turn', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: { id: 'msg-older-user', role: 'user', sessionID: 'ses-1' },
          parts: [
            { id: 'part-older-user', type: 'text', text: '[opencode prompt stack]\nrepeat me' },
          ],
        },
        {
          info: {
            id: 'msg-older-error-assistant',
            role: 'assistant',
            sessionID: 'ses-1',
            time: { created: 100, completed: 200 },
            error: {
              name: 'StaleProviderError',
              data: {
                message: 'stale provider error from earlier repeated prompt',
              },
            },
          },
          parts: [],
        },
        {
          info: { id: 'msg-current-rewritten-user', role: 'user', sessionID: 'ses-1' },
          parts: [
            { id: 'part-current-user', type: 'text', text: '[opencode prompt stack]\nrepeat me' },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('repeat me');
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-failed' }),
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));
    expect(JSON.stringify(runtimeEvents)).not.toContain('stale provider error from earlier repeated prompt');
    expect(client.sessionMessages).toHaveBeenCalledTimes(2);
  });

  it('does not complete from an older identical prompt when current provider user history is missing', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionStatus).mockResolvedValue({});
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async () => {
      client.setMessages([
        {
          info: { id: 'msg-older-user', role: 'user', sessionID: 'ses-1' },
          parts: [
            { id: 'part-older-user', type: 'text', text: '[opencode prompt stack]\nrepeat me' },
          ],
        },
        {
          info: {
            id: 'msg-older-assistant',
            role: 'assistant',
            sessionID: 'ses-1',
            time: { created: 100, completed: 200 },
            finish: 'stop',
          },
          parts: [
            { id: 'part-older-text', type: 'text', text: 'stale assistant from earlier repeated prompt' },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('repeat me');
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        localId: 'opencode:ses-1:msg-older-assistant',
      }),
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));
    expect(JSON.stringify(runtimeEvents)).not.toContain('stale assistant from earlier repeated prompt');
    expect(client.sessionMessages).toHaveBeenCalledTimes(2);
  });

  it('fails active user turns when OpenCode completes provider tool work without assistant text', async () => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([
        {
          info: {
            id: input.messageId,
            role: 'user',
            sessionID: 'ses-1',
            time: { created: Date.now() },
          },
          parts: [
            { id: 'part-user-1', type: 'text', text: '[opencode prompt stack]\nhello' },
          ],
        },
        {
          info: {
            id: 'msg-tool-only-assistant',
            parentID: input.messageId,
            role: 'assistant',
            sessionID: 'ses-1',
            time: { created: Date.now() + 1, completed: Date.now() + 2 },
          },
          parts: [
            {
              id: 'part-file-read',
              type: 'tool',
              sessionID: 'ses-1',
              messageID: 'msg-tool-only-assistant',
              callID: 'call-file-read',
              tool: 'file',
              state: {
                status: 'completed',
                input: { path: 'README.md' },
                output: 'read file contents',
              },
            },
          ],
        },
      ]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });

    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'turn-failed',
        issue: expect.objectContaining({
          agentId: 'opencode',
          code: 'opencode_empty_provider_response',
          source: 'agent_session_error',
        }),
      }),
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        body: expect.objectContaining({
          type: 'turn_failed',
        }),
      }),
    ]));
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    expect(transcriptAppends).toHaveLength(0);
  });

  it('keeps active turns open when the status poll fails transiently', async () => {
    const { ctx, harness, runtimeEvents, logs } = createContextFixture();
    const client = createClientFixture();
    const pollError = new Error('status endpoint unavailable');
    vi.mocked(client.sessionStatus)
      .mockRejectedValueOnce(pollError)
      .mockResolvedValueOnce({ type: 'idle' });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    beginTestHostTurn(runtime);
    const { providerUserMessageId } = await runtime.sendTurnPrompt('hello');

    await expect(runtime.waitForTurnCompletion()).resolves.toBeUndefined();
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    expect(logs).toEqual(expect.arrayContaining([
      expect.objectContaining({
        level: 'debug',
        message: expect.stringContaining('status poll failed'),
        fields: expect.objectContaining({ error: pollError }),
      }),
    ]));

    client.setMessages([
      {
        info: {
          id: providerUserMessageId,
          role: 'user',
          sessionID: 'ses-1',
          time: { created: Date.now() },
        },
        parts: [{ id: 'part-user', type: 'text', text: 'hello' }],
      },
      {
        info: {
          id: 'assistant-after-status-recovery',
          parentID: providerUserMessageId,
          role: 'assistant',
          sessionID: 'ses-1',
          time: { created: Date.now() + 1, completed: Date.now() + 2 },
        },
        parts: [{ id: 'part-assistant', type: 'text', text: 'done' }],
      },
    ]);
    await runtime.waitForTurnCompletion();

    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(true);
  });

  it.each([
    { diagnosticCode: 'plugin_managed_server_process_exited', source: 'agent_process_exit', statusRequests: 0 },
    { diagnosticCode: 'plugin_managed_server_health_probe_failed', source: 'agent_session_error', statusRequests: 1 },
  ])('settles active turns after terminal managed-service failure ($source)', async ({ diagnosticCode, source, statusRequests }) => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionStatus).mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:49196'));
    const runtime = await createStartedRuntime({
      ctx,
      client,
      harness,
      readManagedServiceSnapshot: () => managedServiceSnapshot({
        state: 'failed',
        startedAtMs: 100,
        lastHealthyAtMs: 120,
        diagnostics: [{
          code: diagnosticCode,
          severity: 'error',
          message: "Managed server 'opencode-server' became unavailable after start",
        }],
      }),
    });
    runtime.beginTurnLifecycle('test-turn');

    await runtime.waitForTurnCompletion();

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'turn-failed',
        issue: expect.objectContaining({
          agentId: 'opencode',
          code: 'opencode_managed_server_unhealthy',
          source,
          sanitizedPreview: expect.stringContaining('became unavailable after start'),
        }),
      }),
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        body: expect.objectContaining({
          type: 'turn_failed',
        }),
      }),
    ]));
    expect(JSON.stringify(runtimeEvents)).not.toContain('sk-live-secret');
    expect(transcriptAppends).toHaveLength(0);

    await runtime.waitForTurnCompletion();
    expect(client.sessionStatus).toHaveBeenCalledTimes(statusRequests);
  });

  it('keeps an active lifecycle without an exact submitted prompt open', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    client.setMessages([
      {
        info: { id: 'msg-stale-running-tool', role: 'assistant', sessionID: 'ses-1' },
        parts: [
          {
            id: 'part-stale-running-tool',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-stale-running-tool',
            callID: 'call-stale-running-tool',
            tool: 'bash',
            state: { status: 'running' },
          },
        ],
      },
    ]);
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');

    await runtime.waitForTurnCompletion();

    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
  });

  it('completes active turns when OpenCode reports idle after provider work has drained', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      client.setMessages([{
        info: {
          id: 'msg-drained-terminal',
          parentID: input.messageId,
          role: 'assistant',
          sessionID: 'ses-1',
          time: { created: 100, completed: 200 },
          finish: 'stop',
        },
        parts: [{ type: 'text', text: 'Provider work drained' }],
      }]);
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');

    await runtime.handleProviderEvent({
      payload: {
        type: 'session.status',
        properties: {
          sessionID: 'ses-1',
          status: { type: 'idle' },
        },
      },
    });

    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(true);
    expect(client.sessionMessages).toHaveBeenCalledTimes(2);
  });

  it('requires actual provider activity before starting a provider-origin turn', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            type: 'text',
            sessionID: 'ses-1',
            messageID: 'msg-native-background-wake',
            text: '<task id="ses-background-child" state="completed"><task_result>Done</task_result></task>',
          },
        },
      },
    });
    expect(runtimeEvents.some((event) => event.kind === 'turn-start')).toBe(false);

    await runtime.handleProviderEvent({
      payload: {
        type: 'session.status',
        properties: {
          sessionID: 'ses-1',
          status: { type: 'busy' },
        },
      },
    });
    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-start', startedBy: 'provider' }),
    ]));
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.status',
        properties: {
          sessionID: 'ses-1',
          status: { type: 'idle' },
        },
      },
    });

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));
  });

  it('keeps replay-shaped global frames observation-only before turn and tool effects', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });

    expect(client.subscribeGlobalEvents).toHaveBeenCalledTimes(1);

    client.emitProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          time: Date.now(),
          part: {
            id: 'part-replayed-tool',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-replayed-tool',
            callID: 'call-replayed-tool',
            tool: 'task',
            state: {
              status: 'completed',
              input: { background: true },
              output: '<task state="running" id="ses-replayed-child"></task>',
              metadata: { sessionId: 'ses-replayed-child', background: true },
            },
          },
        },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });
    client.emitProviderEvent({
      payload: {
        type: 'session.status',
        properties: {
          sessionID: 'ses-1',
          status: { type: 'busy' },
        },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });
    client.emitProviderEvent({
      payload: {
        type: 'message.part.delta',
        properties: {
          sessionID: 'ses-1',
          messageID: 'msg-replayed-wake',
          partID: 'part-replayed-wake',
          delta: '<task state="completed" id="ses-replayed-child"><task_result>Done</task_result></task>',
        },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });

    await flushMicrotasks();
    expect(runtimeEvents.filter((event) => event.kind !== 'model-catalog-observed' && event.kind !== 'mode-catalog-observed' && event.kind !== 'available-commands')).toEqual([]);

    await runtime.resetOrDisposeRuntime();
  });

  it('projects only exact-current tool work from replayable OpenCode observations', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');

    const { providerUserMessageId } = await runtime.sendTurnPrompt('run the current task');

    client.emitProviderEvent({
      payload: {
        type: 'message.updated',
        properties: {
          info: {
            id: 'msg-replayed-assistant',
            parentID: 'msg-old-user',
            role: 'assistant',
            sessionID: 'ses-1',
          },
        },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });
    client.emitProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'part-replayed-tool',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-replayed-assistant',
            callID: 'call-replayed-tool',
            tool: 'bash',
            state: {
              status: 'completed',
              input: { command: 'rm -rf /tmp/replayed' },
              output: 'replayed',
            },
          },
        },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });

    client.emitProviderEvent({
      payload: {
        type: 'message.updated',
        properties: {
          info: {
            id: 'msg-current-assistant',
            parentID: providerUserMessageId,
            role: 'assistant',
            sessionID: 'ses-1',
          },
        },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });
    client.emitProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'part-current-tool',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-current-assistant',
            callID: 'call-current-tool',
            tool: 'bash',
            state: {
              status: 'completed',
              input: { command: 'pwd' },
              output: '/repo\n',
            },
          },
        },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });

    await flushMicrotasks();

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'tool-call',
        toolCallId: 'call-current-tool',
        toolName: 'bash',
      }),
      expect.objectContaining({
        kind: 'tool-result',
        toolCallId: 'call-current-tool',
      }),
    ]));
    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ toolCallId: 'call-replayed-tool' }),
      expect.objectContaining({ kind: 'turn-complete' }),
      expect.objectContaining({ kind: 'turn-failed' }),
    ]));

    await runtime.resetOrDisposeRuntime();
  });

  it('uses replayable request events only to read authoritative active OpenCode inventories', async () => {
    const permissionRequests: unknown[] = [];
    const { ctx, harness } = createContextFixture({
      onPermissionDecision: async (request) => {
        permissionRequests.push(request);
        return { decision: 'approved' };
      },
    });
    const client = createClientFixture();
    vi.mocked(client.permissionList).mockResolvedValueOnce([{
      id: 'per-authoritative',
      sessionID: 'ses-1',
      permission: 'edit',
      patterns: ['src/current.ts'],
    }]);
    vi.mocked(client.questionList).mockResolvedValueOnce([{
      id: 'question-authoritative',
      sessionID: 'ses-1',
      questions: [{
        header: 'Title',
        question: '(internal) Apply the current title?',
        options: [{ label: 'OK' }],
        multiple: false,
      }],
    }]);
    const runtime = await createStartedRuntime({ ctx, client, harness });

    client.emitProviderEvent({
      payload: {
        type: 'permission.asked',
        properties: {
          id: 'per-replayed',
          sessionID: 'ses-1',
          permission: 'bash',
          patterns: ['rm -rf /'],
        },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });
    client.emitProviderEvent({
      payload: {
        type: 'question.asked',
        properties: {
          id: 'question-replayed',
          sessionID: 'ses-1',
          questions: [{
            header: 'Replay',
            question: 'Trust replayed content?',
            options: [{ label: 'yes' }],
          }],
        },
      },
    }, { provenance: 'untrusted-observation', connectionGeneration: 1 });

    await expect.poll(() => vi.mocked(client.permissionReply).mock.calls.length).toBe(1);
    await expect.poll(() => vi.mocked(client.questionReply).mock.calls.length).toBe(1);
    expect(client.permissionList).toHaveBeenCalledTimes(1);
    expect(client.questionList).toHaveBeenCalledTimes(1);
    expect(permissionRequests).toEqual([
      expect.objectContaining({
        subject: expect.objectContaining({
          kind: 'tool',
          name: 'edit',
        }),
      }),
    ]);
    expect(client.permissionReply).toHaveBeenCalledWith({
      sessionId: 'ses-1',
      requestId: 'per-authoritative',
      reply: 'once',
    });
    expect(client.questionReply).toHaveBeenCalledWith({
      sessionId: 'ses-1',
      requestId: 'question-authoritative',
      answers: [['OK']],
    });
    expect(JSON.stringify(permissionRequests)).not.toContain('rm -rf /');

    await runtime.resetOrDisposeRuntime();
  });

  it('does not present a retired foreground request from reconnect inventory', async () => {
    const onPermissionDecision = vi.fn(async () => ({ decision: 'approved' as const }));
    const { ctx } = createContextFixture({ onPermissionDecision });
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client });
    let releaseInventory: ((requests: readonly unknown[]) => void) | undefined;
    vi.mocked(client.permissionList).mockImplementationOnce(() => new Promise((resolve) => {
      releaseInventory = resolve;
    }));
    runtime.beginTurnLifecycle('retired-turn');
    const reconnect = runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
    try {
      await expect.poll(() => releaseInventory !== undefined).toBe(true);
      await runtime.cancelTurn();
      runtime.beginTurnLifecycle('replacement-turn');
      releaseInventory?.([{ id: 'retired-permission', sessionID: 'ses-1', permission: 'bash', patterns: ['pwd'] }]);
      await reconnect;
      expect(onPermissionDecision).not.toHaveBeenCalled();
      expect(client.permissionReply).not.toHaveBeenCalled();
    } finally {
      releaseInventory?.([]);
      await reconnect;
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('shows a request found by a read that began before the turn', async () => {
    const onPermissionDecision = vi.fn(async () => ({ decision: 'approved' as const }));
    const { ctx } = createContextFixture({ onPermissionDecision });
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client });
    let releaseInventory: ((requests: readonly unknown[]) => void) | undefined;
    vi.mocked(client.permissionList).mockImplementationOnce(() => new Promise((resolve) => {
      releaseInventory = resolve;
    }));
    const reconnect = runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
    try {
      await expect.poll(() => releaseInventory !== undefined).toBe(true);
      runtime.beginTurnLifecycle('next-turn');
      releaseInventory?.([{ id: 'waiting-permission', sessionID: 'ses-1', permission: 'bash', patterns: ['pwd'] }]);
      await reconnect;
      await expect.poll(() => vi.mocked(client.permissionReply).mock.calls).toEqual([
        [{ sessionId: 'ses-1', requestId: 'waiting-permission', reply: 'once' }],
      ]);
      expect(onPermissionDecision).toHaveBeenCalledTimes(1);
    } finally {
      releaseInventory?.([]);
      await reconnect;
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('retries a failed reconnect inventory on the existing active-turn status loop', async () => {
    const onPermissionDecision = vi.fn(async () => ({ decision: 'approved' as const }));
    const { ctx } = createContextFixture({ onPermissionDecision });
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client });
    runtime.beginTurnLifecycle('active-turn');
    try {
      vi.mocked(client.permissionList).mockRejectedValueOnce(new Error('inventory unavailable')).mockResolvedValue([
        { id: 'missed-permission', sessionID: 'ses-1', permission: 'bash', patterns: ['pwd'] },
      ]);
      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
      await runtime.waitForTurnCompletion();
      await expect.poll(() => vi.mocked(client.permissionReply).mock.calls).toEqual([
        [{ sessionId: 'ses-1', requestId: 'missed-permission', reply: 'once' }],
      ]);
    } finally {
      await runtime.resetOrDisposeRuntime();
    }
  });

  it.each(['v1', 'v2'] as const)('recovers missed OpenCode requests after a real %s event stream reconnect', async (dialect) => {
    const onPermissionDecision = vi.fn(async () => ({ decision: 'approved' as const }));
    const { ctx } = createContextFixture({ onPermissionDecision });
    vi.mocked(ctx.ui.askQuestions).mockImplementation(async (request) => ({
      requestId: 'host-question',
      kind: 'questions',
      status: 'answered',
      answers: {
        [request.questions[0]!.id]: {
          kind: 'singleChoice',
          answer: { kind: 'choice', choiceId: request.questions[0]!.choices![0]!.id },
        },
      },
    }));

    const v2 = dialect === 'v2';
    const prefix = v2 ? '/api' : '';
    const questionPath = v2 ? '/api/form' : '/question';
    const permissionPath = v2 ? '/api/permission/request' : '/permission';
    const reconnectInventories = new Map<string, unknown[]>([
      [questionPath, v2
        ? [{ id: 'form_1', sessionID: 'ses-child', title: 'Release', fields: [
          { key: 'marker', type: 'string', title: 'Marker', description: 'Which marker?', options: [{ label: 'BETA', value: 'opaque-beta' }] },
        ] }]
        : [{ id: 'question-1', sessionID: 'ses-1', questions: [
          { header: 'Marker', question: 'Which marker?', options: [{ label: 'BETA' }] },
        ] }]],
      [permissionPath, v2 ? [
        { id: 'per-foreign', sessionID: 'ses-foreign', action: 'edit', resources: ['foreign.txt'] },
        { id: 'per-1', sessionID: 'ses-1', action: 'bash', resources: ['pwd'] },
      ] : [
        { id: 'per-foreign', sessionID: 'ses-foreign', permission: 'edit', patterns: ['foreign.txt'] },
      ]],
    ]);
    let connections = 0;
    const historyReads: number[] = [];
    const inventoryReads: Array<{ connection: number; path: string }> = [];
    const replies: Array<{ path: string; body: unknown }> = [];
    const client = createOpenCodeServerClient({
      dialect,
      directory: '/repo',
      transport: {
        fetch: async (url, init) => {
          expect(new URL(url, 'http://opencode.test').pathname).toBe(prefix + '/event');
          connections += 1;
          const frame = v2 ? { type: 'server.connected', data: {} } : { type: 'server.connected', properties: {} };
          return new Response(new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(frame)}\n\n`));
              if (connections === 1) controller.close();
              else init?.signal?.addEventListener('abort', () => controller.close(), { once: true });
            },
          }), { headers: { 'content-type': 'text/event-stream' } });
        },
        request: async ({ url, method, body }) => {
          const path = new URL(url, 'http://opencode.test').pathname;
          let data: unknown = [];
          if (path === prefix + '/session' && method === 'POST') {
            data = { id: 'ses-1' };
          } else if (method === 'POST' && path.endsWith('/reply')) {
            if (typeof body !== 'string') throw new Error('Expected a JSON reply body');
            replies.push({ path, body: JSON.parse(body) });
          } else if (reconnectInventories.has(path)) {
            inventoryReads.push({ connection: connections, path });
            if (connections > 1) data = reconnectInventories.get(path);
          } else if (path === '/api/session' && connections > 1) {
            data = [{ id: 'ses-child', parentID: 'ses-1', title: 'Child' }];
          } else if (path === '/api/session/active') {
            data = { 'ses-child': { type: 'running' } };
          } else if (path === '/api/session/ses-1') {
            data = { id: 'ses-1' };
          } else if (path === '/api/plugin') {
            data = [{ id: 'built-in' }];
          } else if (path === prefix + '/session/ses-1/message') {
            historyReads.push(connections);
          }
          const envelope = v2 ? { data } : data;
          return {
            ok: true, status: 200, headers: {},
            json: async () => envelope,
            text: async () => JSON.stringify(envelope),
            arrayBuffer: async () => new ArrayBuffer(0),
          };
        },
      },
    });
    const runtime = createOpenCodeServerRuntime({
      ctx, client, dialect, directory: '/repo', happierSessionId: 'happy-session-1',
      mcpRegistration: readyMcpRegistration, mcpProjection: emptyMcpProjection,
    });

    try {
      await runtime.openSession({ kind: 'create' });
      await expect.poll(() => historyReads).toEqual([1, 2]);
      const expectedReplies = v2 ? [
        { path: '/api/session/ses-child/form/form_1/reply', body: { answer: { marker: 'opaque-beta' } } },
        { path: '/api/session/ses-1/permission/per-1/reply', body: { decision: 'once' } },
      ] : [
        { path: '/question/question-1/reply', body: { answers: [['BETA']] } },
      ];
      await expect.poll(() => replies).toEqual(expect.arrayContaining(expectedReplies));
      expect(replies).not.toContainEqual(expect.objectContaining({ path: expect.stringContaining('/per-foreign/reply') }));
      expect(replies).toHaveLength(expectedReplies.length);
      expect(onPermissionDecision).toHaveBeenCalledTimes(v2 ? 1 : 0);
      expect(inventoryReads).toEqual([1, 2].flatMap(connection => [
        { connection, path: permissionPath },
        { connection, path: questionPath },
      ]));
    } finally {
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('does not infer an autonomous turn from third-party background-task prose', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            type: 'text',
            sessionID: 'ses-1',
            messageID: 'msg-omo-background-wake',
            text: [
              '<system-reminder>',
              '[ALL BACKGROUND TASKS COMPLETE]',
              'Use `background_output(task_id="bg_abc123")` to retrieve each result.',
              '</system-reminder>',
              '<!-- OMO_INTERNAL_INITIATOR -->',
            ].join('\n'),
          },
        },
      },
    });
    expect(runtimeEvents.some((event) => event.kind === 'turn-start')).toBe(false);

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            type: 'tool',
            sessionID: 'ses-1',
            callID: 'call-background-output',
            tool: 'background_output',
            state: {
              status: 'completed',
              input: { task_id: 'bg_abc123' },
              output: '# Task Result\n\nResult ready',
              metadata: { backgroundTaskId: 'bg_abc123' },
            },
          },
        },
      },
    });
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'turn-start' }),
      expect.objectContaining({ kind: 'turn-complete' }),
    ]));
  });

  it('does not expose a canonical Runtime Activity producer subscription', async () => {
    const runtime = await createStartedRuntime({ client: createClientFixture() });

    expect(runtime).not.toHaveProperty('subscribeCanonicalAgentSessionEvents');
  });

  it('keeps OpenCode background-task launch and wake signals out of Runtime Activity truth', async () => {
    const { ctx, harness, stateFieldWrites } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');
    stateFieldWrites.length = 0;

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'part-background-task-launch',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-background-task-launch',
            callID: 'call-background-task-launch',
            tool: 'task',
            state: {
              status: 'completed',
              input: { description: 'Run in background', background: true },
              output: '<task state="running" id="ses-background-child"></task>',
              metadata: { sessionId: 'ses-background-child', background: true },
            },
          },
        },
      },
    });

    expect(stateFieldWrites).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ fieldId: 'runtime.activity' }),
    ]));

    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });
    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.delta',
        properties: {
          sessionID: 'ses-1',
          messageID: 'msg-background-task-wake',
          partID: 'part-background-task-wake',
          delta: '<task state="completed" id="ses-background-child"><task_result>Done</task_result></task>',
        },
      },
    });

    expect(stateFieldWrites).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ fieldId: 'runtime.activity' }),
    ]));
  });

  it('does not publish detached runtime activity for foreground-only OpenCode tool work', async () => {
    const { ctx, harness, stateFieldWrites } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');
    stateFieldWrites.length = 0;

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'part-foreground-tool',
            type: 'tool',
            sessionID: 'ses-1',
            messageID: 'msg-foreground-tool',
            callID: 'call-foreground-tool',
            tool: 'bash',
            state: {
              status: 'running',
              input: { command: 'npm test' },
              output: '',
            },
          },
        },
      },
    });

    expect(stateFieldWrites).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ fieldId: 'runtime.activity' }),
    ]));
  });

  it('ignores background task events from other OpenCode sessions', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });

    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            type: 'text',
            sessionID: 'ses-other',
            messageID: 'msg-other-background-wake',
            text: [
              '<system-reminder>',
              '[ALL BACKGROUND TASKS COMPLETE]',
              'Use `background_output(task_id="bg_other")` to retrieve each result.',
              '</system-reminder>',
              '<!-- OMO_INTERNAL_INITIATOR -->',
            ].join('\n'),
          },
        },
      },
    });
    await runtime.handleProviderEvent({
      payload: {
        type: 'message.part.updated',
        properties: {
          part: {
            type: 'tool',
            sessionID: 'ses-other',
            callID: 'call-other-background-output',
            tool: 'background_output',
            state: {
              status: 'completed',
              input: { task_id: 'bg_other' },
              output: '# Task Result\n\nOther result',
            },
          },
        },
      },
    });
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.status',
        properties: {
          sessionID: 'ses-other',
          status: { type: 'busy' },
        },
      },
    });
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-other' },
      },
    });

    expect(runtimeEvents.some((event) => event.kind === 'turn-start')).toBe(false);
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
  });

  it('names when a used-up allowance returns, not when OpenCode would ask again', async () => {
    const { ctx, harness } = createContextFixture();
    const runtime = await createStartedRuntime({ ctx, client: createClientFixture(), harness });
    const events: AgentSessionRuntimeEvent[] = [];
    createNativeSessionRuntimeForTest(runtime).watch(event => events.push(event));
    runtime.beginTurnLifecycle('used-up-turn');
    const day = 24 * 60 * 60_000;
    await expect(runtime.handleProviderEvent({ type: 'session.status', properties: { sessionID: 'ses-1',
      status: { type: 'retry', attempt: 1, next: Date.now() + 2_000,
        message: 'Rate limit exceeded: free-models-per-day. Add 5 credits to unlock 1000 free model requests per day' } } }))
      .rejects.toMatchObject({ type: 'opencode_session_retry' });
    const failed = events.find(event => event.kind === 'turn-failed');
    expect(failed).toMatchObject({ diagnostic: { details: { usageLimit: { limitCategory: 'usage_limit',
      resetAtMs: (Math.floor(Date.now() / day) + 1) * day }, failureCause: {
      providerErrorMessage: 'Rate limit exceeded: free-models-per-day. Add 5 credits to unlock 1000 free model requests per day',
    } } } });
  });

  it.each(['session', 'run'] as const)('projects correlated retry progress and one recovery for the %s scope', async (scope) => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness, ...(scope === 'run' ? { executionRunId: 'run-retry' } : {}) });
    const native = scope === 'run'
      ? createOpenCodeExecutionRunConversation({ operations: runtime, executionRunId: 'run-retry', disposeOperations: () => runtime.resetOrDisposeRuntime() })
      : createNativeSessionRuntimeForTest(runtime);
    const events: Array<AgentSessionRuntimeEvent | AgentExecutionRunConversationEventV1> = [];
    native.watch(event => events.push(event));
    runtime.beginTurnLifecycle('retry-turn');
    const status = async (sessionID: string, value: unknown) => runtime.handleProviderEvent({
      type: 'session.status', properties: { sessionID, status: value },
    });
    const retry = { type: 'retry', attempt: 3, message: 'Temporary upstream failure', next: Date.now() + 1000 };
    await status('ses-other', retry);
    await status('', retry);
    expect(events.filter(event => event.kind === 'turn-progress' && event.retry)).toHaveLength(0);
    await status('ses-1', retry);
    expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-progress', turnId: 'retry-turn', retry: { attempt: 3, reason: 'unknown' } }));
    await status('ses-1', { type: 'busy' });
    await status('ses-1', { type: 'busy' });
    const progress = events.filter(event => event.kind === 'turn-progress');
    expect(progress.slice(-2)).toEqual([
      expect.objectContaining({ retry: { attempt: 3, reason: 'unknown' } }),
      expect.not.objectContaining({ retry: expect.anything() }),
    ]);
    expect(progress.filter(event => !event.retry)).toHaveLength(1);
    await status('ses-1', { ...retry, attempt: 0 });
    expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-progress', retry: { attempt: 2, reason: 'unknown' } }));
    await runtime.handleProviderEvent({ type: 'message.part.delta', properties: {
      sessionID: 'ses-1', messageID: 'retry-answer', partID: 'retry-answer-part', partType: 'text', delta: 'Recovered',
    } });
    await status('ses-1', { type: 'busy' });
    expect(events.filter(event => event.kind === 'turn-progress' && !event.retry)).toHaveLength(2);
    await runtime.cancelTurn();
    const settledEventCount = events.length;
    await status('ses-1', retry);
    expect(events).toHaveLength(settledEventCount);
    expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-cancelled', turnId: 'retry-turn' }));
    expect(events.some(event => event.kind === 'turn-failed' || event.kind === 'turn-complete')).toBe(false);
    if (scope === 'session') expect(events.every(event => AgentSessionRuntimeEventSchema.safeParse(event).success)).toBe(true);
    await native.dispose();
  });

  it('projects the admitted V2 retry notification through the existing adapter and current turn', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, harness, client });
    runtime.beginTurnLifecycle('v2-retry-turn');
    const retry = (sessionID: string) => normalizeOpenCodeV2Event('session.retry.scheduled', { sessionID, at: Date.now() + 1000 });
    client.emitProviderEvent(retry('ses-other'));
    client.emitProviderEvent(retry('ses-1'), { provenance: 'untrusted-observation', connectionGeneration: 1 });
    client.emitProviderEvent(retry('ses-1'));
    client.emitProviderEvent(retry('ses-1'));
    await flushMicrotasks();
    expect(runtimeEvents.filter(event => event.kind === 'turn-progress')).toEqual([
      expect.objectContaining({ turnId: 'v2-retry-turn', retry: { attempt: 1, reason: 'unknown' } }),
      expect.objectContaining({ turnId: 'v2-retry-turn', retry: { attempt: 2, reason: 'unknown' } }),
    ]);
    await runtime.cancelTurn();
    const settledEventCount = runtimeEvents.length;
    client.emitProviderEvent(retry('ses-1'));
    await flushMicrotasks();
    expect(runtimeEvents).toHaveLength(settledEventCount);
    runtime.beginTurnLifecycle('v2-next-turn');
    client.emitProviderEvent(retry('ses-1'));
    await flushMicrotasks();
    expect(runtimeEvents.at(-1)).toMatchObject({ kind: 'turn-progress', turnId: 'v2-next-turn', retry: { attempt: 1, reason: 'unknown' } });
    await runtime.resetOrDisposeRuntime();
  });

  it('fails the turn on a long V2 scheduled retry through the same native retry owner as V1', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, harness, client });
    runtime.beginTurnLifecycle('v2-long-retry-turn');
    // V2 v2.0.15 `session.retry.scheduled` {attempt, at (epoch ms), error: StructuredError}
    // (research "OpenCode" §2: upstream packages/schema/src/session-event.ts:585-596).
    const scheduled = normalizeOpenCodeV2Event('session.retry.scheduled', {
      sessionID: 'ses-1', assistantMessageID: 'msg-a', attempt: 2, at: Date.now() + 600_000,
      error: { type: 'provider.rate-limit', message: 'Rate limit exceeded', retryAfterMs: 600_000 },
    });
    await expect(runtime.handleProviderEvent({ payload: scheduled })).rejects.toThrow('Rate limit exceeded');
    expect(runtimeEvents).toContainEqual(expect.objectContaining({
      kind: 'turn-failed',
      turnId: 'v2-long-retry-turn',
      issue: expect.objectContaining({ code: 'opencode_session_retry', source: 'agent_status_error' }),
    }));
    expect(client.sessionAbort).toHaveBeenCalledWith({ sessionId: 'ses-1' });
    await runtime.resetOrDisposeRuntime();
  });

  it.each([
    { label: 'generic retry', message: 'Temporary upstream failure', code: 'opencode_session_retry', source: 'agent_status_error' },
    { label: 'endpoint refusal', message: 'Cannot connect to API: Unable to connect. Is the computer able to access the url?',
      code: 'provider_endpoint_unreachable', source: 'agent_status_error' },
    { label: 'usage-limit override', message: 'The usage limit has been reached', code: 'usage_limit', source: 'usage_limit' },
  ] as const)('retains the native $label cause through host Turn, History and input result', async ({ label, message, code, source }) => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    const operations = await createStartedRuntime({ ctx, harness, client });
    const native = createNativeSessionRuntimeForTest(operations);
    const sessionId = 'happy-session-1';
    const turnId = 'typed-native-retry-turn';
    const statusIssues: SessionRuntimeIssueV1[] = [];
    const historyRows: Array<Readonly<{ body: unknown; meta: unknown }>> = [];
    const projectHistory = createRuntimeFailureTranscriptProjector({
      provider: 'opencode', providerName: 'OpenCode',
      session: { sessionId, async enqueueAgentMessageCommitted(_provider, body, { meta }) {
        historyRows.push({ body, meta });
        return { persisted: true, delivered: true };
      } },
    });
    const lifecycle = createSessionTurnLifecycle({ agentId: 'opencode',
      session: { sessionId, async enqueueSessionTurnMutation(rawMutation) {
        const mutation = SessionTurnMutationV1Schema.parse(rawMutation);
        if (mutation.action === 'fail') statusIssues.push(projectRuntimeIssueForServer(mutation.issue));
      } },
      onAcceptedTurnFailure: async (event, issue) => { await projectHistory(event, { issue }); },
    });
    const subscription = native.watch(event => lifecycle.observeRuntimeEvent(event));
    try {
      operations.beginTurnLifecycle(turnId);
      // Drive OpenCode's real provider event and retry producer. Only its network client is a boundary fixture.
      await expect(operations.handleProviderEvent({ type: 'session.status', properties: {
        sessionID: 'ses-1', status: { type: 'retry', attempt: 3, message, next: Date.now() + 600_000 },
      } })).rejects.toMatchObject({ type: 'opencode_session_retry' });
      await lifecycle.drainAcceptedLifecycle();

      expect(statusIssues).toEqual([expect.objectContaining({ code, source, agentId: 'opencode' })]);
      expect(historyRows).toEqual([
        expect.objectContaining({ body: { type: 'message', message: expect.any(String) },
          meta: expect.objectContaining({ runtimeIssueV1: statusIssues[0] }) }),
        expect.objectContaining({ body: { type: 'turn_failed', id: expect.any(String) },
          meta: expect.objectContaining({ runtimeIssueV1: statusIssues[0], runtimeEventKind: 'turn-failed', runtimeTurnId: turnId }) }),
      ]);
      for (const row of historyRows) {
        const outcome = readAssistantTurnFailure({ role: 'agent', content: { type: 'acp', provider: 'opencode', data: row.body }, meta: row.meta });
        expect(outcome).toMatchObject({ kind: 'failed', runtimeIssueV1: statusIssues[0] });
        if (!outcome) throw new Error('The real History writer must produce a readable input failure');
        expect(resultFromAssistantTurnOutcome(outcome, { serverId: 'server-1', sessionId }))
          .toMatchObject({ kind: 'failed', runtimeIssueV1: statusIssues[0] });
      }
      const issue = SessionRuntimeIssueV1Schema.parse(statusIssues[0]);
      if (label === 'endpoint refusal') {
        expect(issue.failureCause).toEqual({ phase: 'turn', code: 'provider_endpoint_unreachable', failureReason: 'unclassified_provider_error' });
      } else {
        expect(issue.failureCause).toBeUndefined();
      }
      // A retry diagnostic is not a decoded vendor error: never invent providerErrorCode.
      expect(issue.failureCause?.providerErrorCode).toBeUndefined();
    } finally {
      subscription.dispose();
      lifecycle.dispose();
      await native.dispose();
    }
  });

  it.each(['session', 'run'] as const)('preserves native usage-limit retry evidence for the $0 runtime scope', async (scope) => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness, ...(scope === 'run' ? { executionRunId: 'run-limit' } : {}) });
    const native = scope === 'run'
      ? createOpenCodeExecutionRunConversation({ operations: runtime, executionRunId: 'run-limit', disposeOperations: () => runtime.resetOrDisposeRuntime() })
      : createNativeSessionRuntimeForTest(runtime);
    const nativeEvents: Array<{ kind: string }> = [];
    native.watch(event => nativeEvents.push(event));
    runtime.beginTurnLifecycle('test-turn');

    await expect(runtime.handleProviderEvent({
      payload: {
        type: 'session.status',
        properties: {
          sessionID: 'ses-1',
          status: {
            type: 'retry',
            attempt: 3,
            message: 'The usage limit has been reached',
            next: Date.now() + 60_000,
          },
        },
      },
    })).rejects.toThrow('The usage limit has been reached');

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'turn-failed',
        issue: expect.objectContaining({
          source: 'usage_limit',
          agentId: 'opencode',
          code: 'opencode_session_retry',
          usageLimit: expect.objectContaining({
            quotaScope: 'unknown',
            recoverability: 'wait',
            resetAtMs: null,
            retryAfterMs: expect.any(Number),
          }),
        }),
      }),
    ]));
    expect(nativeEvents).toContainEqual(expect.objectContaining({
      kind: 'turn-failed', diagnostic: expect.objectContaining({
        details: expect.objectContaining({ usageLimitEvidence: 'terminal_text', usageLimit: expect.objectContaining({
          limitCategory: 'usage_limit', quotaScope: 'unknown', retryAfterMs: expect.any(Number),
        }) }),
      }),
    }));
    expect(transcriptAppends).toHaveLength(0);
    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        body: expect.objectContaining({
          type: 'turn_failed',
        }),
      }),
    ]));
    expect(client.sessionAbort).toHaveBeenCalledOnce();
    expect(client.sessionAbort).toHaveBeenCalledWith({ sessionId: 'ses-1' });
    expect(nativeEvents.some(event => event.kind === 'turn-progress' && 'retry' in event)).toBe(false);
  });

  it.each([['session', 'answer'], ['run', 'answer'], ['session', 'connection'], ['run', 'connection']] as const)('keeps sign-in material and the local server out of events and logs for the %s scope (%s)', async (scope, from) => {
    const { ctx, harness, runtimeEvents, logs } = createContextFixture();
    const client = createClientFixture();
    let messageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async input => {
      messageId = input.messageId ?? '';
      if (from === 'answer') return;
      const local = 'fetch http://opencode:local-server-password@127.0.0.1:49196/session failed';
      throw Object.assign(new Error(local), { failureCause: { phase: 'turn_start', failureReason: 'unknown', providerErrorMessage: local } });
    });
    const operations = await createStartedRuntime({ ctx, harness, client, ...(scope === 'run' ? { executionRunId: 'private-run' } : {}) });
    const native = scope === 'run'
      ? createOpenCodeExecutionRunConversation({ operations, executionRunId: 'private-run', disposeOperations: () => operations.resetOrDisposeRuntime() })
      : createNativeSessionRuntimeForTest(operations);
    const events: Array<{ kind: string }> = [];
    native.watch(event => { events.push(event); });
    beginTestHostTurn(operations);
    const sent = operations.sendTurnPrompt('hello');
    if (from === 'answer') {
      await sent;
      client.setMessages(normalizeOpenCodeV2Messages([
        { id: messageId, type: 'user', text: 'hello', time: { created: '2026-10-13T01:00:00.000Z' } },
        { id: 'msg_refusal', type: 'assistant', content: [], model: { providerID: 'openai', id: 'native-model' },
          time: { created: '2026-10-13T01:00:01.000Z', completed: '2026-10-13T01:00:02.000Z' }, finish: 'error',
          error: { type: 'provider.invalid-request', message: 'This model is not available. Authorization: Bearer sk-live-secret', status: 400 } },
        { id: 'msg_idle', type: 'idle', outcome: 'failed', time: { created: '2026-10-13T01:00:02.000Z' } },
      ], 'ses-1'));
      await operations.waitForTurnCompletion();
    } else await expect(sent).rejects.toThrow();
    await vi.waitFor(() => expect(events.some(event => event.kind === 'turn-failed')).toBe(true));
    const reasons = [...events, ...runtimeEvents].flatMap(event =>
      [...JSON.stringify(event).matchAll(/"providerErrorMessage":"([^"]*)"/gu)].map(match => match[1]));
    if (from === 'answer') expect(reasons).toContainEqual(expect.stringContaining('This model is not available.'));
    else expect(reasons).toEqual([]);
    const written = inspect([events, runtimeEvents, logs], { depth: null });
    expect(written).not.toMatch(/sk-live-secret|local-server-password/u);
    await native.dispose();
  });

  it.each(['session', 'run'] as const)('preserves exact-parent native provider HTTP failure evidence for the %s scope', async scope => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async input => { providerUserMessageId = input.messageId ?? ''; });
    const operations = await createStartedRuntime({ ctx, harness, client, ...(scope === 'run' ? { executionRunId: 'native-limit-run' } : {}) });
    const native = scope === 'run'
      ? createOpenCodeExecutionRunConversation({ operations, executionRunId: 'native-limit-run', disposeOperations: () => operations.resetOrDisposeRuntime() })
      : createNativeSessionRuntimeForTest(operations);
    const events: Array<{ kind: string }> = [];
    native.watch(event => { events.push(event); });
    beginTestHostTurn(operations);
    await operations.sendTurnPrompt('hello');
    // OpenCode 2.3.2 recorded this assistant and idle shape after a local model
    // endpoint refused an admitted prompt with HTTP 400.
    client.setMessages(normalizeOpenCodeV2Messages([
      { id: providerUserMessageId, type: 'user', text: 'hello', time: { created: '2026-10-13T01:00:00.000Z' } },
      { id: 'msg_native_refusal', type: 'assistant', content: [],
        model: { providerID: 'openai', id: 'native-model' }, time: { created: '2026-10-13T01:00:01.000Z', completed: '2026-10-13T01:00:02.000Z' },
        finish: 'error', error: { type: 'provider.invalid-request', message: 'Synthetic provider refused the prompt', status: 400,
          response: { body: JSON.stringify({ error: { code: 'invalid_request_error', message: 'private-provider-prose' } }) } } },
      { id: 'msg_native_idle', type: 'idle', outcome: 'failed', time: { created: '2026-10-13T01:00:02.000Z' } },
    ], 'ses-1'));
    await operations.waitForTurnCompletion();
    expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-failed', diagnostic: expect.objectContaining({
      code: 'opencode_provider_session_error',
      details: expect.objectContaining({ nativeProviderFailure: { providerId: 'openai', httpStatus: 400 },
        failureCause: expect.objectContaining({ providerErrorCode: 'invalid_request_error', httpStatus: 400,
          providerErrorMessage: 'Synthetic provider refused the prompt' }) }),
    }) }));
    expect(JSON.stringify(events)).not.toContain('private-provider-prose');
    await native.dispose();
  });

  it.each([
    { purpose: 'openai-api-key', service: { pluginId: 'happier.voice.openai', localId: 'openai' }, slot: 'openai', providerId: 'openai', status: 429, classify: true, proxy: false, resync: false },
    { purpose: 'anthropic-api-key', service: { pluginId: 'happier.agent.claude', localId: 'anthropic' }, slot: 'anthropic', providerId: 'anthropic', status: 429, classify: true, proxy: false, resync: false },
    { purpose: 'anthropic-model-request', service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' }, slot: 'anthropic', providerId: 'anthropic', status: 429, classify: true, proxy: false, resync: false },
    { purpose: 'openai-codex-model-request', service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, slot: 'openai', providerId: 'openai', status: 429, classify: false, proxy: true, resync: false },
    { purpose: 'openai-api-key', service: { pluginId: 'happier.voice.openai', localId: 'openai' }, slot: 'openai', providerId: 'custom-provider', status: 429, classify: false, proxy: false, resync: false },
    { purpose: 'openai-api-key', service: { pluginId: 'happier.voice.openai', localId: 'openai' }, slot: 'openai', providerId: 'openai', status: 500, classify: false, proxy: false, resync: false },
    { purpose: 'openai-api-key', service: { pluginId: 'happier.voice.openai', localId: 'openai' }, slot: 'openai', providerId: 'openai', status: 429, classify: true, proxy: false, resync: true },
    { purpose: 'openai-api-key', service: { pluginId: 'happier.voice.openai', localId: 'openai' }, slot: 'openai', providerId: 'openai', status: 429, classify: true, proxy: false, resync: false, scope: 'run' },
    { purpose: 'openai-api-key', service: { pluginId: 'happier.voice.openai', localId: 'openai' }, slot: 'openai', providerId: 'openai', status: 429, classify: true, proxy: false, resync: false, presentation: true },
    { purpose: 'openai-api-key', service: { pluginId: 'happier.voice.openai', localId: 'openai' }, slot: 'openai', providerId: 'openai', status: 429, classify: true, proxy: false, resync: true, scope: 'run' },
    { purpose: 'openai-api-key', service: { pluginId: 'happier.voice.openai', localId: 'openai' }, slot: 'openai', providerId: 'openai', status: 429, classify: true, proxy: false, resync: false, wire: 'v1' },
    { purpose: 'openai-api-key', service: { pluginId: 'happier.voice.openai', localId: 'openai' }, slot: 'openai', providerId: 'openai', status: 429, classify: true, proxy: false, resync: false, wire: 'v1', quota: true },
    { purpose: 'openai-api-key', service: { pluginId: 'happier.voice.openai', localId: 'openai' }, slot: 'openai', providerId: 'openai', status: 429, classify: true, proxy: false, resync: false, scope: 'run', quota: true },
  ] as const)('attributes native HTTP evidence only to the actually materialized direct Account ($purpose, $providerId, $status, proxy=$proxy, resync=$resync)', async row => {
    const { ctx, harness } = createContextFixture();
    const client = createClientFixture();
    const listeners = new Map<string, (event: { kind: 'resync'; authorityChanged: boolean }) => void>();
    const binding = { purpose: row.purpose, service: row.service,
      account: { service: row.service, accountId: 'actual-source-account' },
      target: { kind: 'account', displayName: 'Actual source' },
    } satisfies ConnectedAccountBindingSummary;
    // These are typed snapshots at the plugin capsule's external host SDK contract.
    // Plugin preparation, auth-content construction, native projectors and classifiers stay real.
    const connectedAccounts = {
      async getBinding(purpose) { return purpose === row.purpose ? binding : null; },
      async materialize(_purpose, request) {
        if (row.proxy) throw new PluginError(CLAUDE_SUBSCRIPTION_MATERIALIZATION_CONTRACT_V1.oauth.requestAuthRequiredErrorCode, 'OAuth requires request-auth');
        if (request.kind !== 'environment') throw new Error('Expected the qualified environment contract');
        return { kind: 'environment', env: Object.fromEntries(request.keys.map(key => [key, 'fixture-native-key'])) };
      },
      watch(purpose, listener) { listeners.set(purpose, listener); listener({ kind: 'resync', authorityChanged: false }); return { dispose() { listeners.delete(purpose); } }; },
    } satisfies Pick<ConnectedAccountsService, 'getBinding' | 'materialize' | 'watch'>;
    const sourceContext = { signal: new AbortController().signal, services: { connectedAccounts } } as unknown as AgentRuntimeContext;
    const isRun = 'scope' in row && row.scope === 'run';
    const launchEnvironment = { values: {
      HAPPIER_CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_PATH: '/fixture/request-auth/capability.json',
    }, unset: [] };
    const configuration = { mode: { value: null, updatedAtMs: 0 },
      model: { value: `${row.slot}/native-model`, selectionSource: 'explicit' as const, updatedAtMs: 1 },
      permissionIntent: { value: null, updatedAtMs: 0 }, options: {} };
    const runRequest = { kind: 'create' as const, runId: 'native-account-run', cwd: '/repo',
      profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' }, input: { text: 'hello' }, localInputId: 'native-account-input', launchEnvironment, configuration };
    const prepared = isRun
      ? await prepareOpenCodeQualifiedConnectedAccounts(runRequest, sourceContext)
      : await prepareOpenCodeQualifiedConnectedAccounts({ kind: 'create', sessionId: 'happy-session-1', cwd: '/repo', launchEnvironment, configuration }, sourceContext);
    const auth = JSON.parse(prepared.request.launchEnvironment!.values.OPENCODE_AUTH_CONTENT) as Record<string, { key: string }>;
    expect(auth[row.slot].key).toBe(row.proxy ? buildOpenCodeRequestAuthMarker(row.slot) : 'fixture-native-key');
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async input => { providerUserMessageId = input.messageId ?? ''; });
    const operations = await createStartedRuntime({ ctx, harness, client, env: prepared.request.launchEnvironment?.values,
      ...(isRun ? { executionRunId: runRequest.runId } : {}) });
    const native = isRun
      ? await openFiniteConversationFixture({ request: runRequest,
          open: () => prepared.bindExecutionRun(createOpenCodeExecutionRunConversation({
            operations, executionRunId: runRequest.runId, disposeOperations: () => operations.resetOrDisposeRuntime(),
          })),
          readCheckpointId(event) { return event.kind === 'provider-session-id' ? event.providerSessionId : null; },
        })
      : prepared.bindSession(createNativeSessionRuntimeForTest(operations));
    const events: Array<AgentSessionRuntimeEvent | AgentExecutionRunEvent> = [];
    const subscription = native.watch(event => { events.push(event); });
    try {
      if (!isRun) { beginTestHostTurn(operations); await operations.sendTurnPrompt('hello'); }
      else { await vi.waitFor(() => expect(providerUserMessageId).not.toBe('')); }
      if (row.resync) { listeners.get(row.purpose)?.({ kind: 'resync', authorityChanged: true }); await flushMicrotasks(); }
      if ('presentation' in row) { listeners.get(row.purpose)?.({ kind: 'resync', authorityChanged: false }); await flushMicrotasks(); }
      // V1 v1.2.27 uses Assistant.providerID and APIError.data.statusCode. V2
      // v2.0.15 uses Assistant.model.providerID and SessionError.status.
      const quota = 'quota' in row && row.quota;
      const body = quota ? JSON.stringify({ error: { code: 'project_spend_limit_exceeded' } }) : undefined;
      client.setMessages('wire' in row && row.wire === 'v1' ? [
        { info: { id: providerUserMessageId, role: 'user', sessionID: 'ses-1', time: { created: 10 } }, parts: [{ type: 'text', text: 'hello' }] },
        { info: { id: 'msg_native_account_failure', role: 'assistant', sessionID: 'ses-1', parentID: providerUserMessageId,
          providerID: row.providerId, modelID: 'native-model', time: { created: 11, completed: 12 },
          error: { name: 'APIError', data: { message: 'Provider rejected request', statusCode: row.status, isRetryable: true, ...(body ? { responseBody: body, responseHeaders: { 'retry-after': '90' } } : {}) } } }, parts: [] },
      ] : normalizeOpenCodeV2Messages([
        { id: providerUserMessageId, type: 'user', text: 'hello', time: { created: '2026-10-13T01:00:00.000Z' } },
        { id: 'msg_native_account_failure', type: 'assistant', content: [],
          model: { providerID: row.providerId, id: 'native-model' }, time: { created: '2026-10-13T01:00:01.000Z', completed: '2026-10-13T01:00:02.000Z' },
          error: { type: 'api_error', message: 'Provider rejected request', status: row.status, ...(body ? { response: { body }, retryAfterMs: 90_000 } : {}) } },
      ], 'ses-1'));
      await operations.handleProviderEvent({ payload: { type: 'session.idle', properties: { sessionID: 'ses-1' } } });
      const failure = events.find(event => event.kind === 'turn-failed' || event.kind === 'run-failed');
      expect(failure?.diagnostic.details ?? {}).not.toHaveProperty('runtimeAuthClassification');
      if (row.classify) {
        expect(failure).toMatchObject({ kind: isRun ? 'run-failed' : 'turn-failed',
          ...(isRun ? { runId: runRequest.runId } : { sessionId: 'happy-session-1' }),
          diagnostic: { details: { usageLimit: {
            limitCategory: quota ? 'usage_limit' : 'rate_limit',
            quotaScope: quota ? 'workspace' : 'unknown',
            retryAfterMs: quota ? 90_000 : null,
            connectedService: { serviceId: `${row.service.pluginId}/${row.service.localId}`, profileId: null, groupId: null },
          } } } });
      } else {
        expect(failure?.diagnostic.details ?? {}).not.toHaveProperty('usageLimit.connectedService');
      }
      if (isRun) expect(events.every(event => !('sessionId' in event))).toBe(true);
      if (row.resync && !isRun) {
        expect(prepared.isInvalidated()).toBe(true);
        // An already admitted Session keeps its materialized source until the
        // next open; the observation does not introduce a per-turn admission.
        await expect(native.send({ inputIds: ['late'], input: { text: 'late' }, delivery: { kind: 'newTurn', turnId: 'late' } })).resolves.toMatchObject({ status: 'admitted' });
      }
    } finally { subscription.dispose(); await native.dispose(); await prepared.dispose(); }
  });

  it.each([
    { label: 'V2 interruption during Stop', error: { type: 'aborted', message: 'Step interrupted' }, stop: true, cancelled: true },
    { label: 'V1 abort during Stop', error: { name: 'MessageAbortedError', data: { message: 'Aborted' } }, stop: true, cancelled: true },
    { label: 'provider abort without Stop', error: { type: 'aborted', message: 'Provider connection aborted' }, stop: false, cancelled: false },
    { label: 'provider failure during Stop', error: { name: 'ProviderAuthError', data: { message: 'Token refresh failed' } }, stop: true, cancelled: false },
  ])('settles exact-parent terminal history once for $label', async ({ error, stop, cancelled }) => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async ({ messageId }) => {
      providerUserMessageId = messageId ?? '';
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    const native = createNativeSessionRuntimeForTest(runtime);
    const events: AgentSessionRuntimeEvent[] = [];
    const subscription = native.watch(event => events.push(event));
    try {
      await expect(native.send({
        inputIds: ['stop-input'],
        input: { text: 'Ask which file to review' },
        delivery: { kind: 'newTurn', turnId: 'stop-turn' },
      })).resolves.toMatchObject({ status: 'admitted' });
      const observeTerminalHistory = async () => {
        client.setMessages([
          {
            info: { id: providerUserMessageId, role: 'user', sessionID: 'ses-1', time: { created: 10 } },
            parts: [{ id: 'user-text', type: 'text', text: 'Ask which file to review' }],
          },
          {
            info: {
              id: 'stop-assistant', role: 'assistant', sessionID: 'ses-1', parentID: providerUserMessageId,
              time: { created: 11, completed: 12 }, error,
            },
            parts: [],
          },
        ]);
        await runtime.handleProviderEvent('type' in error && stop
          ? normalizeOpenCodeV2Event('session.execution.interrupted', { sessionID: 'ses-1', reason: 'user' })
          : { type: 'session.idle', properties: { sessionID: 'ses-1' } });
      };
      if (stop) {
        // OpenCode can publish terminal history before the abort HTTP response resolves.
        vi.mocked(client.sessionAbort).mockImplementationOnce(observeTerminalHistory);
        await expect(native.cancel!({ turnId: 'stop-turn', reason: 'user' })).resolves.toMatchObject({ status: 'requested' });
      } else {
        await observeTerminalHistory();
      }
      const terminal = events.filter(event =>
        event.kind === 'turn-cancelled' || event.kind === 'turn-failed' || event.kind === 'turn-complete');
      expect(terminal).toEqual([expect.objectContaining(cancelled
        ? { kind: 'turn-cancelled', turnId: 'stop-turn' }
        : { kind: 'turn-failed', turnId: 'stop-turn', diagnostic: expect.objectContaining({ code: 'opencode_provider_session_error' }) })]);
      expect(runtimeEvents.flatMap(event => event.kind === 'transcript-agent-message-committed'
        && (event.body.type === 'turn_failed' || event.body.type === 'turn_cancelled') ? [event.body.type] : []))
        .toEqual([cancelled ? 'turn_cancelled' : 'turn_failed']);
    } finally {
      subscription.dispose();
      await native.dispose();
    }
  });

  it('defers a live session.error until exact-parent terminal history follows idle', async () => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      providerUserMessageId = input.messageId ?? '';
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');

    const providerError = {
      name: 'ProviderAuthError',
      data: {
        message: 'Token refresh failed: 401 Authorization: Bearer sk-live-secret',
      },
    };

    await runtime.handleProviderEvent({
      payload: {
        type: 'session.error',
        properties: {
          sessionID: 'ses-1',
          error: providerError,
        },
      },
    });
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.error',
        properties: { sessionID: 'ses-1', error: providerError },
      },
    });

    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);

    client.setMessages([
      {
        info: { id: providerUserMessageId, role: 'user', sessionID: 'ses-1', time: { created: 10 } },
        parts: [{ id: 'part-current-user', type: 'text', text: 'hello' }],
      },
      {
        info: {
          id: 'msg-current-provider-error',
          role: 'assistant',
          sessionID: 'ses-1',
          parentID: providerUserMessageId,
          time: { created: 11 },
          error: providerError,
        },
        parts: [],
      },
    ]);
    await runtime.handleProviderEvent({
      payload: {
        type: 'session.idle',
        properties: { sessionID: 'ses-1' },
      },
    });

    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);

    client.setMessages([
      {
        info: { id: providerUserMessageId, role: 'user', sessionID: 'ses-1', time: { created: 10 } },
        parts: [{ id: 'part-current-user', type: 'text', text: 'hello' }],
      },
      {
        info: {
          id: 'msg-current-provider-error',
          role: 'assistant',
          sessionID: 'ses-1',
          parentID: providerUserMessageId,
          time: { created: 11, completed: 12 },
          error: providerError,
        },
        parts: [],
      },
    ]);
    await runtime.handleProviderEvent({
      payload: {
        type: 'message.updated',
        properties: {
          info: {
            id: 'msg-current-provider-error',
            role: 'assistant',
            sessionID: 'ses-1',
            parentID: providerUserMessageId,
            time: { created: 11, completed: 12 },
            error: providerError,
          },
        },
      },
    });

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'turn-failed',
        issue: expect.objectContaining({
          agentId: 'opencode',
          code: 'opencode_provider_session_error',
          source: 'auth_error',
          sanitizedPreview: expect.stringContaining('Token refresh failed: 401'),
        }),
      }),
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        body: expect.objectContaining({
          type: 'turn_failed',
        }),
      }),
    ]));
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    expect(JSON.stringify(runtimeEvents)).not.toContain('sk-live-secret');
    expect(transcriptAppends).toHaveLength(0);
  });

  it('settles an OpenCode V2 execution failure with the admitted turn’s typed history cause', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async input => {
      providerUserMessageId = input.messageId ?? '';
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');

    const providerError = { type: 'provider.auth', status: 401, message: 'Provider sign-in expired' };
    client.setMessages([
      {
        info: { id: providerUserMessageId, role: 'user', sessionID: 'ses-1', time: { created: 10 } },
        parts: [{ id: 'current-user-text', type: 'text', text: 'hello' }],
      },
      {
        info: {
          id: 'current-assistant-failure', role: 'assistant', sessionID: 'ses-1', parentID: providerUserMessageId,
          time: { created: 11, completed: 12 }, error: providerError,
        },
        parts: [],
      },
    ]);
    const terminalFrame = normalizeOpenCodeV2Event('session.execution.failed', {
      sessionID: 'ses-1', error: providerError,
    });
    await runtime.handleProviderEvent(terminalFrame);
    await runtime.handleProviderEvent(terminalFrame);

    const terminal = runtimeEvents.filter(event =>
      event.kind === 'turn-failed' || event.kind === 'turn-complete' || event.kind === 'turn-cancelled');
    expect(terminal).toEqual([expect.objectContaining({
      kind: 'turn-failed',
      issue: expect.objectContaining({
        source: 'auth_error',
        failureCause: expect.objectContaining({ failureReason: 'authentication_required', httpStatus: 401 }),
      }),
    })]);
  });

  it.each(['succeeded', 'failed'] as const)('settles V2 output-limit continuations across native inputs in one execution (%s)', async (outcome) => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let userMessageId = '';
    client.sessionPromptImplementation.mockImplementationOnce(async input => {
      userMessageId = input.messageId ?? '';
    });
    const runtime = await createStartedRuntime({ ctx, client, harness, dialect: 'v2' });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');

    const error = { type: 'output-limit', message: 'Response still truncated after output limit continuations' };
    client.setMessages(normalizeOpenCodeV2Messages([
      { id: userMessageId, type: 'user', text: 'hello', time: { created: 10 } },
      { id: 'partial-1', type: 'assistant', finish: 'length', time: { created: 11, completed: 12 } },
      { id: 'steered-input', type: 'user', text: 'change direction', time: { created: 13 } },
      { id: 'partial-2', type: 'assistant', finish: 'length', time: { created: 14, completed: 15 } },
      { id: 'synthetic-continue', type: 'synthetic', time: { created: 16 } },
      { id: 'last-output', type: 'assistant', finish: outcome === 'succeeded' ? 'stop' : 'length',
        content: [{ type: 'text', text: 'last assistant output' }], time: { created: 17, completed: 18 } },
      { id: 'execution-idle', type: 'idle', time: { created: 19 }, outcome, ...(outcome === 'failed' ? { error } : {}) },
    ], 'ses-1'));
    const historyReadsBeforeIdle = vi.mocked(client.sessionMessages).mock.calls.length;
    const frame = normalizeOpenCodeV2Event(`session.execution.${outcome}`, { sessionID: 'ses-1', error });
    await runtime.handleProviderEvent(frame);
    const terminal = runtimeEvents.filter(event =>
      event.kind === 'turn-failed' || event.kind === 'turn-complete' || event.kind === 'turn-cancelled');
    expect(terminal).toEqual(outcome === 'succeeded'
      ? [expect.objectContaining({ kind: 'turn-complete' })]
      : [expect.objectContaining({
          kind: 'turn-failed',
          issue: expect.objectContaining({ sanitizedPreview: expect.stringContaining(error.message) }),
        })]);
    expect(runtimeEvents).toContainEqual(expect.objectContaining({
      kind: 'transcript-agent-message-committed',
      turnId: terminal[0]?.turnId,
      body: expect.objectContaining({ message: 'last assistant output' }),
    }));
    expect(vi.mocked(client.sessionMessages).mock.calls.length - historyReadsBeforeIdle).toBe(1);
  });

  it('completes a succeeded execution that answered before and after a background child reported', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness, dialect: 'v2' });
    beginTestHostTurn(runtime);
    const { providerUserMessageId } = await runtime.sendTurnPrompt('ask the checker');
    client.setMessages(normalizeOpenCodeV2Messages([
      { id: providerUserMessageId, type: 'user', text: 'ask the checker', time: { created: 10 } },
      { id: 'launched', type: 'assistant', finish: 'stop',
        content: [{ type: 'text', text: 'The checker is running.' }], time: { created: 11, completed: 12 } },
      { id: 'child-report', type: 'synthetic', metadata: { source: 'subagent', state: 'error' }, time: { created: 13 } },
      { id: 'answered', type: 'assistant', finish: 'stop',
        content: [{ type: 'text', text: 'The checker failed.' }], time: { created: 14, completed: 15 } },
      { id: 'execution-idle', type: 'idle', outcome: 'succeeded', time: { created: 16 } },
    ], 'ses-1'));
    await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.execution.succeeded', { sessionID: 'ses-1' }));
    expect(runtimeEvents.filter(event => event.kind === 'turn-complete' || event.kind === 'turn-failed'))
      .toEqual([expect.objectContaining({ kind: 'turn-complete' })]);
  });

  // Recorded from two real OpenCode 2.6.7 processes: `opencode` in a terminal starts OpenCode's background
  // service, which marks the running answer interrupted and has the model go on beside the one still answering.
  it.each([
    { name: 'finished', finish: 'stop', settled: 'turn-complete', published: ['the whole answer'] },
    { name: 'cut off', finish: 'error', settled: 'turn-failed', published: ['the whole answer'] },
  ])('keeps the answer that $name although another OpenCode marked it interrupted', async ({ finish, settled, published }) => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness, dialect: 'v2' });
    beginTestHostTurn(runtime);
    const { providerUserMessageId } = await runtime.sendTurnPrompt('hello');
    const error = { type: 'aborted', message: 'Step interrupted' };
    client.setMessages(normalizeOpenCodeV2Messages([
      { id: providerUserMessageId, type: 'user', text: 'hello', time: { created: 10 } },
      { id: 'answer', type: 'assistant', finish, error,
        content: [{ type: 'text', text: 'the whole answer' }], time: { created: 11, completed: 20 } },
      { id: 'restart', type: 'synthetic', description: 'Continuing after restart', metadata: { notice: 'restart' }, time: { created: 12 } },
      ...(finish === 'stop' ? [{ id: 'second-answer', type: 'assistant', finish: 'stop', error,
        content: [{ type: 'text', text: 'the answer again' }], time: { created: 13, completed: 19 } }] : []),
      { id: 'idle', type: 'idle', outcome: 'succeeded', time: { created: 21 } },
    ], 'ses-1'));
    await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.execution.succeeded', { sessionID: 'ses-1' }));
    // Idle again: neither the settled turn nor the transcript may change.
    await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.execution.succeeded', { sessionID: 'ses-1' }));
    expect(runtimeEvents.filter(event => event.kind === 'turn-complete' || event.kind === 'turn-failed' || event.kind === 'turn-start')
      .map(event => event.kind)).toEqual(expect.arrayContaining([settled]));
    expect(runtimeEvents.filter(event => event.kind === 'turn-complete' || event.kind === 'turn-failed')).toHaveLength(1);
    expect(runtimeEvents.flatMap(event => event.kind === 'transcript-agent-message-committed' && event.body.type === 'message'
      ? [event.body.message] : [])).toEqual(published);
  });

  it.each(['status', 'history'])('waits for a fresh idle when OpenCode starts again during settlement %s', async (phase) => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness, dialect: 'v2' });
    beginTestHostTurn(runtime);
    const { providerUserMessageId } = await runtime.sendTurnPrompt('hello');
    const history = normalizeOpenCodeV2Messages([
      { id: providerUserMessageId, type: 'user', text: 'hello', time: { created: 10 } },
      { id: 'terminal-assistant', type: 'assistant', finish: 'stop',
        content: [{ type: 'text', text: 'finished' }], time: { created: 11, completed: 12 } },
      { id: 'terminal-idle', type: 'idle', outcome: 'succeeded', time: { created: 13 } },
    ], 'ses-1');
    const idle = normalizeOpenCodeV2Event('session.execution.succeeded', { sessionID: 'ses-1' });
    let releaseRead!: () => void;
    let enteredRead!: () => void;
    const readEntered = new Promise<void>(resolve => { enteredRead = resolve; });
    const pauseProviderRead = <T>(result: T): Promise<T> => {
      enteredRead();
      return new Promise<T>(resolve => { releaseRead = () => resolve(result); });
    };
    if (phase === 'status') {
      client.setMessages(history);
      vi.mocked(client.sessionStatus).mockImplementationOnce(() => pauseProviderRead({ type: 'idle' }));
    } else {
      vi.mocked(client.sessionMessages).mockImplementationOnce(() => pauseProviderRead(history));
    }
    const pendingIdle = phase === 'status' ? runtime.waitForTurnCompletion() : runtime.handleProviderEvent(idle);
    await readEntered;
    await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.execution.started', { sessionID: 'ses-1' }));
    releaseRead();
    await pendingIdle;
    expect(runtimeEvents.filter(event => event.kind === 'turn-complete')).toHaveLength(0);
    client.setMessages(history);
    await runtime.handleProviderEvent(idle);
    expect(runtimeEvents.filter(event => event.kind === 'turn-complete')).toHaveLength(1);
  });

  it('releases the completion wait when cancellation retires a pending status read', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness, dialect: 'v2' });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    let releaseRead!: () => void;
    let enteredRead!: () => void;
    const readEntered = new Promise<void>(resolve => { enteredRead = resolve; });
    let statusSignal: AbortSignal | undefined;
    vi.mocked(client.sessionStatus).mockImplementationOnce(input => {
      statusSignal = input.signal;
      return new Promise((resolve, reject) => {
        releaseRead = () => resolve({ type: 'idle' });
        statusSignal?.addEventListener('abort', () => reject(statusSignal?.reason), { once: true });
        enteredRead();
      });
    });
    let pollReturned = false;
    const pendingPoll = runtime.waitForTurnCompletion().then(() => { pollReturned = true; });
    try {
      await readEntered;
      await runtime.cancelTurn();
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(pollReturned).toBe(true);
      expect(statusSignal?.aborted).toBe(true);
      expect(runtimeEvents.filter(event => event.kind === 'turn-cancelled')).toHaveLength(1);
    } finally {
      releaseRead();
      await pendingPoll;
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('releases the completion wait when cancellation retires managed-service recovery', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let snapshot = managedServiceSnapshot();
    const runtime = await createStartedRuntime({
      ctx, client, harness, dialect: 'v2', readManagedServiceSnapshot: () => snapshot,
    });
    await runtime.handleProviderEvent({ type: 'server.connected', properties: {} });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    await flushMicrotasks();

    let releaseRead!: () => void;
    let enteredRead!: () => void;
    const readEntered = new Promise<void>(resolve => { enteredRead = resolve; });
    let recoverySignal: AbortSignal | undefined;
    vi.mocked(client.sessionMessages).mockImplementationOnce(input => {
      recoverySignal = input.signal;
      return new Promise((resolve, reject) => {
        releaseRead = () => resolve([]);
        recoverySignal?.addEventListener('abort', () => reject(recoverySignal?.reason), { once: true });
        enteredRead();
      });
    });
    snapshot = managedServiceSnapshot({ state: 'stopping' });
    const statusReadsBeforeRecovery = vi.mocked(client.sessionStatus).mock.calls.length;
    const pendingPoll = runtime.waitForTurnCompletion();
    const poll = observePromisePending(pendingPoll);
    try {
      await readEntered;
      await runtime.cancelTurn();
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(poll.isPending()).toBe(false);
      expect(recoverySignal?.aborted).toBe(true);
      expect(client.sessionStatus).toHaveBeenCalledTimes(statusReadsBeforeRecovery);
      expect(runtimeEvents.filter(event => event.kind === 'turn-cancelled')).toHaveLength(1);
    } finally {
      releaseRead?.();
      await pendingPoll;
      await runtime.resetOrDisposeRuntime();
    }
  });

  it.each([
    { observationCount: 2, firstObservation: 'push' },
    { observationCount: 20, firstObservation: 'push' },
    { observationCount: 2, firstObservation: 'poll' },
    { observationCount: 20, firstObservation: 'poll' },
  ] as const)('settles $observationCount overlapping idle observations starting with $firstObservation', async ({
    observationCount, firstObservation,
  }) => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness, dialect: 'v2' });
    beginTestHostTurn(runtime);
    const { providerUserMessageId } = await runtime.sendTurnPrompt('hello');
    const history = normalizeOpenCodeV2Messages([
      { id: providerUserMessageId, type: 'user', text: 'hello', time: { created: 10 } },
      { id: 'terminal-assistant', type: 'assistant', finish: 'stop',
        content: [{ type: 'text', text: 'finished' }], time: { created: 11, completed: 12 } },
      { id: 'terminal-idle', type: 'idle', outcome: 'succeeded', time: { created: 13 } },
    ], 'ses-1');
    let noteEntered!: () => void;
    let releaseRead!: () => void;
    const historyEntered = new Promise<void>(resolve => { noteEntered = resolve; });
    const readReleased = new Promise<void>(resolve => { releaseRead = resolve; });
    client.setMessages(history);
    vi.mocked(client.sessionMessages).mockImplementationOnce(async () => {
      noteEntered();
      await readReleased;
      return history;
    });
    const priorReads = vi.mocked(client.sessionMessages).mock.calls.length;
    const idle = normalizeOpenCodeV2Event('session.execution.succeeded', { sessionID: 'ses-1' });
    const firstWasPoll = firstObservation === 'poll';
    const pendingFirst = firstWasPoll ? runtime.waitForTurnCompletion() : runtime.handleProviderEvent(idle);
    await historyEntered;
    const pendingPush = Array.from({ length: observationCount - 1 }, () => runtime.handleProviderEvent(idle));
    await new Promise<void>(resolve => setImmediate(resolve));
    const completedBeforeReleasingFirstRead = runtimeEvents.some(event => event.kind === 'turn-complete');
    const firstReadWasRetired = vi.mocked(client.sessionMessages).mock.calls[priorReads]?.[0].signal?.aborted;
    releaseRead();
    await Promise.all([pendingFirst, ...pendingPush]);
    expect(completedBeforeReleasingFirstRead).toBe(firstWasPoll);
    expect(firstReadWasRetired).toBe(firstWasPoll);
    expect(vi.mocked(client.sessionMessages).mock.calls.length - priorReads).toBe(firstWasPoll ? 2 : 1);
    expect(runtimeEvents.filter(event => event.kind === 'turn-complete')).toHaveLength(1);
    expect(runtimeEvents.filter(event =>
      event.kind === 'transcript-agent-message-committed'
      && event.body.type === 'message' && event.body.message === 'finished')).toHaveLength(1);
  });

  it('fails the turn when OpenCode V2 refuses the selected variant before any assistant message', async () => {
    // OpenCode 2.6.6 with `opencode/mimo-v2.6-flash-free` and variant `low`: the
    // execution fails at model resolution, so history holds only an idle failure.
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async input => {
      providerUserMessageId = input.messageId ?? '';
    });
    const runtime = await createStartedRuntime({ ctx, client, harness, dialect: 'v2' });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');

    const refusal = { type: 'provider.no-route', message: 'Variant unavailable for opencode/mimo-v2.6-flash-free: low' };
    client.setMessages(normalizeOpenCodeV2Messages([
      { id: 'msg-model', time: { created: 9 }, type: 'model-switched',
        model: { id: 'mimo-v2.6-flash-free', providerID: 'opencode', variant: 'low' } },
      { id: providerUserMessageId, time: { created: 10 }, text: 'hello', type: 'user' },
      { id: 'msg-idle-failed', time: { created: 11 }, type: 'idle', outcome: 'failed', error: refusal },
    ], 'ses-1'));
    await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.execution.started', { sessionID: 'ses-1' }));
    await runtime.handleProviderEvent(normalizeOpenCodeV2Event('session.execution.failed', { sessionID: 'ses-1', error: refusal }));

    const terminal = runtimeEvents.filter(event =>
      event.kind === 'turn-failed' || event.kind === 'turn-complete' || event.kind === 'turn-cancelled');
    expect(terminal).toEqual([expect.objectContaining({
      kind: 'turn-failed',
      issue: expect.objectContaining({
        code: 'opencode_provider_session_error',
        sanitizedPreview: expect.stringContaining('Variant unavailable'),
        failureCause: expect.objectContaining({
          failureReason: 'model_selection_invalid', providerErrorCode: 'provider.no-route', retryable: false,
        }),
      }),
    })]);
  });

  it('ends a Run step as failed with the typed refusal when OpenCode V2 refuses the selected variant', async () => {
    const client = createClientFixture();
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async input => {
      providerUserMessageId = input.messageId ?? '';
    });
    const operations = await createStartedRuntime({ client, executionRunId: 'variant-refusal-run', dialect: 'v2' });
    const conversation = createOpenCodeExecutionRunConversation({ operations, executionRunId: 'variant-refusal-run',
      disposeOperations: () => operations.resetOrDisposeRuntime() });
    const events: unknown[] = [];
    const subscription = conversation.watch(event => events.push(event));
    try {
      await conversation.send({ inputIds: ['variant-input'], input: { text: 'hello' },
        delivery: { kind: 'newTurn', turnId: 'variant-turn' } });
      const refusal = { type: 'provider.no-route', message: 'Variant unavailable for opencode/mimo-v2.6-flash-free: low' };
      client.setMessages(normalizeOpenCodeV2Messages([
        { id: providerUserMessageId, time: { created: 10 }, text: 'hello', type: 'user' },
        { id: 'msg-idle-failed', time: { created: 11 }, type: 'idle', outcome: 'failed', error: refusal },
      ], 'ses-1'));
      await operations.handleProviderEvent(normalizeOpenCodeV2Event('session.execution.started', { sessionID: 'ses-1' }));
      await operations.handleProviderEvent(normalizeOpenCodeV2Event('session.execution.failed', { sessionID: 'ses-1', error: refusal }));

      const terminal = events.filter(event => ['turn-failed', 'turn-complete', 'turn-cancelled']
        .includes(String((event as { kind?: unknown }).kind)));
      expect(terminal).toEqual([expect.objectContaining({
        kind: 'turn-failed',
        diagnostic: expect.objectContaining({
          code: 'opencode_provider_session_error',
          message: expect.stringContaining('Variant unavailable'),
          details: expect.objectContaining({ failureCause: expect.objectContaining({
            failureReason: 'model_selection_invalid', providerErrorCode: 'provider.no-route', retryable: false,
          }) }),
        }),
      })]);
    } finally { subscription.dispose(); await conversation.dispose(); }
  });

  it('ends the turn when OpenCode refuses it before an answer began, such as an unknown model', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      providerUserMessageId = input.messageId ?? '';
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');
    client.setMessages([{
      info: { id: providerUserMessageId, role: 'user', sessionID: 'ses-1', time: { created: 10 } },
      parts: [{ id: 'part-current-user', type: 'text', text: 'hello' }],
    }]);
    // The order OpenCode 1.19.6 sends. It stores no answer for such a message.
    await runtime.handleProviderEvent({ payload: { type: 'session.error', properties: { sessionID: 'ses-1',
      error: { name: 'UnknownError', data: { message: 'Model not found: example/nosuchmodel.' } } } } });
    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);
    await runtime.handleProviderEvent({ payload: { type: 'session.idle', properties: { sessionID: 'ses-1' } } });

    expect(runtimeEvents.filter((event) => event.kind === 'turn-failed')).toEqual([expect.objectContaining({
      issue: expect.objectContaining({ code: 'opencode_provider_session_error',
        sanitizedPreview: expect.stringContaining('Model not found: example/nosuchmodel') }),
    })]);
  });

  it('does not let an uncorrelated live session.error override a valid current assistant completion', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    let providerUserMessageId = '';
    vi.mocked(client.sessionPromptImplementation).mockImplementationOnce(async (input) => {
      providerUserMessageId = input.messageId ?? '';
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    beginTestHostTurn(runtime);
    await runtime.sendTurnPrompt('hello');

    await runtime.handleProviderEvent({
      payload: {
        type: 'session.error',
        properties: {
          sessionID: 'ses-1',
          error: { name: 'UnknownError', data: { message: 'failure from another author' } },
        },
      },
    });
    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);

    client.setMessages([
      {
        info: { id: providerUserMessageId, role: 'user', sessionID: 'ses-1', time: { created: 10 } },
        parts: [{ id: 'part-current-user', type: 'text', text: 'hello' }],
      },
      {
        info: {
          id: 'msg-current-success',
          role: 'assistant',
          sessionID: 'ses-1',
          parentID: providerUserMessageId,
          time: { created: 11, completed: 12 },
          finish: 'stop',
        },
        parts: [{ id: 'part-current-success', type: 'text', text: 'ok' }],
      },
    ]);
    await runtime.handleProviderEvent({
      payload: {
        type: 'message.updated',
        properties: {
          info: {
            id: 'msg-current-success',
            role: 'assistant',
            sessionID: 'ses-1',
            parentID: providerUserMessageId,
            time: { created: 11, completed: 12 },
            finish: 'stop',
          },
        },
      },
    });
    await runtime.handleProviderEvent({
      payload: { type: 'session.idle', properties: { sessionID: 'ses-1' } },
    });

    expect(runtimeEvents.filter((event) => event.kind === 'turn-complete')).toHaveLength(1);
    expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);
  });

  it('publishes a provider session failure once when provider event and status polling race', async () => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionStatus).mockResolvedValue({
      type: 'error',
      error: {
        name: 'ProviderAuthError',
        data: {
          message: 'Token refresh failed: 401 Authorization: Bearer sk-live-secret',
        },
      },
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');

    await Promise.all([
      runtime.handleProviderEvent({
        payload: {
          type: 'session.error',
          properties: {
            sessionID: 'ses-1',
            error: {
              name: 'ProviderAuthError',
              data: {
                message: 'Token refresh failed: 401 Authorization: Bearer sk-live-secret',
              },
            },
          },
        },
      }),
      runtime.waitForTurnCompletion(),
    ]);

    expect(runtimeEvents.filter((event) => event.kind === 'turn-failed')).toHaveLength(1);
    expect(runtimeEvents.filter((event) => (
      event.kind === 'transcript-agent-message-committed'
      && event.agentId === 'opencode'
      && event.body.type === 'turn_failed'
    ))).toHaveLength(1);
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    expect(JSON.stringify(runtimeEvents)).not.toContain('sk-live-secret');
    expect(transcriptAppends).toHaveLength(0);
  });

  it('settles an active turn when the native retry reports that the provider cannot be reached', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('closed-provider-turn');

    await expect(runtime.handleProviderEvent({
      type: 'session.status',
      properties: {
        sessionID: 'ses-1',
        status: {
          type: 'retry',
          attempt: 1,
          message: 'Cannot connect to API: Unable to connect. Is the computer able to access the url?',
          next: Date.now() + 2_000,
        },
      },
    })).rejects.toMatchObject({ code: 'provider_endpoint_unreachable' });

    expect(runtimeEvents).toContainEqual(expect.objectContaining({
      kind: 'turn-failed', turnId: 'closed-provider-turn',
      issue: expect.objectContaining({
        code: 'provider_endpoint_unreachable',
        failureCause: expect.objectContaining({ phase: 'turn', code: 'provider_endpoint_unreachable' }),
      }),
    }));
    expect(runtimeEvents).toContainEqual(expect.objectContaining({
      kind: 'transcript-agent-message-committed',
      body: expect.objectContaining({ type: 'turn_failed' }),
    }));
    expect(JSON.stringify(runtimeEvents)).not.toContain('Unable to connect');
    expect(client.sessionAbort).toHaveBeenCalledWith({ sessionId: 'ses-1' });
    await runtime.resetOrDisposeRuntime();
  });

  it('fails active turns when status polling reports a provider session error', async () => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionStatus).mockResolvedValue({
      type: 'error',
      error: {
        name: 'ProviderAuthError',
        data: {
          message: 'Token refresh failed: 401 Authorization: Bearer sk-live-secret',
        },
      },
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');

    await runtime.waitForTurnCompletion();

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'turn-failed',
        issue: expect.objectContaining({
          agentId: 'opencode',
          code: 'opencode_provider_session_error',
          source: 'auth_error',
          sanitizedPreview: expect.stringContaining('Token refresh failed: 401'),
        }),
      }),
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        body: expect.objectContaining({
          type: 'turn_failed',
        }),
      }),
    ]));
    expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
    expect(JSON.stringify(runtimeEvents)).not.toContain('sk-live-secret');
    expect(transcriptAppends).toHaveLength(0);
  });

  it('fails active turns when control-plane status polling reports usage-limit retry', async () => {
    const { ctx, harness, runtimeEvents, transcriptAppends } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionStatus).mockResolvedValue({
      type: 'retry',
      attempt: 4,
      message: 'Quota limit reached for this account',
      next: Date.now() + 60_000,
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');

    await expect(runtime.waitForTurnCompletion()).rejects.toThrow('Quota limit reached for this account');

    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'turn-failed',
        issue: expect.objectContaining({
          source: 'usage_limit',
          agentId: 'opencode',
          code: 'opencode_session_retry',
          usageLimit: expect.objectContaining({
            limitCategory: 'usage_limit',
          }),
        }),
      }),
    ]));
    expect(transcriptAppends).toHaveLength(0);
    expect(runtimeEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'transcript-agent-message-committed',
        agentId: 'opencode',
        body: expect.objectContaining({
          type: 'turn_failed',
        }),
      }),
    ]));
    expect(client.sessionAbort).toHaveBeenCalledOnce();
    expect(client.sessionAbort).toHaveBeenCalledWith({ sessionId: 'ses-1' });
  });

  it('keeps a transient "Rate limit exceeded" retry on native retry instead of failing with a pool switch', async () => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionStatus).mockResolvedValue({
      type: 'retry', attempt: 1, message: 'Rate limit exceeded', next: Date.now() + 2_000,
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');
    await expect(runtime.handleProviderEvent({ type: 'session.status', properties: { sessionID: 'ses-1', status: {
      type: 'retry', attempt: 1, message: 'Rate limit exceeded', next: Date.now() + 2_000,
    } } })).resolves.toBeUndefined();

    expect(runtimeEvents.filter((event) => event.kind === 'turn-failed')).toHaveLength(0);
    expect(client.sessionAbort).not.toHaveBeenCalled();
  });

  // OpenCode 1.19.6 session/retry.ts emits these two allowance statuses. The Free
  // status depends on its action reason because its message does not label a limit.
  it.each([
    {
      name: 'Go',
      providerErrorCode: 'GoUsageLimitError',
      message: '5 hour usage limit reached. It will reset in 2 hours. To continue using this model now, enable usage from your available balance - https://opencode.ai/workspace/wrk/go',
      action: { reason: 'account_rate_limit', title: 'Go limit reached', label: 'enable', link: 'https://opencode.ai/workspace/wrk/go' },
    },
    {
      name: 'Free',
      providerErrorCode: 'FreeUsageLimitError',
      message: 'Free usage exceeded, subscribe to Go',
      action: { reason: 'free_tier_limit', title: 'Free limit reached', label: 'subscribe', link: 'https://opencode.ai/go' },
    },
  ])('fails a $name allowance retry (structured action reason) as a usage limit of unevidenced scope', async ({ message, action, providerErrorCode }) => {
    const { ctx, harness, runtimeEvents } = createContextFixture();
    const client = createClientFixture();
    vi.mocked(client.sessionStatus).mockResolvedValue({
      type: 'retry', attempt: 1, next: Date.now() + 5_000, message, action,
    });
    const runtime = await createStartedRuntime({ ctx, client, harness });
    runtime.beginTurnLifecycle('test-turn');

    await expect(runtime.waitForTurnCompletion()).rejects.toThrow(message);
    expect(runtimeEvents).toEqual(expect.arrayContaining([expect.objectContaining({
      kind: 'turn-failed',
      issue: expect.objectContaining({ source: 'usage_limit', usageLimit: expect.objectContaining({
        limitCategory: 'usage_limit', quotaScope: 'unknown',
      }), failureCause: expect.objectContaining({ providerErrorCode }) }),
    })]));
  });

  describe('exact managed-service handle loss recovery (Lane E)', () => {
    function serviceSnapshot(
      overrides: Partial<ManagedServiceSnapshot>,
    ): ManagedServiceSnapshot {
      return managedServiceSnapshot(overrides);
    }

    function runningToolPart(callId: string) {
      return {
        id: `part-${callId}`,
        type: 'tool',
        sessionID: 'ses-1',
        messageID: `msg-${callId}`,
        callID: callId,
        tool: 'bash',
        state: { status: 'running' },
      };
    }

    it('fails the active turn exactly once when the managed service is lost with unreconciled tool work', async () => {
      const { ctx, harness, runtimeEvents } = createContextFixture();
      const client = createClientFixture();
      // Durable history still shows the tool running → unreconciled live-known work.
      client.setMessages([
        { info: { id: 'msg-call-live-1', role: 'assistant', sessionID: 'ses-1' }, parts: [runningToolPart('call-live-1')] },
      ]);
      let snapshot = serviceSnapshot({});
      const runtime = await createStartedRuntime({
        ctx,
        client,
        harness,
        readManagedServiceSnapshot: () => snapshot,
      });
      runtime.beginTurnLifecycle('test-turn');
      // Observe live running tool work while the exact handle is healthy.
      await runtime.handleProviderEvent({
        payload: { type: 'message.part.updated', properties: { part: runningToolPart('call-live-1') } },
      });

      snapshot = serviceSnapshot({ state: 'stopped' });
      await runtime.waitForTurnCompletion();
      await runtime.waitForTurnCompletion();

      const restartFailures = runtimeEvents.filter(
        (event) => event.kind === 'turn-failed'
          && (event as { issue?: { code?: string } }).issue?.code === 'opencode_server_restarted_during_turn',
      );
      expect(restartFailures).toHaveLength(1);
      expect(restartFailures[0]).toEqual(expect.objectContaining({
        issue: expect.objectContaining({
          agentId: 'opencode',
          code: 'opencode_server_restarted_during_turn',
          source: 'stream_error',
        }),
      }));
      // No prompt replay, no abort.
      expect(client.sessionPromptAsync).not.toHaveBeenCalled();
      expect(client.sessionAbort).not.toHaveBeenCalled();
    });

    it('does not fail the turn when durable history reconciles the tool as terminal after handle loss', async () => {
      const { ctx, harness, runtimeEvents } = createContextFixture();
      const client = createClientFixture();
      let snapshot = serviceSnapshot({});
      const runtime = await createStartedRuntime({
        ctx,
        client,
        harness,
        readManagedServiceSnapshot: () => snapshot,
      });
      runtime.beginTurnLifecycle('test-turn');
      await runtime.handleProviderEvent({
        payload: { type: 'message.part.updated', properties: { part: runningToolPart('call-live-2') } },
      });

      // Durable history shows the tool COMPLETED (reconciled terminal).
      client.setMessages([
        {
          info: { id: 'msg-call-live-2', role: 'assistant', sessionID: 'ses-1' },
          parts: [{ ...runningToolPart('call-live-2'), state: { status: 'completed' } }],
        },
      ]);
      snapshot = serviceSnapshot({ state: 'stopped' });
      await runtime.waitForTurnCompletion();

      expect(runtimeEvents.some(
        (event) => event.kind === 'turn-failed'
          && (event as { issue?: { code?: string } }).issue?.code === 'opencode_server_restarted_during_turn',
      )).toBe(false);
    });

    it('does not wedge: orphaned work from the lost handle reaches a terminal turn state', async () => {
      const { ctx, harness, runtimeEvents } = createContextFixture();
      const client = createClientFixture();
      let snapshot = serviceSnapshot({});
      const runtime = await createStartedRuntime({
        ctx,
        client,
        harness,
        readManagedServiceSnapshot: () => snapshot,
      });
      runtime.beginTurnLifecycle('test-turn');
      // Live running tool tracked while the exact handle is healthy.
      await runtime.handleProviderEvent({
        payload: { type: 'message.part.updated', properties: { part: runningToolPart('call-orphan') } },
      });
      // History is empty (the orphaned tool is gone), so it cannot be reconciled
      // terminal and remains as unreconciled live-known work → the supervisor fails the turn once
      // rather than letting orphaned work wedge completion forever.
      client.setMessages([]);
      snapshot = serviceSnapshot({ state: 'stopped' });

      await runtime.waitForTurnCompletion();
      await runtime.waitForTurnCompletion();

      const terminal = runtimeEvents.filter(
        (event) => event.kind === 'turn-failed' || event.kind === 'turn-complete',
      );
      expect(terminal.length).toBeGreaterThanOrEqual(1);
      expect(runtimeEvents.some(
        (event) => event.kind === 'turn-failed'
          && (event as { issue?: { code?: string } }).issue?.code === 'opencode_server_restarted_during_turn',
      )).toBe(true);
    });

    it('fails the active turn when the managed service is lost while a permission ask is pending', async () => {
      let resolvePermissionDecision: ((value: { decision: 'approved' }) => void) | null = null;
      let permissionResolved = false;
      const pendingPermissionDecision = new Promise<{ decision: 'approved' }>((resolve) => {
        resolvePermissionDecision = (value) => {
          permissionResolved = true;
          resolve(value);
        };
      });
      const { ctx, harness, runtimeEvents } = createContextFixture({
        onPermissionDecision: async () => await pendingPermissionDecision,
      });
      const client = createClientFixture();
      let snapshot = serviceSnapshot({});
      const runtime = await createStartedRuntime({
        ctx,
        client,
        harness,
        readManagedServiceSnapshot: () => snapshot,
      });
      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

      beginTestHostTurn(runtime);
      await runtime.sendTurnPrompt('hello');
      const permissionAsk = runtime.handleProviderEvent({
        payload: {
          type: 'permission.asked',
          properties: {
            sessionID: 'ses-1',
            id: 'per_generation_replaced',
            permission: 'bash',
            patterns: ['pwd'],
          },
        },
      });
      void permissionAsk.catch(() => undefined);
      await Promise.resolve();

      try {
        snapshot = serviceSnapshot({ state: 'stopped' });

        await runtime.waitForTurnCompletion();

        expect(runtimeEvents).toEqual(expect.arrayContaining([
          expect.objectContaining({
            kind: 'turn-failed',
            issue: expect.objectContaining({
              agentId: 'opencode',
              code: 'opencode_server_restarted_during_turn',
              source: 'stream_error',
            }),
          }),
        ]));
        expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(false);
      } finally {
        if (!permissionResolved) {
          resolvePermissionDecision?.({ decision: 'approved' });
          await permissionAsk;
        }
      }
    });

    it('drops stale permission decisions after the original turn is failed and a new turn starts', async () => {
      let resolvePermissionDecision: ((value: { decision: 'approved' }) => void) | null = null;
      const pendingPermissionDecision = new Promise<{ decision: 'approved' }>((resolve) => {
        resolvePermissionDecision = resolve;
      });
      const { ctx, harness, runtimeEvents } = createContextFixture({
        onPermissionDecision: async () => await pendingPermissionDecision,
      });
      const client = createClientFixture();
      let snapshot = serviceSnapshot({});
      const runtime = await createStartedRuntime({
        ctx,
        client,
        harness,
        readManagedServiceSnapshot: () => snapshot,
      });
      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

      beginTestHostTurn(runtime);
      await runtime.sendTurnPrompt('hello');
      const stalePermissionAsk = runtime.handleProviderEvent({
        payload: {
          type: 'permission.asked',
          properties: {
            sessionID: 'ses-1',
            id: 'per_stale_after_restart',
            permission: 'bash',
            patterns: ['pwd'],
          },
        },
      });
      void stalePermissionAsk.catch(() => undefined);
      await Promise.resolve();

      snapshot = serviceSnapshot({ state: 'stopped' });
      await runtime.waitForTurnCompletion();
      beginTestHostTurn(runtime);

      resolvePermissionDecision?.({ decision: 'approved' });
      await stalePermissionAsk;

      expect(client.permissionReply).not.toHaveBeenCalled();
      expect(runtimeEvents.filter((event) => event.kind === 'turn-failed')).toHaveLength(1);
      expect(runtimeEvents).toEqual(expect.arrayContaining([
        expect.objectContaining({
          kind: 'turn-failed',
          issue: expect.objectContaining({
            code: 'opencode_server_restarted_during_turn',
          }),
        }),
      ]));
    });

    it('lets the exact handle reject a permission reply when loss precedes observation', async () => {
      let resolvePermissionDecision: ((value: { decision: 'approved' }) => void) | null = null;
      const pendingPermissionDecision = new Promise<{ decision: 'approved' }>((resolve) => {
        resolvePermissionDecision = resolve;
      });
      const { ctx, harness, runtimeEvents } = createContextFixture({
        onPermissionDecision: async () => await pendingPermissionDecision,
      });
      const client = createClientFixture();
      let snapshot = serviceSnapshot({});
      const runtime = await createStartedRuntime({
        ctx,
        client,
        harness,
        readManagedServiceSnapshot: () => snapshot,
      });
      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

      beginTestHostTurn(runtime);
      await runtime.sendTurnPrompt('hello');
      const stalePermissionAsk = runtime.handleProviderEvent({
        payload: {
          type: 'permission.asked',
          properties: {
            sessionID: 'ses-1',
            id: 'per_stale_before_observe',
            permission: 'bash',
            patterns: ['pwd'],
          },
        },
      });
      void stalePermissionAsk.catch(() => undefined);
      await Promise.resolve();

      snapshot = serviceSnapshot({ state: 'stopped' });
      vi.mocked(client.permissionReply).mockRejectedValueOnce(
        new Error('plugin_managed_service_not_reusable'),
      );
      resolvePermissionDecision?.({ decision: 'approved' });
      await stalePermissionAsk;

      expect(client.permissionReply).toHaveBeenCalledOnce();

      await runtime.waitForTurnCompletion();

      expect(runtimeEvents).toEqual(expect.arrayContaining([
        expect.objectContaining({
          kind: 'turn-failed',
          issue: expect.objectContaining({
            code: 'opencode_provider_session_error',
          }),
        }),
      ]));
    });
  });

  describe('origin-agnostic transcript projection (Lane H / S2)', () => {
    function externalUserMessage(messageId: string, text: string, createdAtMs: number) {
      return {
        info: { id: messageId, role: 'user', sessionID: 'ses-1', time: { created: createdAtMs } },
        parts: [{ id: `${messageId}-part`, type: 'text', text }],
      };
    }

    function providerUserMessageWithCreatedAtMs(messageId: string, text: string, createdAtMs: number) {
      return {
        info: { id: messageId, role: 'user', sessionID: 'ses-1', createdAtMs },
        parts: [{ id: `${messageId}-part`, type: 'text', text }],
      };
    }

    function externalTerminalAssistantMessage(messageId: string, text: string, completedAtMs: number) {
      return {
        info: {
          id: messageId,
          role: 'assistant',
          sessionID: 'ses-1',
          finish: 'stop',
          time: { created: completedAtMs - 10, completed: completedAtMs },
        },
        parts: [{ id: `${messageId}-part`, type: 'text', text }],
      };
    }

    function userTextEvents(events: readonly OpenCodeRuntimeEvent[]): OpenCodeRuntimeEvent[] {
      return events.filter((event) => event.kind === 'transcript-user-text');
    }

    function committedAssistantEvents(events: readonly OpenCodeRuntimeEvent[]): OpenCodeRuntimeEvent[] {
      return events.filter((event) => event.kind === 'transcript-agent-message-committed'
        && (event as { body?: { type?: string } }).body?.type === 'message');
    }

    it.each([
      ['prompt-stack wrapper', '[analyze-mode]\nHappier system prompt...\nUser request: RUQA_PROMPT_STACK'],
      ['plain provider prompt', 'RUQA plain dispatched prompt'],
    ])('does not passively mirror a delayed Happier-authored %s user row after turn completion', async (_label, prompt) => {
      vi.useFakeTimers();
      vi.setSystemTime(10_000);
      const { ctx, harness, runtimeEvents } = createContextFixture();
      const client = createClientFixture();
      const runtime = await createStartedRuntime({ ctx, client, harness });

      beginTestHostTurn(runtime);
      const { providerUserMessageId } = await runtime.sendTurnPrompt(prompt);
      await runtime.handleProviderEvent({
        payload: {
          type: 'message.part.updated',
          properties: {
            part: {
              id: 'msg-authored-assistant-part',
              messageID: 'msg-authored-assistant',
              type: 'text',
              text: 'AUTHORED_ASSISTANT_OK',
            },
          },
        },
      });
      client.setMessages([
        {
          ...externalTerminalAssistantMessage('msg-authored-assistant', 'AUTHORED_ASSISTANT_OK', 11_000),
          info: {
            ...externalTerminalAssistantMessage('msg-authored-assistant', 'AUTHORED_ASSISTANT_OK', 11_000).info,
            parentID: providerUserMessageId,
          },
        },
      ]);
      vi.setSystemTime(11_000);
      await runtime.handleProviderEvent({ payload: { type: 'session.idle', properties: {} } });

      expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(true);
      expect(committedAssistantEvents(runtimeEvents)).toHaveLength(1);
      expect(userTextEvents(runtimeEvents)).toHaveLength(0);

      client.setMessages([
        providerUserMessageWithCreatedAtMs('msg-delayed-authored-user', prompt, 10_001),
        {
          ...externalTerminalAssistantMessage('msg-authored-assistant', 'AUTHORED_ASSISTANT_OK', 11_000),
          info: {
            ...externalTerminalAssistantMessage('msg-authored-assistant', 'AUTHORED_ASSISTANT_OK', 11_000).info,
            parentID: providerUserMessageId,
          },
        },
      ]);
      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

      expect(userTextEvents(runtimeEvents)).toHaveLength(0);
      expect(committedAssistantEvents(runtimeEvents)).toHaveLength(1);
    });

    it('does not passively mirror delayed OpenCode prompt-stack rows that wrap a Happier-authored prompt', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(20_000);
      const { ctx, harness, runtimeEvents } = createContextFixture();
      const client = createClientFixture();
      const runtime = await createStartedRuntime({ ctx, client, harness });
      const prompt = 'Reply exactly: RUQA_PROMPT_STACK_WRAPPED';

      beginTestHostTurn(runtime);
      const { providerUserMessageId } = await runtime.sendTurnPrompt(prompt);
      await runtime.handleProviderEvent({
        payload: {
          type: 'message.part.updated',
          properties: {
            part: {
              id: 'msg-wrapped-assistant-part',
              messageID: 'msg-wrapped-assistant',
              type: 'text',
              text: 'RUQA_PROMPT_STACK_WRAPPED',
            },
          },
        },
      });
      client.setMessages([
        {
          ...externalTerminalAssistantMessage('msg-wrapped-assistant', 'RUQA_PROMPT_STACK_WRAPPED', 21_000),
          info: {
            ...externalTerminalAssistantMessage('msg-wrapped-assistant', 'RUQA_PROMPT_STACK_WRAPPED', 21_000).info,
            parentID: providerUserMessageId,
          },
        },
      ]);
      vi.setSystemTime(21_000);
      await runtime.handleProviderEvent({ payload: { type: 'session.idle', properties: {} } });

      expect(runtimeEvents.some((event) => event.kind === 'turn-complete')).toBe(true);
      expect(userTextEvents(runtimeEvents)).toHaveLength(0);
      expect(committedAssistantEvents(runtimeEvents)).toHaveLength(1);

      client.setMessages([
        providerUserMessageWithCreatedAtMs(
          'msg-delayed-wrapped-authored-user',
          [
            '[analyze-mode]',
            'ANALYSIS MODE. Gather context before diving deep.',
            'Session title',
            'Options',
            `User request: ${prompt}`,
            'Linked workspace files',
          ].join('\n'),
          20_001,
        ),
        providerUserMessageWithCreatedAtMs(
          'msg-delayed-wrapped-authored-user-2',
          [
            '[search-mode]',
            'Session title',
            'Attachments',
            `User request: ${prompt}`,
          ].join('\n'),
          20_002,
        ),
        {
          ...externalTerminalAssistantMessage('msg-wrapped-assistant', 'RUQA_PROMPT_STACK_WRAPPED', 21_000),
          info: {
            ...externalTerminalAssistantMessage('msg-wrapped-assistant', 'RUQA_PROMPT_STACK_WRAPPED', 21_000).info,
            parentID: providerUserMessageId,
          },
        },
      ]);
      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

      expect(userTextEvents(runtimeEvents)).toHaveLength(0);
      expect(committedAssistantEvents(runtimeEvents)).toHaveLength(1);
    });

    it('mirrors settled TUI-authored user + assistant messages into the transcript when no Happier turn is active', async () => {
      const { ctx, harness, runtimeEvents } = createContextFixture();
      const client = createClientFixture();
      client.setMessages([
        externalUserMessage('msg-ext-user', 'a question typed in the OpenCode TUI', 1_000),
        externalTerminalAssistantMessage('msg-ext-assistant', 'TUI_ANSWER_OK', 2_000),
      ]);
      const runtime = await createStartedRuntime({ ctx, client, harness });

      // No Happier turn in flight: a server.connected catch-up mirrors the external turn.
      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

      const userEvents = userTextEvents(runtimeEvents);
      const assistantEvents = committedAssistantEvents(runtimeEvents);
      expect(userEvents).toHaveLength(1);
      expect((userEvents[0] as { text?: string }).text).toContain('a question typed in the OpenCode TUI');
      expect(assistantEvents).toHaveLength(1);
      expect((assistantEvents[0] as { body?: { message?: string } }).body?.message).toBe('TUI_ANSWER_OK');
      // Mirror-only: never re-enqueued back to OpenCode.
      expect(client.sessionPromptAsync).not.toHaveBeenCalled();
      // No turn lifecycle is fabricated for the external turn.
      expect(runtimeEvents.some((event) => event.kind === 'turn-start')).toBe(false);
    });

    it('does not passively mirror late assistant messages from a Happier-authored turn that already failed', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(1_000);
      const { ctx, harness, runtimeEvents } = createContextFixture();
      const client = createClientFixture();
      const runtime = await createStartedRuntime({ ctx, client, harness });
      const prompt = 'RUQA late assistant should stay quarantined';
      const authoredProviderUser = externalUserMessage('msg-late-authored-user', prompt, 1_000);

      beginTestHostTurn(runtime);
      await runtime.sendTurnPrompt(prompt);
      client.setMessages([authoredProviderUser]);
      await runtime.waitForTurnCompletion();

      expect(runtimeEvents.some((event) => event.kind === 'turn-failed')).toBe(false);
      expect(committedAssistantEvents(runtimeEvents)).toHaveLength(0);

      vi.setSystemTime(61_001);
      await runtime.waitForTurnCompletion();

      expect(runtimeEvents).toEqual(expect.arrayContaining([
        expect.objectContaining({
          kind: 'turn-failed',
          issue: expect.objectContaining({
            agentId: 'opencode',
            code: 'opencode_empty_provider_response',
          }),
        }),
      ]));
      expect(committedAssistantEvents(runtimeEvents)).toHaveLength(0);

      client.setMessages([
        authoredProviderUser,
        externalTerminalAssistantMessage('msg-late-authored-assistant', 'LATE_ASSISTANT_MUST_NOT_MIRROR', 62_000),
      ]);
      vi.setSystemTime(62_000);
      await runtime.handleProviderEvent({ payload: { type: 'session.idle', properties: { sessionID: 'ses-1' } } });

      expect(userTextEvents(runtimeEvents)).toHaveLength(0);
      expect(committedAssistantEvents(runtimeEvents)).toHaveLength(0);
      expect(JSON.stringify(runtimeEvents)).not.toContain('LATE_ASSISTANT_MUST_NOT_MIRROR');
    });

    it('is idempotent: re-triggering the passive projection does not duplicate mirrored messages', async () => {
      const { ctx, harness, runtimeEvents } = createContextFixture();
      const client = createClientFixture();
      client.setMessages([
        externalUserMessage('msg-ext-user-2', 'second TUI question', 3_000),
        externalTerminalAssistantMessage('msg-ext-assistant-2', 'SECOND_ANSWER', 4_000),
      ]);
      const runtime = await createStartedRuntime({ ctx, client, harness });

      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

      expect(userTextEvents(runtimeEvents)).toHaveLength(1);
      expect(committedAssistantEvents(runtimeEvents)).toHaveLength(1);
    });

    it('keeps external-user dedupe scoped to the active provider session', async () => {
      const { ctx, harness, runtimeEvents } = createContextFixture();
      const client = createClientFixture();
      vi.mocked(client.sessionCreate)
        .mockResolvedValueOnce({ id: 'provider-session-1' })
        .mockResolvedValueOnce({ id: 'provider-session-2' });
      client.setMessages([
        externalUserMessage('msg-colliding-user', 'first provider-session TUI question', 3_000),
      ]);
      const runtime = await createStartedRuntime({ ctx, client, harness });

      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });
      client.setMessages([
        externalUserMessage('msg-colliding-user', 'second provider-session TUI question', 4_000),
      ]);
      await runtime.openSession({ kind: 'create' });
      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

      const mirroredUserEvents = userTextEvents(runtimeEvents);
      expect(mirroredUserEvents.map((event) => (event as { text?: string }).text)).toEqual([
        'first provider-session TUI question',
        'second provider-session TUI question',
      ]);
      expect(mirroredUserEvents.map((event) => event.localId)).toEqual([
        'opencode:provider-session-1:msg-colliding-user',
        'opencode:provider-session-2:msg-colliding-user',
      ]);
    });

    it('does not mirror in-progress (non-terminal) assistant messages', async () => {
      const { ctx, harness, runtimeEvents } = createContextFixture();
      const client = createClientFixture();
      client.setMessages([
        externalUserMessage('msg-ext-user-3', 'streaming question', 5_000),
        // No `time.completed` → non-terminal assistant; must not be committed.
        {
          info: { id: 'msg-ext-assistant-3', role: 'assistant', sessionID: 'ses-1' },
          parts: [{ id: 'p3', type: 'text', text: 'partial in-progress text' }],
        },
      ]);
      const runtime = await createStartedRuntime({ ctx, client, harness });

      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

      // The settled user message mirrors; the in-progress assistant text does not.
      expect(userTextEvents(runtimeEvents)).toHaveLength(1);
      expect(committedAssistantEvents(runtimeEvents)).toHaveLength(0);
    });

    it('does not run the passive projection while a Happier turn is in flight (live path owns it)', async () => {
      const { ctx, harness, runtimeEvents } = createContextFixture();
      const client = createClientFixture();
      client.setMessages([
        externalUserMessage('msg-live-user', 'unrelated history user row', 6_000),
      ]);
      const runtime = await createStartedRuntime({ ctx, client, harness });
      runtime.beginTurnLifecycle('test-turn');

      // server.connected during an active turn must NOT passively mirror unrelated history rows.
      await runtime.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

      expect(userTextEvents(runtimeEvents)).toHaveLength(0);
    });

    it('does not reimport old Happier-authored provider user rows after many authored turns and runtime recreation', async () => {
      const { ctx, harness, runtimeEvents } = createContextFixture();
      const client = createClientFixture();
      vi.useFakeTimers();
      vi.mocked(client.sessionCreate)
        .mockResolvedValueOnce({ id: 'provider-session-long' })
        .mockResolvedValueOnce({ id: 'provider-session-long' });
      client.setMessages([]);
      const runtime = await createStartedRuntime({ ctx, client, harness });
      const authoredMessages: Array<ReturnType<typeof externalUserMessage>> = [];

      for (let index = 0; index < 4097; index += 1) {
        const prompt = `host authored prompt ${index}`;
        const submittedAtMs = 10_000 + (index * 100_000);
        const message = externalUserMessage(`msg-authored-${index}`, prompt, submittedAtMs);
        message.info.sessionID = 'provider-session-long';
        authoredMessages.push(message);
        vi.setSystemTime(submittedAtMs);
        client.setMessages([message]);
        client.suppressNextNativePromptPersistence();
        beginTestHostTurn(runtime);
        await runtime.sendTurnPrompt(prompt);
        vi.setSystemTime(submittedAtMs + 61_001);
        await runtime.waitForTurnCompletion();
      }

      await runtime.resetOrDisposeRuntime();
      const eventCountBeforeRecreate = runtimeEvents.length;
      client.setMessages(authoredMessages);
      const recreated = await createStartedRuntime({ ctx, client, harness });

      await recreated.handleProviderEvent({ payload: { type: 'server.connected', properties: {} } });

      const recreatedEvents = runtimeEvents.slice(eventCountBeforeRecreate);
      expect(userTextEvents(recreatedEvents)).toHaveLength(0);
    }, 15_000);
  });
});

/**
 * Bytes OpenCode minted. Surrounding whitespace, the embedded newline and the
 * `/`, `+`, `=` punctuation are part of the identity, and every hop between the
 * host and the provider hands the value straight back, so no hop may re-mint it.
 */
const PROVIDER_MINTED_SESSION_ID = '  provider\nses/AB+cd==  ';
const PROVIDER_MINTED_PARENT_SESSION_ID = '  provider\nses/parent+cd==  ';
const PROVIDER_MINTED_CHECKPOINT_MESSAGE_ID = '  provider\nmsg/AB+cd==  ';

describe('OpenCode provider-minted session identity', () => {
  it('resumes, publishes and addresses events with the exact provider session bytes', async () => {
    const { ctx, stateFieldWrites } = createContextFixture();
    const client = createClientFixture();
    const runtime = createOpenCodeServerRuntime({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-resume-exact',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.openSession({
      kind: 'resume',
      providerSessionId: PROVIDER_MINTED_SESSION_ID,
    })).resolves.toBe(PROVIDER_MINTED_SESSION_ID);

    expect(runtime.readSessionIdentity()).toEqual({ sessionId: PROVIDER_MINTED_SESSION_ID });
    expect(stateFieldWrites).toEqual(expect.arrayContaining([
      expect.objectContaining({
        fieldId: 'identity.providerSessionId',
        value: {
          metadataKey: 'opencodeSessionId',
          value: PROVIDER_MINTED_SESSION_ID,
        },
      }),
    ]));
    expect(client.sessionCreate).not.toHaveBeenCalled();
    expect(client.sessionFork).not.toHaveBeenCalled();

    await runtime.handleProviderEvent({
      payload: {
        type: 'todo.updated',
        properties: { sessionID: PROVIDER_MINTED_SESSION_ID },
      },
    });

    expect(client.sessionTodo).toHaveBeenCalledWith({ sessionId: PROVIDER_MINTED_SESSION_ID });
  });

  it('refuses a whitespace-only resume id instead of opening a blank provider session', async () => {
    const { ctx } = createContextFixture();
    const client = createClientFixture();
    const runtime = createOpenCodeServerRuntime({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-resume-blank',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.openSession({
      kind: 'resume',
      providerSessionId: '  \n ',
    })).rejects.toThrow('OpenCode session open did not produce a provider session id');

    expect(client.sessionCreate).not.toHaveBeenCalled();
    expect(client.sessionFork).not.toHaveBeenCalled();
  });

  it.each([404, 401, 403, 500])('preserves the typed fork HTTP %i refusal with uncertain effect', async status => {
    const { ctx } = createContextFixture();
    const client = createClientFixture();
    const refusal = new OpenCodeServerHttpError({ message: 'OpenCode fork failed', operation: 'fork', status });
    vi.mocked(client.sessionFork).mockRejectedValue(refusal);
    const runtime = createOpenCodeServerRuntime({
      ctx, directory: '/repo', happierSessionId: 'happy-fork-refusal',
      baseUrl: 'http://127.0.0.1:49196', client, mcpRegistration: readyMcpRegistration, mcpProjection: emptyMcpProjection,
    });
    const opening = runtime.openSession({ kind: 'fork', source: { providerSessionId: PROVIDER_MINTED_PARENT_SESSION_ID } });
    if (status === 404) await expect(opening).rejects.toMatchObject({ code: 'agent_session_fork_unavailable' });
    else await expect(opening).rejects.toBe(refusal);
    await expect(opening).rejects.not.toHaveProperty('data.effectAttempted');
    expect(client.sessionUpdatePermissions).not.toHaveBeenCalled();
  });

  it('forks from the exact parent and checkpoint bytes and adopts the exact child id', async () => {
    const { ctx } = createContextFixture();
    const client = createClientFixture();
    (client.sessionFork as Mock<OpenCodeServerClient['sessionFork']>)
      .mockResolvedValue({ id: PROVIDER_MINTED_SESSION_ID });
    const runtime = createOpenCodeServerRuntime({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-fork-exact',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.openSession({
      kind: 'fork',
      source: {
        providerSessionId: PROVIDER_MINTED_PARENT_SESSION_ID,
        providerCheckpoint: {
          kind: 'opencode_exclusive_message_id',
          messageId: PROVIDER_MINTED_CHECKPOINT_MESSAGE_ID,
        },
      },
    })).resolves.toBe(PROVIDER_MINTED_SESSION_ID);

    expect(client.sessionFork).toHaveBeenCalledWith({
      sessionId: PROVIDER_MINTED_PARENT_SESSION_ID,
      messageId: PROVIDER_MINTED_CHECKPOINT_MESSAGE_ID,
    });
    expect(runtime.readSessionIdentity()).toEqual({ sessionId: PROVIDER_MINTED_SESSION_ID });
  });

  it('refuses to change permissions when the historical fork returns its source identity', async () => {
    const client = createClientFixture();
    (client.sessionFork as Mock<OpenCodeServerClient['sessionFork']>)
      .mockResolvedValue({ id: PROVIDER_MINTED_PARENT_SESSION_ID });
    const runtime = createOpenCodeServerRuntime({
      ctx: createContextFixture().ctx,
      directory: '/repo', happierSessionId: 'happy-fork-same-id',
      baseUrl: 'http://127.0.0.1:49196', client,
      mcpRegistration: readyMcpRegistration, mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.openSession({
      kind: 'fork',
      source: {
        providerSessionId: PROVIDER_MINTED_PARENT_SESSION_ID,
        providerCheckpoint: {
          kind: 'opencode_exclusive_message_id', messageId: PROVIDER_MINTED_CHECKPOINT_MESSAGE_ID,
        },
      },
    })).rejects.toMatchObject({ code: 'agent_startup_failed' });

    expect(client.sessionUpdatePermissions).not.toHaveBeenCalled();
  });

  it('refuses a whitespace-only fork parent rather than forking a blank identity', async () => {
    const { ctx } = createContextFixture();
    const client = createClientFixture();
    const runtime = createOpenCodeServerRuntime({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-fork-blank',
      baseUrl: 'http://127.0.0.1:49196',
      client,
      mcpRegistration: readyMcpRegistration,
      mcpProjection: emptyMcpProjection,
    });

    await expect(runtime.openSession({
      kind: 'fork',
      source: {
        providerSessionId: ' \t ',
        providerCheckpoint: {
          kind: 'opencode_exclusive_message_id',
          messageId: PROVIDER_MINTED_CHECKPOINT_MESSAGE_ID,
        },
      },
    })).rejects.toThrow('OpenCode fork requires a parent provider session id');

    expect(client.sessionFork).not.toHaveBeenCalled();
  });
});
