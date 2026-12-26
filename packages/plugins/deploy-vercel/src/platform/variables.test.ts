import { expect, it } from 'vitest';
import { createDeploymentVariableBindingV1 } from '@happier-dev/deployment-protocol/testing/v1';
import { createPluginHttpFixture, createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import type { HttpRequest } from '@happier-dev/plugin-sdk/http';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import * as entry from '../index.js';
import { recordedVercelEnvironment } from './fixtures/environmentResponse.js';
import { createVercelPluginTestkit } from './fixtures/connectedTeam.js';

const unavailableSecretCustody = {
  async readSavedSecret(): Promise<never> { throw new PluginError({ code: 'plugin_service_unavailable' }); },
  async saveShared(): Promise<never> { throw new Error('Unexpected Saved Secret write'); },
  async status(): Promise<never> { throw new Error('Unexpected Saved Secret status read'); },
  async get(): Promise<never> { throw new Error('Unexpected Saved Secret get'); },
  async set(): Promise<never> { throw new Error('Unexpected Saved Secret write'); },
  async delete(): Promise<never> { throw new Error('Unexpected Saved Secret delete'); },
};

const account = { service: { pluginId: 'happier.machine.vercel', localId: 'vercel-account' }, accountId: 'fixture' };
const common = { v: 1, serverId: 'home', environmentId: 'environment', expectedRevision: 1,
  targetLinkId: 'link', expectedTargetLinkRevision: 1, credentialRef: account,
  credentialPrincipal: { kind: 'account', accountId: 'owner', purpose: {
    consumer: { pluginId: entry.manifest.id, localId: 'targets-inspect-v1' }, purpose: 'deploy.manage' }, target: { kind: 'account', account } },
  providerIdentity: { providerAccountId: 'team_exact', providerResourceId: 'prj_exact', providerEnvironment: 'production' },
  providerEnvironment: { kind: 'native', selection: { kind: 'production' } } };

it('writes a telemetry Saved Secret as sensitive OTLP headers and discards the provider echo', async () => {
  const rawToken = 'telemetry-fixture-token';
  let written: Record<string, unknown> | undefined;
  const http = createPluginHttpFixture({ async request(request) {
    if (request.method === 'POST') written = JSON.parse(new TextDecoder().decode(request.body));
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(request.method === 'GET' ? { envs: [] }
      : { created: { ...written, id: 'headers', target: ['production'], updatedAt: 1 }, failed: [] })) };
  } });
  const unsupported = async (): Promise<never> => { throw new Error('Unexpected secret mutation'); };
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http,
    secrets: { readSavedSecret: async () => rawToken, saveShared: unsupported, status: unsupported,
      get: unsupported, set: unsupported, delete: unsupported } } });
  try {
    const result = await kit.invokeAction('variables-sync', { ...common, desiredRevision: 2, owned: [],
      set: [{ ...createDeploymentVariableBindingV1({ name: 'OTEL_EXPORTER_OTLP_HEADERS', phase: 'runtime',
        source: { kind: 'secret', ref: 'happier:shared-secret:v1:telemetry', resourceRevision: 1 } }),
        managedBy: 'telemetry', valueFormat: 'otelAuthorizationHeader' }],
      remove: [], useOurs: [], keepTheirs: [] });
    expect(written).toMatchObject({ type: 'sensitive', value: `Authorization=Bearer%20${rawToken}` });
    expect(result).toMatchObject({ failures: [], owned: [{ key: 'OTEL_EXPORTER_OTLP_HEADERS', providerId: 'headers' }] });
    expect(JSON.stringify(result)).not.toContain(rawToken);
  } finally { await kit.dispose(); }
});

