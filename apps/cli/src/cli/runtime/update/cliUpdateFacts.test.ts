import { copyFileSync, linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CliUpdateFactsSchema } from '@happier-dev/protocol';

import { readCliUpdateFacts } from './cliUpdateFacts';

describe('readCliUpdateFacts (K5)', () => {
  let homeDir = '';
  beforeEach(() => {
    homeDir = mkdtempSync(join(tmpdir(), 'happier-cli-update-facts-'));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(homeDir, { recursive: true, force: true });
  });

  function installManaged(root: string, versionId: string): string {
    const versionDir = join(homeDir, root, 'versions', versionId);
    mkdirSync(versionDir, { recursive: true });
    writeFileSync(join(versionDir, 'happier'), 'binary');
    writeFileSync(join(homeDir, root, 'current.version'), `${versionId}\n`);
    return join(versionDir, 'happier');
  }

  it('reports a managed install with its ring-filtered latest, update command and last outcome', () => {
    const execPath = installManaged('cli-preview', '0.3.13-preview.1');
    mkdirSync(join(homeDir, 'cache'), { recursive: true });
    writeFileSync(join(homeDir, 'cache', 'update.preview.json'), JSON.stringify({ checkedAt: 1, latest: '0.3.14-preview.3' }));
    writeFileSync(join(homeDir, 'cli-preview', 'last-update.json'), JSON.stringify({
      targetVersion: '0.3.13-preview.1', outcome: 'pendingReconnect', at: 5, message: null,
    }));

    const facts = readCliUpdateFacts({
      homeDir,
      publicReleaseRing: 'preview',
      currentVersion: '0.3.13-preview.1',
      execPath,
      invokedPath: execPath,
      npmPackageName: '@happier-dev/cli',
    });

    expect(CliUpdateFactsSchema.parse(facts)).toEqual({
      currentVersion: '0.3.13-preview.1',
      latestVersion: '0.3.14-preview.3',
      channel: 'preview',
      installSource: 'managed',
      updateCommand: 'hprev self update',
      canUpdateRemotely: true,
      lastUpdate: { targetVersion: '0.3.13-preview.1', outcome: 'pendingReconnect', at: 5, message: null },
    });
  });

  it('offers a managed Windows payload a remote update', () => {
    const execPath = installManaged('cli', '0.3.13');
    expect(readCliUpdateFacts({
      homeDir, publicReleaseRing: 'stable', currentVersion: '0.3.13', execPath, invokedPath: execPath, npmPackageName: '@happier-dev/cli',
    })).toMatchObject({ installSource: 'managed', canUpdateRemotely: true, updateCommand: 'happier self update' });
  });

  it.each([
    ['hardlink', linkSync],
    ['copy', copyFileSync],
  ])('offers a remote update through an installer-owned Windows %s', (_kind, createShim) => {
    const installed = installManaged('cli', '0.3.13') + '.exe';
    writeFileSync(installed, 'binary');
    const bin = join(homeDir, 'bin');
    mkdirSync(bin);
    const shim = join(bin, 'happier.exe');
    createShim(installed, shim);

    expect(readCliUpdateFacts({
      homeDir, publicReleaseRing: 'stable', currentVersion: '0.3.13', execPath: shim,
      invokedPath: shim, npmPackageName: '@happier-dev/cli',
    })).toMatchObject({ installSource: 'managed', canUpdateRemotely: true, updateCommand: 'happier self update' });
  });

  it('keeps a stale copy of the default Windows shim managed for its recorded ring', () => {
    const currentVersion = '0.3.13-preview.1';
    const targetVersion = '0.3.14-preview.1';
    const previous = installManaged('cli-preview', currentVersion) + '.exe';
    const target = installManaged('cli-preview', targetVersion) + '.exe';
    writeFileSync(previous, 'previous binary');
    writeFileSync(target, 'current binary');
    writeFileSync(join(homeDir, 'default-cli-release-channel.json'), JSON.stringify({ releaseChannel: 'preview' }));
    writeFileSync(join(homeDir, 'cli-preview', 'last-update.json'), JSON.stringify({
      targetVersion, outcome: 'succeeded', at: 5, message: null,
    }));
    installManaged('cli', '0.3.15');
    const bin = join(homeDir, 'bin');
    mkdirSync(bin);
    const shim = join(bin, 'happier.exe');
    copyFileSync(previous, shim);

    const read = (publicReleaseRing: 'preview' | 'stable') => readCliUpdateFacts({
      homeDir, publicReleaseRing, currentVersion, execPath: shim,
      invokedPath: shim, npmPackageName: '@happier-dev/cli',
    });
    expect(read('preview')).toMatchObject({
      currentVersion, installSource: 'managed', canUpdateRemotely: true,
      updateCommand: 'hprev self update', restartRequiredVersion: targetVersion,
    });
    expect(read('stable')).toMatchObject({ installSource: 'other', canUpdateRemotely: false });
  });

  it('reports the installed update awaiting restart from the shared installation', () => {
    const installHome = join(homeDir, 'installation');
    const previous = '0.3.13-stable.1';
    const target = '0.3.14-stable.1';
    const previousBinary = installManaged('installation/cli', previous);
    const targetBinary = installManaged('installation/cli', target);
    vi.stubEnv('HAPPIER_FIRST_PARTY_INSTALL_HOME', installHome);
    const updateRecord = { targetVersion: target, outcome: 'succeeded', at: 5, message: null };
    const writeUpdateRecord = (record: unknown) => writeFileSync(join(installHome, 'cli', 'last-update.json'), JSON.stringify(record));
    const read = (currentVersion: string, execPath: string) => CliUpdateFactsSchema.parse(readCliUpdateFacts({
      homeDir: join(homeDir, 'private'), publicReleaseRing: 'stable', currentVersion,
      execPath, invokedPath: execPath, npmPackageName: '@happier-dev/cli',
    }));

    writeUpdateRecord(updateRecord);
    expect(read(previous, previousBinary)).toMatchObject({
      installSource: 'managed', canUpdateRemotely: true, lastUpdate: updateRecord, restartRequiredVersion: target,
    });
    expect(read(target, targetBinary).restartRequiredVersion).toBeUndefined();

    installManaged('installation/cli', previous);
    expect(read(previous, previousBinary).restartRequiredVersion).toBeUndefined();

    installManaged('installation/cli', target);
    writeUpdateRecord({ ...updateRecord, outcome: 'pendingReconnect' });
    expect(read(previous, previousBinary).restartRequiredVersion).toBeUndefined();
  });

  it('names the package manager\'s command for an npm install and never offers a remote update', () => {
    const packageRoot = join(homeDir, 'global', 'node_modules', '@happier-dev', 'cli');
    mkdirSync(join(packageRoot, 'bin'), { recursive: true });
    writeFileSync(join(packageRoot, 'package.json'), JSON.stringify({ name: '@happier-dev/cli' }));
    writeFileSync(join(packageRoot, 'bin', 'happier.mjs'), '');

    expect(readCliUpdateFacts({
      homeDir,
      publicReleaseRing: 'stable',
      currentVersion: '0.3.12',
      execPath: '/usr/bin/node',
      invokedPath: join(packageRoot, 'bin', 'happier.mjs'),
      npmPackageName: '@happier-dev/cli',
    })).toMatchObject({
      installSource: 'npm',
      updateCommand: 'npm install -g @happier-dev/cli@latest',
      canUpdateRemotely: false,
      lastUpdate: null,
      latestVersion: null,
    });
  });

  it.skipIf(process.platform === 'win32')('never names Homebrew for a CLI that only runs on a Homebrew Node', () => {
    // Homebrew's Node resolves into its own keg (`Cellar/node/<version>/bin/node`); that keg is
    // Node's, not this CLI's, so it neither names `brew upgrade node` nor hides the npm install.
    const nodeKeg = join(homeDir, 'homebrew', 'Cellar', 'node', '22.9.0', 'bin', 'node');
    mkdirSync(join(nodeKeg, '..'), { recursive: true });
    writeFileSync(nodeKeg, 'binary');
    mkdirSync(join(homeDir, 'homebrew', 'opt'), { recursive: true });
    symlinkSync(join('..', 'Cellar', 'node', '22.9.0'), join(homeDir, 'homebrew', 'opt', 'node'));
    const packageRoot = join(homeDir, 'homebrew', 'lib', 'node_modules', '@happier-dev', 'cli');
    mkdirSync(join(packageRoot, 'bin'), { recursive: true });
    writeFileSync(join(packageRoot, 'package.json'), JSON.stringify({ name: '@happier-dev/cli' }));
    writeFileSync(join(packageRoot, 'bin', 'happier.mjs'), '');
    const checkout = join(homeDir, 'src', 'happier', 'apps', 'cli', 'dist', 'index.mjs');
    mkdirSync(join(checkout, '..'), { recursive: true });
    writeFileSync(checkout, '');

    const read = (invokedPath: string) => readCliUpdateFacts({
      homeDir, publicReleaseRing: 'stable', currentVersion: '1.0.0', execPath: nodeKeg, invokedPath, npmPackageName: '@happier-dev/cli',
    });
    expect(read(join(packageRoot, 'bin', 'happier.mjs'))).toMatchObject({
      installSource: 'npm',
      updateCommand: 'npm install -g @happier-dev/cli@latest',
    });
    expect(read(checkout)).toMatchObject({ installSource: 'other', updateCommand: null });
  });

  it('treats a binary outside the managed layout as other, with no command', () => {
    const stray = join(homeDir, 'somewhere', 'happier');
    mkdirSync(join(homeDir, 'somewhere'), { recursive: true });
    writeFileSync(stray, 'binary');
    installManaged('cli', '0.3.13');
    expect(readCliUpdateFacts({
      homeDir, publicReleaseRing: 'stable', currentVersion: '0.3.13', execPath: stray, invokedPath: stray, npmPackageName: '@happier-dev/cli',
    })).toMatchObject({ installSource: 'other', updateCommand: null, canUpdateRemotely: false });
  });
});
