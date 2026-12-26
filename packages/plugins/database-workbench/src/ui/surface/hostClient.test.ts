import { expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
    DATABASE_CONNECTION_RESOURCE_ID_V1,
} from '@happier-dev/database-protocol';
import { DatabaseOperationInputV1Schema, type DatabaseDescriptorV1 } from '@happier-dev/plugin-sdk/database';
import { createDatabaseDescriptorV1Fixture } from '@happier-dev/database-protocol/testing/v1';
import { databaseStatementRangesV1 } from '@happier-dev/databases/statements';
import { computeSha256HexDigest, PluginError } from '@happier-dev/plugin-sdk';
import { openSqliteDatabaseSync } from '@happier-dev/plugin-sdk/fs';
import { createPluginUiTestkit, createSurfaceContextFixture, type PluginUiSemanticSurfaceAdapter, type PluginUiTestkitHostHandlers } from '@happier-dev/plugin-sdk/testing';
import { projectNativeJsonValueForTransport } from '@happier-dev/plugin-sdk/protocol';
import type { PluginUiHostApi, ResourceContent } from '@happier-dev/plugin-sdk/ui';
import type { PluginDynamicResourceInvocationOptionsV1 } from '@happier-dev/plugin-sdk/resources';
import { createHostWorkbenchClient } from './hostClient.js';
import { workbenchTargetKey, createWorkbenchInstance } from '../workbench.js';
import { createDatabaseConnectionResourceRuntime, type DatabaseOperationExecution } from '../../resources.js';
import { openDatabaseConnection } from '../../connection.js';
import { databaseOperationActions } from '../../operationActions.js';
import { databaseActionLocalIdV1 } from '@happier-dev/plugin-sdk/actions';
import { mintOneTimeConnectionId } from '../../targetIdentity.js';
import { computerOwnerEngines } from '../../computerFiles.testkit.js';

const adapter: PluginUiSemanticSurfaceAdapter<null> = { async mount() { return {
  async snapshot() { return { revision: 1, nodes: [] }; }, async update() {}, async invoke() {}, async dispose() {},
}; } };

function createHostFixture(instanceId: string, handlers: PluginUiTestkitHostHandlers = {}) {
  return createPluginUiTestkit({
    identity: { instanceId, mountNonce: 'workbench-test' },
    authorPlugin: { id: 'happier.database', version: '0.0.0' },
    surface: null, surfaceContext: createSurfaceContextFixture(), adapter, handlers,
  });
}

it('publishes place changes once and keeps sort and paging local', async () => {
  const descriptor = createDatabaseDescriptorV1Fixture();
  const replacePageLocation = vi.fn<NonNullable<PluginUiTestkitHostHandlers['replacePageLocation']>>(
    async ({ subPath }) => subPath,
  );
  const fixture = await createHostFixture('workbench-navigation', { replacePageLocation });
  const client = createHostWorkbenchClient(fixture.context.hostApi, { pageLocation: true });
  const location = { targetKey: workbenchTargetKey(descriptor.target), mode: 'data' as const,
    relation: { schema: 'public', name: 'items' }, sort: [], page: { rows: 20, offset: 0 }, columns: [], fkTrail: [] };
  try {
    await client.navigate(location);
    await client.navigate({ ...location, page: { rows: 20, offset: 20 } });
    expect(replacePageLocation.mock.calls.map(([request]) => request.subPath)).toEqual(['data/public/items']);
    await client.openRoot();
    await client.navigate(location);
    expect(replacePageLocation.mock.calls.map(([request]) => request.subPath)).toEqual(['data/public/items', '', 'data/public/items']);
    client.observePageLocation?.('overview');
    await client.navigate(location);
    expect(replacePageLocation).toHaveBeenCalledTimes(4);
  } finally { client.dispose(); await fixture.dispose(); }
});

it('preserves demand admission refusal without reconnecting through an ordinary Action', async () => {
  const unavailable = vi.fn(() => { throw new Error('A refused demand never falls back to another read path'); });
  const fixture = await createHostFixture('refused-demand', { readResource: unavailable, executeAction: unavailable });
  const client = createHostWorkbenchClient({
    ...fixture.context.hostApi,
    async watchResource() { throw new PluginError({ code: 'database_read_unavailable' }); },
  }, { pageLocation: false });
  const release = client.subscribeOwnWrites(() => {});
  try {
    await expect(client.operation({ operation: 'describe', target: createDatabaseDescriptorV1Fixture().target }, new AbortController().signal))
      .rejects.toMatchObject({ code: 'database_read_unavailable' });
    expect(unavailable).not.toHaveBeenCalled();
  } finally {
    release();
    await fixture.dispose();
  }
});

