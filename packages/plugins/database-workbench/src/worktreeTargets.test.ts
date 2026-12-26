import { createDeferred } from '../../../../apps/cli/src/testkit/async/deferred.js';
import { expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openSqliteDatabaseSync } from '@happier-dev/plugin-sdk/fs';
import { createWorktreeDatabaseTargets } from './worktreeTargets.js';
import { createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import type { JsonValue, PluginServiceLaunchEnvironmentInputV1, WorktreeEnvironmentServiceV1 } from '@happier-dev/plugin-sdk';
import { createMemoryDaemonStorageFixture } from './daemonStorage.testkit.js';
import { DATABASE_ACCESS_READ_ACTION_ID_V1, DATABASE_ACCESS_SET_ACTION_ID_V1, DATABASE_DESCRIBE_ACTION_ID_V1,
    DATABASE_TARGETS_LIST_ACTION_ID_V1 } from '@happier-dev/database-protocol';
import { databaseActionLocalIdV1 } from '@happier-dev/database-protocol';
import { plugin } from './manifest.js';
import { computerOwnerEngines } from './computerFiles.testkit.js';

// The daemon KV is the persistent boundary; discovery and Action handlers stay real.
const { storage } = createMemoryDaemonStorageFixture();
const emptyStorage = storage.daemon;
const identity = { requesterAccount: { accountId: 'alice' }, chosenMachine: { machineId: 'machine', installationId: 'installation' },
    agentCaller: false, authority: 'present_user' as const };
const workspace = { serverId: 'home', machineId: 'machine', workspaceId: 'selected', rootPath: '/selected' };
const scope = { kind: 'worktree', accountId: 'alice', installationId: 'installation', projectKey: 'project', workspace } as const;

it('reports the missing host fact and recovery when discovery has no admitted Machine', async () => {
    const targets = createWorktreeDatabaseTargets();
    await expect(targets.list({ input: { scope }, identity: { requesterAccount: identity.requesterAccount },
        storage: emptyStorage, requester: 'person' })).rejects.toMatchObject({
        code: 'plugin_service_unavailable',
        details: { reason: 'database_host_identity_unavailable', missing: ['chosenMachine'],
            recovery: 'Reconnect the Machine and retry the database action.' },
        remediation: { kind: 'retry' },
    });
});

it('carries the existing dotenv scan evidence across the empty target-list Action', async () => {
    const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: { storage,
        worktreeEnvironment: {
            async listDotenv() { return { candidates: [], filesRead: ['.env.local'],
                discovery: { kind: 'checked', missingFiles: ['.env'] } }; },
            async readDotenv() { return undefined; },
        },
    } });
    try {
        const list = databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1);
        // The plain list keeps the shape readers before 0a61e21d9db accept: their schema is closed, and one more field
        // loses them every database.
        const plain = await kit.invokeAction(list, { scope }, identity);
        expect(plain).toEqual({ targets: [], completeness: { complete: true }, dotenvFilesRead: ['.env.local'] });
        expect(await kit.invokeAction(list, { scope, include: 'dotenvDiscovery' }, identity)).toEqual({ ...plain as object,
            dotenvDiscovery: { kind: 'checked', missingFiles: ['.env'] } });
    } finally { await kit.dispose(); }
});

it('lists the databases of the calling Session’s own Project from its Session alone', async () => {
    // The host's Session status owner is the boundary; it names the checkout and the Project that checkout belongs to.
    const session = { id: 'agent-session', createdAt: 1, updatedAt: 1, active: true, activeAt: 1, encryption: null };
    let status: JsonValue = { session, acceptedWorkspace: { checkout: workspace },
        acceptedProject: { serverId: workspace.serverId, projectKey: scope.projectKey } };
    const asked: unknown[] = [];
    const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: { storage,
        actions: { async execute(actionId: string, input: unknown) { asked.push([actionId, input]); return status; } } as never,
        worktreeEnvironment: {
            async listDotenv(selected) {
                return selected.workspace.workspaceId === workspace.workspaceId && selected.projectKey === scope.projectKey
                    ? { filesRead: ['.env'], candidates: [
                        { path: '.env', variable: 'DATABASE_URL', value: 'postgresql://app@localhost/shop' }] }
                    : undefined;
            },
            async readDotenv() { return undefined; },
        },
    } });
    const agent = { ...identity, agentCaller: true, sessionId: 'agent-session' };
    try {
        const list = databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1);
        expect(await kit.invokeAction(list, { scope: { kind: 'session' } }, agent)).toMatchObject({ targets: [{
            label: 'shop', target: { ...scope, source: { kind: 'env_file', path: '.env', variable: 'DATABASE_URL' } },
        }] });
        expect(asked).toEqual([['session.status.get', { sessionId: 'agent-session', includeAcceptedWorkspace: true }]]);
        await expect(kit.invokeAction(list, { scope: { kind: 'session' } }, identity))
            .rejects.toMatchObject({ code: 'database_target_unavailable' });
        status = { session };
        await expect(kit.invokeAction(list, { scope: { kind: 'session' } }, agent))
            .rejects.toMatchObject({ code: 'database_target_unavailable', message: expect.stringMatching(/add .*folder.* as a Project/i) });
    } finally { await kit.dispose(); }
});

