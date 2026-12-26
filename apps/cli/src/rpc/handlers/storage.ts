import type { RpcHandler, RpcHandlerContext, RpcHandlerRegistrar } from '@/api/rpc/types';
import type { StorageService, StorageServiceDeps, StorageOperationActor } from '@/storage/storageService';
import { parkWatch } from '@/daemon/lifecycle/parkWatch';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { createRpcCallError, RPC_ERROR_CODES, RpcError } from '@happier-dev/protocol/rpcErrors';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readMachineTargetedActionRpcInputV1 } from '@happier-dev/protocol/actions/actionRpcTransport';
import { isPermissionError } from '@/storage/categories/filesystem';
import {
    MachineStoragePathCapacityGetInputV1Schema, MachineStorageSummaryGetInputV1Schema, MachineStorageCategoryListInputV1Schema,
    MachineStorageSizeRefreshInputV1Schema, MachineStorageWatchInputV1Schema,
    type HappierStorageSummaryV1, type MachineStorageWatchResultV1,
    MachineStoragePileGetInputV1Schema, MachineStoragePileSetInputV1Schema,
    MachineStorageItemsCheckInputV1Schema, MachineStorageTrashMoveInputV1Schema,
    MachineStorageDeleteNowInputV1Schema, MachineStorageTrashEmptyInputV1Schema,
    MachineStorageTrashRestoreInputV1Schema,
    MachineStorageWorktreesListInputV1Schema, MachineStorageSuggestionsListInputV1Schema,
    MachineStorageSuggestionsDeclineInputV1Schema,
    MachineStorageScanStartInputV1Schema, MachineStorageScanGetInputV1Schema,
    MachineStorageScanCancelInputV1Schema, MachineStorageScanSkipInputV1Schema, MachineStorageProtectedAddInputV1Schema, MachineStorageProtectedRemoveInputV1Schema,
} from '@happier-dev/protocol/storage/storageV1';
import {
    bindMachineResourceRpcAdmission,
    sameMachineResourceRpcTarget,
    type MachineResourceRpcTarget,
} from './machineResourceRpcAdmission';
import { timeWebLatencyPhase } from '@/daemon/externalActions/webLatencyTrace';
import { buildActionExecutorContextForRpc } from './_actionDispatchAdapter';
import { MachineStorageDockerPruneInputV1Schema } from '@happier-dev/protocol/storage/storageV1';
import type { HostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import type { ActionId } from '@happier-dev/protocol/actions';
import { isExternalSessionProviderFailureError } from '@/session/external/providerOps';
import { LOCAL_HISTORY_ACTION } from '@happier-dev/protocol/actions/specs/localHistoryActionIdsV1';
import {
    LocalHistoryDueListInputV1Schema,
    LocalHistoryItemsInputV1Schema, LocalHistoryRetentionSetInputV1Schema, LocalHistorySessionsListInputV1Schema,
    LocalHistoryStatusInputV1Schema, type LocalHistorySessionRowV1,
} from '@happier-dev/protocol/storage/localHistoryV1';

export type DaemonStorageTarget = MachineResourceRpcTarget;
export type DaemonStorageRoutes = Readonly<{
    observeActionExecution?: HostActionOperationRuntime['observeExecution'];
    target: () => DaemonStorageTarget | null;
    getService: (target: DaemonStorageTarget) => Promise<StorageService>;
    readOwnSessionIds: (accountId: string) => Promise<ReadonlySet<string>> | ReadonlySet<string>;
    reconcileTarget: () => void;
    dispose: () => void;
}>;

const sameTarget = sameMachineResourceRpcTarget;

export function createDaemonStorageRoutes(input: Readonly<{
    target: DaemonStorageRoutes['target'];
    deps: (target: DaemonStorageTarget) => StorageServiceDeps | Promise<StorageServiceDeps>;
    readOwnSessionIds: DaemonStorageRoutes['readOwnSessionIds'];
}>): DaemonStorageRoutes {
    type Owner = { target: DaemonStorageTarget; service: Promise<StorageService>; constructed?: StorageService };
    let owner: Owner | undefined;
    let disposed = false;
    const isCurrentOwner = (current: Owner) => !disposed && owner === current && sameTarget(input.target(), current.target);
    const retire = () => {
        const prior = owner;
        owner = undefined;
        if (prior?.constructed) prior.constructed.dispose();
        else if (prior) void prior.service.then(service => service.dispose(), () => {});
    };
    return {
        target: input.target,
        readOwnSessionIds: input.readOwnSessionIds,
        reconcileTarget() {
            if (owner && !sameTarget(input.target(), owner.target)) retire();
        },
        getService(target) {
            if (disposed || !sameTarget(input.target(), target)) return Promise.reject(new RpcError('Machine access denied', RPC_ERROR_CODES.FORBIDDEN));
            if (owner && !sameTarget(owner.target, target)) retire();
            if (!owner) {
                // Publish the owner before its queued initializer can run; never
                // capture a promise that is still inside its own assignment.
                const current: Owner = { target, service: Promise.resolve().then(async () => {
                    if (!isCurrentOwner(current)) throw new RpcError('Machine access denied', RPC_ERROR_CODES.FORBIDDEN);
                    const { createStorageService } = await import('@/storage/storageService');
                    if (!isCurrentOwner(current)) throw new RpcError('Machine access denied', RPC_ERROR_CODES.FORBIDDEN);
                    const deps = await input.deps(target);
                    if (!isCurrentOwner(current)) throw new RpcError('Machine access denied', RPC_ERROR_CODES.FORBIDDEN);
                    const created = createStorageService(deps);
                    if (!isCurrentOwner(current)) {
                        created.dispose();
                        throw new RpcError('Machine access denied', RPC_ERROR_CODES.FORBIDDEN);
                    }
                    current.constructed = created;
                    try { await created.initialize(); }
                    catch (error) {
                        created.dispose();
                        if (!isCurrentOwner(current)) {
                            throw new RpcError('Machine access denied', RPC_ERROR_CODES.FORBIDDEN);
                        }
                        throw error;
                    }
                    if (!isCurrentOwner(current)) {
                        created.dispose();
                        throw new RpcError('Machine access denied', RPC_ERROR_CODES.FORBIDDEN);
                    }
                    return created;
                }) };
                owner = current;
                void current.service.catch(() => { if (owner === current) owner = undefined; });
            }
            return owner.service;
        },
        dispose() { disposed = true; retire(); },
    };
}

/** Recipients receive machine capacity and Happier totals, never another Account's paths or work. */
function projectSummary(summary: HappierStorageSummaryV1, canManage: boolean): HappierStorageSummaryV1 {
    if (canManage) return summary;
    const { scanShortcuts, docker, agentSessionsAvailable, ...shared } = summary;
    return { ...shared, categories: [], suggestionsTop: [],
        volumes: summary.volumes.map(volume => ({ ...volume, trashBytes: 0 })),
        pile: summary.pile, trash: { count: 0, allocatedBytes: 0 },
        wholeDisk: { enabled: false, scans: [] } };
}

function projectLocalHistoryRows<T extends Readonly<{ rows: LocalHistorySessionRowV1[] }>>(
    result: T, actor: StorageOperationActor,
): T {
    if (actor.accountId === actor.custodianAccountId) return result;
    // Link lookup uses the daemon's custodian Account credentials. Manage
    // admits the native Machine records, but does not grant that Account's Sessions.
    return { ...result, rows: result.rows.map(({ externalSource: _externalSource, ...row }) => ({ ...row, linkedSessionId: null })) };
}

async function callStorageOwner<T>(invoke: () => Promise<T>, beforeDisclosure: () => Promise<void>): Promise<T> {
    try { return await invoke(); }
    catch (error) {
        if (isExternalSessionProviderFailureError(error)) throw new RpcError(error.code, error.code);
        if (typeof error === 'object' && error !== null && 'code' in error
            && typeof error.code === 'string' && error.code.startsWith('local_history_')) {
            throw new RpcError(error.code, error.code);
        }
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'unauthorized') {
            throw new RpcError('Machine access denied', RPC_ERROR_CODES.FORBIDDEN);
        }
        if (isPermissionError(error)) {
            // Catalog sizing and Trash manifests reach the same filesystem boundary.
            // Classify once here, preserving the native cause without its private path.
            throw new RpcError('Permission denied accessing storage. Restore the daemon user’s access to that volume, then retry.',
                'storage_permission_denied', projectActionFailureCauseV1(error, 'storage.owner'));
        }
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'policy_unavailable') {
            throw new RpcError('Storage policy is unavailable', error.code);
        }
        if (typeof error === 'object' && error !== null && 'code' in error
            && (error.code === 'storage_whole_disk_disabled' || error.code === 'disabled')) {
            // The scan runner can observe opt-out after the service's initial
            // policy check. Both paths carry the same public Storage refusal.
            throw new RpcError('Whole-disk scan disabled', 'storage_whole_disk_disabled');
        }
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'storage_scan_unavailable') {
            throw new RpcError('Scan unavailable', error.code);
        }
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'storage_item_not_collectable') {
            throw new RpcError('Storage item cannot be collected; use the reference from the served storage view', error.code);
        }
        throw error;
    }
    finally { await timeWebLatencyPhase('storage.rpc.disclosure', beforeDisclosure); }
}

