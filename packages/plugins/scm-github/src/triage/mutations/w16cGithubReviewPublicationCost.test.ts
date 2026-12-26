import { describe, expect, it } from 'vitest';
import type { GithubApiClientV1, GithubApiResponseV1 } from '../../observations/githubApiClient.js';
import {
  formatReviewCommentPublicationMarkerV1,
  indexReviewCommentPublicationMarkersV1,
  type ReviewCommentClaimPublicationDispatchResponseV1,
  type ReviewCommentPublicationPlanV1,
} from '@happier-dev/plugin-sdk/reviews';
import {
  GITHUB_FIXTURE_OWNER,
  GITHUB_FIXTURE_REPOSITORY,
  GITHUB_FIXTURE_REPOSITORY_ID,
  GITHUB_ISSUE_RESPONSE,
  GITHUB_REPOSITORY_RESPONSE,
} from '../__fixtures__/githubResponses.js';
import { buildGithubCollisionScope } from '../identity.js';
import { createGithubRepositoryReader } from '../repositories.js';
import { publishGithubIssueComment } from './issue.js';

const ROUTE = Object.freeze({ owner: GITHUB_FIXTURE_OWNER, name: GITHUB_FIXTURE_REPOSITORY });
const COLLISION_SCOPE = buildGithubCollisionScope(GITHUB_FIXTURE_REPOSITORY_ID);
if (COLLISION_SCOPE === null) throw new Error('Invalid GitHub repository fixture ID');
const CORR_1 = 'A'.repeat(43);

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): GithubApiResponseV1 {
  return {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
    body: new TextEncoder().encode(JSON.stringify(body)),
  };
}

function issueResponse(number = 42) {
  return {
    ...GITHUB_ISSUE_RESPONSE,
    number,
    state: 'open',
    state_reason: null,
    closed_at: null,
    html_url: `https://github.com/${GITHUB_FIXTURE_OWNER}/${GITHUB_FIXTURE_REPOSITORY}/issues/${number}`,
    url: `https://api.github.com/repos/${GITHUB_FIXTURE_OWNER}/${GITHUB_FIXTURE_REPOSITORY}/issues/${number}`,
  };
}

