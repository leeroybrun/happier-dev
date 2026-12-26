import type { PluginInvocationContext } from '@happier-dev/plugin-sdk';
import { describe, expect, it } from 'vitest';

import {
  createGithubOpenPreviewPullRequestReader,
  readGithubPreviewHeadUpdates,
} from './githubPreviewHeadUpdates.js';
import type { GithubApiClientV1, GithubApiResponseV1 } from './githubApiClient.js';

function createDeferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 16; i += 1) {
    await Promise.resolve();
  }
}

const REPOSITORY = Object.freeze({
  repositoryId: '4210',
  owner: 'octo-org',
  name: 'example-app',
  nameWithOwner: 'octo-org/example-app',
  provider: 'github' as const,
});

function openPullRequestBody(number: number, id: string, headSha: string) {
  return {
    id: Number(id),
    node_id: `PR_${id}`,
    number,
    state: 'open',
    title: `PR #${number}`,
    draft: false,
    html_url: `https://github.com/octo-org/example-app/pull/${number}`,
    updated_at: '2026-08-10T10:00:00Z',
    user: { id: 1, login: 'octocat' },
    head: {
      ref: `feature-${number}`,
      sha: headSha,
      repo: { id: 4210, full_name: 'octo-org/example-app', html_url: 'https://github.com/octo-org/example-app' },
    },
    base: {
      ref: 'main',
      sha: '0'.repeat(40),
      repo: { id: 4210, full_name: 'octo-org/example-app', html_url: 'https://github.com/octo-org/example-app' },
    },
  };
}

