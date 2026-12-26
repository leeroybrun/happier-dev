import type { PreparedHomeCertificateEndpoint } from '@/sync/runtime/homeClientCertificates/runtime';
import { readHomeCertificateConnectionFailure, readHomeClientCertificateRefusal } from '@/sync/runtime/homeClientCertificates/types';
import {
    buildRetryLaterProbeResultFromResponse,
    createManagedConnectionSupervisor,
    DEFAULT_MANAGED_CONNECTION_POLICY,
    type ManagedConnectionState,
    type ManagedProbeReportScope,
    type ManagedConnectionSupervisor,
    type ManagedConnectionTransport,
    type ReadinessProbeResult,
    type TransportDisconnectEvent,
} from '@happier-dev/connection-supervisor';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { AppState, Platform } from 'react-native';

import { probeAuthenticatedServerAuthPingEndpoint, type AppliedAuthPingBearer } from '@/sync/api/capabilities/probeAuthenticatedServerAuthPingEndpoint';
import { CredentialRequestRedirectError, fetchWithCredentialRedirectRefusal } from '@happier-dev/cli-common/homeTarget';
import { canonicalizeServerUrl } from '@/sync/domains/server/url/serverUrlCanonical';
import { sanitizeEndpointErrorMessage } from './sanitizeEndpointErrorMessage';
import { ANOTHER_MACHINE_FAILURE, checkPlainHttpHome, readPlainHttpHomeIdentity } from './plainHttpHomeCheck';
import { doesHomeUrlRequireSelectedTransport, resolveSavedHomeRuntimeOrigin } from '@/sync/runtime/nativeLoopbackTunnels/runtimeOrigin';
import { ServerScopedTransportUnavailableError, type HomeCarrier } from '@/sync/runtime/homeCarrier';
import { retireNativeRuntimeFetchConnections } from '@/utils/system/runtimeFetch';
import { createHomeTransportFetch } from '@/sync/http/createHomeTransportFetch';
import { throwIfAborted } from '@/utils/runtime/abortSignals';
import { delayUnlessAborted } from '@/utils/timing/time';

import { createNotAuthenticatedError } from './authErrors';
import { recordFailedHomeReach } from './homeReachFailures';
import { isBrowserOffline, ServerReachabilityOfflineError, ServerReachabilityWaitTimeoutError } from './transientConnectivityErrors';
import { readServerReachabilityBackgroundRetryMs } from './serverReachabilityTuning';
import { isAbortError } from '@/sync/http/abortError';

export { ServerReachabilityOfflineError, ServerReachabilityWaitTimeoutError };

const DEFAULT_SERVER_RESTARTING_RETRY_AFTER_MS = 10_000;

function normalizeServerRestartingRetryAfterMs(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        return DEFAULT_SERVER_RESTARTING_RETRY_AFTER_MS;
    }
    return Math.floor(value);
}

let networkAllowed = true;
const networkAllowedListeners = new Set<(allowed: boolean) => void>();

export function setServerReachabilityNetworkAllowed(next: boolean): void {
    const allowed = next === true;
    if (allowed === networkAllowed) return;
    networkAllowed = allowed;
    networkAllowedListeners.forEach((listener) => listener(allowed));
}

export function isServerReachabilityNetworkAllowed(): boolean {
    return networkAllowed;
}

export function subscribeServerReachabilityNetworkAllowed(listener: (allowed: boolean) => void): () => void {
    networkAllowedListeners.add(listener);
    listener(networkAllowed);
    return () => networkAllowedListeners.delete(listener);
}

function createReadinessTransport(): ManagedConnectionTransport {
    const connectedListeners = new Set<() => void>();
    const disconnectedListeners = new Set<(event: TransportDisconnectEvent) => void>();
    const errorListeners = new Set<(error: unknown) => void>();
    let connected = false;

    return {
        async connect() {
            connected = true;
            connectedListeners.forEach((listener) => listener());
        },
        async disconnect(params?: { intentional?: boolean }) {
            connected = false;
            disconnectedListeners.forEach((listener) =>
                listener({
                    intentional: params?.intentional === true,
                    reason: params?.intentional === true ? 'manual' : 'disconnect',
                }),
            );
        },
        async destroy() {
            connected = false;
            connectedListeners.clear();
            disconnectedListeners.clear();
            errorListeners.clear();
        },
        isConnected() {
            return connected;
        },
        onConnected(listener) {
            connectedListeners.add(listener);
            return () => connectedListeners.delete(listener);
        },
        onDisconnected(listener) {
            disconnectedListeners.add(listener);
            return () => disconnectedListeners.delete(listener);
        },
        onError(listener) {
            errorListeners.add(listener);
            return () => errorListeners.delete(listener);
        },
    };
}