describe('W16-C GitHub review/comment publication cost contracts', () => {
  it('publishGithubIssueComment overlaps preflight reads, uses the 201 Created response body instead of paginating issue comments, and overlaps settlement with confirm', async () => {
    const marker = formatReviewCommentPublicationMarkerV1('entry', CORR_1);
    let commentListGetCalls = 0;
    let inFlightPreflight = 0;
    let maxConcurrentPreflight = 0;
    let postSeen = false;

    const repoPayload = {
      ...GITHUB_REPOSITORY_RESPONSE,
      has_issues: true,
      allow_merge_commit: true,
      allow_squash_merge: true,
      allow_rebase_merge: true,
    };

    const handleRequest: GithubApiClientV1['request'] = async ({ url, method }) => {
      const pathname = new URL(url).pathname;
      if ((!method || method === 'GET') && pathname === `/repos/${GITHUB_FIXTURE_OWNER}/${GITHUB_FIXTURE_REPOSITORY}/issues/42`) {
        if (!postSeen) {
          inFlightPreflight += 1;
          maxConcurrentPreflight = Math.max(maxConcurrentPreflight, inFlightPreflight);
          await Promise.resolve();
          await Promise.resolve();
          inFlightPreflight -= 1;
        }
        return jsonResponse(issueResponse(42));
      }
      if ((!method || method === 'GET') && (
        pathname === `/repos/${GITHUB_FIXTURE_OWNER}/${GITHUB_FIXTURE_REPOSITORY}`
        || pathname === `/repositories/${GITHUB_FIXTURE_REPOSITORY_ID}`
      )) {
        if (!postSeen) {
          inFlightPreflight += 1;
          maxConcurrentPreflight = Math.max(maxConcurrentPreflight, inFlightPreflight);
          await Promise.resolve();
          await Promise.resolve();
          inFlightPreflight -= 1;
        }
        return jsonResponse(repoPayload);
      }
      if (method === 'POST' && pathname === `/repos/${GITHUB_FIXTURE_OWNER}/${GITHUB_FIXTURE_REPOSITORY}/issues/42/comments`) {
        postSeen = true;
        return jsonResponse({ id: 777001, body: `Looks good\n\n${marker}` }, 201);
      }
      if ((!method || method === 'GET') && pathname.endsWith('/issues/42/comments')) {
        commentListGetCalls += 1;
        return jsonResponse([{ id: 777001, body: `Looks good\n\n${marker}` }]);
      }
      throw new Error(`Unexpected request: ${method ?? 'GET'} ${url}`);
    };

    const client: GithubApiClientV1 = {
      request: handleRequest,
      requestWithoutFollowingRedirects: handleRequest,
    };

    const PLAN_ID = 'P'.repeat(43);
    const plan = {
      target: {
        providerId: 'github',
        configuredAccountId: 'acct-1',
        subtarget: null,
        entryRef: {
          sourceId: 'happier/scm-github/github-forge',
          kindId: 'issue',
          collisionScope: COLLISION_SCOPE,
          entryId: '42',
        },
      },
      baseRevision: null,
      headRevision: null,
      entries: [{
        happierCommentId: 'hc-1',
        expectedServerRevision: 1,
        body: 'Looks good',
        anchor: { kind: 'file', filePath: 'README.md' },
        snapshot: { kind: 'file' },
      }],
      verdict: null,
    } as unknown as ReviewCommentPublicationPlanV1;

    const claim = {
      publicationPlanId: PLAN_ID,
      dispatchToken: 'D'.repeat(43),
      disposition: 'dispatch',
      entries: [{ happierCommentId: 'hc-1', publicationCorrelationId: CORR_1 }],
      verdict: null,
      instructions: { entries: ['dispatch'], verdict: null },
      priorResult: null,
    } as unknown as ReviewCommentClaimPublicationDispatchResponseV1;

    const result = await publishGithubIssueComment(
      {
        localRef: { kindId: 'issue', collisionScope: COLLISION_SCOPE, entryId: '42' },
        route: ROUTE,
        publicationPlan: plan,
        claimPublicationDispatch: async () => claim,
      },
      {
        client,
        now: () => 1_760_000_000_000,
        signal: new AbortController().signal,
        repositories: createGithubRepositoryReader({ client, now: () => 1_760_000_000_000 }),
      },
    );

    expect(result).toMatchObject({ kind: 'settled' });
    if (result.kind === 'settled') {
      expect(result.publication.entries[0]?.outcome).toEqual({ kind: 'published', externalRef: '777001' });
    }
    // Before: sequential issue + repo preflight (maxConcurrentPreflight === 1) + full issue comment pagination (>= 1..50 GETs).
    // After: overlapped preflight (>= 2) + 0 issue comment list GETs!
    expect(maxConcurrentPreflight).toBeGreaterThanOrEqual(2);
    expect(commentListGetCalls).toBe(0);
  });

  it('indexes 1,000 comments once through the public SDK for batch review reconciliation', () => {
    const M = 1_000;
    const E = 50;
    const corrId = (i: number) => `G${String(i).padStart(42, '0')}`;
    let bodyReads = 0;

    const records = Array.from({ length: M }, (_, i) => {
      const marker = i < E ? `\n\n${formatReviewCommentPublicationMarkerV1('entry', corrId(i))}` : '';
      const rawBody = `Review comment ${i}${marker}`;
      return {
        providerId: String(5000 + i),
        get body() {
          bodyReads += 1;
          return rawBody;
        },
      };
    });

    const match = indexReviewCommentPublicationMarkersV1(records, row => row.providerId);
    for (let i = 0; i < E; i += 1) {
      const marker = formatReviewCommentPublicationMarkerV1('entry', corrId(i));
      expect(match(marker)).toEqual({ kind: 'unique', externalRef: String(5000 + i) });
    }
    expect(match(formatReviewCommentPublicationMarkerV1('entry', 'Z'.repeat(43)))).toEqual({ kind: 'absent' });

    // Before: E * M = 50,000 body reads + 50,000 temporary candidate objects inside entries.map.
    // After: single O(M) pass (<= M body reads total)!
    expect(bodyReads).toBe(M);
  });
});
