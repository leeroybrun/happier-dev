import { expect, it, vi } from 'vitest';
import { createPluginHttpFixture, createPluginTestkit, createTestResourceInvocationContext } from '@happier-dev/plugin-sdk/testing';
import type { HttpRequest } from '@happier-dev/plugin-sdk/http';
import { resolveEffectiveActionInputFields } from '@happier-dev/plugin-sdk/actions';
import { normalizePluginActionInputHintsV2, PluginActionInputHintsV2Schema } from '@happier-dev/protocol/plugins/actions/v2';
import { projectInputOptionsDependencies } from '@happier-dev/protocol/inputs';
import { validateInputFieldValue } from '@happier-dev/protocol/inputs/inputTypeRuntime';
import { formatQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import * as entry from '../index.js';

const credentialRef = { service: { pluginId: entry.manifest.id, localId: 'cloudflare' }, accountId: 'selected-profile' };
const credentialPrincipal = { kind: 'account', accountId: 'owner', purpose: { consumer: { pluginId: entry.manifest.id,
  localId: 'targets-inspect-v1' }, purpose: 'deploy.manage' }, target: { kind: 'account', account: credentialRef } };
const draft = { credentialRef, credentialPrincipal, product: 'pages', providerIdentity: { providerAccountId: 'account' } };
const json = (result: unknown, result_info?: unknown) => ({ status: 200, headers: {},
  body: new TextEncoder().encode(JSON.stringify({ success: true, result, ...(result_info ? { result_info } : {}) })) });

it.each(['pages-create', 'workers-create'])('keeps %s Account options stable while editing unrelated draft fields', localId => {
  const action = entry.manifest.contributes.actions?.find(value => value.id === localId);
  const inputHints = normalizePluginActionInputHintsV2(PluginActionInputHintsV2Schema.parse(action?.inputHints));
  const accountField = resolveEffectiveActionInputFields({ inputHints }, {}).find(field => field.path === 'providerAccountId');
  const actionId = formatQualifiedPluginActionId({ pluginId: entry.manifest.id, localId });
  const project = (input: Record<string, unknown>) =>
    projectInputOptionsDependencies(input, undefined, actionId, accountField?.optionsDraftDependencies);
  const original = { credentialRef, credentialPrincipal, resourceName: 'site', productionBranch: 'main', sourceMethod: 'upload' };
  expect(project({ ...original, resourceName: 'site-next', productionBranch: 'preview', sourceMethod: 'gitIntegration' }))
    .toEqual(project(original));
  expect(accountField?.optionsDraftDependencies).toEqual([]);
});

it('admits the new Workers Upload selector when checking the pre-Create notice without provider coordinates', async () => {
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: {
    http: createPluginHttpFixture({ async request() { throw new Error('A draft Worker has no provider resource to query'); } }),
  } });
  try {
    const localId = 'workers-inspect';
    const providerEnvironment = { kind: 'native', selection: { kind: 'script', scriptName: 'reviewed-app' } };
    const input = { v: 1, serverId: 'home', credentialRef, credentialPrincipal: { ...credentialPrincipal,
      purpose: { ...credentialPrincipal.purpose, consumer: { pluginId: entry.manifest.id, localId } } },
      sourceMethod: 'upload', providerEnvironment };
    const resource = kit.registration('resources', 'workers-target-options');
    if (!resource) throw new Error('Missing Workers choices Resource');
    const bytes = await resource.read(createTestResourceInvocationContext({
      query: { draftInput: input, fieldPath: 'providerEnvironment' },
      readAction: async (ref, actionInput) => ({ ok: true, result: await kit.invokeAction(ref.localId, actionInput) }),
    }));
    expect(typeof bytes === 'string' ? JSON.parse(bytes) : bytes).toMatchObject({
      options: [{ value: providerEnvironment }],
    });
    expect(await kit.invokeAction(localId, input)).toMatchObject({ preparedNative: { reviewNotice: expect.any(String) } });
  } finally { await kit.dispose(); }
});

