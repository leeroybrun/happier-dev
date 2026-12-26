import axios from 'axios';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { QualifiedConnectedAccountPurposeBindingsV1 } from '@happier-dev/protocol';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol/machines/machineStoredContent';
import { createProjectAccountRowCipherV1 } from '@happier-dev/protocol/projects/projectAccountRowCipherV1';
import type { ProjectAccountRowV1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import type { RpcHandler, RpcHandlerContext, RpcHandlerRegistrar } from '@/api/rpc/types';
import type { HostAgentIsolationLaunchSnapshot } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { readAgentLaunchFrame } from '@/daemon/agentIsolation/agentLaunchFrame';
import { deriveAgentIsolationMemberIdentity } from '@/daemon/agentIsolation/provisioning';
import { createConnectedAccountPurposeBindingOwner } from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import { createInstalledFilesystemMachineFixture } from '@/daemon/testkit/installedFilesystemMachineFixture';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { startGitSmartHttpFixture } from '@/testkit/scm/gitSmartHttpFixture';
import { logger } from '@/ui/logger';
import type { ProjectOpenRuntime } from '@/workspaces/activation/openProject';
import { workspaceCheckoutNativeBoundary as boundary } from '@/workspaces/activation/workspaceCheckoutNative.testkit';
import { withdrawActiveProjectAccountRowsSnapshot } from '@/workspaces/projectAccountRows';
import { createProjectAccountRowsHttpBoundary } from '@/workspaces/projectAccountRows.testkit';
import { createProjectSetupTrustRowCipher } from '@/workspaces/projectSetup/projectSetupTrust';
import { GIT_PLUGIN } from '../../../../../../packages/plugins/scm-git/src/manifest';
import { PLUGIN_MANIFEST as GITHUB } from '../../../../../../packages/plugins/scm-github/src/manifest';
import { registerProjectOpenRpcHandlers } from './registerProjectOpenRpcHandlers';

// The Machine fixture answers for Home only; the forge is reached over the real network.
const networkFetch = globalThis.fetch;
const gitRuns = vi.hoisted(() => [] as { as: string; args: string }[]);
const membersRoot = vi.hoisted(() => `/tmp/happier-agent-clone-members-${process.pid}`);

// Operating-system boundary only: other users, their folders and `sudo` are represented; Git and the worker are real.
vi.mock('node:fs/promises', async original => {
  const { workspaceCheckoutFilesystemBoundary, workspaceCheckoutNativeBoundary } = await import('@/workspaces/activation/workspaceCheckoutNative.testkit');
  const { readRequesterWorkspaceSyncAccountFile } = await import('@/daemon/startup/requesterWorkspaceSyncFilesystem.testkit');
  const filesystem = workspaceCheckoutFilesystemBoundary(await original<typeof import('node:fs/promises')>());
  const { accountLookups } = workspaceCheckoutNativeBoundary;
  return { ...filesystem, readFile: (path: unknown, ...args: unknown[]) =>
    (path === '/etc/nsswitch.conf' && args[0] === 'utf8' && accountLookups.size > 0
      ? Promise.resolve('passwd: files\ngroup: files\n') : readRequesterWorkspaceSyncAccountFile(accountLookups, path, args[0]))
    ?? Reflect.apply(filesystem.readFile, filesystem, [path, ...args]) };
});
// The members' folders lie under a system path; here under one this test may write to.
vi.mock('@happier-dev/protocol/machines/agentIsolationV1', async original => ({
  ...await original<typeof import('@happier-dev/protocol/machines/agentIsolationV1')>(),
  MACHINE_MEMBER_HOMES_ROOT_V1: `${membersRoot}/homes`, MACHINE_MEMBER_WORKSPACES_ROOT_V1: `${membersRoot}/workspaces`,
}));
vi.mock('node:child_process', async original => {
  const actual = await original<typeof import('node:child_process')>();
  const { workspaceCheckoutNativeBoundary, spawnWorkspaceCheckoutNativeBoundary } = await import('@/workspaces/activation/workspaceCheckoutNative.testkit');
  const lookedUp = (...args: unknown[]) => {
    const lookup = args[0] === 'getent' && Array.isArray(args[1])
      ? workspaceCheckoutNativeBoundary.accountLookups.get(JSON.stringify(args[1])) : undefined;
    return Reflect.apply(actual.execFile, actual, lookup === undefined ? args : ['/usr/bin/printf', ['%s', lookup], ...args.slice(2)]);
  };
  Object.defineProperties(lookedUp, Object.getOwnPropertyDescriptors(actual.execFile));
  return { ...actual, execFile: lookedUp,
    spawn: (command: string, args: readonly string[], options: import('node:child_process').SpawnOptions) => {
      if (command === 'git' || command.endsWith('/git'))
        gitRuns.push({ as: workspaceCheckoutNativeBoundary.identity.getStore() ?? 'daemon', args: args.join(' ') });
      if (command !== 'sudo' || !workspaceCheckoutNativeBoundary.memberProcess) return actual.spawn(command, args, options);
      expect(args.slice(-2)).toEqual(['/opt/happier/cli/current/happier', 'agent-launch']);
      workspaceCheckoutNativeBoundary.runAsUsers.push(args[2]!);
      return spawnWorkspaceCheckoutNativeBoundary(actual.spawn, options);
    } };
});
vi.mock('@happier-dev/cli-common/process', async original => {
  const actual = await original<typeof import('@happier-dev/cli-common/process')>();
  return { ...actual, execFileWithDeadline: async (...input: Parameters<typeof actual.execFileWithDeadline>) => {
    if (!input[2]?.inputBytes || input[1]?.at(-1) !== 'agent-launch') return actual.execFileWithDeadline(...input);
    const { runWorkspaceCheckoutCwdBoundary } = await import('@/workspaces/activation/workspaceCheckoutNative.testkit');
    const cwd = await runWorkspaceCheckoutCwdBoundary(input[2].inputBytes, input[2].signal);
    if (cwd) return cwd;
    expect(await readAgentLaunchFrame(Readable.from([input[2].inputBytes], { objectMode: false }), undefined, true))
      .toMatchObject({ action: 'retire_operation' });
    return { stdout: '', stderr: '' };
  } };
});

// The member's worker evaluates the bundled plugins through Node, outside Vite's aliases.
await import('../../../../../../packages/cli-common/registerSourceRuntime.mjs');
await import('@/api/api');

const CLONE_URL = 'https://github.com/octocat/selected.git';
const FORGE_API = 'https://api.github.com';
const TOKEN = { owner: 'fixture-owner-account', guest: 'fixture-guest-account' };
const basic = (token: string) => `Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`;
const BRANCH = 'feature/project-files';
const RESERVED = 'c'.repeat(64);

/** Real purpose-binding owner; only its store, Account metadata and the credential producer are stand-ins. */
function accounts(accountId: 'owner' | 'guest', connected: boolean, used: string[]) {
  const service = { pluginId: GITHUB.id, localId: 'github-account' };
  const account = { service, accountId };
  const bindings: QualifiedConnectedAccountPurposeBindingsV1 = { v: 1, bindings: connected ? [{
    purpose: { consumer: { pluginId: GITHUB.id, localId: 'github' }, purpose: 'authentication' }, target: { kind: 'account', account } }] : [] };
  return createConnectedAccountPurposeBindingOwner({
    store: { read: async () => bindings, update: async () => { throw new Error('Open must not change defaults'); }, subscribe: () => ({ dispose() {} }) },
    selectTarget: async () => { throw new Error('This Open selects no other account'); },
    resolveTarget: async target => connected && target.kind === 'account' && target.account.accountId === accountId ? { displayName: accountId, account } : null,
    assertTargetAccountMaterializable: async () => undefined,
    materializeAccount: async () => { used.push(accountId); return { kind: 'httpHeaders', headers: { authorization: `Bearer ${TOKEN[accountId]}` } }; },
    projectTargetAccounts: async () => ({ status: 'complete', accounts: connected ? [{ account, displayName: accountId, state: 'connected',
      connectedAccountOrigins: ['https://github.com'], connectedAccountBases: ['https://github.com'] }] : [] }),
  });
}

/** One clone through the registered Open, as Session creation asks for it, on a computer with separate users. */
async function open(input: Readonly<{
  requester: 'owner' | 'guest';
  /** `present`: the person starts it. `automation`: a scheduled Run or an Agent does. */
  caller?: 'present' | 'automation';
  visibility: 'public' | 'private';
  ownerAccount?: boolean; guestAccount?: boolean;
  /** An account the start names, with a repository only that account can read. */
  choose?: 'owner' | 'guest';
  forgeAccepts?: string;
  byHand?: true;
  isolation?: HostAgentIsolationLaunchSnapshot;
}>) {
  const root = await mkdtemp(join(tmpdir(), 'happier-open-agent-clone-'));
  const daemonFolder = join(root, 'daemon', RESERVED);
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const forge = await startGitSmartHttpFixture({
    ...(input.forgeAccepts ? { authorization: basic(input.forgeAccepts) } : {}), branch: BRANCH,
    handleRequest: (request, response) => {
      if (!request.url?.startsWith('/api/')) return false;
      if (input.visibility === 'private' && !request.headers.authorization) {
        response.writeHead(404).end();
      } else {
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
          full_name: 'octocat/selected', html_url: CLONE_URL.slice(0, -4), clone_url: CLONE_URL,
          visibility: input.visibility, default_branch: 'main',
        }));
      }
      return true;
    },
  });
  onTestFinished(forge.close);
  const gitConfig = join(root, 'gitconfig');
  await writeFile(gitConfig, '');
  vi.stubEnv('GIT_CONFIG_GLOBAL', gitConfig);
  for (const name of ['no_proxy', 'NO_PROXY']) vi.stubEnv(name, '127.0.0.1');
  for (const name of ['https_proxy', 'HTTPS_PROXY']) vi.stubEnv(name, 'http://127.0.0.1:9');
  const policy: HostAgentIsolationLaunchSnapshot = input.isolation ?? { enabled: true, memberProvisioning: 'linuxUsersV1',
    status: { kind: 'effective', platform: 'linux', agentUser: 'happier-agent' }, workspaceRoots: [] };
  const installed = await createInstalledFilesystemMachineFixture({ accountId: 'owner', agentIsolation: {
    managedHappierBinaryPath: '/opt/happier/cli/current/happier', read: () => policy,
    readMember: async ({ requesterIdentity }) => ({
      identity: { ...deriveAgentIsolationMemberIdentity(requesterIdentity), agentUid: 2401, agentGid: 2401 },
      daemonObservation: { daemonIdentity: 'nonRoot', daemonUid: 1001, daemonUsername: 'happier', daemonPrimaryGroup: 'happier' },
    }) } });
  const relayed: (string | null)[] = [];
  const send = globalThis.fetch;
  vi.stubGlobal('fetch', async (resource: string | URL | Request, init?: RequestInit) => {
    const url = String(resource instanceof Request ? resource.url : resource);
    const authorization = new Headers(init?.headers ?? (resource instanceof Request ? resource.headers : undefined)).get('authorization');
    if (url.startsWith(`${CLONE_URL}/`)) { relayed.push(authorization); return networkFetch(url.replace(CLONE_URL, forge.url), init); }
    if (url.startsWith(`${FORGE_API}/`)) return networkFetch(new URL('/api' + url.slice(FORGE_API.length), forge.url), init);
    return send(resource, init);
  });

  const homeId = installed.homeServerIdentityId;
  const installationId = installed.installation.installationId;
  boundary.accountLookups.set(JSON.stringify(['--service=files', 'group', 'happier']), 'happier:x:1001:\n');
  const memberOf = (accountId: string) => deriveAgentIsolationMemberIdentity({ homeServerIdentityId: homeId,
    requester: { serverId: homeId, accountId, machineId: 'machine', installationId } });
  const members = ['owner', 'guest'].map(memberOf);
  for (const member of members) {
    boundary.accountLookups.set(JSON.stringify(['--service=files', 'passwd', member.username]),
      `${member.username}:x:2401:2401:${member.ownershipMarker}:${member.home}:/usr/sbin/nologin\n`);
    boundary.accountLookups.set(JSON.stringify(['--service=files', 'group', member.primaryGroup]), `${member.primaryGroup}:x:2401:\n`);
    for (const folder of [member.workspaceRoot, member.home]) await mkdir(folder, { recursive: true });
    boundary.mounts.push({ path: member.workspaceRoot, backing: member.workspaceRoot, uid: 2401, gid: 1001, mode: 0o42770 },
      { path: member.home, backing: member.home, uid: 2401, gid: 2401, mode: 0o40700 });
  }
  onTestFinished(() => rm(membersRoot, { recursive: true, force: true }));
  // This daemon can't look into what a member's own user made.
  boundary.privateRoots = members.map(member => join(member.workspaceRoot, RESERVED));
  const member = memberOf(input.requester);
  const ownFolder = member.workspaceRoot;
  const gitTrace = join(root, 'member-git');
  await writeFile(gitTrace, '');
  boundary.memberProcess = {
    workspaceRoot: ownFolder,
    expectedIdentity: { username: member.username, agentUid: 2401, agentGid: 2401, home: member.home },
    gitTrace,
    forge: { remote: CLONE_URL, api: FORGE_API, http: forge.url, ...(!input.forgeAccepts ? { publicRepository: forge.bareRepositoryPath } : {}) },
  };

  const used: string[] = [];
  const owner = accounts('owner', input.ownerAccount === true, used);
  const guest = accounts('guest', input.guestAccount === true, used);
  const plugins = await createAdmittedPluginRuntimeFixture({ happyHomeDir: root, controller: pluginReloadController,
    runtimeOptions: { pluginIds: [GIT_PLUGIN.manifest.id, GITHUB.id], connectedAccounts: owner } });
  onTestFinished(plugins.dispose);

  // Home's signed admission, reduced to the facets Open reads; Home's HTTP is the only other stand-in.
  const projection = { accountId: input.requester, serverId: homeId, accountEncryptionMode: 'plain' as const,
    projectAccountRowCipher: createProjectAccountRowCipherV1({ mode: 'plain', material: null, randomBytes }),
    resolveProjectTrustRowCipher: async () => createProjectSetupTrustRowCipher({ mode: 'plain', material: null,
      writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }) }),
    resolveMachineContentEncryptionContext: () => ({ encryptionMode: 'plain' as const }),
    isCurrent: async () => true, readArtifact: async () => null };
  const authorization = { v: 1, token: 'admitted-requester-fixture', binding: {
    accountId: input.requester, custodianAccountId: 'owner', serverIdentityId: homeId, machineId: 'machine', installationId,
    actionId: 'projects.open', accountEncryptionMode: 'plain', authentication: { kind: 'terminal', tokenEpoch: 0 }, requestId: 'open-agent-clone',
    requestEnvelopeDigest: 'A'.repeat(43), target: { kind: 'machine', machineId: 'machine' },
  }, requesterAccountProjection: projection, requesterHttpProjection: {
    accountId: input.requester, serverId: homeId, serverIdentityId: homeId, serverHttpBaseUrl: installed.serverHttpBaseUrl,
    accountEncryptionMode: 'plain', isCurrent: async () => true, createRequestHeaders: async () => ({ 'x-requester-proof': input.requester }),
  } } satisfies ExternalActionExecutionAuthorizationV1;
  vi.spyOn(axios, 'get').mockImplementation(async url => url.includes('/v1/machines/')
    ? { status: 200, data: { machine: { id: 'machine', active: true, installationId, storageMode: 'plain',
      metadataVersion: 1, daemonStateVersion: 0, daemonState: null, dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
      metadata: encodePlainMachineStoredContent({ host: 'machine', platform: 'linux', homeDir: '/home/user', happyCliVersion: 'test',
        happyHomeDir: '/home/user/.happier' }) } } }
    : { status: 200, data: { mode: 'plain', updatedAt: 0 } });
  const rows: ProjectAccountRowV1[] = [];
  vi.spyOn(axios, 'post').mockImplementation(createProjectAccountRowsHttpBoundary(rows));
  const logged: string[] = [];
  for (const method of ['debug', 'warn', 'warnLocalFile'] as const)
    vi.spyOn(logger, method).mockImplementation((...values: unknown[]) => { logged.push(JSON.stringify(values)); });

  const context: RpcHandlerContext = { signal: new AbortController().signal,
    callerAuthority: input.caller === 'automation' ? 'account_automation' : 'present_user', callerInputAuthorization: authorization,
    machineAdmission: { actorAccountId: input.requester, custodianAccountId: 'owner', machineId: 'machine', installationId,
      role: input.requester === 'owner' ? 'manage' : 'use', encryptionMode: 'plain' }, verifyMachineAdmissionCurrent: async () => true };
  const runtime: ProjectOpenRuntime = { serverId: homeId, serverHttpBaseUrl: installed.serverHttpBaseUrl, machineId: 'machine', accountId: 'owner',
    readCredentials: async () => { throw new Error('An admitted Open must not read the owner’s login'); },
    readAgentIsolation: () => policy,
    prepareRequesterCredentials: async () => ({ connectedAccounts: guest, dispose: async () => undefined }),
    privateCheckout: { prepareNativeOperation: async native => {
      const prepared = await installed.machine.prepareNativeOperation(native);
      // The other person's own accounts come from their own sign-in at Home.
      return input.requester === 'guest' ? { ...prepared, connectedAccounts: guest,
        prepareConnectedAccountOperationSelection: guest.prepareOperationSelection.bind(guest) } : prepared;
    } } };
  const handlers = new Map<string, RpcHandler<unknown, unknown>>();
  const registrar: RpcHandlerRegistrar = { registerHandler: (method, handler) => { handlers.set(method, handler as RpcHandler<unknown, unknown>); } };
  registerProjectOpenRpcHandlers(registrar, { serverId: homeId, machineId: 'machine', runtime });
  gitRuns.length = 0;
  const result = await handlers.get(RPC_METHODS.PROJECTS_OPEN)!({ serverId: homeId, machineId: 'machine',
    source: { kind: 'repository', selector: { provider: { id: `${GITHUB.id}/github`, kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' },
      repository: { nameWithOwner: 'octocat/selected' }, protocol: 'https' } },
    materialization: { kind: 'clone', initialCheckout: { branch: BRANCH },
      // Only a chosen account is demanded, as Session creation asks for it.
      ...(input.choose ? { authentication: 'connected_account' } : {}),
      ...(input.byHand ? { destinationParentPath: root, destinationDirectoryName: 'by-hand' }
        : { destinationParentPath: daemonFolder, destinationDirectoryName: 'repository', managedSessionCheckout: true }),
      ...(input.choose ? { gitAccount: { service: { pluginId: GITHUB.id, localId: 'github-account' }, accountId: input.choose } } : {}) } }, context);
  const runs = gitRuns.filter(run => /\b(clone|worktree add|fetch)\b/.test(run.args));
  const memberGit = (await readFile(gitTrace, 'utf8')).split('\n').filter(operation => ['clone', 'fetch', 'worktree'].includes(operation));
  const runAsUsers = [...boundary.runAsUsers];
  boundary.privateRoots = [];
  return { result, root, daemonFolder, reserved: join(ownFolder, RESERVED), used: [...new Set(used)], relayed: [...new Set(relayed)],
    /** Which user ran the Git commands that made the checkout. */
    madeBy: [...new Set([...runs.map(run => run.as), ...(memberGit.length ? ['member'] : [])])], runAsUsers,
    forgeRequests: [...forge.requests],
    everything: () => JSON.stringify([gitRuns, logged, result]) };
}