async function probeServerReadiness(params: Readonly<{
    endpoint: string;
    token: string | null;
    homeCarrier?: HomeCarrier | null;
    certificateEndpoint?: PreparedHomeCertificateEndpoint;
    signal?: AbortSignal;
    appliedBearer?: AppliedAuthPingBearer;
}>): Promise<ReadinessProbeResult> {
    const endpoint = params.endpoint.replace(/\/+$/, '');
    const homeCarrier = params.homeCarrier ?? null;
    if (!networkAllowed) {
        return {
            status: 'retry_later',
            retryAfterMs: readServerReachabilityBackgroundRetryMs(),
            errorMessage: 'Network disabled while app is backgrounded',
        };
    }
    // The authenticated ping subsumes the unauthenticated health check: it proves the same reachability and
    // additionally proves the token is accepted, with the same retry_later/server_restarting classification.
    // Running both sequentially cost every cold boot and every resume a second full round trip before the socket
    // transport was even constructed, without producing evidence the ping does not already carry. `/health`
    // remains the probe for the tokenless case, where no authenticated route can be used.
    if (!params.token) {
        try {
            // Public health probes retain the platform's existing redirect behavior.
            const fetchAtIssue = createHomeTransportFetch(homeCarrier, undefined, undefined, { redirectPolicy: 'platform', certificateEndpoint: params.certificateEndpoint });
            const url = `${endpoint}/health`;
            const init = { method: 'GET', headers: { Accept: 'application/json' }, signal: params.signal };
            const healthResponse = params.certificateEndpoint && !homeCarrier
                ? await fetchWithCredentialRedirectRefusal(url, init, fetchAtIssue)
                : await fetchAtIssue(url, init);
            if (healthResponse.status === 400 && new URL(endpoint).protocol === 'https:') {
                return { status: 'server_unreachable', failure: { ...await readHomeClientCertificateRefusal(healthResponse), retryable: false, status: 400 } };
            }
            if (healthResponse.status === 429) {
                return buildRetryLaterProbeResultFromResponse(healthResponse, `Health check returned ${healthResponse.status}`);
            }
            if (healthResponse.status >= 500) {
                return buildRetryLaterProbeResultFromResponse(healthResponse, `Health check returned ${healthResponse.status}`);
            }
            // A protected health route still answered; without credentials it
            // cannot establish credential rejection. Public feature admission
            // separately verifies that this address is a usable Happier Home.
            if (!healthResponse.ok && healthResponse.status !== 401 && healthResponse.status !== 403) {
                return {
                    status: 'server_unreachable',
                    errorMessage: `Health check returned ${healthResponse.status}`,
                };
            }
        } catch (error) {
            const failure = readHomeCertificateConnectionFailure(error);
            return {
                status: 'server_unreachable',
                ...(failure ? { failure }
                    : { errorMessage: error instanceof Error ? error.message : String(error) }),
            };
        }

        return { status: 'ready' };
    }

    return await probeAuthenticatedServerAuthPingEndpoint({
        endpoint,
        token: params.token,
        signal: params.signal,
        ...(params.appliedBearer ? { appliedBearer: params.appliedBearer } : {}),
        ...(homeCarrier ? { homeCarrier } : {}),
        ...(params.certificateEndpoint ? { certificateEndpoint: params.certificateEndpoint } : {}),
    });
}

type ReachabilitySupervisorEntry = {
    scopeKey: string;
    serverUrl: string;
    /** Verified request-only transport origin; canonical serverUrl remains part of the scope key. */
    runtimeOrigin: string | null;
    /** Semantic carrier for a Home with no reachable URL origin (browser Iroh). */
    homeCarrier: HomeCarrier | null;
    certificateEndpoint?: PreparedHomeCertificateEndpoint;
    /** A start supplied an explicit transport (origin or carrier), as the carrier policy selected it. */
    transportSelected: boolean;
    token: string | null;
    readToken?: () => string | null;
    state: ManagedConnectionState;
    supervisor: ManagedConnectionSupervisor;
    subscribers: Set<(state: ManagedConnectionState) => void>;
    invalidateInFlight: Promise<void> | null;
    lastInvalidateAt: number;
    /**
     * Cancels this Home's unanswered readiness probes. Probes have no deadline (a slow
     * Home stays pending until it answers); a recovery signal replaces them instead.
     */
    probeLifetime: AbortController;
    ownerCount: number;
    pendingStartCount: number;
    stopInFlight: Promise<void> | null;
    recordedFailuresForOfflineEpisode: Set<string>;
};

/** Failure evidence and the dial it causes within this window are one event. */
const TRANSPORT_FAILURE_COALESCE_MS = 250;

const entriesByScopeKey = new Map<string, ReachabilitySupervisorEntry>();

type NativeNetworkPath = {
    addListener(event: 'defaultPathChanged', listener: () => void): { remove(): void };
};

let removeNetworkRecoveryListener: (() => void) | undefined;

const VITEST_RUNTIME_CLEANUPS_KEY = Symbol.for('happier.vitest.runtimeCleanups');

type RuntimeCleanupRegistryForTests = Map<string, () => Promise<void> | void>;

function registerRuntimeCleanupForTests(id: string, cleanup: () => Promise<void> | void): void {
    const globalWithRegistry = globalThis as unknown as {
        [key: symbol]: RuntimeCleanupRegistryForTests | undefined;
    };
    globalWithRegistry[VITEST_RUNTIME_CLEANUPS_KEY]?.set(id, cleanup);
}

function ensureNetworkRecoveryListenerInstalled(): void {
    if (removeNetworkRecoveryListener) return;
    if (Platform.OS === 'android' || Platform.OS === 'ios') {
        const path = requireOptionalNativeModule<NativeNetworkPath>('HappierNetworkPath');
        const subscription = path?.addListener('defaultPathChanged', () => {
            if (!networkAllowed || AppState.currentState !== 'active') return;
            retireNativeRuntimeFetchConnections();
            void invalidateAllServerReachabilitySupervisors();
        });
        if (subscription) removeNetworkRecoveryListener = () => subscription.remove();
        return;
    }
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const target = window;
    const online = () => { void invalidateAllServerReachabilitySupervisors(); };
    target.addEventListener('online', online);
    removeNetworkRecoveryListener = () => target.removeEventListener?.('online', online);
}

function resolveReachabilityScope(serverUrlRaw: string, token: string | null, certificate?: PreparedHomeCertificateEndpoint): Readonly<{
    serverUrl: string;
    scopeKey: string;
}> {
    const serverUrl = canonicalizeServerUrl(String(serverUrlRaw ?? ''));
    if (!serverUrl) {
        throw new Error('Missing server URL');
    }
    return {
        serverUrl,
        scopeKey: JSON.stringify(certificate
            ? [serverUrl, token, certificate.origin, certificate.bindingId, certificate.endpoint.leaseId]
            : [serverUrl, token]),
    };
}

