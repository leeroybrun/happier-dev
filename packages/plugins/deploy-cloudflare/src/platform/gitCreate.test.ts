import { expect, it, vi } from 'vitest';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { createPluginHttpFixture, createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import { compilePluginJsonSchema, isValidPluginJsonSchemaValue } from '@happier-dev/plugin-sdk/manifest';
import type { HttpRequest } from '@happier-dev/plugin-sdk/http';
import * as entry from '../index.js';
import { projectDeploymentReceiptInvestigationV1 } from '@happier-dev/protocol/deployments/deploymentReceiptEventsV1';
import { resolvePublishTargetRecommendation } from '@happier-dev/protocol/deployments/resolvePublishTargetRecommendation';
import { DeploymentTargetLinkProviderContentV1ProtocolSchema, DeploymentTargetRoleResultV1ProtocolSchema, type JsonValue } from '@happier-dev/plugin-sdk';
import { CLOUDFLARE_BUILD_IMAGE_PIN, CLOUDFLARE_BUILD_NODE_VERSION, CLOUDFLARE_WRANGLER_VERSION } from './cloudflareToolchain.js';

// Provider response projection from the Pages create API example, read 2026-11-16.
// https://developers.cloudflare.com/api/resources/pages/subresources/projects/methods/create/
const credentialRef = { service: { pluginId: entry.manifest.id, localId: 'cloudflare' }, accountId: 'profile' };
it.each([
  { product: 'pages', sourceMethod: 'upload', notices: ['final at creation', 'Uploads build on the selected Machine'] },
  { product: 'workers', sourceMethod: 'upload', notices: ['Pushing to the repository will not deploy'] },
  { product: 'workers', sourceMethod: 'gitIntegration', notices: ['Workers Builds', 'branch'] },
])('inspects the $product $sourceMethod notice before Create without resource discovery', async ({ product, sourceMethod, notices }) => {
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry });
  try {
    const providerEnvironment: JsonValue = { kind: 'native', selection: product === 'workers' ? { kind: 'script', scriptName: 'reviewed-app' } : { kind: 'production' } };
    const draft = { v: 1, serverId: 'home', credentialRef, providerEnvironment,
      credentialPrincipal: { kind: 'account', accountId: 'owner', purpose: { consumer: { pluginId: entry.manifest.id,
        localId: 'targets-inspect-v1' }, purpose: 'deploy.manage' }, target: { kind: 'account', account: credentialRef } },
      product, sourceMethod };
    const result = await kit.invokeAction('targets-inspect-v1', draft);
    expect(result).toMatchObject({ preparedNative: { reviewNotice: expect.any(String) } });
    const notice = (result as { preparedNative: { reviewNotice: string } }).preparedNative.reviewNotice;
    for (const fact of notices) expect(notice).toContain(fact);
    if (sourceMethod === 'gitIntegration') expect(notice).not.toContain('Wrangler');
    if (product === 'workers' && sourceMethod === 'upload') {
      expect(notice).not.toContain(CLOUDFLARE_BUILD_IMAGE_PIN);
      expect(notice).not.toContain('Wrangler');
      expect(result).toMatchObject({ preparedNative: { buildRuntime: {
        version: CLOUDFLARE_BUILD_NODE_VERSION, tool: 'Wrangler', toolVersion: CLOUDFLARE_WRANGLER_VERSION,
        pin: CLOUDFLARE_BUILD_IMAGE_PIN,
      } } });
    }
    const { product: _product, ...productDraft } = draft;
    const alias = `${product}-inspect`;
    expect(await kit.invokeAction(alias, { ...productDraft,
      credentialPrincipal: { ...draft.credentialPrincipal, purpose: { ...draft.credentialPrincipal.purpose,
        consumer: { pluginId: entry.manifest.id, localId: alias } } } })).toEqual(result);
  } finally { await kit.dispose(); }
});

