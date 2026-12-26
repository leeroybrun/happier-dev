import { describe, expect, it, vi } from 'vitest';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AgentSessionRuntimeEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import { createOpenCodeServerClient } from '../../../../../../../packages/plugins/opencode/src/agent/runtime/server/openCodeServerClient';
import { createOpenCodeServerTransport } from '../../../../../../../packages/plugins/opencode/src/agent/runtime/server/transport';
import { createOpenCodeServerRuntime } from '../../../../../../../packages/plugins/opencode/src/agent/runtime/server/runtime';
import { createOpenCodeSessionRuntime } from '../../../../../../../packages/plugins/opencode/src/agent/runtime/server/sessionRuntime';
import { createContextFixture, managedServiceHandle } from '../../../../../../../packages/plugins/opencode/src/agent/runtime/server/assembly.managedServices.testkit';
import { openCodeTranscriptIdentityCodec } from '../../../../../../../packages/plugins/opencode/src/agent/runtime/server/transcript/committedIdentities';
import { createBoundTranscriptIdentityReconciler } from './reconcileSourceIdentities';
import { fetchCommittedTranscriptIdentitySnapshot } from '@/api/session/transcriptQueries';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { encodeBase64, encrypt } from '@/api/encryption';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { publishRuntimeSessionEvent } from './publishRuntimeSessionEvent';
import { createOpenCodeHappierAuthoredProviderUserMessageIds } from '../../../../../../../packages/plugins/opencode/src/agent/runtime/server/happierAuthoredProviderUserMessages';
import { buildOpenCodeRuntimeTranscriptLocalId } from '../../../../../../../packages/plugins/opencode/src/agent/runtime/server/transcript/identity';
import { fetchCommittedTranscriptLocalIdBaseline } from '@/api/session/transcriptQueries';
import { createKeyedStreamedTranscriptBridge } from '@/api/session/createKeyedStreamedTranscriptBridge';
import { createRuntimeTranscriptProjector, type RuntimeTranscriptProjectionSession } from './projectRuntimeTranscriptEvent';
import { createRuntimeFailureTranscriptProjector } from './runtimeFailureTranscript';