function getOrCreateEntry(serverUrlRaw: string, token: string | null = null, certificate?: PreparedHomeCertificateEndpoint): ReachabilitySupervisorEntry {
    const { serverUrl, scopeKey } = resolveReachabilityScope(serverUrlRaw, token, certificate);
    ensureNetworkRecoveryListenerInstalled();
    const existing = entriesByScopeKey.get(scopeKey);
    if (existing) return existing;

    const subscribers = new Set<(state: ManagedConnectionState) => void>();
    const entry: ReachabilitySupervisorEntry = {
        scopeKey,
        serverUrl,
        runtimeOrigin: null,
        homeCarrier: null,
        certificateEndpoint: certificate,
        transportSelected: false,
        token,
        state: {
            phase: 'idle',
            reason: null,
            attempt: 0,
            nextRetryAt: null,
            lastConnectedAt: null,
            lastDisconnectedAt: null,
            lastErrorMessage: null,
        },
        supervisor: createManagedConnectionSupervisor({
        ...DEFAULT_MANAGED_CONNECTION_POLICY,
        probeBeforeInitialConnect: true,
        createTransport: createReadinessTransport,
        probeReadiness: async () => probeCurrentReachabilityEntry(entry),
        onStateChange: (state) => {
            entry.state = state;
            // Caller retries and supervisor restarts do not end a Home outage.
            if (state.phase === 'online') entry.recordedFailuresForOfflineEpisode.clear();
            subscribers.forEach((listener) => listener(state));
        },
        }),
        subscribers,
        invalidateInFlight: null,
        lastInvalidateAt: Number.NEGATIVE_INFINITY,
        probeLifetime: new AbortController(),
        ownerCount: 0,
        pendingStartCount: 0,
        stopInFlight: null,
        recordedFailuresForOfflineEpisode: new Set(),
    };

    entriesByScopeKey.set(scopeKey, entry);
    return entry;
}

/**
 * The Account bearer goes only to an address the carrier policy selected. A token-bearing
 * entry for a descriptor-backed Home (focused or not) that no start has given a transport
 * would probe the canonical URL, so it stays unstarted; the start that supplies the selected
 * transport (the active Home's publication, a scoped-transport lease) runs the probe.
 */
function awaitsSelectedTransport(entry: ReachabilitySupervisorEntry): boolean {
    return !!entry.token && !entry.transportSelected && doesHomeUrlRequireSelectedTransport(entry.serverUrl);
}

async function startEntrySupervisor(entry: ReachabilitySupervisorEntry): Promise<void> {
    if (awaitsSelectedTransport(entry)) return;
    await entry.supervisor.start();
}

function entryHasConsumers(entry: ReachabilitySupervisorEntry): boolean {
    return entry.ownerCount > 0 || entry.pendingStartCount > 0 || entry.subscribers.size > 0;
}

async function stopEntryIfUnused(entry: ReachabilitySupervisorEntry): Promise<void> {
    if (entry.stopInFlight) {
        await entry.stopInFlight;
        return;
    }
    if (entryHasConsumers(entry)) return;

    const stop = (async () => {
        const retiredProbe = replaceProbeLifetime(entry);
        const stopped = entry.supervisor.stop();
        // Retire this entry's shared probe after invalidating the supervisor's verdict.
        retiredProbe.abort();
        await stopped;
        if (entriesByScopeKey.get(entry.scopeKey) !== entry) return;
        if (entryHasConsumers(entry)) {
            await startEntrySupervisor(entry);
            return;
        }
        entriesByScopeKey.delete(entry.scopeKey);
    })();
    entry.stopInFlight = stop;
    try {
        await stop;
    } finally {
        if (entry.stopInFlight === stop) {
            entry.stopInFlight = null;
        }
    }
}

function findEntryForRead(
    serverUrlRaw: string, token?: string | null, certificateEndpoint?: PreparedHomeCertificateEndpoint,
): ReachabilitySupervisorEntry | null {
    const serverUrl = canonicalizeServerUrl(String(serverUrlRaw ?? ''));
    if (!serverUrl) return null;
    if (token !== undefined) {
        return entriesByScopeKey.get(resolveReachabilityScope(serverUrl, token, certificateEndpoint).scopeKey) ?? null;
    }
    const matches = Array.from(entriesByScopeKey.values()).filter((entry) => entry.serverUrl === serverUrl && !entry.certificateEndpoint);
    return matches.length === 1 ? matches[0]! : null;
}

function waitForState(params: Readonly<{
    entry: ReachabilitySupervisorEntry;
    startup: Promise<void>;
    predicate: (state: ManagedConnectionState) => boolean;
    signal?: AbortSignal;
    timeoutMs?: number;
    onState?: (state: ManagedConnectionState) => void;
    stopOnOffline?: boolean;
}>): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        let started = false;
        let settled = false;
        const createAbortError = (): Error => {
            try {
                // DOMException exists in modern JS runtimes and provides a standard AbortError shape.
                // eslint-disable-next-line no-undef
                return new DOMException('Aborted', 'AbortError') as unknown as Error;
            } catch {
                const error = new Error('Aborted');
                (error as unknown as { name: string }).name = 'AbortError';
                return error;
            }
        };

        const timeout = typeof params.timeoutMs === 'number' && Number.isFinite(params.timeoutMs) && params.timeoutMs > 0 ? setTimeout(() => {
            cleanup();
            reject(new ServerReachabilityWaitTimeoutError());
        }, params.timeoutMs) : null;

        const onAbort = () => {
            cleanup();
            reject(createAbortError());
        };

        const observe = (state: ManagedConnectionState) => {
            if (settled) return;
            params.onState?.(state);
            // A previously online transport cannot admit a request while its
            // replacement is still starting. Cancellation stays independent
            // of that shared startup, including a pending initial probe.
            if (!started) return;
            if (state.failure) {
                const error = state.failure.code === 'credential_request_redirect_refused'
                    ? new CredentialRequestRedirectError(state.failure.status ?? 0)
                    : Object.assign(new Error(state.lastErrorMessage ?? 'Server request refused'), state.failure);
                cleanup();
                reject(error);
                return;
            }
            if (params.stopOnOffline && state.phase === 'offline') {
                cleanup();
                reject(new ServerReachabilityOfflineError(state.lastErrorMessage ?? 'Server unreachable'));
                return;
            }
            if (!params.predicate(state)) return;
            cleanup();
            resolve();
        };
        const unsubscribe = subscribeServerReachabilityState(params.entry.serverUrl, observe, params.entry.token, params.entry.certificateEndpoint);

        const cleanup = () => {
            settled = true;
            if (timeout !== null) clearTimeout(timeout);
            unsubscribe();
            params.signal?.removeEventListener('abort', onAbort);
        };

        void params.startup.then(() => {
            started = true;
            observe(params.entry.state);
        }, (error: unknown) => {
            cleanup();
            reject(error);
        });
        if (params.signal) {
            if (params.signal.aborted) {
                onAbort();
                return;
            }
            params.signal.addEventListener('abort', onAbort, { once: true });
        }
    });
}

