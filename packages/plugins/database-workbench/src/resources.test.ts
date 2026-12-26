import { createWorkbenchAccountCollectionFixture, resolveWorkbenchAccountCollectionFixture } from './accountCollections.testkit.js';
import { createDeferred } from '../../../../apps/cli/src/testkit/async/deferred.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { JsonValue } from '@happier-dev/plugin-sdk';
import { openSqliteDatabaseSync } from '@happier-dev/plugin-sdk/fs';
import type { PluginDynamicResourceInvocationOptionsV1 } from '@happier-dev/plugin-sdk/resources';
import type { DatabaseDescriptorV1, DatabaseConnectionTargetV1, DatabaseWorktreeTargetV1 } from '@happier-dev/plugin-sdk/database';
import { PluginError } from '@happier-dev/plugin-sdk';
import { resolveDatabaseRequesterKindV1 } from '@happier-dev/databases';
import type { PluginAccountStorageScope } from '@happier-dev/plugin-sdk/storage';
import { openDatabaseConnection } from './connection.js';
import { databaseConnections, resolveConnection } from './databaseConnections.js';
import { createDatabaseConnectionResourceRuntime } from './resources.js';
import { mintOneTimeConnectionId } from './targetIdentity.js';
import { createWorktreeDatabaseTargets } from './worktreeTargets.js';
import { computerOwnerEngines } from './computerFiles.testkit.js';

const directories: string[] = [];
afterEach(async () => { await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))); });
const target: DatabaseConnectionTargetV1 = { kind: 'connection', ownerAccountId: 'alice', connectionId: 'selected' };
const savedSecretRef = 'selected-secret';
const scope = { kind: 'worktree', accountId: 'alice', installationId: 'installation', projectKey: 'project',
    workspace: { serverId: 'server', machineId: 'machine', workspaceId: 'workspace', rootPath: '/project' } } as const;
const descriptor: DatabaseDescriptorV1 = { target, label: 'Selected database', engine: 'sqlite', origin: { label: 'Manual' },
    capabilities: [], access: { canRead: true, canWrite: true },
    placement: { serverId: 'server', accountId: 'alice', machineId: 'machine', installationId: 'installation' } };
const unavailable = () => { throw new Error('No Action or Resource port is used by the held connection'); };