it('starts the dotenv scan while the launched service projection is pending and preserves service precedence', async () => {
    const targets = createWorktreeDatabaseTargets();
    let unrelatedReads = 0;
    const unrelated = await targets.launch.prepare({
        workspace: { ...workspace, id: workspace.workspaceId, projectKey: scope.projectKey },
        project: { serverId: workspace.serverId, projectId: scope.projectKey },
        requester: { accountId: scope.accountId, installationId: scope.installationId },
        serviceId: 'frontend', physicalRootIdentity: workspace.rootPath,
        executionPlacement: { mode: 'spawn', machineId: workspace.machineId }, assignedPorts: {},
        async readEnvironment() {
            unrelatedReads++;
            return { projectedEnvironment: { PORT: '8080', NODE_ENV: 'development' }, provenance: {} };
        },
    });
    const projection = { projectedEnvironment: { DATABASE_URL: 'postgresql://app@localhost/launched' }, provenance: {} };
    let launchedRead = Promise.resolve(projection);
    const prepared = await targets.launch.prepare({
        workspace: { ...workspace, id: workspace.workspaceId, projectKey: scope.projectKey },
        project: { serverId: workspace.serverId, projectId: scope.projectKey },
        requester: { accountId: scope.accountId, installationId: scope.installationId },
        serviceId: 'postgres', physicalRootIdentity: workspace.rootPath,
        executionPlacement: { mode: 'spawn', machineId: workspace.machineId }, assignedPorts: {},
        readEnvironment: () => launchedRead,
    });
    const pendingProjection = createDeferred<typeof projection>();
    launchedRead = pendingProjection.promise;
    let dotenvScans = 0;
    const pending = targets.list({ input: { scope }, identity, storage: emptyStorage, requester: 'person',
        worktreeEnvironment: {
            async listDotenv() {
                dotenvScans++;
                return { filesRead: ['.env'], candidates: [
                    { path: '.env', variable: 'DATABASE_URL', value: 'postgresql://app@localhost/dotenv' },
                ] };
            },
            async readDotenv() { return undefined; },
        } });
    const scansBeforeProjection = dotenvScans;
    pendingProjection.resolve(projection);
    try {
        expect((await pending).targets.map(target => target.target)).toEqual([
            { ...scope, source: { kind: 'service', serviceId: 'postgres', variable: 'DATABASE_URL' } },
        ]);
        expect(scansBeforeProjection).toBe(1);
        expect(dotenvScans).toBe(1);
        expect(unrelatedReads).toBe(1);
    } finally {
        if (prepared.kind === 'unchanged') await prepared.release?.();
        if (unrelated.kind === 'unchanged') await unrelated.release?.();
    }
});

it('lists a running database and a valid cold database beside a refused dotenv binding', async () => {
    const targets = createWorktreeDatabaseTargets();
    const prepared = await targets.launch.prepare({
        workspace: { ...workspace, id: workspace.workspaceId, projectKey: scope.projectKey },
        project: { serverId: workspace.serverId, projectId: scope.projectKey },
        requester: { accountId: scope.accountId, installationId: scope.installationId },
        serviceId: 'postgres', physicalRootIdentity: workspace.rootPath,
        executionPlacement: { mode: 'spawn', machineId: workspace.machineId }, assignedPorts: {},
        async readEnvironment() {
            return { projectedEnvironment: { DATABASE_URL: 'postgresql://app@localhost/running' }, provenance: {} };
        },
    });
    const unavailable = [{ code: 'project_environment_binding_unavailable' as const,
        details: { file: '.env', name: 'BROKEN_DATABASE_URL', code: 'unresolved_dotenv_reference' } }];
    try {
        const result = await targets.list({ input: { scope }, identity, storage: emptyStorage, requester: 'person',
            worktreeEnvironment: {
                async listDotenv() {
                    return { filesRead: ['.env'], unavailable, candidates: [
                        { path: '.env', variable: 'COLD_DATABASE_URL', value: 'postgresql://app@localhost/cold' },
                    ] };
                },
                async readDotenv() { return undefined; },
            } });
        expect(result.targets.map(target => target.target)).toEqual([
            { ...scope, source: { kind: 'service', serviceId: 'postgres', variable: 'DATABASE_URL' } },
            { ...scope, source: { kind: 'env_file', path: '.env', variable: 'COLD_DATABASE_URL' } },
        ]);
        expect(result).toMatchObject({ completeness: { complete: false }, dotenvUnavailable: unavailable });
    } finally {
        if (prepared.kind === 'unchanged') await prepared.release?.();
    }
});

