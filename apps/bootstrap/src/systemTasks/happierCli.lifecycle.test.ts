import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildLaunchdPlistXml, renderSystemdServiceUnit, renderWindowsScheduledTaskWrapperPs1 } from '@happier-dev/cli-common/service';
import { afterEach, expect, it, vi } from 'vitest';

const { spawnMock, spawnSyncMock } = vi.hoisted(() => ({ spawnMock: vi.fn(), spawnSyncMock: vi.fn() }));
// Exercise acquisition, command policy and capture; only OS spawn and clock are replaced.
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()), spawn: spawnMock, spawnSync: spawnSyncMock,
}));

import { runLocalHappierJsonCommand } from './happierCli.js';
import { createLocalSetupFlowExecutor } from './kinds/localSetupFlowExecutor.js';
import { createDaemonServiceStartHandler, createDaemonServiceStopHandler, createDaemonServiceRestartHandler } from './kinds/daemonService.js';

function childFixture() {
  const child = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(), stderr: new EventEmitter(),
    stdin: Object.assign(new EventEmitter(), { end: vi.fn() }), kill: vi.fn(),
  });
  spawnMock.mockReturnValue(child);
  vi.stubEnv('HAPPIER_BOOTSTRAP_CLI_PATH', process.execPath);
  return child;
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); spawnMock.mockReset(); spawnSyncMock.mockReset(); });

function installManagedServiceFixture(onCleanup: (cleanup: () => void) => void) {
  const root = mkdtempSync(join(tmpdir(), 'hsetup-service-cancellation-'));
  onCleanup(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, 'happier-home');
  vi.stubEnv('HAPPIER_HOME_DIR', home);
  vi.stubEnv('HAPPIER_DAEMON_SERVICE_USER_HOME_DIR', root);
  vi.stubEnv('HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR', home);
  const env = {
    HAPPIER_HOME_DIR: home,
    HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
    HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following',
  };
  const programArgs = [process.execPath, 'daemon', 'start-sync'];
  const stdoutPath = join(root, 'daemon.log');
  const stderrPath = join(root, 'daemon.err');
  spawnSyncMock.mockImplementation((command: string) => ({
    status: 0,
    stderr: '',
    stdout: command === 'powershell.exe' ? '[]' : command === 'schtasks'
      ? 'TaskName: \\Happier\\happier-daemon.default\r\nStatus: Running\r\n'
      : '',
  }));
  if (process.platform === 'win32') {
    const folder = join(home, 'services');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'happier-daemon.default.ps1'), renderWindowsScheduledTaskWrapperPs1({ programArgs, env, stdoutPath, stderrPath }));
  } else if (process.platform === 'darwin') {
    const folder = join(root, 'Library', 'LaunchAgents');
    mkdirSync(folder, { recursive: true });
    const label = 'com.happier.cli.daemon.default';
    writeFileSync(join(folder, label + '.plist'), buildLaunchdPlistXml({ label, programArgs, env, stdoutPath, stderrPath }));
  } else {
    const folder = join(root, '.config', 'systemd', 'user');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'happier-daemon.default.service'), renderSystemdServiceUnit({ description: 'Happier', execStart: programArgs, env }));
  }
}

it('lets a legacy local service install finish beyond 60 seconds without changing its environment', async () => {
  vi.useFakeTimers();
  const child = childFixture();
  const processEnv = { HAPPIER_BOOTSTRAP_CLI_PATH: process.execPath, HAPPIER_RELEASE_RING: 'preview' };
  const result = runLocalHappierJsonCommand({ args: ['daemon', 'service', 'install', '--json'], processEnv }).catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(60_001);
  expect(spawnMock).toHaveBeenCalled();
  expect(spawnMock.mock.calls[0]?.[2].env).toEqual(processEnv);
  expect(child.kill).not.toHaveBeenCalled();
  child.stdout.emit('data', Buffer.from('{"ok":true}'));
  child.emit('close', 0);
  await expect(result).resolves.toEqual({ ok: true });
});

it('cancels an in-flight local flow service command using the task signal', async () => {
  vi.useFakeTimers();
  const child = childFixture();
  const controller = new AbortController();
  const params = { releaseRing: 'stable' as const, signal: controller.signal };
  const flow = createLocalSetupFlowExecutor(params);
  const result = flow.startDaemonService!().catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(1);
  expect(spawnMock).toHaveBeenCalled();
  controller.abort();
  expect(child.kill).toHaveBeenCalledWith('SIGTERM');
  expect(await result).toMatchObject({ name: 'AbortError' });
});

it.each([
  ['start', createDaemonServiceStartHandler],
  ['stop', createDaemonServiceStopHandler],
  ['restart', createDaemonServiceRestartHandler],
] as const)('propagates standalone %s cancellation to the managed service child', async (action, createHandler) => {
  const cleanups: (() => void)[] = [];
  installManagedServiceFixture((cleanup) => cleanups.push(cleanup));
  const child = childFixture();
  const statusChild = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() });
  spawnMock.mockImplementationOnce(() => {
    Promise.resolve().then(() => {
      statusChild.stdout.emit('data', Buffer.from(JSON.stringify({ service: { installed: true }, daemon: { running: true }, auth: { needsAuth: false } })));
      statusChild.emit('close', 0);
    });
    return statusChild;
  });
  const started = new Promise<string[]>((resolve) => {
    spawnMock.mockImplementationOnce((_command: string, args: string[]) => {
      resolve(args);
      return child;
    });
  });
  const controller = new AbortController();
  const result = (async () => {
    for await (const event of createHandler()({ target: { kind: 'local' } }, {
      taskId: 'service-cancellation-test', signal: controller.signal, now: Date.now, emit: () => {},
    })) { void event; }
  })().catch((error: unknown) => error);
  try {
    const args = await Promise.race([started, result]);
    expect(args).toEqual(['service', action, '--json']);
    controller.abort();
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    expect(await result).toMatchObject({ name: 'AbortError' });
  } finally {
    controller.abort();
    for (const cleanup of cleanups) cleanup();
  }
});