it.each(['targets-inspect-v1', 'pages-inspect'])('reports unobservable Pages Git access through %s before Create', async localId => {
  const request = vi.fn<(request: HttpRequest) => never>(() => {
    throw new Error('Pages draft inspection cannot observe the installation from Cloudflare');
  });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ request }),
  } });
  try {
    await expect(kit.invokeAction(localId, {
      v: 1, serverId: 'home', credentialRef,
      credentialPrincipal: { kind: 'account', accountId: 'owner', purpose: { consumer: { pluginId: entry.manifest.id,
        localId }, purpose: 'deploy.manage' }, target: { kind: 'account', account: credentialRef } },
      providerEnvironment: { kind: 'native', selection: { kind: 'production' } },
      sourceMethod: 'gitIntegration',
      ...(localId === 'targets-inspect-v1' ? { product: 'pages' } : {}),
    })).rejects.toMatchObject({ code: 'repository_access_unobservable' });
    expect(request).not.toHaveBeenCalled();
  } finally { await kit.dispose(); }
});
function input(kind: string) {
  return { v: 1, serverId: 'home', environmentId: 'environment', expectedRevision: 1, credentialRef,
    credentialPrincipal: { kind: 'account', accountId: 'owner', purpose: { consumer: { pluginId: entry.manifest.id,
      localId: 'pages-create' }, purpose: 'deploy.manage' }, target: { kind: 'account', account: credentialRef } },
    providerAccountId: 'account', providerEnvironment: { kind: 'native', selection: { kind: 'production' } }, requestKey: 'persisted-request',
    resourceName: 'my-project', sourceMethod: 'gitIntegration', productionBranch: 'main',
    repository: { kind, deployment: `https://${kind}.com`, repository: 'my-org/my-repo' } };
}
it.each(['github', 'gitlab'])('creates a %s Pages source and retains final mode and repository readiness', async kind => {
  const requests: HttpRequest[] = [];
  const source = { type: kind, config: { owner: 'my-org', repo_name: 'my-repo', production_branch: 'main' } };
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request(request) {
      requests.push(request);
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true,
        result: { id: 'project-id', name: 'my-project', production_branch: 'main', source } })) };
    } }),
  } });
  try {
    const { sourceMethod, ...draft } = input(kind);
    const result = await kit.invokeAction('pages-create', kind === 'github' ? draft : { ...draft, sourceMethod }, { surface: 'agent' });
    expect(result).toMatchObject({ sourceMethod: 'gitIntegration', repositoryAccess: { status: 'ready', repository: input(kind).repository },
      preparedNative: { pages: { projectMode: 'gitIntegration', productionBranch: 'main' } } });
    expect(requests.map(r => [r.method, new URL(r.url).pathname])).toEqual([['POST', '/client/v4/accounts/account/pages/projects']]);
    expect(JSON.parse(new TextDecoder().decode(requests[0].body))).toEqual({ name: 'my-project', production_branch: 'main', source });
  } finally { await kit.dispose(); }
});

it.each(['credential', 'git'] as const)('reports the Pages creation prerequisite for a %s refusal', async kind => {
  const failureCause = { phase: 'connected_account.http.execute', errorClass: 'Error',
    errorCode: 'credential_unavailable', httpStatus: null } as const;
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request(request) {
      expect(request.method).toBe('POST');
      expect(new URL(request.url).pathname).toBe('/client/v4/accounts/account/pages/projects');
      if (kind === 'credential') throw new PluginError({ code: 'credential_unavailable', failureCause });
      return { status: 400, headers: {},
        body: new TextEncoder().encode(JSON.stringify({ success: false, errors: [{ code: 8000011 }] })) };
    } }),
  } });
  try {
    await expect(kit.invokeAction('pages-create', input('github'))).rejects.toMatchObject(kind === 'credential'
      ? { code: 'credential_unavailable', data: { details: { requiredPermission: 'Pages Write' }, failureCause: {
        phase: failureCause.phase, errorCode: failureCause.errorCode, httpStatus: failureCause.httpStatus,
      } } }
      : { code: 'needsGitAccess', data: { details: { grantUrl: expect.stringContaining('/workers-and-pages/create/pages') },
        failureCause: { nativeErrorCode: '8000011' } } });
  } finally { await kit.dispose(); }
});
// Cloudflare client/v4 Workers Builds REST examples, checked 2026-11-23.
const buildTokenUuid = '42c231bf-fa21-41e4-94e8-5de1b555ba20';
const repoConnectionUuid = '9af1436c-bc09-428c-9dfa-ac29d927431e';
const triggerUuid = 'fbcb312f-859e-4a3c-bc81-43a7e9d36263';
function workerConnection(kind: 'github' | 'gitlab') {
  return { repo_connection_uuid: repoConnectionUuid, provider_type: kind, provider_account_id: '101',
    provider_account_name: 'my-org', repo_id: '100', repo_name: 'my-repo' };
}
function workersGitInput(kind: 'github' | 'gitlab', withNativeCoordinates = false) {
  const draft = input(kind);
  return { ...draft, credentialPrincipal: { ...draft.credentialPrincipal,
    purpose: { ...draft.credentialPrincipal.purpose, consumer: { pluginId: entry.manifest.id, localId: 'workers-create' } } },
    providerEnvironment: { kind: 'native', selection: { kind: 'script', scriptName: 'my-project',
      builds: { repositoryId: '100', namespaceId: '101', ...(withNativeCoordinates ? { buildTokenUuid } : {}) } } } };
}

function buildsListFixture() {
  return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true,
    result: [{ build_token_name: 'Production', build_token_uuid: buildTokenUuid }], result_info: { page: 1, total_pages: 1 },
  })) };
}

function configAutofillFixture() {
  return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true, result: {} })) };
}

