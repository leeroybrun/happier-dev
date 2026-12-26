import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderSystemdServiceUnit } from '@happier-dev/cli-common/service';
import { resolveInstalledFirstPartyComponentPaths } from '@happier-dev/cli-common/firstPartyRuntime';
import { withConfiguredDaemonTestHome } from '@/daemon/testkit/fakeDaemonLifecycle.testkit';
import { maybeRunDoctorRepair } from './maybeRunDoctorRepair';

const { spawnSyncMock } = vi.hoisted(() => ({ spawnSyncMock: vi.fn((_command: string, _args?: readonly string[]) => ({ status: 0, stdout: '' })) }));
// The installed CLI is a process boundary; service discovery and repair planning stay real.
vi.mock('node:child_process', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:child_process')>(),
  spawnSync: spawnSyncMock,
}));

afterEach(() => { vi.restoreAllMocks(); spawnSyncMock.mockReset(); spawnSyncMock.mockReturnValue({ status: 0, stdout: '' }); });

describe('post-update repair', () => {
  it('skips follow-up already handled by migration', async () => {
    expect(await maybeRunDoctorRepair({ migrationRan: true, channel: 'stable' })).toBe(false);
    expect(spawnSyncMock).not.toHaveBeenCalled();
  });

  it('keeps an update without service repairs out of the interactive repair flow', async () => {
    await withConfiguredDaemonTestHome({ prefix: 'post-update-no-repair-', env: {
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux', HAPPIER_DAEMON_SERVICE_CHANNEL: 'stable',
      HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable', HAPPIER_DAEMON_SERVICE_NODE_PATH: process.execPath,
    } }, async ({ homeDir }) => {
      vi.stubEnv('HOME', homeDir);
      vi.stubEnv('USERPROFILE', homeDir);
      spawnSyncMock.mockReturnValue({ status: 0, stdout: 'LoadState=not-found\n' });
      try {
        expect(await maybeRunDoctorRepair({ migrationRan: false, channel: 'stable' })).toBe(false);
        expect(spawnSyncMock.mock.calls.some(([, args]) => args?.[0] === 'service' && args[1] === 'repair')).toBe(false);
      } finally {
        vi.unstubAllEnvs();
      }
    });
  });

  it.each([true, false])('runs the activated repair command only for a managed Relay when the daemon needs no repair (managed: %s)', async (managed) => {
    await withConfiguredDaemonTestHome({ prefix: 'post-update-relay-repair-', env: {
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux', HAPPIER_DAEMON_SERVICE_CHANNEL: 'stable',
      HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable', HAPPIER_DAEMON_SERVICE_NODE_PATH: process.execPath,
    } }, async ({ homeDir }) => {
      vi.stubEnv('HOME', homeDir);
      vi.stubEnv('USERPROFILE', homeDir);
      const oldRelayState = join(homeDir, '.happier', 'self-host', 'self-host-state.json');
      if (managed) {
        mkdirSync(dirname(oldRelayState), { recursive: true });
        writeFileSync(oldRelayState, JSON.stringify({ version: '0.2.17' }));
      }
      spawnSyncMock.mockImplementation((command, args = []) => {
        if (command === 'systemctl') {
          return args.includes('happier-server.service') && args.includes('--user')
            ? { status: 0, stdout: 'UnitFileState=enabled\nActiveState=active\nLoadState=loaded\n', stderr: '' }
            : { status: 0, stdout: 'LoadState=not-found\n', stderr: '' };
        }
        return { status: 0, stdout: '', stderr: '' };
      });
      vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200 })));
      try {
        const updated = resolveInstalledFirstPartyComponentPaths({
          componentId: 'happier-cli', channel: 'stable', processEnv: process.env,
        }).binaryPath;
        expect(await maybeRunDoctorRepair({ migrationRan: false, channel: 'stable' })).toBe(managed);
        const repair = spawnSyncMock.mock.calls.find(([binary]) => binary === updated);
        expect(repair?.[1]).toEqual(managed ? ['service', 'repair'] : undefined);
      } finally {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
      }
    });
  });

  it.each([0, 7])('uses the updated managed CLI and reports a failing repair (exit %s)', async (status) => {
    // The real Linux enablement reader consumes systemctl's key/value output.
    spawnSyncMock.mockImplementation((command) => command === 'systemctl'
      ? { status: 0, stdout: 'UnitFileState=enabled\nActiveState=inactive\nLoadState=loaded\n' }
      : { status, stdout: '' });
    await withConfiguredDaemonTestHome({ prefix: 'post-update-repair-', env: {
      HAPPIER_DAEMON_SERVICE_PLATFORM: 'linux', HAPPIER_DAEMON_SERVICE_CHANNEL: 'stable',
      HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable', HAPPIER_DAEMON_SERVICE_NODE_PATH: process.execPath,
    } }, async ({ homeDir }) => {
      const servicePath = join(homeDir, '.config/systemd/user/happier-daemon.default.service');
      mkdirSync(dirname(servicePath), { recursive: true });
      writeFileSync(servicePath, renderSystemdServiceUnit({
        description: 'Happier daemon', execStart: ['/old/happier', 'daemon', 'start-sync'],
        env: { HAPPIER_HOME_DIR: homeDir, HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
          HAPPIER_DAEMON_SERVICE_TARGET_MODE: 'default-following' },
      }));
      const expected = resolveInstalledFirstPartyComponentPaths({
        componentId: 'happier-cli', channel: 'stable', processEnv: process.env,
      }).binaryPath;
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      // The activated binary owns repair even if this process has the same version.
      const updated = { migrationRan: false, channel: 'stable' as const };
      expect(await maybeRunDoctorRepair(updated)).toBe(true);
      expect(spawnSyncMock).toHaveBeenCalledWith(expected, ['service', 'repair'], expect.objectContaining({
        stdio: 'inherit', env: expect.objectContaining({
          HAPPIER_HOME_DIR: homeDir, HAPPIER_PUBLIC_RELEASE_CHANNEL: 'stable',
          HAPPIER_DAEMON_SERVICE_CHANNEL: 'stable', HAPPIER_DAEMON_SERVICE_NODE_PATH: expected,
          HAPPIER_DAEMON_SERVICE_ENTRY_PATH: '',
        }),
      }));
      expect(warn).toHaveBeenCalledTimes(status === 0 ? 0 : 1);
      log.mockRestore();
    });
  });
});
