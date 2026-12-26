import axios from 'axios';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { API_TOKEN_FULL_GRANT_V1 } from '@happier-dev/protocol';
import { createDeploymentEnvironmentDetailV1, createDeploymentReceiptDetailV1 } from '@happier-dev/deployments/testing/v1';
import type { DeploymentSourceIntentV1 } from '@happier-dev/deployments/contracts/v1';
import { admitProjectSourceSelectionV1, ProjectSourcesReadOutputV1Schema, ProjectSourceV1StoredSchema, type ProjectSourceV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { ExternalActionExecutionAuthorizationV1Schema, projectDeploymentNativeAdmissionV1,
    type ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { createProjectAccountRowCipherV1 } from '@happier-dev/protocol/projects/projectAccountRowCipherV1';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { mockProjectAccountRowsHttpBoundary } from '@/workspaces/projectAccountRows.testkit';
import { withdrawActiveProjectAccountRowsSnapshot } from '@/workspaces/projectAccountRows';
import { previewDeploymentFolderOnHost, readDeploymentSourceIntentForHost } from './readDeploymentSourceIntentForHost';
import { EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER } from '@happier-dev/protocol/actions';
import { projectDeploymentException, projectDeploymentFailure } from './deploymentFailure';
import { readDeploymentRefusalRecoveryV1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';
import { OpenProjectInputV1Schema } from '@happier-dev/protocol/projects/openProjectV1';
import { normalizeActionExecuteResult, projectCliActionFailure } from '@/cli/commands/session/shared/normalizeActionExecuteResult';
import { createPlainProjectAccountRefRow } from '@/workspaces/projectAccountRows.testkit';
import { createFilesystemEffectAdmission } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemEffectAdmission';
import { selectHostRequesterWorkspaceIdentity } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { createDeploymentSourceMaterializationPort, selectDeploymentSourceMaterializationForHost } from './targets/ownServer/exactCommitRelease';
import { createDeploymentGitRegistry } from './targets/ownServer/exactCommitRelease.testkit';
import { createAdmittedPluginRuntimeFixture, createAuthoredAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { loadInstalledPlugins } from '@/plugins/discovery/load/installed';
import { createResolvedContributionRegistry } from '@/plugins/projection/registry/createResolvedContributionRegistry';
import { projectLoadedPluginContributes } from '@/plugins/projection/registry/fullProjection';
import { GIT_PLUGIN } from '../../../../packages/plugins/scm-git/src/manifest';
import { startGitSmartHttpFixture } from '@/testkit/scm/gitSmartHttpFixture';
import { executeScmSourceReadForRequester } from '@/scm/hostingProviders/resolveRefForHost';
import { GITHUB_PLUGIN } from '../../../../packages/plugins/scm-github/src/manifest';
import { createHostScmCommandRunner, runWithRequesterScmCommandRunner, type ScmCommandRunner } from '@/scm/runtime';
import { withTempDir } from '@/testkit/fs/tempDir';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Match Home's stored Source projection and HTTP response at the network boundary.
function repositorySourceRead(id: string, revision: number, options: Readonly<{
    nameWithOwner?: string; baseUrl?: string; cloneUrl?: string; defaultRef?: string; subdir?: string;
}> = {}) {
    const source = ProjectSourceV1StoredSchema.parse({
        id, revision, name: 'App', owner: { kind: 'account', accountId: 'owner' }, audience: [],
        createdByAccountId: 'owner', createdAt: 1, attachments: [],
        ...(options.defaultRef ? { defaultRef: options.defaultRef } : {}),
        ...(options.subdir ? { subdir: options.subdir } : {}),
        repository: {
            protocol: 'https', provider: { id: 'github', kind: 'github', displayName: 'GitHub',
                baseUrl: options.baseUrl ?? 'https://github.com' },
            repository: { nameWithOwner: options.nameWithOwner ?? 'example/app',
                cloneUrl: options.cloneUrl ?? 'https://github.com/example/app.git' },
        },
    } satisfies ProjectSourceV1);
    return ProjectSourcesReadOutputV1Schema.parse({
        ok: true, source, canManage: true, canManageOwner: true, canManageSessionDefaults: true,
    });
}

afterEach(() => { withdrawActiveProjectAccountRowsSnapshot(); vi.restoreAllMocks(); });

it.each(['dirty', 'unpushed', 'raw-commit-ref', 'published', 'published-with-newer-remote-head'] as const)('admits the exact reviewed Git-only deployment source when it is %s', async state => {
    const runtime = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
        runtimeOptions: { pluginIds: ['happier.scm.backend.git'] } });
    onTestFinished(() => runtime.dispose());
    await withTempDir('deployment-published-source-', async checkout => {
        const git = (args: string[]) => execFileSync('git', args, { cwd: checkout, encoding: 'utf8' }).trim();
        git(['init', '--quiet', '--initial-branch=main']);
        git(['config', 'user.name', 'Source Fixture']);
        git(['config', 'user.email', 'source@example.test']);
        await writeFile(join(checkout, 'index.html'), 'reviewed');
        git(['add', '.']);
        git(['commit', '--quiet', '-m', 'Reviewed source']);
        const first = git(['rev-parse', 'HEAD']);
        await writeFile(join(checkout, 'index.html'), 'next revision');
        git(['commit', '--quiet', '-am', 'Next source']);
        const second = git(['rev-parse', 'HEAD']);
        const sha = state === 'published-with-newer-remote-head' ? first : second;
        if (state === 'dirty') await writeFile(join(checkout, 'index.html'), 'unsaved in Git');
        const environment = createDeploymentEnvironmentDetailV1();
        environment.content.definition = { kind: 'repository', ref: state === 'raw-commit-ref' ? sha : 'main' };
        const sourceId = environment.environment.projectSourceId;
        mockProjectAccountRowsHttpBoundary([createPlainProjectAccountRefRow({ id: 'workspace', serverId: 'home',
            machineId: 'controller', rootPath: checkout, createdAtMs: 1, source: { sourceId, revision: 1 } })]);
        vi.spyOn(axios, 'request').mockResolvedValue({ status: 200, data: ProjectSourcesReadOutputV1Schema.parse({
            ok: true, canManage: true, source: { id: sourceId, revision: 1, name: 'App', audience: [],
                owner: { kind: 'account', accountId: 'owner' }, createdByAccountId: 'owner', repository: { protocol: 'https', provider: { id: 'github', kind: 'github',
                    displayName: 'GitHub', baseUrl: 'https://github.com' }, repository: {
                    nameWithOwner: 'example/app', cloneUrl: 'https://github.com/example/app.git' } } },
        }) });
        const resolveRepositoryRef = vi.fn(async (_repository: unknown, ref: string) => {
            if (ref === `refs/heads/${sha}`) throw Object.assign(new Error('Branch not found'), { code: 'github_not_found' });
            return ref === 'refs/heads/main' ? state === 'unpushed' ? first : second : sha;
        });
        const source = readDeploymentSourceIntentForHost({ request: { environment, sha, context: {}, publishedGitProviders: ['github'] },
            host: { credentials: { token: 'fixture', encryption: null }, serverId: 'home', serverHttpBaseUrl: 'https://home.test',
                machineId: 'controller', async assertAuthority() {}, resolveRepositoryRef, async resolveRequesterIdentity() {
                    return { kind: 'owner_person' as const, requester: { serverId: 'home', accountId: 'owner',
                        machineId: 'controller', installationId: 'installation' } };
                } } });
        if (state === 'dirty' || state === 'published' || state === 'published-with-newer-remote-head') {
            await expect(source).resolves.toMatchObject({ sourceIntent: { kind: 'repository', sha } });
        }
        else await expect(source).rejects.toMatchObject({ code: 'deployment_source_unpushed' });
        expect(resolveRepositoryRef).toHaveBeenCalledTimes(1);
        expect(resolveRepositoryRef).toHaveBeenCalledWith(expect.any(Object),
            state === 'raw-commit-ref' ? `refs/heads/${sha}` : 'refs/heads/main', {});
    });
});

it.each(['remote preview', 'newly pushed branch', 'unpushed branch', 'pull request only', 'pushed commit'] as const)('pins and acquires the selected %s without moving the checkout', async kind => {
    const runtime = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
        runtimeOptions: { pluginIds: ['happier.scm.backend.git'] } });
    onTestFinished(() => runtime.dispose());
    await withTempDir('deployment-remote-preview-', async directory => {
        const remote = join(directory, 'remote');
        const checkout = join(directory, 'checkout');
        const git = (cwd: string, args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
        await mkdir(remote);
        git(remote, ['init', '--quiet', '--initial-branch=main']);
        git(remote, ['config', 'user.name', 'Source Fixture']);
        git(remote, ['config', 'user.email', 'source@example.test']);
        await writeFile(join(remote, 'index.html'), 'main');
        git(remote, ['add', '.']); git(remote, ['commit', '--quiet', '-m', 'Main source']);
        git(directory, ['clone', '--quiet', '--single-branch', '--branch', 'main', remote, checkout]);
        git(remote, ['switch', '--quiet', '-c', 'fixture-specimens-1112-20261112-review-native']);
        await writeFile(join(remote, 'index.html'), 'reviewed preview');
        git(remote, ['add', '.']); git(remote, ['commit', '--quiet', '-m', 'Preview source']);
        const sha = git(remote, ['rev-parse', 'HEAD']);
        if (kind === 'pull request only') {
            git(remote, ['update-ref', 'refs/pull/42/head', sha]);
            expect(() => git(checkout, ['cat-file', '-e', sha])).toThrow();
        }
        if (kind === 'newly pushed branch') git(checkout, ['branch', 'fixture-specimens-1112-20261112-review-native']);
        if (kind === 'unpushed branch') {
            git(checkout, ['config', 'user.name', 'Source Fixture']); git(checkout, ['config', 'user.email', 'source@example.test']);
            git(checkout, ['switch', '--quiet', '-c', 'fixture-specimens-1112-20261112-review-native']);
            await writeFile(join(checkout, 'index.html'), 'not pushed yet');
            git(checkout, ['commit', '--quiet', '-am', 'Local work']);
        }
        if (kind === 'pushed commit') expect(() => git(checkout, ['cat-file', '-e', sha])).toThrow();
        const expectedSha = kind === 'unpushed branch' ? git(checkout, ['rev-parse', 'HEAD']) : sha;
        if (kind === 'unpushed branch') git(checkout, ['switch', '--quiet', 'main']);
        const cloneUrl = 'https://github.com/happier-dev/triage-qa-sandbox.git';
        git(checkout, ['remote', 'set-url', 'origin', cloneUrl]);
        // The Git transport is a real local fixture; no network or hosting credentials are used.
        git(checkout, ['config', `url.${pathToFileURL(remote).href}.insteadOf`, cloneUrl]);
        const environment = createDeploymentEnvironmentDetailV1();
        environment.content.definition = { kind: 'repository', ref: 'fixture-specimens-1112-20261112-review-native' };
        if (kind === 'pull request only') {
            const repository = { kind: 'github' as const, deployment: 'https://github.com', repository: 'happier-dev/triage-qa-sandbox' };
            environment.content.definition = { kind: 'repository', ref: sha };
            environment.content.previewProvenance = { v: 1, templateEnvironmentId: 'template', runtimeTargetLinkId: 'runtime',
                repository, headRepository: repository, pullRequestId: '123', pullRequestNumber: 42,
                author: { id: '123', login: 'author' } };
        }
        const sourceId = environment.environment.projectSourceId;
        mockProjectAccountRowsHttpBoundary([createPlainProjectAccountRefRow({ id: 'workspace', serverId: 'home',
            machineId: 'controller', rootPath: checkout, createdAtMs: 1, source: { sourceId, revision: 1 } })]);
        vi.spyOn(axios, 'request').mockResolvedValue({ status: 200, data: ProjectSourcesReadOutputV1Schema.parse({ ok: true,
            canManage: true, source: { id: sourceId, revision: 1, name: 'App', audience: [], owner: { kind: 'account', accountId: 'owner' }, createdByAccountId: 'owner',
                repository: { protocol: 'https', provider: { id: 'github', kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' },
                    repository: { nameWithOwner: 'happier-dev/triage-qa-sandbox', cloneUrl } } } }) });
        const selected = await readDeploymentSourceIntentForHost({ request: { environment, context: {}, requireWorkspace: true,
            ...(kind === 'pull request only' || kind === 'pushed commit' ? { sha } : {}) },
            host: { credentials: { token: 'fixture', encryption: null }, serverId: 'home', serverHttpBaseUrl: 'https://home.test',
                machineId: 'controller', async assertAuthority() {}, async resolveRequesterIdentity() {
                    return { kind: 'owner_person' as const, requester: { serverId: 'home', accountId: 'owner',
                        machineId: 'controller', installationId: 'installation' } };
                },
                // A person's own server has no hosting account to ask: Git alone finds the branch.
                } });
        expect(selected.sourceIntent).toMatchObject({ kind: 'repository', sha: expectedSha });
        if (kind === 'pull request only') {
            expect(selected.sourceIntent).toMatchObject({ pullRequestHead: { number: 42 } });
            return;
        }
        expect(git(checkout, ['show', `${expectedSha}:index.html`])).toBe(kind === 'unpushed branch' ? 'not pushed yet' : 'reviewed preview');
        expect(git(checkout, ['symbolic-ref', '--short', 'HEAD'])).toBe('main');
        expect(git(checkout, ['for-each-ref', '--format=%(refname)', 'refs/happier/source-fetch'])).toBe('');
    });
});

it.each(['published', 'older published commit', 'published commit beside unpushed ones', 'unpushed'] as const)('checks a %s Git-only deployment with Git when no hosting account is connected', async state => {
    const runtime = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
        runtimeOptions: { pluginIds: ['happier.scm.backend.git'] } });
    onTestFinished(() => runtime.dispose());
    await withTempDir('deployment-published-without-account-', async directory => {
        const remote = join(directory, 'remote');
        const checkout = join(directory, 'checkout');
        const git = (cwd: string, args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
        const commit = async (cwd: string, text: string) => {
            await writeFile(join(cwd, 'index.html'), text);
            git(cwd, ['add', '.']);
            git(cwd, ['-c', 'user.name=Source Fixture', '-c', 'user.email=source@example.test', 'commit', '--quiet', '-m', text]);
            return git(cwd, ['rev-parse', 'HEAD']);
        };
        await mkdir(remote);
        git(remote, ['init', '--quiet', '--initial-branch=main']);
        const older = await commit(remote, 'first');
        const pushed = await commit(remote, 'second');
        git(directory, ['clone', '--quiet', remote, checkout]);
        const unpushed = state === 'unpushed' || state === 'published commit beside unpushed ones'
            ? await commit(checkout, 'not pushed yet') : undefined;
        const sha = state === 'unpushed' ? unpushed! : state === 'older published commit' ? older : pushed;
        const cloneUrl = 'https://github.com/example/app.git';
        git(checkout, ['remote', 'set-url', 'origin', cloneUrl]);
        // The Git transport is a real local fixture; no network or hosting credentials are used.
        git(checkout, ['config', `url.${pathToFileURL(remote).href}.insteadOf`, cloneUrl]);
        const environment = createDeploymentEnvironmentDetailV1();
        environment.content.definition = { kind: 'repository', ref: 'main' };
        const sourceId = environment.environment.projectSourceId;
        mockProjectAccountRowsHttpBoundary([createPlainProjectAccountRefRow({ id: 'workspace', serverId: 'home',
            machineId: 'controller', rootPath: checkout, createdAtMs: 1, source: { sourceId, revision: 1 } })]);
        vi.spyOn(axios, 'request').mockResolvedValue({ status: 200, data: repositorySourceRead(sourceId, 1) });
        const source = readDeploymentSourceIntentForHost({ request: { environment, sha, context: {}, publishedGitProviders: ['github'] },
            host: { credentials: { token: 'fixture', encryption: null }, serverId: 'home', serverHttpBaseUrl: 'https://home.test',
                machineId: 'controller', async assertAuthority() {}, async resolveRepositoryRef() {
                    throw Object.assign(new Error('No account'), { code: 'plugin_connected_account_native_unavailable' });
                }, async resolveRequesterIdentity() {
                    return { kind: 'owner_person' as const, requester: { serverId: 'home', accountId: 'owner',
                        machineId: 'controller', installationId: 'installation' } };
                } } });
        if (state === 'unpushed') await expect(source).rejects.toMatchObject({ code: 'deployment_source_unpushed' });
        else await expect(source).resolves.toMatchObject({ sourceIntent: { kind: 'repository', sha } });
    });
});

it.each(['public', 'renamed', 'shallow', 'native renamed shallow', 'unpushed', 'unrelated remote', 'private'] as const)('checks publication for a CI GitHub deploy with a %s source', async source => {
    const runtime = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
        runtimeOptions: { pluginIds: ['happier.scm.backend.git', GITHUB_PLUGIN.manifest.id] } });
    onTestFinished(() => runtime.dispose());
    const forge = await startGitSmartHttpFixture({ ...(source === 'private' ? { authorization: 'Basic private-fixture' } : {}) });
    onTestFinished(() => forge.close());
    const realFetch = globalThis.fetch;
    const cloneUrl = 'https://github.com/example/app.git';
    const native = source === 'native renamed shallow';
    const shallow = source === 'shallow' || native;
    const canonicalName = source === 'renamed' || native ? 'example/renamed-app' : 'example/app';
    const canonicalUrl = `https://github.com/${canonicalName}.git`;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (resource, init) => {
        const url = String(resource instanceof Request ? resource.url : resource);
        if (url === 'https://api.github.com/repos/example/app') {
            expect(new Headers(init?.headers).get('authorization')).toBeNull();
            return source === 'private' ? new Response(null, { status: 404 }) : Response.json({
                full_name: canonicalName, html_url: canonicalUrl.slice(0, -4), clone_url: canonicalUrl,
                visibility: 'public', default_branch: forge.branch,
            });
        }
        if (url.startsWith(`${canonicalUrl}/`)) return realFetch(`${forge.url}${url.slice(canonicalUrl.length)}`, init);
        throw new Error('Unexpected fetch in GitHub transport fixture');
    });
    const checkout = join(forge.rootDirectory, 'checkout');
    const git = (args: string[]) => execFileSync('git', args, { cwd: checkout, encoding: 'utf8' }).trim();
    await mkdir(checkout);
    git(['clone', '--quiet', '--single-branch', ...(shallow ? ['--depth=1', '--branch', forge.branch] : ['--branch', 'main']),
        pathToFileURL(forge.bareRepositoryPath).href, '.']);
    git(['remote', 'set-url', 'origin', source === 'unrelated remote' ? 'https://github.com/example/unrelated.git' : canonicalUrl]);
    if (source === 'unpushed') {
        git(['-c', 'user.name=Source Fixture', '-c', 'user.email=source@example.test', 'commit', '--quiet', '--allow-empty', '-m', 'local only']);
    }
    const sha = shallow ? git(['--git-dir', forge.bareRepositoryPath, 'rev-parse', 'main']) : git(['rev-parse', 'HEAD']);
    const environment = createDeploymentEnvironmentDetailV1();
    environment.content.definition = { kind: 'repository', ref: forge.branch };
    const sourceId = environment.environment.projectSourceId;
    mockProjectAccountRowsHttpBoundary([createPlainProjectAccountRefRow({ id: 'workspace', serverId: 'home',
        machineId: 'controller', rootPath: checkout, createdAtMs: 1, source: { sourceId, revision: 1 } })]);
    vi.spyOn(axios, 'request').mockResolvedValue({ status: 200, data: repositorySourceRead(sourceId, 1) });
    const authorization = { ...ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'fixture-root-proof', binding: {
        accountId: 'owner', principalId: 'ci', credentialId: 'ci-token', serverIdentityId: 'home',
        grant: { ...API_TOKEN_FULL_GRANT_V1, actions: { families: [], ids: ['deployments.deploy'] }, approve: false,
            targets: { sessions: [], machines: [], environments: [environment.environment.id] }, deployApproval: 'automatic' },
        machineId: 'controller', installationId: 'installation', custodianAccountId: 'owner', accountEncryptionMode: 'plain',
        actionId: 'deployments.deploy', requestId: 'ci-deploy', requestEnvelopeDigest: 'a'.repeat(43),
        target: { kind: 'machine', machineId: 'controller' }, environmentId: environment.environment.id,
    } }), requesterAccountProjection: { accountId: 'owner', serverId: 'home', accountEncryptionMode: 'plain',
        projectAccountRowCipher: createProjectAccountRowCipherV1({ mode: 'plain', material: null, randomBytes }),
        isCurrent: async () => true, readArtifact: async () => null },
    requesterHttpProjection: { accountId: 'owner', serverId: 'home', serverIdentityId: 'home',
        serverHttpBaseUrl: 'https://home.test', accountEncryptionMode: 'plain', isCurrent: async () => true,
        createRequestHeaders: async () => ({ [EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER]: 'fixture-root-proof' }),
    } } satisfies ExternalActionExecutionAuthorizationV1;
    const gitRunner = createHostScmCommandRunner({ isCurrent: () => true });
    const runGit: ScmCommandRunner = command => gitRunner({ ...command, env: { ...command.env, GIT_CONFIG_GLOBAL: devNull,
        GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'http:file' } });
    const read = (selection: { sha: string } | { sourceIntent: DeploymentSourceIntentV1 }) =>
        runWithRequesterScmCommandRunner(runGit, () => readDeploymentSourceIntentForHost({ request: { environment, ...selection,
        context: { externalActionExecutionAuthorization: authorization }, ...(native ? {} : { publishedGitProviders: ['github'] }) },
        host: { credentials: { token: 'fixture', encryption: null }, serverId: 'home', serverHttpBaseUrl: 'https://home.test',
            machineId: 'controller', async assertAuthority() {}, async resolveRepositoryRef(_repository, ref, context) {
                const result = await executeScmSourceReadForRequester(undefined, { pluginId: GITHUB_PLUGIN.manifest.id, localId: 'resolve-ref' }, { ref }, context);
                if (!result.ok) throw Object.assign(new Error(result.error), { code: result.errorCode });
                throw new Error('No requester executor in this fixture');
            }, async resolveRequesterIdentity() {
                return { kind: 'owner_person' as const, requester: { serverId: 'home', accountId: 'owner',
                    machineId: 'controller', installationId: 'installation' } };
            } } }));
    if (source === 'private') {
        await expect(read({ sha })).rejects.toMatchObject({ code: 'scm_ref_credential_unavailable' });
        expect(forge.requests).toHaveLength(0);
    } else if (source === 'unpushed' || source === 'unrelated remote') {
        await expect(read({ sha })).rejects.toMatchObject({ code: 'deployment_source_unpushed' });
    } else {
        const { sourceIntent } = await read({ sha });
        expect(sourceIntent).toMatchObject({ kind: 'repository', sha });
        // A deploy that waited for another one reads its admitted source again.
        await expect(read({ sourceIntent })).resolves.toMatchObject({ sourceIntent });
        expect(forge.requests.some(request => request.status === 200 && !request.hadAuthorizationHeader)).toBe(true);
    }
});