it('keeps an empty Account discovery distinct from a missing draft dependency', async () => {
  const http = createPluginHttpFixture({ async request() { return json([]); } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    await expect(kit.invokeAction('target-options-read', { credentialRef, credentialPrincipal,
      fieldPath: 'providerIdentity.providerAccountId' })).resolves.toEqual({ options: [] });
    await expect(kit.invokeAction('target-options-read', { credentialRef, credentialPrincipal, product: 'pages',
      fieldPath: 'providerIdentity.providerResourceId' })).rejects.toMatchObject({ code: 'missing_option_dependency',
        details: { requiredDraftPath: 'providerIdentity.providerAccountId' } });
    await expect(kit.invokeAction('target-options-read', { ...draft, product: 'workers',
      fieldPath: 'triggerUuid' })).rejects.toMatchObject({ code: 'missing_option_dependency',
        details: { requiredDraftPath: 'providerIdentity.providerResourceId' } });
    const { product: _product, ...withoutProduct } = draft;
    await expect(kit.invokeAction('target-options-read', { ...withoutProduct,
      fieldPath: 'providerIdentity.providerResourceId' })).rejects.toMatchObject({ code: 'missing_option_dependency',
        details: { requiredDraftPath: 'product' } });
  } finally { await kit.dispose(); }
});

it.each(['workers-inspect', 'pages-inspect', 'targets-inspect-v1'])('resolves required discovery choices and conditional trigger visibility for %s', (actionId) => {
  const action = entry.manifest.contributes.actions?.find(value => value.id === actionId);
  if (!action) throw new Error('Missing Cloudflare inspect Action');
  const inputHints = normalizePluginActionInputHintsV2(PluginActionInputHintsV2Schema.parse(action.inputHints));
  const fields = (input: unknown) => resolveEffectiveActionInputFields({ inputHints }, input);
  expect(fields({}).filter(field => field.required).map(field => field.path)).toEqual(expect.arrayContaining(actionId === 'targets-inspect-v1'
    ? ['providerIdentity.providerAccountId', 'providerIdentity.providerResourceId', 'providerEnvironment'] : ['providerAccountId', 'providerEnvironment']));
  if (actionId !== 'pages-inspect') {
    // Inspect prepares the sole live trigger; the choice is shown, never a precondition of Check.
    expect(fields({ providerEnvironment: { kind: 'native', selection: { kind: 'script', scriptName: 'worker' } } })
      .find(field => field.path === 'triggerUuid')).toMatchObject({ required: false });
    const script = { kind: 'native', selection: { kind: 'script', scriptName: 'worker' } };
    expect(fields({ providerEnvironment: script, sourceMethod: 'upload' })
      .some(field => field.path === 'triggerUuid')).toBe(false);
    expect(fields({ providerEnvironment: script, sourceMethod: 'gitIntegration' })
      .find(field => field.path === 'triggerUuid')).toMatchObject({ required: false });
    expect(fields({ providerEnvironment: { kind: 'native', selection: { kind: 'preview', scriptName: 'worker', previewName: 'feature' } } })
      .some(field => field.path === 'triggerUuid')).toBe(false);
    expect(fields({ providerEnvironment: { kind: 'native', selection: { kind: 'script', scriptName: 'worker' } } })
      .some(field => field.path === 'preparedNative.projectName' && field.required)).toBe(false);
  }
  if (actionId !== 'workers-inspect') {
    for (const kind of ['production', 'preview']) {
      expect(fields({ providerEnvironment: { kind: 'native', selection: { kind } } })
        .find(field => field.path === 'preparedNative.projectName')).toMatchObject({ required: true });
    }
  }
});

it.each([
  { targetKind: 'cloudflare-workers', row: { id: 'selected-worker', tag: 'worker-tag' },
    expected: { value: { kind: 'native', selection: { kind: 'script', scriptName: 'selected-worker', workerTag: 'worker-tag' } }, label: 'selected-worker', icon: 'terminal' }, endpoint: '/workers/scripts',
    projectPath: 'providerEnvironment', account: { providerAccountId: 'account' } },
  { targetKind: 'cloudflare-pages', row: { id: 'pages-id', name: 'selected-pages', subdomain: 'selected-pages.pages.dev',
      framework: 'astro', latest_deployment: { created_on: '2026-11-29T23:00:00.000Z' } },
    expected: { value: 'selected-pages', label: 'selected-pages', icon: 'globe',
      description: 'selected-pages.pages.dev · astro · Last deploy 2026-11-29T23:00:00.000Z' }, endpoint: '/pages/projects',
    projectPath: 'preparedNative.projectName', account: { providerAccountId: 'account' } },
])('a per-product $targetKind target exposes no product choice and discovers its own projects from an empty draft', async ({ targetKind, row, expected, endpoint, projectPath, account }) => {
  const target = entry.manifest.contributes.deploymentTargets?.find(value => value.targetKind === targetKind);
  if (!target || target.role !== 'runtime') throw new Error('Missing Cloudflare runtime target');
  const inspect = entry.manifest.contributes.actions?.find(action => action.id === target.actions.inspect);
  const fields = PluginActionInputHintsV2Schema.parse(inspect?.inputHints).fields;
  expect(fields.map(field => field.path)).not.toContain('product');
  const project = fields.find(field => field.path === projectPath);
  if (!project?.inputType || typeof project.inputType !== 'object' || !('localId' in project.inputType)) throw new Error('Missing project input type');
  const typeId = project.inputType.localId;
  const inputType = entry.manifest.contributes.inputTypes?.find(type => type.id === typeId);
  const resourceRef = inputType?.options?.resource;
  const resourceId = typeof resourceRef === 'string' ? resourceRef : resourceRef?.localId;
  if (!inputType || typeof resourceId !== 'string') throw new Error('Missing project options Resource');
  const requests: HttpRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    const path = new URL(request.url).pathname;
    if (path.endsWith('/previews')) return json([]);
    if (path.endsWith('/workers/workers/worker-tag') || path.endsWith('/workers/workers/selected-worker')) {
      return json({ id: 'worker-tag', name: 'selected-worker' });
    }
    if (path.endsWith(endpoint)) return json([row]);
    throw new Error(`Unexpected path: ${path}`);
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const resource = kit.registration('resources', resourceId);
    if (!resource) throw new Error('Missing project choices Resource');
    // Before an account is chosen, the dependency names the field this target's sheet draws.
    const accountField = fields.find(field => field.path.endsWith('providerAccountId'))?.path;
    await expect(resource.read(createTestResourceInvocationContext({
      query: { draftInput: { credentialRef, credentialPrincipal }, fieldPath: project.path },
      readAction: async (ref, input) => ({ ok: true, result: await kit.invokeAction(ref.localId, input) }) })))
      .rejects.toMatchObject({ code: 'missing_option_dependency', details: { requiredDraftPath: accountField } });
    const selectionDraft = { credentialRef, credentialPrincipal: { ...credentialPrincipal, purpose: {
      ...credentialPrincipal.purpose, consumer: { pluginId: entry.manifest.id, localId: target.actions.inspect } } }, ...account };
    const bytes = await resource.read(createTestResourceInvocationContext({
      query: { draftInput: selectionDraft, fieldPath: project.path },
      readAction: async (ref, input) => ({ ok: true, result: await kit.invokeAction(ref.localId, input) }) }));
    const picked = JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes));
    expect(requests).toHaveLength(1);
    if (targetKind === 'cloudflare-workers') {
      await expect(kit.invokeAction(target.actions.inspect, {
        ...selectionDraft, v: 1, serverId: 'home', environmentId: 'environment', expectedRevision: 1, sourceMethod: 'upload',
        providerEnvironment: picked.options[0].value,
        repository: { kind: 'github', deployment: 'https://github.com', repository: 'example/app' },
      })).resolves.toMatchObject({ providerIdentity: { providerResourceId: 'worker-tag' } });
    }
    const listPath = `/client/v4/accounts/account${endpoint}`;
    expect(requests.filter(request => new URL(request.url).pathname === listPath)).toHaveLength(1);
    expect(picked).toEqual({ options: [expected], ...(targetKind === 'cloudflare-pages' ? { nextCursor: '2' } : {}) });
    if (targetKind === 'cloudflare-workers') {
      const field = resolveEffectiveActionInputFields({ inputHints: normalizePluginActionInputHintsV2({ fields }) }, {})
        .find(field => field.path === projectPath)!;
      const actionId = formatQualifiedPluginActionId({ pluginId: entry.manifest.id, localId: target.actions.inspect });
      const selectedDraft = { ...selectionDraft, providerEnvironment: picked.options[0].value };
      const type = { identity: { pluginId: entry.manifest.id, localId: typeId }, occurrenceId: 'serving', definition: inputType };
      for (const draftInput of [projectInputOptionsDependencies(selectedDraft, undefined, actionId, field.optionsDraftDependencies), selectedDraft]) {
        const selectedBytes = await resource.read(createTestResourceInvocationContext({
          query: { draftInput, fieldPath: projectPath },
          readAction: async (ref, input) => ({ ok: true, result: await kit.invokeAction(ref.localId, input) }) }));
        const selectedOptions = JSON.parse(typeof selectedBytes === 'string' ? selectedBytes : new TextDecoder().decode(selectedBytes)).options;
        expect(selectedOptions).toContainEqual(expected);
        expect(validateInputFieldValue({ field, type, value: picked.options[0].value, options: selectedOptions })).toMatchObject({ status: 'valid' });
        expect(validateInputFieldValue({ field, type, value: {
          kind: 'native', selection: { kind: 'script', scriptName: row.id, workerTag: 'unlisted-worker' },
        }, options: selectedOptions })).toMatchObject({ status: 'invalid' });
      }
    }
  } finally { await kit.dispose(); }
});