it('preserves the typed failure of the initial watched connection snapshot', async () => {
  const failureCause = { phase: 'database.connection.open', errorClass: 'Error', errorCode: 'database_engine_error',
    httpStatus: null, nativeErrorCode: '28000' } as const;
  const executeAction = vi.fn(() => { throw new Error('A refused snapshot cannot reconnect through an Action'); });
  const fixture = await createHostFixture('refused-snapshot', { executeAction });
  const client = createHostWorkbenchClient({
    ...fixture.context.hostApi,
    async watchResource() { return { subscriptionId: 'watched', dispose() {} }; },
    async readResource() {
      throw new PluginError({ code: 'database_engine_error', failureCause, effectAttempted: false,
        details: { requestId: 'connection-request' } });
    },
  }, { pageLocation: false });
  try {
    await expect(client.describe(createDatabaseDescriptorV1Fixture().target, new AbortController().signal))
      .rejects.toMatchObject({ code: 'database_engine_error', details: { requestId: 'connection-request' },
        data: { failureCause, effectAttempted: false } });
    expect(executeAction).not.toHaveBeenCalled();
  } finally { client.dispose(); await fixture.dispose(); }
});

it('opens the connection again for the next read once its computer is back', async () => {
  const descriptor = createDatabaseDescriptorV1Fixture();
  const target = descriptor.target;
  const content = JSON.stringify({ descriptor, ownWriteRevision: 0, relationRevisions: [] });
  let online = true;
  let opened = 0;
  let deliver!: Parameters<PluginUiHostApi['watchResource']>[1];
  const used: unknown[] = [];
  const fixture = await createHostFixture('computer-restart', {
    async executeAction({ input: operand }) {
      used.push(DatabaseOperationInputV1Schema.parse(operand).subscriptionId);
      return { ok: true, operation: 'schemas.list', schemas: [], completeness: { complete: true } };
    },
  });
  const client = createHostWorkbenchClient({
    ...fixture.context.hostApi,
    async watchResource(_resource, listener) {
      if (!online) throw new PluginError({ code: 'plugin_resource_transport_unavailable', retryable: true });
      deliver = listener;
      return { subscriptionId: `watch-${++opened}`, dispose() {}, initialSnapshot: { contentType: 'application/json',
        digest: `sha256:${computeSha256HexDigest(content)}`, bytes: new TextEncoder().encode(content) } };
    },
  }, { pageLocation: false });
  const signal = new AbortController().signal;
  const list = () => client.operation({ operation: 'schemas.list', target, page: { rows: 20 } }, signal);
  try {
    await list();
    online = false;
    deliver({ version: 1, subscriptionId: 'watch-1', kind: 'error', code: 'expired_resource', diagnostics: [] });
    await new Promise<void>(resolve => setImmediate(resolve));
    online = true;
    await list();
    expect(used).toEqual(['watch-1', 'watch-2']);
  } finally { client.dispose(); await fixture.dispose(); }
});

it('opens one new connection when the restarted computer no longer knows the page\'s own', async () => {
  const descriptor = createDatabaseDescriptorV1Fixture();
  const target = descriptor.target;
  const content = JSON.stringify({ descriptor, ownWriteRevision: 0, relationRevisions: [] });
  let known = 'watch-1';
  let opened = 0;
  const fixture = await createHostFixture('forgotten-connection', {
    async executeAction({ input: operand }) {
      const { subscriptionId } = DatabaseOperationInputV1Schema.parse(operand);
      if (subscriptionId !== known) throw new PluginError({ code: 'plugin_resource_demand_unavailable' });
      return { ok: true, operation: 'schemas.list', schemas: [], completeness: { complete: true } };
    },
  });
  const client = createHostWorkbenchClient({
    ...fixture.context.hostApi,
    async watchResource() {
      known = `watch-${++opened}`;
      return { subscriptionId: known, dispose() {}, initialSnapshot: { contentType: 'application/json',
        digest: `sha256:${computeSha256HexDigest(content)}`, bytes: new TextEncoder().encode(content) } };
    },
  }, { pageLocation: false });
  const signal = new AbortController().signal;
  const list = () => client.operation({ operation: 'schemas.list', target, page: { rows: 20 } }, signal);
  try {
    await list();
    known = 'nothing: the computer restarted';
    await expect(Promise.all([list(), list()])).resolves.toMatchObject([{ ok: true }, { ok: true }]);
    expect(opened).toBe(2);
  } finally { client.dispose(); await fixture.dispose(); }
});

it('releases a pending connection demand on runtimes without DOMException', async () => {
  const fixture = await createHostFixture('released-demand');
  const disposeWatch = vi.fn(async () => {});
  const client = createHostWorkbenchClient({
    ...fixture.context.hostApi,
    async watchResource() { return { subscriptionId: 'pending', dispose: disposeWatch }; },
  }, { pageLocation: false });
  const target = createDatabaseDescriptorV1Fixture().target;
  const pending = client.describe(target, new AbortController().signal);
  const outcome = pending.catch((error: unknown) => error);
  vi.stubGlobal('DOMException', undefined);
  try {
    if (!client.releaseReadDemand) throw new Error('Expected the mounted host to support releasing read demand');
    client.releaseReadDemand(target);
    await expect(outcome).resolves.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(disposeWatch).toHaveBeenCalledOnce());
  } finally {
    vi.unstubAllGlobals();
    await fixture.dispose();
  }
});

