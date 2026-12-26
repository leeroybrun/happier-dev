import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

import {
  resolveEntrypointIdentityFromLaunchSpec,
  resolveSessionRunnerEntrypointIdentityFromProcessCommand,
} from './resolveRunnerEntrypointIdentity';

describe('runner entrypoint identity', () => {
  it('recognizes the source-runtime CLI entrypoint used by source QA launches', () => {
    const entrypoint = '/work/source-runtime/bundle-qa/apps/cli/src/index.mjs';
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      `node ${entrypoint} claude`,
    )).toMatchObject({ status: 'known', comparableId: 'path:/work/source-runtime/bundle-qa/apps/cli' });
    expect(resolveEntrypointIdentityFromLaunchSpec({
      runtime: 'node', filePath: '/usr/bin/node', args: [entrypoint, 'claude'],
    })).toMatchObject({ status: 'known', comparableId: 'path:/work/source-runtime/bundle-qa/apps/cli' });
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      'node "C:\\QA Stack\\source-runtime\\bundle-qa\\apps\\cli\\src\\index.mjs" claude',
    )).toMatchObject({ status: 'known', comparableId: 'path:c:/qa stack/source-runtime/bundle-qa/apps/cli' });
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      'node /work/source-runtime/current/apps/cli/src/index.mjs claude',
    )).toMatchObject({ status: 'unknown', reason: 'mutable_entrypoint_pointer' });
  });
  it.each(['.', join('.nvm', 'versions', 'node', 'v22.20.0')])('names the build of an npm install in %s as its version', async (nodeFolder) => {
    const prefix = await mkdtemp(join(tmpdir(), 'happier-npm-runner-'));
    onTestFinished(() => rm(prefix, { recursive: true, force: true }));
    const packageDist = join(prefix, nodeFolder, 'lib', 'node_modules', '@happier-dev', 'cli', 'package-dist');
    await mkdir(packageDist, { recursive: true });
    await writeFile(join(packageDist, '.build-manifest.json'), JSON.stringify({ fingerprint: 'a0f6b624c2d62dcb' }));
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(`node ${join(packageDist, 'index.mjs')} claude`))
      .toMatchObject({ status: 'known', comparableId: 'version:a0f6b624c2d62dcb', entrypointVersion: 'a0f6b624c2d62dcb' });
  });
  it('attests runner snapshots by their immutable fingerprint', () => {
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      'node /work/apps/cli/.runner-snapshots/2ee2ef1b2f776a89/index.mjs claude --happy-starting-mode remote',
    )).toMatchObject({
      status: 'known',
      source: 'process_command',
      comparableId: 'snapshot:2ee2ef1b2f776a89',
      entrypointVersion: null,
    });

    expect(resolveEntrypointIdentityFromLaunchSpec({
      runtime: 'node',
      filePath: '/usr/local/bin/node',
      args: ['/work/apps/cli/.runner-snapshots/30bb29f6afae521d/index.mjs'],
    })).toMatchObject({
      status: 'known',
      source: 'launch_spec',
      comparableId: 'snapshot:30bb29f6afae521d',
    });
  });

  it('attests canonical package-dist snapshots while retaining live flat snapshot identity', () => {
    const runtimeAssetSha256 = 'a'.repeat(64);
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      `node /work/apps/cli/.runner-snapshots/30bb29f6afae521d-${runtimeAssetSha256}-package-dist-v2/package-dist/index.mjs claude`,
    )).toMatchObject({
      status: 'known',
      source: 'process_command',
      comparableId: `snapshot:30bb29f6afae521d-${runtimeAssetSha256}-package-dist-v2`,
      entrypointVersion: null,
    });

    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      'node /work/apps/cli/.runner-snapshots/2ee2ef1b2f776a89-package-dist-v1/package-dist/index.mjs claude',
    )).toMatchObject({
      status: 'known',
      source: 'process_command',
      comparableId: 'snapshot:2ee2ef1b2f776a89-package-dist-v1',
      entrypointVersion: null,
    });

    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      'node /work/apps/cli/.runner-snapshots/2ee2ef1b2f776a89/index.mjs claude',
    )).toMatchObject({
      status: 'known',
      comparableId: 'snapshot:2ee2ef1b2f776a89',
    });
  });

  it('roots a checkout that lives under a src or dist directory at its own CLI package', () => {
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      'node /home/alice/src/happier/apps/cli/src/index.ts daemon start-sync',
    )).toMatchObject({ status: 'known', comparableId: 'path:/home/alice/src/happier/apps/cli' });
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      'node C:\\Users\\Alice\\src\\apps\\cli\\src\\index.ts claude',
    )).toMatchObject({ status: 'known', comparableId: 'path:c:/users/alice/src/apps/cli' });
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      'node /opt/dist/happier/apps/cli/dist/index.mjs claude',
    )).toMatchObject({ status: 'known', comparableId: 'path:/opt/dist/happier/apps/cli' });
  });

  it.each(['happier opencode', '/opt/happier/bin/happier opencode', '/home/alice/.happier/cli/current/happier opencode'])(
    'identifies an installed CLI started as "%s" by the executable that runs', command => {
      const executablePath = '/opt/happier/cli/versions/1.4.0/happier';
      expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(command, executablePath))
        .toMatchObject({ status: 'known', comparableId: 'version:1.4.0', entrypointVersion: '1.4.0' });
    });

  it('identifies an installed CLI behind its links when the platform reports the path as typed', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'happier-installed-cli-')));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, 'cli/versions/1.4.0'), { recursive: true });
    await mkdir(join(root, 'bin'));
    await writeFile(join(root, 'cli/versions/1.4.0/happier'), '');
    await symlink(join(root, 'cli/versions/1.4.0'), join(root, 'cli/current'), 'junction');
    await symlink(join(root, 'cli/current/happier'), join(root, 'bin/happier'), 'file');
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand('happier opencode', join(root, 'bin/happier')))
      .toMatchObject({ status: 'known', comparableId: 'version:1.4.0' });
  });

  it('identifies an installed CLI whose Windows shortcut is a hard link', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'happier-installed-cli-')));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, 'cli/versions/1.4.0'), { recursive: true });
    await mkdir(join(root, 'bin'));
    await writeFile(join(root, 'cli/versions/1.4.0/happier.exe'), '');
    await writeFile(join(root, 'cli/current.version'), '1.4.0\n');
    await link(join(root, 'cli/versions/1.4.0/happier.exe'), join(root, 'bin/happier.exe'));
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand('happier opencode', join(root, 'bin/happier.exe')))
      .toMatchObject({ status: 'known', comparableId: 'version:1.4.0' });
  });

  it('keeps a source or snapshot runner on its own entrypoint, never on the program that runs it', () => {
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      'node /work/happier/apps/cli/src/index.ts opencode', '/usr/bin/node',
    )).toMatchObject({ status: 'known', comparableId: 'path:/work/happier/apps/cli' });
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand('unrecognized opencode', '/usr/bin/unrecognized'))
      .toMatchObject({ status: 'unknown' });
  });

  it('preserves case for POSIX runtime roots but normalizes Windows runtime roots', () => {
    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      'node /Work/Happier/apps/cli/src/index.ts daemon start-sync',
    )).toMatchObject({
      status: 'known',
      comparableId: 'path:/Work/Happier/apps/cli',
    });

    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      'node C:\\Users\\Alice\\Happier\\apps\\cli\\src\\index.ts daemon start-sync',
    )).toMatchObject({
      status: 'known',
      comparableId: 'path:c:/users/alice/happier/apps/cli',
    });

    expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(
      'node \\\\Server\\Share\\Happier\\apps\\cli\\dist\\index.mjs daemon start-sync',
    )).toMatchObject({
      status: 'known',
      comparableId: 'path://server/share/happier/apps/cli',
    });
  });
});
