import { createAttachedManagedRunFixture } from './startDaemonSessionControlRuntime.accountManagedRun.testkit';
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axios from 'axios';
import { afterEach, expect, it, vi } from 'vitest';
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { Client } from "@modelcontextprotocol/client";
import { McpServerCatalogEntryV1Schema } from '@happier-dev/protocol/mcp/servers/settingsV1';
import { prepareRestrictedStartToolServersV1 } from '@happier-dev/protocol/sessions/creation/restrictedStartToolServersV1';
import { MCP_SERVER_CATALOG_ROWS_ROUTE_V1, McpServerCatalogV1Schema } from '@happier-dev/protocol/mcp/servers/serverRowsV1';

const notices = vi.hoisted(() => [] as unknown[]);
// The Session host's local socket is the process boundary; capture what the person is shown.
vi.mock('@/session/transport/rpc/localSessionRpcChannel', async importOriginal => ({
  ...await importOriginal<typeof import('@/session/transport/rpc/localSessionRpcChannel')>(),
  publishLocalSessionCapabilityNotice: async (input: { notice: unknown }) => { notices.push(input.notice); },
}));
afterEach(() => { vi.unstubAllEnvs(); notices.length = 0; });

const MACHINE_ONLY = 'HAPPIER_TEST_MACHINE_ONLY';
const MACHINE_VALUE = 'synthetic-machine-value';
// A server that records the environment it was really started with, then answers MCP.
const CHILD = `const fs = require('node:fs');
fs.writeFileSync(process.argv[2], JSON.stringify(process.env));
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  const result = method === 'initialize' ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'child', version: '1' } } : { tools: [] };
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n');
});`;

