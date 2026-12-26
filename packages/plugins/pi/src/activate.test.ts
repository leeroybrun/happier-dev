import { openFiniteConversationFixture } from '../../../plugin-sdk/src/testing/finiteConversationFixture.js';
import type { AgentConversationOpener } from '@happier-dev/plugin-sdk/agents/runtime';
import { openFiniteAgentConversation } from '../../../plugin-sdk/src/testing/agentExecutionRunContract.test-support.js';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import type {
  AgentExecutionRunRuntimeContextV1,
  AgentRuntimeFactoryContext,
  AgentSessionRuntimeContext,
  AgentSessionRuntimeEvent,
} from '@happier-dev/plugin-sdk/agents/runtime';
import type { JsonValue } from '@happier-dev/plugin-sdk';
import { PluginError } from '@happier-dev/plugin-sdk';
import type { PluginJsonStreamClient, PluginProtocolClientHandle } from '@happier-dev/plugin-sdk/exec/protocol-clients';
import { createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import { describe, expect, it, vi } from 'vitest';

import { activate } from './activate.js';
import { PI_QUALIFIED_CONNECTED_ACCOUNT_PURPOSES } from './agent/auth/services/qualifiedPurposes.js';

const purposeIds = PI_QUALIFIED_CONNECTED_ACCOUNT_PURPOSES.map(row => row.purpose);
import { createPiAgentRuntime } from './agent/runtime/engine.js';
import { PI_DIRECT_AUTH_ENV_KEYS, PI_CONNECTED_ACCOUNT_MODEL_ENV } from './agent/launchEnvironment.js';
import { piExternalSessionsContribution } from './agent/externalSessions/contribution.js';
import { PLUGIN_MANIFEST } from './manifest.js';
import {
  PI_REQUEST_AUTH_CAPABILITY_PATH_ENV,
  PI_REQUEST_AUTH_PRODUCER_VERSION_ENV,
} from './agent/auth/services/requestAuth/index.js';

type Capture = {
  specs: unknown[];
  written: JsonValue[];
  listener?: (record: JsonValue) => void | Promise<void>;
  disposeCount?: number;
};

type ConnectedAccountsFixture = Readonly<{
  getBinding: ReturnType<typeof vi.fn>;
  materialize: ReturnType<typeof vi.fn>;
  requestSelection: ReturnType<typeof vi.fn>;
  watch: ReturnType<typeof vi.fn>;
}>;

function disconnectedConnectedAccounts(): ConnectedAccountsFixture {
  return {
    getBinding: vi.fn(async () => null),
    materialize: vi.fn(),
    requestSelection: vi.fn(),
    watch: vi.fn((_purpose: string, listener: (event: { kind: 'resync'; authorityChanged: boolean }) => void) => {
      listener({ kind: 'resync', authorityChanged: true });
      return { dispose() {} };
    }),
  };
}

function createContext(
  capture: Capture,
  sessionId = 'pi-host-session-1',
  connectedAccounts: ConnectedAccountsFixture = disconnectedConnectedAccounts(),
) {
  const client: PluginJsonStreamClient = {
    write: async (value) => {
      const record = value as Readonly<{ id?: unknown; type?: unknown }>;
      if (typeof record.id === 'string' && record.type === 'get_commands') {
        await capture.listener?.({
          type: 'response',
          id: record.id,
          command: 'get_commands',
          success: true,
          data: { commands: [] },
        });
        return;
      }
      if (typeof record.id === 'string' && record.type === 'get_session_stats') {
        await capture.listener?.({
          type: 'response',
          id: record.id,
          command: 'get_session_stats',
          success: true,
          data: { contextUsage: null },
        });
        return;
      }
      if (typeof record.id === 'string' && record.type === 'get_state') {
        await capture.listener?.({
          type: 'response',
          id: record.id,
          command: 'get_state',
          success: true,
          data: { sessionId: `${sessionId}-provider` },
        });
        return;
      }
      if (typeof record.id === 'string' && record.type === 'get_available_models') {
        await capture.listener?.({
          type: 'response',
          id: record.id,
          command: 'get_available_models',
          success: true,
          data: { models: [] },
        });
        return;
      }
      capture.written.push(value);
      if (typeof record.id === 'string' && record.type === 'set_model') {
        await capture.listener?.({
          type: 'response',
          id: record.id,
          command: 'set_model',
          success: true,
        });
      }
    },
    subscribe(listener) {
      capture.listener = listener;
      return { dispose: () => { if (capture.listener === listener) capture.listener = undefined; } };
    },
    dispose: async () => undefined,
  };
  const processExit = new Promise<Awaited<ReturnType<PluginProtocolClientHandle<'jsonStream'>['wait']>>>(() => undefined);
  const handle: PluginProtocolClientHandle<'jsonStream'> = {
    client,
    process: {
      pid: 123,
      write: async () => undefined,
      closeStdin: async () => undefined,
      async waitForExit() { return (await this.wait()).termination; },
      wait: () => processExit,
      onOutput: () => ({ dispose: () => undefined }),
      dispose: async () => undefined,
    },
    wait: () => processExit,
    dispose: async () => { capture.disposeCount = (capture.disposeCount ?? 0) + 1; },
  };
  const services = {
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    exec: {
      run: vi.fn(async () => ({
        termination: {
          observed: { kind: 'exit' as const, exitCode: 0 },
          requestedBy: { kind: 'none' as const },
        },
        stdout: new TextEncoder().encode('pi 0.82.1'),
        stderr: new Uint8Array(),
        stdoutTruncated: false,
        stderrTruncated: false,
      })),
      systemTools: {
        resolve: vi.fn(async () => ({
          executable: Object.freeze({
            kind: 'systemTool' as const,
            id: 'pi-cli',
          }),
          executablePath: '/managed/pi',
        })),
      },
      clients: {
        spawn: vi.fn(async (spec: unknown) => {
          capture.specs.push(spec);
          return handle;
        }),
      },
    },
    connectedAccounts,
  };
  const common = {
    plugin: { id: 'happier.agent.pi', version: '0.0.0' },
    contribution: { id: 'pi', qualifiedId: 'happier.agent.pi/agents/pi' },
    surface: 'agent' as const,
    signal: new AbortController().signal,
    services,
    ui: {},
    agent: { id: 'pi' },
    protocols: { acp: { open: async () => { throw new Error('Pi is not ACP'); } } },
  };
  const sessionServices = {
    models: {
      bind: vi.fn(() => ({ dispose() {} })),
    },
  };
  return {
    factory: {
      plugin: common.plugin,
      agent: common.agent,
      signal: common.signal,
    } as AgentRuntimeFactoryContext,
    session: {
      ...common,
      session: { id: sessionId, services: sessionServices },
      workState: {},
    } as AgentSessionRuntimeContext,
    executionRun: {
      ...common,
      scope: { kind: 'execution_run', executionRunId: sessionId },
      executionRun: {
        id: sessionId,
        services: {
          features: { isEnabled: () => false },
          hooks: {},
          fileFollow: {},
          mcp: { resolveServers: async () => [] },
          toolExecution: {
            before: async (request: { input: JsonValue }) => ({
              status: 'continue' as const,
              input: request.input,
            }),
          },
        },
      },
    } as unknown as AgentExecutionRunRuntimeContextV1,
  };
}

async function waitForWrittenCount(capture: Capture, count: number): Promise<void> {
  await vi.waitFor(() => expect(capture.written).toHaveLength(count));
}

async function waitForWrittenType(capture: Capture, type: string): Promise<number> {
  let index = -1;
  await vi.waitFor(() => {
    index = capture.written.findIndex((entry) => (
      typeof entry === 'object'
      && entry !== null
      && !Array.isArray(entry)
      && (entry as { type?: unknown }).type === type
    ));
    expect(index).toBeGreaterThanOrEqual(0);
  });
  return index;
}

async function ack(capture: Capture, index: number, data?: JsonValue): Promise<void> {
  const command = capture.written[index] as { id?: unknown; type?: unknown };
  if (typeof command.id !== 'string' || typeof command.type !== 'string') throw new Error('missing Pi command');
  await capture.listener?.({
    type: 'response', id: command.id, command: command.type, success: true,
    ...(data === undefined ? {} : { data }),
  });
}

async function createPiRuntime(context: AgentRuntimeFactoryContext) {
  const activation = await createPluginTestkit({
    manifest: PLUGIN_MANIFEST,
    module: { activate },
  });
  const factory = activation.registration('agents', 'pi')?.factory;
  if (!factory) throw new Error('Expected Pi Agent factory');
  const runtime = await factory(context);
  await activation.dispose();
  return runtime;
}

describe('activate', () => {
  it('reexports the activation compiled by its canonical public plugin definition', async () => {
    expect(Object.keys(PLUGIN_MANIFEST.contributes).sort()).toEqual([
      'agents',
      'hooks',
      'resources',
      'settings',
      'systemTools',
      'ui',
    ]);
    expect(await import('./manifest.js')).toEqual(expect.objectContaining({
      PI_PLUGIN: expect.objectContaining({ manifest: PLUGIN_MANIFEST, activate }),
    }));
  });

  it('commits the complete Pi Agent aggregate through manifest-derived registration rights', async () => {
    const testkit = await createPluginTestkit({
      manifest: PLUGIN_MANIFEST,
      module: { activate },
    });
    try {
      expect(testkit.registrations()).toContainEqual({ family: 'agents', localId: 'pi' });
      expect(testkit.registrations()).not.toContainEqual(expect.objectContaining({ family: 'hooks' }));
    } finally {
      await testkit.dispose();
    }
  });

  it('registers the static Connected Account launch facts without retaining a private aggregate', async () => {
    const activation = await createPluginTestkit({
      manifest: PLUGIN_MANIFEST,
      module: { activate },
    });
    try {
      expect(activation.registration('agents', 'pi')?.connectedAccountLaunch).toMatchObject({
        requestAuthUses: [{
          purpose: 'anthropic-model-request',
          materialization: {
            kind: 'httpHeaders',
            origin: 'https://api.anthropic.com',
            headerNames: ['authorization'],
          },
        }, {
          purpose: 'openai-codex-model-request',
          materialization: {
            kind: 'httpHeaders',
            origin: 'https://chatgpt.com',
            headerNames: ['authorization', 'chatgpt-account-id'],
          },
        }],
        stateSharingDescriptor: expect.objectContaining({
          providerSupportStatus: 'supported',
          authIsolation: {
            mode: 'materialized_home',
            secretEntries: ['auth.json', 'google-service-account.json'],
          },
          nativeHome: {
            environmentKey: 'PI_CODING_AGENT_DIR',
            defaultRelativePath: '.pi/agent',
            purposes: purposeIds,
          },
        }),
        continuity: {
          runtimeAuthAdapter: expect.objectContaining({
            classifyRuntimeAuthFailure: expect.any(Function),
          }),
          verifyResumeReachable: expect.any(Function),
        },
      });
      expect(activation.registration('agents', 'pi')?.connectedAccountLaunch?.stateSharingDescriptor)
        .not.toHaveProperty('providerId');
    } finally {
      await activation.dispose();
    }
  });

  it('registers the native Pi Session factory and truthful detached Run facet', async () => {
    const activation = await createPluginTestkit({
      manifest: PLUGIN_MANIFEST,
      module: { activate },
    });
    const registration = activation.registration('agents', 'pi');
    expect(registration).toMatchObject({ factory: expect.any(Function) });
    expect(registration?.externalSessions).toMatchObject({
      readAccounting: expect.any(Function),
      resolveSource: expect.any(Function),
      listCandidates: expect.any(Function),
      resolveLinkIdentity: expect.any(Function),
      resolveLinkedIdentity: expect.any(Function),
      pageTranscript: expect.any(Function),
      readAfterTranscript: expect.any(Function),
    });
    const cancelled = new AbortController();
    cancelled.abort();
    const cancelledRequest = {
      signal: cancelled.signal,
      deadlineAtMs: Date.now() + 30_000,
      maxSerializedBytes: 64 * 1024,
      source: {},
    } as never;
    expect(registration?.externalSessions?.resolveSource(cancelledRequest)).toEqual(
      piExternalSessionsContribution.resolveSource(cancelledRequest),
    );
    expect(Object.keys(registration?.externalSessionObservation ?? {}).sort()).toEqual([
      'describeResource',
      'observeResource',
      'reconcileResource',
    ]);
    expect(registration?.externalSessionHooks).toBeUndefined();
    expect(registration?.externalSessionTakeover).toEqual({
      resolveLaunch: expect.any(Function),
    });
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture);
    if (!registration?.factory) throw new Error('Expected Pi Agent factory');
    const runtime = await registration.factory(context.factory);
    expect(runtime.sessions).toEqual({
      open: expect.any(Function),
      usageLimitRecovery: undefined,
    });
    expect(runtime.executionRuns).toBeUndefined();
    await activation.dispose();
  });

  it('executes a detached Run without manufacturing a Happier Session', async () => {
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture, 'pi-detached-run-1');
    const runtime = await createPiAgentRuntime(context.factory);

    expect(PLUGIN_MANIFEST.contributes.agents[0]?.capabilities.sessions.executionRunContext)
      .toEqual({ versions: [1] });
    const runFactory = (runtime.sessions?.open as AgentConversationOpener | undefined);
    expect(runFactory).toBeDefined();
    if (!runFactory) throw new Error('Expected Pi execution-run context v1');

    const opening = openFiniteAgentConversation(runFactory, {
      kind: 'create',
      runId: 'pi-detached-run-1',
      cwd: '/tmp/pi-workspace',
      profile: { pluginId: 'happier.agent.pi', localId: 'pi' },
      input: { text: 'Answer from a detached run.' },
      localInputId: 'pi-detached-input-1',
    }, context.executionRun);
    const promptIndex = await waitForWrittenType(capture, 'prompt');
    await ack(capture, promptIndex);
    const opened = await opening;
    const events: unknown[] = [];
    opened.watch((event) => events.push(event));

    await capture.listener?.({ type: 'turn_start', turnId: 'pi-provider-turn-1' });
    await capture.listener?.({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'Detached answer.' },
    });
    await capture.listener?.({
      type: 'turn_end', turnId: 'pi-provider-turn-1',
      message: { role: 'assistant', content: [{ type: 'text', text: 'Detached answer.' }] },
    });
    await capture.listener?.({ type: 'agent_end', turnId: 'pi-provider-turn-1' });

    await vi.waitFor(() => expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'checkpoint',
        runId: 'pi-detached-run-1',
        checkpointId: 'pi-detached-run-1-provider',
      }),
      expect.objectContaining({
        kind: 'output-delta',
        runId: 'pi-detached-run-1',
        channel: 'assistant',
        text: 'Detached answer.',
      }),
      expect.objectContaining({ kind: 'run-complete', runId: 'pi-detached-run-1' }),
    ])));
    expect(capture.specs[0]).not.toHaveProperty('launch.args', expect.arrayContaining([
      'pi-detached-run-1',
    ]));
    expect(events.every((event) => (
      typeof event !== 'object' || event === null || !('sessionId' in event)
    ))).toBe(true);
    await opened.dispose();
  });

  it('routes an exact Session cancellation request to Pi abort', async () => {
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture, 'pi-session-cancel');
    const runtime = await createPiRuntime(context.factory);
    const session = await runtime.sessions!.open({
      kind: 'create',
      sessionId: 'pi-session-cancel',
      cwd: '/tmp/pi-workspace',
    }, context.session);

    const sending = session.send({
      inputIds: ['pi-session-cancel-input'],
      input: { text: 'Run until cancelled.' },
      delivery: { kind: 'newTurn', turnId: 'pi-session-cancel-turn' },
    });
    const promptIndex = await waitForWrittenType(capture, 'prompt');
    await ack(capture, promptIndex);
    await expect(sending).resolves.toEqual({ status: 'admitted' });

    const cancelling = session.cancel!({
      turnId: 'pi-session-cancel-turn',
      reason: 'user',
    });
    // Input Pi still has waiting is taken back before the running work stops.
    await ack(capture, await waitForWrittenType(capture, 'clear_queue'));
    const abortIndex = await waitForWrittenType(capture, 'abort');
    await ack(capture, abortIndex);

    await expect(cancelling).resolves.toEqual({
      status: 'requested',
      turnId: 'pi-session-cancel-turn',
    });
    await session.dispose();
  });

  it('opens Pi through public services and compacts once with canonical events', async () => {
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture);
    const runtime = await createPiRuntime(context.factory);
    const session = await runtime.sessions!.open({
      kind: 'create',
      sessionId: 'pi-host-session-1',
      cwd: '/tmp/pi-workspace',
      launchEnvironment: { values: { HAPPIER_PI_THINKING_LEVEL: 'medium' }, unset: [] },
    }, context.session);
    expect(capture.specs).toEqual([expect.objectContaining({
      kind: 'jsonStream',
      launch: expect.objectContaining({
        executable: { kind: 'systemTool', id: 'pi-cli' },
        args: ['--extension', expect.stringMatching(/model-discovery\.mjs$/),
          '--extension', expect.stringMatching(/happier-pi-tools-bridge\.mjs$/),
          '--happier-tools-config', expect.stringMatching(/config\.json$/),
          '--mode', 'rpc', '--approve', '--thinking', 'medium'],
        env: expect.objectContaining({ NODE_ENV: 'production', DEBUG: '', CI: '1' }),
      }),
    })]);
    const events: unknown[] = [];
    const subscription = session.watch((event) => events.push(event));
    const compacted = session.compact!({
      compactionId: 'host-compact-1',
      trigger: 'manual',
      instructions: 'retain X',
    });
    await waitForWrittenCount(capture, 1);
    expect(capture.written[0]).toMatchObject({ type: 'compact', customInstructions: 'retain X' });
    await capture.listener?.({ type: 'compaction_start', reason: 'manual' });
    await capture.listener?.({
      type: 'compaction_end',
      reason: 'manual',
      result: { summary: 'kept', firstKeptEntryId: 'entry-1', tokensBefore: 100, estimatedTokensAfter: 30 },
    });
    await ack(capture, 0);
    await expect(compacted).resolves.toEqual({ status: 'admitted' });
    await capture.listener?.({ type: 'compaction_start', reason: 'threshold' });
    await capture.listener?.({
      type: 'compaction_end',
      reason: 'threshold',
      result: { summary: 'automatic', firstKeptEntryId: 'entry-2', tokensBefore: 90, estimatedTokensAfter: 25 },
    });
    expect(capture.written.filter((value) => (value as { type?: unknown }).type === 'compact')).toHaveLength(1);
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'context-compaction', compactionId: 'host-compact-1', phase: 'started' }),
      expect.objectContaining({ kind: 'context-compaction', compactionId: 'host-compact-1', phase: 'completed' }),
      expect.objectContaining({ kind: 'context-compaction', compactionId: expect.stringMatching(/^pi:/), trigger: 'threshold', phase: 'started' }),
      expect.objectContaining({ kind: 'context-compaction', compactionId: expect.stringMatching(/^pi:/), trigger: 'threshold', phase: 'completed' }),
    ]));
    subscription.dispose();
    await session.dispose();
  });

  // Pi answers `compact` only when the whole compaction is done; a slow model needs minutes for it.
  it.each(['Pi completes it', 'the Session ends'] as const)('waits for a slow compaction until %s', async (ending) => {
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture);
    const runtime = await createPiRuntime(context.factory);
    const session = await runtime.sessions!.open({
      kind: 'create', sessionId: 'pi-host-session-1', cwd: '/tmp/pi-workspace',
    }, context.session);
    const phases: string[] = [];
    session.watch((event) => { if (event.kind === 'context-compaction') phases.push(event.phase); });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const settled = vi.fn();
      const compacted = session.compact!({ compactionId: 'host-compact-slow', trigger: 'manual' });
      void compacted.then(settled);
      await vi.advanceTimersByTimeAsync(1);
      expect(capture.written[0]).toMatchObject({ type: 'compact' });
      await capture.listener?.({ type: 'compaction_start', reason: 'manual' });
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(settled).not.toHaveBeenCalled();
      expect(phases).toEqual(['started']);
      if (ending === 'Pi completes it') {
        await capture.listener?.({ type: 'compaction_end', reason: 'manual',
          result: { summary: 'kept', firstKeptEntryId: 'entry-1', tokensBefore: 100, estimatedTokensAfter: 30 } });
        await ack(capture, 0);
        await expect(compacted).resolves.toEqual({ status: 'admitted' });
        expect(phases).toEqual(['started', 'completed']);
      } else {
        await session.dispose();
        await expect(compacted).resolves.toMatchObject({ status: 'rejected' });
        expect(phases).toEqual(['started', 'cancelled']);
      }
    } finally {
      vi.useRealTimers();
      await session.dispose();
    }
  });

  it.each(['session', 'session_owned_run'] as const)('loads the owning Session native tool bridge for %s', async (opening) => {
    const root = await mkdtemp(join(tmpdir(), 'happier-pi-native-tools-'));
    try {
      const agentDir = join(root, 'agent');
      await mkdir(agentDir, { recursive: true });
      const capture: Capture = { specs: [], written: [] };
      const context = createContext(capture);
      const resolveNativeBridge = vi.fn(async () => ({
        v: 1 as const,
        sessionId: 'pi-host-session-1',
        directory: '/tmp/pi-workspace',
        systemPrompt: 'Use the registered Happier tools.',
        tools: [{
          name: 'action_spec_search',
          title: 'Search actions',
          description: 'Search the effective Action catalog.',
          inputSchema: {
            type: 'object' as const,
            properties: { query: { type: 'string' as const } },
            required: ['query'],
            additionalProperties: false,
          },
        }],
        launch: {
          executablePath: '/managed/happier',
          argsPrefix: ['tools', 'call', '--agent-bridge'],
        },
      }));
      const sessionContext = {
        ...context.session,
        session: {
          ...context.session.session,
          services: {
            ...context.session.session.services,
            happierTools: { resolveNativeBridge },
          },
        },
      } as unknown as AgentSessionRuntimeContext;
      const runtime = await createPiRuntime(context.factory);
      const request = {
        kind: 'create',
        sessionId: 'pi-host-session-1',
        cwd: '/tmp/pi-workspace',
        startupInstructions: {
          v: 1,
          id: 'happier.coding_agent',
          revision: 1,
          instructions: 'Use the registered Happier tools.',
        },
        launchEnvironment: {
          values: { PI_CODING_AGENT_DIR: agentDir, HAPPIER_SESSION_MCP_CONTEXT_FILE: '/runtime/session/.happier/session-mcp.json' },
          unset: [],
        },
      } as const;
      const session = opening === 'session'
        ? await runtime.sessions!.open(request, sessionContext)
        : await (async () => {
          const opened = openFiniteConversationFixture<AgentSessionRuntimeEvent>({
            request: {
              kind: 'create', runId: 'pi-child-run', cwd: request.cwd,
              profile: { pluginId: 'happier.execution-runs', localId: 'delegate' },
              input: { text: 'Use the owning Session tools.' },
            },
            open: async () => await runtime.sessions!.open(request, sessionContext),
          });
          const promptIndex = await waitForWrittenType(capture, 'prompt');
          await ack(capture, promptIndex);
          return await opened;
        })();

      expect(resolveNativeBridge).toHaveBeenCalledWith({
        systemPrompt: 'Use the registered Happier tools.',
      }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
      const spec = capture.specs[0] as Readonly<{ launch?: Readonly<{ args?: readonly string[]; env?: Readonly<Record<string, string>> }> }>;
      const args = spec.launch?.args ?? [];
      expect(spec.launch?.env).toHaveProperty('HAPPIER_SESSION_MCP_CONTEXT_FILE', '/runtime/session/.happier/session-mcp.json');
      const extensionPaths = args.filter((_arg, index) => args[index - 1] === '--extension');
      const configIndex = args.indexOf('--happier-tools-config');
      expect(configIndex).toBeGreaterThanOrEqual(0);
      expect(extensionPaths).toEqual(expect.arrayContaining([expect.stringContaining('happier-pi-tools-bridge.mjs')]));
      const configPath = args[configIndex + 1];
      expect(configPath).toBeTruthy();
      expect(JSON.parse(await readFile(configPath!, 'utf8'))).toMatchObject({
        sessionId: 'pi-host-session-1',
        systemPrompt: 'Use the registered Happier tools.',
        tools: [{ name: 'action_spec_search' }],
        launch: {
          executablePath: '/managed/happier',
          argsPrefix: ['tools', 'call', '--agent-bridge'],
        },
      });

      await session.dispose();
      if (opening === 'session_owned_run') {
        // Run disposal settles host terminal truth before provider cleanup.
        await vi.waitFor(async () => {
          await expect(readFile(configPath!, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
        });
      } else {
        await expect(readFile(configPath!, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('materializes public direct OpenAI and Anthropic purposes before spawning Pi', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-pi-public-direct-'));
    const agentDir = join(root, 'pi-agent-dir');
    await mkdir(join(agentDir, 'extensions'), { recursive: true });
    await writeFile(join(agentDir, 'auth.json'), `${JSON.stringify({
      openrouter: { type: 'api_key', key: 'pre-existing-provider-key' },
    }, null, 2)}\n`);
    await writeFile(
      join(agentDir, 'extensions', 'happier-pi-request-auth.js'),
      'stale request-auth asset\n',
    );
    const disposedPurposes: string[] = [];
    const connectedAccounts: ConnectedAccountsFixture = {
      getBinding: vi.fn(async (purpose: string) => (
        purpose === 'openai-api-key' || purpose === 'anthropic-api-key'
          ? {
              purpose,
              service: purpose === 'openai-api-key'
                ? { pluginId: 'happier.voice.openai', localId: 'openai' }
                : { pluginId: 'happier.agent.claude', localId: 'anthropic' },
              account: purpose === 'openai-api-key'
                ? {
                    service: { pluginId: 'happier.voice.openai', localId: 'openai' },
                    accountId: 'openai-account',
                  }
                : {
                    service: { pluginId: 'happier.agent.claude', localId: 'anthropic' },
                    accountId: 'anthropic-account',
                  },
              target: { kind: 'account' as const, displayName: purpose },
            }
          : null
      )),
      materialize: vi.fn(async (purpose: string) => ({
        kind: 'environment' as const,
        env: purpose === 'openai-api-key'
          ? { OPENAI_API_KEY: 'sk-openai-public' }
          : { ANTHROPIC_API_KEY: 'sk-anthropic-public' },
      })),
      requestSelection: vi.fn(),
      watch: vi.fn((purpose: string, listener: (event: { kind: 'resync'; authorityChanged: boolean }) => void) => {
        listener({ kind: 'resync', authorityChanged: true });
        return { dispose: () => { disposedPurposes.push(purpose); } };
      }),
    };
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture, 'pi-public-direct', connectedAccounts);
    const runtime = await createPiRuntime(context.factory);
    try {
      const session = await runtime.sessions!.open({
        kind: 'create',
        sessionId: 'pi-public-direct',
        cwd: '/tmp/pi-workspace',
        launchEnvironment: {
          values: {
            PI_CODING_AGENT_DIR: agentDir,
          },
          unset: ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY'],
        },
      }, context.session);

      expect(connectedAccounts.watch.mock.calls.map(([purpose]) => purpose)).toEqual(purposeIds);
      expect(connectedAccounts.getBinding.mock.calls).toEqual(purposeIds.map(purpose =>
        [purpose, { signal: expect.any(AbortSignal), observation: true }]));
      expect(connectedAccounts.materialize.mock.calls).toEqual([
        [
          'openai-api-key',
          { kind: 'environment', keys: ['OPENAI_API_KEY'] },
          {
            signal: expect.any(AbortSignal),
            expectedAccount: {
              service: { pluginId: 'happier.voice.openai', localId: 'openai' },
              accountId: 'openai-account',
            },
          },
        ],
        [
          'anthropic-api-key',
          { kind: 'environment', keys: ['ANTHROPIC_API_KEY'] },
          {
            signal: expect.any(AbortSignal),
            expectedAccount: {
              service: { pluginId: 'happier.agent.claude', localId: 'anthropic' },
              accountId: 'anthropic-account',
            },
          },
        ],
      ]);
      expect(capture.specs[0]).toMatchObject({
        launch: {
          env: {
            PI_CODING_AGENT_DIR: agentDir,
            OPENAI_API_KEY: 'sk-openai-public',
            ANTHROPIC_API_KEY: 'sk-anthropic-public',
            NODE_ENV: 'production',
            DEBUG: '',
            CI: '1',
          },
          unsetEnvKeys: [
            ...PI_DIRECT_AUTH_ENV_KEYS.filter(key => key !== 'OPENAI_API_KEY' && key !== 'ANTHROPIC_API_KEY'),
            PI_CONNECTED_ACCOUNT_MODEL_ENV,
            PI_REQUEST_AUTH_CAPABILITY_PATH_ENV,
            PI_REQUEST_AUTH_PRODUCER_VERSION_ENV,
          ],
        },
      });
      await expect(readFile(join(agentDir, 'auth.json'), 'utf8')).resolves.toBe(
        `${JSON.stringify({
          openai: { type: 'api_key', key: 'sk-openai-public' },
          anthropic: { type: 'api_key', key: 'sk-anthropic-public' },
        }, null, 2)}\n`,
      );
      const { ModelRuntime } = await import('pi-coding-agent-0821');
      const modelRuntime = await ModelRuntime.create({
        authPath: join(agentDir, 'auth.json'),
        modelsPath: null,
        allowModelNetwork: false,
      });
      await expect(modelRuntime.getAuth('openai', {
        env: { OPENAI_API_KEY: 'lower-precedence-ambient-key' },
      })).resolves.toMatchObject({
        auth: { apiKey: 'sk-openai-public' },
        source: 'stored credential',
      });
      await expect(readFile(
        join(agentDir, 'extensions', 'happier-pi-request-auth.js'),
        'utf8',
      )).rejects.toMatchObject({ code: 'ENOENT' });
      await session.dispose();
      expect(disposedPurposes.sort()).toEqual([...purposeIds].sort());
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('does not spawn Pi after a qualified account invalidates after direct materialization', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-pi-invalidated-before-open-'));
    const agentDir = join(root, 'pi-agent-dir');
    await mkdir(agentDir, { recursive: true });
    await writeFile(join(agentDir, 'auth.json'), '{}\n');
    const account = {
      service: { pluginId: 'happier.voice.openai', localId: 'openai' },
      accountId: 'openai-account',
    } as const;
    const listeners = new Map<string, (event: { kind: 'resync'; authorityChanged: boolean }) => void | Promise<void>>();
    const connectedAccounts: ConnectedAccountsFixture = {
      getBinding: vi.fn(async (purpose: string) => purpose === 'openai-api-key'
        ? {
            purpose,
            service: account.service,
            account,
            target: { kind: 'account' as const, displayName: 'OpenAI' },
          }
        : null),
      materialize: vi.fn(async () => {
        await listeners.get('openai-api-key')?.({ kind: 'resync', authorityChanged: true });
        return { kind: 'environment' as const, env: { OPENAI_API_KEY: 'sk-openai-public' } };
      }),
      requestSelection: vi.fn(),
      watch: vi.fn((purpose: string, listener: (event: { kind: 'resync'; authorityChanged: boolean }) => void) => {
        listeners.set(purpose, listener);
        listener({ kind: 'resync', authorityChanged: true });
        return { dispose() {} };
      }),
    };
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture, 'pi-invalidated-before-open', connectedAccounts);
    const runtime = await createPiRuntime(context.factory);
    try {
      await expect(runtime.sessions!.open({
        kind: 'create',
        sessionId: 'pi-invalidated-before-open',
        cwd: '/tmp/pi-workspace',
        launchEnvironment: { values: { PI_CODING_AGENT_DIR: agentDir }, unset: [] },
      }, context.session)).rejects.toMatchObject({
        code: 'credential_unavailable',
        details: { failureCause: { phase: 'authentication', code: 'credential_unavailable' } },
      });
      expect(connectedAccounts.materialize).toHaveBeenCalledWith(
        'openai-api-key',
        { kind: 'environment', keys: ['OPENAI_API_KEY'] },
        expect.objectContaining({ expectedAccount: account }),
      );
      expect(capture.specs).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('fails malformed public materialization before spawning Pi', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-pi-public-malformed-'));
    const agentDir = join(root, 'pi-agent-dir');
    await mkdir(agentDir, { recursive: true });
    await writeFile(join(agentDir, 'auth.json'), '{}\n');
    const disposedPurposes: string[] = [];
    const connectedAccounts: ConnectedAccountsFixture = {
      getBinding: vi.fn(async (purpose: string) => purpose === 'openai-api-key'
        ? {
            purpose,
            service: { pluginId: 'happier.voice.openai', localId: 'openai' },
            target: { kind: 'account' as const, displayName: 'OpenAI' },
          }
        : null),
      materialize: vi.fn(async () => ({ kind: 'environment' as const, env: { UNEXPECTED: 'secret' } })),
      requestSelection: vi.fn(),
      watch: vi.fn((purpose: string, listener: (event: { kind: 'resync'; authorityChanged: boolean }) => void) => {
        listener({ kind: 'resync', authorityChanged: true });
        return { dispose: () => { disposedPurposes.push(purpose); } };
      }),
    };
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture, 'pi-public-malformed', connectedAccounts);
    const runtime = await createPiRuntime(context.factory);
    try {
      await expect(runtime.sessions!.open({
        kind: 'create',
        sessionId: 'pi-public-malformed',
        cwd: '/tmp/pi-workspace',
        launchEnvironment: {
          values: {
            PI_CODING_AGENT_DIR: agentDir,
            [PI_REQUEST_AUTH_CAPABILITY_PATH_ENV]: join(root, 'request-auth.json'),
          },
          unset: [],
        },
      }, context.session)).rejects.toBeInstanceOf(Error);
      expect(capture.specs).toEqual([]);
      await expect(readFile(join(agentDir, 'auth.json'), 'utf8')).resolves.toBe('{}\n');
      expect(disposedPurposes.sort()).toEqual([...purposeIds].sort());
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects an unexpected public purpose binding before materialization or spawn', async () => {
    const connectedAccounts: ConnectedAccountsFixture = {
      getBinding: vi.fn(async (purpose: string) => purpose === 'openai-api-key'
        ? {
            purpose,
            service: { pluginId: 'happier.agent.claude', localId: 'anthropic' },
            target: { kind: 'account' as const, displayName: 'Wrong service' },
          }
        : null),
      materialize: vi.fn(),
      requestSelection: vi.fn(),
      watch: vi.fn((_purpose: string, listener: (event: { kind: 'resync'; authorityChanged: boolean }) => void) => {
        listener({ kind: 'resync', authorityChanged: true });
        return { dispose() {} };
      }),
    };
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture, 'pi-public-wrong-service', connectedAccounts);
    const runtime = await createPiRuntime(context.factory);

    await expect(runtime.sessions!.open({
      kind: 'create',
      sessionId: 'pi-public-wrong-service',
      cwd: '/tmp/pi-workspace',
    }, context.session)).rejects.toThrow(/unexpected Connected Account service/u);
    expect(connectedAccounts.materialize).not.toHaveBeenCalled();
    expect(capture.specs).toEqual([]);
  });

  it('converts a Claude setup token to bounded direct Anthropic auth while preserving Codex request auth', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-pi-public-setup-token-'));
    const agentDir = join(root, 'pi-agent-dir');
    await mkdir(agentDir, { recursive: true });
    await writeFile(join(agentDir, 'auth.json'), `${JSON.stringify({
      anthropic: { type: 'api_key', key: 'stale-anthropic-secret' },
      openrouter: { type: 'api_key', key: 'stale-openrouter-secret' },
    }, null, 2)}\n`);
    const connectedAccounts: ConnectedAccountsFixture = {
      getBinding: vi.fn(async (purpose: string) => {
        if (purpose === 'anthropic-model-request') {
          return {
            purpose,
            service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' },
            account: {
              service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' },
              accountId: 'claude-subscription-account',
            },
            target: { kind: 'account' as const, displayName: 'Claude setup token' },
          };
        }
        if (purpose === 'openai-codex-model-request') {
          return {
            purpose,
            service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' },
            target: { kind: 'account' as const, displayName: 'Codex OAuth' },
          };
        }
        return null;
      }),
      materialize: vi.fn(async () => ({
        kind: 'environment' as const,
        env: { CLAUDE_CODE_OAUTH_TOKEN: 'claude-setup-token-public' },
      })),
      requestSelection: vi.fn(),
      watch: vi.fn((_purpose: string, listener: (event: { kind: 'resync'; authorityChanged: boolean }) => void) => {
        listener({ kind: 'resync', authorityChanged: true });
        return { dispose() {} };
      }),
    };
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture, 'pi-public-setup-token', connectedAccounts);
    const runtime = await createPiRuntime(context.factory);
    try {
      const session = await runtime.sessions!.open({
        kind: 'create',
        sessionId: 'pi-public-setup-token',
        cwd: '/tmp/pi-workspace',
        configuration: {
          mode: { value: null, updatedAtMs: 0 },
          model: { value: 'openai-codex/gpt-6-luna', updatedAtMs: 1, selectionSource: 'explicit' },
          permissionIntent: { value: 'read-only', updatedAtMs: 0 },
          options: {},
        },
        launchEnvironment: {
          values: {
            PI_CODING_AGENT_DIR: agentDir,
            [PI_REQUEST_AUTH_CAPABILITY_PATH_ENV]: join(root, 'request-auth.json'),
            ANTHROPIC_API_KEY: 'ambient-anthropic-sentinel',
            OPENROUTER_API_KEY: 'ambient-openrouter-sentinel',
          },
          unset: ['ANTHROPIC_API_KEY'],
        },
      }, context.session);

      expect(connectedAccounts.materialize).toHaveBeenCalledExactlyOnceWith(
        'anthropic-model-request',
        { kind: 'environment', keys: ['CLAUDE_CODE_OAUTH_TOKEN'] },
        {
          signal: expect.any(AbortSignal),
          expectedAccount: {
            service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' },
            accountId: 'claude-subscription-account',
          },
        },
      );
      expect(capture.specs[0]).toMatchObject({
        launch: {
          env: expect.objectContaining({ ANTHROPIC_API_KEY: 'claude-setup-token-public' }),
        },
      });
      expect(capture.specs[0]?.launch.unsetEnvKeys).toEqual(expect.arrayContaining([
        'OPENAI_API_KEY',
        'GEMINI_API_KEY',
        'OPENROUTER_API_KEY',
        'KIMI_API_KEY',
      ]));
      expect(capture.specs[0]?.launch.unsetEnvKeys).not.toContain('ANTHROPIC_API_KEY');
      expect(JSON.stringify(capture.specs[0])).not.toContain('CLAUDE_CODE_OAUTH_TOKEN');
      expect(JSON.stringify(capture.specs[0])).not.toContain('ambient-anthropic-sentinel');
      expect(JSON.stringify(capture.specs[0])).not.toContain('ambient-openrouter-sentinel');
      expect(JSON.stringify(capture.specs[0])).not.toContain('stale-anthropic-secret');
      expect(JSON.stringify(capture.specs[0])).not.toContain('stale-openrouter-secret');
      await expect(readFile(join(agentDir, 'auth.json'), 'utf8')).resolves.toBe(
        `${JSON.stringify({
          anthropic: { type: 'api_key', key: 'claude-setup-token-public' },
        }, null, 2)}\n`,
      );
      const requestAuthSource = await readFile(
        join(agentDir, 'extensions', 'happier-pi-request-auth.js'),
        'utf8',
      );
      expect(requestAuthSource).toContain('openai-codex-model-request');
      expect(requestAuthSource).not.toContain('anthropic-model-request');
      await session.dispose();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('clears stale direct auth and ambient keys for a request-auth-only launch', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-pi-request-auth-only-'));
    const agentDir = join(root, 'pi-agent-dir');
    await mkdir(agentDir, { recursive: true });
    await writeFile(join(agentDir, 'auth.json'), `${JSON.stringify({
      openai: { type: 'api_key', key: 'stale-openai-sentinel' },
      anthropic: { type: 'api_key', key: 'stale-anthropic-sentinel' },
    }, null, 2)}\n`);
    const account = {
      service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' },
      accountId: 'codex-request-auth-account',
    } as const;
    const connectedAccounts: ConnectedAccountsFixture = {
      getBinding: vi.fn(async (purpose: string) => purpose === 'openai-codex-model-request'
        ? {
            purpose,
            service: account.service,
            account,
            target: { kind: 'account' as const, displayName: 'Codex OAuth' },
          }
        : null),
      materialize: vi.fn(),
      requestSelection: vi.fn(),
      watch: vi.fn((_purpose: string, listener: (event: { kind: 'resync'; authorityChanged: boolean }) => void) => {
        listener({ kind: 'resync', authorityChanged: true });
        return { dispose() {} };
      }),
    };
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture, 'pi-request-auth-only', connectedAccounts);
    const runtime = await createPiRuntime(context.factory);
    try {
      const session = await runtime.sessions!.open({
        kind: 'create',
        sessionId: 'pi-request-auth-only',
        cwd: '/tmp/pi-workspace',
        configuration: {
          mode: { value: null, updatedAtMs: 0 },
          model: { value: 'openai-codex/gpt-6-luna', updatedAtMs: 1, selectionSource: 'explicit' },
          permissionIntent: { value: 'read-only', updatedAtMs: 0 },
          options: {},
        },
        launchEnvironment: {
          values: {
            PI_CODING_AGENT_DIR: agentDir,
            [PI_REQUEST_AUTH_CAPABILITY_PATH_ENV]: join(root, 'request-auth.json'),
            OPENAI_API_KEY: 'ambient-openai-sentinel',
            ANTHROPIC_API_KEY: 'ambient-anthropic-sentinel',
          },
          unset: [],
        },
      }, context.session);

      expect(connectedAccounts.materialize).not.toHaveBeenCalled();
      expect(capture.specs[0]?.launch.unsetEnvKeys).toEqual(expect.arrayContaining([
        'OPENAI_API_KEY',
        'ANTHROPIC_API_KEY',
        'GEMINI_API_KEY',
        'OPENROUTER_API_KEY',
        'KIMI_API_KEY',
      ]));
      const projected = JSON.stringify(capture.specs[0]);
      expect(projected).not.toContain('ambient-openai-sentinel');
      expect(projected).not.toContain('ambient-anthropic-sentinel');
      await expect(readFile(join(agentDir, 'auth.json'), 'utf8')).resolves.toBe('{}\n');
      const requestAuthSource = await readFile(
        join(agentDir, 'extensions', 'happier-pi-request-auth.js'),
        'utf8',
      );
      expect(requestAuthSource).toContain('openai-codex-model-request');
      expect(requestAuthSource).not.toContain('anthropic-model-request');
      await session.dispose();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps Claude OAuth on request auth when materialization explicitly requires it beside direct OpenAI', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-pi-public-mixed-'));
    const agentDir = join(root, 'pi-agent-dir');
    await mkdir(agentDir, { recursive: true });
    await writeFile(join(agentDir, 'auth.json'), '{}\n');
    const connectedAccounts: ConnectedAccountsFixture = {
      getBinding: vi.fn(async (purpose: string) => {
        if (purpose === 'anthropic-model-request') {
          return {
            purpose,
            service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' },
            account: {
              service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' },
              accountId: 'claude-oauth-account',
            },
            target: { kind: 'account' as const, displayName: 'Claude OAuth' },
          };
        }
        if (purpose === 'openai-api-key') {
          return {
            purpose,
            service: { pluginId: 'happier.voice.openai', localId: 'openai' },
            account: {
              service: { pluginId: 'happier.voice.openai', localId: 'openai' },
              accountId: 'openai-api-key-account',
            },
            target: { kind: 'account' as const, displayName: 'OpenAI API key' },
          };
        }
        return null;
      }),
      materialize: vi.fn(async (purpose: string) => {
        if (purpose === 'anthropic-model-request') {
          throw new PluginError({
            code: 'plugin_connected_account_claude_subscription_oauth_request_auth_required',
          });
        }
        return {
          kind: 'environment' as const,
          env: { OPENAI_API_KEY: 'sk-openai-mixed' },
        };
      }),
      requestSelection: vi.fn(),
      watch: vi.fn((_purpose: string, listener: (event: { kind: 'resync'; authorityChanged: boolean }) => void) => {
        listener({ kind: 'resync', authorityChanged: true });
        return { dispose() {} };
      }),
    };
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture, 'pi-public-mixed', connectedAccounts);
    const runtime = await createPiRuntime(context.factory);
    try {
      const session = await runtime.sessions!.open({
        kind: 'create',
        sessionId: 'pi-public-mixed',
        cwd: '/tmp/pi-workspace',
        launchEnvironment: {
          values: {
            PI_CODING_AGENT_DIR: agentDir,
            [PI_REQUEST_AUTH_CAPABILITY_PATH_ENV]: join(root, 'request-auth.json'),
          },
          unset: ['OPENAI_API_KEY'],
        },
      }, context.session);

      expect(connectedAccounts.materialize.mock.calls).toEqual([
        [
          'anthropic-model-request',
          { kind: 'environment', keys: ['CLAUDE_CODE_OAUTH_TOKEN'] },
          {
            signal: expect.any(AbortSignal),
            expectedAccount: {
              service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' },
              accountId: 'claude-oauth-account',
            },
          },
        ],
        [
          'openai-api-key',
          { kind: 'environment', keys: ['OPENAI_API_KEY'] },
          {
            signal: expect.any(AbortSignal),
            expectedAccount: {
              service: { pluginId: 'happier.voice.openai', localId: 'openai' },
              accountId: 'openai-api-key-account',
            },
          },
        ],
      ]);
      expect(capture.specs[0]).toMatchObject({
        launch: {
          env: expect.objectContaining({ OPENAI_API_KEY: 'sk-openai-mixed' }),
          unsetEnvKeys: expect.arrayContaining([
            'ANTHROPIC_API_KEY',
            'OPENROUTER_API_KEY',
            'GEMINI_API_KEY',
            'KIMI_API_KEY',
          ]),
        },
      });
      await expect(readFile(join(agentDir, 'auth.json'), 'utf8')).resolves.toBe(
        `${JSON.stringify({ openai: { type: 'api_key', key: 'sk-openai-mixed' } }, null, 2)}\n`,
      );
      const requestAuthSource = await readFile(
        join(agentDir, 'extensions', 'happier-pi-request-auth.js'),
        'utf8',
      );
      expect(requestAuthSource).toContain('anthropic-model-request');
      await session.dispose();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('does not reinterpret an unselected Claude materialization refusal as request auth', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-pi-public-unselected-claude-refusal-'));
    const agentDir = join(root, 'pi-agent-dir');
    await mkdir(agentDir, { recursive: true });
    const connectedAccounts: ConnectedAccountsFixture = {
      getBinding: vi.fn(async (purpose: string) => purpose === 'anthropic-model-request'
        ? {
            purpose,
            service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' },
            account: {
              service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' },
              accountId: 'claude-unselected-refusal-account',
            },
            target: { kind: 'account' as const, displayName: 'Claude account' },
          }
        : null),
      materialize: vi.fn(async () => {
        throw new PluginError({
          code: 'plugin_connected_account_claude_subscription_environment_request_unsupported',
        });
      }),
      requestSelection: vi.fn(),
      watch: vi.fn((_purpose: string, listener: (event: { kind: 'resync'; authorityChanged: boolean }) => void) => {
        listener({ kind: 'resync', authorityChanged: true });
        return { dispose() {} };
      }),
    };
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture, 'pi-public-unselected-claude-refusal', connectedAccounts);
    const runtime = await createPiRuntime(context.factory);
    try {
      await expect(runtime.sessions!.open({
        kind: 'create',
        sessionId: 'pi-public-unselected-claude-refusal',
        cwd: '/tmp/pi-workspace',
        launchEnvironment: {
          values: { PI_CODING_AGENT_DIR: agentDir },
          unset: [],
        },
      }, context.session)).rejects.toMatchObject({
        code: 'plugin_connected_account_claude_subscription_environment_request_unsupported',
      });
      expect(connectedAccounts.materialize).toHaveBeenCalledExactlyOnceWith(
        'anthropic-model-request',
        { kind: 'environment', keys: ['CLAUDE_CODE_OAUTH_TOKEN'] },
        {
          signal: expect.any(AbortSignal),
          expectedAccount: {
            service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' },
            accountId: 'claude-unselected-refusal-account',
          },
        },
      );
      expect(capture.specs).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('preserves native launch behavior when every public Connected Account purpose is unbound', async () => {
    const capture: Capture = { specs: [], written: [] };
    const connectedAccounts = disconnectedConnectedAccounts();
    const context = createContext(capture, 'pi-public-unbound', connectedAccounts);
    const runtime = await createPiRuntime(context.factory);
    const session = await runtime.sessions!.open({
      kind: 'create',
      sessionId: 'pi-public-unbound',
      cwd: '/tmp/pi-workspace',
      launchEnvironment: {
        values: { OPENAI_API_KEY: 'native-openai-key' },
        unset: ['ANTHROPIC_API_KEY'],
      },
    }, context.session);

    expect(connectedAccounts.getBinding).toHaveBeenCalledTimes(purposeIds.length);
    expect(connectedAccounts.materialize).not.toHaveBeenCalled();
    expect(capture.specs[0]).toMatchObject({
      launch: {
        env: expect.objectContaining({ OPENAI_API_KEY: 'native-openai-key' }),
        unsetEnvKeys: ['ANTHROPIC_API_KEY'],
      },
    });
    await session.dispose();
  });

  it('keeps Session authority observations and the admitted Pi runtime until explicit disposal', async () => {
    const listeners = new Map<string, (event: { kind: 'resync'; authorityChanged: boolean }) => void>();
    const disposedPurposes: string[] = [];
    const connectedAccounts: ConnectedAccountsFixture = {
      getBinding: vi.fn(async () => null),
      materialize: vi.fn(),
      requestSelection: vi.fn(),
      watch: vi.fn((purpose: string, listener: (event: { kind: 'resync'; authorityChanged: boolean }) => void) => {
        listeners.set(purpose, listener);
        listener({ kind: 'resync', authorityChanged: true });
        return { dispose: () => { disposedPurposes.push(purpose); } };
      }),
    };
    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture, 'pi-public-resync', connectedAccounts);
    const runtime = await createPiRuntime(context.factory);
    const session = await runtime.sessions!.open({
      kind: 'create',
      sessionId: 'pi-public-resync',
      cwd: '/tmp/pi-workspace',
    }, context.session);

    expect(disposedPurposes).toEqual([]);
    listeners.get('openai-api-key')?.({ kind: 'resync', authorityChanged: true });
    expect(capture.disposeCount ?? 0).toBe(0);
    await session.dispose();
    expect(capture.disposeCount).toBe(1);
    expect(disposedPurposes.sort()).toEqual([...purposeIds].sort());
  });

  describe('happier pi --continue', () => {
    async function withPiFolders(run: (folders: Readonly<{
      cwd: string;
      agentDir: string;
      flatDir: string;
      write(dir: string, id: string, hour: number, cwd?: string): Promise<string>;
      start(agentArgs: readonly string[], options?: Readonly<{ resume?: string; environment?: NodeJS.ProcessEnv }>): Promise<unknown>;
    }>) => Promise<void>): Promise<void> {
      const root = await realpath(await mkdtemp(join(tmpdir(), 'happier-pi-continue-')));
      const activation = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: { activate } });
      try {
        const cwd = join(root, 'work');
        const agentDir = join(root, 'agent');
        await mkdir(cwd);
        const buildSessionOptions = activation.registration('agents', 'pi')!.cliSessionCommand!.buildSessionOptions!;
        await run({
          cwd, agentDir, flatDir: join(root, 'sessions with spaces'),
          async write(dir, id, hour, sessionCwd = cwd) {
            const timestamp = `2026-01-01T${String(hour).padStart(2, '0')}:00:00.000Z`;
            await mkdir(dir, { recursive: true });
            const file = join(dir, `${timestamp.replace(/[:.]/g, '-')}_${id}.jsonl`);
            await writeFile(file,
              `${JSON.stringify({ type: 'session', version: 3, id, timestamp, cwd: sessionCwd })}\n`);
            const time = new Date(timestamp);
            await utimes(file, time, time);
            return file;
          },
          async start(agentArgs, options = {}) {
            const result = await buildSessionOptions({
              isExplicitCliSubcommand: true,
              parsed: { agentArgs, directory: cwd, ...(options.resume ? { resume: options.resume } : {}) },
              settings: {}, pluginSettings: {},
              environment: { HOME: root, PI_CODING_AGENT_DIR: agentDir, ...options.environment },
              startOrigin: 'terminal',
            });
            if (!result.ok) throw new Error(result.errorMessage);
            const { resume, startNotice } = result.options;
            return { resume, startNotice };
          },
        });
      } finally {
        await activation.dispose();
        await rm(root, { recursive: true, force: true });
      }
    }
    const folderOf = (agentDir: string, cwd: string) =>
      join(agentDir, 'sessions', `--${cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`);
    const NORMAL_START = { resume: undefined, startNotice: undefined };

    it.each(['--continue', '-c'])('opens the newest conversation of the folder with %s', async (flag) => {
      await withPiFolders(async ({ cwd, agentDir, write, start }) => {
        await write(folderOf(agentDir, cwd), 'older', 8);
        await write(folderOf(agentDir, cwd), 'newest_here', 10);
        await write(folderOf(agentDir, `${cwd}-other`), 'newest-elsewhere', 12, `${cwd}-other`);
        await expect(start([flag])).resolves.toEqual({ resume: 'newest_here', startNotice: undefined });
        await expect(start([])).resolves.toEqual(NORMAL_START);
        await expect(start([flag], { resume: 'older' })).resolves.toEqual(NORMAL_START);
      });
    });

    it('names the folder it checked when there is no conversation', async () => {
      await withPiFolders(async ({ cwd, agentDir, start }) => {
        await expect(start(['--continue'])).resolves.toEqual({
          resume: undefined,
          startNotice: `No previous Pi session in ${folderOf(agentDir, cwd)}; starting a new one.`,
        });
      });
    });

    it('takes only this folder\'s conversations from a session directory all folders share', async () => {
      await withPiFolders(async ({ cwd, agentDir, flatDir, write, start }) => {
        await write(folderOf(agentDir, cwd), 'default-store', 14);
        await write(flatDir, 'here', 8);
        await write(flatDir, 'elsewhere', 12, `${cwd}-other`);
        await expect(start(['--continue'], { environment: { PI_CODING_AGENT_SESSION_DIR: flatDir } }))
          .resolves.toEqual({ resume: 'here', startNotice: undefined });
      });
    });

    it.each(['environment', 'settings'] as const)('opens a percent-encoded session directory from %s', async (source) => {
      await withPiFolders(async ({ cwd, flatDir, write, start }) => {
        await write(flatDir, 'here', 8);
        const url = pathToFileURL(flatDir).href;
        const environment: NodeJS.ProcessEnv = { PI_CODING_AGENT_SESSION_DIR: url };
        if (source === 'settings') {
          await mkdir(join(cwd, '.pi'));
          await writeFile(join(cwd, '.pi', 'settings.json'), JSON.stringify({ sessionDir: url }));
          environment.PI_CODING_AGENT_DIR = undefined;
          delete environment.PI_CODING_AGENT_SESSION_DIR;
        }
        await expect(start(['--continue'], { environment })).resolves.toEqual({ resume: 'here', startNotice: undefined });
      });
    });

    it('continues a restored conversation whose file is newer than its records', async () => {
      await withPiFolders(async ({ flatDir, write, start }) => {
        const restored = await write(flatDir, 'restored_older', 8);
        await write(flatDir, 'newer_records', 10);
        const restoredAt = new Date('2026-01-02T00:00:00Z');
        await utimes(restored, restoredAt, restoredAt);
        await expect(start(['--continue'], { environment: { PI_CODING_AGENT_SESSION_DIR: flatDir } }))
          .resolves.toEqual({ resume: 'restored_older', startNotice: undefined });
      });
    });

    it('keeps native directory order when session files have equal modification times', async () => {
      await withPiFolders(async ({ flatDir, write, start }) => {
        const left = await write(flatDir, 'left', 8);
        const right = await write(flatDir, 'right', 8);
        const [first, second] = await readdir(flatDir);
        const laterRecord = { type: 'message', timestamp: '2026-01-02T00:00:00Z' };
        const secondPath = join(flatDir, second!);
        await writeFile(secondPath, `${await readFile(secondPath, 'utf8')}${JSON.stringify(laterRecord)}\n`);
        const sameTime = new Date('2026-01-03T00:00:00Z');
        await utimes(left, sameTime, sameTime);
        await utimes(right, sameTime, sameTime);
        await expect(start(['--continue'], { environment: { PI_CODING_AGENT_SESSION_DIR: flatDir } }))
          .resolves.toEqual({ resume: first === '2026-01-01T08-00-00-000Z_left.jsonl' ? 'left' : 'right', startNotice: undefined });
      });
    });
  });

  it('projects only Pi-declared launch environment values and explicit unsets into the native process', async () => {
    const activation = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: { activate } });
    let preferences: Readonly<Record<string, unknown>>;
    try {
      const buildSessionOptions = activation.registration('agents', 'pi')?.cliSessionCommand?.buildSessionOptions;
      expect(buildSessionOptions).toBeTypeOf('function');
      const result = await buildSessionOptions?.({
        isExplicitCliSubcommand: true,
        parsed: { agentArgs: [] },
        settings: {},
        pluginSettings: {},
        environment: {
        OPENAI_API_KEY: 'fixture-openai-key',
        ANTHROPIC_API_KEY: undefined,
        PI_CODING_AGENT_DIR: '/isolated/pi-agent-dir',
        HOME: '/isolated/home',
        XDG_CONFIG_HOME: '/isolated/xdg',
        USERPROFILE: 'C:\\isolated\\home',
        HAPPIER_PI_THINKING_LEVEL: 'medium',
        UNRELATED_SECRET: 'must-not-reach-pi',
        },
        startOrigin: 'daemon',
      });
      expect(result).toEqual({
        ok: true,
        options: {
          environmentVariables: {
            HAPPIER_PI_THINKING_LEVEL: 'medium',
            OPENAI_API_KEY: 'fixture-openai-key',
            HOME: '/isolated/home',
            XDG_CONFIG_HOME: '/isolated/xdg',
            USERPROFILE: 'C:\\isolated\\home',
            PI_CODING_AGENT_DIR: '/isolated/pi-agent-dir',
          },
          unsetEnvironmentVariables: ['ANTHROPIC_API_KEY'],
        },
      });
      if (!result || !result.ok) throw new Error('Expected Pi CLI Session options');
      preferences = result.options;
    } finally {
      await activation.dispose();
    }

    const capture: Capture = { specs: [], written: [] };
    const context = createContext(capture);
    const runtime = await createPiRuntime(context.factory);
    const session = await runtime.sessions!.open({
      kind: 'create',
      sessionId: 'pi-host-session-environment',
      cwd: '/tmp/pi-workspace',
      launchEnvironment: {
        values: preferences.environmentVariables as Readonly<Record<string, string>>,
        unset: preferences.unsetEnvironmentVariables as readonly string[],
      },
    }, context.session);

    expect(capture.specs).toEqual([expect.objectContaining({
      launch: expect.objectContaining({
        env: {
          HAPPIER_PI_THINKING_LEVEL: 'medium',
          OPENAI_API_KEY: 'fixture-openai-key',
          HOME: '/isolated/home',
          XDG_CONFIG_HOME: '/isolated/xdg',
          USERPROFILE: 'C:\\isolated\\home',
          PI_CODING_AGENT_DIR: '/isolated/pi-agent-dir',
          NODE_ENV: 'production',
          DEBUG: '',
          CI: '1',
        },
        unsetEnvKeys: ['ANTHROPIC_API_KEY'],
      }),
    })]);
    expect(JSON.stringify(capture.specs)).not.toContain('UNRELATED_SECRET');
    expect(JSON.stringify(capture.specs)).not.toContain('must-not-reach-pi');
    await session.dispose();
  });
});
