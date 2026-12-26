import { buildAccountChangeRowsSocketAuthV1 } from '@happier-dev/protocol/changes';
import type { RequestOriginDeclaration } from '@happier-dev/protocol/telemetryRequestOrigin';
import { uiRequestOrigin } from '@/sync/http/requestOrigin';
import { dispatchDemoRpc } from '@/sync/runtime/demoDispatchSlots';
import { fireAndForget } from '@/utils/system/fireAndForget';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { resolveLocalDeviceLabel } from '@/utils/platform/resolveLocalDeviceLabel';
import { clearMachineRpcDirectRouteGrants } from '@/sync/domains/machines/peer/mediation/rpc/routeGrant';
import { attachManagedSessionHumanPresenceSocket } from '@/sync/domains/session/humanPresence/attachManagedSessionHumanPresenceSocket';
import { attachManagedSessionConsumptionSocket } from '@/sync/runtime/attachManagedSessionConsumptionSocket';
import { notifyExecutionRunActivityReconnect } from '@/sync/runtime/executionRuns/executionRunActivityBus';
import { expireFailedServerFeaturesSnapshotForConnect } from '@/sync/api/capabilities/serverFeaturesClient';
import { applyUiActionAutomationUpdateV1, reconnectUiActionAutomationsV1 } from '@/sync/ops/actions/actionAutomations';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import type { Socket } from 'socket.io-client';
import {
    callSocketRpc,
    createHappierSocket,
    createSocketRpcAbortError,
    emitWithAckCancellable,
    isSocketIoAckTimeoutError,
    markRpcRequestDisposition,
    readRpcRequestDisposition,
    socketRpcCodec,
    type HappierSocketRole,
    type SocketRpcContinuationHandler,
    type SocketRpcContent,
    waitForAccountEncryptionObservation,
} from '@happier-dev/sync-client';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { createPrivateContinuationTransportError } from '@/sync/domains/machines/peer/mediation/rpc/client';
import { areCredentialsEqual, readAccountE2eeCustody, TokenStorage, type AuthCredentials } from '@/auth/storage/tokenStorage';
import { proveMachineRpcAccountRequestV1, readProvenMachineRpcAccountRequestV1, verifyRequesterAccountKeyProofV1 } from '@happier-dev/protocol/crypto/accountKeyProofV1';
import { resolveAccountProofKeys } from '@/sync/ops/actions/requesterSessionSpawnPreparation';
import { Encryption } from '@/sync/encryption/encryption';
import { createOpaqueTokenCacheKey } from '@/sync/runtime/opaqueTokenCacheKey';
import { createRpcCallError } from '@/sync/runtime/rpcErrors';
import { observeServerTimestamp } from '@/sync/runtime/time';
import { MACHINE_LIVE_STREAM_SOCKET_EVENT, type MachineLiveStreamRelayEnvelopeV1 } from '@happier-dev/protocol/machines/peer/mediation/stream/v1';
import { CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION, buildAccountStoredContentCompatibilitySocketAuthV1 } from '@happier-dev/protocol/clientCompatibility/accountStoredContentCompatibilityV1';
import { uiBrowserAutomationDispatchMethod } from '@happier-dev/protocol/browser/automation/reverseDispatchV1';
import { SOCKET_RPC_EVENTS, SocketRpcCancellationPayloadSchema, SocketRpcRequestIdSchema, type SessionTransferRoutingV1 } from '@happier-dev/protocol/socketRpc';
import {
    RPC_ERROR_CODES,
    RPC_ERROR_MESSAGES,
    RPC_METHODS,
    type SocketRpcAuthorizationContext,
} from '@happier-dev/protocol/rpc';
import { readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { ActionFailureCauseV1Schema, projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { resolveDesktopUiActionClientRpcMethod, type UiActionDispatchRequestV1 } from '@happier-dev/protocol/actions/clientDispatchV1';
import {
    SocketRpcAnsweringClientCandidatesV1Schema,
    type SocketRpcAnsweringClientCandidateV1,
    type SocketRpcAnsweringClientV1,
} from '@happier-dev/protocol/rpc/answeringClient';
import { redactBugReportSensitiveText } from '@happier-dev/protocol/bugs/reports/redaction';
import { handleUiBrowserRecordingCaptureFrameRequest } from '@/sync/domains/browser/recording/reverseCaptureHandler';
import {
    createServerFetchAtEndpoint,
    isIdempotentServerRead,
    serverFetch,
    type ServerFetch,
    type ServerResponseRequest,
    StaleServerGenerationError,
    type ServerFetchOptions,
} from '@/sync/http/client';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { getAppliedActiveServerSnapshot, isAppliedActiveServerRuntimeAvailable } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import {
    areServerProfileIdentifiersEquivalent,
    getServerProfileById,
    resolveHomeCarrierDescriptor,
    resolveServerProfileScopeIdForIdentifier,
    subscribeActiveServerRuntimeOrigin,
} from '@/sync/domains/server/serverProfiles';
import { resolveSocketIoDial, resolveSocketIoTransportsForCarrier } from '@/sync/runtime/socketIoTransports';
import { syncPerformanceTelemetry } from '@/sync/runtime/syncPerformanceTelemetry';
import { storage } from '@/sync/domains/state/storage';
import {
    canonicalizeServerUrl,
} from '@/sync/domains/server/url/serverUrlCanonical';
import {
    isRetryOfKnownFailure,
    type ManagedConnectionState,
    type ManagedConnectionSupervisor,
    type ManagedConnectionTransport,
    type TransportDisconnectEvent,
} from '@happier-dev/connection-supervisor';
import {
    invalidateServerReachabilitySupervisor,
    peekServerReachabilityScope,
    peekServerReachabilityState,
    reportServerReachabilityProbeResult,
    reportServerUnreachable,
    reportServerRestarting,
    startServerReachabilitySupervisor,
    stopServerReachabilitySupervisor,
    subscribeServerReachabilityState,
    withdrawServerReachabilityTransport,
    recheckPlainHttpHomeForDial,
} from '@/sync/runtime/connectivity/serverReachabilitySupervisorPool';
import { createSocketConnectionSupervisor } from '@/sync/runtime/connectivity/createSocketConnectionSupervisor';
import { createServerUrlComparableKey } from '@/sync/domains/server/url/serverUrlCanonical';
import { createNotAuthenticatedError } from '@/sync/runtime/connectivity/authErrors';
import { registerExternalSessionStatusDemandTransport } from '@/sync/runtime/orchestration/externalSessions/externalSessionStatusDemandCoordinator';
import { isServerRuntimeTransportPublished, resolveActiveServerRuntimeOrigin } from '@/sync/runtime/nativeLoopbackTunnels/runtimeOrigin';
import { getActiveServerCertificateEndpoint, getActiveServerHomeCarrier } from '@/sync/domains/server/serverRuntime';
import { ServerScopedTransportUnavailableError, type HomeCarrier } from '@/sync/runtime/homeCarrier';
import type { PreparedHomeCertificateEndpoint } from '@/sync/runtime/homeClientCertificates/runtime';
import { HomeClientCertificateTransportError, readHomeClientCertificateFailureCode } from '@/sync/runtime/homeClientCertificates/types';
import { MachineLiveStreamPayloadErrorV1 } from '@happier-dev/protocol/machines/peer/mediation/stream/payloadV1';
import { createMachineLiveStreamSocketTransport, type ResolvedMachineLiveStreamContent } from '@/sync/domains/machines/peer/mediation/stream/socketTransport';
import { resolveMachineLiveStreamContent } from '@/sync/runtime/orchestration/serverScopedRpc/resolveMachineLiveStreamContent';
import { isAppliedActiveServerCredentialAdmitted } from '@/sync/runtime/orchestration/connectionManager';
import { lendHttpConditionalTransportScope } from '@/sync/api/httpConditionalCache';
import { createCapturedServerReadTransport, type CapturedServerReadTransport } from '@/sync/runtime/orchestration/serverScopedRpc/capturedServerReadTransport';
import { areServerAccountScopesEqual, createServerAccountScope, type ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { parseToken } from '@/utils/auth/parseToken';
import { EphemeralUpdateSchema } from '@happier-dev/protocol/updates';
import {
    clearMachineRequestReachabilityForMachine,
    clearMachineRequestReachabilityForScope,
    type MachineReachabilityScope,
} from '@/sync/domains/machines/reachability/machineReachability';
import { captureHomeCredentialRecovery, isHomeCredentialCurrent, publishHomeAccountChange, publishRecoveredHomeCredential, retainsObservedHomeCredential, subscribeHomeCredentialChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { userRequestLeaseOwner } from '@/sync/runtime/connectivity/userRequestLease';
import { FOREGROUND_SOCKET_VERIFICATION_GRACE_MS, SERVER_PEER_LIVENESS_WINDOW_MS } from '@/sync/runtime/connectivity/serverReachabilityTuning';
import { withTimeout } from '@/utils/timing/time';
import { resolveAuthCredentialsScopeKey } from '@/auth/storage/resolveAuthCredentialsScopeKey';
import { runAdmittedMachineRpcRead, type MachineRpcReadAdmission } from '@/sync/runtime/orchestration/serverScopedRpc/machineRpcReadAdmission';
import type { ScopedSocketClient } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcTypes';
import { createSocketAccountEncryptionObservation, invalidateAccountEncryptionModeCache } from '@/sync/api/account/apiAccountEncryptionMode';
import { bindCurrentAccountEncryptionObservation, matchesAccountEncryptionObservationCredentials, type AccountEncryptionObservationBinding } from '@/sync/http/accountEncryptionObservationBinding';

const STATIC_EXPO_PUBLIC_HAPPIER_SOCKET_ACK_AUTH_SETTLE_TIMEOUT_MS =
    process.env.EXPO_PUBLIC_HAPPIER_SOCKET_ACK_AUTH_SETTLE_TIMEOUT_MS;

function readSocketAckAuthSettleTimeoutMs(): number {
    const raw = String(STATIC_EXPO_PUBLIC_HAPPIER_SOCKET_ACK_AUTH_SETTLE_TIMEOUT_MS ?? '').trim();
    if (!raw) return 250;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return 250;
    return Math.max(0, Math.min(5_000, parsed));
}

function readPlannedRestartRetryAfterMs(payload: unknown): number | undefined {
    if (typeof payload !== 'object' || payload === null) {
        return undefined;
    }
    const raw = (payload as { retryAfterMs?: unknown }).retryAfterMs;
    return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : undefined;
}

function readSessionEncryptionModeFromLocalState(sessionId: string): 'plain' | 'e2ee' | null {
    const sid = String(sessionId ?? '').trim();
    if (!sid) return null;
    try {
        const row = storage.getState().sessions[sid] ?? null;
        if (!row || typeof row !== 'object') return null;
        if (row.encryptionMode === 'plain') return 'plain';
        if (row.encryptionMode === 'e2ee') return 'e2ee';
        return null;
    } catch {
        return null;
    }
}

function readMachineStorageModeFromLocalState(machineId: string): 'plain' | 'e2ee' | null {
    const normalizedMachineId = String(machineId ?? '').trim();
    if (!normalizedMachineId) return null;
    try {
        const row = storage.getState().machines[normalizedMachineId] ?? null;
        if (row?.availability?.kind === 'locked' || (row?.access && row.access.accessState !== 'ready')) return null;
        if (row?.access) return row.access.resourceMode;
        if (row?.storageMode === 'plain') return 'plain';
        if (row?.storageMode === 'e2ee') return 'e2ee';
        return null;
    } catch {
        return null;
    }
}

type StoredMachineRow = ReturnType<typeof storage.getState>['machines'][string] | undefined;

function isSameMachinePublishedKey(captured: StoredMachineRow, current: StoredMachineRow): boolean {
    return (captured?.dataEncryptionKey === undefined || current?.dataEncryptionKey === captured.dataEncryptionKey)
        && (captured?.keyBasis?.dataEncryptionKey === undefined || current?.keyBasis?.dataEncryptionKey === captured.keyBasis.dataEncryptionKey);
}

/**
 * Sync's canonical Machine list read opens each Machine's key. While that read is still loading
 * and this Machine's key is not open yet, content (RPC or live stream) waits for the list rather
 * than treating the missing key as absent. Settled locks, changed keys and missing keys after the
 * list settles fall through to the caller's own fail-closed checks.
 */
function awaitMachineListHydration(input: Readonly<{
    machineId: string;
    serverId: string;
    machine: StoredMachineRow;
    encryption: Encryption;
    signal?: AbortSignal;
}>): Promise<void> {
    const { machineId, serverId, machine, encryption, signal } = input;
    const hydrationPending = () => {
        const state = storage.getState();
        const current = state.machines[machineId];
        // No first list publication is pending too; only the list reader can
        // settle it. A cold route can arrive before the first Machine rows.
        if ((state.machineListStatusByServerId[serverId] ?? 'loading') !== 'loading' || !isSameMachinePublishedKey(machine, current)
            || (current?.access && current.access.accessState !== 'ready')
            || (current?.availability?.kind === 'locked' && current.availability.reason !== 'encryption_material_unavailable')) return false;
        const mode = readMachineStorageModeFromLocalState(machineId);
        return mode === null || (mode === 'e2ee' && !encryption.getMachineEncryption(machineId));
    };
    if (!hydrationPending()) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
        let unsubscribe = () => {};
        const finish = () => {
            unsubscribe();
            signal?.removeEventListener('abort', check);
        };
        const check = () => {
            if (signal?.aborted) {
                finish();
                reject(createSocketRpcAbortError());
                return;
            }
            if (hydrationPending()) return;
            finish();
            resolve();
        };
        unsubscribe = storage.subscribe(check, { machines: [machineId], machineListStatusByServerId: [serverId] });
        signal?.addEventListener('abort', check, { once: true });
        check();
    });
}

const GLOBAL_IN_FLIGHT_HTTP_REQUESTS_KEY = '__HAPPIER_GLOBAL_IN_FLIGHT_HTTP_REQUESTS_BY_KEY__';
const GLOBAL_TOKEN_CACHE_KEY_BY_TOKEN_KEY = '__HAPPIER_GLOBAL_TOKEN_CACHE_KEY_BY_TOKEN__';
const GLOBAL_TOKEN_CACHE_KEY_MAX_ENTRIES = 512;

type RecoveredHttpRequestConfiguration = Readonly<{
    rejectedToken: string;
    recoveredToken: string;
    isCurrent: () => boolean;
}>;

type InFlightHttpRequestResult = Readonly<{
    response: Response;
    recovery?: RecoveredHttpRequestConfiguration;
}>;

function getInFlightHttpRequestsHost(): Record<string, unknown> {
    // Vitest module isolation can evaluate the same module graph under separate `globalThis` realms.
    // When available, prefer `process` as a stable cross-realm anchor so we still de-dupe in-flight
    // HTTP requests across module instances.
    const g = globalThis as unknown as Record<string, unknown>;
    // Prefer the Node global `process` symbol when present; `globalThis.process` may be a realm-local
    // shim/proxy under certain test runners.
    const p = typeof process !== 'undefined' ? (process as unknown) : null;
    if (p && typeof p === 'object') return p as Record<string, unknown>;

    const gp = g.process;
    if (gp && typeof gp === 'object') return gp as Record<string, unknown>;

    return g;
}

function getGlobalTokenCacheKeyByToken(): Map<string, string> {
    const host = getInFlightHttpRequestsHost();
    const existing = host[GLOBAL_TOKEN_CACHE_KEY_BY_TOKEN_KEY];
    // Cross-realm: `instanceof Map` can fail when the Map was created in a different JS realm.
    if (existing && Object.prototype.toString.call(existing) === '[object Map]') {
        return existing as Map<string, string>;
    }
    const created = new Map<string, string>();
    host[GLOBAL_TOKEN_CACHE_KEY_BY_TOKEN_KEY] = created;
    return created;
}

function getOrCreateTokenCacheKey(token: string): string {
    // Avoid using the raw token in cache keys (accidental leaks in error/debug output).
    const tokenCacheKeyByToken = getGlobalTokenCacheKeyByToken();
    let key = tokenCacheKeyByToken.get(token);
    if (key) {
        // Refresh LRU ordering.
        tokenCacheKeyByToken.delete(token);
        tokenCacheKeyByToken.set(token, key);
        return key;
    }

    key = createOpaqueTokenCacheKey();
    tokenCacheKeyByToken.set(token, key);

    while (tokenCacheKeyByToken.size > GLOBAL_TOKEN_CACHE_KEY_MAX_ENTRIES) {
        const oldest = tokenCacheKeyByToken.keys().next();
        if (oldest.done) break;
        tokenCacheKeyByToken.delete(oldest.value);
    }

    return key;
}

function getGlobalInFlightHttpRequestsByKey(): Map<string, Promise<InFlightHttpRequestResult>> {
    const host = getInFlightHttpRequestsHost();
    const existing = host[GLOBAL_IN_FLIGHT_HTTP_REQUESTS_KEY];
    // Cross-realm: `instanceof Map` can fail when the Map was created in a different JS realm.
    if (existing && Object.prototype.toString.call(existing) === '[object Map]') {
        return existing as Map<string, Promise<InFlightHttpRequestResult>>;
    }
    const created = new Map<string, Promise<InFlightHttpRequestResult>>();
    host[GLOBAL_IN_FLIGHT_HTTP_REQUESTS_KEY] = created;
    return created;
}

//
// Types
//

export interface SyncSocketConfig {
    endpoint: string;
    token: string;
    /** Current credential for the admitted Account sign-in. Null means the sign-in was withdrawn. */
    credentials?: AuthCredentials | null;
    socketRole?: HappierSocketRole;
    /** An admitted frame authority has no stored credential or endpoint supervisor. */
    request?: ServerResponseRequest;
    isCurrent?: () => boolean;
    onCredentialRejected?: () => void;
    serverId?: string;
    generation?: number;
    runtimeOrigin?: string;
    carrier?: 'https' | 'iroh';
    homeCarrier?: HomeCarrier | null;
    certificateEndpoint?: PreparedHomeCertificateEndpoint;
}

/**
 * A direct HTTP consumer may retain this identity across an asynchronous
 * capability decision. It can issue only while the singleton still has the
 * same immutable prepared socket configuration.
 */
type PreparedSocketRequestTarget = Readonly<
    Pick<SyncSocketConfig, 'endpoint' | 'runtimeOrigin' | 'carrier' | 'homeCarrier'>
    & { serverId: string; generation: number }
>;

/**
 * `paused`: we stopped listening on purpose (a hidden web tab or backgrounded app) while the socket was
 * connected. It is not evidence that the Home is unreachable; consumers keep presenting what they showed.
 * The resume's reconnect attempt stays `paused` until it settles (`connected`, or a real failure).
 */
export type ApiSocketStatus = 'disconnected' | 'connecting' | 'connected' | 'error' | 'paused';

export interface SyncSocketState {
    isConnected: boolean;
    connectionStatus: ApiSocketStatus;
    lastError: Error | null;
}

export type SyncSocketListener = (state: SyncSocketState) => void;

/** Immutable origin of an inbound event from one concrete socket installation. */
export type SyncSocketMessageContext = Readonly<{
    serverId: string | null;
}>;

type SyncSocketMessageHandler = (data: any, context: SyncSocketMessageContext) => void | Promise<unknown>;

type SessionRpcOptions = Readonly<{
    timeoutMs?: number | null;
    onIssued?: () => void;
    signal?: AbortSignal;
    transferRouting?: SessionTransferRoutingV1;
    requestOrigin?: RequestOriginDeclaration;
}>;

/**
 * Inbound machine-scoped reverse-RPC handler. Receives the already-decrypted request params and
 * returns the response payload that this socket will re-encrypt (machine-scoped e2ee) for the ack.
 */
export type InboundMachineRpcContext = Readonly<{
    signal: AbortSignal;
    /** The admitted effect may retire the socket only after sending its acceptance. */
    afterResponse?: (effect: () => Promise<void>) => void;
}>;
export type InboundMachineRpcHandler = (params: unknown, context?: InboundMachineRpcContext) => Promise<unknown> | unknown;

/** Sync's applied Machine content for one bound scoped RPC (see `captureBoundMachineRpcContent`). */
export type BoundMachineRpcContent =
    | Readonly<{ kind: 'locked' }>
    | Readonly<{
        kind: 'ready';
        installationId: string | null;
        installationPublicKey: string | null;
        /** Read-admission sharing key parts: generation, mode and projected envelope identity. */
        bindingKey: readonly unknown[];
        readScope: readonly object[];
        /** Binding, projection and cipher are all still the ones captured here. */
        isCurrent: () => boolean;
    } & ({ mode: 'plain'; cipher: null } | { mode: 'e2ee'; cipher: NonNullable<ReturnType<Encryption['getMachineEncryption']>> })>;

//
// Main Class
//

class ApiSocket {

    // State
    private socket: Socket | null = null;
    private socketClientType: HappierSocketRole['clientType'] | null = null;
    private socketTransportKey: string | null = null;
    private accountEncryptionObservation: ReturnType<typeof createSocketAccountEncryptionObservation> | null = null;
    private config: SyncSocketConfig | null = null;
    private observingCredentials = false;
    private requestConfigurationAbortController = new AbortController();
    private encryption: Encryption | null = null;
    private liveStreamTransport: ReturnType<typeof createMachineLiveStreamSocketTransport> | null = null;
    private messageHandlers: Map<string, Set<SyncSocketMessageHandler>> = new Map();
    private messageHandlerSnapshots: Map<string, readonly SyncSocketMessageHandler[]> = new Map();
    private reconnectedListeners: Set<() => void | Promise<unknown>> = new Set();
    private sessionConsumptionAdmittedListeners = new Set<(event: Readonly<{ serverId: string; sessionIds: readonly string[] }>) => void>();
    private statusListeners: Set<(status: ApiSocketStatus) => void> = new Set();
    private connectionStateListeners: Set<(state: ManagedConnectionState) => void> = new Set();
    private errorListeners: Set<(error: Error | null) => void> = new Set();
    private currentStatus: ApiSocketStatus = 'disconnected';
    private currentConnectionState: ManagedConnectionState = {
        phase: 'idle',
        reason: null,
        attempt: 0,
        nextRetryAt: null,
        lastConnectedAt: null,
        lastDisconnectedAt: null,
        lastErrorMessage: null,
    };
    private inFlightHttpRequestsByKey: Map<string, Promise<InFlightHttpRequestResult>> = getGlobalInFlightHttpRequestsByKey();
    // Coalescing across two semantic leases would lend an old response to newly admitted work.
    private readonly inFlightHttpRequestsByCarrier = new WeakMap<HomeCarrier, Map<string, Promise<InFlightHttpRequestResult>>>();
    private hasConnectedOnce = false;
    private pendingReconnectNotification = false;
    private reachabilityUnsubscribe: (() => void) | null = null;
    private reachabilityServerUrl: string | null = null;
    private reachabilityToken: string | null = null;
    private reachabilityCertificateEndpoint: PreparedHomeCertificateEndpoint | undefined;
    private runtimeOriginUnsubscribe: (() => void) | null = null;
    private socketTransport: ManagedConnectionTransport | null = null;
    private scopedConnectionSupervisor: ManagedConnectionSupervisor | null = null;
    private activeConnectionSupervisor: ManagedConnectionSupervisor | null = null;
    private detachSocketTransportListeners: Array<() => void> = [];
    /**
     * An intentional visibility pause is our own choice to stop listening, not a transport, Account or auth loss:
     * retained Machine presence and the admitted Account mode stay until fresh transport revalidates them.
     */
    private visibilityPauseOnDetach = false;
    /** A paused user-scoped transport without an observation revalidates the Account mode on its next connect. */
    private accountModeRevalidationOnConnect = false;
    /** Sockets whose own (possibly async) disconnect notification belongs to an intentional pause. */
    private readonly pausedSockets = new WeakSet<object>();
    // Inbound machine-scoped reverse-RPC handlers, keyed by the FULL prefixed method
    // (`<machineId>:<method>`). The daemon for `<machineId>` calls this method over its machine
    // socket; the server forwards it to whichever client joined the matching rpc room. Registering
    // here makes THIS user-scoped socket that client (room membership via `rpc-register`).
    private inboundMachineRpcHandlers: Map<string, InboundMachineRpcHandler> = new Map();
    private activeInboundMachineRpcRequests = new Map<AbortController, Readonly<{
        socket: Socket; method: string; requestId?: string; onResponseSettled?: () => void;
    }>>();

    private observeCredentials(): void {
        if (this.observingCredentials) return;
        this.observingCredentials = true;
        subscribeHomeCredentialChange((event, { accountLeft }) => {
            const config = this.config;
            if (!config?.credentials || !config.serverId || config.request
                || !areServerProfileIdentifiersEquivalent(config.serverId, event.serverId)) return;
            if (!accountLeft && event.kind === 'credentials_set' && event.credentials) {
                if (areCredentialsEqual(config.credentials, event.credentials)) return;
                if (event.previousCredentials && areCredentialsEqual(config.credentials, event.previousCredentials)
                    && retainsObservedHomeCredential(config.credentials, event)) {
                    config.credentials = event.credentials;
                    if (peekServerReachabilityState(config.endpoint, config.token, config.certificateEndpoint)?.phase === 'auth_failed') {
                        void invalidateServerReachabilitySupervisor({
                            serverUrl: config.endpoint, token: config.token, supersede: true,
                            certificateEndpoint: config.certificateEndpoint,
                        }).catch(() => {});
                    }
                    return;
                }
            }
            config.credentials = null;
            this.requestConfigurationAbortController.abort('credentials-changed');
            this.disconnect();
        });
    }

    private acceptRecoveredAppCredentials(config: SyncSocketConfig, recovered: AuthCredentials, issuedToken: string): boolean {
        const previous = config.credentials;
        if (this.config !== config || !previous) return false;
        if (areCredentialsEqual(previous, recovered)) return true;
        if (config.request || !config.serverId || previous.token !== issuedToken) return false;
        return publishRecoveredHomeCredential(config.serverId, previous, recovered)
            && areCredentialsEqual(config.credentials ?? null, recovered);
    }

    /** Ask the Home again now instead of waiting for the next scheduled check, or for one it never answered. */
    async recheckHome(): Promise<void> {
        const config = this.config;
        if (!config) return;
        await invalidateServerReachabilitySupervisor({
            serverUrl: config.endpoint, token: config.token, supersede: true, certificateEndpoint: config.certificateEndpoint,
        });
    }

    /** Read this prepared Home's credential without changing the captured sign-in or carrier. */
    getPreparedAccountCredentials(target: Pick<PreparedSocketRequestTarget, 'endpoint' | 'serverId' | 'generation'>): AuthCredentials | null | undefined {
        const config = this.config;
        if (!config || config.request || config.endpoint !== target.endpoint
            || config.serverId !== target.serverId || config.generation !== target.generation) return undefined;
        return config.credentials;
    }

    //
    // Initialization
    //

    initialize(config: SyncSocketConfig, encryption: Encryption | null) {
        if (config.credentials && !config.request) this.observeCredentials();
        // Ingress and supervisor callbacks capture the applied configuration.
        // Even the same endpoint/bearer must retire that transport before a
        // replacement configuration becomes authoritative.
        if (this.config || config.request) this.disconnect();
        this.requestConfigurationAbortController.abort('socket-reconfigured');
        this.requestConfigurationAbortController = new AbortController();
        this.config = config;
        this.encryption = encryption;
        this.connect();
    }

    //
    // Connection Management
    //

    connect(options?: Readonly<{ verifyExisting: true; signal?: AbortSignal }>) {
        if (!this.config) {
            return;
        }
        // A Home whose Account left never reconnects on the credential it left with;
        // the connection owner re-initializes this socket for the Home's current one.
        if (!this.isConfiguredCredentialRetained()) return;
        if (options?.verifyExisting && this.verifyOnlineAccountSocket(options.signal)) return;
        if (this.config.request) {
            const config = this.config;
            if (config.isCurrent?.() === false) return;
            this.rearmRequestConfiguration();
            if (!this.scopedConnectionSupervisor) {
                this.scopedConnectionSupervisor = createSocketConnectionSupervisor({
                    createTransport: () => { this.ensureSocketTransport(true); return this.socketTransport!; },
                    probeReadiness: async () => {
                        if (this.config !== config || config.isCurrent?.() === false) return { status: 'auth_failed' };
                        try {
                            const response = await config.request!('/v2/cursor');
                            if (response.status === 401) return { status: 'auth_failed', statusCode: 401 };
                            return response.ok ? { status: 'ready' } : { status: 'server_unreachable' };
                        } catch (error) {
                            return { status: 'server_unreachable', errorMessage: error instanceof Error ? error.message : String(error) };
                        }
                    },
                    onAuthFailed: () => { if (this.config === config && config.isCurrent?.() !== false) config.onCredentialRejected?.(); },
                    onStateChange: (state) => { if (this.config === config) this.applyManagedConnectionState(state); },
                });
            }
            void this.scopedConnectionSupervisor.start().catch((error: unknown) => {
                if (this.config !== config || config.isCurrent?.() === false) return;
                this.setError(error instanceof Error ? error : new Error(String(error)));
                this.updateStatus('error');
            });
            return;
        }
        const endpoint = this.config.endpoint;
        const config = this.config;
        const token = config.token;
        // Readiness leases can outlive the focused socket. Follow the admitted Home sign-in across focus changes.
        const readCurrentCredentials = config.serverId && config.credentials
            ? captureHomeCredentialRecovery(config.serverId, config.credentials, true).readCurrentCredentials
            : undefined;
        const readToken = readCurrentCredentials ? () => readCurrentCredentials()?.token ?? null
            : config.credentials === undefined ? undefined
            : () => this.config?.endpoint === endpoint && this.config.token === token ? this.config.credentials?.token ?? null : null;
        const snapshot = getActiveServerSnapshot();
        const serverUrl = canonicalizeServerUrl(endpoint) || endpoint;
        const hasCapturedServerTarget = Boolean(
            this.config.serverId && this.config.generation !== undefined,
        );
        const focusedProfile = getServerProfileById(this.config.serverId ?? snapshot.serverId);
        if (
            ((focusedProfile && resolveHomeCarrierDescriptor(focusedProfile)) || this.config.certificateEndpoint)
            && (!this.config.serverId || this.config.serverId === snapshot.serverId)
            && (this.config.generation === undefined || this.config.generation === snapshot.generation)
            && canonicalizeServerUrl(endpoint) === canonicalizeServerUrl(snapshot.serverUrl)
        ) {
            // A disconnected socket is not subscribed to publication changes.
            // Resume from the current owner, never its previously captured lease.
            this.config.carrier = snapshot.carrier;
            this.config.runtimeOrigin = snapshot.runtimeOrigin;
            this.config.homeCarrier = getActiveServerHomeCarrier();
            this.config.certificateEndpoint = getActiveServerCertificateEndpoint() ?? undefined;
        }
        // `carrier` is set by — and only by — a completed transport publication,
        // whether that published a runtime origin or a semantic carrier that has
        // none. Waiting on `runtimeOrigin` alone would strand a browser Home
        // whose verified carrier is exactly the thing without an origin.
        const carrier = this.config.carrier ?? (hasCapturedServerTarget ? undefined : snapshot.carrier);
        const awaitsVerifiedHomeCarrier = !isServerRuntimeTransportPublished({
            serverId: this.config.serverId ?? snapshot.serverId, carrier,
        });
        const runtimeOrigin = this.config.runtimeOrigin
            || (hasCapturedServerTarget || awaitsVerifiedHomeCarrier ? null : resolveActiveServerRuntimeOrigin(snapshot))
            || serverUrl;

        this.observeManagedReachability(serverUrl, token, config.certificateEndpoint);

        if (!this.runtimeOriginUnsubscribe) {
            this.runtimeOriginUnsubscribe = subscribeActiveServerRuntimeOrigin((nextSnapshot) => {
                if (
                    !this.config
                    || (this.config.serverId && this.config.serverId !== nextSnapshot.serverId)
                    || (this.config.generation !== undefined && this.config.generation !== nextSnapshot.generation)
                    || canonicalizeServerUrl(this.config.endpoint) !== canonicalizeServerUrl(nextSnapshot.serverUrl)
                ) return;
                const nextHomeCarrier = getActiveServerHomeCarrier();
                const previousCertificate = this.config.certificateEndpoint;
                const nextCertificate = getActiveServerCertificateEndpoint() ?? undefined;
                const isPublished = isServerRuntimeTransportPublished(nextSnapshot);
                const nextRuntimeOrigin = isPublished
                    ? resolveActiveServerRuntimeOrigin(nextSnapshot) || this.config.endpoint : undefined;
                if (nextRuntimeOrigin !== (this.config.runtimeOrigin || this.config.endpoint)
                    || nextHomeCarrier !== (this.config.homeCarrier ?? null)
                    || nextCertificate !== previousCertificate) {
                    this.accountEncryptionObservation?.disconnected();
                }
                this.config.carrier = nextSnapshot.carrier;
                this.config.homeCarrier = nextHomeCarrier;
                this.config.runtimeOrigin = nextRuntimeOrigin;
                this.config.certificateEndpoint = nextCertificate;
                if (previousCertificate && previousCertificate !== nextCertificate) {
                    void withdrawServerReachabilityTransport(this.config.endpoint, this.config.token, previousCertificate);
                }
                if (!isPublished) {
                    // Unpublication is not authority to select canonical HTTPS.
                    // The existing connection owner will publish its next policy
                    // decision; meanwhile stop readiness and its socket traffic.
                    if (!previousCertificate) void withdrawServerReachabilityTransport(this.config.endpoint, this.config.token);
                    return;
                }
                this.observeManagedReachability(serverUrl, this.config.token, nextCertificate);
                void startServerReachabilitySupervisor({
                    serverUrl: this.config.endpoint,
                    certificateEndpoint: nextCertificate,
                    token: this.config.token,
                    readToken,
                    runtimeOrigin: nextRuntimeOrigin,
                    homeCarrier: this.config.homeCarrier,
                }).then(() => {
                    if (this.currentConnectionState.phase === 'online') this.handleReachabilityStateChange(this.currentConnectionState);
                });
            });
        }

        if (awaitsVerifiedHomeCarrier) return;

        // A foreground reconnect can admit new requests only after the Home
        // carrier owner has published a transport.
        this.rearmRequestConfiguration();
        void startServerReachabilitySupervisor({
            serverUrl,
            token,
            readToken,
            runtimeOrigin,
            certificateEndpoint: config.certificateEndpoint,
            homeCarrier: 'homeCarrier' in this.config
                ? this.config.homeCarrier ?? null
                : getActiveServerHomeCarrier(),
        });
    }

    private observeManagedReachability(serverUrl: string, token: string, certificateEndpoint?: PreparedHomeCertificateEndpoint): void {
        if (
            this.reachabilityUnsubscribe
            && this.reachabilityServerUrl
            && (this.reachabilityServerUrl !== serverUrl || this.reachabilityToken !== token
                || this.reachabilityCertificateEndpoint !== certificateEndpoint)
        ) {
            const previousServerUrl = this.reachabilityServerUrl;
            const previousToken = this.reachabilityToken;
            const previousCertificate = this.reachabilityCertificateEndpoint;
            this.reachabilityUnsubscribe();
            this.reachabilityUnsubscribe = null;
            this.reachabilityServerUrl = null;
            this.reachabilityToken = null;
            this.reachabilityCertificateEndpoint = undefined;
            void stopServerReachabilitySupervisor(previousServerUrl, previousToken, previousCertificate);
        }

        if (!this.reachabilityUnsubscribe) {
            this.reachabilityServerUrl = serverUrl;
            this.reachabilityToken = token;
            this.reachabilityCertificateEndpoint = certificateEndpoint;
            this.reachabilityUnsubscribe = subscribeServerReachabilityState(serverUrl, (state) => {
                this.applyManagedConnectionState(state);
                this.handleReachabilityStateChange(state);
            }, token, certificateEndpoint);
        }
    }

    private rearmRequestConfiguration(): void {
        if (this.requestConfigurationAbortController.signal.aborted) {
            this.requestConfigurationAbortController = new AbortController();
        }
    }

    disconnect(options?: Readonly<{ preserveHttpRequests?: boolean; visibilityPause?: boolean }>) {
        clearMachineRpcDirectRouteGrants();
        // Pausing a connected socket is not a loss: publish `paused` once, and keep it through this teardown.
        const pausesConnected = options?.visibilityPause === true
            && (this.currentStatus === 'connected' || this.currentStatus === 'paused');
        if (pausesConnected) this.updateStatus('paused');
        this.visibilityPauseOnDetach = options?.visibilityPause === true;
        if (this.visibilityPauseOnDetach && this.socketTransport) this.pausedSockets.add(this.socketTransport);
        if (this.accountEncryptionObservation) {
            this.accountEncryptionObservation.dispose('transport-withdrawal', { retainAdmitted: this.visibilityPauseOnDetach });
            this.accountEncryptionObservation = null;
        } else if (this.socketClientType === 'user-scoped') {
            if (this.visibilityPauseOnDetach) this.accountModeRevalidationOnConnect = true;
            else invalidateAccountEncryptionModeCache({ serverId: this.config?.serverId, reason: 'transport-withdrawal' });
        }
        const scopedSupervisor = this.scopedConnectionSupervisor;
        this.scopedConnectionSupervisor = null;
        void scopedSupervisor?.stop();
        const activeSupervisor = this.activeConnectionSupervisor;
        this.activeConnectionSupervisor = null;
        void activeSupervisor?.stop();
        // Manual Retry withdraws socket observations, not an issued mutation's
        // authority. Configuration replacement/logout still retire all requests.
        if (!options?.preserveHttpRequests) this.requestConfigurationAbortController.abort('socket-disconnected');
        const previousServerUrl = this.reachabilityServerUrl;
        const previousToken = this.reachabilityToken;
        const previousCertificate = this.reachabilityCertificateEndpoint;
        this.reachabilityUnsubscribe?.();
        this.runtimeOriginUnsubscribe?.();
        this.runtimeOriginUnsubscribe = null;
        this.reachabilityUnsubscribe = null;
        this.reachabilityServerUrl = null;
        this.reachabilityToken = null;
        this.reachabilityCertificateEndpoint = undefined;
        if (previousServerUrl) {
            void stopServerReachabilitySupervisor(previousServerUrl, previousToken, previousCertificate);
        }
        // Intentional disconnects (app backgrounding, server switch, logout) must not be treated as a "reconnect".
        // Reset these flags so the next successful connect becomes a new baseline (no onReconnected callback).
        this.hasConnectedOnce = false;
        this.pendingReconnectNotification = false;
        for (const detach of this.detachSocketTransportListeners.splice(0)) detach();
        const transport = this.socketTransport;
        this.socketTransport = null;
        this.socketTransportKey = null;
        // The transport's own disconnect notification is part of this intentional pause.
        void transport?.disconnect({ intentional: true });
        void transport?.destroy();
        this.visibilityPauseOnDetach = false;
        this.socket = null;
        this.socketClientType = null;
        // Unsubscribing above means the supervisor's own teardown state can no longer reach our listeners, so the
        // last state we published would stay `online` for the whole background window. Consumers would then read
        // "endpoint online, socket down" on resume and surface it as a server outage. A diagnosed problem
        // (offline / auth_failed) is left untouched: an intentional teardown must not erase it either.
        if (this.currentConnectionState.phase === 'online' || this.currentConnectionState.phase === 'connecting') {
            this.applyManagedConnectionState({
                ...this.currentConnectionState,
                phase: 'shutting_down',
                lastDisconnectedAt: Date.now(),
            });
        }
        if (!pausesConnected) this.updateStatus('disconnected');
    }

    /** Cancel direct HTTP that belongs to a retired socket configuration. */
    invalidateRequests(reason: string = 'server-switch'): void {
        this.requestConfigurationAbortController.abort(reason);
    }

    /** Release the frame bearer and cipher; ordinary Account disconnects retain their configuration. */
    disposeScopedAuthority(): void {
        if (!this.config?.request) return;
        this.disconnect();
        this.config = null;
        this.encryption = null;
    }

    getSessionScopedTarget(): string | null {
        return this.config?.request && this.config.socketRole?.clientType === 'session-scoped'
            ? this.config.socketRole.sessionId : null;
    }

    getAccountEncryptionObservationBinding(credentials: AuthCredentials): AccountEncryptionObservationBinding | null {
        if (!this.socket?.connected) return null;
        const binding = this.accountEncryptionObservation?.binding;
        const snapshot = getActiveServerSnapshot();
        if (!this.config?.request && this.config && (canonicalizeServerUrl(this.config.endpoint) !== canonicalizeServerUrl(snapshot.serverUrl)
            || (this.config.serverId && this.config.serverId !== snapshot.serverId)
            || (this.config.generation !== undefined && this.config.generation !== snapshot.generation))) return null;
        return binding && matchesAccountEncryptionObservationCredentials(binding, credentials) && binding.isCurrent() ? binding : null;
    }

    /** Capture the bearer identity used by this concrete Account socket before an RPC begins. */
    getMachineRequestScope() {
        const config = this.config;
        if (!config || config.isCurrent?.() === false || config.socketRole?.clientType === 'session-scoped') return null;
        try {
            return createServerAccountScope(
                resolveServerProfileScopeIdForIdentifier(config.serverId ?? getActiveServerSnapshot().serverId),
                parseToken(config.token),
            );
        } catch {
            return null;
        }
    }

    //
    // Listener Management
    //

    onReconnected = (listener: () => void | Promise<unknown>) => {
        this.reconnectedListeners.add(listener);
        return () => this.reconnectedListeners.delete(listener);
    };

    onSessionConsumptionAdmitted = (listener: (event: Readonly<{ serverId: string; sessionIds: readonly string[] }>) => void) => {
        this.sessionConsumptionAdmittedListeners.add(listener);
        return () => { this.sessionConsumptionAdmittedListeners.delete(listener); };
    };

    onStatusChange = (listener: (status: ApiSocketStatus) => void) => {
        this.statusListeners.add(listener);
        // Immediately notify with current status
        listener(this.currentStatus);
        return () => this.statusListeners.delete(listener);
    };

    onConnectionStateChange = (listener: (state: ManagedConnectionState) => void) => {
        this.connectionStateListeners.add(listener);
        listener(this.currentConnectionState);
        return () => this.connectionStateListeners.delete(listener);
    };

    onError = (listener: (error: Error | null) => void) => {
        this.errorListeners.add(listener);
        return () => this.errorListeners.delete(listener);
    };

    //
    // Message Handling
    //

    private getMessageHandlerSnapshot(event: string): readonly SyncSocketMessageHandler[] | undefined {
        const cached = this.messageHandlerSnapshots.get(event);
        if (cached) return cached;
        const handlers = this.messageHandlers.get(event);
        if (!handlers || handlers.size === 0) return undefined;
        const snapshot: SyncSocketMessageHandler[] = [];
        for (const handler of handlers) snapshot.push(handler);
        this.messageHandlerSnapshots.set(event, snapshot);
        return snapshot;
    }

    onMessage(event: string, handler: SyncSocketMessageHandler) {
        const handlers = this.messageHandlers.get(event) ?? new Set<SyncSocketMessageHandler>();
        const prevSize = handlers.size;
        handlers.add(handler);
        this.messageHandlers.set(event, handlers);
        if (handlers.size !== prevSize) {
            this.messageHandlerSnapshots.delete(event);
        }
        return () => this.offMessage(event, handler);
    }

    offMessage(event: string, handler: SyncSocketMessageHandler) {
        const handlers = this.messageHandlers.get(event);
        if (!handlers) {
            return;
        }
        if (handlers.delete(handler)) {
            this.messageHandlerSnapshots.delete(event);
        }
        if (handlers.size === 0) {
            this.messageHandlers.delete(event);
        }
    }

    onMachineLiveStreamRelayEnvelope(handler: (payload: MachineLiveStreamRelayEnvelopeV1) => void | Promise<unknown>) {
        return this.onMessage(MACHINE_LIVE_STREAM_SOCKET_EVENT, handler);
    }

    sendMachineLiveStreamRelayEnvelope(payload: MachineLiveStreamRelayEnvelopeV1) {
        if (this.config?.isCurrent?.() === false) throw new StaleServerGenerationError();
        if (!this.liveStreamTransport) throw new MachineLiveStreamPayloadErrorV1('stream_transport_unavailable');
        this.liveStreamTransport.send(payload);
    }

    /**
     * RPC call for sessions - uses session-specific encryption
     */
    async sessionRPC<R, A>(
        sessionId: string,
        method: string,
        params: A,
        options?: SessionRpcOptions,
    ): Promise<R> {
        const local = dispatchDemoRpc<R>({ target: { kind: 'session', id: sessionId }, method,
            payload: params, signal: options?.signal, onIssued: options?.onIssued });
        if (local) return local;
        return await this.callSessionRpc<R>(sessionId, method, params, options);
    }

    /** Reuse the applied Account's socket and Session content when both belong to the requested scope. */
    trySessionRpcForAccountScope<R>(
        scope: ServerAccountScope,
        sessionId: string,
        method: string,
        params: unknown,
        options: SessionRpcOptions,
        networkMode?: 'background-task',
    ): Promise<R> | null {
        const state = storage.getState();
        if (!areServerAccountScopesEqual(state.profileScope, scope)) return null;
        const session = state.sessions[sessionId];
        if (!session?.encryptionMode || !areServerProfileIdentifiersEquivalent(session.serverId, scope.serverId)) return null;
        const content = this.captureSessionRpcContent(sessionId, session.encryptionMode);
        if (!content) return null;
        const socket = this.lendConnectedAccountSocket(() => areServerAccountScopesEqual(this.getMachineRequestScope(), scope));
        if (!socket) return null;
        return this.callSessionRpc<R>(sessionId, method, params, options, { socket, content }, networkMode);
    }

    private captureSessionRpcContent(sessionId: string, mode: 'plain' | 'e2ee' | null): SocketRpcContent | null {
        if (mode === 'plain') return { mode: 'plain' };
        const cipher = this.encryption?.getSessionEncryption(sessionId);
        return cipher ? { mode: 'e2ee', cipher } : null;
    }

    private async callSessionRpc<R>(
        sessionId: string,
        method: string,
        params: unknown,
        options?: SessionRpcOptions,
        borrowed?: Readonly<{ socket: ScopedSocketClient; content: SocketRpcContent }>,
        networkMode?: 'background-task',
    ): Promise<R> {
        const releaseRequestLease = networkMode === 'background-task' ? undefined : userRequestLeaseOwner.acquire();
        try {
            if (options?.signal?.aborted) throw createSocketRpcAbortError();
            const scopedTarget = this.getSessionScopedTarget();
            if (scopedTarget && sessionId !== scopedTarget) throw new StaleServerGenerationError();
            const content = borrowed?.content ?? this.captureSessionRpcContent(sessionId, readSessionEncryptionModeFromLocalState(sessionId));
            if (!content) throw new Error(`Session encryption not found for ${sessionId}`);
            return await callSocketRpc<R>({
                socket: borrowed?.socket ?? this.requireRpcSocket(),
                origin: uiRequestOrigin(options?.requestOrigin),
                randomBytes: getRandomBytes,
                target: { kind: 'session', id: sessionId },
                method,
                params,
                content,
                ...options,
            });
        } catch (error) {
            throw await this.coerceAckTimeoutAuthError(error);
        } finally {
            borrowed?.socket.disconnect();
            releaseRequestLease?.();
        }
    }

    /** Sync's push-maintained Machine content selection, captured once per RPC. */
    private captureProjectedMachineContent(machineId: string) {
        const usePlaintextParams = readMachineStorageModeFromLocalState(machineId) === 'plain';
        const machineEncryption = usePlaintextParams
            ? null
            : this.encryption?.getMachineEncryption(machineId) ?? null;
        const capturedMachine = storage.getState().machines[machineId];
        const capturedEncryption = this.encryption;
        const isMachineCurrent = () => {
            const current = storage.getState().machines[machineId];
            if (current?.availability?.kind === 'locked' || (current?.access && current.access.accessState !== 'ready')) return false;
            if (current?.dataEncryptionKey !== capturedMachine?.dataEncryptionKey || current?.keyBasis?.dataEncryptionKey !== capturedMachine?.keyBasis?.dataEncryptionKey) return false;
            return this.encryption === capturedEncryption && (usePlaintextParams
                ? readMachineStorageModeFromLocalState(machineId) === 'plain'
                : capturedEncryption?.getMachineEncryption(machineId) === machineEncryption);
        };
        return { usePlaintextParams, machineEncryption, capturedMachine, capturedEncryption, isMachineCurrent };
    }

    /**
     * Sync's projected content for a scoped Machine RPC whose Home, Account and credential are
     * exactly this applied Account runtime. `null`: the caller is not that binding, or Sync holds
     * no projection it can vouch for (absent, Runner, key not yet opened), so the caller reads the
     * Home row. `locked`: Sync refused this Machine (lock, downgrade pin, non-ready access); the
     * caller refuses and never re-reads the row, which the same Home serves.
     */
    async captureBoundMachineRpcContent(
        binding: Readonly<{ serverId: string; accountId: string | undefined; credentials: AuthCredentials }>,
        machineId: string,
        signal?: AbortSignal,
    ): Promise<BoundMachineRpcContent | null> {
        const config = this.config;
        const serverId = config?.serverId;
        if (!config || !serverId || config.request || config.generation === undefined || config.isCurrent?.() === false) return null;
        const capturedToken = config.token;
        const controller = this.requestConfigurationAbortController;
        const isBindingCurrent = () => {
            const applied = getAppliedActiveServerSnapshot();
            return this.config === config && config.token === capturedToken
                && this.requestConfigurationAbortController === controller && !controller.signal.aborted
                && isAppliedActiveServerRuntimeAvailable()
                && areServerProfileIdentifiersEquivalent(applied.serverId, serverId) && applied.generation === config.generation;
        };
        if (!isBindingCurrent() || !areServerProfileIdentifiersEquivalent(binding.serverId, serverId)) return null;
        let accountId: string;
        try { accountId = parseToken(config.token); } catch { return null; }
        if (!binding.accountId || binding.accountId !== accountId
            || resolveAuthCredentialsScopeKey(binding.credentials) !== resolveAuthCredentialsScopeKey({ ...config.credentials, token: config.token })) {
            return null;
        }
        // A scoped read on Sync's applied Home must wait for the same pending
        // Machine hydration as an active RPC before capturing a settled lock.
        if (this.encryption) {
            await awaitMachineListHydration({ machineId,
                serverId: resolveServerProfileScopeIdForIdentifier(serverId),
                machine: storage.getState().machines[machineId], encryption: this.encryption, signal });
        }
        if (!isBindingCurrent()) return { kind: 'locked' };
        const machine = storage.getState().machines[machineId];
        // Runner key bindings are not projected; those rows keep the exact row read.
        if (!machine || machine.kind === 'ephemeral_session_runner') return null;
        const projected = this.captureProjectedMachineContent(machineId);
        if (!projected.isMachineCurrent()) return { kind: 'locked' };
        const isCurrent = () => isBindingCurrent() && projected.isMachineCurrent();
        const shared = {
            kind: 'ready' as const,
            installationId: machine.installationId ?? null,
            installationPublicKey: machine.installationPublicKey ?? null,
            bindingKey: [config.generation, projected.usePlaintextParams ? 'plain' : 'e2ee',
                machine.dataEncryptionKey ?? null, machine.keyBasis?.dataEncryptionKey ?? null],
            readScope: [controller, projected.capturedEncryption?.getMachineEncryptionContext(machineId) ?? machine],
            isCurrent,
        };
        if (projected.usePlaintextParams) return { ...shared, mode: 'plain', cipher: null };
        return projected.machineEncryption ? { ...shared, mode: 'e2ee', cipher: projected.machineEncryption } : null;
    }

    /**
     * RPC call for machines using the Machine's persisted content mode.
     */
    async machineRPC<R, A>(
        machineId: string,
        method: string,
        params: A,
        options?: {
            timeoutMs?: number | null;
            authorization?: SocketRpcAuthorizationContext;
            onIssued?: () => void;
            onResponse?: (response: unknown) => void;
            onContinuation?: SocketRpcContinuationHandler;
            answeringClient?: SocketRpcAnsweringClientV1;
            signal?: AbortSignal;
            waitForResultOnCancel?: boolean;
            requestId?: string;
            readAdmission?: MachineRpcReadAdmission;
            requestOrigin?: RequestOriginDeclaration;
            decodeResult?: (raw: unknown) => R;
            /** Reports the content mode this exact call is sealed with. */
            onContentMode?: (mode: 'plain' | 'e2ee') => void;
            /** The answering side is another App of this Account, which requires the Account key proof on an encrypted Machine. */
            proveToOwnApps?: boolean;
            /** The Account the caller named; this socket sends only while it still serves that Account. */
            accountId?: string;
        },
    ): Promise<R> {
        const origin = uiRequestOrigin(options?.requestOrigin, options?.requestId);
        const local = dispatchDemoRpc<R>({ target: { kind: 'machine', id: machineId }, method,
            payload: params, signal: options?.signal, onIssued: options?.onIssued }, options?.decodeResult);
        if (local) return local;
        const releaseRequestLease = userRequestLeaseOwner.acquire();
        let physicalReadOwnsCustody = false;
        try {
            if (options?.signal?.aborted) throw createSocketRpcAbortError();
            if (this.getSessionScopedTarget()) throw new Error('Machine RPC is unavailable to a Session-scoped viewer');
            // Early RPCs (a Project favicon at first paint) can arrive while Sync's Machine list is
            // still opening keys. Wait for that read on this socket instead of reporting the key
            // missing, which would send the caller to a second, scoped connection to the same Home.
            const hydratingEncryption = this.encryption;
            if (hydratingEncryption && this.config) {
                await awaitMachineListHydration({
                    machineId,
                    serverId: resolveServerProfileScopeIdForIdentifier(this.config.serverId ?? getActiveServerSnapshot().serverId),
                    machine: storage.getState().machines[machineId],
                    encryption: hydratingEncryption,
                    signal: options?.signal,
                });
            }
            if (options?.accountId !== undefined && this.getMachineRequestScope()?.accountId !== options.accountId) {
                // The socket switched Account between selection and send: refuse unsent, never
                // deliver this Account's request through another Account's connection.
                throw createRpcCallError({ error: 'Machine RPC Account changed before send', errorCode: 'MACHINE_ENCRYPTION_UNAVAILABLE' });
            }
            const { usePlaintextParams, machineEncryption, capturedMachine, capturedEncryption, isMachineCurrent } =
                this.captureProjectedMachineContent(machineId);
            if (!isMachineCurrent()) throw createRpcCallError({ error: `Machine encryption not found for ${machineId}`, errorCode: 'MACHINE_ENCRYPTION_UNAVAILABLE' });
            if (!usePlaintextParams && !machineEncryption) {
                throw createRpcCallError({ error: `Machine encryption not found for ${machineId}`, errorCode: 'MACHINE_ENCRYPTION_UNAVAILABLE' });
            }
            options?.onContentMode?.(usePlaintextParams ? 'plain' : 'e2ee');
            const socket = this.requireRpcSocket();
            const config = this.config;
            if (!config) throw createNotAuthenticatedError();
            const controller = this.requestConfigurationAbortController;
            const capturedToken = config.token;
            const machineContext = capturedEncryption?.getMachineEncryptionContext(machineId) ?? capturedMachine ?? config;
            const { readAdmission, decodeResult, onContentMode: _onContentMode, accountId: _accountId, proveToOwnApps, ...rpcOptions } = options ?? {};
            const request = proveToOwnApps && !usePlaintextParams && config.credentials && params && typeof params === 'object'
                ? proveMachineRpcAccountRequestV1({ machineId, method }, params, resolveAccountProofKeys(config.credentials)) : params;
            const assertCurrent = () => {
                if (this.config !== config || config.token !== capturedToken || this.requestConfigurationAbortController !== controller || controller.signal.aborted
                    || !isMachineCurrent()) throw new StaleServerGenerationError();
            };
            return await runAdmittedMachineRpcRead({
                admission: readAdmission,
                decodeResult,
                signal: options?.signal,
                binding: {
                    key: JSON.stringify([config.serverId, config.endpoint, config.runtimeOrigin ?? null, config.carrier ?? null,
                        config.homeCarrier?.endpointId ?? null, config.generation,
                        resolveAuthCredentialsScopeKey({ ...config.credentials, token: config.token }),
                        usePlaintextParams ? 'plain' : 'e2ee', capturedMachine?.dataEncryptionKey ?? null,
                        capturedMachine?.keyBasis?.dataEncryptionKey ?? null]),
                    scope: [controller, machineContext],
                    assertCurrent,
                },
                onIssued: options?.onIssued,
                onPhysicalAcquire: () => {
                    physicalReadOwnsCustody = true;
                    return releaseRequestLease;
                },
                resolve: async (sharedSignal, notifyIssued) => await callSocketRpc<R>({
                socket,
                origin,
                randomBytes: getRandomBytes,
                target: { kind: 'machine', id: machineId },
                method,
                params: request,
                content: usePlaintextParams
                    ? { mode: 'plain' }
                    : { mode: 'e2ee', responseContentVersion: 1, cipher: machineEncryption! },
                ...rpcOptions,
                signal: sharedSignal,
                onIssued: () => {
                    if (!isMachineCurrent()) throw createRpcCallError({ error: `Machine encryption context changed for ${machineId}`, errorCode: 'MACHINE_ENCRYPTION_UNAVAILABLE' });
                    notifyIssued();
                },
                }),
            });
        } catch (error) {
            if (method === RPC_METHODS.APPROVAL_REQUEST_SECRET_CONTINUE) throw createPrivateContinuationTransportError(error);
            throw await this.coerceAckTimeoutAuthError(error);
        } finally {
            if (!physicalReadOwnsCustody) releaseRequestLease();
        }
    }

    /** App-to-app Actions use the same Machine content and answering-client carrier as reverse RPC. */
    async callClientAction(input: Readonly<{
        machineId: string;
        request: UiActionDispatchRequestV1;
        answeringClient?: SocketRpcAnsweringClientV1;
        signal?: AbortSignal;
    }>): Promise<Readonly<{ result: unknown; answeringClients?: readonly SocketRpcAnsweringClientCandidateV1[] }>> {
        let answeringClients: readonly SocketRpcAnsweringClientCandidateV1[] | undefined;
        const method = resolveDesktopUiActionClientRpcMethod(input.request.actionId, input.request.input) ?? RPC_METHODS.UI_ACTION_EXECUTE;
        const result = await this.machineRPC(input.machineId, method, input.request, {
            answeringClient: input.answeringClient ?? {},
            proveToOwnApps: true,
            signal: input.signal,
            onResponse: response => {
                const candidates = SocketRpcAnsweringClientCandidatesV1Schema.safeParse(
                    response && typeof response === 'object' && 'answeringClients' in response ? response.answeringClients : undefined,
                );
                if (candidates.success) answeringClients = candidates.data;
            },
        });
        return { result, ...(answeringClients === undefined ? {} : { answeringClients }) };
    }

    send(event: string, data: any) {
        if (event === MACHINE_LIVE_STREAM_SOCKET_EVENT) {
            this.sendMachineLiveStreamRelayEnvelope(data);
            return true;
        }
        if (this.config?.isCurrent?.() === false) throw new StaleServerGenerationError();
        this.socket!.emit(event, data);
        return true;
    }

    /**
     * The current socket.io connection id, or '' when not connected. Used to target per-tab
     * live-stream relay delivery (`io.to(socketId)`) so a viewer's frames reach exactly this tab
     * (C4). It changes across reconnects, so callers must read it at relay-open time.
     */
    getSocketId(): string {
        return this.socket?.id ?? '';
    }

    /**
     * Lend this connected Account socket to a scoped caller that names the same Home with the
     * same bearer, so a page keeps one user-scoped socket per Account and Home. A second one
     * would receive the Account's whole update stream for nobody. The lent client is pinned to
     * this socket installation and credential: once either is replaced it reports disconnected
     * and refuses to emit, so a captured caller can never be retargeted to another Home.
     */
    lendScopedSocketClient(target: Readonly<{ serverUrl: string; reachabilityServerUrl?: string; token: string; certificateEndpoint?: PreparedHomeCertificateEndpoint }>): ScopedSocketClient | null {
        return this.lendConnectedAccountSocket(config => {
            const endpointKey = createServerUrlComparableKey(config.endpoint);
            return Boolean(config.token && config.token === target.token && endpointKey
                && config.certificateEndpoint?.endpoint.leaseId === target.certificateEndpoint?.endpoint.leaseId
                && endpointKey === createServerUrlComparableKey(target.reachabilityServerUrl ?? target.serverUrl));
        });
    }

    private lendConnectedAccountSocket(matches: (config: SyncSocketConfig) => boolean): ScopedSocketClient | null {
        const config = this.config;
        const socket = this.socket;
        if (!config || !socket?.connected || config.request || config.isCurrent?.() === false) return null;
        if (this.socketClientType !== 'user-scoped' || this.currentConnectionState.phase === 'auth_failed') return null;
        if (!matches(config) || !config.serverId || !config.credentials
            || !isAppliedActiveServerCredentialAdmitted(config.serverId, config.credentials)) return null;
        const token = config.token;
        const isCurrent = () => this.socket === socket && this.config === config && config.token === token
            && config.isCurrent?.() !== false;
        const listeners: Array<readonly [string, (...args: any[]) => void]> = [];
        let released = false;
        const requireUsable = () => {
            if (released || !isCurrent() || !socket.connected) {
                throw createRpcCallError({ error: 'Socket not connected', errorCode: RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE });
            }
            return socket;
        };
        return {
            get connected() { return !released && isCurrent() && socket.connected; },
            emitWithAck: (event, payload) => requireUsable().emitWithAck(event, payload),
            timeout: (ms) => requireUsable().timeout(ms),
            emit: (event, payload) => { requireUsable().emit(event, payload); },
            on: (event, listener) => {
                if (released) return;
                socket.on(event, listener);
                listeners.push([event, listener]);
            },
            off: (event, listener) => {
                socket.off(event, listener);
                const index = listeners.findIndex(([e, l]) => e === event && l === listener);
                if (index >= 0) listeners.splice(index, 1);
            },
            getSocketId: () => !released && isCurrent() && socket.connected ? socket.id ?? '' : '',
            // The connection owner keeps the socket; a caller's disconnect only drops its listeners.
            disconnect: () => {
                released = true;
                for (const [event, listener] of listeners.splice(0)) socket.off(event, listener);
            },
        };
    }

    /**
     * Register an inbound machine-scoped reverse-RPC handler (daemon -> server -> this UI).
     *
     * The daemon for `machineId` invokes `<machineId>:<method>` over its persistent machine socket;
     * the server forwards it to whichever client joined the matching rpc room. By emitting
     * `rpc-register` for the prefixed method this user-scoped socket joins that room and answers the
     * resulting `rpc-request` events from {@link handleInboundMachineRpcRequest}. Registration is
     * reconnect-safe: every (re)connect re-emits `rpc-register` for all installed handlers.
     *
     * Machine-scoped e2ee + fail-closed: request params are decrypted, and the ack re-encrypted, with
     * the per-machine key; a missing key, missing handler, or decrypt failure yields a fail-closed
     * error the calling daemon treats as "no UI reachable".
     *
     * @returns a disposer that unregisters the handler (leaving the rpc room when connected).
     */
    registerMachineScopedRpcHandler(
        machineId: string,
        method: string,
        handler: InboundMachineRpcHandler,
        options?: Readonly<{ settleInFlight?: boolean }>,
    ): () => void {
        const prefixedMethod = `${machineId}:${method}`;
        if (this.inboundMachineRpcHandlers.has(prefixedMethod)) {
            for (const [controller, request] of this.activeInboundMachineRpcRequests) {
                if (request.method === prefixedMethod) controller.abort('rpc-handler-replaced');
            }
        }
        this.inboundMachineRpcHandlers.set(prefixedMethod, handler);
        if (this.socketClientType === 'user-scoped') {
            this.socket?.emit(SOCKET_RPC_EVENTS.REGISTER, { method: prefixedMethod });
        }
        return () => {
            if (this.inboundMachineRpcHandlers.get(prefixedMethod) === handler) {
                this.inboundMachineRpcHandlers.delete(prefixedMethod);
                // Navigation withdraws admission, not custody of an accepted
                // Action. Its ACK must precede room withdrawal, which otherwise
                // tells the daemon to abandon the still-knowable receipt.
                const unregister = () => {
                    if (this.inboundMachineRpcHandlers.has(prefixedMethod)
                        || [...this.activeInboundMachineRpcRequests.values()].some(request => request.method === prefixedMethod)) return;
                    if (this.socketClientType === 'user-scoped') {
                        this.socket?.emit(SOCKET_RPC_EVENTS.UNREGISTER, { method: prefixedMethod });
                    }
                };
                let settling = false;
                for (const [controller, request] of this.activeInboundMachineRpcRequests) {
                    if (request.method !== prefixedMethod) continue;
                    if (options?.settleInFlight) {
                        settling = true;
                        this.activeInboundMachineRpcRequests.set(controller, { ...request, onResponseSettled: unregister });
                    } else controller.abort('rpc-handler-retired');
                }
                if (!settling && this.socketClientType === 'user-scoped') {
                    this.socket?.emit(SOCKET_RPC_EVENTS.UNREGISTER, { method: prefixedMethod });
                }
            }
        };
    }

    /**
     * Desktop reverse browser-recording capture (W2C-BA-1 / RU2 G1). Binds the already-built UI
     * capture handler to the machine-scoped `ui.browser.recording.captureFrame` reverse method so the
     * spawned cli daemon (a SEPARATE OS process that cannot `invokeDesktopHost` the desktop Wry WebView)
     * can ask THIS desktop UI to capture one reference-only frame from the view it owns. Without this
     * registration the reverse channel fails closed (`browser_recording_capture_adapter_missing`).
     *
     * Reference-only + fail-closed end to end (BRW-15): only a local file path + metadata cross back.
     *
     * @returns a disposer that unregisters the reverse-capture handler.
     */
    installBrowserRecordingReverseCapture(machineId: string): () => void {
        return this.registerMachineScopedRpcHandler(
            machineId,
            RPC_METHODS.UI_BROWSER_RECORDING_CAPTURE_FRAME,
            (params) => handleUiBrowserRecordingCaptureFrameRequest(params),
        );
    }

    installBrowserAutomationReverseDispatch(
        machineId: string,
        view: Readonly<{ browserSessionId: string; viewId: string; sessionId: string }>,
    ): () => void {
        return this.registerMachineScopedRpcHandler(machineId, uiBrowserAutomationDispatchMethod(view), async (params, context) => {
            const { handleUiBrowserAutomationDispatchRequest } = await import('@/sync/domains/browser/automation/reverseDispatchHandler');
            return handleUiBrowserAutomationDispatchRequest(params, view, context);
        });
    }

    async emitWithAck<T = any>(
        event: string,
        data: any,
        opts?: {
            timeoutMs?: number | null;
            onIssued?: () => void;
            signal?: AbortSignal;
            cancelRequestId?: string;
        },
    ): Promise<T> {
        const releaseRequestLease = userRequestLeaseOwner.acquire();
        try {
            return await emitWithAckCancellable<T>({
                socket: this.requireRpcSocket(),
                event,
                payload: data,
                timeoutMs: opts?.timeoutMs,
                onIssued: opts?.onIssued,
                signal: opts?.signal,
                requestId: opts?.cancelRequestId,
            });
        } catch (error) {
            throw await this.coerceAckTimeoutAuthError(error);
        } finally {
            releaseRequestLease();
        }
    }

    private requireRpcSocket(): Socket {
        if (this.config?.isCurrent?.() === false) throw new StaleServerGenerationError();
        if (this.config?.credentials === null || this.currentConnectionState.phase === 'auth_failed') {
            throw createNotAuthenticatedError();
        }
        const socket = this.socket;
        if (!socket || socket.connected === false) {
            throw createRpcCallError({ error: 'Socket not connected', errorCode: RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE });
        }
        return socket;
    }

    //
    // HTTP Requests
    //

    /**
     * Bind a direct request to one prepared socket configuration. This is the
     * sole direct-HTTP owner: callers may retain the returned request while
     * awaiting feature decisions, but cannot re-target it to a later socket
     * configuration.
     */
    createRequestForPreparedTarget(target: PreparedSocketRequestTarget): ServerResponseRequest {
        const socket = this;
        const config = this.config;
        const isCapturedConfigCurrent = () => socket.config === config && socket.isPreparedRequestTargetCurrent(target);
        function request(path: string, init?: RequestInit, options?: ServerFetchOptions): Promise<Response>;
        function request<T>(path: string, init: RequestInit | undefined, options: ServerFetchOptions | undefined, consumeResponse: (response: Response) => Promise<T>): Promise<T>;
        async function request<T>(path: string, init?: RequestInit, options?: ServerFetchOptions, consumeResponse?: (response: Response) => Promise<T>): Promise<Response | T> {
            if (!isCapturedConfigCurrent()) throw new StaleServerGenerationError();
            return consumeResponse ? await socket.request(path, init, options, consumeResponse) : await socket.request(path, init, options);
        }
        const credentials = config?.credentials;
        if (!credentials || !isCapturedConfigCurrent()) return request;
        // Sync prepares its request during restore, before the Account socket
        // may have connected. Borrow the observation of this same configuration
        // when a reader asks for it. Each borrow keeps the cancellation signal
        // of the transport it reads, including after this Home reconnects.
        return bindCurrentAccountEncryptionObservation(request, () => {
            const signal = socket.requestConfigurationAbortController.signal;
            if (signal.aborted || !isCapturedConfigCurrent()) return null;
            const binding = socket.getAccountEncryptionObservationBinding(credentials);
            if (!binding) return null;
            const isCurrent = () => !signal.aborted && isCapturedConfigCurrent()
                && socket.getAccountEncryptionObservationBinding(credentials) === binding;
            return {
                ...binding,
                isCurrent,
                read: async readerSignal => {
                    if (!isCurrent()) throw new StaleServerGenerationError();
                    const identity = await waitForAccountEncryptionObservation(binding.read(readerSignal), signal);
                    if (!isCurrent()) throw new StaleServerGenerationError();
                    return identity;
                },
                readWitness: async readerSignal => {
                    if (!isCurrent()) throw new StaleServerGenerationError();
                    const witness = await waitForAccountEncryptionObservation(binding.readWitness(readerSignal), signal);
                    if (!isCurrent()) throw new StaleServerGenerationError();
                    return witness;
                },
                peek: () => isCurrent() ? binding.peek() : null,
            };
        });
    }

    /** Logical active callers borrow the installed carrier, never reconstruct it from profiles. */
    createReadTransportForActiveServer(target: Pick<PreparedSocketRequestTarget, 'endpoint' | 'serverId' | 'generation'>): CapturedServerReadTransport | undefined {
        const config = this.config;
        if (!config || config.request) return undefined;
        return this.createReadTransportForPreparedTarget({
            ...target,
            ...(config.runtimeOrigin ? { runtimeOrigin: config.runtimeOrigin } : {}),
            ...(config.carrier ? { carrier: config.carrier } : {}),
            ...(config.homeCarrier !== undefined ? { homeCarrier: config.homeCarrier } : {}),
        });
    }

    /** An explicit Account reader can share the installed transport when both captures match. */
    createReadTransportForCapturedAccount(target: PreparedSocketRequestTarget & Readonly<{
        credentials: AuthCredentials;
        certificateEndpoint?: PreparedHomeCertificateEndpoint;
    }>): CapturedServerReadTransport | undefined {
        const config = this.config;
        if (!config?.credentials || !this.isPreparedRequestTargetCurrent(target)
            || (config.runtimeOrigin ?? config.endpoint) !== (target.runtimeOrigin ?? target.endpoint)
            || config.certificateEndpoint !== target.certificateEndpoint
            || resolveAuthCredentialsScopeKey({ ...config.credentials, token: config.token }) !== resolveAuthCredentialsScopeKey(target.credentials)) {
            return undefined;
        }
        return this.createReadTransportForPreparedTarget(target);
    }

    /** Pending reads borrow this actual configuration, never a later matching profile. */
    createReadTransportForPreparedTarget(target: PreparedSocketRequestTarget): CapturedServerReadTransport | undefined {
        const config = this.config;
        if (!config) return undefined;
        if (!this.isPreparedRequestTargetCurrent(target)) throw new StaleServerGenerationError();
        if (config.request || !config.credentials) return undefined;
        const capturedToken = config.token;
        const controller = this.requestConfigurationAbortController;
        const socket = this;
        const request = this.createRequestForPreparedTarget(target);
        const { runtimeOrigin, certificateEndpoint } = config;
        // Recovery can change the token without replacing the configuration. Only the incumbent HTTP request may admit its own recovery.
        const isCurrent = () => socket.config === config && socket.requestConfigurationAbortController === controller
            && !controller.signal.aborted && config.token === capturedToken && socket.isPreparedRequestTargetCurrent(target);
        const canLend = () => isCurrent() && config.runtimeOrigin === runtimeOrigin && config.certificateEndpoint === certificateEndpoint;
        const transport = createCapturedServerReadTransport({
            serverId: target.serverId,
            credentials: { ...config.credentials, token: capturedToken },
            prepared: { ...target, runtimeOrigin, certificateEndpoint, endpointUrl: target.endpoint, scope: controller, request },
        });
        return lendHttpConditionalTransportScope<CapturedServerReadTransport>({
            serverId: transport.serverId,
            get key() { return transport.key; },
            scope: controller,
            async read(path, init, options, consumeResponse) {
                if (!isCurrent()) throw new StaleServerGenerationError();
                return await transport.read(path, init, options, consumeResponse);
            },
        }, transport, canLend);
    }

    private isPreparedRequestTargetCurrent(target: PreparedSocketRequestTarget): boolean {
        const config = this.config;
        // The runtime origin is the lease's current loopback listener, not the target: a
        // same-generation republication (a native listener restart) moves it in place and
        // every request below is issued through the moved origin. Pinning it here left a
        // prepared Sync target refusing every request after the first restart.
        return Boolean(
            config
            && config.endpoint === target.endpoint
            && config.serverId === target.serverId
            && config.generation === target.generation
            && config.carrier === target.carrier
            && (config.homeCarrier ?? null) === (target.homeCarrier ?? null),
        );
    }

    request(path: string, options?: RequestInit, requestOptions?: ServerFetchOptions): Promise<Response>;
    request<T>(path: string, options: RequestInit | undefined, requestOptions: ServerFetchOptions | undefined, consumeResponse: (response: Response) => Promise<T>): Promise<T>;
    async request<T>(path: string, options?: RequestInit, requestOptions: ServerFetchOptions = {}, consumeResponse?: (response: Response) => Promise<T>): Promise<Response | T> {
        if (!this.config) {
            throw new Error('SyncSocket not initialized');
        }
        const config = this.config;
        if (config.request) {
            if (config.isCurrent?.() === false) throw new StaleServerGenerationError();
            const result = consumeResponse
                ? await config.request(path, options, requestOptions, consumeResponse)
                : await config.request(path, options, requestOptions);
            if (this.config !== config || config.isCurrent?.() === false) throw new StaleServerGenerationError();
            return result;
        }
        if (config.credentials === null) throw createNotAuthenticatedError();
        const snapshot = getActiveServerSnapshot();
        const hasPreparedTarget = Boolean(
            config.serverId
            && config.generation !== undefined,
        );
        const endpoint = config.endpoint;
        const serverId = config.serverId ?? snapshot.serverId;
        const generation = config.generation ?? snapshot.generation;
        const url = `${endpoint}${path}`;
        const method = String(options?.method ?? 'GET').toUpperCase();
        const idempotentRead = isIdempotentServerRead(method, path);
        let credentialsToken: string;
        type RequestResult = InFlightHttpRequestResult & Readonly<{ consumption?: Readonly<{ value: T }> }>;
        const dispatch = async (request: ServerResponseRequest): Promise<RequestResult> => consumeResponse
            ? await request(path, options, requestOptions, async response => ({ response, consumption: { value: await consumeResponse(response) } }))
            : { response: await request(path, options, requestOptions) };
        let issueRequest: () => Promise<RequestResult>;
        let isCurrent: () => boolean;
        let acceptsRecoveredConfiguration: ((recovery: RecoveredHttpRequestConfiguration) => boolean) | null = null;
        let acceptsRejectedConfiguration: (() => boolean) | null = null;
        let unsubscribeCredentialChanges: (() => void) | null = null;

        try {
            if (hasPreparedTarget) {
                const capturedServerId = config.serverId!;
                const capturedGeneration = config.generation!;
                const capturedToken = config.token;
                const capturedRuntimeOrigin = config.runtimeOrigin;
                const capturedCarrier = config.carrier;
                const capturedHomeCarrier = config.homeCarrier ?? null;
                const capturedCertificate = config.certificateEndpoint;
                const requestConfigurationAbortController = this.requestConfigurationAbortController;
                let recoveredToken: string | null = null;
                const isPreparedConfigOwned = () => (
                    this.config === config
                    && this.config.endpoint === endpoint
                    && this.config.serverId === capturedServerId
                    && this.config.generation === capturedGeneration
                    && this.config.token === capturedToken
                    && this.config.runtimeOrigin === capturedRuntimeOrigin
                    && this.config.carrier === capturedCarrier
                    && (this.config.homeCarrier ?? null) === capturedHomeCarrier
                    && this.config.certificateEndpoint === capturedCertificate
                    && this.requestConfigurationAbortController === requestConfigurationAbortController
                );
                const isPreparedConfigCurrent = () => (
                    isPreparedConfigOwned()
                    && config.credentials !== null
                    && !requestConfigurationAbortController.signal.aborted
                );
                let ownRejectedCredentialRemoved = false;
                let credentialReplaced = false;
                if (!idempotentRead) {
                    unsubscribeCredentialChanges = subscribeHomeCredentialChange((event, { accountLeft }) => {
                        if (event.kind === 'credentials_set' && (config.credentials === undefined || accountLeft)
                            && areServerProfileIdentifiersEquivalent(event.serverId, capturedServerId)) {
                            credentialReplaced = true;
                        }
                    });
                    acceptsRejectedConfiguration = () => (
                        ownRejectedCredentialRemoved
                        && !credentialReplaced
                        && isPreparedConfigOwned()
                        && requestConfigurationAbortController.signal.aborted
                        && requestConfigurationAbortController.signal.reason === 'credentials-changed'
                    );
                }
                acceptsRecoveredConfiguration = (recovery) => (
                    recovery.rejectedToken === capturedToken
                    && this.config === config
                    && this.config.endpoint === endpoint
                    && this.config.serverId === capturedServerId
                    && this.config.generation === capturedGeneration
                    && this.config.runtimeOrigin === capturedRuntimeOrigin
                    && this.config.carrier === capturedCarrier
                    && (this.config.homeCarrier ?? null) === capturedHomeCarrier
                    && this.config.certificateEndpoint === capturedCertificate
                    && this.config.token === recovery.recoveredToken
                    && recovery.isCurrent()
                );
                // A refused Home retires its requests when it withdraws the carrier.
                isCurrent = isPreparedConfigCurrent;
                if (!isCurrent()) {
                    throw new StaleServerGenerationError();
                }
                if (!isServerRuntimeTransportPublished({ serverId: capturedServerId, carrier: capturedCarrier })
                    || (capturedCarrier === 'iroh' && !capturedRuntimeOrigin && !capturedHomeCarrier)) {
                    throw new ServerScopedTransportUnavailableError();
                }
                // Older standalone configurations have no published Account holder.
                if (config.credentials === undefined) {
                    await TokenStorage.getCredentialsForServerUrl(endpoint, { serverId: capturedServerId });
                    if (!isCurrent()) {
                        throw new StaleServerGenerationError();
                    }
                }
                const requestAtPreparedTarget = createServerFetchAtEndpoint({
                    endpointUrl: endpoint,
                    ...(capturedRuntimeOrigin ? { runtimeOrigin: capturedRuntimeOrigin } : {}),
                    ...(capturedHomeCarrier ? { homeCarrier: capturedHomeCarrier } : {}),
                    ...(capturedCertificate ? { certificateEndpoint: capturedCertificate } : {}),
                    credentials: { ...config.credentials, token: capturedToken },
                    ...(config.credentials ? { readCurrentCredentials: () => config.credentials ?? null } : {}),
                    serverId: capturedServerId,
                    signal: requestConfigurationAbortController.signal,
                    superviseReachability: true,
                    recoverStoredCredentials: true,
                    isCurrent: isPreparedConfigCurrent,
                    ...(acceptsRejectedConfiguration ? {
                        onRejectedStoredCredentials: (rejectedToken: string) => {
                            // The HTTP owner invalidated exactly the bearer it issued. The
                            // App's current credential can differ from its original readiness key.
                            ownRejectedCredentialRemoved = config.credentials !== undefined || rejectedToken === capturedToken;
                        },
                    } : {}),
                    onRecoveredCredentials: (credentials, issuedToken) => {
                        if (!isPreparedConfigCurrent()) return false;
                        if (config.credentials) return this.acceptRecoveredAppCredentials(config, credentials, issuedToken);
                        recoveredToken = credentials.token;
                        return true;
                    },
                });
                credentialsToken = config.credentials?.token ?? capturedToken;
                issueRequest = async () => {
                    try {
                        const result = await dispatch(requestAtPreparedTarget);
                        const { response } = result;
                        let recovery: RecoveredHttpRequestConfiguration | undefined;
                        if (recoveredToken && recoveredToken !== capturedToken) {
                            if (!isPreparedConfigCurrent()) throw new StaleServerGenerationError();
                            const isRecoveredConfigurationCurrent = this.adoptRecoveredHttpToken({
                                config,
                                rejectedToken: capturedToken,
                                recoveredToken,
                            });
                            if (!isRecoveredConfigurationCurrent) throw new StaleServerGenerationError();
                            recovery = {
                                rejectedToken: capturedToken,
                                recoveredToken,
                                isCurrent: isRecoveredConfigurationCurrent,
                            };
                        }
                        return { ...result, ...(recovery ? { recovery } : {}) };
                    } catch (error) {
                        if (!isCurrent()) throw new StaleServerGenerationError();
                        throw error;
                    }
                };
            } else {
                // Legacy configuration without an immutable prepared target retains
                // its historical active-Home lookup behavior. Production Sync
                // initialization always supplies the prepared branch above.
                if (
                    serverId !== snapshot.serverId
                    || generation !== snapshot.generation
                ) {
                    throw new StaleServerGenerationError();
                }
                const endpointComparableKey = createServerUrlComparableKey(endpoint);
                const activeServerComparableKey = createServerUrlComparableKey(snapshot.serverUrl);
                const serverLookupOptions =
                    endpointComparableKey
                    && activeServerComparableKey
                    && endpointComparableKey === activeServerComparableKey
                    && serverId
                        ? { serverId }
                        : undefined;
                const credentials = await TokenStorage.getCredentialsForServerUrl(endpoint, serverLookupOptions);
                if (!credentials) {
                    throw new Error('No authentication credentials');
                }
                const afterCredentialRead = getActiveServerSnapshot();
                if (
                    afterCredentialRead.serverId !== serverId
                    || afterCredentialRead.generation !== generation
                ) {
                    throw new StaleServerGenerationError();
                }
                credentialsToken = credentials.token;
                isCurrent = () => {
                    const current = getActiveServerSnapshot();
                    return current.generation === generation && current.serverId === serverId;
                };
                issueRequest = async () => {
                    const headers = new Headers(options?.headers);
                    headers.set('Authorization', `Bearer ${credentials.token}`);
                    const init = { ...options, headers };
                    const policy = { includeAuth: false, ...requestOptions };
                    return consumeResponse
                        ? await serverFetch(url, init, policy, async response => ({ response, consumption: { value: await consumeResponse(response) } }))
                        : { response: await serverFetch(url, init, policy) };
                };
            }

            const hasBody = options?.body != null;
            const hasSignal = Boolean(options?.signal);

            const canDedupe =
                (method === 'GET' || method === 'HEAD')
                && !hasBody
                && !hasSignal
                && !consumeResponse
                && options?.cache !== 'no-store';

            const requestKey = canDedupe
                // Intentionally exclude `snapshot.generation` from the de-dupe key so concurrent callers still share
                // a single in-flight fetch even if the active server generation changes while bootstrapping.
                ? `${serverId ?? ''}:${method}:${url}:read:${requestOptions.recoveryRead ?? 'unbounded'}:tk:${getOrCreateTokenCacheKey(credentialsToken)}:ct:${config.certificateEndpoint?.endpoint.leaseId ?? ''}`
                : null;

            let result: RequestResult;
            if (requestKey) {
                const carrier = hasPreparedTarget ? config.homeCarrier : null;
                let inFlightRequests = this.inFlightHttpRequestsByKey;
                if (carrier) {
                    inFlightRequests = this.inFlightHttpRequestsByCarrier.get(carrier) ?? new Map();
                    this.inFlightHttpRequestsByCarrier.set(carrier, inFlightRequests);
                }
                const existing = inFlightRequests.get(requestKey);
                if (existing) {
                    result = await existing;
                } else {
                    const promise = issueRequest();
                    inFlightRequests.set(requestKey, promise);
                    try {
                        result = await promise;
                    } finally {
                        inFlightRequests.delete(requestKey);
                    }
                }
                // Always return a clone when de-duping to keep bodies readable per caller.
                result = { ...result, response: result.response.clone() };
            } else {
                result = await issueRequest();
            }

            if (!isCurrent() && !(result.recovery && acceptsRecoveredConfiguration?.(result.recovery))) {
                // The exact write was definitively refused before its own rejected
                // bearer was removed. Preserve that no-commit outcome, never its
                // old body or authority; any replacement still takes the stale path.
                if (result.response.status === 401 && acceptsRejectedConfiguration?.()) {
                    if (consumeResponse && result.consumption) return result.consumption.value;
                    return new Response(null, { status: 401 });
                }
                throw new StaleServerGenerationError();
            }

            const response = result.response;

            // Best-effort server time calibration using the HTTP Date header ("server now").
            // This avoids deriving "now" from potentially stale resource timestamps (e.g. session.updatedAt).
            try {
                const dateHeader = response.headers.get('date');
                if (dateHeader) {
                    const serverNow = Date.parse(dateHeader);
                    if (!Number.isNaN(serverNow)) {
                        observeServerTimestamp(serverNow);
                    }
                }
            } catch {
                // Best-effort only
            }

            if (consumeResponse) {
                if (!result.consumption) throw new Error('Response consumer did not run');
                return result.consumption.value;
            }
            return response;
        } finally {
            unsubscribeCredentialChanges?.();
        }
    }

    //
    // Token Management
    //

    updateToken(newToken: string) {
        if (this.config && this.config.token !== newToken) {
            this.requestConfigurationAbortController.abort('credentials-changed');
            this.config.token = newToken;

            if (this.socket) {
                this.disconnect();
            }
            this.requestConfigurationAbortController = new AbortController();
            this.connect();
        }
    }

    /**
     * A config-bound request recovered this exact Home credential. Keep future
     * HTTP on the recovered bearer and reconnect the owned socket when one is
     * live; an unrelated staged Home never participates in this decision.
     */
    private adoptRecoveredHttpToken(params: Readonly<{
        config: SyncSocketConfig;
        rejectedToken: string;
        recoveredToken: string;
    }>): (() => boolean) | null {
        if (
            this.config !== params.config
            || this.config.token !== params.rejectedToken
            || !params.recoveredToken
        ) {
            return null;
        }
        const previousRequestConfigurationAbortController = this.requestConfigurationAbortController;
        this.config.token = params.recoveredToken;
        if (this.socket || this.socketTransport) {
            this.disconnect();
            const recoveredRequestConfigurationAbortController = new AbortController();
            this.requestConfigurationAbortController = recoveredRequestConfigurationAbortController;
            this.connect();
            return () => (
                this.config === params.config
                && this.config.token === params.recoveredToken
                && this.requestConfigurationAbortController === recoveredRequestConfigurationAbortController
                && !recoveredRequestConfigurationAbortController.signal.aborted
            );
        }
        return () => (
            this.config === params.config
            && this.config.token === params.recoveredToken
            && this.requestConfigurationAbortController === previousRequestConfigurationAbortController
            && !previousRequestConfigurationAbortController.signal.aborted
        );
    }

    //
    // Private Methods
    //

    private updateStatus(status: ApiSocketStatus) {
        if (status !== 'connected') clearMachineRpcDirectRouteGrants();
        // The resume's reconnect attempt continues the pause; only a settled result ends it.
        if (this.currentStatus === 'paused' && status === 'connecting') return;
        if (this.currentStatus !== status) {
            this.currentStatus = status;
            this.statusListeners.forEach(listener => listener(status));
        }
    }

    /** The Account socket's credential is still the one its Home holds (a same-Account refresh is). */
    private isConfiguredCredentialRetained(): boolean {
        const config = this.config;
        if (!config || config.request || !config.serverId || config.credentials === undefined) return true;
        return config.credentials !== null && isHomeCredentialCurrent(config.serverId, config.credentials);
    }

    private handleReachabilityStateChange(state: ManagedConnectionState): void {
        if (!this.config) {
            return;
        }

        if (state.phase !== 'online') {
            if (this.hasConnectedOnce) {
                this.pendingReconnectNotification = true;
            }
            const supervisor = this.activeConnectionSupervisor;
            this.activeConnectionSupervisor = null;
            void supervisor?.stop();
            void this.socketTransport?.disconnect({ intentional: true });
            return;
        }

        if (!this.isConfiguredCredentialRetained()) return;
        const previousTransport = this.socketTransport;
        try {
            if (this.activeConnectionSupervisor) this.ensureSocketTransport();
        } catch (error) {
            this.setError(error instanceof Error ? error : new Error(String(error)));
            this.updateStatus('error');
            return;
        }

        if (previousTransport !== this.socketTransport && this.activeConnectionSupervisor) {
            const supervisor = this.activeConnectionSupervisor;
            this.activeConnectionSupervisor = null;
            void supervisor.stop();
        }

        const config = this.config;
        if (!this.activeConnectionSupervisor) {
            // Home readiness proves HTTP, not the socket subscription. Keep real
            // dial demand/backoff at the existing transport supervisor, so a
            // healthy ping cannot consume or reset a failed socket's retry.
            const supervisor = createSocketConnectionSupervisor({
                createTransport: () => {
                    this.ensureSocketTransport(true);
                    return this.socketTransport!;
                },
                onStateChange: (socketState) => {
                    if (this.activeConnectionSupervisor !== supervisor || this.config !== config || config.isCurrent?.() === false) return;
                    if (socketState.phase !== 'online' && socketState.lastErrorMessage) {
                        const certificateFailure = config.certificateEndpoint && readHomeClientCertificateFailureCode(socketState.failure?.code);
                        this.setError(certificateFailure
                            ? new HomeClientCertificateTransportError(certificateFailure.code)
                            : new Error(socketState.lastErrorMessage));
                    }
                    if (socketState.phase === 'connecting') {
                        if (!isRetryOfKnownFailure(socketState, this.currentStatus === 'disconnected')) this.updateStatus('connecting');
                    }
                    else if (socketState.phase === 'online') this.updateStatus('connected');
                    else if (socketState.phase === 'auth_failed') {
                        this.updateStatus('error');
                        // The Home refused this sign-in, as it does right after revoking it. An idle page sends no
                        // request that would tell the connection.
                        reportServerReachabilityProbeResult(config.endpoint, { status: 'auth_failed', statusCode: 401 },
                            peekServerReachabilityScope(config.endpoint, config.token, config.certificateEndpoint) ?? undefined,
                            config.token, config.certificateEndpoint);
                    }
                    else {
                        this.updateStatus('disconnected');
                        // A dial after the immediate one failed too. Only the Home's own answer says why, for example
                        // that its gateway stopped accepting this device's certificate.
                        if (socketState.phase === 'offline' && socketState.attempt > 1) {
                            reportServerUnreachable(config.endpoint, new Error(socketState.lastErrorMessage ?? 'Socket dial failed'),
                                config.token, config.certificateEndpoint);
                        }
                    }
                },
            });
            this.activeConnectionSupervisor = supervisor;
        }
        const activeSupervisor = this.activeConnectionSupervisor;
        void activeSupervisor.start().catch((error: unknown) => {
            if (this.activeConnectionSupervisor !== activeSupervisor || this.config !== config || config.isCurrent?.() === false) return;
            this.setError(error instanceof Error ? error : new Error(String(error)));
            this.updateStatus('error');
        });
    }

    private readSocketTransportTarget(config: SyncSocketConfig) {
        if (config.credentials === null) throw createNotAuthenticatedError();
        const snapshot = config.request ? { serverId: config.serverId ?? config.endpoint,
            serverUrl: config.endpoint, generation: config.generation ?? 0,
            carrier: 'https' as const, runtimeOrigin: config.endpoint } : getActiveServerSnapshot();
        const hasCapturedServerTarget = Boolean(
            config.serverId && config.generation !== undefined,
        );
        const carrier = config.carrier ?? (hasCapturedServerTarget ? undefined : snapshot.carrier);
        if (!config.request && !isServerRuntimeTransportPublished({
            serverId: config.serverId ?? snapshot.serverId,
            carrier,
        })) throw new ServerScopedTransportUnavailableError();
        const transportEndpoint = config.runtimeOrigin
            || (hasCapturedServerTarget ? null : resolveActiveServerRuntimeOrigin(snapshot))
            || config.endpoint;
        // A replaced carrier is a replaced transport even when the endpoint URL
        // is unchanged — which is exactly the browser Iroh case, where the URL is
        // always the canonical Home URL — so it belongs in the identity key.
        const homeCarrier = 'homeCarrier' in config
            ? config.homeCarrier ?? null
            : config.request ? null : getActiveServerHomeCarrier();
        const socketRole: HappierSocketRole = config.socketRole ?? { clientType: 'user-scoped' };
        const roleKey = socketRole.clientType === 'user-scoped'
            ? socketRole.clientType
            : socketRole.clientType === 'session-scoped'
                ? `${socketRole.clientType}:${socketRole.sessionId.length}:${socketRole.sessionId}:${socketRole.machineId ?? ''}`
                : `${socketRole.clientType}:${socketRole.machineId.length}:${socketRole.machineId}`;
        const certificateEndpoint = carrier === 'iroh' ? undefined : config.certificateEndpoint;
        const key = JSON.stringify([transportEndpoint, config.token, homeCarrier?.endpointId ?? null,
            certificateEndpoint?.endpoint.leaseId ?? null, roleKey]);
        return { key, socketRole, transportEndpoint, homeCarrier, carrier, certificateEndpoint,
            token: config.credentials?.token ?? config.token };

    }

    private verifyOnlineAccountSocket(signal?: AbortSignal): boolean {
        const config = this.config;
        const incumbent = this.socket;
        const supervisor = this.activeConnectionSupervisor;
        const credentials = config?.credentials;
        if (!config || !credentials || !incumbent?.connected || !supervisor?.verifyOnlineTransport
            || !this.getAccountEncryptionObservationBinding(credentials) || this.socketClientType !== 'user-scoped') return false;
        const isCurrent = () => this.config === config && this.socket === incumbent
            && this.activeConnectionSupervisor === supervisor && config.isCurrent?.() !== false
            && this.isConfiguredCredentialRetained();
        const key = this.socketTransportKey;
        const verify = async (socket: Socket) => { await socket.timeout(SERVER_PEER_LIVENESS_WINDOW_MS).emitWithAck('ping'); };
        supervisor.verifyOnlineTransport({
            signal,
            graceMs: FOREGROUND_SOCKET_VERIFICATION_GRACE_MS,
            isCurrent: () => {
                if (!isCurrent()) return false;
                try { return this.readSocketTransportTarget(config).key === key; }
                catch { return false; } // The carrier owner withdrew admission while probing.
            },
            verifyIncumbent: () => verify(incumbent),
            createCandidate: () => {
                const target = this.readSocketTransportTarget(config);
                console.info('[socket-resume]', { event: 'candidate-dial', graceMs: FOREGROUND_SOCKET_VERIFICATION_GRACE_MS });
                const candidate = this.createSocketTransport(target);
                const observation = this.createAccountObservationForSocket(config, target, credentials,
                    () => this.socket === candidate.socket
                        ? this.isInstalledAccountSocketCurrent(config, target, candidate.socket)
                        : isCurrent(), true);
                // During preparation only the candidate's Account witness may
                // consume updates. The incumbent retains application delivery.
                const observeCurrentness = (raw: unknown) => observation.update(raw);
                candidate.socket.on('update', observeCurrentness);
                const detachCurrentness = () => { candidate.socket.off('update', observeCurrentness); };
                return {
                    transport: candidate.transport,
                    verify: async (verifySignal) => {
                        // The server holds packets until credential currentness,
                        // protected rooms and handlers are installed. This ACK
                        // fences admission of the candidate's Account snapshot.
                        observation.connected();
                        await verify(candidate.socket);
                        if (verifySignal.aborted) return;
                        await withTimeout(
                            observation.binding.readWitness(verifySignal),
                            SERVER_PEER_LIVENESS_WINDOW_MS,
                            'Resume Account currentness',
                        );
                    },
                    isReady: () => observation.binding.peek() !== null,
                    activate: () => {
                        detachCurrentness();
                        this.installSocketTransport(config, target, { ...candidate, observation });
                    },
                    discard: () => {
                        detachCurrentness();
                        observation.dispose();
                    },
                };
            },
        });
        return true;
    }

    private ensureSocketTransport(forceNew = false): void {
        if (!this.config) return;
        const target = this.readSocketTransportTarget(this.config);
        // A managed reconnect asks for a new disposable transport after retiring
        // the previous one, even when its captured Session authority is unchanged.
        if (!forceNew && this.socketTransport && this.socketTransportKey === target.key && this.socket) {
            return;
        }
        this.installSocketTransport(this.config, target);
    }

    private createSocketTransport(target: ReturnType<ApiSocket['readSocketTransportTarget']>) {
        const { transportEndpoint, token, socketRole, carrier, homeCarrier, certificateEndpoint } = target;
        const config = this.config;
        const credentials = config?.credentials;
        const serverId = config?.serverId;
        return createHappierSocket({
            ...resolveSocketIoDial(transportEndpoint, certificateEndpoint),
            connectTimeoutMs: SERVER_PEER_LIVENESS_WINDOW_MS,
            token,
            ...(socketRole.clientType === 'user-scoped' && config && credentials && serverId ? {
                resolveToken: async () => {
                    if (this.config !== config || !config.credentials || config.isCurrent?.() === false) {
                        throw createNotAuthenticatedError();
                    }
                    if (!homeCarrier && !certificateEndpoint) {
                        await recheckPlainHttpHomeForDial({ serverUrl: config.endpoint, runtimeOrigin: transportEndpoint, token: config.token });
                    }
                    const { refreshStoredCredentialsForServer, tokenExpiresSoon } = await import('@/auth/storage/refreshStoredCredentials');
                    if (this.config !== config || !config.credentials || config.isCurrent?.() === false) {
                        throw createNotAuthenticatedError();
                    }
                    const held = config.credentials;
                    if (held.token !== config.token && !tokenExpiresSoon(held.token)) return held.token;
                    const current = await refreshStoredCredentialsForServer({
                        serverUrl: config.endpoint,
                        serverId,
                        credentials: held,
                        runtimeOrigin: transportEndpoint,
                        ...(certificateEndpoint ? { certificateEndpoint } : {}),
                        ...(homeCarrier ? { homeCarrier } : {}),
                    });
                    if (!current || config.isCurrent?.() === false
                        || !this.acceptRecoveredAppCredentials(config, current, held.token)
                        || !isHomeCredentialCurrent(serverId, current)) {
                        throw createNotAuthenticatedError();
                    }
                    return current.token;
                },
            } : {}),
            ...socketRole,
            clientPurpose: 'sync',
            authExtras: {
                ...buildAccountStoredContentCompatibilitySocketAuthV1(
                    CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION,
                ),
                ...(socketRole.clientType === 'user-scoped' ? {
                    // Source wakes can carry the Account rows they just committed.
                    ...buildAccountChangeRowsSocketAuthV1(['account']),
                    deviceLabel: resolveLocalDeviceLabel({ deviceName: Constants.deviceName, platform: Platform.OS }),
                } : {}),
            },
            transports: resolveSocketIoTransportsForCarrier(carrier),
            ...(homeCarrier ? { websocketFactory: homeCarrier.createWebSocket } : {}),
        });
    }

    private isInstalledAccountSocketCurrent(
        config: SyncSocketConfig, target: ReturnType<ApiSocket['readSocketTransportTarget']>, socket: Socket,
    ): boolean {
        return this.socket === socket && this.config === config && config.credentials !== null && config.isCurrent?.() !== false
            && this.socketTransportKey === target.key
            && this.config.certificateEndpoint === target.certificateEndpoint
            && (config.runtimeOrigin || config.endpoint) === target.transportEndpoint
            && ('homeCarrier' in config
                ? config.homeCarrier ?? null
                : config.request ? null : getActiveServerHomeCarrier()) === target.homeCarrier;
    }

    private createAccountObservationForSocket(
        config: SyncSocketConfig,
        target: ReturnType<ApiSocket['readSocketTransportTarget']>,
        credentials: AuthCredentials,
        isCurrent: () => boolean,
        staged?: true,
    ) {
        const { homeCarrier, transportEndpoint, certificateEndpoint } = target;
        return createSocketAccountEncryptionObservation({
            credentials,
            serverId: config.serverId,
            endpointUrl: config.endpoint,
            runtimeOrigin: transportEndpoint,
            homeCarrierEndpointId: homeCarrier?.endpointId ?? certificateEndpoint?.endpoint.leaseId ?? null,
            request: createServerFetchAtEndpoint({ endpointUrl: config.endpoint,
                credentials, serverId: config.serverId, runtimeOrigin: config.runtimeOrigin,
                readCurrentCredentials: () => this.config === config ? config.credentials ?? null : null,
                isCurrent, recoverStoredCredentials: true,
                onRecoveredCredentials: (recovered, issuedToken) => this.acceptRecoveredAppCredentials(config, recovered, issuedToken),
                ...(homeCarrier ? { homeCarrier } : {}),
                ...(certificateEndpoint ? { certificateEndpoint } : {}),
            }),
            isCurrent,
            staged,
        });
    }

    private installSocketTransport(
        transportConfig: SyncSocketConfig,
        target: ReturnType<ApiSocket['readSocketTransportTarget']>,
        candidate?: ReturnType<typeof createHappierSocket> & Readonly<{
            observation: ReturnType<typeof createSocketAccountEncryptionObservation>;
        }>,
    ): void {
        for (const detach of this.detachSocketTransportListeners.splice(0)) detach();
        this.accountEncryptionObservation?.dispose('transport-withdrawal', { retainAdmitted: candidate !== undefined });
        if (!candidate) {
            void this.socketTransport?.disconnect({ intentional: true });
            void this.socketTransport?.destroy();
        }
        const { socket, transport } = candidate ?? this.createSocketTransport(target);
        const { key, socketRole } = target;
        this.socket = socket;
        this.socketClientType = socketRole.clientType;
        this.socketTransport = transport;
        this.socketTransportKey = key;
        const accountScoped = socketRole.clientType === 'user-scoped';
        const statusDemandTransport = accountScoped ? registerExternalSessionStatusDemandTransport(
            transportConfig.serverId ?? getActiveServerSnapshot().serverId,
            (event, payload) => {
                if (socket.connected) {
                    socket.emit(event, payload);
                }
            },
        ) : null;
        const messageContext: SyncSocketMessageContext = Object.freeze({
            serverId: String(transportConfig.serverId ?? '').trim() || null,
        });
        const machineRequestScope = accountScoped ? this.getMachineRequestScope() : null;
        const detachInboundRequests = this.installSocketEventHandlers(socket, statusDemandTransport?.observeEphemeral ?? (() => {}), messageContext, socketRole, machineRequestScope);
        const credentials = transportConfig.credentials;
        const accountEncryptionObservation = candidate?.observation
            ?? (accountScoped && credentials && credentials.token === target.token
                ? this.createAccountObservationForSocket(transportConfig, target, credentials,
                    () => this.isInstalledAccountSocketCurrent(transportConfig, target, socket))
                : null);
        this.accountEncryptionObservation = accountEncryptionObservation;
        const consumptionServerId = transportConfig.serverId ?? getActiveServerSnapshot().serverId;
        const onConnected = () => {
            if (this.socket !== socket || this.config !== transportConfig || transportConfig.isCurrent?.() === false) return;
            if (candidate) candidate.observation.publish();
            else if (accountEncryptionObservation) accountEncryptionObservation.connected();
            else if (accountScoped && this.accountModeRevalidationOnConnect) {
                invalidateAccountEncryptionModeCache({ serverId: transportConfig.serverId, reason: 'transport-withdrawal' });
            }
            this.accountModeRevalidationOnConnect = false;
            this.clearError();
            this.updateStatus('connected');
            if (accountScoped) syncPerformanceTelemetry.recordAppPhase('socket-connected');
            if (machineRequestScope) clearMachineRequestReachabilityForScope(machineRequestScope);
            if (accountScoped) notifyExecutionRunActivityReconnect(consumptionServerId);
            // Reverse-RPC subscriptions belong to the concrete socket.
            if (accountScoped) {
                for (const prefixedMethod of this.inboundMachineRpcHandlers.keys()) {
                    socket.emit(SOCKET_RPC_EVENTS.REGISTER, { method: prefixedMethod });
                }
            }
            statusDemandTransport?.resend();
            if (this.hasConnectedOnce && (this.pendingReconnectNotification || candidate)) {
                if (accountScoped) reconnectUiActionAutomationsV1({ serverId: consumptionServerId,
                    accountId: parseToken(transportConfig.token) });
                this.reconnectedListeners.forEach((listener) => this.observeSubscriberResult(listener()));
            } else if (accountScoped) {
                // A baseline connect (cold open, or a Retry that re-initialized the socket) has nothing to
                // catch up, but a read that failed before it has no other retry. It must not reuse the
                // features answer that failed while the Home was unreachable.
                expireFailedServerFeaturesSnapshotForConnect({ serverId: consumptionServerId });
                publishHomeAccountChange(consumptionServerId, undefined, { source: 'connected', changesCatchUp: true, firstConnect: true });
            }
            this.hasConnectedOnce = true;
            this.pendingReconnectNotification = false;
        };

        this.detachSocketTransportListeners = [
            detachInboundRequests,
            ...(accountScoped ? [attachManagedSessionHumanPresenceSocket({
                serverId: consumptionServerId,
                token: transportConfig.token, socket, transport,
            })] : []),
            ...(accountScoped ? [attachManagedSessionConsumptionSocket({
                serverId: consumptionServerId,
                socket, transport,
                onLiveConsumptionAdmitted: sessionIds => {
                    if (this.socket !== socket || this.config !== transportConfig || transportConfig.isCurrent?.() === false) return;
                    const event = { serverId: consumptionServerId, sessionIds };
                    for (const listener of this.sessionConsumptionAdmittedListeners) listener(event);
                },
            })] : []),
            transport.onConnected(onConnected),
            transport.onDisconnected((event: TransportDisconnectEvent) => {
                if (this.socket !== socket || this.config !== transportConfig || transportConfig?.isCurrent?.() === false) return;
                const visibilityPause = this.visibilityPauseOnDetach || this.pausedSockets.has(transport);
                // A paused transport keeps the admitted Account mode; the next transport's connected() revalidates it.
                if (!visibilityPause) {
                    if (accountEncryptionObservation) accountEncryptionObservation.disconnected();
                    else if (accountScoped) invalidateAccountEncryptionModeCache({ serverId: transportConfig.serverId, reason: 'transport-withdrawal' });
                }
                if (!event.intentional && event.reason === 'io server disconnect' && transportConfig?.request) {
                    // Revocation and expiry are server-forced disconnects, not transient transport loss.
                    const supervisor = this.scopedConnectionSupervisor;
                    if (supervisor?.reportProbeResult) {
                        supervisor.reportProbeResult({ status: 'auth_failed', statusCode: 401 }, supervisor.captureProbeReportScope?.());
                    } else {
                        transportConfig.onCredentialRejected?.();
                    }
                    return;
                }
                // The paused socket's own close notification is the pause, already published.
                if (!visibilityPause || this.currentStatus !== 'paused') this.updateStatus('disconnected');
                if (event.intentional) {
                    return;
                }
                this.pendingReconnectNotification = true;
            }),
            () => statusDemandTransport?.dispose(),
        ];
        if (candidate) onConnected();
    }

    private installSocketEventHandlers(
        socket: Socket,
        observeStatusDemandEphemeral: (update: unknown) => void,
        messageContext: SyncSocketMessageContext,
        socketRole: HappierSocketRole,
        machineRequestScope: MachineReachabilityScope | null,
    ) {
        const installedConfig = this.config;
        const liveStreamLifetime = new AbortController();
        const liveStreamTransport = createMachineLiveStreamSocketTransport({
            emit: (wire) => socket.emit(MACHINE_LIVE_STREAM_SOCKET_EVENT, wire),
            deliver: (decoded) => {
                const liveHandlers = this.getMessageHandlerSnapshot(MACHINE_LIVE_STREAM_SOCKET_EVENT);
                if (liveHandlers) {
                    for (let i = 0; i < liveHandlers.length; i += 1) {
                        this.observeSubscriberResult(liveHandlers[i]!(decoded, messageContext));
                    }
                }
            },
            isCurrent: () => this.socket === socket && this.config === installedConfig && installedConfig?.isCurrent?.() !== false,
            onError: (error) => this.setError(error),
            resolveContent: async (machineId): Promise<ResolvedMachineLiveStreamContent> => {
                if (!installedConfig) throw new MachineLiveStreamPayloadErrorV1('stream_transport_unavailable');
                if (this.socket !== socket || this.config !== installedConfig) throw new MachineLiveStreamPayloadErrorV1('stream_transport_unavailable');
                const initialMode = readMachineStorageModeFromLocalState(machineId);
                const encryption = this.encryption;
                if (initialMode === 'plain') return { mode: initialMode };
                const readyCipher = initialMode === 'e2ee' ? encryption?.getMachineEncryption(machineId) : null;
                if (initialMode === 'e2ee' && readyCipher) return { mode: initialMode, cipher: readyCipher,
                    isCurrent: () => encryption?.getMachineEncryption(machineId) === readyCipher
                        && readMachineStorageModeFromLocalState(machineId) === initialMode };
                const serverId = resolveServerProfileScopeIdForIdentifier(installedConfig.serverId ?? getActiveServerSnapshot().serverId);
                const machine = storage.getState().machines[machineId];
                const samePublishedKey = () => isSameMachinePublishedKey(machine, storage.getState().machines[machineId]);
                // A display shell can still carry its pre-hydration missing-material lock, or a
                // retained availability fact without this process's cipher. Await the canonical
                // list read before admitting content; settled locks and missing keys fail closed.
                if (encryption) {
                    await awaitMachineListHydration({ machineId, serverId, machine, encryption, signal: liveStreamLifetime.signal })
                        .catch(() => { throw new MachineLiveStreamPayloadErrorV1('stream_transport_unavailable'); });
                }
                if (liveStreamLifetime.signal.aborted || this.socket !== socket || this.config !== installedConfig
                    || installedConfig.credentials === null || this.encryption !== encryption || installedConfig.isCurrent?.() === false) {
                    throw new MachineLiveStreamPayloadErrorV1('stream_transport_unavailable');
                }
                const mode = readMachineStorageModeFromLocalState(machineId);
                if (!mode || (initialMode !== null && mode !== initialMode)) {
                    throw new MachineLiveStreamPayloadErrorV1('stream_payload_mode_mismatch');
                }
                if (mode === 'plain') return { mode };
                const cipher = encryption?.getMachineEncryption(machineId);
                if (!samePublishedKey()) throw new MachineLiveStreamPayloadErrorV1('stream_encryption_material_unavailable');
                if (cipher) return { mode, cipher,
                    isCurrent: () => encryption?.getMachineEncryption(machineId) === cipher && samePublishedKey() };
                // An exact Machine read can reopen material after list settlement as well.
                // Reuse the scoped stream's admitted resolver rather than guessing readiness
                // from a stale list status or terminally stopping a valid encrypted frame.
                const credentials = installedConfig.credentials === undefined
                    ? await TokenStorage.getCredentialsForServerUrl(installedConfig.endpoint, { serverId })
                    : installedConfig.credentials;
                if (!credentials || this.config !== installedConfig
                    || installedConfig.credentials === undefined && credentials.token !== installedConfig.token) {
                    throw new MachineLiveStreamPayloadErrorV1('stream_encryption_material_unavailable');
                }
                const content = await resolveMachineLiveStreamContent({
                    machineId, targetServerId: serverId, targetServerUrl: installedConfig.endpoint,
                    targetAccountId: parseToken(credentials.token), token: credentials.token,
                    credentials, encryption, runtimeOrigin: installedConfig.runtimeOrigin,
                    accountEncryptionObservation: this.getAccountEncryptionObservationBinding(credentials) ?? undefined,
                    homeCarrier: installedConfig.homeCarrier ?? undefined,
                    ...(!installedConfig.request && installedConfig.credentials && installedConfig.serverId
                        && typeof installedConfig.generation === 'number' ? {
                            readTransport: this.createReadTransportForPreparedTarget({ ...installedConfig, serverId,
                                generation: installedConfig.generation }),
                        } : {}),
                });
                if (liveStreamLifetime.signal.aborted || this.socket !== socket || this.config !== installedConfig
                    || installedConfig.credentials === null || this.encryption !== encryption || installedConfig.isCurrent?.() === false) {
                    throw new MachineLiveStreamPayloadErrorV1('stream_transport_unavailable');
                }
                return content;
            },
        });
        this.liveStreamTransport = liveStreamTransport;
        const abortInboundRequests = () => {
            for (const [controller, request] of this.activeInboundMachineRpcRequests) {
                if (request.socket === socket) controller.abort('rpc-target-disconnected');
            }
        };
        const detachHandlers: Array<() => void> = [];
        const listen = <Args extends unknown[]>(event: string, handler: (...args: Args) => void) => {
            socket.on(event, handler);
            detachHandlers.push(() => { socket.off(event, handler); });
        };
        listen('server:restarting', (payload: unknown) => {
            const config = this.config;
            if (!config || this.socket !== socket || config !== installedConfig || config.isCurrent?.() === false) return;
            if (config.request) {
                const retryAfterMs = readPlannedRestartRetryAfterMs(payload);
                const supervisor = this.scopedConnectionSupervisor;
                supervisor?.reportProbeResult?.({ status: 'retry_later', reason: 'server_restarting',
                    ...(retryAfterMs ? { retryAfterMs } : {}) }, supervisor.captureProbeReportScope?.());
                return;
            }
            reportServerRestarting(config.endpoint, readPlannedRestartRetryAfterMs(payload), config.token);
        });
        if (socketRole.clientType === 'user-scoped') {
            listen('disconnect', abortInboundRequests);
            listen(SOCKET_RPC_EVENTS.CANCEL, (payload: unknown) => {
                if (this.socket !== socket || this.config !== installedConfig) return;
                const parsed = SocketRpcCancellationPayloadSchema.safeParse(payload);
                if (!parsed.success) return;
                for (const [controller, request] of this.activeInboundMachineRpcRequests) {
                    if (request.socket === socket && request.requestId === parsed.data.requestId) controller.abort('rpc-caller-canceled');
                }
            });
            listen(
                SOCKET_RPC_EVENTS.REQUEST,
                async (
                    data: Readonly<{ method?: unknown; params?: unknown; requestId?: unknown }>,
                    callback: (response: unknown) => void,
                ) => {
                    if (this.socket !== socket || this.config !== installedConfig || installedConfig?.isCurrent?.() === false) {
                        callback({ error: 'RPC target transport retired', errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND });
                        return;
                    }
                    const controller = new AbortController();
                    const requestId = SocketRpcRequestIdSchema.safeParse(data.requestId);
                    this.activeInboundMachineRpcRequests.set(controller, { socket,
                        method: typeof data.method === 'string' ? data.method : '',
                        ...(requestId.success ? { requestId: requestId.data } : {}),
                    });
                    try {
                        const accepted: { effect?: () => Promise<void> } = {};
                        const response = await this.handleInboundMachineRpcRequest(data, {
                            signal: controller.signal,
                            afterResponse: effect => { accepted.effect = effect; },
                        });
                        callback(response);
                        if (this.socket === socket && !controller.signal.aborted && accepted.effect) {
                            fireAndForget(accepted.effect(), { tag: 'apiSocket.afterInboundMachineRpcResponse' });
                        }
                    }
                    finally {
                        const request = this.activeInboundMachineRpcRequests.get(controller);
                        this.activeInboundMachineRpcRequests.delete(controller);
                        request?.onResponseSettled?.();
                    }
                },
            );
        }
        let installedAccountId: string | undefined;
        if (socketRole.clientType === 'user-scoped' && installedConfig) {
            try { installedAccountId = parseToken(installedConfig.token); } catch { /* No Account binding. */ }
        }
        const onApplicationMessage = (event: string, data: unknown) => {
            if (this.socket !== socket || this.config !== installedConfig || installedConfig?.isCurrent?.() === false) return;
            if (event === 'update') {
                this.accountEncryptionObservation?.update(data);
                if (installedAccountId && messageContext.serverId) {
                    applyUiActionAutomationUpdateV1({
                        serverId: messageContext.serverId, accountId: installedAccountId, body: readRecord(data).body,
                    });
                }
            }
            if (event === MACHINE_LIVE_STREAM_SOCKET_EVENT) {
                liveStreamTransport.receive(data);
                return;
            }
            if (event === 'ephemeral') {
                // Only a machine-activity ephemeral can heal Machine reachability; stream and activity
                // ephemerals arrive per token/heartbeat and are parsed by their own consumers.
                if (machineRequestScope && (data as { type?: unknown } | null)?.type === 'machine-activity') {
                    const update = EphemeralUpdateSchema.safeParse(data);
                    if (update.success && update.data.type === 'machine-activity'
                        && update.data.active === true && update.data.reconnected === true) {
                        clearMachineRequestReachabilityForMachine(machineRequestScope, update.data.id);
                    }
                }
                observeStatusDemandEphemeral(data);
            }
            const handlers = this.getMessageHandlerSnapshot(event);
            if (!syncPerformanceTelemetry.isEnabled()) {
                if (!handlers || handlers.length === 0) return;
                for (let i = 0; i < handlers.length; i += 1) {
                    this.observeSubscriberResult(handlers[i]!(data, messageContext));
                }
                return;
            }
            syncPerformanceTelemetry.measure(
                'sync.socket.event',
                { handlers: handlers?.length ?? 0 },
                () => {
                    if (!handlers || handlers.length === 0) {
                        return;
                    }
                    for (let i = 0; i < handlers.length; i += 1) {
                        this.observeSubscriberResult(handlers[i]!(data, messageContext));
                    }
                },
            );
        };
        socket.onAny(onApplicationMessage);
        return () => {
            socket.offAny(onApplicationMessage);
            for (const detach of detachHandlers) detach();
            liveStreamLifetime.abort();
            abortInboundRequests();
        };
    }

    /**
     * Dispatch one inbound machine-scoped reverse-RPC request (the `rpc-request` ack body).
     *
     * Mirrors the daemon-side `RpcHandlerManager.handleRequest` contract so the daemon's
     * `callConnectedClientRpc` round-trips symmetrically: params arrive machine-encrypted with
     * the caller's Account key proof, the
     * response is machine-encrypted back. Every failure mode (no machine key, unknown method, bad
     * params, handler throw) returns a fail-closed payload so the daemon treats it as "no UI" rather
     * than ever observing a fabricated success.
     */
    private async handleInboundMachineRpcRequest(
        request: Readonly<{ method?: unknown; params?: unknown }>,
        context?: InboundMachineRpcContext,
    ): Promise<unknown> {
        const method = typeof request?.method === 'string' ? request.method : '';
        const separatorIndex = method.indexOf(':');
        const machineId = separatorIndex > 0 ? method.slice(0, separatorIndex) : '';
        const handler = this.inboundMachineRpcHandlers.get(method);
        const config = this.config;
        let projected = this.captureProjectedMachineContent(machineId);
        const { capturedEncryption, capturedMachine } = projected;
        if (handler && machineId && context && config && capturedEncryption
            && !projected.usePlaintextParams && !projected.machineEncryption) {
            // Registration can precede the key opening on the first Machine list read.
            const serverId = resolveServerProfileScopeIdForIdentifier(config.serverId ?? getActiveServerSnapshot().serverId);
            await awaitMachineListHydration({ machineId, serverId, machine: capturedMachine,
                encryption: capturedEncryption, signal: context.signal }).catch(error => {
                if (!context.signal.aborted) throw error;
            });
            if (context.signal.aborted || this.config !== config || config.isCurrent?.() === false
                || this.encryption !== capturedEncryption || this.inboundMachineRpcHandlers.get(method) !== handler
                || !isSameMachinePublishedKey(capturedMachine, storage.getState().machines[machineId])) {
                return { error: 'Machine encryption context changed', errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND };
            }
            projected = this.captureProjectedMachineContent(machineId);
        }
        const { usePlaintextParams, machineEncryption, isMachineCurrent } = projected;
        if (handler && usePlaintextParams) {
            // The Machine projection selects the codec. The authenticated Account transport admits Plain replies.
            const accountMode = await this.accountEncryptionObservation?.binding.read(context?.signal).catch(() => null);
            if (accountMode?.mode !== 'plain') {
                return { error: RPC_ERROR_MESSAGES.METHOD_NOT_FOUND, errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND };
            }
        }
        if (!usePlaintextParams && !machineEncryption) {
            // Cannot speak the machine-scoped e2ee envelope — fail closed. The daemon cannot decrypt
            // this non-encrypted body and treats it as an unavailable UI.
            return { error: 'Machine encryption not found', errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND };
        }

        const content: SocketRpcContent = usePlaintextParams
            ? { mode: 'plain' }
            : { mode: 'e2ee', cipher: machineEncryption! };

        let callId: string | null = null;
        const respond = (value: unknown) => socketRpcCodec.encodeResponse(content, value, callId);
        let decryptedParams: unknown;
        try {
            const decoded = await socketRpcCodec.decodeRequestParams(content, request.params, method);
            if (!isMachineCurrent()) {
                return await respond({ error: 'Machine encryption context changed', errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND });
            }
            decryptedParams = decoded.params;
            callId = decoded.callId;
        } catch (error) {
            return await respond({ error: error instanceof Error ? error.message : 'Unable to open RPC content',
                errorCode: readRpcErrorCode(error) ?? RPC_ERROR_CODES.UPDATE_REQUIRED });
        }

        if (!handler) {
            const response = {
                error: RPC_ERROR_MESSAGES.METHOD_NOT_FOUND,
                errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND,
            };
            return await respond(response);
        }

        try {
            if (decryptedParams === null) {
                const response = { error: 'Invalid RPC params' };
                return await respond(response);
            }
            if (!usePlaintextParams) {
                // The Machine key shows which Machine is meant, not who asks. A caller on this Account's own
                // computers or Apps also proves the Account key, which leaves the request before its handler reads it.
                const credentials = config?.credentials;
                const { request: proven, proof } = readProvenMachineRpcAccountRequestV1(
                    { machineId, method: method.slice(separatorIndex + 1) }, decryptedParams);
                // An Account that moved to Plain keeps no current key to prove.
                const admitted = !!proven && !!credentials && (readAccountE2eeCustody(credentials) === 'historical'
                    || verifyRequesterAccountKeyProofV1({ request: proven, proof, accepts: resolveAccountProofKeys(credentials) }));
                if (!admitted) return await respond({ error: RPC_ERROR_MESSAGES.METHOD_NOT_FOUND, errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND });
                decryptedParams = proven.request;
            }
            if (context?.signal.aborted || this.inboundMachineRpcHandlers.get(method) !== handler) {
                return await respond({ error: RPC_ERROR_MESSAGES.METHOD_NOT_FOUND, errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND });
            }
            const accepted: { effect?: () => Promise<void> } = {};
            const result = await handler(decryptedParams, context?.afterResponse
                ? { signal: context.signal, afterResponse: effect => { accepted.effect = effect; } }
                : context);
            const response = await respond(result);
            if (accepted.effect) context?.afterResponse?.(accepted.effect);
            return response;
        } catch (error) {
            const forwardedCause = ActionFailureCauseV1Schema.safeParse(
                error && typeof error === 'object' && 'failureCause' in error ? error.failureCause : undefined,
            );
            const response = {
                error: redactBugReportSensitiveText(error instanceof Error ? error.message : 'Unknown error'),
                ...(readRpcErrorCode(error) ? { errorCode: readRpcErrorCode(error) } : {}),
                failureCause: forwardedCause.success ? forwardedCause.data : projectActionFailureCauseV1(error, 'rpc.handler'),
            };
            return await respond(response);
        }
    }

    private applyManagedConnectionState(state: ManagedConnectionState) {
        this.currentConnectionState = state;
        for (const listener of this.connectionStateListeners) {
            listener(state);
        }
        switch (state.phase) {
            case 'connecting':
                if (!isRetryOfKnownFailure(state, this.currentStatus === 'disconnected')) this.updateStatus('connecting');
                return;
            case 'auth_failed':
                if (this.socketClientType === 'user-scoped') {
                    invalidateAccountEncryptionModeCache({ serverId: this.config?.serverId });
                }
                this.updateStatus('error');
                return;
            case 'online':
                if (this.socketTransport?.isConnected() === true) {
                    this.updateStatus('connected');
                } else if (this.currentStatus === 'disconnected' && !this.activeConnectionSupervisor) {
                    this.updateStatus('connecting');
                }
                return;
            case 'idle':
            case 'shutting_down':
                // Our own stopped or not-yet-started supervision, not a server observation: a pause stays paused.
                if (this.currentStatus !== 'paused') this.updateStatus('disconnected');
                return;
            case 'offline':
                this.updateStatus('disconnected');
                return;
            default:
                this.updateStatus('disconnected');
        }
    }

    private observeSubscriberResult(result: void | Promise<unknown>): void {
        if (!result) return;
        // Preserve typed refusals on the existing error channel. Unexpected failures
        // are published there too, so settling a subscriber never hides its failure.
        void result.catch((error: unknown) => {
            this.setError(error instanceof Error ? error : new Error(String(error)));
        });
    }

    private clearError() {
        this.errorListeners.forEach(listener => listener(null));
    }

    private setError(error: Error) {
        this.errorListeners.forEach(listener => listener(error));
    }

    private async coerceAckTimeoutAuthError(error: unknown): Promise<unknown> {
        const existingDisposition = readRpcRequestDisposition(error);
        const disposition = existingDisposition ?? 'notSent';
        const classifiedError = existingDisposition === null
            ? markRpcRequestDisposition(error, disposition)
            : error;
        if (!isSocketIoAckTimeoutError(error)) {
            return classifiedError;
        }
        if (this.currentConnectionState.phase === 'auth_failed') {
            return markRpcRequestDisposition(createNotAuthenticatedError(), disposition);
        }

        const timeoutMs = readSocketAckAuthSettleTimeoutMs();
        if (timeoutMs <= 0) {
            return classifiedError;
        }

        const authFailed = await this.waitForConnectionAuthFailure(timeoutMs);
        return authFailed
            ? markRpcRequestDisposition(createNotAuthenticatedError(), disposition)
            : classifiedError;
    }

    private async waitForConnectionAuthFailure(timeoutMs: number): Promise<boolean> {
        if (this.currentConnectionState.phase === 'auth_failed') {
            return true;
        }

        return await new Promise<boolean>((resolve) => {
            let timeout: ReturnType<typeof setTimeout> | null = null;
            let listener: ((state: ManagedConnectionState) => void) | null = null;

            const finish = (value: boolean): void => {
                if (timeout) {
                    clearTimeout(timeout);
                    timeout = null;
                }
                if (listener) {
                    this.connectionStateListeners.delete(listener);
                }
                resolve(value);
            };

            listener = (state: ManagedConnectionState): void => {
                if (state.phase === 'auth_failed') {
                    finish(true);
                }
            };

            this.connectionStateListeners.add(listener);
            timeout = setTimeout(() => finish(false), Math.max(0, timeoutMs));
        });
    }
}

//
// Singleton Export
//

export const apiSocket = new ApiSocket();
