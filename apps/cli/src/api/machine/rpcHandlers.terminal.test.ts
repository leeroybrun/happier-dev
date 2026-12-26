import { Buffer } from 'node:buffer';
import { createServer } from 'node:http';
import axios from 'axios';
import { mkdtemp, mkdir, realpath, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { describe, expect, it, onTestFinished, vi } from 'vitest';

const nativeTerminalFilesystem = vi.hoisted(() => ({ workspace: undefined as undefined | { path: string; backing: string } }));
vi.mock('node:fs/promises', async original => {
  const actual = await original<typeof import('node:fs/promises')>();
  return { ...actual, async realpath(path: Parameters<typeof actual.realpath>[0]) {
    if (String(path) === nativeTerminalFilesystem.workspace?.path) {
      await actual.realpath(nativeTerminalFilesystem.workspace.backing);
      return String(path);
    }
    return actual.realpath(path);
  } };
});

import {
  TERMINAL_STREAM_MAX_FRAMES,
  AuthTokenProvenanceSchema,
  DaemonTerminalEnsureResponseSchema,
  TerminalStreamReadResponseSchema,
  decodeTerminalStreamBytesFrame,
  type TerminalStreamBytesFrame,
} from '@happier-dev/protocol';
import { createProjectServiceDeclarationTargetIdV1 } from '@happier-dev/protocol/local/services/actions/v1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { createHostReviewedChildPortV1 } from '@happier-dev/protocol/actions/executor/deploymentRoleChild';
import type { HostReviewedChildPortV1 } from '@happier-dev/protocol/actions/executor/types';
import { MACHINE_TERMINAL_PACKAGE_SCRIPT_CHILD_V1 } from '@happier-dev/protocol/actions/specs/machineTerminalActionIdsV1';

import { RpcHandlerManager, RpcTransportDisconnect } from '../rpc/RpcHandlerManager';
import { registerMachineTerminalRpcHandlers as registerUnadmittedMachineTerminalRpcHandlers } from './rpcHandlers.terminal';
import { authorizeMachineRpcRequest } from './machineRpcAuthorization';
import { RPC_ERROR_CODES, readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { registerMachineRpcHandlers } from './rpcHandlers';
import * as ptyBoundary from '@/terminal/pty/provider';
import * as processBoundary from '@happier-dev/cli-common/process';
import * as processTerminationBoundary from '@/processes/terminate/terminateProcessTree';
import { createTerminalPtySessionManager, type TerminalPtySessionManager } from '@/terminal/pty/sessions';
import type { PtyProcess, PtyProvider, PtySpawnParams } from '@/terminal/pty/provider';
import type { RpcHandler, RpcHandlerContext } from '@/api/rpc/types';
// The in-memory RPC transport erases registered callback types; real handlers validate incoming request bodies.
import { createHostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import { createDaemonAdmissionDrain } from '@/daemon/lifecycle/admissionDrain';
import { createManagedActivityInventory } from '@/daemon/lifecycle/managedActivity';
import { MANAGED_ACTIVITY_READ_RPC_METHOD } from '@happier-dev/protocol/machines/managed/managedIntentV1';
import { registerManagedActivityRpcHandlers } from './rpcHandlers.managedActivity';
import { createProjectWorkerAdmission } from '@/workspaces/execution/projectWorkerAdmission';
import { createProjectFiniteAction, type ProjectFiniteActionRuntime } from '@/workspaces/projectSetup/projectFiniteAction';
import { createProjectNativeToolchainIoForHost } from '@/plugins/runtime/invocation/services/exec';
import { createWorkspaceExecutionConfigClientV1 } from '@happier-dev/protocol/workspaces/workspaceExecutionConfigClientV1';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { createCliActionExecutorHarness } from '@/session/actions/createCliActionExecutorHarness';
import { projectSessionAccessCapabilitiesV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { reviewProjectSetupEffect } from '@/workspaces/projectSetup/projectSetupPreparation';
import { createProjectSetupSuccessStore } from '@/workspaces/projectSetup/projectSetupSuccess';
import { authorizeFilesystemPath } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemPathAuthorization';
import { projectRequesterAccountActionAuthorization } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { projectExternalActionRequesterHttpAuthorization } from '@/api/externalActionExecutionAuthorization';
import { ExternalActionExecutionAuthorizationV1Schema, ExternalActionRequestEnvelopeV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import nacl from 'tweetnacl';
import { updateSettings, writeDaemonState } from '@/persistence';
import { configuration, reloadConfiguration } from '@/configuration';
import { runAddedHostedSession } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { runBackendSessionCliCommand } from '@/cli/runBackendSessionCliCommand';
import { applyEphemeralServerSelectionFromPrefixArgs } from '@/server/serverSelection';
import { deriveServerIdFromUrl } from '@/server/serverId';
import { createCliMachineActionServerScopeCurrent } from '@/session/actions/cliActionDeps/machineTransport';
import { SignedRootActionExecuteRequestSchema } from '@/daemon/externalActions/signedRootActionControl';
import { SessionSpawnNewInputV2Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import { projectAccountRowsReadHttpResponse } from '@/workspaces/projectAccountRows.testkit';
import { withTempDir } from '@/testkit/fs/tempDir';
import { ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1 } from '@happier-dev/protocol/account/encryptionMode';
import { HomeConnectionDescriptorV1Schema } from '@happier-dev/protocol/auth/accountDirectory';
import { readDaemonTerminalPtyConfig } from '@/terminal/pty/config';
import { resolveDaemonTerminalLaunch } from '@/terminal/pty/launch';
import { resolveAdmittedRequesterAccountReadRuntime } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { createAccountEncryptionCurrentnessFixture, createSessionNotificationContextFixture } from '@/testkit/backends/sessionFixtures';
import { DaemonTerminalListResponseV1Schema } from '@happier-dev/protocol/daemon/terminal';
import { discoverLocalServiceRunTargets } from '@/daemon/local/services/launch/runTargets';
import { createAgentIsolationOperationContext } from '@/daemon/agentIsolation/agentIsolationSessionContext';
import { prepareRequesterNativeOperation } from '@/daemon/agentIsolation/prepareNativeOperation';
import { createAgentIsolationMemberPreparationBoundary, runAgentIsolationMemberReadinessBoundary } from '@/daemon/agentIsolation/agentIsolationEffects.testkit';
import { writeAgentIsolationMemberBinding } from '@/daemon/agentIsolation/memberBindings';
import { buildAgentIsolationProvisioningSteps } from '@/daemon/agentIsolation/provisioning';
import { createPluginReloadController } from '@/plugins/runtime/reload/controller';
import type { HostAgentIsolationLaunchContext } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { deriveAgentIsolationMemberIdentity } from '@/daemon/agentIsolation/provisioning';
import { AGENT_LAUNCH_TERMINAL_READY, AGENT_LAUNCH_TERMINAL_ACCEPTED, readAgentLaunchFrame, type AgentLaunchPayload } from '@/daemon/agentIsolation/agentLaunchFrame';
import { authorizeResolvedProjectExecLaunchForHost } from '@/plugins/runtime/invocation/services/exec';
import { selectHostRequesterExecutionIdentity } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { registerMachineAccessLossReceiver } from '@/daemon/externalActions/registerMachineAccessLossReceiver';
import { MACHINE_ACCESS_LOSS_SERVER_ORIGIN } from '@happier-dev/protocol/socketRpc';
import { withSavedSecretMaterializer } from '@/settings/secrets/savedSecretCatalog.testkit';
import { projectSharedSetupDigestV1 } from '@happier-dev/protocol/projects/projectSetupV1';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { getHostWorktreePortsOwner } from '@/workspaces/execution/worktreePorts';
import { buildSessionCreationCorrespondence } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';

/** Held authenticated Home at this fixture's installed Machine boundary. */
function registerMachineTerminalRpcHandlers(params: Parameters<typeof registerUnadmittedMachineTerminalRpcHandlers>[0]) {
  return registerUnadmittedMachineTerminalRpcHandlers({ ...params, deps: {
    serverId: 'home', resolveHostHomeServerIdentityId: async () => 'stable-home', ...params.deps,
  } });
}

function describeTerminalEnsureRefusal(result: unknown): string {
  if (!result || typeof result !== 'object') return 'Terminal Ensure returned no structured result';
  const code = (key: 'errorCode' | 'error') => {
    const value: unknown = Reflect.get(result, key);
    return typeof value === 'string' && /^[a-z][a-z0-9_]*$/.test(value) ? value : 'unavailable';
  };
  return `Terminal Ensure errorCode=${code('errorCode')} error=${code('error')}`;
}

/** Explicit authenticated network input, never synthesized for an absent caller. */
function ownerIngress(sessionId?: string): RpcHandlerContext {
  return { signal: new AbortController().signal, callerAuthority: 'present_user',
    machineAdmission: { actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'machine',
      installationId: 'installation', role: 'manage', encryptionMode: 'plain' },
    verifyMachineAdmissionCurrent: async () => true,
    ...(sessionId ? { authorization: { kind: 'session.write', sessionId } } : {}) };
}

/** Re-enter the real Machine authorizer for a new RPC; only Home's reply is substituted. */
function createMachineTerminalRpcIngress(handlers: ReadonlyMap<string, RpcHandler>, verifyMachineAdmission: () => Promise<boolean>,
  logger?: (message: string, data?: unknown) => void,
  authorizationSource?: Parameters<typeof authorizeMachineRpcRequest>[2]) {
  const rpc = new RpcHandlerManager({ scopePrefix: 'machine', localMachineId: 'machine', encryptionMode: 'plain',
    ...(logger ? { logger } : {}),
    authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: 'machine',
      resolveCustodianAccountId: async () => 'owner', resolveInstallationId: () => 'installation',
      resolveHomeServerIdentityId: async () => 'stable-home', verifyMachineAdmission }, authorizationSource) });
  for (const [method, handler] of handlers) rpc.registerHandler(method, handler);
  return rpc;
}

class FakePty implements PtyProcess {
  readonly pid = 4321;
  write(): void { }
  resize(): void { }
  kill(): void { }
  onData(_listener: (data: string) => void): { dispose: () => void } { return { dispose: () => { } }; }
  onExit(_listener: (e: { exitCode: number; signal?: number | undefined }) => void): { dispose: () => void } {
    return { dispose: () => { } };
  }
}

class FakePtyProvider implements PtyProvider {
  public readonly spawned: PtySpawnParams[] = [];

  spawn(params: PtySpawnParams): PtyProcess {
    this.spawned.push(params);
    return new FakePty();
  }
}

class FakeInteractivePty implements PtyProcess {
  constructor(readonly pid = 4343) {}
  get ownedProcessGroupId(): number { return this.pid; }
  exited = false;
  readonly writes: string[] = [];
  private readonly onDataBytesListeners = new Set<(data: Buffer | string) => void>();
  private readonly exitListeners = new Set<(event: { exitCode: number; signal?: number }) => void>();
  private pendingLine = '';
  resizeError: Error | null = null;

  write(data: string): void {
    const chunk = String(data);
    this.writes.push(chunk);
    this.pendingLine += chunk.replace(/\r/g, '\n');
    if (!this.pendingLine.includes('\n')) {
      return;
    }

    const [line, ...rest] = this.pendingLine.split('\n');
    this.pendingLine = rest.join('\n');
    this.emitBytes(Buffer.from(`ran:${line.trim()}\r\n`, 'utf8'));
  }

  resize(_cols: number, _rows: number): void { if (this.resizeError) throw this.resizeError; }
  kill(): void { }
  onData(_listener: (data: string) => void): { dispose: () => void } { return { dispose: () => { } }; }
  onDataBytes(listener: (data: Buffer | string) => void): { dispose: () => void } {
    this.onDataBytesListeners.add(listener);
    return {
      dispose: () => {
        this.onDataBytesListeners.delete(listener);
      },
    };
  }
  onExit(listener: (e: { exitCode: number; signal?: number | undefined }) => void): { dispose: () => void } {
    this.exitListeners.add(listener);
    return { dispose: () => { this.exitListeners.delete(listener); } };
  }
  exit(exitCode: number): void { this.exited = true; for (const listener of this.exitListeners) listener({ exitCode }); }

  emitBytes(data: Buffer | string): void {
    for (const listener of this.onDataBytesListeners) {
      listener(data);
    }
  }
}

class FakeInteractivePtyProvider implements PtyProvider {
  public readonly spawned: Array<{ params: PtySpawnParams; pty: FakeInteractivePty }> = [];
  onSpawn?: (params: PtySpawnParams) => void;

  spawn(params: PtySpawnParams): PtyProcess {
    const pty = new FakeInteractivePty(4343 + this.spawned.length);
    this.spawned.push({ params, pty });
    this.onSpawn?.(params);
    return pty;
  }
}

describe('registerMachineTerminalRpcHandlers', () => {
  it('restarts the recorded launch in its Session terminal and refuses a raw or foreign PTY', async () => {
    const provider = new FakeInteractivePtyProvider();
    const env = { SHELL: '/bin/sh', HAPPIER_TEST_RESTART_ENV: 'at-launch' };
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider, config: readDaemonTerminalPtyConfig({}).sessionManager, env, platform: 'linux',
      probeProcessGroup: pid => provider.spawned.some(entry => entry.pty.pid === pid && !entry.pty.exited) ? 'alive' : 'absent',
      stopProcessTree: async ({ pid }) => { provider.spawned.find(entry => entry.pty.pid === pid)!.pty.exit(0); },
    });
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({
      rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { sessionManager: manager, env: {}, serverId: 'home', requiredSessionId: 'session' },
    });
    const write = vi.spyOn(FakeInteractivePty.prototype, 'write');
    try {
      const cwd = tmpdir();
      const command = 'echo recorded-program\n';
      const launchProcess = await resolveDaemonTerminalLaunch({ kind: 'shell_command', command }, { env, platform: 'linux' });
      const program = await manager.ensure({ terminalKey: 'program', sessionId: 'session', cwd,
        requesterAccountId: 'owner', launchProcess });
      const raw = await manager.ensure({ terminalKey: 'raw', sessionId: 'session', cwd });
      const foreign = await manager.ensure({ terminalKey: 'foreign', sessionId: 'another-session', cwd,
        launchProcess });
      if (!program.ok || !raw.ok || !foreign.ok) throw new Error('Fixture terminals did not start');
      const restart = handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESTART)!;
      const restartRecorded = (terminalKey: string, recordedTerminalId: string) =>
        restart({ terminalKey, recordedTerminalId, sessionId: 'session' }, ownerIngress('session'));
      await expect(restartRecorded('raw', raw.terminalId)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_not_found' });
      await expect(restartRecorded('foreign', foreign.terminalId)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      await expect(restartRecorded('wrong-key', program.terminalId)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_not_found' });
      expect(provider.spawned).toHaveLength(3);

      env.HAPPIER_TEST_RESTART_ENV = 'changed-after-launch';
      const restarted = DaemonTerminalEnsureResponseSchema.parse(await restartRecorded('program', program.terminalId));
      expect(restarted).toMatchObject({ ok: true, reused: false });
      if (!restarted.ok) throw new Error('Recorded program did not restart');
      expect(manager.get(restarted.terminalId)).toMatchObject({ terminalKey: 'program', sessionId: 'session', cwd });
      expect(manager.get(program.terminalId)).toBeUndefined();
      expect(provider.spawned.at(-1)?.params.options).toMatchObject({ cwd, env: { HAPPIER_TEST_RESTART_ENV: 'at-launch' } });
      expect(write.mock.calls.filter(([data]) => data === command)).toHaveLength(3);

      provider.spawned.at(-1)!.pty.exit(7);
      provider.spawned[2]!.pty.exit(7);
      expect(manager.readRecordedProgramFailures('owner')).toEqual([
        expect.objectContaining({ terminalId: restarted.terminalId, terminalKey: 'program', sessionId: 'session',
          ended: true, exit: { exitCode: 7, signal: null } }),
      ]);
      await expect(restartRecorded('wrong-key', restarted.terminalId)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_not_found' });
      await expect(restartRecorded('foreign', foreign.terminalId)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      const restartedAfterExit = DaemonTerminalEnsureResponseSchema.parse(await restartRecorded('program', restarted.terminalId));
      expect(restartedAfterExit).toMatchObject({ ok: true, reused: false });
      if (!restartedAfterExit.ok) throw new Error('Exited recorded program did not restart');
      expect(manager.get(restartedAfterExit.terminalId)).toMatchObject({ terminalKey: 'program', sessionId: 'session', cwd });
      expect(manager.get(restarted.terminalId)).toBeUndefined();
      expect(provider.spawned.at(-1)?.params.options).toMatchObject({ cwd, env: { HAPPIER_TEST_RESTART_ENV: 'at-launch' } });
      expect(write.mock.calls.filter(([data]) => data === command)).toHaveLength(4);
    } finally {
      write.mockRestore();
      registration.dispose();
      manager.dispose();
    }
  });

  it('withdraws every requester shell without waiting for the first process to exit, leaving other people untouched', async () => {
    const { registerMachineAccessLossReceiver } = await import('@/daemon/externalActions/registerMachineAccessLossReceiver');
    const { MACHINE_ACCESS_LOSS_SERVER_ORIGIN } = await import('@happier-dev/protocol/socketRpc');
    const provider = new FakeInteractivePtyProvider();
    const stopped: number[] = [];
    let releaseStop!: () => void;
    const stopping = new Promise<void>(resolve => { releaseStop = resolve; });
    const manager = createTerminalPtySessionManager({ ptyProvider: provider,
      config: readDaemonTerminalPtyConfig({}).sessionManager, env: {}, platform: 'linux',
      // Process termination can be slow. Only this OS boundary is held; RPC
      // authorization, withdrawal selection and PTY lifecycle remain real.
      stopProcessTree: async ({ pid }) => {
        if (pid === undefined) throw new Error('Fixture terminal has no process ID');
        stopped.push(pid);
        await stopping;
        provider.spawned.find(entry => entry.pty.pid === pid)!.pty.exit(0);
      } });
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({
      rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { sessionManager: manager, env: {}, serverId: 'home' },
    });
    registerMachineAccessLossReceiver({ registerHandler(method, handler) { handlers.set(method, handler); } }, {
      serverId: 'home', machineId: 'machine', resolveInstallationId: () => 'installation',
      cleanupRequesterMachineTerminals: input => registration.cleanupRequesterMachineTerminals({ ...input, serverId: 'home' }),
    });
    const rpc = createMachineTerminalRpcIngress(handlers, async () => {
      throw new Error('Authenticated Home withdrawal must not recheck admission');
    }, undefined, 'authenticated_home_socket');
    const withdraw = (subjectAccountId: string) => rpc.handleRequest({
      method: `machine:${RPC_METHODS.DAEMON_MACHINE_ACCESS_LOSS}`,
      authorization: MACHINE_ACCESS_LOSS_SERVER_ORIGIN, machineAdmission: ownerIngress().machineAdmission,
      params: { v: 1, subjectAccountId },
    });
    const opened: string[] = [];
    let loss: ReturnType<typeof withdraw> | undefined;
    try {
      for (const [index, requesterAccountId] of ['alice', 'alice', 'bob', 'owner'].entries()) {
        const terminal = await manager.ensure({ terminalKey: `withdrawal-${index}`, cwd: tmpdir(),
          custody: { kind: 'machine', serverId: 'home', requesterAccountId, machineId: 'machine',
            installationId: 'installation', rootPath: tmpdir() } });
        if (!terminal.ok) throw new Error('Fixture terminal did not open');
        opened.push(terminal.terminalId);
      }
      expect(await withdraw('unrelated')).toEqual({ kind: 'settled' });
      expect(stopped).toEqual([]);
      loss = withdraw('alice');
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(stopped, 'both Alice shells receive stop before either process exit settles')
        .toEqual(provider.spawned.slice(0, 2).map(entry => entry.pty.pid));
      releaseStop();
      expect(await loss).toEqual({ kind: 'settled' });
      expect(manager.list().map(terminal => terminal.terminalId)).toEqual(opened.slice(2));
      for (const terminalId of opened.slice(2)) {
        expect(await manager.input({ terminalId, data: 'still usable\n' })).toEqual({ ok: true });
      }
    } finally {
      releaseStop();
      await loss;
      registration.dispose();
    }
  });

  const openHeldOutputFixture = async (terminalKey: string, holdUntilExit: boolean, requesterAccountId = 'owner') => {
    const provider = new FakeInteractivePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider,
      config: readDaemonTerminalPtyConfig({}).sessionManager, env: {}, platform: 'linux',
      stopProcessTree: async ({ pid }) => { provider.spawned.find(entry => entry.pty.pid === pid)!.pty.exit(0); } });
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({
      rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { sessionManager: manager, env: {}, serverId: 'home' },
    });
    const opened = await manager.ensure({ terminalKey, cwd: tmpdir(),
      ...(holdUntilExit ? { holdUntilExit: true, launchProcess: { file: '/managed/tool', args: [] } } : {}),
      custody: { kind: 'machine', serverId: 'home', requesterAccountId, machineId: 'machine',
        installationId: 'installation', rootPath: tmpdir() } });
    if (!opened.ok) throw new Error('Fixture terminal did not open');
    onTestFinished(() => registration.dispose());
    return { provider, manager, registration, terminalId: opened.terminalId,
      read: handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)! };
  };
  const settleTurn = () => new Promise<void>(resolve => setImmediate(resolve));
  const lossInput = () => ({ serverId: 'home', requesterAccountId: 'owner', machineId: 'machine',
    installationId: 'installation', signal: new AbortController().signal, isCurrentInstallation: () => true });

  it.each(['use', 'removed'] as const)('evicts a grantee Machine terminal on Manage→%s without cancelling retained Project Use', async remaining => {
    const { manager, registration, terminalId, read } = await openHeldOutputFixture(`downgrade-${remaining}`, false, 'bob');
    const exited = manager.waitForExit({ terminalId });
    const project = await manager.ensure({ terminalKey: `project-${remaining}`, cwd: tmpdir(),
      custody: { serverId: 'home', requesterAccountId: 'bob', machineId: 'machine', installationId: 'installation',
        rootPath: tmpdir(), workspaceRefId: 'project-workspace', projectKey: 'project' } });
    if (!project.ok) throw new Error('Project terminal did not open');
    const owner = await manager.ensure({ terminalKey: `owner-${remaining}`, cwd: tmpdir(),
      custody: { kind: 'machine', serverId: 'home', requesterAccountId: 'owner', machineId: 'machine',
        installationId: 'installation', rootPath: tmpdir() } });
    if (!owner.ok) throw new Error('Owner terminal did not open');
    const handlers = new Map<string, RpcHandler>();
    registerMachineAccessLossReceiver({ registerHandler(method, handler) { handlers.set(method, handler); } }, {
      serverId: 'home', machineId: 'machine', resolveInstallationId: () => 'installation',
      cleanupRequesterMachineTerminals: input => registration.cleanupRequesterMachineTerminals({ ...input, serverId: 'home' }),
    });
    const rpc = createMachineTerminalRpcIngress(handlers, async () => true);
    expect(await rpc.handleRequest({ method: `machine:${RPC_METHODS.DAEMON_MACHINE_ACCESS_LOSS}`,
      authorization: MACHINE_ACCESS_LOSS_SERVER_ORIGIN, machineAdmission: ownerIngress().machineAdmission,
      params: { v: 1, subjectAccountId: 'bob', ...(remaining === 'use' ? { remainingRole: 'use' } : {}) },
    }, undefined, 'authenticated_home_socket')).toEqual({ kind: 'settled' });
    expect(manager.list().some(terminal => terminal.terminalId === terminalId)).toBe(false);
    expect(await exited).toMatchObject({ kind: 'exited', terminationCause: 'stop_requested' });
    expect(manager.list().some(terminal => terminal.terminalId === project.terminalId)).toBe(remaining === 'use');
    expect(manager.list().some(terminal => terminal.terminalId === owner.terminalId)).toBe(true);
    if (remaining === 'use') expect(await manager.input({ terminalId: project.terminalId, data: 'still usable\n' })).toEqual({ ok: true });
    expect(await read({ terminalId, byteOffset: 0 }, { ...ownerIngress(), machineAdmission: {
      actorAccountId: 'bob', custodianAccountId: 'owner', machineId: 'machine', installationId: 'installation',
      role: 'use', encryptionMode: 'plain',
    } })).toMatchObject({ ok: false, code: 'terminal_not_found' });
  });

  it('holds an idle output read until bytes arrive, then releases the next held read on cancellation', async () => {
    const { provider, terminalId, read } = await openHeldOutputFixture('idle-held-output', false);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    onTestFinished(() => { vi.useRealTimers(); });
    const controller = new AbortController();
    const context = { ...ownerIngress(), signal: controller.signal };
    let completedIdleReads = 0;
    const pending = Promise.resolve(read({ terminalId, byteOffset: 0, controlCursor: 0, holdForOutput: true }, context))
      .then(value => { completedIdleReads++; return TerminalStreamReadResponseSchema.parse(value); });
    await settleTurn();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(completedIdleReads, 'idle output stays one pending RPC, with zero empty completions').toBe(0);
    provider.spawned[0]!.pty.emitBytes(Buffer.from('held-output'));
    const output = await pending;
    expect(output).toMatchObject({ ok: true, nextByteOffset: 11, done: false, holdForOutput: true });
    if (!output.ok) throw new Error('Fixture output read failed');
    expect(Buffer.concat(output.frames.filter((frame): frame is TerminalStreamBytesFrame => frame.t === 'bytes')
      .map(frame => Buffer.from(decodeTerminalStreamBytesFrame(frame)))).toString('utf8')).toBe('held-output');

    let settledAfterOutput: unknown;
    const waiting = Promise.resolve(read({ terminalId, byteOffset: output.nextByteOffset, controlCursor: output.nextControlCursor ?? 0,
      ackedByteOffset: output.nextByteOffset, creditBytes: 1024, holdForOutput: true }, context))
      .then(value => { settledAfterOutput = value; });
    await settleTurn();
    expect(settledAfterOutput, 'a consumed cursor waits for new output').toBeUndefined();
    controller.abort();
    await waiting;
    expect(settledAfterOutput).toMatchObject({ ok: false, code: 'terminal_forbidden' });
  });

  it('answers a held read as an unreachable computer, not as withdrawn access, when Happier ends its connection', async () => {
    const { terminalId, read } = await openHeldOutputFixture('held-until-happier-ends', false);
    const connection = new AbortController();
    const held = Promise.resolve(read({ terminalId, byteOffset: 0, controlCursor: 0, holdForOutput: true },
      { ...ownerIngress(), signal: connection.signal })).catch((error: unknown) => error);
    await settleTurn();
    connection.abort(new RpcTransportDisconnect());
    expect(readRpcErrorCode(await held)).toBe(RPC_ERROR_CODES.METHOD_NOT_AVAILABLE);
  });

  it('answers an ordinary read and a credit-blocked read at once, and gives back an idle hold before half the RPC budget', async () => {
    const { provider, terminalId, read } = await openHeldOutputFixture('unheld-reads', false);
    const ordinary = await read({ terminalId, byteOffset: 0 }, ownerIngress());
    expect(ordinary).toMatchObject({ ok: true, frames: [] });
    expect(ordinary).not.toHaveProperty('holdForOutput');
    provider.spawned[0]!.pty.emitBytes(Buffer.from('waiting'));
    expect(await read({ terminalId, byteOffset: 0, creditBytes: 0, holdForOutput: true },
      { ...ownerIngress(), deadlineAtMs: Date.now() + 60_000 }))
      .toMatchObject({ ok: true, frames: [], availableByteOffset: 7 });
    const startedAt = Date.now();
    const idle = await read({ terminalId, byteOffset: 7, holdForOutput: true },
      { ...ownerIngress(), deadlineAtMs: startedAt + 40 });
    expect(idle).toMatchObject({ ok: true, frames: [], nextByteOffset: 7 });
    expect(Date.now() - startedAt).toBeLessThan(40);
    provider.spawned[0]!.pty.emitBytes(Buffer.from('after-deadline'));
    const resumed = TerminalStreamReadResponseSchema.parse(await read({ terminalId, byteOffset: 7 }, ownerIngress()));
    expect(resumed).toMatchObject({ ok: true, nextByteOffset: 21 });
    if (!resumed.ok) throw new Error('Resume failed');
    expect(resumed.frames.filter(frame => frame.t === 'bytes').map(frame =>
      Buffer.from(decodeTerminalStreamBytesFrame(frame)).toString()).join('')).toBe('after-deadline');
  });

  it('delivers output produced in the same turn as a held read without another RPC', async () => {
    const { provider, terminalId, read } = await openHeldOutputFixture('snapshot-wake-gap', false);
    const pending = read({ terminalId, byteOffset: 0, controlCursor: 0, holdForOutput: true }, ownerIngress());
    queueMicrotask(() => provider.spawned[0]!.pty.emitBytes(Buffer.from('between')));
    await expect(pending).resolves.toMatchObject({ ok: true, nextByteOffset: 7 });
  });

  it.each(['exit', 'close'] as const)('wakes an unbounded idle read when its PTY is %s', async event => {
    const { provider, manager, terminalId, read } = await openHeldOutputFixture(`held-${event}`, false);
    let settled = false;
    const held = Promise.resolve(read({ terminalId, byteOffset: 0, controlCursor: 0, holdForOutput: true }, ownerIngress()))
      .then(value => { settled = true; return value; });
    await settleTurn();
    expect(settled).toBe(false);
    if (event === 'exit') provider.spawned[0]!.pty.exit(17);
    else await manager.close({ terminalId });
    const result = await held;
    if (event === 'exit') expect(result).toMatchObject({ ok: true, done: true,
      frames: [expect.objectContaining({ t: 'exit', exitCode: 17 })] });
    else expect(result).toMatchObject({ ok: false, code: 'terminal_not_found' });
  });

  it.each([{ kind: 'interactive', holdUntilExit: false }, { kind: 'finite', holdUntilExit: true }])(
    'ends a held $kind output read when Machine access is lost and delivers no later byte', async ({ kind, holdUntilExit }) => {
      const { manager, registration, terminalId, read } = await openHeldOutputFixture(`held-loss-${kind}`, holdUntilExit);
      let settled: unknown;
      const held = Promise.resolve(read({ terminalId, byteOffset: 0, holdForOutput: true },
        { ...ownerIngress(), deadlineAtMs: Date.now() + 60_000 }))
        .then(value => { settled = value; });
      await settleTurn();
      expect(settled).toBeUndefined();
      await expect(registration.cleanupRequesterMachineTerminals(lossInput())).resolves.toEqual({ kind: 'settled' });
      await held;
      expect(settled).toMatchObject({ ok: false, code: 'terminal_forbidden' });
      // The finite task keeps running; only its viewer's open read ended.
      expect(manager.list().some(terminal => terminal.terminalId === terminalId)).toBe(holdUntilExit);
    });

  it('reports removed terminals as not found while revoked or foreign terminal reads remain forbidden', async () => {
    const provider = new FakeInteractivePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider,
      config: readDaemonTerminalPtyConfig({}).sessionManager, env: {}, platform: 'linux' });
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({
      rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { sessionManager: manager, env: {} },
    });
    let current = true;
    const context: RpcHandlerContext = { signal: new AbortController().signal, callerAuthority: 'present_user',
      machineAdmission: { actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'machine',
        installationId: 'installation', role: 'manage', encryptionMode: 'plain' },
      verifyMachineAdmissionCurrent: async () => current };
    const rpc = createMachineTerminalRpcIngress(handlers, async () => current);
    const opened = await manager.ensure({ terminalKey: 'guard-closed', cwd: tmpdir(), custody: { kind: 'machine',
      serverId: 'home', requesterAccountId: 'owner', machineId: 'machine', installationId: 'installation', rootPath: tmpdir() } });
    if (!opened.ok) throw new Error('Fixture terminal did not open');
    const bytes = { terminalId: opened.terminalId, byteOffset: 0 };
    try {
      expect(await rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, bytes, { rpcContext: context })).toMatchObject({ ok: true });
      const foreign = { ...context, machineAdmission: { ...context.machineAdmission!, actorAccountId: 'recipient' } };
      expect(await handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)!(bytes, foreign))
        .toMatchObject({ ok: false, code: 'terminal_forbidden' });
      provider.spawned[0]!.pty.exit(0);
      expect(manager.close({ terminalId: opened.terminalId })).toMatchObject({ ok: true });
      expect(manager.list()).toHaveLength(0);
      expect(await handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)!(bytes, context))
        .toMatchObject({ ok: false, code: 'terminal_not_found' });
      current = false;
      expect(await rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, bytes, { rpcContext: context }))
        .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    } finally { registration.dispose(); }
  });

  it('opens and restarts a Use guest Project shell under the daemon user when member provisioning is off', async () => {
    const h = await finiteHarness({ observeInteractiveStop: true });
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({
      rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { serverId: 'home', env: {}, workingDirectory: h.root, sessionManager: h.sessionManager,
        agentIsolation: { read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [h.root] }) },
        projectFiniteRuntime: async () => h.runtime, accountReadRuntime: async () => h.runtime },
    });
    const context: RpcHandlerContext = { ...h.ingress,
      machineAdmission: { ...h.ingress.machineAdmission!, custodianAccountId: 'custodian', role: 'use' } };
    const input = { terminalKey: 'guest-fallback', workspace: {
      serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } };
    try {
      // OWNER-RULINGS 2026-11-02 Guest execution fallback amends MI-1.
      const opened = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(input, context);
      expect(opened).toMatchObject({ ok: true, reused: false });
      const terminalId = h.sessionManager.list()[0]!.terminalId;
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_INPUT)!({ terminalId, data: 'guest-command\n' }, context))
        .resolves.toMatchObject({ ok: true });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESIZE)!({ terminalId, cols: 101, rows: 37 }, context))
        .resolves.toMatchObject({ ok: true });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)!({ terminalId, byteOffset: 0 }, context))
        .resolves.toMatchObject({ ok: true });
      const foreign = { ...context, machineAdmission: { ...context.machineAdmission!, actorAccountId: 'other' } };
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_INPUT)!({ terminalId, data: 'foreign\n' }, foreign))
        .resolves.toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      const restarted = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESTART)!(input, context);
      expect(restarted).toMatchObject({ ok: true, reused: false });
      expect(h.provider.spawned).toHaveLength(2);
      expect(h.provider.spawned[0]!.pty.exited).toBe(true);
      expect(h.sessionManager.list()).toHaveLength(1);
    } finally { registration.dispose(); await h.dispose(); }
  });

  it.skipIf(process.platform !== 'linux')('opens Use member Project shells and typed CLI terminals with member-native executables', async () => {
    const h = await finiteHarness({ observeInteractiveStop: true });
    const context: RpcHandlerContext = { ...h.ingress,
      machineAdmission: { ...h.ingress.machineAdmission!, custodianAccountId: 'custodian', role: 'use' } };
    const signedContext: RpcHandlerContext = { ...context,
      callerInputAuthorization: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'member-terminal-root', binding: {
        accountId: 'owner', custodianAccountId: 'custodian', authentication: { kind: 'account', tokenEpoch: 1 },
        accountEncryptionMode: 'plain', serverIdentityId: 'stable-home', machineId: 'machine', installationId: 'installation',
        actionId: 'machines.terminal.open', requestId: 'member-foreground', requestEnvelopeDigest: 'a'.repeat(43),
        target: { kind: 'machine', machineId: 'machine' },
      } }) };
    const identity = selectHostRequesterExecutionIdentity({ rpcContext: context, hostHomeServerIdentityId: 'stable-home' });
    if (identity.kind !== 'isolated') throw new Error('Expected admitted Use member');
    const requesterIdentity = { ...identity, homeServerIdentityId: 'stable-home' };
    const member = { ...deriveAgentIsolationMemberIdentity(requesterIdentity), agentUid: 41001, agentGid: 41001 };
    const native = createAgentIsolationMemberPreparationBoundary({ activeServerDir: h.root, requesterIdentity,
      custodianAccountId: 'custodian', encryptionMode: 'plain', uid: member.agentUid });
    for (const step of buildAgentIsolationProvisioningSteps({ requesterIdentity, daemonUsername: 'happier',
      daemonPrimaryGroup: 'happier', binaryPath: native.effects.installedCli })) native.installed.add(step.id);
    await writeAgentIsolationMemberBinding(h.root, member);
    // Native account/home metadata, sudo and forkpty are the OS boundaries.
    // Account/Project custody, member binding, materialization, Exec and PTY
    // acceptance all run their actual owners.
    const fs = await import('node:fs/promises');
    const originalLstat = fs.lstat, originalRealpath = fs.realpath;
    vi.spyOn(fs, 'lstat').mockImplementation(async path => String(path) === member.home
      ? Object.assign(await originalLstat(h.root), { uid: member.agentUid, gid: member.agentGid, mode: 0o40700 }) : originalLstat(path));
    vi.spyOn(fs, 'realpath').mockImplementation(async path => String(path) === member.home || String(path) === member.workspaceRoot
      ? String(path) : originalRealpath(path));
    vi.spyOn(processBoundary, 'execFileWithDeadline').mockImplementation(async (...request) => {
      const result = await runAgentIsolationMemberReadinessBoundary({ request, nativeHome: { path: member.home, uid: member.agentUid } });
      if (!result) throw new Error('Unexpected native command');
      return result;
    });
    const publishedCli = native.effects.installedCli;
    let publishedCliCanExec = true;
    const homeApplicationUrl = 'https://member-home.example.test:8443';
    const daemonOnlyUrl = 'https://daemon-ambient.example.test';
    let admittedHomeApplicationUrl: string | undefined = homeApplicationUrl;
    const frames: AgentLaunchPayload[] = [];
    class MemberPty extends FakeInteractivePty {
      accepted = false;
      override kill(): void { this.exit(0); }
      override write(data: string) {
        if (!this.accepted) {
          this.accepted = true;
          void readAgentLaunchFrame(Readable.from([Buffer.from(data, 'base64')], { objectMode: false })).then(frame => {
            frames.push(frame);
            if (frame.executable.startsWith('/bin/') || publishedCliCanExec && frame.executable === publishedCli) {
              this.emitBytes(AGENT_LAUNCH_TERMINAL_ACCEPTED);
            } else {
              // The guest's daemon-private CLI cannot be executed under the member UID.
              this.emitBytes('agent_launch_failed stage=exec errno=EACCES\r\n');
              this.exit(1);
            }
          }, () => {
            this.emitBytes('agent_launch_frame_invalid\r\n');
            this.exit(1);
          });
          return;
        }
        super.write(data);
      }
    }
    vi.spyOn(h.provider, 'spawn').mockImplementation(params => {
      const pty = new MemberPty(9000 + h.provider.spawned.length);
      h.provider.spawned.push({ params, pty });
      queueMicrotask(() => pty.emitBytes(AGENT_LAUNCH_TERMINAL_READY));
      return pty;
    });
    const prepareMember: NonNullable<HostAgentIsolationLaunchContext['prepareMember']> = async input => {
      const prepared = await native.members.prepare(input);
      if (prepared.kind !== 'ready') throw new Error('Member preparation refused'); return prepared;
    };
    const nativeMachine = {
      managedHappierBinaryPath: native.effects.installedCli,
      read: () => ({ enabled: true, memberProvisioning: 'linuxUsersV1' as const, workspaceRoots: [h.root],
        status: { kind: 'effective' as const, platform: 'linux' as const, agentUser: 'happier-agent' } }),
      readMember: prepareMember, prepareMember,
    };
    const machine: HostAgentIsolationLaunchContext = nativeMachine;
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({
      rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { env: {}, workingDirectory: h.root, sessionManager: h.sessionManager, agentIsolation: machine,
        projectFiniteRuntime: async () => h.runtime, accountReadRuntime: async () => h.runtime,
        nativeOperationRuntime: { prepareNativeOperation: input => {
          const retainedInput = { ...input, resolveRequesterIdentity: async () => input.requesterIdentity };
          return prepareRequesterNativeOperation(retainedInput, {
            machine, homeServerIdentityId: 'stable-home', homeApplicationUrl: admittedHomeApplicationUrl,
            machineId: 'machine', installationId: 'installation',
            reloadController: createPluginReloadController(),
          });
        }, prepareConnectedAccountProcessEnvironment: async () => {
          throw new Error('This terminal belongs to no Session, so it has no Account environment');
        } } },
    });
    try {
      const input = { terminalKey: 'member-project', workspace: {
        serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } };
      const opened = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(input, context);
      expect(opened, JSON.stringify(opened)).toMatchObject({ ok: true, reused: false });
      const terminalId = h.sessionManager.list()[0]!.terminalId;
      expect(h.provider.spawned[0]!.params).toMatchObject({ file: 'sudo',
        args: ['-n', '-u', member.username, '--', publishedCli, 'agent-launch'] });
      expect(h.sessionManager.getNativeExecutionIdentity?.(terminalId)).toEqual(member);
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_INPUT)!({ terminalId, data: 'member-command\n' }, context))
        .resolves.toMatchObject({ ok: true });
      expect(h.provider.spawned[0]!.pty.writes).toEqual(['member-command\n']);
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESTART)!(input, context)).resolves.toMatchObject({ ok: true, reused: false });
      expect(h.provider.spawned).toHaveLength(2);
      expect(h.provider.spawned[1]!.params.args).toEqual(['-n', '-u', member.username, '--', publishedCli, 'agent-launch']);
      expect(h.sessionManager.list()).toHaveLength(1);
      expect(h.sessionManager.getNativeExecutionIdentity?.(h.sessionManager.list()[0]!.terminalId)).toEqual(member);
      expect(native.mutations).toEqual([]);

      const machineShell = { terminalKey: 'member-machine-shell', launch: { kind: 'shell_command', command: 'printf control' } };
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(machineShell, context))
        .resolves.toMatchObject({ ok: true, reused: false });
      const entrypoint = join(h.root, 'private-cli.mjs');
      await writeFile(entrypoint, '');
      const launcherEnvironment = createEnvKeyScope(['HAPPIER_CLI_SUBPROCESS_ENTRYPOINT', 'HAPPIER_CLI_SUBPROCESS_RUNTIME',
        'HAPPIER_CLI_SUBPROCESS_RUNTIME_BACKED', 'HAPPIER_CLI_SUBPROCESS_PREFER_TSX',
        'HAPPIER_SERVER_URL', 'HAPPIER_LOCAL_SERVER_URL', 'HAPPIER_WEBAPP_URL', 'HAPPIER_DAEMON_TOKEN',
        'HAPPIER_SESSION_CREDENTIAL_FILE']);
      launcherEnvironment.patch({ HAPPIER_CLI_SUBPROCESS_ENTRYPOINT: entrypoint, HAPPIER_CLI_SUBPROCESS_RUNTIME: 'node',
        HAPPIER_CLI_SUBPROCESS_RUNTIME_BACKED: undefined, HAPPIER_CLI_SUBPROCESS_PREFER_TSX: 'false',
        HAPPIER_SERVER_URL: daemonOnlyUrl, HAPPIER_LOCAL_SERVER_URL: daemonOnlyUrl, HAPPIER_WEBAPP_URL: daemonOnlyUrl,
        HAPPIER_DAEMON_TOKEN: 'daemon-private-token', HAPPIER_SESSION_CREDENTIAL_FILE: '/daemon/private/access.key' });
      try {
        const cli = { terminalKey: 'member-foreground', launch: { kind: 'happier_cli', args: ['codex'] }, cols: 100, rows: 30 };
        publishedCliCanExec = false;
        const refused = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(cli, signedContext);
        expect(refused).toMatchObject({ ok: false, errorCode: 'agent_launch_failed', details: { phase: 'exec', errno: 'EACCES' } });
        publishedCliCanExec = true;
        const openedCli = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(cli, signedContext);
        expect(DaemonTerminalEnsureResponseSchema.parse(openedCli)).toMatchObject({ ok: true, reused: false });
        await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESTART)!(cli, signedContext))
          .resolves.toMatchObject({ ok: true, reused: false });
        const homeId = signedContext.callerInputAuthorization!.binding.serverIdentityId;
        for (const frame of frames.slice(-2)) {
          expect(frame.args).toEqual(['--server-url', homeApplicationUrl, 'codex']);
          expect(JSON.parse(frame.environment.HAPPIER_TERMINAL_SESSION_EXECUTION_TARGET!))
            .toEqual({ serverId: homeId, machineId: 'machine' });
          expect(frame.environment).not.toHaveProperty('HAPPIER_SERVER_URL');
          expect(frame.environment).not.toHaveProperty('HAPPIER_LOCAL_SERVER_URL');
          expect(frame.environment).not.toHaveProperty('HAPPIER_WEBAPP_URL');
          expect(frame.environment).not.toHaveProperty('HAPPIER_DAEMON_TOKEN');
          expect(frame.environment).not.toHaveProperty('HAPPIER_SESSION_CREDENTIAL_FILE');
          expect(frame.selectedMaterials).toEqual([]);
        }

        const frame = frames.at(-2)!;
        const isCurrentScope = createCliMachineActionServerScopeCurrent({ serverId: 'custodian-profile', serverIdentityId: homeId });
        const outcomes: Array<{ serverId?: string; machineId?: string; errorCode?: string }> = [];
        const control = createServer(async (request, response) => {
          const reply = (body: unknown) => {
            response.writeHead(200, { 'content-type': 'application/json' });
            response.end(JSON.stringify(body));
          };
          if (request.url === '/ping') return reply({ status: 'ok' });
          if (request.url !== '/actions/root/execute') return reply({ ok: false, errorCode: 'unexpected_route' });
          let body = '';
          for await (const chunk of request) body += String(chunk);
          const root = SignedRootActionExecuteRequestSchema.safeParse(JSON.parse(body));
          const spawn = root.success && root.data.actionId === 'session.spawn_new'
            ? SessionSpawnNewInputV2Schema.safeParse(root.data.input) : null;
          const target = spawn?.success ? spawn.data.executionTarget : undefined;
          if (!target) return reply({ ok: false, errorCode: 'invalid_spawn_input' });
          if (!await isCurrentScope(target)) {
            outcomes.push({ ...target, errorCode: 'server_scope_mismatch' });
            return reply({ ok: false, errorCode: 'server_scope_mismatch', error: 'server_scope_mismatch' });
          }
          outcomes.push(target);
          return reply({ ok: true, result: { kind: 'approval_request_created',
            artifactId: 'fixture-approval', actionId: 'session.spawn_new' } });
        });
        await new Promise<void>(resolve => control.listen(0, '127.0.0.1', resolve));
        const address = control.address();
        if (!address || typeof address === 'string') throw new Error('Member control fixture did not bind');
        const childScope = createEnvKeyScope(['HAPPIER_HOME_DIR', 'HAPPIER_ACTIVE_SERVER_ID', 'HAPPIER_SERVER_URL',
          'HAPPIER_LOCAL_SERVER_URL', 'HAPPIER_PUBLIC_SERVER_URL', 'HAPPIER_WEBAPP_URL', 'HAPPIER_SESSION_AUTOSTART_DAEMON']);
        const reportError = vi.spyOn(console, 'error').mockImplementation(() => {});
        const reportApproval = vi.spyOn(console, 'log').mockImplementation(() => {});
        try {
          childScope.patch({ HAPPIER_HOME_DIR: join(h.root, 'member-cli'), HAPPIER_SESSION_AUTOSTART_DAEMON: '0' });
          const { rest } = await applyEphemeralServerSelectionFromPrefixArgs([...frame.args]);
          expect(configuration.activeServerId).toBe(deriveServerIdFromUrl(homeApplicationUrl));
          writeDaemonState({ pid: process.pid, httpPort: address.port, controlToken: 'fixture-local-control',
            startedAt: Date.now(), startedWithCliVersion: configuration.currentCliVersion });
          await runAddedHostedSession({ environment: { ...frame.environment, HAPPIER_SESSION_AUTOSTART_DAEMON: '0' },
            workingDirectory: frame.cwd, end() {} }, () => runBackendSessionCliCommand({
            context: { args: rest, rawArgv: [], terminalRuntime: null,
              sessionStart: { credentials: { token: 'fixture-member-account', encryption: null }, machineId: 'member-local-daemon' } },
            backendIdForSessionRuntime: 'codex', runtimeAuthorityAgentId: 'codex', resolveSessionRuntimePreferences: null,
          }));
          expect(outcomes, JSON.stringify(reportError.mock.calls)).toEqual([{ serverId: homeId, machineId: 'machine' }]);
        } finally {
          reportApproval.mockRestore();
          reportError.mockRestore();
          childScope.restore();
          reloadConfiguration();
          await new Promise<void>((resolve, reject) => control.close(error => error ? reject(error) : resolve()));
        }

        const spawned = h.provider.spawned.length;
        for (const args of [[`--server-url=${daemonOnlyUrl}`, 'codex'], ['auth', 'login', '--', '--server-url', daemonOnlyUrl]]) {
          const foreignHome = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({
            ...cli, terminalKey: 'member-home-override', launch: { kind: 'happier_cli', args },
          }, signedContext);
          expect(DaemonTerminalEnsureResponseSchema.parse(foreignHome)).toMatchObject({
            ok: false, errorCode: 'terminal_invalid_request',
          });
        }

        admittedHomeApplicationUrl = undefined;
        const noHome = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ ...cli, terminalKey: 'member-no-home' }, signedContext);
        expect(DaemonTerminalEnsureResponseSchema.parse(noHome)).toMatchObject({
          ok: false, errorCode: 'requester_home_unavailable',
          error: expect.stringMatching(/Home.*address/i),
        });
        expect(h.provider.spawned).toHaveLength(spawned);
      } finally { launcherEnvironment.restore(); reloadConfiguration(); }
    } finally { registration.dispose(); await h.dispose(); }
  });

  it('refuses member shells before Project preparation, warm reuse, or own-Session adoption when native PTY identity custody is unavailable', async () => {
    const h = await finiteHarness();
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({
      rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { serverId: 'home', env: {}, workingDirectory: h.root, sessionManager: h.sessionManager,
        agentIsolation: { read: () => ({ enabled: true, memberProvisioning: 'linuxUsersV1',
          status: { kind: 'effective', platform: 'linux', agentUser: 'happier-agent' }, workspaceRoots: [h.root] }) },
        projectFiniteRuntime: async () => h.runtime, accountReadRuntime: async () => h.runtime },
    });
    // Retained daemon-user processes are an OS-boundary fixture. A matching
    // requester/root tuple cannot attest the identity of the existing payload.
    const custody = { serverId: 'home', requesterAccountId: 'owner', machineId: 'machine', installationId: 'installation',
      workspaceRefId: 'accepted', projectKey: 'project', rootPath: h.root };
    const retained = await h.sessionManager.ensure({ terminalKey: 'retained-member', cwd: h.root, custody });
    expect(retained.ok).toBe(true);
    const spawned = h.provider.spawned.length;
    try {
      for (const role of ['use'] as const) {
        const context: RpcHandlerContext = { ...h.ingress,
          machineAdmission: { ...h.ingress.machineAdmission!, custodianAccountId: 'custodian', role } };
        for (const method of [RPC_METHODS.DAEMON_TERMINAL_ENSURE, RPC_METHODS.DAEMON_TERMINAL_RESTART]) {
          for (const target of [
            { terminalKey: 'new-member', workspace: { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } },
            { terminalKey: 'retained-member', workspace: { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } },
            { terminalKey: 'own-session', sessionId: 'member-session', cwd: h.root },
            { terminalKey: 'attach', launch: { kind: 'session_attach', sessionId: 'member-session' } },
          ]) {
            await expect(handlers.get(method)!(target, context)).resolves.toMatchObject({
              ok: false, errorCode: 'terminal_unavailable', error: 'agent_isolation_unavailable',
            });
          }
        }
        if (retained.ok) {
          await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)!({
            terminalId: retained.terminalId, byteOffset: 0,
          }, context)).resolves.toMatchObject({ ok: false, code: 'terminal_forbidden' });
          for (const [method, request] of [
            [RPC_METHODS.DAEMON_TERMINAL_INPUT, { terminalId: retained.terminalId, data: 'member-effect\n' }],
            [RPC_METHODS.DAEMON_TERMINAL_RESIZE, { terminalId: retained.terminalId, cols: 100, rows: 30 }],
          ] as const) {
            await expect(handlers.get(method)!(request, context)).resolves.toMatchObject({
              ok: false, errorCode: 'terminal_forbidden',
            });
          }
        }
      }
      expect(h.provider.spawned).toHaveLength(spawned);
      expect(h.sessionManager.list()).toHaveLength(1);
      if (retained.ok) expect(h.sessionManager.list()[0]?.terminalId).toBe(retained.terminalId);
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'unknown-owner', cwd: h.root },
        { ...h.ingress, machineAdmission: undefined })).resolves.toMatchObject({
        ok: false, errorCode: 'terminal_unavailable', error: 'agent_isolation_unavailable',
      });
    } finally { registration.dispose(); await h.dispose(); }
  });

  it('retains a typed requester identity cause at the terminal boundary', async () => {
    const h = await finiteHarness();
    const handlers = new Map<string, RpcHandler>();
    const cause = new PluginError({ code: 'member_binding_corrupt', message: 'member binding is corrupt',
      failureCause: { phase: 'agent_isolation.member.read', errorClass: 'Error', errorCode: 'member_binding_corrupt', httpStatus: null } });
    const registration = registerMachineTerminalRpcHandlers({
      rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { serverId: 'home', env: {}, workingDirectory: h.root, sessionManager: h.sessionManager,
        resolveHostHomeServerIdentityId: async () => { throw cause; },
        projectFiniteRuntime: async () => h.runtime, accountReadRuntime: async () => h.runtime },
    });
    try {
      const context: RpcHandlerContext = { ...h.ingress,
        machineAdmission: { ...h.ingress.machineAdmission!, custodianAccountId: 'custodian', role: 'use' } };
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'cause', cwd: h.root }, context))
        .resolves.toMatchObject({ ok: false, errorCode: 'terminal_unavailable', error: 'agent_isolation_unavailable',
          failureCause: { phase: 'agent_isolation.member.read', errorCode: 'member_binding_corrupt' } });
    } finally { registration.dispose(); await h.dispose(); }
  });

  it('refuses unsigned Session origin while admitting the owner Account automation to its retained terminal', async () => {
    await withTempDir('terminal-person-agent-boundary-', async root => {
      const provider = new FakeInteractivePtyProvider();
      // forkpty is the OS boundary; RPC admission, retained custody and terminal
      // control all use their production owners.
      const sessions = createTerminalPtySessionManager({ ptyProvider: provider, env: {}, platform: 'linux',
        config: readDaemonTerminalPtyConfig({}).sessionManager });
      const machineAdmission = { actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'machine',
        installationId: 'installation', role: 'manage' as const, encryptionMode: 'plain' as const };
      const rpc = new RpcHandlerManager({ scopePrefix: 'machine', encryptionMode: 'plain',
        authorizeRequest: request => authorizeMachineRpcRequest(request, {
          machineId: 'machine', resolveCustodianAccountId: async () => 'owner', resolveInstallationId: () => 'installation',
          resolveHomeServerIdentityId: async () => 'stable-home',
          // Home's current-grant check is the external authority boundary.
          verifyMachineAdmission: async () => true,
        }) });
      const registration = registerUnadmittedMachineTerminalRpcHandlers({
        rpcHandlerManager: rpc,
        deps: { serverId: 'home', resolveHostHomeServerIdentityId: async () => 'stable-home', env: {}, workingDirectory: root, sessionManager: sessions },
      });
      const origin = {
        v: 1, caller: { kind: 'session', sessionId: 'agent-session', starterDepth: 0, turnDepth: 0 },
        sourceTurnId: 'turn', callerPermissionMode: null, requestId: 'agent-terminal-request',
      } satisfies NonNullable<RpcHandlerContext['sessionActionOrigin']>;
      const invoke = (method: string, params: unknown, agent = false, includeOrigin = true) => rpc.handleRequest({
        method: `machine:${method}`, params, machineAdmission,
        callerAuthority: agent ? 'account_automation' : 'present_user',
        ...(agent && includeOrigin ? { sessionActionOrigin: origin } : {}),
      });
      try {
        const opened: unknown = await invoke(RPC_METHODS.DAEMON_TERMINAL_ENSURE, { terminalKey: 'person', cwd: root });
        expect(opened).toMatchObject({ ok: true, reused: false, terminalId: expect.any(String) });
        if (!opened || typeof opened !== 'object' || !('terminalId' in opened) || typeof opened.terminalId !== 'string') {
          throw new Error('Person terminal fixture did not open');
        }
        await expect(invoke(RPC_METHODS.DAEMON_TERMINAL_ENSURE, { terminalKey: 'person', cwd: root }))
          .resolves.toMatchObject({ ok: true, reused: true, terminalId: opened.terminalId });
        await expect(rpc.handleRequest({ method: `machine:${RPC_METHODS.DAEMON_TERMINAL_ENSURE}`,
          params: { terminalKey: 'unbound', cwd: root }, callerAuthority: 'present_user' }))
          .resolves.not.toMatchObject({ ok: true });
        await expect(rpc.handleRequest({ method: `machine:${RPC_METHODS.DAEMON_TERMINAL_ENSURE}`,
          params: { terminalKey: 'foreign-installation', cwd: root }, callerAuthority: 'present_user',
          machineAdmission: { ...machineAdmission, installationId: 'foreign-installation' } }))
          .resolves.not.toMatchObject({ ok: true });
        for (const [method, params] of [
          [RPC_METHODS.DAEMON_TERMINAL_LIST, {}],
          [RPC_METHODS.DAEMON_TERMINAL_ENSURE, { terminalKey: 'agent-host-shell', cwd: root }],
          [RPC_METHODS.DAEMON_TERMINAL_ENSURE, { terminalKey: 'forged', cwd: root, executionKind: 'person_break_glass' }],
          [RPC_METHODS.DAEMON_TERMINAL_RESTART, { terminalKey: 'person', cwd: root }],
          [RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, { terminalId: opened.terminalId, byteOffset: 0 }],
          [RPC_METHODS.DAEMON_TERMINAL_STREAM_ACK, { terminalId: opened.terminalId, ackedByteOffset: 0 }],
          [RPC_METHODS.DAEMON_TERMINAL_STREAM_INPUT, { terminalId: opened.terminalId, event: { t: 'text', text: 'host-effect' } }],
          [RPC_METHODS.DAEMON_TERMINAL_INPUT, { terminalId: opened.terminalId, data: 'host-effect\n' }],
          [RPC_METHODS.DAEMON_TERMINAL_RESIZE, { terminalId: opened.terminalId, cols: 100, rows: 30 }],
          [RPC_METHODS.DAEMON_TERMINAL_CLOSE, { terminalId: opened.terminalId }],
        ] as const) {
          await expect(invoke(method, params, true)).resolves.toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
        }
        await expect(invoke(RPC_METHODS.DAEMON_TERMINAL_INPUT,
          { terminalId: opened.terminalId, data: 'owner-automation-command\n' }, true, false)).resolves.toMatchObject({ ok: true });
        await expect(invoke(RPC_METHODS.DAEMON_TERMINAL_INPUT, { terminalId: opened.terminalId, data: 'person-command\n' }))
          .resolves.toMatchObject({ ok: true });
        expect(provider.spawned).toHaveLength(1);
        expect(provider.spawned[0].pty.writes.join('')).toContain('person-command');
        expect(provider.spawned[0].pty.writes.join('')).toContain('owner-automation-command');
        expect(provider.spawned[0].pty.writes.join('')).not.toContain('host-effect');
      } finally {
        for (const { pty } of provider.spawned) pty.exit(0);
        registration.dispose();
      }
    });
  });

  it.skipIf(process.platform !== 'linux')('retains requester native custody for Agent controls while refusing foreign and unisolated PTYs', async () => {
    await withTempDir('terminal-native-member-controls-', async root => {
      // forkpty and its native identity/handshake are the OS boundary. The
      // canonical material projection, Exec finalizer, PTY and RPC owners run.
      class NativePty extends FakeInteractivePty {
        frameAccepted = false;
        readonly dimensions: Array<{ cols: number; rows: number }> = [];
        override write(data: string) {
          if (!this.frameAccepted) {
            this.frameAccepted = true;
            queueMicrotask(() => this.emitBytes(AGENT_LAUNCH_TERMINAL_ACCEPTED));
            return;
          }
          super.write(data);
        }
        override resize(cols: number, rows: number) { this.dimensions.push({ cols, rows }); }
        override kill() { this.exit(0); }
      }
      const spawned: NativePty[] = [];
      const spawnParams: PtySpawnParams[] = [];
      const sessions = createTerminalPtySessionManager({ ptyProvider: { spawn(params) {
        spawnParams.push(params);
        const pty = new NativePty(4500 + spawned.length);
        spawned.push(pty);
        queueMicrotask(() => pty.emitBytes(AGENT_LAUNCH_TERMINAL_READY));
        return pty;
      } }, env: { SHELL: '/bin/sh' }, platform: 'linux', config: readDaemonTerminalPtyConfig({}).sessionManager,
        probeProcessGroup: group => spawned.find(pty => pty.pid === group)?.exited ? 'absent' : 'alive',
        stopProcessTree: async ({ pid }) => { spawned.find(pty => pty.pid === pid)?.exit(0); } });
      const signal = new AbortController().signal;
      const requesterIdentity = selectHostRequesterExecutionIdentity({ rpcContext: { signal, callerAuthority: 'present_user',
        machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'owner', machineId: 'machine',
          installationId: 'installation', role: 'use', encryptionMode: 'plain' }, verifyMachineAdmissionCurrent: async () => true },
        hostHomeServerIdentityId: 'stable-home', hostCustodianAccountId: 'owner' });
      if (requesterIdentity.kind !== 'isolated') throw new Error('Admitted member provenance is unavailable');
      const memberRequester = { ...requesterIdentity, homeServerIdentityId: 'stable-home' };
      const member = { ...deriveAgentIsolationMemberIdentity(memberRequester), agentUid: 41001, agentGid: 41001 };
      nativeTerminalFilesystem.workspace = { path: member.workspaceRoot, backing: root };
      const runAs = vi.spyOn(processBoundary, 'execFileWithDeadline').mockImplementation(async (...request) => {
        const result = await runAgentIsolationMemberReadinessBoundary({
          request, nativeHome: { path: member.home, uid: member.agentUid },
        });
        if (!result) throw new Error('Unexpected native terminal probe');
        return result;
      });
      onTestFinished(() => {
        runAs.mockRestore();
        nativeTerminalFilesystem.workspace = undefined;
        sessions.dispose();
      });
      const material = { materializationKey: 'retained-terminal', environment: {}, selectedMaterials: [] };
      const agentIsolation = createAgentIsolationOperationContext({ requesterIdentity: memberRequester, memberIdentity: member, signal,
        managedHappierBinaryPath: '/opt/happier/cli/current/happier', readMaterial: () => material,
        machine: { read: () => ({ enabled: true, status: { kind: 'effective', platform: 'linux', agentUser: 'happier-agent' },
          workspaceRoots: [root] }) } });
      const launch = await authorizeResolvedProjectExecLaunchForHost({ launch: { command: '/bin/sh', args: [], cwd: root, env: {} },
        requesterIdentity, agentIsolation, agentLaunchKind: 'terminal', signal, assertCurrent() { signal.throwIfAborted(); } });
      const custody = { kind: 'machine' as const, serverId: 'home', requesterAccountId: 'member-a', machineId: 'machine',
        installationId: 'installation', rootPath: root };
      const native = await sessions.ensure({ terminalKey: 'native', cwd: root, custody,
        nativeExecutionIdentity: member, authorizedNativeLaunch: launch });
      const shared = await sessions.ensure({ terminalKey: 'legacy-shared', cwd: root, custody });
      if (!native.ok || !shared.ok) throw new Error('Retained PTY fixture did not open');
      expect(spawnParams[0]).toMatchObject({ file: 'sudo', args: ['-n', '-u', member.username, '--',
        '/opt/happier/cli/current/happier', 'agent-launch'] });
      // The non-native retained process represents the former daemon-user shell,
      // not a second preparation or an invented matching native witness.
      spawned[1]!.frameAccepted = true;
      const rpc = new RpcHandlerManager({ scopePrefix: 'machine', encryptionMode: 'plain',
        authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: 'machine',
          resolveCustodianAccountId: async () => 'owner', resolveInstallationId: () => 'installation',
          resolveHomeServerIdentityId: async () => 'stable-home', verifyMachineAdmission: async () => true }) });
      const registration = registerUnadmittedMachineTerminalRpcHandlers({ rpcHandlerManager: rpc,
        deps: { serverId: 'home', resolveHostHomeServerIdentityId: async () => 'stable-home', env: {}, sessionManager: sessions,
          agentIsolation: { read: () => ({ enabled: true, memberProvisioning: 'linuxUsersV1',
            status: { kind: 'effective', platform: 'linux', agentUser: 'happier-agent' }, workspaceRoots: [root] }) } } });
      type CallerSource = Partial<Pick<RpcHandlerContext, 'callerAuthority' | 'sessionActionOrigin' | 'localActionContext' | 'callerInputAuthorization'>>;
      const invoke = (method: string, params: unknown, accountId = 'member-a', source: CallerSource = {}) => {
        const { localActionContext, ...networkSource } = source;
        const machineAdmission = { actorAccountId: accountId, custodianAccountId: 'owner',
          machineId: 'machine', installationId: 'installation', role: 'manage' as const, encryptionMode: 'plain' as const };
        // Host-private Action provenance never travels in a network packet.
        // Use the real in-process owner so it survives installed admission.
        return localActionContext
          ? rpc.invokeLocal(method, params, { localActionContext, rpcContext: { callerAuthority: 'present_user', ...networkSource,
            machineAdmission, verifyMachineAdmissionCurrent: async () => true } })
          : rpc.handleRequest({ method: `machine:${method}`, params, callerAuthority: 'present_user', ...networkSource, machineAdmission });
      };
      try {
        await expect(invoke(RPC_METHODS.DAEMON_TERMINAL_INPUT, { terminalId: native.terminalId, data: 'member-command\n' }))
          .resolves.toMatchObject({ ok: true });
        const output = TerminalStreamReadResponseSchema.parse(await invoke(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES,
          { terminalId: native.terminalId, byteOffset: 0, maxBytes: 4096, maxFrames: 8 }));
        if (!output.ok) throw new Error('Matching member output was refused');
        expect(Buffer.concat(output.frames.filter((frame): frame is TerminalStreamBytesFrame => frame.t === 'bytes')
          .map(frame => Buffer.from(decodeTerminalStreamBytesFrame(frame)))).toString('utf8')).toContain('ran:member-command');
        await expect(invoke(RPC_METHODS.DAEMON_TERMINAL_RESIZE, { terminalId: native.terminalId, cols: 101, rows: 37 }))
          .resolves.toMatchObject({ ok: true });
        expect(spawned[0]!.dimensions.at(-1)).toEqual({ cols: 101, rows: 37 });
        for (const [terminalId, accountId] of [[native.terminalId, 'member-b'], [native.terminalId, 'owner']] as const) {
          for (const [method, params] of [
            [RPC_METHODS.DAEMON_TERMINAL_INPUT, { terminalId, data: 'foreign-command\n' }],
            [RPC_METHODS.DAEMON_TERMINAL_RESIZE, { terminalId, cols: 111, rows: 41 }],
            [RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, { terminalId, byteOffset: 0 }],
          ] as const) expect(await invoke(method, params, accountId)).toMatchObject({ ok: false });
        }
        await expect(invoke(RPC_METHODS.DAEMON_TERMINAL_INPUT, { terminalId: shared.terminalId, data: 'manage-own-host\n' }))
          .resolves.toMatchObject({ ok: true });
        const caller = { kind: 'session' as const, sessionId: 'member-agent', starterDepth: 0, turnDepth: 0 };
        const workflow = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'workflow-member-root', binding: {
          accountId: 'member-a', custodianAccountId: 'owner', serverIdentityId: 'stable-home', machineId: 'machine',
          installationId: 'installation', authentication: { kind: 'account', tokenEpoch: 1 }, actionId: 'projects.compute.exec',
          requestId: 'workflow-member', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine' },
          workflowActionOrigin: { runId: 'member-workflow', requestId: 'workflow-member', sessionAuthority: {
            authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'session', sessionId: caller.sessionId } },
            runDepth: 0, directory: root, workspaceWrites: 'allow' } },
        } });
        const sources: ReadonlyArray<Readonly<{ name: string; source: CallerSource }>> = [
          { name: 'automation', source: { callerAuthority: 'account_automation' } },
          { name: 'local-session-agent', source: { localActionContext: { actionCaller: caller } } },
          { name: 'session-origin', source: { sessionActionOrigin: { v: 1, caller, sourceTurnId: 'agent-turn', callerPermissionMode: null, requestId: 'agent-request' } } },
          { name: 'workflow-root', source: { callerInputAuthorization: workflow } },
        ];
        for (const { name, source } of sources) {
          const selected = selectHostRequesterExecutionIdentity({ rpcContext: { signal, callerAuthority: 'present_user', ...source,
            machineAdmission: { actorAccountId: 'member-a', custodianAccountId: 'owner', machineId: 'machine',
              installationId: 'installation', role: 'manage', encryptionMode: 'plain' }, verifyMachineAdmissionCurrent: async () => true },
            hostHomeServerIdentityId: 'stable-home', hostCustodianAccountId: 'owner' });
          expect(selected).not.toHaveProperty('presentPerson');
          for (const [method, params] of [
            [RPC_METHODS.DAEMON_TERMINAL_INPUT, { terminalId: native.terminalId, data: 'agent-command\n' }],
            [RPC_METHODS.DAEMON_TERMINAL_RESIZE, { terminalId: native.terminalId, cols: 111, rows: 41 }],
            [RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, { terminalId: native.terminalId, byteOffset: 0 }],
          ] as const) {
            const response = await invoke(method, params, 'member-a', source).catch(error => {
              // Local handler refusals throw before a transport can encode them.
              const errorCode = readRpcErrorCode(error);
              if (errorCode !== RPC_ERROR_CODES.FORBIDDEN) throw error;
              return { ok: false, errorCode };
            });
            const errorCode = response && typeof response === 'object'
              ? 'errorCode' in response ? response.errorCode : 'code' in response ? response.code : undefined
              : undefined;
            if (name === 'automation' || name === 'local-session-agent') {
              expect(response, `${name}:${method}`).toMatchObject({ ok: true });
            } else {
              expect(response, `${name}:${method}`).not.toMatchObject({ ok: true });
              expect(['agent_isolation_unavailable', RPC_ERROR_CODES.FORBIDDEN, 'terminal_forbidden'], `${name}:${method}`).toContain(errorCode);
            }
          }
          const sharedResponse = await invoke(RPC_METHODS.DAEMON_TERMINAL_INPUT,
            { terminalId: shared.terminalId, data: 'agent-host-command\n' }, 'member-a', source).catch(error => ({
              ok: false, errorCode: readRpcErrorCode(error),
            }));
          expect(sharedResponse, `${name}:unisolated`).not.toMatchObject({ ok: true });
        }
        expect(spawned[0]!.writes).toEqual(['member-command\n', 'agent-command\n', 'agent-command\n']);
        expect(spawned[1]!.writes).toEqual(['manage-own-host\n']);
        expect(sessions.getNativeExecutionIdentity?.(native.terminalId)).toEqual(member);
        expect(sessions.getNativeExecutionIdentity?.(shared.terminalId)).toBeNull();
      } finally {
        for (const pty of spawned) pty.exit(0);
        registration.dispose();
        sessions.dispose();
        await launch.release();
      }
    });
  });

  it('keeps qualified Project census latency independent of retained PTY count through real requester ports', async () => {
    const h = await finiteHarness();
    const key = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
    const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'terminal-list-root', binding: {
      accountId: 'owner', custodianAccountId: 'owner', authentication: { kind: 'account', tokenEpoch: 1 },
      accountEncryptionMode: 'plain', serverIdentityId: 'stable-home', machineId: 'machine', installationId: 'installation',
      actionId: 'machines.terminal.list', requestId: 'census', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine' },
    } });
    const originalPost = h.post.getMockImplementation()!;
    let measure = false;
    let retireOnRows = false;
    const current = { machineAdmission: true, externalActionGrant: true, accountCredentials: true, installation: true };
    let admissions = 0;
    const boundaryReads: string[] = [];
    // HTTP is the only substituted authority/read boundary. The actual Account
    // and signed HTTP projections, runtime factory, RPC and PTY owners stay real.
    const latency = async (url: unknown) => {
      if (!measure) return;
      boundaryReads.push(new URL(String(url)).pathname);
      await new Promise<void>(resolve => setTimeout(resolve, 5));
    };
    h.get.mockImplementation(async url => {
      await latency(url);
      return { status: 200, data: { mode: 'plain', version: 1, updatedAt: 1,
        signingKeyFingerprint: null, contentKeyFingerprint: null } };
    });
    h.post.mockImplementation(async (...args) => {
      await latency(args[0]);
      if (String(args[0]).endsWith('/execution-authorization/verify')) return { status: current.externalActionGrant ? 200 : 403, data: current.externalActionGrant ? { ok: true } : {} };
      const result = await originalPost(...args);
      if (measure && retireOnRows) current.machineAdmission = false;
      return result;
    });
    const http = await projectExternalActionRequesterHttpAuthorization({ authorization: root, serverId: 'home',
      serverIdentityId: 'stable-home', serverHttpBaseUrl: h.runtime.serverHttpBaseUrl, target: root.binding.target,
      installationId: 'installation', privateKey: key.secretKey });
    if (!http) throw new Error('Missing HTTP custody');
    const authorization = await projectRequesterAccountActionAuthorization({ authorization: http, serverIdentityId: 'stable-home',
      bootstrap: { credentials: { token: 'requester', encryption: null }, serverHttpBaseUrl: h.runtime.serverHttpBaseUrl,
        attribution: { serverId: 'home', accountId: 'owner', machineId: 'machine', installationId: 'installation' },
        isCurrent: async () => current.accountCredentials } });
    if (!authorization) throw new Error('Missing Account custody');
    const rpc = new RpcHandlerManager({ scopePrefix: 'machine', localMachineId: 'machine', encryptionMode: 'plain',
      authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: 'machine',
        resolveCustodianAccountId: async () => 'owner', resolveInstallationId: () => 'installation',
        resolveHomeServerIdentityId: async () => 'stable-home', verifyMachineAdmission: async () => { admissions++; return current.machineAdmission; } }) });
    const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: rpc, deps: {
      serverId: 'home', env: {}, workingDirectory: h.root, sessionManager: h.sessionManager,
      accountReadRuntime: ingress => resolveAdmittedRequesterAccountReadRuntime({ ingress, serverId: 'home', machineId: 'machine',
        installationId: 'installation', isInstalledCurrent: () => current.installation }),
    } });
    const rpcContext = { callerAuthority: 'present_user' as const, machineAdmission: h.ingress.machineAdmission,
      callerInputAuthorization: authorization, verifyMachineAdmissionCurrent: async () => current.machineAdmission };
    const workspace = { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root };
    const sample = async () => {
      boundaryReads.length = 0;
      measure = true;
      const admittedBefore = admissions;
      const started = performance.now();
      const result = await rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_LIST, { workspace }, { rpcContext });
      return { result, durationMs: performance.now() - started, reads: [...boundaryReads], admissions: admissions - admittedBefore };
    };
    try {
      const empty = await sample();
      expect(DaemonTerminalListResponseV1Schema.parse(empty.result)).toEqual({ ok: true, terminals: [] });
      expect(empty.admissions).toBe(1);
      measure = false;
      const custody = { serverId: 'home', requesterAccountId: 'owner', machineId: 'machine', installationId: 'installation',
        workspaceRefId: 'accepted', projectKey: 'project', rootPath: h.root };
      const retained = await Promise.all(['first', 'second', 'third'].map(terminalKey => h.sessionManager.ensure({ terminalKey, cwd: h.root, custody })));
      for (const terminal of retained) expect(terminal.ok).toBe(true);
      await h.sessionManager.ensure({ terminalKey: 'foreign', cwd: h.root, custody: { ...custody, requesterAccountId: 'foreign' } });
      await h.sessionManager.ensure({ terminalKey: 'other-project', cwd: h.root, custody: { ...custody, workspaceRefId: 'other', projectKey: 'other' } });
      await h.sessionManager.ensure({ terminalKey: 'session-attribution', cwd: h.root, sessionId: 'other-session', custody });
      const populated = await sample();
      expect(populated.admissions).toBe(1);
      const parsed = DaemonTerminalListResponseV1Schema.parse(populated.result);
      expect(parsed).toMatchObject({ ok: true, terminals: retained.map(terminal => ({ terminalId: terminal.ok ? terminal.terminalId : '' })) });
      console.info('terminal census boundary latency', JSON.stringify({ empty: { durationMs: Math.round(empty.durationMs), reads: empty.reads.length },
        populated: { durationMs: Math.round(populated.durationMs), reads: populated.reads.length },
        projectReads: populated.reads.filter(path => path.endsWith('/project-rows/list')).length }));
      // The same accepted namespace is read once; a PTY row adds no new remote
      // authorization phase. Local custody filtering still rejects neighbors.
      expect(populated.reads).toEqual(empty.reads);
      retireOnRows = true;
      // One admitted census finishes; withdrawal is observed by the next RPC.
      expect(await sample()).toMatchObject({ result: { ok: true, terminals: retained.map(terminal => ({ terminalId: terminal.ok ? terminal.terminalId : '' })) } });
      expect(await sample()).toMatchObject({ result: { errorCode: RPC_ERROR_CODES.FORBIDDEN } });
    } finally {
      for (const { pty } of h.provider.spawned) pty.exit(0);
      registration.dispose();
      await h.dispose();
    }
  });
  it('discovers only the requesting person\'s retained Session custody without borrowing private Account reads', async () => {
    await withTempDir('terminal-retained-census-', async root => {
      const provider = new FakeInteractivePtyProvider();
      const sessions = createTerminalPtySessionManager({ ptyProvider: provider,
        config: readDaemonTerminalPtyConfig({}).sessionManager, env: {}, platform: 'linux' });
      const rpc = new RpcHandlerManager({ scopePrefix: 'machine', localMachineId: 'machine', encryptionMode: 'plain',
        authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: 'machine',
          resolveCustodianAccountId: async () => 'recipient', resolveInstallationId: () => 'installation',
          resolveHomeServerIdentityId: async () => 'stable-home', verifyMachineAdmission: async () => current }) });
      const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: rpc,
        deps: { serverId: 'home', env: {}, workingDirectory: root, sessionManager: sessions } });
      const custody = { kind: 'session' as const, serverId: 'home', requesterAccountId: 'recipient',
        machineId: 'machine', installationId: 'installation', sessionId: 'own-session', rootPath: root };
      const own = await sessions.ensure({ terminalKey: 'own', cwd: root, sessionId: custody.sessionId, custody });
      expect(own.ok).toBe(true);
      if (!own.ok) throw new Error('OS PTY fixture refused');
      await sessions.ensure({ terminalKey: 'foreign-account', cwd: root, sessionId: custody.sessionId,
        custody: { ...custody, requesterAccountId: 'another-recipient' } });
      await sessions.ensure({ terminalKey: 'foreign-home', cwd: root, sessionId: custody.sessionId,
        custody: { ...custody, serverId: 'another-home' } });
      await sessions.ensure({ terminalKey: 'foreign-installation', cwd: root, sessionId: custody.sessionId,
        custody: { ...custody, installationId: 'another-installation' } });
      let current = true;
      const rpcContext = { callerAuthority: 'present_user' as const, machineAdmission: { actorAccountId: 'recipient', custodianAccountId: 'recipient',
        machineId: 'machine', installationId: 'installation', role: 'use' as const, encryptionMode: 'plain' as const },
        verifyMachineAdmissionCurrent: async () => current };
      try {
        expect(await rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_LIST, {}, { rpcContext }))
          .toMatchObject({ ok: true, terminals: [{ terminalId: own.terminalId, terminalKey: 'own' }] });
        // Native Session custody belongs to this same physical custodian and
        // requester; retained output needs no private Session reread.
        expect(await rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, { terminalId: own.terminalId, byteOffset: 0 }, { rpcContext }))
          .toMatchObject({ ok: true });
        const foreign = await rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_LIST, {}, { rpcContext: { ...rpcContext,
          machineAdmission: { ...rpcContext.machineAdmission, actorAccountId: 'unrelated-granted-account' } } });
        expect(foreign).toEqual({ ok: true, terminals: [] });
        current = false;
        expect(await rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_LIST, {}, { rpcContext }))
          .toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      } finally {
        for (const { pty } of provider.spawned) pty.exit(0);
        registration.dispose();
      }
    });
  });
  it('admits an exact portable Home for Project shell custody and authoritative empty-list cleanup', async () => {
    const scope = createEnvKeyScope(['HAPPIER_HOME_DIR', 'HAPPIER_ACTIVE_SERVER_ID']);
    await withTempDir('terminal-portable-home-', async home => {
      const profileId = 'terminal-private-profile';
      const homeId = 'srv_terminalHome';
      scope.patch({ HAPPIER_HOME_DIR: home, HAPPIER_ACTIVE_SERVER_ID: profileId });
      reloadConfiguration();
      const h = await finiteHarness({ observeInteractiveStop: true, homeServerId: homeId });
      const runtime = { ...h.runtime, serverId: profileId };
      const handlers = new Map<string, RpcHandler>();
      const registration = registerMachineTerminalRpcHandlers({
        rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
        deps: { serverId: profileId, env: {}, workingDirectory: h.root, sessionManager: h.sessionManager,
          accountReadRuntime: async () => runtime, projectFiniteRuntime: async () => runtime },
      });
      const workspace = { serverId: homeId, workspaceId: 'accepted', machineId: 'machine', rootPath: h.root };
      const input = { workspace, terminalKey: 'portable-shell' };
      try {
        const serverUrl = runtime.serverHttpBaseUrl;
        await updateSettings(settings => ({ ...settings, activeServerId: profileId, servers: { [profileId]: {
          id: profileId, name: 'Terminal Home', serverUrl, webappUrl: serverUrl, createdAt: 1, updatedAt: 1, lastUsedAt: 1,
          homeConnectionDescriptorAuthority: 'exact', homeConnectionDescriptor: HomeConnectionDescriptorV1Schema.parse({
            v: 1, homeServerIdentityId: homeId, canonicalServerUrl: serverUrl, revision: 1, endpoints: [{ kind: 'https', url: serverUrl }],
          }),
        } } }));
        await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({ workspace }, h.ingress)).resolves.toMatchObject({ ok: true, terminals: [] });
        const opened = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(input, h.ingress);
        expect(opened).toMatchObject({ ok: true, reused: false, terminalId: expect.any(String) });
        if (!opened || typeof opened !== 'object' || !('terminalId' in opened) || typeof opened.terminalId !== 'string') throw new Error('Portable shell missing');
        const terminalId = opened.terminalId;
        expect(h.sessionManager.getCustody(terminalId)).toMatchObject({ serverId: profileId, workspaceRefId: 'accepted', requesterAccountId: 'owner' });
        await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(input, h.ingress)).resolves.toMatchObject({ ok: true, reused: true, terminalId });
        await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({ workspace }, h.ingress)).resolves.toMatchObject({ ok: true, terminals: [{ terminalId }] });
        await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_INPUT)!({ terminalId, data: 'echo portable\n' }, h.ingress)).resolves.toMatchObject({ ok: true });
        await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({ workspace: { ...workspace, serverId: 'other-home' } }, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_cwd_denied' });
        await updateSettings(settings => ({ ...settings, servers: {} }));
        await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_CLOSE)!({ terminalId }, h.ingress)).resolves.toMatchObject({ ok: true });
        expect(h.sessionManager.list()).toEqual([]);
      } finally {
        registration.dispose();
        await h.dispose();
        scope.restore(); reloadConfiguration();
      }
    });
  });

  it('refuses Bob accepted Project and own-Session shells before borrowing Alice daemon identity', async () => {
    const h = await finiteHarness({ observeInteractiveStop: true,  });
    let live = true;
    const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'bob-terminal-root', binding: {
      accountId: 'bob', custodianAccountId: 'alice', authentication: { kind: 'account', tokenEpoch: 1 },
      accountEncryptionMode: 'plain', serverIdentityId: 'stable-home', machineId: 'machine', installationId: 'installation',
      actionId: 'machines.terminal.open', requestId: 'bob-open', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine' },
    } });
    h.get.mockResolvedValue({ status: 200, data: { mode: 'plain', version: 1,
      signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } });
    const originalPost = h.post.getMockImplementation()!;
    h.post.mockImplementation(async (...args) => String(args[0]).endsWith('/execution-authorization/verify')
      ? { status: live ? 200 : 403, data: live ? { ok: true } : {} } : originalPost(...args));
    const key = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
    const http = await projectExternalActionRequesterHttpAuthorization({ authorization: root, serverId: 'home',
      serverIdentityId: 'stable-home', serverHttpBaseUrl: h.runtime.serverHttpBaseUrl, target: root.binding.target,
      installationId: 'installation', privateKey: key.secretKey, isCurrent: async () => live });
    if (!http) throw new Error('Original requester HTTP projection missing');
    const authorization = await projectRequesterAccountActionAuthorization({ authorization: http, serverIdentityId: 'stable-home',
      bootstrap: { credentials: { token: 'bob-token', encryption: null }, serverHttpBaseUrl: h.runtime.serverHttpBaseUrl,
        attribution: { serverId: 'home', accountId: 'bob', machineId: 'machine', installationId: 'installation' }, isCurrent: async () => live } });
    if (!authorization) throw new Error('Requester Account projection missing');
    const { credentials: _custodian, ...ports } = h.runtime;
    const runtime = { ...ports, accountId: 'bob', accountAuthorization: authorization,
      isCurrent: async () => live && await authorization.requesterAccountProjection!.isCurrent() };
    const context: RpcHandlerContext = { ...h.ingress, callerInputAuthorization: authorization,
      machineAdmission: { ...h.ingress.machineAdmission!, actorAccountId: 'bob', custodianAccountId: 'alice', role: 'use' },
      verifyMachineAdmissionCurrent: async () => live };
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { serverId: 'home', env: {}, workingDirectory: h.root, sessionManager: h.sessionManager,
        agentIsolation: { read: () => ({ enabled: true, memberProvisioning: 'linuxUsersV1',
          status: { kind: 'effective', platform: 'linux', agentUser: 'happier-agent' }, workspaceRoots: [h.root] }) },
        accountReadRuntime: async () => runtime, projectFiniteRuntime: async () => runtime } });
    const input = { terminalKey: 'bob-shell', workspace: { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } };
    try {
      const reconnect = { ...context, signal: new AbortController().signal };
      for (const method of [RPC_METHODS.DAEMON_TERMINAL_ENSURE, RPC_METHODS.DAEMON_TERMINAL_RESTART]) {
        for (const target of [input, { terminalKey: 'own', sessionId: 'bob-session' },
          { terminalKey: 'attach', launch: { kind: 'session_attach', sessionId: 'bob-session' } }]) {
          await expect(handlers.get(method)!(target, reconnect)).resolves.toMatchObject({
            ok: false, errorCode: 'terminal_unavailable', error: 'agent_isolation_unavailable',
          });
        }
      }
      expect(h.sessionManager.list()).toEqual([]);
      expect(h.provider.spawned).toHaveLength(0);
      expect(JSON.parse(JSON.stringify(authorization))).toEqual(root);
    } finally { registration.dispose(); await h.dispose(); }
  });
  it('reads retained machine setup output only through the exact admitted machine custody', async () => {
    const h = await finiteHarness();
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { serverId: 'home', env: {}, sessionManager: h.sessionManager } });
    const rpc = createMachineTerminalRpcIngress(handlers, h.ingress.verifyMachineAdmissionCurrent!);
    try {
      const terminal = await h.sessionManager.ensure({ terminalKey: 'setup', cwd: h.root,
        custody: { kind: 'machine', serverId: 'home', requesterAccountId: 'owner', machineId: 'machine', installationId: 'installation', rootPath: h.root } });
      if (!terminal.ok) throw new Error('Setup output terminal missing');
      h.provider.spawned[0]!.pty.emitBytes(Buffer.from('setup output'));
      await expect(rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, { terminalId: terminal.terminalId, byteOffset: 0 }, { rpcContext: h.ingress })).resolves.toMatchObject({ ok: true });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({}, h.ingress)).resolves.toMatchObject({ ok: true, terminals: [{ terminalId: terminal.terminalId }] });
      for (const admission of [{ ...h.ingress.machineAdmission!, actorAccountId: 'other' }, { ...h.ingress.machineAdmission!, installationId: 'replaced' }]) {
        await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)!({ terminalId: terminal.terminalId, byteOffset: 0 }, { ...h.ingress, machineAdmission: admission })).resolves.toMatchObject({ ok: false, code: 'terminal_forbidden' });
      }
      h.retire();
      await expect(rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, { terminalId: terminal.terminalId, byteOffset: 0 }, { rpcContext: h.ingress })).resolves.toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
    } finally { registration.dispose(); await h.dispose(); }
  });
  it.each([RPC_METHODS.DAEMON_TERMINAL_ENSURE, RPC_METHODS.DAEMON_TERMINAL_RESTART])('opens an admitted own-Project Shell without setup consent through %s and retains native refusals', async method => {
    const h = await finiteHarness({ setup: true, observeInteractiveStop: true });
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(id, handler) { handlers.set(id, handler); } },
      deps: { env: {}, sessionManager: h.sessionManager, accountReadRuntime: async () => h.runtime, projectFiniteRuntime: async () => h.runtime } });
    const input = { terminalKey: 'shell', cwd: h.root, cols: 80, rows: 24,
      workspace: { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } };
    try {
      // The terminal Action has already admitted this owner. Shell is not setup
      // (owner ruling 2026-11-04): neither a second consent nor setup effects.
      const opened = await handlers.get(method)!(input, h.ingress);
      expect(opened).toMatchObject({ ok: true, reused: false });
      expect(h.provider.spawned).toHaveLength(1);
      expect(h.provider.spawned[0]!.params.args).not.toContain('echo setup');
      expect(h.operationRuntime.store.list({ accountId: 'owner', machineId: 'machine' }).items).toEqual([]);
      expect(h.post.mock.calls.filter(([url]) => String(url).includes('/project-trust/'))).toEqual([]);
      if (!opened || typeof opened !== 'object' || !('terminalId' in opened) || typeof opened.terminalId !== 'string') throw new Error('Missing Shell');
      await handlers.get(RPC_METHODS.DAEMON_TERMINAL_CLOSE)!({ terminalId: opened.terminalId }, h.ingress);
      // Setup-only inputs may be absent until setup is deliberately run.
      await writeFile(join(h.root, '.happier/project.json'), JSON.stringify({ version: 1,
        workspace: { setup: [{ kind: 'command', command: 'echo setup' }], setupInputs: ['not-created-yet'] } }));
      const withoutSetupInputs = await handlers.get(method)!(input, h.ingress);
      expect(withoutSetupInputs).toMatchObject({ ok: true, reused: false });
      if (!withoutSetupInputs || typeof withoutSetupInputs !== 'object' || !('terminalId' in withoutSetupInputs)
        || typeof withoutSetupInputs.terminalId !== 'string') throw new Error('Missing Shell without setup inputs');
      await handlers.get(RPC_METHODS.DAEMON_TERMINAL_CLOSE)!({ terminalId: withoutSetupInputs.terminalId }, h.ingress);
      await writeFile(join(h.root, '.happier/project.json'), JSON.stringify({ version: 1, toolchain: { kind: 'toolchain', tool: 'mise', configPath: 'mise.toml' } }));
      await writeFile(join(h.root, 'mise.toml'), '[env]\nVALUE = "native"\n');
      const unavailable = { ...h.runtime, nativeIo: { resolveTool: async () => null } };
      const missingRegistration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(id, handler) { handlers.set(id, handler); } },
        deps: { env: {}, sessionManager: h.sessionManager, accountReadRuntime: async () => unavailable, projectFiniteRuntime: async () => unavailable } });
      await expect(handlers.get(method)!(input, h.ingress)).resolves.toMatchObject({ ok: false, error: 'native_tool_unavailable' });
      await writeFile(join(h.root, '.happier/project.json'), JSON.stringify({ version: 1, devcontainer: {} }));
      // Child namespace inspection reads the published Machine row. A mode-only
      // response is not a Machine; the real no-child row must be represented.
      h.get.mockImplementation(async url => String(url).endsWith('/v1/machines/machine')
        ? { status: 200, data: { machine: { id: 'machine', metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0, storageMode: 'plain', managedMachineRef: null } } }
        : { status: 200, data: { mode: 'plain', updatedAt: 1 } });
      await expect(handlers.get(method)!(input, h.ingress)).resolves.toMatchObject({ ok: false, error: 'child_required' });
      expect(h.provider.spawned).toHaveLength(2);
      missingRegistration.dispose();
    } finally { registration.dispose(); await h.dispose(); }
  });

  it.each([RPC_METHODS.DAEMON_TERMINAL_ENSURE, RPC_METHODS.DAEMON_TERMINAL_RESTART])('opens a Project shell with its saved requester Secret binding through %s', async method => {
    const h = await finiteHarness({ setup: true, observeInteractiveStop: true });
    const key = { kind: 'project-organization', serverId: 'home', projectKey: 'project' };
    const rows = await axios.post(`https://home.example${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, {});
    h.post.mockImplementation(async (url, body) => projectAccountRowsReadHttpResponse([
      ...rows.data.rows,
      { key, revision: 1, content: { t: 'plain', v: { key, value: {
        environmentBindings: { v: 1, bindings: { TOKEN: { ref: 'project-token' } } },
      } } } },
    ], String(url), body));
    Object.assign(h.runtime, { secretEnvironment: withSavedSecretMaterializer({
      accountSettings: { secrets: [{ id: 'project-token', name: 'Project token',
        encryptedValue: { _isSecretValue: true, value: 'requester-shell-secret' } }] },
      settingsSecretsReadKeys: [],
    }) });
    await writeFile(join(h.root, '.happier/project.json'), JSON.stringify({ version: 1,
      environmentVariables: [{ name: 'TOKEN', kind: 'secret', required: true }],
    }));
    const rpc = createMachineTerminalRpcIngress(h.handlers, h.ingress.verifyMachineAdmissionCurrent!);
    try {
      const result = await rpc.invokeLocal(method, { terminalKey: 'saved-binding-shell',
        workspace: { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root },
      }, { rpcContext: h.ingress });
      expect(result).toMatchObject({ ok: true, reused: false });
      expect(h.provider.spawned[0]?.params.options.env).toMatchObject({ TOKEN: 'requester-shell-secret' });
      expect(JSON.stringify(result)).not.toContain('requester-shell-secret');
    } finally { await h.dispose(); }
  });

  it.each(['saved', 'plaintext'] as const)('admits shared-only Project shell requirements from %s inputs before native birth', async binding => {
    const h = await finiteHarness({ observeInteractiveStop: true });
    const manifest = { version: 1 as const, worktreePorts: { enabled: true as const, slots: 1 }, environmentVariables: [
      { name: 'TOKEN', kind: 'secret' as const, required: true },
      { name: 'PRIVATE_CONFIG', kind: 'config' as const, required: true },
      { name: 'HAPPIER_WORKTREE_PORT', kind: 'config' as const, required: true },
    ] };
    const selection = { sourceId: 'published-source', contentRevision: { headerVersion: 1, bodyVersion: 1 },
      digest: projectSharedSetupDigestV1(manifest) };
    const key = { kind: 'project-organization', serverId: 'home', projectKey: 'project' };
    const rows = await axios.post(`https://home.example${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, {});
    h.post.mockImplementation(async (url, body) => projectAccountRowsReadHttpResponse([
      ...rows.data.rows,
      { key, revision: 1, content: { t: 'plain', v: { key, value: {
        setupSelection: selection, setupContent: { artifactId: 'accepted-setup', headerVersion: 1, bodyVersion: 1 },
        ...(binding === 'saved' ? { environmentBindings: { v: 1, bindings: { TOKEN: { ref: 'project-token' } } } } : {}),
      } } } },
    ], String(url), body));
    h.get.mockImplementation(async url => String(url).endsWith('/v1/artifacts/accepted-setup')
      ? { status: 200, data: { id: 'accepted-setup', ownerAccountId: 'owner', access: 'owner', encryptionMode: 'plain',
        dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER, header: encodePlainArtifactStoredContent({ kind: 'project_setup.v1' }),
        body: encodePlainArtifactStoredContent({ body: JSON.stringify({ kind: 'project_setup.v1', acceptedSharedSetup: { ...selection, manifest } }) }),
        headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 } }
      : { status: 200, data: { mode: 'plain', updatedAt: 1 } });
    await writeFile(join(h.root, '.env.local'), 'PRIVATE_CONFIG=private-config-sentinel\nTOKEN=dotenv-plaintext-sentinel\n');
    Object.assign(h.runtime, { hostEnvironment: { TOKEN: 'host-plaintext-sentinel' }, configEnvironment: { TOKEN: 'selected-plaintext-sentinel' },
      ...(binding === 'saved' ? { secretEnvironment: withSavedSecretMaterializer({ accountSettings: { secrets: [
        { id: 'project-token', name: 'Project token', encryptedValue: { _isSecretValue: true, value: 'bound-shared-secret-sentinel' } },
      ] }, settingsSecretsReadKeys: [] }) } : {}),
    });
    try {
      const result = await h.handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'shared-only-shell',
        workspace: { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } }, h.ingress);
      if (binding === 'saved') {
        expect(result).toMatchObject({ ok: true, reused: false });
        const environment = h.provider.spawned[0]?.params.options.env;
        expect(environment).toMatchObject({ TOKEN: 'bound-shared-secret-sentinel', PRIVATE_CONFIG: 'private-config-sentinel' });
        expect(Number(environment?.HAPPIER_WORKTREE_PORT)).toBeGreaterThan(0);
        expect(environment?.PORT).toBe(environment?.HAPPIER_WORKTREE_PORT);
      } else {
        expect(result).toMatchObject({ ok: false, error: 'project_environment_binding_unavailable' });
        expect(h.provider.spawned).toEqual([]);
      }
      expect(JSON.stringify(result)).not.toContain('sentinel');
      expect(h.get.mock.calls.filter(([url]) => String(url).endsWith('/v1/artifacts/accepted-setup'))).toHaveLength(1);
    } finally { await getHostWorktreePortsOwner().release({ rootPath: h.root }); await h.dispose(); }
  });

  it('launches a person Project shell with isolation enabled and the complete custodian native environment', async () => {
    const h = await finiteHarness({ observeInteractiveStop: true });
    await mkdir(join(h.root, '.happier'));
    await writeFile(join(h.root, '.happier/project.json'), JSON.stringify({ version: 1, toolchain: { kind: 'toolchain', tool: 'mise', configPath: 'mise.toml' } }));
    await writeFile(join(h.root, 'mise.toml'), '[env]\nVALUE = "native"\n');
    const nativeRun = vi.fn(async () => ({ exitCode: 0, stdout: 'PATH=/native/bin\0VALUE=native\0' }));
    const nativeIo = { resolveTool: async () => ({ executablePath: '/tools/mise', version: '2026.10.4' }) };
    const environmentIo = { resolveTool: nativeIo.resolveTool, run: nativeRun,
      createInvocation() { return { resolveTool: nativeIo.resolveTool, run: nativeRun }; } };
    const runtime = { ...h.runtime, nativeIo, environmentIo, hostEnvironment: { PATH: '/host/bin', REMOVE: 'ambient' } };
    const workspace = { id: 'accepted', serverId: 'home', machineId: 'machine', rootPath: h.root, projectKey: 'project', createdAtMs: 1 };
    const reviewed = await reviewProjectSetupEffect({ workspace, projectAssociation: { workspace, project: { serverId: 'home', projectId: 'project' } },
      requester: { credentials: runtime.credentials, serverHttpBaseUrl: runtime.serverHttpBaseUrl }, purpose: 'setup', platform: { os: 'linux', arch: 'x64' }, nativeIo });
    if (reviewed.kind !== 'reviewed') throw new Error('Native review must resolve');
    const rows = await axios.post(`https://home.example${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, {});
    h.post.mockImplementation(async (url, body) => String(url).endsWith('/project-trust/read')
      ? { status: 200, data: { status: 'present', revision: 1, content: { t: 'plain', v: { project: reviewed.plan.project, reviewedEffectDigest: reviewed.plan.reviewedEffectDigest, approvedAtMs: 1 } } } }
      : projectAccountRowsReadHttpResponse(rows.data.rows, String(url), body));
    await createProjectSetupSuccessStore({ homeDir: runtime.successHomeDir! }).recordCompletion({ serverId: 'home', machineId: 'machine', workspaceRefId: 'accepted' },
      { v: 1, workspaceRefId: 'accepted', ...reviewed.plan.successBasis, completedAtMs: 1 });
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(id, handler) { handlers.set(id, handler); } },
      deps: { env: { REMOVE: 'ambient' }, sessionManager: h.sessionManager, accountReadRuntime: async () => runtime, projectFiniteRuntime: async () => runtime,
        agentIsolation: { read: () => ({ enabled: true, status: { kind: 'unavailable', code: 'provisioning_unavailable' }, workspaceRoots: [h.root] }) } } });
    const input = { terminalKey: 'native-shell', workspace: { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } };
    const person = { ...h.ingress, callerAuthority: 'present_user' as const };
    try {
      const opened = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(input, person);
      expect(opened).toMatchObject({ ok: true, reused: false });
      expect(h.provider.spawned[0]!.params.options.env).toMatchObject({ PATH: '/native/bin', VALUE: 'native' });
      expect(h.provider.spawned[0]!.params.options.env).not.toHaveProperty('REMOVE');
      if (!opened || typeof opened !== 'object' || !('terminalId' in opened) || typeof opened.terminalId !== 'string') throw new Error('Missing shell');
      expect(h.sessionManager.isFiniteHeld(opened.terminalId)).toBe(false);
      await writeFile(join(h.root, '.happier/project.json'), JSON.stringify({ version: 1, workspace: { setup: [{ kind: 'command', command: 'echo changed' }] } }));
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(input, person)).resolves.toMatchObject({ ok: true, terminalId: opened.terminalId, reused: true });
      expect(nativeRun).toHaveBeenCalledTimes(1);
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESTART)!(input, person)).resolves.toMatchObject({ ok: true, reused: false });
      expect(h.provider.spawned).toHaveLength(2);
      expect(h.provider.spawned[0]!.pty.exited).toBe(true);
    } finally { registration.dispose(); await h.dispose(); }
  });

  it('opens a fresh Project Shell through Machine composition without running even trusted setup', async () => {
    const h = await finiteHarness({ setup: true, waived: true, machineComposition: true, setupWaived: true });
    const workspace = { id: 'accepted', serverId: 'home', machineId: 'machine', rootPath: h.root, projectKey: 'project', createdAtMs: 1 };
    const reviewed = await reviewProjectSetupEffect({ workspace, projectAssociation: { workspace, project: { serverId: 'home', projectId: 'project' } },
      requester: { credentials: h.runtime.credentials, serverHttpBaseUrl: h.runtime.serverHttpBaseUrl }, purpose: 'setup', platform: { os: 'linux', arch: 'x64' }, nativeIo: h.runtime.nativeIo });
    if (reviewed.kind !== 'reviewed') throw new Error('Setup review must resolve');
    const rows = await axios.post(`https://home.example${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, {});
    h.post.mockImplementation(async (url, body) => String(url).endsWith('/project-trust/read')
      ? { status: 200, data: { status: 'present', revision: 1, content: { t: 'plain', v: { project: reviewed.plan.project, reviewedEffectDigest: reviewed.plan.reviewedEffectDigest, approvedAtMs: 1 } } } }
      : projectAccountRowsReadHttpResponse(rows.data.rows, String(url), body));
    try {
      const result = await h.handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'without-setup',
        workspace: { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } }, h.ingress);
      expect(result).toMatchObject({ ok: true, reused: false });
      expect(h.provider.spawned).toHaveLength(1);
      expect(h.provider.spawned[0]!.params.args).not.toContain('echo setup');
      if (!result || typeof result !== 'object' || !('terminalId' in result) || typeof result.terminalId !== 'string') throw new Error('Missing Shell');
      expect(h.sessionManager.isFiniteHeld(result.terminalId)).toBe(false);
      expect(h.operationRuntime.store.list({ accountId: 'owner', machineId: 'machine' }).items).toEqual([]);
    } finally { await h.dispose(); }
  });

  it('does not run setup implicitly when the Account waives its approval', async () => {
    const h = await finiteHarness({ setup: true, waived: true, setupWaived: true });
    Object.assign(h.runtime, { secretEnvironment: { savedSecretMaterializer: null, settingsSecretsReadKeys: [], accountSettings: {
      actionsSettingsV1: { v: 1, actions: {}, approvalWaivedSurfaces: { 'projects.prepare': ['api'] } },
    } } });
    try {
      await expect(h.handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'waived-shell',
        workspace: { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } }, h.ingress)).resolves.toMatchObject({ ok: true });
      expect(h.provider.spawned).toHaveLength(1);
      expect(h.provider.spawned[0]!.params.args).not.toContain('echo setup');
      expect(h.post.mock.calls.filter(([url]) => String(url).endsWith('/project-trust/mutate'))).toEqual([]);
    } finally { await h.dispose(); }
  });

  it('lists only the currently admitted Project namespace when accepted Projects share a root and logical key', async () => {
    const h = await finiteHarness();
    const provider = new FakeInteractivePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, env: {}, platform: 'linux',
      config: { bufferMaxBytes: 1000, bufferMaxEvents: 10,
        urlParseBufferLimit: 1000, maxWriteChunkBytes: 1000, defaultCols: 80, defaultRows: 24 } });
    const refs = [{ id: 'accepted', projectKey: 'project-one' }, { id: 'other-accepted', projectKey: 'project-two' }];
    const rows = refs.map(ref => {
      const key = { kind: 'workspace-ref', serverId: 'home', id: ref.id };
      return { key, revision: 1, content: { t: 'plain', v: { key, value: { ...ref, serverId: 'home', machineId: 'machine', rootPath: h.root, createdAtMs: 1 } } } };
    });
    h.post.mockImplementation(async (url, body) => String(url).includes(`${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/`)
      ? projectAccountRowsReadHttpResponse(rows, String(url), body)
      : { status: 200, data: { status: 'listed', coverage: 'complete', rows } });
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { serverId: 'home', env: {}, workingDirectory: h.root, sessionManager: manager,
        accountReadRuntime: async () => h.runtime, projectFiniteRuntime: async () => ({ ...h.runtime, terminalSessions: manager }) } });
    const rpc = createMachineTerminalRpcIngress(handlers, h.ingress.verifyMachineAdmissionCurrent!);
    try {
      const addresses = refs.map(ref => ({ serverId: 'home', workspaceId: ref.id, machineId: 'machine', rootPath: h.root }));
      const terminalIds: string[] = [];
      for (const workspace of addresses) {
        const opened = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'copied-key', workspace }, h.ingress);
        expect(opened).toMatchObject({ ok: true, reused: false });
        if (!opened || typeof opened !== 'object' || !('terminalId' in opened) || typeof opened.terminalId !== 'string') throw new Error('Project shell missing');
        terminalIds.push(opened.terminalId);
      }
      expect(new Set(terminalIds).size).toBe(2);
      for (const [index, workspace] of addresses.entries()) {
        await expect(rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_LIST, { workspace }, { rpcContext: h.ingress })).resolves.toEqual({ ok: true,
          terminals: [expect.objectContaining({ terminalId: terminalIds[index], terminalKey: 'copied-key', cwd: h.root })] });
      }
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({}, h.ingress)).resolves.toMatchObject({ ok: true,
        terminals: terminalIds.map(terminalId => expect.objectContaining({ terminalId })) });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({ workspace: { ...addresses[0]!, workspaceId: 'guessed' } }, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_cwd_denied' });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({ workspace: addresses[0] }))
        .resolves.toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      const foreign = { ...h.ingress, machineAdmission: { ...h.ingress.machineAdmission!, actorAccountId: 'cara' } };
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({ workspace: addresses[0] }, foreign)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_unavailable' });
      expect(manager.list()).toHaveLength(2);
      h.post.mockResolvedValue({ status: 200, data: { status: 'listed', coverage: 'complete', rows: [rows[0],
        { key: rows[1]!.key, revision: 2, content: null },
      ] } });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({ workspace: addresses[1] }, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_cwd_denied' });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({ workspace: addresses[0] }, h.ingress)).resolves.toEqual({ ok: true,
        terminals: [expect.objectContaining({ terminalId: terminalIds[0] })] });
      h.retire();
      await expect(rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_LIST, { workspace: addresses[0] }, { rpcContext: h.ingress })).resolves.toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      expect(provider.spawned).toHaveLength(2);
    } finally { registration.dispose(); await h.dispose(); }
  });

  it('refuses fresh Machine terminal starts and restarts during drain while preserving attached control', async () => {
    const h = await finiteHarness({ observeInteractiveStop: true });
    const admissionDrain = createDaemonAdmissionDrain();
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { serverId: 'home', env: {}, workingDirectory: h.root, sessionManager: h.sessionManager, admissionDrain,
        accountReadRuntime: async () => h.runtime, projectFiniteRuntime: async () => h.runtime } });
    const input = { terminalKey: 'attached', workspace: { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } };
    try {
      const opened = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(input, h.ingress);
      if (!opened || typeof opened !== 'object' || !('terminalId' in opened) || typeof opened.terminalId !== 'string') throw new Error('Initial Project terminal must open');
      admissionDrain.beginUnusedStopDrain();
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(input, h.ingress)).resolves.toMatchObject({ ok: true, terminalId: opened.terminalId, reused: true });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESTART)!(input, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_busy' });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ ...input, terminalKey: 'fresh' }, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_busy' });
      expect(h.provider.spawned).toHaveLength(1);
      expect(h.sessionManager.list()).toMatchObject([{ terminalId: opened.terminalId, ended: false }]);
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_INPUT)!({ terminalId: opened.terminalId, data: 'echo attached\n' }, h.ingress)).resolves.toMatchObject({ ok: true });
      expect(h.provider.spawned[0]!.pty.writes).toEqual(['echo attached\n']);
      admissionDrain.resumeUnusedStop();
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESTART)!(input, h.ingress)).resolves.toMatchObject({ ok: true, reused: false });
      expect(h.provider.spawned).toHaveLength(2);
    } finally { registration.dispose(); await h.dispose(); }
  });

  it('opens a terminal while the computer that manages this one asks whether it is busy', async () => {
    const h = await finiteHarness({ observeInteractiveStop: true });
    const admissionDrain = createDaemonAdmissionDrain();
    let answer!: () => void;
    const answering = new Promise<void>(resolve => { answer = resolve; });
    let asked!: () => void;
    const beingAsked = new Promise<void>(resolve => { asked = resolve; });
    const activity = createManagedActivityInventory({ producers: [{
      read: async () => { asked(); await answering; return { items: [], coverage: 'complete' as const }; }, subscribe: () => () => {},
    }] });
    const handlers = new Map<string, RpcHandler>();
    const rpcHandlerManager = { registerHandler(method: string, handler: RpcHandler) { handlers.set(method, handler); } };
    const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager,
      deps: { serverId: 'home', env: {}, workingDirectory: h.root, sessionManager: h.sessionManager, admissionDrain,
        accountReadRuntime: async () => h.runtime, projectFiniteRuntime: async () => h.runtime } });
    registerManagedActivityRpcHandlers({ rpcHandlerManager, activity, admissionDrain });
    try {
      const question = handlers.get(MANAGED_ACTIVITY_READ_RPC_METHOD)!({ homeId: 'home', managedId: 'managed', expectedRevision: 1 },
        { ...h.ingress, verifyMachineAdmissionCurrent: async () => true });
      await beingAsked;
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'fresh',
        workspace: { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } }, h.ingress)).resolves.toMatchObject({ ok: true });
      answer();
      await question;
    } finally { answer(); activity.dispose(); registration.dispose(); await h.dispose(); }
  });

  it.each(['credentials', 'root', 'drain'] as const)('does not respawn a Project terminal when %s authority retires during observed process stop', async loss => {
    const h = await finiteHarness();
    const provider = new FakeInteractivePtyProvider();
    let releaseStop: (() => void) | undefined;
    let credentialCurrent = true;
    const admissionDrain = createDaemonAdmissionDrain();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, env: {}, platform: 'linux',
      config: { bufferMaxBytes: 1000, bufferMaxEvents: 10,
        urlParseBufferLimit: 1000, maxWriteChunkBytes: 1000, defaultCols: 80, defaultRows: 24 },
      stopProcessTree: async () => { await new Promise<void>(resolve => { releaseStop = resolve; }); provider.spawned[0]!.pty.exit(0); } });
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { serverId: 'home', env: {}, workingDirectory: h.root, sessionManager: manager, admissionDrain,
        accountReadRuntime: async () => ({ ...h.runtime, isCurrent: async () => credentialCurrent }), projectFiniteRuntime: async () => ({ ...h.runtime, terminalSessions: manager, isCurrent: async () => credentialCurrent }) } });
    try {
      const input = { terminalKey: 'shell', workspace: { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root } };
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(input, h.ingress)).resolves.toMatchObject({ ok: true });
      const restarting = handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESTART)!(input, h.ingress);
      await vi.waitFor(() => expect(releaseStop).toBeTypeOf('function'));
      if (loss === 'credentials') credentialCurrent = false;
      else if (loss === 'drain') admissionDrain.beginUnusedStopDrain();
      else h.post.mockResolvedValue({ status: 200, data: { status: 'listed', coverage: 'complete', rows: [
        { key: { kind: 'workspace-ref', serverId: 'home', id: 'accepted' }, revision: 2, content: null },
      ] } });
      releaseStop!();
      await expect(restarting).resolves.toMatchObject({ ok: false, errorCode: loss === 'credentials' ? 'terminal_forbidden' : loss === 'drain' ? 'terminal_busy' : 'terminal_cwd_denied' });
      expect(provider.spawned).toHaveLength(1);
      expect(manager.list()).toEqual([]);
    } finally { registration.dispose(); await h.dispose(); }
  });

  it.each([RPC_METHODS.DAEMON_TERMINAL_ENSURE, RPC_METHODS.DAEMON_TERMINAL_RESTART])(
    '%s refuses a placed inactive Session without a holder and still opens an ordinary Session',
    async method => {
      const h = await finiteHarness({ observeInteractiveStop: true });
      const sessionCreationCorrespondenceV1 = buildSessionCreationCorrespondence({
        identity: { callerCreationNamespace: 'owner', creationKey: 'placed-terminal' },
        recipe: {
          execution: { machineId: 'machine', directory: { kind: 'path', path: h.root } },
          organization: { folderId: null, tagIds: [] },
          agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
          managedCreationOrigin: 'machine_policy',
          managedCreation: { homeId: 'stable-home', managedId: 'guest',
            controller: { machineId: 'machine', installationId: 'installation' } },
        },
      });
      h.get.mockImplementation(async url => {
        const sessionId = new URL(String(url)).pathname.match(/^\/v2\/sessions\/([^/]+)$/)?.[1];
        if (!sessionId) return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
        return { status: 200, data: { session: {
          id: sessionId, seq: 1, createdAt: 1, updatedAt: 1, active: false, activeAt: 1,
          encryptionMode: 'plain', metadataVersion: 1, metadata: JSON.stringify({
            machineId: 'machine', path: h.root,
            ...(sessionId === 'placed-session' ? { sessionCreationCorrespondenceV1 } : {}),
          }),
          agentState: null, agentStateVersion: 0,
          dataEncryptionKey: null, responsibleAccountId: null, responsibleAccount: null, share: null,
          effectiveAccess: { v: 1, level: 'owner', sources: [{ kind: 'owner' }],
            capabilities: projectSessionAccessCapabilitiesV1({ owner: true, grants: [] }) },
        } } };
      });
      const handlers = new Map<string, RpcHandler>();
      const registration = registerMachineTerminalRpcHandlers({
        rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
        deps: { env: {}, workingDirectory: h.root, sessionManager: h.sessionManager, accountReadRuntime: async () => h.runtime },
      });
      try {
        const input = { terminalKey: 'shell', cwd: h.root };
        const request = handlers.get(method)!;
        await expect(request({ ...input, sessionId: 'ordinary-session' }, h.ingress)).resolves.toMatchObject({ ok: true });
        await expect(request({ ...input, sessionId: 'placed-session' }, h.ingress)).resolves.toMatchObject({
          ok: false, errorCode: 'terminal_unavailable',
        });
        expect(h.provider.spawned).toHaveLength(1);
      } finally { registration.dispose(); await h.dispose(); }
    },
  );

  it('retains ordinary own Session authority without requiring an accepted Project or borrowing foreign Account ports', async () => {
    const h = await finiteHarness({ observeInteractiveStop: true });
    let owner = true;
    let replacement = true;
    h.get.mockImplementation(async url => new URL(String(url)).pathname === '/v1/machines'
      ? { status: 200, data: [{ id: 'machine-old', replacedByMachineId: replacement ? 'machine' : 'unrelated' }, { id: 'machine' }, { id: 'unrelated' }] }
      : String(url).includes('/v2/sessions/') ? { status: 200, data: { session: {
      id: 'session-one', seq: 1, createdAt: 1, updatedAt: 1, active: false, activeAt: 1,
      encryptionMode: 'plain', metadata: JSON.stringify({ machineId: 'machine-old', path: '/agent/workspace',
        sessionWorkspaceLocationV1: { v: 1, machineId: 'machine', agentPath: '/agent/workspace', machinePath: h.root } }), metadataVersion: 1,
      agentState: null, agentStateVersion: 0,
      dataEncryptionKey: null, responsibleAccountId: null, responsibleAccount: null,
      share: owner ? null : { accessLevel: 'view', canApprovePermissions: false },
      effectiveAccess: { v: 1, level: owner ? 'owner' : 'view', sources: owner ? [{ kind: 'owner' }] : [{ kind: 'direct', shareId: 'share' }],
        capabilities: projectSessionAccessCapabilitiesV1({ owner, grants: owner ? [] : [{ accessLevel: 'view', canApprovePermissions: false }] }) },
    } } } : { status: 200, data: { mode: 'plain', updatedAt: 1 } });
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { serverId: 'home', env: {}, workingDirectory: h.root, sessionManager: h.sessionManager,
        accountReadRuntime: async () => h.runtime } });
    try {
      const input = { terminalKey: 'shell', sessionId: 'session-one', cwd: h.root };
      const retained = await h.sessionManager.ensure(input);
      if (!retained.ok) throw new Error('Retained Session shell missing');
      const opened = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(input, h.ingress);
      expect(opened).toMatchObject({ ok: true, reused: true, terminalId: retained.terminalId });
      if (!opened || typeof opened !== 'object' || !('terminalId' in opened) || typeof opened.terminalId !== 'string') throw new Error('Session shell missing');
      expect(h.sessionManager.getCustody(opened.terminalId)).toMatchObject({ kind: 'session', sessionId: 'session-one', requesterAccountId: 'owner' });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ ...input, cwd: '/agent/workspace' }, h.ingress)).resolves.toMatchObject({ ok: true, reused: true, terminalId: retained.terminalId });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ ...input, cwd: join(h.root, 'unadmitted') }, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_cwd_denied' });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ ...input, sessionId: 'session-two' }, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      const foreign = { ...h.ingress, machineAdmission: { ...h.ingress.machineAdmission!, actorAccountId: 'cara' } };
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!(input, foreign)).resolves.toMatchObject({ ok: false,
        errorCode: 'terminal_forbidden', error: 'terminal_forbidden' });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_INPUT)!({ terminalId: opened.terminalId, data: 'own\n' }, h.ingress)).resolves.toEqual({ ok: true });
      replacement = false;
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESIZE)!({ terminalId: opened.terminalId, cols: 100, rows: 30 }, h.ingress)).resolves.toMatchObject({ ok: true });
      for (const method of [RPC_METHODS.DAEMON_TERMINAL_ENSURE, RPC_METHODS.DAEMON_TERMINAL_RESTART]) {
        await expect(handlers.get(method)!(input, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      }
      replacement = true;
      owner = false;
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)!({ terminalId: opened.terminalId, byteOffset: 0 }, h.ingress)).resolves.toMatchObject({ ok: true });
      for (const method of [RPC_METHODS.DAEMON_TERMINAL_ENSURE, RPC_METHODS.DAEMON_TERMINAL_RESTART]) {
        await expect(handlers.get(method)!(input, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      }
      expect(h.provider.spawned).toHaveLength(1);
      expect(h.sessionManager.list()).toHaveLength(1);
      owner = true;
      h.sessionManager.close({ terminalId: opened.terminalId });
      const legacyRestart = await h.sessionManager.ensure({ ...input, terminalKey: 'legacy-restart' });
      if (!legacyRestart.ok) throw new Error('Retained Session restart shell missing');
      const restarted = await handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESTART)!({ ...input, terminalKey: 'legacy-restart' }, h.ingress);
      expect(restarted).toMatchObject({ ok: true, reused: false });
      if (!restarted || typeof restarted !== 'object' || !('terminalId' in restarted) || typeof restarted.terminalId !== 'string') throw new Error('Restarted Session shell missing');
      expect(restarted.terminalId).not.toBe(legacyRestart.terminalId);
      expect(h.provider.spawned).toHaveLength(3);
      expect(h.sessionManager.list()).toHaveLength(1);
      expect(h.sessionManager.getCustody(restarted.terminalId)).toMatchObject({ kind: 'session', sessionId: 'session-one', requesterAccountId: 'owner' });
    } finally { registration.dispose(); await h.dispose(); }
  });

  it('preserves Home unavailability for an admitted Session attach and keeps owner scope', async () => {
    const h = await finiteHarness({ observeInteractiveStop: true });
    const sessionId = 'own-session';
    let modeAvailable = false;
    const originalGet = h.get.getMockImplementation()!;
    h.get.mockImplementation(async (url, options) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/account/encryption' && !modeAvailable) {
        return { status: 503, data: { error: 'service_unavailable' } };
      }
      if (path.startsWith('/v2/sessions/')) {
        return { status: 200, data: { session: { ...createSessionNotificationContextFixture(sessionId),
          encryptionMode: 'plain', metadata: JSON.stringify({ machineId: 'machine', path: h.root }) } } };
      }
      return originalGet(url, options);
    });
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({
      rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { serverId: 'home', env: {}, workingDirectory: h.root, sessionManager: h.sessionManager,
        accountReadRuntime: async () => h.runtime, resolveLaunch: () => ({ file: '/opt/happier/bin/happier', args: ['attach', sessionId] }) },
    });
    try {
      const ensure = handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!;
      const input = { terminalKey: 'attach', launch: { kind: 'session_attach', sessionId } };
      await expect(ensure({ ...input, launch: { ...input.launch, sessionId: 'another-session' } }, h.ingress))
        .resolves.toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      await expect(ensure(input, h.ingress)).resolves.toMatchObject({ ok: false,
        errorCode: 'project_requester_home_unavailable', details: { retryable: true } });
      expect(h.provider.spawned).toHaveLength(0);
      modeAvailable = true;
      await expect(ensure(input, h.ingress)).resolves.toMatchObject({ ok: true, reused: false });
      expect(h.provider.spawned).toHaveLength(1);
    } finally { registration.dispose(); await h.dispose(); }
  });

  it('closes exact interactive terminals on access loss while admitted finite work keeps running', async () => {
    const provider = new FakeInteractivePtyProvider();
    let releaseStop: (() => void) | undefined;
    const stopped: number[] = [];
    const sessionManager = createTerminalPtySessionManager({ ptyProvider: provider, env: {}, platform: 'linux',
      config: { bufferMaxBytes: 1000, bufferMaxEvents: 10,
        urlParseBufferLimit: 1000, maxWriteChunkBytes: 1000, defaultCols: 80, defaultRows: 24 },
      stopProcessTree: async ({ pid }) => {
        if (pid === undefined) throw new Error('PTY process id is missing');
        stopped.push(pid);
        if (stopped.length === 1) await new Promise<void>(resolve => { releaseStop = resolve; });
        provider.spawned.find(entry => entry.pty.pid === pid)!.pty.exit(0);
      },
    });
    const custody = { serverId: 'home', requesterAccountId: 'bob', machineId: 'machine', installationId: 'installation', workspaceRefId: 'accepted', projectKey: 'project', rootPath: '/project' };
    const bob = await sessionManager.ensure({ terminalKey: 'shell', cwd: '/project', custody });
    const cara = await sessionManager.ensure({ terminalKey: 'shell', cwd: '/project', custody: { ...custody, requesterAccountId: 'cara' } });
    const presentedSession = await sessionManager.ensure({ terminalKey: 'session-shell', cwd: '/project', sessionId: 'session-one',
      custody: { kind: 'session', serverId: 'home', requesterAccountId: 'bob', machineId: 'machine', installationId: 'installation', sessionId: 'session-one', rootPath: '/project' } });
    const held = await sessionManager.ensure({ terminalKey: 'finite', cwd: '/project', custody, holdUntilExit: true,
      launchProcess: { file: '/managed/tool', args: [] } });
    const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler() {} }, deps: { env: {}, sessionManager } });
    try {
      const input = { serverId: 'home', requesterAccountId: 'bob', machineId: 'machine', installationId: 'installation',
        signal: new AbortController().signal, isCurrentInstallation: () => false };
      await expect(registration.cleanupRequesterMachineTerminals(input)).resolves.toEqual({ kind: 'incomplete' });
      expect(stopped).toEqual([]);
      const cancelled = new AbortController();
      cancelled.abort();
      await expect(registration.cleanupRequesterMachineTerminals({ ...input,
        signal: cancelled.signal, isCurrentInstallation: () => true })).resolves.toEqual({ kind: 'incomplete' });
      expect(stopped).toEqual([]);
      let settled = false;
      const closing = registration.cleanupRequesterMachineTerminals({ ...input, isCurrentInstallation: () => true }).then(result => { settled = true; return result; });
      await vi.waitFor(() => expect(releaseStop).toBeTypeOf('function'));
      expect(settled).toBe(false);
      expect(bob.ok && sessionManager.list().some(terminal => terminal.terminalId === bob.terminalId)).toBe(true);
      releaseStop!();
      await expect(closing).resolves.toEqual({ kind: 'settled' });
      expect(bob.ok && sessionManager.list().some(terminal => terminal.terminalId === bob.terminalId)).toBe(false);
      expect(cara.ok && sessionManager.list().some(terminal => terminal.terminalId === cara.terminalId)).toBe(true);
      expect(presentedSession.ok && sessionManager.list().some(terminal => terminal.terminalId === presentedSession.terminalId)).toBe(false);
      expect(held.ok && sessionManager.list().some(terminal => terminal.terminalId === held.terminalId)).toBe(true);
      expect(stopped).toEqual([provider.spawned[0]!.pty.pid, provider.spawned[2]!.pty.pid]);
    } finally { registration.dispose(); }
  });

  it('admits a standalone accepted Project shell and rejects guessed ids and next operations after revoke', async () => {
    const h = await finiteHarness({ waived: true, unrelatedOrganizations: true });
    try {
      const handlers = new Map<string, RpcHandler>();
      registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
        deps: { serverId: 'home', env: {}, workingDirectory: h.root, sessionManager: h.sessionManager,
          accountReadRuntime: async () => h.runtime, projectFiniteRuntime: async () => h.runtime } });
      const rpc = createMachineTerminalRpcIngress(handlers, h.ingress.verifyMachineAdmissionCurrent!);
      const workspace = { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: h.root };
      const ensured = await rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_ENSURE, { terminalKey: 'shell', workspace }, { rpcContext: h.ingress });
      expect(ensured).toMatchObject({ ok: true, reused: false });
      expect(h.post.mock.calls.filter(([url]) => String(url).endsWith('/project-rows/list')).map(([, body]) => body))
        .toEqual([{ kinds: ['workspace-ref'], serverId: 'home' }]);
      for (const [, body] of h.post.mock.calls.filter(([url]) => String(url).endsWith('/project-rows/read'))) {
        expect([
          { key: { kind: 'workspace-ref', serverId: 'home', id: 'accepted' } },
          { key: { kind: 'project-organization', serverId: 'home', projectKey: 'project' } },
        ]).toContainEqual(body);
      }
      if (!ensured || typeof ensured !== 'object' || !('terminalId' in ensured) || typeof ensured.terminalId !== 'string') throw new Error('Actual terminal missing');
      const terminalId = ensured.terminalId;
      const foreign = { ...h.ingress, machineAdmission: { ...h.ingress.machineAdmission!, actorAccountId: 'cara' } };
      for (const [method, request] of [
        [RPC_METHODS.DAEMON_TERMINAL_INPUT, { terminalId, data: 'guessed\n' }],
        [RPC_METHODS.DAEMON_TERMINAL_RESIZE, { terminalId, cols: 100, rows: 30 }],
        [RPC_METHODS.DAEMON_TERMINAL_CLOSE, { terminalId }],
      ] as const) await expect(handlers.get(method)!(request, foreign)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_ACK)!({ terminalId, ackedByteOffset: 0 }, foreign)).resolves.toMatchObject({ ok: false, code: 'terminal_forbidden' });
      for (const caller of [undefined, foreign,
        { ...h.ingress, machineAdmission: { ...h.ingress.machineAdmission!, installationId: 'replacement-installation' } },
      ]) {
        if (!caller) {
          await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)!({ terminalId, byteOffset: 0 }))
            .resolves.toMatchObject({ ok: false, code: 'terminal_forbidden' });
          await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_INPUT)!({ terminalId, event: { t: 'text', text: 'guessed' } }))
            .resolves.toMatchObject({ ok: false, code: 'terminal_forbidden' });
          continue;
        }
        await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)!({ terminalId, byteOffset: 0 }, caller)).resolves.toMatchObject({ ok: false, code: 'terminal_forbidden' });
        await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_INPUT)!({ terminalId, event: { t: 'text', text: 'guessed' } }, caller)).resolves.toMatchObject({ ok: false, code: 'terminal_forbidden' });
      }
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({}, foreign)).resolves.toMatchObject({ ok: true, terminals: [] });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'shell', workspace }, foreign)).resolves.toMatchObject({
        ok: false, errorCode: 'terminal_unavailable' });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'forged', workspace, requesterAccountId: 'owner' }, foreign)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_invalid_request' });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'other-home', workspace: { ...workspace, serverId: 'another-home' } }, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_cwd_denied' });
      h.post.mockResolvedValue({ status: 200, data: { status: 'listed', coverage: 'complete', rows: [{
        key: { kind: 'workspace-ref', serverId: 'home', id: 'accepted' }, revision: 2, content: null,
      }] } });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)!({ terminalId, byteOffset: 0 }, h.ingress)).resolves.toMatchObject({ ok: true });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({}, h.ingress)).resolves.toMatchObject({ ok: true, terminals: [{ terminalId }] });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({ workspace }, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_cwd_denied' });
      for (const method of [RPC_METHODS.DAEMON_TERMINAL_ENSURE, RPC_METHODS.DAEMON_TERMINAL_RESTART]) {
        await expect(handlers.get(method)!({ terminalKey: 'shell', workspace }, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_cwd_denied' });
      }
      h.retire();
      await expect(rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_INPUT, { terminalId, data: 'revoked\n' }, { rpcContext: h.ingress })).resolves.toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      await expect(rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_ENSURE, { terminalKey: 'shell', workspace }, { rpcContext: h.ingress })).resolves.toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      expect(h.provider.spawned).toHaveLength(1);
      expect(h.provider.spawned[0]!.pty.writes).toEqual([]);
    } finally { await h.dispose(); }
  });

  it('reuses retained target-platform home and root identity while rejecting sibling-prefix Project roots', async () => {
    for (const entry of [
      { platform: 'win32' as const, home: 'C:\\Users\\Alice', accepted: 'c:/users/alice/repo/', requested: 'C:\\Users\\Alice\\repo', sibling: 'C:\\Users\\Alice2\\repo', cwd: '~\\repo' },
      { platform: 'darwin' as const, home: '/Users/alice', accepted: '/Users/alice/repo/', requested: '/Users/alice/repo', sibling: '/Users/alice2/repo', cwd: '~/repo' },
    ]) {
      const h = await finiteHarness({ acceptedRoot: entry.accepted, unenriched: true });
      const handlers = new Map<string, RpcHandler>();
      const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
        deps: { env: { HOME: entry.home, USERPROFILE: entry.home }, platform: entry.platform, workingDirectory: entry.home,
          accessPolicy: { kind: 'restrictedRoots', roots: [entry.home] }, sessionManager: h.sessionManager,
          accountReadRuntime: async () => h.runtime, projectFiniteRuntime: async () => h.runtime } });
      try {
        const workspace = { serverId: 'home', workspaceId: 'accepted', machineId: 'machine', rootPath: entry.requested };
        const acceptedPath = authorizeFilesystemPath({ targetPath: entry.accepted, defaultDirectory: entry.home,
          accessPolicy: { kind: 'restrictedRoots', roots: [entry.home] }, platform: entry.platform });
        if (!acceptedPath.valid) throw new Error('Target-platform root must resolve');
        // These virtual OS roots cannot exercise current-byte preparation on a
        // Linux host. Existing retained custody exercises the path owner without
        // inventing a Project association for the legacy unenriched row.
        const retained = await h.sessionManager.ensure({ terminalKey: 'shell', cwd: acceptedPath.resolvedPath,
          custody: { serverId: 'home', requesterAccountId: 'owner', machineId: 'machine', installationId: 'installation',
            workspaceRefId: 'accepted', projectKey: 'accepted', rootPath: acceptedPath.resolvedPath } });
        expect(retained).toMatchObject({ ok: true });
        await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'shell', workspace, cwd: entry.cwd }, h.ingress)).resolves.toMatchObject({ ok: true });
        expect(h.sessionManager.list()[0]!.cwd.replace(/\\/g, '/').toLowerCase()).toBe(entry.requested.replace(/\\/g, '/').toLowerCase());
        expect(h.sessionManager.getCustody(h.sessionManager.list()[0]!.terminalId)?.projectKey).toBe('accepted');
        await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'sibling', workspace: { ...workspace, rootPath: entry.sibling } }, h.ingress)).resolves.toMatchObject({ ok: false, errorCode: 'terminal_cwd_denied' });
        expect(h.sessionManager.list()).toHaveLength(1);
      } finally { registration.dispose(); await h.dispose(); }
    }
  });

  async function finiteHarness(options: Readonly<{ setup?: boolean; waived?: boolean; setupWaived?: boolean; acceptedRootTrailingSlash?: boolean; acceptedRoot?: string; unenriched?: boolean; observeInteractiveStop?: boolean; machineComposition?: boolean; homeServerId?: string; daemonProfileId?: string; unrelatedOrganizations?: boolean }> = {}) {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'happier-finite-terminal-')));
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'web; echo untrusted', packageManager: 'yarn@1', scripts: { dev: 'echo selected' } }));
    if (options.setup) {
      await mkdir(join(root, '.happier'));
      await writeFile(join(root, '.happier/project.json'), JSON.stringify({ version: 1, workspace: { setup: [{ kind: 'command', command: 'echo setup' }] } }));
    }
    const workspace = { id: 'accepted', serverId: options.homeServerId ?? 'home', machineId: 'machine', rootPath: options.acceptedRoot ?? (options.acceptedRootTrailingSlash ? `${root}/` : root), createdAtMs: 1,
      ...(options.unenriched ? {} : { projectKey: 'project' }) };
    const profileId = options.daemonProfileId ?? 'home';
    const hostHomeServerIdentityId = options.daemonProfileId ? workspace.serverId : 'stable-home';
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url) => {
      const path = new URL(String(url)).pathname;
      return {
        status: 200,
        data: path === ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1
          ? createAccountEncryptionCurrentnessFixture({ version: 1, updatedAt: 1 })
          : { mode: 'plain', updatedAt: 1 },
      };
    });
    const post = vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
      if (String(url).endsWith('/project-trust/read')) return { status: 200, data: { status: 'absent' } };
      if (!String(url).includes(`${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/`)) throw new Error('unexpected network request');
      const key = { kind: 'workspace-ref', serverId: workspace.serverId, id: workspace.id };
      // Exact checkout reads use /read and census reads use /list; both answer from the same accepted row.
      return projectAccountRowsReadHttpResponse([
        { key, revision: 1, content: { t: 'plain', v: { key, value: workspace } } },
        ...Array.from({ length: options.unrelatedOrganizations ? 1024 : 0 }, (_, index) => {
          const key = { kind: 'project-organization', serverId: workspace.serverId, projectKey: `unrelated-${index}` };
          return { key, revision: 0, content: { t: 'plain', v: { key, value: {} } } };
        }),
      ], String(url), body);
    });
    const provider = new FakeInteractivePtyProvider();
    const probeProcessGroup = (groupId: number) => {
      const process = provider.spawned.find(entry => entry.pty.ownedProcessGroupId === groupId)?.pty;
      return process ? process.exited ? 'absent' as const : 'alive' as const : 'absent' as const;
    };
    let sessionManager = createTerminalPtySessionManager({ ptyProvider: provider, env: {}, platform: 'linux',
      // The fake forkpty and OS group probe must agree about actual exit;
      // a relay pid or callback alone cannot prove finite tree settlement.
      probeProcessGroup, stopProcessTree: async ({ pid }) => {
      if (options.observeInteractiveStop) provider.spawned.find(entry => entry.pty.pid === pid)!.pty.exit(0);
    },
      config: { bufferMaxBytes: 1000, bufferMaxEvents: 10,
        urlParseBufferLimit: 1000, maxWriteChunkBytes: 1000, defaultCols: 80, defaultRows: 24 } });
    const operationRuntime = createHostActionOperationRuntime({ serverId: profileId, machineId: 'machine',
      custodyBinding: { serverId: options.daemonProfileId ? workspace.serverId : profileId, installationId: 'installation' },
      resolveAccountId: async () => 'owner', generateOperationId: () => 'operation' });
    const preference = createWorkspaceExecutionConfigClientV1({ mode: 'plain', material: null, isCurrent: () => true,
      randomBytes: length => new Uint8Array(length), transport: {
        read: async () => ({ status: 'absent' }), mutate: async () => { throw new Error('read only'); },
      } });
    const admissionDrain = createDaemonAdmissionDrain();
    // The HTTP boundary accepts this Account token; production credential
    // decoding and automation provenance remain real, with no human ceiling.
    const token = options.machineComposition
      ? `e30.${Buffer.from(JSON.stringify({ sub: 'owner', tokenEpoch: 1,
        provenance: AuthTokenProvenanceSchema.parse({ v: 1, kind: 'terminal', authority: 'account_automation' }) })).toString('base64url')}.signature`
      : `requester:${root}`;
    const runtime = {
      serverId: profileId, machineId: 'machine', accountId: 'owner', credentials: { token, encryption: null,
        ...(options.machineComposition ? { credentialProvenance: 'stored_session' as const } : {}) }, serverHttpBaseUrl: 'https://home.example',
      operationRuntime, terminalSessions: sessionManager,
      resolveHostHomeServerIdentityId: async () => hostHomeServerIdentityId,
      workerAdmission: createProjectWorkerAdmission({ machineId: 'machine', admissionDrain,
        readPolicy: async () => ({ status: 'ready', policy: { accepting: true, runAtMost: null }, source: 'stored', metadataVersion: 1 }) }),
      resolveWorkspaceExecutionConfig: async () => preference,
      nativeIo: { resolveTool: async tool => ({ executablePath: `/managed/${tool}`, version: '1' }) },
      environmentIo: createProjectNativeToolchainIoForHost({ resolveTool: async () => null }),
      platform: 'linux', arch: 'x64', hostEnvironment: {}, successHomeDir: join(root, 'success'),
    } satisfies ProjectFiniteActionRuntime & { operationRuntime: typeof operationRuntime };
    // Home withdrawal refuses the next RPC without retiring installed Account credentials.
    const current = { machineAdmission: true, accountCredentials: true };
    const ingress: RpcHandlerContext = { signal: new AbortController().signal, transportRequestId: 'mounted-request', callerAuthority: 'present_user',
      machineAdmission: { actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'machine', installationId: 'installation', role: 'manage', encryptionMode: 'plain' },
      verifyMachineAdmissionCurrent: async () => current.machineAdmission };
    const handlers = new Map<string, RpcHandler>();
    const actionsSettingsProvider = { getActionsSettings: () => normalizeActionsSettingsV1({ v: 1, actions: {},
      approvalWaivedSurfaces: { ...(options.waived ? { 'projects.script.run': ['api'] } : {}),
        ...(options.setupWaived ? { 'projects.prepare': ['api'] } : {}) } }) };
    if (options.machineComposition) {
      // PTY spawning and process-group liveness are the native OS boundary.
      vi.spyOn(ptyBoundary, 'createNodePtyProvider').mockReturnValue(provider);
      vi.spyOn(processBoundary, 'probeProcessGroupLiveness').mockImplementation(probeProcessGroup);
      vi.spyOn(processTerminationBoundary, 'terminateProcessTree').mockImplementation(async ({ pid }) => {
        provider.spawned.find(entry => entry.pty.pid === pid)?.pty.exit(0);
      });
    }
    // This in-memory transport erases callback generics only; admission,
    // composition, preparation and operation settlement remain real.
    const registrar = { registerHandler(method: string, handler: RpcHandler) { handlers.set(method, handler); } };
    const registration = options.machineComposition ? registerMachineRpcHandlers({
      rpcHandlerManager: registrar as unknown as RpcHandlerManager,
      handlers: { spawnSession: async () => ({ type: 'error', errorCode: 'UNEXPECTED', errorMessage: 'not installed' }),
        stopSession: async () => true, requestShutdown() {} },
      deps: { currentMachineId: 'machine', currentServerId: profileId, workingDirectory: root,
        resolveHostHomeServerIdentityId: async () => hostHomeServerIdentityId,
        actionOperations: operationRuntime, actionsSettingsProvider,
        accountReadRuntime: async () => runtime,
        createProjectFiniteRuntime: async ports => ({ ...runtime, ...ports }),
      },
    }) : registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(method, handler) { handlers.set(method, handler); } },
      deps: { ...(options.daemonProfileId ? { serverId: options.daemonProfileId } : {}),
        resolveHostHomeServerIdentityId: async () => hostHomeServerIdentityId,
        env: {}, workingDirectory: root, sessionManager, admissionDrain, accountReadRuntime: async () => runtime, projectFiniteRuntime: async () => runtime,
        projectScriptExecutor: (boundRuntime, context) => createCliActionExecutorHarness({ token: runtime.credentials.token, credentials: runtime.credentials, mode: 'plain', ctx: null,
          isCredentialCurrent: async () => current.accountCredentials,
          sessionId: 'cli-global', serverId: runtime.serverId, serverHttpBaseUrl: runtime.serverHttpBaseUrl,
          ...(options.daemonProfileId ? { serverIdentityId: hostHomeServerIdentityId } : {}),
          actionsSettingsProvider,
        }, { projectAction: createProjectFiniteAction({ ...boundRuntime,
          requesterIdentity: boundRuntime.requesterIdentity ?? selectHostRequesterExecutionIdentity({ rpcContext: context,
            hostHomeServerIdentityId }) }, context) }).executor,
      } });
    if ('getFiniteTerminalSessions' in registration) sessionManager = registration.getFiniteTerminalSessions();
    const automationIngress = { ...ingress, callerAuthority: 'account_automation' as const };
    // The id the launcher offers for this Project's dev script.
    const devScriptId = createProjectServiceDeclarationTargetIdV1(workspace,
      { kind: 'native', source: { kind: 'native', tool: 'package_script', file: 'package.json', target: 'dev' } });
    const invoke = (method: string = RPC_METHODS.DAEMON_TERMINAL_ENSURE, cwd = root, context: RpcHandlerContext = automationIngress,
      runTargetId = devScriptId) => handlers.get(method)!({
      terminalKey: 'mounted', cwd, launch: { kind: 'package_script', runTargetId },
    }, context);
    return { root, devScriptId, ingress, invoke, handlers, provider, sessionManager, operationRuntime, runtime, admissionDrain, get, post, retire: () => { current.machineAdmission = false; },
      dispose: async () => { await registration.dispose(); vi.restoreAllMocks(); await rm(root, { recursive: true, force: true }); } };
  }

  it('mounts accepted finite work after drain closes and retains bytes after nonzero exit', async () => {
    const h = await finiteHarness({ waived: true, acceptedRootTrailingSlash: true });
    const unsubscribe = h.operationRuntime.store.subscribe(() => {
      const progress = h.operationRuntime.store.get({ accountId: 'owner', machineId: 'machine' }, 'operation')?.progress;
      if (progress?.kind === 'phase' && progress.phase === 'preparing') h.admissionDrain.beginUnusedStopDrain();
    });
    try {
      const ensured = await h.invoke();
      expect(ensured).toMatchObject({ ok: true, terminalId: expect.any(String), reused: false });
      expect(h.admissionDrain.isQuiescing()).toBe(true);
      expect(h.provider.spawned).toHaveLength(1);
      expect(h.provider.spawned[0]!.params).toMatchObject({ file: '/managed/yarn', args: ['run', 'dev'], options: { cwd: h.root } });
      expect(h.provider.spawned[0]!.pty.writes).toEqual([]);
      const snapshot = h.operationRuntime.store.get({ accountId: 'owner', machineId: 'machine' }, 'operation');
      expect(snapshot).toMatchObject({ state: 'running', domainRef: { kind: 'projectCommand', workspaceRefId: 'accepted', terminalId: expect.any(String) } });
      if (snapshot?.domainRef?.kind !== 'projectCommand' || !snapshot.domainRef.terminalId) throw new Error('actual terminal missing');
      expect(h.sessionManager.getCustody(snapshot.domainRef.terminalId)).toMatchObject({
        serverId: 'home', requesterAccountId: 'owner', machineId: 'machine', installationId: 'installation',
        workspaceRefId: 'accepted', projectKey: 'project', rootPath: `${h.root}/`,
      });
      h.provider.spawned[0]!.pty.emitBytes(Buffer.from('finite output', 'utf8'));
      expect(await h.sessionManager.ensure({ terminalKey: 'competing', cwd: h.root })).toMatchObject({ ok: true });
      expect(h.sessionManager.isFiniteHeld(snapshot.domainRef.terminalId)).toBe(true);
      h.provider.spawned[0]!.pty.exit(7);
      expect(await h.operationRuntime.runner.waitForTerminal({ accountId: 'owner', machineId: 'machine' }, 'operation')).toMatchObject({ state: 'failed', domainRef: { terminalId: snapshot.domainRef.terminalId } });
      const read = await h.sessionManager.readByteStream({ terminalId: snapshot.domainRef.terminalId, byteOffset: 0, maxBytes: 1000, maxFrames: 10 });
      expect(read).toMatchObject({ ok: true });
      if (!read.ok) throw new Error(read.code);
      const bytes = read.frames.filter((frame): frame is TerminalStreamBytesFrame => frame.t === 'bytes');
      expect(Buffer.concat(bytes.map(frame => Buffer.from(decodeTerminalStreamBytesFrame(frame)))).toString('utf8')).toBe('finite output');
    } finally { unsubscribe(); await h.dispose(); }
  });

  it('lets the requester Session read retained finite and interactive output while refusing foreign custody', async () => {
    const h = await finiteHarness({ waived: true });
    let admissionPredicate: string | undefined;
    const rpc = createMachineTerminalRpcIngress(h.handlers, async () => true, (message, data) => {
      if (message !== '[RPC] Request completed' || !data || typeof data !== 'object') return;
      const predicate: unknown = Reflect.get(data, 'admissionPredicate');
      admissionPredicate = typeof predicate === 'string' ? predicate : undefined;
    });
    const admission = h.ingress.machineAdmission!;
    const origin = { v: 1, caller: { kind: 'session', sessionId: 'requester-session', starterDepth: 0, turnDepth: 0 },
      sourceTurnId: 'turn', callerPermissionMode: null, requestId: 'output-read' } satisfies NonNullable<RpcHandlerContext['sessionActionOrigin']>;
    const outputEnvelope = ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId: origin.requestId,
      target: { kind: 'machine', machineId: admission.machineId }, input: {
        serverId: 'home', machineId: admission.machineId, operationId: 'operation', byteOffset: 0,
      } });
    // Home admission is the transport boundary. Use its bound Action proof,
    // rather than attaching an untrusted Session-origin field to a raw RPC.
    const outputAuthorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-admitted-output', binding: {
      accountId: admission.actorAccountId, custodianAccountId: admission.custodianAccountId,
      authentication: { kind: 'account', tokenEpoch: 1 }, serverIdentityId: 'stable-home',
      machineId: admission.machineId, installationId: admission.installationId, actionId: 'projects.execution.output.read',
      requestId: origin.requestId, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(outputEnvelope),
      target: outputEnvelope.target, sessionActionOrigin: origin,
      sessionActionSource: { machineId: 'source-machine', installationId: 'source-installation' },
    } });
    // REPLAY11 shape: the Session's Account-credential request is admitted by the installed Machine RPC owner
    // (callerClass machine_custodian) and reaches the terminal handler.
    const asRequester = (method: string, params: unknown, sessionOrigin = false,
      machineAdmission = admission) => rpc.handleRequest({ method: `machine:${method}`, params,
      machineAdmission, callerAuthority: 'account_automation', ...(sessionOrigin ? { sessionActionOrigin: origin,
        callerInputAuthorization: outputAuthorization } : {}) });
    // Installed handler with the host-stamped Session origin and retained custody.
    const asSessionHandler = (method: string, params: unknown, machineAdmission: RpcHandlerContext['machineAdmission'] | null = admission) =>
      h.handlers.get(method)!(params, { signal: new AbortController().signal, callerAuthority: 'account_automation',
        sessionActionOrigin: origin, verifyMachineAdmissionCurrent: async () => true, ...(machineAdmission ? { machineAdmission } : {}) });
    const text = (response: unknown) => {
      const parsed = TerminalStreamReadResponseSchema.parse(response);
      if (!parsed.ok) throw new Error(parsed.code);
      return Buffer.concat(parsed.frames.filter((frame): frame is TerminalStreamBytesFrame => frame.t === 'bytes')
        .map(frame => Buffer.from(decodeTerminalStreamBytesFrame(frame)))).toString('utf8');
    };
    try {
      const ran = await h.invoke();
      expect(ran).toMatchObject({ ok: true, terminalId: expect.any(String) });
      if (!ran || typeof ran !== 'object' || !('terminalId' in ran) || typeof ran.terminalId !== 'string') throw new Error('finite run did not attach');
      const terminalId = ran.terminalId;
      h.provider.spawned[0]!.pty.emitBytes(Buffer.from('script output', 'utf8'));
      h.provider.spawned[0]!.pty.exit(0);
      expect(await h.operationRuntime.runner.waitForTerminal({ accountId: 'owner', machineId: 'machine' }, 'operation'))
        .toMatchObject({ state: 'succeeded', domainRef: { terminalId } });
      const read = { terminalId, byteOffset: 0, maxBytes: 1000, maxFrames: 10 };
      // (a) The requester reads its own admitted finite output after exit 0, through the installed path and as a Session origin.
      const own = await asRequester(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, read);
      expect(own).toMatchObject({ ok: true, terminalId });
      expect(text(own)).toBe('script output');
      // Signed Session transport stamps this origin before installed admission.
      // Reading retained output must not require a new native execution identity.
      const signedRead = await asRequester(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, read, true);
      expect(signedRead, admissionPredicate).toMatchObject({ ok: true, terminalId });
      expect(text(signedRead)).toBe('script output');
      await expect(asRequester(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, read, true,
        { ...admission, actorAccountId: 'recipient', role: 'use' }))
        .resolves.toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      expect(text(await asSessionHandler(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, read))).toBe('script output');
      // (b) Other people stay refused by the retained custody: another Account (Team member / Machine Use),
      // a foreign installation, and a caller without Machine admission (link recipient).
      for (const foreign of [{ ...admission, actorAccountId: 'recipient', role: 'use' as const },
        { ...admission, installationId: 'previous-installation' }, null]) {
        await expect(asSessionHandler(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, read, foreign))
          .resolves.toMatchObject({ ok: false, code: 'terminal_forbidden' });
      }
      const custody = h.sessionManager.getCustody(terminalId)!;
      const prior = await h.sessionManager.ensure({ terminalKey: 'prior-installation', cwd: h.root, holdUntilExit: true,
        custody: { ...custody, installationId: 'previous-installation' }, launchProcess: { file: '/managed/tool', args: [] } });
      if (!prior.ok) throw new Error('prior-installation fixture did not open');
      await expect(asRequester(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, { ...read, terminalId: prior.terminalId }))
        .resolves.toMatchObject({ ok: false, code: 'terminal_forbidden' });
      // (c) The admitted owner also reads its own interactive terminal. Agent
      // provenance does not impose a second person-only admission floor.
      const shell = await h.sessionManager.ensure({ terminalKey: 'interactive', cwd: custody.rootPath, custody });
      if (!shell.ok) throw new Error('interactive fixture did not open');
      await expect(asRequester(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, { ...read, terminalId: shell.terminalId }))
        .resolves.toMatchObject({ ok: true, terminalId: shell.terminalId });
      await expect(asRequester(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES, { ...read, terminalId: shell.terminalId }, true))
        .resolves.toMatchObject({ ok: true, terminalId: shell.terminalId });
      expect(h.sessionManager.list().some(entry => entry.terminalId === terminalId)).toBe(true);
    } finally {
      for (const { pty } of h.provider.spawned) if (!pty.exited) pty.exit(0);
      await h.dispose();
    }
  });

  it('lets the requester read its finite Run output when the Run addressed the portable Home id of the daemon profile', async () => {
    // REPLAY13 shape: the daemon's terminal owner is bound to its saved profile id, while the
    // Agent's projects.script.run addresses the accepted checkout by the portable Home id.
    const scope = createEnvKeyScope(['HAPPIER_HOME_DIR', 'HAPPIER_ACTIVE_SERVER_ID']);
    await withTempDir('terminal-finite-portable-home-', async home => {
      const profileId = 'terminal-finite-profile';
      const homeId = 'srv_terminalFiniteHome';
      scope.patch({ HAPPIER_HOME_DIR: home, HAPPIER_ACTIVE_SERVER_ID: profileId });
      reloadConfiguration();
      const h = await finiteHarness({ waived: true, homeServerId: homeId, daemonProfileId: profileId });
      const serverUrl = h.runtime.serverHttpBaseUrl;
      await updateSettings(settings => ({ ...settings, activeServerId: profileId, servers: { [profileId]: {
        id: profileId, name: 'Terminal Home', serverUrl, webappUrl: serverUrl, createdAt: 1, updatedAt: 1, lastUsedAt: 1,
        homeConnectionDescriptorAuthority: 'exact', homeConnectionDescriptor: HomeConnectionDescriptorV1Schema.parse({
          v: 1, homeServerIdentityId: homeId, canonicalServerUrl: serverUrl, revision: 1, endpoints: [{ kind: 'https', url: serverUrl }],
        }),
      } } }));
      const rpc = createMachineTerminalRpcIngress(h.handlers, async () => true);
      const admission = h.ingress.machineAdmission!;
      const asRequester = (params: unknown, machineAdmission: RpcHandlerContext['machineAdmission'] = admission) =>
        rpc.handleRequest({ method: `machine:${RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES}`, params,
          machineAdmission, callerAuthority: 'account_automation' });
      try {
        const ran = await h.invoke();
        expect(ran, describeTerminalEnsureRefusal(ran)).toMatchObject({ ok: true, terminalId: expect.any(String) });
        if (!ran || typeof ran !== 'object' || !('terminalId' in ran) || typeof ran.terminalId !== 'string') throw new Error('finite run did not attach');
        const terminalId = ran.terminalId;
        h.provider.spawned[0]!.pty.emitBytes(Buffer.from('cap-b-ok', 'utf8'));
        h.provider.spawned[0]!.pty.exit(0);
        expect(await h.operationRuntime.runner.waitForTerminal({ accountId: 'owner', machineId: 'machine' }, 'operation'))
          .toMatchObject({ state: 'succeeded', domainRef: { terminalId } });
        const read = { terminalId, byteOffset: 0, maxBytes: 1000, maxFrames: 10 };
        const own = TerminalStreamReadResponseSchema.parse(await asRequester(read));
        if (!own.ok) throw new Error(own.code);
        expect(Buffer.concat(own.frames.filter((frame): frame is TerminalStreamBytesFrame => frame.t === 'bytes')
          .map(frame => Buffer.from(decodeTerminalStreamBytesFrame(frame)))).toString('utf8')).toBe('cap-b-ok');
        // Another Account, a foreign installation and a caller without Machine admission
        // stay refused by the same retained custody at the terminal owner.
        for (const foreign of [{ ...admission, actorAccountId: 'recipient', role: 'use' as const },
          { ...admission, installationId: 'previous-installation' }, undefined]) {
          await expect(h.handlers.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)!(read, { signal: new AbortController().signal,
            callerAuthority: 'account_automation', ...(foreign ? { machineAdmission: foreign } : {}) }))
            .resolves.toMatchObject({ ok: false, code: 'terminal_forbidden' });
        }
      } finally {
        for (const { pty } of h.provider.spawned) if (!pty.exited) pty.exit(0);
        await h.dispose();
        scope.restore(); reloadConfiguration();
      }
    });
  });

  it('does not turn an invocation waiver into setup consent or infer a Project from an enclosing cwd', async () => {
    const h = await finiteHarness({ waived: true, setup: true });
    const rpc = createMachineTerminalRpcIngress(h.handlers, h.ingress.verifyMachineAdmissionCurrent!);
    try {
      // The mounted RPC waits for the real script attachment while D18 keeps
      // the original operation/reservation available to the human review UI.
      const review = new Promise<void>(resolve => {
        const unsubscribe = h.operationRuntime.store.subscribe(() => {
          if (h.operationRuntime.store.get({ accountId: 'owner', machineId: 'machine' }, 'operation')?.setupReview) {
            unsubscribe();
            resolve();
          }
        });
        onTestFinished(unsubscribe);
      });
      const pending: Promise<unknown> = h.invoke();
      const first = await Promise.race([
        review.then(() => ({ stage: 'setup_review' as const })),
        pending.then(result => ({ stage: 'terminal_response' as const, result })),
      ]);
      const refusal = first.stage === 'terminal_response' ? describeTerminalEnsureRefusal(first.result) : undefined;
      expect(first.stage, refusal).toBe('setup_review');
      expect(h.operationRuntime.store.get({ accountId: 'owner', machineId: 'machine' }, 'operation')).toMatchObject({
        state: 'accepted', setupReview: { code: 'project_setup_consent_required' },
      });
      expect(h.provider.spawned).toHaveLength(0);
      h.operationRuntime.runner.cancel({ accountId: 'owner', machineId: 'machine' }, 'operation');
      await expect(pending).resolves.toMatchObject({ ok: false, error: 'cancelled' });
      await mkdir(join(h.root, 'nested'));
      await expect(h.invoke(RPC_METHODS.DAEMON_TERMINAL_RESTART, join(h.root, 'nested'))).resolves.toMatchObject({ ok: false, error: 'native_target_missing' });
      expect(h.provider.spawned).toHaveLength(0);
      await expect(h.invoke(RPC_METHODS.DAEMON_TERMINAL_ENSURE, h.root, { ...h.ingress, machineAdmission: { ...h.ingress.machineAdmission!, actorAccountId: 'teammate' } })).resolves.toMatchObject({ ok: false, error: 'project_requester_credentials_unavailable' });
      h.retire();
      await expect(rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_ENSURE, {
        terminalKey: 'mounted', cwd: h.root, launch: { kind: 'package_script', runTargetId: h.devScriptId },
      }, { rpcContext: { ...h.ingress, callerAuthority: 'account_automation' } })).resolves.toMatchObject({ errorCode: RPC_ERROR_CODES.FORBIDDEN });
      expect(h.provider.spawned).toHaveLength(0);
    } finally { await h.dispose(); }
  });

  it.each(['the Project folder', 'a package inside the Project'] as const)('runs the script the launcher offers for %s', async place => {
    const h = await finiteHarness({ waived: true });
    try {
      const cwd = place === 'the Project folder' ? h.root : join(h.root, 'apps', 'web');
      if (cwd !== h.root) {
        await mkdir(cwd, { recursive: true });
        await writeFile(join(cwd, 'package.json'), JSON.stringify({ name: 'site', scripts: { dev: 'echo selected' } }));
      }
      // The launcher names an accepted Project's scripts by their declaration, never by package name.
      const offered = (await discoverLocalServiceRunTargets({ roots: [h.root], acceptedWorkspaceRefs: [{ id: 'accepted', serverId: 'home',
        machineId: 'machine', rootPath: h.root, createdAtMs: 1, projectKey: 'project' }] })).targets.find(target => target.cwd === cwd);
      if (!offered) throw new Error('The launcher offers no script here');
      await expect(h.invoke(undefined, cwd, undefined, offered.id)).resolves.toMatchObject({ ok: true, terminalId: expect.any(String) });
      expect(h.provider.spawned).toHaveLength(1);
      expect(h.provider.spawned[0]!.params).toMatchObject({ file: '/managed/yarn', args: ['run', 'dev'], options: { cwd } });
    } finally { await h.dispose(); }
  });
  it('refuses an offered script once its package no longer has it, and one offered for another Project', async () => {
    const h = await finiteHarness({ waived: true });
    try {
      const offeredFor = async (id: string) => (await discoverLocalServiceRunTargets({ roots: [h.root], acceptedWorkspaceRefs: [{ id, serverId: 'home',
        machineId: 'machine', rootPath: h.root, createdAtMs: 1, projectKey: 'project' }] })).targets[0]!.id;
      await expect(h.invoke(undefined, undefined, undefined, await offeredFor('another'))).resolves.toMatchObject({ ok: false, error: 'native_target_missing' });
      const offered = await offeredFor('accepted');
      await writeFile(join(h.root, 'package.json'), JSON.stringify({ name: 'web; echo untrusted', packageManager: 'yarn@1', scripts: { start: 'echo other' } }));
      await expect(h.invoke(undefined, undefined, undefined, offered)).resolves.toMatchObject({ ok: false, error: 'native_target_missing' });
      expect(h.provider.spawned).toHaveLength(0);
    } finally { await h.dispose(); }
  });
  it('retains the canonical default invocation approval on raw package-script RPC', async () => {
    const h = await finiteHarness();
    try {
      await expect(h.invoke()).resolves.toMatchObject({ ok: false, errorCode: 'terminal_invalid_request', error: 'approvals_not_supported' });
      expect(h.provider.spawned).toHaveLength(0);
      expect(h.runtime.workerAdmission.dependencies()).toEqual([]);
    } finally { await h.dispose(); }
  });
  it('spends an admitted open only on its exact reviewed package script, Machine and requester', async () => {
    const h = await finiteHarness();
    const runTargetId = h.devScriptId;
    const reviewedPort = (input: Record<string, unknown>) => {
      const execute = vi.fn(async () => ({ ok: false as const, errorCode: 'reviewed_child_spent', error: 'reviewed_child_spent' }));
      const port = createHostReviewedChildPortV1({ actionId: 'machines.terminal.open', input, context: {}, reviewAdmitted: true,
        plan: { children: [{ ...MACHINE_TERMINAL_PACKAGE_SCRIPT_CHILD_V1 }] }, execute });
      return { execute, port };
    };
    const parent = { serverId: 'home', machineId: 'machine', terminalKey: 'mounted', cwd: h.root, launch: { kind: 'package_script', runTargetId } };
    const withPort = (port: HostReviewedChildPortV1, machineAdmission = h.ingress.machineAdmission!): RpcHandlerContext => ({
      ...h.ingress, callerAuthority: 'account_automation', machineAdmission, localActionContext: { hostReviewedChild: port } });
    try {
      // The exact reviewed launch spends the parent's child port instead of a second admission.
      const exact = reviewedPort(parent);
      await expect(h.invoke(undefined, undefined, withPort(exact.port))).resolves.toMatchObject({ ok: false, error: 'reviewed_child_spent' });
      expect(exact.execute).toHaveBeenCalledTimes(1);
      expect(exact.execute.mock.calls[0]).toMatchObject([{ selection: { kind: 'native', source: { tool: 'package_script', target: 'dev' } } },
        expect.anything(), 'projects.script.run']);
      // Another script, another Machine or another requester never spends the reviewed child.
      for (const mismatch of [{ ...parent, launch: { kind: 'package_script', runTargetId: 'another-script' } },
        { ...parent, machineId: 'other-machine' }]) {
        const refused = reviewedPort(mismatch);
        await expect(h.invoke(undefined, undefined, withPort(refused.port))).resolves.toMatchObject({ ok: false, error: 'target_mismatch' });
        expect(refused.execute).not.toHaveBeenCalled();
      }
      const foreign = reviewedPort(parent);
      await expect(h.invoke(undefined, undefined, withPort(foreign.port, { ...h.ingress.machineAdmission!, actorAccountId: 'teammate' })))
        .resolves.toMatchObject({ ok: false, error: 'project_requester_credentials_unavailable' });
      expect(foreign.execute).not.toHaveBeenCalled();
      expect(h.provider.spawned).toHaveLength(0);
    } finally { await h.dispose(); }
  });
  it('runs the script of an open that needed no question through that open, without deciding the script again', async () => {
    const h = await finiteHarness();
    const execute = vi.fn(async () => ({ ok: false as const, errorCode: 'prepared_child_spent', error: 'prepared_child_spent' }));
    const port = createHostReviewedChildPortV1({ actionId: 'machines.terminal.open', context: {},
      input: { serverId: 'home', machineId: 'machine', terminalKey: 'mounted', cwd: h.root,
        launch: { kind: 'package_script', runTargetId: h.devScriptId } },
      plan: { children: [{ ...MACHINE_TERMINAL_PACKAGE_SCRIPT_CHILD_V1 }] }, execute });
    try {
      await expect(h.invoke(undefined, undefined, { ...h.ingress, callerAuthority: 'account_automation',
        localActionContext: { hostReviewedChild: port } })).resolves.toMatchObject({ ok: false, error: 'prepared_child_spent' });
      expect(execute).toHaveBeenCalledTimes(1);
      expect(execute.mock.calls[0]).toMatchObject([{ selection: { kind: 'native', source: { tool: 'package_script', target: 'dev' } } },
        expect.anything(), 'projects.script.run']);
      expect(h.provider.spawned).toHaveLength(0);
    } finally { await h.dispose(); }
  });
  it('names the reason in the daemon log when a package script is refused', async () => {
    const h = await finiteHarness();
    try {
      const refusedReason = async (request: Record<string, unknown>) => {
        const logger = vi.fn();
        const rpc = new RpcHandlerManager({ scopePrefix: 'machine', localMachineId: 'machine', encryptionMode: 'plain', logger,
          authorizeRequest: async () => ({ ok: true as const }) });
        rpc.registerHandler(RPC_METHODS.DAEMON_TERMINAL_ENSURE, h.handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!);
        const result = await rpc.invokeLocal(RPC_METHODS.DAEMON_TERMINAL_ENSURE, { terminalKey: 'mounted', cwd: h.root, ...request },
          { rpcContext: { ...h.ingress, callerAuthority: 'account_automation' } });
        const [, logged] = logger.mock.calls.find(([message]) => message === '[RPC] Request completed')!;
        expect(logged).toMatchObject({ errorCode: 'terminal_invalid_request' });
        return { result, logged };
      };
      const script = await refusedReason({ launch: { kind: 'package_script', runTargetId: 'web; echo untrusted:dev' } });
      expect(script.result).toMatchObject({ ok: false, error: 'native_target_missing' });
      expect(script.logged).toMatchObject({ causeCode: 'native_target_missing' });
    } finally { await h.dispose(); }
  });
  it('refuses package-script execution without authenticated finite Project admission', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'happier-script-terminal-')));
    const cwd = join(root, 'web');
    await mkdir(cwd);
    await writeFile(join(root, 'pnpm-lock.yaml'), '');
    await writeFile(join(root, 'pnpm-workspace.yaml'), 'packages: []\n');
    await writeFile(join(cwd, 'package.json'), JSON.stringify({ name: 'web; echo untrusted', scripts: { dev: 'vite', 'dev; echo injected': 'evil' } }));
    try {
      for (const platform of ['linux', 'win32'] as const) {
        const provider = new FakeInteractivePtyProvider();
        const env = { SHELL: '/bin/bash', ComSpec: 'cmd.exe' };
        const sessionManager = createTerminalPtySessionManager({ ptyProvider: provider, env, platform,
          config: { bufferMaxBytes: 1000, bufferMaxEvents: 10,
            urlParseBufferLimit: 1000, maxWriteChunkBytes: 1000, defaultCols: 80, defaultRows: 24 } });
        const registered = new Map<string, RpcHandler>();
        registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler: (method: string, handler: (params: unknown) => Promise<unknown>) => registered.set(method, handler) } as unknown as RpcHandlerManager,
          deps: { env, platform, workingDirectory: root, sessionManager } });
        const ensure = registered.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!;
        try {
          // Like every other Ensure launch, an unadmitted caller is refused by the requester identity owner first.
          const unadmitted = { ok: false, errorCode: 'terminal_unavailable', error: 'agent_isolation_unavailable' };
          await expect(ensure({ terminalKey: 'script', cwd, launch: { kind: 'package_script', runTargetId: 'web; echo untrusted:dev' } })).resolves.toMatchObject(unadmitted);
          await expect(ensure({ terminalKey: 'malicious', cwd, launch: { kind: 'package_script', runTargetId: 'web; echo untrusted:dev; echo injected' } })).resolves.toMatchObject(unadmitted);
          expect(provider.spawned).toHaveLength(0);
        } finally { sessionManager.dispose(); }
      }
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('normalizes a 0.2 startup command through the shared typed PTY owner without changing plain shells', async () => {
    const provider = new FakeInteractivePtyProvider();
    const sessionManager = createTerminalPtySessionManager({ ptyProvider: provider, env: { SHELL: '/bin/bash' },
      config: { bufferMaxBytes: 1000, bufferMaxEvents: 10,
        urlParseBufferLimit: 1000, maxWriteChunkBytes: 1000, defaultCols: 80, defaultRows: 24 } });
    const handlers = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({ rpcHandlerManager: { registerHandler(method, handler) {
      handlers.set(method, handler);
    } }, deps: { env: {}, sessionManager } });
    try {
      expect(registration.getSessionManager()).toBe(sessionManager);
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'legacy', initialCommand: 'echo literal' }, ownerIngress())).resolves.toMatchObject({ ok: true });
      expect(provider.spawned[0]!.pty.writes).toEqual(['echo literal\n']);
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'interactive' }, ownerIngress())).resolves.toMatchObject({ ok: true });
      expect(provider.spawned[1]!.pty.writes).toEqual([]);
      expect(registration.getSessionManager().list()).toHaveLength(2);
    } finally { registration.dispose(); }
  });
  it('lists existing terminals through the owner, rejects unknown input, and narrows restricted sessions', async () => {
    const provider = new FakeInteractivePtyProvider();
    const sessionManager = createTerminalPtySessionManager({ ptyProvider: provider, env: { SHELL: '/bin/bash' },
      stopProcessTree: async ({ pid }) => { provider.spawned.find(entry => entry.pty.pid === pid)?.pty.exit(0); },
      probeProcessGroup: groupId => provider.spawned.find(entry => entry.pty.pid === groupId)?.pty.exited ? 'absent' : 'alive',
      config: { bufferMaxBytes: 1000, bufferMaxEvents: 10,
        urlParseBufferLimit: 1000, maxWriteChunkBytes: 1000, defaultCols: 80, defaultRows: 24 } });
    const custody = { kind: 'session' as const, serverId: 'home', requesterAccountId: 'owner',
      machineId: 'machine', installationId: 'installation' };
    await sessionManager.ensure({ terminalKey: 'one', cwd: '/one', sessionId: 'session-one',
      custody: { ...custody, sessionId: 'session-one', rootPath: '/one' } });
    await sessionManager.ensure({ terminalKey: 'two', cwd: '/two', sessionId: 'session-two',
      custody: { ...custody, sessionId: 'session-two', rootPath: '/two' } });
    let restart: RpcHandler | undefined;
    const register = (requiredSessionId?: string) => {
      const registered = new Map<string, RpcHandler>();
      registerMachineTerminalRpcHandlers({ rpcHandlerManager: {
        registerHandler: (method: string, handler: (params: unknown) => Promise<unknown>) => registered.set(method, handler),
      } as unknown as RpcHandlerManager, deps: { env: {}, sessionManager, requiredSessionId } });
      restart = registered.get(RPC_METHODS.DAEMON_TERMINAL_RESTART);
      return registered.get('daemon.terminal.list');
    };
    try {
      const list = register();
      expect(list).toBeDefined();
      await expect(list!({}, ownerIngress())).resolves.toEqual({ ok: true, terminals: sessionManager.list() });
      const originalTerminalId = sessionManager.list().find((terminal) => terminal.terminalKey === 'one')?.terminalId;
      register('session-one');
      await expect(restart!({ terminalKey: 'one' }, ownerIngress('session-one'))).resolves.toMatchObject({ ok: true });
      expect(sessionManager.list().find((terminal) => terminal.terminalKey === 'one')?.terminalId).not.toBe(originalTerminalId);
      await expect(register('session-one')!({}, ownerIngress('session-one'))).resolves.toMatchObject({ ok: true, terminals: expect.arrayContaining([
        expect.objectContaining({ terminalKey: 'one', sessionId: 'session-one' }),
      ]) });
      await expect(list!({ sessionId: 'session-two' }, ownerIngress())).resolves.toMatchObject({ ok: false, errorCode: 'terminal_invalid_request' });
      await expect(register('session-one')!({}, ownerIngress('session-one'))).resolves.toEqual({ ok: true, terminals: sessionManager.list().filter((terminal) => terminal.sessionId === 'session-one') });
      expect(provider.spawned).toHaveLength(3);
    } finally { sessionManager.dispose(); }
  });

  it('returns an empty list before the PTY owner has been created', async () => {
    const registered = new Map<string, RpcHandler>();
    registerMachineTerminalRpcHandlers({ rpcHandlerManager: {
      registerHandler: (method: string, handler: (params: unknown) => Promise<unknown>) => registered.set(method, handler),
    } as unknown as RpcHandlerManager, deps: { env: {} } });
    await expect(registered.get('daemon.terminal.list')!({}, ownerIngress())).resolves.toEqual({ ok: true, terminals: [] });
  });

  it('attributes restart after daemon state loss from the request and rejects a restricted sibling Session', async () => {
    const provider = new FakePtyProvider();
    const sessionManager = createTerminalPtySessionManager({ ptyProvider: provider, env: { SHELL: '/bin/bash' },
      config: { bufferMaxBytes: 1000, bufferMaxEvents: 10,
        urlParseBufferLimit: 1000, maxWriteChunkBytes: 1000, defaultCols: 80, defaultRows: 24 } });
    const register = (requiredSessionId?: string) => {
      const registered = new Map<string, RpcHandler>();
      registerMachineTerminalRpcHandlers({ rpcHandlerManager: {
        // The RPC registrar is the boundary; invoke its generic handler with wire input.
        registerHandler: (method, handler) => registered.set(method, async (params, context) => {
          const result: unknown = await handler(params, context);
          return result;
        }),
      }, deps: { env: {}, sessionManager, requiredSessionId } });
      return registered;
    };
    try {
      const handlers = register('session-one');
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESTART)!({ terminalKey: 'after-daemon-restart', sessionId: 'session-one' }, ownerIngress('session-one'))).resolves.toMatchObject({ ok: true });
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_RESTART)!({ terminalKey: 'second-terminal', sessionId: 'session-one' }, ownerIngress('session-one'))).resolves.toMatchObject({ ok: true });
      const census = vi.spyOn(sessionManager, 'list');
      await expect(handlers.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({}, ownerIngress('session-one'))).resolves.toMatchObject({ ok: true, terminals: [
        { terminalKey: 'after-daemon-restart', sessionId: 'session-one' },
        { terminalKey: 'second-terminal', sessionId: 'session-one' },
      ] });
      expect(census).toHaveBeenCalledOnce();
      census.mockRestore();
      const restricted = register('session-one');
      await expect(restricted.get(RPC_METHODS.DAEMON_TERMINAL_RESTART)!({ terminalKey: 'sibling', sessionId: 'session-two' }, ownerIngress('session-one'))).resolves.toMatchObject({ ok: false, errorCode: 'terminal_invalid_request' });
      expect(provider.spawned).toHaveLength(2);
    } finally { sessionManager.dispose(); }
  });
  it('fails closed when explicitly disabled', async () => {
    const registered = new Map<string, RpcHandler>();
    const rpcHandlerManager = {
      registerHandler: (method: string, handler: RpcHandler) => registered.set(method, handler),
    } as unknown as RpcHandlerManager;

    registerMachineTerminalRpcHandlers({
      rpcHandlerManager,
      deps: {
        env: { HAPPIER_DAEMON_TERMINAL_ENABLED: '0' },
        workingDirectory: process.cwd(),
      },
    });

    const ensure = registered.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE);
    expect(ensure).toBeDefined();

    await expect(ensure!({ terminalKey: 'k', cols: 80, rows: 24 }, ownerIngress())).resolves.toEqual({
      ok: false,
      errorCode: 'terminal_disabled',
      error: 'terminal_disabled',
    });
    await expect(registered.get(RPC_METHODS.DAEMON_TERMINAL_LIST)!({}, ownerIngress())).resolves.toEqual({
      ok: false,
      errorCode: 'terminal_disabled',
      error: 'terminal_disabled',
    });
  });

  it('disposes the terminal owner when the machine RPC lifecycle closes', async () => {
    const sessionManager = createTerminalPtySessionManager({ ptyProvider: new FakeInteractivePtyProvider(), env: { SHELL: '/bin/bash' },
      platform: 'linux', stopProcessTree: async () => {},
      config: { bufferMaxBytes: 1000, bufferMaxEvents: 10,
        urlParseBufferLimit: 1000, maxWriteChunkBytes: 1000, defaultCols: 80, defaultRows: 24 } });
    const registration = registerMachineTerminalRpcHandlers({
      rpcHandlerManager: { registerHandler() {} }, deps: { env: {}, sessionManager },
    });
    expect(await sessionManager.ensure({ terminalKey: 'closing', cwd: process.cwd() })).toMatchObject({ ok: true });
    expect(sessionManager.list()).toHaveLength(1);
    await registration.dispose();
    expect(sessionManager.list()).toEqual([]);
  });

  it('spawns a PTY session by default when cwd is allowed', async () => {
    const suiteDir = await mkdtemp(join(tmpdir(), 'happier-terminal-'));
    const rootDir = join(suiteDir, 'root');
    const subDir = join(rootDir, 'subdir');
    await mkdir(rootDir, { recursive: true });
    await mkdir(subDir, { recursive: true });
    const realSubDir = await realpath(subDir);

    const provider = new FakePtyProvider();
    const sessionManager = createTerminalPtySessionManager({
      ptyProvider: provider,
      env: { SHELL: '/bin/bash' } as any,
      platform: 'linux',
      now: () => 0,
      config: {
        bufferMaxBytes: 1_000_000,
        bufferMaxEvents: 1000,
        urlParseBufferLimit: 32_768,
        maxWriteChunkBytes: 16_384,
        defaultCols: 80,
        defaultRows: 24,
      },
    });

    const registered = new Map<string, RpcHandler>();
    const rpcHandlerManager = {
      registerHandler: (method: string, handler: RpcHandler) => registered.set(method, handler),
    } as unknown as RpcHandlerManager;

    registerMachineTerminalRpcHandlers({
      rpcHandlerManager,
      deps: {
        env: {},
        workingDirectory: rootDir,
        sessionManager,
      },
    });

    const ensure = registered.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE);
    expect(ensure).toBeDefined();

    const result = await ensure!({ terminalKey: 'k', cwd: 'subdir', cols: 90, rows: 30 }, ownerIngress());
    expect(result).toEqual(expect.objectContaining({ ok: true, reused: false }));
    expect(provider.spawned).toHaveLength(1);
    expect(await realpath(provider.spawned[0]?.options.cwd ?? '')).toBe(realSubDir);
  });

  it('spawns a PTY session outside the default directory when unrestricted', async () => {
    const suiteDir = await mkdtemp(join(tmpdir(), 'happier-terminal-'));
    const rootDir = join(suiteDir, 'root');
    const externalDir = join(suiteDir, 'external');
    await mkdir(rootDir, { recursive: true });
    await mkdir(externalDir, { recursive: true });
    const realExternalDir = await realpath(externalDir);

    const provider = new FakePtyProvider();
    const sessionManager = createTerminalPtySessionManager({
      ptyProvider: provider,
      env: { SHELL: '/bin/bash' } as any,
      platform: 'linux',
      now: () => 0,
      config: {
        bufferMaxBytes: 1_000_000,
        bufferMaxEvents: 1000,
        urlParseBufferLimit: 32_768,
        maxWriteChunkBytes: 16_384,
        defaultCols: 80,
        defaultRows: 24,
      },
    });

    const registered = new Map<string, RpcHandler>();
    const rpcHandlerManager = {
      registerHandler: (method: string, handler: RpcHandler) => registered.set(method, handler),
    } as unknown as RpcHandlerManager;

    registerMachineTerminalRpcHandlers({
      rpcHandlerManager,
      deps: {
        env: { HAPPIER_DAEMON_TERMINAL_ENABLED: '1' },
        workingDirectory: rootDir,
        sessionManager,
      },
    });

    const ensure = registered.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE);
    expect(ensure).toBeDefined();

    const result = await ensure!({ terminalKey: 'k', cwd: externalDir, cols: 90, rows: 30 }, ownerIngress());
    expect(result).toEqual(expect.objectContaining({ ok: true, reused: false }));
    expect(provider.spawned).toHaveLength(1);
    expect(await realpath(provider.spawned[0]?.options.cwd ?? '')).toBe(realExternalDir);
  });

  it.each(['present_user', 'account_automation'] as const)('resolves an admitted %s session-attach launch into PTY executable argv', async authority => {
    const suiteDir = await mkdtemp(join(tmpdir(), 'happier-terminal-attach-'));
    const provider = new FakePtyProvider();
    const sessionManager = createTerminalPtySessionManager({
      ptyProvider: provider,
      env: { SHELL: '/bin/bash' } as any,
      platform: 'linux',
      now: () => 0,
      config: {
        bufferMaxBytes: 1_000_000,
        bufferMaxEvents: 1000,
        urlParseBufferLimit: 32_768,
        maxWriteChunkBytes: 16_384,
        defaultCols: 80,
        defaultRows: 24,
      },
    });
    const registered = new Map<string, RpcHandler>();
    registerMachineTerminalRpcHandlers({
      rpcHandlerManager: {
        registerHandler: (method: string, handler: RpcHandler) => registered.set(method, handler),
      } as unknown as RpcHandlerManager,
      deps: {
        env: {},
        workingDirectory: suiteDir,
        sessionManager,
        requiredSessionId: 'session-1',
        resolveLaunch: () => ({ file: '/opt/happier/bin/happier', args: ['attach', 'session-1'] }),
      },
    });

    await expect(registered.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)?.({
      terminalKey: 'dialog-attach:session-1',
      cwd: suiteDir,
      launch: { kind: 'session_attach', sessionId: 'session-1' },
    }, { ...ownerIngress('session-1'), callerAuthority: authority,
      ...(authority === 'account_automation' ? { sessionActionOrigin: { v: 1 as const,
        caller: { kind: 'session' as const, sessionId: 'session-1', starterDepth: 0, turnDepth: 0 },
        sourceTurnId: 'attach-turn', callerPermissionMode: null, requestId: 'approved-attach' } } : {}),
    })).resolves.toEqual(expect.objectContaining({ ok: true, reused: false }));
    expect(provider.spawned[0]).toMatchObject({
      file: '/opt/happier/bin/happier',
      args: ['attach', 'session-1'],
    });
  });

  it('rejects cwd outside the machine working directory', async () => {
    const suiteDir = await mkdtemp(join(tmpdir(), 'happier-terminal-'));
    const rootDir = join(suiteDir, 'root');
    await mkdir(rootDir, { recursive: true });

    const provider = new FakePtyProvider();
    const sessionManager = createTerminalPtySessionManager({
      ptyProvider: provider,
      env: { SHELL: '/bin/bash' } as any,
      platform: 'linux',
      now: () => 0,
      config: {
        bufferMaxBytes: 1_000_000,
        bufferMaxEvents: 1000,
        urlParseBufferLimit: 32_768,
        maxWriteChunkBytes: 16_384,
        defaultCols: 80,
        defaultRows: 24,
      },
    });

    const registered = new Map<string, RpcHandler>();
    const rpcHandlerManager = {
      registerHandler: (method: string, handler: RpcHandler) => registered.set(method, handler),
    } as unknown as RpcHandlerManager;

    registerMachineTerminalRpcHandlers({
      rpcHandlerManager,
      deps: {
        env: { HAPPIER_DAEMON_TERMINAL_ENABLED: '1' },
        workingDirectory: rootDir,
        accessPolicy: { kind: 'restrictedRoots', roots: [rootDir] },
        sessionManager,
      },
    });

    const ensure = registered.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE);
    expect(ensure).toBeDefined();

    await expect(ensure!({ terminalKey: 'k', cwd: '/etc', cols: 80, rows: 24 }, ownerIngress())).resolves.toEqual({
      ok: false,
      errorCode: 'terminal_cwd_denied',
      error: 'terminal_cwd_denied',
    });
  });

  it('canonicalizes home aliases through the injected environment before terminal authorization', async () => {
    const suiteDir = await mkdtemp(join(tmpdir(), 'happier-terminal-home-'));
    const homeDir = join(suiteDir, 'home');
    const workspaceDir = join(homeDir, 'workspace', 'mixed');
    const siblingHomeDir = join(suiteDir, 'home2');
    await mkdir(workspaceDir, { recursive: true });
    await mkdir(siblingHomeDir, { recursive: true });
    const realWorkspaceDir = await realpath(workspaceDir);

    const provider = new FakePtyProvider();
    const sessionManager = createTerminalPtySessionManager({
      ptyProvider: provider,
      env: { SHELL: '/bin/bash' } as any,
      platform: 'linux',
      now: () => 0,
      config: {
        bufferMaxBytes: 1_000_000,
        bufferMaxEvents: 1000,
        urlParseBufferLimit: 32_768,
        maxWriteChunkBytes: 16_384,
        defaultCols: 80,
        defaultRows: 24,
      },
    });

    const registered = new Map<string, RpcHandler>();
    const rpcHandlerManager = {
      registerHandler: (method: string, handler: RpcHandler) => registered.set(method, handler),
    } as unknown as RpcHandlerManager;

    registerMachineTerminalRpcHandlers({
      rpcHandlerManager,
      deps: {
        env: {
          HAPPIER_DAEMON_TERMINAL_ENABLED: '1',
          HOME: homeDir,
        },
        platform: 'linux',
        workingDirectory: homeDir,
        accessPolicy: { kind: 'restrictedRoots', roots: [homeDir] },
        sessionManager,
      },
    });

    const ensure = registered.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE);
    expect(ensure).toBeDefined();

    await expect(ensure!({ terminalKey: 'home-forward', cwd: '~/workspace/mixed', cols: 80, rows: 24 }, ownerIngress()))
      .resolves.toEqual(expect.objectContaining({ ok: true, reused: false }));
    await expect(ensure!({ terminalKey: 'home-backslash', cwd: '~\\workspace\\mixed', cols: 80, rows: 24 }, ownerIngress()))
      .resolves.toEqual(expect.objectContaining({ ok: true, reused: false }));
    await expect(ensure!({ terminalKey: 'home-sibling', cwd: '~\\..\\home2', cols: 80, rows: 24 }, ownerIngress()))
      .resolves.toEqual({
        ok: false,
        errorCode: 'terminal_cwd_denied',
        error: 'terminal_cwd_denied',
      });

    expect(provider.spawned).toHaveLength(2);
    await expect(Promise.all(provider.spawned.map(async ({ options }) => await realpath(options.cwd ?? ''))))
      .resolves.toEqual([realWorkspaceDir, realWorkspaceDir]);
  });

  it('accepts stream input through RPC and exposes resulting PTY output via byte-stream reads', async () => {
    const suiteDir = await mkdtemp(join(tmpdir(), 'happier-terminal-'));
    const rootDir = join(suiteDir, 'root');
    await mkdir(rootDir, { recursive: true });

    const provider = new FakeInteractivePtyProvider();
    const sessionManager = createTerminalPtySessionManager({
      ptyProvider: provider,
      env: { SHELL: '/bin/bash' } as any,
      platform: 'linux',
      now: () => 0,
      config: {
        bufferMaxBytes: 1_000_000,
        bufferMaxEvents: 1000,
        urlParseBufferLimit: 32_768,
        maxWriteChunkBytes: 16_384,
        defaultCols: 80,
        defaultRows: 24,
      },
    });
    const registered = new Map<string, RpcHandler>();
    const rpcHandlerManager = {
      registerHandler: (method: string, handler: (params: unknown) => Promise<unknown>) => registered.set(method, handler),
    } as unknown as RpcHandlerManager;

    registerMachineTerminalRpcHandlers({
      rpcHandlerManager,
      deps: {
        env: {},
        workingDirectory: rootDir,
        sessionManager,
      },
    });

    const ensure = registered.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE);
    const sendInput = registered.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_INPUT);
    const readBytes = registered.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES);
    expect(ensure).toBeDefined();
    expect(sendInput).toBeDefined();
    expect(readBytes).toBeDefined();
    expect(registered.has('daemon.terminal.stream.read')).toBe(false);

    const ensured = await ensure!({ terminalKey: 'k-rpc-roundtrip', cwd: rootDir, cols: 80, rows: 24 }, ownerIngress());
    expect(ensured).toEqual(expect.objectContaining({ ok: true, reused: false }));
    if (!ensured || typeof ensured !== 'object' || !('ok' in ensured) || ensured.ok !== true || !('terminalId' in ensured)) {
      throw new Error('expected terminal ensure to succeed');
    }
    const terminalId = String(ensured.terminalId);

    await expect(sendInput!({
      terminalId,
      event: { t: 'text', text: 'printf terminal-marker' },
    }, ownerIngress())).resolves.toEqual({ ok: true });
    await expect(sendInput!({
      terminalId,
      event: { t: 'key', key: 'Enter', modifiers: [] },
    }, ownerIngress())).resolves.toEqual({ ok: true });

    expect(provider.spawned[0]?.pty.writes).toEqual(['printf terminal-marker', '\r']);

    const read = TerminalStreamReadResponseSchema.parse(await readBytes!({
      terminalId,
      byteOffset: 0,
      maxBytes: 4096,
      maxFrames: 8,
    }, ownerIngress()));
    expect(read.ok).toBe(true);
    if (!read.ok) throw new Error('expected byte stream read to succeed');

    const byteFrames = read.frames.filter((frame): frame is TerminalStreamBytesFrame => frame.t === 'bytes');
    const decoded = Buffer.concat(byteFrames.map((frame) => Buffer.from(decodeTerminalStreamBytesFrame(frame)))).toString('utf8');
    expect(decoded).toContain('ran:printf terminal-marker');
  });

  it('caps omitted maxFrames responses including a gap frame', async () => {
    const provider = new FakeInteractivePtyProvider();
    const sessionManager = createTerminalPtySessionManager({
      ptyProvider: provider,
      env: { SHELL: '/bin/bash' } as any,
      platform: 'linux',
      now: () => 0,
      config: {
        bufferMaxBytes: TERMINAL_STREAM_MAX_FRAMES,
        bufferMaxEvents: TERMINAL_STREAM_MAX_FRAMES + 10,
        urlParseBufferLimit: 32_768,
        maxWriteChunkBytes: TERMINAL_STREAM_MAX_FRAMES + 10,
        defaultCols: 80,
        defaultRows: 24,
      },
    });
    const registered = new Map<string, RpcHandler>();

    try {
      registerMachineTerminalRpcHandlers({
        rpcHandlerManager: {
          registerHandler: (method: string, handler: (params: unknown) => Promise<unknown>) => registered.set(method, handler),
        } as unknown as RpcHandlerManager,
        deps: {
          env: {},
          workingDirectory: process.cwd(),
          sessionManager,
        },
      });

      const ensured = await registered.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)?.({
        terminalKey: 'frame-cap',
        cwd: process.cwd(),
        cols: 80,
        rows: 24,
      }, ownerIngress());
      if (!ensured || typeof ensured !== 'object' || !('ok' in ensured) || ensured.ok !== true || !('terminalId' in ensured)) {
        throw new Error('expected terminal ensure to succeed');
      }
      const terminalId = String(ensured.terminalId);
      const pty = provider.spawned[0]?.pty;
      if (!pty) throw new Error('expected PTY to spawn');
      for (let index = 0; index < TERMINAL_STREAM_MAX_FRAMES + 1; index += 1) {
        pty.emitBytes(Buffer.from([index % 251]));
      }

      const response = TerminalStreamReadResponseSchema.parse(
        await registered.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)?.({ terminalId, byteOffset: 0 }, ownerIngress()),
      );
      expect(response.ok).toBe(true);
      if (!response.ok) throw new Error('expected byte stream read to succeed');
      expect(response.frames).toHaveLength(TERMINAL_STREAM_MAX_FRAMES);
      expect(response.frames[0]).toMatchObject({ t: 'gap', nextAvailableByteOffset: 1 });
      expect(response.nextByteOffset).toBe(TERMINAL_STREAM_MAX_FRAMES);
      expect(response.availableByteOffset).toBe(TERMINAL_STREAM_MAX_FRAMES + 1);
    } finally {
      sessionManager.dispose();
    }
  });

  it('preserves the real owner Windows legacy-only byte-stream projection', async () => {
    const provider = new FakeInteractivePtyProvider();
    const sessionManager = createTerminalPtySessionManager({ ptyProvider: provider, env: { ComSpec: 'cmd.exe' }, platform: 'win32', stopProcessTree: async () => {},
      config: { bufferMaxBytes: 1000, bufferMaxEvents: 10,
        urlParseBufferLimit: 1000, maxWriteChunkBytes: 1000, defaultCols: 80, defaultRows: 24 } });
    const registered = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({
      rpcHandlerManager: { registerHandler(method, handler) { registered.set(method, handler); } },
      deps: { env: {}, sessionManager },
    });
    try {
      const ensured = await registered.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'windows-legacy', cwd: process.cwd() }, ownerIngress());
      if (!ensured.ok) throw new Error(ensured.error);
      const read = TerminalStreamReadResponseSchema.parse(await registered.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_READ_BYTES)!({
        terminalId: ensured.terminalId, byteOffset: 0,
      }, ownerIngress()));
      expect(read).toMatchObject({ ok: true, terminalId: ensured.terminalId, frames: [{ t: 'legacyOnly', provider: 'windows-conpty' }] });
    } finally { registration.dispose(); }
  });

  it('retains an actual OS resize refusal without falling back to terminal text input', async () => {
    const provider = new FakeInteractivePtyProvider();
    const sessionManager = createTerminalPtySessionManager({ ptyProvider: provider, env: { SHELL: '/bin/bash' }, platform: 'linux', stopProcessTree: async () => {},
      config: { bufferMaxBytes: 1000, bufferMaxEvents: 10,
        urlParseBufferLimit: 1000, maxWriteChunkBytes: 1000, defaultCols: 80, defaultRows: 24 } });
    const registered = new Map<string, RpcHandler>();
    const registration = registerMachineTerminalRpcHandlers({
      rpcHandlerManager: { registerHandler(method, handler) { registered.set(method, handler); } },
      deps: { env: {}, sessionManager },
    });
    try {
      const ensured = await registered.get(RPC_METHODS.DAEMON_TERMINAL_ENSURE)!({ terminalKey: 'unsupported-resize', cwd: process.cwd() }, ownerIngress());
      if (!ensured.ok) throw new Error(ensured.error);
      provider.spawned[0]!.pty.resizeError = new Error('terminal_resize_unavailable');
      await expect(registered.get(RPC_METHODS.DAEMON_TERMINAL_STREAM_INPUT)!({
        terminalId: ensured.terminalId, event: { t: 'resize', cols: 100, rows: 30 },
      }, ownerIngress())).resolves.toMatchObject({ ok: false, code: 'terminal_resize_unavailable' });
      expect(provider.spawned[0]!.pty.writes).toEqual([]);
    } finally { registration.dispose(); }
  });
});
