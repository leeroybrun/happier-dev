import { MCP_SERVER_CATALOG_ACCOUNT_KEY_V1 } from '@happier-dev/protocol/mcp/servers/serverRowsV1';
import { buildPromptLibraryPhysicalKeyV1 } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { readApprovalProfileCatalogInvalidation, type ApprovalProfileCatalogInvalidation } from '@/settings/profiles/approvalProfileCatalogInvalidation';
import { createAccountEncryptionCurrentnessObservation, projectAccountEncryptionIdentity, sameAccountEncryptionIdentity,
    waitForAccountEncryptionObservation, type AccountE2eeCustody, type AccountEncryptionIdentity } from '@happier-dev/sync-client/account/accountEncryptionCurrentnessObservation';
import type { AccountEncryptionCurrentnessResponse } from '@happier-dev/protocol/account/encryptionMode';
import { readAccountE2eeCustodyForToken } from '@/persistence';
import { admitCliReportedAccountMode } from './accountModeAdmission';
import { EphemeralUpdateSchema, UpdateContainerSchema } from '@happier-dev/protocol/updates';
import { createManagedConnectionSupervisor, DEFAULT_MANAGED_CONNECTION_POLICY, type ManagedConnectionState, type ManagedConnectionSupervisor, type ManagedConnectionTransport } from '@happier-dev/connection-supervisor';
import { fetchAccountEncryptionCurrentnessFromServer, AccountEncryptionCurrentnessUnavailableError } from './accountEncryptionCurrentness';
import { readAccountEncryptionCurrentnessFromAttempt, recordAccountEncryptionCurrentnessInAttempt, runWithAccountEncryptionCurrentnessAttempt } from './accountEncryptionCurrentnessAttempt';
import { normalizeServerHttpBaseUrl, resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { classifyTransportErrorToProbeResult } from '@/api/connection/classifyTransportErrorToProbeResult';
import { createAuthenticationHttpStatusError, isAuthenticationStatus } from './httpStatusError';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { logger } from '@/ui/logger';
import { DEFAULT_ACCOUNT_CHANGES_PAGE_LIMIT, fetchChanges } from '@/api/changes';
import { readSessionFollowChangeHintV1, readSessionFollowReceiverChangeV1 } from '@happier-dev/protocol/sessions/follow/changes';
import { isChangesPageFull, readConnectedServicesAccountChangeV1, readProviderAccountUsageRefreshRecordIdV1, readSessionFollowSourceChangedV1, readSessionFollowReceiverAvailabilityChangedV1,
    type ChangeEntry } from '@happier-dev/protocol/changes';
import { parseConnectedAccountCatalogPhysicalKeyV1 } from '@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1';
import type { RunFollowOriginalV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowInputV1';
import { readDeploymentAccountChangeV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { PROJECT_SOURCES_ACCOUNT_CHANGE_ENTITY_ID_V1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { HOME_GOVERNANCE_ACCOUNT_CHANGE_ENTITY_ID_V1, TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1, readAccountIdentitiesChangeV1 } from '@happier-dev/protocol/changes';
import type { HomeSessionDefaultsProjectionV1 } from '@happier-dev/protocol/home/governance/projection';
import { fetchPendingSessionFollowReceivers } from '@/session/transport/http/sessionFollowInactiveObservationsHttp';

export type RunFollowAvailability = Extract<RunFollowOriginalV1['source'], { kind: 'execution_run' }>
    | Readonly<{ kind: 'reconnected' }> | Readonly<{ kind: 'machine'; machineId: string }>;
export type RequesterSessionFollowRuleInvalidation = Readonly<{ full: true; continuityReset?: true }>;
/** Access invalidations only; current admission remains with the Environment read owner. */
export type RequesterEnvironmentAccessObservation =
    | Readonly<{ kind: 'changes'; environmentIds: readonly string[] }>
    | Readonly<{ kind: 'reset' }>
    | Readonly<{ kind: 'retired' }>;

type Scope = Readonly<{ accountId: string; token: string; serverBaseUrl: string; signal?: AbortSignal }>;
type FollowSourceListener = (sourceSessionId: string | null, receiver?: true, availabilityChanged?: boolean, sourceChanged?: false) => void;
type FollowReceiverRecovery = Readonly<{ machineId: string; installationId: string; getBoundSessionId: () => string | null }>;
export type RequesterAccountSettingsObservation = Readonly<
    { kind: 'settings'; update: unknown } | { kind: 'hint'; version: unknown }
    | { kind: 'reconnected' } | { kind: 'disconnected' }
>;
export type RequesterConnectedAccountObservation = Readonly<{
    quotaRefreshRecordIds?: readonly string[];
    quotaRefreshOnly?: boolean;
    services?: readonly import('@happier-dev/protocol').QualifiedConnectedAccountRef['service'][];
    resetQuotaSchedule?: boolean;
}>;
/** Private invalidations over the existing Account cursor, never Session access authority. */
export type RequesterSessionInventoryObservation =
    | Readonly<{ kind: 'changes'; sessionIds: readonly string[]; reset: boolean }>
    | Readonly<{ kind: 'connected' | 'disconnected' | 'currentness' | 'unavailable' }>
    | Readonly<{ kind: 'activity'; id: string; active: boolean; activeAt: number }>;
type WitnessReadOptions = Readonly<{ requireLiveObservation?: true; refresh?: true; waitForReconnect?: true | 'one_attempt' }>;
export type ReadHomeSessionDefaults = (
    homeId: string, readSigned: (signal: AbortSignal) => Promise<HomeSessionDefaultsProjectionV1>, signal?: AbortSignal,
) => Promise<HomeSessionDefaultsProjectionV1>;
const isHomeSessionDefaultsChange = (entityId: string) =>
    entityId === HOME_GOVERNANCE_ACCOUNT_CHANGE_ENTITY_ID_V1 || entityId === 'self';

const launchCatalogKeys = {
    mcp: MCP_SERVER_CATALOG_ACCOUNT_KEY_V1,
    skillRules: buildPromptLibraryPhysicalKeyV1('skill-rules'),
    roleOverrides: buildPromptLibraryPhysicalKeyV1('role-overrides'),
} as const;
export type RequesterLaunchCatalog = keyof typeof launchCatalogKeys;
const launchCatalogKinds = Object.keys(launchCatalogKeys) as RequesterLaunchCatalog[];
type CaptureLaunchCatalogRead = (catalog: RequesterLaunchCatalog) => (() => boolean) | undefined;
export type RetainedLaunchCatalogObservation = Readonly<{
    waitForPending(signal: AbortSignal): Promise<void>;
    release(): void;
}>;

type Observation = Readonly<{
    readHomeSessionDefaults: ReadHomeSessionDefaults;
    captureLaunchCatalogRead: CaptureLaunchCatalogRead;
    retainLaunchCatalogObservation(): RetainedLaunchCatalogObservation;
    syncLaunchCatalogChanges(cursor: number, signal: AbortSignal): Promise<void>;
    subscribeWitness(listener: (witness: AccountEncryptionCurrentnessResponse | null) => void, onRetired?: () => void): () => void;
    read(signal?: AbortSignal, options?: Readonly<{ requireLiveObservation?: true; waitForReconnect?: true | 'one_attempt' }>): Promise<AccountEncryptionIdentity>;
    readWitness(signal?: AbortSignal, options?: WitnessReadOptions): Promise<AccountEncryptionCurrentnessResponse>;
    isCurrent(expected: AccountEncryptionIdentity): boolean;
    subscribeAccountSettings(listener: (event: RequesterAccountSettingsObservation) => void): () => void;
    subscribeApprovalProfiles(listener: (change: ApprovalProfileCatalogInvalidation) => void, isDemanded: () => boolean): () => void;
    subscribeSessionFollowRules(listener: (change?: RequesterSessionFollowRuleInvalidation) => void): () => void;
    subscribeRunFollowAvailability(listener: (change: RunFollowAvailability) => void): () => void;
    subscribeConnectedAccounts(listener: (event: RequesterConnectedAccountObservation) => void): () => void;
    hasCurrentConnectedAccountChangesObserver(): boolean;
    /** Exact Session invalidation; null rebuilds demanded ranges after a gap/reconnect. */
    subscribeSessionFollowSources(listener: FollowSourceListener, receiverRecovery?: FollowReceiverRecovery): () => void;
    subscribeSessionInventory(listener: (event: RequesterSessionInventoryObservation) => void): () => void;
    subscribeEnvironmentAccess(listener: (event: RequesterEnvironmentAccessObservation) => void): () => void;
    /** A first subscriber starts the Account feed; its history has been delivered once this settles. */
    waitForPendingChanges(signal?: AbortSignal): Promise<void>;
    /**
     * A same-process reader of this exact Account feed (the Machine catch-up) becomes its feed owner:
     * while attached, Account wakes no longer trigger this observer's own `/v2/changes` read; the owner
     * hands each fully consumed page to `consumeOwnedFeedPage` instead. Every other trigger (connect,
     * new demand, currentness change, a page that does not continue this cursor) still reads itself.
     */
    attachFeedOwner(): () => void;
    consumeOwnedFeedPage(page: OwnedFeedPage): void;
    dispose(): Promise<void>;
}>;
/** One fully consumed page of the Account feed, in cursor order (`after` → `nextCursor`). */
export type OwnedFeedPage = Readonly<{ after: number; changes: readonly ChangeEntry[]; nextCursor: number }>;
type FollowPageEffects = {
    recoveringReceivers: boolean; sessionIds: Set<string> | null; environmentIds: Set<string>;
    resetEnvironmentAccess: boolean; environmentAccessRetired: boolean; resetInventory: boolean; inventoryUnavailable: boolean;
};
type SharedObservation = Omit<Observation, 'readHomeSessionDefaults' | 'captureLaunchCatalogRead' | 'retainLaunchCatalogObservation' | 'syncLaunchCatalogChanges'> & {
    retainLaunchCatalogDemand(): () => void;
    syncLaunchCatalogChanges(token: string, cursor: number | undefined, signal: AbortSignal): Promise<void>;
    readHomeSessionDefaults(token: string, ...args: Parameters<ReadHomeSessionDefaults>): ReturnType<ReadHomeSessionDefaults>;
    captureLaunchCatalogRead(token: string, catalog: RequesterLaunchCatalog): ReturnType<CaptureLaunchCatalogRead>;
    scope: Readonly<{ accountId: string; serverBaseUrl: string }>;
    references: Map<string, { count: number }>;
    peek(): AccountEncryptionIdentity | null;
    /** On this connection the Home took back what it had said about the Account's encryption. */
    isWithdrawn(): boolean;
    authenticationRefusal(): ReturnType<typeof createAuthenticationHttpStatusError> | undefined;
    releaseCredential(token: string): Promise<void>;
};

// Only lifetimes with an authenticated Account/Home populate this map.
// It stores a fact, never credentials selected by Account id or invocation authorization.
const observations = new Map<string, SharedObservation>();
const scopeKey = (scope: Scope) => JSON.stringify([normalizeServerHttpBaseUrl(scope.serverBaseUrl), scope.accountId]);

type ConnectedCurrentnessHolder = Readonly<{
    accountId: string;
    token: string;
    serverBaseUrl: string;
    held: CredentialAccountEncryptionCurrentness;
    canRefresh: boolean;
}>;
// Same-process connected Account sockets (such as a live Session host's user
// socket) push identity changes without opening a duplicate observer socket.
// Borrowing stays bound to exact (normalized serverBaseUrl, token) and ends
// immediately on disconnect, dispose, or unregister.
const connectedCurrentnessHolders = new Map<string, Set<ConnectedCurrentnessHolder>>();
const connectedCurrentnessKey = (serverBaseUrl: string, token: string) =>
    `${normalizeServerHttpBaseUrl(serverBaseUrl)}\0${token}`;

export function registerConnectedAccountEncryptionCurrentness(
    scope: Readonly<{ accountId: string; token: string; serverBaseUrl: string }>,
    held: CredentialAccountEncryptionCurrentness,
    options?: Readonly<{ pushOnly?: true }>,
): () => void {
    const serverBaseUrl = normalizeServerHttpBaseUrl(scope.serverBaseUrl);
    const key = connectedCurrentnessKey(serverBaseUrl, scope.token);
    const entry: ConnectedCurrentnessHolder = {
        accountId: scope.accountId, token: scope.token, serverBaseUrl, held, canRefresh: !options?.pushOnly,
    };
    let entries = connectedCurrentnessHolders.get(key);
    if (!entries) {
        entries = new Set();
        connectedCurrentnessHolders.set(key, entries);
    }
    entries.add(entry);
    let active = true;
    return () => {
        if (!active) return;
        active = false;
        const current = connectedCurrentnessHolders.get(key);
        if (!current) return;
        current.delete(entry);
        if (current.size === 0) connectedCurrentnessHolders.delete(key);
    };
}

function admittedConnectedCurrentness(
    scope: Readonly<{ accountId?: string; token: string; serverBaseUrl: string }>,
    options?: Readonly<{ refresh?: true }>,
): CredentialAccountEncryptionCurrentness | undefined {
    const entries = connectedCurrentnessHolders.get(connectedCurrentnessKey(scope.serverBaseUrl, scope.token));
    if (!entries) return undefined;
    for (const entry of entries) {
        if (scope.accountId !== undefined && entry.accountId !== scope.accountId) continue;
        if (options?.refresh && !entry.canRefresh) continue;
        if (entry.held.getDiagnosticState().connected) return entry.held;
    }
    return undefined;
}

function admittedObservation(scope: Readonly<{ accountId?: string; token: string; serverBaseUrl: string }>): SharedObservation | undefined {
    const accountId = scope.accountId ?? readAccountIdFromToken(scope.token);
    const candidate = accountId ? observations.get(scopeKey({ ...scope, accountId })) : undefined;
    if (candidate?.references.has(scope.token)) return candidate;
    if (scope.accountId !== undefined) return undefined;
    // Opaque credentials need no decoded subject: the authenticated holder
    // already registered this exact credential and Home. No second index.
    const serverBaseUrl = normalizeServerHttpBaseUrl(scope.serverBaseUrl);
    for (const observed of observations.values()) {
        if (observed.scope.serverBaseUrl === serverBaseUrl && observed.references.has(scope.token)) return observed;
    }
    return undefined;
}

async function readAdmittedObservation<T>(observed: SharedObservation, scope: Readonly<{
    accountId?: string; token: string; serverBaseUrl: string; signal?: AbortSignal;
}>, read: () => Promise<T>): Promise<T> {
    const credentialReference = observed.references.get(scope.token);
    const identity = await read();
    // A surviving peer (or a newly admitted reference for the same token)
    // cannot extend this borrower's captured credential-reference lifetime.
    if (scope.signal?.aborted) throw scope.signal.reason ?? new AccountEncryptionCurrentnessUnavailableError();
    if (!credentialReference || admittedObservation(scope) !== observed
        || observed.references.get(scope.token) !== credentialReference) {
        throw new AccountEncryptionCurrentnessUnavailableError();
    }
    return identity;
}

/** Only an authenticated live holder's exact credential can borrow the shared fact. */
export function readObservedAccountEncryptionCurrentness(scope: Readonly<{
    token: string; serverBaseUrl: string; signal?: AbortSignal;
}>): Promise<AccountEncryptionIdentity> | null {
    const observed = admittedObservation(scope);
    if (observed) return readAdmittedObservation(observed, scope, () => observed.read(scope.signal));
    const connectedHeld = admittedConnectedCurrentness(scope);
    return connectedHeld ? connectedHeld.read(scope.signal) : null;
}

/** Borrow the existing live fact through the authenticated credential without initiating a read. */
export function peekObservedAccountEncryptionCurrentness(scope: Readonly<{
    token: string; serverBaseUrl: string;
}>): AccountEncryptionIdentity | null {
    return admittedObservation(scope)?.peek() ?? admittedConnectedCurrentness(scope)?.peek() ?? null;
}

/** Full retained response for consumers already inside this exact Account/Home admission. */
export function readObservedAccountEncryptionCurrentnessWitness(scope: Readonly<{
    token: string; serverBaseUrl: string; signal?: AbortSignal;
}>, options?: Pick<WitnessReadOptions, 'refresh' | 'waitForReconnect'>): Promise<AccountEncryptionCurrentnessResponse> | null {
    const observed = admittedObservation(scope);
    if (observed) return readAdmittedObservation(observed, scope, () => observed.readWitness(scope.signal, options));
    const connectedHeld = admittedConnectedCurrentness(scope, options);
    return connectedHeld ? connectedHeld.readWitness(scope.signal, options) : null;
}

/**
 * The currentness state for one Account credential on an Account update
 * transport. This computer's custody for the bearer is read from creation
 * (fail closed until then) and again beside every fresh HTTP read; the
 * transport feeds `connected`/`disconnected`/`update` (pushed identity changes).
 */
export function createCredentialAccountEncryptionCurrentness(input: Readonly<{
    accountId: string; serverBaseUrl: string; readToken: () => string;
}>) {
    let accountE2eeCustody: AccountE2eeCustody = 'active';
    const readCustody = () => readAccountE2eeCustodyForToken(input.readToken()).then(custody => { accountE2eeCustody = custody; });
    void readCustody();
    return createAccountEncryptionCurrentnessObservation({
        accountId: input.accountId,
        accountE2eeCustody: () => accountE2eeCustody,
        readFresh: async signal => {
            // The read itself can follow the person's change on this computer, so custody is read after it.
            const currentness = await fetchAccountEncryptionCurrentnessFromServer({ token: input.readToken(), serverBaseUrl: input.serverBaseUrl, signal });
            await readCustody();
            return currentness;
        },
        unavailable: () => new AccountEncryptionCurrentnessUnavailableError(),
    });
}
export type CredentialAccountEncryptionCurrentness = ReturnType<typeof createCredentialAccountEncryptionCurrentness>;

function canBorrowAccountCurrentness(token: string, headers?: Readonly<Record<string, string>>): boolean {
    if (!headers) return true;
    return Object.entries(headers).find(([key]) => key.toLowerCase() === 'authorization')?.[1] === `Bearer ${token}`;
}

/**
 * The Account encryption currentness read rule (one owner, two usages):
 *
 * - `read`: read-only consumers that open content the Home already stored
 *   (Session snapshot syncs and other display reads) reuse the held
 *   observation witness when this exact credential and Home hold one, and read
 *   fresh only when none is held. The held witness preserves the security
 *   contract these reads need: every fresh read and every pushed update is
 *   admitted against this device's custody (a Home-reported E2EE→plain
 *   downgrade is refused), a pushed identity change (mode or key fingerprint)
 *   invalidates it before any later read, and disconnects retire it. A read
 *   therefore never opens content under a mode or key the Home has retired.
 * - Writes and seals keep `fetchAccountEncryptionCurrentness`: their exact
 *   witness must carry the Account-wide cursor, which an observation cannot
 *   supply (a claim advances that cursor before its socket wake).
 *   One exception: an Account KV write (`accountKvJsonTransport.ts`) carries no
 *   cursor and seals with a held E2EE identity; the Home refuses a retired one.
 */
export { runWithAccountEncryptionCurrentnessAttempt };

export async function readAccountEncryptionCurrentnessForRead(
    params: Parameters<typeof fetchAccountEncryptionCurrentnessFromServer>[0] & Readonly<{
        /** The caller's own connected Account update transport state for this exact credential. */
        held?: CredentialAccountEncryptionCurrentness | null;
        /** Optional pinned currentness revision; a mismatch forces a fresh read. */
        expectedRevision?: number;
        /** A live caller may wait on the exact Account observation's managed connection. */
        waitForReconnect?: true;
    }>,
): Promise<AccountEncryptionCurrentnessResponse> {
    const { held, expectedRevision, waitForReconnect, ...read } = params;
    const serverBaseUrl = read.serverBaseUrl ?? resolveServerHttpBaseUrl();
    if (!read.request && canBorrowAccountCurrentness(read.token, read.authorizationHeaders)) {
        const observed = readObservedAccountEncryptionCurrentnessWitness(
            { token: read.token, serverBaseUrl, signal: read.signal },
            waitForReconnect ? { waitForReconnect } : undefined,
        );
        const borrowed = observed ?? (held?.getDiagnosticState().connected ? held.readWitness(read.signal) : null);
        if (borrowed) {
            const witness = await borrowed;
            if (expectedRevision === undefined || witness.version === expectedRevision) {
                if (read.credentials) await admitCliReportedAccountMode(witness.mode, read.credentials);
                return witness;
            }
        }
    }
    if (!read.request) {
        const attemptCached = readAccountEncryptionCurrentnessFromAttempt({
            token: read.token,
            authorizationHeaders: read.authorizationHeaders,
            serverBaseUrl,
            allowCredentialRecovery: read.allowCredentialRecovery,
            expectedRevision,
        });
        if (attemptCached) {
            if (read.credentials) await admitCliReportedAccountMode(attemptCached.mode, read.credentials);
            return attemptCached;
        }
    }
    const fresh = await fetchAccountEncryptionCurrentnessFromServer({ ...read, serverBaseUrl });
    if (!read.request) {
        recordAccountEncryptionCurrentnessInAttempt({
            token: read.token,
            authorizationHeaders: read.authorizationHeaders,
            serverBaseUrl,
            allowCredentialRecovery: read.allowCredentialRecovery,
        }, fresh);
    }
    return fresh;
}

export function sameRequesterAccountEncryptionCurrentness(a: AccountEncryptionIdentity, b: AccountEncryptionIdentity): boolean {
    return sameAccountEncryptionIdentity(a, b);
}

/** The Account began to write in its current format. The person, the mode and every key are the same. */
export function onlySwitchedWriteRule(previous: AccountEncryptionIdentity, next: AccountEncryptionIdentity): boolean {
    return (previous.accountScopedWriteV2At ?? null) === null && (next.accountScopedWriteV2At ?? null) !== null
        && sameAccountEncryptionIdentity({ ...previous, accountScopedWriteV2At: next.accountScopedWriteV2At }, next);
}

type RequesterCurrentnessReadScope = Readonly<{
    accountId?: string; token: string; serverBaseUrl?: string; signal?: AbortSignal;
    authorizationHeaders?: Readonly<Record<string, string>>;
    /** This finite operation independently authenticated and admitted the exact credential. */
    retainCredentialReference?: true;
}>;

/** Encryption identity only; exact Account cursor/Settings witnesses still use fresh HTTP. */
export function readRequesterAccountEncryptionCurrentness(scope: RequesterCurrentnessReadScope): Promise<AccountEncryptionIdentity>;
/** Keep a borrowed identity current through its consumer; fresh HTTP is independent of other holders. */
export function readRequesterAccountEncryptionCurrentness<T>(scope: RequesterCurrentnessReadScope,
    consume: (currentness: AccountEncryptionIdentity) => Promise<T>): Promise<T>;
export async function readRequesterAccountEncryptionCurrentness<T>(scope: RequesterCurrentnessReadScope,
    consume?: (currentness: AccountEncryptionIdentity) => Promise<T>): Promise<AccountEncryptionIdentity | T> {
    const serverBaseUrl = scope.serverBaseUrl ?? resolveServerHttpBaseUrl();
    // A signed Action request must retain its own fresh authenticated transport.
    const canBorrowObserved = canBorrowAccountCurrentness(scope.token, scope.authorizationHeaders);
    const observed = canBorrowObserved ? admittedObservation({ ...scope, serverBaseUrl }) : undefined;
    const connectedHeld = !observed && canBorrowObserved
        ? admittedConnectedCurrentness({ ...scope, serverBaseUrl }) : undefined;
    const read = async () => {
        const currentness = observed ? await observed.read(scope.signal)
            : connectedHeld ? await connectedHeld.read(scope.signal)
                : projectAccountEncryptionIdentity(await fetchAccountEncryptionCurrentnessFromServer({ ...scope, serverBaseUrl }));
        if (!consume) return currentness;
        const result = await consume(currentness);
        if (observed && !observed.isCurrent(currentness)) throw new AccountEncryptionCurrentnessUnavailableError();
        if (connectedHeld && (!connectedHeld.getDiagnosticState().connected || !connectedHeld.isCurrent(currentness))) {
            throw new AccountEncryptionCurrentnessUnavailableError();
        }
        return result;
    };
    if (!observed) return await read();
    const retained = scope.retainCredentialReference
        ? acquireRequesterAccountEncryptionCurrentness({ ...observed.scope, token: scope.token }) : undefined;
    try {
        return await readAdmittedObservation(observed, { ...scope, serverBaseUrl }, read);
    } finally {
        await retained?.dispose();
    }
}

/** A synchronous fence after distinct Machine/Home awaits, without another HTTP read. */
export function isRequesterAccountEncryptionCurrentnessObserved(scope: Scope, expected: AccountEncryptionIdentity): boolean {
    return !observations.has(scopeKey(scope)) || (admittedObservation(scope)?.isCurrent(expected) ?? false);
}

/**
 * A holder without a live observation asks again: another holder's sign-in ended and took the shared
 * connection with it, or the connection is down. Its own sign-in answers first, so one that was ended
 * stays refused; then the connection must stand again. Ends with the caller's signal, or as unreachable
 * once an attempt to connect failed. `null` when the Home itself took the Account's answer back.
 */
export async function readRequesterAccountEncryptionCurrentnessAgain(scope: Scope): Promise<AccountEncryptionIdentity | null> {
    if (admittedObservation(scope)?.isWithdrawn() !== false) return null;
    const held = acquireRequesterAccountEncryptionCurrentness(scope);
    try {
        const own = projectAccountEncryptionIdentity(await fetchAccountEncryptionCurrentnessFromServer(scope));
        const shared = await held.read(scope.signal, { waitForReconnect: 'one_attempt' });
        return sameAccountEncryptionIdentity(own, shared) ? shared : null;
    } finally { await held.dispose(); }
}

/** One exact Account/Home observation shared by live finite and Session custody. */
/** The incumbent follow readers consume Account, Session and Share rows. */
const FOLLOW_CHANGE_KINDS: ReadonlySet<string> = new Set(['account', 'session', 'share']);

function isAccountWakeOutsideFollowKinds(body: unknown, machineAvailabilityDemanded: boolean, approvalProfilesDemanded: boolean): boolean {
    const kinds = body && typeof body === 'object' && 'changeKinds' in body ? body.changeKinds : undefined;
    return Array.isArray(kinds) && kinds.length > 0 && kinds.every(kind => typeof kind === 'string'
        && !FOLLOW_CHANGE_KINDS.has(kind) && !(machineAvailabilityDemanded && kind === 'machine')
        && !(approvalProfilesDemanded && kind === 'artifact'));
}

export function acquireRequesterAccountEncryptionCurrentness(scope: Scope): Observation {
    const key = scopeKey(scope);
    let shared = observations.get(key);
    // A fresh admitted sign-in starts its own channel after revocation. Existing
    // holders keep the refusal they received through the previous channel.
    if (!shared || (shared.authenticationRefusal() && !shared.references.has(scope.token))) {
        shared = createObservation(scope);
        observations.set(key, shared);
    }
    const credentialReferences = shared.references.get(scope.token) ?? { count: 0 };
    shared.references.set(scope.token, credentialReferences);
    credentialReferences.count++;
    const owned = shared;
    const retirement = new AbortController();
    let released = false;
    const subscriptions = new Set<() => void>();
    return {
        readHomeSessionDefaults: (homeId, readSigned, signal) =>
            owned.readHomeSessionDefaults(scope.token, homeId, readSigned,
                signal ? AbortSignal.any([signal, retirement.signal]) : retirement.signal),
        captureLaunchCatalogRead(catalog) {
            const captured = !released && owned.captureLaunchCatalogRead(scope.token, catalog);
            return captured ? () => !released && captured() : undefined;
        },
        retainLaunchCatalogObservation() {
            if (released) throw new AccountEncryptionCurrentnessUnavailableError();
            const detach = owned.retainLaunchCatalogDemand();
            subscriptions.add(detach);
            return {
                waitForPending: signal => owned.syncLaunchCatalogChanges(scope.token, undefined,
                    AbortSignal.any([signal, retirement.signal])),
                release: () => { if (subscriptions.delete(detach)) detach(); },
            };
        },
        syncLaunchCatalogChanges: (cursor, signal) =>
            owned.syncLaunchCatalogChanges(scope.token, cursor, AbortSignal.any([signal, retirement.signal])),
        read: (signal, options) => released ? Promise.reject(new AccountEncryptionCurrentnessUnavailableError())
            : owned.read(signal ? AbortSignal.any([signal, retirement.signal]) : retirement.signal, options),
        readWitness: (signal, options) => released ? Promise.reject(new AccountEncryptionCurrentnessUnavailableError())
            : owned.readWitness(signal ? AbortSignal.any([signal, retirement.signal]) : retirement.signal, options),
        isCurrent: expected => !released && owned.isCurrent(expected),
        subscribeWitness(listener, onRetired) {
            if (released) throw new AccountEncryptionCurrentnessUnavailableError();
            const detach = owned.subscribeWitness(listener);
            const retire = () => { detach(); onRetired?.(); };
            subscriptions.add(retire);
            return () => { subscriptions.delete(retire); detach(); };
        },
        subscribeAccountSettings(listener) {
            if (released) throw new AccountEncryptionCurrentnessUnavailableError();
            const release = owned.subscribeAccountSettings(listener);
            subscriptions.add(release);
            return () => { subscriptions.delete(release); release(); };
        },
        subscribeApprovalProfiles(listener, isDemanded) {
            if (released) throw new AccountEncryptionCurrentnessUnavailableError();
            const release = owned.subscribeApprovalProfiles(listener, isDemanded);
            subscriptions.add(release);
            return () => { subscriptions.delete(release); release(); };
        },
        subscribeSessionFollowRules(listener) {
            if (released) throw new AccountEncryptionCurrentnessUnavailableError();
            const release = owned.subscribeSessionFollowRules(listener);
            subscriptions.add(release);
            return () => { subscriptions.delete(release); release(); };
        },
        subscribeRunFollowAvailability(listener) {
            if (released) throw new AccountEncryptionCurrentnessUnavailableError();
            const release = owned.subscribeRunFollowAvailability(listener);
            subscriptions.add(release);
            return () => { subscriptions.delete(release); release(); };
        },
        subscribeSessionFollowSources(listener, receiverRecovery) {
            if (released) throw new AccountEncryptionCurrentnessUnavailableError();
            const release = owned.subscribeSessionFollowSources(listener, receiverRecovery);
            subscriptions.add(release);
            return () => { subscriptions.delete(release); release(); };
        },
        subscribeSessionInventory(listener) {
            if (released) throw new AccountEncryptionCurrentnessUnavailableError();
            const release = owned.subscribeSessionInventory(listener);
            subscriptions.add(release);
            return () => { subscriptions.delete(release); release(); };
        },
        subscribeConnectedAccounts(listener) {
            if (released) throw new AccountEncryptionCurrentnessUnavailableError();
            const release = owned.subscribeConnectedAccounts(listener);
            subscriptions.add(release);
            return () => { subscriptions.delete(release); release(); };
        },
        hasCurrentConnectedAccountChangesObserver: () => !released && owned.hasCurrentConnectedAccountChangesObserver(),
        attachFeedOwner() {
            if (released) throw new AccountEncryptionCurrentnessUnavailableError();
            const detach = owned.attachFeedOwner();
            subscriptions.add(detach);
            return () => { subscriptions.delete(detach); detach(); };
        },
        consumeOwnedFeedPage: page => { if (!released) owned.consumeOwnedFeedPage(page); },
        waitForPendingChanges: signal => owned.waitForPendingChanges(
            signal ? AbortSignal.any([signal, retirement.signal]) : retirement.signal),
        subscribeEnvironmentAccess(listener) {
            if (released) throw new AccountEncryptionCurrentnessUnavailableError();
            const release = owned.subscribeEnvironmentAccess(listener);
            const retire = () => { listener({ kind: 'retired' }); release(); };
            subscriptions.add(retire);
            return () => { subscriptions.delete(retire); release(); };
        },
        async dispose() {
            if (released) return;
            released = true;
            retirement.abort();
            for (const release of subscriptions) release();
            subscriptions.clear();
            if (--credentialReferences.count === 0) owned.references.delete(scope.token);
            if (owned.references.size !== 0) {
                if (observations.get(key) === owned) await owned.releaseCredential(scope.token);
                return;
            }
            if (observations.get(key) === owned) observations.delete(key);
            await owned.dispose();
        },
    };
}

function createObservation(scope: Scope): SharedObservation {
    const references = new Map<string, { count: number }>();
    let activeToken = scope.token;
    let activeTransport: ManagedConnectionTransport | undefined;
    let connectionReady: Promise<void> | null = null;
    let authenticationRefusal: ReturnType<typeof createAuthenticationHttpStatusError> | undefined;
    let stopping: Promise<void> | null = null;
    let lifetime = new AbortController();
    const retirement = new AbortController();
    let connected = false;
    let withdrawn = false;
    let hasConnected = false;
    let disposed = false;
    let unsupported = false;
    const currentness = createCredentialAccountEncryptionCurrentness({ accountId: scope.accountId,
        serverBaseUrl: scope.serverBaseUrl, readToken: () => activeToken });
    let supervisor: ManagedConnectionSupervisor | undefined;
    const connectionWaiters = new Set<(state: ManagedConnectionState) => void>();
    const witnessSubscriptions = new Set<() => void>();
    const settingsListeners = new Set<(event: RequesterAccountSettingsObservation) => void>();
    const approvalProfileListeners = new Map<(change: ApprovalProfileCatalogInvalidation) => void, () => boolean>();
    const publishApprovalProfiles = (change: ApprovalProfileCatalogInvalidation) => {
        for (const [listener, isDemanded] of approvalProfileListeners) if (isDemanded()) listener(change);
    };
    let settingsEvent: RequesterAccountSettingsObservation | null = null;
    const followListeners = new Set<(change?: RequesterSessionFollowRuleInvalidation) => void>();
    const runAvailabilityListeners = new Set<(change: RunFollowAvailability) => void>();
    const publishRunAvailability = (change: RunFollowAvailability) => {
        for (const listener of runAvailabilityListeners) listener(change);
    };
    const sourceListeners = new Map<FollowSourceListener, FollowReceiverRecovery | undefined>();
    const connectedAccountListeners = new Set<(event: RequesterConnectedAccountObservation) => void>();
    const inventoryListeners = new Set<(event: RequesterSessionInventoryObservation) => void>();
    const environmentAccessListeners = new Set<(event: RequesterEnvironmentAccessObservation) => void>();
    const publishEnvironmentAccess = (event: RequesterEnvironmentAccessObservation) => {
        for (const listener of environmentAccessListeners) listener(event);
    };
    const publishInventory = (event: RequesterSessionInventoryObservation) => {
        for (const listener of inventoryListeners) listener(event);
    };
    let followCursor = 0;
    let followCursorAcknowledged = false;
    let feedOwners = 0;
    let followSyncRequested = false;
    let followRequestedCursor: number | undefined;
    let followSyncPending: Promise<void> | null = null;
    const launchCatalogRevision: Record<RequesterLaunchCatalog, number> = { mcp: 0, skillRules: 0, roleOverrides: 0 };
    let launchCatalogWake: number | undefined;
    const invalidateLaunchCatalogs = (entityIds?: readonly string[]) => {
        for (const kind of launchCatalogKinds) {
            if (!entityIds?.length || entityIds.includes(launchCatalogKeys[kind])) launchCatalogRevision[kind]++;
        }
    };
    let homeDefaults: Readonly<{ homeId: string; value: HomeSessionDefaultsProjectionV1 }> | undefined;
    let homeDefaultsRevision = 0;
    let homeDefaultsWake: number | undefined;
    const invalidateHomeDefaults = () => { homeDefaults = undefined; homeDefaultsRevision++; };
    const publishFollow = (continuityReset?: true) => {
        for (const listener of followListeners) listener({ full: true, ...(continuityReset ? { continuityReset } : {}) });
    };
    const publishSource = (sourceSessionId: string | null, receiver?: true, availabilityChanged?: boolean, sourceChanged?: false,
        recovering = false) => {
        for (const [listener, recovery] of sourceListeners) {
            // Cache invalidation remains broad; bound receiver work comes from
            // the same Account pending-work owner used by the installed daemon.
            if (recovery && (sourceSessionId === null || recovering)) continue;
            listener(sourceSessionId, receiver, availabilityChanged, sourceChanged);
        }
    };
    const recoverFollowReceivers = async (token: string, signal: AbortSignal, current: () => boolean) => {
        const groups = new Map<string, { machineId: string; installationId: string; receivers: Map<string, FollowSourceListener[]> }>();
        for (const [listener, recovery] of sourceListeners) {
            const sessionId = recovery?.getBoundSessionId();
            if (!recovery || !sessionId) continue;
            const key = JSON.stringify([recovery.machineId, recovery.installationId]);
            let group = groups.get(key);
            if (!group) {
                group = { machineId: recovery.machineId, installationId: recovery.installationId, receivers: new Map() };
                groups.set(key, group);
            }
            group.receivers.set(sessionId, [...(group.receivers.get(sessionId) ?? []), listener]);
        }
        await Promise.all([...groups.values()].map(async group => {
            const pending = await runWithServerHttpBaseUrl(scope.serverBaseUrl, () => fetchPendingSessionFollowReceivers({
                token, machineId: group.machineId, installationId: group.installationId, signal, reason: 'receiver-recovery',
            }));
            if (!current()) return;
            if (pending && 'failure' in pending) logger.warn('Requester pending Follow recovery unavailable; source custody retained', {
                failure: pending.failure,
            });
            if (!pending?.ok) return;
            for (const sessionId of pending.sessionIds) {
                for (const listener of group.receivers.get(sessionId) ?? []) {
                    if (sourceListeners.has(listener)) listener(sessionId, true);
                }
            }
        }));
    };
    const publishConnectedAccounts = (event: RequesterConnectedAccountObservation) => {
        for (const listener of connectedAccountListeners) listener(event);
    };
    const hasApprovalProfileDemand = () => {
        for (const isDemanded of approvalProfileListeners.values()) if (isDemanded()) return true;
        return false;
    };
    let launchCatalogReaders = 0;
    const hasFollowDemand = () => launchCatalogReaders > 0 || followListeners.size > 0 || sourceListeners.size > 0 || connectedAccountListeners.size > 0
        || inventoryListeners.size > 0 || environmentAccessListeners.size > 0 || runAvailabilityListeners.size > 0
        || hasApprovalProfileDemand();
    const publishSettings = (event: RequesterAccountSettingsObservation) => {
        // Reconnect invalidates existing publications. A newly admitted holder
        // already bootstrapped Settings after its fresh witness and must not
        // recover again from a replayed connection edge.
        settingsEvent = event.kind === 'reconnected' ? null : event;
        for (const listener of settingsListeners) listener(event);
    };
    const invalidate = () => {
        lifetime.abort();
        lifetime = new AbortController();
        followCursorAcknowledged = false;
        homeDefaultsWake = undefined;
        invalidateHomeDefaults();
        launchCatalogWake = undefined;
        invalidateLaunchCatalogs();
        currentness.invalidate();
    };
    /** One classification of a consumed Account feed page for every follow reader. */
    const classifyFollowPage = (changes: readonly ChangeEntry[], page: FollowPageEffects) => {
        const approvalProfiles = readApprovalProfileCatalogInvalidation(changes);
        if (approvalProfiles) publishApprovalProfiles(approvalProfiles);
        if (changes.some(change => change.kind === 'account'
            && readSessionFollowChangeHintV1(change.hint) !== null)) publishFollow();
        for (const change of changes) {
            if (change.kind === 'account' && isHomeSessionDefaultsChange(change.entityId)
                && (homeDefaultsWake === undefined || change.cursor > homeDefaultsWake)) invalidateHomeDefaults();
            if (change.kind === 'account') {
                invalidateLaunchCatalogs([change.entityId]);
            }
            if (change.kind === 'machine') publishRunAvailability({ kind: 'machine', machineId: change.entityId });
            if (environmentAccessListeners.size > 0) {
                const deployment = readDeploymentAccountChangeV1(change);
                if (deployment && deployment.deploymentId === undefined) page.environmentIds.add(deployment.environmentId);
                if (readAccountIdentitiesChangeV1(change) || change.kind === 'account'
                    && (change.entityId === PROJECT_SOURCES_ACCOUNT_CHANGE_ENTITY_ID_V1
                        || change.entityId === TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1
                        || change.entityId === HOME_GOVERNANCE_ACCOUNT_CHANGE_ENTITY_ID_V1)) {
                    page.resetEnvironmentAccess = true;
                }
            }
            const receiver = readSessionFollowReceiverChangeV1(change);
            if (receiver !== null) publishSource(receiver, true, undefined, undefined, page.recoveringReceivers);
            if (change.kind === 'session') {
                const availabilityChanged = readSessionFollowReceiverAvailabilityChangedV1(change, followCursor);
                const sourceChanged = readSessionFollowSourceChangedV1(change, followCursor);
                // An older server can classify a metadata write as
                // non-source without qualifying receiver availability.
                // Preserve that distinction for bounded own-receiver recovery.
                if (availabilityChanged !== false || sourceChanged) {
                    publishSource(change.entityId, undefined, availabilityChanged, sourceChanged ? undefined : false, page.recoveringReceivers);
                }
                page.sessionIds?.add(change.entityId);
            }
        }
        page.resetInventory ||= inventoryListeners.size > 0 && changes.some(change => change.kind === 'share'
            || change.kind === 'account' && change.entityId === 'teams');
        const quotaRefreshRecordIds = changes.flatMap(change => {
            const recordId = readProviderAccountUsageRefreshRecordIdV1(change);
            return recordId ? [recordId] : [];
        });
        const serviceChanges = changes.flatMap(change => {
            const scope = readConnectedServicesAccountChangeV1(change);
            return scope ? [scope] : [];
        });
        const hasCatalogChange = changes.some(change => change.kind === 'account'
            && parseConnectedAccountCatalogPhysicalKeyV1(change.entityId) !== null);
        const hasConnectedAccountChange = hasCatalogChange || serviceChanges.length > 0;
        const services = !hasCatalogChange && serviceChanges.length > 0 && serviceChanges.every(change => change.scope === 'service')
            ? serviceChanges.flatMap(change => change.scope === 'service' ? [change.ref] : [])
            : undefined;
        if (quotaRefreshRecordIds.length || hasConnectedAccountChange) {
            publishConnectedAccounts({
                ...(quotaRefreshRecordIds.length ? { quotaRefreshRecordIds } : {}),
                ...(!hasConnectedAccountChange ? { quotaRefreshOnly: true } : {}),
                ...(services ? { services } : {}),
            });
        }
    };
    const newFollowPageEffects = (recoveringReceivers: boolean): FollowPageEffects => ({ recoveringReceivers,
        sessionIds: inventoryListeners.size ? new Set<string>() : null, environmentIds: new Set<string>(),
        resetEnvironmentAccess: false, environmentAccessRetired: false, resetInventory: false, inventoryUnavailable: false });
    const publishFollowPageEffects = (page: FollowPageEffects) => {
        if (environmentAccessListeners.size) {
            if (page.environmentAccessRetired) publishEnvironmentAccess({ kind: 'retired' });
            else if (page.resetEnvironmentAccess) publishEnvironmentAccess({ kind: 'reset' });
            else if (page.environmentIds.size) publishEnvironmentAccess({ kind: 'changes', environmentIds: [...page.environmentIds] });
        }
        if (inventoryListeners.size) publishInventory(page.inventoryUnavailable ? { kind: 'unavailable' }
            : { kind: 'changes', sessionIds: page.sessionIds ? [...page.sessionIds] : [], reset: page.resetInventory });
    };
    // Classify the incumbent Account feed before invalidating private rules:
    // ordinary Session updates must not reload the rule corpus per occurrence.
    const syncFollowChanges = (requestedCursor?: number) => {
        if (disposed || !connected || !hasFollowDemand()) return;
        // The wake seq is the durable Account cursor, as in the Machine feed.
        // Unknown/lower cursors retain a full catch-up (including Home restores).
        const cursor = requestedCursor !== undefined && requestedCursor >= followCursor ? requestedCursor : undefined;
        if (followCursorAcknowledged && cursor === followCursor) return;
        followRequestedCursor = !followSyncRequested ? cursor
            : followRequestedCursor !== undefined && cursor !== undefined
                ? Math.max(followRequestedCursor, cursor) : undefined;
        followSyncRequested = true;
        if (followSyncPending) return;
        const captured = lifetime;
        const token = activeToken;
        const current = () => !disposed && connected && lifetime === captured && activeToken === token
            && references.has(token) && hasFollowDemand();
        const work = (async () => {
            while (followSyncRequested && current()) {
                // The in-flight response may have consumed every queued wake.
                // Keep the existing cursor as acknowledgment, not another read/cache.
                if (followCursorAcknowledged && followRequestedCursor !== undefined && followRequestedCursor <= followCursor) {
                    followSyncRequested = false;
                    followRequestedCursor = undefined;
                    break;
                }
                followSyncRequested = false;
                followRequestedCursor = undefined;
                const page = newFollowPageEffects(!followCursorAcknowledged);
                let more = false;
                do {
                    // The last classified cursor still covers delayed wakes while the next page is in flight.
                    const result = await runWithServerHttpBaseUrl(scope.serverBaseUrl, () => fetchChanges({
                        token, after: followCursor, signal: captured.signal,
                    }));
                    if (!current()) return;
                    if (result.status === 'ok') {
                        classifyFollowPage(result.response.changes, page);
                        followCursor = result.response.nextCursor;
                        followCursorAcknowledged = true;
                        more = isChangesPageFull(result.response, DEFAULT_ACCOUNT_CHANGES_PAGE_LIMIT);
                    } else {
                        followCursorAcknowledged = false;
                        invalidateHomeDefaults();
                        invalidateLaunchCatalogs();
                        launchCatalogWake = undefined;
                        // A gap/failed classification cannot preserve a trusted cached rule set.
                        publishFollow(true);
                        publishSource(null);
                        publishApprovalProfiles({});
                        publishConnectedAccounts({ resetQuotaSchedule: true });
                        if (result.status === 'cursor-gone') {
                            page.recoveringReceivers = true;
                            followCursor = result.currentCursor;
                            page.resetInventory = true;
                            page.resetEnvironmentAccess = true;
                        } else {
                            page.inventoryUnavailable = true;
                            page.environmentAccessRetired = true;
                            logger.warn('Requester Follow Account changes unavailable.');
                        }
                        more = false;
                    }
                } while (more && current());
                if (page.recoveringReceivers && current()) await recoverFollowReceivers(token, captured.signal, current);
                if (current()) publishFollowPageEffects(page);
            }
        })().catch(error => {
            if (current()) followCursorAcknowledged = false;
            throw error;
        }).finally(() => {
            if (followSyncPending === work) followSyncPending = null;
            if (followSyncRequested && !disposed && connected && hasFollowDemand()) syncFollowChanges(followRequestedCursor);
        });
        followSyncPending = work;
        // Transport failures are normalized by fetchChanges; keep listener failures observed, too.
        void work.catch(() => { if (current()) {
            publishEnvironmentAccess({ kind: 'retired' });
            logger.warn('Requester Follow invalidation unavailable.');
        } });
    };
    // Stop settles the socket adapter's in-flight connect; never queue retirement
    // behind a connect or HTTP read that may still be waiting on the network.
    const stopConnection = () => {
        if (!stopping) {
            stopping = (supervisor?.stop() ?? Promise.resolve()).finally(() => { stopping = null; });
        }
        return stopping;
    };
    const startConnection = () => {
        const starting = supervisor!.start();
        connectionReady = starting;
        void starting.catch(() => {});
        return starting;
    };
    // The existing socket/managed-connection owners supply reconnection policy;
    // this observer adds no timer, freshness TTL or retry budget.
    const initial = (async () => {
        const { createUserScopedSocketConnection } = await import('@/api/session/sockets');
        if (disposed) return;
        let createdTransport = false;
        const createTransport = () => {
            const token = activeToken;
            const { socket, transport } = createUserScopedSocketConnection({ token, serverUrl: scope.serverBaseUrl,
                authorityCeiling: 'account_automation' });
            createdTransport = true;
            activeTransport = transport;
            const isActive = () => !disposed && activeTransport === transport
                && activeToken === token && references.has(token);
            socket.on('update', (raw: unknown) => {
                if (!isActive() || !connected || !transport.isConnected()) return;
                // The authenticated user channel owns Account routing. Preserve malformed
                // Settings publications for the Settings owner to withdraw admission.
                const body = raw && typeof raw === 'object' && 'body' in raw ? raw.body : null;
                if (body && typeof body === 'object' && 't' in body) {
                    if (body.t === 'account-change') {
                        const parsed = UpdateContainerSchema.safeParse(raw);
                        const wake = parsed.success && parsed.data.body.t === 'account-change' ? parsed.data.body : undefined;
                        if (!wake || (!wake.changeKinds?.length || wake.changeKinds.includes('account'))
                            && (!wake.entityIds?.length || wake.entityIds.some(isHomeSessionDefaultsChange))) {
                            invalidateHomeDefaults();
                            if (parsed.success && parsed.data.seq > followCursor) {
                                homeDefaultsWake = Math.max(homeDefaultsWake ?? 0, parsed.data.seq);
                            }
                        }
                        // An admitted runner may have woken the same feed before this socket delivered its copy.
                        const catalogWakeAlreadyClassified = parsed.success && wake?.entityIds?.length
                            && followCursorAcknowledged && parsed.data.seq <= followCursor;
                        if (!catalogWakeAlreadyClassified && (!wake || (!wake.changeKinds?.length || wake.changeKinds.includes('account'))
                            && (!wake.entityIds?.length || wake.entityIds.some(id => Object.values(launchCatalogKeys).some(key => key === id))))) {
                            invalidateLaunchCatalogs(wake?.entityIds);
                            if (parsed.success && parsed.data.seq > followCursor) {
                                launchCatalogWake = Math.max(launchCatalogWake ?? 0, parsed.data.seq);
                            }
                        }
                        // A wake routed only to kinds no follow reader classifies (for example first-boot
                        // plugin availability claims) carries nothing here; the cursor stays where it is,
                        // and the next relevant wake reads from it. Unrouted wakes stay coarse.
                        // An attached same-process feed owner reads this wake and hands its page over.
                        if (feedOwners === 0 && parsed.success && !isAccountWakeOutsideFollowKinds(parsed.data.body, runAvailabilityListeners.size > 0, hasApprovalProfileDemand())) {
                            syncFollowChanges(Number.isSafeInteger(parsed.data.seq) && parsed.data.seq >= 0
                                ? parsed.data.seq : undefined);
                        }
                    } else if (body.t === 'update-account' && 'id' in body && body.id === scope.accountId && 'settingsV2' in body) {
                        publishSettings({ kind: 'settings', update: UpdateContainerSchema.safeParse(raw).success ? body.settingsV2 : undefined });
                    } else if (body.t === 'account-settings-changed') {
                        publishSettings({ kind: 'hint', version: UpdateContainerSchema.safeParse(raw).success && 'settingsVersion' in body ? body.settingsVersion : undefined });
                    }
                }
                if (currentness.update(raw)) {
                    withdrawn = currentness.peek() === null;
                    lifetime.abort();
                    lifetime = new AbortController();
                    followCursorAcknowledged = false;
                    invalidateHomeDefaults();
                    invalidateLaunchCatalogs();
                    publishEnvironmentAccess({ kind: 'retired' });
                    publishInventory({ kind: 'currentness' });
                    if (inventoryListeners.size) syncFollowChanges();
                }
            });
            socket.on('ephemeral', (raw: unknown) => {
                if (!isActive() || !connected || !transport.isConnected()) return;
                if (runAvailabilityListeners.size && raw && typeof raw === 'object' && 'type' in raw
                    && (raw.type === 'execution-run-updated' || raw.type === 'machine-activity')) {
                    const parsed = EphemeralUpdateSchema.safeParse(raw);
                    if (parsed.success && parsed.data.type === 'execution-run-updated') {
                        const update = parsed.data;
                        if ('sessionId' in update && typeof update.sessionId === 'string' && update.run && typeof update.run === 'object'
                            && 'runId' in update.run && typeof update.run.runId === 'string') {
                            publishRunAvailability({ kind: 'execution_run', sessionId: update.sessionId, runId: update.run.runId });
                        } else if (typeof update.machineId === 'string' && typeof update.runId === 'string') {
                            publishRunAvailability({ kind: 'execution_run', machineId: update.machineId, runId: update.runId });
                        }
                    } else if (parsed.success && parsed.data.type === 'machine-activity'
                        && parsed.data.active && parsed.data.reconnected === true) {
                        publishRunAvailability({ kind: 'machine', machineId: parsed.data.id });
                    }
                }
                if (inventoryListeners.size === 0) return;
                if (!raw || typeof raw !== 'object' || !('type' in raw) || raw.type !== 'activity') return;
                const parsed = EphemeralUpdateSchema.safeParse(raw);
                if (parsed.success && parsed.data.type === 'activity') {
                    const { id, active, activeAt } = parsed.data;
                    publishInventory({ kind: 'activity', id, active, activeAt });
                }
            });
            transport.onConnected(() => { if (isActive()) {
                const reconnected = hasConnected;
                hasConnected = true;
                connected = true; withdrawn = false; invalidate();
                // The user channel does not send an initial witness. A continuing subscriber may
                // have missed a change while disconnected and has no separate reader to catch up.
                currentness.connected({ refresh: reconnected && witnessSubscriptions.size > 0 });
                publishInventory({ kind: 'connected' });
                publishEnvironmentAccess({ kind: 'reset' });
                publishSettings({ kind: 'reconnected' }); publishFollow(true); publishSource(null);
                publishApprovalProfiles({});
                // Initial attachment already has its caller's cold demand.
                if (reconnected) publishRunAvailability({ kind: 'reconnected' });
                publishConnectedAccounts({ resetQuotaSchedule: true }); syncFollowChanges();
            } });
            transport.onDisconnected(() => { if (isActive()) { connected = false; invalidate(); currentness.disconnected(); publishEnvironmentAccess({ kind: 'retired' }); publishInventory({ kind: 'disconnected' }); publishSettings({ kind: 'disconnected' }); publishFollow(true); publishSource(null); } });
            return transport;
        };
        supervisor = createManagedConnectionSupervisor({ ...DEFAULT_MANAGED_CONNECTION_POLICY,
            createTransport,
            probeReadiness: async () => ({ status: 'ready' }), classifyTransportErrorToProbeResult,
            onStateChange: state => { for (const waiter of connectionWaiters) waiter(state); },
            onAuthFailed: ({ probe }) => {
                const status = probe.statusCode;
                if (isAuthenticationStatus(status)) {
                    authenticationRefusal = createAuthenticationHttpStatusError(status, 'Requester sign-in refused');
                }
                connected = false; invalidate(); currentness.disconnected();
                publishEnvironmentAccess({ kind: 'retired' });
                publishInventory({ kind: 'disconnected' });
                publishInventory({ kind: 'unavailable' });
            },
        });
        // A runtime without this transport keeps the incumbent fresh HTTP path.
        // Once a channel exists, connection failure is unknown, never fallback.
        try { await startConnection(); } catch (error) {
            publishEnvironmentAccess({ kind: 'retired' });
            publishInventory({ kind: 'unavailable' });
            if (createdTransport) throw error;
            logger.warn('Account encryption observation transport unavailable; using fresh HTTP reads.');
            unsupported = true;
        }
    })();
    const prepareRead = async (signal?: AbortSignal, options?: WitnessReadOptions) => {
        signal?.throwIfAborted();
        const readerSignal = signal ? AbortSignal.any([signal, retirement.signal]) : retirement.signal;
        await waitForObservation(initial, readerSignal);
        if (disposed) throw new AccountEncryptionCurrentnessUnavailableError();
        if (unsupported) {
            if (options?.requireLiveObservation) throw new AccountEncryptionCurrentnessUnavailableError();
            return readerSignal;
        }
        // A credential may retire while its previous connection is still starting.
        while (connectionReady) {
            const starting = connectionReady;
            await waitForObservation(starting, readerSignal);
            if (connectionReady === starting) break;
        }
        signal?.throwIfAborted();
        if (disposed) throw new AccountEncryptionCurrentnessUnavailableError();
        if (!connected && options?.waitForReconnect) {
            let resolveReconnect!: () => void;
            const reconnected = new Promise<void>(resolve => { resolveReconnect = resolve; });
            let attempted = false;
            const settle = (state: ManagedConnectionState) => {
                if (options?.waitForReconnect === 'one_attempt' && attempted && state.phase === 'offline') resolveReconnect();
                attempted ||= state.phase === 'connecting';
                if (state.phase === 'online' || state.phase === 'auth_failed'
                    || state.reason === 'manual_disconnect' || state.failure) resolveReconnect();
            };
            connectionWaiters.add(settle);
            try {
                settle(supervisor!.getState());
                await waitForObservation(reconnected, readerSignal);
            } finally {
                connectionWaiters.delete(settle);
            }
        }
        if (authenticationRefusal) throw authenticationRefusal;
        if (!connected) throw Object.assign(new AccountEncryptionCurrentnessUnavailableError(), { retryable: true });
        return readerSignal;
    };
    const readFallback = (signal: AbortSignal) => {
        const fallbackSignal = AbortSignal.any([signal, lifetime.signal]);
        return waitForObservation(fetchAccountEncryptionCurrentnessFromServer({ token: activeToken,
            serverBaseUrl: scope.serverBaseUrl, signal: fallbackSignal }), fallbackSignal);
    };
    return {
        scope: { accountId: scope.accountId, serverBaseUrl: normalizeServerHttpBaseUrl(scope.serverBaseUrl) },
        references,
        subscribeWitness(listener) {
            const detach = currentness.subscribeWitness(witness => { listener(witness); });
            witnessSubscriptions.add(detach);
            return () => { if (witnessSubscriptions.delete(detach)) detach(); };
        },
        subscribeAccountSettings(listener) {
            settingsListeners.add(listener);
            if (settingsEvent) listener(settingsEvent);
            return () => { settingsListeners.delete(listener); };
        },
        subscribeApprovalProfiles(listener, isDemanded) {
            const alreadyDemanded = hasFollowDemand();
            approvalProfileListeners.set(listener, isDemanded);
            if (!alreadyDemanded) syncFollowChanges();
            return () => { approvalProfileListeners.delete(listener); };
        },
        subscribeSessionFollowRules(listener) {
            const alreadyDemanded = hasFollowDemand();
            followListeners.add(listener);
            if (!alreadyDemanded) syncFollowChanges();
            return () => { followListeners.delete(listener); };
        },
        subscribeRunFollowAvailability(listener) {
            const alreadyDemanded = hasFollowDemand();
            runAvailabilityListeners.add(listener);
            if (!alreadyDemanded) syncFollowChanges();
            return () => { runAvailabilityListeners.delete(listener); };
        },
        subscribeSessionFollowSources(listener, receiverRecovery) {
            const alreadyDemanded = hasFollowDemand();
            sourceListeners.set(listener, receiverRecovery);
            if (!receiverRecovery) listener(null);
            if (!alreadyDemanded) syncFollowChanges();
            return () => { sourceListeners.delete(listener); };
        },
        hasCurrentConnectedAccountChangesObserver: () => !disposed && connected
            && connectedAccountListeners.size > 0 && followCursorAcknowledged && !followSyncPending,
        subscribeConnectedAccounts(listener) {
            const alreadyDemanded = hasFollowDemand();
            connectedAccountListeners.add(listener);
            if (!alreadyDemanded) syncFollowChanges();
            return () => { connectedAccountListeners.delete(listener); };
        },
        subscribeSessionInventory(listener) {
            inventoryListeners.add(listener);
            listener({ kind: connected ? 'connected' : 'disconnected' });
            // Join an in-flight catch-up, or establish this new demand's cursor baseline.
            syncFollowChanges();
            return () => { inventoryListeners.delete(listener); };
        },
        attachFeedOwner() {
            feedOwners++;
            let attached = true;
            return () => {
                if (!attached) return;
                attached = false;
                feedOwners--;
                // Wakes are this observer's again; read anything the owner had not handed over.
                if (feedOwners === 0) syncFollowChanges();
            };
        },
        consumeOwnedFeedPage(feed) {
            if (disposed || !connected || !hasFollowDemand()) return;
            // Already classified through this cursor (the owner caught up from an older checkpoint).
            if (followCursorAcknowledged && !followSyncPending && feed.nextCursor <= followCursor) return;
            // Only an exact continuation of this cursor can be classified as-is; anything else reads itself.
            if (followSyncPending || !followCursorAcknowledged || feed.after !== followCursor) {
                syncFollowChanges(feed.nextCursor);
                return;
            }
            const page = newFollowPageEffects(false);
            classifyFollowPage(feed.changes, page);
            followCursor = feed.nextCursor;
            publishFollowPageEffects(page);
        },
        subscribeEnvironmentAccess(listener) {
            const alreadyDemanded = hasFollowDemand();
            environmentAccessListeners.add(listener);
            listener({ kind: connected ? 'reset' : 'retired' });
            if (!alreadyDemanded) syncFollowChanges();
            return () => { environmentAccessListeners.delete(listener); };
        },
        async waitForPendingChanges(signal) {
            if (followSyncPending) await waitForObservation(followSyncPending, signal ?? retirement.signal);
        },
        async releaseCredential(token) {
            if (disposed || token !== activeToken || references.has(token)) return;
            const nextToken = references.keys().next().value;
            if (nextToken === undefined) return;
            activeToken = nextToken;
            authenticationRefusal = undefined;
            activeTransport = undefined;
            connected = false;
            invalidate();
            currentness.disconnected();
            publishEnvironmentAccess({ kind: 'retired' });
            publishInventory({ kind: 'disconnected' });
            // Settings holders lose the retired credential's channel like any disconnect.
            publishSettings({ kind: 'disconnected' });
            publishFollow(true);
            publishSource(null);
            // Before the async import completes, its first factory uses the new token.
            if (!supervisor || unsupported) return;
            const stopped = stopConnection();
            // Readers wait for the next sign-in's connection from the first moment of the hand-over.
            const handover = stopped.then(async () => {
                if (disposed || unsupported || activeToken !== nextToken || !references.has(nextToken)) return;
                await startConnection();
            });
            connectionReady = handover;
            void handover.catch(() => {
                if (!disposed && activeToken === nextToken) {
                    logger.warn('Account encryption observation transport restart failed.');
                }
            });
            await stopped;
        },
        isCurrent: expected => !disposed && (unsupported || connected && currentness.isCurrent(expected)),
        peek: currentness.peek,
        isWithdrawn: () => connected && withdrawn,
        authenticationRefusal: () => authenticationRefusal,
        async read(signal, options) {
            const readerSignal = await prepareRead(signal, options);
            return unsupported ? projectAccountEncryptionIdentity(await readFallback(readerSignal))
                : await currentness.read(readerSignal);
        },
        retainLaunchCatalogDemand() {
            const alreadyDemanded = hasFollowDemand();
            launchCatalogReaders++;
            if (!alreadyDemanded) syncFollowChanges();
            return () => { launchCatalogReaders--; };
        },
        captureLaunchCatalogRead(token, catalog) {
            const ready = () => !disposed && token === activeToken && references.has(token) && connected
                && hasFollowDemand() && followCursorAcknowledged && !followSyncPending
                && (launchCatalogWake === undefined || launchCatalogWake <= followCursor);
            if (!ready()) return undefined;
            const revision = launchCatalogRevision[catalog];
            return () => revision === launchCatalogRevision[catalog] && ready();
        },
        async syncLaunchCatalogChanges(token, cursor, signal) {
            signal.throwIfAborted();
            if (disposed || token !== activeToken || !references.has(token) || !connected || !hasFollowDemand()) return;
            // A runner can receive the committed wake first. Reconcile through the existing
            // Account feed before opening a cached catalog. The cursor is only a wake hint.
            if (cursor !== undefined && (!followCursorAcknowledged || cursor > followCursor)) syncFollowChanges(cursor);
            if (followSyncPending) await waitForObservation(followSyncPending, signal);
        },
        async readHomeSessionDefaults(token, homeId, readSigned, signal) {
            const callerSignal = signal ?? retirement.signal;
            callerSignal.throwIfAborted();
            // The signed reader still admits membership on cold or standalone paths.
            // Only reuse a projection on an already demanded, caught-up exact bearer feed.
            if (token !== activeToken || !references.has(token) || !connected || !hasFollowDemand()) {
                return await waitForObservation(readSigned(callerSignal), callerSignal);
            }
            const captured = lifetime;
            const observationSignal = AbortSignal.any([callerSignal, captured.signal]);
            const ready = () => followCursorAcknowledged && !followSyncPending
                && (homeDefaultsWake === undefined || homeDefaultsWake <= followCursor);
            if (ready() && homeDefaults?.homeId === homeId) return homeDefaults.value;
            const revision = homeDefaultsRevision;
            let value: HomeSessionDefaultsProjectionV1;
            try {
                value = await waitForObservation(readSigned(observationSignal), observationSignal);
            } catch (error) {
                if (captured.signal.aborted && !callerSignal.aborted) {
                    throw new AccountEncryptionCurrentnessUnavailableError();
                }
                throw error;
            }
            if (revision !== homeDefaultsRevision) throw new AccountEncryptionCurrentnessUnavailableError();
            if (ready()) homeDefaults = { homeId, value };
            return value;
        },
        async readWitness(signal, options) {
            const readerSignal = await prepareRead(signal, options);
            return unsupported ? await readFallback(readerSignal) : await currentness.readWitness(readerSignal, options);
        },
        async dispose() {
            disposed = true; activeTransport = undefined; connected = false; retirement.abort(); invalidate();
            currentness.dispose();
            publishEnvironmentAccess({ kind: 'retired' });
            publishInventory({ kind: 'disconnected' });
            publishSettings({ kind: 'disconnected' });
            settingsListeners.clear();
            approvalProfileListeners.clear();
            followListeners.clear();
            runAvailabilityListeners.clear();
            sourceListeners.clear();
            connectedAccountListeners.clear();
            inventoryListeners.clear();
            environmentAccessListeners.clear();
            settingsEvent = null;
            await stopConnection();
            await initial;
        },
    };
}

/** Reader cancellation must not cancel a different holder's shared subscription. */
export function waitForObservation<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
    return waitForAccountEncryptionObservation(operation, signal);
}