it('retains the Home Source purpose refusal and recovery through the deployment and public CLI result', async () => {
    const environment = createDeploymentEnvironmentDetailV1();
    const sourceIntent: DeploymentSourceIntentV1 = createDeploymentReceiptDetailV1().content.sourceIntent;
    if (sourceIntent.kind !== 'repository') throw new Error('Repository fixture required');
    // HTTP and the Machine signature are genuine boundaries; Source admission and failure projection stay real.
    const authorization = { ...ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'private-root-proof', binding: {
        accountId: 'owner', authentication: { kind: 'account', tokenEpoch: 1 }, serverIdentityId: 'home',
        machineId: 'controller', installationId: 'installation', custodianAccountId: 'owner', accountEncryptionMode: 'plain',
        actionId: 'deployments.deploy', requestId: 'upload-request', requestEnvelopeDigest: 'a'.repeat(43),
        target: { kind: 'machine', machineId: 'controller' }, environmentId: environment.environment.id,
    } }), requesterHttpProjection: { accountId: 'owner', serverId: 'home', serverIdentityId: 'home',
        serverHttpBaseUrl: 'https://home.test', accountEncryptionMode: 'plain', isCurrent: async () => true,
        createRequestHeaders: async () => ({ [EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER]: 'private-root-proof' }),
    } } satisfies ExternalActionExecutionAuthorizationV1;
    const sourceRead = vi.spyOn(axios, 'request').mockResolvedValue({ status: 401,
        data: { error: 'invalid_token', authorizationRefusal: 'deployment_child_http' } });
    let refusal: unknown;
    try {
        await readDeploymentSourceIntentForHost({ request: { environment, sourceIntent, requireWorkspace: false,
            context: { externalActionExecutionAuthorization: authorization } }, host: {
            credentials: { token: 'unused-host-token', encryption: null }, serverId: 'home', serverHttpBaseUrl: 'https://home.test',
            machineId: 'controller', async assertAuthority() {}, async resolveRequesterIdentity() {
                throw new Error('Provider source reads do not acquire a host workspace');
            },
        } });
    } catch (error) { refusal = error; }
    expect(sourceRead).toHaveBeenCalledOnce();
    const normalized = normalizeActionExecuteResult(projectDeploymentFailure('action_forbidden', refusal));
    if (normalized.ok) throw new Error('A refused Source read cannot become success');
    const result = projectCliActionFailure(normalized);
    expect(result).toMatchObject({ code: 'action_forbidden', details: {
        requiredFact: 'deployment_child_http', remedy: expect.any(String),
    }, failureCause: { phase: 'home.authorization.deployment_child_http', httpStatus: 401 } });
    expect(JSON.stringify(result)).not.toMatch(/private-root-proof|unused-host-token/u);
});

