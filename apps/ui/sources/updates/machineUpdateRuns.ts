import * as React from 'react';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpc/errors';

import { getInstallablesRegistryEntries } from '@/capabilities/installablesRegistry';
import { buildMachineUpdateFactsRequest } from '@/capabilities/requests';
import { prefetchMachineCapabilities } from '@/hooks/server/useMachineCapabilitiesCache';
import { createMachineUpdateFactsCacheInputKey, MACHINE_UPDATE_FACTS_CACHE_SALT } from './machineUpdateFacts';
import { machineCapabilitiesInvoke, type MachineCapabilitiesInvokeResult } from '@/sync/ops/capabilities';
import { ensureMachineAgentInstallJobs, readAgentInstallJob, startAgentInstallJob, waitForAgentInstallJob, type AgentInstallJobStartOptions } from '@/agents/machineAgents/installJobs/installJobStore';
import { AgentInstallJobRpcError } from '@/agents/machineAgents/installJobs/api';
import type { MachineAgentJob } from '@/agents/machineAgents/machineAgentTypes';
import { presentAgentInstallJobFailure, presentAgentInstallJobRpcFailure } from '@/agents/machineAgents/installJobs/presentAgentInstallJobFailure';
import { t } from '@/text';
import { HappyError } from '@/utils/errors/errors';
import { fireAndForget } from '@/utils/system/fireAndForget';

