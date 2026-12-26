import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';

beforeAll(loadSyncSingletonForTests);

import { Encryption } from '@/sync/encryption/encryption';
import { storage } from '@/sync/domains/state/storage';
import {
    loadPendingOutboxForSession,
    savePendingOutboxMessage,
} from '@/sync/domains/state/pendingOutboxPersistence';
import { getPersistenceStorage } from '@/sync/domains/state/persistenceStorage';
import { scopedSessionLocalStateKey } from '@/sync/domains/state/sessionLocalStateKeys';
import { setActiveServerId, upsertServerProfile } from '@/sync/domains/server/serverProfiles';
import { getPendingMessageVisualState } from '@/components/sessions/pending/pendingMessageVisualState';
import { SessionStoredMessageContentSchema } from '@happier-dev/protocol/sessions/messages/sessionStoredMessageContent';
import { getActiveServerAccountScope } from '@/sync/domains/scope/activeServerAccountScope';
import { switchConnectionToActiveServer } from '@/sync/runtime/orchestration/connectionManager';
import { settingsParse } from '@/sync/domains/settings/settings';
import { saveAccountSettings } from '@/sync/domains/state/accountSettingsPersistence';
import { createDeferred, createSessionListRenderableSessionFixture } from '@/dev/testkit';
import type { SessionEncryption } from '@/sync/encryption/sessionEncryption';

import {
    deletePendingMessageV2,
    discardPendingMessageV2,
    dismissPendingDeliveryV2,
    enqueuePendingMessageV2,
    fetchAndApplyPendingMessagesV2,
    replayPersistedPendingOutboxForSession,
    restoreDiscardedPendingMessageV2,
    sendPendingDeliveryAsNewV2,
    retryPendingOutboxOperationV2,
} from './pendingQueueV2';
import { activatePendingQueueScope, buildSession, createPendingQueueEncryption, currentPendingEnqueueAck, getSessionEncryptionOrThrow, resetPendingQueueState } from './pendingQueueV2.testHelpers';

it.each([false, true])('settles send-as-new before awaiting the captured scoped reader and fences retirement during that read (%s)', async retire => {
    const outboxScope = { serverId: 'recovery-server', accountId: 'recovery-account' };
    const sessionId = 'async-reader-recovery';
    await resetPendingQueueState(outboxScope);
    storage.getState().applySessions([buildSession({ sessionId, overrides: { encryptionMode: 'e2ee' } })]);
    const encryption = await createPendingQueueEncryption({ sessionId });
    const sessionEncryption = getSessionEncryptionOrThrow({ encryption, sessionId });
    const content = { t: 'encrypted', c: await sessionEncryption.encryptRawRecord({ role: 'user',
        content: { type: 'text', text: 'server-owned replacement' }, meta: {} }) };
    const reader = createDeferred<SessionEncryption>();
    const reading = createDeferred<void>();
    const events: string[] = [];
    let current = true;
    const result = sendPendingDeliveryAsNewV2({ sessionId, pendingId: 'original', outboxScope,
        encryption: { getSessionEncryption: () => { events.push('reader'); reading.resolve(undefined); return reader.promise; } },
        isOutboxScopeCurrent: () => current,
        request: async (_path, init) => {
            events.push(init?.method ?? 'GET');
            return init?.method === 'POST' ? Response.json({ ok: true, newLocalId: 'replacement' }) : Response.json({ pending: [{
                localId: 'replacement', content, status: 'queued', position: 0, createdAt: 1, updatedAt: 1,
            }] });
        },
    });
    await reading.promise;
    expect(events).toEqual(['POST', 'reader']);
    if (retire) current = false;
    reader.resolve(sessionEncryption);
    expect(await result).toBe('replacement');
    expect(events).toEqual(retire ? ['POST', 'reader'] : ['POST', 'reader', 'GET']);
    const messages = storage.getState().sessionPending[sessionId]?.messages ?? [];
    if (retire) expect(messages).toEqual([]);
    else expect(messages).toMatchObject([{ localId: 'replacement', text: 'server-owned replacement' }]);
});

it('recovers a plain Session without asking an Account reader for Session keys', async () => {
    const outboxScope = { serverId: 'recovery-server', accountId: 'recovery-account' };
    const sessionId = 'plain-reader-recovery';
    await resetPendingQueueState(outboxScope);
    storage.getState().applySessions([buildSession({ sessionId, overrides: { encryptionMode: 'plain' } })]);
    const getSessionEncryption = vi.fn(() => { throw new Error('Plain Sessions have no Session reader'); });
    const events: string[] = [];
    expect(await sendPendingDeliveryAsNewV2({ sessionId, pendingId: 'original', outboxScope,
        encryption: { getSessionEncryption }, isOutboxScopeCurrent: () => true,
        request: async (_path, init) => {
            events.push(init?.method ?? 'GET');
            return init?.method === 'POST' ? Response.json({ ok: true, newLocalId: 'replacement' }) : response('replacement', 'queued');
        },
    })).toBe('replacement');
    expect(getSessionEncryption).not.toHaveBeenCalled();
    expect(events).toEqual(['POST', 'GET']);
});

it.each(['plain', 'e2ee'] as const)('reads the %s background Session mode from its Home when the focused Home reuses the Session id', async encryptionMode => {
    const sessionId = 'same-id-different-mode';
    const focusedScope = { serverId: 'focused-server', accountId: 'focused-account' };
    const outboxScope = { serverId: 'background-server', accountId: 'background-account' };
    await resetPendingQueueState(focusedScope);
    storage.getState().applySessions([buildSession({ sessionId, overrides: {
        encryptionMode: encryptionMode === 'plain' ? 'e2ee' : 'plain', serverId: focusedScope.serverId,
    } })]);
    storage.getState().applyServerScopedSessionListRows(outboxScope.serverId, [createSessionListRenderableSessionFixture({
        id: sessionId, encryptionMode,
    })], { source: 'ordinary', mode: 'replace' });
    const encryption = await createPendingQueueEncryption({ sessionId });
    const reader = getSessionEncryptionOrThrow({ encryption, sessionId });
    const getSessionEncryption = vi.fn(async () => reader);
    const content = encryptionMode === 'plain'
        ? { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'background replacement' }, meta: {} } }
        : { t: 'encrypted', c: await reader.encryptRawRecord({ role: 'user', content: { type: 'text', text: 'background replacement' }, meta: {} }) };
    expect(await sendPendingDeliveryAsNewV2({ sessionId, pendingId: 'original', outboxScope,
        encryption: { getSessionEncryption }, isOutboxScopeCurrent: () => true,
        request: async (_path, init) => init?.method === 'POST' ? Response.json({ ok: true, newLocalId: 'replacement' }) : Response.json({ pending: [{
            localId: 'replacement', content, status: 'queued', position: 0, createdAt: 1, updatedAt: 1,
        }] }),
    })).toBe('replacement');
    expect(getSessionEncryption).toHaveBeenCalledTimes(encryptionMode === 'plain' ? 0 : 1);
    expect(storage.getState().sessionPending[sessionId]?.messages).toMatchObject([{ localId: 'replacement', text: 'background replacement' }]);
});

it.each(['dismiss', 'send-as-new'] as const)('keeps explicit %s recovery at its execution run when the local projection is absent', async action => {
    const outboxScope = { serverId: 'target-server', accountId: 'target-account' };
    const sessionId = 'target-recovery';
    await resetPendingQueueState(outboxScope);
    storage.getState().applySessions([buildSession({ sessionId, overrides: { encryptionMode: 'plain' } })]);
    const paths: string[] = [];
    const input = { sessionId, pendingId: 'missing-local-projection', targetExecutionRunId: 'run/one', encryption: null, outboxScope,
        isOutboxScopeCurrent: () => true,
        request: async (path: string, init?: RequestInit) => {
            paths.push(path);
            return init?.method === 'POST' ? Response.json({ ok: true, newLocalId: 'replacement' }) : Response.json({ pending: [] });
        } };
    if (action === 'dismiss') await dismissPendingDeliveryV2(input);
    else expect(await sendPendingDeliveryAsNewV2(input)).toBe('replacement');
    expect(paths).toEqual([
        `/v2/sessions/${sessionId}/execution-runs/run%2Fone/pending/missing-local-projection/delivery/${action}`,
        `/v2/sessions/${sessionId}/execution-runs/run%2Fone/pending?includeDiscarded=1`,
    ]);
});