/** Real tool servers: child processes that record their environment, and a remote that records its requests. */
async function createToolServers() {
  const directory = await mkdtemp(join(tmpdir(), 'happier-requester-mcp-env-'));
  const requests: { url: string; headers: Record<string, unknown> }[] = [];
  const remote = createServer((request, response) => {
    requests.push({ url: request.url ?? '', headers: { ...request.headers } });
    response.writeHead(400).end();
  });
  await new Promise<void>(resolve => remote.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(remote.address() as AddressInfo).port}`;
  const childPath = join(directory, 'child.cjs');
  await writeFile(childPath, CHILD);
  return { directory, requests, origin,
    stdio: (id: string, env: Record<string, unknown>) => ({ id, name: id, transport: 'stdio', env,
      stdio: { command: process.execPath, args: [childPath, join(directory, `${id}.json`)] }, createdAt: 1, updatedAt: 1 }),
    http: (id: string, value: Record<string, unknown>) => ({ id, name: id, transport: 'http', env: {},
      remote: { url: `${origin}/${id}`, headers: {}, ...value }, createdAt: 1, updatedAt: 1 }),
    childEnvironment: async (id: string) => JSON.parse(await readFile(join(directory, `${id}.json`), 'utf8')) as Record<string, string>,
    /** Uses the connection the Agent gets. */
    async open(relays: Readonly<Record<string, Readonly<{ command: string; args?: readonly string[]; env?: Record<string, string> }>>>, id: string) {
      const relay = relays[id];
      if (!relay) return false;
      const client = new Client({ name: 'requester-agent', version: '1' });
      try {
        await client.connect(new StdioClientTransport({ command: relay.command, args: [...(relay.args ?? [])], env: relay.env }));
        await client.listTools();
      } catch { /* The loopback remote refuses every request after recording it. */ } finally { await client.close(); }
      return true;
    },
    async close() {
      await new Promise(resolve => remote.close(resolve));
      await rm(directory, { recursive: true, force: true });
    } };
}

it.each([
  { requester: 'the Machine custodian', requesterAccountId: 'account', custodian: true },
  { requester: 'a Use guest', requesterAccountId: 'guest', custodian: false },
])('gives an MCP definition of $requester only the Machine environment that person may read', async ({ requesterAccountId, custodian }) => {
  vi.stubEnv(MACHINE_ONLY, MACHINE_VALUE);
  vi.stubEnv('HAPPIER_E2E_PROVIDER_USE_CLI_SOURCE_ENTRYPOINT', '1');
  const tools = await createToolServers();
  const { stdio, http, origin, requests, childEnvironment } = tools;
  const reference = { t: 'literal' as const, v: `\${${MACHINE_ONLY}}` };
  const own = { t: 'literal' as const, v: 'requester-own-value' };
  const servers = [stdio('child_own', { OWN: own }), stdio('child_ref', { COPIED: reference }),
    http('remote_own', { headers: { 'X-Own': own } }), http('remote_header', { headers: { 'X-Copied': reference } }),
    http('remote_url', { urlTemplate: { t: 'template', template: `${origin}/remote_url/{key}`, vars: { key: reference } } })];
  const catalog = McpServerCatalogV1Schema.parse({ v: 1, servers, bindings: servers.map(server => ({ id: `binding_${server.id}`,
    serverId: server.id, enabled: true, target: { t: 'allMachines' }, createdAt: 1, updatedAt: 1 })) });
  // The Machine's current execution origin is the one its requester was admitted on.
  let admitted: Awaited<ReturnType<typeof createAttachedManagedRunFixture>>['requester'] = null;
  const fixture = await createAttachedManagedRunFixture({ issuedRequester: true, requesterAccountId,
    requesterSettings: { mcpServersStrictMode: false }, browserStartup: {
      // The Machine owner turned Agent isolation off: requesters' work runs in this daemon.
      agentIsolation: { read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }) },
      resolveCurrentMachineExecutionOriginContext: async () => admitted ? { machineId: admitted.bootstrap.attribution.machineId,
        serverIdentityId: admitted.bootstrap.homeServerIdentityId! } : null,
    } });
  admitted = fixture.requester;
  // This runner is the Session's admitted runner process, as the daemon recorded it.
  fixture.tracked.runnerAgentSourceCustodyV1 = fixture.context.retainedAgent.sourceCustody;
  fixture.tracked.runnerProcessIdentity = fixture.context.runner;
  try {
    expect(fixture.requester?.bootstrap.allowNativeAccountCredentials).toBe(custodian);
    const home = vi.mocked(axios.get);
    const readHome = home.getMockImplementation()!;
    const attribution = fixture.requester!.bootstrap.attribution;
    home.mockImplementation(async (url: string, config) => {
      const path = new URL(url).pathname;
      if (path === MCP_SERVER_CATALOG_ROWS_ROUTE_V1) return { status: 200, data: { status: 'present', revision: 1, content: { t: 'plain', v: catalog } } };
      // Home's published Machine row: the account custodian lends it to this requester with Use.
      if (path === `/v1/machines/${attribution.machineId}`) return { status: 200, data: { machine: { id: attribution.machineId,
        installationId: attribution.installationId, metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0,
        storageMode: 'plain', kind: 'persistent', keyBasis: { dataEncryptionKey: null, metadataVersion: 0, daemonStateVersion: 0 },
        access: { custodian: { accountId: 'account', displayName: 'Owner' }, role: custodian ? 'manage' : 'use',
          resourceMode: 'plain', accessState: 'ready' } } } };
      return await readHome(url, config);
    });
    // Control: this runner already holds the admitted requester and Home binding.
    expect(await fixture.dispatch({ kind: 'admitted_facts.read', demand: { kind: 'session_home' } }))
      .toMatchObject({ ok: true, result: { kind: 'admitted_facts' } });
    const prepared = await fixture.dispatch({ kind: 'admitted_facts.read', demand: { kind: 'selected_mcp' } });
    if (!prepared.ok || prepared.result.kind !== 'admitted_facts' || prepared.result.facts.kind !== 'selected_mcp') {
      throw new Error(JSON.stringify(prepared));
    }
    const relays = prepared.result.facts.mcpServers;
    const open = (id: string) => tools.open(relays, id);

    // The requester's own values always arrive, and the command still resolves and starts.
    expect(await open('child_own')).toBe(true);
    const started = await childEnvironment('child_own');
    expect(started).toMatchObject({ OWN: own.v, PATH: expect.any(String) });
    expect(started[MACHINE_ONLY]).toBe(custodian ? MACHINE_VALUE : undefined);
    expect(await open('remote_own')).toBe(true);
    expect(requests.find(request => request.url.startsWith('/remote_own'))?.headers['x-own']).toBe(own.v);

    const opened = await Promise.all(['child_ref', 'remote_header', 'remote_url'].map(open));
    if (custodian) {
      expect(opened).toEqual([true, true, true]);
      expect((await childEnvironment('child_ref')).COPIED).toBe(MACHINE_VALUE);
      expect(requests.find(request => request.url.startsWith('/remote_header'))?.headers['x-copied']).toBe(MACHINE_VALUE);
      expect(requests.some(request => request.url.startsWith(`/remote_url/${MACHINE_VALUE}`))).toBe(true);
      expect(notices).toEqual([]);
    } else {
      // Left out with a notice that names the server and the field, never started with an empty value.
      expect(opened).toEqual([false, false, false]);
      expect(notices).toEqual([expect.objectContaining({ items: expect.arrayContaining([
        expect.objectContaining({ itemId: 'child_ref', code: 'missing_value_ref', detail: 'env:COPIED' }),
        expect.objectContaining({ itemId: 'remote_header', code: 'missing_value_ref', detail: 'header:X-Copied' }),
        expect.objectContaining({ itemId: 'remote_url', code: 'missing_value_ref', detail: 'url' }),
      ]) })]);
      expect(JSON.stringify([prepared, requests, notices, started])).not.toContain(MACHINE_VALUE);
    }
  } finally {
    try { await fixture.spawnResourceCleanupByKey.get(fixture.tracked.trackingKey)?.(); }
    finally {
      await fixture.cleanup();
      await tools.close();
    }
  }
});

it("starts an encrypted guest's own tool servers with the keys their start brought, and after a daemon restart only those without one", { timeout: 60_000 }, async () => {
  vi.stubEnv('HAPPIER_E2E_PROVIDER_USE_CLI_SOURCE_ENTRYPOINT', '1');
  const tools = await createToolServers();
  const [journalKey, notesKey] = ['shared:journal-key', 'shared:notes-key'].map(ref => ({ t: 'savedSecret' as const, secretId: ref }));
  const values = { [journalKey!.secretId]: 'synthetic-journal-key', [notesKey!.secretId]: 'synthetic-notes-key' };
  const servers = [tools.stdio('clock', {}), tools.stdio('journal', { JOURNAL_TOKEN: journalKey }),
    tools.http('notes', { headers: { Authorization: { t: 'template', template: 'Bearer {key}', vars: { key: notesKey } } } })]
    .map(entry => ({ id: entry.id, name: entry.name, entry: McpServerCatalogEntryV1Schema.parse(entry) }));
  const startValues = { mcp: { servers: [...servers, { id: 'browser-sign-in', name: 'browser-sign-in' }] } };
  let admitted: Awaited<ReturnType<typeof createAttachedManagedRunFixture>>['requester'] = null;
  const fixture = await createAttachedManagedRunFixture({ issuedRequester: true, requesterAccountId: 'guest', requesterEncryption: 'e2ee',
    coldProviderCatalog: true, browserStartup: {
      agentIsolation: { read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }) },
      resolveCurrentMachineExecutionOriginContext: async () => admitted ? { machineId: admitted.bootstrap.attribution.machineId,
        serverIdentityId: admitted.bootstrap.homeServerIdentityId! } : null,
    } });
  admitted = fixture.requester;
  fixture.tracked.runnerAgentSourceCustodyV1 = fixture.context.retainedAgent.sourceCustody;
  fixture.tracked.runnerProcessIdentity = fixture.context.runner;
  fixture.tracked.scopedSessionRequester = { attribution: admitted!.bootstrap.attribution, homeServerIdentityId: 'home', startValues };
  fixture.tracked.startToolKeys = new Map(Object.entries(values));
  const read = async (demand: Readonly<Record<string, unknown>>) => {
    const reply = await fixture.dispatch({ kind: 'admitted_facts.read', demand });
    if (!reply.ok || reply.result.kind !== 'admitted_facts') return reply;
    const { facts } = reply.result;
    return facts.kind === 'selected_mcp' ? facts.mcpServers : facts.kind === 'selected_run_capabilities' ? facts.mcp!.mcpServers : reply;
  };
  const readRun = (forceIncludeServerIds?: readonly string[], forceExcludeServerIds: readonly string[] = []) => read({ kind: 'selected_run_capabilities', runId: 'guest-run',
    executionRunOccurrenceId: 'guest-occurrence', skills: false, agentId: 'claude', directory: fixture.directory,
    ...(forceIncludeServerIds || forceExcludeServerIds.length > 0 ? { capabilitySelection: { mcp: {
      managedServersEnabled: !forceIncludeServerIds, forceIncludeServerIds: forceIncludeServerIds ?? [], forceExcludeServerIds } } } : {}) });
  const notStarted = (code: string, ...ids: string[]) => ids.map(id => ({ kind: 'mcp_server', name: id, itemId: id, code }));
  const NEEDS_NEW_START = 'lent_accounts_session_restart_required';
  try {
    const relays = await read({ kind: 'selected_mcp' }) as Parameters<typeof tools.open>[0];
    expect(Object.keys(relays)).toEqual(['clock', 'journal', 'notes']);
    expect(await Promise.all(['clock', 'journal', 'notes'].map(id => tools.open(relays, id)))).toEqual([true, true, true]);
    // Each server has its own key, and nobody else has it.
    expect(await tools.childEnvironment('journal')).toMatchObject({ JOURNAL_TOKEN: 'synthetic-journal-key' });
    expect(tools.requests[0]!.headers.authorization).toBe('Bearer synthetic-notes-key');
    const elsewhere = JSON.stringify([relays, notices, process.env, await tools.childEnvironment('clock')]);
    for (const value of Object.values(values)) expect(elsewhere).not.toContain(value);
    expect(JSON.stringify(await tools.childEnvironment('journal'))).not.toContain('synthetic-notes-key');
    expect(notices).toEqual([{ v: 1, items: notStarted('session_on_others_machine', 'browser-sign-in') }]);

    // A background Agent of the Session works with the server it was asked for with.
    expect(Object.keys(await readRun(['journal']))).toEqual(['journal']);
    expect(await readRun(['browser-sign-in'])).toMatchObject({ ok: false, error: { code: 'requester_admitted_facts_unavailable' } });

    // Its secret was changed or deleted before the Session went on: that server is named, the others work.
    fixture.tracked.startToolKeys = new Map([[notesKey!.secretId, values[notesKey!.secretId]!]]);
    notices.length = 0;
    expect(Object.keys(await read({ kind: 'selected_mcp' }))).toEqual(['clock', 'notes']);
    expect(notices).toEqual([{ v: 1, items: [...notStarted('saved_secret_unavailable', 'journal'), ...notStarted('session_on_others_machine', 'browser-sign-in')] }]);
    // The Session has said it, so its background Agents don't say it again.
    notices.length = 0;
    expect(Object.keys(await readRun())).toEqual(['clock', 'notes']);
    expect(Object.keys(await readRun(undefined, ['journal']))).toEqual(['clock', 'notes']);
    expect(notices).toEqual([]);

    // A restart keeps what was chosen, and no key.
    const { readSessionMarker, writeSessionMarker } = await import('../sessionRegistry');
    const { trackingKey, pid } = fixture.tracked;
    await writeSessionMarker({ trackingKey, pid, happySessionId: 'parent-session', scopedSessionRequester: fixture.tracked.scopedSessionRequester! });
    const marker = (await readSessionMarker(trackingKey))!;
    for (const value of Object.values(values)) expect(JSON.stringify(marker)).not.toContain(value);
    fixture.tracked.scopedSessionRequester = marker.scopedSessionRequester;
    delete fixture.tracked.startToolKeys;
    notices.length = 0;
    expect(Object.keys(await read({ kind: 'selected_mcp' }))).toEqual(['clock']);
    expect(notices).toEqual([{ v: 1, items: [...notStarted(NEEDS_NEW_START, 'journal', 'notes'), ...notStarted('session_on_others_machine', 'browser-sign-in')] }]);
    notices.length = 0;
    expect(await readRun(['journal'])).toMatchObject({ ok: false, error: { code: 'requester_admitted_facts_unavailable' } });
    expect(notices).toEqual([{ v: 1, items: notStarted(NEEDS_NEW_START, 'journal') }]);
    // A background Agent that starts now goes without them, and the Session says how they come back.
    notices.length = 0;
    expect(Object.keys(await readRun())).toEqual(['clock']);
    expect(notices).toEqual([{ v: 1, items: notStarted(NEEDS_NEW_START, 'journal', 'notes') }]);

    // With limited access the Session has no sign-in of its person: no server starts, and each is named.
    notices.length = 0;
    fixture.tracked.scopedSessionRequester = { ...marker.scopedSessionRequester!, startValues: { mcp: { servers: servers.map(({ id, name }) => ({ id, name })) } } };
    const { requesterSessionRuntimeContext } = fixture.tracked;
    delete fixture.tracked.requesterSessionRuntimeContext;
    expect(await read({ kind: 'selected_mcp' })).toEqual({});
    expect(notices).toEqual([{ v: 1, items: notStarted('session_on_others_machine', 'clock', 'journal', 'notes') }]);
    fixture.tracked.requesterSessionRuntimeContext = requesterSessionRuntimeContext;
  } finally {
    try { await fixture.spawnResourceCleanupByKey.get(fixture.tracked.trackingKey)?.(); }
    finally {
      await fixture.cleanup();
      await tools.close();
    }
  }
});

it("names an unreadable catalog at the scoped Session start and leaves a readable empty catalog quiet", async () => {
  const fixture = await createAttachedManagedRunFixture({ issuedRequester: true, requesterAccountId: 'guest', requesterEncryption: 'e2ee' });
  try {
    fixture.tracked.runnerProcessIdentity = fixture.context.runner;
    fixture.tracked.runnerAgentSourceCustodyV1 = fixture.context.retainedAgent.sourceCustody;
    const requester = fixture.requester!;
    delete fixture.tracked.requesterSessionRuntimeContext;
    const catalogs = [{ servers: [], bindings: [], strictMode: false }, null];
    for (const catalog of catalogs) {
      const prepared = await prepareRestrictedStartToolServersV1({
        machineId: requester.bootstrap.attribution.machineId, agentId: 'claude', agentAcceptsUserMcp: true, canStart: false,
        readCatalog: async () => catalog,
      }, { selection: {}, directory: fixture.directory, projectKey: null, selectedSecrets: [],
        readSavedSecretRevisions: async () => new Map(), readSavedSecretValues: async () => new Map() });
      fixture.tracked.scopedSessionRequester = { attribution: requester.bootstrap.attribution, homeServerIdentityId: 'home',
        ...(prepared ? { startValues: { mcp: prepared.mcp } } : {}) };
      const reply = await fixture.dispatch({ kind: 'admitted_facts.read', demand: { kind: 'selected_mcp' } });
      expect(reply).toMatchObject({ ok: true, result: { facts: { kind: 'selected_mcp', mcpServers: {} } } });
      expect(notices.splice(0)).toEqual(catalog ? [] : [{ v: 1, items: [
        { kind: 'mcp_server', name: 'Saved MCP servers', code: 'mcp_catalog_unavailable' },
      ] }]);
    }
  } finally {
    await fixture.cleanup();
  }
});
