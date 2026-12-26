import type { ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';

type CurrentManagedMachineInventoryReader = (
    scope: ServerAccountScope,
    homeId: string,
) => readonly ManagedMachineV1[] | undefined;

let currentReader: CurrentManagedMachineInventoryReader | null = null;

/**
 * Registered by `useManagedMachineInventory` when loaded so lightweight consumers
 * can passively consult an already-admitted current inventory without pulling the
 * front-door action executor graph into their module tree.
 */
export function registerCurrentManagedMachineInventoryReader(reader: CurrentManagedMachineInventoryReader): void {
    currentReader = reader;
}

export function readCurrentManagedMachineInventoryMachines(
    scope: ServerAccountScope,
    homeId: string,
): readonly ManagedMachineV1[] | undefined {
    return currentReader ? currentReader(scope, homeId) : undefined;
}

export type AdmittedManagedEnrollment = Readonly<{
    scope: ServerAccountScope;
    homeId: string;
    managedId: string;
    enrolledMachineId: string;
}>;

type EnrollmentNameReader = (enrollment: AdmittedManagedEnrollment) => string | undefined;
let readEnrollmentName: EnrollmentNameReader | undefined;

export function registerAdmittedManagedEnrollmentNameReader(read: EnrollmentNameReader): void {
    readEnrollmentName = read;
}

export function readAdmittedManagedEnrollmentName(enrollment: AdmittedManagedEnrollment): string | undefined {
    return readEnrollmentName?.(enrollment);
}

const nameObservers = new Map<string, Map<string, Set<() => void>>>();

function nameScopeKey(scope: ServerAccountScope, homeId: string): string {
    return JSON.stringify([scope.serverId, scope.accountId, homeId]);
}

export function subscribeAdmittedManagedEnrollmentName(enrollment: AdmittedManagedEnrollment, listener: () => void): () => void {
    const key = nameScopeKey(enrollment.scope, enrollment.homeId);
    const rows = nameObservers.get(key) ?? new Map<string, Set<() => void>>();
    const listeners = rows.get(enrollment.managedId) ?? new Set<() => void>();
    listeners.add(listener);
    rows.set(enrollment.managedId, listeners);
    nameObservers.set(key, rows);
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0) rows.delete(enrollment.managedId);
        if (rows.size === 0) nameObservers.delete(key);
    };
}

export function publishAdmittedManagedEnrollmentNameChanges(scope: ServerAccountScope, homeId: string,
    before: ReadonlyMap<string, ManagedMachineV1>, after: ReadonlyMap<string, ManagedMachineV1>): void {
    const observers = nameObservers.get(nameScopeKey(scope, homeId));
    if (!observers) return;
    for (const [id, row] of after) {
        if (before.get(id) !== row) for (const listener of observers.get(id) ?? []) listener();
    }
    for (const id of before.keys()) {
        if (!after.has(id)) for (const listener of observers.get(id) ?? []) listener();
    }
}

export function invalidateAdmittedManagedEnrollmentNames(scope: ServerAccountScope, homeId: string, ids?: readonly string[]): void {
    const rows = nameObservers.get(nameScopeKey(scope, homeId));
    if (!rows) return;
    for (const id of ids ?? rows.keys()) for (const listener of rows.get(id) ?? []) listener();
}