it.each([
  { name: 'a missing Git installation', status: 404, result: null, nativeCode: 8000008, code: 'needsGitAccess' },
  { name: 'an ambiguous repository refusal', status: 404, result: null, nativeCode: 12000, code: 'deployment_unavailable' },
  { name: 'a missing repository result', status: 200, result: null, nativeCode: null, code: 'deployment_unavailable' },
])('settles $name for the exact Workers repository before attempting any write', async ({ status, result, nativeCode, code }) => {
  const calls: string[] = [];
  let granted = false;
  const draft = { ...workersGitInput('github'), productionBranch: 'release/stable' };
  const path = '/client/v4/accounts/account/builds/repos/github/101/100/config_autofill';
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request(request) {
      const url = new URL(request.url);
      calls.push(request.method + ' ' + url.pathname);
      if (url.pathname === path) {
        expect(url.searchParams.get('branch')).toBe(draft.productionBranch);
        return { status: granted ? 200 : status, headers: {},
          body: new TextEncoder().encode(JSON.stringify(granted ? { success: true, result: {} } : {
            success: status === 200, result, ...(nativeCode === null ? {} : { errors: [{ code: nativeCode }] }),
          })) };
      }
      if (url.pathname.endsWith('/builds/tokens')) return buildsListFixture();
      const effect = url.pathname.endsWith('/connections') ? workerConnection('github')
        : url.pathname.endsWith('/triggers') ? { trigger_uuid: triggerUuid } : { id: 'worker-tag', name: 'my-project' };
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true, result: effect })) };
    } }),
  } });
  try {
    const refusal = await kit.invokeAction('workers-create', draft).catch((error: unknown) => error);
    expect(calls.filter(call => !call.startsWith('GET '))).toEqual([]);
    expect(calls).toContain('GET ' + path);
    expect(refusal).toMatchObject({ code, ...(code === 'needsGitAccess'
      ? { details: { grantUrl: expect.stringContaining('dash.cloudflare.com') } } : {}) });
    expect(refusal).not.toMatchObject({ data: { effectAttempted: true } });

    // Retrying through Create after granting access reads the same repository again.
    granted = true;
    const retried = await kit.invokeAction('workers-create', draft);
    expect(retried).toMatchObject({ repositoryAccess: { status: 'ready', repository: draft.repository } });
    expect(calls.filter(call => call === 'GET ' + path)).toHaveLength(2);
    expect(calls.lastIndexOf('GET ' + path)).toBeLessThan(calls.findIndex(call => call.startsWith('PUT ')));
  } finally { await kit.dispose(); }
});

it.each(['github', 'gitlab'] as const)('creates a Worker with a %s Builds trigger on its reviewed production branch', async kind => {
  const calls: Record<string, unknown>[] = [];
  let repositoryReadStarted = false;
  let repositoryReadOverlappedTokenRead = false;
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request(request) {
      const path = new URL(request.url).pathname;
      const body: unknown = request.body === undefined ? undefined : JSON.parse(new TextDecoder().decode(request.body));
      calls.push({ path, method: request.method, body });
      if (path.endsWith('/builds/tokens')) {
        await new Promise<void>(resolve => setImmediate(resolve));
        repositoryReadOverlappedTokenRead = repositoryReadStarted;
        return buildsListFixture();
      }
      if (path.endsWith('/config_autofill')) {
        repositoryReadStarted = true;
        return configAutofillFixture();
      }
      const result = path.endsWith('/connections') ? workerConnection(kind)
        : path.endsWith('/triggers') ? { trigger_uuid: triggerUuid }
        : path.endsWith('/scripts') ? [{ id: 'my-project', tag: 'worker-tag' }]
        : { id: 'worker-tag', name: 'my-project' };
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true, result })) };
    } }),
  } });
  try {
    const draft = workersGitInput(kind);
    const result = await kit.invokeAction('workers-create', draft);
    expect(repositoryReadOverlappedTokenRead).toBe(true);
    expect(result).toMatchObject({ sourceMethod: 'gitIntegration', repositoryAccess: { status: 'ready', repository: draft.repository },
      providerIdentity: { providerResourceId: 'worker-tag' }, preparedNative: { projectName: 'my-project', triggerUuid } });
    expect(calls).toEqual([
      { method: 'GET', path: '/client/v4/accounts/account/builds/tokens', body: undefined },
      { method: 'GET', path: `/client/v4/accounts/account/builds/repos/${kind}/101/100/config_autofill`, body: undefined },
      { method: 'PUT', path: '/client/v4/accounts/account/builds/repos/connections',
        body: { provider_type: kind, provider_account_id: '101', provider_account_name: 'my-org', repo_id: '100', repo_name: 'my-repo' } },
      { method: 'POST', path: '/client/v4/accounts/account/workers/workers', body: expect.objectContaining({ name: 'my-project' }) },
      { method: 'POST', path: '/client/v4/accounts/account/builds/triggers',
        body: expect.objectContaining({ external_script_id: 'worker-tag', repo_connection_uuid: repoConnectionUuid,
          branch_includes: ['main'], branch_excludes: [], build_token_uuid: buildTokenUuid, deploy_command: 'npx wrangler deploy' }) },
    ]);
    expect(JSON.stringify(result)).not.toContain(buildTokenUuid);
  } finally { await kit.dispose(); }
});