describe('OpenCode native transcript order', () => {
  it.each(['slow', 'instant', 'tool', 'quota', 'multipart-v1', 'happier'] as const)('stores input before %s output', async (scenario) => {
    const dialect = scenario === 'multipart-v1' ? 'v1' : 'v2';
    const sessionId = 'happy_native';
    const providerSessionId = 'ses_native';
    const user = (id: string, text: string, created: number) => ({
      id, type: 'user', sessionID: providerSessionId, text, time: { created },
    });
    const messages = new Map<string, unknown>([['existing', dialect === 'v2' ? user('existing', 'earlier prompt', 1)
      : { info: { ...user('existing', 'earlier prompt', 1), role: 'user' }, parts: [{ type: 'text', text: 'earlier prompt' }] }]]);
    const stored = new Map<string, { role: 'user' | 'agent'; text: string }>();
    const liveOrder: string[] = [];
    const messageReads: string[] = [];
    const baseUrl = 'http://127.0.0.1:8000';
    const ctx = createContextFixture({ managedServerBaseUrl: baseUrl });
    const session: RuntimeTranscriptProjectionSession = {
      sessionId,
      enqueueUserTextMessageCommitted: async (text, { localId }) => {
        liveOrder.push(text);
        stored.set(localId, { role: 'user', text });
        return { persisted: true, delivered: true };
      },
      enqueueAgentMessageCommitted: async (_provider, body, { localId }) => {
        stored.set(localId, { role: 'agent', text: body.type === 'message' ? String(body.message) : body.type });
        return { persisted: true, delivered: true };
      },
      sendAgentMessageEphemeral: (_provider, body) => {
        if (body.type === 'message') liveOrder.push(String(body.message));
        return { accepted: true, epoch: 0 };
      },
    };
    const encoder = new TextEncoder();
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const publish = (type: string, data: unknown = {}) => {
      const event = dialect === 'v2' ? { type, location: { directory: '/repo' }, data } : { type, properties: data };
      stream.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
    };
    const transport = createOpenCodeServerTransport({ managedService: managedServiceHandle({ baseUrl, request: async request => {
      const { pathname } = new URL(request.pathAndQuery, baseUrl);
      if (pathname === '/api/event' || pathname === '/event') {
        return { ok: true, status: 200, statusText: 'OK', headers: { 'content-type': 'text/event-stream' },
          body: new ReadableStream({ start(controller) { stream = controller; publish('server.connected'); } }) };
      }
      const messageId = pathname.split('/message/')[1];
      if (messageId) messageReads.push(messageId);
      if (request.method === 'POST' && pathname.endsWith('/prompt') && request.body) {
        const prompt = JSON.parse(new TextDecoder().decode(request.body)) as { text: string };
        const id = 'host-provider-user';
        messages.set(id, user(id, prompt.text, Date.now()));
        publish('session.inbox.delivered', { sessionID: providerSessionId, inboxID: id });
        return { ok: true, status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' },
          body: new Response(JSON.stringify({ data: { id } })).body };
      }
      const data = pathname === '/api/session' || pathname === '/session' ? { id: providerSessionId }
        : messageId ? messages.get(messageId)
        : pathname.endsWith('/message') ? [...messages.values()]
        : pathname.endsWith('/active') ? {}
        : pathname === '/api/plugin' ? [{ id: 'models-dev' }] : [];
      return { ok: true, status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' },
        body: new Response(JSON.stringify(dialect === 'v2' ? { data } : data)).body };
    } }) });
    const client = createOpenCodeServerClient({ directory: '/repo', dialect, transport });
    const operations = createOpenCodeServerRuntime({ ctx, directory: '/repo', happierSessionId: sessionId, client, dialect,
      mcpRegistration: Promise.resolve({ requiredHappier: { status: 'ready' }, registeredServers: [] }),
      mcpProjection: { registrations: [], requiredHappierServerName: null, requiredHappierConfigurationPresent: false } });
    const runtime = createOpenCodeSessionRuntime({ operations, request: { kind: 'create', sessionId, cwd: '/repo' },
      disposeOperations: () => operations.resetOrDisposeRuntime(),
      runtimeCapabilities: {
        sessionCapabilities: { sessionListing: 'supported', sessionFork: { conversation: 'supported', fromMessage: 'unsupported' },
          sessionRollback: { conversation: 'unsupported' }, usageLimitRecovery: { checkNow: 'unsupported' }, compaction: { events: true, manual: true } },
        tools: { delivery: 'native_mcp', support: 'supported' },
      } });
    const bridge = createKeyedStreamedTranscriptBridge({ provider: 'opencode', createSessionForStream: () => session,
      initialCheckpointDelayMs: null, checkpointIntervalMs: null, checkpointMinChars: null,
      liveSnapshotIntervalMs: null, liveSnapshotMinChars: null });
    const project = createRuntimeTranscriptProjector();
    const projectFailure = createRuntimeFailureTranscriptProjector({ session, provider: 'opencode', providerName: 'OpenCode' });
    const events: AgentSessionRuntimeEvent[] = [];
    let writes = Promise.resolve();
    runtime.watch(event => {
      events.push(event);
      writes = writes.then(async () => {
        await project({ session, provider: 'opencode', runtimeMessageDeltaBridge: bridge, event });
        await projectFailure(event);
      });
    });
    try {
      await operations.openSession({ kind: 'create' });
      await expect.poll(() => liveOrder).toEqual(['earlier prompt']);
      const emit = (type: string, data: Record<string, unknown> = {}) => publish(type, { sessionID: providerSessionId, ...data });
      const sendNative = (id: string, text: string) => {
        emit('session.inbox.enqueued', { inboxID: id, item: { type: 'user', payload: { text } } });
        messages.set(id, user(id, text, messages.size + 1));
        emit('session.inbox.delivered', { inboxID: id });
        emit('session.execution.started');
      };
      const answer = (id: string, text: string) => emit('session.text.delta', { assistantMessageID: id, ordinal: 0, delta: text });
      if (scenario === 'happier') {
        // The Session send path commits the user input before dispatching it to the agent.
        await session.enqueueUserTextMessageCommitted?.('first prompt', { localId: 'host-input',
          provenance: { kind: 'non_dependent', source: 'external' } });
        await expect(runtime.send({ inputIds: ['host-input'], input: { text: 'first prompt' },
          delivery: { kind: 'newTurn', turnId: 'host-turn' } })).resolves.toMatchObject({ status: 'admitted' });
      }
      if (dialect === 'v1') {
        const info = { id: 'prompt-1', role: 'user', sessionID: providerSessionId, time: { created: 2 } };
        emit('message.updated', { info });
        const parts = ['first', 'prompt'].map((text, index) => ({
          id: `part-${index}`, type: 'text', messageID: info.id, sessionID: providerSessionId, text,
        }));
        for (const part of parts) emit('message.part.updated', { part });
        messages.set(info.id, { info, parts });
        emit('session.status', { status: { type: 'busy' } });
        emit('message.updated', { info: { id: 'answer-1', role: 'assistant', sessionID: providerSessionId, parentID: info.id } });
        emit('message.part.updated', { part: { type: 'text', id: 'answer-part', messageID: 'answer-1', sessionID: providerSessionId, text: '' } });
        emit('message.part.delta', { partID: 'answer-part', messageID: 'answer-1', field: 'text', delta: 'first answer' });
        await expect.poll(() => liveOrder.slice(1)).toEqual(['first\n\nprompt', 'first answer']);
        expect(messageReads).toEqual(['prompt-1']);
        return;
      }
      if (scenario !== 'happier') sendNative('prompt-1', 'first prompt');
      if (scenario === 'tool') {
        emit('session.tool.called', { id: 'call-1', assistantMessageID: 'answer-1', name: 'bash', input: { command: 'pwd' } });
        emit('session.tool.success', { id: 'call-1', assistantMessageID: 'answer-1', name: 'bash', content: [{ type: 'text', text: '/repo' }] });
      }
      answer('answer-1', scenario === 'slow' ? 'first ' : 'first answer');
      if (scenario === 'slow') {
        await expect.poll(() => liveOrder.slice(1)).toEqual(['first prompt', 'first ']);
        answer('answer-1', 'answer');
      }
      messages.set('answer-1', { id: 'answer-1', type: 'assistant', sessionID: providerSessionId,
        parentID: scenario === 'happier' ? 'host-provider-user' : 'prompt-1',
        content: [{ type: 'text', text: 'first answer' }], time: { created: 2, completed: 3 }, finish: 'stop' });
      emit('session.execution.succeeded');
      await expect.poll(() => events.some(event => event.kind === 'turn-complete')).toBe(true);
      await writes;
      const visible = () => [...stored.values()].map(row => row.text);
      if (scenario === 'tool') {
        expect(visible().filter(text => ['first prompt', 'tool-call', 'tool-result'].includes(text)))
          .toEqual(['first prompt', 'tool-call', 'tool-result']);
      }
      if (scenario === 'quota') {
        sendNative('prompt-2', 'second prompt');
        emit('session.execution.failed', { error: { type: 'api', status: 429, message: 'Quota exceeded' } });
        await expect.poll(() => events.some(event => event.kind === 'turn-failed')).toBe(true);
        await writes;
        expect(visible().filter(text => text === 'second prompt' || text === 'turn_failed')).toEqual(['second prompt', 'turn_failed']);
      }
      expect(visible().filter(text => text === 'first prompt' || text === 'first answer')).toEqual(['first prompt', 'first answer']);
      expect(liveOrder.filter(text => text === 'first prompt')).toEqual(['first prompt']);
      if (scenario !== 'happier') expect(messageReads).toEqual(scenario === 'quota' ? ['prompt-1', 'prompt-2'] : ['prompt-1']);
    } finally {
      await runtime.dispose();
      await writes;
    }
  });
});

