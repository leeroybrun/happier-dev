import { AsyncLocalStorage } from 'node:async_hooks';
import type { ChildProcessWithoutNullStreams, SpawnOptions, spawn } from 'node:child_process';
import { PassThrough, Readable, type Writable } from 'node:stream';
import { onTestFinished } from 'vitest';
import { spawnMemberEffectWorker, type MemberCheckoutWorkerObservation } from '@/daemon/agentIsolation/memberEffectWorker.testkit';
import { readAgentLaunchFrame } from '@/daemon/agentIsolation/agentLaunchFrame';

type Mount = Readonly<{ path: string; backing: string; uid: number; gid: number; mode: number }>;

/** Native OS and pipe boundary only; the real framed Workspace worker runs beneath it. */
export const workspaceCheckoutNativeBoundary = {
  privateRoot: '',
  privateRoots: [] as string[],
  memberUnreadableRoots: [] as string[],
  identity: new AsyncLocalStorage<'daemon' | 'member'>(),
  mounts: [] as Mount[],
  accountLookups: new Map<string, string>(),
  launch: undefined as undefined | ((input: Readable, output: Writable) => Promise<void>),
  memberProcess: undefined as (MemberCheckoutWorkerObservation & {
    workspaceRoot: string;
    denyWorkspacePromotion?: () => boolean;
    registerCleanup?: (cleanup: () => Promise<void>) => void;
  }) | undefined,
  childFailure: undefined as unknown,
  phases: [] as string[],
  runAsUsers: [] as string[],
  completed: false,
  reset() {
    this.identity.disable();
    this.privateRoot = ''; this.privateRoots = []; this.memberUnreadableRoots = []; this.mounts = []; this.accountLookups.clear(); this.launch = undefined;
    this.memberProcess = undefined; this.childFailure = undefined; this.phases = []; this.runAsUsers = []; this.completed = false;
  },
};

export function workspaceCheckoutFilesystemBoundary(actual: typeof import('node:fs/promises')) {
  const boundary = workspaceCheckoutNativeBoundary;
  const mountFor = (path: unknown) => boundary.mounts.find(mount => String(path) === mount.path || String(path).startsWith(`${mount.path}/`));
  const mapped = (path: unknown) => {
    const mount = mountFor(path);
    return mount ? `${mount.backing}${String(path).slice(mount.path.length)}` : path;
  };
  // The assertion is restricted to the overloaded Node filesystem adapter.
  return { ...actual,
    async lstat(path: Parameters<typeof actual.lstat>[0], ...args: unknown[]) {
      const state = await Reflect.apply(actual.lstat, actual, [mapped(path), ...args]);
      const mount = boundary.mounts.find(entry => entry.path === String(path));
      return mount ? Object.assign(state, { uid: mount.uid, gid: mount.gid, mode: mount.mode }) : state;
    },
    async realpath(path: Parameters<typeof actual.realpath>[0], ...args: unknown[]) {
      if (boundary.identity.getStore() === 'member' && boundary.memberUnreadableRoots.some(root => String(path) === root || String(path).startsWith(`${root}/`))) {
        throw Object.assign(new Error('Other member traversal denied'), { code: 'EACCES' });
      }
      if (boundary.identity.getStore() !== 'member' && [boundary.privateRoot, ...boundary.privateRoots].some(root => root
        && (String(path) === root || String(path).startsWith(`${root}/`)))) {
        boundary.phases.push('daemon_private_readback_denied');
        throw Object.assign(new Error('Member private traversal denied'), { code: 'EACCES' });
      }
      const result = await Reflect.apply(actual.realpath, actual, [mapped(path), ...args]);
      return mountFor(path) ? String(path) : result;
    },
    readFile: (path: unknown, ...args: unknown[]) => Reflect.apply(actual.readFile, actual, [mapped(path), ...args]),
    stat: (path: unknown, ...args: unknown[]) => Reflect.apply(actual.stat, actual, [mapped(path), ...args]),
    writeFile: (path: unknown, ...args: unknown[]) => Reflect.apply(actual.writeFile, actual, [mapped(path), ...args]),
    open: (path: unknown, ...args: unknown[]) => Reflect.apply(actual.open, actual, [mapped(path), ...args]),
    access: (path: unknown, ...args: unknown[]) => Reflect.apply(actual.access, actual, [mapped(path), ...args]),
    mkdir: (path: unknown, ...args: unknown[]) => Reflect.apply(actual.mkdir, actual, [mapped(path), ...args]),
    chmod: (path: unknown, ...args: unknown[]) => Reflect.apply(actual.chmod, actual, [mapped(path), ...args]),
    link: (source: unknown, destination: unknown, ...args: unknown[]) => Reflect.apply(actual.link, actual, [mapped(source), mapped(destination), ...args]),
    unlink: (path: unknown, ...args: unknown[]) => Reflect.apply(actual.unlink, actual, [mapped(path), ...args]),
    readdir: (path: unknown, ...args: unknown[]) => Reflect.apply(actual.readdir, actual, [mapped(path), ...args]),
    copyFile: (source: unknown, destination: unknown, ...args: unknown[]) => Reflect.apply(actual.copyFile, actual, [mapped(source), mapped(destination), ...args]),
    cp: (source: unknown, destination: unknown, ...args: unknown[]) => Reflect.apply(actual.cp, actual, [mapped(source), mapped(destination), ...args]),
    rename: (source: unknown, destination: unknown, ...args: unknown[]) => Reflect.apply(actual.rename, actual, [mapped(source), mapped(destination), ...args]),
    rm: (path: unknown, ...args: unknown[]) => Reflect.apply(actual.rm, actual, [mapped(path), ...args]),
  } as typeof actual;
}

