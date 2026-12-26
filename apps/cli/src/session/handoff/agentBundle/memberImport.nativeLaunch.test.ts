import type { BufferEncodingOption, EncodingOption, PathLike } from 'node:fs';
import { access, mkdir, readdir, readFile, stat, symlink, writeFile } from 'node:fs/promises';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import tweetnacl from 'tweetnacl';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { FeaturesResponseSchema } from '@happier-dev/protocol';
import { SESSION_HANDOFF_PREPARE_TARGET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ExternalActionExecutionAuthorizationV1Schema, readExternalActionHandoffWorkspaceTargetAdmissionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import type { RpcHandler, RpcHandlerContext } from '@/api/rpc/types';
import type { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { registerMachineSessionHandoffRpcHandlers } from '@/api/machine/sessionHandoff/handlers';
import { isTerminalHandoffStatus } from '@/api/machine/sessionHandoff/prepareTargetState';
import { readAgentLaunchFrame } from '@/daemon/agentIsolation/agentLaunchFrame';
import { agentLaunchOperationParent, retireAgentLaunchOperationRuntime } from '@/daemon/agentIsolation/agentLaunchRuntimeFs';
import { publishAgentLaunchMaterials } from '@/daemon/agentIsolation/agentLaunchShim';
import { readAgentIsolationSnapshot } from '@/daemon/agentIsolation/agentIsolationPolicy';
import { prepareRequesterNativeOperation } from '@/daemon/agentIsolation/prepareNativeOperation';
import { resolveConnectedServiceMaterializedRootDir } from '@/daemon/connectedServices/materialize/resolveConnectedServiceMaterializedRootDir';
import { deriveAgentIsolationMemberIdentity } from '@/daemon/agentIsolation/provisioning';
import { prepareDaemonConnectedServices } from '@/daemon/spawn/prepareDaemonConnectedServices';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';
import { loadAdmittedPluginProcessRegistrations } from '@/plugins/runtime/lifecycle/activation/admittedProcessPlugins';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { prepareManagedSessionDirectoryRemovalAsMember } from '@/session/creation/memberSessionDirectoryRemoval';
import { createRequesterHopFixture } from '@/testkit/auth/requesterHop';
import { withTempDir } from '@/testkit/fs/tempDir';
import { workspaceCheckoutFilesystemBoundary, workspaceCheckoutNativeBoundary as boundary } from '@/workspaces/activation/workspaceCheckoutNative.testkit';
import { runWorkspaceEffectWorker } from '@/workspaces/activation/workspaceEffectWorker';
import { readSessionHandoffAgentBundleFile, writeSessionHandoffAgentBundleArtifact } from './file';
import { writeMemberSessionHandoffArtifact } from './memberExport';
import { prepareMemberSessionHandoffImport } from './memberImport';
import { prepareSessionHandoffMemberRuntime } from './memberRuntime';
import { createSessionHandoffSourceExportStore } from '../state/sessionHandoffSourceExportStore';
import { resolvePrepareTargetJobPath, withPrepareTargetJobMutationLock } from '../prepare/jobMutation';
import { createSessionHandoffPrepareTargetJobStore } from '../prepare/sessionHandoffPrepareTargetJobStore';
import { readSessionHandoffAgentBundleRecords } from './records';

const memberCli = '/opt/happier-member/current/happier';
let onStagedBundleRead: (() => void) | undefined;
/** The one user everybody's Agents run as, when this computer has no users of their own for people. */
let sharedUserHome: string | undefined;
let projectExportPath: ((path: PathLike) => PathLike) | undefined;
let projectExportRealpath: ((path: string) => string) | undefined;
let runningExport: Promise<void> | undefined;

function restrictExportReads(actual: typeof import('node:fs/promises'), filesystem = actual): typeof actual {
  const project = (path: PathLike) => projectExportPath?.(path) ?? path;
  function realpath(path: PathLike, options?: EncodingOption): Promise<string>;
  function realpath(path: PathLike, options: BufferEncodingOption): Promise<NonSharedBuffer>;
  function realpath(path: PathLike, options?: EncodingOption | BufferEncodingOption): Promise<string | NonSharedBuffer>;
  async function realpath(path: PathLike, options?: EncodingOption | BufferEncodingOption): Promise<string | NonSharedBuffer> {
    const encoding = typeof options === 'string' ? options : options?.encoding;
    if (!projectExportPath) return encoding === 'buffer' ? filesystem.realpath(path, 'buffer') : filesystem.realpath(path, encoding);
    if (encoding === 'buffer') return actual.realpath(project(path), 'buffer');
    const physical = await actual.realpath(project(path), encoding);
    return projectExportRealpath?.(physical) ?? physical;
  }
  return {
    ...filesystem,
    realpath,
    stat: ((path, ...args) => filesystem.stat(project(path), ...args)) as typeof actual.stat,
    lstat: ((path, ...args) => filesystem.lstat(project(path), ...args)) as typeof actual.lstat,
  };
}

function restrictMemberFileReads(actual: typeof import('node:fs/promises')) {
  return {
    ...actual,
    async open(...args: Parameters<typeof actual.open>) {
      const [path, flags] = args;
      if (boundary.identity.getStore() === 'member' && flags === 'r') {
        if (boundary.memberUnreadableRoots.some(root => String(path).startsWith(`${root}/`))) {
          boundary.phases.push('member_custodian_open_denied');
          throw Object.assign(new Error('Permission denied opening custodian bundle'), { code: 'EACCES' });
        }
        if (String(path).endsWith('/received-agent-bundle.bin')) {
          expect((await actual.stat(path)).mode & 0o777).toBe(0o600);
          boundary.phases.push('member_staged_bundle_open');
          onStagedBundleRead?.();
        }
      }
      return actual.open(...args);
    },
  };
}

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const { workspaceCheckoutFilesystemBoundary } = await import('@/workspaces/activation/workspaceCheckoutNative.testkit');
  return restrictExportReads(actual, workspaceCheckoutFilesystemBoundary(actual));
});
vi.mock('fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  const { workspaceCheckoutFilesystemBoundary } = await import('@/workspaces/activation/workspaceCheckoutNative.testkit');
  return restrictExportReads(actual, workspaceCheckoutFilesystemBoundary(actual));
});
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const { spawnWorkspaceCheckoutNativeBoundary } = await import('@/workspaces/activation/workspaceCheckoutNative.testkit');
  return { ...actual, spawn: (command: string, args: readonly string[], options: import('node:child_process').SpawnOptions) => {
    if (![command, ...args].includes('sudo')) return actual.spawn(command, args, options);
    expect(args.slice(-2)).toEqual([memberCli, 'agent-launch']);
    return spawnWorkspaceCheckoutNativeBoundary(actual.spawn, options);
  } };
});
vi.mock('@happier-dev/cli-common/process', async importOriginal => {
  const actual = await importOriginal<typeof import('@happier-dev/cli-common/process')>();
  return { ...actual, execFileWithDeadline: async (...input: Parameters<typeof actual.execFileWithDeadline>) => {
    if (sharedUserHome && input[0] === 'getent' && input[1]?.at(-1) === 'happier-agent') {
      return { stdout: `happier-agent:x:2401:2401::${sharedUserHome}:/bin/sh\n`, stderr: '' };
    }
    if (!input[2]?.inputBytes || input[1]?.at(-1) !== 'agent-launch') return actual.execFileWithDeadline(...input);
    const frame = await readAgentLaunchFrame(Readable.from([input[2].inputBytes], { objectMode: false }), undefined, true);
    expect(input[1].at(-2)).toBe(memberCli);
    if ('action' in frame && frame.action === 'retire_operation' && sharedUserHome) {
      const home = sharedUserHome;
      await boundary.identity.run('member', () => retireAgentLaunchOperationRuntime(home, frame.runtimeHome));
      return { stdout: '', stderr: '' };
    }
    if ('action' in frame && frame.action === 'resolve_cwd') {
      return { stdout: JSON.stringify({ status: 'resolved', cwd: frame.cwd, workspaceRoots: frame.workspaceRoots }), stderr: '' };
    }
    if (!('action' in frame) || frame.action !== 'retire_operation' || !frame.nativeIdentity) {
      throw new Error('Expected native operation retirement');
    }
    await boundary.identity.run('member', () => retireAgentLaunchOperationRuntime(frame.nativeIdentity!.home, frame.runtimeHome));
    return { stdout: '', stderr: '' };
  } };
});
afterEach(async () => {
  // Vitest can time out the assertion while the in-process member still owns the filesystem boundary.
  await runningExport?.catch(() => {});
  runningExport = undefined;
  boundary.reset();
  onStagedBundleRead = undefined;
  sharedUserHome = undefined;
  vi.unstubAllEnvs();
});