it('offers the explicit Pages Preview branch already carried by the Inspect draft', async () => {
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry,
    services: { http: createPluginHttpFixture({ async request() { throw new Error('Pages environment choices need no provider request'); } }) } });
  try {
    const resource = kit.registration('resources', 'pages-target-options');
    if (!resource) throw new Error('Missing Pages environment choices');
    const selected = { kind: 'native', selection: { kind: 'preview', gitBranch: 'feature/qa-pr' } };
    const bytes = await resource.read(createTestResourceInvocationContext({
      query: { draftInput: { ...draft, providerEnvironment: selected }, fieldPath: 'providerEnvironment' },
      readAction: async (ref, input) => ({ ok: true, result: await kit.invokeAction(ref.localId, input) }) }));
    const page = JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes));
    expect(page.options.map((option: { value: unknown }) => option.value)).toEqual([
      { kind: 'native', selection: { kind: 'production' } },
      { kind: 'native', selection: { kind: 'preview' } },
      selected,
    ]);
  } finally { await kit.dispose(); }
});

it('loads one requested Pages page through the registered global Resource and named Account Action, without prefetch or secret projection', async () => {
  const requests: HttpRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    return json([{ id: 'project-2', name: 'selected-project', deployment_configs: { production: { env_vars: { SECRET: { value: 'secret-value' } } } } }],
      { page: 2, per_page: 20, total_pages: 3, total_count: 41 });
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const resource = kit.registration('resources', 'target-options');
    expect(resource, 'global target-options Resource must be registered').toBeDefined();
    if (!resource) throw new Error('Missing target-options Resource');
    const options = createTestResourceInvocationContext({ context: { kind: 'global' },
      query: { draftInput: { ...draft, providerEnvironment: {}, preparedNative: {} }, fieldPath: 'providerIdentity.providerResourceId', query: 'selected', cursor: '2' },
      readAction: async (ref, input) => ({ ok: true, result: await kit.invokeAction(ref.localId, input) }) });
    await resource.observe(() => { throw new Error('Explicit catalog reads have no push source'); }, options);
    expect(requests).toHaveLength(0);
    const bytes = await resource.read(options);
    const page = JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes));
    expect(page).toEqual({ options: [{ value: 'project-2', label: 'selected-project', icon: 'globe' }], nextCursor: '3' });
    expect(JSON.stringify(page)).not.toContain('secret-value');
    expect(requests.map(value => [value.method, value.url])).toEqual([
      ['GET', 'https://api.cloudflare.com/client/v4/accounts/account/pages/projects?page=2'],
    ]);
    expect(requests[0].credentialBinding).toEqual({ kind: 'connectedAccountPurpose', purpose: 'deploy.manage',
      origin: 'https://api.cloudflare.com', method: 'GET', headerNames: ['authorization'] });
    expect(requests[0].headers ?? {}).not.toHaveProperty('authorization');
  } finally { await kit.dispose(); }
});