async function waitForNetworkAllowed(params: Readonly<{ signal?: AbortSignal; timeoutMs?: number }>): Promise<void> {
    throwIfAborted(params.signal);
    if (networkAllowed) return;

    await new Promise<void>((resolve, reject) => {
        const createAbortError = (): Error => {
            try {
                // eslint-disable-next-line no-undef
                return new DOMException('Aborted', 'AbortError') as unknown as Error;
            } catch {
                const error = new Error('Aborted');
                (error as unknown as { name: string }).name = 'AbortError';
                return error;
            }
        };

        const timeout = typeof params.timeoutMs === 'number' && Number.isFinite(params.timeoutMs) && params.timeoutMs > 0 ? setTimeout(() => {
            cleanup();
            reject(new ServerReachabilityWaitTimeoutError());
        }, params.timeoutMs) : null;

        const onAbort = () => {
            cleanup();
            reject(createAbortError());
        };

        const unsubscribe = subscribeServerReachabilityNetworkAllowed((allowed) => {
            if (!allowed) return;
            cleanup();
            resolve();
        });

        const cleanup = () => {
            if (timeout !== null) clearTimeout(timeout);
            unsubscribe();
            params.signal?.removeEventListener('abort', onAbort);
        };

        if (params.signal) {
            if (params.signal.aborted) {
                cleanup();
                reject(createAbortError());
                return;
            }
            params.signal.addEventListener('abort', onAbort, { once: true });
        }
    });
}

export function subscribeServerReachabilityState(
    serverUrl: string,
    listener: (state: ManagedConnectionState) => void,
    token: string | null = null,
    certificateEndpoint?: PreparedHomeCertificateEndpoint,
): () => void {
    const entry = getOrCreateEntry(serverUrl, token, certificateEndpoint);
    entry.subscribers.add(listener);
    try {
        listener(entry.state);
    } catch (error) {
        // A failed initial publication never hands its caller an unsubscribe
        // handle, so it must not retain ownership of this shared supervisor.
        entry.subscribers.delete(listener);
        throw error;
    }
    return () => entry.subscribers.delete(listener);
}

export function peekServerReachabilityToken(serverUrl: string, token?: string | null): string | null | undefined {
    const entry = findEntryForRead(serverUrl, token);
    return entry ? entry.token : undefined;
}

export function peekServerReachabilityState(serverUrl: string, token?: string | null, certificateEndpoint?: PreparedHomeCertificateEndpoint): ManagedConnectionState | null {
    return findEntryForRead(serverUrl, token, certificateEndpoint)?.state ?? null;
}

export async function waitForServerReachable(params: Readonly<{
    serverUrl: string;
    token: string | null;
    homeIdentityId?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    acceptAuthFailed?: boolean;
    stopOnOffline?: boolean;
    /** An interrupted read needs a fresh verdict even if other Home traffic is still online. */
    recheckAfterFailure?: true;
    /** Verified transport origin; admission remains keyed by the stable Home and bearer. */
    runtimeOrigin?: string;
    /** Semantic carrier for Homes whose canonical URL has no reachable ingress. */
    homeCarrier?: HomeCarrier | null;
    certificateEndpoint?: PreparedHomeCertificateEndpoint;
}>): Promise<void> {
    await waitForNetworkAllowed({ signal: params.signal, timeoutMs: params.timeoutMs });
    const entry = getOrCreateEntry(params.serverUrl, params.token, params.certificateEndpoint);
    const recheck = params.recheckAfterFailure && entry.state.phase === 'online'
        ? invalidateEntrySupervisor(entry, { requireFreshProbe: true }) : undefined;
    // Admission consumes the same transport selection/start operation as socket
    // owners and leases. Omitted hints preserve selection; explicit direct hints
    // re-probe instead of borrowing a verdict for the previous transport.
    const startupLifetime = new AbortController();
    const startup = startServerReachabilitySupervisor({ ...params, signal: startupLifetime.signal });
    const homeIdentityId = params.homeIdentityId?.trim() || null;
    const waiting = waitForState({
        entry,
        startup: recheck ? Promise.all([startup, recheck]).then(() => {}) : startup,
        signal: params.signal,
        timeoutMs: params.timeoutMs,
        stopOnOffline: params.stopOnOffline,
        predicate: (state) => state.phase === 'online' || (params.acceptAuthFailed === true && state.phase === 'auth_failed'),
        onState: (state) => {
            // Foreground reach diagnostics follow an actual canonical outage,
            // never the duration of a caller's wait or intentional shutdown.
            if (!homeIdentityId || params.signal?.aborted || !networkAllowed
                || isBrowserOffline()
                || state.phase !== 'offline'
                || entry.recordedFailuresForOfflineEpisode.has(homeIdentityId)) return;
            entry.recordedFailuresForOfflineEpisode.add(homeIdentityId);
            try {
                recordFailedHomeReach(homeIdentityId, Date.now());
            } catch (storageError) {
                console.warn('[serverReachability] Failed to persist a Home reach failure', storageError);
            }
        },
    });
    try {
        await waiting;
    } finally {
        // The wait's existing deadline/cancellation owns this startup demand.
        // A timed-out observer must not keep an unanswered probe alive forever.
        startupLifetime.abort();
        await startup.catch(() => {});
    }
}

function resolveReachabilityEndpoint(serverUrl: string, runtimeOrigin: string | null): string {
    return runtimeOrigin ?? resolveSavedHomeRuntimeOrigin(serverUrl) ?? serverUrl;
}

function readEntryAddress(entry: ReachabilitySupervisorEntry): Readonly<{ serverUrl: string; runtimeOrigin: string }> {
    return {
        serverUrl: entry.serverUrl,
        runtimeOrigin: resolveReachabilityEndpoint(entry.serverUrl, entry.runtimeOrigin),
    };
}

/** Whether this entry's verdict is about the plain address a signed connection goes to. */
function entryAnswersFor(entry: ReachabilitySupervisorEntry, address: Readonly<{ serverUrl: string; runtimeOrigin?: string | null }>): boolean {
    return !entry.homeCarrier && canonicalizeServerUrl(readEntryAddress(entry).runtimeOrigin) === canonicalizeServerUrl(address.runtimeOrigin || address.serverUrl);
}

