import { describe, expect, it, vi } from 'vitest';
import { act, createDeferred, renderScreen } from '@/dev/testkit';
import { createElement } from 'react';
import { ArtifactReadBatchHttpInputV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { createAccountTokenForTests } from '@/dev/testkit/fixtures/accountToken';
import { createRotatedRecoveryAccountFixture } from '@/dev/testkit/fixtures/rotatedRecoveryAccount';
import { installWebLockManagerMock } from '@/auth/storage/tokenStorage.web.testHelpers';
import { adoptHomeProfile } from '@/sync/domains/server/serverProfiles';
import { resolveScopedAccountEncryption } from '@/sync/encryption/scopedAccountEncryption';
import { resetRuntimeFetch, setRuntimeFetch } from '@/utils/system/runtimeFetch';
import { ACCOUNT_RECOVERY_HISTORY_PATH_V1 } from '@happier-dev/protocol/auth/accountRecoveryRotation';
import { createArtifactReadBatchHttpResponse } from '@/dev/testkit/harness/artifactStoreBoundary';
import { installSessionOpsNetworkBoundary } from '@/dev/testkit/harness/sessionOpsNetworkBoundary';
import { DISCUSSION_MESSAGE_REACTIONS_ACCEPT_V1, DiscussionAttentionQueryV1Schema, DiscussionCreateRequestV1Schema, DiscussionCreateResponseV1Schema, DiscussionListResponseV1Schema, DiscussionPostRequestV1Schema, type DiscussionCreateRequestV1, type DiscussionCreateResponseV1, type DiscussionPostRequestV1 } from '@happier-dev/protocol/discussions/api';
import { DiscussionInviteRequestV1Schema, DiscussionOwnerTransferRequestV1Schema } from '@happier-dev/protocol/discussions/participants';
import { DiscussionCreateResultV1Schema, DiscussionListResultV1Schema, DiscussionPostResultV1Schema } from '@happier-dev/protocol/discussions/actions';
import { CanvasEditProposeInputV1Schema, prepareCanvasDiscussionMutationV1 } from '@happier-dev/protocol/artifacts/artifactCollaborationActionsV1';
import { CoordinationMessageRefV1Schema } from '@happier-dev/protocol/discussions/messageRefs';
import { emptyItemSharesV1, setItemShareAudiencesV1 } from '@happier-dev/protocol/teams/itemShareRecordV1';
import { deriveDiscussionIdV1 } from '@happier-dev/protocol/discussions/sealedIdentityV1';
import { createDiscussionActionAdapter, createDiscussionClient, createDiscussionStoredContentCodec, readDiscussionAttentionPage } from './discussionActions';
import { createArtifactAccessApi } from '@/sync/api/artifacts/apiArtifacts';
import { MessageReactionMutationV1Schema, type ReactionFactV1 } from '@happier-dev/protocol/expressions/reactionsV1';
import { Encryption } from '@/sync/encryption/encryption';
import { createFakeCryptoWorker } from '@/sync/encryption/nativeCryptoWorker/fakeCryptoWorker';
import { DiscussionAccessGrantsListResponseV1Schema, DiscussionRecipientKeyEnvelopeCommitInputV1Schema,
    type DiscussionRecipientKeyEnvelopeCommitInputV1 } from '@happier-dev/protocol/discussions/access';
import { ENCRYPTED_DATA_KEY_LEGACY_TAG, ENCRYPTED_DATA_KEY_OTHER_TAG, readEncryptedDataKeyEnvelopeV1Base64Tag } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1, ACCOUNT_ENCRYPTION_SEAL_CURRENTNESS_PATH_V1 } from '@happier-dev/protocol/account/encryptionMode';
import { createPlainAccountEncryptionCurrentnessFixture, createSealingLegacyAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { sealAccountRecipientDataKey } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { makeSignedAccountResourceRecipient } from '@/dev/testkit/harness/accountResourceRecipient';
import { readDiscussionMentionedParticipantIdsV1 } from '@happier-dev/protocol/discussions/content';
import { deriveDiscussionMutationEqualityTagV1, serializeDiscussionMutationEqualityIntentV1 } from '@happier-dev/protocol/discussions/equality';
import { SessionInputSourceSessionV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { INTERNAL_TASK_SOURCE_V1, internalTaskLocalRefV1, TriageEntryRefV1Schema } from '@happier-dev/protocol/tasks/entryRefV1';
import { createUiTaskResourceCrypto } from '@/sync/encryption/taskResourceCrypto';
import { hashBinaryContent, createBinaryContentEncryption, openBinaryContent } from '@/sync/encryption/binaryContent';
import { executeDocDiscussionWriteV1 } from '@happier-dev/protocol/actions/executor/docCollaborationActions';
import { createActionExecutor } from '@happier-dev/protocol';
import { readBinaryUploadFrameV1, decodeDiscussionUploadMetadataV1 } from '@happier-dev/transfers';
import { SERVER_HTTP_REQUEST_MAX_BODY_UTF8_BYTES_V1 } from '@happier-dev/protocol/server/http/requestBodyBoundsV1';
import { prepareAttachmentPayloads } from '@/sync/domains/attachments/prepareAttachmentPayloads';
import { buildDiscussionContent } from '@/components/discussions/discussionComposerDocument';
import { makeRegistryAssetMessageReferenceV1 } from '@happier-dev/protocol/registries';
import { readDiscussionMessagePreview } from '@/components/discussions/discussionTimelineProjection';
import { t } from '@/text';

// Browser HTTP is this suite's platform boundary; native URI custody has its own real-sink tests.
vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());

const scope = { serverId: 'home-a', accountId: 'account-a' };
const recipientHome = 'srv_discussion_test';
const ownerSecret = new Uint8Array(32).fill(7);
const sealingCurrentnessByHome = new Map<string, ReturnType<typeof createSealingLegacyAccountEncryptionCurrentnessFixture>>();

async function enrolledDiscussionReader(homeId: string, accountId: string, recoverySecret: Uint8Array) {
    const { projection, verified } = await makeSignedAccountResourceRecipient({ homeId, accountId, recoverySecret });
    return {
        recipientAccountId: accountId,
        contentKey: { status: 'unavailable', reason: 'encryption_setup_required' } as const,
        contentPublicKeyFingerprint: verified.bindingFingerprint,
        ...projection,
    };
}
const content = { v: 1 as const, parts: [{ t: 'text' as const, text: 'Ready?' }] };
const input = { creationLocalId: 'create-local', title: 'Release readiness', firstMessage: { localId: 'message-local', content } };
/** The Home and the creator's device derive the same id. */
const createdId = deriveDiscussionIdV1({ createdByAccountId: scope.accountId, creationLocalId: input.creationLocalId })!;
const sharedWith = (...accountIds: string[]) => setItemShareAudiencesV1(emptyItemSharesV1('discussion'), [{ id: createdId, audience: { accountIds, teamIds: [], groupIds: [] } }]);
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const artifactAccess = (request: ReturnType<typeof http>['request']) =>
    createArtifactAccessApi({ token: createAccountTokenForTests(scope.accountId) }, { request, serverId: scope.serverId });

/** HTTP is the boundary; mutation body, response, cipher and opened schemas remain real. */
function http(mode: 'plain' | 'e2ee', loseCreate = false, losePost = false, homeId = recipientHome) {
    let stored: DiscussionCreateResponseV1 | null = null;
    const creates: DiscussionCreateRequestV1[] = [];
    const posts: DiscussionPostRequestV1[] = [];
    const messages: DiscussionCreateResponseV1['firstMessage'][] = [];
    const request = async (path: string, init?: RequestInit): Promise<Response> => {
        const url = new URL(path, 'https://home.invalid');
        const currentnessPath = url.pathname + url.search;
        if (currentnessPath === ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1 || currentnessPath === ACCOUNT_ENCRYPTION_SEAL_CURRENTNESS_PATH_V1) {
            if (mode === 'plain') return json(createPlainAccountEncryptionCurrentnessFixture());
            let currentness = sealingCurrentnessByHome.get(homeId);
            if (!currentness) {
                currentness = createSealingLegacyAccountEncryptionCurrentnessFixture({
                    secret: ownerSecret, homeId, accountId: scope.accountId,
                });
                sealingCurrentnessByHome.set(homeId, currentness);
            }
            return json(await currentness);
        }
        const source = /^\/v1\/artifacts\/([^/]+)\/access\/recipients$/.exec(url.pathname);
        if (source) return json({ artifactId: decodeURIComponent(source[1]!), ownerAccountId: scope.accountId,
            access: 'owner', encryptionMode: 'plain', dataEncryptionKey: null, callerDataEncryptionKey: null, recipients: [] });
        if (url.pathname === '/v1/discussions' && init?.method === 'GET') {
            const creationId = url.searchParams.get('creationLocalId');
            if ((url.searchParams.has('anchorDocArtifactId') || url.searchParams.has('anchorCanvasArtifactId')) && stored) {
                const { content: _latestContent, ...latestMessage } = stored.discussion.latestMessage;
                return json({ discussions: [{ ...stored.discussion, latestMessage, firstMessage: stored.firstMessage }], nextCursor: null });
            }
            return json({ discussions: stored && url.searchParams.get('state') !== 'archived'
                && (!creationId || stored.discussion.creationLocalId === creationId) ? [stored.discussion] : [], nextCursor: null });
        }
        if (url.pathname === '/v1/discussions' && init?.method === 'POST') {
            const body = DiscussionCreateRequestV1Schema.parse(JSON.parse(String(init.body)));
            creates.push(body);
            if (stored) {
                if (body.creationLocalId !== stored.discussion.creationLocalId
                    || JSON.stringify(body.creationEqualityEvidenceV1) !== JSON.stringify(creates[0]?.creationEqualityEvidenceV1)) {
                    return json({ error: 'discussion_idempotency_conflict' }, 409);
                }
            } else {
                const id = deriveDiscussionIdV1({ createdByAccountId: scope.accountId, creationLocalId: body.creationLocalId, anchor: body.anchor }) ?? createdId;
                const firstMessage = { id: 'committed-message', discussionId: id, localId: body.firstMessage.localId,
                    seq: 1, authorAccountId: scope.accountId, accountActor: { v: 1, accountId: scope.accountId, profile: null },
                    producerV1: null, content: body.firstMessage.content, mentionedAccountIds: body.firstMessage.mentionedAccountIds,
                    ...(body.firstMessage.replyTarget ? { replyTarget: body.firstMessage.replyTarget } : {}), createdAt: 10 };
                const { content: _content, mentionedAccountIds: _mentions, discussionId: _discussion, replyTarget: _target, ...latestMessage } = firstMessage;
                stored = DiscussionCreateResponseV1Schema.parse({
                    discussion: { id, ownerAccountId: scope.accountId, encryptionMode: mode,
                        anchor: body.anchor ?? null, access: 'owner', keyReadiness: true, dataEncryptionKey: body.dataEncryptionKey ?? null,
                        creationLocalId: body.creationLocalId, titleContent: body.titleContent,
                        latestMessage: { ...latestMessage, content: body.firstMessage.content },
                        messageSeq: 1, lastReadSeq: 1, unreadCount: 0, unreadMentionCount: 0,
                        recentAuthorAccountIds: [scope.accountId], archivedAt: null,
                        capabilities: { postMessages: true, rename: true, archive: true, restore: false, askAgent: true, sendToSession: true, manageAccess: true, leave: false } },
                    firstMessage,
                });
                messages.push(stored.firstMessage);
            }
            if (loseCreate) { loseCreate = false; throw new TypeError('response lost after commit'); }
            return json(stored);
        }
        if (url.pathname === `/v1/discussions/${stored?.discussion.id}` && stored) return json({ discussion: stored.discussion });
        if (url.pathname === `/v1/discussions/${stored?.discussion.id}/data-key/recipients` && stored) {
            return json({ discussionId: stored.discussion.id, ownerAccountId: scope.accountId, access: 'owner', encryptionMode: mode,
                dataEncryptionKey: stored.discussion.dataEncryptionKey, callerDataEncryptionKey: stored.discussion.dataEncryptionKey,
                recipients: [] });
        }
        if (url.pathname === `/v1/discussions/${stored?.discussion.id}/messages` && init?.method === 'POST' && stored) {
            const body = DiscussionPostRequestV1Schema.parse(JSON.parse(String(init.body)));
            posts.push(body);
            let message = messages.find(row => row.localId === body.localId);
            if (!message) {
                message = { ...stored.firstMessage, id: `message-${messages.length + 1}`, seq: messages.length + 1,
                    localId: body.localId, content: body.content, mentionedAccountIds: body.mentionedAccountIds,
                    ...(body.replyTarget ? { replyTarget: body.replyTarget } : {}) };
                messages.push(message);
            }
            if (losePost) { losePost = false; throw new TypeError('response lost after commit'); }
            return json({ message, messageSeq: messages.length });
        }
        if (url.pathname.endsWith('/messages') && stored) return json({ messages, hasMoreOlder: false, messageSeq: messages.length });
        return json({ error: 'discussion_not_found' }, 404);
    };
    return { request, creates, posts, messages, readStored: () => stored,
        replaceStored: (value: DiscussionCreateResponseV1) => { stored = value; } };
}

async function adapter(mode: 'plain' | 'e2ee', transport: ReturnType<typeof http>, serverId = scope.serverId, serverIdentityId = recipientHome,
    commented: Readonly<{ dataKey: Uint8Array; ownerAccountId?: string }> | null = null) {
    const secret = ownerSecret;
    const encryption = mode === 'e2ee' ? await Encryption.create(secret) : null;
    return createDiscussionActionAdapter({ scope: { ...scope, serverId }, serverIdentityId, request: transport.request,
        readSourceArtifactRecipients: artifactAccess(transport.request).readRecipients,
        openCommentedArtifact: async () => commented,
        accountMode: mode, encryption, availability: 'available' });
}
const context = { surface: 'ui' as const, serverId: scope.serverId };

it('seals and opens an E2EE post with the held envelope and keeps the cold summary fallback', async () => {
    const transport = http('e2ee');
    const owner = await adapter('e2ee', transport);
    await owner({ actionId: 'discussion.create', input, context });
    const details = await owner({ actionId: 'discussion.get', input: { discussionId: createdId }, context });
    const { DiscussionDetailsResultV1Schema } = await import('@happier-dev/protocol/discussions/actions');
    const summary = DiscussionDetailsResultV1Schema.parse(details).discussion;
    const encryption = await Encryption.create(new Uint8Array(32).fill(7));
    const calls: string[] = [];
    const request: typeof transport.request = (path, init) => {
        calls.push(`${init?.method} ${path}`);
        return transport.request(path, init);
    };
    const options = { scope, request, encryption, availability: 'available' } as const;
    const send = async (localId: string, hold: boolean) => {
        const execute = createDiscussionActionAdapter({ ...options, ...(hold ? { mutationKeyContext: summary } : {}) });
        return execute({ actionId: 'discussion.reply', context, input: { discussionId: summary.id, localId, content,
            replyTarget: { kind: 'message', messageId: transport.messages[0]!.id } } });
    };
    expect(await send('warm', true)).toMatchObject({ message: { content, seq: 2 } });
    expect(transport.posts[0]).toMatchObject({ content: { t: 'encrypted' } });
    expect(calls.splice(0)).toEqual([`POST /v1/discussions/${createdId}/messages`]);
    expect(await send('cold', false)).toMatchObject({ message: { content, seq: 3 } });
    expect(calls).toEqual([`GET /v1/discussions/${createdId}`, `POST /v1/discussions/${createdId}/messages`]);
});

describe('Discussion key-opening demand', () => {
    it('sends and reads an E2EE reaction using the admitted Discussion key without rereading before the write', async () => {
        const transport = http('e2ee');
        const encryption = await Encryption.create(new Uint8Array(32).fill(7));
        const owner = await adapter('e2ee', transport);
        await owner({ actionId: 'discussion.create', input, context });
        const stored = transport.readStored()!;
        const reaction = { kind: 'unicode', emoji: '👍' } as const;
        const facts: ReactionFactV1[] = [];
        const request = vi.fn(async (path: string, init?: RequestInit) => {
            if (init?.method === 'GET') {
                if (!path.includes('/messages?')) return transport.request(path, init);
                const reactions = new Headers(init.headers).get('accept') === DISCUSSION_MESSAGE_REACTIONS_ACCEPT_V1
                    ? { reactions: facts } : {};
                return json({ messages: [{ ...stored.firstMessage, ...reactions }], hasMoreOlder: false, messageSeq: 1 });
            }
            const body = MessageReactionMutationV1Schema.parse(JSON.parse(String(init?.body)));
            if (body.operation !== 'add') throw new Error('Expected reaction add');
            expect(body.encryptedPayload.t).toBe('encrypted');
            expect(String(init?.body)).not.toContain(reaction.emoji);
            facts.push({ targetKind: 'discussion_message', targetId: stored.firstMessage.id, actorId: scope.accountId,
                equalityToken: body.equalityToken, encryptedPayload: body.encryptedPayload });
            return json({ facts });
        });
        const execute = createDiscussionActionAdapter({ scope, availability: 'available', encryption, request, mutationKeyContext: stored.discussion });
        const executor = createActionExecutor({ discussionAction: execute });
        const intent = { discussionId: stored.discussion.id, messageId: stored.firstMessage.id, change: { operation: 'add', reaction } };
        await expect(executor.execute('discussion.reaction.mutate', intent, { ...context, authority: 'account_automation' }))
            .resolves.toMatchObject({ ok: false, errorCode: 'present_user_required' });
        expect(request).not.toHaveBeenCalled();
        const outcome = await executor.execute('discussion.reaction.mutate', intent, { ...context, authority: 'present_user' });
        expect(request).toHaveBeenCalledExactlyOnceWith(`/v1/discussions/${createdId}/messages/${stored.firstMessage.id}/reactions`,
            expect.objectContaining({ method: 'PUT' }));
        expect(outcome).toMatchObject({ ok: true, result: { ok: true, reactions: [{ actorId: scope.accountId, reaction }] } });
        const read = await execute({ actionId: 'discussion.read', context,
            input: { discussionId: stored.discussion.id, messageId: stored.firstMessage.id } });
        expect(read).toMatchObject({ messages: [{ reactions: [{ actorId: scope.accountId, reaction }] }] });
    });

    it.each(['inline', 'portable'] as const)('keeps a Team pack reference encrypted and shows the sticker label to a Discussion guest (%s)', async (format) => {
        const transport = http('e2ee');
        const owner = await adapter('e2ee', transport);
        const packId = '08579ca1-fd35-41c5-9296-c71aa8006c6d';
        const locator = { packId, assetId: 'wave', version: '1', label: 'wave' };
        const sticker = { v: 1 as const, parts: [format === 'inline'
            ? { t: 'reference' as const, reference: makeRegistryAssetMessageReferenceV1(locator) }
            : { t: 'expression' as const, attachment: {
                v: 1 as const, instanceId: 'wave', attachment: { pluginId: 'happier.core', localId: 'expression' }, key: 'wave',
                value: { kind: 'pack_asset', ...locator }, presentation: { label: 'wave', typeLabel: 'Sticker' },
            } }] };
        await owner({ actionId: 'discussion.create', input: { ...input, firstMessage: { ...input.firstMessage, content: sticker } }, context });
        expect(transport.creates[0]?.firstMessage.content).toMatchObject({ t: 'encrypted' });
        expect(JSON.stringify(transport.creates[0])).not.toContain(packId);
        expect(transport.creates[0]?.firstMessage.mentionedAccountIds).toEqual([]);

        const current = transport.readStored()!;
        const ownerEncryption = await Encryption.create(ownerSecret);
        const guestSecret = new Uint8Array(32).fill(8);
        const guestEncryption = await Encryption.create(guestSecret);
        const discussionKey = await ownerEncryption.decryptEncryptionKey(current.discussion.dataEncryptionKey!, { ...scope, dataKeyPurpose: 'discussion' });
        if (!discussionKey) throw new Error('The owner must open the committed Discussion key');
        const guestEnvelope = await guestEncryption.encryptEncryptionKey(discussionKey, { suite: 'legacy', purpose: 'discussion' });
        if (!guestEnvelope) throw new Error('The guest must receive a Discussion key envelope');
        const row = { ...current.discussion, dataEncryptionKey: encodeBase64(guestEnvelope) };
        const guest = createDiscussionActionAdapter({ scope: { ...scope, accountId: 'guest' }, encryption: guestEncryption,
            availability: 'available', request: async (path, init) => path === `/v1/discussions/${createdId}`
                ? json({ discussion: row }) : transport.request(path, init) });
        const { DiscussionReadResultV1Schema } = await import('@happier-dev/protocol/discussions/actions');
        const opened = DiscussionReadResultV1Schema.parse(await guest({ actionId: 'discussion.read', input: { discussionId: row.id }, context }));
        expect(opened.messages[0]?.content).toEqual(sticker);
        expect(readDiscussionMessagePreview(opened.messages[0]?.content ?? null)).toBe(format === 'inline'
            ? ':wave:' : `${t('agentInput.expressions.typeSticker')} · wave`);

        const network = await installSessionOpsNetworkBoundary();
        try {
            const home = await network.addHome('https://discussion-asset-visibility.test', 'guest', {
                encryptionMode: 'e2ee',
                credentials: { token: createAccountTokenForTests('guest'), secret: encodeBase64(guestSecret) },
            });
            const { captureActionAccountTransport } = await import('@/sync/ops/actions/actionAccountContext');
            const account = await captureActionAccountTransport({ serverId: home.id, accountId: home.accountId });
            try {
                const exactRead = createDeferred<{ ids: readonly string[]; authenticated: boolean }>();
                network.setHttpResponder(async (request, init) => {
                    if (new URL(String(request)).pathname !== '/v1/artifacts/read') return null;
                    const input = ArtifactReadBatchHttpInputV1Schema.parse(JSON.parse(String(init?.body)));
                    exactRead.resolve({ ids: input.artifactIds, authenticated: new Headers(init?.headers).get('authorization') === `Bearer ${home.token}` });
                    return createArtifactReadBatchHttpResponse(input, artifactId => ({
                        artifactId, ok: false, error: 'artifact_not_found', status: 404, retryable: false,
                    }));
                });
                const { DiscussionMessageContent } = await import('@/components/discussions/DiscussionMessageContent');
                const screen = await renderScreen(createElement(DiscussionMessageContent, {
                    message: opened.messages[0]!, serverId: home.id, accountLifetime: account.accountLifetime,
                }));
                try {
                    await act(async () => { expect(await exactRead.promise).toEqual({ ids: [packId], authenticated: true }); });
                    expect(screen.findByType('EnrichedMarkdownText').props.markdown).toBe(':wave:');
                } finally {
                    await screen.unmount();
                }
            } finally {
                account.dispose();
            }
        } finally {
            await network.dispose();
        }
    });

    it.each(['legacy', 'current'] as const)('opens task comments using only the recipient’s %s Task key', async format => {
        const transport = http('e2ee');
        const owner = await adapter('e2ee', transport);
        await owner({ actionId: 'discussion.create', input, context });
        const current = transport.readStored()!;
        const ownerEncryption = await Encryption.create(new Uint8Array(32).fill(7));
        const recipientSecret = new Uint8Array(32).fill(8);
        const recipientAccountId = 'account-b';
        const recipientEncryption = await Encryption.create(recipientSecret);
        const discussionKey = await ownerEncryption.decryptEncryptionKey(current.discussion.dataEncryptionKey!, { ...scope, dataKeyPurpose: 'discussion' });
        const taskDataKey = new Uint8Array(32).fill(9);
        const anchorTask = { source: INTERNAL_TASK_SOURCE_V1, ...internalTaskLocalRefV1('todo-1', scope.accountId) };
        const encryptedTaskKey = format === 'current'
            ? (await sealAccountRecipientDataKey({
                recipient: { kind: 'other', recipient: (await makeSignedAccountResourceRecipient({
                    homeId: recipientHome, accountId: recipientAccountId, recoverySecret: recipientSecret,
                })).verified }, purpose: 'task', dataKey: taskDataKey, randomBytes: getRandomBytes,
            })).encryptedDataKey
            : encodeBase64(await recipientEncryption.encryptEncryptionKey(taskDataKey, { suite: 'legacy', purpose: 'task' }));
        const taskKey = {
            wrappedDiscussionKey: await createUiTaskResourceCrypto(ownerEncryption).seal(encodeBase64(discussionKey!), taskDataKey),
            encryptedTaskKey,
        };
        const row = { ...current.discussion, anchor: { kind: 'task', entry: anchorTask }, dataEncryptionKey: null, taskKey };
        const recipient = createDiscussionActionAdapter({ scope: { ...scope, accountId: recipientAccountId }, encryption: recipientEncryption,
            availability: 'available', request: async (path, init) => {
                const url = new URL(path, 'https://home.invalid');
                if (url.pathname === '/v1/discussions') {
                    expect(JSON.parse(url.searchParams.get('anchorTask') ?? 'null')).toEqual(anchorTask);
                    return json({ discussions: [row], nextCursor: null });
                }
                if (url.pathname === `/v1/discussions/${createdId}`) return json({ discussion: row });
                return transport.request(path, init);
            } });
        expect(await recipient({ actionId: 'discussion.read', input: { anchorTask }, context }))
            .toMatchObject({ discussionId: createdId, messages: [{ content }], incomplete: false });
    });

    it.each(['database_transaction_timeout', 'database_transaction_conflict_exhausted'])('retains %s from a refused Discussion read', async error => {
        const execute = createDiscussionActionAdapter({ scope, request: async () => json({ error }, 503),
            accountMode: 'plain', encryption: null, availability: 'available' });
        expect(await execute({ actionId: 'discussion.get', input: { discussionId: createdId }, context }))
            .toMatchObject({ ok: false, errorCode: error });
    });
    it('retains the busy cause when recipient preparation follows a committed Discussion create', async () => {
        const transport = http('e2ee');
        const encryption = await Encryption.create(new Uint8Array(32).fill(7));
        const execute = createDiscussionActionAdapter({ scope, serverIdentityId: recipientHome, encryption, accountMode: 'e2ee',
            availability: 'available', request: (path, init) => path.endsWith('/data-key/recipients')
                ? Promise.resolve(json({ error: 'database_transaction_timeout' }, 503)) : transport.request(path, init) });
        expect(await execute({ actionId: 'discussion.create', input: { ...input,
            participants: [{ kind: 'account', accountId: 'account-b' }] }, context })).toMatchObject({
            ok: false, errorCode: 'outcome_unknown', failureCause: { errorCode: 'database_transaction_timeout', httpStatus: 503 },
        });
        expect(transport.messages).toHaveLength(1);
    });
    it.each(['discussion.get', 'discussion.read', 'discussion.list'] as const)(
        'routes %s keys by exact demand while preserving readable E2EE content', async actionId => {
            const transport = http('e2ee');
            const create = await adapter('e2ee', transport);
            await create({ actionId: 'discussion.create', input, context });
            const encryption = await Encryption.create(new Uint8Array(32).fill(7));
            const worker = createFakeCryptoWorker();
            const openings: Array<{ workClass: string; count: number }> = [];
            encryption.configureNativeCryptoWorker({ worker: { ...worker,
                decryptDataKeyEnvelopeV1: async request => {
                    openings.push({ workClass: request.workClass ?? 'bulk', count: request.items.length });
                    return worker.decryptDataKeyEnvelopeV1(request);
                },
            }, routing: { mode: 'auto', minPayloadBytes: 0 } });
            const run = createDiscussionActionAdapter({ scope, request: transport.request,
                accountMode: 'e2ee', encryption, availability: 'available' });
            const result = await run({ actionId, input: actionId === 'discussion.list' ? {} : { discussionId: createdId }, context });
            expect(result).toMatchObject(actionId === 'discussion.list'
                ? { discussions: [{ title: input.title }] }
                : actionId === 'discussion.get' ? { discussion: { title: input.title } }
                    : { messages: [{ content }] });
            expect(openings).toEqual([{ workClass: actionId === 'discussion.list' ? 'bulk' : 'interactive', count: 1 }]);
        });
});

describe('Discussion attention transport', () => {
    it('preserves exact Discussion selection and the loaded occurrence frontier through the strict server query', async () => {
        const input = { discussionId: 'discussion / exact', afterCursor: 'lower+cursor=', cursor: 'upper+cursor=' };
        let received: unknown;
        const outcome = await readDiscussionAttentionPage({ scope, encryption: null, availability: 'available',
            request: async path => {
                const url = new URL(path, 'https://home.invalid');
                expect(url.pathname).toBe('/v1/discussions/attention');
                received = DiscussionAttentionQueryV1Schema.parse(Object.fromEntries(url.searchParams));
                return json({ discussions: [], nextCursor: null, incomplete: false });
            } }, input);
        expect(received).toEqual(input);
        expect(outcome).toEqual({ kind: 'succeeded', value: { v: 1, serverId: scope.serverId,
            discussions: [], nextCursor: null, incomplete: false } });
    });

    it.each([true, false])('resolves each Task-wrapped attention key once with crypto available=%s', async canOpen => {
        const transport = http('e2ee');
        const owner = await adapter('e2ee', transport);
        await owner({ actionId: 'discussion.create', input, context });
        const stored = transport.readStored()!;
        const encryption = await Encryption.create(new Uint8Array(32).fill(7));
        const discussionKey = await encryption.decryptEncryptionKey(stored.discussion.dataEncryptionKey!, { ...scope, dataKeyPurpose: 'discussion' });
        const taskDataKey = new Uint8Array(32).fill(9);
        const taskKey = {
            wrappedDiscussionKey: await createUiTaskResourceCrypto(encryption).seal(encodeBase64(discussionKey!), taskDataKey),
            encryptedTaskKey: encodeBase64((await encryption.encryptEncryptionKey(taskDataKey, { suite: 'legacy', purpose: 'task' }))!),
        };
        // The thread of a Task belongs to the Task's key, so its title names no Discussion.
        const titleContent = await createDiscussionStoredContentCodec({ mode: 'e2ee', dataKey: discussionKey!, dataEncryptionKey: null }).seal({ v: 1, title: input.title });
        if (!titleContent) throw new Error('Expected a sealed title');
        const discussion = { ...stored.discussion, titleContent, dataEncryptionKey: null, taskKey,
            anchor: { kind: 'task', entry: { source: INTERNAL_TASK_SOURCE_V1, ...internalTaskLocalRefV1('todo-1', scope.accountId) } } };
        const resolveEncryption = vi.fn(async () => canOpen ? encryption : null);
        const unwrap = vi.spyOn(encryption, 'decryptEncryptionKey');
        try {
            const entries = ['discussion-a', 'discussion-b'].map(id => ({
                discussion: { ...discussion, id },
                occurrences: [{ type: 'decision', message: { ...stored.firstMessage, discussionId: id } }],
            }));
            const request = async () => json({ discussions: entries, nextCursor: null, incomplete: false });
            const options = { scope, encryption: null, resolveEncryption, availability: 'available' as const, request };
            expect(await readDiscussionAttentionPage(options)).toMatchObject({ kind: 'succeeded',
                value: { incomplete: !canOpen, discussions: entries.map(() => ({
                    discussion: { title: canOpen ? input.title : null },
                    occurrences: [{ message: { content: canOpen ? content : null } }],
                })) } });
            expect(resolveEncryption).toHaveBeenCalledTimes(2);
            expect(unwrap).toHaveBeenCalledTimes(canOpen ? 2 : 0);
        } finally { unwrap.mockRestore(); }
    });
});

describe('Discussion attachment byte transport', () => {
    it.each(['plain', 'e2ee'] as const)('frames two unequal web files for an existing %s Discussion through the real consumer', async mode => {
        const transport = http(mode);
        const secret = new Uint8Array(32).fill(7);
        const encryption = mode === 'e2ee' ? await Encryption.create(secret) : null;
        const bytes = [Uint8Array.from({ length: 8600 }, (_, index) => index % 251), new TextEncoder().encode('n'.repeat(191))];
        const files = [new File([bytes[0]!], 'attachment-garden.png', { type: 'image/png' }),
            new File([bytes[1]!], 'attachment-note.txt', { type: 'text/plain' })];
        const prepared = await prepareAttachmentPayloads({ maxFileBytes: 25 * 1024 * 1024,
            drafts: files.map((file, index) => ({ id: index === 0 ? 'e8eb80ae-7e18-4bbe-8c0e-c9d762787a86'
                : '1aaa2291-6e0b-4547-95b6-5a1238440820', source: { kind: 'web' as const, file } })) });
        const content = buildDiscussionContent('Review both selected files', [], undefined, prepared.attachments);
        const uploads: Uint8Array[] = [];
        const network = async (path: string, init?: RequestInit): Promise<Response> => {
                if (path !== '/v1/discussions/upload') return transport.request(path, init);
                expect(init?.body).toBeInstanceOf(Blob);
                expect(new Headers(init?.headers).get('content-type')).toBe('application/vnd.happier.discussion-upload-v1');
                const frame = new Uint8Array(await new Response(init?.body).arrayBuffer());
                // A browser may coalesce metadata and both leaves into one HTTP chunk.
                const metadata = await readBinaryUploadFrameV1((async function* () { yield frame; })(), {
                    metadataMaxBytes: SERVER_HTTP_REQUEST_MAX_BODY_UTF8_BYTES_V1,
                    decodeMetadata: decodeDiscussionUploadMetadataV1,
                    onMetadata: async value => value.attachments,
                    onSegment: async (_index, chunks) => {
                        const parts: Uint8Array[] = [];
                        for await (const chunk of chunks) parts.push(chunk);
                        const opened = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
                        let offset = 0;
                        for (const part of parts) { opened.set(part, offset); offset += part.length; }
                        uploads.push(opened);
                    },
                });
                expect(metadata.operation).toBe('post');
                if (metadata.operation !== 'post') throw new Error('Expected an existing Discussion post');
                expect(metadata.attachments.map(value => value.blobId)).toEqual(prepared.sources.map(value => value.reference.blobId));
                expect(metadata.input.attachments).toEqual(prepared.sources.map(value => ({ blobId: value.reference.blobId,
                    t: mode === 'plain' ? 'plain' : 'encrypted' })));
                const { discussionId, ...body } = metadata.input;
                return transport.request(`/v1/discussions/${discussionId}/messages`, { ...init, body: JSON.stringify(body) });
        };
        // Only global fetch is substituted: the production endpoint and runtime-fetch
        // wrappers must preserve the vendor content type and actual Blob body.
        const { createServerFetchAtEndpoint } = await import('@/sync/http/client');
        const { resetRuntimeFetch } = await import('@/utils/system/runtimeFetch');
        resetRuntimeFetch();
        const fetchBoundary = vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
            const parsed = new URL(String(url));
            return network(parsed.pathname + parsed.search, init);
        });
        const request = createServerFetchAtEndpoint({ endpointUrl: 'https://upload.test', credentials: null });
        const execute = createDiscussionActionAdapter({ scope, serverIdentityId: recipientHome, encryption, accountMode: mode,
            availability: 'available', attachmentSources: prepared.sources,
            request: (path, init) => request(path, init, { retry: 'none' }) });
        try {
            await execute({ actionId: 'discussion.create', input, context });
            const result = await execute({ actionId: 'discussion.post', input: { discussionId: createdId, localId: 'two-web-files', content }, context });
            expect(result).toMatchObject({ message: { content } });
            expect(uploads).toHaveLength(2);
            const retry = createDiscussionActionAdapter({ scope, serverIdentityId: recipientHome, encryption, accountMode: mode,
                availability: 'available', request: (path, init) => request(path, init, { retry: 'none' }) });
            expect(await retry({ actionId: 'discussion.post', input: { discussionId: createdId, localId: 'two-web-files', content }, context }))
                .toMatchObject({ message: { content, localId: 'two-web-files' } });
            expect(uploads).toHaveLength(2);
            const dataKey = mode === 'e2ee' ? await encryption!.decryptEncryptionKey(transport.readStored()!.discussion.dataEncryptionKey!, { ...scope, dataKeyPurpose: 'discussion' }) : null;
            for (const [index, selected] of prepared.sources.entries()) {
                expect(await openBinaryContent({ reference: selected.reference, mode,
                    encryption: dataKey ? createBinaryContentEncryption(dataKey) : null,
                    content: mode === 'plain' ? { t: 'plain', v: encodeBase64(uploads[index]!) } : { t: 'encrypted', c: encodeBase64(uploads[index]!) } })).toEqual(bytes[index]);
            }
        } finally { fetchBoundary.mockRestore(); resetRuntimeFetch(); }
    });
    it.each([false, true])('retains a committed effect as uncertain when its captured Account retires (byte frame: %s)', async binary => {
        const transport = http('plain');
        let current = true;
        const bytes = new Uint8Array([4, 5]);
        const reference = { blobId: 'e8eb80ae-7e18-4bbe-8c0e-c9d762787a86', mime: 'application/octet-stream', sizeBytes: bytes.length, sha256: hashBinaryContent(bytes) };
        const content = binary ? { v: 1 as const, parts: [{ t: 'attachment' as const,
            attachment: { kind: 'file' as const, id: reference.blobId, name: 'data.bin', file: reference } }] } : input.firstMessage.content;
        const execute = createDiscussionActionAdapter({ scope, accountMode: 'plain', encryption: null, availability: 'available',
            assertCurrent: () => { if (!current) throw Object.assign(new Error('Account changed'), { code: 'action_account_scope_changed' }); },
            attachmentSources: binary ? [{ reference, source: { kind: 'memory', name: 'data.bin', bytes } }] : undefined,
            request: async (path, init) => {
                if (init?.method !== 'POST') return transport.request(path, init);
                let result: Response;
                if (path === '/v1/discussions/upload') {
                    const frame = new Uint8Array(await new Response(init.body).arrayBuffer());
                    const metadata = JSON.parse(new TextDecoder().decode(frame.subarray(0, frame.indexOf(10))));
                    result = await transport.request('/v1/discussions', { ...init, body: JSON.stringify(metadata.input) });
                } else result = await transport.request(path, init);
                current = false;
                return result;
            } });
        expect(await execute({ actionId: 'discussion.create', input: { ...input, firstMessage: { ...input.firstMessage, content } }, context }))
            .toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
        expect(transport.creates).toHaveLength(1);
        expect(await execute({ actionId: 'discussion.get', input: { discussionId: createdId }, context }))
            .toMatchObject({ ok: false, errorCode: 'action_account_scope_changed' });
        expect(transport.creates).toHaveLength(1);
    });
    it.each([false, true])('keeps cancellation after a dispatched write uncertain (byte frame: %s)', async binary => {
        const transport = http('plain');
        const controller = new AbortController();
        const bytes = new Uint8Array([4, 5]);
        const reference = { blobId: 'e8eb80ae-7e18-4bbe-8c0e-c9d762787a86', mime: 'application/octet-stream', sizeBytes: bytes.length, sha256: hashBinaryContent(bytes) };
        const content = binary ? { v: 1 as const, parts: [{ t: 'attachment' as const,
            attachment: { kind: 'file' as const, id: reference.blobId, name: 'data.bin', file: reference } }] } : input.firstMessage.content;
        const execute = createDiscussionActionAdapter({ scope, accountMode: 'plain', encryption: null, availability: 'available',
            attachmentSources: binary ? [{ reference, source: { kind: 'memory', name: 'data.bin', bytes } }] : undefined,
            request: async (path, init) => {
                if (init?.method !== 'POST') return transport.request(path, init);
                if (path === '/v1/discussions/upload') {
                    const frame = new Uint8Array(await new Response(init.body).arrayBuffer());
                    const metadata = JSON.parse(new TextDecoder().decode(frame.subarray(0, frame.indexOf(10))));
                    await transport.request('/v1/discussions', { ...init, body: JSON.stringify(metadata.input) });
                } else await transport.request(path, init);
                controller.abort();
                throw new DOMException('Response canceled after commit', 'AbortError');
            } });
        expect(await execute({ actionId: 'discussion.create', input: { ...input, firstMessage: { ...input.firstMessage, content } }, context, signal: controller.signal }))
            .toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
        expect(transport.creates).toHaveLength(1);
        const beforeDispatch = new AbortController();
        beforeDispatch.abort();
        expect(await execute({ actionId: 'discussion.create', input, context, signal: beforeDispatch.signal }))
            .toMatchObject({ ok: false, errorCode: 'canceled' });
        expect(transport.creates).toHaveLength(1);
    });
    it.each([
        { mode: 'plain', doc: false }, { mode: 'e2ee', doc: false },
        { mode: 'plain', doc: true }, { mode: 'e2ee', doc: true },
    ] as const)('commits first-message $mode bytes through the canonical writer (Doc comment: $doc)', async ({ mode, doc }) => {
        const transport = http(mode);
        const bytes = new Uint8Array([0, 255, 13, 10]);
        const reference = { blobId: 'e8eb80ae-7e18-4bbe-8c0e-c9d762787a86', mime: 'image/png', sizeBytes: bytes.length, sha256: hashBinaryContent(bytes) };
        const textContent = { v: 1 as const, parts: [{ t: 'attachment' as const,
            attachment: { kind: 'file' as const, id: reference.blobId, name: 'private.png', file: reference } }] };
        const passage = { ref: { kind: 'doc' as const, artifactId: 'notes', serverId: scope.serverId },
            revision: { headerVersion: 1, bodyVersion: 1 }, range: { start: 0, end: 1 }, quote: 'x' };
        const content = doc ? { kind: 'doc_passage_comment' as const, passage, content: textContent } : textContent;
        const uploads: Uint8Array[] = [];
        let attachmentReads = 0;
        let tamper = false;
        const secret = new Uint8Array(32).fill(7);
        const encryption = mode === 'e2ee' ? await Encryption.create(secret) : null;
        const execute = createDiscussionActionAdapter({ scope, serverIdentityId: recipientHome, encryption, accountMode: mode,
            availability: 'available', attachmentSources: [{ reference, source: { kind: 'memory', name: 'private.png', bytes } }],
            readSourceArtifactRecipients: artifactAccess(transport.request).readRecipients,
            request: async (path, init) => {
                if (path === `/v1/discussions/${transport.readStored()?.discussion.id}/messages/committed-message/attachments/${reference.blobId}`) {
                    attachmentReads++;
                    const body = tamper ? new Uint8Array([1, 2, 3, 4]) : uploads[0]!;
                    return json({ blobId: reference.blobId, content: mode === 'plain'
                        ? { t: 'plain', v: encodeBase64(body) } : { t: 'encrypted', c: encodeBase64(body) } });
                }
                if (path !== '/v1/discussions/upload') return transport.request(path, init);
                const frame = new Uint8Array(await new Response(init?.body).arrayBuffer());
                const newline = frame.indexOf(10);
                const metadata = JSON.parse(new TextDecoder().decode(frame.subarray(0, newline)));
                expect(metadata.operation).toBe('create');
                expect(metadata.attachments).toEqual([{ blobId: reference.blobId, t: mode === 'plain' ? 'plain' : 'encrypted', storedSizeBytes: frame.length - newline - 1 }]);
                if (mode === 'e2ee') expect(new TextDecoder().decode(frame.subarray(0, newline))).not.toContain('private.png');
                uploads.push(frame.subarray(newline + 1));
                return transport.request('/v1/discussions', { ...init, body: JSON.stringify(metadata.input) });
            } });
        const result = doc ? await executeDocDiscussionWriteV1('doc.comment.reply', { target: passage, localId: 'doc-root', content: textContent }, context, execute)
            : await execute({ actionId: 'discussion.create', input: { ...input, firstMessage: { ...input.firstMessage, content } }, context });
        expect(result).toMatchObject(doc ? { ok: true, result: { message: { content } } } : { firstMessage: { content } });
        expect(uploads).toHaveLength(1);
        const stored = transport.readStored()!;
        const dataKey = mode === 'e2ee' ? await encryption!.decryptEncryptionKey(stored.discussion.dataEncryptionKey!, { ...scope, dataKeyPurpose: 'discussion' }) : null;
        expect(await openBinaryContent({ reference, mode, encryption: dataKey ? createBinaryContentEncryption(dataKey) : null,
            content: mode === 'plain' ? { t: 'plain', v: encodeBase64(uploads[0]!) } : { t: 'encrypted', c: encodeBase64(uploads[0]!) } })).toEqual(bytes);
        expect(attachmentReads).toBe(0);
        const readInput = { discussionId: stored.discussion.id, messageId: 'committed-message', blobId: reference.blobId };
        expect(await execute({ actionId: 'discussion.attachment.read', input: readInput, context }))
            .toEqual({ ...reference, bytesBase64: encodeBase64(bytes) });
        tamper = true;
        expect(await execute({ actionId: 'discussion.attachment.read', input: readInput, context }))
            .toMatchObject({ ok: false, errorCode: 'binary_content_unavailable' });
        expect(await execute({ actionId: 'discussion.attachment.read', input: { ...readInput, blobId: '1aaa2291-6e0b-4547-95b6-5a1238440820' }, context }))
            .toMatchObject({ ok: false, errorCode: 'discussion_content_unavailable' });
        expect(attachmentReads).toBe(2);
    });
});