it('keeps Worker names and immutable tags distinct, filters scripts by search and discovers native triggers', async () => {
  const requests: HttpRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    if (request.url.endsWith('/triggers')) {
      return json([{ trigger_uuid: 'trigger-id', external_script_id: 'immutable-tag', branch_includes: ['main'] }]);
    }
    if (request.url.endsWith('/workers/workers/hello-worker')) return json({ id: 'immutable-tag', name: 'hello-worker' });
    return json([{ id: 'hello-worker', tag: 'immutable-tag' }, { id: 'other-worker', tag: 'other-tag' }]);
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const selected = { ...draft, product: 'workers' };
    expect(await kit.invokeAction('target-options-read', { ...selected, fieldPath: 'providerIdentity.providerResourceId', query: 'hello' }))
      .toEqual({ options: [{ value: 'immutable-tag', label: 'hello-worker', icon: 'terminal' }] });
    expect(await kit.invokeAction('target-options-read', { ...selected, fieldPath: 'providerEnvironment', query: 'hello' }))
      .toEqual({ options: [{ value: { kind: 'native', selection: { kind: 'script', scriptName: 'hello-worker', workerTag: 'immutable-tag' } }, label: 'hello-worker', icon: 'terminal' }] });
    expect(await kit.invokeAction('target-options-read', { ...selected, providerIdentity: { providerAccountId: 'account', providerResourceId: 'immutable-tag' }, fieldPath: 'triggerUuid' }))
      .toEqual({ options: [{ value: 'trigger-id', label: 'trigger-id' }] });
    expect(await kit.invokeAction('target-options-read', { credentialRef, credentialPrincipal, product: 'workers',
      providerAccountId: 'account', scriptName: 'hello-worker', fieldPath: 'triggerUuid' }))
      .toEqual({ options: [{ value: 'trigger-id', label: 'trigger-id' }] });
    expect(await kit.invokeAction('target-options-read', { credentialRef, credentialPrincipal, product: 'workers',
      providerAccountId: 'account', scriptName: 'hello-worker', workerTag: 'immutable-tag', fieldPath: 'triggerUuid' }))
      .toEqual({ options: [{ value: 'trigger-id', label: 'trigger-id' }] });
    expect(requests.slice(2).map(request => new URL(request.url).pathname)).toEqual([
      '/client/v4/accounts/account/builds/workers/immutable-tag/triggers',
      '/client/v4/accounts/account/workers/workers/hello-worker',
      '/client/v4/accounts/account/builds/workers/immutable-tag/triggers',
      '/client/v4/accounts/account/builds/workers/immutable-tag/triggers',
    ]);
  } finally { await kit.dispose(); }
});