function createHomeCheckRefusal(answer: 'another_machine' | 'unreachable'): Error {
    return answer === 'another_machine'
        ? Object.assign(new Error('Another machine answers at this Home address'), ANOTHER_MACHINE_FAILURE)
        : new ServerScopedTransportUnavailableError();
}

/**
 * A new socket to a plain-HTTP Home is a new connection: its readiness, including who answers there, is
 * read again before the dial carries the sign-in. Requests wait for the same recheck.
 */
export async function recheckPlainHttpHomeForDial(params: Readonly<{
    serverUrl: string; runtimeOrigin?: string | null; token: string;
}>): Promise<void> {
    if (!readPlainHttpHomeIdentity(params)) return;
    const entry = findEntryForRead(params.serverUrl, params.token);
    // Sockets of one Home share an entry, which holds the address chosen last. A socket opened at an earlier
    // address dials that one again, so the machine there is the one to ask.
    if (!entry || !entryAnswersFor(entry, params)) {
        const answer = await checkPlainHttpHome(params);
        if (answer !== 'same_home') throw createHomeCheckRefusal(answer);
        return;
    }
    // Joins a check that is running, never one that has finished: a dropped socket dials again at once, and
    // an answer from before the drop says nothing about who has the address now.
    await invalidateEntrySupervisor(entry, { supersede: entry.state.phase === 'online' && !entry.invalidateInFlight });
    // This check may have been cancelled by a newer one, which is then the one that answers.
    await waitForRunningCheck(entry);
    if (entry.state.phase !== 'online') {
        throw createHomeCheckRefusal(entry.state.failure?.code === ANOTHER_MACHINE_FAILURE.code ? 'another_machine' : 'unreachable');
    }
}

/**
 * For a signed request that does not wait for readiness. While a watched connection to this Home is unbroken it
 * adds nothing. Without one (lost, being rechecked, or not opened: right after a page load, or a Home that is not
 * in focus) the machine is asked who it is before the sign-in leaves.
 */
export async function holdSignInWhileHomeReconnects(params: Readonly<{
    serverUrl: string; runtimeOrigin: string; signal?: AbortSignal;
}>): Promise<void> {
    if (!readPlainHttpHomeIdentity(params)) return;
    const serverUrl = canonicalizeServerUrl(params.serverUrl);
    for (const entry of entriesByScopeKey.values()) {
        if (entry.token !== null && entry.serverUrl === serverUrl && entry.state.phase === 'online'
            && !entry.invalidateInFlight && entryAnswersFor(entry, params)) return;
    }
    await assertSameHomeAnswers(params);
}

/**
 * Throws the typed refusal unless the saved Home answers at this address. Every request path asks this before
 * it acts on a 401: a refusal from another machine is not this Home's, so it must not renew, retire or delete
 * the sign-in, or read as "sign in again".
 */
export async function assertSameHomeAnswers(params: Readonly<{
    serverUrl: string; runtimeOrigin: string; serverIdentityId?: string; signal?: AbortSignal;
}>): Promise<void> {
    const answer = await checkPlainHttpHome(params);
    if (answer === 'same_home') return;
    // Readiness still says online: recheck now, so later requests do not follow this one. A Home already
    // known to be away keeps its own retry.
    const serverUrl = canonicalizeServerUrl(params.serverUrl);
    for (const entry of entriesByScopeKey.values()) {
        if (entry.token !== null && entry.serverUrl === serverUrl && entry.state.phase === 'online') void invalidateEntrySupervisor(entry, { supersede: !entry.invalidateInFlight }).catch(() => {});
    }
    throw createHomeCheckRefusal(answer);
}

async function probeReachabilityEntry(entry: ReachabilitySupervisorEntry, token: string | null, readToken: ReachabilitySupervisorEntry['readToken']) {
    if (readToken && !token) {
        const probe = { status: 'auth_failed', statusCode: 401, errorMessage: 'Account sign-in withdrawn' } as const;
        return { probe, bearer: token };
    }
    // Every probe starts or restarts a connection. The machine at a plain-HTTP address can have changed
    // since the last one, so it is asked who it is before the bearer goes there.
    if (token && !entry.homeCarrier && networkAllowed) {
        const answer = await checkPlainHttpHome({
            ...readEntryAddress(entry), signal: entry.probeLifetime.signal,
        });
        if (answer !== 'same_home') {
            const probe: ReadinessProbeResult = answer === 'another_machine'
                ? { status: 'server_unreachable', errorMessage: 'Another machine answers at this Home address', failure: ANOTHER_MACHINE_FAILURE }
                : { status: 'server_unreachable', errorMessage: 'Server unreachable' };
            return { probe, bearer: token };
        }
    }
    let bearer = token;
    const probe = await probeServerReadiness({
        endpoint: resolveReachabilityEndpoint(entry.serverUrl, entry.runtimeOrigin),
        token,
        homeCarrier: entry.homeCarrier,
        certificateEndpoint: entry.certificateEndpoint,
        signal: entry.probeLifetime.signal,
        ...(readToken ? { appliedBearer: { readToken, onProbedBearer: sent => { bearer = sent; } } } : {}),
    });
    // A platform's network error can quote the whole address or a header; people and logs read this message.
    return { probe: probe.status !== 'ready' && probe.errorMessage
        ? { ...probe, errorMessage: sanitizeEndpointErrorMessage(probe.errorMessage) ?? undefined } : probe, bearer };
}

async function probeCurrentReachabilityEntry(entry: ReachabilitySupervisorEntry): Promise<ReadinessProbeResult> {
    const lifetime = entry.probeLifetime;
    const readToken = entry.readToken;
    let { probe, bearer } = await probeReachabilityEntry(entry, readToken ? readToken() : entry.token, readToken);
    // Initial/retry admission still needs a verdict if the refused bearer was replaced
    // while its ping was on the wire. A healthy renewal creates no probe demand.
    while (probe.status === 'auth_failed' && !lifetime.signal.aborted && entry.readToken) {
        const readCurrentBearer = entry.readToken;
        const current = readCurrentBearer();
        if (!current || current === bearer) break;
        ({ probe, bearer } = await probeReachabilityEntry(entry, current, readCurrentBearer));
    }
    return probe;
}

