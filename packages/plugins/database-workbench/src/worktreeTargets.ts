import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCanonicalJsonSigningInput, isPluginError, PluginError, type DatabaseEnginesServiceV1, type PluginInvocationContext, type PluginServices,
    type PluginServiceLaunchEnvironmentInputV1, type PluginServiceLaunchEnvironmentRuntimeV1 } from '@happier-dev/plugin-sdk';
import { SessionStatusActionResultV1Schema } from '@happier-dev/plugin-sdk/sessions';
import type { StorageService } from '@happier-dev/plugin-sdk/storage';
import { databaseAccessRefusalMessageV1, DatabaseAgentAccessV1Schema, type DatabaseAgentAccessV1 } from '@happier-dev/plugin-sdk/database';
import { builtinDatabaseConnectionEngine, databaseConnectionScheme, databaseConnectionUrl, DatabaseConnectionUrlError, decideDatabaseAccessV1, summarizeDatabaseAccessV1 } from '@happier-dev/databases';
import type {
    DatabaseDescriptorV1,
    DatabaseOperationClassV1,
    DatabaseOperationInputV1,
    DatabaseRequesterKindV1,
    DatabaseTargetsListInputV1,
    DatabaseTargetsListResultV1,
    DatabaseWorktreeTargetV1,
} from '@happier-dev/plugin-sdk/database';
import { admitDatabaseFile, findDatabaseConnectionDescriptor, openDatabaseConnection, type DatabaseWorkbenchConnection } from './connection.js';

type WorktreeListScope = Extract<DatabaseTargetsListInputV1['scope'], { kind: 'worktree' | 'project' }>;
type WorktreeScope = Extract<WorktreeListScope, { kind: 'worktree' }>;
type Entry = Readonly<{ scope: WorktreeScope; serviceId: string; serviceName?: string; variables: readonly string[];
    readEnvironment: PluginServiceLaunchEnvironmentInputV1['readEnvironment'] }>;
type LevelStore = Pick<StorageService['daemon'], 'get' | 'set'>;
type Request = Readonly<{ identity: Pick<PluginInvocationContext, 'requesterAccount' | 'chosenMachine'>; requester: DatabaseRequesterKindV1 | undefined;
    storage: LevelStore | undefined; databaseEngines?: DatabaseEnginesServiceV1;
    worktreeEnvironment?: PluginServices['worktreeEnvironment']; signal?: AbortSignal }>;
type ListRequest = Request & Readonly<{ input: Pick<DatabaseTargetsListInputV1, 'include'> & { scope: WorktreeListScope };
    storage: (LevelStore & Pick<StorageService['daemon'], 'getMany'>) | undefined }>;
type AdmissionRequest = Request & Readonly<{ input: DatabaseOperationInputV1; access: DatabaseOperationClassV1 }>;