function memberDaemon(backing: string, signal = new AbortController().signal, options?: Readonly<{
  accountId?: string;
  role?: 'use' | 'manage';
  projectChildEnvironment?: boolean;
}>) {
  const requester = { serverId: 'home', accountId: options?.accountId ?? 'member', machineId: 'machine', installationId: 'installation' };
  const requesterIdentity = { kind: 'isolated' as const, homeServerIdentityId: 'home', requester, separationRequired: true };
  const identity = { ...deriveAgentIsolationMemberIdentity(requesterIdentity), agentUid: 2401, agentGid: 2401 };
  const { workspaceRoot } = identity;
  boundary.mounts = [
    { path: workspaceRoot, backing, uid: identity.agentUid, gid: identity.agentGid, mode: 0o40770 },
    { path: identity.home, backing: join(backing, 'member-home'), uid: process.getuid!(), gid: process.getgid!(), mode: 0o40700 },
  ];
  const daemonObservation = { daemonIdentity: 'nonRoot' as const, daemonUid: 2400, daemonUsername: 'daemon', daemonPrimaryGroup: 'daemon' };
  const agentIsolation = {
    managedHappierBinaryPath: '/opt/happier/current/happier',
    memberManagedHappierBinaryPath: memberCli,
    read: () => ({ ...readAgentIsolationSnapshot({
      metadata: { status: 'ready', metadataVersion: 1, metadata: { agentIsolation: { enabled: true, memberProvisioning: 'linuxUsersV1' } } },
      daemonState: { runtimeId: 'runtime' },
      runtimeId: 'runtime', platform: 'linux',
    }), workspaceRoots: [] }),
    readMember: async () => ({ identity, daemonObservation }),
  };
  const nativeOperationRuntime = {
    prepareNativeOperation: (input: Parameters<typeof prepareRequesterNativeOperation>[0]) => prepareRequesterNativeOperation(input, {
      machine: agentIsolation, homeServerIdentityId: 'home', machineId: requester.machineId, installationId: requester.installationId,
    }),
    readMemberFolderOwner: async () => requesterIdentity,
  };
  const context: RpcHandlerContext = { signal, callerAuthority: 'account_automation',
    verifyMachineAdmissionCurrent: async () => true,
    machineAdmission: { actorAccountId: requester.accountId, custodianAccountId: 'custodian', machineId: requester.machineId,
      installationId: requester.installationId, role: options?.role ?? 'use', encryptionMode: 'plain' } };
  boundary.launch = async (input, output) => {
    const frame = await readAgentLaunchFrame(input);
    expect(frame).toMatchObject({ executable: memberCli, args: ['workspace-effect'], nativeIdentity: { username: identity.username, agentUid: 2401 } });
    if ('action' in frame) throw new Error('Expected a native launch');
    await mkdir(identity.home, { recursive: true, mode: 0o700 });
    await publishAgentLaunchMaterials(frame, identity.home);
    const previousEnvironment = process.env;
    if (options?.projectChildEnvironment) process.env = { ...previousEnvironment, ...frame.environment, HOME: identity.home };
    try {
      await runWorkspaceEffectWorker([], { input, output, signal: context.signal, currentDirectory: () => workspaceRoot });
    } finally { process.env = previousEnvironment; }
  };
  return { context, agentIsolation, nativeOperationRuntime, workspaceRoot, home: identity.home, identity,
    resolveHostHomeServerIdentityId: async () => 'home' };
}

