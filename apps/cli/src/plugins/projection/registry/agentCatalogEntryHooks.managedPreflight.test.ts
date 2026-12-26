import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readFile, symlink } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveExecutableCommand } from '@happier-dev/cli-common/process';
import { describe, expect, it } from 'vitest';
import { probeAgentModelsBestEffort } from '@/capabilities/probes/agentModelsProbe';
import { probeAgentModesBestEffort } from '@/capabilities/probes/agentModesProbe';
import { preflightCatalogEntryFixture } from '@/capabilities/probes/preflightSessionControlsProbeAdapter.testkit';
import { createHappierLinuxScopeName, formatProcessOwnerTag } from '@/processes/ownerTag';
import { withTempDir } from '@/testkit/fs/tempDir';
import { readTestProcessPid, spawnTestProcess, waitForProcessExit } from '@/testkit/process/spawn';
import { createManagedPreflightFixture as fixture } from './agentCatalogEntryHooks.managedPreflight.testkit';

function expectChildClosed(pid: number | undefined) {
  expect(pid).toBeTypeOf('number');
  expect(() => process.kill(pid!, 0)).toThrow();
}

describe('scoped managed preflight service', () => {
  it.skipIf(process.platform !== 'linux')('ends an active preflight server when its Linux daemon scope dies and keeps a Session server', async (context) => {
    const systemdRun = resolveExecutableCommand('systemd-run', { env: {} });
    const systemctl = resolveExecutableCommand('systemctl', { env: {} });
    if (!systemdRun || !systemctl) context.skip();
    try {
      execFileSync(systemctl!, ['--user', 'show', '-p', 'Version'], { stdio: 'ignore' });
    } catch {
      context.skip();
    }

    await withTempDir('happier-preflight-daemon-death-', async directory => {
      await symlink(systemdRun!, join(directory, 'systemd-run'));
      await symlink(systemctl!, join(directory, 'systemctl'));
      const ownerTag = formatProcessOwnerTag({ happierHomeDir: directory, owner: { kind: 'happier' } });
      const unit = createHappierLinuxScopeName(ownerTag)!;
      const fixtureModule = pathToFileURL(join(process.cwd(), 'src/plugins/projection/registry/agentCatalogEntryHooks.managedPreflight.testkit.ts')).href;
      const sourceRuntime = pathToFileURL(join(process.cwd(), '../../packages/cli-common/registerSourceRuntime.mjs')).href;
      const sessionPidFile = join(directory, 'session-pid');
      const daemonSource = `
        import { writeFile } from 'node:fs/promises';
        import { createManagedPreflightFixture } from ${JSON.stringify(fixtureModule)};
        const fixture = await createManagedPreflightFixture(undefined, 'probeModes');
        const session = await createManagedPreflightFixture(undefined, 'probeModes', 'running-session');
        process.on('SIGTERM', () => { void Promise.allSettled([fixture.stop(), session.stop()]); });
        const start = target => target.adapter.probeModesRaw({
          cwd: target.root, timeoutMs: 120_000, accountSettings: { wait: true },
        }).catch(() => undefined);
        try {
          const probes = [start(fixture), start(session)];
          await Promise.all([fixture.inventory, session.inventory]);
          await writeFile(${JSON.stringify(sessionPidFile)}, String(session.pid()));
          console.log(fixture.pid());
          await Promise.all(probes);
        } finally { await Promise.all([fixture.dispose(), session.dispose()]); }
      `;
      const daemon = spawnTestProcess(systemdRun!, ['--user', '--scope', '--quiet', '--collect', `--unit=${unit}`, '--',
        process.execPath, '--conditions=happier-source', '--import', sourceRuntime, '--input-type=module', '-e', daemonSource], {
        stdio: ['ignore', 'pipe', 'inherit'],
        env: {
          ...process.env, PATH: [directory, process.env.PATH].filter(Boolean).join(delimiter),
          HAPPIER_HOME_DIR: directory, TMPDIR: directory, HAPPIER_PROCESS_OWNER: ownerTag,
        },
      });
      const exited = once(daemon, 'exit');
      const services: { pid: number; birth: string }[] = [];
      const birthOf = async (pid: number) => (await readFile(`/proc/${pid}/stat`, 'utf8'))
        .split(') ').at(-1)?.split(' ')[19];
      const record = async (pid: number) => {
        const birth = await birthOf(pid);
        if (!birth) throw new Error('Missing fixture process start identity');
        services.push({ pid, birth });
        expect(await readFile(`/proc/${pid}/cgroup`, 'utf8')).toContain(`happier-service-${ownerTag.split('.')[1]}`);
        return birth;
      };
      try {
        const pid = await readTestProcessPid(daemon, { timeoutMs: 45_000 });
        const sessionPid = Number(await readFile(sessionPidFile, 'utf8'));
        const [, sessionBirth] = await Promise.all([record(pid), record(sessionPid)]);
        daemon.kill('SIGKILL');
        expect(await exited).toEqual([null, 'SIGKILL']);
        expect(await waitForProcessExit(pid, { timeoutMs: 5_000 })).toBe(true);
        expect(await birthOf(sessionPid)).toBe(sessionBirth);
      } finally {
        daemon.kill('SIGTERM');
        await exited;
        for (const service of services) {
          if (await birthOf(service.pid).catch(() => undefined) !== service.birth) continue;
          try { process.kill(service.pid, 'SIGKILL'); } catch { /* The exact child may have just exited. */ }
          await waitForProcessExit(service.pid);
        }
      }
    });
  }, 70_000);

  it('leaves zero live children after three catalog probes and daemon-owner disposal', async () => {
    const f = await fixture();
    const pids: number[] = [];
    try {
      for (let index = 0; index < 3; index++) {
        await f.adapter?.probeCatalogsRaw?.({ cwd: f.root, timeoutMs: 30_000 });
        expectChildClosed(f.pid());
        pids.push(f.pid()!);
      }
      await f.stop();
      expect(pids.filter(pid => { try { process.kill(pid, 0); return true; } catch { return false; } })).toHaveLength(0);
    } finally { await f.dispose(); }
  }, 60_000);

  it('stops an active preflight server when the daemon managed-service owner stops', async () => {
    const f = await fixture(undefined, 'probeModes');
    let probe: Promise<unknown> | undefined;
    try {
      probe = f.adapter?.probeModesRaw?.({ cwd: f.root, timeoutMs: 30_000, accountSettings: { wait: true } });
      void probe?.catch(() => undefined);
      await f.inventory;
      await expect.poll(() => readFile(f.pendingMarker, 'utf8')).toBe('pending');
      await f.stop();
      expectChildClosed(f.pid());
      await Promise.allSettled([probe]);
    } finally { await f.dispose(); }
  }, 60_000);

  it('ends an external mode callback whose healthy native service never answers inventory, then closes its process', async () => {
    const f = await fixture(undefined, 'probeModes');
    try {
      if (!f.adapter?.probeModesRaw) throw new Error('Missing real projected mode adapter');
      let outcome: unknown = 'pending';
      const discovery = f.adapter.probeModesRaw({ cwd: f.root, timeoutMs: 2_000, accountSettings: { wait: true } });
      void discovery.then(value => { outcome = value; }, error => { outcome = error; });
      await f.inventory;
      await expect.poll(() => readFile(f.pendingMarker, 'utf8')).toBe('pending');
      // The native budget initiates cancellation; the existing process owner
      // still completes its normal child-disposal lifetime before settlement.
      await expect.poll(() => outcome, { timeout: 10_000 }).toMatchObject({ name: 'AgentPreflightDeadlineError' });
      expectChildClosed(f.pid());
    } finally { await f.dispose(); }
  }, 60_000);

  it('keeps a delayed native inventory success inside the authored mode budget and disposes its child', async () => {
    const f = await fixture(undefined, 'probeModes');
    try {
      await expect(f.adapter?.probeModesRaw?.({ cwd: f.root, timeoutMs: 30_000 })).resolves.toEqual([
        { name: 'build', description: 'Native build mode' },
        { name: 'custom-review', description: 'Project mode' },
      ]);
      expectChildClosed(f.pid());
    } finally { await f.dispose(); }
  }, 60_000);

  it.each([true, false])('probes the native OpenCode mode inventory through the normal host owner (hook bound: %s)', async (bindProbe) => {
    const f = await fixture({ bindProbe });
    try {
      if (!f.adapter) throw new Error('Missing real projected preflight adapter');
      const observation = await probeAgentModesBestEffort({ agentId: 'opencode', cwd: f.root,
        accountSettings: { opencodeCliGeneration: 'stable' },
        catalogEntry: preflightCatalogEntryFixture('opencode', f.adapter) });
      expect(observation.availableModes).toEqual(bindProbe ? [
        { id: 'build', name: 'build', description: 'Native build mode' },
        { id: 'custom-review', name: 'custom-review', description: 'Project mode' },
      ] : []);
      expect(observation.source === 'dynamic').toBe(bindProbe);
    } finally { await f.dispose(); }
  }, 60_000);

  it('reads the native OpenCode model catalog with the selected tool and native data directory', async () => {
    const f = await fixture({ bindProbe: true, requireDataHome: true });
    try {
      if (!f.adapter?.probeModelsRaw) throw new Error('Missing real projected model adapter');
      const params = {
        cwd: f.root,
        accountSettings: { opencodeCliGeneration: 'v2' },
        env: { PATH: f.root, HOME: f.root, USERPROFILE: f.root, XDG_DATA_HOME: f.root, HAPPIER_HOME_DIR: f.root },
      };
      // The scoped tool can start the native service without an OpenCode binary on ambient PATH.
      await expect(f.adapter.probeModelsRaw({ ...params, timeoutMs: 30_000 })).resolves.toEqual([
        expect.objectContaining({ id: 'native-source/native-model' }),
      ]);
      await expect(probeAgentModelsBestEffort({
        ...params,
        agentId: 'opencode',
        catalogEntry: preflightCatalogEntryFixture('opencode', f.adapter),
      })).resolves.toMatchObject({
        source: 'dynamic',
        availableModels: expect.arrayContaining([expect.objectContaining({ id: 'native-source/native-model' })]),
      });
    } finally { await f.dispose(); }
  }, 60_000);

  it('uses the real managed service owner with the selected environment and cwd, then closes its process', async () => {
    const f = await fixture();
    try {
      await expect(f.adapter?.probeCatalogsRaw?.({ cwd: f.root, timeoutMs: 30_000, env: { SELECTED_NATIVE: 'project-selection' } })).resolves.toMatchObject({ commands: [{ name: 'project-command' }], skills: [], cwd: f.root, selected: 'project-selection', authenticated: true });
      expectChildClosed(f.pid());
    } finally { await f.dispose(); }
  }, 60_000);

  it('cancels a pending native read and closes the managed process on the containing probe deadline', async () => {
    const f = await fixture();
    try {
      await expect(f.adapter?.probeCatalogsRaw?.({ cwd: f.root, timeoutMs: 2_000, accountSettings: { wait: true } })).rejects.toThrow();
      expectChildClosed(f.pid());
    } finally { await f.dispose(); }
  }, 60_000);
});
