import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { createPluginHttpFixture, createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import type { ConnectedAccountReadContext } from '@happier-dev/plugin-sdk/connected-accounts';
import type { ExecService, PluginExecSpawnRequest, PluginProcessHandle, PluginProcessResult } from '@happier-dev/plugin-sdk/exec';
import type { HttpRequest } from '@happier-dev/plugin-sdk/http';
import * as entry from '../index.js';
import { verifyCloudflareToken } from '../connectedAccounts/probe.js';
import { reconcileOwnedCloudflareRoutes, type CloudflareRouteRequest } from './cloudflareRoutes.js';

const accountId = 'a'.repeat(32);
const zoneId = 'b'.repeat(32);
const account = { service: { pluginId: 'happier.deploy.cloudflare', localId: 'cloudflare' }, accountId: 'fixture' };
const common = {
  v: 1, serverId: 'home', environmentId: 'environment', expectedRevision: 1,
  targetLinkId: 'link', expectedTargetLinkRevision: 1, credentialRef: account,
  credentialPrincipal: {
    kind: 'account', accountId: 'owner',
    purpose: { consumer: { pluginId: entry.manifest.id, localId: 'pages-inspect' }, purpose: 'deploy.manage' },
    target: { kind: 'account', account },
  },
  providerIdentity: { providerAccountId: accountId, providerResourceId: 'worker-exact', providerEnvironment: 'script:worker-exact' },
  providerEnvironment: { kind: 'native', selection: { kind: 'script', scriptName: 'worker-exact' } },
  preparedNative: { projectName: 'worker-exact' },
};
const syncBase = { ...common, desiredRevision: 2, owned: [], set: [], remove: [], useOurs: [], keepTheirs: [] };
const jsonResponse = (result: unknown, status = 200, extra: Record<string, unknown> = {}) => ({
  status, headers: {},
  body: new TextEncoder().encode(JSON.stringify({ success: status >= 200 && status < 300, result, errors: [], messages: [], ...extra })),
});
const waitOrTimeout = (gate: Promise<void>) => Promise.race([gate, new Promise<void>(resolve => setTimeout(resolve, 150))]);

it('paginates Worker telemetry destinations once (2P -> P) and runs allocate/activate/remove writes concurrently', async () => {
  const traceName = `happier-${syncBase.targetLinkId}-traces-10000000-0000-4000-8000-000000000001`;
  const logName = `happier-${syncBase.targetLinkId}-logs-10000000-0000-4000-8000-000000000002`;
  const foreignName = 'happier-other-link-logs-10000000-0000-4000-8000-000000000003';

  let getCount = 0;
  let inFlightWrites = 0;
  let peakWrites = 0;
  let releaseFirstWrite: (() => void) | null = null;
  let firstWriteGate: Promise<void> | null = null;
  let gateArmed = false;

  const armGate = () => {
    inFlightWrites = 0;
    peakWrites = 0;
    gateArmed = true;
    firstWriteGate = new Promise<void>(resolve => { releaseFirstWrite = resolve; });
  };

  let foreignLogs = false;
  const http = createPluginHttpFixture({
    async request(request) {
      const url = new URL(request.url);
      const path = url.pathname.split('/accounts/' + accountId)[1];
      if (request.method === 'GET') {
        getCount += 1;
        const page = Number(url.searchParams.get('page'));
        if (page === 1) {
          return jsonResponse(Array.from({ length: 50 }, (_, index) => ({
            slug: 'foreign-' + index, name: 'foreign-' + index, enabled: true, scripts: [],
            configuration: { type: 'logpush', logpushDataset: 'opentelemetry-traces', headers: {} },
          })));
        }
        return jsonResponse([
          { slug: 'trace-owned', name: traceName, enabled: true, scripts: [],
            configuration: { type: 'logpush', logpushDataset: 'opentelemetry-traces', headers: {} } },
          { slug: 'log-owned', name: foreignLogs ? foreignName : logName, enabled: true, scripts: [],
            configuration: { type: 'logpush', logpushDataset: 'opentelemetry-logs', headers: {} } },
        ]);
      }
      inFlightWrites += 1;
      peakWrites = Math.max(peakWrites, inFlightWrites);
      try {
        if (gateArmed && inFlightWrites === 1 && firstWriteGate) {
          gateArmed = false;
          await waitOrTimeout(firstWriteGate);
        } else {
          releaseFirstWrite?.();
        }
        if (request.method === 'DELETE') return jsonResponse(null, 200);
        const body = JSON.parse(new TextDecoder().decode(request.body));
        const isTraces = request.method === 'POST'
          ? body.configuration.logpushDataset === 'opentelemetry-traces'
          : path.endsWith('/trace-owned');
        const slug = isTraces ? 'trace-owned' : 'log-owned';
        const name = request.method === 'POST' ? body.name : isTraces ? traceName : logName;
        return jsonResponse({
          name, slug, enabled: body.enabled, scripts: [],
          configuration: { ...body.configuration, logpushDataset: isTraces ? 'opentelemetry-traces' : 'opentelemetry-logs' },
        });
      } finally {
        inFlightWrites -= 1;
      }
    },
  });

  const readSavedSecret = vi.fn(async () => 'collector-token');
  const unsupported = async (): Promise<never> => { throw new Error('Unexpected secret operation'); };
  const kit = await createPluginTestkit({
    manifest: entry.manifest, module: entry,
    services: {
      http,
      secrets: { readSavedSecret, saveShared: unsupported, status: unsupported, get: unsupported, set: unsupported, delete: unsupported },
    },
  });
  const traces = { type: 'traces', slug: 'trace-owned' };
  const logs = { type: 'logs', slug: 'log-owned' };
  const collectorUrl = 'https://collector.example.test';
  const bearer = { kind: 'secret', ref: 'happier:shared-secret:v1:telemetry', resourceRevision: 1 };

  try {
    // 1. Concurrent allocate POSTs
    armGate();
    const allocated = await kit.invokeAction('workers-variables-sync', {
      ...syncBase,
      telemetryDestination: { decision: 'allocate', collectorUrl, owned: [] },
    });
    expect(allocated).toMatchObject({ telemetryDestination: { owned: [traces, logs], configured: [], failures: [] } });
    expect(peakWrites).toBe(2);

    // 2. Single-pass pagination (2 GETs, not 4) + concurrent activate PATCHes + single secret read
    getCount = 0;
    armGate();
    const activated = await kit.invokeAction('workers-variables-sync', {
      ...syncBase,
      telemetryDestination: { decision: 'activate', collectorUrl, owned: [traces, logs], bearer },
    });
    expect(activated).toMatchObject({
      telemetryDestination: {
        owned: [traces, logs],
        configured: [{ ...traces, name: traceName }, { ...logs, name: logName }],
        failures: [],
      },
    });
    expect(getCount).toBe(2);
    expect(peakWrites).toBe(2);
    expect(readSavedSecret).toHaveBeenCalledTimes(1);

    // 3. Single-pass pagination (2 GETs, not 4) + concurrent remove DELETEs
    getCount = 0;
    armGate();
    const removed = await kit.invokeAction('workers-variables-sync', {
      ...syncBase,
      telemetryDestination: { decision: 'remove', owned: [traces, logs] },
    });
    expect(removed).toMatchObject({ telemetryDestination: { owned: [], configured: [], failures: [] } });
    expect(getCount).toBe(2);
    expect(peakWrites).toBe(2);

    // 4. Preserves per-destination deployment_access_denied isolation in single-pass remove
    foreignLogs = true;
    getCount = 0;
    const partialRemove = await kit.invokeAction('workers-variables-sync', {
      ...syncBase,
      telemetryDestination: { decision: 'remove', owned: [traces, logs] },
    });
    expect(partialRemove).toMatchObject({
      telemetryDestination: {
        owned: [logs],
        configured: [],
        failures: [{ type: 'logs', code: 'deployment_access_denied' }],
      },
    });
    expect(getCount).toBe(2);
  } finally {
    await kit.dispose();
  }
});

it('probes selected Cloudflare features and zone concurrently while preserving first-failure precedence', async () => {
  const controller = new AbortController();
  let inFlight = 0;
  let peak = 0;
  let releaseAll!: () => void;
  const gate = new Promise<void>(resolve => { releaseAll = resolve; });

  const http = createPluginHttpFixture({
    async request(request) {
      const path = new URL(request.url).pathname;
      if (path.endsWith('/tokens/verify')) {
        return jsonResponse({ id: 'c'.repeat(32), status: 'active' });
      }
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      try {
        if (inFlight === 5) releaseAll();
        else await waitOrTimeout(gate);
        if (path === `/client/v4/zones/${zoneId}`) {
          return jsonResponse({ id: zoneId, name: 'example.test', account: { id: accountId } });
        }
        return jsonResponse([]);
      } finally {
        inFlight -= 1;
      }
    },
  });

  const context = {
    configuration: {
      values: { accountId, zoneId, tokenOwner: 'user', features: ['Workers', 'Pages', 'Tunnel', 'DNS'] },
    },
    services: { http },
  } as unknown as ConnectedAccountReadContext;

  const verified = await verifyCloudflareToken('valid-token', context, controller.signal);
  expect(verified).toMatchObject({ status: 'verified', accountId });
  // Four feature/zone reads and the account's name, all in flight together.
  expect(peak).toBe(5);

  let releaseSecond!: () => void;
  const secondGate = new Promise<void>(resolve => { releaseSecond = resolve; });
  const http2 = createPluginHttpFixture({
    async request(request) {
      const path = new URL(request.url).pathname;
      if (path.endsWith('/tokens/verify')) return jsonResponse({ id: 'c'.repeat(32), status: 'active' });
      if (path === `/client/v4/zones/${zoneId}`) {
        releaseSecond();
        return {
          status: 403, headers: {},
          body: new TextEncoder().encode(JSON.stringify({ success: false, errors: [{ code: 10000 }] })),
        };
      }
      await secondGate;
      if (path.includes('/workers/scripts')) return jsonResponse(null, 500);
      return jsonResponse([]);
    },
  });
  const failed = await verifyCloudflareToken('valid-token', { ...context, services: { http: http2 } } as unknown as ConnectedAccountReadContext, controller.signal);
  expect(failed).toMatchObject({ status: 'unavailable', diagnostic: { code: 'cloudflare_http_error' } });
});

it('runs preflight DNS reads and post-PUT DNS mutations concurrently and retains acknowledged recordIds on partial failure', async () => {
  const tunnelId = '61bc2c65-9253-4917-8f74-05587547bfa2';
  const cname = `${tunnelId}.cfargotunnel.com`;
  const credentialBindings = {
    GET: { kind: 'connectedAccountPurpose', purpose: 'tunnel.manage', origin: 'https://api.cloudflare.com', method: 'GET', headerNames: ['authorization'] },
    PUT: { kind: 'connectedAccountPurpose', purpose: 'tunnel.manage', origin: 'https://api.cloudflare.com', method: 'PUT', headerNames: ['authorization'] },
    POST: { kind: 'connectedAccountPurpose', purpose: 'tunnel.manage', origin: 'https://api.cloudflare.com', method: 'POST', headerNames: ['authorization'] },
    DELETE: { kind: 'connectedAccountPurpose', purpose: 'tunnel.manage', origin: 'https://api.cloudflare.com', method: 'DELETE', headerNames: ['authorization'] },
  } as const satisfies CloudflareRouteRequest['credentialBindings'];

  let preflightInFlight = 0;
  let preflightPeak = 0;
  let releasePreflight!: () => void;
  const preflightGate = new Promise<void>(resolve => { releasePreflight = resolve; });

  let mutationInFlight = 0;
  let mutationPeak = 0;
  let releaseMutation!: () => void;
  const mutationGate = new Promise<void>(resolve => { releaseMutation = resolve; });

  let putDone = false;
  const http = createPluginHttpFixture({
    async request(req) {
      const method = req.method ?? 'GET';
      const url = new URL(req.url);
      if (url.pathname.endsWith(`/cfd_tunnel/${tunnelId}`) && method === 'GET') {
        return jsonResponse({ id: tunnelId, account_tag: accountId, name: 't', deleted_at: null, config_src: 'cloudflare' });
      }
      if (url.pathname.endsWith('/configurations') && method === 'GET') {
        return jsonResponse({
          config: {
            ingress: [
              { hostname: 'remove.example.test', service: 'http://old:8080' },
              { service: 'http_status:404' },
            ],
          },
        });
      }
      if (url.pathname.endsWith('/configurations') && method === 'PUT') {
        putDone = true;
        return jsonResponse({ config: {} });
      }
      if (url.pathname.endsWith('/dns_records') && method === 'GET') {
        const name = url.searchParams.get('name');
        if (!putDone) {
          preflightInFlight += 1;
          preflightPeak = Math.max(preflightPeak, preflightInFlight);
          try {
            if (preflightInFlight === 2) releasePreflight();
            else await waitOrTimeout(preflightGate);
          } finally {
            preflightInFlight -= 1;
          }
        }
        const records = name === 'remove.example.test'
          ? [{ id: 'rec-old', name: 'remove.example.test', type: 'CNAME', content: cname, proxied: true }]
          : [];
        return jsonResponse(records, 200, { result_info: { page: 1, per_page: 20, total_count: records.length } });
      }
      if (url.pathname.includes('/dns_records') && (method === 'POST' || method === 'DELETE')) {
        mutationInFlight += 1;
        mutationPeak = Math.max(mutationPeak, mutationInFlight);
        try {
          if (mutationInFlight === 2) releaseMutation();
          else await waitOrTimeout(mutationGate);
          if (method === 'POST') {
            return jsonResponse({ id: 'rec-new', name: 'add.example.test', type: 'CNAME', content: cname, proxied: true });
          }
          // Simulate DELETE failure while POST succeeded
          return jsonResponse(null, 500);
        } finally {
          mutationInFlight -= 1;
        }
      }
      throw new Error(`Unexpected request: ${method} ${req.url}`);
    },
  });

  const result = await reconcileOwnedCloudflareRoutes({
    http,
    credentialBindings,
    signal: new AbortController().signal,
    accountId,
    zoneId,
    tunnelId,
    owned: [{ hostname: 'remove.example.test', expectedService: 'http://old:8080' }],
    desired: [{ hostname: 'add.example.test', service: 'http://new:8080' }],
    dnsOwnership: [{ hostname: 'remove.example.test', recordId: 'rec-old' }],
  });

  expect(preflightPeak).toBe(2);
  expect(mutationPeak).toBe(2);
  expect(result).toMatchObject({
    kind: 'unknown',
    code: 'provider_unavailable',
    dnsOwnership: [
      { hostname: 'remove.example.test', recordId: 'rec-old' },
      { hostname: 'add.example.test', recordId: 'rec-new' },
    ],
  });
});

it('dispatches missing Cloudflare DNS records-create POSTs concurrently', async () => {
  let inFlight = 0;
  let peak = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });

  const http = createPluginHttpFixture({
    async request(request) {
      if (request.method === 'GET') {
        return jsonResponse([], 200, { result_info: { page: 1, per_page: 20, total_count: 0 } });
      }
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      try {
        if (inFlight === 3) release();
        else await waitOrTimeout(gate);
        const body = JSON.parse(new TextDecoder().decode(request.body));
        return jsonResponse({ id: `rec-${body.content}` });
      } finally {
        inFlight -= 1;
      }
    },
  });

  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const result = await kit.invokeAction('records-create', {
      credentialRef: account,
      zoneId,
      name: 'app.example.test',
      type: 'TXT',
      ttl: 300,
      values: ['v1', 'v2', 'v3'],
    });
    expect(result).toEqual({ kind: 'configured' });
    expect(peak).toBe(3);
  } finally {
    await kit.dispose();
  }
});

