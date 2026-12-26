import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as privacyKit from "privacy-kit";
import { createHash } from "node:crypto";
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, ARTIFACT_HTML_BUNDLE_MIME_V1, encodePlainArtifactStoredContent, decodePlainArtifactStoredContent, CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION, buildAccountStoredContentCompatibilityHttpHeadersV1, StoredContentPublicShareCreateResponseV1Schema } from "@happier-dev/protocol";
import { createSignedAccountContentBinding } from "@/testkit/accountEncryption";
import { sealPublicShareDataKeyV1, openPublicShareDataKeyV1, sealSessionDataKeyBundleV0, openSessionDataKeyBundleV0 } from "@happier-dev/protocol";
import { db } from "@/storage/db";
import { createLightSqliteHarness, type LightSqliteHarness } from "@/testkit/lightSqliteHarness";
import { withAuthenticatedTestApp } from "@/app/api/testkit/sqliteFastify";
import { publicShareRoutes } from "./publicShareRoutes";
import { registerSessionListingRoutes } from "../session/registerSessionListingRoutes";
import { registerSessionPatchRoute } from "../session/registerSessionPatchRoute";
import { updateSessionMetadataTupleWithRetry } from "@happier-dev/cli-common/sessionMetadata";
import { createPlainSessionOwnerMetadataEnvelopeV1 } from "@happier-dev/protocol";
import { createAccountScopedCryptoMaterialSnapshotV1, sealSessionOwnerMetadataEnvelopeV1, openSessionOwnerMetadataEnvelopeV1 } from "@happier-dev/protocol";
import tweetnacl from "tweetnacl";
import { resolveStoredContentPublicShareOrigin } from "@/app/share/storedContentPublicShareOrigin";
import { artifactsRoutes } from '../artifacts/artifactsRoutes';
import { frameSessionDataKeyBundleV0, sealAesGcmPayloadWebCrypto } from '@happier-dev/protocol';
import { loadPublicShareViewerContent } from './publicShareViewerClient';
import { createPublicShareReviewClient } from './publicShareReviewClient';
import { compilePublishedDesignPreviewHtmlV1, freezePublishedDesignArtifactV1 } from '@happier-dev/plugins-design/published-content';
import { writeSessionPublicShare } from '@/app/share/storedContentPublicShare';
import { readSessionAccessAuthenticationFromRequest } from '@/app/session/access/sessionAccessAuthentication';
import { deriveSessionSystemRecordAddressKeys } from '@/app/session/systemRecords/sessionSystemRecordAddressKeys';
import { encodeSessionSystemRecordRevision } from '@/app/session/systemRecords/sessionSystemRecordRevision';
import { readRequestHomeEnv } from '@/app/home/settings/requestHomeEnv';
import { projectSessionDisplayV1, sealSessionSharedDisplayEnvelopeV1 } from '@happier-dev/protocol';
import { readPublishedSessionTranscript } from '@happier-dev/session-core/transcript';
import { resolveToolRowPresentation, normalizeToolCallForRendering } from '@happier-dev/session-core/tools';
import { createArtifact, deleteArtifact, updateArtifact } from '@/app/artifacts/artifactWriteService';
import { inReadSnapshot } from '@/storage/inTx';
import { readCurrentAccountResourceRecipientsInTx } from '@/app/encryption/accountContentKeyAdmission';
import { createRotatedE2eeAccount } from '@/testkit/rotatedAccount';
import { sealAccountRecipientDataKey } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { sealBoxBundle } from '@happier-dev/protocol/crypto/boxBundle';
import { PublicShareReviewEmailV1Schema, PublicShareReviewOpenV1Schema, PublicShareReviewOwnerCommentsV1Schema, StoredContentPublicShareReadResponseV1Schema, type PublicShareReviewOpenV1 } from '@happier-dev/protocol/sharing/storedContentPublicShareV1';
import { tryDeriveArtifactStoredKindV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { readDiscussionAttention } from '@/app/discussions/attentionFacts';
import { getDiscussion, listDiscussions, readDiscussionMessages } from '@/app/discussions/queries';
import { deleteAccountForErasure } from '@/app/plugins/data/accountDataErase';
import { publishCloudDesignPreview } from '@/app/share/cloudDesignPreviewPublication';
import { registerCloudDesignPreviewPublicationRoutes } from '@/app/accountDirectory/registerCloudDesignPreviewPublicationRoutes';
import { CLOUD_DESIGN_PREVIEW_PUBLICATIONS_PATH_V1, CloudDesignPreviewPublicationV1Schema } from '@happier-dev/protocol/sharing/storedContentPublicShareV1';
import { createWorkflowDefinitionActions } from '@happier-dev/protocol/actions/executor/workflowDefinitions';
import { createActionExecutor, createWorkflowActionExecutor, normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions';
import { createArtifactPublicLinkActionsV1, type ArtifactPublicLinkIssuedV1 } from '@happier-dev/protocol/actions/executor/artifactPublicLinkActions';
import { ArtifactActionOutputSchemasV1 } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import type { ArtifactIdScopeV1 } from '@happier-dev/protocol/artifacts/idScope';

async function prepareArtifactOwner(mode: 'plain' | 'e2ee', key: Uint8Array, fixtureSeed: number) {
    if (mode === 'plain') {
        const owner = await db.account.create({ data: { encryptionMode: mode } });
        return { ownerId: owner.id, dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER };
    }
    const { accountId } = await createRotatedE2eeAccount({ seed: fixtureSeed });
    const recipient = (await inReadSnapshot(tx => readCurrentAccountResourceRecipientsInTx(tx, [accountId]))).get(accountId)!.recipient;
    const envelope = await sealAccountRecipientDataKey({
        recipient: { kind: 'other', recipient }, purpose: 'artifact', dataKey: key,
        randomBytes: size => crypto.getRandomValues(new Uint8Array(size)),
    });
    return { ownerId: accountId, dataEncryptionKey: envelope.encryptedDataKey,
        expectedOwnerContentPublicKeyFingerprint: envelope.recipientContentPublicKeyFingerprint };
}

describe("stored-content public share owner (real SQLite)", () => {
    let harness: LightSqliteHarness;
    beforeAll(async () => {
        harness = await createLightSqliteHarness({ tempDirPrefix: "happier-stored-public-share-", initEncrypt: true, initFiles: true, env: {
            HAPPIER_PUBLIC_SERVER_URL: "https://home.example.test",
            HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN: "preview.example.org",
            HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__ALLOW_TEST_RATE_LIMIT_CHECKER: "1",
        } });
    }, 180_000);
    afterAll(async () => { if (harness) await harness.close(); });

    it('reads only the admitted Cloud publication revision and its encrypted blob through the Directory route', async () => {
        const key = new Uint8Array(32).fill(61);
        const owner = await prepareArtifactOwner('e2ee', key, 61);
        const artifactId = crypto.randomUUID();
        const header = privacyKit.encodeBase64(await sealSessionDataKeyBundleV0({ kind: 'design_preview.v1', title: 'Captured' }, key));
        async function sealPackage(value: string) {
            const blobId = crypto.randomUUID();
            const bytes = new TextEncoder().encode(value);
            const body = privacyKit.encodeBase64(await sealSessionDataKeyBundleV0({ body: {
                blobId, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), mime: 'application/octet-stream',
            } }, key));
            const cipher = frameSessionDataKeyBundleV0(await sealAesGcmPayloadWebCrypto(bytes, key));
            return { body, blob: { blobId, content: { t: 'encrypted' as const, c: privacyKit.encodeBase64(cipher) } } };
        }
        const { body, blob } = await sealPackage('First frozen package');
        const created = await publishCloudDesignPreview({ artifactId, userId: owner.ownerId, configEnv: process.env,
            authentication: { authority: 'present_user', env: process.env, authenticationEvidence: undefined } }, {
            artifactId, header, body, dataEncryptionKey: owner.dataEncryptionKey,
            expectedOwnerContentPublicKeyFingerprint: owner.expectedOwnerContentPublicKeyFingerprint!,
            encryptedDataKey: sealPublicShareDataKeyV1({ dataKey: key, secret: new Uint8Array(32).fill(62),
                randomBytes: size => crypto.getRandomValues(new Uint8Array(size)) }),
            lookupId: crypto.randomUUID(), commentMode: 'off', hideGuestEmail: false, maxUses: 1, blob,
        });
        expect(created).toMatchObject({ ok: true });
        if (!created.ok) throw new Error('Cloud publication fixture was refused');
        await withAuthenticatedTestApp(app => {
            // Directory sign-in identity is supplied by the authentication boundary in production.
            app.addHook('onRequest', async request => { request.authSignInId = 'directory-fixture'; });
            registerCloudDesignPreviewPublicationRoutes(app);
        }, async app => {
            const headers = { 'x-test-user-id': owner.ownerId, 'x-test-auth-token-kind': 'account_directory' };
            const url = `${CLOUD_DESIGN_PREVIEW_PUBLICATIONS_PATH_V1}/${artifactId}`;
            const ordinary = await app.inject({ method: 'GET', url, headers });
            expect(ordinary.statusCode, ordinary.body).toBe(200);
            expect(CloudDesignPreviewPublicationV1Schema.parse(ordinary.json())).toMatchObject({ header, headerVersion: 1, bodyVersion: 1 });
            expect(ordinary.json()).not.toHaveProperty('body');
            expect(ordinary.json()).not.toHaveProperty('blob');
            const stale = await app.inject({ method: 'PATCH', url: `${url}/${created.value.publicShare.id}`, headers,
                payload: { body: { content: body, expectedVersion: 2 } } });
            expect(stale.statusCode, stale.body).toBe(409);
            expect(stale.json()).toEqual({ error: 'version-mismatch' });
            const outsider = await db.account.create({ data: { encryptionMode: 'plain' } });
            const preview = await app.inject({ method: 'GET', url: `${url}?previewBodyVersion=1`, headers });
            expect(preview.statusCode, preview.body).toBe(200);
            expect(preview.json()).toMatchObject({ publicShare: { id: created.value.publicShare.id, useCount: 0 },
                body, bodyVersion: 1, blob });
            const forbidden = await app.inject({ method: 'GET', url: `${url}?previewBodyVersion=1`,
                headers: { ...headers, 'x-test-user-id': outsider.id } });
            expect(forbidden.statusCode, forbidden.body).toBe(404);
            expect(forbidden.json()).toEqual({ error: 'public_share_unavailable' });
            const callerBlob = await app.inject({ method: 'GET', url: `${url}?previewBodyVersion=1&blobId=${blob.blobId}`, headers });
            expect(callerBlob.statusCode, callerBlob.body).toBe(400);
            expect(callerBlob.json()).not.toHaveProperty('blob');
            const captured = await app.inject({ method: 'GET', url: `${url}?includeBody=true`, headers });
            expect(captured.statusCode, captured.body).toBe(200);
            expect(CloudDesignPreviewPublicationV1Schema.parse(captured.json())).toMatchObject({
                publicShare: { id: created.value.publicShare.id, useCount: 0 }, header, body, headerVersion: 1, bodyVersion: 1,
            });
            expect(captured.json()).not.toHaveProperty('blob');
            const next = await sealPackage('Second frozen package');
            const refresh = await app.inject({ method: 'PATCH', url: `${url}/${created.value.publicShare.id}`, headers,
                payload: { body: { content: next.body, expectedVersion: 1 }, blob: next.blob } });
            expect(refresh.statusCode, refresh.body).toBe(200);
            expect(refresh.json()).toMatchObject({ bodyVersion: 2 });
            await expect(db.artifactRevision.findFirst({ where: { artifactId, bodyVersion: 1 } }))
                .resolves.toMatchObject({ blobId: blob.blobId });
            const otherRevision = await app.inject({ method: 'GET', url: `${url}?previewBodyVersion=1`, headers });
            expect(otherRevision.statusCode, otherRevision.body).toBe(409);
            expect(otherRevision.json()).toEqual({ error: 'version-mismatch' });
            const current = await app.inject({ method: 'GET', url: `${url}?previewBodyVersion=2`, headers });
            expect(current.statusCode, current.body).toBe(200);
            expect(current.json()).toMatchObject({ body: next.body, bodyVersion: 2, blob: next.blob });
            await expect(db.publicSessionShare.findUniqueOrThrow({ where: { id: created.value.publicShare.id } }))
                .resolves.toMatchObject({ useCount: 0 });
        });
    });

    it.each(['plain', 'e2ee'] as const)('cuts off retained live Workflow links and admits the separate publication (%s)', async mode => {
        const sourceKey = new Uint8Array(32).fill(71);
        const copyKey = new Uint8Array(32).fill(72);
        const sourceOwner = await prepareArtifactOwner(mode, sourceKey, 71);
        const randomBytes = (size: number) => crypto.getRandomValues(new Uint8Array(size));
        const recipient = mode === 'e2ee' ? (await inReadSnapshot(tx =>
            readCurrentAccountResourceRecipientsInTx(tx, [sourceOwner.ownerId]))).get(sourceOwner.ownerId)!.recipient : undefined;
        const copyEnvelope = recipient ? await sealAccountRecipientDataKey({
            recipient: { kind: 'other', recipient }, purpose: 'artifact', dataKey: copyKey, randomBytes,
        }) : undefined;
        const encode = async (value: object, key: Uint8Array) => mode === 'plain' ? privacyKit.decodeBase64(encodePlainArtifactStoredContent(value))
            : await sealSessionDataKeyBundleV0(value, key);
        const create = async (artifactId: string, publication: boolean) => {
            const header = { kind: 'workflow-definition.v1', definitionId: artifactId, ...(publication ? { publication: true } : {}) };
            const codecKey = publication ? copyKey : sourceKey;
            expect(await createArtifact({
                artifactId, actorUserId: sourceOwner.ownerId, kind: tryDeriveArtifactStoredKindV1(header),
                header: await encode(header, codecKey),
                body: await encode({ body: publication ? 'portable fixture' : 'private source fixture' }, codecKey),
                dataEncryptionKey: privacyKit.decodeBase64(publication && copyEnvelope
                    ? copyEnvelope.encryptedDataKey : sourceOwner.dataEncryptionKey),
                expectedOwnerContentPublicKeyFingerprint: sourceOwner.expectedOwnerContentPublicKeyFingerprint,
            })).toMatchObject({ ok: true });
        };
        const source = crypto.randomUUID();
        const copy = crypto.randomUUID();
        await create(source, false);
        await create(copy, true);
        const legacyLookup = crypto.randomUUID();
        const fragmentSecret = 'a'.repeat(43);
        const wrapForGuest = (dataKey: Uint8Array) => sealPublicShareDataKeyV1({
            dataKey, secret: fragmentSecret, randomBytes,
        });
        const reviewKeys = recipient ? await (async () => {
            const discussionKey = randomBytes(32);
            const envelope = await sealAccountRecipientDataKey({
                recipient: { kind: 'other', recipient }, purpose: 'discussion', dataKey: discussionKey, randomBytes,
            });
            return { dataEncryptionKey: envelope.encryptedDataKey,
                expectedOwnerContentPublicKeyFingerprint: envelope.recipientContentPublicKeyFingerprint,
                sealedDiscussionKey: wrapForGuest(discussionKey),
                titleContent: { t: 'encrypted' as const, c: privacyKit.encodeBase64(await sealSessionDataKeyBundleV0({ v: 1, title: 'Review' }, discussionKey)) } };
        })() : undefined;
        const legacy = await db.publicSessionShare.create({ data: {
            artifactId: source, createdByUserId: sourceOwner.ownerId, keyDerivation: 'fragment_v1',
            tokenHash: createHash('sha256').update(legacyLookup).digest(),
            ...(mode === 'e2ee' ? { encryptedDataKey: privacyKit.decodeBase64(wrapForGuest(sourceKey)) } : {}),
        } });
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const ownerHeaders = { 'x-test-user-id': sourceOwner.ownerId };
            const lookupId = crypto.randomUUID();
            const createLink = (id: string, lookup: string) => app.inject({ method: 'POST', url: '/v1/public-shares', headers: ownerHeaders,
                payload: { subject: { kind: 'artifact', id }, lookupId: lookup, keyDerivation: 'fragment_v1',
                    commentMode: 'open', reviewKeys, ...(id === copy ? { workflowSourceArtifactId: source } : {}),
                    ...(mode === 'e2ee' ? { encryptedDataKey: wrapForGuest(id === copy ? copyKey : sourceKey) } : {}) } });
            const refused = await createLink(source, crypto.randomUUID());
            expect(refused.json()).toMatchObject({ error: 'artifact_kind_not_shareable' });
            if (mode === 'plain') {
                const claimed = tryDeriveArtifactStoredKindV1({ kind: 'workflow-definition.v1', publication: true });
                await db.artifact.update({ where: { id: source }, data: { kind: claimed } });
                expect((await createLink(source, crypto.randomUUID())).json()).toMatchObject({ error: 'artifact_kind_not_shareable' });
                await db.artifact.update({ where: { id: source }, data: { kind: null } });
            }
            const effectiveLookup = mode === 'e2ee' ? legacyLookup : lookupId;
            const oldOrigin = resolveStoredContentPublicShareOrigin(source)!;
            const fetch: typeof globalThis.fetch = async (url, init) => {
                const request = new URL(String(url));
                const result = await app.inject({ method: init?.method === 'POST' ? 'POST' : 'GET', url: request.pathname + request.search,
                    headers: { host: request.host, ...Object.fromEntries(new Headers(init?.headers)) },
                    ...(typeof init?.body === 'string' ? { payload: init.body } : {}) });
                return new Response(result.body, { status: result.statusCode });
            };
            const guestSecret = () => 'B'.repeat(43);
            async function openGuest(expectedBody: string, origin: string, lookup: string) {
                const location = { origin, pathname: `/s/${lookup}`, hash: `#k=${fragmentSecret}` };
                const opened = await loadPublicShareViewerContent({ location, fetch, guestSecret });
                if (opened.status !== 'ready' || !opened.review) throw new Error(`Workflow review unavailable (${opened.status})`);
                expect(opened.artifact?.body).toEqual({ kind: 'text', text: expectedBody });
                return createPublicShareReviewClient({ origin: location.origin, ...opened.review, review: opened.review.open,
                    encrypted: mode === 'e2ee', fetch, randomBytes });
            }
            let oldDiscussionId: string | null = null;
            let oldCommentId: string | undefined;
            if (mode === 'e2ee') {
                // An older E2EE writer did not stamp the kind. The original URL was issued on the source hostname.
                await db.artifact.update({ where: { id: source }, data: { kind: null } });
                const old = await createLink(source, legacyLookup);
                expect(old.statusCode, old.body).toBe(200);
                oldDiscussionId = (await db.publicSessionShare.findUniqueOrThrow({ where: { id: legacy.id } })).reviewDiscussionId;
                expect(oldDiscussionId).not.toBeNull();
                const opened = await app.inject({ method: 'GET', url: `/v1/public-shares/${legacyLookup}/content`,
                    headers: { host: new URL(oldOrigin).host } });
                expect(opened.statusCode, opened.body).toBe(200);
                expect(openPublicShareDataKeyV1({ encryptedDataKey: opened.json().encryptedDataKey, secret: fragmentSecret })).toEqual(sourceKey);
                const originalGuest = await openGuest('private source fixture', oldOrigin, legacyLookup);
                const oldComment = await originalGuest.post({ name: 'Ada', text: 'Comment before conversion' });
                if (!oldComment.ok) throw new Error(`Could not post a legacy review (${oldComment.failure})`);
                oldCommentId = oldComment.value.id;
            }
            const previousWorkflowLink = { artifactId: source, shareId: legacy.id, preserveBearer: true };
            const convert = (lookup: string, previous: typeof previousWorkflowLink) => app.inject({ method: 'POST',
                url: '/v1/public-shares', headers: ownerHeaders, payload: {
                    subject: { kind: 'artifact', id: copy }, lookupId: lookup, keyDerivation: 'fragment_v1',
                    encryptedDataKey: wrapForGuest(copyKey), previousWorkflowLink: previous,
                } });
            if (mode === 'e2ee') {
                const outsider = await prepareArtifactOwner('e2ee', sourceKey, 74);
                const other = await db.artifact.create({ data: {
                    id: crypto.randomUUID(), accountId: outsider.ownerId,
                    header: await encode({ title: 'Other Account' }, sourceKey), body: await encode({ body: 'other' }, sourceKey),
                    dataEncryptionKey: privacyKit.decodeBase64(outsider.dataEncryptionKey),
                } });
                const foreign = await db.publicSessionShare.create({ data: {
                    artifactId: other.id, createdByUserId: outsider.ownerId, keyDerivation: 'fragment_v1',
                    tokenHash: createHash('sha256').update('other-account-share').digest(),
                } });
                expect((await convert('other-account-share', { ...previousWorkflowLink, artifactId: other.id, shareId: foreign.id })).statusCode).toBe(403);
                expect((await convert(crypto.randomUUID(), previousWorkflowLink)).statusCode).toBe(403);
            }
            const created = mode === 'e2ee' ? await convert(legacyLookup, previousWorkflowLink) : await createLink(copy, lookupId);
            expect(created.statusCode, created.body).toBe(200);
            const { publicShare, viewerOrigin } = StoredContentPublicShareCreateResponseV1Schema.parse(created.json());
            expect(publicShare.subject).toEqual({ kind: 'artifact', id: copy });
            const visitor = (lookup: string, origin = viewerOrigin) => app.inject({
                method: 'GET', url: `/v1/public-shares/${lookup}/content`, headers: { host: new URL(origin).host },
            });
            if (mode === 'e2ee') {
                expect(publicShare).toMatchObject({ id: legacy.id, commentMode: 'open', useCount: 2 });
                expect(viewerOrigin).toBe(oldOrigin);
                expect(await db.publicSessionShare.findUniqueOrThrow({ where: { id: legacy.id } }))
                    .toMatchObject({ reviewDiscussionId: oldDiscussionId, artifactId: copy });
                expect((await visitor(legacyLookup, resolveStoredContentPublicShareOrigin(copy)!)).statusCode).toBe(404);
            } else {
                expect((await visitor(legacyLookup)).statusCode).toBe(404);
            }
            const served = await visitor(effectiveLookup);
            expect(served.statusCode).toBe(200);
            const guestBody = served.json().content.body;
            if (mode === 'e2ee') {
                const key = openPublicShareDataKeyV1({ encryptedDataKey: served.json().encryptedDataKey, secret: fragmentSecret });
                expect(key).toEqual(copyKey);
                expect(await openSessionDataKeyBundleV0(privacyKit.decodeBase64(guestBody), copyKey))
                    .toMatchObject({ status: 'authenticated', value: { body: 'portable fixture' } });
            } else {
                expect(decodePlainArtifactStoredContent(guestBody)).toEqual({ body: 'portable fixture' });
            }
            const guest = await openGuest('portable fixture', viewerOrigin, effectiveLookup);
            if (mode === 'e2ee') {
                expect(await guest.list()).toMatchObject({ ok: true, value: { comments: [{ id: oldCommentId, mine: true }] } });
                const history = await app.inject({ url: `/v1/artifacts/${copy}/public-review-discussions`, headers: ownerHeaders });
                expect(history.json()).toMatchObject({ discussions: [{ id: oldDiscussionId }] });
            }
            const posted = await guest.post({ name: 'Ada', text: 'Keep this review while updating the Workflow' });
            if (!posted.ok) throw new Error(`Could not post a Workflow review (${posted.failure})`);
            expect(await updateArtifact({ artifactId: copy, actorUserId: sourceOwner.ownerId, body: {
                bytes: await encode({ body: 'updated portable fixture' }, copyKey), expectedVersion: 1,
            } })).toMatchObject({ ok: true, didWrite: true, body: { version: 2 } });
            const reopened = await openGuest('updated portable fixture', viewerOrigin, effectiveLookup);
            const reopenedReview = await reopened.list();
            expect(reopenedReview).toMatchObject({ ok: true, value: { comments: expect.arrayContaining([
                expect.objectContaining({ id: posted.value.id, mine: true }),
                ...(oldCommentId ? [expect.objectContaining({ id: oldCommentId, mine: true })] : []),
            ]) } });
            expect(await db.publicSessionShare.findUnique({ where: { artifactId: copy }, select: { id: true } })).toEqual({ id: publicShare.id });
            const retained = await app.inject({ method: 'GET', headers: ownerHeaders, url: `/v1/public-shares?subjectKind=artifact&subjectId=${source}` });
            expect(retained.json()).toMatchObject({ publicShares: mode === 'e2ee' ? [] : [{ id: legacy.id }] });

            const replacementLookup = crypto.randomUUID();
            const workflowCopyMutation = {
                header: privacyKit.encodeBase64(await encode({ kind: 'workflow-definition.v1', publication: true, title: 'Replacement' }, copyKey)),
                body: privacyKit.encodeBase64(await encode({ body: 'replacement portable fixture' }, copyKey)),
                expectedHeaderVersion: 1,
                expectedBodyVersion: 2,
            };
            const replaceLink = (mutation: typeof workflowCopyMutation, omitReviewKey = false) => app.inject({
                method: 'POST', url: '/v1/public-shares', headers: ownerHeaders,
                payload: { subject: { kind: 'artifact', id: copy }, lookupId: replacementLookup, keyDerivation: 'fragment_v1',
                    workflowSourceArtifactId: source, workflowCopyMutation: mutation, commentMode: 'open', ...(!omitReviewKey && reviewKeys ? { reviewKeys } : {}),
                    ...(mode === 'e2ee' ? { encryptedDataKey: wrapForGuest(copyKey) } : {}) },
            });
            const stale = await replaceLink({ ...workflowCopyMutation, expectedBodyVersion: 1 });
            expect(stale.statusCode, stale.body).toBe(409);
            expect(stale.json()).toMatchObject({ error: 'version_mismatch' });
            if (mode === 'e2ee') {
                const refused = await replaceLink(workflowCopyMutation, true);
                expect(refused.json()).toMatchObject({ error: 'public_share_review_key_required' });
            }
            expect(await db.artifact.findUnique({ where: { id: copy }, select: { bodyVersion: true } })).toEqual({ bodyVersion: 2 });
            await openGuest('updated portable fixture', viewerOrigin, effectiveLookup);
            const replacement = await replaceLink(workflowCopyMutation);
            expect(replacement.statusCode, replacement.body).toBe(200);
            expect(replacement.json()).toMatchObject({ workflowCopyRevision: { headerVersion: 2, bodyVersion: 3 } });
            expect((await visitor(effectiveLookup)).statusCode).toBe(404);
            const shown = await visitor(replacementLookup, replacement.json().viewerOrigin);
            expect(shown.statusCode, shown.body).toBe(200);
            expect(await db.artifact.findUnique({ where: { id: copy }, select: { bodyVersion: true } })).toEqual({ bodyVersion: 3 });
            const issuedBody: string = shown.json().content.body;
            if (mode === 'e2ee') {
                expect(await openSessionDataKeyBundleV0(privacyKit.decodeBase64(issuedBody), copyKey))
                    .toMatchObject({ status: 'authenticated', value: { body: 'replacement portable fixture' } });
            } else {
                expect(decodePlainArtifactStoredContent(issuedBody)).toEqual({ body: 'replacement portable fixture' });
            }
            // The Home cannot derive an E2EE copy's id, so deleting the source reaches the copy's link through its recorded source.
            expect(await deleteArtifact({ artifactId: source, actorUserId: sourceOwner.ownerId })).toMatchObject({ ok: true });
            expect((await visitor(replacementLookup, replacement.json().viewerOrigin)).statusCode).toBe(404);
        });
    });

    it.each(['Workflow', 'Artifact', 'older HTTP'] as const)('withdraws the anonymous publication when the owner deletes through %s', async entryPoint => {
        const owner = await prepareArtifactOwner('plain', new Uint8Array(32), 75);
        const artifactId = crypto.randomUUID();
        const revision = { headerVersion: 1, bodyVersion: 1 };
        const source = { artifactId, ownerAccountId: owner.ownerId, access: 'owner' as const, encryptionMode: 'plain' as const,
            dataKey: null, revision, header: { kind: 'workflow-definition.v1', definitionId: artifactId, revision, metadata: { title: 'Published Workflow' } },
            body: JSON.stringify({ kind: 'workflow-definition.v1', definition: { version: 1, defaults: {}, inputs: [], blocks: [
                { kind: 'step', id: 'step-1', document: { text: 'Portable step', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
            ] } }) };
        const writeArtifact = async (input: Pick<typeof source, 'artifactId' | 'body'> & { header: Record<string, unknown>; idScope?: ArtifactIdScopeV1 }) =>
            createArtifact({ artifactId: input.artifactId, actorUserId: owner.ownerId, idScope: input.idScope,
                kind: tryDeriveArtifactStoredKindV1(input.header),
                header: privacyKit.decodeBase64(encodePlainArtifactStoredContent(input.header)),
                body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: input.body })),
                dataEncryptionKey: privacyKit.decodeBase64(owner.dataEncryptionKey) });
        expect(await writeArtifact(source)).toMatchObject({ ok: true });
        await withAuthenticatedTestApp(app => { publicShareRoutes(app); artifactsRoutes(app); }, async app => {
            const headers = { 'x-test-user-id': owner.ownerId };
            const rows = new Map<string, Omit<typeof source, 'header'> & { header: Record<string, unknown> }>([[artifactId, source]]);
            const read = async (id: string) => await db.artifact.findUnique({ where: { id }, select: { id: true } }) ? rows.get(id) ?? null : null;
            const issued: ArtifactPublicLinkIssuedV1[] = [];
            const links = createArtifactPublicLinkActionsV1({ read,
                randomBytes: size => crypto.getRandomValues(new Uint8Array(size)),
                writeWorkflowPublicCopy: async copy => {
                    expect(await writeArtifact(copy)).toMatchObject({ ok: true });
                    rows.set(copy.artifactId, { ...source, ...copy });
                },
                onPublicLinkIssued: value => { issued.push(value); },
                request: async ({ method, path, body }) => {
                    const response = await app.inject({ method, url: path,
                        headers: body === undefined ? headers : { ...headers, 'content-type': 'application/json' },
                        payload: body === undefined ? undefined : JSON.stringify(body) });
                    expect(response.statusCode, response.body).toBe(200);
                    return response.json();
                },
            });
            const created = ArtifactActionOutputSchemasV1['artifact.public_link.create'].parse(
                await links({ actionId: 'artifact.public_link.create', input: { artifactId } }));
            expect(issued).toHaveLength(1);
            const link = issued[0]!;
            const visitor = () => app.inject({ url: `/v1/public-shares/${link.lookupId}/content`, headers: { host: new URL(link.url).host } });
            expect((await visitor()).statusCode).toBe(200);
            const unused = () => { throw new Error('Unrelated Workflow port called during delete'); };
            const remove = async (id: string, options?: { expectedRevision?: typeof revision }) => {
                const expected = options?.expectedRevision;
                const suffix = expected ? `/revision/${expected.headerVersion}/${expected.bodyVersion}` : '';
                const response = await app.inject({ method: 'DELETE', url: `/v1/artifacts/${id}${suffix}`, headers });
                return response.statusCode === 200 ? { ok: true as const }
                    : { ok: false as const, errorCode: response.statusCode === 409 ? 'version_mismatch' : 'not_found', error: response.body };
            };
            const definitions = createWorkflowDefinitionActions({ encodeListCursor: unused, artifactStore: {
                read, readPublicLinkResource: read, list: unused, create: unused, update: unused, delete: remove,
            } });
            const executor = createActionExecutor({
                workflowAction: createWorkflowActionExecutor({ definitions, isWorkflowFeatureEnabled: () => entryPoint !== 'Artifact', runs: { execute: unused } }),
                artifactAction: async args => {
                    if (args.actionId === 'artifact.get') {
                        const row = await read(args.input.artifactId);
                        if (!row) return { artifact: null };
                        const { encryptionMode: _mode, dataKey: _key, ...artifact } = row;
                        return { artifact: { ...artifact, publicAudience: 'none', seq: 1, createdAt: 1, updatedAt: 1 } };
                    }
                    if (args.actionId === 'artifact.delete') {
                        const result = await remove(args.input.artifactId, args.input);
                        return result.ok ? { artifactId: args.input.artifactId, deleted: true } : result;
                    }
                    return unused();
                },
            });
            const context = { surface: 'ui', authority: 'present_user', runtimeAccountId: owner.ownerId,
                expectedAccountId: owner.ownerId, actionCaller: { kind: 'host' },
                actionsSettings: normalizeActionsSettingsV1({ v: 1, approvalWaivedSurfaces: {
                    'artifact.delete': ['ui'], 'workflow.definition.delete': ['ui'],
                } }) } as const;
            if (entryPoint === 'Workflow') {
                await expect(executor.execute('workflow.definition.delete', { definitionId: artifactId }, context))
                    .resolves.toMatchObject({ ok: true, result: { deleted: true, definitionId: artifactId } });
            } else if (entryPoint === 'Artifact') {
                await expect(executor.execute('artifact.delete', { artifactId, expectedRevision: { ...revision, bodyVersion: 2 } }, context))
                    .resolves.toMatchObject({ ok: false, errorCode: 'currentness_conflict' });
                expect((await visitor()).statusCode).toBe(200);
                await expect(executor.execute('artifact.delete', { artifactId, expectedRevision: revision }, context))
                    .resolves.toMatchObject({ ok: true, result: { deleted: true, artifactId } });
            } else {
                await expect(remove(artifactId)).resolves.toEqual({ ok: true });
            }
            expect((await visitor()).statusCode).toBe(404);
            if (entryPoint === 'older HTTP') {
                // A stale Share sheet can reach Home after its source was deleted. The copy
                // still exists on this older path, but it can no longer be published.
                const retry = await app.inject({ method: 'POST', url: '/v1/public-shares', headers,
                    payload: { subject: created.publicShare.subject, workflowSourceArtifactId: artifactId,
                        lookupId: 'stale-workflow-publication-lookup', keyDerivation: 'fragment_v1' } });
                expect(retry.statusCode, retry.body).toBe(403);
            } else {
                await expect(db.artifact.findUnique({ where: { id: created.publicShare.subject.id } })).resolves.toBeNull();
            }
        });
    });

    it('replaces an older unclassified Workflow link when the plain source header is server sealed', async () => {
        vi.stubEnv('HAPPIER_FEATURE_ENCRYPTION__PLAIN_ACCOUNT_ARTIFACTS_AT_REST', 'server_sealed');
        try {
            const owner = await prepareArtifactOwner('plain', new Uint8Array(32), 76);
            const artifactId = crypto.randomUUID();
            const copyId = crypto.randomUUID();
            for (const id of [artifactId, copyId]) {
                const header = { kind: 'workflow-definition.v1', definitionId: id, ...(id === copyId ? { publication: true } : {}) };
                expect(await createArtifact({ artifactId: id, actorUserId: owner.ownerId,
                    ...(id === copyId ? { kind: tryDeriveArtifactStoredKindV1(header) } : {}),
                    header: privacyKit.decodeBase64(encodePlainArtifactStoredContent(header)),
                    body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: id })),
                    dataEncryptionKey: privacyKit.decodeBase64(owner.dataEncryptionKey) })).toMatchObject({ ok: true });
            }
            await db.artifact.update({ where: { id: artifactId }, data: { kind: null } });
            const storedSource = await db.artifact.findUniqueOrThrow({ where: { id: artifactId }, select: { header: true, kind: true } });
            expect(storedSource.kind).toBeNull();
            expect(JSON.parse(new TextDecoder().decode(storedSource.header))).toMatchObject({ t: 'sealed_v1' });
            const older = await db.publicSessionShare.create({ data: { createdByUserId: owner.ownerId, artifactId,
                keyDerivation: 'fragment_v1', tokenHash: createHash('sha256').update('sealed-legacy-lookup').digest() } });
            await withAuthenticatedTestApp(publicShareRoutes, async app => {
                const response = await app.inject({ method: 'POST', url: '/v1/public-shares',
                    headers: { 'x-test-user-id': owner.ownerId }, payload: { subject: { kind: 'artifact', id: copyId },
                        lookupId: 'sealed-replacement-lookup', keyDerivation: 'fragment_v1',
                        previousWorkflowLink: { artifactId, shareId: older.id } } });
                expect(response.statusCode, response.body).toBe(200);
                expect(StoredContentPublicShareCreateResponseV1Schema.parse(response.json()).publicShare.subject.id).toBe(copyId);
            });
        } finally {
            vi.unstubAllEnvs();
        }
    });

    it('updates Artifact review settings as the owner without rotating or spending the public link', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const outsider = await db.account.create({ data: { encryptionMode: 'plain' } });
        const artifactId = crypto.randomUUID();
        const lookupId = crypto.randomUUID();
        const header = { kind: 'design_preview.v1', title: 'Review' };
        expect(await createArtifact({
            artifactId, actorUserId: owner.id, kind: tryDeriveArtifactStoredKindV1(header),
            header: privacyKit.decodeBase64(encodePlainArtifactStoredContent(header)),
            body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: 'Review' })),
            dataEncryptionKey: privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER),
        })).toMatchObject({ ok: true });

        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const created = await app.inject({ method: 'POST', url: '/v1/public-shares',
                headers: { 'x-test-user-id': owner.id },
                payload: { subject: { kind: 'artifact', id: artifactId }, lookupId, keyDerivation: 'fragment_v1', maxUses: 1 } });
            expect(created.statusCode, created.body).toBe(200);
            const { publicShare, viewerOrigin } = StoredContentPublicShareCreateResponseV1Schema.parse(created.json());
            expect(publicShare).toMatchObject({ commentMode: 'open', commentVisibility: 'own_and_replies' });
            const content = await app.inject({ method: 'GET', url: `/v1/public-shares/${lookupId}/content`,
                headers: { host: new URL(viewerOrigin).host } });
            expect(content.statusCode, content.body).toBe(200);
            const update = (accountId: string, subject = artifactId) => app.inject({
                method: 'PATCH', url: `/v1/public-shares/${publicShare.id}`, headers: { 'x-test-user-id': accountId },
                payload: { artifactId: subject, commentMode: 'view_only', commentVisibility: 'everyone' },
            });
            expect((await update(outsider.id)).statusCode).toBe(403);
            expect((await update(owner.id, crypto.randomUUID())).statusCode).toBe(403);
            const changed = await update(owner.id);
            expect(changed.statusCode, changed.body).toBe(200);
            expect(changed.json()).toMatchObject({ publicShare: { id: publicShare.id, useCount: 1, maxUses: 1,
                commentMode: 'view_only', commentVisibility: 'everyone' } });
            const retained = await db.publicSessionShare.findUniqueOrThrow({ where: { id: publicShare.id } });
            expect(Buffer.from(retained.tokenHash)).toEqual(createHash('sha256').update(lookupId).digest());
            expect(retained.useCount).toBe(1);
        });
    });

    it('lets the admitted guest continue a one-use link across network changes', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const artifactId = crypto.randomUUID();
        const lookupId = crypto.randomUUID();
        const header = { kind: 'text', title: 'Review' };
        expect(await createArtifact({
            artifactId, actorUserId: owner.id, kind: tryDeriveArtifactStoredKindV1(header),
            header: privacyKit.decodeBase64(encodePlainArtifactStoredContent(header)),
            body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: 'Review' })),
            dataEncryptionKey: privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER),
        })).toMatchObject({ ok: true });
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const created = await app.inject({ method: 'POST', url: '/v1/public-shares',
                headers: { 'x-test-user-id': owner.id },
                payload: { subject: { kind: 'artifact', id: artifactId }, lookupId, keyDerivation: 'fragment_v1', maxUses: 1 } });
            expect(created.statusCode, created.body).toBe(200);
            const { publicShare, viewerOrigin } = StoredContentPublicShareCreateResponseV1Schema.parse(created.json());
            const visit = (guestSecret: string, remoteAddress: string, agent: string) => app.inject({ method: 'GET',
                url: `/v1/public-shares/${lookupId}/content`, remoteAddress,
                headers: { host: new URL(viewerOrigin).host, 'x-public-share-guest-secret': guestSecret, 'user-agent': agent } });
            const secret = 'A'.repeat(43);
            expect((await visit(secret, '192.0.2.1', 'first')).statusCode).toBe(200);
            await db.publicShareAccessLog.updateMany({ where: { publicShareId: publicShare.id },
                data: { accessedAt: new Date(Date.now() - 11 * 60 * 1000) } });
            expect((await visit(secret, '192.0.2.2', 'second')).statusCode).toBe(200);
            expect((await visit('B'.repeat(43), '192.0.2.1', 'first')).statusCode).toBe(404);
            expect(await db.publicSessionShare.findUnique({ where: { id: publicShare.id } })).toMatchObject({ useCount: 1 });
            expect(await db.publicShareAccessLog.count({ where: { publicShareId: publicShare.id } })).toBe(2);
            await db.publicShareAccessLog.deleteMany({ where: { publicShareId: publicShare.id } });
            expect((await visit(secret, '192.0.2.2', 'second')).statusCode).toBe(200);
            expect(await db.publicShareAccessLog.count({ where: { publicShareId: publicShare.id } })).toBe(1);
            const rotated = await app.inject({ method: 'POST', url: '/v1/public-shares', headers: { 'x-test-user-id': owner.id },
                payload: { subject: { kind: 'artifact', id: artifactId }, lookupId: crypto.randomUUID(), keyDerivation: 'fragment_v1', maxUses: 1 } });
            expect(rotated.statusCode, rotated.body).toBe(200);
            expect((await visit(secret, '192.0.2.2', 'second')).statusCode).toBe(404);
            expect(await db.publicShareGuestGrant.count({ where: { publicShareId: publicShare.id } })).toBe(0);
        });
    });

    it('isolates guest threads and email while allowing the owner to moderate', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const artifactId = crypto.randomUUID();
        const lookupId = crypto.randomUUID();
        const header = { kind: 'design_preview.v1', title: 'Review' };
        expect(await createArtifact({
            artifactId, actorUserId: owner.id, kind: tryDeriveArtifactStoredKindV1(header),
            header: privacyKit.decodeBase64(encodePlainArtifactStoredContent(header)),
            body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: 'Review' })),
            dataEncryptionKey: privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER),
        })).toMatchObject({ ok: true });
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const ownerHeaders = { 'x-test-user-id': owner.id };
            const created = await app.inject({ method: 'POST', url: '/v1/public-shares', headers: ownerHeaders,
                payload: { subject: { kind: 'artifact', id: artifactId }, lookupId, keyDerivation: 'fragment_v1' } });
            expect(created.statusCode, created.body).toBe(200);
            const { publicShare, viewerOrigin } = StoredContentPublicShareCreateResponseV1Schema.parse(created.json());
            const url = `/v1/public-shares/${lookupId}`;
            const a = { host: new URL(viewerOrigin).host, 'x-public-share-guest-secret': 'A'.repeat(43) };
            const b = { ...a, 'x-public-share-guest-secret': 'B'.repeat(43) };
            const post = (headers: typeof a) => app.inject({ method: 'POST', url: `${url}/comments`, headers,
                payload: { localId: crypto.randomUUID(), email: { t: 'plain', v: 'ada@example.test' },
                    content: { t: 'plain', v: { v: 1, parts: [{ t: 'text', text: 'Looks good' }],
                        publicReview: { name: 'Ada', pin: { frameId: 'frame', nodeId: 'node', x: 0.25, y: 0.5 } } } } } });
            expect((await app.inject({ method: 'GET', url: `${url}/content`, headers: a })).statusCode).toBe(200);
            expect((await app.inject({ method: 'GET', url: `${url}/content`, headers: b })).statusCode).toBe(200);
            // A guest who takes back the only comment leaves nothing to list; the next comment brings the Discussion back.
            const listed = async () => {
                const result = await listDiscussions({ actorAccountId: owner.id, state: 'active', publicReviewArtifactId: artifactId,
                    authentication: readSessionAccessAuthenticationFromRequest({ authAuthority: 'present_user' }) });
                if (!result.ok) throw new Error(result.error);
                return result.value.discussions;
            };
            const only = await post(a);
            const [opened] = await listed();
            expect((await app.inject({ method: 'DELETE', url: `${url}/comments/${only.json().comment.id}`, headers: a })).statusCode).toBe(200);
            expect(await listed()).toEqual([]);
            expect(await getDiscussion({ actorAccountId: owner.id, discussionId: opened!.id,
                authentication: readSessionAccessAuthenticationFromRequest({ authAuthority: 'present_user' }) }))
                .toEqual({ ok: false, error: 'discussion_not_found' });
            const posted = await post(a);
            expect(posted.statusCode, posted.body).toBe(200);
            const { comment } = posted.json();
            expect(comment).toMatchObject({ mine: true, content: { t: 'plain', v: {
                publicReview: { name: 'Ada', pin: { frameId: 'frame', nodeId: 'node', x: 0.25, y: 0.5 } },
            } } });
            expect((await app.inject({ method: 'GET', url: `${url}/comments`, headers: b })).json().comments).toEqual([]);
            const settings = `/v1/public-shares/${publicShare.id}`;
            const ownerReply = await app.inject({ method: 'POST', url: `${settings}/review-comments`, headers: ownerHeaders, payload: {
                artifactId, comment: { localId: crypto.randomUUID(), replyTo: comment.id,
                    content: { t: 'plain', v: { v: 1, parts: [{ t: 'text', text: 'Thank you' }], publicReview: { name: 'Owner' } } } },
            } });
            expect(ownerReply.statusCode, ownerReply.body).toBe(200);
            expect((await app.inject({ method: 'GET', url: `${url}/comments`, headers: a })).json().comments)
                .toMatchObject([{ id: ownerReply.json().comment.id, replyTo: comment.id, mine: false }, { id: comment.id, mine: true }]);
            expect((await app.inject({ method: 'GET', url: `${url}/comments`, headers: b })).json().comments).toEqual([]);
            expect((await app.inject({ method: 'PATCH', url: settings, headers: ownerHeaders,
                payload: { artifactId, commentMode: 'view_only', commentVisibility: 'everyone' } })).statusCode).toBe(200);
            expect((await post(a)).json().error).toBe('public_share_comments_disabled');
            const page = await app.inject({ method: 'GET', url: `${url}/comments`, headers: b });
            expect(page.json().comments).toMatchObject([{ id: ownerReply.json().comment.id, mine: false }, { id: comment.id, mine: false }]);
            expect(page.body).not.toContain('ada@example.test');
            expect(page.body).not.toContain('sourceWorkRef');
            expect(page.body).not.toContain('guestSecretHash');
            const ownerPage = await app.inject({ method: 'GET', url: `${settings}/review-comments?artifactId=${artifactId}`, headers: ownerHeaders });
            expect(ownerPage.json().comments).toEqual([
                expect.objectContaining({ id: ownerReply.json().comment.id, author: 'owner' }),
                expect.objectContaining({ id: comment.id, author: 'guest', email: { t: 'plain', v: 'ada@example.test' } }),
            ]);
            const attention = await readDiscussionAttention({ actorAccountId: owner.id, discussionId: ownerPage.json().discussionId,
                authentication: readSessionAccessAuthenticationFromRequest({ authAuthority: 'present_user' }) });
            expect(attention).toMatchObject({ ok: true, value: { discussions: [{
                discussion: { unreadCount: 1 }, occurrences: [{ type: 'update', message: { id: comment.id } }],
            }] } });
            const moderate = (hidden: boolean) => app.inject({ method: 'PATCH', url: `${settings}/review-comments/${comment.id}`,
                headers: ownerHeaders, payload: { artifactId, hidden } });
            expect((await moderate(true)).statusCode).toBe(200);
            expect((await app.inject({ method: 'GET', url: `${url}/comments`, headers: b })).json().comments)
                .toMatchObject([{ id: ownerReply.json().comment.id }]);
            expect((await moderate(false)).statusCode).toBe(200);
            expect((await app.inject({ method: 'GET', url: `${url}/comments`, headers: b })).json().comments)
                .toMatchObject([{ id: ownerReply.json().comment.id }, { id: comment.id }]);
            expect((await app.inject({ method: 'DELETE', url: `${settings}/review-comments/${comment.id}`,
                headers: ownerHeaders, payload: { artifactId } })).statusCode).toBe(200);
            expect((await app.inject({ method: 'GET', url: `${url}/comments`, headers: b })).json().comments)
                .toMatchObject([{ id: ownerReply.json().comment.id }]);

            const setVisibility = (commentVisibility: string) => app.inject({ method: 'PATCH', url: settings, headers: ownerHeaders,
                payload: { artifactId, commentMode: 'open', commentVisibility } });
            expect((await setVisibility('everyone')).statusCode).toBe(200);
            const guestComment = { localId: crypto.randomUUID(),
                content: { t: 'plain', v: { v: 1, parts: [{ t: 'text', text: 'Original' }], publicReview: { name: 'Ada' } } } };
            const commentRequest = (payload: unknown) =>
                app.inject({ method: 'POST', url: `${url}/comments`, headers: a, payload });
            const badReply = await commentRequest({ ...guestComment, replyTo: crypto.randomUUID() });
            expect(badReply.statusCode).toBe(400);
            expect(badReply.json()).toEqual({ error: 'discussion_invalid_reply_target' });
            const badEmail = await commentRequest({ ...guestComment, email: { t: 'encrypted', c: 'AA==' } });
            expect(badEmail.statusCode).toBe(400);
            expect(badEmail.json()).toEqual({ error: 'public_share_review_email_invalid' });
            const original = await commentRequest(guestComment);
            expect(original.statusCode, original.body).toBe(200);
            expect((await app.inject({ method: 'PATCH', url: `${url}/comments/${original.json().comment.id}`, headers: a,
                payload: { content: { ...guestComment.content, v: { ...guestComment.content.v, parts: [{ t: 'text', text: 'Edited' }] } } },
            })).statusCode).toBe(200);
            const replay = await commentRequest(guestComment);
            expect(replay.statusCode).toBe(409);
            expect(replay.json()).toEqual({ error: 'discussion_idempotency_conflict' });

            const commentInput = (name: string, replyTo?: string) => ({ localId: crypto.randomUUID(), replyTo,
                content: { t: 'plain', v: { v: 1, parts: [{ t: 'text', text: 'Follow up' }], publicReview: { name } } } });
            const thread = await app.inject({ method: 'POST', url: `${url}/comments`, headers: a, payload: commentInput('Ada') });
            const otherReply = await app.inject({ method: 'POST', url: `${url}/comments`, headers: b,
                payload: commentInput('Ben', thread.json().comment.id) });
            const directedReply = await app.inject({ method: 'POST', url: `${settings}/review-comments`, headers: ownerHeaders,
                payload: { artifactId, comment: commentInput('Owner', otherReply.json().comment.id) } });
            expect(directedReply.statusCode, directedReply.body).toBe(200);
            const sharedThread = await app.inject({ method: 'GET', url: `${url}/comments`, headers: a });
            expect(sharedThread.json().comments).toEqual(expect.arrayContaining([
                expect.objectContaining({ id: otherReply.json().comment.id, author: 'guest', mine: false }),
                expect.objectContaining({ id: directedReply.json().comment.id, author: 'owner', mine: false }),
            ]));

            const disposable = await post(b);
            expect(disposable.statusCode, disposable.body).toBe(200);
            const disposableId = disposable.json().comment.id;
            const removeGuestComment = (headers: typeof a) => app.inject({
                method: 'DELETE', url: `${url}/comments/${disposableId}`, headers,
            });
            const foreignDelete = await removeGuestComment(a);
            expect(foreignDelete.statusCode).toBe(404);
            expect(foreignDelete.json()).toEqual({ error: 'discussion_not_found' });
            expect((await app.inject({ method: 'GET', url: `${url}/comments`, headers: b })).json().comments)
                .toEqual(expect.arrayContaining([expect.objectContaining({ id: disposableId, mine: true })]));
            const ownDelete = await removeGuestComment(b);
            expect(ownDelete.statusCode, ownDelete.body).toBe(200);
            expect(await db.discussionMessage.findUnique({ where: { id: disposableId } })).toBeNull();
            // The last comment is gone; the owner's list goes on with the one before it.
            expect(await listed()).toMatchObject([{ latestMessage: { id: directedReply.json().comment.id } }]);

            expect((await setVisibility('own_and_replies')).statusCode).toBe(200);
            const replyId = directedReply.json().comment.id;
            const readGuestIds = async (headers: typeof a) =>
                (await app.inject({ method: 'GET', url: `${url}/comments`, headers })).json().comments.map((row: { id: string }) => row.id);
            expect(await readGuestIds(a)).not.toContain(replyId);
            expect(await readGuestIds(b)).toContain(replyId);
            expect((await app.inject({ method: 'DELETE', url: settings, headers: ownerHeaders })).statusCode).toBe(200);
            expect((await app.inject({ method: 'GET', url: `${url}/comments`, headers: b })).statusCode).toBe(404);
            const history = await app.inject({ url: `/v1/artifacts/${artifactId}/public-review-discussions`, headers: ownerHeaders });
            expect(history.statusCode, history.body).toBe(200);
            const discussionId = ownerPage.json().discussionId;
            expect(history.json().discussions).toContainEqual({ id: discussionId });
            const retained = await readDiscussionMessages({ actorAccountId: owner.id, discussionId,
                authentication: readSessionAccessAuthenticationFromRequest({ authAuthority: 'present_user' }) });
            expect(retained).toMatchObject({ ok: true, value: { messages: expect.arrayContaining([
                expect.objectContaining({ id: original.json().comment.id,
                    content: expect.objectContaining({ t: 'plain', v: expect.objectContaining({
                        parts: [{ t: 'text', text: 'Edited' }],
                    }) }) }),
            ]) } });

        });
    });

    it('keeps encrypted guest emails owner-only across Account recovery replacement and erases them with the Account', async () => {
        const artifactId = crypto.randomUUID();
        const lookupId = crypto.randomUUID();
        const fragmentSecret = 'a'.repeat(43);
        const artifactKey = crypto.getRandomValues(new Uint8Array(32));
        const discussionKey = crypto.getRandomValues(new Uint8Array(32));
        const randomBytes = (size: number) => crypto.getRandomValues(new Uint8Array(size));
        const sealed = async (value: unknown) => ({ t: 'encrypted' as const,
            c: privacyKit.encodeBase64(await sealSessionDataKeyBundleV0(value, discussionKey)) });
        const wrapGuest = (dataKey: Uint8Array) => sealPublicShareDataKeyV1({ dataKey, secret: fragmentSecret, randomBytes });
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const url = `/v1/public-shares/${lookupId}`;
            const guestSecret = 'A'.repeat(43);
            const emailText = 'owner-only@example.test';
            const review = { name: 'Private display name', pin: { frameId: 'private-frame', nodeId: 'private-node', x: 0.25, y: 0.5 } };
            const message = { v: 1, parts: [{ t: 'text', text: 'Confidential feedback' }], publicReview: review };
            const ownerHeadersFor = (accountId: string) => ({ 'x-test-user-id': accountId });
            const guestHeadersFor = (origin: string, secret: string) => ({ host: new URL(origin).host, 'x-public-share-guest-secret': secret });
            const openReview = async (headers: ReturnType<typeof guestHeadersFor>) => {
                const content = await app.inject({ method: 'GET', url: `${url}/content`, headers });
                expect(content.statusCode, content.body).toBe(200);
                const reviewOpen = PublicShareReviewOpenV1Schema.parse(content.json().review);
                const page = await app.inject({ method: 'GET', url: `${url}/comments`, headers });
                expect(page.statusCode, page.body).toBe(200);
                expect(page.json().email).toEqual(reviewOpen.email);
                return reviewOpen;
            };
            const guestClient = (viewerOrigin: string, reviewOpen: PublicShareReviewOpenV1) => createPublicShareReviewClient({
                origin: viewerOrigin, lookupId, fragmentSecret, consent: false, guestSecret, encrypted: true, review: reviewOpen,
                randomBytes, fetch: async (target, init) => {
                    const request = new URL(String(target));
                    const result = await app.inject({ method: 'POST', url: request.pathname + request.search, payload: JSON.parse(String(init?.body)),
                        headers: { host: request.host, ...Object.fromEntries(new Headers(init?.headers)) } });
                    return new Response(result.body, { status: result.statusCode });
                },
            });
            const publishAndPost = async (ownerId: string) => {
                const ownerHeaders = ownerHeadersFor(ownerId);
                const admitted = (await inReadSnapshot(tx => readCurrentAccountResourceRecipientsInTx(tx, [ownerId]))).get(ownerId);
                if (!admitted) throw new Error('Expected the signed binding before replacement');
                const recipient = { kind: 'other' as const, recipient: admitted.recipient };
                const artifactEnvelope = await sealAccountRecipientDataKey({ recipient, purpose: 'artifact', dataKey: artifactKey, randomBytes });
                const discussionEnvelope = await sealAccountRecipientDataKey({ recipient, purpose: 'discussion', dataKey: discussionKey, randomBytes });
                const header = { kind: 'design_preview.v1', title: 'Preview' };
                expect(await createArtifact({
                    artifactId, actorUserId: ownerId, kind: tryDeriveArtifactStoredKindV1(header),
                    header: await sealSessionDataKeyBundleV0(header, artifactKey),
                    body: await sealSessionDataKeyBundleV0({ body: 'Preview' }, artifactKey),
                    dataEncryptionKey: privacyKit.decodeBase64(artifactEnvelope.encryptedDataKey),
                    expectedOwnerContentPublicKeyFingerprint: artifactEnvelope.recipientContentPublicKeyFingerprint,
                })).toMatchObject({ ok: true });
                const legacyLookup = crypto.randomUUID();
                const reviewKeys = { sealedDiscussionKey: wrapGuest(discussionKey),
                    dataEncryptionKey: discussionEnvelope.encryptedDataKey,
                    expectedOwnerContentPublicKeyFingerprint: discussionEnvelope.recipientContentPublicKeyFingerprint,
                    titleContent: await sealed({ v: 1, title: 'Review' }) };
                const legacy = await app.inject({ method: 'POST', url: '/v1/public-shares', headers: ownerHeaders, payload: {
                    subject: { kind: 'artifact', id: artifactId }, lookupId: legacyLookup, keyDerivation: 'fragment_v1',
                    encryptedDataKey: wrapGuest(artifactKey),
                } });
                expect(legacy.statusCode, legacy.body).toBe(200);
                const legacyLink = StoredContentPublicShareCreateResponseV1Schema.parse(legacy.json()).publicShare;
                const unsealedUpdate = await app.inject({ method: 'PATCH', url: `/v1/public-shares/${legacyLink.id}`, headers: ownerHeaders,
                    payload: { artifactId, commentMode: 'open' } });
                expect(unsealedUpdate.json()).toEqual({ error: 'public_share_review_key_required' });
                expect(unsealedUpdate.statusCode).toBe(409);
                expect(legacyLink.commentMode).toBe('off');
                const activate = (expectedLookupId: string) => app.inject({ method: 'PATCH', url: `/v1/public-shares/${legacyLink.id}`,
                    headers: ownerHeaders, payload: { artifactId, commentMode: 'open', activation: { lookupId: expectedLookupId, keys: reviewKeys } } });
                const staleActivation = await activate(crypto.randomUUID());
                expect(staleActivation.statusCode, staleActivation.body).toBe(409);
                expect(staleActivation.json()).toEqual({ error: 'public_share_review_key_required' });
                const enabled = await activate(legacyLookup);
                expect(enabled.statusCode, enabled.body).toBe(200);
                expect(enabled.json()).toMatchObject({ publicShare: { id: legacyLink.id, commentMode: 'open', useCount: 0 } });
                const created = await app.inject({ method: 'POST', url: '/v1/public-shares', headers: ownerHeaders, payload: {
                    subject: { kind: 'artifact', id: artifactId }, lookupId, keyDerivation: 'fragment_v1', maxUses: 2,
                    encryptedDataKey: wrapGuest(artifactKey), commentMode: 'off', commentVisibility: 'everyone',
                    reviewKeys,
                } });
                expect(created.statusCode, created.body).toBe(200);
                const { publicShare, viewerOrigin } = StoredContentPublicShareCreateResponseV1Schema.parse(created.json());
                // Reopening Share carries only the selected publication, never the guest bearer.
                for (const commentMode of ['view_only', 'open'] as const) {
                    const updated = await app.inject({ method: 'PATCH', url: `/v1/public-shares/${publicShare.id}`,
                        headers: ownerHeaders, payload: { artifactId, commentMode } });
                    expect(updated.statusCode, updated.body).toBe(200);
                    expect(updated.json()).toMatchObject({ publicShare: { id: publicShare.id, commentMode } });
                }
                const a = guestHeadersFor(viewerOrigin, guestSecret);
                const b = guestHeadersFor(viewerOrigin, 'B'.repeat(43));
                expect((await app.inject({ method: 'GET', url: `${url}/content`, headers: b })).statusCode).toBe(200);
                const reviewOpen = await openReview(a);
                expect(reviewOpen).toMatchObject({ commentMode: 'open', commentVisibility: 'everyone' });
                const viewerKey = openPublicShareDataKeyV1({ encryptedDataKey: reviewOpen.sealedDiscussionKey!, secret: fragmentSecret });
                expect(viewerKey).toEqual(discussionKey);
                // The link opened its review Discussion already; without a message it isn't a list row, and never fails the list.
                const listIds = async (query: { publicReviewArtifactId?: string } = {}) => {
                    const listed = await listDiscussions({ actorAccountId: ownerId, state: 'active', ...query,
                        authentication: readSessionAccessAuthenticationFromRequest({ authAuthority: 'present_user' }) });
                    return listed.ok ? listed.value.discussions.map(row => row.id) : listed;
                };
                const { reviewDiscussionId } = await db.publicSessionShare.findUniqueOrThrow({ where: { id: publicShare.id } });
                expect(reviewDiscussionId).not.toBeNull();
                expect(await listIds()).toEqual([]);
                expect(await listIds({ publicReviewArtifactId: artifactId })).toEqual([]);
                const client = guestClient(viewerOrigin, reviewOpen);
                const posted = await client.post({ name: review.name, text: message.parts[0]!.text, pin: review.pin, email: emailText });
                expect(posted).toMatchObject({ ok: true, value: { opened: { text: message.parts[0]!.text } } });
                if (!posted.ok) throw new Error('Public reviewer could not post with email before replacement');
                expect(await listIds()).toEqual([reviewDiscussionId]);
                expect(await listIds({ publicReviewArtifactId: artifactId })).toEqual([reviewDiscussionId]);
                const id = posted.value.id;
                const row = await db.discussionMessage.findUniqueOrThrow({ where: { id } });
                const stored = PublicShareReviewEmailV1Schema.parse(row.publicReviewEmail);
                if (stored.t === 'plain') throw new Error('Expected an encrypted original guest email');
                expect(row).toMatchObject({ content: { t: 'encrypted' },
                    producerV1: { v: 1, kind: 'public_share_guest', shareId: publicShare.id } });
                expect(JSON.stringify(row)).not.toContain(emailText);
                expect(JSON.stringify(row)).not.toContain(message.parts[0]!.text);
                expect(JSON.stringify(row)).not.toContain(review.name);
                expect(JSON.stringify(row)).not.toContain(review.pin.frameId);
                return { publicShare, viewerOrigin, a, b, id, row, stored, viewerKey, reviewKeys,
                    originalProjection: reviewOpen.email, originalPublicKey: recipient.recipient.publicKey };
            };
            let published: Awaited<ReturnType<typeof publishAndPost>> | undefined;
            const seed = 223;
            const owner = await createRotatedE2eeAccount({ seed, beforeRotation: async ownerId => {
                published = await publishAndPost(ownerId);
            } });
            if (!published) throw new Error('Expected a publication created before replacement');
            const { publicShare, viewerOrigin, a, b, id, row, stored, viewerKey, reviewKeys, originalProjection, originalPublicKey } = published;
            const ownerId = owner.accountId;
            const ownerHeaders = ownerHeadersFor(ownerId);
            const reviewOpen = await openReview(a);
            expect(reviewOpen).toMatchObject({ commentMode: 'open', commentVisibility: 'everyone',
                email: { mode: 'encrypted-other', publicKey: privacyKit.encodeBase64(owner.currentRecipient.publicKey) } });
            expect(originalProjection).toEqual({ mode: 'encrypted-other', publicKey: privacyKit.encodeBase64(originalPublicKey) });
            expect(reviewOpen.email).not.toEqual(originalProjection);
            const localId = crypto.randomUUID();
            const send = (payload: unknown) => app.inject({ method: 'POST', url: `${url}/comments`, headers: a, payload });
            const wrongEnvelope = await send({ localId, content: { t: 'plain', v: message } });
            expect(wrongEnvelope.statusCode).toBe(400);
            expect(wrongEnvelope.json()).toEqual({ error: 'discussion_encryption_mode_mismatch' });
            const wrongEmail = await send({ localId, content: await sealed(message), email: { t: 'plain', v: emailText } });
            expect(wrongEmail.statusCode).toBe(400);
            expect(wrongEmail.json()).toEqual({ error: 'public_share_review_email_invalid' });
            expect((await send({ localId, name: review.name, content: await sealed(message) })).statusCode).toBe(400);
            const oldBox = privacyKit.encodeBase64(sealBoxBundle({ plaintext: new TextEncoder().encode(emailText),
                recipientPublicKey: owner.retiredContent.publicKey, randomBytes }));
            const obsoleteEmailEnvelope = await send({ localId, content: await sealed(message), email: { t: 'encrypted', c: oldBox } });
            expect(obsoleteEmailEnvelope.statusCode, obsoleteEmailEnvelope.body).toBe(400);
            expect(obsoleteEmailEnvelope.json()).toEqual({ error: 'public_share_review_email_invalid' });
            const currentAddress = 'current-owner@example.test';
            const current = await guestClient(viewerOrigin, reviewOpen).post({ name: 'Current visitor', text: 'Next review', email: currentAddress });
            expect(current).toMatchObject({ ok: true, value: { opened: { text: 'Next review' } } });
            if (!current.ok) throw new Error('Public reviewer could not post with email after replacement');
            const currentRow = await db.discussionMessage.findUniqueOrThrow({ where: { id: current.value.id } });
            const postedEmail = PublicShareReviewEmailV1Schema.parse(currentRow.publicReviewEmail);
            if (postedEmail.t !== 'encrypted-other') throw new Error('Expected the current guest email X-Wing box');
            expect(JSON.stringify(currentRow)).not.toContain(currentAddress);
            const guest = await app.inject({ method: 'GET', url: `${url}/comments`, headers: b });
            expect(guest.statusCode, guest.body).toBe(200);
            const guestComments = guest.json().comments as Array<{ id: string; mine: boolean; content: { c: string } }>;
            expect(guestComments).toEqual(expect.arrayContaining([expect.objectContaining({ id, mine: false }),
                expect.objectContaining({ id: current.value.id, mine: false })]));
            expect(guest.body).not.toContain(stored.c);
            expect(guest.body).not.toContain(postedEmail.c);
            expect(guest.body).not.toContain('sourceWorkRef');
            const opened = await openSessionDataKeyBundleV0(privacyKit.decodeBase64(guestComments.find(comment => comment.id === id)!.content.c), viewerKey!);
            expect(opened).toMatchObject({ status: 'authenticated', value: message });
            const unavailable = await send({ localId: crypto.randomUUID(), content: await sealed(message) });
            expect(unavailable.statusCode, unavailable.body).toBe(200);
            const unavailableEmailId = unavailable.json().comment.id;
            await db.discussionMessage.update({ where: { id: unavailableEmailId }, data: { publicReviewEmail: { t: 'encrypted', c: 'damaged contact' } } });
            const ownerPage = await app.inject({ method: 'GET',
                url: `/v1/public-shares/${publicShare.id}/review-comments?artifactId=${artifactId}`, headers: ownerHeaders });
            expect(ownerPage.statusCode, ownerPage.body).toBe(200);
            const { discussionId, comments } = PublicShareReviewOwnerCommentsV1Schema.parse(ownerPage.json());
            expect(comments.find(comment => comment.id === unavailableEmailId)).toMatchObject({ id: unavailableEmailId, content: { t: 'encrypted' } });
            expect(comments.find(comment => comment.id === unavailableEmailId)).not.toHaveProperty('email');
            expect(comments.find(comment => comment.id === current.value.id)?.email).toEqual(postedEmail);
            const retainedEmail = comments.find(comment => comment.id === id)?.email;
            expect(retainedEmail).toEqual(stored);
            if (retainedEmail?.t !== 'encrypted-other') throw new Error('Expected the predecessor X-Wing email');
            const currentEmail = comments.find(comment => comment.id === current.value.id)?.email;
            if (currentEmail?.t !== 'encrypted-other') throw new Error('Expected the current X-Wing email');
            const { openPublicShareReviewEmailsV1 } = await import('@happier-dev/protocol/sharing/storedContentPublicShareV1');
            const emails = [retainedEmail, currentEmail];
            await expect(openPublicShareReviewEmailsV1({ emails, contentRoots: [owner.rotatedRoot] }))
                .resolves.toEqual([null, currentAddress]);
            const outgoingRoot = deriveAccountContentRootV2(new Uint8Array(32).fill(seed));
            await expect(openPublicShareReviewEmailsV1({ emails, contentRoots: [owner.rotatedRoot, outgoingRoot] }))
                .resolves.toEqual([emailText, currentAddress]);
            const invalidRotation = await app.inject({ method: 'POST', url: '/v1/public-shares', headers: ownerHeaders, payload: {
                subject: { kind: 'artifact', id: artifactId }, lookupId: crypto.randomUUID(), keyDerivation: 'fragment_v1',
                encryptedDataKey: wrapGuest(artifactKey), commentMode: 'off',
                reviewKeys: { ...reviewKeys, expectedOwnerContentPublicKeyFingerprint: '0'.repeat(64) },
            } });
            expect(invalidRotation.statusCode, invalidRotation.body).toBe(400);
            expect(invalidRotation.json()).toEqual({ error: 'public_share_invalid_review_key' });
            const rotated = await app.inject({ method: 'POST', url: '/v1/public-shares', headers: ownerHeaders, payload: {
                subject: { kind: 'artifact', id: artifactId }, lookupId: crypto.randomUUID(), keyDerivation: 'fragment_v1',
                encryptedDataKey: wrapGuest(artifactKey), commentMode: 'off',
            } });
            expect(rotated.statusCode, rotated.body).toBe(200);
            expect(rotated.json()).toMatchObject({ publicShare: { commentMode: 'off' } });
            const rotatedId = rotated.json().publicShare.id;
            expect(await db.publicSessionShare.findUniqueOrThrow({ where: { id: rotatedId } })).toMatchObject({
                reviewDiscussionId: null, sealedDiscussionKey: null,
            });
            expect((await app.inject({ url: `${url}/comments`, headers: a })).statusCode).toBe(404);
            const historyUrl = `/v1/artifacts/${artifactId}/public-review-discussions`;
            const history = () => app.inject({ url: historyUrl, headers: ownerHeaders });
            expect((await history()).json().discussions).toContainEqual({ id: discussionId });
            expect((await app.inject({ method: 'DELETE', url: `/v1/public-shares/${rotatedId}`, headers: ownerHeaders })).statusCode).toBe(200);
            expect((await history()).json().discussions).toContainEqual({ id: discussionId });
            const retained = await readDiscussionMessages({ actorAccountId: ownerId, discussionId, messageId: id,
                authentication: readSessionAccessAuthenticationFromRequest({ authAuthority: 'present_user' }) });
            expect(retained).toMatchObject({ ok: true, value: { messages: [{ id, content: row.content }] } });
            expect(await db.discussionMessage.findUniqueOrThrow({ where: { id }, select: { publicReviewEmail: true } }))
                .toEqual({ publicReviewEmail: stored });
            await expect(deleteAccountForErasure({ accountId: ownerId })).resolves.toEqual({ status: 'deleted', unconfirmedExternalSteps: [] });
            expect(await db.discussion.findUnique({ where: { id: discussionId } })).toBeNull();
            expect(await db.discussionMessage.findUnique({ where: { id } })).toBeNull();
        });
    });

    it.each(['plain', 'e2ee'] as const)('keeps a pinned guest review on the same one-use %s link after updating the Design preview', async mode => {
        const key = new Uint8Array(32).fill(21);
        const { ownerId, ...envelope } = await prepareArtifactOwner(mode, key, 224);
        const secret = 'A'.repeat(43);
        const randomBytes = (size: number) => crypto.getRandomValues(new Uint8Array(size));
        const bytes = async (value: unknown) => mode === 'plain' ? privacyKit.decodeBase64(encodePlainArtifactStoredContent(value))
            : new Uint8Array(await sealSessionDataKeyBundleV0(value, key));
        const previewBody = (text: string) => new TextDecoder().decode(freezePublishedDesignArtifactV1('designTemplate', {
            header: { kind: 'design_work.v1' },
            body: JSON.stringify({
                v: 1, kind: 'design_work.v1', roots: ['frame'],
                nodes: { frame: { kind: 'frame', title: 'Review', children: [] } },
                viewports: [], themeModes: [], assets: [],
                designSystem: { serverId: 'private-home', artifactId: 'private-system', bodyVersion: 1 },
                frames: { frame: { frameId: 'frame', frameRevision: 1, styles: {}, stylesheet: '', layerTree: {
                    roots: ['headline'], nodes: {
                        headline: { kind: 'element', namespace: 'html', tag: 'h1', children: ['headline-text'], attributes: {}, styles: {} },
                        'headline-text': { kind: 'text', text },
                    },
                } } },
            }),
        }));
        async function create(kind: string) {
            const artifactId = crypto.randomUUID();
            const header = { kind, title: 'Design' };
            expect(await createArtifact({ artifactId, actorUserId: ownerId, kind: tryDeriveArtifactStoredKindV1(header),
                header: await bytes(header), body: await bytes({ body: previewBody('Original headline') }),
                ...envelope, dataEncryptionKey: privacyKit.decodeBase64(envelope.dataEncryptionKey),
            })).toMatchObject({ ok: true });
            return artifactId;
        }
        const discussionKey = mode === 'e2ee' ? randomBytes(32) : null;
        const reviewContent = async (value: unknown) => discussionKey
            ? { t: 'encrypted' as const, c: privacyKit.encodeBase64(await sealSessionDataKeyBundleV0(value, discussionKey)) }
            : { t: 'plain' as const, v: value };
        const reviewKeys = discussionKey ? await (async () => {
            const recipient = (await inReadSnapshot(tx => readCurrentAccountResourceRecipientsInTx(tx, [ownerId]))).get(ownerId)!.recipient;
            const discussionEnvelope = await sealAccountRecipientDataKey({ recipient: { kind: 'other', recipient },
                purpose: 'discussion', dataKey: discussionKey, randomBytes });
            return { dataEncryptionKey: discussionEnvelope.encryptedDataKey,
                expectedOwnerContentPublicKeyFingerprint: discussionEnvelope.recipientContentPublicKeyFingerprint,
                sealedDiscussionKey: sealPublicShareDataKeyV1({ dataKey: discussionKey, secret, randomBytes }),
                titleContent: await reviewContent({ v: 1, title: 'Review' }) };
        })() : undefined;
        const live = await create('design_work.v1');
        const preview = await create('design_preview.v1');
        const unindexedPreview = mode === 'plain' ? await create('design_preview.v1') : undefined;
        if (unindexedPreview) await db.artifact.update({ where: { id: unindexedPreview }, data: { kind: null } });
        await withAuthenticatedTestApp(app => { publicShareRoutes(app); artifactsRoutes(app); }, async app => {
            const encryptedDataKey = mode === 'e2ee' ? sealPublicShareDataKeyV1({ dataKey: key, secret, randomBytes }) : undefined;
            const ownerHeaders = { 'x-test-user-id': ownerId };
            const publish = (id: string, lookupId: string) => app.inject({ method: 'POST', url: '/v1/public-shares',
                headers: ownerHeaders, payload: { subject: { kind: 'artifact', id }, lookupId, keyDerivation: 'fragment_v1',
                    encryptedDataKey, maxUses: 1, commentMode: 'open', reviewKeys } });
            const lookupId = crypto.randomUUID();
            const share = await publish(preview, lookupId);
            expect(share.statusCode, share.body).toBe(200);
            const { publicShare, viewerOrigin } = StoredContentPublicShareCreateResponseV1Schema.parse(share.json());
            const settings = `/v1/public-shares/${publicShare.id}`;
            const location = { origin: viewerOrigin, pathname: `/s/${lookupId}`, hash: `#k=${secret}` };
            const fetch: typeof globalThis.fetch = async (url, init) => {
                expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
                expect(String(url)).not.toContain(secret);
                const request = new URL(String(url));
                const method = init?.method === 'POST' ? 'POST' : 'GET';
                const response = await app.inject({ method, url: request.pathname + request.search,
                    headers: { host: request.host, ...Object.fromEntries(new Headers(init?.headers)) },
                    ...(typeof init?.body === 'string' ? { payload: init.body } : {}) });
                if (request.pathname.endsWith('/content') && response.statusCode === 200) {
                    expect(response.json().encryptedDataKey).toBe(encryptedDataKey ?? null);
                }
                expect(response.body).not.toContain('sourceWorkRef');
                expect(response.body).not.toContain('ada@example.test');
                return new Response(response.body, { status: response.statusCode });
            };
            const guestSecret = () => 'B'.repeat(43);
            const open = async (headline: string) => {
                const opened = await loadPublicShareViewerContent({ location, fetch, guestSecret });
                if (opened.status !== 'ready' || !opened.review || opened.artifact?.body?.kind !== 'text') {
                    throw new Error(`Guest could not open the Design review (${opened.status})`);
                }
                expect(opened.artifact.header).toEqual({ kind: 'design_preview.v1', title: 'Design' });
                expect(opened.artifact.body.text).not.toContain('private-home');
                expect(compilePublishedDesignPreviewHtmlV1({ header: opened.artifact.header, body: opened.artifact.body.text })).toContain(`${headline}</h1>`);
                return createPublicShareReviewClient({ origin: location.origin, ...opened.review, review: opened.review.open,
                    encrypted: mode === 'e2ee', fetch, randomBytes });
            };
            const guest = await open('Original headline');
            const draft = { name: 'Ada', text: 'Please update this headline', email: 'ada@example.test',
                pin: { frameId: 'frame', nodeId: 'headline', x: 0.25, y: 0.5 } };
            const posted = await guest.post(draft);
            if (!posted.ok) throw new Error(`Could not post a review (${posted.failure})`);
            const commentId = posted.value.id;
            expect(posted.value).toMatchObject({ mine: true, opened: { name: draft.name, text: draft.text, pin: draft.pin } });
            expect(await loadPublicShareViewerContent({ location, fetch, guestSecret: () => 'C'.repeat(43) })).toEqual({ status: 'unavailable' });
            // The owner's own review Discussion names its live link, so an answer can go to the guest; a closed one says so.
            const reviewLink = async () => {
                const listed = await listDiscussions({ actorAccountId: ownerId, state: 'active', publicReviewArtifactId: preview,
                    authentication: readSessionAccessAuthenticationFromRequest({ authAuthority: 'present_user' }) });
                return listed.ok ? listed.value.discussions.map(row => row.publicReviewLinkV1) : listed;
            };
            expect(await reviewLink()).toEqual([{ artifactId: preview, shareId: publicShare.id, everyoneSeesComments: false }]);
            // The first guest comment opens a Plain link's Discussion under its Document's title.
            if (mode === 'plain') expect(await db.discussion.findFirst({ where: { publicReviewArtifactId: preview } }))
                .toMatchObject({ titleContent: { t: 'plain', v: { title: 'Design' } } });
            const reply = await app.inject({ method: 'POST', url: `${settings}/review-comments`, headers: ownerHeaders, payload: {
                artifactId: preview, comment: { localId: crypto.randomUUID(), replyTo: commentId, content: await reviewContent({
                    v: 1, parts: [{ t: 'text', text: 'Updated the headline' }], publicReview: { name: 'Owner' },
                }) },
            } });
            expect(reply.statusCode, reply.body).toBe(200);
            expect(await updateArtifact({ artifactId: preview, actorUserId: ownerId,
                body: { bytes: await bytes({ body: previewBody('Updated headline') }), expectedVersion: 1 },
            })).toMatchObject({ ok: true, didWrite: true, body: { version: 2 } });
            const denied = await publish(live, crypto.randomUUID());
            expect(denied.json()).toMatchObject({ error: 'artifact_kind_not_shareable' });
            if (unindexedPreview) {
                const deniedUnindexed = await publish(unindexedPreview, crypto.randomUUID());
                expect(deniedUnindexed.json()).toMatchObject({ error: 'artifact_kind_not_shareable' });
            }
            const updated = await open('Updated headline');
            expect(await updated.list()).toMatchObject({ ok: true, value: { comments: [
                { replyTo: commentId, mine: false, opened: { text: 'Updated the headline' } },
                { id: commentId, mine: true, opened: { text: draft.text, pin: draft.pin } },
            ] } });
            expect(await db.publicSessionShare.count({ where: { artifactId: preview } })).toBe(1);
            expect(await db.publicSessionShare.findUnique({ where: { id: publicShare.id } })).toMatchObject({ useCount: 1 });
            expect((await app.inject({ method: 'PATCH', url: settings, headers: ownerHeaders,
                payload: { artifactId: preview, commentMode: 'off' } })).statusCode).toBe(200);
            expect(await updated.post(draft)).toMatchObject({ ok: false, failure: 'comments_disabled' });
            expect(await reviewLink()).toEqual([null]);
            expect((await app.inject({ method: 'DELETE', url: settings, headers: ownerHeaders })).statusCode).toBe(200);
            expect(await updated.list()).toEqual({ ok: false, failure: 'unavailable' });
        });
    });

    describe('main-origin delivery with live Home configuration', () => {
        let previousDomain: string | undefined;
        let previousOptIn: string | undefined;
        beforeEach(async () => {
            previousDomain = process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
            previousOptIn = process.env.HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH;
            delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
            delete process.env.HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH;
            await db.homeSettings.upsert({ where: { id: 'home' }, create: { id: 'home', values: {} }, update: { values: {} } });
        });
        afterEach(async () => {
            await db.homeSettings.delete({ where: { id: 'home' } });
            if (previousDomain === undefined) delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
            else process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN = previousDomain;
            if (previousOptIn === undefined) delete process.env.HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH;
            else process.env.HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH = previousOptIn;
        });

        it('refuses same-site Artifact publication and prefers a separate origin when opted in', async () => {
            const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
            const artifact = await db.artifact.create({ data: { id: crypto.randomUUID(), accountId: owner.id, headerVersion: 1, bodyVersion: 1,
                header: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ kind: 'html', title: 'Public HTML' })),
                body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: '<h1>Text</h1>' })), dataEncryptionKey: privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER) } });
            await withAuthenticatedTestApp(app => { publicShareRoutes(app); artifactsRoutes(app); }, async app => {
                const ownerHeaders = { 'x-test-user-id': owner.id };
                const lookupId = crypto.randomUUID();
                const request = { method: 'POST' as const, url: '/v1/public-shares', headers: ownerHeaders,
                    payload: { subject: { kind: 'artifact', id: artifact.id }, lookupId, keyDerivation: 'fragment_v1' } };
                process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN = 'preview.example.test';
                const blocked = await app.inject(request);
                expect(blocked.statusCode, blocked.body).toBe(503);
                expect(blocked.json()).toEqual({ error: 'public_share_isolation_unavailable', missingPrerequisites: ['viewer_origin'] });
                expect(await db.publicSessionShare.count({ where: { artifactId: artifact.id } })).toBe(0);

                delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
                await db.homeSettings.update({ where: { id: 'home' }, data: { values: { HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH: true } } });
                expect((await app.inject({ method: 'GET', url: `/v1/artifacts/${artifact.id}/html-preview`, headers: ownerHeaders })).statusCode).toBe(404);
                expect((await app.inject({ method: 'GET', url: `/a/${artifact.id}`, headers: { host: 'home.example.test' } })).statusCode).toBe(404);
                process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN = 'preview.example.org';
                const created = await app.inject(request);
                expect(created.statusCode, created.body).toBe(200);
                const host = new URL(created.json().viewerOrigin).host;
                expect(host).not.toBe('home.example.test');
                for (const url of [`/s/${lookupId}`, `/s/${lookupId}/viewer.js`]) {
                    expect((await app.inject({ method: 'GET', url, headers: { host } })).statusCode).toBe(200);
                    expect((await app.inject({ method: 'GET', url, headers: { host, cookie: 'account=secret' } })).statusCode).toBe(404);
                    if (url === `/s/${lookupId}`) expect((await app.inject({ method: 'GET', url, headers: { host: 'home.example.test' } })).statusCode).toBe(404);
                }
                expect((await app.inject({ method: 'GET', url: `/s/${lookupId}`, headers: { host } })).body).toContain('data-public-share-delivery="isolated-origin"');
            });
        });

        it('honors deployment opt-out and refuses a non-HTTPS public endpoint', async () => {
            const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
            const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: 'plain', metadata: '{"v":1}', metadataLayoutVersion: 1,
                ownerMetadata: JSON.stringify(createPlainSessionOwnerMetadataEnvelopeV1({ v: 1, workspace: {} })) } });
            await db.homeSettings.update({ where: { id: 'home' }, data: { values: { HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH: true } } });
            const previousUrl = process.env.HAPPIER_PUBLIC_SERVER_URL;
            try {
                await withAuthenticatedTestApp(publicShareRoutes, async app => {
                    const request = { method: 'POST' as const, url: `/v1/sessions/${session.id}/public-share`, headers: { 'x-test-user-id': owner.id }, payload: { lookupId: crypto.randomUUID(), keyDerivation: 'fragment_v1' } };
                    process.env.HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH = 'false';
                    expect((await app.inject(request)).statusCode).toBe(503);
                    delete process.env.HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH;
                    process.env.HAPPIER_PUBLIC_SERVER_URL = 'http://home.example.test';
                    expect((await app.inject(request)).statusCode).toBe(503);
                    expect(await db.publicSessionShare.count({ where: { sessionId: session.id } })).toBe(0);
                });
            } finally {
                if (previousUrl === undefined) delete process.env.HAPPIER_PUBLIC_SERVER_URL;
                else process.env.HAPPIER_PUBLIC_SERVER_URL = previousUrl;
            }
        });

        it('retains the request snapshot when Home opt-in changes after admission', async () => {
            const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
            const artifact = await db.artifact.create({ data: { id: crypto.randomUUID(), accountId: owner.id, headerVersion: 1, bodyVersion: 1,
                header: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ title: 'Snapshot' })),
                body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: 'Text' })), dataEncryptionKey: privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER) } });
            let changed = false;
            await withAuthenticatedTestApp(app => {
                app.addHook('preHandler', async (request: object) => {
                    if (changed) return;
                    await readRequestHomeEnv(request);
                    await db.homeSettings.update({ where: { id: 'home' }, data: { values: { HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH: true } } });
                    changed = true;
                });
                publicShareRoutes(app);
            }, async app => {
                const request = { method: 'POST' as const, url: '/v1/public-shares', headers: { 'x-test-user-id': owner.id },
                    payload: { subject: { kind: 'artifact', id: artifact.id }, lookupId: crypto.randomUUID(), keyDerivation: 'fragment_v1' } };
                const capturedOff = await app.inject(request);
                expect(capturedOff.statusCode, capturedOff.body).toBe(503);
                expect(await db.publicSessionShare.count({ where: { artifactId: artifact.id } })).toBe(0);
                const nextRequest = await app.inject(request);
                expect(nextRequest.statusCode, nextRequest.body).toBe(200);
                expect(nextRequest.json().viewerOrigin).toBe('https://home.example.test');
            });
        });

        it('requires a limiter this Home has and preserves its buckets across fresh settings snapshots', async () => {
            const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
            const artifact = await db.artifact.create({ data: { id: crypto.randomUUID(), accountId: owner.id, headerVersion: 1, bodyVersion: 1,
                header: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ title: 'Limited' })),
                body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: 'Text' })), dataEncryptionKey: privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER) } });
            await db.homeSettings.update({ where: { id: 'home' }, data: { values: { HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH: true } } });
            const previousChecker = process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_CHECKER;
            const previousTestChecker = process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__ALLOW_TEST_RATE_LIMIT_CHECKER;
            const previousMaxRequests = process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_MAX_REQUESTS;
            const previousWindow = process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_WINDOW_MS;
            const previousUrl = process.env.HAPPIER_PUBLIC_SERVER_URL;
            process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_CHECKER = 'unknown';
            delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__ALLOW_TEST_RATE_LIMIT_CHECKER;
            const lookupId = crypto.randomUUID();
            try {
                await withAuthenticatedTestApp(publicShareRoutes, async app => {
                    const request = { method: 'POST' as const, url: '/v1/public-shares', headers: { 'x-test-user-id': owner.id },
                        payload: { subject: { kind: 'artifact', id: artifact.id }, lookupId, keyDerivation: 'fragment_v1' } };
                    const blocked = await app.inject(request);
                    expect(blocked.statusCode, blocked.body).toBe(503);
                    expect(blocked.json()).toEqual({ error: 'public_share_isolation_unavailable', missingPrerequisites: ['public_rate_limiter'] });
                    process.env.HAPPIER_PUBLIC_SERVER_URL = 'http://home.example.test';
                    const bothMissing = await app.inject(request);
                    expect(bothMissing.statusCode, bothMissing.body).toBe(503);
                    expect(bothMissing.json()).toEqual({ error: 'public_share_isolation_unavailable', missingPrerequisites: ['viewer_origin', 'public_rate_limiter'] });
                    if (previousUrl === undefined) delete process.env.HAPPIER_PUBLIC_SERVER_URL;
                    else process.env.HAPPIER_PUBLIC_SERVER_URL = previousUrl;
                    expect(await db.publicSessionShare.count({ where: { artifactId: artifact.id } })).toBe(0);
                    // Limiter configuration is restart-applied; only the public-share opt-in is live.
                    process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_CHECKER = 'fixed_window';
                    process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_MAX_REQUESTS = '1';
                    process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_WINDOW_MS = '60000';
                    const created = await app.inject(request);
                    expect(created.statusCode, created.body).toBe(200);
                    const headers = { host: 'home.example.test' };
                    const first = await app.inject({ method: 'GET', url: `/s/${lookupId}`, headers });
                    expect(first.statusCode, first.body).toBe(200);
                    expect((await app.inject({ method: 'GET', url: `/s/${lookupId}`, headers })).statusCode).toBe(200);
                    const content = await app.inject({ method: 'GET', url: `/v1/public-shares/${lookupId}/content`, headers });
                    expect(content.statusCode).toBe(200);
                    expect((await app.inject({ method: 'GET', url: `/v1/public-shares/${lookupId}/content`, headers })).statusCode).toBe(429);
                    expect((await db.publicSessionShare.findUniqueOrThrow({ where: { artifactId: artifact.id } })).useCount).toBe(1);
                });
            } finally {
                if (previousUrl === undefined) delete process.env.HAPPIER_PUBLIC_SERVER_URL;
                else process.env.HAPPIER_PUBLIC_SERVER_URL = previousUrl;
                if (previousChecker === undefined) delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_CHECKER;
                else process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_CHECKER = previousChecker;
                if (previousTestChecker === undefined) delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__ALLOW_TEST_RATE_LIMIT_CHECKER;
                else process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__ALLOW_TEST_RATE_LIMIT_CHECKER = previousTestChecker;
                if (previousMaxRequests === undefined) delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_MAX_REQUESTS;
                else process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_MAX_REQUESTS = previousMaxRequests;
                if (previousWindow === undefined) delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_WINDOW_MS;
                else process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_WINDOW_MS = previousWindow;
            }
        });

        it.each([
            ['plain', 'session'], ['e2ee', 'session'], ['plain', 'stored-content'], ['e2ee', 'stored-content'],
            ['plain', 'artifact'], ['e2ee', 'artifact'],
        ] as const)('publishes %s %s content only after opt-in and restores the same link after off/on', async (mode, route) => {
            const owner = await db.account.create({ data: { ...(mode === 'e2ee' ? createSignedAccountContentBinding() : {}), encryptionMode: mode } });
            const key = new Uint8Array(32).fill(17);
            const secret = 'A'.repeat(43);
            const subject = route === 'artifact'
                ? await db.artifact.create({ data: { id: crypto.randomUUID(), accountId: owner.id, headerVersion: 1, bodyVersion: 1,
                    header: mode === 'plain' ? privacyKit.decodeBase64(encodePlainArtifactStoredContent({ title: 'Public' })) : new Uint8Array(await sealSessionDataKeyBundleV0({ title: 'Public' }, key)),
                    body: mode === 'plain' ? privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: 'Public text' })) : new Uint8Array(await sealSessionDataKeyBundleV0({ body: 'Public text' }, key)),
                    dataEncryptionKey: mode === 'plain' ? privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER) : new Uint8Array([31]) } })
                : await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: mode, metadataLayoutVersion: 1,
                    metadata: mode === 'plain' ? '{"v":1}' : privacyKit.encodeBase64(await sealSessionDataKeyBundleV0({ v: 1 }, key)),
                    ownerMetadata: mode === 'plain' ? JSON.stringify(createPlainSessionOwnerMetadataEnvelopeV1({ v: 1, workspace: {} }))
                        : JSON.stringify({ t: 'encrypted', c: 'oRoBAgMEBQYHCAkKCwwNDg8QERITFBUWFxh8aC0+8+YDECLScN6uQTItPyWVR7XbQA==' }) } });
            const lookupId = crypto.randomUUID();
            const payload = { lookupId, keyDerivation: 'fragment_v1', isConsentRequired: true, maxUses: 2,
                ...(mode === 'e2ee' ? { encryptedDataKey: sealPublicShareDataKeyV1({ dataKey: key, secret, randomBytes: length => new Uint8Array(length).fill(4) }) } : {}),
                ...(route === 'session' ? {} : { subject: { kind: route === 'artifact' ? 'artifact' : 'session', id: subject.id } }) };
            const url = route === 'session' ? `/v1/sessions/${subject.id}/public-share` : '/v1/public-shares';
            const subjectWhere = route === 'artifact' ? { artifactId: subject.id } : { sessionId: subject.id };
            await withAuthenticatedTestApp(publicShareRoutes, async app => {
                const ownerHeaders = { 'x-test-user-id': owner.id };
                const blocked = await app.inject({ method: 'POST', url, headers: ownerHeaders, payload });
                expect(blocked.statusCode, blocked.body).toBe(503);
                expect(blocked.json()).toEqual({ error: 'public_share_isolation_unavailable', missingPrerequisites: ['viewer_origin'] });
                expect(await db.publicSessionShare.count({ where: subjectWhere })).toBe(0);
                await db.homeSettings.update({ where: { id: 'home' }, data: { values: { HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH: true } } });
                const created = await app.inject({ method: 'POST', url, headers: ownerHeaders, payload });
                expect(created.statusCode, created.body).toBe(200);
                if (route !== 'session') StoredContentPublicShareCreateResponseV1Schema.parse(created.json());
                expect(created.json().viewerOrigin).toBe('https://home.example.test');
                const shareId = created.json().publicShare.id;
                const headers = { host: 'home.example.test' };
                const contentUrl = `/v1/public-shares/${lookupId}/content`;
                for (const viewerUrl of [`/s/${lookupId}`, `/s/${lookupId}/viewer.js`]) {
                    const navigation = await app.inject({ method: 'GET', url: viewerUrl, headers: { ...headers, cookie: 'account=secret' } });
                    expect(navigation.statusCode, navigation.body).toBe(200);
                    expect(navigation.headers['set-cookie']).toBeUndefined();
                    expect((await app.inject({ method: 'GET', url: viewerUrl, headers: { ...headers, authorization: 'Bearer secret' } })).statusCode).toBe(404);
                    expect((await app.inject({ method: 'GET', url: viewerUrl, headers: { host: 'attacker.example.test' } })).statusCode).toBe(404);
                }
                expect((await app.inject({ method: 'GET', url: `/s/${lookupId}`, headers })).body).toContain('data-public-share-delivery="main-origin"');
                for (const credentials of [{ cookie: 'account=secret' }, { authorization: 'Bearer secret' }]) {
                    expect((await app.inject({ method: 'GET', url: contentUrl, headers: { ...headers, ...credentials } })).statusCode).toBe(403);
                }
                expect((await app.inject({ method: 'GET', url: contentUrl, headers: { host: 'attacker.example.test' } })).statusCode).toBe(404);
                expect((await app.inject({ method: 'GET', url: contentUrl, headers })).json()).toMatchObject({ requiresConsent: true });
                const read = await app.inject({ method: 'GET', url: contentUrl + '?consent=true', headers });
                expect(read.statusCode, read.body).toBe(200);
                expect(read.json()).toMatchObject({ encryptionMode: mode, content: { kind: route === 'artifact' ? 'artifact' : 'session' } });
                await db.homeSettings.update({ where: { id: 'home' }, data: { values: { HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH: false } } });
                expect((await app.inject({ method: 'GET', url: `/s/${lookupId}`, headers })).statusCode).toBe(404);
                expect((await app.inject({ method: 'GET', url: contentUrl + '?consent=true', headers })).statusCode).toBe(404);
                expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: shareId } })).useCount).toBe(1);
                await db.homeSettings.update({ where: { id: 'home' }, data: { values: { HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH: true } } });
                expect((await app.inject({ method: 'GET', url: contentUrl + '?consent=true', headers })).statusCode).toBe(200);
                expect((await app.inject({ method: 'GET', url: contentUrl + '?consent=true', headers })).statusCode).toBe(404);
                expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: shareId } })).useCount).toBe(2);
                const deletionUrl = route === 'session' ? url : `/v1/public-shares/${shareId}`;
                expect((await app.inject({ method: 'DELETE', url: deletionUrl, headers: ownerHeaders })).statusCode).toBe(200);
                expect((await app.inject({ method: 'GET', url: contentUrl + '?consent=true', headers })).statusCode).toBe(404);
                expect((await app.inject({ method: 'GET', url: `/s/${lookupId}/viewer.js`, headers: { ...headers, cookie: 'account=secret' } })).statusCode).toBe(200);
            });
        });
    });

    it.each(['plain', 'e2ee'] as const)('opens a published %s transcript with current display metadata after consent', async mode => {
        const owner = await db.account.create({ data: { ...(mode === 'e2ee' ? createSignedAccountContentBinding() : {}), encryptionMode: mode } });
        const key = new Uint8Array(32).fill(17);
        const secret = 'A'.repeat(43);
        const seal = async (value: unknown) => privacyKit.encodeBase64(await sealSessionDataKeyBundleV0(value, key));
        const sharedMetadata = { v: 1 as const, summary: { text: 'Shared transcript', updatedAt: 0 } };
        const display = await sealSessionSharedDisplayEnvelopeV1({ sessionMode: mode,
            display: projectSessionDisplayV1({ sharedMetadata }).shared, encryptPayload: seal });
        if (!display.ok) throw new Error('Canonical shared display producer failed');
        const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: mode,
            metadata: mode === 'plain' ? JSON.stringify(sharedMetadata) : await seal(sharedMetadata), metadataLayoutVersion: 1,
            ownerMetadata: mode === 'plain' ? JSON.stringify(createPlainSessionOwnerMetadataEnvelopeV1({ v: 1, workspace: {} }))
                : JSON.stringify({ t: 'encrypted', c: 'oRoBAgMEBQYHCAkKCwwNDg8QERITFBUWFxh8aC0+8+YDECLScN6uQTItPyWVR7XbQA==' }),
            displayProjectionV1: JSON.stringify({ v: 1, metadataLayoutVersion: 1, sourceMetadataVersion: 0, shared: display.envelope }),
        } });
        // Stored output envelopes follow the runtime transcript projector; permission facts
        // remain on the result, and unknown presentation records use the normalizer's policy.
        const records = [
            { role: 'user', content: { type: 'text', text: 'Inspect the working folder' } },
            { role: 'agent', content: { type: 'output', data: { type: 'assistant', uuid: 'call',
                message: { role: 'assistant', content: [{ type: 'tool_use', id: 'exec', name: 'Bash', input: { command: 'pwd' } }] } } } },
            { role: 'agent', content: { type: 'output', data: { type: 'user', uuid: 'result',
                message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'exec', content: 'Permission denied',
                    is_error: false, permissions: { date: 2, result: 'denied' } }] } } } },
            { role: 'agent', content: { type: 'codex', data: { type: 'tool-call', callId: 'codex-exec', name: 'Bash', input: { command: 'pwd' } } } },
            { role: 'agent', content: { type: 'codex', data: { type: 'tool-result', callId: 'codex-exec',
                output: { type: 'commandExecution', status: 'declined', exitCode: null } } } },
            { role: 'agent', content: { type: 'output', data: { type: 'assistant', uuid: 'issue',
                message: { role: 'assistant', content: [{ type: 'text', text: 'The command was declined.' }] } } },
                meta: { source: 'runtime', runtimeIssueCode: 'agent_failed', runtimeIssueSource: 'agent_session_error', runtimeIssueV1: {
                    v: 1, scope: 'primary_session', status: 'failed', code: 'agent_failed', source: 'agent_session_error', occurredAt: 2,
                    failureCause: { phase: 'turn', failureReason: 'permission_denied' },
                } } },
            { role: 'agent', content: { type: 'future-presentation-record', data: {} } },
        ];
        for (const [index, raw] of records.entries()) await db.sessionMessage.create({ data: {
            sessionId: session.id, seq: index + 1,
            content: mode === 'plain' ? { t: 'plain', v: raw } : { t: 'encrypted', c: await seal(raw) },
        } });
        const lookupId = crypto.randomUUID();
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const created = await app.inject({ method: 'POST', url: '/v1/public-shares', headers: { 'x-test-user-id': owner.id }, payload: {
                subject: { kind: 'session', id: session.id }, lookupId, keyDerivation: 'fragment_v1', isConsentRequired: true,
                ...(mode === 'e2ee' ? { encryptedDataKey: sealPublicShareDataKeyV1({ dataKey: key, secret, randomBytes: length => new Uint8Array(length).fill(4) }) } : {}),
            } });
            expect(created.statusCode).toBe(200);
            const origin = created.json().viewerOrigin;
            const location = { origin, pathname: `/s/${lookupId}`, hash: `#k=${secret}` };
            let requests = 0;
            const fetch: typeof globalThis.fetch = async input => {
                requests += 1;
                const response = await app.inject({ method: 'GET', url: new URL(String(input)).pathname + new URL(String(input)).search,
                    headers: { host: new URL(origin).host } });
                return new Response(response.body, { status: response.statusCode });
            };
            expect(await loadPublicShareViewerContent({ location, fetch })).toEqual({ status: 'consent_required' });
            const opened = await loadPublicShareViewerContent({ location, fetch, consent: true });
            expect(opened.status).toBe('ready');
            if (opened.status !== 'ready') return;
            expect(opened.messages).toHaveLength(records.length);
            expect(opened.text).toContain('Run pwd');
            expect(opened.text).toContain('Inspect the working folder');
            const transcript = readPublishedSessionTranscript(opened.messages ?? []).messages;
            const tools = transcript.flatMap(message => message.kind === 'tool-call'
                ? [resolveToolRowPresentation(normalizeToolCallForRendering(message.tool))] : []);
            expect(tools).toMatchObject([{ title: 'Run pwd', statusKind: 'permission_blocked' }, { title: 'Run pwd', statusKind: 'permission_blocked' }]);
            expect(transcript.find(message => message.kind === 'agent-text' && message.text === 'The command was declined.')?.meta?.runtimeIssueV1)
                .toMatchObject({ failureCause: { phase: 'turn', failureReason: 'permission_denied' } });
            expect(requests).toBe(2); // One page per attempt, with no per-tool or display read.
            if (mode === 'e2ee') {
                await db.sessionMessage.updateMany({ where: { sessionId: session.id, seq: 1 },
                    data: { content: { t: 'encrypted', c: privacyKit.encodeBase64(new Uint8Array([1])) } } });
                expect(await loadPublicShareViewerContent({ location, fetch, consent: true })).toEqual({ status: 'invalid_content' });
                expect(requests).toBe(3); // Corruption settles without retrying or fetching other resources.
            }
        });
    });

    it('rejects token-only Session publication at both the route and canonical owner without isolation', async () => {
        const owner = await db.account.create({ data: { ...createSignedAccountContentBinding(), encryptionMode: 'e2ee' } });
        const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: 'plain', metadata: '{"v":1}', metadataLayoutVersion: 1,
            ownerMetadata: JSON.stringify({ t: 'encrypted', c: 'oRoBAgMEBQYHCAkKCwwNDg8QERITFBUWFxh8aC0+8+YDECLScN6uQTItPyWVR7XbQA==' }) } });
        const previous = process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
        delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
        try {
            await withAuthenticatedTestApp(publicShareRoutes, async app => {
                const response = await app.inject({ method: 'POST', url: `/v1/sessions/${session.id}/public-share`,
                    headers: { 'x-test-user-id': owner.id, ...buildAccountStoredContentCompatibilityHttpHeadersV1(CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION) },
                    payload: { token: 'new-legacy-publication' } });
                expect(response.statusCode, response.body).toBe(400);
            });
            const legacyInput = { userId: owner.id, sessionId: session.id,
                authentication: readSessionAccessAuthenticationFromRequest({ authAuthority: 'present_user' }),
                supportsCurrentProtocol: true, token: 'new-legacy-publication' };
            expect(await writeSessionPublicShare(legacyInput)).toEqual({ type: 'error', error: 'lookupId required' });
            expect(await db.publicSessionShare.count({ where: { sessionId: session.id } })).toBe(0);
        } finally {
            if (previous === undefined) delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
            else process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN = previous;
        }
    });

    it.each(['session', 'stored-content'] as const)('publishes a fragment Session link through the %s route without old-component negotiation and requires isolation', async route => {
        const owner = await db.account.create({ data: { ...createSignedAccountContentBinding(), encryptionMode: 'e2ee' } });
        const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: 'plain', metadata: '{"v":1}', metadataLayoutVersion: 1,
            ownerMetadata: JSON.stringify({ t: 'encrypted', c: 'oRoBAgMEBQYHCAkKCwwNDg8QERITFBUWFxh8aC0+8+YDECLScN6uQTItPyWVR7XbQA==' }) } });
        const lookupId = crypto.randomUUID();
        const payload = { lookupId, keyDerivation: 'fragment_v1', ...(route === 'stored-content' ? { subject: { kind: 'session', id: session.id } } : {}) };
        const url = route === 'session' ? `/v1/sessions/${session.id}/public-share` : '/v1/public-shares';
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const previous = process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
            delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
            try {
                const blocked = await app.inject({ method: 'POST', url, headers: { 'x-test-user-id': owner.id }, payload });
                expect(blocked.statusCode, blocked.body).toBe(503);
                expect(blocked.json()).toEqual({ error: 'public_share_isolation_unavailable', missingPrerequisites: ['viewer_origin'] });
                expect(await db.publicSessionShare.count({ where: { sessionId: session.id } })).toBe(0);
            } finally {
                if (previous === undefined) delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
                else process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN = previous;
            }
            const created = await app.inject({ method: 'POST', url, headers: { 'x-test-user-id': owner.id }, payload });
            expect(created.statusCode, created.body).toBe(200);
            const stored = await db.publicSessionShare.findUniqueOrThrow({ where: { sessionId: session.id } });
            expect(stored.keyDerivation).toBe('fragment_v1');
            expect(Buffer.from(stored.tokenHash)).toEqual(createHash('sha256').update(lookupId).digest());
            expect(created.json().viewerOrigin).toBe(resolveStoredContentPublicShareOrigin(stored.id));
        });
    });

    it.each(['session', 'stored-content'] as const)('persists the network-off choice through the %s Session publication owner and anonymous read', async route => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: 'plain', metadata: '{"v":1}', metadataLayoutVersion: 1,
            ownerMetadata: JSON.stringify(createPlainSessionOwnerMetadataEnvelopeV1({ v: 1, workspace: {} })) } });
        const lookupId = crypto.randomUUID();
        const url = route === 'session' ? `/v1/sessions/${session.id}/public-share` : '/v1/public-shares';
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const created = await app.inject({ method: 'POST', url, headers: { 'x-test-user-id': owner.id }, payload: {
                lookupId, keyDerivation: 'fragment_v1', networkOff: true,
                ...(route === 'stored-content' ? { subject: { kind: 'session', id: session.id } } : {}),
            } });
            expect(created.statusCode, created.body).toBe(200);
            expect(created.json().publicShare.networkOff).toBe(true);
            const read = await app.inject({ method: 'GET', url: `/v1/public-shares/${lookupId}/content`,
                headers: { host: new URL(created.json().viewerOrigin).host } });
            expect(read.statusCode, read.body).toBe(200);
            expect(read.json().networkOff).toBe(true);
            // Share-level policy does not mutate the Session's own content.
            expect((await db.session.findUniqueOrThrow({ where: { id: session.id } })).metadata).toBe('{"v":1}');
        });
    });

    it.each([
        ['plain', 'isolated'], ['e2ee', 'isolated'], ['plain', 'main'], ['e2ee', 'main'],
    ] as const)('restricts lazy %s visuals on the %s origin to admitted message associations and the live share cutoff', async (mode, delivery) => {
        const owner = await db.account.create({ data: { ...(mode === 'e2ee' ? createSignedAccountContentBinding() : {}), encryptionMode: mode } });
        const key = new Uint8Array(32).fill(17);
        const secret = 'A'.repeat(43);
        const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: mode,
            metadata: mode === 'plain' ? '{"v":1}' : privacyKit.encodeBase64(await sealSessionDataKeyBundleV0({ v: 1 }, key)), metadataLayoutVersion: 1,
            ownerMetadata: mode === 'plain' ? JSON.stringify(createPlainSessionOwnerMetadataEnvelopeV1({ v: 1, workspace: {} }))
                : JSON.stringify({ t: 'encrypted', c: 'oRoBAgMEBQYHCAkKCwwNDg8QERITFBUWFxh8aC0+8+YDECLScN6uQTItPyWVR7XbQA==' }),
            seq: 3, currentStorageState: 'snapshot_complete', materializationPublicationId: crypto.randomUUID(), materializedThroughSourceAt: 1n, publishedThroughServerSeq: 1,
        } });
        const envelope = async (value: Record<string, unknown>) => mode === 'plain' ? { t: 'plain' as const, v: value } : { t: 'encrypted' as const, c: privacyKit.encodeBase64(await sealSessionDataKeyBundleV0(value, key)) };
        const address = { ownerKind: 'host' as const, pluginId: null, namespace: 'surface', localId: 'visual' };
        const recordId = crypto.randomUUID();
        const item = { v: 1, destination: 'transcript', title: 'Published visual', frame: 'card', height: { mode: 'auto', fallback: 'regular' },
            source: { kind: 'declarative', document: { version: 1, root: { kind: 'text', text: 'Published bytes' } } } };
        const recordData = { accountId: owner.id, sessionId: session.id, ...address, ...deriveSessionSystemRecordAddressKeys(address),
            kind: 'item.v1', version: 1, content: await envelope(item) };
        await db.sessionSystemRecord.create({ data: { id: recordId, ...recordData } });
        const reference = { v: 1 as const, itemId: 'visual', itemRevision: encodeSessionSystemRecordRevision({ id: recordId, version: 1 }), sourceAddress: { serverId: 'home', sessionId: session.id } };
        const admitted = await db.sessionMessage.create({ data: { sessionId: session.id, seq: 1, content: await envelope({ text: 'Published' }), surfaceItemReference: reference } });
        const unpublished = await db.sessionMessage.create({ data: { sessionId: session.id, seq: 2, content: await envelope({ text: 'Not published' }), surfaceItemReference: reference } });
        const sidechain = await db.sessionMessage.create({ data: { sessionId: session.id, seq: 3, sidechainId: 'private', content: await envelope({ text: 'Private branch' }), surfaceItemReference: reference } });
        const lookupId = crypto.randomUUID();
        const previousDomain = process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
        const previousOptIn = process.env.HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH;
        if (delivery === 'main') {
            delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
            process.env.HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH = 'true';
        }
        try { await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const created = await app.inject({ method: 'POST', url: '/v1/public-shares', headers: { 'x-test-user-id': owner.id }, payload: {
                subject: { kind: 'session', id: session.id }, lookupId, keyDerivation: 'fragment_v1', networkOff: true, isConsentRequired: true, maxUses: 1,
                ...(mode === 'e2ee' ? { encryptedDataKey: sealPublicShareDataKeyV1({ dataKey: key, secret, randomBytes: length => new Uint8Array(length).fill(4) }) } : {}),
            } });
            expect(created.statusCode, created.body).toBe(200);
            const headers = { host: new URL(created.json().viewerOrigin).host };
            const page = await app.inject({ method: 'GET', url: `/v1/public-shares/${lookupId}/content?consent=true`, headers });
            expect(page.statusCode, page.body).toBe(200);
            expect(page.json().content.messages.map((message: { id: string }) => message.id)).toEqual([admitted.id]);
            const grantHeaders = { ...headers, 'x-public-share-messages-access-token': page.json().messagesAccessToken };
            const url = `/v1/public-shares/${lookupId}/visual/${admitted.id}`;
            expect((await app.inject({ method: 'GET', url: url + '?consent=true', headers: { ...grantHeaders, host: 'attacker.example.test' } })).statusCode).toBe(404);
            for (const credentials of [{ cookie: 'account=secret' }, { authorization: 'Bearer secret' }]) {
                expect((await app.inject({ method: 'GET', url: url + '?consent=true', headers: { ...grantHeaders, ...credentials } })).statusCode).toBe(403);
            }
            expect((await app.inject({ method: 'GET', url: url + '?consent=true', headers })).statusCode).toBe(404);
            expect((await app.inject({ method: 'GET', url, headers: grantHeaders })).statusCode).toBe(403);
            const visual = await app.inject({ method: 'GET', url: url + '?consent=true', headers: grantHeaders });
            expect(visual.statusCode, visual.body).toBe(200);
            expect(visual.json()).toMatchObject({ messageId: admitted.id, networkOff: true, record: { id: recordId, content: recordData.content } });
            for (const denied of [unpublished.id, sidechain.id, 'arbitrary-item-id']) {
                expect((await app.inject({ method: 'GET', url: `/v1/public-shares/${lookupId}/visual/${denied}?consent=true`, headers: grantHeaders })).statusCode).toBe(404);
            }
            expect((await db.publicSessionShare.findUniqueOrThrow({ where: { sessionId: session.id } })).useCount).toBe(1);
            expect(await db.publicShareAccessLog.count({ where: { publicShareId: created.json().publicShare.id } })).toBe(1);
            await db.sessionSystemRecord.delete({ where: { id: recordId } });
            await db.sessionSystemRecord.create({ data: { id: crypto.randomUUID(), ...recordData } });
            expect((await app.inject({ method: 'GET', url: url + '?consent=true', headers: grantHeaders })).statusCode).toBe(404);
            await db.publicSessionShare.update({ where: { sessionId: session.id }, data: { expiresAt: new Date(1) } });
            expect((await app.inject({ method: 'GET', url: url + '?consent=true', headers: grantHeaders })).statusCode).toBe(404);
        }); } finally {
            if (previousDomain === undefined) delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
            else process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN = previousDomain;
            if (previousOptIn === undefined) delete process.env.HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH;
            else process.env.HAPPIER_PUBLIC_SHARES_ALLOW_SUBPATH = previousOptIn;
        }
    });

    it('keeps legacy Session settings and revocation available while rotation requires fragment publication', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: 'plain', metadata: '{"v":1}', metadataLayoutVersion: 1,
            ownerMetadata: JSON.stringify(createPlainSessionOwnerMetadataEnvelopeV1({ v: 1, workspace: {} })) } });
        const token = 'retained-' + crypto.randomUUID();
        const share = await db.publicSessionShare.create({ data: { sessionId: session.id, createdByUserId: owner.id,
            tokenHash: createHash('sha256').update(token).digest(), useCount: 4 } });
        const headers = { 'x-test-user-id': owner.id };
        const url = `/v1/sessions/${session.id}/public-share`;
        const previous = process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
        delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
        try {
            await withAuthenticatedTestApp(publicShareRoutes, async app => {
                const settings = await app.inject({ method: 'POST', url, headers, payload: { isConsentRequired: true, maxUses: 8 } });
                expect(settings.statusCode, settings.body).toBe(200);
                expect(await db.publicSessionShare.findUniqueOrThrow({ where: { id: share.id } })).toMatchObject({
                    keyDerivation: 'legacy_token_v1', tokenHash: share.tokenHash, useCount: 4, maxUses: 8, isConsentRequired: true,
                });
                const refused = await app.inject({ method: 'POST', url, headers, payload: { token: 'replacement-token' } });
                expect(refused.statusCode, refused.body).toBe(400);
                const lookupId = crypto.randomUUID();
                const rotation = { lookupId, keyDerivation: 'fragment_v1', maxUses: 8 };
                const blocked = await app.inject({ method: 'POST', url, headers, payload: rotation });
                expect(blocked.statusCode, blocked.body).toBe(503);
                expect(await db.publicSessionShare.findUniqueOrThrow({ where: { id: share.id } })).toMatchObject({ tokenHash: share.tokenHash, useCount: 4 });
                process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN = previous;
                const rotated = await app.inject({ method: 'POST', url, headers, payload: rotation });
                expect(rotated.statusCode, rotated.body).toBe(200);
                const rotatedRow = await db.publicSessionShare.findUniqueOrThrow({ where: { id: share.id } });
                expect(rotatedRow).toMatchObject({ keyDerivation: 'fragment_v1', useCount: 0 });
                expect(Buffer.from(rotatedRow.tokenHash)).toEqual(createHash('sha256').update(lookupId).digest());
                expect((await app.inject({ method: 'GET', url: `/v1/public-share/${token}` })).statusCode).toBe(404);
                delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
                expect((await app.inject({ method: 'DELETE', url, headers })).statusCode).toBe(200);
                expect(await db.publicSessionShare.findUnique({ where: { id: share.id } })).toBeNull();
            });
        } finally {
            if (previous === undefined) delete process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN;
            else process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PREVIEW__HOST_ORIGIN_DOMAIN = previous;
        }
    });

    it.each(['widget-area-layout.v1', 'home-hub-layout.v1', 'approval_request.v1'])('refuses Plain Account public publication of %s without writing a share', async kind => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const artifact = await db.artifact.create({ data: { id: crypto.randomUUID(), accountId: owner.id,
            headerVersion: 1, bodyVersion: 1, header: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ kind })),
            body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: '{}' })),
            dataEncryptionKey: privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER) } });
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const response = await app.inject({ method: 'POST', url: '/v1/public-shares', headers: { 'x-test-user-id': owner.id },
                payload: { subject: { kind: 'artifact', id: artifact.id }, lookupId: crypto.randomUUID(), keyDerivation: 'fragment_v1' } });
            expect(response.statusCode, response.body).toBe(400);
            expect(response.json()).toEqual({ error: 'artifact_kind_not_shareable' });
            expect(await db.publicSessionShare.count({ where: { artifactId: artifact.id } })).toBe(0);
        });
    });

    it('keeps private HTML under ordinary Artifact access without a private shell or a public share', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const stranger = await db.account.create({ data: { encryptionMode: 'plain' } });
        const artifact = await db.artifact.create({ data: { id: crypto.randomUUID(), accountId: owner.id,
            headerVersion: 1, bodyVersion: 1, header: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ kind: 'html', title: 'Private HTML' })),
            body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: '<h1>Private bytes</h1>' })),
            dataEncryptionKey: privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER) } });
        await withAuthenticatedTestApp(artifactsRoutes, async app => {
            expect((await app.inject({ method: 'GET', url: `/v1/artifacts/${artifact.id}`, headers: { 'x-test-user-id': owner.id } })).statusCode).toBe(200);
            expect((await app.inject({ method: 'GET', url: `/v1/artifacts/${artifact.id}`, headers: { 'x-test-user-id': stranger.id } })).statusCode).toBe(404);
            expect((await app.inject({ method: 'GET', url: `/v1/artifacts/${artifact.id}/html-preview`, headers: { 'x-test-user-id': owner.id } })).statusCode).toBe(404);
            expect(await db.publicSessionShare.count({ where: { artifactId: artifact.id } })).toBe(0);
            const origin = resolveStoredContentPublicShareOrigin(artifact.id);
            if (!origin) throw new Error('Missing test origin');
            const host = new URL(origin).host;
            for (const url of [`/a/${artifact.id}`, `/a/${artifact.id}/viewer.js`]) {
                expect((await app.inject({ method: 'GET', url, headers: { host } })).statusCode).toBe(404);
            }
        });
    });

    it('logs both one-use guest visits while serving the same retained bundle and spending one use', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const id = crypto.randomUUID();
        const blobId = crypto.randomUUID();
        const bytes = Buffer.from(JSON.stringify({ v: 1, entrypoint: 'index.html', files: {
            'index.html': { mime: 'text/html', contentBase64: Buffer.from('<h1>Retained bundle</h1>').toString('base64') },
        } }));
        const reference = { blobId, mime: ARTIFACT_HTML_BUNDLE_MIME_V1, sizeBytes: bytes.length,
            sha256: createHash('sha256').update(bytes).digest('hex') };
        await withAuthenticatedTestApp(app => { publicShareRoutes(app); artifactsRoutes(app); }, async app => {
            const headers = { 'x-test-user-id': owner.id };
            const created = await app.inject({ method: 'POST', url: '/v1/artifacts/content/binary', headers, payload: {
                id, header: encodePlainArtifactStoredContent({ kind: 'html', title: 'Bundle' }),
                body: encodePlainArtifactStoredContent({ body: reference }), dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
                blob: { blobId, content: { t: 'plain', v: bytes.toString('base64') } },
            } });
            expect(created.statusCode, created.body).toBe(200);
            const lookupId = crypto.randomUUID();
            const shared = await app.inject({ method: 'POST', url: '/v1/public-shares', headers,
                payload: { subject: { kind: 'artifact', id }, lookupId, keyDerivation: 'fragment_v1', maxUses: 1 } });
            expect(shared.statusCode, shared.body).toBe(200);
            const readHeaders = { host: new URL(shared.json().viewerOrigin).host, 'x-public-share-guest-secret': 'A'.repeat(43), 'user-agent': 'Share QA guest' };
            const read = (headers = readHeaders) => app.inject({ method: 'GET', url: `/v1/public-shares/${lookupId}/content`, headers });
            for (const response of [await read(), await read()]) {
                expect(response.statusCode, response.body).toBe(200);
                expect(response.json().content.blob).toEqual({ blobId, content: { t: 'plain', v: bytes.toString('base64') } });
            }
            expect((await read({ ...readHeaders, 'x-public-share-guest-secret': 'B'.repeat(43) })).statusCode).toBe(404);
            expect((await app.inject({ method: 'GET', url: `/v1/artifacts/${id}/blobs/${blobId}`, headers: readHeaders })).statusCode).toBe(401);
            expect((await app.inject({ method: 'GET', url: `/v1/public-shares/${lookupId}/content`, headers: { ...readHeaders, cookie: 'account=secret' } })).statusCode).toBe(403);
            const shareId = shared.json().publicShare.id;
            expect(await db.publicSessionShare.findUnique({ where: { id: shareId } })).toMatchObject({ useCount: 1 });
            const audit = await app.inject({ method: 'GET', url: `/v1/public-shares/${shareId}/access-log`, headers });
            expect(audit.statusCode, audit.body).toBe(200);
            expect(audit.json().accessLog).toMatchObject([
                { id: expect.any(String), accessedAt: expect.any(Number), ipAddress: null, userAgent: null },
                { id: expect.any(String), accessedAt: expect.any(Number), ipAddress: null, userAgent: null },
            ]);
            await app.inject({ method: 'DELETE', url: `/v1/public-shares/${shareId}`, headers });
            expect((await read()).statusCode).toBe(404);
        });
    });

    it.each(['plain', 'e2ee'] as const)('opens %s binary publications through consent and revocation while private blobs stay authorized', async mode => {
        const stranger = await db.account.create({ data: { encryptionMode: 'plain' } });
        const key = new Uint8Array(32).fill(21);
        const { ownerId, ...envelope } = await prepareArtifactOwner(mode, key, 225);
        const secret = 'A'.repeat(43);
        const encode = async (value: unknown) => mode === 'plain' ? encodePlainArtifactStoredContent(value) : privacyKit.encodeBase64(new Uint8Array(await sealSessionDataKeyBundleV0(value, key)));
        await withAuthenticatedTestApp(app => { publicShareRoutes(app); artifactsRoutes(app); }, async app => {
            for (const [kind, mime] of [['image', 'image/png'], ['pdf', 'application/pdf'], ['file', 'application/octet-stream']] as const) {
                const id = crypto.randomUUID();
                const blobId = crypto.randomUUID();
                const bytes = new Uint8Array([0, 128, 255, 13, 10]);
                const reference = { blobId, mime, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
                const blob = { blobId, content: mode === 'plain' ? { t: 'plain', v: privacyKit.encodeBase64(bytes) } : { t: 'encrypted', c: privacyKit.encodeBase64(new Uint8Array(frameSessionDataKeyBundleV0(await sealAesGcmPayloadWebCrypto(bytes, key)))) } };
                const headers = { 'x-test-user-id': ownerId };
                const created = await app.inject({ method: 'POST', url: '/v1/artifacts/content/binary', headers, payload: {
                    id, header: await encode({ kind, title: 'Shared file' }), body: await encode({ body: reference }),
                    ...envelope, blob,
                } });
                expect(created.statusCode, created.body).toBe(200);
                const lookupId = crypto.randomUUID();
                const share = await app.inject({ method: 'POST', url: '/v1/public-shares', headers, payload: {
                    subject: { kind: 'artifact', id }, lookupId, keyDerivation: 'fragment_v1', isConsentRequired: true,
                    ...(mode === 'e2ee' ? { encryptedDataKey: sealPublicShareDataKeyV1({ dataKey: key, secret, randomBytes: length => new Uint8Array(length).fill(4) }) } : {}),
                } });
                expect(share.statusCode, share.body).toBe(200);
                const location = { origin: share.json().viewerOrigin, pathname: `/s/${lookupId}`, hash: `#k=${secret}` };
                const fetch: typeof globalThis.fetch = async (url, init) => {
                    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
                    expect(String(url)).not.toContain(secret);
                    const request = new URL(String(url));
                    const response = await app.inject({ method: 'GET', url: request.pathname + request.search, headers: { host: request.host } });
                    return new Response(response.body, { status: response.statusCode });
                };
                expect(await loadPublicShareViewerContent({ location, fetch })).toEqual({ status: 'consent_required' });
                expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: share.json().publicShare.id } })).useCount).toBe(0);
                expect(await loadPublicShareViewerContent({ location, fetch, consent: true })).toMatchObject({ status: 'ready', binary: { bytes, mime } });
                expect(await db.publicShareAccessLog.count({ where: { publicShareId: share.json().publicShare.id } })).toBe(1);
                expect((await app.inject({ method: 'GET', url: `/v1/artifacts/${id}/blobs/${blobId}`, headers: { 'x-test-user-id': stranger.id } })).statusCode).toBe(404);
                await app.inject({ method: 'DELETE', url: `/v1/public-shares/${share.json().publicShare.id}`, headers });
                expect(await loadPublicShareViewerContent({ location, fetch, consent: true })).toEqual({ status: 'unavailable' });
            }
        });
    });

    it.each(['plain', 'e2ee'] as const)('opens a saved %s widget definition through the real public-share owner and fragment-key loader', async mode => {
        const owner = await db.account.create({ data: { ...(mode === 'e2ee' ? createSignedAccountContentBinding() : {}), encryptionMode: mode } });
        const key = new Uint8Array(32).fill(21);
        const secret = 'A'.repeat(43);
        const id = crypto.randomUUID();
        const definition = { v: 1, id, name: 'Saved public widget',
            sizeDeclaration: { sizes: ['medium'], defaultSize: 'medium' },
            body: { kind: 'html', requestedCapabilities: { network: 'open' }, source: { v: 1, entrypoint: 'index.html', files: {
                'index.html': { mime: 'text/html', contentBase64: privacyKit.encodeBase64(new TextEncoder().encode('<button>Local widget</button>')) },
            } } }, networkOverride: { network: 'none' },
            inputs: { fields: [] }, inputSchema: { type: 'object', additionalProperties: false }, provenance: { source: { kind: 'authored' } } };
        const encode = async (value: unknown) => mode === 'plain' ? encodePlainArtifactStoredContent(value)
            : privacyKit.encodeBase64(new Uint8Array(await sealSessionDataKeyBundleV0(value, key)));
        await db.artifact.create({ data: { id, accountId: owner.id, headerVersion: 1, bodyVersion: 1,
            header: privacyKit.decodeBase64(await encode({ kind: 'widget-definition.v1', v: 1, title: definition.name })),
            body: privacyKit.decodeBase64(await encode({ body: JSON.stringify(definition) })),
            dataEncryptionKey: mode === 'plain' ? privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER) : new Uint8Array([31]) } });
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const headers = { 'x-test-user-id': owner.id };
            const lookupId = crypto.randomUUID();
            const share = await app.inject({ method: 'POST', url: '/v1/public-shares', headers, payload: {
                subject: { kind: 'artifact', id }, lookupId, keyDerivation: 'fragment_v1', isConsentRequired: true,
                ...(mode === 'e2ee' ? { encryptedDataKey: sealPublicShareDataKeyV1({ dataKey: key, secret, randomBytes: length => new Uint8Array(length).fill(4) }) } : {}),
            } });
            expect(share.statusCode, share.body).toBe(200);
            const location = { origin: share.json().viewerOrigin, pathname: `/s/${lookupId}`, hash: `#k=${secret}` };
            const fetch: typeof globalThis.fetch = async (url, init) => {
                expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
                expect(String(url)).not.toContain(secret);
                const request = new URL(String(url));
                const response = await app.inject({ method: 'GET', url: request.pathname + request.search, headers: { host: request.host } });
                return new Response(response.body, { status: response.statusCode });
            };
            expect(await loadPublicShareViewerContent({ location, fetch })).toEqual({ status: 'consent_required' });
            expect(await loadPublicShareViewerContent({ location, fetch, consent: true })).toMatchObject({ status: 'ready', widgetDefinition: definition });
            expect(await db.publicShareAccessLog.count({ where: { publicShareId: share.json().publicShare.id } })).toBe(1);
            await app.inject({ method: 'DELETE', url: `/v1/public-shares/${share.json().publicShare.id}`, headers });
            expect(await loadPublicShareViewerContent({ location, fetch, consent: true })).toEqual({ status: 'unavailable' });
        });
    });

    it("publishes an ordinary plain Artifact through the canonical owner, with consent, use admission, audit and immediate revoke", async () => {
        const owner = await db.account.create({ data: { encryptionMode: "plain" } });
        const stranger = await db.account.create({ data: { encryptionMode: "plain" } });
        const artifact = await db.artifact.create({ data: { id: crypto.randomUUID(), accountId: owner.id,
            headerVersion: 1, bodyVersion: 1, header: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ title: "Public document" })),
            body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: "Public text" })),
            dataEncryptionKey: privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER) } });
        const lookupId = crypto.randomUUID();
        const headers = { "x-test-user-id": owner.id };
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const create = await app.inject({ method: "POST", url: "/v1/public-shares", headers,
                payload: { subject: { kind: "artifact", id: artifact.id }, lookupId, keyDerivation: "fragment_v1", maxUses: 1, isConsentRequired: true } });
            expect(create.statusCode, create.body).toBe(200);
            const share = create.json().publicShare;
            expect(share.subject).toEqual({ kind: "artifact", id: artifact.id });
            expect((await app.inject({ method: "GET", url: `/v1/public-shares?subjectKind=artifact&subjectId=${artifact.id}`, headers: { "x-test-user-id": stranger.id } })).statusCode).toBe(403);
            const origin = create.json().viewerOrigin;
            expect(origin).toBe(resolveStoredContentPublicShareOrigin(artifact.id));
            const readHeaders = { host: new URL(origin).host };
            expect((await app.inject({ method: "GET", url: `/v1/public-shares/${lookupId}/content`, headers: readHeaders })).json()).toMatchObject({ requiresConsent: true });
            expect((await app.inject({ method: "GET", url: `/v1/public-shares/${lookupId}/content?consent=true`, headers: readHeaders })).json()).toMatchObject({ encryptionMode: "plain", encryptedDataKey: null, content: { kind: "artifact", body: encodePlainArtifactStoredContent({ body: "Public text" }) } });
            expect((await app.inject({ method: "GET", url: `/v1/public-shares/${lookupId}/content?consent=true`, headers: readHeaders })).statusCode).toBe(404);
            const logs = await app.inject({ method: "GET", url: `/v1/public-shares/${share.id}/access-log`, headers });
            expect(logs.json().accessLog).toHaveLength(1);
            expect((await app.inject({ method: "DELETE", url: `/v1/public-shares/${share.id}`, headers })).statusCode).toBe(200);
            expect((await app.inject({ method: "GET", url: `/v1/public-shares/${lookupId}/content?consent=true`, headers: readHeaders })).statusCode).toBe(404);
        });
    });

    it("preserves path-token Session rows after privacy upgrade and refuses ordinary publication of plugin assets", async () => {
        const owner = await db.account.create({ data: { ...createSignedAccountContentBinding(), encryptionMode: "e2ee" } });
        const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: "plain", metadata: '{"v":1}', metadataLayoutVersion: 1, ownerMetadata: JSON.stringify({ t: "encrypted", c: "oRoBAgMEBQYHCAkKCwwNDg8QERITFBUWFxh8aC0+8+YDECLScN6uQTItPyWVR7XbQA==" }) } });
        const token = crypto.randomUUID();
        await db.publicSessionShare.create({ data: { sessionId: session.id, createdByUserId: owner.id, tokenHash: createHash("sha256").update(token).digest() } });
        const artifact = await db.artifact.create({ data: { id: crypto.randomUUID(), accountId: owner.id, header: new Uint8Array([1]), body: new Uint8Array([2]), dataEncryptionKey: new Uint8Array([3]) } });
        await db.accountPluginRelease.create({ data: { accountId: owner.id, pluginId: "com.test.public", version: "1.0.0", archiveDigestSha256: "0".repeat(64), normalizedManifest: {}, collectionContracts: {}, uiSlots: [], packageAssetArtifactId: artifact.id } });
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            expect((await app.inject({ method: "GET", url: `/v1/public-share/${token}`, headers: buildAccountStoredContentCompatibilityHttpHeadersV1(CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION) })).statusCode).toBe(200);
            const response = await app.inject({ method: "POST", url: "/v1/public-shares", headers: { "x-test-user-id": owner.id }, payload: { subject: { kind: "artifact", id: artifact.id }, lookupId: crypto.randomUUID(), keyDerivation: "fragment_v1" } });
            expect(response.statusCode).toBe(403);
        });
    });

    it("denies unavailable content while keeping the static viewer usable after revocation", async () => {
        const owner = await db.account.create({ data: { encryptionMode: "plain" } });
        const artifact = await db.artifact.create({ data: { id: crypto.randomUUID(), accountId: owner.id, headerVersion: 1, bodyVersion: 1,
            header: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ title: "Shell" })), body: privacyKit.decodeBase64(encodePlainArtifactStoredContent({ body: "Text" })), dataEncryptionKey: privacyKit.decodeBase64(ARTIFACT_PLAIN_DATA_KEY_MARKER) } });
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const lookupId = crypto.randomUUID();
            const headers = { "x-test-user-id": owner.id };
            const created = await app.inject({ method: "POST", url: "/v1/public-shares", headers, payload: { subject: { kind: "artifact", id: artifact.id }, lookupId, keyDerivation: "fragment_v1" } });
            expect(created.statusCode, created.body).toBe(200);
            const host = new URL(created.json().viewerOrigin).host;
            for (const url of [`/s/${lookupId}`, `/s/${lookupId}/viewer.js`]) {
                expect((await app.inject({ method: 'GET', url, headers: { host, cookie: 'account=secret' } })).statusCode).toBe(404);
                expect((await app.inject({ method: 'GET', url, headers: { host, authorization: 'Bearer secret' } })).statusCode).toBe(404);
            }
            expect((await app.inject({ method: "GET", url: `/s/${lookupId}`, headers: { host: "home.example.test" } })).statusCode).toBe(404);
            expect((await app.inject({ method: "GET", url: `/v1/public-shares/${lookupId}/content`, headers: { host: "home.example.test" } })).statusCode).toBe(404);
            const shell = await app.inject({ method: "GET", url: `/s/${lookupId}`, headers: { host } });
            expect(shell.statusCode, shell.body).toBe(200);
            expect(shell.headers["content-security-policy"]).toContain("connect-src 'self'");
            expect(shell.headers["set-cookie"]).toBeUndefined();
            expect((await app.inject({ method: "GET", url: `/s/${lookupId}/viewer.js`, headers: { host } })).headers["content-type"]).toContain("application/javascript");
            await db.account.update({ where: { id: owner.id }, data: { encryptionMode: "e2ee" } });
            const mismatched = await app.inject({ method: "GET", url: `/v1/public-shares/${lookupId}/content`, headers: { host } });
            expect(mismatched.statusCode, mismatched.body).toBe(404);
            expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: created.json().publicShare.id } })).useCount).toBe(0);
            expect(await db.publicShareAccessLog.count({ where: { publicShareId: created.json().publicShare.id } })).toBe(0);
            await db.account.update({ where: { id: owner.id }, data: { encryptionMode: "plain" } });
            await db.artifact.update({ where: { id: artifact.id }, data: { deletedAt: new Date() } });
            expect((await app.inject({ method: "GET", url: `/v1/public-shares/${lookupId}/content`, headers: { host } })).statusCode).toBe(404);
            expect((await app.inject({ method: "GET", url: `/s/${lookupId}`, headers: { host } })).statusCode).toBe(200);
            expect((await app.inject({ method: "GET", url: `/s/${lookupId}/viewer.js`, headers: { host } })).statusCode).toBe(200);
            expect((await app.inject({ method: "POST", url: "/v1/public-shares", headers,
                payload: { subject: { kind: "artifact", id: artifact.id }, lookupId: crypto.randomUUID(), keyDerivation: "fragment_v1" } })).statusCode).toBe(403);
            expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: created.json().publicShare.id } })).useCount).toBe(0);
            await db.artifact.update({ where: { id: artifact.id }, data: { deletedAt: null } });
            await app.inject({ method: "DELETE", url: `/v1/public-shares/${created.json().publicShare.id}`, headers });
            const revoked = await app.inject({ method: "GET", url: `/s/${lookupId}`, headers: { host } });
            expect(revoked.statusCode).toBe(200);
            expect(revoked.body).toBe(shell.body);
            expect(revoked.headers["content-type"]).toContain("text/html");
            expect((await app.inject({ method: "GET", url: `/s/${lookupId}/viewer.js`, headers: { host } })).statusCode).toBe(200);
            expect((await app.inject({ method: "GET", url: `/v1/public-shares/${lookupId}/content`, headers: { host } })).statusCode).toBe(404);
        });
    });

    it.each(["artifact", "session"] as const)("cannot unwrap an E2EE %s with server-observed lookup/hash; the fragment secret alone opens canonical ciphertext", async kind => {
        const owner = await db.account.create({ data: { ...createSignedAccountContentBinding(), encryptionMode: "e2ee" } });
        const key = new Uint8Array(32).fill(17);
        const lookupId = "lookup-" + crypto.randomUUID();
        const secret = "secret-" + crypto.randomUUID();
        const sealed = new Uint8Array(await sealSessionDataKeyBundleV0({ v: 1, title: "Private document", body: "Private text" }, key));
        const encryptedDataKey = sealPublicShareDataKeyV1({ dataKey: key, secret, randomBytes: length => new Uint8Array(length).fill(23) });
        const storedOwner = JSON.stringify({ t: "encrypted", c: "oRoBAgMEBQYHCAkKCwwNDg8QERITFBUWFxh8aC0+8+YDECLScN6uQTItPyWVR7XbQA==" });
        const subject = kind === "artifact"
            ? await db.artifact.create({ data: { id: crypto.randomUUID(), accountId: owner.id, headerVersion: 1, bodyVersion: 1, header: sealed, body: sealed, dataEncryptionKey: new Uint8Array([31]) } })
            : await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: "e2ee", metadata: privacyKit.encodeBase64(sealed), metadataLayoutVersion: 1, ownerMetadata: storedOwner } });
        const headers = { "x-test-user-id": owner.id, ...buildAccountStoredContentCompatibilityHttpHeadersV1(CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION) };
        if (kind === "session") {
            for (const seq of [1, 2]) await db.sessionMessage.create({ data: { sessionId: subject.id, seq, content: { t: "encrypted", c: privacyKit.encodeBase64(sealed) } } });
            // Canonical reader accepts the released retained bare-ciphertext
            // and ciphertext-object shapes without imposing a current floor.
            await db.$executeRawUnsafe('UPDATE "SessionMessage" SET "content"=? WHERE "sessionId"=? AND "seq"=1', JSON.stringify(privacyKit.encodeBase64(sealed)), subject.id);
            await db.$executeRawUnsafe('UPDATE "SessionMessage" SET "content"=? WHERE "sessionId"=? AND "seq"=2', JSON.stringify({ ciphertext: privacyKit.encodeBase64(sealed) }), subject.id);
        }
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const created = await app.inject({ method: "POST", url: "/v1/public-shares", headers, payload: { subject: { kind, id: subject.id }, lookupId, encryptedDataKey, keyDerivation: "fragment_v1", maxUses: 1 } });
            expect(created.statusCode, created.body).toBe(200);
            const stored = await db.publicSessionShare.findUniqueOrThrow({ where: { id: created.json().publicShare.id } });
            expect(Buffer.from(stored.tokenHash).toString("hex")).toBe(createHash("sha256").update(lookupId).digest("hex"));
            expect(JSON.stringify(stored)).not.toContain(secret);
            const envelope = Buffer.from(stored.encryptedDataKey!).toString("base64");
            expect(openPublicShareDataKeyV1({ encryptedDataKey: envelope, secret: lookupId })).toBeNull();
            expect(openPublicShareDataKeyV1({ encryptedDataKey: envelope, secret: Buffer.from(stored.tokenHash).toString("hex") })).toBeNull();
            const readHeaders = { host: new URL(created.json().viewerOrigin).host };
            const read = await app.inject({ method: "GET", url: `/v1/public-shares/${lookupId}/content?limit=1`, headers: readHeaders });
            expect(read.statusCode, read.body).toBe(200);
            const value = read.json();
            const openedKey = openPublicShareDataKeyV1({ encryptedDataKey: value.encryptedDataKey, secret });
            expect(openedKey).toEqual(key);
            const ciphertext = kind === "artifact" ? value.content.body : value.content.metadata;
            expect(await openSessionDataKeyBundleV0(privacyKit.decodeBase64(ciphertext), openedKey!)).toMatchObject({ status: "authenticated", value: { body: "Private text" } });
            expect((await app.inject({ method: "GET", url: `/v1/public-share/${lookupId}`, headers })).statusCode).toBe(404);
            if (kind === "session") {
                expect(value.content.hasMore).toBe(true);
                const url = `/v1/public-shares/${lookupId}/content?beforeSeq=${value.content.nextBeforeSeq}&limit=1`;
                expect((await app.inject({ method: "GET", url, headers: readHeaders })).statusCode).toBe(404);
                const page = await app.inject({ method: "GET", url, headers: { ...readHeaders, "x-public-share-messages-access-token": value.messagesAccessToken } });
                expect(page.statusCode, page.body).toBe(200);
                expect(page.json().content.messages.map((message: { seq: number }) => message.seq)).toEqual([1]);
                await db.sessionMessage.create({ data: { sessionId: subject.id, seq: 3, content: { t: "encrypted", c: privacyKit.encodeBase64(sealed) } } });
                const latestUrl = `/v1/public-shares/${lookupId}/content?limit=1`;
                const grantHeaders = { ...readHeaders, "x-public-share-messages-access-token": value.messagesAccessToken };
                const latest = await app.inject({ method: "GET", url: latestUrl, headers: grantHeaders });
                expect(latest.statusCode, latest.body).toBe(200);
                const latestContent = StoredContentPublicShareReadResponseV1Schema.parse(latest.json()).content;
                expect(latestContent).toMatchObject({ kind: "session", messages: [{ seq: 3 }] });
                expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: stored.id } })).useCount).toBe(1);
                expect(await db.publicShareAccessLog.count({ where: { publicShareId: stored.id } })).toBe(1);
                await db.publicSessionShare.update({ where: { id: stored.id }, data: { expiresAt: new Date(0) } });
                expect((await app.inject({ method: "GET", url: latestUrl, headers: grantHeaders })).statusCode).toBe(404);
                await db.publicSessionShare.update({ where: { id: stored.id }, data: { expiresAt: stored.expiresAt } });
                const removed = await app.inject({ method: "DELETE", url: `/v1/public-shares/${stored.id}`, headers });
                expect(removed.statusCode).toBe(200);
                expect((await app.inject({ method: "GET", url: latestUrl, headers: grantHeaders })).statusCode).toBe(404);
            }
        });
    });

    it("enforces the configured shared public visitor rate limit and recovers the same published Session", async () => {
        const previous = { ...process.env };
        const windowMs = 60_000;
        process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_CHECKER = "fixed_window";
        process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_MAX_REQUESTS = "1";
        process.env.HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_WINDOW_MS = String(windowMs);
        try {
            const owner = await db.account.create({ data: { encryptionMode: "plain" } });
            const session = await db.session.create({ data: {
                accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: "plain", metadataLayoutVersion: 1,
                metadata: '{"v":1}', ownerMetadata: JSON.stringify(createPlainSessionOwnerMetadataEnvelopeV1({ v: 1, workspace: {} })),
                seq: 2, currentStorageState: 'snapshot_complete', materializationPublicationId: crypto.randomUUID(),
                materializedThroughSourceAt: 1n, publishedThroughServerSeq: 1,
            } });
            await db.sessionMessage.createMany({ data: [
                { sessionId: session.id, seq: 1, content: { t: 'plain', v: { text: 'Published' } } },
                { sessionId: session.id, seq: 2, content: { t: 'plain', v: { text: 'Unpublished' } } },
            ] });
            await withAuthenticatedTestApp(publicShareRoutes, async app => {
                const lookupId = crypto.randomUUID();
                const created = await app.inject({ method: "POST", url: "/v1/public-shares", headers: { "x-test-user-id": owner.id },
                    payload: { subject: { kind: "session", id: session.id }, lookupId, keyDerivation: "fragment_v1" } });
                expect(created.statusCode, created.body).toBe(200);
                const { publicShare, viewerOrigin } = StoredContentPublicShareCreateResponseV1Schema.parse(created.json());
                const headers = { host: new URL(viewerOrigin).host };
                const url = `/v1/public-shares/${lookupId}/content`;
                const read = () => app.inject({ method: 'GET', url, headers });
                const published = { subject: { kind: 'session', id: session.id }, content: { messages: [{ seq: 1,
                    content: { t: 'plain', v: { text: 'Published' } } }] } };
                const now = Date.now();
                const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
                try {
                    const wrongOrigin = await app.inject({ method: 'GET', url, headers: { host: 'home.example.test' } });
                    expect(wrongOrigin.statusCode).toBe(404);
                    expect(wrongOrigin.json()).toEqual({ error: 'public_share_unavailable' });
                    const first = await read();
                    expect(first.statusCode, first.body).toBe(200);
                    expect(first.json()).toMatchObject(published);
                    expect(first.json().content.messages).toHaveLength(1);
                    const limited = await read();
                    expect(limited.statusCode, limited.body).toBe(429);
                    expect(limited.json()).toEqual({ error: 'public_share_unavailable' });
                    expect((await app.inject({ method: "GET", url: `/s/${lookupId}`, headers })).statusCode).toBe(200);
                    expect((await app.inject({ method: "GET", url: `/s/${lookupId}/viewer.js`, headers })).statusCode).toBe(200);
                    expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: publicShare.id } })).useCount).toBe(1);

                    clock.mockReturnValue(now + windowMs);
                    const recovered = await read();
                    expect(recovered.statusCode, recovered.body).toBe(200);
                    expect(recovered.json()).toMatchObject(published);
                    expect(recovered.json().content.messages).toHaveLength(1);
                    expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: publicShare.id } })).useCount).toBe(2);
                } finally {
                    clock.mockRestore();
                }
            });
        } finally {
            for (const name of ["HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_CHECKER", "HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_MAX_REQUESTS", "HAPPIER_FEATURE_LOCAL_SERVICES_PUBLIC_PREVIEW__RATE_LIMIT_WINDOW_MS"]) {
                if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name];
            }
        }
    });


    it("upgrades predecessor layout-zero E2EE metadata while preserving the provenance-pinned legacy token and DEK envelope", async () => {
        // Preview asset358465308/source86d1385864dd528b864a8ba72e4c3201f67aece3.
        // ../0.2 publicShareEncryption.ts: Happy Public Share/v1 SecretBox
        // payload {v:0,keyB64}; this retained vector is not a fragment envelope.
        const token = "released-preview-public-share-vector";
        const envelope = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHMJ6ZwXvlgV+Ew6Jtlspr/Sg/SEHyrn8lcqu7Euram/O2gprQ7e4Fe1w3nB1i3RVUrT1cj9PUi4jF5+isG5G/WnzMt54qn3pC0aKPXk8e2w==";
        const key = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
        const machineKey = new Uint8Array(32).fill(19);
        const contentPublicKey = tweetnacl.box.keyPair.fromSecretKey(machineKey).publicKey;
        const material = createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: "e2ee", material: { type: "dataKey", machineKey }, dataKeyPublicKey: contentPublicKey });
        const owner = await db.account.create({ data: { ...createSignedAccountContentBinding(contentPublicKey), encryptionMode: "e2ee" } });
        const metadata = { path: "/encrypted/owner/private", host: "owner-host", name: "Retained encrypted session" };
        const encryptPayload = async (value: unknown) => privacyKit.encodeBase64(new Uint8Array(await sealSessionDataKeyBundleV0(value, key)));
        const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: "e2ee", metadata: await encryptPayload(metadata) } });
        const share = await db.publicSessionShare.create({ data: { sessionId: session.id, createdByUserId: owner.id, tokenHash: createHash("sha256").update(token).digest(), encryptedDataKey: privacyKit.decodeBase64(envelope) } });
        await withAuthenticatedTestApp(app => { publicShareRoutes(app); registerSessionListingRoutes(app); registerSessionPatchRoute(app); }, async app => {
            const headers = buildAccountStoredContentCompatibilityHttpHeadersV1(CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION);
            const blocked = await app.inject({ method: "GET", url: `/v1/public-share/${token}`, headers });
            expect(blocked.statusCode, blocked.body).toBe(409);
            expect(blocked.json()).toMatchObject({ code: "metadata_privacy_upgrade_required" });
            expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: share.id } })).useCount).toBe(0);
            expect(await db.publicShareAccessLog.count({ where: { publicShareId: share.id } })).toBe(0);
            await updateSessionMetadataTupleWithRetry({
                initialSnapshot: { mode: "legacy_owner", metadataLayoutVersion: 0, metadataVersion: session.metadataVersion,
                    metadataCiphertext: session.metadata, ownerMetadata: null, agentStateVersion: session.agentStateVersion,
                    agentStateCiphertext: null, value: { metadata, agentState: null } },
                mutation: { kind: "ownerMigration" },
                ownerMigrationCurrentness: { expectedAccountEncryptionMode: "e2ee", expectedAccountContentPublicKeyFingerprint: material.contentPublicKeyFingerprint },
                crypto: { encryptPayload, encodeOwnerMetadata: ownerMetadata => sealSessionOwnerMetadataEnvelopeV1({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: material.material, ownerMetadata, randomBytes: length => new Uint8Array(length).fill(7) }) },
                commit: async patch => {
                    const result = await app.inject({ method: "PATCH", url: `/v2/sessions/${session.id}`, headers: { ...headers, "x-test-user-id": owner.id }, payload: patch });
                    expect(result.statusCode, result.body).toBe(200);
                    const body = result.json();
                    return { result: "success" as const, metadataVersion: body.sharedMetadata.version, agentStateVersion: body.agentState.version };
                },
                refreshAfterConflict: async () => { throw new Error("Unexpected migration conflict"); },
            });
            const ownerHeaders = { "x-test-user-id": owner.id };
            const settingsReplay = await app.inject({ method: "POST", url: `/v1/sessions/${session.id}/public-share`,
                headers: ownerHeaders, payload: { encryptedDataKey: envelope } });
            expect(settingsReplay.statusCode, settingsReplay.body).toBe(200);
            const replacementEnvelope = sealPublicShareDataKeyV1({ dataKey: key, secret: "new-fragment-secret",
                randomBytes: length => new Uint8Array(length).fill(8) });
            const keyOnlyRotation = await app.inject({ method: "POST", url: `/v1/sessions/${session.id}/public-share`,
                headers: ownerHeaders, payload: { encryptedDataKey: replacementEnvelope } });
            expect(keyOnlyRotation.statusCode, keyOnlyRotation.body).toBe(400);
            expect(keyOnlyRotation.json()).toEqual({ error: "lookupId required" });
            const response = await app.inject({ method: "GET", url: `/v1/public-share/${token}`, headers });
            expect(response.statusCode, response.body).toBe(200);
            expect(response.json().session.metadataLayoutVersion).toBe(1);
            expect(response.json().encryptedDataKey).toBe(envelope);
            const retainedKey = openPublicShareDataKeyV1({ encryptedDataKey: response.json().encryptedDataKey, secret: token });
            expect(retainedKey).toEqual(key);
            const openedShared = await openSessionDataKeyBundleV0(privacyKit.decodeBase64(response.json().session.metadata), retainedKey!);
            expect(openedShared.status).toBe("authenticated");
            expect(JSON.stringify(openedShared)).not.toContain(metadata.path);
            expect(JSON.stringify(openedShared)).not.toContain(metadata.host);
            const upgraded = await db.session.findUniqueOrThrow({ where: { id: session.id } });
            expect(openSessionOwnerMetadataEnvelopeV1({ accountMode: "e2ee", envelope: JSON.parse(upgraded.ownerMetadata!), material: material.material })).toMatchObject({ ok: true, ownerMetadata: { workspace: { path: metadata.path, host: metadata.host } } });
            expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: share.id } })).tokenHash).toEqual(share.tokenHash);
        });
    });

    it("returns the typed privacy-upgrade state for a retained modern publication without consuming a visit", async () => {
        const owner = await db.account.create({ data: { encryptionMode: "plain" } });
        const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: "plain", metadata: '{"path":"/modern/owner/private"}' } });
        const lookupId = crypto.randomUUID();
        const share = await db.publicSessionShare.create({ data: { sessionId: session.id, createdByUserId: owner.id, tokenHash: createHash("sha256").update(lookupId).digest(), keyDerivation: "fragment_v1", maxUses: 1 } });
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const pending = await app.inject({ method: "GET", url: `/v1/public-shares/${lookupId}/content`, headers: { host: new URL(resolveStoredContentPublicShareOrigin(share.id)!).host } });
            expect(pending.statusCode, pending.body).toBe(409);
            expect(pending.json()).toMatchObject({ code: "metadata_privacy_upgrade_required" });
            expect(pending.body).not.toContain("/modern/owner/private");
            expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: share.id } })).useCount).toBe(0);
            expect(await db.publicShareAccessLog.count({ where: { publicShareId: share.id } })).toBe(0);
        });
    });

    it("discovers an archived predecessor public link on the owner's first visit and retains its token through the canonical privacy upgrade", async () => {
        const owner = await db.account.create({ data: { encryptionMode: "plain" } });
        const metadata = { path: "/owner/private", host: "owner-host", name: "Predecessor session" };
        // ../0.2 388915739e64655b454e0bee8198833a54e6eabc has flat metadata,
        // no ownerMetadata/layout marker and SHA256(path token) publication.
        const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: "plain", metadata: JSON.stringify(metadata), archivedAt: new Date() } });
        const token = crypto.randomUUID();
        const share = await db.publicSessionShare.create({ data: { sessionId: session.id, createdByUserId: owner.id, tokenHash: createHash("sha256").update(token).digest() } });
        const unshared = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: "plain", metadata: JSON.stringify(metadata) } });
        const stranger = await db.account.create({ data: { encryptionMode: "plain" } });
        const direct = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: "plain", metadata: JSON.stringify(metadata), archivedAt: new Date() } });
        await db.sessionGrant.create({ data: { principalKind: 'account', sessionId: direct.id, createdByAccountId: owner.id, accountId: stranger.id } });
        const headers = { "x-test-user-id": owner.id, ...buildAccountStoredContentCompatibilityHttpHeadersV1(CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION) };
        await withAuthenticatedTestApp(app => { publicShareRoutes(app); registerSessionListingRoutes(app); registerSessionPatchRoute(app); }, async app => {
            const response = await app.inject({ method: "GET", url: `/v1/public-share/${token}`, headers });
            expect(response.statusCode).toBe(409);
            expect(response.body).not.toContain("/owner/private");
            expect(response.json()).toMatchObject({ code: "metadata_privacy_upgrade_required" });
            expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: share.id } })).useCount).toBe(0);
            const discovery = await app.inject({ method: "GET", url: "/v2/sessions/metadata-upgrades", headers });
            expect(discovery.statusCode, discovery.body).toBe(200);
            expect(discovery.json().sessionIds).toContain(session.id);
            expect(discovery.json().sessionIds).toContain(direct.id);
            expect(Object.keys(discovery.json())).toEqual(["sessionIds"]);
            expect(discovery.json().sessionIds).not.toContain(unshared.id);
            expect((await app.inject({ method: "GET", url: "/v2/sessions/metadata-upgrades", headers: { "x-test-user-id": stranger.id } })).json()).toEqual({ sessionIds: [] });
            expect((await app.inject({ method: "GET", url: "/v2/sessions/metadata-upgrades" })).statusCode).toBe(401);
            expect((await app.inject({ method: "GET", url: "/v2/sessions/metadata-upgrades", headers: { ...headers, "x-test-auth-token-kind": "api_token" } })).statusCode).toBe(403);
            await updateSessionMetadataTupleWithRetry({
                initialSnapshot: { mode: "legacy_owner", metadataLayoutVersion: 0, metadataVersion: session.metadataVersion,
                    metadataCiphertext: session.metadata, ownerMetadata: null, agentStateVersion: session.agentStateVersion,
                    agentStateCiphertext: null, value: { metadata, agentState: null } },
                mutation: { kind: "ownerMigration" },
                ownerMigrationCurrentness: { expectedAccountEncryptionMode: "plain", expectedAccountContentPublicKeyFingerprint: null },
                crypto: { encryptPayload: async value => JSON.stringify(value), encodeOwnerMetadata: createPlainSessionOwnerMetadataEnvelopeV1 },
                commit: async patch => {
                    const result = await app.inject({ method: "PATCH", url: `/v2/sessions/${session.id}`, headers, payload: patch });
                    expect(result.statusCode, result.body).toBe(200);
                    const body = result.json();
                    return { result: "success" as const, metadataVersion: body.sharedMetadata.version, agentStateVersion: body.agentState.version };
                },
                refreshAfterConflict: async () => { throw new Error("Unexpected migration conflict"); },
            });
            const reopened = await app.inject({ method: "GET", url: `/v1/public-share/${token}`, headers });
            expect(reopened.statusCode, reopened.body).toBe(200);
            expect(reopened.json().session.metadataLayoutVersion).toBe(1);
            expect(reopened.body).not.toContain("/owner/private");
            expect((await db.session.findUniqueOrThrow({ where: { id: session.id } })).ownerMetadata).toContain("/owner/private");
            expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: share.id } })).tokenHash).toEqual(share.tokenHash);
            expect((await app.inject({ method: "GET", url: "/v2/sessions/metadata-upgrades", headers })).json().sessionIds).not.toContain(session.id);
        });
    });


    it("rejects retained Session message mode mismatches before public disclosure or use/audit mutation on both read adapters", async () => {
        const owner = await db.account.create({ data: { ...createSignedAccountContentBinding(), encryptionMode: "e2ee" } });
        const key = new Uint8Array(32).fill(9);
        const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), encryptionMode: "e2ee", metadata: privacyKit.encodeBase64(new Uint8Array(await sealSessionDataKeyBundleV0({ v: 1 }, key))), metadataLayoutVersion: 1,
            ownerMetadata: JSON.stringify({ t: "encrypted", c: "oRoBAgMEBQYHCAkKCwwNDg8QERITFBUWFxh8aC0+8+YDECLScN6uQTItPyWVR7XbQA==" }) } });
        await db.sessionMessage.create({ data: { sessionId: session.id, seq: 1, content: { t: "plain", v: { text: "Retained inconsistent plaintext" } } } });
        const lookupId = crypto.randomUUID();
        const encryptedDataKey = sealPublicShareDataKeyV1({ dataKey: key, secret: "local-fragment-secret", randomBytes: size => new Uint8Array(size).fill(5) });
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const headers = { "x-test-user-id": owner.id, ...buildAccountStoredContentCompatibilityHttpHeadersV1(CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION) };
            const created = await app.inject({ method: "POST", url: "/v1/public-shares", headers, payload: { subject: { kind: "session", id: session.id }, lookupId, encryptedDataKey, keyDerivation: "fragment_v1" } });
            expect(created.statusCode, created.body).toBe(200);
            const response = await app.inject({ method: "GET", url: `/v1/public-shares/${lookupId}/content`, headers: { host: new URL(created.json().viewerOrigin).host } });
            expect(response.statusCode, response.body).toBe(404);
            expect(response.body).not.toContain("Retained inconsistent plaintext");
            const shareId = created.json().publicShare.id;
            expect((await db.publicSessionShare.findUniqueOrThrow({ where: { id: shareId } })).useCount).toBe(0);
            expect(await db.publicShareAccessLog.count({ where: { publicShareId: shareId } })).toBe(0);
            // Same retained row through the historical route shape must share
            // the canonical projection guard, rather than becoming a bypass.
            await db.publicSessionShare.update({ where: { id: shareId }, data: { keyDerivation: "legacy_token_v1" } });
            const legacy = await app.inject({ method: "GET", url: `/v1/public-share/${lookupId}/messages`, headers });
            expect(legacy.statusCode, legacy.body).toBe(404);
            expect(legacy.body).not.toContain("Retained inconsistent plaintext");
        });
    });


    it("treats derivation transitions as rotations for the canonical primary-Team policy even when lookup hashes are unchanged", async () => {
        const owner = await db.account.create({ data: { ...createSignedAccountContentBinding(), encryptionMode: "e2ee" } });
        const team = await db.team.create({ data: { name: "No external rotations", externalSharingPolicy: "disabled" } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });
        const session = await db.session.create({ data: { accountId: owner.id, tag: crypto.randomUUID(), primaryTeamId: team.id, encryptionMode: "plain", metadata: '{"v":1}', metadataLayoutVersion: 1,
            ownerMetadata: JSON.stringify({ t: "encrypted", c: "oRoBAgMEBQYHCAkKCwwNDg8QERITFBUWFxh8aC0+8+YDECLScN6uQTItPyWVR7XbQA==" }) } });
        const lookupId = crypto.randomUUID();
        const expiresAt = new Date(Date.now() + 60_000);
        const share = await db.publicSessionShare.create({ data: { sessionId: session.id, createdByUserId: owner.id, tokenHash: createHash("sha256").update(lookupId).digest(), keyDerivation: "legacy_token_v1", maxUses: 1, useCount: 1, expiresAt } });
        await withAuthenticatedTestApp(publicShareRoutes, async app => {
            const response = await app.inject({ method: "POST", url: `/v1/sessions/${session.id}/public-share`,
                headers: { "x-test-user-id": owner.id, ...buildAccountStoredContentCompatibilityHttpHeadersV1(CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION) },
                payload: { lookupId, keyDerivation: "fragment_v1", maxUses: 1, expiresAt: expiresAt.getTime() } });
            expect(response.statusCode, response.body).toBe(403);
            expect(response.json()).toEqual({ error: "session_access_external_sharing_disabled" });
            expect(await db.publicSessionShare.findUniqueOrThrow({ where: { id: share.id } })).toMatchObject({ keyDerivation: "legacy_token_v1", useCount: 1 });
        });
    });

});