it('sends both a plain and a secret build variable to Vercel', async () => {
  const writes: Record<string, unknown>[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    if (request.method === 'GET') return { status: 200, headers: {}, body: new TextEncoder().encode('{"envs":[]}') };
    const batch = JSON.parse(new TextDecoder().decode(request.body)) as Record<string, unknown>[];
    writes.push(...batch);
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({
      created: batch.map(row => ({ ...row, id: row.key, target: ['production'], updatedAt: 1 })), failed: [],
    })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http,
    secrets: { ...unavailableSecretCustody, async readSavedSecret() { return 'fixture-build-secret'; } } } });
  try {
    await expect(kit.invokeAction('variables-sync', { ...common, desiredRevision: 2, owned: [],
      set: [createDeploymentVariableBindingV1({ name: 'BUILD_MODE', phase: 'build', source: { kind: 'value', value: 'release' } }),
        createDeploymentVariableBindingV1({ name: 'BUILD_SECRET', phase: 'build',
          source: { kind: 'secret', ref: 'happier:shared-secret:v1:build', resourceRevision: 1 } })],
      remove: [], useOurs: [], keepTheirs: [],
    })).resolves.toMatchObject({ failures: [], owned: [{ key: 'BUILD_MODE' }, { key: 'BUILD_SECRET' }] });
    expect(writes).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'BUILD_MODE', value: 'release' }),
      expect.objectContaining({ key: 'BUILD_SECRET', type: 'sensitive', value: 'fixture-build-secret' }),
    ]));
  } finally { await kit.dispose(); }
});

// Constructed vectors follow Vercel's project-env GET/POST/DELETE schemas,
// inspected 2026-11-10. Provider values deliberately appear in list/write echoes.
it('preserves retained ownership without contacting Vercel when a mixed sync cannot open a secret', async () => {
  const requests: HttpRequest[] = [];
  const privateValue = 'fixture-private-provider-variable';
  const savedRef = 'happier:shared-secret:v1:token';
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    const body = request.method === 'GET' ? { envs: [
      { id: 'foreign-id', key: 'FOREIGN', type: 'sensitive', target: ['production'], updatedAt: 10, value: privateValue },
      { id: 'old-id', key: 'OLD', type: 'sensitive', target: ['production'], updatedAt: 20, value: privateValue },
      { id: 'preview-id', key: 'PREVIEW', type: 'plain', target: ['preview'], value: 'preview-only' },
    ] } : request.method === 'POST' ? { created: { id: 'new-id', key: 'TOKEN', type: 'sensitive', target: ['production'], updatedAt: 30, value: privateValue }, failed: [] } : {};
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(body)) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http, secrets: unavailableSecretCustody } });
  try {
    const owned = [{ key: 'OLD', providerId: 'old-id', desiredRevision: 1, providerRevision: '20' }];
    const keep = { key: 'FOREIGN', providerId: 'foreign-id', desiredRevision: 1, providerRevision: '1' };
    const result = await kit.invokeAction('variables-sync', { ...common, desiredRevision: 2, owned: [...owned, keep],
      set: [createDeploymentVariableBindingV1({ phase: 'runtime', name: 'TOKEN', source: { kind: 'secret', ref: savedRef, resourceRevision: 3 } })],
      remove: ['OLD', 'FOREIGN'], useOurs: [], keepTheirs: ['FOREIGN'] });
    expect(requests).toEqual([]);
    expect(result).toMatchObject({ v: 1, variables: [], failures: [{ key: 'TOKEN', code: 'plugin_secret_custody_unavailable' }] });
    expect(JSON.stringify(result)).not.toContain(privateValue);
    const retained = (result as { owned: typeof owned }).owned;
    await expect(kit.invokeAction('variables-sync', { ...common, desiredRevision: 3,
      owned: retained, set: [], remove: retained.filter(row => row.key === 'FOREIGN').map(row => row.key),
      useOurs: [], keepTheirs: [] })).resolves.toMatchObject({ owned, failures: [] });
    expect(entry.manifest.contributes.deploymentTargets?.[0]).toMatchObject({ actions: { variables: { read: 'variables-read', sync: 'variables-sync' } } });
  } finally { await kit.dispose(); }
});

it('requires the reviewed Use ours choice for drift and relinquishes Keep theirs without an external write', async () => {
  const requests: HttpRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ envs: [
      { id: 'changed', key: 'TOKEN', type: 'plain', target: ['production'], updatedAt: 30, value: 'vendor-change' },
      { id: 'keep', key: 'KEEP', type: 'plain', target: ['production'], updatedAt: 40, value: 'vendor-choice' },
      { id: 'foreign', key: 'FOREIGN', type: 'plain', target: ['production'], value: 'unowned' },
    ] })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const result = await kit.invokeAction('variables-sync', { ...common, desiredRevision: 2,
      owned: [{ key: 'TOKEN', providerId: 'changed', desiredRevision: 1, providerRevision: '20' },
        { key: 'KEEP', providerId: 'keep', desiredRevision: 1, providerRevision: '20' }],
      set: [createDeploymentVariableBindingV1({ phase: 'runtime', name: 'TOKEN', source: { kind: 'value', value: 'desired' } })],
      remove: ['KEEP', 'FOREIGN'], useOurs: [], keepTheirs: ['KEEP'] });
    expect(result).toMatchObject({ owned: [{ key: 'TOKEN', providerId: 'changed', desiredRevision: 1, providerRevision: '20' }],
      failures: [{ key: 'TOKEN', code: 'deployment_conflict' }] });
    expect(requests.map(request => request.method)).toEqual(['GET']);
  } finally { await kit.dispose(); }
});

