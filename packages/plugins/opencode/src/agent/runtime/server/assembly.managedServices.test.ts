import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHappierMcpToolNamingResolver } from '../../../../../../../apps/cli/src/mcp/runtime/projectMcpToolNames';
import { join } from 'node:path';

import { buildOpenCodeSessionMcpProjection, readOpenCodeMcpToolNameBudget } from './mcpRegistration.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderConnectionIdSchema } from '@happier-dev/protocol';
import type { AgentExecutionRunConversationEventV1, AgentExecutionRunRuntimeContextV1, AgentSessionModelsSnapshot, AgentSessionModelsSource, AgentSessionRuntimeEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import type { AgentSessionModesSnapshot, AgentSessionModesSource } from '@happier-dev/plugin-sdk/agents/runtime';
import type { ManagedServiceSnapshot } from '@happier-dev/plugin-sdk/managed-services';

import { createOpenCodeServerRuntimeAssembly } from './assembly.js';
import { openOpenCodeServerConversation } from './nativeConversation.js';
import { readOpenCodeSessionRuntimeHandleFromMetadata } from '../../identity/runtimeDescriptor.js';
import { createOpenCodeAgentRuntime } from '../nativeRuntime.js';
import { readOpenCodeServerEndpoint } from './endpoint.js';
import type { OpenCodeRuntimeContext } from './runtimeContext.js';
import {
  OPEN_CODE_REQUEST_AUTH_CAPABILITY_PATH_ENV,
} from '../../auth/services/requestAuth/env.js';
import {
  resolveOpenCodeConnectedConfigHomeDir,
  resolveOpenCodeRequestAuthV2PluginDir,
  resolveOpenCodeRequestAuthV2PluginSourcePath,
} from '../../auth/services/requestAuth/index.js';
import { materializeOpenCodeAuthEnvironment } from '../../auth/services/materialize.js';
import { OPEN_CODE_REQUEST_AUTH_CODEX_BASE_URL } from '../../auth/services/requestAuth/source.js';

import { createContextFixture, managedServiceHandle } from './assembly.managedServices.testkit.js';
import { OPENCODE_PROVIDER_BINDING_ADAPTER_V1 } from '../../providerBinding/adapter.js';
import { CLIPROXYAPI_PROVIDER_CONTRIBUTION } from '../../../../../cliproxyapi/src/provider/contribution.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OpenCode server managed-service assembly', () => {
  it.each([
    { name: 'delivers a completed first prompt when OpenCode exits during native input identity publication', exitBeforeReceipt: false },
    { name: 'keeps custody unknown when OpenCode exits after dispatch but before native receipt', exitBeforeReceipt: true },
  ])('$name', async ({ exitBeforeReceipt }) => {
    const nativeSessionId = 'ses-first-prompt';
    const nativeUserId = 'msg-first-input';
    const prompt = 'Reply with the first answer';
    const reply = 'First answer';
    const inputs: unknown[] = [];
    let inventory: unknown[] = [];
    const server = createServer(async (request, response) => {
      const path = new URL(request.url ?? '/', 'http://localhost').pathname;
      const json = (body: unknown) => response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (path === '/event' || path === '/global/event') {
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.write('data: {"type":"server.connected","properties":{}}\n\n');
      } else if (path === '/global/health') {
        json({ healthy: true, version: '1.19.0' });
      } else if (path === '/session' || path === `/session/${nativeSessionId}`) {
        json({ id: nativeSessionId, directory: '/repo' });
      } else if (path === `/session/${nativeSessionId}/message` && request.method === 'POST') {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(chunk);
        const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        inputs.push(input.parts);
        const now = Date.now();
        const user = { info: { id: nativeUserId, role: 'user', sessionID: nativeSessionId, time: { created: now } },
          parts: input.parts };
        const assistant = { info: { id: 'msg-first-answer', role: 'assistant', parentID: nativeUserId,
          sessionID: nativeSessionId, finish: 'stop', time: { created: now, completed: now } },
          parts: [{ type: 'text', text: reply }] };
        inventory = [user, assistant];
        json(assistant);
      } else if (path === `/session/${nativeSessionId}/message`) {
        json(inventory);
      } else {
        json([]);
      }
    });
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected loopback OpenCode HTTP address');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const ctx = createContextFixture({ managedServerBaseUrl: baseUrl });
    const recordedIdentity = Promise.withResolvers<void>();
    const persistIdentity = Promise.withResolvers<void>();
    const dispatched = Promise.withResolvers<void>();
    const closeUndeliveredRequest = Promise.withResolvers<void>();
    let dispatches = 0;
    vi.mocked(ctx.storage.daemonSession.set).mockImplementation(async (_key, value) => {
      if (typeof value !== 'object' || value === null || !('ids' in value)
        || !Array.isArray(value.ids) || !value.ids.includes(nativeUserId)) return;
      recordedIdentity.resolve();
      await persistIdentity.promise;
    });
    const handle = managedServiceHandle({ baseUrl, request: async input => {
      const url = new URL(input.pathAndQuery, baseUrl);
      if (input.method === 'POST' && url.pathname === `/session/${nativeSessionId}/message`) {
        dispatches += 1;
        dispatched.resolve();
        if (exitBeforeReceipt) {
          await closeUndeliveredRequest.promise;
          throw new Error('Managed transport disconnected before sending the request');
        }
      }
      const result = await fetch(url, {
        method: input.method,
        headers: input.headers,
        body: input.body === undefined ? undefined : new TextDecoder().decode(input.body),
        signal: input.signal,
      });
      return { ok: result.ok, status: result.status, statusText: result.statusText,
        headers: Object.fromEntries(result.headers), body: result.body };
    } });
    let snapshot = handle.snapshot();
    let notifyExit: ((snapshot: ManagedServiceSnapshot) => void) | undefined;
    vi.mocked(ctx.managedServices.supervise).mockResolvedValueOnce({
      ...handle, snapshot: () => snapshot,
      observe(listener) {
        notifyExit = listener;
        listener(snapshot);
        return { dispose() {} };
      },
    });
    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx, directory: '/repo', happierSessionId: 'first-send', endpoint: { mode: 'managed-spawn' },
      request: { kind: 'create', sessionId: 'first-send', cwd: '/repo' },
    });
    const events: AgentSessionRuntimeEvent[] = [];
    const watch = assembly.runtime.watch(event => events.push(event));
    try {
      const send = assembly.runtime.send({ inputIds: ['first-input'], input: { text: prompt },
        delivery: { kind: 'newTurn', turnId: 'first-turn' } });
      const trigger = exitBeforeReceipt ? dispatched.promise : recordedIdentity.promise;
      await Promise.race([trigger, send.then(() => {
        throw new Error('Send settled before the managed exit injection point');
      })]);
      expect(inputs).toEqual(exitBeforeReceipt ? [] : [[{ type: 'text', text: prompt }]]);
      expect(notifyExit).toBeTypeOf('function');
      snapshot = { ...snapshot, state: 'unhealthy',
        diagnostics: [{ code: 'plugin_managed_server_process_exited', severity: 'error' }] };
      notifyExit?.(snapshot);
      persistIdentity.resolve();

      const result = await send;
      const outcomes = events.filter(event => event.kind === 'input-accepted'
        || event.kind === 'input-custody-unknown' || event.kind === 'input-rejected'
        || event.kind === 'transcript-message-committed' || event.kind === 'turn-complete' || event.kind === 'turn-failed');
      expect(dispatches).toBe(1);
      if (exitBeforeReceipt) {
        expect(inputs).toEqual([]);
        expect(result).toMatchObject({ status: 'unavailable', retryable: false,
          diagnostic: { code: 'opencode_input_custody_unknown' } });
        expect(outcomes).toEqual([
          expect.objectContaining({ kind: 'input-custody-unknown', inputIds: ['first-input'],
            issue: expect.objectContaining({ code: 'opencode_input_custody_unknown' }) }),
        ]);
        return;
      }
      expect({ result, outcomes }).toEqual({
        result: { status: 'admitted' },
        outcomes: [
          expect.objectContaining({ kind: 'input-accepted', inputIds: ['first-input'] }),
          expect.objectContaining({ kind: 'transcript-message-committed', role: 'assistant', text: reply }),
          expect.objectContaining({ kind: 'turn-complete', turnId: 'first-turn' }),
        ],
      });
    } finally {
      closeUndeliveredRequest.resolve();
      persistIdentity.resolve();
      await watch.dispose();
      await assembly.dispose();
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });

  it.each([
    { scope: 'session', dialect: 'v1' },
    { scope: 'session', dialect: 'v2' },
    { scope: 'execution_run', dialect: 'v1' },
  ] as const)('settles an admitted $scope $dialect turn on managed process exit and sends the next input to its replacement', async ({ scope, dialect }) => {
    const managedServerBaseUrl = 'http://127.0.0.1:49213';
    const ctx = createContextFixture({ managedServerBaseUrl });
    const dispatchedPrompts: { occurrence: string; path: string; text: string[] }[] = [];
    const activeLocations = new Set<string>();
    const provider = (occurrence: string) => managedServiceHandle({
      baseUrl: occurrence === 'original' ? managedServerBaseUrl : 'http://127.0.0.1:49214',
      request: async input => {
        const path = input.pathAndQuery.split('?')[0]!;
        if (occurrence === 'original' && exited) throw new Error('The original provider process exited');
        if (path === '/event' || path === '/api/event') {
          return {
            ok: true, status: 200, statusText: 'OK', headers: { 'content-type': 'text/event-stream' },
            body: new ReadableStream<Uint8Array>({ start(controller) {
              controller.enqueue(new TextEncoder().encode('data: {"type":"server.connected","properties":{}}\n\n'));
              input.signal?.addEventListener('abort', () => controller.close(), { once: true });
            } }),
          };
        }
        if (input.method === 'POST' && (path.endsWith('/message') || path.endsWith('/prompt'))) {
          const prompt: { text?: string; parts?: { text: string }[] } = JSON.parse(new TextDecoder().decode(input.body));
          dispatchedPrompts.push({ occurrence, path, text: prompt.parts?.map(part => part.text) ?? [prompt.text ?? ''] });
        }
        if (path === '/api/plugin') activeLocations.add(occurrence);
        const data = path === '/api/plugin' ? [{ id: 'models-dev' }]
          : path === '/api/provider' ? (activeLocations.has(occurrence) ? [{ id: 'fixture' }] : [])
            : path === '/api/model' ? (activeLocations.has(occurrence) ? [{ id: 'echo', providerID: 'fixture', name: 'Echo' }] : [])
              : path === '/api/session' || path === '/api/session/oc-process-exit' ? { id: 'oc-process-exit' }
                : path.endsWith('/prompt') ? { id: `native-input-${occurrence}` } : [];
        const response = dialect === 'v2' ? { data } : path === '/session' ? { id: 'oc-process-exit' }
          : path === '/provider' ? { all: [{ id: 'fixture', models: { echo: { id: 'echo', name: 'Echo' } } }] }
            : path.endsWith('/message') ? { id: `native-input-${occurrence}` } : {};
        return { ok: true, status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' },
          body: new Response(JSON.stringify(response)).body };
      },
    });
    let exited = false;
    const handle = provider('original');
    let snapshot = handle.snapshot();
    let notifyLifecycle: (snapshot: ManagedServiceSnapshot) => void = () => { throw new Error('Managed service not observed'); };
    vi.mocked(ctx.managedServices.supervise).mockResolvedValueOnce({
      ...handle,
      snapshot: () => snapshot,
      observe(listener) {
        notifyLifecycle = listener;
        listener(snapshot);
        return { dispose() {} };
      },
    }).mockResolvedValueOnce(provider('replacement'));
    const common = { ctx, directory: '/repo', endpoint: { mode: 'managed-spawn' as const } };
    const configuration = dialect === 'v2' ? {
      mode: { value: null, updatedAtMs: 0 }, model: { value: 'fixture/echo', updatedAtMs: 1 },
      permissionIntent: { value: null, updatedAtMs: 0 }, options: { opencodeCliGeneration: { value: 'v2', updatedAtMs: 1 } },
    } : undefined;
    const assembly = scope === 'session'
      ? await createOpenCodeServerRuntimeAssembly({ ...common, happierSessionId: 'session-exit',
        request: { kind: 'create', sessionId: 'session-exit', cwd: '/repo', configuration } })
      : await createOpenCodeServerRuntimeAssembly({ ...common, executionRunId: 'run-exit',
        request: { kind: 'create', runId: 'run-exit', cwd: '/repo', input: { text: 'Start work' },
          profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' } } });
    const events: (AgentSessionRuntimeEvent | AgentExecutionRunConversationEventV1)[] = [];
    const watch = assembly.runtime.watch((event: AgentSessionRuntimeEvent | AgentExecutionRunConversationEventV1) => events.push(event));
    try {
      await expect(assembly.runtime.send({ inputIds: ['admitted-input'], input: { text: 'Start work' },
        delivery: { kind: 'newTurn', turnId: 'active-turn' } })).resolves.toMatchObject({ status: 'admitted' });
      expect(dispatchedPrompts).toHaveLength(1);

      snapshot = { ...snapshot, state: 'unhealthy',
        diagnostics: [{ code: 'plugin_managed_server_health_probe_failed', severity: 'error' }] };
      notifyLifecycle(snapshot);
      expect(events.filter(event => event.kind === 'turn-failed')).toEqual([]);

      exited = true;
      snapshot = { ...snapshot,
        diagnostics: [{ code: 'plugin_managed_server_process_exited', severity: 'error', message: 'Provider process exited' }] };
      notifyLifecycle(snapshot);
      notifyLifecycle(snapshot);

      await vi.waitFor(() => expect(events.filter(event => event.kind === 'turn-failed')).toEqual([
        expect.objectContaining({ kind: 'turn-failed', turnId: 'active-turn', diagnostic: expect.objectContaining({
          code: 'opencode_managed_server_unhealthy', details: expect.objectContaining({ source: 'agent_process_exit' }),
        }) }),
      ]));
      if ('updateConfiguration' in assembly.runtime) {
        await expect(assembly.runtime.updateConfiguration?.({
          mode: { value: null, updatedAtMs: 0 }, model: { value: 'echo', updatedAtMs: 1 },
          permissionIntent: { value: 'default', updatedAtMs: 1 }, workspaceWrites: 'allow', options: {},
        })).resolves.toMatchObject({ status: dialect === 'v2' ? 'applied' : 'deferred' });
      }
      const followUp = assembly.runtime.send({ inputIds: ['follow-up-input'], input: { text: 'After exit' },
        delivery: { kind: 'newTurn', turnId: 'follow-up-turn' } });
      void followUp.catch(() => undefined);
      const promptPath = dialect === 'v2' ? '/api/session/oc-process-exit/prompt' : '/session/oc-process-exit/message';
      await vi.waitFor(() => expect(dispatchedPrompts).toEqual([
        { occurrence: 'original', path: promptPath, text: ['Start work'] },
        { occurrence: 'replacement', path: promptPath, text: ['After exit'] },
      ]));
      await expect(followUp).resolves.toMatchObject({ status: 'admitted' });
    } finally { await watch.dispose(); await assembly.dispose(); }
  });

  it.each(['session', 'execution_run'] as const)('enforces workspace denial in launch and native Session rules through %s', async scope => {
    let sessionBody: Record<string, unknown> | undefined;
    const ctx = createContextFixture({ managedServerBaseUrl: 'http://127.0.0.1:49213', managedServerRequest: async input => {
      const path = input.pathAndQuery.split('?')[0]!;
      if (path === '/session' && input.method === 'POST') {
        sessionBody = JSON.parse(new TextDecoder().decode(input.body));
      }
      return { ok: true, status: 200, headers: { 'content-type': 'application/json' },
        body: new Response(JSON.stringify(path === '/session' ? { id: 'oc-deny-writes' } : {})).body };
    } });
    const configuration = { mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
      permissionIntent: { value: 'yolo' as const, updatedAtMs: 1 }, workspaceWrites: 'deny' as const, options: {} };
    const common = { ctx, directory: '/repo', endpoint: { mode: 'managed-spawn' as const }, permissionMode: 'yolo' };
    const assembly = scope === 'session'
      ? await createOpenCodeServerRuntimeAssembly({ ...common, happierSessionId: 'session-deny-writes',
        request: { kind: 'create', sessionId: 'session-deny-writes', cwd: '/repo', configuration } })
      : await createOpenCodeServerRuntimeAssembly({ ...common, executionRunId: 'run-deny-writes',
        request: { kind: 'create', runId: 'run-deny-writes', cwd: '/repo', input: { text: 'review' },
          profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' }, configuration } });
    try {
      const spec = vi.mocked(ctx.managedServices.supervise).mock.calls[0]![0];
      if (spec.mode.kind !== 'spawn') throw new Error('Expected managed spawn');
      const config = JSON.parse(spec.mode.launch.env?.OPENCODE_CONFIG_CONTENT ?? '{}');
      expect(config.permission).toMatchObject({ edit: 'deny', write: 'deny', patch: 'deny', bash: 'deny', task: 'deny' });
      expect(JSON.parse(spec.mode.launch.env?.OPENCODE_PERMISSION ?? '{}')).toMatchObject(config.permission);
      expect(sessionBody?.permission).toEqual(expect.arrayContaining([
        { permission: 'edit', pattern: '*', action: 'deny' },
        { permission: 'bash', pattern: '*', action: 'deny' },
      ]));
      // OpenCode takes the last match, and nothing after the denied catch-all may open another writing tool.
      expect(sessionBody?.permission).toContainEqual({ permission: '*', pattern: '*', action: 'deny' });
      if ('updateConfiguration' in assembly.runtime) {
        await expect(assembly.runtime.updateConfiguration?.({ ...configuration, workspaceWrites: 'allow' }))
          .resolves.toMatchObject({ status: 'unsupported' });
      }
    } finally { await assembly.dispose(); }
  });

  it.each([true, false])('delivers detached Judge images only when the Run host verifies both (%s)', async bothVerified => {
    const baseline = { id: 'baseline-artifact', kind: 'image' as const, mimeType: 'image/png',
      url: 'data:image/png;base64,iVBORw0KGgo=' };
    const draft = { id: 'draft-artifact', kind: 'image' as const, mimeType: 'image/png',
      url: 'data:image/png;base64,iVBORw0KGgoA' };
    const verified = bothVerified ? [baseline, draft] : [baseline];
    const prompts: unknown[] = [];
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49213',
      managedServerRequest: async input => {
        const path = input.pathAndQuery.split('?')[0];
        if (path === '/event') return {
          ok: true, status: 200, headers: { 'content-type': 'text/event-stream' },
          body: new ReadableStream<Uint8Array>({ start(controller) {
            controller.enqueue(new TextEncoder().encode('data: {"type":"server.connected","properties":{}}\n\n'));
            input.signal?.addEventListener('abort', () => controller.close(), { once: true });
          } }),
        };
        if (input.method === 'POST' && path?.endsWith('/message') && input.body) {
          prompts.push(JSON.parse(new TextDecoder().decode(input.body)));
        }
        const body = path === '/session' ? { id: 'oc-judge' } : { id: 'oc-judge-input' };
        return { ok: true, status: 200, headers: { 'content-type': 'application/json' },
          body: new Response(JSON.stringify(body)).body };
      },
    });
    const runId = 'run-judge';
    const inputFiles: NonNullable<AgentExecutionRunRuntimeContextV1['executionRun']['services']['inputFiles']> = {
      async readVerifiedImage(image) {
        if (image.kind !== 'image') return null;
        const matched = verified.find(candidate => candidate.id === image.id && candidate.url === image.url
          && candidate.mimeType === image.mimeType);
        return matched ? { url: matched.url, mimeType: matched.mimeType } : null;
      },
    };
    // The test provides only the host service ports used by the OpenCode Run opener.
    const context = {
      scope: { kind: 'execution_run', executionRunId: runId },
      executionRun: { id: runId, services: { inputFiles } },
      signal: ctx.abort.signal,
      services: { exec: ctx.exec, logger: ctx.logger, interactions: ctx.ui,
        managedServices: ctx.managedServices, storage: ctx.storage },
    } as unknown as AgentExecutionRunRuntimeContextV1;
    const conversation = await openOpenCodeServerConversation({
      kind: 'create', runId, cwd: '/repo', profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' },
      input: { text: 'Compare the two rendered frames' },
    }, context);
    try {
      const result = await conversation.send({ inputIds: ['judge-turn'],
        input: { text: 'Compare the two rendered frames', structuredInput: { v: 1, imageInputs: [baseline, draft] } },
        delivery: { kind: 'newTurn', turnId: 'judge-turn' },
      });
      if (bothVerified) {
        expect(result).toMatchObject({ status: 'admitted' });
        expect(prompts).toEqual([expect.objectContaining({ parts: [
          { type: 'text', text: 'Compare the two rendered frames' },
          { type: 'file', mime: baseline.mimeType, url: baseline.url },
          { type: 'file', mime: draft.mimeType, url: draft.url },
        ] })]);
      } else {
        expect(result).toMatchObject({ status: 'rejected', diagnostic: { code: 'browser_media_unavailable' } });
        expect(prompts).toEqual([]);
      }
    } finally { await conversation.dispose(); }
  });

  it.each(['omitted', 'custom', 'malformed', 'refused'] as const)(
    'admits detached prompts only after their declared MCP dependencies settle (%s)', async (configuration) => {
      const registrations: string[] = [];
      let promptDispatched = false;
      const ctx = createContextFixture({
        managedServerBaseUrl: 'http://127.0.0.1:49213',
        managedServerRequest: async (input) => {
          const path = input.pathAndQuery.split('?')[0]!;
          if (path === '/event') return {
            ok: true, status: 200, headers: { 'content-type': 'text/event-stream' },
            body: new ReadableStream<Uint8Array>({ start(controller) {
              controller.enqueue(new TextEncoder().encode('data: {"type":"server.connected","properties":{}}\n\n'));
              input.signal?.addEventListener('abort', () => controller.close(), { once: true });
            } }),
          };
          const posted = input.body === undefined ? {} : JSON.parse(new TextDecoder().decode(input.body));
          if (path === '/mcp') registrations.push(posted.name);
          if (path.endsWith('/message') && input.method === 'POST') promptDispatched = true;
          const body = path === '/session' ? { id: 'oc-optional-mcp' }
            : path === '/mcp' ? { [posted.name]: configuration === 'refused'
              ? { status: 'failed', error: 'bridge unavailable' } : { status: 'connected' } }
              : path.endsWith('/message') ? { id: 'native-optional-mcp-input' } : {};
          return { ok: true, status: 200, headers: { 'content-type': 'application/json' },
            body: new Response(JSON.stringify(body)).body };
        },
      });
      const mcpServers = configuration === 'omitted' ? undefined
        : configuration === 'custom' ? { docs: { command: '/fixture/docs-mcp' } }
          : configuration === 'malformed' ? { ' happier ': {} }
            : { happier: { command: '/fixture/happier-mcp' } };
      const assembly = await createOpenCodeServerRuntimeAssembly({
        ctx, directory: '/repo', executionRunId: 'run-optional-mcp',
        endpoint: { mode: 'managed-spawn' }, mcpServers,
        request: { kind: 'create', runId: 'run-optional-mcp', cwd: '/repo', input: { text: 'Produce a plan' },
          profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' } },
      });
      try {
        const admission = await assembly.runtime.send({ inputIds: ['optional-mcp-input'], input: { text: 'Produce a plan' },
          delivery: { kind: 'newTurn', turnId: 'optional-mcp-turn' } });
        const admitted = configuration === 'omitted' || configuration === 'custom';
        expect(admission).toMatchObject({ status: admitted ? 'admitted' : 'rejected' });
        expect(promptDispatched).toBe(admitted);
        const expectedRegistrations = buildOpenCodeSessionMcpProjection('run-optional-mcp', mcpServers)
          .registrations.map(registration => registration.projectedName);
        expect(registrations).toEqual(expectedRegistrations);
      } finally {
        await assembly.dispose();
      }
    },
  );

  it.each(['session', 'execution_run'] as const)('launches normalized no-tools without native or MCP tools through %s', async scope => {
    const requests: string[] = [];
    let prompt: Record<string, unknown> | undefined;
    const ctx = createContextFixture({ managedServerBaseUrl: 'http://127.0.0.1:49213', managedServerRequest: async input => {
      const path = input.pathAndQuery.split('?')[0]!;
      requests.push(path);
      if (path === '/event') return { ok: true, status: 200, headers: { 'content-type': 'text/event-stream' },
        body: new ReadableStream<Uint8Array>({ start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"type":"server.connected","properties":{}}\n\n'));
          input.signal?.addEventListener('abort', () => controller.close(), { once: true });
        } }) };
      if (input.body !== undefined && (path.includes('/message') || path.includes('/prompt'))) {
        prompt = JSON.parse(new TextDecoder().decode(input.body));
      }
      const body = path === '/session' ? { id: 'oc-no-tools' }
        : path === '/agent' ? [{ name: 'build', mode: 'primary' }, { name: 'happier-no-tools', mode: 'primary' }]
          : path === '/session/oc-no-tools' ? { id: 'oc-no-tools', agent: 'build' }
            : path.endsWith('/message') ? [{ info: { id: 'native-no-tools-input', role: 'user', sessionID: 'oc-no-tools',
              time: { created: Date.now() } }, parts: [{ type: 'text', text: 'Answer with text' }] }]
              : path.endsWith('/prompt_async') ? { id: 'native-no-tools-input' } : {};
      return { ok: true, status: 200, headers: { 'content-type': 'application/json' }, body: new Response(JSON.stringify(body)).body };
    } });
    const configuration = { mode: { value: 'plan', updatedAtMs: 1 }, model: { value: null, updatedAtMs: 0 },
      permissionIntent: { value: 'read-only' as const, updatedAtMs: 1 }, allowedTools: [], unlistedTools: 'deny' as const, options: {} };
    const common = { ctx, directory: '/repo', endpoint: { mode: 'managed-spawn' as const },
      mcpServers: { docs: { command: 'docs-server' } } };
    const assembly = scope === 'session'
      ? await createOpenCodeServerRuntimeAssembly({ ...common, happierSessionId: 'session-no-tools',
        request: { kind: 'create', sessionId: 'session-no-tools', cwd: '/repo', configuration } })
      : await createOpenCodeServerRuntimeAssembly({ ...common, executionRunId: 'run-no-tools',
        request: { kind: 'create', runId: 'run-no-tools', cwd: '/repo', input: { text: 'answer' },
          profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' }, configuration } });
    try {
      const spec = vi.mocked(ctx.managedServices.supervise).mock.calls[0]![0];
      if (spec.mode.kind !== 'spawn') throw new Error('Expected managed spawn');
      const config = JSON.parse(spec.mode.launch.env?.OPENCODE_CONFIG_CONTENT ?? '{}');
      expect(config.agent?.['happier-no-tools']).toMatchObject({ permission: { '*': 'deny' } });
      expect(config.default_agent).toBe('happier-no-tools');
      expect(requests).not.toContain('/mcp');
      await expect(assembly.runtime.send({ inputIds: ['no-tools-input'], input: { text: 'Answer with text' },
        delivery: { kind: 'newTurn', turnId: 'no-tools-turn' } })).resolves.toEqual({ status: 'admitted' });
      expect(prompt).toMatchObject({ agent: 'happier-no-tools' });
    } finally { await assembly.dispose(); }
  });

  it('refuses no-tools on an external OpenCode server before native admission', async () => {
    const ctx = createContextFixture({ managedServerBaseUrl: 'http://127.0.0.1:49213' });
    await expect(createOpenCodeServerRuntimeAssembly({ ctx, directory: '/repo', executionRunId: 'run-external',
      endpoint: { mode: 'external-attach', baseUrl: 'http://127.0.0.1:49213', credential: null },
      request: { kind: 'create', runId: 'run-external', cwd: '/repo', input: { text: 'answer' },
        profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' },
        configuration: { mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: 'read-only', updatedAtMs: 1 }, allowedTools: [], unlistedTools: 'deny', options: {} } } }))
      .rejects.toMatchObject({ code: 'opencode_no_tools_requires_managed_server' });
    expect(ctx.managedServices.supervise).not.toHaveBeenCalled();
  });
  it.each(['session', 'execution_run'] as const)('registers scoped host naming and preserves original approvals and cleanup for %s', async (scope) => {
    const original = 'plugin_' + 'long_name_'.repeat(9);
    // The external tools/list response is the boundary fixture. Naming uses
    // the real host owner; admitted daemon inventory is covered in CLI bootstrap.
    const inventoryServer = createServer(async (request, response) => {
      let body = '';
      for await (const chunk of request) body += String(chunk);
      const message = JSON.parse(body);
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { tools: [
        { name: 'change_title', inputSchema: { type: 'object' } },
        { name: original, inputSchema: { type: 'object' } },
      ] } }));
    });
    inventoryServer.listen(0, '127.0.0.1');
    await once(inventoryServer, 'listening');
    let registered: { name: string; config: { command: string[] } } | undefined;
    const disconnected: string[] = [];
    let assembly: { dispose(): Promise<void> } | undefined;
    try {
      const address = inventoryServer.address();
      if (!address || typeof address === 'string') throw new Error('Inventory fixture has no TCP address');
      const launchConfig = { command: '/fixture/happier-mcp', args: ['--url', `http://127.0.0.1:${address.port}/mcp`] };
      const resolveToolNaming = createHappierMcpToolNamingResolver(launchConfig, async () => {
        const response = await fetch(launchConfig.args[1]!, { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) });
        // This typed fixture only decodes the external inventory, leaving projection to the host owner.
        const message: { result: { tools: Array<{ name: string }> } } = await response.json();
        return message.result.tools.map(tool => tool.name);
      });
      const approvals: unknown[] = [];
      let eventStream: ReadableStreamDefaultController<Uint8Array> | undefined;
      const ctx = createContextFixture({
        managedServerBaseUrl: 'http://127.0.0.1:49213',
        permissionDecision: async request => { approvals.push(request); return { status: 'cancelled' }; },
        managedServerRequest: async input => {
          const path = input.pathAndQuery.split('?')[0]!;
          if (path === '/event') return { ok: true, status: 200, headers: { 'content-type': 'text/event-stream' },
            body: new ReadableStream<Uint8Array>({ start(controller) {
              eventStream = controller;
              controller.enqueue(new TextEncoder().encode('data: {"type":"server.connected","properties":{}}\n\n'));
              input.signal?.addEventListener('abort', () => controller.close(), { once: true });
            } }) };
          const posted = input.body === undefined ? {} : JSON.parse(new TextDecoder().decode(input.body));
          if (path === '/mcp') registered = posted;
          if (path.endsWith('/disconnect')) disconnected.push(path);
          const body = path === '/session' ? { id: 'oc-naming' }
            : path === '/mcp' ? { [posted.name]: { status: 'connected' } }
              : path === '/permission' ? [] : {};
          return { ok: true, status: 200, headers: { 'content-type': 'application/json' }, body: new Response(JSON.stringify(body)).body };
        },
      });
      const common = { ctx, directory: '/repo', endpoint: { mode: 'managed-spawn' as const },
        mcpServers: { happier: launchConfig }, mcpService: { resolveServers: async () => [], resolveToolNaming } };
      assembly = scope === 'session'
        ? await createOpenCodeServerRuntimeAssembly({ ...common, happierSessionId: 'scope-session',
          request: { kind: 'create', sessionId: 'scope-session', cwd: '/repo' } })
        : await createOpenCodeServerRuntimeAssembly({ ...common, executionRunId: 'scope-run',
          request: { kind: 'create', runId: 'scope-run', cwd: '/repo', input: { text: 'work' },
            profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' } } });
      await vi.waitFor(() => expect(registered).toBeDefined());
      const registration = registered!;
      const expectedName = buildOpenCodeSessionMcpProjection(scope === 'session' ? 'scope-session' : 'scope-run', common.mcpServers).requiredHappierServerName;
      expect(registration.name).toBe(expectedName);
      expect(registration.config.command).toEqual([launchConfig.command, ...launchConfig.args, '--tool-name-max-length', '40']);
      const naming = (await resolveToolNaming({ serverName: 'happier', toolNameMaxLength: 40 }))!;
      const alias = naming.tools.find(tool => tool.originalName === original)!.projectedName;
      expect(`${registration.name}_${alias}`.length).toBeLessThanOrEqual(64);
      await vi.waitFor(() => expect(eventStream).toBeDefined());
      eventStream!.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type: 'permission.asked', properties: {
        id: 'permission-alias', sessionID: 'oc-naming', permission: `${registration.name}_${alias}`, patterns: ['*'],
      } })}\n\n`));
      await vi.waitFor(() => expect(approvals).toEqual([expect.objectContaining({
        subject: expect.objectContaining({ kind: 'tool', name: `mcp__happier__${original}` }),
      })]));
    } finally {
      try {
        await assembly?.dispose();
      } finally {
        await new Promise<void>((resolve, reject) => inventoryServer.close(error => error ? reject(error) : resolve()));
      }
    }
    expect(disconnected).toEqual([`/mcp/${registered!.name}/disconnect`]);
  });

  it('carries a tool list to the native Session, with the Happier tools under their registered names', async () => {
    let permissions: { permission: string; action: string }[] = [];
    const ctx = createContextFixture({ managedServerBaseUrl: 'http://127.0.0.1:49213', managedServerRequest: async input => {
      const path = input.pathAndQuery.split('?')[0];
      const posted = input.body === undefined ? {} : JSON.parse(new TextDecoder().decode(input.body));
      if (path === '/session') permissions = posted.permission;
      const body = path === '/session' ? { id: 'oc-list' } : path === '/mcp' ? { [posted.name]: { status: 'connected' } } : {};
      return { ok: true, status: 200, headers: { 'content-type': 'application/json' }, body: new Response(JSON.stringify(body)).body };
    } });
    const long = 'plugin_' + 'long_name_'.repeat(9);
    const launchConfig = { command: '/fixture/happier-mcp' };
    const resolveToolNaming = createHappierMcpToolNamingResolver(launchConfig, async () => ['session_list', 'settings_list', long]);
    const mcpServers = { happier: { ...launchConfig, enabledTools: ['session_list', long] },
      docs: { command: '/fixture/docs', enabledTools: ['search'] } };
    const assembly = await createOpenCodeServerRuntimeAssembly({ ctx, directory: '/repo', executionRunId: 'run-list',
      endpoint: { mode: 'managed-spawn' }, permissionMode: 'yolo', mcpServers,
      mcpService: { resolveServers: async () => [], resolveToolNaming },
      request: { kind: 'create', runId: 'run-list', cwd: '/repo', input: { text: 'work' },
        profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' },
        configuration: { mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: 'yolo', updatedAtMs: 1 }, options: {}, unlistedTools: 'deny',
          allowedTools: ['Read', 'mcp__happier__session_list', `mcp__happier__${long}`, 'mcp__docs__search'] } } });
    try {
      const [happier, docs] = buildOpenCodeSessionMcpProjection('run-list', mcpServers).registrations;
      const naming = (await resolveToolNaming({ serverName: 'happier',
        toolNameMaxLength: readOpenCodeMcpToolNameBudget(happier!.projectedName) }))!;
      const alias = naming.tools.find(tool => tool.originalName === long)!.projectedName;
      expect(alias).not.toBe(long);
      const open = permissions.filter(rule => rule.action !== 'deny').map(rule => rule.permission);
      expect([...new Set(open)].sort()).toEqual(['doom_loop', 'external_directory', 'read', `${docs!.projectedName}_search`,
        `${happier!.projectedName}_session_list`, `${happier!.projectedName}_${alias}`].sort());
    } finally { await assembly.dispose(); }
  });

  it('carries open-request MCP policy to the real session permission transport', async () => {
    let permissions: unknown;
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49213',
      managedServerRequest: async (input) => {
        const path = input.pathAndQuery.split('?')[0];
        const posted = input.body === undefined ? {} : JSON.parse(new TextDecoder().decode(input.body));
        if (path === '/session') permissions = posted.permission;
        const body = path === '/session' ? { id: 'oc-policy' }
          : path === '/mcp' ? { [posted.name]: { status: 'connected' } } : {};
        return { ok: true, status: 200, headers: { 'content-type': 'application/json' }, body: new Response(JSON.stringify(body)).body };
      },
    });
    const mcpServers = { docs: { command: '/fixture/mcp' } };
    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx, directory: '/repo', happierSessionId: 'happy-policy',
      endpoint: { mode: 'managed-spawn' }, mcpServers,
      request: { kind: 'create', sessionId: 'happy-policy', cwd: '/repo', mcpServers,
        mcpToolPolicy: { docs: { unlisted: 'ask', tools: { search: 'allow', delete: 'off' } } } },
    });
    try {
      expect(permissions).toEqual(expect.arrayContaining([
        { permission: `${buildOpenCodeSessionMcpProjection('happy-policy', mcpServers).registrations[0]!.projectedName}_search`, pattern: '*', action: 'ask' },
        { permission: `${buildOpenCodeSessionMcpProjection('happy-policy', mcpServers).registrations[0]!.projectedName}_delete`, pattern: '*', action: 'deny' },
      ]));
    } finally { await assembly.dispose(); }
  });
  it.each(['plan', 'default'] as const)('keeps V1 controls staged and rejects unavailable mode %s before prompt delivery', async (mode) => {
    const requests: Array<{ path: string; method: string }> = [];
    const nativeModes: { source: AgentSessionModesSource | null } = { source: null };
    const ctx = createContextFixture({ managedServerBaseUrl: 'http://127.0.0.1:49213', managedServerRequest: async (input) => {
      requests.push({ path: input.pathAndQuery, method: input.method ?? 'GET' });
      const path = input.pathAndQuery.split('?')[0];
      const body = path === '/session' ? { id: 'oc-v1-staged' }
        : path === '/agent' ? [{ name: 'build', mode: 'primary' }, { name: 'plan', mode: 'primary' }]
        : path === '/provider' ? { all: [{ id: 'openai', models: { luna: { id: 'luna', name: 'Luna' } } }] } : {};
      return { ok: true, status: 200, headers: { 'content-type': 'application/json' }, body: new Response(JSON.stringify(body)).body };
    } });
    const admission = createOpenCodeServerRuntimeAssembly({ ctx, directory: '/repo', happierSessionId: 'happy-v1-staged', endpoint: { mode: 'managed-spawn' },
      modes: { bind(source) { nativeModes.source = source; return { dispose() {} }; } },
      request: { kind: 'create', sessionId: 'happy-v1-staged', cwd: '/repo', configuration: {
        mode: { value: mode, updatedAtMs: 1 }, model: { value: null, updatedAtMs: 0 },
        permissionIntent: { value: null, updatedAtMs: 0 }, options: {},
      } } });
    if (mode === 'default') {
      await expect(admission).rejects.toMatchObject({ code: 'native_agent_session_mode_unavailable' });
      expect(nativeModes.source?.read()).toMatchObject({ currentModeId: 'build', modes: [{ id: 'build' }, { id: 'plan' }] });
      expect(requests.some(({ path, method }) => method === 'POST' && path.includes('/message'))).toBe(false);
      return;
    }
    const assembly = await admission;
    try {
      // The real OpenCode producer must keep the observed default separate from the invalid desired mode.
      expect(nativeModes.source?.read()).toMatchObject({ currentModeId: 'build', modes: [{ id: 'build' }, { id: 'plan' }] });
      if (!('updateConfiguration' in assembly.runtime) || !assembly.runtime.updateConfiguration) throw new Error('Session configuration unavailable');
      await expect(assembly.runtime.updateConfiguration({
        mode: { value: 'plan', updatedAtMs: 1 }, model: { value: 'openai/luna', updatedAtMs: 1 },
        permissionIntent: { value: null, updatedAtMs: 0 }, options: {},
      })).resolves.toMatchObject({ status: 'deferred' });
      expect(nativeModes.source?.read().currentModeId).toBe('build');
      expect(requests.some(({ path, method }) => method === 'POST' && (path.endsWith('/model') || path.endsWith('/agent') || path.includes('/message')))).toBe(false);
    } finally { await assembly.dispose(); }
  });

  it.each(['session', 'execution_run'] as const)('selects a cold V2 native mode with a bound model through %s', async scope => {
    let locationActive = false;
    let selectedAgent: string | null = null;
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49212',
      managedServerRequest: async input => {
        const path = input.pathAndQuery.split('?')[0];
        // A healthy V2 server can return an empty Agent list before the location activates.
        if (path === '/api/plugin') locationActive = true;
        if (path === '/api/session/oc-cold-mode/agent' && input.method === 'POST' && input.body) {
          selectedAgent = JSON.parse(new TextDecoder().decode(input.body)).agent;
        }
        const data = path === '/api/plugin' ? [{ id: 'models-dev' }]
          : path === '/api/agent' ? (locationActive ? [{ id: 'plan', name: 'plan' }] : [])
            : path === '/api/session' ? { id: 'oc-cold-mode' }
              : path === '/api/session/oc-cold-mode' ? { id: 'oc-cold-mode', agent: selectedAgent }
                : [];
        return { ok: true, status: 200, headers: { 'content-type': 'application/json' },
          body: new Response(JSON.stringify({ data })).body };
      },
    });
    const configuration = {
      mode: { value: 'plan', updatedAtMs: 1 }, model: { value: null, updatedAtMs: 0 },
      permissionIntent: { value: null, updatedAtMs: 0 }, options: { opencodeCliGeneration: { value: 'v2', updatedAtMs: 1 } },
    };
    const providerBinding = {
      connectionId: ProviderConnectionIdSchema.parse('pc_cold_mode'),
      model: { id: 'fixture-model', name: 'Fixture model' },
      materialization: { v: 1, kind: 'spawnEnv' } as const,
    };
    const common = {
      ctx, directory: '/repo', endpoint: { mode: 'managed-spawn' as const },
      env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ model: 'fixture/fixture-model' }) },
    };
    const assembly = scope === 'session'
      ? await createOpenCodeServerRuntimeAssembly({ ...common, happierSessionId: 'session-cold-mode',
        request: { kind: 'create', sessionId: 'session-cold-mode', cwd: '/repo', configuration, providerBinding } })
      : await createOpenCodeServerRuntimeAssembly({ ...common, executionRunId: 'run-cold-mode',
        request: { kind: 'create', runId: 'run-cold-mode', cwd: '/repo', input: { text: 'Produce a plan' },
          profile: { pluginId: 'happier.agent.opencode', localId: 'opencode' }, configuration, providerBinding } });
    try {
      expect(selectedAgent).toBe('plan');
    } finally { await assembly.dispose(); }
  });

  it('publishes the real V2 inventory on connection and catalog events, retaining failures but clearing a successful withdrawal', async () => {
    let modelRows: unknown[] = [{ id: 'gpt-5.6-luna', providerID: 'openai', name: 'Luna' }];
    let agentRows: unknown[] = ['build', 'plan', 'general', 'explore', 'compaction', 'title', 'summary'].map((id) => ({ id, name: id }));
    let agentUnavailable = false;
    let unavailable = false;
    let eventStream: ReadableStreamDefaultController<Uint8Array> | null = null;
    let permissionRequested = false;
    let resolvePermission!: (result: Awaited<ReturnType<OpenCodeRuntimeContext['sessions']['current']['permissions']['requestDecision']>>) => void;
    const permissionDecision = new Promise<Awaited<ReturnType<OpenCodeRuntimeContext['sessions']['current']['permissions']['requestDecision']>>>((resolve) => { resolvePermission = resolve; });
    const snapshots: AgentSessionModelsSnapshot[] = [];
    const modeSnapshots: AgentSessionModesSnapshot[] = [];
    const emit = (type: string, directory = '/repo', data: unknown = {}) => {
      if (!eventStream) throw new Error('Provider event stream unavailable');
      eventStream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type, location: { directory }, data })}\n\n`));
    };
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49212',
      permissionDecision: async () => { permissionRequested = true; return await permissionDecision; },
      managedServerRequest: async (input) => {
        const path = input.pathAndQuery.split('?')[0];
        if (path === '/api/event') {
          const body = new ReadableStream<Uint8Array>({ start(controller) {
            eventStream = controller;
            emit('server.connected');
            input.signal?.addEventListener('abort', () => controller.close(), { once: true });
          } });
          return { ok: true, status: 200, headers: { 'content-type': 'text/event-stream' }, body };
        }
        if (path === '/api/plugin') {
          return { ok: true, status: 200, headers: {}, body: new Response(JSON.stringify({ data: [{ id: 'models-dev' }] })).body };
        }
        const failed = (unavailable && path === '/api/model') || (agentUnavailable && path === '/api/agent');
        const response = path === '/api/session'
          ? { data: { id: 'oc-catalog' } }
          : path === '/api/provider'
            ? { data: [{ id: 'openai' }] }
            : path === '/api/model' ? { data: modelRows }
              : path === '/api/agent' ? { data: agentRows }
                : path === '/api/session/oc-catalog' ? { data: { id: 'oc-catalog', agent: 'build' } } : { data: [] };
        return { ok: !failed, status: failed ? 503 : 200, headers: { 'content-type': 'application/json' }, body: new Response(JSON.stringify(response)).body };
      },
    });
    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx, directory: '/repo', happierSessionId: 'happy-catalog', endpoint: { mode: 'managed-spawn' },
      // The models service is the public plugin-to-host boundary, not a replacement catalog owner.
      models: { bind(source: AgentSessionModelsSource) {
        snapshots.push(source.read());
        return source.subscribe((snapshot) => snapshots.push(snapshot));
      } },
      modes: { bind(source: AgentSessionModesSource) {
        modeSnapshots.push(source.read());
        return source.subscribe((snapshot) => modeSnapshots.push(snapshot));
      } },
      request: { kind: 'create', sessionId: 'happy-catalog', cwd: '/repo', configuration: {
        mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
        permissionIntent: { value: null, updatedAtMs: 0 }, options: { opencodeCliGeneration: { value: 'v2', updatedAtMs: 1 } },
      } },
    });
    try {
      await vi.waitFor(() => expect(snapshots.at(-1)?.models).toEqual([expect.objectContaining({ id: 'openai/gpt-5.6-luna', name: 'Luna' })]));
      expect(snapshots.at(-1)?.observedAt).toBeGreaterThan(0);
      await vi.waitFor(() => expect(modeSnapshots.at(-1)).toMatchObject({ currentModeId: 'build', modes: agentRows }));
      agentUnavailable = true;
      emit('agent.updated');
      await vi.waitFor(() => expect(ctx.logger.warn).toHaveBeenCalledWith(expect.any(String), { operation: 'mode_inventory' }));
      expect(modeSnapshots.at(-1)?.modes).toEqual(agentRows);
      agentUnavailable = false;
      agentRows = [];
      emit('agent.updated');
      await vi.waitFor(() => expect(modeSnapshots.at(-1)).toMatchObject({ currentModeId: 'build', modes: [] }));
      emit('permission.asked', '/repo', { id: 'permission-held', sessionID: 'oc-catalog', action: 'bash', resources: ['git status'] });
      await vi.waitFor(() => expect(permissionRequested).toBe(true));
      unavailable = true;
      emit('provider.updated');
      await vi.waitFor(() => expect(ctx.logger.warn).toHaveBeenCalled());
      expect(snapshots.at(-1)?.models).toEqual([expect.objectContaining({ id: 'openai/gpt-5.6-luna' })]);
      unavailable = false;
      modelRows = [];
      emit('model.updated');
      await vi.waitFor(() => expect(snapshots.at(-1)?.models).toEqual([]));
      modelRows = [{ id: 'gpt-5.6-luna', providerID: 'openai', name: 'Luna' }];
      emit('model.updated', '/other-repo');
      emit('server.connected');
      await vi.waitFor(() => expect(snapshots.at(-1)?.models).toEqual([expect.objectContaining({ id: 'openai/gpt-5.6-luna' })]));
      expect(snapshots.at(-1)?.currentModelId).toBeNull();
    } finally { resolvePermission({ status: 'cancelled' }); await assembly.dispose(); }
  });

  it('observes committed V2 selection changes on the exact native session without prompting or writing', async () => {
    const model = { providerID: 'openai', id: 'luna' };
    const otherModel = { providerID: 'openai', id: 'nova' };
    const models: AgentSessionModelsSnapshot[] = [];
    const modes: AgentSessionModesSnapshot[] = [];
    const writes: string[] = [];
    let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
    let disconnect = () => { throw new Error('Missing native event stream'); };
    let savedSelection: Readonly<{ model: typeof model & { variant?: string }; agent: string }> = { model, agent: 'build' };
    const emit = (type: string, data: unknown = {}, directory = '/repo') => {
      if (!stream) throw new Error('Missing native event stream');
      stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type, location: { directory }, data })}\n\n`));
    };
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49214',
      managedServerRequest: async input => {
        const path = input.pathAndQuery.split('?')[0];
        if (path === '/api/event') {
          const body = new ReadableStream<Uint8Array>({ start(controller) {
            stream = controller;
            emit('server.connected');
            const close = () => controller.close();
            disconnect = () => {
              input.signal?.removeEventListener('abort', close);
              close();
            };
            input.signal?.addEventListener('abort', close, { once: true });
          } });
          return { ok: true, status: 200, headers: { 'content-type': 'text/event-stream' }, body };
        }
        if (input.method === 'POST' && path !== '/api/session') writes.push(path ?? '');
        const data = path === '/api/session' ? { id: 'oc-selection' }
          : path === '/api/session/oc-selection' ? { id: 'oc-selection', ...savedSelection }
          : path === '/api/session/oc-selection/prompt' ? { id: 'oc-selection-input' }
          : path === '/api/plugin' ? [{ id: 'models-dev' }]
          : path === '/api/provider' ? [{ id: 'openai' }]
          : path === '/api/model' ? [
            { ...model, name: 'Luna', variants: [{ id: 'medium' }, { id: 'high' }] },
            { ...otherModel, name: 'Nova', variants: [{ id: 'medium' }, { id: 'high' }] },
          ] : path === '/api/agent' ? [{ id: 'build', name: 'Build' }, { id: 'plan', name: 'Plan' }] : [];
        return { ok: true, status: 200, headers: { 'content-type': 'application/json' }, body: new Response(JSON.stringify({ data })).body };
      },
    });
    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx, directory: '/repo', happierSessionId: 'happy-selection', endpoint: { mode: 'managed-spawn' },
      models: { bind: source => source.subscribe(snapshot => models.push(snapshot)) },
      modes: { bind: source => source.subscribe(snapshot => modes.push(snapshot)) },
      request: { kind: 'create', sessionId: 'happy-selection', cwd: '/repo', configuration: {
        mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
        permissionIntent: { value: null, updatedAtMs: 0 }, options: { opencodeCliGeneration: { value: 'v2', updatedAtMs: 1 } },
      } },
    });
    const selectedModel = () => models.at(-1)?.models?.find(row => row.id === models.at(-1)?.currentModelId);
    try {
      await vi.waitFor(() => expect(stream).toBeDefined());
      expect(selectedModel()).toMatchObject({
        id: 'openai/luna', modelOptions: [{ id: 'reasoning_effort', currentValue: 'default' }],
      });
      if (!('updateConfiguration' in assembly.runtime) || !assembly.runtime.updateConfiguration) throw new Error('Session configuration unavailable');
      await expect(assembly.runtime.updateConfiguration({
        mode: { value: 'build', updatedAtMs: 2 }, model: { value: 'openai/luna', updatedAtMs: 2 },
        permissionIntent: { value: null, updatedAtMs: 0 }, options: {},
      })).resolves.toMatchObject({ status: 'applied' });
      expect(writes.splice(0)).toEqual(['/api/session/oc-selection/model', '/api/session/oc-selection/agent']);
      emit('session.model.selected', { sessionID: 'oc-sibling', model: { ...model, variant: 'high' } });
      emit('session.agent.selected', { sessionID: 'oc-selection', agent: 'plan' }, '/another-project');
      emit('session.model.selected', { sessionID: 'oc-selection', model: { ...otherModel, variant: 'high' } });
      await vi.waitFor(() => expect(selectedModel()).toMatchObject({
        id: 'openai/nova', modelOptions: [{ id: 'reasoning_effort', currentValue: 'high' }],
      }));
      expect(models.at(-1)?.currentModelEvidence).toBe('provider_selection_committed');
      expect(models.some(snapshot => snapshot.currentModelId === 'openai/luna' && snapshot.models?.[0]?.modelOptions?.[0]?.currentValue === 'high')).toBe(false);
      expect(modes.at(-1)?.currentModeId).toBe('build');
      emit('session.agent.selected', { sessionID: 'oc-selection', agent: 'plan' });
      await vi.waitFor(() => expect(modes.at(-1)?.currentModeId).toBe('plan'));
      emit('session.model.selected', { sessionID: 'oc-selection', model: otherModel });
      await vi.waitFor(() => expect(selectedModel()?.modelOptions?.[0]?.currentValue).toBe('default'));
      savedSelection = { model: { ...model, variant: 'high' }, agent: 'build' };
      disconnect();
      await vi.waitFor(() => expect(selectedModel()).toMatchObject({
        id: 'openai/luna', modelOptions: [{ id: 'reasoning_effort', currentValue: 'high' }],
      }));
      expect(modes.at(-1)?.currentModeId).toBe('build');
      expect(writes).toEqual([]);
      await expect(assembly.runtime.send({ inputIds: ['selection-input'], input: { text: 'OK' },
        delivery: { kind: 'newTurn', turnId: 'selection-turn' },
      })).resolves.toEqual({ status: 'admitted' });
      expect(writes).toEqual(['/api/session/oc-selection/prompt']);
    } finally { await assembly.dispose(); }
  });

  it.each(['none', 'agent', 'inventory'] as const)('persists zero-turn V2 controls on the exact native session and rejects failed admission (reject=%s)', async (failure) => {
    // Managed-service HTTP is the external boundary; assembly, client, controller and runtime are real.
    const requests: Array<{ path: string; body: unknown }> = [];
    let nativeModel: unknown = { id: 'gpt-5.6-luna', providerID: 'openai', variant: 'low' };
    let nativeAgent = 'build';
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49211',
      managedServerRequest: async (input) => {
        const path = input.pathAndQuery.split('?')[0]!;
        const body: unknown = input.body ? JSON.parse(new TextDecoder().decode(input.body)) : null;
        requests.push({ path, body });
        const rejected = (failure === 'agent' && path.endsWith('/agent')) || (failure === 'inventory' && path === '/api/model');
        if (path.endsWith('/model') && input.method === 'POST') nativeModel = (body as { model: unknown }).model;
        if (path.endsWith('/agent') && input.method === 'POST' && !rejected) nativeAgent = (body as { agent: string }).agent;
        const response = path === '/api/session'
          ? { data: { id: 'oc-session-zero-turn' } }
          : path === '/api/plugin'
            ? { data: [{ id: 'models-dev' }] }
          : path === '/api/provider'
            ? { data: [{ id: 'openai' }] }
            : path === '/api/model'
              ? { data: [{ id: 'gpt-5.6-luna', providerID: 'openai', name: 'Luna' }] }
              : path === '/api/session/oc-session-zero-turn'
                ? { data: { id: 'oc-session-zero-turn', model: nativeModel, agent: nativeAgent } }
                : {};
        return {
          ok: !rejected, status: rejected ? 503 : 200, statusText: rejected ? 'Unavailable' : 'OK',
          headers: { 'content-type': 'application/json' }, body: new Response(JSON.stringify(response)).body,
        };
      },
    });
    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx, directory: '/repo', happierSessionId: 'happy-zero-turn', endpoint: { mode: 'managed-spawn' },
      request: {
        kind: 'resume', sessionId: 'happy-zero-turn', cwd: '/repo', providerSessionId: 'oc-session-zero-turn',
        configuration: {
          mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: null, updatedAtMs: 0 },
          options: { opencodeCliGeneration: { value: 'v2', updatedAtMs: 1 } },
        },
      },
    });
    try {
      if (!('updateConfiguration' in assembly.runtime) || !assembly.runtime.updateConfiguration) throw new Error('Session configuration unavailable');
      const result = await assembly.runtime.updateConfiguration({
        mode: { value: 'plan', updatedAtMs: 2 }, model: { value: 'openai/gpt-5.6-luna', updatedAtMs: 2 },
        permissionIntent: { value: null, updatedAtMs: 0 }, options: { reasoning_effort: { value: 'low', updatedAtMs: 2 } },
      });
      expect(result.status).toBe(failure === 'agent' ? 'rejected' : 'applied');
      expect(nativeAgent).toBe(failure === 'agent' ? 'build' : 'plan');
      expect(assembly.runtime.describeExternalTranscriptSource?.({
        providerSessionId: 'oc-session-zero-turn', nativeSessionLogPath: null,
      })).toEqual({ kind: 'opencodeServer', managedEndpoint: true, directory: '/repo' });
      if (failure !== 'agent') {
        expect(nativeModel).toEqual({ id: 'gpt-5.6-luna', providerID: 'openai', variant: 'low' });
        expect(requests).toContainEqual({ path: '/api/session/oc-session-zero-turn/model', body: { model: nativeModel } });
        await expect(assembly.runtime.prepareTerminalPresentation?.()).resolves.toMatchObject({
          kind: 'provider_attach',
          metadata: { runtimeDescriptorV1: { agent: { providerSessionId: 'oc-session-zero-turn' } } },
        });
      }
      expect(requests.some(({ path }) => path.endsWith('/prompt') || path === '/api/session')).toBe(false);
    } finally { await assembly.dispose(); }
  });

  it('uses the managed-service owner default as the one startup deadline for supervision and health observation', async () => {
    const onWaitUntilHealthy = vi.fn();
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49194',
      onWaitUntilHealthy,
    });

    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-startup-deadline',
      endpoint: { mode: 'managed-spawn' },
      request: {
        kind: 'create',
        sessionId: 'happy-session-startup-deadline',
        cwd: '/repo',
      },
    });

    expect(ctx.managedServices.supervise).toHaveBeenCalledWith(
      expect.objectContaining({ startupTimeoutMs: 30_000 }),
      expect.any(Object),
    );
    expect(onWaitUntilHealthy).toHaveBeenCalledWith(expect.objectContaining({
      timeoutMs: 30_000,
    }));
    await assembly.dispose();
  });

  it('keeps explicit V2 authoritative for readiness and the first session request when released opencode exposes both surfaces', async () => {
    // Released OpenCode at the pinned comparator mounts both health surfaces.
    // Re-probing that child would select V1 from `/global/health`, despite the
    // explicit V2 launch contract that also selected `/api/health` readiness.
    const requests: string[] = [];
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49210',
      systemToolExecutablePath: '/usr/local/bin/opencode',
      managedServerRequest: async (input) => {
        requests.push(input.pathAndQuery);
        const path = input.pathAndQuery.split('?')[0];
        const body = path === '/global/health'
          ? { healthy: true, version: '1.18.25' }
          : path === '/api/health'
            ? { healthy: true }
            : path === '/api/session'
              ? { data: { id: 'oc-session-v2' } }
              : {};
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: { 'content-type': 'application/json' },
          body: new Response(JSON.stringify(body)).body,
        };
      },
    });

    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-opencode2-readiness',
      endpoint: { mode: 'managed-spawn' },
      request: {
        kind: 'create',
        sessionId: 'happy-session-opencode2-readiness',
        cwd: '/repo',
        configuration: {
          mode: { value: null, updatedAtMs: 0 },
          model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: null, updatedAtMs: 0 },
          options: {
            opencodeCliGeneration: { value: 'v2', updatedAtMs: 1 },
          },
        },
      },
    });

    try {
      expect(ctx.exec.systemTools.resolve).toHaveBeenCalledWith(expect.objectContaining({
        toolId: 'opencode-cli-v2',
      }));
      expect(vi.mocked(ctx.managedServices.supervise).mock.calls[0]?.[0]?.mode).toMatchObject({
        launch: { executable: { kind: 'systemTool', id: 'opencode-cli-v2' } },
      });
      expect(vi.mocked(ctx.managedServices.supervise).mock.calls[0]?.[0]?.healthCheck).toEqual({
        kind: 'http',
        target: { kind: 'servicePath', path: '/api/info' },
        timeoutMs: 5_000,
      });
      expect(requests[0]).toBe('/api/session');
      expect(requests.some((path) => path.startsWith('/session'))).toBe(false);
    } finally {
      await assembly.dispose();
    }
  });

  it('sends an owned opencode2 server its own /api requests, not just its own health route', async () => {
    // Readiness and request routing must agree: the binary Happier resolved is
    // the one fact that decides which routes the child mounts, so a managed
    // opencode2 server must not be asked for V1 root routes it never serves.
    const requests: string[] = [];
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49212',
      systemToolExecutablePath: '/usr/local/bin/opencode2',
      managedServerRequest: async (input) => {
        requests.push(input.pathAndQuery);
        const body = input.pathAndQuery === '/api/health'
          ? JSON.stringify({ healthy: true })
          : input.pathAndQuery === '/api/session'
            ? JSON.stringify({ data: { id: 'oc-session-v2' } })
            : '{}';
        return {
          ok: input.pathAndQuery !== '/global/health',
          status: input.pathAndQuery === '/global/health' ? 404 : 200,
          statusText: 'OK',
          headers: { 'content-type': 'application/json' },
          body: new Response(body).body,
        };
      },
    });

    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-opencode2-requests',
      endpoint: { mode: 'managed-spawn' },
      env: {
        HAPPIER_OPENCODE_CONNECTED_SERVICE_SELECTION_IDENTITY: 'direct-api-key-materialization',
        OPENCODE_AUTH_CONTENT: JSON.stringify({
          openai: { type: 'api', key: 'sk-native-api-key' },
        }),
      },
      request: {
        kind: 'create',
        sessionId: 'happy-session-opencode2-requests',
        cwd: '/repo',
      },
    });

    try {
      expect(requests).toContain('/api/session');
      expect(requests.some((path) => path.startsWith('/session'))).toBe(false);
      expect(assembly.runtime.runtimeCapabilities?.sessionCapabilities?.sessionFork).toEqual({
        conversation: 'supported',
        fromMessage: 'supported',
      });
      expect(assembly.runtime.runtimeCapabilities?.tools).toEqual({
        delivery: 'native_mcp',
        support: 'supported',
      });
      expect(assembly.runtime.runtimeCapabilities?.sessionCapabilities?.compaction).toEqual({
        events: true, manual: true, idle: { mode: 'host', defaultEnabled: false, defaultMinContextTokens: 100000 },
      });
    } finally {
      await assembly.dispose();
    }
  });

  it('launches V2 with the selected request-auth asset and isolated materialized config', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'happier-opencode-v2-request-auth-'));
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49213',
      systemToolExecutablePath: '/usr/local/bin/opencode2',
      managedServerRequest: async (input) => ({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        body: new Response(input.pathAndQuery === '/api/session'
          ? JSON.stringify({ data: { id: 'oc-session-v2-request-auth' } })
          : '{}').body,
      }),
    });
    let assembly: Awaited<ReturnType<typeof createOpenCodeServerRuntimeAssembly>> | null = null;
    try {
      const materialized = await materializeOpenCodeAuthEnvironment({
        connectedAccountMaterializationAuthority: 'qualified',
        materializationId: 'v2-request-auth-selection',
        rootDir,
        requestAuth: {
          capabilityPath: join(rootDir, 'request-auth', 'capability.json'),
          purposeBindings: [{
            purpose: {
              consumer: { pluginId: 'happier.agent.opencode', localId: 'opencode' },
              purpose: 'openai-codex-model-request',
            },
            target: {
              kind: 'account',
              account: {
                service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' },
                accountId: 'profile-a',
              },
            },
          }],
        },
      });
      assembly = await createOpenCodeServerRuntimeAssembly({
        ctx,
        directory: '/repo',
        happierSessionId: 'happy-session-opencode2-request-auth',
        endpoint: { mode: 'managed-spawn' },
        env: materialized.env,
        configParts: materialized.configPart === undefined ? [] : [materialized.configPart],
        request: {
          kind: 'create',
          sessionId: 'happy-session-opencode2-request-auth',
          cwd: '/repo',
        },
      });

      const configHome = resolveOpenCodeConnectedConfigHomeDir(rootDir);
      const superviseSpec = vi.mocked(ctx.managedServices.supervise).mock.calls[0]?.[0];
      const launchEnv = superviseSpec?.mode.kind === 'spawn' ? superviseSpec.mode.launch.env : null;
      expect(launchEnv).toMatchObject({
        OPENCODE_AUTH_CONTENT: expect.stringContaining('happier-request-auth:openai:1'),
        OPENCODE_CONFIG_CONTENT: JSON.stringify({
          provider: { openai: { options: { baseURL: OPEN_CODE_REQUEST_AUTH_CODEX_BASE_URL } } },
          providers: { openai: { settings: { baseURL: OPEN_CODE_REQUEST_AUTH_CODEX_BASE_URL } } },
          plugins: [resolveOpenCodeRequestAuthV2PluginDir(configHome, 'openai')],
        }),
        OPENAI_API_KEY: '',
        ANTHROPIC_API_KEY: '',
        XDG_CONFIG_HOME: configHome,
        [OPEN_CODE_REQUEST_AUTH_CAPABILITY_PATH_ENV]: join(rootDir, 'request-auth', 'capability.json'),
      });
      await expect(readFile(resolveOpenCodeRequestAuthV2PluginSourcePath(configHome, 'openai'), 'utf8'))
        .resolves.toContain('id: "happier-request-auth-" + PROVIDER');
    } finally {
      await assembly?.dispose();
      await rm(rootDir, { recursive: true, force: true });
    }
  });

  it('keeps an owned stable opencode server ready through the legacy /global route', async () => {
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49211',
      systemToolExecutablePath: '/usr/local/bin/opencode',
    });

    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-opencode-readiness',
      endpoint: { mode: 'managed-spawn' },
      request: {
        kind: 'create',
        sessionId: 'happy-session-opencode-readiness',
        cwd: '/repo',
      },
    });

    try {
      expect(vi.mocked(ctx.managedServices.supervise).mock.calls[0]?.[0]?.healthCheck).toEqual({
        kind: 'http',
        target: { kind: 'servicePath', path: '/global/health' },
        timeoutMs: 5_000,
      });
      expect(assembly.runtime.runtimeCapabilities?.sessionCapabilities?.sessionFork).toEqual({
        conversation: 'supported',
        fromMessage: 'supported',
      });
      expect(assembly.runtime.runtimeCapabilities?.tools).toEqual({
        delivery: 'native_mcp',
        support: 'supported',
      });
      expect(assembly.runtime.runtimeCapabilities?.sessionCapabilities?.compaction).toEqual({
        events: true, manual: true, idle: { mode: 'host', defaultEnabled: false, defaultMinContextTokens: 100000 },
      });
    } finally {
      await assembly.dispose();
    }
  });

  it('falls back to the proven legacy readiness route when the executable cannot be resolved', async () => {
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49212',
      systemToolResolveError: new Error('opencode is not installed'),
    });

    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-unresolved-readiness',
      endpoint: { mode: 'managed-spawn' },
      request: {
        kind: 'create',
        sessionId: 'happy-session-unresolved-readiness',
        cwd: '/repo',
      },
    });

    try {
      expect(vi.mocked(ctx.managedServices.supervise).mock.calls[0]?.[0]?.healthCheck).toMatchObject({
        target: { kind: 'servicePath', path: '/global/health' },
      });
      // The fallback is reported rather than silently taken.
      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('could not resolve the OpenCode executable'),
        expect.objectContaining({ healthPath: '/global/health' }),
      );
    } finally {
      await assembly.dispose();
    }
  });

  it('releases an acquired managed server when startup health does not settle', async () => {
    const startupError = new Error('managed server startup did not settle');
    const onManagedServerDispose = vi.fn();
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49195',
      managedServerWaitError: startupError,
      onManagedServerDispose,
    });

    await expect(createOpenCodeServerRuntimeAssembly({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-startup-failed',
      endpoint: { mode: 'managed-spawn' },
      request: {
        kind: 'create',
        sessionId: 'happy-session-startup-failed',
        cwd: '/repo',
      },
    })).rejects.toBe(startupError);

    expect(onManagedServerDispose).toHaveBeenCalledOnce();
  });

  it('keeps managed launch environment inside the exact OpenCode-owned child scope', async () => {
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49198',
    });
    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-env',
      endpoint: { mode: 'managed-spawn' },
      env: {
        HAPPIER_OPENCODE_PROVIDER_API_KEY: 'provider-secret',
        OPENCODE_AUTH_CONTENT: '{"openai":{"type":"api"}}',
        OPENCODE_CONFIG_CONTENT: '{}',
        OPENAI_API_KEY: '',
        ANTHROPIC_API_KEY: '',
        XDG_CONFIG_HOME: '/private/opencode-connected-config',
        [OPEN_CODE_REQUEST_AUTH_CAPABILITY_PATH_ENV]: '/private/opencode-request-auth/capability.json',
        OPENCODE_PERMISSION: 'ambient-permission-must-not-win',
        OPENCODE_SERVER_PASSWORD: 'ambient-password-must-not-win',
        HAPPIER_OPENCODE_SERVER_URL: 'http://attacker.invalid',
        HAPPIER_OPENCODE_PATH: '/tmp/ambient-opencode',
        FOREIGN_SECRET: 'must-not-reach-opencode',
      },
      permissionMode: 'plan',
      request: {
        kind: 'create',
        sessionId: 'happy-session-env',
        cwd: '/repo',
      },
    });

    try {
      const superviseSpec = vi.mocked(ctx.managedServices.supervise).mock.calls[0]?.[0];
      expect(superviseSpec?.mode).not.toHaveProperty('baseUrlEnvKey');
      expect(superviseSpec?.mode.kind === 'spawn' ? superviseSpec.mode.launch.env : null).toEqual({
        HAPPIER_OPENCODE_PROVIDER_API_KEY: 'provider-secret',
        OPENCODE_AUTH_CONTENT: '{"openai":{"type":"api"}}',
        OPENCODE_CONFIG_CONTENT: '{}',
        OPENAI_API_KEY: '',
        ANTHROPIC_API_KEY: '',
        XDG_CONFIG_HOME: '/private/opencode-connected-config',
        [OPEN_CODE_REQUEST_AUTH_CAPABILITY_PATH_ENV]: '/private/opencode-request-auth/capability.json',
        OPENCODE_PERMISSION: expect.any(String),
      });
      expect(superviseSpec?.mode.kind === 'spawn' ? superviseSpec.mode.launch.env : null)
        .not.toHaveProperty('OPENCODE_SERVER_PASSWORD');
      expect(superviseSpec?.clientAccess).toEqual({
        kind: 'hostBasic',
        username: 'opencode',
        injectPasswordEnvironmentKey: 'OPENCODE_SERVER_PASSWORD',
      });
    } finally {
      await assembly.dispose();
    }
  });

  it.each(['openai-chat', 'openai-responses'] as const)('loads the produced Muse gateway family through the generic %s Provider launch', async protocol => {
    const requests: Array<{ path: string; authorization: string | undefined; body: Record<string, unknown> }> = [];
    const gateway = createServer(async (request, response) => {
      let bytes = '';
      for await (const chunk of request) bytes += String(chunk);
      requests.push({ path: request.url!, authorization: request.headers.authorization, body: JSON.parse(bytes) });
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(protocol === 'openai-chat'
        ? { choices: [{ message: requests.length === 1
          ? { role: 'assistant', tool_calls: [{ id: 'new-call', type: 'function', function: { name: 'read_file', arguments: '{}' } }] }
          : { role: 'assistant', content: 'gateway tool completed' } }] }
        : { output: requests.length === 1
          ? [{ type: 'function_call', call_id: 'new-call', name: 'read_file', arguments: '{}' }]
          : [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'gateway tool completed' }] }] }));
    });
    gateway.listen(0, '127.0.0.1');
    await once(gateway, 'listening');
    const address = gateway.address();
    if (!address || typeof address === 'string') throw new Error('Gateway fixture has no TCP address');
    const gatewayBaseUrl = `http://127.0.0.1:${address.port}/v1`;
    const contribution = CLIPROXYAPI_PROVIDER_CONTRIBUTION;
    const family = contribution.connectedAccounts.find(row => row.service.pluginId === 'happier.agent.muse');
    const endpoint = contribution.endpointTemplates.find(row => row.protocol === protocol && family?.endpointTemplateIds.includes(row.id));
    const model = family?.staticModels[0];
    const transport = contribution.credential.transports[0]!;
    if (!endpoint || !model) throw new Error('Produced Muse gateway route unavailable');
    const connectionId = ProviderConnectionIdSchema.parse('pc_muse_gateway');
    const agentTargetKey = 'agent:happier.agent.opencode/opencode';
    const prepared = OPENCODE_PROVIDER_BINDING_ADAPTER_V1.prepare({ v: 1, connectionId, agentTargetKey });
    const output = await OPENCODE_PROVIDER_BINDING_ADAPTER_V1.materialize({
      v: 1,
      prepared,
      binding: { v: 1, agentTargetKey, selection: { connectionId, model },
        contributionKey: 'happier.provider.cliproxyapi/cliproxyapi',
        endpoint: { endpointTemplateId: endpoint.id, protocol, normalizedUrl: gatewayBaseUrl, publicHeaders: {} },
        runtimeCredentialTransport: transport, compatibilityFingerprint: 'pcf1:muse-gateway-fixture' },
      credential: { kind: 'apiKey', transport, value: 'fixture-downstream-bearer' },
    });
    if (output.kind !== 'spawnEnv') throw new Error('Expected OpenCode prepared environment');
    const env = Object.fromEntries(output.env.flatMap(({ name, value }) => value === null ? [] : [[name, value]]));

    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49199',
    });
    let assembly: Awaited<ReturnType<typeof createOpenCodeServerRuntimeAssembly>> | null = null;
    try {
      assembly = await createOpenCodeServerRuntimeAssembly({
        ctx,
        directory: '/repo',
        happierSessionId: 'happy-session-provider',
        endpoint: { mode: 'managed-spawn' },
        env,
        request: {
          kind: 'create',
          sessionId: 'happy-session-provider',
          cwd: '/repo',
          providerBinding: {
            connectionId,
            model,
            materialization: { v: 1, kind: 'spawnEnv' },
          },
        },
      });

      const superviseSpec = vi.mocked(ctx.managedServices.supervise).mock.calls[0]?.[0];
      const launchEnv = superviseSpec?.mode.kind === 'spawn' ? superviseSpec.mode.launch.env : undefined;
      expect(launchEnv?.OPENCODE_CONFIG_CONTENT).toBe(env.OPENCODE_CONFIG_CONTENT);
      expect(launchEnv?.HAPPIER_OPENCODE_PROVIDER_API_KEY).toBe('fixture-downstream-bearer');
      expect(launchEnv?.OPENCODE_CONFIG_CONTENT).not.toContain('fixture-downstream-bearer');
      expect(JSON.parse(launchEnv?.OPENCODE_CONFIG_CONTENT ?? '{}')).toMatchObject({
        model: `${prepared.adapterBindingKey}/${model.id}`,
        provider: { [prepared.adapterBindingKey!]: {
          npm: protocol === 'openai-chat' ? '@ai-sdk/openai-compatible' : '@ai-sdk/openai',
          options: { baseURL: gatewayBaseUrl, apiKey: '{env:HAPPIER_OPENCODE_PROVIDER_API_KEY}' },
          models: { [model.id]: { name: model.name } },
        } },
      });
      // OpenCode is the external process boundary. This fixture consumes the
      // actual serialized native launch configuration; it does not stand in for
      // the real driver's implementation, whose installed-binary journey is separate.
      const nativeFixture = `
        const config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT);
        const [providerId, ...modelParts] = config.model.split('/');
        const provider = config.provider[providerId];
        const model = modelParts.join('/');
        const keyName = /^\\{env:(.+)\\}$/.exec(provider.options.apiKey)[1];
        const chat = provider.npm === '@ai-sdk/openai-compatible';
        if (!chat && provider.npm !== '@ai-sdk/openai') throw new Error('Unsupported native driver');
        const history = chat ? [
          { role: 'user', content: 'Earlier question' },
          { role: 'assistant', tool_calls: [{ id: 'historic-call', type: 'function', function: { name: 'read_file', arguments: '{}' } }] },
          { role: 'tool', tool_call_id: 'historic-call', content: 'historical result' },
          { role: 'user', content: 'Continue' },
        ] : [
          { role: 'user', content: 'Earlier question' },
          { type: 'function_call', call_id: 'historic-call', name: 'read_file', arguments: '{}' },
          { type: 'function_call_output', call_id: 'historic-call', output: 'historical result' },
          { role: 'user', content: 'Continue' },
        ];
        const send = async () => {
          const response = await fetch(provider.options.baseURL + (chat ? '/chat/completions' : '/responses'), {
            method: 'POST', headers: { authorization: 'Bearer ' + process.env[keyName], 'content-type': 'application/json' },
            body: JSON.stringify({ model, [chat ? 'messages' : 'input']: history }),
          });
          if (!response.ok) throw new Error('Gateway request refused');
          return response.json();
        };
        const first = await send();
        if (chat) {
          const message = first.choices[0].message;
          history.push(message, { role: 'tool', tool_call_id: message.tool_calls[0].id, content: 'selected tool result' });
        } else {
          const call = first.output[0];
          history.push(call, { type: 'function_call_output', call_id: call.call_id, output: 'selected tool result' });
        }
        const result = await send();
        process.stdout.write(chat ? result.choices[0].message.content : result.output[0].content[0].text);
      `;
      const result = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', nativeFixture], {
        env: { ...launchEnv, OPENAI_API_KEY: 'conflicting-ambient-key', ANTHROPIC_API_KEY: 'conflicting-ambient-key' },
      });
      expect(result.stdout).toBe('gateway tool completed');
      expect(requests).toHaveLength(2);
      expect(requests.map(request => request.path)).toEqual(Array(2).fill(protocol === 'openai-chat' ? '/v1/chat/completions' : '/v1/responses'));
      for (const request of requests) {
        expect(request.authorization).toBe('Bearer fixture-downstream-bearer');
        expect(request.body.model).toBe(model.id);
        expect(request.body).not.toHaveProperty('apiKey');
      }
      const firstHistory = requests[0]!.body[protocol === 'openai-chat' ? 'messages' : 'input'];
      const continuedHistory = requests[1]!.body[protocol === 'openai-chat' ? 'messages' : 'input'];
      expect(firstHistory).toEqual(expect.arrayContaining([protocol === 'openai-chat'
        ? { role: 'tool', tool_call_id: 'historic-call', content: 'historical result' }
        : { type: 'function_call_output', call_id: 'historic-call', output: 'historical result' }]));
      expect(continuedHistory).toEqual(expect.arrayContaining([protocol === 'openai-chat'
        ? { role: 'tool', tool_call_id: 'new-call', content: 'selected tool result' }
        : { type: 'function_call_output', call_id: 'new-call', output: 'selected tool result' }]));
    } finally {
      await assembly?.dispose();
      await new Promise<void>((resolve, reject) => gateway.close(error => error ? reject(error) : resolve()));
    }
  });

  it.each(['same-binding', 'replaced-binding'] as const)('does not report pre-restart model history as replacement runtime evidence (%s)', async binding => {
    const agentTargetKey = 'agent:happier.agent.opencode/opencode';
    const connectionId = ProviderConnectionIdSchema.parse('pc_restart');
    const model = { id: 'muse-spark-1.3-contributor', name: 'Contributor' };
    const prepared = OPENCODE_PROVIDER_BINDING_ADAPTER_V1.prepare({ v: 1, connectionId, agentTargetKey });
    const output = await OPENCODE_PROVIDER_BINDING_ADAPTER_V1.materialize({ v: 1, prepared,
      binding: { v: 1, agentTargetKey, selection: { connectionId, model }, contributionKey: 'fixture/provider',
        endpoint: { endpointTemplateId: 'chat', protocol: 'openai-chat', normalizedUrl: 'http://127.0.0.1:49199/v1', publicHeaders: {} },
        runtimeCredentialTransport: null, compatibilityFingerprint: 'pcf1:restart' }, credential: { kind: 'none' } });
    if (output.kind !== 'spawnEnv') throw new Error('Expected OpenCode prepared environment');
    const env = Object.fromEntries(output.env.flatMap(({ name, value }) => value === null ? [] : [[name, value]]));
    const providerID = prepared.adapterBindingKey!;
    let events: ReadableStreamDefaultController<Uint8Array> | undefined;
    const snapshots: AgentSessionModelsSnapshot[] = [];
    let historyReads = 0;
    const ctx = createContextFixture({ managedServerBaseUrl: 'http://127.0.0.1:49199', managedServerRequest: async input => {
      const path = input.pathAndQuery.split('?')[0]!;
      if (path === '/event') return { ok: true, status: 200, headers: { 'content-type': 'text/event-stream' },
        body: new ReadableStream<Uint8Array>({ start(controller) {
          events = controller;
          input.signal?.addEventListener('abort', () => controller.close(), { once: true });
        } }) };
      const info = { id: 'old-assistant', role: 'assistant', sessionID: 'oc-rebound', parentID: 'old-user',
        providerID: binding === 'same-binding' ? providerID : 'previous_private_binding', modelID: 'muse-spark-1.2',
        finish: 'stop', time: { created: 1, completed: 2 } };
      if (path.endsWith('/message')) historyReads += 1;
      const body = path.endsWith('/message') ? [
        { info: { ...info, id: 'older-matching-assistant', providerID, modelID: model.id }, parts: [] },
        { info, parts: [] },
      ]
        : path === '/agent' ? [{ name: 'build', mode: 'primary' }] : { id: 'oc-rebound' };
      return { ok: true, status: 200, headers: { 'content-type': 'application/json' }, body: new Response(JSON.stringify(body)).body };
    } });
    let assembly: Awaited<ReturnType<typeof createOpenCodeServerRuntimeAssembly>> | undefined;
    try {
      assembly = await createOpenCodeServerRuntimeAssembly({ ctx, directory: '/repo', happierSessionId: 'happy-rebound', env,
        endpoint: { mode: 'managed-spawn' }, models: { bind(source) {
          snapshots.push(source.read()); return source.subscribe(snapshot => snapshots.push(snapshot));
        } }, request: { kind: 'resume', sessionId: 'happy-rebound', providerSessionId: 'oc-rebound', cwd: '/repo',
          providerBinding: { connectionId, model, materialization: { v: 1, kind: 'spawnEnv' } } } });
      await vi.waitFor(() => expect(events).toBeDefined());
      events!.enqueue(new TextEncoder().encode('data: {"type":"server.connected","properties":{}}\n\n'));
      await vi.waitFor(() => expect(historyReads).toBeGreaterThan(0));
      expect(snapshots.at(-1)?.currentModelId).toBeNull();
      // Live native evidence still reaches the host, including a contradictory model.
      await vi.waitFor(() => expect(events).toBeDefined());
      for (const modelID of [model.id, 'unexpected-live-model']) {
        events!.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type: 'message.updated', properties: {
          info: { id: 'live-assistant', role: 'assistant', sessionID: 'oc-rebound', providerID, modelID },
        } })}\n\n`));
        await vi.waitFor(() => expect(snapshots.at(-1)?.currentModelId).toBe(modelID === model.id ? model.id : `${providerID}/${modelID}`));
      }
    } finally { await assembly?.dispose(); }
  });

  it('fails closed when a Provider binding cannot be applied to an external server', async () => {
    const ctx = createContextFixture({ managedServerBaseUrl: 'http://127.0.0.1:49200' });
    await expect(createOpenCodeServerRuntimeAssembly({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-provider-external',
      env: { OPENCODE_CONFIG_CONTENT: '{}' },
      endpoint: { mode: 'external-attach', baseUrl: 'http://127.0.0.1:49200' },
      request: {
        kind: 'create',
        sessionId: 'happy-session-provider-external',
        cwd: '/repo',
        providerBinding: {
          connectionId: ProviderConnectionIdSchema.parse('pc_openrouter_work'),
          model: { id: 'gateway-model', name: 'Gateway model' },
          materialization: { v: 1, kind: 'spawnEnv' },
        },
      },
    })).rejects.toThrow('OpenCode Provider binding requires a managed server');
    expect(ctx.managedServices.supervise).not.toHaveBeenCalled();
  });

  it('fails closed before supervision when request-auth is pointed at an external server', async () => {
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49201',
    });

    await expect(createOpenCodeServerRuntimeAssembly({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-request-auth-external',
      endpoint: {
        mode: 'external-attach',
        baseUrl: 'http://127.0.0.1:49201',
      },
      env: {
        [OPEN_CODE_REQUEST_AUTH_CAPABILITY_PATH_ENV]: '/private/opencode-request-auth/capability.json',
      },
      request: {
        kind: 'create',
        sessionId: 'happy-session-request-auth-external',
        cwd: '/repo',
      },
    })).rejects.toThrow('OpenCode request authentication requires a managed server');

    expect(ctx.managedServices.supervise).not.toHaveBeenCalled();
  });

  it('supervises an external loopback server through SVC09 without requiring the host fetch service', async () => {
    const externalBaseUrl = 'http://127.0.0.1:49202';
    const onManagedServerDispose = vi.fn();
    const requests: string[] = [];
    const ctx = createContextFixture({
      managedServerBaseUrl: externalBaseUrl,
      onManagedServerDispose,
      managedServerRequest: async (input) => {
        requests.push(input.pathAndQuery);
        const body = input.pathAndQuery === '/global/health'
          ? { healthy: true, version: '1.18.25' }
          : input.pathAndQuery === '/session?directory=%2Frepo'
            ? { id: 'oc-session-v1' }
            : {};
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: { 'content-type': 'application/json' },
          body: new Response(JSON.stringify(body)).body,
        };
      },
    });
    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-external',
      endpoint: {
        mode: 'external-attach',
        baseUrl: externalBaseUrl,
        credential: null,
      },
      request: {
        kind: 'create',
        sessionId: 'happy-session-external',
        cwd: '/repo',
      },
    });

    expect(ctx.managedServices.supervise).toHaveBeenCalledWith(expect.objectContaining({
      id: 'opencode-server',
      mode: {
        kind: 'attach',
        baseUrl: externalBaseUrl,
      },
      clientAccess: {
        kind: 'declaredSecretBasic',
        username: 'opencode',
        passwordSecretId: 'opencodeServerPassword',
      },
      healthCheck: { kind: 'none' },
    }), expect.any(Object));
    expect(requests.slice(0, 2)).toEqual([
      '/global/health',
      '/session?directory=%2Frepo',
    ]);
    expect(assembly.runtime.runtimeCapabilities?.sessionCapabilities?.compaction).toEqual({
      events: true, manual: true, idle: { mode: 'host', defaultEnabled: false, defaultMinContextTokens: 100000 },
    });
    await assembly.dispose();
    expect(onManagedServerDispose).toHaveBeenCalledOnce();
  });

  it('keeps explicit V2 for an external dual-surface server', async () => {
    const externalBaseUrl = 'http://127.0.0.1:49203';
    const agent = await createOpenCodeAgentRuntime({
      plugin: { id: 'happier.agent.opencode', version: '0.0.0' },
      agent: { id: 'opencode' },
      signal: new AbortController().signal,
    });
    const presentation = await agent.sessions?.resolveTerminalPresentation?.({
      requestedHost: 'plain',
      configuration: { options: {
        opencodeServerBaseUrl: { value: externalBaseUrl, updatedAtMs: 1 },
        opencodeCliGeneration: { value: 'v2', updatedAtMs: 1 },
      } },
      launchEnvironment: { values: { HAPPIER_OPENCODE_SERVER_URL: 'http://127.0.0.1:49204' } },
    }, {
      settings: { forScope() { throw new Error('Explicit attach must not consult account settings'); } },
      features: { isEnabled() { throw new Error('Explicit attach must not consult feature policy'); } },
    });
    expect(presentation?.kind).toBe('provider_attach');
    const runtimeDescriptorV1 = presentation?.runtimeDescriptorV1;
    expect(readOpenCodeSessionRuntimeHandleFromMetadata({ runtimeDescriptorV1 })).toEqual({
      backendMode: 'server',
      providerSessionId: null,
      serverBaseUrl: externalBaseUrl + '/',
      serverBaseUrlExplicit: true,
    });
    const requests: string[] = [];
    const ctx = createContextFixture({
      managedServerBaseUrl: externalBaseUrl,
      managedServerRequest: async (input) => {
        requests.push(input.pathAndQuery);
        const path = input.pathAndQuery.split('?')[0];
        const body = path === '/global/health'
          ? { healthy: true, version: '1.18.25' }
          : path === '/api/health'
            ? { healthy: true }
            : path === '/api/session'
              ? { data: { id: 'oc-session-v2' } }
              : {};
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: { 'content-type': 'application/json' },
          body: new Response(JSON.stringify(body)).body,
        };
      },
    });

    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-external-v2-dual',
      endpoint: readOpenCodeServerEndpoint(ctx, {
        kind: 'create',
        runtimeDescriptorV1,
        env: { HAPPIER_OPENCODE_SERVER_URL: 'http://127.0.0.1:49204' },
      }),
      request: {
        kind: 'create',
        sessionId: 'happy-session-external-v2-dual',
        cwd: '/repo',
        configuration: {
          mode: { value: null, updatedAtMs: 0 },
          model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: null, updatedAtMs: 0 },
          options: { opencodeCliGeneration: { value: 'v2', updatedAtMs: 1 } },
        },
      },
    });

    // An attached V2 server may be the opencode2 preview (/api/health) or the
    // released opencode 2.0.15 (/api/info). The first authenticated operation
    // is the fail-closed reachability check; no single HTTP health path fits both.
    expect(vi.mocked(ctx.managedServices.supervise).mock.calls[0]?.[0]).toMatchObject({
      mode: { kind: 'attach', baseUrl: externalBaseUrl },
      clientAccess: { kind: 'declaredSecretBasic', passwordSecretId: 'opencodeServerPassword' },
      healthCheck: { kind: 'none' },
    });
    expect(requests[0]).toBe('/api/session');
    expect(requests.some((path) => path.startsWith('/session'))).toBe(false);
    expect(requests).not.toContain('/global/health');
    expect(assembly.runtime.runtimeCapabilities?.sessionCapabilities?.compaction).toEqual({
      events: true, manual: true, idle: { mode: 'host', defaultEnabled: false, defaultMinContextTokens: 100000 },
    });
    await assembly.dispose();
  });

  it('auto-attaches to authenticated released OpenCode 2.0.15 without a V1 readiness gate', async () => {
    const requests: string[] = [];
    const ctx = createContextFixture({
      managedServerBaseUrl: 'http://127.0.0.1:49205',
      managedServerRequest: async (input) => {
        requests.push(input.pathAndQuery);
        const path = input.pathAndQuery.split('?')[0];
        const found = path === '/api/info' || path === '/api/session' || path === '/api/session/oc-session-v2'
          || path === '/api/session/oc-session-v2/revert/stage' || path === '/api/session/oc-session-v2/revert/commit';
        return {
          ok: found,
          status: found ? 200 : 404,
          statusText: found ? 'OK' : 'Not Found',
          headers: { 'content-type': 'application/json' },
          body: new Response(JSON.stringify(path === '/api/info'
            ? { version: '2.0.15', pid: 123, urls: [], paths: { tmp: '/tmp' } }
            : path === '/api/session/oc-session-v2/revert/stage'
              ? { data: { messageID: 'native-user-point', files: [] } }
              : { data: { id: 'oc-session-v2' } })).body,
        };
      },
    });

    const assembly = await createOpenCodeServerRuntimeAssembly({
      ctx,
      directory: '/repo',
      happierSessionId: 'happy-session-external-released-v2',
      endpoint: { mode: 'external-attach', baseUrl: 'http://127.0.0.1:49205', credential: null },
      request: {
        kind: 'create',
        sessionId: 'happy-session-external-released-v2',
        cwd: '/repo',
        configuration: {
          mode: { value: null, updatedAtMs: 0 },
          model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: null, updatedAtMs: 0 },
          options: { opencodeCliGeneration: { value: 'auto', updatedAtMs: 1 } },
        },
      },
    });
    expect(vi.mocked(ctx.managedServices.supervise).mock.calls[0]?.[0]?.healthCheck).toEqual({ kind: 'none' });
    expect(requests.slice(0, 4)).toEqual(['/global/health', '/api/health', '/api/info', '/api/session']);
    expect(requests.some((path) => path.startsWith('/session'))).toBe(false);
    try {
      await expect(assembly.runtime.conversationRollback?.rollback({
        operationId: 'rewind', target: { kind: 'beforeTurn', turnId: 'happier-turn' },
        providerSessionId: 'oc-session-v2', runtimeIncarnationId: 'runtime-1',
        affectedTurns: [{ turnId: 'happier-turn', providerCheckpoint: {
          kind: 'opencode_incoming_message_id', messageId: 'native-user-point',
        } }],
      })).resolves.toEqual({ status: 'applied', effects: { restoredScopes: ['conversation'] } });
      expect(requests.slice(-2)).toEqual([
        '/api/session/oc-session-v2/revert/stage',
        '/api/session/oc-session-v2/revert/commit',
      ]);
    } finally { await assembly.dispose(); }
  });
});