const exportPluginId = 'happier.agent.claude';
if (process.platform === 'linux') {
  // The fake child shares this process's module cache. Load its source graph before the case clock.
  const plugins = await createAdmittedPluginRuntimeFixture({ runtimeOptions: { pluginIds: [exportPluginId] } });
  try {
    const admitted = plugins.registry.readAdmittedBackgroundServicePlugins?.([exportPluginId]);
    if (!admitted?.length) throw new Error('The handoff fixture did not admit its export plugin');
    const memberRegistry = await loadAdmittedPluginProcessRegistrations(admitted, plugins.registry.generation,
      async () => createUnavailablePluginServices());
    try {
      const runtime = memberRegistry.agentRuntimesByAgentId.get('claude');
      if (!runtime?.hasPrimaryRuntime) throw new Error('The handoff fixture did not register its export Agent');
      await runtime.createRuntime({ signal: new AbortController().signal });
    } finally { await memberRegistry.dispose(); }
  } finally { await plugins.dispose(); }
}

it.skipIf(process.platform !== 'linux').each(['own', 'native home', 'other member', 'outside', 'symlink'] as const)(
  'exports through the admitted member process only for an authorized transcript (%s)', async source => {
    const plugins = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
      runtimeOptions: { pluginIds: [exportPluginId] } });
    onTestFinished(() => plugins.dispose());
    runningExport = withTempDir('handoff-native-export-', async root => {
      const daemon = memberDaemon(root, undefined, { projectChildEnvironment: source === 'native home' });
      const materializationIdentity = { v: 1 as const, id: 'existing-materialization', createdAt: 1 };
      const activeServerDir = join(root, 'custodian');
      const memberHome = join(root, 'member-home');
      const otherHome = `${daemon.home}-other`;
      const otherBacking = join(root, 'other-home');
      const outside = join(root, 'outside');
      const configDir = source === 'outside' ? outside : join(source === 'other member' ? otherHome : daemon.home,
        source === 'symlink' ? 'alias' : '.claude');
      const projectId = source === 'native home' ? daemon.workspaceRoot.replace(/[^a-zA-Z0-9]/g, '-') : 'source';
      const nativeHomeBacking = join(resolveConnectedServiceMaterializedRootDir({
        baseDir: memberHome, agentId: 'claude', materializationKey: materializationIdentity.id,
      }), 'native-home');
      const configBacking = source === 'native home' ? nativeHomeBacking : source === 'outside' || source === 'symlink' ? outside
        : join(source === 'other member' ? otherBacking : memberHome, '.claude');
      boundary.mounts.push({ path: otherHome, backing: otherBacking, uid: 2402, gid: 2402, mode: 0o40700 });
      await mkdir(activeServerDir, { mode: 0o700 });
      await mkdir(memberHome, { mode: 0o700 });
      await mkdir(otherBacking, { mode: 0o700 });
      await mkdir(join(configBacking, 'projects', projectId), { recursive: true });
      if (source === 'symlink') await symlink(outside, join(memberHome, 'alias'));
      const body = 'a'.repeat(2 * 1024 * 1024);
      const record = { type: 'assistant', text: body };
      await writeFile(join(configBacking, 'projects', projectId, 'native.jsonl'), JSON.stringify(record) + '\n');

      // Admitted Agent modules load outside Vitest. Apply the 0700 UID boundary
      // at their native filesystem API while the real Worker and Agent run.
      const nativeFs: typeof import('node:fs/promises') = createRequire(import.meta.url)('node:fs/promises');
      const { realpath: originalRealpath, stat: originalStat, lstat: originalLstat } = nativeFs;
      const denied = () => Object.assign(new Error('Permission denied traversing member home'), { code: 'EACCES' });
      projectExportPath = path => {
        const value = String(path);
        const isUnder = (home: string) => value === home || value.startsWith(`${home}/`);
        if (isUnder(otherHome)) throw denied();
        if (!isUnder(daemon.home)) return path;
        if (boundary.identity.getStore() !== 'member') {
          boundary.phases.push('export_daemon_eacces');
          throw denied();
        }
        return memberHome + value.slice(daemon.home.length);
      };
      projectExportRealpath = physical => physical === memberHome || physical.startsWith(`${memberHome}/`)
        ? daemon.home + physical.slice(memberHome.length) : physical;
      Object.assign(nativeFs, restrictExportReads({ ...nativeFs }));
      syncBuiltinESMExports();
      try {
        await expect(nativeFs.realpath(join(daemon.home, '.claude'))).rejects.toMatchObject({ code: 'EACCES' });
        boundary.phases.length = 0;
        const handlers = new Map<string, RpcHandler<unknown, unknown>>();
        const rpcHandlerManager = { registerHandler: (method: string, handler: RpcHandler<unknown, unknown>) => handlers.set(method, handler) } as unknown as RpcHandlerManager;
        const machineId = daemon.context.machineAdmission!.machineId;
        const context: RpcHandlerContext = { ...daemon.context, sessionActionOrigin: {
          v: 1, caller: { kind: 'session', sessionId: 'source-session', starterDepth: 0, turnDepth: 0 },
          sourceTurnId: 'source-turn', callerPermissionMode: null, requestId: 'member-export',
        }, requesterSessionBootstrap: {
          attribution: { serverId: 'home', accountId: 'member', machineId, installationId: 'installation' },
          homeServerIdentityId: 'home', allowNativeAccountCredentials: false, isCurrent: async () => true,
          getBoundSessionId: () => 'source-session',
        } as NonNullable<RpcHandlerContext['requesterSessionBootstrap']> };
        const handoffRuntime = {
          rpcHandlerManager, runtimeConfig: { activeServerDir }, runtimeDependencies: { createUuid: () => 'member-export' },
          memberHandoffRuntime: daemon,
          loadSessionMetadata: async () => ({ machineId, path: daemon.workspaceRoot, ...(source === 'native home'
            ? { flavor: 'claude', claudeSessionId: 'native',
              connectedServiceMaterializationIdentityV1: materializationIdentity }
            : { externalSessionV1: { v: 1, agentId: 'claude', machineId, remoteSessionId: 'native',
              source: { kind: 'claudeConfig', configDir, projectId } } }) }),
          stopSessionForHandoff: async () => 'already_inactive' as const,
          resolveServerFeaturesSnapshot: () => ({ status: 'ready' as const, features: FeaturesResponseSchema.parse({
            features: { sessions: { enabled: true, handoff: { enabled: true } }, machines: {
              enabled: true, transfer: { enabled: true },
            } }, capabilities: {},
          }) }),
        };
        registerMachineSessionHandoffRpcHandlers(handoffRuntime);
        const result = await handlers.get(RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3)!({
          sessionId: 'source-session', sourceMachineId: machineId, targetMachineId: 'target-machine',
          sessionStorageMode: source === 'native home' ? 'persisted' : 'direct', preferredTransportStrategies: ['server_routed_stream'],
        }, context);
        const published = (await createSessionHandoffSourceExportStore({ activeServerDir }).load('handoff_member-export'))?.agentBundle;
        if (source === 'own' || source === 'native home') {
          expect(result, JSON.stringify({ phases: boundary.phases, childFailure: boundary.childFailure })).toMatchObject({
            handoffId: 'handoff_member-export', status: { status: 'pending' },
          });
          expect(published).toBeDefined();
          expect((await stat(published!.filePath)).mode & 0o777).toBe(0o600);
          const bundle = await readSessionHandoffAgentBundleFile(published!.filePath);
          expect(await readSessionHandoffAgentBundleRecords(bundle)).toEqual([record]);
        } else {
          expect(result).toMatchObject({ ok: false, errorCode: 'source_export_failed',
            failureCause: { phase: 'session_handoff.source_export', errorCode: 'handoff_failed' } });
          expect(published).toBeUndefined();
          expect(JSON.stringify(result)).not.toContain(configDir);
        }
        expect(boundary.phases).toContain('native_spawn');
        expect(boundary.phases).not.toContain('export_daemon_eacces');
        expect(boundary.childFailure).toBeUndefined();
        expect((await stat(activeServerDir)).mode & 0o777).toBe(0o700);
        expect(await readdir(agentLaunchOperationParent(memberHome))).toEqual([]);
        const staging = await readdir(join(activeServerDir, 'session-handoff', 'handoff_member-export'));
        expect(staging.some(name => name.endsWith('.tmp'))).toBe(false);
      } finally {
        projectExportPath = undefined;
        projectExportRealpath = undefined;
        Object.assign(nativeFs, { realpath: originalRealpath, stat: originalStat, lstat: originalLstat });
        syncBuiltinESMExports();
      }
    });
    await runningExport;
  });

