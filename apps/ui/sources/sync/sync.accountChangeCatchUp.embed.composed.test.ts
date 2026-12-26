// Load the Account fixture before modules that depend on its platform boundaries.
import { ACCOUNT_ID, type SyncAccountChangeCatchUpHarness, configureNextTestSocket, jsonResponse, sockets, kvStore, loadTestSync, currentAccountStoredContentCompatibilityFeaturesResponse } from './accountChangeCatchUpTestFixture';
import { describe, expect, it, vi } from 'vitest';
import { AccountApiTokenSelfV1Schema } from '@happier-dev/protocol/auth/accountApiTokens';
import { projectLegacySessionAccessCapabilitiesV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { renderHook } from '@/dev/testkit/hooks/renderHook';
import { TargetActionApprovalRequestV1Schema } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';

describe('sync AccountChange catch-up projection · embedded Sessions', () => {
    it('sends an awake encrypted Embed message and answers an Agent question using the frame Session key', async () => {
        vi.stubGlobal('window', { location: { pathname: '/embed/session/embed' }, localStorage: globalThis.localStorage,
            addEventListener: vi.fn(), removeEventListener: vi.fn() });
        await loadTestSync();
        const [{ createEmbedEncryption }, { createEmbedSessionRuntime }, { encodeBase64, decodeBase64 },
            { sealEncryptedDataKeyEnvelopeV1 }, { sync }, { storage }, { createSyncBackedSubmitPort },
            { submitUiSessionMessage }, { configureConnectedServerSocketBoundary }, { ACCOUNT_API_TOKEN_BEARER_V1_SOURCE },
            { InjectedAuthProvider }, { createElement }, { setRuntimeFetch, resetRuntimeFetch }] = await Promise.all([
            import('@/embed/encryption/createEmbedEncryption'), import('@/embed/runtime/createEmbedSessionRuntime'),
            import('@/encryption/base64'), import('@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1'),
            import('./syncEngine'), import('@/sync/domains/state/storage'), import('@/sync/domains/session/input/syncBackedSubmitPort'),
            import('./ops/actions/submitSessionMessage'), import('@/dev/testkit/harness/serverAccountConnectionHarness'),
            import('@happier-dev/protocol/auth/accountApiTokenFormatV1'), import('@/auth/context/AuthContext'),
            import('react'), import('@/sync/http/client'),
        ]);
        const endpointUrl = 'http://localhost:53288';
        const origin = 'http://localhost:5199';
        const sessionId = 'embed';
        const tokenId = '00000000-0000-4000-8000-000000000003';
        const token = `hap_v1_${tokenId}_${encodeBase64(new Uint8Array(32).fill(3), 'base64url')}`;
        expect(token).toMatch(new RegExp(`^${ACCOUNT_API_TOKEN_BEARER_V1_SOURCE}$`, 'u'));
        const frame = await createEmbedEncryption();
        const runtime = createEmbedSessionRuntime({ encryption: frame, endpointUrl });
        const host = await createEmbedEncryption();
        const dataKey = new Uint8Array(32).fill(19);
        await host.encryption.initializeSessions(new Map([[sessionId, dataKey]]));
        const cipher = host.encryption.getSessionEncryption(sessionId);
        if (!cipher) throw new Error('Expected the runner Session key');
        const sessionKey = encodeBase64(sealEncryptedDataKeyEnvelopeV1({
            purpose: 'session', suite: 'legacy', dataKey, recipientPublicKey: decodeBase64(frame.embedPublicKey, 'base64url'),
            randomBytes: n => new Uint8Array(n).fill(5),
        }), 'base64');
        const metadata = await cipher.encryptRaw({ v: 1 });
        const authorizations: string[] = [];
        const plaintextAction = vi.fn(() => jsonResponse({ v: 1, actionId: 'session.message.send',
            execution: { ok: false, errorCode: 'client_required', error: 'client_required' } }));
        const { createAppSessionTranscriptActions } = await import('@/components/sessions/transcript/source/appSessionTranscriptActions');
        const { socketRpcCodec } = await import('@happier-dev/sync-client');
        const { RPC_METHODS } = await import('@happier-dev/protocol/rpc');
        const received: unknown[] = [];
        const receivedAnswers: unknown[] = [];
        const answerMethod = `${sessionId}:${RPC_METHODS.SESSION_USER_ACTION_ANSWER}`;
        let answerResult: { ok: true } | { ok: false; errorCode: string; error: string } = { ok: true };
        const message = 'A private prompt from the Embed';
        configureNextTestSocket((socket) => {
            configureConnectedServerSocketBoundary(socket);
            vi.spyOn(socket, 'timeout').mockReturnValue(socket);
            vi.spyOn(socket, 'emitWithAck').mockImplementation(async (event, payload) => {
                if (event !== 'rpc-call') return { v: 1, ok: true, admittedSessionIds: [] };
                expect(payload.method).toBe(answerMethod);
                expect(typeof payload.params).toBe('string');
                const content = { mode: 'e2ee' as const, cipher };
                const { params, callId } = await socketRpcCodec.decodeRequestParams(content, payload.params, answerMethod);
                receivedAnswers.push(params);
                return { ok: true, result: await socketRpcCodec.encodeResponse(content, answerResult, callId) };
            });
        });
        const fetchHome = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
            const url = new URL(String(input));
            const authorization = new Headers(init?.headers).get('authorization');
            if (authorization) authorizations.push(authorization);
            switch (url.pathname) {
                case '/v1/features': {
                    const { capabilities } = await currentAccountStoredContentCompatibilityFeaturesResponse().json();
                    return jsonResponse({ features: {}, capabilities: {
                        ...capabilities, session: { pendingInput: { protocolVersion: 5 } },
                    } });
                }
                case '/v1/auth/api-tokens/self': return jsonResponse(AccountApiTokenSelfV1Schema.parse({
                    accountId: ACCOUNT_ID, accountEncryptionMode: 'e2ee', credentialId: tokenId,
                    parentTokenId: '00000000-0000-4000-8000-000000000002', expiresAt: null, embedConfig: null,
                    grant: { v: 1, actions: { families: ['messaging', 'session_transcripts'], ids: ['session.user_action.answer'] },
                        targets: { sessions: [sessionId], machines: [] }, approve: false, origins: [origin],
                        models: null, permissionModes: ['default'], create: null },
                }));
                case '/v2/cursor': return jsonResponse({ cursor: 9, changesFloor: 0 });
                case '/v2/changes': return jsonResponse({ changes: [], nextCursor: 9 });
                case '/v2/sessions/embed': return jsonResponse({ session: {
                    id: sessionId, createdAt: 1, updatedAt: 1, seq: 0, active: true, activeAt: Date.now(),
                    encryptionMode: 'e2ee', dataEncryptionKey: null, metadataLayoutVersion: 1, metadataVersion: 1,
                    metadata, agentStateVersion: 0, agentState: null, pendingCount: 0, pendingVersion: 1,
                    share: { accessLevel: 'edit', canApprovePermissions: false },
                    responsibleAccountId: null, responsibleAccount: null,
                    effectiveAccess: { v: 1, level: 'edit', sources: [],
                        capabilities: projectLegacySessionAccessCapabilitiesV1({ level: 'edit' }) },
                } });
                case '/v1/sessions/embed/turns': return jsonResponse({ v: 1, sessionId, updatedAt: 1, turns: [] });
                case '/v1/sessions/embed/messages': return jsonResponse({ messages: [], nextAfterSeq: null });
                case '/v2/sessions/embed/pending': {
                    if (init?.method !== 'POST') return jsonResponse({ pending: [], pendingVersion: 1 });
                    const write = JSON.parse(String(init.body));
                    expect(JSON.stringify(write)).not.toContain(message);
                    received.push(await cipher.decryptRaw(write.ciphertext));
                    return jsonResponse({ didWrite: true, requestedAction: write.requestedAction,
                        pending: { localId: write.localId }, pendingVersion: 2 });
                }
                case '/v1/actions/session.message.send': return plaintextAction();
                case '/v1/actions/session.user_action.answer': return jsonResponse({
                    v: 1, actionId: 'session.user_action.answer',
                    execution: { ok: false, errorCode: 'client_required', error: 'client_required' },
                });
                default: throw new Error(`Request escaped the frame: ${url.pathname}`);
            }
        });
        vi.stubGlobal('fetch', fetchHome);
        setRuntimeFetch(fetchHome);
        const auth = await renderHook(() => null, { wrapper: ({ children }) => createElement(InjectedAuthProvider,
            { credentials: { token }, children }) });
        try {
            await runtime.initialize({ sessionId, parentOrigin: origin,
                credential: { token, sessionKey, expiresAt: new Date(Date.now() + 900_000).toISOString() } });
            expect(runtime.getSnapshot().phase, JSON.stringify({
                error: runtime.getSnapshot().error,
                paths: fetchHome.mock.calls.map(([url]) => new URL(String(url)).pathname),
            })).toBe('ready');
            const session = storage.getState().sessions[sessionId];
            if (!session) throw new Error('Expected the frame Session');
            const receipt = await submitUiSessionMessage(createSyncBackedSubmitPort(sync), {
                sessionId, session, text: message, configuredMode: 'agent_queue', forceImmediate: true,
                resumeCapabilityOptions: {}, inheritSessionExecutionOptions: true, localId: 'embed-first-send',
            });
            expect(received, JSON.stringify({
                receipt, requests: fetchHome.mock.calls.map(([url, init]) => [String(url), init?.method]),
            })).toEqual([expect.objectContaining({ role: 'user', content: { type: 'text', text: message } })]);
            expect(receipt).toMatchObject({ persistence: 'pending', localId: 'embed-first-send',
                wake: { attempted: false, state: 'not_needed' } });
            expect(plaintextAction).not.toHaveBeenCalled();
            const actions = createAppSessionTranscriptActions(sessionId, endpointUrl);
            const answer = { id: 'question-1', turnId: 'turn-2', answers: { 'Which marker?': ['Pear'] } };
            await actions.answerUserAction(answer);
            expect(receivedAnswers).toEqual([expect.objectContaining({
                id: answer.id, turnId: answer.turnId, answers: answer.answers, approved: true,
            })]);
            expect(receivedAnswers[0]).not.toHaveProperty('requestCreatedAt');
            answerResult = { ok: false, errorCode: 'permission_request_not_found', error: 'permission_request_not_found' };
            await expect(actions.answerUserAction(answer)).rejects.toMatchObject({ code: answerResult.errorCode });
            expect(fetchHome.mock.calls.map(([url]) => new URL(String(url)).pathname)).not.toContain('/v1/actions/session.user_action.answer');
            expect(new Set(authorizations)).toEqual(new Set([`Bearer ${token}`]));
        } finally {
            await auth.unmount();
            runtime.dispose();
            resetRuntimeFetch();
            host.dispose();
            dataKey.fill(0);
        }
    });

    it.each([false, true])('repairs a missing embed cursor with a fresh detail acquisition (retired: %s)', async (retired) => {
        vi.stubGlobal('window', { location: { pathname: '/embed/session/embed' }, localStorage: globalThis.localStorage,
            addEventListener: vi.fn(), removeEventListener: vi.fn() });
        await loadTestSync();
        const { sync } = await import('./syncEngine');
        const owner = sync as unknown as SyncAccountChangeCatchUpHarness;
        const oldDetailStarted = createDeferred<void>();
        const oldDetail = createDeferred<void>();
        const freshDetail = createDeferred<void>();
        const freshDetailStarted = createDeferred<void>();
        let detailReads = 0;
        let cursorReads = 0;
        const detailSignals: AbortSignal[] = [];
        vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
            const url = new URL(String(input));
            if (url.pathname === '/v1/features') return currentAccountStoredContentCompatibilityFeaturesResponse();
            if (url.pathname === '/v2/cursor') {
                if (++cursorReads === 1) return new Response(null, { status: 503 });
                return jsonResponse({ cursor: 9, changesFloor: 0 });
            }
            if (url.pathname === '/v2/changes') return jsonResponse({ changes: [], nextCursor: 9 });
            if (url.pathname === '/v2/sessions/embed') {
                const read = ++detailReads;
                if (init?.signal) detailSignals.push(init.signal);
                const level = read === 1 ? 'view' : 'edit';
                const response = jsonResponse({ session: {
                    id: 'embed', createdAt: 1, updatedAt: read, seq: 0, active: false, activeAt: 0,
                    encryptionMode: 'plain', dataEncryptionKey: null, metadataLayoutVersion: 0,
                    metadataVersion: read, metadata: JSON.stringify({ path: '/hidden', host: 'hidden', name: 'Embedded' }),
                    agentStateVersion: 0, agentState: null, share: null,
                    responsibleAccountId: null, responsibleAccount: null,
                    effectiveAccess: { v: 1, level, sources: [],
                        capabilities: projectLegacySessionAccessCapabilitiesV1({ level }) },
                } });
                if (read === 1) oldDetailStarted.resolve();
                else freshDetailStarted.resolve();
                await (read === 1 ? oldDetail.promise : freshDetail.promise);
                return response;
            }
            if (url.pathname === '/v1/sessions/embed/turns') return jsonResponse({ v: 1, sessionId: 'embed', updatedAt: 1, turns: [] });
            if (url.pathname === '/v1/sessions/embed/messages') return jsonResponse({ messages: [], nextAfterSeq: null });
            if (url.pathname === '/v2/sessions/embed/pending') return jsonResponse({ pending: [], pendingVersion: 0 });
            throw new Error(`Account request escaped embed: ${url.pathname}`);
        }));
        const bootstrap = sync.create({ token: 'hap_v1_child' }, null, undefined, {
            scope: { kind: 'embedSession', sessionId: 'embed' }, accountId: ACCOUNT_ID,
            endpointUrl: 'http://localhost:53288', accountMode: 'plain', approvalGranted: false,
            isCurrent: () => true, onCredentialRejected: () => {},
        });
        void bootstrap.catch(() => {});
        let resumed: Promise<void> | undefined;
        try {
            await oldDetailStarted.promise;
            resumed = sync.resumeSync('socket-reconnect');
            void resumed.catch(() => {});
            await freshDetailStarted.promise;
            const { storage } = await import('./domains/state/storage');
            expect(detailSignals[0]?.aborted).toBe(true);
            expect(storage.getState().isDataReady).toBe(false);
            expect(owner.changesCursor).toBeNull();
            if (retired) {
                sync.disposeEmbedSession({ preserveSessionState: true });
                // The caller must settle without waiting for either HTTP response.
                await Promise.all([bootstrap, resumed]);
                expect(detailSignals[1]?.aborted).toBe(true);
                expect(storage.getState().sessions.embed).toBeUndefined();
                expect(storage.getState().isDataReady).toBe(false);
                expect(owner.changesCursor).toBeNull();
            } else {
                oldDetail.resolve();
                freshDetail.resolve();
                await Promise.all([bootstrap, resumed]);
                expect(storage.getState().sessions.embed?.access?.capabilities.submitAgentInput).toBe(true);
                expect(storage.getState().isDataReady).toBe(true);
                expect(owner.changesCursor).toBe('9');
            }
            expect(detailReads).toBe(2);
        } finally {
            oldDetail.resolve(); freshDetail.resolve();
            await Promise.allSettled([bootstrap, resumed]);
        }
    });

    it.each([true, false])('boots and renews the embed session with only its explicit child credential and session corridor (approve: %s)', async (approvalGranted) => {
        // The browser realm is a genuine boundary: capture its route before importing owners.
        vi.stubGlobal('window', { location: { pathname: '/embed/session/embed' }, localStorage: globalThis.localStorage,
            addEventListener: vi.fn(), removeEventListener: vi.fn() });
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const storedCredentialRead = vi.spyOn(TokenStorage, 'getCredentials');
        const scopedCredentialRead = vi.spyOn(TokenStorage, 'getCredentialsForServerUrl');
        await loadTestSync();
        const { sync } = await import('./syncEngine');
        const { apiSocket } = await import('@/sync/api/session/apiSocket');
        const apiRequest = vi.spyOn(apiSocket, 'request');
        const initialize = vi.spyOn(apiSocket, 'initialize');
        const paths: string[] = [];
        const changesAfter: string[] = [];
        let expectedToken = 'hap_v1_child';
        let accessLevel: 'view' | 'edit' = 'view';
        let credentialRejected = false;
        let approvalListReads = 0;
        let serveApprovalWake = false;
        let approvalWakeCursor = 9;
        const approvalDecisions: unknown[] = [];
        const onCredentialRejected = vi.fn();
        const self = AccountApiTokenSelfV1Schema.parse({
            accountId: ACCOUNT_ID, accountEncryptionMode: 'plain',
            credentialId: '00000000-0000-4000-8000-000000000001',
            parentTokenId: '00000000-0000-4000-8000-000000000002', expiresAt: null,
            grant: { v: 1, actions: { families: ['messaging', 'session_transcripts'], ids: [] },
                targets: { sessions: ['embed'], machines: [] }, approve: approvalGranted,
                origins: ['http://localhost:5199'], models: null, permissionModes: null, create: null },
            embedConfig: null,
        });
        const approval = TargetActionApprovalRequestV1Schema.parse({
            v: 1, kind: 'plugin_target_action', status: 'open', createdAtMs: 10, updatedAtMs: 11,
            createdBy: { surface: 'agent', sessionId: 'embed' }, requestedSurface: 'agent',
            qualifiedActionId: 'dev.leads-fixture/actions/update-stage', input: { leadId: 'verdant', stage: 'qualified' },
            sourceCustody: { kind: 'managed', immutableGenerationId: 'fixture-generation', installSource: 'npm' },
            policyFingerprint: 'a'.repeat(64), subjectFingerprint: 'b'.repeat(64), approvalInputCustody: 'live_only',
            replayPlacement: { serverId: 'daemon-local-profile', machineId: 'fixture-machine', defaultSessionId: 'embed' },
            summary: 'Update this lead’s stage?',
            executionOriginV1: { v: 1, authority: 'account_automation', surface: 'agent',
                caller: { kind: 'session', sessionId: 'embed', starterDepth: 0, turnDepth: 0 },
                accountId: ACCOUNT_ID, serverId: 'daemon-local-profile', machineId: 'fixture-machine', sessionId: 'embed',
                actionId: 'action.invoke', requestId: 'approval-request' },
        });
        const { projectApprovalRequestForPublicRead } = await import('@happier-dev/protocol/actions/actionApprovalPresentation');
        vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
            const url = new URL(String(input));
            paths.push(url.pathname);
            expect(new Headers(init?.headers).get('authorization')).toBe(
                url.pathname === '/v1/features' ? null : `Bearer ${expectedToken}`,
            );
            if (url.pathname === '/v1/auth/api-tokens/self') return jsonResponse(self);
            if (url.pathname === '/v1/features') return currentAccountStoredContentCompatibilityFeaturesResponse();
            if (url.pathname === '/v2/cursor') return credentialRejected
                ? new Response(null, { status: 401 }) : jsonResponse({ cursor: 8, changesFloor: 0 });
            if (url.pathname === '/v2/changes') {
                expect(url.searchParams.get('sessionId')).toBe('embed');
                changesAfter.push(url.searchParams.get('after') ?? '');
                return jsonResponse({
                    changes: serveApprovalWake
                        ? [{ cursor: approvalWakeCursor, kind: 'session', entityId: 'embed', changedAt: 12, hint: null }]
                        : [],
                    nextCursor: approvalWakeCursor,
                });
            }
            if (url.pathname === '/v2/sessions/embed') return jsonResponse({ session: {
                id: 'embed', createdAt: 1, updatedAt: 1, seq: 0, active: false, activeAt: 0,
                encryptionMode: 'plain', dataEncryptionKey: null, metadataLayoutVersion: 0,
                metadataVersion: 1, metadata: JSON.stringify({ path: '/hidden', host: 'hidden', name: 'Embedded' }),
                agentStateVersion: 0, agentState: null, share: null,
                responsibleAccountId: null, responsibleAccount: null,
                effectiveAccess: { v: 1, level: accessLevel, sources: [],
                    capabilities: projectLegacySessionAccessCapabilitiesV1({ level: accessLevel }) },
            } });
            if (url.pathname === '/v1/sessions/embed/turns') return jsonResponse({ v: 1, sessionId: 'embed', updatedAt: 1, turns: [] });
            if (url.pathname === '/v1/sessions/embed/messages') return jsonResponse({ messages: [], nextAfterSeq: null });
            if (url.pathname === '/v2/sessions/embed/pending') return jsonResponse({ pending: [], pendingVersion: 0 });
            if (url.pathname === '/v1/actions/approval.request.list') {
                approvalListReads += 1;
                if (!approvalGranted) return new Response(JSON.stringify({ error: 'credential_scope_denied' }), { status: 403 });
                return jsonResponse({
                v: 1, actionId: 'approval.request.list', execution: { ok: true, result: {
                    items: [{ artifactId: 'embed-approval', status: 'open', actionId: 'action.invoke',
                        summary: approval.summary, sessionId: 'embed', updatedAtMs: approval.updatedAtMs,
                        request: projectApprovalRequestForPublicRead(approval) }],
                    nextCursor: null, queryPlan: { kind: 'approval_artifact_header_scan', hydratedTranscripts: false },
                } },
                });
            }
            if (url.pathname === '/v1/actions/approval.request.decide') {
                approvalDecisions.push(JSON.parse(String(init?.body)));
                return jsonResponse({ v: 1, actionId: 'approval.request.decide', execution: { ok: true, result: {
                    artifactId: 'embed-approval', status: 'executed', execution: { executedAtMs: 12, ok: true },
                } } });
            }
            throw new Error(`Account request escaped embed: ${url.pathname}`);
        }));
        const { createEmbedEncryption } = await import('@/embed/encryption/createEmbedEncryption');
        const { createEmbedSessionRuntime } = await import('@/embed/runtime/createEmbedSessionRuntime');
        const runtime = createEmbedSessionRuntime({ encryption: await createEmbedEncryption(), endpointUrl: 'http://localhost:53288' });
        try {
        await runtime.initialize({ sessionId: 'embed', parentOrigin: 'http://localhost:5199', credential: {
            token: expectedToken, expiresAt: new Date(Date.now() + 900_000).toISOString(),
        } });
        expect(runtime.getSnapshot()).toMatchObject({ phase: 'ready', displayedSessionId: 'embed' });
        if (!approvalGranted) {
            const { captureLazyActionAccountContext } = await import('./ops/actions/actionAccountContext');
            const { ArtifactHttpHeaderReadV1Schema } = await import('@happier-dev/protocol/artifacts/artifactAccessV1');
            const { createPlainArtifactHttpFixture, projectArtifactBoundaryReadRow } = await import('@/dev/testkit/harness/artifactStoreBoundary');
            const title = 'Private title from the Account Artifact';
            const { body: _body, ...header } = projectArtifactBoundaryReadRow(createPlainArtifactHttpFixture({
                id: 'outside-embed-review', title, isDecrypted: true,
                header: { v: 1, kind: 'review.v1', title, reviewId: 'outside-embed-review' },
                headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
            }, 'another-account'));
            const admittedHeader = ArtifactHttpHeaderReadV1Schema.parse(header);
            const account = await captureLazyActionAccountContext('http://localhost:53288');
            try {
                await expect(account.openArtifactHeader(admittedHeader)).rejects.toMatchObject({
                    ok: false, errorCode: 'content_unavailable',
                });
            } finally { account.dispose(); }
        }
        if (approvalGranted) {
            // Readiness no longer waits for the independent approval inventory.
            // Its existing pushed owner must still publish the admitted card.
            const { storage } = await import('@/sync/domains/state/storage');
            await vi.waitFor(() => expect(storage.getState().artifacts['embed-approval']).toBeDefined());
        }
        expect(paths).toContain('/v2/sessions/embed');
        expect(paths).toContain('/v1/sessions/embed/messages');
        expect(paths).toContain('/v2/sessions/embed/pending');
        expect(paths.includes('/v1/actions/approval.request.list')).toBe(approvalGranted);
        expect(paths).not.toContain('/v1/actions/approval.request.get');
        expect(paths.every((path) => path.includes('/embed') || path.startsWith('/v1/actions/approval.request.')
            || path === '/v2/cursor' || path === '/v1/features' || path === '/v1/auth/api-tokens/self')).toBe(true);
        expect(storedCredentialRead).not.toHaveBeenCalled();
        expect(scopedCredentialRead).not.toHaveBeenCalled();
        expect(apiRequest).not.toHaveBeenCalled();
        expect(kvStore.size).toBe(0);
        const state = (await import('@/sync/domains/state/storage')).storage;
        const retainedTranscriptBeforeRenewal = state.getState().sessionMessages.embed;
        const retainedTurnsBeforeRenewal = state.getState().sessions.embed?.sessionTurns;
        expect(retainedTurnsBeforeRenewal).toBeDefined();
        expect(state.getState().isDataReady).toBe(true);
        if (approvalGranted) expect(state.getState().artifacts['embed-approval']).toMatchObject({
            title: approval.summary, sessions: ['embed'], header: { kind: 'target_action_approval.v1' },
        });
        else expect(state.getState().artifacts['embed-approval']).toBeUndefined();
        const { listOpenApprovalArtifactsForSession } = await import('./domains/artifacts/approvalArtifacts');
        const selected = listOpenApprovalArtifactsForSession(Object.values(state.getState().artifacts), {
            serverId: 'http://localhost:53288', sessionId: 'embed',
        });
        expect(selected.map(entry => entry.artifact.id)).toEqual(approvalGranted ? ['embed-approval'] : []);
        if (approvalGranted) {
            const { getCurrentAuth, setCurrentAuth } = await import('@/auth/context/currentAuth');
            const previousAuth = getCurrentAuth();
            const refuseCredentialMutation = async (): Promise<never> => { throw new Error('Injected credential'); };
            setCurrentAuth({ isAuthenticated: true, credentials: { token: expectedToken }, credentialAuthorityKind: 'api_token',
                login: refuseCredentialMutation, loginWithCredentials: refuseCredentialMutation, logout: refuseCredentialMutation,
                refreshFromActiveServer: async () => {} });
            let decisionHook: { unmount(): Promise<void> } | undefined;
            try {
                const { isApprovalReplayRouteUnavailable, useApprovalDecisionHandler } = await import('@/components/tools/shell/approvals/useApprovalDecisionHandler');
                expect(isApprovalReplayRouteUnavailable(approval)).toBe(false);
                const hook = await renderHook(() => useApprovalDecisionHandler(selected[0].artifact, selected[0].approval, 'embed', 'http://localhost:53288'));
                decisionHook = hook;
                await expect(hook.getCurrent()('approve')).resolves.toBe(true);
                expect(approvalDecisions).toEqual([{ v: 1, target: { kind: 'session', sessionId: 'embed' },
                    input: { artifactId: 'embed-approval', decision: 'approve' } }]);
            } finally { await decisionHook?.unmount(); setCurrentAuth(previousAuth); }
        }
        expect((sync as unknown as SyncAccountChangeCatchUpHarness).changesCursor).toBe('8');
        const initialContext = sync.getEmbedSessionRequestContext();
        paths.length = 0;
        expectedToken = 'hap_v1_renewed';
        accessLevel = 'edit';
        serveApprovalWake = true;
        await sync.create({ token: expectedToken }, null, undefined, {
            scope: { kind: 'embedSession', sessionId: 'embed' }, accountId: ACCOUNT_ID,
            endpointUrl: 'http://localhost:53288', accountMode: 'plain', approvalGranted, isCurrent: () => true, onCredentialRejected,
        });
        expect(paths).toContain('/v2/sessions/embed');
        expect(paths).toContain('/v2/changes');
        expect(changesAfter).toEqual(['8']);
        expect(paths).not.toContain('/v1/features/authenticated');
        expect(paths).not.toContain('/v2/cursor');
        expect(approvalListReads).toBe(approvalGranted ? 2 : 0);
        expect(state.getState().sessionMessages.embed).toBe(retainedTranscriptBeforeRenewal);
        expect(state.getState().sessions.embed?.sessionTurns).toBe(retainedTurnsBeforeRenewal);
        expect(state.getState().sessions.embed?.access?.capabilities.submitAgentInput).toBe(true);
        expect(initialize.mock.calls.map(([configuration]) => configuration.token))
            .toEqual(['hap_v1_child', 'hap_v1_renewed']);
        await expect(initialContext!.request('/v2/sessions/embed')).rejects.toMatchObject({ name: 'StaleServerGenerationError' });

        // An auth renewal with no exact Session/share row must not reread approvals.
        paths.length = 0;
        expectedToken = 'hap_v1_final';
        serveApprovalWake = false;
        await sync.create({ token: expectedToken }, null, undefined, {
            scope: { kind: 'embedSession', sessionId: 'embed' }, accountId: ACCOUNT_ID,
            endpointUrl: 'http://localhost:53288', accountMode: 'plain', approvalGranted, isCurrent: () => true, onCredentialRejected,
        });
        expect(changesAfter).toEqual(['8', '9']);
        expect(approvalListReads).toBe(approvalGranted ? 2 : 0);
        expect(paths).not.toContain('/v1/actions/approval.request.list');
        expect(paths).not.toContain('/v1/actions/approval.request.get');
        expect(initialize.mock.calls.map(([configuration]) => configuration.token))
            .toEqual(['hap_v1_child', 'hap_v1_renewed', 'hap_v1_final']);

        // Deliver the same content-free, credential-qualified Session wake the
        // Artifact writer publishes, through the real socket listener and feed.
        serveApprovalWake = true;
        approvalWakeCursor = 10;
        const approvalWake = sockets.at(-1)?.listenersAny()[0];
        expect(approvalWake).toBeDefined();
        approvalWake?.('update', { id: 'approval-wake', seq: 10, createdAt: 12,
            body: { t: 'account-change', changeKinds: ['session'], entityIds: ['embed'] } });
        await vi.waitFor(() => expect(changesAfter).toEqual(['8', '9', '9']));
        await vi.waitFor(() => expect(approvalListReads).toBe(approvalGranted ? 3 : 0));
        serveApprovalWake = false;

        if (approvalGranted) {
            await sync.create({ token: expectedToken }, null, undefined, {
                scope: { kind: 'embedSession', sessionId: 'embed' }, accountId: ACCOUNT_ID,
                endpointUrl: 'http://localhost:53288', accountMode: 'plain', approvalGranted: false,
                isCurrent: () => true, onCredentialRejected,
            });
            expect(state.getState().isDataReady).toBe(true);
            expect(state.getState().artifacts['embed-approval']).toBeUndefined();
            expect(state.getState().sessionMessages.embed).toBe(retainedTranscriptBeforeRenewal);
            expect(approvalListReads).toBe(3);
        }

        const onUpdate = sockets.at(-1)?.listenersAny()[0];
        const before = (await import('@/sync/domains/state/storage')).storage.getState().sessions.embed?.access;
        onUpdate?.('update', { id: 'u', seq: 1, createdAt: 2, body: { t: 'update-session', id: 'embed',
            access: { role: 'owner', capabilities: projectLegacySessionAccessCapabilitiesV1({ level: 'owner' }) } } });
        expect((await import('@/sync/domains/state/storage')).storage.getState().sessions.embed?.access).toEqual(before);
        const context = sync.getEmbedSessionRequestContext();
        expect(context).not.toBeNull();
        await expect(context!.request('/v2/sessions/another')).rejects.toThrow('outside the embed Session corridor');
        credentialRejected = true;
        expect((await context!.request('/v2/cursor')).status).toBe(401);
        expect(onCredentialRejected).toHaveBeenCalledOnce();
        const retainedSession = state.getState().sessions.embed;
        const retainedTranscript = state.getState().sessionMessages.embed;
        sync.disposeEmbedSession({ preserveSessionState: true });
        expect(state.getState().sessions.embed).toBe(retainedSession);
        expect(state.getState().sessionMessages.embed).toBe(retainedTranscript);
        await expect(context!.request('/v2/sessions/embed')).rejects.toMatchObject({ name: 'StaleServerGenerationError' });
        } finally { runtime.dispose(); }
    });
});