export function registerDaemonStorageRpcHandlers(rpc: RpcHandlerRegistrar, options: DaemonStorageRoutes): void {
    options.reconcileTarget();
    const register = (method: string, handler: RpcHandler<unknown, unknown>) =>
        rpc.registerHandler(method, (raw, context) => handler(readMachineTargetedActionRpcInputV1(raw), context));
    const admission = (request: Readonly<{ serverId?: string; machineId: string }>, context?: RpcHandlerContext, manageOnly = false) =>
        bindMachineResourceRpcAdmission({ request, context, readTarget: options.target, manageOnly });
    async function readActor(access: ReturnType<typeof admission>, context?: RpcHandlerContext, effect = false): Promise<StorageOperationActor> {
        // Session/Account custody is immutable within this admission. Nested effect
        // hooks still check target retirement and the Storage owner's live path facts.
        let sessionIds: ReadonlySet<string> | undefined;
        if (!access.canManage) {
            sessionIds = new Set(await options.readOwnSessionIds(access.accountId));
            await access.assertCurrent();
        }
        const assertLocal = effect ? access.assertTarget : access.assertCurrent;
        return { accountId: access.accountId,
            kind: context?.callerAuthority === 'present_user' && !context.sessionActionOrigin ? 'person' : 'agent',
            custodianAccountId: access.target.custodianAccountId,
            ...(sessionIds ? { sessionIds } : {}),
            assertCurrent: assertLocal,
            assertCurrentAuthority: assertLocal,
        };
    }
    register(RPC_METHODS.DAEMON_STORAGE_PATH_CAPACITY_GET, async (raw, context) => {
        const request = MachineStoragePathCapacityGetInputV1Schema.parse(raw);
        const access = admission(request, context, true);
        return callStorageOwner(async () => {
            const service = await options.getService(access.target);
            return service.capacityForPath(request.path);
        }, access.assertCurrent);
    });
    register(RPC_METHODS.DAEMON_STORAGE_SUMMARY_GET, async (raw, context) => {
        const request = MachineStorageSummaryGetInputV1Schema.parse(raw);
        const access = admission(request, context);
        const summary = await callStorageOwner(async () => {
            const [actor, service] = await Promise.all([
                timeWebLatencyPhase('storage.rpc.actor', () => readActor(access, context)),
                timeWebLatencyPhase('storage.rpc.service', () => options.getService(access.target)),
            ]);
            return timeWebLatencyPhase('storage.service.summary', () => service.summary({ actor, signal: context?.signal,
                ...(access.canManage ? { context: buildActionExecutorContextForRpc({ ...context,
                    actionId: 'machines.storage.summary.get', serverId: access.target.serverId }) } : {}) }));
        }, access.assertCurrent);
        return projectSummary(summary, access.canManage);
    });
    register(RPC_METHODS.DAEMON_STORAGE_CATEGORY_LIST, async (raw, context) => {
        const request = MachineStorageCategoryListInputV1Schema.parse(raw);
        const access = admission(request, context, request.categoryId !== 'sessionFolders' && request.categoryId !== 'trash');
        const result = await callStorageOwner(async () => {
            const [actor, service] = await Promise.all([
                timeWebLatencyPhase('storage.rpc.actor', () => readActor(access, context)),
                timeWebLatencyPhase('storage.rpc.service', () => options.getService(access.target)),
            ]);
            if (request.storageOpen && request.categoryId !== 'trash') await service.waitForActiveMeasurement(context?.signal);
            return timeWebLatencyPhase('storage.service.category-list', () => service.categoryList(request.categoryId, { actor, signal: context?.signal, cursor: request.cursor,
                assertCurrent: actor.assertCurrent, ...(actor.sessionIds ? { sessionIds: actor.sessionIds } : {}) }));
        }, access.assertCurrent);
        return result;
    });
    register(RPC_METHODS.DAEMON_STORAGE_SIZE_REFRESH, async (raw, context) => {
        const request = MachineStorageSizeRefreshInputV1Schema.parse(raw);
        const access = admission(request, context, true);
        const summary = await callStorageOwner(async () => {
            const [actor, service] = await Promise.all([
                readActor(access, context),
                options.getService(access.target),
            ]);
            return service.refresh({ actor, categoryId: request.categoryId, signal: context?.signal,
                context: buildActionExecutorContextForRpc({ ...context, actionId: 'machines.storage.size.refresh',
                    serverId: access.target.serverId }) });
        }, access.assertCurrent);
        return summary;
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_STORAGE_WATCH, async (raw: unknown, context) => {
        const request = MachineStorageWatchInputV1Schema.parse(raw);
        const access = admission(request, context);
        const signal = context?.signal;
        return callStorageOwner(async (): Promise<MachineStorageWatchResultV1> => {
            const [actor, service] = await Promise.all([
                readActor(access, context), options.getService(access.target),
            ]);
            const releaseHistory = access.canManage && request.agentSessions ? await service.retainAgentSessionsView(signal) : undefined;
            try {
                await access.assertCurrent();
                const cursor = request.sinceRevision ?? service.revision();
                const storageOpen = request.storageOpen === true;
                const opening = request.sinceRevision === undefined;
                const measured = await service.waitForWatchMeasurement(storageOpen, opening, signal);
                // Acknowledge a clean opening before parking subsequent watches on their cursor.
                if (measured || (storageOpen && opening)) {
                    return { changed: true, summary: projectSummary(await service.summary({ actor, signal }), access.canManage) };
                }
                const parked = await parkWatch({
                    isNewer: () => service.revision() !== cursor,
                    read: async () => {
                        await service.waitForWatchMeasurement(storageOpen, false, signal);
                        return service.summary({ actor, signal });
                    },
                    subscribe: service.subscribe, signal,
                });
                if (!parked.changed) return { changed: false };
                return { changed: true, summary: projectSummary(await parked.snapshot, access.canManage) };
            } catch (error) {
                if (signal?.aborted) return { changed: false };
                throw error;
            } finally { releaseHistory?.(); }
        }, access.assertCurrent);
    });
    function registerOperation<I extends Readonly<{ serverId?: string; machineId: string; skipCleanup?: boolean; storageOpen?: true }>, O>(
        method: string, requestSchema: Readonly<{ parse(raw: unknown): I }>,
        invoke: (service: StorageService, request: I, options: Readonly<{ actor: StorageOperationActor; signal?: AbortSignal }>) => Promise<O>,
        manageOnly = false, effect = false, removalActionId?: ActionId,
    ) {
        register(method, async (raw, context) => {
            const request = requestSchema.parse(raw);
            const access = admission(request, context, manageOnly);
            const result = await callStorageOwner(async () => {
                const [actor, service] = await Promise.all([
                    timeWebLatencyPhase('storage.rpc.actor', () => readActor(access, context, effect)),
                    timeWebLatencyPhase('storage.rpc.service', () => options.getService(access.target)),
                ]);
                if (effect) await access.assertCurrent();
                // This dispatch accepts the daemon operation. Closing a sheet or transport
                // cannot cancel an accepted cleanup; its owner keeps local safety and custody checks.
                if (removalActionId && options.observeActionExecution && context) {
                    const [{ runHostActionOperation }, { requireProjectCheckoutRemovalOperation }] = await Promise.all([
                        import('@/daemon/actionOperations/createHostActionOperationRuntime'),
                        import('@/workspaces/projectSetup/projectCheckoutRemoval'),
                    ]);
                    const actionContext = buildActionExecutorContextForRpc({ ...context, actionId: removalActionId,
                        serverId: access.target.serverId });
                    const outcome = await runHostActionOperation(options.observeActionExecution, {
                        actionId: removalActionId, input: request, context: actionContext,
                        execute: async current => ({ ok: true, result: await invoke(service, request, { actor: { ...actor,
                            removalContext: { ingress: context, context: current, operation: requireProjectCheckoutRemovalOperation(current),
                                skipCleanup: request.skipCleanup === true },
                        } }) }),
                    }, context);
                    if (!outcome.ok) throw createRpcCallError(outcome);
                    return outcome.result;
                }
                if (request.storageOpen) await service.waitForActiveMeasurement(context?.signal);
                return invoke(service, request, { actor, ...(effect ? {} : { signal: context?.signal }) });
            }, effect ? access.assertTarget : access.assertCurrent);
            return result;
        });
    }
    async function requireLocalHistory(service: StorageService) {
        const history = await service.localHistory?.();
        if (!history) throw new RpcError('Local history is unavailable', 'local_history_unavailable');
        return history;
    }
    registerOperation(LOCAL_HISTORY_ACTION.status, LocalHistoryStatusInputV1Schema,
        async (service, request, { signal }) => (await requireLocalHistory(service)).status(request, signal), true);
    registerOperation(LOCAL_HISTORY_ACTION.due, LocalHistoryDueListInputV1Schema,
        async (service, request, { actor, signal }) =>
            projectLocalHistoryRows(await (await requireLocalHistory(service)).due(request, signal), actor), true);
    registerOperation(LOCAL_HISTORY_ACTION.list, LocalHistorySessionsListInputV1Schema,
        async (service, request, { actor, signal }) =>
            projectLocalHistoryRows(await (await requireLocalHistory(service)).list(request, signal), actor), true);
    registerOperation(LOCAL_HISTORY_ACTION.keep, LocalHistoryItemsInputV1Schema,
        async (service, request, { signal }) => (await requireLocalHistory(service)).keep(request, signal), true, true);
    registerOperation(LOCAL_HISTORY_ACTION.letGo, LocalHistoryItemsInputV1Schema,
        async (service, request, { signal }) => (await requireLocalHistory(service)).letGo(request, signal), true, true);
    registerOperation(LOCAL_HISTORY_ACTION.setRetention, LocalHistoryRetentionSetInputV1Schema,
        async (service, request) => {
            if (request.days !== 'never' && request.expectedCurrentDays === undefined) {
                throw new RpcError('Review the current retention period first', 'local_history_retention_review_required');
            }
            return (await requireLocalHistory(service)).setRetention(request);
        }, true, true);

    registerOperation(RPC_METHODS.DAEMON_STORAGE_PILE_GET, MachineStoragePileGetInputV1Schema,
        (service, _request, operation) => service.pileGet(operation));
    registerOperation(RPC_METHODS.DAEMON_STORAGE_PILE_SET, MachineStoragePileSetInputV1Schema,
        (service, request, operation) => service.pileSet(request, operation), false, true);
    registerOperation(RPC_METHODS.DAEMON_STORAGE_ITEMS_CHECK, MachineStorageItemsCheckInputV1Schema,
        (service, request, operation) => service.itemsCheck(request.refs, operation));
    registerOperation(RPC_METHODS.DAEMON_STORAGE_TRASH_MOVE, MachineStorageTrashMoveInputV1Schema,
        (service, request, operation) => service.trashMove(request, operation), false, true, 'machines.storage.trash.move');
    registerOperation(RPC_METHODS.DAEMON_STORAGE_DELETE_NOW, MachineStorageDeleteNowInputV1Schema,
        (service, request, operation) => service.deleteNow(request, operation), false, true, 'machines.storage.deleteNow');
    register(RPC_METHODS.DAEMON_STORAGE_DOCKER_PRUNE, async (raw, context) => {
        const request = MachineStorageDockerPruneInputV1Schema.parse(raw);
        const access = admission(request, context, true);
        const result = await callStorageOwner(async () => {
            const [actor, service] = await Promise.all([
                readActor(access, context, true),
                options.getService(access.target),
            ]);
            await access.assertCurrent();
            const actionContext = buildActionExecutorContextForRpc({ ...context, actionId: 'machines.storage.docker.prune',
                serverId: access.target.serverId });
            if (!options.observeActionExecution) return { kind: 'unsupported' as const, reason: 'native_runtime_unavailable' as const,
                removed: [], kept: [] };
            const { runHostActionOperation } = await import('@/daemon/actionOperations/createHostActionOperationRuntime');
            const outcome = await runHostActionOperation(options.observeActionExecution, {
                actionId: 'machines.storage.docker.prune', input: request, context: actionContext,
                execute: async current => ({ ok: true, result: await service.dockerPrune(request, { actor, context: current }) }),
            }, context);
            if (!outcome.ok) throw new RpcError(outcome.error, outcome.errorCode);
            return outcome.result;
        }, access.assertTarget);
        return result;
    });
    registerOperation(RPC_METHODS.DAEMON_STORAGE_TRASH_EMPTY, MachineStorageTrashEmptyInputV1Schema,
        (service, request, operation) => service.trashEmpty(request, operation), false, true);
    registerOperation(RPC_METHODS.DAEMON_STORAGE_TRASH_RESTORE, MachineStorageTrashRestoreInputV1Schema,
        (service, request, operation) => service.trashRestore(request, operation), false, true);
    registerOperation(RPC_METHODS.DAEMON_STORAGE_WORKTREES_LIST, MachineStorageWorktreesListInputV1Schema,
        (service, request, operation) => service.worktreesList(request, operation), true);
    registerOperation(RPC_METHODS.DAEMON_STORAGE_SUGGESTIONS_LIST, MachineStorageSuggestionsListInputV1Schema,
        (service, request, operation) => service.suggestionsList(request, operation), true);
    registerOperation(RPC_METHODS.DAEMON_STORAGE_SUGGESTIONS_DECLINE, MachineStorageSuggestionsDeclineInputV1Schema,
        (service, request, operation) => service.suggestionsDecline(request, operation), true, true);
    registerOperation(RPC_METHODS.DAEMON_STORAGE_SCAN_START, MachineStorageScanStartInputV1Schema,
        (service, request, operation) => service.scanStart(request, operation), true, true);
    registerOperation(RPC_METHODS.DAEMON_STORAGE_SCAN_GET, MachineStorageScanGetInputV1Schema,
        (service, request, operation) => service.scanGet(request, operation), true);
    registerOperation(RPC_METHODS.DAEMON_STORAGE_SCAN_CANCEL, MachineStorageScanCancelInputV1Schema,
        (service, request, operation) => service.scanCancel(request, operation), true, true);
    registerOperation(RPC_METHODS.DAEMON_STORAGE_SCAN_SKIP, MachineStorageScanSkipInputV1Schema,
        (service, request, operation) => service.scanSkip(request, operation), true, true);
    registerOperation(RPC_METHODS.DAEMON_STORAGE_PROTECTED_ADD, MachineStorageProtectedAddInputV1Schema,
        (service, request, operation) => service.protectedAdd(request, operation), true, true);
    registerOperation(RPC_METHODS.DAEMON_STORAGE_PROTECTED_REMOVE, MachineStorageProtectedRemoveInputV1Schema,
        (service, request, operation) => service.protectedRemove(request, operation), true, true);
}