it('propagates cancelled Resource lifetime and custody refusal without provider reads or a second credential path', async () => {
  const controller = new AbortController();
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry });
  try {
    const resource = kit.registration('resources', 'target-options');
    expect(resource).toBeDefined();
    if (!resource) throw new Error('Missing target-options Resource');
    controller.abort();
    await expect(resource.read(createTestResourceInvocationContext({ signal: controller.signal,
      query: { draftInput: draft, fieldPath: 'providerIdentity.providerResourceId' },
      readAction: async (_ref, _input, options) => { options?.signal?.throwIfAborted(); throw new Error('Unexpected read'); } }))).rejects.toMatchObject({ name: 'AbortError' });
    await expect(resource.read(createTestResourceInvocationContext({
      query: { draftInput: draft, fieldPath: 'providerIdentity.providerResourceId' },
      readAction: async () => ({ ok: false, errorCode: 'connected_account_access_denied', error: 'Denied' }) })))
      .rejects.toMatchObject({ code: 'connected_account_access_denied' });
    const readAction = async () => ({ ok: false as const, errorCode: 'connected_account_access_denied', error: 'Denied' });
    const { credentialRef: _credentialRef, ...withoutCredential } = draft;
    const dispatch = vi.fn(readAction);
    await expect(resource.read(createTestResourceInvocationContext({
      query: { draftInput: withoutCredential, fieldPath: 'providerIdentity.providerResourceId' },
      readAction: dispatch,
    }))).rejects.toMatchObject({ code: 'invalid_parameters' });
    expect(dispatch).not.toHaveBeenCalled();
    // The Resource-to-host Action boundary returns the canonical typed refusal.
    await expect(resource.read(createTestResourceInvocationContext({
      query: { draftInput: draft, fieldPath: 'triggerUuid' },
      readAction: async () => ({ ok: false, errorCode: 'missing_option_dependency', error: 'missing_option_dependency',
        details: { requiredDraftPath: 'providerIdentity.providerResourceId' } }) })))
      .rejects.toMatchObject({ code: 'missing_option_dependency',
        details: { requiredDraftPath: 'providerIdentity.providerResourceId' } });
  } finally { await kit.dispose(); }
});

