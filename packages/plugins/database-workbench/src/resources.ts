import { isPluginError, PluginError, type JsonValue } from '@happier-dev/plugin-sdk';
import { readUnexpectedActionErrorDiagnosticV1 } from '@happier-dev/plugin-sdk/errors';
import type { PluginDynamicResourceInvocationOptionsV1, PluginDynamicResourceRuntime } from '@happier-dev/plugin-sdk/resources';
import type { SecretsService } from '@happier-dev/plugin-sdk/secrets';
import {
    DatabaseDescribeInputV1Schema,
    type DatabaseAgentAccessV1,
    type DatabaseDescribeInputV1,
    type DatabaseDescriptorV1,
    type DatabaseFindingObservationV1,
    type DatabaseOperationInputV1,
    type DatabaseOperationClassV1,
    type DatabaseOperationResultV1,
    type DatabaseRelationV1,
    type DatabaseWorktreeTargetV1,
} from '@happier-dev/plugin-sdk/database';
import type { DatabaseDemandSnapshotV1, DatabaseOwnWriteV1 } from '@happier-dev/database-protocol';
import { executeDatabaseWorkbenchOperation, type DatabaseWorkbenchConnection } from './connection.js';
import { projectDatabaseDescriptor } from './descriptor.js';
import { isOneTimeConnectionTarget, workbenchTargetKey } from './targetIdentity.js';
import { pendingOneTimeConnectionDemand } from './connectionDemand.js';
import { projectCommittedDatabaseWrite } from './writeAudit.js';
import { worktreeAccessKey } from './worktreeTargets.js';

export type DatabaseWorktreeAccessChange = Readonly<{ target: DatabaseWorktreeTargetV1; agentAccess: DatabaseAgentAccessV1 }>;

export { DATABASE_CONNECTION_RESOURCE_ID_V1 } from '@happier-dev/database-protocol';

export type DatabaseDemandResolver = (input: Readonly<{
    input: DatabaseDescribeInputV1;
    access: DatabaseOperationClassV1;
    verify?: true;
    requesterAccount: Readonly<{ accountId: string }>;
    secrets?: Pick<SecretsService, 'readSavedSecret'>;
    signal: AbortSignal;
}> & Pick<PluginDynamicResourceInvocationOptionsV1, 'chosenMachine' | 'daemonStorage' | 'accountStorage' | 'agentCaller' | 'authority' | 'deploymentDatabases' | 'databaseEngines' | 'worktreeEnvironment'>)
    => Promise<Readonly<{ descriptor: DatabaseDescriptorV1; connection: Pick<DatabaseWorkbenchConnection, 'execute' | 'close' | 'normalizeStatementShape'> }>>;

/** Private result of invoking the selected connection, including its admitted placement. */
export type DatabaseOperationExecution = Readonly<{
    result: DatabaseOperationResultV1;
    sourceScope: DatabaseFindingObservationV1['sourceScope'];
    cleanupFailureCode?: string;
    writeAudit?: Readonly<Record<string, JsonValue>>;
}>;

export type DatabaseWriteDemand = Readonly<{ write: DatabaseOperationInputV1 }>;

export type DatabaseStatisticsEnabled = Readonly<{ target: DatabaseOperationInputV1['target']; statisticsEnabled: true }>;

function unavailable(): never {
    throw new PluginError({ code: 'plugin_resource_producer_placement_unavailable' });
}