it('rejects native build-token coordinates at the Create boundary', () => {
  const declaration = entry.manifest.contributes.actions?.find(action => action.id === 'workers-create');
  if (!declaration?.inputSchema) throw new Error('Expected the Workers Create schema');
  const validate = compilePluginJsonSchema(declaration.inputSchema);
  expect(isValidPluginJsonSchemaValue(validate, workersGitInput('github', true))).toBe(false);
});

function existingWorkerInput(selection: Record<string, unknown> = { workerTag: 'worker-tag' }) {
  const draft = workersGitInput('github');
  return { ...draft, existingResource: true,
    providerIdentity: { providerAccountId: 'account', providerResourceId: 'worker-tag', providerEnvironment: 'script:my-project' },
    providerEnvironment: { kind: 'native', selection: { ...draft.providerEnvironment.selection, ...selection } } };
}
function existingWorkerKit(calls: Record<string, unknown>[], options: Readonly<{ tokens?: number; triggerStatus?: number }> = {}) {
  return createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request(request) {
      const path = new URL(request.url).pathname;
      const body: unknown = request.body === undefined ? undefined : JSON.parse(new TextDecoder().decode(request.body));
      calls.push({ path, method: request.method, body });
      if (path.endsWith('/builds/tokens')) return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({
        success: true, result: Array.from({ length: options.tokens ?? 1 }, (_, index) => ({ build_token_name: `Token ${index}`,
          build_token_uuid: index === 0 ? buildTokenUuid : `${buildTokenUuid.slice(0, -1)}${index}` })),
        result_info: { page: 1, total_pages: 1 } })) };
      if (path.endsWith('/config_autofill')) return configAutofillFixture();
      if (path.endsWith('/triggers') && options.triggerStatus) return { status: options.triggerStatus, headers: {},
        body: new TextEncoder().encode(JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] })) };
      const result = path.endsWith('/connections') ? workerConnection('github')
        : path.endsWith('/triggers') ? { trigger_uuid: triggerUuid }
        : path.endsWith('/workers/workers/worker-tag') ? { id: 'worker-tag', name: 'my-project' }
        : { id: 'unexpected', name: 'unexpected' };
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true, result })) };
    } }),
  } });
}

it('adds the reviewed Builds trigger to the exact existing Worker without creating a Worker', async () => {
  const calls: Record<string, unknown>[] = [];
  const kit = await existingWorkerKit(calls);
  try {
    const result = await kit.invokeAction('workers-create', existingWorkerInput(), { surface: 'agent' });
    expect(result).toMatchObject({ sourceMethod: 'gitIntegration', repositoryAccess: { status: 'ready' },
      providerIdentity: { providerAccountId: 'account', providerResourceId: 'worker-tag', providerEnvironment: 'script:my-project' },
      providerEnvironment: { kind: 'native', selection: { kind: 'script', scriptName: 'my-project' } },
      preparedNative: { projectName: 'my-project', triggerUuid } });
    expect(result).not.toHaveProperty('providerResourceOrigin');
    expect(result).not.toHaveProperty('preparedNative.productionBranchOutcome');
    expect(calls.map(call => `${call.method} ${String(call.path).replace('/client/v4/accounts/account', '')}`)).toEqual([
      'GET /workers/workers/worker-tag', 'GET /builds/tokens', 'GET /builds/repos/github/101/100/config_autofill',
      'PUT /builds/repos/connections', 'POST /builds/triggers']);
    expect(calls.at(-1)?.body).toMatchObject({ external_script_id: 'worker-tag', repo_connection_uuid: repoConnectionUuid,
      build_token_uuid: buildTokenUuid, branch_includes: ['main'], deploy_command: 'npx wrangler deploy' });
    expect(JSON.stringify(result)).not.toContain(buildTokenUuid);
  } finally { await kit.dispose(); }
});

it.each([
  { name: 'several eligible build tokens', tokens: 2, code: 'cloudflare_build_token_choice_required' },
  { name: 'no build token', tokens: 0, code: 'cloudflare_build_token_missing' },
  { name: 'a refused trigger write', tokens: 1, triggerStatus: 403, code: 'cloudflare_builds_configuration_edit_required' },
])('refuses an existing Worker with $name as a typed outcome', async ({ tokens, triggerStatus, code }) => {
  const calls: Record<string, unknown>[] = [];
  const kit = await existingWorkerKit(calls, { tokens, ...(triggerStatus ? { triggerStatus } : {}) });
  try {
    const refused = await kit.invokeAction('workers-create', existingWorkerInput()).then(() => null, (error: unknown) => error);
    expect(refused).toMatchObject({ code });
    expect(JSON.stringify(refused)).not.toContain(buildTokenUuid);
    expect(calls.some(call => call.method === 'POST' && String(call.path).endsWith('/workers/workers'))).toBe(false);
  } finally { await kit.dispose(); }
});