it('settles an aborted read while its shared connection watch is still opening', async () => {
  const descriptor = createDatabaseDescriptorV1Fixture();
  const target = descriptor.target;
  const snapshot = JSON.stringify({ descriptor, ownWriteRevision: 0, relationRevisions: [] });
  const digest = `sha256:${computeSha256HexDigest(snapshot)}`;
  let admitWatch!: (value: { digest: string }) => void;
  const admission = new Promise<{ digest: string }>(resolve => { admitWatch = resolve; });
  let markOpened!: () => void;
  const opened = new Promise<void>(resolve => { markOpened = resolve; });
  const fixture = await createHostFixture('cancelled-waiter', {
    watchResource() {
      markOpened();
      return admission;
    },
    readResource: async () => ({ digest, contentType: 'application/json', bytes: new TextEncoder().encode(snapshot) }),
  });
  const client = createHostWorkbenchClient(fixture.context.hostApi, { pageLocation: false });
  const request = new AbortController();
  const settled = vi.fn();
  const reading = client.operation({ operation: 'describe', target }, request.signal).catch(settled);
  const otherReader = client.describe(target, new AbortController().signal);
  try {
    await opened;
    request.abort();
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(settled).toHaveBeenCalledWith(request.signal.reason);
    admitWatch({ digest });
    await expect(otherReader).resolves.toMatchObject({ descriptor, connection: 'watch' });
  } finally {
    admitWatch({ digest });
    client.dispose();
    await Promise.allSettled([reading, otherReader]);
    await fixture.dispose();
  }
});

it.each([['snapshot', 0], ['digest only', 1], ['legacy without a digest', 1]] as const)(
  'opens a watched connection from a %s acknowledgement with %i follow-up reads', async (acknowledgement, reads) => {
    const descriptor = createDatabaseDescriptorV1Fixture();
    const payload = JSON.stringify({ descriptor, ownWriteRevision: 0, relationRevisions: [] });
    const content = { digest: `sha256:${computeSha256HexDigest(payload)}`,
      contentType: 'application/json', bytes: new TextEncoder().encode(payload) };
    const readResource = vi.fn(async () => content);
    const watchResource = vi.fn<PluginUiHostApi['watchResource']>(async () => ({
      subscriptionId: 'watched-connection',
      dispose() {},
      ...(acknowledgement === 'legacy without a digest' ? {} : { admittedDigest: content.digest }),
      ...(acknowledgement === 'snapshot' ? { initialSnapshot: content } : {}),
    }));
    const fixture = await createHostFixture(`watched-connection-${acknowledgement}`, { readResource });
    const client = createHostWorkbenchClient({ ...fixture.context.hostApi, watchResource }, { pageLocation: false });
    try {
      const { target } = descriptor;
      await expect(client.describe(target, new AbortController().signal)).resolves.toEqual({ descriptor, connection: 'watch' });
      expect(watchResource).toHaveBeenCalledTimes(1);
      expect(readResource).toHaveBeenCalledTimes(reads);
    } finally { client.dispose(); await fixture.dispose(); }
  },
);

it('relays the exact Environment describe and read without a subscription when the watch transport is absent', async () => {
  const descriptor = { ...createDatabaseDescriptorV1Fixture(), target: {
    kind: 'deployment_service', environment: { serverId: 'home', projectSourceId: 'project', environmentId: 'environment' },
    deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'selected',
  } } as const satisfies DatabaseDescriptorV1;
  const executeAction = vi.fn<NonNullable<PluginUiTestkitHostHandlers['executeAction']>>(async ({ action, input }) => {
    expect(input).toMatchObject({ target: descriptor.target });
    expect(input).not.toHaveProperty('subscriptionId');
    switch (action) {
      case databaseActionLocalIdV1(databaseOperationActions.describe.id):
        return projectNativeJsonValueForTransport({ ok: true, operation: 'describe', descriptor });
      case databaseActionLocalIdV1(databaseOperationActions['schemas.list'].id):
        return { ok: true, operation: 'schemas.list', schemas: [{ name: 'selected' }], completeness: { complete: true } };
      default: throw new Error('Unexpected Action');
    }
  });
  const fixture = await createHostFixture('absent-environment-watch', {
    executeAction,
    async watchResource() { throw new PluginError({ code: 'plugin_resource_transport_unavailable' }); },
  });
  const client = createHostWorkbenchClient(fixture.context.hostApi, { pageLocation: true, pageTarget: descriptor.target });
  try {
    const signal = new AbortController().signal;
    await expect(client.describe(descriptor.target, signal)).resolves.toEqual({ descriptor, connection: 'standalone' });
    await expect(client.operation({ operation: 'schemas.list', target: descriptor.target, page: { rows: 20 } }, signal))
      .resolves.toMatchObject({ ok: true, schemas: [{ name: 'selected' }] });
    expect(executeAction).toHaveBeenCalledTimes(2);
  } finally { client.dispose(); await fixture.dispose(); }
});