it.skipIf(process.platform !== 'linux').each(['success', 'failure', 'abort', 'foreign reference'] as const)(
  'imports a custodian-private bundle through the member runtime and retires it on %s', async outcome => {
    // Admitted plugins load outside Vitest's module graph. Simulate the UID's
    // open permissions on the native builtin used by the real plugin too.
    const nativeFs: typeof import('node:fs/promises') = createRequire(import.meta.url)('node:fs/promises');
    const originalOpen = nativeFs.open;
    nativeFs.open = restrictMemberFileReads(workspaceCheckoutFilesystemBoundary({ ...nativeFs })).open;
    syncBuiltinESMExports();
    onTestFinished(() => { nativeFs.open = originalOpen; syncBuiltinESMExports(); });
    const plugins = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
      runtimeOptions: { pluginIds: ['happier.agent.claude'] } });
    onTestFinished(() => plugins.dispose());
    await withTempDir('handoff-private-bundle-', async root => {
      const controller = new AbortController();
      const daemon = memberDaemon(root, controller.signal);
      const prepared = await prepareMemberSessionHandoffImport(daemon.context, daemon);
      const configDir = join(root, 'claude');
      vi.stubEnv('HAPPIER_CLAUDE_CONFIG_DIR', configDir);
      const custodian = join(root, 'custodian');
      await mkdir(custodian, { mode: 0o700 });
      boundary.memberUnreadableRoots = [custodian];
      await mkdir(join(root, 'target'));
      const targetPath = join(daemon.workspaceRoot, 'target');
      const transcript = '{"type":"assistant","text":"borrowed transcript bytes"}\n'.repeat(70_000);
      const original = join(custodian, 'source.jsonl');
      await writeFile(original, transcript, { mode: 0o600 });
      const bundleFilePath = join(custodian, 'received-agent-bundle.bin');
      await writeSessionHandoffAgentBundleArtifact({ filePath: bundleFilePath, agentBundle: {
        agentId: 'claude', remoteSessionId: 'native',
        transcriptFile: { t: 'happier.handoff.file.v1', filePath: original, offsetBytes: 0, sizeBytes: Buffer.byteLength(transcript) },
      } });
      const bundle = await readSessionHandoffAgentBundleFile(bundleFilePath);
      expect(bundle.transcriptFile).toMatchObject({ filePath: bundleFilePath });
      const abortReason = new Error('Import cancelled');
      onStagedBundleRead = () => {
        if (outcome === 'failure') throw Object.assign(new Error('Staged bundle read failed'), { code: 'EIO' });
        if (outcome === 'abort') {
          controller.abort(abortReason);
          throw abortReason;
        }
      };
      if (outcome === 'foreign reference') {
        await expect(prepared!.import({
          bundle: { ...bundle, transcriptFile: {
            t: 'happier.handoff.file.v1', filePath: original, offsetBytes: 0, sizeBytes: Buffer.byteLength(transcript),
          } },
          bundleFilePath, targetPath, sessionStorageMode: 'persisted', signal: controller.signal,
        })).rejects.toThrow('Invalid session handoff transfer payload');
        expect(boundary.phases).not.toContain('native_spawn');
        return;
      }
      const input = { bundle, bundleFilePath, targetPath, sessionStorageMode: 'persisted' as const, signal: controller.signal };
      const result = prepared!.import(input);
      if (outcome === 'success') {
        const { directSource } = await result;
        if (directSource.kind !== 'claudeConfig' || typeof directSource.projectId !== 'string') throw new Error('Missing imported Claude project');
        await expect(readFile(join(configDir, 'projects', directSource.projectId, 'native.jsonl'), 'utf8')).resolves.toBe(transcript);
      } else if (outcome === 'failure') {
        await expect(result).rejects.toThrow('Staged bundle read failed');
      } else {
        await expect(result).rejects.toBe(abortReason);
      }
      expect(boundary.phases).toContain('member_staged_bundle_open');
      expect(boundary.phases).not.toContain('member_custodian_open_denied');
      await expect(readdir(agentLaunchOperationParent(daemon.home))).resolves.toEqual([]);
    });
  },
);

