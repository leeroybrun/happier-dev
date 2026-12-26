import { expect, it } from 'vitest';
import { createPluginHttpFixture, createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import type { HttpRequest } from '@happier-dev/plugin-sdk/http';
import * as entry from '../index.js';
import { activateAccount } from '../account.js';

const account = { service: { pluginId: 'happier.machine.vercel', localId: 'vercel-account' }, accountId: 'fixture' };
const input = { v: 1, serverId: 'home', environmentId: 'environment', expectedRevision: 1,
  targetLinkId: 'link', expectedTargetLinkRevision: 1, credentialRef: account,
  credentialPrincipal: { kind: 'account', accountId: 'owner', purpose: {
    consumer: { pluginId: entry.manifest.id, localId: 'targets-inspect-v1' }, purpose: 'deploy.manage' }, target: { kind: 'account', account } },
  providerIdentity: { providerAccountId: 'team_exact', providerResourceId: 'prj_exact', providerEnvironment: 'preview:main' },
  providerEnvironment: { kind: 'native', selection: { kind: 'preview', gitBranch: 'main' } }, domainId: 'domain', domain: { hostname: 'app.example.test' } };

it('rejects a project-wide Preview Domain selection before accessing Production Domains', async () => {
  const requests: HttpRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({
      name: input.domain.hostname, projectId: input.providerIdentity.providerResourceId, verified: true, misconfigured: false,
    })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: { ...entry, activateAccount }, services: { http } });
  try {
    const preview = { ...input, providerIdentity: { ...input.providerIdentity, providerEnvironment: 'preview' },
      providerEnvironment: { kind: 'native', selection: { kind: 'preview' } } };
    for (const action of ['domains-add', 'domains-read', 'domains-verify', 'domains-remove']) {
      await expect(kit.invokeAction(action, preview)).rejects.toMatchObject({ code: 'unsupported_action',
        details: { reason: 'preview_domain_requires_branch' } });
    }
    expect(requests).toEqual([]);
  } finally { await kit.dispose(); }
});

it('adds, checks and removes only the exact preview Domain without changing DNS configuration', async () => {
  const requests: HttpRequest[] = [];
  let removed = false;
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    if (removed) return { status: 404, headers: {}, body: new TextEncoder().encode(JSON.stringify({ error: { code: 'not_found' } })) };
    if (new URL(request.url).pathname.endsWith('/config')) {
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ misconfigured: false })) };
    }
    if (request.method === 'DELETE') {
      removed = true;
      return { status: 200, headers: {}, body: new TextEncoder().encode('"removed"') };
    }
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({
      name: 'app.example.test', projectId: 'prj_exact', gitBranch: 'main', verified: false,
      verification: [{ type: 'TXT', domain: '_vercel.app.example.test', value: 'verification-token' }] })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: { ...entry, activateAccount }, services: { http } });
  try {
    expect(entry.manifest.contributes.deploymentTargets?.[0]).toMatchObject({ actions: { domains: {
      add: 'domains-add', read: 'domains-read', verify: 'domains-verify', remove: 'domains-remove' } } });
    for (const action of ['domains-add', 'domains-verify']) {
      await expect(kit.invokeAction(action, input)).resolves.toMatchObject({ v: 1, hostname: 'app.example.test', state: 'pending',
        dns: [{ type: 'TXT', name: '_vercel.app.example.test', value: 'verification-token' }] });
    }
    await expect(kit.invokeAction('domains-remove', input)).resolves.toMatchObject({ state: 'removed' });
    expect(requests.map(request => [request.method, new URL(request.url).pathname])).toEqual([
      ['POST', '/v10/projects/prj_exact/domains'], ['GET', '/v6/domains/app.example.test/config'],
      ['GET', '/v9/projects/prj_exact/domains/app.example.test'], ['GET', '/v6/domains/app.example.test/config'],
      ['GET', '/v9/projects/prj_exact/domains/app.example.test'],
      ['DELETE', '/v9/projects/prj_exact/domains/app.example.test'],
      ['GET', '/v9/projects/prj_exact/domains/app.example.test'],
    ]);
    expect(requests.every(request => new URL(request.url).searchParams.get('teamId') === 'team_exact')).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(requests[0]!.body))).toEqual({ name: 'app.example.test', gitBranch: 'main' });
  } finally { await kit.dispose(); }
});

