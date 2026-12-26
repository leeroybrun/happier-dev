import * as React from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { createDeferred } from '@/dev/testkit';
import { renderScreenWithHappierUi } from '@/dev/testkit/render/renderInCollectionLayout';
import { createPlainArtifactHttpFixture, projectArtifactBoundaryReadRow } from '@/dev/testkit/harness/artifactStoreBoundary';
import {
    createAccountTokenForTests,
    createHomeGovernanceHarness,
    installHomeGovernanceBoundaries,
    waitForHomeGovernance,
} from '@/dev/testkit/harness/homeGovernanceHarness';
import { normalizePlainArtifactRow } from '@/sync/domains/artifacts/normalizePlainArtifactRow';
import { storage } from '@/sync/domains/state/storage';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';

import { artifactViewRoute, reviewViewRoute } from '@/components/artifacts/artifactViewRoute';
import { t } from '@/text';
import { TokenStorage } from '@/auth/storage/tokenStorage';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';

const navigator = vi.hoisted(() => ({ params: {} as Record<string, string> }));
vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return { ...createExpoRouterMock().module, useLocalSearchParams: () => navigator.params };
});

const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);
installDisconnectedServerSocketBoundary();
await loadSyncSingletonForTests();
await import('@/sync/ops/actions/defaultActionExecutor');
const { ArtifactDetailScreen } = await import('@/app/(app)/artifacts/[id]');
const { ReviewDetailRoute } = await import('@/app/(app)/reviews/[id]');

afterEach(async () => { await homes.reset(); });

const detailPath = '/v1/reviews/get';

async function addReviewHome(reviewId: string, accountId: string, summary: string, active: boolean, bundledRead?: Promise<void>) {
    const serverUrl = `https://${accountId}.review-detail.test`;
    const token = createAccountTokenForTests(accountId, { currentAccount: true });
    const serverId = await homes.addHome({ name: accountId, serverUrl, accountId, credentials: { token }, active });
    const artifact = createPlainArtifactHttpFixture({
        id: reviewId, title: summary, isDecrypted: true, ownerAccountId: accountId, access: 'owner', storageMode: 'plain',
        header: { kind: 'review.v1', v: 1, reviewId, title: summary },
        body: JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'completed', startedAt: 1, finishedAt: 2,
            reviewerIds: [], runs: [], summary }] }),
        headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
    }, accountId);
    // The addressed Artifact route opens the header and body on its bound Home.
    const contentArtifact = projectArtifactBoundaryReadRow(artifact);
    homes.answer(serverId, `GET /v1/artifacts/${reviewId}`, { body: contentArtifact });
    homes.answer(serverId, `POST ${detailPath}`, { respondAfter: bundledRead, body: {
        ...(bundledRead ? { contentArtifact } : {}),
        review: { reviewId, projectSourceId: null, workflowId: null, subjectKind: 'repository', sourceKind: 'direct',
            state: 'completed', currentRoundOrdinal: 1, startedAt: 1, finishedAt: 2, createdAt: 1, updatedAt: 2,
            counts: { total: 0, needsDecision: 0 } },
        human: { reviewId, roundOrdinal: 1, requests: [], verdicts: [],
            needsYou: { reviewId, roundOrdinal: 1, reason: 'review_needs_you', needsYou: false,
                requestedVerdict: false, pendingDecisions: false, canSubmitVerdict: false } },
    } });
    homes.answer(serverId, 'GET /v1/reviews/comments', { body: { items: [], cursor: null } });
    return { serverId, serverUrl, accountId, summary, token, artifact };
}


function navigateToReview(id: string, serverId?: string) {
    const url = new URL(artifactViewRoute(id, serverId === undefined ? undefined : { serverId }), 'https://app.test');
    navigator.params = { id: decodeURIComponent(url.pathname.split('/').at(-1)!), ...Object.fromEntries(url.searchParams) };
}

