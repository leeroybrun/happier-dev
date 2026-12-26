import { describe, expect, it, vi } from 'vitest';
import { PluginError } from '@happier-dev/plugin-sdk';
import { createPluginHttpFixture, createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import type { HttpRequest } from '@happier-dev/plugin-sdk/http';
import * as entry from '../index.js';
import { cloudflarePagesHostedDeploymentSupportsRole } from './hostedDeployment.js';
import { findPagesPreviewDeployment, observePagesDeployment } from './pages.js';

const scope = { providerIdentity: { providerAccountId: 'account', providerResourceId: 'project-id', providerEnvironment: 'production' },
  providerEnvironment: { kind: 'native' as const, selection: { kind: 'production' as const } }, preparedNative: { projectName: 'existing-pages' }, providerDeploymentId: 'retained-deployment' };
// Constructed current official Pages GET response vectors; only HTTP is replaced.
function fixture(result: unknown, status = 200) {
  const controller = new AbortController();
  const request = vi.fn(async (_input: HttpRequest) => ({ status, headers: {},
    body: new TextEncoder().encode(JSON.stringify({ success: true, result })) }));
  return { controller, request, context: { http: createPluginHttpFixture({ request }), signal: controller.signal, now: () => 123 } };
}
const deployment = { id: scope.providerDeploymentId, project_id: 'project-id', project_name: 'existing-pages', environment: 'production',
  latest_stage: { name: 'deploy', status: 'success' }, url: 'https://retained.example.pages.dev', env_vars: { SECRET: { value: 'private' } } };

it('observes the retained Pages deployment by exact native path without rebuilding, listing or returning configuration', async () => {
  const h = fixture(deployment);
  expect(await observePagesDeployment(scope, h.context)).toEqual({ v: 1, state: 'succeeded', providerDeploymentId: scope.providerDeploymentId,
    observedAtMs: 123, urls: [deployment.url] });
  expect(h.request.mock.calls.map(([request]) => [request.method, request.url])).toEqual([
    ['GET', 'https://api.cloudflare.com/client/v4/accounts/account/pages/projects/existing-pages/deployments/retained-deployment'],
  ]);
  expect(h.request.mock.calls[0][0]).toMatchObject({ redirect: 'error', credentialBinding: {
    kind: 'connectedAccountPurpose', purpose: 'deploy.manage', method: 'GET', origin: 'https://api.cloudflare.com' } });
});

it('distinguishes successful build from successful deployment and retains truthful terminal outcomes', async () => {
  for (const [stage, status, state] of [['build', 'success', 'running'], ['queued', 'active', 'queued'],
    ['deploy', 'active', 'running'], ['deploy', 'failure', 'failed'], ['build', 'canceled', 'cancelled'],
    ['deploy', 'skipped', 'outcome_unknown']] as const) {
    const h = fixture({ ...deployment, latest_stage: { name: stage, status } });
    expect(await observePagesDeployment(scope, h.context)).toMatchObject({ state, providerDeploymentId: scope.providerDeploymentId });
    expect(h.request).toHaveBeenCalledTimes(1);
  }
});

it('does not certify a skipped deployment from a retained successful stage', async () => {
  const h = fixture({ ...deployment, is_skipped: true });
  expect(await observePagesDeployment(scope, h.context)).toMatchObject({ state: 'outcome_unknown', providerDeploymentId: scope.providerDeploymentId });
  expect(h.request).toHaveBeenCalledTimes(1);
});

it('does not accept a production observation for a Pages preview link', async () => {
  const h = fixture(deployment);
  expect(await observePagesDeployment({ ...scope, providerEnvironment: { kind: 'native', selection: { kind: 'preview' } } }, h.context))
    .toMatchObject({ code: 'provider_response_invalid', phase: 'observe' });
  expect(h.request).toHaveBeenCalledTimes(1);
});

it('keeps lost native identity unknown with no replacement write, and does not disclose invalid provider URLs', async () => {
  const h = fixture({ ...deployment, url: 'https://user:private@example.test' });
  const result = await observePagesDeployment(scope, h.context);
  expect(result).toMatchObject({ code: 'provider_response_invalid', phase: 'observe' });
  expect(JSON.stringify(result)).not.toContain('private');
  expect(await observePagesDeployment({ ...scope, providerDeploymentId: undefined }, h.context))
    .toMatchObject({ code: 'outcome_unknown', phase: 'observe' });
  expect(h.request).toHaveBeenCalledTimes(1);
});

it('preserves provider denial and canonical credential errors without exposing payloads', async () => {
  const h = fixture({ message: 'private-provider-detail' }, 403);
  await expect(observePagesDeployment(scope, h.context)).rejects.toMatchObject({ code: 'deployment_access_denied',
    data: { failureCause: { phase: 'deployment.provider.observe', httpStatus: 403 } } });
  const error = new PluginError({ code: 'credential_unavailable' });
  h.request.mockRejectedValueOnce(error);
  await expect(observePagesDeployment(scope, h.context)).rejects.toBe(error);
});

describe('Cloudflare Pages findPreview role (PF-02)', () => {
  const headSha = '11223344556677889900aabbccddeeff11223344';
  const findInput = {
    providerIdentity: { providerAccountId: 'account', providerResourceId: 'project-id', providerEnvironment: 'preview' },
    preparedNative: { projectName: 'existing-pages' },
    headBranch: 'feat/cf-preview',
    headSha,
  };

  it('matches an exact single preview deployment by branch and case-insensitive commit hash', async () => {
    const h = fixture([
      {
        id: 'cf-prod-1',
        environment: 'production',
        url: 'https://existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/cf-preview', commit_hash: headSha } },
        latest_stage: { name: 'deploy', status: 'success' },
      },
      {
        id: 'cf-prev-wrong-branch',
        environment: 'preview',
        url: 'https://other.existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/other', commit_hash: headSha } },
        latest_stage: { name: 'deploy', status: 'success' },
      },
      {
        id: 'cf-prev-exact',
        environment: 'preview',
        url: 'https://a1b2c3.existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/cf-preview', commit_hash: headSha.toUpperCase() } },
        latest_stage: { name: 'deploy', status: 'success' },
      },
    ]);
    expect(await findPagesPreviewDeployment(findInput, h.context)).toEqual({
      v: 1,
      kind: 'matched',
      providerDeploymentId: 'cf-prev-exact',
      url: 'https://a1b2c3.existing-pages.pages.dev',
      state: 'succeeded',
    });
    expect(h.request.mock.calls.map(([req]) => [req.method, req.url])).toEqual([
      ['GET', 'https://api.cloudflare.com/client/v4/accounts/account/pages/projects/existing-pages/deployments'],
    ]);
  });

  it('returns unmatched when 0 preview deployments match or only production deployments match', async () => {
    const empty = fixture([]);
    expect(await findPagesPreviewDeployment(findInput, empty.context)).toEqual({ v: 1, kind: 'unmatched' });

    const prodOnly = fixture([
      {
        id: 'cf-prod-only',
        environment: 'production',
        url: 'https://existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/cf-preview', commit_hash: headSha } },
        latest_stage: { name: 'deploy', status: 'success' },
      },
    ]);
    expect(await findPagesPreviewDeployment(findInput, prodOnly.context)).toEqual({ v: 1, kind: 'unmatched' });
  });

  it('returns unmatched when >1 preview deployments match (ambiguous)', async () => {
    const ambiguous = fixture([
      {
        id: 'cf-prev-1',
        environment: 'preview',
        url: 'https://one.existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/cf-preview', commit_hash: headSha } },
        latest_stage: { name: 'deploy', status: 'success' },
      },
      {
        id: 'cf-prev-2',
        environment: 'preview',
        url: 'https://two.existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/cf-preview', commit_hash: headSha } },
        latest_stage: { name: 'build', status: 'active' },
      },
    ]);
    expect(await findPagesPreviewDeployment(findInput, ambiguous.context)).toEqual({ v: 1, kind: 'unmatched' });
  });

  it('keeps 1 read on a terminal page, follows page=<n+1> on non-terminal pages, and catches hidden duplicates', async () => {
    function paginatedFixture(pages: readonly { result: unknown; result_info?: unknown }[]) {
      const controller = new AbortController();
      let index = 0;
      const request = vi.fn(async (_input: HttpRequest) => {
        const page = pages[index++] ?? { result: [] };
        return {
          status: 200,
          headers: {},
          body: new TextEncoder().encode(JSON.stringify({ success: true, ...page })),
        };
      });
      return { request, context: { http: createPluginHttpFixture({ request }), signal: controller.signal, now: () => 123 } };
    }

    // Terminal single page -> 1 HTTP request
    const single = paginatedFixture([{
      result: [{
        id: 'cf-single',
        environment: 'preview',
        url: 'https://single.existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/cf-preview', commit_hash: headSha } },
        latest_stage: { name: 'deploy', status: 'success' },
      }],
      result_info: { page: 1, per_page: 25, total_pages: 1, count: 1, total_count: 1 },
    }]);
    expect(await findPagesPreviewDeployment(findInput, single.context)).toEqual({
      v: 1, kind: 'matched', providerDeploymentId: 'cf-single', url: 'https://single.existing-pages.pages.dev', state: 'succeeded',
    });
    expect(single.request).toHaveBeenCalledTimes(1);

    // Non-terminal page 1 with 1 match + hidden duplicate on page 2 -> unmatched (early exit)
    const hiddenDup = paginatedFixture([
      {
        result: [{
          id: 'cf-p1',
          environment: 'preview',
          url: 'https://p1.existing-pages.pages.dev',
          deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/cf-preview', commit_hash: headSha } },
          latest_stage: { name: 'deploy', status: 'success' },
        }],
        result_info: { page: 1, per_page: 25, total_pages: 3, count: 25, total_count: 60 },
      },
      {
        result: [{
          id: 'cf-p2-dup',
          environment: 'preview',
          url: 'https://p2-dup.existing-pages.pages.dev',
          deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/cf-preview', commit_hash: headSha } },
          latest_stage: { name: 'deploy', status: 'success' },
        }],
        result_info: { page: 2, per_page: 25, total_pages: 3, count: 25, total_count: 60 },
      },
    ]);
    expect(await findPagesPreviewDeployment(findInput, hiddenDup.context)).toEqual({ v: 1, kind: 'unmatched' });
    expect(hiddenDup.request).toHaveBeenCalledTimes(2);
    expect(hiddenDup.request.mock.calls[1][0].url)
      .toBe('https://api.cloudflare.com/client/v4/accounts/account/pages/projects/existing-pages/deployments?page=2');

    // Non-terminal page 1 with 1 match + no duplicate on terminal page 2 -> matched
    const continuedUnique = paginatedFixture([
      {
        result: [{
          id: 'cf-unique-p1',
          environment: 'preview',
          url: 'https://unique-p1.existing-pages.pages.dev',
          deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/cf-preview', commit_hash: headSha } },
          latest_stage: { name: 'deploy', status: 'success' },
        }],
        result_info: { page: 1, per_page: 25, total_pages: 2, count: 25, total_count: 30 },
      },
      {
        result: [{
          id: 'cf-other-p2',
          environment: 'preview',
          url: 'https://other-p2.existing-pages.pages.dev',
          deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/other', commit_hash: headSha } },
          latest_stage: { name: 'deploy', status: 'success' },
        }],
        result_info: { page: 2, per_page: 25, total_pages: 2, count: 5, total_count: 30 },
      },
    ]);
    expect(await findPagesPreviewDeployment(findInput, continuedUnique.context)).toEqual({
      v: 1, kind: 'matched', providerDeploymentId: 'cf-unique-p1', url: 'https://unique-p1.existing-pages.pages.dev', state: 'succeeded',
    });
    expect(continuedUnique.request).toHaveBeenCalledTimes(2);
    expect(continuedUnique.request.mock.calls[1][0].url)
      .toBe('https://api.cloudflare.com/client/v4/accounts/account/pages/projects/existing-pages/deployments?page=2');
  });

  it('batches N=4 visible PRs into exactly 1 Cloudflare Pages list read and correlates each PR locally (C9)', async () => {
    const sha41 = '1'.repeat(40);
    const sha42 = '2'.repeat(40);
    const sha43 = '3'.repeat(40);
    const sha44 = '4'.repeat(40);
    const h = fixture([
      {
        id: 'cf-41', environment: 'preview', url: 'https://pr41.existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/41', commit_hash: sha41 } },
        latest_stage: { name: 'deploy', status: 'success' },
      },
      {
        id: 'cf-42', environment: 'preview', url: 'https://pr42.existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/42', commit_hash: sha42.toUpperCase() } },
        latest_stage: { name: 'build', status: 'active' },
      },
      {
        id: 'cf-43-a', environment: 'preview', url: 'https://pr43a.existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/43', commit_hash: sha43 } },
        latest_stage: { name: 'deploy', status: 'success' },
      },
      {
        id: 'cf-43-b', environment: 'preview', url: 'https://pr43b.existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/43', commit_hash: sha43 } },
        latest_stage: { name: 'deploy', status: 'success' },
      },
      {
        id: 'cf-44-prod', environment: 'production', url: 'https://existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/44', commit_hash: sha44 } },
        latest_stage: { name: 'deploy', status: 'success' },
      },
    ]);
    const result = await findPagesPreviewDeployment({
      providerIdentity: findInput.providerIdentity,
      preparedNative: findInput.preparedNative,
      pullRequests: [
        { key: 'pr:41', pullRequestNumber: 41, headBranch: 'feat/41', headSha: sha41 },
        { key: 'pr:42', pullRequestNumber: 42, headBranch: 'feat/42', headSha: sha42 },
        { key: 'pr:43', pullRequestNumber: 43, headBranch: 'feat/43', headSha: sha43 },
        { key: 'pr:44', pullRequestNumber: 44, headBranch: 'feat/44', headSha: sha44 },
      ],
    }, h.context);
    expect(h.request).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      v: 1,
      kind: 'batch',
      results: [
        { key: 'pr:41', result: { v: 1, kind: 'matched', providerDeploymentId: 'cf-41', url: 'https://pr41.existing-pages.pages.dev', state: 'succeeded' } },
        { key: 'pr:42', result: { v: 1, kind: 'matched', providerDeploymentId: 'cf-42', url: 'https://pr42.existing-pages.pages.dev', state: 'running' } },
        { key: 'pr:43', result: { v: 1, kind: 'unmatched' } },
        { key: 'pr:44', result: { v: 1, kind: 'unmatched' } },
      ],
    });
  });

  it('exposes findPreview on the Cloudflare Pages manifest, action handler, and hosted deployment roles', async () => {
    const target = entry.manifest.contributes.deploymentTargets?.find(t => t.targetKind === 'cloudflare-pages');
    expect(target?.role === 'runtime' && target.actions.findPreview).toBe('pages-find-preview');
    expect(cloudflarePagesHostedDeploymentSupportsRole('findPreview')).toBe(true);

    const h = fixture([
      {
        id: 'cf-prev-kit',
        environment: 'preview',
        url: 'https://kit.existing-pages.pages.dev',
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'feat/cf-preview', commit_hash: headSha } },
        latest_stage: { name: 'build', status: 'active' },
      },
    ]);
    const kit = await createPluginTestkit({ manifest: entry.manifest, module: entry, services: { http: h.context.http } });
    try {
      const credentialRef = { service: { pluginId: entry.manifest.id, localId: 'cloudflare' }, accountId: 'selected-profile' };
      const outcome = await kit.invokeAction('pages-find-preview', {
        v: 1, serverId: 'home', environmentId: 'env-1', expectedRevision: 1,
        targetLinkId: 'link-1', expectedTargetLinkRevision: 1,
        credentialRef,
        credentialPrincipal: {
          kind: 'account', accountId: 'owner',
          purpose: { consumer: { pluginId: entry.manifest.id, localId: 'pages-find-preview' }, purpose: 'deploy.manage' },
          target: { kind: 'account', account: credentialRef },
        },
        providerIdentity: findInput.providerIdentity,
        providerEnvironment: { kind: 'native', selection: { kind: 'preview', gitBranch: 'feat/cf-preview' } },
        preparedNative: findInput.preparedNative,
        repository: { kind: 'github', deployment: 'https://github.com', repository: 'example/app' },
        headBranch: 'feat/cf-preview',
        headSha,
      });
      expect(outcome).toEqual({
        v: 1,
        kind: 'matched',
        providerDeploymentId: 'cf-prev-kit',
        url: 'https://kit.existing-pages.pages.dev',
        state: 'running',
      });
    } finally { await kit.dispose(); }
  });
});