async function readRemote(checkout: string): Promise<string> {
  const git = promisify(execFile);
  const common = (await git('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: checkout })).stdout.trim();
  return `${await readFile(join(common, 'config'), 'utf8')}\n${(await git('git', ['remote', '-v'], { cwd: checkout })).stdout}`;
}

afterEach(() => { boundary.reset(); vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); withdrawActiveProjectAccountRowsSnapshot(); });

describe.skipIf(process.platform !== 'linux')('the clone an Agent works in, where Agents have their own user', { timeout: 120_000 }, () => {
  it.each(['present', 'automation'] as const)('is made by the owner’s Agent user in its own folder with the owner’s Git account (%s)', async caller => {
    const opened = await open({ requester: 'owner', caller, visibility: 'private', ownerAccount: true, forgeAccepts: TOKEN.owner });
    expect(opened.result, opened.everything()).toMatchObject({ kind: 'opened', directory: opened.reserved });
    expect(opened.madeBy).toEqual(['member']);
    expect(await readFile(join(opened.reserved, 'sentinel.txt'), 'utf8')).toBe('selected branch\n');
    await expect(access(opened.daemonFolder)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(opened.used).toEqual(['owner']);
    expect(opened.forgeRequests).toEqual(expect.arrayContaining([
      expect.objectContaining({ status: 200, hadAuthorizationHeader: true }),
    ]));
    const kept = `${await readRemote(opened.reserved)}\n${opened.everything()}`;
    for (const secret of [TOKEN.owner, basic(TOKEN.owner)]) expect(kept).not.toContain(secret);
  });

  it('uses the account the start names', async () => {
    const opened = await open({ requester: 'owner', caller: 'automation', visibility: 'private', ownerAccount: true, choose: 'owner', forgeAccepts: TOKEN.owner });
    expect(opened.result, opened.everything()).toMatchObject({ kind: 'opened', directory: opened.reserved });
    expect(opened.used).toEqual(['owner']);
  });

  it.each(['owner', 'guest'] as const)('clones a public repository for someone without a Git account (%s)', async requester => {
    const opened = await open({ requester, caller: 'automation', visibility: 'public' });
    expect(opened.result, opened.everything()).toMatchObject({ kind: 'opened', directory: opened.reserved });
    expect(opened.madeBy).toEqual(['member']);
    expect(opened.used).toEqual([]);
  });

  it('gives another person’s Agent only their own Git account', async () => {
    const refused = await open({ requester: 'guest', visibility: 'private', ownerAccount: true, forgeAccepts: TOKEN.owner });
    expect(refused.result).toMatchObject({ kind: 'refused' });
    expect(refused.used).toEqual([]);
    expect(refused.relayed).toEqual([]);
    expect(refused.forgeRequests).toEqual([]);
    boundary.reset(); vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals();
    const opened = await open({ requester: 'guest', visibility: 'private', ownerAccount: true, guestAccount: true, forgeAccepts: TOKEN.guest });
    expect(opened.result, opened.everything()).toMatchObject({ kind: 'opened', directory: opened.reserved });
    expect(opened.used).toEqual(['guest']);
    expect(opened.madeBy).toEqual(['member']);
    expect(opened.forgeRequests).toEqual(expect.arrayContaining([
      expect.objectContaining({ status: 200, hadAuthorizationHeader: true }),
    ]));
  });

  it('leaves a clone the owner makes by hand in the folder they chose', async () => {
    const opened = await open({ requester: 'owner', visibility: 'private', ownerAccount: true, forgeAccepts: TOKEN.owner, byHand: true });
    expect(opened.result, opened.everything()).toMatchObject({ kind: 'opened', directory: join(opened.root, 'by-hand') });
    expect(opened.madeBy).toEqual(['daemon']);
    expect(opened.runAsUsers).toEqual([]);
  });

  it('leaves the clone with the program’s user on a computer without separate users', async () => {
    const opened = await open({ requester: 'owner', visibility: 'private', ownerAccount: true, forgeAccepts: TOKEN.owner,
      isolation: { enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] } });
    expect(opened.result, opened.everything()).toMatchObject({ kind: 'opened', directory: join(opened.daemonFolder, 'repository') });
    expect(opened.madeBy).toEqual(['daemon']);
    expect(opened.runAsUsers).toEqual([]);
  });

  it('says that the computer is still starting while its policy can’t be read', async () => {
    const opened = await open({ requester: 'owner', visibility: 'public',
      isolation: { enabled: true, status: { kind: 'unavailable', code: 'metadata_unavailable' }, workspaceRoots: [] } });
    expect(opened.result).toMatchObject({ kind: 'refused', code: 'agent_isolation_unavailable', effectAttempted: false });
    expect(opened.madeBy).toEqual([]);
  });
});
