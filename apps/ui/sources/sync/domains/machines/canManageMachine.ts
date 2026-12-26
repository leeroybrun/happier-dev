import type { Machine } from '@/sync/domains/state/storageTypes';

/** Use the published role for Manage. */
export function canManageMachine(machine: Pick<Machine, 'access'> | null | undefined): boolean {
    return machine?.access?.role === 'manage';
}

/** The published role on a known machine held by another Account. */
export function readForeignMachineRole(machine: Pick<Machine, 'access'> | null | undefined, accountId: string | undefined) {
    const access = machine?.access;
    return accountId && access && access.custodian.accountId !== accountId ? access.role : undefined;
}
