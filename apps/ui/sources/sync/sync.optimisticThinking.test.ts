import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { createNotAuthenticatedError } from '@/sync/runtime/connectivity/authErrors';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createAnsweredMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createPlainAccountActionAdmissionHttpResponse } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createAccountTokenForTests } from '@/dev/testkit/harness/homeGovernanceHarness';
import { createPlainSessionByIdResponseFixture, createPlainSessionCurrentProjectionRecordFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { installWebLockManagerMock } from '@/auth/storage/tokenStorage.web.testHelpers';
import type { RenderScreenResult } from '@/dev/testkit/render/renderScreen';
import { act } from 'react-test-renderer';
import { renderHook, standardCleanup } from '@/dev/testkit';
import { createMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import type { ManagedEndpointSupervisor } from '@happier-dev/connection-supervisor';
import { createSocketIoAckTimeoutError } from '@happier-dev/sync-client';
import { PendingResetStartSetResultV1Schema } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import { SessionDisplayProjectionV1Schema, openSessionOwnerDisplayEnvelopeV1, openSessionSharedDisplayEnvelopeV1} from '@happier-dev/protocol/sessions';
import { SessionMetadataTuplePatchV1Schema} from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { projectLegacySessionAccessCapabilitiesV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { SessionCurrentProjectionRecordV1Schema } from '@happier-dev/protocol/sessions/listing/response';
import { SESSION_HUMAN_PRESENCE_VISIBLE_REPLACE_EVENT, SessionHumanPresenceVisibleReplaceV1Schema, SessionHumanPresenceVisibleReplaceResultV1Schema } from '@happier-dev/protocol/sessions';
import { SESSION_CONSUMPTION_REPLACE_EVENT, SessionConsumptionReplaceV1Schema, SessionConsumptionReplaceAckV1Schema } from '@happier-dev/protocol/sessions';
import { createSessionMetadataHttpBoundary } from '@/dev/testkit/harness/sessionMetadataHttpBoundary';
import { createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import type { ResumeSessionOptions } from '@/sync/ops/sessions';

vi.mock('socket.io-client', async (importOriginal) =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));

// Sync imports persistence, which instantiates MMKV. Mock it for deterministic tests.
const kvStore = vi.hoisted(() => new Map<string, string>());
vi.mock('react-native-mmkv', () => {
    class MMKV {
        getString(key: string) {
            return kvStore.get(key);
        }
        set(key: string, value: string) {
            kvStore.set(key, value);
        }
        delete(key: string) {
            kvStore.delete(key);
        }
        getAllKeys() {
            return [...kvStore.keys()];
        }
        clearAll() {
            kvStore.clear();
        }
    }

    return { MMKV };
});

const appStateAddListener = vi.hoisted(() => vi.fn(() => ({ remove: vi.fn() })));
const runtimeFetchWithServerReachabilityMock = vi.hoisted(() => vi.fn());
vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock(
        {
                                            Platform: {
                                                OS: 'web',
                                            },
                                            AppState: {
                                                addEventListener: appStateAddListener as any,
                                            },
                                        }
    );
});

// System-boundary mock: scoped retry behavior is exercised through the real Sync scheduler and
// credential resolver; only the final HTTP transport is replaced so both target servers are deterministic.
vi.mock('@/sync/runtime/connectivity/serverReachabilityRuntimeFetch', () => ({
    runtimeFetchWithServerReachability: runtimeFetchWithServerReachabilityMock,
}));

const ensureSessionRuntimeForPendingInputMock = vi.hoisted(() => vi.fn(async (_options?: ResumeSessionOptions) => ({ type: 'success' as const })));
vi.mock('@/sync/ops', () => ({
    ensureSessionRuntimeForPendingInput: (...args: Parameters<typeof ensureSessionRuntimeForPendingInputMock>) => ensureSessionRuntimeForPendingInputMock(...args),
}));

vi.mock('@/agents/catalog/catalog', () => ({
    AGENT_IDS: ['claude', 'codex'],
    buildWakeResumeExtras: () => ({}),
    getAgentCore: (agentId: string) => ({
        cli: {
            spawnAgent: agentId,
        },
        model: {
            defaultMode: 'default',
            supportsSelection: false,
        },
    }),
    isBundledAgentId: (value: unknown) => typeof value === 'string' && ['claude', 'codex'].includes(value),
    resolveAgentIdFromFlavor: (value: string | null | undefined) =>
        typeof value === 'string' && ['claude', 'codex'].includes(value) ? value : null,
    resolveAgentIdFromSessionMetadata: (metadata: Record<string, unknown> | null | undefined) => {
        const providerId = (metadata?.runtimeDescriptorV1 as { providerId?: unknown } | undefined)?.providerId;
        if (typeof providerId === 'string' && ['claude', 'codex'].includes(providerId)) {
            return providerId;
        }
        const flavor = typeof metadata?.flavor === 'string' ? metadata.flavor : null;
        return typeof flavor === 'string' && ['claude', 'codex'].includes(flavor) ? flavor : null;
    },
}));

vi.mock('@/log', () => ({
    log: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('@/voice/context/voiceHooks', () => ({
    voiceHooks: {
        onSessionFocus: vi.fn(),
        onSessionOffline: vi.fn(),
        onSessionOnline: vi.fn(),
        onMessages: vi.fn(),
        reportContextualUpdate: vi.fn(),
    },
}));

import { Encryption } from '@/sync/encryption/encryption';
import { storage } from './domains/state/storage';
import { useSessionPendingMessages } from './domains/state/storage';
import type { Session } from './domains/state/storageTypes';
import type { SyncMessageTransport } from './sync';
import { apiSocket } from '@/sync/api/session/apiSocket';
import { RPC_ERROR_CODES, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { RpcError } from '@happier-dev/protocol/rpcErrors';
import { HappyError } from '@/utils/errors/errors';
import { TokenStorage } from '@/auth/storage/tokenStorage';
import {
    loadPendingOutboxForSession,
    savePendingOutboxMessage,
} from '@/sync/domains/state/pendingOutboxPersistence';
import { scopedSessionLocalStateKey } from '@/sync/domains/state/sessionLocalStateKeys';
import { clearBrowserRecords, readBrowserRecord, writeBrowserRecord } from '@/sync/domains/state/browserRecordStorage';
import {
    fetchAndApplyPendingMessagesV2,
    replayPersistedPendingOutboxForSession,
} from '@/sync/engine/pending/pendingQueueV2';
import { setActiveServerId, upsertServerProfile } from '@/sync/domains/server/serverProfiles';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import { projectManager } from '@/sync/runtime/orchestration/projectManager';
import {
    captureActiveServerAccountScopeLifetime,
    retireActiveServerAccountScopeLifetime,
} from '@/sync/domains/scope/activeServerAccountScope';

const initialStorageState = storage.getState();

function currentPendingInputFeaturesResponse(): Response {
    return Response.json({
        features: {},
        capabilities: {
            session: {
                runtimeActivity: { protocolVersion: 2 },
                pendingInput: { protocolVersion: 1 },
            },
        },
    });
}

function scopedPendingHomeRead(path: string): Response | null {
    if (path === '/v1/features' || path === '/v1/features/authenticated') return currentPendingInputFeaturesResponse();
    if (path === '/health' || path === '/v1/auth/ping') return new Response(null, { status: 200 });
    if (path === '/v2/account/settings') return Response.json({ content: null, version: 0 });
    return createPlainAccountActionAdmissionHttpResponse(path);
}

async function installScopedPendingOutboxHomeFixture(
    accountIdsByOrigin: ReadonlyMap<string, string>,
    pendingResponse: (path: string, init?: RequestInit) => Response,
): Promise<void> {
    vi.spyOn(TokenStorage, 'getCredentialsForServerUrl').mockImplementation(async (serverUrl) => {
        const accountId = accountIdsByOrigin.get(new URL(serverUrl).origin);
        if (!accountId) return null;
        return { token: createAccountTokenForTests(accountId, {
            expiresAtSeconds: Math.floor(Date.now() / 1000) + 3600,
        }) };
    });
    const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
    setRuntimeFetch(async (input) => {
        const url = new URL(String(input));
        if (!accountIdsByOrigin.has(url.origin)) return new Response(null, { status: 404 });
        return scopedPendingHomeRead(url.pathname) ?? new Response(null, { status: 404 });
    });
    runtimeFetchWithServerReachabilityMock.mockImplementation(async ({ url, init }: { url: string; init?: RequestInit }) => {
        const target = new URL(url);
        if (!accountIdsByOrigin.has(target.origin)) return new Response(null, { status: 404 });
        return scopedPendingHomeRead(target.pathname) ?? pendingResponse(target.pathname, init);
    });
}

function releasedServerV021PendingEnqueueResponse(body: BodyInit | null | undefined): Response {
    const parsed = JSON.parse(String(body)) as {
        localId: string;
        content?: unknown;
        ciphertext?: string;
    };
    return Response.json({
        didWrite: true,
        pending: {
            localId: parsed.localId,
            content: parsed.content ?? { t: 'encrypted', c: parsed.ciphertext },
            status: 'queued',
            position: 0,
            createdAt: 1_000,
            updatedAt: 1_000,
            discardedAt: null,
            discardedReason: null,
            authorAccountId: 'sync-test-account',
        },
        pendingCount: 1,
        pendingVersion: 1,
    });
}

function createSession(params: { sessionId: string; metadata?: Session['metadata'] }): Session {
    const now = Date.now();
    return createSessionFixture({
        id: params.sessionId,
        serverId: getActiveServerSnapshot().serverId,
        encryptionMode: 'e2ee',
        seq: 0,
        createdAt: now,
        updatedAt: now,
        active: true,
        activeAt: now,
        metadata: params.metadata ?? null,
        metadataVersion: 0,
        agentState: null,
        // Mark as ready to avoid the 10s wait-for-ready timeout.
        agentStateVersion: 1,
        thinking: false,
        thinkingAt: 0,
        presence: 'online',
        optimisticThinkingAt: null,
    });
}

function pendingActionAcknowledgement(init?: RequestInit): Response {
    const { requestedAction } = JSON.parse(String(init?.body)) as { requestedAction: unknown };
    return Response.json(PendingResetStartSetResultV1Schema.parse({ didUpdate: true, requestedAction }));
}

function composerAttachmentRawRecord(params: Readonly<{
    text: string;
    instanceId: string;
}>) {
    return {
        role: 'user',
        content: { type: 'text', text: params.text },
        meta: {
            happierStructuredInputV1: {
                v: 1,
                composerAttachments: [{
                    v: 1,
                    instanceId: params.instanceId,
                    attachment: { pluginId: 'com.acme.context', localId: 'context' },
                    key: `context-${params.instanceId}`,
                    value: { itemId: '42' },
                    presentation: { label: 'Context #42', typeLabel: 'Plugin context' },
                }],
            },
        },
    } as const;
}

function tokenForSub(sub: string): string {
    const payload = globalThis.btoa(JSON.stringify({ sub }))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replaceAll('=', '');
    return `e30.${payload}.signature`;
}

function pendingOutboxFixture(params: Readonly<{
    sessionId: string;
    localId: string;
    text: string;
    operation?: 'enqueue' | 'cancel';
}>) {
    const rawRecord = {
        role: 'user' as const,
        content: { type: 'text' as const, text: params.text },
        meta: {},
    };
    return {
        sessionId: params.sessionId,
        localId: params.localId,
        createdAt: 111,
        text: params.text,
        rawRecord,
        operation: params.operation,
        request: {
            v: 1 as const,
            body: JSON.stringify({
                localId: params.localId,
                content: { t: 'plain', v: rawRecord },
                messageRole: 'user',
            }),
        },
    };
}

async function flushPendingOutboxRetryMicrotasks(): Promise<void> {
    for (let index = 0; index < 20; index += 1) {
        await Promise.resolve();
    }
}

function createRpcMethodNotAvailableError(): RpcError {
    return new RpcError('RPC method not available', RPC_ERROR_CODES.METHOD_NOT_AVAILABLE);
}

function createFallbackSafeSessionRpcErrors(): Error[] {
    return [
        new RpcError('RPC method not available', RPC_ERROR_CODES.METHOD_NOT_AVAILABLE),
        new RpcError('Method not found', RPC_ERROR_CODES.METHOD_NOT_FOUND),
        new Error('Socket connect timeout'),
        new Error('connect_error: legacy daemon reconnecting'),
    ];
}

function createAuthFailedEndpointSupervisor(): ManagedEndpointSupervisor {
    return {
        start: async () => {},
        stop: async () => {},
        invalidate: vi.fn(),
        reportFailure: vi.fn(),
        waitUntilOnline: async () => {},
        getState: () => ({
            phase: 'auth_failed',
            reason: 'auth_invalid',
            attempt: 1,
            nextRetryAt: null,
            lastConnectedAt: Date.now(),
            lastDisconnectedAt: Date.now(),
            lastErrorMessage: 'expired token',
            lastProbe: {
                status: 'auth_failed',
                statusCode: 401,
                errorMessage: 'expired token',
            },
        }),
        subscribe: () => vi.fn(),
    };
}

function createAuthProbeEndpointSupervisor(): ManagedEndpointSupervisor {
    let phase: ReturnType<ManagedEndpointSupervisor['getState']>['phase'] = 'online';
    let lastProbe: ReturnType<ManagedEndpointSupervisor['getState']>['lastProbe'] = { status: 'ready' };
    const listeners = new Set<(state: ReturnType<ManagedEndpointSupervisor['getState']>) => void>();
    const readState = (): ReturnType<ManagedEndpointSupervisor['getState']> => ({
        phase,
        reason: phase === 'auth_failed' ? 'auth_invalid' : 'initial_connect',
        attempt: phase === 'auth_failed' ? 2 : 1,
        nextRetryAt: null,
        lastConnectedAt: Date.now(),
        lastDisconnectedAt: phase === 'auth_failed' ? Date.now() : null,
        lastErrorMessage: phase === 'auth_failed' ? 'expired token' : null,
        lastProbe,
    });
    const publish = (): void => {
        const state = readState();
        listeners.forEach((listener) => listener(state));
    };

    return {
        start: async () => {},
        stop: async () => {},
        invalidate: vi.fn(() => {
            phase = 'connecting';
            publish();
            phase = 'auth_failed';
            lastProbe = {
                status: 'auth_failed',
                statusCode: 401,
                errorMessage: 'expired token',
            };
            publish();
        }),
        reportFailure: vi.fn(),
        waitUntilOnline: async () => {},
        getState: readState,
        subscribe: (listener) => {
            listeners.add(listener);
            listener(readState());
            return () => {
                listeners.delete(listener);
            };
        },
    };
}

function createReadyEndpointSupervisor(): ManagedEndpointSupervisor {
    const readState = (): ReturnType<ManagedEndpointSupervisor['getState']> => ({
        phase: 'online',
        reason: 'initial_connect',
        attempt: 1,
        nextRetryAt: null,
        lastConnectedAt: Date.now(),
        lastDisconnectedAt: null,
        lastErrorMessage: null,
        lastProbe: { status: 'ready' },
    });

    return {
        start: async () => {},
        stop: async () => {},
        invalidate: vi.fn(),
        reportFailure: vi.fn(),
        waitUntilOnline: async () => {},
        getState: readState,
        subscribe: (listener) => {
            listener(readState());
            return vi.fn();
        },
    };
}

function createTransientProbeFailureEndpointSupervisor(): ManagedEndpointSupervisor {
    const readState = (): ReturnType<ManagedEndpointSupervisor['getState']> => ({
        phase: 'online',
        reason: 'initial_connect',
        attempt: 1,
        nextRetryAt: null,
        lastConnectedAt: Date.now(),
        lastDisconnectedAt: null,
        lastErrorMessage: null,
        lastProbe: { status: 'ready' },
    });

    return {
        start: async () => {},
        stop: async () => {},
        invalidate: vi.fn(() => {
            throw new Error('Failed to fetch');
        }),
        reportFailure: vi.fn(),
        waitUntilOnline: async () => {},
        getState: readState,
        subscribe: (listener) => {
            listener(readState());
            return vi.fn();
        },
    };
}

// Control retry clocks while leaving IndexedDB's setImmediate transaction scheduler real.
describe('sync.sendMessage optimistic thinking', () => {
    it('releases the pending retry slot when the storage boundary stays unavailable', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        try {
            const sessionId = 'pending-storage-failure';
            const localId = 'pending-storage-failure-local';
            const profile = await upsertServerProfile({ serverUrl: 'https://pending-storage-failure.example.test', name: 'Storage failure' });
            const outboxScope = { serverId: profile.id, accountId: 'account-storage-failure' };
            storage.getState().applySessions([{ ...createSession({ sessionId }), encryptionMode: 'plain' }]);
            vi.spyOn(TokenStorage, 'getCredentialsForServerUrl').mockResolvedValue({
                token: tokenForSub(outboxScope.accountId),
            });
            runtimeFetchWithServerReachabilityMock.mockResolvedValue(currentPendingInputFeaturesResponse());
            const key = scopedSessionLocalStateKey('session-pending-outbox-v1', outboxScope);
            let failedReads = 0;
            const read = IDBObjectStore.prototype.get;
            vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, readKey) {
                if (readKey === key) {
                    failedReads += 1;
                    throw new Error('Storage unavailable');
                }
                return read.call(this, readKey);
            });
            const { sync } = await import('./syncEngine');
            const retries = (sync as unknown as { pendingOutboxOperationRetryTimers: Map<string, unknown> }).pendingOutboxOperationRetryTimers;
            sync.schedulePendingOutboxOperationRetry({ sessionId, localId, outboxScope });
            expect(retries.size).toBe(1);
            await vi.advanceTimersByTimeAsync(1_000);
            await vi.waitFor(() => {
                expect(failedReads).toBeGreaterThan(0);
                expect(retries.size).toBe(0);
            });
            const firstFailureCount = failedReads;
            sync.schedulePendingOutboxOperationRetry({ sessionId, localId, outboxScope });
            expect(retries.size).toBe(1);
            await vi.advanceTimersByTimeAsync(1_000);
            await vi.waitFor(() => {
                expect(failedReads).toBeGreaterThan(firstFailureCount);
                expect(retries.size).toBe(0);
            });
        } finally {
            vi.useRealTimers();
        }
    });
    beforeEach(async () => {
        vi.stubGlobal('indexedDB', new IDBFactory());
        await clearBrowserRecords();
        storage.setState(initialStorageState, true);
        projectManager.clear();
        kvStore.clear();
        const profile = await upsertServerProfile({ serverUrl: 'https://pending-refresh.example.test', name: 'Pending refresh' });
        await setActiveServerId(profile.id);
        const activeScope = {
            serverId: getActiveServerSnapshot().serverId,
            accountId: 'sync-test-account',
        } as const;
        storage.getState().activateProfileScope(activeScope);
        // Direct Sync tests still publish the same completed Home transition as restore.
        publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
        // Direct Sync tests bypass restore; bind the same applied transport and Account it owns.
        const { sync } = await import('./syncEngine');
        Reflect.set(sync, 'appliedServerTarget', getActiveServerSnapshot());
        Reflect.set(sync, 'serverID', activeScope.accountId);
        appStateAddListener.mockClear();
        runtimeFetchWithServerReachabilityMock.mockReset();
        // The Home says which pending-message format it speaks; without that answer the App keeps a message queued.
        vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
            scopedPendingHomeRead(new URL(String(input)).pathname) ?? new Response(null, { status: 404 })));
        (await import('@/sync/api/capabilities/serverFeaturesClient')).deleteServerFeaturesSnapshot({ serverId: activeScope.serverId });
        runtimeFetchWithServerReachabilityMock.mockResolvedValue(new Response(null, { status: 200 }));
        ensureSessionRuntimeForPendingInputMock.mockClear();
        vi.spyOn(apiSocket, 'request').mockImplementation(async (_path, init) => pendingActionAcknowledgement(init));
    });

    afterEach(async () => {
        standardCleanup();
        // Retire scheduled retries through Sync's real lifecycle before the next fixture starts.
        const { sync } = await import('./sync');
        sync.disconnectServer();
        vi.restoreAllMocks();
    });

    it('preserves optimistic thinking after a successful ACK/commit (until lifecycle clears)', async () => {
        const sessionId = 's_test';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());
        sync.setMessageTransport({
            emitWithAck: vi.fn(async () => ({
                ok: true,
                id: 'm1',
                seq: 1,
                localId: null,
                didWrite: true,
            })) as any,
            send: vi.fn(),
        });

        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();

        const promise = sync.sendMessage(sessionId, 'hello');

        // sendMessage marks optimistic thinking before the first await.
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).not.toBeNull();

        await promise;

        // ACK means the user message was committed; it does not mean the agent turn is complete.
        // Keep optimistic thinking so the UI can still show "processing" and expose abort controls
        // until we see a terminal lifecycle marker (task_complete / turn_aborted) or the timeout fires.
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).not.toBeNull();

        await (sync as any).applySessionThinkingFromTaskLifecycle(sessionId, {
            type: 'task_complete',
            id: 'task-1',
            createdAt: 12_345,
        });
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
        expect(storage.getState().sessions[sessionId].lastTurnCompletedAt ?? null).toBe(12_345);
    });

    it('notifies local pending projection after the pending row exists', async () => {
        const sessionId = 's_local_pending_projection_callback';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());
        sync.setMessageTransport({
            emitWithAck: vi.fn(async () => ({
                ok: true,
                id: 'm1',
                seq: 1,
                localId: 'local-visible-id',
                didWrite: true,
            })) as any,
            send: vi.fn(),
        });

        const projectionEvents: Array<Readonly<{ localId: string; pendingIds: readonly string[] }>> = [];

        await sync.sendMessage(sessionId, 'hello', undefined, undefined, {
            localId: 'local-visible-id',
            onLocalPendingProjectionCreated: ({ localId }: Readonly<{ localId: string }>) => {
                projectionEvents.push({
                    localId,
                    pendingIds: (storage.getState().sessionPending[sessionId]?.messages ?? []).map((message) => message.id),
                });
            },
        });

        expect(projectionEvents).toEqual([{
            localId: 'local-visible-id',
            pendingIds: ['local-visible-id'],
        }]);
    });

    it('hydrates a missing active session before sending the user message', async () => {
        const sessionId = 's_missing_then_hydrated';

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const emitWithAck = vi.fn(async () => ({
            ok: true,
            id: 'm1',
            seq: 1,
            localId: null,
            didWrite: true,
        })) as any;

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());
        sync.setMessageTransport({
            emitWithAck,
            send: vi.fn(),
        });

        const ensureSessionVisibleForMessageRouteSpy = vi
            .spyOn(sync as any, 'ensureSessionVisibleForMessageRoute')
            .mockImplementation(async () => {
                storage.getState().applySessions([createSession({ sessionId })]);
                return true;
            });

        await sync.sendMessage(sessionId, 'hello after hydrate');

        expect(ensureSessionVisibleForMessageRouteSpy).toHaveBeenCalledWith(sessionId, { forceRefresh: true });
        expect(emitWithAck).toHaveBeenCalledWith(
            'message',
            expect.objectContaining({
                sid: sessionId,
            }),
            expect.anything(),
        );
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).not.toBeNull();
    });

    it('prefers session runtime RPC for active sessions so steering-capable agents receive the user message directly', async () => {
        const sessionId = 's_active_runtime_rpc';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const encryptRawRecord = vi.spyOn(encryption.getSessionEncryption(sessionId)!, 'encryptRawRecord');
        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockResolvedValue({ ok: true } as any);
        const emitWithAck = vi.fn(async () => ({
            ok: true,
            id: 'm1',
            seq: 1,
            localId: null,
            didWrite: true,
        })) as any;

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        sync.setMessageTransport({
            emitWithAck,
            send: vi.fn(),
        });

        await expect(sync.sendMessage(sessionId, 'steer this')).resolves.toEqual({
            localId: expect.any(String),
            persistence: 'provider_direct',
            providerAcceptancePending: true,
        });

        expect(sessionRpcSpy).toHaveBeenCalledWith(
            sessionId,
            SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND,
            expect.objectContaining({
                text: 'steer this',
                localId: expect.any(String),
                meta: expect.objectContaining({
                    sentFrom: expect.any(String),
                    permissionMode: 'default',
                }),
            }),
            { timeoutMs: 7_500 },
        );
        expect(emitWithAck).not.toHaveBeenCalled();
        expect(encryptRawRecord).not.toHaveBeenCalled();

        const pending = storage.getState().sessionPending[sessionId]?.messages ?? [];
        expect(pending.map((message) => message.text)).toEqual(['steer this']);
        expect(pending.map((message) => message.deliveryStatus)).toEqual(['accepted']);
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).not.toBeNull();

        sessionRpcSpy.mockRestore();
    });

    it('surfaces a plugin Composer attachment runtime refusal instead of accepting the pending message', async () => {
        const sessionId = 's_composer_attachment_runtime_refusal';
        storage.getState().applySessions([createSession({ sessionId })]);

        // Current ../remote-dev compatibility vector: cdb9408c04d7af35b3947e9fbff27ed0b92663c9
        // (protocol 9aed280c82776cb2a6245f68de817420ae74fa2d, resolver 073c13dc3b9e8fa1dd236227b32a31d18c39a715,
        // Codex turn input bc247a5ba760c83fdce896790fe46e62d81dc1db). Its passthrough input preserves this
        // r1.0 plugin-owned attachment-only field, while its resolver and turn adapter ignore it; an explicit
        // target refusal must therefore be terminal here rather than a false provider acceptance.
        const predecessorAttachmentOnlyInput = {
            happierStructuredInputV1: {
                v: 1,
                composerAttachments: [{
                    v: 1,
                    instanceId: 'plugin-context-1',
                    attachment: { pluginId: 'com.acme.context', localId: 'context' },
                    key: 'context-42',
                    value: { itemId: '42' },
                    presentation: { label: 'Context #42', typeLabel: 'Plugin context' },
                }],
            },
        };

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockResolvedValue({
            ok: false,
            error: 'session_user_message_composer_attachments_unavailable',
            errorCode: 'session_user_message_composer_attachments_unavailable',
        } as any);
        const emitWithAck = vi.fn();

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        sync.setMessageTransport({ emitWithAck, send: vi.fn() });

        await expect(sync.sendMessage(
            sessionId,
            'Use the attached plugin context',
            undefined,
            predecessorAttachmentOnlyInput,
        )).rejects.toMatchObject({
            name: 'HappyError',
            code: 'session_user_message_composer_attachments_unavailable',
        });

        expect(sessionRpcSpy).toHaveBeenCalledWith(
            sessionId,
            SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND,
            expect.objectContaining({
                meta: expect.objectContaining(predecessorAttachmentOnlyInput),
            }),
            { timeoutMs: 7_500 },
        );
        expect(emitWithAck).not.toHaveBeenCalled();
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
    });

    it('does not treat a typed Composer attachment refusal as a legacy transport fallback', async () => {
        const sessionId = 's_composer_attachment_runtime_refusal_no_fallback';
        storage.getState().applySessions([createSession({ sessionId })]);

        const attachmentMeta = {
            happierStructuredInputV1: {
                v: 1,
                composerAttachments: [{
                    v: 1,
                    instanceId: 'plugin-context-2',
                    attachment: { pluginId: 'com.acme.context', localId: 'context' },
                    key: 'context-43',
                    value: { itemId: '43' },
                    presentation: { label: 'Context #43', typeLabel: 'Plugin context' },
                }],
            },
        };

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockResolvedValue({
            ok: false,
            error: 'connect_error: composer attachment resolution unavailable',
            errorCode: 'session_user_message_composer_attachments_unavailable',
        } as any);
        const emitWithAck = vi.fn();
        const { sync } = await import('./sync');
        sync.encryption = encryption;
        sync.setMessageTransport({ emitWithAck, send: vi.fn() });

        await expect(sync.sendMessage(
            sessionId,
            'Keep this attachment selected',
            undefined,
            attachmentMeta,
        )).rejects.toMatchObject({
            name: 'HappyError',
            code: 'session_user_message_composer_attachments_unavailable',
        });

        expect(sessionRpcSpy).toHaveBeenCalledOnce();
        expect(emitWithAck).not.toHaveBeenCalled();
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
    });

    it('fails closed instead of using the raw socket path when the Composer runtime RPC is unavailable', async () => {
        const sessionId = 's_composer_attachment_runtime_rpc_unavailable';
        storage.getState().applySessions([createSession({ sessionId })]);
        const attachmentMeta = {
            happierStructuredInputV1: {
                v: 1,
                composerAttachments: [{
                    v: 1,
                    instanceId: 'plugin-context-rpc-unavailable-1',
                    attachment: { pluginId: 'com.acme.context', localId: 'context' },
                    key: 'context-rpc-unavailable-1',
                    value: { itemId: '42' },
                    presentation: { label: 'Context #42', typeLabel: 'Plugin context' },
                }],
            },
        };
        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));
        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC')
            .mockRejectedValue(createRpcMethodNotAvailableError());
        const emitWithAck = vi.fn();
        const { sync } = await import('./sync');
        sync.encryption = encryption;
        sync.setMessageTransport({ emitWithAck, send: vi.fn() });

        await expect(sync.sendMessage(
            sessionId,
            'Keep this attachment selected.',
            undefined,
            attachmentMeta,
        )).rejects.toMatchObject({
            name: 'HappyError',
            code: 'session_user_message_composer_attachments_runtime_required',
        });

        expect(sessionRpcSpy).toHaveBeenCalledOnce();
        expect(emitWithAck).not.toHaveBeenCalled();
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
    });

    it('keeps legacy image input usable when a predecessor-compatible runtime accepts it', async () => {
        const sessionId = 's_legacy_image_input_runtime_acceptance';
        storage.getState().applySessions([createSession({
            sessionId,
            metadata: { version: '0.2.10' } as any,
        })]);

        const legacyImageInput = {
            happierStructuredInputV1: {
                v: 1,
                imageInputs: [{
                    id: 'legacy-image-1',
                    kind: 'image',
                    url: 'https://example.test/legacy-image.png',
                    mimeType: 'image/png',
                }],
            },
        };
        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockResolvedValue({ ok: true } as any);
        const emitWithAck = vi.fn();
        const { sync } = await import('./sync');
        sync.encryption = encryption;
        sync.setMessageTransport({ emitWithAck, send: vi.fn() });

        await expect(sync.sendMessage(
            sessionId,
            'Keep the legacy image available',
            undefined,
            legacyImageInput,
        )).resolves.toEqual({
            localId: expect.any(String),
            persistence: 'provider_direct',
            providerAcceptancePending: true,
        });

        expect(sessionRpcSpy).toHaveBeenCalledWith(
            sessionId,
            SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND,
            expect.objectContaining({
                meta: expect.objectContaining(legacyImageInput),
            }),
            { timeoutMs: 7_500 },
        );
        expect(emitWithAck).not.toHaveBeenCalled();
    });

    it('rejects an explicit blank Pending local id before transport instead of substituting one', async () => {
        const sessionId = 's_blank_execution_authorization_id';
        storage.getState().applySessions([createSession({ sessionId })]);
        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));
        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockResolvedValue({ ok: true } as any);
        const { sync } = await import('./sync');
        sync.encryption = encryption;
        sync.setMessageTransport({ emitWithAck: vi.fn(), send: vi.fn() });

        await expect(sync.sendMessage(
            sessionId,
            'invalid explicit retry',
            undefined,
            undefined,
            { localId: ' \t ' },
        )).rejects.toThrow('Pending localId must not be blank');

        expect(sessionRpcSpy).not.toHaveBeenCalled();
        sessionRpcSpy.mockRestore();
    });

    it('preserves whitespace-distinct opaque local ids at the production message writer', async () => {
        const sessionId = 's_opaque_execution_authorization_ids';
        storage.getState().applySessions([createSession({ sessionId })]);
        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));
        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockResolvedValue({ ok: true } as any);
        const { sync } = await import('./sync');
        sync.encryption = encryption;
        sync.setMessageTransport({ emitWithAck: vi.fn(), send: vi.fn() });

        const opaqueLocalIds = [' request-1', 'request-1 '] as const;
        for (const localId of opaqueLocalIds) {
            await sync.sendMessage(sessionId, 'explicit retry', undefined, undefined, { localId });
        }

        const sentLocalIds = sessionRpcSpy.mock.calls.map(([, , request]) => (
            request && typeof request === 'object' && 'localId' in request ? request.localId : undefined
        ));
        expect(sentLocalIds).toEqual(opaqueLocalIds);
        expect(new Set(sentLocalIds)).toHaveLength(2);
        sessionRpcSpy.mockRestore();
    });

    it('keeps a runtime-accepted local pending message when server pending refresh is empty', async () => {
        const sessionId = 's_active_runtime_rpc_pending_refresh';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockResolvedValue({ ok: true } as any);
        const requestSpy = vi.spyOn(apiSocket, 'request').mockResolvedValue(
            new Response(JSON.stringify({ pending: [] }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            }),
        );

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        sync.setMessageTransport({
            emitWithAck: vi.fn(),
            send: vi.fn(),
        });

        await expect(sync.sendMessage(
            sessionId,
            'first prompt remains visible',
            undefined,
            undefined,
            { localId: 'first-turn-local' },
        )).resolves.toEqual({
            localId: 'first-turn-local',
            persistence: 'provider_direct',
            providerAcceptancePending: true,
        });
        expect(storage.getState().sessionPending[sessionId]?.messages.map((message) => message.id)).toEqual([
            'first-turn-local',
        ]);

        await sync.fetchPendingMessages(sessionId);

        expect(requestSpy.mock.calls.map(([path, init]) => [path, init])).toContainEqual([
            `/v2/sessions/${sessionId}/pending?includeDiscarded=1`,
            { method: 'GET', cache: 'no-store' },
        ]);
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                id: 'first-turn-local',
                localId: 'first-turn-local',
                deliveryStatus: 'accepted',
                text: 'first prompt remains visible',
            }),
        ]);

        sessionRpcSpy.mockRestore();
        requestSpy.mockRestore();
    });

    it.each(['plain', 'e2ee'] as const)('coalesces concurrent pending refreshes through the public Sync owner (%s)', async (encryptionMode) => {
        const { sync } = await import('./sync');
        const sessionId = `s_pending_refresh_concurrent_${encryptionMode}`;
        storage.getState().applySessions([{
            ...createSession({ sessionId }),
            encryptionMode,
            pendingVersion: 1,
        }]);
        let release!: () => void;
        const responseGate = new Promise<void>((resolve) => { release = resolve; });
        // HTTP boundary: keep the real owner resolution, snapshot reconciliation, and store.
        const requestSpy = vi.spyOn(apiSocket, 'request').mockImplementation(async () => {
            await responseGate;
            return Response.json({ pending: [] });
        });
        sync.encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await sync.encryption.initializeSessions(new Map([[sessionId, null]]));
        const refreshes = Array.from({ length: 10 }, () => sync.fetchPendingMessages(sessionId));
        try {
            await vi.waitFor(() => expect(requestSpy).toHaveBeenCalled());
            await flushPendingOutboxRetryMicrotasks();
            expect(requestSpy).toHaveBeenCalledTimes(1);

            refreshes.push(sync.fetchPendingMessages(sessionId, undefined, { kind: 'execution_run', runId: 'run-a' }));
            await vi.waitFor(() => expect(requestSpy).toHaveBeenCalledTimes(2));

            storage.getState().applySessions([{
                ...storage.getState().sessions[sessionId], pendingVersion: 2,
            }]);
            refreshes.push(sync.fetchPendingMessages(sessionId));
            await vi.waitFor(() => expect(requestSpy).toHaveBeenCalledTimes(3));
        } finally {
            release();
            await Promise.all(refreshes);
        }
        expect(storage.getState().sessionPending[sessionId]?.isLoaded).toBe(true);
        await sync.fetchPendingMessages(sessionId);
        expect(requestSpy).toHaveBeenCalledTimes(4);
    });

    it('reuses a versioned waiting snapshot until a newer revision arrives during refresh', async () => {
        const { sync } = await import('./sync');
        const sessionId = 's_pending_refresh_mounted_revision';
        const setVersion = (pendingVersion: number) => storage.getState().applySessions([{
            ...storage.getState().sessions[sessionId], pendingVersion,
        }]);
        storage.getState().applySessions([{
            ...createSession({ sessionId }), encryptionMode: 'plain', pendingVersion: 1,
        }]);
        const requestSpy = vi.spyOn(apiSocket, 'request').mockImplementation(async () =>
            Response.json({ pending: [], pendingVersion: 2 }));
        const open = () => sync.fetchPendingMessages(sessionId, undefined, undefined, { reason: 'session_open' });

        await open();
        await open();
        setVersion(2);
        await open();
        expect(requestSpy).toHaveBeenCalledTimes(1);

        let release!: () => void;
        const heldResponse = new Promise<void>(resolve => { release = resolve; });
        requestSpy.mockImplementationOnce(async () => {
            await heldResponse;
            return Response.json({ pending: [], pendingVersion: 3 });
        }).mockImplementation(async () => Response.json({
            pending: [{
                localId: 'new-waiting-message', status: 'queued', position: 0, createdAt: 100, updatedAt: 100,
                content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'still waiting' }, meta: {} } },
            }],
            pendingVersion: 4,
        }));
        setVersion(3);
        const stale = open();
        try {
            await vi.waitFor(() => expect(requestSpy).toHaveBeenCalledTimes(2));
            setVersion(4);
            await Promise.all([open(), open()]);
        } finally {
            release();
            await stale;
        }
        expect(requestSpy).toHaveBeenCalledTimes(3);
        expect(storage.getState().sessionPending[sessionId]?.messages.map(message => message.localId))
            .toEqual(['new-waiting-message']);
    });

    it('shares scoped refreshes and withdraws their projection when the session changes server', async () => {
        const sessionId = 's_pending_refresh_scoped';
        const applied = await upsertServerProfile({ serverUrl: 'https://pending-applied.example.test', name: 'Applied' });
        const scoped = await upsertServerProfile({ serverUrl: 'https://pending-scoped.example.test', name: 'Scoped' });
        await setActiveServerId(applied.id);
        const snapshot = getActiveServerSnapshot();
        publishAppliedActiveServerSnapshot(snapshot);
        storage.getState().activateProfileScope({ serverId: applied.id, accountId: 'sync-test-account' });
        const { sync } = await import('./sync');
        Reflect.set(sync, 'appliedServerTarget', snapshot);
        Reflect.set(sync, 'serverID', 'sync-test-account');
        storage.getState().applySessions([{
            ...createSession({ sessionId }), serverId: scoped.id, encryptionMode: 'plain', pendingVersion: 1,
        }]);
        // Token-only plain Account: use the real scoped authority and transport resolution.
        vi.spyOn(TokenStorage, 'getCredentialsForServerUrl').mockResolvedValue({
            token: createAccountTokenForTests('scoped-refresh-account', { expiresAtSeconds: Math.floor(Date.now() / 1000) + 3600 }),
        });
        const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
        setRuntimeFetch(async (input) => scopedPendingHomeRead(new URL(String(input)).pathname) ?? new Response(null, { status: 404 }));
        let release!: () => void;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        runtimeFetchWithServerReachabilityMock.mockImplementation(async ({ url }: { url: string }) => {
            const path = new URL(url).pathname;
            const homeRead = scopedPendingHomeRead(path);
            if (homeRead) return homeRead;
            if (path !== `/v2/sessions/${sessionId}/pending`) return new Response(null, { status: 404 });
            await gate;
            return Response.json({ pending: [] });
        });
        const pendingRequests = () => runtimeFetchWithServerReachabilityMock.mock.calls
            .filter(([request]) => request.url.includes('/pending?'));
        const refreshes = Array.from({ length: 10 }, () => sync.fetchPendingMessages(sessionId));
        try {
            await vi.waitFor(() => expect(pendingRequests().length).toBeGreaterThan(0));
            await flushPendingOutboxRetryMicrotasks();
            expect(pendingRequests()).toHaveLength(1);
            storage.getState().applySessions([{
                ...storage.getState().sessions[sessionId], serverId: applied.id,
            }]);
        } finally {
            release();
            await Promise.all(refreshes);
        }
        expect(storage.getState().sessionPending[sessionId]?.isLoaded).not.toBe(true);
        vi.spyOn(apiSocket, 'request').mockResolvedValue(Response.json({ pending: [] }));
        await sync.fetchPendingMessages(sessionId);
        expect(storage.getState().sessionPending[sessionId]?.isLoaded).toBe(true);
    });

    it('reconciles a server-delivering row when its committed twin arrives without pending-changed', async () => {
        const sessionId = 's_server_pending_commit_without_receipt';
        const localId = 'delivered-local-id';
        storage.getState().applySessions([{
            ...createSession({ sessionId }),
            encryptionMode: 'plain',
        }]);
        storage.getState().upsertPendingMessage(sessionId, {
            id: localId,
            localId,
            createdAt: 1_000,
            updatedAt: 1_100,
            source: 'server_pending',
            deliveryStatus: 'accepted',
            pendingDeliveryStatus: 'server_delivering',
            text: 'already delivered',
            rawRecord: {
                role: 'user',
                content: { type: 'text', text: 'already delivered' },
                meta: {},
            },
        });
        const requestSpy = vi.spyOn(apiSocket, 'request').mockResolvedValue(
            Response.json({ pending: [] }),
        );
        const { sync } = await import('./sync');
        // Direct-Sync tests bypass restore, which normally binds the applied Account transport.
        const previousAppliedTarget = Reflect.get(sync, 'appliedServerTarget');
        const previousServerId = Reflect.get(sync, 'serverID');
        Reflect.set(sync, 'appliedServerTarget', getActiveServerSnapshot());
        Reflect.set(sync, 'serverID', 'sync-test-account');
        vi.stubGlobal('indexedDB', new IDBFactory());
        try {
            (sync as any).applyMessages(sessionId, [{
                id: 'committed-message-id',
                seq: 1,
                localId,
                createdAt: 1_200,
                isSidechain: false,
                role: 'user',
                content: { type: 'text', text: 'already delivered' },
            }]);

            await vi.waitFor(() => {
                expect(requestSpy.mock.calls.map(([path, init]) => [path, init?.method])).toContainEqual([
                    `/v2/sessions/${sessionId}/pending?includeDiscarded=1`,
                    'GET',
                ]);
                expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([]);
            });
        } finally {
            Reflect.set(sync, 'appliedServerTarget', previousAppliedTarget);
            Reflect.set(sync, 'serverID', previousServerId);
            vi.unstubAllGlobals();
        }
    });

    it('reconciles mounted server-delivering main and Run rows when settlement repeats unchanged committed twins', async () => {
        const sessionId = 's_server_pending_repeated_commit_without_receipt';
        const runA = { kind: 'execution_run', runId: 'run-a' } as const;
        const runB = { kind: 'execution_run', runId: 'run-b' } as const;
        const otherRun = { kind: 'execution_run', runId: 'other-run' } as const;
        const rows = [
            { localId: 'delivered-main', recipient: undefined },
            { localId: 'delivered-run-a-1', recipient: runA },
            { localId: 'delivered-run-a-2', recipient: runA },
            { localId: 'delivered-run-b', recipient: runB },
        ];
        const committed = rows.map(({ localId }, index) => ({
            id: `committed-${localId}`,
            seq: index + 1,
            localId,
            createdAt: 1_200 + index,
            isSidechain: false,
            role: 'user' as const,
            content: { type: 'text' as const, text: 'already delivered' },
        }));
        storage.getState().applySessions([{
            ...createSession({ sessionId }),
            encryptionMode: 'plain',
        }]);
        storage.getState().applyMessages(sessionId, committed);
        for (const [index, row] of [...rows, { localId: 'unmatched-run', recipient: otherRun }].entries()) {
            storage.getState().upsertPendingMessage(sessionId, {
                id: row.localId,
                ...row,
                createdAt: 1_000 + index,
                updatedAt: 1_100 + index,
                source: 'server_pending',
                deliveryStatus: 'accepted',
                pendingDeliveryStatus: 'server_delivering',
                text: 'already delivered',
                rawRecord: {
                    role: 'user',
                    content: { type: 'text', text: 'already delivered' },
                    meta: {},
                },
            });
        }
        const mounted = await renderHook(() => [
            useSessionPendingMessages(sessionId).messages,
            useSessionPendingMessages(sessionId, runA).messages,
            useSessionPendingMessages(sessionId, runB).messages,
            useSessionPendingMessages(sessionId, otherRun).messages,
        ]);
        expect(mounted.getCurrent().map((messages) => messages.map((message) => message.localId))).toEqual([
            ['delivered-main'], ['delivered-run-a-1', 'delivered-run-a-2'], ['delivered-run-b'], ['unmatched-run'],
        ]);

        const requestSpy = vi.spyOn(apiSocket, 'request').mockImplementation(async () => (
            Response.json({ pending: [] })
        ));
        const { sync } = await import('./sync');
        // Direct-Sync tests bypass restore, which normally binds the applied Account transport.
        const previousAppliedTarget = Reflect.get(sync, 'appliedServerTarget');
        const previousServerId = Reflect.get(sync, 'serverID');
        Reflect.set(sync, 'appliedServerTarget', getActiveServerSnapshot());
        Reflect.set(sync, 'serverID', 'sync-test-account');

        try {
            await act(async () => {
                (sync as any).applyMessages(sessionId, committed);
                await vi.waitFor(() => {
                    expect(requestSpy.mock.calls.map(([path, init]) => [path, init?.method]).sort()).toEqual([
                        [`/v2/sessions/${sessionId}/pending?includeDiscarded=1`, 'GET'],
                        [`/v2/sessions/${sessionId}/execution-runs/run-a/pending?includeDiscarded=1`, 'GET'],
                        [`/v2/sessions/${sessionId}/execution-runs/run-b/pending?includeDiscarded=1`, 'GET'],
                    ].sort());
                    expect(storage.getState().sessionPending[sessionId]?.messages.map((message) => message.localId))
                        .toEqual(['unmatched-run']);
                });
            });

            expect(mounted.getCurrent().map((messages) => messages.map((message) => message.localId)))
                .toEqual([[], [], [], ['unmatched-run']]);
        } finally {
            Reflect.set(sync, 'appliedServerTarget', previousAppliedTarget);
            Reflect.set(sync, 'serverID', previousServerId);
            await mounted.unmount();
        }
    });

    it('resolves UI projection ids to canonical localIds before reorder transport under collision', async () => {
        const sessionId = 's_reorder_projection_id_collision';
        const firstProjectionId = 'reorder-canonical-local-id';
        const firstLocalId = 'reorder-first-local-id';
        const secondProjectionId = 'reorder-second-synthetic-projection';
        const secondLocalId = firstProjectionId;
        const outboxScope = {
            serverId: getActiveServerSnapshot().serverId,
            accountId: 'sync-test-account',
        } as const;
        storage.getState().applySessions([createSession({ sessionId })]);
        storage.getState().upsertPendingMessage(sessionId, {
            id: firstProjectionId,
            localId: firstLocalId,
            createdAt: 1,
            updatedAt: 1,
            source: 'server_pending',
            deliveryStatus: 'accepted',
            pendingOutboxScope: outboxScope,
            text: 'first row',
            rawRecord: { role: 'user', content: { type: 'text', text: 'first row' }, meta: {} },
        });
        storage.getState().upsertPendingMessage(sessionId, {
            id: secondProjectionId,
            localId: secondLocalId,
            createdAt: 2,
            updatedAt: 2,
            source: 'server_pending',
            deliveryStatus: 'accepted',
            pendingOutboxScope: outboxScope,
            text: 'second row',
            rawRecord: { role: 'user', content: { type: 'text', text: 'second row' }, meta: {} },
        });
        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));
        const requestSpy = vi.spyOn(apiSocket, 'request').mockImplementation(async (path, init) => {
            if (path.endsWith('/reorder')) {
                expect(JSON.parse(String(init?.body))).toEqual({
                    orderedLocalIds: [firstLocalId, secondLocalId],
                });
                return Response.json({});
            }
            return Response.json({ pending: [] });
        });
        const { sync } = await import('./sync');
        sync.encryption = encryption;

        await sync.reorderPendingMessages(sessionId, [firstProjectionId, secondProjectionId]);

        expect(requestSpy.mock.calls.map(([path, init]) => [path, init])).toContainEqual([
            `/v2/sessions/${sessionId}/pending/reorder`,
            expect.objectContaining({ method: 'POST' }),
        ]);
    });

    it('replays identical scoped enqueue identities independently through the real Sync scheduler', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        const sessionId = 'same-session';
        const localId = 'same-local';
        const serverAUrl = 'https://pending-a.example.test';
        const serverBUrl = 'https://pending-b.example.test';
        const profileA = await upsertServerProfile({ serverUrl: serverAUrl, name: 'Pending A' });
        const profileB = await upsertServerProfile({ serverUrl: serverBUrl, name: 'Pending B' });
        const scopeA = { serverId: profileA.id, accountId: 'account-a' } as const;
        const scopeB = { serverId: profileB.id, accountId: 'account-b' } as const;
        storage.getState().applySessions([{ ...createSession({ sessionId }), encryptionMode: 'plain' }]);
        (await savePendingOutboxMessage(pendingOutboxFixture({ sessionId, localId, text: 'scope A' }), scopeA));
        (await savePendingOutboxMessage(pendingOutboxFixture({ sessionId, localId, text: 'scope B' }), scopeB));

        await installScopedPendingOutboxHomeFixture(new Map([
            [serverAUrl, scopeA.accountId],
            [serverBUrl, scopeB.accountId],
        ]), (path, init) => {
            if (path !== `/v2/sessions/${sessionId}/pending` || init?.method !== 'POST') return new Response(null, { status: 404 });
            const body = JSON.parse(String(init.body)) as { localId: string; requestedAction: unknown };
            return Response.json({ pending: { localId: body.localId }, requestedAction: body.requestedAction ?? { v: 1, kind: 'enqueue' } });
        });

        const { sync } = await import('./sync');
        // Replay A, then B, matching the order produced by a reload followed by a server switch.
        for (const replayLocalId of (await replayPersistedPendingOutboxForSession(sessionId, scopeA))) {
            sync.schedulePendingOutboxOperationRetry({ sessionId, localId: replayLocalId, outboxScope: scopeA });
        }
        for (const replayLocalId of (await replayPersistedPendingOutboxForSession(sessionId, scopeB))) {
            sync.schedulePendingOutboxOperationRetry({ sessionId, localId: replayLocalId, outboxScope: scopeB });
        }

        await vi.advanceTimersByTimeAsync(1_000);
        await vi.waitFor(async () => {
            const posts = runtimeFetchWithServerReachabilityMock.mock.calls
                .map(([request]) => request as { serverUrl: string; init?: RequestInit })
                .filter((request) => request.init?.method === 'POST');
            expect(posts).toHaveLength(2);
            expect(posts.map((request) => request.serverUrl).sort()).toEqual([serverAUrl, serverBUrl].sort());
            expect(posts.map((request) => String(request.init?.body)).sort()).toEqual([
                pendingOutboxFixture({ sessionId, localId, text: 'scope A' }).request.body,
                pendingOutboxFixture({ sessionId, localId, text: 'scope B' }).request.body,
            ].sort());
            expect((await loadPendingOutboxForSession(sessionId, scopeA))).toEqual([]);
            expect((await loadPendingOutboxForSession(sessionId, scopeB))).toEqual([]);
        });
    });

    it('replays identical scoped cancellations independently through the real Sync scheduler', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        const sessionId = 'same-cancel-session';
        const localId = 'same-cancel-local';
        const serverAUrl = 'https://cancel-a.example.test';
        const serverBUrl = 'https://cancel-b.example.test';
        const profileA = await upsertServerProfile({ serverUrl: serverAUrl, name: 'Cancel A' });
        const profileB = await upsertServerProfile({ serverUrl: serverBUrl, name: 'Cancel B' });
        const scopeA = { serverId: profileA.id, accountId: 'cancel-account-a' } as const;
        const scopeB = { serverId: profileB.id, accountId: 'cancel-account-b' } as const;
        storage.getState().applySessions([{ ...createSession({ sessionId }), encryptionMode: 'plain' }]);
        (await savePendingOutboxMessage(pendingOutboxFixture({ sessionId, localId, text: 'cancel A', operation: 'cancel' }), scopeA));
        (await savePendingOutboxMessage(pendingOutboxFixture({ sessionId, localId, text: 'cancel B', operation: 'cancel' }), scopeB));

        await installScopedPendingOutboxHomeFixture(new Map([
            [serverAUrl, scopeA.accountId],
            [serverBUrl, scopeB.accountId],
        ]), (path, init) =>
            path === `/v2/sessions/${sessionId}/pending/${localId}` && init?.method === 'DELETE'
                ? new Response(null, { status: 200 })
                : new Response(null, { status: 404 }));

        const { sync } = await import('./sync');
        // Replay A, then B, matching the order produced by a reload followed by a server switch.
        for (const replayLocalId of (await replayPersistedPendingOutboxForSession(sessionId, scopeA))) {
            sync.schedulePendingOutboxOperationRetry({ sessionId, localId: replayLocalId, outboxScope: scopeA });
        }
        for (const replayLocalId of (await replayPersistedPendingOutboxForSession(sessionId, scopeB))) {
            sync.schedulePendingOutboxOperationRetry({ sessionId, localId: replayLocalId, outboxScope: scopeB });
        }

        await vi.advanceTimersByTimeAsync(1_000);
        await vi.waitFor(async () => {
            const deletes = runtimeFetchWithServerReachabilityMock.mock.calls
                .map(([request]) => request as { serverUrl: string; url: string; init?: RequestInit })
                .filter((request) => request.init?.method === 'DELETE');
            expect(deletes).toHaveLength(2);
            expect(deletes.map((request) => request.serverUrl).sort()).toEqual([serverAUrl, serverBUrl].sort());
            expect(deletes.every((request) => request.url.endsWith(`/v2/sessions/${sessionId}/pending/${localId}`))).toBe(true);
            expect((await loadPendingOutboxForSession(sessionId, scopeA))).toEqual([]);
            expect((await loadPendingOutboxForSession(sessionId, scopeB))).toEqual([]);
        });
    });

    it.each([
        ['enqueue', 'stale_profile'],
        ['cancel', 'stale_profile'],
        ['enqueue', 'cleared_profile'],
        ['cancel', 'cleared_profile'],
    ] as const)(
        'does not let a held scope-A refresh replace the current scope-B durable %s projection during %s transition',
        async (operation, transition) => {
            const sessionId = `held-refresh-${operation}-session`;
            const localId = `held-refresh-${operation}-local`;
            const profileA = await upsertServerProfile({ serverUrl: `https://held-${operation}-a.example.test`, name: 'Held A' });
            const profileB = await upsertServerProfile({ serverUrl: `https://held-${operation}-b.example.test`, name: 'Held B' });
            const scopeA = { serverId: profileA.id, accountId: `held-${operation}-account-a` } as const;
            const scopeB = { serverId: profileB.id, accountId: `held-${operation}-account-b` } as const;

            await setActiveServerId(profileA.id, { scope: 'device' });
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            storage.getState().activateProfileScope(scopeA);
            storage.getState().applySessions([{ ...createSession({ sessionId }), encryptionMode: 'plain' }]);

            let markRefreshStarted!: () => void;
            const refreshStarted = new Promise<void>((resolve) => { markRefreshStarted = resolve; });
            let releaseRefresh!: () => void;
            const refreshGate = new Promise<void>((resolve) => { releaseRefresh = resolve; });
            const request = async () => {
                markRefreshStarted();
                await refreshGate;
                const rawRecord = {
                    role: 'user' as const,
                    content: { type: 'text' as const, text: 'scope A server row' },
                    meta: {},
                };
                return new Response(JSON.stringify({
                    pending: [{
                        localId,
                        content: { t: 'plain', v: rawRecord },
                        status: 'queued',
                        position: 0,
                        createdAt: 100,
                        updatedAt: 100,
                    }],
                }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            };

            const encryption = await Encryption.create(new Uint8Array(32).fill(5));
            const heldScopeARefresh = fetchAndApplyPendingMessagesV2({
                sessionId,
                encryption,
                request,
                outboxScope: scopeA,
            });
            await refreshStarted;

            await setActiveServerId(profileB.id, { scope: 'device' });
            publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
            if (transition === 'cleared_profile') {
                storage.getState().clearProfileScope();
            }
            (await savePendingOutboxMessage(pendingOutboxFixture({
                sessionId,
                localId,
                text: 'scope B durable row',
                operation,
            }), scopeB));
            expect((await replayPersistedPendingOutboxForSession(sessionId, scopeB))).toEqual([localId]);
            expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
                expect.objectContaining({
                    localId,
                    text: 'scope B durable row',
                    pendingOutboxScope: scopeB,
                    pendingOutboxOperation: operation,
                }),
            ]);

            releaseRefresh();
            await heldScopeARefresh;

            expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
                expect.objectContaining({
                    localId,
                    text: 'scope B durable row',
                    pendingOutboxScope: scopeB,
                    pendingOutboxOperation: operation,
                }),
            ]);
            expect((await loadPendingOutboxForSession(sessionId, scopeB))).toEqual([
                expect.objectContaining({ localId, operation }),
            ]);
        },
    );

    it('resolves the exact owner before preflight when another scope has quarantined custody', async () => {
        const sessionId = 's_pending_action_other_scope_quarantine';
        const localId = 'action-other-scope-quarantine';
        const ownerScope = storage.getState().profileScope!;
        const otherScope = { ...ownerScope, accountId: 'other-quarantined-account' };
        const rawRecord = { role: 'user' as const, content: { type: 'text' as const, text: 'quarantined' }, meta: {} };
        storage.getState().applySessions([createSession({ sessionId })]);
        (await savePendingOutboxMessage(pendingOutboxFixture({
            sessionId, localId, text: 'other scope quarantined', operation: 'enqueue',
        }), otherScope));
        const persistenceKey = scopedSessionLocalStateKey('session-pending-outbox-v1', otherScope);
        const persisted = JSON.parse((await readBrowserRecord(persistenceKey))!) as Record<string, Array<Record<string, unknown>>>;
        persisted[sessionId]![0]!.operation = 'future-operation';
        await writeBrowserRecord(persistenceKey, JSON.stringify(persisted));
        (await replayPersistedPendingOutboxForSession(sessionId, otherScope));
        storage.getState().upsertPendingMessage(sessionId, {
            id: localId, localId, createdAt: 2, updatedAt: 2,
            source: 'server_pending', deliveryStatus: 'accepted', pendingOutboxScope: ownerScope,
            text: 'owner canonical', rawRecord,
        });
        const request = vi.spyOn(apiSocket, 'request').mockResolvedValue(Response.json({ didUpdate: true, requestedAction: { v: 1, kind: 'send_now' } }));
        const { sync } = await import('./sync');

        await expect((sync as any).updatePendingRequestedAction(
            sessionId,
            localId,
            { v: 1, kind: 'send_now' },
        )).resolves.toEqual({ didUpdate: true, requestedAction: { v: 1, kind: 'send_now' } });

        expect(request).toHaveBeenCalledTimes(1);
        expect((await loadPendingOutboxForSession(sessionId, otherScope))).toEqual([
            expect.objectContaining({ localId, operation: 'quarantined' }),
        ]);
    });

    it('does not overwrite a durable outbox projection through direct send with the same local id', async () => {
        const sessionId = 'durable-direct-send-collision';
        const localId = 'durable-direct-send-local';
        const outboxScope = storage.getState().profileScope!;
        storage.getState().applySessions([createSession({
            sessionId,
            metadata: { flavor: 'codex', version: '999.0.0' } as Session['metadata'],
        })]);
        (await savePendingOutboxMessage(pendingOutboxFixture({
            sessionId,
            localId,
            text: 'durable owner',
        }), outboxScope));
        (await replayPersistedPendingOutboxForSession(sessionId, outboxScope));

        const { sync } = await import('./sync');
        sync.encryption = await Encryption.create(new Uint8Array(32).fill(4));
        vi.spyOn(apiSocket, 'sessionRPC').mockResolvedValue({ ok: true } as never);

        await expect(sync.sendMessage(
            sessionId,
            'must not overwrite',
            undefined,
            undefined,
            { localId },
        )).rejects.toThrow();

        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                text: 'durable owner',
                pendingOutboxScope: outboxScope,
                pendingOutboxOperation: 'enqueue',
            }),
        ]);
        expect((await loadPendingOutboxForSession(sessionId, outboxScope))).toHaveLength(1);
    });

    it('keeps the local pending row when active-session runtime RPC fails from transient connectivity', async () => {
        const sessionId = 's_active_runtime_rpc_transient_connectivity';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(new Error('Failed to fetch'));
        sync.setActiveEndpointSupervisor(createTransientProbeFailureEndpointSupervisor());

        const send = vi.fn();
        sync.setMessageTransport({
            emitWithAck: vi.fn(async () => {
                throw new Error('operation has timed out');
            }),
            send,
        });

        try {
            await expect(sync.sendMessage(
                sessionId,
                'runtime rpc transient offline',
                undefined,
                undefined,
                { localId: 'runtime-rpc-transient-local-id' },
            )).resolves.toEqual({
                localId: 'runtime-rpc-transient-local-id',
                persistence: 'pending',
            });

            expect(send).not.toHaveBeenCalled();
            expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
                expect.objectContaining({
                    id: 'runtime-rpc-transient-local-id',
                    localId: 'runtime-rpc-transient-local-id',
                    text: 'runtime rpc transient offline',
                }),
            ]);
            expect((sync as any).pendingMessageCommitRetryTimers.has(`${sessionId}:runtime-rpc-transient-local-id`)).toBe(true);
            expect(storage.getState().syncError).toBeNull();
        } finally {
            sync.setActiveEndpointSupervisor(null);
        }
    });

    it('keeps active-session runtime RPC timeout as ambiguous pending delivery instead of surfacing a failed send', async () => {
        const sessionId = 's_active_runtime_rpc_ack_timeout';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC')
            .mockRejectedValue(createSocketIoAckTimeoutError());
        const emitWithAck = vi.fn(async () => ({
            ok: true,
            id: 'm-fallback',
            seq: 7,
            localId: null,
            didWrite: true,
        })) as any;
        const send = vi.fn();
        sync.setMessageTransport({ emitWithAck, send });

        await expect(sync.sendMessage(
            sessionId,
            'runtime rpc provider custody timeout',
            undefined,
            undefined,
            { localId: 'runtime-rpc-timeout-local-id' },
        )).resolves.toEqual({
            localId: 'runtime-rpc-timeout-local-id',
            persistence: 'pending',
        });

        expect(sessionRpcSpy).toHaveBeenCalledTimes(1);
        expect(emitWithAck).not.toHaveBeenCalled();
        expect(send).not.toHaveBeenCalled();
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                id: 'runtime-rpc-timeout-local-id',
                localId: 'runtime-rpc-timeout-local-id',
                deliveryStatus: 'queued',
                sendState: 'unconfirmed',
                text: 'runtime rpc provider custody timeout',
            }),
        ]);
        expect((sync as any).pendingMessageCommitRetryTimers.has(`${sessionId}:runtime-rpc-timeout-local-id`)).toBe(false);
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).not.toBeNull();

        sessionRpcSpy.mockRestore();
    });

    it('records auth syncError when active-session runtime RPC rejects with terminal auth', async () => {
        const sessionId = 's_active_runtime_rpc_auth';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(
            new HappyError('Authentication required', false, {
                kind: 'auth',
                code: 'not_authenticated',
                status: 401,
            }),
        );
        const emitWithAck = vi.fn(async () => ({
            ok: true,
            id: 'm1',
            seq: 1,
            localId: null,
            didWrite: true,
        })) as any;

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        sync.setMessageTransport({
            emitWithAck,
            send: vi.fn(),
        });

        await expect(sync.sendMessage(sessionId, 'auth please')).rejects.toMatchObject({
            name: 'HappyError',
            kind: 'auth',
            code: 'not_authenticated',
        });

        expect(sessionRpcSpy).toHaveBeenCalledTimes(1);
        expect(emitWithAck).not.toHaveBeenCalled();
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
        expect(storage.getState().syncError).toMatchObject({
            kind: 'auth',
            retryable: false,
            message: 'Authentication required',
        });

        sessionRpcSpy.mockRestore();
    });

    it('attributes a direct Sync terminal-auth error to its applied Home while another Home is staged', async () => {
        const sessionId = 's_applied_home_auth_attribution';
        const { upsertAndActivateServer, setActiveServer } = await import('@/sync/domains/server/serverRuntime');
        const previousSnapshot = getActiveServerSnapshot();
        const appliedProfile = await upsertAndActivateServer({
            serverUrl: 'https://applied-auth-home.example.test',
            scope: 'tab',
        });
        const appliedSnapshot = getActiveServerSnapshot();
        await upsertAndActivateServer({
            serverUrl: 'https://staged-auth-home.example.test',
            scope: 'tab',
        });
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));
        const { sync } = await import('./sync');
        Reflect.set(sync, 'appliedServerTarget', {
            serverId: appliedProfile.id,
            serverUrl: appliedSnapshot.serverUrl,
            generation: appliedSnapshot.generation,
        });
        sync.encryption = encryption;
        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(
            new HappyError('Authentication required', false, {
                kind: 'auth',
                code: 'not_authenticated',
                status: 401,
            }),
        );

        try {
            await expect(sync.sendMessage(sessionId, 'attribute this auth error')).rejects.toMatchObject({
                kind: 'auth',
                code: 'not_authenticated',
            });
            expect(storage.getState().syncError).toMatchObject({
                kind: 'auth',
                serverId: appliedProfile.id,
            });
        } finally {
            sessionRpcSpy.mockRestore();
            Reflect.set(sync, 'appliedServerTarget', null);
            setActiveServer({ serverId: previousSnapshot.serverId, scope: 'tab' });
        }
    });

    it.each(createFallbackSafeSessionRpcErrors())(
        'falls back to the socket commit path when active-session runtime RPC fails with %s',
        async (sessionRpcError) => {
            const sessionId = 's_active_runtime_rpc_fallback';
            storage.getState().applySessions([createSession({
                sessionId,
                metadata: {
                    machineId: 'm1',
                    path: '/repo',
                    flavor: 'codex',
                } as any,
            })]);

            const encryption = await Encryption.create(new Uint8Array(32).fill(9));
            await encryption.initializeSessions(new Map([[sessionId, null]]));

            const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(sessionRpcError);
            const emitWithAck = vi.fn(async () => ({
                ok: true,
                id: 'm-fallback',
                seq: 7,
                localId: null,
                didWrite: true,
            })) as any;

            const { sync } = await import('./sync');
            sync.encryption = encryption;
            sync.setMessageTransport({
                emitWithAck,
                send: vi.fn(),
            });

            await sync.sendMessage(sessionId, 'fallback please');

            expect(sessionRpcSpy).toHaveBeenCalledTimes(1);
            expect(emitWithAck).toHaveBeenCalledWith(
                'message',
                expect.objectContaining({
                    sid: sessionId,
                    localId: expect.any(String),
                    messageRole: 'user',
                }),
                expect.anything(),
            );
            expect(ensureSessionRuntimeForPendingInputMock).toHaveBeenCalledWith(expect.objectContaining({
                sessionId,
                initialTranscriptAfterSeq: 6,
            }));

            sessionRpcSpy.mockRestore();
        },
    );

    it.each(createFallbackSafeSessionRpcErrors())(
        'persists selected-direct runtime RPC fallback durably with the same local id when %s',
        async (sessionRpcError) => {
            const sessionId = 's_active_selected_direct_fallback';
            storage.getState().applySessions([createSession({ sessionId })]);
            const encryption = await Encryption.create(new Uint8Array(32).fill(9));
            await encryption.initializeSessions(new Map([[sessionId, null]]));
            vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(sessionRpcError);
            const emitWithAck = vi.fn(async () => ({ ok: true, id: 'must-not-commit', seq: 7 })) as any;
            const requestSpy = vi.spyOn(apiSocket, 'request').mockImplementation(async (_path, init) =>
                releasedServerV021PendingEnqueueResponse(init?.body));

            const { sync } = await import('./sync');
            sync.encryption = encryption;
            sync.setMessageTransport({ emitWithAck, send: vi.fn() });

            await expect(sync.sendMessage(
                sessionId,
                'durable selected direct',
                undefined,
                undefined,
                { localId: 'selected-direct-local', bypassPendingQueueReason: 'selected_direct' },
            )).resolves.toEqual({ localId: 'selected-direct-local', persistence: 'pending' });
            expect(emitWithAck).not.toHaveBeenCalled();
            expect(requestSpy.mock.calls.map(([path, init]) => [path, init])).toContainEqual([
                `/v2/sessions/${sessionId}/pending`,
                expect.objectContaining({ method: 'POST', body: expect.stringContaining('selected-direct-local') }),
            ]);
        },
    );

    it('removes the optimistic pending message and rethrows auth failures from the socket commit path', async () => {
        const sessionId = 's_socket_auth_failure';
        storage.getState().applySessions([{
            ...createSession({
                sessionId,
                metadata: { version: '0.0.9' } as Session['metadata'],
            }),
            encryptionMode: 'plain',
        } as Session]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const authError = new HappyError('Authentication required', false, {
            kind: 'auth',
            code: 'not_authenticated',
        });
        const emitWithAck: SyncMessageTransport['emitWithAck'] = vi.fn(async () => {
            throw authError;
        });
        const send = vi.fn();

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC');
        sync.setActiveEndpointSupervisor(createReadyEndpointSupervisor());
        sync.setMessageTransport({
            emitWithAck,
            send,
        });

        await expect(sync.sendMessage(sessionId, 'auth please')).rejects.toMatchObject({
            name: 'HappyError',
            kind: 'auth',
            code: 'not_authenticated',
        });

        expect(sessionRpcSpy).not.toHaveBeenCalled();
        expect(emitWithAck).toHaveBeenCalledTimes(1);
        expect(send).not.toHaveBeenCalled();
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
        const retryTimers = (sync as unknown as {
            pendingMessageCommitRetryTimers: Map<string, unknown>;
        }).pendingMessageCommitRetryTimers;
        expect(
            Array.from(retryTimers.keys()).some((key) => key.startsWith(`${sessionId}:`)),
        ).toBe(false);
        expect(storage.getState().syncError).toMatchObject({
            kind: 'auth',
            retryable: false,
            message: 'Authentication required',
        });
        sync.setActiveEndpointSupervisor(null);
    });

    it('removes the local pending row when socket fallback sees an auth-failed endpoint', async () => {
        const sessionId = 's_stale_auth_no_ack';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());
        sync.setActiveEndpointSupervisor(createAuthFailedEndpointSupervisor());

        const send = vi.fn();
        sync.setMessageTransport({
            emitWithAck: vi.fn(async () => {
                throw new Error('operation has timed out');
            }),
            send,
        });

        try {
            await expect(sync.sendMessage(sessionId, 'stale auth send')).rejects.toMatchObject({
                code: 'not_authenticated',
                message: createNotAuthenticatedError().message,
            });

            expect(send).not.toHaveBeenCalled();
            expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
            expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
            expect(storage.getState().syncError).toMatchObject({
                kind: 'auth',
                retryable: false,
                message: createNotAuthenticatedError().message,
            });
        } finally {
            sync.setActiveEndpointSupervisor(null);
        }
    });

    it('keeps the local pending row and schedules retry when socket fallback auth probe fails transiently', async () => {
        const sessionId = 's_socket_transient_probe_failure';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());
        sync.setActiveEndpointSupervisor(createTransientProbeFailureEndpointSupervisor());

        const send = vi.fn();
        sync.setMessageTransport({
            emitWithAck: vi.fn(async () => {
                throw new Error('operation has timed out');
            }),
            send,
        });

        try {
            await expect(sync.sendMessage(
                sessionId,
                'survive transient offline',
                undefined,
                undefined,
                { localId: 'offline-local-id' },
            )).resolves.toEqual({
                localId: 'offline-local-id',
                persistence: 'pending',
            });

            expect(send).not.toHaveBeenCalled();
            expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
                expect.objectContaining({
                    id: 'offline-local-id',
                    localId: 'offline-local-id',
                    text: 'survive transient offline',
                }),
            ]);
            expect((sync as any).pendingMessageCommitRetryTimers.has(`${sessionId}:offline-local-id`)).toBe(true);
            expect(storage.getState().syncError).toBeNull();
        } finally {
            sync.setActiveEndpointSupervisor(null);
        }
    });

    it('forces endpoint auth convergence before fire-and-forget no-ack fallback', async () => {
        const sessionId = 's_stale_auth_probe_no_ack';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());

        const supervisor = createAuthProbeEndpointSupervisor();
        sync.setActiveEndpointSupervisor(supervisor);

        const send = vi.fn();
        sync.setMessageTransport({
            emitWithAck: vi.fn(async () => {
                throw new Error('operation has timed out');
            }),
            send,
        });

        try {
            await expect(sync.sendMessage(sessionId, 'stale auth send')).rejects.toMatchObject({
                name: 'HappyError',
                canTryAgain: false,
                kind: 'auth',
                code: 'not_authenticated',
            });

            expect(supervisor.invalidate).toHaveBeenCalledTimes(1);
            expect(send).not.toHaveBeenCalled();
            expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
            expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
            expect(storage.getState().syncError).toMatchObject({
                kind: 'auth',
                retryable: false,
                message: createNotAuthenticatedError().message,
            });
        } finally {
            sync.setActiveEndpointSupervisor(null);
        }
    });

    it('uses the pooled active endpoint supervisor for stale-auth send guards', async () => {
        const sessionId = 's_stale_auth_pooled_endpoint';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { upsertAndActivateServer, getActiveServerSnapshot, setActiveServer } = await import('@/sync/domains/server/serverRuntime');
        const { acquireEndpointSupervisorForServer, resetEndpointSupervisorPoolForTests } = await import('@/sync/runtime/connectivity/endpointSupervisorPool');
        const previousSnapshot = getActiveServerSnapshot();
        await upsertAndActivateServer({ serverUrl: 'https://pooled-auth.test', scope: 'tab' });
        const snapshot = getActiveServerSnapshot();

        const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
            const url = String(input);
            if (url.endsWith('/health')) {
                return new Response(JSON.stringify({ ok: true }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            if (url.endsWith('/v1/auth/ping')) {
                return new Response(JSON.stringify({ error: 'invalid_token' }), {
                    status: 401,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            return new Response(JSON.stringify({}), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        });
        vi.stubGlobal('fetch', fetchMock);

        const lease = await acquireEndpointSupervisorForServer({
            serverId: snapshot.serverId,
            serverUrl: snapshot.serverUrl,
            tokenOverride: 'stale-token',
        });

        try {
            expect(lease.supervisor.getState().phase).toBe('auth_failed');

            const { sync } = await import('./sync');
            Reflect.set(sync, 'appliedServerTarget', getActiveServerSnapshot());
            sync.encryption = encryption;
            vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());

            const send = vi.fn();
            sync.setMessageTransport({
                emitWithAck: vi.fn(async () => {
                    throw new Error('operation has timed out');
                }),
                send,
            });

            await expect(sync.sendMessage(sessionId, 'stale auth send')).rejects.toMatchObject({
                name: 'HappyError',
                canTryAgain: false,
                kind: 'auth',
                code: 'not_authenticated',
            });

            expect(send).not.toHaveBeenCalled();
            expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
            expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
            expect(storage.getState().syncError).toMatchObject({
                kind: 'auth',
                retryable: false,
                message: createNotAuthenticatedError().message,
            });
        } finally {
            await lease.release({ immediate: true });
            await resetEndpointSupervisorPoolForTests();
            if (previousSnapshot.serverId) {
                setActiveServer({ serverId: previousSnapshot.serverId, scope: 'tab' });
            }
        }
    });

    it('acquires and probes the active endpoint before no-ack fallback when no supervisor exists', async () => {
        const sessionId = 's_stale_auth_acquired_endpoint';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { upsertAndActivateServer, getActiveServerSnapshot, setActiveServer } = await import('@/sync/domains/server/serverRuntime');
        const { resetEndpointSupervisorPoolForTests } = await import('@/sync/runtime/connectivity/endpointSupervisorPool');
        const previousSnapshot = getActiveServerSnapshot();
        await upsertAndActivateServer({ serverUrl: 'https://acquired-auth.test', scope: 'device' });
        await TokenStorage.setCredentials({ token: 'stale-token', secret: 'secret' });

        const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
            const url = String(input);
            if (url.endsWith('/health')) {
                return new Response(JSON.stringify({ ok: true }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            if (url.endsWith('/v1/auth/ping')) {
                return new Response(JSON.stringify({ error: 'invalid_token' }), {
                    status: 401,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            return new Response(JSON.stringify({}), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        });
        vi.stubGlobal('fetch', fetchMock);

        try {
            const { sync } = await import('./sync');
            Reflect.set(sync, 'appliedServerTarget', getActiveServerSnapshot());
            sync.encryption = encryption;
            vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());

            const send = vi.fn();
            sync.setMessageTransport({
                emitWithAck: vi.fn(async () => {
                    throw new Error('operation has timed out');
                }),
                send,
            });

            await expect(sync.sendMessage(sessionId, 'stale auth send')).rejects.toMatchObject({
                name: 'HappyError',
                canTryAgain: false,
                kind: 'auth',
                code: 'not_authenticated',
            });

            expect(fetchMock.mock.calls.filter(([input]) => String(input) === 'https://acquired-auth.test/v1/auth/ping')
                .map(([, init]) => new Headers(init?.headers).get('Authorization'))).toContain('Bearer stale-token');
            expect(send).not.toHaveBeenCalled();
            expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
            expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
            expect(storage.getState().syncError).toMatchObject({
                kind: 'auth',
                retryable: false,
                message: createNotAuthenticatedError().message,
            });
        } finally {
            await resetEndpointSupervisorPoolForTests();
            if (previousSnapshot.serverId) {
                setActiveServer({ serverId: previousSnapshot.serverId, scope: 'device' });
            }
        }
    });

    it('uses server reachability auth state before user no-ack fallback restores the draft', async () => {
        const sessionId = 's_stale_auth_reachability_no_ack';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { resetRuntimeFetch, setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
        const { upsertAndActivateServer, getActiveServerSnapshot, setActiveServer } = await import('@/sync/domains/server/serverRuntime');
        const { resetEndpointSupervisorPoolForTests } = await import('@/sync/runtime/connectivity/endpointSupervisorPool');
        const {
            peekServerReachabilityState,
            reportServerAuthFailed,
            resetServerReachabilitySupervisors,
            startServerReachabilitySupervisor,
        } = await import('@/sync/runtime/connectivity/serverReachabilitySupervisorPool');

        const previousSnapshot = getActiveServerSnapshot();
        await upsertAndActivateServer({ serverUrl: 'https://reachability-auth.test', scope: 'device' });
        await TokenStorage.setCredentials({ token: 'stale-token', secret: 'secret' });

        const runtimeFetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.endsWith('/health')) {
                return new Response(JSON.stringify({ ok: true }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            if (url.endsWith('/v1/auth/ping')) {
                return new Response(JSON.stringify({ ok: true }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            throw new Error(`Unexpected reachability probe URL: ${url}`);
        });
        setRuntimeFetch(runtimeFetchMock);

        try {
            await startServerReachabilitySupervisor({
                serverUrl: 'https://reachability-auth.test',
                token: 'stale-token',
            });
            reportServerAuthFailed('https://reachability-auth.test', 401);
            for (let i = 0; i < 10 && peekServerReachabilityState('https://reachability-auth.test')?.phase !== 'auth_failed'; i += 1) {
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
            expect(peekServerReachabilityState('https://reachability-auth.test')?.phase).toBe('auth_failed');

            const { sync } = await import('./sync');
            Reflect.set(sync, 'appliedServerTarget', getActiveServerSnapshot());
            Object.assign(sync, {
                credentials: { token: 'stale-token', secret: 'secret' },
                encryption,
            });
            vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());

            const send = vi.fn();
            sync.setMessageTransport({
                emitWithAck: vi.fn(async () => {
                    throw new Error('operation has timed out');
                }),
                send,
            });

            await expect(sync.sendMessage(sessionId, 'stale auth send')).rejects.toMatchObject({
                name: 'HappyError',
                canTryAgain: false,
                kind: 'auth',
                code: 'not_authenticated',
            });

            expect(runtimeFetchMock.mock.calls.map(([input]) => String(input))).toEqual([
                'https://reachability-auth.test/v1/auth/ping',
            ]);
            expect(send).not.toHaveBeenCalled();
            expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
            expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
            expect(storage.getState().syncError).toMatchObject({
                kind: 'auth',
                retryable: false,
                message: createNotAuthenticatedError().message,
            });
        } finally {
            const { sync } = await import('./sync');
            Object.assign(sync, { credentials: undefined });
            resetRuntimeFetch();
            await resetServerReachabilitySupervisors();
            await resetEndpointSupervisorPoolForTests();
            if (previousSnapshot.serverId) {
                setActiveServer({ serverId: previousSnapshot.serverId, scope: 'device' });
            }
        }
    });

    it('ignores auth failure from a different credential scope at the active Home URL', async () => {
        const sessionId = 's_other_credential_auth_failed';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { resetRuntimeFetch, setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
        const { upsertAndActivateServer, getActiveServerSnapshot, setActiveServer } = await import('@/sync/domains/server/serverRuntime');
        const {
            peekServerReachabilityState,
            reportServerAuthFailed,
            resetServerReachabilitySupervisors,
            startServerReachabilitySupervisor,
        } = await import('@/sync/runtime/connectivity/serverReachabilitySupervisorPool');

        const previousSnapshot = getActiveServerSnapshot();
        await upsertAndActivateServer({ serverUrl: 'https://shared-auth-scope.test', scope: 'device' });
        setRuntimeFetch(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.endsWith('/health') || url.endsWith('/v1/auth/ping')) {
                return Response.json({ ok: true });
            }
            throw new Error(`Unexpected reachability probe URL: ${url}`);
        });

        try {
            await startServerReachabilitySupervisor({
                serverUrl: 'https://shared-auth-scope.test',
                token: 'other-home-token',
            });
            reportServerAuthFailed('https://shared-auth-scope.test', 401, undefined, 'other-home-token');
            await vi.waitFor(() => {
                expect(peekServerReachabilityState('https://shared-auth-scope.test', 'other-home-token')?.phase)
                    .toBe('auth_failed');
            });

            const { sync } = await import('./sync');
            Reflect.set(sync, 'appliedServerTarget', getActiveServerSnapshot());
            Object.assign(sync, {
                credentials: { token: 'active-home-token', secret: 'active-home-secret' },
                encryption,
            });
            vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());
            sync.setMessageTransport({
                emitWithAck: vi.fn(async () => ({
                    ok: true,
                    id: 'm-other-scope',
                    seq: 1,
                    localId: null,
                    didWrite: true,
                })) as any,
                send: vi.fn(),
            });

            await expect(sync.sendMessage(sessionId, 'active scope still works')).resolves.toMatchObject({
                persistence: 'transcript_committed',
            });
        } finally {
            const { sync } = await import('./sync');
            Object.assign(sync, { credentials: undefined });
            resetRuntimeFetch();
            await resetServerReachabilitySupervisors();
            if (previousSnapshot.serverId) {
                setActiveServer({ serverId: previousSnapshot.serverId, scope: 'device' });
            }
        }
    });

    it('skips session runtime RPC for older attached CLI versions and uses the legacy socket commit path directly', async () => {
        const sessionId = 's_active_legacy_cli';
        storage.getState().applySessions([createSession({
            sessionId,
            metadata: {
                version: '0.0.9',
            } as any,
        })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockResolvedValue({ ok: true } as any);
        const emitWithAck = vi.fn(async () => ({
            ok: true,
            id: 'm-legacy',
            seq: 7,
            localId: null,
            didWrite: true,
        })) as any;

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        sync.setMessageTransport({
            emitWithAck,
            send: vi.fn(),
        });

        await sync.sendMessage(sessionId, 'legacy please');

        expect(sessionRpcSpy).not.toHaveBeenCalled();
        expect(emitWithAck).toHaveBeenCalledWith(
            'message',
            expect.objectContaining({
                sid: sessionId,
                localId: expect.any(String),
                usageTimingV1: { v: 1, minMs: null, maxMs: null },
            }),
            expect.anything(),
        );
    });

    it('fails closed for selected Composer attachments when an older attached CLI cannot expose the runtime RPC', async () => {
        const sessionId = 's_active_legacy_cli_composer_attachment';
        storage.getState().applySessions([createSession({
            sessionId,
            metadata: {
                version: '0.0.9',
            } as any,
        })]);
        const attachmentMeta = {
            happierStructuredInputV1: {
                v: 1,
                composerAttachments: [{
                    v: 1,
                    instanceId: 'plugin-context-legacy-cli-1',
                    attachment: { pluginId: 'com.acme.context', localId: 'context' },
                    key: 'context-legacy-cli-1',
                    value: { itemId: '42' },
                    presentation: { label: 'Context #42', typeLabel: 'Plugin context' },
                }],
            },
        };

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));
        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockResolvedValue({ ok: true } as any);
        const emitWithAck = vi.fn();
        const { sync } = await import('./sync');
        sync.encryption = encryption;
        sync.setMessageTransport({ emitWithAck, send: vi.fn() });

        await expect(sync.sendMessage(
            sessionId,
            'Keep this attachment selected.',
            undefined,
            attachmentMeta,
        )).rejects.toMatchObject({
            name: 'HappyError',
            code: 'session_user_message_composer_attachments_runtime_required',
        });

        expect(sessionRpcSpy).not.toHaveBeenCalled();
        expect(emitWithAck).not.toHaveBeenCalled();
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
    });

    it.each(['999.0.0', '0.0.9'])('keeps durable Composer attachment custody when requesting send-now with CLI %s', async (version) => {
        const sessionId = 's_pending_composer_action';
        const localId = 'pending-composer-action';
        storage.getState().applySessions([createSession({ sessionId, metadata: { version } as Session['metadata'] })]);
        const rawRecord = composerAttachmentRawRecord({ text: 'Use the selected Composer attachment.', instanceId: 'composer-action' });
        storage.getState().upsertPendingMessage(sessionId, {
            id: localId, localId, createdAt: 111, updatedAt: 111,
            source: 'server_pending', deliveryStatus: 'queued',
            text: rawRecord.content.text, rawRecord,
        });
        const { sync } = await import('./sync');
        sync.encryption = await Encryption.create(new Uint8Array(32).fill(9));
        const requestSpy = vi.spyOn(apiSocket, 'request').mockImplementation(async (_path, init) => pendingActionAcknowledgement(init));
        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC');
        const emitWithAck = vi.fn();
        sync.setMessageTransport({ emitWithAck, send: vi.fn() });

        await expect(sync.sendPendingMessageNow(sessionId, {
            localId, createdAt: 111, rawRecord, text: rawRecord.content.text,
        })).resolves.toEqual({ type: 'retry_scheduled' });

        expect(requestSpy.mock.calls.map(([path, init]) => [path, init?.method, JSON.parse(String(init?.body))])).toEqual([
            [`/v2/sessions/${sessionId}/pending/${localId}/action`, 'PATCH', { requestedAction: { v: 1, kind: 'send_now' } }],
        ]);
        expect(sessionRpcSpy).not.toHaveBeenCalled();
        expect(emitWithAck).not.toHaveBeenCalled();
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId, createdAt: 111, rawRecord, source: 'server_pending', deliveryStatus: 'accepted',
                pendingRequestedAction: { v: 1, kind: 'send_now' },
            }),
        ]);
    });

    it('keeps and retries a server-pending enqueue when the pending POST fails from transient connectivity', async () => {
        const { deleteServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const featureServerId = getActiveServerSnapshot().serverId;
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        try {
            const sessionId = 's_server_pending_enqueue_transient_retry';
            storage.getState().applySettingsLocal({ sessionMessageSendMode: 'server_pending' as any });
            storage.getState().applySessions([{
                ...createSession({
                    sessionId,
                    metadata: {
                        machineId: 'm1',
                        host: 'test-host',
                        path: '/repo',
                        flavor: 'codex',
                        version: '999.0.0',
                    } as any,
                }),
                encryptionMode: 'plain',
                pendingVersion: 2,
            }]);

            const encryption = await Encryption.create(new Uint8Array(32).fill(9));
            await encryption.initializeSessions(new Map([[sessionId, null]]));

            // The Session's computer is away, so the message waits at the Home.
            storage.getState().applyMachines([createAnsweredMachineFixture({ id: 'm1', active: false, activeAt: 1 })], true,
                { sourceServerId: featureServerId });
            const storedSession = createPlainSessionByIdResponseFixture(storage.getState().sessions[sessionId]!);
            const requestSpy = vi.spyOn(apiSocket, 'request').mockImplementation(async (path) => {
                const homeRead = scopedPendingHomeRead(path.split('?')[0]!);
                if (homeRead) return homeRead;
                throw new TypeError('Failed to fetch');
            });
            const pendingWrites = () => requestSpy.mock.calls.filter(([, init]) => init?.method === 'POST');
            // Active-Home reads use the platform HTTP boundary;
            // retries use the separately scoped HTTP transport below.
            const featureFetch = vi.fn(createSessionReadBatchFetchBoundary(async (input: RequestInfo | URL) => {
                const path = new URL(String(input), 'https://pending-refresh.example.test').pathname;
                if (path === `/v2/sessions/${sessionId}`) return Response.json(storedSession);
                return scopedPendingHomeRead(path) ?? new Response(null, { status: 404 });
            }));
            vi.stubGlobal('fetch', featureFetch);
            deleteServerFeaturesSnapshot({ serverId: featureServerId });
            vi.spyOn(TokenStorage, 'getCredentialsForServerUrl').mockResolvedValue({
                token: tokenForSub('sync-test-account'),
            });
            runtimeFetchWithServerReachabilityMock.mockImplementation(async ({ url, init }: { url: string; init: RequestInit }) => {
                const homeRead = scopedPendingHomeRead(new URL(url).pathname);
                if (homeRead) return homeRead;
                const body = JSON.parse(String(init.body));
                return Response.json({
                    pending: { localId: body.localId },
                    requestedAction: body.requestedAction,
                });
            });

            await loadSyncSingletonForTests();
            const { sync } = await import('./sync');
            sync.encryption = encryption;

            const submitResult = await sync.submitMessage(sessionId, 'queue through server pending');

            expect(pendingWrites().map(([path]) => path)).toEqual([`/v2/sessions/${sessionId}/pending`]);

            const pendingBeforeRetry = storage.getState().sessionPending[sessionId]?.messages ?? [];
            expect(pendingBeforeRetry).toEqual([
                expect.objectContaining({
                    source: 'local_outbound',
                    deliveryStatus: 'queued',
                    text: 'queue through server pending',
                }),
            ]);
            const localId = pendingBeforeRetry[0]?.localId ?? pendingBeforeRetry[0]?.id;
            expect(typeof localId).toBe('string');
            expect(submitResult).toMatchObject({ persistence: 'pending', localId });
            const outboxScope = storage.getState().profileScope!;
            expect(await loadPendingOutboxForSession(sessionId, outboxScope)).toEqual([
                expect.objectContaining({ localId }),
            ]);
            expect(featureFetch).toHaveBeenCalledWith(
                expect.stringContaining('/v1/features'),
                expect.objectContaining({ method: 'GET' }),
            );
            expect((sync as any).pendingOutboxOperationRetryTimers.size).toBe(1);
            expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();

            await vi.advanceTimersByTimeAsync(1_000);
            await vi.waitFor(async () => {
                expect(pendingWrites()).toHaveLength(1);
                expect(runtimeFetchWithServerReachabilityMock).toHaveBeenCalledWith(expect.objectContaining({
                    url: expect.stringContaining(`/v2/sessions/${sessionId}/pending`),
                    init: expect.objectContaining({
                        method: 'POST',
                        body: pendingWrites()[0]![1]?.body,
                    }),
                }));
                expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
                    expect.objectContaining({
                        source: 'local_outbound',
                        deliveryStatus: 'accepted',
                        text: 'queue through server pending',
                    }),
                ]);
                expect(await loadPendingOutboxForSession(sessionId, outboxScope)).toEqual([]);
                expect((sync as any).pendingOutboxOperationRetryTimers.size).toBe(0);
            });
        } finally {
            deleteServerFeaturesSnapshot({ serverId: featureServerId });
            vi.unstubAllGlobals();
            vi.useRealTimers();
        }
    });

    it('schedules a direct-send retry with the same local id when the transport produces no ack', async () => {
        const sessionId = 's_pending_retry';
        storage.getState().applySessions([createSession({ sessionId, metadata: { version: '0.0.9' } as Session['metadata'] })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const rawRecord = {
            role: 'user',
            content: { type: 'text', text: 'hello' },
            meta: {},
        } as const;


        const { sync } = await import('./sync');
        sync.encryption = encryption;
        sync.setMessageTransport({
            emitWithAck: vi.fn(async () => null) as any,
            send: vi.fn(),
        });

        const result = await sync.sendMessage(sessionId, 'hello', undefined, rawRecord.meta, { localId: 'p-retry' });

        expect(result).toEqual({ localId: 'p-retry', persistence: 'pending' });
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({ localId: 'p-retry', source: 'local_outbound', deliveryStatus: 'queued', text: 'hello' }),
        ]);
        expect((sync as any).pendingMessageCommitRetryTimers.has(`${sessionId}:p-retry`)).toBe(true);
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
    });

    it('wakes inactive durable pending actions with the exact request identity and retains custody', async () => {
        const sessionId = 's_pending_send_now_inactive_wake';
        storage.getState().applyMachines([createMachineFixture({ id: 'm1', storageMode: 'plain' })]);
        storage.getState().applySessions([{
            ...createSession({
                sessionId,
                metadata: {
                    machineId: 'm1',
                    path: '/repo',
                    flavor: 'codex',
                    codexSessionId: 'codex-1',
                } as any,
            }),
            active: false,
            presence: 'online',
        }]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const rawRecord = {
            role: 'user',
            content: { type: 'text', text: 'wake from pending' },
            meta: {},
        } as const;

        storage.getState().upsertPendingMessage(sessionId, {
            id: 'p-wake',
            source: 'server_pending',
            deliveryStatus: 'queued',
            localId: 'p-wake',
            createdAt: 111,
            updatedAt: 111,
            text: 'wake from pending',
            rawRecord,
        });

        const emitWithAck = vi.fn(async () => ({
            ok: true,
            id: 'm-wake',
            seq: 42,
            localId: null,
            didWrite: true,
        })) as any;

        const requestSpy = vi.spyOn(apiSocket, 'request').mockImplementation(async (_path, init) => pendingActionAcknowledgement(init));
        const { sync } = await import('./sync');
        sync.encryption = encryption;
        vi.spyOn(encryption, 'getMachineEncryption').mockReturnValue({} as any);
        sync.setMessageTransport({
            emitWithAck,
            send: vi.fn(),
        });

        await sync.sendPendingMessageNow(sessionId, {
            localId: 'p-wake',
            createdAt: 111,
            rawRecord,
            text: 'wake from pending',
        });

        expect(ensureSessionRuntimeForPendingInputMock).toHaveBeenCalledTimes(1);
        expect(ensureSessionRuntimeForPendingInputMock).toHaveBeenCalledWith(expect.objectContaining({
            sessionId,
            machineId: 'm1',
            directory: '/repo',
            initialTranscriptAfterSeq: 0,
            executionAuthorization: { provenance: 'user_request', requestId: 'p-wake' },
        }));
        expect(requestSpy.mock.calls.map(([path, init]) => [path, init?.method])).toEqual([
            [`/v2/sessions/${sessionId}/pending/p-wake/action`, 'PATCH'],
        ]);
        expect(emitWithAck).not.toHaveBeenCalled();
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([expect.objectContaining({ localId: 'p-wake', rawRecord })]);
    });

    it.each([
        {
            caseName: 'Steer-now with no reachable resume target',
            deliveryIntent: 'steer_now' as const,
            metadata: {
                host: 'test-host',
                path: '/repo',
                flavor: 'claude',
                claudeSessionId: '',
                forkV1: {
                    v: 1,
                    parentSessionId: 'parent-session',
                    parentCutoffSeqInclusive: 7,
                    createdAtMs: 1000,
                    strategy: 'replay',
                    agentHint: { agentId: 'claude' },
                },
                replaySeedV1: {
                    v: 1,
                    seedText: '',
                    sourceSessionId: 'parent-session',
                    sourceCutoffSeqInclusive: 7,
                    createdAtMs: 1000,
                    appliedToLocalId: 'local-1',
                    appliedAtMs: 2000,
                },
            } satisfies NonNullable<Session['metadata']>,
        },
        {
            caseName: 'Send-now with a denied reachable resume target',
            deliveryIntent: 'interrupt_and_send' as const,
            metadata: {
                machineId: 'm1',
                host: 'test-host',
                path: '/repo',
                flavor: 'claude',
                claudeSessionId: '',
                // The Agent took the replayed history and left no conversation id, so neither a resume nor a fresh start continues it.
                forkV1: {
                    v: 1,
                    parentSessionId: 'parent-session',
                    parentCutoffSeqInclusive: 7,
                    createdAtMs: 1000,
                    strategy: 'replay',
                    agentHint: { agentId: 'claude' },
                },
                replaySeedV1: {
                    v: 1,
                    seedText: '',
                    sourceSessionId: 'parent-session',
                    sourceCutoffSeqInclusive: 7,
                    createdAtMs: 1000,
                    appliedToLocalId: 'local-1',
                    appliedAtMs: 2000,
                },
            } satisfies NonNullable<Session['metadata']>,
        },
    ])('preserves an inactive selected row and FIFO when $caseName', async ({ deliveryIntent, metadata }) => {
        const sessionId = `s_inactive_selected_${deliveryIntent}`;
        storage.getState().applySessions([{
            ...createSession({ sessionId, metadata }),
            active: false,
            presence: 'online',
            encryptionMode: 'plain',
        }]);
        // An online Machine decides now; behind an unanswered one the message would wait instead.
        const machine = createAnsweredMachineFixture({ id: 'm1', active: true, activeAt: Date.now() });
        storage.getState().applyMachines([machine], true, { sourceServerId: getActiveServerSnapshot().serverId });

        const queuedRows = [
            { id: 'head', text: 'first command', createdAt: 100 },
            { id: 'target', text: 'selected command', createdAt: 200 },
            { id: 'tail', text: 'last command', createdAt: 300 },
        ].map((row) => ({
            ...row,
            localId: row.id,
            updatedAt: row.createdAt,
            rawRecord: {
                role: 'user' as const,
                content: { type: 'text' as const, text: row.text },
                meta: {},
            },
        }));
        for (const row of queuedRows) {
            storage.getState().upsertPendingMessage(sessionId, row);
        }

        const emitWithAck = vi.fn();
        const transportSend = vi.fn();
        const { sync } = await import('./sync');
        sync.encryption = {
            getMachineEncryption: () => null,
        } as unknown as Encryption;
        sync.setMessageTransport({ emitWithAck, send: transportSend });

        const removePendingMessageSpy = vi.spyOn(storage.getState(), 'removePendingMessage');
        const deletePendingMessageSpy = vi.spyOn(sync, 'deletePendingMessage');
        const discardPendingMessageSpy = vi.spyOn(sync, 'discardPendingMessage');
        const reorderPendingMessagesSpy = vi.spyOn(sync, 'reorderPendingMessages');
        const requestSpy = vi.spyOn(apiSocket, 'request').mockImplementation(async (_path, init) => pendingActionAcknowledgement(init));
        const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC');

        await expect(sync.sendPendingMessageNow(sessionId, {
            localId: 'target',
            createdAt: 200,
            rawRecord: queuedRows[1]!.rawRecord,
            text: 'selected command',
            deliveryIntent,
        })).rejects.toMatchObject({
            name: 'HappyError',
            kind: 'config',
            code: 'SESSION_NOT_RESUMABLE',
        });

        expect((storage.getState().sessionPending[sessionId]?.messages ?? []).map((row) => ({
            id: row.id,
            localId: row.localId,
            text: row.text,
            rawRecord: row.rawRecord,
        }))).toEqual(queuedRows.map((row) => ({
            id: row.id,
            localId: row.localId,
            text: row.text,
            rawRecord: row.rawRecord,
        })));
        expect(removePendingMessageSpy).not.toHaveBeenCalled();
        expect(deletePendingMessageSpy).not.toHaveBeenCalled();
        expect(discardPendingMessageSpy).not.toHaveBeenCalled();
        expect(reorderPendingMessagesSpy).not.toHaveBeenCalled();
        expect(requestSpy.mock.calls.map(([path, init]) => [path, init])).toContainEqual([
            `/v2/sessions/${sessionId}/pending/target/action`,
            expect.objectContaining({ method: 'PATCH' }),
        ]);
        expect(sessionRpcSpy).not.toHaveBeenCalled();
        expect(ensureSessionRuntimeForPendingInputMock).not.toHaveBeenCalled();
        expect(emitWithAck).not.toHaveBeenCalled();
        expect(transportSend).not.toHaveBeenCalled();
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
    });

    it('refreshes the exact pending session and surfaces an actionable error when an action loses its mutation race', async () => {
        const sessionId = 's_pending_action_conflict';
        const localId = 'pending-action-conflict-local';
        const outboxScope = storage.getState().profileScope!;
        const pending = pendingOutboxFixture({ sessionId, localId, text: 'steer me now' });
        storage.getState().applySessions([{
            ...createSession({ sessionId }),
            encryptionMode: 'plain',
        }]);
        (await savePendingOutboxMessage(pending, outboxScope));
        (await replayPersistedPendingOutboxForSession(sessionId, outboxScope));

        const { sync } = await import('./sync');
        sync.encryption = await Encryption.create(new Uint8Array(32).fill(7));
        const requests: Array<{ path: string; method: string }> = [];
        vi.spyOn(apiSocket, 'request').mockImplementation(async (path, init) => {
            requests.push({ path, method: init?.method ?? 'GET' });
            if (init?.method === 'PATCH') {
                return Response.json({ error: 'action-conflict' }, { status: 409 });
            }
            return Response.json({ pending: [], discarded: [] });
        });

        await expect(sync.sendPendingMessageNow(sessionId, {
            localId,
            createdAt: pending.createdAt,
            rawRecord: pending.rawRecord,
            text: pending.text,
            deliveryIntent: 'steer_now',
        })).rejects.toMatchObject({
            code: 'action-conflict',
            message: expect.stringContaining('changed'),
        });

        expect(requests).toEqual([
            { path: `/v2/sessions/${sessionId}/pending/${localId}/action`, method: 'PATCH' },
            { path: `/v2/sessions/${sessionId}/pending?includeDiscarded=1`, method: 'GET' },
        ]);
    });

    it.each([
        { status: 404, code: 'not-found' },
        { status: 409, code: 'action-conflict' },
    ])('reconciles the exact recipient for every requested-action caller on $code', async ({ status, code }) => {
        const sessionId = 's_pending_stale_action';
        const localId = 'stale-pending-local';
        const recipient = { kind: 'execution_run' as const, runId: 'stale-action-run' };
        storage.getState().applySessions([{
            ...createSession({ sessionId }), encryptionMode: 'plain',
        }]);
        storage.getState().upsertPendingMessage(sessionId, {
            id: localId, localId, recipient, createdAt: 1, updatedAt: 1,
            source: 'server_pending', deliveryStatus: 'accepted', pendingDeliveryStatus: 'server_queued',
            text: 'already materialized',
            rawRecord: { role: 'user', content: { type: 'text', text: 'already materialized' } },
        });
        storage.getState().upsertPendingMessage(sessionId, {
            id: 'main-pending-local', localId: 'main-pending-local', createdAt: 1, updatedAt: 1,
            source: 'server_pending', deliveryStatus: 'accepted', pendingDeliveryStatus: 'server_queued',
            text: 'keep main conversation input',
            rawRecord: { role: 'user', content: { type: 'text', text: 'keep main conversation input' } },
        });
        const { sync } = await import('./sync');
        sync.encryption = await Encryption.create(new Uint8Array(32).fill(7));
        const paths: string[] = [];
        vi.spyOn(apiSocket, 'request').mockImplementation(async (path, init) => {
            paths.push(path);
            if (init?.method === 'PATCH') return Response.json({ error: code }, { status });
            return Response.json({ pending: [] });
        });

        await expect(sync.updatePendingRequestedAction(
            sessionId, localId, { v: 1, kind: 'enqueue' },
        )).rejects.toMatchObject({ code });

        expect(storage.getState().sessionPending[sessionId]?.messages.map((message) => message.localId)).toEqual(['main-pending-local']);
        expect(paths).toEqual([
            `/v2/sessions/${sessionId}/execution-runs/${recipient.runId}/pending/${localId}/action`,
            `/v2/sessions/${sessionId}/execution-runs/${recipient.runId}/pending?includeDiscarded=1`,
        ]);
    });

    it('normalizes an omitted pending delivery intent onto the canonical durable action path', async () => {
        const sessionId = 's_pending_default_action';
        const localId = 'pending-default-action-local';
        const pending = pendingOutboxFixture({ sessionId, localId, text: 'send this now' });
        storage.getState().applySessions([{
            ...createSession({ sessionId }),
            encryptionMode: 'plain',
        }]);
        storage.getState().upsertPendingMessage(sessionId, {
            id: localId, localId, createdAt: pending.createdAt, updatedAt: pending.createdAt,
            source: 'server_pending', deliveryStatus: 'queued', text: pending.text, rawRecord: pending.rawRecord,
        });

        const { sync } = await import('./sync');
        sync.encryption = await Encryption.create(new Uint8Array(32).fill(7));
        const requests: Array<{ path: string; method: string; body: unknown }> = [];
        vi.spyOn(apiSocket, 'request').mockImplementation(async (path, init) => {
            requests.push({ path, method: init?.method ?? 'GET', body: JSON.parse(String(init?.body)) });
            return pendingActionAcknowledgement(init);
        });

        await expect(sync.sendPendingMessageNow(sessionId, {
            localId,
            createdAt: pending.createdAt,
            rawRecord: pending.rawRecord,
            text: pending.text,
        })).resolves.toMatchObject({ type: 'retry_scheduled' });

        expect(requests).toEqual([{
            path: `/v2/sessions/${sessionId}/pending/${localId}/action`,
            method: 'PATCH',
            body: { requestedAction: { v: 1, kind: 'send_now' } },
        }]);
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({ id: localId, localId, rawRecord: pending.rawRecord, source: 'server_pending' }),
        ]);
    });

    it('commits pending retry messages for plaintext sessions without requiring session encryption', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        const sessionId = 's_plain_pending_retry';
        storage.getState().applySessions([{ ...createSession({ sessionId }), encryptionMode: 'plain' }]);

        const encryption = {
            getSessionEncryption: () => null,
        } as unknown as Encryption;

        const rawRecord = {
            role: 'user',
            content: { type: 'text', text: 'hello' },
            meta: {},
        } as const;

        storage.getState().upsertPendingMessage(sessionId, {
            id: 'p-retry',
            localId: 'p-retry',
            createdAt: 111,
            updatedAt: 111,
            text: 'hello',
            rawRecord,
        });

        const emitWithAck = vi.fn(async () => ({
            ok: true,
            id: 'm1',
            seq: 1,
            localId: null,
            didWrite: true,
        })) as any;

        const { sync } = await import('./sync');
        sync.encryption = encryption as any;
        sync.setMessageTransport({
            emitWithAck,
            send: vi.fn(),
        });

        (sync as any).schedulePendingMessageCommitRetry({ sessionId, localId: 'p-retry' });
        await vi.advanceTimersByTimeAsync(1_000);
        await vi.runAllTimersAsync();

        expect(emitWithAck).toHaveBeenCalledWith(
            'message',
            expect.objectContaining({
                sid: sessionId,
                message: expect.objectContaining({ t: 'plain', v: expect.any(Object) }),
                localId: 'p-retry',
                sentFrom: 'retry',
                messageRole: 'user',
                usageTimingV1: { v: 1, minMs: null, maxMs: null },
            }),
            expect.anything(),
        );
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
        vi.useRealTimers();
    });

    it('replays a selected Composer attachment retry through the canonical runtime RPC', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        try {
            const sessionId = 's_pending_composer_attachment_retry_runtime_rpc';
            const localId = 'pending-composer-retry-runtime-rpc';
            storage.getState().applySessions([createSession({ sessionId })]);

            const encryption = await Encryption.create(new Uint8Array(32).fill(9));
            await encryption.initializeSessions(new Map([[sessionId, null]]));
            const rawRecord = composerAttachmentRawRecord({
                text: 'Retry with this selected Composer attachment.',
                instanceId: 'pending-composer-retry-runtime-rpc-1',
            });
            storage.getState().upsertPendingMessage(sessionId, {
                id: localId,
                localId,
                createdAt: 111,
                updatedAt: 111,
                text: rawRecord.content.text,
                rawRecord,
            });

            const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC').mockResolvedValue({ ok: true } as any);
            const emitWithAck = vi.fn();
            const { sync } = await import('./sync');
            sync.encryption = encryption;
            sync.setMessageTransport({ emitWithAck, send: vi.fn() });

            (sync as any).schedulePendingMessageCommitRetry({ sessionId, localId });
            await vi.advanceTimersByTimeAsync(1_000);

            expect(sessionRpcSpy).toHaveBeenCalledWith(
                sessionId,
                SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND,
                expect.objectContaining({
                    localId,
                    meta: expect.objectContaining(rawRecord.meta),
                }),
                { timeoutMs: 7_500 },
            );
            expect(emitWithAck).not.toHaveBeenCalled();
            expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
                expect.objectContaining({
                    localId,
                    createdAt: 111,
                    rawRecord,
                    deliveryStatus: 'accepted',
                }),
            ]);
            expect((sync as any).pendingMessageCommitRetryTimers.has(`${sessionId}:${localId}`)).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps a selected Composer attachment retry pending when the runtime RPC is unavailable', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        try {
            const sessionId = 's_pending_composer_attachment_retry_runtime_unavailable';
            const localId = 'pending-composer-retry-runtime-unavailable';
            storage.getState().applySessions([createSession({
                sessionId,
                metadata: { version: '0.0.9' } as any,
            })]);

            const encryption = await Encryption.create(new Uint8Array(32).fill(9));
            await encryption.initializeSessions(new Map([[sessionId, null]]));
            const rawRecord = composerAttachmentRawRecord({
                text: 'Keep this retry selected Composer attachment.',
                instanceId: 'pending-composer-retry-runtime-unavailable-1',
            });
            storage.getState().upsertPendingMessage(sessionId, {
                id: localId,
                localId,
                createdAt: 111,
                updatedAt: 111,
                text: rawRecord.content.text,
                rawRecord,
            });

            const sessionRpcSpy = vi.spyOn(apiSocket, 'sessionRPC');
            const emitWithAck = vi.fn();
            const { sync } = await import('./sync');
            sync.encryption = encryption;
            sync.setMessageTransport({ emitWithAck, send: vi.fn() });

            (sync as any).schedulePendingMessageCommitRetry({ sessionId, localId });
            await vi.advanceTimersByTimeAsync(1_000);

            expect(sessionRpcSpy).not.toHaveBeenCalled();
            expect(emitWithAck).not.toHaveBeenCalled();
            expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
                expect.objectContaining({ localId, createdAt: 111, rawRecord }),
            ]);
            expect((sync as any).pendingMessageCommitRetryTimers.has(`${sessionId}:${localId}`)).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('drops pending retry for inactive replay forks that cannot resume before socket emit', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        const sessionId = 's_plain_pending_retry_consumed_replay';
        storage.getState().applySessions([{
            ...createSession({
                sessionId,
                metadata: {
                    flavor: 'claude',
                    claudeSessionId: '',
                    forkV1: {
                        v: 1,
                        parentSessionId: 'parent-session',
                        parentCutoffSeqInclusive: 7,
                        createdAtMs: 1000,
                        strategy: 'replay',
                        providerHint: { providerId: 'claude' },
                    },
                    replaySeedV1: {
                        v: 1,
                        seedText: '',
                        sourceSessionId: 'parent-session',
                        sourceCutoffSeqInclusive: 7,
                        createdAtMs: 1000,
                        appliedToLocalId: 'local-1',
                        appliedAtMs: 2000,
                    },
                } as any,
            }),
            active: false,
            presence: 'online',
            encryptionMode: 'plain',
        } as any]);

        const rawRecord = {
            role: 'user',
            content: { type: 'text', text: 'do not retry' },
            meta: {},
        } as const;

        storage.getState().upsertPendingMessage(sessionId, {
            id: 'p-retry-blocked',
            localId: 'p-retry-blocked',
            createdAt: 111,
            updatedAt: 111,
            text: 'do not retry',
            rawRecord,
        });

        const emitWithAck = vi.fn(async () => ({
            ok: true,
            id: 'm-blocked',
            seq: 1,
            localId: null,
            didWrite: true,
        })) as any;

        const { sync } = await import('./sync');
        sync.encryption = { getSessionEncryption: () => null } as unknown as Encryption;
        sync.setMessageTransport({
            emitWithAck,
            send: vi.fn(),
        });

        (sync as any).schedulePendingMessageCommitRetry({ sessionId, localId: 'p-retry-blocked' });
        await vi.advanceTimersByTimeAsync(1_000);
        await vi.runAllTimersAsync();

        expect(emitWithAck).not.toHaveBeenCalled();
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
        expect((sync as any).pendingMessageCommitRetryTimers.has(`${sessionId}:p-retry-blocked`)).toBe(false);
        vi.useRealTimers();
    });

    it('sends plaintext message envelopes when session encryptionMode is plain', async () => {
        const sessionId = 's_plain_send';
        storage.getState().applySessions([{ ...createSession({ sessionId }), encryptionMode: 'plain' }]);

        const encryptRawRecord = vi.fn(async () => {
            throw new Error('encryptRawRecord should not be called')
        })
        const encryption = {
            getSessionEncryption: () => ({ encryptRawRecord }),
        } as unknown as Encryption;

        const emitWithAck = vi.fn(async () => ({
            ok: true,
            id: 'm1',
            seq: 1,
            localId: null,
            didWrite: true,
        })) as any;

        const { sync } = await import('./sync');
        sync.encryption = encryption as any;
        vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());
        sync.setMessageTransport({
            emitWithAck,
            send: vi.fn(),
        });

        await sync.sendMessage(sessionId, 'hello');

        expect(encryptRawRecord).not.toHaveBeenCalled();
        expect(emitWithAck).toHaveBeenCalledWith(
            'message',
            expect.objectContaining({
                sid: sessionId,
                message: expect.objectContaining({ t: 'plain', v: expect.any(Object) }),
                messageRole: 'user',
            }),
            expect.anything(),
        );
    });

    it('includes metaOverrides (e.g. meta.happier) in the outbound rawRecord meta', async () => {
        const sessionId = 's_meta_overrides';
        storage.getState().applySessions([createSession({ sessionId })]);

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());
        sync.setMessageTransport({
            emitWithAck: vi.fn(async () => ({
                ok: true,
                id: 'm1',
                seq: 1,
                localId: null,
                didWrite: true,
            })) as any,
            send: vi.fn(),
        });

        await sync.sendMessage(sessionId, 'hello', 'Review comments (0)', {
            happier: { kind: 'review_comments.v1', payload: { sessionId, comments: [] } },
        } as any);

        const pending = storage.getState().sessionPending[sessionId]?.messages ?? [];
        expect(pending.length).toBe(0);
        const sessionMessages = storage.getState().sessionMessages[sessionId];
        const transcriptIds = sessionMessages?.messageIdsOldestFirst ?? [];
        const transcript = sessionMessages
            ? transcriptIds.map((id) => sessionMessages.messagesById[id]).filter(Boolean)
            : [];
        const user = transcript.find((m) => m.kind === 'user-text') as any;
        expect(user?.meta?.happier?.kind).toBe('review_comments.v1');
        expect(user?.seq).toBe(1);
    });

    it('does not materialize appendSystemPrompt in first-turn message metadata', async () => {
        const sessionId = 's_profile_override';
        storage.getState().applySessions([{ ...createSession({ sessionId }), encryptionMode: 'plain' }]);

        const emitWithAck = vi.fn(async () => ({
            ok: true,
            id: 'm1',
            seq: 1,
            localId: null,
            didWrite: true,
        })) as any;

        const { sync } = await import('./sync');
        sync.encryption = {
            getSessionEncryption: () => null,
        } as any;
        vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());
        sync.setMessageTransport({
            emitWithAck,
            send: vi.fn(),
        });

        await sync.sendMessage(
            sessionId,
            'hello',
            undefined,
            undefined,
            { profileId: 'profile-test' },
        );

        const payload = emitWithAck.mock.calls[0]?.[1];
        expect(payload?.message?.t).toBe('plain');
        expect(Object.prototype.hasOwnProperty.call(payload?.message?.v?.meta ?? {}, 'appendSystemPrompt')).toBe(false);
    });

    it('clears optimistic thinking when a turn is aborted even if session.thinking is already false', async () => {
        const sessionId = 's_turn_aborted';
        storage.getState().applySessions([createSession({ sessionId })]);
        storage.getState().markSessionOptimisticThinking(sessionId);
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).not.toBeNull();

        const { sync } = await import('./sync');
        await (sync as any).applySessionThinkingFromTaskLifecycle(sessionId, {
            type: 'turn_aborted',
            id: 'task-abort-1',
            createdAt: Date.now(),
        });

        expect(storage.getState().sessions[sessionId].thinking).toBe(false);
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
    });

    it('keeps canonical Turn thinking and optimistic state when a historical lifecycle callback arrives', async () => {
        const sessionId = 'canonical_turn_lifecycle_callback';
        storage.getState().applySessions([{
            ...createSession({ sessionId }),
            latestTurnId: 'new-turn',
            latestTurnStatus: 'in_progress',
            latestTurnStatusObservedAt: 100,
            thinking: true,
        }]);
        storage.getState().markSessionOptimisticThinking(sessionId);
        const optimisticThinkingAt = storage.getState().sessions[sessionId].optimisticThinkingAt;
        const { sync } = await import('./sync');
        const applyLifecycle = Reflect.get(sync, 'applySessionThinkingFromTaskLifecycle') as
            (sessionId: string, event: import('./engine/sessions/taskLifecycle').TaskLifecycleEvent) => void;
        applyLifecycle(sessionId, { type: 'turn_cancelled', id: 'old-turn', createdAt: 1000 });
        expect(storage.getState().sessions[sessionId]).toMatchObject({
            latestTurnId: 'new-turn', latestTurnStatus: 'in_progress', latestTurnStatusObservedAt: 100,
            thinking: true, optimisticThinkingAt,
        });
    });

    it('keeps running approved tools active when a turn is aborted without tool error proof', async () => {
        const sessionId = 's_turn_aborted_tools';
        const now = Date.now();

        storage.getState().applySessions([{
            ...createSession({ sessionId }),
            agentState: {
                completedRequests: {
                    'tool-1': {
                        tool: 'Bash',
                        arguments: { command: 'sleep 5' },
                        createdAt: now - 5_000,
                        completedAt: now - 4_000,
                        status: 'approved',
                    },
                },
            },
        } as any]);

        storage.getState().applyMessagesLoaded(sessionId);
        storage.getState().applyMessages(sessionId, [{
            id: 'm-tool-call',
            localId: null,
            createdAt: now - 3_000,
            role: 'agent',
            isSidechain: false,
            content: [{
                type: 'tool-call',
                id: 'tool-1',
                name: 'Bash',
                input: { command: 'sleep 5' },
                description: null,
                uuid: 'tool-uuid-1',
                parentUUID: null,
            }],
        } as any]);

        const beforeAbortSessionMessages = storage.getState().sessionMessages[sessionId];
        const beforeAbortIds = beforeAbortSessionMessages?.messageIdsOldestFirst ?? [];
        const beforeAbortMessages = beforeAbortIds.map((id) => beforeAbortSessionMessages.messagesById[id]).filter(Boolean);
        const beforeAbort = beforeAbortMessages.find(
            (message) => message.kind === 'tool-call' && message.tool.permission?.id === 'tool-1'
        );
        if (!beforeAbort || beforeAbort.kind !== 'tool-call') {
            throw new Error('Expected tool-call message before abort');
        }
        expect(beforeAbort.tool.state).toBe('running');

        const { sync } = await import('./sync');
        await (sync as any).applySessionThinkingFromTaskLifecycle(sessionId, {
            type: 'turn_aborted',
            id: 'tool-1',
            createdAt: Date.now(),
        });

        const afterAbortSessionMessages = storage.getState().sessionMessages[sessionId];
        const afterAbortIds = afterAbortSessionMessages?.messageIdsOldestFirst ?? [];
        const afterAbortMessages = afterAbortIds.map((id) => afterAbortSessionMessages.messagesById[id]).filter(Boolean);
        const afterAbort = afterAbortMessages.find(
            (message) => message.kind === 'tool-call' && message.tool.permission?.id === 'tool-1'
        );
        if (!afterAbort || afterAbort.kind !== 'tool-call') {
            throw new Error('Expected tool-call message after abort');
        }
        expect(afterAbort.tool.state).toBe('running');
        expect(afterAbort.tool.permission?.status).toBe('approved');
        expect(afterAbort.tool.result).toBeUndefined();
        expect(afterAbort.tool.completedAt).toBeNull();
    });

    it('does not force running state from fetched task_started lifecycle events', async () => {
        const sessionId = 's_task_started_fetch';
        storage.getState().applySessions([
            {
                ...createSession({ sessionId }),
                latestTurnStatus: 'completed',
            },
        ]);

        const { sync } = await import('./sync');
        await (sync as any).applySessionThinkingFromTaskLifecycle(sessionId, {
            type: 'task_started',
            id: 'task-start-1',
            createdAt: Date.now(),
        });

        expect(storage.getState().sessions[sessionId].thinking).toBe(false);
        expect(storage.getState().sessions[sessionId].latestTurnStatus).toBe('completed');
    });

    it('keeps a positive exact runtime RPC acknowledgement accepted when its Account retires before postflight', async () => {
        const sessionId = 's_exact_runtime_ack_retired_before_postflight';
        const serverId = getActiveServerSnapshot().serverId;
        const session = {
            ...createSession({ sessionId }),
            serverId,
            encryptionMode: 'plain' as const,
        };
        storage.getState().applySessions([session]);
        const accountLifetime = captureActiveServerAccountScopeLifetime();
        expect(accountLifetime).not.toBeNull();

        let acknowledgementStarted!: () => void;
        const acknowledgementStartedGate = new Promise<void>((resolve) => { acknowledgementStarted = resolve; });
        let releaseAcknowledgement!: () => void;
        const acknowledgementGate = new Promise<void>((resolve) => { releaseAcknowledgement = resolve; });
        const sessionRpc = vi.spyOn(apiSocket, 'sessionRPC').mockImplementation(async () => {
            acknowledgementStarted();
            await acknowledgementGate;
            return { ok: true } as never;
        });
        const emitWithAck = vi.fn();
        const { sync } = await import('./sync');
        sync.setMessageTransport({ emitWithAck, send: vi.fn() });

        const sending = sync.sendMessage(sessionId, 'accepted by runtime', undefined, undefined, {
            localId: 'runtime-accepted-local',
            serverId,
            accountLifetime: accountLifetime!,
            session,
        });
        await acknowledgementStartedGate;
        const pendingBeforeRetirement = storage.getState().sessionPending[sessionId]?.messages ?? [];
        retireActiveServerAccountScopeLifetime();
        releaseAcknowledgement();

        await expect(sending).resolves.toEqual({
            localId: 'runtime-accepted-local',
            persistence: 'provider_direct',
            providerAcceptancePending: true,
        });
        expect(sessionRpc).toHaveBeenCalledOnce();
        expect(emitWithAck).not.toHaveBeenCalled();
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual(pendingBeforeRetirement);
        expect(ensureSessionRuntimeForPendingInputMock).not.toHaveBeenCalled();
    });

    it('keeps a positive exact socket acknowledgement committed when its Account retires before postflight', async () => {
        const sessionId = 's_exact_socket_ack_retired_before_postflight';
        const serverId = getActiveServerSnapshot().serverId;
        const session = {
            ...createSession({
                sessionId,
                metadata: { machineId: 'machine-exact', path: '/repo/exact', flavor: 'codex' } as any,
            }),
            serverId,
            encryptionMode: 'plain' as const,
        };
        storage.getState().applySessions([session]);
        const accountLifetime = captureActiveServerAccountScopeLifetime();
        expect(accountLifetime).not.toBeNull();
        vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());

        let acknowledgementStarted!: () => void;
        const acknowledgementStartedGate = new Promise<void>((resolve) => { acknowledgementStarted = resolve; });
        let releaseAcknowledgement!: () => void;
        const acknowledgementGate = new Promise<void>((resolve) => { releaseAcknowledgement = resolve; });
        const emitWithAck = vi.fn(async () => {
            acknowledgementStarted();
            await acknowledgementGate;
            return {
                ok: true,
                id: 'socket-accepted-message',
                seq: 17,
                localId: 'socket-accepted-local',
                didWrite: true,
            };
        });
        const { sync } = await import('./sync');
        sync.setMessageTransport({ emitWithAck: emitWithAck as any, send: vi.fn() });

        const sending = sync.sendMessage(sessionId, 'committed by socket', undefined, undefined, {
            localId: 'socket-accepted-local',
            serverId,
            accountLifetime: accountLifetime!,
            session,
        });
        await acknowledgementStartedGate;
        const pendingBeforeRetirement = storage.getState().sessionPending[sessionId]?.messages ?? [];
        retireActiveServerAccountScopeLifetime();
        releaseAcknowledgement();

        await expect(sending).resolves.toEqual({
            localId: 'socket-accepted-local',
            seq: 17,
            persistence: 'transcript_committed',
        });
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual(pendingBeforeRetirement);
        expect(ensureSessionRuntimeForPendingInputMock).not.toHaveBeenCalled();
    });

    it.each([
        ['real local id', 'steer_now'],
        ['synthetic display id', undefined],
    ] as const)(
        'sendPendingMessageNow rejects quarantined custody addressed by %s before any submit transport',
        async (identifierKind, deliveryIntent) => {
            const sessionId = `s_pending_quarantine_${identifierKind.replaceAll(' ', '_')}`;
            const localId = 'quarantined-send-now';
            const outboxScope = storage.getState().profileScope!;
            const rawRecord = {
                role: 'user' as const,
                content: { type: 'text' as const, text: 'quarantined' },
                meta: {},
            };
            storage.getState().applySessions([createSession({ sessionId })]);
            (await savePendingOutboxMessage(pendingOutboxFixture({
                sessionId,
                localId,
                text: 'quarantined',
            }), outboxScope));
            const persistenceKey = scopedSessionLocalStateKey('session-pending-outbox-v1', outboxScope);
            const persisted = JSON.parse((await readBrowserRecord(persistenceKey))!) as Record<string, Array<Record<string, unknown>>>;
            persisted[sessionId]![0]!.operation = 'future-operation';
            await writeBrowserRecord(persistenceKey, JSON.stringify(persisted));
            expect((await replayPersistedPendingOutboxForSession(sessionId, outboxScope))).toEqual([]);
            const projection = storage.getState().sessionPending[sessionId]?.messages[0]!;
            const addressedId = identifierKind === 'real local id' ? localId : projection.id;

            const encryption = await Encryption.create(new Uint8Array(32).fill(9));
            await encryption.initializeSessions(new Map([[sessionId, null]]));
            const emitWithAck = vi.fn();
            const send = vi.fn();
            const sessionRpc = vi.spyOn(apiSocket, 'sessionRPC');
            const { sync } = await import('./sync');
            sync.encryption = encryption;
            sync.setMessageTransport({ emitWithAck, send });

            await expect(sync.sendPendingMessageNow(sessionId, {
                localId: addressedId,
                createdAt: 111,
                rawRecord,
                text: 'quarantined',
                ...(deliveryIntent ? { deliveryIntent } : {}),
            })).rejects.toThrow('Persisted pending outbox row is quarantined');

            expect(sessionRpc).not.toHaveBeenCalled();
            expect(emitWithAck).not.toHaveBeenCalled();
            expect(send).not.toHaveBeenCalled();
            expect((await loadPendingOutboxForSession(sessionId, outboxScope))).toEqual([
                expect.objectContaining({ localId, operation: 'quarantined' }),
            ]);
        },
    );

    it('updatePendingRequestedAction rejects quarantined custody addressed by canonical localId before PATCH', async () => {
            const sessionId = 's_pending_action_quarantine_canonical_local_id';
            const localId = 'quarantined-action';
            const outboxScope = storage.getState().profileScope!;
            storage.getState().applySessions([createSession({ sessionId })]);
            (await savePendingOutboxMessage(pendingOutboxFixture({
                sessionId,
                localId,
                text: 'quarantined action',
            }), outboxScope));
            const persistenceKey = scopedSessionLocalStateKey('session-pending-outbox-v1', outboxScope);
            const persisted = JSON.parse((await readBrowserRecord(persistenceKey))!) as Record<string, Array<Record<string, unknown>>>;
            persisted[sessionId]![0]!.operation = 'future-operation';
            await writeBrowserRecord(persistenceKey, JSON.stringify(persisted));
            (await replayPersistedPendingOutboxForSession(sessionId, outboxScope));
            const request = vi.spyOn(apiSocket, 'request').mockResolvedValue(new Response(null, { status: 204 }));
            const { sync } = await import('./sync');

            await expect((sync as any).updatePendingRequestedAction(
                sessionId,
                localId,
                { v: 1, kind: 'send_now' },
            )).rejects.toThrow('Persisted pending outbox row is quarantined');

            expect(request).not.toHaveBeenCalled();
            expect(runtimeFetchWithServerReachabilityMock).not.toHaveBeenCalled();
    });

    it.each([
        { didUpdate: true, operation: 'enqueue', shouldRetain: false },
        { didUpdate: true, operation: 'cancel', shouldRetain: true },
        { didUpdate: false, operation: 'enqueue', shouldRetain: false },
    ] as const)(
        'an action PATCH with didUpdate=$didUpdate handles same-scope $operation custody without touching another scope',
        async ({ didUpdate, operation, shouldRetain }) => {
            const sessionId = `s_pending_action_custody_${operation}_${didUpdate}`;
            const localId = `action-custody-${operation}-${didUpdate}`;
            const outboxScope = storage.getState().profileScope!;
            const otherScope = { ...outboxScope, accountId: 'other-account' };
            storage.getState().applySessions([createSession({ sessionId })]);
            (await savePendingOutboxMessage(pendingOutboxFixture({
                sessionId,
                localId,
                text: `${operation} custody`,
                operation,
            }), outboxScope));
            (await savePendingOutboxMessage(pendingOutboxFixture({
                sessionId,
                localId,
                text: 'other scope custody',
                operation: 'enqueue',
            }), otherScope));
            const request = vi.spyOn(apiSocket, 'request').mockResolvedValue(Response.json({ didUpdate, requestedAction: { v: 1, kind: 'send_now' } }));
            const { sync } = await import('./sync');

            await expect((sync as any).updatePendingRequestedAction(
                sessionId,
                localId,
                { v: 1, kind: 'send_now' },
            )).resolves.toEqual({ didUpdate, requestedAction: { v: 1, kind: 'send_now' } });

            expect(request).toHaveBeenCalledTimes(1);
            expect((await loadPendingOutboxForSession(sessionId, outboxScope))).toEqual(
                shouldRetain
                    ? [expect.objectContaining({ localId, operation })]
                    : [],
            );
            expect((await loadPendingOutboxForSession(sessionId, otherScope))).toEqual([
                expect.objectContaining({ localId, operation: 'enqueue' }),
            ]);
        },
    );

    it('preserves the current session permission metadata after a direct send', async () => {
        const sessionId = 's_perm_next_prompt_noop';
        storage.getState().applySessions([
            {
                ...createSession({ sessionId }),
                metadata: { permissionMode: 'safe-yolo', permissionModeUpdatedAt: Date.now() } as any,
            },
        ]);

        storage.getState().applySettingsLocal({ sessionPermissionModeApplyTiming: 'next_prompt' as any });

        const encryption = await Encryption.create(new Uint8Array(32).fill(9));
        await encryption.initializeSessions(new Map([[sessionId, null]]));

        const { sync } = await import('./sync');
        sync.encryption = encryption;
        vi.spyOn(apiSocket, 'sessionRPC').mockRejectedValue(createRpcMethodNotAvailableError());
        sync.setMessageTransport({
            emitWithAck: vi.fn(async () => ({
                ok: true,
                id: 'm1',
                seq: 1,
                localId: null,
                didWrite: true,
            })) as any,
            send: vi.fn(),
        });

        const metadataBeforeSend = storage.getState().sessions[sessionId].metadata;

        await sync.sendMessage(sessionId, 'hello');

        expect(storage.getState().sessions[sessionId].metadata).toEqual(metadataBeforeSend);
    });
});