it('uploads Worker asset buckets concurrently with bounded concurrency and deduplicates hashes up front', async () => {
  const root = await mkdtemp(join(tmpdir(), 'workers-upload-perf-'));
  try {
    await writeFile(join(root, 'worker.ts'), 'export default { fetch: () => new Response("ok") };');
    const form = new FormData();
    form.set('metadata', JSON.stringify({ main_module: 'worker.js', compatibility_date: '2026-11-01' }));
    form.set('worker.js', new Blob(['export default { fetch: () => new Response("ok") };'], { type: 'application/javascript+module' }), 'worker.js');
    const encoded = new Response(form);
    const body = new Uint8Array(await encoded.arrayBuffer());

    const spawn = vi.fn(async (request: PluginExecSpawnRequest): Promise<PluginProcessHandle> => {
      const mount = request.args?.find(arg => arg.startsWith('type=bind,source='));
      const scratch = mount!.slice('type=bind,source='.length).split(',target=')[0]!;
      const wait = async (): Promise<PluginProcessResult> => {
        await writeFile(join(scratch, 'worker.bundle'), body);
        await mkdir(join(scratch, 'project', 'public'), { recursive: true });
        const assets = [];
        for (let i = 1; i <= 4; i++) {
          const name = `file${i}.bin`;
          await writeFile(join(scratch, 'project', 'public', name), Uint8Array.from([i]));
          assets.push({ path: `project/public/${name}`, url: `/${name}`, hash: `hash-${i}`, size: 1, contentType: 'application/octet-stream' });
        }
        await writeFile(join(scratch, 'worker.prepared.json'), JSON.stringify({ assets, assetConfig: { run_worker_first: false } }));
        return {
          termination: { observed: { kind: 'exit', exitCode: 0 }, requestedBy: { kind: 'none' } },
          stdout: new Uint8Array(), stderr: new Uint8Array(), stdoutTruncated: false, stderrTruncated: false,
        };
      };
      return {
        async waitForExit() { return (await wait()).termination; },
        wait, dispose: async () => {}, write: async () => {}, closeStdin: async () => {}, onOutput: () => ({ dispose() {} }),
      };
    });
    const unsupported = async (): Promise<never> => { throw new Error('Unexpected'); };
    const exec: ExecService = {
      spawn, run: unsupported, agentCli: { checkReadiness: unsupported },
      prepareNativeSocketDirectory: unsupported, withSpawnAdmission: unsupported,
      systemTools: { async resolve() { return { executable: { kind: 'systemTool', id: 'docker' }, executablePath: '/native/docker' }; } },
      clients: { spawn: unsupported, connectJsonRpc: unsupported },
    };
    const materialize = vi.fn(async () => ({
      environmentId: 'environment', environmentInstanceId: 'instance', deploymentId: 'receipt',
      machineId: 'controller', installationId: 'installation', rootPath: root, manifestFingerprint: 'approved-source',
      assertCurrent: async () => {}, commit: unsupported, abort: async () => {},
    }));

    let uploadInFlight = 0;
    let uploadPeak = 0;
    let uploadCalls = 0;
    let releaseUploads!: () => void;
    const uploadGate = new Promise<void>(resolve => { releaseUploads = resolve; });
    const versionId = '023e105f-2a42-4f8b-a1c1-73f6a2a30c0f';

    const http = createPluginHttpFixture({
      async request(request) {
        if (request.url.endsWith('/assets-upload-session')) {
          return jsonResponse({
            jwt: 'session-jwt',
            // 4 unique buckets + 1 duplicate bucket ('hash-1') -> 4 actual uploads, bounded concurrency 3
            buckets: [['hash-1'], ['hash-2'], ['hash-3'], ['hash-4'], ['hash-1']],
          });
        }
        if (request.url.includes('/workers/assets/upload')) {
          uploadCalls += 1;
          uploadInFlight += 1;
          uploadPeak = Math.max(uploadPeak, uploadInFlight);
          try {
            if (uploadInFlight === 3) releaseUploads();
            else if (uploadCalls <= 3) await waitOrTimeout(uploadGate);
            return jsonResponse(uploadCalls === 4 ? { jwt: 'completion-jwt' } : {});
          } finally {
            uploadInFlight -= 1;
          }
        }
        if (request.url.endsWith('/workers/workers/worker-tag')) return jsonResponse({ id: 'worker-tag', name: 'app' });
        if (request.method === 'GET') {
          return jsonResponse({ deployments: [{ id: 'd1', versions: [{ version_id: versionId, percentage: 100 }] }] });
        }
        return jsonResponse({ id: 'app', deployment_id: versionId });
      },
    });

    const kit = await createPluginTestkit({
      manifest: entry.manifest, module: entry,
      services: { http, exec, deploymentSource: { materialize } },
    });
    try {
      const outcome = await kit.invokeAction('workers-upload', {
        v: 1, serverId: 'home', environmentId: 'environment', expectedRevision: 1, credentialRef: account,
        credentialPrincipal: {
          kind: 'account', accountId: 'owner',
          purpose: { consumer: { pluginId: entry.manifest.id, localId: 'workers-upload' }, purpose: 'deploy.manage' },
          target: { kind: 'account', account },
        },
        providerIdentity: { providerAccountId: 'account', providerResourceId: 'worker-tag', providerEnvironment: 'script:app' },
        providerEnvironment: { kind: 'native', selection: { kind: 'script', scriptName: 'app' } },
        preparedNative: { projectName: 'app' },
        targetLinkId: 'link', expectedTargetLinkRevision: 1, deploymentId: 'receipt',
        expectedDeploymentRevision: 1, actionOperationId: 'operation', sourceMethod: 'upload',
        sourceIntent: {
          kind: 'repository', projectSourceId: 'source', sourceRevision: 1, sha: 'f'.repeat(40),
          compose: { path: 'compose.yaml', profiles: [], services: [] },
        },
      });
      expect(outcome).toMatchObject({ state: 'succeeded', providerDeploymentId: `version:${versionId}` });
      expect(uploadCalls).toBe(4);
      expect(uploadPeak).toBe(3);
    } finally {
      await kit.dispose();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('attributes malformed dnsRecords output to GET /zones/{zone_id}/dns_records even when concurrent with DELETE', async () => {
  const tunnelId = '61bc2c65-9253-4917-8f74-05587547bfa2';
  const cname = `${tunnelId}.cfargotunnel.com`;
  const credentialBindings = {
    GET: { kind: 'connectedAccountPurpose', purpose: 'tunnel.manage', origin: 'https://api.cloudflare.com', method: 'GET', headerNames: ['authorization'] },
    PUT: { kind: 'connectedAccountPurpose', purpose: 'tunnel.manage', origin: 'https://api.cloudflare.com', method: 'PUT', headerNames: ['authorization'] },
    POST: { kind: 'connectedAccountPurpose', purpose: 'tunnel.manage', origin: 'https://api.cloudflare.com', method: 'POST', headerNames: ['authorization'] },
    DELETE: { kind: 'connectedAccountPurpose', purpose: 'tunnel.manage', origin: 'https://api.cloudflare.com', method: 'DELETE', headerNames: ['authorization'] },
  } as const satisfies CloudflareRouteRequest['credentialBindings'];

  let putDone = false;
  let releaseDnsGet!: () => void;
  const dnsGetGate = new Promise<void>(resolve => { releaseDnsGet = resolve; });

  const http = createPluginHttpFixture({
    async request(req) {
      const method = req.method ?? 'GET';
      const url = new URL(req.url);
      if (url.pathname.endsWith(`/cfd_tunnel/${tunnelId}`) && method === 'GET') {
        return jsonResponse({ id: tunnelId, account_tag: accountId, name: 't', deleted_at: null, config_src: 'cloudflare' });
      }
      if (url.pathname.endsWith('/configurations') && method === 'GET') {
        return jsonResponse({
          config: {
            ingress: [
              { hostname: 'remove.example.test', service: 'http://old:8080' },
              { service: 'http_status:404' },
            ],
          },
        });
      }
      if (url.pathname.endsWith('/configurations') && method === 'PUT') {
        putDone = true;
        return jsonResponse({ config: {} });
      }
      if (url.pathname.endsWith('/dns_records') && method === 'GET') {
        if (!putDone) {
          const name = url.searchParams.get('name');
          const records = name === 'remove.example.test'
            ? [{ id: 'rec-old', name: 'remove.example.test', type: 'CNAME', content: cname, proxied: true }]
            : [];
          return jsonResponse(records, 200, { result_info: { page: 1, per_page: 20, total_count: records.length } });
        }
        // Wait until concurrent DELETE has started (overwriting shared operation), then return malformed non-array result
        await waitOrTimeout(dnsGetGate);
        return jsonResponse('not-an-array');
      }
      if (url.pathname.includes('/dns_records/') && method === 'DELETE') {
        releaseDnsGet();
        return jsonResponse({ id: 'rec-old' });
      }
      throw new Error(`Unexpected request: ${method} ${req.url}`);
    },
  });

  const result = await reconcileOwnedCloudflareRoutes({
    http,
    credentialBindings,
    signal: new AbortController().signal,
    accountId,
    zoneId,
    tunnelId,
    owned: [{ hostname: 'remove.example.test', expectedService: 'http://old:8080' }],
    desired: [{ hostname: 'add.example.test', service: 'http://new:8080' }],
    dnsOwnership: [{ hostname: 'remove.example.test', recordId: 'rec-old' }],
  });

  expect(result).toMatchObject({
    kind: 'unknown',
    code: 'invalid_provider_output',
    providerOutput: 'GET /zones/{zone_id}/dns_records: result expected array',
  });
});

it('stops and drains sibling workersUpload bucket workers on error with zero post-rejection uploads', async () => {
  const root = await mkdtemp(join(tmpdir(), 'workers-upload-drain-'));
  try {
    await writeFile(join(root, 'worker.ts'), 'export default { fetch: () => new Response("ok") };');
    const form = new FormData();
    form.set('metadata', JSON.stringify({ main_module: 'worker.js', compatibility_date: '2026-11-01' }));
    form.set('worker.js', new Blob(['export default { fetch: () => new Response("ok") };'], { type: 'application/javascript+module' }), 'worker.js');
    const encoded = new Response(form);
    const body = new Uint8Array(await encoded.arrayBuffer());

    const spawn = vi.fn(async (request: PluginExecSpawnRequest): Promise<PluginProcessHandle> => {
      const mount = request.args?.find(arg => arg.startsWith('type=bind,source='));
      const scratch = mount!.slice('type=bind,source='.length).split(',target=')[0]!;
      const wait = async (): Promise<PluginProcessResult> => {
        await writeFile(join(scratch, 'worker.bundle'), body);
        await mkdir(join(scratch, 'project', 'public'), { recursive: true });
        const assets = [];
        for (let i = 1; i <= 6; i++) {
          const name = `file${i}.bin`;
          await writeFile(join(scratch, 'project', 'public', name), Uint8Array.from([i]));
          assets.push({ path: `project/public/${name}`, url: `/${name}`, hash: `hash-${i}`, size: 1, contentType: 'application/octet-stream' });
        }
        await writeFile(join(scratch, 'worker.prepared.json'), JSON.stringify({ assets, assetConfig: { run_worker_first: false } }));
        return {
          termination: { observed: { kind: 'exit', exitCode: 0 }, requestedBy: { kind: 'none' } },
          stdout: new Uint8Array(), stderr: new Uint8Array(), stdoutTruncated: false, stderrTruncated: false,
        };
      };
      return {
        async waitForExit() { return (await wait()).termination; },
        wait, dispose: async () => {}, write: async () => {}, closeStdin: async () => {}, onOutput: () => ({ dispose() {} }),
      };
    });
    const unsupported = async (): Promise<never> => { throw new Error('Unexpected'); };
    const exec: ExecService = {
      spawn, run: unsupported, agentCli: { checkReadiness: unsupported },
      prepareNativeSocketDirectory: unsupported, withSpawnAdmission: unsupported,
      systemTools: { async resolve() { return { executable: { kind: 'systemTool', id: 'docker' }, executablePath: '/native/docker' }; } },
      clients: { spawn: unsupported, connectJsonRpc: unsupported },
    };
    const materialize = vi.fn(async () => ({
      environmentId: 'environment', environmentInstanceId: 'instance', deploymentId: 'receipt',
      machineId: 'controller', installationId: 'installation', rootPath: root, manifestFingerprint: 'approved-source',
      assertCurrent: async () => {}, commit: unsupported, abort: async () => {},
    }));

    let uploadCalls = 0;
    let inFlight = 0;
    let settled = false;
    let postSettlementActivity = 0;

    const http = createPluginHttpFixture({
      async request(request) {
        if (request.url.endsWith('/assets-upload-session')) {
          return jsonResponse({
            jwt: 'session-jwt',
            buckets: [['hash-1'], ['hash-2'], ['hash-3'], ['hash-4'], ['hash-5'], ['hash-6']],
          });
        }
        if (request.url.includes('/workers/assets/upload')) {
          if (settled) postSettlementActivity += 1;
          uploadCalls += 1;
          const callIndex = uploadCalls;
          inFlight += 1;
          try {
            if (callIndex === 1) {
              return jsonResponse(null, 500);
            }
            await new Promise(resolve => setTimeout(resolve, 40));
            return jsonResponse({});
          } finally {
            inFlight -= 1;
          }
        }
        return jsonResponse({});
      },
    });

    const kit = await createPluginTestkit({
      manifest: entry.manifest, module: entry,
      services: { http, exec, deploymentSource: { materialize } },
    });
    try {
      await expect(kit.invokeAction('workers-upload', {
        v: 1, serverId: 'home', environmentId: 'environment', expectedRevision: 1, credentialRef: account,
        credentialPrincipal: {
          kind: 'account', accountId: 'owner',
          purpose: { consumer: { pluginId: entry.manifest.id, localId: 'workers-upload' }, purpose: 'deploy.manage' },
          target: { kind: 'account', account },
        },
        providerIdentity: { providerAccountId: 'account', providerResourceId: 'worker-tag', providerEnvironment: 'script:app' },
        providerEnvironment: { kind: 'native', selection: { kind: 'script', scriptName: 'app' } },
        preparedNative: { projectName: 'app' },
        targetLinkId: 'link', expectedTargetLinkRevision: 1, deploymentId: 'receipt',
        expectedDeploymentRevision: 1, actionOperationId: 'operation', sourceMethod: 'upload',
        sourceIntent: {
          kind: 'repository', projectSourceId: 'source', sourceRevision: 1, sha: 'f'.repeat(40),
          compose: { path: 'compose.yaml', profiles: [], services: [] },
        },
      })).rejects.toMatchObject({ code: expect.any(String) });
      settled = true;
      // All in-flight sibling workers must already be drained before rejection, and queued buckets 4-6 must not start.
      expect(inFlight).toBe(0);
      expect(uploadCalls).toBeLessThanOrEqual(3);
      await new Promise(resolve => setTimeout(resolve, 60));
      expect(postSettlementActivity).toBe(0);
    } finally {
      await kit.dispose();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