it('refuses an existing Worker that the selection does not name exactly', async () => {
  for (const selection of [{ workerTag: 'other-tag' }, { workerTag: 'worker-tag', scriptName: 'renamed' }]) {
    const calls: Record<string, unknown>[] = [];
    const kit = await existingWorkerKit(calls);
    try {
      await expect(kit.invokeAction('workers-create', existingWorkerInput(selection))).rejects.toMatchObject({
        code: expect.stringMatching(/^(invalid_parameters|deployment_unavailable)$/u) });
      expect(calls.filter(call => call.method !== 'GET')).toEqual([]);
    } finally { await kit.dispose(); }
  }
  const calls: Record<string, unknown>[] = [];
  const kit = await existingWorkerKit(calls);
  try {
    await expect(kit.invokeAction('pages-create', { ...input('github'), existingResource: true }))
      .rejects.toMatchObject({ code: 'unsupported_action' });
    expect(calls).toEqual([]);
  } finally { await kit.dispose(); }
});

it('updates the saved Worker trigger using an opaque Builds choice', async () => {
  const methods: string[] = [];
  let patchedExactTrigger = false;
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request(request) {
      const path = new URL(request.url).pathname;
      methods.push(request.method ?? 'GET');
      if (path.endsWith('/builds/tokens')) return buildsListFixture();
      const body = JSON.parse(new TextDecoder().decode(request.body));
      patchedExactTrigger = path.endsWith(`/builds/triggers/${triggerUuid}`)
        && Object.keys(body).length === 1 && body.build_token_uuid === buildTokenUuid;
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true,
        result: { trigger_uuid: triggerUuid, build_token_uuid: buildTokenUuid } })) };
    } }),
  } });
  try {
    const draft = workersGitInput('github');
    const options = await kit.invokeAction('target-options-read', { credentialRef, credentialPrincipal: draft.credentialPrincipal, providerAccountId: 'account',
      product: 'workers', fieldPath: 'providerEnvironment.selection.builds.buildTokenChoice' });
    const choice = (options as { options: { value: string }[] }).options[0]!.value;
    const result = await kit.invokeAction('workers-link', { v: 1, serverId: draft.serverId, environmentId: draft.environmentId,
      expectedRevision: draft.expectedRevision, targetLinkId: 'worker-link', expectedTargetLinkRevision: 1,
      credentialRef, credentialPrincipal: draft.credentialPrincipal, sourceMethod: 'gitIntegration',
      providerIdentity: { providerAccountId: 'account', providerResourceId: 'worker-tag', providerEnvironment: 'my-project' },
      providerEnvironment: { kind: 'native', selection: { kind: 'script', scriptName: 'my-project' } },
      repositoryAccess: { status: 'ready', repository: draft.repository },
      preparedNative: { projectName: 'my-project', triggerUuid }, buildTokenChoice: choice });
    expect(methods).toEqual(['GET', 'GET', 'PATCH']);
    expect(patchedExactTrigger).toBe(true);
    expect(JSON.stringify(result).includes(buildTokenUuid)).toBe(false);
  } finally { await kit.dispose(); }
});

