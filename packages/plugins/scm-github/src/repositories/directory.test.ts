import { describe, expect, it } from 'vitest';
import { createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import { GITHUB_PLUGIN } from '../manifest.js';
import { createStubGithubTransport, GITHUB_TEST_ACCOUNT, type StubHttpResponse } from '../triage/testkit/githubTriage.test-support.js';
import { GITHUB_REPOSITORY_RESPONSE } from '../triage/__fixtures__/githubResponses.js';
import { GITHUB_REPOSITORY_DIRECTORY_ACTION_ID_V1, GithubRepositoryDirectoryResultV1Schema } from '@happier-dev/plugins-scm-github/repository-directory';

describe('GitHub repository directory Action', () => {
  it('lists and searches the selected account with repository identity, default branch and a validated next page', async () => {
    const transport = createStubGithubTransport({ respond: (request): StubHttpResponse => {
      const url = new URL(request.url);
      if (url.pathname === '/user/repos' && !url.searchParams.has('page')) return {
        status: 200, headers: { link: `<${url.origin}/user/repos?per_page=100&page=2>; rel="next"` },
        body: [GITHUB_REPOSITORY_RESPONSE],
      };
      if (url.pathname === '/user/repos' && url.searchParams.get('page') === '2') return { status: 200, body: [] };
      if (url.pathname === '/search/repositories') return { status: 200,
        body: { total_count: 1, items: [GITHUB_REPOSITORY_RESPONSE] } };
      throw new Error(`Unexpected GitHub request: ${url.pathname}`);
    } });
    const kit = await createPluginTestkit({ manifest: GITHUB_PLUGIN.manifest, module: GITHUB_PLUGIN,
      services: transport.context.services });
    try {
      const first = await kit.invokeAction(GITHUB_REPOSITORY_DIRECTORY_ACTION_ID_V1, { credentialRef: GITHUB_TEST_ACCOUNT });
      const page = GithubRepositoryDirectoryResultV1Schema.parse(first);
      expect(page).toEqual(first);
      if (page.kind !== 'page') throw new Error('Expected a repository page');
      expect(first).toMatchObject({ kind: 'page', repositories: [{ repositoryKey: 'octo-org/example-app', defaultBranch: 'main' }], partial: false });
      if (page.nextCursor === null) throw new Error('Expected the next repository page cursor');
      const next = await kit.invokeAction(GITHUB_REPOSITORY_DIRECTORY_ACTION_ID_V1,
        { credentialRef: GITHUB_TEST_ACCOUNT, cursor: page.nextCursor });
      expect(next).toMatchObject({ kind: 'page', repositories: [], nextCursor: null });
      const search = await kit.invokeAction(GITHUB_REPOSITORY_DIRECTORY_ACTION_ID_V1,
        { credentialRef: GITHUB_TEST_ACCOUNT, query: 'example' });
      expect(search).toMatchObject({ kind: 'page', repositories: [{ repositoryKey: 'octo-org/example-app', defaultBranch: 'main' }] });
      expect(await kit.invokeAction(GITHUB_REPOSITORY_DIRECTORY_ACTION_ID_V1,
        { credentialRef: GITHUB_TEST_ACCOUNT, query: 'different', cursor: page.nextCursor })).toEqual({
        kind: 'failed', code: 'github_repository_cursor_invalid',
      });
      expect(transport.requests.map(request => new URL(request.url).pathname)).toEqual([
        '/user/repos', '/user/repos', '/search/repositories',
      ]);
      expect(transport.materializations).toEqual(expect.arrayContaining([
        expect.objectContaining({ purpose: 'github-connected-account', account: GITHUB_TEST_ACCOUNT }),
      ]));
    } finally { await kit.dispose(); }
  });

  it('passes through a typed GitHub refusal for the selected account', async () => {
    const transport = createStubGithubTransport({ respond: () => ({ status: 403 }) });
    const kit = await createPluginTestkit({ manifest: GITHUB_PLUGIN.manifest, module: GITHUB_PLUGIN,
      services: transport.context.services });
    try {
      expect(await kit.invokeAction(GITHUB_REPOSITORY_DIRECTORY_ACTION_ID_V1,
        { credentialRef: GITHUB_TEST_ACCOUNT })).toEqual({ kind: 'failed', code: 'github_forbidden' });
      expect(transport.materializations).toEqual([
        expect.objectContaining({ purpose: 'github-connected-account', account: GITHUB_TEST_ACCOUNT }),
      ]);
    } finally { await kit.dispose(); }
  });
});