it.each<{ environment: { kind: 'production' } | { kind: 'custom'; id: string }; target: string[];
  customEnvironmentIds: string[]; remainingTarget: string[]; remainingCustom: string[] }>([
  { environment: { kind: 'production' }, target: ['production', 'preview'], customEnvironmentIds: [],
    remainingTarget: ['preview'], remainingCustom: [] },
  { environment: { kind: 'custom', id: 'custom-here' }, target: ['preview'], customEnvironmentIds: ['custom-here', 'custom-other'],
    remainingTarget: ['preview'], remainingCustom: ['custom-other'] },
])('removes owned scope $environment.kind while preserving other environments on the provider row', async sample => {
  // HTTP owns the provider state. A whole-row DELETE destroys the other scope.
  let row: Record<string, unknown> | null = { id: 'shared-row', key: 'TOKEN', type: 'sensitive',
    target: sample.target, customEnvironmentIds: sample.customEnvironmentIds, updatedAt: 20, value: 'private-echo' };
  const http = createPluginHttpFixture({ async request(request) {
    if (request.method === 'DELETE') row = null;
    if (request.method === 'PATCH') row = { ...row, ...JSON.parse(new TextDecoder().decode(request.body)) };
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(
      request.method === 'GET' ? { envs: row ? [row] : [] } : row ?? {})) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const result = await kit.invokeAction('variables-sync', { ...common, providerEnvironment: { kind: 'native', selection: sample.environment },
      desiredRevision: 2, owned: [{ key: 'TOKEN', providerId: 'shared-row', desiredRevision: 1, providerRevision: '20' }],
      set: [], remove: ['TOKEN'], useOurs: [], keepTheirs: [] });
    expect(result).toMatchObject({ owned: [], variables: [], failures: [] });
    expect(row).toMatchObject({ id: 'shared-row', target: sample.remainingTarget,
      customEnvironmentIds: sample.remainingCustom, value: 'private-echo' });
    expect(JSON.stringify(result)).not.toContain('private-echo');
  } finally { await kit.dispose(); }
});

it('retains only successful per-key provenance when the provider refuses another key', async () => {
  const methods: string[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    methods.push(request.method ?? 'GET');
    const body = request.body ? JSON.parse(new TextDecoder().decode(request.body)) : undefined;
    const key = body?.key;
    const good = { ...recordedVercelEnvironment, id: 'good', key: 'GOOD', type: 'plain', target: ['production'], updatedAt: 1, value: 'plain' };
    if (Array.isArray(body)) {
      expect(body.map(row => row.key)).toEqual(['GOOD', 'FAIL']);
      return { status: 201, headers: {}, body: new TextEncoder().encode(JSON.stringify({
        created: [good], failed: [{ error: { code: 'forbidden', envVarKey: 'FAIL', message: 'private-echo' } }],
      })) };
    }
    return { status: key === 'FAIL' ? 403 : 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(
      request.method === 'GET' ? { envs: [] } : key === 'FAIL' ? { error: { code: 'forbidden', message: 'private-echo' } }
        : { created: good, failed: [] })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const result = await kit.invokeAction('variables-sync', { ...common, desiredRevision: 2, owned: [],
      set: ['GOOD', 'FAIL'].map(name => createDeploymentVariableBindingV1({ phase: 'runtime', name, source: { kind: 'value', value: 'plain' } })),
      remove: [], useOurs: [], keepTheirs: [] });
    expect(result).toMatchObject({ owned: [{ key: 'GOOD', providerId: 'good', desiredRevision: 2, providerRevision: '1' }],
      failures: [{ key: 'FAIL', code: 'provider_request_failed' }] });
    expect(methods).toEqual(['GET', 'POST']);
    expect(JSON.stringify(result)).not.toContain('private-echo');
  } finally { await kit.dispose(); }
});

it.each(['set', 'remove'] as const)('retains acknowledged ownership when a received %s refusal races with cancellation', async operation => {
  const controller = new AbortController();
  const requests: HttpRequest[] = [];
  const existing = { key: 'BAD', providerId: 'bad-id', desiredRevision: 1, providerRevision: '20' };
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    if (request.method === 'GET') return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ envs:
      operation === 'remove' ? [{ ...recordedVercelEnvironment, id: 'bad-id', key: 'BAD', type: 'plain',
        target: ['production'], updatedAt: 20 }] : [] })) };
    const body = request.body ? JSON.parse(new TextDecoder().decode(request.body)) : undefined;
    const good = { ...recordedVercelEnvironment, id: 'good-id', key: 'GOOD', type: 'plain', target: ['production'], updatedAt: 30 };
    if (Array.isArray(body)) {
      controller.abort();
      return { status: 201, headers: {}, body: new TextEncoder().encode(JSON.stringify({
        created: [good], failed: [{ error: { code: 'forbidden', envVarKey: 'BAD' } }],
      })) };
    }
    const key = body?.key ?? 'BAD';
    if (key === 'BAD') {
      controller.abort();
      return { status: 403, headers: {}, body: new TextEncoder().encode(JSON.stringify({ error: { code: 'forbidden' } })) };
    }
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ created: good, failed: [] })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const acknowledged = { key: 'GOOD', providerId: 'good-id', desiredRevision: 2, providerRevision: '30' };
    await expect(kit.invokeAction('variables-sync', { ...common, desiredRevision: 2,
      owned: operation === 'remove' ? [existing] : [],
      set: (operation === 'set' ? ['GOOD', 'BAD'] : ['GOOD']).map(name => createDeploymentVariableBindingV1({ phase: 'runtime', name,
        source: { kind: 'value', value: 'plain' } })), remove: operation === 'remove' ? ['BAD'] : [],
      useOurs: [], keepTheirs: [] }, { signal: controller.signal })).resolves.toMatchObject({
      owned: operation === 'remove' ? [existing, acknowledged] : [acknowledged],
      failures: [{ key: 'BAD', code: 'provider_request_failed' }],
    });
    expect(requests.map(request => request.method)).toEqual(operation === 'remove' ? ['GET', 'POST', 'DELETE'] : ['GET', 'POST']);
  } finally { await kit.dispose(); }
});