it.each(['one', 'many', 'none'] as const)('resolves %s available build tokens before any write', async scenario => {
  const calls: string[] = [];
  let usedExpectedToken = false;
  const otherToken = crypto.randomUUID();
  const rows = scenario === 'none' ? [] : [{ build_token_name: 'Production', build_token_uuid: buildTokenUuid },
    ...(scenario === 'many' ? [{ build_token_name: 'Alternate', build_token_uuid: otherToken }] : [])];
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request(request) {
      const url = new URL(request.url);
      calls.push(request.method ?? 'GET');
      let result: unknown;
      if (url.pathname.endsWith('/builds/tokens')) {
        const page = Number(url.searchParams.get('page') ?? 1);
        result = rows.slice(page - 1, page);
        return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({
          success: true, result, result_info: { page, total_pages: rows.length },
        })) };
      }
      if (url.pathname.endsWith('/config_autofill')) return configAutofillFixture();
      if (url.pathname.endsWith('/connections')) result = workerConnection('github');
      if (url.pathname.endsWith('/workers/workers')) result = { id: 'worker-tag', name: 'my-project' };
      if (url.pathname.endsWith('/workers/scripts')) result = [{ id: 'my-project', tag: 'worker-tag' }];
      if (url.pathname.endsWith('/builds/triggers')) {
        const body = JSON.parse(new TextDecoder().decode(request.body));
        usedExpectedToken = body.build_token_uuid === (scenario === 'many' ? otherToken : buildTokenUuid);
        result = { trigger_uuid: triggerUuid, build_token_uuid: body.build_token_uuid };
      }
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true, result })) };
    } }),
  } });
  const digest = vi.spyOn(crypto.subtle, 'digest');
  try {
    const draft = workersGitInput('github');
    const { buildTokenUuid: _explicit, ...identity } = draft.providerEnvironment.selection.builds;
    const create = (choice?: JsonValue) => kit.invokeAction('workers-create', {
      ...draft, providerEnvironment: { ...draft.providerEnvironment, selection: {
        ...draft.providerEnvironment.selection, builds: { ...identity, ...(choice === undefined ? {} : { buildTokenChoice: choice }) },
      } },
    });
    if (scenario === 'none') {
      await expect(create()).rejects.toMatchObject({ code: 'cloudflare_build_token_missing',
        details: { remedy: expect.stringContaining('Cloudflare') } });
      await expect(create('a'.repeat(43))).rejects.toMatchObject({ code: 'cloudflare_build_token_missing' });
      expect(calls).toEqual(['GET', 'GET', 'GET', 'GET']);
      return;
    }
    let choice: JsonValue | undefined;
    if (scenario === 'many') {
      await expect(create()).rejects.toMatchObject({ code: 'cloudflare_build_token_choice_required' });
      expect(calls).toEqual(['GET', 'GET', 'GET']);
      expect(digest).toHaveBeenCalledTimes(0);
      const result = await kit.invokeAction('target-options-read', { credentialRef,
        credentialPrincipal: { ...draft.credentialPrincipal, purpose: { ...draft.credentialPrincipal.purpose, consumer: {
          pluginId: entry.manifest.id, localId: 'target-options-read',
        } } },
        product: 'workers', providerAccountId: draft.providerAccountId,
        fieldPath: 'providerEnvironment.selection.builds.buildTokenChoice', cursor: '2',
      }) as { options: { value: JsonValue; label: string }[] };
      expect(result.options.map(option => option.label)).toEqual(['Alternate']);
      expect(JSON.stringify(result).includes(otherToken)).toBe(false);
      choice = result.options[0]?.value;
    }
    const result = await create(choice);
    expect(usedExpectedToken).toBe(true);
    expect(result).toMatchObject({ preparedNative: { triggerUuid } });
    expect(JSON.stringify(result).includes(buildTokenUuid) || JSON.stringify(result).includes(otherToken)).toBe(false);
    if (scenario === 'one') expect(digest).toHaveBeenCalledTimes(0);
  } finally {
    digest.mockRestore();
    await kit.dispose();
  }
});

it.each([
  { status: 403, nativeCode: 10000, code: 'cloudflare_builds_configuration_edit_required',
    details: { requiredPermission: 'Workers Builds Configuration (Edit)' } },
  { status: 404, nativeCode: 12000, code: 'needsGitAccess',
    details: { grantUrl: expect.stringContaining('dash.cloudflare.com') } },
  { status: 404, nativeCode: 8000008, code: 'needsGitAccess',
    details: { grantUrl: expect.stringContaining('dash.cloudflare.com') } },
])('surfaces the Builds repository connection refusal $code before creating a Worker', async ({ status, nativeCode, code, details }) => {
  const requests: HttpRequest[] = [];
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request(request) {
      requests.push(request);
      const path = new URL(request.url).pathname;
      if (path.endsWith('/builds/tokens')) return buildsListFixture();
      if (path.endsWith('/config_autofill')) return configAutofillFixture();
      return { status, headers: {}, body: new TextEncoder().encode(JSON.stringify({
        success: false, errors: [{ code: nativeCode }] })) };
    } }),
  } });
  try {
    await expect(kit.invokeAction('workers-create', workersGitInput('github')))
      .rejects.toMatchObject({ code, details: expect.objectContaining(details) });
    expect(requests.map(request => new URL(request.url).pathname)).toEqual([
      '/client/v4/accounts/account/builds/tokens', '/client/v4/accounts/account/builds/repos/github/101/100/config_autofill',
      '/client/v4/accounts/account/builds/repos/connections',
    ]);
  } finally { await kit.dispose(); }
});

it.each([
  ['a different repository', { ...workerConnection('github'), repo_name: 'different-repo' }],
  ['an identity-free acknowledgement', { repo_connection_uuid: repoConnectionUuid }],
])('refuses to attach a production trigger to %s', async (_name, connection) => {
  const paths: string[] = [];
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request(request) {
      const path = new URL(request.url).pathname;
      paths.push(path);
      if (path.endsWith('/builds/tokens')) return buildsListFixture();
      if (path.endsWith('/config_autofill')) return configAutofillFixture();
      const result = path.endsWith('/connections') ? connection
        : path.endsWith('/triggers') ? { trigger_uuid: triggerUuid }
        : path.endsWith('/scripts') ? [{ id: 'my-project', tag: 'worker-tag' }]
        : { id: 'worker-tag', name: 'my-project' };
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true, result })) };
    } }),
  } });
  try {
    await expect(kit.invokeAction('workers-create', workersGitInput('github')))
      .rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(paths).toEqual(['/client/v4/accounts/account/builds/tokens',
      '/client/v4/accounts/account/builds/repos/github/101/100/config_autofill', '/client/v4/accounts/account/builds/repos/connections']);
  } finally { await kit.dispose(); }
});

