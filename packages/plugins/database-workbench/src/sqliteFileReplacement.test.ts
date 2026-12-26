import { mkdtemp, rename, rm, stat, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it, vi } from 'vitest';
import { PluginError } from '@happier-dev/plugin-sdk';
import { databaseActionLocalIdV1 } from '@happier-dev/plugin-sdk/actions';
import { openSqliteDatabaseSync } from '@happier-dev/plugin-sdk/fs';
import type { PluginDynamicResourceRuntime, ResourcesService } from '@happier-dev/plugin-sdk/resources';
import type { SecretsService } from '@happier-dev/plugin-sdk/secrets';
import type { PluginAccountStorageScope } from '@happier-dev/plugin-sdk/storage';
import { createPluginTestkit, createTestResourceInvocationContext } from '@happier-dev/plugin-sdk/testing';
import {
    DATABASE_CONNECTION_RESOURCE_ID_V1, DATABASE_ROWS_READ_ACTION_ID_V1, DATABASE_STATEMENT_RUN_ACTION_ID_V1,
} from '@happier-dev/database-protocol';
import { createWorkbenchAccountCollectionFixture, resolveWorkbenchAccountCollectionFixture } from './accountCollections.testkit.js';
import { computerOwnerEngines } from './computerFiles.testkit.js';
import { databaseConnections } from './databaseConnections.js';
import { createMemoryDaemonStorageFixture } from './daemonStorage.testkit.js';
import { plugin } from './manifest.js';

const person = {
    requesterAccount: { accountId: 'person' },
    chosenMachine: { machineId: 'machine', installationId: 'installation' },
    authority: 'present_user',
    agentCaller: false,
} as const;
const runId = databaseActionLocalIdV1(DATABASE_STATEMENT_RUN_ACTION_ID_V1);
const rowsId = databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1);
const relation = { schema: 'main', name: 'selected' };

function seed(path: string, label: string, wal: boolean) {
    const db = openSqliteDatabaseSync(path);
    try {
        if (wal) db.exec('PRAGMA journal_mode=WAL');
        db.exec('CREATE TABLE selected(id INTEGER PRIMARY KEY, label TEXT)');
        db.prepare('INSERT INTO selected VALUES (1, ?)').run(label);
    } finally { db.close(); }
}

async function openPage(rootPath: string, source: 'worktree' | 'saved') {
    const name = 'selected.sqlite';
    const path = join(rootPath, name);
    const { machineId, installationId } = person.chosenMachine;
    const scope = { kind: 'worktree', accountId: person.requesterAccount.accountId, installationId, projectKey: 'project',
        workspace: { serverId: 'server', workspaceId: 'workspace', machineId, rootPath } } as const;
    const saved = { kind: 'connection', ownerAccountId: scope.accountId, connectionId: 'selected' } as const;
    const target = source === 'saved' ? saved : { ...scope, source: { kind: 'sqlite_file', path: name } } as const;
    const { collection } = createWorkbenchAccountCollectionFixture({ definition: databaseConnections, pluginId: 'happier.database' });
    const account: PluginAccountStorageScope = {
        get kv(): never { throw new Error('Expected the connection collection'); },
        collection(declared) { return resolveWorkbenchAccountCollectionFixture(declared, databaseConnections, collection); },
    };
    const unexpectedSecretAccess = async (): Promise<never> => { throw new Error('Expected to read the saved database address'); };
    const secrets: SecretsService = {
        async readSavedSecret() { return pathToFileURL(path).href; },
        saveShared: unexpectedSecretAccess, status: unexpectedSecretAccess, get: unexpectedSecretAccess,
        set: unexpectedSecretAccess, delete: unexpectedSecretAccess,
    };
    if (source === 'saved') await collection.put({
        connectionId: saved.connectionId, ownerAccountId: saved.ownerAccountId,
        label: 'Selected database', engine: 'sqlite', savedSecretRef: 'selected-secret',
        placement: 'machine', projectKey: scope.projectKey, originScope: scope, agentAccess: 'read',
    }, { expectedRevision: 'absent' });
    const worktreeEnvironment = {
        async resolveExistingFile(input: { path: string }) {
            if (input.path === name && (await stat(path).catch(() => undefined))?.isFile()) return path;
            return undefined;
        },
        async readDotenv() { return undefined; },
        async listDotenv() { return undefined; },
    };
    const subscriptionId = 'sqlite-page';
    const signal = new AbortController().signal;
    const context = createTestResourceInvocationContext({
        ...person, signal, databaseEngines: computerOwnerEngines, accountStorage: account, secrets, worktreeEnvironment,
        context: { kind: 'surface', mountInstanceKey: subscriptionId, launchInput: { operation: 'describe', target } },
    });
    let producer: Awaited<ReturnType<NonNullable<PluginDynamicResourceRuntime['createProducer']>>> | undefined;
    // Replace the Resource transport while using the real Actions and demand producer.
    const resources: ResourcesService = {
        ...context.resources,
        async invokeDemand(input, options) {
            if (!producer?.invoke || input.subscriptionId !== subscriptionId) throw new PluginError({ code: 'plugin_resource_demand_unavailable' });
            return producer.invoke(input.input, { signal: options?.signal ?? signal });
        },
        async notifyDemands(input) { await producer?.notify?.(input.input); },
    };
    const log = () => {};
    const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: {
        databaseEngines: computerOwnerEngines, worktreeEnvironment, secrets, resources,
        logger: { debug: log, info: log, warn: log, error: log, diagnostic: log },
        storage: { ...createMemoryDaemonStorageFixture().storage, account },
    } });
    try {
        producer = await kit.registration('resources', DATABASE_CONNECTION_RESOURCE_ID_V1)!.createProducer!(context);
        const invalidated = vi.fn();
        const observation = await producer.observe(invalidated, context);
        return {
            invalidated,
            read: () => kit.invokeAction(runId, { operation: 'statement.run', target, subscriptionId, mode: 'read',
                statement: { sql: 'SELECT label FROM selected', parameters: [] } }, person),
            rows: () => kit.invokeAction(rowsId, { operation: 'rows.read', target, subscriptionId, relation,
                columns: ['label'], order: [], page: { rows: 10 } }, person),
            write: () => kit.invokeAction(runId, { operation: 'statement.run', target, subscriptionId, mode: 'write',
                executionMode: 'transaction', statements: [{ sql: "UPDATE selected SET label='updated'", parameters: [] }] }, person),
            async close() {
                observation.dispose();
                await producer?.dispose();
                await kit.dispose();
            },
        };
    } catch (error) {
        await producer?.dispose();
        await kit.dispose();
        throw error;
    }
}