it('retains only successful per-key provenance when the provider explicitly refuses deletion', async () => {
  const owned = { key: 'TOKEN', providerId: 'owned', desiredRevision: 1, providerRevision: '20' };
  const http = createPluginHttpFixture({ async request(request) {
    return { status: request.method === 'GET' ? 200 : 401, headers: {},
      body: new TextEncoder().encode(JSON.stringify(request.method === 'GET' ? { envs: [
        { id: 'owned', key: 'TOKEN', type: 'sensitive', target: ['production'], updatedAt: 20, value: 'private-echo' },
      ] } : { error: { code: 'not_authorized', message: 'private-echo' } })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const result = await kit.invokeAction('variables-sync', { ...common, desiredRevision: 2, owned: [owned],
      set: [], remove: ['TOKEN'], useOurs: [], keepTheirs: [] });
    expect(result).toMatchObject({ owned: [owned], failures: [{ key: 'TOKEN', code: 'provider_request_failed' }] });
    expect(JSON.stringify(result)).not.toContain('private-echo');
  } finally { await kit.dispose(); }
});

it.each(['set', 'remove'] as const)('preserves a foreign replacement during %s when an owned key has a different provider identity', async operation => {
  let vendorValue = 'vendor-choice';
  const http = createPluginHttpFixture({ async request(request) {
    if (request.method === 'POST') vendorValue = JSON.parse(new TextDecoder().decode(request.body)).value;
    const row = { id: 'replacement', key: 'TOKEN', type: 'plain', target: ['production'], updatedAt: 30, value: vendorValue };
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(
      request.method === 'GET' ? { envs: [row] } : { created: row, failed: [] })) };
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const result = await kit.invokeAction('variables-sync', { ...common, desiredRevision: 2,
      owned: [{ key: 'TOKEN', providerId: 'deleted-old-row', desiredRevision: 1, providerRevision: '20' }],
      set: operation === 'set' ? [createDeploymentVariableBindingV1({ phase: 'runtime', name: 'TOKEN', source: { kind: 'value', value: 'desired' } })] : [],
      remove: operation === 'remove' ? ['TOKEN'] : [], useOurs: [], keepTheirs: [] });
    expect(vendorValue).toBe('vendor-choice');
    expect(result).toMatchObject({ failures: operation === 'set' ? [{ key: 'TOKEN', code: 'deployment_conflict' }] : [],
      variables: expect.arrayContaining([{ key: 'TOKEN', providerId: 'replacement', present: true, secret: false, owned: false,
        drift: 'unknown', providerRevision: '30' }]) });
    if (operation === 'remove') expect(result).toMatchObject({ owned: [] });
  } finally { await kit.dispose(); }
});

it('does not contact Vercel when the only requested variable needs an unavailable Saved Secret', async () => {
    const requests: string[] = [];
    const http = createPluginHttpFixture({ async request(request) {
      requests.push(request.method ?? 'GET');
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ envs: [] })) };
    } });
    const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http, secrets: unavailableSecretCustody } });
    try {
      const result = await kit.invokeAction('variables-sync', { ...common, desiredRevision: 2, owned: [],
        set: [createDeploymentVariableBindingV1({ phase: 'runtime', name: 'TOKEN', source: { kind: 'secret',
          ref: 'happier:shared-secret:v1:token', resourceRevision: 3 } })], remove: [], useOurs: [], keepTheirs: [] });
      expect(result).toMatchObject({ owned: [], failures: [{ key: 'TOKEN', code: 'plugin_secret_custody_unavailable' }] });
      expect(requests).toEqual([]);
      expect(JSON.stringify(result)).not.toContain('happier:shared-secret:');
    } finally { await kit.dispose(); }
});

