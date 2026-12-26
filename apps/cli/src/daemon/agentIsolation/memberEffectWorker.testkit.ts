import {
  spawn,
  type ChildProcessWithoutNullStreams,
  type SpawnOptions,
} from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The OS boundary maps a guest UID/home onto a disposable host directory. It
// reads the actual production frame, then executes the real finite entrypoint;
// it never supplies an install result or changes the admitted operation.
const worker = String.raw`
void (async () => {
    const { readAgentLaunchFrame } = await import(process.env.HAPPIER_TEST_FRAME_ENTRY);
    const frame = await readAgentLaunchFrame(process.stdin, undefined, true);
    if (!frame.nativeIdentity) throw new Error('Missing native identity');
    const backing = process.env.HAPPIER_TEST_MEMBER_BACKING;
    const checkout = JSON.parse(process.env.HAPPIER_TEST_WORKSPACE_CHECKOUT ?? 'null');
    const map = value => typeof value === 'string' ? value.split(frame.nativeIdentity.home).join(backing) : value;
    if (frame.action === 'retire_operation') {
      const { retireAgentLaunchOperationRuntime } = await import(process.env.HAPPIER_TEST_RUNTIME_ENTRY);
      await retireAgentLaunchOperationRuntime(backing, map(frame.runtimeHome));
      process.stdin.destroy();
      return;
    }
    if (!['agent-install-effect', 'filesystem-effect', 'workspace-effect'].includes(frame.args[0])) throw new Error('Unexpected native effect');
    // The member workspace root is a logical OS path; its disposable backing stands in for it.
    const workspaceRoot = process.env.HAPPIER_TEST_MEMBER_WORKSPACE_ROOT, workspaceBacking = process.env.HAPPIER_TEST_MEMBER_WORKSPACE_BACKING;
    const swap = (value, from, to) => typeof value === 'string' && (value === from || value.startsWith(from + '/')) ? to + value.slice(from.length) : value;
    if (frame.args[0] === 'workspace-effect' && workspaceRoot && workspaceBacking) {
      const promises = require('node:fs/promises');
      const toBacking = path => swap(swap(path, frame.nativeIdentity.home, backing), workspaceRoot, workspaceBacking);
      const toLogical = path => swap(swap(path, backing, frame.nativeIdentity.home), workspaceBacking, workspaceRoot);
      for (const name of ['readFile', 'stat', 'lstat', 'readdir', 'open', 'access', 'mkdir', 'rm', 'chmod', 'writeFile', 'unlink', 'mkdtemp']) {
        const original = promises[name];
        promises[name] = (path, ...rest) => original(toBacking(path), ...rest);
      }
      for (const name of ['link', 'copyFile', 'cp', 'rename']) {
        const original = promises[name];
        promises[name] = (from, to, ...rest) => {
          const destination = swap(to, workspaceRoot, workspaceBacking);
          if (name === 'rename' && destination !== to && process.env.HAPPIER_TEST_MEMBER_DENY_WORKSPACE_RENAME === '1') {
            throw Object.assign(new Error('Native return promotion denied'), { code: 'EACCES' });
          }
          return original(toBacking(from), toBacking(to), ...rest);
        };
      }
      const realpath = promises.realpath;
      promises.realpath = async (path, ...rest) => toLogical(await realpath(toBacking(path), ...rest));
      require('node:module').syncBuiltinESMExports();
    }
    for (const key of Object.keys(process.env)) if (!key.startsWith('HAPPIER_TEST_') && key !== 'TSX_TSCONFIG_PATH') delete process.env[key];
    Object.assign(process.env, Object.fromEntries(Object.entries(frame.environment).map(([key, value]) => [key, map(value)])));
    const fs = await import('node:fs/promises');
    await fs.mkdir(map(frame.runtimeHome), { recursive: true });
    if (frame.args[0] === 'agent-install-effect') {
      const { runMemberAgentInstallEffect } = await import(process.env.HAPPIER_TEST_INSTALL_ENTRY);
      setImmediate(() => process.stdin.resume());
      await runMemberAgentInstallEffect(process.stdin, process.stdout, new AbortController().signal);
    } else if (frame.args[0] === 'workspace-effect') {
      const cwd = workspaceRoot && workspaceBacking ? swap(frame.cwd, workspaceRoot, workspaceBacking) : frame.cwd;
      process.chdir(cwd);
      // The real CLI sees the OS path from the launch frame while Git uses its backing.
      if (cwd !== frame.cwd) process.cwd = () => frame.cwd;
      if (checkout) {
        const { expectedIdentity, gitTrace, forge } = checkout;
        for (const [key, value] of Object.entries(expectedIdentity)) {
          if (frame.nativeIdentity[key] !== value) throw new Error('Unexpected checkout member identity');
        }
        const processes = require('node:child_process');
        const { appendFileSync } = require('node:fs');
        const spawn = processes.spawn;
        processes.spawn = (command, args, options) => {
          if (command === 'git' || command.endsWith('/git')) {
            const operation = args.find(arg => arg === 'clone' || arg === 'fetch' || arg === 'worktree');
            appendFileSync(gitTrace, (operation ?? 'inspect') + '\n');
            if (forge?.publicRepository && (operation === 'clone' || operation === 'fetch')) {
              args = ['-c', 'url.file://' + forge.publicRepository + '.insteadOf=' + forge.remote, ...args];
            }
            if (workspaceRoot && workspaceBacking) {
              options = { ...options, cwd: swap(options?.cwd ?? frame.cwd, workspaceRoot, workspaceBacking) };
            }
          }
          return spawn(command, args, options);
        };
        require('node:module').syncBuiltinESMExports();
        if (forge) {
          const fetch = globalThis.fetch;
          globalThis.fetch = (resource, init) => {
            const url = String(resource instanceof Request ? resource.url : resource);
            if (url.startsWith(forge.remote + '/')) return fetch(forge.http + url.slice(forge.remote.length), init);
            if (url.startsWith(forge.api + '/')) return fetch(new URL('/api' + url.slice(forge.api.length), forge.http), init);
            return fetch(resource, init);
          };
        }
      }
      const entry = process.env.HAPPIER_TEST_CLI_ENTRY;
      process.argv.splice(1, process.argv.length, require('node:url').fileURLToPath(entry), ...frame.args);
      await import(entry);
    } else {
      const { runFilesystemEffectInternal } = await import(process.env.HAPPIER_TEST_FILESYSTEM_ENTRY);
      setImmediate(() => process.stdin.resume());
      await runFilesystemEffectInternal(process.stdin, process.stdout);
    }
})().catch(error => { process.stderr.write(JSON.stringify({ code: error?.code ?? 'member_worker_failed', name: error?.name, message: error?.message, stack: error?.stack }) + '\n'); process.exitCode = 1; process.stdin.destroy(); });
`;

const cliRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const entry = (path: string) => pathToFileURL(resolve(cliRoot, path)).href;

/** Whether this OS spawn is a native member effect (`sudo … <managed CLI> agent-launch`). */
export function isMemberAgentLaunchSpawn(
  command: string,
  args: readonly string[] | undefined,
): boolean {
  return command === 'sudo' && args?.at(-1) === 'agent-launch';
}

export type MemberCheckoutWorkerObservation = Readonly<{
  expectedIdentity: Readonly<{ username: string; agentUid: number; agentGid: number; home: string }>;
  gitTrace: string;
  forge?: Readonly<{ remote: string; api: string; http: string; publicRepository?: string }>;
}>;

/** Runs the real member effect entrypoint for a disposable member home backing. */
export function spawnMemberEffectWorker(
  input: Readonly<{
    actualSpawn: typeof spawn;
    options: SpawnOptions | undefined;
    backing: string;
    /** Logical member workspace root and its disposable backing, for member workspace reads. */
    workspace?: Readonly<{ root: string; backing: string; denyPromotion?: boolean }>;
    checkout?: MemberCheckoutWorkerObservation;
  }>,
): ChildProcessWithoutNullStreams {
  return input.actualSpawn(
    process.execPath,
    [
      '--conditions=happier-source',
      '--import',
      createRequire(import.meta.url).resolve('tsx/esm'),
      '-e',
      worker,
    ],
    {
      ...input.options,
      cwd: cliRoot,
      stdio: 'pipe',
      env: {
        PATH: '/usr/bin:/bin',
        TSX_TSCONFIG_PATH: resolve(cliRoot, 'tsconfig.runtime.json'),
        HAPPIER_TEST_MEMBER_BACKING: input.backing,
        ...(input.workspace ? { HAPPIER_TEST_MEMBER_WORKSPACE_ROOT: input.workspace.root,
          HAPPIER_TEST_MEMBER_WORKSPACE_BACKING: input.workspace.backing,
          ...(input.workspace.denyPromotion ? { HAPPIER_TEST_MEMBER_DENY_WORKSPACE_RENAME: '1' } : {}),
        } : {}),
        ...(input.checkout ? { HAPPIER_TEST_WORKSPACE_CHECKOUT: JSON.stringify(input.checkout) } : {}),
        HAPPIER_TEST_CLI_ENTRY: entry('src/index.ts'),
        HAPPIER_TEST_FRAME_ENTRY: entry(
          'src/daemon/agentIsolation/agentLaunchFrame.ts',
        ),
        HAPPIER_TEST_INSTALL_ENTRY: entry(
          'src/capabilities/installJobs/memberInstallEffect.ts',
        ),
        HAPPIER_TEST_FILESYSTEM_ENTRY: entry(
          'src/rpc/handlers/fileSystem/filesystemEffectInternal.ts',
        ),
        HAPPIER_TEST_RUNTIME_ENTRY: entry(
          'src/daemon/agentIsolation/agentLaunchRuntime.ts',
        ),
      },
    },
  );
}
