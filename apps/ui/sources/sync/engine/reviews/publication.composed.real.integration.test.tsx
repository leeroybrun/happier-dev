import * as React from 'react';
import { randomBytes, randomUUID } from 'node:crypto';
import nacl from 'tweetnacl';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Server } from 'socket.io';
import { createReviewRecordPortV1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { ReviewListRequestV1Schema, ReviewWorkflowHistoryRequestV1Schema } from '@happier-dev/protocol/reviews/reviewListV1';
import { ReviewCommentCreateResponseV1Schema, ReviewCommentTransitionResponseV1Schema } from '@happier-dev/protocol/reviews/comments/actions';
import { buildReviewTriageTransitionRequestV1 } from '@happier-dev/protocol/reviews/comments/triageTransition';
import { deriveArtifactStoredKindV1, resolveArtifactDataKeyPurposeV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { ArtifactReadBatchHttpInputV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { createReviewFindingIdentityV1, createReviewFindingMessageHashV1 } from '@happier-dev/protocol/reviews/comments/findingIdentity';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { projectVerifiedOtherResourceRecipientV1, sealAccountRecipientDataKey } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { sealSessionDataKeyBundleV0 } from '@happier-dev/protocol/crypto/sessionDataKeyBundleWebCrypto';
import { StoredJsonContentEnvelopeSchema } from '@happier-dev/protocol/storage/storedJsonContentEnvelope';
import { createSessionFilesViewFixture, installSessionFilesViewBoundaries, prepareSessionFilesViewTestkit } from '@/components/sessions/files/views/sessionFilesViewTestkit';
import { allowRealServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { reportCollectionLayout } from '@/dev/testkit/harness/collectionLayoutHarness';
import { standardCleanup } from '@/dev/testkit';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import type { DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import { readReviewRunComments } from '@/sync/domains/reviews/comments/reviewRunComments';
import { subscribeHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { observeReviewList } from './list';
import { observeReviewHistory } from './history';
import { getReviewListSnapshot, reviewListKey } from '@/sync/store/domains/reviews/list';
import { getReviewHistorySnapshot, reviewHistoryKey } from '@/sync/store/domains/reviews/history';
import { createAccountTokenForTests, createLightSqliteHarness, type LightSqliteHarness } from '../../../../../server/sources/testkit/lightSqliteHarness';
import { db } from '../../../../../server/sources/storage/db';
import { makeShareEligibleForTest } from '../../../../../server/sources/testkit/shareEligibility.testkit';
import { createAuthenticatedTestApp } from '../../../../../server/sources/app/api/testkit/sqliteFastify';
import { artifactsRoutes } from '../../../../../server/sources/app/api/routes/artifacts/artifactsRoutes';
import { registerAccountEncryptionRoutes } from '../../../../../server/sources/app/api/routes/account/registerAccountEncryptionRoutes';
import { registerAccountSettingsRoutes } from '../../../../../server/sources/app/api/routes/account/registerAccountSettingsRoutes';
import { registerProjectAccountRowRoutes } from '../../../../../server/sources/app/api/routes/projects/registerProjectAccountRowRoutes';
import { kvRoutes } from '../../../../../server/sources/app/api/routes/kv/kvRoutes';
import { changesRoutes } from '../../../../../server/sources/app/api/routes/changes/changesRoutes';
import { registerSessionListingRoutes } from '../../../../../server/sources/app/api/routes/session/registerSessionListingRoutes';
import { registerSessionReadBatchRoute } from '../../../../../server/sources/app/api/routes/session/registerSessionReadBatchRoute';
import { registerReviewReadRoutes } from '../../../../../server/sources/app/reviews/readRoutes';
import { registerReviewCommentRoutes } from '../../../../../server/sources/app/reviews/comments/routes';
import { createArtifact } from '../../../../../server/sources/app/artifacts/artifactWriteService';
import { createSignedAccountContentBinding, enrollE2eeFixtureAccount } from '../../../../../server/sources/testkit/accountEncryption';
import { getOrCreateServerIdentityId } from '../../../../../server/sources/app/serverIdentity/serverIdentity';
import { startSocket } from '../../../../../server/sources/app/api/socket';
import { createCliReviewCommentActionExecutorFromCredentials } from '../../../../../cli/src/agent/reviews/comments/executor';
import { runWithServerHttpBaseUrl } from '../../../../../cli/src/api/client/serverHttpBaseUrl';

// Reuse the mounted Review testkit's native/Expo presentation boundaries. This
// Home opts into its real loopback socket; authentication and change ingress stay real.
installSessionFilesViewBoundaries({ platformOS: 'web', reactNativeOverrides: {
    useWindowDimensions: () => ({ width: 1440, height: 1000, scale: 1, fontScale: 1 }),
} });
await prepareSessionFilesViewTestkit();
let database: LightSqliteHarness;
let app: ReturnType<typeof createAuthenticatedTestApp>;
let origin: string;
let realSocket: ReturnType<typeof allowRealServerSocketBoundary>;
beforeAll(async () => { database = await createLightSqliteHarness({ tempDirPrefix: 'happier-review-publication-', initAuth: true,
    initEncrypt: true, env: { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', AUTH_REQUIRED_LOGIN_PROVIDERS: '', HAPPIER_SOCKET_ADAPTER: 'memory' } });
    app = createAuthenticatedTestApp({ authentication: 'real' });
    artifactsRoutes(app); registerReviewReadRoutes(app); registerReviewCommentRoutes(app); registerAccountEncryptionRoutes(app); registerAccountSettingsRoutes(app); registerProjectAccountRowRoutes(app);
    changesRoutes(app); kvRoutes(app); registerSessionListingRoutes(app); registerSessionReadBatchRoute(app); startSocket(app);
    origin = await app.listen({ host: '127.0.0.1', port: 0 });
    realSocket = allowRealServerSocketBoundary(origin);
}, 120_000);
afterAll(async () => { standardCleanup(); realSocket?.dispose(); await app?.close(); await database?.close(); });

it('delivers another Account decision to mounted plain and encrypted Review views without reading unrelated bodies', async () => {
    for (const mode of ['plain', 'e2ee'] as const) {
        const createReviewAccount = async () => {
            if (mode === 'plain') {
                const { id } = await db.account.create({ data: { encryptionMode: 'plain' } });
                return { id, encryption: null, recipient: null };
            }
            const keys = nacl.box.keyPair();
            const recoverySecret = randomBytes(32);
            const { id } = await db.account.create({ data: { encryptionMode: 'e2ee',
                ...createSignedAccountContentBinding(keys.publicKey, nacl.sign.keyPair.fromSeed(recoverySecret)) } });
            const { binding } = await enrollE2eeFixtureAccount(id, recoverySecret);
            return {
                id,
                encryption: { type: 'dataKey' as const, publicKey: keys.publicKey, machineKey: keys.secretKey,
                    contentRoot: deriveAccountContentRootV2(recoverySecret) },
                recipient: projectVerifiedOtherResourceRecipientV1(binding),
            };
        };
        const owner = await createReviewAccount();
        const editor = await createReviewAccount();
        await makeShareEligibleForTest(owner.id, [editor.id]);
        const token = await createAccountTokenForTests(owner.id, { kind: 'account', authority: 'present_user' });
        const editorToken = await createAccountTokenForTests(editor.id, { kind: 'account', authority: 'present_user' });
        const requests: Array<{ path: string; url: URL; method: string; body: unknown }> = [];
        const fixture = await createSessionFilesViewFixture({ serverUrl: origin, accountId: owner.id,
            credentials: owner.encryption ? { token, encryption: {
                publicKey: Buffer.from(owner.encryption.publicKey).toString('base64'),
                machineKey: Buffer.from(owner.encryption.machineKey).toString('base64'),
                contentRoot: Buffer.from(owner.encryption.contentRoot).toString('base64'),
            } } : { token },
            serverIdentityId: await getOrCreateServerIdentityId(), machine: null,
            request: async (url, init) => {
                const address = new URL(String(url));
                const path = address.pathname;
                if (path.startsWith('/v1/reviews/') || path.startsWith('/v1/artifacts') || path.startsWith('/v1/account/encryption') || path.startsWith('/v1/account/project-rows') || path === '/v2/account/settings'
                    || path.startsWith('/v1/kv') || path.startsWith('/v2/sessions') || path === '/v2/cursor' || path === '/v2/changes') {
                    requests.push({ path, url: address, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
                    return fetch(url, init);
                }
                return undefined;
            } });
        const context = await captureLazyActionAccountContext(fixture.scope.serverId);
        const scope = context.accountLifetime.scope;
        const records = createReviewRecordPortV1(context.homeHubArtifactTransport);
        const execute = createFrontDoorActionExecute();
        // History uses Review id to break ties in persisted creation timestamps.
        const reviewIdSuffix = randomUUID().slice(1);
        const reviewId = `0${reviewIdSuffix}`;
        const currentHuntReviewId = `1${reviewIdSuffix}`;
        const otherReviewId = randomUUID();
        const projectSourceId = randomUUID();
        const workflowId = randomUUID();
        const otherProjectSourceId = randomUUID();
        const otherWorkflowId = randomUUID();
        const releaseQueries: Array<() => void> = [];
        let screen: Awaited<ReturnType<typeof fixture.render>> | undefined;
        try {
            await db.projectSource.createMany({ data: [projectSourceId, otherProjectSourceId].map((id) => ({
                id, name: 'Review publication source', createdByAccountId: owner.id,
                owner: { kind: 'account', accountId: owner.id }, audience: [], attachments: [],
            })) });
            const { reviewRound: round } = await records.start({ reviewId, title: 'Shared decision publication', subjectKind: 'repository',
                sourceKind: 'direct', projectSourceId, workflowId, reviewerIds: [], startedAt: Date.now() });
            await records.settle({ ...round, outcome: 'completed', finishedAt: Date.now(), runs: [] });
            const shared = await execute('artifact.access.grants.set', { artifactId: reviewId,
                principal: { kind: 'account', accountId: editor.id }, accessLevel: 'edit' }, { surface: 'ui' });
            expect(shared, shared.ok ? undefined : shared.errorCode).toMatchObject({ ok: true, result: { changed: true } });
            if (mode === 'e2ee') {
                expect(await db.artifactKeyEnvelope.count({ where: { artifactId: reviewId, recipientAccountId: editor.id } }),
                    'Encrypted Review share prepares the editor envelope').toBe(1);
            }
            const createFinding = async (title: string) => {
                const path = `${title}.ts`;
                const fingerprint = { normalizedMessageHash: createReviewFindingMessageHashV1(title) };
                const response = await execute('reviews.comments.create', { reviewId, body: title,
                    finding: { id: title, title, summary: title, severity: 'high', category: 'correctness' },
                    findingIdentity: createReviewFindingIdentityV1({ title, path, fingerprint }), fingerprint,
                    anchor: { kind: 'file', filePath: path }, snapshot: { kind: 'none', capturedAt: 1 },
                    authorIntent: 'open', clientMutationId: randomUUID() }, { surface: 'ui' });
                if (!response.ok) throw new Error(response.error);
                return ReviewCommentCreateResponseV1Schema.parse(response.result).comment;
            };
            const changed = await createFinding('Affected finding');
            const sibling = await createFinding('Unchanged sibling');
            for (const [id, sourceId, huntId] of [
                [currentHuntReviewId, projectSourceId, workflowId],
                [otherReviewId, otherProjectSourceId, otherWorkflowId],
            ]) {
                const { reviewRound } = await records.start({ reviewId: id, title: 'Review history control', subjectKind: 'repository',
                    sourceKind: 'direct', projectSourceId: sourceId, workflowId: huntId, reviewerIds: [], startedAt: Date.now() });
                await records.settle({ ...reviewRound, outcome: 'completed', finishedAt: Date.now(), runs: [] });
            }
            const retained = await db.reviewComment.findUniqueOrThrow({ where: { id: changed.id }, select: { bodyEnvelopeJson: true } });
            expect(StoredJsonContentEnvelopeSchema.parse(JSON.parse(retained.bodyEnvelopeJson)).t).toBe(mode === 'plain' ? 'plain' : 'encrypted');
            const row = await context.homeHubArtifactTransport.read(reviewId);
            if (!row) throw new Error('Created Review unavailable');
            expect(row.storageMode).toBe(mode);
            const artifact: DecryptedArtifact = { id: reviewId, sourceServerId: fixture.scope.serverId,
                title: 'Shared decision publication', isDecrypted: true, header: row.header, body: row.body,
                ownerAccountId: owner.id, access: 'owner', storageMode: mode, headerVersion: row.revision.headerVersion,
                bodyVersion: row.revision.bodyVersion, seq: 1, createdAt: 1, updatedAt: 1 };
            const { ReviewDetailHost } = await import('@/components/reviews/detail/ReviewDetailHost');
            const { ReviewsListHost } = await import('@/components/reviews/ReviewsListHost');
            const { PluginSurfaceFocusEligibilityProvider } = await import('@/components/ui/presentation/PluginSurfaceFocusEligibility');
            const { View } = await import('react-native');
            const { t } = await import('@/text');
            screen = await fixture.render(<PluginSurfaceFocusEligibilityProvider active presentationActive>
                <View testID="mounted-review-list"><ReviewsListHost surface="hub" /></View>
                <View testID="mounted-review-detail"><ReviewDetailHost artifact={artifact} bodyState="ready" onRetry={() => {}} /></View>
            </PluginSurfaceFocusEligibilityProvider>);
            const textOf = (testID: string) => screen!.findByTestId(testID)!.findAll(child => typeof child.type === 'string')
                .flatMap(child => child.children).filter((child): child is string => typeof child === 'string').join('');
            await vi.waitFor(() => expect(screen!.findByTestId('reviews:home')).not.toBeNull());
            await reportCollectionLayout(screen, 'reviews:home');
            const projectList = { limit: 1, projectSourceId };
            const otherList = { limit: 1, projectSourceId: otherProjectSourceId };
            const sameHistory = { reviewId: currentHuntReviewId, workflowId };
            const otherHistory = { reviewId: otherReviewId, workflowId: otherWorkflowId };
            releaseQueries.push(observeReviewList(scope, projectList), observeReviewList(scope, otherList),
                observeReviewHistory(scope, sameHistory), observeReviewHistory(scope, otherHistory));
            await vi.waitFor(() => {
                expect(getReviewListSnapshot(reviewListKey(scope, projectList)).items?.map(item => item.reviewId))
                    .toEqual([currentHuntReviewId]);
                expect(getReviewListSnapshot(reviewListKey(scope, otherList)).items?.map(item => item.reviewId))
                    .toEqual([otherReviewId]);
                expect(getReviewHistorySnapshot(reviewHistoryKey(scope, sameHistory)).data).toMatchObject({
                    previousReviewId: reviewId, items: expect.arrayContaining([expect.objectContaining({ openReviewCount: 1 })]),
                });
                expect(getReviewHistorySnapshot(reviewHistoryKey(scope, otherHistory)).data).toEqual({ previousReviewId: null, items: [] });
            });
            await vi.waitFor(() => {
                for (const consumer of ['mounted-review-list', 'mounted-review-detail']) {
                    expect(textOf(consumer)).toContain(t('reviewWalkthrough.detail.glanceToDecide', { count: 2 }));
                }
                expect(readReviewRunComments({ scope, reviewId }).comments).toHaveLength(2);
            });
            const ioServer = app.machineDaemonPresence;
            if (!(ioServer instanceof Server)) throw new Error('Production socket server unavailable');
            await vi.waitFor(() => expect([...ioServer.sockets.sockets.values()].some(socket =>
                socket.rooms.has(`account-stored-content-v3:${owner.id}`))).toBe(true));
            const { sync } = await import('@/sync/syncEngine');
            await vi.waitFor(() => expect(sync.readAppliedAccountChangesCursor(scope.serverId, owner.id)).toBeDefined());
            await vi.dynamicImportSettled();
            const beforeUnrelated = requests.length;
            const unrelatedIds: string[] = Array.from({ length: 20 }, () => randomUUID());
            const consumed = new Set<string>();
            const release = subscribeHomeAccountChange(event => {
                if (event.serverId === scope.serverId && event.feedPageConsumed) {
                    for (const id of event.entityIds ?? []) consumed.add(id);
                }
            }, { serverIds: [scope.serverId] });
            try {
                for (const [index, artifactId] of unrelatedIds.entries()) {
                    const key = randomBytes(32);
                    const encode = async (value: unknown) => mode === 'plain' ? Buffer.from(encodePlainArtifactStoredContent(value), 'base64')
                        : Buffer.from(await sealSessionDataKeyBundleV0(value, key));
                    const sealedOwnerKey = owner.recipient ? await sealAccountRecipientDataKey({
                        recipient: { kind: 'other', recipient: owner.recipient },
                        purpose: resolveArtifactDataKeyPurposeV1('doc.v1'), dataKey: key, randomBytes,
                    }) : null;
                    expect(await createArtifact({ actorUserId: owner.id, artifactId,
                        kind: deriveArtifactStoredKindV1({ kind: 'doc.v1' }),
                        header: await encode({ kind: 'doc.v1', title: `Unrelated ${index}` }), body: await encode({ body: '' }),
                        ...(sealedOwnerKey ? { expectedOwnerContentPublicKeyFingerprint: sealedOwnerKey.recipientContentPublicKeyFingerprint } : {}),
                        dataEncryptionKey: Buffer.from(sealedOwnerKey?.encryptedDataKey ?? ARTIFACT_PLAIN_DATA_KEY_MARKER, 'base64'),
                    })).toMatchObject({ ok: true });
                }
                await vi.waitFor(() => expect(unrelatedIds.filter(id => consumed.has(id))).toHaveLength(unrelatedIds.length));
            } finally { release(); }
            await vi.dynamicImportSettled();
            const unrelatedReads = requests.slice(beforeUnrelated);
            expect(unrelatedReads.filter(request => request.path.startsWith('/v1/reviews/'))).toEqual([]);
            // Generic sync materializes the new documents' headers. Neither Review
            // bodies nor finding/sibling bodies belong to that unrelated demand.
            for (const request of unrelatedReads.filter(request => request.path.startsWith('/v1/artifacts'))) {
                expect(request.path).toBe('/v1/artifacts/read');
                const batch = ArtifactReadBatchHttpInputV1Schema.parse(request.body);
                expect(batch.projection).toBe('headers');
                expect(batch.artifactIds.every(id => unrelatedIds.includes(id))).toBe(true);
            }
            const beforeDecision = requests.length;
            const decision = buildReviewTriageTransitionRequestV1({ comment: changed, decision: 'reject', clientMutationId: randomUUID() });
            const editorExecute = createCliReviewCommentActionExecutorFromCredentials({ credentials: {
                token: editorToken, encryption: editor.encryption,
            } });
            const result = await runWithServerHttpBaseUrl(origin, () => editorExecute('reviews.comments.transition', decision));
            expect(ReviewCommentTransitionResponseV1Schema.parse(result)).toMatchObject({ comment: { id: changed.id, state: 'dismissed', serverRevision: 2 } });
            await vi.waitFor(() => {
                expect(readReviewRunComments({ scope, reviewId }).comments.find(comment => comment.id === changed.id))
                    .toMatchObject({ state: 'dismissed', reviewTriageStatus: 'reject', serverRevision: 2 });
                for (const consumer of ['mounted-review-list', 'mounted-review-detail']) {
                    expect(textOf(consumer)).toContain(t('reviewWalkthrough.detail.glanceToDecide', { count: 1 }));
                }
            });
            await vi.waitFor(() => expect(getReviewHistorySnapshot(reviewHistoryKey(scope, sameHistory)).data)
                .toMatchObject({ items: expect.arrayContaining([
                    expect.objectContaining({ findingIdentity: changed.findingIdentity, openReviewCount: 0 }),
                ]) }));
            await vi.dynamicImportSettled();
            const decisionReads = requests.slice(beforeDecision);
            const historyReads = decisionReads.filter(request => request.path === '/v1/reviews/history/list')
                .map(request => ReviewWorkflowHistoryRequestV1Schema.parse(request.body));
            const listReads = decisionReads.filter(request => request.path === '/v1/reviews/list')
                .map(request => ReviewListRequestV1Schema.parse(request.body));
            expect({
                otherHistory: historyReads.filter(input => input.workflowId === otherWorkflowId).length,
                otherProject: listReads.filter(input => input.projectSourceId === otherProjectSourceId).length,
            }).toEqual({ otherHistory: 0, otherProject: 0 });
            expect(historyReads).toHaveLength(2);
            expect(historyReads).toEqual(expect.arrayContaining([{ reviewId, workflowId }, sameHistory]));
            expect(listReads.filter(input => input.projectSourceId === projectSourceId)).toHaveLength(1);
            expect(listReads).toHaveLength(2);
            expect(decisionReads.filter(request => request.path === `/v1/reviews/comments/${changed.id}`)).toHaveLength(1);
            expect(decisionReads.filter(request => request.path === `/v1/reviews/comments/${sibling.id}`)).toEqual([]);
            expect(decisionReads.filter(request => request.path === '/v1/reviews/comments')).toEqual([]);
            // When the targeted comment needs to open a resource, it can read
            // only its own Review once. A warm resource can avoid that read.
            const bodyReads = decisionReads.filter(request => {
                if (request.path === '/v1/artifacts/read') {
                    return ArtifactReadBatchHttpInputV1Schema.parse(request.body).projection !== 'headers';
                }
                return request.method === 'GET' && (/^\/v1\/artifacts\/[^/]+$/.test(request.path)
                    || request.path === '/v1/artifacts' && request.url.searchParams.get('includeBody') === 'true');
            });
            const bodyIds = bodyReads.flatMap(request => request.path === '/v1/artifacts/read'
                ? ArtifactReadBatchHttpInputV1Schema.parse(request.body).artifactIds
                : [decodeURIComponent(request.path.slice('/v1/artifacts/'.length))]);
            expect(bodyIds.filter(id => id !== reviewId)).toEqual([]);
            expect(bodyIds.length).toBeLessThanOrEqual(1);
            expect(decisionReads.filter(request => request.path === '/v1/reviews/get')).toHaveLength(1);
        } finally {
            releaseQueries.forEach(release => release());
            await screen?.unmount(); context.dispose(); standardCleanup(); await fixture.dispose();
        }
    }
});