it('returns only masked metadata in the selected scope, and does not invent drift without provider metadata', async () => {
  const http = createPluginHttpFixture({ async request() { return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ envs: [
    { id: 'owned', key: 'TOKEN', type: 'sensitive', target: ['production'], value: 'never-public' },
    { id: 'foreign', key: 'OTHER', type: 'plain', target: ['production'], value: 'also-private-at-this-boundary' },
    { id: 'preview', key: 'PREVIEW', type: 'sensitive', target: ['preview'], value: 'never-public' },
  ] })) }; } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const result = await kit.invokeAction('variables-read', { ...common, owned: [{ key: 'TOKEN', providerId: 'owned', desiredRevision: 1 }] });
    expect(result).toMatchObject({ v: 1, variables: [
      { key: 'TOKEN', providerId: 'owned', present: true, secret: true, owned: true, drift: 'unknown' },
      { key: 'OTHER', providerId: 'foreign', present: true, secret: false, owned: false, drift: 'unknown' },
    ] });
    expect(JSON.stringify(result)).not.toContain('never-public');
    expect(JSON.stringify(result)).not.toContain('also-private-at-this-boundary');
  } finally { await kit.dispose(); }
});

it('opens Saved Secrets concurrently and reports ordered refusals without sending resolved siblings', async () => {
  const waitOrTimeout = (gate: Promise<void>) => Promise.race([gate, new Promise<void>(resolve => setTimeout(resolve, 150))]);
  let inFlight = 0;
  let peak = 0;
  let releaseAll!: () => void;
  const gate = new Promise<void>(resolve => { releaseAll = resolve; });
  const requests: string[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request.method ?? 'GET');
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(request.method === 'GET' ? { envs: [] }
      : { created: { id: 'sec-b', key: 'SECRET_B', type: 'sensitive', target: ['production'], updatedAt: 10 }, failed: [] })) };
  } });
  const unsupported = async (): Promise<never> => { throw new Error('Unexpected secret mutation'); };
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http,
    secrets: {
      async readSavedSecret(ref) {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        try {
          if (inFlight === 3) releaseAll();
          else await waitOrTimeout(gate);
          if (ref.endsWith(':c')) throw new PluginError({ code: 'secret_missing' });
          if (ref.endsWith(':a')) {
            await new Promise(resolve => setTimeout(resolve, 15));
            throw new PluginError({ code: 'plugin_service_unavailable' });
          }
          return 'secret-b-value';
        } finally {
          inFlight -= 1;
        }
      },
      saveShared: unsupported, status: unsupported, get: unsupported, set: unsupported, delete: unsupported,
    } } });
  try {
    const result = await kit.invokeAction('variables-sync', { ...common, desiredRevision: 2, owned: [],
      set: [
        createDeploymentVariableBindingV1({ phase: 'runtime', name: 'SECRET_A', source: { kind: 'secret', ref: 'happier:shared-secret:v1:a', resourceRevision: 1 } }),
        createDeploymentVariableBindingV1({ phase: 'runtime', name: 'SECRET_B', source: { kind: 'secret', ref: 'happier:shared-secret:v1:b', resourceRevision: 1 } }),
        createDeploymentVariableBindingV1({ phase: 'runtime', name: 'SECRET_C', source: { kind: 'secret', ref: 'happier:shared-secret:v1:c', resourceRevision: 1 } }),
      ],
      remove: [], useOurs: [], keepTheirs: [] });
    expect(peak).toBe(3);
    expect(requests).toEqual([]);
    expect(result).toMatchObject({
      owned: [], variables: [],
      failures: [
        { key: 'SECRET_A', code: 'plugin_secret_custody_unavailable' },
        { key: 'SECRET_C', code: 'secret_missing' },
      ],
    });
  } finally { await kit.dispose(); }
});