function unavailable(): never { throw new PluginError({ code: 'database_target_unavailable' }); }
function selectableDotenvConnectionUrl(value: string | undefined): URL | undefined {
    if (!value) return undefined;
    try {
        // Local files require a contained-file selection before the driver can open them.
        const url = databaseConnectionUrl(value);
        return builtinDatabaseConnectionEngine(url) === 'sqlite' ? undefined : url;
    } catch (error) {
        if (!(error instanceof DatabaseConnectionUrlError)) throw error;
        return undefined;
    }
}
function admittedScope(scope: WorktreeListScope, identity: Request['identity']) {
    if (!identity.requesterAccount || !identity.chosenMachine) throw new PluginError({
        code: 'plugin_service_unavailable',
        message: 'Database discovery requires the admitted Account and Machine identity. Reconnect the Machine and retry the database action.',
        details: { reason: 'database_host_identity_unavailable',
            missing: [...(!identity.requesterAccount ? ['requesterAccount'] : []), ...(!identity.chosenMachine ? ['chosenMachine'] : [])],
            recovery: 'Reconnect the Machine and retry the database action.' },
        remediation: { kind: 'retry' },
    });
    if (scope.accountId !== identity.requesterAccount.accountId
        || scope.installationId !== identity.chosenMachine.installationId) return unavailable();
    if (scope.kind === 'worktree') {
        const machine = scope.workspace.kind === 'managed' ? scope.workspace.controller : scope.workspace;
        if (machine.machineId !== identity.chosenMachine.machineId) return unavailable();
    }
    return scope;
}
/** The calling Session's checkout and Project, as the Session status owner admitted them for this requester. */
export async function readSessionWorktreeScope(context: PluginInvocationContext): Promise<WorktreeScope> {
    const { session, requesterAccount, chosenMachine } = context;
    if (!session) throw new PluginError({ code: 'database_target_unavailable',
        message: 'This lists the databases of a Session’s Project, so it works only inside a Session. Choose another scope.' });
    const status = SessionStatusActionResultV1Schema.safeParse(await context.services.actions.execute('session.status.get',
        { sessionId: session.id, includeAcceptedWorkspace: true }, { signal: context.signal }));
    const accepted = status.success && 'session' in status.data ? status.data : undefined;
    if (!accepted?.acceptedWorkspace || !accepted.acceptedProject) throw new PluginError({ code: 'database_target_unavailable',
        message: 'To list this Session’s databases, add its folder as a Project in Happier and try again.' });
    if (!requesterAccount || !chosenMachine) return unavailable();
    const { checkout } = accepted.acceptedWorkspace;
    const workspace = checkout.kind === 'managed' ? checkout : { serverId: checkout.serverId, machineId: checkout.machineId,
        workspaceId: checkout.workspaceId, rootPath: checkout.rootPath };
    return { kind: 'worktree', accountId: requesterAccount.accountId, installationId: chosenMachine.installationId,
        projectKey: accepted.acceptedProject.projectKey, workspace };
}
function scopeKey(scope: WorktreeScope): string { return createCanonicalJsonSigningInput(scope); }
function accessFacts(target: DatabaseWorktreeTargetV1, requester: Request['requester'], agentAccess: DatabaseAgentAccessV1) {
    if (!requester) throw new PluginError({ code: 'plugin_service_unavailable' });
    const editingOff = target.source.kind === 'sqlite_file' && target.source.readOnly === true;
    return { person: { mayWrite: !editingOff, editingOff }, agentAccess, requester };
}
/** P3 A1: a worktree database starts at Read & write (asks first). Until its owner chooses a level, the person's own
 * Action approvals decide; a chosen level goes to the approval applier (F10) and holds over their Allow. */
const DEFAULT_WORKTREE_AGENT_ACCESS: DatabaseAgentAccessV1 = 'readWriteAsk';
export function worktreeAccessKey(target: DatabaseWorktreeTargetV1): string {
    // Both openings honor the same Machine preference for this file.
    const { source } = target;
    const policyTarget = source.kind === 'sqlite_file' && source.readOnly
        ? { ...target, source: { kind: source.kind, path: source.path } }
        : target;
    return `worktree-access/v1/${encodeURIComponent(createCanonicalJsonSigningInput(policyTarget))}`;
}
function levelStore<T extends LevelStore>(request: Readonly<{ storage: T | undefined }>): T {
    if (!request.storage) throw new PluginError({ code: 'plugin_service_unavailable' });
    return request.storage;
}
function chosenLevel(value: unknown): DatabaseAgentAccessV1 | undefined {
    const level = DatabaseAgentAccessV1Schema.safeParse(value);
    return level.success ? level.data : undefined;
}
async function readChosenLevel(request: Request, target: DatabaseWorktreeTargetV1): Promise<DatabaseAgentAccessV1 | undefined> {
    return chosenLevel(await levelStore(request).get(worktreeAccessKey(target), { signal: request.signal }));
}
function worktreeTarget(target: DatabaseOperationInputV1['target']): DatabaseWorktreeTargetV1 {
    return target.kind === 'worktree' ? target : unavailable();
}

