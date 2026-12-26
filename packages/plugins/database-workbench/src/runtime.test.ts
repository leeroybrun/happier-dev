import { projectSavedDatabaseQueryConnection } from './savedQueryMigrationArtifact.js';
import { createWorkbenchAccountCollectionFixture, resolveWorkbenchAccountCollectionFixture } from './accountCollections.testkit.js';
import { createDeferred } from '../../../../apps/cli/src/testkit/async/deferred.js';
import { reserveEphemeralPort } from '../../../../apps/cli/src/testkit/http/portUtils.js';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { Client } from 'pg';
import { definePlugin, PluginError, type JsonValue } from '@happier-dev/plugin-sdk';
import type { ActionsService } from '@happier-dev/plugin-sdk/actions';
import { openSqliteDatabaseSync } from '@happier-dev/plugin-sdk/fs';
import { createPluginTestkit, createTestResourceInvocationContext } from '@happier-dev/plugin-sdk/testing';
import { type PluginAccountCollectionDefinition } from '@happier-dev/plugin-sdk/collections';
import type { ResourcesService } from '@happier-dev/plugin-sdk/resources';
import type { StorageScopeService, StorageService, PluginAccountStorageScope } from '@happier-dev/plugin-sdk/storage';
import {
    DATABASE_ACCESS_READ_ACTION_ID_V1,
    DATABASE_ACCESS_SET_ACTION_ID_V1,
    DATABASE_DESCRIBE_ACTION_ID_V1,
    DATABASE_EDITS_APPLY_ACTION_ID_V1,
    DATABASE_RELATIONS_LIST_ACTION_ID_V1,
    DATABASE_STATEMENT_EXPLAIN_ACTION_ID_V1,
    DATABASE_STATEMENT_RUN_ACTION_ID_V1,
    DATABASE_STATS_ENABLE_ACTION_ID_V1,
    DATABASE_STATS_READ_ACTION_ID_V1,
    DATABASE_TARGETS_CONNECT_ACTION_ID_V1,
    DATABASE_TARGETS_FORGET_ACTION_ID_V1,
    DATABASE_TARGETS_LIST_ACTION_ID_V1,
} from '@happier-dev/database-protocol';
import {
    DatabaseDescriptorV1Schema,
    type DatabaseDescriptorV1,
    type DatabaseConnectionTargetV1,
} from '@happier-dev/plugin-sdk/database';
import { fitDatabaseOperationResult } from '@happier-dev/databases';
import { databaseActionLocalIdV1 } from '@happier-dev/database-protocol';
import { createDatabaseActions } from './actions.js';
import { openDatabaseConnection } from './connection.js';
import { createDatabaseConnectionResourceRuntime, DATABASE_CONNECTION_RESOURCE_ID_V1 } from './resources.js';
import { createDatabaseRuntime } from './runtime.js';
import { createNativeFindingFixture } from './insights/nativeFixture.testkit.js';
import { plugin as databasePlugin } from './manifest.js';
import { databaseConnectionId, databaseConnections } from './databaseConnections.js';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import {
    DATABASE_CONNECTION_SAVE_FOR_TEAM_ACTION_LOCAL_ID_V1, DATABASE_CONNECTION_SHARED_SECRET_ID,
    DATABASE_CONNECTION_SHARED_SECRET_PURPOSE,
} from './actionIdsDatabaseConnections.js';
import { resolveSavedDatabaseQueryStatementForRequester, savedDatabaseQueries } from './savedQueries.js';
import { createMemoryDaemonStorageFixture } from './daemonStorage.testkit.js';
import { databaseAccountStorageAccess } from './storageAccess.js';
import { computerOwnerEngines } from './computerFiles.testkit.js';

const target: DatabaseConnectionTargetV1 = { kind: 'connection', ownerAccountId: 'alice', connectionId: 'selected' };
const workspace = { serverId: 'server', machineId: 'machine', workspaceId: 'workspace', rootPath: '/project' } as const;
const descriptor: DatabaseDescriptorV1 = { target, label: 'Selected', engine: 'sqlite', origin: { label: 'Manual' }, capabilities: [],
    placement: { serverId: 'server', accountId: 'alice', machineId: 'machine', installationId: 'installation' } };
const directories: string[] = [];
afterEach(async () => { await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))); });
const runId = databaseActionLocalIdV1(DATABASE_STATEMENT_RUN_ACTION_ID_V1);

