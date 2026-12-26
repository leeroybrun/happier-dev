// @vitest-environment jsdom
import * as React from 'react';
import { REVIEW_PUBLICATION_PREVIEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ReviewPublicationPreviewInputV1Schema } from '@happier-dev/protocol/reviews/reviewPublicationPreviewV1';
import { completeReviewPublicationComment } from '../../../../../plugin-ui/src/testing/reviewPublicationPreview.testSupport.js';
import { act } from 'react';
import * as reviewsSdk from '@happier-dev/plugin-sdk/reviews';
import { PluginError } from '@happier-dev/plugin-sdk';
import { createPluginUiActionControlTestHost, createPluginUiTestkit, createSurfaceContextFixture } from '@happier-dev/plugin-sdk/testing';
import type { PluginUiTestkit } from '@happier-dev/plugin-sdk/testing';
import { createPluginUiRnwSemanticSurfaceAdapter } from '@happier-dev/plugin-ui/testing';
import { defineUiSurface, Tabs } from '@happier-dev/plugin-ui';
import type { ReviewCommentProposalReadV1 } from '@happier-dev/plugin-ui';
import type { TriageDetailSurfaceInputV1 } from '@happier-dev/triage-protocol/v1';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GITHUB_PLUGIN_ID } from '../../observations/githubProviderContracts.js';
import { PullRequestReviewPublicationWrite } from './reviewPublicationControls.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE = '1'.repeat(40);
const HEAD = '2'.repeat(40);

const INPUT = {
  v: 1,
  instance: {
    v: 1,
    instance: {
      source: { pluginId: GITHUB_PLUGIN_ID, localId: 'github-forge' },
      sourceInstanceId: '9d2a6b1e-6c1a-4b7d-9f31-1d4a6c8b2e70',
    },
    binding: {
      purpose: 'github-account',
      account: {
        service: { pluginId: GITHUB_PLUGIN_ID, localId: 'github-account' },
        accountId: 'account-1',
      },
    },
    localInstanceKey: 'github-com',
    configuration: { v: 1, token: 'configuration-token' },
  },
  observation: {
    entryRef: {
      source: { pluginId: GITHUB_PLUGIN_ID, localId: 'github-forge' },
      kindId: 'pull-request',
      collisionScope: 'github.com:octo/repo',
      entryId: '42',
    },
    observedAtMs: 1,
    locator: {
      v: 1,
      webUrl: 'https://github.com/octo/repo/pull/42',
      displayPath: 'octo/repo #42',
      routingToken: 'octo/repo',
    },
    snapshot: {
      v: 1,
      title: 'Keep publication fast',
      scopeLabel: 'octo/repo',
      state: { presentation: 'active', nativeLabel: 'open' },
      facts: [],
      reviewRevision: { baseSha: BASE, headSha: HEAD, nativeRevision: HEAD },
    },
    viewer: { involvement: ['reviewRequested'] },
    nativeRevision: HEAD,
  },
  admittedReview: { reviewId: 'review-1', roundOrdinal: 1 },
  linkedSessions: [{ sessionId: 'review-session', displayTitle: 'Review this pull request' }],
} as unknown as TriageDetailSurfaceInputV1;

const PROPOSALS: ReviewCommentProposalReadV1 = {
  status: 'ready',
  proposals: Array.from({ length: 20 }, (_, index) => completeReviewPublicationComment({
    reviewId: 'review-1',
    id: `review-comment-${index + 1}`,
    state: 'proposed' as const,
    body: `Finding body ${index + 1}`,
    serverRevision: 1,
    anchor: { kind: 'line' as const, filePath: `src/file-${index + 1}.ts`, line: index + 1, side: 'after' as const },
    snapshot: {
      kind: 'text' as const,
      selectedLines: ['return canonical;'],
      beforeContext: [],
      afterContext: [],
      selectedLinesHash: 'selected-hash',
      contextWindowHash: 'context-hash',
      capturedAt: 1,
      fileLength: 20,
      source: 'committed' as const,
      commitSha: HEAD,
      isUncommitted: false,
      isUntracked: false,
      truncated: false,
      hasBidiControls: false,
      likelyMinified: false,
      diffContext: { side: 'after' as const, baseSha: BASE, headSha: HEAD, startSha: BASE },
    },
  })),
};