describe('readGithubPreviewHeadUpdates concurrency contracts', () => {
  it('overlaps templates and eligible page items while preserving deterministic ordering', async () => {
    const template1ListGate = createDeferred();
    const receipt1Gate = createDeferred();
    const startedLists: string[] = [];
    const startedReceipts: string[] = [];

    const execute = async (actionId: string, input: Record<string, unknown>) => {
      if (actionId === 'deployments.environments.list') {
        const key = `${String(input.serverId)}:${String(input.previewTemplateEnvironmentId)}`;
        startedLists.push(key);
        if (input.previewTemplateEnvironmentId === 'tpl-1') {
          await template1ListGate.promise;
          return {
            ok: true,
            coverage: 'complete',
            items: [
              {
                id: 'env-1a',
                purpose: 'preview',
                serverId: 'srv-1',
                previewTemplateEnvironmentId: 'tpl-1',
                runtimeTargetLinkId: 'link-1a',
                previewPullRequestId: '101',
              },
              {
                id: 'env-1b',
                purpose: 'preview',
                serverId: 'srv-1',
                previewTemplateEnvironmentId: 'tpl-1',
                runtimeTargetLinkId: 'link-1b',
                previewPullRequestId: '102',
              },
            ],
            servingDeployments: [
              { id: 'dep-1a', environmentId: 'env-1a', state: 'succeeded', operation: 'deploy', targetLinkId: 'link-1a', contentArtifactId: 'art-1a' },
              { id: 'dep-1b', environmentId: 'env-1b', state: 'succeeded', operation: 'deploy', targetLinkId: 'link-1b', contentArtifactId: 'art-1b' },
            ],
            nextCursor: null,
          };
        }
        return {
          ok: true,
          coverage: 'complete',
          items: [
            {
              id: 'env-2a',
              purpose: 'preview',
              serverId: 'srv-2',
              previewTemplateEnvironmentId: 'tpl-2',
              runtimeTargetLinkId: 'link-2a',
              previewPullRequestId: '201',
            },
          ],
          servingDeployments: [
            { id: 'dep-2a', environmentId: 'env-2a', state: 'succeeded', operation: 'deploy', targetLinkId: 'link-2a', contentArtifactId: 'art-2a' },
          ],
          nextCursor: null,
        };
      }
      if (actionId === 'deployments.receipts.get') {
        const envId = String(input.environmentId);
        startedReceipts.push(envId);
        if (envId === 'env-1a') {
          await receipt1Gate.promise;
          return {
            ok: true,
            previewHead: {
              templateEnvironmentId: 'tpl-1',
              pullRequestId: '101',
              pullRequestNumber: 11,
              deployedSha: 'a'.repeat(40),
              repository: { kind: 'github', deployment: 'https://github.com', repository: 'octo-org/example-app' },
            },
          };
        }
        if (envId === 'env-1b') {
          return {
            ok: true,
            previewHead: {
              templateEnvironmentId: 'tpl-1',
              pullRequestId: '102',
              pullRequestNumber: 12,
              deployedSha: 'a'.repeat(40),
              repository: { kind: 'github', deployment: 'https://github.com', repository: 'octo-org/example-app' },
            },
          };
        }
        return {
          ok: true,
          previewHead: {
            templateEnvironmentId: 'tpl-2',
            pullRequestId: '201',
            pullRequestNumber: 21,
            deployedSha: 'a'.repeat(40),
            repository: { kind: 'github', deployment: 'https://github.com', repository: 'octo-org/example-app' },
          },
        };
      }
      throw new Error(`unexpected action: ${actionId}`);
    };

    const client: GithubApiClientV1 = {
      async request({ url }) {
        const parsed = new URL(url);
        expect(parsed.pathname).toBe('/repos/octo-org/example-app/pulls');
        expect(parsed.searchParams.get('state')).toBe('open');
        return {
          status: 200,
          headers: { 'content-type': 'application/json' },
          body: new TextEncoder().encode(JSON.stringify([
            openPullRequestBody(11, '101', 'b'.repeat(40)),
            openPullRequestBody(12, '102', 'b'.repeat(40)),
            openPullRequestBody(21, '201', 'b'.repeat(40)),
          ])),
        };
      },
      requestWithoutFollowingRedirects: async () => { throw new Error('Unexpected request without following redirects'); },
    };

    const context = {
      signal: new AbortController().signal,
      services: { actions: { execute } },
    } as unknown as PluginInvocationContext;

    const pending = readGithubPreviewHeadUpdates({
      context,
      readOpenPullRequest: createGithubOpenPreviewPullRequestReader(client, REPOSITORY as never),
      repository: REPOSITORY as never,
      templates: [
        { serverId: 'srv-1', environmentId: 'tpl-1' },
        { serverId: 'srv-2', environmentId: 'tpl-2' },
      ],
    });

    await flushMicrotasks();
    // Both templates must start listing environments concurrently while tpl-1 is blocked.
    expect(startedLists).toEqual(['srv-1:tpl-1', 'srv-2:tpl-2']);

    template1ListGate.resolve();
    await flushMicrotasks();
    // Both eligible items in tpl-1's page must dispatch receipts.get concurrently while env-1a is blocked.
    expect(startedReceipts).toContain('env-1a');
    expect(startedReceipts).toContain('env-1b');

    receipt1Gate.resolve();
    const updates = await pending;
    expect([...updates.keys()]).toEqual([
      JSON.stringify(['srv-1', 'tpl-1']),
      JSON.stringify(['srv-2', 'tpl-2']),
    ]);
    expect(updates.get(JSON.stringify(['srv-1', 'tpl-1']))?.map((u) => u.pullRequest.number)).toEqual([11, 12]);
    expect(updates.get(JSON.stringify(['srv-2', 'tpl-2']))?.map((u) => u.pullRequest.number)).toEqual([21]);
  });

  it('W97B-7: 10 open preview environments use 0 receipts.get calls, 1 paginated /pulls?state=open on first poll, and 304 on unchanged second poll', async () => {
    const deployedSha = 'a'.repeat(40);
    const advancedSha = 'b'.repeat(40);
    const repoIdentity = { kind: 'github', deployment: 'https://github.com', repository: 'octo-org/example-app' };
    const indices = Array.from({ length: 10 }, (_, i) => i);
    const listInputs: Record<string, unknown>[] = [];
    let receiptsGetCount = 0;

    const execute = async (actionId: string, input: Record<string, unknown>) => {
      if (actionId === 'deployments.environments.list') {
        listInputs.push(input);
        return {
          ok: true,
          coverage: 'complete',
          items: indices.map((i) => ({
            id: `env-${i}`,
            purpose: 'preview',
            serverId: 'srv-1',
            previewTemplateEnvironmentId: 'tpl-1',
            runtimeTargetLinkId: `link-${i}`,
            previewPullRequestId: String(1000 + i),
          })),
          servingDeployments: indices.map((i) => ({
            id: `dep-${i}`,
            environmentId: `env-${i}`,
            state: i < 2 ? 'running_unverified' : 'succeeded',
            operation: 'deploy',
            targetLinkId: `link-${i}`,
            contentArtifactId: `art-${i}`,
            previewHead: {
              templateEnvironmentId: 'tpl-1',
              pullRequestId: String(1000 + i),
              pullRequestNumber: 100 + i,
              deployedSha,
              repository: repoIdentity,
            },
          })),
          nextCursor: null,
        };
      }
      if (actionId === 'deployments.receipts.get') {
        receiptsGetCount += 1;
        const envId = String(input.environmentId);
        const i = Number(envId.split('-')[1]);
        return {
          ok: true,
          previewHead: {
            templateEnvironmentId: 'tpl-1',
            pullRequestId: String(1000 + i),
            pullRequestNumber: 100 + i,
            deployedSha,
            repository: repoIdentity,
          },
        };
      }
      throw new Error(`unexpected action: ${actionId}`);
    };

    const requests: { url: string; headers?: Record<string, string> }[] = [];
    const etag = '"open-pulls-etag-1"';
    const client: GithubApiClientV1 = {
      async request(req): Promise<GithubApiResponseV1> {
        requests.push({ url: req.url, headers: req.headers });
        const parsed = new URL(req.url);
        if (parsed.pathname === '/repos/octo-org/example-app/pulls') {
          if (req.headers?.['If-None-Match'] === etag) {
            return { status: 304, headers: {}, body: new Uint8Array() };
          }
          return {
            status: 200,
            headers: { 'content-type': 'application/json', etag },
            body: new TextEncoder().encode(JSON.stringify(
              indices.map((i) => openPullRequestBody(100 + i, String(1000 + i), i % 2 === 0 ? advancedSha : deployedSha)),
            )),
          };
        }
        const prNumber = Number(parsed.pathname.split('/pulls/')[1]);
        const i = prNumber - 100;
        return {
          status: 200,
          headers: { 'content-type': 'application/json' },
          body: new TextEncoder().encode(JSON.stringify(
            openPullRequestBody(prNumber, String(1000 + i), i % 2 === 0 ? advancedSha : deployedSha),
          )),
        };
      },
      requestWithoutFollowingRedirects: async () => { throw new Error('Unexpected request without following redirects'); },
    };

    const context = {
      signal: new AbortController().signal,
      services: { actions: { execute } },
    } as unknown as PluginInvocationContext;

    const cache = { current: null as never };
    const first = await readGithubPreviewHeadUpdates({
      context,
      readOpenPullRequest: createGithubOpenPreviewPullRequestReader(client, REPOSITORY as never, { cache } as never),
      repository: REPOSITORY as never,
      templates: [{ serverId: 'srv-1', environmentId: 'tpl-1' }],
    });

    expect(receiptsGetCount).toBe(0);
    expect(listInputs[0]).toMatchObject({ serverId: 'srv-1', previewTemplateEnvironmentId: 'tpl-1', projection: 'previewHead' });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.github.com/repos/octo-org/example-app/pulls?state=open&per_page=100');
    expect(first.get(JSON.stringify(['srv-1', 'tpl-1']))?.map((u) => u.pullRequest.number)).toEqual([100, 102, 104, 106, 108]);

    // Second poll with unchanged open PRs: 1 conditional GET returning 304, 0 receipts.get calls, identical detection.
    const second = await readGithubPreviewHeadUpdates({
      context,
      readOpenPullRequest: createGithubOpenPreviewPullRequestReader(client, REPOSITORY as never, { cache } as never),
      repository: REPOSITORY as never,
      templates: [{ serverId: 'srv-1', environmentId: 'tpl-1' }],
    });

    expect(receiptsGetCount).toBe(0);
    expect(requests).toHaveLength(2);
    expect(requests[1]?.url).toBe('https://api.github.com/repos/octo-org/example-app/pulls?state=open&per_page=100');
    expect(requests[1]?.headers?.['If-None-Match']).toBe(etag);
    expect(second.get(JSON.stringify(['srv-1', 'tpl-1']))?.map((u) => u.pullRequest.number)).toEqual([100, 102, 104, 106, 108]);
  });
});
