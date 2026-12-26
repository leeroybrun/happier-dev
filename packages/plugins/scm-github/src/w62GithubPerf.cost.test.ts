import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConversationResolvedEndpointV1 } from '@happier-dev/channels-protocol/v1';

import { formatReleaseDayV1 } from './ui/releases/ReleaseStory.js';
import { pollGithubIssueCommentsForChannels } from './observations/githubIssueCommentPollRuntime.js';
import { collectGithubPullRequestUpdates } from './observations/githubPullRequestUpdates.js';
import type { GithubApiClientV1, GithubApiResponseV1 } from './observations/githubApiClient.js';

const ORIGINAL_DTF = Intl.DateTimeFormat;

afterEach(() => {
  Object.defineProperty(Intl, 'DateTimeFormat', {
    value: ORIGINAL_DTF,
    writable: true,
    configurable: true,
  });
  vi.restoreAllMocks();
});

describe('W62 scm-github perf cost contracts', () => {
  it('caches Intl.DateTimeFormat across repeated formatReleaseDayV1 calls and invalidates on constructor swap', () => {
    let constructions = 0;
    const SpyDtf = function (
      this: unknown,
      locales?: string | string[],
      options?: Intl.DateTimeFormatOptions,
    ) {
      constructions += 1;
      return new ORIGINAL_DTF(locales, options);
    } as unknown as typeof Intl.DateTimeFormat;
    Object.defineProperty(Intl, 'DateTimeFormat', {
      value: SpyDtf,
      writable: true,
      configurable: true,
    });

    const now = Date.UTC(2026, 6, 15, 18, 0, 0);
    const sameDayIso = new Date(now - 3_600_000).toISOString();
    const weekIso = new Date(now - 3 * 86_400_000).toISOString();
    const sameYearIso = new Date(now - 45 * 86_400_000).toISOString();
    const priorYearIso = new Date(Date.UTC(2025, 2, 10, 12, 0, 0)).toISOString();

    for (let i = 0; i < 25; i += 1) {
      expect(formatReleaseDayV1(sameDayIso, 'en-US', now)).toBe(
        new ORIGINAL_DTF('en-US', { hour: 'numeric', minute: '2-digit' }).format(Date.parse(sameDayIso)),
      );
      expect(formatReleaseDayV1(weekIso, 'en-US', now)).toBe(
        new ORIGINAL_DTF('en-US', { weekday: 'long' }).format(Date.parse(weekIso)),
      );
      expect(formatReleaseDayV1(sameYearIso, 'en-US', now)).toBe(
        new ORIGINAL_DTF('en-US', { month: 'short', day: 'numeric' }).format(Date.parse(sameYearIso)),
      );
      expect(formatReleaseDayV1(priorYearIso, 'en-US', now)).toBe(
        new ORIGINAL_DTF('en-US', { year: 'numeric', month: 'short', day: 'numeric' }).format(Date.parse(priorYearIso)),
      );
    }
    expect(constructions).toBeLessThanOrEqual(4);

    // Constructor identity swap must invalidate cache cleanly (Hermes/mock safety)
    let swappedConstructions = 0;
    const SwappedDtf = function (
      this: unknown,
      locales?: string | string[],
      options?: Intl.DateTimeFormatOptions,
    ) {
      swappedConstructions += 1;
      return new ORIGINAL_DTF(locales, options);
    } as unknown as typeof Intl.DateTimeFormat;
    Object.defineProperty(Intl, 'DateTimeFormat', {
      value: SwappedDtf,
      writable: true,
      configurable: true,
    });
    expect(formatReleaseDayV1(sameDayIso, 'en-US', now)).toBeTruthy();
    expect(swappedConstructions).toBe(1);

    // Null/invalid inputs stay null
    expect(formatReleaseDayV1(null, 'en-US', now)).toBeNull();
    expect(formatReleaseDayV1('not-a-date', 'en-US', now)).toBeNull();
  });

  it('parses comment timestamps O(n) rather than O(n log n) when sorting polled issue comments', async () => {
    const config = {
      v: 1 as const,
      repository: {
        v: 1 as const,
        repositoryId: '77',
        owner: 'acme',
        name: 'widgets',
        nameWithOwner: 'acme/widgets',
      },
      integrationPrincipal: { id: '99', label: 'happier-bot' },
    };
    const count = 100;
    const baseMs = Date.UTC(2026, 7, 10, 12, 0, 0);
    const comments = Array.from({ length: count }, (_, idx) => {
      // Reverse order exercises comparator invocations in sortComments
      const ts = new Date(baseMs + (count - idx) * 1000).toISOString();
      return {
        id: 1000 + idx,
        body: `comment ${idx}`,
        created_at: ts,
        updated_at: ts,
        html_url: `https://github.com/acme/widgets/issues/42#issuecomment-${1000 + idx}`,
        issue_url: 'https://api.github.com/repos/acme/widgets/issues/42',
        user: { id: 500, login: 'alice', type: 'User' },
      };
    });
    const body = new TextEncoder().encode(JSON.stringify(comments));
    const response: GithubApiResponseV1 = Object.freeze({
      status: 200,
      headers: Object.freeze({
        'x-ratelimit-remaining': '5000',
        'x-ratelimit-reset': String(Math.floor(Date.now() / 1_000) + 3_600),
      }),
      body,
    });
    const client: GithubApiClientV1 = {
      request: async () => response,
      requestWithoutFollowingRedirects: async () => {
        throw new Error('unused');
      },
    };

    const parseSpy = vi.spyOn(Date, 'parse');
    const result = await pollGithubIssueCommentsForChannels({
      client,
      config,
      connectionId: 'conn-1',
      providerConnectionKey: 'github:repository:77',
      checkpoint: null,
      limit: 100,
      signal: new AbortController().signal,
      nowMs: baseMs,
    });
    expect(result.kind).toBe('checkpointOnly');
    // Pre-fix: sortComments calls Date.parse on both sides per comparison (~1,000+ parses for 100 items).
    // Post-fix: O(n) parses (<= 350 across decoding + sorting).
    expect(parseSpy.mock.calls.length).toBeLessThanOrEqual(350);
  });

  it('hoists previous.inlineAt parsing out of the inline comment event loop', async () => {
    const config = {
      v: 1 as const,
      repository: {
        v: 1 as const,
        repositoryId: '77',
        owner: 'acme',
        name: 'widgets',
        nameWithOwner: 'acme/widgets',
      },
      integrationPrincipal: { id: '99', label: 'happier-bot' },
    };
    const prevInlineAt = '2026-08-10T12:00:00.000Z';
    const inlineRows = Array.from({ length: 80 }, (_, idx) => ({
      id: 2000 + idx,
      body: `inline ${idx}`,
      updated_at: new Date(Date.UTC(2026, 7, 10, 12, 1, idx)).toISOString(),
      path: 'src/index.ts',
      line: idx + 1,
      diff_hunk: '@@ -1,1 +1,1 @@',
      html_url: `https://github.com/acme/widgets/pull/7#discussion_r${2000 + idx}`,
      pull_request_url: 'https://api.github.com/repos/acme/widgets/pulls/7',
      user: { id: 500, login: 'alice', type: 'User' },
    }));
    const client: GithubApiClientV1 = {
      requestWithoutFollowingRedirects: async () => { throw new Error('Unexpected request without following redirects'); },
      request: async () => ({
        status: 200,
        headers: { 'x-ratelimit-remaining': '5000' },
        body: new TextEncoder().encode('[]'),
      }),
    };
    const endpoint: ConversationResolvedEndpointV1 = {
      id: 'github:77:pr:7',
      kind: 'githubPullRequest',
      audience: 'shared',
      pullRequest: { repository: 'acme/widgets', number: 7 },
    };
    const parseSpy = vi.spyOn(Date, 'parse');
    const result = await collectGithubPullRequestUpdates({
      client,
      config,
      endpoint,
      pr: {
        updated_at: '2026-08-10T12:05:00.000Z',
        head: { sha: 'abc123', ref: 'feat' },
      },
      number: 7,
      state: 'open',
      previous: {
        head: { sha: 'abc123', ref: 'feat' },
        state: 'open',
        conflict: false,
        inlineAt: prevInlineAt,
        inlineRevisions: {},
        reviews: {},
        checks: {},
        commentsBaseline: { updatedAtIso: prevInlineAt, commentIdAtUpdatedAt: '0' },
      },
      baseline: false,
      feedback: true,
      prebucketedInlineRows: inlineRows,
      signal: new AbortController().signal,
    });
    expect(result.candidates.length).toBe(80);
    const prevParses = parseSpy.mock.calls.filter(([arg]) => arg === prevInlineAt).length;
    expect(prevParses).toBeLessThanOrEqual(1);
  });
});
