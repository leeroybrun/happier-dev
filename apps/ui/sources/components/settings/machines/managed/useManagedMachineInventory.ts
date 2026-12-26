import { findLast } from '@/utils/findLast';
import { openManagedMachineReadSnapshots } from '@/sync/ops/machines/machinePresetCollectionClient';
import * as React from 'react';
import { useLayoutPresentationSignal, type LayoutPresentationSignal } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import type { ManagedControllerV1, ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { isCurrentManagedSandboxOnControllerV1, type ManagedMachineActionInputV1, type ManagedMachineActionOutputV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { retainKeyedRows, retainShallow } from '@/sync/domains/state/structuralSharing';

import { createFrontDoorActionExecute, type FrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import type { createDefaultActionExecutor } from '@/sync/ops/actions/defaultActionExecutor';
import { areServerProfileIdentifiersEquivalent, getServerProfileById, resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { useServerCredentialAccountScopeBinding, useServerCredentialAccountScopeStates, type ServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { subscribeHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { awaitActionApprovalResult, createActionApprovalContinuation, type ActionApprovalRegistration } from '@/components/approvals/actionApprovalContinuation';
import { classifyHomeActionOutcome } from '@/sync/ops/home/homeActionOutcome';
import { createManagedMachineGetBatch } from '@/sync/api/machines/managedMachineActions';
import { homeDomainFailureCode } from '@/sync/api/home/homeDomainActions';
import { isManagedMachineResourceAbsent } from './managedMachineResource';
import {
    invalidateAdmittedManagedEnrollmentNames, publishAdmittedManagedEnrollmentNameChanges,
    registerAdmittedManagedEnrollmentNameReader, registerCurrentManagedMachineInventoryReader,
} from './managedMachineInventorySnapshotReader';
import { isEmbedWindowContext } from '@/embed/isEmbedWindowContext';
import { readManagedNameForEnrollment } from '@/utils/sessions/machineDisplayNames';
import type { ServerAccountScope, ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { isActionApprovalRequiredForAccount } from '@/sync/domains/settings/actionsSettings';

const execute = createFrontDoorActionExecute();
const EMPTY_ROWS: readonly ManagedMachineV1[] = [];
type InventoryExecute = ReturnType<typeof createDefaultActionExecutor>['execute'];

export type ManagedMachineInventoryEntry = Readonly<{
    accountId: string;
    homeId?: string;
    managedId?: string;
    enrolledMachineId?: string;
    includeArchived?: boolean;
    sandboxController?: ManagedControllerV1;
    machines: readonly ManagedMachineV1[];
    status: 'loading' | 'ready' | 'error' | 'unsupported' | 'denied' | 'missing';
    errorCode?: string;
    asOf?: number;
    approval?: ActionApprovalRegistration;
}>;

type InventoryReader = ReturnType<typeof createInventoryReader>;
type InventoryReceipt = Readonly<{ entry: ManagedMachineInventoryEntry; observedChange: number | undefined }>;
// The last reader releases transport and observation. Admitted presentation
// survives route remounts within the incumbent Account lifetime, without demand.
type InventoryDemand = { readers: Map<string, InventoryReader>; observers: Set<() => void>;
    retained: WeakMap<ServerAccountScopeLifetime, Map<string, InventoryReceipt>>; unsubscribe?: () => void;
    /**
     * Per Home, how many inventory changes were pushed; a retained receipt notes the count it was read at. A receipt
     * with no change pushed since is current, so re-taking it (each return to a page hidden through Activity) reads nothing.
     */
    changes: Map<string, number> };
const demandedInventories = new WeakMap<InventoryExecute, InventoryDemand>();

function inventoryExecuteFor(executeAction: InventoryExecute): InventoryExecute {
    return 'usesDefaultExecutor' in executeAction && executeAction.usesDefaultExecutor === true ? execute : executeAction;
}

function inventoryDemand(executeAction: InventoryExecute): InventoryDemand {
    const key = inventoryExecuteFor(executeAction);
    let demand = demandedInventories.get(key);
    if (!demand) {
        demand = { readers: new Map(), observers: new Set(), retained: new WeakMap(), changes: new Map() };
        demandedInventories.set(key, demand);
    }
    return demand;
}

function inventoryKey(serverId: string, accountId: string | undefined, homeId: string | null | undefined, managedId: string | undefined,
    includeArchived: boolean, enrolledMachineId?: string, sandboxController?: ManagedControllerV1): string {
    return JSON.stringify([serverId, accountId, homeId, managedId,
        hasArchiveCoverage(managedId, enrolledMachineId, includeArchived, sandboxController), enrolledMachineId,
        sandboxController?.machineId, sandboxController?.installationId]);
}

const inventoryRowsById = new WeakMap<readonly ManagedMachineV1[], ReadonlyMap<string, ManagedMachineV1>>();
function indexInventoryRows(machines: readonly ManagedMachineV1[]): ReadonlyMap<string, ManagedMachineV1> {
    let index = inventoryRowsById.get(machines);
    if (!index) {
        index = new Map(machines.map(row => [row.id, row]));
        inventoryRowsById.set(machines, index);
    }
    return index;
}

function hasArchiveCoverage(managedId: string | undefined, enrolledMachineId: string | undefined, includeArchived: boolean,
    sandboxController?: ManagedControllerV1): boolean {
    return !sandboxController && (includeArchived || (!managedId && !enrolledMachineId));
}

function sameController(left: ManagedControllerV1 | undefined, right: ManagedControllerV1 | undefined): boolean {
    return left?.machineId === right?.machineId && left?.installationId === right?.installationId;
}

function selectInventoryEntry(entry: ManagedMachineInventoryEntry, includeArchived: boolean, previous?: ManagedMachineInventoryEntry): ManagedMachineInventoryEntry {
    if (includeArchived || !entry.includeArchived) return entry;
    const current = entry.machines.filter(machine => machine.archivedAt === undefined);
    const machines = previous?.machines.length === current.length && current.every((row, index) => previous.machines[index] === row)
        ? previous.machines : current;
    return retainShallow(previous, { ...entry, includeArchived: false, machines });
}

/** Exact authorized reads patch membership; broad receipts only replace already admitted rows. */
function receivedMachineRows(entry: ManagedMachineInventoryEntry, rows: ReadonlyMap<string, ManagedMachineV1>,
    absent: ReadonlyMap<string, string> = new Map(), admitMembership = false) {
    const selected = (machine: ManagedMachineV1) => (!entry.managedId || entry.managedId === machine.id)
        && (Boolean(entry.managedId) || entry.includeArchived || machine.archivedAt === undefined)
        && (!entry.enrolledMachineId || entry.enrolledMachineId === machine.enrolledMachineId)
        && (!entry.sandboxController || isCurrentManagedSandboxOnControllerV1(machine, entry.sandboxController));
    const machines = entry.machines.flatMap(previous => {
        const machine = rows.get(previous.id) ?? previous;
        return !absent.has(previous.id) && selected(machine) ? [machine] : [];
    });
    if (admitMembership) {
        const existing = new Set(entry.machines.map(machine => machine.id));
        for (const machine of rows.values()) if (!existing.has(machine.id) && selected(machine)) machines.push(machine);
    }
    return machines;
}

/** One invalidation owner per executor; each demanded Account reads each changed id once. */
function observeInventoryChanges(demand: InventoryDemand) {
    return subscribeHomeAccountChange(event => {
        if (event.managedMachineInventoryAffect === false) return;
        const serverId = resolveServerProfileScopeIdForIdentifier(event.serverId) || event.serverId;
        // The primary Home feed supplies intervening changes. This reconnect only retries unsettled readers.
        const primaryReconnect = event.source === 'connected' && event.changesCatchUp === true;
        if (!primaryReconnect) {
            demand.changes.set(serverId, (demand.changes.get(serverId) ?? 0) + 1);
            if (demand === demandedInventories.get(execute)) {
                const scope = captureActiveServerAccountScopeLifetime()?.scope;
                const homeId = getServerProfileById(serverId)?.serverIdentityId;
                if (scope?.serverId === serverId && homeId) invalidateAdmittedManagedEnrollmentNames(scope, homeId, event.managedMachineChangedIds);
            }
        }
        const groups = new Map<string, InventoryReader[]>();
        for (const reader of demand.readers.values()) {
            if (!reader.isCurrent() || reader.serverId !== serverId || reader.isAwaitingApproval()) continue;
            const entry = reader.get();
            if (primaryReconnect && entry.status === 'ready') continue;
            const key = JSON.stringify([entry.accountId, entry.homeId]);
            const group = groups.get(key) ?? [];
            group.push(reader);
            groups.set(key, group);
        }
        for (const group of groups.values()) {
            if (event.managedMachineChangedIds !== undefined) {
                const inventories = group.filter(reader => !reader.get().managedId && reader.get().status === 'ready');
                const inventory = inventories.find(reader => !reader.get().sandboxController && !reader.get().enrolledMachineId)
                    ?? inventories[0];
                if (inventory) void inventory.refresh(event.managedMachineChangedIds);
                else for (const reader of group) {
                    const id = reader.get().managedId;
                    if (id && event.managedMachineChangedIds.includes(id)) void reader.refresh([id]);
                    else if (!id) void reader.refresh();
                }
            } else for (const reader of group) {
                void reader.refresh();
            }
        }
    }, { reconnect: { readNotCurrent: () => [...demand.readers.values()].some(reader => reader.get().status !== 'ready') } });
}

/** An entry field set to undefined is the field being absent. */
function definedFields(entry: ManagedMachineInventoryEntry): ManagedMachineInventoryEntry {
    return Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== undefined)) as ManagedMachineInventoryEntry;
}

function createInventoryReader(serverId: string, accountId: string, homeId: string, managedId: string | undefined,
    includeArchived: boolean, executeAction: InventoryExecute, remove: () => void, onPublished: () => void, readHomeChange: () => number,
    retained?: InventoryReceipt,
    enrolledMachineId?: string, sandboxController?: ManagedControllerV1, admitted = false, onRead?: (machines: readonly ManagedMachineV1[], absent?: ReadonlyMap<string, string>, admitMembership?: boolean) => void) {
    const consumers = new Map<() => void, ServerAccountScopeLifetime>();
    const previousEntry = retained?.entry;
    let entry: ManagedMachineInventoryEntry = definedFields({ accountId, homeId, managedId, enrolledMachineId, includeArchived, sandboxController,
        machines: previousEntry?.machines ?? EMPTY_ROWS, ...(previousEntry?.asOf !== undefined ? { asOf: previousEntry.asOf } : {}),
        status: admitted ? 'ready' : 'loading' });
    let observedChange = retained?.observedChange;
    let machinesById = indexInventoryRows(entry.machines);
    let machinesByEnrolledId = new Map(entry.machines.flatMap(machine => machine.enrolledMachineId && machine.archivedAt === undefined
        ? [[machine.enrolledMachineId, machine] as const] : []));
    let absentEnrolledIdsKey: string | undefined;
    let controller: AbortController | null = null;
    const pendingRowIds = new Set<string>();
    let refreshing = false;
    let activeList: { change: number; read: Promise<void> } | undefined;
    // Reads whose Action has not yet issued transport: an open Ask, in place or in the inbox, or admission itself.
    let unadmittedReads = 0;
    let disposed = false;
    const isCurrent = () => !disposed && getServerProfileById(serverId)?.serverIdentityId === homeId
        && [...consumers.values()].some(binding => binding.isCurrent());
    const publish = (next: ManagedMachineInventoryEntry) => {
        // One entry shape whichever read answered (a row re-read clears `errorCode: undefined`, a list read omits it), so
        // an equal receipt from a different read is still an equal receipt.
        next = definedFields({ ...next, machines: retainKeyedRows(entry.machines, next.machines, machine => machine.id) });
        // asOf marks that this reader has answered. A later equal receipt is
        // not a changed inventory fact; first admission still publishes it.
        if (entry.asOf !== undefined && next.asOf !== undefined && retainShallow(entry, { ...next, asOf: entry.asOf }) === entry) return;
        if (retainShallow(entry, next) === entry) return;
        if (next.machines !== entry.machines) {
            machinesById = indexInventoryRows(next.machines);
            machinesByEnrolledId = new Map(next.machines.flatMap(machine => machine.enrolledMachineId && machine.archivedAt === undefined
                ? [[machine.enrolledMachineId, machine] as const] : []));
            absentEnrolledIdsKey = undefined;
        }
        entry = next;
        for (const listener of consumers.keys()) listener();
        onPublished();
    };
    const refresh = (changedIds?: readonly string[]) => {
        if (!isCurrent()) return;
        const readChange = readHomeChange();
        if (changedIds) {
            for (const id of changedIds) pendingRowIds.add(id);
            if (refreshing) return;
            changedIds = [...pendingRowIds];
        } else if (activeList?.change === readChange) {
            // Explicit refresh joins an equivalent read. A newer Home change
            // still supersedes it so an older snapshot cannot satisfy that wake.
            return activeList.read;
        }
        pendingRowIds.clear();
        activeList = undefined;
        refreshing = true;
        controller?.abort();
        const cancellation = new AbortController();
        controller = cancellation;
        // Revalidation keeps the settled answer, including failures, until it
        // changes. Initial loading and pending approval have their own transitions.
        const pending = (async () => {
                try {
                    type ReadResult = Readonly<{ kind: 'succeeded'; machines: ManagedMachineV1[] }> | Readonly<{ kind: 'failed'; code: string }>;
                    type ReadOutput = ManagedMachineActionOutputV1<'machines.managed.get'> | ManagedMachineActionOutputV1<'machines.managed.list'>;
                    const openRead = (value: ReadOutput) => openManagedMachineReadSnapshots({ serverId, accountId },
                        'machines' in value ? value.machines : [value], cancellation.signal);
                    // Exact reads overlap. The mounted review still presents one approval at a time.
                    let approvalTail = Promise.resolve();
                    const read = async (input: ManagedMachineActionInputV1<'machines.managed.list'> & { managedId?: string },
                        batchMember?: ReturnType<typeof createManagedMachineGetBatch>[number]) => {
                        let advanceApproval: (() => void) | undefined;
                        let issued = false;
                        const admit = () => { if (!issued) { issued = true; unadmittedReads--; } };
                        unadmittedReads++;
                        try {
                            return await awaitActionApprovalResult<ManagedMachineV1[], ReadResult>({
                                signal: cancellation.signal,
                                execute: async callbacks => {
                                    const actionId = input.managedId ? 'machines.managed.get' : 'machines.managed.list';
                                    let execution: Awaited<ReturnType<typeof executeAction>>;
                                    try {
                                        execution = await executeAction(actionId, input, {
                                            surface: 'ui', serverId, expectedAccountId: accountId, signal: cancellation.signal, onTransportIssued: admit,
                                            managedMachineGetBatchMember: batchMember?.execute,
                                        });
                                    } finally {
                                        batchMember?.settle();
                                    }
                                    const outcome = classifyHomeActionOutcome(execution);
                                    if (!isCurrent() || cancellation.signal.aborted) return { kind: 'failed', code: 'aborted' };
                                    if (outcome.kind === 'failed') return { kind: 'failed', code: homeDomainFailureCode(outcome.failure) };
                                    if (outcome.kind === 'approval_pending') {
                                        const previousApproval = approvalTail;
                                        approvalTail = new Promise<void>(resolve => { advanceApproval = resolve; });
                                        await previousApproval;
                                        if (!isCurrent() || cancellation.signal.aborted) return { kind: 'failed', code: 'aborted' };
                                        const approval = createActionApprovalContinuation<ReadOutput, typeof actionId>({
                                            artifactId: outcome.artifactId, actionId, scope: { serverId, accountId }, expectedInput: input,
                                            signal: cancellation.signal,
                                            onSucceeded: async value => callbacks.onApprovalSucceeded(await openRead(value)),
                                            onFailed: callbacks.onApprovalFailed,
                                        });
                                        publish({ ...entry, status: 'loading', errorCode: undefined, approval });
                                        return { approvalPending: true };
                                    }
                                    // The Action terminal owner already admitted this output; inventory consumes its typed receipt.
                                    const machines = await openRead(outcome.result as ReadOutput);
                                    return { kind: 'succeeded', machines };
                                },
                                succeeded: machines => ({ kind: 'succeeded', machines }), failed: code => ({ kind: 'failed', code }),
                                aborted: () => ({ kind: 'failed', code: 'aborted' }),
                            });
                        } finally {
                            admit();
                            advanceApproval?.();
                        }
                    };
                    if (changedIds) {
                        const machines: ManagedMachineV1[] = [];
                        const absent = new Map<string, string>();
                        const batch = changedIds.length > 1 ? createManagedMachineGetBatch(homeId, changedIds, cancellation.signal) : undefined;
                        const reads = changedIds.map((id, index) => [id, read({ homeId, managedId: id }, batch?.[index])
                            .catch((): ReadResult => ({ kind: 'failed', code: 'managed_request_failed' }))] as const);
                        for (const [id, pending] of reads) {
                            const result = await pending;
                            if (cancellation.signal.aborted || !isCurrent()) return;
                            if (result.kind === 'failed') {
                                if (result.code === 'managed_not_found' || result.code === 'permission_denied') absent.set(id, result.code);
                                else {
                                    const { approval: _approval, ...previous } = entry;
                                    cancellation.abort();
                                    publish({ ...previous, status: 'error', errorCode: result.code });
                                    return;
                                }
                            } else {
                                if (result.machines.some(machine => machine.homeId !== homeId || machine.id !== id)) throw new Error('managed_response_invalid');
                                machines.push(...result.machines);
                            }
                        }
                        observedChange = readChange;
                        receiveRows(new Map(machines.map(machine => [machine.id, machine])), absent, true, true);
                        onRead?.(machines, absent, true);
                        return;
                    }
                    const listInput: ManagedMachineActionInputV1<'machines.managed.list'> = {
                        homeId, ...(includeArchived ? { archived: 'all' } : {}), ...(enrolledMachineId ? { enrolledMachineId } : {}),
                        ...(sandboxController ? { sandboxController } : {}),
                    };
                    const result = await read(managedId ? { homeId, managedId } : listInput);
                    if (cancellation.signal.aborted || !isCurrent()) return;
                    if (result.kind === 'failed') {
                        const code = result.code;
                        const denied = code === 'permission_denied' || code === 'not_authenticated' || code === 'action_account_scope_changed';
                        const status = denied ? 'denied' : code === 'managed_not_found' ? 'missing' : code === 'unsupported_action' ? 'unsupported' : 'error';
                        const { approval: _approval, ...previous } = entry;
                        publish({ ...previous, status, errorCode: code,
                            ...(status === 'denied' || status === 'missing' ? { machines: EMPTY_ROWS, asOf: undefined } : {}) });
                        return;
                    }
                    const machines = result.machines;
                    if (machines.some(machine => machine.homeId !== homeId || (managedId && machine.id !== managedId)
                        || (enrolledMachineId && machine.enrolledMachineId !== enrolledMachineId)
                        || (sandboxController && !isCurrentManagedSandboxOnControllerV1(machine, sandboxController)))) throw new Error('managed_response_invalid');
                    // An equal result still settles the read. Publication may reuse the entry's identity.
                    observedChange = readChange;
                    publish({ accountId, homeId, managedId, enrolledMachineId, includeArchived, sandboxController, status: 'ready', asOf: Date.now(), machines });
                    onRead?.(machines);
                } catch {
                    if (!isCurrent() || cancellation.signal.aborted) return;
                    cancellation.abort();
                    const { approval: _approval, ...previous } = entry;
                    publish({ ...previous, status: 'error', errorCode: 'managed_request_failed' });
                } finally {
                    if (controller === cancellation) {
                        refreshing = false;
                        activeList = undefined;
                        if (pendingRowIds.size) void refresh([...pendingRowIds]);
                    }
                }
            })();
        if (!managedId && !changedIds && controller === cancellation && refreshing) activeList = { change: readChange, read: pending };
        return pending;
    };
    const receiveRows = (rows: ReadonlyMap<string, ManagedMachineV1>, absent: ReadonlyMap<string, string> = new Map(), admitMembership = false, settled = false) => {
        if (unadmittedReads > 0 || (!settled && (entry.status === 'denied' || entry.status === 'missing' || entry.status === 'unsupported'))) return;
        const { approval: _approval, ...withoutApproval } = entry;
        const previous = settled ? withoutApproval : entry;
        const code = managedId ? absent.get(managedId) : undefined;
        publish({ ...previous, machines: receivedMachineRows(entry, rows, absent, admitMembership),
            ...(code ? { status: code === 'permission_denied' ? 'denied' as const : 'missing' as const, errorCode: code, asOf: undefined }
                : settled ? { status: 'ready' as const, errorCode: undefined, asOf: Date.now() } : {}) });
    };
    const dispose = () => {
        if (disposed) return;
        disposed = true;
        controller?.abort();
        remove();
    };
    let previousEntryForCurrent: ManagedMachineInventoryEntry | undefined;
    let currentProjection: ManagedMachineInventoryEntry | undefined;
    return {
        serverId,
        isAwaitingApproval: () => unadmittedReads > 0,
        get: () => entry,
        select(includeArchived: boolean): ManagedMachineInventoryEntry {
            if (includeArchived || !entry.includeArchived) return entry;
            if (!currentProjection || previousEntryForCurrent !== entry) {
                currentProjection = selectInventoryEntry(entry, false, currentProjection);
                previousEntryForCurrent = entry;
            }
            return currentProjection;
        },
        getObservedChange: () => observedChange,
        getMachine: (id: string) => machinesById.get(id),
        getEnrolledMachine: (id: string) => machinesByEnrolledId.get(id),
        getAbsentEnrolledIdsKey: () => {
            if (entry.asOf === undefined) return '[]';
            if (absentEnrolledIdsKey === undefined) {
                absentEnrolledIdsKey = JSON.stringify(entry.machines.flatMap(machine =>
                    machine.archivedAt === undefined && machine.enrolledMachineId && isManagedMachineResourceAbsent(machine)
                        ? [machine.enrolledMachineId] : []).sort());
            }
            return absentEnrolledIdsKey;
        },
        isCurrent,
        refresh,
        receiveRows(sourceServerId: string, sourceAccountId: string, sourceHomeId: string, rows: ReadonlyMap<string, ManagedMachineV1>,
            absent?: ReadonlyMap<string, string>, admitMembership = false) {
            if (sourceServerId !== serverId || sourceAccountId !== accountId || sourceHomeId !== homeId
                || !isCurrent()) return;
            // Only an exact authorized receipt for this selection settles its
            // readiness. Broad rows and another selection's read remain projections.
            const settled = admitMembership && managedId !== undefined && (rows.has(managedId) || absent?.has(managedId) === true);
            receiveRows(rows, absent, admitMembership, settled);
        },
        subscribe(binding: ServerAccountScopeLifetime, listener: () => void) {
            consumers.set(listener, binding);
            const release = () => {
                consumers.delete(listener);
                if (![...consumers.values()].some(current => current.isCurrent())) dispose();
            };
            const retirement = binding.onRetire(release);
            listener();
            if (controller === null && !admitted) refresh();
            return () => { retirement.dispose(); release(); };
        },
    };
}

function getInventoryReader(serverId: string, accountId: string, homeId: string, managedId: string | undefined,
    requestedArchive: boolean, executeAction: InventoryExecute, current?: ManagedMachineInventoryEntry,
    enrolledMachineId?: string, sandboxController?: ManagedControllerV1): InventoryReader {
    const demand = inventoryDemand(executeAction);
    const inventories = demand.readers;
    // Both Home list views demand one read. Archived rows are filtered in the current view.
    const includeArchived = hasArchiveCoverage(managedId, enrolledMachineId, requestedArchive, sandboxController);
    const key = inventoryKey(serverId, accountId, homeId, managedId, includeArchived, enrolledMachineId, sandboxController);
    const lifetime = captureActiveServerAccountScopeLifetime();
    const readHomeChange = () => demand.changes.get(serverId) ?? 0;
    let reader = inventories.get(key);
    let previousNameRows: readonly ManagedMachineV1[] = EMPTY_ROWS;
    const notify = () => {
        if (lifetime?.isCurrent() && reader) {
            const retained = demand.retained.get(lifetime) ?? new Map<string, InventoryReceipt>();
            const entry = reader.get();
            if (entry.asOf !== undefined && !entry.approval) {
                retained.set(key, { entry, observedChange: reader.getObservedChange() });
            } else {
                retained.delete(key);
            }
            demand.retained.set(lifetime, retained);
        }
        if (!managedId) for (const observer of demand.observers) observer();
        if (sandboxController || demand !== demandedInventories.get(execute)) return;
        const entry = reader?.get();
        const rows = entry?.status === 'ready' ? entry.machines : EMPTY_ROWS;
        if (previousNameRows === rows) return;
        const before = indexInventoryRows(previousNameRows);
        previousNameRows = rows;
        publishAdmittedManagedEnrollmentNameChanges({ serverId, accountId }, homeId, before, indexInventoryRows(rows));
    };
    if (!reader?.isCurrent()) {
        const receipts = lifetime?.isCurrent() ? demand.retained.get(lifetime) : undefined;
        const cached = receipts?.get(key);
        let retained = cached ?? (current?.accountId === accountId && current.homeId === homeId && current.managedId === managedId
            && current.enrolledMachineId === enrolledMachineId && (current.includeArchived ?? false) === includeArchived
            && sameController(current.sandboxController, sandboxController)
            ? { entry: current, observedChange: undefined } : undefined);
        const homeChange = readHomeChange();
        const needsSandboxCoverage = sandboxController && (retained?.entry.status !== 'ready' || retained.observedChange !== homeChange);
        if (needsSandboxCoverage || (!retained && (enrolledMachineId || managedId))) {
            const fullKey = inventoryKey(serverId, accountId, homeId, undefined, true);
            const fullReader = inventories.get(fullKey);
            const live = fullReader?.isCurrent() ? fullReader : undefined;
            const full = live ? { entry: live.get(), observedChange: live.getObservedChange() } : receipts?.get(fullKey);
            if (full?.entry.status === 'ready' && full.observedChange === homeChange) {
                let machines: readonly ManagedMachineV1[] | undefined;
                if (sandboxController) {
                    machines = full.entry.machines.filter(machine => isCurrentManagedSandboxOnControllerV1(machine, sandboxController));
                } else if (enrolledMachineId) {
                    const machine = live ? live.getEnrolledMachine(enrolledMachineId) : findLast(full.entry.machines, candidate =>
                        candidate.enrolledMachineId === enrolledMachineId && candidate.archivedAt === undefined);
                    machines = machine ? [machine] : EMPTY_ROWS;
                } else if (managedId && !isActionApprovalRequiredForAccount('machines.managed.get', { surface: 'ui' }, { serverId, accountId })) {
                    // A fleet row answers an exact Get only when that Get would not Ask first.
                    const machine = full.entry.machines.find(candidate => candidate.id === managedId);
                    if (machine) machines = [machine];
                }
                // An exact fleet answer borrows admission without keeping the fleet reader mounted.
                if (machines) retained = { ...full, entry: { ...full.entry, managedId, enrolledMachineId, sandboxController, includeArchived, machines } };
            }
        }
        // Reuse a settled observation only when it includes the latest Home change.
        const admitted = retained?.entry.status === 'ready' && retained.observedChange === homeChange;
        reader = createInventoryReader(serverId, accountId, homeId, managedId, includeArchived, executeAction,
            () => { if (inventories.get(key) === reader) {
                inventories.delete(key);
                // The change observation stays while receipts are retained, so a released inventory knows whether
                // it changed while away; it is one listener per inventory demand.
                notify();
            } }, notify, readHomeChange, retained, enrolledMachineId, sandboxController, admitted,
            (machines, absent, admitMembership) => {
                const rows = new Map(machines.map(machine => [machine.id, machine]));
                // A retained destination may remount before its next read settles.
                // Give it the same admitted rows as live projections, so an old
                // enrollment cannot redirect back from a confirmed-absent receipt.
                const receipts = lifetime?.isCurrent() ? demand.retained.get(lifetime) : undefined;
                for (const [receiptKey, retainedReceipt] of receipts ?? []) {
                    const receipt = retainedReceipt.entry;
                    if (receipt.accountId !== accountId || receipt.homeId !== homeId) continue;
                    const received = retainKeyedRows(receipt.machines, receivedMachineRows(receipt, rows, absent, admitMembership), machine => machine.id);
                    if (received !== receipt.machines) receipts?.set(receiptKey, { ...retainedReceipt, entry: { ...receipt, machines: received } });
                }
                for (const target of inventories.values()) if (target !== reader) target.receiveRows(serverId, accountId, homeId, rows, absent, admitMembership);
            });
        inventories.set(key, reader);
        demand.unsubscribe ??= observeInventoryChanges(demand);
    }
    return reader;
}

/** Borrow the same active inventory as the host hook; the last current consumer releases its read and observation. */
export function retainManagedMachineInventory(lifetime: ServerAccountScopeLifetime, listener: (entry: ManagedMachineInventoryEntry) => void,
    selection?: Readonly<{ managedId?: string; enrolledMachineId?: string }>) {
    const serverId = resolveServerProfileScopeIdForIdentifier(lifetime.scope.serverId) || lifetime.scope.serverId;
    const homeId = getServerProfileById(serverId)?.serverIdentityId;
    if (!homeId || !lifetime.isCurrent()) throw Object.assign(new Error('Managed inventory Account is unavailable'), { code: 'plugin_resource_unavailable' });
    const reader = getInventoryReader(serverId, lifetime.scope.accountId, homeId, selection?.managedId, false, execute,
        undefined, selection?.enrolledMachineId);
    const getSnapshot = () => reader.select(false);
    let last: ManagedMachineInventoryEntry | undefined;
    const release = reader.subscribe(lifetime, () => {
        const entry = getSnapshot();
        if (last === entry) return;
        last = entry;
        listener(entry);
    });
    return { getSnapshot, getMachine: (id: string) => {
        const machine = reader.getMachine(id);
        return !selection?.managedId && !selection?.enrolledMachineId && machine?.archivedAt !== undefined ? undefined : machine;
    }, getEnrolledMachine: reader.getEnrolledMachine,
        refresh: reader.refresh, dispose: release };
}

/** Observe only admitted resource absence, without starting or retaining list demand. */
export function useAdmittedManagedMachineAbsentEnrolledIds(serverId: string, binding: ServerCredentialAccountScopeBinding | null | undefined,
    executeAction: InventoryExecute = execute): ReadonlySet<string> {
    const demand = React.useMemo(() => inventoryDemand(executeAction), [executeAction]);
    const scopedServerId = resolveServerProfileScopeIdForIdentifier(serverId) || serverId;
    const homeId = getServerProfileById(scopedServerId)?.serverIdentityId;
    const subscribe = React.useCallback((listener: () => void) => {
        demand.observers.add(listener);
        return () => { demand.observers.delete(listener); };
    }, [demand]);
    const snapshot = React.useCallback(() => {
        if (!binding?.isCurrent() || !homeId) return '[]';
        const reader = demand.readers.get(inventoryKey(scopedServerId, binding.accountId, homeId, undefined, true));
        return reader?.isCurrent() ? reader.getAbsentEnrolledIdsKey() : '[]';
    }, [binding, demand, homeId, scopedServerId]);
    const absentIds = React.useSyncExternalStore(subscribe, snapshot, () => '[]');
    return React.useMemo(() => new Set(JSON.parse(absentIds) as string[]), [absentIds]);
}

/** Observe an addressed row already admitted by a demanded list; never start or retain list demand. */
export function useAdmittedManagedMachineRow(serverId: string, managedId: string, binding: ServerCredentialAccountScopeBinding | undefined,
    executeAction: InventoryExecute = execute): ManagedMachineV1 | undefined {
    const demand = React.useMemo(() => inventoryDemand(executeAction), [executeAction]);
    const homeId = getServerProfileById(serverId)?.serverIdentityId;
    const subscribe = React.useCallback((listener: () => void) => {
        demand.observers.add(listener);
        return () => { demand.observers.delete(listener); };
    }, [demand]);
    const snapshot = React.useCallback(() => {
        if (!binding?.isCurrent() || !homeId) return undefined;
        const reader = demand.readers.get(inventoryKey(serverId, binding.accountId, homeId, undefined, true));
        return reader?.isCurrent() ? reader.getMachine(managedId) : undefined;
    }, [binding, demand, homeId, managedId, serverId]);
    return React.useSyncExternalStore(subscribe, snapshot, () => undefined);
}

function subscribePresentedInventory(signal: LayoutPresentationSignal, start: (presented: boolean) => (() => void) | void) {
    let current = signal.get();
    let stop = start(current);
    const unsubscribe = signal.subscribe(() => {
        if (signal.get() === current) return;
        current = signal.get();
        stop?.();
        stop = start(current);
    });
    return () => { unsubscribe(); stop?.(); };
}

export type ManagedMachineMembershipInput = Readonly<{
    machines: readonly ManagedMachineV1[] | undefined;
    firstAnswerPending: boolean;
}>;

/** The collection's selected snapshots can read the shared receipt without subscribing React to the full entry. */
export function useHomeManagedMachineMembershipSource(serverId: string | undefined) {
    const presented = useLayoutPresentationSignal();
    const { binding, resolution } = useServerCredentialAccountScopeBinding(serverId);
    const homeId = serverId && getServerProfileById(serverId)?.serverIdentityId;
    return React.useMemo(() => {
        const demand = inventoryDemand(execute);
        const key = inventoryKey(serverId ?? '', binding?.accountId, homeId, undefined, true);
        const read = (): ManagedMachineMembershipInput => {
            if (!homeId || !binding?.isCurrent()) {
                return { machines: undefined, firstAnswerPending: Boolean(homeId && resolution.kind === 'resolving') };
            }
            const reader = demand.readers.get(key);
            const live = reader?.isCurrent() ? reader.get() : undefined;
            const lifetime = live ? null : captureActiveServerAccountScopeLifetime();
            const entry = live ?? (lifetime?.isCurrent() ? demand.retained.get(lifetime)?.get(key)?.entry : undefined);
            return { machines: entry?.machines,
                firstAnswerPending: entry?.asOf === undefined && (!entry || entry.status === 'loading') };
        };
        const subscribe = (listener: () => void) => subscribePresentedInventory(presented, visible => {
            if (!visible || !serverId || !homeId || !binding?.isCurrent()) return;
            const reader = getInventoryReader(serverId, binding.accountId, homeId, undefined, true, execute);
            return reader.subscribe(binding, listener);
        });
        return { read, subscribe };
    }, [binding, homeId, presented, resolution.kind, serverId]);
}

/** A demanded projection of the canonical server inventory, with no persisted UI resource state. */
export function useManagedMachineInventory<TExecute extends InventoryExecute = FrontDoorActionExecute>(serverIds: readonly string[], managedId?: string,
    requestedExecuteAction?: TExecute, includeArchived = false, enrolledMachineId?: string, controller?: ManagedControllerV1) {
    const controllerMachineId = controller?.machineId;
    const controllerInstallationId = controller?.installationId;
    const sandboxController = React.useMemo(() => controllerMachineId && controllerInstallationId
        ? { machineId: controllerMachineId, installationId: controllerInstallationId } : undefined,
    [controllerMachineId, controllerInstallationId]);
    const presentedSignal = useLayoutPresentationSignal();
    const executeAction = requestedExecuteAction ?? execute;
    const inventoryExecute = inventoryExecuteFor(executeAction);
    const idsKey = JSON.stringify([...new Set(serverIds.map(id => resolveServerProfileScopeIdForIdentifier(id) || id))].sort());
    const requestedIdsKey = JSON.stringify(serverIds);
    const ids = React.useMemo(() => JSON.parse(idsKey) as string[], [idsKey]);
    const accountScopes = useServerCredentialAccountScopeStates(ids);
    const bindings = React.useMemo(() => new Map([...accountScopes].flatMap(([serverId, state]) => state.binding ? [[serverId, state.binding] as const] : [])), [accountScopes]);
    const [entries, setEntries] = React.useState<Readonly<Record<string, ManagedMachineInventoryEntry>>>({});
    const reads = React.useRef(new Map<string, { binding: ServerCredentialAccountScopeBinding; key: string;
        executeAction: InventoryExecute; includeArchived: boolean; reader: InventoryReader; release(): void }>());
    const refreshAll = React.useCallback(() => {
        for (const { reader } of reads.current.values()) reader.refresh();
    }, []);
    React.useEffect(() => () => {
        for (const read of reads.current.values()) read.release();
        reads.current.clear();
    }, []);
    React.useEffect(() => {
        // Presentation only starts and stops this work: a subscription, so a show/hide renders nothing here.
        const start = (presented: boolean): (() => void) | void => {
            const keys = new Map(ids.map(serverId => [serverId, inventoryKey(
                serverId, bindings.get(serverId)?.accountId, getServerProfileById(serverId)?.serverIdentityId, managedId, includeArchived, enrolledMachineId, sandboxController,
            )]));
            for (const [serverId, read] of reads.current) {
                if (presented && read.binding === bindings.get(serverId) && read.binding.isCurrent() && read.reader.isCurrent()
                    && read.key === keys.get(serverId) && read.executeAction === inventoryExecute && read.includeArchived === includeArchived) continue;
                read.release(); reads.current.delete(serverId);
            }
            for (const serverId of ids) {
                const binding = bindings.get(serverId);
                const homeId = getServerProfileById(serverId)?.serverIdentityId;
                if (!presented || !binding?.isCurrent() || !homeId || reads.current.has(serverId)) continue;
                const key = keys.get(serverId)!;
                const reader = getInventoryReader(serverId, binding.accountId, homeId, managedId, includeArchived, inventoryExecute, entries[serverId], enrolledMachineId, sandboxController);
                const release = reader.subscribe(binding, () => {
                    const entry = reader.select(includeArchived);
                    setEntries(previous => previous[serverId] === entry ? previous : { ...previous, [serverId]: entry });
                });
                reads.current.set(serverId, { binding, key, executeAction: inventoryExecute, includeArchived, reader, release });
            }
            // Entry updates are projections, not new demand. Only binding/target changes reacquire a reader.
            // eslint-disable-next-line react-hooks/exhaustive-deps
        };
        return subscribePresentedInventory(presentedSignal, start);
    }, [bindings, ids, managedId, includeArchived, enrolledMachineId, sandboxController, inventoryExecute, presentedSignal]);

    const currentEntries = React.useMemo(() => {
        const result: Record<string, ManagedMachineInventoryEntry> = {};
        const lifetime = captureActiveServerAccountScopeLifetime();
        const retained = lifetime?.isCurrent() ? inventoryDemand(inventoryExecute).retained.get(lifetime) : undefined;
        for (const serverId of ids) {
            const binding = bindings.get(serverId);
            const resolution = accountScopes.get(serverId)?.resolution.kind;
            // Pending credential acquisition may borrow the active Account's display
            // receipt. Execution still requires the fresh binding and read below.
            const accountId = binding?.isCurrent() ? binding.accountId
                : (!resolution || resolution === 'resolving') && lifetime?.scope.serverId === serverId ? lifetime.scope.accountId : undefined;
            const cached = accountId ? retained?.get(inventoryKey(serverId, accountId,
                getServerProfileById(serverId)?.serverIdentityId, managedId, includeArchived, enrolledMachineId, sandboxController))?.entry : undefined;
            const entry = entries[serverId] ?? (cached ? { ...selectInventoryEntry(cached, includeArchived), status: 'loading' as const } : undefined);
            if (accountId && entry?.accountId === accountId && entry.managedId === managedId && entry.enrolledMachineId === enrolledMachineId
                && entry.homeId === getServerProfileById(serverId)?.serverIdentityId
                && sameController(entry.sandboxController, sandboxController)
                && (entry.includeArchived ?? false) === includeArchived) result[serverId] = entry;
        }
        return result;
    }, [accountScopes, bindings, entries, ids, managedId, includeArchived, enrolledMachineId, sandboxController, inventoryExecute]);

    const previousDisplay = React.useRef<{
        machinesByServerId: Readonly<Record<string, readonly ManagedMachineV1[]>>;
        machinesByEnrolledMachineIdByServerId: Readonly<Record<string, Readonly<Record<string, ManagedMachineV1>>>>;
    }>({ machinesByServerId: {}, machinesByEnrolledMachineIdByServerId: {} });
    const { machinesByServerId, machinesByEnrolledMachineIdByServerId } = React.useMemo(() => {
        const previous = previousDisplay.current;
        const rows = Object.fromEntries<readonly ManagedMachineV1[]>((JSON.parse(requestedIdsKey) as string[]).map(serverId => [serverId,
            currentEntries[resolveServerProfileScopeIdForIdentifier(serverId) || serverId]?.machines ?? EMPTY_ROWS,
        ]));
        const machinesByServerId = retainShallow(previous.machinesByServerId, rows);
        if (machinesByServerId === previous.machinesByServerId) return previous;
        const enrolled = Object.fromEntries<Readonly<Record<string, ManagedMachineV1>>>(Object.entries(machinesByServerId).map(([serverId, machines]) => {
            const retained = previous.machinesByEnrolledMachineIdByServerId[serverId];
            if (retained && machines === previous.machinesByServerId[serverId]) return [serverId, retained];
            const index = Object.fromEntries<ManagedMachineV1>(machines.flatMap(machine =>
                machine.archivedAt === undefined && machine.enrolledMachineId ? [[machine.enrolledMachineId, machine]] : []));
            return [serverId, retainShallow(retained, index)];
        }));
        const machinesByEnrolledMachineIdByServerId = retainShallow(previous.machinesByEnrolledMachineIdByServerId, enrolled);
        return previousDisplay.current = { machinesByServerId, machinesByEnrolledMachineIdByServerId };
    }, [currentEntries, requestedIdsKey]);

    let loading = false;
    let firstAnswerPending = false;
    for (const serverId of ids) {
        const pending = getServerProfileById(serverId)?.serverIdentityId
            && ((!accountScopes.has(serverId) || accountScopes.get(serverId)?.resolution.kind === 'resolving')
                || (bindings.has(serverId) && (!currentEntries[serverId] || currentEntries[serverId]?.status === 'loading')));
        if (!pending) continue;
        loading = true;
        // Active membership admits the collection even while archive recovery is
        // pending. Refreshes keep that receipt; terminal failures settle the wait.
        if (currentEntries[serverId]?.asOf === undefined) firstAnswerPending = true;
    }
    return { entries: currentEntries, machinesByServerId, machinesByEnrolledMachineIdByServerId, refresh: refreshAll, bindings, accountScopes, loading, firstAnswerPending, executeAction };
}

/**
 * Passive zero-RPC lookup of an already-admitted ready managed inventory for an exact Account + Home.
 * Returns undefined whenever no current ready inventory exists for that exact scope (fail-closed).
 */
export function readCurrentManagedMachineInventoryMachines(
    scope: ServerAccountScope,
    homeId: string,
    executeAction: InventoryExecute = execute,
    enrolledMachineId?: string,
    managedId?: string,
): readonly ManagedMachineV1[] | undefined {
    const resolvedServerId = resolveServerProfileScopeIdForIdentifier(scope.serverId) || scope.serverId;
    const demand = demandedInventories.get(inventoryExecuteFor(executeAction));
    if (!demand) return undefined;
    const key = inventoryKey(resolvedServerId, scope.accountId, homeId, managedId, !enrolledMachineId, managedId ? undefined : enrolledMachineId);
    const reader = demand.readers.get(key);
    if (reader?.isCurrent()) {
        const entry = reader.get();
        if (entry.status === 'ready' && entry.accountId === scope.accountId && entry.homeId === homeId) {
            return entry.machines;
        }
        return undefined;
    }
    const lifetime = captureActiveServerAccountScopeLifetime();
    if (
        lifetime?.isCurrent()
        && lifetime.scope.accountId === scope.accountId
        && areServerProfileIdentifiersEquivalent(lifetime.scope.serverId, scope.serverId)
    ) {
        const receipt = demand.retained.get(lifetime)?.get(key);
        if (
            receipt
            && receipt.observedChange === (demand.changes.get(resolvedServerId) ?? 0)
            && receipt.entry.status === 'ready'
            && receipt.entry.accountId === scope.accountId
            && receipt.entry.homeId === homeId
        ) {
            return receipt.entry.machines;
        }
    }
    return undefined;
}

registerCurrentManagedMachineInventoryReader((scope, homeId) => readCurrentManagedMachineInventoryMachines(scope, homeId));

registerAdmittedManagedEnrollmentNameReader(enrollment => {
    if (isEmbedWindowContext()) return undefined;
    const { scope, homeId, managedId, enrolledMachineId } = enrollment;
    const lifetime = captureActiveServerAccountScopeLifetime();
    if (!lifetime?.isCurrent() || lifetime.scope.accountId !== scope.accountId
        || !areServerProfileIdentifiersEquivalent(lifetime.scope.serverId, scope.serverId)) return undefined;
    const serverId = resolveServerProfileScopeIdForIdentifier(scope.serverId) || scope.serverId;
    if (getServerProfileById(serverId)?.serverIdentityId !== homeId) return undefined;
    // Borrow authorized List and Get receipts; labels never create demand.
    const exact = readCurrentManagedMachineInventoryMachines(scope, homeId, execute, enrolledMachineId, managedId);
    const enrollmentRows = readCurrentManagedMachineInventoryMachines(scope, homeId, execute, enrolledMachineId);
    const fleet = readCurrentManagedMachineInventoryMachines(scope, homeId, execute);
    const managed = indexInventoryRows(exact ?? EMPTY_ROWS).get(managedId)
        ?? indexInventoryRows(enrollmentRows ?? EMPTY_ROWS).get(managedId)
        ?? indexInventoryRows(fleet ?? EMPTY_ROWS).get(managedId);
    return readManagedNameForEnrollment(enrollment, enrolledMachineId, managed);
});