describe('Discussion UI Action adapter', () => {
    it('returns portable references to plugins for an encrypted Design comment and its proposal', async () => {
        const homeId = 'srv_design_home';
        const transport = http('e2ee', false, false, homeId);
        const execute = await adapter('e2ee', transport, scope.serverId, homeId);
        const plugin = { ...context, serverIdentityId: 'srv_unrelated_home', surface: 'plugin' as const };
        const target = { v: 1 as const, ref: { serverId: homeId, artifactId: 'design-work' },
            baseRevision: { headerVersion: 5, bodyVersion: 5 }, frameId: 'pricing', frameRevision: 5, nodeId: 'heading' };
        const commentAction = prepareCanvasDiscussionMutationV1({ target, localId: 'comment', content }, homeId);
        const comment = DiscussionCreateResultV1Schema.parse(await execute({ ...commentAction, context: plugin }));
        const operations = [{ op: 'set_text' as const, nodeId: 'heading', text: 'Reviewed heading' }];
        const proposal = { v: 1 as const, target, operations };
        const { parentMessageRef, localId } = CanvasEditProposeInputV1Schema.parse({
            target, operations, parentMessageRef: comment.firstMessage.messageRef, localId: 'proposal',
        });
        if (!parentMessageRef) throw new Error('Expected the committed comment to remain the proposal parent');
        const discussionId = parentMessageRef.discussion.discussionId;
        const result = DiscussionPostResultV1Schema.parse(await execute({ actionId: 'discussion.reply', context: plugin, input: {
            discussionId, localId, replyTarget: { kind: 'message', messageId: parentMessageRef.messageId },
            content: { kind: 'canvas_edit_proposal', proposal },
        } }));
        const sameHome = { serverId: homeId, discussionId };
        expect(result).toMatchObject({ serverId: homeId, message: { content: { proposal }, messageRef: { discussion: sameHome } } });
        expect(await execute({ actionId: 'discussion.list', context: plugin, input: { state: 'active', anchorCanvasArtifactId: target.ref.artifactId } }))
            .toMatchObject({ serverId: homeId, discussions: [{ firstMessage: { messageRef: { discussion: sameHome } } }] });
        expect(await execute({ actionId: 'discussion.read', context: plugin, input: { discussionId } }))
            .toMatchObject({ serverId: homeId, messages: [expect.anything(), { messageRef: result.message.messageRef }] });
        expect(await execute({ actionId: 'discussion.read', context, input: { discussionId } }))
            .toMatchObject({ serverId: scope.serverId });
    });

    it('returns the held participant delivery reason through the agent read Action', async () => {
        const transport = http('plain');
        const discussionAction = await adapter('plain', transport);
        await discussionAction({ actionId: 'discussion.create', input, context });
        const participantDeliveryV1 = [{
            participantSessionId: 'session-b',
            disposition: 'held',
            code: 'session_input_target_unavailable',
        }] as const;
        transport.messages[0] = { ...transport.messages[0]!, participantDeliveryV1: [...participantDeliveryV1] };

        const executor = createActionExecutor({ discussionAction });
        const read = await executor.execute('discussion.read', { discussionId: createdId }, {
            surface: 'agent', authority: 'account_automation', serverId: scope.serverId, runtimeAccountId: scope.accountId,
        });
        expect(read).toMatchObject({ ok: true, result: { messages: [{ localId: 'message-local', participantDeliveryV1 }] } });
    });

    it.each(['plain', 'e2ee'] as const)('preserves a canonical Task anchor and reply target through the %s resource codec', async mode => {
        const transport = http(mode);
        const execute = await adapter(mode, transport);
        const entry = TriageEntryRefV1Schema.parse({ source: { pluginId: 'acme.tasks', localId: 'issues' }, kindId: 'issue',
            collisionScope: 'project', entryId: 'task/42' });
        const anchor = { kind: 'task', entry };
        const created = await execute({ actionId: 'discussion.create', input: { ...input, anchor }, context });
        expect(created).toMatchObject({ discussion: { anchor }, firstMessage: { content } });
        const discussionId = transport.readStored()!.discussion.id;
        const replyTarget = { kind: 'task', entry };
        const posted = await execute({ actionId: 'discussion.reply', input: { discussionId,
            localId: 'task-reply', content, replyTarget }, context });
        expect(DiscussionPostResultV1Schema.parse(posted).message).toMatchObject({ replyTarget, content });
        expect(transport.creates[0]?.anchor).toEqual(anchor);
        expect(transport.posts[0]?.replyTarget).toEqual(replyTarget);
        expect(await execute({ actionId: 'discussion.get', input: { discussionId }, context }))
            .toMatchObject({ discussion: { anchor } });
    });
    it('opens older Doc comment roots from list pages with the replacement key', async () => {
        const locks = installWebLockManagerMock();
        const rotationHome = 'srv_01jbr9mpvxt8a3h4nq6y7k5w2z';
        const url = 'https://rotated-doc-comments.example.test';
        try {
            const transport = http('e2ee');
            const write = await adapter('e2ee', transport);
            const doc = { ref: { kind: 'doc' as const, serverId: scope.serverId, artifactId: 'earlier-notes' },
                revision: { headerVersion: 1, bodyVersion: 1 } };
            const comment = { kind: 'doc_passage_comment' as const,
                passage: { ...doc, range: { start: 0, end: 5 }, quote: 'Notes' }, content };
            await write({ actionId: 'discussion.create', context, input: { ...input, anchor: { kind: 'doc', doc },
                firstMessage: { ...input.firstMessage, content: comment, replyTarget: { kind: 'doc_passage', doc } } } });
            const currentSecret = new Uint8Array(32).fill(91);
            const recovery = await createRotatedRecoveryAccountFixture({ homeId: rotationHome, accountId: scope.accountId,
                previousSecret: ownerSecret, currentSecret });
            const credentials = { token: createAccountTokenForTests(scope.accountId, { currentAccount: true }),
                secret: encodeBase64(currentSecret, 'base64url'), recoveryLocator: recovery.recoveryLocator,
                legacyContentKey: recovery.legacyContentKey };
            let historyReads = 0;
            setRuntimeFetch(async request => {
                const path = new URL(String(request)).pathname;
                if (path === ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1) return json(recovery.currentness);
                if (path === ACCOUNT_RECOVERY_HISTORY_PATH_V1) {
                    historyReads += 1;
                    return json(recovery.historyResponse);
                }
                return json({}, 404);
            });
            const home = await adoptHomeProfile({ source: 'manual', descriptor: { v: 1, revision: 1,
                homeServerIdentityId: rotationHome, canonicalServerUrl: url, endpoints: [{ kind: 'https', url }] } });
            const encryption = await resolveScopedAccountEncryption({ serverId: home.id, serverUrl: url, credentials });
            if (!encryption) throw new Error('Expected the signed-in Account reader');

            const foreign = await Encryption.create(new Uint8Array(32).fill(92));
            const unopenableEnvelope = encodeBase64(await foreign.encryptEncryptionKey(new Uint8Array(32).fill(93),
                { suite: 'legacy', purpose: 'discussion' }));
            const read = createDiscussionActionAdapter({ scope, request: async (path, init) => {
                const response = await transport.request(path, init);
                const page = DiscussionListResponseV1Schema.parse(await response.json());
                const row = page.discussions[0]!;
                return json({ ...page, discussions: [row, { ...row, id: 'older-unreadable',
                    dataEncryptionKey: unopenableEnvelope, firstMessage: { ...row.firstMessage!, discussionId: 'older-unreadable' } }] });
            }, accountMode: 'e2ee', encryption, availability: 'available' });
            const readPage = () => read({ actionId: 'discussion.list', context,
                input: { state: 'active', anchorDocArtifactId: doc.ref.artifactId } });
            for (const result of [await readPage(), await readPage()]) {
                expect(result).toMatchObject({ discussions: [
                    { title: input.title, firstMessage: { content: comment } },
                    { id: 'older-unreadable', firstMessage: { content: null } },
                ] });
            }
            expect(historyReads).toBe(1);
        } finally {
            resetRuntimeFetch();
            locks.restore();
        }
    });

    it('opens a filtered Doc root with its summary key without per-thread requests or a latest preview', async () => {
        const transport = http('e2ee');
        const request = transport.request;
        const reads: string[] = [];
        let rootState: 'ready' | 'source_unavailable' | 'key_unavailable' | 'unreadable' | 'missing' = 'ready';
        transport.request = async (path, init) => {
            reads.push(path);
            if (rootState !== 'ready' && new URL(path, 'https://home.invalid').searchParams.has('anchorDocArtifactId')) {
                const response = await request(path, init);
                const page = DiscussionListResponseV1Schema.parse(await response.json());
                return json({ ...page, discussions: page.discussions.map(row => {
                    if (rootState === 'source_unavailable') return { ...row, firstMessage: null };
                    if (rootState === 'key_unavailable') return { ...row, keyReadiness: false, dataEncryptionKey: null };
                    if (rootState === 'unreadable') return { ...row, firstMessage: { ...row.firstMessage!, content: row.titleContent } };
                    const { firstMessage: _firstMessage, ...missingRoot } = row;
                    return missingRoot;
                }) });
            }
            return request(path, init);
        };
        const execute = await adapter('e2ee', transport);
        const doc = { ref: { kind: 'doc' as const, serverId: scope.serverId, artifactId: 'notes' }, revision: { headerVersion: 1, bodyVersion: 1 } };
        const rootContent = { kind: 'doc_passage_comment' as const, passage: { ...doc, range: { start: 0, end: 5 }, quote: 'Notes' }, content };
        await execute({ actionId: 'discussion.create', input: { ...input, anchor: { kind: 'doc', doc },
            firstMessage: { ...input.firstMessage, content: rootContent, replyTarget: { kind: 'doc_passage', doc } } }, context });
        reads.length = 0;
        const result = await execute({ actionId: 'discussion.list', input: { state: 'active', anchorDocArtifactId: 'notes' }, context });
        expect(result).toMatchObject({ discussions: [{ firstMessage: { seq: 1, content: rootContent } }], incomplete: false });
        expect(DiscussionListResultV1Schema.parse(result).discussions[0]!.latestMessage).not.toHaveProperty('content');
        expect(reads).toHaveLength(1);
        expect(new URL(reads[0]!, 'https://home.invalid').pathname).toBe('/v1/discussions');
        const ordinary = DiscussionListResultV1Schema.parse(await execute({ actionId: 'discussion.list', input: {}, context }));
        expect(ordinary.discussions[0]).not.toHaveProperty('firstMessage');
        rootState = 'source_unavailable';
        const unavailable = DiscussionListResultV1Schema.parse(await execute({ actionId: 'discussion.list',
            input: { state: 'active', anchorDocArtifactId: 'notes' }, context }));
        expect(unavailable.discussions[0]!.firstMessage).toBeNull();
        rootState = 'key_unavailable';
        const locked = DiscussionListResultV1Schema.parse(await execute({ actionId: 'discussion.list',
            input: { state: 'active', anchorDocArtifactId: 'notes' }, context }));
        expect(locked.discussions[0]!.firstMessage).toBeNull();
        rootState = 'unreadable';
        const unreadable = DiscussionListResultV1Schema.parse(await execute({ actionId: 'discussion.list',
            input: { state: 'active', anchorDocArtifactId: 'notes' }, context }));
        expect(unreadable.discussions[0]!.firstMessage).toMatchObject({ seq: 1, content: null });
        rootState = 'missing';
        const missing = DiscussionListResultV1Schema.parse(await execute({ actionId: 'discussion.list',
            input: { state: 'active', anchorDocArtifactId: 'notes' }, context }));
        expect(missing.discussions[0]).not.toHaveProperty('firstMessage');
    });

    it.each(['plain', 'e2ee'] as const)('withholds unbounded %s latest content in an actual addressed Session Action context', async mode => {
        const transport = http(mode);
        const execute = await adapter(mode, transport);
        await execute({ actionId: 'discussion.create', input, context });
        const protectedContext = { ...context, surface: 'mcp' as const, actionCaller: { kind: 'session' as const, sessionId: 'receiver', starterDepth: 0, turnDepth: 0 },
            sessionInputSource: SessionInputSourceSessionV1Schema.parse({ sourceSessionId: 'receiver', sourceInputId: 'question-input',
                sourceTurnId: 'question-turn', via: 'mcp',
                discussionAddressing: { discussionId: createdId, messageId: 'question', throughSeq: 1, participantSessionId: 'receiver' } }) };
        expect(await execute({ actionId: 'discussion.list', input: {}, context: protectedContext }))
            .toMatchObject({ discussions: [{ title: input.title, latestMessage: { content: null } }], incomplete: true });
        expect(await execute({ actionId: 'discussion.get', input: { discussionId: createdId }, context: protectedContext }))
            .toMatchObject({ discussion: { title: input.title, latestMessage: { content: null } } });
        expect(await execute({ actionId: 'discussion.get', input: { discussionId: createdId },
            context: { ...protectedContext, sessionInputSource: undefined } }))
            .toMatchObject({ discussion: { latestMessage: { content } } });
    });

    it('opens the original latest-message envelope in one Home list read and never exposes ciphertext as preview content', async () => {
        const transport = http('e2ee');
        const execute = await adapter('e2ee', transport);
        await execute({ actionId: 'discussion.create', input, context });
        const stored = transport.readStored()!;
        expect(stored.discussion.latestMessage.content).toEqual(stored.firstMessage.content);
        expect(stored.discussion.latestMessage.content).not.toEqual(content);
        const participantAccounts = [{ v: 1 as const, accountId: 'quiet-invitee', profile: {
            name: 'Quiet invitee', firstName: 'Quiet invitee', lastName: null, username: null, avatarUrl: 'https://files.test/invitee.png',
        } }];
        transport.replaceStored({ ...stored, discussion: { ...stored.discussion, participantAccounts, participantSessionIds: ['invited-session'] } });
        const paths: string[] = [];
        const encryption = await Encryption.create(new Uint8Array(32).fill(7));
        const read = createDiscussionActionAdapter({ scope, encryption, availability: 'available', request: (path, init) => {
            paths.push(path);
            return transport.request(path, init);
        } });
        expect(await read({ actionId: 'discussion.list', input: {}, context })).toMatchObject({
            discussions: [{ latestMessage: { content }, participantAccounts, participantSessionIds: ['invited-session'] }], incomplete: false,
        });
        expect(paths).toEqual(['/v1/discussions']);
        const locked = createDiscussionActionAdapter({ scope, encryption: null, availability: 'available', request: transport.request });
        expect(await locked({ actionId: 'discussion.list', input: {}, context })).toMatchObject({
            discussions: [{ title: null, latestMessage: { content: null } }], incomplete: true,
        });
        transport.replaceStored({ ...stored, discussion: { ...stored.discussion,
            latestMessage: { ...stored.discussion.latestMessage, content: { t: 'plain', v: content } } } });
        expect(await read({ actionId: 'discussion.list', input: {}, context })).toMatchObject({
            discussions: [{ latestMessage: { content: null } }], incomplete: true,
        });
    });

    it('previews source admission without creating a Discussion or preparing recipient keys', async () => {
        const requests: Array<{ path: string; input: unknown }> = [];
        const source = { kind: 'session', message: { kind: 'session', session: { serverId: scope.serverId, sessionId: 'source-session' }, messageId: 'answer' } };
        const preview = { source, sourceAudienceAccountIds: ['account-a'], sourceContentReady: true, reviewers: [],
            discussionAudienceAccountIds: ['account-a'], missingDiscussionSourceAccountIds: [],
            discussionDisclosure: { ok: true }, canGrantSource: true };
        const execute = createDiscussionActionAdapter({ scope, encryption: null, availability: 'available',
            request: async (path, init) => {
                requests.push({ path, input: JSON.parse(String(init?.body)) });
                return json({ ok: true, value: preview });
            } });
        expect(await execute({ actionId: 'discussion.second_opinion.start', context,
            input: { intent: 'preview', source, title: 'Review', question: 'Is this right?', reviewers: [],
                retry: { creationLocalId: 'creation', quoteLocalId: 'quote', questionLocalId: 'question' } } }))
            .toMatchObject({ ok: true, value: preview });
        expect(requests).toEqual([{ path: '/v1/discussions/second-opinion/preview', input: { source, reviewers: [] } }]);
    });

    it.each(['plain', 'e2ee'] as const)('derives proposal initialization in the real %s codec without marking ordinary text', async mode => {
        const transport = http(mode);
        const execute = await adapter(mode, transport);
        const revision = { headerVersion: 1, bodyVersion: 2 };
        const proposal = { kind: 'doc_edit_proposal', proposal: {
            target: { ref: { kind: 'doc', artifactId: 'doc', serverId: scope.serverId }, revision,
                range: { start: 0, end: 3 }, quote: 'old' }, baseRevision: revision, before: 'old', after: 'new', reason: 'clarify',
        } };
        await execute({ actionId: 'discussion.create', input: { ...input, firstMessage: { ...input.firstMessage, content: proposal } }, context });
        expect(transport.creates[0]?.firstMessage).toMatchObject({ docEditProposal: true });
        await execute({ actionId: 'discussion.post', input: { discussionId: createdId, localId: 'proposal', content: proposal }, context });
        expect(transport.posts[0]).toMatchObject({ docEditProposal: true });
        await execute({ actionId: 'discussion.post', input: { discussionId: createdId, localId: 'text', content }, context });
        expect(transport.posts[1]).not.toHaveProperty('docEditProposal');
    });
    it('refuses executable invitation from a different Home before dispatch or allocation', async () => {
        const client = createDiscussionClient({ scope, availability: 'available' });
        const launch = { executionTarget: { serverId: 'home-b', machineId: 'machine-b' },
            directory: { kind: 'path', path: '/workspace' },
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } };
        expect(await client.inviteExecutableParticipant({ discussionId: createdId,
            selection: { kind: 'session', session: { serverId: 'home-b', sessionId: 'same-raw-session' } } }))
            .toEqual({ kind: 'failed', errorCode: 'discussion_participant_home_mismatch' });
        expect(await client.inviteExecutableParticipant({ discussionId: createdId,
            selection: { kind: 'model', launch: { ...launch, executionTarget: { serverId: scope.serverId, machineId: 'machine-a' } } } }))
            .toEqual({ kind: 'failed', errorCode: 'discussion_participant_slot_required' });
    });

    it('preserves owned Session lifecycle descriptors from archive through the opened result', async () => {
        const transport = http('plain');
        const ownedSessions = [{ discussionId: createdId, participantSlotId: 'model-slot', sessionId: 'owned-session' }];
        const execute = createDiscussionActionAdapter({ scope, accountMode: 'plain', encryption: null,
            availability: 'available', request: async (path, init) => path.endsWith('/archive')
                ? json({ discussion: transport.readStored()!.discussion, ownedSessions }) : transport.request(path, init) });
        await execute({ actionId: 'discussion.create', input, context });
        expect(await execute({ actionId: 'discussion.archive', input: { discussionId: createdId }, context }))
            .toMatchObject({ discussion: { id: createdId }, ownedSessions });
    });

    it('projects omitted attention lists from strict content for create and post without rewriting explicit lists', async () => {
        const transport = http('e2ee');
        const execute = await adapter('e2ee', transport);
        const addressedContent = { v: 1 as const, parts: [
            { t: 'mention' as const, participant: { kind: 'account' as const, accountId: 'invited-person' } },
            { t: 'mention' as const, participant: { kind: 'session' as const, sessionId: 'invited-session' } },
        ] };
        const attention = readDiscussionMentionedParticipantIdsV1(addressedContent);
        await execute({ actionId: 'discussion.create', input: { ...input, firstMessage: { ...input.firstMessage, content: addressedContent } }, context });
        expect(transport.creates[0]?.firstMessage).toMatchObject(attention);
        await execute({ actionId: 'discussion.post', input: { discussionId: createdId, localId: 'implicit-attention', content: addressedContent }, context });
        expect(transport.posts[0]).toMatchObject(attention);
        const encryption = await Encryption.create(new Uint8Array(32).fill(7));
        const dataKey = await encryption.decryptEncryptionKey(transport.readStored()!.discussion.dataEncryptionKey!, { ...scope, dataKeyPurpose: 'discussion' });
        if (!dataKey) throw new Error('The actual created resource key must open');
        expect(transport.posts[0]?.requestEqualityEvidenceV1).toEqual({ kind: 'e2eeTag', tag: deriveDiscussionMutationEqualityTagV1({ dataKey,
            canonicalIntent: serializeDiscussionMutationEqualityIntentV1({ kind: 'post', content: addressedContent, ...attention }) }) });
        await execute({ actionId: 'discussion.post', input: { discussionId: createdId, localId: 'explicit-attention',
            content: addressedContent, mentionedAccountIds: [], mentionedSessionIds: [] }, context });
        expect(transport.posts[1]).toMatchObject({ mentionedAccountIds: [], mentionedSessionIds: [] });
    });

    it('preserves typed Session addressing in independent create and post transport', async () => {
        const transport = http('e2ee');
        const execute = await adapter('e2ee', transport);
        const addressedContent = { v: 1 as const, parts: [{ t: 'mention' as const,
            participant: { kind: 'session' as const, sessionId: 'invited-session' } }] };
        expect(await execute({ actionId: 'discussion.create', input: { ...input, firstMessage: { ...input.firstMessage,
            content: addressedContent, mentionedSessionIds: ['invited-session'] } }, context })).toMatchObject({ discussion: { id: createdId } });
        expect(transport.creates[0]?.firstMessage.mentionedSessionIds).toEqual(['invited-session']);
        expect(await execute({ actionId: 'discussion.post', input: { discussionId: createdId, localId: 'addressed-post',
            content: addressedContent, mentionedSessionIds: ['invited-session'] }, context })).toMatchObject({ message: { content: addressedContent } });
        expect(transport.posts[0]?.mentionedSessionIds).toEqual(['invited-session']);
    });

    const signedDocTarget = { ref: { kind: 'doc' as const, artifactId: 'doc-a', serverId: scope.serverId },
        revision: { headerVersion: 1, bodyVersion: 1 }, range: { start: 0, end: 5 }, quote: 'Notes' };

    it.each([
        ['artifact_content_unavailable', 409],
        ['artifact_not_found', 404],
    ] as const)('returns %s when the source audience read is refused before a comment commits', async (error, status) => {
        const transport = http('e2ee');
        const commenter = await adapter('e2ee', { ...transport,
            request: (path, init) => path === '/v1/artifacts/doc-a/access/recipients'
                ? Promise.resolve(json({ error }, status)) : transport.request(path, init),
        }, scope.serverId, recipientHome, { dataKey: new Uint8Array(32).fill(51), ownerAccountId: 'doc-author' });
        expect(await executeDocDiscussionWriteV1('doc.comment.reply', { target: signedDocTarget, localId: 'refused-comment', content },
            context, commenter)).toMatchObject({ ok: false, errorCode: error });
        expect(transport.creates).toHaveLength(0);
    });

    it.each([
        ['Doc', 'closes at commit'], ['Doc', 'stays open'], ['Doc', 'stays open with a hidden Artifact audience'],
        ['Design', 'closes at commit'], ['Design', 'stays open'],
    ] as const)('opens a signed-in %s comment for the author when the commenter %s', async (source, composer) => {
        const transport = http('e2ee');
        const authorSecret = new Uint8Array(32).fill(44);
        const authorAccountId = 'doc-author';
        const hiddenSourceAudience = composer === 'stays open with a hidden Artifact audience';
        const docKey = new Uint8Array(32).fill(51);
        const enrollDocReader = async (accountId: string, recoverySecret: Uint8Array) => {
            const { projection, verified } = await makeSignedAccountResourceRecipient({ homeId: recipientHome, accountId, recoverySecret });
            const envelope = await sealAccountRecipientDataKey({ recipient: { kind: 'other', recipient: verified },
                purpose: 'artifact', dataKey: docKey, randomBytes: getRandomBytes });
            return { ...projection, ...envelope, contentPublicKeyFingerprint: verified.bindingFingerprint,
                contentKey: { status: 'unavailable', reason: 'encryption_setup_required' } as const };
        };
        const author = { ...await enrollDocReader(authorAccountId, authorSecret), recipientContentPublicKeyFingerprint: null };
        const caller = await enrollDocReader(scope.accountId, ownerSecret);
        // The Home lists somebody whom the Document itself doesn't name.
        const added = { ...await enrollDocReader('added-by-home', new Uint8Array(32).fill(45)), recipientContentPublicKeyFingerprint: null };
        const controller = new AbortController();
        let discussionDelivery: string | null = null;
        const request = async (path: string, init?: RequestInit) => {
            controller.signal.throwIfAborted();
            if (path === '/v1/artifacts/doc-a/access/recipients') {
                return json({ artifactId: 'doc-a', ownerAccountId: authorAccountId, access: 'view', encryptionMode: 'e2ee',
                    dataEncryptionKey: author.encryptedDataKey, callerDataEncryptionKey: caller.encryptedDataKey,
                    // A non-owner of a bot template receives only their own row.
                    recipients: hiddenSourceAudience ? [caller] : [author, added, caller] });
            }
            if (hiddenSourceAudience && path === `/v1/discussions/${transport.readStored()?.discussion.id}/data-key/recipients`) {
                const stored = transport.readStored()!;
                return json({ discussionId: stored.discussion.id, ownerAccountId: scope.accountId, access: 'owner', encryptionMode: 'e2ee',
                    dataEncryptionKey: stored.discussion.dataEncryptionKey, callerDataEncryptionKey: stored.discussion.dataEncryptionKey,
                    recipients: [{ ...author, encryptedDataKey: null }, { ...added, encryptedDataKey: null }] });
            }
            if (hiddenSourceAudience && path === `/v1/discussions/${transport.readStored()?.discussion.id}/data-key/envelopes`) {
                const sent = DiscussionRecipientKeyEnvelopeCommitInputV1Schema.parse(JSON.parse(String(init?.body)));
                expect(sent.recipientKeyEnvelopes.map(row => row.recipientAccountId)).toEqual([authorAccountId]);
                discussionDelivery = sent.recipientKeyEnvelopes.find(row => row.recipientAccountId === authorAccountId)?.encryptedDataKey ?? null;
                return json({ appliedRecipientAccountIds: discussionDelivery ? [authorAccountId] : [], skippedRecipientAccountIds: [] });
            }
            const response = await transport.request(path, init);
            if (composer === 'closes at commit' && path === '/v1/discussions' && init?.method === 'POST' && response.ok) controller.abort();
            return response;
        };
        const commenter = await adapter('e2ee', { ...transport, request }, scope.serverId, recipientHome, { dataKey: docKey, ownerAccountId: authorAccountId });
        const callContext = { ...context, signal: controller.signal };
        const designTarget = { v: 1 as const, ref: { serverId: scope.serverId, artifactId: 'doc-a' },
            baseRevision: { headerVersion: 1, bodyVersion: 1 }, frameId: 'pricing', frameRevision: 1, nodeId: 'heading' };
        const result = source === 'Doc'
            ? await executeDocDiscussionWriteV1('doc.comment.reply', { target: signedDocTarget, localId: 'signed-comment', content }, callContext, commenter)
            : await commenter({ ...prepareCanvasDiscussionMutationV1({ target: designTarget, localId: 'signed-comment', content }, scope.serverId),
                context: { ...callContext, surface: 'plugin' } });
        expect(controller.signal.aborted).toBe(composer === 'closes at commit');
        if (composer !== 'closes at commit') expect(result).toMatchObject(source === 'Doc' ? { ok: true } : { firstMessage: { localId: 'signed-comment' } });
        const committed = transport.readStored()!;
        const delivery = transport.creates[0]?.recipientKeyEnvelopes?.find(row => row.recipientAccountId === authorAccountId);
        expect(transport.creates[0]?.recipientKeyEnvelopes?.map(row => row.recipientAccountId)).toEqual(hiddenSourceAudience ? [] : [authorAccountId]);
        const coldAuthor = createDiscussionActionAdapter({ scope: { ...scope, accountId: authorAccountId },
            serverIdentityId: recipientHome, encryption: await Encryption.create(authorSecret), availability: 'available',
            request: async () => {
                const authorKey = delivery?.encryptedDataKey ?? discussionDelivery;
                return json({ discussion: { ...committed.discussion, access: 'edit', keyReadiness: !!authorKey, dataEncryptionKey: authorKey } });
            },
        });
        expect(await coldAuthor({ actionId: 'discussion.get', input: { discussionId: committed.discussion.id }, context }))
            .toMatchObject({ discussion: { latestMessage: { authorAccountId: scope.accountId,
                content: source === 'Doc' ? { kind: 'doc_passage_comment', passage: signedDocTarget, content }
                    : { kind: 'canvas_node_comment', content } } } });
    });

    it('delivers the independent Discussion key to selected invitees and later grants through the fenced shared owner', async () => {
        const transport = http('e2ee');
        const readerSecrets = {
            'account-b': new Uint8Array(32).fill(12),
            'account-c': new Uint8Array(32).fill(13),
            'account-d': new Uint8Array(32).fill(14),
        };
        type ReaderAccount = keyof typeof readerSecrets;
        const readers = new Map(await Promise.all((Object.keys(readerSecrets) as ReaderAccount[]).map(async accountId =>
            [accountId, await enrolledDiscussionReader(recipientHome, accountId, readerSecrets[accountId])] as const)));
        const commits: DiscussionRecipientKeyEnvelopeCommitInputV1[] = [];
        const admitted: ReaderAccount[] = ['account-b'];
        const envelopes = new Map<string, string>();
        let loseFirstCommit = true;
        const invitedRecipientPublications: string[] = [];
        const encryption = await Encryption.create(new Uint8Array(32).fill(7));
        const execute = createDiscussionActionAdapter({ scope, serverIdentityId: recipientHome, encryption, accountMode: 'e2ee',
            availability: 'available', request: async (path, init) => {
                if (path.endsWith('/participants/invite')) {
                    admitted.push('account-c');
                    return json({ discussionId: createdId, ownerAccountId: scope.accountId, access: 'owner', grants: [], changed: true });
                }
                if (path.endsWith('/access/grants')) {
                    if (init?.method === 'PUT') admitted.push('account-d');
                    const ready = envelopes.has('account-d');
                    return json({ discussionId: createdId, ownerAccountId: scope.accountId, access: 'owner', grants: [{
                        principal: { kind: 'account', accountId: 'account-d' }, accessLevel: 'view', createdByAccountId: scope.accountId,
                        createdAt: 1, display: { name: null }, readiness: { readyCount: ready ? 1 : 0, pendingCount: ready ? 0 : 1,
                            unavailableCounts: { plain_account: 0, encryption_setup_required: 0, encryption_inconsistent: 0 } },
                    }], ...(init?.method === 'PUT' ? { changed: true } : {}) });
                }
                if (path.endsWith('/data-key/recipients')) {
                    const envelope = transport.readStored()?.discussion.dataEncryptionKey;
                    return json({ discussionId: createdId, ownerAccountId: scope.accountId, access: 'owner', encryptionMode: 'e2ee',
                        dataEncryptionKey: envelope, callerDataEncryptionKey: envelope, recipients: admitted.map(accountId => {
                            const recipient = readers.get(accountId)!;
                            const existing = envelopes.get(accountId);
                            return { ...recipient, encryptedDataKey: existing ?? null,
                                recipientContentPublicKeyFingerprint: existing ? recipient.contentPublicKeyFingerprint : null };
                        }) });
                }
                if (path.endsWith('/data-key/envelopes')) {
                    const commit = DiscussionRecipientKeyEnvelopeCommitInputV1Schema.parse(JSON.parse(String(init?.body)));
                    if (commit.recipientKeyEnvelopes.some(row => row.recipientAccountId === 'account-c')) {
                        invitedRecipientPublications.push(String(init?.body));
                        if (invitedRecipientPublications.length === 1) return json({ error: 'database_transaction_timeout' }, 503);
                    }
                    commits.push(commit);
                    for (const row of commit.recipientKeyEnvelopes) envelopes.set(row.recipientAccountId, row.encryptedDataKey);
                    if (loseFirstCommit) { loseFirstCommit = false; throw new TypeError('lost key-delivery response after commit'); }
                    return json({ appliedRecipientAccountIds: commit.recipientKeyEnvelopes.map(row => row.recipientAccountId), skippedRecipientAccountIds: [] });
                }
                return transport.request(path, init);
            } });
        const createInput = { ...input, participants: [{ kind: 'account' as const, accountId: 'account-b' }] };
        expect(await execute({ actionId: 'discussion.create', input: createInput, context })).toMatchObject({ errorCode: 'outcome_unknown' });
        expect(await execute({ actionId: 'discussion.create', input: createInput, context })).toMatchObject({ discussion: { id: createdId } });
        expect(transport.creates[0]?.participants).toEqual(createInput.participants);
        // The Home already holds the first key; the retry proves the same intent with it and never offers another.
        expect(transport.creates[1]).not.toHaveProperty('dataEncryptionKey');
        expect(transport.creates[1]?.creationEqualityEvidenceV1).toEqual(transport.creates[0]?.creationEqualityEvidenceV1);
        expect(transport.messages).toHaveLength(1);
        expect(commits).toHaveLength(1);
        expect(commits[0]?.recipientKeyEnvelopes.map(row => row.recipientAccountId)).toEqual(['account-b']);
        expect(await execute({ actionId: 'discussion.invite', input: { discussionId: createdId,
            participant: { kind: 'account', accountId: 'account-c' } }, context, shares: sharedWith('account-c') })).toMatchObject({ changed: true });
        expect(commits).toHaveLength(2);
        expect(invitedRecipientPublications).toHaveLength(2);
        expect(invitedRecipientPublications[1]).toBe(invitedRecipientPublications[0]);
        expect(commits[1]?.expectedDataEncryptionKey).toBe(transport.readStored()?.discussion.dataEncryptionKey);
        const recipientEnvelope = commits[1]!.recipientKeyEnvelopes[0]!;
        expect(recipientEnvelope.recipientAccountId).toBe('account-c');
        const recipientEncryption = await Encryption.create(readerSecrets['account-c']);
        expect(await recipientEncryption.decryptEncryptionKey(recipientEnvelope.encryptedDataKey,
            { ...scope, accountId: 'account-c', dataKeyPurpose: 'discussion' }))
            .toEqual(await encryption.decryptEncryptionKey(transport.readStored()!.discussion.dataEncryptionKey!, { ...scope, dataKeyPurpose: 'discussion' }));
        expect(await execute({ actionId: 'discussion.access.grants.set', input: { discussionId: createdId,
            principal: { kind: 'account', accountId: 'account-d' }, accessLevel: 'view' }, context, shares: sharedWith('account-c', 'account-d') }))
            .toMatchObject({ changed: true, grants: [{ readiness: { readyCount: 1, pendingCount: 0 } }] });
        expect(commits[2]?.recipientKeyEnvelopes.map(row => row.recipientAccountId)).toEqual(['account-d']);
    });

    it.each([
        { state: 'missing tuple', storedEnvelope: false, storedFingerprint: null, chosen: 'account-b', expectedCensusReads: 1, expectedCommits: 1 },
        { state: 'missing tuple nobody here chose', storedEnvelope: false, storedFingerprint: null, chosen: 'account-c', expectedCensusReads: 1, expectedCommits: 0 },
        { state: 'missing tuple without a record', storedEnvelope: false, storedFingerprint: null, chosen: null, expectedCensusReads: 0, expectedCommits: 0 },
        { state: 'rotated binding', storedEnvelope: true, storedFingerprint: 'stale', chosen: 'account-b', expectedCensusReads: 1, expectedCommits: 1 },
        { state: 'current tuple', storedEnvelope: true, storedFingerprint: 'current', chosen: 'account-b', expectedCensusReads: 0, expectedCommits: 0 },
    ] as const)('answers a $state only when the person who shared opens the Discussion', async testCase => {
        const transport = http('e2ee');
        await (await adapter('e2ee', transport))({ actionId: 'discussion.create', input, context });
        const readerSecret = new Uint8Array(32).fill(22);
        const reader = await enrolledDiscussionReader(recipientHome, 'account-b', readerSecret);
        const fingerprint = reader.contentPublicKeyFingerprint;
        let recipientEnvelope: string | null = testCase.storedEnvelope ? transport.readStored()!.discussion.dataEncryptionKey : null;
        let recipientFingerprint: string | null = testCase.storedFingerprint === 'current' ? fingerprint
            : testCase.storedFingerprint === 'stale'
                ? (await enrolledDiscussionReader(recipientHome, 'account-b', new Uint8Array(32).fill(23))).contentPublicKeyFingerprint : null;
        let censusReads = 0;
        const releaseCensus = createDeferred<void>();
        const commits: DiscussionRecipientKeyEnvelopeCommitInputV1[] = [];
        const encryption = await Encryption.create(new Uint8Array(32).fill(7));
        const execute = createDiscussionActionAdapter({ scope, serverIdentityId: recipientHome, encryption, accountMode: 'e2ee', availability: 'available',
            readShares: async () => testCase.chosen ? sharedWith(testCase.chosen) : null,
            request: async (path, init) => {
                if (path === `/v1/discussions/${createdId}`) {
                    const response = await transport.request(path, init);
                    const payload = await response.json() as { discussion: Record<string, unknown> };
                    return json({ discussion: { ...payload.discussion,
                        recipientKeyPreparationRequired: recipientEnvelope === null || recipientFingerprint !== fingerprint } });
                }
                if (path.endsWith('/data-key/recipients')) {
                    censusReads++;
                    await releaseCensus.promise;
                    const ownerEnvelope = transport.readStored()!.discussion.dataEncryptionKey;
                    return json({ discussionId: createdId, ownerAccountId: scope.accountId, access: 'owner', encryptionMode: 'e2ee',
                        dataEncryptionKey: ownerEnvelope, callerDataEncryptionKey: ownerEnvelope, recipients: [{ ...reader,
                            encryptedDataKey: recipientEnvelope, recipientContentPublicKeyFingerprint: recipientFingerprint }] });
                }
                if (path.endsWith('/data-key/envelopes')) {
                    const commit = DiscussionRecipientKeyEnvelopeCommitInputV1Schema.parse(JSON.parse(String(init?.body)));
                    commits.push(commit);
                    recipientEnvelope = commit.recipientKeyEnvelopes[0]!.encryptedDataKey;
                    recipientFingerprint = commit.recipientKeyEnvelopes[0]!.recipientContentPublicKeyFingerprint;
                    return json({ appliedRecipientAccountIds: ['account-b'], skippedRecipientAccountIds: [] });
                }
                return transport.request(path, init);
            } });

        expect(await execute({ actionId: 'discussion.list', input: {}, context })).toMatchObject({ discussions: [{ title: input.title }] });
        expect(censusReads).toBe(0);
        const opened = vi.fn();
        const opening = execute({ actionId: 'discussion.get', input: { discussionId: createdId }, context }).then(opened);
        try {
            await vi.waitFor(() => expect(opened).toHaveBeenCalledWith(expect.objectContaining({
                discussion: expect.objectContaining({ title: input.title }),
            })));
            expect(commits).toHaveLength(0);
        } finally {
            releaseCensus.resolve();
            await opening;
        }
        await vi.waitFor(() => expect(commits).toHaveLength(testCase.expectedCommits));
        await vi.waitFor(() => expect(censusReads).toBe(testCase.expectedCensusReads));
        if (testCase.expectedCommits === 1) {
            const recipientEncryption = await Encryption.create(readerSecret);
            expect(await recipientEncryption.decryptEncryptionKey(recipientEnvelope!,
                { ...scope, accountId: 'account-b', dataKeyPurpose: 'discussion' }))
                .toEqual(await encryption.decryptEncryptionKey(transport.readStored()!.discussion.dataEncryptionKey!, { ...scope, dataKeyPurpose: 'discussion' }));
        }
        expect(await execute({ actionId: 'discussion.get', input: { discussionId: createdId }, context }))
            .toMatchObject({ discussion: { title: input.title } });
        // Somebody who still waits is looked at again; nobody else is.
        await vi.waitFor(() => expect(censusReads).toBe(testCase.expectedCensusReads * (testCase.expectedCommits ? 1 : 2)));
        expect(commits).toHaveLength(testCase.expectedCommits);
    });

    describe('whom an encrypted Discussion reaches', () => {
        const invited = { kind: 'account' as const, accountId: 'account-b' };
        /** A Home that names account-b as waiting for this Discussion's key, and keeps what the device sends. */
        async function waitingReader(answer: (path: string, init: RequestInit | undefined, transport: ReturnType<typeof http>) => Promise<Response | null> = async () => null) {
            const transport = http('e2ee');
            const reader = await enrolledDiscussionReader(recipientHome, 'account-b', new Uint8Array(32).fill(22));
            const sent: DiscussionRecipientKeyEnvelopeCommitInputV1[] = [];
            const titles: { id: string; titleContent: DiscussionCreateRequestV1['titleContent'] }[] = [];
            const encryption = await Encryption.create(ownerSecret);
            const execute = createDiscussionActionAdapter({ scope, serverIdentityId: recipientHome, encryption, accountMode: 'e2ee', availability: 'available',
                request: async (path, init) => {
                    const answered = await answer(path, init, transport);
                    if (answered) return answered;
                    if (path.endsWith('/participants/invite')) return json({ discussionId: createdId, ownerAccountId: scope.accountId, access: 'owner', grants: [], changed: true });
                    if (path.endsWith('/data-key/recipients')) {
                        const envelope = transport.readStored()!.discussion.dataEncryptionKey;
                        return json({ discussionId: createdId, ownerAccountId: scope.accountId, access: 'owner', encryptionMode: 'e2ee',
                            dataEncryptionKey: envelope, callerDataEncryptionKey: envelope,
                            recipients: [{ ...reader, encryptedDataKey: null, recipientContentPublicKeyFingerprint: null }] });
                    }
                    if (path.endsWith('/data-key/envelopes')) {
                        sent.push(DiscussionRecipientKeyEnvelopeCommitInputV1Schema.parse(JSON.parse(String(init?.body))));
                        return json({ appliedRecipientAccountIds: ['account-b'], skippedRecipientAccountIds: [] });
                    }
                    if (init?.method === 'PATCH') {
                        const { titleContent } = JSON.parse(String(init.body));
                        const stored = transport.readStored()!;
                        titles.push({ id: stored.discussion.id, titleContent });
                        transport.replaceStored({ ...stored, discussion: { ...stored.discussion, titleContent } });
                        return json({ discussion: transport.readStored()!.discussion });
                    }
                    return transport.request(path, init);
                } });
            /** What a title sealed with this Discussion's key says. */
            const open = async (titleContent: DiscussionCreateRequestV1['titleContent']) => {
                const dataKey = await encryption.decryptEncryptionKey(transport.readStored()!.discussion.dataEncryptionKey!, { ...scope, dataKeyPurpose: 'discussion' });
                return createDiscussionStoredContentCodec({ mode: 'e2ee', dataKey: dataKey!, dataEncryptionKey: null }).open(titleContent);
            };
            const retitle = async (title: Record<string, unknown>) => {
                const stored = transport.readStored()!;
                const dataKey = await encryption.decryptEncryptionKey(stored.discussion.dataEncryptionKey!, { ...scope, dataKeyPurpose: 'discussion' });
                const titleContent = await createDiscussionStoredContentCodec({ mode: 'e2ee', dataKey: dataKey!, dataEncryptionKey: null }).seal(title);
                if (!titleContent) throw new Error('Expected a sealed title');
                transport.replaceStored({ ...stored, discussion: { ...stored.discussion, titleContent } });
            };
            return { transport, execute, sent, titles, open, retitle };
        }

        it("opens the comments of a Document with the Document's key, each only as its own thread, and an own envelope first", async () => {
            const documentKey = new Uint8Array(32).fill(51);
            const readerSecret = new Uint8Array(32).fill(22);
            const readerEncryption = await Encryption.create(readerSecret);
            const sealToReader = async (dataKey: Uint8Array, purpose: 'artifact' | 'discussion') => encodeBase64(await readerEncryption.encryptEncryptionKey(dataKey, { suite: 'legacy', purpose }));
            const encryptedArtifactKey = await sealToReader(documentKey, 'artifact');
            const [first, second] = await Promise.all(['first', 'second'].map(async localId => {
                const transport = http('e2ee');
                expect(await executeDocDiscussionWriteV1('doc.comment.reply', { target: signedDocTarget, localId, content }, context,
                    await adapter('e2ee', transport, scope.serverId, recipientHome, { dataKey: documentKey, ownerAccountId: scope.accountId }))).toMatchObject({ ok: true });
                const { discussion, firstMessage } = transport.readStored()!;
                const wrappedDiscussionKey = transport.creates[0]!.artifactWrappedKey!;
                return { ...discussion, access: 'edit' as const, firstMessage, dataEncryptionKey: null as string | null, artifactKey: { wrappedDiscussionKey, encryptedArtifactKey } };
            }));
            const requests: string[] = [];
            const read = async (thread: typeof first) => {
                const execute = createDiscussionActionAdapter({ scope: { ...scope, accountId: 'account-b' }, serverIdentityId: recipientHome, encryption: readerEncryption,
                    accountMode: 'e2ee', availability: 'available', request: async path => {
                        requests.push(path);
                        const { id: _id, firstMessage, ...row } = thread!;
                        if (path.endsWith('/messages')) return json({ messages: [firstMessage], hasMoreOlder: false, messageSeq: 1,
                            keyContext: { encryptionMode: row.encryptionMode, keyReadiness: true, dataEncryptionKey: row.dataEncryptionKey, artifactKey: row.artifactKey } });
                        const { firstMessage: _first, ...discussion } = thread!;
                        return json({ discussion });
                    } });
                return [await execute({ actionId: 'discussion.get', input: { discussionId: thread!.id }, context }),
                    await execute({ actionId: 'discussion.read', input: { discussionId: thread!.id }, context })];
            };
            const opened = [{ discussion: { title: 'Document comments' } }, { incomplete: false, messages: [{ content: { content } }] }];
            const locked = [{ discussion: { title: null } }, { incomplete: true, messages: [{ content: null }] }];
            expect(await read(first)).toMatchObject(opened);
            // Reading asks for nothing beyond the thread itself.
            expect(requests).toHaveLength(2);
            // A key that the Home moved here from another comment opens nothing, and never replaces the reader's own envelope.
            const moved = { ...first!, artifactKey: second!.artifactKey };
            expect(await read(moved)).toMatchObject(locked);
            const documentCodec = createUiTaskResourceCrypto(null);
            const sealed = await documentCodec.open(first!.artifactKey.wrappedDiscussionKey, documentKey) as { key: string };
            expect(await read({ ...moved, dataEncryptionKey: await sealToReader(decodeBase64(sealed.key), 'discussion') })).toMatchObject(opened);
        });

        it('makes no such key for a Document that this device cannot open, and still comments', async () => {
            const transport = http('e2ee');
            expect(await executeDocDiscussionWriteV1('doc.comment.reply', { target: signedDocTarget, localId: 'unopened', content }, context, await adapter('e2ee', transport)))
                .toMatchObject({ ok: true });
            expect(transport.creates[0]?.artifactWrappedKey).toBeUndefined();
        });

        it('refuses a new Discussion that the Home gave another id and shares nothing', async () => {
            const { execute, sent } = await waitingReader(async (path, init, transport) => {
                if (path !== '/v1/discussions' || init?.method !== 'POST') return null;
                const made = await (await transport.request(path, init)).json() as DiscussionCreateResponseV1;
                return json({ discussion: { ...made.discussion, id: 'discussion-other' }, firstMessage: { ...made.firstMessage, discussionId: 'discussion-other' } });
            });
            expect(await execute({ actionId: 'discussion.create', input: { ...input, participants: [invited] }, context })).toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
            expect(sent).toEqual([]);
        });

        it('shares nothing when the title belongs to another Discussion', async () => {
            const { execute, sent, titles, retitle } = await waitingReader();
            await execute({ actionId: 'discussion.create', input, context });
            await retitle({ v: 1, title: input.title, discussionId: 'discussion-other' });
            expect(await execute({ actionId: 'discussion.get', input: { discussionId: createdId }, context })).toMatchObject({ discussion: { title: null } });
            await execute({ actionId: 'discussion.invite', input: { discussionId: createdId, participant: invited }, context, shares: sharedWith('account-b') });
            expect(await execute({ actionId: 'discussion.rename', input: { discussionId: createdId, title: 'New' }, context }))
                .toMatchObject({ ok: false, errorCode: 'discussion_content_unavailable' });
            expect(sent).toEqual([]);
            expect(titles).toEqual([]);
        });

        it('seals the id into an older title before it shares, and a rename keeps it', async () => {
            const { execute, sent, titles, open, retitle } = await waitingReader();
            await execute({ actionId: 'discussion.create', input, context });
            await retitle({ v: 1, title: input.title });
            expect(await execute({ actionId: 'discussion.invite', input: { discussionId: createdId, participant: invited }, context, shares: sharedWith('account-b') }))
                .toMatchObject({ changed: true });
            expect(sent.map(commit => commit.recipientKeyEnvelopes.map(row => row.recipientAccountId))).toEqual([['account-b']]);
            expect(await execute({ actionId: 'discussion.rename', input: { discussionId: createdId, title: 'Renamed' }, context }))
                .toMatchObject({ discussion: { title: 'Renamed' } });
            expect(await Promise.all(titles.map(title => open(title.titleContent)))).toEqual([
                { v: 1, title: input.title, discussionId: createdId }, { v: 1, title: 'Renamed', discussionId: createdId }]);
        });
    });

    it('keeps participant management key-free and rejects a roster disclosed after caller revocation', async () => {
        const plainTransport = http('plain');
        await (await adapter('plain', plainTransport))({ actionId: 'discussion.create', input, context });
        const roster = DiscussionAccessGrantsListResponseV1Schema.parse({ discussionId: createdId,
            ownerAccountId: scope.accountId, access: 'owner', grants: [{
                principal: { kind: 'account', accountId: 'account-b' }, accessLevel: 'edit',
                createdByAccountId: scope.accountId, createdAt: 1, display: { name: 'B' },
            }] });
        let revoked = false;
        // Only the Home HTTP boundary is replaced. The Action's binder and all
        // request/result schemas still run, without Account or Session keys.
        const execute = createDiscussionActionAdapter({ scope, encryption: null, availability: 'available',
            request: async (path, init) => {
                if (path === `/v1/discussions/${createdId}`) return plainTransport.request(path, init);
                if (path.endsWith('/leave')) return json({ discussionId: createdId, access: null, changed: true });
                if (init?.method === 'GET') return json(path.endsWith('/participants') ? { ...roster, participants: [] } : roster);
                return json({ ...roster, access: revoked ? null : roster.access, changed: true });
            } });
        expect(await execute({ actionId: 'discussion.participants.list', input: { discussionId: createdId }, context })).toEqual({ ...roster, participants: [] });
        expect(await execute({ actionId: 'discussion.invite', input: { discussionId: createdId,
            participant: { kind: 'account', accountId: 'account-b' } }, context })).toMatchObject({ grants: roster.grants, changed: true });
        expect(await execute({ actionId: 'discussion.leave', input: { discussionId: createdId }, context }))
            .toEqual({ discussionId: createdId, access: null, changed: true });
        revoked = true;
        const refused = await execute({ actionId: 'discussion.access.grants.remove', input: { discussionId: createdId,
            principal: { kind: 'account', accountId: scope.accountId } }, context });
        expect(refused).toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
        expect(refused).not.toHaveProperty('grants');
    });

    it('keeps authorized grant mutations successful when the caller cannot open its current resource envelope', async () => {
        const transport = http('e2ee');
        await (await adapter('e2ee', transport))({ actionId: 'discussion.create', input, context });
        const stored = transport.readStored()!;
        const admitted = new Set<string>();
        const censusRecipients: string[][] = [];
        const envelopeCommits: unknown[] = [];
        let censusFailure: 'recipient' | 'transport' | null = null;
        const roster = () => DiscussionAccessGrantsListResponseV1Schema.parse({ discussionId: createdId,
            ownerAccountId: scope.accountId, access: 'owner', grants: [...admitted].map(accountId => ({
                principal: { kind: 'account', accountId }, accessLevel: 'edit', createdByAccountId: scope.accountId,
                createdAt: 1, display: { name: null },
            })) });
        // The server has a current caller envelope; this device cannot open it.
        // Management remains server-authorized independently of local content material.
        const execute = createDiscussionActionAdapter({ scope, encryption: null, availability: 'available',
            request: async (path, init) => {
                if (path.endsWith('/participants/invite')) {
                    const { participant } = DiscussionInviteRequestV1Schema.parse(JSON.parse(String(init?.body)));
                    if (participant.kind !== 'account') throw new Error('Expected an Account invite');
                    admitted.add(participant.accountId);
                    return json({ ...roster(), changed: true });
                }
                if (path.endsWith('/access/grants') && init?.method === 'PUT') {
                    admitted.add('account-c');
                    return json({ ...roster(), changed: true });
                }
                if (path.endsWith('/data-key/recipients')) {
                    if (censusFailure === 'recipient') return json({ error: 'recipient_key_unavailable' }, 409);
                    if (censusFailure === 'transport') throw Object.assign(new Error('Census connection lost'), { code: 'discussions_unavailable' });
                    censusRecipients.push([...admitted]);
                    return json({ discussionId: createdId, ownerAccountId: scope.accountId, access: 'owner', encryptionMode: 'e2ee',
                        dataEncryptionKey: stored.discussion.dataEncryptionKey, callerDataEncryptionKey: stored.discussion.dataEncryptionKey,
                        recipients: [...admitted].map(recipientAccountId => ({ recipientAccountId,
                            contentKey: { status: 'unavailable', reason: 'encryption_setup_required' }, contentPublicKeyFingerprint: null,
                            encryptedDataKey: null, recipientContentPublicKeyFingerprint: null })) });
                }
                if (path.endsWith('/data-key/envelopes')) {
                    envelopeCommits.push(JSON.parse(String(init?.body)));
                    return json({ appliedRecipientAccountIds: [], skippedRecipientAccountIds: [] });
                }
                return transport.request(path, init);
            } });
        expect(await execute({ actionId: 'discussion.invite', input: { discussionId: createdId,
            participant: { kind: 'account', accountId: 'account-b' } }, context, shares: sharedWith('account-b') })).toMatchObject({ changed: true, grants: roster().grants });
        expect(await execute({ actionId: 'discussion.access.grants.set', input: { discussionId: createdId,
            principal: { kind: 'account', accountId: 'account-c' }, accessLevel: 'edit' }, context, shares: sharedWith('account-b', 'account-c') })).toMatchObject({ changed: true });
        expect(admitted).toEqual(new Set(['account-b', 'account-c']));
        expect(censusRecipients).toEqual([['account-b'], ['account-b', 'account-c']]);
        expect(envelopeCommits).toEqual([]);
        expect(await execute({ actionId: 'discussion.get', input: { discussionId: createdId }, context }))
            .toMatchObject({ discussion: { title: null } });
        expect(await execute({ actionId: 'discussion.post', input: { discussionId: createdId, localId: 'unavailable-key-post', content }, context }))
            .toMatchObject({ errorCode: 'discussion_encryption_mode_mismatch' });
        expect(transport.posts).toEqual([]);
        censusFailure = 'recipient';
        expect(await execute({ actionId: 'discussion.invite', input: { discussionId: createdId,
            participant: { kind: 'account', accountId: 'account-d' } }, context, shares: sharedWith('account-d') })).toMatchObject({ errorCode: 'recipient_key_unavailable' });
        censusFailure = 'transport';
        expect(await execute({ actionId: 'discussion.invite', input: { discussionId: createdId,
            participant: { kind: 'account', accountId: 'account-e' } }, context, shares: sharedWith('account-e') })).toMatchObject({ errorCode: 'outcome_unknown' });
        expect(admitted).toEqual(new Set(['account-b', 'account-c', 'account-d', 'account-e']));
    });

    it('sends an ordinary outgoing-owner envelope when transferring an encrypted Discussion', async () => {
        const transport = http('e2ee');
        const owner = await adapter('e2ee', transport);
        const created = DiscussionCreateResultV1Schema.parse(await owner({ actionId: 'discussion.create', input, context }));
        const summary = created.discussion;
        const encryption = await Encryption.create(ownerSecret);
        if (!summary.dataEncryptionKey) throw new Error('Expected the original owner slot');
        const dataKey = await encryption.decryptEncryptionKey(summary.dataEncryptionKey, { ...scope, dataKeyPurpose: 'discussion' });
        if (!dataKey) throw new Error('Expected the current owner to open the Discussion key');
        const ownerCurrentness = await sealingCurrentnessByHome.get(recipientHome);
        if (!ownerCurrentness?.signedXWingRecipient || !ownerCurrentness.recipientEd25519Pk) {
            throw new Error('Expected the signed owner currentness fixture');
        }
        const { signedXWingRecipient, recipientEd25519Pk } = ownerCurrentness;
        const successor = await makeSignedAccountResourceRecipient({ homeId: recipientHome, accountId: 'account-b',
            recoverySecret: new Uint8Array(32).fill(8) });
        const successorEnvelope = await sealAccountRecipientDataKey({ recipient: { kind: 'other', recipient: successor.verified },
            purpose: 'discussion', dataKey, randomBytes: getRandomBytes });
        const execute = createDiscussionActionAdapter({ scope, encryption, serverIdentityId: recipientHome, availability: 'available',
            request: async (path, init) => {
                if (path.endsWith('/data-key/recipients')) return json({
                    discussionId: summary.id, ownerAccountId: scope.accountId, encryptionMode: 'e2ee', access: 'owner',
                    dataEncryptionKey: summary.dataEncryptionKey, callerDataEncryptionKey: summary.dataEncryptionKey,
                    recipients: [
                        { recipientAccountId: scope.accountId, signedXWingRecipient, recipientEd25519Pk,
                            contentKey: { status: 'unavailable', reason: 'encryption_setup_required' },
                            contentPublicKeyFingerprint: null, encryptedDataKey: summary.dataEncryptionKey,
                            recipientContentPublicKeyFingerprint: null },
                        { ...successorEnvelope, ...successor.projection,
                            contentKey: { status: 'unavailable', reason: 'encryption_setup_required' },
                            contentPublicKeyFingerprint: successor.verified.bindingFingerprint },
                    ],
                });
                if (path.endsWith('/owner')) {
                    const sent = DiscussionOwnerTransferRequestV1Schema.parse(JSON.parse(String(init?.body)));
                    expect(sent.accountId).toBe('account-b');
                    const outgoing = sent.e2ee?.outgoingOwnerEnvelope;
                    expect(outgoing).toMatchObject({ recipientAccountId: scope.accountId });
                    if (!outgoing) throw new Error('Expected a new outgoing-owner envelope');
                    expect(outgoing.encryptedDataKey).not.toBe(summary.dataEncryptionKey);
                    expect(readEncryptedDataKeyEnvelopeV1Base64Tag(outgoing.encryptedDataKey)).toBe(ENCRYPTED_DATA_KEY_OTHER_TAG);
                    expect(await encryption.decryptEncryptionKey(outgoing.encryptedDataKey, { ...scope, dataKeyPurpose: 'discussion' })).toEqual(dataKey);
                    return json({ discussionId: summary.id, ownerAccountId: 'account-b', access: 'admin', changed: true, grants: [] });
                }
                return transport.request(path, init);
            } });
        expect(await execute({ actionId: 'discussion.owner.transfer', input: { discussionId: summary.id, accountId: 'account-b' }, context }))
            .toMatchObject({ ownerAccountId: 'account-b', changed: true });
    });

    it('creates in the captured Home without Session input or hydration', async () => {
        const transport = http('plain');
        const execute = await adapter('plain', transport);
        const result = await execute({ actionId: 'discussion.create', input, context });
        expect(result).toMatchObject({ discussion: { id: createdId, title: input.title }, firstMessage: { content } });
        expect(transport.creates[0]).not.toHaveProperty('sessionId');
        expect(transport.creates[0]).not.toHaveProperty('dataEncryptionKey');
        expect(transport.creates[0]?.creationLocalId).not.toBe(transport.creates[0]?.firstMessage.localId);
    });

    it('recovers the original independent key after a lost create response, then retries a lost post with its own ID', async () => {
        const transport = http('e2ee', true, true);
        const first = await adapter('e2ee', transport);
        expect(await first({ actionId: 'discussion.create', input, context })).toMatchObject({ errorCode: 'outcome_unknown' });
        expect(readEncryptedDataKeyEnvelopeV1Base64Tag(transport.creates[0]?.dataEncryptionKey ?? ''))
            .toBe(ENCRYPTED_DATA_KEY_OTHER_TAG);
        const second = await adapter('e2ee', transport);
        const created = await second({ actionId: 'discussion.create', input, context });
        expect(created).toMatchObject({ discussion: { id: createdId, title: input.title }, firstMessage: { content } });
        // The Home already holds the first key; the retry proves the same intent with it and never offers another.
        expect(transport.creates[1]).not.toHaveProperty('dataEncryptionKey');
        expect(transport.creates[1]?.creationEqualityEvidenceV1).toEqual(transport.creates[0]?.creationEqualityEvidenceV1);
        expect(transport.creates[1]?.firstMessage.requestEqualityEvidenceV1).toEqual(transport.creates[0]?.firstMessage.requestEqualityEvidenceV1);
        expect(transport.creates[1]?.firstMessage.content).not.toEqual(transport.creates[0]?.firstMessage.content);
        const post = { discussionId: createdId, localId: 'separate-post-id', content };
        expect(await second({ actionId: 'discussion.post', input: post, context })).toMatchObject({ errorCode: 'outcome_unknown' });
        const posted = DiscussionPostResultV1Schema.parse(await second({ actionId: 'discussion.post', input: post, context }));
        expect(posted.message.content).toEqual(content);
        expect(transport.messages).toHaveLength(2);
        expect(CoordinationMessageRefV1Schema.parse(posted.message.messageRef)).toEqual({ kind: 'discussion',
            discussion: { serverId: scope.serverId, discussionId: createdId }, messageId: posted.message.id });
    });

    it('opens retained content fields while malformed known fields stay unavailable', async () => {
        const transport = http('plain');
        const execute = await adapter('plain', transport);
        await execute({ actionId: 'discussion.create', input, context });
        const stored = transport.readStored()!;
        transport.replaceStored({ ...stored, discussion: { ...stored.discussion,
            titleContent: { t: 'plain', v: { v: 1, title: 'Retained', retired: true } } } });
        expect(await execute({ actionId: 'discussion.get', input: { discussionId: createdId }, context }))
            .toMatchObject({ discussion: { title: 'Retained' } });
        transport.replaceStored({ ...stored, discussion: { ...stored.discussion,
            titleContent: { t: 'plain', v: { v: 1, title: 42 } } } });
        expect(await execute({ actionId: 'discussion.get', input: { discussionId: createdId }, context }))
            .toMatchObject({ discussion: { title: null } });
    });

    it('fails closed on a resource mode/envelope mismatch and never writes with an unavailable key', async () => {
        const transport = http('plain');
        const execute = await adapter('plain', transport);
        await execute({ actionId: 'discussion.create', input, context });
        const stored = transport.readStored()!;
        transport.replaceStored({ ...stored, discussion: { ...stored.discussion, encryptionMode: 'e2ee', dataEncryptionKey: null } });
        expect(await execute({ actionId: 'discussion.get', input: { discussionId: createdId }, context }))
            .toMatchObject({ discussion: { title: null } });
        expect(await execute({ actionId: 'discussion.post', input: { discussionId: createdId, localId: 'post', content }, context }))
            .toMatchObject({ errorCode: 'discussion_encryption_mode_mismatch' });
        expect(await execute({ actionId: 'discussion.rename', input: { discussionId: createdId, title: 'Must not mutate' }, context }))
            .toMatchObject({ errorCode: 'discussion_encryption_mode_mismatch' });
        expect(transport.messages).toHaveLength(1);
    });

    it('qualifies the same raw committed ID by Home and refuses a changed execution Home', async () => {
        const first = await adapter('plain', http('plain'));
        const second = await adapter('plain', http('plain'), 'home-b');
        const a = await first({ actionId: 'discussion.create', input, context });
        const b = await second({ actionId: 'discussion.create', input, context: { ...context, serverId: 'home-b' } });
        expect(a).toMatchObject({ firstMessage: { messageRef: { discussion: { serverId: 'home-a', discussionId: createdId } } } });
        expect(b).toMatchObject({ firstMessage: { messageRef: { discussion: { serverId: 'home-b', discussionId: createdId } } } });
        expect(await second({ actionId: 'discussion.create', input, context })).toMatchObject({ errorCode: 'discussion_not_found' });
    });
});