it.each([
  { status: 503, nativeCode: null },
  { status: 403, nativeCode: 10000 },
])('retains an acknowledged Worker and the trigger failure after HTTP $status', async ({ status, nativeCode }) => {
  const paths: string[] = [];
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request(request) {
      const path = new URL(request.url).pathname;
      paths.push(path);
      if (path.endsWith('/builds/tokens')) return buildsListFixture();
      if (path.endsWith('/config_autofill')) return configAutofillFixture();
      if (path.endsWith('/triggers')) return { status, headers: {}, body: nativeCode === null ? new Uint8Array()
        : new TextEncoder().encode(JSON.stringify({ success: false, errors: [{ code: nativeCode }] })) };
      const result = path.endsWith('/connections') ? workerConnection('github')
        : path.endsWith('/scripts') ? [{ id: 'my-project', tag: 'worker-tag' }]
        : { id: 'worker-tag', name: 'my-project' };
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true, result })) };
    } }),
  } });
  try {
    const result = DeploymentTargetLinkProviderContentV1ProtocolSchema.parse(
      await kit.invokeAction('workers-create', workersGitInput('github')),
    );
    expect(result).toMatchObject({
      providerIdentity: { providerResourceId: 'worker-tag' },
      preparedNative: { productionBranchOutcome: { status: 'unconfirmed', requestedBranch: 'main',
        failureCause: { httpStatus: status, ...(nativeCode === null ? { errorCode: null } : {
          nativeErrorCode: String(nativeCode),
          errorCode: 'cloudflare_builds_configuration_edit_required',
        }) } } },
    });
    expect(result).not.toHaveProperty('preparedNative.productionBranchOutcome.failureCause.requiredPermission');
    expect(result).not.toHaveProperty('repositoryAccess.status', 'needsGitAccess');
    expect(paths.filter(path => path.endsWith('/triggers'))).toHaveLength(1);
  } finally { await kit.dispose(); }
});

it('keeps an acknowledged project identity and supplies the dashboard grant when its source is absent', async () => {
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request() {
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true,
        result: { id: 'project-id', name: 'my-project', production_branch: 'main' } })) };
    } }),
  } });
  try {
    expect(await kit.invokeAction('pages-create', input('github'))).toMatchObject({
      providerIdentity: { providerResourceId: 'project-id' }, repositoryAccess: { status: 'needsGitAccess', grantUrl: expect.stringContaining('dash.cloudflare.com') },
      preparedNative: { pages: { projectMode: 'directUpload' } },
    });
  } finally { await kit.dispose(); }
});

it('builds the Pages Git branch and reports the observed SHA through the receipt without relabelling it as the reviewed commit', async () => {
  const requests: HttpRequest[] = [];
  const sourceIntent = { kind: 'repository' as const, projectSourceId: 'source', sourceRevision: 1, sha: 'a'.repeat(40) };
  const builtSha = 'b'.repeat(40);
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request(request) {
      requests.push(request);
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true,
        result: { id: 'deployment', environment: 'production', latest_stage: { name: 'deploy', status: 'success' },
          deployment_trigger: { metadata: { branch: 'main', commit_hash: builtSha } } } })) };
    } }),
  } });
  try {
    const result = await kit.invokeAction('pages-deploy', { v: 1, credentialRef, serverId: 'home', environmentId: 'environment', expectedRevision: 1,
      targetLinkId: 'link', expectedTargetLinkRevision: 1, deploymentId: 'receipt', expectedDeploymentRevision: 1, actionOperationId: 'operation',
      credentialPrincipal: input('github').credentialPrincipal, sourceMethod: 'gitIntegration', sourceIntent,
      providerIdentity: { providerAccountId: 'account', providerResourceId: 'project-id', providerEnvironment: 'production' },
      providerEnvironment: { kind: 'native', selection: { kind: 'production' } }, preparedNative: { projectName: 'my-project',
        pages: { projectMode: 'gitIntegration', productionBranch: 'main' } } });
    expect(result).toMatchObject({ state: 'succeeded', providerDeploymentId: 'deployment', builtSha });
    const contentType = requests[0].headers?.['content-type'];
    if (!contentType) throw new Error('Expected the native deployment form');
    const form = await new Response(Uint8Array.from(requests[0].body!), { headers: { 'content-type': contentType } }).formData();
    expect(form.get('branch')).toBe('main');
    expect(form.has('commit_hash')).toBe(false);
    expect(projectDeploymentReceiptInvestigationV1({ sourceIntent,
      platform: { observation: DeploymentTargetRoleResultV1ProtocolSchema.parse(result) } })).toMatchObject({ source: { sha: sourceIntent.sha, builtSha } });
  } finally { await kit.dispose(); }
});

