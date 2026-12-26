import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { installSessionOpsNetworkBoundary } from '@/dev/testkit/harness/sessionOpsNetworkBoundary';
import { installLocalStorageMock, installWebLockManagerMock } from '@/auth/storage/tokenStorage.web.testHelpers';
import { createPlainSessionByIdResponseFixture, createPlainSessionCurrentProjectionRecordFixture, createSessionAccessFixture, createSessionFixture, createSessionListRenderableSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createEmptyAccountBootstrapHttpResponse } from '@/dev/testkit/fixtures/accountBootstrapHttpBoundary';
import { createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { profileDefaults } from '@/sync/domains/profiles/profile';
import { SessionReadStateSetResultV1Schema } from '@happier-dev/protocol/sessions/readState/actions';

import type { SessionReadCursorUpdateAck } from '@/sync/api/session/emitSessionReadCursorUpdateWithServerScope';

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
vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock(
        {
                                            Platform: {
                                                OS: 'web',
                                            },
                                            AppState: {
                                                addEventListener: appStateAddListener,
                                            },
                                        }
    );
});

const requestMock = vi.hoisted(() => vi.fn());

const emitWithAckMock = vi.hoisted(() => vi.fn<(event: string, payload: unknown) => void>());
// ACK fixture at Socket.IO only; the scoped read-cursor emitter remains real.
const emitReadCursorWithServerScopeMock = vi.hoisted(() => vi.fn(
    async (..._args: Parameters<typeof import('@/sync/api/session/emitSessionReadCursorUpdateWithServerScope').emitSessionReadCursorUpdateWithServerScope>): Promise<SessionReadCursorUpdateAck> => ({ result: 'success' }),
));

import type { Session } from './domains/state/storageTypes';
// Install the canonical network boundary before the store's Sync dependency graph
// captures Socket.IO. A late transport mock cannot replace an already loaded SDK.
let storage: typeof import('./domains/state/storage')['storage'];
let readSessionOwnerMetadataView: typeof import('./domains/session/readSessionOwnerMetadataView')['readSessionOwnerMetadataView'];
let getActiveServerSnapshot: typeof import('./domains/server/serverRuntime')['getActiveServerSnapshot'];

// Prepare the real graph during collection, outside test setup deadlines.
const collectionBoundary = await installSessionOpsNetworkBoundary();
try {
    await loadSyncSingletonForTests();
} finally {
    await collectionBoundary.dispose();
}

const activeAddress = (sessionId: string) => ({
    serverId: getActiveServerSnapshot().serverId,
    sessionId,
});

function createPlainSession(params: { sessionId: string }): Session {
    const now = Date.now();
    return createSessionFixture({
        id: params.sessionId,
        serverId: getActiveServerSnapshot().serverId,
        seq: 3,
        encryptionMode: 'plain',
        createdAt: now,
        updatedAt: now,
        active: true,
        activeAt: now,
        metadata: {
            path: '',
            host: '',
            readStateV1: { v: 1, sessionSeq: 0, pendingActivityAt: 0, updatedAt: 0 },
        },
        metadataVersion: 1,
        agentState: null,
        agentStateVersion: 1,
        thinking: false,
        thinkingAt: 0,
        presence: 'online',
        optimisticThinkingAt: null,
    });
}

function createExternalSessionWithObservedAttention(params: { sessionId: string }): Session {
    const now = Date.now();
    return createSessionFixture({
        id: params.sessionId,
        serverId: getActiveServerSnapshot().serverId,
        seq: 0,
        encryptionMode: 'plain',
        createdAt: now,
        updatedAt: now,
        active: true,
        activeAt: now,
        metadata: {
            path: '',
            host: '',
            externalSessionV1: {
                v: 1,
                agentId: 'codex',
                machineId: 'machine-1',
                remoteSessionId: 'vendor-session-1',
                source: { kind: 'codexHome', home: 'user' },
                followPolicyV1: { v: 1, policy: 'background_follow' },
            },
            externalSessionAttentionV1: {
                v: 1,
                observedProgressToken: '2:direct-msg-2',
                observedAtMs: 2,
            },
        },
        metadataVersion: 1,
        agentState: null,
        agentStateVersion: 1,
        thinking: false,
        thinkingAt: 0,
        presence: 'online',
        optimisticThinkingAt: null,
    });
}