const consoleRows = (value: string) => ({ ok: true, results: [{ rows: [{ cells: [{ value }] }] }] });
const gridRows = (value: string) => ({ ok: true, result: { rows: [{ cells: [{ value }] }] } });

// The SQLite Windows VFS denies rename and deletion while the native file is open.
it.skipIf(process.platform === 'win32').each(['worktree', 'saved'] as const)(
    'reports a renamed %s SQLite file and recovers on the same subscription',
    async source => {
        const directory = await mkdtemp(join(tmpdir(), 'dbw-sqlite-moved-'));
        const path = join(directory, 'selected.sqlite');
        const moved = join(directory, 'moved.sqlite');
        try {
            seed(path, 'original', false);
            const page = await openPage(directory, source);
            try {
                expect(await page.read()).toMatchObject(consoleRows('original'));
                await rename(path, moved);
                // Edit Actions open their own writable session. The moved file must stay untouched.
                await expect(page.write()).rejects.toMatchObject({ code: 'database_target_unavailable' });
                const old = openSqliteDatabaseSync(moved, { readOnly: true });
                try { expect(old.prepare('SELECT label FROM selected').values()).toEqual([['original']]); }
                finally { old.close(); }
                expect.soft(await page.read().catch(error => error)).toMatchObject({ code: 'database_target_unavailable',
                    message: expect.stringContaining(source === 'worktree' ? 'choose an existing file' : 'Check the file path') });
                expect.soft(await page.rows().catch(error => error)).toMatchObject({ code: 'database_target_unavailable' });
                await rename(moved, path);
                expect(await page.rows()).toMatchObject(gridRows('original'));
            } finally { await page.close(); }
        } finally { await rm(directory, { recursive: true, force: true }); }
    },
);

it.skipIf(process.platform === 'win32').each([
    ['worktree', false], ['saved', false], ['worktree', true], ['saved', true],
] as const)('reads rebuilt %s SQLite rows on existing demand (atomic WAL replacement: %s)', async (source, atomic) => {
    const directory = await mkdtemp(join(tmpdir(), 'dbw-sqlite-rebuilt-'));
    const path = join(directory, 'selected.sqlite');
    const replacement = join(directory, 'replacement.sqlite');
    try {
        seed(path, 'original', atomic);
        const page = await openPage(directory, source);
        try {
            expect(await page.rows()).toMatchObject(gridRows('original'));
            if (atomic) {
                seed(replacement, 'replacement', true);
                await rename(replacement, path);
            } else {
                await unlink(path);
                seed(path, 'replacement', false);
            }
            expect.soft(await page.read()).toMatchObject(consoleRows('replacement'));
            expect.soft(await page.rows()).toMatchObject(gridRows('replacement'));
            expect(page.invalidated).not.toHaveBeenCalled();
            expect(await page.write()).toMatchObject({ ok: true });
            expect(page.invalidated).toHaveBeenCalledOnce();
            expect(await page.rows()).toMatchObject(gridRows('updated'));
        } finally { await page.close(); }
    } finally { await rm(directory, { recursive: true, force: true }); }
});