it('recovers the addressed Home from a device credential read failure and keeps the default Review on the active Home', async () => {
    const id = 'release-review';
    const active = await addReviewHome(id, 'alice', 'Active Home round', true);
    const addressed = await addReviewHome(id, 'bea', 'Addressed Home round', false);
    const previous = storage.getState();
    storage.setState({ profileScope: { serverId: active.serverId, accountId: active.accountId } });
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
    const readCredential = TokenStorage.getCredentialsForServerUrl.bind(TokenStorage);
    let unreadable = true;
    const reader = vi.spyOn(TokenStorage, 'getCredentialsForServerUrl').mockImplementation(async (url, options) => {
        if (unreadable && url === addressed.serverUrl && options?.storageReadFailure === 'surface') throw new Error('device credential read failed');
        return readCredential(url, options);
    });
    const artifactPath = `/v1/artifacts/${id}`;
    navigateToReview(id, addressed.serverId);
    let screen = await renderScreenWithHappierUi(<ArtifactDetailScreen />);
    try {
        await waitForHomeGovernance(() => expect(screen.findByTestId('addressed-artifact-home-unavailable')).not.toBeNull());
        expect(homes.requestsFor(artifactPath)).toEqual([]);
        expect(homes.requestsFor(detailPath)).toEqual([]);
        unreadable = false;
        await screen.pressByTestIdAsync('addressed-artifact-home-unavailable-action');
        await waitForHomeGovernance(() => expect(homes.requestsFor(artifactPath)[0]).toMatchObject({
            method: 'GET', serverId: addressed.serverId, token: addressed.token,
        }));
        await waitForHomeGovernance(() => expect(homes.requestsFor(detailPath)[0]).toMatchObject({
            method: 'POST', serverId: addressed.serverId, token: addressed.token, input: { reviewId: id },
        }));
        await waitForHomeGovernance(() => expect(screen.findHostByTestId('review-detail:facts')?.children).toContain(addressed.summary));
        await screen.unmount();
        // The default route opens a cached Artifact. Use the same plain-row opener as Artifact sync.
        storage.getState().applyArtifacts([{ ...normalizePlainArtifactRow(active.artifact), sourceServerId: active.serverId }]);
        navigateToReview(id);
        screen = await renderScreenWithHappierUi(<ArtifactDetailScreen />);
        await waitForHomeGovernance(() => expect(homes.requestsFor(detailPath).some(request =>
            request.serverId === active.serverId && request.token === active.token)).toBe(true));
        await waitForHomeGovernance(() => expect(screen.findHostByTestId('review-detail:facts')?.children).toContain(active.summary));
    } finally {
        reader.mockRestore();
        await screen.unmount();
        storage.setState({ profileScope: previous.profileScope, artifacts: previous.artifacts });
    }
});


it('says why a teammate with Home-managed storage cannot open an encrypted shared Review', async () => {
    const id = 'waiting-review';
    const home = await addReviewHome(id, 'bea', 'Team round', true);
    // The Home refuses the content it holds no key for and answers the Review's row as locked.
    const { header: _header, body: _body, dataEncryptionKey: _key, ...row } = projectArtifactBoundaryReadRow(home.artifact);
    homes.answer(home.serverId, `GET /v1/artifacts/${id}`, { status: 409, body: { error: 'artifact_content_unavailable' } });
    homes.answer(home.serverId, 'POST /v1/artifacts/read', { body: { projection: 'headers', items: [{ artifactId: id, ok: true,
        artifact: { ...row, ownerAccountId: 'ann', access: 'view', encryptionMode: 'e2ee',
            availability: { kind: 'locked', reason: 'encryption_material_unavailable' } } }] } });
    const sealed = { t: 'encrypted' as const, c: 'c2VhbGVk' };
    homes.answer(home.serverId, `POST ${detailPath}`, { body: {
        review: { reviewId: id, projectSourceId: null, workflowId: null, subjectKind: 'repository', sourceKind: 'direct',
            state: 'completed', currentRoundOrdinal: 1, startedAt: 1, finishedAt: 2, createdAt: 1, updatedAt: 2,
            counts: { total: 0, needsDecision: 0 } },
        // Another teammate already answered: their words are sealed with the same key.
        human: { reviewId: id, roundOrdinal: 1, requests: [],
            verdicts: [{ roundOrdinal: 1, accountId: 'cat', verdict: 'approve', revision: 1, submittedAt: 2, content: sealed }],
            needsYou: { reviewId: id, roundOrdinal: 1, reason: 'review_needs_you', needsYou: false,
                requestedVerdict: false, pendingDecisions: false, canSubmitVerdict: false } },
    } });
    const previous = storage.getState();
    storage.setState({ profileScope: { serverId: home.serverId, accountId: home.accountId } });
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
    navigator.params = { id, serverId: home.serverId };
    const screen = await renderScreenWithHappierUi(<ReviewDetailRoute />);
    try {
        await waitForHomeGovernance(() => expect(screen.findByTestId('review-detail:failed')).not.toBeNull());
        expect(screen.getTextContent()).toContain(t('artifacts.browser.locked.plainTitle'));
        expect(screen.getTextContent()).toContain(t('artifacts.browser.locked.plainBody'));
        expect(screen.getTextContent()).not.toContain(t('common.error'));
    } finally {
        await screen.unmount();
        storage.setState({ profileScope: previous.profileScope, artifacts: previous.artifacts });
    }
});