it.each(['github', 'gitlab', 'bitbucket', 'gitea'])('offers executable Cloudflare source paths for %s', repositoryProviderKind => {
  const targets = entry.manifest.contributes.deploymentTargets!.filter(target => target.role === 'runtime').map(target => ({
    ...target, sources: target.sources ? { ...target.sources, gitIntegration: [...target.sources.gitIntegration] } : undefined,
    targetClass: 'platform' as const, availability: 'available' as const,
  }));
  const recommend = (output: 'static' | 'workers', uploadAvailable: boolean) => resolvePublishTargetRecommendation({
    definition: null, deploy: { framework: 'html', output }, targets, repositoryProviderKind,
    publishProviderKinds: [repositoryProviderKind], uploadAvailable,
  }).compatibleTargetIds;
  const pages = targets.find(target => target.targetKind === 'cloudflare-pages')!;
  const workers = targets.find(target => target.targetKind === 'cloudflare-workers')!;
  expect(recommend('static', false)).toEqual(['github', 'gitlab'].includes(repositoryProviderKind) ? [pages.id] : []);
  expect(recommend('static', true)).toEqual([pages.id]);
  expect(recommend('workers', false)).toEqual(['github', 'gitlab'].includes(repositoryProviderKind) ? [workers.id] : []);
  expect(recommend('workers', true)).toEqual([workers.id]);
});

function existingWorkerInspect(triggers: readonly unknown[], options: Readonly<{ tokens?: number }> = {}) {
  const calls: string[] = [];
  const kit = createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request(request) {
      const path = new URL(request.url).pathname.replace('/client/v4/accounts/account', '');
      calls.push(`${request.method ?? 'GET'} ${path}`);
      const result = path === '/workers/workers/worker-tag' ? { id: 'worker-tag', name: 'my-project' }
        : path === '/builds/workers/worker-tag/triggers' ? triggers
        : path.startsWith('/builds/tokens') ? Array.from({ length: options.tokens ?? 1 }, (_, index) => ({
          build_token_name: `Token ${index}`, build_token_uuid: `${buildTokenUuid.slice(0, -1)}${index}` }))
        : null;
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ success: true, result,
        ...(path.startsWith('/builds/tokens') ? { result_info: { page: 1, total_pages: 1 } } : {}) })) };
    } }),
  } });
  const draft = workersGitInput('github');
  const inspect = { v: 1, serverId: 'home', credentialRef, providerAccountId: 'account', sourceMethod: 'gitIntegration',
    repository: draft.repository, credentialPrincipal: { ...draft.credentialPrincipal, purpose: { ...draft.credentialPrincipal.purpose,
      consumer: { pluginId: entry.manifest.id, localId: 'workers-inspect' } } },
    providerEnvironment: { kind: 'native', selection: { kind: 'script', scriptName: 'my-project', workerTag: 'worker-tag' } } };
  return { kit, calls, inspect };
}

it('declares the reviewed existing-Worker Create as the recovery for a Worker with no Builds trigger', async () => {
  const { kit: pending, calls, inspect } = existingWorkerInspect([]);
  const kit = await pending;
  try {
    const refused = await kit.invokeAction('workers-inspect', inspect).then(() => null, (error: unknown) => error);
    expect(refused).toMatchObject({ code: 'cloudflare_worker_build_trigger_missing', data: { details: {
      remedy: expect.any(String),
      createRecovery: { kind: 'create', fields: ['providerEnvironment.selection.builds.buildTokenChoice'], providerCreate: {
        existingResource: true, resourceName: 'my-project',
        providerIdentity: { providerAccountId: 'account', providerResourceId: 'worker-tag', providerEnvironment: 'script:my-project' },
        providerEnvironment: { kind: 'native', selection: { kind: 'script', scriptName: 'my-project', workerTag: 'worker-tag' } } } } } } });
    expect(calls.every(call => call.startsWith('GET '))).toBe(true);
  } finally { await kit.dispose(); }
});

it('prepares the sole live Builds trigger when none is chosen', async () => {
  const { kit: pending, inspect } = existingWorkerInspect([{ trigger_uuid: triggerUuid, external_script_id: 'worker-tag',
    repo_connection: workerConnection('github') }, { trigger_uuid: 'deleted', external_script_id: 'worker-tag', deleted_on: '2026-11-01' }]);
  const kit = await pending;
  try {
    expect(await kit.invokeAction('workers-inspect', inspect)).toMatchObject({ preparedNative: { triggerUuid } });
  } finally { await kit.dispose(); }
});

it('refuses build-token choices when Cloudflare has no Workers Builds token', async () => {
  const { kit: pending, inspect } = existingWorkerInspect([], { tokens: 0 });
  const kit = await pending;
  try {
    const { sourceMethod: _method, repository: _repository, providerEnvironment: _environment, ...common } = inspect;
    await expect(kit.invokeAction('target-options-read', { credentialRef, credentialPrincipal: { ...common.credentialPrincipal,
      purpose: { ...common.credentialPrincipal.purpose, consumer: { pluginId: entry.manifest.id, localId: 'target-options-read' } } },
      providerAccountId: 'account', product: 'workers', fieldPath: 'providerEnvironment.selection.builds.buildTokenChoice' }))
      .rejects.toMatchObject({ code: 'cloudflare_build_token_missing', data: { details: { remedy: expect.any(String) } } });
  } finally { await kit.dispose(); }
});
