import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import tweetnacl from 'tweetnacl';
import { createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { createPlainSessionCurrentProjectionRecordFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { readTransientAvailabilityFailure } from '@/utils/errors/transientAvailability';
import { sealSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { AES256Encryption } from '@/sync/encryption/encryptor';
import { createDataKeyAccountEncryptionCurrentnessFixture, createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';

// Transform the real, shared runtime once during collection rather than inside
// the first transport assertion's deadline. setup() installs each HTTP answer.
import './sessionAccessApi';
import './sessionPublicVisualNetworkConsequence';
import '@/sync/ops/actions/defaultActionExecutor';

const MANAGER_CONTENT_KEYS = tweetnacl.box.keyPair();

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    // The shared setup clears persisted boundaries; setup() rebinds this case's
    // Account and HTTP boundary. Reloading the real runtime graph per case
    // duplicates its large schema/module graph and exhausts the worker heap.
});

async function setup(options?: Readonly<{ accountEncryption?: 'plain' | 'e2ee'; homeId?: string; contentRoot?: Uint8Array }>) {
    vi.stubEnv('EXPO_PUBLIC_HAPPY_STORAGE_SCOPE', `follow-${crypto.randomUUID()}`);
    const { upsertAndActivateServer } = await import('@/sync/domains/server/serverRuntime');
    const { upsertServerProfile, setServerProfileIdentityForUrl, resolveServerProfileScopeId } = await import('@/sync/domains/server/serverProfiles');
    const active = await upsertAndActivateServer({ serverUrl: 'https://active.example', name: 'Active' });
    // Each case is its own Home: the per-Home Account encryption owner (3b75c5855f) is shared by every reader of
    // one Home credential, so a reused Home would carry earlier cases' opened Session readers into this one.
    const targetUrl = `https://target-${crypto.randomUUID()}.example`;
    const profile = await upsertServerProfile({ serverUrl: targetUrl, name: 'Target' });
    const target = (options?.homeId && await setServerProfileIdentityForUrl(targetUrl, options.homeId)) || profile;
    const { storage } = await import('@/sync/domains/state/storageStore');
    storage.getState().activateProfileScope({ serverId: active.id, accountId: 'active-account' });
    const scopeServerId = resolveServerProfileScopeId(target);
    storage.setState({ settingsScope: { serverId: scopeServerId, accountId: 'target-account' } });
    const token = (sub: string) => `e30.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.signature`;
    const { TokenStorage } = await import('@/auth/storage/tokenStorage');
    const { encodeBase64 } = await import('@/encryption/base64');
    // Persistent credentials and the network are the only replaced boundaries.
    const credentials = vi.spyOn(TokenStorage, 'getCredentialsForServerUrl').mockImplementation(async (url) => ({
        token: token(url === targetUrl ? 'target-account' : 'active-account'),
        ...(options?.accountEncryption === 'e2ee' ? {
            encryption: {
                publicKey: encodeBase64(MANAGER_CONTENT_KEYS.publicKey, 'base64'),
                machineKey: encodeBase64(MANAGER_CONTENT_KEYS.secretKey, 'base64'),
                ...(options.contentRoot ? { contentRoot: encodeBase64(options.contentRoot, 'base64') } : {}),
            },
        } : {}),
    }));
    const request = vi.fn(async (url: string, _init?: RequestInit): Promise<Response> => {
        const path = new URL(url).pathname;
        if (path.includes('/v1/account/encryption')) return new Response(JSON.stringify({ mode: 'plain', updatedAt: 1 }), { status: 200 });
        return new Response(JSON.stringify({ sources: [] }), { status: 200 });
    });
    const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
    setRuntimeFetch(createSessionReadBatchFetchBoundary(async (url, init) => {
        const path = new URL(String(url)).pathname;
        if (path === '/v1/auth/ping') return new Response('{}', { status: 200 });
        // Current-layout owner metadata uses the currentness route, independently
        // of the mode-only route the per-case grant boundary exercises.
        if (path === '/v1/account/encryption/currentness') return Response.json(options?.accountEncryption === 'e2ee'
            ? createDataKeyAccountEncryptionCurrentnessFixture({ machineKey: MANAGER_CONTENT_KEYS.secretKey, publicKey: MANAGER_CONTENT_KEYS.publicKey })
            : createPlainAccountEncryptionCurrentnessFixture());
        // The shared Action front door reads the Account's own settings before it
        // dispatches. That is front-door lifecycle, not this transport's contract,
        // so it is answered here rather than in every per-test route table.
        if (path === '/v2/account/settings') return new Response(JSON.stringify({ content: null, version: 0 }));
        return request(String(url), init);
    }));
    const currentSession = createPlainSessionCurrentProjectionRecordFixture({ metadata: null });
    if (currentSession.ownerMetadata?.t !== 'plain') throw new Error('Expected the canonical owner fixture');
    const ownerMetadata = options?.accountEncryption === 'e2ee' ? sealSessionOwnerMetadataEnvelopeV1({
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
        material: { type: 'dataKey', machineKey: MANAGER_CONTENT_KEYS.secretKey },
        ownerMetadata: currentSession.ownerMetadata.v, randomBytes: tweetnacl.randomBytes,
    }) : currentSession.ownerMetadata;
    const [encryptedShared] = options?.accountEncryption === 'e2ee'
        ? await new AES256Encryption(new Uint8Array(32).fill(11)).encrypt([{ v: 1 }]) : [];
    const sharedMetadata = encryptedShared ? encodeBase64(encryptedShared, 'base64') : currentSession.metadata;
    return { target, scopeServerId, targetUrl, request, credentials, token, storage, active, TokenStorage, ownerMetadata, sharedMetadata };
}

describe('Session access exact Account transport', () => {
    it('opens an exact transferable Session key on the interactive worker for sharing', async () => {
        const { Encryption } = await import('@/sync/encryption/encryption');
        const { createFakeCryptoWorker } = await import('@/sync/encryption/nativeCryptoWorker/fakeCryptoWorker');
        const { readTransferableSessionDataKey } = await import('@/sync/encryption/readTransferableSessionDataKey');
        const { encodeBase64 } = await import('@/encryption/base64');
        const encryption = await Encryption.create(new Uint8Array(32).fill(87));
        const expected = new Uint8Array(32).fill(88);
        const callerDataKeyEnvelope = encodeBase64(await encryption.encryptEncryptionKey(expected, { suite: 'legacy', purpose: 'session' }), 'base64');
        const [sharedMetadata] = await new AES256Encryption(expected).encrypt([{ v: 1 }]);
        const session = { dataEncryptionKey: callerDataKeyEnvelope, metadataLayoutVersion: 1, metadata: encodeBase64(sharedMetadata!, 'base64') };
        const worker = createFakeCryptoWorker();
        const openings: Array<{ workClass: string; count: number }> = [];
        encryption.configureNativeCryptoWorker({ worker: { ...worker,
            decryptDataKeyEnvelopeV1: async request => {
                openings.push({ workClass: request.workClass ?? 'bulk', count: request.items.length });
                return worker.decryptDataKeyEnvelopeV1(request);
            },
        }, routing: { mode: 'auto', minPayloadBytes: 0 } });
        await expect(readTransferableSessionDataKey({ encryption, session })).resolves.toEqual(expected);
        expect(openings).toEqual([{ workClass: 'interactive', count: 1 }]);
    });
    it.each([true, false])('presents only a confirmed rollback without replaying the physical mutation (strict=%s)', async (strict) => {
        const env = await setup();
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        const { presentSessionAccessFailure } = await import('@/components/sessions/access/presentSessionAccessFailure');
        // Global storage refusals include statusCode; the protocol owns strict admission.
        env.request.mockImplementation(async () => Response.json({
            error: 'database_transaction_conflict_exhausted', ...(strict ? { statusCode: 503 } : {}),
        }, { status: 503 }));
        const error = await executeSessionAccessHttpAction({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            availability: 'available', actionId: 'session.public_link.remove', input: { sessionId: 'same' },
        }).catch((error: unknown) => error);
        expect(presentSessionAccessFailure(error, { outcomeUnknown: true })).toMatchObject({
            code: strict ? 'database_transaction_conflict_exhausted' : 'session_access_request_failed',
            retryable: true,
        });
        expect(env.request.mock.calls).toHaveLength(1);
    });

    it.each([
        { payload: { error: 'credential_scope_denied' }, code: 'credential_scope_denied' },
        { payload: { error: 'credential_scope_denied', unexpected: true }, code: 'session_access_request_failed' },
    ])('preserves only the strict scope refusal across access and responsibility: $code', async ({ payload, code }) => {
        const env = await setup();
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        env.request.mockImplementation(async () => Response.json(payload, { status: 403 }));
        for (const [actionId, input] of [
            ['session.access.grants.list', { sessionId: 'same' }],
            ['session.responsibility.candidates.list', { sessionId: 'same', purpose: 'assignment' }],
            ['session.responsibility.set', { sessionId: 'same', responsibleAccountId: null }],
            ['session.public_link.get', { sessionId: 'same' }],
        ] as const) {
            await expect(executeSessionAccessHttpAction({ scope: { serverId: env.target.id, accountId: 'target-account' },
                availability: 'available', actionId, input })).rejects.toMatchObject({ code, status: 403 });
        }
    });

    it('reads the full admitted public visual network consequence across pages, not Board inventory', async () => {
        const env = await setup();
        const { createSessionAccessClient } = await import('./sessionAccessApi');
        const revision = 'ssr1.AAAACHN5c3JlY18xAAAAAQ';
        const item = { v: 1, destination: 'transcript', title: 'HTML', frame: 'card', height: { mode: 'auto', fallback: 'regular' },
            source: { kind: 'hostedHtml', source: { v: 1, entrypoint: 'index.html', files: {
                'index.html': { mime: 'text/html', contentBase64: 'PGgxPkhlbGxvPC9oMT4=' },
            } }, requestedCapabilities: { network: 'open', networkOrigins: [] } } };
        const rawCall = { role: 'agent', content: { type: 'codex', data: { type: 'tool-call', callId: 'call', name: 'session_board_item_upsert',
            input: { sessionId: 'same', itemId: 'visual', expectedItemRevision: null, destination: 'transcript', item }, id: 'call' } } };
        const rawResult = { role: 'agent', content: { type: 'codex', data: { type: 'tool-call-result', callId: 'call', id: 'answer', isError: false,
            output: JSON.stringify({ v: 1, serverId: env.target.id, sessionId: 'same', destination: null, itemDestination: 'transcript',
                result: { operation: 'upsert_item', itemId: 'visual', outcome: 'created', itemRevision: revision } }) } } };
        const reference = { v: 1, references: [{ v: 1, itemId: 'visual', itemRevision: revision,
            sourceAddress: { serverId: env.target.id, sessionId: 'same' } }] };
        let complete = true;
        let referencesAvailable = true;
        let visualAdmitted = true;
        let recordRevision = revision;
        let storedItem: unknown = item;
        let repeated = false;
        let repeatedRevision = revision;
        let repeatedItemId = 'visual';
        let repeatedItemCount = 1;
        let activeRecordReads = 0;
        let maximumActiveRecordReads = 0;
        let firstRecordResponse: (() => Response) | undefined;
        let mode: 'plain' | 'encrypted' = 'plain';
        let current = true;
        env.request.mockImplementation(async (url) => {
            const address = new URL(url);
            if (address.pathname.includes('/account/encryption')) return new Response(JSON.stringify({ mode: 'plain', updatedAt: 1 }));
            if (address.pathname === '/v2/sessions/same') return new Response(JSON.stringify({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 2, active: true, activeAt: 2,
                encryptionMode: 'plain', dataEncryptionKey: null, metadataVersion: 1, metadata: '{}',
                agentStateVersion: 1, agentState: null, share: null,
                effectiveAccess: { v: 1, level: 'owner', sources: [{ kind: 'owner' }], capabilities: {
                    readTranscript: true, submitAgentInput: true, editSessionRecords: true, approveRuntimePermissions: true,
                    manageAccess: true, managePermissionDelegation: true, managePublicLink: true, archiveSession: true,
                    renameSession: true, assignResponsibility: true, stopSession: true, deleteSession: true,
                } },
            } }));
            if (address.pathname.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (address.pathname.endsWith('/messages')) {
                const older = address.searchParams.has('beforeSeq');
                return new Response(JSON.stringify({ messages: [{ id: older ? 'call-message' : 'answer-message', seq: older ? 1 : 2,
                    localId: null, createdAt: 1, content: mode === 'plain' ? { t: 'plain', v: older ? rawCall : rawResult } : { t: 'encrypted', c: 'unopenable' },
                    ...(referencesAvailable ? { surfaceItemReference: older || !visualAdmitted ? null : reference } : {}) },
                    ...(!older && repeated ? Array.from({ length: repeatedItemCount }, (_, index) => {
                        const itemId = index === 0 ? repeatedItemId : `${repeatedItemId}-${index}`;
                        const callId = `repeat-${index}`;
                        return [
                        { id: `${callId}-call`, seq: 3 + index * 2, createdAt: 1, surfaceItemReference: null, content: { t: 'plain', v: { ...rawCall, content: {
                            ...rawCall.content, data: { ...rawCall.content.data, callId, id: callId,
                                input: { ...rawCall.content.data.input, itemId,
                                    expectedItemRevision: repeatedRevision === revision ? null : revision } } } } } },
                        { id: `${callId}-answer`, seq: 4 + index * 2, createdAt: 1, surfaceItemReference: {
                            ...reference, references: [{ ...reference.references[0], itemId, itemRevision: repeatedRevision }] },
                            content: { t: 'plain', v: { ...rawResult, content: { ...rawResult.content,
                                data: { ...rawResult.content.data, callId, id: `${callId}-answer`, output: JSON.stringify({
                                    v: 1, serverId: env.target.id, sessionId: 'same', destination: null, itemDestination: 'transcript',
                                    result: { operation: 'upsert_item', itemId, outcome: repeatedRevision === revision ? 'created' : 'updated',
                                        itemRevision: repeatedRevision } }) } } } } },
                        ];
                    }).flat() : [])],
                    ...(older ? { hasMore: complete ? false : undefined, nextBeforeSeq: null } : { hasMore: true, nextBeforeSeq: 2 }) }));
            }
            if (address.pathname.endsWith('/system-records/record')) {
                activeRecordReads++;
                maximumActiveRecordReads = Math.max(maximumActiveRecordReads, activeRecordReads);
                // HTTP is the genuine async boundary: observe overlapping exact reads without replacing Board logic.
                await Promise.resolve();
                activeRecordReads--;
                const localId = address.searchParams.get('localId');
                if (localId === 'visual' && firstRecordResponse) return firstRecordResponse();
                return new Response(JSON.stringify({ record: {
                    id: `row-${localId}`, revision: recordRevision, address: { owner: 'host', namespace: 'surface', kind: 'item.v1', localId },
                    content: { t: 'plain', v: storedItem }, createdAt: '2026-09-05T00:00:00.000Z', updatedAt: '2026-09-05T00:00:00.000Z',
                } }));
            }
            throw new Error(`Unexpected public consequence request ${address.pathname}`);
        });
        const client = createSessionAccessClient({ scope: { serverId: env.target.id, accountId: 'target-account' },
            sessionId: 'same', availability: 'unavailable', isCurrent: () => current });
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'ready', visualCount: 1, networkVisualCount: 1,
            policies: [{ network: 'open', networkOrigins: [] }] });
        const messageReads = env.request.mock.calls.filter(([url]) => new URL(url).pathname.endsWith('/messages'));
        expect(messageReads.map(([url]) => new URL(url).searchParams.get('beforeSeq'))).toEqual([null, '2']);
        expect(messageReads.every(([url]) => new URL(url).searchParams.get('projection') === 'externalShareableV1'
            && new URL(url).searchParams.get('scope') === 'main')).toBe(true);
        expect(env.request.mock.calls.filter(([url]) => url.includes('/system-records')).every(([url]) => new URL(url).searchParams.get('localId') === 'visual')).toBe(true);
        visualAdmitted = false;
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'ready', visualCount: 0, networkVisualCount: 0, policies: [] });
        visualAdmitted = true;
        repeated = true;
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toMatchObject({ status: 'ready', visualCount: 2, networkVisualCount: 2 });
        repeatedItemId = 'second-visual';
        maximumActiveRecordReads = 0;
        env.request.mockClear();
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'ready', visualCount: 2, networkVisualCount: 2,
            policies: [{ network: 'open', networkOrigins: [] }] });
        const distinctReads = env.request.mock.calls.filter(([url]) => new URL(url).pathname.endsWith('/system-records/record'));
        expect(distinctReads.map(([url]) => new URL(url).searchParams.get('localId')).sort()).toEqual(['second-visual', 'visual']);
        expect(maximumActiveRecordReads).toBe(2);
        // A full transcript can exceed one Board Action: use its actual bound and retain every visual.
        const { SESSION_BOARD_GET_MAX_LIMIT_V1 } = await import('@happier-dev/protocol/sessions/board/actions');
        repeatedItemCount = SESSION_BOARD_GET_MAX_LIMIT_V1 + 1;
        maximumActiveRecordReads = 0;
        env.request.mockClear();
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'ready',
            visualCount: repeatedItemCount + 1, networkVisualCount: repeatedItemCount + 1,
            policies: [{ network: 'open', networkOrigins: [] }] });
        expect(env.request.mock.calls.filter(([url]) => new URL(url).pathname.endsWith('/system-records/record'))).toHaveLength(repeatedItemCount + 1);
        expect(maximumActiveRecordReads).toBe(SESSION_BOARD_GET_MAX_LIMIT_V1);
        repeatedItemCount = 1;
        repeatedItemId = 'visual';
        // Historical acknowledgements point to the current content of this durable record.
        recordRevision = repeatedRevision = 'ssr1.AAAACHN5c3JlY18xAAAAAg';
        env.request.mockClear();
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'ready', visualCount: 2, networkVisualCount: 2,
            policies: [{ network: 'open', networkOrigins: [] }] });
        expect(env.request.mock.calls.filter(([url]) => new URL(url).pathname.endsWith('/system-records/record'))).toHaveLength(1);
        recordRevision = revision;
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'unavailable' });
        recordRevision = repeatedRevision = revision;
        repeated = false;
        const definition = { v: 1, id: 'definition', name: 'Inline HTML', body: { kind: 'html', source: item.source.source,
            requestedCapabilities: { networkOrigins: ['https://data.example'] } }, inputs: { fields: [] },
            inputSchema: { type: 'object', additionalProperties: false }, sizeDeclaration: { sizes: ['medium'], defaultSize: 'medium' },
            provenance: { source: { kind: 'authored' } } };
        storedItem = { ...item, source: { kind: 'widget', instance: { v: 1, id: 'visual', bindings: {},
            definition: { kind: 'inline', definition } } } };
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'ready', visualCount: 1, networkVisualCount: 1,
            policies: [{ network: 'origins', networkOrigins: ['https://data.example'] }] });
        const definitionOverride = { ...definition, networkOverride: { network: 'open' } };
        storedItem = { ...item, source: { kind: 'widget', instance: { v: 1, id: 'visual', bindings: {},
            definition: { kind: 'inline', definition: definitionOverride } } } };
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'ready', visualCount: 1, networkVisualCount: 1,
            policies: [{ network: 'open', networkOrigins: [] }] });
        storedItem = { ...item, source: { kind: 'widget', instance: { v: 1, id: 'visual', bindings: {}, networkOverride: { network: 'none' },
            definition: { kind: 'inline', definition: definitionOverride } } } };
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'ready', visualCount: 1, networkVisualCount: 0, policies: [] });
        storedItem = { ...item, source: { kind: 'widget', instance: { v: 1, id: 'visual', bindings: {},
            definition: { kind: 'inline', definition: { ...definition, body: { ...definition.body,
                requestedCapabilities: { ...definition.body.requestedCapabilities, resources: [{ pluginId: 'acme.data', localId: 'records' }] } } } } } } };
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'ready', visualCount: 1, networkVisualCount: 0, policies: [] });
        storedItem = { ...item, source: { kind: 'widget', instance: { v: 1, id: 'visual', bindings: {}, networkOverride: { network: 'open' },
            definition: { kind: 'installed', surface: { pluginId: 'acme.widgets', localId: 'live' } } } } };
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'ready', visualCount: 1, networkVisualCount: 0, policies: [] });
        storedItem = item;
        referencesAvailable = false;
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toMatchObject({ status: 'unavailable' });
        referencesAvailable = true;
        complete = false;
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toMatchObject({ status: 'unavailable' });
        complete = true;
        recordRevision = 'ssr1.AAAACHN5c3JlY18xAAAAAg';
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toMatchObject({ status: 'ready', visualCount: 1, networkVisualCount: 1 });
        recordRevision = 'ssr1.AAAACHN5c3JlY18yAAAAAg';
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toMatchObject({ status: 'unavailable' });
        // Removed and published again under the same ID: a new record, shown only at its own place.
        repeated = true;
        recordRevision = repeatedRevision = 'ssr1.AAAACHN5c3JlY18yAAAAAg';
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toMatchObject({ status: 'ready', visualCount: 1, networkVisualCount: 1 });
        recordRevision = repeatedRevision = revision;
        repeatedItemId = 'second-visual';
        storedItem = { ...item, source: { ...item.source,
            requestedCapabilities: { networkOrigins: ['https://data.example'] } } };
        firstRecordResponse = () => Response.json({ record: null });
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'ready',
            visualCount: 1, networkVisualCount: 1, policies: [{ network: 'origins', networkOrigins: ['https://data.example'] }] });
        firstRecordResponse = () => Response.json({ code: 'plugin_session_not_found' }, { status: 404 });
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'unavailable' });
        firstRecordResponse = () => Response.json({ record: {
            id: 'row-visual', revision, address: { owner: 'host', namespace: 'surface', kind: 'item.v1', localId: 'visual' },
            content: { t: 'plain', v: {} }, createdAt: '2026-09-05T00:00:00.000Z', updatedAt: '2026-09-05T00:00:00.000Z',
        } });
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toEqual({ status: 'unavailable' });
        firstRecordResponse = undefined;
        mode = 'encrypted';
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toMatchObject({ status: 'unavailable' });
        current = false;
        await expect(client.readPublicVisualNetworkConsequence()).resolves.toMatchObject({ status: 'unavailable' });
        expect(item.source.requestedCapabilities).toEqual({ network: 'open', networkOrigins: [] });
    });
    it('uses the descriptor transport for explicit Team context changes', async () => {
        const env = await setup();
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        const result = { changed: true, primaryTeamId: 'team-1' };
        env.request.mockImplementation(async (url) => new URL(url).pathname === '/v2/sessions/same%2Fid'
            ? Response.json({ session: createPlainSessionCurrentProjectionRecordFixture({ id: 'same/id' }) })
            : Response.json(result));
        await expect(executeSessionAccessHttpAction({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            availability: 'available', actionId: 'session.access.context.set',
            input: { sessionId: 'same/id', primaryTeamId: 'team-1' },
        })).resolves.toEqual(result);
        const call = env.request.mock.calls.find(([url]) => url.includes('/access-context/'));
        expect(call?.[0]).toBe(`${env.targetUrl}/v2/sessions/access-context/set`);
        expect(JSON.parse(String(call?.[1]?.body))).toEqual({ sessionId: 'same/id', primaryTeamId: 'team-1' });
    });

    it('uses the requested Account and descriptor transport, preserving the strict grant result', async () => {
        const env = await setup();
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        const subject = { kind: 'account', accountId: 'recipient' };
        const grant = { subject, accessLevel: 'edit', canApprovePermissions: false };
        env.request.mockImplementation(async (url) => {
            const path = new URL(url).pathname;
            if (path === '/v2/sessions/same%2Fid') return new Response(JSON.stringify({ session: {
                id: 'same/id', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                encryptionMode: 'plain', dataEncryptionKey: null,
                metadataLayoutVersion: 1, metadataVersion: 1, metadata: env.sharedMetadata, ownerMetadata: env.ownerMetadata,
                agentStateVersion: 1, agentState: null, share: null,
            } }));
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v2/sessions/access-grants/set') {
                return new Response(JSON.stringify({ changed: true, grant }));
            }
            throw new Error(`Plain grant unexpectedly requested ${path}`);
        });
        await expect(executeSessionAccessHttpAction({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            availability: 'available', actionId: 'session.access.grant.set',
            input: { sessionId: 'same/id', ...grant },
        })).resolves.toEqual({ changed: true, grant });
        const call = env.request.mock.calls.find(([url]) => url.includes('/access-grants/'));
        expect(call?.[0]).toBe(`${env.targetUrl}/v2/sessions/access-grants/set`);
        expect(JSON.parse(String(call?.[1]?.body))).toEqual({ sessionId: 'same/id', ...grant });
        expect(new Headers(call?.[1]?.headers).get('Authorization')).toBe(`Bearer ${env.token('target-account')}`);
        expect(env.request.mock.calls.map(([url]) => new URL(url).pathname)).not.toContain('/v1/account/encryption');
    });

    it('preserves the reviewed Review Team credential condition through grant materialization', async () => {
        const env = await setup();
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        const { createActionExecutor, invokeHostReviewedChildV1 } = await import('@happier-dev/protocol/actions/actionExecutor');
        const { SetSessionAccessGrantRequestV1Schema, SetSessionAccessGrantResponseV1Schema } = await import('@happier-dev/protocol/sessions/access/sessionAccessOperationsV1');
        const grant = { subject: { kind: 'team' as const, teamId: 'team-1' }, accessLevel: 'edit' as const,
            canApprovePermissions: false };
        const input = { sessionId: 'same', ...grant,
            requiredTeamCredential: { resourceId: 'resource-1', expectedResourceRevision: 7, deliveryMode: 'brokered' as const } };
        const granted = SetSessionAccessGrantResponseV1Schema.parse({ changed: true,
            grant: { ...grant, requiredByTeamPolicy: true } });
        env.request.mockImplementation(async (url) => {
            const path = new URL(url).pathname;
            if (path === '/v2/sessions/same') return Response.json({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                encryptionMode: 'plain', dataEncryptionKey: null,
                metadataLayoutVersion: 1, metadataVersion: 1, metadata: env.sharedMetadata, ownerMetadata: env.ownerMetadata,
                agentStateVersion: 1, agentState: null, share: null,
            } });
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v2/sessions/access-grants/set') return Response.json(granted);
            throw new Error(`Unexpected Team grant request ${path}`);
        });
        // Keep the real reviewed-child issuer, Action parser, and UI crypto adapter;
        // setup() replaces only retained credentials and HTTP responses.
        const executor = createActionExecutor({ sessionAccessAction: async args => executeSessionAccessHttpAction({
            scope: { serverId: env.target.id, accountId: 'target-account' }, availability: 'available',
            actionId: args.actionId, input: args.input,
        }) });
        const result = await invokeHostReviewedChildV1({
            parent: { actionId: 'review.start', input: { sessionId: 'same', cwd: '/repo', scope: 'repository',
                reviewers: [{ kind: 'engine', engineId: 'agent:happier.agent.claude/claude' }] } },
            context: { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } },
            child: { action: 'session.access.grant.set', role: 'session.access.grant.set', input },
            execute: (childInput, context, childId) => executor.execute(childId, childInput, context),
        });
        expect(result).toEqual({ ok: true, result: granted });
        const call = env.request.mock.calls.find(([url]) => url.endsWith('/v2/sessions/access-grants/set'));
        expect(SetSessionAccessGrantRequestV1Schema.parse(JSON.parse(String(call?.[1]?.body)))).toEqual(input);
    });

    it('materializes the mounted logical Action into a physical envelope the recipient can open', async () => {
        await import('@/sync/syncEngine');
        const env = await setup({ accountEncryption: 'e2ee' });
        const { createSessionAccessClient } = await import('./sessionAccessApi');
        const { encodeBase64, decodeBase64 } = await import('@/encryption/base64');
        const { encryptDataKeyForRecipientV0 } = await import('@/sync/encryption/directShareEncryption');
        const [{ openEncryptedDataKeyEnvelopeV1}, { signAccountContentKeyBindingV1}] = await Promise.all([import('@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1'), import('@happier-dev/protocol/crypto/accountContentKeyBindingV1')]);
        const sessionDataKey = new Uint8Array(32).fill(11);
        const callerEnvelope = encryptDataKeyForRecipientV0(
            sessionDataKey,
            encodeBase64(MANAGER_CONTENT_KEYS.publicKey, 'base64'),
        );
        const recipient = { content: tweetnacl.box.keyPair(), signing: tweetnacl.sign.keyPair() };
        const contentPublicKey = encodeBase64(recipient.content.publicKey, 'base64');
        let physicalBody: Record<string, unknown> | null = null;
        let sealedStatement: string | undefined;
        env.request.mockImplementation(async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v1/account/encryption') return new Response(JSON.stringify({
                mode: 'e2ee', updatedAt: 1,
            }));
            if (path === '/v2/sessions/same' && init?.method === 'PATCH') {
                sealedStatement = (JSON.parse(String(init.body)) as { sharedMetadata: { ciphertext: string } }).sharedMetadata.ciphertext;
                return Response.json({ success: true, metadataLayoutVersion: 1, sharedMetadata: { version: 2 }, agentState: { version: 1 } });
            }
            if (path === '/v2/sessions/same') return new Response(JSON.stringify({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                encryptionMode: 'e2ee', dataEncryptionKey: callerEnvelope,
                metadataLayoutVersion: 1, metadataVersion: 1, metadata: env.sharedMetadata, ownerMetadata: env.ownerMetadata,
                agentStateVersion: 1, agentState: null, share: null,
            } }));
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v2/sessions/access-grants/list') return new Response(JSON.stringify({
                kind: 'legacy', recipientAccountId: 'recipient',
                recipientEd25519Pk: encodeBase64(recipient.signing.publicKey, 'base64url'),
                contentPublicKey,
                contentPublicKeySig: encodeBase64(signAccountContentKeyBindingV1({
                    accountSigningSecretKey: recipient.signing.secretKey,
                    contentPublicKey: recipient.content.publicKey,
                }), 'base64'),
            }));
            if (path === '/v2/sessions/access-grants/set') {
                expect(sealedStatement).toEqual(expect.any(String));
                physicalBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
                return new Response(JSON.stringify({
                    changed: true,
                    grant: {
                        subject: { kind: 'account', accountId: 'recipient' },
                        accessLevel: 'edit',
                        canApprovePermissions: false,
                    },
                }));
            }
            throw new Error(`Unexpected path ${path}`);
        });

        const logicalGrant = {
            subject: { kind: 'account' as const, accountId: 'recipient' },
            accessLevel: 'edit' as const,
            canApprovePermissions: false,
        };
        await expect(createSessionAccessClient({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            sessionId: 'same',
            availability: 'available',
        }).set(logicalGrant)).resolves.toMatchObject({ changed: true });

        expect(logicalGrant).not.toHaveProperty('accountEnvelopeInput');
        const encryptedDataKey = (
            physicalBody as {
                accountEnvelopeInput: { encryptedDataKey: string };
            } | null
        )?.accountEnvelopeInput.encryptedDataKey;
        expect(encryptedDataKey).toEqual(expect.any(String));
        const opened = openEncryptedDataKeyEnvelopeV1({
            envelope: decodeBase64(encryptedDataKey!),
            recipientSecretKeyOrSeed: recipient.content.secretKey,
        });
        expect(opened).toEqual(sessionDataKey);
        if (!opened || !sealedStatement) throw new Error('Expected the key and share statement from the same grant');
        expect((await new AES256Encryption(opened).decrypt([decodeBase64(sealedStatement)]))[0]).toMatchObject({
            teamShareStatementV1: { v: 1, teamIds: [], accountIds: ['recipient'] },
        });
    });

    it.each(['valid', 'rotated', 'missing', 'wrong locator', 'rotated recipient and legacy owner'] as const)('prepares an exact Session share with %s proof', async (proof) => {
        const homeId = `srv_${crypto.randomUUID()}`;
        const contentRoot = new Uint8Array(32).fill(13);
        await import('@/sync/syncEngine');
        const env = await setup({ accountEncryption: 'e2ee', homeId, contentRoot });
        const { createSessionAccessClient } = await import('./sessionAccessApi');
        const { encodeBase64, decodeBase64 } = await import('@happier-dev/protocol/crypto/base64');
        const { openEncryptedDataKeyEnvelopeV1, sealEncryptedDataKeyEnvelopeV1 } = await import('@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1');
        const { createAccountPqEnrollmentSigningInput, createAccountPqPossessionSigningInput } = await import('@happier-dev/protocol/crypto/accountPqEnrollment');
        const { deriveAccountMlDsa65PublicKey, signAccountMlDsa65 } = await import('@happier-dev/protocol/crypto/accountMlDsa65');
        const { createXWingDraft11Recipient, loadXWingDraft11 } = await import('@happier-dev/protocol/crypto/xWingDraft11');
        const { computeAccountPqBindingDigestV1, computeAccountRecoveryHistoryDigestV1, createAccountRecoveryRotationPossessionSigningInputV1 } =
            await import('@happier-dev/protocol/auth/accountRecoveryRotation');
        const { computeContentPublicKeyFingerprint } = await import('@happier-dev/protocol/machines/identity/contentPublicKeyFingerprint');
        const dataKey = new Uint8Array(32).fill(11);
        const legacyOwner = proof === 'rotated recipient and legacy owner';
        const ownerEnvelope = legacyOwner ? sealEncryptedDataKeyEnvelopeV1({
            suite: 'legacy', purpose: 'session', recipientPublicKey: MANAGER_CONTENT_KEYS.publicKey,
            dataKey, randomBytes: tweetnacl.randomBytes,
        }) : sealEncryptedDataKeyEnvelopeV1({
            suite: 'self', purpose: 'session', contentRoot, dataKey, randomBytes: tweetnacl.randomBytes,
        });
        const signing = tweetnacl.sign.keyPair();
        const mlDsaSeed = new Uint8Array(32).fill(16);
        const initialRecipient = await createXWingDraft11Recipient(new Uint8Array(32).fill(14));
        const { deriveAccountXWingSeedV1 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const recipientRoot = getRandomBytes(32);
        const rotatedRecipient = proof === 'rotated' || legacyOwner
            ? await createXWingDraft11Recipient(deriveAccountXWingSeedV1(recipientRoot)) : null;
        const rotatedMlDsaSeed = new Uint8Array(32).fill(20);
        const binding = {
            v: 1 as const, homeId, accountId: 'recipient',
            predecessorInstallations: [],
            ed25519Pk: encodeBase64(signing.publicKey, 'base64url'),
            mlDsa65Pk: encodeBase64(await deriveAccountMlDsa65PublicKey(mlDsaSeed), 'base64url'),
            xWingDraft11Pk: encodeBase64(initialRecipient.publicKey, 'base64url'),
        };
        const initialEnrollment = {
            binding,
            incumbentSignature: encodeBase64(tweetnacl.sign.detached(
                createAccountPqEnrollmentSigningInput(binding), signing.secretKey,
            ), 'base64url'),
            possessionSignature: encodeBase64(await signAccountMlDsa65(
                createAccountPqPossessionSigningInput(binding), mlDsaSeed, getRandomBytes,
            ), 'base64url'),
        };
        const rotatedBinding = rotatedRecipient ? {
            v: 2 as const, homeId, accountId: binding.accountId, ed25519Pk: binding.ed25519Pk,
            mlDsa65Pk: encodeBase64(await deriveAccountMlDsa65PublicKey(rotatedMlDsaSeed), 'base64url'),
            xWingDraft11Pk: encodeBase64(rotatedRecipient.publicKey, 'base64url'),
            previousBindingDigest: computeAccountPqBindingDigestV1(initialEnrollment),
            historyDigest: computeAccountRecoveryHistoryDigestV1(new Uint8Array(145).fill(18)),
            expectedPasswordRevision: null, passwordEnvelopeDigest: null,
        } : null;
        const rotatedSigningInput = rotatedBinding && createAccountRecoveryRotationPossessionSigningInputV1(rotatedBinding);
        const pqEnrollment = rotatedBinding && rotatedSigningInput ? {
            binding: rotatedBinding,
            possessionSignature: encodeBase64(await signAccountMlDsa65(rotatedSigningInput, rotatedMlDsaSeed, getRandomBytes), 'base64url'),
        } : initialEnrollment;
        env.request.mockImplementation(async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v1/account/encryption') return Response.json({ mode: 'e2ee', updatedAt: 1 });
            if (path === '/v2/sessions/same' && init?.method === 'PATCH') {
                return Response.json({ success: true, metadataLayoutVersion: 1, sharedMetadata: { version: 2 }, agentState: { version: 1 } });
            }
            if (path === '/v2/sessions/same') return Response.json({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                encryptionMode: 'e2ee', dataEncryptionKey: encodeBase64(ownerEnvelope, 'base64'),
                metadataLayoutVersion: 1, metadataVersion: 1, metadata: env.sharedMetadata, ownerMetadata: env.ownerMetadata,
                agentStateVersion: 1, agentState: null, share: null,
            } });
            if (path === '/v2/sessions/access-grants/list') {
                expect(init?.method).toBe('POST');
                expect(JSON.parse(String(init?.body))).toStrictEqual({
                    sessionId: 'same', recipientAccountId: 'recipient', prepareRecipientEnvelope: true,
                });
                return Response.json(proof === 'missing' ? {} : {
                    kind: 'other',
                    recipientAccountId: 'recipient',
                    recipientEd25519Pk: proof === 'wrong locator'
                        ? encodeBase64(tweetnacl.sign.keyPair().publicKey, 'base64url') : binding.ed25519Pk,
                    pqEnrollment,
                });
            }
            if (path === '/v2/sessions/access-grants/set') return Response.json({
                changed: true, grant: {
                    subject: { kind: 'account', accountId: 'recipient' }, accessLevel: 'edit', canApprovePermissions: false,
                },
            });
            throw new Error(`Unexpected path ${path}`);
        });
        const result = createSessionAccessClient({
            scope: { serverId: env.scopeServerId, accountId: 'target-account' }, sessionId: 'same', availability: 'available',
        }).set({
            subject: { kind: 'account', accountId: 'recipient' }, accessLevel: 'edit', canApprovePermissions: false,
        });
        const paths = () => env.request.mock.calls.map(([url]) => new URL(url).pathname)
            .filter(path => path.includes('access-grants') || path.startsWith('/v1/user/'));
        const preparationPaths = ['/v2/sessions/access-grants/list'];
        if (proof === 'missing' || proof === 'wrong locator') {
            await expect(result).rejects.toMatchObject({ code: 'session_access_invalid_recipient_envelope' });
            expect(paths()).toEqual(preparationPaths);
            return;
        }
        await expect(result).resolves.toMatchObject({ changed: true });
        expect(paths()).toEqual([...preparationPaths, '/v2/sessions/access-grants/set']);
        const [, init] = env.request.mock.calls.find(([url]) => url.endsWith('/access-grants/set'))!;
        const input = JSON.parse(String(init?.body)).accountEnvelopeInput;
        expect(input.recipientContentPublicKeyFingerprint).toBe(computeContentPublicKeyFingerprint(
            rotatedSigningInput ?? createAccountPqEnrollmentSigningInput(binding),
        ));
        expect(openEncryptedDataKeyEnvelopeV1({
            envelope: decodeBase64(input.encryptedDataKey), recipient: rotatedRecipient ?? initialRecipient, kem: await loadXWingDraft11(), purpose: 'session',
        })).toEqual(dataKey);

        if (legacyOwner) {
            // The producer above runs with target-account authority. The other Account opens the
            // exact grant request body it will receive from Home, alongside its own predecessor rows.
            const { Encryption } = await import('@/sync/encryption/encryption');
            const { createSessionDataKeyHydrationPlan, hydrateSessionDataKeys } = await import('@/sync/encryption/sessionDataKeyHydration');
            const recipientContent = tweetnacl.box.keyPair();
            const recipientEncryption = await Encryption.createFromContentKeyPair({
                publicKey: recipientContent.publicKey, machineKey: recipientContent.secretKey, contentRoot: recipientRoot,
            });
            recipientEncryption.configureNativeCryptoWorker({ routing: { mode: 'off' } });
            try {
                const ownKey = getRandomBytes(32);
                const ownLegacy = await recipientEncryption.encryptEncryptionKey(ownKey, { suite: 'legacy', purpose: 'session' });
                const ownSelf = await recipientEncryption.encryptEncryptionKey(ownKey, { suite: 'self', purpose: 'session' });
                const sessions = [
                    { id: 'recipient-legacy', dataEncryptionKey: encodeBase64(ownLegacy, 'base64') },
                    { id: 'same', dataEncryptionKey: input.encryptedDataKey, viewerRole: 'recipient' as const },
                    { id: 'recipient-self', dataEncryptionKey: encodeBase64(ownSelf, 'base64') },
                ].map(row => ({ ...row, encryptionMode: 'e2ee' }));
                const sessionDataKeys = new Map<string, Uint8Array>();
                const plan = createSessionDataKeyHydrationPlan({ sessions, credentialKind: 'data_key', sessionDataKeys });
                const result = await hydrateSessionDataKeys({
                    plan, encryption: recipientEncryption, sessionDataKeys,
                    scope: { serverId: env.scopeServerId, accountId: binding.accountId },
                });
                expect([...result.sessionKeys.keys()]).toEqual(['recipient-legacy', 'same', 'recipient-self']);
                expect(result.sessionKeys.get('same')?.every((byte, index) => byte === dataKey[index])).toBe(true);
                expect(result.sessionKeys.get('recipient-legacy')?.every((byte, index) => byte === ownKey[index])).toBe(true);
                expect(result.sessionKeys.get('recipient-self')?.every((byte, index) => byte === ownKey[index])).toBe(true);
            } finally { recipientEncryption.retireAccountMaterial(); }
        }
    });

    it.each([
        ['metadata it cannot open', async () => ({ v: 1 }), new Uint8Array(32).fill(1)],
        ['its own non-Session content', async () => ({ host: 'alice', platform: 'linux' }), null],
    ] as const)('seals no key to a direct recipient when the Home serves another resource key with %s', async (_case, content, sealingKey) => {
        const env = await setup({ accountEncryption: 'e2ee' });
        const { createSessionAccessClient } = await import('./sessionAccessApi');
        const { encodeBase64 } = await import('@/encryption/base64');
        const { encodeHex } = await import('@/encryption/hex');
        const { encryptDataKeyForRecipientV0 } = await import('@/sync/encryption/directShareEncryption');
        const { signAccountContentKeyBindingV1 } = await import('@happier-dev/protocol/crypto/accountContentKeyBindingV1');
        // A Saved Secret, Workflow or Machine key this Account can open, named as the Session's.
        const foreignResourceKey = new Uint8Array(32).fill(0x5a);
        const [servedMetadata] = await new AES256Encryption(sealingKey ?? foreignResourceKey).encrypt([await content()]);
        const callerEnvelope = encryptDataKeyForRecipientV0(foreignResourceKey, encodeBase64(MANAGER_CONTENT_KEYS.publicKey, 'base64'));
        const recipient = { content: tweetnacl.box.keyPair(), signing: tweetnacl.sign.keyPair() };
        let physicalBody: Record<string, unknown> | null = null;
        env.request.mockImplementation(async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v1/account/encryption') return Response.json({ mode: 'e2ee', updatedAt: 1 });
            if (path === '/v2/sessions/same') return Response.json({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                encryptionMode: 'e2ee', dataEncryptionKey: callerEnvelope,
                metadataLayoutVersion: 1, metadataVersion: 1, metadata: encodeBase64(servedMetadata!, 'base64'),
                ownerMetadata: env.ownerMetadata, agentStateVersion: 1, agentState: null, share: null,
            } });
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v2/sessions/access-grants/list') return Response.json({
                kind: 'legacy', recipientAccountId: 'recipient',
                recipientEd25519Pk: encodeBase64(recipient.signing.publicKey, 'base64url'),
                contentPublicKey: encodeBase64(recipient.content.publicKey, 'base64'),
                contentPublicKeySig: encodeBase64(signAccountContentKeyBindingV1({
                    accountSigningSecretKey: recipient.signing.secretKey, contentPublicKey: recipient.content.publicKey,
                }), 'base64'),
            });
            if (path === '/v2/sessions/access-grants/set') {
                physicalBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
                return Response.json({ changed: true, grant: {
                    subject: { kind: 'account', accountId: 'recipient' }, accessLevel: 'edit', canApprovePermissions: false,
                } });
            }
            throw new Error(`Unexpected path ${path}`);
        });
        await createSessionAccessClient({ scope: { serverId: env.target.id, accountId: 'target-account' }, sessionId: 'same',
            availability: 'available' }).set({ subject: { kind: 'account', accountId: 'recipient' }, accessLevel: 'edit', canApprovePermissions: false })
            .catch(() => undefined);
        // Content that opens but is not Session metadata is refused at hydration, before any grant.
        expect(physicalBody ?? {}).not.toHaveProperty('accountEnvelopeInput');
    });

    it('does not submit a direct-recipient envelope after the Account encryption generation changes while opening the Session DEK', async () => {
        const env = await setup({ accountEncryption: 'e2ee' });
        const { Encryption } = await import('@/sync/encryption/encryption');
        const originalDecryptEncryptionKey = Encryption.prototype.decryptEncryptionKey;
        vi.spyOn(Encryption.prototype, 'decryptEncryptionKey').mockImplementation(async function (this: typeof Encryption.prototype, encrypted, scope) {
            const opened = await originalDecryptEncryptionKey.call(this, encrypted, scope);
            const captured = this.getCurrentEncryptionGenerationScope({ serverId: env.target.id });
            this.configureNativeCryptoWorker({
                scope: {
                    accountId: captured.accountId,
                    serverId: captured.serverId,
                    generation: captured.generation + 1,
                },
            });
            return opened;
        });

        const { createSessionAccessClient } = await import('./sessionAccessApi');
        const { encodeBase64 } = await import('@/encryption/base64');
        const { encodeHex } = await import('@/encryption/hex');
        const { encryptDataKeyForRecipientV0 } = await import('@/sync/encryption/directShareEncryption');
        const { signAccountContentKeyBindingV1} = await import('@happier-dev/protocol/crypto/accountContentKeyBindingV1');
        const sessionDataKey = new Uint8Array(32).fill(11);
        const callerEnvelope = encryptDataKeyForRecipientV0(
            sessionDataKey,
            encodeBase64(MANAGER_CONTENT_KEYS.publicKey, 'base64'),
        );
        const recipient = { content: tweetnacl.box.keyPair(), signing: tweetnacl.sign.keyPair() };
        let mutationCalls = 0;
        env.request.mockImplementation(async (url) => {
            const path = new URL(url).pathname;
            if (path === '/v1/account/encryption') return new Response(JSON.stringify({
                mode: 'e2ee', updatedAt: 1,
            }));
            if (path === '/v2/sessions/same') return new Response(JSON.stringify({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                encryptionMode: 'e2ee', dataEncryptionKey: callerEnvelope,
                metadataLayoutVersion: 1, metadataVersion: 1, metadata: env.sharedMetadata, ownerMetadata: env.ownerMetadata,
                agentStateVersion: 1, agentState: null, share: null,
            } }));
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v2/sessions/access-grants/list') return new Response(JSON.stringify({
                kind: 'legacy', recipientAccountId: 'recipient',
                recipientEd25519Pk: encodeBase64(recipient.signing.publicKey, 'base64url'),
                contentPublicKey: encodeBase64(recipient.content.publicKey, 'base64'),
                contentPublicKeySig: encodeBase64(signAccountContentKeyBindingV1({
                    accountSigningSecretKey: recipient.signing.secretKey,
                    contentPublicKey: recipient.content.publicKey,
                }), 'base64'),
            }));
            if (path === '/v2/sessions/access-grants/set') {
                mutationCalls += 1;
                return new Response('{}');
            }
            throw new Error(`Unexpected path ${path}`);
        });

        await expect(createSessionAccessClient({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            sessionId: 'same',
            availability: 'available',
        }).set({
            subject: { kind: 'account', accountId: 'recipient' },
            accessLevel: 'edit',
            canApprovePermissions: false,
        })).rejects.toMatchObject({ code: 'session_access_stale_scope' });
        expect(mutationCalls).toBe(0);
    });

    it.each([
        ['session.access.grant.set', { subject: { kind: 'team', teamId: 'team-1' }, accessLevel: 'view', canApprovePermissions: false },
            { changed: true, grant: { subject: { kind: 'team', teamId: 'team-1' }, accessLevel: 'view', canApprovePermissions: false, requiredByTeamPolicy: false } }],
        ['session.access.context.set', { primaryTeamId: 'team-1' }, { changed: true, primaryTeamId: 'team-1' }],
        ['session.access.grant.set', { subject: { kind: 'team', teamId: 'rejected-team' }, accessLevel: 'view', canApprovePermissions: false },
            { changed: true, grant: { subject: { kind: 'team', teamId: 'rejected-team' }, accessLevel: 'view', canApprovePermissions: false, requiredByTeamPolicy: false } }],
    ] as const)('seals the share statement before %s and reports a rejected write (%j)', async (actionId, input, result) => {
        // The app entry registers this runtime; the tuple owner under it stays real.
        await import('@/sync/syncEngine');
        const env = await setup({ accountEncryption: 'e2ee' });
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        const { encodeBase64, decodeBase64 } = await import('@/encryption/base64');
        const { encryptDataKeyForRecipientV0 } = await import('@/sync/encryption/directShareEncryption');
        const sessionDataKey = new Uint8Array(32).fill(14);
        const cipher = new AES256Encryption(sessionDataKey);
        const metadata = encodeBase64((await cipher.encrypt([{ v: 1 }]))[0]!, 'base64');
        const callerEnvelope = encryptDataKeyForRecipientV0(sessionDataKey, encodeBase64(MANAGER_CONTENT_KEYS.publicKey, 'base64'));
        const rejectStatement = 'subject' in input && input.subject.teamId === 'rejected-team';
        const requests: string[] = [];
        const sealedShared: string[] = [];
        env.request.mockImplementation(async (url, init) => {
            const path = new URL(url).pathname;
            const method = init?.method ?? 'GET';
            if (method !== 'GET') requests.push(`${method} ${path}`);
            if (path === '/v1/account/encryption') return Response.json({ mode: 'e2ee', updatedAt: 1 });
            if (path === '/v2/sessions/same' && method === 'PATCH') {
                if (rejectStatement) return Response.json({
                    error: 'Session metadata privacy upgrade required', code: 'metadata_privacy_upgrade_required',
                }, { status: 409 });
                sealedShared.push((JSON.parse(String(init?.body)) as { sharedMetadata: { ciphertext: string } }).sharedMetadata.ciphertext);
                return Response.json({ success: true, metadataLayoutVersion: 1, sharedMetadata: { version: 2 }, agentState: { version: 1 } });
            }
            if (path === '/v2/sessions/same') return Response.json({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                encryptionMode: 'e2ee', dataEncryptionKey: callerEnvelope,
                metadataLayoutVersion: 1, metadataVersion: 1, metadata, ownerMetadata: env.ownerMetadata,
                agentStateVersion: 1, agentState: null, share: null,
            } });
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v2/sessions/access-grants/set' || path === '/v2/sessions/access-context/set') return Response.json(result);
            if (path === '/v2/sessions/access-grants/list') return Response.json({
                visibility: 'complete', primaryTeamId: 'team-1', grants: [],
                owner: { kind: 'account', accountId: 'target-account', firstName: 'Owner', lastName: null, username: 'owner', avatarUrl: null },
                effectiveAccess: { v: 1, level: 'owner', sources: [{ kind: 'owner' }], capabilities: {
                    readTranscript: true, submitAgentInput: true, editSessionRecords: true,
                    approveRuntimePermissions: true, manageAccess: true, managePermissionDelegation: true,
                    managePublicLink: true, archiveSession: true, renameSession: true, assignResponsibility: true,
                    stopSession: true, deleteSession: true,
                } },
            });
            requests.push(`UNEXPECTED ${method} ${path}`);
            throw new Error(`Unexpected path ${path}`);
        });
        const action = executeSessionAccessHttpAction({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            availability: 'available', actionId, input: { sessionId: 'same', ...input },
        });
        if (rejectStatement) {
            await expect(action).rejects.toMatchObject({ code: 'metadata_privacy_upgrade_required' });
            expect(requests).toEqual(['PATCH /v2/sessions/same']);
            return;
        }
        await action;
        // Every metadata write lands first, so a member's wake finds the statement.
        const mutationPath = actionId === 'session.access.grant.set' ? '/v2/sessions/access-grants/set' : '/v2/sessions/access-context/set';
        const mutation = requests.indexOf(`POST ${mutationPath}`);
        expect(mutation).toBeGreaterThan(0);
        expect(requests.slice(0, mutation).every(request => request === 'PATCH /v2/sessions/same')).toBe(true);
        const opened = await cipher.decrypt(sealedShared.map(sealed => decodeBase64(sealed, 'base64')));
        expect(opened.filter(metadata => metadata?.teamShareStatementV1)).toEqual([expect.objectContaining({
            teamShareStatementV1: { v: 1, teamIds: ['team-1'] } })]);
    }, 180_000);

    it('withdraws a person from the share statement after their access is removed', async () => {
        await import('@/sync/syncEngine');
        const env = await setup({ accountEncryption: 'e2ee' });
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        const { encodeBase64, decodeBase64 } = await import('@/encryption/base64');
        const { encryptDataKeyForRecipientV0 } = await import('@/sync/encryption/directShareEncryption');
        const sessionDataKey = new Uint8Array(32).fill(15);
        const cipher = new AES256Encryption(sessionDataKey);
        const metadata = encodeBase64((await cipher.encrypt([{ v: 1,
            teamShareStatementV1: { v: 1, teamIds: ['team-1'], accountIds: ['recipient', 'other'] } }]))[0]!, 'base64');
        const writes: string[] = [];
        let sealed = '';
        env.request.mockImplementation(async (url, init) => {
            const path = new URL(url).pathname;
            const method = init?.method ?? 'GET';
            if (path === '/v1/account/encryption') return Response.json({ mode: 'e2ee', updatedAt: 1 });
            if (path === '/v2/sessions/same' && method === 'PATCH') {
                writes.push('statement');
                sealed = (JSON.parse(String(init?.body)) as { sharedMetadata: { ciphertext: string } }).sharedMetadata.ciphertext;
                return Response.json({ success: true, metadataLayoutVersion: 1, sharedMetadata: { version: 2 }, agentState: { version: 1 } });
            }
            if (path === '/v2/sessions/same') return Response.json({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                encryptionMode: 'e2ee', dataEncryptionKey: encryptDataKeyForRecipientV0(sessionDataKey, encodeBase64(MANAGER_CONTENT_KEYS.publicKey, 'base64')),
                metadataLayoutVersion: 1, metadataVersion: 1, metadata, ownerMetadata: env.ownerMetadata,
                agentStateVersion: 1, agentState: null, share: null,
            } });
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v2/sessions/access-grants/remove') {
                writes.push('remove');
                return Response.json({ changed: true, subject: { kind: 'account', accountId: 'recipient' } });
            }
            throw new Error(`Unexpected path ${path}`);
        });
        await executeSessionAccessHttpAction({
            scope: { serverId: env.target.id, accountId: 'target-account' }, availability: 'available',
            actionId: 'session.access.grant.remove', input: { sessionId: 'same', subject: { kind: 'account', accountId: 'recipient' } },
        });
        expect(writes).toEqual(['remove', 'statement']);
        expect((await cipher.decrypt([decodeBase64(sealed, 'base64')]))[0])
            .toMatchObject({ teamShareStatementV1: { v: 1, teamIds: ['team-1'], accountIds: ['other'] } });
    }, 180_000);

    it.each([null, 'team-1'])('seals the share statement before the next delivery after the last Team route ends (main Team %s)', async (primaryTeam) => {
        await import('@/sync/syncEngine');
        const env = await setup({ accountEncryption: 'e2ee' });
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        const { encodeBase64, decodeBase64 } = await import('@/encryption/base64');
        const { encryptDataKeyForRecipientV0 } = await import('@/sync/encryption/directShareEncryption');
        const { shareStatementAdmitsAudienceAccountV1 } = await import('@happier-dev/protocol/teams/shareStatementV1');
        const { SessionSharedMetadataV1Schema } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1');
        const sessionDataKey = new Uint8Array(32).fill(16);
        const cipher = new AES256Encryption(sessionDataKey);
        const envelope = encryptDataKeyForRecipientV0(sessionDataKey, encodeBase64(MANAGER_CONTENT_KEYS.publicKey, 'base64'));
        let metadata = encodeBase64((await cipher.encrypt([{ v: 1, teamShareStatementV1: { v: 1, teamIds: ['team-1'] } }]))[0]!, 'base64');
        let metadataVersion = 1;
        let primaryTeamId = primaryTeam;
        const groups = ['one', 'two'].map(groupId => ({ kind: 'group', teamId: 'team-1', groupId } as const));
        const activeGroups = new Set(groups.map(group => group.groupId));
        const statement = async () => SessionSharedMetadataV1Schema.parse(
            (await cipher.decrypt([decodeBase64(metadata, 'base64')]))[0],
        ).teamShareStatementV1;
        env.request.mockImplementation(async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v1/account/encryption') return Response.json({ mode: 'e2ee', updatedAt: 1 });
            if (path === '/v2/sessions/same' && init?.method === 'PATCH') {
                const patch = JSON.parse(String(init.body)) as { sharedMetadata: { ciphertext: string } };
                metadata = patch.sharedMetadata.ciphertext;
                metadataVersion += 1;
                return Response.json({ success: true, metadataLayoutVersion: 1, sharedMetadata: { version: metadataVersion }, agentState: { version: 1 } });
            }
            if (path === '/v2/sessions/same') return Response.json({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                encryptionMode: 'e2ee', dataEncryptionKey: envelope, metadataLayoutVersion: 1, metadataVersion,
                metadata, ownerMetadata: env.ownerMetadata, agentStateVersion: 1, agentState: null, share: null,
            } });
            if (path === '/v2/sessions/access-grants/remove') {
                const { subject } = JSON.parse(String(init?.body)) as { subject: (typeof groups)[number] };
                return Response.json({ changed: activeGroups.delete(subject.groupId), subject });
            }
            if (path === '/v2/sessions/access-context/set') {
                primaryTeamId = null;
                return Response.json({ changed: true, primaryTeamId });
            }
            if (path === '/v2/sessions/access-grants/list') return Response.json({
                visibility: 'complete',
                owner: { kind: 'account', accountId: 'target-account', firstName: 'Owner', lastName: null, username: 'owner', avatarUrl: null },
                primaryTeamId,
                grants: groups.filter(group => activeGroups.has(group.groupId)).map(subject => ({
                    grant: { subject, accessLevel: 'view', canApprovePermissions: false },
                    principal: { ...subject, name: { kind: 'unavailable' }, teamName: 'Team' },
                    allowedTransitions: { accessLevels: ['view'], canChangePermissionDelegation: false, canRemove: true },
                })),
                effectiveAccess: { v: 1, level: 'owner', sources: [{ kind: 'owner' }], capabilities: {
                    readTranscript: true, submitAgentInput: true, editSessionRecords: true,
                    approveRuntimePermissions: true, manageAccess: true, managePermissionDelegation: true,
                    managePublicLink: true, archiveSession: true, renameSession: true, assignResponsibility: true,
                    stopSession: true, deleteSession: true,
                } },
            });
            throw new Error(`Unexpected path ${path}`);
        });
        const scope = { serverId: env.target.id, accountId: 'target-account' };
        for (const [index, subject] of groups.entries()) {
            await executeSessionAccessHttpAction({ scope, availability: 'available', actionId: 'session.access.grant.remove',
                input: { sessionId: 'same', subject } });
            if (index === 0 || primaryTeam !== null) expect((await statement())?.teamIds).toEqual(['team-1']);
        }
        if (primaryTeam !== null) {
            await executeSessionAccessHttpAction({ scope, availability: 'available', actionId: 'session.access.context.set',
                input: { sessionId: 'same', primaryTeamId: null } });
        }
        expect(await statement()).toBeUndefined();
        expect(shareStatementAdmitsAudienceAccountV1(await statement(), 'unselected')).toBe(false);
    }, 180_000);

    it('does not bless a Session snapshot fetched across an Account encryption generation change', async () => {
        const env = await setup({ accountEncryption: 'e2ee' });
        const { Encryption } = await import('@/sync/encryption/encryption');
        const originalCreate = Encryption.createFromContentKeyPair;
        let managerEncryption: typeof Encryption.prototype | null = null;
        vi.spyOn(Encryption, 'createFromContentKeyPair').mockImplementation(async (params) => {
            managerEncryption = await originalCreate(params);
            return managerEncryption;
        });

        const { createSessionAccessClient } = await import('./sessionAccessApi');
        const { encodeBase64 } = await import('@/encryption/base64');
        const { encodeHex } = await import('@/encryption/hex');
        const { encryptDataKeyForRecipientV0 } = await import('@/sync/encryption/directShareEncryption');
        const { signAccountContentKeyBindingV1} = await import('@happier-dev/protocol/crypto/accountContentKeyBindingV1');
        const sessionDataKey = new Uint8Array(32).fill(14);
        const callerEnvelope = encryptDataKeyForRecipientV0(
            sessionDataKey,
            encodeBase64(MANAGER_CONTENT_KEYS.publicKey, 'base64'),
        );
        const recipient = { content: tweetnacl.box.keyPair(), signing: tweetnacl.sign.keyPair() };
        let mutationCalls = 0;
        env.request.mockImplementation(async (url) => {
            const path = new URL(url).pathname;
            if (path === '/v1/account/encryption') return new Response(JSON.stringify({ mode: 'e2ee', updatedAt: 1 }));
            if (path === '/v2/sessions/same') {
                const encryption = managerEncryption;
                if (!encryption) throw new Error('Expected Account encryption context before Session fetch');
                const captured = encryption.getCurrentEncryptionGenerationScope({ serverId: env.target.id });
                encryption.configureNativeCryptoWorker({
                    scope: {
                        accountId: captured.accountId,
                        serverId: captured.serverId,
                        generation: captured.generation + 1,
                    },
                });
                return new Response(JSON.stringify({ session: {
                    id: 'same', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                    encryptionMode: 'e2ee', dataEncryptionKey: callerEnvelope,
                    metadataLayoutVersion: 1, metadataVersion: 1, metadata: env.sharedMetadata, ownerMetadata: env.ownerMetadata,
                    agentStateVersion: 1, agentState: null, share: null,
                } }));
            }
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v2/sessions/access-grants/list') return new Response(JSON.stringify({
                kind: 'legacy', recipientAccountId: 'recipient',
                recipientEd25519Pk: encodeBase64(recipient.signing.publicKey, 'base64url'),
                contentPublicKey: encodeBase64(recipient.content.publicKey, 'base64'),
                contentPublicKeySig: encodeBase64(signAccountContentKeyBindingV1({
                    accountSigningSecretKey: recipient.signing.secretKey,
                    contentPublicKey: recipient.content.publicKey,
                }), 'base64'),
            }));
            if (path === '/v2/sessions/access-grants/set') {
                mutationCalls += 1;
                return new Response('{}');
            }
            throw new Error(`Unexpected path ${path}`);
        });

        await expect(createSessionAccessClient({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            sessionId: 'same',
            availability: 'available',
        }).set({
            subject: { kind: 'account', accountId: 'recipient' },
            accessLevel: 'edit',
            canApprovePermissions: false,
        })).rejects.toMatchObject({ code: 'session_access_stale_scope' });
        expect(mutationCalls).toBe(0);
    });

    it('rechecks Account encryption after sealing and before starting the grant mutation', async () => {
        await import('@/sync/syncEngine');
        const env = await setup({ accountEncryption: 'e2ee' });
        const { Encryption } = await import('@/sync/encryption/encryption');
        const secureRandom = await import('@/platform/cryptoRandom');
        const directShare = await import('@/sync/encryption/directShareEncryption');
        const { encodeBase64 } = await import('@/encryption/base64');
        const { signAccountContentKeyBindingV1} = await import('@happier-dev/protocol/crypto/accountContentKeyBindingV1');
        const sessionDataKey = new Uint8Array(32).fill(11); // opens the fixture's shared metadata
        const callerEnvelope = directShare.encryptDataKeyForRecipientV0(
            sessionDataKey,
            encodeBase64(MANAGER_CONTENT_KEYS.publicKey, 'base64'),
        );
        const recipient = { content: tweetnacl.box.keyPair(), signing: tweetnacl.sign.keyPair() };
        const originalCreate = Encryption.createFromContentKeyPair;
        let managerEncryption: typeof Encryption.prototype | null = null;
        vi.spyOn(Encryption, 'createFromContentKeyPair').mockImplementation(async params => {
            managerEncryption = await originalCreate(params);
            return managerEncryption;
        });
        const originalRandomBytes = secureRandom.getRandomBytes;
        let servedRecipientBinding = false;
        let sealedWithPreparedBinding = false;
        vi.spyOn(secureRandom, 'getRandomBytes').mockImplementation(length => {
            const bytes = originalRandomBytes(length);
            const encryption = managerEncryption;
            if (servedRecipientBinding && !sealedWithPreparedBinding && encryption) {
                sealedWithPreparedBinding = true;
                const captured = encryption.getCurrentEncryptionGenerationScope({ serverId: env.target.id });
                encryption.configureNativeCryptoWorker({ scope: { ...captured, generation: captured.generation + 1 } });
            }
            return bytes;
        });
        const { createSessionAccessClient } = await import('./sessionAccessApi');

        let mutationCalls = 0;
        env.request.mockImplementation(async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v1/account/encryption') return new Response(JSON.stringify({ mode: 'e2ee', updatedAt: 1 }));
            if (path === '/v2/sessions/same' && init?.method === 'PATCH') {
                return Response.json({ success: true, metadataLayoutVersion: 1, sharedMetadata: { version: 2 }, agentState: { version: 1 } });
            }
            if (path === '/v2/sessions/same') return new Response(JSON.stringify({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                encryptionMode: 'e2ee', dataEncryptionKey: callerEnvelope,
                metadataLayoutVersion: 1, metadataVersion: 1, metadata: env.sharedMetadata, ownerMetadata: env.ownerMetadata,
                agentStateVersion: 1, agentState: null, share: null,
            } }));
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v2/sessions/access-grants/list') {
                servedRecipientBinding = true;
                return Response.json({
                    kind: 'legacy', recipientAccountId: 'recipient',
                    recipientEd25519Pk: encodeBase64(recipient.signing.publicKey, 'base64url'),
                    contentPublicKey: encodeBase64(recipient.content.publicKey, 'base64'),
                    contentPublicKeySig: encodeBase64(signAccountContentKeyBindingV1({
                        accountSigningSecretKey: recipient.signing.secretKey,
                        contentPublicKey: recipient.content.publicKey,
                    }), 'base64'),
                });
            }
            if (path === '/v2/sessions/access-grants/set') {
                mutationCalls += 1;
                return new Response('{}');
            }
            throw new Error(`Unexpected path ${path}`);
        });

        await expect(createSessionAccessClient({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            sessionId: 'same',
            availability: 'available',
        }).set({
            subject: { kind: 'account', accountId: 'recipient' },
            accessLevel: 'edit',
            canApprovePermissions: false,
        })).rejects.toMatchObject({ code: 'session_access_stale_scope' });
        expect(sealedWithPreparedBinding).toBe(true);
        expect(mutationCalls).toBe(0);
    });

    it('lets the canonical route reuse a retained recipient envelope when this host cannot reopen the Session DEK', async () => {
        const env = await setup({ accountEncryption: 'e2ee' });
        const { createSessionAccessClient } = await import('./sessionAccessApi');
        const { encodeBase64 } = await import('@/encryption/base64');
        const { encodeHex } = await import('@/encryption/hex');
        const { signAccountContentKeyBindingV1} = await import('@happier-dev/protocol/crypto/accountContentKeyBindingV1');
        const recipient = { content: tweetnacl.box.keyPair(), signing: tweetnacl.sign.keyPair() };
        const grant = {
            subject: { kind: 'account' as const, accountId: 'recipient' },
            accessLevel: 'view' as const,
            canApprovePermissions: false,
        };
        const physicalBodies: unknown[] = [];
        const requestOrigins: string[] = [];
        let retainedTupleState: 'valid' | 'missing' | 'invalid' | 'other_error' = 'valid';
        env.request.mockImplementation(async (url, init) => {
            const parsedUrl = new URL(url);
            requestOrigins.push(parsedUrl.origin);
            const path = parsedUrl.pathname;
            if (path === '/v1/account/encryption') return new Response(JSON.stringify({
                mode: 'e2ee', updatedAt: 1,
            }));
            if (path === '/v2/sessions/same') return new Response(JSON.stringify({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                encryptionMode: 'e2ee', dataEncryptionKey: null,
                metadataLayoutVersion: 1, metadataVersion: 1, metadata: env.sharedMetadata, ownerMetadata: env.ownerMetadata,
                agentStateVersion: 1, agentState: null, share: null,
            } }));
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v2/sessions/access-grants/list') return new Response(JSON.stringify({
                kind: 'legacy', recipientAccountId: 'recipient',
                recipientEd25519Pk: encodeBase64(recipient.signing.publicKey, 'base64url'),
                contentPublicKey: encodeBase64(recipient.content.publicKey, 'base64'),
                contentPublicKeySig: encodeBase64(signAccountContentKeyBindingV1({
                    accountSigningSecretKey: recipient.signing.secretKey,
                    contentPublicKey: recipient.content.publicKey,
                }), 'base64'),
            }));
            if (path === '/v2/sessions/access-grants/set') {
                physicalBodies.push(JSON.parse(String(init?.body)));
                if (retainedTupleState === 'valid') return new Response(JSON.stringify({ changed: true, grant }));
                return new Response(JSON.stringify({
                    error: retainedTupleState === 'other_error'
                        ? 'recipient_key_unavailable'
                        : 'recipient_envelope_required',
                }), { status: 400 });
            }
            throw new Error(`Unexpected path ${path}`);
        });

        await expect(createSessionAccessClient({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            sessionId: 'same',
            availability: 'available',
        }).set(grant)).resolves.toMatchObject({ changed: true });

        expect(physicalBodies).toEqual([{ sessionId: 'same', ...grant }]);
        retainedTupleState = 'missing';
        await expect(createSessionAccessClient({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            sessionId: 'same',
            availability: 'available',
        }).set(grant)).rejects.toMatchObject({ code: 'session_data_key_unavailable' });
        retainedTupleState = 'invalid';
        await expect(createSessionAccessClient({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            sessionId: 'same',
            availability: 'available',
        }).set(grant)).rejects.toMatchObject({ code: 'session_data_key_unavailable' });
        retainedTupleState = 'other_error';
        await expect(createSessionAccessClient({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            sessionId: 'same',
            availability: 'available',
        }).set(grant)).rejects.toMatchObject({ code: 'recipient_key_unavailable' });
        expect(physicalBodies).toEqual([
            { sessionId: 'same', ...grant },
            { sessionId: 'same', ...grant },
            { sessionId: 'same', ...grant },
            { sessionId: 'same', ...grant },
        ]);
        expect(new Set(requestOrigins)).toEqual(new Set([env.targetUrl]));
        expect(env.request.mock.calls
            .filter(([url]) => new URL(url).pathname === '/v2/sessions/access-grants/set')
            .every(([url]) => new URL(url).origin === env.targetUrl)).toBe(true);
    });

    it('trusts Plain, setup-pending, and inconsistent recipient readiness for an E2EE direct grant', async () => {
        await import('@/sync/syncEngine');
        const env = await setup({ accountEncryption: 'e2ee' });
        const { encodeBase64 } = await import('@/encryption/base64');
        const { encryptDataKeyForRecipientV0 } = await import('@/sync/encryption/directShareEncryption');
        const callerEnvelope = encryptDataKeyForRecipientV0(
            new Uint8Array(32).fill(11),
            encodeBase64(MANAGER_CONTENT_KEYS.publicKey, 'base64'),
        );
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        const subject = { kind: 'account' as const, accountId: 'recipient' };
        const grant = { subject, accessLevel: 'view' as const, canApprovePermissions: false };
        const physicalBodies: unknown[] = [];
        let recipientReadiness: Readonly<{ status: string; reason?: string }> | undefined = { status: 'unavailable', reason: 'plain_account' };
        let recipientRequestFailure: string | null = null;
        env.request.mockImplementation(async (url, init) => {
            const path = new URL(url).pathname;
            if (path === '/v1/account/encryption') {
                return new Response(JSON.stringify({ mode: 'e2ee', updatedAt: 1 }));
            }
            if (path === '/v2/sessions/access-grants/list'
                && !JSON.parse(String(init?.body ?? '{}')).prepareRecipientEnvelope) {
                return new Response(JSON.stringify({
                    visibility: 'complete',
                    owner: { kind: 'account', accountId: 'target-account', firstName: 'Owner', lastName: null, username: 'owner', avatarUrl: null },
                    primaryTeamId: null,
                    grants: [],
                    effectiveAccess: {
                        v: 1,
                        level: 'owner',
                        sources: [{ kind: 'owner' }],
                        capabilities: {
                            readTranscript: true, submitAgentInput: true, editSessionRecords: true,
                            approveRuntimePermissions: true, manageAccess: true,
                            managePermissionDelegation: true, managePublicLink: true,
                            archiveSession: true, renameSession: true, assignResponsibility: true,
                            stopSession: true, deleteSession: true,
                        },
                    },
                }));
            }
            if (path === '/v2/sessions/same%2Fid' && init?.method === 'PATCH') {
                return Response.json({ success: true, metadataLayoutVersion: 1, sharedMetadata: { version: 2 }, agentState: { version: 1 } });
            }
            if (path === '/v2/sessions/same%2Fid') {
                return new Response(JSON.stringify({ session: {
                    id: 'same/id', createdAt: 1, updatedAt: 2, seq: 3, active: true, activeAt: 2,
                    encryptionMode: 'e2ee', dataEncryptionKey: callerEnvelope,
                    metadataLayoutVersion: 1, metadataVersion: 1, metadata: env.sharedMetadata, ownerMetadata: env.ownerMetadata,
                    agentStateVersion: 1, agentState: null, share: null,
                } }));
            }
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v2/sessions/access-grants/list') {
                if (recipientRequestFailure) return Response.json({ error: recipientRequestFailure, statusCode: 503 }, { status: 503 });
                return Response.json(recipientReadiness?.status === 'available' ? {
                    kind: 'legacy', recipientAccountId: 'recipient', recipientEd25519Pk: 'A'.repeat(43),
                    contentPublicKey: 'BQ'.padEnd(44, '='), contentPublicKeySig: 'Bg'.padEnd(88, '='),
                } : {
                    kind: 'unavailable', recipientAccountId: 'recipient', reason: recipientReadiness?.reason,
                });
            }
            if (path === '/v2/sessions/access-grants/set') {
                physicalBodies.push(JSON.parse(String(init?.body)));
                return new Response(JSON.stringify({ changed: true, grant }));
            }
            throw new Error(`Unexpected path ${path}`);
        });

        await expect(executeSessionAccessHttpAction({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            availability: 'available',
            actionId: 'session.access.grant.set',
            input: { sessionId: 'same/id', ...grant },
        })).resolves.toEqual({ changed: true, grant });
        recipientReadiness = { status: 'unavailable', reason: 'encryption_setup_required' };
        await expect(executeSessionAccessHttpAction({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            availability: 'available',
            actionId: 'session.access.grant.set',
            input: { sessionId: 'same/id', ...grant },
        })).resolves.toEqual({ changed: true, grant });
        recipientReadiness = { status: 'unavailable', reason: 'encryption_inconsistent' };
        await expect(executeSessionAccessHttpAction({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            availability: 'available',
            actionId: 'session.access.grant.set',
            input: { sessionId: 'same/id', ...grant },
        })).resolves.toEqual({ changed: true, grant });
        // Only a strict authoritative unavailable state permits key-free admission.
        // Missing/malformed readiness, invalid advertised-ready binding and transport
        // failure must not turn into another successful pending grant.
        for (const [readiness, code] of [
            [undefined, 'session_access_invalid_recipient_envelope'],
            [{ status: 'unavailable', reason: 'unknown' }, 'session_access_invalid_recipient_envelope'],
            [{ status: 'available' }, 'session_access_invalid_recipient_envelope'],
        ] as const) {
            recipientReadiness = readiness;
            await expect(executeSessionAccessHttpAction({
                scope: { serverId: env.target.id, accountId: 'target-account' },
                availability: 'available',
                actionId: 'session.access.grant.set',
                input: { sessionId: 'same/id', ...grant },
            })).rejects.toMatchObject({ code });
        }
        recipientReadiness = { status: 'unavailable', reason: 'encryption_inconsistent' };
        for (const [failure, code] of [
            ['unrecognized_failure', 'session_access_request_failed'],
            ['database_transaction_conflict_exhausted', 'database_transaction_conflict_exhausted'],
            ['database_connection_unavailable', 'database_connection_unavailable'],
            ['database_transaction_timeout', 'database_transaction_timeout'],
        ] as const) {
            recipientRequestFailure = failure;
            await expect(executeSessionAccessHttpAction({
                scope: { serverId: env.target.id, accountId: 'target-account' },
                availability: 'available',
                actionId: 'session.access.grant.set',
                input: { sessionId: 'same/id', ...grant },
            })).rejects.toMatchObject({ code, status: 503 });
        }
        expect(physicalBodies).toEqual([
            { sessionId: 'same/id', ...grant },
            { sessionId: 'same/id', ...grant },
            { sessionId: 'same/id', ...grant },
        ]);
        expect(readTransientAvailabilityFailure('database_transaction_timeout')).toMatchObject({
            code: 'database_transaction_timeout', effectMayHaveApplied: true,
        });
        expect(readTransientAvailabilityFailure('database_transaction_conflict_exhausted')).toMatchObject({
            effectMayHaveApplied: false,
        });
    });

    it('publishes a public link through the declared Action transport at the exact Home', async () => {
        const env = await setup();
        const { createSessionAccessClient } = await import('./sessionAccessApi');
        const { Modal } = await import('@/modal');
        // Removing a public link asks this present user first; the dialog is the native boundary.
        vi.spyOn(Modal, 'confirm').mockResolvedValue(true);
        vi.spyOn(Modal, 'show').mockImplementation(config => {
            (config as unknown as { props: { onAnswer(confirmed: boolean): void } }).props.onAnswer(true);
            return 'public-link-review';
        });
        const bodies: Array<Record<string, unknown>> = [];
        env.request.mockImplementation(async (url, init) => {
            const path = new URL(url).pathname;
            if (path.includes('/account/encryption')) return new Response(JSON.stringify({ mode: 'plain', updatedAt: 1 }));
            if (path === '/v2/sessions/same') return new Response(JSON.stringify({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 0, active: true, activeAt: 2,
                encryptionMode: 'plain', dataEncryptionKey: null, metadataVersion: 1, metadata: '{}',
                agentStateVersion: 1, agentState: null, share: null,
            } }));
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v1/public-shares') {
                if (init?.method === 'POST') {
                    bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
                    return new Response(JSON.stringify({ publicShare: {
                        id: 'publication', sessionId: 'same', expiresAt: null, maxUses: 4,
                        useCount: 0, isConsentRequired: true, createdAt: 1, updatedAt: 5,
                        keyDerivation: 'fragment_v1',
                    }, viewerOrigin: 'https://public.example' }));
                }
            }
            if (path === '/v1/sessions/same/public-share') {
                if (init?.method === 'DELETE') return new Response(JSON.stringify({ success: true }));
                return new Response(JSON.stringify({ publicShare: null }));
            }
            throw new Error(`Unexpected path ${path}`);
        });

        // Publication has its own released decision, so a Home without gated
        // collaboration must still reach it.
        const client = createSessionAccessClient({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            sessionId: 'same',
            availability: 'unavailable',
        });
        await expect(client.getPublicLink()).resolves.toBeNull();
        await expect(client.createPublicLink({ maxUses: 4, isConsentRequired: true, networkOff: false })).resolves.toEqual({
            id: 'publication', expiresAt: null, maxUses: 4, useCount: 0, isConsentRequired: true, updatedAt: 5,
            keyDerivation: 'fragment_v1', viewerOrigin: 'https://public.example',
            url: expect.stringMatching(/^https:\/\/public.example\/s\/[^#]+#k=.+$/),
        });
        await expect(client.removePublicLink()).resolves.toEqual({ changed: true });

        // The public Action input is secret-free; only this trusted host adds
        // the independent lookup, and a plain Session carries no wrapped key.
        expect(bodies).toHaveLength(1);
        // `sessionId` is a declared path parameter, so the descriptor binder consumes
        // it into the URL and it must not be duplicated into the released body.
        expect(env.request.mock.calls.some(([url, init]) =>
            new URL(url).pathname === '/v1/public-shares' && init?.method === 'POST')).toBe(true);
        expect(bodies[0]).not.toHaveProperty('sessionId');
        expect(bodies[0]).toHaveProperty('subject', { kind: 'session', id: 'same' });
        expect(bodies[0]).toMatchObject({ maxUses: 4, isConsentRequired: true });
        expect(String(bodies[0]!.lookupId)).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(bodies[0]).toHaveProperty('keyDerivation', 'fragment_v1');
        expect(bodies[0]).not.toHaveProperty('token');
        expect(bodies[0]).not.toHaveProperty('encryptedDataKey');
        expect(bodies[0]).not.toHaveProperty('networkOff');
        expect(env.request.mock.calls.every(([url]) => new URL(url).origin === env.targetUrl)).toBe(true);
        // A loose older writer may accept and discard the new setting. Its 2xx
        // response must not claim that the requested privacy policy was applied.
        await expect(client.createPublicLink({ maxUses: 4, isConsentRequired: true, networkOff: true }))
            .rejects.toMatchObject({ code: 'outcome_unknown' });
        expect(bodies[1]).toHaveProperty('networkOff', true);
    });

    it.each(['plain', 'e2ee'] as const)('replays one lost public-link create for a %s Session with the identical physical body', async (mode) => {
        const { Modal } = await import('@/modal');
        vi.spyOn(Modal, 'confirm').mockResolvedValue(true);
        const env = await setup({ accountEncryption: mode });
        const { encryptDataKeyForRecipientV0 } = await import('@/sync/encryption/directShareEncryption');
        const { encodeBase64 } = await import('@/encryption/base64');
        const callerEnvelope = encryptDataKeyForRecipientV0(new Uint8Array(32).fill(11),
            encodeBase64(MANAGER_CONTENT_KEYS.publicKey, 'base64'));
        const { createSessionAccessClient } = await import('./sessionAccessApi');
        const bodies: string[] = [];
        let sessionReads = 0;
        env.request.mockImplementation(async (url, init) => {
            const path = new URL(url).pathname;
            if (path.includes('/account/encryption')) return new Response(JSON.stringify({ mode, updatedAt: 1 }));
            if (path === '/v2/sessions/same') {
                sessionReads += 1;
                return new Response(JSON.stringify({ session: {
                    id: 'same', createdAt: 1, updatedAt: 2, seq: 0, active: true, activeAt: 2,
                    encryptionMode: mode, metadataVersion: 1,
                    ...(mode === 'e2ee'
                        ? { dataEncryptionKey: callerEnvelope, metadataLayoutVersion: 1, metadata: env.sharedMetadata, ownerMetadata: env.ownerMetadata }
                        : { dataEncryptionKey: null, metadata: '{}' }),
                    agentStateVersion: 1, agentState: null, share: null,
                } }));
            }
            if (path.endsWith('/turns')) return Response.json({ error: 'not_found' }, { status: 404 });
            if (path === '/v1/public-shares') {
                bodies.push(String(init?.body));
                if (bodies.length === 1) throw new TypeError('response lost after dispatch');
                return new Response(JSON.stringify({ publicShare: {
                    id: 'publication', expiresAt: null, maxUses: null, useCount: 0,
                    isConsentRequired: false, createdAt: 1, updatedAt: 2,
                    keyDerivation: 'fragment_v1',
                }, viewerOrigin: 'https://public.example' }));
            }
            throw new Error(`Unexpected path ${path}`);
        });

        await expect(createSessionAccessClient({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            sessionId: 'same',
            availability: 'available',
            onPublicLinkIssued: () => {},
        }).createPublicLink({ isConsentRequired: false })).resolves.toMatchObject({ id: 'publication' });

        expect(sessionReads).toBe(1);
        expect(bodies).toHaveLength(2);
        expect(JSON.parse(bodies[0]!).encryptedDataKey).toEqual(mode === 'e2ee' ? expect.any(String) : undefined);
        expect(bodies[1]).toBe(bodies[0]);
    });

    it.each([
        ['public link', 'plain'],
        ['public link', 'e2ee'],
        ['person', 'plain'],
        ['person', 'e2ee'],
    ] as const)('presents a missing key when sharing an owned encrypted Session by %s on a %s Account', async (sharing, accountEncryption) => {
        const { Modal } = await import('@/modal');
        vi.spyOn(Modal, 'confirm').mockResolvedValue(true);
        const env = await setup({ accountEncryption });
        const { createSessionAccessClient } = await import('./sessionAccessApi');
        const { presentSessionAccessFailure } = await import('@/components/sessions/access/presentSessionAccessFailure');
        const { t } = await import('@/text');
        env.request.mockImplementation(async (url) => {
            const path = new URL(url).pathname;
            if (path === '/v1/account/encryption') return Response.json({ mode: accountEncryption, updatedAt: 1 });
            if (path === '/v2/sessions/same') return Response.json({ session: {
                id: 'same', createdAt: 1, updatedAt: 2, seq: 0, active: false, activeAt: 2,
                encryptionMode: 'e2ee', dataEncryptionKey: null, metadataLayoutVersion: 1,
                metadataVersion: 1, metadata: env.sharedMetadata, ownerMetadata: env.ownerMetadata,
                agentStateVersion: 1, agentState: null, share: null,
            } });
            if (path === '/v2/sessions/access-grants/set') return Response.json({ error: 'recipient_envelope_required' }, { status: 400 });
            throw new Error(`Unexpected path ${path}`);
        });

        const client = createSessionAccessClient({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            sessionId: 'same',
            availability: 'available',
        });
        const attempt = sharing === 'public link'
            ? client.createPublicLink({ isConsentRequired: false, networkOff: true })
            : client.set({
                subject: { kind: 'account', accountId: 'recipient' },
                accessLevel: 'view',
                canApprovePermissions: false,
            });
        const error = await attempt.catch((failure: unknown) => failure);

        expect(presentSessionAccessFailure(error, { outcomeUnknown: true })).toMatchObject({
            code: 'session_data_key_unavailable',
            message: accountEncryption === 'plain'
                ? "This session was encrypted before you turned encryption off, so it can't be shared. Continue it in a new session to share it."
                : t('errors.operationFailed'),
        });
    });

    it('separates a pre-dispatch cancellation from a lost publication response', async () => {
        const env = await setup();
        const { executeSessionAccessHttpAction, SessionAccessApiError } = await import('./sessionAccessApi');
        const aborted = new AbortController();
        aborted.abort();
        await expect(executeSessionAccessHttpAction({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            availability: 'available',
            actionId: 'session.public_link.remove',
            input: { sessionId: 'same' },
            signal: aborted.signal,
        })).rejects.toMatchObject({ code: 'cancelled' });
        expect(env.request).not.toHaveBeenCalled();

        // A 2xx acknowledgement this host cannot use leaves the committed
        // outcome unproven; the mutation is never replayed or inverted.
        env.request.mockImplementation(async () => new Response('not json', { status: 200 }));
        await expect(executeSessionAccessHttpAction({
            scope: { serverId: env.target.id, accountId: 'target-account' },
            availability: 'available',
            actionId: 'session.public_link.remove',
            input: { sessionId: 'same' },
        })).rejects.toMatchObject({ code: 'outcome_unknown' });
        expect(env.request.mock.calls).toHaveLength(1);
    });

    it('treats an already-absent publication as the settled desired state and keeps typed refusals', async () => {
        const env = await setup();
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        const request = {
            scope: { serverId: env.target.id, accountId: 'target-account' },
            availability: 'available' as const,
            actionId: 'session.public_link.remove' as const,
            input: { sessionId: 'same' },
        };
        env.request.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Share not found' }), { status: 404 }));
        await expect(executeSessionAccessHttpAction(request)).resolves.toEqual({ changed: false });

        env.request.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'not_found' }), { status: 404 }));
        await expect(executeSessionAccessHttpAction(request)).rejects.toMatchObject({ code: 'session_access_sharing_unavailable' });

        env.request.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'session_access_forbidden' }), { status: 403 }));
        await expect(executeSessionAccessHttpAction(request)).rejects.toMatchObject({ code: 'session_access_forbidden' });
    });

    it('rejects stale Accounts before mutation and never falls back after a current route error', async () => {
        const env = await setup();
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        const args = { scope: { serverId: env.target.id, accountId: 'wrong-account' },
            availability: 'available' as const, actionId: 'session.access.grants.list' as const,
            input: { sessionId: 'same' } };
        await expect(executeSessionAccessHttpAction(args)).rejects.toThrow();
        expect(env.request).not.toHaveBeenCalled();
        env.request.mockImplementation(async () => new Response(JSON.stringify({ error: 'session_access_forbidden' }), { status: 403 }));
        await expect(executeSessionAccessHttpAction({ ...args, scope: { ...args.scope, accountId: 'target-account' } })).rejects.toMatchObject({ code: 'session_access_forbidden', status: 403 });
        expect(env.request.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/v2/sessions/access-grants/list']);
    });

    it('distinguishes the canonical feature-gate 404 from a typed missing Session', async () => {
        const env = await setup();
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        const request = {
            scope: { serverId: env.target.id, accountId: 'target-account' },
            availability: 'available' as const,
            actionId: 'session.access.grants.list' as const,
            input: { sessionId: 'same' },
        };

        env.request.mockResolvedValueOnce(new Response(
            JSON.stringify({ error: 'not_found' }),
            { status: 404, headers: { 'Content-Type': 'application/json' } },
        ));
        // The feature gate withheld the route because this Home's sharing is off.
        await expect(executeSessionAccessHttpAction(request)).rejects.toMatchObject({
            code: 'session_access_sharing_unavailable',
            status: 404,
        });
        // The same cause is named before any request when the Home's decision is already known.
        await expect(executeSessionAccessHttpAction({ ...request, availability: 'unavailable' })).rejects.toMatchObject({
            code: 'session_access_sharing_unavailable',
        });

        env.request.mockResolvedValueOnce(new Response(
            JSON.stringify({ error: 'session_access_session_not_found' }),
            { status: 404, headers: { 'Content-Type': 'application/json' } },
        ));
        await expect(executeSessionAccessHttpAction(request)).rejects.toMatchObject({
            code: 'session_access_session_not_found',
            status: 404,
        });
    });

    it('refuses private output fields and treats an issued removal as uncertain after credentials change', async () => {
        const env = await setup();
        const { executeSessionAccessHttpAction } = await import('./sessionAccessApi');
        const args = { scope: { serverId: env.target.id, accountId: 'target-account' },
            availability: 'available' as const, actionId: 'session.access.grant.remove' as const,
            input: { sessionId: 'same', subject: { kind: 'account', accountId: 'recipient' } } };
        env.request.mockImplementation(async () => new Response(JSON.stringify({ changed: true, subject: args.input.subject, encryptedDataKey: 'private' })));
        await expect(executeSessionAccessHttpAction(args)).rejects.toThrow();
        env.request.mockImplementation(async () => {
            await env.TokenStorage.setCredentialsForServerUrl(env.targetUrl, { serverId: env.target.id }, { token: env.token('next-account') });
            return new Response(JSON.stringify({ changed: true, subject: args.input.subject }));
        });
        await expect(executeSessionAccessHttpAction(args)).rejects.toMatchObject({ code: 'outcome_unknown' });
        expect(env.request).toHaveBeenCalledTimes(2);
    });

});