async function recheckOnlineEntry(entry: ReachabilitySupervisorEntry): Promise<void> {
    // Readiness belongs to the Home, not to one caller's byte transport. Prove a
    // newly selected route before publishing an outage to every socket owner.
    const scope = entry.supervisor.captureProbeReportScope?.();
    if (!scope) return;
    const { homeCarrier, readToken, probeLifetime } = entry;
    const endpoint = resolveReachabilityEndpoint(entry.serverUrl, entry.runtimeOrigin);
    const { probe, bearer } = await probeReachabilityEntry(entry, readToken ? readToken() : entry.token, readToken);
    // A cancelled recheck is no evidence about the Home; its replacement answers.
    if (probeLifetime.signal.aborted || !networkAllowed || entry.supervisor.captureProbeReportScope?.().generation !== scope.generation
        || resolveReachabilityEndpoint(entry.serverUrl, entry.runtimeOrigin) !== endpoint || entry.readToken !== readToken
        || (readToken ? readToken() : entry.token) !== bearer
        || (entry.homeCarrier?.endpointId ?? null) !== (homeCarrier?.endpointId ?? null)) return;
    if (probe.status !== 'ready') {
        entry.supervisor.reportProbeResult?.(probe, scope);
        // Reporting awaits the old transport's cleanup inside the supervisor.
        // Admission must observe its failure state, not the previous online one.
        await waitForState({ entry, startup: Promise.resolve(), predicate: state => state.phase !== 'online' });
    } else {
        // Socket owners reconcile their own selected transport. An unchanged,
        // healthy socket keeps its connection and the supervisor's real backoff.
        entry.subscribers.forEach((listener) => listener(entry.state));
    }
}

function replaceProbeLifetime(entry: ReachabilitySupervisorEntry): AbortController {
    const superseded = entry.probeLifetime;
    entry.probeLifetime = new AbortController();
    return superseded;
}

/**
 * Replace this Home's unanswered probes. Stop first, so the supervisor ignores
 * its cancelled probe instead of reading it as an outage; a healthy online
 * entry only loses its pending recheck, never its socket.
 */
async function supersedeUnansweredProbes(entry: ReachabilitySupervisorEntry, previous: Promise<void> | null): Promise<boolean> {
    const superseded = replaceProbeLifetime(entry);
    const current = entry.probeLifetime;
    if (entry.state.phase === 'connecting' || entry.state.phase === 'offline') await entry.supervisor.stop();
    superseded.abort();
    if (previous) await previous.catch(() => {});
    // A later signal replaced this one meanwhile; its own check is the one that answers.
    return entry.probeLifetime === current;
}

/** A cancelled check and its replacement are one running check: wait until none is left. */
async function waitForRunningCheck(entry: ReachabilitySupervisorEntry): Promise<void> {
    while (entry.invalidateInFlight) await entry.invalidateInFlight.catch(() => {});
}

export async function invalidateServerReachabilitySupervisor(params: Readonly<{
    serverUrl: string;
    token: string | null;
    certificateEndpoint?: PreparedHomeCertificateEndpoint;
    /**
     * A recovery signal (Retry, app foreground, network back) replaces an outstanding
     * probe; failure evidence joins it. Without this, a probe the Home never
     * answered holds every later Retry.
     */
    supersede?: boolean;
}>): Promise<void> {
    const entry = getOrCreateEntry(params.serverUrl, params.token, params.certificateEndpoint);
    const tokenChanged = entry.token !== params.token;
    entry.token = params.token;
    await invalidateEntrySupervisor(entry, { supersede: params.supersede, tokenChanged });
}

async function invalidateEntrySupervisor(entry: ReachabilitySupervisorEntry, options: Readonly<{
    supersede?: boolean;
    tokenChanged?: boolean;
    requireFreshProbe?: boolean;
}> = {}): Promise<void> {
    if (!networkAllowed) {
        return;
    }

    const { supersede, tokenChanged, requireFreshProbe } = options;
    const remainingCoalesceMs = supersede ? 0 : TRANSPORT_FAILURE_COALESCE_MS - (Date.now() - entry.lastInvalidateAt);
    // Only an outstanding probe is replaced. A healthy online entry keeps the
    // join/coalescing below, so a recovery signal never becomes a probe loop.
    const replacesProbe = supersede && (entry.invalidateInFlight !== null || entry.state.phase !== 'online');
    if (!replacesProbe) {
        if (entry.invalidateInFlight) {
            await waitForRunningCheck(entry);
            return;
        }
        // Coalesce simultaneous transport-failure revalidation, never an explicit recovery signal.
        if (remainingCoalesceMs > 0 && !requireFreshProbe) {
            return;
        }
    }

    const previous = entry.invalidateInFlight;
    const run = (async () => {
        if (replacesProbe && !await supersedeUnansweredProbes(entry, previous)) return;
        if (remainingCoalesceMs > 0) await delayUnlessAborted(remainingCoalesceMs, entry.probeLifetime.signal);
        entry.lastInvalidateAt = Date.now();
        if (entry.state.phase === 'online') {
            // A request to recheck reachability is not an outage verdict. Stopping
            // the synthetic supervisor here disconnects healthy request sockets
            // before the probe can answer, including leased RPCs on foreground return.
            await recheckOnlineEntry(entry);
            return;
        }
        if (entry.state.phase === 'connecting' || entry.state.phase === 'offline') {
            // Explicit invalidation is used after out-of-band evidence such as a Socket.IO transport drop.
            // Force a fresh probe even if the synthetic reachability transport still thinks it is online.
            await entry.supervisor.stop();
            await startEntrySupervisor(entry);
            return;
        }
        if (entry.state.phase === 'idle' || entry.state.phase === 'shutting_down') {
            await startEntrySupervisor(entry);
            return;
        }
        if (entry.state.phase === 'auth_failed' && (tokenChanged || (supersede && entry.readToken))) {
            await entry.supervisor.stop();
            await startEntrySupervisor(entry);
            return;
        }
    })();

    entry.invalidateInFlight = run;
    try {
        await run;
    } finally {
        if (entry.invalidateInFlight === run) {
            entry.invalidateInFlight = null;
        }
    }
}

/**
 * The App returned with its socket kept and ignored network changes while away. Plain-HTTP Homes are asked
 * again; requests that resume now wait for that answer. Other Homes keep their verdict and cost nothing.
 */