it('shares one admitted demand when the same target arrives in a different property order', async () => {
  const descriptor = createDatabaseDescriptorV1Fixture();
  const signal = new AbortController().signal;
  const watchResource = vi.fn<PluginUiHostApi['watchResource']>().mockRejectedValue(new PluginError({ code: 'database_read_unavailable' }));
  const fixture = await createHostFixture('canonical-target');
  const client = createHostWorkbenchClient({ ...fixture.context.hostApi, watchResource }, { pageLocation: false });
  const reordered = Object.fromEntries(Object.entries(descriptor.target).reverse());
  try {
    await expect(client.operation({ operation: 'describe', target: descriptor.target }, signal)).rejects.toMatchObject({ code: 'database_read_unavailable' });
    const target = DatabaseOperationInputV1Schema.parse({ operation: 'describe', target: reordered }).target;
    // Simulate a second source carrying the same already typed target with different insertion order.
    const fromLaunch = Object.assign(reordered, target) as typeof target;
    await expect(client.operation({ operation: 'describe', target: fromLaunch }, signal)).rejects.toMatchObject({ code: 'database_read_unavailable' });
    expect(watchResource).toHaveBeenCalledTimes(1);
  } finally {
    client.dispose();
    await fixture.dispose();
  }
});

it('reconnects a failed catalogue demand on explicit Refresh and keeps the recovered watch', async () => {
  const descriptor = createDatabaseDescriptorV1Fixture();
  const targetKey = workbenchTargetKey(descriptor.target);
  const content = JSON.stringify({ descriptor, ownWriteRevision: 0, relationRevisions: [] });
  const initialSnapshot = { contentType: 'application/json', digest: `sha256:${computeSha256HexDigest(content)}`,
    bytes: new TextEncoder().encode(content) };
  const fixture = await createHostFixture('catalogue-retry', {
    async executeAction({ input: operand }) {
      expect(DatabaseOperationInputV1Schema.parse(operand)).toMatchObject({ operation: 'schemas.list', subscriptionId: 'recovered' });
      return { ok: true, operation: 'schemas.list', schemas: [{ name: 'recovered' }], completeness: { complete: true } };
    },
  });
  const watchResource = vi.fn<PluginUiHostApi['watchResource']>()
    .mockRejectedValueOnce(new PluginError({ code: 'plugin_resource_aborted', details: { requestId: 'refused-watch' } }))
    .mockResolvedValue({ subscriptionId: 'recovered', initialSnapshot, dispose: async () => {} });
  const client = createHostWorkbenchClient({ ...fixture.context.hostApi, watchResource }, { pageLocation: false });
  const instance = createWorkbenchInstance({ client, scope: { kind: 'catalog' }, selectedTarget: descriptor,
    location: { targetKey, mode: 'overview', sort: [], columns: [], page: { rows: 40, offset: 0 }, fkTrail: [] },
    cataloguePageRows: 40, statementRanges: () => [], consoleStorage: () => ({ read: async () => null, write: async () => {} }) });
  const catalogue = instance.relations(targetKey);
  const unsubscribe = catalogue.subscribe(() => {});
  try {
    await catalogue.demand();
    expect(catalogue.get()).toMatchObject({ status: 'failed', error: { code: 'plugin_resource_aborted', details: { requestId: 'refused-watch' } } });
    catalogue.refresh();
    await catalogue.demand();
    expect(catalogue.get()).toMatchObject({ status: 'ready', data: { schemas: [{ name: 'recovered' }] } });
    instance.refresh(targetKey);
    await catalogue.demand();
    expect(catalogue.get()).toMatchObject({ status: 'ready', data: { schemas: [{ name: 'recovered' }] } });
    expect(watchResource).toHaveBeenCalledTimes(2);
  } finally { unsubscribe(); instance.close(); client.dispose(); await fixture.dispose(); }
});

