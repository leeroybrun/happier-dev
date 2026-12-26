import type { ManagedOpaquePresetReadV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import type { ManagedMachineReadSnapshotV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import type { ManagedMachinePresetContentV1, ManagedMachinePresetRecipientProjectionV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetContentV1';

/**
 * The sole resize-sealing basis: an exact recipient projection already opened
 * at an Account custody boundary. It deliberately contains no audience list
 * and is never sent to Home.
 */
export type ManagedMachinePresetResizeProjectionBasisV1 = Readonly<{
    presetId: string;
    contentEncryptionMode: 'plain' | 'e2ee';
    recipientProjection: ManagedMachinePresetRecipientProjectionV1;
    resize: ManagedMachinePresetContentV1['resize'];
}>;
/** Whose included hours pay: a Team's, or without one the person's own. Empty when the content that says so can't be opened. */
export type ManagedMachineIncludedHoursV1 = Readonly<Partial<Extract<NonNullable<ManagedMachinePresetContentV1['funding']>, { kind: 'home' }>>>;
type ManagedMachinePresetReadSnapshotBasisV1 = Readonly<{
    originalRead: ManagedOpaquePresetReadV1;
    resizeBasis?: ManagedMachinePresetResizeProjectionBasisV1;
    launchName?: string;
    imageRevision?: number;
    projectFiles?: ManagedMachinePresetContentV1['projectFiles'];
    includedHours?: ManagedMachineIncludedHoursV1;
}>;
const managedMachinePresetReadSnapshotBasisV1: unique symbol = Symbol('managedMachinePresetReadSnapshotBasisV1');
type ManagedMachineReadSnapshotWithBasisV1 = ManagedMachineReadSnapshotV1 & Readonly<{
    [managedMachinePresetReadSnapshotBasisV1]?: ManagedMachinePresetReadSnapshotBasisV1;
}>;

export function attachManagedMachineReadSnapshotBasis(machine: ManagedMachineReadSnapshotV1,
    basis: ManagedMachinePresetReadSnapshotBasisV1): ManagedMachineReadSnapshotV1 {
    const local = { ...machine } as ManagedMachineReadSnapshotWithBasisV1;
    Object.defineProperty(local, managedMachinePresetReadSnapshotBasisV1, {
        value: Object.freeze(basis), enumerable: false, configurable: false, writable: false,
    });
    return local;
}

export function readManagedMachineReadSnapshotBasis(machine: ManagedMachineReadSnapshotV1): ManagedMachinePresetReadSnapshotBasisV1 | null {
    const candidate = Object.getOwnPropertyDescriptor(machine, managedMachinePresetReadSnapshotBasisV1)?.value;
    if (!candidate || typeof candidate !== 'object') return null;
    const basis = candidate as ManagedMachinePresetReadSnapshotBasisV1;
    const original = basis.originalRead.machine;
    const preset = machine.preset;
    if (machine.id !== original.id || machine.homeId !== original.homeId || !preset
        || preset.id !== original.preset.id || preset.revision !== original.preset.revision
        || preset.contentEncryptionMode !== original.preset.contentEncryptionMode) return null;
    return basis;
}

/** Whether this client opened the row at an Account custody boundary. */
export function hasManagedMachineReadSnapshotBasis(machine: ManagedMachineReadSnapshotV1): boolean {
    return Object.hasOwn(machine, managedMachinePresetReadSnapshotBasisV1);
}

/** The included hours that pay for this Machine; `null` when an account at its provider does. */
export function readManagedMachineIncludedHours(machine: ManagedMachineReadSnapshotV1): ManagedMachineIncludedHoursV1 | null {
    return readManagedMachineReadSnapshotBasis(machine)?.includedHours ?? null;
}