/**
 * These deciding rejection/auth cases exercise real Account, readiness and Sync owners.
 * The older unrelated direct-Sync family above remains a separately scoped harness migration.
 */
const accountTransport = vi.hoisted(() => ({ enabled: false, authDenied: false, ack: vi.fn(), emitted: vi.fn() }));
installDisconnectedServerSocketBoundary((socket) => {
    socket.connected = accountTransport.enabled;
    // This Account fixture serves a reachable Socket transport, including recovery
    // after the real authenticated endpoint supervisor invalidates its probe.
    vi.spyOn(socket, 'connect').mockImplementation(() => {
        socket.connected = accountTransport.enabled && !accountTransport.authDenied;
        if (socket.connected) for (const listener of socket.listeners('connect')) listener();
        return socket;
    });
    vi.spyOn(socket, 'timeout').mockReturnValue(socket);
    vi.spyOn(socket, 'emit').mockImplementation((event, ...args: unknown[]) => {
        accountTransport.emitted(event, ...args);
        return socket;
    });
    vi.spyOn(socket, 'emitWithAck').mockImplementation(async (event, payload: unknown) => {
        if (event === SOCKET_RPC_EVENTS.CALL) return { ok: false, error: 'RPC method not available', errorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE };
        if (event === SESSION_HUMAN_PRESENCE_VISIBLE_REPLACE_EVENT) {
            const visible = SessionHumanPresenceVisibleReplaceV1Schema.parse(payload);
            return SessionHumanPresenceVisibleReplaceResultV1Schema.parse({ v: 1, ok: true,
                admittedSessionIds: visible.sessionIds, ...('locations' in visible ? { admittedLocations: visible.locations } : {}) });
        }
        if (event === SESSION_CONSUMPTION_REPLACE_EVENT) {
            const declaration = SessionConsumptionReplaceV1Schema.parse(payload);
            return SessionConsumptionReplaceAckV1Schema.parse({ v: 1, ok: true,
                liveSessionIds: declaration.liveSessionIds, durableSessionIds: declaration.durableSessionIds });
        }
        return accountTransport.ack(event, payload);
    });
});