describe('sync.markSessionViewed (authoritative read cursor)', () => {
    let boundary: Awaited<ReturnType<typeof installSessionOpsNetworkBoundary>>;
    let localStorage: ReturnType<typeof installLocalStorageMock>;
    let webLocks: ReturnType<typeof installWebLockManagerMock>;
    let home: Awaited<ReturnType<Awaited<ReturnType<typeof installSessionOpsNetworkBoundary>>['addHome']>>;
    let accountId: string;
    beforeEach(async () => {
        kvStore.clear();
        appStateAddListener.mockClear();
        emitWithAckMock.mockClear();
        emitReadCursorWithServerScopeMock.mockClear();
        requestMock.mockReset();
        emitReadCursorWithServerScopeMock.mockReset().mockResolvedValue({ result: 'success' });
        localStorage = installLocalStorageMock();
        webLocks = installWebLockManagerMock();
        boundary = await installSessionOpsNetworkBoundary();
        ({ storage } = await import('./domains/state/storage'));
        ({ readSessionOwnerMetadataView } = await import('./domains/session/readSessionOwnerMetadataView'));
        ({ getActiveServerSnapshot } = await import('./domains/server/serverRuntime'));
        storage.setState(storage.getInitialState(), true);
        home = await boundary.addHome('https://read-cursor.example.test', 'account-a');
        accountId = home.accountId;
        boundary.setSocketAckResponder(async ({ serverUrl, event, payload }) => {
            emitWithAckMock(event, payload);
            if (event !== 'update-read-cursor') return null;
            const parsed = payload as { sid: string; lastViewedSessionSeq: number };
            const { resolveUniqueServerProfileByUrl } = await import('./domains/server/serverProfiles');
            const profile = resolveUniqueServerProfileByUrl(serverUrl);
            if (!profile) throw new Error(`Unregistered read cursor Home: ${serverUrl}`);
            return emitReadCursorWithServerScopeMock({ serverId: profile.id, sessionId: parsed.sid }, parsed.lastViewedSessionSeq);
        });
        boundary.setHttpResponder(createSessionReadBatchFetchBoundary(async (input, init) => {
            const path = new URL(String(input)).pathname;
            if (path === '/v1/auth/ping') return Response.json({});
            if (path === '/v1/account/encryption/currentness') return Response.json({ mode: 'plain', version: 0,
                signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 0 });
            const response = await requestMock(path, init);
            if (response) return response;
            if (path === '/v1/account/profile') return Response.json({ ...profileDefaults, id: accountId });
            if (path === '/v2/account/settings') return Response.json({ content: { t: 'plain', v: {} }, version: 1 });
            if (path === '/v1/features' || path === '/v1/features/authenticated') return Response.json(createRootLayoutFeaturesResponse());
            return createEmptyAccountBootstrapHttpResponse(path, init);
        }));
        await loadSyncSingletonForTests();
        const { setActiveServerId } = await import('./domains/server/serverProfiles');
        await setActiveServerId(home.id, { scope: 'device' });
        const { restoreConnectionToActiveServer } = await import('./runtime/orchestration/connectionManager');
        await restoreConnectionToActiveServer({ token: home.token });
        await vi.waitFor(() => expect(storage.getState().isDataReady).toBe(true));
        const { sync } = await import('./sync');
        await sync.refreshSessions();

        emitWithAckMock.mockClear();
        emitReadCursorWithServerScopeMock.mockClear();
        requestMock.mockClear();
    });

    afterEach(async () => {
        const { disconnectActiveServerConnection } = await import('./runtime/orchestration/connectionManager');
        await disconnectActiveServerConnection();
        await boundary.dispose();
        webLocks.restore();
        localStorage.restore();
        vi.restoreAllMocks();
    });

    it('does not write a read cursor or metadata when browsing an untracked viewer', async () => {
        const sessionId = 'untracked';
        const session = { ...createPlainSession({ sessionId }), access: createSessionAccessFixture('view'), viewer: {
            latestFailureSeq: null,
            readState: { state: 'not_started' as const },
            relevance: { relevant: false, reasons: [] },
            attention: { needsAttention: false, reasons: [], primary: null, presentation: 'full' as const },
            follow: { follows: false, notificationLevel: null },
                notification: { level: 'none' as const, source: 'none' as const },
        } };
        storage.getState().applySessions([session]);
        const { sync } = await import('./sync');
        await sync.markSessionViewed(activeAddress(sessionId));
        expect(emitReadCursorWithServerScopeMock).not.toHaveBeenCalled();
        expect(emitWithAckMock).not.toHaveBeenCalled();
        expect(storage.getState().sessions[sessionId]?.lastViewedSessionSeq).toBeUndefined();
    });

    it('acknowledges read cursor advances on the active Home over its live socket, without re-reading the held credential or opening a socket', async () => {
        // The desktop app read the stored credential (secure-storage IPC) and dialed a new socket on every
        // turn the viewed Session advanced (P03-DESKTOP-MEMORY-3: 6 reads in a 40 s stream, no HTTP).
        const sessionId = 'active-home-advances';
        storage.getState().applySessions([createPlainSession({ sessionId })]);
        const { sync } = await import('./sync');
        const reads = boundary.credentialRequests.length;
        const sockets = boundary.socketBoundaries.length;
        for (const seq of [4, 5, 6]) {
            storage.getState().applySessions([{ ...storage.getState().sessions[sessionId]!, seq }]);
            await sync.markSessionViewed(activeAddress(sessionId), { sessionSeq: seq });
        }
        expect(emitWithAckMock.mock.calls.filter(([event]) => event === 'update-read-cursor').map(([, payload]) => payload))
            .toEqual([4, 5, 6].map(lastViewedSessionSeq => ({ sid: sessionId, lastViewedSessionSeq })));
        expect(boundary.credentialRequests.length - reads).toBe(0);
        expect(boundary.socketBoundaries.length - sockets).toBe(0);
    });

    it('does not maintain a second read frontier in owner metadata', async () => {
        const sessionId = 'metadata-contraction';
        storage.getState().applySessions([createPlainSession({ sessionId })]);
        const { sync } = await import('./sync');
        await expect(sync.markSessionViewed(activeAddress(sessionId))).resolves.toBeUndefined();
        expect(emitWithAckMock.mock.calls.filter(([event]) => event === 'update-metadata')).toEqual([]);
    });

    it('uses the acknowledged viewer projection to clear personal attention', async () => {
        const sessionId = 'viewer-ack';
        const viewer = {
            latestFailureSeq: null,
            readState: { state: 'tracking' as const, lastViewedSessionSeq: 0, unreadSince: 1 },
            relevance: { relevant: true, reasons: ['owned_by_me' as const] },
            attention: { needsAttention: true, reasons: ['unread' as const], primary: 'unread' as const, presentation: 'full' as const },
            follow: { follows: false as const, notificationLevel: null },
            notification: { level: 'important' as const, source: 'owner' as const },
        };
        const acknowledgedViewer = {
            ...viewer,
            readState: { state: 'tracking' as const, lastViewedSessionSeq: 3, unreadSince: null },
            attention: { needsAttention: false, reasons: [], primary: null, presentation: 'full' as const },
        };
        storage.getState().applySessions([{ ...createPlainSession({ sessionId }), viewer }]);
        emitReadCursorWithServerScopeMock.mockResolvedValueOnce({ result: 'success', lastViewedSessionSeq: 3, viewer: acknowledgedViewer });
        const { sync } = await import('./sync');
        await sync.markSessionViewed(activeAddress(sessionId));
        expect(storage.getState().sessions[sessionId]?.viewer).toEqual(acknowledgedViewer);
    });

    it.each(['automatic', 'manual'] as const)('keeps a %s read acknowledgement when an older in-flight list snapshot completes', async (readKind) => {
        const { sync } = await import('./sync');
        const sessionId = 'viewer-snapshot-race';
        const viewer = {
            latestFailureSeq: null,
            readState: { state: 'tracking' as const, lastViewedSessionSeq: 0, unreadSince: 1 },
            relevance: { relevant: true, reasons: ['owned_by_me' as const] },
            attention: { needsAttention: true, reasons: ['unread' as const], primary: 'unread' as const, presentation: 'full' as const },
            follow: { follows: false as const, notificationLevel: null },
            notification: { level: 'important' as const, source: 'owner' as const },
        };
        const acknowledgedViewer = {
            ...viewer,
            readState: { state: 'tracking' as const, lastViewedSessionSeq: 3, unreadSince: null },
            attention: { needsAttention: false, reasons: [], primary: null, presentation: 'full' as const },
        };
        const session = { ...createPlainSession({ sessionId }), viewer, lastViewedSessionSeq: 0 };
        storage.getState().applySessions([session]);
        let resolveSnapshot!: (response: Response) => void;
        const delayedSnapshot = new Promise<Response>((resolve) => { resolveSnapshot = resolve; });
        const listing = (current: typeof viewer | typeof acknowledgedViewer) => JSON.stringify({
            sessions: [{ ...createPlainSessionCurrentProjectionRecordFixture({
                id: session.id, seq: session.seq, createdAt: session.createdAt,
                updatedAt: session.updatedAt, active: true, activeAt: session.activeAt,
                metadata: session.metadata, metadataVersion: session.metadataVersion,
                agentStateVersion: session.agentStateVersion,
            }),
                viewer: current, lastViewedSessionSeq: current.readState.lastViewedSessionSeq,
            }], nextCursor: null, hasNext: false, attentionNextCursor: null, attentionHasNext: false,
        });
        // The acknowledgement retires the older read and reads the list again; the Home then answers with it.
        let currentViewer: typeof viewer | typeof acknowledgedViewer = viewer;
        requestMock.mockImplementation(async (path: string) => {
            if (path.endsWith('/read-state')) return Response.json({ success: true,
                ...SessionReadStateSetResultV1Schema.parse({ state: 'read', lastViewedSessionSeq: 3,
                    didChange: true, viewer: acknowledgedViewer }),
            });
            if (path.startsWith('/v2/sessions')) return currentViewer !== viewer
                ? new Response(listing(currentViewer), { status: 200 })
                : delayedSnapshot.then((response) => response.clone());
            return new Response('{}', { status: 404 });
        });
        const refresh = sync.refreshSessions({ awaitSessionListHydration: true });
        try {
            await vi.waitFor(() => expect(requestMock.mock.calls.some(([path]) => String(path).startsWith('/v2/sessions'))).toBe(true));
            currentViewer = acknowledgedViewer;
            if (readKind === 'automatic') {
                emitReadCursorWithServerScopeMock.mockResolvedValueOnce({ result: 'success', lastViewedSessionSeq: 3, viewer: acknowledgedViewer });
                await sync.markSessionViewed(activeAddress(sessionId));
            } else {
                const { sessionSetManualReadStateWithServerScope } = await import('./ops/sessionReadState');
                await expect(sessionSetManualReadStateWithServerScope(sessionId, 'read')).resolves.toMatchObject({ success: true });
            }
            expect(storage.getState().sessions[sessionId]?.viewer).toEqual(acknowledgedViewer);
            if (readKind === 'automatic') {
                const sessionsQueue = Reflect.get(sync, 'sessionsSync') as { awaitQueue(): Promise<unknown> };
                await sessionsQueue.awaitQueue();
                const listReads = () => requestMock.mock.calls.map(([path]) => String(path))
                    .filter(path => path === '/v2/sessions/active' || path === '/v2/sessions');
                const afterReplacement = listReads();
                expect(afterReplacement).toContain('/v2/sessions');
                // Only the already-retired request is still in flight when the next message is viewed.
                currentViewer = { ...acknowledgedViewer, readState: { ...acknowledgedViewer.readState, lastViewedSessionSeq: 4 } };
                emitReadCursorWithServerScopeMock.mockResolvedValueOnce({ result: 'success', lastViewedSessionSeq: 4, viewer: currentViewer });
                await sync.markSessionViewed(activeAddress(sessionId), { sessionSeq: 4 });
                await sessionsQueue.awaitQueue();
                expect(listReads()).toEqual(afterReplacement);
            }
            resolveSnapshot(new Response(listing(viewer), { status: 200 }));
            await refresh;
            expect(Object.values(storage.getState().sessionListRowsByServerId).map((rows) => rows[sessionId]).find(Boolean)?.viewer).toEqual(currentViewer);
            expect(storage.getState().sessions[sessionId]?.viewer).toEqual(currentViewer);
        } finally {
            resolveSnapshot(new Response('{}', { status: 404 }));
            await refresh.catch(() => undefined);
        }
    });

    it('acknowledges read cursor advances on a streaming Session without re-reading the Session list', async () => {
        const { sync } = await import('./sync');
        const sessionId = 'viewer-streaming';
        const viewerAt = (lastViewedSessionSeq: number) => ({
            latestFailureSeq: null,
            readState: { state: 'tracking' as const, lastViewedSessionSeq, unreadSince: null },
            relevance: { relevant: true, reasons: ['owned_by_me' as const] },
            attention: { needsAttention: false, reasons: [], primary: null, presentation: 'full' as const },
            follow: { follows: false as const, notificationLevel: null },
            notification: { level: 'important' as const, source: 'owner' as const },
        });
        storage.getState().applySessions([{ ...createPlainSession({ sessionId }), viewer: viewerAt(3), lastViewedSessionSeq: 3 }]);
        await sync.refreshSessions();
        requestMock.mockClear();
        // Settles whatever full Session list refresh an acknowledgement scheduled, without starting one.
        const sessionsQueue = Reflect.get(sync, 'sessionsSync') as { awaitQueue(): Promise<unknown> };
        // A viewer reading a streaming Session acknowledges each newly committed message.
        for (let seq = 4; seq <= 9; seq += 1) {
            emitReadCursorWithServerScopeMock.mockResolvedValueOnce({ result: 'success', lastViewedSessionSeq: seq, viewer: viewerAt(seq) });
            await sync.markSessionViewed(activeAddress(sessionId), { sessionSeq: seq });
            await sessionsQueue.awaitQueue();
        }
        expect(storage.getState().sessions[sessionId]?.viewer).toEqual(viewerAt(9));
        expect(storage.getState().sessions[sessionId]?.lastViewedSessionSeq).toBe(9);
        const listReads = requestMock.mock.calls.map(([path]) => String(path))
            .filter((path) => path === '/v2/sessions' || path === '/v2/sessions/query' || path === '/v2/session-organization');
        expect(listReads).toEqual([]);
    });

    it('does not apply an old Account acknowledgement to a replacement Account session', async () => {
        const sessionId = 'account-switch';
        storage.getState().applySessions([createPlainSession({ sessionId })]);
        const { sync } = await import('./sync');
        let replacement: Promise<void> | undefined;
        emitReadCursorWithServerScopeMock.mockImplementationOnce(async () => {
            replacement = (async () => {
                accountId = 'account-b';
                await boundary.setAccount(home.serverUrl, 'account-b');
                await sync.refreshSessions();
                storage.getState().applySessions([{ ...createPlainSession({ sessionId }), lastViewedSessionSeq: 1 }]);
            })();
            await replacement;
            return { result: 'success', lastViewedSessionSeq: 3 };
        });
        await sync.markSessionViewed(activeAddress(sessionId));
        // Credential withdrawal cancels the client ACK wait immediately. The
        // external responder's Account replacement still owns its async work.
        expect(replacement).toBeDefined();
        await replacement;
        expect(storage.getState().sessions[sessionId]?.lastViewedSessionSeq).toBe(1);
    });

    it('publishes the authoritative read cursor over the dedicated socket event', async () => {
        const sessionId = 's_read_hint_1';
        storage.getState().applySessions([createPlainSession({ sessionId })]);

        const { sync } = await import('./sync');

        await sync.markSessionViewed(activeAddress(sessionId));

        expect(emitReadCursorWithServerScopeMock).toHaveBeenCalledWith(
            activeAddress(sessionId),
            3,
        );
    });

    it('updates only the captured Home row when two Homes cache the same Session ID', async () => {
        const sessionId = 'same-session';
        const homeB = await boundary.addHome('https://read-cursor-b.example.test', 'account-a');
        const activeSession = { ...createPlainSession({ sessionId }), lastViewedSessionSeq: 1 };
        const homeBSession = createSessionListRenderableSessionFixture({
            ...createPlainSession({ sessionId }), lastViewedSessionSeq: 0,
        });
        storage.getState().applySessions([activeSession]);
        storage.getState().applyServerScopedSessionListRows(homeB.id, [homeBSession], {
            source: 'rowOnly',
            mode: 'replace',
        });
        const { sync } = await import('./sync');

        await sync.markSessionViewed({ serverId: homeB.id, sessionId }, { sessionSeq: 2 });

        expect(emitReadCursorWithServerScopeMock).toHaveBeenCalledWith(
            { serverId: homeB.id, sessionId },
            2,
        );
        expect(storage.getState().sessions[sessionId]?.lastViewedSessionSeq).toBe(1);
        expect(storage.getState().sessionListRowsByServerId[homeB.id]?.[sessionId]?.lastViewedSessionSeq).toBe(2);
    });

    it('marks the session locally viewed even when the cursor publish fails', async () => {
        const sessionId = 's_read_hint_local_failure';
        storage.getState().applySessions([createPlainSession({ sessionId })]);
        emitReadCursorWithServerScopeMock.mockRejectedValueOnce(new Error('socket offline'));

        const { sync } = await import('./sync');

        await expect(sync.markSessionViewed(activeAddress(sessionId))).resolves.toBeUndefined();

        expect(storage.getState().sessions[sessionId]?.lastViewedSessionSeq).toBe(3);
    });

    it('marks the latest observed direct-session progress as viewed without persisting transcript bodies', async () => {
        const sessionId = 's_direct_attention_1';
        storage.getState().applySessions([createExternalSessionWithObservedAttention({ sessionId })]);
        const { sync } = await import('./sync');

        requestMock.mockImplementation(async (path: string, init?: RequestInit) => {
            if (init?.method === 'PATCH') return new Response(JSON.stringify({ success: true, metadataLayoutVersion: 1, sharedMetadata: { version: 2 }, agentState: { version: 2 } }));
            if (path === '/v1/account/encryption/currentness') {
                return new Response(JSON.stringify({ mode: 'plain', version: 0, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 0 }));
            }
            const session = createExternalSessionWithObservedAttention({ sessionId });
            return Response.json(createPlainSessionByIdResponseFixture(session));
        });
        await sync.markSessionViewed(activeAddress(sessionId));

        const updateMetadataCall = requestMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
        expect(updateMetadataCall).toBeDefined();
        const encodedMetadata = String(updateMetadataCall?.[1]?.body ?? '');
        expect(encodedMetadata).toContain('externalSessionAttentionV1');
        expect(encodedMetadata).toContain('observedProgressToken');
        expect(encodedMetadata).toContain('viewedProgressToken');
        const ownerMetadata = readSessionOwnerMetadataView(storage.getState().sessions[sessionId]);

        expect(ownerMetadata?.externalSessionV1).toEqual(expect.objectContaining({
            followPolicyV1: { v: 1, policy: 'background_follow' },
        }));
        expect(ownerMetadata?.externalSessionAttentionV1).toEqual({
            v: 1,
            observedProgressToken: '2:direct-msg-2',
            viewedProgressToken: '2:direct-msg-2',
            observedAtMs: 2,
            viewedAtMs: 2,
        });
    });
});