it('discovers the selected launched service from prepared originals, isolates custody and removes it on service release', async () => {
    let accessReads = 0;
    let manualScans = 0;
    const measuredStorage = { ...storage, daemon: { ...storage.daemon,
        async get() { accessReads++; return null; },
        async list() { manualScans++; return { items: [] }; },
    } };
    const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: { storage: measuredStorage } });
    const observer = kit.registration('serviceLaunchEnvironments', 'database-discovery');
    let release: (() => Promise<void>) | undefined;
    try {
        expect(observer, 'The enabled workbench must observe prepared service launch input').toBeDefined();
        if (!observer) throw new Error('Missing database discovery contribution');
        const original = 'postgresql://app:private-selected@localhost:5432/selected';
        const unrelatedVariables = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`APP_SETTING_${i}`, `value-${i}`]));
        const projectionStarted = createDeferred<void>();
        const releaseProjection = createDeferred<void>();
        let holdProjection = false;
        const launch = {
            workspace: { id: 'selected', serverId: 'home', machineId: 'machine', rootPath: '/selected', projectKey: 'project' },
            project: { serverId: 'home', projectId: 'project' }, requester: { accountId: 'alice', installationId: 'installation' },
            serviceId: 'postgres', serviceName: 'billing-db', physicalRootIdentity: '/physical/selected', executionPlacement: { mode: 'spawn', machineId: 'machine' }, assignedPorts: {},
            async readEnvironment() { return { projectedEnvironment: { DATABASE_URL: 'postgresql://capture@localhost/replacement' }, provenance: {} }; },
            async readDeclaredEnvironment() {
                if (holdProjection) { projectionStarted.resolve(); await releaseProjection.promise; }
                return { projectedEnvironment: { ...unrelatedVariables, API_URL: 'https://api.example.test', CUSTOM_DATABASE: original },
                    provenance: { CUSTOM_DATABASE: { source: 'dotenv', file: '.env' } } };
            },
        } satisfies PluginServiceLaunchEnvironmentInputV1;
        const retained = await observer.prepare(launch);
        if (retained.kind === 'unchanged') release = retained.release;
        expect(retained).toMatchObject({ kind: 'unchanged', release: expect.any(Function) });
        expect(retained).toHaveProperty('worktreeDatabaseMembers', [{ ...scope,
            source: { kind: 'service', serviceId: 'postgres', variable: 'CUSTOM_DATABASE' } }]);
        const list = (selectedScope: typeof scope = scope) => kit.invokeAction(databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1),
            { scope: selectedScope }, identity);
        holdProjection = true;
        const listing = list();
        await Promise.race([projectionStarted.promise, listing]);
        const manualScansWhileLaunchedPending = manualScans;
        holdProjection = false;
        releaseProjection.resolve();
        const result = await listing;
        expect(result).toMatchObject({ targets: [{ engine: 'postgresql', databaseName: 'selected',
            // Named by its database (lab dbFind/devservers "billing_dev"); found in the service's own name, never its id.
            label: 'selected', origin: { label: 'billing-db' }, access: { canRead: true, canWrite: true }, target: { ...scope,
            source: { kind: 'service', serviceId: 'postgres', variable: 'CUSTOM_DATABASE' } } }], completeness: { complete: true } });
        expect(accessReads).toBe(0);
        expect(manualScansWhileLaunchedPending).toBe(0);
        expect(JSON.stringify(result)).not.toContain('private-selected');
        expect(JSON.stringify(result)).not.toContain(original);
        await expect(kit.invokeAction(databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1), {
            operation: 'describe',
            target: { ...scope, source: { kind: 'service', serviceId: 'postgres', variable: 'API_URL' } },
        }, identity)).rejects.toMatchObject({ code: 'database_target_unavailable' });
        expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1), {
            scope: { ...scope, workspace: { ...workspace, workspaceId: 'neighbor', rootPath: '/neighbor' } },
        }, identity)).toMatchObject({ targets: [] });
        await expect(kit.invokeAction(databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1), {
            scope: { ...scope, accountId: 'bob' },
        }, identity)).rejects.toMatchObject({ code: 'database_target_unavailable' });
        await release?.();
        release = undefined;
        expect(await list()).toMatchObject({ targets: [] });
    } finally {
        await release?.();
        await kit.dispose();
    }
});