it('discovers Accounts with provider paging and filters product and Pages environment choices without network reads', async () => {
  const requests: HttpRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    return json([{ id: 'account', name: 'Selected Account' }], { count: 1, page: 1, per_page: 20, total_count: 21 });
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    expect(await kit.invokeAction('target-options-read', { credentialRef, credentialPrincipal, fieldPath: 'providerIdentity.providerAccountId', query: 'Selected' }))
      .toEqual({ options: [{ value: 'account', label: 'Selected Account' }], nextCursor: '2' });
    expect(requests[0].url).toBe('https://api.cloudflare.com/client/v4/accounts?name=Selected');
    expect(await kit.invokeAction('target-options-read', { credentialRef, credentialPrincipal, fieldPath: 'product', query: 'Pages' }))
      .toEqual({ options: [{ value: 'pages', label: 'Pages' }] });
    expect(await kit.invokeAction('target-options-read', { ...draft, fieldPath: 'providerEnvironment', query: 'Preview' }))
      .toEqual({ options: [{ value: { kind: 'native', selection: { kind: 'preview' } }, label: 'Preview', icon: 'preview' }] });
    expect(requests).toHaveLength(1);
  } finally { await kit.dispose(); }
});

// A pre-Create draft names its Pages environment before any Cloudflare Account is chosen (the Review
// notice Inspect, AUTO-LIVE-REVIEW #187): the fixed Pages environment choices need no Account.
it('answers Pages environment choices for a draft that names no Account yet', async () => {
  const http = createPluginHttpFixture({ async request() { throw new Error('no provider read expected'); } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    await expect(kit.invokeAction('target-options-read', { credentialRef, credentialPrincipal, product: 'pages',
      fieldPath: 'providerEnvironment' })).resolves.toEqual({ options: [
      { value: { kind: 'native', selection: { kind: 'production' } }, label: 'Production', icon: 'globe' }, { value: { kind: 'native', selection: { kind: 'preview' } }, label: 'Preview', icon: 'preview' }] });
  } finally { await kit.dispose(); }
});

it('cancels an in-flight provider read with the invoking lifetime', async () => {
  const controller = new AbortController();
  let entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const http = createPluginHttpFixture({ async request(_request, options) {
    entered();
    await new Promise<void>((_resolve, reject) => options?.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true }));
    return json([]);
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const pending = kit.invokeAction('target-options-read', { ...draft, fieldPath: 'providerIdentity.providerResourceId' }, { signal: controller.signal });
    await started;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'plugin_action_aborted' });
  } finally { await kit.dispose(); }
});