it('executes planned.remove HTTP mutations concurrently and preserves index-ordered accounting', async () => {
  const waitOrTimeout = (gate: Promise<void>) => Promise.race([gate, new Promise<void>(resolve => setTimeout(resolve, 150))]);
  let inFlight = 0;
  let peak = 0;
  let releaseAll!: () => void;
  const gate = new Promise<void>(resolve => { releaseAll = resolve; });
  const http = createPluginHttpFixture({ async request(request) {
    if (request.method === 'GET') {
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ envs: [
        { id: 'id-1', key: 'DEL_1', type: 'plain', target: ['production'], updatedAt: 10 },
        { id: 'id-2', key: 'DEL_2', type: 'plain', target: ['production', 'preview'], updatedAt: 10 },
        { id: 'id-3', key: 'DEL_3', type: 'plain', target: ['production'], updatedAt: 10 },
      ] })) };
    }
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    try {
      if (inFlight === 3) releaseAll();
      else await waitOrTimeout(gate);
      if (request.url.includes('/id-3')) {
        return { status: 401, headers: {}, body: new TextEncoder().encode(JSON.stringify({ error: { code: 'not_authorized' } })) };
      }
      if (request.url.includes('/id-2')) {
        await new Promise(resolve => setTimeout(resolve, 15));
        return { status: 403, headers: {}, body: new TextEncoder().encode(JSON.stringify({ error: { code: 'forbidden' } })) };
      }
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({})) };
    } finally {
      inFlight -= 1;
    }
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const result = await kit.invokeAction('variables-sync', { ...common, desiredRevision: 2,
      owned: [
        { key: 'DEL_1', providerId: 'id-1', desiredRevision: 1, providerRevision: '10' },
        { key: 'DEL_2', providerId: 'id-2', desiredRevision: 1, providerRevision: '10' },
        { key: 'DEL_3', providerId: 'id-3', desiredRevision: 1, providerRevision: '10' },
      ],
      set: [], remove: ['DEL_1', 'DEL_2', 'DEL_3'], useOurs: [], keepTheirs: [] });
    expect(peak).toBe(3);
    expect(result).toMatchObject({
      owned: [
        { key: 'DEL_2', providerId: 'id-2', desiredRevision: 1, providerRevision: '10' },
        { key: 'DEL_3', providerId: 'id-3', desiredRevision: 1, providerRevision: '10' },
      ],
      failures: [
        { key: 'DEL_2', code: 'provider_request_failed' },
        { key: 'DEL_3', code: 'provider_request_failed' },
      ],
    });
  } finally { await kit.dispose(); }
});

it.each([
  { status: 401, expectedCode: 'deployment_access_denied' },
  { status: 403, expectedCode: 'deployment_access_denied' },
  { status: 404, expectedCode: 'deployment_unavailable' },
] as const)('preserves typed error code $expectedCode on HTTP $status in variables-read and variables-sync preflight', async ({ status, expectedCode }) => {
  const http = createPluginHttpFixture({ async request() {
    return { status, headers: {}, body: new TextEncoder().encode('plain error body') };
  } });
  const kit = await createVercelPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    await expect(kit.invokeAction('variables-read', { ...common, owned: [] })).rejects.toMatchObject({ code: expectedCode });
    await expect(kit.invokeAction('variables-sync', { ...common, desiredRevision: 2, owned: [],
      set: [], remove: [], useOurs: [], keepTheirs: [] })).rejects.toMatchObject({ code: expectedCode });
  } finally { await kit.dispose(); }
});