it.skipIf(process.platform !== 'linux').each(['use', 'manage'] as const)('runs handoff import inside the member child with only Machine policy on the daemon (%s)', async role => {
  const plugins = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
    runtimeOptions: { pluginIds: ['happier.agent.claude'] } });
  onTestFinished(() => plugins.dispose());
  await withTempDir('handoff-native-import-', async root => {
    const daemon = memberDaemon(root, undefined, { role });
    const prepared = await prepareMemberSessionHandoffImport(daemon.context, daemon);
    const configDir = join(root, 'claude');
    // This worker runs in-process behind the native boundary fixture, so
    // isolate the plugin's native config writes in this test's temporary home.
    vi.stubEnv('HAPPIER_CLAUDE_CONFIG_DIR', configDir);
    await mkdir(join(root, 'target'));
    // Full access reaches any folder on the computer; Can use stays inside the person's own.
    const targetPath = join(role === 'manage' ? root : daemon.workspaceRoot, 'target');
    const transcript = '{"type":"assistant","text":"imported"}\n';
    const imported = await prepared!.import({
      bundle: { agentId: 'claude', remoteSessionId: 'native', transcriptBase64: Buffer.from(transcript).toString('base64') },
      targetPath, sessionStorageMode: 'persisted', signal: daemon.context.signal,
    });
    expect(imported).toMatchObject({ remoteSessionId: 'native', resume: { directory: targetPath, transcriptStorage: 'persisted' } });
    const source = imported.directSource;
    expect(source).toMatchObject({ kind: 'claudeConfig', configDir });
    if (source.kind !== 'claudeConfig' || typeof source.projectId !== 'string') throw new Error('Missing imported Claude project');
    await expect(readFile(join(configDir, 'projects', source.projectId, 'native.jsonl'), 'utf8')).resolves.toBe(transcript);
    expect(boundary.phases).toContain('native_spawn');
    expect(boundary.childFailure).toBeUndefined();
  });
});

