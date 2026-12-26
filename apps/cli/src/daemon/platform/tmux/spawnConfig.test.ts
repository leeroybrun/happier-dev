import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { getPriority, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Scheduling priority is an OS boundary; keep the shared launch policy real.
vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:os')>();
  return { ...actual, getPriority: vi.fn(() => 0) };
});

// The fallback fixture represents a login scope, independent of the test executor's cgroup.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readFile: (...args: Parameters<typeof actual.readFile>) => args[0] === '/proc/self/cgroup'
      ? Promise.resolve('0::/user.slice/user-501.slice/session-3.scope\n')
      : actual.readFile(...args),
  };
});

import { buildTmuxSpawnConfig, buildTmuxWindowEnv } from './spawnConfig';
import { formatProcessOwnerTag, parseProcessOwnerTag } from '@/processes/ownerTag';
import { parseHappierLinuxScopeName } from '../linux/systemdUserResourceGovernor';

describe('owned tmux window tool caches', () => {
  const daemonEnv = {
    PLAYWRIGHT_BROWSERS_PATH: '/test/current-browser-cache',
    XDG_CACHE_HOME: '/test/current-user-cache',
  };

  it('passes the current daemon tool caches to an owned tmux pane', () => {
    expect(buildTmuxWindowEnv(daemonEnv, {}, 'linux')).toMatchObject(daemonEnv);
  });

  it('replaces stale tmux cache paths with tool defaults when the daemon has none', () => {
    expect(buildTmuxWindowEnv({}, {}, 'linux')).toMatchObject({
      PLAYWRIGHT_BROWSERS_PATH: '',
      XDG_CACHE_HOME: '',
    });
  });

  it('prefers explicit Session cache values over daemon values', () => {
    const sessionEnv = {
      PLAYWRIGHT_BROWSERS_PATH: '/test/session-browser-cache',
      XDG_CACHE_HOME: '/test/session-user-cache',
    };

    expect(buildTmuxWindowEnv(daemonEnv, sessionEnv, 'linux')).toMatchObject(sessionEnv);
  });
});