it.each([
  ['Refresh', 2], ['Refresh', 20], ['filter changes', 2], ['filter changes', 20],
  ['Refresh then filter changes', 2], ['Refresh then filter changes', 20],
] as const)('handles %s with %i superseded Browse Actions and leaves the shared watch open', async (transition, supersessions) => {
  const descriptor = createDatabaseDescriptorV1Fixture();
  const targetKey = workbenchTargetKey(descriptor.target);
  const relation = { schema: 'public', name: 'items' };
  const location = { targetKey, relation, mode: 'data' as const, sort: [], columns: ['id'], page: { rows: 40, offset: 0 }, fkTrail: [] };
  const content = JSON.stringify({ descriptor, ownWriteRevision: 0, relationRevisions: [] });
  const dispose = vi.fn(async () => {});
  const watchResource = vi.fn<PluginUiHostApi['watchResource']>(async () => ({
    subscriptionId: 'shared', dispose, initialSnapshot: { contentType: 'application/json',
      digest: `sha256:${computeSha256HexDigest(content)}`, bytes: new TextEncoder().encode(content) },
  }));
  const column = { name: 'id', nativeType: 'bigint', semanticType: 'integer', nullable: false, generated: false } as const;
  let releaseStructure!: () => void;
  const structure = new Promise<void>(resolve => { releaseStructure = resolve; });
  const readStructure = vi.fn(async () => {
    await structure;
    return projectNativeJsonValueForTransport({ ok: true, operation: 'relation.structure', structure: {
      relation, kind: 'table', columns: [column], primaryKey: ['id'], indexes: [], foreignKeys: [], capabilities: [],
    } });
  });
  const rows: Array<() => void> = [];
  const cancelled: number[] = [];
  // Hold replies at the installed Action boundary until after the obsolete requests are cancelled.
  const fixture = await createHostFixture('superseded-browse', {
    async executeAction({ input: operand, signal }) {
      const input = DatabaseOperationInputV1Schema.parse(operand);
      expect(input).toMatchObject({ subscriptionId: 'shared' });
      if (input.operation === 'relation.structure') return readStructure();
      if (input.operation === 'schemas.list') return { ok: true, operation: input.operation, schemas: [{ name: 'public' }], completeness: { complete: true } };
      if (input.operation !== 'rows.read') throw new Error('Unexpected database Action');
      const sequence = rows.length;
      const filter = transition === 'Refresh then filter changes' ? sequence - 1 : sequence;
      if (transition !== 'Refresh' && filter > 0) {
        expect(input.filter).toMatchObject({ kind: 'comparison', column: 'id', operator: 'eq',
          value: { type: 'integer', value: String(filter) } });
      }
      expect(signal.aborted).toBe(false);
      const abort = () => cancelled.push(sequence);
      const reply = new Promise<void>(resolve => { rows.push(resolve); });
      signal.addEventListener('abort', abort, { once: true });
      try {
        await reply;
        const cell = { type: 'integer', value: String(sequence) } as const;
        return projectNativeJsonValueForTransport({ ok: true, operation: input.operation, result: {
          columns: [column], rows: [{ cells: [cell], identity: { key: [{ column: 'id', value: cell }] } }], completeness: { complete: true },
        } });
      } finally { signal.removeEventListener('abort', abort); }
    },
  });
  const client = createHostWorkbenchClient({ ...fixture.context.hostApi, watchResource }, { pageLocation: false });
  const mount = () => createWorkbenchInstance({ client, scope: { kind: 'catalog' }, selectedTarget: descriptor, location,
    cataloguePageRows: 40, statementRanges: () => [], consoleStorage: () => ({ read: async () => null, write: async () => {} }) });
  const instance = mount();
  const neighbor = mount();
  let page = instance.page(location);
  const visible: unknown[] = [];
  const subscribe = (selected: typeof page) => selected.subscribe(() => {
    if (selected.get().status === 'ready') visible.push(selected.get().data?.rows[0]?.cells[0]);
  });
  let unsubscribe = subscribe(page);
  const superseded = [] as Array<typeof page>;
  const reads: Promise<void>[] = [];
  try {
    for (let sequence = 0; sequence <= supersessions; sequence++) {
      reads.push(transition === 'Refresh' ? page.demand() : page.demand({ borrow: false }));
      await vi.waitFor(() => expect(rows).toHaveLength(sequence + 1));
      if (sequence === supersessions) break;
      if (transition === 'Refresh') page.refresh();
      else if (transition === 'Refresh then filter changes' && sequence === 0) instance.refresh(targetKey, relation);
      else {
        superseded.push(page);
        unsubscribe();
        const filter = transition === 'Refresh then filter changes' ? sequence : sequence + 1;
        page = instance.page({ ...location, conditions: {
          kind: 'comparison', column: 'id', operator: 'eq', value: { type: 'integer', value: String(filter) },
        } });
        unsubscribe = subscribe(page);
      }
    }
    expect(readStructure).toHaveBeenCalledTimes(transition === 'Refresh then filter changes' ? 2 : 1);
    expect([...cancelled]).toEqual(Array.from({ length: supersessions }, (_, index) => index));
    releaseStructure();
    rows.at(-1)!();
    await reads.at(-1)!;
    rows.slice(0, -1).forEach(settle => settle());
    await Promise.all(reads);
    expect(visible).toEqual([{ type: 'integer', value: String(supersessions) }]);
    expect(superseded.every(previous => previous.get().data === undefined)).toBe(true);
    instance.close();
    await neighbor.relations(targetKey).demand();
    expect(neighbor.relations(targetKey).get()).toMatchObject({ status: 'ready', data: { schemas: [{ name: 'public' }] } });
    expect(dispose).not.toHaveBeenCalled();
    expect(watchResource).toHaveBeenCalledTimes(1);
  } finally {
    releaseStructure();
    rows.forEach(settle => settle());
    unsubscribe();
    instance.close();
    neighbor.close();
    await Promise.all(reads);
    await fixture.dispose();
  }
  expect(dispose).toHaveBeenCalledTimes(1);
});