// The receiving leaf reads Home's TARGET admission only through the A6 accessor: the capture preflight's
// verified value that Home copied onto this continuation. Restricted runs on the receiving installation's
// own key with no source record or requester sign-in; Full and absent keep the requester-record gate.
it.skipIf(process.platform !== 'linux').each(['restricted', 'full', 'absent'] as const)('prepares the held Session on the receiving Machine from the copied capture admission (%s)', async placement => {
  const plugins = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
    runtimeOptions: { pluginIds: ['happier.agent.claude'] } });
  onTestFinished(() => plugins.dispose());
  await withTempDir('handoff-receiving-member-', async root => {
    const activeServerDir = join(root, 'receiver');
    const configDir = join(root, 'claude');
    const handoffId = 'held-handoff';
    // The requester differs from the Account installed on the receiving Machine.
    const hop = createRequesterHopFixture({ installed: { accountId: 'custodian' }, requester: { accountId: 'member' },
      foreign: { accountId: 'another-member' }, sessionId: 'source-session' });
    // The in-process worker sees the member's HOME, as the native launch gives it.
    const daemon = memberDaemon(root, undefined, { accountId: hop.atHop.accountId, projectChildEnvironment: true });
    const admission = { ...daemon.context.machineAdmission!, custodianAccountId: hop.installed.accountId };
    const { machineId, installationId } = admission;
    const homeId = 'home';
    const sourceMachineId = 'source-machine';
    const targetPath = join(daemon.workspaceRoot, 'target');
    const installation = tweetnacl.sign.keyPair();
    const installationPublicKey = Buffer.from(installation.publicKey).toString('base64url');
    const workspaceTargetAdmission = placement === 'absent' ? undefined : {
      machineAdmission: { ...admission, effectiveAccessClass: placement }, ownership: 'foreign' as const, accessClass: placement,
      destinationInstallation: { machineId, installationId, installationPublicKey } };
    // The continuation as Home issues it: the root's request id, no Session origin, the held TARGET.
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'verified-prepare-child', binding: {
      accountId: hop.atHop.accountId, authentication: { kind: 'account', tokenEpoch: 0 },
      serverIdentityId: homeId, machineId, custodianAccountId: hop.installed.accountId, installationId,
      target: { kind: 'machine', machineId }, actionId: SESSION_HANDOFF_PREPARE_TARGET_ACTION_ID_V1,
      requestId: 'root-request', requestEnvelopeDigest: 'a'.repeat(43), ...(placement === 'restricted' ? { restrictedTarget: true } : {}),
      accountEncryptionMode: 'plain', admittedMachineRole: admission.role,
      handoffAdmission: { sessionId: hop.agentSession.sessionId, sourceMachineId, targetMachineId: machineId,
        sourceInstallationId: 'source-installation', targetInstallationId: installationId },
      handoffContinuation: { handoffId, rootRequestId: 'root-request', rootRequestEnvelopeDigest: 'b'.repeat(43), holdTarget: true,
        ...(workspaceTargetAdmission ? { workspaceTargetAdmission } : {}) },
    } });
    expect(readExternalActionHandoffWorkspaceTargetAdmissionV1(authorization.binding)?.accessClass)
      .toBe(placement === 'absent' ? undefined : placement);
    const transcript = '{"type":"assistant","text":"copied to the receiving member"}\n';
    const handlers = new Map<string, RpcHandler>();
    const rpcHandlerManager = { registerHandler: (method: string, handler: RpcHandler) => handlers.set(method, handler) } as unknown as RpcHandlerManager;
    vi.stubEnv('HAPPIER_CLAUDE_CONFIG_DIR', configDir);
    await mkdir(activeServerDir, { mode: 0o700 });
    await mkdir(join(root, 'target'));
    registerMachineSessionHandoffRpcHandlers({
      rpcHandlerManager, localMachineId: machineId, runtimeConfig: { activeServerDir }, memberHandoffRuntime: daemon,
      resolveServerFeaturesSnapshot: () => ({ status: 'ready', features: FeaturesResponseSchema.parse({
        features: { sessions: { enabled: true, handoff: { enabled: true } }, machines: { enabled: true,
          transfer: { enabled: true, directPeer: { enabled: true } } } }, capabilities: {},
      }) }),
      requesterBootstrapBoundary: { serverId: homeId, serverHttpBaseUrl: 'http://home.test', happyHomeDir: root,
        getObservedServerIdentityId: () => homeId, readInstallation: async () => ({ machineId, identity: {
          version: 1, installationId, createdAt: 1, publicKey: installationPublicKey,
          privateKey: Buffer.from(installation.secretKey).toString('base64url'),
        } }) },
      acquirePayloadTransport: async () => ({ strategy: 'direct_peer', release: async () => {},
        requestPayload: async ({ destinationPath }) => {
          await writeSessionHandoffAgentBundleArtifact({ filePath: destinationPath,
            agentBundle: { agentId: 'claude', remoteSessionId: 'native', transcriptBase64: Buffer.from(transcript).toString('base64') } });
        },
      }),
    });
    const context: RpcHandlerContext = { ...daemon.context, machineAdmission: admission, callerInputAuthorization: authorization };
    const prepare = handlers.get(RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_V3)!;
    const request = { handoffId, sessionId: hop.agentSession.sessionId, sourceMachineId, targetMachineId: machineId,
      sourceSessionStorageMode: 'persisted', negotiatedTransportStrategy: 'direct_peer', targetPath };
    const jobs = createSessionHandoffPrepareTargetJobStore({ activeServerDir });
    const refusedBinding = { ok: false, errorCode: 'target_unavailable', failureCause: { phase: 'session.handoff.requester.binding' } };
    if (placement !== 'restricted') {
      // Without a Restricted admission the leaf keeps today's gate: this requester holds no record here.
      await expect(prepare(request, context)).resolves.toMatchObject(refusedBinding);
      await expect(jobs.findByHandoffId(handoffId)).resolves.toBeNull();
      expect(boundary.phases).not.toContain('native_spawn');
      return;
    }
    // Another person's admission at the receiving Machine never matches this binding.
    await expect(prepare(request, { ...context, machineAdmission: { ...admission, actorAccountId: hop.foreign.accountId } }))
      .resolves.toMatchObject(refusedBinding);
    await expect(jobs.findByHandoffId(handoffId)).resolves.toBeNull();
    await expect(prepare(request, context)).resolves.toMatchObject({ handoffId, status: { jobId: expect.any(String) } });
    // Environment residual: ready_for_cutover needs the plugin daemon module, which fails to load here (plugin_daemon_module_load_failed, as in the base import tests).
    await vi.waitFor(async () => {
      await expect(jobs.findByHandoffId(handoffId)).resolves.toMatchObject({
        prepareTargetAuthorization: { binding: { accountId: hop.atHop.accountId, handoffContinuation: { handoffId,
          workspaceTargetAdmission: { accessClass: 'restricted', machineAdmission: { effectiveAccessClass: 'restricted' } } } } } });
      expect(boundary.phases).toContain('native_spawn');
    });
    const job = await vi.waitFor(async () => {
      const current = (await jobs.findByHandoffId(handoffId))!;
      expect(isTerminalHandoffStatus(current.status)).toBe(true);
      return current;
    });
    const leasePath = join(activeServerDir, 'session-handoff', 'prepare-target-jobs-staging', job.jobId, 'lease', 'lease.json');
    await vi.waitFor(async () => { await expect(access(leasePath)).rejects.toMatchObject({ code: 'ENOENT' }); });
    // Let the mutation holding the lease finish before removing the temporary root.
    await withPrepareTargetJobMutationLock(resolvePrepareTargetJobPath(activeServerDir, job.jobId), async () => {});
  });
});