it('reads restore workspace rows under the signed public root while reading the Source under its own effect', async () => {
    const environment = createDeploymentEnvironmentDetailV1();
    const fixtureIntent = createDeploymentReceiptDetailV1().content.sourceIntent;
    if (fixtureIntent.kind !== 'repository') throw new Error('Repository fixture required');
    const runtime = await mountReviewedCheckoutGit();
    onTestFinished(() => runtime.dispose());
    const repository = await mkdtemp(join(tmpdir(), 'deployment-signed-restore-'));
    onTestFinished(() => rm(repository, { recursive: true, force: true }));
    const git = (args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
    git(['init', '--quiet']); git(['config', 'user.name', 'Source Fixture']); git(['config', 'user.email', 'source@example.test']);
    await writeFile(join(repository, 'compose.yaml'), 'services: {}');
    git(['add', '.']); git(['commit', '--quiet', '-m', 'Source for signed Restore']);
    const sourceIntent = { ...fixtureIntent, sha: git(['rev-parse', 'HEAD']) };
    const native = projectDeploymentNativeAdmissionV1('deployments.backups.restore', { serverId: 'home',
        environmentId: environment.environment.id, machineId: 'controller', installationId: 'installation',
        targetLinkId: 'target', deploymentId: 'capture-receipt', source: { kind: 'repository', snapshotId: 'backup' },
        expectedRevision: 1, mode: 'prepare' });
    const effects: string[] = [];
    // Signing and HTTP are genuine boundaries; retain real Source/Account row admission beneath them.
    const authorization = { ...ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'admitted-restore', binding: {
        accountId: 'owner', authentication: { kind: 'account', tokenEpoch: 1 }, serverIdentityId: 'home',
        machineId: 'controller', installationId: 'installation', custodianAccountId: 'owner', accountEncryptionMode: 'plain',
        actionId: 'deployments.backups.restore', requestId: 'restore-request', requestEnvelopeDigest: 'a'.repeat(43),
        target: { kind: 'machine', machineId: 'controller' }, environmentId: environment.environment.id, deploymentNativeAdmission: native,
    } }), requesterAccountProjection: { accountId: 'owner', serverId: 'home', accountEncryptionMode: 'plain',
        projectAccountRowCipher: createProjectAccountRowCipherV1({ mode: 'plain', material: null, randomBytes }), isCurrent: async () => true, readArtifact: async () => null },
        requesterHttpProjection: { accountId: 'owner', serverId: 'home', serverIdentityId: 'home', serverHttpBaseUrl: 'https://home.test',
            accountEncryptionMode: 'plain', isCurrent: async () => true, async createRequestHeaders(request) {
                effects.push(request.effectActionId);
                const admitted = request.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`
                    ? request.effectActionId === 'deployments.backups.restore' : request.effectActionId === 'projects.sources.read';
                return admitted ? { 'x-requester-proof': 'restore' } : null;
            } },
    } satisfies ExternalActionExecutionAuthorizationV1;
    mockProjectAccountRowsHttpBoundary([createPlainProjectAccountRefRow({ id: 'workspace', serverId: 'home',
        machineId: 'controller', rootPath: repository, createdAtMs: 1,
        source: { sourceId: sourceIntent.projectSourceId, revision: sourceIntent.sourceRevision } })]);
    vi.spyOn(axios, 'request').mockResolvedValue({ status: 200, data: ProjectSourcesReadOutputV1Schema.parse({ ok: true,
        canManage: true, source: { id: sourceIntent.projectSourceId, revision: sourceIntent.sourceRevision, name: 'App', audience: [],
            owner: { kind: 'account', accountId: 'owner' }, createdByAccountId: 'owner', repository: { protocol: 'https', provider: { id: 'github', kind: 'github', displayName: 'GitHub',
                baseUrl: 'https://github.com' }, repository: { nameWithOwner: 'example/app', cloneUrl: 'https://github.com/example/app.git' } } } }) });
    const context = { authority: 'present_user' as const, externalActionExecutionAuthorization: authorization,
        machineAdmission: { actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'controller',
            installationId: 'installation', role: 'use' as const, encryptionMode: 'plain' as const },
        verifyMachineAdmissionCurrent: async () => true };
    const identityOwner = createFilesystemEffectAdmission({ resolveHomeServerIdentityId: async () => 'home',
        resolveHostIdentity: async () => ({ machineId: 'controller', installationId: 'installation', custodianAccountId: 'owner' }) });
    const selected = await readDeploymentSourceIntentForHost({ request: { environment, sourceIntent, actionId: 'deployments.rollback', context },
        host: { credentials: { token: 'fixture', encryption: null }, serverId: 'home', serverHttpBaseUrl: 'https://home.test',
            machineId: 'controller', async assertAuthority() {}, async resolveRequesterIdentity(current) {
                const requester = await identityOwner.resolveActionRequester!(current);
                try { return requester.identity; } finally { await requester.dispose(); }
            } } });
    expect(selected.workspace?.rootPath).toBe(repository);
    expect(effects).toEqual(['projects.sources.read', 'deployments.backups.restore']);
});

it('uses the stored Compose definition for a Use redeploy without acquiring the member workspace', async () => {
    const environment = createDeploymentEnvironmentDetailV1();
    const document = 'services:\n  app:\n    image: nginx:1\n';
    environment.content.definition = { kind: 'stored', contentRevision: 1,
        composeDigest: `sha256:${createHash('sha256').update(document).digest('hex')}`,
        document, profiles: [], services: [], primaryService: 'app' };
    const workspaceReads = mockProjectAccountRowsHttpBoundary([createPlainProjectAccountRefRow({
        id: 'member-workspace', serverId: 'home', machineId: 'controller', rootPath: '/member/chosen-checkout',
        createdAtMs: 1, source: { sourceId: environment.environment.projectSourceId, revision: 1 },
    })]);
    const sourceReads = vi.spyOn(axios, 'request');
    const context = { authority: 'present_user' as const,
        machineAdmission: { actorAccountId: 'member', custodianAccountId: 'owner', machineId: 'controller',
            installationId: 'installation', role: 'use' as const, encryptionMode: 'plain' as const },
        verifyMachineAdmissionCurrent: async () => true };
    const identityOwner = createFilesystemEffectAdmission({ resolveHomeServerIdentityId: async () => 'home',
        resolveHostIdentity: async () => ({ machineId: 'controller', installationId: 'installation', custodianAccountId: 'owner' }) });
    const selected = await readDeploymentSourceIntentForHost({ request: { environment, context }, host: {
        credentials: { token: 'fixture', encryption: null }, serverId: 'home', serverHttpBaseUrl: 'https://home.test',
        machineId: 'controller', async assertAuthority() {}, async resolveRequesterIdentity(current) {
            const requester = await identityOwner.resolveActionRequester!(current);
            try { return requester.identity; } finally { await requester.dispose(); }
        },
    } });
    expect(selected.sourceIntent).toEqual(environment.content.definition);
    expect(selected.workspace).toBeUndefined();
    await expect(selected.assertSourceCurrent()).resolves.toBeUndefined();
    expect(workspaceReads).not.toHaveBeenCalled();
    expect(sourceReads).not.toHaveBeenCalled();
});

it.each([
    { actorAccountId: 'owner', session: false, enabled: true, direct: true },
    { actorAccountId: 'owner', session: true, enabled: false, direct: true },
    { actorAccountId: 'owner', session: true, enabled: true, direct: false },
    { actorAccountId: 'use-grantee', session: false, enabled: false, direct: true },
    { actorAccountId: 'use-grantee', session: false, enabled: true, direct: false },
    // The registry of a deployment platform selects the requester without a filesystem admission.
    { actorAccountId: 'owner', session: false, enabled: true, direct: true, platform: true },
    { actorAccountId: 'owner', session: true, enabled: false, direct: true, platform: true },
    { actorAccountId: 'owner', session: true, enabled: true, direct: false, platform: true },
    { actorAccountId: 'use-grantee', session: false, enabled: false, direct: true, platform: true },
    { actorAccountId: 'use-grantee', session: true, enabled: false, direct: true, platform: true },
    { actorAccountId: 'use-grantee', session: false, enabled: true, direct: false, platform: true },
])('acquires requester workspace only for admitted direct placement ($actorAccountId, session=$session, isolation=$enabled, platform=$platform)', async ({ actorAccountId, session, enabled, direct, platform }) => {
    const runtime = await mountReviewedCheckoutGit();
    onTestFinished(() => runtime.dispose());
    await withTempDir('deployment-source-requester-', async directory => {
        const repository = join(directory, 'repository');
        await mkdir(repository);
        const git = (args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
        git(['init', '--quiet']); git(['config', 'user.name', 'Source Fixture']); git(['config', 'user.email', 'source@example.test']);
        await writeFile(join(repository, 'compose.yaml'), 'services: {}');
        git(['add', '.']); git(['commit', '--quiet', '-m', 'Pinned source']);
        const environment = createDeploymentEnvironmentDetailV1();
        const receipt = createDeploymentReceiptDetailV1();
        if (receipt.content.sourceIntent.kind !== 'repository') throw new Error('Repository fixture required');
        const sourceIntent = { ...receipt.content.sourceIntent, sha: git(['rev-parse', 'HEAD']) };
        const rows = mockProjectAccountRowsHttpBoundary([createPlainProjectAccountRefRow({ id: 'workspace', serverId: 'home',
            machineId: 'controller', rootPath: repository, createdAtMs: 1, source: {
                sourceId: sourceIntent.projectSourceId, revision: sourceIntent.sourceRevision } })]);
        vi.spyOn(axios, 'request').mockResolvedValue({ status: 200, data: ProjectSourcesReadOutputV1Schema.parse({ ok: true,
            canManage: true, source: { id: sourceIntent.projectSourceId, revision: sourceIntent.sourceRevision, name: 'App',
                audience: [], owner: { kind: 'account', accountId: 'owner' }, createdByAccountId: 'owner', repository: { protocol: 'https', provider: {
                    id: 'github', kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' }, repository: {
                    nameWithOwner: 'example/app', cloneUrl: 'https://github.com/example/app.git' } } } }) });
        const context = { authority: 'present_user' as const, signal: new AbortController().signal,
            ...(session ? { actionCaller: { kind: 'session' as const, sessionId: 'build-session', starterDepth: 0, turnDepth: 0 } } : {}),
            machineAdmission: { actorAccountId, custodianAccountId: 'owner', machineId: 'controller',
                installationId: 'installation', role: 'use' as const, encryptionMode: 'plain' as const },
            verifyMachineAdmissionCurrent: async () => true };
        // The existing identity owner consumes held physical receiver facts and admitted ingress.
        const readAgentIsolation = () => ({ enabled, workspaceRoots: [], status: enabled
            ? { kind: 'unavailable' as const, code: 'provisioning_unavailable' as const } : { kind: 'disabled' as const } });
        const identityOwner = createFilesystemEffectAdmission({ resolveHomeServerIdentityId: async () => 'home', readAgentIsolation,
            resolveHostIdentity: async () => ({ machineId: 'controller', installationId: 'installation', custodianAccountId: 'owner' }) });
        const host = { credentials: { token: 'fixture', encryption: null }, serverId: 'home', serverHttpBaseUrl: 'https://home.test',
            machineId: 'controller', async assertAuthority() { context.signal.throwIfAborted(); },
            async resolveRequesterIdentity(current: import('@happier-dev/protocol').ActionExecutorContext) {
                if (platform) return selectHostRequesterWorkspaceIdentity({ actionContext: current, hostHomeServerIdentityId: 'home',
                    hostCustodianAccountId: 'owner', hostExecutionTarget: { machineId: 'controller', installationId: 'installation' },
                }, readAgentIsolation);
                const requester = await identityOwner.resolveActionRequester!(current);
                try { return { ...requester.identity, canExecuteWorkspaceOnDaemon: requester.canExecuteWorkspaceOnDaemon }; }
                finally { await requester.dispose(); }
            } };
        const phases: string[] = [];
        const port = createDeploymentSourceMaterializationPort({ registry: createDeploymentGitRegistry(),
            onProgress: phase => { phases.push(phase); }, async admit() {
                const selected = await readDeploymentSourceIntentForHost({ host, request: { environment, sourceIntent, context } });
                return { environmentId: environment.environment.id, deploymentId: receipt.deployment.id,
                    environmentInstanceId: 'fixture-instance', machineId: 'controller', installationId: 'installation',
                    deploymentRoot: join(directory, 'deployments'), artifactDirectory: join(directory, 'artifacts'),
                    sourcePath: selected.workspace!.rootPath, commitSha: sourceIntent.sha, assertCurrent: host.assertAuthority };
            } });
        const operation = port.materialize({ environmentId: environment.environment.id, deploymentId: receipt.deployment.id });
        if (direct) {
            const source = await operation;
            expect(await readFile(join(source.rootPath, 'compose.yaml'), 'utf8')).toBe('services: {}');
            expect(phases).toEqual(['export', 'materialize']);
            await source.abort();
        } else {
            await expect(operation).rejects.toMatchObject({ code: 'agent_isolation_unavailable' });
            expect(rows).not.toHaveBeenCalled();
            expect(phases).toEqual([]);
        }
    });
});

it.each([true, false])('captures an admitted exact provider Git commit without a local workspace (Compose: %s) and retains Source currentness', async hasCompose => {
    const environment = createDeploymentEnvironmentDetailV1();
    const sourceIntent: DeploymentSourceIntentV1 = createDeploymentReceiptDetailV1().content.sourceIntent;
    if (sourceIntent.kind !== 'repository') throw new Error('Repository fixture required');
    if (!hasCompose) {
        if (environment.content.definition.kind !== 'repository') throw new Error('Repository fixture required');
        delete environment.content.definition.compose;
        delete sourceIntent.compose;
    }
    const source = ProjectSourcesReadOutputV1Schema.parse({ ok: true, canManage: true, source: {
        id: sourceIntent.projectSourceId, revision: sourceIntent.sourceRevision, name: 'App', audience: [],
        owner: { kind: 'account', accountId: 'owner' }, createdByAccountId: 'owner', repository: { protocol: 'https', provider: { id: 'github', kind: 'github', displayName: 'GitHub',
            baseUrl: 'https://github.com' }, repository: { nameWithOwner: 'example/app', cloneUrl: 'https://github.com/example/app.git' } },
    } });
    const workspaceReads = mockProjectAccountRowsHttpBoundary([]);
    vi.spyOn(axios, 'request').mockResolvedValue({ status: 200, data: source });
    let current = true;
    const host = { credentials: { token: 'fixture', encryption: null }, serverId: 'home', serverHttpBaseUrl: 'https://home.test',
        machineId: 'controller', async resolveRequesterIdentity() { return { kind: 'unknown' as const, reason: 'requester_authority_unavailable' as const }; },
        async assertAuthority() {
            if (!current) throw Object.assign(new Error('action_forbidden'), { code: 'action_forbidden' });
        }, async resolveRepositoryRef() { throw new Error('Explicit SHA must not acquire SCM credentials'); } };
    const captured = await readDeploymentSourceIntentForHost({ host,
        request: { environment, sourceIntent, context: {}, requireWorkspace: false } });
    expect(captured.sourceIntent).toEqual(sourceIntent);
    expect(captured.workspace).toBeUndefined();
    const bySha = await readDeploymentSourceIntentForHost({ host,
        request: { environment, sha: sourceIntent.sha, context: {}, requireWorkspace: false } });
    expect(bySha.sourceIntent).toEqual(sourceIntent);
    expect(bySha.workspace).toBeUndefined();
    expect(workspaceReads).not.toHaveBeenCalled();
    await expect(captured.assertSourceCurrent()).resolves.toBeUndefined();
    if (!source.ok) throw new Error('Source fixture required');
    source.source.revision++;
    await expect(captured.assertSourceCurrent()).rejects.toMatchObject({ code: 'deployment_conflict' });
    source.source.revision--;
    source.source.id = 'substituted-source';
    await expect(captured.assertSourceCurrent()).rejects.toMatchObject({ code: 'target_mismatch' });
    source.source.id = sourceIntent.projectSourceId;
    current = false;
    await expect(captured.assertSourceCurrent()).rejects.toMatchObject({ code: 'action_forbidden' });
});

async function mountReviewedCheckoutGit() {
    return createAuthoredAdmittedPluginRuntimeFixture({
        controller: pluginReloadController,
        plugins: [{ manifest: GIT_PLUGIN.manifest,
            files: { [GIT_PLUGIN.manifest.entrypoints!.daemon!]: 'export function activate() {}' },
            instantiateCommittedModule: () => ({ activate: GIT_PLUGIN.activate }) }],
        resolveContributes: async happyHomeDir => createResolvedContributionRegistry(projectLoadedPluginContributes({
            loadResult: await loadInstalledPlugins({ happyHomeDir }), provenance: 'external',
        })),
    });
}

it('refuses a proven writable host folder in Duplicate using the selected Compose captured by folder preview', async () => {
    const runtime = await mountReviewedCheckoutGit();
    onTestFinished(() => runtime.dispose());
    await withTempDir('duplicate-folder-preview-', async rootPath => {
        await writeFile(join(rootPath, 'selected.yaml'), 'services: { db: { image: postgres, volumes: ["/fixture/shared:/data"] } }');
        mockProjectAccountRowsHttpBoundary([createPlainProjectAccountRefRow({ id: 'folder', serverId: 'home',
            machineId: 'controller', rootPath, createdAtMs: 1 })]);
        const host = { credentials: { token: 'fixture', encryption: null }, serverId: 'home',
            serverHttpBaseUrl: 'https://home.test', machineId: 'controller', async assertAuthority() {},
            async resolveRequesterIdentity() {
                return { kind: 'owner_person' as const, requester: { serverId: 'home', accountId: 'owner',
                    machineId: 'controller', installationId: 'installation' } };
            } };
        const selection = { kind: 'folder' as const, workspaceId: 'folder',
            compose: { path: './selected.yaml', profiles: [], services: [] } };
        await expect(previewDeploymentFolderOnHost(selection, {}, host)).resolves.toMatchObject({ kind: 'folder' });
        await expect(previewDeploymentFolderOnHost(selection, {}, host, {
            sourceEnvironmentId: 'source', sourceRevision: 1, included: ['definition:folder'], omitted: [],
        }).catch(projectDeploymentException)).resolves.toMatchObject({
            ok: false, errorCode: 'copy_volume_not_isolated', details: { service: 'db' },
        });
    });
});

it.each([
    ['Upload', 'no checkout row'], ['Upload', 'removed checkout'], ['Upload', 'non-Git checkout'],
    ['pinned Upload', 'no checkout row'], ['pinned Upload', 'removed checkout'], ['pinned Upload', 'non-Git checkout'],
    ['published Git', 'no checkout row'], ['published Git', 'removed checkout'], ['published Git', 'non-Git checkout'],
    ['pinned Upload', 'folders outside the requester rows'], ['published Git', 'folders outside the requester rows'],
] as const)('offers to check out a repository for %s with %s', async (method, observation) => {
    const environment = createDeploymentEnvironmentDetailV1();
    environment.content.definition = { kind: 'repository', ref: 'release' };
    const sourceIntent: DeploymentSourceIntentV1 = createDeploymentReceiptDetailV1().content.sourceIntent;
    if (sourceIntent.kind !== 'repository') throw new Error('Repository fixture required');
    const directory = await mkdtemp(join(tmpdir(), 'deployment-checkout-'));
    onTestFinished(() => rm(directory, { recursive: true, force: true }));
    const runtime = await mountReviewedCheckoutGit();
    onTestFinished(() => runtime.dispose());
    const occupied = observation === 'folders outside the requester rows';
    if (occupied) {
        vi.stubEnv('HOME', directory);
        vi.stubEnv('USERPROFILE', directory);
        onTestFinished(() => { vi.unstubAllEnvs(); });
        await mkdir(join(directory, 'src', 'app'), { recursive: true });
        await mkdir(join(directory, 'src', 'app-2'));
    }
    mockProjectAccountRowsHttpBoundary(observation !== 'no checkout row' && !occupied ? [createPlainProjectAccountRefRow({
        id: 'checkout', serverId: 'home', machineId: 'controller',
        rootPath: observation === 'removed checkout' ? join(directory, 'removed') : directory,
        createdAtMs: 1, source: { sourceId: sourceIntent.projectSourceId, revision: sourceIntent.sourceRevision },
    })] : []);
    const source = ProjectSourcesReadOutputV1Schema.parse({ ok: true, canManage: true, source: {
        id: sourceIntent.projectSourceId, revision: sourceIntent.sourceRevision, name: 'App', audience: [], owner: { kind: 'account', accountId: 'owner' }, createdByAccountId: 'owner',
        defaultRef: 'main', subdir: 'workers/site',
        repository: { protocol: 'https', provider: { id: 'github', kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' },
            repository: { nameWithOwner: 'example/app', cloneUrl: 'https://github.com/example/app.git' } },
    } });
    vi.spyOn(axios, 'request').mockResolvedValue({ status: 200, data: source });
    const context = { authority: 'present_user' as const, signal: new AbortController().signal,
        machineAdmission: { actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'controller',
            installationId: 'installation', role: 'use' as const, encryptionMode: 'plain' as const },
        verifyMachineAdmissionCurrent: async () => true };
    const identityOwner = createFilesystemEffectAdmission({ resolveHomeServerIdentityId: async () => 'home',
        resolveHostIdentity: async () => ({ machineId: 'controller', installationId: 'installation', custodianAccountId: 'owner' }) });
    const host = { credentials: { token: 'fixture', encryption: null }, serverId: 'home',
        serverHttpBaseUrl: 'https://home.test', machineId: 'controller', async assertAuthority() {},
        async resolveRequesterIdentity(current: import('@happier-dev/protocol').ActionExecutorContext) {
            const requester = await identityOwner.resolveActionRequester!(current);
            try { return requester.identity; } finally { await requester.dispose(); }
        } };
    // The checkout can be absent even when the Account retains a row for it.
    const publishedGit = method === 'published Git';
    const missingCheckout = await readDeploymentSourceIntentForHost({ host, request: { environment, context,
        requireWorkspace: !publishedGit,
        ...(publishedGit ? { publishedGitProviders: ['github'], sha: sourceIntent.sha }
            : method === 'pinned Upload' ? { sha: sourceIntent.sha } : {}),
    } })
        .then(() => { throw new Error('A missing checkout cannot select a source'); }, (error: unknown) => error);
    const failure = normalizeActionExecuteResult(projectDeploymentException(missingCheckout));
    if (failure.ok) throw new Error('A missing checkout cannot become success');
    const publicFailure = projectCliActionFailure(failure);
    expect(publicFailure).toMatchObject({ code: 'deployment_source_checkout_required',
        details: { requiredFact: 'deploymentActionResult', remedy: expect.any(String) } });
    // Replay the returned input unchanged through the same schema as the public projects.open Action.
    const nextAction = (publicFailure.details as { nextAction?: { input?: unknown } } | undefined)?.nextAction;
    const open = OpenProjectInputV1Schema.parse(nextAction?.input);
    expect(nextAction).toMatchObject({ kind: 'action', actionId: 'projects.open', input: { serverId: 'home', machineId: 'controller',
        source: { kind: 'source', id: sourceIntent.projectSourceId, revision: sourceIntent.sourceRevision, selector: {
            // The Source reader's canonical selector, including its qualified provider id.
            protocol: 'https', provider: { id: 'happier.scm.forge.github/github', kind: 'github', displayName: 'GitHub',
                baseUrl: 'https://github.com' },
            repository: { nameWithOwner: 'example/app', cloneUrl: 'https://github.com/example/app.git' } } } } });
    expect(open.materialization).toMatchObject({ kind: 'clone', destinationDirectoryName: occupied ? 'app-3' : 'app' });
    if (open.source.kind !== 'source') throw new Error('Projects Open must use the recorded Source');
    expect(open.source.defaultRef).toBe('main');
    await expect(admitProjectSourceSelectionV1({ serverId: open.serverId, sourceId: open.source.id,
        captured: open.source, ...(open.ref === undefined ? {} : { ref: open.ref }), async readSource() { return source; } })).resolves.toMatchObject({
        kind: 'admitted', ref: 'release', subdir: 'workers/site',
    });
    // The app keeps its navigate route from the same recovery owner.
    expect(readDeploymentRefusalRecoveryV1(publicFailure.code, publicFailure.details)).toMatchObject({
        nextAction: { kind: 'navigate', destination: 'source', label: 'Open checkout' } });
    await expect(readDeploymentSourceIntentForHost({ host, request: { environment, requireWorkspace: false, context } }))
        .rejects.toMatchObject({ code: 'deployment_source_unavailable' });
});


it.each([
    ['Upload', 'removed', true], ['pinned Upload', 'removed', true],
    ['published Git', 'removed', true], ['pinned Upload', 'main only', true], ['pinned Upload', 'main only', false],
] as const)('selects the reviewed checkout for %s with an old %s checkout and a replacement: %s', async (method, oldCheckout, addReplacement) => {
    const runtime = await mountReviewedCheckoutGit();
    onTestFinished(() => runtime.dispose());
    await withTempDir('deployment-checkout-reopened-', async directory => {
        const git = (...args: string[]) => execFileSync('git', args, { cwd: directory, encoding: 'utf8' }).trim();
        git('init', '--quiet', '--initial-branch=release');
        await writeFile(join(directory, 'index.html'), 'replacement checkout');
        git('add', 'index.html');
        git('-c', 'user.name=Source Fixture', '-c', 'user.email=source@example.test', 'commit', '--quiet', '-m', 'Reviewed release');
        const sha = git('rev-parse', 'HEAD');
        const environment = createDeploymentEnvironmentDetailV1();
        environment.content.definition = { kind: 'repository', ref: 'release' };
        const sourceId = environment.environment.projectSourceId;
        const workspaceRow = (id: string, rootPath: string, createdAtMs: number) => createPlainProjectAccountRefRow({
            id, serverId: 'home', machineId: 'controller', rootPath, createdAtMs, source: { sourceId, revision: 1 },
        });
        await withTempDir('deployment-old-checkout-', async mainDir => {
            if (oldCheckout === 'main only') {
                const main = (...args: string[]) => execFileSync('git', args, { cwd: mainDir, encoding: 'utf8' }).trim();
                main('init', '--quiet', '--initial-branch=main');
                await writeFile(join(mainDir, 'index.html'), 'unrelated main checkout');
                main('add', 'index.html');
                main('-c', 'user.name=Source Fixture', '-c', 'user.email=source@example.test', 'commit', '--quiet', '-m', 'Main only');
                expect(main('rev-parse', 'HEAD')).not.toBe(sha);
            }
            mockProjectAccountRowsHttpBoundary([
                workspaceRow('old', oldCheckout === 'removed' ? join(directory, 'removed') : mainDir, 1),
                ...(addReplacement ? [workspaceRow('new', directory, 2)] : []),
            ]);
            vi.spyOn(axios, 'request').mockResolvedValue({ status: 200, data: ProjectSourcesReadOutputV1Schema.parse({
                ok: true, canManage: true, source: { id: sourceId, revision: 1, name: 'App', audience: [],
                    owner: { kind: 'account', accountId: 'owner' }, createdByAccountId: 'owner', repository: { protocol: 'https', provider: { id: 'github', kind: 'github',
                        displayName: 'GitHub', baseUrl: 'https://github.com' }, repository: {
                        nameWithOwner: 'example/app', cloneUrl: 'https://github.com/example/app.git' } } },
            }) });
            const publishedGit = method === 'published Git';
            const source = readDeploymentSourceIntentForHost({ request: { environment, context: {}, requireWorkspace: !publishedGit,
                ...(publishedGit ? { publishedGitProviders: ['github'], sha } : method === 'pinned Upload' ? { sha } : {}) },
                host: { credentials: { token: 'fixture', encryption: null }, serverId: 'home', serverHttpBaseUrl: 'https://home.test',
                    machineId: 'controller', async assertAuthority() {}, async resolveRepositoryRef() { return sha; },
                    async resolveRequesterIdentity() {
                        return { kind: 'owner_person' as const, requester: { serverId: 'home', accountId: 'owner',
                            machineId: 'controller', installationId: 'installation' } };
                    } } });
            if (!addReplacement) {
                await expect(source).rejects.toMatchObject({ code: 'deployment_source_checkout_required' });
            } else {
                await expect(source).resolves.toMatchObject({ workspace: { id: 'new', rootPath: directory },
                    sourceIntent: { kind: 'repository', sha } });
            }
        });
    });
});

it('selects the retained serving stored U for Add after an undeployed edit B, while ordinary deploy stays strict', async () => {
    const environment = createDeploymentEnvironmentDetailV1();
    const serving = { kind: 'stored' as const, contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}`,
        document: 'services:\n  app:\n    image: nginx:1\n', profiles: [], services: ['app'] };
    environment.content.definition = { ...serving, contentRevision: 2, composeDigest: `sha256:${'b'.repeat(64)}`,
        document: 'services:\n  app:\n    image: nginx:2\n' };
    const host = { credentials: { token: 'fixture', encryption: null }, serverId: 'home',
        serverHttpBaseUrl: 'https://home.test', machineId: 'controller', async assertAuthority() {},
        async resolveRequesterIdentity(): Promise<never> { throw new Error('Stored source needs no workspace'); } };
    await expect(readDeploymentSourceIntentForHost({ host, request: { environment, sourceIntent: serving,
        actionId: 'deployments.deploy', context: {} } })).rejects.toMatchObject({ code: 'deployment_conflict' });
    const selected = await readDeploymentSourceIntentForHost({ host, request: { environment,
        sourceIntent: serving, retainedSourceIntent: serving, actionId: 'deployments.deploy', context: {} } });
    expect(selected.sourceIntent).toEqual(serving);
    expect(selected.sourceIntent).not.toEqual(environment.content.definition);
    expect(selected.workspace).toBeUndefined();
});

it.each(["unpinned", "pinned"] as const)("runs admitted daemon workspace Git reads without agentIsolation for published Git deploys (%s)", async mode => {
    await withTempDir("deployment-agent-isolation-published-", async checkout => {
        const git = (args: string[]) => execFileSync("git", args, { cwd: checkout, encoding: "utf8" }).trim();
        git(["init", "--quiet", "--initial-branch=main"]);
        git(["config", "user.name", "Source Fixture"]);
        git(["config", "user.email", "source@example.test"]);
        await writeFile(join(checkout, "index.html"), "reviewed");
        git(["add", "."]);
        git(["commit", "--quiet", "-m", "Reviewed source"]);
        const sha = git(["rev-parse", "HEAD"]);
        const runtime = await createAdmittedPluginRuntimeFixture({
            controller: pluginReloadController,
            runtimeOptions: {
                pluginIds: ["happier.scm.backend.git"],
                agentIsolation: {
                    read: () => ({
                        enabled: true,
                        memberProvisioning: "linuxUsersV1",
                        status: { kind: "effective", platform: "linux", agentUser: "happier-agent" },
                        workspaceRoots: [checkout],
                    }),
                },
            },
        });
        onTestFinished(() => runtime.dispose());
        const environment = createDeploymentEnvironmentDetailV1();
        environment.content.definition = { kind: "repository", ref: "main" };
        const sourceId = environment.environment.projectSourceId;
        mockProjectAccountRowsHttpBoundary([createPlainProjectAccountRefRow({
            id: "workspace", serverId: "home", machineId: "controller", rootPath: checkout, createdAtMs: 1,
            source: { sourceId, revision: 1 },
        })]);
        vi.spyOn(axios, "request").mockResolvedValue({
            status: 200,
            data: repositorySourceRead(sourceId, 1),
        });
        const resolveRepositoryRef = vi.fn(async () => sha);
        const selected = await readDeploymentSourceIntentForHost({
            request: {
                environment,
                context: {},
                requireWorkspace: false,
                publishedGitProviders: ["github"],
                ...(mode === "pinned" ? { sha } : {}),
            },
            host: {
                credentials: { token: "fixture", encryption: null },
                serverId: "home",
                serverHttpBaseUrl: "https://home.test",
                machineId: "controller",
                async assertAuthority() {},
                resolveRepositoryRef,
                async resolveRequesterIdentity() {
                    return {
                        kind: "owner_person" as const,
                        requester: { serverId: "home", accountId: "owner", machineId: "controller", installationId: "installation" },
                    };
                },
            },
        });
        expect(selected.sourceIntent).toMatchObject({ kind: "repository", sha });
        expect(resolveRepositoryRef).toHaveBeenCalledWith(expect.any(Object), "refs/heads/main", {});
    });
});

it("exports an admitted own-server repository commit without agentIsolation when the daemon plugin runtime has agentIsolation enabled", async () => {
    await withTempDir("deployment-agent-isolation-export-", async directory => {
        const checkout = join(directory, "checkout");
        const deploymentRoot = join(directory, "deployments");
        const artifactDirectory = join(directory, "artifacts");
        await mkdir(checkout, { recursive: true });
        await mkdir(deploymentRoot, { recursive: true });
        await mkdir(artifactDirectory, { recursive: true });
        const git = (args: string[]) => execFileSync("git", args, { cwd: checkout, encoding: "utf8" }).trim();
        git(["init", "--quiet", "--initial-branch=main"]);
        git(["config", "user.name", "Source Fixture"]);
        git(["config", "user.email", "source@example.test"]);
        await writeFile(join(checkout, "index.html"), "reviewed");
        git(["add", "."]);
        git(["commit", "--quiet", "-m", "Reviewed source"]);
        const sha = git(["rev-parse", "HEAD"]);
        const runtime = await createAdmittedPluginRuntimeFixture({
            controller: pluginReloadController,
            runtimeOptions: {
                pluginIds: ["happier.scm.backend.git"],
                agentIsolation: {
                    read: () => ({
                        enabled: true,
                        memberProvisioning: "linuxUsersV1",
                        status: { kind: "effective", platform: "linux", agentUser: "happier-agent" },
                        workspaceRoots: [checkout],
                    }),
                },
            },
        });
        onTestFinished(() => runtime.dispose());
        const port = createDeploymentSourceMaterializationPort({
            async admit() {
                return {
                    environmentId: "env-1",
                    environmentInstanceId: "env-inst-1",
                    deploymentId: "dep-1",
                    machineId: "controller",
                    installationId: "installation",
                    sourcePath: checkout,
                    commitSha: sha,
                    deploymentRoot,
                    artifactDirectory,
                    async assertCurrent() {},
                };
            },
        });
        const materialized = await port.materialize({ environmentId: "env-1", deploymentId: "dep-1" });
        expect(materialized.manifestFingerprint).toBeTruthy();
        expect(await readFile(join(materialized.rootPath, "index.html"), "utf8")).toBe("reviewed");
    });
});

it.each([
    'branch acquisition',
    'pull request materialization',
    'partial checkout acquisition',
    'explicit compact commit acquisition',
    'explicit typed commit acquisition',
    'partial checkout export',
] as const)(
    'keeps Machine Git custody for a member’s %s', async mode => {
    const runtime = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
        runtimeOptions: { pluginIds: ['happier.scm.backend.git'] } });
    onTestFinished(() => runtime.dispose());
    const ownerAuthorization = 'Basic machine-owner-fixture';
    const forge = await startGitSmartHttpFixture({ authorization: ownerAuthorization });
    onTestFinished(() => forge.close());
    const cloneUrl = 'https://deploy-test.invalid/example/app.git';
    const gitRunner = createHostScmCommandRunner({ isCurrent: () => true });
    const fetches: Array<{ succeeded: boolean; diagnostic: string }> = [];
    const runGit: ScmCommandRunner = async command => {
        // The fixture replaces a real HTTPS remote with loopback HTTP at the process boundary.
        // Keep the composed runtime's credential configuration intact for both callers.
        const result = await gitRunner({ ...command, env: { ...command.env, GIT_CONFIG_GLOBAL: devNull,
            GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'http:file' } });
        if (command.args[0] === 'fetch') fetches.push({ succeeded: result.success, diagnostic: result.stderr });
        return result;
    };
    const environment = createDeploymentEnvironmentDetailV1();
    environment.content.definition = { kind: 'repository', ref: forge.branch };
    const sourceId = environment.environment.projectSourceId;
    vi.spyOn(axios, 'request').mockResolvedValue({ status: 200, data: ProjectSourcesReadOutputV1Schema.parse({
        ok: true, canManage: true, source: { id: sourceId, revision: 1, name: 'App', audience: [],
            owner: { kind: 'account', accountId: 'owner' }, createdByAccountId: 'owner', repository: { protocol: 'https', provider: { id: 'github', kind: 'github',
                displayName: 'GitHub', baseUrl: 'https://deploy-test.invalid' }, repository: { nameWithOwner: 'example/app', cloneUrl } } },
    }) });
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: forge.sourceRepositoryPath, encoding: 'utf8' }).trim();
    const pullRequest = mode === 'pull request materialization';
    const explicitCommit = mode === 'explicit compact commit acquisition' || mode === 'explicit typed commit acquisition';
    const missingCommit = mode === 'partial checkout acquisition';
    const partial = missingCommit || mode === 'partial checkout export';
    const missingObject = explicitCommit || missingCommit ? sha : execFileSync('git', ['rev-parse', `${sha}:sentinel.txt`],
        { cwd: forge.sourceRepositoryPath, encoding: 'utf8' }).trim();
    if (partial) execFileSync('git', ['config', 'uploadpack.allowFilter', 'true'], { cwd: forge.bareRepositoryPath });
    const objectIsLocal = (checkout: string) => spawnSync('git', ['cat-file', '-e', missingObject], {
        cwd: checkout, env: { ...process.env, GIT_NO_LAZY_FETCH: '1' }, stdio: 'pipe',
    }).status === 0;

    if (pullRequest) {
        execFileSync('git', ['update-ref', 'refs/pull/42/head', sha], { cwd: forge.bareRepositoryPath });
        const repository = { kind: 'github' as const, deployment: 'https://deploy-test.invalid', repository: 'example/app' };
        environment.content.definition = { kind: 'repository', ref: sha };
        environment.content.previewProvenance = { v: 1, templateEnvironmentId: 'template', runtimeTargetLinkId: 'runtime',
            repository, headRepository: repository, pullRequestId: '123', pullRequestNumber: 42,
            author: { id: '123', login: 'author' } };
    }
    const identityOwner = createFilesystemEffectAdmission({ resolveHomeServerIdentityId: async () => 'home',
        readAgentIsolation: () => ({ enabled: false, workspaceRoots: [], status: { kind: 'disabled' } }),
        resolveHostIdentity: async () => ({ machineId: 'controller', installationId: 'installation', custodianAccountId: 'owner' }) });
    const host = { credentials: { token: 'fixture', encryption: null }, serverId: 'home', serverHttpBaseUrl: 'https://home.test',
        machineId: 'controller', async assertAuthority() {}, async resolveRepositoryRef() { return sha; },
        async resolveRequesterIdentity(context: import('@happier-dev/protocol').ActionExecutorContext) {
            const requester = await identityOwner.resolveActionRequester!(context);
            try { return { ...requester.identity, canExecuteWorkspaceOnDaemon: requester.canExecuteWorkspaceOnDaemon }; }
            finally { await requester.dispose(); }
        } };
    const read = async (actorAccountId: string, branchInCheckout = false) => {
        withdrawActiveProjectAccountRowsSnapshot();
        const checkout = join(forge.rootDirectory, actorAccountId);
        await mkdir(checkout);
        const git = (args: string[]) => execFileSync('git', args, { cwd: checkout, encoding: 'utf8' });
        if (explicitCommit) {
            // A complete checkout of main cannot lazily fetch the selected branch's missing commit.
            git(['clone', '--quiet', '--single-branch', '--branch', 'main', pathToFileURL(forge.bareRepositoryPath).href, '.']);
            git(['remote', 'set-url', 'origin', cloneUrl]);
            expect(objectIsLocal(checkout)).toBe(false);
        } else if (partial) {
            // Use a file transport with no credentials. Each caller gets a fresh partial checkout.
            git(['clone', '--quiet', '--single-branch', '--branch', missingCommit ? 'main' : forge.branch,
                '--filter=blob:none', '--no-checkout', pathToFileURL(forge.bareRepositoryPath).href, '.']);
            expect(objectIsLocal(checkout), 'fixture must initially have only a promise for the object').toBe(false);
        } else {
            git(['init', '--quiet']);
            git(['remote', 'add', 'origin', cloneUrl]);
            if (branchInCheckout) git(['fetch', '--quiet', pathToFileURL(forge.bareRepositoryPath).href,
                `refs/heads/${forge.branch}:refs/heads/${forge.branch}`, `refs/heads/${forge.branch}:refs/remotes/origin/${forge.branch}`]);
        }
        if (!partial) {
            git(['config', 'url.' + forge.url + '.insteadOf', cloneUrl]);
            git(['config', 'http.proxy', '']);
            git(['config', 'http.extraHeader', 'Authorization: ' + ownerAuthorization]);
        }
        mockProjectAccountRowsHttpBoundary([createPlainProjectAccountRefRow({ id: 'workspace', serverId: 'home',
            machineId: 'controller', rootPath: checkout, createdAtMs: 1, source: { sourceId, revision: 1 } })]);
        const commit = mode === 'explicit typed commit acquisition' ? {
            sourceIntent: { kind: 'repository', projectSourceId: sourceId, sourceRevision: 1, sha } satisfies DeploymentSourceIntentV1,
        } : explicitCommit || missingCommit ? { sha } : {};
        return runWithRequesterScmCommandRunner(runGit, async () => {
            const captured = await readDeploymentSourceIntentForHost({ host, request: { environment, actionId: 'deployments.deploy',
                ...commit,
                context: { authority: 'present_user', machineAdmission: { actorAccountId, custodianAccountId: 'owner',
                    machineId: 'controller', installationId: 'installation', role: 'manage', encryptionMode: 'plain' },
                    verifyMachineAdmissionCurrent: async () => true } } });
            if (pullRequest || mode === 'partial checkout export') {
                expect(captured.sourceIntent).toMatchObject({ kind: 'repository', sha,
                    ...(pullRequest ? { pullRequestHead: { number: 42 } } : {}) });
                const deploymentRoot = join(forge.rootDirectory, `deployment-${actorAccountId}`);
                await mkdir(deploymentRoot);
                const request = { environmentId: environment.environment.id, deploymentId: actorAccountId };
                const port = createDeploymentSourceMaterializationPort({
                    async admit() {
                        return { ...request, environmentInstanceId: 'instance', machineId: 'controller',
                            installationId: 'installation', deploymentRoot, artifactDirectory: join(forge.rootDirectory, 'artifacts'),
                            ...selectDeploymentSourceMaterializationForHost(captured), assertCurrent: captured.assertSourceCurrent };
                    },
                });
                const materialized = await port.materialize(request);
                try {
                    expect(await readFile(join(materialized.rootPath, 'sentinel.txt'), 'utf8')).toBe('selected branch\n');
                } finally {
                    await materialized.abort();
                }
            }
            return captured;
        });
    };

    const ownerRead = read('owner');
    if (explicitCommit) {
        await expect(ownerRead).resolves.toMatchObject({ sourceIntent: { kind: 'repository', sha } });
        expect(objectIsLocal(join(forge.rootDirectory, 'owner'))).toBe(true);
        const successfulOwnerRequests = forge.requests.filter(request => request.status === 200).length;
        expect(successfulOwnerRequests).toBeGreaterThan(0);
        await expect(read('member')).rejects.toMatchObject({ code: expect.stringMatching(/^deployment_source_(?:unavailable|checkout_required)$/) });
        expect(objectIsLocal(join(forge.rootDirectory, 'member'))).toBe(false);
        expect(forge.requests.filter(request => request.status === 200)).toHaveLength(successfulOwnerRequests);
        return;
    }
    const owner = await ownerRead.catch(error => {
        throw new Error(JSON.stringify({ fetches, requests: forge.requests }), { cause: error });
    });
    expect(owner).toMatchObject({ sourceIntent: { kind: 'repository', sha } });
    if (partial) {
        expect(objectIsLocal(join(forge.rootDirectory, 'owner'))).toBe(true);
        await expect(read('member')).rejects.toMatchObject({ code: expect.stringMatching(/^deployment_source_(?:unavailable|checkout_required)$/) });
        expect(objectIsLocal(join(forge.rootDirectory, 'member'))).toBe(false);
        return;
    }
    const ownerRequests = forge.requests.length;
    expect(ownerRequests).toBeGreaterThan(0);
    await expect(read('member')).rejects.toMatchObject({ code: 'deployment_source_unavailable' });
    // Without a Git sign-in of their own, a member still deploys the branch the checkout holds.
    if (!pullRequest) await expect(read('member-of-checkout', true)).resolves.toMatchObject({ sourceIntent: { kind: 'repository', sha } });
    // The member's request never reaches the repository through the owner's Git configuration.
    expect(forge.requests).toHaveLength(ownerRequests);
});