describe('database connection Resource', () => {
    it('uses the URI only to open an exact one-time demand and forgets it on disposal', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'dbw-once-demand-')); directories.push(directory);
        const path = join(directory, 'one-time.sqlite');
        const db = openSqliteDatabaseSync(path);
        db.exec("CREATE TABLE selected(label TEXT); INSERT INTO selected VALUES ('native');"); db.close();
        const target = { kind: 'connection', ownerAccountId: 'alice', connectionId: mintOneTimeConnectionId() } as const;
        const runtime = createDatabaseConnectionResourceRuntime({ resolve(request) {
            if (!request.secrets) throw new Error('Expected the connection secret service');
            return resolveConnection(request.input.target, 'read', { ...request, secrets: request.secrets }, request.input.oneTimeConnection);
        } });
        const controller = new AbortController();
        const options: PluginDynamicResourceInvocationOptionsV1 = { signal: controller.signal,
            context: { kind: 'surface', mountInstanceKey: 'one-time', launchInput: { operation: 'describe', target } },
            requesterAccount: { accountId: 'alice' }, chosenMachine: { machineId: 'machine', installationId: 'installation' },
            authority: 'present_user', agentCaller: false, databaseEngines: computerOwnerEngines, secrets: { readSavedSecret: unavailable },
            resources: { describe: unavailable, read: unavailable, watch: unavailable, invokeDemand: unavailable, notifyDemands: unavailable },
            readAction: unavailable, observeAction: unavailable };
        const connect = { operation: 'describe', target, oneTimeConnection: {
            connectionString: pathToFileURL(path).toString(), placement: descriptor.placement,
        } };
        const read = { operation: 'statement.run', target, mode: 'read', statement: { sql: 'SELECT label FROM selected', parameters: [] } };
        const guest = await runtime.createProducer!({ ...options, databaseEngines: undefined });
        try {
            await expect(guest.invoke!(connect, { signal: controller.signal })).rejects.toMatchObject({ code: 'database_shared_computer_refused' });
        } finally { await guest.dispose(); }
        const producer = await runtime.createProducer!(options);
        try {
            await expect(producer.read(options)).resolves.toBe(JSON.stringify({ oneTimeConnectionPending: true }));
            await expect(producer.invoke!(connect, { signal: controller.signal })).resolves.toMatchObject({
                result: { ok: true, operation: 'describe', descriptor: { target, engine: 'sqlite' } },
            });
            // Estimates on unmetered connections must not execute a read on the held session.
            await expect(producer.invoke!({ ...read, statement: { sql: 'SELECT label FROM absent', parameters: [] },
                pricing: { kind: 'estimate' } }, { signal: controller.signal })).resolves.toMatchObject({
                result: { ok: true, operation: 'statement.run', results: [] },
            });
            await expect(producer.invoke!(read, { signal: controller.signal })).resolves.toMatchObject({
                result: { ok: true, results: [{ rows: [{ cells: [{ type: 'text', value: 'native' }] }] }] },
            });
        } finally { controller.abort(); await producer.dispose(); }
        const reopened = await runtime.createProducer!({ ...options, signal: new AbortController().signal });
        try {
            await expect(reopened.invoke!(read, { signal: new AbortController().signal })).rejects.toMatchObject({ code: 'database_target_unavailable' });
        } finally { await reopened.dispose(); }
    });

    it('publishes the admitted worktree database subject in the snapshot and held Describe', async () => {
        const worktree: DatabaseWorktreeTargetV1 = {
            kind: 'worktree', accountId: scope.accountId, installationId: scope.installationId,
            projectKey: scope.projectKey, workspace: scope.workspace,
            source: { kind: 'env_file', path: '.env', variable: 'DATABASE_URL' },
        };
        const admitted: DatabaseDescriptorV1 = { ...descriptor, target: worktree, engine: 'postgresql' };
        const finishOpening = createDeferred<void>();
        const runtime = createDatabaseConnectionResourceRuntime({ async resolve() {
            await finishOpening.promise;
            return { descriptor: admitted, connection: { execute: unavailable, async close() {} } };
        } });
        const signal = new AbortController().signal;
        const options: PluginDynamicResourceInvocationOptionsV1 = {
            signal, context: { kind: 'surface', mountInstanceKey: 'worktree', launchInput: { operation: 'describe', target: worktree } },
            requesterAccount: { accountId: scope.accountId }, secrets: { readSavedSecret: unavailable },
            resources: { describe: unavailable, read: unavailable, watch: unavailable, invokeDemand: unavailable, notifyDemands: unavailable },
            readAction: unavailable, observeAction: unavailable,
        };
        let published = false;
        const opening = Promise.resolve(runtime.createProducer!(options)).then(producer => { published = true; return producer; });
        await new Promise<void>(resolve => setImmediate(resolve));
        const publishedDuringOpen = published;
        finishOpening.resolve();
        const producer = await opening;
        const expected = {
            ...admitted, automationSubject: { ok: true, subject: { kind: 'database', serverId: 'server', target: worktree } },
        };
        try {
            expect(publishedDuringOpen).toBe(true);
            expect(JSON.parse(String(await producer.read(options)))).toEqual({
                descriptor: expected, ownWriteRevision: 0, relationRevisions: [],
            });
            expect(await producer.invoke!({ operation: 'describe', target: worktree }, { signal })).toEqual({
                result: { ok: true, operation: 'describe', descriptor: expected },
                sourceScope: { serverId: 'server', machineId: 'machine' },
            });
        } finally { await producer.dispose(); }
    });

    it('publishes only the latest relation revision for a burst of committed writes', async () => {
        const unavailableSubject: DatabaseDescriptorV1 = {
            ...descriptor, automationSubject: { ok: false, code: 'subject_kind_unavailable' },
        };
        const directory = await mkdtemp(join(tmpdir(), 'dbw-demand-relations-')); directories.push(directory);
        const path = join(directory, 'selected.sqlite');
        const database = openSqliteDatabaseSync(path);
        database.exec('CREATE TABLE first(label TEXT); CREATE TABLE second(label TEXT);'); database.close();
        const secretValue = pathToFileURL(path).toString();
        const runtime = createDatabaseConnectionResourceRuntime({ async resolve(input) {
            return { descriptor: unavailableSubject, connection: await openDatabaseConnection({ databaseEngines: computerOwnerEngines,
                connectionString: await input.secrets!.readSavedSecret(savedSecretRef), access: 'read', signal: input.signal }) };
        } });
        const controller = new AbortController();
        const options: PluginDynamicResourceInvocationOptionsV1 = { signal: controller.signal,
            context: { kind: 'surface', mountInstanceKey: 'selected', launchInput: { operation: 'describe', target } },
            requesterAccount: { accountId: 'alice' }, secrets: { async readSavedSecret() { return secretValue; } },
            resources: { describe: unavailable, read: unavailable, watch: unavailable, invokeDemand: unavailable, notifyDemands: unavailable },
            readAction: unavailable, observeAction: unavailable };
        const producer = await runtime.createProducer!(options);
        await producer.read(options);
        const write = await openDatabaseConnection({ databaseEngines: computerOwnerEngines, connectionString: secretValue, access: 'write' });
        const first = { schema: 'main', name: 'first' };
        const second = { schema: 'main', name: 'second' };
        try {
            for (const relation of [first, second, first]) {
                expect(await write.execute({ operation: 'edits.apply', target, relation,
                    changes: [{ kind: 'insert', values: [{ column: 'label', value: {
                        kind: 'value', cell: { type: 'text', value: 'committed' },
                    } }] }] })).toMatchObject({ ok: true });
                await producer.notify!({ target, relation });
            }
            await producer.notify!({ target: { ...target, connectionId: 'unrelated' }, relation: first });
            const relationRevisions = [{ relation: first, revision: 3 }];
            expect(JSON.parse(String(await producer.read(options))))
                .toEqual({ descriptor: unavailableSubject, ownWriteRevision: 0, relationRevisions });
            expect(await write.execute({ operation: 'statement.run', target, mode: 'write', executionMode: 'transaction',
                statements: [{ sql: "INSERT INTO first VALUES ('console')", parameters: [] }] })).toMatchObject({ ok: true });
            await producer.notify!({ target });
            expect(JSON.parse(String(await producer.read(options))))
                .toEqual({ descriptor: unavailableSubject, ownWriteRevision: 1, relationRevisions: [] });
        } finally { await write.close(); controller.abort(); await producer.dispose(); }
    });

    it('runs the demand on a fresh session once the held driver session has ended', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'dbw-demand-')); directories.push(directory);
        const path = join(directory, 'selected.sqlite');
        const db = openSqliteDatabaseSync(path);
        db.exec("CREATE TABLE selected(label TEXT); INSERT INTO selected VALUES ('held');"); db.close();
        const sessions: Awaited<ReturnType<typeof openDatabaseConnection>>[] = [];
        const runtime = createDatabaseConnectionResourceRuntime({
            async resolve(input) {
                const connection = await openDatabaseConnection({ databaseEngines: computerOwnerEngines, access: 'read', signal: input.signal,
                    connectionString: await input.secrets!.readSavedSecret(savedSecretRef, { signal: input.signal }) });
                sessions.push(connection);
                return { descriptor, connection };
            },
        });
        const controller = new AbortController();
        const options: PluginDynamicResourceInvocationOptionsV1 = { signal: controller.signal,
            context: { kind: 'surface', mountInstanceKey: 'selected', launchInput: { operation: 'describe', target } },
            requesterAccount: { accountId: 'alice' }, secrets: { async readSavedSecret() { return pathToFileURL(path).toString(); } },
            resources: { describe: unavailable, read: unavailable, watch: unavailable, invokeDemand: unavailable, notifyDemands: unavailable },
            readAction: unavailable, observeAction: unavailable };
        const producer = await runtime.createProducer!(options);
        const read = { operation: 'statement.run' as const, target, mode: 'read' as const,
            statement: { sql: 'SELECT label FROM selected', parameters: [] } };
        try {
            expect(await producer.invoke!(read, { signal: controller.signal })).toMatchObject({ result: { ok: true } });
            // The driver ends its session after a cancelled statement or a lost database. An ended
            // session refuses before sending anything, so the demand runs it on a fresh session.
            await sessions[0]!.close();
            expect(await producer.invoke!(read, { signal: controller.signal }))
                .toMatchObject({ result: { ok: true, results: [{ rows: [{ cells: [{ type: 'text', value: 'held' }] }] }] } });
            expect(sessions).toHaveLength(2);
        } finally { controller.abort(); await producer.dispose(); }
        expect(await producer.invoke!(read, { signal: new AbortController().signal }))
            .toMatchObject({ result: { ok: false, code: 'database_connection_unavailable' } });
        expect(sessions).toHaveLength(2);
    });

    // SECURITY-1202-B31: the fresh session after an ended one goes back through the connection
    // owner for the same requester, so revocation applies at that reopen.
    it('reopens an ended session only through the same requester admission and its current Saved Secret', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'dbw-reopen-')); directories.push(directory);
        const path = join(directory, 'selected.sqlite');
        const db = openSqliteDatabaseSync(path);
        db.exec("CREATE TABLE selected(label TEXT); INSERT INTO selected VALUES ('held');"); db.close();
        const { collection } = createWorkbenchAccountCollectionFixture({ definition: databaseConnections, pluginId: 'happier.database' });
        const accountStorage: PluginAccountStorageScope = {
            get kv(): never { throw new Error('Connection resolution must use the Collection'); },
            collection(declared) {
                return resolveWorkbenchAccountCollectionFixture(declared, databaseConnections, collection);
            },
        };
        const insert = (expectedRevision: number | 'absent' = 'absent') => collection.put({
            ownerAccountId: target.ownerAccountId, connectionId: target.connectionId, label: descriptor.label, engine: descriptor.engine,
            savedSecretRef, placement: 'machine', projectKey: scope.projectKey, originScope: scope, agentAccess: 'read',
        }, { expectedRevision });
        let secretRevoked = false;
        const secretReads: string[] = [];
        const secrets = { async readSavedSecret(ref: string) {
            secretReads.push(ref);
            if (secretRevoked) throw new PluginError({ code: 'saved_secret_unavailable' });
            return pathToFileURL(path).toString();
        } };
        const chosenMachine = { machineId: 'machine', installationId: 'installation' };
        await insert();
        const sessions: Awaited<ReturnType<typeof openDatabaseConnection>>[] = [];
        const reopenIdentities: unknown[] = [];
        const runtime = createDatabaseConnectionResourceRuntime({
            async resolve(context) {
                reopenIdentities.push({ requesterAccount: context.requesterAccount, secrets: context.secrets });
                if (!context.secrets) throw new Error('Expected the connection secret service');
                const resolved = await resolveConnection(context.input.target, 'read', { ...context, secrets: context.secrets });
                sessions.push(resolved.connection);
                return resolved;
            },
        });
        const controller = new AbortController();
        const requesterAccount = { accountId: 'alice' };
        const options: PluginDynamicResourceInvocationOptionsV1 = { signal: controller.signal,
            context: { kind: 'surface', mountInstanceKey: 'selected', launchInput: { operation: 'describe', target } },
            requesterAccount, secrets, chosenMachine, databaseEngines: computerOwnerEngines, agentCaller: false, authority: 'present_user',
            accountStorage,
            resources: { describe: unavailable, read: unavailable, watch: unavailable, invokeDemand: unavailable, notifyDemands: unavailable },
            readAction: unavailable, observeAction: unavailable };
        const producer = await runtime.createProducer!(options);
        const read = { operation: 'statement.run' as const, target, mode: 'read' as const,
            statement: { sql: 'SELECT label FROM selected', parameters: [] } };
        try {
            expect(await producer.invoke!(read, { signal: controller.signal })).toMatchObject({ result: { ok: true } });
            // A revoked Saved Secret refuses the reopen; no statement runs on any session.
            await sessions[0]!.close();
            secretRevoked = true;
            expect.soft(await Promise.resolve(producer.invoke!(read, { signal: controller.signal })).catch(error => error))
                .toMatchObject({ code: 'saved_secret_unavailable' });
            expect(sessions).toHaveLength(1);
            // Removing the stored target refuses at the owner before the Saved Secret is read again.
            secretRevoked = false;
            const readsBeforeForget = secretReads.length;
            const stored = await collection.get(target.connectionId);
            if (!stored) throw new Error('Expected a connection row');
            const tombstone = await collection.delete(target.connectionId, { expectedRevision: stored.revision });
            expect.soft(await Promise.resolve(producer.invoke!(read, { signal: controller.signal })).catch(error => error))
                .toMatchObject({ code: 'database_target_unavailable' });
            expect({ sessions: sessions.length, secretReads: secretReads.length }).toEqual({ sessions: 1, secretReads: readsBeforeForget });
            // Restored, the next demand reopens for the same requester and Saved Secret port.
            await insert(tombstone.revision);
            expect(await producer.invoke!(read, { signal: controller.signal }))
                .toMatchObject({ result: { ok: true, results: [{ rows: [{ cells: [{ type: 'text', value: 'held' }] }] }] } });
            expect(sessions).toHaveLength(2);
            for (const identity of reopenIdentities) {
                expect((identity as { requesterAccount: unknown }).requesterAccount).toBe(requesterAccount);
                expect((identity as { secrets: unknown }).secrets).toBe(secrets);
            }
        } finally { controller.abort(); await producer.dispose(); }
    });

    it('passes through the stopped service refusal when reopening an ended worktree session', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'dbw-reopen-service-')); directories.push(directory);
        const path = join(directory, 'selected.sqlite');
        const db = openSqliteDatabaseSync(path);
        db.exec("CREATE TABLE selected(label TEXT); INSERT INTO selected VALUES ('running');"); db.close();
        const workspace = { serverId: 'server', machineId: 'machine', workspaceId: 'workspace', rootPath: directory };
        const serviceTarget: DatabaseWorktreeTargetV1 = {
            kind: 'worktree', accountId: 'alice', installationId: 'installation', projectKey: 'project', workspace,
            source: { kind: 'service', serviceId: 'sqlite-app', variable: 'DATABASE_URL' },
        };
        const requesterAccount = { accountId: serviceTarget.accountId };
        const chosenMachine = { machineId: workspace.machineId, installationId: serviceTarget.installationId };
        const owner = createWorktreeDatabaseTargets();
        const launch = () => owner.launch.prepare({
            workspace: { ...workspace, id: workspace.workspaceId, projectKey: serviceTarget.projectKey },
            project: { serverId: workspace.serverId, projectId: serviceTarget.projectKey },
            requester: { ...requesterAccount, installationId: chosenMachine.installationId },
            serviceId: 'sqlite-app', physicalRootIdentity: directory,
            executionPlacement: { mode: 'spawn', machineId: workspace.machineId }, assignedPorts: {},
            async readEnvironment() {
                return { projectedEnvironment: { DATABASE_URL: pathToFileURL(path).href }, provenance: {} };
            },
        });
        const running = await launch();
        if (running.kind !== 'unchanged') throw new Error('Expected the service launch to retain its database');
        const sessions: Pick<Awaited<ReturnType<typeof openDatabaseConnection>>, 'close'>[] = [];
        const runtime = createDatabaseConnectionResourceRuntime({
            async resolve(context) {
                const resolved = await owner.resolve({ identity: context, storage: context.daemonStorage,
                    input: context.input, access: 'read', requester: resolveDatabaseRequesterKindV1(context),
                    databaseEngines: context.databaseEngines, signal: context.signal });
                sessions.push(resolved.connection);
                return resolved;
            },
        });
        const controller = new AbortController();
        const producer = await runtime.createProducer!({
            signal: controller.signal, context: { kind: 'surface', mountInstanceKey: 'service',
                launchInput: { operation: 'describe', target: serviceTarget } },
            requesterAccount, secrets: { readSavedSecret: unavailable }, chosenMachine, databaseEngines: computerOwnerEngines, agentCaller: false, authority: 'present_user',
            daemonStorage: { async get() { return null; }, set: unavailable, delete: unavailable, list: unavailable },
            readAction: unavailable, observeAction: unavailable,
        });
        const read = { operation: 'statement.run', target: serviceTarget, mode: 'read',
            statement: { sql: 'SELECT label FROM selected', parameters: [] } };
        try {
            expect(await producer.invoke!(read, { signal: controller.signal })).toMatchObject({ result: { ok: true } });
            await sessions[0]!.close();
            await running.release?.();
            await expect(producer.invoke!(read, { signal: controller.signal }))
                .rejects.toMatchObject({ code: 'database_service_stopped', message: expect.stringContaining('Start it') });
            const restarted = await launch();
            if (restarted.kind !== 'unchanged') throw new Error('Expected the restarted service to retain its database');
            try {
                expect(await producer.invoke!(read, { signal: controller.signal })).toMatchObject({ result: { ok: true } });
            } finally { await restarted.release?.(); }
        } finally { await running.release?.(); controller.abort(); await producer.dispose(); }
    });

    it('resolves and acquires once, holds real SQLite reads, and publishes only the changed target', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'dbw-demand-')); directories.push(directory);
        const path = join(directory, 'selected.sqlite');
        const db = openSqliteDatabaseSync(path);
        db.exec("CREATE TABLE selected(label TEXT); INSERT INTO selected VALUES ('before');"); db.close();
        let acquisitions = 0;
        let resolutions = 0;
        const runtime = createDatabaseConnectionResourceRuntime({
            async resolve(input) {
                resolutions++;
                expect(input.requesterAccount.accountId).toBe('alice');
                const secretValue = await input.secrets!.readSavedSecret(savedSecretRef, { signal: input.signal });
                return { descriptor, connection: await openDatabaseConnection({ databaseEngines: computerOwnerEngines, connectionString: secretValue, access: 'read', signal: input.signal }) };
            },
        });
        const controller = new AbortController();
        const options: PluginDynamicResourceInvocationOptionsV1 = { signal: controller.signal,
            context: { kind: 'surface', mountInstanceKey: 'selected', launchInput: { operation: 'describe', target } },
            requesterAccount: { accountId: 'alice' }, secrets: { async readSavedSecret() { acquisitions++; return pathToFileURL(path).toString(); } },
            resources: { describe: unavailable, read: unavailable, watch: unavailable, invokeDemand: unavailable, notifyDemands: unavailable },
            readAction: unavailable, observeAction: unavailable };
        const producer = await runtime.createProducer!(options);
        let invalidations = 0;
        const observation = await producer.observe(() => { invalidations++; }, options);
        const published = {
            ...descriptor, automationSubject: { ok: true, subject: { kind: 'database', serverId: 'server', target } },
        };
        try {
            expect(JSON.parse(String(await producer.read(options)))).toEqual({ descriptor: published, ownWriteRevision: 0, relationRevisions: [] });
            expect(await producer.invoke!({ operation: 'describe', target }, { signal: controller.signal }))
                .toEqual({ result: { ok: true, operation: 'describe', descriptor: published }, sourceScope: { serverId: 'server', machineId: 'machine' } });
            const read = { operation: 'statement.run' as const, target, mode: 'read' as const,
                statement: { sql: 'SELECT label FROM selected', parameters: [] } };
            const catalogReads: readonly (JsonValue & { operation: string })[] = [
                { operation: 'schemas.list', target, page: { rows: 1 } },
                { operation: 'relations.list', target, schema: 'main', page: { rows: 1 } },
                { operation: 'relation.structure', target, relation: { schema: 'main', name: 'selected' } },
            ];
            for (const operation of catalogReads) {
                expect(await producer.invoke!(operation, { signal: controller.signal }))
                    .toMatchObject({ result: { ok: true, operation: operation.operation } });
            }
            expect(await producer.invoke!(read, { signal: controller.signal }))
                .toMatchObject({ result: { ok: true, results: [{ rows: [{ cells: [{ type: 'text', value: 'before' }] }] }] } });
            await expect(producer.invoke!({ ...read, target: { ...target, connectionId: 'other' } }, { signal: controller.signal }))
                .rejects.toMatchObject({ code: 'database_demand_target_mismatch' });
            const write = await openDatabaseConnection({ databaseEngines: computerOwnerEngines, connectionString: pathToFileURL(path).toString(), access: 'write' });
            try { expect(await write.execute({ operation: 'statement.run', target, mode: 'write', executionMode: 'transaction',
                statements: [{ sql: "UPDATE selected SET label='after'", parameters: [] }] })).toMatchObject({ ok: true }); }
            finally { await write.close(); }
            producer.notify!({ target: { ...target, connectionId: 'unrelated' } }); expect(invalidations).toBe(0);
            producer.notify!({ target }); expect(invalidations).toBe(1);
            expect(JSON.parse(String(await producer.read(options)))).toEqual({ descriptor: published, ownWriteRevision: 1, relationRevisions: [] });
            expect(await producer.invoke!(read, { signal: controller.signal }))
                .toMatchObject({ result: { ok: true, results: [{ rows: [{ cells: [{ type: 'text', value: 'after' }] }] }] } });
            expect({ acquisitions, resolutions }).toEqual({ acquisitions: 1, resolutions: 1 });
        } finally { observation.dispose(); controller.abort(); await producer.dispose(); }
        expect(await producer.invoke!({ operation: 'schemas.list', target, page: { rows: 1 } }, { signal: new AbortController().signal }))
            .toMatchObject({ result: { ok: false, code: 'database_connection_unavailable' } });
        const { requesterAccount: _requesterAccount, secrets: _secrets, ...withoutCustody } = options;
        await expect(runtime.createProducer!(withoutCustody))
            .rejects.toMatchObject({ code: 'plugin_resource_demand_unavailable' });
        expect(acquisitions).toBe(1);
    });

    it('does not re-parse already-admitted same-plugin operands on held invoke and notify', async () => {
        const { DatabaseOperationInputV1Schema: nativeOperationInputSchema } = await import('../../../plugin-sdk/src/database/schemas/databaseOperations.js');
        const runtime = createDatabaseConnectionResourceRuntime({
            async resolve() {
                return { descriptor, connection: { execute: unavailable, async close() {} } };
            },
        });
        const signal = new AbortController().signal;
        const options: PluginDynamicResourceInvocationOptionsV1 = {
            signal,
            context: { kind: 'surface', mountInstanceKey: 'single-parse', launchInput: { operation: 'describe', target } },
            requesterAccount: { accountId: 'alice' },
            secrets: { readSavedSecret: unavailable },
            resources: { describe: unavailable, read: unavailable, watch: unavailable, invokeDemand: unavailable, notifyDemands: unavailable },
            readAction: unavailable,
            observeAction: unavailable,
        };
        const producer = await runtime.createProducer!(options);
        const operationParseSpy = vi.spyOn(nativeOperationInputSchema._zod, 'run');
        try {
            const invoked = await producer.invoke!({ operation: 'describe', target }, { signal });
            expect(invoked).toMatchObject({ result: { ok: true, operation: 'describe' } });
            // Same-plugin invokeDemand already admitted input via createDatabaseActions; held invoke must not re-parse.
            expect(operationParseSpy).toHaveBeenCalledTimes(0);

            producer.notify!({ target });
            expect(JSON.parse(String(await producer.read(options)))).toMatchObject({ ownWriteRevision: 1 });
        } finally {
            operationParseSpy.mockRestore();
            await producer.dispose();
        }
    });
});
