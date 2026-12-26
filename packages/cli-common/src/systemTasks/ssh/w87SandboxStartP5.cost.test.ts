import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

import { makeIdleVersionUseFixturePath } from '../../firstPartyRuntime/versionUse.fixture.js';
import { executeRemoteSelfDownloadFirstPartyInstallPlan } from './remoteSelfDownloadFirstPartyInstallCommand.js';
import { resolveRemoteFirstPartyInstallLayout } from './remoteFirstPartyInstallPath.js';

const execFileAsync = promisify(execFile);

async function runSh(home: string, command: string, path = process.env.PATH): Promise<{ status: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('sh', ['-c', command], {
      env: { ...process.env, HOME: home, PATH: path },
    });
    return { status: 0, stdout, stderr };
  } catch (error) {
    const err = error as { code?: number; stdout?: string; stderr?: string };
    return { status: typeof err.code === 'number' ? err.code : 1, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
  }
}

describe('W87 cold sandbox CLI install promotion RTT cost contract', () => {
  it('runs only 1 remote command when versionsDirKnownAbsent is true on a fresh sandbox', async () => {
    const home = await mkdtemp(join(tmpdir(), 'w87-cli-fresh-'));
    try {
      const commands: string[] = [];
      const result = await executeRemoteSelfDownloadFirstPartyInstallPlan({
        componentId: 'happier-cli',
        channel: 'stable',
        remoteHomeDir: home,
        versionsDirKnownAbsent: true,
        plan: {
          binaryPath: `${home}/.happier/cli/current/happier`,
          versionId: '1.0.0',
          source: 'test',
          command: `mkdir -p "${home}/.happier/cli/versions/1.0.0" && ln -sfn versions/1.0.0 "${home}/.happier/cli/current"`,
        },
        runRemoteText: async (command) => {
          commands.push(command);
          return runSh(home, command);
        },
      });
      expect(result.status).toBe(0);
      expect(commands).toHaveLength(1);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it('skips guaranteed-no-op post-prune when pre-prune observed <= 1 retained version', async () => {
    const home = await mkdtemp(join(tmpdir(), 'w87-cli-empty-'));
    try {
      const commands: string[] = [];
      const result = await executeRemoteSelfDownloadFirstPartyInstallPlan({
        componentId: 'happier-cli',
        channel: 'stable',
        remoteHomeDir: home,
        plan: {
          binaryPath: `${home}/.happier/cli/current/happier`,
          versionId: '1.0.0',
          source: 'test',
          command: `mkdir -p "${home}/.happier/cli/versions/1.0.0" && ln -sfn versions/1.0.0 "${home}/.happier/cli/current"`,
        },
        runRemoteText: async (command) => {
          commands.push(command);
          return runSh(home, command);
        },
      });
      expect(result.status).toBe(0);
      expect(commands).toHaveLength(2);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it('still runs post-prune when >= 2 prior versions exist so retention prunes superseded versions', async () => {
    const home = await mkdtemp(join(tmpdir(), 'w87-cli-pop-'));
    try {
      const path = await makeIdleVersionUseFixturePath(home);
      const layout = resolveRemoteFirstPartyInstallLayout({
        componentId: 'happier-cli',
        channel: 'stable',
        versionId: '1.0.2',
        remoteHomeDir: home,
      });
      await mkdir(join(layout.versionsDir, '1.0.0'), { recursive: true });
      await mkdir(join(layout.versionsDir, '1.0.1'), { recursive: true });
      await symlink('versions/1.0.1', layout.currentPath);
      await symlink('versions/1.0.0', layout.previousPath);

      const commands: string[] = [];
      const result = await executeRemoteSelfDownloadFirstPartyInstallPlan({
        componentId: 'happier-cli',
        channel: 'stable',
        remoteHomeDir: home,
        plan: {
          binaryPath: layout.binaryPath,
          versionId: '1.0.2',
          source: 'test',
          command: `mkdir -p "${layout.versionsDir}/1.0.2" && ln -sfn versions/1.0.1 "${layout.previousPath}" && ln -sfn versions/1.0.2 "${layout.currentPath}"`,
        },
        runRemoteText: async (command) => {
          commands.push(command);
          return runSh(home, command, path);
        },
      });
      expect(result.status).toBe(0);
      expect(commands.length).toBeGreaterThanOrEqual(4);
      expect((await readdir(layout.versionsDir)).sort()).toEqual(['1.0.1', '1.0.2']);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it('still fails closed on a symlinked versions directory when versionsDirKnownAbsent is not set', async () => {
    const home = await mkdtemp(join(tmpdir(), 'w87-cli-sym-'));
    try {
      const layout = resolveRemoteFirstPartyInstallLayout({
        componentId: 'happier-cli',
        channel: 'stable',
        versionId: '1.0.0',
        remoteHomeDir: home,
      });
      await mkdir(layout.installRoot, { recursive: true });
      const target = join(home, 'escape');
      await mkdir(target, { recursive: true });
      await symlink(target, layout.versionsDir);
      await writeFile(join(target, 'marker'), 'x');

      await expect(executeRemoteSelfDownloadFirstPartyInstallPlan({
        componentId: 'happier-cli',
        channel: 'stable',
        remoteHomeDir: home,
        plan: {
          binaryPath: layout.binaryPath,
          versionId: '1.0.0',
          source: 'test',
          command: 'true',
        },
        runRemoteText: async (command) => runSh(home, command),
      })).rejects.toMatchObject({ code: 'remote_version_command_failed' });
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