it.skipIf(process.platform !== 'linux').each([
  { agentId: 'claude', retained: false },
  { agentId: 'claude', retained: true },
  { agentId: 'codex', retained: true },
] as const)(
  'resumes a transferred $agentId transcript from the destination member’s native home (retained materialization $retained)', async ({ agentId, retained }) => {
  const plugins = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
    runtimeOptions: { pluginIds: [`happier.agent.${agentId}`] } });
  onTestFinished(() => plugins.dispose());
  const nativeFs: typeof import('node:fs/promises') = createRequire(import.meta.url)('node:fs/promises');
  const originalFs = { ...nativeFs };
  Object.assign(nativeFs, workspaceCheckoutFilesystemBoundary(originalFs));
  syncBuiltinESMExports();
  onTestFinished(() => { Object.assign(nativeFs, originalFs); syncBuiltinESMExports(); });
  await withTempDir('handoff-native-resume-', async root => {
    vi.stubEnv('CLAUDE_CONFIG_DIR', undefined);
    vi.stubEnv('HAPPIER_CLAUDE_CONFIG_DIR', undefined);
    vi.stubEnv('CODEX_HOME', undefined);
    const sourceDaemon = memberDaemon(join(root, 'source'), undefined, { accountId: 'source-member', projectChildEnvironment: true });
    const sourceMember = await prepareSessionHandoffMemberRuntime(sourceDaemon.context, sourceDaemon);
    const sourceHome = join(sourceDaemon.home, agentId === 'claude' ? '.claude' : '.codex');
    const codexRelativePath = 'sessions/2026/03/08/rollout-2026-03-08T10-00-00-native.jsonl';
    const sourceTranscript = join(sourceHome, agentId === 'claude' ? 'projects/source/native.jsonl' : codexRelativePath);
    const transcript = agentId === 'claude' ? '{"type":"assistant","text":"transferred"}\n'
      : '{"type":"session_meta","payload":{"id":"native"}}\n';
    await mkdir(dirname(sourceTranscript), { recursive: true, mode: 0o700 });
    await writeFile(sourceTranscript, transcript);
    const bundleFilePath = join(root, 'received-agent-bundle.bin');
    await writeMemberSessionHandoffArtifact({ member: sourceMember!, agentId, materializationKey: 'native-source', filePath: bundleFilePath, signal: sourceDaemon.context.signal,
      request: { sessionId: 'native', metadata: { externalSessionSource: agentId === 'claude'
        ? { kind: 'claudeConfig', configDir: sourceHome, projectId: 'source' }
        : { kind: 'codexHome', home: 'user', homePath: sourceHome } } } });
    const bundle = await readSessionHandoffAgentBundleFile(bundleFilePath);

    const daemon = memberDaemon(join(root, 'target'), undefined, { projectChildEnvironment: true });
    expect(daemon.home).not.toBe(sourceDaemon.home);
    const sessionId = 'transferred-session';
    const identity = retained ? { v: 1 as const, id: 'existing-materialization', createdAt: 1 } : undefined;
    const metadata = identity ? { connectedServiceMaterializationIdentityV1: identity } : {};
    const context: RpcHandlerContext = { ...daemon.context, requesterSessionBootstrap: {
      attribution: { serverId: 'home', accountId: 'member', machineId: 'machine', installationId: 'installation' },
      homeServerIdentityId: 'home', allowNativeAccountCredentials: false,
      getBoundSessionId: () => sessionId,
    } as NonNullable<RpcHandlerContext['requesterSessionBootstrap']> };
    const prepared = await prepareMemberSessionHandoffImport(context, { ...daemon, loadSessionMetadata: async () => metadata });
    const targetPath = join(daemon.workspaceRoot, 'target');
    await mkdir(targetPath, { recursive: true });
    const imported = await prepared!.import({ bundle, bundleFilePath, sessionId, targetPath,
      sessionStorageMode: 'persisted', signal: daemon.context.signal });
    const launch = await prepareDaemonConnectedServices({
      catalogAgentId: agentId, normalizedExistingSessionId: sessionId, requestedSessionId: sessionId,
      effectiveResume: imported.remoteSessionId, options: { directory: targetPath, ...metadata },
      preparedAgentIsolationIdentity: { nativeIdentity: daemon.identity, memberIdentity: daemon.identity },
      credentials: { token: 'fixture', encryption: null }, api: {
        getAccountEncryptionMode: async () => 'plain',
      } as Parameters<typeof prepareDaemonConnectedServices>[0]['api'],
      activeServerDir: join(root, 'server'), connectedServicesMaterializationBaseDir: join(root, 'materialized'),
      processEnv: { HOME: join(root, 'custodian') }, connectedServiceRefreshCoordinator: null, pluginRuntimeRegistry: plugins.registry,
    });
    if (!launch.ok) throw new Error(launch.result.errorMessage);
    try {
      const source = imported.directSource;
      const launchHome = launch.agentLaunchMaterials?.environment[agentId === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME'];
      expect(launchHome).toBeTruthy();
      if (source.kind === 'claudeConfig' && typeof source.projectId === 'string' && agentId === 'claude') {
        expect(source.configDir).toBe(launchHome);
        await expect(readFile(join(launchHome!, 'projects', source.projectId, 'native.jsonl'), 'utf8')).resolves.toBe(transcript);
      } else if (source.kind === 'codexHome' && agentId === 'codex') {
        expect(source.homePath).toBe(launchHome);
        await expect(readFile(join(launchHome!, codexRelativePath), 'utf8')).resolves.toBe(transcript);
      } else throw new Error(`Missing imported ${agentId} transcript source`);
    } finally { await launch.auth?.cleanupOnExit?.(); }
  });
});