export async function recheckPlainHttpHomesOnReturn(): Promise<void> {
    await Promise.allSettled(Array.from(entriesByScopeKey.values())
        .filter((entry) => entry.token !== null && !entry.homeCarrier && readPlainHttpHomeIdentity(readEntryAddress(entry)) !== null)
        .map((entry) => invalidateEntrySupervisor(entry, { supersede: true })));
}

/** Recovery signals replace unanswered probes. */
export async function invalidateAllServerReachabilitySupervisors(): Promise<void> {
    await Promise.allSettled(Array.from(entriesByScopeKey.values()).map((entry) =>
        invalidateEntrySupervisor(entry, { supersede: true }),
    ));
}

export function reportServerUnreachable(
    serverUrl: string, error: unknown, token?: string | null, certificateEndpoint?: PreparedHomeCertificateEndpoint,
): void {
    // A caller's deadline or cancellation is not evidence about the Home.
    if (error instanceof CredentialRequestRedirectError || error instanceof ServerReachabilityWaitTimeoutError || isAbortError(error)) return;
    const entry = findEntryForRead(serverUrl, token, certificateEndpoint);
    if (!entry) return;
    if (entry.state.phase !== 'online' && entry.state.phase !== 'connecting') {
        return;
    }
    // One operation/socket failing does not prove that this Home is offline. In
    // particular, a secondary socket must not tear down a healthy primary socket
    // by publishing an unverified offline verdict. The canonical readiness probe
    // owns that verdict, including credential refusal and restart classification.
    void invalidateEntrySupervisor(entry).catch(() => {});
}

export function reportServerRestarting(serverUrl: string, retryAfterMs?: number, token?: string | null): void {
    const entry = findEntryForRead(serverUrl, token);
    if (!entry) return;
    if (typeof entry.supervisor.reportProbeResult !== 'function') return;
    const scope = entry.supervisor.captureProbeReportScope?.();
    if (!scope) return;
    entry.supervisor.reportProbeResult({
        status: 'retry_later',
        retryAfterMs: normalizeServerRestartingRetryAfterMs(retryAfterMs),
        reason: 'server_restarting',
        errorMessage: 'Server restart in progress',
    }, scope);
}

/** Forwards operation evidence using the scope captured before its request was issued. */
export function reportServerReachabilityProbeResult(
    serverUrl: string,
    probe: Exclude<ReadinessProbeResult, Readonly<{ status: 'ready' }>>,
    scope?: ManagedProbeReportScope,
    token?: string | null,
    certificateEndpoint?: PreparedHomeCertificateEndpoint,
): void {
    const entry = findEntryForRead(serverUrl, token, certificateEndpoint);
    if (!entry || !scope) return;
    if (probe.status === 'server_unreachable') {
        // An operation's network failure is evidence to recheck this Home,
        // just like a socket failure, not a verdict about every HTTP route.
        // Keep the captured-operation fence before using the shared probe.
        if (entry.supervisor.captureProbeReportScope?.().generation !== scope.generation) return;
        reportServerUnreachable(entry.serverUrl, new Error(probe.errorMessage ?? 'Network request failed'), entry.token, certificateEndpoint);
        return;
    }
    entry.supervisor.reportProbeResult?.(probe, scope);
}

export function reportServerAuthFailed(
    serverUrl: string,
    statusCode: 401 | 403,
    scope?: ManagedProbeReportScope,
    token?: string | null,
): void {
    const entry = findEntryForRead(serverUrl, token);
    if (!entry) return;
    if (typeof entry.supervisor.reportProbeResult !== 'function') return;
    const resolvedScope = scope ?? entry.supervisor.captureProbeReportScope?.();
    if (!resolvedScope) return;
    entry.supervisor.reportProbeResult({
        status: 'auth_failed',
        statusCode,
        errorMessage: `HTTP ${statusCode}`,
    }, resolvedScope);
}

export function peekServerReachabilityScope(
    serverUrl: string, token?: string | null, certificateEndpoint?: PreparedHomeCertificateEndpoint,
): ManagedProbeReportScope | null {
    const entry = findEntryForRead(serverUrl, token, certificateEndpoint);
    const captureProbeReportScope = entry?.supervisor.captureProbeReportScope;
    return typeof captureProbeReportScope === 'function' ? captureProbeReportScope() : null;
}

export function assertServerReachabilityAuthenticated(serverUrl: string, token?: string | null): void {
    if (peekServerReachabilityState(serverUrl, token)?.phase === 'auth_failed') {
        throw createNotAuthenticatedError();
    }
}

export async function stopServerReachabilitySupervisors(): Promise<void> {
    await Promise.allSettled(Array.from(entriesByScopeKey.values()).map((entry) => entry.supervisor.stop()));
}