it.each(['dismiss', 'send-as-new'] as const)('refuses %s recovery if the known projection belongs to a different recipient', async action => {
    const outboxScope = { serverId: 'target-server', accountId: 'target-account' };
    const sessionId = 'target-recovery';
    await resetPendingQueueState(outboxScope);
    storage.getState().upsertPendingMessage(sessionId, { id: 'known-main', localId: 'known-main', source: 'server_pending',
        createdAt: 1, updatedAt: 1, text: 'main input', rawRecord: null, pendingOutboxScope: outboxScope });
    const request = vi.fn(async () => Response.json({ ok: true, newLocalId: 'replacement', pending: [] }));
    const input = { sessionId, pendingId: 'known-main', targetExecutionRunId: 'other-run', encryption: null, outboxScope, request };
    await expect(action === 'dismiss' ? dismissPendingDeliveryV2(input) : sendPendingDeliveryAsNewV2(input)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
});
it('refreshes only the exact target and keeps sibling Pending rows intact', async () => {
    await resetPendingQueueState();
    const sessionId = 'target-isolation';
    const outboxScope = { serverId: 'target-server', accountId: 'target-account' };
    storage.getState().applySessions([buildSession({ sessionId, overrides: { encryptionMode: 'plain' } })]);
    const runA = { kind: 'execution_run' as const, runId: 'run-a' };
    const runB = { kind: 'execution_run' as const, runId: 'run-b' };
    for (const [id, recipient] of [['main', undefined], ['a', runA], ['b', runB]] as const) {
        storage.getState().upsertPendingMessage(sessionId, {
            id, localId: id, recipient, createdAt: 1, updatedAt: 1, text: id,
            rawRecord: null, source: 'server_pending', pendingOutboxScope: outboxScope,
        });
    }
    storage.getState().upsertPendingMessage(sessionId, {
        id: 'a-other-home', localId: 'a-other-home', recipient: runA,
        createdAt: 1, updatedAt: 1, text: 'a-other-home', rawRecord: null,
        source: 'server_pending',
        pendingOutboxScope: { serverId: 'other-server', accountId: 'other-account' },
    });
    const paths: string[] = [];
    await fetchAndApplyPendingMessagesV2({
        sessionId, recipient: runA, encryption: null, outboxScope, isOutboxScopeCurrent: () => true,
        request: async (path) => {
            paths.push(path);
            return Response.json({ pending: [] });
        },
    });
    expect(paths).toEqual(['/v2/sessions/target-isolation/execution-runs/run-a/pending?includeDiscarded=1']);
    expect(storage.getState().sessionPending[sessionId]?.messages.map((row) => row.id).sort()).toEqual(['a-other-home', 'b', 'main']);
});

it('discards and restores through the row target, including discarded-only projections', async () => {
    await resetPendingQueueState();
    const sessionId = 'target-mutations';
    const outboxScope = { serverId: 'target-server', accountId: 'target-account' };
    const recipient = { kind: 'execution_run' as const, runId: 'run-a' };
    storage.getState().applySessions([buildSession({ sessionId, overrides: { encryptionMode: 'plain' } })]);
    const message = {
        id: 'a', localId: 'a', recipient, createdAt: 1, updatedAt: 1, text: 'a',
        rawRecord: null, source: 'server_pending' as const, pendingOutboxScope: outboxScope,
    };
    storage.getState().upsertPendingMessage(sessionId, message);
    const paths: string[] = [];
    const request = async (path: string) => {
        paths.push(path);
        return Response.json({ pending: [] });
    };
    await discardPendingMessageV2({ sessionId, pendingId: 'a', encryption: null, outboxScope, request, isOutboxScopeCurrent: () => true });
    storage.getState().applyPendingSnapshot(sessionId, {
        messages: [], discarded: [{ ...message, discardedAt: 2, discardedReason: 'manual' }],
    });
    await restoreDiscardedPendingMessageV2({ sessionId, pendingId: 'a', encryption: null, outboxScope, request, isOutboxScopeCurrent: () => true });
    expect(paths).toEqual([
        '/v2/sessions/target-mutations/execution-runs/run-a/pending/a/discard',
        '/v2/sessions/target-mutations/execution-runs/run-a/pending?includeDiscarded=1',
        '/v2/sessions/target-mutations/execution-runs/run-a/pending/a/restore',
        '/v2/sessions/target-mutations/execution-runs/run-a/pending?includeDiscarded=1',
    ]);
});

function body(localId: string, text: string): string {
    return JSON.stringify({
        localId,
        content: { t: 'plain', v: { role: 'user', content: { type: 'text', text }, meta: {} } },
        messageRole: 'user',
        requestedAction: { v: 1, kind: 'enqueue' },
    });
}

async function persist(params: Readonly<{
    sessionId: string;
    localId: string;
    text: string;
    scope: Readonly<{ serverId: string; accountId: string }>;
    operation: 'enqueue' | 'cancel';
}>): Promise<void> {
    (await savePendingOutboxMessage({
        sessionId: params.sessionId,
        localId: params.localId,
        createdAt: 111,
        text: params.text,
        rawRecord: { role: 'user', content: { type: 'text', text: params.text }, meta: {} },
        operation: params.operation,
        request: { v: 1, body: body(params.localId, params.text) },
    }, params.scope));
    (await replayPersistedPendingOutboxForSession(params.sessionId, params.scope));
}

function response(
    localId: string,
    status: 'queued' | 'blocked' | 'discarded',
    options?: Readonly<{
        text?: string;
        blockedReason?: 'unsupported_action';
        rawRecord?: unknown;
        deliveryStatus?: 'external_handoff';
        requestedAction?: { v: 1; kind: 'send_now' };
    }>,
): Response {
    return new Response(JSON.stringify({
        pending: [{
            localId,
            content: {
                t: 'plain',
                v: options?.rawRecord ?? {
                    role: 'user',
                    content: { type: 'text', text: options?.text ?? `server ${status}` },
                    meta: {},
                },
            },
            status,
            ...(options?.requestedAction ? { requestedAction: options.requestedAction } : {}),
            ...(status === 'blocked'
                ? { deliveryStatus: { status: 'blocked', reason: options?.blockedReason ?? 'unsupported_action' } }
                : options?.deliveryStatus
                    ? { deliveryStatus: { status: options.deliveryStatus } }
                    : {}),
            position: 0,
            createdAt: 222,
            updatedAt: 223,
            discardedAt: status === 'discarded' ? 223 : null,
            discardedReason: status === 'discarded' ? 'manual' : null,
        }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

describe('pendingQueueV2 scoped refresh reconciliation', () => {
    beforeEach(async () => await resetPendingQueueState());

    it.each(['plain', 'e2ee'] as const)('enqueues exact Home %s Session facts without borrowing the active same-ID Session', async (encryptionMode) => {
        const sessionId = 'same-id-qualified-send';
        const activeServer = await upsertServerProfile({ serverUrl: 'https://enqueue-active.example.test' });
        const remoteServer = await upsertServerProfile({ serverUrl: 'https://enqueue-remote.example.test' });
        const activeScope = { serverId: activeServer.id, accountId: 'active-account' };
        const remoteScope = { serverId: remoteServer.id, accountId: 'remote-account' };
        await activatePendingQueueScope(activeScope);
        storage.getState().applySettings(settingsParse({ claudeRemoteMaxThinkingTokens: 8192 }), 1);
        saveAccountSettings(remoteScope, settingsParse({ claudeRemoteMaxThinkingTokens: 4096 }), 1);
        storage.getState().applySessions([buildSession({ sessionId, overrides: {
            serverId: activeServer.id, encryptionMode: encryptionMode === 'plain' ? 'e2ee' : 'plain', permissionMode: 'read-only', modelMode: 'active-model',
            metadata: { path: '/active', host: 'active', flavor: 'codex' },
        } })]);
        const remoteSession = buildSession({ sessionId, overrides: {
            serverId: remoteServer.id, encryptionMode, permissionMode: 'yolo', modelMode: 'remote-model',
            metadata: { path: '/remote', host: 'remote', flavor: 'claude' },
        } });
        const bodies: unknown[] = [];
        const encryption = encryptionMode === 'plain' ? null : await createPendingQueueEncryption({ sessionId, seedByte: 17 });
        const result = await enqueuePendingMessageV2({
            sessionId, session: remoteSession, outboxScope: remoteScope,
            text: 'qualified send', localId: 'qualified-local', encryption,
            hostAdmissionOrigin: 'voice', serverWireMode: 'pending_input_v1',
            request: async (_path, init) => {
                bodies.push(JSON.parse(String(init?.body)));
                return currentPendingEnqueueAck(init);
            },
        });
        expect(result.accepted).toBe(true);
        if (encryption) {
            const body = bodies[0] as { ciphertext: string };
            expect(body.ciphertext).toEqual(expect.any(String));
            const message = { id: 'encrypted-check', seq: 1, localId: null, createdAt: 1, updatedAt: 1,
                content: SessionStoredMessageContentSchema.parse({ t: 'encrypted', c: body.ciphertext }) };
            const opened = await getSessionEncryptionOrThrow({ encryption, sessionId }).decryptMessage(message);
            expect(opened?.content).toMatchObject({
                content: { text: 'qualified send' }, meta: { permissionMode: 'yolo', model: 'remote-model', claudeRemoteMaxThinkingTokens: 4096 },
            });
            const wrongHomeEncryption = await createPendingQueueEncryption({ sessionId, seedByte: 19 });
            expect((await getSessionEncryptionOrThrow({ encryption: wrongHomeEncryption, sessionId }).decryptMessage(message))?.content).toBeNull();
        } else {
            expect(bodies).toMatchObject([{ content: { t: 'plain', v: {
                content: { text: 'qualified send' }, meta: { permissionMode: 'yolo', model: 'remote-model', claudeRemoteMaxThinkingTokens: 4096 },
            } } }]);
        }
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt ?? null).toBeNull();
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);

        let forbiddenRequests = 0;
        const rejectUnexpectedRequest = async (): Promise<Response> => {
            forbiddenRequests++;
            throw new Error('must not send');
        };
        await expect(enqueuePendingMessageV2({
            sessionId, outboxScope: remoteScope, text: 'must not borrow active', localId: 'missing-qualified',
            encryption: null, serverWireMode: 'pending_input_v1',
            request: rejectUnexpectedRequest,
        })).rejects.toThrow();
        await expect(enqueuePendingMessageV2({
            sessionId, session: { ...remoteSession, serverId: activeServer.id }, outboxScope: remoteScope,
            text: 'wrong Home facts', localId: 'wrong-qualified', encryption: null, serverWireMode: 'pending_input_v1',
            request: rejectUnexpectedRequest,
        })).rejects.toThrow();
        expect(forbiddenRequests).toBe(0);
        expect(bodies).toHaveLength(1);
    });

    it('keeps the replacement Home projection when a held delete settles after its owner retires', async () => {
        const sessionId = 'delete-owner-retired';
        const scopeA = { serverId: 'delete-home-a', accountId: 'account-a' } as const;
        const scopeB = { serverId: 'delete-home-b', accountId: 'account-b' } as const;
        await resetPendingQueueState();
        storage.getState().applySessions([buildSession({ sessionId, overrides: { encryptionMode: 'plain' } })]);
        storage.getState().upsertPendingMessage(sessionId, {
            id: 'row-1', localId: 'row-1', createdAt: 1, updatedAt: 1, text: 'A row',
            rawRecord: null, source: 'server_pending', pendingOutboxScope: scopeA,
        });
        let release!: () => void;
        const held = new Promise<void>((resolve) => { release = resolve; });
        let ownerCurrent = true;
        const deletion = deletePendingMessageV2({
            sessionId,
            pendingId: 'row-1',
            outboxScope: scopeA,
            isOutboxScopeCurrent: () => ownerCurrent,
            request: async () => {
                await held;
                return Response.json({});
            },
        });
        // The Home is replaced while the DELETE is in flight, and the next
        // Home's bag carries a row with the same Session and pending id.
        ownerCurrent = false;
        storage.getState().upsertPendingMessage(sessionId, {
            id: 'row-1', localId: 'row-1', createdAt: 3, updatedAt: 3, text: 'B row',
            rawRecord: null, source: 'server_pending', pendingOutboxScope: scopeB,
        });
        release();

        // The committed server delete still resolves; only the replacement
        // Home's projection is left alone.
        await expect(deletion).resolves.toBeUndefined();
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({ id: 'row-1', text: 'B row', pendingOutboxScope: scopeB }),
        ]);
    });

    it('keeps exact Home quarantined input out of another Home pending bag', async () => {
        const activeScope = { serverId: 'quarantine-active', accountId: 'active-account' };
        const remoteScope = { serverId: 'quarantine-remote', accountId: 'remote-account' };
        await resetPendingQueueState(activeScope);
        const sessionId = 'same-quarantined-session';
        storage.getState().applySessions([buildSession({ sessionId, overrides: {
            serverId: activeScope.serverId, encryptionMode: 'plain',
        } })]);
        const localId = 'remote-quarantined-input';
        await savePendingOutboxMessage({
            sessionId, localId, text: 'remote private content', createdAt: 1,
            rawRecord: { role: 'user', content: { type: 'text', text: 'remote private content' } },
            // Persistence boundary: emulate a retained row written by an unsupported newer writer.
            operation: 'future-operation' as never,
            request: { v: 1, body: body(localId, 'remote private content') },
        }, remoteScope);
        let requestCount = 0;
        await expect(enqueuePendingMessageV2({
            sessionId, localId, outboxScope: remoteScope,
            session: buildSession({ sessionId, overrides: { serverId: remoteScope.serverId, encryptionMode: 'plain' } }),
            text: 'remote private content', encryption: null, serverWireMode: 'pending_input_v1',
            request: async () => { requestCount++; return Response.json({}); },
        })).rejects.toThrow('quarantined');
        expect(requestCount).toBe(0);
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
    });

    it.each(['enqueue', 'retry'] as const)('does not clear a newly active same-ID Session when the prior Home %s fails', async (operation) => {
        const sessionId = 'same-id-switch-during-send';
        const firstServer = await upsertServerProfile({ serverUrl: 'https://enqueue-first.example.test' });
        const nextServer = await upsertServerProfile({ serverUrl: 'https://enqueue-next.example.test' });
        const firstScope = { serverId: firstServer.id, accountId: 'first-account' };
        await activatePendingQueueScope(firstScope);
        storage.getState().applySessions([buildSession({ sessionId, overrides: {
            serverId: firstServer.id, encryptionMode: 'plain',
        } })]);
        expect(getActiveServerAccountScope()).toEqual(firstScope);
        let switched = false;
        const params = {
            sessionId, outboxScope: firstScope, text: 'first Home input', localId: 'switch-local',
            encryption: null, serverWireMode: 'pending_input_v1' as const,
            request: async () => {
                switched = true;
                const nextScope = { serverId: nextServer.id, accountId: 'next-account' };
                await activatePendingQueueScope(nextScope);
                expect(getActiveServerAccountScope()).toEqual(nextScope);
                storage.setState({ sessions: { [sessionId]: buildSession({ sessionId, overrides: {
                    serverId: nextServer.id, encryptionMode: 'plain', optimisticThinkingAt: 123,
                } }) }, sessionPending: {} });
                expect(storage.getState().sessions[sessionId].optimisticThinkingAt).toBe(123);
                return new Response('', { status: 400 });
            },
        };
        if (operation === 'retry') {
            await savePendingOutboxMessage({
                sessionId, localId: params.localId, text: params.text, createdAt: 1,
                rawRecord: { role: 'user', content: { type: 'text', text: params.text } },
                request: { v: 1, body: body(params.localId, params.text) },
            }, firstScope);
            await replayPersistedPendingOutboxForSession(sessionId, firstScope);
        }
        await expect(operation === 'enqueue' ? enqueuePendingMessageV2(params) : retryPendingOutboxOperationV2(params)).rejects.toThrow();
        expect(switched).toBe(true);
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt).toBe(123);
        expect(storage.getState().sessionPending[sessionId]).toBeUndefined();
    });

    it('does not clear the active same-ID Session while cancelling another Home outbox row', async () => {
        const sessionId = 'same-id-remote-cancel';
        const activeScope = { serverId: 'cancel-active-server', accountId: 'cancel-active-account' } as const;
        const remoteScope = { serverId: 'cancel-remote-server', accountId: 'cancel-remote-account' } as const;
        await resetPendingQueueState(activeScope);
        storage.getState().applySessions([buildSession({ sessionId, overrides: {
            serverId: activeScope.serverId,
            encryptionMode: 'plain',
        } })]);
        storage.setState((state) => ({
            ...state,
            sessions: {
                ...state.sessions,
                [sessionId]: {
                    ...state.sessions[sessionId]!,
                    optimisticThinkingAt: 123,
                },
            },
        }));
        expect(storage.getState().sessions[sessionId].optimisticThinkingAt).toBe(123);
        const localId = 'remote-cancel-local';
        await savePendingOutboxMessage({
            sessionId,
            localId,
            text: 'remote Home input',
            createdAt: 1,
            rawRecord: { role: 'user', content: { type: 'text', text: 'remote Home input' }, meta: {} },
            request: { v: 1, body: body(localId, 'remote Home input') },
        }, remoteScope);
        storage.getState().upsertPendingMessage(sessionId, {
            id: localId,
            localId,
            text: 'remote Home input',
            createdAt: 1,
            updatedAt: 1,
            rawRecord: null,
            source: 'local_outbound',
            deliveryStatus: 'queued',
            pendingOutboxScope: remoteScope,
        });

        await deletePendingMessageV2({
            sessionId,
            pendingId: localId,
            outboxScope: remoteScope,
            request: async () => new Response(null, { status: 204 }),
        });

        expect(storage.getState().sessions[sessionId].optimisticThinkingAt).toBe(123);
    });

    it('rejects a refresh superseded while its async scope check is awaiting', async () => {
        const sessionId = 'async-scope-refresh-session';
        const server = await upsertServerProfile({ serverUrl: 'https://async-scope.example.test', name: 'Async scope' });
        const scope = { serverId: server.id, accountId: 'account' } as const;
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        await activatePendingQueueScope(scope);
        const encryption = await Encryption.create(new Uint8Array(32).fill(6));
        let releaseNewer!: () => void;
        const newerGate = new Promise<void>((resolve) => { releaseNewer = resolve; });
        let newerRefresh: Promise<void> | null = null;
        let scopeCheckCount = 0;

        const firstRefresh = fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: async () => {
                scopeCheckCount += 1;
                if (scopeCheckCount === 3) {
                    // A newer receipt changes the snapshot basis while this check is awaiting.
                    storage.getState().applySessions([{ ...storage.getState().sessions[sessionId]!, pendingVersion: 1 }]);
                    newerRefresh = fetchAndApplyPendingMessagesV2({
                        sessionId,
                        encryption,
                        outboxScope: scope,
                        isOutboxScopeCurrent: () => true,
                        request: async () => {
                            await newerGate;
                            return response('newer-local', 'queued', { text: 'newer snapshot' });
                        },
                    });
                }
                return true;
            },
            request: async () => response('older-local', 'queued', { text: 'older snapshot' }),
        });
        await firstRefresh;

        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
        expect(newerRefresh).not.toBeNull();
        releaseNewer();
        await newerRefresh!;
    });

    it('rejects a held A response after the applied Home changes while profile scope is still A', async () => {
        const sessionId = 'transition-gap-session';
        const localId = 'transition-gap-local';
        const serverA = await upsertServerProfile({ serverUrl: 'https://transition-a.example.test', name: 'A' });
        const serverB = await upsertServerProfile({ serverUrl: 'https://transition-b.example.test', name: 'B' });
        const scopeA = { serverId: serverA.id, accountId: 'account-a' } as const;
        const scopeB = { serverId: serverB.id, accountId: 'account-b' } as const;
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        await activatePendingQueueScope(scopeA);
        let release!: () => void;
        const held = new Promise<void>((resolve) => { release = resolve; });
        const encryption = await Encryption.create(new Uint8Array(32).fill(7));
        const refresh = fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scopeA,
            request: async () => {
                await held;
                return response(localId, 'queued');
            },
        });

        await setActiveServerId(serverB.id, { scope: 'device' });
        expect(getActiveServerAccountScope()).toEqual(scopeA);
        await switchConnectionToActiveServer();
        expect(storage.getState().profileScope).toEqual(scopeA);
        expect(getActiveServerAccountScope()).toBeNull();
        (await persist({ sessionId, localId, text: 'scope B durable', scope: scopeB, operation: 'enqueue' }));
        release();
        await refresh;

        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({ text: 'scope B durable', pendingOutboxScope: scopeB }),
        ]);
    });

    it('keeps a local-only row in local durable custody before server persistence is proven', async () => {
        const sessionId = 'local-only-session';
        const localId = 'local-only-local';
        const server = await upsertServerProfile({ serverUrl: 'https://local-only.example.test', name: 'Local only' });
        const scope = { serverId: server.id, accountId: 'account' } as const;
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        await activatePendingQueueScope(scope);
        (await persist({ sessionId, localId, text: 'local durable custody', scope, operation: 'enqueue' }));
        const encryption = await Encryption.create(new Uint8Array(32).fill(8));

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => Response.json({ pending: [] }),
        });

        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                source: 'local_outbound',
                text: 'local durable custody',
                pendingOutboxScope: scope,
            }),
        ]);
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([
            expect.objectContaining({ localId, operation: 'enqueue' }),
        ]);
    });

    it.each(['snapshot', 'replay'] as const)('hands the composer row to durable custody during %s', async (entry) => {
        const sessionId = 'outbox-takeover';
        const localId = 'composer-input';
        const scope = { serverId: 'takeover-server', accountId: 'takeover-account' };
        const text = 'Keep this input visible';
        const rawRecord = { role: 'user' as const, content: { type: 'text' as const, text }, meta: {} };
        const store = storage.getState();
        store.upsertPendingMessage(sessionId, {
            id: localId, localId, createdAt: 1, updatedAt: 1, source: 'local_outbound', text, rawRecord,
        });
        store.upsertPendingMessage(sessionId, {
            id: 'kept-first', localId: 'kept-first', createdAt: 1, updatedAt: 1, source: 'local_outbound',
            text: 'Kept first message', rawRecord, pendingLaunch: { state: 'unresolved' },
        });
        await savePendingOutboxMessage({
            sessionId, localId, createdAt: 1, text, rawRecord, request: { v: 1, body: body(localId, text) },
        }, scope);

        const read = (request: () => Promise<Response>) => fetchAndApplyPendingMessagesV2({
            sessionId, encryption: null, request, outboxScope: scope, isOutboxScopeCurrent: () => true,
        });
        if (entry === 'snapshot') await read(async () => Response.json({ pending: [] }));
        else await replayPersistedPendingOutboxForSession(sessionId, scope);

        const rows = () => storage.getState().sessionPending[sessionId]?.messages ?? [];
        expect(rows().filter(row => row.localId === localId)).toEqual([
            expect.objectContaining({ source: 'local_outbound', pendingOutboxScope: scope, text }),
        ]);
        expect(rows().find(row => row.localId === 'kept-first')?.pendingLaunch).toEqual({ state: 'unresolved' });

        await read(async () => response(localId, 'queued', { text }));
        expect(rows().filter(row => row.localId === localId)).toEqual([
            expect.objectContaining({ source: 'server_pending', text }),
        ]);
    });

    it('lets a same-localId server Pending row win and retires the local projection', async () => {
        const sessionId = 'pending-collision-session';
        const localId = 'pending-collision-local';
        const server = await upsertServerProfile({ serverUrl: 'https://pending.example.test', name: 'Pending' });
        const scope = { serverId: server.id, accountId: 'account' } as const;
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        await activatePendingQueueScope(scope);
        (await persist({ sessionId, localId, text: 'same canonical content', scope, operation: 'enqueue' }));
        const encryption = await Encryption.create(new Uint8Array(32).fill(9));

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(localId, 'queued', { text: 'same canonical content' }),
        });

        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                source: 'server_pending',
                text: 'same canonical content',
                pendingDeliveryStatus: 'server_queued',
            }),
        ]);
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([]);
        expect((await replayPersistedPendingOutboxForSession(sessionId, scope))).toEqual([]);
    });

    it('keeps cancellation custody while a same-localId discarded server row still exists', async () => {
        const sessionId = 'discarded-collision-session';
        const localId = 'discarded-collision-local';
        const server = await upsertServerProfile({ serverUrl: 'https://discarded.example.test', name: 'Discarded' });
        const scope = { serverId: server.id, accountId: 'account' } as const;
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        await activatePendingQueueScope(scope);
        (await persist({ sessionId, localId, text: 'durable cancel', scope, operation: 'cancel' }));
        const encryption = await Encryption.create(new Uint8Array(32).fill(8));

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(localId, 'discarded'),
        });

        expect(storage.getState().sessionPending[sessionId]).toEqual(expect.objectContaining({
            messages: [],
            discarded: [expect.objectContaining({
                localId,
                source: 'server_pending',
                text: 'server discarded',
                discardedReason: 'manual',
                pendingOutboxScope: scope,
            })],
        }));
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([
            expect.objectContaining({ localId, operation: 'cancel' }),
        ]);
        expect((await replayPersistedPendingOutboxForSession(sessionId, scope))).toEqual([localId]);
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                pendingOutboxOperation: 'cancel',
                pendingOutboxScope: scope,
            }),
        ]);
    });

    it('retires conflicting enqueue custody once the same-id server row proves persistence', async () => {
        const sessionId = 'conflicting-envelope-session';
        const localId = 'conflicting-envelope-local';
        const server = await upsertServerProfile({ serverUrl: 'https://conflict.example.test', name: 'Conflict' });
        const scope = { serverId: server.id, accountId: 'account' } as const;
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        await activatePendingQueueScope(scope);
        (await persist({ sessionId, localId, text: 'stale local envelope', scope, operation: 'enqueue' }));
        const encryption = await Encryption.create(new Uint8Array(32).fill(10));

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(localId, 'queued', {
                text: 'canonical server envelope',
            }),
        });

        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                source: 'server_pending',
                text: 'canonical server envelope',
                pendingDeliveryStatus: 'server_queued',
                pendingOutboxScope: scope,
            }),
        ]);
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([]);

        expect((await replayPersistedPendingOutboxForSession(sessionId, scope))).toEqual([]);
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                source: 'server_pending',
                text: 'canonical server envelope',
            }),
        ]);

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => Response.json({ pending: [] }),
        });
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([]);
    });

    it('retires external-handoff enqueue custody when an ordinary same-id server row exists', async () => {
        const sessionId = 'delivery-mode-conflict-session';
        const localId = 'delivery-mode-conflict-local';
        const server = await upsertServerProfile({ serverUrl: 'https://delivery-mode.example.test', name: 'Delivery mode' });
        const scope = { serverId: server.id, accountId: 'account' } as const;
        const rawRecord = { role: 'user', content: { type: 'text', text: 'same content' }, meta: {} } as const;
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        await activatePendingQueueScope(scope);
        (await savePendingOutboxMessage({
            sessionId,
            localId,
            createdAt: 111,
            text: 'same content',
            rawRecord,
            operation: 'enqueue',
            request: {
                v: 1,
                body: JSON.stringify({
                    localId,
                    content: { t: 'plain', v: rawRecord },
                    messageRole: 'user',
                    deliveryMode: 'external_handoff',
                }),
            },
        }, scope));
        (await replayPersistedPendingOutboxForSession(sessionId, scope));
        const encryption = await Encryption.create(new Uint8Array(32).fill(12));

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(localId, 'queued', { text: 'same content' }),
        });

        expect(storage.getState().sessionPending[sessionId]?.messages[0]).toMatchObject({
            source: 'server_pending',
            text: 'same content',
        });
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([]);
    });

    it('retires enqueue custody when the same-id server row has a conflicting requested action', async () => {
        const sessionId = 'action-conflict-session';
        const localId = 'action-conflict-local';
        const server = await upsertServerProfile({ serverUrl: 'https://action-conflict.example.test', name: 'Action conflict' });
        const scope = { serverId: server.id, accountId: 'account' } as const;
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        await activatePendingQueueScope(scope);
        (await persist({ sessionId, localId, text: 'same content', scope, operation: 'enqueue' }));

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(15)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(localId, 'queued', {
                text: 'same content',
                requestedAction: { v: 1, kind: 'send_now' },
            }),
        });

        expect(storage.getState().sessionPending[sessionId]?.messages[0]).toMatchObject({
            source: 'server_pending',
            text: 'same content',
            pendingRequestedAction: { v: 1, kind: 'send_now' },
        });
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([]);
    });

    it('retires ordinary enqueue custody when a same-id server external handoff exists', async () => {
        const sessionId = 'server-delivery-mode-conflict-session';
        const localId = 'server-delivery-mode-conflict-local';
        const server = await upsertServerProfile({ serverUrl: 'https://server-delivery-mode.example.test', name: 'Server delivery mode' });
        const scope = { serverId: server.id, accountId: 'account' } as const;
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        await activatePendingQueueScope(scope);
        (await persist({ sessionId, localId, text: 'same content', scope, operation: 'enqueue' }));
        const encryption = await Encryption.create(new Uint8Array(32).fill(13));

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(localId, 'queued', {
                text: 'same content',
                deliveryStatus: 'external_handoff',
            }),
        });

        expect(storage.getState().sessionPending[sessionId]?.messages[0]).toMatchObject({
            source: 'server_pending',
            text: 'same content',
            pendingDeliveryStatus: 'external_handoff',
        });
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([]);
    });

    it('retires enqueue custody when same-id server ciphertext differs', async () => {
        const sessionId = 'ciphertext-conflict-session';
        const localId = 'ciphertext-conflict-local';
        const server = await upsertServerProfile({ serverUrl: 'https://ciphertext.example.test', name: 'Ciphertext' });
        const scope = { serverId: server.id, accountId: 'account' } as const;
        const rawRecord = { role: 'user', content: { type: 'text', text: 'same decrypted content' }, meta: {} } as const;
        const localCiphertext = 'local-frozen-ciphertext';
        const serverCiphertext = 'server-frozen-ciphertext';
        // Encryption is the genuine boundary under test; keep the reconciliation path real.
        const encryption = {
            getSessionEncryption: () => ({
                decryptRaw: async (payload: string) => payload === serverCiphertext ? rawRecord : null,
            }),
        } as unknown as Encryption;
        storage.getState().applySessions([buildSession({ sessionId })]);
        await activatePendingQueueScope(scope);
        (await savePendingOutboxMessage({
            sessionId,
            localId,
            createdAt: 111,
            text: 'same decrypted content',
            rawRecord,
            operation: 'enqueue',
            request: {
                v: 1,
                body: JSON.stringify({
                    localId,
                    ciphertext: localCiphertext,
                    messageRole: 'user',
                }),
            },
        }, scope));
        (await replayPersistedPendingOutboxForSession(sessionId, scope));

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => Response.json({
                pending: [{
                    localId,
                    messageRole: 'user',
                    content: { t: 'encrypted', c: serverCiphertext },
                    status: 'queued',
                    position: 0,
                    createdAt: 222,
                    updatedAt: 223,
                    discardedAt: null,
                    discardedReason: null,
                }],
            }),
        });

        expect(storage.getState().sessionPending[sessionId]?.messages[0]).toMatchObject({
            source: 'server_pending',
            text: 'same decrypted content',
        });
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([]);
    });

    it("converges an ambiguous POST to the server snapshot without 'Message not sent'", async () => {
        const sessionId = 'ambiguous-post-snapshot-session';
        const localId = 'ambiguous-post-snapshot-local';
        const server = await upsertServerProfile({ serverUrl: 'https://ambiguous.example.test', name: 'Ambiguous' });
        const scope = { serverId: server.id, accountId: 'account' } as const;
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        await activatePendingQueueScope(scope);
        const encryption = await Encryption.create(new Uint8Array(32).fill(11));

        await expect(enqueuePendingMessageV2({
            sessionId,
            localId,
            text: 'committed despite lost response',
            encryption,
            request: async () => {
                throw new TypeError('Failed to fetch');
            },
            outboxScope: scope,
            serverWireMode: 'pending_input_v1',
        })).resolves.toEqual({ localId, accepted: false });
        const [retainedOutboxRow] = (await loadPendingOutboxForSession(sessionId, scope));
        expect(retainedOutboxRow).toBeDefined();

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(localId, 'queued', {
                rawRecord: retainedOutboxRow?.rawRecord,
            }),
        });

        const message = storage.getState().sessionPending[sessionId]?.messages[0];
        expect(message).toEqual(expect.objectContaining({
            localId,
            source: 'server_pending',
            text: 'committed despite lost response',
        }));
        expect(message && getPendingMessageVisualState(message)).toMatchObject({ kind: 'queued' });
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([]);
    });

    it('preserves and canonicalizes an acknowledged external handoff across an empty refresh regardless of projection source', async () => {
        const sessionId = 'external-handoff-empty-refresh';
        const localId = 'external-handoff-local';
        const scope = { serverId: 'external-server', accountId: 'external-account' } as const;
        storage.getState().upsertPendingMessage(sessionId, {
            id: localId,
            localId,
            createdAt: 1,
            updatedAt: 1,
            source: 'local_outbound',
            deliveryStatus: 'accepted',
            pendingDeliveryStatus: 'external_handoff',
            pendingOutboxScope: scope,
            pendingOutboxOperation: 'enqueue',
            text: 'external handoff',
            rawRecord: { role: 'user', content: { type: 'text', text: 'external handoff' }, meta: {} },
        });

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(12)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => Response.json({ pending: [] }),
        });

        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                source: 'server_pending',
                deliveryStatus: 'accepted',
                pendingDeliveryStatus: 'external_handoff',
                pendingOutboxScope: scope,
                pendingOutboxOperation: undefined,
            }),
        ]);
    });

    it('deduplicates acknowledged external handoff and durable enqueue custody by scoped projection identity', async () => {
        const sessionId = 'external-handoff-outbox-overlap';
        const localId = 'external-handoff-outbox-local';
        const scope = { serverId: 'external-server', accountId: 'external-account' } as const;
        (await persist({ sessionId, localId, text: 'durable retry', scope, operation: 'enqueue' }));
        storage.getState().upsertPendingMessage(sessionId, {
            id: 'external-handoff-synthetic-projection',
            localId,
            createdAt: 2,
            updatedAt: 2,
            source: 'server_pending',
            deliveryStatus: 'accepted',
            pendingDeliveryStatus: 'external_handoff',
            pendingOutboxScope: scope,
            text: 'acknowledged external handoff',
            rawRecord: {
                role: 'user',
                content: { type: 'text', text: 'acknowledged external handoff' },
                meta: {},
            },
        });

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(22)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => Response.json({ pending: [] }),
        });

        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                source: 'server_pending',
                deliveryStatus: 'accepted',
                pendingDeliveryStatus: 'external_handoff',
                pendingOutboxScope: scope,
                text: 'acknowledged external handoff',
            }),
        ]);
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([]);
    });

    it('does not let an already-running retry downgrade retained external-handoff custody', async () => {
        const sessionId = 'external-handoff-in-flight-retry';
        const localId = 'external-handoff-in-flight-local';
        const scope = { serverId: 'external-server', accountId: 'external-account' } as const;
        (await persist({ sessionId, localId, text: 'stale retry content', scope, operation: 'enqueue' }));
        storage.getState().upsertPendingMessage(sessionId, {
            id: 'external-handoff-in-flight-projection',
            localId,
            createdAt: 2,
            updatedAt: 2,
            source: 'server_pending',
            pendingDeliveryStatus: 'external_handoff',
            pendingOutboxScope: scope,
            text: 'canonical external content',
            rawRecord: {
                role: 'user',
                content: { type: 'text', text: 'canonical external content' },
                meta: {},
            },
        });
        let retryStarted!: () => void;
        const retryStartedGate = new Promise<void>((resolve) => { retryStarted = resolve; });
        let releaseRetry!: () => void;
        const retryGate = new Promise<void>((resolve) => { releaseRetry = resolve; });
        const retry = retryPendingOutboxOperationV2({
            sessionId,
            localId,
            outboxScope: scope,
            serverWireMode: 'pending_input_v1',
            request: async (_path, init) => {
                retryStarted();
                await retryGate;
                return currentPendingEnqueueAck(init);
            },
        });
        await retryStartedGate;

        let finalScopeCheckStarted!: () => void;
        const finalScopeCheckStartedGate = new Promise<void>((resolve) => { finalScopeCheckStarted = resolve; });
        let releaseFinalScopeCheck!: () => void;
        const finalScopeCheckGate = new Promise<void>((resolve) => { releaseFinalScopeCheck = resolve; });
        let scopeCheckCount = 0;
        const refresh = fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(24)),
            outboxScope: scope,
            isOutboxScopeCurrent: async () => {
                scopeCheckCount += 1;
                if (scopeCheckCount === 3) {
                    finalScopeCheckStarted();
                    await finalScopeCheckGate;
                }
                return true;
            },
            request: async () => Response.json({ pending: [] }),
        });
        await finalScopeCheckStartedGate;
        releaseFinalScopeCheck();
        await Promise.resolve();
        await Promise.resolve();
        releaseRetry();

        await expect(Promise.all([retry, refresh])).resolves.toEqual([
            { accepted: true },
            undefined,
        ]);
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                source: 'server_pending',
                pendingDeliveryStatus: 'external_handoff',
                text: 'canonical external content',
            }),
        ]);
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([]);
    });

    it.each(['before', 'after'] as const)(
        'applies an authoritative refresh that starts %s a retry instead of letting retry suppress it',
        async (refreshOrder) => {
        const sessionId = `refresh-started-${refreshOrder}-retry`;
        const localId = `refresh-started-${refreshOrder}-retry-local`;
        const scope = { serverId: `refresh-${refreshOrder}-retry-server`, accountId: `refresh-${refreshOrder}-retry-account` } as const;
        (await persist({ sessionId, localId, text: 'stale retry content', scope, operation: 'enqueue' }));
        let retryStarted!: () => void;
        const retryStartedGate = new Promise<void>((resolve) => { retryStarted = resolve; });
        let releaseRetry!: () => void;
        const retryGate = new Promise<void>((resolve) => { releaseRetry = resolve; });
        const startRetry = async () => retryPendingOutboxOperationV2({
            sessionId,
            localId,
            outboxScope: scope,
            serverWireMode: 'pending_input_v1',
            request: async (_path, init) => {
                retryStarted();
                await retryGate;
                return currentPendingEnqueueAck(init);
            },
        });
        let finalScopeCheckStarted!: () => void;
        const finalScopeCheckStartedGate = new Promise<void>((resolve) => { finalScopeCheckStarted = resolve; });
        let releaseFinalScopeCheck!: () => void;
        const finalScopeCheckGate = new Promise<void>((resolve) => { releaseFinalScopeCheck = resolve; });
        let scopeCheckCount = 0;
        const encryption = await Encryption.create(new Uint8Array(32).fill(25));
        const startRefresh = async () => fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: async () => {
                scopeCheckCount += 1;
                if (scopeCheckCount === 3) {
                    finalScopeCheckStarted();
                    await finalScopeCheckGate;
                }
                return true;
            },
            request: async () => response(localId, 'queued', { text: 'authoritative refresh content' }),
        });

        const retry = refreshOrder === 'before' ? null : startRetry();
        if (retry) await retryStartedGate;
        const refresh = startRefresh();
        await finalScopeCheckStartedGate;
        const orderedRetry = retry ?? startRetry();
        if (!retry) await retryStartedGate;

        releaseRetry();
        await orderedRetry;
        releaseFinalScopeCheck();
        await refresh;

        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                source: 'server_pending',
                text: 'authoritative refresh content',
            }),
        ]);
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([]);
    });

    it.each([
        ['failed', async (): Promise<Response> => new Response(null, { status: 500 })],
        ['unconfirmed', async (): Promise<Response> => { throw new TypeError('Failed to fetch'); }],
    ])('does not write %s send state after an authoritative refresh retires retry custody', async (forbiddenSendState, retryResult) => {
        const sessionId = `retry-error-after-refresh-${forbiddenSendState}`;
        const localId = 'retry-error-after-refresh-local';
        const scope = { serverId: `retry-error-${forbiddenSendState}-server`, accountId: 'retry-error-account' } as const;
        (await persist({ sessionId, localId, text: 'stale retry content', scope, operation: 'enqueue' }));
        let retryStarted!: () => void;
        const retryStartedGate = new Promise<void>((resolve) => { retryStarted = resolve; });
        let releaseRetry!: () => void;
        const retryGate = new Promise<void>((resolve) => { releaseRetry = resolve; });
        const retry = retryPendingOutboxOperationV2({
            sessionId,
            localId,
            outboxScope: scope,
            serverWireMode: 'pending_input_v1',
            request: async () => {
                retryStarted();
                await retryGate;
                return await retryResult();
            },
        });
        await retryStartedGate;

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(26)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(localId, 'queued', {
                text: 'authoritative external handoff',
                deliveryStatus: 'external_handoff',
            }),
        });
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([]);

        releaseRetry();
        await retry.catch(() => undefined);

        const canonical = storage.getState().sessionPending[sessionId]?.messages[0];
        expect(canonical).toMatchObject({
            localId,
            source: 'server_pending',
            pendingDeliveryStatus: 'external_handoff',
            text: 'authoritative external handoff',
        });
        expect(canonical?.sendState).not.toBe(forbiddenSendState);
    });

    it.each(['initial', 'retry'] as const)('preserves an authoritative ordinary row installed before the %s ACK settles', async attempt => {
        const sessionId = 'ordinary-refresh-retirement';
        const localId = 'ordinary-refresh-retirement-local';
        const scope = { serverId: 'ordinary-refresh-server', accountId: 'ordinary-refresh-account' };
        await resetPendingQueueState(scope);
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        if (attempt === 'retry') await persist({ sessionId, localId, text: 'stale input', scope, operation: 'enqueue' });
        const postStarted = createDeferred<void>();
        const releasePost = createDeferred<void>();
        const request = async (_path: string, init?: RequestInit) => {
            postStarted.resolve(undefined);
            await releasePost.promise;
            return currentPendingEnqueueAck(init);
        };
        const args = { sessionId, localId, outboxScope: scope, serverWireMode: 'pending_input_v1' as const, request };
        const submit = attempt === 'retry'
            ? retryPendingOutboxOperationV2(args)
            : enqueuePendingMessageV2({ ...args, text: 'stale input', encryption: null });
        await postStarted.promise;

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: null,
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(localId, 'queued', { text: 'authoritative ordinary content' }),
        });
        expect(await loadPendingOutboxForSession(sessionId, scope)).toEqual([]);
        releasePost.resolve(undefined);
        await expect(submit).resolves.toMatchObject({ accepted: true });
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({ localId, source: 'server_pending', text: 'authoritative ordinary content' }),
        ]);
    });

    it.each(['initial', 'retry'] as const)('settles a cancellation persisted while the %s ACK is in flight', async attempt => {
        const sessionId = 'accept-cancel-overlap';
        const localId = 'accept-cancel-overlap-local';
        const scope = { serverId: 'accept-cancel-server', accountId: 'accept-cancel-account' };
        await resetPendingQueueState(scope);
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        if (attempt === 'retry') {
            await persist({ sessionId, localId, text: 'input to cancel', scope, operation: 'enqueue' });
            await replayPersistedPendingOutboxForSession(sessionId, scope);
        }
        const postStarted = createDeferred<void>();
        const releasePost = createDeferred<void>();
        const requestCalls: Array<string | undefined> = [];
        const request = async (_path: string, init?: RequestInit) => {
            requestCalls.push(init?.method);
            if (init?.method === 'DELETE') return new Response(null, { status: 204 });
            postStarted.resolve(undefined);
            await releasePost.promise;
            return currentPendingEnqueueAck(init);
        };
        const args = { sessionId, localId, outboxScope: scope, serverWireMode: 'pending_input_v1' as const, request };
        const submit = attempt === 'retry'
            ? retryPendingOutboxOperationV2(args)
            : enqueuePendingMessageV2({ ...args, text: 'input to cancel', encryption: null });
        await postStarted.promise;
        const cancellation = deletePendingMessageV2({ sessionId, pendingId: localId, outboxScope: scope, request });
        try {
            await vi.waitFor(async () => expect(await loadPendingOutboxForSession(sessionId, scope)).toMatchObject([
                { localId, operation: 'cancel' },
            ]));
        } finally {
            releasePost.resolve(undefined);
        }
        await expect(submit).resolves.toMatchObject({ accepted: true });
        await cancellation;
        expect(requestCalls).toEqual(['POST', 'DELETE']);
        expect(await loadPendingOutboxForSession(sessionId, scope)).toEqual([]);
        expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
    });

    it.each(['initial', 'retry'] as const)(
        'retires accepted enqueue custody before a promise-resolution cancellation gap (%s)',
        async (attempt) => {
            const sessionId = `accepted-retirement-before-resolution-${attempt}`;
            const localId = `accepted-retirement-before-resolution-${attempt}-local`;
            const scope = { serverId: `accepted-retirement-${attempt}-server`, accountId: 'account' } as const;
            await resetPendingQueueState(scope);
            storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
            if (attempt === 'retry') {
                (await persist({ sessionId, localId, text: 'retry accepted then cancel', scope, operation: 'enqueue' }));
            }

            const requestCalls: Array<{ path: string; method: string | undefined }> = [];
            const request = async (path: string, init?: RequestInit) => {
                requestCalls.push({ path, method: init?.method });
                return init?.method === 'DELETE'
                    ? new Response(null, { status: 204 })
                    : currentPendingEnqueueAck(init);
            };
            const persistence = getPersistenceStorage();
            const outboxKey = scopedSessionLocalStateKey('session-pending-outbox-v1', scope);
            if (attempt === 'retry') await replayPersistedPendingOutboxForSession(sessionId, scope);
            const originalDelete = persistence.delete.bind(persistence);
            let cancellation: Promise<void> | null = null;
            const deleteSpy = vi.spyOn(persistence, 'delete').mockImplementation((key) => {
                originalDelete(key);
                if (key === outboxKey && cancellation === null) {
                    queueMicrotask(() => {
                        cancellation = deletePendingMessageV2({
                            sessionId, pendingId: localId, outboxScope: scope, request,
                        });
                    });
                }
            });

            const submitResult = attempt === 'initial'
                ? await enqueuePendingMessageV2({
                    sessionId,
                    localId,
                    text: 'initial accepted then cancel',
                    encryption: await Encryption.create(new Uint8Array(32).fill(21)),
                    outboxScope: scope,
                    serverWireMode: 'pending_input_v1',
                    request,
                })
                : await retryPendingOutboxOperationV2({
                    sessionId,
                    localId,
                    outboxScope: scope,
                    serverWireMode: 'pending_input_v1',
                    request,
                });
            await cancellation;
            deleteSpy.mockRestore();

            expect(submitResult).toEqual(attempt === 'initial'
                ? { localId, accepted: true, didWrite: true }
                : { accepted: true });
            expect(requestCalls).toEqual([
                { path: `/v2/sessions/${sessionId}/pending`, method: 'POST' },
                { path: `/v2/sessions/${sessionId}/pending/${localId}`, method: 'DELETE' },
            ]);
            expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([]);
            expect(storage.getState().sessionPending[sessionId]?.messages ?? []).toEqual([]);
        },
    );

    it('keeps durable cancellation as the sole custody when it overlaps an acknowledged external handoff', async () => {
        const sessionId = 'external-handoff-cancel-overlap';
        const localId = 'external-handoff-cancel-local';
        const scope = { serverId: 'external-server', accountId: 'external-account' } as const;
        (await persist({ sessionId, localId, text: 'cancel custody', scope, operation: 'cancel' }));
        storage.getState().upsertPendingMessage(sessionId, {
            id: 'external-handoff-cancel-synthetic-projection',
            localId,
            createdAt: 2,
            updatedAt: 2,
            source: 'server_pending',
            deliveryStatus: 'accepted',
            pendingDeliveryStatus: 'external_handoff',
            pendingOutboxScope: scope,
            text: 'acknowledged external handoff',
            rawRecord: {
                role: 'user',
                content: { type: 'text', text: 'acknowledged external handoff' },
                meta: {},
            },
        });

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(23)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => Response.json({ pending: [] }),
        });

        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                pendingOutboxScope: scope,
                pendingOutboxOperation: 'cancel',
                text: 'cancel custody',
            }),
        ]);
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([
            expect.objectContaining({ localId, operation: 'cancel' }),
        ]);
    });

    it('binds a fetched external handoff to its server-account scope across an empty refresh', async () => {
        const sessionId = 'fetched-external-handoff-empty-refresh';
        const localId = 'fetched-external-handoff-local';
        const scope = { serverId: 'external-server', accountId: 'external-account' } as const;
        const encryption = await Encryption.create(new Uint8Array(32).fill(16));

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(localId, 'queued', {
                text: 'fetched external handoff',
                deliveryStatus: 'external_handoff',
            }),
        });
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                pendingDeliveryStatus: 'external_handoff',
                pendingOutboxScope: scope,
            }),
        ]);

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption,
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => Response.json({ pending: [] }),
        });
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                pendingDeliveryStatus: 'external_handoff',
                pendingOutboxScope: scope,
            }),
        ]);
    });

    it('keeps an unresolved external handoff from another Account intact during a scoped refresh', async () => {
        const sessionId = 'external-handoff-cross-scope';
        const localId = 'external-handoff-cross-scope-local';
        const scope = { serverId: 'external-server', accountId: 'current-account' } as const;
        const otherScope = { serverId: 'external-server', accountId: 'other-account' } as const;
        storage.getState().upsertPendingMessage(sessionId, {
            id: localId, localId, createdAt: 1, updatedAt: 1,
            source: 'server_pending', deliveryStatus: 'accepted', pendingDeliveryStatus: 'external_handoff',
            pendingOutboxScope: otherScope, text: 'other account',
            rawRecord: { role: 'user', content: { type: 'text', text: 'other account' }, meta: {} },
        });

        const otherScopeMessage = storage.getState().sessionPending[sessionId]?.messages[0];
        storage.getState().upsertPendingMessage(sessionId, {
            id: 'current-account-row', localId, createdAt: 1, updatedAt: 1,
            source: 'server_pending', pendingOutboxScope: scope, text: 'current account',
            rawRecord: { role: 'user', content: { type: 'text', text: 'current account' }, meta: {} },
        });

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(13)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => Response.json({ pending: [] }),
        });

        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([otherScopeMessage]);
        expect(storage.getState().sessionPending[sessionId]?.messages[0]).toBe(otherScopeMessage);
    });

    it('reallocates retained external-handoff and legacy-unscoped projections across server collection id collisions', async () => {
        const sessionId = 'retained-projection-refresh-collisions';
        const scope = { serverId: 'collision-server', accountId: 'collision-account' } as const;
        const externalLocalId = 'retained-external-local';
        const legacyLocalId = 'retained-legacy-local';
        const queuedServerLocalId = 'queued-server-collision-id';
        const discardedServerLocalId = 'discarded-server-collision-id';
        const externalRawRecord = {
            role: 'user' as const,
            content: { type: 'text' as const, text: 'retained external' },
            meta: {},
        };
        const legacyRawRecord = {
            role: 'user' as const,
            content: { type: 'text' as const, text: 'retained legacy' },
            meta: {},
        };
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        storage.getState().upsertPendingMessage(sessionId, {
            id: queuedServerLocalId,
            localId: externalLocalId,
            createdAt: 1,
            updatedAt: 1,
            source: 'server_pending',
            deliveryStatus: 'accepted',
            pendingDeliveryStatus: 'external_handoff',
            pendingOutboxScope: scope,
            text: 'retained external',
            rawRecord: externalRawRecord,
        });
        storage.getState().upsertPendingMessage(sessionId, {
            id: discardedServerLocalId,
            localId: legacyLocalId,
            createdAt: 2,
            updatedAt: 2,
            deliveryStatus: 'accepted',
            text: 'retained legacy',
            rawRecord: legacyRawRecord,
        });

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(21)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => Response.json({
                pending: [
                    {
                        localId: queuedServerLocalId,
                        content: {
                            t: 'plain',
                            v: { role: 'user', content: { type: 'text', text: 'server queued' }, meta: {} },
                        },
                        status: 'queued',
                        position: 0,
                        createdAt: 3,
                        updatedAt: 3,
                        discardedAt: null,
                        discardedReason: null,
                    },
                    {
                        localId: discardedServerLocalId,
                        content: {
                            t: 'plain',
                            v: { role: 'user', content: { type: 'text', text: 'server discarded' }, meta: {} },
                        },
                        status: 'discarded',
                        position: 1,
                        createdAt: 4,
                        updatedAt: 4,
                        discardedAt: 4,
                        discardedReason: 'manual',
                    },
                ],
            }),
        });

        const bucket = storage.getState().sessionPending[sessionId];
        expect(bucket?.messages).toContainEqual(expect.objectContaining({
            id: queuedServerLocalId,
            localId: queuedServerLocalId,
            source: 'server_pending',
            text: 'server queued',
        }));
        expect(bucket?.discarded).toContainEqual(expect.objectContaining({
            id: discardedServerLocalId,
            localId: discardedServerLocalId,
            source: 'server_pending',
            text: 'server discarded',
        }));
        const retainedExternal = bucket?.messages.find((message) => message.localId === externalLocalId);
        expect(retainedExternal).toMatchObject({
            source: 'server_pending',
            pendingDeliveryStatus: 'external_handoff',
            pendingOutboxScope: scope,
            text: 'retained external',
        });
        expect(retainedExternal?.id).not.toBe(queuedServerLocalId);
        const retainedLegacy = bucket?.messages.find((message) => message.localId === legacyLocalId);
        expect(retainedLegacy).toMatchObject({
            deliveryStatus: 'accepted',
            text: 'retained legacy',
        });
        expect(retainedLegacy?.id).not.toBe(discardedServerLocalId);
    });

    it('preserves crossed retained projection identities when one allocation targets the other original id', async () => {
        const sessionId = 'crossed-retained-projection-ids';
        const scope = { serverId: 'collision-server', accountId: 'collision-account' } as const;
        const serverCollisionId = 'server-collision-id';
        const durableProjectionId = 'durable-original-projection-id';
        const durableLocalId = 'durable-local-id';
        const durableRawRecord = {
            role: 'user' as const,
            content: { type: 'text' as const, text: 'durable custody' },
            meta: {},
        };
        (await savePendingOutboxMessage({
            sessionId,
            localId: durableLocalId,
            createdAt: 1,
            text: 'durable custody',
            rawRecord: durableRawRecord,
            operation: 'enqueue',
            request: { v: 1, body: body(durableLocalId, 'durable custody') },
        }, scope));
        storage.getState().upsertPendingMessage(sessionId, {
            id: serverCollisionId,
            localId: durableProjectionId,
            createdAt: 1,
            updatedAt: 1,
            source: 'server_pending',
            deliveryStatus: 'accepted',
            pendingDeliveryStatus: 'external_handoff',
            pendingOutboxScope: scope,
            text: 'retained external',
            rawRecord: {
                role: 'user',
                content: { type: 'text', text: 'retained external' },
                meta: {},
            },
        });
        storage.getState().upsertPendingMessage(sessionId, {
            id: durableProjectionId,
            localId: durableLocalId,
            createdAt: 2,
            updatedAt: 2,
            source: 'local_outbound',
            deliveryStatus: 'queued',
            sendState: 'unconfirmed',
            pendingOutboxScope: scope,
            pendingOutboxOperation: 'enqueue',
            text: 'durable custody',
            rawRecord: durableRawRecord,
        });

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(25)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(serverCollisionId, 'queued', { text: 'server authority' }),
        });

        const messages = storage.getState().sessionPending[sessionId]?.messages ?? [];
        expect(messages.filter((message) => message.localId === durableProjectionId)).toEqual([
            expect.objectContaining({
                source: 'server_pending',
                pendingDeliveryStatus: 'external_handoff',
                text: 'retained external',
            }),
        ]);
        expect(messages.filter((message) => message.localId === durableLocalId)).toEqual([
            expect.objectContaining({
                source: 'local_outbound',
                pendingOutboxOperation: 'enqueue',
                text: 'durable custody',
            }),
        ]);
        expect(new Set(messages.map((message) => message.id)).size).toBe(messages.length);
    });

    it('keeps same-ID server authority alongside a distinct blocked quarantine projection', async () => {
        const sessionId = 'quarantined-custody-server-collision';
        const localId = 'quarantined-collision';
        const scope = { serverId: 'quarantine-server', accountId: 'quarantine-account' } as const;
        const rawRecord = { role: 'user' as const, content: { type: 'text' as const, text: 'quarantined' }, meta: {} };
        (await savePendingOutboxMessage({
            sessionId, localId, createdAt: 1, text: 'quarantined', rawRecord,
            operation: 'future-operation' as never,
            request: { v: 1, body: body(localId, 'quarantined') },
        }, scope));
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([
            expect.objectContaining({ operation: 'quarantined', quarantineReason: 'unsupported_persisted_operation' }),
        ]);

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(14)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(localId, 'queued', { text: 'authoritative server content' }),
        });

        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([
            expect.objectContaining({ operation: 'quarantined', quarantineReason: 'unsupported_persisted_operation' }),
        ]);
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                id: localId,
                localId,
                source: 'server_pending',
                text: 'authoritative server content',
                pendingDeliveryStatus: 'server_queued',
            }),
            expect.objectContaining({
                id: expect.stringMatching(/^pending-outbox-quarantine:/),
                localId,
                source: 'local_outbound',
                text: 'quarantined',
                deliveryStatus: 'accepted',
                pendingDeliveryStatus: 'blocked',
                pendingDeliveryBlockedReasonRaw: 'unsupported_persisted_operation',
            }),
        ]);
        const quarantined = storage.getState().sessionPending[sessionId]?.messages[1];
        expect(quarantined?.sendState).toBeUndefined();
        expect(quarantined?.pendingOutboxOperation).toBeUndefined();
        const diagnosticId = quarantined!.id;

        expect((await replayPersistedPendingOutboxForSession(sessionId, scope))).toEqual([]);
        expect((await replayPersistedPendingOutboxForSession(sessionId, scope))).toEqual([]);
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({ id: localId, localId, source: 'server_pending' }),
            expect.objectContaining({
                id: diagnosticId,
                localId,
                source: 'local_outbound',
                pendingDeliveryStatus: 'blocked',
            }),
        ]);
    });

    it('keeps quarantine visible when a legitimate server localId equals its synthetic projection id', async () => {
        const sessionId = 'quarantine-synthetic-id-collision';
        const localId = 'quarantine-durable-local';
        const scope = { serverId: 'quarantine-server', accountId: 'quarantine-account' } as const;
        const rawRecord = { role: 'user' as const, content: { type: 'text' as const, text: 'quarantined' }, meta: {} };
        (await savePendingOutboxMessage({
            sessionId, localId, createdAt: 1, text: 'quarantined', rawRecord,
            operation: 'future-operation' as never,
            request: { v: 1, body: body(localId, 'quarantined') },
        }, scope));
        expect((await replayPersistedPendingOutboxForSession(sessionId, scope))).toEqual([]);
        const syntheticCollisionId = storage.getState().sessionPending[sessionId]?.messages[0]?.id;
        expect(syntheticCollisionId).toMatch(/^pending-outbox-quarantine:/);

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(16)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(syntheticCollisionId!, 'queued', { text: 'canonical server row' }),
        });

        const messages = storage.getState().sessionPending[sessionId]?.messages ?? [];
        expect(messages).toEqual([
            expect.objectContaining({
                id: syntheticCollisionId,
                localId: syntheticCollisionId,
                source: 'server_pending',
                text: 'canonical server row',
            }),
            expect.objectContaining({
                id: expect.not.stringMatching(new RegExp(`^${syntheticCollisionId}$`)),
                localId,
                source: 'local_outbound',
                pendingDeliveryStatus: 'blocked',
                pendingDeliveryBlockedReasonRaw: 'unsupported_persisted_operation',
            }),
        ]);
        expect((await loadPendingOutboxForSession(sessionId, scope))).toEqual([
            expect.objectContaining({ localId, operation: 'quarantined' }),
        ]);
        const collisionSafeDiagnosticId = messages[1]!.id;
        expect((await replayPersistedPendingOutboxForSession(sessionId, scope))).toEqual([]);
        expect(storage.getState().sessionPending[sessionId]?.messages.map((message) => message.id)).toEqual([
            syntheticCollisionId,
            collisionSafeDiagnosticId,
        ]);
        storage.getState().removePendingMessage(sessionId, syntheticCollisionId!);
        expect((await replayPersistedPendingOutboxForSession(sessionId, scope))).toEqual([]);
        expect(storage.getState().sessionPending[sessionId]?.messages.map((message) => message.id)).toEqual([
            collisionSafeDiagnosticId,
        ]);

        let transported = false;
        await expect(sendPendingDeliveryAsNewV2({
            sessionId,
            pendingId: collisionSafeDiagnosticId,
            encryption: await Encryption.create(new Uint8Array(32).fill(17)),
            outboxScope: scope,
            request: async () => {
                transported = true;
                return Response.json({ pending: [] });
            },
        })).rejects.toThrow('Persisted pending outbox row is quarantined');
        expect(transported).toBe(false);
    });

    it('keeps a refreshed canonical discarded row transportable across a quarantine diagnostic collision', async () => {
        const sessionId = 'quarantine-refresh-discarded-id-collision';
        const localId = 'quarantine-refresh-discarded';
        const scope = { serverId: 'quarantine-server', accountId: 'quarantine-account' } as const;
        const rawRecord = { role: 'user' as const, content: { type: 'text' as const, text: 'quarantined' }, meta: {} };
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        (await savePendingOutboxMessage({
            sessionId, localId, createdAt: 1, text: 'quarantined', rawRecord,
            operation: 'future-operation' as never,
            request: { v: 1, body: body(localId, 'quarantined') },
        }, scope));
        (await replayPersistedPendingOutboxForSession(sessionId, scope));
        const baseDiagnosticId = storage.getState().sessionPending[sessionId]?.messages[0]!.id;
        storage.getState().applyPendingSnapshot(sessionId, { messages: [], discarded: [] });

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(18)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => response(baseDiagnosticId, 'discarded', { text: 'canonical discarded' }),
        });

        expect(storage.getState().sessionPending[sessionId]?.discarded).toEqual([
            expect.objectContaining({ id: baseDiagnosticId, text: 'canonical discarded' }),
        ]);
        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                id: expect.not.stringMatching(new RegExp(`^${baseDiagnosticId}$`)),
                localId,
                pendingDeliveryStatus: 'blocked',
            }),
        ]);
        const requests: Array<{ path: string; method?: string }> = [];
        await expect(restoreDiscardedPendingMessageV2({
            sessionId,
            pendingId: baseDiagnosticId,
            encryption: await Encryption.create(new Uint8Array(32).fill(19)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async (path, init) => {
                requests.push({ path, method: init?.method });
                return init?.method === 'POST'
                    ? new Response(null, { status: 204 })
                    : Response.json({ pending: [] });
            },
        })).resolves.toBeUndefined();
        expect(requests).toEqual([
            { path: `/v2/sessions/${sessionId}/pending/${encodeURIComponent(baseDiagnosticId)}/restore`, method: 'POST' },
            { path: `/v2/sessions/${sessionId}/pending?includeDiscarded=1`, method: 'GET' },
        ]);
        expect(storage.getState().sessionPending[sessionId]?.discarded).toEqual([]);
        expect(storage.getState().sessionPending[sessionId]?.messages).toMatchObject([{ localId, pendingDeliveryStatus: 'blocked' }]);
    });

    it.each(['queued', 'discarded'] as const)(
        'reallocates a normal durable projection when refresh now occupies its preferred ID with %s',
        async (status) => {
            const sessionId = `normal-refresh-preferred-${status}`;
            const localId = `normal-refresh-local-${status}`;
            const scope = { serverId: 'refresh-server', accountId: 'refresh-account' } as const;
            const otherScope = { serverId: 'other-server', accountId: 'other-account' } as const;
            const rawRecord = { role: 'user' as const, content: { type: 'text' as const, text: 'durable' }, meta: {} };
            storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
            (await savePendingOutboxMessage({
                sessionId, localId, createdAt: 1, text: 'durable', rawRecord,
                request: { v: 1, body: body(localId, 'durable') },
            }, scope));
            storage.getState().upsertPendingMessage(sessionId, {
                id: localId, localId, createdAt: 1, updatedAt: 1,
                source: 'server_pending', deliveryStatus: 'accepted', pendingOutboxScope: otherScope,
                text: 'initial collider', rawRecord,
            });
            (await replayPersistedPendingOutboxForSession(sessionId, scope));
            const preferredId = storage.getState().sessionPending[sessionId]?.messages.find((message) =>
                message.pendingOutboxScope?.accountId === scope.accountId)?.id;
            expect(preferredId).toBeTruthy();
            expect(preferredId).not.toBe(localId);
            storage.getState().removePendingMessage(sessionId, localId);

            await fetchAndApplyPendingMessagesV2({
                sessionId,
                encryption: await Encryption.create(new Uint8Array(32).fill(20)),
                outboxScope: scope,
                isOutboxScopeCurrent: () => true,
                request: async () => response(preferredId!, status, { text: `server ${status}` }),
            });

            const bucket = storage.getState().sessionPending[sessionId];
            const canonicalCollection = status === 'queued' ? bucket?.messages : bucket?.discarded;
            expect(canonicalCollection).toContainEqual(expect.objectContaining({
                id: preferredId,
                localId: preferredId,
                source: 'server_pending',
            }));
            const durableProjection = bucket?.messages.find((message) => message.localId === localId);
            expect(durableProjection).toMatchObject({
                source: 'local_outbound',
                pendingOutboxScope: scope,
                deliveryStatus: 'queued',
            });
            expect(durableProjection?.id).not.toBe(preferredId);
            expect((await loadPendingOutboxForSession(sessionId, scope))).toHaveLength(1);
        },
    );

    it('canonicalizes an existing queued projection from quarantined custody during refresh without replay', async () => {
        const sessionId = 'quarantined-custody-existing-projection';
        const localId = 'quarantined-existing';
        const scope = { serverId: 'quarantine-server', accountId: 'quarantine-account' } as const;
        const rawRecord = { role: 'user' as const, content: { type: 'text' as const, text: 'quarantined' }, meta: {} };
        (await savePendingOutboxMessage({
            sessionId, localId, createdAt: 1, text: 'quarantined', rawRecord,
            operation: 'future-operation' as never,
            request: { v: 1, body: body(localId, 'quarantined') },
        }, scope));
        storage.getState().upsertPendingMessage(sessionId, {
            id: localId, localId, createdAt: 1, updatedAt: 1,
            source: 'local_outbound', deliveryStatus: 'queued', sendState: 'unconfirmed',
            pendingOutboxScope: scope, pendingOutboxOperation: 'enqueue', text: 'quarantined', rawRecord,
        });

        await fetchAndApplyPendingMessagesV2({
            sessionId,
            encryption: await Encryption.create(new Uint8Array(32).fill(15)),
            outboxScope: scope,
            isOutboxScopeCurrent: () => true,
            request: async () => Response.json({ pending: [] }),
        });

        expect(storage.getState().sessionPending[sessionId]?.messages).toEqual([
            expect.objectContaining({
                localId,
                deliveryStatus: 'accepted',
                pendingDeliveryStatus: 'blocked',
                pendingDeliveryBlockedReasonRaw: 'unsupported_persisted_operation',
            }),
        ]);
        const quarantined = storage.getState().sessionPending[sessionId]?.messages[0];
        expect(quarantined?.sendState).toBeUndefined();
        expect(quarantined?.pendingOutboxOperation).toBeUndefined();
    });
});