describe('semantic database Action runtime', () => {
    it('runs a Draft exact revision with parameters and completeness through the existing statement Action', async () => {
        const native = await createNativeFindingFixture();
        async function openFixtureConnection() {
            const { descriptor, connection } = await native.resolve();
            return { descriptor, connection: { ...connection, async execute(operation: Parameters<typeof connection.execute>[0]) {
                return fitDatabaseOperationResult(operation, await connection.execute(operation));
            } } };
        }
        const savedQuery = { ownerAccountId: 'alice', rowId: 'first-query:1', revision: 1 };
        const connectionRef = { ownerAccountId: 'bob', connectionId: 'test-connection' };
        const { collection } = createWorkbenchAccountCollectionFixture({
            definition: savedDatabaseQueries, pluginId: databasePlugin.manifest.id,
        });
        await collection.put({ rowId: savedQuery.rowId, ...projectSavedDatabaseQueryConnection({ connectionRef }), events: [],
            body: { ...savedQuery, connectionRef, sql: 'SELECT ? AS answer UNION ALL SELECT 99',
                label: 'First query', queryId: 'first-query', parameters: [{ name: 'answer' }], visibility: 'private' },
        }, { expectedRevision: 'absent' });
        const rangedQuery = { ...savedQuery, rowId: 'range-query:1' };
        await collection.put({ rowId: rangedQuery.rowId, ...projectSavedDatabaseQueryConnection({ connectionRef }), events: [], body: {
            ...rangedQuery, connectionRef, sql: 'SELECT ? AS end_at, ? AS status, ? AS start_at',
            label: 'Range query', queryId: 'range-query', visibility: 'private',
            parameters: [
                { name: 'to', defaultValue: { type: 'integer', value: '0' } },
                { name: 'status', defaultValue: { type: 'text', value: 'all' } },
                { name: 'from', defaultValue: { type: 'temporal', nativeType: 'timestamp', value: '2026-01-01T00:00:00.000Z' } },
            ],
        } }, { expectedRevision: 'absent' });
        const reads: string[] = [];
        const countingCollection = { ...collection, async get(...args: Parameters<typeof collection.get>) {
            reads.push(args[0]);
            return collection.get(...args);
        } };
        const observed: unknown[] = [];
        const savedTarget = { kind: 'connection' as const, ...connectionRef };
        let heldOpens = 0;
        const demand = createDatabaseConnectionResourceRuntime({ async resolve() {
            heldOpens++;
            const opened = await openFixtureConnection();
            return { ...opened, descriptor: { ...opened.descriptor, target: savedTarget } };
        } });
        const heldContext = createTestResourceInvocationContext({ databaseEngines: computerOwnerEngines, requesterAccount: { accountId: 'alice' },
            secrets: { async readSavedSecret() { throw new Error('The SQLite fixture already holds the connection address'); } },
            context: { kind: 'surface', mountInstanceKey: 'saved-query', launchInput: { operation: 'describe', target: savedTarget } } });
        const producer = await demand.createProducer!(heldContext);
        const resources: ResourcesService = { ...heldContext.resources, async invokeDemand(input, options) {
            expect(input.subscriptionId).toBe('saved-pane');
            expect(input.resourceId).toBe(DATABASE_CONNECTION_RESOURCE_ID_V1);
            return producer.invoke!(input.input, { signal: options?.signal ?? heldContext.signal });
        } };
        let directOpens = 0;
        const runtime = createDatabaseRuntime({
            async admit({ input, context }) {
                expect(input.target).toEqual(savedTarget);
                expect(context.requesterAccount?.accountId).toBe('alice');
                return undefined;
            },
            async resolveSavedStatement(operand, context) {
                observed.push(context.requesterAccount?.accountId);
                return resolveSavedDatabaseQueryStatementForRequester(operand, context);
            },
            async resolve({ input, context, access }) {
                directOpens++;
                observed.push({ target: input.target, requester: context.requesterAccount?.accountId, access });
                return openFixtureConnection();
            },
        });
        const account: PluginAccountStorageScope = {
            get kv(): never { throw new Error('Statement execution requires the saved-query Collection'); },
            collection(declared) {
                return resolveWorkbenchAccountCollectionFixture(declared, savedDatabaseQueries, countingCollection);
            },
        };
        const plugin = definePlugin({ id: databasePlugin.manifest.id, version: '0.0.0', hostAccess: databaseAccountStorageAccess,
            accountCollections: { [savedDatabaseQueries.id]: savedDatabaseQueries }, actions: createDatabaseActions({ ...runtime, useAccountStorage: true }) });
        const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin,
            services: { databaseEngines: computerOwnerEngines, resources, storage: { ...createMemoryDaemonStorageFixture().storage, account } } });
        const invocation = { requesterAccount: { accountId: 'alice' }, authority: 'present_user' as const };
        const input = { operation: 'statement.run', mode: 'read', savedQuery,
            parameters: [{ type: 'integer', value: '42' }], demand: { rows: 1 } } as const;
        try {
            await expect(kit.invokeAction(runId, input, invocation)).resolves.toMatchObject({
                ok: true, operation: 'statement.run', provenance: { savedQuery, status: 'draft' },
                results: [{ rows: [{ cells: [{ type: 'integer', value: '42' }] }], completeness: { complete: false } }],
            });
            expect(observed).toEqual(['alice', { target: { kind: 'connection', ...connectionRef }, requester: 'alice', access: 'read' }]);
            await expect(kit.invokeAction(runId, { ...input, statement: { sql: 'SELECT 17', parameters: [] } }, invocation))
                .rejects.toMatchObject({ code: 'plugin_action_input_schema_invalid' });
            expect(observed).toHaveLength(2);
            const from = Date.UTC(2026, 0, 1);
            const to = Date.UTC(2026, 0, 2);
            await expect(kit.invokeAction(runId, { ...input, savedQuery: rangedQuery, parameters: [], range: { from, to } }, invocation))
                .resolves.toMatchObject({ ok: true, provenance: { savedQuery: rangedQuery, status: 'draft' },
                    results: [{ rows: [{ cells: [
                        { type: 'integer', value: String(to) },
                        { type: 'text', value: 'all' },
                        { type: 'text', value: new Date(from).toISOString() },
                    ] }] }] });
            expect(reads).toEqual([savedQuery.rowId, rangedQuery.rowId]);
            await expect(kit.invokeAction(runId, { ...input, range: { from, to } }, invocation))
                .rejects.toMatchObject({ code: 'range_parameters_not_declared' });
            expect(reads).toEqual([savedQuery.rowId, rangedQuery.rowId, savedQuery.rowId]);
            expect(observed).toHaveLength(5); // The last read refused before connection admission.
            await producer.read(heldContext);
            const before = directOpens;
            await expect(kit.invokeAction(runId, { ...input, subscriptionId: 'saved-pane' }, invocation)).resolves.toMatchObject({
                ok: true, provenance: { savedQuery, status: 'draft' },
                results: [{ rows: [{ cells: [{ type: 'integer', value: '42' }] }], completeness: { complete: false } }],
            });
            expect({ repeatedDirectOpens: directOpens - before, heldOpens }).toEqual({ repeatedDirectOpens: 0, heldOpens: 1 });
        } finally { await kit.dispose(); await producer.dispose(); await native.dispose(); }
    });
    it('publishes the selected statistics demand only after standalone enablement commits', async () => {
        const postgres = { ...descriptor, engine: 'postgresql' as const };
        const context = createTestResourceInvocationContext({ databaseEngines: computerOwnerEngines,
            context: { kind: 'surface', mountInstanceKey: 'mounted-statistics', launchInput: { operation: 'describe', target } },
            requesterAccount: { accountId: 'alice' }, secrets: { async readSavedSecret() { return 'unused'; } },
        });
        let enableStatus: 'restart_required' | 'enabled' = 'restart_required';
        const connection = { async execute() {
            return { ok: true as const, operation: 'stats.enable' as const, status: enableStatus };
        }, async close() {} };
        const resolve = async () => ({ descriptor: postgres, connection });
        const demand = await createDatabaseConnectionResourceRuntime({ resolve }).createProducer!(context);
        const invalidated = vi.fn();
        const observation = await demand.observe(invalidated, context);
        const resources: ResourcesService = { ...context.resources,
            async notifyDemands(input) { await demand.notify!(input.input); },
        };
        const runtime = createDatabaseRuntime({ async admit() { throw new Error('No held demand'); }, resolve });
        const plugin = definePlugin({ id: 'happier.database', version: '0.0.0', displayName: 'Database', actions: createDatabaseActions(runtime) });
        const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: { databaseEngines: computerOwnerEngines, resources } });
        const enable = databaseActionLocalIdV1(DATABASE_STATS_ENABLE_ACTION_ID_V1);
        const input = { operation: 'stats.enable', target } satisfies JsonValue;
        try {
            await expect(kit.invokeAction(enable, input)).resolves.toMatchObject({ ok: true, status: 'restart_required' });
            expect(invalidated).not.toHaveBeenCalled();
            enableStatus = 'enabled';
            await expect(kit.invokeAction(enable, input)).resolves.toMatchObject({ ok: true, status: 'enabled' });
            expect(invalidated).toHaveBeenCalledOnce();
            expect(JSON.parse(String(await demand.read(context)))).toMatchObject({
                ownWriteRevision: 0, relationRevisions: [], statisticsRevision: 1,
            });
        } finally {
            await observation.dispose();
            await demand.dispose();
            await kit.dispose();
        }
    });

    it('settles finding delivery within the Action lifetime and preserves stats when delivery fails', async () => {
        const native = await createNativeFindingFixture();
        const entered = createDeferred<void>();
        const catalog = createDeferred<never>();
        const invocation = new AbortController();
        const warnings: unknown[] = [];
        const unavailable = async (): Promise<never> => { throw new Error('Unexpected Action service operation'); };
        const actions: ActionsService = {
            async execute() { entered.resolve(); return catalog.promise; },
            observe: unavailable, observeAdmittedTargetedOperation: unavailable,
            executeAdmittedTargetedOperation: unavailable, executeWithExecutionOrigin: unavailable,
            executeAdmittedTargetedOperationWithExecutionOrigin: unavailable,
        };
        const runtime = createDatabaseRuntime({ async admit() { throw new Error('No held demand'); }, resolve: native.resolve });
        const plugin = definePlugin({ id: 'happier.database', version: '0.0.0', displayName: 'Database', actions: createDatabaseActions(runtime) });
        const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: { databaseEngines: computerOwnerEngines, actions,
            logger: { debug() {}, info() {}, error() {}, diagnostic() {}, warn(_message, fields) { warnings.push(fields); } },
        } });
        const action = kit.invokeAction(databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1), { operation: 'stats.read', target,
            request: { kind: 'stats.read', group: 'tables', selection: { schema: 'main', page: { rows: 20 } } } },
        { requesterAccount: { accountId: 'alice' }, chosenMachine: { machineId: 'machine', installationId: 'installation' },
            agentCaller: false, authority: 'present_user', signal: invocation.signal }).finally(() => invocation.abort());
        const failDelivery = () => catalog.reject(new PluginError({ code: 'plugin_service_unavailable' }));
        try {
            await entered.promise;
            expect(await Promise.race([action, new Promise(resolve => setImmediate(() => resolve('pending')))]))
                .toBe('pending');
            expect(invocation.signal.aborted).toBe(false);
            failDelivery();
            expect(await action).toMatchObject({ ok: true, operation: 'stats.read', observation: { status: 'available' } });
            expect(warnings).toEqual([{ code: 'plugin_service_unavailable' }]);
        } finally { failDelivery(); await action.catch(() => {}); await kit.dispose(); await native.dispose(); }
    });
    it('connects privately using a Saved Secret ref and removes only the connection', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'dbw-private-connection-')); directories.push(directory);
        const path = join(directory, 'connection.sqlite');
        openSqliteDatabaseSync(path).close();
        const secretRef = 'private-connection-secret';
        const privateValue = pathToFileURL(path).toString();
        const refusedRef = 'unreachable-connection-secret';
        const refusedPort = await reserveEphemeralPort();
        const savedSecrets = new Map([[secretRef, privateValue], [refusedRef, `postgresql://fixture@127.0.0.1:${refusedPort}/billing`]]);
        const { collection } = createWorkbenchAccountCollectionFixture({
            definition: databaseConnections, pluginId: databasePlugin.manifest.id,
        });
        const heldCollectionRead = createDeferred<void>();
        const collectionReadStarted = createDeferred<void>();
        let secretReads = 0;
        const get = collection.get.bind(collection);
        const parallelReads = { ...collection, async get(...args: Parameters<typeof get>) {
            if (args[0] === databaseConnectionId({ kind: 'worktree', accountId: 'alice', installationId: 'installation',
                projectKey: 'project', workspace }, secretRef)) {
                collectionReadStarted.resolve();
                await heldCollectionRead.promise;
            }
            return get(...args);
        } };
        const storage: StorageService = {
            ...createMemoryDaemonStorageFixture().storage,
            account: {
                get kv(): never { throw new Error('Private connections must be stored in a Collection'); },
                collection(declared) {
                    return resolveWorkbenchAccountCollectionFixture(declared, databaseConnections, parallelReads);
                },
            },
        };
        const unexpected = async (): Promise<never> => { throw new Error('Removing a connection cannot administer its Saved Secret'); };
        const kit = await createPluginTestkit({ manifest: databasePlugin.manifest, module: databasePlugin, services: { databaseEngines: computerOwnerEngines,
            storage, secrets: {
                async readSavedSecret(ref) {
                    if (ref === secretRef) secretReads++;
                    const value = savedSecrets.get(ref);
                    if (value === undefined) throw new Error('Unknown Saved Secret');
                    return value;
                },
                saveShared: unexpected, status: unexpected, get: unexpected, set: unexpected, delete: unexpected,
            },
        } });
        const invocation = { requesterAccount: { accountId: 'alice' }, chosenMachine: { machineId: 'machine', installationId: 'installation' },
            agentCaller: false, authority: 'present_user' as const };
        const scope = { kind: 'worktree', accountId: 'alice', installationId: 'installation', projectKey: 'project', workspace } as const;
        const connect = databaseActionLocalIdV1(DATABASE_TARGETS_CONNECT_ACTION_ID_V1);
        const remove = databaseActionLocalIdV1(DATABASE_TARGETS_FORGET_ACTION_ID_V1);
        try {
            await expect.soft(kit.invokeAction(connect, {
                scope, savedSecretRef: refusedRef, label: 'Unreachable database',
            }, invocation)).rejects.toMatchObject({
                code: 'database_target_unavailable',
                message: expect.stringContaining('running and reachable'),
            });
            await expect.soft(collection.get(databaseConnectionId(scope, refusedRef))).resolves.toBeNull();

            const connecting = kit.invokeAction(connect, {
                scope, savedSecretRef: secretRef, label: 'Private database',
            }, invocation);
            await Promise.race([collectionReadStarted.promise, connecting]);
            const secretReadsWhileCollectionWasHeld = secretReads;
            heldCollectionRead.resolve();
            const descriptor = DatabaseDescriptorV1Schema.parse(await connecting);
            expect(secretReadsWhileCollectionWasHeld).toBe(1);
            expect(descriptor.target).toMatchObject({ kind: 'connection', ownerAccountId: 'alice' });
            if (descriptor.target.kind !== 'connection') throw new Error('Expected the new connection address');
            const rowId = descriptor.target.connectionId;
            const row = await collection.get(rowId);
            expect(row?.value).toMatchObject({ label: 'Private database', savedSecretRef: secretRef, projectKey: 'project' });
            expect(JSON.stringify(row)).not.toContain(privateValue);
            await expect(kit.invokeAction(remove, { target: descriptor.target }, invocation)).resolves.toMatchObject({ ok: true });
            await expect(collection.get(rowId)).resolves.toBeNull();
            expect(savedSecrets.has(secretRef)).toBe(true);
        } finally {
            heldCollectionRead.resolve();
            await kit.dispose();
        }
    });
    it('shares the saved secret through its owner only after an explicit Team promotion', async () => {
        const accountId = 'alice';
        const connectionId = 'test-connection';
        const teamId = 'analytics';
        const privateRef = 'personal-secret';
        const sharedRef = formatSharedSavedSecretRefV1('team-credential');
        const privateValue = 'postgresql://workbench:synthetic-secret@example.invalid/analytics';
        const { collection } = createWorkbenchAccountCollectionFixture({ definition: databaseConnections, pluginId: databasePlugin.manifest.id });
        const grant = vi.fn<typeof collection.sharing.setGrant>(async () => ({ changed: true }));
        const boundary = { ...collection, sharing: { ...collection.sharing, setGrant: grant,
            listGrants: async () => ({ grants: [] }) as never } };
        const account: PluginAccountStorageScope = {
            get kv(): never { throw new Error('Promotion requires the connection Collection'); },
            collection(declared) {
                return resolveWorkbenchAccountCollectionFixture(declared, databaseConnections, boundary);
            },
        };
        await collection.put({ connectionId, ownerAccountId: accountId, label: 'Analytics', engine: 'postgresql',
            placement: 'machine', savedSecretRef: privateRef, agentAccess: 'read',
        }, { expectedRevision: 'absent' });
        const original = await collection.get(connectionId);
        const unexpected = async (): Promise<never> => { throw new Error('Unexpected Saved Secret operation'); };
        const kit = await createPluginTestkit({ manifest: databasePlugin.manifest, module: databasePlugin,
            services: { databaseEngines: computerOwnerEngines, storage: { ...createMemoryDaemonStorageFixture().storage, account }, secrets: {
                async readSavedSecret(ref) { expect(ref).toBe(privateRef); return privateValue; },
                async saveShared(id, request) {
                    expect(id).toBe(DATABASE_CONNECTION_SHARED_SECRET_ID);
                    expect(new TextDecoder().decode(request.bytes) === privateValue).toBe(true);
                    expect(request.audience).toEqual({ teamGrants: [teamId] });
                    return { ref: sharedRef, resourceRevision: 1 };
                },
                status: unexpected, get: unexpected, set: unexpected, delete: unexpected,
            } },
        });
        const input = {
            target: { ownerAccountId: accountId, connectionId }, id: DATABASE_CONNECTION_SHARED_SECRET_ID,
            purpose: DATABASE_CONNECTION_SHARED_SECRET_PURPOSE, audience: { teamGrants: [teamId] },
        };
        try {
            expect(JSON.stringify({ original, input })).not.toContain(privateValue);
            expect(grant).not.toHaveBeenCalled();
            const result = await kit.invokeAction(DATABASE_CONNECTION_SAVE_FOR_TEAM_ACTION_LOCAL_ID_V1, input, {
                requesterAccount: { accountId }, authority: 'present_user', agentCaller: false,
            });
            expect(result).toEqual({ ok: true });
            const updated = await collection.get(connectionId);
            expect(updated?.value.savedSecretRef).toBe(sharedRef);
            expect(grant).toHaveBeenCalledExactlyOnceWith(connectionId, {
                principal: { kind: 'team', teamId }, accessLevel: 'view', expectedRevision: updated?.revision,
            }, expect.anything());
            // While a Team reads through its own login, handing over the owner's too would add nothing the Team is told about.
            const reading = await collection.put({ ...original!.value, teamReadSecretRef: 'team-read-login' }, { expectedRevision: updated!.revision });
            await expect(kit.invokeAction(DATABASE_CONNECTION_SAVE_FOR_TEAM_ACTION_LOCAL_ID_V1, input, {
                requesterAccount: { accountId }, authority: 'present_user', agentCaller: false,
            })).rejects.toMatchObject({ code: 'database_connection_already_shared' });
            expect((await collection.get(connectionId))?.revision).toBe(reading.revision);
        } finally { await kit.dispose(); }
    });

    it('activates the actual manifest through public Connect, held reads, committed writes and Forget', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'dbw-manifest-')); directories.push(directory);
        const path = join(directory, 'selected.sqlite');
        const database = openSqliteDatabaseSync(path);
        database.exec("CREATE TABLE selected(label TEXT); INSERT INTO selected VALUES('before')"); database.close();
        const kv = openSqliteDatabaseSync(join(directory, 'daemon.sqlite'));
        kv.exec('CREATE TABLE kv(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
        let storageReads = 0;
        // This is the persistent daemon KV boundary; the plugin's association and access owners remain real.
        function readStoredValue<T extends JsonValue>(key: string): T | null {
            const row = kv.prepare('SELECT value FROM kv WHERE key=?').get(key);
            if (!row) return null;
            if (typeof row !== 'object' || !('value' in row) || typeof row.value !== 'string') {
                throw new Error('Expected the SQLite KV fixture TEXT value');
            }
            return JSON.parse(row.value);
        }
        const scopeStorage: StorageScopeService = {
            async get<T extends JsonValue = JsonValue>(key: string) {
                storageReads++;
                return readStoredValue<T>(key);
            },
            async set(key, value) { kv.prepare('INSERT INTO kv VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value)); },
            async delete(key) { kv.prepare('DELETE FROM kv WHERE key=?').run(key); },
            async list(options) {
                storageReads++;
                const prefix = options?.prefix ?? '';
                // The fixture's declared TEXT column narrows the unknown SQLite boundary result.
                const rows = kv.prepare('SELECT key FROM kv WHERE substr(key,1,length(?))=? ORDER BY key').all(prefix, prefix) as Array<{ key: string }>;
                return { items: rows.map(row => ({ key: String(row.key) })) };
            },
            consistency() { return { kind: 'authoritativeSerializable' }; },
            async transaction(operation) {
                kv.exec('BEGIN');
                try { const value = await operation(scopeStorage); kv.exec('COMMIT'); return value; }
                catch (error) { kv.exec('ROLLBACK'); throw error; }
            },
        };
        const unavailable = async (): Promise<never> => { throw new Error('This host boundary operation is not used'); };
        const daemonStorage: StorageService['daemon'] = {
            ...scopeStorage,
            async getMany<T extends JsonValue = JsonValue>(keys: readonly string[]) {
                storageReads++;
                return keys.map(key => readStoredValue<T>(key));
            },
            database: unavailable,
        };
        const { collection, control } = createWorkbenchAccountCollectionFixture({ definition: databaseConnections, pluginId: databasePlugin.manifest.id });
        const query = vi.fn(collection.query);
        const account: PluginAccountStorageScope = {
            get kv(): never { throw new Error('Connection storage must use the indexed Collection'); },
            collection<TDefinition extends PluginAccountCollectionDefinition>(declaration: TDefinition) {
                return resolveWorkbenchAccountCollectionFixture(declaration, databaseConnections, { ...collection, query, sharing: { ...collection.sharing,
                    async get() { throw new PluginError({ code: 'collection_content_unavailable' }); },
                } });
            },
        };
        const storage: StorageService = { account, daemon: daemonStorage, ephemeral: scopeStorage, daemonSession: scopeStorage };
        let acquisitions = 0;
        const missingPath = join(directory, 'missing.sqlite');
        const invalidPath = join(directory, 'invalid.sqlite');
        await writeFile(invalidPath, 'This file is not a SQLite database.');
        const secrets = { async readSavedSecret(ref: string) {
            acquisitions++;
            return pathToFileURL(ref === 'missing' ? missingPath : ref === 'invalid' ? invalidPath : path).toString();
        },
            saveShared: unavailable, status: unavailable, get: unavailable, set: unavailable, delete: unavailable };
        const invocation = { requesterAccount: { accountId: 'alice' }, chosenMachine: { machineId: 'machine', installationId: 'installation' },
            agentCaller: false, authority: 'present_user' as const };
        const resourceContext = createTestResourceInvocationContext();
        let producer: Awaited<ReturnType<NonNullable<import('@happier-dev/plugin-sdk/resources').PluginDynamicResourceRuntime['createProducer']>>> | undefined;
        const resources: ResourcesService = { ...resourceContext.resources,
            async invokeDemand(input, options) { return await producer!.invoke!(input.input, { signal: options?.signal ?? resourceContext.signal }); },
            async notifyDemands(input) { await producer!.notify!(input.input); },
        };
        const writeAudit: unknown[] = [];
        const logger = { debug() {}, warn() {}, error() {}, diagnostic() {}, info(message: string, fields?: unknown) {
            if (message === 'Database write committed') writeAudit.push(fields);
        } };
        const kit = await createPluginTestkit({ manifest: databasePlugin.manifest, module: databasePlugin, services: { databaseEngines: computerOwnerEngines, storage, secrets, resources, logger } });
        try {
            expect({ storageReads, acquisitions }).toEqual({ storageReads: 0, acquisitions: 0 });
            const scope = { kind: 'worktree', accountId: 'alice', installationId: 'installation', projectKey: 'project', workspace } as const;
            const catalog = { kind: 'catalog', projectKey: scope.projectKey } as const;
            const connected = DatabaseDescriptorV1Schema.parse(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_TARGETS_CONNECT_ACTION_ID_V1),
                { scope, savedSecretRef: 'selected', label: 'Selected' }, invocation));
            const connection = connected.target;
            expect(connected).toMatchObject({ engine: 'sqlite', target: { kind: 'connection', ownerAccountId: 'alice' }, access: { canRead: true, canWrite: true } });
            expect(JSON.stringify(connected)).not.toContain(pathToFileURL(path).toString());
            await expect(kit.invokeAction(databaseActionLocalIdV1(DATABASE_TARGETS_CONNECT_ACTION_ID_V1),
                { scope, savedSecretRef: 'missing', label: 'Missing SQLite file' }, invocation)).rejects.toMatchObject({
                code: 'database_target_unavailable',
                data: { failureCause: { phase: 'database.connection.open', nativeErrorCode: 'ENOENT' } },
            });
            expect(existsSync(missingPath)).toBe(false);
            const invalid = await kit.invokeAction(databaseActionLocalIdV1(DATABASE_TARGETS_CONNECT_ACTION_ID_V1),
                { scope, savedSecretRef: 'invalid', label: 'Invalid SQLite file' }, invocation).catch((error: unknown) => error);
            expect(invalid).toMatchObject({
                code: 'database_engine_error',
                data: { failureCause: { phase: 'database.connection.open', nativeErrorCode: '26' } },
            });
            expect(JSON.stringify(invalid)).not.toContain(invalidPath);
            const beforeList = acquisitions;
            const beforeRowReads = control.getCallCount();
            expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1), { scope: catalog }, invocation))
                .toMatchObject({ targets: [connected] });
            expect(query).toHaveBeenCalledTimes(1);
            expect(control.getCallCount()).toBe(beforeRowReads);
            expect(acquisitions).toBe(beforeList);
            await expect(kit.invokeAction(databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1), { operation: 'describe', target: connection },
                { ...invocation, requesterAccount: { accountId: 'visitor' } })).rejects.toMatchObject({ code: 'collection_content_unavailable' });
            const agentReadOnly = { canRead: true, canWrite: false, reason: 'database_agent_access_read_only' };
            expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1), { operation: 'describe', target: connection },
                { ...invocation, authority: 'account_automation' })).toMatchObject({ ok: true, descriptor: { access: agentReadOnly } });
            expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1), { operation: 'describe', target: connection },
                { ...invocation, agentCaller: true, sessionId: 'database-session' })).toMatchObject({ ok: true, descriptor: { access: agentReadOnly } });
            const readAccessId = databaseActionLocalIdV1(DATABASE_ACCESS_READ_ACTION_ID_V1);
            const setAccessId = databaseActionLocalIdV1(DATABASE_ACCESS_SET_ACTION_ID_V1);
            expect(await kit.invokeAction(readAccessId, { target: connection }, { ...invocation, agentCaller: true, sessionId: 'database-session' }))
                .toEqual({ setBy: 'machine', agentAccess: 'read', access: agentReadOnly });
            const beforeAccessSet = acquisitions;
            expect(await kit.invokeAction(setAccessId, { target: connection, agentAccess: 'read' }, invocation)).toEqual({ ok: true, agentAccess: 'read' });
            expect(acquisitions).toBe(beforeAccessSet);
            await expect(kit.invokeAction(databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1), { operation: 'describe', target: connection },
                { ...invocation, authority: undefined })).rejects.toMatchObject({ code: 'database_target_unavailable' });
            const demand = kit.registration('resources', DATABASE_CONNECTION_RESOURCE_ID_V1)!;
            producer = await demand.createProducer!(createTestResourceInvocationContext({ databaseEngines: computerOwnerEngines, ...invocation, accountStorage: account, daemonStorage, secrets,
                context: { kind: 'surface', mountInstanceKey: 'pane', launchInput: { operation: 'describe', target: connection } } }));
            let publications = 0;
            const observation = await producer.observe(() => { publications++; }, resourceContext);
            try {
                const read = { operation: 'statement.run', target: connection, subscriptionId: 'pane', mode: 'read', statement: { sql: 'SELECT label FROM selected', parameters: [] } } satisfies JsonValue;
                const heldAcquisitions = acquisitions;
                const describe = { operation: 'describe', target: connection, subscriptionId: 'pane' };
                expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1), describe, invocation))
                    .toMatchObject({ ok: true, descriptor: { access: { canRead: true, canWrite: true } } });
                expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1), describe,
                    { ...invocation, agentCaller: true, sessionId: 'database-session' }))
                    .toMatchObject({ ok: true, descriptor: { access: agentReadOnly } });
                const beforeHeldReads = control.getCallCount();
                expect(await kit.invokeAction(runId, read, invocation)).toMatchObject({ ok: true, results: [{ rows: [{ cells: [{ value: 'before' }] }] }] });
                expect(await kit.invokeAction(runId, read, invocation)).toMatchObject({ ok: true });
                expect(control.getCallCount()).toBe(beforeHeldReads);
                await expect(kit.invokeAction(runId, read, { ...invocation, requesterAccount: { accountId: 'visitor' } }))
                    .rejects.toMatchObject({ code: 'collection_content_unavailable' });
                expect(acquisitions).toBe(heldAcquisitions);
                expect(await kit.invokeAction(runId, { operation: 'statement.run', target: connection, mode: 'write', executionMode: 'transaction',
                    statements: [{ sql: "UPDATE selected SET label='committed' WHERE label=? /* audit-private-comment */",
                        parameters: [{ type: 'text', value: 'before' }] }] }, invocation)).toMatchObject({ ok: true });
                expect(writeAudit).toEqual([{ operation: 'statement.run', target: connection, requesterAccountId: 'alice',
                    statements: [{ shape: 'update selected set label = ? where label = ?', affectedRows: '1' }] }]);
                expect(publications).toBe(1);
                expect(await kit.invokeAction(runId, read, invocation)).toMatchObject({ ok: true, results: [{ rows: [{ cells: [{ value: 'committed' }] }] }] });
                // G1: the agent reads through the held demand at Read; then the owner sets None.
                expect(await kit.invokeAction(runId, read, { ...invocation, agentCaller: true, sessionId: 'database-session' })).toMatchObject({ ok: true });
                expect(await kit.invokeAction(setAccessId, { target: connection, agentAccess: 'none' }, invocation)).toEqual({ ok: true, agentAccess: 'none' });
                // Each request is admitted for its own requester; the held connection never carries a person's access to an agent.
                await expect(kit.invokeAction(runId, read, { ...invocation, agentCaller: true, sessionId: 'database-session' }))
                    .rejects.toMatchObject({ code: 'database_agent_access_none' });
                await expect(kit.invokeAction(runId, read, { ...invocation, authority: 'account_automation' }))
                    .rejects.toMatchObject({ code: 'database_agent_access_none' });
                const heldPerson = acquisitions;
                expect(await kit.invokeAction(runId, read, invocation)).toMatchObject({ ok: true });
                expect(acquisitions).toBe(heldPerson);
                expect(await kit.invokeAction(readAccessId, { target: connection }, invocation))
                    .toEqual({ setBy: 'machine', agentAccess: 'none', access: { canRead: true, canWrite: true } });
            } finally { await observation.dispose(); await producer.dispose(); producer = undefined; }
            expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_TARGETS_FORGET_ACTION_ID_V1), { target: connection }, invocation)).toEqual({ ok: true });
            expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1), { scope: catalog }, invocation)).toMatchObject({ targets: [] });
            await expect(kit.invokeAction(databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1), { operation: 'describe', target: connection }, invocation))
                .rejects.toMatchObject({ code: 'database_target_unavailable' });
        } finally { await producer?.dispose(); await kit.dispose(); kv.close(); }
    });

    it('returns the typed connection failure for a selected worktree dotenv database', async () => {
        const refusedPort = await reserveEphemeralPort();
        const kit = await createPluginTestkit({ manifest: databasePlugin.manifest, module: databasePlugin, services: { databaseEngines: computerOwnerEngines,
            storage: createMemoryDaemonStorageFixture().storage,
            worktreeEnvironment: {
                async readDotenv() { return `postgresql://fixture@127.0.0.1:${refusedPort}/billing`; },
                async listDotenv() { return undefined; },
            },
        } });
        const target = { kind: 'worktree', accountId: 'alice', installationId: 'installation',
            projectKey: 'project', workspace, source: { kind: 'env_file', path: '.env', variable: 'DATABASE_URL' } } as const;
        const invocation = { requesterAccount: { accountId: 'alice' }, chosenMachine: { machineId: 'machine', installationId: 'installation' },
            agentCaller: false, authority: 'present_user' as const };
        try {
            await expect(kit.invokeAction(databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1),
                { operation: 'describe', target }, invocation)).rejects.toMatchObject({
                code: 'database_target_unavailable',
                message: expect.stringContaining('running and reachable'),
                data: { failureCause: { phase: 'database.connection.open', nativeErrorCode: 'ECONNREFUSED' } },
            });
        } finally { await kit.dispose(); }
    });

    it('publishes a changed Worktree access level only to its open database demand', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'dbw-worktree-access-'));
        directories.push(directory);
        const path = join(directory, 'selected.sqlite');
        openSqliteDatabaseSync(path).close();
        const selected = { kind: 'worktree', accountId: 'alice', installationId: 'installation',
            projectKey: 'project', workspace, source: { kind: 'sqlite_file', path: 'selected.sqlite' } } as const;
        const sibling = { ...selected, source: { ...selected.source, path: 'sibling.sqlite' } };
        const { storage } = createMemoryDaemonStorageFixture();
        const worktreeEnvironment = {
            async resolveExistingFile() { return path; },
            async readDotenv() { return undefined; },
            async listDotenv() { return undefined; },
        };
        const person = { requesterAccount: { accountId: 'alice' }, chosenMachine: { machineId: 'machine', installationId: 'installation' },
            agentCaller: false, authority: 'present_user' as const };
        const boundary = createTestResourceInvocationContext();
        const opened: Array<Awaited<ReturnType<NonNullable<import('@happier-dev/plugin-sdk/resources').PluginDynamicResourceRuntime['createProducer']>>>> = [];
        const resources: ResourcesService = { ...boundary.resources, async notifyDemands(input) {
            for (const demand of opened) await demand.notify!(input.input);
        } };
        const kit = await createPluginTestkit({ manifest: databasePlugin.manifest, module: databasePlugin,
            services: { databaseEngines: computerOwnerEngines, storage, resources, worktreeEnvironment } });
        const publications: Array<() => Promise<void>> = [];
        try {
            const runtime = kit.registration('resources', DATABASE_CONNECTION_RESOURCE_ID_V1)!;
            const watches = [0, 0, 0];
            const readOnly = { ...selected, source: { ...selected.source, readOnly: true } } as const;
            const snapshots: Array<() => Promise<unknown>> = [];
            for (const [index, target] of [selected, readOnly, sibling].entries()) {
                const context = createTestResourceInvocationContext({ databaseEngines: computerOwnerEngines, ...person, daemonStorage: storage.daemon, worktreeEnvironment,
                    secrets: { async readSavedSecret() { throw new Error('Worktree SQLite needs no Saved Secret'); } },
                    context: { kind: 'surface', mountInstanceKey: `device-${index}`, launchInput: { operation: 'describe', target } } });
                const demand = await runtime.createProducer!(context);
                opened.push(demand);
                const watch = await demand.observe(() => { watches[index] = (watches[index] ?? 0) + 1; }, context);
                publications.push(async () => { await watch.dispose(); });
                snapshots.push(async () => JSON.parse(String(await demand.read(context))));
            }
            const set = databaseActionLocalIdV1(DATABASE_ACCESS_SET_ACTION_ID_V1);
            const access = { target: selected, agentAccess: 'read' } as const;
            await expect(kit.invokeAction(set, access, person)).resolves.toEqual({ ok: true, agentAccess: 'read' });
            expect(watches).toEqual([1, 1, 0]);
            const [selectedSnapshot, readOnlySnapshot, siblingSnapshot] = await Promise.all(snapshots.map(read => read()));
            expect(selectedSnapshot).toMatchObject({ worktreeAgentAccess: 'read' });
            expect(readOnlySnapshot).toMatchObject({ worktreeAgentAccess: 'read' });
            expect(siblingSnapshot).not.toHaveProperty('worktreeAgentAccess');
            await expect(kit.invokeAction(set, access, person)).resolves.toEqual({ ok: true, agentAccess: 'read' });
            expect(watches).toEqual([1, 1, 0]);
        } finally {
            await Promise.all(publications.map(dispose => dispose()));
            await Promise.all(opened.map(demand => demand.dispose()));
            await kit.dispose();
        }
    });

    const postgresBinaries = process.env.HAPPIER_TEST_POSTGRES_BIN ?? '/usr/lib/postgresql/16/bin';
    describe.skipIf(!existsSync(join(postgresBinaries, 'initdb')))('native PostgreSQL cleanup', () => {
        let directory: string;
        let secretValue: string;
        let started = false;
        const run = promisify(execFile);
        beforeAll(async () => {
            directory = await mkdtemp(join(tmpdir(), 'dbw-runtime-settlement-'));
            await run(join(postgresBinaries, 'initdb'), ['-D', join(directory, 'data'), '-A', 'trust', '-U', 'fixture', '--no-locale', '-E', 'UTF8']);
            await run(join(postgresBinaries, 'pg_ctl'), ['-D', join(directory, 'data'), '-l', join(directory, 'postgres.log'), '-o', `-c listen_addresses='' -k ${directory} -c shared_preload_libraries=pg_stat_statements`, '-w', 'start']);
            started = true;
            secretValue = `postgresql://fixture@localhost/postgres?host=${encodeURIComponent(directory)}`;
            const setup = new Client({ connectionString: secretValue });
            try {
                await setup.connect();
                await setup.query("CREATE EXTENSION pg_stat_statements; CREATE TABLE selected(label TEXT); INSERT INTO selected VALUES ('before')");
            } finally { await setup.end(); }
        });
        afterAll(async () => {
            if (started) await run(join(postgresBinaries, 'pg_ctl'), ['-D', join(directory, 'data'), '-m', 'immediate', '-w', 'stop']);
            if (directory) await rm(directory, { recursive: true, force: true });
        });
        it('reads native Activity while the held database demand is busy', async () => {
            const pgDescriptor: DatabaseDescriptorV1 = { ...descriptor, engine: 'postgresql' };
            const open = (signal?: AbortSignal) => openDatabaseConnection({ databaseEngines: computerOwnerEngines, connectionString: secretValue, access: 'read', signal });
            const unavailable = async (): Promise<never> => { throw new Error('Unexpected secrets operation'); };
            const secrets = { async readSavedSecret() { return secretValue; },
                saveShared: unavailable, status: unavailable, get: unavailable, set: unavailable, delete: unavailable };
            const context = createTestResourceInvocationContext({ databaseEngines: computerOwnerEngines, requesterAccount: { accountId: 'alice' },
                secrets,
                context: { kind: 'surface', mountInstanceKey: 'selected', launchInput: { operation: 'describe', target } } });
            let heldOpenings = 0;
            let standaloneOpenings = 0;
            const demand = createDatabaseConnectionResourceRuntime({ async resolve({ signal }) {
                heldOpenings++;
                return { descriptor: pgDescriptor, connection: await open(signal) };
            } });
            const producer = await demand.createProducer!(context);
            const resources: ResourcesService = { ...context.resources, async invokeDemand(input, options) {
                return producer.invoke!(input.input, { signal: options?.signal ?? context.signal });
            } };
            const runtime = createDatabaseRuntime({ async admit() { return { access: { canRead: true, canWrite: true } }; }, async resolve({ context }) {
                standaloneOpenings++;
                return { descriptor: pgDescriptor, connection: await open(context.signal) };
            } });
            const plugin = definePlugin({ id: 'happier.database', version: '0.0.0', displayName: 'Database', actions: createDatabaseActions(runtime) });
            const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: { databaseEngines: computerOwnerEngines,
                resources, logger: { debug() {}, info() {}, warn() {}, error() {}, diagnostic() {} },
            } });
            const holder = new Client({ connectionString: secretValue });
            const invocation = { requesterAccount: { accountId: 'alice' }, chosenMachine: { machineId: 'machine', installationId: 'installation' },
                agentCaller: false, authority: 'present_user' as const };
            const pending: Promise<unknown>[] = [];
            const catalogueId = databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1);
            const catalogueInput = { operation: 'relations.list', target, schema: 'public', exactName: 'selected',
                subscriptionId: 'open-pane', page: { rows: 20 } } as const;
            try {
                await holder.connect();
                expect(await kit.invokeAction(catalogueId, catalogueInput, invocation)).toMatchObject({
                    ok: true, relations: [{ relation: { name: 'selected' } }],
                });
                const readActivity = () => kit.invokeAction(databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1), {
                    operation: 'stats.read', target, subscriptionId: 'open-pane',
                    request: { kind: 'stats.read', group: 'activity', selection: { page: { rows: 20 } } },
                }, invocation);
                expect(await readActivity()).toMatchObject({ ok: true, observation: { group: 'activity', status: 'available' } });
                expect({ heldOpenings, standaloneOpenings }).toEqual({ heldOpenings: 1, standaloneOpenings: 0 });
                await holder.query('BEGIN');
                await holder.query('LOCK TABLE selected IN ACCESS EXCLUSIVE MODE');
                pending.push(kit.invokeAction(runId, { operation: 'statement.run', target, subscriptionId: 'open-pane',
                    mode: 'read', statement: { sql: 'SELECT label FROM selected', parameters: [] } }, invocation));
                const workbenchWaits = async () => (await holder.query<{ count: number }>(`
                    SELECT count(*)::int AS count FROM pg_locks
                    WHERE relation='selected'::regclass AND NOT granted
                `)).rows[0]!.count;
                await expect.poll(workbenchWaits).toBe(1);
                pending.push(kit.invokeAction(catalogueId, catalogueInput, invocation));
                const sessionPids = async () => {
                    await holder.query('SELECT pg_stat_clear_snapshot()');
                    return (await holder.query<{ pid: number }>(
                        "SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend'",
                    )).rows.map(row => row.pid);
                };
                const pidsBeforeActivity = await sessionPids();
                const activity = readActivity();
                pending.push(activity);
                let result: unknown;
                void activity.then(value => { result = value; }, error => { result = error; });
                await expect.poll(() => result).toMatchObject({ ok: true, observation: { group: 'activity', status: 'available',
                    data: expect.arrayContaining([expect.objectContaining({
                        locks: expect.arrayContaining([{ relation: 'selected', mode: 'AccessExclusiveLock', granted: true }]),
                    })]),
                } });
                expect(await workbenchWaits()).toBe(1);
                expect(await readActivity()).toMatchObject({ ok: true, observation: { group: 'activity', status: 'available' } });
                expect({ heldOpenings, standaloneOpenings }).toEqual({ heldOpenings: 2, standaloneOpenings: 0 });
                const auxiliaryPids = (await sessionPids()).filter(pid => !pidsBeforeActivity.includes(pid));
                expect(auxiliaryPids).toHaveLength(1);
                await holder.query('SELECT pg_terminate_backend($1, 5000)', auxiliaryPids);
                expect(await readActivity()).toMatchObject({ ok: false, code: 'database_connection_unavailable' });
                expect(await readActivity()).toMatchObject({ ok: true, observation: { group: 'activity', status: 'available' } });
                expect({ heldOpenings, standaloneOpenings }).toEqual({ heldOpenings: 3, standaloneOpenings: 0 });
            } finally {
                await holder.end();
                await Promise.allSettled(pending);
                await producer.dispose();
                await kit.dispose();
            }
        });
        it('settles native size and statements reads when the observation catalog is unavailable', async () => {
            // The optional Event catalog is a host boundary. The SDK still owns its unsettled disposition.
            const readSourceCatalog = vi.fn(async () => { throw new PluginError({ code: 'plugin_service_unavailable' }); });
            const unexpectedActionCall = async (): Promise<never> => { throw new Error('Unexpected host Action operation in the catalog fixture'); };
            const actions: ActionsService = {
                execute: readSourceCatalog,
                observe: unexpectedActionCall,
                observeAdmittedTargetedOperation: unexpectedActionCall,
                executeAdmittedTargetedOperation: unexpectedActionCall,
                executeWithExecutionOrigin: unexpectedActionCall,
                executeAdmittedTargetedOperationWithExecutionOrigin: unexpectedActionCall,
            };
            const runtime = createDatabaseRuntime({ async admit() { throw new Error('No held demand'); }, async resolve(input) {
                return { descriptor: { ...descriptor, engine: 'postgresql' }, connection: await openDatabaseConnection({ databaseEngines: computerOwnerEngines,
                    connectionString: secretValue, access: input.access, signal: input.context.signal,
                }) };
            } });
            const plugin = definePlugin({ id: 'happier.database', version: '0.0.0', displayName: 'Database', actions: createDatabaseActions(runtime) });
            const logger = { debug() {}, info() {}, error() {}, diagnostic() {}, warn: vi.fn() };
            const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: { databaseEngines: computerOwnerEngines, actions, logger } });
            // A native Action always carries the routed Machine and invocation identity.
            const identity = { requesterAccount: { accountId: 'alice' }, chosenMachine: { machineId: 'machine', installationId: 'installation' },
                agentCaller: false, authority: 'present_user' as const };
            const environmentTarget = { kind: 'deployment_service', environment: { serverId: 'home', projectSourceId: 'project', environmentId: 'environment' },
                deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'postgres' } as const;
            const statsId = databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1);
            // An Environment-admitted editor reaches this Machine without Machine admission, so no Machine is stamped.
            const editor = { requesterAccount: { accountId: 'editor' }, agentCaller: false, authority: 'present_user' as const };
            try {
                for (const [selected, invocation] of [[target, identity], [environmentTarget, identity], [environmentTarget, editor]] as const) {
                    expect(await kit.invokeAction(statsId, { operation: 'stats.read', target: selected,
                        request: { kind: 'stats.read', group: 'size', selection: {} } }, invocation))
                        .toMatchObject({ ok: true, operation: 'stats.read', observation: { status: 'available' } });
                    expect(await kit.invokeAction(statsId, { operation: 'stats.read', target: selected, request: { kind: 'stats.read', group: 'statements',
                        selection: { order: 'totalTime', page: { rows: 50, offset: 0 } } } }, invocation))
                        .toMatchObject({ ok: true, operation: 'stats.read', observation: { status: 'available' } });
                }
                // Each completed stats read addresses the Machine-wide and exact Database sources.
                expect(readSourceCatalog).toHaveBeenCalledTimes(6);
                expect(readSourceCatalog).toHaveBeenLastCalledWith('automation.event.sources.list',
                    expect.objectContaining({ transport: { kind: 'checkpointedPull' },
                        source: expect.objectContaining({ sourceInstanceIds: [expect.any(String), expect.any(String)] }) }),
                    expect.anything());
                await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledTimes(6));
            } finally { await kit.dispose(); }
        });
        it('preserves native settlement when connection cleanup rejects', async () => {
            const warnings: unknown[] = [];
            let publications = 0;
            const runtime = createDatabaseRuntime({ async admit() { throw new Error('No held demand'); }, async resolve(input) {
                return { descriptor: { ...descriptor, engine: 'postgresql' }, connection: await openDatabaseConnection({ databaseEngines: computerOwnerEngines,
                    connectionString: secretValue, access: input.access, signal: input.context.signal,
                }) };
            } });
            const plugin = definePlugin({ id: 'happier.database', version: '0.0.0', displayName: 'Database', actions: createDatabaseActions(runtime) });
            const resources = createTestResourceInvocationContext().resources;
            const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: { databaseEngines: computerOwnerEngines,
                resources: { ...resources, async notifyDemands() { publications++; } },
                logger: { debug() {}, info() {}, error() {}, diagnostic() {}, warn(_message, fields) { warnings.push(fields); } },
            } });
            const nativeEnd = Client.prototype.end;
            // pg.Client.end is the genuine network transport boundary. Queries, transactions and decoding remain real.
            const ending = vi.spyOn(Client.prototype, 'end').mockImplementation(async function(this: Client) {
                await new Promise<void>((resolve, reject) => { nativeEnd.call(this, error => error ? reject(error) : resolve()); });
                throw Object.assign(new Error('Private transport context must not enter the diagnostic'), { code: 'ECONNRESET' });
            });
            try {
                expect(await kit.invokeAction(runId, { operation: 'statement.run', target, mode: 'write', executionMode: 'transaction',
                    statements: [{ sql: "UPDATE selected SET label='committed'", parameters: [] }] }))
                    .toMatchObject({ ok: true, results: [{ affectedRows: '1' }] });
                expect(await kit.invokeAction(runId, { operation: 'statement.run', target, mode: 'write', executionMode: 'transaction',
                    statements: [{ sql: 'UPDATE absent SET label=1', parameters: [] }] }))
                    .toMatchObject({ ok: false, status: 'failed', cause: { source: 'engine', code: '42P01' } });
                expect(publications).toBe(1);
                expect(warnings).toEqual([{ code: 'ECONNRESET' }, { code: 'ECONNRESET' }]);
                ending.mockRestore();
                const verify = new Client({ connectionString: secretValue });
                try {
                    await verify.connect();
                    expect((await verify.query('SELECT label FROM selected')).rows).toEqual([{ label: 'committed' }]);
                } finally { await verify.end(); }
            } finally {
                ending.mockRestore();
                await kit.dispose();
            }
        });
    });

    it('uses one held read connection and standalone write lifetimes, publishing only committed changes', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'dbw-runtime-')); directories.push(directory);
        const path = join(directory, 'selected.sqlite');
        const db = openSqliteDatabaseSync(path);
        db.exec("CREATE TABLE selected(id INTEGER PRIMARY KEY, label TEXT); INSERT INTO selected VALUES (1,'before');"); db.close();
        const secretValue = pathToFileURL(path).toString();
        let acquisitions = 0;
        let openings = 0;
        let closures = 0;
        const unavailable = async (): Promise<never> => { throw new Error('This Saved Secret boundary operation is not used'); };
        const secrets = { async readSavedSecret() { acquisitions++; return secretValue; },
            saveShared: unavailable, status: unavailable, get: unavailable, set: unavailable, delete: unavailable };
        const demand = createDatabaseConnectionResourceRuntime({ async resolve(input) {
            const connection = await openDatabaseConnection({ databaseEngines: computerOwnerEngines, connectionString: await input.secrets!.readSavedSecret('selected'), access: 'read' });
            openings++;
            return { descriptor, connection: { ...connection, async close() { closures++; await connection.close(); } } };
        } });
        const controller = new AbortController();
        const context = createTestResourceInvocationContext({ databaseEngines: computerOwnerEngines, signal: controller.signal, requesterAccount: { accountId: 'alice' }, secrets,
            context: { kind: 'surface', mountInstanceKey: 'selected', launchInput: { operation: 'describe', target } } });
        const producer = await demand.createProducer!(context);
        let publications = 0;
        const observation = await producer.observe(() => { publications++; }, context);
        // This adapter is the daemon transport boundary; its actual Resource producer and native engine remain real.
        const resources: ResourcesService = { ...context.resources,
            async invokeDemand(input, options) {
                expect(input.resourceId).toBe(DATABASE_CONNECTION_RESOURCE_ID_V1);
                expect(input.subscriptionId).toBe('open-pane');
                return await producer.invoke!(input.input, { signal: options?.signal ?? controller.signal });
            },
            async notifyDemands(input) { await producer.notify!(input.input); },
        };
        const resolvedAccesses: string[] = [];
        const runtime = createDatabaseRuntime({ async admit() { return { access: { canRead: true, canWrite: true } }; }, async resolve(input) {
            resolvedAccesses.push(input.access);
            const connection = await openDatabaseConnection({ databaseEngines: computerOwnerEngines, connectionString: await input.context.services.secrets.readSavedSecret('selected'), access: input.access });
            openings++;
            return { descriptor, connection: { ...connection, async close() { closures++; await connection.close(); } } };
        } });
        const plugin = definePlugin({ id: 'happier.database', version: '0.0.0', displayName: 'Database', actions: createDatabaseActions(runtime) });
        const audit = vi.fn();
        const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: { databaseEngines: computerOwnerEngines, resources, secrets,
            logger: { debug() {}, warn() {}, error() {}, diagnostic() {}, info: audit } } });
        const read = { operation: 'statement.run', target, subscriptionId: 'open-pane', mode: 'read', statement: { sql: 'SELECT label FROM selected', parameters: [] } } satisfies JsonValue;
        try {
            expect(await kit.invokeAction(runId, read)).toMatchObject({ ok: true, results: [{ rows: [{ cells: [{ type: 'text', value: 'before' }] }] }] });
            expect(await kit.invokeAction(runId, read)).toMatchObject({ ok: true });
            for (const group of ['activity', 'indexAdvice'] as const) {
                expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1), {
                    operation: 'stats.read', target, subscriptionId: 'open-pane',
                    request: group === 'activity'
                        ? { kind: 'stats.read', group, selection: { page: { rows: 20 } } }
                        : { kind: 'stats.read', group, selection: { statementKey: 'fixture' } },
                })).toMatchObject({ ok: true, observation: { group, status: 'unavailable', reason: 'unsupported_group' } });
            }
            expect({ acquisitions, openings, closures }).toEqual({ acquisitions: 1, openings: 1, closures: 0 });
            expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1), { operation: 'describe', target }))
                .toEqual({ ok: true, operation: 'describe', descriptor: {
                    ...descriptor,
                    automationSubject: { ok: true, subject: { kind: 'database', serverId: 'server', target } },
                } });
            expect({ acquisitions, openings, closures }).toEqual({ acquisitions: 2, openings: 2, closures: 1 });
            expect(await kit.invokeAction(runId, { operation: 'statement.run', target, subscriptionId: 'open-pane', mode: 'write', executionMode: 'transaction',
                statements: [{ sql: "UPDATE selected SET label='after'", parameters: [] }] })).toMatchObject({ ok: true });
            expect({ acquisitions, openings, closures, publications }).toEqual({ acquisitions: 3, openings: 3, closures: 2, publications: 1 });
            expect(await kit.invokeAction(runId, read)).toMatchObject({ ok: true, results: [{ rows: [{ cells: [{ type: 'text', value: 'after' }] }] }] });
            expect(await kit.invokeAction(runId, { operation: 'statement.run', target, mode: 'write', executionMode: 'transaction', statements: [
                { sql: "UPDATE selected SET label='rolled-back'", parameters: [] }, { sql: 'INSERT INTO missing VALUES (1)', parameters: [] },
            ] })).toMatchObject({ ok: false, status: 'failed' });
            expect(publications).toBe(1);
            expect(await kit.invokeAction(runId, read)).toMatchObject({ ok: true, results: [{ rows: [{ cells: [{ type: 'text', value: 'after' }] }] }] });
            expect({ acquisitions, openings, closures }).toEqual({ acquisitions: 4, openings: 4, closures: 3 });
            const relation = { schema: 'main', name: 'selected' };
            expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_EDITS_APPLY_ACTION_ID_V1), {
                operation: 'edits.apply', target, relation, changes: [{ kind: 'update',
                    key: [{ column: 'id', value: { type: 'integer', value: '1' } }],
                    original: [{ column: 'label', value: { type: 'text', value: 'after' } }],
                    values: [{ column: 'label', value: { kind: 'value', cell: { type: 'text', value: 'edited' } } }],
                }],
            })).toMatchObject({ ok: true, status: 'committed', updated: '1' });
            expect(audit.mock.calls).toEqual([
                ['Database write committed', { operation: 'statement.run', target,
                    statements: [{ shape: 'update selected set label = ?', affectedRows: '1' }] }],
                ['Database write committed', { operation: 'edits.apply', target, relation, columns: ['id', 'label'],
                    inserted: '0', updated: '1', deleted: '0' }],
            ]);
            expect(publications).toBe(2);
            expect(JSON.parse(String(await producer.read(context)))).toMatchObject({
                ownWriteRevision: 1, relationRevisions: [{ relation, revision: 1 }],
            });
            expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_STATEMENT_EXPLAIN_ACTION_ID_V1), {
                operation: 'statement.explain', target, accessMode: 'write', mode: 'plan',
                statement: { sql: "UPDATE selected SET label='explained'", parameters: [] },
            })).toMatchObject({ ok: true });
            expect(publications).toBe(2);
            expect(await kit.invokeAction(runId, read)).toMatchObject({ ok: true, results: [{ rows: [{ cells: [{ type: 'text', value: 'edited' }] }] }] });
            expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_STATEMENT_EXPLAIN_ACTION_ID_V1), {
                operation: 'statement.explain', target, accessMode: 'write', mode: 'analyze',
                statement: { sql: "UPDATE selected SET label='analyzed'", parameters: [] },
            })).toMatchObject({ ok: false, status: 'unavailable' });
            expect(publications).toBe(2);
            const warnings: unknown[] = [];
            const afterCommit = new AbortController();
            expect(await kit.invokeAction(runId, { operation: 'statement.run', target, mode: 'write', executionMode: 'transaction',
                statements: [{ sql: "UPDATE selected SET label='committed-without-push'", parameters: [] }] }, {
                signal: afterCommit.signal,
                services: { resources: { ...resources, async notifyDemands() {
                    afterCommit.abort();
                    throw new PluginError({ code: 'plugin_resource_demand_unavailable' });
                } },
                    logger: { debug() {}, info() {}, error() {}, diagnostic() {}, warn(_message, fields) { warnings.push(fields); } } },
            })).toMatchObject({ ok: true });
            expect(warnings).toEqual([{ code: 'plugin_resource_demand_unavailable' }]);
            expect(publications).toBe(2);
            expect(await kit.invokeAction(runId, read)).toMatchObject({ ok: true, results: [{ rows: [{ cells: [{ type: 'text', value: 'committed-without-push' }] }] }] });
        } finally { await kit.dispose(); observation.dispose(); controller.abort(); await producer.dispose(); }
        expect(closures).toBe(8);
        expect(resolvedAccesses).toEqual(['read', 'write', 'write', 'write', 'read', 'write', 'write']);
    });
});
