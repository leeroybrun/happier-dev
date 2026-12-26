// @vitest-environment jsdom
import * as React from 'react';
import { completeReviewPublicationComment } from '../../../../../plugin-ui/src/testing/reviewPublicationPreview.testSupport.js';
import { act } from 'react';
import * as reviewsSdk from '@happier-dev/plugin-sdk/reviews';
import { createPluginUiActionControlTestHost, createPluginUiTestkit, createSurfaceContextFixture } from '@happier-dev/plugin-sdk/testing';
import type { PluginUiTestkit } from '@happier-dev/plugin-sdk/testing';
import { createPluginUiRnwSemanticSurfaceAdapter } from '@happier-dev/plugin-ui/testing';
import { defineUiSurface, Tabs } from '@happier-dev/plugin-ui';
import type { TriageDetailSurfaceInputV1 } from '@happier-dev/triage-protocol/v1';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GITLAB_CONNECTED_ACCOUNT_PURPOSE, GITLAB_PLUGIN_ID } from '../../triage/contribution.js';
import { GitlabMergeRequestPublicationControls, type GitlabReviewProposalReadV1 } from './reviewPublicationControls.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE = '1'.repeat(40);
const HEAD = '2'.repeat(40);

const INPUT = {
  v: 1,
  instance: {
    v: 1,
    instance: {
      source: { pluginId: GITLAB_PLUGIN_ID, localId: 'gitlab-forge' },
      sourceInstanceId: '9d2a6b1e-6c1a-4b7d-9f31-1d4a6c8b2e70',
    },
    binding: {
      purpose: GITLAB_CONNECTED_ACCOUNT_PURPOSE,
      account: {
        service: { pluginId: GITLAB_PLUGIN_ID, localId: 'gitlab-account' },
        accountId: 'account-1',
      },
    },
    localInstanceKey: 'gitlab-com',
    configuration: { v: 1, token: 'configuration-token' },
  },
  observation: {
    entryRef: {
      source: { pluginId: GITLAB_PLUGIN_ID, localId: 'gitlab-forge' },
      kindId: 'merge-request',
      collisionScope: 'gitlab.com:group/project',
      entryId: '42',
    },
    observedAtMs: 1,
    locator: {
      v: 1,
      webUrl: 'https://gitlab.com/group/project/-/merge_requests/42',
      displayPath: 'group/project !42',
      routingToken: 'group/project',
    },
    snapshot: {
      v: 1,
      title: 'Keep publication fast',
      scopeLabel: 'group/project',
      state: { presentation: 'active', nativeLabel: 'opened' },
      facts: [],
      reviewRevision: { baseSha: BASE, headSha: HEAD, nativeRevision: HEAD },
    },
    viewer: { involvement: ['reviewRequested'] },
    nativeRevision: HEAD,
  },
  admittedReview: { reviewId: 'review-1', roundOrdinal: 1 },
  linkedSessions: [{ sessionId: 'review-session', displayTitle: 'Review this merge request' }],
} as unknown as TriageDetailSurfaceInputV1;

const PROPOSALS: GitlabReviewProposalReadV1 = {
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

describe('GitLab GitlabMergeRequestPublicationControls performance contracts', () => {
  let page: PluginUiTestkit | undefined;

  afterEach(async () => {
    vi.restoreAllMocks();
    await act(async () => { await page?.dispose(); });
    page = undefined;
  });

  it('demands zero evidence/plans while closed and zero Zod/entry rebuilds per Summary keystroke', async () => {
    const buildEntrySpy = vi.spyOn(reviewsSdk, 'buildReviewCommentPublicationEntryV1');
    const serializeSummarySpy = vi.spyOn(reviewsSdk, 'serializeReviewPublicationSummaryForForgeV1');

    const reviewGetCalls: unknown[] = [];
    const submittedInputs: unknown[] = [];
    const actionHost = createPluginUiActionControlTestHost(async ({ input }) => {
      submittedInputs.push(input);
      return { ok: true, result: { kind: 'rejected', reason: 'provider-rejected' } };
    });

    let setOpenRef!: (next: boolean) => void;
    await act(async () => {
      page = await createPluginUiTestkit({
        identity: { instanceId: 'gl-perf-1', mountNonce: 'gl-perf-nonce-1' },
        authorPlugin: { id: GITLAB_PLUGIN_ID, version: '0.0.0' },
        surface: defineUiSurface(() => {
          const [open, setOpen] = React.useState(false);
          setOpenRef = setOpen;
          return (
            <Tabs value="reviews" onValueChange={() => {}} ariaLabel="Merge request">
              <Tabs.Item value="reviews" title="Reviews">
                <GitlabMergeRequestPublicationControls
                  input={INPUT}
                  proposals={PROPOSALS}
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
            if (action !== 'review.publication.preview') throw new Error('Expected the publication Preview Action');
            return { status: 'current', roundOrdinal: 1, reviewedHead: HEAD, supportedVerdicts: ['comment', 'approve', 'requestChanges'],
              commentIds: (input as { commentIds: string[] }).commentIds, findings: [] };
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
    expect(buildEntrySpy).toHaveBeenCalledTimes(0);
    expect(serializeSummarySpy).toHaveBeenCalledTimes(0);

    // (b) Open sheet and pick Comment verdict
    await act(async () => { setOpenRef(true); });
    expect(reviewGetCalls.length).toBeGreaterThanOrEqual(1);
    await act(async () => {
      await page!.press(await page!.findByRole('radio', { name: 'Comment' }));
    });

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

    // (c) Submit: builds and validates exact wire payload once
    await act(async () => { await actionHost.press('Publish 20 comments'); });
    expect(serializeSummarySpy).toHaveBeenCalledTimes(1);
    expect(submittedInputs).toHaveLength(1);
    expect(JSON.stringify(submittedInputs[0])).toContain('Looks good');
  });
});