it('does not expose another Account launch or turn missing prepared identity into a database target', async () => {
    const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: { storage } });
    try {
        const observer = kit.registration('serviceLaunchEnvironments', 'database-discovery');
        expect(observer).toBeDefined();
        if (!observer) throw new Error('Missing database discovery contribution');
        const launch = { workspace: { id: 'selected', serverId: 'home', machineId: 'machine', rootPath: '/selected', projectKey: 'project' },
            project: { serverId: 'home', projectId: 'project' }, serviceId: 'postgres',
            physicalRootIdentity: '/physical/selected', executionPlacement: { mode: 'spawn', machineId: 'machine' }, assignedPorts: {},
            async readEnvironment() { return { projectedEnvironment: { DATABASE_URL: 'postgresql://app:neighbor@localhost/neighbor' }, provenance: {} }; },
        } satisfies PluginServiceLaunchEnvironmentInputV1;
        expect(await observer.prepare(launch)).toEqual({ kind: 'unchanged' });
        const retained = await observer.prepare({ ...launch, requester: { accountId: 'bob', installationId: 'installation' } });
        try {
            expect(await kit.invokeAction(databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1), { scope }, identity))
                .toMatchObject({ targets: [] });
        } finally { if (retained.kind === 'unchanged') await retained.release?.(); }
    } finally { await kit.dispose(); }
});


it('resolves the discovered service original into a native operation and withdraws it on release', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dbw-discovered-'));
    const path = join(directory, 'selected.sqlite');
    const db = openSqliteDatabaseSync(path);
    db.exec("CREATE TABLE selected(label TEXT); INSERT INTO selected VALUES ('prepared-original');"); db.close();
    const targets = createWorktreeDatabaseTargets();
    const retained = await targets.launch.prepare({
        workspace: { id: 'selected', serverId: 'home', machineId: 'machine', rootPath: '/selected', projectKey: 'project' },
        project: { serverId: 'home', projectId: 'project' }, requester: { accountId: 'alice', installationId: 'installation' },
        serviceId: 'sqlite-app', physicalRootIdentity: '/physical/selected', executionPlacement: { mode: 'spawn', machineId: 'machine' }, assignedPorts: {},
        async readEnvironment() { return { projectedEnvironment: { DATABASE_URL: pathToFileURL(path).toString() }, provenance: {} }; },
    });
    let connection: Awaited<ReturnType<typeof targets.resolve>>['connection'] | undefined;
    try {
        const request = { identity, storage: emptyStorage, requester: 'person' as const, input: { scope } };
        const listed = await targets.list(request);
        expect(listed.targets).toHaveLength(1);
        const target = listed.targets[0]!.target;
        const input = {
            operation: 'statement.run', target, mode: 'read',
            statement: { sql: 'SELECT label FROM selected', parameters: [] },
        } satisfies Parameters<typeof targets.resolve>[0]['input'];
        // A guest kept to their own user on this computer can't reach its files through a dev server's address either.
        await expect(targets.resolve({ identity, storage: emptyStorage, requester: 'person', input, access: 'read' }))
            .rejects.toMatchObject({ code: 'database_shared_computer_refused' });
        const resolved = await targets.resolve({ identity, storage: emptyStorage, requester: 'person', input, access: 'read',
            databaseEngines: computerOwnerEngines });
        connection = resolved.connection;
        expect(resolved.descriptor).toEqual(listed.targets[0]);
        expect(await connection.execute(input)).toMatchObject({ ok: true,
            results: [{ rows: [{ cells: [{ type: 'text', value: 'prepared-original' }] }] }] });
        if (retained.kind === 'unchanged') await retained.release?.();
        // A stopped service says so (D2): the page and an agent can offer its Start instead of a generic failure.
        await expect(targets.resolve({ identity, storage: emptyStorage, requester: 'person', input, access: 'read' }))
            .rejects.toMatchObject({ code: 'database_service_stopped' });
        // Another Account still learns nothing about this Machine's services.
        await expect(targets.resolve({ identity: { ...identity, requesterAccount: { accountId: 'visitor' } }, storage: emptyStorage,
            requester: 'person', input, access: 'read' })).rejects.toMatchObject({ code: 'database_target_unavailable' });
    } finally {
        await connection?.close();
        if (retained.kind === 'unchanged') await retained.release?.();
        await rm(directory, { recursive: true, force: true });
    }
});