it('offers existing native Previews only for the selected Worker, without creating a Preview', async () => {
  const requests: HttpRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    return json([{ id: 'preview-id', name: 'feature/one', slug: 'feature-one', tags: [], observability: { enabled: false },
      logpush: false, tail_consumers: [], urls: [], created_on: '2026-10-31T12:00:00Z', updated_on: '2026-10-31T12:00:00Z' }],
      { page: 2, total_pages: 3, per_page: 10, total_count: 21 });
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    expect(await kit.invokeAction('target-options-read', { ...draft, product: 'workers',
      scriptName: 'chosen-worker', fieldPath: 'providerEnvironment', query: 'feature', cursor: '2' }))
      .toEqual({ options: [{ value: { kind: 'native', selection: { kind: 'preview', scriptName: 'chosen-worker', previewName: 'feature/one' } }, label: 'feature/one', icon: 'preview' }], nextCursor: '3' });
    expect(requests.map(value => [value.method, value.url])).toEqual([
      ['GET', 'https://api.cloudflare.com/client/v4/accounts/account/workers/workers/chosen-worker/previews?page=2&name=feature'],
    ]);
  } finally { await kit.dispose(); }
});

it.each([
  { environment: { kind: 'script', scriptName: 'existing-worker' }, row: { id: 'existing-worker', tag: 'native-tag' },
    expected: { value: 'native-tag', label: 'existing-worker', icon: 'terminal' } },
  { environment: { kind: 'production' }, row: { id: 'native-project', name: 'existing-project' },
    expected: { value: 'native-project', label: 'existing-project', icon: 'globe' } },
])('resolves choices for an existing inspect draft whose environment already identifies the product: $environment.kind', async ({ environment, row, expected }) => {
  const http = createPluginHttpFixture({ async request() { return json([row]); } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const resource = kit.registration('resources', 'target-options');
    if (!resource) throw new Error('Missing target-options Resource');
    const bytes = await resource.read(createTestResourceInvocationContext({
      query: { draftInput: { credentialRef, credentialPrincipal, providerIdentity: { providerAccountId: 'account', providerResourceId: 'native-tag' },
        providerEnvironment: { kind: 'native', selection: environment } }, fieldPath: 'providerIdentity.providerResourceId' },
      readAction: async (ref, input) => ({ ok: true, result: await kit.invokeAction(ref.localId, input) }) }));
    expect(JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes)))
      .toEqual({ options: [expected], ...(environment.kind === 'production' ? { nextCursor: '2' } : {}) });
  } finally { await kit.dispose(); }
});

it('continues one Pages option page at a time without totals and checks the echoed page', async () => {
  const requests: HttpRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    const page = new URL(request.url).searchParams.get('page');
    if (page === '2') return json([], { page: 2 });
    if (page === '3') return json([{ id: 'wrong', name: 'wrong' }], { page: 2, total_pages: 4 });
    return json([{ id: 'project', name: 'project' }]);
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const resource = kit.registration('resources', 'target-options');
    if (!resource) throw new Error('Missing target-options Resource');
    const open = async (cursor?: string) => {
      const bytes = await resource.read(createTestResourceInvocationContext({
        query: { draftInput: draft, fieldPath: 'providerIdentity.providerResourceId', cursor },
        readAction: async (ref, input) => ({ ok: true, result: await kit.invokeAction(ref.localId, input) }),
      }));
      return JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes));
    };
    expect(await open()).toEqual({ options: [{ value: 'project', label: 'project', icon: 'globe' }], nextCursor: '2' });
    expect(requests).toHaveLength(1);
    expect(await open('2')).toEqual({ options: [] });
    expect(requests).toHaveLength(2);
    await expect(open('3')).rejects.toMatchObject({ code: 'provider_response_invalid' });
    expect(requests).toHaveLength(3);
  } finally { await kit.dispose(); }
});