// With one user for everybody, the Session starts in a folder of its own below that user's home. A move reads and writes only there.
it.skipIf(process.platform !== 'linux')('moves a guest\'s conversation to and from their Session\'s own folder on a computer with one user for everybody', async () => {
  const plugins = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
    runtimeOptions: { pluginIds: ['happier.agent.claude'] } });
  onTestFinished(() => plugins.dispose());
  const nativeFs: typeof import('node:fs/promises') = createRequire(import.meta.url)('node:fs/promises');
  const originalFs = { ...nativeFs };
  Object.assign(nativeFs, workspaceCheckoutFilesystemBoundary(originalFs));
  syncBuiltinESMExports();
  onTestFinished(() => { Object.assign(nativeFs, originalFs); syncBuiltinESMExports(); });
  await withTempDir('handoff-shared-user-', async root => {
    vi.stubEnv('CLAUDE_CONFIG_DIR', undefined);
    vi.stubEnv('HAPPIER_CLAUDE_CONFIG_DIR', undefined);
    const member = memberDaemon(root, undefined, { role: 'manage' });
    const home = '/home/happier-agent';
    sharedUserHome = home;
    boundary.mounts = [{ path: home, backing: join(root, 'shared-home'), uid: process.getuid!(), gid: process.getgid!(), mode: 0o40700 }];
    await mkdir(join(root, 'shared-home'), { mode: 0o700 });
    const agentIsolation = { managedHappierBinaryPath: memberCli,
      read: () => ({ enabled: true, status: { kind: 'effective' as const, platform: 'linux' as const }, workspaceRoots: [] }) };
    const daemon = { agentIsolation, resolveHostHomeServerIdentityId: member.resolveHostHomeServerIdentityId, nativeOperationRuntime: {
      prepareNativeOperation: (input: Parameters<typeof prepareRequesterNativeOperation>[0]) => prepareRequesterNativeOperation(input, {
        machine: agentIsolation, homeServerIdentityId: 'home', machineId: 'machine', installationId: 'installation' }) } };
    boundary.launch = async (input, output) => {
      const frame = await readAgentLaunchFrame(input);
      if ('action' in frame) throw new Error('Expected a native launch');
      expect(frame.nativeIdentity).toBeUndefined();
      await publishAgentLaunchMaterials(frame, home);
      const previousEnvironment = process.env;
      process.env = { ...previousEnvironment, ...frame.environment, HOME: home };
      try {
        await runWorkspaceEffectWorker([], { input, output, signal: member.context.signal, currentDirectory: () => home });
      } finally { process.env = previousEnvironment; }
    };
    const ownerTranscript = join(home, '.claude/projects/owner/private.jsonl');
    await mkdir(dirname(ownerTranscript), { recursive: true });
    await writeFile(ownerTranscript, '{"type":"assistant","text":"another person"}\n');

    const sessionId = 'moved-session';
    const targetPath = join(root, 'any-folder');
    await mkdir(targetPath);
    const record = { type: 'assistant', text: 'moved' };
    const prepared = await prepareMemberSessionHandoffImport(member.context, daemon);
    const imported = await prepared!.import({ sessionId, targetPath, sessionStorageMode: 'persisted', signal: member.context.signal,
      bundle: { agentId: 'claude', remoteSessionId: 'native', transcriptBase64: Buffer.from(`${JSON.stringify(record)}\n`).toString('base64') } });

    const launch = await prepareDaemonConnectedServices({
      catalogAgentId: 'claude', normalizedExistingSessionId: sessionId, requestedSessionId: sessionId,
      effectiveResume: imported.remoteSessionId, options: { directory: targetPath },
      preparedAgentIsolationIdentity: { nativeIdentity: { agentUid: 2401, agentGid: 2401, home } },
      credentials: { token: 'fixture', encryption: null }, api: {
        getAccountEncryptionMode: async () => 'plain',
      } as Parameters<typeof prepareDaemonConnectedServices>[0]['api'],
      activeServerDir: join(root, 'server'), connectedServicesMaterializationBaseDir: join(root, 'materialized'),
      processEnv: { HOME: join(root, 'custodian') }, connectedServiceRefreshCoordinator: null, pluginRuntimeRegistry: plugins.registry,
    });
    if (!launch.ok) throw new Error(launch.result.errorMessage);
    onTestFinished(async () => { await launch.auth?.cleanupOnExit?.(); });
    const source = imported.directSource;
    if (source.kind !== 'claudeConfig' || typeof source.projectId !== 'string' || typeof source.configDir !== 'string') throw new Error('Missing imported Claude project');
    expect(source.configDir).toBe(launch.agentLaunchMaterials?.environment.CLAUDE_CONFIG_DIR);
    await expect(readdir(join(home, '.claude/projects'))).resolves.toEqual(['owner']);

    const runtime = await prepareSessionHandoffMemberRuntime(member.context, daemon);
    const leave = (file: string, from: Readonly<Record<string, string>>, conversation: string) => writeMemberSessionHandoffArtifact({
      member: runtime!, agentId: 'claude', materializationKey: sessionId, filePath: join(root, file), signal: member.context.signal,
      request: { sessionId: conversation, metadata: { externalSessionSource: { kind: 'claudeConfig', ...from } } } });
    await leave('own.bin', { configDir: source.configDir, projectId: source.projectId }, 'native');
    expect(await readSessionHandoffAgentBundleRecords(await readSessionHandoffAgentBundleFile(join(root, 'own.bin')))).toEqual([record]);
    await expect(leave('other.bin', { configDir: join(home, '.claude'), projectId: 'owner' }, 'private')).rejects.toThrow();
    expect(boundary.childFailure).toBeUndefined();
  });
});

it.skipIf(process.platform !== 'linux')('removes a Session allocation through its member with only Machine policy on the daemon', async () => {
  await withTempDir('member-native-removal-', async root => {
    const daemon = memberDaemon(root);
    const directory = join(daemon.workspaceRoot, 'allocation');
    await mkdir(directory);
    const filename = join(directory, 'owned');
    await writeFile(filename, 'owned bytes');
    const removal = await prepareManagedSessionDirectoryRemovalAsMember({
      nativeOperationRuntime: daemon.nativeOperationRuntime, ingress: daemon.context,
      operation: { signal: daemon.context.signal, operationProgress: { update() {} }, operationOwnerUpdate: { update() {} } }, directory,
      async prepareRemoval(reads) {
        expect(Buffer.from(await reads.readFile(filename)).toString()).toBe('owned bytes');
      },
    });
    try {
      await access(join(root, 'allocation'));
      await removal.remove();
      await expect(access(join(root, 'allocation'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect(boundary.childFailure).toBeUndefined();
    } finally { await removal.dispose(); }
  });
});