import { serverAccountScopeKeySuffix, type ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { recordUpdateCompleted } from './updateCompletions';
export { markUpdateCompletionsSeen, readUnseenUpdateCompletions, recordUpdateCompleted, useUnseenUpdateCompletions } from './updateCompletions';
import type { UpdateItem, UpdateItemStep } from './items/updateItem';
import type { UpdateRunObservation } from './items/buildMachineUpdateItems';
import { planUpdateAll, type UpdateAllPlan } from './items/buildUpdatesSummary';

export type UpdateAllProgress = Readonly<{ done: number; total: number; stopping: boolean }>;

// Explicit presses supply already-discovered rows. Detail views observe this action-owned state;
// closing them neither cancels the plan nor loses its Stop intent. Separate groups may run together.
type UpdateBatchRun = Readonly<{ plan: UpdateAllPlan; progress: UpdateAllProgress }>;
type UpdateBatchScope = Readonly<{
    groups: ReadonlyMap<string | null, UpdateBatchRun>;
    progress: UpdateAllProgress;
}>;
const batchesByScope = new Map<string, UpdateBatchScope>();
const batchListeners = new Set<() => void>();

function publishUpdateBatch(key: string, groupId: string | null, run: UpdateBatchRun | null): void {
    const groups = new Map(batchesByScope.get(key)?.groups);
    if (run) groups.set(groupId, run);
    else groups.delete(groupId);
    if (groups.size === 0) batchesByScope.delete(key);
    else {
        let done = 0;
        let total = 0;
        let stopping = false;
        for (const group of groups.values()) {
            done += group.progress.done;
            total += group.progress.total;
            stopping ||= group.progress.stopping;
        }
        batchesByScope.set(key, { groups, progress: { done, total, stopping } });
    }
    for (const listener of batchListeners) listener();
}

export function readUpdateBatch(scope: ServerAccountScope | null): UpdateAllProgress | null {
    return scope ? batchesByScope.get(serverAccountScopeKeySuffix(scope))?.progress ?? null : null;
}

export function stopUpdateBatch(scope: ServerAccountScope | null): void {
    if (!scope) return;
    const key = serverAccountScopeKeySuffix(scope);
    for (const [groupId, run] of batchesByScope.get(key)?.groups ?? []) {
        if (!run.progress.stopping) publishUpdateBatch(key, groupId, { ...run, progress: { ...run.progress, stopping: true } });
    }
}

export async function runUpdateBatch(
    scope: ServerAccountScope,
    items: readonly UpdateItem[],
    executeItem: (item: UpdateItem) => Promise<unknown>,
    groupId: string | null = null,
): Promise<void> {
    const key = serverAccountScopeKeySuffix(scope);
    const running = batchesByScope.get(key)?.groups;
    if (running && (groupId === null || running.has(null) || running.has(groupId))) return;
    const plan = planUpdateAll(items);
    if (plan.total === 0) return;
    // Disjoint machine groups may run together; overlapping groups cannot bypass the existing
    // per-machine helper → agent → CLI order with another presentation id.
    if (running && [...running.values()].some((run) =>
        (run.plan.appItemId !== null && plan.appItemId !== null)
        || run.plan.machines.some((current) => plan.machines.some((next) => current.machineId === next.machineId)),
    )) return;
    const byId = new Map(items.map((item) => [item.id, item]));
    publishUpdateBatch(key, groupId, { plan, progress: { done: 0, total: plan.total, stopping: false } });
    const settle = () => {
        const run = batchesByScope.get(key)?.groups.get(groupId);
        if (run) publishUpdateBatch(key, groupId, { ...run, progress: { ...run.progress, done: run.progress.done + 1 } });
    };
    const shouldStop = () => batchesByScope.get(key)?.groups.get(groupId)?.progress.stopping === true;
    try {
        const results = await Promise.allSettled([
            ...plan.machines.map(async (machine) => {
                for (const itemId of machine.itemIds) {
                    if (shouldStop()) return;
                    const item = byId.get(itemId);
                    if (item) await executeItem(item);
                    settle();
                }
            }),
            (async () => {
                const appItem = plan.appItemId ? byId.get(plan.appItemId) : undefined;
                if (!appItem || shouldStop()) return;
                if (appItem.action.kind === 'run' && appItem.action.verb === 'update') await executeItem(appItem);
                settle();
            })(),
        ]);
        for (const result of results) if (result.status === 'rejected') throw result.reason;
    } finally {
        publishUpdateBatch(key, groupId, null);
    }
}

export function useUpdateBatch(
    scope: ServerAccountScope | null,
    items: readonly UpdateItem[],
    executeItem: (item: UpdateItem) => Promise<unknown>,
): Readonly<{
    batch: UpdateAllProgress | null;
    updateAll: () => Promise<void>;
    updateGroup: (group: Readonly<{ id: string; items: readonly UpdateItem[] }>) => Promise<void>;
    stopAfterCurrent: () => void;
}> {
    const key = scope ? serverAccountScopeKeySuffix(scope) : null;
    const read = React.useCallback(() => key ? batchesByScope.get(key)?.progress ?? null : null, [key]);
    const batch = React.useSyncExternalStore(
        React.useCallback((listener: () => void) => {
            batchListeners.add(listener);
            return () => { batchListeners.delete(listener); };
        }, []), read, read,
    );
    const updateAll = React.useCallback(async () => {
        if (scope) await runUpdateBatch(scope, items, executeItem);
    }, [executeItem, items, scope]);
    const updateGroup = React.useCallback(async (group: Readonly<{ id: string; items: readonly UpdateItem[] }>) => {
        if (scope) await runUpdateBatch(scope, group.items, executeItem, group.id);
    }, [executeItem, scope]);
    const stopAfterCurrent = React.useCallback(() => stopUpdateBatch(scope), [scope]);
    return { batch, updateAll, updateGroup, stopAfterCurrent };
}

/** Explicit checks outlive the view that started them, just like Update All. */
const checksByServer = new Map<string, Promise<void>>();
const checkListeners = new Set<() => void>();

export function useUpdateCheck(serverId: string, check: () => Promise<void>): Readonly<{
    checking: boolean;
    checkNow: () => Promise<void>;
}> {
    const read = React.useCallback(() => checksByServer.has(serverId), [serverId]);
    const checking = React.useSyncExternalStore(React.useCallback((listener: () => void) => {
        checkListeners.add(listener);
        return () => { checkListeners.delete(listener); };
    }, []), read, read);
    const checkNow = React.useCallback(() => {
        const current = checksByServer.get(serverId);
        if (current) return current;
        const pending = Promise.resolve().then(check).finally(() => {
            checksByServer.delete(serverId);
            for (const listener of checkListeners) listener();
        });
        checksByServer.set(serverId, pending);
        for (const listener of checkListeners) listener();
        return pending;
    }, [check, serverId]);
    return { checking, checkNow };
}

/**
 * The one record of machine-side update runs started from this app (agent CLIs, helper
 * installables, another machine's Happier CLI). Each run is the executor's own call — a machine
 * capability invoke or the daemon's `cli.update.v1` system task — and the row reads its lifecycle
 * from here: in flight, failed with one sentence, or (a remote CLI) admitted by its task and waiting
 * for the machine to report the result it persisted. Success is never taken from the call itself: the row
 * re-reads the machine's facts afterwards.
 *
 * Module-level on purpose: the popover and the screen are two views of the same runs.
 */
export type RunRecord =
    | Readonly<{ status: 'running' }>
    | Readonly<{ status: 'failed'; message: string; logPath?: string | null }>
    /**
     * A remote CLI update whose task confirmed it admitted the update (started the updater);
     * `baseline` is the machine's last-update fact at that moment.
     */
    | Readonly<{ status: 'accepted'; baseline: string }>
    | Readonly<{ status: 'finished' }>
    /** The runtime found the tool already current: nothing ran, and it is not an "Updated". */
    | Readonly<{ status: 'alreadyCurrent' }>;

type RunRecords = ReadonlyMap<string, RunRecord>;

/** Local run observations belong to the same Home and Account as update completions. */
let recordsByScope: ReadonlyMap<string, RunRecords> = new Map();
const NO_RECORDS: RunRecords = new Map();
const listeners = new Set<() => void>();
const itemListeners = new Map<string, Set<() => void>>();
const itemListenerKey = (scopeKey: string, itemId: string) => JSON.stringify([scopeKey, itemId]);

function readRecords(key: string | null): RunRecords {
    return key ? recordsByScope.get(key) ?? NO_RECORDS : NO_RECORDS;
}

function setRecord(scope: ServerAccountScope, itemId: string, record: RunRecord): void {
    const key = serverAccountScopeKeySuffix(scope);
    const records = new Map(readRecords(key));
    records.set(itemId, record);
    const next = new Map(recordsByScope);
    next.set(key, records);
    recordsByScope = next;
    itemListeners.get(itemListenerKey(key, itemId))?.forEach(listener => listener());
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function readMachineUpdateRuns(scope: ServerAccountScope | null): RunRecords {
    return readRecords(scope ? serverAccountScopeKeySuffix(scope) : null);
}

export function useMachineUpdateRuns(scope: ServerAccountScope | null): RunRecords {
    const key = scope ? serverAccountScopeKeySuffix(scope) : null;
    const read = React.useCallback(() => readRecords(key), [key]);
    return React.useSyncExternalStore(subscribe, read, read);
}



/** Observe one canonical update item within the same Home and Account as its executor. */
export function useMachineUpdateRun(scope: ServerAccountScope | null, itemId: string): RunRecord | undefined {
    const key = scope ? serverAccountScopeKeySuffix(scope) : null;
    const read = React.useCallback(() => readRecords(key).get(itemId), [key, itemId]);
    const subscribeItem = React.useCallback((listener: () => void) => {
        if (key === null) return () => {};
        const scopedItem = itemListenerKey(key, itemId);
        let subscribers = itemListeners.get(scopedItem);
        if (!subscribers) {
            subscribers = new Set();
            itemListeners.set(scopedItem, subscribers);
        }
        subscribers.add(listener);
        return () => {
            subscribers.delete(listener);
            if (subscribers.size === 0) itemListeners.delete(scopedItem);
        };
    }, [key, itemId]);
    return React.useSyncExternalStore(subscribeItem, read, read);
}

const IDLE: UpdateRunObservation = { running: false, step: null, errorMessage: null };

/**
 * What a row's executor currently says. `lastUpdateSignature` is the remote CLI's current
 * last-update fact, so an accepted run stays "running" only until the machine reports anything new.
 */
export function observeMachineUpdateRun(
    runs: RunRecords,
    itemId: string,
    options: Readonly<{ step?: UpdateItemStep; lastUpdateSignature?: string }> = {},
): UpdateRunObservation {
    return observeMachineUpdateRecord(runs.get(itemId), options);
}

export function observeMachineUpdateRecord(
    record: RunRecord | undefined,
    options: Readonly<{ step?: UpdateItemStep; lastUpdateSignature?: string }> = {},
): UpdateRunObservation {
    if (!record || record.status === 'finished') return IDLE;
    if (record.status === 'running') return { running: true, step: options.step ?? 'installing', errorMessage: null };
    if (record.status === 'failed') return { running: false, step: null, errorMessage: record.message, logPath: record.logPath ?? null };
    if (record.status === 'alreadyCurrent') return { running: false, step: null, errorMessage: null, alreadyCurrent: true };
    return record.baseline === (options.lastUpdateSignature ?? '')
        ? { running: true, step: 'reconnecting', errorMessage: null }
        : IDLE;
}

export function signatureOfLastUpdate(lastUpdate: unknown): string {
    return lastUpdate == null ? '' : JSON.stringify(lastUpdate);
}

function describeRemoteFailure(code: string | undefined): string {
    // A retryable refusal: the lock may belong to an ordinary install or another channel's
    // activation, which never writes this update's record, so it is not shown as installing.
    if (code === 'cli_update_in_progress') return t('updates.row.anotherUpdateRunning');
    if (code === 'cli_not_managed') return t('updates.row.cliNotManaged');
    if (code === 'cli_remote_update_unsupported') return t('updates.row.remoteUnsupported');
    if (code === RPC_ERROR_CODES.OUTCOME_UNKNOWN) return t('updates.row.outcomeUnknown');
    return t('updates.row.failedGeneric');
}

/**
 * The runtime's reason when it is one short sentence; raw installer output (several lines, log
 * text) never becomes the row's words — its detail stays behind View log.
 */
function readRuntimeSentence(message: string): string | null {
    const text = message.trim();
    if (!text || text.length > 200 || /[\r\n]/.test(text)) return null;
    return /[.!?…]$/.test(text) ? text : null;
}

/** K6 failure codes → one sentence, when the runtime gave no sentence of its own. */
function describeInstallFailure(code: string | undefined): string {
    if (code === 'update-not-verified') return t('updates.row.updateNotVerified');
    if (code === 'update-not-available') return t('updates.row.updateItYourWay');
    return t('updates.row.failedGeneric');
}

/** Five minutes: the existing installer invoke budget (`InstallableDepInstaller`). */
const INSTALL_INVOKE_TIMEOUT_MS = 5 * 60_000;

export async function observeRemoteCliUpdate(
    scope: ServerAccountScope,
    itemId: string,
    machineId: string,
    lastUpdateSignature: string,
    dispatch: () => Promise<void>,
): Promise<void> {
    setRecord(scope, itemId, { status: 'running' });
    try {
        await dispatch();
    } catch (error) {
        setRecord(scope, itemId, { status: 'failed', message: describeRemoteFailure(error instanceof HappyError ? error.code : undefined) });
        throw error;
    }
    // Admitted: from here the machine's own `cliUpdate.lastUpdate` says how it ended, including a
    // failure before activation.
    setRecord(scope, itemId, { status: 'accepted', baseline: lastUpdateSignature });
    recordUpdateCompleted(scope, itemId, 'pendingRemote');
    fireAndForget(refreshMachineUpdateFacts(scope.serverId, machineId, { accountScope: scope }), { tag: 'observeRemoteCliUpdate.refreshFacts' });
}

/**
 * A computer Happier made gets its CLI from its Home: the call answers once the new one runs there, so its answer is the
 * end of the run and the machine has no update record of its own to wait for.
 */
export async function observeManagedCliUpdate(
    scope: ServerAccountScope,
    itemId: string,
    machineId: string,
    describeFailure: (error: unknown) => string | null,
    dispatch: () => Promise<void>,
): Promise<void> {
    setRecord(scope, itemId, { status: 'running' });
    try {
        await dispatch();
    } catch (error) {
        setRecord(scope, itemId, { status: 'failed', message: describeFailure(error)
            ?? describeRemoteFailure(error instanceof HappyError ? error.code : undefined) });
        throw error;
    }
    setRecord(scope, itemId, { status: 'finished' });
    recordUpdateCompleted(scope, itemId);
    fireAndForget(refreshMachineUpdateFacts(scope.serverId, machineId, { accountScope: scope }), { tag: 'observeManagedCliUpdate.refreshFacts' });
}

/**
 * Re-reads that machine's update facts fresh (the daemon's cache bypassed, each agent CLI with its
 * latest version) through the capability-cache owner, so a finished update resolves its row and
 * the pill count from the machine's own answer.
 */
export async function refreshMachineUpdateFacts(serverId: string, machineId: string, options?: Readonly<{ accountScope: ServerAccountScope }>): Promise<void> {
    const lifetime = captureActiveServerAccountScopeLifetime();
    if (!lifetime?.isCurrent() || !areServerProfileIdentifiersEquivalent(lifetime.scope.serverId, serverId)
        || (options?.accountScope && (options.accountScope.accountId !== lifetime.scope.accountId
            || !areServerProfileIdentifiersEquivalent(options.accountScope.serverId, serverId)))) return;
    const controller = new AbortController();
    const retirement = lifetime.onRetire(() => controller.abort());
    await prefetchMachineCapabilities({ machineId, serverId, signal: controller.signal, accountLifetime: lifetime,
        cacheKeySalt: MACHINE_UPDATE_FACTS_CACHE_SALT,
        cacheInputKey: createMachineUpdateFactsCacheInputKey({ machineId, serverId, accountId: lifetime.scope.accountId }),
        request: { ...buildMachineUpdateFactsRequest(), bypassCache: true } }).finally(() => retirement.dispose());
}

/** Admission starts the existing job store; its acknowledgement and row settlement stay separate. */
export async function startMachineAgentItemUpdate(item: UpdateItem, scope: ServerAccountScope, options: AgentInstallJobStartOptions): Promise<MachineAgentJob> {
    if (!item.machineId || item.subject.kind !== 'agent-cli') throw new Error('update_target_unavailable');
    const target = { ...scope, machineId: item.machineId, agentId: item.subject.agentId };
    setRecord(scope, item.id, { status: 'running' });
    try {
        const previous = readAgentInstallJob(target);
        let job: MachineAgentJob;
        if (previous?.readFailure && !previous.outcome) {
            // Retry observation of the admitted job; its installer may already have finished.
            await ensureMachineAgentInstallJobs(target);
            const recovered = readAgentInstallJob(target);
            if (!recovered) throw new AgentInstallJobRpcError('job_not_found');
            job = recovered;
        } else job = await startAgentInstallJob(target, 'update', options);
        // The Action returns the real job id immediately. The existing store keeps settlement
        // observable when the row closes, and the batch can wait on that very same admitted job.
        fireAndForget((async () => {
            let completed: 'finished' | 'alreadyCurrent' | null = null;
            try {
                const outcome = await waitForAgentInstallJob(target);
                if (outcome.kind === 'failed') {
                    setRecord(scope, item.id, { status: 'failed', message: presentAgentInstallJobFailure(outcome).body });
                } else {
                    completed = outcome.version !== null && outcome.version === item.currentVersion ? 'alreadyCurrent' : 'finished';
                }
            } catch (error) {
                setRecord(scope, item.id, { status: 'failed', message: presentAgentInstallJobRpcFailure(error).body });
            } finally {
                try {
                    await refreshMachineUpdateFacts(scope.serverId, target.machineId, { accountScope: scope });
                } finally {
                    if (completed) {
                        setRecord(scope, item.id, { status: completed });
                        if (completed === 'finished') recordUpdateCompleted(scope, item.id);
                    }
                }
            }
        })(), { tag: 'startMachineAgentItemUpdate.refreshFacts' });
        return job;
    } catch (error) {
        setRecord(scope, item.id, { status: 'failed', message: presentAgentInstallJobRpcFailure(error).body });
        refreshMachineUpdateFacts(scope.serverId, target.machineId, { accountScope: scope });
        throw error;
    }
}

/**
 * Runs one machine row's update through its canonical executor, then re-reads that machine's facts
 * under the initiating Account.
 */
export async function runMachineItemUpdate(
    item: UpdateItem,
    context: Readonly<{ scope: ServerAccountScope }>,
): Promise<void | MachineCapabilitiesInvokeResult> {
    const machineId = item.machineId;
    if (!machineId || item.action.kind !== 'run') return;
    // Captured once: the mutation and its observation authenticate as the account that initiated this row.
    const scope = context.scope;
    if (readMachineUpdateRuns(scope).get(item.id)?.status === 'running') return;
    if (item.subject.kind === 'agent-cli') {
        try {
            await startMachineAgentItemUpdate(item, scope, { consent: { vendorRecipe: true } });
            await waitForAgentInstallJob({ ...scope, machineId, agentId: item.subject.agentId });
        } catch { /* The shared projection already retains the admitted job's failure. */ }
        return;
    }
    const subject = item.subject;
    const entry = subject.kind === 'installable'
        ? getInstallablesRegistryEntries().find(candidate => candidate.key === subject.key)
        : undefined;
    if (!entry) {
        setRecord(scope, item.id, { status: 'failed', message: t('updates.row.failedGeneric') });
        return;
    }
    return observeMachineToolItemUpdate(item.id, scope, machineId, () =>
        machineCapabilitiesInvoke(machineId, { id: entry.capabilityId, method: 'upgrade' },
            { ...scope, timeoutMs: INSTALL_INVOKE_TIMEOUT_MS }));
}

/** Project an admitted Tool invocation into the Updates row. */
export async function observeMachineToolItemUpdate(
    itemId: string,
    scope: ServerAccountScope,
    machineId: string,
    invoke: () => Promise<MachineCapabilitiesInvokeResult>,
): Promise<MachineCapabilitiesInvokeResult> {
    const serverId = scope.serverId;
    setRecord(scope, itemId, { status: 'running' });
    let completed: 'finished' | 'alreadyCurrent' | null = null;
    try {
        const result = await invoke();
        if (!result.supported) {
            setRecord(scope, itemId, {
                status: 'failed',
                message: result.reason === 'not-supported' ? t('deps.installNotSupported') : t('updates.row.failedGeneric'),
            });
            return result;
        }
        if (!result.response.ok) {
            setRecord(scope, itemId, {
                status: 'failed',
                message: readRuntimeSentence(result.response.error.message) ?? describeInstallFailure(result.response.error.code),
                logPath: typeof result.response.logPath === 'string' ? result.response.logPath : null,
            });
            return result;
        }
        const outcome = result.response.result as { alreadyCurrent?: unknown } | null | undefined;
        if (outcome?.alreadyCurrent === true) {
            completed = 'alreadyCurrent';
            return result;
        }
        completed = 'finished';
        return result;
    } catch (error) {
        setRecord(scope, itemId, { status: 'failed', message: t('updates.row.failedGeneric') });
        return { supported: false, reason: 'error' };
    } finally {
        await refreshMachineUpdateFacts(serverId, machineId, { accountScope: scope });
        if (completed) {
            setRecord(scope, itemId, { status: completed });
            if (completed === 'finished') recordUpdateCompleted(scope, itemId);
        }
    }
}