export type WorkspaceCheckoutNativeChild = ChildProcessWithoutNullStreams;

/** Run the finite cwd probe against the same virtual OS as the Workspace worker. */
export async function runWorkspaceCheckoutCwdBoundary(bytes: Uint8Array, signal: AbortSignal = new AbortController().signal) {
  const frame = await readAgentLaunchFrame(Readable.from([bytes], { objectMode: false }), undefined, true);
  if (!('action' in frame) || frame.action !== 'resolve_cwd') return undefined;
  const [{ resolveAgentLaunchCwd }, filesystem] = await Promise.all([
    import('@/daemon/agentIsolation/agentLaunchShim'), import('node:fs/promises'),
  ]);
  const resolution = await workspaceCheckoutNativeBoundary.identity.run('member', () =>
    resolveAgentLaunchCwd(frame, signal, workspaceCheckoutFilesystemBoundary(filesystem)));
  return { stdout: JSON.stringify(resolution), stderr: '' };
}

/** A real OS carrier supplies the PID and pipe closure that the process supervisor
 * owns; the real worker still runs beneath the native identity/filesystem boundary. */
export function spawnWorkspaceCheckoutNativeBoundary(spawnChild: typeof spawn, options: SpawnOptions): WorkspaceCheckoutNativeChild {
  const boundary = workspaceCheckoutNativeBoundary;
  boundary.phases.push('native_spawn');
  if (boundary.memberProcess) {
    const checkout = boundary.memberProcess;
    const home = boundary.mounts.find(mount => mount.path === checkout.expectedIdentity.home);
    const workspace = boundary.mounts.find(mount => mount.path === checkout.workspaceRoot);
    if (!home) throw new Error('Missing native member home');
    const child = spawnMemberEffectWorker({ actualSpawn: spawnChild, options, backing: home.backing, checkout,
      ...(workspace ? { workspace: { root: workspace.path, backing: workspace.backing,
        denyPromotion: checkout.denyWorkspacePromotion?.() } } : {}) });
    const closed = new Promise<void>(resolve => child.once('close', () => {
      boundary.phases.push('native_worker_ended', 'native_closed');
      resolve();
    }));
    (checkout.registerCleanup ?? onTestFinished)(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await closed;
    });
    return child;
  }
  class NativeOutput extends PassThrough {
    override emit(event: string | symbol, ...values: unknown[]): boolean {
      return boundary.identity.run('daemon', () => super.emit(event, ...values));
    }
  }
  const output = new NativeOutput();
  // The virtual member cwd belongs to the worker's OS boundary; the carrier
  // only transports its frames and keeps the ordinary supervisor's lifecycle.
  const child = spawnChild('/bin/cat', [], { ...options, cwd: undefined, stdio: 'pipe' });
  if (!child.stdin || !child.stdout || !child.stderr) throw new Error('Native worker pipes are unavailable');
  const input = child.stdout;
  const framed = Object.assign(child, { stdin: child.stdin, stdout: output, stderr: child.stderr });
  child.once('close', () => { boundary.phases.push('native_closed'); });
  queueMicrotask(() => {
    void boundary.identity.run('member', async () => {
      try {
        if (!boundary.launch) throw new Error('Missing native operation fixture');
        await boundary.launch(input, output);
      } catch (error) { boundary.childFailure = error; }
      boundary.phases.push('native_worker_ended');
      output.end();
    });
  });
  return framed;
}
