import { createSessionDraftAccountStorageFixture } from '@/dev/testkit/fixtures/sessionDraftFixtures';
// Load the Account fixture before modules that depend on its platform boundaries.
import { ACCOUNT_ID, ACCOUNT_TOKEN, type SyncAccountChangeWakeSchedulingHarness, accountChangeWake, changesResponse, domainHttp, jsonResponse, kvStore, restoreTestAccount, sockets } from './accountChangeCatchUpTestFixture';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlainSessionCurrentProjectionRecordFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { projectLegacySessionAccessCapabilitiesV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { SESSION_DRAFT_V2_ROUTE_LIST } from '@happier-dev/protocol/drafts/sessionDraftsV2';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';

describe('sync AccountChange catch-up projection · Session drafts', () => {
    beforeEach(async ({ onTestFinished }) => {
        const { clearBrowserRecords } = await import('./domains/state/browserRecordStorage');
        onTestFinished(async () => {
            await clearBrowserRecords();
            kvStore.clear();
        });
    });

    it('recovers draft changes and persists the cursor across Account-change wakes without rereading 188 held drafts', async () => {
        const drafts = await import('./ops/sessionDrafts/sessionDraftRepository');
        const { createSessionDraftCipher } = await import('./encryption/sessionDraftEncryption');
        const { captureActiveServerAccountScopeLifetime, getActiveServerAccountScope } = await import('./domains/scope/activeServerAccountScope');
        const { SessionDraftReadRequestV2Schema, SessionDraftListRequestV2Schema, canonicalSessionDraftAddressV2 } = await import('@happier-dev/protocol/drafts/sessionDraftsV2');
        const paths: string[] = [];
        let sessionContextAvailable = false;
        let records: import('@happier-dev/protocol/drafts/sessionDraftsV2').SessionDraftRecordV2[] = [];
        await restoreTestAccount({ draftsEnabled: true, onRequest: path => paths.push(path),
            runtimeRequest: (path, init) => {
                if (path === SESSION_DRAFT_V2_ROUTE_LIST) {
                    const { after } = SessionDraftListRequestV2Schema.parse(JSON.parse(String(init?.body)));
                    return jsonResponse({ items: records.slice(after ? 100 : 0, after ? undefined : 100),
                        ...(!after && records.length > 100 ? { nextAfter: canonicalSessionDraftAddressV2(records[99]!.address) } : {}) });
                }
                if (path === '/v2/sessions/draft-context-recovery') return sessionContextAvailable
                    ? jsonResponse({ session: createPlainSessionCurrentProjectionRecordFixture({ id: 'draft-context-recovery' }) })
                    : Response.json({}, { status: 404 });
                if (path === '/v2/account/session-drafts/read') {
                    const { address } = SessionDraftReadRequestV2Schema.parse(JSON.parse(String(init?.body)));
                    const record = records.find(record => canonicalSessionDraftAddressV2(record.address) === canonicalSessionDraftAddressV2(address));
                    return jsonResponse(record ? { status: record.content === null ? 'deleted' : 'present', record } : { status: 'absent' });
                }
                return undefined;
            } });
        const scope = getActiveServerAccountScope();
        if (!scope) throw new Error('Expected restored draft Account');
        const values = new Map<string, string>();
        const cipher = createSessionDraftCipher({ accountStorage: createSessionDraftAccountStorageFixture('plain'),
            getSessionContext: () => ({ mode: 'plain' }), randomBytes: length => new Uint8Array(length) });
        const author = drafts.createSessionDraftRepository({ syncEnabled: false, cipher,
            storage: { getString: key => values.get(key), getAllKeys: () => [...values.keys()], set: (key, value) => values.set(key, value), delete: key => values.delete(key) } });
        records = await Promise.all(Array.from({ length: 188 }, async (_, index) => {
            const address = { kind: 'newSession' as const,
                draftId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}` };
            author.writeNewSessionDraft({ scope, draftId: address.draftId, materializationIntent: 'userEdit', patch: { text: `retained ${index}` } });
            return { address, revision: 1, content: await cipher.seal(address, author.getSessionDraftSnapshot(scope, address)!.document),
                createdAt: 1, updatedAt: 1 };
        }));
        await drafts.ensureSessionDraftRepositoryHydrated(scope);
        expect(drafts.listNewSessionDraftProjections(scope)).toHaveLength(188);
        const { sync } = await import('./syncEngine');
        const socket = sockets.at(-1);
        if (!socket) throw new Error('Expected focused Account transport');
        socket.connected = true;
        for (const listener of socket.listeners('connect')) listener();
        await sync.resumeSync('socket-reconnect');
        paths.length = 0;
        socket.connected = false;
        for (const listener of socket.listeners('disconnect')) listener('transport close');
        socket.connected = true;
        for (const listener of socket.listeners('connect')) listener();
        await sync.resumeSync('socket-reconnect');
        expect(paths.filter(path => path.includes('/session-drafts/'))).toEqual([]);
        expect(drafts.listNewSessionDraftProjections(scope)).toHaveLength(188);

        // A missed socket hint is still repaired by the durable cursor's exact read.
        const previous = records[0]!;
        if (previous.address.kind !== 'newSession') throw new Error('Expected New Session draft');
        author.writeNewSessionDraft({ scope, draftId: previous.address.draftId, materializationIntent: 'userEdit', patch: { text: 'edited on another device' } });
        records[0] = { ...previous, revision: 2, updatedAt: 2,
            content: await cipher.seal(previous.address, author.getSessionDraftSnapshot(scope, previous.address)!.document) };
        changesResponse.mockResolvedValue({ changes: [{ cursor: 1, kind: 'account',
            entityId: `session-draft:new-session/${previous.address.draftId}`, changedAt: 2,
            hint: { v: 2, sessionDraftV2: true, address: previous.address, revision: 2, status: 'present' },
        }], nextCursor: '1' });
        paths.length = 0;
        await sync.resumeSync('socket-reconnect');
        expect(paths.filter(path => path.includes('/session-drafts/'))).toEqual(['/v2/account/session-drafts/read']);
        expect(drafts.getSessionComposerDraftSnapshot(scope, previous.address)?.composer.text.value).toBe('edited on another device');

        // Ordinary Account-change wakes use the same persisted checkpoint owner.
        // A successful traversal must not restart at its old cursor on the next wake.
        const feed = records.map((record, index) => ({
            cursor: index + 2, kind: 'account' as const, changedAt: record.updatedAt,
            entityId: `session-draft:${canonicalSessionDraftAddressV2(record.address)}`,
            hint: { v: 2, sessionDraftV2: true, address: record.address, revision: record.revision, status: 'present' },
        }));
        const requestedCursors: number[] = [];
        changesResponse.mockImplementation(async ({ url }: { url: string }) => {
            const request = new URL(url);
            const after = Number(request.searchParams.get('after'));
            requestedCursors.push(after);
            return { changes: feed.filter(change => change.cursor > after), nextCursor: '189' };
        });
        paths.length = 0;
        const harness = sync as unknown as SyncAccountChangeWakeSchedulingHarness;
        const { loadChangesCursor } = await import('./domains/state/persistence');
        for (let wake = 0; wake < 6; wake += 1) {
            await harness.handleUpdate({ ...accountChangeWake(`held-drafts-${wake}`), seq: 189 });
            await harness.resumeInFlight;
            expect(harness.changesCursor).toBe('189');
            expect(loadChangesCursor(harness.getChangesCursorScope())).toBe('189');
        }
        expect(requestedCursors).toEqual([1]);
        expect(paths.filter(path => path.includes('/session-drafts/'))).toEqual([]);
        expect(drafts.getSessionComposerDraftSnapshot(scope, previous.address)?.composer.text.value).toBe('edited on another device');

        // One real revision advance reaches the same composer consumer once.
        author.writeNewSessionDraft({ scope, draftId: previous.address.draftId, materializationIntent: 'userEdit', patch: { text: 'advanced during Account wake' } });
        records[0] = { ...records[0]!, revision: 3, updatedAt: 3,
            content: await cipher.seal(previous.address, author.getSessionDraftSnapshot(scope, previous.address)!.document) };
        const advanced = { ...feed[0]!, cursor: 190, changedAt: 3, hint: { ...feed[0]!.hint, revision: 3 } };
        feed.push(advanced);
        changesResponse.mockClear();
        changesResponse.mockImplementation(async ({ url }: { url: string }) => ({
            changes: feed.filter(change => change.cursor > Number(new URL(url).searchParams.get('after'))), nextCursor: '190',
        }));
        await harness.handleUpdate({
            ...accountChangeWake('one-draft-advanced'), seq: 190,
            body: {
                t: 'account-change', changeKinds: ['account'], entityIds: [advanced.entityId],
                rows: { v: 1, after: 187, page: { changes: [advanced], nextCursor: 190 } },
            },
        });
        await harness.resumeInFlight;
        expect(paths.filter(path => path.includes('/session-drafts/'))).toEqual(['/v2/account/session-drafts/read']);
        expect(drafts.getSessionComposerDraftSnapshot(scope, previous.address)?.composer.text.value).toBe('advanced during Account wake');
        expect(loadChangesCursor(harness.getChangesCursorScope())).toBe('190');
        expect(changesResponse).not.toHaveBeenCalled();

        // A later wake withholds a feed row, so the durable feed must repair the gap.
        records[0] = { ...records[0]!, revision: 4, updatedAt: 4, content: null };
        const deleted = { ...advanced, cursor: 192, changedAt: 4,
            hint: { ...advanced.hint, revision: 4, status: 'deleted' } };
        feed.push({ ...feed[1]!, cursor: 191 }, deleted);
        changesResponse.mockImplementation(async ({ url }: { url: string }) => ({
            changes: feed.filter(change => change.cursor > Number(new URL(url).searchParams.get('after'))), nextCursor: '192',
        }));
        await harness.handleUpdate({
            ...accountChangeWake('one-draft-deleted-with-gap'), seq: 192,
            body: {
                t: 'account-change', changeKinds: ['account'], entityIds: [deleted.entityId],
                rows: { v: 1, after: 191, page: { changes: [deleted], nextCursor: 192 } },
            },
        });
        await harness.resumeInFlight;
        expect(changesResponse).toHaveBeenCalledOnce();
        expect(drafts.getSessionDraftSnapshot(scope, previous.address)).toBeNull();
        expect(loadChangesCursor(harness.getChangesCursorScope())).toBe('192');

        // An incomplete snapshot retains its reconnect recovery until the
        // Session's independently admitted encryption context becomes available.
        const sessionAddress = { kind: 'session' as const, sessionId: 'draft-context-recovery' };
        author.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'recover when its Session is readable' } });
        records.push({ address: sessionAddress, revision: 1, createdAt: 1, updatedAt: 1,
            content: await cipher.seal(sessionAddress, author.getSessionDraftSnapshot(scope, sessionAddress)!.document) });
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Expected an active draft Account');
        changesResponse.mockResolvedValue({ changes: [], nextCursor: '192' });
        await sync.resumeSync('manual');
        expect(drafts.getSessionDraftSnapshot(scope, sessionAddress)).toBeNull();
        sessionContextAvailable = true;
        paths.length = 0;
        await sync.resumeSync('socket-reconnect');
        await sync.prepareSessionDraftSurface(lifetime, [sessionAddress]);
        expect(paths.filter(path => path.includes('/session-drafts/'))).toEqual(['/v2/account/session-drafts/read']);
        expect(drafts.getSessionComposerDraftSnapshot(scope, sessionAddress)?.composer.text.value).toBe('recover when its Session is readable');
        paths.length = 0;
        vi.useFakeTimers();
        try {
            await vi.advanceTimersByTimeAsync(180_000);
            expect(paths.filter(path => path.includes('/session-drafts/'))).toEqual([]);
            expect(drafts.listNewSessionDraftProjections(scope)).toHaveLength(187);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each([
        { name: 'present', status: 'present', revision: 0 },
        { name: 'malformed', status: 'malformed', revision: 0 },
        { name: 'absent', status: 'absent', revision: 0 },
        { name: 'deleted', status: 'deleted', revision: 0 },
        { name: 'deletion exact read absent', status: 'present', revision: 1, deletionReadStatus: 'absent' },
        { name: 'deletion exact read deleted', status: 'present', revision: 1, deletionReadStatus: 'deleted' },
    ] as const)('materializes a cold Session draft without transcript or Account collection reads ($name)', async scenario => {
        const { name, status, revision } = scenario;
        const { Encryption } = await import('./encryption/encryption');
        const { decodeBase64, encodeBase64 } = await import('@happier-dev/protocol/crypto/base64');
        const { createSessionDraftCipher } = await import('./encryption/sessionDraftEncryption');
        const { createSessionDraftRepository, getSessionComposerDraftSnapshot, getSessionDraftSnapshot } = await import('./ops/sessionDrafts/sessionDraftRepository');
        const { SESSION_DRAFT_V2_ROUTE_READ } = await import('@happier-dev/protocol/drafts/sessionDraftsV2');
        const { SessionCurrentProjectionRecordV1Schema } = await import('@happier-dev/protocol/sessions/listing/response');
        const { storage } = await import('./domains/state/storage');
        const { getActiveServerAccountScope } = await import('./domains/scope/activeServerAccountScope');
        const { createSessionListRenderableSessionFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
        const secret = new Uint8Array(32).fill(42);
        const authorEncryption = await Encryption.create(secret);
        const address = { kind: 'session' as const, sessionId: `cold-draft-session-${name.replaceAll(' ', '-')}` };
        await authorEncryption.initializeSessions(new Map([[address.sessionId, null]]));
        const sessionEncryption = authorEncryption.getSessionEncryption(address.sessionId)!;
        const cipher = createSessionDraftCipher({ accountStorage: createSessionDraftAccountStorageFixture('e2ee', { type: 'legacy', secret }),
            getSessionContext: () => ({ mode: 'e2ee', encryption: sessionEncryption }), randomBytes: length => new Uint8Array(length) });
        const values = new Map<string, string>();
        const author = createSessionDraftRepository({ cipher, syncEnabled: false,
            storage: { getString: key => values.get(key), getAllKeys: () => [...values.keys()], set: (key, value) => values.set(key, value), delete: key => values.delete(key) } });
        const paths: string[] = [];
        await restoreTestAccount({ credentials: { token: ACCOUNT_TOKEN, secret: encodeBase64(secret, 'base64url') },
            accountMode: 'e2ee', draftsEnabled: true, onRequest: path => paths.push(path) });
        const scope = getActiveServerAccountScope();
        if (!scope) throw new Error('Restoration must establish the Account scope');
        const { sync } = await import('./syncEngine');
        const syncHarness = sync as unknown as SyncAccountChangeWakeSchedulingHarness & {
            encryption: Awaited<ReturnType<typeof Encryption.create>>;
            ensureSessionDraftRepositoryRuntimeReady(): Promise<void>;
        };
        // Complete the real Account draft bootstrap before measuring one change page.
        await syncHarness.ensureSessionDraftRepositoryRuntimeReady();
        storage.getState().applyServerScopedSessionListRows(scope.serverId, [createSessionListRenderableSessionFixture({
            id: address.sessionId, encryptionMode: 'e2ee',
        })], { source: 'ordinary', mode: 'append' });
        expect(storage.getState().sessions[address.sessionId]).toBeUndefined();
        // Keep the reader cold: only the remote author has the Session cipher.
        // Catch-up must acquire its exact encryption context without full hydration.
        expect(syncHarness.encryption.getSessionEncryption(address.sessionId)).toBeNull();
        author.writeExistingSessionDraft({ scope, sessionId: address.sessionId, patch: { text: 'retained draft' } });
        const document = author.getSessionDraftSnapshot(scope, address)!.document;
        const content = await cipher.seal(address, document);
        if (content.t !== 'encrypted') throw new Error('The E2EE Session fixture must seal encrypted content');
        const tamperedBytes = decodeBase64(content.c);
        tamperedBytes[tamperedBytes.length - 1] ^= 1;
        const tamperedContent = { ...content, c: encodeBase64(tamperedBytes) };
        const sessionRecord = SessionCurrentProjectionRecordV1Schema.parse({
            id: address.sessionId, seq: 0, createdAt: 1, updatedAt: 1, active: false, activeAt: 0,
            encryptionMode: 'e2ee', dataEncryptionKey: null, metadataLayoutVersion: 0,
            metadataVersion: 1, metadata: await sessionEncryption.encryptRaw({ path: '/fixture', host: 'fixture' }),
            agentStateVersion: 0, agentState: null, share: null, responsibleAccountId: null, responsibleAccount: null,
            effectiveAccess: { v: 1, level: 'owner', sources: [{ kind: 'owner' }],
                capabilities: projectLegacySessionAccessCapabilitiesV1({ level: 'owner' }) },
        });
        let deletionReadStatus: 'absent' | 'deleted' | undefined;
        domainHttp.mockImplementation(async ({ url }) => {
            const path = new URL(url).pathname;
            if (path === SESSION_DRAFT_V2_ROUTE_READ) {
                if (deletionReadStatus === 'absent') return jsonResponse({ status: 'absent' });
                if (deletionReadStatus === 'deleted') return jsonResponse({
                    status: 'deleted', record: { address, revision: 2, createdAt: 1, updatedAt: 2, content: null },
                });
                return jsonResponse(status === 'absent' ? { status } : {
                    status: status === 'malformed' ? 'present' : status,
                    record: { address, revision, createdAt: 1, updatedAt: 1,
                        content: status === 'deleted' ? null : status === 'malformed' ? tamperedContent : content },
                });
            }
            if (path === `/v2/sessions/${address.sessionId}`) return jsonResponse({ session: sessionRecord });
            return Response.json({}, { status: 404 });
        });
        const entityId = `session-draft:session/${address.sessionId}`;
        changesResponse.mockResolvedValue({ changes: [{ cursor: 1, kind: 'account',
            entityId, changedAt: 1,
            hint: { v: 1, sessionDraft: true, address, revision, status: status === 'deleted' ? 'deleted' : 'present' },
        }], nextCursor: '1' });
        paths.length = 0;
        changesResponse.mockClear();
        const previousCursor = syncHarness.changesCursor;
        await syncHarness.resumeViaChanges({ accountId: ACCOUNT_ID });
        expect(changesResponse).toHaveBeenCalledOnce();
        if (status === 'malformed') {
            expect(syncHarness.changesCursor).toBe(previousCursor);
            expect(getSessionDraftSnapshot(scope, address)).toBeNull();
        } else {
            expect(syncHarness.changesCursor).toBe('1');
            if (status === 'present') expect(getSessionDraftSnapshot(scope, address)).toMatchObject({
                status: 'clean', document: { composer: { text: { value: 'retained draft' } } },
            });
            else expect(getSessionDraftSnapshot(scope, address)).toBeNull();
        }
        expect(paths.filter(path => path === SESSION_DRAFT_V2_ROUTE_READ)).toHaveLength(1);
        expect(paths.filter(path => path === `/v2/sessions/${address.sessionId}`)).toHaveLength(status === 'present' || status === 'malformed' ? 1 : 0);
        expect(paths.every(path => ['/v2/changes', SESSION_DRAFT_V2_ROUTE_READ, `/v2/sessions/${address.sessionId}`].includes(path))).toBe(true);
        expect(storage.getState().sessionMessages[address.sessionId]?.isLoaded).not.toBe(true);

        if ('deletionReadStatus' in scenario) {
            expect(getSessionComposerDraftSnapshot(scope, address)?.composer.text.value).toBe('retained draft');
            deletionReadStatus = scenario.deletionReadStatus;
            paths.length = 0;
            changesResponse.mockClear();
            const deletion = {
                cursor: 2, kind: 'account', entityId, changedAt: 2,
                hint: { v: 2, sessionDraftV2: true, address, revision: 2, status: 'deleted' },
            };
            await syncHarness.handleUpdate({
                ...accountChangeWake('cold-draft-deleted'), seq: 2,
                body: {
                    t: 'account-change', changeKinds: ['account'], entityIds: [entityId],
                    rows: { v: 1, after: 1, page: { changes: [deletion], nextCursor: 2 } },
                },
            });
            await syncHarness.resumeInFlight;
            expect(getSessionDraftSnapshot(scope, address)).toBeNull();
            expect(getSessionComposerDraftSnapshot(scope, address)).toBeNull();
            expect(syncHarness.changesCursor).toBe('2');
            const { loadChangesCursor } = await import('./domains/state/persistence');
            expect(loadChangesCursor(syncHarness.getChangesCursorScope())).toBe('2');
            expect(paths.filter(path => path === SESSION_DRAFT_V2_ROUTE_READ)).toHaveLength(1);
            expect(changesResponse).not.toHaveBeenCalled();
        }
    });
});