it('opens only the addressed SQLite file and labels it by its filename', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dbw-selected-sqlite-'));
    const path = join(directory, 'selected file.sqlite');
    const rootPath = process.platform === 'win32' ? 'C:\\selected' : '/selected';
    const selectedScope = { ...scope, workspace: { ...workspace, rootPath } };
    // A POSIX filename can contain literal backslashes and colons.
    const fileName = process.platform === 'win32' ? 'selected file.sqlite' : 'selected: local\\file.sqlite';
    const selectedPath = join(rootPath, 'data', fileName);
    const db = openSqliteDatabaseSync(path);
    db.exec("CREATE TABLE selected(label TEXT); INSERT INTO selected VALUES ('chosen-file');");
    db.close();
    const targets = createWorktreeDatabaseTargets();
    const request = { identity, storage: emptyStorage, requester: 'person' as const, access: 'read' as const, databaseEngines: computerOwnerEngines,
        worktreeEnvironment: {
            async listDotenv() { return undefined; },
            async readDotenv() { return undefined; },
            async resolveExistingFile(selected) {
                return selected.workspace.workspaceId === workspace.workspaceId && selected.projectKey === scope.projectKey
                    && selected.path === selectedPath ? path : undefined;
            },
        } satisfies WorktreeEnvironmentServiceV1,
    };
    const operation = { operation: 'statement.run' as const, mode: 'read' as const,
        statement: { sql: 'SELECT label FROM selected', parameters: [] },
        target: { ...selectedScope, source: { kind: 'sqlite_file' as const, path: selectedPath, readOnly: true as const } },
    };
    try {
        const opened = await targets.resolve({ ...request, input: operation });
        try {
            expect(opened.descriptor).toMatchObject({
                engine: 'sqlite', label: fileName, origin: { label: selectedPath }, target: operation.target,
                access: { canRead: true, canWrite: false, reason: 'database_editing_off' },
            });
            expect(JSON.stringify(opened.descriptor)).not.toContain(directory);
            expect(await opened.connection.execute(operation)).toMatchObject({ ok: true,
                results: [{ rows: [{ cells: [{ type: 'text', value: 'chosen-file' }] }] }] });
        } finally { await opened.connection.close(); }
        const write = { operation: 'statement.run' as const, target: operation.target,
            mode: 'write' as const, executionMode: 'transaction' as const,
            statements: [{ sql: "INSERT INTO selected VALUES ('unexpected')", parameters: [] }] };
        for (const requester of ['person', 'agent'] as const) {
            await expect(targets.admit({ ...request, requester, access: 'write', input: write }))
                .rejects.toMatchObject({ code: 'database_editing_off' });
        }
        await expect(targets.resolve({ ...request, access: 'write', input: write }))
            .rejects.toMatchObject({ code: 'database_editing_off' });
        await expect(targets.admit({ ...request, access: 'write', input: { ...write, target: { ...selectedScope,
            source: { kind: 'sqlite_file', path: selectedPath } } } }))
            .resolves.toMatchObject({ access: { canWrite: true } });
        await expect(targets.resolve({ ...request, input: { ...operation, target: { ...selectedScope,
            source: { kind: 'sqlite_file', path: 'absent.sqlite' } } } })).rejects.toMatchObject({ code: 'database_target_unavailable' });
        // Someone who can't use this computer's files hears that, not advice about the path.
        await expect(targets.resolve({ ...request, databaseEngines: { ...computerOwnerEngines, mayUseComputerFiles: async () => false },
            input: { ...operation, target: { ...selectedScope, source: { kind: 'sqlite_file', path: 'absent.sqlite' } } } }))
            .rejects.toMatchObject({ code: 'database_shared_computer_refused' });
        await expect(targets.resolve({ ...request, requester: 'agent', input: operation,
            identity: { ...identity, requesterAccount: { accountId: 'visitor' } } }))
            .rejects.toMatchObject({ code: 'database_target_unavailable' });
    } finally { await rm(directory, { recursive: true, force: true }); }
});