it('binds a draft Worker tag to the native script before producing Link content', async () => {
  const requests: HttpRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    requests.push(request);
    const path = new URL(request.url).pathname;
    if (path.endsWith('/workers/workers/native-a')) return json({ id: 'native-a', name: 'worker-a' });
    if (path.endsWith('/workers/workers/native-b') || path.endsWith('/workers/workers/worker-b')) {
      return json({ id: 'native-b', name: 'worker-b' });
    }
    throw new Error(`Unexpected path: ${path}`);
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  const inspect = (providerResourceId?: string, workerTag?: string) => kit.invokeAction('workers-inspect', {
    v: 1, serverId: 'home', environmentId: 'environment', expectedRevision: 1,
    credentialRef, credentialPrincipal: { ...credentialPrincipal,
      purpose: { ...credentialPrincipal.purpose, consumer: { pluginId: entry.manifest.id, localId: 'workers-inspect' } } },
    product: 'workers', sourceMethod: 'upload',
    ...(providerResourceId
      ? { providerIdentity: { providerAccountId: 'account', providerResourceId, providerEnvironment: 'script:worker-b' } }
      : { providerAccountId: 'account' }),
    providerEnvironment: { kind: 'native', selection: { kind: 'script', scriptName: 'worker-b', ...(workerTag ? { workerTag } : {}) } },
    repository: { kind: 'github', deployment: 'https://github.com', repository: 'example/app' },
  });
  try {
    await expect(inspect('native-b')).resolves.toMatchObject({ providerIdentity: { providerResourceId: 'native-b' } });
    await expect(inspect('native-a')).rejects.toMatchObject({ code: 'deployment_unavailable' });
    await expect(inspect('native-a', 'native-a')).rejects.toMatchObject({ code: 'deployment_unavailable' });
    await expect(inspect()).resolves.toMatchObject({ providerIdentity: { providerResourceId: 'native-b' } });
    expect(requests.map(request => new URL(request.url).pathname)).toEqual([
      '/client/v4/accounts/account/workers/workers/native-b',
      '/client/v4/accounts/account/workers/workers/native-a',
      '/client/v4/accounts/account/workers/workers/native-a',
      '/client/v4/accounts/account/workers/workers/worker-b',
    ]);
  } finally { await kit.dispose(); }
});

it('overlaps Worker script tag resolution and preview list reads in one wave', async () => {
  const gates: Array<() => void> = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const http = createPluginHttpFixture({ async request(request) {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise<void>(resolve => { gates.push(resolve); });
    inFlight -= 1;
    const path = new URL(request.url).pathname;
    if (path.endsWith('/workers/workers/hello-worker')) return json({ id: 'tag-1', name: 'hello-worker' });
    if (path.endsWith('/workers/workers/hello-worker/previews')) return json([{ id: 'preview-1', name: 'pr-1', slug: 'pr-1' }]);
    throw new Error(`Unexpected path: ${path}`);
  } });
  const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http } });
  try {
    const pending = kit.invokeAction('target-options-read', {
      credentialRef,
      credentialPrincipal,
      product: 'workers',
      providerAccountId: 'account',
      scriptName: 'hello-worker',
      fieldPath: 'providerEnvironment',
    });
    await vi.waitFor(() => {
      expect(gates).toHaveLength(2);
    });
    for (const release of gates) release();
    const result = await pending;
    expect(maxInFlight).toBe(2);
    expect(result).toHaveProperty('options.length', 2);
  } finally { await kit.dispose(); }
});