describe('tmux session resource policy', () => {
  beforeEach(() => {
    vi.mocked(getPriority).mockReturnValue(0);
  });
  const originalPlatform = process.platform;
  let commandDirectory: string | null = null;

  afterEach(async () => {
    Object.defineProperty(process, 'platform', { configurable: true, value: originalPlatform });
    vi.unstubAllEnvs();
    if (commandDirectory) await rm(commandDirectory, { recursive: true, force: true });
    commandDirectory = null;
  });

  async function provisionJobsProbe() {
    commandDirectory = await mkdtemp(join(tmpdir(), 'happier-tmux-resource-policy-'));
    // The executable is the OS boundary; launch/env selection remains real.
    await writeFile(join(commandDirectory, 'systemctl'), [
      '#!/bin/sh',
      'test "$DBUS_SESSION_BUS_ADDRESS" = "unix:path=/test/session-bus" || exit 1',
      'case "$*" in *happier-jobs.slice*) ;; *) exit 1 ;; esac',
      'printf "LoadState=loaded\\nCPUWeight=50\\nIOWeight=50\\nMemoryHigh=1073741824\\n"',
      '',
    ].join('\n'), { mode: 0o700 });
    await writeFile(join(commandDirectory, 'systemd-run'), '#!/bin/sh\n', { mode: 0o700 });
    vi.stubEnv('PATH', `${commandDirectory}${delimiter}${process.env.PATH ?? ''}`);
    vi.stubEnv('DBUS_SESSION_BUS_ADDRESS', 'unix:path=/test/session-bus');
    vi.stubEnv('XDG_RUNTIME_DIR', '/test/runtime');
    vi.stubEnv('HAPPIER_DAEMON_STARTUP_SOURCE', 'background-service');
    Object.defineProperty(process, 'platform', { configurable: true, value: 'linux' });
  }

  it('uses the same critical scope and child environment as regular Session launches', async () => {
    vi.mocked(getPriority).mockReturnValue(19);
    await provisionJobsProbe();
    const config = await buildTmuxSpawnConfig({
      agent: 'codex',
      sessionId: 'session-123',
      happierHomeDir: '/tmp/happier-tmux-owner-test',
      directory: '/tmp',
      memoryHighBytes: 1048576,
      extraEnv: { PATH: '', HAPPIER_DAEMON_SPAWN_SELF_MIGRATE_CGROUP: '1' },
      unsetEnvKeys: ['happier_process_owner'],
      launchOptions: { runtimeDecision: {
        runtime: 'node',
        argvPrefix: ['--no-warnings', '/test/admitted-runner.mjs'],
        env: { HAPPIER_TEST_RUNNER_ENV: 'retained', HAPPIER_PROCESS_OWNER: 'forged-launch-owner' },
      } },
    });

    expect(config.commandTokens[0]).toBe(join(commandDirectory!, 'systemd-run'));
    expect(config.commandTokens).toEqual(expect.arrayContaining([
      '--collect', expect.stringMatching(/^--unit=happier-session-[0-9a-f]{12}\.session\\x2d123-[0-9a-f]{32}\.scope$/),
    ]));
    expect(config.commandTokens).toEqual(expect.arrayContaining([
      '--slice=happier-critical.slice', '--nice=19', '/test/admitted-runner.mjs', 'codex',
    ]));
    expect(config.commandTokens).toEqual(expect.arrayContaining(['MemoryAccounting=yes', 'MemoryHigh=1048576']));
    expect(config.tmuxEnv.DBUS_SESSION_BUS_ADDRESS).toBe('unix:path=/test/session-bus');
    expect(config.tmuxEnv.XDG_RUNTIME_DIR).toBe('/test/runtime');
    expect(config.tmuxEnv.HAPPIER_TEST_RUNNER_ENV).toBe('retained');
    expect(config.tmuxEnv.PATH).toBe('');
    expect(parseProcessOwnerTag(config.tmuxEnv.HAPPIER_PROCESS_OWNER)?.owner).toEqual({ kind: 'session', sessionId: 'session-123' });
    expect(config.unsetEnvKeys).not.toContain('happier_process_owner');
    expect(config.tmuxEnv.HAPPIER_DAEMON_SPAWN_SELF_MIGRATE_CGROUP).not.toBe('1');
    expect(config.unsetEnvKeys).toContain('HAPPIER_DAEMON_SPAWN_SELF_MIGRATE_CGROUP');
    expect(config).toMatchObject({ linuxLaunchUnit: config.commandTokens.find(token => token.startsWith('--unit='))?.slice('--unit='.length) });
  });

  it('gives fresh windows an exact incumbent-daemon scope without inventing a Session owner', async () => {
    await provisionJobsProbe();
    const ownerTag = formatProcessOwnerTag({ happierHomeDir: '/tmp/happier-tmux-incumbent', owner: { kind: 'happier' } });
    vi.stubEnv('HAPPIER_PROCESS_OWNER', ownerTag);
    const config = await buildTmuxSpawnConfig({
      agent: 'codex', directory: '/tmp', extraEnv: { HAPPIER_PROCESS_OWNER: 'forged-owner' },
      unsetEnvKeys: ['happier_process_owner'],
      launchOptions: { runtimeDecision: { runtime: 'node', argvPrefix: ['/test/admitted-runner.mjs'] } },
    });
    const unit = config.commandTokens.find(token => token.startsWith('--unit='))?.slice('--unit='.length);
    expect(unit).toEqual(expect.any(String));
    expect(parseHappierLinuxScopeName(unit!)).toEqual(parseProcessOwnerTag(ownerTag));
    expect(config).toMatchObject({ linuxLaunchUnit: unit });
    expect(config.tmuxEnv.HAPPIER_PROCESS_OWNER).toBe(ownerTag);
    expect(config.unsetEnvKeys).not.toContain('happier_process_owner');
  });

  it('scopes a Session whose person may not use the user bus, and removes the bus before their work starts', async () => {
    await provisionJobsProbe();
    const config = await buildTmuxSpawnConfig({
      agent: 'codex', directory: '/tmp', extraEnv: {}, sessionId: 'session-guest', memoryHighBytes: 1048576,
      unsetEnvKeys: ['DBUS_SESSION_BUS_ADDRESS', 'XDG_RUNTIME_DIR'],
      launchOptions: { runtimeDecision: {
        runtime: 'node', argvPrefix: ['/test/admitted-runner.mjs'],
      } },
    });
    expect(config.commandTokens[0]).toBe(join(commandDirectory!, 'systemd-run'));
    expect(config.linuxLaunchUnit).toEqual(expect.any(String));
    // systemd-run needs the bus itself; run what it would start and read what the runner receives.
    const runner = config.commandTokens.slice(config.commandTokens.indexOf('/bin/sh'));
    const runnerShell = runner.findIndex(token => token.includes('exec "$@"'));
    const received = execFileSync('/bin/sh', ['-c', runner[runnerShell]!, 'sh', '/usr/bin/env'], {
      env: config.tmuxEnv, encoding: 'utf8',
    });
    expect(config.tmuxEnv.DBUS_SESSION_BUS_ADDRESS).toBe('unix:path=/test/session-bus');
    expect(received).toContain('HAPPIER_PROCESS_OWNER=');
    expect(received).not.toMatch(/session-bus|\/test\/runtime/);
    expect(config.unsetEnvKeys).toEqual(expect.arrayContaining(['DBUS_SESSION_BUS_ADDRESS', 'XDG_RUNTIME_DIR']));
  });
});
