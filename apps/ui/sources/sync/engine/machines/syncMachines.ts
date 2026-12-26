import { haveSameMachineContentAuthority } from '@/sync/domains/machines/machineContentAuthority';
import { canRetainOpenedMachineContent, createLockedMachineView, decodePlainMachineDaemonState, decodePlainMachineMetadata, normalizePlainMachineRow, readMachineIdentityFields, readMachinePublishedContext, type FetchedMachineRow } from '@/sync/domains/machines/normalizePlainMachineRow';
export type { FetchedMachineRow } from '@/sync/domains/machines/normalizePlainMachineRow';
import { isMachineRetiredForKeyPreparationV1 } from '@happier-dev/protocol/machines/prepareMachineDataKeyEnvelopesV1';
import { readAccountE2eeCustody, type AuthCredentials } from '@/auth/storage/tokenStorage';
import { admitMachineRowPlainMode } from '@happier-dev/sync-client';
import { log } from '@/log';
import type { Machine, MachineLockedReason } from '@/sync/domains/state/storageTypes';
import { serverFetch, StaleServerGenerationError } from '@/sync/http/client';
import { createTaskLimiter } from '@/sync/runtime/orchestration/runTasksWithLimit';
import { buildMachineDisplayRenderableFromMachine, type MachineDisplayRenderable } from '@/sync/domains/machines/machineDisplayRenderable';
import type { MachineDisplayCacheEntryV1 } from '@/sync/domains/state/warmCachePersistence';
import { isPlainMachineDataKeyMarker, resolvePublishedMachineDataEncryptionKeyV1 } from '@happier-dev/protocol/machines/machineStoredContent';
import { resolveRunnerMachineContentKeyTrustV1 } from '@/sync/domains/machines/runnerMachineContentKeyTrust';
import type { Encryption, MachineEncryptionContext, MachineEncryptionContextInput } from '@/sync/encryption/encryption';
import { readMachineEncryptionContextInput } from '@/sync/encryption/machineEncryption';
import { isDataKeyOpeningCancelled } from '@/sync/encryption/dataKeyOpenings';
import { parseToken } from '@/utils/auth/parseToken';
import { AccessibleMachineAccessStoredReadV1Schema, MACHINE_OWNER_SHARE_REQUIRED } from '@happier-dev/protocol/machines/machineAccessV1';
import { projectMachinePublishedMetadataFromRowV1 } from '@happier-dev/protocol/machines/machinePublishedContentV1';
import { yieldToEventLoop } from '@/sync/encryption/cryptoBatchYield';
import { isMachineOnline } from '@/utils/sessions/machineUtils';
import { hasCurrentMachineContent, readObservedMachineDaemonStateVersion } from '@/sync/domains/machines/resolveServerScopedMachines';
import { readMachineCensus, readMachineRows } from '@/sync/api/machines/machineRowsApi';
import { createCanonicalJsonSigningInput } from '@happier-dev/plugin-sdk';
import { resolveAuthCredentialsScopeKey } from '@/auth/storage/resolveAuthCredentialsScopeKey';
import { getActiveServerHomeCarrier, getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { canonicalizeServerUrl } from '@/sync/domains/server/url/serverUrlCanonical';
import { readHomeAccountReadRevision } from '@/sync/runtime/orchestration/homeAccountChange';
import type { CapturedServerReadTransport } from '@/sync/runtime/orchestration/serverScopedRpc/capturedServerReadTransport';
import { isMachineActivityPlaceholder, readMachineActivity } from '@/sync/domains/machines/machineActivity';
import { areStoredMachineSemanticsEqual } from '@/sync/store/domains/areStoredMachinesEqual';
import { createHydrationPublication } from './hydrationPublication';

type MachineEncryption = {
    decryptMetadata: (version: number, value: string) => Promise<any>;
    decryptDaemonState: (version: number, value: string) => Promise<any>;
};

type SyncEncryption = {
    decryptEncryptionKeys: Encryption['decryptEncryptionKeys'];
    initializeMachines: (machineKeysMap: Map<string, Uint8Array | null>, unavailableMachineIds?: ReadonlySet<string>, options?: Readonly<{ isMachineCurrent?: (machineId: string) => boolean }>) => Promise<void>;
    getMachineEncryption: (machineId: string) => MachineEncryption | null;
    captureMachineEncryptionContext: (machineId: string, input: MachineEncryptionContextInput) => MachineEncryptionContext;
    captureMachineEncryptionContextRead: () => (machineId: string) => boolean;
};

/**
 * An unwrapped machine data key together with the exact wrapped envelope it came from.
 *
 * Carrying the envelope with the key is what makes the cache safe to read: a refresh may
 * reuse a plaintext key only when the server still reports the same envelope, so a
 * rotated key is never missed and no machine is left holding a key it no longer uses.
 * Keeping the two in one entry makes "a key whose source envelope is unknown"
 * unrepresentable.
 */
export type MachineDataKeyCacheEntry = Readonly<{
    envelope: string;
    dataKey: Uint8Array;
}>;

/** A row is the viewer's own unless its published access names another custodian. */
export function isMachineRowOwnedBy(machine: Pick<FetchedMachineRow, 'access'>, viewerAccountId: string | null): boolean {
    if (machine.access === undefined) return true;
    const access = AccessibleMachineAccessStoredReadV1Schema.safeParse(machine.access);
    return access.success && access.data.custodian.accountId === viewerAccountId;
}

/** Excludes revoked, replaced and foreign-owned Machines from the selected census. */
export async function fetchLiveOwnedMachineRows(params: MachineRosterRequest & Readonly<{
    accountId: string;
}>): Promise<readonly FetchedMachineRow[]> {
    return (await fetchMachineRows(params)).filter(row =>
        isMachineRowOwnedBy(row, params.accountId) && !isMachineRetiredForKeyPreparationV1(row));
}

type MachineCensusRequest = Readonly<{
    credentials: AuthCredentials;
    request?: (path: string, init: RequestInit) => Promise<Response>;
    readTransport?: CapturedServerReadTransport;
    signal?: AbortSignal;
    fresh?: boolean;
    compactRevoked?: true;
    /** Inventory callers that use presence and identity but never open offline state. */
    daemonStateScope?: 'active';
}>;

type MachineRosterRequest = Omit<MachineCensusRequest, 'daemonStateScope'> & Readonly<{
    /** Account encryption conversion needs offline content, including Kept Session state. */
    daemonStateScope: 'active' | 'full';
}>;

export async function fetchMachineRows(params: MachineRosterRequest): Promise<readonly FetchedMachineRow[]> {
    const { rows } = await fetchMachineCensus({ ...params,
        daemonStateScope: params.daemonStateScope === 'active' ? 'active' : undefined });
    if (!rows) throw new Error('Unconditional Machine census returned no rows');
    return rows;
}

function fetchMachineCensus(params: MachineCensusRequest, validator?: string) {
    const request =
        params.request
        ?? ((path: string, init: RequestInit) =>
            serverFetch(path, init, { includeAuth: false }));
    let sharedScopeKey: string | undefined;
    if (!params.readTransport && !params.request) {
        const active = getActiveServerSnapshot();
        const serverId = resolveServerProfileScopeIdForIdentifier(active.serverId);
        const homeCarrier = getActiveServerHomeCarrier();
        const bindingKey = createCanonicalJsonSigningInput([
            'home-read-v1', serverId, canonicalizeServerUrl(active.serverUrl),
            homeCarrier?.endpointId ?? null, resolveAuthCredentialsScopeKey(params.credentials),
        ]);
        sharedScopeKey = JSON.stringify([bindingKey, readHomeAccountReadRevision(active.serverId)]);
    }
    // Sync also supplies retained Session/recent-path replacement identity. The
    // visible Machine selectors still exclude revoked rows from discovery.
    return readMachineCensus({ request, readTransport: params.readTransport, sharedScopeKey, signal: params.signal, fresh: params.fresh, compactRevoked: params.compactRevoked, daemonStateScope: params.daemonStateScope, validator,
        headers: {
            'Authorization': `Bearer ${params.credentials.token}`,
            'Content-Type': 'application/json',
        },
    });
}

/**
 * A hydrating row's daemon-state version names the daemon state it holds opened. Before an encrypted
 * daemon state opens, the display shell holds none: the published revision stays a hint (`keyBasis`)
 * instead of claiming that version, so opening its metadata and then its daemon state only ever
 * advances the version. Locked views hold nothing opened either (0).
 */
function readUnopenedDaemonStateVersion(machine: FetchedMachineRow): number {
    return typeof machine.daemonState === 'string' && machine.daemonState.length > 0 ? 0 : machine.daemonStateVersion ?? 0;
}

const warnedMachineDataEncryptionKeyFailuresByEncryption = new WeakMap<SyncEncryption, Set<string>>();

function warnMachineDataEncryptionKeyDecryptFailureOnce(encryption: SyncEncryption, machineId: string): void {
    let warnedMachineIds = warnedMachineDataEncryptionKeyFailuresByEncryption.get(encryption);
    if (!warnedMachineIds) {
        warnedMachineIds = new Set<string>();
        warnedMachineDataEncryptionKeyFailuresByEncryption.set(encryption, warnedMachineIds);
    }
    if (warnedMachineIds.has(machineId)) return;
    warnedMachineIds.add(machineId);
    console.warn(`Failed to decrypt data encryption key for machine ${machineId}; machine encryption is unavailable.`);
}

export async function buildUpdatedMachineFromSocketUpdate(params: {
    machineUpdate: any;
    updateSeq: number;
    updateCreatedAt: number;
    existingMachine: Machine | undefined;
    keyBasis?: Machine['keyBasis'];
    getMachineEncryption: (machineId: string) => MachineEncryption | null | undefined;
}): Promise<Machine | null> {
    const { machineUpdate, updateCreatedAt, existingMachine, getMachineEncryption } = params;
    const existingActivity = existingMachine ? readMachineActivity(existingMachine) : null;

    const machineId = machineUpdate.machineId; // Changed from .id to .machineId

    const nextRevokedAt = (() => {
        const revokedAt = machineUpdate.revokedAt;
        if (revokedAt === null) return null;
        if (typeof revokedAt === 'number' && Number.isFinite(revokedAt) && revokedAt > 0) return revokedAt;
        return existingMachine?.revokedAt ?? null;
    })();

    // Create or update machine with all required fields
    const updatedMachine: Machine = {
        id: machineId,
        ...(machineUpdate.managedMachineRef !== undefined ? { managedMachineRef: machineUpdate.managedMachineRef }
            : existingMachine?.managedMachineRef !== undefined ? { managedMachineRef: existingMachine.managedMachineRef } : {}),
        ...(machineUpdate.managedInputRuntime !== undefined ? { managedInputRuntime: machineUpdate.managedInputRuntime }
            : existingMachine?.managedInputRuntime !== undefined ? { managedInputRuntime: existingMachine.managedInputRuntime } : {}),
        ...(existingMachine?.deploymentApp !== undefined ? { deploymentApp: existingMachine.deploymentApp } : {}),
        // IMPORTANT: socket UpdateContainer.seq is an account cursor, not the machine entity seq.
        seq: existingMachine?.seq ?? 0,
        createdAt: existingMachine?.createdAt ?? updateCreatedAt,
        updatedAt: updateCreatedAt,
        active: nextRevokedAt ? false : (machineUpdate.active ?? existingActivity?.active ?? false),
        activeAt: machineUpdate.activeAt ?? existingActivity?.activeAt ?? updateCreatedAt,
        revokedAt: nextRevokedAt,
        metadata: existingMachine?.metadata ?? null,
        metadataVersion: existingMachine?.metadataVersion ?? 0,
        daemonState: existingMachine?.daemonState ?? null,
        daemonStateVersion: existingMachine?.daemonStateVersion ?? 0,
        ...(existingMachine?.offlineDaemonStateOmitted ? { offlineDaemonStateOmitted: true as const } : {}),
        ...readMachineIdentityFields({
            ...existingMachine,
            ...machineUpdate,
        }),
        ...(nextRevokedAt && existingMachine?.historicalContentOmitted ? { historicalContentOmitted: true as const } : {}),
        ...(existingMachine?.storageMode ? { storageMode: existingMachine.storageMode } : {}),
        ...(existingMachine?.availability ? { availability: existingMachine.availability } : {}),
        ...(existingMachine?.access ? { access: existingMachine.access } : {}),
        ...(existingMachine?.isShared !== undefined ? { isShared: existingMachine.isShared } : {}),
        ...(existingMachine?.keyBasis !== undefined ? { keyBasis: existingMachine.keyBasis } : {}),
        ...(params.keyBasis !== undefined ? { keyBasis: params.keyBasis } : {}),
        ...(existingMachine?.dataEncryptionKey !== undefined ? { dataEncryptionKey: existingMachine.dataEncryptionKey } : {}),
    };
    // Content patches do not republish the capability projection. Re-parsing
    // its retained object would look like an identity change to in-flight reads.
    if (existingMachine && !('operationProtocolCapabilities' in machineUpdate)
        && !('operationProtocolCapabilitiesRevision' in machineUpdate)) {
        updatedMachine.operationProtocolCapabilities = existingMachine.operationProtocolCapabilities;
        updatedMachine.operationProtocolCapabilitiesRevision = existingMachine.operationProtocolCapabilitiesRevision;
    }

    // Socket content never widens the current access projection; list refresh owns access changes.
    if (existingMachine?.isShared && existingMachine.access?.accessState !== 'ready') return updatedMachine;
    const projectChildFact = () => {
        if (machineUpdate.devcontainerChild !== undefined
            || (machineUpdate.metadata && machineUpdate.metadata.version > (existingMachine?.metadataVersion ?? 0))) {
            updatedMachine.metadata = projectMachinePublishedMetadataFromRowV1(updatedMachine.metadata, machineUpdate.devcontainerChild);
        }
    };
    const qualifyOpenedContent = () => {
        if (updatedMachine.metadata && updatedMachine.availability?.kind !== 'locked') {
            // Availability retains opened presentation; the inventory owner's
            // current-content check separately admits fresh execution.
            const retainedAdmission = canRetainOpenedMachineContent(updatedMachine, existingMachine);
            const hasCurrentContent = hasCurrentMachineContent(updatedMachine);
            updatedMachine.availability = hasCurrentContent || retainedAdmission ? { kind: 'available' } : undefined;
            if (hasCurrentContent && existingMachine && updatedMachine.daemonState !== null
                && updatedMachine.daemonStateVersion === machineUpdate.daemonState?.version
                && updatedMachine.daemonStateVersion > existingMachine.daemonStateVersion) {
                updatedMachine.daemonStatePushCursor = params.updateSeq;
            }
        }
    };

    if (existingMachine?.storageMode === 'plain') {
        let contentUnreadable = false;
        const metadataUpdate = machineUpdate.metadata;
        if (
            metadataUpdate
            && typeof metadataUpdate.version === 'number'
            && metadataUpdate.version > (existingMachine.metadataVersion ?? 0)
        ) {
            try {
                updatedMachine.metadata = decodePlainMachineMetadata(metadataUpdate.value);
                if (!updatedMachine.metadata) contentUnreadable = true;
                updatedMachine.metadataVersion = metadataUpdate.version;
            } catch (error) {
                contentUnreadable = true;
                console.error(`Failed to read plaintext machine metadata for ${machineId}:`, error);
            }
        }
        const daemonStateUpdate = machineUpdate.daemonState;
        if (
            daemonStateUpdate
            && typeof daemonStateUpdate.version === 'number'
            && (daemonStateUpdate.version > existingMachine.daemonStateVersion
                || daemonStateUpdate.version === existingMachine.daemonStateVersion && existingMachine.offlineDaemonStateOmitted)
        ) {
            try {
                updatedMachine.daemonState = decodePlainMachineDaemonState(daemonStateUpdate.value);
                updatedMachine.daemonStateVersion = daemonStateUpdate.version;
                delete updatedMachine.offlineDaemonStateOmitted;
            } catch (error) {
                contentUnreadable = true;
                console.error(`Failed to read plaintext machine daemon state for ${machineId}:`, error);
            }
        }
        if (contentUnreadable) {
            updatedMachine.availability = {
                kind: 'locked',
                reason: 'content_unreadable',
            };
        }
        projectChildFact();
        qualifyOpenedContent();
        return updatedMachine;
    }

    // Get machine-specific encryption (might not exist if machine wasn't initialized).
    // We still preserve freshness fields without it so the UI can reflect the
    // latest online/active state while a full machine refresh is pending.
    const machineEncryption = getMachineEncryption(machineId);
    if (!machineEncryption) {
        if (!machineUpdate.metadata) projectChildFact();
        qualifyOpenedContent();
        return updatedMachine;
    }

    // If metadata is provided, decrypt and update it
    const metadataUpdate = machineUpdate.metadata;
    if (metadataUpdate) {
        const existingVersion = existingMachine?.metadataVersion ?? 0;
        if (typeof metadataUpdate.version === 'number' && metadataUpdate.version <= existingVersion) {
            // Ignore stale/out-of-order update
        } else {
            try {
                const metadata = await machineEncryption.decryptMetadata(metadataUpdate.version, metadataUpdate.value);
                updatedMachine.metadata = metadata;
                updatedMachine.metadataVersion = metadataUpdate.version;
            } catch (error) {
                console.error(`Failed to decrypt machine metadata for ${machineId}:`, error);
            }
        }
    }

    // If daemonState is provided, decrypt and update it
    const daemonStateUpdate = machineUpdate.daemonState;
    if (daemonStateUpdate) {
        const existingVersion = existingMachine?.daemonStateVersion ?? 0;
        if (typeof daemonStateUpdate.version === 'number'
            && (daemonStateUpdate.version < existingVersion
                || daemonStateUpdate.version === existingVersion && !existingMachine?.offlineDaemonStateOmitted)) {
            // Ignore stale/out-of-order update
        } else {
            try {
                const daemonState = await machineEncryption.decryptDaemonState(daemonStateUpdate.version, daemonStateUpdate.value);
                // A copy that can't be read leaves the last opened one in place; an empty one clears it.
                if (daemonState || !daemonStateUpdate.value) {
                    updatedMachine.daemonState = daemonState;
                    updatedMachine.daemonStateVersion = daemonStateUpdate.version;
                    delete updatedMachine.offlineDaemonStateOmitted;
                }
            } catch (error) {
                console.error(`Failed to decrypt machine daemonState for ${machineId}:`, error);
            }
        }
    }

    projectChildFact();
    if (getMachineEncryption(machineId) !== machineEncryption) return null;
    qualifyOpenedContent();
    return updatedMachine;
}

/** Presence and same-key version hints cannot retire a captured content/access read. */
function isMachineReadSnapshotCurrent(
    current: Machine | null | undefined,
    captured: Machine | null | undefined,
): boolean {
    if (current === captured) return true;
    if (!current) return false;
    if (!captured) {
        return isMachineActivityPlaceholder(current);
    }
    return Object.keys(current).length === Object.keys(captured).length
        && Object.entries(current).every(([key, value]) => {
            if (key === 'active' || key === 'activeAt' || key === 'updatedAt') return true;
            // Socket hints replace the basis object as published versions advance.
            // Only its key identity retires this read; hydration still withholds
            // execution until both opened fields satisfy the latest version hints.
            if (key === 'keyBasis') return current.keyBasis?.dataEncryptionKey === captured.keyBasis?.dataEncryptionKey;
            return value === captured[key as keyof Machine];
        });
}

/** Opened socket content can advance one field while the list opens the other. */
function isMachineHydrationSnapshotCurrent(current: Machine | null, captured: Machine | null | undefined): boolean {
    if (isMachineReadSnapshotCurrent(current, captured)) return true;
    if (!current || !captured || current.availability?.kind === 'locked'
        || current.metadataVersion < captured.metadataVersion || current.daemonStateVersion < captured.daemonStateVersion) return false;
    return Object.keys({ ...captured, ...current }).every(key => {
        if (key === 'active' || key === 'activeAt' || key === 'updatedAt'
            || key === 'metadata' || key === 'metadataVersion' || key === 'daemonState' || key === 'daemonStateVersion'
            || key === 'offlineDaemonStateOmitted') return true;
        if (key === 'availability') return current.availability?.kind === 'available' || current.availability === captured.availability;
        if (key === 'keyBasis') return current.keyBasis?.dataEncryptionKey === captured.keyBasis?.dataEncryptionKey;
        return current[key as keyof Machine] === captured[key as keyof Machine];
    });
}

export type MachineInventorySelectionMode = true | 'reconcileMissing';

export async function fetchAndApplyMachines(params: {
    credentials: AuthCredentials;
    /** A named push refreshes these rows through the existing captured exact reader. */
    machineIds?: readonly string[];
    /** Explicit selection reads named rows even when cold. Reconciliation can census on omission. */
    exactSelection?: MachineInventorySelectionMode;
    daemonStateScope?: 'active';
    /** Persisted custodian Account mode for owner rows without an access projection. */
    expectedAccountMode?: 'plain' | 'e2ee';
    readAccountMode?: () => Promise<'plain' | 'e2ee'>;
    encryption: SyncEncryption | null;
    machineDataKeys: Map<string, MachineDataKeyCacheEntry>;
    request?: (path: string, init: RequestInit) => Promise<Response>;
    readTransport?: CapturedServerReadTransport;
    signal?: AbortSignal;
    /** Accepted raw rows carry the published key/content basis beside hydrated display rows. */
    applyMachines: (machines: Machine[], replace: boolean, publishedRows: readonly FetchedMachineRow[],
        warmDisplays?: readonly MachineDisplayRenderable[]) => void;
    /** One admitted census, independently of warm and display-hydration publications. */
    onRowsObserved?: (machines: readonly FetchedMachineRow[]) => void;
    getExistingMachine?: (machineId: string) => Machine | null | undefined;
    /** Canonical immutable rows also fence keyless Plain/access reads before HTTP yields. */
    getMachineSnapshot?: () => Readonly<Record<string, Machine | undefined>>;
    displayFirst?: boolean;
    getCachedMachineDisplayEntry?: (machineId: string) => MachineDisplayCacheEntryV1 | undefined;
    machineDisplayHydrationConcurrencyLimit?: number;
    shouldContinue?: () => boolean;
    /**
     * Called when the machine list itself could not be read (transport failure or a non-OK
     * response), so the list owner can end its loading state instead of waiting forever.
     */
    onListUnavailable?: (error: unknown) => void;
    /** Called after the complete list is published, including display-first hydration. */
    onListComplete?: () => void;
    /** The active scope owns the validator for its successfully applied census. */
    censusValidator?: string;
    onCensusValidator?: (validator: string | null) => void;
    /**
     * When true, publish a complete inventory replacement only while its
     * captured membership is current; omission can mean withdrawn access.
     *
     * Defaults to false to keep machine lists stable during transient server
     * inconsistencies (SWR-style) and to avoid confusing UI flicker.
     */
    replace?: boolean;
    /** Exact Home identity for creator-authenticated Runner Machine key proof. */
    sourceServerId?: string | null;
    /**
     * When true, propagate network/HTTP/parse failures to the caller.
     *
     * Defaults to false so callers can use SWR-style refresh semantics without
     * spurious error surfaces.
     */
    throwOnError?: boolean;
}): Promise<void> {
    if (params.machineIds?.length === 0) return;
    const { credentials, encryption, machineDataKeys, applyMachines } = params;
    let viewerAccountId: string | null = null;
    try { viewerAccountId = parseToken(credentials.token); } catch { /* Historical token-only Plain reads need no content key. */ }
    const concurrencyLimit = Math.max(1, Math.trunc(params.machineDisplayHydrationConcurrencyLimit ?? 4));
    const shouldContinue = params.shouldContinue ?? (() => true);
    const throwOnError = params.throwOnError === true;
    const isRequestMachineContextCurrent = encryption?.captureMachineEncryptionContextRead();
    const requestMachineSnapshot = params.getMachineSnapshot?.();
    const isCensusMembershipCurrent = () => !requestMachineSnapshot || !params.getMachineSnapshot
        || Object.entries(params.getMachineSnapshot()).every(([id, machine]) =>
            isMachineReadSnapshotCurrent(machine, incumbentRows.get(id) ?? requestMachineSnapshot[id]));

    let machines: readonly FetchedMachineRow[];
    let completeCensus = false;
    const reportsListStatus = () => params.exactSelection === undefined || completeCensus;
    let expectedAccountMode = params.expectedAccountMode;
    let nextValidator: string | null = null;
    try {
        // New/unknown discovery still uses the persistent-only census. Exact
        // selection also admits Session runners and must not broaden discovery.
        const knownSelection = params.machineIds?.every(id => requestMachineSnapshot?.[id] ?? params.getExistingMachine?.(id));
        const selectionSource = params.readTransport ? { readTransport: params.readTransport }
            : params.request ? { request: params.request } : undefined;
        const selected = (params.exactSelection || knownSelection && params.readTransport) && params.machineIds && selectionSource
            ? await readMachineRows({ ...selectionSource, machineIds: params.machineIds, signal: params.signal }) : undefined;
        // The exact wire also serves key-preparation readers with sparse rows.
        // Inventory publication needs the complete liveness/identity carriers.
        const selectedRows = selected && [...selected.values()].flatMap(row => row
            && typeof row.seq === 'number' && typeof row.active === 'boolean' && typeof row.activeAt === 'number'
            && typeof row.createdAt === 'number' && typeof row.updatedAt === 'number'
            ? [{ ...row, seq: row.seq, active: row.active, activeAt: row.activeAt, createdAt: row.createdAt, updatedAt: row.updatedAt }]
            : []);
        // Only a complete current census owns withdrawal by omission. Keep that
        // recovery for an absent/inaccessible row; ordinary named changes patch.
        completeCensus = params.exactSelection !== true && (!selectedRows || selectedRows.length !== selected!.size);
        if (completeCensus) {
            const census = await fetchMachineCensus({ credentials, request: params.request,
                readTransport: params.readTransport, signal: params.signal, compactRevoked: true,
                daemonStateScope: params.daemonStateScope }, params.censusValidator);
            if (!shouldContinue()) return;
            if (!census.rows) {
                params.onListComplete?.();
                return;
            }
            // A full reply may only earn a validator after authoritative replacement.
            params.onCensusValidator?.(null);
            nextValidator = census.validator;
            machines = census.rows;
        } else machines = selectedRows ?? [];
        if (expectedAccountMode === undefined && params.readAccountMode && machines.some((machine) => machine.access === undefined)) {
            if (!shouldContinue()) return;
            expectedAccountMode = await params.readAccountMode();
        }
    } catch (error) {
        // A retired prepared read says nothing about the current Home's availability.
        if (error instanceof StaleServerGenerationError) return;
        if (reportsListStatus() && shouldContinue()) params.onListUnavailable?.(error);
        if (throwOnError) {
            throw error;
        }
        return;
    }

    if (!shouldContinue()) {
        return;
    }

    let hasOlderRows = false;
    const currentMachineSnapshot = params.getMachineSnapshot?.();
    const rowIsNotOlder = (machine: FetchedMachineRow) => {
        const existing = params.getExistingMachine?.(machine.id) ?? params.getMachineSnapshot?.()[machine.id];
        return !existing || (machine.metadataVersion >= existing.metadataVersion
            && (machine.daemonStateVersion ?? 0) >= readObservedMachineDaemonStateVersion(existing));
    };
    machines = machines.filter((machine) => {
        const accepted = rowIsNotOlder(machine) && isRequestMachineContextCurrent?.(machine.id) !== false
            && (!requestMachineSnapshot || isMachineReadSnapshotCurrent(currentMachineSnapshot?.[machine.id], requestMachineSnapshot[machine.id]));
        if (!accepted) hasOlderRows = true;
        return accepted;
    });
    machines = machines.map((machine) => {
        if (machine.access === undefined) return machine;
        const parsedAccess = AccessibleMachineAccessStoredReadV1Schema.safeParse(machine.access);
        const access = parsedAccess.success ? parsedAccess.data : undefined;
        return {
            ...machine,
            access,
            isShared: !(access !== undefined && access.custodian.accountId === viewerAccountId),
        };
    });
    const accessLockedReason = (machine: FetchedMachineRow): MachineLockedReason | null => {
        if (!machine.isShared && machine.access === undefined) return null;
        const reason = machine.access?.reason;
        if (machine.access?.accessState !== 'ready' && (reason === 'content_unpublished'
            || reason === 'custodian_only' || reason === 'daemon_upgrade_required' || reason === MACHINE_OWNER_SHARE_REQUIRED)) return reason;
        if (machine.access?.accessState === 'key_pending') return 'recipient_key_pending';
        if (machine.access?.accessState === 'refused') return 'recipient_access_refused';
        return machine.access?.accessState === 'ready' ? null : 'encryption_material_unavailable';
    };
    const machineContexts = new Map(machines.filter(machine => !machine.historicalContentOmitted).map((machine) => [machine.id, encryption?.captureMachineEncryptionContext(
        machine.id, readMachineEncryptionContextInput(machine, viewerAccountId),
    )] as const));
    params.onRowsObserved?.(machines);
    const capturedRows = new Map(machines.map((machine) => [machine.id, machine] as const));
    const incumbentRows = new Map(machines.map((machine) => [machine.id,
        currentMachineSnapshot?.[machine.id] ?? params.getExistingMachine?.(machine.id) ?? null,
    ] as const));
    const readIncumbentRow = (machineId: string) => (params.getMachineSnapshot
        ? params.getMachineSnapshot()[machineId] : params.getExistingMachine?.(machineId)) ?? null;
    let hydratingPublishedRows = false;
    const isMachineCurrent = (machineId: string) => {
        const row = capturedRows.get(machineId);
        return shouldContinue() && machineContexts.get(machineId)?.isCurrent() !== false
            && (!(params.getMachineSnapshot || params.getExistingMachine) || (hydratingPublishedRows
                ? isMachineHydrationSnapshotCurrent(readIncumbentRow(machineId), incumbentRows.get(machineId))
                : isMachineReadSnapshotCurrent(readIncumbentRow(machineId), incumbentRows.get(machineId))))
            && Boolean(row && (hydratingPublishedRows || rowIsNotOlder(row)));
    };
    const applyCurrentMachines = (incoming: Machine[], replace: boolean, warmDisplays?: readonly MachineDisplayRenderable[]) => {
        const current = incoming.filter((machine) => isMachineCurrent(machine.id)).map((machine) => {
            const presence = readIncumbentRow(machine.id);
            const captured = requestMachineSnapshot ? requestMachineSnapshot[machine.id] : incumbentRows.get(machine.id);
            if (!presence || presence === machine) return machine;
            const activity = readMachineActivity(presence);
            const activeAt = activity.activeAt ?? presence.activeAt;
            const readBasis = machine.keyBasis;
            const currentBasis = presence.keyBasis;
            // Preserve newer same-key hints before warm publication as well as
            // hydration. An older HTTP row may open useful metadata, but cannot
            // erase a socket's pending-content requirement and admit execution.
            const keyBasis = readBasis && currentBasis
                && readBasis.dataEncryptionKey === currentBasis.dataEncryptionKey
                && (currentBasis.metadataVersion > readBasis.metadataVersion
                    || currentBasis.daemonStateVersion > readBasis.daemonStateVersion)
                ? { ...readBasis, metadataVersion: Math.max(readBasis.metadataVersion, currentBasis.metadataVersion),
                    daemonStateVersion: Math.max(readBasis.daemonStateVersion, currentBasis.daemonStateVersion) }
                : readBasis;
            const merged = {
                ...machine,
                // The Home's Machine rows do not carry the managed input runtime; only socket updates do. A census
                // read must not erase what a socket update already published (the retained-field rule the socket
                // update path applies).
                ...(machine.managedInputRuntime === undefined && presence.managedInputRuntime !== undefined
                    ? { managedInputRuntime: presence.managedInputRuntime } : {}),
                ...(hydratingPublishedRows ? {
                    updatedAt: Math.max(machine.updatedAt, presence.updatedAt),
                    ...(presence.metadataVersion > machine.metadataVersion
                        ? { metadata: presence.metadata, metadataVersion: presence.metadataVersion } : {}),
                    ...((presence.daemonStateVersion > machine.daemonStateVersion
                        || presence.daemonStateVersion === machine.daemonStateVersion
                            && machine.offlineDaemonStateOmitted && !presence.offlineDaemonStateOmitted)
                        && (presence.daemonState != null || presence.availability?.kind === 'available')
                        ? { daemonState: presence.daemonState, daemonStateVersion: presence.daemonStateVersion,
                            offlineDaemonStateOmitted: presence.offlineDaemonStateOmitted } : {}),
                    ...(presence.keyBasis ? { keyBasis: presence.keyBasis } : {}),
                } : {}),
                ...(keyBasis ? { keyBasis } : {}),
                ...((activity.active !== captured?.active || activeAt !== captured?.activeAt)
                    // A held read cannot erase newer local liveness, nor can a
                    // pre-request activity fact overwrite a newer HTTP fact.
                    && activeAt >= machine.activeAt
                    ? { active: activity.active, activeAt } : {}),
            };
            // A newer hint cannot withdraw already admitted same-key content.
            // Unopened rows still wait for current content, and fresh execution
            // is independently qualified by the inventory's current-content read.
            const qualified = hydratingPublishedRows && merged.metadata && merged.availability?.kind === 'available'
                && !hasCurrentMachineContent(merged) && !canRetainOpenedMachineContent(merged, presence)
                ? { ...merged, availability: undefined } : merged;
            return qualified;
        });
        const replaceCurrent = replace && current.length === incoming.length && isCensusMembershipCurrent();
        const publishedRows = current.flatMap(machine => {
            const row = capturedRows.get(machine.id);
            return row ? [row] : [];
        });
        if (warmDisplays) applyMachines(current, replaceCurrent, publishedRows, warmDisplays);
        else applyMachines(current, replaceCurrent, publishedRows);
        // Warm publication is this read's own synchronous write. Carry its exact
        // resulting row forward so later hydration does not reject itself, but do
        // not adopt a reentrant access/context change made by another producer.
        for (const machine of current) {
            const installed = readIncumbentRow(machine.id);
            if (installed && areStoredMachineSemanticsEqual(installed, machine)) {
                incumbentRows.set(machine.id, installed);
            }
        }
    };

    const unavailableMachineIds = new Set<string>();
    const plainMachineIds = new Set<string>();
    const freshKeyByMachineId = new Map<string, Uint8Array | null>();
    const initializedMachineIds = new Set<string>();
    let machineEncryptionReady = encryption !== null;
    type MachineKeyKind = 'plain' | 'legacy' | 'encrypted' | 'encrypted_unavailable';
    const classifyMachineKey = (machine: FetchedMachineRow): Readonly<{ kind: MachineKeyKind; envelope: string | null }> => {
        if (accessLockedReason(machine)) return { kind: 'encrypted_unavailable', envelope: null };
        if (machine.access?.resourceMode === 'plain') return { kind: 'plain', envelope: null };
        if (machine.isShared && !machine.dataEncryptionKey) return { kind: 'encrypted_unavailable', envelope: null };
        if (isPlainMachineDataKeyMarker(machine.dataEncryptionKey)) return { kind: 'plain', envelope: null };
        if (machine.dataEncryptionKey === null || machine.dataEncryptionKey === undefined) return { kind: 'legacy', envelope: null };
        if (!encryption) return { kind: 'encrypted_unavailable', envelope: null };
        return { kind: 'encrypted', envelope: machine.dataEncryptionKey };
    };
    const initializeMachineKeys = async (selectedMachines: readonly FetchedMachineRow[]) => {
        selectedMachines = selectedMachines.filter(machine => !machine.historicalContentOmitted && !initializedMachineIds.has(machine.id));
        if (selectedMachines.length === 0) return;
        for (const machine of selectedMachines) initializedMachineIds.add(machine.id);
        const machineKeysMap = new Map<string, Uint8Array | null>();
        const reusedKeyByMachineId = new Map<string, Uint8Array>();
        const pendingMachineIds: string[] = [];
        const pendingEnvelopes: string[] = [];
        const machineKeyKinds = selectedMachines.map((machine) => {
            const classified = classifyMachineKey(machine);
            if (classified.kind === 'encrypted' && classified.envelope) {
                const cached = machineDataKeys.get(machine.id);
                if (cached && cached.envelope === classified.envelope) {
                    reusedKeyByMachineId.set(machine.id, cached.dataKey);
                } else {
                    pendingMachineIds.push(machine.id);
                    pendingEnvelopes.push(classified.envelope);
                }
            }
            return { machineId: machine.id, ...classified };
        });
        let pendingDecryptedKeys: Array<Uint8Array | null> = [];
        if (encryption && pendingEnvelopes.length > 0) {
            try {
                pendingDecryptedKeys = await encryption.decryptEncryptionKeys(pendingEnvelopes, {
                    serverId: params.sourceServerId,
                    accountId: viewerAccountId ?? undefined,
                    dataKeyPurpose: 'machine',
                    shouldContinue,
                });
            } catch (error) {
                // A cancelled opening is not a refusal: this read publishes no locked rows.
                if (isDataKeyOpeningCancelled(error)) throw error;
                pendingDecryptedKeys = pendingEnvelopes.map(() => null);
            }
        }
        for (let index = 0; index < pendingMachineIds.length; index += 1) {
            freshKeyByMachineId.set(pendingMachineIds[index]!, pendingDecryptedKeys[index] ?? null);
        }
        const machineById = new Map(selectedMachines.map((machine) => [machine.id, machine] as const));
        // Every admitted row resolves creator custody, including rows relabelled
        // by the Home. Concurrent reads share cold work at the custody owner.
        const runnerTrustByMachineId = new Map(await Promise.all(selectedMachines.map(async (machine) => [
            machine.id,
            await resolveRunnerMachineContentKeyTrustV1({
                credentials,
                homeServerIdentityId: params.sourceServerId,
                machineId: machine.id,
            }),
        ] as const)));
        if (!shouldContinue()) return;
        const custody = readAccountE2eeCustody(credentials);
        const admitsPlainMachineRow = (machine: FetchedMachineRow) => {
            try {
                admitMachineRowPlainMode({ access: machine.access, viewerAccountId: viewerAccountId ?? undefined, custody });
                return true;
            } catch {
                return false;
            }
        };
        for (const result of machineKeyKinds) {
            if (!isMachineCurrent(result.machineId)) continue;
            const reusedKey = reusedKeyByMachineId.get(result.machineId);
            const decryptedKey = reusedKey ?? freshKeyByMachineId.get(result.machineId) ?? null;
            const machine = machineById.get(result.machineId)!;
            // Resolved for every Machine: the trusted classification must not be
            // suppressed by the very field a hostile Home would rewrite.
            const runnerTrust = runnerTrustByMachineId.get(machine.id);
            const resolved = accessLockedReason(machine) || (machine.isShared && result.kind === 'encrypted_unavailable')
                ? { status: 'unavailable' as const }
                : !runnerTrust && encryption && result.kind !== 'plain'
                ? { status: 'unavailable' as const }
                : resolvePublishedMachineDataEncryptionKeyV1({
                machine,
                openedDataEncryptionKey: decryptedKey,
                viewerAccountId: viewerAccountId ?? undefined,
                expectedAccountMode: machine.access?.resourceMode ?? machine.storageMode ?? expectedAccountMode,
                ...(runnerTrust ? { expectedRunnerBinding: runnerTrust.expectedRunnerBinding } : {}),
                ...(runnerTrust?.trustedMachineKind ? { trustedMachineKind: runnerTrust.trustedMachineKind } : {}),
            });
            const resolution = resolved.status === 'plain' && !admitsPlainMachineRow(machine) ? { status: 'unavailable' as const } : resolved;
            if (resolution.status !== 'e2ee') {
                // A rotated envelope that fails to open — or a machine that moved to plain or
                // legacy storage — must not leave the previous key cached: the next refresh
                // would reuse a key this machine no longer uses.
                machineDataKeys.delete(result.machineId);
            }
            if (resolution.status === 'unavailable') {
                if (encryption) {
                    warnMachineDataEncryptionKeyDecryptFailureOnce(encryption, result.machineId);
                } else {
                    console.warn(`Account encryption material is unavailable for machine ${result.machineId}.`);
                }
                unavailableMachineIds.add(result.machineId);
                continue;
            }
            if (resolution.status === 'plain') {
                plainMachineIds.add(result.machineId);
                continue;
            }
            const acceptedKey = resolution.status === 'e2ee' ? resolution.dataKey : null;
            machineKeysMap.set(result.machineId, acceptedKey);
            if (acceptedKey && result.envelope) {
                machineDataKeys.set(result.machineId, { envelope: result.envelope, dataKey: acceptedKey });
            }
        }

        // Initialize machine encryptions
        if (encryption) {
            try {
                const retiredMachineIds = new Set(selectedMachines.filter(machine =>
                    unavailableMachineIds.has(machine.id) || plainMachineIds.has(machine.id)).map(machine => machine.id));
                await encryption.initializeMachines(machineKeysMap, retiredMachineIds, { isMachineCurrent });
            } catch (error) {
                machineEncryptionReady = false;
                console.error('[machinesSnapshot] Failed to initialize machine encryption; continuing with cached/unencrypted machine rows', error);
            }
        }

    };

    // Re-admit retained opened content before publishing it. Unopened rows need
    // only a display shell; their fresh keys belong to the existing selective
    // hydration jobs. Exact/non-display readers await complete crypto admission.
    const shouldApplyMachineDisplays = params.displayFirst === true;
    await initializeMachineKeys(shouldApplyMachineDisplays ? machines.filter(machine => {
        const classified = classifyMachineKey(machine);
        const retained = incumbentRows.get(machine.id);
        return classified.kind !== 'encrypted' || machineDataKeys.get(machine.id)?.envelope === classified.envelope
            || Boolean(retained?.metadata || retained?.daemonState);
    }) : machines);

    if (!shouldContinue()) {
        return;
    }

    const needsMachineWarmHydration = (machine: typeof machines[number]): boolean => {
        if (machine.historicalContentOmitted || plainMachineIds.has(machine.id) || unavailableMachineIds.has(machine.id)) {
            return false;
        }
        if (!initializedMachineIds.has(machine.id)) return true;
        if (freshKeyByMachineId.has(machine.id)) return true;
        const existingMachine = readIncumbentRow(machine.id);
        if (!existingMachine?.metadata || existingMachine.metadataVersion !== machine.metadataVersion) {
            return true;
        }
        if (existingMachine.storageMode !== 'e2ee' || !canRetainOpenedMachineContent(machine, existingMachine)) {
            return true;
        }
        return typeof machine.daemonState === 'string' && machine.daemonState.length > 0
            && (existingMachine.offlineDaemonStateOmitted
                || existingMachine.daemonStateVersion !== (machine.daemonStateVersion || 0));
    };

    const readProjectedDaemonState = (machine: FetchedMachineRow, previous: Machine | null | undefined,
        storageMode: 'plain' | 'e2ee'): Partial<Pick<Machine, 'offlineDaemonStateOmitted' | 'daemonState' | 'daemonStateVersion'>> => {
        if (!completeCensus || params.daemonStateScope !== 'active'
            || machine.active || machine.daemonState !== null || machine.recipientWorkPending) return {};
        const daemonStateVersion = machine.daemonStateVersion ?? 0;
        if (daemonStateVersion <= 0) return {};
        if (previous?.storageMode === storageMode && !previous.offlineDaemonStateOmitted
            && previous.daemonStateVersion === daemonStateVersion
            && canRetainOpenedMachineContent(machine, previous)) {
            return { daemonState: previous.daemonState, daemonStateVersion };
        }
        return { daemonState: null, daemonStateVersion, offlineDaemonStateOmitted: true };
    };

    const buildMachineFromRowAndExisting = (
        machine: FetchedMachineRow,
        existingMachine: Machine | null | undefined,
    ): Machine => {
        if (machine.historicalContentOmitted) {
            const facts = {
                id: machine.id, seq: machine.seq, createdAt: machine.createdAt, updatedAt: machine.updatedAt,
                active: machine.active, activeAt: machine.activeAt, revokedAt: machine.revokedAt,
                ...readMachineIdentityFields(machine),
                ...readMachinePublishedContext(machine),
                storageMode: machine.access?.resourceMode ?? machine.storageMode,
            };
            // Whole-content key changes advance the content revisions. A retired owner
            // row can keep content already opened for this same admitted snapshot.
            if (existingMachine && !existingMachine.historicalContentOmitted
                && existingMachine.revokedAt === machine.revokedAt && existingMachine.seq === machine.seq
                && existingMachine.metadataVersion === machine.metadataVersion
                && readObservedMachineDaemonStateVersion(existingMachine) === (machine.daemonStateVersion ?? 0)
                && machine.access?.accessState === 'ready' && existingMachine.access?.accessState === 'ready'
                && machine.isShared === false && existingMachine.isShared === false
                && existingMachine.access.custodian.accountId === machine.access.custodian.accountId
                && existingMachine.access.role === machine.access.role && existingMachine.storageMode === facts.storageMode
                && existingMachine.contentPublicKeyFingerprint === facts.contentPublicKeyFingerprint) {
                return { ...existingMachine, ...facts, dataEncryptionKey: existingMachine.dataEncryptionKey,
                    ...(existingMachine.keyBasis ? { keyBasis: existingMachine.keyBasis } : {}) };
            }
            return { ...facts, historicalContentOmitted: true, metadata: null, metadataVersion: machine.metadataVersion,
                daemonState: null, daemonStateVersion: machine.daemonStateVersion ?? 0 };
        }
        if (unavailableMachineIds.has(machine.id)) {
            return createLockedMachineView(
                machine,
                accessLockedReason(machine) ?? (encryption ? 'decryption_failed' : 'encryption_material_unavailable'),
                machine.access?.resourceMode,
                existingMachine,
            );
        }
        if (plainMachineIds.has(machine.id)) {
            try {
                const normalized = normalizePlainMachineRow(machine, existingMachine);
                return normalized.availability?.kind === 'available'
                    ? { ...normalized, ...readProjectedDaemonState(machine, existingMachine, 'plain') }
                    : normalized;
            } catch (error) {
                console.error(`Failed to read plaintext machine ${machine.id}:`, error);
                return createLockedMachineView(machine, 'content_unreadable', 'plain', existingMachine);
            }
        }
        if (!encryption) {
            return createLockedMachineView(machine, 'encryption_material_unavailable', 'e2ee', existingMachine);
        }
        if (!machineEncryptionReady || (initializedMachineIds.has(machine.id) && !encryption.getMachineEncryption(machine.id))) {
            return createLockedMachineView(machine, 'decryption_failed', 'e2ee', existingMachine);
        }
        const hasEncryptedDaemonState = typeof machine.daemonState === 'string' && machine.daemonState.length > 0;
        // Keep decrypted capabilities and their version while a fresh envelope is pending.
        // The availability checks above still fail closed when encryption or trust is unavailable.
        const canReuseContent = initializedMachineIds.has(machine.id) && canRetainOpenedMachineContent(machine, existingMachine);
        // Encryption's ingress already admits these fields through their stored
        // schemas. Re-parsing typed incumbents discards their retained identity.
        const metadata = projectMachinePublishedMetadataFromRowV1(machine.metadata && canReuseContent ? existingMachine?.metadata ?? null : null, machine.devcontainerChild);
        return {
            id: machine.id,
            seq: machine.seq,
            createdAt: machine.createdAt,
            updatedAt: machine.updatedAt,
            active: machine.active,
            activeAt: machine.activeAt,
            revokedAt: machine.revokedAt ?? null,
            metadataVersion: metadata && existingMachine ? existingMachine.metadataVersion : machine.metadataVersion,
            metadata,
            daemonState: hasEncryptedDaemonState && canReuseContent ? existingMachine?.daemonState ?? null : null,
            daemonStateVersion: hasEncryptedDaemonState && canReuseContent
                ? existingMachine?.daemonStateVersion ?? 0
                : readUnopenedDaemonStateVersion(machine),
            ...(hasEncryptedDaemonState && canReuseContent && existingMachine?.offlineDaemonStateOmitted
                ? { offlineDaemonStateOmitted: true as const } : {}),
            ...readProjectedDaemonState(machine, existingMachine, 'e2ee'),
            ...readMachineIdentityFields(machine),
            ...readMachinePublishedContext(machine),
            storageMode: 'e2ee',
            // Warming newer content must not withdraw the opened same-key
            // presentation; fresh execution still requires current versions.
            ...(canReuseContent && existingMachine?.storageMode === 'e2ee'
                && canRetainOpenedMachineContent(machine, existingMachine)
                // Without published version hints, retained old versions look
                // current to fresh readers. Preserve legacy hydration admission.
                && (machine.keyBasis != null || !needsMachineWarmHydration(machine))
                ? { availability: existingMachine.availability } : {}),
        };
    };

    // Metadata and daemon opens share the existing finite crypto budget.
    // A held daemon open cannot occupy a metadata hydration slot.
    const hydrateContent = createTaskLimiter(concurrencyLimit);
    let hydrationYield: Promise<void> | null = null;
    const hydrationPublication = createHydrationPublication({
        readCurrentMachine: readIncumbentRow,
        isCohortReleased: () => hydrationYield === null,
        cohortSize: concurrencyLimit,
        hasWaitingTasks: hydrateContent.hasWaitingTasks,
        publish: batch => {
            if (!shouldContinue()) return;
            applyCurrentMachines(batch, false);
            hydratingPublishedRows = true;
        },
    });
    const yieldHydrationCohort = () => {
        if (!hydrationYield) hydrationYield = yieldToEventLoop().then(() => {
            // Gather the previous cohort's asynchronous completions before
            // releasing the next one through the existing crypto yield.
            hydrationPublication.flushDue();
            hydrationYield = null;
        });
        return hydrationYield;
    };

    let initializeHydrationKey = async (machine: FetchedMachineRow) => {
        if (isMachineCurrent(machine.id)) await initializeMachineKeys([machine]);
    };

    const openMachineMetadata = async (machine: FetchedMachineRow): Promise<{
        machine: Machine;
        encryption: MachineEncryption | null;
    } | null> => {
        if (shouldApplyMachineDisplays) await yieldHydrationCohort();
        await initializeHydrationKey(machine);
        if (!isMachineCurrent(machine.id)) return null;
        const existingMachine = readIncumbentRow(machine.id);
        if (unavailableMachineIds.has(machine.id) || plainMachineIds.has(machine.id)
            || !needsMachineWarmHydration(machine)) {
            return { machine: buildMachineFromRowAndExisting(machine, existingMachine), encryption: null };
        }
        const machineEncryption = encryption?.getMachineEncryption(machine.id);
        if (!machineEncryption) {
            return { machine: createLockedMachineView(machine,
                encryption ? 'decryption_failed' : 'encryption_material_unavailable', 'e2ee', existingMachine), encryption: null };
        }
        try {
            const metadata = machine.metadata
                ? await machineEncryption.decryptMetadata(machine.metadataVersion, machine.metadata) : null;
            if (!isMachineCurrent(machine.id) || encryption?.getMachineEncryption(machine.id) !== machineEncryption) return null;
            if (machine.isShared && !metadata) {
                return { machine: createLockedMachineView(machine, 'content_unreadable', 'e2ee', existingMachine), encryption: null };
            }
            const retained = buildMachineFromRowAndExisting(machine, existingMachine);
            const openedDaemon = machine.daemonState && existingMachine && haveSameMachineContentAuthority(existingMachine, machine)
                ? existingMachine : retained;
            return { encryption: machineEncryption, machine: {
                ...retained,
                metadata: projectMachinePublishedMetadataFromRowV1(metadata, machine.devcontainerChild),
                metadataVersion: machine.metadataVersion,
                // An unopened daemon revision is only a hint. Keep actual
                // same-key opened capabilities while the new revision opens.
                daemonState: openedDaemon.daemonState,
                daemonStateVersion: openedDaemon.daemonState != null || openedDaemon.availability?.kind === 'available'
                    ? openedDaemon.daemonStateVersion : 0,
            } };
        } catch (error) {
            if (!isMachineCurrent(machine.id) || encryption?.getMachineEncryption(machine.id) !== machineEncryption) return null;
            console.error(`Failed to decrypt machine ${machine.id}:`, error);
            return { machine: createLockedMachineView(machine, 'decryption_failed', 'e2ee', existingMachine), encryption: null };
        }
    };

    // Once every name is open, none waits for a batch to fill behind held daemon reads.
    let metadataOpensRemaining = 0;
    const releaseOpenedNames = () => { if (metadataOpensRemaining === 0) hydrationPublication.flushMetadataNow(); };
    const decryptMachine = async (machine: FetchedMachineRow): Promise<Machine | null> => {
        if (machine.historicalContentOmitted) {
            return buildMachineFromRowAndExisting(machine, readIncumbentRow(machine.id));
        }
        // Start online daemon state with its metadata so Needs you opens promptly,
        // then release the display slot while that daemon read is pending.
        const online = Boolean(machine.daemonState) && isMachineOnline(readIncumbentRow(machine.id) ?? machine);
        const openDaemonState = (machineEncryption: MachineEncryption, daemonStateCipher: NonNullable<FetchedMachineRow['daemonState']>) => {
            if (!isMachineCurrent(machine.id) || encryption?.getMachineEncryption(machine.id) !== machineEncryption) return null;
            return machineEncryption.decryptDaemonState(machine.daemonStateVersion || 0, daemonStateCipher);
        };
        metadataOpensRemaining += 1;
        let opened: Awaited<ReturnType<typeof openMachineMetadata>>;
        let openedDaemonState: Promise<Machine['daemonState']> | null;
        try {
            ({ opened, openedDaemonState } = await hydrateContent(async () => {
                const metadataOpened = await openMachineMetadata(machine);
                if (!online || !metadataOpened?.encryption || !machine.daemonState) return { opened: metadataOpened, openedDaemonState: null };
                // Observe rejection until the separate daemon phase consumes the result.
                const daemon: Promise<Machine['daemonState']> = Promise.resolve(openDaemonState(metadataOpened.encryption, machine.daemonState));
                void daemon.catch(() => undefined);
                return { opened: metadataOpened, openedDaemonState: daemon };
            }));
        } finally {
            metadataOpensRemaining -= 1;
        }
        if (!opened || !opened.encryption) {
            releaseOpenedNames();
            return opened?.machine ?? null;
        }
        const machineEncryption = opened.encryption;
        if (machine.daemonState) hydrationPublication.enqueue(opened.machine, true);
        releaseOpenedNames();
        try {
            const daemonStateCipher = machine.daemonState;
            const daemonState = openedDaemonState ? await openedDaemonState : daemonStateCipher ? await hydrateContent(async () => {
                // Already-opened names never wait for a held daemon read.
                hydrationPublication.flushMetadata();
                return openDaemonState(machineEncryption, daemonStateCipher);
            }) : opened.machine.daemonState;
            if (!isMachineCurrent(machine.id) || encryption?.getMachineEncryption(machine.id) !== machineEncryption) return null;
            // A copy that can't be read leaves the last opened one and its version in place, so the next read tries again.
            const unread = Boolean(daemonStateCipher) && !daemonState;
            const hydrated: Machine = { ...opened.machine, ...(unread ? {} : { daemonState, daemonStateVersion: machine.daemonStateVersion || 0 }),
                availability: { kind: 'available' } };
            if (daemonStateCipher && !unread) delete hydrated.offlineDaemonStateOmitted;
            return hydrated;
        } catch (error) {
            if (!isMachineCurrent(machine.id) || encryption?.getMachineEncryption(machine.id) !== machineEncryption) return null;
            console.error(`Failed to decrypt machine ${machine.id}:`, error);
            return createLockedMachineView(machine, 'decryption_failed', 'e2ee', readIncumbentRow(machine.id));
        }
    };

    if (shouldApplyMachineDisplays) {
        const warmMachines = machines.filter((machine) => isMachineCurrent(machine.id)).map((machine) => buildMachineFromRowAndExisting(
            machine,
            readIncumbentRow(machine.id),
        ));
        const displayEntries = warmMachines.map((machine) => {
            const display = buildMachineDisplayRenderableFromMachine(machine);
            if (display.metadata || machine.availability?.kind === 'locked') return display;
            const cachedEntry = params.getCachedMachineDisplayEntry?.(machine.id);
            if (!cachedEntry || cachedEntry.metadataVersion !== machine.metadataVersion) return display;
            return {
                ...display,
                metadata: {
                    displayName: cachedEntry.displayName ?? null,
                    host: cachedEntry.host ?? null,
                    homeDir: cachedEntry.homeDir ?? null,
                },
            };
        });
        const replace = completeCensus && (params.replace ?? false) && !hasOlderRows
            && isCensusMembershipCurrent() && machines.every((machine) => isMachineCurrent(machine.id));
        applyCurrentMachines(warmMachines, replace, displayEntries);
        const complete = () => {
            if (!shouldContinue()) return;
            if (replace) params.onCensusValidator?.(nextValidator);
            if (reportsListStatus()) params.onListComplete?.();
        };
        hydratingPublishedRows = true;

        const machinesNeedingHydration = machines
            .filter((machine) =>
                plainMachineIds.has(machine.id) || machineEncryptionReady)
            .filter((machine) => needsMachineWarmHydration(machine))
            .sort((left, right) => {
                const leftOnline = isMachineOnline(readIncumbentRow(left.id) ?? left);
                const rightOnline = isMachineOnline(readIncumbentRow(right.id) ?? right);
                if (leftOnline !== rightOnline) return leftOnline ? -1 : 1;
                const leftActivity = Math.max(left.activeAt ?? 0, left.updatedAt ?? 0);
                const rightActivity = Math.max(right.activeAt ?? 0, right.updatedAt ?? 0);
                return rightActivity - leftActivity;
            });
        if (machinesNeedingHydration.length > 0) {
            const onlineKeys = new Set(machinesNeedingHydration.filter(machine =>
                isMachineOnline(readIncumbentRow(machine.id) ?? machine)).map(machine => machine.id));
            let releaseOnlineKeys!: () => void;
            const onlineKeysOpened = new Promise<void>(resolve => { releaseOnlineKeys = resolve; });
            if (onlineKeys.size === 0) releaseOnlineKeys();
            initializeHydrationKey = async machine => {
                const online = onlineKeys.has(machine.id);
                try {
                    // The crypto owner coalesces same-turn envelopes. Preserve
                    // separate online/offline native key batches, without waiting
                    // for online metadata or daemon-state decryption.
                    if (!online && !initializedMachineIds.has(machine.id)) await onlineKeysOpened;
                    if (isMachineCurrent(machine.id)) await initializeMachineKeys([machine]);
                } finally {
                    if (online && onlineKeys.delete(machine.id) && onlineKeys.size === 0) releaseOnlineKeys();
                }
            };
            // Keep this read joined to its InvalidateSync attempt. Display rows
            // are already published; otherwise this older completion could
            // overwrite the outcome of a newer list read.
            await Promise.all(machinesNeedingHydration.map(async (machine) => {
                const decryptedMachine = await decryptMachine(machine);
                if (decryptedMachine && isMachineCurrent(machine.id)) hydrationPublication.enqueue(decryptedMachine);
            })).then(() => {
                hydrationPublication.flush();
                complete();
            }).catch((error) => {
                // A cancelled opening says this read's Encryption scope ended, not that a Machine failed, so it says nothing
                // about the Home's availability. The key phase above hands it to the caller's retry; so does this one.
                if (isDataKeyOpeningCancelled(error)) {
                    if (throwOnError && shouldContinue()) throw error;
                    return;
                }
                console.error('[machinesSnapshot] Background hydration failed', error);
                if (reportsListStatus() && shouldContinue()) params.onListUnavailable?.(error);
            });
        } else complete();

        log.log(`🖥️ fetchMachines completed - rendered ${displayEntries.length} machine display rows and completed selective hydration`);
        return;
    }

    // Complete full content before the final authoritative census replacement.
    const decryptedResults = await Promise.all(machines.map(decryptMachine));
    const decryptedMachines = decryptedResults.filter((machine): machine is Machine => Boolean(machine));

    // Prefer incremental publication by default. Complete replacement also
    // rechecks omitted rows against the pre-request membership/sequence basis.
    if (!shouldContinue()) return;
    const replace = completeCensus && (params.replace ?? false) && !hasOlderRows && machines.every((machine) => isMachineCurrent(machine.id));
    applyCurrentMachines(decryptedMachines, replace);
    if (shouldContinue()) {
        if (replace) params.onCensusValidator?.(nextValidator);
        if (reportsListStatus()) params.onListComplete?.();
    }
    log.log(`🖥️ fetchMachines completed - processed ${decryptedMachines.length} machines`);
}