describe('native cold history reconciliation at the admitted Session scope', () => {
  it.each(['plain', 'e2ee', 'streamed-plain', 'streamed-e2ee', 'opaque-spaces', 'stopped-host', 'stopped-turn', 'moved', 'legacy-incomplete', 'failed-read', 'malformed-native'] as const)('reconciles exact predecessor identities on cold resume (%s)', async (kind) => {
    const streamed = kind.startsWith('streamed-');
    const e2ee = kind.endsWith('e2ee');
    // The answer's last write before its host died, or was stopped, never got its native message id.
    const cutOffState = kind === 'stopped-host' ? 'streaming' : kind === 'stopped-turn' ? 'interrupted' : null;
    const nativeSessionId = kind === 'opaque-spaces' ? ' ses:old ' : 'ses:old';
    const encryptionKey = new Uint8Array(32).fill(7);
    let unavailable = kind === 'failed-read';
    let malformedNative = kind === 'malformed-native';
    let baselineReads = 0;
    // These are the exact correlation fields written by the 0.2 send/import owners,
    // including opaque colons; status rows without correlation are not conversation rows.
    const committed = [
      { id: 'h_user', seq: 4, localId: 'ui-local', createdAt: 1, updatedAt: 1, messageRole: 'user', sidechainId: null,
        content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'ui prompt' } } } },
      { id: 'h_assistant', seq: 3, localId: 'agent-local', createdAt: 2, updatedAt: 2, messageRole: 'agent', sidechainId: null,
        content: { t: 'plain', v: { role: 'agent', content: { type: 'acp', provider: 'opencode', data: { type: 'message', message: 'ui answer' } },
          meta: cutOffState ? { happierStreamSegmentV1: { v: 1, segmentKind: 'assistant', segmentState: cutOffState, segmentLocalId: 'agent-local' } } : streamed ? { happierStreamSegmentV1: { v: 1, segmentKind: 'assistant', segmentState: 'complete', segmentLocalId: 'agent-local',
            sourceMessageId: buildOpenCodeRuntimeTranscriptLocalId(nativeSessionId, 'msg:ui:assistant') } }
            : kind === 'legacy-incomplete' ? {} : { opencodeMessageId: 'msg:ui:assistant', opencodeRemoteSessionId: nativeSessionId } } } },
      ...['user', 'assistant'].map((role, index) => ({ id: `h_imported_${role}`, seq: 2 - index,
        localId: role === 'user' ? kind === 'plain' ? buildOpenCodeRuntimeTranscriptLocalId(nativeSessionId, 'msg:imported:user')
          : `opencode:import:history:${nativeSessionId}:msg:imported:${role}`
          : `opencode:import:v2:${JSON.stringify(['history', nativeSessionId, null, `msg:imported:${role}`])}`, createdAt: 11 + index, updatedAt: 11 + index,
        messageRole: role === 'user' ? 'user' : 'agent', sidechainId: null,
        content: { t: 'plain', v: role === 'user'
          ? { role: 'user', content: { type: 'text', text: 'imported prompt' }, meta: { remoteSessionId: nativeSessionId } }
          : { role: 'agent', content: { type: 'acp', provider: 'opencode', data: { type: 'message', message: 'imported answer' } }, meta: { remoteSessionId: nativeSessionId } } },
      })),
      { id: 'h_status', seq: 0, localId: 'status', createdAt: 1, updatedAt: 1, messageRole: 'agent', sidechainId: null,
        content: { t: 'plain', v: { role: 'agent', content: { type: 'acp', provider: 'opencode', data: { type: 'event', data: { type: 'message', message: 'informational' } } } } } },
    ];
    const sourceId = (group: string, role: string): string => kind === 'opaque-spaces' && group === 'missing'
      ? ` msg:${group}:${role} ` : `msg:${group}:${role}`;
    const messages = ['ui', 'imported', 'missing'].flatMap((group, index) => [
      { id: sourceId(group, 'user'), type: 'user', sessionID: nativeSessionId, text: `${group} prompt`, time: { created: index * 10 + 1 } },
      { id: sourceId(group, 'assistant'), type: 'assistant', sessionID: nativeSessionId, parentID: sourceId(group, 'user'),
        content: [{ id: `part:${group}`, type: 'text', text: `${group} answer` }], time: { created: index * 10 + 2, completed: index * 10 + 3 }, finish: 'stop' },
    ]);
    const stream: { current: ServerResponse | null } = { current: null };
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const path = url.pathname;
      if (path === '/v1/sessions/happy_old/messages') {
        baselineReads += 1;
        if (unavailable) { response.writeHead(503); response.end('private baseline transport failure'); return; }
        const beforeSeq = Number(url.searchParams.get('beforeSeq') ?? Infinity);
        const eligible = committed.filter((row) => row.seq < beforeSeq);
        const page = eligible.slice(0, 2).map((row) => ({ ...row, content: e2ee
          ? { t: 'encrypted', c: encodeBase64(encrypt(encryptionKey, 'dataKey', row.content.v)) } : row.content }));
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ messages: page, hasMore: eligible.length > page.length,
          nextBeforeSeq: page.at(-1)?.seq ?? null, nextAfterSeq: page[0]?.seq ?? null }));
        return;
      }
      if (path === '/api/event') {
        stream.current = response;
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.write('data: {"type":"server.connected","data":{}}\n\n');
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ data: path.endsWith('/message') ? malformedNative ? {} : messages : path.endsWith('/active') ? {}
        : path === '/api/plugin' ? [{ id: 'models-dev' }] : [] }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const fixture = createContextFixture({ managedServerBaseUrl: baseUrl });
    const metadata = { ...createTestMetadata({ flavor: 'opencode' }),
      // A computer the Session moved to has no record of the prompts another computer sent.
      ...(kind === 'legacy-incomplete' || kind === 'moved' || cutOffState ? {} : { opencodeUserMessageIdMapV1: { v: 1, byLocalId: { 'ui-local': 'msg:ui:user' } } }),
    };
    // The previous host saves its own prompt before it sends it; the new host reads that record.
    if (cutOffState) createOpenCodeHappierAuthoredProviderUserMessageIds({ ctx: fixture, readProviderSessionId: () => nativeSessionId })
      .recordPendingPromptAnchor({ text: 'ui prompt', submittedAtMs: 1 });
    const notifications: unknown[] = [];
    // Starts after scope admission. The actual bound owner, ordinary paged reader,
    // encryption/semantic decoder, provider codec and public event projection are real.
    const reconcileSourceIdentities = createBoundTranscriptIdentityReconciler({
      agentId: 'opencode', sessionId: 'happy_old', signal: fixture.abort.signal,
      assertCurrent: () => fixture.abort.signal.throwIfAborted(), readProviderSessionId: () => nativeSessionId,
      readCodec: () => openCodeTranscriptIdentityCodec,
      session: { sessionId: 'happy_old', getMetadataSnapshot: () => metadata,
        fetchCommittedTranscriptIdentitySnapshot: (options) => runWithServerHttpBaseUrl(baseUrl, () => fetchCommittedTranscriptIdentitySnapshot({
          token: 'test-token', sessionId: 'happy_old', ...(e2ee
            ? { encryptionMode: 'e2ee', encryptionKey, encryptionVariant: 'dataKey' } as const : { encryptionMode: 'plain' } as const),
          ...(options?.signal ? { signal: options.signal } : {}),
        })),
      },
    });
    const ctx = { ...fixture, sessions: { ...fixture.sessions, current: { ...fixture.sessions.current,
      transcripts: { reconcileSourceIdentities,
        publishSessionEvent: (event: Parameters<typeof publishRuntimeSessionEvent>[0]['event']) => publishRuntimeSessionEvent({
          agentId: 'opencode', event, session: { sessionId: 'happy_old', enqueueAgentMessageCommitted: async (_provider, body) => {
            // The durable commit transport acknowledgement is the external boundary.
            notifications.push(body); return { persisted: true, delivered: true };
          } },
        }),
      },
    } } };
    const client = createOpenCodeServerClient({ directory: '/repo', dialect: 'v2', transport: createOpenCodeServerTransport({ managedService: managedServiceHandle({ baseUrl, request: async (request) => {
      const response = await fetch(`${baseUrl}${request.pathAndQuery}`, { method: request.method,
        ...(request.body ? { body: Buffer.from(request.body) } : {}), signal: request.signal });
      return { ok: response.ok, status: response.status, statusText: response.statusText, headers: Object.fromEntries(response.headers), body: response.body };
    } }) }) });
    const operations = createOpenCodeServerRuntime({ ctx, directory: '/repo', happierSessionId: 'happy_old', client, dialect: 'v2',
      mcpRegistration: Promise.resolve({ requiredHappier: { status: 'ready' }, registeredServers: [] }),
      mcpProjection: { registrations: [], requiredHappierServerName: null, requiredHappierConfigurationPresent: false } });
    const runtime = createOpenCodeSessionRuntime({ operations,
      request: { kind: 'resume', sessionId: 'happy_old', cwd: '/repo', providerSessionId: nativeSessionId },
      disposeOperations: async () => { await operations.resetOrDisposeRuntime(); },
      runtimeCapabilities: {
        sessionCapabilities: {
          sessionListing: 'supported',
          sessionFork: { conversation: 'supported', fromMessage: 'unsupported' },
          sessionRollback: { conversation: 'unsupported' },
          usageLimitRecovery: { checkNow: 'unsupported' },
          compaction: { events: true, manual: true },
        },
        tools: { delivery: 'native_mcp', support: 'supported' },
      } });
    const events: AgentSessionRuntimeEvent[] = [];
    runtime.watch((event) => events.push(event));
    try {
      if (streamed) {
        const baseline = await runWithServerHttpBaseUrl(baseUrl, () => fetchCommittedTranscriptLocalIdBaseline({
          token: 'test-token', sessionId: 'happy_old', ...(e2ee
            ? { encryptionMode: 'e2ee', encryptionKey, encryptionVariant: 'dataKey' } as const : { encryptionMode: 'plain' } as const),
        }));
        expect(baseline.complete).toBe(true);
        expect(baseline.localIds.has('agent-local')).toBe(true);
        expect(baseline.localIds.has(buildOpenCodeRuntimeTranscriptLocalId(nativeSessionId, 'msg:ui:assistant'))).toBe(true);
      }
      await operations.openSession({ kind: 'resume', providerSessionId: nativeSessionId });
      if (kind === 'malformed-native') {
        await expect.poll(() => vi.mocked(fixture.logger.warn).mock.calls.length > 0).toBe(true);
        expect(events.filter((event) => event.kind === 'transcript-message-committed')).toEqual([]);
        malformedNative = false;
        stream.current?.write(`data: ${JSON.stringify({ type: 'session.execution.succeeded', location: { directory: '/repo' }, data: { sessionID: nativeSessionId } })}\n\n`);
      }
      if (kind === 'failed-read') {
        await expect.poll(() => vi.mocked(fixture.logger.warn).mock.calls).toContainEqual(['opencode_history_reconciliation_incomplete', { phase: 'baseline_read' }]);
        expect(events.filter((event) => event.kind === 'transcript-message-committed')).toEqual([]);
        unavailable = false;
        stream.current?.write(`data: ${JSON.stringify({ type: 'session.execution.succeeded', location: { directory: '/repo' }, data: { sessionID: nativeSessionId } })}\n\n`);
      }
      if (kind === 'legacy-incomplete') {
        await expect.poll(() => notifications).toHaveLength(1);
        expect(events.filter((event) => event.kind === 'transcript-message-committed')).toEqual([]);
        messages.push({ id: 'future-user', type: 'user', sessionID: nativeSessionId, text: 'future prompt', time: { created: 101 } });
        messages.push({ id: 'future-assistant', type: 'assistant', sessionID: nativeSessionId, parentID: 'future-user',
          content: [{ id: 'future-part', type: 'text', text: 'future answer' }], time: { created: 102, completed: 103 }, finish: 'stop' });
        stream.current?.write(`data: ${JSON.stringify({ type: 'session.execution.succeeded', location: { directory: '/repo' }, data: { sessionID: nativeSessionId } })}\n\n`);
        await expect.poll(() => events.filter((event) => event.kind === 'transcript-message-committed')).toEqual([
          expect.objectContaining({ role: 'user', text: 'future prompt' }),
          expect.objectContaining({ role: 'assistant', text: 'future answer' }),
        ]);
        return;
      }
      await expect.poll(() => events.filter((event) => event.kind === 'transcript-message-committed')).toEqual([
        expect.objectContaining({ role: 'user', text: 'missing prompt', messageId: `opencode:${encodeURIComponent(nativeSessionId)}:${encodeURIComponent(sourceId('missing', 'user'))}` }),
        expect.objectContaining({ role: 'assistant', text: 'missing answer', messageId: `opencode:${encodeURIComponent(nativeSessionId)}:${encodeURIComponent(sourceId('missing', 'assistant'))}` }),
      ]);
      stream.current?.write(`data: ${JSON.stringify({ type: 'session.execution.succeeded', location: { directory: '/repo' }, data: { sessionID: nativeSessionId } })}\n\n`);
      expect(events.filter((event) => event.kind === 'transcript-message-committed')).toHaveLength(2);
      expect(notifications).toEqual([]);
      expect(baselineReads).toBeGreaterThan(1);
    } finally {
      await runtime.dispose();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('exact identity scope and predecessor correlation', () => {
  it('does not trust ambiguous legacy local IDs without the exact native SID witness', () => {
    const fact = { sourceMessageId: 'c', role: 'user' as const, localId: 'opencode:a%3Ab:c' };
    const reconcile = (meta: Readonly<Record<string, unknown>>) => openCodeTranscriptIdentityCodec.reconcile({
      providerSessionId: 'a:b', facts: [fact], metadata: {},
      baseline: { complete: true, rows: [{ localId: 'opencode:import:history:a:b:c', role: 'user', meta }] },
    });
    expect(reconcile({ remoteSessionId: 'a' })).toEqual({ committedSourceMessageIds: [], hostAuthoredUserMessageIds: [],
      coverage: { complete: true, unmappedUsers: 0, unmappedAgents: 0 } });
    expect(reconcile({})).toMatchObject({ committedSourceMessageIds: [], coverage: { complete: false, unmappedUsers: 1 } });
    expect(reconcile({ remoteSessionId: 'a:b' })).toMatchObject({ committedSourceMessageIds: ['c'], coverage: { complete: true } });
  });

  it('leaves nothing unmapped while a saved prompt has not reached the Agent and every native message is known', () => {
    const facts = [{ sourceMessageId: 'sent', role: 'user' as const, localId: 'opencode:s:sent', hostAuthored: true as const },
      { sourceMessageId: 'answer', role: 'assistant' as const, localId: 'opencode:s:answer' }];
    const reconcile = (extra: Parameters<typeof openCodeTranscriptIdentityCodec.reconcile>[0]['facts']) => openCodeTranscriptIdentityCodec.reconcile({
      providerSessionId: 's', facts: [...facts, ...extra], metadata: {},
      baseline: { complete: true, rows: [{ localId: 'waiting', role: 'user', meta: {} }, { localId: 'opencode:s:answer', role: 'agent', meta: {} }, { localId: 'saved', role: 'user', meta: {} }] },
    });
    expect(reconcile([])).toEqual({ committedSourceMessageIds: ['answer', 'sent'], hostAuthoredUserMessageIds: ['sent'],
      coverage: { complete: true, unmappedUsers: 0, unmappedAgents: 0 } });
    // A native prompt nobody accounts for may be the saved one.
    expect(reconcile([{ sourceMessageId: 'unknown', role: 'user' as const, localId: 'opencode:s:unknown' }]))
      .toMatchObject({ coverage: { complete: false, unmappedUsers: 1 } });
  });

  it('counts a prompt before a saved answer as one of the saved prompts, and one after it as unknown', () => {
    const facts = ['first', 'second'].flatMap((turn) => [
      { sourceMessageId: `${turn}-prompt`, role: 'user' as const, localId: `opencode:s:${turn}-prompt` },
      { sourceMessageId: `${turn}-answer`, role: 'assistant' as const, localId: `opencode:s:${turn}-answer` },
    ]);
    const reconcile = (rows: readonly string[]) => openCodeTranscriptIdentityCodec.reconcile({
      providerSessionId: 's', facts, metadata: {},
      baseline: { complete: true, rows: rows.map((localId) => ({ localId, role: localId.endsWith('answer') ? 'agent' as const : 'user' as const, meta: {} })) },
    });
    expect(reconcile(['opencode:s:second-answer', 'phone-2', 'opencode:s:first-answer', 'phone-1'])).toMatchObject({
      hostAuthoredUserMessageIds: ['first-prompt', 'second-prompt'], coverage: { complete: true } });
    // The second turn was typed in OpenCode while the Session was closed; the waiting prompt is not it.
    expect(reconcile(['waiting', 'opencode:s:first-answer', 'phone-1'])).toMatchObject({
      hostAuthoredUserMessageIds: ['first-prompt'], coverage: { complete: false, unmappedUsers: 1 } });
  });

  it('rejects a held baseline when the admitted native Session changes, and rejects absent codec authority', async () => {
    let release: (() => void) | null = null;
    const server = createServer((_request, response) => {
      release = () => { response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ messages: [], hasMore: false, nextBeforeSeq: null, nextAfterSeq: null })); };
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    let nativeSessionId = 'old';
    const signal = new AbortController().signal;
    const params = { agentId: 'opencode', sessionId: 'h', signal, assertCurrent: () => signal.throwIfAborted(),
      readProviderSessionId: () => nativeSessionId, readCodec: () => openCodeTranscriptIdentityCodec,
      session: { sessionId: 'h', getMetadataSnapshot: () => createTestMetadata(),
        fetchCommittedTranscriptIdentitySnapshot: () => runWithServerHttpBaseUrl(baseUrl, () => fetchCommittedTranscriptIdentitySnapshot({ token: 'test-token', sessionId: 'h', encryptionMode: 'plain', signal })),
      } };
    try {
      const pending = createBoundTranscriptIdentityReconciler(params)({ providerSessionId: 'old', facts: [] });
      const outcome = expect(pending).rejects.toMatchObject({ code: 'native_agent_transcript_session_scope_mismatch' });
      await expect.poll(() => release !== null).toBe(true);
      nativeSessionId = 'new';
      const finish = (): void => { release?.(); };
      finish();
      await outcome;
      await expect(createBoundTranscriptIdentityReconciler({ ...params, readCodec: () => null })({ providerSessionId: 'new', facts: [] })).rejects.toMatchObject({ code: 'native_agent_transcript_identity_unsupported' });
    } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
  });
});
