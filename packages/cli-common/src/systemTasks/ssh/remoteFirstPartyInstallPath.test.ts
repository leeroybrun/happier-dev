import { describe, expect, it, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, readlink, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';

import { makeIdleVersionUseFixturePath } from '../../firstPartyRuntime/versionUse.fixture.js';

import {
  buildRemoteFirstPartyPromotionCommand,
  buildRemoteFirstPartyRetentionCommand,
  buildRemoteFirstPartyVersionInventoryCommand,
  pruneRemoteFirstPartyVersions,
  resolveRemoteFirstPartyInstallLayout,
} from './remoteFirstPartyInstallPath.js';

describe('remote first-party install layout', () => {
  it('carries the inventory exit and redacted stderr through the native failure projection', async () => {
    const layout = resolveRemoteFirstPartyInstallLayout({ componentId: 'happier-cli', versionId: '3.0.0' });
    const secret = 'inventory-secret-that-must-not-leave-the-controller';
    const runRemoteText = vi.fn(async () => ({ status: 73, stdout: '',
      stderr: `inventory input was unavailable\nAuthorization: Bearer ${secret}` }));
    const failure: unknown = await pruneRemoteFirstPartyVersions({ layout, runRemoteText }).catch(error => error);
    expect(failure).toMatchObject({ code: 'remote_version_command_failed', details: { kind: 'managedNative', nativeCause: {
      localCause: 'native_command_failed', command: 'run', exitCode: 73,
      failureCause: { phase: 'remote_install.version_inventory' }, stderr: expect.stringContaining('inventory input was unavailable'),
    } } });
    expect(JSON.stringify(failure)).not.toContain(secret);
    expect(String(failure)).not.toContain(secret);
    const actionFailure = normalizeActionExecutorThrownError(failure, 'machines.managed.acquire');
    expect(actionFailure).toMatchObject({ errorCode: 'remote_version_command_failed', details: { kind: 'managedNative',
      nativeCause: { exitCode: 73, stderr: expect.stringContaining('inventory input was unavailable') } } });
    expect(JSON.stringify(actionFailure)).not.toContain(secret);
    expect(runRemoteText).toHaveBeenCalledOnce();
  });

  it.skipIf(process.platform === 'win32')('inventories a fresh install and refuses a symlinked versions directory', async () => {
    const home = await mkdtemp(join(tmpdir(), 'happier-remote-version-inventory-'));
    try {
      const layout = resolveRemoteFirstPartyInstallLayout({ componentId: 'happier-cli', versionId: '3.0.0', remoteHomeDir: home });
      const inventory = () => promisify(execFile)('/bin/sh', ['-c', buildRemoteFirstPartyVersionInventoryCommand(layout)]);
      await expect(inventory()).resolves.toMatchObject({ stdout: 'current=\nprevious=\n' });
      await mkdir(layout.installRoot, { recursive: true });
      await symlink(home, layout.versionsDir);
      await expect(inventory()).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('versions directory is a symbolic link') });
    } finally { await rm(home, { recursive: true, force: true }); }
  });

  it.skipIf(process.platform === 'win32').each([true, false])('retains remote versions, warning only when lsof is unavailable: %s', async (unavailable) => {
    const home = await mkdtemp(join(tmpdir(), 'happier-remote-retention-warning-'));
    const layout = resolveRemoteFirstPartyInstallLayout({ componentId: 'happier-cli', versionId: '3.0.0', remoteHomeDir: home });
    const warning = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const tools = join(home, 'tools');
      await mkdir(tools);
      await writeFile(join(tools, 'ps'), '#!/bin/sh\nprintf "%s\\n" "$(id -u) fixture-process"\n', { mode: 0o755 });
      await writeFile(join(tools, 'lsof'), unavailable ? '#!/bin/sh\nexit 127\n' : '#!/bin/sh\nprintf "p1234\\nn%s\\n" "$active_path"\n', { mode: 0o755 });
      for (const id of ['1.0.0', '2.0.0', '3.0.0']) await mkdir(join(layout.versionsDir, id), { recursive: true });
      await symlink('versions/3.0.0', layout.currentPath);
      await symlink('versions/2.0.0', layout.previousPath);
      await pruneRemoteFirstPartyVersions({ layout, runRemoteText: async command => {
        const result = await promisify(execFile)('/bin/sh', ['-c', command], { env: { ...process.env, PATH: `${tools}:${process.env.PATH}`,
          active_path: join(layout.versionsDir, '1.0.0', 'support.so') } });
        return { status: 0, stdout: result.stdout, stderr: result.stderr };
      } });
      if (unavailable) {
        expect(warning).toHaveBeenCalledOnce();
        expect(String(warning.mock.calls[0]?.[0])).toContain('lsof');
        expect(String(warning.mock.calls[0]?.[0])).not.toContain(home);
      } else expect(warning).not.toHaveBeenCalled();
      expect((await readdir(layout.versionsDir)).sort()).toEqual(['1.0.0', '2.0.0', '3.0.0']);
    } finally { warning.mockRestore(); await rm(home, { recursive: true, force: true }); }
  });
  it.skipIf(process.platform === 'win32')('shares one native census across remote candidates while protecting active payloads', async () => {
    const home = await mkdtemp(join(tmpdir(), 'happier-remote-retention-'));
    const layout = resolveRemoteFirstPartyInstallLayout({ componentId: 'happier-cli', versionId: '6.0.0', remoteHomeDir: home });
    const ids = ['6.0.0', '5.0.0', '4.0.0', '3.0.0', '2.0.0', '1.0.0'];
    try {
      const tools = join(home, 'tools');
      const censusLog = join(home, 'census.log');
      await mkdir(tools);
      await writeFile(join(tools, 'ps'), '#!/bin/sh\nprintf "ps\\n" >> "$census_log"\nprintf "%s\\n" "$(id -u) external-node $script_path"\n', { mode: 0o755 });
      await writeFile(join(tools, 'lsof'), '#!/bin/sh\nprintf "lsof\\n" >> "$census_log"\nprintf "p1234\\nn%s\\n" "$open_path"\n', { mode: 0o755 });
      for (const id of ids) await mkdir(join(layout.versionsDir, id), { recursive: true });
      await writeFile(join(layout.versionsDir, '1.0.0', 'entry.mjs'), 'export {};');
      await writeFile(join(layout.versionsDir, '2.0.0', 'support.so'), 'support');
      await symlink('versions/6.0.0', layout.currentPath);
      await symlink('versions/5.0.0', layout.previousPath);
      const command = buildRemoteFirstPartyRetentionCommand({
        layout, inventory: `current=6.0.0\nprevious=5.0.0\n${ids.map((id) => `version=${id}`).join('\n')}\n`,
      });
      expect(command).not.toBeNull();
      await promisify(execFile)('/bin/sh', ['-c', command!], {
        env: { ...process.env, PATH: `${tools}:${process.env.PATH}`, census_log: censusLog,
          script_path: join(layout.versionsDir, '1.0.0', 'entry.mjs'), open_path: join(layout.versionsDir, '2.0.0', 'support.so') },
      });
      expect((await readFile(censusLog, 'utf8')).trim().split('\n')).toEqual(['ps', 'lsof']);
      expect((await readdir(layout.versionsDir)).sort()).toEqual(['1.0.0', '2.0.0', '5.0.0', '6.0.0']);
    } finally { await rm(home, { recursive: true, force: true }); }
  });
  it.skipIf(process.platform === 'win32').each([true, false, undefined])('suppresses runtime migration only for managed image CLI promotion: %s', async (managedGuest) => {
    const root = await mkdtemp(join(tmpdir(), 'happier-remote-cli-promotion-'));
    try {
      const payload = join(root, 'payload');
      await mkdir(payload);
      // The staged CLI process is the OS boundary. Its observable migration
      // side effect mirrors self __install-payload's existing environment opt-out.
      await writeFile(join(payload, 'happier'), '#!/bin/sh\nprintf "%s\\n" "$HAPPIER_FIRST_PARTY_INSTALL_HOME" "$@"\nif [ "$HAPPIER_CLI_SKIP_INSTALL_PAYLOAD_MIGRATION" != 1 ]; then mkdir "$migration_marker"; fi\n', { mode: 0o755 });
      const command = buildRemoteFirstPartyPromotionCommand({
        layout: resolveRemoteFirstPartyInstallLayout({ componentId: 'happier-cli', versionId: '1.2.3', remoteHomeDir: root }),
        payloadRootExpression: '"$payload_root"',
        cliInstall: { componentId: 'happier-cli', channel: 'stable', versionId: '1.2.3',
          ...(managedGuest === undefined ? {} : { managedGuest }) },
      });
      const result = await promisify(execFile)('/bin/sh', ['-c', command], { env: { ...process.env, payload_root: payload,
        HAPPIER_CLI_SKIP_INSTALL_PAYLOAD_MIGRATION: '', migration_marker: join(root, 'runtime-migration') } });
      expect(result.stdout.trim().split('\n')).toEqual([
        root, 'self', '__install-payload', '--component', 'happier-cli', '--payload-root', payload,
        '--version', '1.2.3', '--channel', 'stable', ...(managedGuest ? ['--managed-guest'] : []),
      ]);
      expect((await readdir(root)).includes('runtime-migration')).toBe(managedGuest !== true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('does not remove current or previous when promotion retries a protected version or has an invalid payload', async () => {
    if (process.platform === 'win32') return;
    const home = await mkdtemp(join(tmpdir(), 'happier-promote-failure-'));
    const installRoot = join(home, '.happier', 'cli');
    try {
      for (const id of ['1.0.0', '2.0.0']) {
        await mkdir(join(installRoot, 'versions', id), { recursive: true });
        await writeFile(join(installRoot, 'versions', id, 'happier'), id, { mode: 0o755 });
      }
      await symlink('versions/2.0.0', join(installRoot, 'current'));
      await symlink('versions/1.0.0', join(installRoot, 'previous'));
      for (const versionId of ['2.0.0', '1.0.0', '3.0.0']) {
        const command = buildRemoteFirstPartyPromotionCommand({
          layout: resolveRemoteFirstPartyInstallLayout({ componentId: 'happier-cli', versionId }),
          payloadRootExpression: '"$missing_payload"',
        });
        await expect(promisify(execFile)('/bin/sh', ['-c', command], { env: { ...process.env, HOME: home, missing_payload: join(home, 'missing') } })).rejects.toMatchObject({ code: 1 });
        expect(await readFile(join(installRoot, 'current', 'happier'), 'utf8')).toBe('2.0.0');
        expect(await readFile(join(installRoot, 'previous', 'happier'), 'utf8')).toBe('1.0.0');
      }
      const payload = join(home, 'retry-payload');
      await mkdir(payload);
      await writeFile(join(payload, 'happier'), 'replacement');
      for (const versionId of ['2.0.0', '1.0.0']) {
        const command = buildRemoteFirstPartyPromotionCommand({
          layout: resolveRemoteFirstPartyInstallLayout({ componentId: 'happier-cli', versionId }),
          payloadRootExpression: '"$retry_payload"',
        });
        await promisify(execFile)('/bin/sh', ['-c', command], { env: { ...process.env, HOME: home, retry_payload: payload } });
        expect(await readFile(join(installRoot, 'current', 'happier'), 'utf8')).toBe(versionId);
        expect(await readFile(join(installRoot, 'previous', 'happier'), 'utf8')).toBe(versionId === '2.0.0' ? '1.0.0' : '2.0.0');
      }
    } finally { await rm(home, { recursive: true, force: true }); }
  });

  it('rechecks activation pointers before applying a previously resolved prune set', async () => {
    if (process.platform === 'win32') return;
    const home = await mkdtemp(join(tmpdir(), 'happier-prune-guard-'));
    const installRoot = join(home, '.happier', 'cli');
    const layout = resolveRemoteFirstPartyInstallLayout({ componentId: 'happier-cli', versionId: 'unused' });
    try {
      const env = { ...process.env, HOME: home, PATH: await makeIdleVersionUseFixturePath(home) };
      const run = (command: string) => promisify(execFile)('/bin/sh', ['-c', command], { env });
      for (const id of ['1.0.0', '2.0.0', '3.0.0']) await mkdir(join(installRoot, 'versions', id), { recursive: true });
      await symlink('versions/3.0.0', join(installRoot, 'current'));
      await symlink('versions/2.0.0', join(installRoot, 'previous'));
      const inventory = (await run(buildRemoteFirstPartyVersionInventoryCommand(layout))).stdout;
      const command = buildRemoteFirstPartyRetentionCommand({ layout, inventory });
      expect(command).not.toBeNull();
      await rm(join(installRoot, 'current'));
      await symlink('versions/1.0.0', join(installRoot, 'current'));
      await run(command!);
      expect((await stat(join(installRoot, 'versions', '1.0.0'))).isDirectory()).toBe(true);
      for (const inventory of ['version=..', 'version=../outside', 'version=unsafe;command']) {
        expect(() => buildRemoteFirstPartyRetentionCommand({ layout, inventory })).toThrow('Invalid remote version inventory');
      }
    } finally { await rm(home, { recursive: true, force: true }); }
  });

  it.each(['.', '..'])('refuses a version id that addresses a parent instead of a version: %s', (versionId) => {
    expect(() => resolveRemoteFirstPartyInstallLayout({ componentId: 'happier-cli', versionId })).toThrow();
  });
  it('builds the canonical versioned install layout for every remote installer strategy', () => {
    expect(resolveRemoteFirstPartyInstallLayout({
      componentId: 'happier-cli',
      channel: 'preview',
      versionId: "preview-1'break-quote",
    })).toEqual({
      remoteHomeDir: '$HOME/.happier',
      installRoot: '$HOME/.happier/cli-preview',
      versionsDir: '$HOME/.happier/cli-preview/versions',
      versionDir: '$HOME/.happier/cli-preview/versions/preview-1-break-quote',
      currentPath: '$HOME/.happier/cli-preview/current',
      previousPath: '$HOME/.happier/cli-preview/previous',
      binaryPath: '$HOME/.happier/cli-preview/current/happier',
    });
  });

  it('promotes the next version and preserves the previous target in a real remote shell', async () => {
    if (process.platform === 'win32') return; // The shared promotion command runs on POSIX targets.
    const root = await mkdtemp(join(tmpdir(), 'happier-promote-'));
    const home = join(root, 'home with spaces');
    const payload = join(root, 'payload');
    try {
      await mkdir(home);
      for (const versionId of ['1.2.3', '1.2.4']) {
        await mkdir(payload, { recursive: true });
        await writeFile(join(payload, 'happier'), '#!/bin/sh\nexit 0\n');
        const stagedBinary = await stat(join(payload, 'happier'));
        const command = buildRemoteFirstPartyPromotionCommand({
          layout: resolveRemoteFirstPartyInstallLayout({ componentId: 'happier-cli', channel: 'stable', versionId }),
          payloadRootExpression: '"$payload_root"',
        });
        await promisify(execFile)('/bin/sh', ['-c', command], {
          cwd: root, env: { ...process.env, HOME: home, payload_root: payload },
        });
        // Same-filesystem staging must not allocate a second payload's worth of disk.
        const installedBinary = await stat(join(home, '.happier', 'cli', 'versions', versionId, 'happier'));
        expect({ device: installedBinary.dev, inode: installedBinary.ino }).toEqual({ device: stagedBinary.dev, inode: stagedBinary.ino });
      }
      const installRoot = join(home, '.happier', 'cli');
      expect(await readlink(join(installRoot, 'current'))).toBe(join(installRoot, 'versions', '1.2.4'));
      expect(await readlink(join(installRoot, 'previous'))).toBe(join(installRoot, 'versions', '1.2.3'));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