/** Prepared originals remain at A's private reader and expire with the existing service release. */
export function createWorktreeDatabaseTargets(): Readonly<{
    launch: PluginServiceLaunchEnvironmentRuntimeV1;
    list(request: ListRequest): Promise<DatabaseTargetsListResultV1>;
    admit(request: AdmissionRequest): Promise<Readonly<{ access: ReturnType<typeof summarizeDatabaseAccessV1> }>>;
    readAccess(request: AdmissionRequest): Promise<Readonly<{
        agentAccess: DatabaseAgentAccessV1; agentAccessIsDefault?: true; access: ReturnType<typeof summarizeDatabaseAccessV1>;
    }>>;
    /** The one writer of a worktree database's agent level, admitted for the worktree's own Account. */
    setAccess(request: Request & Readonly<{ target: DatabaseWorktreeTargetV1; agentAccess: DatabaseAgentAccessV1 }>): Promise<boolean>;
    resolve(request: AdmissionRequest): Promise<Readonly<{
        descriptor: DatabaseDescriptorV1; connection: DatabaseWorkbenchConnection;
    }>>;
}> {
    const entries = new Map<string, Entry>();
    const entryKey = (entry: Pick<Entry, 'scope' | 'serviceId'>) => createCanonicalJsonSigningInput([entry.scope, entry.serviceId]);
    async function admitTarget(request: AdmissionRequest, readsAgentLevel = false) {
        request.signal?.throwIfAborted();
        const target = worktreeTarget(request.input.target);
        const { source, ...scope } = target;
        admittedScope(scope, request.identity);
        const entry = source.kind === 'service' ? entries.get(entryKey({ scope, serviceId: source.serviceId })) : undefined;
        // A service's database exists only while the service runs (its launch environment is released when it stops).
        if (source.kind === 'service' && !entry) throw new PluginError({ code: 'database_service_stopped',
            message: 'The dev server that provides this database is stopped. Start it, then try again.' });
        if (source.kind === 'service' && !entry?.variables.includes(source.variable)) return unavailable();
        const chosen = readsAgentLevel || request.requester === 'agent' ? await readChosenLevel(request, target) : undefined;
        const agentAccess = chosen ?? DEFAULT_WORKTREE_AGENT_ACCESS;
        const level = { agentAccess, ...(chosen ? {} : { agentAccessIsDefault: true as const }) };
        const decision = decideDatabaseAccessV1({ ...accessFacts(target, request.requester, agentAccess), operation: request.access });
        if (!decision.ok) throw new PluginError({ code: decision.refusal, message: databaseAccessRefusalMessageV1(decision.refusal) });
        if (source.kind === 'sqlite_file') {
            return { target, level, async readConnectionString() {
                const file = await request.worktreeEnvironment?.resolveExistingFile?.({
                    workspace: target.workspace, projectKey: target.projectKey, path: source.path,
                });
                if (file === undefined) {
                    // A guest's lookup finds nothing in a folder they can't open; another path wouldn't help them.
                    await admitDatabaseFile('SQLite', request.databaseEngines);
                    throw new PluginError({ code: 'database_target_unavailable',
                        message: 'Happier couldn’t find or open that SQLite file in this checkout. Check the path or choose an existing file.' });
                }
                return pathToFileURL(file).href;
            } };
        }
        if (source.kind === 'env_file') {
            return { target, level, async readConnectionString() {
                const value = await request.worktreeEnvironment?.readDotenv({
                    workspace: target.workspace, projectKey: target.projectKey, path: source.path, variable: source.variable,
                });
                return selectableDotenvConnectionUrl(value) ? value : unavailable();
            } };
        }
        if (!entry) return unavailable();
        return { target, level, async readConnectionString() {
            return (await entry.readEnvironment()).projectedEnvironment[source.variable];
        } };
    }
    const descriptor = (target: DatabaseWorktreeTargetV1, connectionString: string | URL, request: Request):
        (Omit<DatabaseDescriptorV1, 'access' | 'target'> & { target: DatabaseWorktreeTargetV1 }) | undefined => {
        const { source, ...scope } = target;
        const { workspace } = scope;
        const selected = findDatabaseConnectionDescriptor(connectionString, request.databaseEngines);
        if (!selected) return undefined;
        // A service reads by its admitted name; its id (a native service's is a hash) only when it has none.
        const origin = source.kind === 'service'
            ? entries.get(entryKey({ scope, serviceId: source.serviceId }))?.serviceName ?? source.serviceId
            : source.path;
        const machine = workspace.kind === 'managed' ? workspace.controller : workspace;
        // A database is named by itself (lab dbFind/devservers "billing_dev"); where it was found reads under the name.
        const label = source.kind === 'sqlite_file' ? basename(source.path) : selected.databaseName ?? `${origin} · ${source.variable}`;
        return { target, label, ...selected, capabilities: [...selected.capabilities],
            origin: { label: origin, environment: 'development' },
            placement: { serverId: workspace.serverId, accountId: target.accountId,
                machineId: machine.machineId, installationId: target.installationId } };
    };
    const describeCandidate = (target: DatabaseWorktreeTargetV1, value: string | URL, request: Request) => {
        try {
            return descriptor(target, value, request);
        }
        catch (error) {
            // Non-database config values are not candidates; failures carry no private URL.
            if (!(error instanceof DatabaseConnectionUrlError)) throw error;
            return undefined;
        }
    };
    async function admitOperation(request: AdmissionRequest, readsAgentLevel: boolean) {
        const { level, target, readConnectionString } = await admitTarget(request, readsAgentLevel);
        // A held demand already owns its credential and validates its captured target.
        if (target.source.kind !== 'service' && request.input.subscriptionId === undefined) {
            await readConnectionString();
        }
        return { ...level, access: summarizeDatabaseAccessV1(accessFacts(target, request.requester, level.agentAccess)) };
    }
    return {
        launch: { providesWorktreeDatabaseMembers: true, async prepare(input) {
            if (!input.requester || !input.workspace.projectKey || input.executionPlacement.machineId !== input.workspace.machineId) return { kind: 'unchanged' };
            const readEnvironment = input.readDeclaredEnvironment ?? input.readEnvironment;
            const projection = await readEnvironment();
            // Keep custom database schemes eligible. Values without a URL cannot name any engine.
            const variables = Object.entries(projection.projectedEnvironment).flatMap(([variable, value]) => {
                try { databaseConnectionScheme(value); return [variable]; }
                catch (error) {
                    if (!(error instanceof DatabaseConnectionUrlError)) throw error;
                    return [];
                }
            });
            if (!variables.length) return { kind: 'unchanged' };
            const scope: WorktreeScope = { kind: 'worktree', accountId: input.requester.accountId,
                installationId: input.requester.installationId, projectKey: input.workspace.projectKey,
                workspace: { serverId: input.workspace.serverId, machineId: input.workspace.machineId,
                    workspaceId: input.workspace.id, rootPath: input.workspace.rootPath } };
            const entry: Entry = { scope, serviceId: input.serviceId, ...(input.serviceName ? { serviceName: input.serviceName } : {}),
                variables, readEnvironment };
            const key = entryKey(entry);
            entries.set(key, entry);
            return { kind: 'unchanged',
                get worktreeDatabaseMembers() {
                    return Object.entries(projection.projectedEnvironment).flatMap(([variable, value]) => {
                        try {
                            if (findDatabaseConnectionDescriptor(value)) return [{ ...scope,
                                source: { kind: 'service' as const, serviceId: entry.serviceId, variable } }];
                        } catch (error) {
                            if (!(error instanceof DatabaseConnectionUrlError)) throw error;
                        }
                        return [];
                    });
                },
                async release() { if (entries.get(key) === entry) entries.delete(key); } };
        } },
        async list(request) {
            request.signal?.throwIfAborted();
            const scope = admittedScope(request.input.scope, request.identity);
            const matching = [...entries.values()].filter(entry => scope.kind === 'project'
                ? entry.scope.accountId === scope.accountId && entry.scope.installationId === scope.installationId
                    && entry.scope.projectKey === scope.projectKey
                : scopeKey(entry.scope) === scopeKey(scope));
            const [services, dotenvScan] = await Promise.all([
              Promise.all(matching.map(async entry => {
                const projection = await entry.readEnvironment();
                return entry.variables.map(variable => {
                    const value = projection.projectedEnvironment[variable];
                    if (value === undefined) return undefined;
                    const selected = describeCandidate({ ...entry.scope,
                        source: { kind: 'service', serviceId: entry.serviceId, variable } }, value, request);
                    return selected && { variable, selected };
                });
              })),
              scope.kind === 'worktree'
                ? request.worktreeEnvironment?.listDotenv({ workspace: scope.workspace, projectKey: scope.projectKey })
                : undefined,
            ]);
            const launched = services.flat().filter(item => item !== undefined);
            const launchedVariables = new Set(launched.map(item => item.variable));
            const dotenv = scope.kind === 'worktree' && dotenvScan ?
                dotenvScan.candidates.map(({ path, variable, value }) => {
                    if (launchedVariables.has(variable)) return undefined;
                    const url = selectableDotenvConnectionUrl(value);
                    return url
                        ? describeCandidate({ ...scope, source: { kind: 'env_file', path, variable } }, url, request)
                        : undefined;
                }).filter(item => item !== undefined) : [];
            const candidates = [...launched.map(item => item.selected), ...dotenv];
            const levels = request.requester === 'agent' && candidates.length > 0
                ? await levelStore(request).getMany(candidates.map(candidate => worktreeAccessKey(candidate.target)), { signal: request.signal })
                : [];
            return { targets: candidates.map((candidate, index) => ({ ...candidate,
                access: summarizeDatabaseAccessV1(accessFacts(candidate.target, request.requester,
                    chosenLevel(levels[index]) ?? DEFAULT_WORKTREE_AGENT_ACCESS)),
            })),
                ...(dotenvScan?.unavailable?.length ? {
                    completeness: { complete: false as const, reason: 'transport_unproven' as const },
                    dotenvUnavailable: [...dotenvScan.unavailable],
                } : { completeness: { complete: true as const } }),
                ...(dotenvScan?.filesRead.length ? { dotenvFilesRead: [...dotenvScan.filesRead] } : {}),
                ...(request.input.include === 'dotenvDiscovery' && dotenvScan?.discovery ? { dotenvDiscovery: dotenvScan.discovery } : {}) };
        },
        async admit(request) {
            const { access } = await admitOperation(request, false);
            return { access };
        },
        readAccess(request) {
            return admitOperation(request, true);
        },
        async setAccess(request) {
            request.signal?.throwIfAborted();
            const { source: _source, ...targetScope } = request.target;
            admittedScope({ ...targetScope, kind: 'worktree' }, request.identity);
            if (await readChosenLevel(request, request.target) === request.agentAccess) return false;
            await levelStore(request).set(worktreeAccessKey(request.target), request.agentAccess, { signal: request.signal });
            return true;
        },
        async resolve(request) {
            const { target, readConnectionString, level } = await admitTarget(request);
            const connectionString = await readConnectionString();
            if (connectionString === undefined) return unavailable();
            try {
                const selected = descriptor(target, connectionString, request);
                if (!selected) return unavailable();
                const connection = await openDatabaseConnection({ connectionString, access: request.access,
                    signal: request.signal, databaseEngines: request.databaseEngines });
                return { descriptor: { ...selected, ...(connection.engineVersion ? { engineVersion: connection.engineVersion } : {}),
                    access: summarizeDatabaseAccessV1(accessFacts(target, request.requester, level.agentAccess)) }, connection };
            } catch (error) {
                if (target.source.kind === 'service') throw error;
                request.signal?.throwIfAborted();
                if (isPluginError(error)) throw error;
                // Unclassified driver and parser errors may contain the private file value.
                throw new PluginError({ code: 'database_target_unavailable' });
            }
        },
    };
}