it('opens a cold Review link in its named Home with one bundled detail and a parallel comments read', async () => {
    const id = 'cold-review-link';
    const active = await addReviewHome(id, 'alice', 'Current Home round', true);
    const finishDetail = createDeferred<void>();
    const addressed = await addReviewHome(id, 'bea', 'Linked Home round', false, finishDetail.promise);
    const previous = storage.getState();
    storage.setState({ profileScope: { serverId: active.serverId, accountId: active.accountId } });
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
    // This is the external URL's route parameter, read via the navigation boundary.
    const url = new URL(reviewViewRoute(id, { serverId: addressed.serverId }), 'https://app.test');
    navigator.params = { id: decodeURIComponent(url.pathname.split('/').at(-1)!), ...Object.fromEntries(url.searchParams) };
    const screen = await renderScreenWithHappierUi(<ReviewDetailRoute />);
    const getReads = () => homes.requests.filter(request => request.path.split('?')[0] === detailPath);
    const bodyReads = () => [...homes.requestsFor(`/v1/artifacts/${id}`), ...homes.requestsFor('/v1/artifacts/read')];
    const commentReads = () => homes.requests.filter(request => request.path.split('?')[0] === '/v1/reviews/comments');
    try {
        await waitForHomeGovernance(() => expect([...getReads(), ...bodyReads()]).not.toHaveLength(0));
        expect(bodyReads()).toEqual([]);
        expect(getReads()).toMatchObject([{ method: 'POST', path: `${detailPath}?includeContentArtifact=true`,
            serverId: addressed.serverId, token: addressed.token, input: { reviewId: id } }]);
        await waitForHomeGovernance(() => expect(commentReads()).toMatchObject([{ serverId: addressed.serverId, token: addressed.token }]));
        finishDetail.resolve();
        await waitForHomeGovernance(() => expect(screen.findHostByTestId('review-detail:facts')?.children).toContain(addressed.summary));
        expect(bodyReads()).toEqual([]);
        expect(getReads()).toHaveLength(1);
        expect(commentReads()).toHaveLength(1);
    } finally {
        finishDetail.resolve();
        await screen.unmount();
        storage.setState({ profileScope: previous.profileScope, artifacts: previous.artifacts });
    }
});

it('asks for the sign-in of the Team that shares the Review instead of saying it is missing', async () => {
    const id = 'team-review';
    const home = await addReviewHome(id, 'alice', 'Team round', true);
    homes.answer(home.serverId, `POST ${detailPath}`, { status: 404, body: { error: 'review_not_found', signInTeamId: 'design-team' } });
    const previous = storage.getState();
    storage.setState({ profileScope: { serverId: home.serverId, accountId: home.accountId } });
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
    navigator.params = { id, serverId: home.serverId };
    const screen = await renderScreenWithHappierUi(<ReviewDetailRoute />);
    try {
        await waitForHomeGovernance(() => expect(screen.findByTestId('review-detail:failed')).not.toBeNull());
        expect(screen.findByTestId('review-detail:failed-action')).not.toBeNull();
        expect(screen.getTextContent()).toContain(t('teams.entry.ssoRequiredTitle'));
    } finally {
        await screen.unmount();
        storage.setState({ profileScope: previous.profileScope, artifacts: previous.artifacts });
    }
});