/** The Resource host owns this producer's Account, exact surface and lifetime. */
export function createDatabaseConnectionResourceRuntime(options: Readonly<{
    resolve: DatabaseDemandResolver;
}>): PluginDynamicResourceRuntime {
    return {
        read: unavailable,
        observe: unavailable,
        async createProducer(context) {
            const { requesterAccount, secrets } = context;
            if (context.context.kind !== 'surface' || !requesterAccount || (!secrets && !context.deploymentDatabases)) {
                throw new PluginError({ code: 'plugin_resource_demand_unavailable' });
            }
            const input = DatabaseDescribeInputV1Schema.parse(context.context.launchInput);
            if (input.oneTimeConnection) throw new PluginError({ code: 'database_target_unavailable' });
            const oneTimeTarget = isOneTimeConnectionTarget(input.target);
            let oneTimeConnection: DatabaseDescribeInputV1['oneTimeConnection'];
            const targetKey = workbenchTargetKey(input.target);
            const accessKey = input.target.kind === 'worktree' ? worktreeAccessKey(input.target) : undefined;
            const open = (access: DatabaseOperationClassV1 = 'read', credential = oneTimeConnection,
                signal = context.signal, verify?: true) => options.resolve({
                input: credential === undefined ? input : { ...input, oneTimeConnection: credential },
                access, requesterAccount, signal,
                ...(secrets ? { secrets } : {}),
                ...(verify ? { verify } : {}),
                ...(context.accountStorage ? { accountStorage: context.accountStorage } : {}),
                ...(context.chosenMachine ? { chosenMachine: context.chosenMachine } : {}),
                ...(context.daemonStorage ? { daemonStorage: context.daemonStorage } : {}),
                ...(context.deploymentDatabases ? { deploymentDatabases: context.deploymentDatabases } : {}),
                ...(context.databaseEngines ? { databaseEngines: context.databaseEngines } : {}),
                ...(context.worktreeEnvironment ? { worktreeEnvironment: context.worktreeEnvironment } : {}),
                ...(context.agentCaller === undefined ? {} : { agentCaller: context.agentCaller }),
                ...(context.authority ? { authority: context.authority } : {}),
            }).then(({ descriptor, connection }) => ({ descriptor: projectDatabaseDescriptor(descriptor), connection }));
            let opening = oneTimeTarget ? undefined : open();
            let connecting: Promise<void> | undefined;
            // The driver ends a held session after a cancelled statement or a lost database, and
            // an ended session refuses before sending anything. A demand then runs on a fresh one.
            let session = opening;
            let disposed = false;
            let primaryOperations = 0;
            let statisticsConnection: ReturnType<typeof open> | undefined;
            function openStatisticsConnection() {
                // Activity reads lock waits while the primary connection is busy.
                return statisticsConnection ??= open().catch(error => {
                    statisticsConnection = undefined;
                    throw error;
                });
            }
            // Publish the producer before opening so notifications can match its target immediately.
            void opening?.catch(() => {});
            let ownWriteRevision = 0;
            let statisticsRevision: number | undefined;
            let worktreeAgentAccess: DatabaseAgentAccessV1 | undefined;
            // A level-triggered observer may skip snapshots. A consecutive revision
            // identifies one relation. A gap asks the reader to refresh the target.
            let lastRelationWrite: { relation: DatabaseRelationV1; revision: number } | undefined;
            let invalidate: (() => void) | undefined;
            return {
                async read() {
                    if (!opening) return JSON.stringify(pendingOneTimeConnectionDemand);
                    const { descriptor } = await opening;
                    const snapshot: DatabaseDemandSnapshotV1 = { descriptor, ownWriteRevision,
                        relationRevisions: lastRelationWrite ? [lastRelationWrite] : [],
                        ...(worktreeAgentAccess === undefined ? {} : { worktreeAgentAccess }),
                        ...(statisticsRevision === undefined ? {} : { statisticsRevision }) };
                    return JSON.stringify(snapshot);
                },
                async observe(callback: () => void) {
                    await opening;
                    invalidate = callback;
                    return { dispose() { if (invalidate === callback) invalidate = undefined; } };
                },
                async invoke(operand: JsonValue, invocation: Readonly<{ signal: AbortSignal }>) {
                    // Same-plugin invokeDemand carries the input already admitted by the Action's inputSchema.
                    const request = operand as DatabaseOperationInputV1 | DatabaseWriteDemand;
                    const write = 'write' in request;
                    const operation = write ? request.write : request;
                    if (workbenchTargetKey(operation.target) !== targetKey) {
                        throw new PluginError({ code: 'database_demand_target_mismatch' });
                    }
                    const credential = operation.oneTimeConnection;
                    if (credential) {
                        if (operation.operation !== 'describe' || !oneTimeTarget || disposed || opening || connecting) {
                            throw new PluginError({ code: 'database_target_unavailable' });
                        }
                        connecting = (async () => {
                            const connected = await open('read', credential, invocation.signal, true);
                            if (disposed || invocation.signal.aborted) {
                                await connected.connection.close().catch(() => {});
                                throw new PluginError({ code: 'database_target_unavailable' });
                            }
                            oneTimeConnection = credential;
                            opening = session = Promise.resolve(connected);
                            invalidate?.();
                        })();
                        try { await connecting; }
                        finally { connecting = undefined; }
                    }
                    if (!opening || !session || (oneTimeTarget && disposed)) {
                        throw new PluginError({ code: 'database_target_unavailable' });
                    }
                    const { descriptor } = await opening;
                    const { serverId, machineId } = descriptor.placement;
                    const sourceScope = { serverId, machineId };
                    if (write) {
                        if (!oneTimeConnection) throw new PluginError({ code: 'database_target_unavailable' });
                        const { connection } = await open('write', oneTimeConnection, invocation.signal);
                        let result: DatabaseOperationResultV1;
                        let writeAudit: DatabaseOperationExecution['writeAudit'];
                        let cleanupFailureCode: string | undefined;
                        try {
                            result = await connection.execute(operation, invocation.signal);
                            writeAudit = projectCommittedDatabaseWrite(operation, result, connection);
                        } finally {
                            try { await connection.close(); }
                            catch (error) { cleanupFailureCode = readUnexpectedActionErrorDiagnosticV1(error).errorCode ?? 'action_failed'; }
                        }
                        return { result, sourceScope, ...(writeAudit ? { writeAudit } : {}),
                            ...(cleanupFailureCode ? { cleanupFailureCode } : {}) } satisfies DatabaseOperationExecution;
                    }
                    if (operation.operation === 'describe') {
                        return { result: { ok: true, operation: 'describe', descriptor }, sourceScope } satisfies DatabaseOperationExecution;
                    }
                    const statistics = operation.operation === 'stats.read' && descriptor.engine !== 'sqlite'
                        && (operation.request.group === 'indexAdvice'
                            || (operation.request.group === 'activity' && primaryOperations > 0))
                        ? openStatisticsConnection() : undefined;
                    const held = session;
                    if (!statistics) primaryOperations++;
                    try {
                        const { connection: executionConnection, descriptor: executionDescriptor } = await (statistics ?? held);
                        let result = await executeDatabaseWorkbenchOperation(executionDescriptor, executionConnection, operation, invocation.signal);
                        let cleanupFailureCode: string | undefined;
                        if (!statistics && !disposed && !result.ok && result.code === 'database_connection_unavailable') {
                            if (session === held) {
                                session = open();
                                void session.catch(() => {});
                                try { await executionConnection.close(); }
                                catch (error) { cleanupFailureCode = readUnexpectedActionErrorDiagnosticV1(error).errorCode ?? 'action_failed'; }
                            }
                            const replacement = session;
                            // Keep the ended session available for another reopen, but surface this attempt's owner refusal.
                            const fresh = await replacement.catch(error => {
                                if (session === replacement) session = held;
                                if (!isPluginError(error)) return undefined;
                                if (!cleanupFailureCode) throw error;
                                throw new PluginError({ ...error.data, diagnostics: [
                                    ...(error.data.diagnostics ?? []),
                                    { code: cleanupFailureCode, severity: 'warning', message: 'Database connection cleanup failed' },
                                ] });
                            });
                            if (fresh && !disposed) {
                                result = await executeDatabaseWorkbenchOperation(fresh.descriptor, fresh.connection, operation, invocation.signal);
                            }
                        }
                        if (statistics && statisticsConnection === statistics && !result.ok && result.code === 'database_connection_unavailable') {
                            // This driver session has ended. The next demand can open a fresh one.
                            statisticsConnection = undefined;
                            try { await executionConnection.close(); }
                            catch (error) { cleanupFailureCode = readUnexpectedActionErrorDiagnosticV1(error).errorCode ?? 'action_failed'; }
                        }
                        return { result, sourceScope,
                            ...(cleanupFailureCode ? { cleanupFailureCode } : {}) } satisfies DatabaseOperationExecution;
                    } finally {
                        if (!statistics) primaryOperations--;
                    }
                },
                notify(operand: JsonValue) {
                    // Same-plugin notifications carry the admitted target and the result of the write.
                    const change = operand as DatabaseOwnWriteV1 | DatabaseWorktreeAccessChange | DatabaseStatisticsEnabled;
                    if ('agentAccess' in change) {
                        if (accessKey === undefined || worktreeAccessKey(change.target) !== accessKey) return;
                        worktreeAgentAccess = change.agentAccess;
                        invalidate?.();
                        return;
                    }
                    if (workbenchTargetKey(change.target) !== targetKey) return;
                    if ('statisticsEnabled' in change) {
                        statisticsRevision = (statisticsRevision ?? 0) + 1;
                    } else if (change.relation) {
                        lastRelationWrite = { relation: change.relation, revision: (lastRelationWrite?.revision ?? 0) + 1 };
                    } else {
                        ownWriteRevision++;
                        lastRelationWrite = undefined;
                    }
                    invalidate?.();
                },
                async dispose() {
                    disposed = true;
                    oneTimeConnection = undefined;
                    invalidate = undefined;
                    await connecting?.catch(() => {});
                    lastRelationWrite = undefined;
                    await Promise.all([...new Set([opening, session, statisticsConnection])].map(async pending => {
                        const opened = await pending?.catch(() => undefined);
                        await opened?.connection.close();
                    }));
                },
            };
        },
    };
}