describe('sync.sendMessage rejection and auth through the applied Account', () => {
    let restored: Awaited<ReturnType<typeof restoreServerAccountForTest>> | undefined;
    let authScreen: RenderScreenResult | undefined;
    let webLocks: ReturnType<typeof installWebLockManagerMock>;
    let state: typeof storage;
    let runtime: typeof import('./syncEngine')['sync'];
    let authProbeStatuses: number[];
    let metadataBoundary: ReturnType<typeof createSessionMetadataHttpBoundary>;
    let metadataPatches: unknown[];
    let sessionDetailReads: number;
    let disposePendingSettlement: (() => void) | undefined;

    const request = createSessionReadBatchFetchBoundary(async (url: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const path = new URL(String(url), 'https://optimistic-account.example.test').pathname;
        if (path === '/health') return Response.json({});
        if (path === '/v1/auth/ping') {
            const status = accountTransport.authDenied ? 401 : 200;
            authProbeStatuses.push(status);
            return Response.json(status === 401 ? { error: 'invalid_token' } : {}, { status });
        }
        if (path === '/v1/features') return Response.json(createRootLayoutFeaturesResponse());
        if (path === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 1 });
        if (path === '/v1/account/encryption/currentness') return Response.json({
            mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null,
            updatedAt: 1, recipientEnvelopeReadiness: { status: 'unavailable', reason: 'plain_account' },
        });
        if (path === '/v2/account/settings') return Response.json({ content: null, version: 0 });
        if (path === '/v2/cursor') return Response.json({ cursor: 0, changesFloor: 0 });
        if (init?.method === 'PATCH' && path.startsWith('/v2/sessions/')) {
            metadataPatches.push(JSON.parse(String(init.body)));
        }
        if ((init?.method ?? 'GET') === 'GET' && path.startsWith('/v2/sessions/')) {
            sessionDetailReads += 1;
        }
        const metadataResponse = metadataBoundary.handle(url, init);
        if (metadataResponse) return metadataResponse;
        return Response.json({ error: 'not_found' }, { status: 404 });
    });

    beforeEach(async () => {
        // Keep the untouched legacy family isolated; none of its internal fakes can
        // participate in the deciding Account/HTTP/Socket corridor below.
        vi.restoreAllMocks();
        vi.resetModules();
        vi.doUnmock('@/sync/runtime/orchestration/connectionManager');
        vi.doUnmock('@/sync/runtime/connectivity/serverReachabilityRuntimeFetch');
        vi.doUnmock('@/sync/ops');
        vi.doUnmock('@/agents/catalog/catalog');
        vi.doUnmock('@/agents/catalog/registryCore');
        vi.doUnmock('@/voice/context/voiceHooks');
        vi.doUnmock('@/log');
        vi.doUnmock('@/track');
        webLocks = installWebLockManagerMock();
        vi.stubGlobal('indexedDB', new IDBFactory());
        accountTransport.enabled = true;
        accountTransport.ack.mockReset();
        accountTransport.emitted.mockReset();
        accountTransport.authDenied = false;
        authProbeStatuses = [];
        metadataPatches = [];
        sessionDetailReads = 0;
        await loadSyncSingletonForTests();
        state = (await import('./domains/state/storage')).storage;
        metadataBoundary = createSessionMetadataHttpBoundary(() => state.getState().sessions);
        restored = await restoreServerAccountForTest({
            serverUrl: 'https://optimistic-account.example.test',
            accountId: 'sync-test-account',
            credentialScope: 'restored-home',
            request,
        });
        // The readiness adapter, including authenticated probes, remains real.
        (await import('@/utils/system/runtimeFetch')).setRuntimeFetch(request);
        runtime = (await import('./syncEngine')).sync;
        const { AuthProvider } = await import('@/auth/context/AuthContext');
        const { renderScreen } = await import('@/dev/testkit/render/renderScreen');
        authScreen = await renderScreen(React.createElement(AuthProvider, {
            initialCredentials: restored.credentials, children: null,
        }));
    });

    afterEach(async () => {
        vi.useRealTimers();
        disposePendingSettlement?.();
        disposePendingSettlement = undefined;
        await authScreen?.unmount();
        authScreen = undefined;
        await restored?.dispose();
        restored = undefined;
        accountTransport.enabled = false;
        webLocks.restore();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    function installSession(sessionId: string): void {
        state.getState().applySessions([createSessionFixture({
            id: sessionId, serverId: restored!.home.id, active: true,
            metadata: { path: '/repo', host: 'test-host', version: '0.0.9' },
        })]);
    }

    function retainUnrelatedPending(sessionId: string): void {
        state.getState().upsertPendingMessage(sessionId, {
            id: 'p-persisted', localId: 'p-persisted', createdAt: 222, updatedAt: 222,
            text: 'keep me',
            rawRecord: { role: 'user', content: { type: 'text', text: 'keep me' }, meta: {} },
        });
    }

    it('commits the current owner display projection with its renamed full tuple', async () => {
        const sessionId = 's_current_owner_display';
        installSession(sessionId);
        metadataBoundary.replaceSession(sessionId, createPlainSessionCurrentProjectionRecordFixture({
            id: sessionId,
            metadataVersion: 7,
            agentStateVersion: 4,
            metadata: { path: '/private/project', host: 'owner-host', version: '0.3.0',
                name: 'Private project', summary: { text: 'Before', updatedAt: 1 } },
        }));

        await runtime.patchSessionMetadataWithRetry(sessionId, (metadata) => ({
            ...metadata, summary: { text: 'Renamed', updatedAt: 2 },
        }), { mutationIntent: 'rename_session' });

        expect(metadataPatches).toEqual([expect.objectContaining({
            mode: 'owner',
            sharedMetadata: expect.objectContaining({ expectedVersion: 7 }),
            displayProjectionV1: expect.objectContaining({
                v: 1,
                sourceMetadataVersion: 8,
                metadataLayoutVersion: 1,
                shared: expect.objectContaining({ t: 'plain' }),
                owner: expect.objectContaining({ t: 'plain' }),
            }),
        })]);
        const patch = SessionMetadataTuplePatchV1Schema.parse(metadataPatches[0]);
        if (patch.mode !== 'owner') throw new Error('Expected the current owner tuple mutation');
        const display = SessionDisplayProjectionV1Schema.parse(patch.displayProjectionV1);
        expect(await openSessionSharedDisplayEnvelopeV1({
            sessionMode: 'plain', envelope: display.shared,
        })).toEqual({ ok: true, display: { v: 1, summaryText: 'Renamed' } });
        expect(openSessionOwnerDisplayEnvelopeV1({
            accountMode: 'plain', envelope: display.owner,
        })).toEqual({ ok: true, display: { v: 1, path: '/private/project', host: 'owner-host', name: 'Private project' } });
        expect(state.getState().sessions[sessionId]?.metadataVersion).toBe(8);
    });

    it.each([1, 0] as const)('retains full route readiness after committing a rename to an admitted layout %s owner tuple', async (layout) => {
        const sessionId = 's_admitted_owner_rename';
        installSession(sessionId);
        const metadata = { path: '/private/project', host: 'owner-host', version: '0.3.0',
            name: 'Private project', summary: { text: 'Before', updatedAt: 1 } };
        const record = createPlainSessionCurrentProjectionRecordFixture({
            id: sessionId,
            metadataVersion: 7,
            agentStateVersion: 4,
            metadata,
        });
        if (layout === 0) {
            const { ownerMetadata: _ownerMetadata, ...legacy } = record;
            metadataBoundary.replaceSession(sessionId, SessionCurrentProjectionRecordV1Schema.parse({
                ...legacy, metadata: JSON.stringify(metadata), metadataLayoutVersion: 0,
                agentState: JSON.stringify({ controlledByUser: true }),
            }));
            // Opening keeps the genuine layout-0 full read and writes nothing;
            // the following explicit rename then owns its real migration CAS.
        } else metadataBoundary.replaceSession(sessionId, record);
        const { hasAuthoritativeSessionRouteData } = await import('./domains/session/hasAuthoritativeSessionRouteData');
        expect(await runtime.ensureSessionVisibleForMessageRoute(sessionId, {
            serverId: restored!.home.id, forceRefresh: true, hydrateMessages: false,
        })).toMatchObject({ kind: 'available' });
        const admitted = state.getState().sessions[sessionId];
        expect(hasAuthoritativeSessionRouteData(admitted, { hasSessionEncryption: false })).toBe(true);
        expect(admitted?.metadataLayoutVersion).toBe(layout);
        expect(metadataPatches).toEqual([]);

        await runtime.patchSessionMetadataWithRetry(sessionId, (metadata) => ({
            ...metadata, summary: { text: 'Renamed', updatedAt: 2 },
        }), { mutationIntent: 'rename_session' });

        const committed = state.getState().sessions[sessionId];
        expect(committed?.metadataVersion).toBeGreaterThan(admitted!.metadataVersion);
        expect(committed?.metadataLayoutVersion).toBe(1);
        if (layout === 0) {
            expect(committed?.agentStateVersion).toBeGreaterThan(admitted!.agentStateVersion);
            expect(committed?.agentState).toMatchObject({ controlledByUser: true });
        }
        expect(committed?.metadata?.summary?.text).toBe('Renamed');
        expect(hasAuthoritativeSessionRouteData(committed, { hasSessionEncryption: false })).toBe(true);
        const readsAfterCommit = sessionDetailReads;
        expect(await runtime.ensureSessionVisibleForMessageRoute(sessionId, {
            serverId: restored!.home.id, hydrateMessages: false,
        })).toMatchObject({ kind: 'available' });
        expect(sessionDetailReads).toBe(readsAfterCommit);
    });

    it('retains full route readiness after committing a shared-editor summary without owner or new state authority', async () => {
        const sessionId = 's_admitted_shared_summary';
        installSession(sessionId);
        const { ownerMetadata: _ownerMetadata, ...record } = createPlainSessionCurrentProjectionRecordFixture({
            id: sessionId, metadataVersion: 7, agentStateVersion: 4,
            metadata: { path: '/private/shared-source', host: 'owner-host', summary: { text: 'Before', updatedAt: 1 } },
        });
        metadataBoundary.replaceSession(sessionId, SessionCurrentProjectionRecordV1Schema.parse({
            ...record,
            share: { accessLevel: 'edit', canApprovePermissions: false },
            effectiveAccess: { v: 1, level: 'edit',
                sources: [{ kind: 'team', teamId: 'team-edit', requiredByTeamPolicy: false }],
                capabilities: projectLegacySessionAccessCapabilitiesV1({ level: 'edit' }) },
        }));
        const { hasAuthoritativeSessionRouteData } = await import('./domains/session/hasAuthoritativeSessionRouteData');
        expect(await runtime.ensureSessionVisibleForMessageRoute(sessionId, {
            serverId: restored!.home.id, forceRefresh: true, hydrateMessages: false,
        })).toMatchObject({ kind: 'available' });
        const admitted = state.getState().sessions[sessionId];
        expect(hasAuthoritativeSessionRouteData(admitted, { hasSessionEncryption: false })).toBe(true);

        await runtime.patchSessionMetadataWithRetry(sessionId, (metadata) => ({
            ...metadata, summary: { text: 'Shared rename', updatedAt: 2 },
        }), { mutationIntent: 'rename_session' });

        const committed = state.getState().sessions[sessionId];
        expect(metadataPatches).toEqual([expect.objectContaining({ mode: 'shared_editor' })]);
        expect(committed?.metadata?.summary?.text).toBe('Shared rename');
        expect(committed?.ownerMetadataView).toBeNull();
        expect(committed?.agentStateVersion).toBe(admitted!.agentStateVersion);
        expect(committed?.agentState).toBeNull();
        expect(hasAuthoritativeSessionRouteData(committed, { hasSessionEncryption: false })).toBe(true);
    });

    it('carries an Agent-staged permission on the next Send and preserves a newer picker choice', async () => {
        const sessionId = 's_account_permission_frozen';
        state.getState().applySessions([createSessionFixture({
            id: sessionId, serverId: restored!.home.id, active: true,
            metadata: { path: '/repo', host: 'test-host', version: '0.0.9', permissionMode: 'default', permissionModeUpdatedAt: 1 },
        })]);
        state.getState().applySettingsLocal({ sessionPermissionModeApplyTiming: 'next_prompt' });
        const { applyPermissionModeSelection } = await import('./domains/permissions/permissionModeApply');
        const { createDefaultActionExecutor } = await import('./ops/actions/defaultActionExecutor');
        const { createUiClientActionReverseHandler } = await import('./ops/actions/clientActionReverseDispatch');
        const { SESSION_PERMISSION_MODE_SET_ACTION_ID_V1 } = await import('@happier-dev/protocol/actions/actionIds');
        const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
        const { buildUiActionDispatchRequestV1 } = await import('@happier-dev/protocol/actions/clientDispatchV1');
        const { getSessionDraftSnapshot, readSessionNextPromptPermissionModeFromDraft,
            captureSessionDraftCurrentness, clearSessionDraftCurrentnessLocal } = await import('./ops/sessionDrafts/sessionDraftRepository');
        await (await import('./ops/sessionDrafts/sessionDraftPersistenceStorage')).prepareSessionDraftPersistenceStorage();
        const accountLifetime = (await import('./domains/scope/activeServerAccountScope')).captureActiveServerAccountScopeLifetime();
        if (!accountLifetime) throw new Error('Expected the restored Account lifetime');
        const scope = accountLifetime.scope;
        const address = { kind: 'session' as const, sessionId };
        const receive = createUiClientActionReverseHandler({ ...scope, isCurrent: accountLifetime.isCurrent });
        const agent = createActionExecutor({
            clientActionExecute: async request => (await receive(
                buildUiActionDispatchRequestV1(request), { signal: new AbortController().signal },
            )).execution,
        });
        const outboundBeforeStage = accountTransport.ack.mock.calls.length;
        await expect(agent.execute(SESSION_PERMISSION_MODE_SET_ACTION_ID_V1, {
            sessionId, permissionMode: 'read-only', applyTiming: 'next_prompt',
        }, {
            surface: 'agent', authority: 'account_automation', defaultSessionId: sessionId,
            actionCaller: { kind: 'session', sessionId, starterDepth: 0, turnDepth: 0 },
            callerPermissionMode: 'read-only',
            causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' },
            sessionInputSource: { sourceSessionId: sessionId, sourceTurnId: 'turn-1', via: 'action' },
        })).resolves.toMatchObject({ ok: true });
        expect(accountTransport.ack.mock.calls.slice(outboundBeforeStage).filter(([event]) => event === 'message')).toEqual([]);
        expect(metadataBoundary.writes).toEqual([]);

        const admittedDraft = captureSessionDraftCurrentness({ scope, address });
        const admittedMode = readSessionNextPromptPermissionModeFromDraft(getSessionDraftSnapshot(scope, address)?.document);
        expect(admittedMode).toBe('read-only');
        accountTransport.ack.mockImplementation(async (event: string) => {
            if (event === 'message') {
                await applyPermissionModeSelection({
                    sessionId, serverId: scope.serverId, mode: 'yolo', applyTiming: 'next_prompt',
                    executeAction: createDefaultActionExecutor().execute,
                });
                return { ok: true, id: 'admitted-message', seq: 1, localId: 'frozen-permission', didWrite: true };
            }
            throw new Error(`Unexpected socket event: ${event}`);
        });

        await expect(runtime.sendMessage(sessionId, 'hello', undefined, { permissionMode: admittedMode }, {
            localId: 'frozen-permission', serverId: restored!.home.id, accountLifetime,
            session: state.getState().sessions[sessionId],
        })).resolves.toMatchObject({ localId: 'frozen-permission', persistence: 'transcript_committed' });
        clearSessionDraftCurrentnessLocal({ scope, address, currentness: admittedDraft,
            fieldIds: ['extensions.happier.nextPromptPermissionModeV1'] });

        expect(accountTransport.ack).toHaveBeenCalledWith('message', expect.objectContaining({
            message: { t: 'plain', v: expect.objectContaining({ meta: expect.objectContaining({ permissionMode: 'read-only' }) }) },
        }));
        expect(metadataBoundary.writes).toEqual([]);
        expect(readSessionNextPromptPermissionModeFromDraft(getSessionDraftSnapshot(scope, address)?.document)).toBe('yolo');
        expect(state.getState().sessions[sessionId].permissionMode).toBe('default');
        const { readSessionOwnerMetadataView } = await import('./domains/session/readSessionOwnerMetadataView');
        expect(readSessionOwnerMetadataView(state.getState().sessions[sessionId])?.permissionMode).toBe('default');
    });

    it('removes the direct-send local pending row when the server rejects the message', async () => {
        const sessionId = 's_pending_rejected';
        installSession(sessionId);
        accountTransport.ack.mockResolvedValue({ ok: false, error: 'rejected' });

        await expect(runtime.sendMessage(sessionId, 'hello', undefined, {}, { localId: 'p-reject' }))
            .rejects.toThrow('rejected');

        expect(accountTransport.ack).toHaveBeenCalledWith('message', expect.objectContaining({
            localId: 'p-reject', messageRole: 'user',
            message: { t: 'plain', v: expect.objectContaining({ content: { type: 'text', text: 'hello' } }) },
        }));
        expect(state.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
        expect(state.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
    });

    it('removes only the retried local pending row when retry discovers terminal auth', async () => {
        const sessionId = 's_pending_retry_auth';
        installSession(sessionId);
        retainUnrelatedPending(sessionId);
        accountTransport.ack.mockResolvedValue(null);
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });

        await expect(runtime.sendMessage(sessionId, 'retry me', undefined, {}, { localId: 'p-retry-auth' }))
            .resolves.toEqual({ localId: 'p-retry-auth', persistence: 'pending' });
        state.getState().markSessionOptimisticThinking(sessionId);
        accountTransport.authDenied = true;
        const { getEndpointSupervisorForServer } = await import('@/sync/runtime/connectivity/endpointSupervisorPool');
        const supervisor = getEndpointSupervisorForServer({
            serverId: restored!.home.id, serverUrl: 'https://optimistic-account.example.test',
        });
        expect(supervisor).not.toBeNull();
        // The reachability owner coalesces invalidations for 250 ms. Advance
        // beyond the send's probe before requesting the new auth observation.
        await vi.advanceTimersByTimeAsync(250);
        supervisor!.invalidate();
        await vi.waitFor(() => expect(supervisor!.getState().phase).toBe('auth_failed'));
        await vi.advanceTimersByTimeAsync(1_000);
        await flushPendingOutboxRetryMicrotasks();

        expect(accountTransport.ack).toHaveBeenCalledTimes(1);
        expect(authProbeStatuses).toContain(401);
        expect(state.getState().sessionPending[sessionId]?.messages.map((message) => message.id)).toEqual(['p-persisted']);
        expect(state.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
        expect(state.getState().syncError).toMatchObject({ kind: 'auth', retryable: false });
        expect((runtime as unknown as { pendingMessageCommitRetryTimers: Map<string, unknown> })
            .pendingMessageCommitRetryTimers.has(`${sessionId}:p-retry-auth`)).toBe(false);
    });

    it('forces endpoint auth convergence before retrying a pending local row again', async () => {
        const sessionId = 's_pending_retry_auth_probe';
        installSession(sessionId);
        retainUnrelatedPending(sessionId);
        let retryIssued!: () => void;
        const retryIssuedGate = new Promise<void>((resolve) => { retryIssued = resolve; });
        accountTransport.ack.mockResolvedValueOnce(null)
            .mockImplementationOnce(async () => {
                // The token expires at the retry transport failure, after its ready preflight.
                accountTransport.authDenied = true;
                retryIssued();
                throw createSocketIoAckTimeoutError();
            });

        await expect(runtime.sendMessage(sessionId, 'retry me', undefined, {}, { localId: 'p-retry-auth-probe' }))
            .resolves.toEqual({ localId: 'p-retry-auth-probe', persistence: 'pending' });
        state.getState().markSessionOptimisticThinking(sessionId);
        const pendingSettled = new Promise<void>((resolve) => {
            disposePendingSettlement = state.subscribe(snapshot => {
                if (!snapshot.sessionPending[sessionId]?.messages.some(message => message.id === 'p-retry-auth-probe')) resolve();
            });
        });
        // Observe the real Socket retry, auth-settle and endpoint-probe lifecycles.
        await retryIssuedGate;
        // The bounded probe may settle after its first retry; the existing
        // scheduler then observes terminal auth at the next preflight.
        await pendingSettled;

        expect(accountTransport.ack).toHaveBeenCalledTimes(2);
        expect(accountTransport.ack.mock.calls[1]?.[1]).toEqual(expect.objectContaining({
            localId: 'p-retry-auth-probe', sentFrom: 'retry', messageRole: 'user',
        }));
        await vi.waitFor(() => expect(authProbeStatuses).toContain(401));
        expect(state.getState().sessionPending[sessionId]?.messages.map((message) => message.id)).toEqual(['p-persisted']);
        expect(state.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
        expect(state.getState().syncError).toMatchObject({ kind: 'auth', retryable: false });
        expect((runtime as unknown as { pendingMessageCommitRetryTimers: Map<string, unknown> })
            .pendingMessageCommitRetryTimers.has(`${sessionId}:p-retry-auth-probe`)).toBe(false);
    });
});