describe('GitHub PullRequestReviewPublicationWrite performance contracts', () => {
  let page: PluginUiTestkit | undefined;

  afterEach(async () => {
    vi.restoreAllMocks();
    await act(async () => { await page?.dispose(); });
    page = undefined;
  });

  it('keeps publication demand bounded and refuses the retained draft when the PR head moves', async () => {
    const buildEntrySpy = vi.spyOn(reviewsSdk, 'buildReviewCommentPublicationEntryV1');
    const serializeSummarySpy = vi.spyOn(reviewsSdk, 'serializeReviewPublicationSummaryForForgeV1');

    const reviewGetCalls: unknown[] = [];
    const previewInputs: unknown[] = [];
    const submittedInputs: unknown[] = [];
    const actionHost = createPluginUiActionControlTestHost(async ({ input }) => {
      submittedInputs.push(input);
      return { ok: true, result: { kind: 'rejected', reason: 'provider_rejected' } };
    });

    let setOpenRef!: (next: boolean) => void;
    let setHeadRef!: (head: string) => void;
    await act(async () => {
      page = await createPluginUiTestkit({
        identity: { instanceId: 'gh-perf-1', mountNonce: 'gh-perf-nonce-1' },
        authorPlugin: { id: GITHUB_PLUGIN_ID, version: '0.0.0' },
        surface: defineUiSurface(() => {
          const [open, setOpen] = React.useState(false);
          const [head, setHead] = React.useState(HEAD);
          setOpenRef = setOpen;
          setHeadRef = setHead;
          return (
            <Tabs value="reviews" onValueChange={() => {}} ariaLabel="Pull request">
              <Tabs.Item value="reviews" title="Reviews">
                <PullRequestReviewPublicationWrite
                  input={head === HEAD ? INPUT : { ...INPUT, observation: { ...INPUT.observation,
                    snapshot: { ...INPUT.observation.snapshot, reviewRevision: { baseSha: BASE, headSha: head, nativeRevision: head } },
                  } }}
                  publicationProposals={PROPOSALS}
                  capabilities={{ kind: 'ready', value: { operations: { pullRequestSubmitReview: { supported: true, allowed: true } } } as any }}
                  open={open}
                  onOpenChange={setOpen}
                />
              </Tabs.Item>
            </Tabs>
          );
        }),
        surfaceContext: createSurfaceContextFixture(),
        adapter: createPluginUiRnwSemanticSurfaceAdapter(),
        handlers: {
          actionControl: actionHost.handler,
          executeAction: async ({ action, input }) => {
            if (action !== REVIEW_PUBLICATION_PREVIEW_ACTION_ID_V1) {
              throw new Error('Expected the addressed publication Preview Action');
            }
            const preview = ReviewPublicationPreviewInputV1Schema.parse(input);
            previewInputs.push(input);
            if (preview.headRevision !== HEAD) throw new PluginError({ code: 'review_publication_head_moved' });
            return { status: 'current', roundOrdinal: 1, reviewedHead: HEAD, supportedVerdicts: ['comment', 'approve', 'requestChanges'],
              commentIds: preview.commentIds, findings: [], quality: { aggregation: 'median', score: 4, reviewers: [{ displayName: 'Claude', score: 4 }] } };
          },
          readResource: async ({ resource }) => {
            if (typeof resource !== 'string' && 'hostRead' in resource && resource.hostRead === 'review.get') reviewGetCalls.push(resource);
            return {
              contentType: 'application/json',
              digest: `sha256:${'1'.repeat(64)}`,
              bytes: new TextEncoder().encode(JSON.stringify({
                roundRevision: { roundOrdinal: 1, reviewedHead: HEAD },
                roundQuality: { roundOrdinal: 1, aggregation: 'median', score: 4, reviewers: [{ displayName: 'Claude', score: 4 }] },
              })),
            };
          },
        },
      });
    });

    // (a) Closed: zero evidence demand, zero entry/serialization work
    expect(reviewGetCalls).toHaveLength(0);
    expect(previewInputs).toHaveLength(0);
    expect(buildEntrySpy).toHaveBeenCalledTimes(0);
    expect(serializeSummarySpy).toHaveBeenCalledTimes(0);

    // (b) Open sheet: evidence read happens once
    await act(async () => { setOpenRef(true); });
    expect(reviewGetCalls.length).toBeGreaterThanOrEqual(1);
    await vi.waitFor(() => expect(previewInputs).toEqual([{
      reviewId: 'review-1', roundOrdinal: 1, headRevision: HEAD, pullRequestUrl: INPUT.observation.locator.webUrl,
      commentIds: PROPOSALS.proposals.map(proposal => proposal.id),
    }]));

    buildEntrySpy.mockClear();
    serializeSummarySpy.mockClear();

    // Type 10 characters into the summary
    const box = [...document.querySelectorAll('textarea')].find((area) => area.getAttribute('aria-label') === 'Review summary');
    expect(box).toBeDefined();
    let text = '';
    for (const ch of 'Looks good') {
      text += ch;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text);
        box!.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }

    expect(buildEntrySpy).toHaveBeenCalledTimes(0);
    expect(serializeSummarySpy).toHaveBeenCalledTimes(0);
    expect(previewInputs).toHaveLength(1);

    // (c) Submit: builds and validates exact wire payload once
    await act(async () => { await actionHost.press('Publish 20 comments'); });
    expect(serializeSummarySpy).toHaveBeenCalledTimes(1);
    expect(submittedInputs).toHaveLength(1);
    expect(JSON.stringify(submittedInputs[0])).toContain('Looks good');
    expect(JSON.stringify(submittedInputs[0])).toContain(`Head: ${HEAD}`);

    const readsAtA = reviewGetCalls.length;
    const nextHead = `${HEAD.slice(0, -1)}f`;
    await act(async () => { setHeadRef(nextHead); });
    await vi.waitFor(() => expect(previewInputs).toHaveLength(2));
    expect(previewInputs[1]).toMatchObject({ headRevision: nextHead });
    expect(box?.value).toBe('Looks good');
    expect(reviewGetCalls).toHaveLength(readsAtA);
    expect(actionHost.presentation('Publish 20 comments')?.disabled).toBe(true);
    await expect(actionHost.press('Publish 20 comments')).rejects.toThrow('Disabled host-rendered Action control');
    expect(submittedInputs).toHaveLength(1);
  });

  it('says a checked finding is no longer open instead of blaming the review commit', async () => {
    await act(async () => {
      page = await createPluginUiTestkit({
        identity: { instanceId: 'gh-sel-1', mountNonce: 'gh-sel-nonce-1' },
        authorPlugin: { id: GITHUB_PLUGIN_ID, version: '0.0.0' },
        surface: defineUiSurface(() => (
          <Tabs value="reviews" onValueChange={() => {}} ariaLabel="Pull request">
            <Tabs.Item value="reviews" title="Reviews">
              <PullRequestReviewPublicationWrite
                input={INPUT}
                publicationProposals={PROPOSALS}
                capabilities={{ kind: 'ready', value: { operations: { pullRequestSubmitReview: { supported: true, allowed: true } } } as any }}
                open
                onOpenChange={() => {}}
              />
            </Tabs.Item>
          </Tabs>
        )),
        surfaceContext: createSurfaceContextFixture(),
        adapter: createPluginUiRnwSemanticSurfaceAdapter(),
        handlers: {
          executeAction: async () => { throw new PluginError({ code: 'review_publication_selection_unavailable' }); },
          readResource: async () => ({
            contentType: 'application/json',
            digest: `sha256:${'1'.repeat(64)}`,
            bytes: new TextEncoder().encode(JSON.stringify({ roundRevision: { roundOrdinal: 1, reviewedHead: HEAD } })),
          }),
        },
      });
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('A checked finding is no longer open for publishing.'));
    expect(document.body.textContent).not.toContain('commit can be verified');
  });

  it('says before publishing which comment goes into its finding\u2019s thread', async () => {
    const [finding, later] = PROPOSALS.proposals;
    const answer = { ...later!, body: '**Still there in round 2**\n\nThe same line is reached.', parentCommentId: 'review-comment-0', threadId: 'review-comment-0' };
    await act(async () => {
      page = await createPluginUiTestkit({
        identity: { instanceId: 'gh-answers-1', mountNonce: 'gh-answers-nonce-1' },
        authorPlugin: { id: GITHUB_PLUGIN_ID, version: '0.0.0' },
        surface: defineUiSurface(() => (
          <Tabs value="reviews" onValueChange={() => {}} ariaLabel="Pull request"><Tabs.Item value="reviews" title="Reviews"><PullRequestReviewPublicationWrite
            input={{ ...INPUT, admittedReview: undefined, linkedSessions: [] } as unknown as TriageDetailSurfaceInputV1}
            publicationProposals={{ status: 'ready', proposals: [finding!, answer, { ...answer, id: 'review-comment-round-3' }] }}
            capabilities={{ kind: 'ready', value: { operations: { pullRequestSubmitReview: { supported: true, allowed: true } } } as any }}
            open
            onOpenChange={() => {}}
          /></Tabs.Item></Tabs>
        )),
        surfaceContext: createSurfaceContextFixture(),
        adapter: createPluginUiRnwSemanticSurfaceAdapter(),
        handlers: { actionControl: createPluginUiActionControlTestHost(async () => ({ ok: true, result: null })).handler },
      });
    });
    await expect(page!.getByText('Posted in the finding\u2019s thread on GitHub when it has one: Still there in round 2')).resolves.toBeDefined();
    await expect(page!.getByText('1 inline comment')).resolves.toBeDefined();
  });
});