export async function startServerReachabilitySupervisor(params: Readonly<{
    serverUrl: string;
    token: string | null;
    /** Reads the current bearer of the sign-in that owns this readiness scope. */
    readToken?: () => string | null;
    /** Verified transport-only origin; ownership/subscriptions remain keyed by serverUrl. */
    runtimeOrigin?: string;
    /** Semantic carrier for a Home with no reachable URL origin (browser Iroh). */
    homeCarrier?: HomeCarrier | null;
    certificateEndpoint?: PreparedHomeCertificateEndpoint;
    signal?: AbortSignal;
}>): Promise<void> {
    throwIfAborted(params.signal);
    const entry = getOrCreateEntry(params.serverUrl, params.token, params.certificateEndpoint);
    entry.pendingStartCount += 1;
    const startup = (async () => {
        // Publish a replacement before an already-prepared probe can issue.
        if (entry.stopInFlight) await entry.stopInFlight;
        // An online plain-HTTP Home that is being rechecked admits no signed request until it has answered.
        if (entry.token && entry.invalidateInFlight && readPlainHttpHomeIdentity(readEntryAddress(entry))) {
            await waitForRunningCheck(entry);
        }
        throwIfAborted(params.signal);
        const tokenChanged = entry.token !== params.token;
        const runtimeOriginRaw = String(params.runtimeOrigin ?? '').trim();
        const canonicalRuntimeOrigin = runtimeOriginRaw ? canonicalizeServerUrl(runtimeOriginRaw) : null;
        if (runtimeOriginRaw && !canonicalRuntimeOrigin) {
            throw new Error('Invalid server reachability runtime origin');
        }
        // Observers do not select transports. Omitted hints preserve the active
        // owner selection; the socket owner explicitly supplies the canonical
        // URL/null carrier when returning to direct transport. An explicit
        // canonical URL must win over any saved alternate address.
        const runtimeOrigin = 'runtimeOrigin' in params ? canonicalRuntimeOrigin : entry.runtimeOrigin;
        const homeCarrier = 'homeCarrier' in params ? params.homeCarrier ?? null : entry.homeCarrier;
        // A replaced carrier is a replaced transport, exactly like a replaced
        // origin: the supervisor must re-probe rather than keep a stale verdict.
        // A carrier is spelled by the EndpointId its transport cryptographically proves, never by
        // object identity, so a re-leased carrier for the same endpoint is that same transport
        // written a second way and must not read as a replacement.
        const transportChanged = (entry.runtimeOrigin !== runtimeOrigin
            && resolveReachabilityEndpoint(entry.serverUrl, entry.runtimeOrigin) !== resolveReachabilityEndpoint(entry.serverUrl, runtimeOrigin))
            || (entry.homeCarrier?.endpointId ?? null) !== (homeCarrier?.endpointId ?? null);
        entry.token = params.token;
        // An explicit selection replaces its prior provider. Borrowers omit it.
        if ('readToken' in params) entry.readToken = params.readToken;
        entry.runtimeOrigin = runtimeOrigin;
        entry.homeCarrier = homeCarrier;
        if ('runtimeOrigin' in params || 'homeCarrier' in params) entry.transportSelected = true;
        // Work waiting to issue on the previous path loses this supervisor's demand.
        if (transportChanged) replaceProbeLifetime(entry).abort();

        if (!networkAllowed) {
            return;
        }

        if (entry.state.phase === 'idle' || entry.state.phase === 'shutting_down') {
            await startEntrySupervisor(entry);
        } else if (transportChanged && entry.state.phase === 'online') {
            // Tracked, so a caller that arrives meanwhile waits for this address's answer.
            await invalidateEntrySupervisor(entry, { supersede: true });
        } else if (transportChanged || (entry.state.phase === 'auth_failed' && tokenChanged)) {
            await entry.supervisor.stop();
            throwIfAborted(params.signal);
            await startEntrySupervisor(entry);
        } else if (entry.state.phase === 'connecting') {
            // A start publishes connecting before its readiness probe, so a concurrent owner
            // joins that in-flight start; during a retry probe start() returns at once.
            await startEntrySupervisor(entry);
        }
    })();
    try {
        // Startup may be parked on a transport that does not settle after abort.
        // This caller owns demand, not the shared probe's eventual completion.
        // Reuse the state waiter's cancellation fence so retired demand releases
        // its count and the last consumer can stop/evict the stalled supervisor.
        if (params.signal) await waitForState({ entry, startup, signal: params.signal, predicate: () => true });
        else await startup;
    } finally {
        entry.pendingStartCount = Math.max(0, entry.pendingStartCount - 1);
        if (params.signal?.aborted) await stopEntryIfUnused(entry);
    }
}

export type ServerReachabilityLease = Readonly<{ release: () => Promise<void> }>;

export async function acquireServerReachabilitySupervisor(params: Readonly<{
    serverUrl: string;
    token: string | null;
    readToken?: () => string | null;
    runtimeOrigin?: string;
    homeCarrier?: HomeCarrier | null;
    certificateEndpoint?: PreparedHomeCertificateEndpoint;
    signal?: AbortSignal;
}>): Promise<ServerReachabilityLease> {
    throwIfAborted(params.signal);
    const entry = getOrCreateEntry(params.serverUrl, params.token, params.certificateEndpoint);
    entry.ownerCount += 1;
    try {
        await startServerReachabilitySupervisor(params);
    } catch (error) {
        entry.ownerCount = Math.max(0, entry.ownerCount - 1);
        await stopEntryIfUnused(entry);
        throw error;
    }
    let released = false;
    return {
        release: async () => {
            if (released) return;
            released = true;
            entry.ownerCount = Math.max(0, entry.ownerCount - 1);
            await stopEntryIfUnused(entry);
        },
    };
}

export async function stopServerReachabilitySupervisor(serverUrl: string, token?: string | null, certificateEndpoint?: PreparedHomeCertificateEndpoint): Promise<void> {
    const normalized = canonicalizeServerUrl(String(serverUrl ?? ''));
    if (!normalized) return;
    const entries = token === undefined
        ? Array.from(entriesByScopeKey.values()).filter((entry) => entry.serverUrl === normalized)
        : [findEntryForRead(normalized, token, certificateEndpoint)].filter((entry): entry is ReachabilitySupervisorEntry => Boolean(entry));
    await Promise.allSettled(entries.map(async (entry) => {
        await stopEntryIfUnused(entry);
    }));
}

/**
 * The transport owner withdrew the address this entry probes. Its observers stay, but nothing
 * is signed again until a start supplies the next selected transport.
 */
export async function withdrawServerReachabilityTransport(serverUrl: string, token: string | null, certificateEndpoint?: PreparedHomeCertificateEndpoint): Promise<void> {
    const entry = findEntryForRead(serverUrl, token, certificateEndpoint);
    if (!entry) return;
    entry.transportSelected = false;
    entry.runtimeOrigin = null;
    entry.homeCarrier = null;
    replaceProbeLifetime(entry).abort();
    // The next start waits for this stop, so it cannot be stopped by it.
    const stop = entry.supervisor.stop();
    entry.stopInFlight = stop;
    try {
        await stop;
    } finally {
        if (entry.stopInFlight === stop) entry.stopInFlight = null;
    }
    await stopEntryIfUnused(entry);
}

export async function resetServerReachabilitySupervisors(): Promise<void> {
    removeNetworkRecoveryListener?.();
    removeNetworkRecoveryListener = undefined;
    await stopServerReachabilitySupervisors();
    entriesByScopeKey.clear();
}

registerRuntimeCleanupForTests('resetServerReachabilitySupervisors', resetServerReachabilitySupervisors);
