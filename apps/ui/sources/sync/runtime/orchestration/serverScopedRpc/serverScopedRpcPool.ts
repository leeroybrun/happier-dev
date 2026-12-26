import type { AuthCredentials } from '@/auth/storage/tokenStorage';
import { resolveAuthCredentialsScopeKey } from '@/auth/storage/resolveAuthCredentialsScopeKey';
import { homeTransportFields, type HomeTransportFields } from '@/sync/runtime/homeCarrier';
import type { Encryption, MachineEncryptionContext, MachineEncryptionContextInput } from '@/sync/encryption/encryption';
import { areMachineEncryptionContextInputsEqual, readMachineEncryptionContextInput } from '@/sync/encryption/machineEncryption';
import { MachineKeyBasisStoredReadV1Schema, type MachinePublishedRowV1 } from '@happier-dev/protocol/machines/machineContentKeyTransitionV1';
import { AccessibleMachineAccessStoredReadV1Schema, type AccessibleMachineAccessV1, type MachineAccessClassV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { readMachineIdentityFields } from '@/sync/domains/machines/normalizePlainMachineRow';
import {
    isTerminalAuthError,
} from '@/sync/runtime/connectivity/authErrors';
import { createRpcCallError } from '@/sync/runtime/rpcErrors';
import { RPC_ERROR_CODES, RPC_ERROR_MESSAGES } from '@happier-dev/protocol/rpcErrors';
import {
    isPlainMachineDataKeyMarker,
    resolvePublishedMachineDataEncryptionKeyV1,
    type ExpectedRunnerMachineContentKeyBindingV1,
} from '@happier-dev/protocol/machines/machineStoredContent';

import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { subscribeHomeCredentialChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { createOpaqueTokenCacheKey } from '@/sync/runtime/opaqueTokenCacheKey';
import type { CapturedServerReadTransport } from './capturedServerReadTransport';
import { readExplicitMachineTransportRow, readMachineRows, resetMachineRowReadsForTests, type PreparedMachineRows } from '@/sync/api/machines/machineRowsApi';
import { DEFAULT_SERVER_SCOPED_RPC_TIMEOUT_MS } from './serverScopedRpcTypes';
import { mergeAbortSignals, throwIfAborted } from '@/utils/runtime/abortSignals';
import { admitMachineRowPlainMode, type AccountE2eeCustody } from '@happier-dev/sync-client';

type MachineContextAuthority = Pick<Encryption, 'captureMachineEncryptionContext' | 'captureMachineEncryptionContextForRead' | 'getMachineEncryptionContext' | 'removeMachineEncryption'>;

function machineRowTimeoutError() {
    return Object.assign(createRpcCallError({ error: 'Machine row request timed out', errorCode: 'MACHINE_RPC_TIMEOUT' }),
        { code: 'MACHINE_RPC_TIMEOUT' as const });
}

type MachineInstallationTransportIdentity = Readonly<{
    installationId?: string | null;
    installationPublicKey?: string | null;
    installationXWingPublicKey?: string | null;
    installationXWingKeySignature?: string | null;
    accessClass?: MachineAccessClassV1;
    /** Whose Machine this is, for deliveries that depend on it. */
    access?: AccessibleMachineAccessV1;
    machineKind?: 'persistent' | 'ephemeral_session_runner';
    /** Existing retained key/access selection, not a new lifetime or an allow verdict. */
    readScope?: object;
}>;

export type ScopedMachineTransport =
    | Readonly<{ mode: 'plain'; context?: MachineEncryptionContext } & MachineInstallationTransportIdentity>
    | Readonly<{ mode: 'e2ee'; dataKey: Uint8Array | null; context?: MachineEncryptionContext } & MachineInstallationTransportIdentity>;

function normalizeId(raw: unknown): string {
    return String(raw ?? '').trim();
}

type MachineTransportSelection = Readonly<{
    machine: Parameters<typeof resolvePublishedMachineDataEncryptionKeyV1>[0]['machine']
        & Pick<MachineInstallationTransportIdentity, 'installationId' | 'installationPublicKey' | 'installationXWingPublicKey' | 'installationXWingKeySignature' | 'accessClass'>;
    identity: MachineEncryptionContextInput;
    selectedContext?: MachineEncryptionContext;
    metadataVersion?: number;
    daemonStateVersion?: number;
}>;

type MachineTransportEvidence = MachineTransportSelection & Readonly<{
    openedDataEncryptionKey: Uint8Array | null;
}>;

type MachineTransportCache = Readonly<{
    key: string;
    selections: Map<string, MachineTransportSelection>;
}>;

const machineTransportCaches = new Map<string, Map<string, MachineTransportCache>>();

function getMachineTransportCache(serverId: string, credentialKey: string): MachineTransportCache {
    let byCredential = machineTransportCaches.get(serverId);
    if (!byCredential) {
        byCredential = new Map();
        machineTransportCaches.set(serverId, byCredential);
    }
    let cache = byCredential.get(credentialKey);
    if (!cache) {
        cache = { key: createOpaqueTokenCacheKey(), selections: new Map() };
        byCredential.set(credentialKey, cache);
    }
    return cache;
}

subscribeHomeCredentialChange((event, { accountLeft }) => {
    if (!accountLeft) return;
    const eventServerId = normalizeId(event.serverId);
    for (const [serverId, byCredential] of machineTransportCaches) {
        if (eventServerId && serverId !== eventServerId && !areServerProfileIdentifiersEquivalent(serverId, eventServerId)) continue;
        for (const cache of byCredential.values()) cache.selections.clear();
        machineTransportCaches.delete(serverId);
    }
});

const machineHiddenErrors = new WeakSet<object>();

/** Only the refusal below: the Home showed this Account no such Machine. */
export function isMachineHiddenError(error: unknown): boolean {
    return typeof error === 'object' && error !== null && machineHiddenErrors.has(error);
}

/** Home conceals inaccessible and absent Machines alike. */
export function requireMachineTransportRow<T>(machine: T | null | undefined, onConcealed?: () => void): T {
    if (machine == null) {
        onConcealed?.();
        const error = createRpcCallError({ error: RPC_ERROR_MESSAGES.FORBIDDEN, errorCode: RPC_ERROR_CODES.FORBIDDEN });
        machineHiddenErrors.add(error);
        throw error;
    }
    return machine;
}

async function fetchMachineTransport(params: HomeTransportFields & Readonly<{
    serverUrl: string;
    token: string;
    machineId: string;
    serverId: string;
    accountId?: string;
    cache: MachineTransportCache;
    isCacheCurrent: () => boolean;
    encryption?: MachineContextAuthority;
    decryptEncryptionKey?: (value: string) => Promise<Uint8Array | null>;
    timeoutMs: number;
    readTransport?: CapturedServerReadTransport;
    preparedMachineRows?: PreparedMachineRows;
    observedMachine?: MachinePublishedRowV1;
    includeAccessClass?: boolean;
    signal?: AbortSignal;
}>): Promise<MachineTransportEvidence | null> {
    const incumbentContext = params.encryption?.getMachineEncryptionContext(params.machineId);
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
        ? setTimeout(() => controller.abort(), Math.max(1, params.timeoutMs))
        : null;
    const cancellation = mergeAbortSignals([params.signal, controller?.signal]);

    try {
        const payload = params.observedMachine ? { machine: params.observedMachine } : params.readTransport
            ? { machine: (await (params.preparedMachineRows
                ? params.preparedMachineRows.read([params.machineId], cancellation.signal)
                : readMachineRows({ readTransport: params.readTransport, machineIds: [params.machineId],
                    includeAccessClass: params.includeAccessClass,
                    signal: cancellation.signal }))).get(params.machineId) }
            : await readExplicitMachineTransportRow({ ...params, authorityKey: `${params.cache.key}::${params.machineId}`,
                signal: cancellation.signal ?? new AbortController().signal });
        throwIfAborted(params.signal);
        if (!params.isCacheCurrent()) return null;
        const body = payload as {
            machine?: {
                id?: unknown;
                kind?: 'persistent' | 'ephemeral_session_runner';
                installationId?: string | null;
                installationPublicKey?: string | null;
                installationXWingPublicKey?: string | null;
                installationXWingKeySignature?: string | null;
                dataEncryptionKey?: unknown;
                runnerContentKeyBinding?: unknown;
                access?: unknown;
                accessClass?: unknown;
                keyBasis?: unknown;
                metadataVersion?: number;
                daemonStateVersion?: number;
            };
        };
        const machine = requireMachineTransportRow(body?.machine,
            () => params.encryption?.removeMachineEncryption(params.machineId));
        if (normalizeId(machine.id) !== params.machineId) {
            return null;
        }
        const published = machine?.dataEncryptionKey;
        const input = readMachineEncryptionContextInput(machine ?? {}, params.accountId ?? null);
        const cached = params.cache.selections.get(params.machineId);
        const basis = MachineKeyBasisStoredReadV1Schema.safeParse(machine?.keyBasis);
        const metadataVersion = basis.success ? basis.data.metadataVersion : machine?.metadataVersion;
        const daemonStateVersion = basis.success ? basis.data.daemonStateVersion : machine?.daemonStateVersion;
        if ((metadataVersion !== undefined && cached?.metadataVersion !== undefined && metadataVersion < cached.metadataVersion)
            || (daemonStateVersion !== undefined && cached?.daemonStateVersion !== undefined && daemonStateVersion < cached.daemonStateVersion)) return null;
        const unchanged = cached && areMachineEncryptionContextInputsEqual(cached.identity, input);
        const identity = unchanged ? cached.identity : input;
        const context = params.encryption?.captureMachineEncryptionContextForRead(
            params.machineId,
            input,
            { incumbent: incumbentContext, observation: machine },
        );
        if (params.encryption && !context) return null;
        const selected: MachineTransportSelection = {
            machine: {
                id: params.machineId, kind: machine?.kind, installationId: machine?.installationId,
                installationPublicKey: machine?.installationPublicKey,
                installationXWingPublicKey: machine?.installationXWingPublicKey,
                installationXWingKeySignature: machine?.installationXWingKeySignature,
                dataEncryptionKey: published, runnerContentKeyBinding: machine?.runnerContentKeyBinding,
                access: machine?.access, accessClass: readMachineIdentityFields({ accessClass: machine.accessClass }).accessClass,
            },
            identity, metadataVersion, daemonStateVersion,
            selectedContext: context ?? undefined,
        };
        // Publish selection before opening yields so a changed key/access
        // identity retires pending work, including same-key access withdrawal.
        params.cache.selections.set(params.machineId, selected);
        // The caller's Encryption owner alone retains openings under its own material.
        const dataKey = typeof published === 'string'
            && !isPlainMachineDataKeyMarker(published)
            && params.decryptEncryptionKey
            ? await params.decryptEncryptionKey(published)
            : null;
        throwIfAborted(params.signal);
        const current = params.cache.selections.get(params.machineId);
        if (context?.isCurrent() === false || current?.identity !== selected.identity) return null;
        // A fresh row with the same key/access identity does not retire an
        // in-flight opening. Keep its newer row/version facts in the cache,
        // while this caller retains its own crypto context for currentness.
        return { ...current, openedDataEncryptionKey: dataKey, selectedContext: context ?? undefined };
    } catch (error) {
        // An unavailable transport is not evidence that the Machine has no key.
        throwIfAborted(params.signal);
        if (isTerminalAuthError(error)) throw error;
        if (controller?.signal.aborted) throw machineRowTimeoutError();
        throw error;
    } finally {
        if (timeoutId) clearTimeout(timeoutId);
        cancellation.dispose();
    }
}

export async function resolveScopedMachineTransport(params: HomeTransportFields & Readonly<{
    serverId: string;
    serverUrl: string;
    machineId: string;
    accountId?: string;
    /** This credential's E2EE custody, for the Account downgrade pin on Home-reported plain rows. */
    accountE2eeCustody?: AccountE2eeCustody;
    encryption?: MachineContextAuthority;
    expectedAccountMode?: 'plain' | 'e2ee';
    readAccountMode?: () => Promise<'plain' | 'e2ee'>;
    expectedRunnerBinding?: ExpectedRunnerMachineContentKeyBindingV1;
    trustedMachineKind?: 'ephemeral_session_runner';
    decryptEncryptionKey?: (value: string) => Promise<Uint8Array | null>;
    timeoutMs?: number;
    readTransport?: CapturedServerReadTransport;
    preparedMachineRows?: PreparedMachineRows;
    /** Exact row already read by this invocation under its captured Account. */
    observedMachine?: MachinePublishedRowV1;
    includeAccessClass?: boolean;
    signal?: AbortSignal;
}> & ({ credentials: AuthCredentials; token?: never } | { credentials?: never; token: string })): Promise<ScopedMachineTransport | null> {
    const machineId = normalizeId(params.machineId);
    const serverId = normalizeId(params.serverId);
    const credentials = params.credentials ?? { token: params.token };
    const credentialKey = resolveAuthCredentialsScopeKey(credentials);
    const cache = getMachineTransportCache(serverId, credentialKey);
    const isCacheCurrent = () => machineTransportCaches.get(serverId)?.get(credentialKey) === cache;
    const timeoutMs = typeof params.timeoutMs === 'number' && params.timeoutMs > 0 ? params.timeoutMs : DEFAULT_SERVER_SCOPED_RPC_TIMEOUT_MS;
    const incumbentContext = params.encryption?.getMachineEncryptionContext(machineId);
    // Use the invocation's exact Home observation to confirm envelope and authenticated access identity.
    // Only physical row work is shared. Every caller still selects and fences
    // its own crypto context; settled observations never authorize another read.
    const evidence = await fetchMachineTransport({
            serverId,
            serverUrl: params.serverUrl,
            ...homeTransportFields(params),
            token: credentials.token,
            machineId,
            cache,
            isCacheCurrent,
            ...(params.accountId ? { accountId: params.accountId } : {}),
            ...(params.encryption ? { encryption: params.encryption } : {}),
            decryptEncryptionKey: params.decryptEncryptionKey,
            timeoutMs,
            readTransport: params.readTransport,
            preparedMachineRows: params.preparedMachineRows,
            observedMachine: params.observedMachine,
            includeAccessClass: params.includeAccessClass,
            signal: params.signal,
        });
    if (!evidence) return null;
    const isLocalReadCurrent = () => {
        if (!params.encryption) return true;
        const current = params.encryption.getMachineEncryptionContext(machineId);
        return current === incumbentContext || current === evidence.selectedContext;
    };
    const isEvidenceCurrent = () => cache.selections.get(machineId)?.identity === evidence.identity;
    if (!isEvidenceCurrent() || !isLocalReadCurrent()) return null;
    const expectedAccountMode = params.expectedAccountMode ?? (evidence.machine.access === undefined ? await params.readAccountMode?.() : undefined);
    throwIfAborted(params.signal);
    if (!isEvidenceCurrent() || !isLocalReadCurrent()) return null;
    const resolution = resolvePublishedMachineDataEncryptionKeyV1({
        ...evidence,
        ...(params.accountId ? { viewerAccountId: params.accountId } : {}),
        ...(expectedAccountMode ? { expectedAccountMode } : {}),
        ...(params.expectedRunnerBinding ? { expectedRunnerBinding: params.expectedRunnerBinding } : {}),
        ...(params.trustedMachineKind ? { trustedMachineKind: params.trustedMachineKind } : {}),
    });
    if (resolution.status === 'unavailable') {
        return null;
    }
    if (resolution.status === 'plain') {
        // The same Home serves the row: an own-Account Machine reported plain while this
        // device holds active E2EE custody is a downgrade, never a plaintext transport.
        try {
            admitMachineRowPlainMode({ access: evidence.machine.access, viewerAccountId: params.accountId,
                custody: params.accountE2eeCustody ?? 'absent' });
        } catch {
            return null;
        }
    }
    const localContext = params.encryption?.captureMachineEncryptionContext(machineId, evidence.identity);
    const context: MachineEncryptionContext = {
        ...evidence.identity,
        isCurrent: () => isEvidenceCurrent() && localContext?.isCurrent() !== false,
    };
    const installation = { readScope: evidence.identity, installationId: evidence.machine.installationId ?? null,
        installationPublicKey: evidence.machine.installationPublicKey ?? null,
        installationXWingPublicKey: evidence.machine.installationXWingPublicKey,
        installationXWingKeySignature: evidence.machine.installationXWingKeySignature,
        accessClass: evidence.machine.accessClass,
        access: AccessibleMachineAccessStoredReadV1Schema.safeParse(evidence.machine.access).data,
        machineKind: evidence.machine.kind };
    if (resolution.status === 'legacy') return { mode: 'e2ee', dataKey: null, context, ...installation };
    return resolution.status === 'plain'
        ? { mode: 'plain', context, ...installation }
        : { mode: 'e2ee', dataKey: resolution.dataKey, context, ...installation };
}

export function resetScopedMachineTransportCacheForTests(): void {
    for (const byCredential of machineTransportCaches.values()) {
        for (const cache of byCredential.values()) cache.selections.clear();
    }
    machineTransportCaches.clear();
    resetMachineRowReadsForTests();
}