it('settles an explicitly retried Add only when the exact Preview Domain already exists', async () => {
  const methods: string[] = [];
  let branch: string | null = 'main';
  const http = createPluginHttpFixture({ async request(request) {
    methods.push(request.method ?? 'GET');
    const config = new URL(request.url).pathname.endsWith('/config');
    const response = request.method === 'POST' ? { status: 409, data: { error: { code: 'domain_already_in_use' } } }
      : config ? { status: 200, data: { misconfigured: false } }
      : branch === null ? { status: 404, data: { error: { code: 'not_found' } } }
      : { status: 200, data: { name: input.domain.hostname, projectId: 'prj_exact', gitBranch: branch, verified: true } };
    return { status: response.status, headers: {}, body: new TextEncoder().encode(JSON.stringify(response.data)) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: { ...entry, activateAccount }, services: { http } });
  try {
    await expect(kit.invokeAction('domains-add', input)).resolves.toEqual({ v: 1, hostname: input.domain.hostname, state: 'active', dns: [] });
    branch = 'another-branch';
    await expect(kit.invokeAction('domains-add', input)).rejects.toMatchObject({ code: 'target_mismatch' });
    branch = null;
    await expect(kit.invokeAction('domains-add', input)).rejects.toMatchObject({
      data: { failureCause: { httpStatus: 409, errorCode: 'domain_already_in_use' } },
    });
    expect(methods.filter(method => method !== 'GET')).toEqual(['POST', 'POST', 'POST']);
  } finally { await kit.dispose(); }
});

it.each(['already absent', 'DELETE returns 404'] as const)('settles Domain removal from the Vercel 404 fact (%s)', async shape => {
  let absent = shape === 'already absent';
  const http = createPluginHttpFixture({ async request(request) {
    if (request.method === 'DELETE') absent = true;
    return { status: absent ? 404 : 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(absent
      ? { error: { code: 'not_found' } }
      : { name: input.domain.hostname, projectId: 'prj_exact', gitBranch: 'main', verified: true })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: { ...entry, activateAccount }, services: { http } });
  try { await expect(kit.invokeAction('domains-remove', input)).resolves.toMatchObject({ state: 'removed' }); }
  finally { await kit.dispose(); }
});

it.each(['domains-read', 'domains-verify'])('starts both exact GETs together through %s', async action => {
  const pending = new Map<string, () => void>();
  let released = false;
  let signalFirstStart!: () => void;
  const firstStart = new Promise<void>(resolve => { signalFirstStart = resolve; });
  const http = createPluginHttpFixture({ async request(request) {
    const path = new URL(request.url).pathname;
    if (!released) await new Promise<void>(resolve => { pending.set(`${request.method} ${path}`, resolve); signalFirstStart(); });
    const body = path.endsWith('/config') ? { misconfigured: false }
      : { name: input.domain.hostname, projectId: 'prj_exact', gitBranch: 'main', verified: true };
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(body)) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: { ...entry, activateAccount }, services: { http } });
  const result = kit.invokeAction(action, input);
  await firstStart;
  const firstStage = [...pending.keys()];
  // Release requests even on RED so the losing serial path can finish.
  released = true;
  for (const release of pending.values()) release();
  try {
    await expect(result).resolves.toMatchObject({ state: 'active', dns: [] });
    expect(firstStage).toEqual(['GET /v9/projects/prj_exact/domains/app.example.test', 'GET /v6/domains/app.example.test/config']);
  } finally { await kit.dispose(); }
});

it('keeps Domain removal uncertain when Vercel acknowledges DELETE but still returns the Domain', async () => {
  const http = createPluginHttpFixture({ async request(request) {
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(request.method === 'DELETE' ? 'removed'
      : { name: input.domain.hostname, projectId: 'prj_exact', gitBranch: 'main', verified: true })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: { ...entry, activateAccount }, services: { http } });
  try { await expect(kit.invokeAction('domains-remove', input)).rejects.toMatchObject({ code: 'outcome_unknown' }); }
  finally { await kit.dispose(); }
});

it('retains an ambiguous remote mutation without retrying or reporting absence', async () => {
  const requests: HttpRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) { requests.push(request); throw new Error('transport lost'); } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: { ...entry, activateAccount }, services: { http } });
  try {
    await expect(kit.invokeAction('domains-add', input)).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(requests.map(request => request.method)).toEqual(['POST']);
  } finally { await kit.dispose(); }
});


it('returns routing records with ownership challenges and stays pending until both are satisfied', async () => {
  let verified = false;
  let misconfigured = true;
  const http = createPluginHttpFixture({ async request(request) {
    const config = new URL(request.url).pathname.endsWith('/config');
    const body = config ? { misconfigured, recommendedCNAME: [{ rank: 1, value: 'project.vercel-dns.example' }] }
      : { name: 'app.example.test', projectId: 'prj_exact', gitBranch: 'main', verified,
        verification: verified ? [] : [{ type: 'TXT', domain: '_vercel.app.example.test', value: 'ownership' }] };
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(body)) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: { ...entry, activateAccount }, services: { http } });
  try {
    await expect(kit.invokeAction('domains-verify', input)).resolves.toMatchObject({ state: 'pending', dns: [
      { type: 'TXT', name: '_vercel.app.example.test', value: 'ownership' },
      { type: 'CNAME', name: 'app.example.test', value: 'project.vercel-dns.example' },
    ] });
    misconfigured = false;
    await expect(kit.invokeAction('domains-verify', input)).resolves.toMatchObject({ state: 'pending', dns: [
      { type: 'TXT', name: '_vercel.app.example.test', value: 'ownership' },
    ] });
    verified = true;
    await expect(kit.invokeAction('domains-verify', input)).resolves.toEqual({ v: 1, hostname: 'app.example.test', state: 'active', dns: [] });
    misconfigured = true;
    await expect(kit.invokeAction('domains-verify', input)).resolves.toMatchObject({ state: 'pending', dns: [
      { type: 'CNAME', name: 'app.example.test', value: 'project.vercel-dns.example' },
    ] });
  } finally { await kit.dispose(); }
});


it.each([
  ['example.test', [{ type: 'A', name: 'example.test', value: '192.0.2.1' }]],
  ['app.example.test', [{ type: 'CNAME', name: 'app.example.test', value: 'preferred.vercel-dns.example' }]],
])('offers only the preferred, non-conflicting routing records for %s', async (hostname, dns) => {
  const http = createPluginHttpFixture({ async request(request) {
    const config = new URL(request.url).pathname.endsWith('/config');
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(config ? {
      misconfigured: true,
      recommendedCNAME: [{ rank: 2, value: 'secondary.vercel-dns.example' }, { rank: 1, value: 'preferred.vercel-dns.example' }],
      recommendedIPv4: [{ rank: 2, value: ['192.0.2.2'] }, { rank: 1, value: ['192.0.2.1'] }],
    } : { name: hostname, apexName: 'example.test', projectId: 'prj_exact', gitBranch: 'main', verified: true })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: { ...entry, activateAccount }, services: { http } });
  try {
    await expect(kit.invokeAction('domains-read', { ...input, domain: { hostname } })).resolves.toEqual({ v: 1, hostname, state: 'pending', dns });
  } finally { await kit.dispose(); }
});

it('reports an absent exact project Domain before any config refusal on Verify', async () => {
  const requests: HttpRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    const isConfig = new URL(request.url).pathname.endsWith('/config');
    return { status: isConfig ? 403 : 404, headers: {},
      body: new TextEncoder().encode(JSON.stringify({ error: { code: isConfig ? 'forbidden' : 'not_found' } })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: { ...entry, activateAccount }, services: { http } });
  try {
    await expect(kit.invokeAction('domains-verify', input)).rejects.toMatchObject({ code: 'deployment_unavailable',
      data: { failureCause: { httpStatus: 404, errorCode: 'not_found' } } });
    expect(requests.map(request => [request.method, new URL(request.url).pathname])).toEqual([
      ['GET', '/v9/projects/prj_exact/domains/app.example.test'], ['GET', '/v6/domains/app.example.test/config'],
    ]);
  } finally { await kit.dispose(); }
});

it('keeps a token denied domain access as a typed refusal rather than pending ownership', async () => {
  const requests: HttpRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    return { status: 403, headers: {}, body: new TextEncoder().encode(JSON.stringify({ error: { code: 'forbidden' } })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: { ...entry, activateAccount }, services: { http } });
  try {
    await expect(kit.invokeAction('domains-verify', input)).rejects.toMatchObject({ code: 'deployment_access_denied',
      data: { failureCause: { httpStatus: 403, errorCode: 'forbidden' } } });
    expect(requests.map(request => request.method)).toEqual(['GET', 'GET']);
  } finally { await kit.dispose(); }
});

it('keeps the initial delete refusal when confirmation cannot read the Domain', async () => {
  const methods: string[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    methods.push(request.method ?? 'GET');
    const status = request.method === 'DELETE' ? 409 : methods.length === 1 ? 200 : 503;
    const body = status === 200 ? { name: input.domain.hostname, projectId: 'prj_exact', gitBranch: 'main', verified: true }
      : { error: { code: status === 409 ? 'domain_in_use' : 'unavailable' } };
    return { status, headers: {}, body: new TextEncoder().encode(JSON.stringify(body)) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: { ...entry, activateAccount }, services: { http } });
  try {
    await expect(kit.invokeAction('domains-remove', input)).rejects.toMatchObject({
      code: 'provider_request_failed', data: { failureCause: { errorCode: 'domain_in_use', httpStatus: 409 } },
    });
    expect(methods).toEqual(['GET', 'DELETE', 'GET']);
  } finally { await kit.dispose(); }
});