it('refuses a read-only SQLite file on another Machine, installation or Account before asking the daemon for the file', async () => {
    const targets = createWorktreeDatabaseTargets();
    const asked: unknown[] = [];
    const request = { identity, storage: emptyStorage, requester: 'agent' as const, access: 'read' as const, databaseEngines: computerOwnerEngines,
        worktreeEnvironment: {
            async listDotenv() { return undefined; },
            async readDotenv() { return undefined; },
            async resolveExistingFile(selected) { asked.push(selected); return '/never-opened.sqlite'; },
        } satisfies WorktreeEnvironmentServiceV1,
    };
    const source = { kind: 'sqlite_file' as const, path: 'app.db', readOnly: true as const };
    const read = (target: typeof scope & Readonly<{ source: typeof source }> | Record<string, unknown>) => targets.resolve({ ...request,
        input: { operation: 'statement.run', mode: 'read', statement: { sql: 'SELECT 1', parameters: [] }, target } as never });
    for (const target of [
        { ...scope, workspace: { ...workspace, machineId: 'other-machine' }, source },
        { ...scope, installationId: 'other-installation', source },
        { ...scope, accountId: 'mallory', source },
    ]) await expect(read(target)).rejects.toMatchObject({ code: 'database_target_unavailable' });
    expect(asked).toEqual([]);
});

it('stores the worktree database agent level on this Machine: Read & write (asks first) by default, set by its owner', async () => {
    const { entries: values, storage: stateful } = createMemoryDaemonStorageFixture();
    const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), diagnostic: vi.fn() };
    const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: { storage: stateful, logger } });
    const agent = { ...identity, agentCaller: true };
    try {
        const observer = kit.registration('serviceLaunchEnvironments', 'database-discovery');
        if (!observer) throw new Error('Missing database discovery contribution');
        const retained = await observer.prepare({
            workspace: { id: 'selected', serverId: 'home', machineId: 'machine', rootPath: '/selected', projectKey: 'project' },
            project: { serverId: 'home', projectId: 'project' }, requester: { accountId: 'alice', installationId: 'installation' },
            serviceId: 'postgres', physicalRootIdentity: '/physical/selected', executionPlacement: { mode: 'spawn', machineId: 'machine' }, assignedPorts: {},
            async readEnvironment() { return { projectedEnvironment: { DATABASE_URL: 'postgresql://app:secret@localhost:5432/selected' }, provenance: {} }; },
        });
        try {
            const target = { ...scope, source: { kind: 'service', serviceId: 'postgres', variable: 'DATABASE_URL' } } as const;
            const read = (who: typeof identity) => kit.invokeAction(databaseActionLocalIdV1(DATABASE_ACCESS_READ_ACTION_ID_V1), { target }, who);
            const set = (agentAccess: string, who: typeof identity = identity) =>
                kit.invokeAction(databaseActionLocalIdV1(DATABASE_ACCESS_SET_ACTION_ID_V1), { target, agentAccess }, who);
            const access = { canRead: true, canWrite: true };
            expect(await read(agent)).toEqual({ setBy: 'machine', agentAccess: 'readWriteAsk', agentAccessIsDefault: true, access });
            // Choosing "asks first" makes it the person's own rule for this database.
            expect(await set('readWriteAsk')).toEqual({ ok: true, agentAccess: 'readWriteAsk' });
            expect(await read(agent)).toEqual({ setBy: 'machine', agentAccess: 'readWriteAsk', access });
            expect(await set('readWriteNoApproval')).toEqual({ ok: true, agentAccess: 'readWriteNoApproval' });
            expect(await read(agent)).toMatchObject({ agentAccess: 'readWriteNoApproval' });
            expect(await set('none')).toEqual({ ok: true, agentAccess: 'none' });
            expect(await read(identity)).toMatchObject({ setBy: 'machine', agentAccess: 'none' });
            await expect(kit.invokeAction(databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1), { operation: 'describe', target }, agent))
                .rejects.toMatchObject({ code: 'database_agent_access_none', message: expect.stringMatching(/Agents can’t use this database/) });
            // Another person's Account never reaches this Machine-local record.
            await expect(set('read', { ...identity, requesterAccount: { accountId: 'bob' } }))
                .rejects.toMatchObject({ code: 'database_target_unavailable' });
            expect(await set('none')).toEqual({ ok: true, agentAccess: 'none' });
            expect(values.size).toBe(1);
            expect(JSON.stringify([...values])).not.toContain('secret');
        } finally { if (retained.kind === 'unchanged') await retained.release?.(); }
    } finally { await kit.dispose(); }
});