it.each(['snapshot', 'digest', 'legacy'] as const)('reuses watch bytes when supplied and refreshes both workbenches from producer revisions (%s)', async watch => {
  const directory = await mkdtemp(join(tmpdir(), 'dbw-host-demand-'));
  const path = join(directory, 'database.sqlite');
  const database = openSqliteDatabaseSync(path);
  database.exec("CREATE TABLE first(id INTEGER PRIMARY KEY, label TEXT); INSERT INTO first VALUES(1, 'before'); CREATE TABLE second(id INTEGER PRIMARY KEY, label TEXT); INSERT INTO second VALUES(1, 'before');");
  database.close();
  const target = { kind: 'connection', ownerAccountId: 'account', connectionId: 'selected' } as const;
  const descriptor: DatabaseDescriptorV1 = { target, label: 'Selected', engine: 'sqlite', origin: { label: 'Manual' },
    capabilities: [], access: { canRead: true, canWrite: true }, placement: {
      serverId: 'home', accountId: 'account', machineId: 'machine', installationId: 'installation',
    } };
  let connections = 0;
  let releases = 0;
  let reads = 0;
  let resourceReads = 0;
  let deliverInvalidations = true;
  const readInvocations: string[] = [];
  const controllers = [new AbortController(), new AbortController()];
  const runtime = createDatabaseConnectionResourceRuntime({ resolve: async input => {
    connections++;
    return { descriptor, connection: await openDatabaseConnection({ databaseEngines: computerOwnerEngines,
      connectionString: await input.secrets!.readSavedSecret('selected-secret'), access: 'read', signal: input.signal }) };
  } });
  const unavailable = () => { throw new Error('No nested Action or resource call'); };
  const producers = await Promise.all(controllers.map(async controller => {
    const options: PluginDynamicResourceInvocationOptionsV1 = { signal: controller.signal,
      context: { kind: 'surface', mountInstanceKey: String(controllers.indexOf(controller)), launchInput: { operation: 'describe', target } },
      requesterAccount: { accountId: 'account' }, databaseEngines: computerOwnerEngines, secrets: { readSavedSecret: async () => pathToFileURL(path).toString() },
      resources: { describe: unavailable, read: unavailable, watch: unavailable, invokeDemand: unavailable, notifyDemands: unavailable },
      readAction: unavailable, observeAction: unavailable };
    const producer = await runtime.createProducer!(options);
    return { producer, options };
  }));
  const mounts = await Promise.all(producers.map(async ({ producer, options }, index) => {
    let subscriptionId: string | undefined;
    const content = async (): Promise<ResourceContent> => {
      reads++;
      const text = String(await producer.read(options));
      return { contentType: 'application/json', digest: `sha256:${computeSha256HexDigest(text)}`, bytes: new TextEncoder().encode(text) };
    };
    // Only the host transport is substituted. Resource producer, SQLite reads, cache and drafts are real.
    const fixture = await createHostFixture(`mounted-${index}`, {
      readResource: () => {
        resourceReads++;
        return content();
      },
      async watchResource({ signal }) {
        const observation = await producer.observe(async () => {
          const value = await content();
          if (deliverInvalidations && !signal.aborted) fixture.invalidateResource(DATABASE_CONNECTION_RESOURCE_ID_V1, value.digest);
        }, options);
        signal.addEventListener('abort', () => { releases++; void observation.dispose(); }, { once: true });
        return { digest: (await content()).digest };
      },
      async executeAction({ input: operand }) {
        const input = DatabaseOperationInputV1Schema.parse(operand);
        expect(subscriptionId).toBeDefined();
        expect(input.subscriptionId, 'read invokes the already admitted mounted demand').toBe(subscriptionId);
        readInvocations.push(input.operation);
        // The Action runtime projects the private held-demand execution to its public result.
        const execution = await producer.invoke!(input, { signal: options.signal }) as DatabaseOperationExecution;
        return projectNativeJsonValueForTransport(execution.result);
      },
      setUnsavedChanges: async () => {},
    });
    const hostApi = fixture.context.hostApi;
    const host: PluginUiHostApi = {
      ...hostApi,
      async watchResource(...args) {
        const handle = await hostApi.watchResource(...args);
        subscriptionId = handle.subscriptionId;
        if (watch === 'snapshot') return { ...handle, initialSnapshot: await content() };
        return watch === 'digest' ? handle : { subscriptionId, dispose: handle.dispose };
      },
    };
    const targetKey = workbenchTargetKey(target);
    const instance = createWorkbenchInstance({ client: createHostWorkbenchClient(host, { pageLocation: false }),
      scope: { kind: 'catalog' }, selectedTarget: descriptor,
      location: { targetKey, relation: { schema: 'main', name: 'first' }, mode: 'data', sort: [], columns: ['id', 'label'], page: { rows: 40, offset: 0 }, fkTrail: [] },
      cataloguePageRows: 40, statementRanges: () => [], consoleStorage: () => ({ read: async () => null, write: async () => {} }) });
    return { fixture, instance };
  }));
  const instances = mounts.map(mount => mount.instance);
  try {
    const pages = instances.flatMap(instance => ['first', 'second'].map(name => instance.page({ ...instance.local.get('location'), relation: { schema: 'main', name } })));
    await Promise.all(pages.map(page => page.demand()));
    for (const page of pages) expect(page.get().data?.rows[0]?.cells[1]).toMatchObject({ value: 'before' });
    const baselineReads = watch === 'snapshot' ? 0 : mounts.length;
    expect(resourceReads).toBe(baselineReads);
    const before = [...readInvocations];
    const held = pages.map(page => page.get().data);
    for (const { producer } of producers) await producer.notify!({ target: { ...target, connectionId: 'unrelated' } });
    await Promise.all(pages.map(page => page.demand()));
    expect(readInvocations).toEqual(before);
    expect(pages.map(page => page.get().data)).toEqual(held);
    const write = await openDatabaseConnection({ databaseEngines: computerOwnerEngines, connectionString: pathToFileURL(path).toString(), access: 'write' });
    try {
      expect(await write.execute({ operation: 'statement.run', target, mode: 'write', executionMode: 'transaction',
        statements: [{ sql: "UPDATE first SET label='after';", parameters: [] }, { sql: "UPDATE second SET label='after';", parameters: [] }] }))
        .toMatchObject({ ok: true });
    } finally { await write.close(); }
    for (const { producer } of producers) await producer.notify!({ target, relation: { schema: 'main', name: 'first' } });
    await vi.waitFor(async () => {
      await Promise.all(pages.map(page => page.demand()));
      for (const index of [0, 2]) expect(pages[index]?.get().data?.rows[0]?.cells[1]).toMatchObject({ value: 'after' });
    });
    for (const index of [1, 3]) expect(pages[index]?.get().data).toBe(held[index]);
    expect(readInvocations.slice(before.length)).toEqual(['rows.read', 'rows.read']);
    for (const { producer } of producers) await producer.notify!({ target, relation: { schema: 'main', name: 'second' } });
    await vi.waitFor(async () => {
      await Promise.all(pages.map(page => page.demand()));
      for (const page of pages) expect(page.get().data?.rows[0]?.cells[1]).toMatchObject({ value: 'after' });
    });
    expect(resourceReads).toBe(baselineReads + 2 * mounts.length);
    const beforeGap = readInvocations.length;
    const gapSnapshots = pages.map(page => page.get().data);
    // The host delivers only the most recent level-triggered invalidation.
    deliverInvalidations = false;
    await Promise.all(producers.map(async ({ producer, options }, index) => {
      for (const name of ['first', 'second', 'first']) await producer.notify!({ target, relation: { schema: 'main', name } });
      const latest = String(await producer.read(options));
      mounts[index]!.fixture.invalidateResource(DATABASE_CONNECTION_RESOURCE_ID_V1, `sha256:${computeSha256HexDigest(latest)}`);
    }));
    await vi.waitFor(async () => {
      await Promise.all(pages.map(page => page.demand()));
      for (const [index, page] of pages.entries()) expect(page.get().data).not.toBe(gapSnapshots[index]);
    });
    expect(resourceReads).toBe(baselineReads + 3 * mounts.length);
    expect(readInvocations.slice(beforeGap).filter(operation => operation === 'rows.read')).toHaveLength(pages.length);
    expect(connections).toBe(2);
    expect(reads).toBeGreaterThan(0);
    instances.forEach(instance => instance.close());
    await vi.waitFor(() => expect(releases).toBe(2));
  } finally {
    instances.forEach(instance => instance.close());
    await Promise.all(mounts.map(mount => mount.fixture.dispose()));
    controllers.forEach(controller => controller.abort());
    await Promise.all(producers.map(({ producer }) => producer.dispose()));
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000); // Real SQLite worker startup, rather than an in-process database substitute.

it.each([false, true])('protects staged changes through the host unsaved owner with pageLocation=%s', async pageLocation => {
  const unsaved: boolean[] = [];
  // The mounted host is the external boundary; staging and its lifetime stay real.
  const fixture = await createHostFixture('unsaved-changes', { setUnsavedChanges() {} });
  const hostApi = fixture.context.hostApi;
  const host: PluginUiHostApi = {
    ...hostApi,
    async setUnsavedChanges(isDirty) {
      await hostApi.setUnsavedChanges(isDirty);
      unsaved.push(isDirty);
    },
  };
  const descriptor = createDatabaseDescriptorV1Fixture();
  const targetKey = workbenchTargetKey(descriptor.target);
  const relation = { schema: 'public', name: 'items' };
  const instance = createWorkbenchInstance({
    client: createHostWorkbenchClient(host, { pageLocation }),
    scope: { kind: 'worktree', accountId: 'account', installationId: 'installation', projectKey: 'project',
      workspace: { serverId: 'home', machineId: 'machine', workspaceId: 'workspace', rootPath: '/project' } },
    location: { targetKey, relation, mode: 'data', sort: [], columns: [], page: { rows: 40, offset: 0 }, fkTrail: [] },
    selectedTarget: descriptor, cataloguePageRows: 40, statementRanges: () => [],
    consoleStorage: () => ({ read: async () => null, write: async () => {} }),
  });
  try {
    const change = { targetKey, relation, rowKey: 'row', label: 'Row', change: {
      kind: 'delete' as const, key: [{ column: 'id', value: { type: 'integer' as const, value: '1' } }],
    } };
    instance.drafts.stage(instance.draftKey(change), change);
    await vi.waitFor(() => expect(unsaved).toEqual([true]));
    instance.drafts.discard();
    await vi.waitFor(() => expect(unsaved).toEqual([true, false]));
  } finally {
    instance.close();
    await fixture.dispose();
  }
});

it('sends the one-time URI only on Connect and keeps the selected demand through Console and exact Review', async () => {
  const target = { kind: 'connection', ownerAccountId: 'person', connectionId: mintOneTimeConnectionId() } as const;
  const descriptor = { ...createDatabaseDescriptorV1Fixture(), target };
  const credential = { connectionString: 'postgresql://u:CANARY@h/d', placement: descriptor.placement };
  const watched: unknown[] = [];
  const executed: unknown[] = [];
  let connected = false;
  const content = () => {
    const payload = JSON.stringify(connected
      ? { descriptor, ownWriteRevision: 0, relationRevisions: [] }
      : { oneTimeConnectionPending: true });
    return { digest: `sha256:${computeSha256HexDigest(payload)}`, contentType: 'application/json', bytes: new TextEncoder().encode(payload) };
  };
  const fixture = await createHostFixture('one-time-operand', {
    async readResource() { return content(); },
    async watchResource() { return { digest: content().digest }; },
    async setUnsavedChanges() {},
    async executeAction({ input: operand }) {
      const input = DatabaseOperationInputV1Schema.parse(operand);
      executed.push(input);
      if (input.operation === 'describe') {
        connected = true;
        fixture.invalidateResource(DATABASE_CONNECTION_RESOURCE_ID_V1, content().digest);
        return projectNativeJsonValueForTransport({ ok: true, operation: 'describe', descriptor });
      }
      return { ok: true, operation: 'schemas.list', schemas: [], completeness: { complete: true } };
    },
  });
  const hostApi = fixture.context.hostApi;
  const client = createHostWorkbenchClient({ ...hostApi, async watchResource(resource, listener, options) {
    watched.push(options?.input);
    const handle = await hostApi.watchResource(resource, listener, options);
    return { ...handle, initialSnapshot: content() };
  } }, { pageLocation: false });
  const signal = new AbortController().signal;
  const list = () => client.operation({ operation: 'schemas.list', target, page: { rows: 20 } }, signal);
  const targetKey = workbenchTargetKey(target);
  const relation = { schema: 'public', name: 'selected' };
  const instance = createWorkbenchInstance({ client, scope: { kind: 'catalog' }, selectedTarget: descriptor,
    location: { targetKey, relation, mode: 'data', sort: [], columns: ['id'], page: { rows: 20, offset: 0 }, fkTrail: [] },
    cataloguePageRows: 20, statementRanges: databaseStatementRangesV1, consoleStorage: () => ({ read: async () => null, write: async () => {} }) });
  try {
    await expect(client.connectOnce(target, () => credential, signal)).resolves.toEqual(descriptor);
    await expect(list()).resolves.toMatchObject({ ok: true });
    const subscriptionId = (executed[0] as { subscriptionId: string }).subscriptionId;
    const editor = instance.console(targetKey);
    await editor.setText('UPDATE selected SET flag = 1');
    editor.setMode('write');
    const write = await editor.run().controller.prepare({ signal });
    expect.soft(DatabaseOperationInputV1Schema.parse(write?.input)).toMatchObject({
      operation: 'statement.run', target, mode: 'write', subscriptionId,
    });
    const change = { targetKey, relation, rowKey: 'row', label: 'Selected row', change: { kind: 'delete' as const,
      key: [{ column: 'id', value: { type: 'integer' as const, value: '1' } }] } };
    instance.drafts.stage(instance.draftKey(change), change);
    const reviewed = instance.review([change]).input;
    const apply = await instance.apply(relation).controller.prepare({ signal });
    expect.soft(DatabaseOperationInputV1Schema.parse(apply?.input)).toMatchObject({
      operation: 'edits.apply', target, subscriptionId, changes: [change.change],
    });
    expect(reviewed).toStrictEqual(apply?.input);
    for (const payload of [write?.input, reviewed, apply?.input]) {
      expect(payload).not.toHaveProperty('oneTimeConnection');
      expect(JSON.stringify(payload)).not.toContain('CANARY');
    }
    client.releaseReadDemand?.(target);
    connected = false;
    await expect(list()).rejects.toMatchObject({ code: 'database_target_unavailable' });
    expect(watched).toEqual([{ operation: 'describe', target }, { operation: 'describe', target }]);
    expect(executed).toEqual([
      { operation: 'describe', target, subscriptionId: expect.any(String), oneTimeConnection: credential },
      { operation: 'schemas.list', target, page: { rows: 20 }, subscriptionId: (executed[0] as { subscriptionId: string }).subscriptionId },
    ]);
  } finally {
    instance.close();
    client.dispose();
    await fixture.dispose();
  }
});
