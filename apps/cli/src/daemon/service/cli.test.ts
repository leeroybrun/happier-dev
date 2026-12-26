import { resolveDaemonServiceSystemdUnitName } from './plan';
import { existsSync, statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { delimiter, dirname, join } from 'node:path';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { resolveDesiredShimTargets, resolveInstalledFirstPartyComponentPaths } from '@happier-dev/cli-common/firstPartyRuntime';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { buildWindowsScheduledTaskLauncherAction, buildLaunchdPlistXml, renderSystemdServiceUnit, renderWindowsScheduledTaskWrapperPs1 } from '@happier-dev/cli-common/service';
import { withConfiguredDaemonTestHome, writeDaemonSettingsFixture } from '@/daemon/testkit/fakeDaemonLifecycle.testkit';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import { withTempDir } from '@/testkit/fs/tempDir';
import { putSystemctlOnPath } from '@/testkit/process/serviceManagerCommand';
import type { PublicReleaseRingLabel } from '@happier-dev/release-runtime/releaseRings';
import { captureStderr, captureStdout, captureStdoutJsonOutput } from '@/testkit/logger/captureOutput';
import { spawnDaemonLifecycleOwner } from '@/testkit/process/daemonLifecycleOwner';
import type { DaemonLocallyPersistedState } from '@/persistence';
import type { DaemonStopResult } from '@/daemon/controlClient';
import { planDaemonServiceInstall } from './plan';
const stopDaemonMock = vi.fn<
  (params?: { stopSessions?: boolean }) => Promise<DaemonStopResult>
>(async () => ({ status: 'not_running' }));
const restartDaemonAndWaitMock = vi.fn(async () => true);

function doMockChildProcessSpawnSync(
  spawnSyncImpl: (command: string, args?: readonly string[]) => unknown,
): void {
  vi.doMock('node:child_process', async (importOriginal) => {
    const actual = await importOriginal<typeof import('node:child_process')>();
    return {
      ...actual,
      // Like the real spawnSync, return strings when the caller requests an encoding.
      spawnSync: vi.fn((command: string, args?: readonly string[], options?: { encoding?: BufferEncoding | 'buffer' }) => {
        const result = spawnSyncImpl(command, args) as { stdout?: unknown; stderr?: unknown } | null;
        const encoding = options?.encoding;
        if (!encoding || encoding === 'buffer' || !result || typeof result !== 'object') return result;
        const decode = (value: unknown) => (Buffer.isBuffer(value) ? value.toString(encoding) : value);
        return { ...result, stdout: decode(result.stdout), stderr: decode(result.stderr) };
      }),
    };
  });
}

function isHappierTaskFolderListing(command: string, args: readonly string[] = []): boolean {
  return command === 'powershell.exe' && args.some((arg) => arg.includes('.GetFolder("\\Happier")'));
}

function isWindowsScheduledTaskStatusRead(command: string, args: readonly string[]): boolean {
  return command === 'powershell.exe' && args.some((arg) => arg.includes('Get-ScheduledTaskInfo'));
}

type WindowsNativeTaskPaths = Readonly<{
  installedPath: string;
  launcherPath: string;
  launcherDiagnosticLogPath: string;
}>;

/** What the ScheduledTasks status read reports for a task registered with the native launcher action. */
function windowsNativeLauncherTaskStatusStdout(paths: WindowsNativeTaskPaths): Buffer {
  const action = buildWindowsScheduledTaskLauncherAction({
    launcherPath: paths.launcherPath,
    definitionPath: paths.installedPath,
    diagnosticLogPath: paths.launcherDiagnosticLogPath,
  });
  return Buffer.from(JSON.stringify({
    exists: true,
    enabled: true,
    active: true,
    stateLabel: 'running',
    stateValue: 4,
    lastRunTime: '',
    lastTaskResult: 0,
    taskToRun: `${action.executable} ${action.arguments}`,
  }));
}
const SCOPED_ENV_KEYS = [
  'HAPPIER_DAEMON_SERVICE_PLATFORM',
  'HAPPIER_DAEMON_SERVICE_USER_HOME_DIR',
  'HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR',
  'HAPPIER_DAEMON_SERVICE_INSTANCE_ID',
  'HAPPIER_DAEMON_SERVICE_NODE_PATH',
  'HAPPIER_DAEMON_SERVICE_ENTRY_PATH',
  'HAPPIER_DAEMON_SERVICE_MODE',
  'HAPPIER_DAEMON_SERVICE_SYSTEM_USER',
  'HAPPIER_DAEMON_SERVICE_CHANNEL',
  'HAPPIER_DAEMON_SERVICE_TARGET_MODE',
  'HAPPIER_WINDOWS_SCHTASKS_TIMEOUT_MS',
  'HAPPIER_PUBLIC_RELEASE_CHANNEL',
  'HAPPIER_SERVER_URL',
  'HAPPIER_PUBLIC_SERVER_URL',
  'HAPPIER_LOCAL_SERVER_URL',
  'HAPPIER_WEBAPP_URL',
  'HAPPIER_HOME_DIR',
  'HAPPIER_FIRST_PARTY_INSTALL_HOME',
  'HAPPIER_IROH_RELAY_POLICY',
  'HAPPIER_IROH_RELAY_URLS',
  'HAPPIER_HOME_CARRIER_POLICY',
  'HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS',
  'HAPPIER_DAEMON_SERVICE_OWNERSHIP_ACTIVE_GRACE_TIMEOUT_MS',
  'HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS',
  'HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS',
  'HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS',
  'HAPPIER_DAEMON_START_WAIT_POLL_MS',
  'HAPPIER_CLI_INVOKER_NAME',
  'PATH',
] as const;

async function loadCliModule(): Promise<typeof import('./cli.js')> {
  return import('./cli.js');
}

function writeValidInstalledDaemonServiceFile(
  installedPath: string,
  happierHomeDir: string,
  options: Readonly<{
    activeServerId?: string;
    execStart?: string[];
    releaseChannel?: 'stable' | 'preview' | 'dev';
    targetMode?: 'default-following' | 'pinned';
  }> = {},
): void {
  writeFileSync(
    installedPath,
    renderSystemdServiceUnit({
      description: 'Happier Daemon',
      execStart: options.execStart ?? ['/Users/tester/.happier/cli/current/happier', 'daemon', 'start-sync'],
      env: {
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_STARTUP_SOURCE: 'background-service',
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: options.targetMode ?? 'default-following',
        HAPPIER_ACTIVE_SERVER_ID: options.activeServerId ?? 'cloud',
        HAPPIER_PUBLIC_RELEASE_CHANNEL: options.releaseChannel ?? 'stable',
      },
      wantedBy: 'default.target',
    }),
    'utf-8',
  );
}

function writeValidInstalledWindowsDaemonServiceFile(
    installedPath: string,
    options: Readonly<{
        activeServerId?: string;
        releaseChannel?: 'stable' | 'preview' | 'dev';
        targetMode?: 'default-following' | 'pinned';
    }> = {},
): void {
    const happierHomeDir = dirname(dirname(installedPath));
    writeFileSync(
        installedPath,
        renderWindowsScheduledTaskWrapperPs1({
            workingDirectory: 'C:\\Users\\tester',
            programArgs: ['C:\\hq\\happier.exe', 'daemon', 'start-sync'],
            env: {
                HAPPIER_HOME_DIR: happierHomeDir,
                HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
                HAPPIER_DAEMON_STARTUP_SOURCE: 'background-service',
                HAPPIER_DAEMON_SERVICE_TARGET_MODE: options.targetMode ?? 'default-following',
                HAPPIER_ACTIVE_SERVER_ID: options.activeServerId ?? 'cloud',
                HAPPIER_PUBLIC_RELEASE_CHANNEL: options.releaseChannel ?? 'stable',
            },
      stdoutPath: 'C:\\hq\\daemon.out.log',
      stderrPath: 'C:\\hq\\daemon.err.log',
    }),
    'utf-8',
  );
}

vi.unmock('node:child_process');

vi.unmock('./commandExistsInPath');

vi.unmock('@/daemon/controlClient');

vi.unmock('@/daemon/restartDaemonAndWait');

vi.unmock('@/daemon/waitForDaemonRunningWithinBudget');

vi.unmock('node:os');

vi.unmock('./resolveDaemonServiceDiscoveryTargets');

vi.unmock('./resolveLinuxSystemUserPaths');

vi.unmock('./discoverInstalledDaemonServiceEntries');

vi.unmock('@/utils/localRelay');

describe('runDaemonServiceCliCommand', () => {
  let envScope = createEnvKeyScope(SCOPED_ENV_KEYS);
  let fixtureDaemonOwner: ReturnType<typeof spawnDaemonLifecycleOwner> | null = null;

  function fixtureDaemonPid(): number {
    if (!fixtureDaemonOwner) {
      const owner = spawnDaemonLifecycleOwner();
      fixtureDaemonOwner = owner;
      onTestFinished(async () => { await owner.kill(); });
    }
    return fixtureDaemonOwner.pid;
  }

  let systemctl: ReturnType<typeof putSystemctlOnPath>;
  beforeEach(() => { systemctl = putSystemctlOnPath(); });
  afterEach(() => systemctl.restore());

  afterEach(() => {
    fixtureDaemonOwner = null;
    envScope.restore();
    envScope = createEnvKeyScope(SCOPED_ENV_KEYS);
    stopDaemonMock.mockReset();
    restartDaemonAndWaitMock.mockReset();
    vi.restoreAllMocks();
    process.exitCode = undefined;
    vi.doUnmock('node:child_process');
    vi.doUnmock('./commandExistsInPath');
    vi.doUnmock('@/daemon/controlClient');
    vi.doUnmock('@/daemon/restartDaemonAndWait');
    vi.doUnmock('@/daemon/waitForDaemonRunningWithinBudget');
    vi.doUnmock('./resolveDaemonServiceDiscoveryTargets');
    vi.doUnmock('./resolveLinuxSystemUserPaths');
    vi.doUnmock('./discoverInstalledDaemonServiceEntries');
    vi.doUnmock('@/utils/localRelay');
    vi.resetModules();
  });

  it('restores the manual daemon when service restart takeover fails to run the service command', async () => {
    await withTempDir('happier-service-restart-takeover-failure-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '200',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '300',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '40',
      });
      vi.resetModules();
      doMockChildProcessSpawnSync(() => ({ status: 1, stdout: Buffer.from(''), stderr: Buffer.from('systemctl restart failed') }));
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      vi.doMock('@/daemon/restartDaemonAndWait', () => ({
        restartDaemonAndWait: restartDaemonAndWaitMock,
      }));

      const controlClient = await import('@/daemon/controlClient');
      vi.spyOn(controlClient, 'stopDaemon').mockImplementation(stopDaemonMock);

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeValidInstalledDaemonServiceFile(paths.installedPath, happierHomeDir);

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43118,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual',
        runtimeId: 'runtime-1',
      });

      await expect(runDaemonServiceCliCommand({ argv: ['restart', '--takeover'] })).rejects.toMatchObject({
        message: expect.stringMatching(/restart/i),
        cause: { code: 'service_command_failed', serviceStep: 'command', serviceStepStatus: 'failed' },
      });
      expect(stopDaemonMock).toHaveBeenCalledTimes(1);
      expect(restartDaemonAndWaitMock).toHaveBeenCalledTimes(1);
    });
  });

  it('restores the manual daemon when service install takeover fails to load the service', async () => {
    await withTempDir('happier-service-install-takeover-failure-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '200',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '300',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '40',
      });
      vi.resetModules();
      // The manager is reachable (install proves that first); enabling the unit is what fails.
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => (
        command === 'systemctl' && args.includes('show-environment')
          ? { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') }
          : { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('systemctl enable failed') }
      ));
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      vi.doMock('@/daemon/restartDaemonAndWait', () => ({
        restartDaemonAndWait: restartDaemonAndWaitMock,
      }));

      const controlClient = await import('@/daemon/controlClient');
      vi.spyOn(controlClient, 'stopDaemon').mockImplementation(stopDaemonMock);

      const [{ runDaemonServiceCliCommand }, { writeDaemonState }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43121,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual',
        runtimeId: 'runtime-1',
      });

      await expect(runDaemonServiceCliCommand({ argv: ['install', '--takeover'] })).rejects.toThrow(/Background service command failed/);
      expect(stopDaemonMock).toHaveBeenCalledTimes(1);
      expect(restartDaemonAndWaitMock).toHaveBeenCalledTimes(1);
    });
  });

  it('restores the manual daemon when service install takeover never reaches a healthy loaded service state', async () => {
    await withTempDir('happier-service-install-takeover-postcondition-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        if (command === 'systemctl' && args.includes('is-active')) {
          return { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('inactive') };
        }
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      vi.doMock('@/daemon/restartDaemonAndWait', () => ({
        restartDaemonAndWait: restartDaemonAndWaitMock,
      }));

      const controlClient = await import('@/daemon/controlClient');
      vi.spyOn(controlClient, 'stopDaemon').mockImplementation(stopDaemonMock);

      const [{ runDaemonServiceCliCommand }, { writeDaemonState }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43124,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual',
        runtimeId: 'runtime-install-postcondition',
      });

      await expect(runDaemonServiceCliCommand({ argv: ['install', '--takeover'] })).rejects.toThrow(/service state/i);
      expect(stopDaemonMock).toHaveBeenCalledTimes(1);
      expect(restartDaemonAndWaitMock).toHaveBeenCalledTimes(1);
    });
  });

  it('restores the manual daemon when service install takeover only reaches a different background service label', async () => {
    await withTempDir('happier-service-install-takeover-other-label-', async (homeDir) => {
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        if (command === 'systemctl' && args.includes('is-active')) {
          return { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('inactive') };
        }
        writeDaemonStateImpl?.({
          pid: fixtureDaemonPid(),
          httpPort: 43125,
          startedAt: Date.now(),
          startedWithCliVersion: '0.0.0-service',
          startupSource: 'background-service',
          serviceLabel: 'different-service-label',
        });
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      vi.doMock('@/daemon/restartDaemonAndWait', () => ({
        restartDaemonAndWait: restartDaemonAndWaitMock,
      }));

      const controlClient = await import('@/daemon/controlClient');
      vi.spyOn(controlClient, 'stopDaemon').mockImplementation(stopDaemonMock);

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);
      writeDaemonStateImpl = writeDaemonState;

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      resolveDaemonServicePaths(runtime);

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43126,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual',
        runtimeId: 'runtime-install-other-label',
      });

      await expect(runDaemonServiceCliCommand({ argv: ['install', '--takeover'] })).rejects.toThrow(/Failed to install|active daemon/i);
      expect(stopDaemonMock).toHaveBeenCalledTimes(1);
      expect(restartDaemonAndWaitMock).toHaveBeenCalledTimes(1);
    });
  });

  it('restores the manual daemon when service install takeover only reaches the same label through a different installed service target', async () => {
    await withTempDir('happier-service-install-takeover-wrong-target-', async (homeDir) => {
      let expectedServiceLabel = '';
      let installedPath = '';
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'darwin',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '200',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '300',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '40',
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        if (command === 'launchctl' && args.includes('print')) {
          return { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') };
        }
        writeFileSync(
          installedPath,
          buildLaunchdPlistXml({
            label: expectedServiceLabel,
            programArgs: ['/Users/other/.happier/cli/current/happier', 'daemon', 'start-sync'],
            env: {
              HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
              HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
            },
            workingDirectory: '/tmp',
            stdoutPath: `${homeDir}/other.out.log`,
            stderrPath: `${homeDir}/other.err.log`,
          }),
          'utf-8',
        );
        writeDaemonStateImpl?.({
          pid: fixtureDaemonPid(),
          httpPort: 43131,
          startedAt: Date.now(),
          startedWithCliVersion: '0.0.0-service',
          startupSource: 'background-service',
          serviceLabel: expectedServiceLabel,
        });
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      vi.doMock('@/daemon/restartDaemonAndWait', () => ({
        restartDaemonAndWait: restartDaemonAndWaitMock,
      }));

      const controlClient = await import('@/daemon/controlClient');
      vi.spyOn(controlClient, 'stopDaemon').mockImplementation(stopDaemonMock);

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);
      writeDaemonStateImpl = writeDaemonState;

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      expectedServiceLabel = paths.label;
      installedPath = paths.installedPath;
      mkdirSync(dirname(installedPath), { recursive: true });

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43132,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual',
        runtimeId: 'runtime-install-wrong-target',
      });

      await expect(runDaemonServiceCliCommand({ argv: ['install', '--takeover'] })).rejects.toThrow(/Failed to install|active daemon/i);
      expect(stopDaemonMock).toHaveBeenCalledTimes(1);
      expect(restartDaemonAndWaitMock).toHaveBeenCalledTimes(1);
    });
  });

  it('allows service install takeover when service ownership appears after the generic daemon start wait budget', async () => {
    await withTempDir('happier-service-install-takeover-delayed-owner-', async (homeDir) => {
      let expectedServiceLabel = '';
      let installedPath = '';
      let ownerWritten = false;
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '50',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '500',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        if (command === 'systemctl' && args.includes('is-active')) {
          return ownerWritten
            ? { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') }
            : { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('inactive') };
        }
        setTimeout(() => {
          const installedContents = readFileSync(installedPath, 'utf-8');
          writeFileSync(installedPath, installedContents, 'utf-8');
          writeDaemonStateImpl?.({
            pid: fixtureDaemonPid(),
            httpPort: 43127,
            startedAt: Date.now(),
            startedWithCliVersion: configuration.currentCliVersion,
            startupSource: 'background-service',
            serviceLabel: expectedServiceLabel,
          });
          ownerWritten = true;
        }, 120);
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      vi.doMock('@/daemon/restartDaemonAndWait', () => ({
        restartDaemonAndWait: restartDaemonAndWaitMock,
      }));

      const controlClient = await import('@/daemon/controlClient');
      vi.spyOn(controlClient, 'stopDaemon').mockImplementation(stopDaemonMock);

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);
      writeDaemonStateImpl = writeDaemonState;

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      expectedServiceLabel = paths.label;
      installedPath = paths.installedPath;
      mkdirSync(dirname(installedPath), { recursive: true });

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43128,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual',
        runtimeId: 'runtime-install-delayed-owner',
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        warning?: string;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['install', '--json', '--yes', '--takeover'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(stopDaemonMock).toHaveBeenCalledTimes(1);
        expect(restartDaemonAndWaitMock).not.toHaveBeenCalled();
      } finally {
        output.restore();
      }
    });
  });

  it('allows service install takeover for a non-cloud default-following service without legacy cloud cleanup', async () => {
    await withTempDir('happier-service-install-takeover-non-cloud-', async (homeDir) => {
      let expectedServiceLabel = '';
      let installedPath = '';
      let ownerWritten = false;
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_INSTANCE_ID: 'company',
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '50',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '500',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        if (command === 'systemctl' && args.includes('disable') && args.includes('happier-daemon.service')) {
          return { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('legacy cleanup should not run') };
        }
        if (command === 'systemctl' && args.includes('is-active')) {
          return ownerWritten
            ? { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') }
            : { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('inactive') };
        }
        setTimeout(() => {
          const installedContents = readFileSync(installedPath, 'utf-8');
          writeFileSync(installedPath, installedContents, 'utf-8');
          writeDaemonStateImpl?.({
            pid: fixtureDaemonPid(),
            httpPort: 43132,
            startedAt: Date.now(),
            startedWithCliVersion: configuration.currentCliVersion,
            startupSource: 'background-service',
            serviceLabel: expectedServiceLabel,
            runtimeId: 'runtime-install-non-cloud',
          });
          ownerWritten = true;
        }, 120);
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      vi.doMock('@/daemon/restartDaemonAndWait', () => ({
        restartDaemonAndWait: restartDaemonAndWaitMock,
      }));

      const controlClient = await import('@/daemon/controlClient');
      vi.spyOn(controlClient, 'stopDaemon').mockImplementation(stopDaemonMock);

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);
      writeDaemonStateImpl = writeDaemonState;

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      expectedServiceLabel = paths.label;
      installedPath = paths.installedPath;
      mkdirSync(dirname(installedPath), { recursive: true });

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43133,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual',
        runtimeId: 'runtime-install-non-cloud-manual',
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['install', '--json', '--yes', '--takeover'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(stopDaemonMock).toHaveBeenCalledTimes(1);
        expect(restartDaemonAndWaitMock).not.toHaveBeenCalled();
      } finally {
        output.restore();
      }
    });
  });

  it('allows default-following service install takeover when legacy systemd cleanup targets a missing unit', async () => {
    await withTempDir('happier-service-install-takeover-missing-legacy-unit-', async (homeDir) => {
      let expectedServiceLabel = '';
      let installedPath = '';
      let ownerWritten = false;
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '50',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '500',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        if (command === 'systemctl' && args.includes('disable') && args.includes('happier-daemon.service')) {
          return {
            status: 1,
            stdout: Buffer.from(''),
            stderr: Buffer.from('Failed to disable unit: Unit file happier-daemon.service does not exist.'),
          };
        }
        if (command === 'systemctl' && args.includes('is-active')) {
          return ownerWritten
            ? { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') }
            : { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('inactive') };
        }
        if (command === 'systemctl' && args.includes('enable')) {
          setTimeout(() => {
            const installedContents = readFileSync(installedPath, 'utf-8');
            writeFileSync(installedPath, installedContents, 'utf-8');
            writeDaemonStateImpl?.({
              pid: fixtureDaemonPid(),
              httpPort: 43134,
              startedAt: Date.now(),
              startedWithCliVersion: configuration.currentCliVersion,
              startupSource: 'background-service',
              serviceLabel: expectedServiceLabel,
              runtimeId: 'runtime-install-missing-legacy-unit',
            });
            ownerWritten = true;
          }, 120);
        }
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      vi.doMock('@/daemon/restartDaemonAndWait', () => ({
        restartDaemonAndWait: restartDaemonAndWaitMock,
      }));

      const controlClient = await import('@/daemon/controlClient');
      vi.spyOn(controlClient, 'stopDaemon').mockImplementation(stopDaemonMock);

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);
      writeDaemonStateImpl = writeDaemonState;

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      expectedServiceLabel = paths.label;
      installedPath = paths.installedPath;
      mkdirSync(dirname(installedPath), { recursive: true });

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43135,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual',
        runtimeId: 'runtime-install-missing-legacy-unit-manual',
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['install', '--json', '--yes', '--takeover'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(stopDaemonMock).toHaveBeenCalledTimes(1);
        expect(restartDaemonAndWaitMock).not.toHaveBeenCalled();
      } finally {
        output.restore();
      }
    });
  });

  it('restarts an already-active linux background service so the current Happier home takes ownership', async () => {
    await withTempDir('happier-service-install-linux-restart-active-unit-', async (homeDir) => {
      let expectedServiceLabel = '';
      let installedPath = '';
      let currentCliVersion = '';
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      let restartObserved = false;
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      vi.doMock('node:child_process', async (importOriginal) => {
        const actual = await importOriginal<typeof import('node:child_process')>();
        return {
          ...actual,
          spawnSync: vi.fn((command: string, args: readonly string[] = []) => {
            if (command === 'systemctl' && args.includes('is-active')) {
              return {
                status: restartObserved ? 0 : 1,
                stdout: Buffer.from(restartObserved ? 'active' : 'inactive'),
                stderr: Buffer.from(''),
              };
            }
            if (command === 'systemctl' && args.includes('restart')) {
              restartObserved = true;
              writeDaemonStateImpl?.({
                pid: fixtureDaemonPid(),
                httpPort: 43133,
                startedAt: Date.now(),
                startedWithCliVersion: currentCliVersion,
                startedWithPublicReleaseChannel: 'stable',
                startupSource: 'background-service',
                serviceLabel: expectedServiceLabel,
              });
              return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
            }
            writeFileSync(
              installedPath,
              renderSystemdServiceUnit({
                description: 'Happier Daemon',
                execStart: ['/Users/tester/.happier/cli/current/happier', 'daemon', 'start-sync'],
                env: {
                  HAPPIER_HOME_DIR: happierHomeDir,
                  HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
                  HAPPIER_DAEMON_STARTUP_SOURCE: 'background-service',
                  HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
                  HAPPIER_DAEMON_SERVICE_LABEL: expectedServiceLabel,
                  HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
                },
                wantedBy: 'default.target',
              }),
              'utf-8',
            );
            return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
          }),
        };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);
      writeDaemonStateImpl = writeDaemonState;
      currentCliVersion = configuration.currentCliVersion;

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      expectedServiceLabel = paths.label;
      installedPath = paths.installedPath;
      mkdirSync(dirname(installedPath), { recursive: true });

      const stdout = captureStdout();
      try {
        await expect(runDaemonServiceCliCommand({ argv: ['install', '--yes'] })).resolves.toBeUndefined();
      } finally {
        stdout.restore();
      }
      expect(restartObserved).toBe(true);
      expect(stdout.text()).toContain('Background service installed.');
    });
  });

  it('treats an active wait-for-auth background service as a successful install when the current relay has no credentials', async () => {
    await withTempDir('happier-service-install-wait-for-auth-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '50',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      vi.doMock('node:child_process', async (importOriginal) => {
        const actual = await importOriginal<typeof import('node:child_process')>();
        return {
          ...actual,
          spawnSync: vi.fn((command: string, args: readonly string[] = []) => {
            if (command === 'systemctl' && args.includes('disable') && args.includes('happier-daemon.service')) {
              return {
                status: 1,
                stdout: Buffer.from(''),
                stderr: Buffer.from('Failed to disable unit: Unit file happier-daemon.service does not exist.'),
              };
            }
            if (command === 'systemctl' && args.includes('is-active')) {
              return { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') };
            }
            return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
          }),
        };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));

      const [{ runDaemonServiceCliCommand }, { clearDaemonStateForTestTeardown }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);
      clearDaemonStateForTestTeardown();

      const output = captureStdoutJsonOutput<{ ok: boolean; platform: string }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['install', '--json', '--yes'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.platform).toBe('linux');
      } finally {
        output.restore();
      }
    });
  });

  it('sets systemd user bus env when probing service health during install', async () => {
    await withTempDir('happier-service-install-systemd-env-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '50',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });

      const previousXdgRuntimeDir = process.env.XDG_RUNTIME_DIR;
      const previousDbus = process.env.DBUS_SESSION_BUS_ADDRESS;
      delete process.env.XDG_RUNTIME_DIR;
      delete process.env.DBUS_SESSION_BUS_ADDRESS;

      vi.resetModules();
      vi.doMock('node:child_process', async (importOriginal) => {
        const actual = await importOriginal<typeof import('node:child_process')>();
        return {
          ...actual,
          spawnSync: vi.fn((command: string, args: readonly string[] = [], options?: any) => {
            if (command === 'systemctl' && args.includes('is-active')) {
              const env = options?.env ?? {};
              if (!env.XDG_RUNTIME_DIR || !env.DBUS_SESSION_BUS_ADDRESS) {
                return { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('Failed to connect to bus: No medium found') };
              }
              return { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') };
            }
            return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
          }),
        };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));

      try {
        const [{ runDaemonServiceCliCommand }, { clearDaemonStateForTestTeardown }] = await Promise.all([
          loadCliModule(),
          import('@/persistence'),
        ]);
        clearDaemonStateForTestTeardown();

        const output = captureStdoutJsonOutput<{ ok: boolean; platform: string }>();
        try {
          await runDaemonServiceCliCommand({ argv: ['install', '--json', '--yes'] });
          const payload = output.json();
          expect(payload.ok).toBe(true);
          expect(payload.platform).toBe('linux');
        } finally {
          output.restore();
        }
      } finally {
        if (previousXdgRuntimeDir === undefined) delete process.env.XDG_RUNTIME_DIR;
        else process.env.XDG_RUNTIME_DIR = previousXdgRuntimeDir;
        if (previousDbus === undefined) delete process.env.DBUS_SESSION_BUS_ADDRESS;
        else process.env.DBUS_SESSION_BUS_ADDRESS = previousDbus;
      }
    });
  });

  it('restores the manual daemon when service install takeover only observes a transient healthy owner', async () => {
    await withTempDir('happier-service-install-takeover-transient-owner-', async (homeDir) => {
      const daemonOwner = spawnDaemonLifecycleOwner();
      onTestFinished(async () => { await daemonOwner.kill(); });
      let expectedServiceLabel = '';
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      let clearDaemonStateImpl: (() => void) | null = null;
      let healthChecks = 0;
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '40',
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        if (command === 'systemctl' && args.includes('is-active')) {
          healthChecks += 1;
          if (healthChecks === 1) {
            clearDaemonStateImpl?.();
            return { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') };
          }
          return { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('inactive') };
        }
        if (command === 'systemctl' && (args.includes('start') || args.includes('restart'))) writeDaemonStateImpl?.({
          pid: daemonOwner.pid,
          httpPort: 43129,
          startedAt: Date.now(),
          startedWithCliVersion: '0.0.0-service',
          startupSource: 'background-service',
          serviceLabel: expectedServiceLabel,
        });
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      vi.doMock('@/daemon/restartDaemonAndWait', () => ({
        restartDaemonAndWait: restartDaemonAndWaitMock,
      }));

      const controlClient = await import('@/daemon/controlClient');
      vi.spyOn(controlClient, 'stopDaemon').mockImplementation(stopDaemonMock);

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState, clearDaemonStateForTestTeardown }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);
      writeDaemonStateImpl = writeDaemonState;
      clearDaemonStateImpl = clearDaemonStateForTestTeardown;

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      expectedServiceLabel = paths.label;

      writeDaemonState({
        pid: daemonOwner.pid,
        httpPort: 43130,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual',
        runtimeId: 'runtime-install-transient-owner',
      });

      await expect(runDaemonServiceCliCommand({ argv: ['install', '--takeover'] })).rejects.toThrow(/did not become the active daemon/i);
      expect(stopDaemonMock).toHaveBeenCalledTimes(1);
      expect(restartDaemonAndWaitMock).toHaveBeenCalledTimes(1);
    });
  });

  it('treats -h as help (not as a subcommand)', async () => {
    const {
      runDaemonServiceCliCommand,
      resolveDaemonServiceCliRuntimeFromEnv,
      resolveDaemonServicePaths,
    } = await loadCliModule();
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'darwin',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier',
    });

    const stdout = captureStdout();
    const stderr = captureStderr();
    try {
      await runDaemonServiceCliCommand({ argv: ['-h'] });

      expect(stdout.text()).toContain('Usage:');
      expect(stderr.text()).not.toContain('Unknown daemon service subcommand');
    } finally {
      stderr.restore();
      stdout.restore();
    }
  });

  it('resolves the daemon service user home from the real OS user even when HOME is stack-isolated', async () => {
    vi.doMock('node:os', async () => {
      const actual = await vi.importActual<typeof import('node:os')>('node:os');
      return {
        ...actual,
        userInfo: vi.fn(() => ({ homedir: '/real-user-home' })),
        homedir: vi.fn(() => '/isolated-stack-home'),
      };
    });

    const { resolveDaemonServiceCliRuntimeFromEnv } = await loadCliModule();
    const runtime = resolveDaemonServiceCliRuntimeFromEnv({
      processEnv: {
        ...process.env,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'darwin',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '',
        HOME: '/isolated-stack-home',
        USERPROFILE: '/isolated-stack-home',
      },
    });

    expect(runtime.userHomeDir).toBe('/real-user-home');
  });

  it('prefers the invoking sudo user home + happier home for user-scoped service operations run as root', async () => {
    envScope.patch({
      // Mirror typical `sudo` behavior where user env is not preserved unless explicitly requested.
      HAPPIER_HOME_DIR: '',
    });
    vi.resetModules();

    vi.doMock('node:os', async () => {
      const actual = await vi.importActual<typeof import('node:os')>('node:os');
      return {
        ...actual,
        userInfo: vi.fn(() => ({ homedir: '/root' })),
        homedir: vi.fn(() => '/root'),
      };
    });
    vi.doMock('./resolveLinuxSystemUserPaths', async () => {
      const actual = await vi.importActual<typeof import('./resolveLinuxSystemUserPaths')>('./resolveLinuxSystemUserPaths');
      return {
        ...actual,
        resolveLinuxSystemUserPaths: vi.fn(() => ({
          userHomeDir: '/home/sudo-user',
          happierHomeDir: '/home/sudo-user/.happier',
        })),
      };
    });

    const { resolveDaemonServiceCliRuntimeFromEnv } = await loadCliModule();
    const runtime = resolveDaemonServiceCliRuntimeFromEnv({
      processEnv: {
        ...process.env,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '',
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '',
        HAPPIER_DAEMON_SERVICE_UID: '0',
        SUDO_USER: 'sudo-user',
        HOME: '/root',
      },
    });

    expect(runtime.userHomeDir).toBe('/home/sudo-user');
    expect(runtime.happierHomeDir).toBe('/home/sudo-user/.happier');
  });

  it('expands ~/ daemon service home overrides against the provided HOME', async () => {
    const { resolveDaemonServiceCliRuntimeFromEnv } = await loadCliModule();
    const runtime = resolveDaemonServiceCliRuntimeFromEnv({
      processEnv: {
        ...process.env,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'darwin',
        HOME: '/scoped/home',
        USERPROFILE: '/scoped/home',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '~/service-home',
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '~/service-happier',
      },
    });

    expect(runtime.userHomeDir).toBe('/scoped/home/service-home');
    expect(runtime.happierHomeDir).toBe('/scoped/home/service-happier');
  });

  it.each(['start', 'restart'] as const)('fails closed when running service %s while a manually started daemon is already running', async (action) => {
    await withTempDir(`happier-service-${action}-owner-conflict-`, async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '200',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '300',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '40',
      });
      vi.resetModules();
      const controlClient = await import('@/daemon/controlClient');

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeFileSync(
        paths.installedPath,
        renderSystemdServiceUnit({
          description: 'Happier Daemon',
          execStart: ['/Users/tester/.happier/cli/current/happier', 'daemon', 'start-sync'],
          env: {
            HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_STARTUP_SOURCE: 'background-service',
            HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
            HAPPIER_ACTIVE_SERVER_ID: 'cloud',
            HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
          },
          wantedBy: 'default.target',
        }),
        'utf-8',
      );

      const manualOwnerState = {
        pid: fixtureDaemonPid(),
        httpPort: 43116,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual' as const,
      };
      writeDaemonState(manualOwnerState);
      vi.spyOn(controlClient, 'inspectDaemonRunningStateAndCleanupStaleState').mockResolvedValue({
        status: 'running',
        state: manualOwnerState,
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        error: string;
        message: string;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: [action, '--json'] });
        const payload = output.json();
        expect(payload.ok).toBe(false);
        expect(payload.error).toBe('owner_conflict');
        expect(payload.message).toContain('happier daemon stop');
        expect(payload.message).toContain('--takeover');
        expect(process.exitCode).toBe(1);
      } finally {
        output.restore();
      }
    });
  });

  it('treats an active wait-for-auth background service as a successful start when the current relay has no credentials', async () => {
    await withTempDir('happier-service-start-wait-for-auth-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '50',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      vi.doMock('node:child_process', async (importOriginal) => {
        const actual = await importOriginal<typeof import('node:child_process')>();
        return {
          ...actual,
          spawnSync: vi.fn((command: string, args: readonly string[] = []) => {
            if (command === 'systemctl' && args.includes('is-active')) {
              return { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') };
            }
            return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
          }),
        };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { clearDaemonStateForTestTeardown }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);
      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeValidInstalledDaemonServiceFile(paths.installedPath, happierHomeDir);
      clearDaemonStateForTestTeardown();

      const output = captureStdoutJsonOutput<{ ok: boolean; platform: string }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['start', '--json'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.platform).toBe('linux');
      } finally {
        output.restore();
      }
    });
  });

  it.each(['linux', 'darwin', 'win32'] as const)('settles %s service readiness from active evidence beyond both readiness windows', async (platform) => {
    await withTempDir('happier-service-start-delayed-owner-', async (homeDir) => {
      const daemonOwner = spawnDaemonLifecycleOwner();
      let ownerTimer: ReturnType<typeof setTimeout> | null = null;
      onTestFinished(async () => {
        if (ownerTimer) clearTimeout(ownerTimer);
        await daemonOwner.kill();
      });
      let expectedServiceLabel = '';
      let currentPublicReleaseChannel: PublicReleaseRingLabel = 'stable';
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: platform,
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '50',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_ACTIVE_GRACE_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      vi.doMock('node:child_process', async (importOriginal) => {
        const actual = await importOriginal<typeof import('node:child_process')>();
        return {
          ...actual,
          spawnSync: vi.fn((command: string, args: readonly string[] = []) => {
            if (isHappierTaskFolderListing(command, args)) {
              return { status: 0, stdout: Buffer.from('[]'), stderr: Buffer.from('') };
            }
            if (command === 'systemctl' && args.includes('is-active')) {
              return { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') };
            }
            // Native status queries can succeed for loaded but inactive services.
            if (command === 'launchctl' && args[0] === 'print') {
              return { status: 0, stdout: Buffer.from('state = waiting'), stderr: Buffer.from('') };
            }
            if (command === 'schtasks' && args[0] === '/Query') {
              return { status: 0, stdout: Buffer.from('Status: Ready\nScheduled Task State: Enabled\n'), stderr: Buffer.from('') };
            }
            const startsService = (command === 'systemctl' && (args.includes('start') || args.includes('restart')))
              || (command === 'launchctl' && (args[0] === 'bootstrap' || args[0] === 'kickstart'))
              || (command === 'schtasks' && args[0] === '/Run');
            // A late owner also lets the incorrect indefinite native wait settle,
            // so its RED is a wrong success rather than a test-runner timeout.
            if (startsService && ownerTimer === null) ownerTimer = setTimeout(() => {
              writeDaemonStateImpl?.({
                pid: daemonOwner.pid,
                httpPort: 43123,
                startedAt: Date.now(),
                startedWithCliVersion: configuration.currentCliVersion,
                startedWithPublicReleaseChannel: currentPublicReleaseChannel,
                startupSource: 'background-service',
                serviceLabel: expectedServiceLabel,
              });
            }, 400);
            return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
          }),
        };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { clearDaemonStateForTestTeardown, writeCredentialsLegacy, writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);
      writeDaemonStateImpl = writeDaemonState;

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      currentPublicReleaseChannel = runtime.channel === 'publicdev' ? 'dev' : runtime.channel;
      const paths = resolveDaemonServicePaths(runtime);
      expectedServiceLabel = paths.label;
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      const expectedPlan = planDaemonServiceInstall({
        ...runtime,
        mode: 'user',
        uid: runtime.uid ?? undefined,
      });
      writeFileSync(paths.installedPath, expectedPlan.files[0]?.content ?? '', 'utf-8');
      await writeCredentialsLegacy({ secret: new Uint8Array(32).fill(1), token: 'token-delayed-owner' });
      clearDaemonStateForTestTeardown();

      const output = captureStdoutJsonOutput<{ ok: boolean; platform: string }>();
      try {
        const start = runDaemonServiceCliCommand({ argv: ['start', '--json'] });
        if (platform === 'linux') {
          await start;
          expect(output.json()).toMatchObject({ ok: true, platform });
        } else {
          await start;
          expect(output.json()).toEqual({ ok: false, error: 'service_ownership_failed', serviceStep: 'wait',
            serviceStepStatus: 'deadline_elapsed', reason: 'deadline_elapsed' });
          expect(process.exitCode).toBe(1);
        }
      } finally {
        output.restore();
      }
    });
  });

  it('reports completed background service start and stop', async () => {
    await withTempDir('happier-service-start-stop-steps-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command, args = []) => (
        command === 'systemctl' && args.includes('is-active')
          ? { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') }
          : { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') }
      ));
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { clearDaemonStateForTestTeardown }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);
      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeValidInstalledDaemonServiceFile(paths.installedPath, happierHomeDir);
      clearDaemonStateForTestTeardown();

      const startOutput = captureStdout();
      try {
        await runDaemonServiceCliCommand({ argv: ['start'] });
      } finally {
        startOutput.restore();
      }
      expect(startOutput.text()).toContain('Background service started.');

      const stopOutput = captureStdout();
      try {
        await runDaemonServiceCliCommand({ argv: ['stop'] });
      } finally {
        stopOutput.restore();
      }
      expect(stopOutput.text()).toContain('Background service stopped.');
    });
  });

  it.each([
    { action: 'start', targetMode: 'default-following', channel: 'stable', explicit: false },
    { action: 'restart', targetMode: 'default-following', channel: 'stable', explicit: false },
    { action: 'restart', targetMode: 'pinned', channel: 'preview', explicit: false },
    { action: 'start', targetMode: 'default-following', channel: 'stable', explicit: true },
  ] as const)('keeps the expected launcher on $action ($targetMode, $channel, explicit=$explicit)', async ({ action, targetMode, channel, explicit }) => {
    await withConfiguredDaemonTestHome({ prefix: 'service-stable-launcher-', env: {
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_TARGET_MODE: targetMode,
      HAPPIER_DAEMON_SERVICE_CHANNEL: channel,
      HAPPIER_PUBLIC_RELEASE_CHANNEL: channel,
      HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
      HAPPIER_DAEMON_SERVICE_NODE_PATH: undefined,
      HAPPIER_DAEMON_SERVICE_ENTRY_PATH: undefined,
    } }, async ({ homeDir }) => {
      envScope.patch({ HAPPIER_FIRST_PARTY_INSTALL_HOME: homeDir });
      doMockChildProcessSpawnSync((_command, args = []) => ({
        status: 0,
        stdout: Buffer.from(args.includes('is-active') ? 'active' : ''),
        stderr: Buffer.from(''),
      }));
      const install = resolveInstalledFirstPartyComponentPaths({ componentId: 'happier-cli', channel, processEnv: process.env });
      const [shim] = await resolveDesiredShimTargets({ componentId: 'happier-daemon', channel, processEnv: process.env });
      const stableLauncher = shim?.shimPath ?? install.shimPaths[0];
      if (!stableLauncher) throw new Error('Missing fixture launcher path');
      mkdirSync(dirname(stableLauncher), { recursive: true });
      writeFileSync(stableLauncher, '', { mode: 0o755 });
      const versionedExecutable = join(install.installRoot, 'versions', '0.2.17', 'happier');
      const explicitEntry = join(homeDir, 'custom-entry.mjs');
      if (explicit) envScope.patch({
        HAPPIER_DAEMON_SERVICE_NODE_PATH: '/custom/node',
        HAPPIER_DAEMON_SERVICE_ENTRY_PATH: explicitEntry,
      });
      const invokingExecutable = process.execPath;
      process.execPath = versionedExecutable;
      try {
        vi.resetModules();
        const cli = await loadCliModule();
        const runtime = cli.resolveDaemonServiceCliRuntimeFromEnv();
        const paths = cli.resolveDaemonServicePaths(runtime);
        mkdirSync(dirname(paths.installedPath), { recursive: true });
        writeValidInstalledDaemonServiceFile(paths.installedPath, homeDir, {
          execStart: [stableLauncher, 'daemon', 'start-sync'],
          targetMode,
          releaseChannel: channel,
        });
        await cli.runDaemonServiceCliCommand({ argv: [action] });
        const command = readFileSync(paths.installedPath, 'utf8').split('\n').find((line) => line.startsWith('ExecStart='));
        expect(command).toContain(explicit ? '/custom/node' : stableLauncher);
        if (explicit) expect(command).toContain(explicitEntry);
        expect(command).not.toContain(versionedExecutable);
        if (targetMode === 'default-following') {
          const entries = await cli.resolveDaemonServiceListEntries(runtime, { mode: 'user' });
          expect(entries.find((entry) => entry.path === paths.installedPath)?.installedDefinitionMatchesExpected).toBe(true);
        }
      } finally {
        process.execPath = invokingExecutable;
      }
    });
  });

  it('restarts a drifted linux service on start so the running default-following service adopts the active relay', async () => {
    await withTempDir('happier-service-start-drifted-active-unit-', async (homeDir) => {
      const spawnedCommands: Array<{ command: string; args: readonly string[] }> = [];
      const happierHomeDir = `${homeDir}/.happier`;
      let expectedServiceLabel = '';
      let expectedCliVersion = '';
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;

      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
        HAPPIER_PUBLIC_RELEASE_CHANNEL: 'preview',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_ACTIVE_GRACE_TIMEOUT_MS: '0',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        spawnedCommands.push({ command, args });
        if (command === 'systemctl' && args.includes('restart')) {
          writeDaemonStateImpl?.({
            pid: fixtureDaemonPid(),
            httpPort: 43137,
            startedAt: Date.now(),
            startedWithCliVersion: expectedCliVersion,
            startedWithPublicReleaseChannel: 'preview',
            startupSource: 'background-service',
            serviceLabel: expectedServiceLabel,
            runtimeId: 'runtime-drifted-active-unit',
          });
        }
        if (command === 'systemctl' && args.includes('is-active')) {
          return { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') };
        }
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { clearDaemonStateForTestTeardown, writeCredentialsLegacy, writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);
      writeDaemonStateImpl = writeDaemonState;
      expectedCliVersion = configuration.currentCliVersion;

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      expectedServiceLabel = paths.label;
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeValidInstalledDaemonServiceFile(paths.installedPath, happierHomeDir, {
        releaseChannel: 'stable',
        targetMode: 'default-following',
      });
      await writeCredentialsLegacy({ secret: new Uint8Array(32).fill(1), token: 'token-drifted-active-unit' });
      clearDaemonStateForTestTeardown();

      const output = captureStdoutJsonOutput<{ ok: boolean; platform: string }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['start', '--json'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.platform).toBe('linux');
        expect(spawnedCommands.some((entry) => entry.command === 'systemctl' && entry.args.includes('restart'))).toBe(true);
      } finally {
        output.restore();
      }
    });
  });

  it('restarts a running default-following service on start when it is not active for the selected Home', async () => {
    await withTempDir('happier-service-start-running-default-following-wrong-relay-', async (homeDir) => {
      const spawnedCommands: Array<{ command: string; args: readonly string[] }> = [];
      const happierHomeDir = `${homeDir}/.happier`;
      let expectedServiceLabel = '';
      let expectedCliVersion = '';
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;

      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
        HAPPIER_PUBLIC_RELEASE_CHANNEL: 'preview',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_ACTIVE_GRACE_TIMEOUT_MS: '0',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        spawnedCommands.push({ command, args });
        if (command === 'systemctl' && args.includes('restart')) {
          writeDaemonStateImpl?.({
            pid: fixtureDaemonPid(),
            httpPort: 43138,
            startedAt: Date.now(),
            startedWithCliVersion: expectedCliVersion,
            startedWithPublicReleaseChannel: 'preview',
            startupSource: 'background-service',
            serviceLabel: expectedServiceLabel,
            runtimeId: 'runtime-default-following-restarted-for-active-relay',
          });
        }
        if (command === 'systemctl' && args.includes('is-active')) {
          return { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') };
        }
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { clearDaemonStateForTestTeardown, writeCredentialsLegacy, writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);
      writeDaemonStateImpl = writeDaemonState;
      expectedCliVersion = configuration.currentCliVersion;

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      expectedServiceLabel = paths.label;
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      const expectedPlan = planDaemonServiceInstall({
        platform: runtime.platform,
        mode: 'user',
        channel: runtime.channel,
        targetMode: runtime.targetMode,
        instanceId: runtime.instanceId,
        activeServerId: runtime.activeServerId,
        userHomeDir: runtime.userHomeDir,
        happierHomeDir: runtime.happierHomeDir,
        serverUrl: runtime.serverUrl,
        webappUrl: runtime.webappUrl,
        publicServerUrl: runtime.publicServerUrl,
        nodePath: runtime.nodePath,
        entryPath: runtime.entryPath,
      });
      writeFileSync(paths.installedPath, expectedPlan.files[0]?.content ?? '', 'utf-8');
      await writeCredentialsLegacy({ secret: new Uint8Array(32).fill(1), token: 'token-default-following-wrong-relay' });
      clearDaemonStateForTestTeardown();

      const output = captureStdoutJsonOutput<{ ok: boolean; platform: string }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['start', '--json'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.platform).toBe('linux');
        expect(spawnedCommands.some((entry) => entry.command === 'systemctl' && entry.args.includes('restart'))).toBe(true);
        expect(spawnedCommands.some((entry) => entry.command === 'systemctl' && entry.args.includes('start'))).toBe(false);
      } finally {
        output.restore();
      }
    });
  });

  it('uses extended Windows ownership wait defaults for background-service restarts', async () => {
    await withTempDir('happier-service-restart-win32-wait-budget-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      const observedWaitTimeouts: number[] = [];
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'win32',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command, args = []) => ({
        status: 0,
        stdout: Buffer.from(isHappierTaskFolderListing(command, args) ? '[]' : ''),
        stderr: Buffer.from(''),
      }));
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      vi.doMock('@/daemon/waitForDaemonRunningWithinBudget', async (importOriginal) => {
        const actual = await importOriginal<typeof import('@/daemon/waitForDaemonRunningWithinBudget')>();
        return {
          ...actual,
          waitForDaemonRunningWithinBudget: vi.fn(async (params: { timeoutMs: number }) => {
            observedWaitTimeouts.push(params.timeoutMs);
            return false;
          }),
        };
      });

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeCredentialsLegacy }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeValidInstalledWindowsDaemonServiceFile(paths.installedPath);
      await writeCredentialsLegacy({ secret: new Uint8Array(32).fill(1), token: 'token-win32-wait-budget' });

      await expect(runDaemonServiceCliCommand({ argv: ['restart'], commandPath: 'hdev service' })).rejects.toThrow(/hdev service status/i);
      expect(observedWaitTimeouts).toEqual([120_000, 60_000]);
    });
  });

  it('fails service restart when the background-service owner keeps the old release channel', async () => {
    await withTempDir('happier-service-restart-stale-owner-', async (homeDir) => {
      const daemonOwner = spawnDaemonLifecycleOwner();
      onTestFinished(async () => { await daemonOwner.kill(); });
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '50',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_ACTIVE_GRACE_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      vi.doMock('node:child_process', async (importOriginal) => {
        const actual = await importOriginal<typeof import('node:child_process')>();
        return {
          ...actual,
          spawnSync: vi.fn((command: string, args: readonly string[] = []) => {
            if (command === 'systemctl' && args.includes('is-active')) {
              return { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') };
            }
            return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
          }),
        };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      const expectedPlan = planDaemonServiceInstall({ ...runtime, mode: 'user', uid: runtime.uid ?? undefined });
      writeFileSync(paths.installedPath, expectedPlan.files[0]?.content ?? '', 'utf-8');

      writeDaemonState({
        pid: daemonOwner.pid,
        httpPort: 43127,
        startedAt: Date.now(),
        startedWithCliVersion: configuration.currentCliVersion,
        startedWithPublicReleaseChannel: 'preview',
        startupSource: 'background-service',
        serviceLabel: paths.label,
      });

      await expect(runDaemonServiceCliCommand({ argv: ['restart'] })).rejects.toThrow(/did not become the active daemon/i);
    });
  });

  it.each([
    { keepDisabled: false, hasDaemonOwner: true },
    { keepDisabled: true, hasDaemonOwner: true },
    { keepDisabled: true, hasDaemonOwner: false },
    { keepDisabled: false, hasDaemonOwner: true, queryTimesOut: true },
  ])('preserves a running Windows service across install and retry ($keepDisabled, $hasDaemonOwner; query timeout: $queryTimesOut)', async ({ keepDisabled, hasDaemonOwner, queryTimesOut }) => {
    await withTempDir('happier-service-install-win32-same-owner-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      const lifecycleEvents: string[] = [];
      const observedQueryTimeouts: Array<number | undefined> = [];
      const observedTaskStatusTimeouts: Array<number | undefined> = [];
      const expectedQueryTimeout = queryTimesOut ? 7_300 : undefined;
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'win32',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
        HAPPIER_WINDOWS_SCHTASKS_TIMEOUT_MS: queryTimesOut ? String(expectedQueryTimeout) : undefined,
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      const daemonOwner = spawnDaemonLifecycleOwner();
      try {
        vi.resetModules();
        vi.doMock('node:child_process', async (importOriginal) => {
          const actual = await importOriginal<typeof import('node:child_process')>();
          return {
            ...actual,
            spawnSync: vi.fn((command: string, args: readonly string[] = [], options?: { timeout?: number; encoding?: BufferEncoding | 'buffer' }) => {
              // Match spawnSync's string output contract so timeout diagnostics work on Windows too.
              const encode = (value: string) => options?.encoding && options.encoding !== 'buffer' ? value : Buffer.from(value);
              if (isHappierTaskFolderListing(command, args)) {
                return { status: 0, stdout: encode('[]'), stderr: encode('') };
              }
              if (command.endsWith('powershell.exe') && String(args.at(-1)).includes('RegisterTask')) {
                lifecycleEvents.push('registered');
              }
              if (isWindowsScheduledTaskStatusRead(command, args)) {
                observedQueryTimeouts.push(options?.timeout);
                if (queryTimesOut && options?.timeout) {
                  return { status: null, error: Object.assign(new Error('query timed out'), { code: 'ETIMEDOUT' }), stdout: encode(''), stderr: encode('') };
                }
                return { status: 0, stdout: encode(windowsNativeLauncherTaskStatusStdout(paths).toString('utf8')), stderr: encode('') };
              }
              if (command !== 'schtasks') {
                return { status: 0, stdout: encode(''), stderr: encode('') };
              }
              const action = String(args[0] ?? '');
              lifecycleEvents.push(action);
              if (action === '/Run' && writeDaemonStateImpl) {
                writeDaemonStateImpl({
                  pid: daemonOwner.pid,
                  httpPort: 43141,
                  startedAt: Date.now(),
                  startedWithCliVersion: configuration.currentCliVersion,
                  startedWithPublicReleaseChannel: currentPublicReleaseChannel,
                  startupSource: 'background-service',
                  serviceLabel: paths.label,
                  runtimeId: 'runtime-win32-install',
                });
              }
              if (action === '/Query') {
                observedTaskStatusTimeouts.push(options?.timeout);
                return {
                  status: 0,
                  stdout: encode('Status: Running\nScheduled Task State: Enabled\n'),
                  stderr: encode(''),
                };
              }
              return { status: 0, stdout: encode(''), stderr: encode('') };
            }),
          };
        });
        vi.doMock('./commandExistsInPath', () => ({
          commandExistsInPath: vi.fn(() => true),
        }));

        const controlClient = await import('@/daemon/controlClient');
        const [{ clearDaemonStateForTestTeardown, writeDaemonState }, { configuration }] = await Promise.all([
          import('@/persistence'),
          import('@/configuration'),
        ]);
        vi.spyOn(controlClient, 'stopDaemon').mockImplementation(async () => {
          lifecycleEvents.push('stopDaemon');
          await clearDaemonStateForTestTeardown();
          return { status: 'stopped', method: 'graceful' };
        });

        const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }] = await Promise.all([
          loadCliModule(),
        ]);
        writeDaemonStateImpl = writeDaemonState;

        const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
        const paths = resolveDaemonServicePaths(runtime);
        const currentPublicReleaseChannel = runtime.channel === 'publicdev' ? 'dev' : runtime.channel;
        mkdirSync(dirname(paths.installedPath), { recursive: true });
        writeValidInstalledWindowsDaemonServiceFile(paths.installedPath);
        if (hasDaemonOwner) writeDaemonState({
          pid: daemonOwner.pid,
          httpPort: 43140,
          startedAt: Date.now(),
          startedWithCliVersion: configuration.currentCliVersion,
          startedWithPublicReleaseChannel: currentPublicReleaseChannel,
          startupSource: 'background-service',
          serviceLabel: paths.label,
          runtimeId: 'runtime-win32-existing',
        });

        const output = captureStdoutJsonOutput<{ ok: boolean; platform: string }>();
        try {
          if (queryTimesOut) {
            await expect(runDaemonServiceCliCommand({ argv: ['install', '--yes'] }))
              .rejects.toThrow(/did not become the active daemon/i);
            expect(observedQueryTimeouts.length).toBeGreaterThan(0);
            expect(new Set(observedQueryTimeouts)).toEqual(new Set([expectedQueryTimeout]));
            if (queryTimesOut) expect(observedTaskStatusTimeouts).not.toContain(undefined);
            expect(observedTaskStatusTimeouts).toContain(expectedQueryTimeout);
            return;
          }
          await runDaemonServiceCliCommand({ argv: ['install', '--yes', '--json', ...(keepDisabled ? ['--keep-disabled'] : [])] });
          const payload = output.json();
          expect(payload.ok).toBe(true);
          expect(payload.platform).toBe('win32');
          expect(observedQueryTimeouts.length).toBeGreaterThan(0);
          expect(new Set(observedQueryTimeouts)).toEqual(new Set([expectedQueryTimeout]));
          expect(observedTaskStatusTimeouts).toContain(expectedQueryTimeout);
        } finally {
          output.restore();
        }

        const stopIndex = lifecycleEvents.indexOf('stopDaemon');
        const createIndex = lifecycleEvents.indexOf('registered');
        const runIndex = lifecycleEvents.indexOf('/Run');
        if (hasDaemonOwner) expect(stopIndex).toBeGreaterThanOrEqual(0);
        else expect(stopIndex).toBe(-1);
        expect(createIndex).toBeGreaterThan(stopIndex);
        expect(runIndex).toBeGreaterThan(createIndex);

        const repeated = captureStdoutJsonOutput<{ ok: boolean }>();
        try {
          await runDaemonServiceCliCommand({ argv: ['install', '--yes', '--json', ...(keepDisabled ? ['--keep-disabled'] : [])] });
          expect(repeated.json().ok).toBe(true);
          const { readDaemonState } = await import('@/persistence');
          expect(await readDaemonState()).toMatchObject({ runtimeId: 'runtime-win32-install' });
          const repeatedStopIndex = lifecycleEvents.lastIndexOf('stopDaemon');
          const repeatedRunIndex = lifecycleEvents.lastIndexOf('/Run');
          expect(repeatedStopIndex).toBeGreaterThan(stopIndex);
          expect(repeatedRunIndex).toBeGreaterThan(repeatedStopIndex);
        } finally {
          repeated.restore();
        }
      } finally {
        expect(await daemonOwner.kill()).toBe(true);
      }
    });
  });

  it('stops the current Windows service owner before restarting the same service label', async () => {
    await withTempDir('happier-service-restart-win32-same-owner-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      const lifecycleEvents: string[] = [];
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'win32',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_PUBLIC_RELEASE_CHANNEL: 'preview',
        HAPPIER_DAEMON_SERVICE_CHANNEL: 'preview',
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      const daemonOwner = spawnDaemonLifecycleOwner();
      try {
        vi.resetModules();
        vi.doMock('node:child_process', async (importOriginal) => {
          const actual = await importOriginal<typeof import('node:child_process')>();
          return {
            ...actual,
            spawnSync: vi.fn((command: string, args: readonly string[] = []) => {
              if (isHappierTaskFolderListing(command, args)) {
                return { status: 0, stdout: Buffer.from(JSON.stringify(['\\' + paths.label])), stderr: Buffer.from('') };
              }
              if (command === 'schtasks' && args.includes('/XML')) {
                return { status: 0, stdout: Buffer.from(`<Task><Actions><Exec><Arguments>-File &quot;${paths.installedPath}&quot;</Arguments></Exec></Actions></Task>`), stderr: Buffer.from('') };
              }
              if (command !== 'schtasks') {
                return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
              }
              const action = String(args[0] ?? '');
              if (action !== '/Query') lifecycleEvents.push(action);
              if (action === '/Run' && writeDaemonStateImpl) {
                writeDaemonStateImpl({
                  pid: daemonOwner.pid,
                  httpPort: 43143,
                  startedAt: Date.now(),
                  startedWithCliVersion: configuration.currentCliVersion,
                  startedWithPublicReleaseChannel: currentPublicReleaseChannel,
                  startupSource: 'background-service',
                  serviceLabel: paths.label,
                  runtimeId: 'runtime-win32-restarted',
                });
              }
              if (action === '/Query') {
                return {
                  status: 0,
                  stdout: Buffer.from('Status: Running\nScheduled Task State: Enabled\n'),
                  stderr: Buffer.from(''),
                };
              }
              return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
            }),
          };
        });
        vi.doMock('./commandExistsInPath', () => ({
          commandExistsInPath: vi.fn(() => true),
        }));

        const controlClient = await import('@/daemon/controlClient');
        const [{ clearDaemonStateForTestTeardown, writeDaemonState }, { configuration }] = await Promise.all([
          import('@/persistence'),
          import('@/configuration'),
        ]);
        vi.spyOn(controlClient, 'stopDaemon').mockImplementation(async () => {
          lifecycleEvents.push('stopDaemon');
          await clearDaemonStateForTestTeardown();
          return { status: 'stopped', method: 'graceful' };
        });

        const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }] = await Promise.all([
          loadCliModule(),
        ]);
        writeDaemonStateImpl = writeDaemonState;

        const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
        const paths = resolveDaemonServicePaths(runtime);
        const currentPublicReleaseChannel = runtime.channel === 'publicdev' ? 'dev' : runtime.channel;
        mkdirSync(dirname(paths.installedPath), { recursive: true });
        writeValidInstalledWindowsDaemonServiceFile(paths.installedPath, { releaseChannel: 'preview' });
        writeDaemonState({
          pid: daemonOwner.pid,
          httpPort: 43142,
          startedAt: Date.now(),
          startedWithCliVersion: configuration.currentCliVersion,
          startedWithPublicReleaseChannel: 'stable',
          startupSource: 'background-service',
          serviceLabel: paths.label,
          runtimeId: 'runtime-win32-stale-owner',
        });

        const output = captureStdoutJsonOutput<{ ok: boolean; platform: string }>();
        try {
          await runDaemonServiceCliCommand({ argv: ['restart', '--json'] });
          const payload = output.json();
          expect(payload.ok).toBe(true);
          expect(payload.platform).toBe('win32');
        } finally {
          output.restore();
        }

        expect(lifecycleEvents.slice(0, 3)).toEqual(['stopDaemon', '/End', '/Run']);
      } finally {
        expect(await daemonOwner.kill()).toBe(true);
      }
    });
  });

  it('transfers the current Windows service owner before installer-driven service stop', async () => {
    await withTempDir('happier-service-stop-win32-transfer-owner-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      const lifecycleEvents: string[] = [];
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'win32',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
      });
      const daemonOwner = spawnDaemonLifecycleOwner();
      try {
        vi.resetModules();
        vi.doMock('node:child_process', async (importOriginal) => {
          const actual = await importOriginal<typeof import('node:child_process')>();
          return {
            ...actual,
            spawnSync: vi.fn((command: string, args: readonly string[] = []) => {
              if (isHappierTaskFolderListing(command, args)) {
                return { status: 0, stdout: Buffer.from(JSON.stringify(['\\' + paths.label])), stderr: Buffer.from('') };
              }
              if (command === 'powershell.exe' && args.some((arg) => arg.includes('Stop-ScheduledTask'))) {
                lifecycleEvents.push('stopTask');
                return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
              }
              if (command === 'schtasks' && args.includes('/XML')) {
                return { status: 0, stdout: Buffer.from(`<Task><Actions><Exec><Arguments>-File &quot;${paths.installedPath}&quot;</Arguments></Exec></Actions></Task>`), stderr: Buffer.from('') };
              }
              if (command === 'schtasks' && args[0] === '/Query') {
                return { status: 0, stdout: Buffer.from('Status: Running\nScheduled Task State: Enabled\n'), stderr: Buffer.from('') };
              }
              if (command === 'schtasks') lifecycleEvents.push(String(args[0] ?? ''));
              return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
            }),
          };
        });
        vi.doMock('./commandExistsInPath', () => ({
          commandExistsInPath: vi.fn(() => true),
        }));

        const controlClient = await import('@/daemon/controlClient');
        const [{ clearDaemonStateForTestTeardown, writeDaemonState }, { configuration }] = await Promise.all([
          import('@/persistence'),
          import('@/configuration'),
        ]);
        const stopSpy = vi.spyOn(controlClient, 'stopDaemon').mockImplementation(async () => {
          lifecycleEvents.push('stopDaemon');
          await clearDaemonStateForTestTeardown();
          return { status: 'stopped', method: 'graceful' };
        });

        const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }] = await Promise.all([
          loadCliModule(),
        ]);
        const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
        const paths = resolveDaemonServicePaths(runtime);
        mkdirSync(dirname(paths.installedPath), { recursive: true });
        writeValidInstalledWindowsDaemonServiceFile(paths.installedPath);
        writeDaemonState({
          pid: daemonOwner.pid,
          httpPort: 43144,
          startedAt: Date.now(),
          startedWithCliVersion: configuration.currentCliVersion,
          startupSource: 'background-service',
          serviceLabel: paths.label,
          runtimeId: 'runtime-win32-transfer-owner',
        });

        const output = captureStdoutJsonOutput<{ ok: boolean; platform: string }>();
        try {
          await runDaemonServiceCliCommand({
            argv: ['stop', '--json'],
          });
          expect(output.json()).toEqual(expect.objectContaining({ ok: true, platform: 'win32' }));
        } finally {
          output.restore();
        }

        expect(stopSpy).toHaveBeenCalledWith();
        expect(lifecycleEvents.slice(0, 2)).toEqual(['stopDaemon', 'stopTask']);

        stopSpy.mockClear();
        lifecycleEvents.length = 0;
        writeDaemonState({
          pid: daemonOwner.pid,
          httpPort: 43145,
          startedAt: Date.now(),
          startedWithCliVersion: configuration.currentCliVersion,
          startupSource: 'background-service',
          serviceLabel: paths.label,
          runtimeId: 'runtime-win32-permanent-stop-owner',
        });
        const permanentStopOutput = captureStdoutJsonOutput<{ ok: boolean; platform: string }>();
        try {
          await runDaemonServiceCliCommand({ argv: ['stop', '--json'] });
          expect(permanentStopOutput.json()).toEqual(expect.objectContaining({ ok: true, platform: 'win32' }));
        } finally {
          permanentStopOutput.restore();
        }

        expect(stopSpy.mock.calls).toEqual([[]]);
        expect(lifecycleEvents.slice(0, 2)).toEqual(['stopDaemon', 'stopTask']);
      } finally {
        expect(await daemonOwner.kill()).toBe(true);
      }
    });
  });

  it.each([
    ['uninstall', 'drained'],
    ['uninstall', 'incomplete'],
    ['repair', 'drained'],
    ['repair', 'incomplete'],
    ['uninstall-all', 'drained'],
  ] as const)('Windows %s waits for the tracked Session drain: %s', async (action, drain) => {
    const homeUrl = 'https://localhost:61991';
    await withConfiguredDaemonTestHome({
      prefix: 'happier-service-uninstall-win32-',
      env: {
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'win32',
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
        HAPPIER_SERVER_URL: homeUrl,
        HAPPIER_PUBLIC_SERVER_URL: homeUrl,
        HAPPIER_WEBAPP_URL: homeUrl,
        HAPPIER_LOCAL_SERVER_URL: homeUrl,
        HAPPIER_ACTIVE_SERVER_ID: 'cloud',
        PATH: process.env.PATH,
      },
    }, async ({ homeDir }) => {
      const fixtureBin = join(homeDir, 'scheduler-bin');
      mkdirSync(fixtureBin);
      // The service manager probes PATH before invoking the mocked Scheduler boundary.
      for (const command of ['schtasks', 'schtasks.exe', 'powershell.exe']) {
        writeFileSync(join(fixtureBin, command), '', { mode: 0o700 });
      }
      process.env.PATH = [fixtureBin, process.env.PATH].filter(Boolean).join(delimiter);
      const daemonOwner = spawnDaemonLifecycleOwner();
      const { spawn } = await import('node:child_process');
      const runner = spawn(process.execPath, ['-e', "process.send('ready'); setInterval(() => {}, 1000)"], {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });
      const exited = once(runner, 'exit');
      let closeControl: (() => Promise<void>) | undefined;
      try {
        await once(runner, 'message');
        vi.resetModules();
        const events: string[] = [];
        const runnerExited = () => runner.exitCode !== null || runner.signalCode !== null;
        let installedPath = '';
        let taskName = '';
        let nativePaths: WindowsNativeTaskPaths | undefined;
        vi.doMock('node:child_process', async (importOriginal) => {
          const actual = await importOriginal<typeof import('node:child_process')>();
          return {
            ...actual,
            spawnSync(command: string, args: readonly string[] = [], options?: { encoding?: BufferEncoding | 'buffer' }) {
              if (command !== 'schtasks' && command !== 'powershell.exe') {
                return Reflect.apply(actual.spawnSync, actual, [command, args, options]);
              }
              let stdout = '';
              if (isHappierTaskFolderListing(command, args)) {
                stdout = JSON.stringify([`\\${taskName}`]);
              } else if (isWindowsScheduledTaskStatusRead(command, args) && nativePaths) {
                stdout = windowsNativeLauncherTaskStatusStdout(nativePaths).toString('utf8');
              } else if (command === 'schtasks' && args.includes('/XML')) {
                stdout = `<Task><Actions><Exec><Command>powershell.exe</Command><Arguments>-File &quot;${installedPath}&quot;</Arguments></Exec></Actions></Task>`;
              } else if (command === 'schtasks' && args[0]?.toLowerCase() === '/query') {
                stdout = 'Status: Running\nScheduled Task State: Enabled\n';
              }
              if ((command === 'schtasks' && args[0]?.toLowerCase() === '/delete')
                || (command === 'powershell.exe' && args.some((arg) => arg.includes('Unregister-ScheduledTask')))) {
                events.push(runnerExited() ? 'unregistered after runner exit' : 'unregistered with live runner');
              }
              const encode = (value: string) => options?.encoding && options.encoding !== 'buffer' ? value : Buffer.from(value);
              return { status: 0, stdout: encode(stdout), stderr: encode('') };
            },
          };
        });
        const [
          { createDaemonControlApp }, { createStopSession }, { readProcessIdentityByPid },
          { legacyPidSessionTrackingKey }, { waitForTrackedRunnerProcessesExit },
          { writeDaemonState }, { configuration },
        ] = await Promise.all([
          import('@/daemon/controlServer'), import('@/daemon/sessions/stopSession'), import('@/daemon/processIdentity'),
          import('@/daemon/sessions/sessionTrackingKey'), import('@/daemon/sessions/waitForTrackedRunnerProcessesExit'),
          import('@/persistence'), import('@/configuration'),
        ]);
        const pid = runner.pid;
        if (!pid) throw new Error('Tracked Session runner did not publish its PID');
        const identity = await readProcessIdentityByPid(pid);
        if (identity?.processStartTimeMs === undefined) throw new Error('Tracked Session runner has no process identity');
        const tracked = {
          trackingKey: legacyPidSessionTrackingKey(pid), startedBy: 'daemon' as const, pid,
          happySessionId: 'service-uninstall-session', childProcess: runner, processStartTimeMs: identity.processStartTimeMs,
        };
        const runners = new Map([[tracked.trackingKey, tracked]]);
        const kill = process.kill.bind(process);
        if (drain === 'incomplete') {
          // Hold the OS signal boundary so the actual runner stays live through the real drain.
          vi.spyOn(process, 'kill').mockImplementation((target, signal) => {
            if (target === pid && (signal === 'SIGTERM' || signal === 'SIGKILL')) return true;
            if (target === daemonOwner.pid && (signal === 'SIGTERM' || signal === 'SIGKILL')) events.push('forced daemon stop');
            return kill(target, signal);
          });
        }
        const stopSession = createStopSession({
          trackedSessionsByKey: runners,
          waitForTrackedRunnersExit: ({ runners }) => waitForTrackedRunnerProcessesExit({
            runners: runners.map(({ tracked }) => tracked),
            timeoutMs: drain === 'incomplete' ? 0 : configuration.daemonStopSessionWaitForExitMs,
            pollIntervalMs: configuration.daemonStopSessionWaitForExitPollIntervalMs,
          }),
        });
        let daemonExit: Promise<boolean> | undefined;
        const token = 'service-uninstall-control-token';
        const app = createDaemonControlApp({
          getChildren: () => [...runners.values()],
          machineId: 'machine_local',
          stopSession: (sessionId, _intent, signal) => stopSession(sessionId, {
            metadataContext: { credentials: { token, encryption: null }, currentness: { signal } },
          }),
          spawnSession: async () => ({ type: 'success', sessionId: 'unused' }),
          requestShutdown: () => { events.push('graceful daemon stop'); daemonExit = daemonOwner.kill(); },
          onHappySessionWebhook: () => {},
          controlToken: token,
        });
        closeControl = () => app.close();
        const address = await app.listen({ port: 0, host: '127.0.0.1' });
        const { runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths } = await loadCliModule();
        const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
        const targetMode = action === 'uninstall' ? 'default-following' : 'pinned';
        const instanceId = action === 'uninstall-all' ? 'other-home' : runtime.instanceId;
        const paths = resolveDaemonServicePaths({ ...runtime, targetMode, instanceId });
        mkdirSync(dirname(paths.installedPath), { recursive: true });
        const installation = planDaemonServiceInstall({
          ...runtime, targetMode, instanceId, mode: 'user', uid: runtime.uid ?? undefined, activeServerId: instanceId,
        });
        expect(installation.files[0]?.path).toBe(paths.installedPath);
        writeFileSync(paths.installedPath, installation.files[0]!.content);
        const removeByRepair = async () => {
          const { applyBackgroundServiceRepairPlan, buildBackgroundServiceRepairPlan } = await import('@/diagnostics/backgroundServiceRepair');
          const defaultPaths = resolveDaemonServicePaths(runtime);
          writeValidInstalledWindowsDaemonServiceFile(defaultPaths.installedPath);
          const serviceFacts = {
            platform: 'win32',
            mode: 'user',
            verification: 'verified',
            installed: true,
            happierHomeDir: runtime.happierHomeDir,
            releaseChannel: runtime.channel,
          } as const;
          const plan = buildBackgroundServiceRepairPlan({
            currentReleaseChannel: runtime.channel,
            currentServerId: runtime.instanceId,
            currentHappierHomeDir: runtime.happierHomeDir,
            preferredMode: 'user',
            services: [
              { ...serviceFacts, serverId: 'default', name: 'Default', targetMode: 'default-following',
                label: defaultPaths.taskName, path: defaultPaths.installedPath },
              { ...serviceFacts, serverId: runtime.instanceId, name: 'Pinned', targetMode: 'pinned',
                label: paths.taskName, path: paths.installedPath },
            ],
          });
          expect(plan.actions).toEqual([
            expect.objectContaining({ kind: 'remove-service', service: expect.objectContaining({ installedPath: paths.installedPath }) }),
          ]);
          const result = await applyBackgroundServiceRepairPlan(plan, { ...runtime, systemUser: '' });
          expect(result.executedActions).toEqual([`remove:${paths.taskName}`]);
          expect(existsSync(defaultPaths.installedPath)).toBe(true);
        };
        const remove = () => action === 'repair'
          ? removeByRepair()
          : runDaemonServiceCliCommand({ argv: ['uninstall', '--json', ...(action === 'uninstall-all' ? ['--all', '--yes'] : [])] });
        installedPath = paths.installedPath;
        taskName = paths.taskName;
        nativePaths = paths;
        const publishedState: DaemonLocallyPersistedState = {
          pid: daemonOwner.pid, httpPort: Number(new URL(address).port), startedAt: Date.now(),
          startedWithCliVersion: configuration.currentCliVersion, startupSource: 'background-service',
          serviceLabel: paths.label, controlToken: token,
        };
        if (action === 'uninstall-all') {
          const { resolveDaemonStateCandidatePaths } = await import('@/daemon/ownership/daemonOwnershipPaths');
          const ownerDirectory = join(configuration.serversDir, instanceId);
          const [statePath] = resolveDaemonStateCandidatePaths({ serverDir: ownerDirectory });
          mkdirSync(ownerDirectory, { recursive: true });
          writeFileSync(statePath!, JSON.stringify(publishedState));
        } else {
          writeDaemonState(publishedState);
        }

        const output = captureStdoutJsonOutput<{ ok: boolean }>();
        try {
          if (drain === 'drained') {
            await remove();
            if (action === 'uninstall-all') expect(output.json()).toMatchObject({ ok: true, removed: 1 });
            expect(existsSync(paths.installedPath)).toBe(false);
            expect(events[0]).toBe('graceful daemon stop');
            expect(events.slice(1).length).toBeGreaterThan(0);
            expect(new Set(events.slice(1))).toEqual(new Set(['unregistered after runner exit']));
            expect(await daemonExit).toBe(true);
            if (action === 'uninstall') expect(output.json()).toMatchObject({ ok: true });
          } else {
            const failure = action === 'repair' ? remove() : runDaemonServiceCliCommand({ argv: ['uninstall'] });
            await expect(failure).rejects.toThrow(/tracked Sessions did not stop/i);
            expect(events).toEqual([]);
            expect(runnerExited()).toBe(false);
            expect(existsSync(paths.installedPath)).toBe(true);
            expect(process.kill(daemonOwner.pid, 0)).toBe(true);
          }
        } finally {
          output.restore();
        }
      } finally {
        vi.restoreAllMocks();
        if (runner.exitCode === null && runner.signalCode === null) runner.kill('SIGKILL');
        await exited;
        await daemonOwner.kill();
        await closeControl?.();
      }
    });
  });

  it('allows taking over a manual daemon when starting a background service with --takeover', async () => {
    await withTempDir('happier-service-start-owner-takeover-', async (homeDir) => {
      stopDaemonMock.mockReset();
      let ownerWritten = false;
      let expectedServiceLabel = '';
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        if (command === 'systemctl' && args.includes('is-active')) {
          return ownerWritten
            ? { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') }
            : { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('inactive') };
        }
        writeDaemonStateImpl?.({
          pid: fixtureDaemonPid(),
          httpPort: 43122,
          startedAt: Date.now(),
          startedWithCliVersion: configuration.currentCliVersion,
          startupSource: 'background-service',
          serviceLabel: expectedServiceLabel,
        });
        ownerWritten = true;
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      const controlClient = await import('@/daemon/controlClient');
      vi.spyOn(controlClient, 'stopDaemon').mockImplementation(stopDaemonMock);

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      expectedServiceLabel = paths.label;
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeFileSync(
        paths.installedPath,
        renderSystemdServiceUnit({
          description: 'Happier Daemon',
          execStart: ['/Users/tester/.happier/cli/current/happier', 'daemon', 'start-sync'],
          env: {
            HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_STARTUP_SOURCE: 'background-service',
            HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
            HAPPIER_ACTIVE_SERVER_ID: 'cloud',
            HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
          },
          wantedBy: 'default.target',
        }),
        'utf-8',
      );
      writeDaemonStateImpl = writeDaemonState;

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43119,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual',
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        warning?: string;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['start', '--json', '--takeover'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.warning).toContain('Taking over the current manual daemon');
        expect(stopDaemonMock).toHaveBeenCalledTimes(1);
      } finally {
        output.restore();
      }
    });
  });

  it('allows taking over a legacy manual daemon without startup metadata when starting a background service with --takeover', async () => {
    await withTempDir('happier-service-start-owner-legacy-takeover-', async (homeDir) => {
      stopDaemonMock.mockReset();
      let ownerWritten = false;
      let expectedServiceLabel = '';
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        if (command === 'systemctl' && args.includes('is-active')) {
          return ownerWritten
            ? { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') }
            : { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('inactive') };
        }
        writeDaemonStateImpl?.({
          pid: fixtureDaemonPid(),
          httpPort: 43123,
          startedAt: Date.now(),
          startedWithCliVersion: configuration.currentCliVersion,
          startupSource: 'background-service',
          serviceLabel: expectedServiceLabel,
        });
        ownerWritten = true;
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      const controlClient = await import('@/daemon/controlClient');
      vi.spyOn(controlClient, 'stopDaemon').mockImplementation(stopDaemonMock);

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      expectedServiceLabel = paths.label;
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeFileSync(
        paths.installedPath,
        renderSystemdServiceUnit({
          description: 'Happier Daemon',
          execStart: ['/Users/tester/.happier/cli/current/happier', 'daemon', 'start-sync'],
          env: {
            HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_STARTUP_SOURCE: 'background-service',
            HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
            HAPPIER_ACTIVE_SERVER_ID: 'cloud',
            HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
          },
          wantedBy: 'default.target',
        }),
        'utf-8',
      );
      writeDaemonStateImpl = writeDaemonState;

      await writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43124,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startedWithPublicReleaseChannel: 'stable',
        runtimeId: 'runtime-legacy-manual',
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        warning?: string;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['start', '--json', '--takeover'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.warning).toContain('Taking over the current manual daemon');
        expect(stopDaemonMock).toHaveBeenCalledTimes(1);
      } finally {
        output.restore();
      }
    });
  });

  it('restores the manual daemon when service start takeover does not switch relay ownership', async () => {
    await withTempDir('happier-service-start-owner-takeover-postcondition-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '200',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '300',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '40',
      });
      vi.resetModules();
      doMockChildProcessSpawnSync(() => ({ status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') }));
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      vi.doMock('@/daemon/restartDaemonAndWait', () => ({
        restartDaemonAndWait: restartDaemonAndWaitMock,
      }));

      const controlClient = await import('@/daemon/controlClient');
      vi.spyOn(controlClient, 'stopDaemon').mockImplementation(stopDaemonMock);

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeFileSync(
        paths.installedPath,
        renderSystemdServiceUnit({
          description: 'Happier Daemon',
          execStart: ['/Users/tester/.happier/cli/current/happier', 'daemon', 'start-sync'],
          env: {
            HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_STARTUP_SOURCE: 'background-service',
            HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
            HAPPIER_ACTIVE_SERVER_ID: 'cloud',
            HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
          },
          wantedBy: 'default.target',
        }),
        'utf-8',
      );

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43120,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual',
      });

      await expect(runDaemonServiceCliCommand({ argv: ['start', '--takeover'] })).rejects.toThrow(/did not become the active daemon/i);
      expect(stopDaemonMock).toHaveBeenCalledTimes(1);
      expect(restartDaemonAndWaitMock).toHaveBeenCalledTimes(1);
    });
  });

  it('allows restarting the currently owning background service label', async () => {
    await withTempDir('happier-service-restart-same-owner-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'darwin',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
      });
      vi.resetModules();
      // The daemon marker and the OS-registered launchd job must both exist.
      doMockChildProcessSpawnSync((command, args = []) => ({
        status: command === 'launchctl' && args[0] === 'print' ? 0 : 1,
        stdout: Buffer.from(command === 'launchctl' && args[0] === 'print' ? 'state = running\n' : ''),
        stderr: Buffer.from(''),
      }));

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);
      const { resolveDaemonServiceInstallRuntimeTarget } = await import('./resolveDaemonServiceInstallRuntimeTarget');

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      const installRuntimeTarget = await resolveDaemonServiceInstallRuntimeTarget({
        currentExecPath: process.execPath,
        explicitNodePath: process.env.HAPPIER_DAEMON_SERVICE_NODE_PATH ?? '',
        explicitEntryPath: process.env.HAPPIER_DAEMON_SERVICE_ENTRY_PATH ?? '',
        targetMode: runtime.targetMode,
        processEnv: process.env,
      });
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      const expectedInstallPlan = planDaemonServiceInstall({
        platform: runtime.platform,
        channel: runtime.channel,
        targetMode: runtime.targetMode,
        instanceId: runtime.instanceId,
        activeServerId: runtime.activeServerId,
        uid: runtime.uid ?? undefined,
        userHomeDir: runtime.userHomeDir,
        happierHomeDir: runtime.happierHomeDir,
        serverUrl: runtime.serverUrl,
        webappUrl: runtime.webappUrl,
        publicServerUrl: runtime.publicServerUrl,
        nodePath: installRuntimeTarget.nodePath,
        entryPath: installRuntimeTarget.entryPath,
      });
      writeFileSync(paths.installedPath, expectedInstallPlan.files[0]?.content ?? '', 'utf-8');

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43117,
        startedAt: Date.now(),
        startedWithCliVersion: configuration.currentCliVersion,
        startedWithPublicReleaseChannel: 'stable',
        startupSource: 'background-service',
        serviceLabel: paths.label,
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        plan?: { commands: Array<{ cmd: string; args: string[] }> };
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['restart', '--dry-run', '--json'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.plan?.commands).toEqual([
          {
            cmd: 'launchctl',
            args: ['kickstart', '-k', `gui/${process.getuid?.() ?? 0}/${paths.label}`],
          },
        ]);
      } finally {
        output.restore();
      }
    });
  });

  it('treats an active wait-for-auth background service as a successful restart when the current relay has no credentials', async () => {
    await withTempDir('happier-service-restart-wait-for-auth-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '50',
        HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      vi.doMock('node:child_process', async (importOriginal) => {
        const actual = await importOriginal<typeof import('node:child_process')>();
        return {
          ...actual,
          spawnSync: vi.fn((command: string, args: readonly string[] = []) => {
            if (command === 'systemctl' && args.includes('is-active')) {
              return { status: 0, stdout: Buffer.from('active'), stderr: Buffer.from('') };
            }
            return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
          }),
        };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { clearDaemonStateForTestTeardown }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);
      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeValidInstalledDaemonServiceFile(paths.installedPath, happierHomeDir);
      clearDaemonStateForTestTeardown();

      const output = captureStdoutJsonOutput<{ ok: boolean; platform: string }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['restart', '--json'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.platform).toBe('linux');
      } finally {
        output.restore();
      }
    });
  });
  it('allows starting the currently owning background service label without rebootstrap', async () => {
    await withTempDir('happier-service-start-same-owner-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'darwin',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();
      // The daemon marker and the OS-registered launchd job must both exist.
      doMockChildProcessSpawnSync((command, args = []) => ({
        status: command === 'launchctl' && args[0] === 'print' ? 0 : 1,
        stdout: Buffer.from(command === 'launchctl' && args[0] === 'print' ? 'state = running\n' : ''),
        stderr: Buffer.from(''),
      }));

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }, controlClient] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
        import('@/daemon/controlClient'),
      ]);
      const { resolveDaemonServiceInstallRuntimeTarget } = await import('./resolveDaemonServiceInstallRuntimeTarget');

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      const installRuntimeTarget = await resolveDaemonServiceInstallRuntimeTarget({
        currentExecPath: process.execPath,
        explicitNodePath: process.env.HAPPIER_DAEMON_SERVICE_NODE_PATH ?? '',
        explicitEntryPath: process.env.HAPPIER_DAEMON_SERVICE_ENTRY_PATH ?? '',
        targetMode: runtime.targetMode,
        processEnv: process.env,
      });
      const expectedInstallPlan = planDaemonServiceInstall({
        platform: runtime.platform,
        channel: runtime.channel,
        targetMode: runtime.targetMode,
        instanceId: runtime.instanceId,
        activeServerId: runtime.activeServerId,
        uid: runtime.uid ?? undefined,
        userHomeDir: runtime.userHomeDir,
        happierHomeDir: runtime.happierHomeDir,
        serverUrl: runtime.serverUrl,
        webappUrl: runtime.webappUrl,
        publicServerUrl: runtime.publicServerUrl,
        nodePath: installRuntimeTarget.nodePath,
        entryPath: installRuntimeTarget.entryPath,
      });
      writeFileSync(paths.installedPath, expectedInstallPlan.files[0]?.content ?? '', 'utf-8');

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43127,
        startedAt: Date.now(),
        startedWithCliVersion: configuration.currentCliVersion,
        startedWithPublicReleaseChannel: 'stable',
        startupSource: 'background-service',
        serviceLabel: paths.label,
      });
      vi.spyOn(controlClient, 'inspectDaemonRunningStateAndCleanupStaleState').mockResolvedValue({
        status: 'running',
        state: {
          pid: fixtureDaemonPid(),
          httpPort: 43129,
          startedAt: Date.now(),
          startedWithCliVersion: configuration.currentCliVersion,
          startedWithPublicReleaseChannel: 'stable',
          startupSource: 'background-service',
          serviceLabel: paths.label,
        },
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        plan?: { commands: Array<{ cmd: string; args: string[] }> };
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['start', '--dry-run', '--json'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.plan?.commands).toEqual([
          {
            cmd: 'launchctl',
            args: ['kickstart', '-k', `gui/${process.getuid?.() ?? 0}/${paths.label}`],
          },
        ]);
      } finally {
        output.restore();
      }
    });
  });

  it('refreshes the darwin launch agent definition before starting an installed stopped service', async () => {
    await withTempDir('happier-service-start-darwin-refreshes-plist-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'darwin',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_CHANNEL: '',
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
        HAPPIER_PUBLIC_RELEASE_CHANNEL: '',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '500',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();
      const originalArgv = process.argv;
      process.argv = [originalArgv[0] ?? 'node', 'happier'];

      let ownerWritten = false;
      let expectedServiceLabel = '';
      let writeDaemonStateImpl: ((state: DaemonLocallyPersistedState) => void) | null = null;
      let installedPath = '';
      let installedPathInitialMtimeMs = 0;
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        if (command !== 'launchctl') {
          return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
        }

        const action = String(args[0] ?? '');
        if (action === 'print') {
          return ownerWritten
            ? { status: 0, stdout: Buffer.from('state = running'), stderr: Buffer.from('') }
            : { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('service not running') };
        }

        if (action === 'bootstrap') {
          const currentMtimeMs = existsSync(installedPath) ? statSync(installedPath).mtimeMs : 0;
          if (currentMtimeMs <= installedPathInitialMtimeMs) {
            return { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('Bootstrap failed: 5: Input/output error') };
          }
          ownerWritten = true;
          writeDaemonStateImpl?.({
            pid: fixtureDaemonPid(),
            httpPort: 43124,
            startedAt: Date.now(),
            startedWithCliVersion: configuration.currentCliVersion,
            startedWithPublicReleaseChannel: 'stable',
            startupSource: 'background-service',
            serviceLabel: expectedServiceLabel,
            runtimeId: 'runtime-service-start-darwin',
          });
          return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
        }

        if (action === 'kickstart') {
          return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
        }

        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      expectedServiceLabel = paths.label;
      installedPath = paths.installedPath;
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeFileSync(
        paths.installedPath,
        buildLaunchdPlistXml({
          label: paths.label,
          programArgs: ['/Users/tester/.happier/cli/current/happier', 'daemon', 'start-sync'],
          env: {
            PATH: '/usr/bin:/bin',
            HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_STARTUP_SOURCE: 'background-service',
            HAPPIER_DAEMON_SERVICE_LABEL: paths.label,
            HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
            HAPPIER_ACTIVE_SERVER_ID: 'cloud',
            HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
          },
          stdoutPath: `${happierHomeDir}/logs/daemon-service.out.log`,
          stderrPath: `${happierHomeDir}/logs/daemon-service.err.log`,
          workingDirectory: '/tmp',
        }),
        'utf-8',
      );
      installedPathInitialMtimeMs = statSync(paths.installedPath).mtimeMs;
      writeDaemonStateImpl = writeDaemonState;

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        platform: string;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['start', '--json'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.platform).toBe('darwin');
      } finally {
        output.restore();
      }
    });
  });

  it('treats installing the currently owning darwin background service as a no-op when the installed definition already matches', async () => {
    await withTempDir('happier-service-install-same-owner-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'darwin',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '500',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
        HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
      });
      vi.resetModules();

      const launchctlCalls: string[] = [];
      doMockChildProcessSpawnSync((command: string, args: readonly string[] = []) => {
        if (command === 'launchctl') {
          launchctlCalls.push(args.join(' '));
          if (String(args[0] ?? '') === 'print') {
            return { status: 0, stdout: Buffer.from('state = running'), stderr: Buffer.from('') };
          }
        }
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
      });
      vi.doMock('./commandExistsInPath', () => ({
        commandExistsInPath: vi.fn(() => true),
      }));
      const expectedDaemonState = {
        pid: fixtureDaemonPid(),
        httpPort: 43129,
        startedAt: Date.now(),
        startedWithCliVersion: '',
        startedWithPublicReleaseChannel: 'stable' as const,
        startupSource: 'background-service' as const,
        serviceLabel: '',
      };
      vi.doMock('@/daemon/controlClient', async (importOriginal) => {
        const actual = await importOriginal<typeof import('@/daemon/controlClient')>();
        return {
          ...actual,
          inspectDaemonRunningStateAndCleanupStaleState: vi.fn(async () => ({
            status: 'running' as const,
            state: expectedDaemonState,
          })),
        };
      });

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }, { configuration }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/configuration'),
      ]);
      const { resolveDaemonServiceInstallRuntimeTarget } = await import('./resolveDaemonServiceInstallRuntimeTarget');

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      const installRuntimeTarget = await resolveDaemonServiceInstallRuntimeTarget({
        currentExecPath: process.execPath,
        explicitNodePath: process.env.HAPPIER_DAEMON_SERVICE_NODE_PATH ?? '',
        explicitEntryPath: process.env.HAPPIER_DAEMON_SERVICE_ENTRY_PATH ?? '',
      });
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      const expectedInstallPlan = planDaemonServiceInstall({
        platform: runtime.platform,
        channel: runtime.channel,
        targetMode: runtime.targetMode,
        instanceId: runtime.instanceId,
        activeServerId: runtime.activeServerId,
        uid: runtime.uid ?? undefined,
        userHomeDir: runtime.userHomeDir,
        happierHomeDir: runtime.happierHomeDir,
        serverUrl: runtime.serverUrl,
        webappUrl: runtime.webappUrl,
        publicServerUrl: runtime.publicServerUrl,
        nodePath: installRuntimeTarget.nodePath,
        entryPath: installRuntimeTarget.entryPath,
      });
      writeFileSync(paths.installedPath, expectedInstallPlan.files[0]?.content ?? '', 'utf-8');

      writeDaemonState({
        ...expectedDaemonState,
        startedAt: Date.now(),
        startedWithCliVersion: configuration.currentCliVersion,
        serviceLabel: paths.label,
      });
      expectedDaemonState.startedWithCliVersion = configuration.currentCliVersion;
      expectedDaemonState.serviceLabel = paths.label;

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        platform: string;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['install', '--yes', '--json'] });
        expect(output.json()).toEqual(expect.objectContaining({ ok: true, platform: 'darwin' }));
      } finally {
        output.restore();
      }

      expect(launchctlCalls.some((call) => call.startsWith('bootstrap '))).toBe(false);
    });
  });

  it('prefers the configured API server URL when resolving pinned service targets from env', async () => {
    const { resolveDaemonServiceCliRuntimeFromEnv } = await loadCliModule();
    const runtime = resolveDaemonServiceCliRuntimeFromEnv({
      processEnv: {
        ...process.env,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'pinned',
        HAPPIER_PUBLIC_SERVER_URL: 'https://public.example.test',
        HAPPIER_SERVER_URL: 'http://127.0.0.1:4010',
        HAPPIER_WEBAPP_URL: 'https://app.example.test',
      },
    });

    expect(runtime.serverUrl).toBe('http://127.0.0.1:4010');
    expect(runtime.publicServerUrl).toBe('https://public.example.test');
    expect(runtime.webappUrl).toBe('https://app.example.test');
  });

  it('supports help JSON output', async () => {
    const { runDaemonServiceCliCommand } = await loadCliModule();
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'darwin',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier',
    });

    const output = captureStdoutJsonOutput<{
      ok: boolean;
      commands: string[];
      flags: string[];
    }>();
    try {
      await runDaemonServiceCliCommand({ argv: ['--help', '--json'] });

      const payload = output.json();
      expect(payload.ok).toBe(true);
      expect(payload.commands).toContain('list');
      expect(payload.commands).toContain('install');
      expect(payload.flags).toContain('--json');
      expect(payload.flags).toContain('--install-root');
    } finally {
      output.restore();
    }
  });

  it('ignores --local-relay for non-install JSON commands and leaves the active profile unchanged', async () => {
    await withConfiguredDaemonTestHome({
      prefix: 'happier-service-local-relay-non-install-',
      env: {
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_NODE_PATH: '/usr/local/bin/happier',
        HAPPIER_DAEMON_SERVICE_ENTRY_PATH: '',
        PATH: '/usr/bin',
      },
    }, async ({ homeDir }) => {
      await writeDaemonSettingsFixture(homeDir, {
        activeServerId: 'company',
        servers: {
          cloud: {
            id: 'cloud',
            name: 'Happier Cloud',
            serverUrl: 'https://api.happier.dev',
            webappUrl: 'https://app.happier.dev',
            createdAt: 0,
            updatedAt: 0,
            lastUsedAt: 0,
          },
          company: {
            id: 'company',
            name: 'Company',
            serverUrl: 'https://company.example.test',
            webappUrl: 'https://app.company.example.test',
            createdAt: 0,
            updatedAt: 0,
            lastUsedAt: 0,
          },
        },
      });
      vi.resetModules();

      const { runDaemonServiceCliCommand } = await loadCliModule();
      const settingsBefore = readFileSync(join(homeDir, 'settings.json'), 'utf8');
      const output = captureStdoutJsonOutput<{
        ok: boolean;
        platform: string;
        paths: Record<string, string>;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['paths', '--json', '--local-relay'] });

        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.platform).toBe('linux');
      } finally {
        output.restore();
      }

      expect(readFileSync(join(homeDir, 'settings.json'), 'utf8')).toBe(settingsBefore);
    });
  });

  it('treats --mode system as a flag (not as a subcommand) and reports systemd system paths (linux)', async () => {
    const { runDaemonServiceCliCommand } = await loadCliModule();
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier',
    });

    const output = captureStdoutJsonOutput<{
      ok: boolean;
      platform: string;
      paths: { unitPath?: string; unitName?: string };
    }>();
    try {
      await runDaemonServiceCliCommand({ argv: ['paths', '--json', '--mode', 'system', '--system-user', 'happier'] });

      const payload = output.json();
      expect(payload.ok).toBe(true);
      expect(payload.platform).toBe('linux');
      expect(payload.paths.unitPath).toContain('/etc/systemd/system/');
      expect(payload.paths.unitName).toContain('happier-daemon.');
    } finally {
      output.restore();
    }
  });

  it('defaults service install dry-runs to the singleton default background service', async () => {
    const { runDaemonServiceCliCommand } = await loadCliModule();
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier',
      HAPPIER_DAEMON_SERVICE_CHANNEL: 'preview',
      HAPPIER_DAEMON_SERVICE_INSTANCE_ID: 'company',
      HAPPIER_DAEMON_SERVICE_NODE_PATH: '/usr/local/bin/happier',
      HAPPIER_DAEMON_SERVICE_ENTRY_PATH: '',
      PATH: '/usr/bin',
    });

    const output = captureStdoutJsonOutput<{
      ok: boolean;
      plan: { files: Array<{ path: string; content: string }> };
    }>();
    try {
      await runDaemonServiceCliCommand({ argv: ['install', '--dry-run', '--json'] });

      const payload = output.json();
      expect(payload.ok).toBe(true);
      expect(payload.plan.files[0]?.path).toBe('/tmp/.config/systemd/user/happier-daemon.default.service');
      expect(payload.plan.files[0]?.content).toContain('Environment=HAPPIER_DAEMON_SERVICE_TARGET_MODE=default-following');
      expect(payload.plan.files[0]?.content).toContain('Environment=HAPPIER_PUBLIC_RELEASE_CHANNEL=preview');
      expect(payload.plan.files[0]?.content).not.toContain('Environment=HAPPIER_ACTIVE_SERVER_ID=');
      expect(payload.plan.files[0]?.content).not.toContain('Environment=HAPPIER_SERVER_URL=');
    } finally {
      output.restore();
    }
  });

  it('keeps install --local-relay JSON output machine-readable', async () => {
    await withConfiguredDaemonTestHome({
      prefix: 'happier-service-local-relay-json-',
      env: {
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_NODE_PATH: '/usr/local/bin/happier',
        HAPPIER_DAEMON_SERVICE_ENTRY_PATH: '',
        PATH: '/usr/bin',
      },
    }, async ({ homeDir }) => {
      vi.doMock('@/utils/localRelay', async (importOriginal) => {
        const actual = await importOriginal<typeof import('@/utils/localRelay')>();
        return {
          ...actual,
          resolveLocalRelay: vi.fn(async () => ({
            channel: 'preview',
            url: 'http://127.0.0.1:53545',
          })),
        };
      });
      await writeDaemonSettingsFixture(homeDir, {
        activeServerId: 'local-preview',
        servers: {
          cloud: {
            id: 'cloud',
            name: 'Happier Cloud',
            serverUrl: 'https://api.happier.dev',
            webappUrl: 'https://app.happier.dev',
            createdAt: 0,
            updatedAt: 0,
            lastUsedAt: 0,
          },
          'local-preview': {
            id: 'local-preview',
            name: 'Preview Relay',
            serverUrl: 'http://127.0.0.1:53545',
            webappUrl: 'http://127.0.0.1:53545',
            createdAt: 0,
            updatedAt: 0,
            lastUsedAt: 0,
          },
        },
      });
      vi.resetModules();

      const { runDaemonServiceCliCommand } = await loadCliModule();
      const output = captureStdoutJsonOutput<{
        ok: boolean;
        plan: { files: Array<{ path: string; content: string }> };
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['install', '--dry-run', '--json', '--local-relay'] });

        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.plan.files[0]?.path).toContain('happier-daemon.default');
        expect(output.chunks.join('').trim().startsWith('{')).toBe(true);
      } finally {
        output.restore();
      }
    });
  });

  it('reports competing background services in install dry-run JSON output', async () => {
    await withTempDir('happier-service-install-dry-run-conflict-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_CHANNEL: 'preview',
        HAPPIER_DAEMON_SERVICE_NODE_PATH: '/usr/local/bin/happier',
        HAPPIER_DAEMON_SERVICE_ENTRY_PATH: '',
        PATH: '/usr/bin',
      });
      vi.resetModules();

      const { runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths } = await loadCliModule();
      const stableRuntime = resolveDaemonServiceCliRuntimeFromEnv({
        channel: 'stable',
        targetMode: 'default-following',
        processEnv: process.env,
      });
      const stablePaths = resolveDaemonServicePaths(stableRuntime);
      mkdirSync(dirname(stablePaths.installedPath), { recursive: true });
      writeFileSync(
        stablePaths.installedPath,
        renderSystemdServiceUnit({
          description: 'Happier Daemon',
          execStart: ['/usr/local/bin/happier', 'daemon', 'start-sync'],
          env: {
            HAPPIER_DAEMON_STARTUP_SOURCE: 'background-service',
            HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
            HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
          },
          wantedBy: 'default.target',
        }),
        'utf-8',
      );

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        installConflict?: {
          blocking: boolean;
          message: string;
          competingServices: Array<{ label: string }>;
        };
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['install', '--dry-run', '--json'] });

        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.installConflict).toEqual(expect.objectContaining({
          blocking: true,
          message: expect.stringContaining('Competing background services detected'),
        }));
        expect(payload.installConflict?.competingServices).toEqual([
          expect.objectContaining({ label: 'happier-daemon.default' }),
        ]);
      } finally {
        output.restore();
      }
    });
  });

  it('rejects invalid --mode values', async () => {
    const { runDaemonServiceCliCommand } = await loadCliModule();
    await expect(runDaemonServiceCliCommand({ argv: ['paths', '--mode', 'systm'] })).rejects.toThrow(
      'Invalid --mode value "systm" (expected user|system)',
    );
  });

  it('fails closed when --mode system is requested on unsupported platforms', async () => {
    const { runDaemonServiceCliCommand } = await loadCliModule();

    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'darwin',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier',
    });
    await expect(runDaemonServiceCliCommand({ argv: ['paths', '--mode', 'system'] })).rejects.toThrow(
      'System mode background services are only supported on Linux',
    );

    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'win32',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier',
    });
    await expect(runDaemonServiceCliCommand({ argv: ['paths', '--mode', 'system'] })).rejects.toThrow(
      'System mode background services are only supported on Linux',
    );
  });

  it('uses the system service user home for system install working directories and log paths', async () => {
    // A home that exists nowhere: a test computer can have a real, unreadable /home/happier.
    vi.doMock('node:child_process', async () => {
      const actual = await vi.importActual<typeof import('node:child_process')>('node:child_process');
      return {
        ...actual,
        spawnSync: vi.fn((command: string) => {
          const stdout = command === 'systemctl'
            ? 'LoadState=loaded\nActiveState=active\nSubState=running\nUnitFileState=enabled\n'
            : 'happier:x:1001:1001::/nonexistent-homes/happier:/bin/bash\n';
          return { pid: 1, output: ['', stdout, ''], stdout, stderr: '', status: 0, signal: null };
        }),
      };
    });
    vi.doMock('node:os', async () => {
      const actual = await vi.importActual<typeof import('node:os')>('node:os');
      return {
        ...actual,
        homedir: vi.fn(() => '/root'),
      };
    });

    const { runDaemonServiceCliCommand } = await loadCliModule();
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '',
      HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'pinned',
      HAPPIER_DAEMON_SERVICE_INSTANCE_ID: 'company',
      HAPPIER_DAEMON_SERVICE_NODE_PATH: '/usr/local/bin/happier',
      HAPPIER_DAEMON_SERVICE_ENTRY_PATH: '',
      HAPPIER_FIRST_PARTY_INSTALL_HOME: '/opt/happier',
      PATH: systemctl.directory,
    });

    const processWithGetuid = process as typeof process & { getuid: () => number };
    vi.spyOn(processWithGetuid, 'getuid').mockReturnValue(0);
    const installOutput = captureStdoutJsonOutput<{
      ok: boolean;
      plan: { files: Array<{ path: string; content: string }> };
    }>();
    try {
      await runDaemonServiceCliCommand({
        argv: ['install', '--dry-run', '--json', '--mode', 'system', '--system-user', 'happier'],
      });

      const installPayload = installOutput.json();
      expect(installPayload.ok).toBe(true);
      expect(installPayload.plan.files[0]?.path).toBe('/etc/systemd/system/happier-daemon.company.service');
      expect(installPayload.plan.files[0]?.content).toContain('User=happier');
      expect(installPayload.plan.files[0]?.content).toContain('WorkingDirectory=/nonexistent-homes/happier');
      expect(installPayload.plan.files[0]?.content).toContain('Environment=HAPPIER_HOME_DIR=/nonexistent-homes/happier/.happier');
      expect(installPayload.plan.files[0]?.content).toContain('Environment=HAPPIER_FIRST_PARTY_INSTALL_HOME=/opt/happier');
      expect(installPayload.plan.files[0]?.content).toContain('Environment=PATH=');
      expect(installPayload.plan.files[0]?.content).toContain('/nonexistent-homes/happier/.local/bin');
      expect(installPayload.plan.files[0]?.content).toContain('/nonexistent-homes/happier/bin');
      expect(installPayload.plan.files[0]?.content).not.toContain('/root/.local/bin');
      expect(installPayload.plan.files[0]?.content).not.toContain('/root/.happier');
    } finally {
      installOutput.restore();
    }

    const pathsOutput = captureStdoutJsonOutput<{
      ok: boolean;
      paths: { stdoutPath?: string; stderrPath?: string };
    }>();
    try {
      await runDaemonServiceCliCommand({ argv: ['paths', '--json', '--mode', 'system', '--system-user', 'happier'] });

      const pathsPayload = pathsOutput.json();
      expect(pathsPayload.ok).toBe(true);
      expect(pathsPayload.paths.stdoutPath).toBe('/nonexistent-homes/happier/.happier/logs/daemon-service.company.out.log');
      expect(pathsPayload.paths.stderrPath).toBe('/nonexistent-homes/happier/.happier/logs/daemon-service.company.err.log');
    } finally {
      pathsOutput.restore();
    }
  });

  it('scopes systemd unit names by release channel so dev services can coexist with stable', async () => {
    vi.doMock('node:child_process', async () => {
      const actual = await vi.importActual<typeof import('node:child_process')>('node:child_process');
      return {
        ...actual,
        spawnSync: vi.fn((command: string) => {
          const stdout = command === 'systemctl'
            ? 'LoadState=loaded\nActiveState=active\nSubState=running\nUnitFileState=enabled\n'
            : 'happier:x:1001:1001::/home/happier:/bin/bash\n';
          return { pid: 1, output: ['', stdout, ''], stdout, stderr: '', status: 0, signal: null };
        }),
      };
    });
    vi.doMock('node:os', async () => {
      const actual = await vi.importActual<typeof import('node:os')>('node:os');
      return {
        ...actual,
        homedir: vi.fn(() => '/root'),
      };
    });

    const { runDaemonServiceCliCommand } = await loadCliModule();
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_CHANNEL: 'dev',
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'pinned',
      HAPPIER_DAEMON_SERVICE_INSTANCE_ID: 'company',
      HAPPIER_DAEMON_SERVICE_NODE_PATH: '/usr/local/bin/happier',
      HAPPIER_DAEMON_SERVICE_ENTRY_PATH: '',
      PATH: '/usr/bin',
    });

    const processWithGetuid = process as typeof process & { getuid: () => number };
    vi.spyOn(processWithGetuid, 'getuid').mockReturnValue(0);

    const installOutput = captureStdoutJsonOutput<{
      ok: boolean;
      plan: { files: Array<{ path: string; content: string }> };
    }>();
    try {
      await runDaemonServiceCliCommand({
        argv: ['install', '--dry-run', '--json', '--mode', 'system', '--system-user', 'happier'],
      });

      const installPayload = installOutput.json();
      expect(installPayload.ok).toBe(true);
      expect(installPayload.plan.files[0]?.path).toBe('/etc/systemd/system/happier-daemon.dev.company.service');
      expect(installPayload.plan.files[0]?.content).toContain('Environment=HAPPIER_PUBLIC_RELEASE_CHANNEL=dev');
    } finally {
      installOutput.restore();
    }
  });

  it('reports daemon service status as not installed when the service file is absent', async () => {
    const { runDaemonServiceCliCommand } = await loadCliModule();
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier',
    });

    const output = captureStdoutJsonOutput<{
      ok: boolean;
      installed: boolean;
      daemon?: { running: boolean };
    }>();
    try {
      await runDaemonServiceCliCommand({ argv: ['status', '--json'] });

      const payload = output.json();
      expect(payload.ok).toBe(true);
      expect(payload.installed).toBe(false);
      expect(payload.daemon?.running).toBe(false);
    } finally {
      output.restore();
    }
  });

  it('does not report a retired service owner whose PID belongs to another process', async () => {
    await withTempDir('happier-service-status-retired-', async (homeDir) => {
      const happierHomeDir = join(homeDir, '.happier');
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();

      const [{ runDaemonServiceCliCommand }, { writeDaemonState }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);
      await writeDaemonState({
        pid: process.pid,
        httpPort: 3005,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-retired',
        startupSource: 'background-service',
        serviceLabel: 'retired-service',
      });

      const output = captureStdoutJsonOutput<unknown>();
      try {
        await runDaemonServiceCliCommand({ argv: ['status', '--json'] });
        expect(output.json()).toMatchObject({ daemon: { running: false, pid: null }, owner: null });
      } finally {
        output.restore();
      }
    });
  });

  it('reports the current relay owner and invocation mismatch in service status JSON', async () => {
    await withTempDir('happier-service-status-owner-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ processEnv: process.env });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeFileSync(
        paths.installedPath,
        renderSystemdServiceUnit({
          description: 'Happier Daemon',
          execStart: ['/Users/tester/.happier/cli/current/happier', 'daemon', 'start-sync'],
          env: {
            HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_ACTIVE_SERVER_ID: 'cloud',
            HAPPIER_DAEMON_STARTUP_SOURCE: 'background-service',
            HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
          },
          wantedBy: 'default.target',
        }),
        'utf-8',
      );

      await writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 3005,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-other',
        startedWithPublicReleaseChannel: 'preview',
        runtimeId: 'runtime-1',
        startupSource: 'background-service',
        serviceLabel: paths.label,
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        owner?: {
          serviceManaged?: boolean;
          startupSource?: string | null;
          serviceLabel?: string | null;
          cliVersion?: string | null;
          publicReleaseChannel?: string | null;
          currentInvocationMatches?: boolean;
        } | null;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['status', '--json'] });

        const payload = output.json();
        expect(payload.ok).toBe(true);
        // Setup reads this owner through the one protocol ownership reader; the emitted field
        // names must be the ones that reader understands, or every owner fact reads as absent.
        const { readMachineDaemonOwnershipMetadataFromSocketAuth } = await import('@happier-dev/protocol');
        expect(readMachineDaemonOwnershipMetadataFromSocketAuth(payload.owner)).toEqual(expect.objectContaining({
          serviceManaged: true,
          cliVersion: '0.0.0-other',
          publicReleaseChannel: 'preview',
        }));
        expect(payload.owner).toEqual(expect.objectContaining({
          serviceManaged: true,
          startupSource: 'background-service',
          serviceLabel: paths.label,
          currentInvocationMatches: false,
        }));
      } finally {
        output.restore();
      }
    });
  });

  it('includes a services inventory field in service status JSON', async () => {
    await withTempDir('happier-service-status-inventory-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_CHANNEL: 'stable',
        HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
        HAPPIER_ACTIVE_SERVER_ID: 'cloud',
        HAPPIER_SERVER_URL: 'https://cloud.example.test',
        HAPPIER_PUBLIC_SERVER_URL: 'https://cloud.example.test',
        HAPPIER_WEBAPP_URL: 'https://cloud.example.test',
      });
      vi.resetModules();

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);

      await writeDaemonSettingsFixture(happierHomeDir, {
        servers: {
          cloud: {
            id: 'cloud',
            name: 'Cloud',
            serverUrl: 'https://cloud.example.test',
            webappUrl: 'https://cloud.example.test',
            createdAt: 0,
            updatedAt: 0,
            lastUsedAt: 0,
          },
        },
      });

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ processEnv: process.env });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeFileSync(
        paths.installedPath,
        renderSystemdServiceUnit({
          description: 'Happier Daemon',
          execStart: ['/Users/tester/.happier/cli/current/happier', 'daemon', 'start-sync'],
          env: {
            HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
            HAPPIER_DAEMON_STARTUP_SOURCE: 'background-service',
            HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
            HAPPIER_ACTIVE_SERVER_ID: 'cloud',
            HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
          },
          wantedBy: 'default.target',
        }),
        'utf-8',
      );

      await writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 3007,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-other',
        startedWithPublicReleaseChannel: 'preview',
        runtimeId: 'runtime-inventory',
        startupSource: 'background-service',
        serviceLabel: paths.label,
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        services?: Array<{
          label?: string;
          ring?: string;
          targetMode?: string;
          installed?: boolean;
        }>;
        owner?: {
          serviceManaged?: boolean;
          startupSource?: string | null;
          serviceLabel?: string | null;
        } | null;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['status', '--json'] });

        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(Array.isArray(payload.services)).toBe(true);
        expect(payload.owner).toEqual(expect.objectContaining({
          serviceManaged: true,
          startupSource: 'background-service',
          serviceLabel: paths.label,
        }));
      } finally {
        output.restore();
      }
    });
  });

  it('keeps the relay owner source unknown in service status JSON for legacy daemon state', async () => {
    await withTempDir('happier-service-status-owner-legacy-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ processEnv: process.env });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeFileSync(paths.installedPath, '[Unit]\nDescription=Happier\n');

      await writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 3006,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-other',
        startedWithPublicReleaseChannel: 'preview',
        runtimeId: 'runtime-legacy',
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        owner?: {
          serviceManaged?: boolean | null;
          startupSource?: string | null;
          currentInvocationMatches?: boolean | null;
        } | null;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['status', '--json'] });

        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.owner).toEqual(expect.objectContaining({
          serviceManaged: false,
          startupSource: null,
          currentInvocationMatches: false,
        }));
      } finally {
        output.restore();
      }
    });
  });

  it('fails closed when enabling automatic startup while a manually started daemon is already running', async () => {
    await withTempDir('happier-service-install-owner-conflict-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();

      const [{ runDaemonServiceCliCommand }, { writeDaemonState }, controlClient] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
        import('@/daemon/controlClient'),
      ]);

      const manualOwnerState = {
        pid: fixtureDaemonPid(),
        httpPort: 3005,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0',
        startedWithPublicReleaseChannel: 'stable' as const,
        runtimeId: 'runtime-1',
        startupSource: 'manual' as const,
      };
      await writeDaemonState(manualOwnerState);
      vi.spyOn(controlClient, 'inspectDaemonRunningStateAndCleanupStaleState').mockResolvedValue({
        status: 'running',
        state: manualOwnerState,
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        error: string;
        message: string;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['install', '--dry-run', '--json'] });

        const payload = output.json();
        expect(payload.ok).toBe(false);
        expect(payload.error).toBe('owner_conflict');
        expect(payload.message).toContain('manually started daemon');
        expect(process.exitCode).toBe(1);
      } finally {
        output.restore();
      }
    });
  });

  it('allows planning an automatic-startup takeover for a manual daemon with --takeover', async () => {
    await withTempDir('happier-service-install-owner-takeover-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();

      const [{ runDaemonServiceCliCommand }, { writeDaemonState }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);

      await writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 3006,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0',
        startedWithPublicReleaseChannel: 'stable',
        runtimeId: 'runtime-2',
        startupSource: 'manual',
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        plan?: { files: Array<{ path: string }> };
        takeover?: string;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['install', '--dry-run', '--json', '--takeover'] });

        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.plan?.files.length).toBeGreaterThan(0);
        expect(payload.takeover).toContain('Taking over the current manual daemon');
      } finally {
        output.restore();
      }
    });
  });

  it('fails closed and classifies a legacy manual owner correctly during service install', async () => {
    await withTempDir('happier-service-install-owner-legacy-conflict-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();

      const [{ runDaemonServiceCliCommand }, { writeDaemonState }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);

      await writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 3007,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0',
        startedWithPublicReleaseChannel: 'stable',
        runtimeId: 'runtime-legacy',
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        error: string;
        message: string;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['install', '--dry-run', '--json'] });

        const payload = output.json();
        expect(payload.ok).toBe(false);
        expect(payload.error).toBe('owner_conflict');
        expect(payload.message).toContain('manually started daemon');
        expect(payload.message).toContain('--takeover');
      } finally {
        output.restore();
      }
    });
  });

  it('allows planning a background-service install takeover for a legacy manual relay owner with --takeover', async () => {
    await withTempDir('happier-service-install-owner-legacy-takeover-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();

      const [{ runDaemonServiceCliCommand }, { writeDaemonState }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);

      await writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 3008,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0',
        startedWithPublicReleaseChannel: 'stable',
        runtimeId: 'runtime-legacy-takeover',
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        plan?: { files: Array<{ path: string }> };
        takeover?: string;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['install', '--dry-run', '--json', '--takeover'] });

        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.plan?.files.length).toBeGreaterThan(0);
        expect(payload.takeover).toContain('Taking over the current manual daemon');
      } finally {
        output.restore();
      }
    });
  });

  it('fails closed when starting a daemon service that is not installed', async () => {
    const { runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths } = await loadCliModule();
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier',
    });

    const output = captureStdoutJsonOutput<{
      ok: boolean;
      error: string;
      message: string;
    }>();
    try {
      await runDaemonServiceCliCommand({ argv: ['start', '--json'] });

      const payload = output.json();
      expect(payload.ok).toBe(false);
      expect(payload.error).toBe('not_installed');
      expect(payload.message).toContain('Background service is not installed');
      expect(process.exitCode).toBe(1);
    } finally {
      output.restore();
    }
  });

  it('returns one structured nonzero failure for JSON tail and unknown subcommands', async () => {
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier',
    });
    const { runDaemonServiceCliCommand } = await loadCliModule();

    for (const [argv, expectedError] of [
      [['tail', '--json'], 'not_supported'],
      [['not-a-command', '--json'], 'invalid_subcommand'],
    ] as const) {
      process.exitCode = undefined;
      const output = captureStdoutJsonOutput<{ ok: boolean; error: string }>();
      try {
        await runDaemonServiceCliCommand({ argv });
        expect(output.json()).toMatchObject({ ok: false, error: expectedError });
        expect(process.exitCode).toBe(1);
      } finally {
        output.restore();
      }
    }
  });

  it('returns a nonzero human failure when tail is unavailable on Windows', async () => {
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'win32',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: 'C:\\Users\\tester',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: 'C:\\Users\\tester\\.happier',
    });
    const { runDaemonServiceCliCommand } = await loadCliModule();
    const stderr = captureStderr();
    try {
      await runDaemonServiceCliCommand({ argv: ['tail'] });
      expect(stderr.text()).toContain('tail is not supported on Windows');
      expect(process.exitCode).toBe(1);
    } finally {
      stderr.restore();
    }
  });

  it('returns a nonzero human failure when tail is absent from PATH', async () => {
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier',
      PATH: '',
    });
    const { runDaemonServiceCliCommand } = await loadCliModule();
    const stderr = captureStderr();
    try {
      await runDaemonServiceCliCommand({ argv: ['tail'] });
      expect(stderr.text()).toContain('tail not found on PATH');
      expect(process.exitCode).toBe(1);
    } finally {
      stderr.restore();
    }
  });

  it('propagates a nonzero installed tail result through the same command failure path', async () => {
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier',
    });
    vi.resetModules();
    doMockChildProcessSpawnSync(() => ({ status: 7, signal: null, error: undefined }));
    vi.doMock('./commandExistsInPath', () => ({ commandExistsInPath: vi.fn(() => true) }));
    const { runDaemonServiceCliCommand } = await loadCliModule();
    const stderr = captureStderr();
    try {
      await runDaemonServiceCliCommand({ argv: ['tail'] });
      expect(stderr.text()).toContain('tail exited with status 7');
      expect(process.exitCode).toBe(1);
    } finally {
      stderr.restore();
    }
  });

  it('fails closed when starting a daemon service whose installed file is invalid', async () => {
    await withTempDir('happier-service-start-invalid-installed-file-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();

      const { runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths } = await loadCliModule();
      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ processEnv: process.env });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeFileSync(paths.installedPath, '# installed background service', 'utf-8');

      const output = captureStderr();
      try {
        await runDaemonServiceCliCommand({ argv: ['start'] });
        expect(output.text()).toContain('Background service is not installed');
      } finally {
        output.restore();
      }
    });
  });

  it('reports that stopping the background service will not stop a manual daemon', async () => {
    await withTempDir('happier-service-stop-owner-note-', async (homeDir) => {
      const happierHomeDir = `${homeDir}/.happier`;
      envScope.patch({
        HAPPIER_HOME_DIR: happierHomeDir,
        HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
        HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
        HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
      });
      vi.resetModules();

      const [{ runDaemonServiceCliCommand, resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServicePaths }, { writeDaemonState }] = await Promise.all([
        loadCliModule(),
        import('@/persistence'),
      ]);

      const runtime = resolveDaemonServiceCliRuntimeFromEnv({ targetMode: 'default-following' });
      const paths = resolveDaemonServicePaths(runtime);
      mkdirSync(dirname(paths.installedPath), { recursive: true });
      writeValidInstalledDaemonServiceFile(paths.installedPath, happierHomeDir);

      writeDaemonState({
        pid: fixtureDaemonPid(),
        httpPort: 43118,
        startedAt: Date.now(),
        startedWithCliVersion: '0.0.0-manual',
        startupSource: 'manual',
      });

      const output = captureStdoutJsonOutput<{
        ok: boolean;
        warning?: string;
      }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['stop', '--dry-run', '--json'] });
        const payload = output.json();
        expect(payload.ok).toBe(true);
        expect(payload.warning).toContain('will not stop the current daemon');
        expect(payload.warning).toContain('happier daemon stop');
      } finally {
        output.restore();
      }
    });
  });

  it('uninstalls only services using --install-root, including managed shims and pinned profiles', async () => {
    await withConfiguredDaemonTestHome({ prefix: 'happier-uninstall-installation-' }, async ({ homeDir }) => {
      const happierHomeDir = join(homeDir, '.happier');
      envScope.patch({ HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux', HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir, HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir, HAPPIER_FIRST_PARTY_INSTALL_HOME: happierHomeDir });
      await writeDaemonSettingsFixture(homeDir);
      doMockChildProcessSpawnSync(() => ({ status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') }));
      const { runDaemonServiceCliCommand } = await loadCliModule();
      const installRoot = join(happierHomeDir, 'cli');
      const unitDir = join(homeDir, '.config/systemd/user');
      mkdirSync(unitDir, { recursive: true });
      const selected = [join(unitDir, 'happier-daemon.alpha.service'), join(unitDir, 'happier-daemon.beta.service')];
      const kept = [join(unitDir, 'happier-daemon.gamma.service'), join(unitDir, 'happier-daemon.delta.service')];
      for (const [index, executable] of [join(installRoot, 'current/happier'), join(happierHomeDir, 'bin/happier'), join(happierHomeDir, 'bin/hprev'), `${installRoot}2/current/happier`].entries()) {
        const path = [...selected, ...kept][index]!;
        writeValidInstalledDaemonServiceFile(path, happierHomeDir, { activeServerId: ['alpha', 'beta', 'gamma', 'delta'][index], targetMode: 'pinned', execStart: [executable, 'daemon', 'start-sync'] });
      }
      const output = captureStdoutJsonOutput<{ removed: number }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['uninstall', '--all', '--install-root', installRoot, '--yes', '--json'] });
        expect(output.json().removed).toBe(2);
        expect(selected.map(existsSync)).toEqual([false, false]);
        expect(kept.map(existsSync)).toEqual([true, true]);
      } finally {
        output.restore();
      }
    });
  });

  it('releases only the requested Desktop consumer across rings and reports surviving CLI dependencies', async () => {
    await withConfiguredDaemonTestHome({ prefix: 'happier-uninstall-desktop-' }, async ({ homeDir }) => {
      const happierHomeDir = join(homeDir, '.happier');
      const binDir = join(homeDir, 'bin');
      mkdirSync(binDir);
      writeFileSync(join(binDir, 'systemctl'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      envScope.patch({ HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux', HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir, HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir, PATH: `${binDir}:${process.env.PATH}` });
      doMockChildProcessSpawnSync(() => ({ status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') }));
      const { runDaemonServiceCliCommand, recordDesktopDaemonServiceUse } = await loadCliModule();
      const { recordDesktopResourceUse } = await import('@happier-dev/cli-common/firstPartyRuntime');
      const unitDir = join(homeDir, '.config/systemd/user');
      mkdirSync(unitDir, { recursive: true });
      const paths = ['alpha', 'beta', 'gamma'].map((id, index) => join(unitDir, resolveDaemonServiceSystemdUnitName(id, index === 1 ? 'preview' : 'stable', 'pinned')));
      for (const [index, path] of paths.entries()) {
        writeValidInstalledDaemonServiceFile(path, happierHomeDir, { activeServerId: ['alpha', 'beta', 'gamma'][index], targetMode: 'pinned', releaseChannel: index === 1 ? 'preview' : 'stable' });
      }
      const foreignPath = join(unitDir, resolveDaemonServiceSystemdUnitName('foreign', 'stable', 'pinned'));
      writeValidInstalledDaemonServiceFile(foreignPath, join(homeDir, '.other-happier'), { activeServerId: 'foreign', targetMode: 'pinned', execStart: ['/foreign/cli/current/happier', 'daemon', 'start-sync'] });
      await recordDesktopResourceUse({ resourcePath: foreignPath, bundleId: 'dev.happier.app', created: true });
      await recordDesktopResourceUse({ resourcePath: paths[0]!, bundleId: 'dev.happier.app', created: true });
      await recordDesktopResourceUse({ resourcePath: paths[1]!, bundleId: 'dev.happier.app', created: true });
      envScope.patch({ HAPPIER_DAEMON_SERVICE_CHANNEL: 'preview', HAPPIER_DAEMON_SERVICE_INSTANCE_ID: 'beta', HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'pinned' });
      await recordDesktopResourceUse({ resourcePath: paths[1]!, bundleId: 'dev.happier.preview', created: false });
      const beforePreview = paths.map((path) => readFileSync(path, 'utf8'));
      const previewOutput = captureStdoutJsonOutput<{ remainingServiceLaunchers: string[][] }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['uninstall', '--all', '--desktop-bundle-id', 'dev.happier.app', '--dry-run', '--json'] });
        expect(previewOutput.json().remainingServiceLaunchers).toHaveLength(4);
        expect(paths.map((path) => readFileSync(path, 'utf8'))).toEqual(beforePreview);
      } finally { previewOutput.restore(); }
      const output = captureStdoutJsonOutput<{ removed: number; remainingServiceLaunchers: string[][] }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['uninstall', '--all', '--desktop-bundle-id', 'dev.happier.app', '--yes', '--json'] });
        expect(output.json().removed).toBe(1);
        expect(existsSync(foreignPath)).toBe(true);
        expect(paths.map(existsSync)).toEqual([false, true, true]);
        expect(output.json().remainingServiceLaunchers.map((launcher) => JSON.stringify(launcher)).sort()).toEqual([
          ['/Users/tester/.happier/cli/current/happier'], ['/foreign/cli/current/happier'], ['/Users/tester/.happier/cli/current/happier'],
        ].map((launcher) => JSON.stringify(launcher)).sort());
      } finally { output.restore(); }
    });
  });

  it('includes matching system services in installation-scoped user-mode removal', async () => {
    await withConfiguredDaemonTestHome({ prefix: 'happier-uninstall-system-dependency-' }, async ({ homeDir }) => {
      const happierHomeDir = join(homeDir, '.happier');
      const installRoot = join(happierHomeDir, 'cli');
      const systemDir = join(homeDir, 'system-units');
      envScope.patch({ HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux', HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir, HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir, HAPPIER_FIRST_PARTY_INSTALL_HOME: happierHomeDir });
      await writeDaemonSettingsFixture(homeDir);
      mkdirSync(systemDir, { recursive: true });
      writeValidInstalledDaemonServiceFile(join(systemDir, 'happier-daemon.company.service'), happierHomeDir, { activeServerId: 'company', targetMode: 'pinned', execStart: [join(installRoot, 'current/happier'), 'daemon', 'start-sync'] });
      // Redirect only the OS system-unit filesystem boundary; discovery and identity logic stay real.
      const redirect = (path: unknown) => typeof path === 'string' && path.startsWith('/etc/systemd/system') ? path.replace('/etc/systemd/system', systemDir) : path;
      vi.doMock('node:fs', async (importOriginal) => {
        const actual = await importOriginal<typeof import('node:fs')>();
        return { ...actual,
          readdirSync: (...args: Parameters<typeof actual.readdirSync>) => Reflect.apply(actual.readdirSync, actual, [redirect(args[0]), ...args.slice(1)]),
          readFileSync: (...args: Parameters<typeof actual.readFileSync>) => Reflect.apply(actual.readFileSync, actual, [redirect(args[0]), ...args.slice(1)]),
        };
      });
      vi.doMock('node:fs/promises', async (importOriginal) => {
        const actual = await importOriginal<typeof import('node:fs/promises')>();
        return { ...actual,
          readdir: (...args: Parameters<typeof actual.readdir>) => Reflect.apply(actual.readdir, actual, [redirect(args[0]), ...args.slice(1)]),
          readFile: (...args: Parameters<typeof actual.readFile>) => Reflect.apply(actual.readFile, actual, [redirect(args[0]), ...args.slice(1)]),
        };
      });
      doMockChildProcessSpawnSync(() => ({ status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') }));
      const { runDaemonServiceCliCommand } = await loadCliModule();
      const output = captureStdoutJsonOutput<{ removed: number }>();
      try {
        await runDaemonServiceCliCommand({ argv: ['uninstall', '--all', '--install-root', installRoot, '--dry-run', '--json'] });
        expect(output.json().removed).toBe(1);
      } finally { output.restore(); vi.doUnmock('node:fs'); vi.doUnmock('node:fs/promises'); }
    });
  });

  it('uninstalls every discovered service when --all --yes is provided', async () => {
    doMockChildProcessSpawnSync(() => ({ status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') }));
    const {
      runDaemonServiceCliCommand,
      resolveDaemonServiceCliRuntimeFromEnv,
      resolveDaemonServicePaths,
    } = await loadCliModule();
    await withConfiguredDaemonTestHome(
      {
        prefix: 'happier-daemon-service-uninstall-all-',
        env: {
          HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
          HAPPIER_DAEMON_SERVICE_CHANNEL: 'stable',
          HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '',
          HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '',
        },
      },
      async ({ homeDir }) => {
        process.env.HAPPIER_DAEMON_SERVICE_USER_HOME_DIR = homeDir;
        process.env.HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR = join(homeDir, '.happier');
        process.env.HAPPIER_DAEMON_SERVICE_CHANNEL = 'stable';
        await writeDaemonSettingsFixture(homeDir);

        const stableRuntime = resolveDaemonServiceCliRuntimeFromEnv({
          channel: 'stable',
          targetMode: 'pinned',
          instanceId: 'company',
        });
        const previewRuntime = resolveDaemonServiceCliRuntimeFromEnv({
          channel: 'preview',
          targetMode: 'pinned',
          instanceId: 'company',
        });
        const stableUnitPath = resolveDaemonServicePaths(stableRuntime).installedPath;
        const previewUnitPath = resolveDaemonServicePaths(previewRuntime).installedPath;
        await mkdir(dirname(stableUnitPath), { recursive: true });
        writeValidInstalledDaemonServiceFile(stableUnitPath, stableRuntime.happierHomeDir, {
          activeServerId: 'company',
          releaseChannel: 'stable',
          targetMode: 'pinned',
        });
        writeValidInstalledDaemonServiceFile(previewUnitPath, previewRuntime.happierHomeDir, {
          activeServerId: 'company',
          releaseChannel: 'preview',
          targetMode: 'pinned',
        });

        const output = captureStdoutJsonOutput<{
          ok: boolean;
          removed?: number;
        }>();
        try {
          await runDaemonServiceCliCommand({ argv: ['uninstall', '--all', '--yes', '--json'] });

          expect(output.json()).toEqual(expect.objectContaining({ ok: true, removed: 2 }));
          expect(existsSync(stableUnitPath)).toBe(false);
          expect(existsSync(previewUnitPath)).toBe(false);
        } finally {
          output.restore();
        }
      },
    );
  });

  it('respects an explicit linux service list mode filter', async () => {
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp/happier-list-home',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier-list-home/.happier',
    });
    vi.resetModules();

    const discoverInstalledDaemonServiceEntriesMock = vi.fn(async ({ mode }: { mode: 'user' | 'system' }) => {
      if (mode === 'system') {
        return [{
          serverId: 'company',
          name: 'Company',
          verification: 'verified' as const, installed: true as const,
          path: '/etc/systemd/system/happier-daemon.company.service',
          platform: 'linux' as const,
          mode: 'system' as const,
          happierHomeDir: '/tmp/happier-list-home/.happier',
          releaseChannel: 'stable' as const,
          label: 'happier-daemon.company',
          targetMode: 'pinned' as const,
        }];
      }

      return [{
        serverId: 'cloud',
        name: 'Default background service',
        verification: 'verified' as const, installed: true as const,
        path: '/tmp/happier-list-home/.config/systemd/user/happier-daemon.default.service',
        platform: 'linux' as const,
        mode: 'user' as const,
        happierHomeDir: '/tmp/happier-list-home/.happier',
        releaseChannel: 'preview' as const,
        label: 'happier-daemon.default',
        targetMode: 'default-following' as const,
      }];
    });

    vi.doMock('./discoverInstalledDaemonServiceEntries', async (importOriginal) => {
      const actual = await importOriginal<typeof import('./discoverInstalledDaemonServiceEntries')>();
      return {
        ...actual,
        discoverInstalledDaemonServiceEntries: discoverInstalledDaemonServiceEntriesMock,
      };
    });

    const { runDaemonServiceCliCommand } = await loadCliModule();
    const output = captureStdoutJsonOutput<{
      entries: Array<{
        serverId: string;
        mode?: 'user' | 'system';
        path: string;
      }>;
    }>();

    try {
      await runDaemonServiceCliCommand({ argv: ['list', '--json', '--mode', 'system', '--system-user', 'happier'] });

      expect(discoverInstalledDaemonServiceEntriesMock).toHaveBeenCalledTimes(2);
      for (const call of discoverInstalledDaemonServiceEntriesMock.mock.calls) {
        expect(call[0]).toEqual(expect.objectContaining({ mode: 'system' }));
      }
      expect(output.json().entries).toEqual([
        expect.objectContaining({
          serverId: 'company',
          mode: 'system',
          path: '/etc/systemd/system/happier-daemon.company.service',
        }),
      ]);
    } finally {
      output.restore();
    }
  });

  it('builds uninstall --all plans across user and system services on linux when system mode is selected', async () => {
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp/happier-uninstall-home',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier-uninstall-home/.happier',
    });
    vi.spyOn(process as NodeJS.Process & { getuid: () => number }, 'getuid').mockReturnValue(0);
    vi.resetModules();

    const discoverInstalledDaemonServiceEntriesMock = vi.fn(async ({ mode }: { mode: 'user' | 'system' }) => {
      if (mode === 'system') {
        return [{
          serverId: 'company',
          name: 'Company',
          verification: 'verified' as const, installed: true as const,
          path: '/etc/systemd/system/happier-daemon.company.legacy.service',
          platform: 'linux' as const,
          mode: 'system' as const,
          happierHomeDir: '/tmp/happier-uninstall-home/.happier',
          releaseChannel: 'stable' as const,
          label: 'happier-daemon.company',
          targetMode: 'pinned' as const,
        }];
      }

      return [{
        serverId: 'cloud',
        name: 'Default background service',
        verification: 'verified' as const, installed: true as const,
        path: '/tmp/happier-uninstall-home/.config/systemd/user/happier-daemon.default.legacy.service',
        platform: 'linux' as const,
        mode: 'user' as const,
        happierHomeDir: '/tmp/happier-uninstall-home/.happier',
        releaseChannel: 'preview' as const,
        label: 'happier-daemon.default',
        targetMode: 'default-following' as const,
      }];
    });

    vi.doMock('./discoverInstalledDaemonServiceEntries', async (importOriginal) => {
      const actual = await importOriginal<typeof import('./discoverInstalledDaemonServiceEntries')>();
      return {
        ...actual,
        discoverInstalledDaemonServiceEntries: discoverInstalledDaemonServiceEntriesMock,
      };
    });

    const { runDaemonServiceCliCommand } = await loadCliModule();
    const output = captureStdoutJsonOutput<{
      ok: boolean;
      removed: number;
      plans: Array<{
        filesToRemove: string[];
      }>;
    }>();

    try {
      await runDaemonServiceCliCommand({ argv: ['uninstall', '--all', '--dry-run', '--json', '--mode', 'system', '--system-user', 'happier'] });

      expect(discoverInstalledDaemonServiceEntriesMock).toHaveBeenCalledTimes(2);
      expect(output.json()).toEqual(expect.objectContaining({ ok: true, removed: 2 }));
      expect(output.json().plans).toEqual(expect.arrayContaining([
        expect.objectContaining({
          filesToRemove: expect.arrayContaining(['/tmp/happier-uninstall-home/.config/systemd/user/happier-daemon.default.legacy.service']),
        }),
        expect.objectContaining({
          filesToRemove: expect.arrayContaining(['/etc/systemd/system/happier-daemon.company.legacy.service']),
        }),
      ]));
    } finally {
      output.restore();
    }
  });

  it('passes the discovered installed path into uninstall --all execution', async () => {
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: '/tmp/happier-uninstall-runtime-home',
      HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: '/tmp/happier-uninstall-runtime-home/.happier',
    });
    vi.resetModules();

    const legacyUserUnitPath = '/tmp/happier-uninstall-runtime-home/.config/systemd/user/happier-daemon.default.legacy.service';
    const discoverInstalledDaemonServiceEntriesMock = vi.fn(async () => [{
      serverId: 'cloud',
      name: 'Default background service',
      verification: 'verified' as const, installed: true as const,
      path: legacyUserUnitPath,
      platform: 'linux' as const,
      mode: 'user' as const,
      happierHomeDir: '/tmp/happier-uninstall-runtime-home/.happier',
      releaseChannel: 'stable' as const,
      label: 'happier-daemon.default',
      targetMode: 'default-following' as const,
    }]);

    vi.doMock('./discoverInstalledDaemonServiceEntries', async (importOriginal) => {
      const actual = await importOriginal<typeof import('./discoverInstalledDaemonServiceEntries')>();
      return {
        ...actual,
        discoverInstalledDaemonServiceEntries: discoverInstalledDaemonServiceEntriesMock,
      };
    });
    doMockChildProcessSpawnSync(() => ({ status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') }));
    vi.doMock('./commandExistsInPath', () => ({
      commandExistsInPath: vi.fn(() => true),
    }));

    const { runDaemonServiceCliCommand } = await loadCliModule();
    mkdirSync(dirname(legacyUserUnitPath), { recursive: true });
    writeFileSync(legacyUserUnitPath, '[Unit]\nDescription=Legacy Happier\n', 'utf-8');

    const output = captureStdoutJsonOutput<{ ok: boolean; removed: number }>();
    try {
      await runDaemonServiceCliCommand({ argv: ['uninstall', '--all', '--yes', '--json'] });

      expect(output.json()).toEqual(expect.objectContaining({ ok: true, removed: 1 }));
      expect(existsSync(legacyUserUnitPath)).toBe(false);
    } finally {
      output.restore();
    }
  });

  it('builds user-mode uninstall plans from the invoking user home during system-mode cleanup', async () => {
    envScope.patch({
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
      HOME: '/root',
      SUDO_USER: 'sudo-user',
    });
    vi.spyOn(process as NodeJS.Process & { getuid: () => number }, 'getuid').mockReturnValue(0);
    vi.resetModules();
    vi.doMock('./resolveLinuxSystemUserPaths', async () => {
      const actual = await vi.importActual<typeof import('./resolveLinuxSystemUserPaths')>('./resolveLinuxSystemUserPaths');
      return {
        ...actual,
        resolveLinuxSystemUserPaths: vi.fn(({ systemUser }: { systemUser: string }) => ({
          userHomeDir: systemUser === 'happier' ? '/srv/happier' : '/home/sudo-user',
          happierHomeDir: systemUser === 'happier' ? '/srv/happier/.happier' : '/home/sudo-user/.happier',
        })),
      };
    });
    vi.doMock('./resolveDaemonServiceDiscoveryTargets', async () => {
      const actual = await vi.importActual<typeof import('./resolveDaemonServiceDiscoveryTargets')>('./resolveDaemonServiceDiscoveryTargets');
      return {
        ...actual,
        resolveDaemonServiceDiscoveryTargets: vi.fn(() => ([
          {
            mode: 'user',
            userHomeDir: '/home/sudo-user',
            happierHomeDir: '/home/sudo-user/.happier',
          },
          {
            mode: 'system',
            userHomeDir: '/srv/happier',
            happierHomeDir: '/srv/happier/.happier',
          },
        ])),
      };
    });

    const discoverInstalledDaemonServiceEntriesMock = vi.fn(async ({ mode }: { mode: 'user' | 'system' }) => {
      if (mode === 'system') {
        return [{
          serverId: 'company',
          name: 'Company',
          verification: 'verified' as const, installed: true as const,
          path: '/etc/systemd/system/happier-daemon.company.service',
          platform: 'linux' as const,
          mode: 'system' as const,
          happierHomeDir: '/srv/happier/.happier',
          releaseChannel: 'stable' as const,
          label: 'happier-daemon.company',
          targetMode: 'pinned' as const,
        }];
      }

      return [{
        serverId: 'cloud',
        name: 'Default background service',
        verification: 'verified' as const, installed: true as const,
        path: '/home/sudo-user/.config/systemd/user/happier-daemon.default.service',
        platform: 'linux' as const,
        mode: 'user' as const,
        happierHomeDir: '/home/sudo-user/.happier',
        releaseChannel: 'preview' as const,
        label: 'happier-daemon.default',
        targetMode: 'default-following' as const,
      }];
    });

    vi.doMock('./discoverInstalledDaemonServiceEntries', async (importOriginal) => {
      const actual = await importOriginal<typeof import('./discoverInstalledDaemonServiceEntries')>();
      return {
        ...actual,
        discoverInstalledDaemonServiceEntries: discoverInstalledDaemonServiceEntriesMock,
      };
    });

    const { runDaemonServiceCliCommand } = await loadCliModule();
    const output = captureStdoutJsonOutput<{
      ok: boolean;
      removed: number;
      plans: Array<{
        filesToRemove: string[];
      }>;
    }>();

    try {
      await runDaemonServiceCliCommand({ argv: ['uninstall', '--all', '--dry-run', '--json', '--mode', 'system', '--system-user', 'happier'] });

      expect(output.json()).toEqual(expect.objectContaining({ ok: true, removed: 2 }));
      expect(output.json().plans).toEqual(expect.arrayContaining([
        expect.objectContaining({
          filesToRemove: expect.arrayContaining(['/home/sudo-user/.config/systemd/user/happier-daemon.default.service']),
        }),
        expect.objectContaining({
          filesToRemove: expect.arrayContaining(['/etc/systemd/system/happier-daemon.company.service']),
        }),
      ]));
    } finally {
      output.restore();
    }
  });

  it.each(['restart', 'start'] as const)(
    'reports a default-following service %s as standing by when the selected Home has its own running pinned service',
    async (action) => {
      // RV3-C1: the daemon of the default-following service yields to the pinned one (exit 0), so
      // the ownership wait for the default label would never succeed; the lifecycle reports the
      // same decision instead of timing out.
      await withTempDir('happier-service-default-standing-by-', async (homeDir) => {
        const happierHomeDir = `${homeDir}/.happier`;
        const serverScope = createEnvKeyScope(['HAPPIER_ACTIVE_SERVER_ID']);
        envScope.patch({
          HAPPIER_HOME_DIR: happierHomeDir,
          HAPPIER_SERVER_URL: undefined,
          HAPPIER_PUBLIC_SERVER_URL: undefined,
          HAPPIER_WEBAPP_URL: undefined,
          HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux',
          HAPPIER_DAEMON_SERVICE_USER_HOME_DIR: homeDir,
          HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR: happierHomeDir,
          HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
          HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '50',
          HAPPIER_DAEMON_START_WAIT_POLL_MS: '10',
          HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS: '120',
          HAPPIER_DAEMON_SERVICE_OWNERSHIP_ACTIVE_GRACE_TIMEOUT_MS: '120',
          HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS: '10',
          HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS: '20',
        });
        serverScope.patch({ HAPPIER_ACTIVE_SERVER_ID: undefined });
        try {
          vi.resetModules();
          const serviceCommands: string[][] = [];
          vi.doMock('node:child_process', async (importOriginal) => {
            const actual = await importOriginal<typeof import('node:child_process')>();
            return {
              ...actual,
              spawnSync: vi.fn((command: string, args: readonly string[] = []) => {
                if (command === 'systemctl') serviceCommands.push([...args]);
                if (command === 'systemctl' && args.includes('show') && args.includes('happier-daemon.home.service')) {
                  return { status: 0, stdout: 'ActiveState=active\nSubState=running\n', stderr: '' };
                }
                return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
              }),
            };
          });
          vi.doMock('./commandExistsInPath', () => ({
            commandExistsInPath: vi.fn(() => true),
          }));
          // The Home's pinned service owns the Home's daemon lock and answers its control socket.
          const pinnedDaemonState: DaemonLocallyPersistedState = {
            pid: fixtureDaemonPid(),
            httpPort: 43131,
            startedAt: Date.now(),
            startedWithCliVersion: 'set-below',
            startupSource: 'background-service',
            serviceLabel: 'happier-daemon.home',
          };
          vi.doMock('@/daemon/controlClient', async (importOriginal) => ({
            ...await importOriginal<typeof import('@/daemon/controlClient')>(),
            inspectDaemonRunningStateAndCleanupStaleState: vi.fn(async () => ({ status: 'running', state: pinnedDaemonState })),
          }));

          const [{ runDaemonServiceCliCommand }, { writeSettings }, { reloadConfiguration, configuration }, { writeInstalledLinuxDaemonService }] = await Promise.all([
            loadCliModule(),
            import('@/persistence'),
            import('@/configuration'),
            import('./installedDaemonServices.testkit'),
          ]);
          const profile = (id: string) => ({
            id,
            name: id,
            serverUrl: `https://${id}.example.test`,
            webappUrl: `https://${id}.example.test`,
            createdAt: 1,
            updatedAt: 1,
            lastUsedAt: 1,
          });
          await writeSettings({
            schemaVersion: 6,
            onboardingCompleted: false,
            activeServerId: 'home',
            servers: { home: profile('home'), work: profile('work') },
          });
          reloadConfiguration();
          writeInstalledLinuxDaemonService({ userHomeDir: homeDir, happierHomeDir, targetMode: 'default-following' });
          writeInstalledLinuxDaemonService({ userHomeDir: homeDir, happierHomeDir, targetMode: 'pinned', serverId: 'home', serverUrl: 'https://home.example.test' });
          pinnedDaemonState.startedWithCliVersion = configuration.currentCliVersion;

          const output = captureStdoutJsonOutput<{ ok: boolean; standingBy?: { servedByPinnedService: string } }>();
          try {
            await runDaemonServiceCliCommand({ argv: [action, '--json'] });
            expect(output.json()).toMatchObject({ ok: true, standingBy: { servedByPinnedService: 'happier-daemon.home' } });
          } finally {
            output.restore();
          }
          // The lifecycle still ran: the default service stops serving the relay the terminal left.
          expect(serviceCommands.some((args) => (args.includes('start') || args.includes('restart')) && args.includes('happier-daemon.default.service'))).toBe(true);
        } finally {
          serverScope.restore();
        }
      });
    },
  );
});