it('admits a selected network dotenv target and reuses its held demand', async () => {
    const targets = createWorktreeDatabaseTargets();
    let accessReads = 0;
    const measuredStorage = { ...storage.daemon, async get() { accessReads++; return null; } };
    const target = { ...scope, source: { kind: 'env_file', path: '.env.local', variable: 'DATABASE_URL' } } as const;
    let dotenvReads = 0;
    const request = { identity, storage: measuredStorage, requester: 'person' as const, access: 'read' as const, databaseEngines: computerOwnerEngines,
        input: { operation: 'describe' as const, target },
        // The daemon's private prepared input is a system boundary for the plugin.
        worktreeEnvironment: {
            async readDotenv() { dotenvReads++; return 'postgresql://app:private-selected@localhost/selected'; },
            async listDotenv() { return undefined; },
        } };
    await expect(targets.admit(request)).resolves.toMatchObject({ access: { canRead: true } });
    const heldRead = { ...request, input: { ...request.input, subscriptionId: 'held-demand' } };
    await expect(targets.admit(heldRead)).resolves.toMatchObject({ access: { canRead: true } });
    await expect(targets.admit(heldRead)).resolves.toMatchObject({ access: { canRead: true } });
    expect(dotenvReads).toBe(1);
    expect(accessReads).toBe(0);
    await expect(targets.admit({ ...heldRead, requester: 'agent' })).resolves.toMatchObject({ access: { canRead: true } });
    expect(accessReads).toBe(1);
});

it('reads ten eligible worktree agent levels in one batch across service and dotenv targets', async () => {
    const targets = createWorktreeDatabaseTargets();
    const service = await targets.launch.prepare({
        workspace: { ...workspace, id: workspace.workspaceId, projectKey: scope.projectKey },
        project: { serverId: workspace.serverId, projectId: scope.projectKey },
        requester: { accountId: scope.accountId, installationId: scope.installationId },
        serviceId: 'postgres', physicalRootIdentity: workspace.rootPath,
        executionPlacement: { mode: 'spawn', machineId: workspace.machineId }, assignedPorts: {},
        async readEnvironment() {
            return { projectedEnvironment: { DATABASE_URL: 'postgresql://app@localhost/service', API_URL: 'https://localhost/' }, provenance: {} };
        },
    });
    const readLengths: number[] = [];
    let pointReads = 0;
    const { storage: { daemon } } = createMemoryDaemonStorageFixture();
    const measuredStorage = { ...daemon,
        async get() { pointReads++; return null; },
        async getMany<T extends JsonValue>(keys: readonly string[]) {
            readLengths.push(keys.length);
            if (keys[0]) await daemon.set(keys[0], 'read');
            return daemon.getMany<T>(keys);
        },
    };
    try {
        const request = { input: { scope }, identity, storage: measuredStorage,
            worktreeEnvironment: {
                async readDotenv() { return undefined; },
                async listDotenv() {
                    return { filesRead: ['.env'], candidates: [
                        { path: '.env', variable: 'DATABASE_URL', value: 'postgresql://app@localhost/shadowed' },
                        ...Array.from({ length: 9 }, (_, index) => ({
                            path: '.env', variable: `DATABASE_${index}`, value: `postgresql://app@localhost/db${index}`,
                        })),
                    ] };
                },
            } };
        const result = await targets.list({ ...request, requester: 'agent' });
        expect(result.targets).toHaveLength(10);
        expect(readLengths).toEqual([10]);
        expect(pointReads).toBe(0);
        expect(result.targets[0]?.access).toMatchObject({ canRead: true, canWrite: false });
        expect(result.targets.slice(1).every(row => row.access?.canWrite)).toBe(true);
        expect((await targets.list({ ...request, requester: 'person' })).targets.every(row => row.access?.canWrite)).toBe(true);
        expect(readLengths).toEqual([10]);
        expect(pointReads).toBe(0);
    } finally { if (service.kind === 'unchanged') await service.release?.(); }
});

it('refuses a cold dotenv file URL addressed directly outside the selected checkout', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'dbw-env-file-'));
    const dbPath = join(rootPath, 'outside.sqlite');
    const target = { ...scope, workspace: { ...workspace, rootPath: join(rootPath, 'selected') },
        source: { kind: 'env_file', path: '.env.local', variable: 'DATABASE_URL' } } as const;
    try {
        await mkdir(target.workspace.rootPath);
        openSqliteDatabaseSync(dbPath).close();
        const targets = createWorktreeDatabaseTargets();
        const request = { identity, storage: emptyStorage, requester: 'person' as const, access: 'read' as const, databaseEngines: computerOwnerEngines,
            input: { operation: 'describe' as const, target },
            // The daemon's private prepared input is a system boundary for the plugin.
            worktreeEnvironment: { async readDotenv() { return pathToFileURL(dbPath).href; }, async listDotenv() { return undefined; } } };
        const [resolved, admitted] = await Promise.allSettled([
            targets.resolve(request).then(async ({ connection, descriptor }) => { await connection.close(); return descriptor; }),
            targets.admit(request),
        ]);
        const refusal = { status: 'rejected', reason: { code: 'database_target_unavailable' } };
        expect(resolved).toMatchObject(refusal);
        expect(admitted).toMatchObject(refusal);
    } finally { await rm(rootPath, { recursive: true, force: true }); }
});

it('returns the typed unavailable refusal for a missing env file variable', async () => {
    const targets = createWorktreeDatabaseTargets();
    const target = { ...scope, source: { kind: 'env_file', path: '.env.local', variable: 'MISSING_DATABASE_URL' } } as const;
    const request = { identity, storage: emptyStorage, requester: 'person' as const, access: 'read' as const, databaseEngines: computerOwnerEngines,
        input: { operation: 'describe' as const, target },
        worktreeEnvironment: { async readDotenv() { return undefined; }, async listDotenv() { return undefined; } } };
    await expect(targets.admit(request)).rejects.toMatchObject({ code: 'database_target_unavailable' });
});

it('lists private dotenv candidates for the selected checkout without starting a service', async () => {
    const secret = 'postgresql://app:private-dotenv@localhost:5432/from_file';
    const NativeURL = URL;
    let parses = 0;
    const reads: unknown[] = [];
    const targets = createWorktreeDatabaseTargets();
    const request: Parameters<typeof targets.list>[0] = { input: { scope }, identity, requester: 'person', storage: emptyStorage,
        // The daemon's prepared Project input is the plugin boundary.
        worktreeEnvironment: {
            async readDotenv() { return undefined; },
            async listDotenv(input) {
                reads.push(input);
                return { filesRead: ['.env', '.env.local'], candidates: [
                    { variable: 'DATABASE_URL', path: '.env.local', value: secret },
                    { variable: 'APP_URL', path: '.env', value: 'https://example.test' },
                    { variable: 'INVALID_URL', path: '.env', value: 'postgresql://invalid:@' },
                    { variable: 'FILE_URL', path: '.env', value: pathToFileURL(join(tmpdir(), 'outside.sqlite')).href },
                ] };
            },
        },
    };
    let release: (() => Promise<void>) | undefined;
    try {
        const list = () => targets.list(request);
        vi.stubGlobal('URL', class extends NativeURL {
            constructor(...args: ConstructorParameters<typeof NativeURL>) {
                super(...args);
                if (args[0] === secret) parses++;
            }
        });
        const result = await list().finally(() => vi.unstubAllGlobals());
        expect(parses).toBe(1);
        expect(result).toMatchObject({ targets: [{ engine: 'postgresql', target: { ...scope,
            source: { kind: 'env_file', path: '.env.local', variable: 'DATABASE_URL' } } }], completeness: { complete: true } });
        expect(JSON.stringify(result)).not.toContain(secret);
        expect(JSON.stringify(result)).not.toContain('private-dotenv');
        expect(reads).toEqual([{ workspace, projectKey: scope.projectKey }]);

        const launch = await targets.launch.prepare({
            workspace: { id: workspace.workspaceId, serverId: workspace.serverId, machineId: workspace.machineId,
                rootPath: workspace.rootPath, projectKey: scope.projectKey },
            project: { serverId: workspace.serverId, projectId: scope.projectKey },
            requester: { accountId: scope.accountId, installationId: scope.installationId },
            serviceId: 'postgres', physicalRootIdentity: workspace.rootPath,
            executionPlacement: { mode: 'spawn', machineId: workspace.machineId }, assignedPorts: {},
            async readEnvironment() { return { projectedEnvironment: { DATABASE_URL: 'postgresql://app@localhost/launched' }, provenance: {} }; },
        });
        if (launch.kind === 'unchanged') release = launch.release;
        expect(await list()).toMatchObject({ targets: [{ target: { ...scope,
            source: { kind: 'service', serviceId: 'postgres', variable: 'DATABASE_URL' } } }] });
    } finally {
        await release?.();
    }
});
